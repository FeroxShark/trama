// Hook `afterPack` de electron-builder.yml (sólo Linux): envuelve el binario `trama` en un lanzador POSIX `/bin/sh`
// que pasa `--no-sandbox` únicamente cuando el sandbox de Chromium no puede usarse (p. ej. Ubuntu 24.04 con
// `apparmor_restrict_unprivileged_userns=1`, `unprivileged_userns_clone=0` o `max_user_namespaces=0`, y sin
// `chrome-sandbox` setuid de root, como pasa siempre en una AppImage). Donde el sandbox sí anda, no toca los argumentos.
//
// ¿Por qué acá y no en `app/electron/main.ts` con `app.commandLine.appendSwitch("no-sandbox")`?
// Porque Chromium corre el chequeo del SUID sandbox (`setuid_sandbox_host.cc:166`, rc 133) en C++ antes de cargar
// `main.js`: para cuando arranca JS ya abortó. El flag tiene que llegar en argv antes de lanzar el ELF de Electron.
import { chmodSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

const MARCA_LANZADOR = "# trama-lanzador-sandbox";

/**
 * Genera el lanzador POSIX `/bin/sh` que reemplaza a `<nombre>` y ejecuta `<nombre>.bin`.
 * `TRAMA_SANDBOX_PROC` (opcional, sólo para tests) cambia la raíz `/proc/sys`.
 */
export function guionLanzador(nombre = "trama") {
  if (!/^[A-Za-z0-9._-]+$/.test(nombre)) throw new Error(`nombre de binario inválido: ${nombre}`);
  return `#!/bin/sh
${MARCA_LANZADOR}: pasa --no-sandbox sólo si el sandbox de Chromium no puede usarse en Linux.
set -e

self="$0"
if command -v readlink >/dev/null 2>&1; then
  real="$(readlink -f -- "$self" 2>/dev/null || true)"
  [ -n "$real" ] && self="$real"
fi
dir="$(CDPATH= cd -- "$(dirname -- "$self")" && pwd)"
bin="$dir/${nombre}.bin"

# Modo Node (motor headless o CLI interno): nunca pasar flags de Chromium.
if [ -n "\${ELECTRON_RUN_AS_NODE:-}" ]; then
  exec "$bin" "$@"
fi

# Si ya viene --no-sandbox (usuario o AppRun), no duplicarlo.
for arg in "$@"; do
  if [ "$arg" = "--no-sandbox" ]; then
    exec "$bin" "$@"
  fi
done

leer() {
  [ -r "$1" ] || return 1
  v=""
  read -r v < "$1" 2>/dev/null || [ -n "$v" ] || return 1
  printf '%s' "$v"
}

suid_ok() {
  sb="$1"
  [ -f "$sb" ] && [ -u "$sb" ] && [ -x "$sb" ] || return 1
  [ "$(stat -c '%u %a' "$sb" 2>/dev/null || true)" = "0 4755" ]
}

proc_sys="\${TRAMA_SANDBOX_PROC:-/proc/sys}"
if [ "$(leer "$proc_sys/kernel/apparmor_restrict_unprivileged_userns" || true)" = "1" ] \\
  || [ "$(leer "$proc_sys/kernel/unprivileged_userns_clone" || true)" = "0" ] \\
  || [ "$(leer "$proc_sys/user/max_user_namespaces" || true)" = "0" ]; then
  if ! suid_ok "$dir/chrome-sandbox"; then
    exec "$bin" --no-sandbox "$@"
  fi
fi

exec "$bin" "$@"
`;
}

/**
 * Misma detección que el lanzador, en JS puro (para probar con archivos falsos en tmp en Linux y Windows).
 * Devuelve `true` si hace falta agregar `--no-sandbox` al lanzar Electron en Linux.
 */
export function necesitaSinSandbox({
  procSys = "/proc/sys",
  chromeSandbox,
  env = {},
  argv = [],
  leer = (ruta) => {
    try {
      return readFileSync(ruta, "utf8").trim();
    } catch {
      return null;
    }
  },
  stat = (ruta) => {
    try {
      const s = statSync(ruta);
      return { esArchivo: s.isFile(), uid: s.uid, modo: s.mode };
    } catch {
      return null;
    }
  },
} = {}) {
  if (env.ELECTRON_RUN_AS_NODE) return false;
  if (argv.includes("--no-sandbox")) return false;

  const usernsRestringido =
    leer(path.join(procSys, "kernel", "apparmor_restrict_unprivileged_userns")) === "1" ||
    leer(path.join(procSys, "kernel", "unprivileged_userns_clone")) === "0" ||
    leer(path.join(procSys, "user", "max_user_namespaces")) === "0";
  if (!usernsRestringido) return false;

  if (!chromeSandbox) return true;
  const s = stat(chromeSandbox);
  const suidOk = Boolean(s && s.esArchivo && s.uid === 0 && (s.modo & 0o7777) === 0o4755);
  return !suidOk;
}

/**
 * Renombra `<dirSalida>/<nombre>` a `<nombre>.bin` y deja el lanzador en `<nombre>` (idempotente).
 */
export function envolverBinario(dirSalida, nombre = "trama") {
  const ruta = path.join(dirSalida, nombre);
  const real = path.join(dirSalida, `${nombre}.bin`);
  if (!existsSync(ruta) && !existsSync(real)) {
    throw new Error(`envolver-appimage-linux: no existe ${ruta}`);
  }
  if (!existsSync(real)) {
    renameSync(ruta, real);
  } else if (existsSync(ruta)) {
    // Si ya corrió antes, no pisar `<nombre>.bin` con el lanzador.
    const cabeza = readFileSync(ruta, "utf8").slice(0, 200);
    if (!cabeza.includes(MARCA_LANZADOR)) {
      renameSync(ruta, real);
    }
  }
  writeFileSync(ruta, guionLanzador(nombre), "utf8");
  chmodSync(ruta, 0o755);
}

/** Hook `afterPack` de electron-builder: sólo actúa en empaquetados de Linux. */
export default async function envolverAppImage(context) {
  if (context?.electronPlatformName !== "linux") return;
  const nombre = context.packager?.executableName || "trama";
  envolverBinario(context.appOutDir, nombre);
}
