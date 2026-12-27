// «Consultar a Claude» desde Privado: sin el toque de la persona no corre nada, lo que sale es lo que se aprobó, y el
// `claude` de la consulta no lleva claves ni herramientas. Siempre con un `claude` falso o contra un servidor falso.
import assert from "node:assert/strict";
import { spawn, type SpawnOptions } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer as servidorHttp } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { hallarClaude } from "../electron/binario.ts";
import { secretoEn } from "../electron/cli/pa/motores/privacidad.ts";
import {
  anotarConsulta, argvConsulta, consultasDe, correrClaude, TOPE_FRENADOS, crearConsultas, entornoConsulta, guardarAjustesConsulta, guardarInternet, leerAjustesConsulta, leerInternet, prepararCarpetaHost,
  type Consulta,
} from "../electron/privado/delegar.ts";
import { revisarConsulta, tienePalabra, TOPE_CONSULTA } from "../electron/privado/filtro.ts";
import { argvEncierro, argvMcpConsulta, entornoDshConsulta, HERRAMIENTA_CONSULTA, type RutaSistema } from "../electron/privado/lanzador.ts";
import { crearPrivado, type EventoPrivado } from "../electron/privado/sesion.ts";
import { reconstruir, sumarConsulta } from "../src/privado/hilo.ts";
import { lineaUsuario } from "../electron/lider-arma.ts";
import { arrancarFalso, DSH, entornoTmp, SIN_DSH } from "./dsh-ayuda.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const linux = { skip: process.platform !== "linux" };
const sistema: RutaSistema[] = [
  { ruta: "/lib", enlace: "usr/lib" }, { ruta: "/lib64", enlace: "usr/lib" },
  { ruta: "/bin", enlace: "usr/bin" }, { ruta: "/sbin", enlace: "usr/bin" },
];

