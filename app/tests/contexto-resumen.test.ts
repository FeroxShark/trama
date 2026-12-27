// El resumen incremental del panel de contexto: las cifras son las de antes de resumir (fixtures/contexto-cifras.json, calculado leyendo
// el transcript entero) aunque el archivo llegue de a pedazos, y un renglón nuevo no hace releer lo ya leído.
import assert from "node:assert/strict";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { DEL_DISCO, RESPUESTA_CONTEXT, transcriptInventado } from "./transcript-inventado.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// El main se importa con los .js de sus imports (como en dist-electron): se mapean a los .ts del checkout.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const casa = carpetaTemporal("trama-resumen-");
process.env.HOME = casa;
process.env.XDG_CONFIG_HOME = path.join(casa, "config");
process.env.CLAUDE_CONFIG_DIR = path.join(casa, "claude");
process.env.PA_STATE = path.join(casa, "pa");

const { leerResumen } = await import("../electron/contexto-jsonl.ts");
const { desdeClaude, desdeTranscript } = await import("../electron/contexto-desglose.ts");

const ESPERADO = JSON.parse(readFileSync(new URL("./fixtures/contexto-cifras.json", import.meta.url), "utf8"));
const lineas = transcriptInventado();
const corte = lineas.findIndex((l) => l.includes("compact_boundary")) + 1;
/** Como en un subagente: todas las líneas vienen marcadas. */
const deLado = lineas.filter((l) => !l.includes('"isSidechain":true')).map((l) => l.replace(/^\{(?=")/, '{"isSidechain":true,'));
/** Escribe `texto` de a pedazos (cortando líneas y letras por la mitad), pidiendo el resumen después de cada uno. */
async function deAPedazos(nombre: string, texto: string, lado: boolean) {
  const f = path.join(casa, `${nombre}.jsonl`);
  const bytes = Buffer.from(texto);
  writeFileSync(f, "");
  let r = await leerResumen(f, { lado });
  for (let i = 0; i < bytes.length; i += 1777) {
    appendFileSync(f, bytes.subarray(i, i + 1777));
    r = await leerResumen(f, { lado });
  }
  return r!.resumen;
}

for (const [caso, ls, lado] of [
  ["entero", lineas, false],
  ["compactado", lineas.slice(0, corte), false],
  ["subagente", deLado, true],
] as const)
  test(`las cifras del panel son las de antes: ${caso}`, async () => {
    // Sin salto de línea al final: la última línea cuenta igual.
    for (const [nombre, texto] of [[`${caso}-a`, ls.join("\n") + "\n"], [`${caso}-b`, ls.join("\n")]]) {
      const r = await deAPedazos(nombre, texto, lado);
      const e = ESPERADO[caso];
      assert.deepEqual(JSON.parse(JSON.stringify(desdeTranscript(r, DEL_DISCO))), e.transcript);
      assert.deepEqual(JSON.parse(JSON.stringify(desdeClaude(RESPUESTA_CONTEXT, { id: "x", usos: r.usos, info: r.info, medidoEn: 1 }))), e.claude);
      assert.deepEqual(r.compactada, e.compactada);
      assert.deepEqual(r.ultimo?.total, e.pedidos.at(-1).total);
      assert.equal(r.primero, e.pedidos[0].total);
      assert.equal(r.cwd, e.cwd);
    }
  });

test("lo que ya se devolvió no cambia cuando llegan más líneas", async () => {
  const f = path.join(casa, "foto.jsonl");
  writeFileSync(f, lineas.slice(0, 14).join("\n") + "\n");
  const antes = (await leerResumen(f))!.resumen;
  const foto = JSON.stringify(antes);
  appendFileSync(f, lineas.slice(14).join("\n") + "\n");
  await leerResumen(f);
  assert.equal(JSON.stringify(antes), foto);
});

test("un renglón nuevo no hace releer el transcript entero, aunque en el medio se mire otro", async () => {
  const { desgloseContexto } = await import("../electron/contexto-panel.ts");
  const dir = path.join(casa, "claude", "projects", "proyecto-inventado");
  mkdirSync(dir, { recursive: true });
  mkdirSync(path.join(casa, "pa", "proyecto-inventado"), { recursive: true });
  const pedido = (id: string, n: number) => JSON.stringify({ type: "assistant", cwd: casa, message: { id, model: "claude-sonnet-5-6", content: [], usage: { input_tokens: n } } }) + "\n";
  const relleno = JSON.stringify({ type: "user", message: { role: "user", content: "x".repeat(1 << 20) } }) + "\n";
  const worker = (n: number, mb: number) => {
    const sid = `7f1c2a40-0000-4000-8000-00000000001${n}`;
    const id = `20261223-000000-${n}`;
    writeFileSync(path.join(casa, "pa", "proyecto-inventado", `${id}.sid`), sid);
    const f = path.join(dir, `${sid}.jsonl`);
    writeFileSync(f, pedido("primero", 1000) + relleno.repeat(mb) + pedido("segundo", 5000));
    return { id, f };
  };
  const grande = worker(1, 40);
  const otro = worker(2, 1);
  const sistema = async () => (await desgloseContexto({ worker: grande.id })).categorias.find((c) => c.id === "sistema")?.tokens;
  const antes = await sistema();
  await desgloseContexto({ worker: otro.id });
  // Se pisa el primer pedido en su lugar (mismo archivo, mismo tamaño): sólo quien relea desde el principio se entera.
  const fd = openSync(grande.f, "r+");
  writeSync(fd, " ".repeat(pedido("primero", 1000).length - 1), 0);
  closeSync(fd);
  appendFileSync(grande.f, pedido("tercero", 9000));
  assert.equal((await desgloseContexto({ worker: grande.id })).usado, 9000);
  assert.equal(await sistema(), antes);
});
