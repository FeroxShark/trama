// `--seguir` sobre una corrida que ya entró a main: su `.corrida` y su rama no están, así que va a un worktree nuevo desde la rama
// principal, nunca al tree principal (salvo con --aca). Pasa por `pa` entero, con el motor de mentira.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import { testPosix as test } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("seguir-integrada-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
let seq = 0;

function armar() {
  const base = path.join(raiz, `c${++seq}`);
  const ruta = path.join(base, "demo");
  mkdirSync(ruta, { recursive: true });
  const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-C", cwd, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" }).stdout.trim();
  git(ruta, "init", "-q", "-b", "main");
  git(ruta, "commit", "-q", "--allow-empty", "-m", "init");
  const claude = path.join(base, "claude");
  writeFileSync(claude, "#!/bin/sh\necho 9.9.9\n");
  chmodSync(claude, 0o755);
  const registry = path.join(base, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: ruta }] }));
  const state = path.join(base, "estado");
  const env = {
    HOME: base, USERPROFILE: base, XDG_CONFIG_HOME: path.join(base, ".config"), HILOS_STATE: path.join(base, "hilos"), CLAUDE_CONFIG_DIR: path.join(base, "claude-config"),
    PA_STATE: state, PROYECTOS_REGISTRY: registry, TRAMA_MODELOS: path.join(base, "no.json"), PA_MEMINFO: path.join(base, "no-hay"), PA_TIPO: "codigo-acotado", PA_JEFE: "",
    PA_JEFE_ID: "", PA_REPARTO: "0", PATH: `${base}:/usr/bin:/bin`,
  };
  const corridas: { id: string; cwd: string; rama: string }[] = [];
  const pa = async (id: string, args: string[]) => {
    let err = "";
    const deps = { claudeConSesion: () => true, esEjecutable: () => true, proyecto: { lanzar: lanzarProyecto({ claude, senalesProceso: false, ejecutar: async (lz) => {
      corridas.push({ id: lz.c.ts, cwd: lz.c.rutaTrabajo, rama: lz.c.rama });
      writeFileSync(lz.out, JSON.stringify({ type: "result", subtype: "success", session_id: lz.c.sid, result: "RESULTADO: listo" }));
      return 0;
    } }) } } as unknown as Deps;
    const rc = await main(["demo", "-m", "claude-opus-5-6", "--force", ...args], { ...env, PA_TS: id }, { out: () => {}, err: (t) => void (err += t) }, deps);
    return { rc, err };
  };
  const dir = path.join(state, "demo");
  /** Lo que deja `--integrar`: sin la rama ni su `.corrida`; el `.sid` y el `.hilo` quedan. */
  const integrar = (id: string) => {
    const c = corridas.find((x) => x.id === id)!;
    if (existsSync(path.join(c.cwd, ".git")) && c.rama) {
      git(c.cwd, "checkout", "-q", "--detach");
      spawnSync("git", ["-C", ruta, "branch", "-q", "-D", c.rama]);
    }
    rmSync(path.join(dir, `${id}.corrida`), { force: true });
  };
  const campo = (id: string, ext: string, k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(readFileSync(path.join(dir, `${id}.${ext}`), "utf8"))?.[1];
  return { ruta, git, pa, dir, corridas, integrar, campo };
}

const UNO = "20270101-000000-1";
const DOS = "20270101-000000-2";

test("integrada: worktree nuevo desde main, con rama propia, y lo dice; nunca el tree principal", async () => {
  const t = armar();
  assert.equal((await t.pa(UNO, ["tarea"])).rc, 0);
  t.integrar(UNO);
  t.git(t.ruta, "commit", "-q", "--allow-empty", "-m", "entró");
  const r = await t.pa(DOS, ["--seguir", "--id", UNO, "seguí"]);
  assert.equal(r.rc, 0, r.err);
  const nueva = t.corridas[1]!;
  assert.notEqual(nueva.cwd, t.ruta);
  assert.equal(nueva.rama, `pa/demo/${DOS}`);
  assert.equal(t.campo(DOS, "corrida", "base"), t.git(t.ruta, "rev-parse", "main"));
  assert.match(r.err, new RegExp(`la rama de la corrida ${UNO} ya no está .*worktree nuevo desde la rama principal, pa/demo/${DOS}\\.`));
  // dueña de su rama (`--ramas` la lista), sin perder de qué corrida viene (medición del retrabajo)
  assert.equal(t.campo(DOS, "corrida", "origen"), "");
  assert.equal(t.campo(DOS, "hilo", "origen"), UNO);
});

test("la que corrió con --aca y se sigue sin él va a un worktree; con --aca, al tree principal", async () => {
  const t = armar();
  assert.equal((await t.pa(UNO, ["--aca", "tarea"])).rc, 0);
  assert.equal(t.corridas[0]!.cwd, t.ruta);
  assert.equal((await t.pa(DOS, ["--seguir", "--id", UNO, "seguí"])).rc, 0);
  assert.notEqual(t.corridas[1]!.cwd, t.ruta);
  assert.equal((await t.pa("20270101-000000-3", ["--aca", "--seguir", "--id", UNO, "seguí"])).rc, 0);
  assert.equal(t.corridas[2]!.cwd, t.ruta);
});
