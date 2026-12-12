import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { depsModeloDeVerdad, modeloPrivado, puertoLoopback, type DepsModelo } from "../electron/privado-modelo.ts";

// Electron no existe fuera de la app: `electron` se reemplaza por un módulo que anota los canales y lista las ventanas
// que el test diga. Así privado-canales.ts se carga de verdad sin abrir nada.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "electron") return { url: "trama-prueba:electron", format: "module", shortCircuit: true };
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url === "trama-prueba:electron") {
      return {
        format: "module",
        shortCircuit: true,
        source: [
          "export const app = { on() {} };",
          "export const ipcMain = { handle(canal, fn) { globalThis.tramaPruebaHandlers.set(canal, fn); } };",
          "export const BrowserWindow = { getAllWindows: () => globalThis.tramaPruebaVentanas ?? [] };",
        ].join("\n"),
      };
    }
    return next(url, ctx);
  },
});
const canales = await import("../electron/privado-canales.ts");
const falta = { ok: false, error: "falta" };

/** Dobles del modelo: los locales declarados, la carga y la sonda; `usados` anota cada llamada. */
function dobles(opciones: { declarados?: string[]; url?: string; cargar?: () => Promise<void>; estado?: number | null } = {}) {
  const usados: string[] = [];
  const d: DepsModelo = {
    declarados: () => (opciones.declarados ?? ["local-a", "local-b"]).map((id) => ({ id })),
    async asegurar(id) {
      usados.push(`asegurar:${id}`);
      await opciones.cargar?.();
      return { url: opciones.url ?? "http://127.0.0.1:8080", ctx: 8192 };
    },
    async sondear(url) {
      usados.push(`sondear:${url}`);
      return opciones.estado === undefined ? 404 : opciones.estado;
    },
  };
  return { d, usados };
}

test("sin locales declarados, o con uno que no está declarado, no hay modelo y no se carga nada", async () => {
  const sinNada = dobles({ declarados: [] });
  await assert.rejects(modeloPrivado(null, sinNada.d), { codigo: "modelo" });
  assert.deepEqual(sinNada.usados, []);
  const otro = dobles();
  await assert.rejects(modeloPrivado("no-declarado", otro.d), { codigo: "modelo" });
  assert.deepEqual(otro.usados, []);
});

test("sin local elegido usa el primero declarado; con uno elegido, ese; el esfuerzo es medium", async () => {
  const primero = dobles();
  assert.deepEqual(await modeloPrivado(null, primero.d), {
    url: "http://127.0.0.1:8080", ctx: 8192, modelo: "local-a", effort: "medium",
  });
  const elegido = dobles();
  assert.equal((await modeloPrivado("local-b", elegido.d)).modelo, "local-b");
  assert.deepEqual(elegido.usados, ["asegurar:local-b", "sondear:http://127.0.0.1:8080/slots"]);
});

test("si /slots contesta 200 (expone los prompts) el error es slots", async () => {
  await assert.rejects(modeloPrivado(null, dobles({ estado: 200 }).d), { codigo: "slots" });
});

test("/slots con otro código o sin respuesta no frena el modelo", async () => {
  for (const estado of [404, 401, 500, 503, null]) {
    const r = await modeloPrivado(null, dobles({ estado }).d);
    assert.equal(r.modelo, "local-a", String(estado));
  }
});

test("si la carga falla el error es modelo, sin el texto del fallo", async () => {
  await assert.rejects(modeloPrivado(null, dobles({ cargar: async () => { throw new Error("detalle interno"); } }).d), { codigo: "modelo" });
});

test("una url que no es http://127.0.0.1:<puerto> ni http://localhost:<puerto> es modelo, y no se sondea", async () => {
  for (const url of [
    "http://10.0.0.5:8080", "https://127.0.0.1:8080", "http://127.0.0.1", "http://127.0.0.1:8080/v1",
    "http://usuario@127.0.0.1:8080", "http://example.com:8080", "no es una url",
  ]) {
    const { d, usados } = dobles({ url });
    await assert.rejects(modeloPrivado(null, d), { codigo: "modelo" }, url);
    assert.deepEqual(usados, ["asegurar:local-a"], url);
  }
});

