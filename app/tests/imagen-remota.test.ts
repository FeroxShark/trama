// Imágenes de un chat remoto (sesión en otra máquina, ej. el chip «PC»):
// - El host valida con las mismas reglas que el dibujo local (sólo imágenes reales, tope 10 MB, sin `..` ni .txt).
// - El cliente cachea en memoria por máquina + ruta + mtime para no traer los bytes dos veces si no cambió.
// - En el renderer (Markdown `![](ruta)` y tarjetas de archivo de imagen), una sesión remota pide al host por `imagen:leer`
//   y si el host no responde o la imagen no existe muestra que no está más.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { esperarHasta } from "./esperar.ts";
import { IMAGEN_LOCAL_MAX, leerImagenConMtime } from "../electron/imagen-local.ts";
import { crearCacheImagenesRemotas } from "../electron/imagen-remota.ts";
import { CANAL_SALUDO, HUELLA, PROTOCOLO, RUTAS } from "../electron/maquinas-contrato.ts";
import { crearMaquinas } from "../electron/maquinas.ts";
import { crearRemoto } from "../electron/remoto.ts";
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

// Dos PNG válidos de 1×1 (distintos bytes para comprobar actualización al cambiar el mtime).
const PNG_1 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const PNG_2 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const tmp = carpetaTemporal("trama-img-remota-");
after(() => rmSync(tmp, { recursive: true, force: true }));

test("contrato: imagen:leer se enruta por máquina y archivo:ver queda local", () => {
  assert.equal(RUTAS["imagen:leer"], "maquina");
  assert.equal(RUTAS["archivo:ver"], "local");
});

test("leerImagenConMtime: devuelve mtime, contesta sinCambio cuando coincide y rechaza lo que no es imagen", async () => {
  const dir = path.join(tmp, "host-local");
  mkdirSync(dir, { recursive: true });
  const img = path.join(dir, "01.png");
  writeFileSync(img, Buffer.from(PNG_1, "base64"));

  const primera = await leerImagenConMtime(img);
  assert.ok(primera && "datos" in primera);
  assert.equal(primera.tipo, "image/png");
  assert.equal(primera.datos, PNG_1);
  assert.equal(typeof primera.mtime, "number");

  // Con el mismo mtime no vuelve a mandar los bytes.
  const segunda = await leerImagenConMtime(img, { siMtime: primera.mtime });
  assert.deepEqual(segunda, { sinCambio: true, mtime: primera.mtime });

  // Si el archivo cambia (nuevo contenido y nuevo mtime), manda los bytes nuevos.
  writeFileSync(img, Buffer.from(PNG_2, "base64"));
  const nuevoTs = new Date(primera.mtime + 5000);
  utimesSync(img, nuevoTs, nuevoTs);
  const tercera = await leerImagenConMtime(img, { siMtime: primera.mtime });
  assert.ok(tercera && "datos" in tercera);
  assert.equal(tercera.datos, PNG_2);
  assert.notEqual(tercera.mtime, primera.mtime);

  // Rechaza .txt, rutas con `..`, relativas, falsos .png, enlaces a .txt y archivos que pasan el tope.
  const txt = path.join(dir, "notas.txt");
  writeFileSync(txt, "secreto");
  const falsa = path.join(dir, "falsa.png");
  writeFileSync(falsa, "no es una imagen");
  const grande = path.join(dir, "grande.png");
  writeFileSync(grande, Buffer.from(PNG_1, "base64"));
  truncateSync(grande, IMAGEN_LOCAL_MAX + 1);

  assert.equal(await leerImagenConMtime(txt), null);
  assert.equal(await leerImagenConMtime(`${dir}${path.sep}..${path.sep}host-local${path.sep}01.png`), null);
  assert.equal(await leerImagenConMtime("01.png"), null);
  assert.equal(await leerImagenConMtime(falsa), null);
  assert.equal(await leerImagenConMtime(grande), null);

  if (process.platform !== "win32") {
    const enlace = path.join(dir, "enlace.png");
    symlinkSync(txt, enlace);
    assert.equal(await leerImagenConMtime(enlace), null);
  }
});

