#!/usr/bin/env bash
# latido.sh <archivo-heartbeat> <pre|post> — hook de PreToolUse/PostToolUse para los workers de `pa`.
#
# Dos trabajos en un solo hook:
#
# 1. LATIDO. El JSON de un worker headless recién existe cuando termina, así que desde afuera no
#    se puede distinguir "está compilando hace 4 minutos" de "se colgó hace 22". Antes eso se
#    adivinaba leyendo el transcript jsonl con tail+jq; era frágil (había que ADIVINAR qué archivo
#    estaba escribiendo) y no decía la edad del último paso. Este hook escribe una línea por evento
#    en un archivo chico que `workers` lee sin abrir el transcript.
#    `envuelo=1` lo escribe PreToolUse (la herramienta arranca), `envuelo=0` PostToolUse (terminó).
#    Con eso `workers` dice "Bash 'cargo test' en curso hace 4m" o "sin eventos hace 22m, nada en
#    vuelo" — que es el caso colgado.
#
# 2. GUARDIA DE GIT. `git stash` y `git add -A` dentro de un worker se comen el trabajo sin
#    commitear de OTRA sesión que esté tocando el mismo repo: el worker stashea para aislarse, lo
#    matás en el medio, y el trabajo ajeno queda en el stash, invisible en el working tree y sin
#    que nada falle. Era un consejo en el SKILL; acá es código. exit 2 = bloquear + devolverle el
#    motivo al modelo.
#
# El archivo de heartbeat y la fase vienen por argumento (no por env): el JSON de --settings que
# arma `pa` los tiene horneados, así que el hook no depende de que el env llegue hasta el hook.
set -uo pipefail

hb="${1:-}"
fase="${2:-pre}"
modo="${3:-}"      # "leer" en los workers de `pa --leer`
entrada="$(cat)"

# Nombre del dueño: TRAMA_DUENO -> `dueno` de perfil.json -> $USER con mayúscula inicial -> "el usuario".
# Sólo se llama al armar un mensaje de bloqueo (el hook corre en cada herramienta: nada de forks antes).
nombre_dueno() {
  local n="${TRAMA_DUENO:-}" p u
  if [[ -z "$n" ]]; then
    p="${TRAMA_PERFIL:-${XDG_CONFIG_HOME:-$HOME/.config}/trama/perfil.json}"
    [[ -r "$p" ]] && n="$(jq -r '.dueno // empty' "$p" 2>/dev/null)"
  fi
  if [[ -z "$n" ]]; then u="${USER:-$(id -un 2>/dev/null)}"; [[ -n "$u" ]] && n="${u^}"; fi
  printf '%s' "${n:-el usuario}"
}

