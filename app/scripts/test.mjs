// Corre `node --test` sobre tests/*.test.ts sin depender del shell (cmd.exe no expande globs
// ni entiende comillas simples). Pasa por el entorno y los argumentos extra tal cual.
//
// Cada archivo corre en su propio `node --test`, con un tope: un archivo que se cuelga (un servidor que no existe, un hijo que
// no muere) se corta y cuenta como falla en vez de dejar el job de CI esperando horas. El tope mira si siguen terminando casos, no
// el reloj a secas: con la máquina cargada, un archivo largo que avanza no se corta (tablero #3088).
// TRAMA_TEST_ARCHIVO_S: cuánto puede pasar sin que termine un caso (default 300 s). TRAMA_TEST_TECHO_S: lo máximo que dura un
// archivo aunque avance (default 12 veces lo anterior: 1 h). TRAMA_TEST_PARALELO, cuántos a la vez;
// TRAMA_TEST_DIR, otra carpeta de archivos (lo usa tests/runner-tope.test.ts). Antes de correr pone al día dist-electron (TRAMA_TEST_SIN_BUILD=1 lo salta).
//
// Ningún proceso de un archivo queda vivo al terminar, ni cortado ni sano: se mata su grupo (POSIX) o su árbol
// (taskkill /T /F). Lo que se desprendió con setsid no está en el grupo: en Linux se lo encuentra por una marca en el
// entorno (TRAMA_TEST_MARCA=<pid del runner>:<n>) que heredan los hijos. Si el runner muere sin avisar (SIGKILL, como
// cuando el tool corta el comando), un vigía desprendido barre lo que quedó con su marca.
//
// Memoria: cada archivo son dos procesos de node (más los que lance) y van muchos a la vez. Los hijos heredan una generación
// joven de V8 chica, dos arenas de malloc (glibc) y una caché de compilación compartida por la corrida (así no vuelve cada uno a
// quitar los tipos de los mismos .ts). Cuántos a la vez: por hilos, por memoria libre y con un techo (MAX_PARALELO). Los archivos
// largos (LARGOS) arrancan primero: con menos a la vez no queda uno de tres minutos corriendo solo al final.
//
// Las pruebas no limpian sus temporales y /tmp puede ser memoria: cada archivo corre con su propia carpeta temporal (TMPDIR,
// TEMP y TMP), adentro de la de la corrida, y se borra cuando terminó y sus procesos ya bajaron, pase lo que pase con él. La de
// la corrida se borra al salir, o la borra el vigía. Los nombres son cortos a propósito: hay sockets adentro (107 caracteres).
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath, pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { sinSesionReal, taparPortales } from "../electron/sesion-prueba.ts";
import { paraleloPorMemoria, turnoOSalir } from "../electron/turno.ts";
import { sobrasEn } from "./temporales.mjs";

const MARCA = "TRAMA_TEST_MARCA";
const POSIX = process.platform !== "win32";
const LINUX = process.platform === "linux";
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));

// `node scripts/test.mjs --vigilar <pid> <prefijo> <carpeta>`: el vigía de un runner (ver `vigilar`); no corre la suite.
if (process.argv[2] === "--vigilar") {
  await vigilar(Number(process.argv[3]), process.argv[4], process.argv[5]);
  process.exit(0);
}

