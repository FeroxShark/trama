#!/usr/bin/env bash
# agy-pa.sh <pre|post|inv> — hooks de agy (Antigravity CLI) para los workers Gemini de `pa`.
#
# agy no entiende los hooks de Claude: los suyos viven en un plugin (agy/pa-worker, que
# instalar-producto.sh enlaza en ~/.gemini/config/plugins/pa-worker) y hablan otro JSON (camelCase,
# `toolCall.name`/`toolCall.args`, salida `{"decision":"deny","reason":…}`). Este adaptador
# traduce y llama a LAS MISMAS guardias que un worker Claude:
#
#   - destructive-guard.sh, SIEMPRE (también en el agy interactivo del usuario, igual que en Claude).
#   - latido.sh (latido, guardias de git/release/timeout, allowlist de --leer y recorte de tests),
#     sólo en un worker de pa: pa exporta PA_AGY_HB y agy le pasa el entorno al hook (verificado).
#   - además, sólo en un worker Gemini, lo que en Claude cuida el contrato o el harness:
#     allowlist de herramientas (nada de browser, MCP, subagentes, schedule, mensajes), y nada de push,
#     cambio de rama, merge, rebase, reset --hard ni worktrees; nada de publicar paquetes
#     (npm/pnpm/yarn/cargo/twine publish|upload) ni de tocar el árbol principal del proyecto.
#
# Desde 2026-12-09 un worker Gemini tiene las mismas capacidades que uno Claude: lee, escribe y usa la
# red fuera del worktree (sin privacidad léxica).
#
# Un hook que falla (exit != 0, JSON roto, timeout) hace FALLAR la herramienta en agy (verificado
# 2026-10-18): cerrado por defecto. Sin nada que decir, PreToolUse no imprime NADA: `{}` (sin
# "decision") agy lo toma como deny, y "allow" en el agy interactivo se saltearía los permisos del
# usuario (las dos cosas verificadas con agy 1.4.2, 2026-10-18).
set -uo pipefail

fase="${1:-pre}"
aqui="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
GUARD="${PA_AGY_GUARD:-$aqui/destructive-guard.sh}"
LATIDO="${PA_AGY_LATIDO:-$aqui/latido.sh}"
entrada="$(cat)"

nada()  { exit 0; }   # PreToolUse sin opinión: salida vacía (ver arriba)
# Sin jq no hay cómo decir que no: sale con error, y agy no corre la herramienta.
negar() { jq -cn --arg r "$1" '{decision:"deny", reason:$r}' || exit 1; exit 0; }
campo() { printf '%s' "$entrada" | jq -r "$1 // empty" 2>/dev/null; }

worker=0; [[ -n "${PA_AGY_HB:-}" ]] && worker=1
herramienta_cruda="$(campo '.toolCall.name')"
# agy nuevo: read_file/write_file/edit_file (parámetro `Path`) en vez de view_file/write_to_file/replace_file_content, y `bash`
# como alias de run_command (mismo `CommandLine`). Se normaliza a los nombres de siempre para que valgan todas las guardias.
case "$herramienta_cruda" in
  read_file) herramienta=view_file ;;
  write_file) herramienta=write_to_file ;;
  edit_file) herramienta=replace_file_content ;;
  bash) herramienta=run_command ;;
  *) herramienta="$herramienta_cruda" ;;
esac
cmd="$(campo '.toolCall.args.CommandLine')"

# --- PostInvocation: tope de turnos -----------------------------------------------------------
# Cada invocación del modelo es un turno. Cerca del tope, el mismo aviso que latido.sh le da a
# Claude; pasado el tope, se corta (agy no tiene --max-turns).
if [[ "$fase" == inv ]]; then
  (( worker )) || { echo '{}'; exit 0; }
  n="$(campo '.invocationNum')"
  [[ "${PA_MAX_TURNS:-}" =~ ^[1-9][0-9]*$ && "$n" =~ ^[0-9]+$ ]] || { echo '{}'; exit 0; }
  quedan=$(( PA_MAX_TURNS - n ))
  if (( quedan < 0 )); then
    jq -cn '{terminationBehavior:"terminate"}'
  elif (( quedan > 5 && 10#$n == (PA_MAX_TURNS * 8 + 9) / 10 )); then
    # una sola vez, al pasar el 80 % del tope (como latido.sh): invocationNum sube de a uno
    jq -cn --arg a "AVISO DEL ORQUESTADOR: ya usaste el 80 % de los turnos ($n de $PA_MAX_TURNS). No empieces nada nuevo: cerrá lo que tenés a medias, commiteá y escribí el RESULTADO con lo que haya; lo que falte va en SIGUE." \
      '{injectSteps:[{ephemeralMessage:$a}]}'
  elif (( quedan <= 5 )); then
    jq -cn --arg a "AVISO DEL ORQUESTADOR: te quedan como mucho $quedan turnos. Commiteá lo que hiciste (archivo por archivo) y respondé YA con RESULTADO/ARCHIVOS/DECISION, aunque falte algo: decilo en DECISION." \
      '{injectSteps:[{ephemeralMessage:$a}]}'
  else
    echo '{}'
  fi
  exit 0
fi

# El JSON que esperan los hooks de Claude. run_command es Bash; el timeout va puesto porque en agy
# no existe el corte a los 120 s que la guardia de timeout de latido.sh previene (un comando largo
# pasa a async y el modelo lo sigue con command_status, sin perder la corrida).
archivo="$(campo '.toolCall.args.TargetFile')"
[[ -z "$archivo" ]] && archivo="$(campo '.toolCall.args.AbsolutePath')"
[[ -z "$archivo" ]] && archivo="$(campo '.toolCall.args.Path')"
case "$herramienta" in
  run_command) nombre=Bash ;;
  write_to_file) nombre=Write ;;
  replace_file_content|multi_replace_file_content|sed_file|notebook_edit) nombre=Edit ;;
  view_file) nombre=Read ;;
  grep_search) nombre=Grep ;;
  find_by_name|list_dir) nombre=Glob ;;
  search_web) nombre=WebSearch ;;
  read_url_content) nombre=WebFetch ;;
  *) nombre="$herramienta" ;;
