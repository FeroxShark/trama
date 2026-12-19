#!/bin/bash
# Corre dentro del Hyprland anidado (lo lanza grabar.sh por hypr_aislado.py): todo lo demás va en una caja bwrap sin
# el home real, sin red y sin los agentes del dueño (opencode, agy, codex, ollama). Uso: sandbox.sh <escena> (hero|gif|probe).
# Entorno que espera: PORTADA_TRABAJO (carpeta con dist/, dist-electron/, motor/ ya copiados y out/), PORTADA_MODULOS
# (node_modules del app), PORTADA_ESCENAS (esta carpeta), PORTADA_TAM ("1792 1120"). WAYLAND_DISPLAY y XDG_RUNTIME_DIR son los del anidado.
set -e
D=${PORTADA_TRABAJO:?}; U=$(id -u)
H=$(mktemp -d "$D/home-XXXXXX")
printf 'root:x:0:0::/root:/bin/sh\ndev:x:%s:%s:Dev:/home/dev:/bin/bash\n' "$U" "$(id -g)" > "$D/passwd"
hide=()
for b in opencode agy codex ollama; do [ -e /usr/bin/$b ] && hide+=(--ro-bind /dev/null /usr/bin/$b); done
exec bwrap --die-with-parent --unshare-pid --unshare-net --unshare-uts --hostname devbox --clearenv \
  --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/bin /sbin --symlink usr/lib /lib --symlink usr/lib /lib64 \
  "${hide[@]}" --ro-bind /etc /etc --ro-bind "$D/passwd" /etc/passwd --ro-bind /sys /sys --proc /proc --dev /dev \
  --tmpfs /tmp --tmpfs /run --dir "/run/user/$U" --ro-bind "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" "/run/user/$U/wayland-demo" \
  --bind "$H" /home/dev --ro-bind "$D/trama" /opt/trama --ro-bind "$PORTADA_MODULOS" /opt/trama/app/node_modules \
  --ro-bind "$D/bin" /opt/bin --ro-bind "$PORTADA_ESCENAS" /opt/portada --bind "$D/out" /out \
  --setenv HOME /home/dev --setenv USER dev --setenv LANG en_US.UTF-8 --setenv TZ UTC --setenv PATH /opt/bin:/usr/bin \
  --setenv XDG_RUNTIME_DIR "/run/user/$U" --setenv WAYLAND_DISPLAY wayland-demo --setenv TAM "${PORTADA_TAM:-1792 1120}" --setenv ESCALA "${PORTADA_ESCALA:-1.4}" \
  --setenv FAKE_PACE "${PORTADA_PACE:-1}" --setenv PA_RAM_WORKER_MB 64 --setenv PA_RAM_RESERVA_MB 0 --setenv PA_TOPE_VIVOS 0 --chdir /home/dev \
  python3 /opt/portada/driver.py "$@"
