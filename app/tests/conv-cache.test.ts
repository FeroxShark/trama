// La conversación de un líder leída de a poco (electron/conv-cache.ts): sólo la cola que creció,
// y de cero si el archivo se achicó, cambió de inodo o se reescribió.
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { COLA_UMBRAL, convCola, convDe, lecturas, olvidarConv } from "../electron/conv-cache.ts";
import type { RespuestaHilo } from "../src/datos/contrato.ts";
import { combinarPagina } from "../src/hilo/paginas-lider.ts";
import { conversacionDe, imagenesDePagina, paginaDe } from "../electron/lider-arma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const dir = carpetaTemporal("hilos-conv-");
const SID = "00000000-0000-4000-8000-000000000001";
let archivo = "";
let k = 0;

beforeEach(() => {
  olvidarConv();
  lecturas.completas = lecturas.incrementales = lecturas.colas = 0;
  archivo = path.join(dir, `t${++k}.jsonl`);
});

const l = (o: unknown) => JSON.stringify(o) + "\n";
const pregunta = (t: string) => l({ type: "user", message: { content: t } });
const respuesta = (t: string, id = "m" + t) => l({ type: "assistant", message: { id, model: "claude-opus-5-5", content: [{ type: "text", text: t }], usage: { input_tokens: 5 } } });
const pagina = async (n = 500) => paginaDe(await convDe(SID, archivo), SID, archivo, { n });
const entera = (texto: string, n = 500) => conversacionDe(SID, archivo, texto, { n });

test("conv-cache: la primera lectura es entera y la siguiente sólo trae lo nuevo", async () => {
  let texto = pregunta("hola") + respuesta("que tal");
  writeFileSync(archivo, texto);
  assert.deepEqual(await pagina(), entera(texto));
  assert.deepEqual([lecturas.completas, lecturas.incrementales], [1, 0]);

  const nuevo = pregunta("otra") + respuesta("sí");
  appendFileSync(archivo, nuevo);
  texto += nuevo;
  const r = await pagina();
  assert.deepEqual(r, entera(texto));
  assert.equal(r.total, 4);
  assert.deepEqual([lecturas.completas, lecturas.incrementales], [1, 1]);

  // Sin cambios: nada que leer, mismo resultado.
  assert.deepEqual(await pagina(), entera(texto));
  assert.equal(lecturas.completas, 1);
});

test("conv-cache: una línea a medio escribir espera a que llegue entera", async () => {
  const a = pregunta("hola");
  const b = respuesta("ñandú con acentos: áéíóú");
  writeFileSync(archivo, a + b.slice(0, 30));
  assert.equal((await pagina()).total, 1);
  appendFileSync(archivo, b.slice(30));
  const r = await pagina();
  assert.equal(r.total, 2);
  assert.deepEqual(r, entera(a + b));
  assert.equal(lecturas.completas, 1);
});

test("conv-cache: una última línea sin salto de línea pero entera se cuenta, y el salto que llega después no la duplica", async () => {
  const sin = (s: string) => s.trimEnd();
  writeFileSync(archivo, pregunta("hola") + sin(respuesta("listo")));
  assert.equal((await pagina()).total, 2);
  appendFileSync(archivo, "\n" + pregunta("y?"));
  const r = await pagina();
  assert.equal(r.total, 3);
  assert.deepEqual(r, entera(pregunta("hola") + respuesta("listo") + pregunta("y?")));
});

test("conv-cache: el resultado de una herramienta que llega después se pega a su llamada, y los pedazos del mismo mensaje se juntan", async () => {
  const uso = l({ type: "assistant", message: { id: "m1", content: [{ type: "tool_use", id: "tu1", name: "Bash", input: { command: "ls" } }], usage: { input_tokens: 1 } } });
  writeFileSync(archivo, pregunta("corré ls") + uso);
  const r1 = await pagina();
  assert.equal(r1.mensajes.at(-1)!.det?.[0].resultado, undefined);

  const res = l({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "tu1", content: "a.txt\nb.txt" }] } });
  const otro = l({ type: "assistant", message: { id: "m1", content: [{ type: "text", text: "Ahí está." }], usage: { input_tokens: 2 } } });
  appendFileSync(archivo, res + otro);
  const r2 = await pagina();
  const todo = pregunta("corré ls") + uso + res + otro;
  assert.deepEqual(r2, entera(todo));
  assert.equal(r2.total, 2, "los dos pedazos de m1 son un solo mensaje");
  assert.match(String(r2.mensajes.at(-1)!.det?.[0].resultado?.texto), /a\.txt/);
  assert.equal(lecturas.completas, 1);
});

