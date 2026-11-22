// El commit de pa por un worker de codex: qué rutas entran (función pura), el commit de verdad en un repo temporal y que el párrafo
// de «no commitees» sale sólo en codex sin --leer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { commitearCambiosWorker, mensajeCommitWorker, rutasACommitear } from "../electron/cli/pa/commit-worker.ts";
import { armarLlamada, TXT_CODEX_SIN_GIT, type DatosLlamada } from "../electron/cli/pa/motores/llamada.ts";

test("rutasACommitear: modificados y nuevos sí; build, cachés y excluidos no; renombres con las dos puntas", () => {
  const r = rutasACommitear([" M src/a.ts", "?? src/nuevo.ts", "?? node_modules", "?? app/node_modules/", "?? target/", "?? dir/", " D viejo.ts", "R  de.ts -> a.ts", "?? cache-x"], ["cache-x"]);
  assert.deepEqual(r, ["src/a.ts", "src/nuevo.ts", "dir", "viejo.ts", "de.ts", "a.ts"]);
  assert.deepEqual(rutasACommitear([]), []);
  assert.deepEqual(rutasACommitear(["?? node_modules"]), []);
});

test("mensajeCommitWorker", () => assert.equal(mensajeCommitWorker("2026-1"), "pa: cambios del worker (2026-1)"));

const git = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8", windowsHide: true });

test("commitearCambiosWorker commitea lo del worker y deja afuera node_modules", async () => {
  const wt = mkdtempSync(path.join(os.tmpdir(), "commit-worker-"));
  try {
    git(wt, "init", "-q");
    git(wt, "config", "user.email", "t@t");
    git(wt, "config", "user.name", "t");
    writeFileSync(path.join(wt, "a.txt"), "uno\n");
    git(wt, "add", "a.txt");
    git(wt, "commit", "-q", "-m", "base");
    writeFileSync(path.join(wt, "a.txt"), "dos\n");
    writeFileSync(path.join(wt, "b.txt"), "nuevo\n");
    mkdirSync(path.join(wt, "node_modules"));
    writeFileSync(path.join(wt, "node_modules", "x.js"), "x");
    const avisos: string[] = [];
    const n = await commitearCambiosWorker({ wt, id: "ID1", state: os.tmpdir(), env: process.env, err: (s) => avisos.push(s) });
    assert.equal(n, 2);
    assert.deepEqual(avisos, []);
    assert.equal(git(wt, "log", "-1", "--format=%s").trim(), "pa: cambios del worker (ID1)");
    assert.deepEqual(git(wt, "show", "--name-only", "--format=", "HEAD").trim().split("\n").sort(), ["a.txt", "b.txt"]);
    // sin nada sucio no hace otro commit
    assert.equal(await commitearCambiosWorker({ wt, id: "ID2", state: os.tmpdir(), env: process.env, err: (s) => avisos.push(s) }), 0);
  } finally {
    rmSync(wt, { recursive: true, force: true });
  }
});

test("commitearCambiosWorker: si el commit falla avisa por stderr y no tira", async () => {
  const wt = mkdtempSync(path.join(os.tmpdir(), "commit-worker-"));
  try {
    git(wt, "init", "-q");
    writeFileSync(path.join(wt, "a.txt"), "x\n");
    const avisos: string[] = [];
    // sin identidad de git el commit falla
    const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(wt, "nada"), GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "", GIT_AUTHOR_EMAIL: "", GIT_COMMITTER_NAME: "", GIT_COMMITTER_EMAIL: "", EMAIL: "" };
    const n = await commitearCambiosWorker({ wt, id: "ID3", state: os.tmpdir(), env, err: (s) => avisos.push(s) });
    if (n === 0) assert.match(avisos.join(""), /no pude commitear los cambios del worker \(ID3\)/);
  } finally {
    rmSync(wt, { recursive: true, force: true });
  }
});

function datos(motor: DatosLlamada["motor"], extra: Partial<DatosLlamada> = {}): DatosLlamada {
  const r = mkdtempSync(path.join(os.tmpdir(), "llamada-sin-git-"));
  return {
    motor,
    modelo: motor === "codex" ? "codex:gpt-6-luna-medium" : motor === "agy" ? "agy:claude-opus-5-5-high" : "dsh:deepseek/deepseek-v4-flash",
    contrato: "CONTRATO",
    prompt: "TAREA",
    rutaTrabajo: path.join(r, "wt"),
    ruta: path.join(r, "proy"),
    rama: "pa/x/1",
    dir: path.join(r, "estado"),
    ts: "20261121-000000-1",
    hb: path.join(r, "hb"),
    mapaProy: path.join(r, "mapa.md"),
    env: { HOME: path.join(r, "home"), PATH: os.tmpdir(), TRAMA_CLAVES: path.join(r, "claves.env"), OPENCODE_API_KEY: "" },
    io: { err: () => {} },
    gitComun: () => "",
    plat: "linux",
    ...extra,
  };
}

const prompt = (d: DatosLlamada) => {
  const l = armarLlamada(d);
  return l.args.join("\n") + (l.tareaArchivo?.texto ?? "");
};

test("el párrafo de «no commitees» sale sólo en codex sin --leer (y con sinGit)", () => {
  assert.ok(prompt(datos("codex", { sinGit: true })).includes(TXT_CODEX_SIN_GIT));
  assert.ok(!prompt(datos("codex", { sinGit: true, leer: true })).includes(TXT_CODEX_SIN_GIT));
  assert.ok(!prompt(datos("codex")).includes(TXT_CODEX_SIN_GIT));
  assert.ok(!prompt(datos("agy", { sinGit: true })).includes(TXT_CODEX_SIN_GIT));
  assert.ok(!prompt(datos("dsh", { sinGit: true })).includes(TXT_CODEX_SIN_GIT));
  assert.match(TXT_CODEX_SIN_GIT, /git add.*git commit/);
});
