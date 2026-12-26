#!/usr/bin/env bash
# instalar-producto.sh — deja Trama + pa/tablero andando en una máquina limpia (Ubuntu/WSL2, Debian, otra
# distro con systemd de usuario). Es el instalador del PRODUCTO; el de desarrollo (app/scripts/instalar.sh) sólo instala el lanzador y las unidades de un checkout.
#
#   instalar-producto.sh [--fuente DIR] [--app DIR]     instalación de usuario (sin sudo)
#   instalar-producto.sh --solo-apt [--usuario U]       sólo los paquetes del sistema (root); lo llama la carcasa con `wsl -u root`
#
# Idempotente (correrlo dos veces no rompe ni duplica) y sale 0 aunque algo de red falle: lo que no pudo hacer
# sale como AVISO y `trama-estado --json` dice qué quedó. Sale 2 sólo por uso o por una fuente rota, 1 si la
# versión nueva no está entera (no la pone) o si su motor no contestó (vuelve a la de antes) y 75 si había otro instalador andando (sólo por eso: la app reintenta).
#
#   --fuente DIR   árbol de `trama-exportar` (motor/ + app/), o el repo del motor suelto (bin/, hooks/, skills/…)
#                  (default: la raíz del checkout/árbol del propio script si trae motor/ y app/; si no, el motor suelto)
#   --app DIR      la app hilos con dist-electron/ (default: DIR/app de la fuente, o $TRAMA_APP)
#   --escritorio      también deja al día la app de escritorio (Electron + lanzador `trama`); es lo normal si hay sesión
#                     gráfica ($WAYLAND_DISPLAY o $DISPLAY): baja el binario de Electron a la copia estable
#                     (~/.local/share/trama/app), corre app/scripts/instalar.sh --raiz … --sin-motor y reinicia trama.service
#   --sin-escritorio  no toca la app de escritorio, aunque haya sesión gráfica
#   --solo-timers     sólo copia y activa los timers de usuario (trama-tope-juego, trama-motores-sesion) y sale
#   --preparar DIR    sólo compila la versión de esta fuente en DIR (una carpeta de trabajo de Trama; con --tag y --commit, que anota) y sale:
#                     0 si quedó lista, 1 si no, 75 si había otro instalador andando. No toca lo instalado ni reinicia nada. Lo corre la app, de fondo.
#   --preparada DIR   instala lo que dejó --preparar, si es de estas mismas fuentes y está completo; si no, compila como siempre
#   --confirmar       si la versión instalada quedó sin confirmar (un corte), la confirma o vuelve a la anterior. Sin la marca no hace nada.
#                     Lo corre trama-confirmar.service al iniciar la sesión, desde la copia ~/.local/share/trama/confirmar.sh.
# De a uno por vez: con otro instalador (o un --preparar) andando espera hasta 10 min (TRAMA_INSTALAR_ESPERA_S) y, si no termina, sale 75 sin tocar nada.
# Actualizar es un solo comando: `cd ~/Proyectos/trama; git pull; bash motor/scripts/instalar-producto.sh`
#
# Qué hace (usuario normal): node LTS en ~/.local si falta · `claude` y `agy` por sus instaladores oficiales si
# faltan · `dsh` (npm i -g --prefix ~/.local @deepseek-ai/dsh, para workers con modelos gratis) si falta y hay npm · symlinks en ~/.local/bin (pa, tablero, trama-estado, trama-motor, proyecto-ruta, reparto, workers,
# cuentas, gate) · hooks en
# ~/.claude/hooks y la skill trama-orquestar · destructive-guard (PreToolUse) y statusline-espejo registrados en
# ~/.claude/settings.json SIN pisar lo que hay · ~/CLAUDE.md y ~/GEMINI.md si no existen · ~/.config/trama/app ·
# registry.json vacío si falta · unit de usuario trama-motor.service (node <app>/dist-electron/motor.js, TRAMA_LOCAL=1).
# Si corre como root también hace el paso apt (y entonces instala TODO para root: sirve para contenedores).
# Nada de timers ni de repos remotos.
# TRAMA_SIN_REINICIO_VENTANA=1 no reinicia la ventana de trama al terminar (la usa la app al actualizarse a sí misma).
# TRAMA_MOTOR_ESPERA_S (60) es cada una de las dos esperas al motor nuevo antes de volver atrás; TRAMA_MOTOR_ESTABLE_S (5), cuánto tiene
# que seguir contestando para darlo por bueno.
# Entorno (pruebas): TRAMA_INSTALAR_CLI=0 no baja claude/agy/dsh · TRAMA_INSTALAR_DSH=0 no instala dsh · TRAMA_NODE_MAJOR (mínimo, default 22).
set -uo pipefail

FUENTE="" APP="" SOLO_APT=0 SOLO_TIMERS=0 USUARIO="" ESCRITORIO=auto PREPARAR="" PREPARADA="" TAG="" COMMIT="" CON_CANDADO=0 CONFIRMAR=0
ARGUMENTOS=("$@")
while (( $# )); do
  case "$1" in
    --con-candado) CON_CANDADO=1; shift ;;   # interno: ver `de_a_uno`
    --fuente)   FUENTE="${2:-}"; shift 2 || { echo "uso: --fuente DIR" >&2; exit 2; } ;;
    --app)      APP="${2:-}"; shift 2 || { echo "uso: --app DIR" >&2; exit 2; } ;;
    --solo-apt) SOLO_APT=1; shift ;;
    --solo-timers) SOLO_TIMERS=1; shift ;;
    --confirmar) CONFIRMAR=1; shift ;;
    --usuario)  USUARIO="${2:-}"; shift 2 || { echo "uso: --usuario U" >&2; exit 2; } ;;
    --escritorio)     ESCRITORIO=1; shift ;;
    --sin-escritorio) ESCRITORIO=0; shift ;;
    --preparar)  PREPARAR="${2:-}"; shift 2 || { echo "uso: --preparar DIR" >&2; exit 2; } ;;
    --preparada) PREPARADA="${2:-}"; shift 2 || { echo "uso: --preparada DIR" >&2; exit 2; } ;;
    --tag)       TAG="${2:-}"; shift 2 || { echo "uso: --tag vX.Y.Z" >&2; exit 2; } ;;
    --commit)    COMMIT="${2:-}"; shift 2 || { echo "uso: --commit SHA" >&2; exit 2; } ;;
    -h|--help)  sed -n '2,37p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "uso: instalar-producto.sh [--fuente DIR] [--app DIR] [--escritorio|--sin-escritorio] | --solo-apt [--usuario U]" >&2; exit 2 ;;
  esac
done

aviso() { echo "AVISO  $*" >&2; }
ok()    { echo "ok     $*"; }
hecho() { echo "hecho  $*"; }

# Lo que arranca la PC (las units) nunca se escribe encima: va a un temporal al lado, se compara y recién ahí se cambia. Con el disco lleno
# queda lo que había, entero.
_poner_temporal() { sync "$1" 2>/dev/null; mv -fT -- "$1" "$2"; }
# copiar_seguro <origen> <destino>
copiar_seguro() {
  local tmp="$2.tmp.$$"
  cp -- "$1" "$tmp" && cmp -s -- "$1" "$tmp" && _poner_temporal "$tmp" "$2" && return 0
  rm -f -- "$tmp"; return 1
}
# escribir_seguro <destino> <texto>
escribir_seguro() {
  local tmp="$1.tmp.$$"
  cat >"$tmp" <<<"$2" && cmp -s - "$tmp" <<<"$2" && _poner_temporal "$tmp" "$1" && return 0
  rm -f -- "$tmp"; return 1
}

# --- timers de usuario (trama-tope-juego, trama-motores-sesion) ------------------------------------------------
# Copia las 4 units de <fuente>/app/systemd/ a ~/.config/systemd/user, daemon-reload y enable --now de los timers.
# Lo corre toda instalación y actualización (también la que dispara la app), y `--solo-timers`. Sólo Linux: en
# Windows y macOS no hace nada. Idempotente. Si systemctl --user no anda, avisa por stderr y sigue (no corta nada).
TIMERS_UNIDADES=(trama-tope-juego.service trama-tope-juego.timer trama-motores-sesion.service trama-motores-sesion.timer)
timers_usuario() {
  [[ "$(uname -s)" == Linux ]] || return 0
  local u origen="$FUENTE/app/systemd" destino
  if ! command -v systemctl >/dev/null 2>&1 || ! systemctl --user show-environment >/dev/null 2>&1; then
    aviso "timers: sin systemd de usuario; trama-tope-juego y trama-motores-sesion no quedaron instalados"
    return 0
  fi
  for u in "${TIMERS_UNIDADES[@]}"; do
    [[ -f "$origen/$u" ]] || { aviso "timers: falta $origen/$u"; return 0; }
  done
  for u in "${TIMERS_UNIDADES[@]}"; do
    destino="$UNITS/$u"
    # Una copia vieja que es symlink (instalar.sh de un checkout) se reemplaza: cp escribiría dentro del checkout.
    [[ -L "$destino" ]] && rm -f "$destino"
    cp -f "$origen/$u" "$destino" || { aviso "timers: no pude copiar $u a $UNITS"; return 0; }
  done
  systemctl --user daemon-reload >/dev/null 2>&1 || aviso "timers: systemctl --user daemon-reload falló"
  if systemctl --user enable --now trama-tope-juego.timer trama-motores-sesion.timer >/dev/null 2>&1; then
    ok "timers: trama-tope-juego (cada 30 s) y trama-motores-sesion (diario, 10:00), activos"
  else
    aviso "timers: systemctl --user enable --now falló (journalctl --user -u trama-tope-juego)"
  fi
  return 0
}

