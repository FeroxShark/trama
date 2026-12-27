// `pa <proyecto> --no-integrar <id> "<motivo>"` (cli/pa/freno.ts, cmdNoIntegrar en ramas.ts) y el candado que toma todo --integrar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { gestion } from "../electron/cli/pa/gestion.ts";
import { fijarProyecto, lockDePuesto, PUESTO_INTEGRAR, wtDePuesto } from "../electron/cli/pa/ramas-base.ts";
import { probar, tomar } from "../electron/cli/base/lock.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const ID = "20261222-010000-1";
const ID2 = "20261222-020000-2";
const RAMA = `pa/demo/${ID}`;

/** Un repo con una rama de un worker; `enPuesto`: checkouteada en su worktree, como queda la de uno que terminó. */
function armar(o: { enPuesto?: boolean; tests?: string } = {}) {
  const raiz = carpetaTemporal("pa-no-integrar-");
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta);
  const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-C", cwd, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" }).stdout.trim();
  git(ruta, "init", "-q", "-b", "main");
  git(ruta, "commit", "-q", "--allow-empty", "-m", "init");
  writeFileSync(path.join(raiz, "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: ruta, ...(o.tests ? { tests: o.tests } : {}) }] }));
  let out = "";
  const env: Env = {
    HOME: raiz, USERPROFILE: raiz, PATH: process.env.PATH, PA_STATE: path.join(raiz, "estado"), PROYECTOS_REGISTRY: path.join(raiz, "registry.json"),
    TRAMA_EMPUJE: path.join(raiz, "no-hay.json"), PA_JEFE: "lider-uno", PA_JEFE_ID: "", PA_INTEGRAR_ESPERA_S: "0", PA_TESTS_AISLAR: "0",
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec } : {}),
  };
  const pa = prologo([], env, { out: (s) => (out += s), err: (s) => (out += s) });
  const x = fijarProyecto(pa, "demo", ruta);
  const base = git(ruta, "rev-parse", "HEAD");
  const wt = wtDePuesto(x, "1");
  mkdirSync(path.dirname(wt), { recursive: true });
  git(ruta, "worktree", "add", "-q", "-b", RAMA, wt, base);
  writeFileSync(path.join(wt, "a.txt"), "x\n");
  git(wt, "add", "a.txt");
  git(wt, "commit", "-q", "-m", "trabajo");
  if (!o.enPuesto) git(wt, "checkout", "-q", "--detach");
  const corrida = (id: string, origen = "") => writeFileSync(path.join(x.dir, `${id}.corrida`), `ruta_trabajo=${wt}\nrama=${RAMA}\nbase=${base}\nproyecto=demo\norigen=${origen}\nleer=0\npuesto=1\n`);
  corrida(ID);
  const correr = async (...a: string[]) => {
    out = "";
    const rc = await gestion(pa, ["demo", ...a]);
    return { rc, dijo: out };
  };
  /** El `pa` de verdad (cli/pa.ts), en otro proceso: el parseo y la política también. */
  const pelado = (...a: string[]) => {
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, "..", "electron", "cli", "pa.ts"), ...a], { encoding: "utf8", env: { ...env, PA_SIN_SLICE: "1" } as NodeJS.ProcessEnv, windowsHide: true });
    return { rc: r.status, dijo: r.stdout + r.stderr };
  };
  return { x, pa, pelado, corrida, correr, freno: path.join(x.dir, `${ID}.no-integrar`), entro: () => git(ruta, "log", "--format=%s", "main").includes("trabajo") };
}

