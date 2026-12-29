// `npm run check:changed`: el chequeo rápido para workers. Corre siempre los tres chequeos rápidos de `npm test`, mira lo que cambió contra main (o contra HEAD~1 si la rama es main)
// y corre sólo lo que toca: tsc de la interfaz y de electron; los tests de app/tests que importan un archivo cambiado (directo
// o por cadena de imports), lo nombran, tienen su nombre o corren su comando de motor/bin; la paridad de las herramientas del motor (o de su port en
// electron/cli) que cambiaron, o de las que importan lo cambiado; y los tests de windows/ si tocaron algo ahí. Si cambia la casa
// de las pruebas (INFRA) o no se sabe contra qué comparar, corren todos los tests de app/tests. La paridad completa (~9 min, no
// entra en los 10 min del tool de un worker) sólo corre con `--paridad-completa` o si cambia tests/paridad/, y aun así con un tope
// propio: si un archivo se cuelga, imprime cuál y sale con 124. El chequeo completo (npm test, npm run test:paridad, windows)
// sigue antes de cada commit a main: éste no lo reemplaza.
import { spawn, spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { paraleloPorMemoria, turnoOSalir } from "../electron/turno.ts";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RAIZ = path.dirname(APP);
const CARPETAS = ["electron", "src", "scripts", "tests"]; // dentro de app/: de ahí sale el grafo de imports
const EXT_CODIGO = /\.(?:[cm]?[jt]s|tsx)$/;
const EXTS = [".ts", ".tsx", ".mts", ".cts", ".mjs", ".js", ".cjs"];
const IMPORTA = /\bfrom\s*["']([^"'\n]+)["']|\bimport\s*\(?\s*["']([^"'\n]+)["']|\brequire\(\s*["']([^"'\n]+)["']\s*\)/g;
// Cambiar cualquiera de estos (rutas dentro de app/) corre todo: la casa de las pruebas y la compilación.
const INFRA = ["scripts/test.mjs", "scripts/aislar-pruebas.mjs", "package.json", "tsconfig.json", "tsconfig.electron.json", "vite.config.ts"];
// Pruebas que recorren el árbol de archivos del repo (git ls-files, readdirSync, grep) sin importar cada archivo que controlan:
// si la rama agrega, borra o renombra archivos, corren siempre aunque nada las importe ni las nombre.
export const PRUEBAS_ARBOL = [
  "tests/agentes-tamano.test.ts",
  "tests/animaciones-reposo.test.ts",
  "tests/atajos.test.ts",
  "tests/css-has.test.ts",
  "tests/cuentas-windows.test.ts",
  "tests/hooks-sin-condicion.test.ts",
  "tests/i18n.test.ts",
  "tests/mayusculas.test.ts",
  "tests/nucleo.test.ts",
  "tests/privado-contrato.test.ts",
  "tests/privado-frontera.test.ts",
  "tests/privado-vista.test.ts",
  "tests/rutas.test.ts",
  "tests/sin-marcas.test.ts",
  "tests/tokens.test.ts",
];
// Pruebas que revisan una carpeta entera leyendo sus archivos: corren siempre que cambie algo ahí adentro (rutas dentro de app/).
const PRUEBAS_CARPETA = [["electron/", "tests/payload-sin-bash.test.ts"]];
// Qué herramientas de paridad (campo `herramienta` de cada caso) cubre cada archivo del motor o de su port.
// Una ruta que no está en la tabla corre toda la paridad. [] = no afecta a ningún caso (documentación).
const PARIDAD = [
  [/^motor\/.*\.md$/, []],
  [/^motor\/bin\/pa$/, ["pa-async", "pa-cli", "motores"]],
  [/^motor\/bin\/reparto$/, ["reparto"]],
  [/^motor\/bin\/tablero$/, ["tablero"]],
  [/^motor\/bin\/cuentas$/, ["cuentas"]],
  [/^motor\/bin\/trama-estado$/, ["trama-estado"]],
  [/^motor\/bin\/workers$/, ["workers"]],
  [/^motor\/bin\/proyecto-ruta$/, ["proyecto-ruta"]],
  [/^motor\/bin\/pantalla$/, []], // sin original en bash que comparar: es sólo el lanzador de cli/pantalla.ts
  [/^motor\/bin\/trama-motor$/, []], // el lanzador del motor: tampoco tiene un original que comparar
  [/^motor\/hooks\/latido\.(sh|mjs)$/, ["latido"]],
  [/^motor\/hooks\/destructive-guard\.(sh|mjs)$/, ["destructive-guard"]],
  [/^motor\/hooks\/statusline-espejo\.(sh|mjs)$/, ["statusline-espejo"]],
  [/^motor\/hooks\/agy-pa\.(sh|mjs)$/, ["agy-pa"]],
  [/^motor\/opencode\//, ["motores"]],
  [/^app\/electron\/cli\/pa\.ts$/, ["pa-async", "pa-cli"]],
  [/^app\/electron\/cli\/(reparto|reparto-py)\.ts$/, ["reparto"]],
  [/^app\/electron\/cli\/tablero(-args|-ayuda)?\.ts$/, ["tablero"]],
  [/^app\/electron\/cli\/cuentas(-ayuda)?\.ts$/, ["cuentas"]],
  [/^app\/electron\/cli\/trama-estado\.ts$/, ["trama-estado"]],
  [/^app\/electron\/cli\/pantalla\.ts$/, []],
  [/^app\/electron\/cli\/workers(-formato)?\.ts$/, ["workers"]],
  [/^app\/electron\/cli\/proyecto-ruta\.ts$/, ["proyecto-ruta"]],
  [/^app\/electron\/cli\/hooks\.ts$/, ["latido", "destructive-guard", "statusline-espejo", "agy-pa"]],
  [/^app\/electron\/cli\/plugin-agy\.ts$/, ["agy-pa"]],
];
const SIN_TABLA = /^(motor\/|app\/electron\/cli\/)/; // dentro de estas carpetas, lo que no está en PARIDAD corre toda la paridad

/** Qué correr. `opciones.paridadCompleta`: pide toda la paridad. `opciones.arbolCambiado`: hubo altas, bajas o renombres de archivos.
 *  `cambiados`: rutas del repo (posix) que cambiaron, o null si no se sabe contra qué comparar (corre todo).
 *  `archivos`: [{ ruta, texto, importa }] de app/ (ruta posix relativa a app/, importa = rutas de app/ que importa).
 *  Devuelve { completo, pruebas: [nombre.test.ts], paridad: null | "todas" | [herramientas], windows, motivos: [texto], sinTabla: [rutas sin paridad] }. */
export function elegir(cambiados, archivos, { paridadCompleta = false, arbolCambiado = false } = {}) {
  const cambios = cambiados ?? [];
  const enApp = cambios.filter((r) => r.startsWith("app/")).map((r) => r.slice(4));
  const todo = cambiados === null || enApp.some((r) => INFRA.includes(r));
  const pruebasTop = archivos.filter((f) => /^tests\/[^/]+\.test\.ts$/.test(f.ruta));
  const motivos = [];

  // Grafo inverso (quién importa a quién) y recorrido desde los cambiados hacia quienes los importan.
  const importadoPor = new Map();
  for (const f of archivos) for (const d of f.importa) importadoPor.set(d, [...(importadoPor.get(d) ?? []), f.ruta]);
  const alcanzados = new Set(enApp);
  const cola = [...enApp];
  while (cola.length) {
    const r = cola.shift();
    for (const q of importadoPor.get(r) ?? []) {
      if (alcanzados.has(q)) continue;
      alcanzados.add(q);
      cola.push(q);
      motivos.push(`${q}: importa a ${r}`);
    }
  }

  const seleccion = new Set();
  if (todo) for (const f of pruebasTop) seleccion.add(f.ruta);
  for (const f of pruebasTop) if (alcanzados.has(f.ruta)) seleccion.add(f.ruta);

  // Por nombre: `x.test.ts` cuando el archivo cambiado se llama `x` (o una de sus palabras, si tiene 4+ letras).
  // Por mención: el test escribe la ruta del archivo cambiado (lee un fixture, un .css, un script).
  const claves = cambios.map((r) => (r.startsWith("app/") ? r.slice(4) : r)).filter((k) => k.includes("/"));
  for (const f of pruebasTop) {
    if (seleccion.has(f.ruta)) continue;
    const stem = path.posix.basename(f.ruta).replace(/\.test\.ts$/, "").toLowerCase().split("-");
    for (const r of enApp) {
      const palabras = path.posix.basename(r).replace(/\.[^.]+$/, "").toLowerCase().split("-");
      if (palabras.some((p) => p.length >= 4 && stem.includes(p))) {
        seleccion.add(f.ruta);
        motivos.push(`${f.ruta}: nombre de ${r}`);
        break;
      }
    }
    const k = claves.find((c) => f.texto.includes(c));
    if (!seleccion.has(f.ruta) && k) {
      seleccion.add(f.ruta);
      motivos.push(`${f.ruta}: nombra ${k}`);
    }
  }

  // Por comando: una prueba que corre `motor/bin/pa` (o `reparto`…) como programa no importa nada de cli/pa/, y sin esto un cambio ahí
  // daba verde acá y rojo en `npm test`. Entra si cambió el comando o si lo cambiado llega por imports a su port (electron/cli/<comando>.ts).
  for (const f of pruebasTop) {
    if (seleccion.has(f.ruta)) continue;
    const m = [...f.texto.matchAll(/"bin", "([a-z-]+)"\)/g)].find(([, c]) => alcanzados.has(`electron/cli/${c}.ts`) || cambios.includes(`motor/bin/${c}`));
    if (!m) continue;
    seleccion.add(f.ruta);
    motivos.push(`${f.ruta}: corre motor/bin/${m[1]}`);
  }

  for (const [carpeta, prueba] of PRUEBAS_CARPETA) {
    if (seleccion.has(prueba) || !enApp.some((r) => r.startsWith(carpeta)) || !pruebasTop.some((f) => f.ruta === prueba)) continue;
    seleccion.add(prueba);
    motivos.push(`${prueba}: cambió algo en app/${carpeta}`);
  }

  // Altas, bajas o renombres: las pruebas que recorren el árbol entero del repo siempre entran.
  if (arbolCambiado && !todo) {
    for (const f of pruebasTop) {
      if (!seleccion.has(f.ruta) && PRUEBAS_ARBOL.includes(f.ruta)) {
        seleccion.add(f.ruta);
        motivos.push(`${f.ruta}: recorre el árbol (altas/bajas/renombres)`);
      }
    }
  }

  // Paridad: los casos de las herramientas tocadas, sea porque el archivo cambiado está en la tabla o porque lo importa un archivo
  // de electron/cli que sí (un cambio en cli/pa/rinde.ts llega a pa.ts por imports: ahí está su herramienta). Toda la paridad sólo
  // con `paridadCompleta` o si cambia tests/paridad (cambiado o alcanzado: `alcanzados` incluye lo cambiado). Cambiar la casa de las
  // pruebas (INFRA) corre todos los tests, no toda la paridad. Lo del motor que no está en la tabla y ningún archivo con tabla
  // importa queda en `sinTabla`: no corre paridad, y main lo avisa.
  let paridad = null;
  const herramientas = new Set();
  const sinTabla = [];
  const reglaDe = (r) => PARIDAD.find(([re]) => re.test(r));
  for (const r of cambios) {
    const regla = reglaDe(r);
    if (regla) regla[1].forEach((h) => herramientas.add(h));
    else if (SIN_TABLA.test(r)) sinTabla.push(r);
  }
  for (const r of alcanzados) reglaDe(`app/${r}`)?.[1].forEach((h) => herramientas.add(h));
  const conEntrada = (r) => [...alcanzados].some((q) => q !== r && reglaDe(`app/${q}`)?.[1].length);
  const huerfanos = sinTabla.filter((r) => !(r.startsWith("app/") && conEntrada(r.slice(4))));
  if (paridadCompleta || [...alcanzados].some((r) => r.startsWith("tests/paridad/"))) paridad = "todas";
  else if (herramientas.size) paridad = [...herramientas].sort();

  const windows = cambios.some((r) => r.startsWith("windows/")) || todo;
  return { completo: todo, pruebas: [...seleccion].map((r) => path.posix.basename(r)), paridad, windows, motivos, sinTabla: huerfanos };
}

// Pruebas de pantalla que sólo corre el CI: acá se avisa cuál cubre lo tocado, no se corren (tablero #3277).
const PANTALLA = [
  { prueba: "prueba-acciones", toca: /^app\/(?:(?:src|electron(?!\/cli\/))\/.*(?:autointegrar|orques|ramas)|scripts\/prueba-acciones\.mjs$)/i },
];

/** Las líneas de aviso de las pruebas de pantalla que cubren lo cambiado (rutas del repo), cada una con su comando. */
export function avisosDePantalla(cambiados) {
  return PANTALLA.flatMap(({ prueba, toca }) => {
    const tocados = (cambiados ?? []).filter((r) => toca.test(r));
    if (!tocados.length) return [];
    const mas = tocados.length > 3 ? ` y ${tocados.length - 3} más` : "";
    return [`FALTA la prueba de pantalla ${prueba} (la corre el CI y check:changed no): cubre ${tocados.slice(0, 3).join(", ")}${mas}. Desde app/: npm run build && node scripts/${prueba}.mjs`];
  });
}

/** Los chequeos rápidos de `npm test`: van siempre, toquen lo que toquen (tablero #3247). */
export const RAPIDOS = ["chequeo-esperas", "chequeo-colores", "chequeo-i18n"];

// ── Lo que lee del repo y de git (no cubierto por elegir) ──────────────────────────────────────────────────────

export const git = (...args) => {
  const r = spawnSync("git", args, { cwd: RAIZ, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.trim() : null;
};

// `pa --integrar --tests` corre este chequeo con el commit de main en PA_INTEGRAR_BASE.
const INTEGRANDO = process.env.PA_INTEGRAR_BASE ?? "";

/** La base contra la que se compara: el punto donde la rama se separó de main; si la rama es main, el commit anterior. */
export function baseDeComparacion() {
  const pedida = process.env.TRAMA_CHECK_BASE || INTEGRANDO; // TRAMA_CHECK_BASE: para medir o probar contra otro commit
  if (pedida) return git("rev-parse", "--verify", "-q", pedida);
  const head = git("rev-parse", "HEAD");
  const bifurcacion = git("merge-base", "HEAD", "main");
  if (bifurcacion && head && bifurcacion !== head) return bifurcacion;
  return git("rev-parse", "--verify", "-q", "HEAD~1");
}

const sinNodeModules = (r) => r && !r.split("/").includes("node_modules");

/** Lo que cambió desde `base` hasta el árbol de trabajo (commits y sin commitear), más los archivos nuevos sin trackear. */
export function cambiadosDesde(base) {
  const trackeados = (git("-c", "core.quotepath=off", "diff", "--name-only", base) ?? "").split("\n");
  const nuevos = (git("-c", "core.quotepath=off", "ls-files", "--others", "--exclude-standard") ?? "").split("\n");
  return [...new Set([...trackeados, ...nuevos].filter(sinNodeModules))].sort();
}

/** ¿La rama agrega, borra o renombra algún archivo desde `base` (incluye nuevos sin trackear)? */
function arbolCambiadoDesde(base) {
  const estructura = (git("-c", "core.quotepath=off", "diff", "--name-only", "--diff-filter=ADCR", base) ?? "").split("\n").filter(sinNodeModules);
  const nuevos = (git("-c", "core.quotepath=off", "ls-files", "--others", "--exclude-standard") ?? "").split("\n").filter(sinNodeModules);
  return estructura.length > 0 || nuevos.length > 0;
}

/** Todos los archivos de código de app/ (electron, src, scripts, tests), con lo que importan. */
export function leerArchivos() {
  const rutas = [];
  const visitar = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith("dist")) visitar(p);
      } else if (EXT_CODIGO.test(e.name)) rutas.push(p);
    }
  };
  for (const c of CARPETAS) visitar(path.join(APP, c));
  const esArchivo = (p) => statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
  const aRuta = (p) => path.relative(APP, p).split(path.sep).join("/");
  const resolver = (desde, spec) => {
    if (!spec.startsWith(".")) return null;
    const base = path.resolve(path.dirname(desde), spec);
    const sinExt = path.resolve(path.dirname(desde), spec.replace(/\.[cm]?jsx?$/, ""));
    const candidatos = [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => path.join(sinExt, "index" + e)), ...EXTS.map((e) => sinExt + e)];
    const hallado = candidatos.find(esArchivo);
    return hallado ? aRuta(hallado) : null;
  };
  return rutas.map((p) => {
    const texto = readFileSync(p, "utf8");
    const importa = [];
    for (const m of texto.matchAll(IMPORTA)) {
      const r = resolver(p, m[1] ?? m[2] ?? m[3]);
      if (r) importa.push(r);
    }
    return { ruta: aRuta(p), texto, importa };
  });
}

