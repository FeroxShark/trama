// tests/mcp-trama.test.ts: el servidor MCP de Trama (electron/cli/mcp-trama.ts) arrancado de verdad por stdio, con un `pa` de mentira
// (HILOS_PA) y un motor de mentira en el socket local (HILOS_LOCAL); y su registro en la config de cada motor (electron/mcp-trama-registro.ts).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { createInterface } from "node:readline";
import { PassThrough } from "node:stream";
import { after, test } from "node:test";
import { ancestroWorker, atender, HERRAMIENTAS, motorReal, paReal, respuestaConTope, servir, SinRespuesta, TOPE_RESPUESTA, type Deps } from "../electron/cli/mcp-trama.ts";
import { llamadasEnDisco, porClaveUnica, VIGENCIA_LLAMADA_MS } from "../electron/cli/llamada-unica.ts";
import { lanzarAsync } from "../electron/cli/pa/async.ts";
import { prologo, Salida } from "../electron/cli/pa/entorno.ts";
import { encargosRemotos } from "../electron/cli/pa/traspaso.ts";
import { crearOrquestador } from "../electron/orquestador.ts";
import { bloqueCodex, registrarEnAgy, registrarEnClaude, registrarEnCodex, registrarEnOpencode, scriptMcpTrama } from "../electron/mcp-trama-registro.ts";
import { socketMotor } from "../electron/rutas.ts";
import { archivoMaquinasSudo } from "../electron/sudo-habilitado.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = carpetaTemporal("mcp-trama-");
after(() => rmSync(raiz, { recursive: true, force: true }));
const SERVIDOR = path.join(import.meta.dirname, "..", "electron", "cli", "mcp-trama.ts");
const SID = "0b5e8a3c-1d2f-4a6b-9c7d-112233445566";

/** Un `pa` que anota sus argumentos y contesta `--hilos --json` y `--async`. */
function paFalso(): { ruta: string; log: string } {
  const log = path.join(raiz, "pa.log");
  const ruta = path.join(raiz, "pa-falso.js");
  const hilos = [
    { id: "20261101-100000-11", proyecto: "demo", estado: "trabajando", en_cola: false, tarea: "arreglar el menú de ejemplo", modelo: "m1", rama: "pa/demo/x", jefe: "lider-a", jefe_id: SID, inicio: 200 },
    { id: "20261031-090000-22", proyecto: "otro", estado: "listo", en_cola: false, tarea: "migrar la base de prueba", modelo: "m2", rama: null, jefe: null, jefe_id: null, inicio: 100, resultado: "quedó migrada la tabla falsa" },
  ];
  writeFileSync(
    ruta,
    `#!${process.execPath}
const fs = require("node:fs");
const a = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + "\\n");
if (a[0] === "--hilos") { process.stdout.write(JSON.stringify(${JSON.stringify(hilos)})); process.exit(0); }
if (a[1] === "--async") { process.stdout.write("lanzado en " + a[0] + ": id 20261101-120000-33\\n"); process.exit(0); }
process.stderr.write("uso raro\\n"); process.exit(2);
`,
  );
  chmodSync(ruta, 0o755);
  return { ruta, log };
}

/** Arranca el servidor y devuelve cómo pedirle algo (respuestas por id). */
function arrancar(env: NodeJS.ProcessEnv) {
  const p = spawn(process.execPath, [SERVIDOR], { env, stdio: ["pipe", "pipe", "pipe"] });
  const esperando = new Map<number, (r: Record<string, unknown>) => void>();
  const fallar = new Map<number, (e: Error) => void>();
  let err = "";
  p.once("exit", (c) => {
    for (const f of fallar.values()) f(new Error(`el servidor salió con ${c}: ${err}`));
  });
  p.stderr.on("data", (b: Buffer) => (err += b.toString()));
  createInterface({ input: p.stdout }).on("line", (l) => {
    const r = JSON.parse(l);
    esperando.get(r.id)?.(r);
    esperando.delete(r.id);
    fallar.delete(r.id);
  });
  let n = 0;
  const pedir = (method: string, params?: unknown) =>
    new Promise<Record<string, any>>((resolve, reject) => {
      const id = ++n;
      esperando.set(id, resolve);
      fallar.set(id, reject);
      p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });
  const avisar = (method: string) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n");
  const cerrar = () => new Promise<number | null>((r) => (p.once("exit", r), p.stdin.end()));
  return { pedir, avisar, cerrar };
}

