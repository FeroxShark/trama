#!/usr/bin/env bash
# Instala el lanzador de trama para este usuario: `~/.local/bin/trama`, la entrada
# del menú de apps y el ícono. No copia la app: el lanzador abre el build de ESTE
# checkout, y si faltan `node_modules/` o el build los arma. Idempotente.
# También instala y habilita la unidad de usuario (`systemd/trama.service`): trama arranca
# sola y escondida al iniciar la sesión gráfica y se vuelve a levantar si muere. NO la
# arranca ahora (no pisa la trama que esté abierta): entra al próximo inicio de sesión, o
# la primera vez que se abra `trama` sin ninguna corriendo.
# Lo mismo con el motor sin ventana (`systemd/trama-motor.service`, WantedBy=default.target): instalado y
# habilitado, sin arrancarlo; para que siga sin sesión gráfica hace falta `loginctl enable-linger $USER`
# (se hace a mano: pide sudo). Esa unidad es una plantilla: lleva `@RAIZ@` donde va la ruta de este checkout
# y se instala como archivo con la ruta ya puesta (si movés el checkout, volvé a correr este script).
# Y registra el hook que dice quién compacta en `~/.claude/settings.json` (`scripts/registrar-hook.mjs`).
#
# Con o sin motor, instala y activa ahora dos timers: trama-tope-juego (cada 30 s) y trama-motores-sesion (diario, 10:00).
# Sus .service corren los guiones de ~/.local/share/trama/fuente/motor/bin (la copia del producto).
#
# uso: scripts/instalar.sh [--raiz DIR] [--sin-motor]
#   --raiz DIR    instala el lanzador y la unidad para la app de DIR (la copia estable del producto,
#                 ~/.local/share/trama/app) en vez de este checkout. Con --raiz no se chequea el worktree.
#   --sin-motor   no instala ni habilita trama-motor.service (el instalador del producto, instalar-producto.sh,
#                 ya escribe la suya: si no, las dos se pisarían).
set -euo pipefail

raiz="$(cd "$(dirname "$0")/.." && pwd)"
raiz_dada=0 sin_motor=0
while [ $# -gt 0 ]; do
  case "$1" in
    --raiz)      [ -n "${2:-}" ] || { echo "uso: --raiz DIR" >&2; exit 2; }
                 raiz="$(cd "$2" && pwd)" || { echo "instalar.sh: no existe $2" >&2; exit 2; }
                 raiz_dada=1; shift 2 ;;
    --sin-motor) sin_motor=1; shift ;;
    *) echo "uso: instalar.sh [--raiz DIR] [--sin-motor]" >&2; exit 2 ;;
  esac
done
datos="${XDG_DATA_HOME:-$HOME/.local/share}"
bin="$HOME/.local/bin/trama"
desktop="$datos/applications/trama.desktop"
iconos="$datos/icons/hicolor"
unidades="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"

# Desde un worktree el lanzador quedaría apuntando a una carpeta que se borra (sólo el raiz por defecto:
# con --raiz es la copia del producto y no importa de dónde se la mandó a instalar).
if [ "$raiz_dada" = 0 ] && [ "$(git -C "$raiz" rev-parse --git-dir 2>/dev/null)" != "$(git -C "$raiz" rev-parse --git-common-dir 2>/dev/null)" ]; then
  echo "instalar.sh: $raiz es un worktree; corrélo desde el checkout principal" >&2
  exit 1
fi

# Lo que pide la receta (`proyecto.toml`): Electron bajado y el build armado. Sólo si falta.
[ -x "$raiz/node_modules/electron/dist/electron" ] || (cd "$raiz" && npm ci)
[ -f "$raiz/dist/index.html" ] && [ -f "$raiz/dist-electron/main.js" ] || (cd "$raiz" && npm run build)

mkdir -p "$(dirname "$bin")" "$(dirname "$desktop")" "$iconos/scalable/apps" "$iconos/256x256/apps"

