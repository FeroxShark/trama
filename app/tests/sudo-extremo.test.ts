// Punta a punta del pedido de sudo con las piezas reales encadenadas:
// herramienta MCP `pedir_sudo` (electron/cli/mcp-trama.ts) → canal `sudo:pedir` del núcleo (nucleo.ts)
// → `crearSudoPedidos` real (sudo-pedidos.ts) → aprobación/rechazo por `sudo:aprobar` / `sudo:rechazar`.
// Falsos sólo en los bordes: la guardia, el ejecutor (`correr`) y el auditor.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-sudo-extremo-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const casa = path.join(tmp, "casa");
mkdirSync(casa, { recursive: true });
process.env.HOME = casa;
process.env.USERPROFILE = casa;
process.env.LOCALAPPDATA = path.join(casa, "AppData", "Local"); // en Windows la config sale de acá: sin esto se ve la de otra prueba
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.HILOS_HISTORIAL = "0";
process.env.HILOS_PRUEBA = "1";

const nucleo = await import("../electron/nucleo.ts");
const { crearSudoPedidos } = await import("../electron/sudo-pedidos.ts");
const { llamarHerramienta } = await import("../electron/cli/mcp-trama.ts");
const { esperarHasta } = await import("./esperar.ts");

nucleo.armarNucleo();

const SID = "0b5e8a3c-1d2f-4a6b-9c7d-112233445566";
const CLAVE = "clave-e2e";
const MAQUINAS = { local: {}, laptop: {}, servidor: {} };

type Llamada = [string, string, string];

/** Instancia REAL de crearSudoPedidos con falsos sólo en guardia, ejecutor y auditor. */
function armarPiezas() {
  const corridas: Llamada[] = [];
  const registros: unknown[] = [];
  const instancia = crearSudoPedidos({
    ahora: () => Date.now(),
    guardia: (c: string) => (c.includes("prohibido") ? "comando prohibido por la guardia" : null),
    correr: async (maquina: string, comando: string, clave: string) => {
      corridas.push([maquina, comando, clave]);
      return { codigo: 0, salida: "uid=0(root)\n", stderr: "" };
    },
    auditar: (r: unknown) => registros.push(r),
    maquinas: MAQUINAS,
  });
  return { instancia, corridas, registros };
}

/** El motor de la herramienta MCP: el socket local como cliente "mcp-e2e". */
const deps = {
  pa: async () => ({ rc: 0, out: "", err: "" }),
  motor: (canal: string, args: unknown[]) => nucleo.llamarLocal(canal, args, "mcp-e2e"),
};

async function pedidosVentana(): Promise<{ id: string; comando: string }[]> {
  return (await nucleo.llamarLocal("sudo:pendientes", [], "ventana-e2e")) as { id: string; comando: string }[];
}

test("A: camino feliz con edición: la herramienta devuelve ejecutado, el comando editado y ninguna clave", async (t) => {
  await nucleo.llamarLocal("local:canales", [], "ventana-e2e");
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  const tool = llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID });
  await esperarHasta(async () => (await pedidosVentana()).length === 1);
  const [pedido] = await pedidosVentana();
  assert.equal(pedido!.comando, "id", "el pedido llega con el comando original");

  await nucleo.llamarLocal("sudo:aprobar", [pedido!.id, "id -u", CLAVE], "ventana-e2e");
  const texto = await tool;

  assert.match(texto, /^estado: ejecutado$/m);
  assert.match(texto, /^comando: id -u \(el dueño lo editó\)$/m);
  assert.match(texto, /uid=0\(root\)/);
  assert.deepEqual(piezas.corridas, [["local", "id -u", CLAVE]]);
  assert.equal(texto.includes(CLAVE), false, "la clave no puede estar en el texto de la herramienta");
  assert.equal(JSON.stringify(piezas.registros).includes(CLAVE), false, "la clave no puede estar en la auditoría");
  assert.equal(JSON.stringify(await pedidosVentana()).includes(CLAVE), false, "la clave no puede estar en sudo:pendientes");
});

test("B: comando bloqueado por la guardia: la herramienta devuelve bloqueado con motivo y no corre nada", async (t) => {
  await nucleo.llamarLocal("local:canales", [], "ventana-e2e");
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  const texto = await llamarHerramienta("pedir_sudo", { comando: "echo prohibido", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID });

  assert.match(texto, /^estado: bloqueado$/m);
  assert.match(texto, /^motivo: .+/m);
  assert.equal(piezas.corridas.length, 0, "correr no se puede llamar");
});

test("C: la ventana rechaza el pedido: la herramienta devuelve rechazado", async (t) => {
  await nucleo.llamarLocal("local:canales", [], "ventana-e2e");
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  const tool = llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID });
  await esperarHasta(async () => (await pedidosVentana()).length === 1);
  const [pedido] = await pedidosVentana();
  await nucleo.llamarLocal("sudo:rechazar", [pedido!.id], "ventana-e2e");
  const texto = await tool;

  assert.match(texto, /^estado: rechazado$/m);
  assert.equal(piezas.corridas.length, 0, "correr no se puede llamar");
});

test("D: un cliente MCP que no pidió local:canales no puede aprobar; el pedido sigue y se cierra por la ventana", async (t) => {
  await nucleo.llamarLocal("local:canales", [], "ventana-e2e");
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  const tool = llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID });
  await esperarHasta(async () => (await pedidosVentana()).length === 1);
  const [pedido] = await pedidosVentana();

  await assert.rejects(nucleo.llamarLocal("sudo:aprobar", [pedido!.id, "id", CLAVE], "mcp-e2e"), /origen no autorizado/);
  assert.equal(piezas.corridas.length, 0, "correr no se puede llamar");

  await nucleo.llamarLocal("sudo:rechazar", [pedido!.id], "ventana-e2e");
  assert.match(await tool, /^estado: rechazado$/m);
});

test("E: sin maquinas-sudo.json el panel está apagado: el pedido no se crea y no hay pendientes", async () => {
  nucleo.ponerSudoPedidos(null, { plataforma: () => "linux" });
  await assert.rejects(llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID }), /apagado/);
  assert.deepEqual(await pedidosVentana(), []);
});