test("crearCacheImagenesRemotas: cachea por ruta+mtime, deduplica en vuelo, actualiza e invalida", async () => {
  const cache = crearCacheImagenesRemotas({ maxEntradas: 2, maxBytes: 1000 });
  const pedidos: Array<number | undefined> = [];
  let mtimeActual = 1000;
  let datosActual = PNG_1;

  const pedir = async (siMtime?: number) => {
    pedidos.push(siMtime);
    if (siMtime === mtimeActual) return { sinCambio: true, mtime: mtimeActual };
    return { tipo: "image/png", datos: datosActual, mtime: mtimeActual };
  };

  // Dos pedidos simultáneos a la misma ruta hacen una sola llamada al host.
  const [r1, r2] = await Promise.all([cache.obtener("pc", "/a/01.png", pedir), cache.obtener("pc", "/a/01.png", pedir)]);
  assert.deepEqual(r1, { tipo: "image/png", datos: PNG_1 });
  assert.deepEqual(r2, { tipo: "image/png", datos: PNG_1 });
  assert.deepEqual(pedidos, [undefined]);
  assert.deepEqual(cache.claves(), [`pc\0/a/01.png\0${1000}`]);

  // Nuevo pedido con mismo mtime: manda siMtime y devuelve lo cacheado sin reemplazar bytes.
  const r3 = await cache.obtener("pc", "/a/01.png", pedir);
  assert.deepEqual(r3, { tipo: "image/png", datos: PNG_1 });
  assert.deepEqual(pedidos, [undefined, 1000]);

  // Cambia el mtime en el host: actualiza la clave y devuelve los bytes nuevos.
  mtimeActual = 2000;
  datosActual = PNG_2;
  const r4 = await cache.obtener("pc", "/a/01.png", pedir);
  assert.deepEqual(r4, { tipo: "image/png", datos: PNG_2 });
  assert.deepEqual(cache.claves(), [`pc\0/a/01.png\0${2000}`]);

  // Si el host devuelve null (se borró), se limpia del caché.
  const r5 = await cache.obtener("pc", "/a/01.png", async () => null);
  assert.equal(r5, null);
  assert.equal(cache.tamano(), 0);

  // Si el host falla (sin red), devuelve null sin lanzar.
  const r6 = await cache.obtener("pc", "/a/01.png", async () => {
    throw new Error("ECONNREFUSED");
  });
  assert.equal(r6, null);

  // Tope LRU por cantidad de entradas.
  await cache.obtener("pc", "/a/1.png", async () => ({ tipo: "image/png", datos: PNG_1, mtime: 1 }));
  await cache.obtener("pc", "/a/2.png", async () => ({ tipo: "image/png", datos: PNG_1, mtime: 2 }));
  await cache.obtener("pc", "/a/3.png", async () => ({ tipo: "image/png", datos: PNG_1, mtime: 3 }));
  assert.equal(cache.tamano(), 2);
  assert.deepEqual(cache.claves(), [`pc\0/a/2.png\0${2}`, `pc\0/a/3.png\0${3}`]);
});

/** Levanta un host remoto de verdad (HTTP `/rpc` + SSE `/eventos` de `remoto.ts`) en `127.0.0.1`. */
async function levantarHost(opciones: { protocolo?: number } = {}) {
  const dirHost = carpetaTemporal("remoto-host-", tmp);
  const preload = path.join(dirHost, "preload.cjs");
  writeFileSync(preload, "");
  const registro: Array<{ canal: string; args: unknown[]; respuesta: unknown }> = [];
  const saludo = { version: 1, protocolo: opciones.protocolo ?? PROTOCOLO, huella: HUELLA, maquina: "pc" };
  const remoto = crearRemoto({
    dist: dirHost,
    preload,
    nombres: ["127.0.0.1"],
    propias: [],
    entra: async (ip) => ip.startsWith("127."),
    llamar: async (canal, args) => {
      let respuesta: unknown;
      if (canal === CANAL_SALUDO) respuesta = saludo;
      else if (canal === "hilos:leer") respuesta = { n: 1, datos: { version: 1, hilos: [] } };
      else if (canal === "statusline:leer") respuesta = { uso: null, lideres: { version: 1, lideres: [] } };
      else if (canal === "compactando:leer") respuesta = {};
      else if (canal === "lider:colas") respuesta = [];
      else if (canal === "tablero:leer") respuesta = { version: 1, items: [] };
      else if (canal === "imagen:leer") {
        const extra = args[1];
        const siMtime = extra && typeof extra === "object" && typeof (extra as { siMtime?: unknown }).siMtime === "number" ? (extra as { siMtime: number }).siMtime : undefined;
        respuesta = await leerImagenConMtime(args[0], { siMtime });
      } else {
        throw new Error(`canal inesperado en el host de prueba: ${canal}`);
      }
      registro.push({ canal, args, respuesta });
      return respuesta;
    },
    consulta: () => ({}),
    seFue: () => {},
    changelog: "",
    latidoMs: 5000,
  });
  const server = await remoto.escuchar("127.0.0.1", 0);
  const puerto = (server.address() as { port: number }).port;
  return {
    dirHost,
    puerto,
    registro,
    cerrar: () =>
      new Promise<void>((ok) => {
        server.closeAllConnections?.();
        server.close(() => ok());
      }),
  };
}