test("el servidor arranca por stdio, lista las herramientas y llama estado, buscar, lanzar y mandar (pa y motor de mentira)", async () => {
  const pa = paFalso();
  // El motor de mentira: el `/rpc` del socket local, como electron/remoto.ts.
  const carpeta = path.join(raiz, "local");
  mkdirSync(carpeta, { recursive: true });
  // Config propia: la prueba escribe maquinas-sudo.json y no tiene que prenderle el panel a las demás.
  const env: NodeJS.ProcessEnv = { ...process.env, XDG_CONFIG_HOME: path.join(raiz, "config"), LOCALAPPDATA: path.join(raiz, "local-appdata"), HILOS_PA: pa.ruta, HILOS_LOCAL: carpeta, HILOS_STATE: path.join(raiz, "hilos"), PA_JEFE: "lider-b", PA_JEFE_ID: SID }; // con su id: corrida desde un worker, el mensaje va a su propio líder
  const pedidos: { canal: string; args: unknown[]; cliente: unknown }[] = [];
  const motor = http.createServer((req, res) => {
    let t = "";
    req.on("data", (b) => (t += b));
    req.on("end", () => {
      const { canal, args } = JSON.parse(t);
      pedidos.push({ canal, args, cliente: req.headers["x-trama-cliente"] });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, valor: { sid: args[0].sid, nombre: "lider-a" } }));
    });
  });
  await new Promise<void>((r) => motor.listen(socketMotor(carpeta, env), r));
  const s = arrancar(env);
  try {
    const ini = await s.pedir("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "prueba", version: "0" } });
    assert.equal(ini.result.protocolVersion, "2025-06-18");
    assert.equal(ini.result.serverInfo.name, "trama");
    assert.ok(ini.result.capabilities.tools);
    s.avisar("notifications/initialized");

    const lista = await s.pedir("tools/list");
    assert.deepEqual(lista.result.tools.map((h: { name: string }) => h.name).sort(), ["abrir_lider", "buscar_hilos", "buscar_memoria", "contestar_pregunta", "encargar_orquestador", "estado_workers", "lanzar_worker", "leer_lider", "listar_lideres", "mandar_mensaje"], "pedir_sudo viene apagado");
    mkdirSync(path.dirname(archivoMaquinasSudo(env)), { recursive: true });
    writeFileSync(archivoMaquinasSudo(env), JSON.stringify({ local: {} }));
    assert.ok((await s.pedir("tools/list")).result.tools.some((h: { name: string }) => h.name === "pedir_sudo"), "con maquinas-sudo.json aparece");
    for (const h of lista.result.tools) assert.equal(h.inputSchema.type, "object", h.name);

    const estado = await s.pedir("tools/call", { name: "estado_workers", arguments: {} });
    assert.equal(estado.result.isError, undefined);
    const filas = JSON.parse(estado.result.content[0].text);
    assert.deepEqual(filas.map((f: { id: string }) => f.id), ["20261101-100000-11"], "por defecto sólo los que trabajan");
    assert.equal(filas[0].jefe_id, SID);
    const todos = JSON.parse((await s.pedir("tools/call", { name: "estado_workers", arguments: { todos: true } })).result.content[0].text);
    assert.equal(todos.length, 2);

    const busca = JSON.parse((await s.pedir("tools/call", { name: "buscar_hilos", arguments: { texto: "TABLA falsa" } })).result.content[0].text);
    assert.deepEqual(busca.map((f: { id: string }) => f.id), ["20261031-090000-22"]);

    const lanzar = await s.pedir("tools/call", { name: "lanzar_worker", arguments: { proyecto: "demo", tarea: "-x una tarea con guion", modelo: "claude-x", effort: "high" } });
    assert.equal(lanzar.result.isError, undefined, lanzar.result.content[0].text);
    assert.match(lanzar.result.content[0].text, /id 20261101-120000-33/);
    const malo = await s.pedir("tools/call", { name: "lanzar_worker", arguments: { proyecto: "../fuera", tarea: "t" } });
    assert.equal(malo.result.isError, true);

    const llamadas = readFileSync(pa.log, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.deepEqual(llamadas.at(-1), ["demo", "--async", "-m", "claude-x", "--effort", "high", "--tipo", "codigo-acotado", "--", "-x una tarea con guion"], "la tarea va después de --");
    assert.ok(llamadas.some((a) => a.join(" ") === "--hilos --json --todo"), "buscar mira también lo viejo");

    // Contestarle a un worker que frenó por falta de información: sigue el mismo id, con los MCP de la persona si le faltó Chrome.
    const seguir = await s.pedir("tools/call", { name: "lanzar_worker", arguments: { proyecto: "demo", tarea: "Ya tenés Chrome: seguí", id: "20261112-112822-1495239", mcp: true } });
    assert.equal(seguir.result.isError, undefined, seguir.result.content[0].text);
    assert.deepEqual(JSON.parse(readFileSync(pa.log, "utf8").trim().split("\n").at(-1)!), ["demo", "--async", "--seguir", "--id", "20261112-112822-1495239", "--mcp", "--", "Ya tenés Chrome: seguí"]);
    const idMalo = await s.pedir("tools/call", { name: "lanzar_worker", arguments: { proyecto: "demo", tarea: "t", id: "../x" } });
    assert.equal(idMalo.result.isError, true);

    const mandar = await s.pedir("tools/call", { name: "mandar_mensaje", arguments: { sid: SID, texto: "¿terminaste?" } });
    assert.equal(mandar.result.isError, undefined, mandar.result.content[0].text);
    assert.match(mandar.result.content[0].text, /lider-a/);
    assert.equal(pedidos.length, 1);
    assert.equal(pedidos[0]!.canal, "lider:encolarAgente");
    assert.match(String(pedidos[0]!.cliente), /^[0-9a-f]{16}$/);
    const arg = pedidos[0]!.args[0] as { sid: string; texto: string };
    assert.equal(arg.sid, SID);
    assert.match(arg.texto, /^Mensaje de lider-b \(por el MCP de Trama\):\n\n¿terminaste\?$/);

    const desconocida = await s.pedir("tools/call", { name: "borrar_todo", arguments: {} });
    assert.equal(desconocida.error.code, -32602);
    assert.equal((await s.pedir("metodo/raro")).error.code, -32601);
  } finally {
    assert.equal(await s.cerrar(), 0, "termina limpio al cerrarse stdin");
    motor.close();
  }
});

test("mandar_mensaje sin motor: error claro, no una excepción", async () => {
  const r = await atender(
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "mandar_mensaje", arguments: { sid: SID, texto: "hola" } } },
    { pa: async () => ({ rc: 0, out: "[]", err: "" }), motor: async () => Promise.reject(new Error("Trama no está abierta (no hay un motor escuchando): el mensaje no salió")) },
    {},
  );
  assert.equal((r as any).result.isError, true);
  assert.match((r as any).result.content[0].text, /Trama no está abierta/);
  const malo = await atender({ id: 2, method: "tools/call", params: { name: "mandar_mensaje", arguments: { sid: "20261101-100000-11", texto: "x" } } }, { pa: async () => ({ rc: 0, out: "", err: "" }), motor: async () => null }, {});
  assert.match((malo as any).result.content[0].text, /sid inválido/);
});

const S = { comando: "/opt/node/bin/node", args: ["/opt/trama/app/dist-electron/cli/mcp-trama.js"] };

test("registro en agy: crea, no reescribe si está igual, respeta lo demás y el apagado, y no toca un JSON roto", () => {
  const f = path.join(raiz, "agy", ".gemini", "config", "mcp_config.json");
  assert.equal(registrarEnAgy(f, S), "creado");
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")).mcpServers.trama, { command: S.comando, args: S.args, disabled: false });
  assert.equal(registrarEnAgy(f, S), "igual");
  const j = JSON.parse(readFileSync(f, "utf8"));
  j.mcpServers.otro = { command: "x" };
  j.mcpServers.trama.disabled = true;
  writeFileSync(f, JSON.stringify(j));
  assert.equal(registrarEnAgy(f, { ...S, args: ["/otra/mcp-trama.js"] }), "actualizado");
  const k = JSON.parse(readFileSync(f, "utf8"));
  assert.deepEqual(k.mcpServers.otro, { command: "x" });
  assert.equal(k.mcpServers.trama.disabled, true, "apagado a mano sigue apagado");
  writeFileSync(f, "{ roto");
  assert.equal(registrarEnAgy(f, S), "respetado");
  assert.equal(readFileSync(f, "utf8"), "{ roto");
});

test("registro en codex: agrega la tabla al final, la reemplaza sin tocar el resto y escribe a través del enlace", () => {
  const real = path.join(raiz, "codex-real", "config.toml");
  mkdirSync(path.dirname(real), { recursive: true });
  writeFileSync(real, 'model = "x"\n\n[mcp_servers.otro]\ncommand = "y"\n');
  const home = path.join(raiz, "codex-cuenta");
  mkdirSync(home, { recursive: true });
  // En Windows un enlace a un archivo pide permisos de administrador: ahí se escribe directo.
  const f = process.platform === "win32" ? real : path.join(home, "config.toml");
  if (f !== real) symlinkSync(real, f);
  assert.equal(registrarEnCodex(f, S), "creado");
  assert.equal(readFileSync(real, "utf8"), `model = "x"\n\n[mcp_servers.otro]\ncommand = "y"\n\n${bloqueCodex(S)}`);
  assert.equal(registrarEnCodex(f, S), "igual");
  writeFileSync(real, `[mcp_servers.trama]\ncommand = "viejo"\nenabled = false\n\n[tui]\nx = 1\n`);
  assert.equal(registrarEnCodex(f, S), "actualizado");
  assert.equal(readFileSync(real, "utf8"), `${bloqueCodex(S)}enabled = false\n\n[tui]\nx = 1\n`);
  assert.match(bloqueCodex({ comando: "C:\\n\\node.exe", args: ["a"] }), /command = "C:\\\\n\\\\node.exe"/, "las barras de Windows van escapadas");
});