test("conv-cache: compactar suma al conteo y la marca se mantiene entre lecturas", async () => {
  writeFileSync(archivo, pregunta("a") + respuesta("b"));
  assert.equal((await pagina()).compactaciones, 0);
  const cb = l({ type: "system", subtype: "compact_boundary", compactMetadata: { trigger: "auto", preTokens: 900 } });
  appendFileSync(archivo, cb);
  const r = await pagina();
  assert.equal(r.compactaciones, 1);
  assert.equal(r.compactada, true);
  assert.deepEqual(r, entera(pregunta("a") + respuesta("b") + cb));
});

test("conv-cache: si el archivo se achica se lee entero de nuevo", async () => {
  writeFileSync(archivo, pregunta("uno") + respuesta("dos") + pregunta("tres") + respuesta("cuatro"));
  assert.equal((await pagina()).total, 4);
  const corto = pregunta("uno") + respuesta("dos");
  writeFileSync(archivo, corto); // mismo inodo, más chico
  const r = await pagina();
  assert.equal(r.total, 2);
  assert.deepEqual(r, entera(corto));
  assert.equal(lecturas.completas, 2);
});

test("conv-cache: si cambia de inodo (rotación, reemplazo) se lee entero aunque sea más grande", async () => {
  writeFileSync(archivo, pregunta("uno") + respuesta("dos"));
  assert.equal((await pagina()).total, 2);
  const otro = pregunta("A") + respuesta("B") + pregunta("C") + respuesta("D") + pregunta("E");
  const tmp = archivo + ".nuevo";
  writeFileSync(tmp, otro);
  renameSync(tmp, archivo);
  const r = await pagina();
  assert.equal(r.total, 5);
  assert.deepEqual(r, entera(otro));
  assert.equal(lecturas.completas, 2);
});

test("conv-cache: reescrito en el lugar y más grande: lo que ya no coincide con lo leído se detecta", async () => {
  writeFileSync(archivo, pregunta("uno") + respuesta("dos"));
  assert.equal((await pagina()).total, 2);
  const otro = pregunta("UNO") + respuesta("DOS") + pregunta("tres") + respuesta("cuatro");
  writeFileSync(archivo, otro); // mismo inodo
  const r = await pagina();
  assert.deepEqual(r, entera(otro));
  assert.equal(r.total, 4);
  assert.equal(lecturas.completas, 2);
});

test("conv-cache: un archivo de más de un pedazo (con líneas gigantes y multibyte) da lo mismo que leerlo entero", async () => {
  const grande = "ñ€😀 ".repeat(700_000); // ~ 5,6 MB en una sola línea
  let texto = pregunta("hola") + respuesta(grande, "g1");
  for (let i = 0; i < 400; i++) texto += pregunta("p" + i) + respuesta("r" + "áé".repeat(30) + i);
  writeFileSync(archivo, texto);
  const r = await pagina(500);
  assert.deepEqual(r, entera(texto, 500));
  assert.equal(r.total, 802);
});

test("conv-cache: dos lecturas a la vez no suman lo nuevo dos veces", async () => {
  writeFileSync(archivo, pregunta("a") + respuesta("b"));
  await pagina();
  appendFileSync(archivo, pregunta("c") + respuesta("d"));
  const [x, y] = await Promise.all([pagina(), pagina()]);
  assert.equal(x.total, 4);
  assert.equal(y.total, 4);
});

test("conv-cache: sin archivo o sin transcript, vacío y sin romper", async () => {
  assert.equal(paginaDe(await convDe(SID, null), SID, null).total, 0);
  rmSync(archivo, { force: true });
  assert.equal((await pagina()).total, 0);
  // Un archivo que se borra después de leerlo vuelve a vacío, y si reaparece se lee de cero.
  writeFileSync(archivo, pregunta("a"));
  assert.equal((await pagina()).total, 1);
  rmSync(archivo);
  assert.equal((await pagina()).total, 0);
  writeFileSync(archivo, pregunta("a") + respuesta("b"));
  assert.equal((await pagina()).total, 2);
});