esac
# Dónde buscan grep_search y find_by_name: lo mira el candado de archivos de secretos.
busca_en="$(campo '.toolCall.args.SearchPath')"
[[ -z "$busca_en" ]] && busca_en="$(campo '.toolCall.args.SearchDirectory')"
claude_json="$(jq -cn --arg t "$nombre" --arg c "$cmd" --arg f "$archivo" --arg p "$busca_en" \
  --arg g "$(campo '.toolCall.args.Includes')" --arg n "$(campo '.toolCall.args.Pattern')" \
  '{tool_name:$t, tool_input:({path:$p, glob:$g, pattern:$n} + (if $c != "" then {command:$c, timeout:600000} else {} end)
                                 + (if $f != "" then {file_path:$f} else {} end))}')"

if [[ "$fase" == post ]]; then
  (( worker )) && printf '%s' "$claude_json" | bash "$LATIDO" "$PA_AGY_HB" post >/dev/null 2>&1
  echo '{}'; exit 0
fi

# --- PreToolUse ------------------------------------------------------------------------------
# Sin saber qué herramienta es no hay guardia que valga: no pasa, tampoco en un agy que no es worker.
[[ -n "$herramienta" ]] || negar "BLOQUEADO: no pude leer qué se quiere correr, así que no lo dejo pasar. Volvé a mandarlo; si se repite, avisale a la persona."
# Las de leer y buscar también: destructive-guard les aplica el candado de Privado.
if [[ "$herramienta" == run_command && -n "$cmd" || "$nombre" =~ ^(Read|Grep|Glob)$ ]]; then
  motivo="$(printf '%s' "$claude_json" | bash "$GUARD" 2>&1 >/dev/null)"
  rc=$?
  (( rc == 2 )) && negar "${motivo:-BLOQUEADO por destructive-guard.}"
  (( rc == 0 )) || negar "BLOQUEADO: falló destructive-guard ($(basename "$GUARD")): ${motivo:-código $rc}"
fi
(( worker )) || nada

leer=0; [[ "${PA_AGY_MODO:-}" == leer ]] && leer=1

# Allowlist de herramientas: lo que no está acá no corre. Internet (search_web = WebSearch,
# read_url_content = WebFetch) vale en --leer y en un escritor, igual que en un worker Claude.
source "$aqui/reglas-worker.sh" || exit 2
cargar_reglas_worker "$aqui" agy || exit 2
negar_regla() { negar "BLOQUEADO: ${2:-${reglas_worker[$1.mensaje]}}"; }
modo_agy=agy-escritura; (( leer )) && modo_agy=agy-lectura
calza_regla "$modo_agy" herramienta "$herramienta" ||
  negar_regla "$modo_agy" "${reglas_worker[$modo_agy.mensaje]//\{herramienta\}/"$herramienta_cruda"}"
# PA_WEB=0 (lo pone `pa` si ni el tipo, ni --web, ni el pedido nombran la web): sin buscar ni abrir páginas. La red de la terminal sigue.
[[ "${PA_WEB:-}" == 0 && ( "$herramienta" == search_web || "$herramienta" == read_url_content ) ]] &&
  negar "BLOQUEADO: esta corrida va sin búsqueda web porque el pedido no la nombra. La red de la terminal (git, npm, cargo) anda igual. Si te hace falta para terminar, decilo en FALTA: el jefe relanza con --web."

negar_ruta() {
  local id="$1" ruta="$2" mensaje="${reglas_worker[$1.mensaje]}" worktree="${PA_AGY_RAIZ:-}" principal="${PA_AGY_PPAL:-}"
  mensaje="${mensaje//\{worktree\}/"$worktree"}"
  mensaje="${mensaje//\{principal\}/"$principal"}"
  negar_regla "$id" "${mensaje//\{ruta\}/"$ruta"}"
}

