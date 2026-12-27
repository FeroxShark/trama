// scripts/asegurar-cli.mjs: antes de correr un CLI de app/dist-electron (motor/bin/pa, reparto, tablero, cuentas) lo pone al día si
// app/electron tiene fuentes más nuevas. Cada prueba arma su propio app/ en una carpeta temporal (con el helper copiado y el
// node_modules del repo enlazado) para no tocar el dist-electron de verdad.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { recompilarDistElectron } from "../electron/cli/pa/ramas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const HELPER = path.resolve(import.meta.dirname, "../scripts/asegurar-cli.mjs");
const NODE_MODULES = path.resolve(import.meta.dirname, "../node_modules");
const raiz = carpetaTemporal("asegurar-cli-");
after(() => rmSync(raiz, { recursive: true, force: true }));

const VIEJO = new Date("2001-01-01T00:00:00Z");

/** Un app/ de mentira: el helper, un dist-electron/cli/pa.js viejo ("v1") y, si hay fuentes, un pa.ts que exporta "v2". */
function armar(nombre: string, { fuentes = true } = {}) {
  const app = path.join(raiz, nombre, "app");
  mkdirSync(path.join(app, "scripts"), { recursive: true });
  copyFileSync(HELPER, path.join(app, "scripts", "asegurar-cli.mjs"));
  mkdirSync(path.join(app, "dist-electron", "cli"), { recursive: true });
  writeFileSync(path.join(app, "dist-electron", "cli", "pa.js"), "// v1\n");
  if (fuentes) {
    mkdirSync(path.join(app, "electron", "cli"), { recursive: true });
    writeFileSync(path.join(app, "electron", "cli", "pa.ts"), 'export const v = "v2";\n');
    writeFileSync(
      path.join(app, "tsconfig.electron.json"),
      JSON.stringify({ compilerOptions: { target: "ES2023", module: "NodeNext", moduleResolution: "NodeNext", outDir: "dist-electron", rootDir: "electron", types: [], strict: true, skipLibCheck: true }, include: ["electron"] }),
    );
    symlinkSync(NODE_MODULES, path.join(app, "node_modules"), "dir");
  }
  return app;
}

const dist = (app: string) => path.join(app, "dist-electron", "cli", "pa.js");
const leer = (f: string) => readFileSync(f, "utf8");
const correr = (app: string, ...args: string[]) => spawnSync(process.execPath, [path.join(app, "scripts", "asegurar-cli.mjs"), ...args], { encoding: "utf8" });

test("un .js más nuevo que las fuentes no se toca: ni compila ni dice nada", () => {
  const app = armar("al-dia");
  utimesSync(path.join(app, "electron", "cli", "pa.ts"), VIEJO, VIEJO);
  utimesSync(path.join(app, "tsconfig.electron.json"), VIEJO, VIEJO);
  const r = correr(app, dist(app));
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, "");
  assert.equal(leer(dist(app)), "// v1\n");
});

test("un .ts más nuevo que el .js recompila en silencio", () => {
  const app = armar("stale");
  utimesSync(dist(app), VIEJO, VIEJO);
  const r = correr(app, dist(app));
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, "");
  assert.match(leer(dist(app)), /"v2"/);
});

test("si tsc no compila avisa por stderr, sale 0 y el .js que había sigue", () => {
  const app = armar("roto");
  writeFileSync(path.join(app, "electron", "cli", "pa.ts"), 'export const v: number = "x";\n');
  utimesSync(dist(app), VIEJO, VIEJO);
  const r = correr(app, dist(app));
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /no pude recompilar app\/dist-electron/);
  assert.equal(leer(dist(app)), "// v1\n");
});

test("un .js fuera de app/dist-electron (p. ej. TRAMA_PA_JS) no se toca aunque las fuentes sean más nuevas", () => {
  const app = armar("fuera");
  const otro = path.join(raiz, "fuera", "otro", "pa.js");
  mkdirSync(path.dirname(otro), { recursive: true });
  writeFileSync(otro, "// otro\n");
  utimesSync(otro, VIEJO, VIEJO);
  const r = correr(app, otro);
  assert.equal(r.status, 0);
  assert.equal(r.stderr, "");
  assert.equal(leer(dist(app)), "// v1\n");
  assert.equal(leer(otro), "// otro\n");
});

