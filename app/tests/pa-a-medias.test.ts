// El trabajo que un worker cortado deja a medias en su puesto (rebase, merge, choques, commits en HEAD suelto) no se pierde cuando
// otra corrida toma el puesto, y `--ramas` y `--descartar` no mienten. Repos inventados en una carpeta temporal.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { prologo, Salida, type Env } from "../electron/cli/pa/entorno.ts";
import { Admision } from "../electron/cli/pa/puestos.ts";
import { commitearHuerfano as huerfanoIntegrar, fijarProyecto, PUESTO_INTEGRAR, wtDePuesto } from "../electron/cli/pa/ramas-base.ts";
import { cmdDescartar, cmdIntegrar, cmdRamas } from "../electron/cli/pa/ramas.ts";
import { ramasSinIntegrar as ramasDelResultado } from "../electron/cli/pa/resultado.ts";
import { commitearCambiosDelWorker, commitearHuerfano as huerfanoLanzar, prepararWorktree, puestoParaRetomar, type Proyecto } from "../electron/cli/pa/worktrees.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raices: string[] = [];
after(() => raices.forEach((r) => rmSync(r, { recursive: true, force: true })));

const UNO = "20261110-100000-1";
const DOS = "20261110-110000-2";

function armar(extra: Env = {}) {
  const raiz = realpathSync(carpetaTemporal("pa-a-medias-"));
  raices.push(raiz);
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta);
  const nada = path.join(raiz, "sin-config");
  writeFileSync(nada, "");
  const base: Env = { HOME: raiz, USERPROFILE: raiz, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GIT_CONFIG_GLOBAL: nada, GIT_CONFIG_SYSTEM: nada };
  const en = (cwd: string, ...a: string[]) => {
    const r = spawnSync("git", ["-c", "user.email=a@b", "-c", "user.name=x", "-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8", env: base as NodeJS.ProcessEnv, windowsHide: true });
    return { rc: r.status ?? 1, sal: r.stdout.trim(), err: r.stderr };
  };
  const git = (...a: string[]) => en(ruta, ...a);
  git("init", "-q", "-b", "main");
  git("config", "user.email", "a@b");
  git("config", "user.name", "x");
  let io = "";
  const env: Env = { ...base, PA_STATE: path.join(raiz, "estado"), PA_PROJ: path.join(raiz, "proj"), PA_MEMINFO: path.join(raiz, "no-hay-meminfo"), PROYECTOS_REGISTRY: path.join(raiz, "registry.json"), TRAMA_EMPUJE: path.join(raiz, "no-hay.json"), ...extra };
  const pa = prologo([], env, { out: (s) => (io += s), err: (s) => (io += s) });
  const x = fijarProyecto(pa, "demo", ruta);
  mkdirSync(x.dir, { recursive: true });
  writeFileSync(path.join(raiz, "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: ruta }] }));
  const proy = (ts: string): Proyecto => ({ pa, proyecto: "demo", ruta, slug: x.slug, dir: x.dir, ts });
  const s = { raiz, ruta, git, en, x, pa, proy, io: () => io };
  commit(s, { "a.txt": "a\n" }, "init");
  return s;
}
type S = ReturnType<typeof armar>;

const pon = (dir: string, rel: string, texto = "x\n") => writeFileSync(path.join(dir, rel), texto);
function commit(s: { ruta: string; en: (cwd: string, ...a: string[]) => { rc: number; sal: string; err: string } }, archivos: Record<string, string>, msg: string, dir = s.ruta) {
  for (const [rel, texto] of Object.entries(archivos)) pon(dir, rel, texto);
  assert.equal(s.en(dir, "add", "--", ...Object.keys(archivos)).rc, 0);
  const r = s.en(dir, "commit", "-qm", msg);
  assert.equal(r.rc, 0, r.err);
  return s.en(dir, "rev-parse", "HEAD").sal;
}
/** La corrida `id` en el puesto 1, con un commit propio. */
async function corrida(s: S, id = UNO, archivos: Record<string, string> = { "a.txt": "de la rama\n" }) {
  const t = await prepararWorktree(s.proy(id), "", "1");
  assert.equal(t.codigo, 0, s.io());
  commit(s, archivos, `trabajo-${id}`, t.rutaTrabajo);
  writeFileSync(path.join(s.x.dir, `${id}.corrida`), `ruta_trabajo=${t.rutaTrabajo}\nrama=${t.rama}\nbase=${t.base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  return { wt: t.rutaTrabajo, rama: t.rama };
}
type Que = "rebase" | "merge" | "cherry-pick" | "stash pop";
/** Deja el puesto como un worker que murió con choques en `a.txt` (ya editado a mano, sin `add`). */
function chocar(s: S, wt: string, que: Que) {
  if (que === "stash pop") {
    pon(wt, "a.txt", "sin commitear\n");
    assert.equal(s.en(wt, "stash", "push").rc, 0);
    commit(s, { "a.txt": "encima\n" }, "encima", wt);
    assert.notEqual(s.en(wt, "stash", "pop").rc, 0);
  } else {
    commit(s, { "a.txt": "de main\n" }, "main avanza");
    assert.notEqual(s.en(wt, que, "main").rc, 0, "tenía que chocar");
  }
  pon(wt, "a.txt", `<<<<<<< a medio resolver\n${que}\n`);
}
const gitDir = (s: S, wt: string) => s.en(wt, "rev-parse", "--absolute-git-dir").sal;
/** Todo lo que no puede cambiar en un puesto a medias. */
const foto = (s: S, wt: string) => [
  s.en(wt, "rev-parse", "HEAD").sal,
  s.en(wt, "status", "--porcelain", "-uall").sal,
  s.en(wt, "ls-files", "-s").sal,
  readFileSync(path.join(wt, "a.txt"), "utf8"),
  ["rebase-merge", "MERGE_HEAD", "CHERRY_PICK_HEAD"].filter((m) => existsSync(path.join(gitDir(s, wt), m))).join(" "),
  s.git("for-each-ref", "--format=%(refname) %(objectname)", "refs/heads").sal,
];
const ramas = (s: S) => s.git("for-each-ref", "--format=%(refname:short)", "refs/heads").sal.split("\n");
const huerfanas = (s: S) => ramas(s).filter((r) => r.startsWith("pa/demo/huerfano-"));

// ---- 1 y 3: algo a medias con choques

for (const que of ["rebase", "merge", "cherry-pick", "stash pop"] as const) {
  test(`${que} con choques: otra corrida no lo toca ni dice que lo guardó; la misma entra sin tocar nada`, async () => {
    const s = armar();
    const { wt } = await corrida(s);
    chocar(s, wt, que);
    const antes = foto(s, wt);
    const otra = await prepararWorktree(s.proy(DOS), "", "1");
    assert.deepEqual(foto(s, wt), antes, s.io());
    assert.equal(otra.codigo, 87, s.io());
    assert.doesNotMatch(s.io(), /quedó commiteado/);
    assert.equal(await huerfanoIntegrar(s.x, wt), false);
    assert.deepEqual(foto(s, wt), antes, s.io());
    const misma = await prepararWorktree(s.proy(DOS), UNO, "1");
    assert.equal(misma.codigo, 0, s.io());
    assert.equal(misma.rutaTrabajo, wt);
    assert.deepEqual(foto(s, wt), antes, s.io());
  });
}

test("un puesto con algo a medias de otra corrida se saltea, diciendo cuál y por qué", async () => {
  const s = armar({ PA_PUESTOS: "2" });
  const { wt } = await corrida(s);
  chocar(s, wt, "rebase");
  const a = new Admision(s.proy(DOS));
  await a.tomarPuesto();
  assert.equal(a.puesto, "2", s.io());
  assert.match(s.io(), /salteo el puesto 1: tiene un rebase a medias.*pa\/demo\/20261110-100000-1/);
  await a.soltarTodo();
  // la corrida que lo dejó sí vuelve a ese puesto
  const b = new Admision(s.proy("20261110-120000-3"), { tsRetomada: UNO });
  await b.tomarPuesto();
  assert.equal(b.puesto, "1", s.io());
  await b.soltarTodo();
});

test("--seguir-con: con el puesto viejo ocupado y la rama sin abrir en ninguna carpeta, va a cualquier otro", async () => {
  const s = armar({ PA_PUESTOS: "2" });
  await corrida(s);
  // el puesto 1 pasa a otra corrida, que sigue viva
  const viva = new Admision(s.proy(DOS), {});
  await viva.tomarPuesto();
  assert.equal(viva.puesto, "1", s.io());
  assert.equal((await prepararWorktree(s.proy(DOS), "", "1")).codigo, 0, s.io());
  const p = s.proy("20261110-120000-3");
  assert.equal(await puestoParaRetomar(p, UNO), "1", "--seguir necesita la carpeta del chat");
  assert.equal(await puestoParaRetomar(p, UNO, true), "");
  const a = new Admision(p, { tsRetomada: UNO, sesionLimpia: true });
  await a.tomarPuesto();
  assert.equal(a.puesto, "2", s.io());
  await a.soltarTodo();
  await viva.soltarTodo();
});

test("seguir una corrida cuyo puesto quedó a medias por otra: va a otro puesto", async () => {
  const s = armar({ PA_PUESTOS: "2" });
  const { wt } = await corrida(s);
  assert.equal((await prepararWorktree(s.proy(DOS), "", "1")).codigo, 0, s.io());
  commit(s, { "a.txt": "de la segunda\n" }, "segunda", wt);
  chocar(s, wt, "rebase");
  const a = new Admision(s.proy("20261110-120000-3"), { tsRetomada: UNO });
  await a.tomarPuesto();
  assert.equal(a.puesto, "2", s.io());
  await a.soltarTodo();
});

test("seguir por el id original cuando otra corrida dejó a medias su puesto y la rama pasó a otro: encuentra el puesto con wtDeRama y no pierde cambios", async () => {
  const s = armar({ PA_PUESTOS: "3" });
  const { wt: wt1, rama } = await corrida(s);
  // DOS deja el puesto 1 a medias
  assert.equal((await prepararWorktree(s.proy(DOS), "", "1")).codigo, 0, s.io());
  commit(s, { "a.txt": "de la segunda\n" }, "segunda", wt1);
  chocar(s, wt1, "rebase");
  const foto1 = foto(s, wt1);

  // La rama de UNO pasa al puesto 3 (el puesto 2 queda libre), con un cambio sin commitear adentro
  const t3 = await prepararWorktree(s.proy("20261110-120000-3"), UNO, "3");
  assert.equal(t3.codigo, 0, s.io());
  assert.equal(t3.rama, rama);
  pon(t3.rutaTrabajo, "pendiente.txt", "trabajo sin commitear\n");

  // Un nuevo --seguir por el id ORIGINAL (UNO, cuya .corrida sigue diciendo puesto=1) debe ir al puesto 3, no al 2 (que fallaría con 87)
  const p4 = s.proy("20261110-130000-4");
  assert.equal(await puestoParaRetomar(p4, UNO), "3");
  const a = new Admision(p4, { tsRetomada: UNO });
  await a.tomarPuesto();
  try {
    assert.equal(a.puesto, "3", s.io());
    const t4 = await prepararWorktree(p4, UNO, a.puesto);
    assert.equal(t4.codigo, 0, s.io());
    assert.equal(t4.rama, rama);
    assert.equal(t4.rutaTrabajo, t3.rutaTrabajo);
  } finally {
    await a.soltarTodo();
  }
  // El puesto 1 a medias (y su rama DOS) sigue intacto, y el cambio sin commitear del puesto 3 quedó guardado en la rama de UNO
  assert.deepEqual(foto(s, wt1).slice(0, 5), foto1.slice(0, 5));
  assert.equal(s.git("rev-parse", `pa/demo/${DOS}`).sal, foto1[5]!.split("\n").find((l) => l.startsWith(`refs/heads/pa/demo/${DOS} `))!.split(" ")[1]);
  assert.equal(s.git("show", `${rama}:pendiente.txt`).sal, "trabajo sin commitear");
});

test("seguir por el id original cuando la rama está en otro puesto y el puesto original quedó libre: va donde está la rama y no falla con 87", async () => {
  const s = armar({ PA_PUESTOS: "2" });
  const { rama } = await corrida(s);
  // El puesto 1 pasa a otra rama (queda libre y limpio), y la rama de UNO vive en el puesto 2
  assert.equal((await prepararWorktree(s.proy(DOS), "", "1")).codigo, 0, s.io());
  const t2 = await prepararWorktree(s.proy("20261110-120000-3"), UNO, "2");
  assert.equal(t2.codigo, 0, s.io());

  const p4 = s.proy("20261110-130000-4");
  assert.equal(await puestoParaRetomar(p4, UNO), "2");
  const a = new Admision(p4, { tsRetomada: UNO });
  await a.tomarPuesto();
  try {
    assert.equal(a.puesto, "2", s.io());
    const t4 = await prepararWorktree(p4, UNO, a.puesto);
    assert.equal(t4.codigo, 0, s.io());
    assert.equal(t4.rama, rama);
  } finally {
    await a.soltarTodo();
  }
});

test("seguir por el id original cuando la rama está abierta en otro puesto con un worker vivo: no la mueve ni la pisa y avisa claro (75)", async () => {
  const s = armar({ PA_PUESTOS: "3" });
  const { wt: wt1, rama } = await corrida(s);
  // DOS deja el puesto 1 a medias
  assert.equal((await prepararWorktree(s.proy(DOS), "", "1")).codigo, 0, s.io());
  commit(s, { "a.txt": "de la segunda\n" }, "segunda", wt1);
  chocar(s, wt1, "rebase");
  const foto1 = foto(s, wt1);

  // Un worker vivo (TRES) tiene el puesto 2 tomado con la rama de UNO y trabajo sin commitear
  const TRES = "20261110-120000-3";
  const viva = new Admision(s.proy(TRES), { tsRetomada: UNO });
  await viva.tomarPuesto();
  assert.equal(viva.puesto, "2", s.io());
  const t2 = await prepararWorktree(s.proy(TRES), UNO, viva.puesto);
  assert.equal(t2.codigo, 0, s.io());
  pon(t2.rutaTrabajo, "en-curso.txt", "editando\n");
  writeFileSync(viva.run, `pid=${process.pid}\npa_pid=${process.pid}\nid=${TRES}\npuesto=2\njefe=lider\ntarea=siguiendo la rama\n`);

  // CUATRO intenta --seguir --id UNO (el puesto 3 está libre): NO debe tomar el puesto 3 ni tocar el puesto 2; sale 75 avisando
  try {
    const p4 = s.proy("20261110-130000-4");
    const a = new Admision(p4, { tsRetomada: UNO });
    await assert.rejects(a.tomarPuesto(), (e: unknown) => e instanceof Salida && e.codigo === 75);
    assert.equal(a.puesto, "");
    assert.match(s.io(), new RegExp(`ya hay un worker corriendo en el puesto 2 de 'demo', que es donde vive la rama de la corrida ${UNO}`));
    assert.match(s.io(), new RegExp(`id ${TRES}`));
    // La rama sigue intacta en el puesto 2 con su archivo sin commitear, y el puesto 1 sigue intacto
    assert.equal(s.en(t2.rutaTrabajo, "rev-parse", "--abbrev-ref", "HEAD").sal, rama);
    assert.equal(readFileSync(path.join(t2.rutaTrabajo, "en-curso.txt"), "utf8"), "editando\n");
    assert.deepEqual(foto(s, wt1), foto1);
  } finally {
    await viva.soltarTodo();
  }
});

test("seguir por el id original cuando la rama quedó en un rebase a medias (HEAD suelto) en otro puesto: vuelve a ese puesto sin tocar el rebase", async () => {
  const s = armar({ PA_PUESTOS: "3" });
  const { wt: wt1, rama } = await corrida(s);
  // DOS deja el puesto 1 a medias
  assert.equal((await prepararWorktree(s.proy(DOS), "", "1")).codigo, 0, s.io());
  commit(s, { "a.txt": "de la segunda\n" }, "segunda", wt1);
  chocar(s, wt1, "rebase");
  const foto1 = foto(s, wt1);

  // TRES retoma UNO en el puesto 3 y deja un rebase a medias de UNO (HEAD detached en el puesto 3; main ya avanzó con otro a.txt)
  const t3 = await prepararWorktree(s.proy("20261110-120000-3"), UNO, "3");
  assert.equal(t3.codigo, 0, s.io());
  assert.notEqual(s.en(t3.rutaTrabajo, "rebase", "main").rc, 0, "tenía que chocar");
  pon(t3.rutaTrabajo, "a.txt", "<<<<<<< a medio resolver\nrebase\n");
  const foto3 = foto(s, t3.rutaTrabajo);

  // CUATRO retoma UNO por su id original (con el puesto 2 libre): debe ir al puesto 3 y entrar sin tocar el rebase
  const p4 = s.proy("20261110-130000-4");
  assert.equal(await puestoParaRetomar(p4, UNO), "3");
  const a = new Admision(p4, { tsRetomada: UNO });
  await a.tomarPuesto();
  try {
    assert.equal(a.puesto, "3", s.io());
    const t4 = await prepararWorktree(p4, UNO, a.puesto);
    assert.equal(t4.codigo, 0, s.io());
    assert.equal(t4.rama, rama);
    assert.equal(t4.aMedias, "rebase");
  } finally {
    await a.soltarTodo();
  }
  assert.deepEqual(foto(s, wt1), foto1);
  assert.deepEqual(foto(s, t3.rutaTrabajo), foto3);
});

test("puestoParaRetomar nunca devuelve 'aca' ni 'integrar' si la rama está checkouteada afuera de los puestos de worker", async () => {
  const s = armar({ PA_PUESTOS: "2" });
  const { wt, rama } = await corrida(s);
  s.en(wt, "checkout", "-q", "--detach", "main");
  // Rama checkouteada en un worktree ajeno (fuera de worktrees/demo@k)
  const ajeno = path.join(s.raiz, "wt-ajeno");
  assert.equal(s.git("worktree", "add", "-q", ajeno, rama).rc, 0);
  const p = await puestoParaRetomar(s.proy("20261110-130000-4"), UNO);
  assert.notEqual(p, "aca");
  assert.notEqual(p, "integrar");
  assert.equal(s.git("worktree", "remove", "--force", ajeno).rc, 0);
  // Rama checkouteada en el puesto de integrar
  const pi = wtDePuesto(s.x, PUESTO_INTEGRAR);
  assert.equal(s.git("worktree", "add", "-q", pi, rama).rc, 0);
  const p2 = await puestoParaRetomar(s.proy("20261110-130000-5"), UNO);
  assert.notEqual(p2, "aca");
  assert.notEqual(p2, "integrar");
});

test("si todos los puestos tienen algo a medias de otra corrida: 87 explicando, sin quedarse en cola", async () => {
  const s = armar({ PA_PUESTOS: "1", PA_ASYNC: "1" });
  const { wt } = await corrida(s);
  chocar(s, wt, "merge");
  const a = new Admision(s.proy(DOS));
  await assert.rejects(a.tomarPuesto(), (e: unknown) => e instanceof Salida && e.codigo === 87);
  assert.match(s.io(), /salteo el puesto 1: tiene un merge a medias/);
  assert.match(readFileSync(path.join(s.x.dir, `${DOS}.listo`), "utf8"), /rc=87/);
});

for (const [quien, barrer] of Object.entries({
  lanzar: (s: S, wt: string) => huerfanoLanzar(s.proy(DOS), wt),
  integrar: (s: S, wt: string) => huerfanoIntegrar(s.x, wt, DOS),
})) {
  test(`${quien}: si no puede crear la rama huérfana, no commitea en el aire ni dice que guardó`, async () => {
    const s = armar();
    const { wt } = await corrida(s);
    s.en(wt, "checkout", "-q", "--detach");
    pon(wt, "suelto.txt");
    // esa rama ya está tomada por otro worktree: el `checkout -B` falla
    s.git("worktree", "add", "-q", "-b", `pa/demo/huerfano-${DOS}`, path.join(s.raiz, "otro"), "main");
    const antes = s.en(wt, "rev-parse", "HEAD").sal;
    assert.equal(await barrer(s, wt), false, s.io());
    assert.equal(s.en(wt, "rev-parse", "HEAD").sal, antes);
    assert.equal(s.en(wt, "status", "--porcelain").sal, "?? suelto.txt");
    assert.doesNotMatch(s.io(), /quedó commiteado/);
  });

  // ---- 2: commits en HEAD suelto con la carpeta limpia

  test(`${quien}: los commits en HEAD suelto que ninguna rama tiene quedan en una rama huérfana`, async () => {
    const s = armar();
    const { wt } = await corrida(s);
    s.en(wt, "checkout", "-q", "--detach");
    const punta = commit(s, { "suelto.txt": "x\n" }, "en el aire", wt);
    assert.equal(await barrer(s, wt), true, s.io());
    const [h] = huerfanas(s);
    assert.ok(h, s.io());
    assert.equal(s.git("rev-parse", h!).sal, punta);
    assert.ok(existsSync(path.join(s.x.dir, `${h!.slice("pa/demo/".length)}.corrida`)), "--ramas la ve");
  });
}

test("una punta descartada no se resucita, ni un commit viejo de la rama principal", async () => {
  const s = armar();
  const { wt } = await corrida(s);
  assert.equal(await cmdDescartar(s.x, UNO), 0, s.io());
  assert.equal(await huerfanoLanzar(s.proy(DOS), wt), true, s.io());
  assert.deepEqual(huerfanas(s), []);
  // main se enmienda: el puesto quedó parado en el commit de antes
  s.en(wt, "checkout", "-q", "--detach", "main");
  assert.equal(s.git("commit", "-q", "--amend", "-m", "init corregido").rc, 0);
  assert.equal(await huerfanoLanzar(s.proy("20261110-120000-3"), wt), true, s.io());
  assert.deepEqual(huerfanas(s), []);
});

test("un rebase que pa dejó cortado con choques en el puesto de integrar no lo traba, y lo que había queda guardado", async () => {
  const s = armar();
  const { wt, rama } = await corrida(s);
  s.en(wt, "checkout", "-q", "--detach", "main");
  commit(s, { "z.txt": "z\n" }, "main avanza");
  const pi = wtDePuesto(s.x, PUESTO_INTEGRAR);
  s.git("worktree", "add", "-q", "--detach", pi, rama);
  commit(s, { "a.txt": "de main\n" }, "choca");
  assert.notEqual(s.en(pi, "rebase", "-q", "main").rc, 0);
  pon(pi, "a.txt", "resuelto a mano\n");
  const punta = s.git("rev-parse", rama).sal;
  assert.equal(await cmdIntegrar(s.x, UNO), 80, s.io());
  assert.equal(s.git("rev-parse", rama).sal, punta);
  assert.deepEqual(huerfanas(s), []);
  const [ref] = s.git("for-each-ref", "--format=%(refname)", "refs/pa/rescate").sal.split("\n");
  assert.ok(ref, s.io());
  assert.equal(s.git("show", `${ref}:a.txt`).sal, "resuelto a mano");
});

test("al cerrar la corrida con choques de un stash pop, las marcas no se commitean", async () => {
  const s = armar();
  const { wt, rama } = await corrida(s);
  chocar(s, wt, "stash pop");
  const punta = s.en(wt, "rev-parse", "HEAD").sal;
  await assert.rejects(commitearCambiosDelWorker(s.proy(UNO), wt, rama), /choques sin resolver/);
  assert.equal(s.en(wt, "rev-parse", "HEAD").sal, punta);
});

// ---- 4: --ramas después de una limpieza

test("una rama sin integrar se sigue viendo aunque su puesto ya no exista", async () => {
  const s = armar();
  const { wt, rama } = await corrida(s);
  assert.equal(s.git("worktree", "remove", "--force", wt).rc, 0);
  assert.equal(await cmdRamas(s.x), 0);
  assert.match(s.io(), new RegExp(`${UNO}  1 commit\\(s\\) sin integrar`));
  assert.deepEqual((await ramasDelResultado(s.x.dir, s.pa.env, s.ruta)).map((r) => r[1]), [rama]);
});

// ---- 6: --descartar cuando git se niega

test("descartar una rama con un rebase a medias: git se niega, sale 1 y no borra el rastro", async () => {
  const s = armar();
  const { wt, rama } = await corrida(s);
  chocar(s, wt, "rebase");
  const punta = s.git("rev-parse", rama).sal;
  assert.equal(await cmdDescartar(s.x, UNO), 1, s.io());
  assert.equal(s.git("rev-parse", rama).sal, punta);
  assert.ok(existsSync(path.join(s.x.dir, `${UNO}.corrida`)));
  assert.doesNotMatch(s.io(), /pa: descartada/);
  assert.equal(existsSync(path.join(s.pa.state, "integradas.tsv")), false);
});

// ---- retomar algo a medias con un modelo de afuera: no hereda los secretos que enlazó Claude

for (const [motor, modelo, saca] of [["codex", "codex:gpt-6.2-sol-high", true], ["ollama", "ollama:gpt-oss:120b-cloud", true], ["claude", "claude-opus-5-5", false]] as const) {
  test(`retomar un rebase a medias con ${modelo}: ${saca ? "saca .env, CLAUDE.local.md y settings.local.json que puso pa" : "deja los enlaces"}, sin tocar HEAD ni lo a medias`, async () => {
    const s = armar();
    writeFileSync(path.join(s.git("rev-parse", "--absolute-git-dir").sal, "info", "exclude"), ".env\nCLAUDE.local.md\n.claude/\nnotas.local.md\n");
    pon(s.ruta, ".env", "CLAVE=1\n");
    pon(s.ruta, "CLAUDE.local.md", "local\n");
    mkdirSync(path.join(s.ruta, ".claude"));
    pon(s.ruta, path.join(".claude", "settings.local.json"), "{}\n");
    const { wt } = await corrida(s); // Claude: enlaza los tres
    // En Windows el enlace a un archivo es un hardlink o una copia (base/enlaces.ts), no un symlink.
    assert.equal(process.platform === "win32" ? existsSync(path.join(wt, ".env")) : lstatSync(path.join(wt, ".env")).isSymbolicLink(), true);
    chocar(s, wt, "rebase");
    // uno propio del worker (no es enlace) no se toca
    rmSync(path.join(wt, "CLAUDE.local.md"));
    pon(wt, "CLAUDE.local.md", "del worker\n");
    const antes = foto(s, wt);
    const t = await prepararWorktree({ ...s.proy(DOS), motor, modelo }, UNO, "1");
    assert.equal(t.codigo, 0, s.io());
    assert.equal(t.aMedias, "rebase");
    assert.deepEqual(foto(s, wt), antes, s.io());
    assert.equal(existsSync(path.join(wt, ".env")), !saca);
    assert.equal(existsSync(path.join(wt, ".claude", "settings.local.json")), !saca);
    assert.equal(readFileSync(path.join(wt, "CLAUDE.local.md"), "utf8"), "del worker\n");
    assert.equal(readFileSync(path.join(s.ruta, ".env"), "utf8"), "CLAVE=1\n");
  });
}
