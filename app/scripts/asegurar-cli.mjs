// Pone al día app/dist-electron antes de correr un CLI compilado (pa, reparto, tablero, cuentas: motor/bin y los .cmd de Windows).
// Si algún .ts de app/electron (o app/tsconfig.electron.json) es más nuevo que el .js que se va a correr, recompila con tsc.
//
//   node app/scripts/asegurar-cli.mjs <app/dist-electron/cli/x.js>   recompila sólo si hace falta
//   node app/scripts/asegurar-cli.mjs --recompilar                    recompila siempre (lo usa `pa --integrar` en el repo de Trama)
//   node app/scripts/asegurar-cli.mjs --todo                          recompila si algún .js falta o quedó viejo, y sale con 1 si no pudo
//                                                                     dejarlo al día (lo usa scripts/test.mjs antes de la suite)
//
// Compila en una carpeta aparte (dist-electron/.nuevo-<pid>) y después renombra cada archivo sobre el suyo: un proceso que arranca
// en ese momento lee el .js de antes o el nuevo, nunca uno vacío o cortado.
//
// Sale con 0 y en silencio cuando anda. Si tsc no compila, avisa por stderr y el .js que hay sigue valiendo: el tsconfig va con
// noEmitOnError, así un error de tipos no pisa el build bueno. Dos procesos que llegan juntos se turnan con un candado (un directorio
// dist-electron/.compilar.lock): el segundo espera y, al tenerlo, mira otra vez si todavía hace falta. En un Trama instalado (payload
// de Windows) no hay app/electron: no hay con qué comparar y no hace nada.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, utimesSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FUENTES = path.join(APP, "electron");
const TSCONFIG = path.join(APP, "tsconfig.electron.json");
const DIST = path.join(APP, "dist-electron");
const TSC = path.join(APP, "node_modules", "typescript", "bin", "tsc");
const CANDADO = path.join(DIST, ".compilar.lock");
const NUEVO = ".nuevo-"; // + el pid: la carpeta donde compila tsc
const CANDADO_VIEJO_MS = 5 * 60_000; // un candado más viejo lo dejó un proceso muerto
const ESPERA_MS = 3 * 60_000;
const TOPE_TSC_MS = 5 * 60_000;
const ENV = { ...process.env, ELECTRON_RUN_AS_NODE: "1" }; // desde la app, process.execPath es Electron

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
const avisar = (texto) => process.stderr.write(`${texto}\n`);

/** Los .ts/.cts de app/electron y el tsconfig: lo que lee el build. */
function fuentes() {
  if (!existsSync(FUENTES)) return [];
  const out = existsSync(TSCONFIG) ? [TSCONFIG] : [];
  const rec = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = path.join(dir, e.name);
      if (e.isDirectory()) rec(ruta);
      else if (/\.c?ts$/.test(e.name)) out.push(ruta);
    }
  };
  rec(FUENTES);
  return out;
}

/** ¿Hace falta recompilar para que `entrada` (un .js de dist-electron) esté al día? */
function desactualizado(entrada) {
  if (!existsSync(FUENTES)) return false;
  if (!existsSync(entrada)) return true;
  const t = statSync(entrada).mtimeMs;
  return fuentes().some((f) => statSync(f).mtimeMs > t);
}

/** ¿Falta algún .js de los que salen de app/electron, o hay uno más viejo que la última fuente tocada? */
function algoViejo() {
  const fs = fuentes();
  const ultima = Math.max(...fs.map((f) => statSync(f).mtimeMs));
  return fs.some((f) => {
    if (f === TSCONFIG || /\.d\.c?ts$/.test(f)) return false;
    const js = statSync(path.join(DIST, path.relative(FUENTES, f).replace(/ts$/, "js")), { throwIfNoEntry: false });
    return !js || js.mtimeMs < ultima;
  });
}

/** Renombra `de` sobre `a`. En Windows un archivo que otro está leyendo no se deja pisar: se reintenta un rato. */
async function poner(de, a) {
  for (let i = 0; ; i++) {
    try {
      return renameSync(de, a);
    } catch (e) {
      if (i >= 40 || !["EPERM", "EACCES", "EBUSY"].includes(e.code)) throw e;
      await dormir(50);
    }
  }
}