test("sin fuentes (un Trama instalado) no hace nada, ni con --recompilar", () => {
  const app = armar("instalado", { fuentes: false });
  assert.equal(correr(app, dist(app)).status, 0);
  const r = correr(app, "--recompilar");
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, "");
  assert.equal(leer(dist(app)), "// v1\n");
});

test("--recompilar compila aunque el .js parezca al día", () => {
  const app = armar("forzado");
  utimesSync(path.join(app, "electron", "cli", "pa.ts"), VIEJO, VIEJO);
  utimesSync(path.join(app, "tsconfig.electron.json"), VIEJO, VIEJO);
  const r = correr(app, "--recompilar");
  assert.equal(r.status, 0);
  assert.equal(r.stderr, "");
  assert.match(leer(dist(app)), /"v2"/);
});

test("un candado viejo (de un proceso muerto) se saca y se compila igual", () => {
  const app = armar("candado-viejo");
  utimesSync(dist(app), VIEJO, VIEJO);
  const candado = path.join(app, "dist-electron", ".compilar.lock");
  mkdirSync(candado);
  utimesSync(candado, VIEJO, VIEJO);
  const r = correr(app, dist(app));
  assert.equal(r.status, 0);
  assert.equal(r.stderr, "");
  assert.match(leer(dist(app)), /"v2"/);
  assert.equal(existsSync(candado), false);
});

test("dos recompilaciones a la vez: una compila, la otra espera y no vuelve a compilar; no queda candado", async () => {
  const app = armar("dos-a-la-vez");
  utimesSync(dist(app), VIEJO, VIEJO);
  const lanzar = () =>
    new Promise<{ code: number | null; err: string }>((resolver) => {
      let err = "";
      const h = spawn(process.execPath, [path.join(app, "scripts", "asegurar-cli.mjs"), dist(app)], { stdio: ["ignore", "ignore", "pipe"] });
      h.stderr.on("data", (d) => (err += d));
      h.on("close", (code) => resolver({ code, err }));
    });
  const [a, b] = await Promise.all([lanzar(), lanzar()]);
  assert.equal(a.code, 0);
  assert.equal(b.code, 0);
  assert.equal(a.err + b.err, "");
  assert.match(leer(dist(app)), /"v2"/);
  assert.equal(existsSync(path.join(app, "dist-electron", ".compilar.lock")), false);
});

/** Una copia con `scripts/test.mjs` y una prueba que corre el pa compilado; el .js es grande para que escribirlo lleve su tiempo. */
function armarSuite(nombre: string) {
  const app = armar(nombre);
  for (const f of ["test.mjs", "aislar-pruebas.mjs", "temporales.mjs"]) copyFileSync(path.resolve(import.meta.dirname, "../scripts", f), path.join(app, "scripts", f));
  for (const f of ["aislar.ts", "sesion-prueba.ts", "turno.ts"]) copyFileSync(path.resolve(import.meta.dirname, "../electron", f), path.join(app, "electron", f)); // los cargan aislar-pruebas.mjs y test.mjs
  writeFileSync(path.join(app, "package.json"), '{ "type": "module" }\n');
  const relleno = Array.from({ length: 4000 }, (_, i) => `export const r${i} = "${"x".repeat(60)}";`).join("\n");
  writeFileSync(path.join(app, "electron", "cli", "pa.ts"), `${relleno}\nconsole.log("entero");\n`);
  mkdirSync(path.join(app, "tests"));
  writeFileSync(
    path.join(app, "tests", "lee.test.ts"),
    `import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
test("el pa compilado contesta", () => assert.equal(spawnSync(process.execPath, [${JSON.stringify(dist(app))}], { encoding: "utf8" }).stdout, "entero\\n"));
`,
  );
  const tsconfig = JSON.parse(leer(path.join(app, "tsconfig.electron.json")));
  Object.assign(tsconfig.compilerOptions, { types: ["node"], rewriteRelativeImportExtensions: true });
  writeFileSync(path.join(app, "tsconfig.electron.json"), JSON.stringify(tsconfig));
  return app;
}