const raiz = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// `npm run test:paridad` = `node scripts/test.mjs --paridad`: los archivos de tests/paridad, con la misma casa y el mismo aislamiento.
const paridad = process.argv.includes("--paridad");
// `--parte=i/n` (1 <= i <= n): reparte los archivos ya ordenados como `trabajos` (primero LARGOS), de a uno por turno (posición % n).
const argParte = process.argv.slice(2).find((a) => a === "--parte" || a.startsWith("--parte="));
let parteSuite;
if (argParte !== undefined) {
  const valor = argParte.startsWith("--parte=") ? argParte.slice("--parte=".length) : "";
  const m = /^(\d+)\/(\d+)$/.exec(valor);
  const i = m ? Number(m[1]) : 0;
  const n = m ? Number(m[2]) : 0;
  if (paridad) {
    process.stderr.write("test.mjs: --parte no se puede usar con --paridad\n");
    process.exit(2);
  }
  if (!m || n < 1 || i < 1 || i > n) {
    process.stderr.write(`test.mjs: --parte inválido (${valor || "vacío"}); usá --parte=i/n con 1 <= i <= n\n`);
    process.exit(2);
  }
  parteSuite = { i, n };
}
const dir = path.resolve(raiz, process.env.TRAMA_TEST_DIR || (paridad ? "tests/paridad" : "tests"));
// TRAMA_TEST_SOLO=<archivo.test.ts,...> corre sólo esos archivos (lo usa `npm run check:changed`). Una ruta o un nombre suelto en
// argv (`node scripts/test.mjs tests/rutas.test.ts`) vale lo mismo: se suma a TRAMA_TEST_SOLO. Un argumento que parece archivo
// (termina en .ts o lleva una barra) y no existe en la carpeta de pruebas corta con código 2 y su nombre: nunca corre todo por error.
const esRutaDeTest = (a) => !a.startsWith("-") && (/\.[cm]?tsx?$/.test(a) || /[\\/]/.test(a));
const pedidos = [...(process.env.TRAMA_TEST_SOLO?.split(",") ?? []), ...process.argv.slice(2).filter(esRutaDeTest)].map((s) => s.trim()).filter(Boolean);
const enCarpeta = readdirSync(dir).filter((f) => f.endsWith(".test.ts"));
const faltan = [];
const solo = pedidos.length ? new Set() : undefined;
for (const p of pedidos) {
  const nombre = path.basename(p);
  const abs = path.isAbsolute(p) ? p : [path.resolve(p), path.resolve(raiz, p)].find((c) => existsSync(c)) ?? path.resolve(raiz, p);
  // Mismo nombre y misma carpeta (o un nombre pelado, que se busca en la carpeta de pruebas).
  const deLaCarpeta = path.dirname(abs) === dir || (!/[\\/]/.test(p) && !existsSync(abs));
  if (enCarpeta.includes(nombre) && deLaCarpeta) solo.add(nombre);
  else faltan.push(p);
}
if (faltan.length) {
  process.stderr.write(`test.mjs: no hay ${faltan.length > 1 ? "estos archivos" : "ese archivo"} en ${path.relative(raiz, dir) || "."}: ${faltan.join(", ")}${paridad ? "" : " (los de tests/paridad se piden con --paridad)"}\n`);
  process.exit(2);
}
// Los de más de ~40 s, de mayor a menor. Es sólo el orden: uno que falte o ya no exista no cambia qué corre.
const LARGOS = ["paridad", "destructive-guard", "pa-fases", "pa-orquestacion", "reglas-worker", "encierro-lector", "reparto-agresivo", "hooks-mjs", "lectura-permitida", "reparto-aa", "grok-motor", "cli-pa-punta", "hooks-frenan", "pa-autocompact", "reparto-entra"];
const puesto = (f) => {
  const i = LARGOS.indexOf(path.basename(f, ".test.ts"));
  return i < 0 ? LARGOS.length : i;
};
const ordenados = enCarpeta
  .filter((f) => !solo || solo.has(f))
  .sort()
  .map((f) => path.relative(raiz, path.join(dir, f)))
  .toSorted((a, b) => puesto(a) - puesto(b));
const archivos = parteSuite ? ordenados.filter((_, idx) => idx % parteSuite.n === parteSuite.i - 1) : ordenados;

// Una batería entera (o una parte suya con --parte) pide turno en la máquina (electron/turno.ts); unos pocos archivos sueltos no esperan a nadie, ni ellos ni lo que lancen.
const PESADA = !process.env.TRAMA_TEST_DIR && (paridad ? !solo : Boolean(parteSuite) || archivos.length > 8);
if (PESADA) await turnoOSalir(`${paridad ? "test:paridad" : parteSuite ? `npm test (parte ${parteSuite.i}/${parteSuite.n})` : "npm test"} (${archivos.length} archivos) en ${path.basename(path.dirname(raiz))}`);

// pa, reparto, tablero y cuentas corren por defecto el port de TS compilado (dist-electron/cli/*.js): un dist-electron viejo hace
// fallar las pruebas con lo que el código ya tiene. Se recompila antes (≈3 s), sólo si algo quedó viejo y con el candado de
// asegurar-cli.mjs: dos corridas a la vez en la misma carpeta no se pisan. No va con TRAMA_TEST_SIN_BUILD=1 ni una TRAMA_TEST_DIR ajena.
if (!process.env.TRAMA_TEST_SIN_BUILD && !process.env.TRAMA_TEST_DIR) {
  const tsc = spawnSync(process.execPath, [path.join(raiz, "scripts", "asegurar-cli.mjs"), "--todo"], { cwd: raiz, encoding: "utf8", windowsHide: true });
  if (tsc.status !== 0) {
    process.stdout.write(`${tsc.stdout ?? ""}${tsc.stderr ?? ""}\nNo compila dist-electron (tsc -p tsconfig.electron.json): no se corre la suite.\n`);
    process.exit(1);
  }
}

