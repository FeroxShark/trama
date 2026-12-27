// Integrar y revertir (cli/pa/ramas.ts y revertir.ts) sin perder commits ni trabajo de la persona, y con mensajes que dicen lo que pasó.
// Repos inventados en una carpeta temporal, con HOME y PA_STATE temporales: nunca el estado real.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readlinkSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { fijarProyecto, PUESTO_INTEGRAR, sinGuardarQueChoca, wtDePuesto } from "../electron/cli/pa/ramas-base.ts";
import { cmdIntegrar } from "../electron/cli/pa/ramas.ts";
import { cmdRevertir } from "../electron/cli/pa/revertir.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raices: string[] = [];
after(() => raices.forEach((r) => rmSync(r, { recursive: true, force: true })));

const ID = "20261110-100000-1";
const ID2 = "20261110-110000-2";

function armar(extra: Env = {}) {
  const raiz = realpathSync(carpetaTemporal("pa-sin-perder-"));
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

// ---- segunda revisión: los caminos de --revertir que borraban

/** Integra una corrida con esos archivos y deja a la persona con lo suyo. */
async function integrada(s: S, archivos: Record<string, string> = { "c.txt": "c\n" }) {
  corrida(s, archivos);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  s.limpiarIo();
}
const IDENTIDAD = { GIT_AUTHOR_NAME: "x", GIT_AUTHOR_EMAIL: "a@b", GIT_COMMITTER_NAME: "x", GIT_COMMITTER_EMAIL: "a@b" };

test("revertir con algo sumado con git add que no se cruza: se niega, lo nombra, dice qué hacer y no lo borra", async () => {
  const s = armar(IDENTIDAD);
  await integrada(s);
  pon(s.ruta, "notas ñ.md", "mío\n");
  pon(s.ruta, "b.txt", "b mío\n");
  s.git("add", "notas ñ.md", "b.txt");
  const foto = () => [s.git("rev-parse", "HEAD").sal, s.git("status", "--porcelain").sal, existsSync(path.join(s.ruta, ".git", "sequencer"))];
  const antes = foto();
  const rc = await cmdRevertir(s.pa, ID);
  assert.deepEqual(foto(), antes, s.io());
  assert.equal(lee(s.ruta, "notas ñ.md"), "mío\n");
  assert.equal(rc, 89, s.io());
  assert.match(s.io(), /^ {4}notas ñ\.md$/m);
  assert.match(s.io(), /git add/);
  s.git("commit", "-qm", "lo mío");
  assert.equal(await cmdRevertir(s.pa, ID), 0, s.io());
});

/** Un git de mentira que, antes del revert, hace `antes` (lo que la persona hace justo en el medio). */
function conGitQueMeteMano(s: S, antes: string, otroCaso = "") {
  const bin = path.join(s.raiz, "bin");
  mkdirSync(bin);
  const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(path.join(bin, "git"), `#!/bin/sh\ncase " $* " in *" revert --no-edit "*) ${antes} ;; ${otroCaso} esac\nexec '${real}' "$@"\n`, { mode: 0o755 });
  return { ...s.pa, env: { ...s.pa.env, PATH: `${bin}:${process.env.PATH}` } };
}
const posix = { skip: process.platform === "win32" };

test("si la persona suma algo justo cuando arranca el revert, tampoco se borra ni queda nada a medias", posix, async () => {
  const s = armar(IDENTIDAD);
  await integrada(s);
  const pa = conGitQueMeteMano(s, `echo mío > '${s.ruta}/tarde.md'; "$0" -C '${s.ruta}' add tarde.md`);
  assert.equal(await cmdRevertir(pa, ID), 1, s.io());
  assert.equal(lee(s.ruta, "tarde.md"), "mío\n");
  assert.equal(s.git("status", "--porcelain").sal, "A  tarde.md");
  assert.equal(existsSync(path.join(s.ruta, ".git", "sequencer")), false);
});

test("si el revert se aplica pero no se puede commitear, main queda como estaba", posix, async () => {
  const s = armar(IDENTIDAD);
  await integrada(s);
  s.git("config", "commit.gpgsign", "true");
  s.git("config", "gpg.program", "no-existe-este-gpg");
  const antes = s.git("rev-parse", "HEAD").sal;
  assert.equal(await cmdRevertir(s.pa, ID), 1, s.io());
  assert.equal(s.git("rev-parse", "HEAD").sal, antes);
  assert.equal(s.git("status", "--porcelain").sal, "");
  assert.equal(existsSync(path.join(s.ruta, ".git", "sequencer")), false);
});

test("si después renombraron un archivo y el revert choca a mitad de camino, vuelve entero para atrás", async () => {
  const s = armar(IDENTIDAD);
  const largo = Array.from({ length: 30 }, (_, i) => `renglón ${i}\n`).join("");
  commit(s, { "largo.txt": largo }, "largo");
  const { wt } = corrida(s, { "a.txt": "rama\n" });
  commit(s, { "largo.txt": largo.replace("renglón 3\n", "cambiado\n") }, "toca largo", wt);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  s.git("mv", "largo.txt", "otro.txt");
  s.git("commit", "-qm", "renombra");
  const antes = commit(s, { "a.txt": "después\n" }, "toca a");
  assert.equal(await cmdRevertir(s.pa, ID), 90, s.io());
  assert.equal(s.git("rev-parse", "HEAD").sal, antes);
  assert.equal(s.git("status", "--porcelain").sal, "");
  assert.equal(existsSync(path.join(s.ruta, ".git", "sequencer")), false);
});

/** El worker commiteó `datos/local.db` y en el commit siguiente lo sacó y lo ignoró: de punta a punta no se ve. */
function deIdaYVuelta(s: S, wt: string) {
  commit(s, { "datos/local.db": "del worker\n" }, "de más", wt);
  s.en(wt, "rm", "-q", "--cached", "datos/local.db");
  commit(s, { ".gitignore": "*.db\n" }, "lo saca y lo ignora", wt);
  rmSync(path.join(wt, "datos"), { recursive: true });
}

test("revertir una rama que agregó y sacó un archivo que la persona tiene ignorado: 89 y no lo pisa", async () => {
  const s = armar(IDENTIDAD);
  const { wt } = corrida(s, { "c.txt": "c\n" });
  deIdaYVuelta(s, wt);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  pon(s.ruta, "datos/local.db", "mío\n");
  const rc = await cmdRevertir(s.pa, ID);
  assert.ok(existsSync(path.join(s.ruta, "datos/local.db")), s.io());
  assert.equal(lee(s.ruta, "datos/local.db"), "mío\n");
  assert.equal(rc, 89, s.io());
  assert.match(s.io(), /^ {4}datos\/local\.db$/m);
});

test("integrar una rama así con el archivo ignorado de la persona en el proyecto entra y no lo pisa", async () => {
  const s = armar(IDENTIDAD);
  pon(s.ruta, ".git/info/exclude", "*.db\n");
  const { wt } = corrida(s, { "c.txt": "c\n" });
  deIdaYVuelta(s, wt);
  commit(s, { "z.txt": "z\n" }, "main avanza");
  pon(s.ruta, "datos/local.db", "mío\n");
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  assert.equal(lee(s.ruta, "datos/local.db"), "mío\n");
});

test("y si el ignorado está en el puesto del worker, el rebase no lo pisa: 86 y lo nombra", async () => {
  const s = armar(IDENTIDAD);
  pon(s.ruta, ".git/info/exclude", "*.db\n");
  const { wt } = corrida(s, { "c.txt": "c\n" });
  deIdaYVuelta(s, wt);
  commit(s, { "z.txt": "z\n" }, "main avanza");
  pon(wt, "datos/local.db", "del puesto\n");
  const rc = await cmdIntegrar(s.x, ID);
  assert.ok(existsSync(path.join(wt, "datos/local.db")), s.io());
  assert.equal(lee(wt, "datos/local.db"), "del puesto\n");
  assert.equal(rc, 86, s.io());
  assert.match(s.io(), /datos\/local\.db/);
});

test("un sequencer viejo: dice qué hace cada salida, y --quit para no deshacer commits", async () => {
  const s = armar(IDENTIDAD);
  await integrada(s);
  pon(s.ruta, ".git/sequencer/todo", "revert abc algo\n");
  assert.equal(await cmdRevertir(s.pa, ID), 1);
  assert.match(s.io(), /--continue/);
  assert.match(s.io(), /--abort[^.]*deshace también los commits/);
  assert.match(s.io(), /--quit[^.]*no cambia ningún archivo ni commit/);
});

for (const [tiene, config, sale] of [
  ["nombre y no mail", { "user.name": "Ana" }, "Ana <trama@localhost>"],
  ["mail y no nombre", { "user.email": "ana@casa" }, "trama <ana@casa>"],
] as const) {
  test(`con ${tiene} en git, se usa lo que la persona tiene y se completa sólo lo que falta`, async () => {
    const s = armar(SIN_IDENTIDAD);
    await integrada(s);
    for (const [k, v] of Object.entries(config)) s.git("config", k, v);
    assert.equal(await cmdRevertir(s.pa, ID), 0, s.io());
    assert.equal(s.git("log", "-1", "--format=%an <%ae>").sal, sale);
    assert.equal(s.git("log", "-1", "--format=%cn <%ce>").sal, sale);
  });
}

test("un archivo ignorado idéntico al que trae la rama no frena; uno distinto, sí", async () => {
  const s = armar(IDENTIDAD);
  commit(s, { ".gitignore": "*.db\n" }, "ignora");
  corrida(s, { "datos/igual.db": "lo mismo\n", "datos/otro.db": "rama\n" });
  pon(s.ruta, "datos/igual.db", "lo mismo\n");
  pon(s.ruta, "datos/otro.db", "mío\n");
  assert.equal(await cmdIntegrar(s.x, ID), 79, s.io());
  assert.match(s.io(), /^ {4}datos\/otro\.db$/m);
  assert.doesNotMatch(s.io(), /igual\.db/);
  rmSync(path.join(s.ruta, "datos/otro.db"));
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  assert.equal(lee(s.ruta, "datos/igual.db"), "lo mismo\n");
  assert.equal(s.git("status", "--porcelain").sal, "");
});

// ---- tercera revisión

const NOTA = "salida\n";
/** Lo de la persona, llamado `salida`, donde el revert vuelve a crear la carpeta `salida/`. */
const SALIDAS: Record<string, { pone: (s: S, p: string) => void; sigue: (p: string) => boolean; skip?: boolean }> = {
  "un archivo": { pone: (_, p) => writeFileSync(p, "mío\n"), sigue: (p) => statSync(p, { throwIfNoEntry: false })?.isFile() === true && readFileSync(p, "utf8") === "mío\n" },
  "un enlace roto": { pone: (_, p) => symlinkSync("no-hay", p), sigue: (p) => enlace(p) === "no-hay", skip: process.platform === "win32" },
  "un enlace a una carpeta con ese mismo archivo": {
    pone: (s, p) => (pon(s.raiz, "aparte/ejemplo.txt", "e\n"), symlinkSync(path.join(s.raiz, "aparte"), p)),
    sigue: (p) => enlace(p).endsWith("aparte"),
    skip: process.platform === "win32",
  },
};
const enlace = (p: string) => {
  try {
    return readlinkSync(p);
  } catch {
    return "";
  }
};

for (const [que, { pone, sigue, skip }] of Object.entries(SALIDAS)) {
  test(`${que} ignorado donde va una carpeta: revertir (89), integrar (79) y el rebase en el puesto (86) no lo pisan`, { skip }, async () => {
    // revertir: la rama sacó la carpeta
    let s = armar(IDENTIDAD);
    commit(s, { "salida/ejemplo.txt": "e\n" }, "con carpeta");
    const { wt } = corrida(s, { "c.txt": "c\n" });
    s.en(wt, "rm", "-qr", "salida");
    commit(s, { ".gitignore": NOTA }, "saca la carpeta", wt);
    assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
    let p = path.join(s.ruta, "salida");
    rmSync(p, { recursive: true, force: true });
    pone(s, p);
    const rcRevertir = await cmdRevertir(s.pa, ID);
    assert.ok(sigue(p), `revertir: ${s.io()}`);
    assert.equal(rcRevertir, 89, s.io());
    assert.match(s.io(), /^ {4}salida$/m);

    // integrar: la rama agrega la carpeta
    s = armar(IDENTIDAD);
    commit(s, { ".gitignore": NOTA }, "ignora");
    corrida(s, { "salida/ejemplo.txt": "e\n" });
    p = path.join(s.ruta, "salida");
    pone(s, p);
    const rcIntegrar = await cmdIntegrar(s.x, ID);
    assert.ok(sigue(p), `integrar: ${s.io()}`);
    assert.equal(rcIntegrar, 79, s.io());

    // el rebase en el puesto: main agregó la carpeta
    s = armar(IDENTIDAD);
    commit(s, { ".gitignore": NOTA }, "ignora");
    const c = corrida(s, { "c.txt": "c\n" });
    commit(s, { "salida/ejemplo.txt": "e\n" }, "main agrega la carpeta");
    p = path.join(c.wt, "salida");
    pone(s, p);
    const rcPuesto = await cmdIntegrar(s.x, ID);
    assert.ok(sigue(p), `puesto: ${s.io()}`);
    assert.equal(rcPuesto, 86, s.io());
  });
}

/** Una integración de dos commits: el revert deshace primero el de `d.txt` y después el de `c.txt`. */
async function integradaDeDos(s: S) {
  const { wt } = corrida(s, { "c.txt": "c\n" });
  commit(s, { "d.txt": "d\n" }, "otro", wt);
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  s.limpiarIo();
}

test("si la persona suma algo con el revert por la mitad, no se cancela: queda a medias, no se borra y dice cómo seguir", posix, async () => {
  const s = armar(IDENTIDAD);
  await integradaDeDos(s);
  const antes = commit(s, { "c.txt": "después\n" }, "toca c");
  // el segundo commit choca, y ahí mismo la persona suma lo suyo
  const pa = conGitQueMeteMano(s, `[ -n "$YA" ] || { YA=1 "$0" "$@"; rc=$?; echo mío > '${s.ruta}/tarde.md'; "$0" -C '${s.ruta}' add tarde.md; exit $rc; }`);
  assert.equal(await cmdRevertir(pa, ID), 1, s.io());
  assert.ok(existsSync(path.join(s.ruta, "tarde.md")), s.io());
  assert.equal(lee(s.ruta, "tarde.md"), "mío\n");
  assert.doesNotMatch(s.io(), /quedó como estaba/);
  assert.match(s.io(), /quedó por la mitad/);
  assert.match(s.io(), /tarde\.md/);
  // lo que dice que hay que hacer, hecho tal cual, vuelve todo para atrás sin perder lo de la persona
  const pasos = [...s.io().matchAll(/\((git -C [^)]+)\)/g)].map((m) => m[1]!);
  assert.equal(pasos.length, 2, s.io());
  for (const c of pasos) assert.equal(spawnSync("sh", ["-c", c], { env: s.pa.env as NodeJS.ProcessEnv }).status, 0, c);
  assert.equal(s.git("rev-parse", "HEAD").sal, antes);
  assert.equal(lee(s.ruta, "tarde.md"), "mío\n");
  assert.equal(s.git("status", "--porcelain").sal, "?? tarde.md");
});

