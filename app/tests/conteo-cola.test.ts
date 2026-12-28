// Un chat grande abierto por su cola (electron/lider.ts, `conversacionLider` con `parcial`): cuántas veces compactó y lo que quedó
// después de la última tienen que ser los de todo el archivo, sin leerlo entero para la primera página.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { registerHooks, syncBuiltinESMExports } from "node:module";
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

async function midiendoBytes<T>(fn: () => Promise<T>): Promise<{ res: T; bytes: number }> {
  let bytes = 0;
  const abrirReal = fsPromises.open.bind(fsPromises);
  const original = fsPromises.open;
  (fsPromises as { open: typeof fsPromises.open }).open = (async (...args: Parameters<typeof fsPromises.open>) => {
    const h = await abrirReal(...args);
    const leerReal = h.read.bind(h);
    (h as { read: typeof h.read }).read = (async (...rargs: Parameters<typeof h.read>) => {
      const r = await (leerReal as (...x: unknown[]) => Promise<{ bytesRead: number }>)(...rargs);
      bytes += r.bytesRead;
      return r;
    }) as typeof h.read;
    return h;
  }) as typeof fsPromises.open;
  syncBuiltinESMExports(); // sin esto el `import { open }` del código no ve el espía y siempre se medirían 0 bytes
  try {
    return { res: await fn(), bytes };
  } finally {
    (fsPromises as { open: typeof fsPromises.open }).open = original;
    syncBuiltinESMExports();
  }
}

test("conteo: reabrir tras soltar memoria usa el caché en disco sin releer lo ya contado y sólo guarda números", async () => {
  const { conteoListo, convConteo, convDe, olvidarConv, rutaCacheConteo } = await import("../electron/conv-cache.ts");
  const { conteoDe } = await import("../electron/lider-arma.ts");
  const sid = "5ec0d311-0000-4000-8000-0000000000c1";
  const f = path.join(carpeta, `${sid}.jsonl`);
  const ruido = l({ type: "progress", uuid: "p-ruido", data: { detalle: "secreto-no-guardar ".repeat(200) } }) + l({ type: "file-history-snapshot", snapshot: { a: "z".repeat(4_000) } });
  const base =
    Array.from({ length: 6 }, (_, i) => ruido + vuelta(i) + compacta(i)).join("") +
    vuelta(50, 61_000) +
    Array.from({ length: 200 }, (_, i) => (i % 5 === 0 ? ruido : "") + vuelta(100 + i)).join("");
  writeFileSync(f, base);

  olvidarConv();
  const primero = await convConteo(sid, f);
  assert.deepEqual(primero, { compactaciones: 6, dejo: 61_000 });
  const entero = conteoDe(await convDe(sid, f));
  assert.deepEqual(primero, entero);

  // El caché en disco guarda sólo números por ruta, nunca textos ni uuids del transcript.
  const crudo = readFileSync(rutaCacheConteo(), "utf8");
  const json = JSON.parse(crudo) as { version: number; entradas: Record<string, Record<string, unknown>> };
  assert.equal(json.version, 1);
  const entrada = json.entradas[path.resolve(f)];
  assert.ok(entrada, "debe quedar guardado en disco por ruta");
  for (const [k, v] of Object.entries(entrada)) assert.equal(typeof v, "number", `el campo ${k} debe ser número`);
  for (const prohibido of ["secreto-no-guardar", "p-ruido", "u-100", "c-0"]) {
    assert.ok(!crudo.includes(prohibido), `el caché no debe guardar "${prohibido}"`);
  }

  // Soltar memoria (simula >10 min quieto o reinicio): reabrir no lee bytes del transcript.
  olvidarConv();
  const listo = await midiendoBytes(() => conteoListo(sid, f));
  assert.deepEqual(listo.res, { compactaciones: 6, dejo: 61_000 });
  assert.equal(listo.bytes, 0, "sin cambios no debe leer el archivo");

  olvidarConv();
  const reabierto = await midiendoBytes(() => convConteo(sid, f));
  assert.deepEqual(reabierto.res, { compactaciones: 6, dejo: 61_000 });
  assert.equal(reabierto.bytes, 0, "convConteo sin cambios no debe releer el archivo");

  // Si sólo creció al final, continúa desde donde quedó sin releer el prefijo de varios MB.
  appendFileSync(f, compacta(6) + vuelta(900, 47_000));
  olvidarConv();
  const crecio = await midiendoBytes(() => convConteo(sid, f));
  assert.deepEqual(crecio.res, { compactaciones: 7, dejo: 47_000 });
  assert.ok(crecio.bytes < 20_000, `leyó ${crecio.bytes} bytes al crecer un turno: releyó el archivo`);
});

