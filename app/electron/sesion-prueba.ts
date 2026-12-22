// El entorno gráfico de una prueba o una captura: sin ningún camino a la sesión de la persona (ni su Wayland, ni su X11, ni su
// D-Bus, ni su audio) y con los portales de escritorio tapados. Lo usan scripts/electron-aislado.mjs (por donde pasan Electron y
// Chrome), scripts/test.mjs, `pantalla` y los tests de `pa --integrar` (aislarEnv). `motor/scripts/guardia_pruebas.py` hace lo
// mismo en Python: si cambiás uno, cambiá el otro (lo compara tests/sesion-prueba.test.ts). Sólo Linux; en el resto no toca nada.
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";

type Env = Record<string, string | undefined>;

/** Lo que lleva a la pantalla, el compositor o el audio de la sesión. */
const DE_LA_SESION = /^(PIPEWIRE_|PULSE_|HYPRLAND_)|^(WAYLAND_DISPLAY|WAYLAND_SOCKET|DISPLAY|SWAYSOCK)$/;

/**
 * Servicios de D-Bus que ninguna prueba necesita. Una prueba con su propio `dbus-daemon` y un Hyprland anidado hacía que ese bus
 * activara el portal: al cerrarse el compositor de prueba, `xdg-desktop-portal-hyprland` caía con SIGSEGV en su salida (tablero #3069).
 */
export const PORTALES_TAPADOS = ["org.freedesktop.portal.Desktop", "org.freedesktop.impl.portal.desktop.hyprland"];

/**
 * Tapa los portales para todo `dbus-daemon --session` que arranque con ese `XDG_RUNTIME_DIR` o ese `XDG_DATA_HOME`: el daemon busca
 * los servicios ahí antes que en /usr/share y se queda con el primero de cada nombre.
 */
export function taparPortales(...bases: string[]): void {
  for (const base of bases) {
    const dir = path.join(base, "dbus-1", "services");
    mkdirSync(dir, { recursive: true });
    for (const n of PORTALES_TAPADOS) writeFileSync(path.join(dir, `${n}.service`), `[D-BUS Service]\nName=${n}\nExec=/bin/false\n`);
  }
}

/** ¿`run` es la carpeta de la sesión real (`/run/user/<uid>`) o algo de adentro? Sin valor también: todos caen ahí por defecto. */
export function esRunReal(run: string | undefined, uid: number = process.getuid?.() ?? 1000): boolean {
  if (!run) return true;
  const real = `/run/user/${uid}`;
  let r = path.resolve(run);
  try {
    r = realpathSync(r);
  } catch {
    /* todavía no existe */
  }
  return r === real || r.startsWith(`${real}/`);
}

/** Una copia de `env` sin la sesión real. `run`: el `XDG_RUNTIME_DIR` propio; el que ya trae `env` se respeta si no es el real. */
export function sinSesionReal(env: Env, run: string, uid?: number): Env {
  const e: Env = { ...env };
  for (const k of Object.keys(e)) if (DE_LA_SESION.test(k)) delete e[k];
  if (esRunReal(e.XDG_RUNTIME_DIR, uid)) e.XDG_RUNTIME_DIR = run;
  e.DBUS_SESSION_BUS_ADDRESS = `unix:path=${e.XDG_RUNTIME_DIR}/sin-bus`;
  return e;
}

/**
 * Los argumentos de Electron para dibujar sin ninguna pantalla: sin displays Chromium cae al arrancar (SIGTRAP), aun con render
 * offscreen, y elige la plataforma antes de cargar el main. Sin el tamaño, la pantalla de mentira deja la app en 360 px.
 */
export function argsSinPantalla(args: string[], tam = "1920,1200"): string[] {
  const resto = args.filter((a) => !/^--ozone-platform(-hint)?=/.test(a));
  return [...resto, "--ozone-platform=headless", ...(resto.some((a) => a.startsWith("--ozone-override-screen-size=")) ? [] : [`--ozone-override-screen-size=${tam}`])];
}
