// Un worker sin git trabaja sobre los archivos originales. Con git ausente o que falla no arranca nada; en una carpeta sin git (o sin
// commits), que hay quien la tiene así a propósito, corre como siempre pero lo dice al lanzar y en el RESULTADO. Repos inventados en un tmp.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import { estadoGit, type Proyecto } from "../electron/cli/pa/worktrees.ts";
import { testPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-sin-git-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
let seq = 0;
const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-C", cwd, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8", windowsHide: true });

type Caso = "con commits" | "sin commits" | "sin repo" | "roto" | "rama rota";
function armar(caso: Caso, extra: Record<string, string> = {}) {
  const base = path.join(raiz, `c${++seq}`);
  const ruta = path.join(base, "demo");
  mkdirSync(ruta, { recursive: true });
  writeFileSync(path.join(ruta, "mio.txt"), "original\n");
  if (caso !== "sin repo") git(ruta, "init", "-q", "-b", "main");
  if (caso === "con commits" || caso === "roto" || caso === "rama rota") git(ruta, "commit", "-q", "--allow-empty", "-m", "init");
  if (caso === "roto") writeFileSync(path.join(ruta, ".git", "HEAD"), "basura\n");
  if (caso === "rama rota") writeFileSync(path.join(ruta, ".git", "refs", "heads", "main"), "");
  const claude = path.join(base, "claude");
  writeFileSync(claude, "#!/bin/sh\necho 9.9.9\n");
  chmodSync(claude, 0o755);
  const registry = path.join(base, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: ruta }] }));
  const state = path.join(base, "estado");
  const env: Record<string, string | undefined> = {
    HOME: base, USERPROFILE: base, XDG_CONFIG_HOME: path.join(base, ".config"), HILOS_STATE: path.join(base, "hilos"), CLAUDE_CONFIG_DIR: path.join(base, "claude-config"),
    PA_STATE: state, PROYECTOS_REGISTRY: registry, TRAMA_MODELOS: path.join(base, "no.json"), PA_MEMINFO: path.join(base, "no-hay"), PA_TIPO: "codigo-acotado", PA_JEFE: "",
    PA_JEFE_ID: "", PA_REPARTO: "0", PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...extra,
  };
  const corridas: string[] = [];
  const pa = async (args: string[] = []) => {
    let err = "";
    let out = "";
    const deps = { claudeConSesion: () => true, esEjecutable: () => true, proyecto: { lanzar: lanzarProyecto({ claude, senalesProceso: false, ejecutar: async (lz) => {
      corridas.push(lz.c.rutaTrabajo);
      writeFileSync(lz.out, JSON.stringify({ type: "result", subtype: "success", session_id: lz.c.sid, result: "RESULTADO: listo\nARCHIVOS: mio.txt" }));
      return 0;
    } }) } } as unknown as Deps;
    const rc = await main(["demo", "-m", "claude-opus-5-6", "--force", ...args, "tarea"], { ...env, PA_TS: `20270101-000000-${seq}` }, { out: (t) => void (out += t), err: (t) => void (err += t) }, deps);
    return { rc, err, out };
  };
  const proy = (): Proyecto => ({ pa: prologo([], env, { out: () => {}, err: () => {} }), proyecto: "demo", ruta, slug: "demo", dir: path.join(state, "demo"), ts: "x" });
  return { ruta, pa, corridas, proy, state };
}

const AVISO = /trabajó directo sobre tus archivos, sin copia para volver atrás/;
// Sin la configuración de la máquina: el Windows de la CI trae `safe.directory = *` ahí, y con eso git no se queja nunca.
const OTRO_DUENO = { GIT_TEST_ASSUME_DIFFERENT_OWNER: "1", GIT_CONFIG_NOSYSTEM: "1" };
const SIN_GIT = () => ({ PATH: path.join(raiz, "no-hay-nada"), Path: path.join(raiz, "no-hay-nada") });

test("estadoGit: cada motivo por separado", async () => {
  const de = async (c: Caso, extra: Record<string, string> = {}) => (await estadoGit(armar(c, extra).proy())).estado;
  assert.equal(await de("con commits"), "ok");
  assert.equal(await de("sin commits"), "sin-commits");
  assert.equal(await de("sin repo"), "sin-repo");
  assert.equal(await de("roto"), "error", "hay un .git pero git no lo entiende");
  assert.equal(await de("rama rota"), "error", "la rama existe y no se puede leer: no es un repo sin commits");
  assert.equal(await de("con commits", OTRO_DUENO), "error", "dubious ownership");
  assert.equal(await de("con commits", SIN_GIT()), "sin-git");
  assert.equal(await de("sin repo", SIN_GIT()), "sin-git");
});

testPosix("git falta o falla: no arranca nada, no toca los originales y dice qué hacer", async () => {
  for (const [caso, extra, dice] of [
    ["con commits", SIN_GIT(), /no encuentro git.*https:\/\/git-scm\.com\/downloads/s],
    ["con commits", OTRO_DUENO, /otro usuario.*safe\.directory/s],
    ["roto", {}, /git no pudo leer/],
  ] as const) {
    for (const args of [[], ["--async"], ["--aca"]]) {
      const t = armar(caso, extra);
      const r = await t.pa(args);
      assert.equal(r.rc, 87, `${caso} ${args}: ${r.err}`);
      assert.match(r.err, dice);
      assert.deepEqual(t.corridas, []);
      assert.doesNotMatch(r.out, /lanzado/);
    }
  }
});

testPosix("carpeta sin git o sin commits: corre como siempre, lo avisa al lanzar y en el RESULTADO, y no crea un repo", async () => {
  for (const caso of ["sin repo", "sin commits"] as const) {
    const t = armar(caso);
    const r = await t.pa();
    assert.equal(r.rc, 0, r.err);
    assert.deepEqual(t.corridas, [t.ruta]);
    assert.match(r.err, /va a trabajar directo sobre tus archivos, sin copia para volver atrás/);
    assert.match(r.out, new RegExp(`RESULTADO: listo\\n.*${AVISO.source}`));
    assert.equal(existsSync(path.join(t.ruta, ".git")), caso === "sin commits");
  }
});

testPosix("con git, y en las consultas de sólo lectura, no se avisa nada", async () => {
  const t = armar("con commits");
  const r = await t.pa();
  assert.equal(r.rc, 0, r.err);
  assert.notEqual(t.corridas[0], t.ruta);
  assert.doesNotMatch(r.err + r.out, /directo sobre tus archivos/);
  for (const [caso, extra] of [["sin repo", {}], ["con commits", OTRO_DUENO]] as const) {
    const l = armar(caso, extra);
    const s = await l.pa(["--leer"]);
    assert.equal(s.rc, 0, s.err);
    assert.doesNotMatch(s.err + s.out, /directo sobre tus archivos/);
  }
});