test("puertoLoopback: sólo el loopback con puerto", () => {
  assert.equal(puertoLoopback("http://127.0.0.1:8080"), 8080);
  assert.equal(puertoLoopback("http://localhost:9000/"), 9000);
  assert.equal(puertoLoopback("http://127.0.0.1:65536"), null);
  assert.equal(puertoLoopback("http://127.0.0.1:0"), null);
  assert.equal(puertoLoopback("http://0.0.0.0:8080"), null);
});

test("la sonda pide /slots con tope, mira sólo el código y no lee el cuerpo", async (t) => {
  let leido = 0;
  const pedidos: { url: string; signal?: AbortSignal }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, opciones: { signal?: AbortSignal }) => {
    pedidos.push({ url, signal: opciones.signal });
    // Sin highWaterMark no se lee nada hasta que alguien pida datos: `pull` cuenta cada lectura del cuerpo.
    return new Response(new ReadableStream({ pull() { leido++; } }, { highWaterMark: 0 }), { status: 200 });
  });
  assert.equal(await depsModeloDeVerdad().sondear("http://127.0.0.1:8080/slots"), 200);
  assert.equal(leido, 0);
  assert.ok(pedidos[0]!.signal instanceof AbortSignal);
  assert.equal(pedidos[0]!.url, "http://127.0.0.1:8080/slots");
});

test("la sonda con error de red devuelve null (sigue, no tira)", async (t) => {
  t.mock.method(globalThis, "fetch", async () => { throw new TypeError("red caída"); });
  assert.equal(await depsModeloDeVerdad().sondear("http://127.0.0.1:8080/slots"), null);
});

test("sitioDe: con XDG puestos y sin ellos; el runtime tal cual", () => {
  const x = { puerto: 8080, guion: "/g/guardian.js", nodo: "/n/node" };
  assert.deepEqual(canales.sitioDe({ XDG_DATA_HOME: "/datos", XDG_RUNTIME_DIR: "/run/usuario" }, "/casa/prueba", x), {
    base: "/datos/trama/boveda", runtime: "/run/usuario", nodo: "/n/node", guion: "/g/guardian.js",
    entornoNodo: { ELECTRON_RUN_AS_NODE: "1" }, host: "127.0.0.1", puerto: 8080,
  });
  assert.deepEqual(canales.sitioDe({}, "/casa/prueba", { ...x, puerto: 9000 }), {
    base: "/casa/prueba/.local/share/trama/boveda", runtime: "", nodo: "/n/node", guion: "/g/guardian.js",
    entornoNodo: { ELECTRON_RUN_AS_NODE: "1" }, host: "127.0.0.1", puerto: 9000,
  });
});

test("sistemaDe: enlaces con su destino, carpetas, y lo que falta o no se lee se omite", () => {
  const tipos: Record<string, "enlace" | "carpeta" | "archivo"> = { "/lib": "enlace", "/lib64": "enlace", "/bin": "carpeta", "/sbin": "archivo" };
  const lstat = (ruta: string) => {
    const tipo = tipos[ruta];
    if (!tipo) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
    return { isSymbolicLink: () => tipo === "enlace", isDirectory: () => tipo === "carpeta" };
  };
  const destinos: Record<string, string> = { "/lib": "usr/lib", "/lib64": "usr/lib" };
  assert.deepEqual(canales.sistemaDe(lstat, (ruta) => destinos[ruta]!), [
    { ruta: "/lib", enlace: "usr/lib" }, { ruta: "/lib64", enlace: "usr/lib" }, { ruta: "/bin", enlace: null },
  ]);
  assert.deepEqual(canales.sistemaDe(lstat, () => { throw new Error("sin lectura"); }), [{ ruta: "/bin", enlace: null }]);
  assert.deepEqual(canales.sistemaDe(() => { throw new Error("sin nada"); }, () => ""), []);
});

