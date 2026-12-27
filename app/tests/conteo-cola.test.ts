// Un chat grande abierto por su cola (electron/lider.ts, `conversacionLider` con `parcial`): cuántas veces compactó y lo que quedó
// después de la última tienen que ser los de todo el archivo, sin leerlo entero para la primera página.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("hilos-conteo-");
after(() => rmSync(tmp, { recursive: true, force: true }));
Object.assign(process.env, { HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa") });
const SID = "5ec0d311-0000-4000-8000-0000000000c0";
const carpeta = path.join(tmp, "claude", "projects", "-tmp-x");
mkdirSync(carpeta, { recursive: true });
mkdirSync(path.join(tmp, "estado"), { recursive: true });
const archivo = path.join(carpeta, `${SID}.jsonl`);

const l = (o: unknown) => JSON.stringify(o) + "\n";
const compacta = (i: number) => l({ type: "system", subtype: "compact_boundary", uuid: `c-${i}`, parentUuid: null, compactMetadata: { trigger: "auto", preTokens: 150_000 } });
const vuelta = (i: number, peso = 10) =>
  l({ type: "user", uuid: `u-${i}`, message: { content: `p ${i} ${"x".repeat(8_000)}` } }) +
  l({ type: "assistant", uuid: `a-${i}`, message: { id: `m-${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: `r ${i}` }], usage: { input_tokens: peso } } });

test("abierto por la cola, lo que compactó antes se cuenta aparte y llega completo", async () => {
  const lider = await import("../electron/lider.ts");
  const { lecturas } = await import("../electron/conv-cache.ts");
  writeFileSync(archivo, Array.from({ length: 9 }, (_, i) => vuelta(i) + compacta(i)).join("") + vuelta(50, 61_000) + Array.from({ length: 300 }, (_, i) => vuelta(100 + i)).join(""));
  const pedido = { sid: SID, sinImagenes: true, parcial: true };
  const p = await lider.conversacionLider(pedido);
  assert.equal(p.parcial, true);
  assert.equal(p.conteoPendiente, true, "la página dice que su cuenta no es la de todo el archivo");
  assert.equal(lecturas.completas, 0);

  const c = await lider.conteoLider(SID);
  assert.deepEqual([c.compactaciones, c.dejo], [9, 61_000]);
  assert.equal(lecturas.completas, 0, "contar no deja la conversación entera en memoria");

  // Ya contado, las páginas que siguen lo traen al día (también lo que compactó recién).
  appendFileSync(archivo, compacta(9) + vuelta(900, 47_000));
  const q = await lider.conversacionLider(pedido);
  assert.deepEqual([q.parcial, q.conteoPendiente, q.compactaciones, q.dejo], [true, undefined, 10, 47_000]);
  const entera = await lider.conversacionLider({ sid: SID, completa: true });
  assert.deepEqual([entera.compactaciones, entera.dejo], [10, 47_000]);
});
