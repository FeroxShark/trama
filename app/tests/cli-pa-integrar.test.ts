// cli/pa/ramas.ts: --integrar y la búsqueda de repos-empujar.
//  · --integrar no compite con los workers: si la rama no está checkouteada en ningún worktree, rebasea en el PUESTO RESERVADO
//    de integrar (`<slug>@integrar`), que tiene su propio candado (dos --integrar no se pisan).
//  · repos-empujar no es del repo (vive en ~/.local/bin): si el motor no la trae, se busca en el PATH antes de avisar que falta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prologo, type Env, type Pa } from "../electron/cli/pa/entorno.ts";
import { cmdDescartar, cmdIntegrar, cmdNoIntegrar, cmdRamas, cmdRamasPodar, correrTests, empujarMain, planDeTests, rutaEmpujar } from "../electron/cli/pa/ramas.ts";
import { fijarProyecto, lockDePuesto, PUESTO_INTEGRAR, wtDePuesto, type Proy } from "../electron/cli/pa/ramas-base.ts";
import { puestoDeRuta, type Proyecto } from "../electron/cli/pa/worktrees.ts";
import { probar, tomar, type Lock } from "../electron/cli/base/lock.ts";
import { testPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const ID = "20261110-100000-1";

function armar(extra: Env = {}) {
  const raiz = carpetaTemporal("pa-integrar-");
  const state = path.join(raiz, "estado");
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", ruta, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.email", "a@b");
  git("config", "user.name", "x");
  // Como `pa` (entornoGit): si no, en una máquina con `autocrlf=true` el git de la prueba escribe CRLF y `pa` lo ve como un cambio sin commitear.
  git("config", "core.autocrlf", "false");
  git("commit", "-q", "--allow-empty", "-m", "init");
  let err = "";
  let out = "";
  const env: Env = {
    HOME: raiz,
    PA_STATE: state,
    PROYECTOS_REGISTRY: path.join(raiz, "registry.json"),
    PATH: process.env.PATH ?? "",
    // sin configuración de empuje: el empuje no hace nada (nada de ~/.config/trama/empuje.json de la máquina)
    TRAMA_EMPUJE: path.join(raiz, "no-hay-empuje.json"),
    ...extra,
  };
  const pa = prologo([], env, { out: (s) => (out += s), err: (s) => (err += s) });
  const x = fijarProyecto(pa, "demo", ruta);
  return { raiz, state, ruta, pa, x, git, err: () => err, out: () => out };
}

/** Una rama con un commit y su `.corrida` (como la de un worker que ya terminó). */
function corrida(s: ReturnType<typeof armar>, id = ID) {
  const base = s.git("rev-parse", "HEAD").stdout.trim();
  s.git("checkout", "-q", "-b", `pa/demo/${id}`);
  writeFileSync(path.join(s.ruta, "a.txt"), "x\n");
  s.git("add", "-A");
  s.git("commit", "-q", "-m", "trabajo");
  s.git("checkout", "-q", "main");
  mkdirSync(s.x.dir, { recursive: true });
  writeFileSync(path.join(s.x.dir, `${id}.corrida`), `ruta_trabajo=${s.ruta}\nrama=pa/demo/${id}\nbase=${base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  return base;
}

/** Un `pa` con el motor vacío (sin repos-empujar) y otro PATH. */
function paConPath(s: ReturnType<typeof armar>, bin: string, extra: Env = {}) {
  const env: Env = { ...s.pa.env, PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`, ...extra };
  return { ...s.pa, bin: path.join(s.raiz, "motor-vacio"), env };
}

