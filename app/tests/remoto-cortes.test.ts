// Los cortes con el motor vivo («HTTP 502» en el celular, «read ECONNRESET» en la ventana): quien reusa una conexión quieta manda un pedido
// justo cuando el bucle del motor está trabado, y el motor no la puede cerrar con ese pedido adentro. Y el reintento del celular: sólo lecturas.
import { after, test } from "node:test";
import { testPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("hilos-cortes-");
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.HILOS_STATE = path.join(tmp, "estado");

const { crearRemoto } = await import("../electron/remoto.ts");
const { abrirLocal } = await import("../electron/local.ts");
const { CABECERA_LLAVE, leerLlave } = await import("../electron/llave.ts");
const { cliente } = await import("../electron/remoto-cliente.ts");

const CLIENTE = "abcdef0123456789";

/** El lado del proxy: una conexión que se guarda y se reusa sin mirar cuánto la guarda el servidor (como `tailscale serve`). */
function guardada(destino: net.NetConnectOpts, cabeceras: Record<string, string>) {
  const s = net.connect(destino);
  let recibido = "";
  let cierre: string | null = null;
  let avisar = () => {};
  s.setEncoding("utf8");
  s.on("data", (d) => ((recibido += d), avisar()));
  s.on("error", (e: NodeJS.ErrnoException) => ((cierre = e.code ?? e.message), avisar()));
  s.on("close", () => ((cierre ??= "cerrada"), avisar()));
  return {
    lista: new Promise<void>((ok, mal) => (s.once("connect", ok), s.once("error", mal))),
    mandar(canal: string) {
      recibido = "";
      const cuerpo = JSON.stringify({ canal, args: [] });
      const h = { "content-type": "application/json", "x-trama-cliente": CLIENTE, "content-length": String(cuerpo.length), ...cabeceras };
      s.write(`POST /rpc HTTP/1.1\r\n${Object.entries(h).map(([k, v]) => `${k}: ${v}\r\n`).join("")}\r\n${cuerpo}`);
    },
    /** La respuesta al último pedido, o con qué se cortó. */
    respuesta: () =>
      new Promise<string>((ok) => {
        avisar = () => {
          if (recibido.includes('"valor":"bien"')) ok("bien");
          else if (cierre) ok(cierre);
        };
        avisar();
      }),
    soltar: () => s.destroy(),
  };
}

testPosix("una conexión quieta que se reusa con el bucle trabado contesta: ni el servidor remoto ni el socket local la cierran", async () => {
  const llamar = async () => "bien";
  const remoto = crearRemoto({ dist: tmp, preload: "", nombres: ["trama.test"], propias: ["127.0.0.1"], entra: async () => true, llamar, consulta: () => ({}), seFue() {}, changelog: "" });
  const servidor = await remoto.escuchar("127.0.0.1", 0);
  const carpeta = path.join(tmp, "run", "trama");
  const local = await abrirLocal({ carpeta, llamar, seFue() {} });
  assert.ok(local);
  const porRed = guardada({ host: "127.0.0.1", port: (servidor.address() as net.AddressInfo).port }, { host: "trama.test", origin: "http://trama.test", "x-forwarded-for": "192.0.2.9" });
  const porSocket = guardada({ path: local.ruta }, { host: "motor", [CABECERA_LLAVE]: leerLlave("ventana", carpeta) });
  try {
    for (const c of [porRed, porSocket]) {
      await c.lista;
      c.mandar("tablero:leer");
      assert.equal(await c.respuesta(), "bien");
    }
    // Que el servidor termine de anotar las dos como quietas.
    await new Promise((ok) => setImmediate(ok));
    // El pedido queda en el sistema y el bucle no corre hasta pasados los 5 s (más 1 de margen) con que Node cierra lo quieto.
    for (const c of [porRed, porSocket]) c.mandar("tablero:leer");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 6500); // espera-justificada: el bucle trabado ES lo que se prueba, y los relojes de http no se pueden simular
    assert.deepEqual(await Promise.all([porRed.respuesta(), porSocket.respuesta()]), ["bien", "bien"]);
    // Más que los 90 s de `tailscale serve`.
    assert.ok(servidor.keepAliveTimeout > 90_000);
    assert.ok(servidor.headersTimeout > servidor.keepAliveTimeout && servidor.headersTimeout < servidor.requestTimeout);
  } finally {
    porRed.soltar();
    porSocket.soltar();
    servidor.close();
    await local.cerrar();
  }
});

/** El puente del navegador con un `fetch` que contesta, en orden, lo de `respuestas` (la última se repite). */
function puente(respuestas: (number | "red")[]) {
  const pedidos: string[] = [];
  let flujos = 0;
  const g: Record<string, unknown> = {
    history: { replaceState() {} },
    location: { pathname: "/", reload() {} },
    crypto: { getRandomValues: (u: Uint8Array) => u.fill(7), randomUUID: () => "" },
    document: { addEventListener() {}, visibilityState: "visible" },
    // Sólo corre la pausa del reintento; los relojes de la conexión quedan quietos.
    setTimeout: (f: () => void, ms: number) => void (ms === 300 && flujos === 1 && queueMicrotask(f)),
    clearTimeout() {},
    btoa,
    EventSource: class {
      constructor() {
        flujos++;
      }
      addEventListener() {}
      close() {}
    },
    fetch: async (_u: string, init: { body: string }) => {
      const r = respuestas[Math.min(pedidos.push(JSON.parse(init.body).canal), respuestas.length) - 1];
      if (r === "red") throw new TypeError("Failed to fetch");
      return { status: r, json: async () => (r === 200 ? { ok: true, valor: 42 } : r === 500 ? { ok: false, error: "no anduvo" } : Promise.reject(new Error("no es JSON"))) };
    },
    Uint8Array,
    ArrayBuffer,
    preload: (require: (m: string) => { contextBridge: { exposeInMainWorld(k: string, v: unknown): void }; ipcRenderer: { invoke: unknown } }) => {
      const e = require("electron");
      e.contextBridge.exposeInMainWorld("hilos", { invoke: e.ipcRenderer.invoke });
    },
  };
  vm.runInNewContext(`(${cliente})({ query: "", changelog: "", latido: 60000 }, preload)`, g);
  return { pedidos, invoke: (g.hilos as { invoke(c: string, ...a: unknown[]): Promise<unknown> }).invoke };
}

test("celular: una lectura cortada se pide una vez más, y nada más que una", async () => {
  for (const corte of [502, "red"] as const) {
    const bien = puente([corte, 200]);
    assert.equal(await bien.invoke("tablero:leer"), 42);
    assert.equal(bien.pedidos.length, 2);

    const mal = puente([corte]);
    await assert.rejects(mal.invoke("tablero:leer"), corte === "red" ? /Failed to fetch/ : /HTTP 502/);
    assert.equal(mal.pedidos.length, 2);
  }
  // Si el motor contestó, aunque sea con un error, no fue un corte.
  const error = puente([500]);
  await assert.rejects(error.invoke("tablero:leer"), /no anduvo/);
  assert.equal(error.pedidos.length, 1);
});

test("celular: lo que escribe no se manda dos veces", async () => {
  for (const canal of ["tablero:agregar", "tablero:responder", "lider:mandar", "lider:encolar", "pa:lanzar", "un:canalNuevo"])
    for (const corte of [502, "red"] as const) {
      const p = puente([corte, 200]);
      await assert.rejects(p.invoke(canal), corte === "red" ? /Failed to fetch/ : /HTTP 502/);
      assert.deepEqual(p.pedidos, [canal]);
    }
});
