// electron/hilo-motor.ts: la conversación de un worker leída en el motor. Tiene que dar lo mismo que `pa --hilo --json --tope 0`
// (más los resultados de las herramientas), leyendo sólo lo que creció. Todo en un tmp, con corridas inventadas.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { zstdCompressSync } from "node:zlib";
import { cmdHilo } from "../electron/cli/pa/hilo.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { crearHilos } from "../electron/hilo-motor.ts";
import { conResultados } from "../electron/hilo-resultados.ts";
import { avanzarConv, convNueva } from "../electron/lider-arma.ts";
import { plataformaActual } from "../electron/rutas.ts";
import { AGY, CODEX, OPENCODE, hiloDe } from "./streams-hilo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("hilos-hilo-motor-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const state = path.join(tmp, "pa");
const proyectos = path.join(tmp, "claude", "projects");
const carpeta = path.join(proyectos, "-tmp-x");
mkdirSync(path.join(state, "atlas"), { recursive: true });
mkdirSync(carpeta, { recursive: true });
const env = { PA_PROJ: proyectos, CLAUDE_CONFIG_DIR: path.join(tmp, "claude") };
const base = { state, env, home: tmp, plat: plataformaActual() };

const l = (o: unknown) => JSON.stringify(o) + "\n";
const ts = (s: number) => new Date(Date.parse("2026-10-14T10:00:00Z") + s * 1000).toISOString();
const usage = { input_tokens: 1, output_tokens: 2 };
/** Una vuelta: pedido, dos herramientas del mismo mensaje con sus resultados y la respuesta. */
const vuelta = (n: number) =>
  l({ type: "user", timestamp: ts(n * 10), message: { content: `pedido ${n} — ñandú` } }) +
  l({ type: "assistant", timestamp: ts(n * 10 + 1), message: { id: `m${n}`, model: "claude-opus-5-5", usage, content: [{ type: "tool_use", id: `a${n}`, name: "Bash", input: { command: "npm test", largo: "x".repeat(3000) } }] } }) +
  l({ type: "assistant", timestamp: ts(n * 10 + 2), message: { id: `m${n}`, model: "claude-opus-5-5", usage, content: [{ type: "tool_use", id: `b${n}`, name: "Read", input: { file_path: "/x/a.ts" } }] } }) +
  l({ type: "user", timestamp: ts(n * 10 + 3), message: { content: [{ type: "tool_result", tool_use_id: `a${n}`, content: "ok" }, { type: "tool_result", tool_use_id: `b${n}`, content: "boom", is_error: true }] } }) +
  l({ type: "assistant", timestamp: ts(n * 10 + 4), message: { id: `r${n}`, model: "claude-opus-5-5", usage, content: [{ type: "text", text: `respuesta ${n}` }] } }) +
  l({ type: "assistant", isSidechain: true, timestamp: ts(n * 10 + 5), message: { id: "s", content: [{ type: "text", text: "de un subagente" }] } }) +
  l({ type: "system", subtype: "compact_boundary", timestamp: ts(n * 10 + 6), content: "Conversation compacted" });

function corrida(id: string, sid: string | null): string {
  writeFileSync(path.join(state, "atlas", `${id}.hilo`), hiloDe("hacé tal cosa", "claude-opus-5-5"));
  if (sid) writeFileSync(path.join(state, "atlas", `${id}.sid`), `${sid}\n`);
  return path.join(carpeta, `${sid}.jsonl`);
}

/** Lo que imprime la CLI, con los resultados pegados como los pegaba la app cuando lanzaba `pa`. */
function porCli(id: string, n: number, antes: number | null, transcript: string | null): unknown {
  let salida = "";
  let error = "";
  const pa = { ...base, io: { out: (s: string) => (salida += s), err: (s: string) => (error += s) } } as unknown as Pa;
  const rc = cmdHilo(pa, [id, "--json", "--tope", "0", "-n", String(n), ...(antes === null ? [] : ["--antes", String(antes)])]);
  assert.equal(rc, 0, error);
  const r = JSON.parse(salida);
  if (transcript === null) return r;
  const est = convNueva();
  avanzarConv(est, transcript);
  return conResultados(r, est);
}
const limpio = (x: unknown) => JSON.parse(JSON.stringify(x));