test("conv-cache: dos sesiones no se mezclan", async () => {
  const otra = archivo + ".otra";
  writeFileSync(archivo, pregunta("a"));
  writeFileSync(otra, pregunta("x") + respuesta("y") + pregunta("z"));
  const SID2 = "00000000-0000-4000-8000-000000000002";
  assert.equal(paginaDe(await convDe(SID, archivo), SID, archivo).total, 1);
  assert.equal(paginaDe(await convDe(SID2, otra), SID2, otra).total, 3);
  appendFileSync(archivo, respuesta("b"));
  assert.equal(paginaDe(await convDe(SID, archivo), SID, archivo).total, 2);
  assert.equal(paginaDe(await convDe(SID2, otra), SID2, otra).total, 3);
  assert.equal(lecturas.completas, 2);
});

test("conv-cache: la primera página de un transcript grande lee sólo la cola, nunca el archivo entero", async () => {
  // Un transcript de ~6 MB con bloques grandes al principio y mensajes normales al final.
  const relleno = "A".repeat(400_000);
  const lineas: string[] = [];
  for (let i = 0; i < 14; i++) {
    lineas.push(
      l({
        type: "user",
        uuid: `u-img-${i}`,
        message: { content: [{ type: "text", text: `foto ${i}` }, { type: "image", source: { type: "base64", media_type: "image/png", data: relleno } }] },
      }),
    );
    lineas.push(l({ type: "assistant", uuid: `a-img-${i}`, message: { id: `mi-${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: `visto ${i}` }], usage: { input_tokens: 10 } } }));
  }
  for (let i = 0; i < 80; i++) {
    lineas.push(l({ type: "progress", data: { step: i } }));
    lineas.push(l({ type: "user", uuid: `u-${i}`, message: { content: `pregunta ${i} con ñandú` } }));
    lineas.push(l({ type: "assistant", uuid: `a-${i}`, message: { id: `m-${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: `respuesta ${i} áéíóú` }], usage: { input_tokens: 5 } } }));
  }
  const texto = lineas.join("");
  writeFileSync(archivo, texto);
  const tam = statSync(archivo).size;
  assert.ok(tam > COLA_UMBRAL * 8, `tamaño ${tam}`);

  // Espía los bytes leídos del archivo real: si se vuelve a leer entero, este test falla.
  let bytesLeidos = 0;
  const abrirReal = fsPromises.open.bind(fsPromises);
  const espia = mock.method(fsPromises, "open", async (...args: Parameters<typeof fsPromises.open>) => {
    const h = await abrirReal(...args);
    const leerReal = h.read.bind(h);
    (h as { read: typeof h.read }).read = (async (...rargs: Parameters<typeof h.read>) => {
      const r = await (leerReal as (...x: unknown[]) => Promise<{ bytesRead: number }>)(...rargs);
      bytesLeidos += r.bytesRead;
      return r;
    }) as typeof h.read;
    return h;
  });

  let resCola: Awaited<ReturnType<typeof convCola>>;
  try {
    resCola = await convCola(SID, archivo, 54);
  } finally {
    espia.mock.restore();
    syncBuiltinESMExports();
  }

  assert.equal(resCola.parcial, true);
  assert.ok(resCola.inicio > 0);
  assert.deepEqual([lecturas.completas, lecturas.colas], [0, 1], "no debe leer el archivo entero para la primera página");
  assert.ok(bytesLeidos < tam / 2, `leyó ${bytesLeidos} de ${tam} bytes: volvió a leer el archivo entero`);

  const pagCola = paginaDe(resCola.est, SID, archivo, { n: 50, parcial: resCola.parcial, colaInicio: resCola.inicio });
  const pagEntera = entera(texto, 50);
  assert.equal(pagCola.parcial, true);
  assert.equal(pagCola.colaInicio, resCola.inicio);
  assert.ok(pagCola.desde > 0);
  assert.deepEqual(
    pagCola.mensajes.map(({ rol, uuid, texto: t }) => ({ rol, uuid, texto: t })),
    pagEntera.mensajes.map(({ rol, uuid, texto: t }) => ({ rol, uuid, texto: t })),
  );

  // Al crecer el transcript, la segunda lectura es incremental y mantiene el mismo `inicio`.
  appendFileSync(archivo, l({ type: "user", uuid: "u-nuevo", message: { content: "recién llegado" } }));
  const res2 = await convCola(SID, archivo, 54);
  assert.equal(res2.parcial, true);
  assert.equal(res2.inicio, resCola.inicio);
  assert.deepEqual([lecturas.completas, lecturas.colas, lecturas.incrementales], [0, 1, 1]);
  assert.equal(paginaDe(res2.est, SID, archivo, { n: 50, parcial: res2.parcial, colaInicio: res2.inicio }).mensajes.at(-1)?.texto, "recién llegado");
});

