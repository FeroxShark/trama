// El registro de cambios (electron/registro-cambios.ts): con repos, registry, historial de tokens y pacman.log de mentira.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { anotar } from "../electron/registro-anotado.ts";
import { crearRegistro, type OpcionesRegistro } from "../electron/registro-cambios.ts";
import { estadoDe } from "../electron/registro-calculo.ts";
import { TIPOS_CAMBIO } from "../electron/registro-contrato.ts";
import { renglonCambio, tipoPorRegla } from "../electron/registro-tipo.ts";
import { cmdRegistro, textoRegistro, RENGLONES_MAX } from "../electron/cli/pa/registro.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { cmdIntegrar } from "../electron/cli/pa/ramas.ts";
import { fijarProyecto } from "../electron/cli/pa/ramas-base.ts";
import { main as tablero } from "../electron/cli/tablero.ts";
import { testPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const TMP = realpathSync(carpetaTemporal("registro-"));
after(() => rmSync(TMP, { recursive: true, force: true }));

const AHORA = Date.parse("2026-12-23T12:00:00Z");
const DIA = 86_400_000;
const ISO = (ms: number) => new Date(ms).toISOString();

const git = (repo: string, ...a: string[]) => execFileSync("git", ["-C", repo, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8", windowsHide: true }).trim();

type Falso = { asunto: string; hace?: number; ts?: number; archivo?: string };
/** Un repo con esos commits (fast-import: cientos en un momento). Cada uno toca un archivo, así `-- .` los ve. */
function repo(dir: string, commits: Falso[]) {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  sumar(dir, commits, false);
  return dir;
}
let marca = 0;
function sumar(dir: string, commits: Falso[], sobreMain = true) {
  if (!commits.length) return;
  let s = "";
  commits.forEach((c, i) => {
    const ts = Math.floor((c.ts ?? AHORA - (c.hace ?? 0) * DIA) / 1000);
    const contenido = `${++marca}\n`;
    s += `commit refs/heads/main\ncommitter x <a@b> ${ts} +0000\ndata ${Buffer.byteLength(c.asunto)}\n${c.asunto}\n`;
    if (i === 0 && sobreMain) s += "from refs/heads/main^0\n";
    s += `M 644 inline ${c.archivo ?? "codigo.ts"}\ndata ${contenido.length}\n${contenido}\n`;
  });
  execFileSync("git", ["-C", dir, "fast-import", "--quiet", "--force"], { input: s, windowsHide: true });
}
const varios = (n: number, hace: number, prefijo: string): Falso[] => Array.from({ length: n }, (_, i) => ({ asunto: `${prefijo} ${i}`, hace }));

let n = 0;
/** Una máquina de mentira: registry, estado de pa, historial y pacman.log propios. */
function maquina(proyectos: { name: string; path: string; [k: string]: unknown }[], extra: Partial<OpcionesRegistro> = {}) {
  const base = path.join(TMP, `m${++n}`);
  mkdirSync(path.join(base, "hilos", "historial"), { recursive: true });
  mkdirSync(path.join(base, "pa"), { recursive: true });
  const registry = path.join(base, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: proyectos }));
  const o: OpcionesRegistro = { registry, paState: path.join(base, "pa"), hilosState: path.join(base, "hilos"), pacman: path.join(base, "pacman.log"), casa: base, ahora: () => AHORA, zona: "UTC", ...extra };
  return { base, o, reg: crearRegistro(o) };
}

test("estado: caliente desde 100; tranquilo con menos de 25 o menos de la mitad que la semana anterior", () => {
  assert.equal(estadoDe(100, 900), "caliente");
  assert.equal(estadoDe(24, 0), "tranquilo");
  assert.equal(estadoDe(40, 81), "tranquilo");
  assert.equal(estadoDe(40, 80), "movimiento");
  assert.equal(estadoDe(25, 0), "movimiento");
});

test("renglón CAMBIO: el último bien escrito; ausente o mal escrito es sin tipo", () => {
  assert.deepEqual(renglonCambio("RESULTADO: x\nCAMBIO: arreglo — ya no se cuelga\nSIGUE: nada"), { tipo: "arreglo", frase: "ya no se cuelga" });
  assert.deepEqual(renglonCambio("**CAMBIO:** Aspecto - botones más chicos"), { tipo: "aspecto", frase: "botones más chicos" });
  assert.deepEqual(renglonCambio("CAMBIO: nuevo"), { tipo: "nuevo", frase: null });
  for (const mal of ["RESULTADO: sin renglón", "CAMBIO: mejora — algo", "CAMBIO arreglo algo", "CAMBIO: arreglo algo sin raya", "Hice un CAMBIO: arreglo — x", "CAMBIO: <nuevo|arreglo> — <frase>"])
    assert.equal(renglonCambio(mal), null, mal);
  assert.ok(renglonCambio(`CAMBIO: textos — ${"a".repeat(400)}`)!.frase!.length <= 160);
});

test("la regla sólo dice Sistema y Textos", () => {
  assert.equal(tipoPorRegla("cosas", ["docs/a.md"]), "textos");
  assert.equal(tipoPorRegla("cosas", ["app/tests/a.test.ts"]), "sistema");
  assert.equal(tipoPorRegla("Versión 1.2.3", ["a.ts"]), "sistema");
  assert.equal(tipoPorRegla("Arreglá el respaldo", ["a.ts"]), null);
  assert.equal(tipoPorRegla("Botón nuevo", ["a.css"]), null);
});

test("proyectos: caliente, tranquilo, nuevo, masivo afuera, quietos, rotos, sin git y fuera de proyectos", async () => {
  const d = path.join(TMP, `r${++n}`);
  const caliente = repo(path.join(d, "caliente"), [{ asunto: "viejo", hace: 90 }, ...varios(40, 8, "antes"), ...varios(120, 1, "ahora")]);
  const tranquilo = repo(path.join(d, "tranquilo"), [{ asunto: "viejo", hace: 90 }, ...varios(60, 9, "antes"), ...varios(27, 2, "ahora")]);
  const nuevo = repo(path.join(d, "nuevo"), [{ asunto: "nace", hace: 3 }, { asunto: "docs: guía", hace: 0, archivo: "LEEME.md" }]);
  const quieto = repo(path.join(d, "quieto"), [{ asunto: "último de verdad", hace: 70 }]);
  const masivo = { asunto: "guardado automático", hace: 1 };
  for (const r of [caliente, tranquilo, nuevo, quieto]) sumar(r, [masivo]);
  const roto = repo(path.join(d, "roto"), [{ asunto: "a" }]);
  writeFileSync(path.join(roto, ".git", "refs", "heads", "main"), `${"0123456789".repeat(4)}\n`);
  const m = maquina([]);
  // la carpeta personal también es un repo: no cuenta para la carpeta sin git que cuelga de ella
  repo(m.base, [{ asunto: "dotfiles en la carpeta personal", hace: 1 }]);
  const singit = path.join(m.base, "singit");
  mkdirSync(singit);
  const server = repo(path.join(m.base, "servicios", "fotos"), [{ asunto: "sube imagen", hace: 1 }]);
  const conf = repo(path.join(m.base, "dotfiles"), [{ asunto: "alias", hace: 1 }]);
  writeFileSync(m.o.registry, JSON.stringify({ projects: Object.entries({ caliente, tranquilo, nuevo, quieto, roto, singit, fotos: server, dotfiles: conf }).map(([name, p]) => ({ name, path: p })) }));
  writeFileSync(
    path.join(m.base, "hilos", "historial", "2026-12.json"),
    JSON.stringify({
      version: 1,
      sesiones: {
        a: { proyecto: "caliente", rol: "worker", dias: { "2026-12-22": { modelos: { m: { entrada: 10, cacheCreado: 20, cacheLeido: 999, salida: 30 } } } } },
        b: { proyecto: "~", rol: "lider", dias: { "2026-12-23": { modelos: { m: { entrada: 40, cacheCreado: 0, salida: 0 } } }, "2026-12-01": { modelos: { m: { entrada: 100, cacheCreado: 0, salida: 0 } } } } },
      },
    }),
  );
  writeFileSync(m.o.pacman!, "[2026-12-22T10:00:00-0300] [ALPM] installed foo (1.0-1)\n[2026-12-05T10:00:00-0300] [ALPM] removed bar (1.0-1)\n[2026-12-22T10:00:00-0300] [ALPM] upgraded baz (1 -> 2)\n[2026-01-01T10:00:00-0300] [ALPM] installed viejo (1)\n");

  const r = await m.reg.leer({ esperar: true });
  const p = (nombre: string) => r.proyectos.find((x) => x.nombre === nombre)!;
  assert.deepEqual(r.proyectos.map((x) => x.nombre), ["caliente", "tranquilo", "nuevo", "quieto"]);
  assert.deepEqual([p("caliente").total7, p("caliente").anterior7, p("caliente").total30, p("caliente").estado, p("caliente").nuevo], [120, 40, 160, "caliente", false]);
  assert.deepEqual([p("tranquilo").total7, p("tranquilo").anterior7, p("tranquilo").estado], [27, 60, "tranquilo"]);
  assert.deepEqual([p("nuevo").total7, p("nuevo").nuevo, p("nuevo").tipos7.textos, p("nuevo").tipos7.sinTipo], [2, true, 1, 1]);
  // el masivo no cuenta ni hace que un proyecto quieto parezca tocado
  assert.deepEqual([p("quieto").total30, p("quieto").diasSinTocar], [0, 70]);
  assert.equal(p("caliente").dias.length, 30);
  assert.deepEqual([p("caliente").dias[28], p("caliente").dias[21], p("caliente").dias[29]], [120, 40, 0]);
  assert.equal(r.total.total7, 149);
  assert.equal(r.total.tocados7, 3);
  assert.deepEqual(r.rotos, ["roto"]);
  assert.deepEqual(r.sinGit, ["singit"]);
  assert.deepEqual([r.fuera.server.total7, r.fuera.configuracion.total7, r.fuera.server.lugares[0]!.nombre], [1, 1, "fotos"]);
  assert.deepEqual([p("caliente").uso7.tokens, p("caliente").uso7.parte, p("caliente").uso7.porRol.worker], [60, 0.6, 60]);
  assert.deepEqual([r.fuera.sueltos.uso7.tokens, r.fuera.sueltos.uso30.tokens], [40, 140]);
  assert.deepEqual([r.fuera.paquetes!.puestos7, r.fuera.paquetes!.sacados7, r.fuera.paquetes!.sacados30, r.fuera.paquetes!.puestos30], [1, 0, 1, 1]);
  assert.ok(textoRegistro(r, 7).length <= RENGLONES_MAX);
  assert.ok(textoRegistro(r, 30).length <= RENGLONES_MAX);
});

test("dos proyectos en el mismo repo: cada uno cuenta lo suyo, sin repetir", async () => {
  const d = path.join(TMP, `r${++n}`, "mono");
  repo(d, [{ asunto: "raíz", hace: 1 }, { asunto: "de a", hace: 1, archivo: "a/x.ts" }, { asunto: "de b", hace: 1, archivo: "b/y.ts" }, { asunto: "más b", hace: 2, archivo: "b/z.ts" }]);
  git(d, "checkout", "-qf", "main");
  const m = maquina([{ name: "mono", path: d }, { name: "a", path: path.join(d, "a") }, { name: "b", path: path.join(d, "b") }]);
  const r = await m.reg.leer({ esperar: true });
  assert.deepEqual(Object.fromEntries(r.proyectos.map((p) => [p.nombre, p.total7])), { mono: 1, a: 1, b: 2 });
});

test("el día se corta en la hora local: el mismo commit es hoy o ayer según la zona", async () => {
  const d = repo(path.join(TMP, `r${++n}`, "z"), [{ asunto: "tarde", ts: Date.parse("2026-12-23T01:30:00Z") }]);
  const en = async (zona: string) => (await maquina([{ name: "z", path: d }], { zona }).reg.leer({ esperar: true })).proyectos[0]!;
  assert.deepEqual([(await en("UTC")).dias[29], (await en("UTC")).diasSinTocar], [1, 0]);
  const cba = await en("America/Argentina/Cordoba");
  assert.deepEqual([cba.dias[28], cba.dias[29], cba.diasSinTocar], [1, 0, 1]);
});

test("caché: si HEAD no se movió no se llama a git; si se movió, sí", async () => {
  const d = repo(path.join(TMP, `r${++n}`, "c"), [{ asunto: "uno", hace: 1 }]);
  const m = maquina([{ name: "c", path: d }]);
  assert.equal((await m.reg.leer({ esperar: true })).total.total7, 1);
  const PATH = process.env.PATH;
  const otro = crearRegistro(m.o); // otro proceso: sólo tiene el caché del disco
  try {
    process.env.PATH = "";
    const r = await otro.leer({ esperar: true });
    assert.deepEqual([r.total.total7, r.rotos], [1, []]);
  } finally {
    process.env.PATH = PATH;
  }
  sumar(d, [{ asunto: "dos", hace: 0 }]);
  assert.equal((await otro.leer({ esperar: true })).total.total7, 2);
});

test("últimos cambios: el chat sale de la corrida integrada o de lo anotado; sin dato, va sin chat", async () => {
  const d = repo(path.join(TMP, `r${++n}`, "demo"), [{ asunto: "a mano", hace: 9 }]);
  const paso = (asunto: string, hace: number) => {
    const antes = git(d, "rev-parse", "main");
    sumar(d, [{ asunto, hace }]);
    return [antes, git(d, "rev-parse", "main")] as const;
  };
  const conJefe = paso("con jefe", 3);
  const sinJefe = paso("sin jefe", 2);
  const anotado = paso("anotado", 1);
  const m = maquina([{ name: "demo", path: d }]);
  const dir = path.join(m.o.paState, "demo");
  mkdirSync(dir);
  writeFileSync(path.join(dir, "c1.jefe"), "jefe=trama-1\njefe_id=sid-1\n");
  writeFileSync(path.join(dir, "c2.corrida"), "proyecto=demo\njefe=\njefe_id=\n");
  const fila = (id: string, r: readonly string[]) => [ISO(AHORA), id, "demo", `pa/demo/${id}`, "main", r[0], r[1], "1", "0", "integrada"].join("\t");
  writeFileSync(path.join(m.o.paState, "integradas.tsv"), `cabecera\n${fila("c1", conJefe)}\n${fila("c2", sinJefe)}\n`);
  await anotar(m.o.paState, { ts: AHORA, corrida: "c3", proyecto: "demo", jefe: "trama-3", jefeId: "sid-3", commits: [anotado[1]], asuntos: ["anotado"], tipo: "seguridad", frase: "cerrado el acceso" });
  appendFileSync(path.join(m.o.paState, "registro-cambios", "2026-12.jsonl"), "{roto\n");

  const c = (await m.reg.cambios("DEMO"))!;
  assert.deepEqual(
    c.cambios.map((x) => [x.asunto, x.chat?.nombre ?? null, x.corrida, x.tipo, x.frase]),
    [
      ["anotado", "trama-3", "c3", "seguridad", "cerrado el acceso"],
      ["sin jefe", null, "c2", null, null],
      ["con jefe", "trama-1", "c1", null, null],
      ["a mano", null, null, null, null],
    ],
  );
  assert.equal(await m.reg.cambios("nada"), null);
  assert.deepEqual((await m.reg.delChat("sid-3")).map((x) => [x.corrida, x.tipo, x.commits, x.revertido]), [["c3", "seguridad", 1, false]]);
  assert.deepEqual(await m.reg.delChat(""), []);
  const r = await m.reg.leer({ esperar: true });
  assert.equal(r.proyectos[0]!.tipos7.seguridad, 1);
  appendFileSync(path.join(m.o.paState, "integradas.tsv"), [ISO(AHORA), "c3", "demo", "r", "main", "a", "b", "1", "0", "revertida"].join("\t") + "\n");
  assert.equal((await m.reg.delChat("sid-3"))[0]!.revertido, true);
});

testPosix("pa --integrar anota el chat, los commits y el renglón CAMBIO; pa --registro y tablero ficha lo cuentan", async () => {
  const raiz = path.join(TMP, "integra");
  const d = repo(path.join(raiz, "demo"), [{ asunto: "inicio", ts: Date.now() - 40 * DIA }]);
  git(d, "checkout", "-qf", "main");
  git(d, "config", "user.email", "a@b");
  git(d, "config", "user.name", "x");
  const registry = path.join(raiz, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: d, estado: "activo" }] }));
  const env = { HOME: raiz, PA_STATE: path.join(raiz, "estado"), HILOS_STATE: path.join(raiz, "hilos"), PROYECTOS_REGISTRY: registry, PATH: process.env.PATH ?? "", TRAMA_EMPUJE: path.join(raiz, "no-hay.json"), TRAMA_PACMAN_LOG: path.join(raiz, "no-hay.log") };
  let out = "";
  let err = "";
  const pa = prologo([], env, { out: (s) => (out += s), err: (s) => (err += s) });
  const x = fijarProyecto(pa, "demo", d);
  const corrida = (id: string, resultado: string) => {
    const base = git(d, "rev-parse", "HEAD");
    git(d, "checkout", "-q", "-b", `pa/demo/${id}`);
    writeFileSync(path.join(d, `${id}.txt`), "x\n");
    git(d, "add", `${id}.txt`);
    git(d, "commit", "-q", "-m", `trabajo ${id}`);
    git(d, "checkout", "-q", "main");
    mkdirSync(x.dir, { recursive: true });
    writeFileSync(path.join(x.dir, `${id}.corrida`), `ruta_trabajo=${d}\nrama=pa/demo/${id}\nbase=${base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\njefe=demo-1\njefe_id=sid-9\n`);
    writeFileSync(path.join(x.dir, `${id}.json`), JSON.stringify({ result: resultado }));
  };
  corrida("20261110-100000-1", "RESULTADO: ok\nCAMBIO: arreglo — ya no pierde el texto");
  assert.equal(await cmdIntegrar(x, "20261110-100000-1"), 0, err);
  corrida("20261110-100000-2", "RESULTADO: ok, sin renglón");
  assert.equal(await cmdIntegrar(x, "20261110-100000-2"), 0, err);

  const reg = crearRegistro({ registry, paState: env.PA_STATE, hilosState: env.HILOS_STATE, pacman: null, casa: raiz });
  assert.deepEqual(
    (await reg.delChat("sid-9")).map((r) => [r.corrida.slice(-1), r.tipo, r.frase, r.asuntos, r.proyecto]),
    [
      ["2", null, null, ["trabajo 20261110-100000-2"], "demo"],
      ["1", "arreglo", "ya no pierde el texto", ["trabajo 20261110-100000-1"], "demo"],
    ],
  );

  out = "";
  assert.equal(await cmdRegistro(pa, []), 0, err);
  assert.match(out, /demo: 2 · tranquilo/);
  assert.ok(out.trimEnd().split("\n").length <= RENGLONES_MAX);
  out = "";
  assert.equal(await cmdRegistro(pa, ["demo"]), 0, err);
  assert.match(out, /\[arreglo\] trabajo 20261110-100000-1 · demo-1/);
  out = "";
  assert.equal(await cmdRegistro(pa, ["--json", "--dias", "30"]), 0, err);
  assert.equal((JSON.parse(out) as { version: number }).version, 1);
  assert.equal(await cmdRegistro(pa, ["--dias", "0"]), 2);
  assert.equal(await cmdRegistro(pa, ["otro"]), 1);

  let ficha = "";
  const entorno = { ...env, TABLERO_DIR: path.join(raiz, "tablero"), TABLERO_VISTA: path.join(raiz, "tablero", "vista.json"), USERPROFILE: raiz, TRAMA_DUENO: "Ana" };
  assert.equal(await tablero(["ficha", "demo"], entorno, { out: (s) => void (ficha += s), err: () => {} }), 0);
  assert.match(ficha, /^esta semana: 2 cambios, lo último: trabajo 20261110-100000-2$/m);
});