test("integrar: con los 3 puestos ocupados por workers, integra igual (puesto reservado de integrar)", async () => {
  const s = armar();
  corrida(s);
  // los tres puestos tomados por workers vivos
  const locks: Lock[] = [];
  for (const k of ["1", "2", "3"]) {
    const l = await tomar(lockDePuesto(s.x, k), { plat: s.pa.plat, env: s.pa.env });
    assert.ok(l, `no se pudo tomar el puesto ${k}`);
    locks.push(l);
  }
  try {
    const rc = await cmdIntegrar(s.x, ID);
    assert.equal(rc, 0, s.err());
    // la rama entró a main
    assert.match(s.git("log", "--oneline", "main").stdout, /trabajo/);
    // y se rebaseó en el puesto reservado, no en uno de los workers
    assert.equal(existsSync(path.join(s.state, "worktrees", `demo@${PUESTO_INTEGRAR}`)), true);
    // los puestos de los workers siguen tomados por sus workers (integrar no los tocó)
    for (const k of ["1", "2", "3"]) assert.equal(await probar(lockDePuesto(s.x, k), { plat: s.pa.plat, env: s.pa.env }), true, `el puesto ${k} se soltó`);
  } finally {
    for (const l of locks) await l.liberar();
  }
});

test("integrar: dos --integrar no se pisan (el candado del puesto de integrar)", async () => {
  const s = armar({ PA_INTEGRAR_ESPERA_S: "1" });
  corrida(s);
  const l = await tomar(lockDePuesto(s.x, PUESTO_INTEGRAR), { plat: s.pa.plat, env: s.pa.env });
  assert.ok(l);
  try {
    const rc = await cmdIntegrar(s.x, ID);
    assert.equal(rc, 75);
    assert.match(s.err(), /otro --integrar de 'demo' está usando el puesto de integrar/);
    // no entró nada a main
    assert.doesNotMatch(s.git("log", "--oneline", "main").stdout, /trabajo/);
  } finally {
    await l.liberar();
  }
});

test("integrar: con el puesto de integrar libre, dos integraciones seguidas entran (la segunda ya está integrada)", async () => {
  const s = armar();
  corrida(s);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.match(s.git("log", "--oneline", "main").stdout, /trabajo/);
});

