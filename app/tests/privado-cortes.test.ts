import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crearTope, type Bitacora } from "../electron/bitacora.ts";
import { vigilarPagina } from "../electron/contencion.ts";
import { vigilarPrivado } from "../electron/privado-ventana.ts";
import { marcarPrivado } from "../electron/privado/estado.ts";
import { soloPosix } from "./plataforma.ts";

test("contención omite la consola y la URL de la carga mientras Privado está abierto", () => {
  const wc = new EventEmitter();
  const entradas: unknown[][] = [];
  const log: Bitacora = { archivo: "", escribir: (...args) => void entradas.push(args) };
  let callado = true;
  vigilarPagina(wc, { log, tope: crearTope(), recargar() {}, cartel() {}, callado: () => callado });

  const mensaje = { level: "error", message: "texto privado", lineNumber: 7, sourceId: "app.js" };
  const url = "file:///index.html?dato=privado";
  wc.emit("console-message", mensaje);
  wc.emit("console-message", {}, 3, mensaje.message, mensaje.lineNumber, mensaje.sourceId);
  assert.deepEqual(entradas, []);
  wc.emit("did-fail-load", {}, -6, "ERR_FILE_NOT_FOUND", url, true);
  assert.deepEqual(entradas, [["error", "renderer did-fail-load", "ERR_FILE_NOT_FOUND (-6)"]]);

  callado = false;
  wc.emit("console-message", mensaje);
  wc.emit("did-fail-load", {}, -6, "ERR_FILE_NOT_FOUND", url, true);
  assert.deepEqual(entradas.slice(1), [
    ["error", "renderer console", "texto privado (app.js:7)"],
    ["error", "renderer did-fail-load", `ERR_FILE_NOT_FOUND (-6) ${url}`],
  ]);
});

test("Privado pide bloquear al ocultar, cerrar, perder la página o navegar en el marco principal", () => {
  const webContents = new EventEmitter();
  const ventana = Object.assign(new EventEmitter(), { webContents });
  const motivos: string[] = [];
  vigilarPrivado(ventana, (motivo) => motivos.push(motivo));

  ventana.emit("hide");
  ventana.emit("closed");
  webContents.emit("render-process-gone");
  webContents.emit("did-start-navigation", { isSameDocument: false, isMainFrame: true });
  webContents.emit("did-start-navigation", {}, "file:///index.html", false, true);
  assert.deepEqual(motivos, ["oculta", "oculta", "murio", "recarga", "recarga"]);

  webContents.emit("did-start-navigation", { isSameDocument: true, isMainFrame: true });
  webContents.emit("did-start-navigation", { isSameDocument: false, isMainFrame: false });
  webContents.emit("did-start-navigation", {}, "file:///index.html#seccion", true, true);
  webContents.emit("did-start-navigation", {}, "file:///marco.html", false, false);
  assert.equal(motivos.length, 5);
});

test("la bitácora del núcleo sólo escribe cuando Privado está cerrado", { skip: soloPosix("Privado corre en Linux") }, async (t) => {
  // Igual que en nucleo.test.ts, se cargan los fuentes del núcleo y sus vecinos.
  const resolucion = registerHooks({
    resolve(spec, ctx, next) {
      if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
        const ts = spec.slice(0, -3) + ".ts";
        if (existsSync(fileURLToPath(new URL(ts, ctx.parentURL)))) return next(ts, ctx);
      }
      return next(spec, ctx);
    },
  });
  t.after(() => resolucion.deregister());
  const { armarNucleo, manejadoresAnotados } = await import("../electron/nucleo.ts");
  const { log } = await import("../electron/log.ts");
  armarNucleo();
  const escribir = t.mock.method(log, "escribir", () => {});
  const manejar = new Map(manejadoresAnotados()).get("bitacora:escribir");
  assert.ok(manejar);
  const evento = { sender: {} };
  const mensaje = { donde: "prueba", detalle: "texto de prueba" };
  try {
    marcarPrivado(true);
    manejar(evento, mensaje);
    assert.equal(escribir.mock.callCount(), 0);
  } finally {
    marcarPrivado(false);
  }
  manejar(evento, mensaje);
  assert.deepEqual(escribir.mock.calls.map((llamada) => llamada.arguments), [
    ["error", "renderer/ventana prueba", "texto de prueba"],
  ]);
});