const env = { ...process.env };
for (const k of Object.keys(env)) {
  // NODE_TEST_CONTEXT: lo pone `node --test` en sus hijos; con él el `node --test` de cada archivo no corre nada.
  // TRAMA_LIDER_AGY: lo pone agy-puente.ts en líderes Gemini y fuerza `--async` en `pa`; si se filtra, rompe los tests de `pa`.
  // ANTIGRAVITY_: un worker de agy hereda ANTIGRAVITY_CSRF_TOKEN; `entornoWorker` la filtraría avisando por stderr.
  if (k.startsWith("PA_") || k.startsWith("ANTIGRAVITY_") || k === "TRAMA_LOCAL" || k === "TRAMA_LIDER_AGY" || k === "TRAMA_WORKERS_REMOTOS" || k === MARCA || k === "NODE_TEST_CONTEXT") delete env[k];
}
if (!PESADA) env.TRAMA_TURNO ||= "suelta";
env.TRAMA_TEST_CEDER = paridad ? "1" : "0"; // los casos sincrónicos de la paridad informan a medida que terminan (aislar-pruebas.mjs)
env.PA_SIN_SLICE = "1"; // los workers falsos de las pruebas no van a trama-workers.slice de la sesión real (prioridad.ts)
env.HILOS_NOMBRES_MODELO = "0"; // ninguna prueba le pide a un modelo el nombre de un chat (nombre-modelo.ts)
env.TRAMA_GO_SIN_RED = "1"; // las pruebas no leen opencode.ai/go (los topes de Go salen del caché de cada prueba o del respaldo)

// Una casa vacía para toda la corrida: HOME, los XDG_*, el perfil de Windows y el socket del motor (XDG_RUNTIME_DIR) van a una
// carpeta temporal. Así una prueba que no aísla su estado no escribe en lo de la persona (lideres.json, los transcripts de
// ~/.claude, el motor real). HILOS_STATE y HILOS_LOCAL del shell se quitan por lo mismo: apuntarían al estado real.
const casa = mkdtempSync(path.join(os.tmpdir(), "tt-"));
const en = (...p) => path.join(casa, ...p);
mkdirSync(en("home"));
mkdirSync(en("run"), { mode: 0o700 });
Object.assign(env, {
  HOME: en("home"),
  USERPROFILE: en("home"),
  LOCALAPPDATA: en("home", "AppData", "Local"),
  APPDATA: en("home", "AppData", "Roaming"),
  XDG_CONFIG_HOME: en("home", ".config"),
  XDG_DATA_HOME: en("home", ".local", "share"),
  XDG_CACHE_HOME: en("home", ".cache"),
  XDG_STATE_HOME: en("home", ".local", "state"),
  XDG_RUNTIME_DIR: en("run"),
});
delete env.HILOS_STATE;
delete env.HILOS_LOCAL;
delete env.HILOS_CLAUDE;
delete env.HILOS_AISLAR_PERMITE;
// Menos memoria por proceso (ver arriba). Lo que ya venga del shell manda.
env.NODE_COMPILE_CACHE ||= en("cc");
if (LINUX) env.MALLOC_ARENA_MAX ||= "2";
if (process.allowedNodeEnvironmentFlags.has("--max-semi-space-size") && !env.NODE_OPTIONS?.includes("semi-space")) {
  env.NODE_OPTIONS = [env.NODE_OPTIONS, "--max-semi-space-size=2"].filter(Boolean).join(" ");
}
// Tampoco la pantalla, el D-Bus ni el audio de la sesión, y ningún bus propio de una prueba abre el portal del escritorio (tablero #3069).
if (LINUX) {
  taparPortales(en("run"), en("home", ".local", "share"));
  const limpio = sinSesionReal(env, en("run"));
  for (const k of Object.keys(env)) if (limpio[k] === undefined) delete env[k];
  Object.assign(env, limpio);
}
// Cada archivo arranca con electron/aislar.ts armado (scripts/aislar-pruebas.mjs): un acceso al home de la persona queda anotado
// y el archivo falla. Lo permitido es el checkout entero (el repo, no sólo app/).
const precarga = pathToFileURL(path.join(raiz, "scripts", "aislar-pruebas.mjs")).href;
// Herramientas del usuario que algunas pruebas usan (`tablero`, `dsh`): no son datos de la persona. Se buscan como en el shell
// (PATH y ~/.local/bin), van por su variable y se declaran permitidas, porque el PATH de la prueba ya no tiene sus carpetas
// del home. Si no están, las pruebas que las piden se saltean.
const hallar = (nombre) =>
  [...(process.env.PATH ?? "").split(path.delimiter), path.join(os.homedir(), ".local", "bin")]
    .flatMap((d) => (process.platform === "win32" ? [path.join(d, `${nombre}.exe`), path.join(d, nombre)] : [path.join(d, nombre)]))
    .find((f) => existsSync(f));
