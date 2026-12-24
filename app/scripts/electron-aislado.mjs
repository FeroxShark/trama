#!/usr/bin/env node
// El único lugar por donde las pruebas y las capturas abren Electron o Chrome (lo controla tests/sesion-prueba.test.ts).
// Con sólo importarlo, el script y todo lo que lance quedan sin el Wayland, el X11, el D-Bus ni el audio de la sesión de la
// persona, y con un XDG_RUNTIME_DIR propio (electron/sesion-prueba.ts). En Windows no hay nada que sacar.
//
//   import { lanzarElectron } from "./electron-aislado.mjs";
//   const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], { env: { ...process.env, … }, stdio: "ignore" });
//
// Como comando (scripts/captura.sh, dev/captura-maqueta.cjs): node scripts/electron-aislado.mjs <argumentos de Electron>
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { argsSinPantalla, esRunReal, sinSesionReal, taparPortales } from "../electron/sesion-prueba.ts";
import { turnoOSalir } from "../electron/turno.ts";

const LINUX = process.platform === "linux";
export const OPENCODE_FALSO = path.join(import.meta.dirname, "falsos", process.platform === "win32" ? "opencode.cmd" : "opencode");
export const ELECTRON = path.join(import.meta.dirname, "..", "node_modules", "electron", "dist", process.platform === "win32" ? "electron.exe" : "electron");

// Las pruebas de pantalla abren la app entera: piden el turno de las baterías pesadas (electron/turno.ts) antes de abrir nada.
const script = path.basename(process.argv[1] ?? "");
if (/^prueba-.+\.mjs$|^visual\.mjs$/.test(script)) await turnoOSalir(`${script} en ${path.basename(path.join(import.meta.dirname, "..", ".."))}`);

let run = process.env.XDG_RUNTIME_DIR ?? "";
if (LINUX) {
  if (esRunReal(run)) {
    // En /tmp y corto: la ruta de un socket entra en 107 bytes.
    const base = mkdtempSync("/tmp/tr-");
    run = path.join(base, "run");
    mkdirSync(run, { mode: 0o700 });
    process.on("exit", () => {
      try {
        rmSync(base, { recursive: true, force: true });
      } catch {
        /* algo todavía escribe ahí: queda un resto en /tmp */
      }
    });
  }
  taparPortales(run);
  const limpio = sinSesionReal(process.env, run);
  for (const k of Object.keys(process.env)) if (limpio[k] === undefined) delete process.env[k];
  Object.assign(process.env, limpio);
}

/** Los argumentos y el entorno con que se abre Electron: aislado aunque `env` traiga lo de la sesión. Como Node (el motor), sin pantalla que elegir. */
export function preparar(args, env = process.env) {
  // La app de una prueba nunca corre el `opencode` de verdad (cada consulta suya puede dejar un servidor vivo): uno falso, salvo que la prueba traiga el suyo.
  env = { ...env, HILOS_OPENCODE: env.HILOS_OPENCODE || OPENCODE_FALSO };
  if (!LINUX) return { args, env };
  const e = sinSesionReal(env, run);
  return { args: e.ELECTRON_RUN_AS_NODE ? args : argsSinPantalla(args), env: e };
}

/** `spawn` de Electron. */
export function lanzarElectron(args, opciones = {}) {
  const p = preparar(args, opciones.env);
  return spawn(ELECTRON, p.args, { windowsHide: true, ...opciones, env: p.env });
}

/** Cierra la app y espera a que salga (al cerrar todavía guarda): recién ahí se puede borrar su carpeta. Pasado `tope`, la corta. */
export async function cerrarElectron(app, tope = 10_000) {
  if (app.exitCode !== null || app.signalCode !== null) return;
  const salio = new Promise((ok) => app.once("exit", ok));
  app.kill();
  const reloj = setTimeout(() => app.kill("SIGKILL"), tope);
  await salio;
  clearTimeout(reloj);
}

/** `spawnSync` de Electron. */
export function lanzarElectronSync(args, opciones = {}) {
  const p = preparar(args, opciones.env);
  return spawnSync(ELECTRON, p.args, { windowsHide: true, ...opciones, env: p.env });
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hijo = lanzarElectron(process.argv.slice(2), { stdio: "inherit" });
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => hijo.kill(s));
  hijo.on("error", (e) => {
    console.error(e.message);
    process.exit(1);
  });
  hijo.on("exit", (codigo, senal) => process.exit(codigo ?? (senal ? 1 : 0)));
}
