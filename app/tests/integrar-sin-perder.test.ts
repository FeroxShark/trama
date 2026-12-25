// Integrar y revertir (cli/pa/ramas.ts y revertir.ts) sin perder commits ni trabajo de la persona, y con mensajes que dicen lo que pasó.
// Repos inventados en una carpeta temporal, con HOME y PA_STATE temporales: nunca el estado real.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { fijarProyecto, PUESTO_INTEGRAR, wtDePuesto } from "../electron/cli/pa/ramas-base.ts";
import { cmdIntegrar } from "../electron/cli/pa/ramas.ts";
import { cmdRevertir } from "../electron/cli/pa/revertir.ts";

const raices: string[] = [];
after(() => raices.forEach((r) => rmSync(r, { recursive: true, force: true })));

const ID = "20261110-100000-1";
const ID2 = "20261110-110000-2";

function armar(extra: Env = {}) {
  const raiz = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pa-sin-perder-")));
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
  let io = "";
  const env: Env = { ...base, PA_STATE: path.join(raiz, "estado"), PA_PROJ: path.join(raiz, "proj"), PROYECTOS_REGISTRY: path.join(raiz, "registry.json"), TRAMA_EMPUJE: path.join(raiz, "no-hay.json"), ...extra };
  const pa = prologo([], env, { out: (s) => (io += s), err: (s) => (io += s) });
  const x = fijarProyecto(pa, "demo", ruta);
  writeFileSync(path.join(raiz, "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: ruta }] })); // --revertir busca el proyecto por el id
  const s = { raiz, ruta, git, en, x, pa, io: () => io, limpiarIo: () => void (io = "") };
  commit(s, { "a.txt": "a\n", "b.txt": "b\n" }, "init");
  return s;
}
type S = ReturnType<typeof armar>;

const pon = (dir: string, rel: string, texto = "x\n") => {
  mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  writeFileSync(path.join(dir, rel), texto);
};
const lee = (dir: string, rel: string) => readFileSync(path.join(dir, rel), "utf8");
function commit(s: { ruta: string; en: (cwd: string, ...a: string[]) => { rc: number; sal: string; err: string } }, archivos: Record<string, string>, msg: string, dir = s.ruta) {
  for (const [rel, texto] of Object.entries(archivos)) pon(dir, rel, texto);
  assert.equal(s.en(dir, "add", "-f", "--", ...Object.keys(archivos)).rc, 0);
  const r = s.en(dir, "commit", "-qm", msg);
  assert.equal(r.rc, 0, r.err);
  return s.en(dir, "rev-parse", "HEAD").sal;
}
/** Una corrida terminada, con su rama en el puesto 1; sin `archivos`, la rama no tiene commits. */
function corrida(s: S, archivos: Record<string, string> | null, id = ID) {
  const wt = wtDePuesto(s.x, "1");
  const rama = `pa/demo/${id}`;
  const base = s.git("rev-parse", "HEAD").sal;
  mkdirSync(path.dirname(wt), { recursive: true });
  const r = existsSync(wt) ? s.en(wt, "checkout", "-qB", rama, base) : s.git("worktree", "add", "-q", "-b", rama, wt, base);
  assert.equal(r.rc, 0, r.err);
  if (archivos) commit(s, archivos, `trabajo-${id}`, wt);
  mkdirSync(s.x.dir, { recursive: true });
  writeFileSync(path.join(s.x.dir, `${id}.corrida`), `ruta_trabajo=${wt}\nrama=${rama}\nbase=${base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  return { wt, rama, punta: s.en(wt, "rev-parse", "HEAD").sal };
}
/** Lo mismo, con la rama fuera de todo puesto: se integra en el reservado. */
function corridaSuelta(s: S, archivos: Record<string, string>, id = ID) {
  const c = corrida(s, archivos, id);
  s.en(c.wt, "checkout", "-q", "--detach", "main");
  return c;
}
const enMain = (s: S) => s.git("ls-tree", "-r", "-z", "--name-only", "main").sal.split("\0").filter(Boolean);

// ---- A: el proyecto parado en un commit suelto

test("integrar con el proyecto parado en un commit suelto: se niega, la rama sigue y no se mueve nada", async () => {
  const s = armar();
  const { rama, punta } = corrida(s, { "c.txt": "c\n" });
  s.git("checkout", "-q", "--detach");
  const antes = s.git("rev-parse", "HEAD").sal;
  assert.equal(await cmdIntegrar(s.x, ID), 1, s.io());
  assert.equal(s.git("rev-parse", "HEAD").sal, antes);
  assert.equal(s.git("rev-parse", rama).sal, punta);
  assert.match(s.io(), /no está en ninguna rama/);
  s.git("checkout", "-q", "main");
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  assert.ok(enMain(s).includes("c.txt"));
});

test("revertir con el proyecto parado en un commit suelto: se niega (el revert quedaría sin rama)", async () => {
  const s = armar();
  corrida(s, { "c.txt": "c\n" });
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  s.git("checkout", "-q", "--detach");
  const antes = s.git("rev-parse", "HEAD").sal;
  assert.equal(await cmdRevertir(s.pa, ID), 1, s.io());
  assert.equal(s.git("rev-parse", "HEAD").sal, antes);
  assert.match(s.io(), /no está en ninguna rama/);
});

test("si la persona cambia de rama mientras corren los tests, no se integra en la otra", { skip: process.platform === "win32" }, async () => {
  const s = armar();
  const { rama, punta } = corrida(s, { "c.txt": "c\n" });
  writeFileSync(path.join(s.raiz, "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: s.ruta, tests: `git -C '${s.ruta}' checkout -q -b otra` }] }));
  assert.equal(await cmdIntegrar(s.x, ID, { tests: true }), 75, s.io());
  assert.equal(s.git("rev-parse", "otra").sal, s.git("rev-parse", "main").sal);
  assert.equal(s.git("rev-parse", rama).sal, punta);
});

// ---- B: algo de la persona a medias

/** Deja a medias en el proyecto un revert, cherry-pick, merge o rebase en `a.txt`, con el choque ya resuelto y sumado. */
function aMedias(s: S, que: "revert" | "cherry-pick" | "merge" | "rebase") {
  const uno = commit(s, { "a.txt": "uno\n" }, "uno");
  s.git("branch", "lado", "HEAD~1");
  commit(s, { "a.txt": "dos\n" }, "dos");
  const lado = path.join(s.raiz, "lado");
  s.git("worktree", "add", "-q", lado, "lado");
  commit(s, { "a.txt": "lado\n" }, "de lado", lado);
  const r = que === "revert" ? s.git("revert", "--no-edit", uno) : s.git(que, "lado");
  assert.notEqual(r.rc, 0, "tenía que chocar");
  pon(s.ruta, "a.txt", "resuelto a mano\n");
  s.git("add", "a.txt");
}
const MARCA = { revert: "REVERT_HEAD", "cherry-pick": "CHERRY_PICK_HEAD", merge: "MERGE_HEAD", rebase: "rebase-merge" };

for (const que of ["revert", "cherry-pick", "merge", "rebase"] as const) {
  test(`con un ${que} de la persona a medias, ni revertir ni integrar lo tocan`, async () => {
    const s = armar();
    corrida(s, { "c.txt": "c\n" });
    assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
    aMedias(s, que);
    corrida(s, { "d.txt": "d\n" }, ID2);
    const foto = () => [s.git("rev-parse", "HEAD").sal, s.git("status", "--porcelain").sal, lee(s.ruta, "a.txt"), existsSync(path.join(s.ruta, ".git", MARCA[que]))];
    const antes = foto();
    assert.equal(antes[3], true);
    s.limpiarIo();
    assert.equal(await cmdRevertir(s.pa, ID), 1, s.io());
    assert.deepEqual(foto(), antes);
    assert.match(s.io(), new RegExp(`hay un ${que} a medias`));
    s.limpiarIo();
    assert.equal(await cmdIntegrar(s.x, ID2), 1, s.io());
    assert.deepEqual(foto(), antes);
    assert.match(s.io(), new RegExp(`hay un ${que} a medias`));
  });
}

test("un rebase que el worker dejó a medias en su puesto no se aborta al integrar", async () => {
  const s = armar();
  const { wt } = corrida(s, { "c.txt": "c\n" });
  commit(s, { "d.txt": "d\n" }, "otro", wt);
  commit(s, { "z.txt": "z\n" }, "main avanza");
  // frenado entre dos commits, sin nada sucio, con uno nuevo encima
  const r = s.en(wt, "rebase", "-q", "--exec", "false", "main");
  assert.notEqual(r.rc, 0);
  const nuevo = commit(s, { "e.txt": "e\n" }, "en el medio", wt);
  const rc = await cmdIntegrar(s.x, ID);
  assert.notEqual(rc, 0, s.io());
  assert.equal(s.en(wt, "rev-parse", "HEAD").sal, nuevo, s.io());
  assert.ok(existsSync(path.join(s.en(wt, "rev-parse", "--absolute-git-dir").sal, "rebase-merge")), s.io());
});

// ---- C: 80 sólo si de verdad choca

const SIN_IDENTIDAD = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "user.useConfigOnly", GIT_CONFIG_VALUE_0: "true" };

test("sin nombre ni mail en git, integrar y revertir andan igual, sin tocar la autoría", async () => {
  const s = armar(SIN_IDENTIDAD);
  corrida(s, { "c.txt": "c\n" });
  commit(s, { "z.txt": "z\n" }, "main avanza");
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  assert.equal(s.git("log", "-1", "--format=%an %ae", "main").sal, "x a@b");
  assert.equal(await cmdRevertir(s.pa, ID), 0, s.io());
  assert.equal(enMain(s).includes("c.txt"), false);
});

test("si el rebase falla por otra cosa que un choque, no es 80: dice qué dijo git y la rama queda igual", async () => {
  const s = armar({ GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "commit.gpgsign", GIT_CONFIG_VALUE_0: "true", GIT_CONFIG_KEY_1: "gpg.program", GIT_CONFIG_VALUE_1: "no-existe-este-gpg" });
  const { rama, punta } = corrida(s, { "c.txt": "c\n" });
  commit(s, { "z.txt": "z\n" }, "main avanza");
  assert.equal(await cmdIntegrar(s.x, ID), 1, s.io());
  assert.equal(s.git("rev-parse", rama).sal, punta);
  assert.match(s.io(), /no es un choque/);
  assert.match(s.io(), /no-existe-este-gpg|gpg/);
  assert.doesNotMatch(s.io(), /--actualizar/);
});

test("un choque de verdad sigue siendo 80", async () => {
  const s = armar();
  const { rama, punta } = corrida(s, { "a.txt": "rama\n" });
  commit(s, { "a.txt": "main\n" }, "main avanza");
  assert.equal(await cmdIntegrar(s.x, ID), 80, s.io());
  assert.equal(s.git("rev-parse", rama).sal, punta);
});

test("un rebase que pa dejó cortado en el puesto de integrar no traba la próxima integración", async () => {
  const s = armar();
  corridaSuelta(s, { "c.txt": "c\n" });
  commit(s, { "z.txt": "z\n" }, "main avanza");
  const pi = wtDePuesto(s.x, PUESTO_INTEGRAR);
  s.git("worktree", "add", "-q", "--detach", pi, `pa/demo/${ID}`);
  assert.notEqual(s.en(pi, "rebase", "-q", "--exec", "false", "main").rc, 0);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  assert.ok(enMain(s).includes("c.txt"));
});

// ---- D: sin commits, con trabajo suelto

test("una rama sin commits con archivos sin commitear: 86, no «tirala»", async () => {
  const s = armar();
  const { wt } = corrida(s, null);
  pon(wt, "hecho.txt");
  assert.equal(await cmdIntegrar(s.x, ID), 86, s.io());
  assert.match(s.io(), /SIN COMMITEAR en su worktree .*hecho\.txt/);
  assert.doesNotMatch(s.io(), /no tiene commits/);
  rmSync(path.join(wt, "hecho.txt"));
  assert.equal(await cmdIntegrar(s.x, ID), 1);
  assert.match(s.io(), /no tiene commits/);
});

// ---- E: lo que la persona tiene sin guardar en los mismos archivos

const CHOQUES: Record<string, { rama: Record<string, string>; antes?: Record<string, string>; persona: (s: S) => void; dice: RegExp }> = {
  "un archivo con tilde modificado": { antes: { "Año.txt": "1\n" }, rama: { "Año.txt": "2\n" }, persona: (s) => pon(s.ruta, "Año.txt", "mío\n"), dice: /^ {4}Año\.txt$/m },
  "un archivo dentro de una carpeta nueva": { rama: { "docs/x.md": "rama\n" }, persona: (s) => pon(s.ruta, "docs/x.md", "mío\n"), dice: /^ {4}docs\/x\.md$/m },
  "un archivo donde la rama trae una carpeta": { rama: { "docs/x.md": "rama\n" }, persona: (s) => pon(s.ruta, "docs", "mío\n"), dice: /^ {4}docs$/m },
  "un archivo ignorado por git que la rama trae": { antes: { ".gitignore": "*.db\n" }, rama: { "datos/local.db": "rama\n" }, persona: (s) => pon(s.ruta, "datos/local.db", "mío\n"), dice: /^ {4}datos\/local\.db$/m },
};
for (const [que, c] of Object.entries(CHOQUES)) {
  test(`integrar con ${que}: 79, lo nombra y no lo pisa`, async () => {
    const s = armar();
    if (c.antes) commit(s, c.antes, "antes");
    corrida(s, c.rama);
    c.persona(s);
    const main = s.git("rev-parse", "main").sal;
    assert.equal(await cmdIntegrar(s.x, ID), 79, s.io());
    assert.match(s.io(), c.dice);
    assert.equal(s.git("rev-parse", "main").sal, main);
    const rel = Object.keys(c.rama)[0]!;
    assert.equal(lee(s.ruta, que.includes("donde") ? "docs" : rel), "mío\n");
  });
}

test("integrar con cambios sin guardar que no se cruzan (con tilde, con espacios, en una carpeta nueva) entra", async () => {
  const s = armar();
  corrida(s, { "docs de la rama/ñandú.md": "rama\n" });
  pon(s.ruta, "docs/otra cosa.md", "mío\n");
  pon(s.ruta, "Año.txt", "mío\n");
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  assert.equal(lee(s.ruta, "Año.txt"), "mío\n");
});

test("revertir con un archivo con tilde modificado: 89 y lo nombra", async () => {
  const s = armar();
  corrida(s, { "Año.txt": "rama\n" });
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  pon(s.ruta, "Año.txt", "mío\n");
  assert.equal(await cmdRevertir(s.pa, ID), 89, s.io());
  assert.match(s.io(), /^ {4}Año\.txt$/m);
  assert.equal(lee(s.ruta, "Año.txt"), "mío\n");
});

test("un dist sin código adentro de una carpeta nueva con tilde no frena la integración", async () => {
  const s = armar();
  const { wt } = corrida(s, { "c.txt": "c\n" });
  pon(wt, "Diseño/dist/logo.png");
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
});
