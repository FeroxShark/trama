// Lo escrito sin mandar, en disco (electron/borradores.ts): sobrevive a un reinicio, se acota y suelta los
// adjuntos cuyo archivo ya no está. Con el disco de mentira (una variable) y nunca el estado de Ana.
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { almacenBorradores, armar, BORRADOR_MAX, BORRADORES_MAX, discoImagenesFs, GRACIA_IMAGEN_MS, type ImagenRef, leerFoto, recortar } from "../electron/borradores.ts";
import { discoFiel } from "../electron/archivo-fiel.ts";
import { acotarImagenes, BASE64_MAX, BORRADOR_IMAGENES_BASE64, BORRADOR_IMAGENES_MAX } from "../electron/imagenes.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

/** Un disco de mentira y una forma de "abrir la app de nuevo" sobre él. */
function disco(existe: (ruta: string) => boolean = () => true) {
  const d = { json: null as string | null, escrituras: 0, t: 1000 };
  const abrir = () =>
    almacenBorradores(
      {
        leer: async () => d.json,
        escribir: async (j) => {
          d.json = j;
          d.escrituras++;
        },
      },
      { ahora: () => d.t++, existe },
    );
  return { d, abrir };
}

test("el texto sin mandar sobrevive a un reinicio, con lo elegido en las preguntas y los adjuntos", async () => {
  const { d, abrir } = disco();
  const a = abrir();
  await a.guardar({
    "lider:s1": { texto: "a medio escribir ñ 🙂", archivos: [{ nombre: "nota.md", ruta: "/tmp/x/nota.md" }] },
    "BORRADOR_LIDER": { texto: "", extra: { "q1": "opción B" } },
  });
  const b = await abrir().leer(); // otra trama, mismo disco
  assert.equal(b.borradores["lider:s1"].texto, "a medio escribir ñ 🙂");
  assert.deepEqual(b.borradores["lider:s1"].archivos, [{ nombre: "nota.md", ruta: "/tmp/x/nota.md" }]);
  assert.deepEqual(b.borradores["BORRADOR_LIDER"].extra, { q1: "opción B" });
  assert.equal(d.escrituras, 1);
});

test("una caja vaciada deja de guardarse; un borrador sin nada no ocupa lugar", async () => {
  const { abrir } = disco();
  const a = abrir();
  await a.guardar({ x: { texto: "algo" }, y: { texto: "" }, z: { texto: "", archivos: [] }, w: null, v: 3 });
  assert.deepEqual(Object.keys((await abrir().leer()).borradores), ["x"]);
  await a.guardar({});
  assert.deepEqual((await abrir().leer()).borradores, {});
});

test("tope por borrador: lo que pasa de 200 KB se recorta sin partir un carácter", async () => {
  assert.equal(BORRADOR_MAX, 200 * 1024);
  const { abrir } = disco();
  const a = abrir();
  const grande = "ñ".repeat(BORRADOR_MAX); // 2 bytes cada una
  await a.guardar({ x: { texto: grande }, y: { texto: "🙂".repeat(BORRADOR_MAX) } });
  const r = (await abrir().leer()).borradores;
  assert.ok(Buffer.byteLength(r.x.texto) <= BORRADOR_MAX && Buffer.byteLength(r.x.texto) > BORRADOR_MAX - 2);
  assert.ok(Buffer.byteLength(r.y.texto) <= BORRADOR_MAX);
  assert.ok(!/[\ud800-\udbff]$/.test(r.y.texto), "no queda media pareja suplente");
  assert.equal(recortar("abc", 10), "abc");
  assert.equal(recortar("abcdef", 4), "abcd");
});

