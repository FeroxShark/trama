#!/usr/bin/env bash
# Regenera la portada pública con datos de demo y el build actual de Trama.
# Uso (Linux): app/scripts/capturas-portada.sh [/ruta/de/salida]
# Requiere las dependencias de app/ e ImageMagick. Compila y usa captura.sh
# (Electron offscreen, HOME temporal, sin motor ni ventanas de la persona).
set -euo pipefail
raiz="$(cd "$(dirname "$0")/.." && pwd)"
salida="${1:-/tmp/claude-1000/portada/trama}"
mkdir -p "$salida"
salida="$(cd "$salida" && pwd)"
temporal="$(mktemp -d)"
trap 'rm -- "$temporal"/*.png; rmdir "$temporal"/runtime "$temporal"' EXIT
mkdir -m 700 "$temporal/runtime"
cd "$raiz"
npm run build

capturar() {
  local estado="$1" variante="$2" tam="$3" escala="$4" destino="$5"
  env -u DISPLAY -u WAYLAND_DISPLAY -u HILOS_MIO -u VIDRIO -u CELU \
    XDG_RUNTIME_DIR="$temporal/runtime" TZ=UTC DIR="$temporal" TAM="$tam" ESCALA="$escala" \
    HILOS_FIXTURES=1 HILOS_IDIOMA=en HILOS_TEMA=grafito HILOS_LETRA=13 \
    HILOS_VARIANTE="portada-$variante" HILOS_AHORA=1797666240000 \
    scripts/captura.sh "$estado"
  mv "$temporal/$estado.png" "$destino"
}

capturar lider hero '1792 1120' 1.25 "$salida/hero.png"
for etapa in inicio pruebas compactando compactado siguiente fin; do
  capturar contexto-panel "$etapa" '1200 1100' 1.25 "$temporal/$etapa.png"
done
# Los cuadros son capturas completas. Se conservan unos segundos para que se pueda leer cada paso.
magick -delay 180 "$temporal/inicio.png" -delay 260 "$temporal/pruebas.png" \
  -delay 100 "$temporal/compactando.png" -delay 280 "$temporal/compactado.png" \
  -delay 130 "$temporal/siguiente.png" -delay 250 "$temporal/fin.png" \
  -loop 0 -layers Optimize "$salida/flujo.gif"
magick \( "$temporal/inicio.png" "$temporal/pruebas.png" +append \) \
  \( "$temporal/compactado.png" "$temporal/fin.png" +append \) -append "$salida/flujo-hoja.png"
magick identify -format '%f %wx%h %b\n' "$salida/hero.png" "$salida/flujo.gif[0]" "$salida/flujo-hoja.png"