# --- build de la app -------------------------------------------------------------------------------------
# El árbol exportado no trae dist/ ni dist-electron/ (el export los excluye): se compilan acá. La fuente puede ser de
# sólo lectura o de otro usuario, así que la instalada es una copia en ~/.local/share/trama/app. Deja APP apuntando ahí.
#
# Son dos mitades, y la instalada sólo la toca la segunda:
#   armar_app   deja la versión nueva ENTERA (fuentes, node_modules con su Electron, dist/ y dist-electron/) en <carpeta>/app. Lo que no
#               cambió de node_modules son los mismos archivos por enlace duro: no se baja ni ocupa de nuevo.
#   poner_app   cambia esa carpeta por la instalada de una (`intercambiar`) y reinicia el motor. Hasta ese instante todo sigue siendo la
#               versión de antes, package.json incluido; un corte antes no deja nada a medias y uno después deja la nueva entera.
# La de antes queda en preparada/anterior. Si el motor nuevo no atiende, vuelve (`volver_atras`); si atiende (`confirmar_motor`) la copia
# igual se queda hasta la instalación siguiente: desde la PC no se ve todo (el celular entra por Tailscale). Mientras no se confirma, la
# instalada lleva la marca `.sin-confirmar`: un corte lo termina de mirar trama-confirmar.service al iniciar la sesión, o la corrida siguiente.
# Las carpetas de trabajo viven en ~/.local/share/trama/preparada/<nombre>, cada una con la marca `.trama-preparada`: sin ella no se borra nada.
#   preparada/directa   la que arma una instalación común.
#   preparada/vX.Y.Z    la que la app preparó antes, de fondo (electron/preparar-trama.ts), con `--preparar`. Se usa con `--preparada` y sólo
#                       si `lista` (lo último que se escribe) dice que salió de estas mismas fuentes y el build está igual que al terminar.
# `.build-huella` es la de las fuentes (+ TRAMA_PAYLOAD_VERSION) y node_modules/.lock-huella la de las dependencias.
DATOS="$HOME/.local/share/trama"
INSTALADA="$DATOS/app"
REG_BUILD="$DATOS/.build.log"
MARCA=.trama-preparada
huella_app() {
  (
    cd "$1" 2>/dev/null || exit 1
    [[ -n "${TRAMA_PAYLOAD_VERSION:-}" ]] && printf 'payload:%s\n' "$TRAMA_PAYLOAD_VERSION"
    find package.json package-lock.json tsconfig.json tsconfig.node.json tsconfig.electron.json vite.config.ts index.html public src electron scripts \
      -type f 2>/dev/null | LC_ALL=C sort | xargs -r sha256sum
  ) | sha256sum | cut -c1-16
}
# La de lo compilado: con ella se sabe que lo preparado está como quedó (ni a medias ni tocado).
huella_build() {
  ( cd "$1" 2>/dev/null && find dist dist-electron -type f -print0 2>/dev/null | LC_ALL=C sort -z | xargs -0 -r sha256sum ) | sha256sum | cut -c1-16
}
# La huella de las dependencias: el lock SIN la versión de Trama, que cambia en cada versión aunque no cambie ningún paquete (con el lock
# entero, cada actualización borraba node_modules y volvía a poner Electron: 20 s de más, y la ventana sin su binario mientras tanto).
huella_deps() {
  "$NODE" -e '
    const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    delete j.version;
    if (j.packages && j.packages[""]) delete j.packages[""].version;
    process.stdout.write(require("crypto").createHash("sha256").update(JSON.stringify(j)).digest("hex").slice(0, 16));
  ' "$1" 2>/dev/null || true
}
# La de los paquetes que tiene puestos <app>. Una guardada por un instalador de antes (el sha del lock entero) vale como la de ahora si es
# la del lock que quedó instalado: así la primera actualización con esto tampoco reinstala.
deps_puestas() {
  local lock="$1/package-lock.json" guardada
  guardada="$(cat "$1/node_modules/.lock-huella" 2>/dev/null || true)"
  if [[ -n "$guardada" && -f "$lock" && "$guardada" == "$(sha256sum "$lock" | cut -c1-16)" ]]; then huella_deps "$lock"
  else printf '%s' "$guardada"; fi
}
# La versión de Electron que piden las dependencias de <node_modules>/electron, y si el binario que hay ahí es ése. La huella es esa versión;
# sin ella (o con la de antes, el sha del lock) valen las marcas del propio Electron: dist/version, y path.txt, lo último que escribe install.js.
version_electron() { "$NODE" -p 'require(process.argv[1]).version' "$1/package.json" 2>/dev/null || echo sin-version; }
electron_al_dia() {
  local ele="$1" v puesta
  [[ -x "$ele/dist/electron" ]] || return 1
  v="$(version_electron "$ele")"
  [[ "$(cat "$ele/.trama-huella" 2>/dev/null)" == "$v" ]] && return 0
  puesta="$(cat "$ele/dist/version" 2>/dev/null)"
  [[ -f "$ele/path.txt" && "${puesta#v}" == "$v" ]]
}
# Los mismos archivos por enlace duro; si el disco no los tiene, una copia.
copiar_enlazada() { cp -al "$1" "$2" 2>/dev/null || { rm -rf "$2"; cp -a "$1" "$2"; }; }
# Deja en <node_modules>/electron el binario de su versión. Se arma en una carpeta aparte y se cambia de una (mover): nunca se escribe
# encima del que corre la ventana, ni queda uno a medio escribir que ella pueda abrir (2026-12-23: «Text file busy», tres arranques
# caídos). Si <node_modules en uso> ya tiene esa versión, son esos mismos archivos por enlace duro: no se baja nada.
#   preparar_electron <node_modules> [<node_modules en uso>]
preparar_electron() {
  local ele="$1/electron" uso="${2:-$1}/electron" nuevo="$1/.electron-nuevo" v
  electron_al_dia "$ele" && return 0
  [[ -f "$ele/install.js" ]] || return 1
  v="$(version_electron "$ele")"
  rm -rf "$nuevo"; mkdir -p "$nuevo" || return 1
  if [[ "$uso" != "$ele" && "$(version_electron "$uso")" == "$v" ]] && electron_al_dia "$uso"; then
    copiar_enlazada "$uso/dist" "$nuevo/dist" || return 1
    cp -p "$uso/path.txt" "$nuevo/path.txt" 2>/dev/null || true
  else
    hecho "app: bajando Electron $v"
    # install.js escribe al lado suyo: corre desde una copia del paquete, que sigue dentro de node_modules y encuentra lo que importa.
    tar -C "$ele" --exclude=./dist --exclude=./path.txt --exclude=./.trama-huella -cf - . | tar -C "$nuevo" -xf - || return 1
    "$NODE" "$nuevo/install.js" >>"$REG_BUILD" 2>&1 || return 1
  fi
  [[ -x "$nuevo/dist/electron" ]] || return 1
  rm -rf "$ele/.dist-viejo"
  if [[ -e "$ele/dist" ]]; then mv "$ele/dist" "$ele/.dist-viejo" || return 1; fi
  if ! mv "$nuevo/dist" "$ele/dist"; then
    [[ ! -e "$ele/.dist-viejo" ]] || mv "$ele/.dist-viejo" "$ele/dist"
    return 1
  fi
  [[ ! -f "$nuevo/path.txt" ]] || mv -f "$nuevo/path.txt" "$ele/path.txt"
  rm -f "$ele/.trama-huella"   # puede ser un enlace duro al de la instalada: se reemplaza, no se escribe encima
  printf '%s\n' "$v" >"$ele/.trama-huella"
  rm -rf "$ele/.dist-viejo" "$nuevo"
}

# --- las carpetas de trabajo (preparada/<nombre>)
es_preparada() { [[ "$1" == "$DATOS/preparada/"?* && "${1#"$DATOS/preparada/"}" != */* && "${1##*/}" != .* && ! -L "$1" && -f "$1/$MARCA" ]]; }
# Borra una carpeta nuestra; la marca, al final (si se corta, lo que quede se sigue pudiendo borrar). Una que no tiene la marca no se toca.
borrar_preparada() {
  es_preparada "$1" || return 1
  # Primero: cortado a medio borrar, `recuperar_anterior` no tiene que tomar esto por la versión de antes.
  rm -f -- "$1/.sale"
  find "$1" -mindepth 1 -maxdepth 1 ! -name "$MARCA" -exec rm -rf -- {} + 2>/dev/null
  rm -rf -- "$1"
}
crear_preparada() {
  if [[ -e "$1" ]]; then borrar_preparada "$1" 2>/dev/null || rmdir -- "$1" 2>/dev/null || return 1; fi
  mkdir -p "$1" && : >"$1/$MARCA"
}

# Las marcas para la app (actualizacion-trama.ts, pasoDesdeLog): «motor» empieza cuando se lo reinicia, que es adentro de construir_app.
PASO_MOTOR=0
paso_motor() { (( PASO_MOTOR )) || echo "paso   motor"; PASO_MOTOR=1; }

# armar_app <fuente de la app> <carpeta de trabajo>: la versión nueva entera en <carpeta>/app. De la instalada sólo lee.
armar_app() {
  local src="$1" dir="$2" dst="$2/app" nm="$2/app/node_modules" lock_nueva
  mkdir -p "$dst" && : >"$REG_BUILD" || { aviso "app: no pude escribir en $dir"; return 1; }
  tar -C "$src" --exclude=./node_modules --exclude=./.git --exclude=./dist --exclude=./dist-electron \
    --exclude='./.build-*' --exclude=./.deps-nuevo --exclude=./.build.log --exclude=./.reinicio-pendiente -cf - . \
    | tar -C "$dst" -xf - || { aviso "app: no pude copiar $src a $dst"; return 1; }
  # Las novedades de cada versión: vite (vite.config.ts) lee ../CHANGELOG.md de donde compila. No entra en la huella (cambia con la versión).
  if [[ -f "$src/../CHANGELOG.md" ]]; then cp -f "$src/../CHANGELOG.md" "$dir/CHANGELOG.md"; fi
  if [[ -f "$src/../CHANGELOG.en.md" ]]; then cp -f "$src/../CHANGELOG.en.md" "$dir/CHANGELOG.en.md"; fi

  lock_nueva="$(huella_deps "$dst/package-lock.json")"
  if [[ -d "$INSTALADA/node_modules" && "${lock_nueva:-sin-lock}" == "$(deps_puestas "$INSTALADA")" ]] \
     && { [[ ! -d "$INSTALADA/node_modules/.bin" ]] || [[ -x "$INSTALADA/node_modules/.bin/tsc" && -x "$INSTALADA/node_modules/.bin/vite" ]]; }; then
    copiar_enlazada "$INSTALADA/node_modules" "$nm" || { aviso "app: no pude copiar los paquetes a $dst"; return 1; }
  else
    hecho "app: bajando los paquetes (cambiaron o faltaban)"
    # sin los scripts de instalación: el binario de Electron lo pone preparar_electron, y sólo si va la app de escritorio.
    ( cd "$dst" && ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm "c""i" --no-audit --no-fund --ignore-scripts >>"$REG_BUILD" 2>&1 ) \
      || { aviso "app: la compilación falló en npm ci (ver $REG_BUILD)"; return 1; }
    mkdir -p "$nm"
  fi
  rm -f "$nm/.lock-huella"
  printf '%s\n' "${lock_nueva:-sin-lock}" >"$nm/.lock-huella"
  # Sin el Electron que pide esta versión no se cambia nada si ya había una ventana andando; en una instalación nueva se sigue sin él (lo
  # avisa escritorio_app).
  if (( CON_ESCRITORIO )) && ! preparar_electron "$nm" "$INSTALADA/node_modules" && [[ -x "$INSTALADA/node_modules/electron/dist/electron" ]]; then
    aviso "app: no pude bajar Electron (ver $REG_BUILD)"
    return 1
  fi
  # Hasta acá, «bajando». La segunda línea es la marca que leen las versiones hasta la 0.3.89, que son las que corren este instalador.
  echo "paso   compilando"
  hecho "app: instalando dependencias y compilando en $dst (unos minutos)"
  if ! ( cd "$dst" && npm run build:junto >>"$REG_BUILD" 2>&1 ) || [[ ! -f "$dst/dist-electron/motor.js" || ! -f "$dst/dist/index.html" ]]; then
    aviso "app: la compilación falló (ver $REG_BUILD)"
    return 1
  fi
  huella_app "$dst" >"$dst/.build-huella"
  # Al disco antes de darla por buena: un corte de luz después del cambio no puede dejar archivos vacíos.
  timeout 60 sync -f "$dst" 2>/dev/null || true
}

# ¿Sirve lo que se preparó antes para instalar las fuentes de huella $2? Dice por qué no en NO_SIRVE.
NO_SIRVE=""
preparada_sirve() {
  local dir="$1" app="$1/app" dato valor de_fuentes="" de_build=""
  NO_SIRVE="no es una carpeta preparada por Trama"; es_preparada "$dir" || return 1
  NO_SIRVE="quedó a medias"; [[ -f "$dir/lista" && -f "$app/dist-electron/motor.js" && -f "$app/dist/index.html" ]] || return 1
  while read -r dato valor; do
    case "$dato" in fuentes) de_fuentes="$valor" ;; build) de_build="$valor" ;; esac
  done <"$dir/lista"
  NO_SIRVE="es de otra versión"; [[ -n "$2" && "$de_fuentes" == "$2" && "$(huella_app "$app")" == "$2" ]] || return 1
  NO_SIRVE="lo compilado no está completo"; [[ -n "$de_build" && "$(huella_build "$app")" == "$de_build" ]] || return 1
  NO_SIRVE="le faltan paquetes"; [[ "$(cat "$app/node_modules/.lock-huella" 2>/dev/null)" == "$(huella_deps "$app/package-lock.json")" ]] || return 1
  NO_SIRVE="le falta Electron"; if (( CON_ESCRITORIO )); then electron_al_dia "$app/node_modules/electron" || return 1; fi
  NO_SIRVE=""
}