# --- Árbol principal: un worker no lo toca (ni escribe en él ni lo usa como Cwd) --------------
raiz_n="$(realpath -ms -- "${PA_AGY_RAIZ:-/nonexistent}")"
ppal="${PA_AGY_PPAL:-}"
# El árbol principal sólo cuenta si es otro que el worktree.
hay_ppal=0
if [[ -n "$ppal" && "$(realpath -ms -- "$ppal")" != "$raiz_n" ]]; then hay_ppal=1; fi
ppal_real=""
(( hay_ppal )) && ppal_real="$(realpath -m -- "$ppal" 2>/dev/null)"
raiz_real="$(realpath -m -- "${PA_AGY_RAIZ:-/nonexistent}" 2>/dev/null)"
# $1 = ruta real. 0 si cae dentro del árbol principal y no dentro del worktree.
en_ppal() {
  (( hay_ppal )) || return 1
  [[ "$1" == "$ppal_real" || "$1" == "$ppal_real"/* ]] || return 1
  [[ "$1" == "$raiz_real" || "$1" == "$raiz_real"/* ]] && return 1
  return 0
}

cwd="$raiz_n"
if (( worker )); then
  cwd_pedido="$(campo '.toolCall.args.Cwd')"; cwd_pedido="${cwd_pedido#\"}"; cwd_pedido="${cwd_pedido%\"}"
  if [[ -n "$cwd_pedido" ]]; then
    if [[ "$cwd_pedido" == /* ]]; then cwd_abs="$cwd_pedido"; else cwd_abs="$raiz_n/$cwd_pedido"; fi
    cwd="$(realpath -ms -- "$cwd_abs")"
    en_ppal "$(realpath -m -- "$cwd" 2>/dev/null)" \
      && negar_ruta agy-cwd "$cwd_pedido"
  fi
fi

# Escrituras: no al árbol principal. Dentro del worktree, /tmp y fuera de él sí.
if calza_regla agy-archivo herramienta "$nombre"; then
  [[ -n "$archivo" ]] || negar_regla agy-archivo "${reglas_worker[agy-archivo.mensajeSinRuta]//\{herramienta\}/"$herramienta_cruda"}"
  if (( hay_ppal )); then
    if [[ "$archivo" == /* ]]; then abs_w="$archivo"; else abs_w="$cwd/$archivo"; fi
    real="$(realpath -m -- "$abs_w" 2>/dev/null)"
    en_ppal "$real" && negar_ruta agy-archivo "$archivo"
  fi
fi

if [[ "$herramienta" == run_command && -n "$cmd" ]]; then
  calza_regla agy-push comando "$cmd" && negar_regla agy-push
  if calza_regla agy-rama comando "$cmd" \
     || { calza_regla agy-rama checkout "$cmd" && [[ "$cmd" != *" -- "* ]]; } \
     || { calza_regla agy-rama rebase "$cmd" && [[ "${PA_AGY_REBASE:-0}" != 1 ]]; }; then
    rama="${PA_AGY_RAMA:-de tu worktree}"
    negar_regla agy-rama "${reglas_worker[agy-rama.mensaje]//\{rama\}/"$rama"}"
  fi
  calza_regla agy-publicar comando "$cmd" && negar_regla agy-publicar
  ppal_tocado=""
  if (( hay_ppal )); then
    while IFS= read -r pre; do
      for q in "" '"' "'"; do
        [[ "$cmd" == *"$pre$q$ppal"* ]] && ppal_tocado=1
      done
    done < <(jq -r '.[] | select(.id == "agy-cwd") | .patron.prefijos[]' "$aqui/reglas-worker.json")
  fi
  if [[ -n "$ppal_tocado" ]]; then
    negar_ruta agy-cwd "$ppal"
  fi
fi

# latido.sh: el latido, y todas las guardias de un worker Claude (stash, add -A, commit -a,
# release, cargo clean, dependencias con otro writer, allowlist de --leer, recorte de tests).
modo=""; (( leer )) && modo=leer
# stderr de latido.sh en un temporal propio (mktemp): un /tmp/agy-pa.$$.err predecible se podía pre-crear como symlink
err_lat="$(mktemp "${TMPDIR:-/tmp}/agy-pa.XXXXXX" 2>/dev/null || true)"
salida="$(printf '%s' "$claude_json" | jq --arg cwd "$cwd" '. + {cwd:$cwd}' | bash "$LATIDO" "$PA_AGY_HB" pre "$modo" agy 2>"${err_lat:-/dev/null}")"; rc=$?
motivo=""; [[ -n "$err_lat" ]] && { motivo="$(cat "$err_lat" 2>/dev/null)"; rm -f "$err_lat"; }
(( rc == 2 )) && negar "${motivo:-BLOQUEADO por latido.sh.}"
(( rc == 0 )) || negar "BLOQUEADO: falló latido ($(basename "$LATIDO")): ${motivo:-código $rc}"
nuevo="$(printf '%s' "$salida" | jq -r '.hookSpecificOutput.updatedInput.command // empty' 2>/dev/null)"
if [[ -n "$nuevo" && "$herramienta" == run_command ]]; then
  jq -cn --arg c "$nuevo" '{decision:"allow", overwrite:{CommandLine:$c}}'
  exit 0
fi
nada