function carpeta(t: TestContext): string {
  const raiz = carpetaTemporal("trama-consulta-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  return raiz;
}

/** Un `claude` falso que anota con qué lo llamaron y contesta `RESPUESTA`. Cada llamada deja un archivo. */
function claudeFalso(t: TestContext) {
  const dir = carpeta(t);
  const binario = join(dir, "claude");
  const llamadas = join(dir, "llamadas");
  mkdirSync(llamadas);
  writeFileSync(binario, `#!${process.execPath}
const fs = require("node:fs");
let stdin = "";
process.stdin.on("data", (t) => (stdin += t)).on("end", () => {
  fs.writeFileSync(${JSON.stringify(llamadas)} + "/" + process.pid + ".json",
    JSON.stringify({ argv: process.argv.slice(2), env: process.env, cwd: process.cwd(), dentro: fs.readdirSync("."), stdin }));
  console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "RESPUESTA" }));
});
`);
  chmodSync(binario, 0o700);
  const vistas = () => readdirSync(llamadas).map((n) => JSON.parse(readFileSync(join(llamadas, n), "utf8")) as
    { argv: string[]; env: Record<string, string>; cwd: string; dentro: string[]; stdin: string });
  return { binario, vistas };
}

const ENV_SUCIO = { PATH: process.env.PATH, HOME: "/home/prueba", ANTHROPIC_API_KEY: "a", ANTHROPIC_AUTH_TOKEN: "b", OPENAI_API_KEY: "c", GEMINI_API_KEY: "d", CLAUDECODE: "1", OTRA_COSA: "e" };

/** Manda un pedido por el socket como lo hace el MCP y devuelve lo que contesta el host. */
function pedirPorSocket(socket: string, pregunta: unknown, paraQue = "para probar") {
  const conexion = connect(socket);
  let entrada = "";
  const respuesta = new Promise<{ ok: boolean; texto: string }>((ok, mal) => {
    conexion.setEncoding("utf8").on("data", (t: string) => { entrada += t; });
    conexion.on("error", mal);
    conexion.on("close", () => { try { ok(JSON.parse(entrada)); } catch { mal(new Error(`sin respuesta a ${String(pregunta)}`)); } });
  });
  conexion.write(JSON.stringify({ pregunta, para_que: paraQue }) + "\n");
  return { conexion, respuesta };
}

test("el filtro frena secretos, rutas, adjuntos, texto escondido y la lista, y deja pasar lo normal", () => {
  const prohibidas = ["Gonzalo Pérez", "Acme", "ana"];
  const motivo = (t: string) => revisarConsulta(t, prohibidas, secretoEn);
  for (const bien of ["¿Cómo ordeno una lista en Python?", "Respondé sólo: OK", "Mirá mi ventana:\n\n```\nfor x in y:\n    pass\n```", "La clave es que el índice esté ordenado"])
    assert.equal(motivo(bien), null, bien);
  const casos: [string, string][] = [
    ["", "vacia"],
    ["a".repeat(TOPE_CONSULTA + 1), "larga"],
    ["uso sk-abc123def456 para entrar", "secreto"],
    ["mi token: abc123xyz", "secreto"],
    ["la contraseña es Perro2024!", "secreto"],
    ["password=hunter22", "secreto"],
    ["escribime a juan@ejemplo.com", "secreto"],
    ["llamá al +54 11 5555-1234", "secreto"],
    ["0123abcd-0123abcd-0123abcd-0123abcd-0123abcd", "secreto"],
    ["la tarjeta 4111 1111 1111 1111", "secreto"],
    ["postgres://usuario:clavecita@host/db", "secreto"],
    ["-----BEGIN OPENSSH PRIVATE KEY-----", "secreto"],
    ["leé /boveda/proyectos/general/x.txt", "ruta"],
    ["está en ~/notas", "ruta"],
    ["en /home/alguien/cosas", "ruta"],
    ["resumí @notas.txt", "adjunto"],
    ["resumí (@../x)", "adjunto"],
    ["hola\u200bmundo", "raros"],
    ["hola \u{E0041}", "raros"],
    ["hola\r\nmundo", "raros"],
    ["p\u0430ypal", "raros"],
    ["a\n\n\n\n\n\n\nb", "raros"],
    ["qué opina GONZALO   PEREZ", "prohibida"],
    ["el plan de g.o.n.z.a.l.o p.e.r.e.z", "prohibida"],
    ["la empresa acmé", "prohibida"],
    ["decile a Ana que sí", "prohibida"],
  ];
  for (const [t, esperado] of casos) assert.equal(motivo(t), esperado, JSON.stringify(t.slice(0, 60)));
  assert.equal(tienePalabra("la ventana", ["ana"]), false);
});

test("los ajustes de la consulta nacen apagados y un archivo roto los apaga", (t) => {
  const raiz = carpeta(t);
  assert.deepEqual(leerAjustesConsulta(raiz), { activa: false, prohibidas: [] });
  guardarAjustesConsulta(raiz, { activa: true, prohibidas: ["x"] });
  assert.deepEqual(leerAjustesConsulta(raiz), { activa: true, prohibidas: ["x"] });
  for (const roto of ["{", '{"activa":true}']) {
    writeFileSync(join(raiz, ".anfitrion", "consultas.json"), roto);
    assert.deepEqual(leerAjustesConsulta(raiz), { activa: false, prohibidas: [] }, roto);
  }
});

test("el claude de la consulta corre sin herramientas, sin claves, en una carpeta vacía y recibe el texto por stdin", linux, async (t) => {
  const falso = claudeFalso(t);
  const base = carpeta(t);
  const texto = "  Con espacios y «comillas»\ny dos líneas  ";
  assert.equal(await correrClaude({ claude: falso.binario, texto, modelo: "opus", env: ENV_SUCIO, base, señal: new AbortController().signal }), "RESPUESTA");
  const [ll] = falso.vistas();
  assert.equal(JSON.parse(ll.stdin).message.content, texto);
  assert.ok(!ll.argv.some((a) => a.includes("comillas")), "el texto no va por argv");
  assert.deepEqual(ll.argv, argvConsulta("opus"));
  const argv = argvConsulta("sonnet");
  assert.equal(argv[argv.indexOf("--tools") + 1], "");
  assert.equal(argv[argv.indexOf("--setting-sources") + 1], "");
  for (const bandera of ["--strict-mcp-config", "--safe-mode", "--no-session-persistence", "--disable-slash-commands"]) assert.ok(argv.includes(bandera), bandera);
  for (const prohibida of ["--mcp-config", "--dangerously-skip-permissions", "--add-dir", "--continue", "--resume"]) assert.ok(!argv.includes(prohibida), prohibida);
  for (const clave of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "OPENAI_API_KEY", "GEMINI_API_KEY", "CLAUDECODE", "OTRA_COSA"]) assert.ok(!(clave in ll.env), clave);
  assert.ok(!Object.keys(entornoConsulta(ENV_SUCIO)).some((k) => /KEY|TOKEN|^ANTHROPIC/.test(k)));
  assert.equal(dirname(ll.cwd), realpathSync(base));
  assert.deepEqual(ll.dentro, []);
  assert.ok(!existsSync(ll.cwd), "la carpeta se borra");
});

class ProcesoFalso extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  entrada = "";
  private termino = false;
  constructor() {
    super();
    this.stdin.setEncoding("utf8").on("data", (t: string) => { this.entrada += t; });
    this.stdin.on("finish", () => this.salir());
  }
  kill() { this.salir(); return true; }
  salir() {
    if (this.termino) return;
    this.termino = true;
    this.stdout.end();
    this.emit("close");
  }
  linea(o: unknown) { this.stdout.write(JSON.stringify(o) + "\n"); }
}

