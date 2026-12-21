// El anillo de contexto (B16): la cuenta (usage → %), los niveles, la ventana
// del modelo y el umbral leído de un settings.json de ejemplo en una carpeta
// temporal: nunca el ~/.claude/settings.json real.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Tokens } from "../src/datos/contrato.ts";
import { leerUmbral, umbralDeSettings } from "../electron/contexto.ts";
import { pedidosDe } from "../electron/contexto-desglose.ts";
import { conversacionDe, parsearLinea } from "../electron/lider-arma.ts";
import { Lector } from "../electron/transcripts.ts";
import { cuenta, lectura, nivel, tokensParaAviso, umbralDe, usados, ventanaDe, ventanaDicha } from "../src/hilo/contexto-logica.ts";

test("cuenta: usage → tokens usados, % y lo que falta", () => {
  const u = { input_tokens: 3, cache_creation_input_tokens: 1240, cache_read_input_tokens: 61872, output_tokens: 410 };
  // La salida no pesa: es la entrada del último turno.
  assert.equal(usados(u), 63115);
  assert.equal(usados(null), 0);
  assert.equal(usados({ output_tokens: 9 }), 0);
  assert.deepEqual(cuenta(u, 200_000), { usados: 63115, umbral: 200_000, pct: 32, falta: 136_885, nivel: "normal" });
  assert.deepEqual(cuenta({ input_tokens: 150_000 }, 200_000), { usados: 150_000, umbral: 200_000, pct: 75, falta: 50_000, nivel: "ambar" });
  assert.deepEqual(cuenta({ cache_read_input_tokens: 190_000 }, 200_000), { usados: 190_000, umbral: 200_000, pct: 95, falta: 10_000, nivel: "rojo" });
  // Pasado del umbral: tope en 100, no falta nada.
  assert.deepEqual(cuenta({ input_tokens: 250_000 }, 200_000), { usados: 250_000, umbral: 200_000, pct: 100, falta: 0, nivel: "rojo" });
  assert.equal(cuenta(null, 200_000).pct, 0);
  assert.equal(cuenta({ input_tokens: 5 }, 0).pct, 0);
});

test("niveles: normal, ámbar desde 70 %, rojo desde 90 %", () => {
  assert.deepEqual([0, 69, 70, 89, 90, 100].map(nivel), ["normal", "normal", "ambar", "ambar", "rojo", "rojo"]);
});

test("ventana del modelo y umbral efectivo", () => {
  assert.equal(ventanaDe("claude-haiku-5-5"), 200_000);
  assert.equal(ventanaDe("claude-opus-5-5"), 1_000_000);
  assert.equal(ventanaDe("fable"), 1_000_000);
  assert.equal(ventanaDe(null), 1_000_000);
  // `autoCompactWindow` manda si está, sin pasar la ventana; si no, la ventana.
  assert.equal(umbralDe(200_000, 1_000_000), 200_000);
  assert.equal(umbralDe(300_000, 200_000), 200_000);
  assert.equal(umbralDe(null, 1_000_000), 1_000_000);
  assert.equal(umbralDe(0, 200_000), 200_000);
  // Lo que dijo el stream (`modelUsage`): el del modelo del líder, no el de un subagente.
  const dicho = { "claude-haiku-5-5": 200_000, "claude-opus-5-5[1m]": 1_000_000 };
  assert.equal(ventanaDicha(dicho, "claude-opus-5-5"), 1_000_000);
  assert.equal(ventanaDicha(dicho, "claude-haiku-5-5"), 200_000);
  assert.equal(ventanaDicha(dicho, "claude-sonnet-5-5"), null);
  assert.equal(ventanaDicha(null, "claude-opus-5-5"), null);
  assert.equal(ventanaDicha(dicho, null), null);
});

test("umbral: autoCompactWindow de un settings.json de ejemplo", async () => {
  assert.equal(umbralDeSettings('{"autoCompactWindow": 200000, "model": "opus"}'), 200_000);
  assert.equal(umbralDeSettings('{"model": "opus"}'), null);
  assert.equal(umbralDeSettings('{"autoCompactWindow": "200000"}'), null);
  assert.equal(umbralDeSettings('{"autoCompactWindow": -1}'), null);
  assert.equal(umbralDeSettings("{"), null);
  const dir = mkdtempSync(path.join(os.tmpdir(), "contexto-"));
  const ruta = path.join(dir, "settings.json");
  writeFileSync(ruta, JSON.stringify({ autoCompactWindow: 180_000 }));
  assert.equal(await leerUmbral(ruta), 180_000);
  assert.equal(await leerUmbral(path.join(dir, "no-esta.json")), null);
});

