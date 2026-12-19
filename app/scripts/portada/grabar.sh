#!/bin/bash
# Graba de nuevo la portada de GitHub con la interfaz de hoy: hero.png (1920x1280) y flujo.gif (movimiento de verdad).
#
#   app/scripts/portada/grabar.sh [carpeta-de-salida]     (default: /tmp/trama-portada/salida)
#
# Deja en la carpeta: hero.png, flujo.gif y hoja.png (8 cuadros del gif repartidos, para mirar).
# Qué hace: compila la app (salvo SIN_BUILD=1), la copia a una carpeta de trabajo y corre la Trama REAL dos veces dentro de una caja
# bwrap (sin red, sin el home real, sin agentes del dueño) con un `claude` falso que sigue un guion (claude-demo.mjs). La caja vive en un
# Hyprland headless anidado (hypr_aislado.py): no toca la sesión, los monitores ni el mouse reales, ni el motor (127.0.0.1:8791),
# ni ~/.config/trama. Escena `hero`: una captura. Escena `gif`: capturas seguidas mientras se escribe, se responde, se compacta.
# Variables: SIN_BUILD=1 (usa dist/ y dist-electron/ como están) · SOLO=probe|hero|gif (una escena, sin armar salidas) ·
#   HYPR_AISLADO=<ruta a hypr_aislado.py> · TRABAJO=<carpeta de trabajo> · TAM_HERO="1920 1280" ESCALA_HERO=1 · TAM_GIF="1792 1120" PACE_GIF=4 (cámara lenta del guion) ESCALA_GIF=1.4 · FPS=11 · ANCHO=1100.
# Necesita: bwrap, Hyprland, ffmpeg, imagemagick, python3, node. Para cambiar el guion: claude-demo.mjs y escena-*.py.
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$AQUI/../.." && pwd)
SALIDA=${1:-/tmp/trama-portada/salida}
HYPR_AISLADO=${HYPR_AISLADO:-$HOME/Proyectos/asistente-voz/shark/pruebas/hypr_aislado.py}
if [ -z "${TRABAJO:-}" ]; then TRABAJO=$(mktemp -d /tmp/trama-portada-XXXXXX); trap 'rm -rf "$TRABAJO"' EXIT; fi   # la carpeta propia se borra sola; con TRABAJO=... queda para mirar
FPS=${FPS:-11}; ANCHO=${ANCHO:-1100}
[ -f "$HYPR_AISLADO" ] || { echo "falta hypr_aislado.py (HYPR_AISLADO=$HYPR_AISLADO)" >&2; exit 2; }
for c in bwrap Hyprland ffmpeg ffprobe magick python3 node; do command -v $c >/dev/null || { echo "falta $c" >&2; exit 2; }; done

if [ "${SIN_BUILD:-}" != 1 ]; then
  (cd "$APP" && npx tsc -p tsconfig.electron.json && npx vite build >/dev/null && node scripts/build-listo.mjs >/dev/null)
fi
[ -f "$APP/dist/index.html" ] && [ -f "$APP/dist-electron/main.js" ] || { echo "falta el build (dist/ y dist-electron/)" >&2; exit 2; }

# Copia de la app (sin enlaces: node_modules se monta aparte) y la caja con su `claude` y su `pa`.
rm -rf "$TRABAJO/trama" "$TRABAJO/bin" "$TRABAJO/out"; mkdir -p "$TRABAJO/trama/app/node_modules" "$TRABAJO/bin" "$TRABAJO/out" "$SALIDA"
cp -r "$APP/dist" "$APP/dist-electron" "$APP/package.json" "$TRABAJO/trama/app/"
cp -r "$APP/../motor" "$TRABAJO/trama/motor"
cp "$AQUI/claude-demo.mjs" "$TRABAJO/bin/claude"; chmod +x "$TRABAJO/bin/claude"
printf '#!/bin/sh\nexec node /opt/trama/app/dist-electron/cli/pa.js "$@"\n' > "$TRABAJO/bin/pa"; chmod +x "$TRABAJO/bin/pa"
export PORTADA_TRABAJO=$TRABAJO PORTADA_MODULOS=$(readlink -f "$APP/node_modules") PORTADA_ESCENAS=$AQUI

escena() {  # escena <nombre>: corre en el anidado (tamaño, escala y cámara lenta según la escena) y deja lo suyo en $TRABAJO/out
  local tam escala pace=1
  case $1 in
    gif) tam=${TAM_GIF:-1792 1120}; escala=${ESCALA_GIF:-1.4}; pace=${PACE_GIF:-4};;
    *) tam=${TAM_HERO:-1920 1280}; escala=${ESCALA_HERO:-1};;
  esac
  PORTADA_TAM=$tam PORTADA_ESCALA=$escala PORTADA_PACE=$pace timeout 600 python3 "$HYPR_AISLADO" -- "$AQUI/sandbox.sh" "$1" 2>&1 | grep -vE 'hypr_aislado|libnotify|^$' | tail -${COLA:-12}
}

if [ -n "${SOLO:-}" ]; then escena "$SOLO"; echo "salida en $TRABAJO/out"; exit 0; fi

for intento in 1 2 3; do
  echo "== hero (intento $intento)"; escena hero || true
  [ -s "$TRABAJO/out/hero.png" ] && break
done
[ -s "$TRABAJO/out/hero.png" ] || { echo "no salió hero.png" >&2; exit 1; }
for intento in 1 2 3; do   # el guion a veces no sale entero (un líder que cae a destiempo): se repite
  echo "== gif (intento $intento)"; rm -rf "$TRABAJO/out/gif"; escena gif || true
  [ -s "$TRABAJO/out/gif/medidas.env" ] && break
done
[ -s "$TRABAJO/out/gif/lista.txt" ] || { echo "no salieron los cuadros del gif" >&2; exit 1; }

cp "$TRABAJO/out/hero.png" "$SALIDA/hero.png"
# El crop (x:y:ancho:alto) y la velocidad los deja la escena en gif/medidas.env (CROP=…, ACELERAR=…).
. "$TRABAJO/out/gif/medidas.env"
ffmpeg -y -loglevel error -f concat -safe 0 -i "$TRABAJO/out/gif/lista.txt" \
  -vf "setpts=PTS*$ACELERAR,crop=$CROP,fps=$FPS,scale=$ANCHO:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=${COLORES:-128}:stats_mode=diff[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" \
  -loop 0 "$SALIDA/flujo.gif"
D=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$SALIDA/flujo.gif")
mkdir -p "$TRABAJO/hoja"
for i in 0 1 2 3 4 5 6 7; do
  ffmpeg -y -loglevel error -ss "$(python3 -c "print(max(0,$D*($i+0.5)/8))")" -i "$SALIDA/flujo.gif" -frames:v 1 "$TRABAJO/hoja/$i.png"
done
magick montage "$TRABAJO"/hoja/[0-7].png -tile 4x2 -geometry +6+6 -background '#777' "$SALIDA/hoja.png"
echo "duración ${D}s"; ls -l "$SALIDA"