/** Pasa a `a` todo lo que hay en `de`, archivo por archivo, con la fecha `desde`: una fuente guardada mientras tsc corría queda más nueva. */
async function mudar(de, a, desde) {
  mkdirSync(a, { recursive: true });
  for (const e of readdirSync(de, { withFileTypes: true })) {
    const [origen, destino] = [path.join(de, e.name), path.join(a, e.name)];
    if (e.isDirectory()) await mudar(origen, destino, desde);
    else {
      utimesSync(origen, desde, desde);
      await poner(origen, destino);
    }
  }
}

/** Compila aparte y pone lo nuevo en su lugar (con el candado tomado). Devuelve null si anda, si no lo que falló. */
async function compilar() {
  // Con el candado en la mano, una carpeta a medias es de un proceso que murió.
  for (const n of readdirSync(DIST)) if (n.startsWith(NUEVO)) rmSync(path.join(DIST, n), { recursive: true, force: true });
  const nuevo = path.join(DIST, NUEVO + process.pid);
  try {
    const desde = new Date();
    const err = await tsc(nuevo);
    if (!err) await mudar(nuevo, DIST, desde);
    return err;
  } catch (e) {
    return e.message;
  } finally {
    rmSync(nuevo, { recursive: true, force: true });
  }
}

/** tsc -p tsconfig.electron.json con la salida en `salidaDir`. Devuelve null si anda, si no lo que dijo tsc. */
function tsc(salidaDir) {
  return new Promise((resolver) => {
    let salida = "";
    const h = spawn(process.execPath, [TSC, "-p", TSCONFIG, "--noEmitOnError", "--outDir", salidaDir], { cwd: APP, env: ENV, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], timeout: TOPE_TSC_MS });
    h.stdout.on("data", (d) => (salida += d));
    h.stderr.on("data", (d) => (salida += d));
    h.on("error", (e) => resolver(e.message));
    h.on("close", (code) => resolver(code === 0 ? null : salida || `tsc salió con ${code}`));
  });
}

/** Corre `fn` con el candado de dist-electron. Devuelve false si no lo consiguió en ESPERA_MS. */
async function conCandado(fn) {
  mkdirSync(DIST, { recursive: true });
  const t0 = Date.now();
  for (;;) {
    try {
      mkdirSync(CANDADO);
      break;
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
      try {
        if (Date.now() - statSync(CANDADO).mtimeMs > CANDADO_VIEJO_MS) rmSync(CANDADO, { recursive: true, force: true });
        else if (Date.now() - t0 > ESPERA_MS) return false;
        else await dormir(200);
      } catch {
        /* el dueño lo soltó justo ahora: se reintenta */
      }
    }
  }
  try {
    await fn();
    return true;
  } finally {
    rmSync(CANDADO, { recursive: true, force: true });
  }
}

/** Recompila si hace falta (o siempre, con `forzar`), de a uno a la vez. */
async function asegurar(entrada, forzar) {
  if (!existsSync(TSCONFIG) || (!forzar && !desactualizado(entrada))) return;
  const libre = await conCandado(async () => {
    if (!forzar && !desactualizado(entrada)) return; // otro proceso ya compiló mientras esperábamos
    const err = await compilar();
    if (err) avisar(`trama: no pude recompilar app/dist-electron (tsc -p tsconfig.electron.json); sigo con el .js que hay.\n${err.split("\n").slice(0, 15).join("\n")}`);
  });
  if (!libre) avisar("trama: otro proceso sigue compilando app/dist-electron; sigo con el .js que hay.");
}

/** Todo dist-electron al día, o false (y por stderr, por qué no). */
async function asegurarTodo() {
  if (!existsSync(TSCONFIG) || !algoViejo()) return true;
  let err = null;
  const libre = await conCandado(async () => {
    if (algoViejo()) err = await compilar();
  });
  if (!libre) err = "otro proceso sigue compilando app/dist-electron.";
  if (err) avisar(err);
  return !err;
}

const args = process.argv.slice(2);
if (args[0] === "--todo") {
  const ok = await asegurarTodo().catch((e) => {
    avisar(e.message);
    return false;
  });
  process.exit(ok ? 0 : 1);
}
try {
  if (args[0] === "--recompilar") {
    await asegurar(null, true);
  } else if (args[0]) {
    const entrada = path.resolve(args[0]);
    const rel = path.relative(DIST, entrada);
    // sólo lo que vive en app/dist-electron: un TRAMA_PA_JS apuntando a otro .js no se toca
    if (rel && rel.split(path.sep)[0] !== ".." && !path.isAbsolute(rel)) await asegurar(entrada, false);
  }
} catch (e) {
  avisar(`trama: no pude revisar app/dist-electron (${e.message}); sigo con el .js que hay.`);
}
process.exit(0);