test("tope de cantidad: al llegar el 51 se va el que hace más que no se toca", async () => {
  assert.equal(BORRADORES_MAX, 50);
  const { d, abrir } = disco();
  const a = abrir();
  const foto: Record<string, { texto: string }> = {};
  for (let i = 0; i < BORRADORES_MAX; i++) foto[`c${i}`] = { texto: `texto ${i}` };
  const hasta: Record<string, { texto: string }> = {};
  for (const k of Object.keys(foto)) await a.guardar({ ...hasta, [k]: (hasta[k] = foto[k]) }); // de a uno: c0 es el más viejo
  assert.equal(Object.keys((await abrir().leer()).borradores).length, 50);
  d.t += 100;
  await a.guardar({ ...foto, nueva: { texto: "la 51" } });
  const r = (await abrir().leer()).borradores;
  assert.equal(Object.keys(r).length, 50);
  assert.ok(r.nueva, "la nueva entra");
  assert.equal(r.c0, undefined, "se va el más viejo");
  assert.ok(r.c49, "el resto sigue");
});

test("tocar un borrador lo rejuvenece; los que no cambian conservan su momento", async () => {
  const { d, abrir } = disco();
  const a = abrir();
  await a.guardar({ viejo: { texto: "uno" }, otro: { texto: "dos" } });
  const t0 = (await abrir().leer()).borradores.viejo.ts;
  d.t += 5000;
  await a.guardar({ viejo: { texto: "uno" }, otro: { texto: "dos, cambiado" } });
  const r = (await abrir().leer()).borradores;
  assert.equal(r.viejo.ts, t0, "igual: mismo momento");
  assert.ok(r.otro.ts > t0, "cambió: momento nuevo");
});

test("un adjunto cuyo archivo ya no está se suelta en silencio al volver; el texto queda", async () => {
  const vivos = new Set(["/tmp/a.png"]);
  const { abrir } = disco((r) => vivos.has(r));
  await abrir().guardar({
    x: { texto: "mirá esto", archivos: [{ nombre: "a.png", ruta: "/tmp/a.png" }, { nombre: "b.png", ruta: "/tmp/b.png" }] },
    soloAdjunto: { texto: "", archivos: [{ nombre: "b.png", ruta: "/tmp/b.png" }] },
  });
  const r = (await abrir().leer()).borradores;
  assert.deepEqual(r.x.archivos, [{ nombre: "a.png", ruta: "/tmp/a.png" }]);
  assert.equal(r.x.texto, "mirá esto");
  assert.equal(r.soloAdjunto, undefined, "sin texto ni adjuntos que existan no queda nada");
});

test("un archivo roto, de otra versión o ausente da una foto vacía, sin error", () => {
  const vacia = { version: 1, borradores: {} };
  assert.deepEqual(leerFoto(null), vacia);
  assert.deepEqual(leerFoto("{no es json"), vacia);
  assert.deepEqual(leerFoto(JSON.stringify({ version: 9, borradores: { x: { texto: "a", ts: 1 } } })), vacia);
  assert.deepEqual(leerFoto(JSON.stringify({ version: 1, borradores: { x: 7, y: { texto: 3 } } })), vacia);
});

