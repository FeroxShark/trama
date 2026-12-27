import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import type { DepsModelo } from "../electron/privado-modelo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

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
          "export const clipboard = { selection: { clear() { globalThis.tramaPruebaClipboard?.push('selection'); } } };",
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

/** Un dsh de mentira en `raiz`, con su enlace en `bin/`, y una `dist-electron` con el puente. */
function dshFalso(raiz: string) {
  const paquete = join(raiz, "lib", "node_modules", "@deepseek-ai", "dsh");
  const dist = join(raiz, "app", "dist-electron");
  for (const d of [join(paquete, "lib"), join(raiz, "bin"), dist]) mkdirSync(d, { recursive: true });
  writeFileSync(join(paquete, "package.json"), JSON.stringify({ name: "@deepseek-ai/dsh" }));
  writeFileSync(join(paquete, "lib", "bin.js"), "");
  writeFileSync(join(dist, "dsh-puente.js"), "");
  symlinkSync(join(paquete, "lib", "bin.js"), join(raiz, "bin", "dsh"));
  return { paquete, dist, env: { HILOS_DSH: join(raiz, "bin", "dsh") } };
}

/** Fuera de /tmp: lo que está ahí no entra al encierro. */
function carpetaEnLaApp(t: TestContext): string {
  const raiz = carpetaTemporal(".prueba-dsh-", fileURLToPath(new URL("..", import.meta.url)));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  return raiz;
}

test("carpetasDsh: el paquete real de dsh y la dist de la app, o qué falta", { skip: process.platform !== "linux" }, (t) => {
  const raiz = carpetaEnLaApp(t);
  const { paquete, dist, env } = dshFalso(raiz);
  assert.deepEqual(canales.carpetasDsh(env, raiz, dist, "/bin/sh"), { paquete, dist });
  assert.deepEqual(canales.carpetasDsh(env, raiz, join(raiz, "sin-dist"), "/bin/sh"), { falta: "app" });
  assert.deepEqual(canales.carpetasDsh({ HILOS_DSH: join(raiz, "no-hay") }, raiz, dist, "/bin/sh"), { falta: "dsh" });
  writeFileSync(join(paquete, "package.json"), JSON.stringify({ name: "otro" }));
  assert.deepEqual(canales.carpetasDsh(env, raiz, dist, "/bin/sh"), { falta: "dsh" });
});

test("carpetasDsh: sin node en /usr/bin usa el del PATH, ya resuelto", { skip: process.platform !== "linux" }, (t) => {
  const raiz = carpetaEnLaApp(t);
  const { paquete, dist, env } = dshFalso(raiz);
  const sinNode = join(raiz, "sin-node");
  assert.deepEqual(canales.carpetasDsh({ ...env, PATH: join(raiz, "vacia") }, raiz, dist, sinNode), { falta: "node" });
  // Un intermediario (el `node` es un enlace a otro programa) no sirve: adentro no sabría qué correr.
  const interm = join(raiz, "interm");
  const nodo = join(raiz, "nvm", "bin", "node");
  for (const d of [interm, dirname(nodo)]) mkdirSync(d, { recursive: true });
  writeFileSync(join(interm, "volta-shim"), "", { mode: 0o755 });
  symlinkSync(join(interm, "volta-shim"), join(interm, "node"));
  writeFileSync(nodo, "", { mode: 0o755 });
  symlinkSync(nodo, join(raiz, "bin", "node"));
  const PATH = ["relativa", interm, join(raiz, "bin")].join(":");
  assert.deepEqual(canales.carpetasDsh({ ...env, PATH }, raiz, dist, sinNode), { paquete, dist, nodo });
});

