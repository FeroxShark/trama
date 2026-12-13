import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { CANALES, SOLO_VENTANA, SOLO_VENTANA_LOCAL } from "../electron/canales/contrato.ts";
import { EVENTOS, RUTAS } from "../electron/maquinas-contrato.ts";
import type { PuentePrivado } from "../src/privado/tipos.ts";

const electron = new URL("../electron/", import.meta.url);
const privados = CANALES.filter(([canal]) => canal.startsWith("privado:"));
const pedidos = privados.filter((entrada) => entrada[1] === "invoke");

test("los pedidos de Privado son locales y el aviso sólo va a la ventana", () => {
  assert.ok(pedidos.some(([canal]) => canal === "privado:estado"));
  for (const [canal, , uso] of pedidos) {
    assert.equal(uso, "ventana", canal);
    assert.ok(SOLO_VENTANA.includes(canal), canal);
    assert.ok(SOLO_VENTANA_LOCAL.includes(canal), canal);
    assert.equal(RUTAS[canal], "local", canal);
  }
  assert.deepEqual(privados.filter((entrada) => entrada[1] !== "invoke"), [["privado:evento", "on"]]);
  assert.ok(!Object.hasOwn(EVENTOS, "privado:evento"));
});

test("Privado no se puede invocar desde el celular ni desde el navegador local", async (t) => {
  const hook = registerHooks({
    resolve(spec, ctx, next) {
      if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.startsWith(electron.href)) {
        const ts = spec.slice(0, -3) + ".ts";
        if (existsSync(new URL(ts, ctx.parentURL))) return next(ts, ctx);
      }
      return next(spec, ctx);
    },
  });
  t.after(() => hook.deregister());
  const nucleo = await import("../electron/nucleo.ts");
  // Los filtros de red tienen que rechazar los pedidos aunque haya un manejador anotado.
  for (const [canal] of pedidos) nucleo.manejar(canal, () => true);
  for (const [canal] of privados) {
    await assert.rejects(nucleo.llamarRemoto(canal, [], "cel"), /canal desconocido/, canal);
    await assert.rejects(nucleo.llamarRemoto(canal, [], "web", "127.0.0.1", { local: true }), /canal desconocido/, canal);
  }
});

test("el preload sólo expone Privado en la ventana de Linux", () => {
  const preload = readFileSync(new URL("../dist-electron/preload.cjs", import.meta.url), "utf8");
  function cargar(plataforma?: string) {
    const globales: Record<string, { privado?: PuentePrivado }> = {};
    const pedidos: unknown[][] = [];
    const ipc = {
      contextBridge: { exposeInMainWorld: (clave: string, api: { privado?: PuentePrivado }) => { globales[clave] = api; } },
      ipcRenderer: { invoke: async (...args: unknown[]) => { pedidos.push(args); } },
    };
    runInNewContext(preload, { require: () => ipc, exports: {}, ...(plataforma ? { process: { type: "renderer", platform: plataforma } } : {}) });
    return { globales, pedidos };
  }
  const linux = cargar("linux");
  const privado = linux.globales.trama.privado!;
  assert.equal(linux.globales.hilos.privado, privado);
  assert.equal(privado.tocar(), undefined);
  void privado.vista(true);
  void privado.vista(false, true);
  assert.deepEqual(linux.pedidos, [["privado:tocar"], ["privado:vista", true, false], ["privado:vista", false, true]]);
  // Navegador local y celular usan el mismo preload sin el proceso de Electron.
  for (const plataforma of [undefined, "win32"]) {
    const { globales } = cargar(plataforma);
    assert.ok(!Object.hasOwn(globales.hilos, "privado"));
    assert.ok(!Object.hasOwn(globales, "trama"));
  }
});

test("la carcasa de Windows contesta que Privado no está disponible", () => {
  const { crearCanalesVentana } = createRequire(import.meta.url)("../../windows/src/ventana.js");
  const tabla = crearCanalesVentana({ electron: {} });
  const respuestas: Record<string, unknown> = {
    "privado:estado": { disponible: false, falta: ["linux"], existe: false, abierta: false, pantalla: null, bloqueoMin: 15 },
    "privado:ajustes": { bloqueoMin: 15, pantallaNegra: true, local: null },
    "privado:modelo-info": { opciones: [], elegido: null, nombre: null, estado: "apagado", ctx: null, usados: null },
    "privado:bloquear": undefined,
    "privado:parar": undefined,
    "privado:tocar": undefined,
  };
  for (const [canal] of pedidos) {
    const respuesta = Object.hasOwn(respuestas, canal) ? respuestas[canal] : { ok: false, error: "falta" };
    assert.deepEqual(tabla[canal](), respuesta, canal);
  }
});

test("los canales de Privado se nombran sólo en sus archivos y nunca se difunden", () => {
  const raiz = fileURLToPath(electron);
  const permitidos = new Set(["canales/contrato.ts", "maquinas-contrato.ts", "preload.cts", "ventana-canales.ts", "privado-canales.ts"]);
  for (const entrada of readdirSync(raiz, { recursive: true, withFileTypes: true })) {
    if (!entrada.isFile()) continue;
    const archivo = path.join(entrada.parentPath, entrada.name);
    const relativo = path.relative(raiz, archivo).split(path.sep).join("/");
    if (relativo.split("/").some((parte) => parte === "tests" || parte === "__tests__") || /\.test\./.test(entrada.name)) continue;

    const texto = readFileSync(archivo, "utf8");
    assert.doesNotMatch(texto, /\bdifundir\s*\(\s*["'`]privado:/, relativo);
    if (!relativo.startsWith("privado/") && !permitidos.has(relativo)) {
      assert.doesNotMatch(texto, /["'`]privado:/, relativo);
    }
  }
});

// Lo que escribe el modelo se muestra como texto: una etiqueta que cargue una dirección suya sacaría datos afuera.
test("la vista de Privado no carga nada que venga del modelo: sólo miniaturas locales", () => {
  const carpeta = new URL("../src/privado/", import.meta.url);
  const archivos = readdirSync(carpeta, { recursive: true, encoding: "utf8" }).filter((n) => /\.(tsx?|css)$/.test(n));
  assert.ok(archivos.includes("ChatPrivado.tsx"));
  const miniaturas: string[] = [];
  for (const nombre of archivos) {
    const texto = readFileSync(new URL(nombre.replaceAll("\\", "/"), carpeta), "utf8");
    assert.doesNotMatch(texto, /\bhref\b|\burl\(|srcset|\bposter=|<(?:iframe|video|audio|object|embed|source|link|a)[\s/>]|innerHTML|\.src\s*=|new Image\b|@import\s+url/i, nombre);
    for (const [, valor] of texto.matchAll(/\bsrc=(\{[^}]*\}|"[^"]*"|'[^']*')/g)) miniaturas.push(`${nombre} ${valor}`);
    assert.equal(texto.match(/<img\b/g)?.length ?? 0, texto.match(/\bsrc=/g)?.length ?? 0, `${nombre}: cada <img> con su src a la vista`);
    // La dirección de una miniatura sale de un archivo que la persona pegó o arrastró (`blob:`) o va en `data:`.
    if (/Adjuntos|adjuntos|ChatPrivado/.test(nombre)) {
      for (const [, origen] of texto.matchAll(/\bvista = ([^;\n]+)/g)) assert.match(origen!, /^(?:null|URL\.createObjectURL\(|vistas\.get\(|["'`]data:)/, nombre);
    }
  }
  assert.deepEqual(miniaturas.sort(), ["AdjuntosPrivado.tsx {a.vista}", "AdjuntosPrivado.tsx {vista}"]);
});