test("esPedidoDeVentana: sólo el marco principal de una ventana de Trama", () => {
  const principal = { id: "principal" };
  const web = { mainFrame: principal };
  const hijo = { id: "hijo" };
  const ventanas = [web];
  assert.equal(canales.esPedidoDeVentana({ sender: web, senderFrame: principal }, ventanas), true);
  assert.equal(canales.esPedidoDeVentana({ sender: web, senderFrame: hijo }, ventanas), false, "un iframe");
  assert.equal(canales.esPedidoDeVentana({ sender: { mainFrame: hijo }, senderFrame: hijo }, ventanas), false, "otra página");
  assert.equal(canales.esPedidoDeVentana({ sender: web, senderFrame: null }, ventanas), false);
  assert.equal(canales.esPedidoDeVentana({ sender: web, senderFrame: undefined }, ventanas), false);
  assert.equal(canales.esPedidoDeVentana({ sender: { mainFrame: null }, senderFrame: null }, [{ mainFrame: null }]), false);
});

test("puertoDe: el del modelo elegido o el primero; HILOS_LLAMA_URL y 8080 si no hay", () => {
  const declarados = [{ id: "a", url: "http://127.0.0.1:9001" }, { id: "b" }];
  assert.equal(canales.puertoDe({}, "a", declarados), 9001);
  assert.equal(canales.puertoDe({}, null, declarados), 9001);
  assert.equal(canales.puertoDe({}, "b", declarados), 8080);
  assert.equal(canales.puertoDe({ HILOS_LLAMA_URL: "http://localhost:9100" }, "b", declarados), 9100);
  assert.equal(canales.puertoDe({}, null, []), 8080);
  assert.equal(canales.puertoDe({}, "a", [{ id: "a", url: "http://10.0.0.5:9001" }]), 8080);
});

test("localDeAjustes: sólo un texto sin blancos; roto o ausente, null", () => {
  assert.equal(canales.localDeAjustes('{"local":"equipo"}'), "equipo");
  assert.equal(canales.localDeAjustes('{"local":"  "}'), null);
  assert.equal(canales.localDeAjustes('{"local":[]}'), null);
  assert.equal(canales.localDeAjustes("{"), null);
  assert.equal(canales.localDeAjustes(null), null);
});

test("fuera de Linux: no disponible, ajustes por defecto y el resto falta", () => {
  assert.deepEqual(canales.respuestaSinLinux("privado:estado"), {
    disponible: false, falta: ["linux"], existe: false, abierta: false, pantalla: null, bloqueoMin: 15,
  });
  assert.deepEqual(canales.respuestaSinLinux("privado:ajustes"), { bloqueoMin: 15, pantallaNegra: true, local: null });
  assert.deepEqual(canales.respuestaSinLinux("privado:abrir"), falta);
});

test("armado en Linux: cada privado:* anotado, y sólo atiende a una ventana de Trama", { skip: process.platform !== "linux" }, async (t) => {
  const anotados = new Map<string, (...args: unknown[]) => Promise<unknown>>();
  (globalThis as Record<string, unknown>).tramaPruebaHandlers = anotados;
  const principal = { id: "principal" };
  const web = { mainFrame: principal, isDestroyed: () => false };
  (globalThis as Record<string, unknown>).tramaPruebaVentanas = [{ webContents: web, isDestroyed: () => false }];
  t.after(() => {
    delete (globalThis as Record<string, unknown>).tramaPruebaVentanas;
  });
  canales.armarCanalesPrivado();
  for (const canal of ["privado:estado", "privado:abrir", "privado:bloquear", "privado:ajustar", "privado:listar"]) {
    assert.ok(anotados.has(canal), canal);
  }
  // `privado:evento` es un aviso hacia la ventana (`on`), no un pedido: no se anota.
  assert.ok(!anotados.has("privado:evento"));
  // Una ventana de Trama con su marco principal: el manejador de verdad (sin bóveda abierta, `cerrada`).
  assert.deepEqual(await anotados.get("privado:listar")!({ sender: web, senderFrame: principal }), { ok: false, error: "cerrada" });
  // Un iframe o una página ajena: `falta`, sin llegar al manejador.
  assert.deepEqual(await anotados.get("privado:listar")!({ sender: web, senderFrame: {} }), falta);
  assert.deepEqual(await anotados.get("privado:listar")!({ sender: { mainFrame: {} }, senderFrame: {} }), falta);
});