# Cambia una carpeta por la otra de una (RENAME_EXCHANGE): en ningún instante falta alguna de las dos. Sin eso (un disco o un sistema que
# no lo tiene) son dos mudanzas seguidas del mismo proceso, y `recuperar_instalada` repara un corte justo en el medio.
intercambiar() {
  local a="$1" b="$2" era
  era="$(stat -c %i "$b")" || return 1
  mv --exchange --no-target-directory -- "$a" "$b" 2>/dev/null
  [[ "$(stat -c %i "$a" 2>/dev/null)" == "$era" ]] && return 0
  python3 -c '
import ctypes, os, sys
sys.exit(0 if ctypes.CDLL(None).renameat2(-100, os.fsencode(sys.argv[1]), -100, os.fsencode(sys.argv[2]), 2) == 0 else 1)' "$a" "$b" 2>/dev/null
  [[ "$(stat -c %i "$a" 2>/dev/null)" == "$era" ]] && return 0
  "$NODE" -e '
    const fs = require("fs"), [a, b] = process.argv.slice(1), vieja = a + ".vieja";
    fs.renameSync(b, vieja);
    try { fs.renameSync(a, b); } catch (e) { fs.renameSync(vieja, b); throw e; }
    fs.renameSync(vieja, a);' "$a" "$b" 2>>"$REG_BUILD"
}
recuperar_instalada() {
  local v
  [[ ! -e "$INSTALADA" ]] || return 0
  for v in "$DATOS"/preparada/*/app.vieja; do
    [[ -d "$v" ]] && es_preparada "${v%/*}" && mv -T -- "$v" "$INSTALADA" && { ok "app: repuse la versión de antes (un cambio había quedado cortado)"; return 0; }
  done
  return 0
}

# El motor pasa a lo que hay instalado. `.reinicio-pendiente` viaja adentro de la versión nueva: si algo corta entre el cambio y el
# reinicio, la próxima corrida lo ve y lo termina, en vez de decir «ya está» con el motor viejo andando.
reiniciar_motor() {
  if systemctl --user is-active --quiet trama-motor.service 2>/dev/null; then
    paso_motor
    systemctl --user try-restart trama-motor.service >/dev/null 2>&1 || { aviso "systemctl --user try-restart trama-motor falló"; return 0; }
  fi
  rm -f "$INSTALADA/.reinicio-pendiente"
}

# ¿Está entera la app de <carpeta>, y es la de esa huella? Dice qué le falta en NO_ENTERA.
NO_ENTERA=""
esta_entera() {
  local f
  for f in dist-electron/motor.js dist-electron/main.js dist/index.html .build-huella; do
    NO_ENTERA="falta $f"; [[ -f "$1/$f" ]] || return 1
  done
  NO_ENTERA="falta node_modules"; [[ -d "$1/node_modules" ]] || return 1
  NO_ENTERA="es de otras fuentes"; [[ -n "$2" && "$(cat "$1/.build-huella")" == "$2" ]] || return 1
  NO_ENTERA=""
}

# poner_app <carpeta de trabajo> <huella>: su app pasa a ser la instalada. Sale 3, sin cambiar nada, si no está entera: es lo último que se
# mira antes del cambio, pase lo que haya pasado en esa carpeta desde que se compiló.
poner_app() {
  local nueva="$1/app"
  esta_entera "$nueva" "$2" || return 3
  : >"$nueva/.reinicio-pendiente" || return 1
  if [[ -e "$INSTALADA" ]]; then
    local tailnet=""
    if grep -qsx tailnet "$INSTALADA/.sin-confirmar" || motor_por_tailnet; then tailnet=tailnet; fi
    confirmar_la_de_antes
    printf '%s\n' "$tailnet" >"$nueva/.sin-confirmar" || return 1
    red_de_arranque "$nueva"
    # Por si la luz se corta entre el cambio y `guardar_anterior` (ver `recuperar_anterior`): en esta carpeta queda la de antes.
    : >"$1/.sale" && printf '%s\n' "${1##*/}" >"$nueva/.por-guardar" || return 1
    timeout 60 sync -f "$nueva" 2>/dev/null || true
    intercambiar "$nueva" "$INSTALADA" || return 1
    guardar_anterior "$1"
    rm -f "$INSTALADA/.por-guardar" "$ANTERIOR/.sale"
  else
    mv -T -- "$nueva" "$INSTALADA" || return 1
    borrar_preparada "$ANTERIOR" || true
  fi
  reiniciar_motor
}