test("conv-cache: una línea gigante (>1 MB) con UTF-8 partida entre ventanas en la cola da el mismo resultado que leer entero", async () => {
  const prefijo = Array.from({ length: 12 }, (_, i) => l({ type: "user", uuid: `old-${i}`, message: { content: "x".repeat(200_000) } })).join("");
  const enorme = "ñ€😀 ".repeat(300_000); // ~2,4 MB en una sola línea en la cola
  const cola =
    l({ type: "user", uuid: "u-g", message: { content: enorme } }) +
    Array.from({ length: 5 }, (_, i) => l({ type: "assistant", uuid: `a-${i}`, message: { id: `mg-${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: `r${i}` }], usage: { input_tokens: 1 } } })).join("");
  const todo = prefijo + cola;
  writeFileSync(archivo, todo);

  const r = await convCola(SID, archivo, 6);
  assert.equal(r.parcial, true);
  assert.equal(lecturas.completas, 0);
  const pCola = paginaDe(r.est, SID, archivo, { n: 6, parcial: r.parcial, colaInicio: r.inicio });
  const pEntera = entera(todo, 6);
  assert.deepEqual(
    pCola.mensajes.map(({ rol, uuid, texto: t }) => ({ rol, uuid, texto: t })),
    pEntera.mensajes.map(({ rol, uuid, texto: t }) => ({ rol, uuid, texto: t })),
  );
});

test("paginaDe sinImagenes difiere fotos de usuario y de herramientas; imagenesDePagina las devuelve enteras", async () => {
  const b64u = "U".repeat(50_000);
  const b64t = "T".repeat(60_000);
  const texto =
    l({ type: "user", uuid: "u1", message: { content: [{ type: "text", text: "mirá" }, { type: "image", source: { type: "base64", media_type: "image/png", data: b64u } }] } }) +
    l({ type: "assistant", uuid: "a1", message: { id: "m1", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "tu1", name: "Read", input: { file_path: "/a.png" } }], usage: { input_tokens: 1 } } }) +
    l({ type: "user", uuid: "u2", message: { content: [{ type: "tool_result", tool_use_id: "tu1", content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: b64t } }] }] } });
  writeFileSync(archivo, texto);
  const est = await convDe(SID, archivo);
  const liviana = paginaDe(est, SID, archivo, { n: 50, sinImagenes: true });
  assert.equal(liviana.imagenesPendientes, true);
  assert.deepEqual(liviana.mensajes[0]!.imagenes, [{ tipo: "image/png", datos: "", pendiente: true }]);
  assert.deepEqual(liviana.mensajes[1]!.det?.[0]!.resultado?.imagenes, [{ tipo: "image/jpeg", datos: "", pendiente: true }]);
  assert.ok(JSON.stringify(liviana).length < 2000, "la primera pantalla viaja sin base64");

  const completa = paginaDe(est, SID, archivo, { n: 50, sinImagenes: false });
  const imgs = imagenesDePagina(completa);
  assert.equal(imgs.imagenes.length, 2);
  assert.deepEqual(imgs.imagenes[0]!.imagenes, [{ tipo: "image/png", datos: b64u }]);
  assert.deepEqual(imgs.imagenes[1]!.det?.tu1, [{ tipo: "image/jpeg", datos: b64t }]);
});

test("conv-cache: soltado el archivo entero, la cola que sigue empalma con lo que ya se había subido a leer", async () => {
  const una = (i: number) => l({ type: "user", uuid: `u-${i}`, message: { content: `p ${i} ${"x".repeat(8_000)}` } }) + l({ type: "assistant", uuid: `a-${i}`, message: { id: `m-${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: `r ${i}` }] } });
  writeFileSync(archivo, Array.from({ length: 300 }, (_, i) => una(i)).join(""));
  const como = (p: ReturnType<typeof paginaDe>) => p as unknown as RespuestaHilo;
  const vista = combinarPagina(null, como(await pagina(400))).pagina;
  olvidarConv();
  appendFileSync(archivo, una(300));
  const c = await convCola(SID, archivo, 54);
  assert.equal(c.parcial, true);
  const { pagina: p } = combinarPagina(vista, como(paginaDe(c.est, SID, archivo, { n: 50, parcial: true, colaInicio: c.inicio })));
  const real = await pagina(402);
  assert.deepEqual([p.desde, p.total, p.parcial], [200, 602, undefined]);
  assert.deepEqual(p.mensajes.map((m) => [m.i, m.uuid]), real.mensajes.map((m) => [m.i, m.uuid]));
});