test("el adjunto de verdad: existe, o no, en el disco", async () => {
  const { writeFileSync, rmSync } = await import("node:fs");
  const path = await import("node:path");
  const dir = carpetaTemporal("trama-borr-");
  try {
    const ruta = path.join(dir, "uno.txt");
    writeFileSync(ruta, "hola");
    const json = JSON.stringify({ version: 1, borradores: { x: { texto: "t", archivos: [{ nombre: "uno.txt", ruta }, { nombre: "dos.txt", ruta: path.join(dir, "dos.txt") }, { nombre: "dir", ruta: dir }], ts: 1 } } });
    assert.deepEqual(leerFoto(json).borradores.x.archivos, [{ nombre: "uno.txt", ruta }], "un archivo que existe sí, uno perdido o una carpeta no");
    rmSync(ruta);
    assert.equal(leerFoto(json).borradores.x.archivos, undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("armar: claves absurdas y entradas que no son un objeto no rompen", () => {
  assert.deepEqual(armar(null, {}, 1).borradores, {});
  assert.deepEqual(armar([1, 2], {}, 1).borradores, {});
  assert.deepEqual(armar({ ["k".repeat(300)]: { texto: "a" } }, {}, 1).borradores, {});
});

// --- Imágenes pegadas (tablero 2117): cada una en su archivo por hash, el JSON sólo guarda la referencia ---

/** Una carpeta de imágenes de mentira (nombre → bytes) que cuenta las escrituras. */
function carpeta() {
  const archivos = new Map<string, Buffer>();
  const c = {
    archivos,
    escrituras: 0,
    escribir: async (n: string, b: Buffer) => void (c.escrituras++, archivos.set(n, b)),
    leer: async (n: string) => archivos.get(n) ?? null,
    listar: async () => [...archivos.keys()],
    borrar: async (n: string) => void archivos.delete(n),
  };
  return c;
}
function discoImg() {
  const img = carpeta();
  const d = { json: null as string | null, escrituras: 0, t: 1000 };
  const abrir = () =>
    almacenBorradores(
      { leer: async () => d.json, escribir: async (j) => void ((d.json = j), d.escrituras++) },
      { ahora: () => d.t, imagenes: img },
    );
  return { img, d, abrir };
}
const datosDe = (n: number, relleno = "QUJD") => relleno.repeat(n); // base64 válido, 4 caracteres por unidad
/** Sube una imagen como lo hace la ventana y arma su referencia. */
async function subir(a: ReturnType<typeof almacenBorradores>, tipo: string, datos: string): Promise<ImagenRef> {
  return { tipo, hash: await a.guardarImagen(tipo, datos), largo: datos.length };
}

test("las imágenes pegadas sobreviven a un reinicio (cada una en su archivo) y mandar el mensaje las borra", async () => {
  const { img, d, abrir } = discoImg();
  const a = abrir();
  const r1 = await subir(a, "image/png", datosDe(10));
  const r2 = await subir(a, "image/jpeg", "QUJDRA==");
  assert.match(r1.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual([...img.archivos.keys()].sort(), [`${r1.hash}.png`, `${r2.hash}.jpg`].sort());
  await a.guardar({ "lider:s1": { texto: "", imagenes: [r1, r2] } });
  assert.ok(!d.json!.includes("QUJD"), "el JSON no lleva los datos de la imagen");
  const b = (await abrir().leer()).borradores["lider:s1"]; // "relanzar": otra trama, mismo disco
  assert.deepEqual(b.imagenes?.map((i) => [i.tipo, i.datos]), [["image/png", datosDe(10)], ["image/jpeg", "QUJDRA=="]]);
  await a.guardar({ "lider:s1": { texto: "", imagenes: [r2] } }); // sacó una con ×: su archivo se va
  assert.deepEqual([...img.archivos.keys()], [`${r2.hash}.jpg`]);
  await a.guardar({}); // lo mandó: se va el otro
  assert.equal(img.archivos.size, 0);
  assert.deepEqual((await abrir().leer()).borradores, {});
});

test("escribir texto no reescribe las imágenes: sólo el JSON de referencias", async () => {
  const { img, d, abrir } = discoImg();
  const a = abrir();
  const r = await subir(a, "image/png", datosDe(200_000)); // ~800 KB de base64
  assert.equal(img.escrituras, 1);
  await a.guardar({ x: { texto: "h", imagenes: [r] } });
  const tam = d.json!.length;
  for (const t of ["ho", "hol", "hola", "hola mundo"]) await a.guardar({ x: { texto: t, imagenes: [r] } });
  assert.equal(img.escrituras, 1, "las imágenes no se escribieron de nuevo");
  assert.ok(tam < 1000 && d.json!.length < 1000, "el JSON queda chico");
  await a.guardarImagen("image/png", datosDe(200_000)); // la misma imagen otra vez: mismo archivo, sin escribir
  assert.equal(img.escrituras, 1);
  assert.equal(img.archivos.size, 1);
});

test("una referencia a un archivo que falta se descarta sin romper (y el texto queda)", async () => {
  const { img, abrir } = discoImg();
  const a = abrir();
  const r1 = await subir(a, "image/png", datosDe(5));
  const r2 = await subir(a, "image/png", datosDe(6));
  await a.guardar({ x: { texto: "t", imagenes: [r1, r2] }, y: { texto: "", imagenes: [r1] } });
  img.archivos.delete(`${r1.hash}.png`); // se borró a mano
  const f = await abrir().leer();
  assert.deepEqual(f.borradores.x.imagenes?.map((i) => i.hash), [r2.hash]);
  assert.equal(f.borradores.x.texto, "t");
  assert.equal(f.borradores.y, undefined, "una caja que sólo tenía esa imagen ya no tiene nada");
  // referencias basura: hash malo, tipo raro, no-arreglo
  await a.guardar({ z: { texto: "t", imagenes: [{ tipo: "image/png", hash: "../../etc/passwd", largo: 4 }, { tipo: "text/html", hash: r2.hash, largo: 4 }, null, 3] }, w: { texto: "t", imagenes: "x" } });
  const g = (await abrir().leer()).borradores;
  assert.equal(g.z.imagenes, undefined);
  assert.equal(g.w.imagenes, undefined);
});

test("la limpieza no se lleva una imagen recién subida; pasada la gracia, sí", async () => {
  const { img, d, abrir } = discoImg();
  const a = abrir();
  const r = await subir(a, "image/png", datosDe(5));
  await a.guardar({ x: { texto: "escribiendo" } }); // la foto todavía no la lleva (subió justo antes)
  assert.equal(img.archivos.size, 1);
  d.t += GRACIA_IMAGEN_MS + 1;
  await a.guardar({ x: { texto: "escribiendo más" } });
  assert.equal(img.archivos.size, 0, `huérfana: ${r.hash}`);
});

test("al abrir se borran los archivos sueltos que ningún borrador referencia; lo que no es de las imágenes no se toca", async () => {
  const { img, abrir } = discoImg();
  const a = abrir();
  const r = await subir(a, "image/png", datosDe(5));
  await a.guardar({ x: { texto: "t", imagenes: [r] } });
  img.archivos.set("f".repeat(64) + ".png", Buffer.from("resto"));
  img.archivos.set("notas.txt", Buffer.from("mía"));
  await abrir().leer();
  assert.deepEqual([...img.archivos.keys()].sort(), ["notas.txt", `${r.hash}.png`].sort());
});

test("una imagen compartida por dos cajas sigue mientras una la use", async () => {
  const { img, abrir } = discoImg();
  const a = abrir();
  const r = await subir(a, "image/png", datosDe(5));
  await a.guardar({ a: { texto: "", imagenes: [r] }, b: { texto: "", imagenes: [r] } });
  await a.guardar({ b: { texto: "", imagenes: [r] } });
  assert.equal(img.archivos.size, 1);
  await a.guardar({});
  assert.equal(img.archivos.size, 0);
});

test("tope de imágenes por borrador: 4 y 8 MB; lo que pasa no se guarda y no rompe nada", async () => {
  assert.equal(BORRADOR_IMAGENES_MAX, 4);
  const { img, abrir } = discoImg();
  const a = abrir();
  const rs: ImagenRef[] = [];
  for (let i = 0; i < 6; i++) rs.push(await subir(a, "image/png", datosDe(10, "QUJD".replace("D", String.fromCharCode(65 + i)))));
  await a.guardar({ x: { texto: "t", imagenes: rs } });
  assert.equal((await abrir().leer()).borradores.x.imagenes?.length, 4);
  assert.equal(img.archivos.size, 4, "las dos que pasaron el tope ya no ocupan disco");
  const grande = await subir(a, "image/png", datosDe(BASE64_MAX / 4 - 10, "QUJE")); // ~5 MB: con la siguiente pasa los 8 MB
  const grande2 = await subir(a, "image/png", datosDe(BASE64_MAX / 4 - 10, "QUJF"));
  const chica = await subir(a, "image/png", "QUJG");
  await a.guardar({ y: { texto: "t", imagenes: [grande, grande2, chica] } });
  const y = (await abrir().leer()).borradores.y;
  assert.deepEqual(y.imagenes?.map((i) => i.hash), [grande.hash, chica.hash]); // la segunda no cabe; la chica sí
  assert.equal(acotarImagenes([{ datos: "x".repeat(BORRADOR_IMAGENES_BASE64) }, { datos: "x".repeat(BORRADOR_IMAGENES_BASE64) }]).sobran, 1);
});

test("tope total de imágenes: pasado, los borradores más viejos las pierden (y sus archivos) y conservan su texto", async () => {
  const { img, d, abrir } = discoImg();
  const a = abrir();
  const entrada: Record<string, unknown> = {};
  for (let i = 0; i < 7; i++) {
    d.t++;
    const r = await subir(a, "image/png", datosDe(1024 * 1024 - 10, "QUJ" + String.fromCharCode(65 + i))); // 7 × ~4 MB > 24 MB
    entrada[`c${i}`] = { texto: `t${i}`, imagenes: [r] };
    await a.guardar({ ...entrada });
  }
  const r = (await abrir().leer()).borradores;
  assert.equal(Object.values(r).filter((b) => b.imagenes).length, 6);
  assert.equal(Object.keys(r).length, 7, "ninguno pierde su texto");
  assert.equal(img.archivos.size, 6);
  assert.equal(r.c0.imagenes, undefined, "el más viejo es el que la pierde");
});

test("guardarImagen rechaza lo que no es una imagen en base64", async () => {
  const { abrir, img } = discoImg();
  const a = abrir();
  await assert.rejects(a.guardarImagen("text/html", "QUJD"));
  await assert.rejects(a.guardarImagen("image/png", "no es base64!"));
  await assert.rejects(a.guardarImagen("image/png", ""));
  await assert.rejects(a.guardarImagen(3, null));
  assert.equal(img.archivos.size, 0);
});

test("la carpeta de verdad: escribe, lista, lee y borra sólo sus archivos", async () => {
  const dir = carpetaTemporal("borr-img-");
  try {
    const a = almacenBorradores({ leer: async () => null, escribir: async () => {} }, { imagenes: discoImagenesFs(path.join(dir, "borradores-img")) });
    const r = await subir(a, "image/png", datosDe(5));
    const nombre = `${r.hash}.png`;
    assert.deepEqual(await readdir(path.join(dir, "borradores-img")), [nombre]);
    assert.equal((await readFile(path.join(dir, "borradores-img", nombre))).toString("base64"), datosDe(5));
    await a.guardar({}); // sin referencia, pero recién subida: se protege
    assert.equal((await readdir(path.join(dir, "borradores-img"))).length, 1);
    const b = almacenBorradores({ leer: async () => null, escribir: async () => {} }, { imagenes: discoImagenesFs(path.join(dir, "borradores-img")) });
    await b.leer(); // una trama nueva: lo suelto se limpia
    assert.deepEqual(await readdir(path.join(dir, "borradores-img")), []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("una foto sin imágenes guardada por una versión anterior se lee igual", () => {
  const f = leerFoto(JSON.stringify({ version: 1, borradores: { x: { texto: "hola", ts: 5 } } }));
  assert.deepEqual(f.borradores.x, { texto: "hola", ts: 5 });
});

// --- El archivo roto, ilegible o de otra versión (archivo-fiel.ts) ---

/** Una carpeta de verdad con un borrador y su imagen ya guardados; `abrir` es abrir Trama de nuevo. */
async function carpetaConBorrador(t: { after(f: () => unknown): void }, reintento = 5) {
  const dir = carpetaTemporal("trama-borradores-fiel-");
  t.after(() => rm(dir, { recursive: true, force: true }));
  const f = path.join(dir, "borradores.json");
  const img = path.join(dir, "img");
  let reloj = Date.now();
  const abrir = () => almacenBorradores(discoFiel(f, (a, x) => writeFile(a, x)), { imagenes: discoImagenesFs(img), reintento, ahora: () => (reloj += 2 * GRACIA_IMAGEN_MS) });
  const a = abrir();
  const datos = datosDe(300);
  const hash = await a.guardarImagen("image/png", datos);
  await a.guardar({ viejo: { texto: "no me pierdas", imagenes: [{ tipo: "image/png", hash, largo: datos.length }] } });
  return { dir, f, img, abrir, hash };
}
const imagenesEn = (d: string) => readdir(d);

test("borradores cortado: no se borra la imagen, vuelve del respaldo y el roto queda aparte", async (t) => {
  const { dir, f, img, abrir, hash } = await carpetaConBorrador(t);
  const cortado = (await readFile(f, "utf8")).slice(0, 40);
  await writeFile(f, cortado);
  const b = abrir();
  assert.equal((await b.leer()).borradores.viejo?.texto, "no me pierdas");
  await b.guardar({ viejo: { texto: "sigo", imagenes: [{ tipo: "image/png", hash, largo: 400 }] } });
  assert.equal((await imagenesEn(img)).length, 1);
  const copia = (await readdir(dir)).filter((n) => n.startsWith("borradores.json.bak-"));
  assert.equal(copia.length, 1);
  assert.equal(await readFile(path.join(dir, copia[0]), "utf8"), cortado);
});

test("borradores cortado y sin respaldo: ni leer ni guardar borran las imágenes, tampoco la vez siguiente", async (t) => {
  const { f, img, abrir } = await carpetaConBorrador(t);
  await writeFile(f, "{cortado");
  await rm(`${f}.bak`, { force: true });
  const b = abrir();
  assert.deepEqual((await b.leer()).borradores, {});
  await b.guardar({ nuevo: { texto: "otro" } });
  await abrir().leer();
  assert.equal((await imagenesEn(img)).length, 1);
});

test("borradores que una vez no se pudo leer: no se pisa ni se borra nada, y al arreglarse queda lo viejo y lo nuevo", async (t) => {
  const { f, img, abrir } = await carpetaConBorrador(t);
  await rm(`${f}.bak`, { force: true });
  await rename(f, `${f}.aparte`);
  await mkdir(f);
  const b = abrir();
  assert.deepEqual((await b.leer()).borradores, {});
  await assert.rejects(b.guardar({ nuevo: { texto: "otro" } }));
  assert.equal((await imagenesEn(img)).length, 1);
  await rm(f, { recursive: true });
  await rename(`${f}.aparte`, f);
  // La ventana nunca vio el viejo: su foto no lo trae y no por eso se borra.
  await b.guardar({ nuevo: { texto: "otro más" } });
  await b.guardar({ nuevo: { texto: "otro más y más" } });
  const r = (await abrir().leer()).borradores;
  assert.equal(r.viejo.texto, "no me pierdas");
  assert.equal(r.viejo.imagenes?.length, 1);
  assert.equal(r.nuevo.texto, "otro más y más");
});

test("borradores de otra versión: no se escribe ni se borra una imagen", async (t) => {
  const { f, img, abrir } = await carpetaConBorrador(t);
  await rm(`${f}.bak`, { force: true });
  const nuevo = JSON.stringify({ version: 2, cajas: [] });
  await writeFile(f, nuevo);
  const b = abrir();
  await b.leer();
  await b.guardar({ x: { texto: "algo" } });
  assert.equal((await b.leer()).borradores.x.texto, "algo", "en esta sesión sigue a mano");
  assert.equal(await readFile(f, "utf8"), nuevo);
  assert.equal((await imagenesEn(img)).length, 1);
});

test("una imagen que no se pudo leer una vez conserva su referencia y su archivo", async (t) => {
  const { f, img, hash } = await carpetaConBorrador(t);
  const real = discoImagenesFs(img);
  let falla = true;
  const abrir = () => almacenBorradores(discoFiel(f, (a, x) => writeFile(a, x)), {
    imagenes: { ...real, leer: async (n) => { if (falla) throw Object.assign(new Error("EIO"), { code: "EIO" }); return real.leer(n); } },
  });
  const b = abrir();
  assert.equal((await b.leer()).borradores.viejo.imagenes, undefined);
  await b.guardar({ viejo: { texto: "sigo" } });
  falla = false;
  assert.equal((await abrir().leer()).borradores.viejo.imagenes?.[0].hash, hash);
});

// --- El archivo que falta o no se deja leer un instante (en Windows, el antivirus o un `rename` ajeno) ---

const falla = (code: string) => Object.assign(new Error(code), { code });

/** Un disco en memoria con un borrador y su imagen, que falla cuando se le dice. `n`: las operaciones hechas, con nombre. */
function discoQueFalla(conBak: boolean) {
  const viejo = JSON.stringify({ version: 1, borradores: { viejo: { texto: "no me pierdas", imagenes: [{ tipo: "image/png", hash: "a".repeat(64), largo: 4 }], ts: 5 } } });
  const d = { json: viejo as string | null, bak: (conBak ? viejo : null) as string | null, img: new Map([[`${"a".repeat(64)}.png`, Buffer.from("abc")]]), n: [] as string[], falla: (_op: string, _i: number): string | null => null };
  const op = <T>(nombre: string, hacer: () => T, sinEso?: T) => async (): Promise<T> => {
    d.n.push(nombre);
    const code = d.falla(nombre, d.n.length - 1);
    if (code === "ENOENT" && sinEso !== undefined) return sinEso;
    if (code) throw falla(code);
    return hacer();
  };
  const crear = (t: string) => {
    if (d.json !== null) throw falla("EEXIST");
    d.json = t;
  };
  const abrir = () =>
    almacenBorradores(
      {
        leer: op("leer", () => d.json, null),
        leerBak: op("leerBak", () => d.bak, null),
        escribir: (t) => op("escribir", () => void (d.json = t))(),
        crear: (t) => op("crear", () => crear(t))(),
        escribirBak: (t) => op("escribirBak", () => void (d.bak = t))(),
        apartar: op("apartar", () => {}),
        apartado: async () => false,
      },
      {
        // Sin reintento solo: cada prueba dice cuándo se vuelve a guardar.
        reintento: 60_000,
        imagenes: {
          leer: (n) => op<Buffer | null>("img.leer", () => d.img.get(n) ?? null, null)(),
          listar: op("img.listar", () => [...d.img.keys()]),
          escribir: (n, b) => op("img.escribir", () => void d.img.set(n, b))(),
          borrar: (n) => op("img.borrar", () => void d.img.delete(n))(),
        },
      },
    );
  return { d, abrir };
}

/** Espera `p` adelantando el reloj de mentira. */
async function adelantando<T>(t: { mock: { timers: { tick(ms: number): void } } }, p: Promise<T>, ms = 200): Promise<T> {
  let lista = false;
  const r = p.finally(() => (lista = true));
  r.catch(() => {});
  for (; !lista; await new Promise((ok) => setImmediate(ok))) t.mock.timers.tick(ms);
  return r;
}

/** Lo que hace la ventana: lee, y guarda su foto (lo que leyó y no tocó, más lo nuevo). */
async function sesion(abrir: () => ReturnType<typeof almacenBorradores>) {
  const b = abrir();
  const visto = await b.leer().then((r) => r.borradores, () => ({}) as Record<string, never>);
  const foto = Object.fromEntries(Object.entries(visto).map(([k, v]) => [k, { ...v, imagenes: v.imagenes?.map((i) => ({ tipo: i.tipo, hash: i.hash, largo: i.datos.length })) }]));
  for (const texto of ["uno", "dos", "tres"]) await b.guardar({ ...foto, nuevo: { texto } }).catch(() => {});
}

for (const conBak of [false, true])
  test(`una falla de un instante en cualquier lectura o escritura no pierde el borrador ni su imagen (${conBak ? "con" : "sin"} respaldo)`, async (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const sana = discoQueFalla(conBak);
    await adelantando(t, sesion(sana.abrir));
    const pasos = sana.d.n.length;
    assert.ok(pasos > 6);
    // `dura`: cuántas operaciones seguidas falla; con 3 se agotan las relecturas de al abrir.
    for (const code of ["EISDIR", "EPERM", "EACCES", "EBUSY", "ENOENT"])
      for (const dura of [1, 3, 6])
        for (let i = 0; i < pasos; i++) {
          const { d, abrir } = discoQueFalla(conBak);
          let quedan = dura;
          d.falla = (_op, k) => (k >= i && quedan > 0 ? (quedan--, code) : null);
          await adelantando(t, sesion(abrir));
          // El reintento solo, si el último guardado fue el que falló.
          for (let v = 0; v < 40 && !d.json?.includes("tres"); v++) await adelantando(t, new Promise((ok) => setImmediate(ok)), 60_000);
          d.falla = () => null;
          const caso = `${code} ×${dura} desde la operación ${i}: ${d.n.join(" ")}`;
          const r = (await adelantando(t, abrir().leer())).borradores;
          assert.equal(r.viejo?.texto, "no me pierdas", caso);
          assert.equal(r.viejo?.imagenes?.length, 1, caso);
          assert.equal(r.nuevo?.texto, "tres", caso);
        }
  });

test("el reintento de fondo cae con el archivo ausente un instante, y vuelve con lo viejo: quedan el viejo y el nuevo", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { d, abrir } = discoQueFalla(false);
  const viejo = d.json;
  d.falla = (op) => (op === "leer" ? "EISDIR" : null);
  const b = abrir();
  assert.deepEqual((await adelantando(t, b.leer())).borradores, {});
  await assert.rejects(adelantando(t, b.guardar({ nuevo: { texto: "otro" } })));
  // Se arregla en dos pasos, como un `rm` y un `rename`: en el medio no está, y ahí cae el reintento.
  d.falla = () => null;
  d.json = null;
  for (let v = 0; v < 40 && d.json === null; v++) await adelantando(t, new Promise((ok) => setImmediate(ok)), 60_000);
  assert.ok(String(d.json).includes("otro"), "ausente de verdad, el reintento escribe: no se traba");
  d.json = viejo;
  await adelantando(t, b.guardar({ nuevo: { texto: "otro más" } }));
  const r = (await adelantando(t, abrir().leer())).borradores;
  assert.equal(r.viejo?.texto, "no me pierdas");
  assert.equal(r.viejo?.imagenes?.length, 1);
  assert.equal(r.nuevo?.texto, "otro más");
});

test("con el archivo sano, guardar no lo vuelve a leer", async () => {
  const { d, abrir } = discoQueFalla(true);
  const b = abrir();
  await b.leer();
  await b.guardar({ nuevo: { texto: "uno" } });
  await b.guardar({ nuevo: { texto: "dos" } });
  assert.equal(d.n.filter((x) => x === "leer").length, 1);
});

test("no se pudo leer y después falta un instante: lo que se escribió en el medio no tapa lo que vuelve", async (t) => {
  const { f, img, abrir } = await carpetaConBorrador(t, 60_000);
  await rm(`${f}.bak`, { force: true });
  await rename(f, `${f}.aparte`);
  await mkdir(f);
  const b = abrir();
  await b.leer();
  await assert.rejects(b.guardar({ nuevo: { texto: "otro" } }));
  await rm(f, { recursive: true });
  // El reintento de fondo cae justo acá, con el archivo ausente.
  await b.guardar({ nuevo: { texto: "otro" } });
  await rename(`${f}.aparte`, f);
  await b.guardar({ nuevo: { texto: "otro más" } });
  const r = (await abrir().leer()).borradores;
  assert.equal(r.viejo?.texto, "no me pierdas");
  assert.equal(r.viejo?.imagenes?.length, 1);
  assert.equal(r.nuevo?.texto, "otro más");
  assert.equal((await imagenesEn(img)).length, 1);
});

test("si el archivo aparece justo mientras se lo crea, no se pisa", async () => {
  const { d, abrir } = discoQueFalla(false);
  const viejo = d.json;
  d.json = null;
  d.falla = (op) => (op === "crear" && d.json === null && (d.json = viejo), null);
  const b = abrir();
  await b.leer();
  await b.guardar({ nuevo: { texto: "otro" } });
  const r = (await abrir().leer()).borradores;
  assert.equal(r.viejo?.texto, "no me pierdas");
  assert.equal(r.nuevo?.texto, "otro");
});

test("con el archivo ausente de verdad, lo borrado por la persona no vuelve", async () => {
  const { d, abrir } = discoQueFalla(false);
  d.json = null;
  const b = abrir();
  await b.leer();
  await b.guardar({ a: { texto: "uno" }, b: { texto: "dos" } });
  await b.guardar({ b: { texto: "dos" } });
  assert.deepEqual(Object.keys((await abrir().leer()).borradores), ["b"]);
});