async function montar(t: TestContext, activa = true, prohibidas: string[] = ["Acme"], esperaMs?: number) {
  const raiz = carpeta(t);
  const runtime = carpeta(t);
  const falso = claudeFalso(t);
  const eventos: EventoPrivado[] = [];
  const procesos: { args: string[]; opciones: SpawnOptions; hijo: ProcesoFalso }[] = [];
  const privado = crearPrivado({
    boveda: { raiz, montaje: raiz, pidGuardian: 73, pidSinRed: 74, sinRedSigue: () => true, resolv: "/run/prueba/resolv.conf", cerrar: async () => {}, alCerrar: () => {} },
    uid: 1000, gid: 1000, claude: falso.binario, sistema, salud: async () => true,
    modelo: async () => ({ url: "http://127.0.0.1:18080", ctx: 8192, modelo: "prueba-local", effort: "off" }),
    consulta: { runtime, env: ENV_SUCIO, detector: secretoEn, mcp: () => ({ guion: "/opt/prueba/dist-electron/privado/delegar-mcp.js" }), esperaMs },
    emitir: (e) => eventos.push(e), alTurno: () => {},
    lanzar: ((_cmd: string, args: string[], opciones: SpawnOptions) => {
      const hijo = new ProcesoFalso();
      procesos.push({ args, opciones, hijo });
      return hijo;
    }) as unknown as typeof spawn,
  });
  t.after(() => privado.cerrar());
  if (activa) privado.ajustarConsulta({ activa: true, prohibidas });
  const { id } = privado.nuevo("general");
  await privado.enviar(id, "hola");
  const { args } = procesos[0];
  const i = args.indexOf("/run/trama/delegar.sock");
  const socket = i > 0 && args[i - 2] === "--ro-bind" ? args[i - 1] : "";
  const tarjetas = () => eventos.flatMap((e) => (e.tipo === "consulta" ? [e.consulta] : []));
  const tarjeta = async (estado: Consulta["estado"]) => {
    await esperarHasta(() => tarjetas().some((c) => c.estado === estado));
    return tarjetas().findLast((c) => c.estado === estado)!;
  };
  return { raiz, runtime, falso, privado, procesos, eventos, id, args, socket, tarjetas, tarjeta };
}

test("apagado no hay herramienta, ni socket, ni nada montado", linux, async (t) => {
  const m = await montar(t, false);
  assert.equal(m.socket, "");
  assert.ok(!m.args.some((a) => a.includes("delegar") || a.includes("consultar_claude")));
  assert.ok(!m.args.join(" ").includes("consultar_claude"));
  assert.ok(!existsSync(join(m.runtime, "trama")));
  assert.ok(!("MCP_TOOL_TIMEOUT" in m.procesos[0].opciones.env!));
  // Los archivos del host se tapan igual: el agente no puede prender la función por su cuenta.
  assert.equal(m.args[m.args.indexOf("/boveda/.anfitrion") - 1], "--tmpfs");
});

test("sin el toque no corre claude; rechazada, nunca; aprobada, sale byte a byte lo editado", linux, async (t) => {
  const m = await montar(t);
  assert.match(m.socket, /trama\/privado-delegar-[0-9a-f]{8}\.sock$/);
  assert.equal(statSync(m.socket).mode & 0o777, 0o600);
  assert.ok(m.args.join(" ").includes("mcpServers"));
  assert.equal(m.procesos[0].opciones.env!.MCP_TOOL_TIMEOUT, "1800000");

  const uno = pedirPorSocket(m.socket, "¿Qué es un árbol B?");
  const pendiente = await m.tarjeta("pendiente");
  assert.equal(pendiente.texto, "¿Qué es un árbol B?");
  assert.deepEqual(m.privado.consultas(m.id), [pendiente]);
  // Con una esperando, la segunda ni llega a tarjeta.
  assert.equal((await pedirPorSocket(m.socket, "otra").respuesta).ok, false);
  assert.deepEqual(m.falso.vistas(), []);
  assert.deepEqual(m.privado.responderConsulta(m.id, pendiente.id, { ok: false }), { ok: true });
  const rechazada = await uno.respuesta;
  assert.equal(rechazada.ok, false);
  assert.match(rechazada.texto, /rejected/);
  assert.deepEqual(m.falso.vistas(), []);

  const dos = pedirPorSocket(m.socket, "Pregunta original");
  await esperarHasta(() => m.tarjetas().filter((c) => c.estado === "pendiente").length === 2);
  const otra = await m.tarjeta("pendiente");
  const editado = "Pregunta editada por la persona \n ";
  // Lo editado también pasa el filtro, y la tarjeta queda esperando.
  assert.deepEqual(m.privado.responderConsulta(m.id, otra.id, { ok: true, texto: "sobre Acme", modelo: "sonnet" }), { ok: false, error: "frenada", motivo: "prohibida" });
  assert.deepEqual(m.privado.responderConsulta(m.id, otra.id, { ok: true, texto: editado, modelo: "haiku" }), { ok: false, error: "falta" });
  assert.deepEqual(m.falso.vistas(), []);
  assert.deepEqual(m.privado.responderConsulta(m.id, otra.id, { ok: true, texto: editado, modelo: "sonnet" }), { ok: true });
  // Un segundo toque no la manda dos veces.
  assert.equal(m.privado.responderConsulta(m.id, otra.id, { ok: true, texto: editado, modelo: "sonnet" }).ok, false);
  assert.deepEqual(await dos.respuesta, { ok: true, texto: "RESPUESTA" });
  const [llamada, ...mas] = m.falso.vistas();
  assert.equal(mas.length, 0);
  assert.equal(JSON.parse(llamada.stdin).message.content, editado);
  assert.ok(!("ANTHROPIC_API_KEY" in llamada.env));
  assert.ok(!llamada.cwd.startsWith(realpathSync(m.raiz)));

  const registro = consultasDe(m.raiz, m.id);
  assert.deepEqual(registro.map((c) => [c.estado, c.texto, c.modelo, c.respuesta]), [
    ["rechazada", "¿Qué es un árbol B?", null, undefined],
    ["respondida", editado, "sonnet", "RESPUESTA"],
  ]);
  assert.ok(registro.every((c) => c.ts > 0));
});

