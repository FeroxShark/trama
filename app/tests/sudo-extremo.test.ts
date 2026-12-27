// Punta a punta del pedido de sudo con las piezas reales encadenadas:
// herramienta MCP `pedir_sudo` (electron/cli/mcp-trama.ts) → canal `sudo:pedir` del núcleo (nucleo.ts)
// → `crearSudoPedidos` real (sudo-pedidos.ts) → aprobación/rechazo por `sudo:aprobar` / `sudo:rechazar`.
// Falsos sólo en los bordes: la guardia, el ejecutor (`correr`) y el auditor. F y G no inyectan nada: la instancia es la que arma el
// núcleo, con la guardia de verdad; nunca se aprueba, así que no se lanza ningún sudo.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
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

const tmp = carpetaTemporal("trama-sudo-extremo-");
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
const { archivoMaquinasSudo } = await import("../electron/sudo-habilitado.ts");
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
    archivos: async () => ({ archivos: [] }),
    trabar: async () => {}, comprobar: async () => ({ ok: true }),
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
  return (await nucleo.llamarLocal("sudo:pendientes", [], "ventana-e2e", "ventana")) as { id: string; comando: string }[];
}

test("A: camino feliz con edición: la herramienta devuelve ejecutado, el comando editado y ninguna clave", async (t) => {
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  const tool = llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID });
  await esperarHasta(async () => (await pedidosVentana()).length === 1);
  const [pedido] = await pedidosVentana();
  assert.equal(pedido!.comando, "id", "el pedido llega con el comando original");

  await nucleo.llamarLocal("sudo:aprobar", [pedido!.id, "id -u", CLAVE], "ventana-e2e", "ventana");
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
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  const texto = await llamarHerramienta("pedir_sudo", { comando: "echo prohibido", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID });

  assert.match(texto, /^estado: bloqueado$/m);
  assert.match(texto, /^motivo: .+/m);
  assert.equal(piezas.corridas.length, 0, "correr no se puede llamar");
});

test("C: la ventana rechaza el pedido: la herramienta devuelve rechazado", async (t) => {
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  const tool = llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID });
  await esperarHasta(async () => (await pedidosVentana()).length === 1);
  const [pedido] = await pedidosVentana();
  await nucleo.llamarLocal("sudo:rechazar", [pedido!.id], "ventana-e2e", "ventana");
  const texto = await tool;

  assert.match(texto, /^estado: rechazado$/m);
  assert.equal(piezas.corridas.length, 0, "correr no se puede llamar");
});

test("D: un cliente MCP que no pidió local:canales no puede aprobar; el pedido sigue y se cierra por la ventana", async (t) => {
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  t.after(() => nucleo.ponerSudoPedidos(null));

  const tool = llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID });
  await esperarHasta(async () => (await pedidosVentana()).length === 1);
  const [pedido] = await pedidosVentana();

  await assert.rejects(nucleo.llamarLocal("sudo:aprobar", [pedido!.id, "id", CLAVE], "mcp-e2e"), /sólo de la ventana/);
  assert.equal(piezas.corridas.length, 0, "correr no se puede llamar");

  await nucleo.llamarLocal("sudo:rechazar", [pedido!.id], "ventana-e2e", "ventana");
  assert.match(await tool, /^estado: rechazado$/m);
});

test("H: quién pide sale de la etiqueta de su líder, no del sid que dice; sin ella el pedido se ve como de origen desconocido", async (t) => {
  const piezas = armarPiezas();
  nucleo.ponerSudoPedidos(piezas.instancia, { plataforma: () => "linux" });
  const OTRO = "99999999-1d2f-4a6b-9c7d-112233445566";
  nucleo.ponerLiderDeEtiqueta((e) => (e === "7:8:buena" ? SID : null));
  t.after(() => {
    nucleo.ponerSudoPedidos(null);
    nucleo.ponerLiderDeEtiqueta(null);
  });
  const pedir = (env: Record<string, string>) => llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, env);
  type Visto = { id: string; lider: string; origen: { comprobado: boolean } };
  const casos: [string, Record<string, string>, string, boolean][] = [
    ["su líder", { PA_JEFE_ID: SID, TRAMA_LIDER_ETIQUETA: "7:8:buena" }, SID, true],
    ["dice ser otro: manda la etiqueta", { PA_JEFE_ID: OTRO, TRAMA_LIDER_ETIQUETA: "7:8:buena" }, SID, true],
    ["sólo sabe el sid", { PA_JEFE_ID: SID }, SID, false],
    ["una etiqueta inventada", { PA_JEFE_ID: SID, TRAMA_LIDER_ETIQUETA: "7:8:mala" }, SID, false],
  ];
  for (const [caso, env, lider, comprobado] of casos) {
    const tool = pedir(env);
    await esperarHasta(async () => (await pedidosVentana()).length === 1);
    const [p] = (await pedidosVentana()) as unknown as Visto[];
    assert.deepEqual([p!.lider, p!.origen.comprobado], [lider, comprobado], caso);
    assert.doesNotMatch(JSON.stringify(p), /7:8:/, "la etiqueta no sale hacia la ventana");
    await nucleo.llamarLocal("sudo:rechazar", [p!.id], "ventana-e2e", "ventana");
    await tool;
  }
  assert.deepEqual((piezas.registros as { origen: { comprobado: boolean } }[]).map((r) => r.origen.comprobado), [true, true, false, false], "y queda en la auditoría");
});