test("un cambio sin sumar que no se cruza sobrevive a cancelar un revert que iba por la mitad", async () => {
  const s = armar(IDENTIDAD);
  await integradaDeDos(s);
  const antes = commit(s, { "c.txt": "después\n" }, "toca c");
  pon(s.ruta, "b.txt", "b mío\n");
  assert.equal(await cmdRevertir(s.pa, ID), 90, s.io());
  assert.equal(s.git("rev-parse", "HEAD").sal, antes);
  assert.equal(lee(s.ruta, "b.txt"), "b mío\n");
  assert.equal(s.en(s.ruta, "status", "--porcelain").sal, "M b.txt");
});

test("si cancelar el revert no sale bien, no dice que quedó como estaba", posix, async () => {
  const s = armar(IDENTIDAD);
  await integradaDeDos(s);
  commit(s, { "c.txt": "después\n" }, "toca c");
  const pa = conGitQueMeteMano(s, ":", '*" revert --abort "*) echo no pude >&2; exit 1 ;;');
  assert.equal(await cmdRevertir(pa, ID), 1, s.io());
  assert.doesNotMatch(s.io(), /quedó como estaba/);
  assert.match(s.io(), /no pude/);
});

test("un revert que la persona empezó justo antes que el nuestro no se cancela ni se olvida", posix, async () => {
  const s = armar(IDENTIDAD);
  await integrada(s);
  commit(s, { "a.txt": "uno\n" }, "uno");
  const suyo = s.git("rev-parse", "HEAD").sal;
  commit(s, { "a.txt": "dos\n" }, "dos");
  // el suyo choca y ya resolvió una parte
  const pa = conGitQueMeteMano(s, `"$0" -C '${s.ruta}' revert ${suyo} >/dev/null 2>&1; echo resuelto > '${s.ruta}/a.txt'`);
  assert.equal(await cmdRevertir(pa, ID), 1, s.io());
  assert.equal(lee(s.ruta, "a.txt"), "resuelto\n");
  assert.equal(s.git("rev-parse", "REVERT_HEAD").sal, suyo);
  assert.equal(existsSync(path.join(s.ruta, ".git", "sequencer")), false, "lo nuestro no queda mezclado con lo suyo");
  assert.match(s.io(), /hay un revert a medias/);
});

test("mirar si los ignorados son idénticos cuesta lo mismo con uno que con muchos", posix, async () => {
  const cuenta = async (n: number) => {
    const s = armar(IDENTIDAD);
    commit(s, { ".gitignore": "*.db\n" }, "ignora");
    const suyos = Object.fromEntries(Array.from({ length: n }, (_, i) => [`datos ñ/${i}.db`, `${i}\n`]));
    const { punta } = corrida(s, { ...suyos, "datos ñ/distinto.db": "rama\n" });
    for (const [rel, texto] of Object.entries(suyos)) pon(s.ruta, rel, texto);
    pon(s.ruta, "datos ñ/distinto.db", "mío\n");
    const registro = path.join(s.raiz, "llamadas");
    const x = { ...s.x, pa: conGitQueMeteMano(s, ":", `*) echo x >> '${registro}' ;;`) };
    const r = await sinGuardarQueChoca(x, "main", punta, { queda: punta });
    assert.deepEqual(r, { chocan: ["datos ñ/distinto.db"], iguales: Object.keys(suyos).sort() });
    return readFileSync(registro, "utf8").length;
  };
  assert.equal(await cuenta(8), await cuenta(1));
});