# El binario real de Electron, no node_modules/.bin/electron (cli.js lo lanzaría
# como hijo y la ventana quedaría en otro proceso).
# El lanzador es /bin/sh: comillas simples, incluso si la ruta contiene una comilla.
raiz_lanzador=${raiz//\'/\'\\\'\'}
# Se escribe aparte y se cambia de una: la ventana puede estar arrancando por acá justo ahora.
cat >"$bin.nuevo.$$" <<EOF
#!/bin/sh
# Lanzador de trama (lo escribe scripts/instalar.sh): abre el build de este checkout.
raiz='$raiz_lanzador'
electron="\$raiz/node_modules/electron/dist/electron"
# Si una instalación lo está cambiando justo ahora (falta, o está a medio escribir y ejecutarlo da 126), se lo espera acá, hasta un minuto:
# salir haría que systemd insista cada medio segundo hasta rendirse. Sólo se prueba uno recién puesto; el de siempre abre sin demora.
espera=0
while [ "\$espera" -lt 60 ]; do
  if [ -x "\$electron" ]; then
    [ -n "\$(find "\$electron" -cmin -2 2>/dev/null)" ] || break
    ELECTRON_RUN_AS_NODE=1 "\$electron" -v >/dev/null 2>&1
    [ \$? -eq 126 ] || break
  elif [ "\$espera" -ge 2 ]; then
    break
  fi
  espera=\$((espera + 1))
  sleep 1
done
[ -x "\$electron" ] || (cd "\$raiz" && npm ci) || exit 1
[ -f "\$raiz/dist/index.html" ] && [ -f "\$raiz/dist-electron/main.js" ] || (cd "\$raiz" && npm run build) || exit 1
# Con la unidad habilitada, la app la corre systemd (trama.service, que entra por acá con
# TRAMA_UNIDAD): si no está andando se la arranca ahí, con la ventana pedida a la vista, en vez de
# abrir una suelta que nadie volvería a levantar. Si ya anda (o hay una suelta), el electron de
# abajo es la segunda instancia: le muestra la ventana a la que está y sale.
if [ -z "\$TRAMA_UNIDAD" ] && [ \$# -eq 0 ] && systemctl --user is-enabled -q trama.service 2>/dev/null && ! systemctl --user is-active -q trama.service; then
  estado="\${HILOS_STATE:-\$HOME/.local/state/hilos}"
  mkdir -p "\$estado" && echo foco >"\$estado/mostrar"
  systemctl --user start trama.service && exit 0
fi
# --- wayland
# Una unidad puede heredar un WAYLAND_DISPLAY viejo (otro compositor, otra sesión). Sin ese socket Electron se cae al iniciar, y esos cierres
# seguidos hacen que «Actualizar» dé la versión nueva por mala y vuelva atrás (2026-11-10: 0.2.61, 0.2.62 y 0.2.63). Si el socket no existe, se usa el que haya.
# Sin WAYLAND_DISPLAY (lo lanzó un entorno sin sesión gráfica) también se usa el que haya: si no, Electron cae en XWayland (borrosa, 2026-11-15).
sock_dir="\${XDG_RUNTIME_DIR:-/run/user/\$(id -u)}"
pantalla="\$sock_dir/\$WAYLAND_DISPLAY"
case "\$WAYLAND_DISPLAY" in /*) pantalla="\$WAYLAND_DISPLAY" ;; esac
if [ -z "\$WAYLAND_DISPLAY" ] || [ ! -S "\$pantalla" ]; then
  for s in "\$sock_dir"/wayland-[0-9]*; do
    if [ -S "\$s" ]; then WAYLAND_DISPLAY="\${s##*/}"; export WAYLAND_DISPLAY; break; fi
  done
fi
# --- fin wayland
exec "\$electron" "\$raiz" "\$@"
EOF
chmod +x "$bin.nuevo.$$"
mv -f "$bin.nuevo.$$" "$bin"

install -m 644 "$raiz/public/favicon.svg" "$iconos/scalable/apps/trama.svg"
install -m 644 "$raiz/public/icon.png" "$iconos/256x256/apps/trama.png"

# StartupWMClass: el app_id de la ventana en Wayland es el `name` de package.json.
# Primero el escape de argv; después el de cadenas del formato .desktop.
bin_desktop=${bin//\\/\\\\}
bin_desktop=${bin_desktop//\"/\\\"}
bin_desktop=${bin_desktop//\`/\\\`}
bin_desktop=${bin_desktop//\$/\\\$}
bin_desktop=${bin_desktop//\\/\\\\}
bin_desktop=${bin_desktop//%/%%}
cat >"$desktop" <<EOF
[Desktop Entry]
Type=Application
Name=trama
Comment=Workers de pa y líderes de Claude
Exec="$bin_desktop"
Icon=trama
Terminal=false
Categories=Development;
Keywords=trama;hilos;pa;claude;workers;
StartupWMClass=trama
StartupNotify=false
EOF

command -v update-desktop-database >/dev/null && update-desktop-database -q "$(dirname "$desktop")" || true

# Las unidades de usuario. La ventana (trama.service) para la sesión gráfica, enlazada al archivo del repo; el
# motor (trama-motor.service) para default.target, escrito con la ruta de este checkout en lugar de `@RAIZ@`
# (un `%` en la ruta se duplica: es el especificador de systemd). Sin `--now`: no se le cruzan a una trama
# abierta a mano (ver arriba).
if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
  mkdir -p "$unidades"
  ln -sfn "$raiz/systemd/trama.service" "$unidades/trama.service"
  if [ "$sin_motor" = 1 ]; then
    systemctl --user daemon-reload
    systemctl --user enable trama.service
    echo "unidades: $unidades/trama.service (habilitada; arranca con la sesión gráfica o al abrir trama)"
  else
    # rm antes: si quedó el enlace de una versión anterior, escribir encima pisaría la plantilla del repo.
    rm -f "$unidades/trama-motor.service"
    # systemd interpreta escapes C antes de ejecutar; sed necesita además sus propios escapes.
    raiz_unidad=${raiz//\\/\\x5c}
    raiz_unidad=${raiz_unidad// /\\x20}
    raiz_unidad=${raiz_unidad//$'\t'/\\x09}
    raiz_unidad=${raiz_unidad//$'\n'/\\x0a}
    raiz_unidad=${raiz_unidad//\'/\\x27}
    raiz_unidad=${raiz_unidad//\"/\\x22}
    raiz_unidad=${raiz_unidad//\$/\$\$}
    raiz_unidad=${raiz_unidad//%/%%}
    raiz_sed=${raiz_unidad//\\/\\\\}
    raiz_sed=${raiz_sed//&/\\&}
    raiz_sed=${raiz_sed//|/\\|}
    sed "s|@RAIZ@|$raiz_sed|g" "$raiz/systemd/trama-motor.service" >"$unidades/trama-motor.service"
    systemctl --user daemon-reload
    systemctl --user enable trama.service trama-motor.service
    echo "unidades: $unidades/trama.service (habilitada; arranca con la sesión gráfica o al abrir trama)"
    echo "          $unidades/trama-motor.service (habilitada, sin arrancar; sin sesión gráfica pide: loginctl enable-linger $USER)"
  fi
  # Los timers: éstos sí arrancan ya (no le cruzan nada a una trama abierta).
  for u in trama-tope-juego.service trama-tope-juego.timer trama-motores-sesion.service trama-motores-sesion.timer; do
    ln -sfn "$raiz/systemd/$u" "$unidades/$u"
  done
  systemctl --user daemon-reload
  systemctl --user enable --now trama-tope-juego.timer trama-motores-sesion.timer
  echo "timers: trama-tope-juego (cada 30 s) y trama-motores-sesion (diario, 10:00), activos"
else
  echo "instalar.sh: sin systemd de usuario; la unidad no se instaló (trama se abre a mano)" >&2
fi

# El hook que dice quién compacta (electron/compactando.ts): Claude Code no lo deja escrito en ningún lado y el
# settings de usuario no es del repo, así que lo registra acá (PreCompact / PostCompact en ~/.claude/settings.json,
# sin pisar los otros hooks; idempotente). Si el settings no se puede tocar, avisa y la instalación sigue.
node "$raiz/scripts/registrar-hook.mjs" || echo "instalar.sh: el hook de compactando no quedó registrado (ver arriba)" >&2
echo "instalado: $bin, $desktop"
