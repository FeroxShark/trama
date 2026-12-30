#!/usr/bin/env bash
# Captura de la barra en un estado forzado (sin mouse ni teclado): la app se
# renderiza offscreen con fixtures, escribe el PNG y se cierra (~2 s). No abre
# ninguna ventana. Una foto de pantalla (grim) no sirve: se lleva puesto el
# puntero y los overlays de capa que haya encima (mascota, carteles, salvapantallas).
#
# uso: scripts/captura.sh <estado> [VAR=valor ...]
#   estado: normal | hover | colapsado | cerrados | modelo | esfuerzo |
#           trabajando | oculta | vacio | buscar | lider | lider-terminal | lider-nuevo | lider-nuevo-carpeta | lider-nuevo-proyecto | arbol |
#           aviso | ajustes | ramas | ramas-confirmar | ramas-conflicto | ramas-lanzar | ramas-lanzar-error | estadisticas |
#           privado[HILOS_VARIANTE=bloqueado|crear|cargando|permiso|plan|preguntas|consulta|consulta-hecha] (los PNG de las variantes llevan el sufijo correspondiente) |
#           lider-celular (un chat que se sigue desde el celular: la marca en la barra y la línea de sólo lectura) | lider-trabajando | lider-mcp | lider-avisos | settle-confirmar | worker-vista | worker-vista-vivo |
#           estadisticas-30 | estadisticas-medido | estadisticas-vacia | claude | claude-abierto | ocultos |
#           lider-sistema | lider-estado[HILOS_VARIANTE=uno|doce|largo|abierta|vuelta|abierta-doce|dormir|dormido|noche|noche-doce…] | lider-limpio[HILOS_VARIANTE=nuevo|viejo] | lider-tablero-dejado[HILOS_VARIANTE=respondida|cerrada|muchas|fotos|fotos-paradas|foto-unica|foto-falta|foto-sin] | lider-cambio-motor[menu|confirmar] | cuenta-lider | sistema | herramientas | lider-compactando |
#           trama|trama-abierto|trama-sucio|trama-ocupado|trama-instalada|instalando-bajando|instalando-compilando|instalando-motor|instalando-ventana|instalando-lento (el aviso de una Trama nueva, con una instalada vieja forzada) |
#           novedades (el aviso «Novedades de la vX.Y.Z» del pie, abierto; con `ajustes` + HILOS_VARIANTE=novedades, Ajustes > Actualizaciones con el historial) |
#           lider-techo[HILOS_VARIANTE=nada|una|tres|tres-abierto|espera|fondo] (lo que corre, arriba de la caja) | lider-trabaja[HILOS_VARIANTE=<estado>[-junto|-abierto|-plegado|-muchos|-vacio]] (el logo que trabaja, arriba de la caja: variantes en src/modo.ts) | lider-relevo | lider-imagenes | lider-editar | lider-puntos[HILOS_VARIANTE=abierto|confirmar] | lider-tabla | lider-formato | lider-larga | lider-listas[HILOS_VARIANTE=numeros] | lider-pensando | lider-intermedios | lider-cola[HILOS_VARIANTE=uno|largo|largo-tres|fallo|camino|aviso|visor|muchos] | lider-gemini | herramientas-resultados | lider-hover | te-espera | atencion[-300] |
#           tablero | tablero-detalle | tablero-proyectos | tablero-iniciar | tablero-pospuestos | tablero-maquinas | tablero-vacio | maquinas-selector[-caida] | acople-app-tira[HILOS_VARIANTE=abierta] (la columna derecha plegada) | tablero-nuevo[-proyecto[HILOS_VARIANTE=fotos|…]|-chat|-avisar|-limpiar|-repasar[HILOS_VARIANTE=tiradas|vacio|deshacer]] | lider-muerto | lider-app-muerto |
#           recorrido[HILOS_VARIANTE=respuesta|destino|al-dia] (la pantalla de novedades, con datos de ejemplo) |
#           apoyo-demo | compactando | mision[HILOS_VARIANTE=contexto|fotos|foto-unica] (el panel «Misión»; con fotos, las de su Tablero) | contexto-panel[HILOS_VARIANTE=refrescado] | contexto-panel-cat | contexto-panel-ayuda | contexto-panel-skills[HILOS_VARIANTE=buscar] | contexto-panel-previa[HILOS_VARIANTE=sin-base] | contexto-panel-sub | orden-arrastrando | orden-menu | orden-prioridad | proyectos | activas[plegada|fijo] | calientes (líderes con el caché caliente) | mover-menu | pc-apagada | pc-prendiendo | pc-prendida   (ver `Captura` en src/modo.ts)
#           con CELU=412x915, lider-permiso[HILOS_VARIANTE=descrito|largo] (la hoja del celular con lo que dijo que hace, y con un comando de 30 renglones)
#           lista-celular (con CELU): el teléfono con varios chats y sus workers; HILOS_VARIANTE=chat|mision|pregunta|tres|nada|vacia|muchos|largos|sin-abrir, fria (todo quieto: un proyecto abierto y ocho plegados) y dosmaq, que se juntan con guiones.
#           dormias[HILOS_VARIANTE=0|1|3[-tarde][-pastilla]] («Mientras dormías», la pila de tarjetas al volver)
#   DIR=prueba       subcarpeta de bench-resultados/captura/ donde va el PNG (default: la carpeta misma);
#                    con una "/" es la ruta entera (DIR=/tmp/capturas)
#   TAM="1920 1200"  tamaño del PNG en px
#   ESCALA=1.5       zoom: 1920×1200 a 1.5× son 1280×800 de CSS
#   HILOS_LETRA=16   tamaño de letra (11 a 18); HILOS_FUENTE=inter y HILOS_MONO=fira,
#                    las fuentes (ids en src/tipografia.ts); HILOS_ESTILO=ventana|islas|vidrio
#                    el estilo de la ventana (sin él, vidrio: las capturas no leen preferencias.json);
#                    con `ajustes`, HILOS_VARIANTE=fuente|mono deja abierto ese selector
#                    con `ajustes`, HILOS_VARIANTE=cupos-grok-falta|cupos-grok-sesion|cupos-grok-codigo|cupos-grok-listo|cupos-grok-roto|cupos-grok-celu: Grok en Plan y cupos (sin instalar, sin sesión, con el código, conectado, roto, desde el celular); mdl-grok|mdl-grok-sesion: Grok en los tipos de tarea, y por qué no está
#                    con `ajustes`/`estadisticas`, HILOS_VARIANTE=error deja el panel
#                    que no cargó, con su Reintentar
#                    con `ajustes`, HILOS_VARIANTE=mdl-curva|mdl-curva-tabla|mdl-curva-tip|mdl-curva-viejo|mdl-curva-vacio: el gráfico «Qué modelo conviene» de Modelos; HILOS_TEMA=claro el tema claro
#                    con `ajustes`, HILOS_VARIANTE=cuentas|celular|editando|editando-mal: las cuentas (Windows), el acceso desde el celular, lo editado sin guardar, lo que no vale
#                    con `lider-trabajando`, HILOS_VARIANTE=pendiente|pendiente-modelo: otro esfuerzo / otro modelo elegido con el turno en curso (la marca "próx.")
#                    con `bienvenida`, HILOS_VARIANTE=proveedores-sin: «Tus proveedores» con nada instalado
#                    con `lider-nuevo`, HILOS_VARIANTE=sin-conectar|solo-chatgpt: ningún proveedor conectado (el botón dice «Conectar») / sólo ChatGPT
#                    con `lider-nuevo-carpeta`, HILOS_VARIANTE=buscar: el selector de carpeta abierto y filtrado con "trama" (el buscador y la lista; Otra carpeta… sigue abajo); =buscar-nada: sin coincidencias ("zzz"), con Otra carpeta… sola
#                    con `herramientas-resultados`, HILOS_VARIANTE=archivo-imagen|archivo-texto|archivo-md|archivo-pdf deja abierto el visor con el primer archivo de ese tipo
#                    con `contexto-panel`, HILOS_VARIANTE=lleno: el líder con la ventana casi llena (la tarjeta del anillo en ámbar, con "Casi llena"); HILOS_TEMA=claro el tema claro
#                    con `worker-vista`, HILOS_VARIANTE=falla|decision|falta-info: la vista de un worker que murió / que pide una decisión / que frenó por falta de información (tarjeta coral / ámbar / chip «le falta info»); sin variante, uno que terminó (calmo). Con `lider-sistema`: el aviso automático con filas de falla y decisión resaltadas. HILOS_TEMA=claro el tema claro
#                    con `lider-formato`, HILOS_VARIANTE=larga la conversación de 3000 mensajes; con `lider-imagenes`, =visor el visor con la imagen sin llegar
#                    con `uso` (el detalle de los cupos abierto), HILOS_VARIANTE=cupos-fable: Claude con el límite por modelo de Fable, Codex, Google y OpenCode (los aros son los dos más apretados de todos)
#                    con `uso`, HILOS_VARIANTE=cupos-regalo: Google abierto con un regalo de cupo y reinicios guardados
#                    con `normal`, HILOS_VARIANTE=cupos-todo|cupos-google|cupos-sin-cupo (la tarjeta de cupos de la barra: todo normal / un grupo con poco cupo / varios agotados) y el sufijo -angosta abre la barra en su ancho mínimo; HILOS_TEMA=claro el tema claro
#                    con `atencion` (la lista con un fallo, una decisión, un líder que espera y workers corriendo), HILOS_VARIANTE=atencion-300 la barra a 300 px; HILOS_VARIANTE=resuelto lo mismo con todo ya resuelto (sin chips ni ámbar); HILOS_TEMA=claro el tema claro
#                    con `modelo`, HILOS_VARIANTE=sin-cupo: el selector con las cinco columnas, Google con Claude/GPT y Argon sin cupo, Gemini Flash con poco cupo, OpenCode gratis agotado, y Argon elegido (la marca del chip)
#                    con `lider-avisos`, HILOS_VARIANTE=seguir-con|seguir-con-todos|seguir-con-nadie: «Seguir con otro modelo» (#1791) abierto en Disponibles, en Todos o sin ninguno disponible; sin variante, el botón en la línea del límite de uso
#   HILOS_VARIANTE=real (con `normal`, `proyectos`, `mision` y `lider-cola`): datos con la forma de una barra muy usada (src/datos/fixtures-real.ts),
#                    columna de 370 px. Igual a la pantalla del dueño (HILOS_TEMA=mio toma los colores de HILOS_MIO):
#                    ESCALA=1 TAM="1898 1058" HILOS_IDIOMA=en HILOS_TEMA=mio HILOS_MIO='{"fondo":"#000000","superficie":"#131014","texto":"#ffffff","acento":"#ac69e2"}' HILOS_LETRA=15 HILOS_FUENTE=geist HILOS_VARIANTE=real VIDRIO=<imagen> scripts/captura.sh mision
#   ej: scripts/captura.sh hover
#   HILOS_VARIANTE=dosmaq|dosmaq-laptop|dosmaq-caida  dos máquinas (PC y Laptop) sobre los datos de cualquier estado; se junta con otras variantes con un guion
#   VIDRIO=/ruta/img  fuerza `<html data-vidrio="si">` y pinta esa imagen desenfocada detrás de la raíz (un escritorio de fondo; sólo en capturas)
#   celular: CELU=412x915 scripts/captura.sh normal (px CSS; a doble densidad y con el dedo: pointer coarse). El nombre lleva el sufijo -412x915.
#                    Con HILOS_VARIANTE=mas, el «⋯» de la cabecera abierto; el dictado, con `lider-dictado` HILOS_VARIANTE=grabando.
#
# Deja bench-resultados/captura/[<DIR>/]<estado>.png (esa carpeta no va al repo). Requiere el build: `npm run build`
# y ImageMagick (`magick`).
set -euo pipefail