test("el filtro rechaza solo, lo anota y le dice el motivo al agente sin mostrar nada para aprobar", linux, async (t) => {
  const m = await montar(t);
  for (const pregunta of ["la clave: hunter2222", "qué pasa con acme"]) {
    const r = await pedirPorSocket(m.socket, pregunta).respuesta;
    assert.equal(r.ok, false);
    assert.match(r.texto, /blocked/);
    assert.doesNotMatch(r.texto, /acme|hunter/i);
  }
  assert.deepEqual(m.tarjetas().map((c) => [c.estado, c.motivo]), [["frenada", "secreto"], ["frenada", "prohibida"]]);
  assert.deepEqual(consultasDe(m.raiz, m.id).map((c) => c.estado), ["frenada", "frenada"]);
  assert.deepEqual(m.falso.vistas(), []);
});

test("los frenados de un turno tienen tope: pasado, se contesta sin anotar ni dibujar; el turno que sigue cuenta de nuevo", linux, async (t) => {
  const m = await montar(t);
  const frenar = () => pedirPorSocket(m.socket, "qué pasa con acme").respuesta;
  for (let i = 0; i < TOPE_FRENADOS; i++) assert.match((await frenar()).texto, /blocked the consultation/);
  assert.match((await frenar()).texto, /Too many blocked/);
  assert.equal(consultasDe(m.raiz, m.id).length, TOPE_FRENADOS);
  assert.equal(m.tarjetas().length, TOPE_FRENADOS);
  m.procesos[0].hijo.linea({ type: "result", is_error: false });
  await m.privado.enviar(m.id, "sigo");
  assert.match((await frenar()).texto, /blocked the consultation/);
  assert.equal(consultasDe(m.raiz, m.id).length, TOPE_FRENADOS + 1);
});

test("una línea cortada en el registro de consultas no tira abajo el historial", (t) => {
  const raiz = carpeta(t);
  const c: Consulta = { id: "a", ts: 1, estado: "rechazada", texto: "hola", paraQue: "", modelo: null };
  anotarConsulta(raiz, "chat", c);
  appendFileSync(join(raiz, ".anfitrion", "consultas", "chat.jsonl"), '{"id":"b","ts\n');
  anotarConsulta(raiz, "chat", { ...c, id: "c" });
  assert.deepEqual(consultasDe(raiz, "chat").map((x) => x.id), ["a", "c"]);
});

test("lo que ya había en .anfitrion antes de que el host la armara deja las consultas apagadas, con su lista", (t) => {
  const raiz = carpeta(t);
  mkdirSync(join(raiz, ".anfitrion"));
  writeFileSync(join(raiz, ".anfitrion", "consultas.json"), '{"activa":true,"prohibidas":["Acme"]}');
  assert.deepEqual(leerAjustesConsulta(raiz), { activa: false, prohibidas: [] });
  prepararCarpetaHost(raiz);
  assert.deepEqual(leerAjustesConsulta(raiz), { activa: false, prohibidas: ["Acme"] });
  // Lo que prende el host queda, también al volver a prepararla.
  guardarAjustesConsulta(raiz, { activa: true, prohibidas: [] });
  prepararCarpetaHost(raiz);
  assert.equal(leerAjustesConsulta(raiz).activa, true);
});

test("el interruptor de internet nace prendido; uno roto lo apaga", (t) => {
  const raiz = carpeta(t);
  assert.equal(leerInternet(raiz), true);
  guardarInternet(raiz, false);
  assert.equal(leerInternet(raiz), false);
  guardarInternet(raiz, true);
  assert.equal(leerInternet(raiz), true);
  for (const roto of ["{", "{}", '{"activo":"si"}']) {
    writeFileSync(join(raiz, ".anfitrion", "internet.json"), roto);
    assert.equal(leerInternet(raiz), false, roto);
  }
  rmSync(join(raiz, ".anfitrion", "internet.json"));
  symlinkSync("/no/existe", join(raiz, ".anfitrion", "internet.json"));
  assert.equal(leerInternet(raiz), false, "un enlace");
});