test("conteo: si el archivo se achica, cambia de inodo o se reescribe, se cuenta de nuevo", async () => {
  const { convConteo, convDe, olvidarConv } = await import("../electron/conv-cache.ts");
  const { conteoDe } = await import("../electron/lider-arma.ts");
  const sid = "5ec0d311-0000-4000-8000-0000000000c2";
  const f = path.join(carpeta, `${sid}.jsonl`);

  writeFileSync(f, vuelta(1) + compacta(1) + vuelta(2, 30_000) + compacta(2) + vuelta(3, 40_000) + compacta(3) + vuelta(4, 50_000));
  assert.deepEqual(await convConteo(sid, f), { compactaciones: 3, dejo: 50_000 });

  // Sólo cambia la fecha (touch): conserva la cuenta sin releer todo.
  const st = statSync(f);
  utimesSync(f, st.atimeMs / 1000, st.mtimeMs / 1000 + 5);
  olvidarConv();
  const tocado = await midiendoBytes(() => convConteo(sid, f));
  assert.deepEqual(tocado.res, { compactaciones: 3, dejo: 50_000 });
  assert.ok(tocado.bytes <= 512, `sólo debió comprobar la huella (${tocado.bytes} bytes)`);

  // Se achica (mismo inodo): cuenta de nuevo.
  writeFileSync(f, vuelta(1) + compacta(1) + vuelta(2, 21_000));
  olvidarConv();
  assert.deepEqual(await convConteo(sid, f), conteoDe(await convDe(sid, f)));
  assert.deepEqual(await convConteo(sid, f), { compactaciones: 1, dejo: 21_000 });

  // Se reescribe en el lugar y queda más grande (mismo inodo, otro contenido): detecta la huella y cuenta de nuevo.
  writeFileSync(f, Array.from({ length: 10 }, (_, i) => vuelta(20 + i)).join(""));
  olvidarConv();
  assert.deepEqual(await convConteo(sid, f), { compactaciones: 0 });

  // Cambia de inodo (reemplazo atómico): cuenta de nuevo aunque crezca.
  const tmpNuevo = `${f}.nuevo`;
  writeFileSync(tmpNuevo, Array.from({ length: 12 }, (_, i) => vuelta(40 + i)).join("") + compacta(9) + vuelta(99, 55_000));
  renameSync(tmpNuevo, f);
  olvidarConv();
  assert.deepEqual(await convConteo(sid, f), { compactaciones: 1, dejo: 55_000 });
});