// ── Ejecución ──────────────────────────────────────────────────────────────────────────────────────────────────

const TOPE_PARIDAD_S = Number(process.env.TRAMA_CHECK_TOPE_S) || 300; // cuánto puede pasar un archivo de paridad sin que termine un caso (test.mjs)
const SEG_POR_CASO = 0.5; // medido en esta máquina sin carga: la paridad completa (~1200 casos) tarda ~9 min
const SEG_POR_PRUEBA = 4; // un archivo de app/tests, con la compilación y el arranque repartidos
const MB_POR_PARTE = 1000;
const PARTES = Math.max(1, Number(process.env.TRAMA_CHECK_PARTES) || paraleloPorMemoria(Math.min(4, Math.floor((os.availableParallelism?.() ?? 4) / 3)), MB_POR_PARTE)); // procesos de paridad a la vez
const SEG_TSC = 40; // los dos tsc

/** Corre un paso mostrando su salida; devuelve { ok, codigo, colgados }. `colgados`: archivos que test.mjs cortó por su tope. */
function correr(titulo, cmd, args, { cwd = APP, env = {}, junto = false } = {}) {
  process.stdout.write(`\n== ${titulo}\n`);
  return new Promise((resolve) => {
    const hijo = spawn(cmd, args, { cwd, stdio: ["inherit", "pipe", "inherit"], env: { ...process.env, ...env } });
    let cola = "";
    const colgados = [];
    const todo = []; // junto: varios pasos a la vez no mezclan líneas; cada uno imprime entero al terminar
    hijo.stdout.on("data", (d) => {
      if (junto) todo.push(d);
      else process.stdout.write(d);
      cola = (cola + d.toString("utf8")).split("\n").slice(-200).join("\n");
    });
    hijo.on("error", () => resolve({ ok: false, codigo: 1, colgados }));
    hijo.on("close", (codigo) => {
      if (junto) process.stdout.write(`\n-- ${titulo}\n${Buffer.concat(todo).toString("utf8")}`);
      for (const m of cola.matchAll(/^##\[error\](.+?): (.*se cortó.*)$/gm)) colgados.push(`${m[1]}: ${m[2]}`);
      resolve({ ok: codigo === 0, codigo: codigo ?? 1, colgados });
    });
  });
}

/** Cuántos casos tiene cada herramienta de paridad (para la estimación); {} si no se pueden leer. */
async function casosPorHerramienta() {
  try {
    const { casos } = await import(pathToFileURL(path.join(APP, "tests", "paridad", "casos.ts")).href);
    const n = {};
    for (const c of casos) n[c.herramienta ?? "pa"] = (n[c.herramienta ?? "pa"] ?? 0) + 1;
    return n;
  } catch {
    return {};
  }
}

const minutos = (s) => (s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);

async function main() {
  const completa = process.argv.includes("--paridad-completa");
  const base = baseDeComparacion();
  if (base) process.stdout.write(`check:changed: contra ${base.slice(0, 9)}\n`);
  else process.stdout.write("check:changed: no hay contra qué comparar (sin main ni HEAD~1): corre todo\n");
  const cambiados = base ? cambiadosDesde(base) : null;
  // Tardan 1 s y van antes que nada: ni esperan turno ni gastan los tsc si ya fallan.
  for (const c of RAPIDOS) {
    const r = await correr(c, process.execPath, [path.join(APP, "scripts", `${c}.mjs`)]);
    if (!r.ok) return r.codigo || 1;
  }
  const avisos = avisosDePantalla(cambiados);
  const avisar = () => avisos.forEach((a) => process.stdout.write(`\n${a}\n`));
  process.once("exit", avisar); // al final, con verde o con falla: que sea lo último que se lee
  // Al integrar, las pruebas que recorren el árbol van siempre: también miran el contenido de archivos que ningún test importa.
  const arbolCambiado = base && !INTEGRANDO ? arbolCambiadoDesde(base) : true;
  const archivos = leerArchivos();
  const eleccion = elegir(cambiados, archivos, { paridadCompleta: completa, arbolCambiado });
  const { completo, pruebas, paridad, windows, motivos, sinTabla } = eleccion;
  const nPruebas = completo ? archivos.filter((f) => /^tests\/[^/]+\.test\.ts$/.test(f.ruta)).length : pruebas.length;
  const porHerramienta = paridad ? await casosPorHerramienta() : {};
  const nCasos = paridad === "todas" ? Object.values(porHerramienta).reduce((a, b) => a + b, 0) : (paridad ?? []).reduce((a, h) => a + (porHerramienta[h] ?? 0), 0);
  const carga = Math.max(1, os.loadavg()[0] / (os.availableParallelism?.() ?? os.cpus().length));
  const estimado = (SEG_TSC + nPruebas * SEG_POR_PRUEBA / Math.max(1, (os.availableParallelism?.() ?? 4) - 1) + (nCasos * SEG_POR_CASO) / Math.max(1, Math.min(PARTES, nCasos))) * carga;
  process.stdout.write(`cambiados: ${cambiados ? cambiados.length : "?"} · pruebas: ${completo ? "todas" : pruebas.length} · paridad: ${paridad === "todas" ? "toda" : Array.isArray(paridad) ? paridad.join(",") : "no"} · windows: ${windows ? "sí" : "no"}\n`);
  process.stdout.write(`va a correr: ${nPruebas} archivos de prueba${nCasos ? ` + ${nCasos} casos de paridad` : ""}${windows ? " + windows" : ""}; estimación ~${minutos(estimado)}${carga > 1.5 ? ` (máquina cargada x${carga.toFixed(1)})` : ""}\n`);
  if (estimado > 480) process.stdout.write("  OJO: pasa de ~8 min; el tool del worker corta a los 10. Partilo (--paridad-completa sola, o un archivo con `node scripts/test.mjs <ruta>`).\n");
  if (sinTabla.length) process.stdout.write(`  sin paridad (no están en la tabla ni los importa una herramienta): ${sinTabla.join(", ")}; --paridad-completa los cubre\n`);
  for (const m of motivos) process.stdout.write(`  ${m}\n`);

  // Con mucho que correr pide el turno de la máquina antes de los tsc; lo suyo (test.mjs, windows) ya queda adentro.
  if (completo || nPruebas > 8 || paridad || windows) await turnoOSalir(`check:changed en ${path.basename(RAIZ)}`);
  else process.env.TRAMA_TURNO ||= "suelta";

  const tsc = (proyecto) => [path.join(APP, "node_modules", "typescript", "bin", "tsc"), "-p", proyecto, "--noEmit"];
  const testMjs = path.join(APP, "scripts", "test.mjs");
  /** Un paso que falla corta todo; si lo cortó el tope de un archivo, sale 124 y dice cuál. */
  const paso = async (titulo, args, opciones) => {
    const r = await correr(titulo, process.execPath, args, opciones);
    if (r.ok) return null;
    if (r.colgados.length) {
      process.stdout.write(`\ncheck:changed: tope en «${titulo}», colgó: ${r.colgados.join(", ")}\n`);
      return 124;
    }
    return r.codigo || 1;
  };
  let rc;
  if ((rc = await paso("tsc interfaz", tsc("tsconfig.json")))) return rc;
  if ((rc = await paso("tsc electron", tsc("tsconfig.electron.json")))) return rc;

  if (completo) {
    if ((rc = await paso("npm test (todo)", [testMjs]))) return rc;
  } else if (pruebas.length) {
    if ((rc = await paso(`pruebas afectadas (${pruebas.length})`, [testMjs], { env: { TRAMA_TEST_SOLO: pruebas.join(",") } }))) return rc;
  } else {
    process.stdout.write("\n== pruebas: ninguna afectada\n");
  }

  if (paridad) {
    // La paridad va en PARTES procesos a la vez (cada uno con su casa): serie son ~5 min para pa-async y pa-cli.
    const todas = paridad === "todas";
    const tope = String(TOPE_PARIDAD_S);
    // Toda entera va de una: test.mjs ya reparte `paridad.test.ts`, y con partes de acá quedaban sin correr los otros archivos de tests/paridad.
    const partes = todas ? 1 : Math.max(1, Math.min(PARTES, nCasos));
    const base = todas ? {} : { TRAMA_TEST_SOLO: "paridad.test.ts", TRAMA_PARIDAD_HERRAMIENTA: paridad.join(",") };
    const nombre = todas ? "paridad (toda)" : `paridad (${paridad.join(", ")})`;
    if (partes === 1) {
      if ((rc = await paso(nombre, [testMjs, "--paridad"], { env: { ...base, TRAMA_TEST_ARCHIVO_S: tope } }))) return rc;
    } else {
      process.stdout.write(`\n== ${nombre} en ${partes} partes a la vez\n`);
      const rs = await Promise.all(
        Array.from({ length: partes }, (_, i) =>
          correr(`parte ${i + 1}/${partes}`, process.execPath, [testMjs, "--paridad"], {
            env: { ...base, TRAMA_PARIDAD_PARTE: `${i}/${partes}`, TRAMA_TEST_ARCHIVO_S: tope },
            junto: true,
          }),
        ),
      );
      const colgados = rs.flatMap((r) => r.colgados);
      if (colgados.length) {
        process.stdout.write(`\ncheck:changed: tope en «${nombre}», colgó: ${colgados.join(", ")}\n`);
        return 124;
      }
      if (rs.some((r) => !r.ok)) return rs.find((r) => !r.ok).codigo || 1;
    }
  }

  if (windows) {
    const dirWin = path.join(RAIZ, "windows");
    if ((rc = await paso("windows: npm test", [path.join(dirWin, "scripts", "test.mjs")], { cwd: dirWin }))) return rc;
  }
  process.stdout.write("\ncheck:changed: verde\n");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main());