test("host remoto simulado: pide la imagen por el canal remoto, cachea por ruta+mtime, rechaza .txt/rutas prohibidas y tolera caída", async (t) => {
  const host = await levantarHost();
  const img = path.join(host.dirHost, "01.png");
  const txt = path.join(host.dirHost, "secreto.txt");
  const falsa = path.join(host.dirHost, "mentira.png");
  writeFileSync(img, Buffer.from(PNG_1, "base64"));
  writeFileSync(txt, "NO EXPONER");
  writeFileSync(falsa, "texto plano disfrazado");

  const maquinas = crearMaquinas({
    config: { version: 1, esta: "laptop", nombre: "Laptop", color: null, maquinas: [{ id: "pc", nombre: "PC", url: `http://127.0.0.1:${host.puerto}` }], malas: [] },
    alEvento: () => {},
    alCambio: () => {},
  })!;
  t.after(async () => {
    maquinas.cerrar();
    await host.cerrar();
  });

  await esperarHasta(() => maquinas.estados()[0]?.fase === "conectada" && maquinas.estados()[0]?.acceso === "si", { tope: 5000 });

  // 1. Pide una imagen del host remoto: llegan los bytes reales.
  const primera = await maquinas.enrutar("imagen:leer", [img, "pc"], "vista");
  assert.deepEqual(primera, { tipo: "image/png", datos: PNG_1 });
  const pedidosImg = () => host.registro.filter((r) => r.canal === "imagen:leer");
  assert.equal(pedidosImg().length, 1);
  assert.ok((pedidosImg()[0].respuesta as { datos?: string })?.datos === PNG_1);

  // El `sid` del chat va con el id de allá, sin el prefijo de la máquina (también al revalidar).
  await maquinas.enrutar("imagen:leer", [img, "pc", "pc:chat-1"], "vista");
  assert.deepEqual(pedidosImg().at(-1)!.args.slice(2), ["chat-1"]);
  assert.equal(typeof (pedidosImg().at(-1)!.args[1] as { siMtime?: unknown }).siMtime, "number");
  host.registro.splice(host.registro.indexOf(pedidosImg().at(-1)!), 1);

  // 2. Pedir la misma imagen de nuevo manda siMtime y el host contesta sinCambio (no reenvía bytes).
  const segunda = await maquinas.enrutar("imagen:leer", [img, "pc"], "vista");
  assert.deepEqual(segunda, { tipo: "image/png", datos: PNG_1 });
  assert.equal(pedidosImg().length, 2);
  assert.equal((pedidosImg()[1].respuesta as { sinCambio?: boolean })?.sinCambio, true);
  assert.equal("datos" in (pedidosImg()[1].respuesta as object), false);

  // 3. Si cambia el archivo en el host (nuevo mtime), trae los bytes nuevos.
  const mtimeViejo = (pedidosImg()[0].respuesta as { mtime: number }).mtime;
  writeFileSync(img, Buffer.from(PNG_2, "base64"));
  const futuro = new Date(mtimeViejo + 5000);
  utimesSync(img, futuro, futuro);
  const tercera = await maquinas.enrutar("imagen:leer", [img, "pc"], "vista");
  assert.deepEqual(tercera, { tipo: "image/png", datos: PNG_2 });
  assert.equal((pedidosImg()[2].respuesta as { datos?: string })?.datos, PNG_2);

  // 4. El host rechaza .txt, rutas con `..`, relativas, falsos .png y archivos inexistentes.
  assert.equal(await maquinas.enrutar("imagen:leer", [txt, "pc"], "vista"), null);
  assert.equal(await maquinas.enrutar("imagen:leer", [`${host.dirHost}${path.sep}..${path.sep}${path.basename(host.dirHost)}${path.sep}01.png`, "pc"], "vista"), null);
  assert.equal(await maquinas.enrutar("imagen:leer", ["01.png", "pc"], "vista"), null);
  assert.equal(await maquinas.enrutar("imagen:leer", [falsa, "pc"], "vista"), null);
  assert.equal(await maquinas.enrutar("imagen:leer", [path.join(host.dirHost, "no-existe.png"), "pc"], "vista"), null);
  // Sin máquina o con esta máquina: devuelve null para que el núcleo atienda en local.
  assert.equal(maquinas.enrutar("imagen:leer", [img], "vista"), null);
  assert.equal(maquinas.enrutar("imagen:leer", [img, "laptop"], "vista"), null);
  // Máquina desconocida: devuelve Promise<null> (nunca cae al disco local).
  assert.equal(await maquinas.enrutar("imagen:leer", [img, "desconocida"], "vista"), null);

  // 5. Si el host cae y deja de responder, devuelve null sin lanzar.
  await host.cerrar();
  maquinas.cerrar();
  const caida = await maquinas.enrutar("imagen:leer", [img, "pc"], "vista");
  assert.equal(caida, null);
});