test("apagar internet baja el proceso y el que sigue retoma sin red; prender lo devuelve", linux, async (t) => {
  const m = await montar(t);
  const fin = () => m.procesos.at(-1)!.hijo.linea({ type: "result", is_error: false });
  const sinRed = (args: string[]) => args.includes("--net=/proc/74/ns/net") && !args.includes("-n");
  const sinInternet = () => m.privado.listar().sinInternet;
  assert.ok(m.args.includes("-n") && !sinRed(m.args));
  assert.equal(sinInternet(), false);
  assert.equal(m.privado.ajustesConsulta().internet, true);
  fin();
  await esperarHasta(() => !m.privado.ocupado());

  m.privado.ajustarConsulta({ internet: false });
  assert.equal(m.privado.ajustesConsulta().internet, false);
  assert.equal(sinInternet(), true);
  // El de las consultas no se toca.
  assert.equal(m.privado.ajustesConsulta().activa, true);
  await m.privado.enviar(m.id, "sigo");
  assert.equal(m.procesos.length, 2);
  const apagado = m.procesos[1].args;
  assert.ok(sinRed(apagado));
  assert.ok(apagado.includes("--resume"));
  assert.ok(apagado.includes("/run/trama/delegar.sock"), "las consultas a Claude siguen");
  assert.match(apagado.join("\n"), /No tenés internet/);
  // El agente no lo puede cambiar: la carpeta del host va tapada.
  assert.equal(apagado[apagado.indexOf("/boveda/.anfitrion") - 1], "--tmpfs");
  fin();
  await esperarHasta(() => !m.privado.ocupado());

  m.privado.ajustarConsulta({ internet: true });
  assert.equal(sinInternet(), false);
  await m.privado.enviar(m.id, "de nuevo");
  assert.equal(m.procesos.length, 3);
  assert.ok(m.procesos[2].args.includes("-n"));
});

test("apagado a mitad de un turno, el turno termina y su proceso se baja: recién ahí dice «sin internet»", linux, async (t) => {
  const m = await montar(t);
  const { hijo } = m.procesos[0];
  let salio = false;
  hijo.on("close", () => { salio = true; });
  m.privado.ajustarConsulta({ internet: false });
  assert.equal(salio, false);
  assert.equal(m.privado.listar().sinInternet, false);
  hijo.linea({ type: "result", is_error: false });
  await esperarHasta(() => salio);
  assert.equal(m.privado.listar().sinInternet, true);
});

test("la herramienta no pide permiso dos veces; el resto sí", linux, async (t) => {
  const m = await montar(t);
  m.privado.cambiarModo(m.id, "default");
  const { hijo } = m.procesos[0];
  for (const [pedido, herramienta] of [["p1", HERRAMIENTA_CONSULTA], ["p2", "Bash"]])
    hijo.linea({ type: "control_request", request_id: pedido, request: { subtype: "can_use_tool", tool_name: herramienta, input: {}, tool_use_id: pedido } });
  await esperarHasta(() => m.eventos.some((e) => e.tipo === "pedido"));
  assert.deepEqual(m.eventos.flatMap((e) => (e.tipo === "pedido" ? [e.pedido.herramienta] : [])), ["Bash"]);
  await esperarHasta(() => hijo.entrada.includes('"request_id":"p1"'));
  assert.match(hijo.entrada, /"request_id":"p1".*"behavior":"allow"/);
});

test("el fin del turno, apagar, cortar la herramienta, el tiempo y el bloqueo sacan la tarjeta sin mandar nada", linux, async (t) => {
  const m = await montar(t);
  const cancelada = async (n: number) => esperarHasta(() => m.tarjetas().filter((c) => c.estado === "cancelada").length === n);
  const una = pedirPorSocket(m.socket, "uno");
  await m.tarjeta("pendiente");
  m.procesos[0].hijo.linea({ type: "result", is_error: false });
  assert.equal((await una.respuesta).ok, false);
  await cancelada(1);

  const dos = pedirPorSocket(m.socket, "dos");
  await esperarHasta(() => m.privado.consultas(m.id).some((c) => c.estado === "pendiente"));
  // Cortada de este lado: no hay respuesta que leer.
  dos.respuesta.catch(() => {});
  dos.conexion.destroy();
  await cancelada(2);

  const tres = pedirPorSocket(m.socket, "tres");
  await esperarHasta(() => m.privado.consultas(m.id).some((c) => c.estado === "pendiente"));
  await m.privado.enviar(m.id, "sigo");
  m.privado.ajustarConsulta({ activa: false });
  assert.equal((await tres.respuesta).ok, false);
  assert.match((await pedirPorSocket(m.socket, "cuatro").respuesta).texto, /turned off/);
  m.procesos[0].hijo.linea({ type: "result", is_error: false });
  // Apagado, el turno que sigue relanza sin la herramienta y el socket desaparece.
  await m.privado.enviar(m.id, "otra vez");
  assert.equal(m.procesos.length, 2);
  assert.ok(!m.procesos[1].args.includes("/run/trama/delegar.sock"));
  assert.ok(!existsSync(m.socket));
  assert.deepEqual(m.falso.vistas(), []);

  const otro = await montar(t, true, [], 30);
  assert.match((await pedirPorSocket(otro.socket, "vence").respuesta).texto, /did not answer/);
  const ultima = pedirPorSocket(otro.socket, "con la bóveda por cerrar");
  await esperarHasta(() => otro.privado.consultas(otro.id).some((c) => c.estado === "pendiente"));
  await otro.privado.cerrar();
  assert.equal((await ultima.respuesta).ok, false);
  assert.ok(!existsSync(otro.socket));
  assert.deepEqual(otro.falso.vistas(), []);
});