const conReal = (ruta) => {
  const lista = [ruta];
  try {
    const real = realpathSync(ruta);
    if (real !== ruta) lista.push(real);
  } catch {}
  return lista;
};
const usuario = [];
for (const [variable, nombre] of [
  ["HILOS_TABLERO", "tablero"],
  ["TRAMA_DSH_BIN", "dsh"],
]) {
  const ruta = process.env[variable] || hallar(nombre);
  if (!ruta) continue;
  env[variable] = ruta;
  usuario.push(...conReal(ruta));
}
// HILOS_AISLAR_PERMITE del shell nunca se hereda: sólo el checkout y las herramientas declaradas acá.
// La casa también: en Windows %TEMP% cuelga del perfil y, con el temporal propio de cada archivo, ya no queda dentro de su os.tmpdir().
env.HILOS_AISLAR_PERMITE = [path.dirname(raiz), ...usuario, casa, realpathSync.native(casa)].filter(Boolean).join(path.delimiter);

// Con `opencode` instalado, las pruebas ven primero uno falso (scripts/falsos): el de verdad deja servidores vivos. Sin instalarlo, como siempre.
if (hallar("opencode")) env.PATH = [path.join(raiz, "scripts", "falsos"), env.PATH].join(path.delimiter);

// Pruebas de cadena real con el `claude` del equipo: sólo a ellas se les pasa HILOS_CLAUDE y su permiso en el aislamiento,
// para que no se filtre a las pruebas de `pa` (que ponen un `claude` falso en su PATH).
const PRUEBAS_CLAUDE_REAL = new Set(["privado-sesion.test.ts", "privado-delegar.test.ts", "encierro-lector.test.ts"]);
const rutaClaude = (process.env.HILOS_CLAUDE && existsSync(process.env.HILOS_CLAUDE) ? process.env.HILOS_CLAUDE : null) || hallar("claude");
const permisosClaude = rutaClaude ? conReal(rutaClaude) : [];

const TOPE_MS = Math.max(1, Number(env.TRAMA_TEST_ARCHIVO_S) || 300) * 1000;
const TECHO_MS = Math.max(TOPE_MS, Number(env.TRAMA_TEST_TECHO_S) * 1000 || TOPE_MS * 12);
/** Una línea de `node --test` que dice que un caso terminó: spec («✔ nombre (3ms)», «✖», «﹣») o TAP («ok 3 - nombre»). */
const CASO = /^\s*(?:[✔✖﹣]|(?:not )?ok \d+ -) ?(.+)$/u;
// Por hilos, por la memoria disponible y con techo: pasado ese número la suite casi no termina antes y cada archivo más suma
// otros ~150 MB al pico. En paridad cada parte corre A y B a la vez: 4 partes son hasta 8 procesos hijos, igual que `npm test`.
const MB_POR_ARCHIVO = paridad ? 600 : 400;
const MAX_PARALELO = paridad ? 4 : 8;
const PARALELO = Math.max(1, Number(env.TRAMA_TEST_PARALELO) || paraleloPorMemoria(Math.max(1, Math.min(MAX_PARALELO, (os.availableParallelism?.() ?? os.cpus().length) - 1)), MB_POR_ARCHIVO));
// `paridad.test.ts` concentra >1200 casos en un solo archivo: repartirlo en 16 partes (con la 0 primero, que trae el caso de 30 s)
// evita que quede un único proceso corriendo minutos solo, y deja que los 4 obreros terminen parejos sin sobrecargar la máquina.
const PARTES_PARIDAD = 16;
const extra = process.argv.slice(2).filter((a) => a !== "--paridad" && a !== "--parte" && !a.startsWith("--parte=") && !esRutaDeTest(a));

