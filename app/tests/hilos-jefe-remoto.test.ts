// Pedazo 5 de docs/diseno/workers-en-otra-maquina.md (Publicar el jefe de la corrida): las filas en cola, activas y finalizadas
// conservan el jefe remoto (`jefe_maquina`) en `.running`, `.corrida`, `.hilo` y en `pa --hilos --json`; las locales no cambian.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { ENV_JEFE_MAQUINA, ENV_WORKERS_REMOTOS } from "../electron/cli/pa/async.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { leerCampo } from "../electron/cli/pa/corridas.ts";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { cmdHilos } from "../electron/cli/pa/hilos.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-hilos-jefe-remoto-"));
after(() => rmSync(raiz, { recursive: true, force: true }));

let seq = 0;
function repoDemo(): { dir: string; state: string; env: Env; claude: string } {
  const base = path.join(raiz, `r${++seq}`);
  const home = path.join(base, "home");
  const proy = path.join(base, "demo");
  const state = path.join(base, "estado");
  const dir = path.join(state, "demo");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proy, { recursive: true });
  mkdirSync(dir, { recursive: true });
  spawnSync("git", ["-C", proy, "init", "-q", "-b", "main"], { windowsHide: true });
  spawnSync("git", ["-C", proy, "-c", "user.email=a@b", "-c", "user.name=x", "commit", "-q", "--allow-empty", "-m", "init"], { windowsHide: true });
  const registry = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  const env: Env = {
    HOME: home,
    USERPROFILE: home,
    USER: "persona",
    XDG_CONFIG_HOME: path.join(home, ".config"),
    PA_STATE: state,
    PROYECTOS_REGISTRY: registry,
    TRAMA_MODELOS: path.join(home, "no-hay.json"),
    PA_TIPO: "codigo-acotado", PA_JEFE: "",
    PA_JEFE_ID: "",
    PATH: process.env.PATH,
  };
  // `claude --version` falso para que `claudeSano` pase sin depender del claude real.
  const claude = path.join(home, process.platform === "win32" ? "claude.cmd" : "claude");
  writeFileSync(claude, process.platform === "win32" ? "@echo 9.9.9\r\n" : "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 });
  return { dir, state, env, claude };
}

const repartoFalso: Reparto = {
  ruta: "/falso/reparto",
  ejecutable: () => true,
  enfriado: async () => null,
  elegir: async () => ({ rc: 1, salida: "" }),
  tabla: async () => "",
  cuentaPara: async () => "",
  plan: () => 0,
};

type Fila = Record<string, unknown>;

async function hilos(env: Env): Promise<Map<string, Fila>> {
  let out = "";
  let err = "";
  const rc = await cmdHilos(prologo([], env, { out: (s) => (out += s), err: (s) => (err += s) }), ["--json", "--todo"]);
  assert.equal(rc, 0, err);
  return new Map((JSON.parse(out) as { hilos: Fila[] }).hilos.map((h) => [h.id as string, h]));
}

const jefeDe = (h: Fila | undefined) => ({ jefe: h?.jefe, jefe_id: h?.jefe_id, jefe_maquina: h?.jefe_maquina });
const REMOTO = { jefe: "Líder laptop", jefe_id: "sid-remoto", jefe_maquina: "laptop" };
const CAMPOS_REMOTOS = "jefe=Líder laptop\njefe_id=sid-remoto\njefe_maquina=laptop\n";