test("registro en opencode: la sección mcp de opencode.json; un opencode.jsonc no se toca", () => {
  const d = path.join(raiz, "oc", "opencode");
  assert.equal(registrarEnOpencode(d, S), "creado");
  const j = JSON.parse(readFileSync(path.join(d, "opencode.json"), "utf8"));
  assert.deepEqual(j.mcp.trama, { type: "local", command: [S.comando, ...S.args], enabled: true });
  assert.equal(registrarEnOpencode(d, S), "igual");
  const d2 = path.join(raiz, "oc2", "opencode");
  mkdirSync(d2, { recursive: true });
  writeFileSync(path.join(d2, "opencode.jsonc"), "// mío\n{}");
  assert.equal(registrarEnOpencode(d2, S), "respetado");
});

test("registro en Claude: con claude mcp add-json de usuario, y nada si ya está igual", async () => {
  const f = path.join(raiz, "claude", ".claude.json");
  mkdirSync(path.dirname(f), { recursive: true });
  const corridas: string[][] = [];
  const correr = async (a: string[]) => (corridas.push(a), 0);
  assert.equal(await registrarEnClaude(f, S, correr), "creado");
  assert.deepEqual(corridas, [["mcp", "add-json", "--scope", "user", "trama", JSON.stringify({ type: "stdio", command: S.comando, args: S.args })]]);
  writeFileSync(f, JSON.stringify({ mcpServers: { trama: { type: "stdio", command: S.comando, args: S.args } } }));
  corridas.length = 0;
  assert.equal(await registrarEnClaude(f, S, correr), "igual");
  assert.equal(corridas.length, 0);
  assert.equal(await registrarEnClaude(f, { ...S, args: ["/otra.js"] }, correr), "actualizado");
  assert.deepEqual(corridas[0], ["mcp", "remove", "--scope", "user", "trama"]);
});

test("el script se encuentra al lado (el .ts en las fuentes) y nunca dentro de un asar", () => {
  assert.equal(scriptMcpTrama(path.dirname(SERVIDOR)), SERVIDOR);
  assert.equal(scriptMcpTrama(path.join(raiz, "no-hay")), null);
});

test("lanzar_worker: preset y advisor llegan a pa; un advisor fuera de la lista da error", async () => {
  const llamadas: string[][] = [];
  const d = { pa: async (a: string[]) => (llamadas.push(a), { rc: 0, out: "ok", err: "" }), motor: async () => null };
  const bien = (await atender({ id: 1, method: "tools/call", params: { name: "lanzar_worker", arguments: { proyecto: "demo", tarea: "t", preset: "codigo", advisor: "opus" } } }, d, {})) as any;
  assert.equal(bien.result.isError, undefined, bien.result.content[0].text);
  assert.deepEqual(llamadas.at(-1), ["demo", "--async", "--preset", "codigo", "--advisor", "opus", "--tipo", "codigo-acotado", "--", "t"]);
  const malo = (await atender({ id: 2, method: "tools/call", params: { name: "lanzar_worker", arguments: { proyecto: "demo", tarea: "t", advisor: "invalido" } } }, d, {})) as any;
  assert.equal(malo.result.isError, true);
  assert.match(malo.result.content[0].text, /advisor inválido/);
});

test("lanzar_worker: web y mcp llegan a pa sólo con true", async () => {
  const llamadas: string[][] = [];
  const d = { pa: async (a: string[]) => (llamadas.push(a), { rc: 0, out: "ok", err: "" }), motor: async () => null };
  const con = async (x: object) => (await atender({ id: 1, method: "tools/call", params: { name: "lanzar_worker", arguments: { proyecto: "demo", tarea: "t", tipo: "debug", ...x } } }, d, {}), llamadas.at(-1));
  assert.deepEqual(await con({ web: true }), ["demo", "--async", "--web", "--tipo", "debug", "--", "t"]);
  assert.deepEqual(await con({ web: true, mcp: true }), ["demo", "--async", "--mcp", "--web", "--tipo", "debug", "--", "t"]);
  assert.deepEqual(await con({ web: "true" }), ["demo", "--async", "--tipo", "debug", "--", "t"]);
});

test("lanzar_worker: el proyecto puede ser el nombre del registry con espacios; rutas y comandos siguen fuera", async () => {
  const llamadas: string[][] = [];
  const d = { pa: async (a: string[]) => (llamadas.push(a), { rc: 0, out: "ok", err: "" }), motor: async () => null };
  const bien = (await atender({ id: 1, method: "tools/call", params: { name: "lanzar_worker", arguments: { proyecto: "Bootstrap NAS", tarea: "t" } } }, d, {})) as any;
  assert.equal(bien.result.isError, undefined, bien.result.content[0].text);
  assert.equal(llamadas.at(-1)![0], "Bootstrap NAS");
  for (const proyecto of ["Diseño web", "Índice", ".dotfiles"]) {
    const r = (await atender({ id: 1, method: "tools/call", params: { name: "lanzar_worker", arguments: { proyecto, tarea: "t" } } }, d, {})) as any;
    assert.equal(r.result.isError, undefined, r.result.content[0].text);
    assert.equal(llamadas.at(-1)![0], proyecto);
  }
  for (const proyecto of ["../x", "a/b", "x;rm", "..", "-Índice", 'Dise"ño', "Diseño\nweb"]) {
    const malo = (await atender({ id: 2, method: "tools/call", params: { name: "lanzar_worker", arguments: { proyecto, tarea: "t" } } }, d, {})) as any;
    assert.equal(malo.result.isError, true, proyecto);
    assert.match(malo.result.content[0].text, /proyecto inválido/);
  }
});

test("encargar_orquestador: llama al motor con el encargo completo y valida proyecto, objetivo e id", async () => {
  const pedidos: { canal: string; args: unknown[] }[] = [];
  const d = {
    pa: async () => ({ rc: 0, out: "", err: "" }),
    motor: async (canal: string, args: unknown[]) => (pedidos.push({ canal, args }), "encargo orq-1 encolado"),
  };
  const r = (await atender({ id: 1, method: "tools/call", params: { name: "encargar_orquestador", arguments: {
    proyecto: "demo", objetivo: "dejar lista la migración", restricciones: ["no tocar main", "  ", "  sin push  "], verificacion: "npm test", id: "20261120-101010-7", decision: "sí, adelante",
  } } }, d, { PA_JEFE_ID: SID })) as any;
  assert.equal(r.result.isError, undefined, r.result.content[0].text);
  assert.equal(r.result.content[0].text, "Encargo 20261120-101010-7: encargo orq-1 encolado");
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0]!.canal, "orquestador:encargar");
  const { clave, ...encargo } = pedidos[0]!.args[0] as Record<string, unknown>;
  assert.match(String(clave), /^orq-\d+-[0-9a-f]{8}$/);
  assert.deepEqual(encargo, {
    proyecto: "demo", objetivo: "dejar lista la migración", restricciones: ["no tocar main", "sin push"], verificacion: "npm test",
    id: "20261120-101010-7", decision: "sí, adelante", lider_sid: SID,
  });
  for (const [args, re] of [
    [{ proyecto: "../fuera", objetivo: "x" }, /proyecto inválido/],
    [{ proyecto: "demo" }, /falta el objetivo/],
    [{ proyecto: "demo", objetivo: "x", id: "../x" }, /id inválido/],
  ] as const) {
    const e = (await atender({ id: 2, method: "tools/call", params: { name: "encargar_orquestador", arguments: args } }, d, {})) as any;
    assert.equal(e.result.isError, true);
    assert.match(e.result.content[0].text, re);
  }
  assert.equal(pedidos.length, 1, "los errores no llegan al motor");
});

