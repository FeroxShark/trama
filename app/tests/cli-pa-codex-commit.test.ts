import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { enlazarDir } from "../electron/cli/base/enlaces.ts";
import { gitOk } from "../electron/cli/base/git.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { contratoClaude, lanzarClaude, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { armarLlamada, contratoBase, type DatosLlamada, type Llamada } from "../electron/cli/pa/motores/llamada.ts";
import { compactarResultado } from "../electron/avisos-worker.ts";
import { rutasParaCommit } from "../electron/cli/pa/worktrees.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function carpeta(t: TestContext): string {
  const raiz = realpathSync(carpetaTemporal("pa-codex-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  return raiz;
}

const textoPrompt = (l: Llamada): string => l.json === "agy"
  ? JSON.parse(l.stdin!).message.content[0].text
  : l.stdin ?? l.tareaArchivo!.texto;

function datosLlamada(raiz: string): DatosLlamada {
  return {
    motor: "codex", modelo: "codex:gpt-6-sol-high", contrato: contratoBase("codex"), prompt: "Hacé el cambio.",
    rutaTrabajo: raiz, ruta: raiz, rama: "pa/demo/1", dir: raiz, ts: "1", hb: path.join(raiz, "hb"),
    mapaProy: path.join(raiz, "mapa"), env: { CLAUDE_CONFIG_DIR: raiz }, io: { err: () => {} },
  };
}

test("elige rutas literales de altas, bajas y cambios, sin cachés ni directorios sueltos", () => {
  assert.deepEqual(rutasParaCommit([
    " M con espacios.ts", "M  con\nsalto.txt", " D borrado.txt", "?? nuevo -> archivo.ts", "?? nuevo/[a].ts",
    "?? app/node_modules", "?? app/node_modules/b.js", "?? dist/salida.js", "?? dist.txt", "?? repo-anidado/", "",
  ], ["app/node_modules", "dist"]), [
    "con espacios.ts", "con\nsalto.txt", "borrado.txt", "nuevo -> archivo.ts", "nuevo/[a].ts", "dist.txt",
  ]);
});

test("el contrato de Codex conserva la instrucción de commit y distingue el modo lectura", async (t) => {
  const { pa, c } = await repo(t);
  const datos = datosLlamada(c.rutaTrabajo);
  const prompt = textoPrompt(armarLlamada({ ...datos, contrato: contratoClaude(pa, c) }));
  const instruccion = /Commiteá ANTES de cualquier comando largo \(tests, builds\), no al final/;
  assert.match(contratoBase("claude"), instruccion);
  assert.match(prompt, instruccion);
  assert.match(prompt, /Agregá los archivos que tocaste, uno por uno/);
  assert.doesNotMatch(prompt, /No corras `git add` ni `git commit`|pa los commitea al terminar|sockets locales/);
  const lectura = contratoClaude(pa, { ...c, leer: true });
  assert.match(lectura, /Modo LECTURA:.*No escribís nada.*web_search/);
  assert.doesNotMatch(lectura, /WebSearch y WebFetch/);
});

test("Codex y agy pasan 40 000 caracteres por stdin también para Windows", () => {
  const raiz = "C:\\Prueba";
  const prompt = "á\n".repeat(20_000);
  const datos = { ...datosLlamada(raiz), plat: "win32" as const, prompt, hb: path.win32.join(raiz, "hb"), mapaProy: path.win32.join(raiz, "mapa") };
  const codex = armarLlamada(datos);
  const agy = armarLlamada({ ...datos, motor: "agy", modelo: "gemini-4-neon-high" });
  assert.equal(codex.args.at(-1), "-");
  assert.deepEqual(agy.args.slice(0, 2), ["--input-format", "stream-json"]);
  for (const l of [codex, agy]) {
    assert.ok(l.args.join(" ").length < 8191);
    assert.ok(textoPrompt(l).includes(`TAREA:\n${prompt}`));
  }
});

test("Codex omite el AGENTS.md del cwd y el CLAUDE.md del dueño tiene el mismo tope que AGENTS.md", (t) => {
  const raiz = carpeta(t);
  const datos = datosLlamada(raiz);
  const rutaTrabajo = path.join(raiz, "worktree");
  mkdirSync(rutaTrabajo);
  writeFileSync(path.join(raiz, "AGENTS.md"), "Reglas del principal.\n");
  writeFileSync(path.join(rutaTrabajo, "AGENTS.md"), "Reglas del worktree.\n");
  writeFileSync(path.join(raiz, "CLAUDE.md"), "🧶".repeat(24) + "fuera del tope\n");
  const env = { ...datos.env, PA_AGENTS_MAX: "24" };
  const p = textoPrompt(armarLlamada({ ...datos, rutaTrabajo, env }));
  assert.doesNotMatch(p, /AGENTS\.md|Reglas del (principal|worktree)|fuera del tope/);
  assert.match(p, new RegExp(`${"🧶".repeat(24)}\\n\\[… truncado`));
  const agy = textoPrompt(armarLlamada({ ...datos, rutaTrabajo, env, motor: "agy", modelo: "gemini-4-neon-high" }));
  assert.match(agy, /Reglas del worktree/);
  rmSync(path.join(rutaTrabajo, "AGENTS.md"));
  assert.match(textoPrompt(armarLlamada({ ...datos, rutaTrabajo, env })), /Reglas del principal/);
});

async function repo(t: TestContext) {
  const raiz = carpeta(t);
  const ruta = path.join(raiz, "repo");
  const state = path.join(raiz, "estado");
  const rutaTrabajo = path.join(state, "worktrees", "demo");
  const ts = "20261121-010101-1";
  const rama = `pa/demo/${ts}`;
  const env = {
    ...process.env, PA_STATE: state, PA_PROJ: path.join(raiz, "sesiones"), CLAUDE_CONFIG_DIR: raiz,
    GIT_CONFIG_GLOBAL: path.join(raiz, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Prueba", GIT_COMMITTER_NAME: "Prueba", GIT_AUTHOR_EMAIL: "prueba@example.invalid", GIT_COMMITTER_EMAIL: "prueba@example.invalid",
  };
  const principal = (args: string[]) => gitOk(args, { cwd: ruta, env });
  const enWorktree = (args: string[]) => gitOk(args, { cwd: rutaTrabajo, env });
  mkdirSync(ruta);
  await principal(["init", "-q", "-b", "main", "--template="]);
  writeFileSync(path.join(ruta, ".gitignore"), "ignorado.txt\n/nuevo/dist/\n");
  writeFileSync(path.join(ruta, "borrar.txt"), "anterior\n");
  writeFileSync(path.join(ruta, "editar.txt"), "anterior\n");
  await principal(["add", "--", ".gitignore", "borrar.txt", "editar.txt"]);
  await principal(["commit", "-qm", "base"]);
  const base = await principal(["rev-parse", "HEAD"]);
  await principal(["worktree", "add", "-qb", rama, rutaTrabajo]);
  let out = "";
  let err = "";
  const pa = prologo([], env, { out: (s) => { out += s; }, err: (s) => { err += s; } });
  const c: Corrida = {
    proyecto: "demo", slug: "demo", ts, ruta, rutaTrabajo, rama, base, origen: "", puesto: "1", leer: false, usaWorktree: true,
    tengoLock: true, modelo: "codex:gpt-6-sol-high", motor: "codex", esfuerzo: "", cuenta: "chatgpt", tarea: "x", tareaJefe: "x",
    lanzo: "jefe", sid: "sesion", resume: false, conMcp: false, maxTurns: "", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: true,
  };
  const correr = (cambios: () => void) => lanzarClaude(pa, c, {
    senalesProceso: false,
    async ejecutar(l) {
      cambios();
      writeFileSync(l.out, JSON.stringify({ result: "RESULTADO: listo.\nDECISION: nada\nSIGUE: nada" }));
      return 0;
    },
  });
  return { pa, c, correr, enWorktree, principal, out: () => out, err: () => err };
}

test("el cierre de Codex commitea en la rama, antes de publicar el resultado", async (t) => {
  const { c, correr, enWorktree, principal, out } = await repo(t);
  const wt = c.rutaTrabajo;
  assert.equal(await correr(() => {
    rmSync(path.join(wt, "borrar.txt"));
    writeFileSync(path.join(wt, "editar.txt"), "cambio\n");
    writeFileSync(path.join(wt, "[a] ñ.txt"), "nuevo\n");
    writeFileSync(path.join(wt, "ignorado.txt"), "ignorado\n");
    mkdirSync(path.join(wt, "nuevo", "dist"), { recursive: true });
    writeFileSync(path.join(wt, "nuevo", "dist", "salida.js"), "generado\n");
    writeFileSync(path.join(wt, "nuevo", "fuente.ts"), "fuente\n");
    mkdirSync(path.join(c.ruta, "node_modules"));
    enlazarDir(path.join(c.ruta, "node_modules"), path.join(wt, "app", "node_modules"));
  }), 0);
  assert.equal(await enWorktree(["branch", "--show-current"]), c.rama);
  assert.equal(await enWorktree(["log", "-1", "--format=%s"]), `pa: cambios del worker (${c.ts})`);
  const archivos = await enWorktree(["show", "--format=", "--name-only", "-z", "HEAD"]);
  assert.deepEqual(archivos.split("\0").filter(Boolean).sort(), ["[a] ñ.txt", "borrar.txt", "editar.txt", "nuevo/fuente.ts"]);
  assert.equal(await principal(["rev-parse", "HEAD"]), c.base);
  assert.match(out(), /1 commit\(s\)/);
  assert.equal(await correr(() => {}), 0);
  assert.equal(await enWorktree(["rev-list", "--count", `${c.base}..HEAD`]), "1");
});

test("si falla el commit de cierre, avisa y conserva el código de la corrida y los cambios", async (t) => {
  const { pa, c, correr, enWorktree, err } = await repo(t);
  pa.env.GIT_COMMITTER_NAME = "";
  const nuevo = path.join(c.rutaTrabajo, "nuevo.txt");
  assert.equal(await correr(() => writeFileSync(nuevo, "trabajo\n")), 0);
  assert.match(err(), /no pude commitear los cambios del worker/);
  assert.match(readFileSync(path.join(pa.state, c.slug, `${c.ts}.listo`), "utf8"), /^rc=0$/m);
  assert.equal(await enWorktree(["rev-parse", "HEAD"]), c.base);
  assert.equal(readFileSync(nuevo, "utf8"), "trabajo\n");
});

test("un worker que termina bien con archivos sin commitear: el RESULTADO se lo dice al líder; con todo commiteado, nada", async (t) => {
  const { pa, c, correr, enWorktree } = await repo(t);
  Object.assign(c, { motor: "claude", modelo: "claude-sonnet-5-6" }); // sólo Codex commitea al cerrar
  const json = () => JSON.parse(readFileSync(path.join(pa.state, c.slug, `${c.ts}.json`), "utf8")).result as string;
  assert.equal(await correr(() => {
    writeFileSync(path.join(c.rutaTrabajo, "editar.txt"), "cambio\n");
    writeFileSync(path.join(c.rutaTrabajo, "olvidado.txt"), "nuevo\n");
  }), 0);
  assert.match(json(), /^RESULTADO: listo\.\npa: OJO: terminó con 2 archivo\(s\) sin commitear \(editar\.txt, olvidado\.txt\): a su rama le faltan.*--seguir --id 20261121-010101-1/);
  assert.ok(compactarResultado(json()).texto.includes("sin commitear (editar.txt, olvidado.txt)"), "llega en el aviso");
  await enWorktree(["add", "--", "editar.txt", "olvidado.txt"]);
  await enWorktree(["commit", "-qm", "todo"]);
  assert.equal(await correr(() => {}), 0);
  assert.doesNotMatch(json(), /sin commitear/);
});

test("una carpeta `target` o `dist` que git no ignora es código: sobrevive al cierre y entra en el commit de Codex", async (t) => {
  for (const motor of ["claude", "codex"]) {
    const { c, correr, enWorktree } = await repo(t);
    if (motor === "claude") Object.assign(c, { motor, modelo: "claude-sonnet-5-6" });
    const wt = c.rutaTrabajo;
    const poner = (rel: string) => (mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true }), writeFileSync(path.join(wt, rel), "x\n"));
    assert.equal(await correr(() => {
      for (const r of ["src/target/a.ts", "dist/index.ts", "nuevo/dist/salida.js", "cargo/target/CACHEDIR.TAG", "cargo/target/debug/bin", "py/__pycache__/a.pyc"]) poner(r);
    }), 0);
    const hay = (r: string) => existsSync(path.join(wt, r));
    assert.deepEqual([hay("src/target/a.ts"), hay("dist/index.ts")], [true, true], `${motor}: el código sigue`);
    assert.deepEqual([hay("nuevo/dist"), hay("cargo/target"), hay("py/__pycache__")], [false, false, false], `${motor}: lo compilado se va`);
    if (motor === "codex") assert.equal(await enWorktree(["show", "--format=", "--name-only", "HEAD"]), "dist/index.ts\nsrc/target/a.ts");
    else assert.equal(await enWorktree(["status", "--porcelain", "--untracked-files=all"]), "?? dist/index.ts\n?? src/target/a.ts");
  }
});