/** Un transcript encadenado como el de Claude Code (cada línea cuelga de la anterior), de más de 3 MB. */
const cadena = (n: number, desde = 0, padre: string | null = null) =>
  Array.from({ length: n }, (_, k) => {
    const i = desde + k;
    const p = k === 0 ? padre : `a-${i - 1}`;
    return (
      l({ type: "user", uuid: `u-${i}`, parentUuid: p, message: { content: `p ${i} ${"x".repeat(8_000)}` } }) +
      l({ type: "assistant", uuid: `a-${i}`, parentUuid: `u-${i}`, message: { id: `m-${i}`, model: "claude-opus-5-5", content: [{ type: "text", text: `r ${i}` }], usage: { input_tokens: 100 + i } } })
    );
  }).join("");
const ultimos = (est: Awaited<ReturnType<typeof convDe>>) => paginaDe(est, SID, archivo, { n: 50 }).mensajes.map((m) => m.uuid);

test("conv-cache: volver atrás a un mensaje anterior a la ventana leída no muestra lo descartado", async () => {
  writeFileSync(archivo, cadena(400) + cadena(3, 1000, "a-40"));
  const c = await convCola(SID, archivo, 54);
  olvidarConv();
  const real = ultimos(await convDe(SID, archivo));
  assert.deepEqual(real.slice(-7), ["a-40", "u-1000", "a-1000", "u-1001", "a-1001", "u-1002", "a-1002"]);
  assert.deepEqual(ultimos(c.est), real);
});

test("conv-cache: también si se vuelve atrás con la cola ya leída", async () => {
  writeFileSync(archivo, cadena(400));
  assert.equal((await convCola(SID, archivo, 54)).parcial, true);
  appendFileSync(archivo, cadena(2, 1000, "a-40"));
  const c = await convCola(SID, archivo, 54);
  olvidarConv();
  assert.deepEqual(ultimos(c.est), ultimos(await convDe(SID, archivo)));
});

test("conv-cache: una línea que cuelga de algo que no está en el archivo no obliga a leerlo entero", async () => {
  writeFileSync(archivo, cadena(400) + cadena(3, 1000, "no-existe"));
  const c = await convCola(SID, archivo, 54);
  assert.equal(c.parcial, true);
  assert.equal(lecturas.completas, 0);
  assert.equal(ultimos(c.est).at(-1), "a-1002");
});