test("encargar_orquestador: devuelve siempre el id de lo que creó, conteste lo que conteste el motor", async () => {
  for (const contesta of [undefined, null, { ok: true }, { estado: "listo", workers: ["w1"] }, { id: "orq-del-motor", estado: "listo" }]) {
    let clave = "";
    const d = { pa: async () => ({ rc: 0, out: "", err: "" }), motor: async (_c: string, args: unknown[]) => ((clave = (args[0] as { clave: string }).clave), contesta) };
    const r = (await atender({ id: 1, method: "tools/call", params: { name: "encargar_orquestador", arguments: { proyecto: "demo", objetivo: "x" } } }, d, {})) as any;
    const dicho = JSON.parse(r.result.content[0].text);
    assert.equal(dicho.id, (contesta as { id?: string } | null | undefined)?.id ?? clave, JSON.stringify(contesta));
    if (contesta && "workers" in contesta) assert.deepEqual(dicho.workers, ["w1"], "lo demás sigue igual");
  }
});

test("estado_workers y buscar_hilos: JSON sin sangría y tope total; al cortar dice cuántas filas quedaron afuera (CTX-7)", () => {
  const fila = (i: number) => ({ id: `20261101-100000-${i}`, tarea: "x".repeat(240), resultado: "r".repeat(400) });
  const pocas = respuestaConTope([fila(1), fila(2)], "pedí menos");
  assert.equal(pocas, JSON.stringify([fila(1), fila(2)]), "sin sangría");
  assert.doesNotMatch(pocas, /\n/);
  const muchas = Array.from({ length: 60 }, (_, i) => fila(i));
  const cortado = respuestaConTope(muchas, "pedí menos con `limite`");
  assert.ok(cortado.length <= TOPE_RESPUESTA, `pesa ${cortado.length}`);
  const [json, aviso] = cortado.split("\n");
  const quedan = JSON.parse(json).length;
  assert.ok(quedan > 0 && quedan < 60);
  assert.match(aviso, new RegExp(`${60 - quedan} filas más quedaron afuera`));
  assert.match(aviso, /`limite`/);
  assert.equal(JSON.parse(json)[0].id, muchas[0].id, "quedan las primeras (las más nuevas)");
});

// Pedido 12 (workers en otra máquina): `maquina` sale por el canal interno del motor propio; sin TRAMA_WORKERS_REMOTOS=1 no sale nada.
const PRENDIDO = { TRAMA_WORKERS_REMOTOS: "1", PA_JEFE_ID: SID };
const CORR = "20261212-100000-7";
const encargo = { maquina: "pc", pedido: "9f1c2d3e-0000-4000-8000-000000000001", proyecto: "demo", jefe_id: SID, corrida: CORR, estado: "confirmacion-pendiente", actualizado: 5 };
type Llamada = [string, unknown[]];
const llamada = (name: string, arguments_: Record<string, unknown>) => ({ id: 1, method: "tools/call", params: { name, arguments: arguments_ } });
const sinPa = async () => {
  throw new Error("no debe correr pa para una máquina remota");
};

test("lanzar_worker con maquina sin TRAMA_WORKERS_REMOTOS=1: error claro, sin pa ni motor", async () => {
  const llamadas: Llamada[] = [];
  const d = { pa: async () => ({ rc: 0, out: "", err: "" }), motor: async (c: string, a: unknown[]) => (llamadas.push([c, a]), null) };
  const r = (await atender(llamada("lanzar_worker", { proyecto: "demo", tarea: "t", maquina: "pc" }), d, { PA_JEFE_ID: SID })) as any;
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /TRAMA_WORKERS_REMOTOS=1/);
  assert.equal(llamadas.length, 0);
});

test("lanzar_worker con maquina: el encargo va al motor con el líder; con id sigue ese worker en la PC (respuesta a un FALTA)", async () => {
  const llamadas: Llamada[] = [];
  const d = {
    pa: sinPa,
    motor: async (c: string, a: unknown[]) => (llamadas.push([c, a]), { ok: true, valor: encargo }),
  };
  const r = (await atender(llamada("lanzar_worker", { proyecto: "demo", tarea: "Ya tenés Chrome: seguí", maquina: "pc", id: CORR, modelo: "m1" }), d, PRENDIDO)) as any;
  assert.equal(r.result.isError, undefined, r.result.content[0].text);
  assert.match(r.result.content[0].text, new RegExp(`pc.*${CORR}`));
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0]![0], "workers:entreMaquinas");
  const idPedido = (llamadas[0]![1][0] as { pedido: { id: string } }).pedido.id;
  assert.match(idPedido, /^[0-9a-f-]{36}$/);
  assert.deepEqual(llamadas[0]![1], [{ op: "enviar", maquina: "pc", pedido: { id: idPedido, proyecto: "demo", tarea: "Ya tenés Chrome: seguí", jefe: { sid: SID }, modelo: "m1", seguir: CORR } }]);

  const rechazo = (await atender(llamada("lanzar_worker", { proyecto: "demo", tarea: "t", maquina: "pc", preset: "codigo" }), d, PRENDIDO)) as any;
  assert.equal(rechazo.result.isError, true, "con maquina sólo viajan tarea, modelo, effort e id");
  for (const k of ["web", "mcp"]) {
    const x = (await atender(llamada("lanzar_worker", { proyecto: "demo", tarea: "t", maquina: "pc", [k]: true }), d, PRENDIDO)) as any;
    assert.equal(x.result.isError, true, k);
    assert.match(x.result.content[0].text, new RegExp(`con maquina no van ${k}:`));
  }
  assert.equal(llamadas.length, 1, "lo rechazado no sale");
  const casaVacia = path.join(raiz, "casa-sin-sesion");
  mkdirSync(casaVacia, { recursive: true });
  const sinLider = (await atender(llamada("lanzar_worker", { proyecto: "demo", tarea: "t", maquina: "pc" }), d, { TRAMA_WORKERS_REMOTOS: "1", HOME: casaVacia })) as any;
  assert.equal(sinLider.result.isError, true, "sin PA_JEFE_ID ni sesión de arriba no hay líder que lo pida");
  assert.match(sinLider.result.content[0].text, /falta el líder/);
  const no = (await atender(llamada("lanzar_worker", { proyecto: "demo", tarea: "t", maquina: "pc" }), { pa: sinPa, motor: async () => ({ ok: false, motivo: "no-es-lider" }) }, PRENDIDO)) as any;
  assert.equal(no.result.isError, true);
  assert.match(no.result.content[0].text, /no-es-lider/);
});