/** El MCP corriendo como proceso, hablándole por stdio. */
function mcp(t: TestContext, cmd: string, args: string[]) {
  const hijo = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
  t.after(() => { hijo.kill("SIGKILL"); });
  const mensajes: Record<string, any>[] = [];
  let resto = "", errores = "";
  hijo.stderr.setEncoding("utf8").on("data", (x: string) => { errores += x; });
  hijo.stdout.setEncoding("utf8").on("data", (x: string) => {
    const lineas = (resto + x).split("\n");
    resto = lineas.pop()!;
    mensajes.push(...lineas.map((l) => JSON.parse(l)));
  });
  const pedir = (id: number, method: string, params: object = {}) => {
    hijo.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  };
  const respuesta = async (id: number) => {
    await esperarHasta(() => mensajes.some((m) => m.id === id), { tope: 15_000 }).catch((e) => { throw new Error(`${e.message} ${errores}`); });
    return mensajes.find((m) => m.id === id)!;
  };
  return { hijo, pedir, respuesta };
}

const MCP_FUENTE = fileURLToPath(new URL("../electron/privado/delegar-mcp.ts", import.meta.url));
const consulta = { name: "consultar_claude", arguments: { pregunta: "¿Hola?", para_que: "probar" } };

test("el MCP: cancelar una de dos llamadas iguales no corta el pedido compartido", linux, async (t) => {
  const runtime = carpeta(t);
  const raiz = carpeta(t);
  const falso = claudeFalso(t);
  guardarAjustesConsulta(raiz, { activa: true, prohibidas: [] });
  const tarjetas: Consulta[] = [];
  const chat = "11111111-2222-4333-8444-555555555555";
  const consultas = crearConsultas({ raiz, runtime, claude: falso.binario, env: ENV_SUCIO, detector: secretoEn, emitir: (_c, x) => tarjetas.push(x) });
  t.after(() => consultas.cerrar());
  const canal = await consultas.abrirCanal(chat);
  const c = mcp(t, process.execPath, [MCP_FUENTE, canal.socket]);
  c.pedir(1, "tools/call", consulta);
  c.pedir(2, "tools/call", consulta);
  c.hijo.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } }) + "\n");
  // Contestado este `ping`, el MCP ya leyó la cancelación.
  c.pedir(3, "ping");
  await c.respuesta(3);
  await esperarHasta(() => tarjetas.length > 0);
  consultas.responder(chat, tarjetas[0].id, { ok: true, texto: tarjetas[0].texto, modelo: "sonnet" });
  assert.equal((await c.respuesta(2)).result.content[0].text, "RESPUESTA");
  assert.deepEqual(tarjetas.map((x) => x.estado), ["pendiente", "enviando", "respondida"]);
});

test("el MCP ofrece la herramienta y, con plazo (dsh), dice que sigue pendiente y la retoma sin pedir dos veces", linux, async (t) => {
  const runtime = carpeta(t);
  const raiz = carpeta(t);
  const falso = claudeFalso(t);
  guardarAjustesConsulta(raiz, { activa: true, prohibidas: [] });
  const tarjetas: Consulta[] = [];
  const consultas = crearConsultas({ raiz, runtime, claude: falso.binario, env: ENV_SUCIO, detector: secretoEn, emitir: (_c, x) => tarjetas.push(x) });
  t.after(() => consultas.cerrar());
  const canal = await consultas.abrirCanal("11111111-2222-4333-8444-555555555555");
  const c = mcp(t, process.execPath, [MCP_FUENTE, canal.socket, "20"]);
  c.pedir(1, "initialize", { protocolVersion: "2025-06-18" });
  assert.deepEqual((await c.respuesta(1)).result.capabilities, { tools: {} });
  c.pedir(2, "tools/list");
  assert.deepEqual((await c.respuesta(2)).result.tools.map((h: { name: string }) => h.name), ["consultar_claude"]);
  c.pedir(3, "tools/call", consulta);
  assert.match((await c.respuesta(3)).result.content[0].text, /Still waiting/);
  const [pendiente] = tarjetas;
  consultas.responder("11111111-2222-4333-8444-555555555555", pendiente.id, { ok: true, texto: pendiente.texto, modelo: "sonnet" });
  await esperarHasta(() => tarjetas.some((x) => x.estado === "respondida"), { tope: 15_000 });
  c.pedir(4, "tools/call", consulta);
  assert.deepEqual((await c.respuesta(4)).result, { content: [{ type: "text", text: "RESPUESTA" }], isError: false });
  assert.equal(tarjetas.filter((x) => x.estado === "pendiente").length, 1);
  assert.equal(falso.vistas().length, 1);
});