test("sin relevo: el anillo de un líder cuenta contra autoCompactWindow, o la ventana del modelo, igual que el de un worker", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "umbrales-"));
  const ruta = path.join(dir, "settings.json");
  writeFileSync(ruta, JSON.stringify({ autoCompactWindow: 150_000 }));
  assert.equal(await leerUmbral(ruta), 150_000);
  assert.equal(umbralDe(150_000, 1_000_000), 150_000);
  // Sin autoCompactWindow: la ventana entera (y nunca más que ella).
  assert.equal(umbralDe(null, 1_000_000), 1_000_000);
  assert.equal(umbralDe(2_000_000, 1_000_000), 1_000_000);
});

test("stream: el usage de cada mensaje y la ventana del modelo salen como evento `contexto`", () => {
  const ev = (o: unknown) => parsearLinea(JSON.stringify(o));
  const usage = { input_tokens: 4, cache_creation_input_tokens: 900, cache_read_input_tokens: 52_000, output_tokens: 1 };
  assert.deepEqual(ev({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { id: "m1", usage } } }), [
    { tipo: "tokens", salida: 1, nuevo: true },
    { tipo: "contexto", usage },
  ]);
  // Sin tokens de entrada (o de un subagente) no hay evento.
  assert.deepEqual(ev({ type: "stream_event", parent_tool_use_id: null, event: { type: "message_start", message: { usage: { output_tokens: 1 } } } }), [
    { tipo: "tokens", salida: 1, nuevo: true },
  ]);
  assert.deepEqual(ev({ type: "stream_event", parent_tool_use_id: "t1", event: { type: "message_start", message: { usage } } }), []);
  assert.deepEqual(
    ev({
      type: "result",
      is_error: false,
      modelUsage: { "claude-opus-5-5": { inputTokens: 4, contextWindow: 1_000_000 }, "claude-haiku-5-5": { contextWindow: 200_000 }, raro: {} },
    }),
    [
      { tipo: "contexto", ventanas: { "claude-opus-5-5": 1_000_000, "claude-haiku-5-5": 200_000 } },
      { tipo: "fin", error: null, ttl: null },
    ],
  );
});