/** Corrida en su worktree de puesto (como un worker real: la rama queda checkouteada ahí). */
function corridaEnWorktree(s: ReturnType<typeof armar>, id = ID, puesto = "1", conHilo = true) {
  const base = s.git("rev-parse", "HEAD").stdout.trim();
  const wt = wtDePuesto(s.x, puesto);
  mkdirSync(path.dirname(wt), { recursive: true });
  const rama = `pa/demo/${id}`;
  if (existsSync(path.join(wt, ".git"))) {
    spawnSync("git", ["-C", wt, "checkout", "-qB", rama, base], { encoding: "utf8" });
  } else {
    s.git("worktree", "add", "-q", "-b", rama, wt, base);
  }
  const gitWt = (...a: string[]) => spawnSync("git", ["-C", wt, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  writeFileSync(path.join(wt, "a.txt"), `v1-${id}\n`);
  gitWt("add", "a.txt");
  gitWt("commit", "-q", "-m", `trabajo-${id}`);
  mkdirSync(s.x.dir, { recursive: true });
  writeFileSync(path.join(s.x.dir, `${id}.corrida`), `ruta_trabajo=${wt}\nrama=${rama}\nbase=${base}\nproyecto=demo\norigen=\nleer=0\npuesto=${puesto}\n`);
  if (conHilo) writeFileSync(path.join(s.x.dir, `${id}.hilo`), `proyecto=demo\nruta_trabajo=${wt}\nrama=${rama}\npuesto=${puesto}\n`);
  return { wt, base, rama, gitWt };
}

test("integrar: tras integrar, un commit nuevo en el worktree detached (--seguir) entra a main; sin commits nuevos dice «ya integrada»", async () => {
  const s = armar();
  const { wt, gitWt } = corridaEnWorktree(s, ID, "1", true);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.equal(gitWt("rev-parse", "--abbrev-ref", "HEAD").stdout.trim(), "HEAD", "el worktree quedó detached tras integrar");
  // --seguir deja un commit nuevo sobre ese HEAD suelto
  writeFileSync(path.join(wt, "a.txt"), "v2-seguir\n");
  gitWt("add", "a.txt");
  gitWt("commit", "-q", "-m", "ajuste-seguir");

  const antesOut = s.out().length;
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  const salida2 = s.out().slice(antesOut);
  assert.doesNotMatch(salida2, /ya integrada/);
  assert.match(salida2, /integrada pa\/demo\//);
  assert.match(s.git("log", "--oneline", "main").stdout, /ajuste-seguir/);
  assert.equal(readFileSync(path.join(s.ruta, "a.txt"), "utf8"), "v2-seguir\n");

  // sin commits nuevos vuelve a decir «ya integrada»
  const antesOut3 = s.out().length;
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.match(s.out().slice(antesOut3), /ya integrada/);
});

test("integrar: tras integrar y avanzar main, un commit nuevo en worktree detached (sin .hilo) se rebasea y entra por ff-only", async () => {
  const s = armar();
  const { wt, gitWt } = corridaEnWorktree(s, ID, "1", false);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());

  // main avanza con otro cambio
  writeFileSync(path.join(s.ruta, "otro.txt"), "main\n");
  s.git("add", "otro.txt");
  s.git("commit", "-q", "-m", "avance-main");

  // el worktree quedó detached en el commit anterior y recibe un commit nuevo
  writeFileSync(path.join(wt, "seguimiento.txt"), "nuevo\n");
  gitWt("add", "seguimiento.txt");
  gitWt("commit", "-q", "-m", "seguir-sobre-viejo");

  const antesOut = s.out().length;
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.doesNotMatch(s.out().slice(antesOut), /ya integrada/);
  const log = s.git("log", "--oneline", "main").stdout;
  assert.match(log, /avance-main/);
  assert.match(log, /seguir-sobre-viejo/);
  assert.equal(readFileSync(path.join(s.ruta, "seguimiento.txt"), "utf8"), "nuevo\n");
  assert.equal(readFileSync(path.join(s.ruta, "otro.txt"), "utf8"), "main\n");

  // sin commits nuevos dice «ya integrada»
  const antesOut2 = s.out().length;
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.match(s.out().slice(antesOut2), /ya integrada/);
});

test("integrar: tras integrar, si la rama vuelve a tener commits nuevos en el worktree los integra en vez de decir «ya integrada»", async () => {
  const s = armar();
  const { wt, rama, gitWt } = corridaEnWorktree(s, ID, "1", true);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());

  gitWt("checkout", "-q", "-b", rama);
  writeFileSync(path.join(wt, "rama2.txt"), "en-rama\n");
  gitWt("add", "rama2.txt");
  gitWt("commit", "-q", "-m", "commit-en-rama");

  const antesOut = s.out().length;
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.doesNotMatch(s.out().slice(antesOut), /ya integrada/);
  assert.match(s.git("log", "--oneline", "main").stdout, /commit-en-rama/);
  assert.equal(s.git("rev-parse", "-q", "--verify", `refs/heads/${rama}`).status, 1, "la rama se borra tras integrar");
});

test("integrar: no trae un commit detached que otra corrida dejó al descartarse en el mismo puesto", async () => {
  const s = armar();
  const ID2 = "20261110-100500-2";
  corridaEnWorktree(s, ID, "1", true);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());

  // otra corrida usa el mismo puesto 1 y se descarta (queda detached en su commit descartado)
  corridaEnWorktree(s, ID2, "1", true);
  assert.equal(await cmdDescartar(s.x, ID2), 0, s.err());

  const antesOut = s.out().length;
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.match(s.out().slice(antesOut), /ya integrada/);
  assert.doesNotMatch(s.git("log", "--oneline", "main").stdout, new RegExp(`trabajo-${ID2}`));
});