/** Linux: los pids cuyo entorno cumple `coincide` (los hijos heredan la marca; un zombie no tiene entorno). */
function marcados(coincide) {
  if (!LINUX) return [];
  const r = [];
  for (const n of readdirSync("/proc")) {
    if (!/^\d+$/.test(n) || Number(n) === process.pid) continue;
    try {
      if (readFileSync(`/proc/${n}/environ`, "latin1").split("\0").some(coincide)) r.push(Number(n));
    } catch {
      /* murió mientras tanto, o es de otro usuario */
    }
  }
  return r;
}
const marcadosDe = (clave) => marcados((e) => e === `${MARCA}=${clave}`);

function matarPid(pid) {
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    /* ya murió */
  }
}

/** Mata el archivo entero: su grupo (POSIX) o su árbol (Windows), y lo que se desprendió con su marca. */
function matar(pid, clave) {
  if (pid) {
    try {
      if (POSIX) process.kill(-pid, "SIGKILL");
      else spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      matarPid(pid);
    }
  }
  marcadosDe(clave).forEach(matarPid);
}

/** ¿Queda algo en el grupo del archivo? Alcanza también a lo que arrancó con un entorno limpio, sin la marca. */
function grupoVivo(pid) {
  if (!POSIX || !pid) return false;
  try {
    process.kill(-pid, 0);
  } catch {
    return false;
  }
  return true;
}

/** Tras `matar`: espera (con tope) a que no quede nadie que pueda escribir en el temporal. */
async function bajados(pid, clave) {
  for (let t = 0; t < 5000; t += 20) {
    const vivos = marcadosDe(clave);
    if (!vivos.length && !grupoVivo(pid)) return;
    vivos.forEach(matarPid);
    await dormir(20);
  }
}

/**
 * Borra una carpeta que creó el runner. No sigue enlaces, y si en su lugar ya no hay una carpeta no toca nada. Borrar nunca cambia
 * el resultado de la corrida: hay pruebas que dejan carpetas sin permisos (podman rootless en .local/share/containers hacía tirar
 * EACCES y el CI salía rojo en verde). Se devuelven los permisos y se reintenta; si igual queda algo, sólo se avisa.
 */
function borrar(carpeta) {
  const tirar = () => rmSync(carpeta, { recursive: true, force: true, maxRetries: 3 });
  try {
    if (!lstatSync(carpeta).isDirectory()) return;
    tirar();
    return;
  } catch (e) {
    if (e.code === "ENOENT") return;
  }
  if (POSIX) spawnSync("chmod", ["-R", "u+rwX", carpeta], { stdio: "ignore" });
  try {
    tirar();
  } catch (e) {
    console.error(`aviso: no se pudo borrar ${carpeta}: ${e.code ?? e}`);
  }
}

/** Los procesos del archivo que siguen vivos tras `graciaMs` (un hijo que ya se iba sale solo). */
async function esperarVacio(clave, graciaMs) {
  let vivos = marcadosDe(clave);
  for (let t = 0; vivos.length && t < graciaMs; t += 100) {
    await dormir(100);
    vivos = marcadosDe(clave);
  }
  return vivos;
}

function vivoPid(pid) {
  try {
    process.kill(pid, 0);
  } catch (e) {
    return e.code === "EPERM";
  }
  return true;
}

/**
 * El vigía: espera a que el runner `pid` se vaya, barre lo que quedó con su marca (`prefijo`) y borra su casa (`carpeta`), con los
 * temporales de los archivos. Un SIGKILL no deja correr nada del runner.
 */
async function vigilar(pid, prefijo, carpeta) {
  while (vivoPid(pid)) await dormir(500);
  // Hasta que no quede ninguno: nadie escribe mientras se borra.
  for (let t = 0; t < 5000; t += 100) {
    const vivos = marcados((e) => e.startsWith(prefijo));
    if (!vivos.length) break;
    vivos.forEach(matarPid);
    await dormir(100);
  }
  if (!carpeta) return;
  await dormir(200); // lo del grupo que arrancó sin la marca ya recibió la señal
  borrar(carpeta);
}

