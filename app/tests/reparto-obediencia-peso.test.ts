// La obediencia (examen de una sola vez, obediencia.json) pesa poco en `reparto`: `pesarObediencia` (electron/cli/reparto.ts) suma
// hasta ±PESO_OBEDIENCIA al puntaje, después de `pesarMedido`. Medido y cupos pesan más; sin dato suma 0; `peso_obediencia: 0` lo apaga.
// Función pura y `main` con cupos, modelos y estado fijos en un temporal: no lee nada real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { PESO_MEDIDO, PESO_OBEDIENCIA, PESO_URGENCIA, main, pesarObediencia } from "../electron/cli/reparto.ts";
import { type Obediencia } from "../electron/cli/obediencia-estado.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

type Obj = Record<string, unknown>;

const entrada = (modelo: string, effort: string, nota: number) => ({
  modelo,
  effort,
  fecha: "2026-12-11",
  dedup_de: null,
  por_caso: Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`caso-${i}`, i < nota])),
  ok: nota,
  total: 100,
  nota,
});

const obed = (...es: ReturnType<typeof entrada>[]): Obediencia => ({
  version: 1,
  suite_hash: null,
  modelos: Object.fromEntries(es.map((e) => [`${e.modelo}\t${e.effort}`, e])),
}) as unknown as Obediencia;

const cand = (modelo: string, puntaje: number, effort = "high"): Obj => ({ modelo, effort, puntaje });

test("desempate: +5 gana a -5 entre dos candidatos iguales", () => {
  const out = [cand("claude-sonnet-5-6", 40), cand("claude-opus-5-6", 40)];
  const o = obed(entrada("claude-sonnet-5-6", "high", 100), entrada("claude-opus-5-6", "high", 50));
  pesarObediencia(out, o, PESO_OBEDIENCIA);
  assert.equal(out[0]!.puntaje, 45);
  assert.equal(out[1]!.puntaje, 35);
  assert.ok((out[0]!.puntaje as number) > (out[1]!.puntaje as number));
});

test("el aporte está acotado a ±PESO_OBEDIENCIA y es menor que el medido y los cupos", () => {
  assert.equal(PESO_OBEDIENCIA, 5);
  assert.ok(PESO_OBEDIENCIA < PESO_MEDIDO);
  assert.ok(PESO_OBEDIENCIA < PESO_URGENCIA);
  const out = [cand("claude-sonnet-5-6", 0), cand("claude-opus-5-6", 0)];
  pesarObediencia(out, obed(entrada("claude-sonnet-5-6", "high", 0), entrada("claude-opus-5-6", "high", 100)), PESO_OBEDIENCIA);
  assert.equal(out[0]!.puntaje, -PESO_OBEDIENCIA);
  assert.equal(out[1]!.puntaje, PESO_OBEDIENCIA);
});

test("sin dato el aporte es 0 y el candidato queda como estaba", () => {
  const out = [cand("claude-haiku-5-5", 33)];
  pesarObediencia(out, obed(entrada("claude-sonnet-5-6", "high", 100)), PESO_OBEDIENCIA);
  assert.equal(out[0]!.puntaje, 33);
  assert.equal(out[0]!.obediencia, undefined);
});

test("con peso 0 no cambia nada, aunque haya nota", () => {
  const out = [cand("claude-sonnet-5-6", 40), cand("claude-opus-5-6", 40)];
  pesarObediencia(out, obed(entrada("claude-sonnet-5-6", "high", 100), entrada("claude-opus-5-6", "high", 0)), 0);
  assert.equal(out[0]!.puntaje, 40);
  assert.equal(out[1]!.puntaje, 40);
});

test("el aporte va como `obediencia` (nota y pts) en el candidato", () => {
  const out = [cand("claude-sonnet-5-6", 40)];
  pesarObediencia(out, obed(entrada("claude-sonnet-5-6", "high", 75)), PESO_OBEDIENCIA);
  assert.deepEqual(out[0]!.obediencia, { ok: 75, total: 100, nota: 75, pts: 0 });
});

test("peso_obediencia en modelos.json: 0 apaga el aporte en `--tipo --json`", async () => {
  const d = carpetaTemporal("reparto-ob-peso-");
  const arch = (n: string, j: object) => {
    writeFileSync(path.join(d, n), JSON.stringify(j));
    return path.join(d, n);
  };
  const ahora = "2026-12-11T12:00:00Z";
  const vent = ["5h", "7d"].map((id) => ({ id, usado: 0.1, vuelve: "2026-12-12T12:00:00Z" }));
  const fijas: Record<string, string> = {
    HOME: d,
    USERPROFILE: d,
    PA_STATE: path.join(d, "pa"),
    REPARTO_STATE: path.join(d, "estado"),
    REPARTO_OBEDIENCIA: arch("obediencia.json", { version: 1, suite_hash: null, modelos: { "claude-sonnet-5-6\tmedium": entrada("claude-sonnet-5-6", "medium", 100), "claude-sonnet-5-6\thigh": entrada("claude-sonnet-5-6", "high", 100) } }),
    REPARTO_MEDICION: path.join(d, "sin-medicion.tsv"),
    REPARTO_AHORA: ahora,
    REPARTO_AA: "0",
    REPARTO_AGY: "1",
    REPARTO_NO_DISPONIBLE: "",
    REPARTO_CARGA_FIJA: "{}",
    REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}',
    REPARTO_OPENCODE_FIJO: '["opencode/beam-free"]',
    TRAMA_CUENTAS: path.join(d, "sin-cuentas.json"),
    REPARTO_CUPOS_FIJOS: arch("cupos.json", {
      version: 1,
      leido: ahora,
      suscripciones: [{ id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: vent }],
    }),
  };
  const antes = Object.fromEntries(Object.keys(fijas).map((k) => [k, process.env[k]]));
  const salida = async (modelos: object) => {
    fijas.TRAMA_MODELOS = arch("modelos.json", { version: 1, ...modelos });
    Object.assign(process.env, fijas);
    const { log } = console;
    let texto = "";
    console.log = (x: unknown) => void (texto += `${String(x)}\n`);
    try {
      await main(["--tipo", "codigo-acotado", "--json"]);
    } finally {
      console.log = log;
    }
    return JSON.parse(texto) as { candidatos: Obj[] };
  };
  try {
    const con = await salida({});
    const sonnet = con.candidatos.find((c) => c.modelo === "claude-sonnet-5-6" && c.effort === "medium");
    assert.ok(sonnet, "sonnet medium sale entre los candidatos");
    assert.equal((sonnet.obediencia as Obj).pts, PESO_OBEDIENCIA);
    const { log: logT } = console;
    let tabla = "";
    console.log = (x: unknown) => void (tabla += `${String(x)}\n`);
    try {
      await main(["--tabla", "--json"]);
    } finally {
      console.log = logT;
    }
    const filasTabla = (JSON.parse(tabla) as { modelos: Obj[] }).modelos.filter((f) => f.id === "claude-sonnet-5-6" && f.obediencia);
    assert.ok(filasTabla.length >= 1, "--tabla --json trae obediencia en el modelo con examen");
    assert.equal((filasTabla[0]!.obediencia as Obj).nota, 100);
    const sin = await salida({ peso_obediencia: 0 });
    const sonnet0 = sin.candidatos.find((c) => c.modelo === "claude-sonnet-5-6" && c.effort === "medium");
    assert.ok(sonnet0);
    assert.equal((sonnet0.obediencia as Obj | undefined)?.pts ?? 0, 0);
  } finally {
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(d, { recursive: true, force: true });
  }
});