test("una corrida de jefe remoto lo conserva activa y finalizada con FALTA: .running, .corrida, .hilo y --hilos", async () => {
  const r = repoDemo();
  const id = "20261211-070000-1";
  const rastro = (ext: string) => path.join(r.dir, `${id}.${ext}`);
  let enMarcha: { running: string; corrida: string; hilo: string; fila: Fila | undefined } | null = null;
  const deps: Deps = {
    reparto: () => repartoFalso,
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: {
      lanzar: lanzarProyecto({
        senalesProceso: false,
        claude: r.claude,
        ejecutar: async (lz, { alArrancar }) => {
          alArrancar(process.pid);
          enMarcha = {
            running: leerCampo(lz.run, "jefe_maquina"),
            corrida: leerCampo(rastro("corrida"), "jefe_maquina"),
            hilo: leerCampo(rastro("hilo"), "jefe_maquina"),
            fila: (await hilos(r.env)).get(id),
          };
          writeFileSync(
            lz.out,
            JSON.stringify({
              type: "result",
              subtype: "success",
              is_error: false,
              session_id: lz.c.sid,
              result: "RESULTADO: frené\nARCHIVOS: ninguno\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: seguir\nFALTA: la clave del servidor",
              num_turns: 1,
              duration_ms: 50,
            }),
          );
          return 0;
        },
      }),
    },
  };
  let err = "";
  const rc = await main(
    ["demo", "-m", "claude-sonnet-5-5", "revisá el código"],
    {
      ...r.env,
      [ENV_WORKERS_REMOTOS]: "1",
      PA_ASYNC: "1",
      PA_TS: id,
      [ENV_JEFE_MAQUINA]: "laptop",
      PA_JEFE: "Líder laptop",
      PA_JEFE_ID: "sid-remoto",
    },
    { out: () => {}, err: (s) => (err += s) },
    deps,
  );
  assert.equal(rc, 0, err);

  const m = enMarcha as unknown as { running: string; corrida: string; hilo: string; fila: Fila };
  assert.deepEqual([m.running, m.corrida, m.hilo], ["laptop", "laptop", "laptop"]);
  assert.equal(m.fila.estado, "trabajando");
  assert.deepEqual(jefeDe(m.fila), REMOTO);

  assert.equal(existsSync(rastro("listo")), true);
  const fin = (await hilos(r.env)).get(id);
  assert.equal(fin?.estado, "falta-info");
  assert.deepEqual(jefeDe(fin), REMOTO);
});

test("cada rastro alcanza por sí solo: en cola, muerta en cola, .running y .corrida", async () => {
  const r = repoDemo();
  const poner = (id: string, ext: string, texto: string) => writeFileSync(path.join(r.dir, `${id}.${ext}`), texto);

  const enCola = "20261211-070100-1";
  poner(enCola, "jefe", `${CAMPOS_REMOTOS}tarea=esperar puesto\n`);
  poner(enCola, "pid", String(process.pid));

  const muerta = "20261211-070100-2";
  poner(muerta, "jefe", CAMPOS_REMOTOS);
  poner(muerta, "pid", "999999999");

  const activa = "20261211-070100-3";
  poner(activa, "hilo", "tarea=activa\n");
  writeFileSync(path.join(r.state, "demo.running"), `pid=${process.pid}\npa_pid=${process.pid}\ninicio=1\nproyecto=demo\nid=${activa}\n${CAMPOS_REMOTOS}`);

  const terminada = "20261211-070100-4";
  poner(terminada, "corrida", `proyecto=demo\nleer=0\n${CAMPOS_REMOTOS}`);

  const filas = await hilos(r.env);
  assert.equal(filas.get(enCola)?.en_cola, true);
  assert.equal(filas.get(activa)?.en_cola, false);
  for (const id of [enCola, muerta, activa, terminada]) assert.deepEqual(jefeDe(filas.get(id)), REMOTO, id);
});

test("jefe local: las corridas viejas y las nuevas no suman jefe_maquina, ni con la capacidad apagada", async () => {
  const r = repoDemo();
  const vieja = "20261001-100000-1";
  writeFileSync(path.join(r.dir, `${vieja}.hilo`), "tarea=vieja\njefe=Líder PC\njefe_id=sid-local\n");
  writeFileSync(path.join(r.dir, `${vieja}.corrida`), "proyecto=demo\njefe=Líder PC\njefe_id=sid-local\n");
  const nueva = "20261211-070200-1";
  const rastros: string[] = [];
  const deps: Deps = {
    reparto: () => repartoFalso,
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: {
      lanzar: lanzarProyecto({
        senalesProceso: false,
        claude: r.claude,
        ejecutar: async (lz) => {
          for (const f of [lz.run, path.join(r.dir, `${nueva}.corrida`), path.join(r.dir, `${nueva}.hilo`)]) rastros.push(leerCampo(f, "jefe_maquina"));
          writeFileSync(lz.out, JSON.stringify({ type: "result", subtype: "success", is_error: false, session_id: lz.c.sid, result: "RESULTADO: ok" }));
          return 0;
        },
      }),
    },
  };
  let err = "";
  const rc = await main(
    ["demo", "-m", "claude-sonnet-5-5", "tarea local"],
    { ...r.env, PA_TS: nueva, PA_JEFE: "Líder PC", PA_JEFE_ID: "sid-local" },
    { out: () => {}, err: (s) => (err += s) },
    deps,
  );
  assert.equal(rc, 0, err);
  assert.deepEqual(rastros, ["", "", ""]);

  const filas = await hilos(r.env);
  for (const id of [vieja, nueva]) {
    assert.equal(filas.get(id)?.jefe_id, "sid-local");
    assert.equal("jefe_maquina" in filas.get(id)!, false, id);
  }
});
