// Varios modelos elegidos para una tarea (`workers.<tipo>.opciones`): el archivo y el borrador, `reparto` eligiendo sólo entre ésos y
// `pa` (con el reparto de verdad) respetando la lista, también con `-m`. Cupos, hora y calidades fijos; todo en una carpeta temporal.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../electron/cli/pa/cli.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { leerConfig, opcionesDe, unir, validarConfig } from "../electron/modelos-tipos.ts";
import type { EstadoModelos } from "../electron/modelos-config.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { testPosix } from "./plataforma.ts";

// En src/ los imports no llevan extensión (los resuelve Vite): acá se los lleva al .ts.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !/\.\w+$/.test(spec) && ctx.parentURL?.startsWith("file:")) {
      const ts = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec + ".ts");
      if (existsSync(ts)) return next(spec + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const BIN = path.join(import.meta.dirname, "..", "..", "motor", "bin");
const raiz = carpetaTemporal("modelos-opciones-");
after(() => rmSync(raiz, { recursive: true, force: true }));
let n = 0;
const arch = (j: object | string) => {
  const f = path.join(raiz, `a${n++}`);
  writeFileSync(f, typeof j === "string" ? j : JSON.stringify(j));
  return f;
};

const OPUS = "claude-opus-5-6";
const SONNET = "claude-sonnet-5-6";
const HAIKU = "claude-haiku-5-5";
const ARGON = "gemini-4-argon-high";
const TAREA = "Listo cuando: x. Cómo verificar: y";
const AHORA = "2026-10-26T12:00:00Z";
const en = (h: number) => new Date(Date.parse(AHORA) + h * 3600_000).toISOString().replace(".000", "");
const BASE = {
  version: 1,
  calidad_unidades: "aa",
  excluir: ["agy:*"],
  costo: { opus: 1, sonnet: 0.35, haiku: 0.12, argon: 0.6 },
  calidad_effort: {
    haiku: { low: 18, medium: 22, high: 26, xhigh: 31 },
    sonnet: { low: 46, medium: 49, high: 54, xhigh: 57 },
    opus: { low: 56, medium: 59, high: 61, xhigh: 62 },
    argon: { low: 40, medium: 48, high: 55, xhigh: 56 },
  },
};
/** `claude` y `gemini`: cuánto va usado de la semanal (1 = sin cupo; `claude` vuelve en 75 h y Google en 60). */
const cupos = (claude = 0.2, gemini = 0.2) =>
  arch({
    version: 1,
    leido: AHORA,
    suscripciones: [
      { id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [{ id: "5h", usado: 0.1, vuelve: en(4) }, { id: "7d", usado: claude, vuelve: en(75) }] },
      { id: "google", nombre: "Google AI Pro", grupos: [{ id: "gemini-4-argon", nombre: "Argon", ventanas: [{ id: "5h", usado: 0.1, vuelve: en(3) }, { id: "7d", usado: gemini, vuelve: en(60) }] }] },
    ],
  });
/** Una tarea con esas opciones: la forma que escribe la pantalla. */
const tarea = (...ops: (string | { modelo: string; effort?: string })[]) => {
  const opciones = ops.map((o) => (typeof o === "string" ? { modelo: o } : o));
  return { ...opciones[0]!, fijo: true, ...(opciones.length > 1 ? { opciones } : {}) };
};

const envReparto = (modelos: object, c: string): Record<string, string> => {
  const estado = path.join(raiz, `estado${n++}`);
  mkdirSync(estado);
  return {
    TZ: "UTC", TRAMA_REPARTO: "ts", REPARTO_CUPOS_FIJOS: c, REPARTO_AHORA: AHORA, REPARTO_AGY: "1", REPARTO_CODEX: "0",
    REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}', REPARTO_OPENCODE_FIJO: "[]", REPARTO_STATE: estado, PA_STATE: estado,
    REPARTO_CARGA_FIJA: "{}", REPARTO_ASIGNACION_S: "0", REPARTO_MEDICION: arch(""), REPARTO_AA: "0", REPARTO_AA_FOTO: "0", TRAMA_MODELOS: arch({ ...BASE, ...modelos }),
  };
};
function reparto(env: Record<string, string>, args: string[], extra: Record<string, string> = {}) {
  const r = spawnSync(path.join(BIN, "reparto"), args, { encoding: "utf8", env: { ...process.env, ...env, ...extra } });
  return { rc: r.status ?? 1, salida: r.stdout, err: r.stderr };
}
type Opcion = { modelo: string; effort: string | null; estado: string; elegida: boolean; detalle: string | null };
type Sal = { modelo: string; effort: string | null; motivo: string; opciones?: Opcion[]; todo_lleno: boolean; fuera_de_lista?: boolean; candidatos: { modelo: string }[] };
function elegir(modelos: object, c = cupos(), tipo = "codigo-acotado"): Sal {
  const r = reparto(envReparto(modelos, c), ["--tipo", tipo, "--json"]);
  assert.equal(r.rc, 0, r.err + r.salida);
  return JSON.parse(r.salida) as Sal;
}
const con = (t: object, resto: object = {}) => ({ workers: { "codigo-acotado": t }, ...resto });
const estados = (s: Sal) => s.opciones?.map((o) => `${o.modelo} ${o.estado}`);