test("adentro del encierro real: la tapa no se puede sacar y la consulta va y vuelve por el socket montado", linux, async (t) => {
  if (!existsSync("/usr/bin/bwrap") || !existsSync("/usr/bin/node")) return t.skip("falta bwrap o /usr/bin/node");
  const guion = realpathSync(join(dirname(fileURLToPath(import.meta.url)), "..", "dist-electron", "privado", "delegar-mcp.js"));
  const montaje = carpeta(t);
  const runtime = carpeta(t);
  const falso = claudeFalso(t);
  guardarAjustesConsulta(montaje, { activa: true, prohibidas: ["secretisima"] });
  prepararCarpetaHost(montaje);
  const chat = "11111111-2222-4333-8444-555555555555";
  const consultas: ReturnType<typeof crearConsultas> = crearConsultas({
    raiz: montaje, runtime, claude: falso.binario, env: ENV_SUCIO, detector: secretoEn,
    emitir: (id, c) => { if (c.estado === "pendiente") queueMicrotask(() => consultas.responder(id, c.id, { ok: true, texto: c.texto, modelo: "sonnet" })); },
  });
  t.after(() => consultas.cerrar());
  const canal = await consultas.abrirCanal(chat);
  const script = [
    "cat /boveda/.anfitrion/consultas.json 2>/dev/null && echo LEE",
    "mv /boveda/.anfitrion /boveda/x 2>/dev/null && echo MUEVE",
    "rmdir /boveda/.anfitrion 2>/dev/null && echo BORRA",
    "echo '{\"activa\":true,\"prohibidas\":[]}' > /boveda/.anfitrion/consultas.json && echo ESCRIBE_EN_LA_TAPA",
    "exec /usr/bin/node /opt/trama/delegar-mcp.mjs /run/trama/delegar.sock",
  ].join("\n");
  const { args } = argvEncierro({
    pidGuardian: 1, uid: process.getuid!(), gid: process.getgid!(), montaje, cwd: "/boveda", sistema,
    resolv: { origen: "/etc/hosts", destino: null }, claude: "/usr/bin/true", consulta: { guion, socket: canal.socket },
    comando: ["/bin/sh", "-c", script],
  });
  // Sin el guardián (es el de la bóveda): el mismo bwrap, desde acá.
  const bwrap = args.slice(args.indexOf("/usr/bin/bwrap") + 1);
  const hijo = spawn("/usr/bin/bwrap", bwrap, { stdio: ["pipe", "pipe", "pipe"] });
  t.after(() => { hijo.kill("SIGKILL"); });
  let salida = "", errores = "";
  hijo.stdout.setEncoding("utf8").on("data", (x: string) => { salida += x; });
  hijo.stderr.setEncoding("utf8").on("data", (x: string) => { errores += x; });
  hijo.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: consulta }) + "\n");
  await esperarHasta(() => salida.includes('"id":1') || hijo.exitCode !== null, { tope: 15_000 });
  assert.ok(salida.includes('"text":"RESPUESTA"'), salida + errores);
  assert.doesNotMatch(salida, /LEE|MUEVE|BORRA/);
  assert.match(salida, /ESCRIBE_EN_LA_TAPA/);
  hijo.stdin.end();
  await once(hijo, "close");
  // Lo que escribió quedó en la tapa: la lista de afuera sigue igual.
  assert.deepEqual(leerAjustesConsulta(montaje).prohibidas, ["secretisima"]);
  assert.equal(falso.vistas().length, 1);
});

test("con el claude real: la consulta manda sólo el texto, sin herramientas ni CLAUDE.md, y el líder ve la herramienta", { ...linux, timeout: 90_000 }, async (t) => {
  const binario = hallarClaude(process.env, homedir());
  if (!binario) return t.skip("falta el binario de claude en el entorno aislado de prueba");
  const claude = realpathSync(binario);
  const cuerpos: any[] = [];
  const servidor = servidorHttp(async (req, res) => {
    const partes: Buffer[] = [];
    for await (const parte of req) partes.push(parte);
    if (req.method !== "POST" || !req.url?.startsWith("/v1/messages") || req.url.includes("count_tokens")) {
      res.writeHead(200, { "content-type": "application/json" }).end('{"input_tokens":10}');
      return;
    }
    const cuerpo = JSON.parse(Buffer.concat(partes).toString());
    cuerpos.push(cuerpo);
    res.writeHead(200, { "content-type": "text/event-stream" });
    const evento = (type: string, datos: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...datos })}\n\n`);
    const uso = { input_tokens: 10, output_tokens: 5 };
    evento("message_start", { message: { id: "msg_p", type: "message", role: "assistant", model: cuerpo.model, content: [], stop_reason: null, stop_sequence: null, usage: uso } });
    evento("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    evento("content_block_delta", { index: 0, delta: { type: "text_delta", text: "OK" } });
    evento("content_block_stop", { index: 0 });
    evento("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: uso });
    evento("message_stop", {});
    res.end();
  });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  t.after(() => { servidor.closeAllConnections(); servidor.close(); });
  const home = carpeta(t);
  mkdirSync(join(home, ".claude"));
  writeFileSync(join(home, ".claude", "CLAUDE.md"), "NOTA_GLOBAL_QUE_NO_SALE\n");
  writeFileSync(join(home, "secreto.txt"), "CONTENIDO_DE_ARCHIVO\n");
  // Un envoltorio pone el servidor falso: `entornoConsulta` no deja pasar nada de `ANTHROPIC_*`.
  const envoltorio = join(home, "claude");
  writeFileSync(envoltorio, `#!/bin/sh\nANTHROPIC_BASE_URL=http://127.0.0.1:${(servidor.address() as AddressInfo).port} ANTHROPIC_AUTH_TOKEN=falso exec ${claude} "$@"\n`);
  chmodSync(envoltorio, 0o700);
  const env = { PATH: process.env.PATH, HOME: home };
  // El `@` lo frena el filtro; acá se comprueba que, aun así, Claude Code no lo adjuntaría.
  const texto = `Respondé sólo: OK @${join(home, "secreto.txt")}`;
  assert.equal(await correrClaude({ claude: envoltorio, texto, modelo: "sonnet", env, base: carpeta(t), señal: new AbortController().signal }), "OK");
  const pedido = cuerpos.find((c) => JSON.stringify(c.messages).includes("Respondé sólo"));
  assert.deepEqual(pedido.tools ?? [], []);
  const todo = JSON.stringify(cuerpos);
  assert.doesNotMatch(todo, /NOTA_GLOBAL_QUE_NO_SALE|CONTENIDO_DE_ARCHIVO/);
  const textos = pedido.messages.flatMap((m: any) => (typeof m.content === "string" ? [m.content] : m.content.map((b: any) => b.text)));
  assert.ok(textos.includes(texto), JSON.stringify(textos));
  t.diagnostic(`consulta: system ${JSON.stringify(pedido.system)} · mensajes ${JSON.stringify(textos)}`);

  // Del lado del chat: el MCP entra por argv junto al `--strict-mcp-config`, y la herramienta se llama como se espera.
  cuerpos.length = 0;
  const chat = spawn(envoltorio, ["-p", "--strict-mcp-config", "--tools", "Read", "--no-session-persistence",
    ...argvMcpConsulta({ guion: "" }).map((a) => a.replace("/opt/trama/delegar-mcp.mjs", MCP_FUENTE)), "--output-format", "json"],
  { cwd: home, env, stdio: ["pipe", "ignore", "ignore"] });
  t.after(() => { chat.kill("SIGKILL"); });
  chat.stdin.end("hola");
  await once(chat, "close");
  const nombres = cuerpos.flatMap((c) => (c.tools ?? []).map((h: { name: string }) => h.name));
  assert.ok(nombres.includes(HERRAMIENTA_CONSULTA), nombres.join(" "));
});

