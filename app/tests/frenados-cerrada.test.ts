// `pa --parar` con Trama cerrada: `mirarEventos` arranca al final de `eventos.jsonl`, así que al abrir hay que mirar lo que pasó antes. Sin
// eso el worker frenado a propósito parecía muerto y se avisaba como falla (electron/pa.ts, con un `pa` falso).
import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      try {
        return next(spec.replace(/\.js$/, ".ts"), ctx);
      } catch {}
    }
    return next(spec, ctx);
  },
});

const raiz = carpetaTemporal("frenados-");
after(() => rmSync(raiz, { recursive: true, force: true }));
const paDir = path.join(raiz, "pa");
mkdirSync(paDir);
const hilo = (id: string) => ({ id, estado: "murio", proyecto: "demo", inicio: 1 });
writeFileSync(path.join(raiz, "lista.json"), JSON.stringify({ version: 1, hilos: [hilo("a"), hilo("b")] }));
const bin = path.join(raiz, "pa.sh");
writeFileSync(bin, `#!/bin/sh\ncat '${path.join(raiz, "lista.json")}'\n`);
chmodSync(bin, 0o755);
writeFileSync(path.join(paDir, "eventos.jsonl"), `${JSON.stringify({ tipo: "inicio", id: "a", proyecto: "demo", ts: 5 })}\n${JSON.stringify({ tipo: "parar", id: "a", proyecto: "demo", ts: 9 })}\n`);
Object.assign(process.env, { HOME: raiz, HILOS_PA: bin, HILOS_STATE: path.join(raiz, "hilos"), PA_STATE: paDir, XDG_STATE_HOME: path.join(raiz, "st"), XDG_CONFIG_HOME: path.join(raiz, "cf") });
const { leerHilos } = await import("../electron/pa.ts");

test("el que se frenó con Trama cerrada lleva `frenado_en`; el que murió, no", async () => {
  const l = (await leerHilos()) as { datos: { hilos: { id: string; frenado_en?: number }[] } };
  assert.deepEqual(l.datos.hilos.map((h) => [h.id, h.frenado_en]), [["a", 9], ["b", undefined]]);
});