test("--ramas sólo lista: una rama ya integrada sigue existiendo después; la borra --ramas-podar", async () => {
  const s = armar();
  corrida(s);
  const rama = `pa/demo/${ID}`;
  const existe = () => s.git("rev-parse", "-q", "--verify", `refs/heads/${rama}`).status === 0;
  s.git("merge", "-q", "--ff-only", rama); // integrada a mano: nadie borró la rama
  assert.equal(await cmdRamas(s.x), 0, s.err());
  assert.equal(existe(), true, "--ramas no borra la rama integrada");
  assert.equal(existsSync(path.join(s.x.dir, `${ID}.corrida`)), true, "ni su .corrida");
  assert.match(s.out(), /no tiene ramas sin integrar/);
  assert.match(s.out(), new RegExp(`ya enteras en el tree principal; se borran con pa 'demo' --ramas-podar: ${ID}\\n`));

  assert.equal(await cmdRamasPodar(s.x), 0, s.err());
  assert.equal(existe(), false, "--ramas-podar sí");
  assert.match(s.out(), /borré pa\/demo\/.*: ya estaba entera en el tree principal/);
  assert.equal(await cmdRamasPodar(s.x), 0);
  assert.match(s.out(), /no tiene ramas para podar/);
});

/** Un proyecto con `tests` = `cd app && npm test`; cada script anota su nombre (y la base que recibe) en `corrio`. */
function conScripts(nombres: string[], tests = "cd app && npm test") {
  const s = armar();
  const corrio = path.join(s.raiz, "corrio.txt");
  mkdirSync(path.join(s.ruta, "app"), { recursive: true });
  const scripts = Object.fromEntries(nombres.map((n) => [n, `node anotar.mjs ${n}`]));
  writeFileSync(path.join(s.ruta, "app", "package.json"), JSON.stringify({ name: "demo", scripts }));
  // check:rapido falla si la rama agrega una línea con PROHIBIDO
  writeFileSync(
    path.join(s.ruta, "app", "anotar.mjs"),
    `import { appendFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const n = process.argv[2];
appendFileSync(${JSON.stringify(corrio)}, n + " " + (process.env.PA_INTEGRAR_BASE ?? "") + "\\n");
if (n === "check:rapido" && /^[+].*PROHIBIDO/m.test(execFileSync("git", ["diff", process.env.PA_INTEGRAR_BASE], { encoding: "utf8" }))) {
  console.log("nombre propio en a.txt");
  process.exit(1);
}
`,
  );
  s.git("add", "-A");
  s.git("commit", "-q", "-m", "base");
  writeFileSync(path.join(s.raiz, "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: s.ruta, tests }] }));
  return { s, corrio: () => (existsSync(corrio) ? readFileSync(corrio, "utf8").trim().split("\n") : []) };
}

testPosix("integrar --tests: con check:changed corre sólo lo que tocó la rama, contra main; --tests-completos corre la suite entera", async () => {
  const a = conScripts(["test", "check:changed", "check:rapido"]);
  const base = corrida(a.s);
  assert.equal(await cmdIntegrar(a.s.x, ID, { tests: true }), 0, a.s.err());
  assert.deepEqual(a.corrio(), [`check:rapido ${base}`, `check:changed ${base}`]);
  assert.match(a.s.out(), /tests verdes \(cd app && npm run -s check:changed\)/);

  const b = conScripts(["test", "check:changed"]);
  const baseB = corrida(b.s);
  assert.equal(await cmdIntegrar(b.s.x, ID, { tests: true, completos: true }), 0, b.s.err());
  assert.deepEqual(b.corrio(), [`test ${baseB}`]);
  assert.match(b.s.out(), /tests verdes \(cd app && npm test\)/);
});

testPosix("integrar --tests: los chequeos rápidos frenan antes de los tests, con su mensaje, y main no se toca", async () => {
  const { s, corrio } = conScripts(["test", "check:changed", "check:rapido"]);
  corrida(s);
  s.git("checkout", "-q", `pa/demo/${ID}`);
  writeFileSync(path.join(s.ruta, "a.txt"), "PROHIBIDO\n");
  s.git("commit", "-qam", "nombre propio");
  s.git("checkout", "-q", "main");
  assert.equal(await cmdIntegrar(s.x, ID, { tests: true }), 93);
  assert.equal(corrio().length, 1, "no llegó a correr ningún test");
  assert.match(s.err(), /NO integro: los chequeos rápidos de 'demo' \(cd app && npm run -s check:rapido\) frenaron pa\/demo\/.* antes de correr los tests/);
  assert.match(s.err(), /nombre propio en a\.txt/);
  assert.doesNotMatch(s.err(), /dieron rojo/);
  assert.doesNotMatch(s.git("log", "--oneline", "main").stdout, /trabajo/);
});

test("planDeTests: si no se sabe qué corresponde, el `tests` del registry entero", () => {
  const { s } = conScripts(["test", "check:changed", "check:rapido"]);
  const { s: sin } = conScripts(["test"]);
  const entero = (tests: string) => ({ rapido: "", tests });
  assert.deepEqual(planDeTests(sin.ruta, "cd app && npm test"), entero("cd app && npm test"), "sin check:changed");
  assert.deepEqual(planDeTests(s.ruta, "npm test"), entero("npm test"), "sin package.json en la raíz");
  for (const otro of ["cd app && npm test && cd ../windows && npm test", "pytest -q", "cd app && npm test -- --algo"]) assert.deepEqual(planDeTests(s.ruta, otro), entero(otro));
  assert.deepEqual(planDeTests(s.ruta, "cd app && npm run test"), { rapido: "cd app && npm run -s check:rapido", tests: "cd app && npm run -s check:changed" });
});

test("integrar: recompila dist-electron sólo si la rama toca lo que entra en ese build", async () => {
  const con = async (archivo: string) => {
    const s = armar();
    const marca = path.join(s.raiz, "recompilo.txt");
    mkdirSync(path.join(s.ruta, "app", "scripts"), { recursive: true });
    mkdirSync(path.join(s.ruta, "app", "electron"), { recursive: true });
    writeFileSync(path.join(s.ruta, "app", "tsconfig.electron.json"), "{}\n");
    writeFileSync(path.join(s.ruta, "app", "scripts", "asegurar-cli.mjs"), `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marca)}, "sí");\n`);
    s.git("add", "-A");
    s.git("commit", "-q", "-m", "base");
    corrida(s);
    s.git("checkout", "-q", `pa/demo/${ID}`);
    mkdirSync(path.dirname(path.join(s.ruta, archivo)), { recursive: true });
    writeFileSync(path.join(s.ruta, archivo), "x\n");
    s.git("add", "-A");
    s.git("commit", "-q", "-m", "más");
    s.git("checkout", "-q", "main");
    assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
    return existsSync(marca);
  };
  assert.equal(await con("app/estilos.css"), false, "la rama no toca electron/");
  assert.equal(await con("app/electron/nuevo.ts"), true);
});

test("repos-empujar: si el motor no la tiene, se busca en el PATH", () => {
  const s = armar();
  const bin = path.join(s.raiz, "bin");
  mkdirSync(bin, { recursive: true });
  const falso = path.join(bin, s.pa.plat === "win32" ? "repos-empujar.cmd" : "repos-empujar");
  writeFileSync(falso, "echo falso\n");
  if (s.pa.plat !== "win32") chmodSync(falso, 0o755);
  const pa = paConPath(s, bin);
  // Windows: el PATH no distingue mayúsculas (puede volver «.CMD» por PATHEXT)
  const enc = rutaEmpujar(pa);
  assert.equal(s.pa.plat === "win32" ? enc?.toLowerCase() : enc, s.pa.plat === "win32" ? falso.toLowerCase() : falso);
  // PA_EMPUJAR gana sobre todo
  assert.equal(rutaEmpujar({ ...pa, env: { ...pa.env, PA_EMPUJAR: "/opt/otro/repos-empujar" } }), "/opt/otro/repos-empujar");
  // y la del motor, si está, gana sobre el PATH (el motor la trae sin extensión: en Windows no hay una del motor)
  if (s.pa.plat === "win32") return;
  const motor = path.join(s.raiz, "motor-bin");
  mkdirSync(motor, { recursive: true });
  const delMotor = path.join(motor, "repos-empujar");
  writeFileSync(delMotor, "echo motor\n");
  chmodSync(delMotor, 0o755);
  assert.equal(rutaEmpujar({ ...pa, bin: motor }), delMotor);
});

testPosix("empujar: con la herramienta en el PATH, main se empuja y no avisa que falta", async () => {
  const s = armar();
  const bin = path.join(s.raiz, "bin");
  mkdirSync(bin, { recursive: true });
  const marca = path.join(s.raiz, "empujado.txt");
  writeFileSync(path.join(bin, "repos-empujar"), `#!/bin/sh\necho "$@" >> "${marca}"\n`);
  chmodSync(path.join(bin, "repos-empujar"), 0o755);
  s.git("remote", "add", "origin", s.raiz);
  writeFileSync(path.join(s.raiz, "empuje.json"), JSON.stringify({ remotos: ["origin"], etiqueta: "Remoto" }));
  const pa = paConPath(s, bin, { TRAMA_EMPUJE: path.join(s.raiz, "empuje.json") });
  const x: Proy = { ...s.x, pa };
  await empujarMain(x, s.ruta);
  assert.doesNotMatch(s.err(), /no encuentro repos-empujar/);
  assert.match(readFileSync(marca, "utf8"), /--repo .*--tope 10/);
});

testPosix("correrTests: un test que ignora TERM se corta con KILL tras PA_TESTS_KILL_S y sale 124 acotado, no cuelga la integración (B091)", async () => {
  const raiz = carpetaTemporal("pa-tests-kill-");
  const log = path.join(raiz, "tests.log");
  const env: Env = { PATH: process.env.PATH ?? "", PA_TESTS_KILL_S: "0.2" };
  const t0 = Date.now();
  const rc = await correrTests("trap '' TERM; echo arrancó; while :; do sleep 1; done", raiz, log, 0.2, env, "linux");
  assert.equal(rc, 124);
  assert.ok(Date.now() - t0 < 8000, "el cierre está acotado");
  assert.match(readFileSync(log, "utf8"), /arrancó/);
  assert.equal(await correrTests("exit 3", raiz, log, 5, env, "linux"), 3, "sin vencer, el rc del test");
});

test("integrar en Windows: reconoce los puestos aunque Git liste la ruta larga y el estado use un alias 8.3", () => {
  const state = "C:\\Users\\RUNNER~1\\estado";
  const pa = { plat: "win32", state, env: { PA_STATE: state }, home: "C:\\Users\\RUNNER~1" } as Pa;
  const x = { pa, slug: "demo" } as Proyecto;
  const real = (r: string) => r.replace(/\\RUNNER~1(?=\\)/i, "\\runneradmin");

  assert.equal(puestoDeRuta(x, "c:/Users/runneradmin/estado/worktrees/DEMO", real), "1");
  assert.equal(puestoDeRuta(x, "c:/Users/runneradmin/estado/worktrees/DEMO@2", real), "2");
  assert.equal(puestoDeRuta(x, "c:/Users/runneradmin/estado/worktrees/DEMO@INTEGRAR", real), "integrar");
  assert.equal(puestoDeRuta(x, "c:/Users/runneradmin/estado/worktrees-otro/demo", real), "aca");
  assert.equal(puestoDeRuta(x, "c:/Users/runneradmin/estado/worktrees/demo@2/ajeno", real), "aca");

  const local = path.win32.join(pa.home, "AppData", "Local");
  const corto = { ...x, pa: { ...pa, env: { LOCALAPPDATA: local } } };
  assert.equal(puestoDeRuta(corto, "c:/Users/runneradmin/AppData/Local/trama/wt/DEMO/2", real), "2");
});

/** El `.running` de un puesto con un hijo vivo y sin candado: murió el `pa` que lo lanzó y sigue su worker. */
function huerfanoVivo(s: ReturnType<typeof armar>, sufijo = "", id = "otra") {
  mkdirSync(s.state, { recursive: true });
  writeFileSync(path.join(s.state, `demo${sufijo}.running`), `id=${id}\npid=${process.pid}\npa_pid=999999999\n`);
}

for (const [donde, sufijo, mensaje] of [
  ["el puesto de la rama", "", /la está usando un worker en el puesto 1/],
  ["el tree principal", "@aca", /hay un worker --aca corriendo en el tree principal/],
] as const)
  test(`integrar: no toca ${donde} si su .running tiene un proceso vivo, aunque el candado esté libre`, async () => {
    const s = armar();
    const { wt, rama } = corridaEnWorktree(s);
    huerfanoVivo(s, sufijo);
    assert.equal(await cmdIntegrar(s.x, ID), 75, s.err());
    assert.match(s.err(), mensaje);
    assert.doesNotMatch(s.git("log", "--oneline", "main").stdout, /trabajo/);
    assert.equal(spawnSync("git", ["-C", wt, "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).stdout.trim(), rama);
  });

test("descartar: no toca el puesto si su .running tiene un proceso vivo, aunque el candado esté libre", async () => {
  const s = armar();
  const { wt, rama } = corridaEnWorktree(s);
  huerfanoVivo(s);
  assert.equal(await cmdDescartar(s.x, ID), 75, s.err());
  assert.match(s.err(), /la está usando un worker en el puesto 1/);
  assert.equal(spawnSync("git", ["-C", wt, "rev-parse", "--abbrev-ref", "HEAD"], { encoding: "utf8" }).stdout.trim(), rama);
  assert.equal(await probar(lockDePuesto(s.x, "1"), { plat: s.pa.plat, env: s.pa.env }), false, "soltó el candado");
});

test("integrar: el .running de la corrida propia no la frena", async () => {
  const s = armar();
  s.pa.env.PA_CORRIDA = ID; // la pone `pa` en su copia del entorno; quien llega con ella es un worker y no integra
  corridaEnWorktree(s);
  huerfanoVivo(s, "", ID);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
});

/** Una corrida cuyos restos terminaron en un parche: la rama está entera, menos eso. */
function conParche(s: ReturnType<typeof armar>) {
  const c = corridaEnWorktree(s, ID, "1", true);
  writeFileSync(path.join(c.wt, "olvidado.txt"), "me olvidé\n");
  c.gitWt("add", "-N", "olvidado.txt");
  const parche = path.join(s.x.dir, "rescates", "20261223-204155-x.patch");
  mkdirSync(path.dirname(parche), { recursive: true });
  c.gitWt("diff", "--binary", `--output=${parche}`, "HEAD");
  c.gitWt("reset", "-q", "--hard");
  c.gitWt("clean", "-fdq");
  c.gitWt("checkout", "-q", "--detach"); // el puesto ya lo tomó otra
  writeFileSync(path.join(s.x.dir, `${ID}.hilo`), `proyecto=demo\nrama=${c.rama}\nrescate=${parche}\n`);
  return { ...c, parche };
}

test("integrar: si lo que la corrida no commiteó quedó en un parche, frena con 86, dice dónde está y vale para la que siguió la rama", async () => {
  const s = armar();
  const { rama, parche, wt } = conParche(s);
  const ID2 = "20261110-120000-2";
  writeFileSync(path.join(s.x.dir, `${ID2}.corrida`), `ruta_trabajo=${wt}\nrama=${rama}\nbase=\nproyecto=demo\norigen=${ID}\nleer=0\npuesto=1\n`);
  for (const id of [ID, ID2]) {
    assert.equal(await cmdIntegrar(s.x, id), 86, s.err());
    assert.ok(s.err().includes(parche));
  }
  assert.match(s.err(), /--seguir --id 20261110-100000-1 '.*rescates.*'/);
  assert.doesNotMatch(s.git("log", "--oneline", "main").stdout, /trabajo/);
  // la persona dice que eso no hace falta
  assert.equal(await cmdNoIntegrar(s.x, ID, { sacar: true }), 0, s.err());
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.equal(existsSync(parche), true, "el parche no se borra");
});

test("integrar: cuando lo del parche ya está en la rama, entra sin pedir nada", async () => {
  const s = armar();
  const { rama, parche, gitWt } = conParche(s);
  gitWt("checkout", "-q", rama);
  assert.equal(gitWt("apply", "--index", parche).status, 0);
  gitWt("commit", "-q", "-m", "lo que faltaba");
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.err());
  assert.match(s.git("log", "--oneline", "main").stdout, /lo que faltaba/);
});