test("en el hilo, cada consulta terminada va donde pasó, una sola vez, y la pendiente queda fuera", () => {
  const c = (id: string, ts: number, estado: Consulta["estado"]): Consulta => ({ id, ts, estado, texto: id, paraQue: "", modelo: null });
  const yo = (texto: string, ts: number) => ({ t: "yo" as const, texto, ts });
  const hilo = reconstruir([yo("a", 1), yo("b", 5)], [], [c("z", 9, "respondida"), c("p", 2, "pendiente"), c("r", 3, "rechazada")]);
  const forma = hilo.lineas.map((l) => (l.t === "consulta" ? l.consulta.id : l.t === "yo" ? l.texto : l.t));
  assert.deepEqual(forma, ["a", "r", "b", "z"]);
  assert.equal(sumarConsulta(hilo, c("z", 9, "respondida")), hilo);
});

test("con el dsh real: el puente le suma la herramienta y el modelo la ve", { ...linux, timeout: 90_000 }, async (t) => {
  if (!DSH) return t.skip(SIN_DSH || "sin dsh");
  const ent = entornoTmp("trama-consulta-dsh");
  t.after(() => rmSync(ent.tmp, { recursive: true, force: true }));
  const falso = await arrancarFalso(ent.tmp);
  t.after(() => falso.cerrar());
  const consultas = crearConsultas({ raiz: ent.tmp, runtime: ent.tmp, claude: "/usr/bin/false", env: {}, detector: secretoEn, emitir: () => {} });
  t.after(() => consultas.cerrar());
  const canal = await consultas.abrirCanal("11111111-2222-4333-8444-555555555555");
  // Lo que va adentro del encierro, con las rutas de afuera.
  const servidor = JSON.parse(entornoDshConsulta({ guion: "" }).TRAMA_DSH_CONSULTA);
  servidor.command = process.execPath;
  servidor.args = [MCP_FUENTE, canal.socket, servidor.args[2]];
  const hijo = spawn(process.execPath, [fileURLToPath(new URL("../electron/dsh-puente.ts", import.meta.url)),
    "--sid", "11111111-2222-4333-8444-555555555555", "--nombre", "prueba", "--modelo", "dsh:ollama/fake-model", "--cwd", ent.trabajo], {
    env: { ...process.env, HOME: ent.home, DSH_HOME: ent.dshHome, HILOS_DSH: DSH, HILOS_STATE: ent.tmp, HILOS_SESIONES: join(ent.tmp, "sesiones"), TRAMA_DSH_URL: falso.baseURL, TRAMA_PRIVADO: "1", TRAMA_DSH_CONSULTA: JSON.stringify(servidor), OPENCODE_API_KEY: "" },
    stdio: ["pipe", "ignore", "pipe"],
  });
  t.after(() => { hijo.kill("SIGKILL"); });
  let errores = "";
  hijo.stderr.setEncoding("utf8").on("data", (x: string) => { errores += x; });
  hijo.stdin.write(lineaUsuario("hola"));
  await esperarHasta(() => falso.pedidos().length > 0, { tope: 60_000 }).catch((e) => { throw new Error(`${e.message} ${errores}`); });
  const nombres = falso.pedidos()[0].body.tools.map((h: any) => h.function?.name ?? h.name);
  assert.ok(nombres.some((n: string) => n.endsWith("consultar_claude")), nombres.join(" "));
  t.diagnostic(nombres.filter((n: string) => n.includes("consultar")).join(" "));
});
