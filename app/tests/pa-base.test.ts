// `pa <proy> --base <rama>`: la rama del worker nace desde otra rama local, y lo que esa rama ya traía no se cuenta como suyo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { argsHijo } from "../electron/cli/pa/async.ts";
import { main } from "../electron/cli/pa/cli.ts";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import type { Llamada } from "../electron/cli/pa/opciones.ts";
import { commitsPendientes, fijarProyecto } from "../electron/cli/pa/ramas-base.ts";
import { cmdIntegrar } from "../electron/cli/pa/ramas.ts";
import { tocadosDe } from "../electron/cli/pa/revisar-resultado.ts";
import { podarRamasVaciasDeProyecto, prepararWorktree, type Proyecto } from "../electron/cli/pa/worktrees.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raices: string[] = [];
after(() => raices.forEach((r) => rmSync(r, { recursive: true, force: true })));

const ID = "20261110-100000-1";

/** Un proyecto en main con la rama `union`, que lleva un commit que main no tiene. */
function armar() {
  const raiz = realpathSync(carpetaTemporal("pa-base-"));
  raices.push(raiz);
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta);
  const nada = path.join(raiz, "sin-config");
  writeFileSync(nada, "");
  const env: Env = {
    HOME: raiz, USERPROFILE: raiz, PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GIT_CONFIG_GLOBAL: nada, GIT_CONFIG_SYSTEM: nada,
    PA_STATE: path.join(raiz, "estado"), PA_PROJ: path.join(raiz, "proj"), PA_MEMINFO: path.join(raiz, "no-hay-meminfo"),
    PROYECTOS_REGISTRY: path.join(raiz, "registry.json"), TRAMA_EMPUJE: path.join(raiz, "no-hay.json"),
  };
  const git = (dir: string, ...a: string[]) => {
    const r = spawnSync("git", ["-c", "core.autocrlf=false", ...a], { cwd: dir, encoding: "utf8", env: env as NodeJS.ProcessEnv, windowsHide: true });
    assert.equal(r.status, 0, `git ${a.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const commit = (archivo: string, dir = ruta) => {
    writeFileSync(path.join(dir, archivo), `${archivo}\n`);
    git(dir, "add", "--", archivo);
    git(dir, "commit", "-qm", archivo);
    return git(dir, "rev-parse", "HEAD");
  };
  git(ruta, "init", "-q", "-b", "main");
  git(ruta, "config", "user.email", "a@b");
  git(ruta, "config", "user.name", "x");
  commit("inicio.txt");
  git(ruta, "checkout", "-qb", "union");
  const union = commit("de-la-base.txt");
  git(ruta, "checkout", "-q", "main");
  writeFileSync(path.join(raiz, "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: ruta }] }));
  let salida = "";
  const io = { out: (s: string) => (salida += s), err: (s: string) => (salida += s) };
  const x = fijarProyecto(prologo([], env, io), "demo", ruta);
  mkdirSync(x.dir, { recursive: true });
  const proy = (ts: string): Proyecto => ({ pa: x.pa, proyecto: "demo", ruta, slug: x.slug, dir: x.dir, ts });
  return { env, ruta, union, git, commit, x, proy, io: () => salida };
}

async function lanzada(s: ReturnType<typeof armar>) {
  const t = await prepararWorktree(s.proy(ID), "", "1", { desde: "union" });
  assert.equal(t.codigo, 0, s.io());
  writeFileSync(path.join(s.x.dir, `${ID}.corrida`), `ruta_trabajo=${t.rutaTrabajo}\nrama=${t.rama}\nbase=${t.base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  return t;
}

test("--base: la rama nace desde esa rama y sin commits propios no cuenta nada", async () => {
  const s = armar();
  const t = await lanzada(s);
  assert.equal(t.base, s.union);
  assert.equal(s.git(t.rutaTrabajo, "rev-parse", "HEAD"), s.union);
  assert.equal(await commitsPendientes(s.x, s.ruta, t.rama), 0, "lo de la base no es suyo");
  s.git(t.rutaTrabajo, "checkout", "-q", "--detach");
  assert.deepEqual(await podarRamasVaciasDeProyecto(s.proy("20261110-110000-2")), [t.rama]);
});

test("--base: cuenta y ve sólo lo suyo, e integrar frena mientras la base no esté en main", async () => {
  const s = armar();
  const t = await lanzada(s);
  s.commit("propio.txt", t.rutaTrabajo);
  assert.equal(await commitsPendientes(s.x, s.ruta, t.rama), 1);
  assert.deepEqual((await tocadosDe({ env: s.env }, t.rutaTrabajo))?.rama, ["propio.txt"]);

  const antes = s.git(s.ruta, "rev-parse", "HEAD");
  assert.equal(await cmdIntegrar(s.x, ID), 86, s.io());
  assert.match(s.io(), /salió de otra rama \(--base\) con 1 commit/);
  assert.equal(s.git(s.ruta, "rev-parse", "HEAD"), antes);

  s.git(s.ruta, "merge", "-q", "--ff-only", "union");
  assert.equal(await cmdIntegrar(s.x, ID), 0, s.io());
  assert.equal(readFileSync(path.join(s.ruta, "propio.txt"), "utf8"), "propio.txt\n");
});

test("--base: una rama que no existe se rechaza sin lanzar, y la opción llega al hijo de --async", async () => {
  const s = armar();
  let l: Llamada | null = null;
  const correr = (rama: string) =>
    main(["demo", "--sin-jefe", "-m", "claude-haiku-5-5", "--base", rama, "hacé algo"], s.env, { out: () => {}, err: () => {} }, { proyecto: { lanzar: (x) => ((l = x), 0) } });
  assert.equal(await correr("no-existe"), 2);
  assert.equal(l, null);
  assert.equal(await correr("union"), 0);
  assert.equal((l as Llamada | null)?.baseRama, "union");
  const hijo = argsHijo({ proyecto: "demo", modelo: "m", baseRama: "union", tarea: "t" });
  assert.deepEqual(hijo.slice(hijo.indexOf("--base"), hijo.indexOf("--base") + 2), ["--base", "union"]);
});
