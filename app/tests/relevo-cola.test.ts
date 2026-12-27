// La corrida que sigue a una que esperaba cupo (cli/pa/orquesta.ts): mientras hace cola la otra sigue anotada en espera con su `relevo`, y recién
// con el puesto tomado la reemplaza. Pasa por `pa` entero (como el hijo de --async), con el motor de mentira.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { tomar } from "../electron/cli/base/lock.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { leerEspera, ponerEspera, quitarEspera } from "../electron/cli/pa/espera-cupo.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import { esperarHasta } from "./esperar.ts";
import { testPosix as test } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("relevo-cola-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
let seq = 0;

/** Un proyecto con una corrida ya hecha (`vieja`) que quedó esperando cupo, y su puesto ocupado por otro hasta `soltar`. */
async function armar() {
  const base = path.join(raiz, `c${++seq}`);
  const ruta = path.join(base, "demo");
  mkdirSync(ruta, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", ruta, "-c", "user.email=a@b", "-c", "user.name=x", ...a]);
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "init");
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
  const corrio: string[] = [];
  const pa = async (args: string[], extra: Record<string, string> = {}) => {
    let err = "";
    const deps = { claudeConSesion: () => true, esEjecutable: () => true, proyecto: { lanzar: lanzarProyecto({ claude, senalesProceso: false, ejecutar: async (lz) => {
      corrio.push(lz.c.ts);
      writeFileSync(lz.out, JSON.stringify({ type: "result", subtype: "success", session_id: lz.c.sid, result: "RESULTADO: listo" }));
      return 0;
    } }) } } as unknown as Deps;
    const rc = await main(["demo", "-m", "claude-opus-5-6", "--force", ...args], { ...env, ...extra }, { out: () => {}, err: (t) => void (err += t) }, deps);
    return { rc, err };
  };
  const primera = await pa(["tarea"]);
  assert.equal(primera.rc, 0, primera.err);
  const dir = path.join(state, "demo");
  const vieja = readdirSync(dir).find((f) => f.endsWith(".sid"))!.slice(0, -4);
  ponerEspera(dir, vieja, { esperando: true, vuelve: 10, retomas: 2, modelo: "claude-opus-5-6", effort: "high" });
  const lock = await tomar(path.join(state, "lock", "demo"), {});
  assert.ok(lock);
  const seguir = (id: string, extra: Record<string, string> = {}) => pa(["--seguir", "--id", vieja, "seguí"], { PA_ASYNC: "1", PA_TS: id, ...extra });
  const enCola = (id: string) => esperarHasta(() => readdirSync(dir).includes(`${id}.cola`));
  return { dir, vieja, corrio, seguir, enCola, soltar: () => lock.liberar(), listo: (id: string) => readFileSync(path.join(dir, `${id}.listo`), "utf8") };
}

test("haciendo cola la vieja sigue en espera, con su relevo; una segunda no entra; con el puesto la reemplaza y hereda la cuenta", async () => {
  const t = await armar();
  const primera = t.seguir("20270101-000000-1");
  await t.enCola("20270101-000000-1");
  assert.deepEqual([leerEspera(t.dir, t.vieja)?.esperando, leerEspera(t.dir, t.vieja)?.relevo], [true, "20270101-000000-1"], "si ahora muere en cola, no se pierde");
  const segunda = await t.seguir("20270101-000000-2");
  assert.equal(segunda.rc, 1);
  assert.match(segunda.err, /ya la sigue 20270101-000000-1, que está en cola/);
  await t.soltar();
  const r = await primera;
  assert.equal(r.rc, 0, r.err);
  assert.equal(leerEspera(t.dir, t.vieja), null);
  assert.match(readFileSync(path.join(t.dir, `${t.vieja}.hilo`), "utf8"), /^archivado=\S/m);
  assert.deepEqual(t.corrio, [t.vieja, "20270101-000000-1"]);
});

test("si paran a la vieja mientras la nueva hace cola, la nueva no corre", async () => {
  const t = await armar();
  const nueva = t.seguir("20270101-000000-3");
  await t.enCola("20270101-000000-3");
  quitarEspera(t.dir, t.vieja);
  await t.soltar();
  const r = await nueva;
  assert.equal(r.rc, 130, r.err);
  assert.match(t.listo("20270101-000000-3"), /rc=130/);
  assert.deepEqual(t.corrio, [t.vieja]);
});

test("la que relanza Trama corre sólo por el corte que tomó: si la pararon antes de que arranque, o ya es otro corte, no es un --seguir común", async () => {
  const t = await armar(); // quedó esperando con `retomas: 2`
  await t.soltar();
  const otroCorte = await t.seguir("20270101-000000-4", { PA_SIGUE_ESPERA: "1" });
  assert.equal(otroCorte.rc, 1);
  assert.match(otroCorte.err, /ya no espera cupo/);
  assert.match(t.listo("20270101-000000-4"), /^salida=\nrc=1\nsid=/m, "la salida también deja el .listo");
  assert.equal(leerEspera(t.dir, t.vieja)?.relevo, undefined, "ni se anuncia");
  const espera = leerEspera(t.dir, t.vieja)!;
  quitarEspera(t.dir, t.vieja);
  assert.equal((await t.seguir("20270101-000000-5", { PA_SIGUE_ESPERA: "2" })).rc, 1);
  assert.deepEqual(t.corrio, [t.vieja]);
  ponerEspera(t.dir, t.vieja, espera);
  const r = await t.seguir("20270101-000000-6", { PA_SIGUE_ESPERA: "2" });
  assert.equal(r.rc, 0, r.err);
  assert.deepEqual(t.corrio, [t.vieja, "20270101-000000-6"]);
});