raiz="$(cd "$(dirname "$0")/.." && pwd)"
estado="${1:?estado}"; shift
bin="$raiz/node_modules/electron/dist/electron"
# Se busca antes de limpiar el PATH: node suele vivir en el home (nvm, fnm).
nodo="$(command -v node)" || { echo "falta node"; exit 1; }
nombre="$estado"
if [[ "$estado" == privado ]]; then
  variante="${HILOS_VARIANTE:-}"
  for arg in "$@"; do
    [[ "$arg" == HILOS_VARIANTE=* ]] && variante="${arg#*=}"
  done
  case "$variante" in
    bloqueado|crear|cargando|permiso|plan|preguntas|consulta|consulta-hecha|herramientas|trabajando|espera|termino|sin-internet) nombre="$estado-$variante" ;;
  esac
fi
# El celular: `CELU=412x915` fija el viewport en px CSS, a densidad 2 y con el dedo (electron/main.ts, HILOS_TACTIL).
if [[ -n "${CELU:-}" ]]; then
  nombre="$nombre-$CELU"
  TAM="$(( ${CELU%x*} * 2 )) $(( ${CELU#*x} * 2 ))"
  ESCALA=2
  export HILOS_TACTIL=1
fi
case "${DIR:-}" in
  */*) out="$DIR/$nombre.png" ;;
  "") out="$raiz/bench-resultados/captura/$nombre.png" ;;
  *) out="$raiz/bench-resultados/captura/$DIR/$nombre.png" ;;
esac
mkdir -p "$(dirname "$out")"

[[ -x "$bin" ]] || { echo "falta $bin (npm install)"; exit 1; }
[[ -f "$raiz/dist-electron/main.js" && -f "$raiz/dist/index.html" ]] || { echo "falta el build (npm run build)"; exit 1; }

# Nunca con lo de la persona: un HOME vacío con sus XDG, un estado y un perfil temporales, y sin directorios del home en el PATH.
# `electron/aislar.ts` además hace fallar la corrida (salida 97) si algo toca el HOME de verdad.
casa="$(mktemp -d "${TMPDIR:-/tmp}/trama-captura-XXXXXX")"
trap 'rm -rf "$casa"' EXIT
camino="$(printf %s "$PATH" | tr ':' '\n' | grep -v "^$HOME\(/\|$\)" | paste -sd: || true)"
# La app lee de motor/ (fuera de app/): los topes de Go (motor/opencode/go-topes.{json,mjs}, electron/opencode-go.ts). Esa carpeta del checkout es lo que se permite además de app/.
motor="$(cd "$raiz/.." && pwd)/motor"
# VIDRIO=/ruta/a/imagen: se copia a la casa de prueba (la app nunca lee el home de verdad) y el main la pasa a la página.
vidrio_env=()
if [[ -n "${VIDRIO:-}" ]]; then
  [[ -f "$VIDRIO" ]] || { echo "VIDRIO: no existe $VIDRIO"; exit 1; }
  cp "$VIDRIO" "$casa/vidrio-fondo.${VIDRIO##*.}"
  vidrio_env=(HILOS_VIDRIO="$casa/vidrio-fondo.${VIDRIO##*.}")
fi
set +e
tam_def="1920 1200"
[[ "$estado" == acople-angosto* ]] && tam_def="1425 1200"
[[ "$estado" == acople-angosto* && "${ESCALA:-1.5}" == "1" ]] && tam_def="950 800"
# electron-aislado.mjs le saca la pantalla, el D-Bus y el audio de la sesión; la pantalla de mentira mide lo que el PNG.
tam="${TAM:-$tam_def}"
env -u CLAUDE_CONFIG_DIR -u PA_STATE -u PROYECTOS_REGISTRY -u TABLERO_DIR -u TABLERO_VISTA \
  HOME="$casa" XDG_CONFIG_HOME="$casa/.config" XDG_DATA_HOME="$casa/.local/share" XDG_CACHE_HOME="$casa/.cache" XDG_STATE_HOME="$casa/.local/state" \
  PATH="$camino" HILOS_STATE="$casa/estado" HILOS_PERFIL="$casa/perfil" HILOS_AISLAR_PERMITE="$motor${HILOS_AISLAR_PERMITE:+:$HILOS_AISLAR_PERMITE}" \
  HILOS_CAPTURA="$estado" HILOS_CAPTURA_PNG="$out" HILOS_TAM="${TAM:-$tam_def}" HILOS_ESCALA="${ESCALA:-1.5}" HILOS_IDIOMA="${HILOS_IDIOMA:-es}" ${vidrio_env[@]+"${vidrio_env[@]}"} "$@" \
  timeout 15 "$nodo" "$raiz/scripts/electron-aislado.mjs" "$raiz" "--ozone-override-screen-size=${tam/ /,}" 2>"$casa/err" >/dev/null
rc=$?
set -e
grep '^\[aislar\]' "$casa/err" || true
[[ $rc -eq 0 ]] || { echo "$estado: falló (salida $rc; 97 = tocó lo de la persona)"; exit 1; }
echo "$estado: $out ($(magick identify -format '%wx%h' "$out"))"

