// La copia en disco de lo ya visto de otra máquina (imagen-disco.ts, imagen-remota.ts) y el hueco con la forma de la
// imagen: sobrevive a un reinicio, se valida con la fecha, tiene tope, nunca guarda lo privado y un motor viejo se ve como antes.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { crearDiscoImagenes } from "../electron/imagen-disco.ts";
import { crearCacheImagenesRemotas } from "../electron/imagen-remota.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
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

const tmp = carpetaTemporal("trama-img-disco-");
const DATOS = Buffer.from("una imagen de mentira").toString("base64");
const nueva = (extra: object = {}) => ({ tipo: "image/png", datos: DATOS, mtime: 7, ancho: 10, alto: 5, ...extra });
const archivos = (dir: string) => (existsSync(dir) ? readdirSync(dir) : []);

/** Un host que contesta `respuesta` y, si le mandan la fecha que tiene, `sinCambio`. */
function hostDe(respuesta: { mtime: number }) {
  const pedidos: (number | undefined)[] = [];
  return {
    pedidos,
    pedir: async (siMtime?: number) => (pedidos.push(siMtime), siMtime === respuesta.mtime ? { sinCambio: true, mtime: respuesta.mtime } : respuesta),
  };
}

test("lo visto queda en disco, y tras reiniciar sólo se confirma la fecha", async () => {
  const dir = path.join(tmp, "a");
  const disco = crearDiscoImagenes(dir);
  const host = hostDe(nueva({ miniatura: true }));
  await crearCacheImagenesRemotas({ disco }).obtener("pc", "/p/x.png", host.pedir, "", 448);
  await disco.listo();
  assert.equal(archivos(dir).length, 1);
  const otra = crearCacheImagenesRemotas({ disco: crearDiscoImagenes(dir) });
  assert.deepEqual(await otra.obtener("pc", "/p/x.png", host.pedir, "", 448), { tipo: "image/png", datos: DATOS });
  assert.deepEqual(host.pedidos, [undefined, 7]);
  // La original es otra entrada: el visor no recibe la miniatura.
  await otra.obtener("pc", "/p/x.png", host.pedir);
  assert.equal(host.pedidos[2], undefined);
});

test("si la fecha cambió se trae de nuevo; si el host ya no la deja ver, se borra", async () => {
  const dir = path.join(tmp, "b");
  const disco = crearDiscoImagenes(dir);
  const cache = crearCacheImagenesRemotas({ disco });
  await cache.obtener("pc", "/p/x.png", hostDe(nueva()).pedir);
  const cambiada = nueva({ mtime: 9, datos: Buffer.from("otra").toString("base64") });
  assert.deepEqual(await cache.obtener("pc", "/p/x.png", hostDe(cambiada).pedir), { tipo: "image/png", datos: cambiada.datos });
  await disco.listo();
  assert.equal((await disco.leer("pc\0/p/x.png"))?.mtime, 9);
  assert.deepEqual(await cache.obtener("pc", "/p/x.png", async () => ({ enPc: true })), { enPc: true });
  await disco.listo();
  assert.deepEqual(archivos(dir), []);
});

test("nunca va al disco: lo que sólo se ve por el chat, lo de Privado y lo de un motor viejo", async () => {
  const dir = path.join(tmp, "c");
  const disco = crearDiscoImagenes(dir);
  const cache = crearCacheImagenesRemotas({ disco });
  const casos: [string, object][] = [
    ["/fuera/x.png", nueva({ soloChat: true })],
    ["/boveda/x.png", nueva()],
    ["/datos-de-mentira/trama/boveda/p/x.png", nueva()],
    ["C:\\mentira\\trama\\boveda\\x.png", nueva()],
    ["/p/vieja.png", { tipo: "image/png", datos: DATOS, mtime: 7 }],
  ];
  for (const [ruta, r] of casos) assert.deepEqual(await cache.obtener("pc", ruta, async () => r, "", 448), { tipo: "image/png", datos: DATOS }, ruta);
  await disco.listo();
  assert.deepEqual(archivos(dir), []);
});

test("un motor viejo (sin medidas ni miniatura): la original sirve para el hilo y para el visor", async () => {
  const cache = crearCacheImagenesRemotas();
  const host = hostDe({ tipo: "image/png", datos: DATOS, mtime: 7 } as { mtime: number });
  await cache.obtener("pc", "/p/x.png", host.pedir, "", 448);
  await cache.obtener("pc", "/p/x.png", host.pedir);
  assert.deepEqual(host.pedidos, [undefined, 7]);
});

test("el disco tiene tope: se va la menos usada", async () => {
  const dir = path.join(tmp, "d");
  const disco = crearDiscoImagenes(dir, { maxBytes: 250 });
  for (const clave of ["uno", "dos", "tres"]) await disco.guardar(clave, { mtime: 1, tipo: "image/png", datos: Buffer.alloc(80).toString("base64") });
  assert.equal(archivos(dir).length, 2);
  assert.equal(await disco.leer("uno"), null);
  assert.ok(await disco.leer("tres"));
});

test("con las medidas, cargando es un hueco con la forma y sin cartel; sin ellas, como antes", async () => {
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Electron/35" }, configurable: true });
  Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {} } });
  createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement: h } = await import("react");
  const { Figura } = await import("../src/hilo/Imagenes.tsx");
  const hueco = renderToStaticMarkup(h(Figura, { img: undefined, nombre: "x.png", medida: [1280, 720] }));
  assert.match(hueco, /data-estado="hueco"[^>]*--img-w:1280;--img-h:720/);
  assert.equal(hueco.replace(/<[^>]*>/g, ""), "");
  assert.match(hueco, /aria-label=/);
  const vieja = renderToStaticMarkup(h(Figura, { img: undefined, nombre: "x.png" }));
  assert.match(vieja, /data-estado="cargando"/);
  assert.notEqual(vieja.replace(/<[^>]*>/g, ""), "");
  const lista = renderToStaticMarkup(h(Figura, { img: { tipo: "image/png", datos: DATOS }, nombre: "x.png", medida: [1280, 720] }));
  assert.match(lista, /data-medida=""[^>]*--img-w:1280/);
  assert.match(renderToStaticMarkup(h(Figura, { img: null, nombre: "x.png", medida: [1280, 720] })), /data-estado="falta"[\s\S]*x\.png/);
});
