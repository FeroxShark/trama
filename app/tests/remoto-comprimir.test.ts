// Lo que trama manda por la red va comprimido según lo que acepte el navegador (electron/comprimir.ts, remoto.ts): los archivos
// de texto y las respuestas grandes de `/rpc`; los avisos y el socket local, no. Y a quien le cortan el acceso mientras se
// comprime su respuesta no le sale nada.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http, { type IncomingHttpHeaders, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { codificacionDe, comprimir, COMPRIMIR_A_LA_VEZ, type Compresor } from "../electron/comprimir.ts";
import { crearCanal, crearRemoto } from "../electron/remoto.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("hilos-comprimir-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const dist = path.join(tmp, "dist");
mkdirSync(path.join(dist, "assets"), { recursive: true });
const JS = "export const saludo = 'ñandú';\n".repeat(2000);
writeFileSync(path.join(dist, "index.html"), `<html><head><script type="module" src="./assets/a.js"></script></head><body>${"<p>hola</p>".repeat(1000)}</body></html>`);
writeFileSync(path.join(dist, "assets", "a-hash.js"), JS);
writeFileSync(path.join(dist, "suelto.svg"), `<svg>${"<g/>".repeat(3000)}</svg>`);
writeFileSync(path.join(dist, "assets", "letra.woff2"), Buffer.alloc(20_000));
writeFileSync(path.join(dist, "icon.png"), Buffer.alloc(20_000));
writeFileSync(path.join(tmp, "preload.cjs"), `// ${"x".repeat(9000)}\n`);

/** Como lo manda el visor: los bytes en base64 (`archivo:ver`, y las imágenes de una conversación). */
const VISOR = { tipo: "video", mime: "video/mp4", datos: randomBytes(60_000).toString("base64") };
const FOTOS = { mensajes: [{ texto: "Mirá, así quedó.", imagenes: [{ tipo: "image/png", datos: randomBytes(40_000).toString("base64") }] }] };
/** El compresor de cada prueba: el de verdad, salvo que se cambie. */
let apretar: Compresor = comprimir;
const LISTA = { hilos: Array.from({ length: 300 }, (_, i) => ({ id: `h${i}`, tarea: "Arreglá la lista del celular, che" })) };
let revocado = false;
/** Se llama cada vez que el servidor pregunta si el dispositivo sigue pudiendo. */
let alPreguntar = () => {};
const remoto = crearRemoto({
  dist,
  preload: path.join(tmp, "preload.cjs"),
  nombres: ["trama.test"],
  propias: [],
  entra: async () => true,
  revocado: () => (alPreguntar(), revocado),
  llamar: async (canal) => (canal === "chica" ? { ok: 1 } : canal === "visor" ? VISOR : canal === "fotos" ? FOTOS : LISTA),
  consulta: () => ({}),
  seFue() {},
  comprimir: (...a) => apretar(...a),
  changelog: "https://example.com/",
});
const servidor = await remoto.escuchar("127.0.0.1", 0);
after(() => (servidor.close(), servidor.closeAllConnections()));

type Res = { codigo: number; cabeceras: IncomingHttpHeaders; cuerpo: Buffer };
function pedir(ruta: string, acepta?: string, cuerpo?: string, puerto = (servidor.address() as AddressInfo).port): Promise<Res> {
  const headers: Record<string, string> = { host: "trama.test", ...(acepta === undefined ? {} : { "accept-encoding": acepta }) };
  if (cuerpo !== undefined) Object.assign(headers, { "content-type": "application/json", origin: "http://trama.test", "x-trama-cliente": "abcdef0123456789" });
  return new Promise((ok, mal) => {
    const req = http.request({ host: "127.0.0.1", port: puerto, path: ruta, method: cuerpo === undefined ? "GET" : "POST", headers }, (res) => {
      const partes: Buffer[] = [];
      res.on("data", (d) => partes.push(d));
      res.on("error", mal);
      res.on("end", () => ok({ codigo: res.statusCode ?? 0, cabeceras: res.headers, cuerpo: Buffer.concat(partes) }));
    });
    req.on("error", mal);
    req.end(cuerpo);
  });
}
const rpc = (canal: string, acepta?: string) => pedir("/rpc", acepta, JSON.stringify({ canal, args: [] }));
const abrir = { gzip: gunzipSync, br: brotliDecompressSync };