/** Corre `pa` con ese modelos.json y el reparto de verdad. */
async function pa(modelos: object, argv: string[] = [], c = cupos(), tipo = "codigo-acotado") {
  const base = path.join(raiz, `p${n++}`);
  const home = path.join(base, "home");
  const proy = path.join(base, "demo");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proy, { recursive: true });
  spawnSync("git", ["-C", proy, "init", "-q", "-b", "main"]);
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  const rep = envReparto(modelos, c);
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE|HILOS_)/.test(k)) env[k] = v;
  Object.assign(env, { HOME: home, USERPROFILE: home, USER: "u", XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: rep.PA_STATE, PROYECTOS_REGISTRY: reg, TRAMA_MODELOS: rep.TRAMA_MODELOS, PA_JEFE: "", PA_JEFE_ID: "" });
  const pedidos: string[] = [];
  const falso: Reparto = {
    ruta: path.join(BIN, "reparto"),
    ejecutable: () => true,
    enfriado: async () => null,
    elegir: async (t, o = {}) => {
      pedidos.push(t);
      const r = reparto(rep, ["--tipo", t, "--json"], { REPARTO_NO_DISPONIBLE: (o.noDisponible ?? []).join(",") });
      return { rc: r.rc, salida: r.salida };
    },
    tabla: async () => JSON.stringify({ modelos: [] }),
    cuentaPara: async () => "",
    plan: () => 0,
  };
  let e = "";
  let l: Llamada | null = null;
  const rc = await main(["demo", "--tipo", tipo, ...argv, TAREA], env, { out: () => {}, err: (t: string) => void (e += t) }, { reparto: () => falso, motores: { chequearGemini: async () => "" }, proyecto: { lanzar: (x: Llamada) => ((l = x), 0) } });
  return { rc, e, l: l as Llamada | null, pedidos };
}

// --- el archivo --------------------------------------------------------------------------------------

test("leer y guardar: la lista va y vuelve, con `modelo` y `effort` de la primera", () => {
  const t = tarea({ modelo: OPUS, effort: "high" }, ARGON, { modelo: SONNET });
  const c = validarConfig({ workers: { debug: t } });
  assert.deepEqual(c.workers.debug, t);
  const disco = unir(null, c) as { workers: { debug: object } };
  assert.deepEqual(disco.workers.debug, t);
  assert.deepEqual(leerConfig(disco).workers.debug, t);
});

test("un archivo de una versión anterior queda igual al guardarse", () => {
  const viejo = { version: 1, reparto: "auto", workers: { debug: { modelo: OPUS, effort: "high", fijo: true }, lectura: { modelo: HAIKU } } };
  const c = leerConfig(viejo);
  assert.equal(c.workers.debug!.opciones, undefined);
  assert.deepEqual(unir(viejo, validarConfig(c)), viejo);
});