const suite = (app: string) =>
  new Promise<{ code: number | null; salida: string }>((resolver) => {
    const env = { ...process.env };
    for (const k of ["TRAMA_TEST_DIR", "TRAMA_TEST_SOLO", "TRAMA_TEST_SIN_BUILD"]) delete env[k];
    let salida = "";
    const h = spawn(process.execPath, [path.join(app, "scripts", "test.mjs")], { cwd: app, env, stdio: ["ignore", "pipe", "pipe"] });
    h.stdout.on("data", (d) => (salida += d));
    h.stderr.on("data", (d) => (salida += d));
    h.on("close", (code) => resolver({ code, salida }));
  });

test("dos corridas de la suite a la vez: compila una sola, y quien lee el .js mientras tanto nunca lo ve vacío ni cortado", async () => {
  const app = armarSuite("dos-suites");
  const primera = await suite(app);
  assert.equal(primera.code, 0, primera.salida);
  const entero = leer(dist(app));
  const antes = statSync(dist(app)).ino;
  utimesSync(dist(app), VIEJO, VIEJO);
  let cortados = 0;
  let lecturas = 0;
  let sigue = true;
  const inodos = new Set<number>();
  const lector = (async () => {
    while (sigue) {
      lecturas++;
      if (leer(dist(app)) !== entero) cortados++;
      inodos.add(statSync(dist(app)).ino);
      await new Promise((r) => setImmediate(r));
    }
  })();
  const [a, b] = await Promise.all([suite(app), suite(app)]);
  sigue = false;
  await lector;
  assert.equal(a.code, 0, a.salida);
  assert.equal(b.code, 0, b.salida);
  assert.equal(cortados, 0, `${cortados} de ${lecturas} lecturas vieron el .js a medio escribir`);
  inodos.delete(antes);
  assert.equal(inodos.size, 1, "se compiló una sola vez, y entró por renombre (otro inodo)");
  assert.deepEqual(readdirSync(path.join(app, "dist-electron")).filter((n) => n.startsWith(".")), [], "no queda ni el candado ni la carpeta de paso");
});

test("--todo mira todos los .js, no sólo uno; sale con 1 si no compila y no toca lo que había", () => {
  const app = armar("todo");
  writeFileSync(path.join(app, "electron", "otro.cts"), "export const w = 1;\n");
  assert.equal(correr(app, "--todo").status, 0);
  const otro = path.join(app, "dist-electron", "otro.cjs");
  assert.equal(existsSync(otro), true);
  utimesSync(otro, VIEJO, VIEJO);
  assert.equal(correr(app, "--todo").status, 0);
  const alDia = statSync(otro);
  assert.ok(alDia.mtimeMs > VIEJO.getTime(), "un .js viejo que no es el del CLI también cuenta");
  assert.equal(correr(app, "--todo").status, 0);
  assert.equal(statSync(otro).ino, alDia.ino, "al día no recompila");
  const bueno = leer(dist(app));
  writeFileSync(path.join(app, "electron", "cli", "pa.ts"), 'export const v: number = "x";\n');
  utimesSync(otro, VIEJO, VIEJO);
  const r = correr(app, "--todo");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /error TS2322/);
  assert.equal(leer(dist(app)), bueno);
});

test("pa --integrar (recompilarDistElectron) recompila el dist-electron del repo que tiene app/", async () => {
  const ruta = path.dirname(armar("integrar"));
  await recompilarDistElectron(ruta);
  assert.match(leer(dist(path.join(ruta, "app"))), /"v2"/);
});

test("pa --integrar en un repo sin app/tsconfig.electron.json no compila nada", async () => {
  const ruta = path.dirname(armar("sin-tsconfig", { fuentes: false }));
  await recompilarDistElectron(ruta);
  assert.equal(leer(dist(path.join(ruta, "app"))), "// v1\n");
});