test("conv-cache: volver muy atrás salta directo a la posición encontrada sin duplicar la ventana ni leer el principio", async () => {
  // ~10 MB: a-500 queda a ~4,1 MB del inicio (~6 MB desde el final), con 70 mensajes después para no necesitar leer antes de a-500.
  const contenido = cadena(1200) + cadena(35, 1000, "a-500");
  writeFileSync(archivo, contenido);
  const tam = statSync(archivo).size;
  const posUuid = Buffer.from(contenido).indexOf('"uuid":"a-500"');
  const posLinea = Buffer.from(contenido).lastIndexOf(10, posUuid) + 1;

  let bytesLeidos = 0;
  let minOffset = Infinity;
  const abrirReal = fsPromises.open.bind(fsPromises);
  const espia = mock.method(fsPromises, "open", async (...args: Parameters<typeof fsPromises.open>) => {
    const h = await abrirReal(...args);
    const leerReal = h.read.bind(h);
    (h as { read: typeof h.read }).read = (async (...rargs: Parameters<typeof h.read>) => {
      const pos = rargs[3];
      if (typeof pos === "number" && pos < minOffset) minOffset = pos;
      const r = await (leerReal as (...x: unknown[]) => Promise<{ bytesRead: number }>)(...rargs);
      bytesLeidos += r.bytesRead;
      return r;
    }) as typeof h.read;
    return h;
  });
  syncBuiltinESMExports(); // sin esto el `import { open }` del código no ve el espía

  let c: Awaited<ReturnType<typeof convCola>>;
  try {
    c = await convCola(SID, archivo, 54);
  } finally {
    espia.mock.restore();
    syncBuiltinESMExports();
  }

  assert.equal(c.parcial, true, "al saltar directo a a-500 no necesita leer el principio del archivo");
  assert.equal(c.inicio, posLinea, "debe aterrizar exactamente al inicio de la línea de a-500");
  assert.ok(minOffset > 1_000_000 && bytesLeidos > 0, `leyó desde ${minOffset}: no debió llegar al principio del archivo`);
  assert.equal(lecturas.completas, 0);
  // 1 MB de cola + 1 pasada de estanAntes (~8 MB en pedazos de 4 MB) + 1 lectura del salto (~5,5 MB): mucho menos que duplicar en vueltas.
  assert.ok(bytesLeidos < tam * 1.6, `leyó ${bytesLeidos} de ${tam} bytes: buscó o duplicó varias veces`);
  olvidarConv();
  assert.deepEqual(ultimos(c.est), ultimos(await convDe(SID, archivo)));
});

test("conv-cache: volver muy atrás con la cola ya cargada salta directo sin buscar dos veces", async () => {
  const base = cadena(1200);
  writeFileSync(archivo, base);
  assert.equal((await convCola(SID, archivo, 54)).parcial, true);
  appendFileSync(archivo, cadena(35, 1000, "a-500"));
  const tam = statSync(archivo).size;
  const posUuid = Buffer.from(base).indexOf('"uuid":"a-500"');
  const posLinea = Buffer.from(base).lastIndexOf(10, posUuid) + 1;

  let bytesLeidos = 0;
  let minOffset = Infinity;
  const abrirReal = fsPromises.open.bind(fsPromises);
  const espia = mock.method(fsPromises, "open", async (...args: Parameters<typeof fsPromises.open>) => {
    const h = await abrirReal(...args);
    const leerReal = h.read.bind(h);
    (h as { read: typeof h.read }).read = (async (...rargs: Parameters<typeof h.read>) => {
      const pos = rargs[3];
      if (typeof pos === "number" && pos < minOffset) minOffset = pos;
      const r = await (leerReal as (...x: unknown[]) => Promise<{ bytesRead: number }>)(...rargs);
      bytesLeidos += r.bytesRead;
      return r;
    }) as typeof h.read;
    return h;
  });
  syncBuiltinESMExports(); // sin esto el `import { open }` del código no ve el espía

  let c: Awaited<ReturnType<typeof convCola>>;
  try {
    c = await convCola(SID, archivo, 54);
  } finally {
    espia.mock.restore();
    syncBuiltinESMExports();
  }

  assert.equal(c.parcial, true);
  assert.equal(c.inicio, posLinea, "debe aterrizar exactamente al inicio de la línea de a-500");
  assert.ok(minOffset > 1_000_000 && bytesLeidos > 0);
  assert.ok(bytesLeidos < tam * 1.6, `leyó ${bytesLeidos} de ${tam} bytes`);
  olvidarConv();
  assert.deepEqual(ultimos(c.est), ultimos(await convDe(SID, archivo)));
});