test("lo desconocido de adentro de una opción no se pierde al guardar", () => {
  const antes = { version: 1, workers: { debug: { modelo: OPUS, fijo: true, opciones: [{ modelo: OPUS }, { modelo: SONNET, nota: "x" }] } } };
  const d = unir(antes, validarConfig(leerConfig(antes))) as typeof antes;
  assert.deepEqual(d.workers.debug.opciones[1], { modelo: SONNET, nota: "x" });
});

test("un dato roto se ignora sin romper el resto", () => {
  const rotas = [7, null, { modelo: "" }, { modelo: "cualquiera" }, { modelo: ARGON, effort: "high" }, { modelo: OPUS }, { modelo: SONNET }, { modelo: SONNET, effort: "low" }];
  const c = leerConfig({ workers: { debug: { modelo: OPUS, fijo: true, opciones: rotas }, lectura: { modelo: HAIKU, fijo: true, opciones: "no" } } });
  assert.deepEqual(c.workers.debug, tarea(OPUS, SONNET));
  assert.deepEqual(c.workers.lectura, { modelo: HAIKU, fijo: true });
  assert.doesNotThrow(() => validarConfig(c));
  // con una sola que valga, sin `fijo`, o con `modelo` cambiado por una Trama que no conoce `opciones`: una sola elección
  const dos = [{ modelo: OPUS }, { modelo: SONNET }];
  for (const e of [{ modelo: OPUS, fijo: true, opciones: [{ modelo: OPUS }] }, { modelo: OPUS, opciones: dos }, { modelo: HAIKU, fijo: true, opciones: dos }, { modelo: OPUS, effort: "low", fijo: true, opciones: dos }])
    assert.deepEqual(opcionesDe(e), [], JSON.stringify(e));
  // más de seis: valen las primeras
  const muchas = ["claude-a-1", "claude-b-1", "claude-c-1", "claude-d-1", "claude-e-1", "claude-f-1", "claude-g-1"].map((modelo) => ({ modelo }));
  assert.equal(opcionesDe({ ...muchas[0], fijo: true, opciones: muchas }).length, 6);
});

test("lo que llega a guardar mal armado no se escribe; lo viejo se descarta", () => {
  const g = (opciones: unknown, extra: object = {}) => validarConfig({ workers: { debug: { modelo: OPUS, fijo: true, opciones, ...extra } } }).workers.debug;
  assert.throws(() => g("x"), /main\.modelosForma/);
  assert.throws(() => g([{ modelo: OPUS }, { modelo: OPUS }]), /main\.modelosForma/);
  assert.throws(() => g([{ modelo: OPUS }, { modelo: "cualquiera" }]), /main\.modelosModelo/);
  assert.throws(() => g(Array.from({ length: 7 }, (_, i) => ({ modelo: `claude-x-${i}` }))), /main\.modelosForma/);
  assert.equal(g([{ modelo: OPUS }])!.opciones, undefined);
  assert.equal(g([{ modelo: SONNET }, { modelo: OPUS }])!.opciones, undefined);
});

// --- el borrador -------------------------------------------------------------------------------------