// El líder lanzado por Trama no tiene PA_JEFE_ID: el id sale de la sesión de Claude que está arriba (~/.claude/sessions/<ppid>.json, como `pa`).
// Se simula con un HOME temporal y un archivo para el ppid de este proceso; nunca toca la sesión real.
test("lanzar_worker y estado_workers con maquina sin PA_JEFE_ID: toman el id de la sesión de arriba", async () => {
  const casa = path.join(raiz, "casa-con-sesion");
  mkdirSync(path.join(casa, ".claude", "sessions"), { recursive: true });
  writeFileSync(path.join(casa, ".claude", "sessions", `${process.ppid}.json`), JSON.stringify({ sessionId: SID, name: "lider" }));
  const env = { TRAMA_WORKERS_REMOTOS: "1", HOME: casa };
  const llamadas: Llamada[] = [];
  const d = { pa: sinPa, motor: async (c: string, a: unknown[]) => (llamadas.push([c, a]), { ok: true, valor: { ...encargo, corrida: CORR } }) };
  const lanza = (await atender(llamada("lanzar_worker", { proyecto: "demo", tarea: "t", maquina: "pc" }), d, env)) as any;
  assert.notEqual(lanza.result.isError, true, lanza.result.content?.[0]?.text);
  const idPedido = (llamadas[0]![1][0] as { pedido: { id: string } }).pedido.id;
  assert.deepEqual(llamadas[0]![1], [{ op: "enviar", maquina: "pc", pedido: { id: idPedido, proyecto: "demo", tarea: "t", jefe: { sid: SID } } }]);
  await atender(llamada("estado_workers", { maquina: "pc" }), { pa: sinPa, motor: async (c: string, a: unknown[]) => (llamadas.push([c, a]), { ok: true, valor: [] }) }, env);
  assert.deepEqual(llamadas.at(-1)![1], [{ op: "encargos", jefe: SID }]);
});

test("estado_workers con maquina: con id muestra lo guardado aunque la PC esté caída; sin id lista los encargos de este líder", async () => {
  const llamadas: Llamada[] = [];
  const d = {
    pa: sinPa,
    motor: async (c: string, a: unknown[]) => {
      llamadas.push([c, a]);
      const o = a[0] as { op: string };
      return o.op === "estado" ? { ok: true, valor: encargo } : { ok: true, valor: [encargo, { ...encargo, maquina: "otra", corrida: "" }] };
    },
  };
  const uno = (await atender(llamada("estado_workers", { maquina: "pc", id: encargo.pedido }), d, PRENDIDO)) as any;
  assert.equal(uno.result.isError, undefined, uno.result.content[0].text);
  assert.match(uno.result.content[0].text, /confirmacion-pendiente/);
  assert.deepEqual(llamadas[0]![1], [{ op: "estado", maquina: "pc", pedido: encargo.pedido }]);
  const todos = (await atender(llamada("estado_workers", { maquina: "pc" }), d, PRENDIDO)) as any;
  const filas = JSON.parse(todos.result.content[0].text);
  assert.deepEqual(filas.map((f: { maquina: string }) => f.maquina), ["pc"], "sólo las de esa máquina");
  assert.deepEqual(llamadas.at(-1)![1], [{ op: "encargos", jefe: SID }]);
  const apagado = (await atender(llamada("estado_workers", { maquina: "pc" }), { pa: sinPa, motor: sinPa }, {})) as any;
  assert.equal(apagado.result.isError, true);
});

test("traspaso: los encargos remotos salen con su id; sin Trama abierta lo dice y no tira", async () => {
  const bien = await encargosRemotos(SID, async () => ({ ok: true, valor: [encargo] }));
  assert.match(bien.join("\n"), new RegExp(`en pc · demo · id ${CORR}`));
  const sin = await encargosRemotos(SID, async () => {
    throw new Error("Trama no está abierta (no hay un motor escuchando): el mensaje no salió");
  });
  assert.match(sin.join("\n"), /no se pueden ver ahora/);
});

/** Corre una herramienta contra un motor de mentira y devuelve su texto, si falló y lo que se le pidió al motor. */
async function herramienta(name: string, arguments_: Record<string, unknown>, motor: (c: string, a: unknown[]) => unknown, env: Record<string, string> = {}) {
  const pedidos: Llamada[] = [];
  const r = (await atender(llamada(name, arguments_), { pa: sinPa, motor: async (c, a) => (pedidos.push([c, a]), motor(c, a)) }, env)) as any;
  return { texto: r.result.content[0].text as string, fallo: r.result.isError === true, pedidos };
}
/** Lo pedido sin la clave de la llamada (un uuid nuevo cada vez). */
const sinClave = (l: Llamada[]) =>
  l.map(([c, [x]]) => {
    const { clave, ...resto } = x as { clave: string };
    assert.match(clave, /^[0-9a-f-]{36}$/);
    return [c, [resto]];
  });
const cerrado = () => {
  throw new Error("Trama no está abierta (no hay un motor escuchando): el mensaje no salió");
};

test("listar_lideres: pide al motor y devuelve las filas; sin Trama abierta falla con el motivo", async () => {
  const fila = { sid: SID, nombre: "Líder demo", estado: "inactivo" };
  const r = await herramienta("listar_lideres", { proyecto: "demo", todos: true }, () => [fila]);
  assert.deepEqual(r.pedidos, [["lider:listarAgente", [{ proyecto: "demo", todos: true }]]]);
  assert.deepEqual(JSON.parse(r.texto), [fila]);
  const mal = await herramienta("listar_lideres", {}, cerrado);
  assert.equal(mal.fallo, true);
  assert.match(mal.texto, /Trama no está abierta/);
});

test("leer_lider: pide al motor por sid o nombre; sin líder o con el motivo del motor, falla", async () => {
  const r = await herramienta("leer_lider", { lider: "canto", n: 3 }, () => ({ sid: SID, mensajes: [] }));
  assert.deepEqual(r.pedidos, [["lider:leerAgente", [{ lider: "canto", n: 3 }]]]);
  assert.equal(JSON.parse(r.texto).sid, SID);
  assert.equal((await herramienta("leer_lider", {}, () => null)).pedidos.length, 0);
  const mal = await herramienta("leer_lider", { lider: "x" }, () => {
    throw new Error("ningún líder se llama «x»");
  });
  assert.equal(mal.fallo, true);
  assert.match(mal.texto, /ningún líder/);
});

test("mandar_mensaje por nombre: el motor lo resuelve y el texto lleva el rótulo; ambiguo no manda y lista; sid y lider juntos fallan", async () => {
  const r = await herramienta("mandar_mensaje", { lider: "canto", texto: "hola" }, () => ({ sid: SID, nombre: "Canto Estudio" }), { PA_JEFE: "puente" });
  assert.deepEqual(sinClave(r.pedidos), [["lider:encolarAgente", [{ lider: "canto", texto: "Mensaje de puente (por el MCP de Trama):\n\nhola", de: { nombre: "puente" } }]]]);
  assert.match(r.texto, /Canto Estudio/);
  const varios = await herramienta("mandar_mensaje", { lider: "canto", texto: "hola" }, () => {
    throw new Error("«canto» es ambiguo, usá el sid:\n- «Canto A»");
  });
  assert.equal(varios.fallo, true);
  assert.match(varios.texto, /ambiguo[\s\S]*Canto A/);
  const dos = await herramienta("mandar_mensaje", { sid: SID, lider: "canto", texto: "x" }, () => null);
  assert.equal(dos.fallo, true);
  assert.equal(dos.pedidos.length, 0);
});

test("abrir_lider: manda al motor el mensaje con rótulo y devuelve el sid; sin datos, con permisos o sin Trama falla", async () => {
  const args = { proyecto: "demo", modelo: "claude-sonnet-5-5", mensaje: "arrancá", nombre: "Demo" };
  const r = await herramienta("abrir_lider", args, () => ({ sid: SID }), { PA_JEFE: "puente" });
  assert.deepEqual(sinClave(r.pedidos), [["lider:abrirAgente", [{ proyecto: "demo", modelo: "claude-sonnet-5-5", mensaje: "Mensaje de puente (por el MCP de Trama):\n\narrancá", de: { nombre: "puente" }, nombre: "Demo" }]]]);
  assert.equal(JSON.parse(r.texto).sid, SID);
  for (const [a, re] of [[{ ...args, mensaje: " " }, /falta el mensaje/], [{ ...args, modelo: "" }, /faltan/], [{ ...args, modo: "bypassPermissions" }, /nunca en bypass/]] as const) {
    const m = await herramienta("abrir_lider", a, () => ({ sid: SID }));
    assert.equal(m.fallo, true);
    assert.match(m.texto, re);
    assert.equal(m.pedidos.length, 0);
  }
  assert.match((await herramienta("abrir_lider", args, cerrado)).texto, /Trama no está abierta/);
});