test("comprimir: qué acepta el pedido", () => {
  const de = (a?: string) => codificacionDe({ headers: a === undefined ? {} : { "accept-encoding": a } } as IncomingMessage);
  assert.equal(de("gzip, deflate, br, zstd"), "br");
  assert.equal(de("gzip, deflate"), "gzip", "por http pelado Chrome no ofrece br");
  assert.equal(de("GZIP;q=0.8, br;q=0"), "gzip");
  assert.equal(de("gzip;q=0.0, br; q=0"), null);
  assert.equal(de("identity"), null);
  assert.equal(de(""), null);
  assert.equal(de(), null);
});

for (const como of ["gzip", "br"] as const)
  test(`comprimir: con ${como} van la página, el puente, los archivos de texto y las respuestas grandes`, async () => {
    for (const [ruta, dice] of [["/", "remoto.js"], ["/remoto.js", "xxxx"], ["/suelto.svg", "<g/>"]] as const) {
      const r = await pedir(ruta, como);
      assert.equal(r.codigo, 200, ruta);
      assert.equal(r.cabeceras["content-encoding"], como, ruta);
      assert.equal(r.cabeceras.vary, "Accept-Encoding", ruta);
      assert.ok(abrir[como](r.cuerpo).toString().includes(dice), ruta);
    }
    // Dos a la vez y otra después: lo mismo, y las cabeceras de siempre.
    for (const r of [...(await Promise.all([pedir("/assets/a-hash.js", como), pedir("/assets/a-hash.js", como)])), await pedir("/assets/a-hash.js", como)]) {
      assert.equal(r.cabeceras["content-encoding"], como);
      assert.match(String(r.cabeceras["cache-control"]), /immutable/);
      assert.match(String(r.cabeceras["content-type"]), /javascript/);
      assert.ok(r.cuerpo.length < JS.length / 10);
      assert.equal(abrir[como](r.cuerpo).toString(), JS);
    }
    const l = await rpc("lista", como);
    assert.equal(l.cabeceras["content-encoding"], como);
    assert.equal(l.cabeceras.vary, "Accept-Encoding");
    assert.deepEqual(JSON.parse(abrir[como](l.cuerpo).toString()), { ok: true, valor: LISTA });
    // Lo chico, y lo que ya viene comprimido, tal cual. Lo que no está sigue sin estar.
    const chica = await rpc("chica", como);
    assert.equal(chica.cabeceras["content-encoding"], undefined);
    assert.deepEqual(JSON.parse(chica.cuerpo.toString()), { ok: true, valor: { ok: 1 } });
    for (const ruta of ["/assets/letra.woff2", "/icon.png"]) {
      const r = await pedir(ruta, como);
      assert.equal(r.cabeceras["content-encoding"], undefined, ruta);
      assert.equal(r.cuerpo.length, 20_000, ruta);
    }
    assert.equal((await pedir("/assets/no-esta.js", como)).codigo, 404);
    assert.equal((await pedir("/assets/../../preload.cjs", como)).codigo, 404);
  });

test("comprimir: sin Accept-Encoding va todo como siempre", async () => {
  const a = await pedir("/assets/a-hash.js");
  assert.equal(a.cabeceras["content-encoding"], undefined);
  assert.equal(a.cabeceras.vary, "Accept-Encoding", "un caché en el medio no mezcla las dos formas");
  assert.equal(a.cuerpo.toString(), readFileSync(path.join(dist, "assets", "a-hash.js"), "utf8"));
  const l = await rpc("lista");
  assert.equal(l.cabeceras["content-encoding"], undefined);
  assert.deepEqual(JSON.parse(l.cuerpo.toString()).valor, LISTA);
});

test("comprimir: si le cortan el acceso mientras se comprime, no le sale nada", async () => {
  // Las preguntas de un `/rpc`: al entrar, antes de despachar y justo antes de escribir (ya comprimido). Se corta en la última.
  let preguntas = 0;
  alPreguntar = () => void (++preguntas === 3 && (revocado = true));
  try {
    await assert.rejects(rpc("lista", "gzip"), /socket hang up|ECONNRESET|aborted/);
    assert.equal(preguntas, 3);
  } finally {
    alPreguntar = () => {};
    revocado = false;
  }
  assert.equal((await rpc("lista", "gzip")).codigo, 200, "con el acceso de vuelta, anda");
});

test("comprimir: los avisos salen en el momento y sin comprimir", async () => {
  const req = http.request({ host: "127.0.0.1", port: (servidor.address() as AddressInfo).port, path: "/eventos?c=abcdef0123456789", headers: { host: "trama.test", "accept-encoding": "gzip, br" } });
  req.on("error", () => {});
  req.end();
  try {
    const res = await new Promise<IncomingMessage>((ok) => req.on("response", ok));
    assert.equal(res.headers["content-encoding"], undefined);
    assert.match(String(res.headers["content-type"]), /event-stream/);
    let texto = "";
    res.setEncoding("utf8");
    const dice = (que: string) => new Promise<void>((ok) => {
      const mirar = () => texto.includes(que) && ok();
      res.on("data", (d) => ((texto += d), mirar()));
    });
    await dice("event: hola");
    const llega = dice('"unico":1');
    remoto.difundir("cosa:cambio", { unico: 1 });
    await llega;
  } finally {
    req.destroy();
  }
});