test("borrador: sumar, sacar, quedar en una y quedar en «que elija Trama»", async () => {
  const m = await import("../src/paneles/modelos-borrador.ts");
  const e: EstadoModelos = { version: 1, ruta: "/x", existe: true, config: leerConfig({ workers: { lectura: { modelo: HAIKU } } }), error: null, efectivo: null };
  const base = m.borradorDe(e);
  // una entrada sin la marca no es una elección
  assert.deepEqual(m.opcionesDeTarea(base, "lectura"), []);
  let b = m.alternarModeloTarea(base, "debug", { modelo: OPUS, effort: "high" });
  assert.deepEqual(b.workers.debug, { modelo: OPUS, effort: "high", fijo: true });
  assert.deepEqual(m.opcionesDeTarea(b, "debug"), [{ modelo: OPUS, effort: "high" }]);
  b = m.alternarModeloTarea(b, "debug", { modelo: ARGON, effort: "low" });
  assert.deepEqual(b.workers.debug, tarea({ modelo: OPUS, effort: "high" }, ARGON));
  assert.deepEqual(m.configDe(b)!.workers.debug, b.workers.debug);
  assert.equal(m.sucio(e, b), true);
  // el esfuerzo de la primera cambia en los dos lados
  assert.deepEqual(m.elegirEffortWorker(b, "debug", "low").workers.debug, tarea({ modelo: OPUS, effort: "low" }, ARGON));
  // sacar la primera: la que sigue pasa a `modelo`
  assert.deepEqual(m.alternarModeloTarea(b, "debug", { modelo: OPUS }).workers.debug, { modelo: ARGON, fijo: true });
  const una = m.alternarModeloTarea(b, "debug", { modelo: ARGON });
  assert.deepEqual(una.workers.debug, { modelo: OPUS, effort: "high", fijo: true });
  assert.equal(m.alternarModeloTarea(una, "debug", { modelo: OPUS }).workers.debug, undefined);
  let llena = base;
  for (let i = 0; i < 8; i++) llena = m.alternarModeloTarea(llena, "debug", { modelo: `claude-x-${i}` });
  assert.equal(m.opcionesDeTarea(llena, "debug").length, 6);
  // quitar un local lo saca de la lista y deja los otros
  const local = { ...base, locales: [{ id: "ollama:q", nombre: "q", url: "http://127.0.0.1:1", modelo: "q" }] };
  const con = m.alternarModeloTarea(m.alternarModeloTarea(local, "debug", { modelo: "ollama:q" }), "debug", { modelo: SONNET });
  assert.deepEqual(m.quitarLocal(con, "ollama:q").workers.debug, { modelo: SONNET, fijo: true });
});

// --- reparto -----------------------------------------------------------------------------------------

testPosix("reparto: con una sola elección no hay lista y todo queda como antes", () => {
  const s = elegir(con(tarea(OPUS)));
  assert.equal(s.opciones, undefined);
});

testPosix("reparto: varias con cupo, sólo entre ésas y diciendo cuál salió", () => {
  const s = elegir(con(tarea(OPUS, SONNET)));
  assert.ok([OPUS, SONNET].includes(s.modelo), s.modelo);
  assert.deepEqual([...new Set(s.candidatos.map((c) => c.modelo))].sort(), [OPUS, SONNET].sort());
  assert.deepEqual(estados(s), [`${OPUS} con_cupo`, `${SONNET} con_cupo`]);
  assert.equal(s.opciones!.filter((o) => o.elegida).length, 1);
  assert.match(s.motivo, /^De tus 2 para código: /);
});

testPosix("reparto: una sin cupo, sale otra de la lista y dice por qué", () => {
  const s = elegir(con(tarea(OPUS, ARGON)), cupos(1, 0.2));
  assert.equal(s.modelo, ARGON, s.motivo);
  assert.deepEqual(estados(s), [`${OPUS} sin_cupo`, `${ARGON} con_cupo`]);
  assert.match(s.motivo, /De tus 2 para código: .*Argon.*, porque .*Opus.* está sin cupo/);
});

testPosix("reparto: una apagada en Ajustes «no se puede usar»; si no llega a la calidad igual entra", () => {
  const d = elegir({ workers: { debug: tarea(OPUS, HAIKU) }, excluir: ["opus"] }, cupos(), "debug");
  assert.equal(d.modelo, HAIKU, d.motivo);
  assert.deepEqual(estados(d), [`${OPUS} no_sirve`, `${HAIKU} con_cupo`]);
  assert.match(d.motivo, /no se puede usar/);
});

testPosix("reparto: todas sin cupo; con «otro» sale de la lista diciéndolo, con «fallar» o «esperar» no", () => {
  const sin = cupos(1, 0.2);
  const otro = elegir(con(tarea(OPUS, SONNET)), sin);
  assert.equal(otro.fuera_de_lista, true);
  assert.equal(otro.modelo.startsWith("claude-"), false, otro.modelo);
  assert.match(otro.motivo, /^Ninguna de tus 2 para código tiene cupo ahora .*elijo fuera de tu lista\./);
  for (const sin_cupo of ["fallar", "esperar"]) {
    const s = elegir(con(tarea(OPUS, SONNET), { sin_cupo }), sin);
    assert.ok([OPUS, SONNET].includes(s.modelo), s.motivo);
    assert.equal(s.todo_lleno, true);
    assert.equal(s.fuera_de_lista, undefined);
  }
});