const activos = new Map(); // clave → pid del hijo, de los archivos en curso
// El vigía (Linux) va desprendido y sin stdio: no lo corta el grupo ni el tool que corta al runner.
const vigia = LINUX
  ? spawn(process.execPath, [fileURLToPath(import.meta.url), "--vigilar", String(process.pid), `${MARCA}=${process.pid}:`, casa], {
      detached: true,
      stdio: "ignore",
      env,
    })
  : undefined;
vigia?.unref();
process.on("exit", () => {
  for (const [clave, pid] of activos) matar(pid, clave);
  borrar(casa); // antes de soltar al vigía: si algo corta acá, la borra él
  if (vigia?.pid) {
    try {
      process.kill(-vigia.pid, "SIGKILL");
    } catch {
      /* ya se fue */
    }
  }
});

let seq = 0;
/** Corre un archivo (o una parte de paridad.test.ts); devuelve { etiqueta, codigo, colgado, sobraron, salida }; `colgado`: por qué se cortó, o "". `sobraron`: procesos suyos que seguían vivos al salir (se mataron). */
function correr({ archivo, parte, etiqueta }) {
  return new Promise((resolve) => {
    const clave = `${process.pid}:${++seq}`;
    // Sin --test-timeout: el corte es sólo el de abajo (`sinCasos` y `techo`), con el archivo vivo y el árbol entero. En Node 22 esa opción
    // cuenta para el archivo completo aunque avance, y lo que corta node sale 1 en vez de 124 y deja huérfanos a sus nietos.
    const envArchivo = { ...env, TABLERO_PANEL: "0", TABLERO_PANEL_URL: "http://127.0.0.1:9", [MARCA]: clave }; // los tests nunca hablan con el panel real del Dell (sólo el de tablero-decisiones, con su servidor falso)
    if (parte) envArchivo.TRAMA_PARIDAD_PARTE = parte;
    if (rutaClaude && PRUEBAS_CLAUDE_REAL.has(path.basename(archivo))) {
      envArchivo.HILOS_CLAUDE = rutaClaude;
      envArchivo.HILOS_AISLAR_PERMITE = [envArchivo.HILOS_AISLAR_PERMITE, ...permisosClaude].filter(Boolean).join(path.delimiter);
    }
    const temporal = path.join(casa, `t${seq}`);
    mkdirSync(temporal);
    Object.assign(envArchivo, { TMPDIR: temporal, TEMP: temporal, TMP: temporal });
    const hijo = spawn(process.execPath, ["--import", precarga, "--test", "--test-force-exit", ...extra, archivo], {
      cwd: raiz,
      env: envArchivo,
      stdio: ["ignore", "pipe", "pipe"],
      detached: POSIX, // su propio grupo: se corta de un golpe con sus hijos
    });
    activos.set(clave, hijo.pid);
    const trozos = [];
    let ultimo = "";
    let resto = "";
    const lector = new StringDecoder("utf8");
    hijo.stdout.on("data", (d) => {
      trozos.push(d);
      const lineas = (resto + lector.write(d)).split("\n");
      resto = lineas.pop();
      const casos = lineas.map((l) => CASO.exec(stripVTControlCharacters(l))?.[1]).filter(Boolean);
      if (!casos.length || listo) return;
      ultimo = casos.at(-1);
      // Terminó un caso: el archivo avanza y el tope vuelve a empezar.
      clearTimeout(reloj);
      reloj = setTimeout(sinCasos, TOPE_MS);
    });
    hijo.stderr.on("data", (d) => trozos.push(d));
    let codigo = 1;
    let colgado = "";
    let sobraron = 0;
    let listo = false;
    const fin = async () => {
      if (listo) return;
      listo = true;
      clearTimeout(reloj);
      clearTimeout(techo);
      hijo.stdout.destroy();
      hijo.stderr.destroy();
      await bajados(hijo.pid, clave);
      activos.delete(clave);
      // Una carpeta nuestra que sigue ahí es de este archivo (el temporal es sólo suyo): suelto la dejaría en /tmp (tablero #3190).
      // En Windows sólo se avisa: un hijo que todavía la tiene abierta no deja borrarla.
      const quedo = colgado ? [] : sobrasEn(temporal);
      if (quedo.length) {
        trozos.push(Buffer.from(`\n##[${POSIX ? "error" : "warning"}]${etiqueta}: dejó sin borrar ${quedo.length} carpeta(s) temporal(es): ${quedo.slice(0, 5).join(", ")} (scripts/temporales.mjs)\n`));
        if (POSIX) codigo ||= 1;
      }
      borrar(temporal);
      resolve({ etiqueta, codigo, colgado, sobraron, salida: Buffer.concat(trozos).toString("utf8") });
    };
    const cortar = (motivo) => {
      if (listo) return;
      colgado = `${motivo}${ultimo ? ` (lo último que informó: ${ultimo})` : ""}`;
      matar(hijo.pid, clave);
      fin(); // sin esperar 'close': un hijo que se desprendió puede retener el pipe
    };
    const sinCasos = () => cortar(`sin terminar un caso en ${TOPE_MS / 1000} s; se cortó`);
    let reloj = setTimeout(sinCasos, TOPE_MS);
    const techo = setTimeout(() => cortar(`sigue tras ${TECHO_MS / 1000} s, el techo por archivo; se cortó`), TECHO_MS);
    // 'exit' antes que 'close': lo que sigue vivo tras un momento se cuenta como sobrante y se mata; así llega 'close'.
    const salio = new Promise((listoSalio) => {
      hijo.once("exit", async (c) => {
        codigo = c ?? 1;
        sobraron = (await esperarVacio(clave, 1000)).length;
        matar(hijo.pid, clave);
        listoSalio();
      });
      hijo.once("error", (e) => {
        trozos.push(Buffer.from(String(e.message)));
        codigo = 1;
        listoSalio();
        fin();
      });
    });
    hijo.once("close", async () => {
      await salio;
      fin();
    });
  });
}

