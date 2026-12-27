// El chat de Trama ofrece TODOS los esfuerzos que el catálogo de Codex declara para cada modelo (sin el recorte de `pa`)
// y `partirCodex` valida contra esos mismos niveles, cayendo a "medium" sólo si el nivel no existe para ese modelo.
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { partirCodex } from "../electron/codex-stream.ts";
import { vistaModelos } from "../electron/modelos-config.ts";
import { leerCodexModelos } from "../electron/cli/codex-modelos.ts";
import { effortsDe, ponerConfig, type ConfigModelos } from "../src/hilo/modelos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const TODOS_ASTRA = ["low", "medium", "high", "xhigh", "max", "ultra", "persistent"];
const dir = carpetaTemporal("trama-codex-efforts-chat-");
after(() => rmSync(dir, { recursive: true, force: true }));

writeFileSync(
  path.join(dir, "models_cache.json"),
  JSON.stringify({
    models: [
      {
        slug: "gpt-6.3-astra",
        display_name: "GPT-6.3 Astra",
        visibility: "list",
        priority: 1,
        context_window: 400_000,
        supported_reasoning_levels: TODOS_ASTRA.map((effort) => ({ effort, description: effort })),
      },
      {
        slug: "gpt-6.2-sol",
        display_name: "GPT-6.2 Sol",
        visibility: "list",
        priority: 2,
        context_window: 500_000,
        supported_reasoning_levels: ["low", "medium", "high", "xhigh", "max", "ultra"].map((effort) => ({ effort, description: effort })),
      },
    ],
  }),
);

test("selector del chat y partirCodex respetan los 7 niveles del catálogo de gpt-6.3-astra", () => {
  const prev = process.env.CODEX_HOME;
  process.env.CODEX_HOME = dir;
  try {
    const codexEfforts = Object.fromEntries(leerCodexModelos().filter((m) => m.efforts.length).map((m) => [m.slug, m.efforts]));
    const vista = vistaModelos(null, false, [], false, [], {}, "gratis", [], null, { openai: true }, codexEfforts);
    assert.ok(vista, "vistaModelos debe devolver vista");
    ponerConfig(vista as unknown as ConfigModelos);

    // (a) La lista del selector del chat trae los 7 en el mismo orden.
    assert.deepEqual([...effortsDe("codex:gpt-6.3-astra")], TODOS_ASTRA);
    // Y gpt-6.2-sol no hereda "persistent".
    assert.deepEqual([...effortsDe("codex:gpt-6.2-sol")], ["low", "medium", "high", "xhigh", "max", "ultra"]);

    // (b) partirCodex acepta niveles nuevos y cae a "medium" si el nivel no existe para ese modelo.
    assert.deepEqual(partirCodex("codex:gpt-6.3-astra", "ultra"), { modelo: "gpt-6.3-astra", effort: "ultra" });
    assert.deepEqual(partirCodex("codex:gpt-6.3-astra", "persistent"), { modelo: "gpt-6.3-astra", effort: "persistent" });
    assert.deepEqual(partirCodex("codex:gpt-6.3-astra-ultra"), { modelo: "gpt-6.3-astra", effort: "ultra" });
    assert.deepEqual(partirCodex("codex:gpt-6.3-astra", "inventado"), { modelo: "gpt-6.3-astra", effort: "medium" });
    assert.deepEqual(partirCodex("codex:gpt-6.2-sol", "persistent"), { modelo: "gpt-6.2-sol", effort: "medium" });
  } finally {
    ponerConfig(null);
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
  }
});
