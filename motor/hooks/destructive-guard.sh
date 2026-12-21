#!/bin/bash
# PreToolUse hook: block catastrophic Bash commands even when the session runs
# with --dangerously-skip-permissions (the asistente window does).
# Voice can be mis-transcribed, so a few irreversible patterns must never run
# unconfirmed. Exit 2 = block + feed reason back to Claude (it will ask the user).
input=$(cat)
rc_lectura=$?
# Las guardas que parsean el comando (docker-guard.py) viven al lado de este
# archivo, que llega por symlink desde ~/.claude/hooks: de ahi el readlink -f. Las carga el python
# de abajo con guardia_externa(), solo si el COMANDO (no el JSON entero: cwd y transcript_path
# tambien pueden decir docker) nombra su palabra.
aqui="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
# FALLA CERRADO (2026-12-21): un comando de terminal que no se pudo revisar (entrada ilegible, sin comando, modulo de reglas
# que no carga, error de la guardia) se bloquea, y el motivo dice que fallo y como seguir. Las demas herramientas pasan.
# Si no hay python3 (o se rompe), revisa destructive-guard.mjs con node: son las mismas reglas.
sin_revisar() {
  printf 'GUARD: no pude revisar este comando, así que no lo dejo pasar (no quiere decir que sea peligroso). Qué falló: %s. Cómo seguir: %s\n' "$1" "$2" >&2
  exit 2
}
# Sale 0 si la entrada es de terminal o no se sabe de qué herramienta es.
es_terminal() {
  [[ $input =~ \"tool_name\"[[:space:]]*:[[:space:]]*\"(Bash|PowerShell)\" ]] || ! [[ $input =~ \"tool_name\"[[:space:]]*:[[:space:]]*\"[^\"]*\" ]]
}
if [[ $rc_lectura -ne 0 ]] && es_terminal; then
  sin_revisar "no se pudo leer la entrada del hook ($(LC_ALL=C cat 2>&1 >/dev/null | head -c 200))" "volvé a mandar el comando; si se repite, avisale a la persona, que puede correrlo en su propia terminal."
fi
# Privado (Bash, Read, Grep y Glob): la regla vive una sola vez, en privado-guard.mjs. Sin node se niega sólo lo que nombra
# sus rutas; si el que falta o se rompe es el módulo, además no pasa ningún comando de terminal.
printf '%s' "$input" | "${PA_NODE:-node}" "$aqui/privado-guard.mjs"
rc=$?
[[ $rc -eq 2 ]] && exit 2
if [[ $rc -ne 0 ]] && grep -qE '/proc/[^[:space:]"]*/(root|cwd)|nsenter|trama/boveda' <<<"$input"; then
  echo "BLOQUEADO: Privado: fuera del alcance de los agentes" >&2
  exit 2
fi
if [[ $rc -ne 0 && $rc -ne 126 && $rc -ne 127 ]] && es_terminal; then
  sin_revisar "no cargó privado-guard.mjs, el módulo de reglas de Privado" "restaurá $aqui/privado-guard.mjs desde motor/hooks de Trama (o reinstalá Trama); mientras tanto la persona puede correrlo en su propia terminal."
fi
rc=127
command -v python3 >/dev/null 2>&1 && { printf '%s' "$input" | TRAMA_GUARD_DIR="$aqui" python3 -c '
import json, sys, re
import errno, os, stat
def sin_revisar(que, como="volvé a mandar el comando; si se repite, avisale a la persona, que puede correrlo en su propia terminal."):
    sys.stderr.write("GUARD: no pude revisar este comando, así que no lo dejo pasar (no quiere decir que sea peligroso). "
                     "Qué falló: " + que + ". Cómo seguir: " + como + "\n")
    sys.exit(2)

crudo = sys.stdin.buffer.read().decode("utf-8", "replace")
try:
    d = json.loads(crudo)
except Exception:
    # Entrada que no se entiende: pasa sólo si dice claramente que es de otra herramienta (dentro de un comando, las
    # comillas van escapadas).
    nombres = re.findall(r"(?<!\\)\"tool_name\"\s*:\s*\"([^\"\\]*)\"", crudo)
    if nombres and not any(n in ("Bash", "PowerShell") for n in nombres):
        sys.exit(0)
    sin_revisar("la entrada del hook no es un JSON válido" if crudo.strip() else "la entrada del hook llegó vacía")
if not isinstance(d, dict) or not isinstance(d.get("tool_name"), str):
    sin_revisar("la entrada del hook no dice qué herramienta es")
if d["tool_name"] != "Bash":
    sys.exit(0)
# Enforce everywhere (2026-07-27). It used to enforce only when cwd was
# ~/.assistant-session, but assistant-launch.sh runs `cd $HOME` since it was changed
# to share memory with the terminal sessions -> the guard had been dead for every
# voice session, which is exactly the session that runs --dangerously-skip-permissions.
# On top of that settings.json sets permissions.defaultMode = "dontAsk", so no session
# gets prompts anyway. Patterns below are catastrophic-only, so blanket enforcement
# costs nothing in false positives.
cmd = d["tool_input"].get("command") if isinstance(d.get("tool_input"), dict) else None
if not isinstance(cmd, str):
    sin_revisar("la entrada del hook no trae el comando")

patterns = [
    r"(?<![\w-])rm\s+(-[a-zA-Z]*\s+)*-?[a-zA-Z]*[rf][a-zA-Z]*\b.*\s[\"\x27]?(/|~|\$\{?HOME\}?|\.config|\.claude)",
    r"(?<![\w-])rm\s+-[a-zA-Z]*r[a-zA-Z]*f|(?<![\w-])rm\s+-[a-zA-Z]*f[a-zA-Z]*r",
    r"(?<![\w-])rm\s+-[rf]{1,2}\s+/",
    r"\bdd\b.*\bof=/dev/",
    r"\bof=/dev/(sd|nvme|disk|mmcblk)",
    r">\s*/dev/(sd|nvme|disk|mmcblk)",
    r"\bmkfs(\.\w+)?\b",
    r"\bwipefs\b",
    r"\b(parted|fdisk|sgdisk)\b.*\b/dev/",
    r"\bshred\b",
    r"\btruncate\s+-s\s*0\b",
    r"\bpacman\s+-R",
    r"\byay\s+-R",
    r"\bparu\s+-R",
    r"\bgit\s+push\b.*(--force\b|-f\b)",
    r"\bchmod\s+-R\s+0*777\s+/",
    r"\bchown\s+-R\b.*\s/(\s|$)",
    r":\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;\s*:",
]

# ---------------------------------------------------------------------------
# BACKUPS (2026-09-13). Por qué existe este bloque:
#   El 2026-09-12 un arnés de prueba mal escrito resolvió su "sandbox" al punto de
#   montaje REAL del USB de backups y corrió cinco veces la retención del backup
#   semanal con RETENCION=3. Se perdieron 10 backups semanales (junio-agosto 2026)
#   que existían únicamente ahí. Nadie lo bloqueó porque nada miraba el destino.
#
#   Regla: cualquier VERBO destructivo cuyo objetivo caiga en un destino de backup
#   se bloquea. Leer (ls, cat, du, sha256sum -c, stat, find sin -delete) pasa
#   siempre: el objetivo es no romper la auditoría, sólo la escritura.
#
#   Lo propio de cada instalación (etiquetas de los USB de backup, puntos de montaje
#   históricos, el congelado de más abajo) sale de config, no de este archivo:
#   ~/.config/trama/guard.json (TRAMA_GUARD_CONFIG lo redirige):
#   {"etiquetas_usb": ["..."], "montajes": ["/ruta"],
#    "congelado": {"etiqueta": "...", "marcador": "~/ruta/CONGELADO", "patrones": ["regex"]}}
#   Sin archivo valen sólo los destinos genéricos de abajo.
#
#   LÍMITE HONESTO: el hook lee el STRING del comando, no el contenido de lo que
#   ese comando ejecuta. `bash /tmp/algo.sh` con un rm adentro pasa igual. La
#   defensa real contra eso es la papelera de backup-configs-weekly.sh (la poda
#   mueve, no borra) y el gate de INVOCATION_ID. Esto es la tercera capa, no la
#   primera.
# ---------------------------------------------------------------------------
def config_guard():
    ruta = os.environ.get("TRAMA_GUARD_CONFIG") or os.path.join(
        os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config"), "trama", "guard.json")
    # Devuelve (config, ruta, que tiene mal): lo ultimo vacio si esta bien o si no hay archivo.
    try:
        with open(ruta, encoding="utf-8", errors="replace") as f:
            texto = f.read()
    except OSError as e:
        return {}, ruta, "" if e.errno in (errno.ENOENT, errno.ENOTDIR, errno.ELOOP) else "no se puede leer"
    try:
        c = json.loads(texto)
    except (ValueError, RecursionError):
        return {}, ruta, "no es un JSON válido"
    if not isinstance(c, dict):
        return {}, ruta, "no es un objeto JSON"
    def es_lista(v):
        return v is None or (isinstance(v, list) and all(isinstance(x, str) for x in v))
    for k in ("etiquetas_usb", "montajes"):
        if not es_lista(c.get(k)):
            return {}, ruta, "«" + k + "» no es una lista de textos"
    g = c.get("congelado")
    if g is not None and not isinstance(g, dict):
        return {}, ruta, "«congelado» no es un objeto"
    if isinstance(g, dict) and not es_lista(g.get("patrones")):
        return {}, ruta, "«congelado.patrones» no es una lista de textos"
    return c, ruta, ""

def lista_cfg(c, clave):
    v = c.get(clave)
    return [x for x in v if isinstance(x, str) and x] if isinstance(v, list) else []

CFG, RUTA_CFG, CFG_ROTA = config_guard()
ETIQUETAS_USB = lista_cfg(CFG, "etiquetas_usb")
MONTAJES = lista_cfg(CFG, "montajes")
CONGELADO = CFG.get("congelado") if isinstance(CFG.get("congelado"), dict) else {}

DESTINOS_BACKUP = (
    r"(?:/run/media/[^\s]*"          # udisksctl monta acá: /run/media/$USER/<etiqueta>
    + "".join("|" + re.escape(m) for m in MONTAJES) +   # puntos de montaje históricos (config)
    r"|/media/[^\s]*"                # por si algo monta al estilo viejo
    r"|~/backups|\$HOME/backups|/home/[^/\s]+/backups"   # fallback local de configs
    r"|\.papelera"                   # la red de seguridad no se vacía a mano
    + ("|by-label/(?:" + "|".join(re.escape(e) for e in ETIQUETAS_USB) + ")" if ETIQUETAS_USB else "")
    + ")"
)

patterns += [
    # rm / mv / cp -f / shred / truncate apuntando a un destino de backup
    r"(?<![\w-])rm\b[^|;&]*" + DESTINOS_BACKUP,
    r"\bmv\b[^|;&]*" + DESTINOS_BACKUP,
    r"\bshred\b[^|;&]*" + DESTINOS_BACKUP,
    r"\btruncate\b[^|;&]*" + DESTINOS_BACKUP,
    # find ... -delete / -exec rm
    r"\bfind\b[^|;&]*" + DESTINOS_BACKUP + r"[^|;&]*(-delete|-exec\s+rm)",
    r"\bfind\b[^|;&]*(-delete|-exec\s+rm)[^|;&]*" + DESTINOS_BACKUP,
    # rsync --delete con un destino de backup (borra lo que no esté en el origen)
    r"\brsync\b[^|;&]*--delete[^|;&]*" + DESTINOS_BACKUP,
    # redirección que PISA un archivo de backup (el destino del > es lo que importa;
    # `cat /run/media/... > /tmp/x` no matchea porque mira lo que sigue al >)
    r">\s*\"?\x27?" + DESTINOS_BACKUP,
    # dd escribiendo sobre el USB
    r"\bdd\b[^|;&]*\bof=[^\s]*" + DESTINOS_BACKUP,
    # desmontar/formatear el USB de backups
]
if ETIQUETAS_USB:
    # desmontar/apagar el USB de backups
    patterns.append(r"\budisksctl\s+(unmount|power-off)\b[^|;&]*(?:" + "|".join(re.escape(e) for e in ETIQUETAS_USB) + ")")

# ---------------------------------------------------------------------------
# DIRECTORIOS DE BUILD EN RAM (2026-09-21). Por que existe este bloque:
#   /tmp y /dev/shm son tmpfs: lo que se escribe ahi ocupa RAM, no disco. El
#   2026-09-21 un worker de verificacion corrio cargo test con
#   CARGO_TARGET_DIR=/tmp/verif-target; el target de debug crecio a 6,8 GB,
#   el zram se lleno y earlyoom mato 137 procesos en 35 segundos: todas las
#   instancias de claude y el juego que estaba abierto. Ningun patron lo miraba
#   porque el comando no era destructivo: solo escribia mucho en el lugar
#   equivocado.
#
#   Regla: un directorio de salida de build (cargo target-dir) que apunte a tmpfs
#   se bloquea. El reemplazo va en disco: ~/.cache/<algo>-target.
#   Leer o listar /tmp sigue pasando; lo que se bloquea es DIRIGIR el build ahi.
#
#   LIMITE HONESTO: mira el string del comando. Un script que exporte la variable
#   adentro pasa igual, y npm/vite/ffmpeg escribiendo a mano en /tmp tambien.
#   La defensa de fondo es ram-guard avisando a tiempo; esto es la capa barata.
# ---------------------------------------------------------------------------
TMPFS_RAM = r"(?:/tmp|/dev/shm|\$TMPDIR)"

patterns += [
    r"CARGO_TARGET_DIR\s*=\s*[\"\x27]?" + TMPFS_RAM,
    r"--target-dir(?:\s+|=)[\"\x27]?" + TMPFS_RAM,
    r"CARGO_BUILD_TARGET_DIR\s*=\s*[\"\x27]?" + TMPFS_RAM,
]

# ---------------------------------------------------------------------------
# CONGELADO TEMPORAL DE UN USB DE BACKUPS (2026-09-13).
#   El USB quedó desmontado a propósito para dejar intactos los inodos de los 10
#   backups borrados, por si se intenta recuperarlos con extundelete/ext4magic.
#   Montarlo escribe el journal de ext4 y puede pisarlos. Se bloquea el montaje
#   hasta que el dueño decida si intenta la recuperación.
#   Todo el bloque es config: guard.json -> "congelado" (etiqueta, marcador, patrones).
#   Sin esa clave no hay congelado.
#
#   PARA DESCONGELAR: borrar el archivo marcador. Eso es todo: no hay que tocar este archivo.
#
#   El congelado lo manda el MARCADOR, no una constante. Antes eran dos fuentes de verdad
#   que podian discrepar, y apagar la constante dejaba en rojo los seis casos de tests que
#   solo bloquean con el congelado puesto. Ahora hay un solo lugar, y el propio marcador
#   explica por que esta y como se sale.
# ---------------------------------------------------------------------------
#   `bash -n <script>` (chequeo de sintaxis) queda exento: no ejecuta nada, y sin la
#   exención no se puede ni validar un cambio en estos scripts mientras dure el congelado.
#   La exención usa fullmatch A PROPÓSITO: con un match de prefijo,
#   `bash -n x.sh; bash ~/.local/bin/usb-healthcheck.sh` quedaba exento ENTERO y corría
#   el healthcheck contra el USB congelado. Tiene que ser un chequeo de sintaxis solo,
#   sin nada encadenado.
#   TRAMA_GUARD_FORZAR_CONGELADO=1 AGREGA el congelado, nunca lo saca. Es un override que
#   solo puede apretar, asi que no es una puerta de escape: los tests lo usan para ejercitar
#   los patrones del congelado sin depender de que el USB este congelado de verdad.
MARCADOR_CONGELADO = os.path.expanduser(CONGELADO.get("marcador") or "")
ETIQUETA_CONGELADA = CONGELADO.get("etiqueta") or ""
USB_CONGELADO = bool(CONGELADO) and (
    (MARCADOR_CONGELADO != "" and os.path.exists(MARCADOR_CONGELADO))
    or os.environ.get("TRAMA_GUARD_FORZAR_CONGELADO") == "1"
)
ES_CHEQUEO_SINTAXIS = re.fullmatch(r"\s*bash\s+-n\s+\S+\s*", cmd) is not None
if USB_CONGELADO and not ES_CHEQUEO_SINTAXIS:
    if ETIQUETA_CONGELADA:
        patterns += [
            r"\budisksctl\s+mount\b[^|;&]*" + re.escape(ETIQUETA_CONGELADA),
            r"\bmount\b[^|;&]*" + re.escape(ETIQUETA_CONGELADA),
        ]
    patterns += lista_cfg(CONGELADO, "patrones")

# ---------------------------------------------------------------------------
# Guardas que necesitan PARSEAR el comando (no alcanza un regex) viven en modulos al lado de
# este archivo: se cargan solo si el comando nombra su palabra, y exponen revisar(d) -> 0|2.
# docker-guard.py parsea el comando de docker/podman (un regex solo se saltea con env/bash -c/sudo).
# ---------------------------------------------------------------------------
GUARD_DIR = os.environ.get("TRAMA_GUARD_DIR") or ""
# Si falta un modulo (o uno del que depende), se bloquean SOLO los comandos de su disparo, con el
# motivo: antes python3 salia 2 por "can\x27t open file" y eso bloqueaba todo (review 2026-09-30 #5).
# Lo mismo si el modulo no carga o tiene un error interno (2026-12-21; antes dejaba pasar).
def guardia_externa(archivo, disparo, requiere=()):
    if not re.search(disparo, cmd):
        return
    for falta in (archivo,) + tuple(requiere):
        ruta = os.path.join(GUARD_DIR, falta)
        if not os.path.isfile(ruta):
            sys.stderr.write(
                "GUARD: falta " + ruta + " (lo carga destructive-guard.sh; se copio el hook sin sus "
                "modulos o se movio?). Hasta que vuelva, bloqueo SOLO los comandos que nombran "
                + disparo + "; el resto pasa. Restauralo desde motor/hooks de Trama. | cmd: " + cmd[:300]
            )
            sys.exit(2)
    ruta = os.path.join(GUARD_DIR, archivo)
    try:
        import importlib.util
        sys.dont_write_bytecode = True  # sin __pycache__ en hooks/
        spec = importlib.util.spec_from_file_location(archivo.replace("-", "_")[:-3], ruta)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        rc = mod.revisar(d)
    except (Exception, SystemExit) as e:
        sin_revisar("no cargó " + archivo + ", el módulo de reglas de los comandos que nombran " + disparo + " (" + str(e) + ")",
                    "restaurá " + ruta + " desde motor/hooks de Trama (o reinstalá Trama); mientras tanto la persona puede correrlo en su propia terminal.")
    if rc == 2:
        sys.exit(2)
    if rc != 0:
        sin_revisar(archivo + " no dio una respuesta válida", "restaurá " + ruta + " desde motor/hooks de Trama (o reinstalá Trama); mientras tanto la persona puede correrlo en su propia terminal.")

guardia_externa("docker-guard.py", r"docker|podman")

# ---------------------------------------------------------------------------
# SESION GRAFICA. Por que existe este bloque:
#   Un `pkill -f "^<compositor>"` de un worker hizo que el login manager reiniciara la
#   sesion grafica y se perdieran todas las ventanas abiertas. Ningun patron miraba los
#   kills: el comando no borraba nada, solo mataba procesos.
#
#   Regla: matar o cortar la sesion grafica (compositor, login manager, audio) se
#   bloquea. Un worker mata solo los PIDs que lanzo el mismo, con kill $PID.
#   Pasan: kill 12345, pkill -f "^mpv ..." (procesos de una app) y todo lo de LEER
#   (pgrep -a sway, systemctl status gdm, hyprctl monitors).
#
#   LIMITE HONESTO: mira el string del comando. Un script que haga el kill adentro
#   pasa igual, y `killall -r "hypr.*"` (regex sin el nombre) tampoco se cubre.
#   `kill -9 -1` (todos los procesos del usuario) no esta en esta lista todavia.
# ---------------------------------------------------------------------------
SESION_NOMBRES = r"(?:hyprland|sway|wayfire|river|gnome-shell|plasmashell|kwin(?:_wayland|_x11)?|xorg|xwayland|sddm|gdm3?|lightdm|pipewire|wireplumber|caelestia|quickshell)"
# ---------------------------------------------------------------------------
# TEXTO QUE NO SE EJECUTA (2026-11-29). Falsos positivos: un patron aparecia dentro de un
# argumento citado de grep/echo/printf/awk, o en el cuerpo de un heredoc que cat/tee escriben
# a un archivo. Eso no corre, asi que se quita antes de buscar patrones. Si el comando tiene
# barra invertida o backtick no se toca nada. Un destino citado de redireccion (> "x") no se
# quita: sigue en el string. Los mensajes siguen mostrando el comando crudo.
# `git rm` con cualquier flag solo toca el indice: se neutraliza la palabra rm.
# `rm` cuyos destinos son todos /tmp/..., $TMPDIR/... o $VAR de mktemp (sin ..) pasa.
# ---------------------------------------------------------------------------
HEREDOC_TEXTO = re.compile(r"^[ \t]*(?:cat|tee)\b[^|\n]*<<-?[ \t]*([\x27\"])(\w+)\1[^|\n]*\n(?:(.*?)\n)?[ \t]*\2[ \t]*(?=\n|$)", re.M | re.S)
TEXTO_SIN_EJEC = ("grep", "egrep", "fgrep", "echo", "printf", "awk", "gawk")
VACIO_CITA = "\x27\x27"

def _sin_cuerpo(m):
    cab = m.group(0).split("\n", 1)[0]
    return cab if ">" in cab else m.group(0)

def quitar_citas_de_texto(c):
    out = []
    i = 0
    inicio = True
    palabra = ""
    while i < len(c):
        ch = c[i]
        if ch in "\\\x60":
            return c
        if ch in "|;&\n":
            out.append(ch)
            i += 1
            inicio = True
            palabra = ""
            continue
        if inicio and not ch.isspace():
            m = re.match(r"[^\s|;&\x27\"\\\x60]+", c[i:])
            palabra = m.group(0) if m else ch
            out.append(palabra)
            i += len(palabra)
            inicio = False
            continue
        if ch in "\x27\"":
            j = c.find(ch, i + 1)
            if j < 0:
                out.append(c[i:])
                break
            span = c[i:j + 1]
            if ch == "\"" and "\\" in span:
                return c
            antes = "".join(out).rstrip()
            awk = palabra in ("awk", "gawk")
            inerte = (palabra in TEXTO_SIN_EJEC and not antes.endswith((">", "<"))
                      and not (ch == "\"" and re.search(r"[$`]", span))
                      and not (awk and re.search(r"system|getline|[|>]", span)))
            out.append(VACIO_CITA if inerte else span)
            i = j + 1
            inicio = False
            continue
        out.append(ch)
        i += 1
        if not ch.isspace():
            inicio = False
    return "".join(out)

RM_ARGS = re.compile(r"(?<![\w-])rm\b([^|;&\n]*)")

# Los enlaces se resuelven antes de comparar con el prefijo temporal: /tmp/enlace/x puede estar en cualquier lado. Los
# destinos con .. y los relativos nunca estan exentos (la carpeta en la que corre el rm no se sabe). Es el mismo recorrido
# que quedaEnTemporal en destructive-guard.mjs: si se toca uno, se toca el otro.
TOPE_RUTAS = 5000
# Por ahi no se llega a ningun lado: no existe, no es carpeta o es un enlace en circulo. Con comodines, ademas, el shell no
# expande lo que no puede leer.
NO_ESTA = (errno.ENOENT, errno.ENOTDIR, errno.ELOOP)
NO_EXPANDE = NO_ESTA + (errno.EACCES, errno.EPERM)

def expandir_llaves(t):
    # {a,b} como lo expande el shell (tambien la ruta tal cual, por si iba entre comillas); None si son demasiadas
    hechas, cola = [t], [t]
    while cola:
        x = cola.pop()
        m = re.search(r"\{([^{}]*,[^{}]*)\}", x)
        if not m:
            hechas.append(x)
        else:
            cola += [x[:m.start()] + o + x[m.end():] for o in m.group(1).split(",")]
        if len(hechas) + len(cola) > 500:
            return None
    return hechas

def coincide_comodin(tramo, nombre):
    # de mas ante la duda: [...] vale por cualquier cosa
    corte = tramo.find("[")
    t = tramo if corte < 0 else tramo[:corte] + "*"
    patron = "".join(".*" if ch == "*" else "." if ch == "?" else re.escape(ch) for ch in re.sub(r"\*+", "*", t))
    return re.fullmatch(patron, nombre, re.S) is not None

def nombres_del_comodin(tramo, nombres):
    punto = tramo.startswith(".")
    candidatos = [n for n in nombres if punto or not n.startswith(".")] + ([".."] if punto else [])
    return [n for n in candidatos if coincide_comodin(tramo, n)]

def queda_en_temporal(base, resto, raices):
    raices = [os.path.realpath(r).rstrip("/") + "/" for r in raices]
    vistas = [0]
    def adentro(p):
        return any(p.startswith(r) for r in raices)
    def recorrer(aqui, tramos, por_comodin):
        vistas[0] += 1
        if vistas[0] > TOPE_RUTAS:
            return False
        if not tramos:
            return adentro(aqui)
        tramo, siguen = tramos[0], tramos[1:]
        if tramo == "..":
            return False
        if re.search(r"[*?[]", tramo):
            # El ultimo tramo sin barra final no sigue enlaces: rm borra el enlace, no lo de adentro.
            if not siguen and not resto.endswith("/"):
                return adentro(os.path.join(aqui, "x"))
            try:
                nombres = os.listdir(aqui)
            except OSError as e:
                if e.errno in NO_EXPANDE:
                    return por_comodin or adentro(os.path.join(aqui, "x"))
                raise
            return all(recorrer(aqui, [n] + siguen, True) for n in nombres_del_comodin(tramo, nombres))
        p = os.path.join(aqui, tramo)
        try:
            if stat.S_ISLNK(os.lstat(p).st_mode):
                p = os.path.realpath(p)
        except OSError as e:
            if por_comodin and e.errno in NO_EXPANDE:
                return True
            if e.errno in NO_ESTA:
                return adentro(p)  # no hay enlaces que seguir
            raise
        return recorrer(p, siguen, por_comodin)
    try:
        return recorrer(os.path.realpath(base), [x for x in resto.split("/") if x not in ("", ".")], False)
    except (OSError, ValueError, RecursionError):
        return False  # sin permiso para mirar: no se puede asegurar que sea temporal

MKTEMP = re.compile(r"(\"?)(?:\$\(\s*mktemp\b(?:[^()`;|&\n]|\([^()`\n]*\)|>&\d|\|\|\s*(?:exit|return|true)\b)*\)|`\s*mktemp\b[^`;|&\n]*`)((?:/[\w.@%+-]+)*)\1")
LITERAL = re.compile(r"(?:\"[^\"$`\\]*\"|\x27[^\x27]*\x27|[^\s;&|\"\x27$`()\\])+")

# Que vale cada variable segun el propio comando: "mktemp", "entorno" (el comando no la toca), (literal, previo) o None (no
# se sabe: se asigna mas de una vez, a otra cosa, o la cambia un unset, un read, un for). previo = ademas tiene que valer el
# entorno. Es variablesDelComando del .mjs: si se toca uno, se toca el otro.
def variables_del_comando(c):
    vistas = {}
    for m in re.finditer(r"(?<![\w$./-])([A-Za-z_]\w*)(\+?=)|\$\{(\w+):?=", c):
        nombre, fin, valor = m.group(1) or m.group(3), m.end(), None
        if m.group(2) == "=":
            mk = MKTEMP.match(c, fin)
            li = None if mk else LITERAL.match(c, fin)
            if mk and ".." not in mk.group(2):
                valor = "mktemp"
            elif li:
                valor = (re.sub(r"[\"\x27]", "", li.group(0)), False)
            fin = mk.end() if mk else li.end() if li else fin
            if not re.match(r"[\s;&|)]|\Z", c[fin:fin + 1]):
                valor = None
        # `D=x programa ...`: la asignacion vale solo para ese programa.
        declara = re.search(r"(?<![\w-])(?:export|declare|local|readonly|typeset)\s[^;&|\n]*\Z", c[max(0, m.start() - 200):m.start()])
        if valor and not declara and re.match(r"[ \t]+(?![A-Za-z_]\w*\+?=|\d*[<>])[^\s;&|#)]", c[fin:fin + 200]):
            valor = None if valor == "mktemp" else (valor[0], True)
        vistas[nombre] = None if nombre in vistas else valor
    rms = [m.start() for m in re.finditer(r"(?<![\w-])rm\b", c)]
    antes = c[:rms[-1]] if rms else c
    for m in re.finditer(r"(?<![\w-])(?:(?:unset|read|mapfile|readarray|getopts)\s([^;&|\n]*)|(?:for|select)\s+(\w+)|printf\s+-v\s*(\w+))", antes):
        for n in re.findall(r"[A-Za-z_]\w*", next(g for g in m.groups() if g is not None)):
            vistas[n] = None
    return lambda nombre: vistas.get(nombre, "entorno")

# La carpeta de $TMPDIR si sirve de temporal: definida, absoluta y que no sea la raiz, la personal ni un padre de ella.
def carpeta_tmpdir(valor):
    if not valor or ".." in valor or not valor.startswith("/"):
        return None
    v = "/" + os.path.normpath(valor).strip("/")
    real = os.path.realpath(v)
    if real == "/":
        return None
    if real == os.path.realpath("/tmp"):
        return v  # es la misma carpeta que ya vale escrita a mano
    try:
        import pwd
        personal = pwd.getpwuid(os.getuid()).pw_dir
    except (ImportError, KeyError):
        personal = None
    for h in (os.environ.get("HOME"), personal):
        if h and h.startswith("/") and (os.path.realpath(h) + "/").startswith(real + "/"):
            return None
    return v

def destino_temporal(t, valor_de):
    if ".." in t:
        return False
    t = re.sub(r"\\(.)", r"\1", t)  # \.\. tambien es ..
    base = "/tmp"
    defecto = re.match(r"^\$\{TMPDIR:-/tmp/?\}(.*)\Z", t, re.S)
    m = defecto or re.match(r"^\$\{?(\w+)\}?(.*)\Z", t, re.S)
    if m:
        var, resto = ("TMPDIR", m.group(1)) if defecto else (m.group(1), m.group(2))
        if "$" in resto or "`" in resto or ".." in resto:
            return False
        valor = valor_de(var)
        if valor == "mktemp":
            return resto == "" or (resto.startswith("/") and len(resto) > 1)
        if var != "TMPDIR" or valor is None or not (resto.startswith("/") and len(resto) > 1):
            return False
        del_entorno = "/tmp" if defecto and not os.environ.get("TMPDIR") else carpeta_tmpdir(os.environ.get("TMPDIR"))
        if valor == "entorno":
            base = del_entorno
        else:
            literal, previo = valor
            if literal.rstrip("/") != "/tmp" and not destino_temporal(literal, lambda n: None):
                return False
            base = del_entorno if previo else literal.rstrip("/")
        if not base:
            return False
    else:
        if not (t.startswith("/tmp/") and len(t) > 5 and "$" not in t and "`" not in t):
            return False
        resto = t[4:]
    rutas = expandir_llaves(resto)
    return rutas is not None and all(".." not in r and queda_en_temporal(base, r, ["/tmp", base]) for r in rutas)

def palabras_de(args):
    # las palabras de los argumentos de un comando, sin comillas ni redirecciones
    args = re.sub(r"\d*[<>]+&?\s*\S*", " ", args)
    toks = [re.sub(r"[\"\x27]", "", t) for t in re.findall(r"(?:\"[^\"]*\"|\x27[^\x27]*\x27|[^\s\"\x27])+", args)]
    return [t for t in toks if t]

def en_tramos(p):
    # (raiz, tramos): la raiz es "/", la variable con la que empieza o "" si es relativa
    t = re.sub(r"\$\{(\w+)\}", r"$\1", re.sub(r"\\(.)", r"\1", p))
    t = re.sub(r"^(?:~|\$HOME)(?=/|\Z)", lambda m: os.path.expanduser("~"), t)
    tramos = [x for x in t.split("/") if x not in ("", ".")]
    if t.startswith("/"):
        return "/", tramos
    return (tramos[0], tramos[1:]) if t.startswith("$") else ("", tramos)

def enlaces_del_comando(c):
    # los enlaces simbolicos que crea el comando (ln -s): donde aparece y en que rutas pueden quedar
    hechos = []
    for m in re.finditer(r"(?<![\w-])ln\b([^|;&\n]*)", c):
        toks = palabras_de(m.group(1))
        if not any(re.fullmatch(r"-[A-Za-z]*s[A-Za-z]*", t) or t == "--symbolic" for t in toks):
            continue
        carpeta, nombres, i = None, [], 0
        while i < len(toks):
            if toks[i].startswith("--target-directory="):
                carpeta = toks[i].split("=", 1)[1]
            elif toks[i] == "--target-directory" or re.fullmatch(r"-[A-Za-z]*t", toks[i]):
                i += 1
                carpeta = toks[i] if i < len(toks) else ""
            elif not toks[i].startswith("-"):
                nombres.append(toks[i])
            i += 1
        def en_carpeta(dir_, de):
            return [dir_ + "/" + ([y for y in x.split("/") if y] or [""])[-1] for x in de]
        if carpeta is not None:
            rutas = en_carpeta(carpeta, nombres)
        elif len(nombres) < 2:
            rutas = en_carpeta(".", nombres)
        else:
            ultimo = nombres.pop()
            es_carpeta = len(nombres) > 1 or ultimo.endswith("/") or (
                ultimo.startswith("/") and os.path.isdir(ultimo) and not os.path.islink(ultimo))
            rutas = en_carpeta(ultimo, nombres) if es_carpeta else [ultimo]
        hechos.append((m.start(), rutas))
    return hechos

def pasa_por_enlace(destino, enlace):
    # el destino de un rm es ese enlace o algo de adentro? (borrar la carpeta que lo contiene no lo sigue)
    raiz, tramos = en_tramos(enlace)
    def coincide(tramo, nombre):
        return (tramo == nombre or re.search(r"[$`*?\[{]", nombre) is not None or "$" in tramo
                or (re.search(r"[*?\[]", tramo) is not None and coincide_comodin(tramo, nombre)))
    for x in expandir_llaves(destino) or [enlace]:
        r, d = en_tramos(x)
        if ".." in tramos:
            return True
        if raiz and raiz == r:
            if len(d) < len(tramos):
                continue
            if len(d) == len(tramos) and re.search(r"[*?\[]", d[-1] if d else "") and not x.endswith("/"):
                continue
            if all(coincide(a, b) for a, b in zip(d, tramos)):
                return True
            continue
        nombre = tramos[-1] if tramos else raiz
        if any(coincide(t, nombre) for t in d):
            return True
    return False

def rm_solo_temporal(c):
    invocaciones = list(RM_ARGS.finditer(c))
    if not invocaciones:
        return False
    valor_de = variables_del_comando(c)
    enlaces = enlaces_del_comando(c)
    for inv in invocaciones:
        if re.search(r"[()`]", inv.group(1)):
            return False
        dests = [t for t in palabras_de(inv.group(1)) if not t.startswith("-")]
        if not dests or not all(destino_temporal(t, valor_de) for t in dests):
            return False
        # Un enlace creado antes en el mismo comando todavia no esta en el disco cuando se revisa.
        if any(desde < inv.start() and any(pasa_por_enlace(t, l) for l in rutas for t in dests) for desde, rutas in enlaces):
            return False
    return True

cmd_t = re.sub(r"(?<![\w-])git\s+rm\b", "git_rm", quitar_citas_de_texto(HEREDOC_TEXTO.sub(_sin_cuerpo, cmd)))
if CFG_ROTA:
    # Sin sus reglas no se sabe que discos y carpetas de backup hay que cuidar: hasta que se arregle no pasa lo que borra
    # o formatea.
    borra = re.search(r"(?<![\w-])(?:rm|dd|mkfs(?:\.\w+)?|wipefs|btrfs)(?![\w.-])", cmd_t) is not None
    sys.stderr.write("GUARD: la configuración de la guardia está rota: " + RUTA_CFG + " " + CFG_ROTA + ". Hasta que se arregle no valen sus reglas "
                     "de backups, así que bloqueo SOLO rm, dd, mkfs, wipefs y btrfs; el resto pasa. Cómo seguir: corregí ese archivo "
                     "(o que lo corrija la persona)." + (" | cmd: " + cmd[:300] if borra else "") + "\n")
    if borra:
        sys.exit(2)
rm_exento = rm_solo_temporal(cmd_t)
RM_GENERICOS = set(patterns[:3])
cmd_min = cmd_t.lower()  # Sway y sway dan lo mismo
sesion_patterns = [
    # pkill / killall con un patron que nombra la sesion
    r"(?<![\w-])(?:pkill|killall)\b[^|;&]*" + SESION_NOMBRES,
    # `qs` pelado (quickshell): sin `-c <nombre>` mata TODAS las shells; `qs -c <nombre>` es una shell puntual y pasa
    r"(?<![\w-])(?:pkill|killall)\b[^|;&]*(?<![\w-])qs(?![\w-])(?!\s+-c\s+\S)",
    # kill -9 -1: todos los procesos del usuario (`kill -1 1234` es SIGHUP a un pid y pasa)
    r"\bkill\s+(?:-\w+\s+)*-1\s*(?:$|[;&|)])",
    # pgrep / pidof / ps / grep canalizado a xargs kill
    r"(?<![\w-])(?:pgrep|pidof|ps|grep)\b[^;&]*" + SESION_NOMBRES + r"[^;&]*\|[^;&]*\bxargs\b[^;&]*\bkill\b",
    # kill con $(...) o `...` que busca la sesion
    r"\bkill\b[^;&|]*(?:\$\(|`)[^)`;&]*" + SESION_NOMBRES,
    # cortar la sesion desde adentro
    r"\bhyprctl\s+dispatch\s+exit\b",
    r"\bswaymsg\s+exit\b",
    r"\bloginctl\s+(?:terminate|kill)-(?:session|user)\b",
    r"\bsystemctl\b[^|;&]*\b(?:stop|restart|kill)\b[^|;&]*\b(?:sddm|gdm3?|lightdm|display-manager)(?:\.service)?\b",
    # parar la sesion grafica de systemd o el audio desde el administrador de servicios
    r"\bsystemctl\b[^|;&]*\b(?:stop|restart|kill|isolate)\b[^|;&]*\b(?:graphical-session|graphical|pipewire(?:-pulse)?|wireplumber)(?:\.target|\.service|\.socket)?(?![\w-])",
]
for p in sesion_patterns:
    if re.search(p, cmd_min):
        sys.stderr.write(
            "GUARD: esto mata o corta la sesion grafica (compositor, login manager, audio). "
            "Matá sólo PIDs que lanzaste vos (kill $PID). Patron: " + p + " | cmd: " + cmd[:300]
        )
        sys.exit(2)

for p in patterns:
    if rm_exento and p in RM_GENERICOS:
        continue
    if re.search(p, cmd_t):
        sys.stderr.write(
            "GUARD: comando potencialmente destructivo bloqueado por seguridad "
            "(modo asistente sin prompts). Confirma EXPLICITAMENTE con el usuario "
            "en voz/texto antes de ejecutarlo. Patron: " + p + " | cmd: " + cmd[:300]
        )
        sys.exit(2)
sys.exit(0)
'
rc=$?; }
[[ $rc -eq 0 || $rc -eq 2 ]] && exit $rc
# Sin python3, o se rompió: las mismas reglas en Node.
printf '%s' "$input" | "${PA_NODE:-node}" "$aqui/destructive-guard.mjs"
rc=$?
[[ $rc -eq 0 || $rc -eq 2 ]] && exit $rc
es_terminal || exit 0
sin_revisar "la guardia necesita python3 o node y ninguno de los dos pudo revisar el comando" "instalá python3 o node (o arreglá el PATH con el que arranca Claude); mientras tanto la persona puede correrlo en su propia terminal."
