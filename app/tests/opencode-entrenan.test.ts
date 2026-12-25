// «No usar modelos que entrenan con tus datos»: la lista, el arranque del ajuste, el selector y reparto (prendido, apagado, sin clave, regla y desconocido).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { asegurarEvitarEntrenan } from "../electron/modelos-config.ts";
import { entrenaDe, filtrado, usadosEnReglas } from "../electron/opencode-entrenan.ts";
import { sinEntrenar } from "../electron/opencode-ajustes.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(new RegExp("\\\\", "g"), "/").replace(new RegExp("^(?!\\.)"), "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const { modeloDe, nombreModelo, aplicarModelos, conNoDisponible, MODELOS } = await import("../src/hilo/opciones.tsx");

const MALO = "opencode:opencode/big-pickle";

test("la lista: entrena, no, desconocido y lo que no es de OpenCode", () => {
  assert.equal(entrenaDe(MALO), "entrena");
  assert.equal(entrenaDe("dsh:opencode/big-pickle"), "entrena");
  assert.equal(entrenaDe("opencode-go/beam-contributor"), "entrena");
  assert.equal(entrenaDe("opencode/deepseek-v4.1-flash-free"), "no");
  assert.equal(entrenaDe("opencode/nuevo-raro-free"), "nosabe");
  assert.equal(entrenaDe("opencode:nvidia/deepseek-ai/deepseek-v4.1-flash"), "nosabe");
  assert.equal(entrenaDe("claude-opus-5-6"), null);
});

test("sólo filtra prendido de forma explícita", () => {
  const lista = ["opencode/big-pickle", "opencode/nuevo-raro-free"];
  assert.deepEqual(sinEntrenar(lista, true), ["opencode/nuevo-raro-free"]);
  assert.deepEqual(sinEntrenar(lista, false), lista);
  assert.deepEqual(sinEntrenar(lista, undefined), lista);
  assert.equal(filtrado(MALO, "true"), false);
});

test("arranca prendido; apagado si una regla ya usa uno; excluir no cuenta; no pisa lo elegido", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "entrenan-"));
  const ver = async (json: object | null, hay = true) => {
    const ruta = path.join(dir, `${Math.random()}.json`);
    if (json) writeFileSync(ruta, JSON.stringify(json));
    await asegurarEvitarEntrenan(ruta, () => hay);
    try {
      return (JSON.parse(readFileSync(ruta, "utf8")) as Record<string, unknown>).evitar_modelos_que_entrenan;
    } catch {
      return "sin archivo";
    }
  };
  assert.equal(await ver(null), true);
  assert.equal(await ver(null, false), "sin archivo");
  assert.equal(await ver({ version: 1, excluir: [MALO] }), true);
  assert.equal(await ver({ version: 1, workers: { lectura: { modelo: MALO } } }), false);
  assert.equal(await ver({ version: 1, evitar_modelos_que_entrenan: false }), false);
  assert.deepEqual(usadosEnReglas({ lider: { modelo: MALO } }), [MALO]);
});

test("reparto: la regla con un modelo filtrado cae al siguiente y lo dice; apagado y sin clave la respetan", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "entrenan-rep-"));
  const correr = (clave: boolean | undefined) => {
    const ruta = path.join(dir, "modelos.json");
    writeFileSync(path.join(dir, "cupos.json"), "{}");
    writeFileSync(ruta, JSON.stringify({ version: 1, reparto: "fijo", workers: { lectura: { modelo: MALO } }, ...(clave === undefined ? {} : { evitar_modelos_que_entrenan: clave }) }));
    const r = spawnSync(process.execPath, [path.join(import.meta.dirname, "../electron/cli/reparto.ts"), "--tipo", "lectura", "--json"], {
      encoding: "utf8",
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: dir, USERPROFILE: dir, TRAMA_MODELOS: ruta, PA_STATE: path.join(dir, "pa"), HILOS_STATE: path.join(dir, "h"), REPARTO_OPENCODE_FIJO: '["opencode/big-pickle","opencode/deepseek-v4.1-flash-free"]', REPARTO_CUPOS_FIJOS: path.join(dir, "cupos.json") },
    });
    assert.ok(r.stdout, r.stderr);
    return JSON.parse(r.stdout) as { modelo: string | null; avisos: string[] };
  };
  const on = correr(true);
  assert.equal(on.modelo, "opencode:opencode/deepseek-v4.1-flash-free");
  assert.ok(on.avisos.some((a) => a.includes("usa tus datos para entrenar")), on.avisos.join(" | "));
  assert.equal(correr(false).modelo, MALO);
  assert.equal(correr(undefined).modelo, MALO);
});

test("un chat que usaba un modelo filtrado lo sigue mostrando como suyo, no disponible: nunca pasa solo a otro", () => {
  const base = { gemini: false, locales: [], lider: null, opencodeModelos: ["opencode/big-pickle", "opencode/deepseek-v4.1-flash-free"] };
  aplicarModelos({ ...base, sinEntrenar: true });
  assert.ok(!MODELOS.some((m) => m.id === MALO), "no se ofrece");
  assert.equal(modeloDe(MALO), MALO);
  assert.match(nombreModelo(MALO), /Big Pickle/);
  assert.equal(conNoDisponible(MODELOS, MALO).find((m) => m.id === MALO)?.id, MALO);
  assert.equal(conNoDisponible(MODELOS, "claude-opus-5-6"), MODELOS);
  aplicarModelos(base);
  assert.equal(conNoDisponible(MODELOS, MALO), MODELOS);
});