test("host que también tiene maquinas.json atiende local [ruta, { siMtime }] en vez de devolver null", async (t) => {
  // En producción, nucleo.ts pasa todo canal de máquina por `enrutar` también en el host.
  // Cuando el cliente revalida una imagen cacheada llega `[ruta, { siMtime }]`: ese objeto no es una máquina.
  const dirHost = carpetaTemporal("host-con-maquinas-", tmp);
  const img = path.join(dirHost, "01.png");
  writeFileSync(img, Buffer.from(PNG_1, "base64"));

  const maquinasHost = crearMaquinas({
    config: { version: 1, esta: "pc", nombre: "PC", color: null, maquinas: [{ id: "laptop", nombre: "Laptop", url: "http://127.0.0.1:1" }], malas: [] },
    alEvento: () => {},
    alCambio: () => {},
  })!;

  const preload = path.join(dirHost, "preload.cjs");
  writeFileSync(preload, "");
  const saludo = { version: 1, protocolo: PROTOCOLO, huella: HUELLA, maquina: "pc" };
  const remotoHost = crearRemoto({
    dist: dirHost,
    preload,
    nombres: ["127.0.0.1"],
    propias: [],
    entra: async (ip) => ip.startsWith("127."),
    llamar: async (canal, args) => {
      if (canal === CANAL_SALUDO) return saludo;
      if (canal === "hilos:leer") return { n: 1, datos: { version: 1, hilos: [] } };
      if (canal === "statusline:leer") return { uso: null, lideres: { version: 1, lideres: [] } };
      if (canal === "compactando:leer") return {};
      if (canal === "lider:colas") return [];
      if (canal === "tablero:leer") return { version: 1, items: [] };
      if (canal === "imagen:leer") {
        // Mismo orden que nucleo.ts: primero `enrutar` del host; sólo si devuelve `null`, atiende local.
        const r = maquinasHost.enrutar(canal, args, "remoto");
        if (r) return r;
        const extra = args[1];
        const siMtime = extra && typeof extra === "object" && typeof (extra as { siMtime?: unknown }).siMtime === "number" ? (extra as { siMtime: number }).siMtime : undefined;
        return leerImagenConMtime(args[0], { siMtime });
      }
      throw new Error(`canal inesperado: ${canal}`);
    },
    consulta: () => ({}),
    seFue: () => {},
    changelog: "",
    latidoMs: 5000,
  });
  const server = await remotoHost.escuchar("127.0.0.1", 0);
  const puerto = (server.address() as { port: number }).port;

  const cliente = crearMaquinas({
    config: { version: 1, esta: "laptop", nombre: "Laptop", color: null, maquinas: [{ id: "pc", nombre: "PC", url: `http://127.0.0.1:${puerto}` }], malas: [] },
    alEvento: () => {},
    alCambio: () => {},
  })!;
  t.after(async () => {
    cliente.cerrar();
    maquinasHost.cerrar();
    await new Promise<void>((ok) => {
      server.closeAllConnections?.();
      server.close(() => ok());
    });
  });

  await esperarHasta(() => cliente.estados()[0]?.fase === "conectada" && cliente.estados()[0]?.acceso === "si", { tope: 5000 });

  // Directo en el enrutador del host: `{ siMtime }` no es id de máquina -> `null` (local).
  assert.equal(maquinasHost.enrutar("imagen:leer", [img, { siMtime: 123 }], "remoto"), null);

  // Tres pedidos seguidos desde el cliente (1.º sin siMtime, 2.º y 3.º con siMtime): los tres devuelven la imagen.
  assert.deepEqual(await cliente.enrutar("imagen:leer", [img, "pc"], "vista"), { tipo: "image/png", datos: PNG_1 });
  assert.deepEqual(await cliente.enrutar("imagen:leer", [img, "pc"], "vista"), { tipo: "image/png", datos: PNG_1 });
  assert.deepEqual(await cliente.enrutar("imagen:leer", [img, "pc"], "vista"), { tipo: "image/png", datos: PNG_1 });
});