test("el motor y la CLI devuelven lo mismo, también paginado", async () => {
  const id = "20261014-100000-1";
  const f = corrida(id, "sid-1");
  const texto = vuelta(1) + vuelta(2) + vuelta(3);
  writeFileSync(f, texto);
  const h = crearHilos(() => base);
  for (const [n, antes] of [[50, null], [3, null], [3, 5], [2, 0], [500, 9999]] as const) {
    const r = limpio(await h.leer(id, n, antes));
    assert.deepEqual(r, porCli(id, n, antes, texto), `n=${n} antes=${antes}`);
  }
  const r = limpio(await h.leer(id, 50, null));
  const herramientas = r.mensajes.find((m: any) => m.herramientas.length).herramientas_det;
  assert.deepEqual(herramientas.map((d: any) => d.resultado), [{ texto: "ok", error: false }, { texto: "boom", error: true }]);
});

test("incremental: mientras crece se lee sólo lo nuevo, con líneas cortadas y reescrituras", async () => {
  const id = "20261014-100000-2";
  const f = corrida(id, "sid-2");
  const h = crearHilos(() => base);
  let texto = vuelta(1);
  writeFileSync(f, texto);
  await h.leer(id, 50, null);
  // Media línea: no cuenta hasta completarse.
  const mas = vuelta(2);
  appendFileSync(f, mas.slice(0, 40));
  assert.deepEqual(limpio(await h.leer(id, 50, null)), porCli(id, 50, null, texto + mas.slice(0, 40)));
  appendFileSync(f, mas.slice(40));
  texto += mas;
  assert.deepEqual(limpio(await h.leer(id, 50, null)), porCli(id, 50, null, texto));
  assert.deepEqual(h.lecturas, { completas: 1, incrementales: 2 });
  // Reescrito: se arma de nuevo, sin restos de lo de antes.
  writeFileSync(f, vuelta(7));
  assert.deepEqual(limpio(await h.leer(id, 50, null)), porCli(id, 50, null, vuelta(7)));
});

test("comprimido: igual que sin comprimir; roto, se dice y no sale vacío", async () => {
  const id = "20261014-100000-3";
  const f = corrida(id, "sid-3");
  const texto = vuelta(1) + vuelta(2);
  writeFileSync(`${f}.zst`, zstdCompressSync(Buffer.from(texto)));
  const h = crearHilos(() => base);
  assert.deepEqual(limpio(await h.leer(id, 50, null)), porCli(id, 50, null, texto));
  writeFileSync(`${f}.zst.tmp`, zstdCompressSync(Buffer.from(texto + vuelta(3))).subarray(0, 30));
  renameSync(`${f}.zst.tmp`, `${f}.zst`);
  await assert.rejects(h.leer(id, 50, null), /no puedo leer la conversación/);
});

test("Codex, Gemini y OpenCode salen de su stream, igual que la CLI, y se releen sólo si cambió", async () => {
  const h = crearHilos(() => base);
  for (const [k, stream] of [CODEX, AGY, OPENCODE].entries()) {
    const id = `20261014-100000-4${k}`;
    corrida(id, null);
    const f = path.join(state, "atlas", `${id}.stream.jsonl`);
    writeFileSync(f, stream);
    assert.deepEqual(limpio(await h.leer(id, 50, null)), porCli(id, 50, null, null));
    assert.deepEqual(limpio(await h.leer(id, 2, 2)), porCli(id, 2, 2, null));
  }
  assert.deepEqual(h.lecturas, { completas: 3, incrementales: 3 });
});

test("cambio rápido entre dos: cada respuesta es la suya; una corrida que no existe se rechaza; la memoria está acotada", async () => {
  const h = crearHilos(() => base);
  const ids = Array.from({ length: 12 }, (_, i) => `20261014-110000-${i + 1}`);
  ids.forEach((id, i) => writeFileSync(corrida(id, `sid-r${i}`), l({ type: "user", timestamp: ts(i), message: { content: `soy ${id}` } })));
  const pedidos = [...ids, ...ids].map((id) => h.leer(id, 50, null).then((r: any) => assert.equal(r.mensajes[0].texto, `soy ${id}`)));
  await Promise.all(pedidos);
  assert.ok(h.retenidos().sesiones <= 8);
  await assert.rejects(h.leer("20261014-999999-9", 50, null), /no encuentro la corrida/);
});