test("abrir_lider: un worker de pa no puede, por su entorno o por el de un proceso de arriba", async () => {
  const args = { proyecto: "demo", modelo: "claude-sonnet-5-5", mensaje: "x" };
  const porEntorno = await herramienta("abrir_lider", args, () => ({ sid: SID }), { PA_WORKER: "1" });
  assert.match(porEntorno.texto, /un worker de pa no puede/);
  assert.equal(porEntorno.pedidos.length, 0);
  const d = { pa: sinPa, motor: async () => assert.fail("no llega al motor"), ancestroWorker: () => true };
  assert.match(((await atender(llamada("abrir_lider", args), d, {})) as any).result.content[0].text, /un worker de pa no puede/);
  // `/proc` de mentira: 30 (el CLI) → 20 (con PA_WORKER) → 1.
  const proc = path.join(raiz, "proc");
  for (const [pid, padre, env] of [[30, 20, "A=1\0"], [20, 1, "PA_WORKER=1\0"], [40, 1, "PA_WORKER=0\0"]] as const) {
    mkdirSync(path.join(proc, String(pid)), { recursive: true });
    writeFileSync(path.join(proc, String(pid), "environ"), env);
    writeFileSync(path.join(proc, String(pid), "stat"), `${pid} (un (nombre)) S ${padre} 0`);
  }
  assert.equal(ancestroWorker(30, proc), true);
  assert.equal(ancestroWorker(40, proc), false);
  // En Windows no hay `/proc`: de quién es el worker le llega al MCP sólo por acá.
  for (const v of ["PA_WORKER", "PA_JEFE", "PA_JEFE_ID", "PA_CORRIDA", "PA_PROYECTO", "TRAMA_LIDER_ETIQUETA"]) assert.match(bloqueCodex(S), new RegExp(`env_vars = \\[[^\\]]*"${v}"`));
});

test("pedir_sudo: un worker no puede, ni por su entorno ni por un proceso de arriba; no llama al motor", async () => {
  let llamados = 0;
  const motor = async () => (llamados++, null);
  const args = { comando: "ls", motivo: "mirar", maquina: "local" };
  const porProceso = (await atender({ id: 1, method: "tools/call", params: { name: "pedir_sudo", arguments: args } }, { pa: async () => ({ rc: 0, out: "", err: "" }), motor, ancestroWorker: () => true }, { PA_JEFE_ID: SID })) as any;
  assert.equal(porProceso.result.isError, true);
  assert.match(porProceso.result.content[0].text, /un worker de pa no puede pedir sudo/);
  const porEntorno = (await atender({ id: 2, method: "tools/call", params: { name: "pedir_sudo", arguments: args } }, { pa: async () => ({ rc: 0, out: "", err: "" }), motor }, { PA_JEFE_ID: SID, PA_WORKER: "1" })) as any;
  assert.equal(porEntorno.result.isError, true);
  assert.match(porEntorno.result.content[0].text, /un worker de pa no puede pedir sudo/);
  assert.equal(llamados, 0);
});

test("pedir_sudo: un líder manda a sudo:pedir el JSON correcto, con 15 min de espera, y devuelve el resultado recortado", async () => {
  let canal = "";
  let pedido: any = null;
  let espera = 0;
  const d = {
    pa: async () => ({ rc: 0, out: "", err: "" }),
    motor: async (c: string, a: unknown[], ms?: number) => {
      canal = c;
      pedido = (a as unknown[])[0];
      espera = ms ?? 0;
      return { estado: "ejecutado", comando: "apt-get update -y", editado: true, codigo: 0, salida: "x".repeat(9000) };
    },
  };
  const r = (await atender({ id: 3, method: "tools/call", params: { name: "pedir_sudo", arguments: { comando: "apt-get update", motivo: "actualizar la lista", maquina: "servidor" } } }, d, { PA_JEFE_ID: SID, TRAMA_LIDER_ETIQUETA: "1:2:abc" })) as any;
  assert.equal(canal, "sudo:pedir");
  assert.deepEqual(pedido, { lider: SID, comando: "apt-get update", motivo: "actualizar la lista", maquina: "servidor", etiqueta: "1:2:abc" });
  assert.doesNotMatch(JSON.stringify(r), /1:2:abc/, "la etiqueta no vuelve al modelo");
  assert.equal(espera, 15 * 60_000);
  const texto = r.result.content[0].text as string;
  assert.match(texto, /^estado: ejecutado\ncomando: apt-get update -y \(el dueño lo editó\)\ncódigo: 0\nsalida:\n/);
  assert.ok(texto.includes("x".repeat(8000)) && !texto.includes("x".repeat(8001)));
  assert.match(texto, /salida recortada/);
});

test("pedir_sudo: rechazado sin código ni salida dice el estado; datos malos no llegan al motor", async () => {
  const rechazo = { motor: async () => ({ estado: "rechazado" }), pa: async () => ({ rc: 0, out: "", err: "" }) };
  const bien = (await atender({ id: 4, method: "tools/call", params: { name: "pedir_sudo", arguments: { comando: "rm -rf /", motivo: "x", maquina: "local" } } }, rechazo, { PA_JEFE_ID: SID })) as any;
  assert.equal(bien.result.content[0].text, "estado: rechazado\ncomando: rm -rf /");
  const bloqueo = { motor: async () => ({ estado: "bloqueado", motivo: "comando destructivo" }), pa: async () => ({ rc: 0, out: "", err: "" }) };
  const trabado = (await atender({ id: 6, method: "tools/call", params: { name: "pedir_sudo", arguments: { comando: "rm -rf /", motivo: "x", maquina: "local" } } }, bloqueo, { PA_JEFE_ID: SID })) as any;
  assert.equal(trabado.result.content[0].text, "estado: bloqueado\ncomando: rm -rf /\nmotivo: comando destructivo");
  let llamados = 0;
  const cuenta = { pa: async () => ({ rc: 0, out: "", err: "" }), motor: async () => (llamados++, null) };
  const malos = [
    [{ comando: "ls", motivo: "x", maquina: "nube" }, { PA_JEFE_ID: SID }, /maquina inválida/],
    [{ comando: "ls", motivo: "linea1\nlinea2", maquina: "local" }, { PA_JEFE_ID: SID }, /una sola línea/],
    [{ comando: "  ", motivo: "x", maquina: "local" }, { PA_JEFE_ID: SID }, /falta el comando/],
    [{ comando: "ls", motivo: "x", maquina: "local" }, {}, /falta el líder/],
  ] as const;
  for (const [arguments_, env, patron] of malos) {
    const r = (await atender({ id: 5, method: "tools/call", params: { name: "pedir_sudo", arguments: arguments_ } }, cuenta, env as Record<string, string>)) as any;
    assert.equal(r.result.isError, true);
    assert.match(r.result.content[0].text, patron);
  }
  assert.equal(llamados, 0);
});

