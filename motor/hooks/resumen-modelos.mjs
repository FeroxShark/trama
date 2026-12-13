#!/usr/bin/env node
// resumen-modelos.mjs — hook SessionStart del LÍDER: deja en su contexto el resumen de modelos de `reparto --resumen` (id para `-m`,
// inteligencia por effort, costo, gratis/pago, cupo libre y para qué sirve cada uno), para que sepa qué hay; el modelo y el effort de
// cada worker los elige `reparto` (el líder delega con --tipo y sin -m, salvo con motivo). Port a Node (sin bash, jq ni `timeout`; anda
// igual en Windows) de `resumen-modelos.sh`. Se registra sólo en `SessionStart` de `startup` y `compact` (al retomar o limpiar no hace
// falta repetirlo: el `source` del evento lo dice y acá también se mira); a mitad de sesión el líder lo vuelve a pedir con `reparto --resumen`.
// Sólo en la sesión del home (el líder): un worker (PA_WORKER) o una sesión dentro de un proyecto no lo ven.
// Nunca falla ni demora el arranque (8 s de tope): cualquier error termina en silencio con código 0.
// Sólo caché: `reparto --resumen --corto` no llama a agy (el arranque no espera /quota). Si la caché de cupo de Google venció, el texto lo dice
// («cupo de hace N min»): ahí se lanza `reparto --resumen` desacoplado (refresca la caché) y el hook no espera. Sin caché: «cupo sin medir», nada que lanzar.
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const env = process.env;
const win = process.platform === "win32";
const AQUI = path.dirname(fileURLToPath(import.meta.url));

const real = (p) => {
  try {
    const r = realpathSync(p);
    return win ? r.toLowerCase() : r;
  } catch {
    return null;
  }
};

/** El ejecutable de `reparto`: en Windows, `bin\reparto.cmd` de la instalación (`<raíz>\app\hooks` -> `<raíz>\bin`) o el del PATH; si no, el del PATH. */
export function buscarReparto(e = env, plat = process.platform, aqui = AQUI) {
  const exts = plat === "win32" ? ["", ...(e.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean)] : [""];
  const candidatos = plat === "win32" ? [path.win32.join(aqui, "..", "..", "bin", "reparto.cmd")] : [];
  const sep = plat === "win32" ? ";" : ":";
  for (const d of (e.PATH || e.Path || "").split(sep).filter(Boolean)) for (const x of exts) candidatos.push(path.join(d, `reparto${x}`));
  return (
    candidatos.find((f) => {
      try {
        return statSync(f).isFile();
      } catch {
        return false;
      }
    }) ?? null
  );
}

function leerStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

const existeArchivo = (f) => {
  try {
    return statSync(f).isFile();
  } catch {
    return false;
  }
};

const leerTexto = (f) => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};

/**
 * El `reparto.cmd` de la instalación es un shim de Trama (payload-nativo.js `shimCmd`): su última línea llama a `node\node.exe` con
 * `app\dist-electron\cli\reparto.js` y `%*`. Devuelve esos dos programas (rutas de Windows), o null si el `.cmd` no tiene esa forma o
 * si alguno no existe: no se adivina el programa.
 */
export function destinoShimTrama(cmdFile, leer = leerTexto, existe = existeArchivo) {
  const t = leer(cmdFile);
  if (!t) return null;
  const m = [...t.matchAll(/^"%~dp0([^"%]+)"\s+"%~dp0([^"%]+)"\s+%\*/gim)].pop();
  if (!m) return null;
  const dir = path.win32.dirname(cmdFile);
  const node = path.win32.join(dir, m[1]);
  const js = path.win32.join(dir, m[2]);
  return existe(node) && existe(js) ? { node, js } : null;
}

/**
 * Con qué se lanza el refresco: `{ file, args }` sin el `--resumen`. Windows y un `.cmd`: node con el .js directo (sin cmd.exe, que
 * abría su propia consola); si el `.cmd` no es el shim de Trama, null. Lo demás: el propio `reparto`.
 */
export function programaRefresco(reparto, plat = process.platform, leer = leerTexto, existe = existeArchivo) {
  if (plat !== "win32" || !/\.(cmd|bat)$/i.test(reparto)) return { file: reparto, args: [] };
  const d = destinoShimTrama(reparto, leer, existe);
  return d ? { file: d.node, args: [d.js] } : null;
}

function main() {
  if (env.PA_WORKER) return;
  let d = {};
  try {
    const j = JSON.parse(leerStdin());
    if (j && typeof j === "object" && !Array.isArray(j)) d = j;
  } catch {}
  // Sólo en un arranque o tras compactar (con el matcher del settings ya no llega otro, pero un settings viejo sin matcher sí).
  if (typeof d.source === "string" && d.source !== "startup" && d.source !== "compact") return;
  const cwd = typeof d.cwd === "string" && d.cwd ? d.cwd : process.cwd();
  const casa = win ? env.USERPROFILE || env.HOME || homedir() : env.HOME || homedir();
  const a = real(cwd);
  if (a === null || a !== real(casa)) return;
  const reparto = buscarReparto();
  if (!reparto) return;
  // Un .cmd/.bat no se lanza directo (Node lo rechaza sin shell): va por el shell de la plataforma, con la ruta entre comillas.
  const cmd = /\.(cmd|bat)$/i.test(reparto);
  const r = cmd
    ? spawnSync(`"${reparto}" --resumen --corto`, { shell: true, encoding: "utf8", timeout: 8000, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
    : spawnSync(reparto, ["--resumen", "--corto"], { encoding: "utf8", timeout: 8000, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  if (r.error || r.status !== 0) return;
  const salida = (r.stdout ?? "").replace(/\s+$/, "");
  if (salida) process.stdout.write(`${salida}\n`);
  if (/\(cupo de hace \d+ min\)/.test(salida)) refrescar(reparto);
}

/**
 * Refresca la caché de cupo en segundo plano: proceso aparte, sin pipes, sin esperarlo (unref): no bloquea el arranque ni queda zombi.
 * `detached` en todas las plataformas: sin él, en Windows libuv mete el hijo en un job que lo mata al salir el hook (que sale enseguida).
 * En Windows el hijo es node con reparto.js directo (sin cmd, que abría su propia consola con la ruta de reparto.cmd como título):
 * desprendido y sin consola, y lo que nazca de él lleva windowsHide.
 */
function refrescar(reparto) {
  try {
    const p = programaRefresco(reparto);
    if (!p) return; // sin el shim de Trama no se adivina el programa: el próximo arranque lo intenta
    const hijo = spawn(p.file, [...p.args, "--resumen"], { detached: true, stdio: "ignore", windowsHide: true });
    hijo.on("error", () => {});
    hijo.unref();
  } catch {
    /* sin refresco: el próximo arranque lo intenta */
  }
}

if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  try {
    main();
  } catch {
    /* nunca falla */
  }
  process.exitCode = 0;
}