test("conteo: coincide con la lectura entera en vueltas atrás, bloques del mismo mensaje, sintéticos, sidechain y líneas cortadas", async () => {
  const { convConteo, convDe, olvidarConv } = await import("../electron/conv-cache.ts");
  const { conteoDe } = await import("../electron/lider-arma.ts");
  const sid = "5ec0d311-0000-4000-8000-0000000000c3";
  const f = path.join(carpeta, `${sid}.jsonl`);

  const comprobar = async (etiqueta: string) => {
    olvidarConv();
    const got = await convConteo(sid, f);
    olvidarConv();
    const exp = conteoDe(await convDe(sid, f));
    assert.deepEqual(got, exp, etiqueta);
    return got;
  };

  // Orden de claves real (parentUuid/isSidechain/type al principio, uuid al final), ruta con barras invertidas,
  // compact_boundary en sidechain (ignorado), error sintético tras compactar (ignorado para dejo) y mensaje en 2 partes.
  writeFileSync(
    f,
    [
      l({ parentUuid: null, isSidechain: false, cwd: "C:\\Proyectos\\demo", type: "user", message: { content: "hola" }, uuid: "u-1" }),
      l({ parentUuid: "u-1", isSidechain: false, type: "assistant", message: { id: "m-1", model: "m", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 100 } }, uuid: "a-1" }),
      l({ parentUuid: null, isSidechain: true, type: "system", subtype: "compact_boundary", uuid: "c-side" }),
      l({ parentUuid: null, isSidechain: false, type: "system", subtype: "compact_boundary", uuid: "c-1" }),
      l({ parentUuid: "c-1", isSidechain: false, isApiErrorMessage: true, type: "assistant", message: { id: "m-err", model: "<synthetic>", content: [{ type: "text", text: "err" }], usage: { input_tokens: 999 } }, uuid: "a-err" }),
      l({ parentUuid: "a-err", isSidechain: false, type: "assistant", message: { id: "m-2", model: "m", content: [{ type: "thinking", thinking: "p" }] }, uuid: "a-2a" }),
      l({ parentUuid: "a-2a", isSidechain: false, type: "assistant", message: { id: "m-2", model: "m", content: [{ type: "text", text: "r" }], usage: { input_tokens: 1_000, cache_read_input_tokens: 40_000 } }, uuid: "a-2b" }),
    ].join(""),
  );
  assert.deepEqual(await comprobar("inicial"), { compactaciones: 1, dejo: 41_000 });

  // Tercer bloque del mismo `mid` (m-2) tras retomar desde disco actualiza `dejo` (con iterations de advisor).
  appendFileSync(
    f,
    l({
      parentUuid: "a-2b",
      isSidechain: false,
      type: "assistant",
      message: {
        id: "m-2",
        model: "m",
        content: [{ type: "tool_use", id: "t1", name: "Bash", input: {} }],
        usage: {
          input_tokens: 90_000,
          iterations: [
            { type: "message", input_tokens: 40_000 },
            { type: "advisor", input_tokens: 20_000 },
            { type: "message", input_tokens: 30_000, cache_read_input_tokens: 15_000 },
          ],
        },
      },
      uuid: "a-2c",
    }),
  );
  assert.deepEqual(await comprobar("fusion-mid-advisor"), { compactaciones: 1, dejo: 45_000 });

  // Un `progress` en el medio entre a-2c y u-2 NO cuenta como vuelta atrás.
  appendFileSync(
    f,
    l({ parentUuid: "a-2c", isSidechain: false, type: "progress", data: { paso: 1 }, uuid: "p-1" }) +
      l({ parentUuid: "p-1", isSidechain: false, type: "user", message: { content: "sigue" }, uuid: "u-2" }) +
      l({ parentUuid: "u-2", isSidechain: false, type: "assistant", message: { id: "m-3", model: "m", content: [{ type: "text", text: "ya" }], usage: { input_tokens: 88_000 } }, uuid: "a-3" }),
  );
  assert.deepEqual(await comprobar("progress-en-medio"), { compactaciones: 1, dejo: 45_000 });

  // Vuelta atrás cruzando lo ya guardado en disco: cuelga de a-1 (antes de c-1) y descarta la compactación.
  appendFileSync(f, l({ parentUuid: "a-1", isSidechain: false, type: "user", message: { content: "atras" }, uuid: "u-back" }));
  assert.deepEqual(await comprobar("vuelta-atras-disco"), { compactaciones: 0 });

  // Línea cortada al final + JSON entero sin `\n` + salto que llega después.
  appendFileSync(f, l({ type: "system", subtype: "compact_boundary", uuid: "c-2" }) + '{"type":"assistant","uuid":"a-sin","message":{"id":"m-sin","content":[{"type":"text","text":"ho');
  assert.deepEqual(await comprobar("linea-cortada"), { compactaciones: 1 });
  appendFileSync(f, 'la"}],"usage":{"input_tokens":33000}}}');
  assert.deepEqual(await comprobar("entera-sin-salto"), { compactaciones: 1, dejo: 33_000 });
  appendFileSync(f, "\n");
  assert.deepEqual(await comprobar("salto-despues"), { compactaciones: 1, dejo: 33_000 });
});

