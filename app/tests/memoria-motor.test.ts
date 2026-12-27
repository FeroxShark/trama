// Los topes de memoria del motor: cada prueba falla si lo que retiene o reserva vuelve a crecer sin límite.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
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
const jsonl = await import("../electron/contexto-jsonl.ts");
const conv = await import("../electron/conv-cache.ts");
const { delgado } = await import("../electron/cli/pa/hilos.ts");
const { Lector } = await import("../electron/transcripts.ts");
const { AlmacenMemoria } = await import("../electron/memoria-almacen.ts");

const tmp = carpetaTemporal("trama-memoria-");
// La carpeta se va siempre al salir. Si matan la prueba, la borra scripts/test.mjs, que le da a este archivo un TMPDIR propio.
/** Un transcript de unos `mb` MB. */
function transcript(nombre: string, mb: number): string {
  const f = path.join(tmp, `${nombre}.jsonl`);
  const linea = JSON.stringify({ type: "user", message: { role: "user", content: "x".repeat(1 << 20) } }) + "\n";
  writeFileSync(f, linea.repeat(mb));
  return f;
}
/** Usa un transcript y lo borra: son decenas de MB cada uno. */
async function usar(f: string, uso: (f: string) => Promise<unknown>) {
  try {
    await uso(f);
  } finally {
    rmSync(f, { force: true });
  }
}

test("panel de contexto: de un transcript grande queda sólo el resumen y se suelta si nadie lo pide", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    for (let i = 0; i < 5; i++) await usar(transcript(`panel${i}`, 12), jsonl.leerResumen);
    assert.equal(jsonl.retenido().archivos, 5);
    assert.ok(jsonl.retenido().bytes < 64 * 1024, `retiene ${jsonl.retenido().bytes}`);
    for (let i = 5; i < jsonl.TOPE + 5; i++) await usar(transcript(`panel${i}`, 0), jsonl.leerResumen);
    assert.equal(jsonl.retenido().archivos, jsonl.TOPE);
    mock.timers.tick(jsonl.QUIETO_MS);
    assert.equal(jsonl.retenido().archivos, 0);
  } finally {
    mock.timers.reset();
  }
});

test("conversaciones: tope por peso, el chat cerrado se suelta y la quieta también", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    conv.olvidarConv();
    for (let i = 0; i < 6; i++) await usar(transcript(`conv${i}`, 20), (f) => conv.convDe(`s${i}`, f));
    assert.ok(conv.retenidas().bytes <= conv.MAX_BYTES, `retiene ${conv.retenidas().bytes}`);
    assert.ok(conv.retenidas().sesiones >= 2);
    conv.olvidarConv();
    await usar(transcript("cerrado", 1), async (f) => {
      await conv.convDe("c", f);
      await conv.convDe("c#gemini", f);
      await conv.convDe("otro", f);
    });
    conv.olvidarConv("c");
    assert.equal(conv.retenidas().sesiones, 1);
    mock.timers.tick(conv.QUIETA_MS);
    assert.equal(conv.retenidas().sesiones, 0);

    // Las colas parciales (`convCola`) también tienen tope por peso y cantidad y se sueltan al quedar quietas.
    conv.olvidarConv();
    const colaGrande = (nombre: string) => {
      const f = path.join(tmp, `${nombre}.jsonl`);
      const pad = JSON.stringify({ type: "user", message: { role: "user", content: "x".repeat(512 * 1024) } }) + "\n";
      const fin = Array.from({ length: 12 }, (_, k) => JSON.stringify({ type: "user", message: { role: "user", content: `fin ${k}` } }) + "\n").join("");
      writeFileSync(f, pad.repeat(6) + fin);
      return f;
    };
    for (let i = 0; i < conv.MAX_COLAS + 4; i++) await usar(colaGrande(`cola${i}`), (f) => conv.convCola(`q${i}`, f, 10));
    assert.ok(conv.retenidas().sesiones <= conv.MAX_COLAS, `retiene ${conv.retenidas().sesiones} colas`);
    assert.ok(conv.retenidas().bytes <= conv.MAX_BYTES_COLA, `retiene ${conv.retenidas().bytes} bytes de cola`);
    mock.timers.tick(conv.QUIETA_MS);
    assert.equal(conv.retenidas().sesiones, 0);
  } finally {
    mock.timers.reset();
  }
});

test("lista de hilos: de cada mensaje no se guarda el contenido pesado", () => {
  const gordo = "y".repeat(1 << 20);
  const a = delgado({ type: "assistant", cwd: "/x", toolUseResult: { stdout: gordo }, message: { model: "m", usage: { output_tokens: 1 }, content: [{ type: "tool_use", input: { content: gordo } }] } });
  const u = delgado({ type: "user", message: { content: [{ type: "text", text: gordo }, { type: "image", source: { data: gordo } }] } });
  assert.ok(JSON.stringify(a).length < 500);
  assert.ok(JSON.stringify(u).length < 5000);
});

test("consumo: se lee de a trozos chicos y una línea larga igual cuenta", async () => {
  const f = path.join(tmp, "consumo.jsonl");
  const msg = (id: string, relleno: number) =>
    JSON.stringify({ type: "assistant", message: { id, model: "m", usage: { output_tokens: 5 }, content: [{ type: "text", text: "z".repeat(relleno) }] } }) + "\n";
  writeFileSync(f, "");
  for (let i = 0; i < 100; i++) appendFileSync(f, msg(`a${i}`, 50_000));
  const reservar = Buffer.allocUnsafe.bind(Buffer);
  let mayor = 0;
  const espia = mock.method(Buffer, "allocUnsafe", (n: number) => ((mayor = Math.max(mayor, n)), reservar(n)));
  const l = new Lector(f, 0);
  try {
    await l.leer();
    assert.ok(mayor <= 1 << 20, `reservó ${mayor}`);
    appendFileSync(f, msg("larga", 2 << 20) + msg("despues", 10));
    await l.leer();
  } finally {
    espia.mock.restore();
  }
  assert.equal(l.lectura.total.m?.salida, 5 * 102);
  rmSync(f);
});

test("búsqueda en la memoria: no trae los textos de todo el índice", () => {
  const almacen = AlmacenMemoria.abrir(path.join(tmp, "m.sqlite"), { modeloId: "x", dims: 4 });
  almacen.guardarDocumento({
    clave: "d", fuente: "doc", ruta: "/d.md", proyecto: "", titulo: "t", mtime_ms: 1, tamano: 1, sha256: "s",
    fragmentos: Array.from({ length: 50 }, (_, i) => ({ encabezado: "", linea_inicio: i, linea_fin: i, texto: `parte ${i}`, vector: [1, i / 50, 0, 0] })),
  });
  const P = Object.getPrototypeOf(new DatabaseSync(":memory:").prepare("SELECT 1"));
  const all = P.all;
  let filas = 0;
  const espia = mock.method(P, "all", function (this: unknown, ...a: unknown[]) {
    const r = all.apply(this, a);
    filas += r.length;
    return r;
  });
  try {
    const r = almacen.buscarVectorial([1, 0, 0, 0], { limite: 3 }, 0);
    assert.deepEqual(r.map((x) => x.texto), ["parte 0", "parte 1", "parte 2"]);
    assert.ok(filas <= 3, `trajo ${filas} filas de una`);
  } finally {
    espia.mock.restore();
    almacen.cerrar();
  }
});