test("ninguna herramienta permite aprobar ni meter una clave o contraseña; pedir_sudo no acepta campos extra", () => {
  // Nombres y campos de cada herramienta (en todo el esquema, anidados incluidos): nada de aprobar ni de clave.
  const campos = (x: unknown): string[] => (x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => (k === "properties" && v && typeof v === "object" ? [...Object.keys(v), ...Object.values(v).flatMap(campos)] : campos(v))) : []);
  for (const h of HERRAMIENTAS) {
    assert.doesNotMatch([h.name, ...campos(h.inputSchema)].join(" "), /aprob|clave|contrase|password|passwd|secret|token/i, h.name);
  }
  const sudoTodo = JSON.stringify(HERRAMIENTAS.find((h) => h.name === "pedir_sudo"));
  assert.doesNotMatch(sudoTodo, /aprob|clave|contrase|password/i);
  const sudo = HERRAMIENTAS.find((h) => h.name === "pedir_sudo")!;
  assert.equal((sudo.inputSchema as { additionalProperties?: boolean }).additionalProperties, false);
});

// ---------------------------------------------------------------- reintentar no crea dos cosas (tablero #3071)

let nCaja = 0;
const nuevasLlamadas = (ahora?: () => number) => llamadasEnDisco(path.join(raiz, `llamadas-${++nCaja}`), ahora);
const LIDER = { PA_JEFE_ID: SID };
/** Llama a una herramienta y devuelve el texto y si falló. */
async function usar(d: Deps, name: string, arguments_: Record<string, unknown>, env: Record<string, string> = LIDER) {
  const r = (await atender(llamada(name, arguments_), d, env)) as any;
  return { texto: r.result.content[0].text as string, fallo: r.result.isError === true };
}

test("encargar_orquestador: la herramienta corta por tiempo, se reintenta y queda un solo encargo (socket y orquestador de verdad)", async () => {
  const base = path.join(raiz, "corte-orq");
  const local = path.join(base, "local");
  mkdirSync(local, { recursive: true });
  let soltar = () => {};
  const modelo = new Promise<void>((r) => (soltar = r));
  const lanzados: string[] = [];
  const orq = crearOrquestador({
    estadoDir: base,
    carpetaProyecto: async () => base,
    correrModelo: async (p) => (await modelo, `VEREDICTO: EJECUTAR\nRESUMEN: va\n\`\`\`json\n{"workers":[{"tarea":"${p.prompt.includes("otro objetivo") ? "B" : "A"}","tipo":"debug"}]}\n\`\`\``),
    lanzarWorker: async (w) => (lanzados.push(w.tarea), `20261221-100000-${lanzados.length}`),
  });
  const env: NodeJS.ProcessEnv = { ...process.env, HILOS_LOCAL: local };
  const motor = http.createServer((req, res) => {
    let t = "";
    req.on("data", (b) => (t += b));
    req.on("end", () => {
      const { canal, args } = JSON.parse(t);
      assert.equal(canal, "orquestador:encargar");
      void orq.encargar(args[0]).then((valor) => res.end(JSON.stringify({ ok: true, valor })), (e) => res.end(JSON.stringify({ ok: false, error: e.message })));
    });
  });
  await new Promise<void>((r) => motor.listen(socketMotor(local, env), r));
  const real = motorReal(env);
  const d: Deps = { pa: sinPa, motor: (c, a) => real(c, a, 1500), llamadas: nuevasLlamadas() };
  const X = { proyecto: "demo", objetivo: "arreglar el aviso" };
  try {
    const corte = await usar(d, "encargar_orquestador", X);
    assert.equal(corte.fallo, true);
    const id = /puede haber quedado creado con el id (orq-[\w-]+)/.exec(corte.texto)?.[1];
    assert.ok(id, corte.texto);
    assert.deepEqual(orq.listar().map((e) => e.id), [id], "el id del mensaje es el del encargo creado");

    const reintento = await usar(d, "encargar_orquestador", X);
    assert.equal(reintento.fallo, false, reintento.texto);
    assert.match(reintento.texto, new RegExp(`${id} ya estaba creado y sigue trabajando`));
    assert.equal(orq.listar().length, 1, "el reintento no crea otro");

    const listo = new Promise<void>((r) => orq.alCambiar((l) => l.every((e) => e.estado === "listo") && r()));
    soltar();
    await listo;
    const final = JSON.parse((await usar(d, "encargar_orquestador", X)).texto);
    assert.deepEqual([final.id, final.estado, final.workers.length], [id, "listo", 1]);
    assert.deepEqual(lanzados, ["A"], "un solo worker");

    // Otro encargo es otro; y el mismo, pedido de nuevo después de haber recibido el resultado, también.
    await usar(d, "encargar_orquestador", { ...X, objetivo: "otro objetivo" });
    await usar(d, "encargar_orquestador", X);
    assert.equal(new Set(orq.listar().map((e) => e.id)).size, 3);
    assert.deepEqual(lanzados, ["A", "B", "A"]);
  } finally {
    motor.closeAllConnections();
    motor.close();
  }
});

/** Un `pa --async` que lanza de verdad (`lanzarAsync`) un hijo falso, sin TRAMA_WORKERS_REMOTOS; `corta` lo deja sin respuesta. */
function paQueLanza() {
  const base = path.join(raiz, `lanza-${++nCaja}`);
  const dir = path.join(base, "estado", "demo");
  mkdirSync(dir, { recursive: true });
  const ids: string[] = [];
  const modo = { corta: false, antes: false };
  const pa: Deps["pa"] = async (args, _ms, extra) => {
    if (modo.antes) return { rc: 1, out: "", err: "", corto: true };
    let out = "";
    const p = prologo([], { HOME: base, USERPROFILE: base, PATH: process.env.PATH, PA_STATE: path.join(base, "estado"), ...LIDER, ...extra }, { out: (s) => (out += s), err: (s) => (out += s) });
    const hijo = `require("fs").writeFileSync(require("path").join(${JSON.stringify(dir)},process.env.PA_TS+".listo"),"rc=0\\n")`;
    try {
      ids.push(await lanzarAsync(p, { proyecto: "demo", slug: "demo", dir, leer: false, hijoArgs: args, comando: [process.execPath, "-e", hijo, "--"] }));
      return modo.corta ? { rc: 1, out: "", err: "", corto: true } : { rc: 0, out, err: "" };
    } catch (e) {
      if (!(e instanceof Salida)) throw e;
      return { rc: e.codigo, out: "", err: out };
    }
  };
  return { ids, modo, d: { pa, motor: async () => null, llamadas: nuevasLlamadas() } satisfies Deps };
}

test("lanzar_worker: siempre reserva el id; si corta por tiempo, el reintento no lanza dos y dice cuál es", async () => {
  const { ids, modo, d } = paQueLanza();
  const X = { proyecto: "demo", tarea: "arreglar el menú" };
  modo.corta = true;
  const corte = await usar(d, "lanzar_worker", X);
  assert.equal(corte.fallo, true);
  assert.equal(ids.length, 1);
  assert.match(ids[0]!, /^\d{8}-\d{6}-\d{9}$/);
  assert.match(corte.texto, new RegExp(`puede haber quedado lanzado con el id ${ids[0]}`));

  modo.corta = false;
  const reintento = await usar(d, "lanzar_worker", X);
  assert.equal(reintento.fallo, false, reintento.texto);
  assert.match(reintento.texto, new RegExp(`ya se había lanzado con el id ${ids[0]}; no lancé otro`));
  assert.equal(ids.length, 1, "un solo worker");

  // Otra tarea es otro worker, y la misma pedida a propósito (ya hubo respuesta), también.
  const otra = await usar(d, "lanzar_worker", { ...X, tarea: "otra tarea" });
  assert.match(otra.texto, new RegExp(`id: ${ids[1]}`));
  await usar(d, "lanzar_worker", X);
  assert.equal(new Set(ids).size, 3);
});