test("comprimir: el socket local (sin Origin) no comprime aunque se lo pidan", async () => {
  const canal = crearCanal({ llamar: async () => LISTA, seFue() {}, conOrigen: false });
  const local = http.createServer((q, s) => void canal.rpc(q, s));
  await new Promise<void>((ok) => local.listen(0, "127.0.0.1", ok));
  try {
    const r = await pedir("/rpc", "gzip, br", JSON.stringify({ canal: "lista", args: [] }), (local.address() as AddressInfo).port);
    assert.equal(r.cabeceras["content-encoding"], undefined);
    assert.deepEqual(JSON.parse(r.cuerpo.toString()).valor, LISTA);
  } finally {
    local.close();
    local.closeAllConnections();
  }
});

// La foto no se vuelve a comprimir: lo que se achica es el envoltorio. El base64 la infla un tercio y sólo el código de Huffman
// (gzip, sin buscar repetidos ni br) se lo saca en unos 5 ms por MB.
test("comprimir: lo que es base64 (fotos, PDF, audio, video) va con gzip liviano, sin el tercio de más", async () => {
  for (const [canal, valor] of [["visor", VISOR], ["fotos", FOTOS]] as const) {
    const r = await rpc(canal, "gzip, br");
    assert.equal(r.cabeceras["content-encoding"], "gzip", canal);
    const plano = gunzipSync(r.cuerpo);
    assert.ok(r.cuerpo.length < plano.length * 0.8, `${canal}: ${r.cuerpo.length} de ${plano.length}`);
    assert.deepEqual(JSON.parse(plano.toString()).valor, valor, canal);
    // Sin gzip (sólo br) no vale la pena: va tal cual.
    const soloBr = await rpc(canal, "br");
    assert.equal(soloBr.cabeceras["content-encoding"], undefined, canal);
    assert.deepEqual(JSON.parse(soloBr.cuerpo.toString()).valor, valor, canal);
  }
});

test("comprimir: hay un tope de compresiones a la vez, y las demás esperan su turno", async () => {
  let ahora = 0;
  let mayor = 0;
  let soltar = () => {};
  const puerta = new Promise<void>((ok) => (soltar = ok));
  apretar = async (...a) => {
    mayor = Math.max(mayor, ++ahora);
    await puerta;
    return comprimir(...a).finally(() => ahora--);
  };
  try {
    let entregadas = 0;
    const pedidos = Array.from({ length: 6 }, () => rpc("lista", "gzip").then((r) => (entregadas++, r)));
    await esperarHasta(() => ahora >= COMPRIMIR_A_LA_VEZ);
    // Con las que comprimen paradas, lo que no se comprime sale igual (y para entonces ya entraron los seis pedidos).
    for (let i = 0; i < 6; i++) assert.equal((await rpc("chica", "gzip")).codigo, 200);
    assert.equal(entregadas, 0);
    soltar();
    for (const r of await Promise.all(pedidos)) assert.deepEqual(JSON.parse(gunzipSync(r.cuerpo).toString()).valor, LISTA);
    assert.equal(mayor, COMPRIMIR_A_LA_VEZ);
  } finally {
    soltar();
    apretar = comprimir;
  }
});

test("comprimir: si el compresor falla, va sin comprimir (y la próxima vez se prueba de nuevo)", async () => {
  writeFileSync(path.join(dist, "assets", "b-hash.js"), JS);
  apretar = () => Promise.reject(new Error("sin memoria"));
  try {
    const a = await pedir("/assets/b-hash.js", "gzip");
    assert.equal(a.codigo, 200);
    assert.equal(a.cabeceras["content-encoding"], undefined);
    assert.equal(a.cuerpo.toString(), JS);
    assert.equal((await pedir("/assets/no-esta.js", "gzip")).codigo, 404);
    const l = await rpc("lista", "gzip");
    assert.equal(l.cabeceras["content-encoding"], undefined);
    assert.deepEqual(JSON.parse(l.cuerpo.toString()).valor, LISTA);
  } finally {
    apretar = comprimir;
  }
  assert.equal((await pedir("/assets/b-hash.js", "gzip")).cabeceras["content-encoding"], "gzip");
});