test("carpetasDsh desde la AppImage: usa la copia de la app que está fuera del asar", { skip: process.platform !== "linux" }, (t) => {
  const raiz = carpetaEnLaApp(t);
  const { paquete, env } = dshFalso(raiz);
  const resources = join(raiz, "montaje", "resources");
  const asar = join(resources, "app.asar", "dist-electron");
  const armar = (app: string) => {
    mkdirSync(join(app, "dist-electron"), { recursive: true });
    writeFileSync(join(app, "dist-electron", "dsh-puente.js"), "");
    writeFileSync(join(app, "package.json"), JSON.stringify({ version: "9.9.9", type: "module" }));
  };
  // Sin `resources/comandos` no hay nada que `node` pueda leer.
  assert.deepEqual(canales.carpetasDsh(env, raiz, asar, "/bin/sh"), { falta: "app" });
  const recursos = join(resources, "comandos", "app");
  armar(recursos);
  assert.deepEqual(canales.carpetasDsh(env, raiz, asar, "/bin/sh"), { paquete, dist: join(recursos, "dist-electron") });
  // La copia instalada gana (la del montaje de la AppImage está en /tmp), pero sólo si terminó de copiarse.
  const instalada = join(raiz, ".local", "share", "trama", "comandos", "9.9.9");
  armar(join(instalada, "app"));
  assert.deepEqual(canales.carpetasDsh(env, raiz, asar, "/bin/sh"), { paquete, dist: join(recursos, "dist-electron") });
  writeFileSync(join(instalada, ".listo"), "");
  assert.deepEqual(canales.carpetasDsh(env, raiz, asar, "/bin/sh"), { paquete, dist: join(instalada, "app", "dist-electron") });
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

const declarados = [
  { id: "a", nombre: "A", url: "http://127.0.0.1:9001", archivos: ["a.gguf"] },
  { id: "b", nombre: "B", archivos: ["b.gguf"] },
];
const seleccion = {
  declarados: () => declarados,
  existe: () => true,
  qwen4: () => ({ url: "http://localhost:9090", modelo: "qwen4" }),
};

test("puertoDe sigue la elección del modelo y respeta HILOS_LLAMA_URL si falta la URL de un local", () => {
  assert.equal(canales.puertoDe({}, "a", seleccion), 9001);
  assert.equal(canales.puertoDe({}, null, seleccion), 9001);
  assert.equal(canales.puertoDe({}, "b", seleccion), 8080);
  const env = { HILOS_LLAMA_URL: "http://localhost:9100" };
  assert.equal(canales.puertoDe(env, null, { ...seleccion, existe: (ruta) => ruta === "b.gguf" }), 9100);
  assert.equal(canales.puertoDe(env, "b", seleccion), 9100);
  assert.equal(canales.puertoDe(env, "ollama:qwen4", seleccion), 9090);
  assert.equal(canales.puertoDe(env, null, { ...seleccion, existe: () => false }), 9090);
  assert.equal(canales.puertoDe({}, null, { ...seleccion, declarados: () => [], qwen4: () => null }), 8080);
  const remoto = { ...seleccion, declarados: () => [{ ...declarados[0]!, url: "http://192.0.2.1:9001" }] };
  assert.equal(canales.puertoDe({}, "a", remoto), 8080);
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
  const d: DepsModelo = {
    ...seleccion,
    asegurar: async () => { throw new Error("carga inesperada"); },
    levantarQwen4: async () => { throw new Error("arranque inesperado"); },
    sondear: async () => { throw new Error("sondeo inesperado"); },
    leerCtx: async () => { throw new Error("consulta inesperada"); },
    sinVolcado: async () => true,
  };
  canales.armarCanalesPrivado(d);
  for (const canal of ["privado:estado", "privado:abrir", "privado:bloquear", "privado:ajustar", "privado:listar", "privado:vista"]) {
    assert.ok(anotados.has(canal), canal);
  }
  const limpiezas: string[] = [];
  (globalThis as Record<string, unknown>).tramaPruebaClipboard = limpiezas;
  t.after(() => { delete (globalThis as Record<string, unknown>).tramaPruebaClipboard; });
  assert.deepEqual(await anotados.get("privado:vista")!({ sender: web, senderFrame: principal }, false, true), { ok: true, pantalla: null });
  assert.deepEqual(limpiezas, ["selection"]);
  // `privado:evento` es un aviso hacia la ventana (`on`), no un pedido: no se anota.
  assert.ok(!anotados.has("privado:evento"));
  // Una ventana de Trama con su marco principal: el manejador de verdad (sin bóveda abierta, `cerrada`).
  assert.deepEqual(await anotados.get("privado:listar")!({ sender: web, senderFrame: principal }), { ok: false, error: "cerrada" });
  assert.deepEqual(await anotados.get("privado:ajustes")!({ sender: web, senderFrame: principal }), {
    bloqueoMin: 15, pantallaNegra: true, local: null,
    locales: [{ id: "a", nombre: "A" }, { id: "b", nombre: "B" }, { id: "ollama:qwen4", nombre: "Qwen 4" }],
  });
  // Un iframe o una página ajena: `falta`, sin llegar al manejador.
  assert.deepEqual(await anotados.get("privado:listar")!({ sender: web, senderFrame: {} }), falta);
  assert.deepEqual(await anotados.get("privado:listar")!({ sender: { mainFrame: {} }, senderFrame: {} }), falta);
});

test("alSalirConParadas: sin paradas no frena el cierre; con una en vuelo la espera y luego sale", async () => {
  const paradas = new Set<Promise<void>>();
  let bloqueos = 0;
  let frenados = 0;
  let salidas = 0;
  const alSalir = canales.alSalirConParadas(
    () => { bloqueos++; },
    paradas,
    () => { salidas++; },
  );

  // Sin paradas en vuelo: bloquea y no llama preventDefault.
  alSalir({ preventDefault: () => { frenados++; } });
  assert.deepEqual([bloqueos, frenados, salidas], [1, 0, 0]);

  // Con una parada iniciada al bloquear: frena el quit hasta que termina, y luego vuelve a pedir quit.
  const parada = Promise.withResolvers<void>();
  const alSalirCon = canales.alSalirConParadas(
    () => {
      bloqueos++;
      const p = parada.promise.finally(() => paradas.delete(p));
      paradas.add(p);
    },
    paradas,
    () => { salidas++; },
  );
  alSalirCon({ preventDefault: () => { frenados++; } });
  assert.deepEqual([bloqueos, frenados, salidas], [2, 1, 0]);
  parada.resolve();
  await new Promise((ok) => setImmediate(ok));
  assert.equal(salidas, 1);
  assert.equal(paradas.size, 0);
});