test("conteo: renglones cortados entre dos pedazos, con acentos, dan lo mismo que la lectura entera; un caché roto se ignora", async () => {
  const { conteoListo, convConteo, convDe, olvidarConv, rutaCacheConteo } = await import("../electron/conv-cache.ts");
  const { conteoDe } = await import("../electron/lider-arma.ts");
  const sid = "5ec0d311-0000-4000-8000-0000000000c4";
  const f = path.join(carpeta, `${sid}.jsonl`);
  // Bastante más que un pedazo de lectura, con renglones de tamaños distintos (y uno más largo que un pedazo): las `ñ` caen en los cortes.
  const largo = l({ type: "user", uuid: "u-largo", message: { content: "ñandú ".repeat(250_000) } });
  writeFileSync(f, Array.from({ length: 400 }, (_, i) => l({ type: "user", uuid: `u-${i}`, message: { content: "á".repeat(3_000 + i * 7) } }) + (i % 90 === 0 ? compacta(i) : "") + (i === 200 ? largo : "")).join("") + vuelta(900, 52_000));
  writeFileSync(rutaCacheConteo(), '{"version":1,"entradas":{"cortado');
  olvidarConv();
  const contando = convConteo(sid, f);
  assert.equal(await conteoListo(sid, f), null, "mientras se cuenta, la página no espera");
  const contado = await contando;
  assert.deepEqual(contado, { compactaciones: 5, dejo: 52_000 });
  assert.deepEqual(contado, conteoDe(await convDe(sid, f)));
  assert.equal(JSON.parse(readFileSync(rutaCacheConteo(), "utf8")).version, 1, "el caché roto se escribe de nuevo");

  // Una entrada con basura en los números tampoco se usa.
  writeFileSync(rutaCacheConteo(), JSON.stringify({ version: 1, entradas: { [path.resolve(f)]: { bytes: "x", compactaciones: 99 } } }));
  assert.deepEqual(await convConteo(sid, f), contado);
});

test("conteo: seguir desde disco tras una vuelta atrás, un aviso en el medio o un bloque sin `usage` coincide con la lectura entera", async () => {
  const { convConteo, convDe, olvidarConv } = await import("../electron/conv-cache.ts");
  const { conteoDe } = await import("../electron/lider-arma.ts");
  const f = path.join(carpeta, "5ec0d311-0000-4000-8000-0000000000c5.jsonl");
  const linea = (type: string, uuid: string, parentUuid: string | null, message?: unknown, subtype?: string) => l({ type, subtype, uuid, parentUuid, message });
  const dice = (uuid: string, padre: string, mid: string, peso?: number) => linea("assistant", uuid, padre, { id: mid, model: "m", content: [{ type: "text", text: "t" }], ...(peso ? { usage: { input_tokens: peso } } : {}) });
  const pide = (uuid: string, padre: string | null) => linea("user", uuid, padre, { content: "hola" });
  const resultado = (uuid: string, padre: string) => linea("user", uuid, padre, { content: [{ type: "tool_result", tool_use_id: "x", content: "r" }] });
  const marca = (uuid: string, padre: string) => linea("system", uuid, padre, undefined, "compact_boundary");
  const destrabo = (uuid: string, padre: string) => linea("system", uuid, padre, undefined, "trama_destrabo");
  // Cada caso, en las tandas en que va creciendo el archivo.
  const casos: Record<string, string[]> = {
    "vuelta atrás que descarta la compactación, ya guardada": [dice("a1", "", "m0") + marca("c", "a1") + pide("u", "a1"), dice("a2", "u", "m1", 500)],
    "vuelta atrás a un resultado con un aviso en el medio": [dice("a1", "", "m0") + resultado("r", "a1") + destrabo("d", "r"), marca("c", "d") + dice("a2", "c", "m1", 400), dice("a3", "r", "m2", 900)],
    "el mensaje que dejó sigue creciendo y su último bloque guardado no trae `usage`": [marca("c", "") + dice("a1", "c", "m0", 700) + dice("a2", "a1", "m0"), dice("a3", "a2", "m0", 300)],
    "volver atrás a un resultado sin mensaje que sumar": [marca("c", "") + dice("a1", "c", "m0", 800) + pide("u", "a1") + resultado("r", "a1"), pide("u2", "r")],
    "vuelta atrás desde antes de un aviso y el mismo mensaje sigue": [marca("c", "") + dice("a1", "c", "m0", 600) + destrabo("d", "a1"), pide("u", "a1") + dice("a2", "u", "m1", 100), dice("a3", "a1", "m0", 200)],
  };
  for (const [nombre, tandas] of Object.entries(casos)) {
    writeFileSync(f, "");
    for (const tanda of tandas) {
      appendFileSync(f, tanda);
      olvidarConv();
      assert.deepEqual(await convConteo(nombre, f), conteoDe(await convDe(nombre, f)), nombre);
    }
    rmSync(f);
  }
});
