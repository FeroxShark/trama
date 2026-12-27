// La ventana cliente (electron/ventana-cliente.ts) con un motor que no acepta su llave: si en el archivo no hay otra, lo dice
// (`VENTANA_VIEJA` por `remoto:conexion`: «cerrá y abrí Trama») en vez de «Reconectando» para siempre. `electron` es de mentira.
import { after, mock } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { esperarHasta } from "./esperar.ts";
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import http from "node:http";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CABECERA_LLAVE, VENTANA_VIEJA } from "../electron/llave.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const enviados: unknown[][] = [];
const g = globalThis as unknown as { tramaVentanas: unknown[] };
g.tramaVentanas = [{ isDestroyed: () => false, webContents: { send: (...a: unknown[]) => void enviados.push(a) } }];
registerHooks({
  resolve(spec, ctx, next) {
    if (spec === "electron") return { url: "trama-prueba:electron", format: "module", shortCircuit: true };
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url !== "trama-prueba:electron") return next(url, ctx);
    const nada = ["app", "clipboard", "dialog", "nativeImage", "Notification", "shell"].map((x) => `export const ${x} = { on() {} };`);
    return { format: "module", shortCircuit: true, source: [...nada, "export const ipcMain = { handle() {} };", "export const BrowserWindow = { getAllWindows: () => globalThis.tramaVentanas };"].join("\n") };
  },
});

const tmp = carpetaTemporal("trama-rechazada-");
after(() => rmSync(tmp, { recursive: true, force: true }));
process.env.HILOS_STATE = path.join(tmp, "estado");

test("401 sin otra llave para leer: avisa que hay que cerrar y abrir; con una llave buena, vuelve sola", async () => {
  const { armarCliente } = await import("../electron/ventana-cliente.ts");
  const sock = path.join(tmp, "motor.sock");
  let buena = "a";
  let rechazos = 0;
  let oyendo = false;
  const motor = http.createServer((req, res) => {
    req.resume();
    if (req.headers[CABECERA_LLAVE] !== buena) return void (rechazos++, res.writeHead(401, { "content-type": "application/json" }).end('{"ok":false,"error":"no"}'));
    if (req.url === "/rpc") return void res.writeHead(200).end('{"ok":true,"valor":[]}');
    oyendo = true;
    res.writeHead(200, { "content-type": "text/event-stream" }).write("event: hola\ndata: 1\n\n");
  });
  await new Promise<void>((ok) => motor.listen(sock, ok));
  // Los reintentos son de 300 ms, 1 s, 2 s…: se adelantan.
  const real = globalThis.setTimeout;
  const corto = mock.method(globalThis, "setTimeout", ((f: () => void, ms?: number) => real(f, ms !== undefined && ms <= 5000 ? 5 : ms)) as typeof setTimeout);
  const estados = () => enviados.filter(([c]) => c === "remoto:conexion").map(([, d]) => d);
  try {
    let archivo = "a";
    const cliente = await armarCliente({ sock, llave: () => archivo, recargar() {}, irse() {} });
    await esperarHasta(() => oyendo);
    buena = "b"; // otro motor, y el archivo sigue con la de antes
    motor.closeAllConnections();
    await esperarHasta(() => cliente.conexion() === VENTANA_VIEJA);
    assert.ok(rechazos >= 3, "no lo dice por un rechazo suelto");
    assert.equal(estados().at(-1), VENTANA_VIEJA);
    archivo = "b";
    await esperarHasta(() => cliente.conexion() === true);
    assert.equal(estados().at(-1), true);
  } finally {
    corto.mock.restore();
    motor.close();
    motor.closeAllConnections();
  }
});