test("el ejemplo del contrato (tests/datos/registro-ejemplo.json) tiene la forma que arma el módulo", async () => {
  const ej = JSON.parse(readFileSync(path.join(import.meta.dirname, "datos", "registro-ejemplo.json"), "utf8"));
  const d = repo(path.join(TMP, `r${++n}`, "e"), [{ asunto: "uno", hace: 1 }]);
  const m = maquina([{ name: "e", path: d }]);
  writeFileSync(m.o.pacman!, "");
  const r = await m.reg.leer({ esperar: true });
  const claves = (o: object) => Object.keys(o).sort();
  for (const k of ["registro", "cambios", "delChat"]) assert.ok(ej[k], k);
  assert.deepEqual(claves(ej.registro), claves(r));
  assert.deepEqual(claves(ej.registro.proyectos[0]), claves(r.proyectos[0]!));
  assert.deepEqual(claves(ej.registro.total), claves(r.total));
  assert.deepEqual(claves(ej.registro.fuera), claves(r.fuera));
  assert.deepEqual(claves(ej.registro.total.tipos7), [...TIPOS_CAMBIO, "sinTipo"].sort());
  assert.deepEqual(claves(ej.cambios.cambios[0]), claves((await m.reg.cambios("e"))!.cambios[0]!));
});