test("--no-integrar frena --integrar (74, con el motivo) y --sacar lo deshace", async () => {
  const s = armar();
  assert.equal((await s.correr("--no-integrar", ID, "la auditoría la rechazó")).rc, 0);
  const r = await s.correr("--integrar", ID);
  assert.equal(r.rc, 74, r.dijo);
  assert.match(r.dijo, /frenada a mano por lider-uno .*: la auditoría la rechazó\n.*--no-integrar 20261222-010000-1 --sacar/);
  assert.equal(s.entro(), false);
  assert.match((await s.correr("--ramas")).dijo, /1 commit\(s\) sin integrar {2}trabajo {2}\(FRENADA, no integrar: la auditoría la rechazó\. Sacar el freno: /);

  assert.equal((await s.correr("--no-integrar", ID, "--sacar")).rc, 0);
  assert.match((await s.correr("--ramas")).dijo, /\(integrar: pa demo --integrar 20261222-010000-1\)/);
  const i = await s.correr("--integrar", ID);
  assert.equal(i.rc, 0, i.dijo);
  assert.equal(s.entro(), true);
});

test("el freno es de la rama: alcanza a una corrida más nueva, y se saca desde cualquiera de las dos", async () => {
  const s = armar();
  await s.correr("--no-integrar", ID, "no va");
  s.corrida(ID2, ID);
  assert.equal((await s.correr("--integrar", ID2)).rc, 74);
  // frenarla de nuevo desde la otra corrida cambia el motivo, no suma un segundo freno
  await s.correr("--no-integrar", ID2, "sigue sin ir");
  assert.match((await s.correr("--integrar", ID)).dijo, /sigue sin ir/);
  assert.equal((await s.correr("--no-integrar", ID, "--sacar")).rc, 0);
  assert.equal((await s.correr("--integrar", ID)).rc, 0);
});

test("--no-integrar: sin motivo o con --sacar y motivo es error de uso (2); sin rama o sin freno, 1", async () => {
  const s = armar();
  assert.equal((await s.correr("--no-integrar", ID)).rc, 2);
  assert.equal((await s.correr("--no-integrar", ID, "--sacar", "x")).rc, 2);
  assert.equal((await s.correr("--no-integrar", "../x", "motivo")).rc, 2);
  assert.equal((await s.correr("--no-integrar", ID2, "motivo")).rc, 1);
  assert.equal((await s.correr("--no-integrar", ID, "--sacar")).rc, 1);
});

test("descartar la rama se lleva su freno", async () => {
  const s = armar();
  await s.correr("--no-integrar", ID, "no va");
  assert.equal(existsSync(s.freno), true);
  assert.equal((await s.correr("--descartar", ID)).rc, 0);
  assert.equal(existsSync(s.freno), false);
});

test("si la frenan mientras corren los tests, no entra", async () => {
  const s = armar({ enPuesto: true, tests: "node frenar.mjs" });
  // los tests del proyecto son el momento justo: corren con la integración ya empezada
  const wt = wtDePuesto(s.x, "1");
  writeFileSync(path.join(wt, "frenar.mjs"), `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(s.freno)}, "rama=${RAMA}\\nmotivo=tarde\\n");\n`);
  for (const a of [["add", "frenar.mjs"], ["commit", "-q", "-m", "tests"]]) spawnSync("git", ["-C", wt, "-c", "user.email=a@b", "-c", "user.name=x", ...a]);
  const r = await s.correr("--integrar", ID, "--tests");
  assert.equal(r.rc, 74, r.dijo);
  assert.match(r.dijo, /tests verdes/);
  assert.equal(s.entro(), false);
  // y no deja ningún candado tomado
  assert.equal(await probar(lockDePuesto(s.x, PUESTO_INTEGRAR), { plat: s.pa.plat, env: s.pa.env }), false);
});

test("con otra integración corriendo, la de una rama que está en su worktree también espera (75) y no toca main", async () => {
  const s = armar({ enPuesto: true });
  const l = await tomar(lockDePuesto(s.x, PUESTO_INTEGRAR), { plat: s.pa.plat, env: s.pa.env });
  assert.ok(l);
  const r = await s.correr("--integrar", ID);
  assert.equal(r.rc, 75, r.dijo);
  assert.equal(s.entro(), false);
  await l.liberar();
  assert.equal((await s.correr("--integrar", ID)).rc, 0);
  assert.equal(await probar(lockDePuesto(s.x, PUESTO_INTEGRAR), { plat: s.pa.plat, env: s.pa.env }), false, "suelta el candado al terminar");
});

test("desde la línea de comandos: frena, --integrar se niega, --sacar lo deshace; no se mezcla con otra acción", () => {
  const s = armar();
  const f = s.pelado("demo", "--no-integrar", ID, "la rechazó la auditoría, no va");
  assert.equal(f.rc, 0, f.dijo);
  assert.match(f.dijo, /^pa: frenada pa\/demo\/20261222-010000-1 de 'demo'/);
  const i = s.pelado("demo", "--integrar", ID);
  assert.equal(i.rc, 74, i.dijo);
  assert.match(i.dijo, /la rechazó la auditoría, no va/);
  assert.equal(s.pelado("demo", "--no-integrar", ID, "--integrar", ID).rc, 2);
  assert.equal(s.pelado("demo", "--sacar", "x").rc, 2);
  const q = s.pelado("demo", "--no-integrar", ID, "--sacar");
  assert.equal(q.rc, 0, q.dijo);
  assert.equal(s.entro(), false);
});