test("lanzar_worker: si cortó antes de que pa reclamara el id, el reintento lanza con ese mismo", async () => {
  const { ids, modo, d } = paQueLanza();
  modo.antes = true;
  const corte = await usar(d, "lanzar_worker", { proyecto: "demo", tarea: "t" });
  modo.antes = false;
  const bien = await usar(d, "lanzar_worker", { proyecto: "demo", tarea: "t" });
  assert.equal(bien.fallo, false, bien.texto);
  assert.equal(ids.length, 1);
  assert.ok(corte.texto.includes(ids[0]!));
});

test("lanzar_worker: si el cliente dejó de esperar (notifications/cancelled), repetir la llamada no lanza otro", async () => {
  const { ids, d } = paQueLanza();
  const entrada = new PassThrough();
  const respuestas: any[] = [];
  let pedida = () => {};
  const enPa = new Promise<void>((r) => (pedida = r));
  let seguir = () => {};
  const cancelada = new Promise<void>((r) => (seguir = r));
  const fin = servir(entrada, (l) => respuestas.push(JSON.parse(l)), { ...d, pa: async (...x) => (pedida(), await cancelada, d.pa(...x)) }, LIDER);
  const X = { proyecto: "demo", tarea: "t" };
  entrada.write(JSON.stringify({ ...llamada("lanzar_worker", X), id: 7 }) + "\n");
  await enPa;
  entrada.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 7 } }) + "\n");
  entrada.end(JSON.stringify({ id: 8, method: "ping" }) + "\n");
  while (!respuestas.length) await new Promise((r) => setImmediate(r)); // el ping: el aviso de cancelación ya se leyó
  seguir();
  await fin;
  assert.equal(ids.length, 1);
  assert.match((await usar(d, "lanzar_worker", X)).texto, new RegExp(`ya se había lanzado con el id ${ids[0]}`));
  assert.equal(ids.length, 1);
});

test("paReal: le pasa el id reservado a pa y avisa si lo tuvo que cortar", async () => {
  const ruta = path.join(raiz, "pa-lento.js");
  // espera-justificada: el proceso de mentira se queda colgado hasta que paReal lo corta
  writeFileSync(ruta, `#!${process.execPath}\nif (process.argv[2] === "colgado") setInterval(() => {}, 1000); else process.stdout.write(process.env.PA_ID_RESERVADO + " " + process.env.PA_TS);\n`);
  chmodSync(ruta, 0o755);
  const pa = paReal({ ...process.env, HILOS_PA: ruta, PA_TS: "de-otra-corrida" });
  assert.deepEqual(await pa(["x"], 60_000, { PA_ID_RESERVADO: "id-1", PA_TS: undefined }), { rc: 0, out: "id-1 undefined", err: "" });
  assert.equal((await pa(["colgado"], 300)).corto, true);
});

test("lanzar_worker con maquina: el reintento manda el mismo id de encargo; otra tarea, otro", async () => {
  const pedidos: { id: string }[] = [];
  let r: () => unknown = () => {
    throw new SinRespuesta("el motor no contestó");
  };
  const d: Deps = { pa: sinPa, motor: async (_c, a) => (pedidos.push((a[0] as { pedido: { id: string } }).pedido), r()), llamadas: nuevasLlamadas() };
  const X = { proyecto: "demo", tarea: "t", maquina: "pc" };
  const corte = await usar(d, "lanzar_worker", X, PRENDIDO);
  assert.equal(corte.fallo, true);
  assert.ok(corte.texto.includes(`puede haber quedado creado en pc con el id ${pedidos[0]!.id}`), corte.texto);
  // La otra máquina no confirmó todavía: sigue siendo el mismo encargo.
  r = () => ({ ok: true, valor: { ...encargo, corrida: "" } });
  assert.match((await usar(d, "lanzar_worker", X, PRENDIDO)).texto, /pendiente de confirmar \(encargo 9f1c2d3e/);
  r = () => ({ ok: true, valor: encargo });
  await usar(d, "lanzar_worker", X, PRENDIDO);
  await usar(d, "lanzar_worker", { ...X, tarea: "otra" }, PRENDIDO);
  assert.equal(new Set(pedidos.slice(0, 3).map((p) => p.id)).size, 1);
  assert.notEqual(pedidos[3]!.id, pedidos[0]!.id);
});

test("mandar_mensaje y abrir_lider: el reintento lleva la misma clave y el motor hace una sola cosa", async () => {
  const unaVez = porClaveUnica();
  const hechos: string[] = [];
  let corta = true;
  const motor: Deps["motor"] = async (canal, a) => {
    const r = await unaVez((a[0] as { clave: string }).clave, async () => (hechos.push(canal), { sid: SID, nombre: "lider-a" }));
    if (corta) throw new SinRespuesta("el motor no contestó");
    return r;
  };
  const d: Deps = { pa: sinPa, motor, llamadas: nuevasLlamadas() };
  const pedidos = [["mandar_mensaje", { sid: SID, texto: "hola" }], ["abrir_lider", { proyecto: "demo", modelo: "m", mensaje: "hola" }]] as const;
  for (const [n, x] of pedidos) assert.match((await usar(d, n, x)).texto, /puede haber quedado/);
  corta = false;
  for (const [n, x] of pedidos) assert.equal((await usar(d, n, x)).fallo, false);
  assert.deepEqual(hechos, ["lider:encolarAgente", "lider:abrirAgente"]);
  await usar(d, "mandar_mensaje", pedidos[0][1]);
  assert.equal(hechos.length, 3, "con respuesta, repetir el mensaje es a propósito");
});

test("llamadas sin respuesta: se recuerdan entre procesos una hora; un error del motor no deja nada pendiente", async () => {
  let ms = Date.now();
  const carpeta = path.join(raiz, "llamadas-entre-procesos");
  const una = llamadasEnDisco(carpeta, () => ms);
  assert.deepEqual(una.clave("aa", () => "k1"), { clave: "k1", repetida: false });
  assert.deepEqual(llamadasEnDisco(carpeta, () => ms).clave("aa", () => "k2"), { clave: "k1", repetida: true });
  una.cerrar("aa", "otra");
  assert.equal(una.clave("aa", () => "k2").clave, "k1", "sólo la cierra su clave");
  ms += VIGENCIA_LLAMADA_MS;
  assert.equal(una.clave("aa", () => "k3").clave, "k3");

  const claves: unknown[] = [];
  const d: Deps = { pa: sinPa, motor: async (_c, a) => (claves.push((a[0] as { clave: string }).clave), cerrado()), llamadas: una };
  for (let i = 0; i < 2; i++) assert.match((await usar(d, "mandar_mensaje", { sid: SID, texto: "x" })).texto, /Trama no está abierta/);
  assert.equal(new Set(claves).size, 2);
});