test("transcript: cuenta las compactaciones (compact_boundary), sin las de subagentes", () => {
  const l = (o: unknown) => JSON.stringify(o);
  const t = [
    l({ type: "user", message: { content: "hola" } }),
    l({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: 167_000 } }),
    l({ type: "system", subtype: "compact_boundary", isSidechain: true }),
    l({ type: "system", subtype: "turn_duration" }),
    l({ type: "assistant", message: { id: "m1", content: [{ type: "text", text: "Hola." }], usage: { input_tokens: 3 } } }),
    l({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual" } }),
  ].join("\n");
  const r = conversacionDe("00000000-0000-4000-8000-000000000000", "/t.jsonl", t);
  assert.equal(r.compactaciones, 2);
  // Cada compactación va en la conversación como línea de sistema (B18).
  assert.equal(r.total, 4);
  assert.deepEqual(
    r.mensajes.map((m) => m.compacto ?? null),
    [null, { auto: true, antes: 167_000 }, null, { auto: false, antes: null }],
  );
  // Compactó después del último mensaje: su `usage` es de antes.
  assert.equal(r.compactada, true);
  const sigue = conversacionDe("00000000-0000-4000-8000-000000000000", "/t.jsonl", t + "\n" + l({ type: "assistant", message: { id: "m2", content: [{ type: "text", text: "Sigo." }], usage: { input_tokens: 9 } } }));
  assert.equal(sigue.compactada, false);
  assert.deepEqual(sigue.usage, { input_tokens: 9 });
  assert.equal(conversacionDe("00000000-0000-4000-8000-000000000000", "/t.jsonl", "").compactaciones, 0);
});

test("CTX-43: lectura da el mismo porcentaje y nivel con el tope de la corrida, el global o la ventana", () => {
  // El ejemplo del hallazgo: worker con tope 150 000, global 200 000, ventana 1 M, entrada 120 000.
  assert.deepEqual(lectura(120_000, 1_000_000, 150_000), { umbral: 150_000, pct: 80, nivel: "ambar" });
  // Sin tope de la corrida manda el global; sin ninguno, la ventana.
  assert.deepEqual(lectura(120_000, 1_000_000, 200_000), { umbral: 200_000, pct: 60, nivel: "normal" });
  assert.deepEqual(lectura(120_000, 1_000_000, null), { umbral: 1_000_000, pct: 12, nivel: "normal" });
  // Un tope mayor que la ventana no la pasa.
  assert.equal(lectura(120_000, 200_000, 1_000_000).umbral, 200_000);
  // El anillo (`cuenta`) y la lectura son la misma cuenta.
  const c = cuenta({ input_tokens: 120_000 }, 150_000);
  assert.deepEqual({ umbral: c.umbral, pct: c.pct, nivel: c.nivel }, lectura(120_000, 1_000_000, 150_000));
});

// #2597: con advisor un mensaje son varias llamadas (llamada, asesor, llamada) y su `usage` de arriba es la suma. Dato real: 136k + 139k.
const CON_ASESOR = {
  input_tokens: 4, cache_read_input_tokens: 275_569, cache_creation_input_tokens: 3_709, output_tokens: 900,
  iterations: [
    { type: "message", input_tokens: 2, cache_read_input_tokens: 136_576, cache_creation_input_tokens: 2_417, output_tokens: 300 },
    { type: "advisor_message", input_tokens: 125_659, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, output_tokens: 500 },
    { type: "message", input_tokens: 2, cache_read_input_tokens: 138_993, cache_creation_input_tokens: 1_292, output_tokens: 100 },
  ],
};
const OCUPA = 140_287;

test("#2597: con advisor el anillo, la línea de cambiar de modelo y el desglose cuentan la última llamada, no la suma", () => {
  assert.equal(usados(CON_ASESOR), OCUPA);
  assert.deepEqual(cuenta(CON_ASESOR, 200_000), { usados: OCUPA, umbral: 200_000, pct: 70, falta: 200_000 - OCUPA, nivel: "ambar" });
  assert.equal(tokensParaAviso({ pagUsage: CON_ASESOR, vivoUsage: null }), OCUPA);
  const linea = JSON.stringify({ type: "assistant", message: { id: "m1", model: "claude-opus-5-5", usage: CON_ASESOR, content: [{ type: "text", text: "Listo." }] } });
  assert.deepEqual(pedidosDe([linea]), [{ total: OCUPA, modelo: "claude-opus-5-5" }]);
});

test("#2597: el usage que llega a la ventana conserva `iterations`, del stream y del transcript", () => {
  const [, ev] = parsearLinea(JSON.stringify({ type: "stream_event", event: { type: "message_start", message: { id: "m1", usage: CON_ASESOR } } }));
  assert.ok(ev?.tipo === "contexto");
  assert.equal(usados(ev.usage), OCUPA);
  const r = conversacionDe("00000000-0000-4000-8000-000000000000", "/t.jsonl", JSON.stringify({ type: "assistant", message: { id: "m1", model: "claude-opus-5-5", usage: CON_ASESOR, content: [{ type: "text", text: "Listo." }] } }));
  assert.equal(usados(r.usage as Tokens), OCUPA);
});

test("#2597: el panel de consumo: la fila pesa la última llamada y el gasto sigue siendo la suma", async () => {
  const ruta = path.join(mkdtempSync(path.join(os.tmpdir(), "asesor-")), "s.jsonl");
  writeFileSync(ruta, JSON.stringify({ type: "assistant", message: { id: "m1", model: "claude-opus-5-5", usage: CON_ASESOR, content: [] } }) + "\n");
  const l = new Lector(ruta, 0);
  await l.leer();
  assert.equal(usados(l.lectura.uso), OCUPA);
  assert.deepEqual(l.lectura.total["claude-opus-5-5"], { entrada: 4, cacheCreado: 3_709, cacheLeido: 275_569, salida: 900 });
});
