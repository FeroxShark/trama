// Desde el celular un modelo que se paga aparte se elige sólo con una pregunta antes (electron/pago-celular.ts). El que manda es el motor:
// cada canal que pone un modelo lo rechaza sin la marca, con su código, y la ventana repite el pedido con ella. Siempre contra lo de prueba.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { errorT } from "../electron/errores.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.startsWith("file:")) {
      const ts = path.resolve(path.dirname(fileURLToPath(ctx.parentURL)), spec + ".ts");
      if (existsSync(ts)) return next(spec + ".ts", ctx);
    }
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("pago-celular-");
const ruta = path.join(carpetaTemporal("config-", tmp), "modelos.json");
process.env.HOME = path.join(tmp, "home");
process.env.HILOS_STATE = carpetaTemporal("estado-", tmp);
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.HILOS_PA = path.join(import.meta.dirname, "..", "scripts", "pa-falso.sh");
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
process.env.HILOS_HISTORIAL = "0";
process.env.TRAMA_MODELOS = ruta;
delete process.env.TRAMA_LOCAL;
writeFileSync(ruta, JSON.stringify({ version: 1 }));
after(() => rmSync(tmp, { recursive: true, force: true }));

const P = await import("../electron/pago-celular.ts");
const nucleo = await import("../electron/nucleo.ts");
nucleo.armarNucleo();

const PAGO = "dsh:deepseek/deepseek-v4-pro";
const ZEN = "opencode:opencode/gpt-6";
const celular = (canal: string, x: unknown) => nucleo.llamarRemoto(canal, [x], "cel", "100.64.0.9", { tailnet: true });
const pide = (id: string) => (e: Error) => e.message.includes("main.pagoSinConfirmar") && e.message.includes(JSON.stringify(id));
/** Que pase el control no dice que el pedido salga bien: sólo que ya no lo frena la pregunta. */
const pasa = async (p: Promise<unknown>) => assert.doesNotMatch(String(await p.then(() => "", (e: Error) => e.message)), /pagoSinConfirmar/);

test("cada canal que pone un modelo lo rechaza desde el celular si no viene confirmado", async () => {
  for (const canal of Object.keys(P.CANALES_CON_MODELO)) {
    const x = canal === "debate:iniciar" ? { sid: "s", participantes: [{ modelo: "claude-opus-5-6" }, { modelo: PAGO }] } : { sid: "s", id: "x", modelo: PAGO, texto: "hola" };
    await assert.rejects(celular(canal, x), pide(PAGO), canal);
  }
  await assert.rejects(celular("lider:nuevo", { modelo: ZEN, texto: "hola" }), pide(ZEN));
});

test("la marca vale sólo para ese modelo y ese pedido; uno del plan, gratis o local no la pide", async () => {
  const x = { sid: "s", modelo: PAGO };
  await assert.rejects(celular("lider:colaSeleccion", { ...x, pagoConfirmado: [ZEN] }), pide(PAGO));
  await assert.rejects(celular("lider:colaSeleccion", { ...x, pagoConfirmado: PAGO }), pide(PAGO));
  await pasa(celular("lider:colaSeleccion", { ...x, pagoConfirmado: [PAGO] }));
  // No quedó de permiso: el mismo pedido sin la marca se rechaza de nuevo.
  await assert.rejects(celular("lider:colaSeleccion", x), pide(PAGO));
  for (const modelo of ["claude-opus-5-6", "opencode:opencode/big-pickle", "opencode:opencode-go/kimi", "opencode:nvidia/a/b", "dsh:ollama/qwen", "ollama:x", ""]) await pasa(celular("lider:colaSeleccion", { sid: "s", modelo }));
});

test("el chat que ya lo tiene no pregunta de nuevo; abrir otro con él, sí", () => {
  const x = { sid: "s", modelo: PAGO };
  assert.equal(P.pagoSinConfirmar("lider:mandar", x, PAGO), null);
  assert.equal(P.pagoSinConfirmar("lider:mandar", x, ZEN), PAGO);
  for (const canal of ["lider:ramificar", "lider:seguirCon", "lider:revisarPlan"]) assert.equal(P.pagoSinConfirmar(canal, x, PAGO), PAGO, canal);
  assert.deepEqual(P.sinMarcaDePago({ ...x, pagoConfirmado: [PAGO] }), x);
});

test("desde la computadora no se pregunta", async () => {
  await pasa(nucleo.llamarRemoto("lider:colaSeleccion", [{ sid: "s", modelo: PAGO }], "pc", "127.0.0.1", { local: true }));
});

