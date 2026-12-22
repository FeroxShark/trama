// Parar una corrida que espera cupo es que no siga (cli/pa/matar.ts), y apagar la PC no es pararla (cli/pa/lanzar.ts, `alSalir`): sólo
// `--parar` y `--matar` borran `<id>.cupo`. Todo en un estado temporal, sin lanzar ningún motor.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { idCorrida } from "../electron/cli/pa/corridas.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { leerEspera, ponerEspera, tomarEspera } from "../electron/cli/pa/espera-cupo.ts";
import { cmdMatar, cmdParar, matarRun } from "../electron/cli/pa/matar.ts";

const raices: string[] = [];
after(() => raices.forEach((r) => rmSync(r, { recursive: true, force: true })));
const MUERTO = "999999999";
/** Un árbol de procesos de mentira en el que no hay nadie. */
const NADIE = { vive: () => false, arbolDe: () => [], delSid: () => [], escala: 0 };

function armar() {
  const raiz = realpathSync(mkdtempSync(path.join(os.tmpdir(), "parar-espera-")));
  raices.push(raiz);
  const s = { out: "", err: "" };
  const env = { HOME: raiz, USERPROFILE: raiz, PA_STATE: path.join(raiz, "estado"), PA_JEFE: "el líder", PA_JEFE_ID: "", PATH: process.env.PATH, PROYECTOS_REGISTRY: path.join(raiz, "registry.json") };
  mkdirSync(path.join(raiz, "demo"));
  writeFileSync(env.PROYECTOS_REGISTRY, JSON.stringify({ projects: [{ name: "demo", path: path.join(raiz, "demo") }] }));
  const pa = prologo([], env, { out: (t: string) => void (s.out += t), err: (t: string) => void (s.err += t) });
  const dir = path.join(raiz, "estado", "demo");
  mkdirSync(dir, { recursive: true });
  const esperar = (id: string, x: object = {}) => ponerEspera(dir, id, { esperando: true, vuelve: 2_000_000_000, retomas: 1, modelo: "claude-opus-5-6", effort: "high", ...x });
  const running = (id: string, x: { leer?: boolean } = {}) => {
    const f = path.join(raiz, "estado", x.leer ? `demo.leer-${id}.running` : "demo.running");
    writeFileSync(f, `pid=${MUERTO}\npa_pid=${MUERTO}\nproyecto=demo\nid=${id}\nruta=${raiz}\nleer=${x.leer ? 1 : 0}\npuesto=1\nsid=\n`);
    return f;
  };
  return { raiz, pa, dir, s, esperar, running };
}

test("--matar --id de una que espera cupo sin proceso: la para y no revive, igual que --parar", async () => {
  for (const parar of [cmdParar, (pa: Parameters<typeof cmdParar>[0], id: string) => cmdMatar(pa, "demo", { runId: id })]) {
    const a = armar();
    const id = idCorrida(1);
    a.esperar(id);
    writeFileSync(path.join(a.dir, `${id}.hilo`), "tarea=x\n");
    tomarEspera(a.dir, id, 1);
    assert.equal(await parar(a.pa, id), 0);
    assert.equal(leerEspera(a.dir, id), null);
    assert.equal(existsSync(path.join(a.dir, `${id}.cupo-toma1`)), false);
    assert.match(a.s.out, /esperaba cupo; ya no sigue sola/);
  }
});

test("--matar de un `.running` huérfano (corte de luz, SIGKILL o taskkill /F), también --leer: tampoco revive", async () => {
  for (const leer of [false, true]) {
    const a = armar();
    const id = idCorrida(2);
    a.esperar(id);
    const run = a.running(id, { leer });
    assert.equal(await cmdMatar(a.pa, "demo", { runId: id }, NADIE), 0);
    assert.equal(leerEspera(a.dir, id), null, `leer=${leer}`);
    assert.equal(existsSync(run), false);
  }
});

test("el `pa` que cae a la fuerza mientras se lo mata y alcanza a anotar la espera otra vez: tampoco revive", async () => {
  const a = armar();
  const id = idCorrida(3);
  a.esperar(id);
  assert.equal(await matarRun(a.pa, a.running(id), { ...NADIE, delSid: () => (a.esperar(id), []) }), 0);
  assert.equal(leerEspera(a.dir, id), null);
});
