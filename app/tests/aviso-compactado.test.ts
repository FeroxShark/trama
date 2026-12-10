// Tablero #2477: tras compactar (`/compact` o compactación automática), el aviso de cambio de modelo
// («Cambiar a X relee toda la conversación») cuenta el contexto posterior al último `compact_boundary`,
// nunca el uso del último mensaje anterior a la compactación.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { conversacionDe } from "../electron/lider-arma.ts";
import { tokensParaAviso } from "../src/hilo/contexto-logica.ts";

const SID = "00000000-0000-4000-8000-000000002477";
const l = (o: unknown) => JSON.stringify(o);

const usoViejo = { input_tokens: 1_000, cache_read_input_tokens: 162_000, cache_creation_input_tokens: 0, output_tokens: 300 };
const usoNuevo = { input_tokens: 500, cache_read_input_tokens: 56_500, cache_creation_input_tokens: 0, output_tokens: 200 };

describe("aviso de cambio de modelo tras compact_boundary (#2477)", () => {
  it("cuenta el uso posterior al compact_boundary y no el viejo de 163 k", () => {
    const transcript = [
      l({ type: "user", message: { content: "Empecemos con la tarea larga." } }),
      l({ type: "assistant", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "text", text: "Listo." }], usage: usoViejo } }),
      l({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual", preTokens: 163_000 } }),
      l({ type: "user", message: { content: "Seguimos después de compactar." } }),
      l({ type: "assistant", message: { id: "m2", model: "claude-opus-5-5", content: [{ type: "text", text: "Sigo." }], usage: usoNuevo } }),
    ].join("\n");

    const pag = conversacionDe(SID, "/t.jsonl", transcript);
    assert.equal(pag.compactada, false);
    assert.equal(
      tokensParaAviso({ pagUsage: pag.usage, vivoUsage: null, compactada: pag.compactada, mensajes: pag.mensajes }),
      57_000,
    );
    assert.equal(
      tokensParaAviso({ pagUsage: pag.usage, vivoUsage: usoNuevo, compactada: pag.compactada, mensajes: pag.mensajes }),
      57_000,
    );
  });

  it("justo tras compact_boundary (sin turno posterior) descarta los 163 k previos y usa vivoUsage si llegó", () => {
    const transcript = [
      l({ type: "user", message: { content: "Trabajo largo." } }),
      l({ type: "assistant", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "text", text: "Hecho." }], usage: usoViejo } }),
      l({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: 163_000 } }),
    ].join("\n");

    const pag = conversacionDe(SID, "/t.jsonl", transcript);
    assert.equal(pag.compactada, true);
    assert.equal(
      tokensParaAviso({ pagUsage: pag.usage, vivoUsage: null, compactada: pag.compactada, mensajes: pag.mensajes }),
      0,
    );
    assert.equal(
      tokensParaAviso({ pagUsage: pag.usage, vivoUsage: usoNuevo, compactada: pag.compactada, mensajes: pag.mensajes }),
      57_000,
    );
  });

  it("con varias compactaciones usa sólo lo posterior al último compact_boundary", () => {
    const usoMedio = { input_tokens: 1_000, cache_read_input_tokens: 119_000, cache_creation_input_tokens: 0, output_tokens: 250 };
    const transcript = [
      l({ type: "user", message: { content: "Parte 1" } }),
      l({ type: "assistant", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "text", text: "R1" }], usage: usoViejo } }),
      l({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: 163_000 } }),
      l({ type: "user", message: { content: "Parte 2" } }),
      l({ type: "assistant", message: { id: "m2", model: "claude-opus-5-5", content: [{ type: "text", text: "R2" }], usage: usoMedio } }),
      l({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "manual", preTokens: 120_000 } }),
      l({ type: "user", message: { content: "Parte 3" } }),
      l({ type: "assistant", message: { id: "m3", model: "claude-opus-5-5", content: [{ type: "text", text: "R3" }], usage: usoNuevo } }),
    ].join("\n");

    const pag = conversacionDe(SID, "/t.jsonl", transcript);
    assert.equal(pag.compactaciones, 2);
    assert.equal(pag.compactada, false);
    assert.equal(
      tokensParaAviso({ pagUsage: pag.usage, vivoUsage: null, compactada: pag.compactada, mensajes: pag.mensajes }),
      57_000,
    );
  });
});