testPosix("reparto: el esfuerzo fijado se respeta y sin fijar lo pone la tarea", () => {
  const fijado = elegir(con(tarea({ modelo: OPUS, effort: "xhigh" }, { modelo: SONNET, effort: "xhigh" })));
  assert.equal(fijado.effort, "xhigh", fijado.motivo);
  assert.match(fijado.motivo, /Effort xhigh \(el que fijaste\)/);
  assert.equal(elegir(con(tarea(OPUS, SONNET))).effort, "medium");
  // uno apagado en Ajustes no se usa: elige entre los prendidos
  const apagado = elegir(con(tarea({ modelo: OPUS, effort: "xhigh" }, { modelo: SONNET, effort: "xhigh" }), { efforts_permitidos: { opus: ["low"], sonnet: ["low"] } }));
  assert.equal(apagado.effort, "low");
});

testPosix("reparto: la lista de `default` vale para las tareas sin entrada, y también con el reparto en «fijo»", () => {
  const s = elegir({ reparto: "fijo", workers: { default: tarea(OPUS, ARGON) } }, cupos(1, 0.2));
  assert.equal(s.modelo, ARGON, s.motivo);
  assert.match(s.motivo, /para las demás tareas/);
});

testPosix("el resumen que lee el líder nombra las opciones por tarea", () => {
  const env = envReparto(con(tarea(OPUS, { modelo: SONNET, effort: "high" })), cupos());
  for (const args of [["--resumen"], ["--resumen", "--corto"]]) {
    const r = reparto(env, args);
    assert.match(r.salida, new RegExp(`con -m sólo valen ésos\\): codigo-acotado: ${OPUS}, ${SONNET} \\(effort high\\)\\.`), r.err);
  }
  assert.doesNotMatch(reparto(envReparto(con(tarea(OPUS)), cupos()), ["--resumen"]).salida, /La persona eligió/);
});

// --- pa ----------------------------------------------------------------------------------------------

testPosix("pa: sin -m sale una de la lista y el motivo lo dice", async () => {
  const r = await pa(con(tarea(OPUS, ARGON)), [], cupos(1, 0.2));
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, ARGON, r.e);
  assert.match(r.e, /De tus 2 para código/);
  assert.doesNotMatch(r.e, /aviso: sin -m/);
});

testPosix("pa: -m adentro de la lista vale, con su esfuerzo fijado; afuera no lanza y dice cuáles son", async () => {
  const m = con(tarea(OPUS, { modelo: SONNET, effort: "high" }));
  const dentro = await pa(m, ["-m", SONNET]);
  assert.equal(dentro.rc, 0, dentro.e);
  assert.deepEqual([dentro.l?.modelo, dentro.l?.esfuerzo], [SONNET, "high"]);
  assert.deepEqual(dentro.pedidos, []);
  const fuera = await pa(m, ["-m", HAIKU]);
  assert.equal(fuera.rc, 2, fuera.e);
  assert.equal(fuera.l, null);
  assert.match(fuera.e, new RegExp(`eligió en Trama ${OPUS}, ${SONNET} \\(effort high\\), y '${HAIKU}' no está`));
  // con una sola elección, -m sigue ganando
  assert.equal((await pa(con(tarea(OPUS)), ["-m", HAIKU])).l?.modelo, HAIKU);
});

testPosix("pa: todas sin cupo manda sin_cupo", async () => {
  const sin = cupos(1, 0.2);
  const t = tarea(OPUS, SONNET);
  const otro = await pa(con(t), [], sin);
  assert.equal(otro.rc, 0, otro.e);
  assert.match(otro.e, /elijo fuera de tu lista/);
  assert.equal(otro.l?.modelo.startsWith("claude-"), false, otro.e);
  assert.equal((await pa(con(t, { sin_cupo: "fallar" }), [], sin)).rc, 96);
  assert.equal((await pa(con(t, { sin_cupo: "esperar" }), [], sin)).rc, 75);
});

testPosix("pa: con --aca los de la lista que no son Claude quedan afuera", async () => {
  const r = await pa(con(tarea(ARGON, SONNET)), ["--aca"]);
  assert.equal(r.l?.modelo, SONNET, r.e);
});
