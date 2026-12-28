// El modelo elegido por tarea en la pantalla (`workers.<tipo>.fijo`): gana también con el reparto automático, sin apagarlo. Las
// elecciones viejas, sin la marca, siguen dormidas; los controles de siempre siguen valiendo. `pa` entero con un reparto de mentira.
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
import { prologo } from "../electron/cli/pa/entorno.ts";
import { cmdModelos } from "../electron/cli/pa/tabla-modelos.ts";
import { testPosix } from "./plataforma.ts";
import { leerConfig, unir, validarConfig } from "../electron/modelos-tipos.ts";
import type { EstadoModelos } from "../electron/modelos-config.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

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

const raiz = carpetaTemporal("modelo-fijado-");
after(() => rmSync(raiz, { recursive: true, force: true }));
let n = 0;
const TAREA = "Listo cuando: x. Cómo verificar: y";
const REPARTO = { modelo: "claude-haiku-5-5", effort: "medium", motivo: "el de reparto" };

/** Corre `pa` con ese modelos.json. `libre`: el cupo de Opus en la tabla de reparto (0 = sin cupo). */
async function pa(modelos: object, argv: string[] = [], libre = 1) {
  const base = path.join(raiz, `s${n++}`);
  const home = path.join(base, "home");
  const proy = path.join(base, "demo");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proy, { recursive: true });
  spawnSync("git", ["-C", proy, "init", "-q", "-b", "main"]);
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  const cfg = path.join(home, "modelos.json");
  writeFileSync(cfg, JSON.stringify({ version: 1, ...modelos }));
  const env: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE|HILOS_)/.test(k)) env[k] = v;
  Object.assign(env, { HOME: home, USERPROFILE: home, USER: "u", XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: path.join(base, "estado"), PROYECTOS_REGISTRY: reg, TRAMA_MODELOS: cfg, PA_JEFE: "", PA_JEFE_ID: "" });
  const pedidos: string[] = [];
  const reparto: Reparto = {
    ruta: "/falso/reparto",
    ejecutable: () => true,
    enfriado: async () => null,
    elegir: async (t: string) => (pedidos.push(t), { rc: 0, salida: JSON.stringify(REPARTO) }),
    tabla: async () => JSON.stringify({ modelos: [{ id: "claude-opus-5-5", cupo_libre: libre, vuelve: new Date(Date.now() + 3600_000).toISOString(), ventanas: [] }] }),
    cuentaPara: async () => "",
    plan: () => 0,
  };
  let e = "";
  let l: Llamada | null = null;
  const rc = await main(["demo", "--tipo", "codigo-acotado", ...argv, TAREA], env, { out: () => {}, err: (t: string) => void (e += t) }, { reparto: () => reparto, proyecto: { lanzar: (x: Llamada) => ((l = x), 0) } });
  return { rc, e, l: l as Llamada | null, pedidos };
}

const OPUS = { modelo: "claude-opus-5-5", effort: "low" };
const fijo = { workers: { "codigo-acotado": { ...OPUS, fijo: true } } };

test("con Automático, el fijado gana y reparto no se consulta", async () => {
  const r = await pa(fijo);
  assert.equal(r.rc, 0, r.e);
  assert.deepEqual([r.l?.modelo, r.l?.esfuerzo], ["claude-opus-5-5", "low"]);
  assert.deepEqual(r.pedidos, []);
  assert.match(r.e, /lo elegiste en Trama/);
});

test("sin la marca sigue dormida: elige reparto; con reparto fijo vale con o sin ella", async () => {
  const dormida = await pa({ workers: { "codigo-acotado": OPUS } });
  assert.equal(dormida.l?.modelo, "claude-haiku-5-5", dormida.e);
  for (const workers of [{ "codigo-acotado": OPUS }, fijo.workers]) assert.equal((await pa({ reparto: "fijo", workers })).l?.modelo, "claude-opus-5-5");
  // El fijado de `default` vale para los tipos sin entrada propia; una dormida del tipo no lo toma.
  assert.equal((await pa({ workers: { default: { ...OPUS, fijo: true } } })).l?.modelo, "claude-opus-5-5");
  assert.equal((await pa({ workers: { default: { ...OPUS, fijo: true }, "codigo-acotado": { modelo: "claude-sonnet-5-5" } } })).l?.modelo, "claude-haiku-5-5");
});