# 3. GUARDIA DE --leer. `pa --leer` le da Bash al worker para consultar hilos y para git de lectura: sin Bash no hay
#    `git log/diff/show`, los objetos de git están comprimidos, y Read/Grep no los tocan (el
#    2026-09-14 tres auditorías de rama volvieron diciendo que no pudieron hacer nada). Es una
#    ALLOWLIST: lo que no está acá se bloquea, incluido todo lo que no se reconoce. Una denylist
#    reabría la puerta trasera de escritura que --leer existe para cerrar.
pa_de_lectura() {   # "$@" = tokens del segmento (ya sabemos que $1 == pa)
  local sub="${2:-}" id a v
  if [[ "$sub" == --hilos ]]; then
    shift 2
    for a in "$@"; do
      [[ "$a" == --json || "$a" == --todo ]] || return 1
    done
    return 0
  fi
  if [[ "$sub" == --hilo ]]; then
    id="${3:-}"
    if [[ "$id" =~ ^\'([^\']+)\'$ ]]; then id="${BASH_REMATCH[1]}"
    elif [[ "$id" =~ ^\"([^\"]+)\"$ ]]; then id="${BASH_REMATCH[1]}"
    fi
    [[ "$id" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]] || return 1
    shift 3
    while (( $# )); do
      case "$1" in
        --json) shift ;;
        -n|--antes|--tope)
          v="${2:-}"
          [[ "$v" =~ ^[0-9]+$ ]] || return 1
          shift 2 ;;
        *) return 1 ;;
      esac
    done
    return 0
  fi
  return 1
}
git_de_lectura() {   # $1 = comando; 0 sólo si es consulta de pa o git de lectura, con pipes opcionales a filtros
  local c="$1" seg sub a primero=1 i
  local -a segs t resto
  [[ -n "$c" && "$c" != *$'\n'* && "$c" != *'||'* && "$c" != *'$('* ]] || return 1
  # nada de encadenar, redirigir ni sustituir. Sobre-bloquea un `;` entre comillas: aceptable.
  [[ "$c" =~ [\;\&\<\>\`] ]] && return 1
  IFS='|' read -ra segs <<<"$c"
  (( ${#segs[@]} )) || return 1
  for seg in "${segs[@]}"; do
    read -ra t <<<"$seg"
    (( ${#t[@]} )) || return 1
    if (( ! primero )); then
      # sort -o y uniq <in> <out> escriben; sed tiene `w`. Quedan los que no pueden escribir.
      calza_regla lectura filtros "${t[0]}" && continue
      return 1
    fi
    primero=0
    if [[ "${t[0]}" == pa ]]; then
      pa_de_lectura "${t[@]}" || return 1
      continue
    fi
    [[ "${t[0]}" == git ]] || return 1
    i=1
    while [[ "${t[$i]:-}" == -C || "${t[$i]:-}" == --no-pager ]]; do
      [[ "${t[$i]}" == -C ]] && i=$((i+2)) || i=$((i+1))
    done
    sub="${t[$i]:-}"
    resto=( "${t[@]:$((i+1))}" )
    for a in "${resto[@]}"; do
      # --output escribe un archivo; -O abre un pager (ejecuta); --ext-diff corre un programa.
      calza_regla lectura flags "$a" && return 1
    done
    calza_regla lectura git "$sub" && continue
    case "$sub" in
      worktree) [[ "${resto[0]:-}" == list ]] || return 1 ;;
      stash)    calza_regla lectura stash "${resto[0]:-}" || return 1 ;;
      branch)
        # Sin argumentos lista. Con argumentos, sólo en modo lista (git crea una rama con un nombre
        # suelto) y sin ningún flag que borre, mueva, copie o toque el upstream.
        local lista=0
        (( ${#resto[@]} )) || lista=1
        for a in "${resto[@]}"; do
          if calza_regla lectura branchNegar "$a"; then return 1; fi
          if calza_regla lectura branchLista "$a"; then lista=1
          elif [[ "$a" == -* && "$a" != --* ]]; then
            calza_regla lectura branchCortoNegar "$a" && return 1
            calza_regla lectura branchCortoLista "$a" && lista=1
          fi
        done
        (( lista )) || return 1 ;;
      *) return 1 ;;
    esac
  done
  return 0
}

campo() { printf '%s' "$entrada" | jq -r "$1 // empty" 2>/dev/null; }

# Otro worker que ESCRIBE vivo en el mismo proyecto (pa corre hasta PA_PUESTOS a la vez, cada uno
# en su worktree). El .running propio sale de la ruta del heartbeat; los demás son
# `<slug>.running` / `<slug>@*.running` del mismo directorio de estado. Los --leer no cuentan.
otro_writer_vivo() {
  [[ -n "$hb" ]] || return 1
  local propio="${hb%.heartbeat}.running" st slug r pid
  st="$(dirname "$hb")"
  slug="$(sed -n 's/^proyecto=//p' "$propio" 2>/dev/null | head -1)"
  [[ -n "$slug" ]] || return 1
  for r in "$st/$slug.running" "$st/$slug"@*.running; do
    [[ -f "$r" && "$r" != "$propio" ]] || continue
    [[ "$(sed -n 's/^leer=//p' "$r" | head -1)" == 1 ]] && continue
    pid="$(sed -n 's/^pid=//p' "$r" | head -1)"; [[ -n "$pid" ]] || pid="$(sed -n 's/^pa_pid=//p' "$r" | head -1)"
    [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null && return 0
  done
  return 1
}

herramienta="$(campo '.tool_name')"
cmd="$(campo '.tool_input.command')"
desc="$(campo '.tool_input.description')"
[[ -z "$desc" ]] && desc="$cmd"
[[ -z "$desc" ]] && desc="$(campo '.tool_input.file_path')"
[[ -z "$desc" ]] && desc="$(campo '.tool_input.pattern')"
bg="$(campo '.tool_input.run_in_background')"

# --- latido -------------------------------------------------------------------------------
# Va ANTES de las guardias: si una guardia bloquea, igual queremos que el .heartbeat diga qué
# intentó el worker. Antes salía con exit 2 sin escribirlo y `workers` mostraba la herramienta
# anterior, que es justo el estado que hay que poder mirar cuando algo se traba.
if [[ -n "$hb" ]]; then
  envuelo=0; [[ "$fase" == "pre" ]] && envuelo=1
  # Una línea por campo, como el .running: lo lee `sed -n 's/^campo=//p'` sin jq.
  # El temporal es propio de esta llamada (mktemp en el mismo dir, para que el mv sea un rename atómico): con un
  # `$hb.tmp` compartido, dos hooks a la vez (subagentes) se pisaban el archivo y uno movía el del otro a medio escribir.
  hb_tmp="$(mktemp "$hb.XXXXXX" 2>/dev/null)" && {
    {
      printf 'epoch=%s\n'   "$(date +%s)"
      printf 'tool=%s\n'    "${herramienta:-?}"
      printf 'envuelo=%s\n' "$envuelo"
      printf 'desc=%s\n'    "$(printf '%s' "${desc:-}" | tr '\n\r\t' '   ' | LC_ALL=C cut -c1-160)"
    } >"$hb_tmp" 2>/dev/null && mv -f "$hb_tmp" "$hb" 2>/dev/null || rm -f "$hb_tmp"
  }
fi

if [[ "$fase" == pre ]]; then
  aqui="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
  motor="${4:-claude}"
  source "$aqui/reglas-worker.sh" || exit 2
  cargar_reglas_worker "$aqui" "$motor" || exit 2
  negar_regla() { printf 'BLOQUEADO: %s\n' "${2:-${reglas_worker[$1.mensaje]}}" >&2; exit 2; }

  if [[ "$modo" == leer && "$herramienta" == Bash ]] && ! git_de_lectura "$cmd"; then
    negar_regla lectura
  fi
  printf '%s' "$entrada" | "${PA_NODE:-node}" "$aqui/guardias-worker.mjs" "$motor" || exit 2
fi

if [[ "$fase" == pre && "$herramienta" == Bash && -n "$cmd" ]]; then
  calza_regla background valor "$bg" && negar_regla background
  # --aca y --sucio-mio compilan en el árbol principal.
  if [[ "$hb" != *@aca.heartbeat ]]; then
    for id in release cargo-install; do
      if calza_regla "$id" comando "$cmd"; then
        nombre="$(nombre_dueno)"
        negar_regla "$id" "${reglas_worker[$id.mensaje]//\{dueno\}/"$nombre"}"
      fi
    done
  fi
  if [[ -z "$(campo '.tool_input.timeout')" ]] && calza_regla timeout comando "$cmd"; then negar_regla timeout; fi
  if calza_regla stash comando "$cmd" && ! calza_regla stash excepcion "$cmd"; then negar_regla stash; fi
  for id in add commit-all cargo-clean; do
    calza_regla "$id" comando "$cmd" && negar_regla "$id"
  done
  if calza_regla dependencias comando "$cmd" && otro_writer_vivo; then negar_regla dependencias; fi
  # Recorte de la salida de los TESTS (plan pro, 2026-10-02): todo lo que entra al contexto se
  # relee en cada turno que queda, y una suite verbosa son miles de líneas. El contrato le pide
  # al worker que filtre, pero eso depende de que se acuerde: acá es código. Sólo comandos que
  # EMPIEZAN con un runner de tests conocido y no traen ya pipe, redirección ni encadenado (si
  # el worker filtró a mano, se respeta). Quedan las últimas N líneas, que es donde todos los
  # runners ponen el resumen y las fallas, con un aviso de cuántas se cortaron; el exit code
  # se conserva (pipefail). PA_RECORTE lo exporta `pa`: 150 en plan pro, 0 (apagado) en max.
  recorte="${PA_RECORTE:-0}"
  if [[ "$recorte" =~ ^[1-9][0-9]*$ && "$modo" != "leer" ]] \
     && [[ "$cmd" =~ ^[[:space:]]*(cargo[[:space:]]+(test|nextest)|(npm|pnpm|yarn|bun)[[:space:]]+(run[[:space:]]+)?test|npx[[:space:]]+(vitest|jest)|vitest|jest|pytest|python[0-9.]*[[:space:]]+-m[[:space:]]+pytest|go[[:space:]]+test|make[[:space:]]+test|(\./)?tests/run\.sh)([[:space:]]|$) ]] \
     && ! [[ "$cmd" == *[\|\>\<\;\&\`]* || "$cmd" == *'$('* || "$cmd" == *$'\n'* ]]; then
    nuevo="set -o pipefail; ( $cmd ) 2>&1 | awk -v n=$recorte '{a[NR%n]=\$0} END{if(NR>n) print \"[recortado por el hook: se omitieron las primeras \" NR-n \" líneas; si te falta algo, volvé a correr filtrando con grep]\"; s=(NR>n)?NR-n+1:1; for(i=s;i<=NR;i++) print a[i%n]}'"
    printf '%s' "$entrada" | jq -c --arg c "$nuevo" '{hookSpecificOutput:{hookEventName:"PreToolUse", updatedInput:(.tool_input + {command:$c})}}'
    exit 0
  fi
fi

# --- aviso de turnos ----------------------------------------------------------------------
# No hay hook que sepa cuántos turnos le quedan al worker, así que se cuentan acá: un
# PostToolUse por herramienta, que es aproximadamente un turno. Cerca del --max-turns se le
# inyecta contexto para que cierre y reporte en vez de morir a mitad de una espera con todo
# sin commitear.
#
# VERIFICADO el 2026-09-13 sobre la corrida que murió en widgets-reactivos
# (f8b2f8bc-….jsonl): el aviso LLEGA (aparece como `hook_additional_context`, línea 322) y el
# modelo lo OBEDECE (a los dos turnos empezó a commitear con `git add -p`, separando sus hunks
# de los ajenos, y alcanzó a dejar dos commits antes de morir). No hace falta una fase más
# dura que bloquee herramientas: el aviso alcanza.
#
# Lo que sí hay que tener en cuenta: esto cuenta HERRAMIENTAS, no turnos, y una respuesta con
# varias tool calls es un turno solo. En esa misma corrida el contador llegó a 70 mientras
# `num_turns` marcaba 61, o sea que corre ADELANTE del tope real. Es el lado bueno del error
# (avisa antes, no después), pero la reserva de 5 es un piso, no un número exacto.
aviso=""

# El harness puede mandar a background un comando que el modelo pidió en foreground, y ahí la
# guardia de `pre` ya no llega: el aviso tiene que salir del RESULTADO. Sin esto el modelo se
# pone a pollear la salida y se come la corrida (110516: 13 turnos en `sleep 1` y `echo
# waiting`). No se puede bloquear un post, pero sí redirigirlo antes de que empiece a pollear.
# Se mira SÓLO el principio del .tool_response de un Bash, y con la frase entera del harness.
# Buscar "moved to the background" en todo el JSON de entrada era un falso positivo garantizado:
# un worker que hace `cat BUGS.md` (donde está documentado este bug) recibía el aviso y perdía
# un turno explicando que no había corrido nada en background. Visto el 2026-09-12.
respuesta_head=""
if [[ "$fase" == "post" && "$herramienta" == "Bash" ]]; then
  respuesta_head="$(campo '.tool_response | if type == "string" then . else tojson end' | head -c 300)"
fi
if [[ "$respuesta_head" =~ did\ not\ complete\ within\ its\ .*timeout\ and\ was\ moved\ to\ the\ background ]]; then
  aviso="AVISO DEL ORQUESTADOR: el harness mandó ese comando a background porque le faltó el parámetro 'timeout' del tool. NO lo pollees (ni sleep, ni cat de la salida, ni jobs: cada vuelta es un turno y nadie te va a despertar cuando termine). Relanzá el MISMO comando en foreground agregando timeout: 600000."
fi

if [[ "$fase" == "post" && -n "$hb" && "${PA_MAX_TURNS:-}" =~ ^[0-9]+$ ]]; then
  # leer-sumar-escribir bajo flock sobre el propio archivo (los post de subagentes en paralelo perdían cuentas); sin flock, como antes
  n="$( ( command -v flock >/dev/null 2>&1 && flock 9
          m=$(( $(cat "$hb.turnos" 2>/dev/null || echo 0) + 1 ))
          printf '%s' "$m" >"$hb.turnos" 2>/dev/null
          printf '%s' "$m" ) 9>>"$hb.turnos" 2>/dev/null )"
  [[ "$n" =~ ^[0-9]+$ ]] || n=1
  tope=$(( 10#$PA_MAX_TURNS ))
  quedan=$(( tope - n ))
  # Una sola vez, al pasar el 80 % del tope: el contador pasa por cada número una vez (va bajo flock). Con un tope chico ya cae en
  # el aviso de los últimos 5.
  if (( quedan > 5 && n == (tope * 8 + 9) / 10 )); then
    aviso="${aviso:+$aviso }AVISO DEL ORQUESTADOR: ya usaste el 80 % de los turnos ($n de $tope). No empieces nada nuevo: cerrá lo que tenés a medias, commiteá y escribí el RESULTADO con lo que haya; lo que falte va en SIGUE."
  fi
  if (( quedan <= 5 && quedan >= 0 )); then
    aviso="${aviso:+$aviso }AVISO DEL ORQUESTADOR: te quedan como mucho $quedan turnos. Commiteá lo que hiciste (archivo por archivo) y respondé YA con RESULTADO/ARCHIVOS/DECISION, aunque falte algo: decilo en DECISION."
  fi
fi

# Un solo JSON: dos `jq -cn` seguidos serían dos objetos y el CLI lee el primero.
if [[ -n "$aviso" ]]; then
  jq -cn --arg a "$aviso" '{hookSpecificOutput:{hookEventName:"PostToolUse", additionalContext:$a}}'
fi

exit 0