# La versión que se acaba de sacar (<carpeta de trabajo>/app) queda en preparada/anterior, que no la pisa ninguna otra corrida. Si la que
# se sacó nunca se confirmó y ya hay una guardada, vale la guardada: es la última que se sabe que andaba.
ANTERIOR="$DATOS/preparada/anterior"
guardar_anterior() {
  [[ "$1" != "$ANTERIOR" ]] || return 0
  if [[ -e "$1/app/.sin-confirmar" && -f "$ANTERIOR/app/dist-electron/motor.js" ]]; then borrar_preparada "$1" || true; return 0; fi
  # Se cambian de una y la vieja se borra después: borrar tarda, y un corte en el medio no puede dejar sin ninguna copia.
  if es_preparada "$ANTERIOR" && intercambiar "$1" "$ANTERIOR"; then borrar_preparada "$1" || true; return 0; fi
  borrar_preparada "$ANTERIOR" || true
  [[ -e "$ANTERIOR" ]] || mv -T -- "$1" "$ANTERIOR" || aviso "no pude guardar la versión de antes en $ANTERIOR"
}
# Un cambio cortado antes de guardar la de antes la deja en la carpeta de trabajo (marcada `.sale`), que la corrida siguiente borraría:
# se guarda primero.
recuperar_anterior() {
  local dir NODE="${NODE:-$(command -v node 2>/dev/null || true)}"
  [[ -f "$INSTALADA/.por-guardar" ]] || return 0
  dir="$DATOS/preparada/$(head -n 1 "$INSTALADA/.por-guardar")"
  # Vacía (un corte sin llegar al disco): la carpeta se reconoce por su `.sale`.
  if [[ "$dir" == "$DATOS/preparada/" ]]; then
    for dir in "$DATOS"/preparada/*; do [[ "$dir" != "$ANTERIOR" && -e "$dir/.sale" ]] && break; done
  fi
  if [[ -e "$dir/.sale" ]] && es_preparada "$dir"; then
    # Sin cambio de una son tres mudanzas: cortada antes de la última, la de antes se llama app.vieja.
    [[ -e "$dir/app" || ! -d "$dir/app.vieja" ]] || mv -T -- "$dir/app.vieja" "$dir/app"
    if [[ -f "$dir/app/dist-electron/motor.js" ]]; then
      guardar_anterior "$dir"
      ok "app: guardé la versión de antes (un cambio había quedado cortado)"
    fi
  fi
  rm -f "$INSTALADA/.por-guardar" "$ANTERIOR/.sale"
}
hay_anterior() { [[ -e "$INSTALADA/.sin-confirmar" && -f "$ANTERIOR/app/dist-electron/motor.js" ]] && es_preparada "$ANTERIOR"; }

# Lo que queda en las carpetas de trabajo cuando la instalada ya es la buena; `directa` puede ser de una corrida que se cortó entre el
# cambio y el reinicio. Si el motor no se pudo reiniciar se deja: la versión de antes, que es la que corre, está ahí.
borrar_trabajo() {
  [[ ! -e "$INSTALADA/.reinicio-pendiente" ]] || return 0
  borrar_preparada "$DATOS/preparada/directa" || true
  [[ -z "$PREPARADA" ]] || borrar_preparada "$PREPARADA" || true
}

# --- ¿el motor atiende? -----------------------------------------------------------------------------------
# Barato: un GET (o un connect) al motor, no el trama-estado entero (que además pregunta a claude, agy y ollama) 20 veces.
# Primero el socket (`$XDG_RUNTIME_DIR/trama/motor.sock`, rutas.ts: carpetaMotor): el loopback sólo existe con TRAMA_LOCAL=1.
# Cualquier respuesta HTTP, aun un 4xx, cuenta como vivo (igual que trama-estado). Deja en MOTOR_VIA por dónde contestó.
MOTOR_VIA=""
motor_arriba() {
  local puerto="${TRAMA_PUERTO:-8791}" sock="${HILOS_LOCAL:-${XDG_RUNTIME_DIR:-${TMPDIR:-/tmp}/trama-$(id -u)}/trama}/motor.sock"
  MOTOR_VIA=""
  if [[ -S "$sock" ]]; then
    if command -v curl >/dev/null 2>&1; then
      [[ "$(curl -s -o /dev/null --max-time 2 --unix-socket "$sock" -w '%{http_code}' "http://localhost/" 2>/dev/null)" != 000 ]] && { MOTOR_VIA="socket"; return 0; }
    elif command -v python3 >/dev/null 2>&1; then
      python3 -c 'import socket,sys; s=socket.socket(socket.AF_UNIX); s.settimeout(2); s.connect(sys.argv[1])' "$sock" 2>/dev/null && { MOTOR_VIA="socket"; return 0; }
    fi
  fi
  if command -v curl >/dev/null 2>&1; then
    [[ "$(curl -s -o /dev/null --max-time 2 -w '%{http_code}' "http://127.0.0.1:$puerto/" 2>/dev/null)" != 000 ]] || return 1
  else
    ( exec 3<>"/dev/tcp/127.0.0.1/$puerto" ) 2>/dev/null || return 1
  fi
  MOTOR_VIA="127.0.0.1:$puerto"
}
# ¿Atiende de verdad? Contesta, y un rato después sigue contestando el mismo proceso: uno que arranca y se cae (systemd lo vuelve a
# levantar) no vale. motor_atiende <plazo en segundos>
ESPERA_MOTOR="${TRAMA_MOTOR_ESPERA_S:-60}" ESTABLE_MOTOR="${TRAMA_MOTOR_ESTABLE_S:-5}"
[[ "$ESPERA_MOTOR" =~ ^[0-9]+$ ]] || ESPERA_MOTOR=60
[[ "$ESTABLE_MOTOR" =~ ^[0-9]+$ ]] || ESTABLE_MOTOR=5
pid_motor() { systemctl --user show -p MainPID --value trama-motor.service 2>/dev/null || true; }
motor_atiende() {
  local hasta=$((SECONDS + $1)) pid
  while :; do
    if motor_arriba; then
      pid="$(pid_motor)"
      sleep "$ESTABLE_MOTOR"
      motor_arriba && [[ "$(pid_motor)" == "$pid" ]] && return 0
    fi
    (( SECONDS < hasta )) || return 1
    sleep 1
  done
}
# Un motor lento en una PC cargada no es uno roto: pasado el plazo se le vuelve a preguntar otro tanto antes de darlo por caído.
motor_nuevo_atiende() {
  motor_atiende "$ESPERA_MOTOR" && return 0
  ok "el motor nuevo todavía no contesta: espero un poco más antes de volver atrás"
  motor_atiende "$ESPERA_MOTOR"
}
reiniciar_del_todo() {
  if systemctl --user show-environment >/dev/null 2>&1; then
    # Un motor que se cayó muchas veces queda «failed» y systemd no lo arranca sin esto.
    systemctl --user reset-failed trama-motor.service >/dev/null 2>&1 || true
    systemctl --user restart trama-motor.service >/dev/null 2>&1 || aviso "no arrancó trama-motor.service (journalctl --user -u trama-motor)"
  else
    trama-motor stop >/dev/null 2>&1 || true
    trama-motor start >/dev/null 2>&1 || aviso "trama-motor start falló"
  fi
}
# ¿Atiende también por la tailnet (el celular)? Sólo si Ajustes lo prendió (remoto.json), y por la IP de Tailscale de esta máquina.
motor_por_tailnet() {
  local conf="${HILOS_STATE:-$HOME/.local/state/hilos}/remoto.json" puerto ip
  [[ -f "$conf" && -n "$NODE" ]] && command -v curl >/dev/null 2>&1 || return 1
  puerto="$("$NODE" -p 'const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    j.activo === false || !(j.dispositivos || []).length ? "" : j.puerto' "$conf" 2>/dev/null)"
  [[ "$puerto" =~ ^[0-9]+$ ]] || return 1
  ip="$(timeout 5 "${HILOS_TAILSCALE:-tailscale}" ip -4 2>/dev/null | head -n 1)"
  [[ -n "$ip" && "$(curl -s -o /dev/null --noproxy '*' --max-time 5 -w '%{http_code}' "http://$ip:$puerto/" 2>/dev/null)" != 000 ]]
}
# La marca dice `tailnet` si antes del cambio se atendía por ahí. Si ahora no, se avisa y nada más: puede ser Tailscale caído.
# No empieza con «AVISO  app», que la app toma como que la instalación falló.
avisar_sin_tailnet() {
  grep -qsx tailnet "$INSTALADA/.sin-confirmar" || return 0
  local hasta=$((SECONDS + ESPERA_MOTOR))
  until motor_por_tailnet; do
    (( SECONDS < hasta )) || {
      aviso "celular: antes Trama atendía por Tailscale y ahora no contesta por ahí. No volví atrás sola (puede ser Tailscale caído); la versión de antes quedó en $ANTERIOR/app"
      return 0
    }
    sleep 1
  done
}
# Con --confirmar lo que se dice va al journal. La app se entera por el registro de la actualización (actualizacion-trama.ts), si la
# hubo desde ahí: así la versión que se sacó queda rechazada y no se vuelve a ofrecer.
sumar_al_registro() {
  local reg="${HILOS_STATE:-$HOME/.local/state/hilos}/trama-actualizacion.log"
  [[ -f "$reg" ]] || return 0
  [[ -z "$(tail -c 1 "$reg")" ]] || echo >>"$reg"
  printf '%s\n' "$1" >>"$reg" || aviso "no pude anotarlo en $reg"
}
# El motor nuevo no atiende: vuelve la carpeta de antes (con sus node_modules y su Electron) y la unit que había. Se hace una sola vez y sale
# con error. No toca nada de la persona: sólo la carpeta de la app y la unit que genera este script.
# La que se acaba de sacar deja de ser «respaldo» y «anterior» en arranque.json: la 0.4.2 y la 0.4.3 la tomaban como a dónde volver.
olvidar_en_arranque() {
  local reg="${HILOS_STATE:-$HOME/.local/state/hilos}/arranque.json" NODE="${NODE:-$(command -v node 2>/dev/null || true)}"
  [[ -f "$reg" && -n "$NODE" && -n "$1" ]] || return 0
  "$NODE" -e '
    const fs = require("fs");
    const [reg, version] = process.argv.slice(1);
    const e = JSON.parse(fs.readFileSync(reg, "utf8"));
    for (const k of ["respaldo", "anterior"]) if (e[k]?.version === version) e[k] = null;
    fs.writeFileSync(reg + ".tmp", JSON.stringify(e));
    fs.renameSync(reg + ".tmp", reg);
  ' "$reg" "$1" 2>/dev/null || aviso "app: no pude limpiar $reg"
}

volver_atras() {
  local unit="$UNITS/trama-motor.service" como="ya está andando" sacada
  sacada="$(sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$INSTALADA/package.json" 2>/dev/null | head -n 1)"
  intercambiar "$ANTERIOR/app" "$INSTALADA" || { aviso "app: el motor nuevo no contestó y no pude volver a la versión de antes (quedó en $ANTERIOR/app)"; exit 1; }
  rm -f "$INSTALADA/.sin-confirmar" "$INSTALADA/.reinicio-pendiente"
  olvidar_en_arranque "$sacada"
  # Antes de reiniciar: el motor de antes lo lee al arrancar.
  (( ! CONFIRMAR )) || sumar_al_registro "AVISO  app: la versión nueva no arrancó, el motor no contestó: volví a la versión de antes"
  if [[ -s "$ANTERIOR/unidad" ]] && ! cmp -s "$ANTERIOR/unidad" "$unit"; then
    if copiar_seguro "$ANTERIOR/unidad" "$unit"; then systemctl --user daemon-reload >/dev/null 2>&1
    else aviso "motor: no pude reponer la unit de antes (¿disco lleno?): queda la de la versión nueva"; fi
  fi
  reiniciar_del_todo
  motor_atiende "$ESPERA_MOTOR" || como=""
  # Al iniciar la sesión la ventana ya puede haber arrancado con la versión que se acaba de sacar.
  (( ! CONFIRMAR )) || systemctl --user try-restart trama.service >/dev/null 2>&1 || true
  borrar_preparada "$ANTERIOR" || true
  if [[ -n "$como" ]]; then aviso "app: la versión nueva no arrancó, el motor no contestó: volví a la versión de antes, que ya está andando"
  else aviso "app: la versión nueva no arrancó: volví a la versión de antes, pero el motor todavía no contesta. Reiniciá la PC"; fi
  exit 1
}
# Con el motor nuevo atendiendo se saca la marca (la copia de antes queda); si no atiende, vuelve. Si el reinicio había fallado, lo que
# contesta puede ser el motor viejo: la marca se deja y lo mira la próxima corrida.
confirmar_motor() {
  motor_nuevo_atiende || volver_atras
  [[ -e "$INSTALADA/.reinicio-pendiente" ]] && return 0
  avisar_sin_tailnet
  rm -f "$INSTALADA/.sin-confirmar"
}
# Una marca de una instalación que se cortó: si ya se había reiniciado y su motor atiende, es buena, y es la que hay que guardar al cambiarla.
confirmar_la_de_antes() {
  [[ -e "$INSTALADA/.sin-confirmar" && ! -e "$INSTALADA/.reinicio-pendiente" ]] || return 0
  ! motor_atiende 0 || rm -f "$INSTALADA/.sin-confirmar"
}
# Antes de cambiar de versión: deja puesto quien la mire si la PC se apaga antes de confirmarla (una copia de este script, que no
# depende de la fuente, y su unit).
red_de_arranque() {
  local origen="$1/systemd/trama-confirmar.service"
  [[ -f "$origen" ]] && command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1 || return 0
  copiar_seguro "${BASH_SOURCE[0]}" "$DATOS/confirmar.sh" && copiar_seguro "$origen" "$UNITS/trama-confirmar.service" \
    && systemctl --user daemon-reload >/dev/null 2>&1 && systemctl --user enable trama-confirmar.service >/dev/null 2>&1 \
    || aviso "arranque: no pude dejar trama-confirmar.service: si la PC se apaga antes de confirmar la versión nueva, no se revisa sola"
}

# Sale 3 si la versión nueva no estaba entera al ir a ponerla: ahí la instalación termina con error.
construir_app() {
  local src="$1" dst="$INSTALADA" dir="" nueva puso
  recuperar_instalada
  [[ -f "$dst/dist-electron/motor.js" ]] && APP="$dst"
  [[ -f "$src/package.json" ]] || { aviso "app: $src no tiene package.json, no puedo compilar"; return 1; }
  [[ -n "$NODE" ]] || { aviso "app: sin node no puedo compilar"; return 1; }
  command -v npm >/dev/null 2>&1 || { aviso "app: falta npm"; return 1; }
  nueva="$(huella_app "$src")"
  if esta_entera "$dst" "$nueva"; then
    [[ ! -e "$dst/.reinicio-pendiente" ]] || reiniciar_motor
    borrar_trabajo
    ok "app compilada en $dst"
    APP="$dst"
    return 0
  fi
  if [[ -n "$PREPARADA" ]]; then
    if preparada_sirve "$PREPARADA" "$nueva"; then dir="$PREPARADA"; ok "app: ya estaba preparada en $dir"
    else ok "app: lo preparado no se usa ($NO_SIRVE); la compilo ahora"; fi   # `ok`, no `aviso`: la app lee «AVISO  app…» como falla
  fi
  if [[ -z "$dir" ]]; then
    dir="$DATOS/preparada/directa"
    crear_preparada "$dir" || { aviso "app: no puedo usar $dir (existe y no la creó Trama)"; return 1; }
    armar_app "$src" "$dir" || { borrar_preparada "$dir"; return 1; }
  fi
  # Lo de antes se borra recién con el motor reiniciado (corría desde ahí): quedó en $dir/app.
  poner_app "$dir" "$nueva"; puso=$?
  if (( puso == 3 )); then
    borrar_preparada "$dir"
    aviso "app: la versión nueva no quedó entera ($NO_ENTERA): no cambié nada, sigue la de antes"
    return 3
  elif (( puso )); then
    recuperar_instalada
    [[ ! -e "$dst" ]] || borrar_preparada "$dir"   # si no se pudo reponer, la de antes sigue ahí adentro: no se borra
    aviso "app: no pude cambiar la versión instalada (ver $REG_BUILD)"
    return 1
  fi
  borrar_trabajo
  ok "app compilada en $dst"
  APP="$dst"
}

# --preparar <carpeta>: arma la versión de esta fuente ahí y nada más. No toca la instalada, ni el motor, ni ningún archivo de la persona.
preparar_app() {
  local dir="$PREPARAR"
  es_preparada "$dir" || { aviso "app: $dir no es una carpeta de trabajo de Trama"; return 1; }
  [[ -n "$APP" && -f "$APP/package.json" ]] || { aviso "app: la fuente no trae app/package.json"; return 1; }
  NODE="$(command -v node 2>/dev/null || true)"
  [[ -n "$NODE" ]] && command -v npm >/dev/null 2>&1 || { aviso "app: sin node y npm no puedo compilar"; return 1; }
  # La app lo corre sin sesión gráfica a la vista: si la instalada tiene ventana, ésta también la necesita.
  [[ ! -x "$INSTALADA/node_modules/electron/dist/electron" ]] || CON_ESCRITORIO=1
  REG_BUILD="$DATOS/.preparar.log"
  rm -rf -- "$dir/app" "$dir/lista"
  armar_app "$APP" "$dir" || { rm -rf -- "$dir/app"; return 1; }
  printf 'tag %s\ncommit %s\nfuentes %s\nbuild %s\n' "$TAG" "$COMMIT" "$(cat "$dir/app/.build-huella")" "$(huella_build "$dir/app")" >"$dir/lista.tmp" \
    && mv -f "$dir/lista.tmp" "$dir/lista" || { aviso "app: no pude anotar lo preparado en $dir"; return 1; }
  ok "app: preparada en $dir"
}
CON_ESCRITORIO=0
if [[ "$ESCRITORIO" == 1 || ( "$ESCRITORIO" == auto && ( -n "${WAYLAND_DISPLAY:-}" || -n "${DISPLAY:-}" ) ) ]]; then CON_ESCRITORIO=1; fi

# --- de a un instalador por vez --------------------------------------------------------------------------
# Dos a la vez comparten `preparada/directa` y la instalada: uno rearmaba la carpeta que el otro estaba por poner, y quedaba instalada una app
# sin build (2026-12-23). El candado es un flock en ~/.local/share/trama/.instalar.lock. Este proceso lo toma y sólo espera; el trabajo va en
# un hijo (`--con-candado`) que cierra ese descriptor apenas arranca, así no lo hereda nada de lo que lanza (el motor, la ventana, systemctl).
# Antes de cerrarlo se lo deja a un cuidador (`cuidar_candado`) que vive lo mismo que el hijo: si matan sólo al que espera, el candado sigue
# tomado hasta que el trabajo termine; si matan al hijo, se suelta. Se toma antes de tocar nada, para la instalación entera y para --preparar. El archivo no se borra nunca (con otro
# inodo habría dos candados); adentro dice quién lo tiene. Sin `flock`, o si el disco no lo soporta, se sigue sin candado y se dice: en una
# PC así no puede quedar sin poder instalarse, y `esta_entera` igual mira la carpeta justo antes de ponerla.
de_a_uno() {
  local candado="$DATOS/.instalar.lock" espera="${TRAMA_INSTALAR_ESPERA_S:-600}" quien sale
  [[ "$espera" =~ ^[0-9]+$ ]] || espera=600
  if ! command -v flock >/dev/null 2>&1; then
    ok "sin candado (falta flock, del paquete util-linux): no corras otra instalación de Trama a la vez"
    return 0
  fi
  if ! mkdir -p "$DATOS" || ! { exec 9>>"$candado"; } 2>/dev/null; then ok "sin candado: no pude abrir $candado"; return 0; fi
  flock -n 9 2>/dev/null; sale=$?
  if (( sale == 1 )); then
    quien="$(head -n 1 "$candado" 2>/dev/null)"; quien="${quien:-otra instalación de Trama}"
    ok "espero a que termine $quien (hasta $espera s)"
    flock -w "$espera" 9 2>/dev/null; sale=$?
    if (( sale == 1 )); then
      quien="$(head -n 1 "$candado" 2>/dev/null)"
      aviso "app: no toqué nada, sigue andando ${quien:-otra instalación de Trama}; probá de nuevo cuando termine"
      exit 75
    fi
  fi
  if (( sale )); then ok "sin candado: flock no anda en $DATOS"; exec 9>&-; return 0; fi
  : >"$candado"
  bash "${BASH_SOURCE[0]}" --con-candado ${ARGUMENTOS[@]+"${ARGUMENTOS[@]}"}
  exit $?
}
# En el hijo: anota quién trabaja (el proceso que hay que mirar, o cortar) y deja el candado en manos del cuidador.
cuidar_candado() {
  local quien
  { : >&9; } 2>/dev/null || return 0
  if (( CONFIRMAR )); then quien="la revisión de la versión nueva al iniciar la sesión"
  elif [[ -n "$PREPARAR" ]]; then quien="la preparación de ${TAG:-$PREPARAR}"; else quien="la instalación desde ${FUENTE:-${APP:-$(dirname "${BASH_SOURCE[0]}")}}"; fi
  printf '%s (proceso %s, desde las %s)\n' "$quien" "$$" "$(date +%H:%M)" >"$DATOS/.instalar.lock"
  ( while kill -0 "$$" 2>/dev/null; do sleep 1 9>&-; done ) </dev/null >/dev/null 2>&1 &
  CUIDADOR=$!
  exec 9>&-
  trap 'kill -KILL "$CUIDADOR" 2>/dev/null; wait "$CUIDADOR" 2>/dev/null' EXIT
}
# Sin marca no hay nada que confirmar: ni se espera el candado.
if (( CONFIRMAR )) && [[ ! -e "$INSTALADA/.sin-confirmar" ]]; then exit 0; fi
if (( CON_CANDADO )); then cuidar_candado; elif (( ! SOLO_APT && ! SOLO_TIMERS )); then de_a_uno; fi

(( SOLO_APT || SOLO_TIMERS )) || recuperar_anterior

# --- --confirmar: lo que quedó sin mirar por un corte ------------------------------------------------------
if (( CONFIRMAR )); then
  hay_anterior || exit 0
  export PATH="$HOME/.local/bin:$PATH"
  UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
  NODE="$(command -v node 2>/dev/null || true)"
  [[ ! -e "$INSTALADA/.reinicio-pendiente" ]] || reiniciar_motor
  confirmar_motor
  exit 0
fi

# --- paso apt (root) -------------------------------------------------------------------------------------
paquetes_apt() {
  command -v apt-get >/dev/null 2>&1 || { aviso "no hay apt-get: instalá a mano git, jq, curl, python3, gawk, flock (util-linux) y xz"; return; }
  export DEBIAN_FRONTEND=noninteractive
  local falta=() p
  for p in git jq curl ca-certificates python3 gawk util-linux xz-utils procps uuid-runtime; do
    dpkg -s "$p" >/dev/null 2>&1 || falta+=("$p")
  done
  if (( ${#falta[@]} )); then
    apt-get update -qq >/dev/null 2>&1 || aviso "apt-get update falló (¿sin red?)"
    apt-get install -y -qq --no-install-recommends "${falta[@]}" >/dev/null 2>&1 \
      && hecho "apt: ${falta[*]}" || aviso "apt-get install ${falta[*]} falló"
  else
    ok "apt: paquetes ya instalados"
  fi
  # WSL2: systemd de usuario es lo que mantiene vivo al motor. Sin él, trama-motor start lo lanza suelto.
  if grep -qi microsoft /proc/version 2>/dev/null; then
    if ! grep -Eqi '^\s*systemd\s*=\s*true' /etc/wsl.conf 2>/dev/null; then
      printf '\n[boot]\nsystemd=true\n' >>/etc/wsl.conf
      hecho "/etc/wsl.conf: systemd=true (hay que reiniciar WSL: 'wsl --shutdown' desde Windows)"
    else
      ok "/etc/wsl.conf: systemd=true"
    fi
  fi
  if [[ -n "$USUARIO" ]] && command -v loginctl >/dev/null 2>&1; then
    loginctl enable-linger "$USUARIO" >/dev/null 2>&1 && ok "linger de $USUARIO" || aviso "loginctl enable-linger $USUARIO falló (sin systemd todavía)"
  fi
}

if (( SOLO_APT )); then
  (( EUID == 0 )) || { echo "instalar-producto.sh: --solo-apt hay que correrlo como root (wsl -u root …)" >&2; exit 2; }
  paquetes_apt
  exit 0
fi
[[ -z "$PREPARAR" ]] && (( EUID == 0 )) && paquetes_apt

# --- fuente ----------------------------------------------------------------------------------------------
AQUI="$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/.." && pwd -P)"
# Desde motor/scripts/ de un checkout (o de un árbol exportado) completo la fuente es la RAÍZ, no motor/: así se compila la app
# y se anota el checkout. Sólo el motor suelto (sin app/package.json al lado) queda como fuente él mismo.
if [[ -z "$FUENTE" ]]; then
  if [[ "$(basename "$AQUI")" == motor && -x "$(dirname "$AQUI")/motor/bin/pa" && -f "$(dirname "$AQUI")/app/package.json" ]]; then FUENTE="$(dirname "$AQUI")"
  else FUENTE="$AQUI"; fi
fi
FUENTE="$(cd "$FUENTE" 2>/dev/null && pwd -P)" || { echo "instalar-producto.sh: no existe la fuente '$FUENTE'" >&2; exit 2; }
# El árbol exportado es <fuente>/{motor,app}; el repo del motor suelto es la fuente misma. Desde motor/scripts/ el
# script se encuentra a sí mismo en <fuente>/motor.
if   [[ -x "$FUENTE/motor/bin/pa" ]]; then MOTOR="$FUENTE/motor"; [[ -n "$APP" ]] || APP="$FUENTE/app"
elif [[ -x "$FUENTE/bin/pa" ]];       then MOTOR="$FUENTE"
  [[ -n "$APP" ]] || { [[ -f "$(dirname "$FUENTE")/app/dist-electron/motor.js" ]] && APP="$(dirname "$FUENTE")/app"; }
else echo "instalar-producto.sh: '$FUENTE' no tiene bin/pa ni motor/bin/pa" >&2; exit 2; fi
[[ -n "$APP" ]] || APP="${TRAMA_APP:-}"
[[ -z "$APP" ]] || APP="$(cd "$APP" 2>/dev/null && pwd -P || echo "$APP")"
if [[ -n "$PREPARAR" ]]; then
  export PATH="$HOME/.local/bin:$PATH"
  preparar_app; exit $?
fi
# Dentro de un worktree de pa los enlaces se romperían cuando se lo borre: sólo pasa por error.
if [[ "$MOTOR" == */pa/worktrees/* ]]; then aviso "la fuente $MOTOR es un worktree de pa: los enlaces quedan ahí"; fi

BIN="$HOME/.local/bin"
HOOKS="$HOME/.claude/hooks"
SKILLS="$HOME/.claude/skills"
CONF="${XDG_CONFIG_HOME:-$HOME/.config}/trama"
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mal=0
mkdir -p "$BIN" "$HOOKS" "$SKILLS" "$CONF" "$UNITS"
export PATH="$BIN:$PATH"
if (( SOLO_TIMERS )); then timers_usuario; exit 0; fi
timers_usuario

# De dónde se instaló: la app (aviso de "hay una Trama nueva") lee ~/.config/trama/checkout para saber en qué checkout
# hacer `git fetch --tags` + checkout del tag + este mismo script. Sólo si la fuente es un checkout git de Trama
# (no un worktree de pa ni un payload sin .git); si no, se borra la nota vieja y la app no avisa (no hay de dónde actualizar).
if [[ -e "$FUENTE/.git" && -f "$FUENTE/motor/scripts/instalar-producto.sh" && "$FUENTE" != */pa/worktrees/* ]]; then
  printf '%s\n' "$FUENTE" >"$CONF/checkout.tmp" && mv -f "$CONF/checkout.tmp" "$CONF/checkout" \
    && ok "checkout anotado: $CONF/checkout" || aviso "no pude anotar el checkout en $CONF/checkout"
else
  rm -f "$CONF/checkout"
fi

# enlazar <origen absoluto> <carpeta destino> [nombre]
enlazar() {
  local origen="$1" ruta="$2/${3:-$(basename "$1")}"
  if [[ ! -e "$origen" ]]; then aviso "falta $origen"; mal=1; return; fi
  # El lanzador que dejó una Trama en AppImage (app/electron/comandos-instalar.ts) es nuestro: se reemplaza por el enlace.
  [[ -f "$ruta" && ! -L "$ruta" ]] && grep -qs '^# trama-comando-appimage' "$ruta" && rm -f "$ruta"
  if [[ -e "$ruta" && ! -L "$ruta" ]]; then aviso "no toco $ruta (no es un symlink; movelo a mano)"; mal=1; return; fi
  if [[ -L "$ruta" && "$(readlink -f "$ruta")" == "$(readlink -f "$origen")" ]]; then ok "$ruta"; return; fi
  ln -sfn "$origen" "$ruta" && hecho "enlace $ruta -> $origen"
}

# --- dependencias de runtime de pa ------------------------------------------------------------------------
# Sin alguna, pa falla a mitad de camino con un "command not found" poco claro: se avisa acá, con cómo instalarla.
# No corta la instalación (sale 0 igual): quien instala sin sudo puede pedirle los paquetes a quien administra la máquina.
revisar_deps() {
  local falta=() v
  command -v uuidgen >/dev/null 2>&1 || falta+=("uuidgen (uuid-runtime)")
  command -v flock   >/dev/null 2>&1 || falta+=("flock (util-linux)")
  command -v git     >/dev/null 2>&1 || falta+=("git")
  command -v curl    >/dev/null 2>&1 || falta+=("curl")
  command -v gawk    >/dev/null 2>&1 || { awk --version 2>&1 | grep -qi 'GNU Awk' || falta+=("gawk"); }
  if command -v jq >/dev/null 2>&1; then
    v="$(jq --version 2>/dev/null | sed -E 's/^jq-?//')"
    [[ "$v" =~ ^([0-9]+)\.([0-9]+) ]] && (( BASH_REMATCH[1] > 1 || ( BASH_REMATCH[1] == 1 && BASH_REMATCH[2] >= 6 ) )) \
      || falta+=("jq >= 1.6 (tengo '${v:-?}')")
  else falta+=("jq >= 1.6"); fi
  if (( ${#falta[@]} )); then
    aviso "faltan programas que pa necesita: ${falta[*]}. En Debian/Ubuntu: sudo apt-get install git jq curl gawk util-linux uuid-runtime (o instalar-producto.sh --solo-apt como root)."
    mal=1
  else ok "dependencias de pa (uuidgen, flock, git, gawk, jq, curl)"; fi
}
revisar_deps

# --- node LTS --------------------------------------------------------------------------------------------
MIN_NODE="${TRAMA_NODE_MAJOR:-22}"
major_node() { command -v node >/dev/null 2>&1 && node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0; }
instalar_node() {
  local arq ver base tmp
  case "$(uname -m)" in x86_64|amd64) arq=x64 ;; aarch64|arm64) arq=arm64 ;; *) aviso "node: arquitectura $(uname -m) sin build oficial"; return ;; esac
  command -v curl >/dev/null 2>&1 && command -v xz >/dev/null 2>&1 || { aviso "node: faltan curl o xz (corré el paso apt: instalar-producto.sh --solo-apt)"; return; }
  ver="$(curl -fsSL --max-time 30 https://nodejs.org/dist/index.json 2>/dev/null \
        | python3 -c 'import json,sys; print(next(r["version"] for r in json.load(sys.stdin) if r["lts"]))' 2>/dev/null)"
  [[ "$ver" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || { aviso "node: no pude averiguar la versión LTS (¿sin red?)"; return; }
  base="$HOME/.local/lib/node-$ver-linux-$arq"
  if [[ ! -x "$base/bin/node" ]]; then
    tmp="$(mktemp -d)"
    if curl -fsSL --max-time 300 "https://nodejs.org/dist/$ver/node-$ver-linux-$arq.tar.xz" | tar -xJ -C "$tmp" 2>/dev/null; then
      mkdir -p "$HOME/.local/lib"; rm -rf "$base"; mv "$tmp/node-$ver-linux-$arq" "$base"
    else aviso "node: la descarga de $ver falló"; rm -rf "$tmp"; return; fi
    rm -rf "$tmp"
  fi
  local b; for b in node npm npx; do ln -sfn "$base/bin/$b" "$BIN/$b"; done
  hecho "node $ver en $base (enlazado en $BIN)"
}
if (( "$(major_node)" >= MIN_NODE )); then ok "node $(node -v)"
else instalar_node; fi
NODE="$(command -v node 2>/dev/null || true)"
if [[ -z "$NODE" ]] || (( "$(major_node)" < MIN_NODE )); then aviso "node >= $MIN_NODE no disponible: el motor no va a arrancar"; NODE=""; fi

# --- claude y agy (instaladores oficiales, sin sudo) -----------------------------------------------------
bajar_cli() {   # <binario> <url> <nombre>
  command -v "$1" >/dev/null 2>&1 && { ok "$1 ya está instalado ($(command -v "$1"))"; return; }
  [[ "${TRAMA_INSTALAR_CLI:-1}" == 0 ]] && { aviso "$3: no instalado (TRAMA_INSTALAR_CLI=0)"; return; }
  command -v curl >/dev/null 2>&1 || { aviso "$3: falta curl"; return; }
  if curl -fsSL --max-time 60 "$2" | bash >/dev/null 2>&1 && command -v "$1" >/dev/null 2>&1; then hecho "$3 instalado"
  else aviso "$3: el instalador oficial falló ($2); instalalo a mano"; fi
}
bajar_cli claude https://claude.ai/install.sh "claude (Claude Code)"
bajar_cli agy https://antigravity.google/cli/install.sh "agy (Antigravity CLI)"

# --- dsh (DeepSeek Harness): el motor para modelos gratis (OpenCode, Ollama) o DeepSeek --------------------------
# npm nuevo bloquea los scripts de instalación que no están en allowScripts: sin los de dsh-subprocess-local y node-pty
# dsh no puede correr comandos (el bash de sus herramientas).
DSH_SCRIPTS="--allow-scripts=@deepseek-ai/dsh-subprocess-local,koffi,node-pty,@google/genai,protobufjs"
# `npm i -g --prefix ~/.local @deepseek-ai/dsh`: con el prefijo propio no hace falta sudo (el npm global de un node del
# sistema escribe en /usr/lib) y deja `dsh` en ~/.local/bin. No es fatal: sin npm o sin red queda el AVISO y `pa -m dsh:…`
# explica qué falta. TRAMA_INSTALAR_DSH=0 (o TRAMA_INSTALAR_CLI=0) no lo instala. Las keys no se piden acá:
# Ajustes > Modelos de la app, o ~/.config/trama/claves.env (ver «Usar Trama gratis» en el README).
DSH_RESUMEN=""
instalar_dsh() {
  local d
  d="$(command -v dsh 2>/dev/null || true)"; [[ -n "$d" ]] || { [[ -x "$BIN/dsh" ]] && d="$BIN/dsh"; }
  if [[ -n "$d" ]]; then ok "dsh ya está instalado ($d)"; DSH_RESUMEN="dsh: instalado ($d)"; return; fi
  if [[ "${TRAMA_INSTALAR_CLI:-1}" == 0 || "${TRAMA_INSTALAR_DSH:-1}" == 0 ]]; then
    aviso "dsh: no instalado (TRAMA_INSTALAR_CLI=0 o TRAMA_INSTALAR_DSH=0)"; DSH_RESUMEN="dsh: sin instalar (para correr workers con modelos gratis: npm i -g --prefix ~/.local @deepseek-ai/dsh)"; return
  fi
  if ! command -v npm >/dev/null 2>&1; then
    aviso "dsh: falta npm (viene con node): después, npm i -g --prefix ~/.local @deepseek-ai/dsh"; DSH_RESUMEN="dsh: sin instalar (falta npm)"; return
  fi
  echo "dsh: instalando @deepseek-ai/dsh en ~/.local (puede tardar un par de minutos)…"
  if timeout 900 npm i -g --prefix "$HOME/.local" --no-fund --no-audit "$DSH_SCRIPTS" @deepseek-ai/dsh >/dev/null 2>&1 && [[ -x "$BIN/dsh" ]]; then
    hecho "dsh instalado ($BIN/dsh)"; DSH_RESUMEN="dsh: instalado ahora ($BIN/dsh)"
  else
    aviso "dsh: npm i -g --prefix ~/.local @deepseek-ai/dsh falló (¿sin red?); instalalo a mano para usar workers con modelos gratis"
    DSH_RESUMEN="dsh: no se pudo instalar (npm i -g --prefix ~/.local @deepseek-ai/dsh)"
  fi
}
instalar_dsh

# --- piezas del motor ------------------------------------------------------------------------------------
for b in pa tablero trama-estado trama-motor; do enlazar "$MOTOR/bin/$b" "$BIN"; done
# Los que un payload viejo puede no traer (se enlazan sólo si están). reparto es el que más duele:
# sin él `pa` no puede elegir modelo por cupo, cae a los defaults y manda todo a Claude, así que un
# líder Gemini no logra lanzar workers (lo encontró un tercero con la 0.1.2).
for b in proyecto-ruta workers reparto cuentas gate; do [[ -e "$MOTOR/bin/$b" ]] && enlazar "$MOTOR/bin/$b" "$BIN"; done
# pantalla: el control de pantalla de los workers de frontend (#1869).
[[ -e "$MOTOR/bin/pantalla" ]] && enlazar "$MOTOR/bin/pantalla" "$BIN"
for h in latido.sh destructive-guard.sh statusline-espejo.sh resumen-modelos.mjs hook-compactando.mjs cierre-cupo.mjs cierre-cupo-textos.mjs ajustes-guard.mjs; do [[ -e "$MOTOR/hooks/$h" ]] && enlazar "$MOTOR/hooks/$h" "$HOOKS"; done
enlazar "$MOTOR/skills/trama-orquestar" "$SKILLS"

# Plugin de agy para los workers Gemini (misma receta que instalar.sh): carpeta real con symlinks adentro.
if command -v agy >/dev/null 2>&1 && [[ -d "$MOTOR/agy/pa-worker" && -e "$MOTOR/hooks/agy-pa.sh" ]]; then
  PLUG="$HOME/.gemini/config/plugins/pa-worker"
  mkdir -p "$PLUG"
  enlazar "$MOTOR/agy/pa-worker/plugin.json" "$PLUG"
  enlazar "$MOTOR/agy/pa-worker/hooks.json" "$PLUG"
  enlazar "$MOTOR/hooks/agy-pa.sh" "$PLUG"
  if [[ -L "$PLUG/skills" && "$(readlink "$PLUG/skills")" == "$SKILLS" ]]; then ok "$PLUG/skills"
  elif [[ -e "$PLUG/skills" && ! -L "$PLUG/skills" ]]; then aviso "no toco $PLUG/skills (no es un symlink)"; mal=1
  else ln -sfn "$SKILLS" "$PLUG/skills" && hecho "enlace $PLUG/skills -> $SKILLS"; fi
fi

# Guardia de PreToolUse de Codex. La confianza la guarda Codex desde /hooks.
codex_home="${CODEX_HOME:-$HOME/.codex}"
if [[ -n "$NODE" && -d "$codex_home" && -f "$MOTOR/hooks/registrar-guardia-codex.mjs" ]]; then
  if alta_codex="$("$NODE" "$MOTOR/hooks/registrar-guardia-codex.mjs" "$codex_home" "$NODE" 2>&1)"; then
    [[ -z "$alta_codex" ]] || hecho "$alta_codex"
  else aviso "$alta_codex"; mal=1; fi
fi

# --- ~/.claude/settings.json: se agrega, nunca se pisa ---------------------------------------------------
CFG="$HOME/.claude/settings.json"
registrar_hooks() {
  command -v jq >/dev/null 2>&1 || { aviso "jq no está: no registré los hooks en $CFG"; return; }
  [[ -s "$CFG" ]] || echo '{}' >"$CFG"
  jq -e 'type == "object"' "$CFG" >/dev/null 2>&1 || { aviso "$CFG no es un JSON válido: no lo toqué (registrá a mano destructive-guard.sh y statusline-espejo.sh)"; return; }
  local guard="$HOOKS/destructive-guard.sh" espejo="$HOOKS/statusline-espejo.sh" nuevo
  nuevo="$(jq --arg guard "$guard" --arg espejo "$espejo" '
      def esguard: (.command? // "") | tostring | test("destructive-guard\\.(sh|mjs)");
      def conguard: (.hooks? | if type == "array" then . else [] end) | any(.[]; esguard);
      (if ([.hooks.PreToolUse[]?.hooks[]?.command // empty] | any(test("destructive-guard\\.sh")))
       then . else .hooks.PreToolUse = ((.hooks.PreToolUse // []) + [{matcher: "Bash|Read|Grep|Glob", hooks: [{type: "command", command: ("bash " + ($guard | @sh))}]}]) end)
      # El guard ve también Read, Grep y Glob (candado de Privado), sin cambiarle el matcher a hooks ajenos.
      | (if any(.hooks.PreToolUse[]?; conguard and ((.matcher // "") | . == "" or . == "*" or test("Read"))) or (any(.hooks.PreToolUse[]?; conguard) | not) then .
         else ([.hooks.PreToolUse | to_entries[] | select(.value | .matcher == "Bash" and conguard and all(.hooks[]; esguard)) | .key] | first) as $i
         | if $i != null then .hooks.PreToolUse[$i].matcher = "Bash|Read|Grep|Glob"
           else ([.hooks.PreToolUse[].hooks[]? | select(esguard) | .command] | first) as $c
           | .hooks.PreToolUse += [{matcher: "Read|Grep|Glob", hooks: [{type: "command", command: $c}]}] end end)
      | (if ((.statusLine.command // "") | test("statusline-espejo\\.sh")) then .
         elif (.statusLine.type // "command") == "command" and ((.statusLine.command // "") != "")
           then .statusLine.command = ("bash " + ($espejo | @sh) + " bash -c " + (.statusLine.command | @sh))
         elif (.statusLine // null) == null then .statusLine = {type: "command", command: ("bash " + ($espejo | @sh))}
         else . end)' "$CFG")" || { aviso "jq falló sobre $CFG: no lo toqué"; return; }
  if [[ "$(jq -S . <<<"$nuevo")" == "$(jq -S . "$CFG")" ]]; then ok "$CFG ya engancha los hooks"; return; fi
  [[ "$(jq -S . "$CFG")" == "{}" ]] || cp -n "$CFG" "$CFG.trama-bak-$(date +%Y%m%d)" 2>/dev/null || true
  # Si settings.json es un symlink (dotfiles, stow), se escribe el ARCHIVO al que apunta: un mv sobre el enlace lo
  # reemplazaba por un archivo común y lo dejaba afuera del repo de dotfiles.
  local destino; destino="$(readlink -f "$CFG" 2>/dev/null || echo "$CFG")"
  printf '%s\n' "$nuevo" >"$destino.tmp.$$" && mv -f "$destino.tmp.$$" "$destino" && hecho "$CFG: destructive-guard y statusline-espejo registrados (copia: $CFG.trama-bak-$(date +%Y%m%d))"
}
registrar_hooks

# Resumen de modelos para el líder (SessionStart, sólo `startup` y `compact`): en Node (`resumen-modelos.mjs`, sin jq ni `timeout` en el hook),
# aparte de registrar_hooks, que el port de app/electron/cli/hooks.ts replica 1 a 1 (ahí `registrarCompactacionEnAjustes`). Un registro de antes
# con el `resumen-modelos.sh` o sin matcher pasa a este.
registrar_resumen() {
  local resumen="$HOOKS/resumen-modelos.mjs" nuevo destino
  [[ -e "$resumen" ]] && command -v node >/dev/null 2>&1 && command -v jq >/dev/null 2>&1 && [[ -s "$CFG" ]] && jq -e 'type == "object"' "$CFG" >/dev/null 2>&1 || return 0
  nuevo="$(jq --arg resumen "$resumen" '
      def mio: ((.command // "") | test("resumen-modelos\\.(sh|mjs)"));
      if ([.hooks.SessionStart[]? | select(.matcher == "startup|compact") | .hooks[]? | select((.command // "") | test("resumen-modelos\\.mjs"))] | length) > 0 then .
      else .hooks.SessionStart = ([(.hooks.SessionStart // [])[] | if (.hooks | type) == "array" then (.hooks |= map(select(mio | not))) | select((.hooks | length) > 0) else . end]
        + [{matcher: "startup|compact", hooks: [{type: "command", command: ("node " + ($resumen | @sh)), timeout: 10}]}]) end' "$CFG")" || return 0
  [[ "$nuevo" == "$(jq . "$CFG")" ]] && return 0
  destino="$(readlink -f "$CFG" 2>/dev/null || echo "$CFG")"
  printf '%s\n' "$nuevo" >"$destino.tmp.$$" && mv -f "$destino.tmp.$$" "$destino" && hecho "$CFG: resumen-modelos registrado (SessionStart del líder, al arrancar y tras compactar)"
}
registrar_resumen

# Cierre por cupo (PostToolUse y UserPromptSubmit): avisa a las sesiones del `claude` oficial cuando a su suscripción le queda poco cupo.
# Va con `node` (no hay versión bash) y aparte de registrar_hooks, igual que registrar_resumen; app/electron/cli/hooks.ts lo replica.
registrar_cierre() {
  local cierre="$HOOKS/cierre-cupo.mjs" nuevo destino
  [[ -e "$cierre" ]] && command -v node >/dev/null 2>&1 && command -v jq >/dev/null 2>&1 && [[ -s "$CFG" ]] && jq -e 'type == "object"' "$CFG" >/dev/null 2>&1 || return 0
  nuevo="$(jq --arg cierre "$cierre" '
      reduce ("PostToolUse", "UserPromptSubmit") as $e (.;
        if ([.hooks[$e][]?.hooks[]?.command // empty] | any(test("cierre-cupo\\.(sh|mjs)"))) then .
        else .hooks[$e] = ((.hooks[$e] // []) + [{hooks: [{type: "command", command: ("node " + ($cierre | @sh)), timeout: 10}]}]) end)' "$CFG")" || return 0
  [[ "$nuevo" == "$(jq . "$CFG")" ]] && return 0
  destino="$(readlink -f "$CFG" 2>/dev/null || echo "$CFG")"
  printf '%s\n' "$nuevo" >"$destino.tmp.$$" && mv -f "$destino.tmp.$$" "$destino" && hecho "$CFG: cierre-cupo registrado (PostToolUse y UserPromptSubmit)"
}
registrar_cierre

# Los ajustes que limitan al agente (PreToolUse): un líder que quiera cambiar settings, hooks, MCP o permisos pide el sí de la persona.
# Sólo lo que edita: lo de la terminal y las lecturas lo mira destructive-guard, que ya corre ahí. Un registro de antes pasa a este.
# Con `node`, como registrar_cierre; app/electron/cli/hooks.ts lo replica (`registrarAjustesGuardEnAjustes`).
registrar_ajustes() {
  local guardia="$HOOKS/ajustes-guard.mjs" nuevo destino
  [[ -e "$guardia" ]] && command -v node >/dev/null 2>&1 && command -v jq >/dev/null 2>&1 && [[ -s "$CFG" ]] && jq -e 'type == "object"' "$CFG" >/dev/null 2>&1 || return 0
  nuevo="$(jq --arg guardia "$guardia" '
      def mio: (.command? // "") | tostring | test("ajustes-guard\\.mjs");
      def conmio: (.hooks? | type) == "array" and any(.hooks[]; mio);
      {matcher: "PowerShell|Edit|Write|MultiEdit|NotebookEdit", hooks: [{type: "command", command: ("node " + ($guardia | @sh)), timeout: 10}]} as $grupo
      | if [.hooks.PreToolUse[]? | select(conmio)] == [$grupo] then .
        else .hooks.PreToolUse = ([.hooks.PreToolUse[]? | if conmio then (.hooks |= map(select(mio | not))) | select(.hooks | length > 0) else . end] + [$grupo]) end' "$CFG")" || return 0
  [[ "$nuevo" == "$(jq . "$CFG")" ]] && return 0
  destino="$(readlink -f "$CFG" 2>/dev/null || echo "$CFG")"
  printf '%s\n' "$nuevo" >"$destino.tmp.$$" && mv -f "$destino.tmp.$$" "$destino" && hecho "$CFG: ajustes-guard registrado (PreToolUse: cambiar los ajustes del agente pide tu sí)"
}
registrar_ajustes

# --- home: líder genérico (sólo si no existen) -----------------------------------------------------------
for p in CLAUDE.md GEMINI.md; do
  if [[ -e "$HOME/$p" ]]; then ok "$HOME/$p ya existe (no lo toco)"
  elif [[ -f "$MOTOR/plantillas/home/$p" ]]; then cp "$MOTOR/plantillas/home/$p" "$HOME/$p" && hecho "$HOME/$p (plantilla)"
  else aviso "falta la plantilla $MOTOR/plantillas/home/$p"; fi
done

# --- estado mínimo ---------------------------------------------------------------------------------------
REG="${PROYECTOS_REGISTRY:-$HOME/.config/proyectos/registry.json}"
if [[ ! -e "$REG" ]]; then mkdir -p "$(dirname "$REG")"; echo '{"projects":[]}' >"$REG"; hecho "$REG (vacío: agregá tus proyectos)"; else ok "$REG"; fi

if ! grep -qs 'trama:path' "$HOME/.bashrc" 2>/dev/null; then
  printf '\n# trama:path\ncase ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) export PATH="$HOME/.local/bin:$PATH" ;; esac\n' >>"$HOME/.bashrc" \
    && hecho "$HOME/.bashrc: ~/.local/bin en el PATH"
fi

# --- cuentas de Claude de una Trama vieja (si existe su carpeta) ------------------------------------------
# Copia (nunca mueve) las credenciales a cuentas propias; sin carpeta vieja no hace nada y repetirlo no duplica.
VIEJAS="$HOME/.local/state/hilos/perfiles_claude"
if [[ -d "$VIEJAS" && -x "$MOTOR/bin/cuentas" ]]; then
  if IMP="$("$MOTOR/bin/cuentas" importar-perfiles --json 2>/dev/null)"; then
    N="$(printf '%s\n' "$IMP" | sed -n 's/.*"importadas": \([0-9][0-9]*\).*/\1/p')"
    if [[ "${N:-0}" -gt 0 ]]; then hecho "Se importaron $N cuentas de tu Trama anterior"; else ok "cuentas de la Trama anterior: nada nuevo que importar"; fi
  else aviso "no pude importar las cuentas de la Trama anterior (cuentas importar-perfiles)"; fi
fi

APP_FUENTE="$APP"
if [[ -n "$APP" && -f "$APP/package.json" ]]; then
  construir_app "$APP" || { (( $? != 3 )) || exit 1; }
fi

# --- el motor --------------------------------------------------------------------------------------------
paso_motor
if [[ -z "$APP" || ! -f "$APP/dist-electron/motor.js" ]]; then
  aviso "no encontré la app (dist-electron/motor.js) en '${APP:-?}': pasala con --app DIR; sin ella no se instala la unit del motor"
else
  echo "$APP" >"$CONF/app"
  if [[ -n "$NODE" ]]; then
    unit="$UNITS/trama-motor.service"
    # La interfaz exige un token por instalación (~/.config/trama/token; 'trama-motor abrir' lo pone en la URL). Excepción en WSL:
    # la carcasa de Windows (windows/src/main.js) todavía abre http://localhost:8791 sin token. Quien porte Windows tiene que
    # abrir /?t=<token> (lo lee con `wsl cat ~/.config/trama/token`) y entonces se borra este TRAMA_TOKEN=0.
    SIN_TOKEN=""
    if grep -qi microsoft /proc/version 2>/dev/null; then SIN_TOKEN=$'# WSL: la carcasa de Windows aún no manda el token (ver instalar-producto.sh).\nEnvironment=TRAMA_TOKEN=0\n'; fi
    contenido="$(cat <<EOF
[Unit]
Description=Trama: el motor (líderes, workers y la interfaz en http://localhost:8791)
# Generada por instalar-producto.sh; se pisa en cada corrida.
StartLimitIntervalSec=20
StartLimitBurst=15

[Service]
Environment=HILOS_MOTOR=1
# El motor no se relanza solo fuera de la unidad.
Environment=TRAMA_UNIDAD=1
# La interfaz en 127.0.0.1:8791 (la abre la carcasa de Windows, o el navegador).
Environment=TRAMA_LOCAL=1
${SIN_TOKEN}Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=$NODE $APP/dist-electron/motor.js
Restart=always
RestartSec=2
# 3 = ya había un motor escuchando: no se insiste.
RestartPreventExitStatus=3
SuccessExitStatus=3
# Sólo el proceso del motor: los workers que lanza (pa, con setsid) quedan en este cgroup y sobreviven al relanzo.
KillMode=process
OOMPolicy=continue
# systemd-oomd: el motor, último (los chats van en su propio scope, electron/scope.ts).
ManagedOOMPreference=avoid
TimeoutStopSec=30

[Install]
WantedBy=default.target
EOF
)"
    cambio=0
    # La unit que había viaja con la versión de antes, por si hay que volver a ella: sin esa copia no se pisa.
    if hay_anterior && [[ -f "$unit" && ! -e "$ANTERIOR/unidad" ]] && ! copiar_seguro "$unit" "$ANTERIOR/unidad"; then
      aviso "motor: no pude guardar la unit de antes (¿disco lleno?): dejo la que está"; mal=1
    elif cmp -s - "$unit" <<<"$contenido"; then ok "$unit"
    elif escribir_seguro "$unit" "$contenido"; then hecho "unit $unit"; cambio=1
    else aviso "motor: no pude escribir $unit (¿disco lleno?): queda la que estaba"; mal=1; fi
    if systemctl --user show-environment >/dev/null 2>&1; then
      (( cambio )) && systemctl --user daemon-reload
      systemctl --user enable trama-motor.service >/dev/null 2>&1 || aviso "systemctl --user enable trama-motor falló"
      if (( cambio )); then systemctl --user restart trama-motor.service >/dev/null 2>&1 || aviso "no arrancó trama-motor.service (journalctl --user -u trama-motor)"
      else systemctl --user start trama-motor.service >/dev/null 2>&1 || aviso "no arrancó trama-motor.service (journalctl --user -u trama-motor)"; fi
    else
      aviso "no hay systemd de usuario en esta sesión: lanzo el motor suelto con 'trama-motor start' (en WSL2 activá systemd: --solo-apt lo deja en /etc/wsl.conf)"
      trama-motor start >/dev/null 2>&1 || aviso "trama-motor start falló"
    fi
    if [[ "$APP" == "$INSTALADA" ]] && hay_anterior; then confirmar_motor
    else for _ in $(seq 1 20); do motor_arriba && break; sleep 1; done; fi
    motor_arriba && ok "motor vivo (${MOTOR_VIA})" || aviso "el motor no responde todavía (ni por el socket ni en http://127.0.0.1:${TRAMA_PUERTO:-8791})"
  fi
fi

# --- la app de escritorio (Electron) -----------------------------------------------------------------------
# La ventana corre la copia estable de ~/.local/share/trama/app (la que acaba de compilar construir_app), así que
# actualizar es esto y nada más. Todo lo que falle es aviso: el motor ya quedó instalado.
escritorio_app() {
  local dst="$HOME/.local/share/trama/app" ele inst
  echo "paso   ventana"   # marca para la app (pasoDesdeLog): empieza el paso «ventana»
  [[ "$APP" == "$dst" && -f "$dst/dist/index.html" ]] || { aviso "app de escritorio: la app no está compilada en $dst"; return 1; }
  [[ -n "$NODE" ]] || { aviso "app de escritorio: sin node"; return 1; }
  ele="$dst/node_modules/electron"
  # Lo normal es que construir_app ya lo haya dejado puesto; acá, sólo si faltaba (la app se había instalado sin escritorio).
  if ! electron_al_dia "$ele"; then
    [[ -f "$ele/install.js" ]] || { aviso "app de escritorio: no hay $ele/install.js (¿falló npm ci?)"; return 1; }
    preparar_electron "$dst/node_modules" || { aviso "app de escritorio: no pude bajar Electron (ver $REG_BUILD)"; return 1; }
  fi
  inst="$APP_FUENTE/scripts/instalar.sh"
  [[ -f "$inst" ]] || inst="$dst/scripts/instalar.sh"
  [[ -f "$inst" ]] || { aviso "app de escritorio: no encuentro app/scripts/instalar.sh"; return 1; }
  bash "$inst" --raiz "$dst" --sin-motor >>"$REG_BUILD" 2>&1 \
    || { aviso "app de escritorio: instalar.sh falló (ver $REG_BUILD)"; return 1; }
  # Si la ventana estaba andando, que pase a la versión nueva.
  # TRAMA_SIN_REINICIO_VENTANA=1 (la app que se actualiza a sí misma): no se reinicia la ventana que corre este instalador.
  [[ "${TRAMA_SIN_REINICIO_VENTANA:-}" == 1 ]] || systemctl --user try-restart trama.service >/dev/null 2>&1 || true
  ok "app de escritorio: $dst (lanzador ~/.local/bin/trama)"
}
if (( CON_ESCRITORIO )); then
  escritorio_app || true
fi

echo "--- trama-estado"
trama-estado 2>/dev/null || true
[[ -n "$DSH_RESUMEN" ]] && echo "$DSH_RESUMEN · keys y modelos gratis: «Usar Trama gratis» en el README, o Ajustes > Modelos en la app"
(( mal )) && aviso "quedó algo sin hacer (ver arriba)"
echo "listo. Para abrir la interfaz: trama-motor abrir"
exit 0