test("-m gana siempre", async () => {
  const r = await pa(fijo, ["-m", "claude-sonnet-5-5"]);
  assert.equal(r.l?.modelo, "claude-sonnet-5-5", r.e);
});

test("sin cupo manda sin_cupo: «otro» cae a reparto y avisa; «fallar» no lanza; «esperar» encola", async () => {
  const otro = await pa(fijo, [], 0);
  assert.equal(otro.l?.modelo, "claude-haiku-5-5", otro.e);
  assert.match(otro.e, /no tiene cupo ahora: elige reparto/);
  assert.equal((await pa({ ...fijo, sin_cupo: "fallar" }, [], 0)).rc, 96);
  assert.equal((await pa({ ...fijo, sin_cupo: "esperar" }, [], 0)).rc, 75);
  const cola = await pa({ ...fijo, sin_cupo: "esperar" }, ["--async"], 0);
  assert.equal(cola.rc, 0, cola.e);
  assert.equal(cola.l?.modelo, "claude-opus-5-5");
});

test("los controles de siempre: excluido o con los esfuerzos apagados, elige reparto", async () => {
  for (const extra of [{ excluir: ["opus"] }, { efforts_permitidos: { opus: [] } }]) {
    const r = await pa({ ...fijo, ...extra });
    assert.equal(r.l?.modelo, "claude-haiku-5-5", r.e);
    assert.match(r.e, /elige reparto/);
  }
});

test("la marca no se pierde al validar y guardar, y «que elija Trama» borra la entrada sin tocar Automático", async () => {
  const c = validarConfig({ workers: fijo.workers });
  const disco = unir(null, c) as { workers: Record<string, unknown> };
  assert.deepEqual(disco.workers["codigo-acotado"], { ...OPUS, fijo: true });
  assert.deepEqual(leerConfig(disco).workers["codigo-acotado"], { ...OPUS, fijo: true });
  assert.throws(() => validarConfig({ workers: { debug: { ...OPUS, fijo: "sí" } } }), /main\.modelosForma/);
  // Sacar la marca también la saca del archivo.
  assert.deepEqual((unir(disco, validarConfig({ workers: { "codigo-acotado": OPUS } })) as typeof disco).workers["codigo-acotado"], OPUS);

  const m = await import("../src/paneles/modelos-borrador.ts");
  const e: EstadoModelos = { version: 1, ruta: "/x", existe: true, config: leerConfig({}), error: null, efectivo: null };
  const b = m.fijarModeloTarea(m.borradorDe(e), "debug", OPUS);
  assert.deepEqual(b.workers.debug, { ...OPUS, fijo: true });
  assert.equal(m.esAutomatico(b), true);
  assert.equal(m.sucio(e, b), true);
  assert.deepEqual(m.configDe(b)!.workers.debug, { ...OPUS, fijo: true });
  assert.deepEqual(m.elegirEffortWorker(b, "debug", "high").workers.debug, { modelo: OPUS.modelo, effort: "high", fijo: true });
  assert.deepEqual(m.fijarModeloTarea(b, "lectura", { modelo: "gemini-4-argon-high", effort: "low" }).workers.lectura, { modelo: "gemini-4-argon-high", fijo: true });
  assert.deepEqual(m.soltarModeloTarea(b, "debug").workers, {});
});

testPosix("`pa --modelos` muestra el fijado como lo que corre hoy", async () => {
  const cfg = path.join(raiz, "solo.json");
  writeFileSync(cfg, JSON.stringify({ version: 1, ...fijo }));
  const falso = path.join(raiz, "reparto-falso");
  writeFileSync(falso, `#!/bin/sh\necho '${JSON.stringify(REPARTO)}'\n`, { mode: 0o755 });
  let out = "";
  const env = { PATH: process.env.PATH, HOME: raiz, PA_STATE: path.join(raiz, "est"), TRAMA_MODELOS: cfg, PA_REPARTO: falso };
  await cmdModelos(prologo([], env, { out: (t: string) => void (out += t), err: () => {} }), ["--json"]);
  const w = JSON.parse(out).workers;
  assert.equal(w["codigo-acotado"].reparto.modelo, "claude-opus-5-5");
  assert.equal(w.debug.reparto.modelo, "claude-haiku-5-5");
});