test("host remoto con otro build (sólo lectura): igual permite leer imágenes", async (t) => {
  const host = await levantarHost({ protocolo: PROTOCOLO + 1 });
  const img = path.join(host.dirHost, "boceto.png");
  writeFileSync(img, Buffer.from(PNG_1, "base64"));

  const maquinas = crearMaquinas({
    config: { version: 1, esta: "laptop", nombre: "Laptop", color: null, maquinas: [{ id: "pc", nombre: "PC", url: `http://127.0.0.1:${host.puerto}` }], malas: [] },
    alEvento: () => {},
    alCambio: () => {},
  })!;
  t.after(async () => {
    maquinas.cerrar();
    await host.cerrar();
  });

  await esperarHasta(() => maquinas.estados()[0]?.fase === "conectada" && maquinas.estados()[0]?.acceso === "leer", { tope: 5000 });
  assert.deepEqual(await maquinas.enrutar("imagen:leer", [img, "pc"], "vista"), { tipo: "image/png", datos: PNG_1 });
});

test("renderer: un chat remoto pide la imagen al host (Markdown y tarjeta) y dice que no está más si falta", async (t) => {
  const host = await levantarHost();
  const imgMd = path.join(host.dirHost, "01.png");
  const imgTarjeta = path.join(host.dirHost, "02.png");
  const falta = path.join(host.dirHost, "falta.png");
  const txt = path.join(host.dirHost, "notas.txt");
  writeFileSync(imgMd, Buffer.from(PNG_1, "base64"));
  writeFileSync(imgTarjeta, Buffer.from(PNG_2, "base64"));
  writeFileSync(txt, "no se lee");

  const maquinas = crearMaquinas({
    config: { version: 1, esta: "laptop", nombre: "Laptop", color: null, maquinas: [{ id: "pc", nombre: "PC", url: `http://127.0.0.1:${host.puerto}` }], malas: [] },
    alEvento: () => {},
    alCambio: () => {},
  })!;
  t.after(async () => {
    maquinas.cerrar();
    await host.cerrar();
  });
  await esperarHasta(() => maquinas.estados()[0]?.fase === "conectada" && maquinas.estados()[0]?.acceso === "si", { tope: 5000 });

  // Conectamos el puente del renderer (`window.hilos`) al enrutador real de máquinas contra el host simulado.
  const llamadosArchivoVer: string[] = [];
  const llamadosImagenLeer: Array<[string, string | undefined]> = [];
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "Electron/35" }, configurable: true });
  Object.assign(globalThis, {
    window: globalThis,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    location: { search: "?fixtures=0", hash: "" },
    document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" },
    hilos: {
      imagen: {
        leer: async (ruta: string, maquina?: string) => {
          llamadosImagenLeer.push([ruta, maquina]);
          const r = maquinas.enrutar("imagen:leer", maquina ? [ruta, maquina] : [ruta], "vista");
          return r ? await r : null;
        },
      },
      archivoVer: async (ruta: string) => {
        llamadosArchivoVer.push(ruta);
        return null;
      },
      archivoExisten: async () => [],
    },
  });
  createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

  const { renderToStaticMarkup } = await import("react-dom/server");
  const { createElement: h } = await import("react");
  const { cambiarIdioma } = await import("../src/i18n/index.ts");
  const { MaquinaDelChat, CarpetaDelChat } = await import("../src/hilo/maquina-chat.ts");
  const { Figura, pedirImagen } = await import("../src/hilo/Imagenes.tsx");
  const { pedirArchivoVisto } = await import("../src/hilo/VerArchivo.tsx");
  const { Texto } = await import("../src/hilo/Texto.tsx");

  // 1. Markdown `![desc](ruta)`: pide al host `pc` y se dibuja el <img> con los bytes del host.
  const cargadaMd = await pedirImagen(imgMd, "pc");
  assert.deepEqual(cargadaMd, { tipo: "image/png", datos: PNG_1 });
  assert.deepEqual(llamadosImagenLeer.at(-1), [imgMd, "pc"]);

  const htmlMd = renderToStaticMarkup(
    h(
      MaquinaDelChat.Provider,
      { value: "pc" },
      h(CarpetaDelChat.Provider, { value: host.dirHost }, h(Texto, { texto: `![boceto](${imgMd})` })),
    ),
  );
  assert.ok(htmlMd.includes(`src="data:image/png;base64,${PNG_1}"`), htmlMd);
  assert.ok(htmlMd.includes('alt="boceto"'), htmlMd);

  // 2. Tarjeta de archivo de imagen: pide al host por `imagen:leer` (nunca `archivo:ver`) y se dibuja el <img>.
  const cargadaTarjeta = await pedirArchivoVisto(imgTarjeta, "pc");
  assert.deepEqual(cargadaTarjeta, { tipo: "imagen", mime: "image/png", datos: PNG_2 });
  assert.deepEqual(llamadosImagenLeer.at(-1), [imgTarjeta, "pc"]);
  assert.deepEqual(llamadosArchivoVer, []);

  const htmlTarjeta = renderToStaticMarkup(
    h(
      MaquinaDelChat.Provider,
      { value: "pc" },
      h(CarpetaDelChat.Provider, { value: host.dirHost }, h(Texto, { texto: `Guardé la captura en \`${imgTarjeta}\`.` })),
    ),
  );
  assert.ok(htmlTarjeta.includes('class="tarjeta-img"'), htmlTarjeta);
  assert.ok(htmlTarjeta.includes(`src="data:image/png;base64,${PNG_2}"`), htmlTarjeta);

  // 3. Un archivo que no es imagen (.txt) en sesión remota nunca llama ni a `archivo:ver` ni al host.
  assert.equal(await pedirArchivoVisto(txt, "pc"), null);
  assert.deepEqual(llamadosArchivoVer, []);

  // 4. Si la imagen no existe en el host (o el host no responde), muestra que no está más.
  const faltante = await pedirImagen(falta, "pc");
  assert.equal(faltante, null);
  cambiarIdioma("en");
  const htmlFaltaEn = renderToStaticMarkup(h(Figura, { img: faltante, nombre: "falta.png", ruta: falta }));
  assert.ok(htmlFaltaEn.includes("falta.png: no longer there"), htmlFaltaEn);
  cambiarIdioma("es");
  const htmlFaltaEs = renderToStaticMarkup(h(Figura, { img: faltante, nombre: "falta.png", ruta: falta }));
  assert.ok(htmlFaltaEs.includes("falta.png: no está más"), htmlFaltaEs);

  // Desde un navegador (el celular) las rutas son de la máquina del chat: manda su carpeta, no el aparato que mira.
  const { plataformaDeChat } = await import("../src/hilo/TarjetaRuta.tsx");
  Object.assign(globalThis, { location: { search: "?plataforma=win32", hash: "" } });
  assert.equal(plataformaDeChat("C:\\Users\\x\\proy", null, false), "win32");
  assert.equal(plataformaDeChat("D:/x", null, false), "win32");
  assert.equal(plataformaDeChat("/home/x", null, false), "linux");
  // Sin carpeta, o en la ventana de esta máquina, la local (acá, forzada a win32).
  assert.equal(plataformaDeChat(null, null, false), "win32");
  assert.equal(plataformaDeChat("/home/x", null, true), "win32");
});