test("E: sin maquinas-sudo.json el panel está apagado: el pedido no se crea y no hay pendientes", async () => {
  nucleo.ponerSudoPedidos(null, { plataforma: () => "linux" });
  await assert.rejects(llamarHerramienta("pedir_sudo", { comando: "id", motivo: "probar", maquina: "local" }, deps, { PA_JEFE_ID: SID }), /apagado/);
  assert.deepEqual(await pedidosVentana(), []);
});

/** Prende el panel como lo haría la persona: `maquinas-sudo.json` en la casa de prueba, sin inyectar la instancia. */
function prender(t: { after: (f: () => void) => void }, maquinas: object) {
  const archivo = archivoMaquinasSudo();
  assert.ok(archivo.startsWith(casa + path.sep), "la configuración tiene que ser la de prueba");
  const escribir = (m: object) => writeFileSync(archivo, JSON.stringify(m));
  mkdirSync(path.dirname(archivo), { recursive: true });
  escribir(maquinas);
  // La plataforma se fija para que `local` se acepte también en Windows: sólo se pide y se rechaza, no se corre.
  nucleo.ponerSudoPedidos(null, { plataforma: () => "linux" });
  t.after(() => {
    nucleo.ponerSudoPedidos(null);
    rmSync(archivo, { force: true });
  });
  return { escribir, borrar: () => rmSync(archivo) };
}

/** Pide y espera a que aparezca la tarjeta o a que el pedido termine antes (con error o bloqueado): así un fallo no cuelga la prueba. */
async function pedirYVer(maquina: string, comando = "id") {
  const pedido = llamarHerramienta("pedir_sudo", { comando, motivo: "probar", maquina }, deps, { PA_JEFE_ID: SID });
  let termino = false;
  pedido.then(() => (termino = true), () => (termino = true));
  await esperarHasta(async () => termino || (await pedidosVentana()).length === 1);
  return { pedido, pendientes: await pedidosVentana() };
}

test("F: con maquinas-sudo.json el núcleo arma la instancia real: el pedido queda pendiente, la guardia frena y rechazar lo cierra", async (t) => {
  prender(t, { local: {} });

  const frenado = await pedirYVer("local", "rm -rf /");
  assert.deepEqual(frenado.pendientes, [], "un comando bloqueado no crea la tarjeta");
  const texto = await frenado.pedido;
  assert.match(texto, /^estado: bloqueado$/m);
  assert.match(texto, /^motivo: GUARD: /m, "el motivo es el de destructive-guard, no el de una guardia que falló");

  const { pedido, pendientes } = await pedirYVer("local");
  if (!pendientes.length) assert.fail(`el pedido no quedó pendiente: ${await pedido}`);
  assert.equal(pendientes[0]!.comando, "id");
  await nucleo.llamarLocal("sudo:rechazar", [pendientes[0]!.id], "ventana-e2e", "ventana");
  assert.match(await pedido, /^estado: rechazado$/m);
  assert.deepEqual(await pedidosVentana(), []);

  const auditoria = readFileSync(path.join(tmp, "estado", "sudo-auditoria.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as { estado: string; comandoPedido: string });
  assert.deepEqual(auditoria.map((r) => [r.estado, r.comandoPedido]), [["rechazado", "id"]]);
});

test("G: un cambio en maquinas-sudo.json vale sin reiniciar, y al borrarlo no se acepta ninguna máquina", async (t) => {
  const archivo = prender(t, { local: {} });

  const antes = await pedirYVer("servidor");
  assert.deepEqual(antes.pendientes, []);
  assert.match(await antes.pedido, /máquina desconocida: servidor/);

  archivo.escribir({ local: {}, servidor: { host: "servidor.invalid" } });
  const { pedido, pendientes } = await pedirYVer("servidor");
  if (!pendientes.length) assert.fail(`el pedido no quedó pendiente: ${await pedido}`);
  await nucleo.llamarLocal("sudo:rechazar", [pendientes[0]!.id], "ventana-e2e", "ventana");
  assert.match(await pedido, /^estado: rechazado$/m);

  archivo.borrar();
  const despues = await pedirYVer("local");
  assert.deepEqual(despues.pendientes, []);
  assert.match(await despues.pedido, /máquina desconocida: local/);
});
