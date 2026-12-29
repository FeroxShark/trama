// Lo que encontró la revisión de seguridad de las imágenes y archivos que se ven desde el celular. Todo inventado, con un HOME temporal.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { archivoVistoDe, mimeDeBlob, svgEnImg } from "../electron/archivo-ruta.ts";
import { leerArchivoVisto } from "../electron/archivo-ver.ts";
import { abrirReal, enLugarSecreto, esSecreto } from "../electron/archivos-secretos.ts";
import { DISCO, IMAGEN_LOCAL_MAX, leerImagenConMtime, type Disco } from "../electron/imagen-local.ts";
import { tipoPorBytes } from "../electron/imagen-ruta.ts";
import { seVeDeLejos, zonaRemota } from "../electron/zona-remota.ts";
import { soloPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const POSIX = { skip: soloPosix("arma las carpetas como en Linux") };

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><text>ñandú</text></svg>';

const tmp = realpathSync.native(carpetaTemporal("trama-celu-seg-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const home = path.join(tmp, "casa");
const temporal = path.join(tmp, "temporal");

function poner(base: string, rel: string, contenido: string | Buffer = "hola\n"): string {
  const r = path.join(base, rel);
  mkdirSync(path.dirname(r), { recursive: true });
  writeFileSync(r, contenido);
  return r;
}
mkdirSync(home, { recursive: true });
mkdirSync(temporal, { recursive: true });
const zona = (env: Record<string, string> = {}) => zonaRemota({ env, home, registry: path.join(tmp, "no-hay.json"), tmps: [temporal] });

// ---- SVG ----

test("un SVG desde lejos viaja como texto y la vista lo arma sólo para un <img>", POSIX, async () => {
  const r = poner(home, "Documentos/dibujo.svg", SVG);
  const lejos = await leerArchivoVisto(r, process.platform, home, await zona());
  assert.deepEqual(lejos, { tipo: "texto", texto: SVG, recortado: false, svg: true });
  const img = svgEnImg(archivoVistoDe(lejos));
  assert.ok(img?.tipo === "imagen" && img.mime === "image/svg+xml");
  assert.equal(Buffer.from(img.datos, "base64").toString("utf8"), SVG);
  // En la PC, como siempre.
  assert.equal(((await leerArchivoVisto(r, process.platform, home)) as { mime?: string }).mime, "image/svg+xml");
});

test("el visor nunca arma un blob que el navegador ejecute", () => {
  for (const m of ["image/svg+xml", "text/html", "application/xhtml+xml", "text/xml", "application/xml", "text/markdown", "text/plain"])
    assert.equal(mimeDeBlob(m), "text/plain;charset=utf-8", m);
  for (const m of ["application/pdf", "image/png", "image/x-icon", "audio/mpeg", "video/webm"]) assert.equal(mimeDeBlob(m), m);
  const visor = readFileSync(new URL("../src/hilo/VisorArchivo.tsx", import.meta.url), "utf8");
  assert.match(visor, /new Blob\(\[parte\], \{ type: mimeDeBlob\(/);
});

// ---- La caché ----

test("de la caché sólo se ven las carpetas de Trama y de pa; lo demás, si el chat lo nombró", POSIX, async () => {
  const z = await zona();
  for (const c of ["trama/a.png", "trama-briefs/B1.md", "pa/x.txt", "pa-briefs/b.md", "capturas/a.png"]) assert.equal(await seVeDeLejos(poner(home, `.cache/${c}`, PNG), z), true, c);
  const ajenas = ["mozilla/firefox/p/cache2/a.png", "google-chrome/Default/Cache/a.png", "tramaoya/a.png", "parecido/a.png", "suelto.png"].map((c) => poner(home, `.cache/${c}`, PNG));
  for (const r of ajenas) assert.equal(await seVeDeLejos(r, z), false, r);
  const sin = await leerImagenConMtime(ajenas[0]!, { zona: z });
  assert.deepEqual(sin, { enPc: true });
  const con = await leerImagenConMtime(ajenas[0]!, { zona: z, puesta: async () => true });
  assert.ok(con && "datos" in con && con.soloChat);
});

test("un XDG_CACHE_HOME que no está oculto tampoco se abre entero", POSIX, async () => {
  const z = await zona({ XDG_CACHE_HOME: path.join(home, "Cache") });
  assert.equal(await seVeDeLejos(poner(home, "Cache/google-chrome/a.png", PNG), z), false);
  assert.equal(await seVeDeLejos(poner(home, "Cache/trama/a.png", PNG), z), true);
});

test("Windows: lo mismo con la carpeta .cache de la persona", async () => {
  const z = await zonaRemota({ plat: "win32", env: {}, home: "C:\\Users\\Ana", registry: path.join(tmp, "no-hay.json"), tmps: [], real: async (r) => r });
  assert.equal(await seVeDeLejos("C:\\Users\\Ana\\.cache\\mozilla\\a.png", z), false);
  assert.equal(await seVeDeLejos("C:\\Users\\Ana\\.cache\\Trama-briefs\\a.png", z), true);
});

// ---- Cabeceras de GIF y BMP ----

/** Un BMP de 1×1 y 24 bits, con la cabecera de 40. */
function bmp(): Buffer {
  const b = Buffer.alloc(58);
  b.write("BM");
  b.writeUInt32LE(58, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(1, 18);
  b.writeInt32LE(1, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  return b;
}

test("GIF y BMP se reconocen por la cabecera entera, no por dos o cuatro letras", () => {
  assert.equal(tipoPorBytes(bmp()), "image/bmp");
  assert.equal(tipoPorBytes(bmp().subarray(0, 32)), "image/bmp");
  for (const g of ["GIF87a", "GIF89a"]) assert.equal(tipoPorBytes(Buffer.from(`${g}\x01\x00\x01\x00`)), "image/gif");
  for (const t of ["BMW: la clave del auto es 1234, no la compartas", "BM", "GIF8 no es una imagen", "GIF88a tampoco"]) assert.equal(tipoPorBytes(Buffer.from(t)), null, t);
});

test("un texto llamado x.png que empieza con BM no sale", async () => {
  const r = poner(temporal, "x.png", "BMW: la clave del auto es 1234, no la compartas con nadie\n");
  assert.equal(await leerImagenConMtime(r), null);
});

// ---- El tope ----

test("de una imagen nunca se lee más que el tope y un byte, diga lo que diga stat", async () => {
  const grande = poner(temporal, "grande.png", Buffer.concat([PNG, Buffer.alloc(IMAGEN_LOCAL_MAX + 4096)]));
  assert.equal((await DISCO.leer(grande)).length, IMAGEN_LOCAL_MAX + 1);
  assert.deepEqual(await DISCO.leer(poner(temporal, "chica.png", PNG)), PNG);
  // Creció entre el `stat` y la lectura.
  const miente: Disco = { ...DISCO, datos: async () => ({ archivo: true, tamano: 10, mtimeMs: 1 }) };
  assert.deepEqual(await leerImagenConMtime(grande, { disco: miente, conMotivo: true }), { motivo: "grande" });
});

// ---- Windows: nombres ----

const win = { plat: "win32" as const };

test("Windows: puntos, espacios y flujos al final no esconden un archivo de claves", () => {
  for (const r of ["C:\\Users\\Ana\\.ssh.\\config", "C:\\Users\\Ana\\.ssh \\config", "C:\\Users\\Ana\\p\\claves.env. ", "C:\\Users\\Ana\\.netrc::$DATA", "C:\\Users\\Ana\\.config.\\trama\\token."])
    assert.equal(esSecreto(r, [], win), true, r);
  assert.equal(enLugarSecreto("C:\\Users\\Ana\\.aws. .", [], win), true);
  assert.equal(esSecreto("C:\\Users\\Ana\\fotos.\\a.png", [], win), false);
  // En Linux un punto final es otro nombre.
  assert.equal(esSecreto("/home/ana/.ssh./config", [], { plat: "linux" }), false);
});

test("Windows: un nombre corto se resuelve con la ruta real y, si no se puede, se niega", () => {
  const largos = (r: string) => r.replace("_SSH~1", ".ssh").replace("FOTOS_~1", "fotos de viaje");
  const no = (r: string): string => {
    if (r.includes("~")) throw new Error("ENOENT");
    return r;
  };
  assert.equal(esSecreto("C:\\Users\\Ana\\_SSH~1\\config", [], { ...win, real: largos }), true);
  assert.equal(esSecreto("C:\\Users\\Ana\\FOTOS_~1\\a.png", [], { ...win, real: largos }), false);
  assert.equal(esSecreto("C:\\Users\\Ana\\RARO~1\\a.png", [], { ...win, real: no }), true);
  assert.equal(enLugarSecreto("C:\\Users\\Ana\\RARO~1", [], { ...win, real: no }), true);
  // Lo que falta es un nombre largo cualquiera: se resuelve lo de arriba y se pega.
  const falta = (r: string): string => {
    if (r.endsWith("nuevo.png")) throw new Error("ENOENT");
    return largos(r);
  };
  assert.equal(esSecreto("C:\\Users\\Ana\\FOTOS_~1\\nuevo.png", [], { ...win, real: falta }), false);
});

test("Windows: se vuelve a comprobar el archivo ya abierto", async () => {
  const bueno = poner(temporal, "bueno.txt");
  const otro = poner(temporal, "otro.txt", "otro\n");
  const plat = "win32" as const;
  const igual = async (r: string) => r;
  await (await abrirReal(bueno, { plat, real: igual })).close();
  // La ruta pasó a llevar a otro lado.
  await assert.rejects(abrirReal(bueno, { plat, real: async () => otro }), /cambió/);
  // Cuando se abrió llevaba a otro archivo y después lo volvieron a dejar como estaba.
  let n = 0;
  await assert.rejects(abrirReal(bueno, { plat, real: igual, abrir: (r) => open(n++ === 0 ? otro : r, "r") }), /cambió/);
});