test("el preload repite la misma lista de canales, y ningún canal que recibe un modelo queda sin control", () => {
  const fuente = (f: string) => readFileSync(path.join(import.meta.dirname, "..", "electron", f), "utf8");
  const enPreload = /const CON_MODELO[^=]*= \[([^\]]*)\]/.exec(fuente("preload.cts"))![1]!;
  assert.deepEqual([...enPreload.matchAll(/"([^"]+)"/g)].map((m) => m[1]).sort(), Object.keys(P.CANALES_CON_MODELO).sort());
  // Lo que se anota en cada canal (hasta el `manejar` siguiente, o el código que no es suyo): si nombra un modelo, está en la lista, es sólo
  // de la PC o está acá con su motivo.
  const APARTE = new Set([
    "dictado:elegirModelo", "dictado:transcribir", "dictado:modelos", // el modelo de voz de Handy, en la máquina
    "memoria:estado", // el modelo de la memoria, que corre en la máquina
    "preferencias:effort", // recuerda el esfuerzo de un modelo, no lo elige
    "modelos:compacta", "modelos:sondear", "modelos:bajar", "modelos:cancelarBajada", "modelos:guardar", "modelos:cambiar", "modelos:config", // ajustes, con su control propio
    "lider:revisores", // sólo lista quién puede revisar
    "lider:permiso", "lider:encolarAgente", // el mensaje sale con el modelo que el chat ya tiene
    "orquestacion:reglas", // texto libre: nombrar un modelo no autoriza a gastar (lo frena `pa`)
    "modelos:leer", "modelos:efectivo", "modelos:bajadas", "modelos:entorno", "cuentas:estado", // sólo miran
    "lider:abrirAgente", // lo abre un líder: lideres-mcp.ts no lo deja con uno de pago
  ]);
  const sueltos = fuente("nucleo.ts")
    .split(/\n  manejar\(/)
    .slice(1)
    .flatMap((t) => {
      const canal = /^"([^"]+)"/.exec(t)?.[1];
      const cuerpo = t.split(/\n  (?:\/\/|const |let |\}[;\n]|function )/)[0]!;
      return canal && /\bmodelos?\b/.test(cuerpo) && !(canal in P.CANALES_CON_MODELO) && !nucleo.SOLO_PC_TAILNET.has(canal) && !APARTE.has(canal) ? [canal] : [];
    });
  assert.deepEqual(sueltos, [], "reciben un modelo y no piden confirmarlo");
});

test("la ventana pregunta cuando el motor rechaza y repite el pedido con la marca; sin aceptar, no lo repite", async () => {
  const codigo = ts.transpileModule(readFileSync(path.join(import.meta.dirname, "..", "electron", "preload.cts"), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const pedidos: any[] = [];
  const expuesto: Record<string, any> = {};
  const invoke = async (_c: string, x: any) => {
    pedidos.push(x);
    if (!x.pagoConfirmado) throw new Error(errorT(P.CLAVE_PAGO, { v: "v4", id: PAGO }).message);
    return "sid";
  };
  const electron = { contextBridge: { exposeInMainWorld: (n: string, v: unknown) => void (expuesto[n] = v) }, ipcRenderer: { invoke, on() {}, off() {}, send() {} } };
  runInNewContext(codigo, { require: () => electron, exports: {}, process });
  let si = false;
  const preguntas: any[] = [];
  expuesto.hilos.pago.alPreguntar(async (x: unknown) => (preguntas.push({ ...(x as object) }), si));
  await assert.rejects(expuesto.hilos.lider.nuevo({ modelo: PAGO }), /pagoSinConfirmar/);
  assert.equal(pedidos.length, 1);
  si = true;
  assert.equal(await expuesto.hilos.lider.nuevo({ modelo: PAGO }), "sid");
  assert.deepEqual(preguntas.at(-1), { modelo: PAGO, canal: "lider:nuevo", sid: null });
  assert.deepEqual([...pedidos.at(-1).pagoConfirmado], [PAGO]);
});

test("lo aceptado en el menú vale para ese chat y ese modelo", async () => {
  const V = await import("../src/datos/pago.ts");
  const preguntas: string[] = [];
  V.ponerPreguntaPago(async (modelo, donde) => (preguntas.push(`${donde} ${modelo}`), true));
  assert.equal(V.pideAntes(PAGO, "claude-opus-5-6"), false, "en la computadora no se pregunta");
  V.ponerDesdeElCelular(true);
  assert.equal(V.pideAntes(PAGO, "claude-opus-5-6"), true);
  await V.confirmarEnChat("a", PAGO);
  const pedir = (sid: string, modelo: string, canal = "lider:mandar") => V.responderPago({ sid, modelo, canal });
  await pedir("a", PAGO);
  assert.equal(preguntas.length, 1, "el mismo chat y modelo no vuelve a preguntar");
  await pedir("b", PAGO);
  await pedir("a", ZEN);
  await pedir("a", ZEN, "lider:seguirCon");
  assert.deepEqual(preguntas.slice(1), [`chat ${PAGO}`, `chat ${ZEN}`, `vez ${ZEN}`]);
});
