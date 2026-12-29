#!/bin/bash
# Graba las piezas de la portada (README y web) con la Trama REAL y la interfaz de hoy, en inglés y en español.
#
#   python3 motor/scripts/guardia_pruebas.py -- app/scripts/portada/grabar.sh [carpeta-de-salida]     (default: /tmp/trama-portada/salida)
#
# Qué hace: compila la app (salvo SIN_BUILD=1), la copia a una carpeta de trabajo y corre cada pieza dentro de una caja bwrap (sin
# red, sin el home real, sin agentes del dueño) con un `claude` falso que sigue un guion (claude-demo.mjs, textos.json). La caja vive
# en un Hyprland headless anidado (hypr_aislado.py): no toca la sesión, los monitores ni el mouse reales, ni el motor, ni ~/.config/trama.
# Lo que se mueve se graba por CDP a ritmo real (grabadora.mjs). Al final exportar.py saca los formatos y las hojas de cuadros.
# Variables: SIN_BUILD=1 · SOLO="recorrido hero …" (piezas; default todas) · IDIOMAS="en es" · SIN_EXPORTAR=1 (sólo graba) ·
#   TRABAJO=<carpeta> (queda para mirar) · HYPR_AISLADO=<ruta a hypr_aislado.py>.
# Piezas: recorrido hero equipo logos pregunta celular ayudante modelos (una escena-<pieza>.py cada una).
# Necesita: bwrap, Hyprland, ffmpeg, imagemagick, python3, node ≥ 22.
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$AQUI/../.." && pwd)
SALIDA=$(realpath -m "${1:-/tmp/trama-portada/salida}")
CASA_REAL=$(getent passwd "$(id -u)" | cut -d: -f6)   # la guardia de pruebas cambia HOME
HYPR_AISLADO=${HYPR_AISLADO:-$CASA_REAL/Proyectos/asistente-voz/shark/pruebas/hypr_aislado.py}
if [ -z "${TRABAJO:-}" ]; then TRABAJO=$(mktemp -d /tmp/trama-portada-XXXXXX); trap 'rm -rf "$TRABAJO"' EXIT; fi
PIEZAS=${SOLO:-recorrido hero equipo logos pregunta celular ayudante modelos}
IDIOMAS=${IDIOMAS:-en es}
[ -f "$HYPR_AISLADO" ] || { echo "falta hypr_aislado.py (HYPR_AISLADO=$HYPR_AISLADO)" >&2; exit 2; }
for c in bwrap Hyprland ffmpeg ffprobe magick python3 node; do command -v $c >/dev/null || { echo "falta $c" >&2; exit 2; }; done

if [ "${SIN_BUILD:-}" != 1 ]; then
  (cd "$APP" && npx tsc -p tsconfig.electron.json && npx vite build >/dev/null && node scripts/build-listo.mjs >/dev/null)
fi
[ -f "$APP/dist/index.html" ] && [ -f "$APP/dist-electron/main.js" ] || { echo "falta el build (dist/ y dist-electron/)" >&2; exit 2; }

# Copia de la app (sin enlaces: node_modules se monta aparte) y la caja con su `claude` y su `pa`.
rm -rf "$TRABAJO/trama" "$TRABAJO/bin"; mkdir -p "$TRABAJO/trama/app/node_modules" "$TRABAJO/bin" "$TRABAJO/out" "$SALIDA"
cp -r "$APP/dist" "$APP/dist-electron" "$APP/package.json" "$TRABAJO/trama/app/"
cp -r "$APP/../motor" "$TRABAJO/trama/motor"
cp "$AQUI/claude-demo.mjs" "$TRABAJO/bin/claude"; chmod +x "$TRABAJO/bin/claude"
printf '#!/bin/sh\nexec node /opt/trama/app/dist-electron/cli/pa.js "$@"\n' > "$TRABAJO/bin/pa"; chmod +x "$TRABAJO/bin/pa"
export PORTADA_TRABAJO=$TRABAJO PORTADA_MODULOS=$(readlink -f "$APP/node_modules") PORTADA_ESCENAS=$AQUI

fallaron=()
for idioma in $IDIOMAS; do
  for pieza in $PIEZAS; do
    bien=
    for intento in 1 2 3; do   # un guion a veces no sale entero (un líder que cae a destiempo): se repite
      o="$TRABAJO/out/$pieza-$idioma"; rm -rf "$o"; mkdir -p "$o"
      echo "== $pieza-$idioma (intento $intento)"
      PORTADA_OUT=$o PORTADA_IDIOMA=$idioma timeout 150 python3 "$HYPR_AISLADO" -- "$AQUI/sandbox.sh" "$pieza" 2>&1 | grep -vE 'hypr_aislado|libnotify|^$' | tail -${COLA:-14} || true
      grep -q '"bien": true' "$o/medidas.json" 2>/dev/null && { bien=1; break; }
    done
    [ -n "$bien" ] || fallaron+=("$pieza-$idioma")
    [ -n "$bien" ] && [ "${SIN_EXPORTAR:-}" != 1 ] && python3 "$AQUI/exportar.py" "$o" "$SALIDA" "$pieza" "$idioma"
  done
done
ls -l "$SALIDA"
[ ${#fallaron[@]} = 0 ] || { echo "no salieron: ${fallaron[*]}" >&2; exit 1; }