const repartirParidad = paridad && !process.env.TRAMA_TEST_DIR && !env.TRAMA_PARIDAD_PARTE && !env.TRAMA_PARIDAD_SOLO && !env.TRAMA_PARIDAD_HERRAMIENTA && PARALELO > 1;
const trabajos = archivos.flatMap((archivo) =>
  repartirParidad && path.basename(archivo) === "paridad.test.ts"
    ? Array.from({ length: PARTES_PARIDAD }, (_, i) => ({ archivo, parte: `${i}/${PARTES_PARIDAD}`, etiqueta: `${archivo} (${i + 1}/${PARTES_PARIDAD})` }))
    : [{ archivo, parte: undefined, etiqueta: archivo }],
);
const cola = [...trabajos];
const fallas = [];
const totales = { tests: 0, pass: 0, fail: 0, cancelled: 0, skipped: 0 };
/** Suma los «# pass 3» (TAP) o «ℹ pass 3» (spec) que imprime cada node --test, para dar un total como antes. */
function sumar(salida) {
  for (const k of Object.keys(totales)) {
    const m = new RegExp(`^(?:#|ℹ) ${k} (\\d+)\\s*$`, "m").exec(salida);
    if (m) totales[k] += Number(m[1]);
  }
}
let hechos = 0;
async function obrero() {
  while (cola.length) {
    const r = await correr(cola.shift());
    hechos++;
    sumar(r.salida);
    const mal = r.colgado || r.codigo !== 0;
    process.stdout.write(r.salida);
    if (r.colgado) process.stdout.write(`\n##[error]${r.etiqueta}: ${r.colgado}\n`);
    // Lo que quedó vivo al salir el archivo ya se mató: se avisa, no falla (algunos tests dejan un hijo sin esperarlo).
    if (r.sobraron) process.stdout.write(`\n##[warning]${r.etiqueta}: dejó ${r.sobraron} proceso(s) vivo(s); se mataron\n`);
    if (mal) fallas.push(r.colgado ? `${r.etiqueta} (colgado)` : r.etiqueta);
    process.stdout.write(`${mal ? "✖" : "✔"} [${hechos}/${trabajos.length}] ${r.etiqueta}\n`);
  }
}
await Promise.all(Array.from({ length: Math.min(PARALELO, trabajos.length) }, obrero));

console.log(`\n${PARALELO} archivos a la vez`);
console.log(`${trabajos.length - fallas.length}/${trabajos.length} archivos sin fallas`);
console.log(Object.entries(totales).map(([k, v]) => `# ${k} ${v}`).join("\n"));
if (fallas.length) {
  console.log(`Con fallas:\n  ${fallas.join("\n  ")}`);
  process.exit(fallas.some((f) => f.endsWith("(colgado)")) ? 124 : 1); // 124: como `timeout`, algo se cortó por su tope
}
