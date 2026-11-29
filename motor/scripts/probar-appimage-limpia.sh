#!/usr/bin/env bash
# probar-appimage-limpia.sh <Trama.AppImage>
# Prueba la AppImage sola, como en una máquina limpia: extrae en un tmp, y todo corre con HOME y XDG_RUNTIME_DIR
# vacíos en ese tmp y un PATH mínimo (nada del HOME real, ni `pa`/`tablero` instalados).
# Chequeos: `trama --version`; el motor headless (dist-electron/motor.js) vivo por su socket; `trama-estado --json`
# lo ve; la ventana (AppRun bajo xvfb-run, si está; si no, se omite); y que `pa`, `tablero` y `trama-estado`
# queden en ~/.local/bin y anden (los instala el primer arranque: alcanza con el del motor headless del paso 3).
# Sale 0 si todo pasa; 1 si algún chequeo falla (cada falla dice qué falta); 2 por uso o si no pudo extraer.
set -uo pipefail

AI="${1:-}"
[[ -n "$AI" && -f "$AI" ]] || { echo "uso: probar-appimage-limpia.sh <Trama.AppImage>" >&2; exit 2; }
AI="$(readlink -f "$AI")"

T="$(mktemp -d "${TMPDIR:-/tmp}/appimage-limpia-XXXXXX")"
MPID=""
limpiar() {
  if [[ -n "$MPID" ]]; then kill "$MPID" 2>/dev/null; wait "$MPID" 2>/dev/null; fi
  rm -rf "$T"
}
trap limpiar EXIT

mkdir -p "$T/home" "$T/run" && chmod 700 "$T/run"
cp "$AI" "$T/Trama.AppImage" && chmod +x "$T/Trama.AppImage"
LIMPIO=(env -i HOME="$T/home" XDG_RUNTIME_DIR="$T/run" PATH=/usr/bin:/bin LANG=C.UTF-8)

FALLOS=()
ok()    { echo "ok     $*"; }
falla() { echo "FALLA  $*"; FALLOS+=("$*"); }

# 1. Extracción (no necesita FUSE).
if ! (cd "$T" && "${LIMPIO[@]}" ./Trama.AppImage --appimage-extract >"$T/extraer.log" 2>&1); then
  echo "FALLA  no se pudo extraer la AppImage:" >&2; tail -n 20 "$T/extraer.log" >&2; exit 2
fi
APPDIR="$T/squashfs-root"
BIN="$APPDIR/trama"
ASAR="$APPDIR/resources/app.asar"
if [[ ! -x "$BIN" || ! -f "$ASAR" ]]; then
  echo "FALLA  la extracción no trae trama ni resources/app.asar" >&2; exit 2
fi
ok "extraída: trama + resources/app.asar"

# 2. Versión (sin ventana): por AppRun como un doble clic, sin --no-sandbox.
V="$("${LIMPIO[@]}" "$APPDIR/AppRun" --version 2>"$T/version.err")"; rc=$?
if (( rc == 0 )) && [[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+ ]]; then
  ok "AppRun --version: $V"
else
  falla "AppRun --version falló (rc $rc): $(head -c 300 "$T/version.err")"
fi

# 3. Motor headless: el mismo código que el primer arranque levanta sin ventana.
estado() {
  "${LIMPIO[@]}" ELECTRON_RUN_AS_NODE=1 "$BIN" "$ASAR/dist-electron/cli/trama-estado.js" --json 2>"$T/estado.err"
}
"${LIMPIO[@]}" ELECTRON_RUN_AS_NODE=1 "$BIN" "$ASAR/dist-electron/motor.js" >"$T/motor.log" 2>&1 &
MPID=$!
J=""
for _ in $(seq 1 45); do
  kill -0 "$MPID" 2>/dev/null || break
  J="$(estado)" || J=""
  if python3 -I -c 'import json,sys; sys.exit(0 if json.load(sys.stdin)["motor"]["vivo"] else 1)' <<<"$J" 2>/dev/null; then
    break
  fi
  sleep 2
done

# 4. trama-estado --json: el motor tiene que verse vivo por el socket.
if [[ -n "$J" ]] && python3 -I -c '
import json,sys
d=json.load(sys.stdin)
m=d["motor"]
sys.exit(0 if m["vivo"] and m["via"]=="socket" else 1)' <<<"$J" 2>/dev/null; then
  ok "motor headless vivo por socket; trama-estado --json lo ve"
else
  falla "el motor headless no quedó vivo por socket (ver $T/motor.log): $(tail -c 400 "$T/motor.log" 2>/dev/null | tr '\n' ' ')"
fi
if [[ -n "$J" ]]; then
  python3 -I -c 'import json,sys; d=json.load(sys.stdin); print("       estado: claude=%s agy=%s dsh=%s opencode=%s" % tuple(d[k]["instalado"] for k in ["claude","agy","dsh","opencode"]))' <<<"$J" 2>/dev/null || true
fi

# Apagar el motor (SIGTERM: guarda y cierra líderes con tope de 10 s).
if [[ -n "$MPID" ]] && kill -0 "$MPID" 2>/dev/null; then
  kill "$MPID" 2>/dev/null
  for _ in $(seq 1 20); do kill -0 "$MPID" 2>/dev/null || break; sleep 1; done
  kill -9 "$MPID" 2>/dev/null
fi
wait "$MPID" 2>/dev/null; MPID=""

# 5. Ventana: el AppRun de la AppImage bajo Xvfb, sin --no-sandbox (como un doble clic); 124 = siguió corriendo.
if command -v xvfb-run >/dev/null 2>&1; then
  "${LIMPIO[@]}" timeout -k 5 30 xvfb-run -a "$APPDIR/AppRun" >"$T/ventana.log" 2>&1; rc=$?
  if (( rc == 124 )); then
    ok "ventana: AppRun siguió corriendo 30 s bajo xvfb"
  else
    falla "la ventana salió con rc $rc en HOME limpio: $(tail -c 400 "$T/ventana.log" | tr '\n' ' ')"
  fi
else
  echo "omitido ventana: no hay xvfb-run (instalá xvfb para este chequeo)"
fi

# 6. Los comandos que dejó el primer arranque en ~/.local/bin. El PATH mínimo no incluye esa carpeta (la app avisa cómo agregarla):
# acá se agrega como lo haría quien sigue el aviso. Cada uno se corre de verdad, con el motor ya apagado.
CON_BIN=("${LIMPIO[@]}" PATH="$T/home/.local/bin:/usr/bin:/bin")
for c in pa tablero trama-estado; do
  case "$c" in pa) args=(--estado) ;; tablero) args=(listar) ;; *) args=(--json) ;; esac
  r="$("${CON_BIN[@]}" sh -c 'command -v "$0"' "$c" 2>/dev/null)"
  if [[ "$r" != "$T/home/.local/bin/$c" ]]; then
    falla "$c no quedó en ~/.local/bin tras el primer arranque (resuelve a '${r:-nada}')"
  elif (cd "$T/home" && "${CON_BIN[@]}" "$c" "${args[@]}" >"$T/$c.log" 2>&1); then
    ok "$c instalado y anda (${args[*]}): $(head -n 1 "$T/$c.log" | head -c 120)"
  else
    falla "$c ${args[*]} falló: $(tail -c 400 "$T/$c.log" | tr '\n' ' ')"
  fi
done

if (( ${#FALLOS[@]} )); then
  echo "RESULTADO: FALLA (${#FALLOS[@]} chequeo(s))"
  exit 1
fi
echo "RESULTADO: ok"
exit 0
