import assert from "node:assert/strict";
import { execFileSync, spawn, type SpawnOptions } from "node:child_process";
import { EventEmitter, once } from "node:events";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { hallarClaude } from "../electron/binario.ts";
import { lineaUsuario } from "../electron/lider-arma.ts";
import { abrir, crear, disponible, type Sesion } from "../electron/privado/boveda.ts";
import { entornoDshPrivado, entornoPrivado, type CarpetasDsh, type FaltaDsh, type RutaSistema } from "../electron/privado/lanzador.ts";
import { RED } from "../electron/privado/red.ts";
import * as registro from "../electron/privado/registro.ts";
import { CADA_SALUD_MS, crearPrivado, destinoResolv, validarMcpJson, type Deps, type EventoPrivado } from "../electron/privado/sesion.ts";
import { arrancarFalso, DSH, ESPIA_RED, SIN_DSH } from "./dsh-ayuda.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function carpeta(t: TestContext): string {
  const raiz = carpetaTemporal("trama-privado-sesion-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  return raiz;
}

test("el registro privado crea, guarda y borra chats sin dejar temporales", (t) => {
  const raiz = carpeta(t);
  assert.deepEqual(registro.listar(raiz), { v: 1, proyectos: ["general"], chats: [] });
  for (const nombre of ["", " ", ".oculto", "a/b", "a\\b", "a\n", "a".repeat(41)]) {
    assert.throws(() => registro.crearProyecto(raiz, nombre), { message: "nombre" });
  }
  assert.throws(() => registro.nuevoChat(raiz, "ausente"), { message: "falta" });
  registro.crearProyecto(raiz, "Edición 2._-");
  if (process.platform === "linux") assert.equal(statSync(join(raiz, "proyectos", "Edición 2._-")).mode & 0o777, 0o700);
  const { id } = registro.nuevoChat(raiz, "general");
  assert.deepEqual(registro.historial(raiz, id), []);
  const items: registro.Item[] = [
    { t: "yo", texto: "Pregunta", ts: 1 },
    { t: "ev", e: { tipo: "mensaje", mid: null, texto: "Respuesta", herramientas: [], modelo: null, det: [] }, ts: 2 },
    { t: "ev", e: { tipo: "resultado", id: "herramienta", texto: "Salida", error: false }, ts: 3 },
    { t: "ev", e: { tipo: "fin", error: null, ttl: null }, ts: 4 },
  ];
  registro.anotar(raiz, id, { t: "ev", e: { tipo: "parcial", texto: "Res" }, ts: 2 });
  registro.anotar(raiz, id, { t: "ev", e: { tipo: "pensamiento", texto: "Idea" }, ts: 2 });
  registro.anotar(raiz, id, { t: "ev", e: { tipo: "tokens", nuevo: true, salida: 1 }, ts: 2 });
  for (const item of items) registro.anotar(raiz, id, item);
  assert.deepEqual(registro.historial(raiz, id), items);
  const titulo = registro.tituloDe("\nHola, soy Ana y quiero listar mis documentos. Después vemos el resto.");
  assert.equal(titulo, "Quiero listar mis documentos");
  registro.tocar(raiz, id, { titulo, turnos: 1 });
  assert.equal(registro.listar(raiz).chats[0].titulo, titulo);
  assert.equal(registro.listar(raiz).chats[0].turnos, 1);
  registro.borrarChat(raiz, id);
  assert.deepEqual(registro.listar(raiz).chats, []);
  assert.deepEqual(readdirSync(join(raiz, "estado", "hilos")), []);
  assert.deepEqual(readdirSync(raiz).sort(), ["estado", "proyectos", "registro.json"]);
  const archivo = join(raiz, "registro.json");
  writeFileSync(archivo, "{roto");
  assert.throws(() => registro.nuevoChat(raiz, "general"), { message: "registro" });
  assert.equal(readFileSync(archivo, "utf8"), "{roto");
});

test("el registro privado guarda el arnés del chat y un registro viejo vale claude", (t) => {
  const raiz = carpeta(t);
  const viejo = { id: "11111111-2222-4333-8444-555555555555", titulo: "", proyecto: "general", creado: 1, tocado: 1, turnos: 0 };
  const archivo = join(raiz, "registro.json");
  const escribir = (chat: object) => writeFileSync(archivo, JSON.stringify({ v: 1, proyectos: ["general"], chats: [chat] }));
  escribir(viejo);
  assert.equal(registro.listar(raiz).chats[0].arnes, "claude");
  registro.nuevoChat(raiz, "general", "dsh");
  registro.nuevoChat(raiz, "general");
  assert.deepEqual(registro.listar(raiz).chats.map((c) => c.arnes), ["claude", "dsh", "claude"]);
  // Un arnés que no existe tiene su código: no se lee como un nombre de proyecto inválido.
  assert.throws(() => registro.nuevoChat(raiz, "general", "otro" as registro.Arnes), { message: "arnes" });
  for (const arnes of ["otro", null, 1]) {
    escribir({ ...viejo, arnes });
    assert.throws(() => registro.listar(raiz), { message: "registro" }, String(arnes));
  }
});

test("el registro privado no sigue enlaces que sacan la escritura de la bóveda: los aparta", { skip: process.platform !== "linux" }, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  const { id } = registro.nuevoChat(raiz, "general");
  symlinkSync(afuera, join(raiz, "estado"));
  registro.anotar(raiz, id, { t: "yo", texto: "privado", ts: 1 });
  assert.deepEqual(readdirSync(afuera), []);
  assert.deepEqual(registro.historial(raiz, id), [{ t: "yo", texto: "privado", ts: 1 }]);
  assert.ok(readdirSync(raiz).some((n) => /^estado\.enlace-\d+$/.test(n)));
});

class ProcesoFalso extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly senales: string[] = [];
  entrada = "";
  saleConStdin = true;
  termino = false;

  constructor() {
    super();
    this.stdin.setEncoding("utf8").on("data", (trozo: string) => { this.entrada += trozo; });
    this.stdin.on("finish", () => { if (this.saleConStdin) this.salir(); });
  }

  kill(senal: string) {
    this.senales.push(senal);
    this.salir();
    return true;
  }

  salir() {
    if (this.termino) return;
    this.termino = true;
    this.stdout.end();
    this.emit("close");
  }

  linea(objeto: unknown) {
    this.stdout.write(JSON.stringify(objeto) + "\n");
  }
}

const modelo = { url: "http://127.0.0.1:18080", ctx: 8192, modelo: "prueba-local", effort: "off" };
const sistema: RutaSistema[] = [
  { ruta: "/lib", enlace: "usr/lib" }, { ruta: "/lib64", enlace: "usr/lib" },
  { ruta: "/bin", enlace: "usr/bin" }, { ruta: "/sbin", enlace: "usr/bin" },
];

function doble(t: TestContext, resolver: Deps["modelo"] = async () => modelo, salud = async (_url: string) => true, resolvConf?: string, dsh?: () => CarpetasDsh | FaltaDsh, sinRedSigue = () => true) {
  const raiz = carpeta(t);
  const eventos: EventoPrivado[] = [];
  const turnos: boolean[] = [];
  const procesos: { cmd: string; args: string[]; opciones: SpawnOptions; hijo: ProcesoFalso }[] = [];
  const privado = crearPrivado({
    boveda: { raiz, montaje: raiz, pidGuardian: 73, pidSinRed: 74, sinRedSigue, resolv: "/run/prueba/resolv.conf", cerrar: async () => {}, alCerrar: () => {} },
    uid: 1000, gid: 1000, claude: "/opt/prueba/claude", sistema, modelo: resolver, salud, resolvConf, dsh,
    emitir: (e) => eventos.push(e), alTurno: (activo) => turnos.push(activo),
    lanzar: ((cmd: string, args: string[], opciones: SpawnOptions) => {
      const hijo = new ProcesoFalso();
      procesos.push({ cmd, args, opciones, hijo });
      return hijo;
    }) as unknown as typeof spawn,
  });
  return { raiz, privado, procesos, eventos, turnos };
}

test("sin internet no se lanza si el pid de la red apagada ya no es el de esa red", async (t) => {
  let sigue = false;
  const { privado, procesos } = doble(t, undefined, undefined, undefined, undefined, () => sigue);
  t.after(() => privado.cerrar());
  privado.ajustarConsulta({ internet: false });
  const { id } = privado.nuevo("general");
  await assert.rejects(privado.enviar(id, "hola"), { message: "lanzar" });
  assert.equal(procesos.length, 0);
  sigue = true;
  await privado.enviar(id, "hola");
  assert.equal(procesos.length, 1);
});

test("un arnés inválido llega desde la sesión como arnes, no como nombre", (t) => {
  const { privado } = doble(t);
  assert.throws(() => privado.nuevo("general", "otro" as registro.Arnes), { message: "arnes" });
  assert.deepEqual(privado.listar().chats, []);
});

test("un chat de dsh lanza el puente con su entorno y lo de dsh, sin claude ni mcp.json", async (t) => {
  const carpetas = { paquete: "/opt/prueba/node_modules/@deepseek-ai/dsh", dist: "/opt/prueba/app/dist-electron" };
  let hay: CarpetasDsh | FaltaDsh = carpetas;
  const conNiveles = { ...modelo, effort: "high", niveles: ["low", "xhigh"] };
  const { raiz, privado, procesos, eventos } = doble(t, async () => conNiveles, undefined, undefined, () => hay);
  t.after(() => privado.cerrar());
  // Un `mcp.json` de claude roto no le toca nada a dsh.
  mkdirSync(join(raiz, "estado", "claude"), { recursive: true });
  writeFileSync(join(raiz, "estado", "claude", "mcp.json"), "{roto");
  const { id } = privado.nuevo("general", "dsh");
  assert.equal(privado.listar().chats[0].arnes, "dsh");
  await privado.enviar(id, "hola");
  const { args, opciones, hijo } = procesos[0];
  assert.deepEqual(opciones.env, entornoDshPrivado(conNiveles));
  const puente = args.indexOf("/opt/trama/app/dist-electron/dsh-puente.js");
  assert.equal(args[puente - 1], "/usr/bin/node");
  assert.equal(args[args.indexOf("--modelo") + 1], "dsh:ollama/prueba-local");
  assert.equal(args[args.indexOf("--effort") + 1], "xhigh");
  assert.equal(args[args.indexOf("--cwd") + 1], "/boveda/proyectos/general");
  assert.equal(args[args.indexOf(carpetas.paquete) + 1], "/opt/trama/dsh");
  assert.equal(args[args.indexOf(carpetas.dist) + 1], "/opt/trama/app/dist-electron");
  assert.ok(!args.includes("--permission-mode"));
  assert.ok(!eventos.some((e) => e.tipo === "chat" && e.evento.tipo === "aviso"));
  hijo.linea({ type: "result", is_error: false });
  // Sin dsh, node o la copia de la app no se lanza nada, y el error dice cuál falta.
  const otro = privado.nuevo("general", "dsh").id;
  for (const falta of ["dsh", "node", "app"] as const) {
    hay = { falta };
    await assert.rejects(privado.enviar(otro, "hola"), { message: "sin-dsh", motivo: falta });
  }
  assert.equal(procesos.length, 1);
});

test("el líder privado usa un proceso por vez y retoma chats con turnos", async (t) => {
  const { privado, procesos, eventos, turnos } = doble(t);
  t.after(() => privado.cerrar());
  const canario = "TRAMA_PRUEBA_PRIVADO_NO_HEREDAR";
  process.env[canario] = "dato del entorno anfitrión";
  t.after(() => { delete process.env[canario]; });
  const a = privado.nuevo("general").id;
  privado.crearProyecto("Escritos");
  const b = privado.nuevo("Escritos").id;
  const enviar = privado.enviar(a, "Pregunta de varias palabras");
  await assert.rejects(privado.enviar(b, "Otra pregunta"), { message: "ocupado" });
  await enviar;
  const { cmd, args, opciones, hijo } = procesos[0];
  assert.equal(cmd, "/usr/bin/prlimit");
  assert.ok(args.includes("--core=1:1"));
  assert.ok(args.includes("/boveda/proyectos/general"));
  assert.equal(args[args.indexOf("--name") + 1], a);
  assert.ok(!args.some((arg) => arg.includes("Pregunta")));
  const esperado = entornoPrivado(modelo);
  assert.deepEqual(new Set(Object.keys(opciones.env ?? {})), new Set(Object.keys(esperado)));
  assert.deepEqual(opciones.env, esperado);
  assert.ok(!Object.hasOwn(opciones.env ?? {}, canario));
  assert.deepEqual(opciones.stdio, ["pipe", "pipe", "pipe"]);
  assert.equal(opciones.windowsHide, true);
  assert.equal(hijo.entrada, lineaUsuario("Pregunta de varias palabras"));
  assert.equal(privado.ocupado(), true);
  await assert.rejects(privado.enviar(a, "Todavía en curso"), { message: "ocupado" });

  hijo.linea({ type: "control_request", request_id: "p", request: { subtype: "can_use_tool", tool_name: "Bash" } });
  hijo.linea({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Re" } } });
  const mensaje = JSON.stringify({ type: "assistant", message: { id: "m1", content: [{ type: "text", text: "Respuesta" }] } });
  hijo.stdout.write(mensaje.slice(0, 10));
  hijo.stdout.write(mensaje.slice(10) + "\n");
  hijo.linea({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "Salida" }] } });
  hijo.linea({ type: "result", is_error: false });
  assert.deepEqual(turnos, [true, false]);
  assert.deepEqual(eventos.flatMap((e) => e.tipo === "chat" ? [e.evento.tipo] : []), ["parcial", "mensaje", "resultado", "fin"]);
  assert.deepEqual(privado.historial(a).map((item) => item.t === "ev" ? item.e.tipo : "yo"), ["yo", "mensaje", "resultado", "fin"]);
  assert.equal(privado.listar().chats[0].titulo, "Pregunta de varias palabras");
  assert.equal(privado.listar().chats[0].turnos, 1);

  await privado.enviar(a, "Segunda pregunta");
  assert.equal(procesos.length, 1);
  hijo.linea({ type: "result", is_error: true, result: "error privado con una ruta" });
  assert.deepEqual(eventos.at(-3), { tipo: "chat", id: a, evento: { tipo: "fin", error: "lanzar", ttl: null } });
  assert.equal(privado.listar().chats[0].turnos, 2);
  await privado.enviar(b, "Otro chat");
  assert.equal(hijo.termino, true);
  assert.equal(procesos[1].args.includes("--resume"), false);
  procesos[1].hijo.salir();
  assert.equal(privado.ocupado(), false);
  assert.equal(privado.listar().chats[1].turnos, 0);
  assert.deepEqual(eventos.at(-3), { tipo: "chat", id: b, evento: { tipo: "fin", error: "lanzar", ttl: null } });
  await privado.enviar(a, "De vuelta");
  const retomado = procesos[2];
  assert.equal(retomado.args[retomado.args.indexOf("--resume") + 1], a);
  retomado.hijo.linea({ type: "result", is_error: false });
  await privado.borrar(a);
  assert.equal(retomado.hijo.termino, true);
  assert.throws(() => privado.historial(a), { message: "falta" });
  await privado.cerrar();
  await assert.rejects(privado.enviar(b, "Cerrado"), { message: "cerrada" });
  assert.throws(() => privado.ocupado(), { message: "cerrada" });
});

const permiso = (request_id: string, tool_name: string, input: object) =>
  ({ type: "control_request", request_id, request: { subtype: "can_use_tool", tool_name, input } });
const enviados = (hijo: ProcesoFalso) => hijo.entrada.trim().split("\n").map((l) => JSON.parse(l));
const respuestas = (hijo: ProcesoFalso) => enviados(hijo).filter((l) => l.type === "control_response").map((l) => [l.response.request_id, l.response.response]);
const modosPedidos = (hijo: ProcesoFalso) => enviados(hijo).filter((l) => l.request?.subtype === "set_permission_mode").map((l) => l.request.mode);

test("pedir aprobación: el pedido llega a la ventana y la respuesta va a claude", async (t) => {
  const { privado, procesos, eventos } = doble(t);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  privado.cambiarModo(id, "default");
  await privado.enviar(id, "hola");
  const { args, hijo } = procesos[0];
  assert.equal(args[args.indexOf("--permission-mode") + 1], "default");

  hijo.linea(permiso("p1", "Edit", { file_path: "/boveda/a", old_string: "uno", new_string: "dos" }));
  hijo.linea(permiso("p2", "Bash", { command: "rm a", description: "borra" }));
  assert.deepEqual(privado.pedidos(id).map((p) => [p.id, p.texto, p.cambio]), [
    ["p1", null, { archivo: "/boveda/a", antes: "uno", despues: "dos" }],
    ["p2", "rm a", null],
  ]);
  assert.equal(eventos.filter((e) => e.tipo === "pedido").length, 2);
  // Nada del pedido queda en el historial.
  assert.deepEqual(privado.historial(id).map((i) => i.t), ["yo"]);

  privado.responder(id, "p1", { ok: true });
  privado.responder(id, "p2", { ok: false });
  assert.deepEqual(respuestas(hijo), [
    ["p1", { behavior: "allow", updatedInput: { file_path: "/boveda/a", old_string: "uno", new_string: "dos" } }],
    ["p2", { behavior: "deny", message: "The user denied this." }],
  ]);
  assert.throws(() => privado.responder(id, "p1", { ok: true }), { message: "falta" });

  // Retirado por claude, o terminado el turno, ya no hay qué contestar.
  hijo.linea(permiso("p3", "Bash", { command: "ls" }));
  hijo.linea({ type: "control_cancel_request", request_id: "p3" });
  hijo.linea(permiso("p4", "Bash", { command: "ls" }));
  hijo.linea({ type: "result", is_error: false });
  assert.deepEqual(privado.pedidos(id), []);
  assert.deepEqual(eventos.flatMap((e) => e.tipo === "pedidoFuera" ? [e.pedido] : []), ["p1", "p2", "p3", "p4"]);
});

test("con un pedido sin contestar avisa que te espera, y al cortar por tope el chat dice por qué", async (t) => {
  const { privado, procesos, eventos } = doble(t);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  privado.cambiarModo(id, "default");
  await privado.enviar(id, "hola");
  const pedir = (n: string) => procesos[0].hijo.linea({ type: "control_request", request_id: n, request: { subtype: "can_use_tool", tool_name: "Bash", tool_use_id: n, input: { command: "ls" } } });
  const esperas = () => eventos.flatMap((e) => (e.tipo === "te-espera" ? [e.espera] : []));
  pedir("a");
  pedir("b");
  await esperarHasta(() => privado.pedidos(id).length === 2);
  assert.deepEqual(esperas(), [true]);
  assert.deepEqual(privado.listar().esperan, [id]);
  privado.responder(id, "a", { ok: true });
  assert.deepEqual(esperas(), [true]);
  privado.responder(id, "b", { ok: true });
  assert.deepEqual(esperas(), [true, false]);
  pedir("c");
  await esperarHasta(() => privado.pedidos(id).length === 1);
  privado.cortarPorTope((esperaba) => `cortado, esperaba: ${esperaba}`);
  assert.deepEqual(esperas(), [true, false, true, false]);
  assert.deepEqual(privado.listar().esperan, []);
  const hilo = privado.historial(id).flatMap((i) => (i.t === "ev" ? [i.e] : []));
  assert.deepEqual(hilo.at(-2), { tipo: "aviso", aviso: { clase: "nota", texto: "cortado, esperaba: true", grave: true } });
  assert.deepEqual(hilo.at(-1), { tipo: "fin", error: null, ttl: null });
  // Al morir el proceso no se suma un «no se pudo iniciar».
  await privado.cerrar();
  assert.equal(eventos.filter((e) => e.tipo === "chat" && e.evento.tipo === "fin").length, 1);
});

test("automático contesta solo, salvo el plan y las preguntas; aprobar el plan vuelve al modo de antes", async (t) => {
  const { privado, procesos } = doble(t);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  await privado.enviar(id, "hola");
  const { args, hijo } = procesos[0];
  assert.ok(args.includes("--dangerously-skip-permissions"));
  hijo.linea(permiso("b", "Bash", { command: "ls" }));
  assert.deepEqual(respuestas(hijo), [["b", { behavior: "allow", updatedInput: { command: "ls" } }]]);

  // El modo cambia en vivo, a mitad del turno.
  privado.cambiarModo(id, "plan");
  assert.deepEqual(modosPedidos(hijo), ["plan"]);
  assert.equal(privado.listar().chats[0].modo, "plan");
  assert.equal(privado.listar().chats[0].modoPrevio, "bypassPermissions");
  const preguntas = [{ question: "¿Cuál?", header: "x", options: [{ label: "A", description: "" }], multiSelect: false }];
  hijo.linea(permiso("q", "AskUserQuestion", { questions: preguntas }));
  hijo.linea(permiso("plan", "ExitPlanMode", { plan: "# Plan" }));
  hijo.linea(permiso("w", "Write", { file_path: "/boveda/x", content: "y" }));
  assert.deepEqual(privado.pedidos(id).map((p) => p.id), ["q", "plan", "w"]);
  assert.equal(privado.pedidos(id)[1].plan, "# Plan");
  assert.throws(() => privado.responder(id, "q", { ok: true }), { message: "falta" });
  privado.responder(id, "q", { ok: true, respuestas: { "¿Cuál?": "A" } });
  assert.deepEqual(respuestas(hijo).at(-1), ["q", { behavior: "allow", updatedInput: { questions: preguntas, answers: { "¿Cuál?": "A" } } }]);

  privado.responder(id, "plan", { ok: false, mensaje: "más corto" });
  assert.equal(privado.listar().chats[0].modo, "plan");
  hijo.linea(permiso("plan2", "ExitPlanMode", { plan: "# Plan" }));
  privado.responder(id, "plan2", { ok: true });
  assert.deepEqual(modosPedidos(hijo), ["plan", "bypassPermissions"]);
  assert.equal(privado.listar().chats[0].modo, "bypassPermissions");
  assert.equal(privado.listar().chats[0].modoPrevio, undefined);
});

test("en plan sólo se contesta solo lo que no edita si se venía de automático", async (t) => {
  const { privado, procesos } = doble(t);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  privado.cambiarModo(id, "default");
  privado.cambiarModo(id, "plan");
  await privado.enviar(id, "hola");
  const { hijo } = procesos[0];
  hijo.linea(permiso("b1", "Bash", { command: "ls" }));
  assert.deepEqual(privado.pedidos(id).map((p) => p.id), ["b1"]);
  assert.deepEqual(respuestas(hijo), []);
  privado.responder(id, "b1", { ok: false });

  privado.cambiarModo(id, "bypassPermissions");
  privado.cambiarModo(id, "plan");
  hijo.linea(permiso("b2", "Bash", { command: "ls" }));
  assert.deepEqual(privado.pedidos(id), []);
  assert.deepEqual(respuestas(hijo).at(-1), ["b2", { behavior: "allow", updatedInput: { command: "ls" } }]);
});

test("un modo o un effort cambiado mientras carga el modelo ya rige al lanzar", async (t) => {
  let pendiente: PromiseWithResolvers<typeof conNiveles> | undefined;
  const conNiveles = { ...modelo, effort: "medium", niveles: ["low", "high", "xhigh"] };
  const { privado, procesos } = doble(t, async () => pendiente ? pendiente.promise : conNiveles);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  const terminar = async (i: number) => {
    procesos[i].hijo.linea({ type: "result", is_error: false });
    await esperarHasta(() => !privado.ocupado(), "no terminó el turno");
  };
  const enviarCargando = async (cambiar: () => void) => {
    pendiente = Promise.withResolvers();
    const envio = privado.enviar(id, "hola");
    cambiar();
    pendiente.resolve(conNiveles);
    await envio;
    pendiente = undefined;
  };
  const modoDe = (i: number) => procesos[i].args[procesos[i].args.indexOf("--permission-mode") + 1];

  // Primer lanzamiento.
  await enviarCargando(() => privado.cambiarModo(id, "plan"));
  assert.equal(modoDe(0), "plan");
  await terminar(0);
  // Con el `claude` vivo: un effort elegido durante la revisión del modelo ya relanza.
  await enviarCargando(() => privado.cambiarEffort(id, "xhigh"));
  assert.equal(procesos.length, 2);
  assert.match(procesos[1].opciones.env!.CLAUDE_CODE_EXTRA_BODY!, /"xhigh"/);
  await terminar(1);
  // Relanzando por effort: el modo cambiado en el medio va al argv del nuevo.
  privado.cambiarEffort(id, "low");
  await enviarCargando(() => privado.cambiarModo(id, "acceptEdits"));
  assert.equal(procesos.length, 3);
  assert.equal(modoDe(2), "acceptEdits");
});

test("si claude informa otro modo se guarda y se avisa, salvo con un cambio propio sin contestar", async (t) => {
  const { privado, procesos, eventos } = doble(t);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  await privado.enviar(id, "hola");
  const { hijo } = procesos[0];
  const modo = () => privado.listar().chats[0].modo;
  const informa = (permissionMode: string) => hijo.linea({ type: "system", subtype: "status", permissionMode });
  const contesta = (request_id: string, mode: string) =>
    hijo.linea({ type: "control_response", response: { subtype: "success", request_id, response: { mode } } });
  const avisos = () => eventos.filter((e) => e.tipo === "registro").length;

  const antes = avisos();
  informa("bypassPermissions");
  assert.equal(avisos(), antes);
  informa("plan");
  assert.equal(modo(), "plan");
  assert.equal(privado.listar().chats[0].modoPrevio, "bypassPermissions");
  assert.equal(avisos(), antes + 1);
  // No se le repite lo que él mismo dijo.
  assert.deepEqual(modosPedidos(hijo), []);

  privado.cambiarModo(id, "default");
  informa("plan");
  assert.equal(modo(), "default");
  contesta(enviados(hijo).at(-1)!.request_id, "default");
  assert.equal(modo(), "default");
  informa("acceptEdits");
  assert.equal(modo(), "acceptEdits");
});

test("el modo se guarda por chat, dsh no tiene y el effort relanza con --resume", async (t) => {
  const conNiveles = { ...modelo, effort: "medium", niveles: ["low", "high", "xhigh"] };
  const { raiz, privado, procesos } = doble(t, async () => conNiveles);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  assert.throws(() => privado.cambiarModo(privado.nuevo("general", "dsh").id, "plan"), { message: "arnes" });
  assert.throws(() => privado.cambiarModo(id, "auto"), { message: "falta" });
  assert.throws(() => privado.cambiarEffort(id, "mucho"), { message: "falta" });
  privado.cambiarModo(id, "acceptEdits");
  assert.equal(registro.listar(raiz).chats[0].modo, "acceptEdits");
  await privado.enviar(id, "hola");
  procesos[0].hijo.linea({ type: "result", is_error: false });
  await esperarHasta(() => !privado.ocupado(), "no terminó el turno");

  privado.cambiarEffort(id, "xhigh");
  assert.equal(procesos[0].hijo.termino, false);
  await privado.enviar(id, "otra");
  assert.equal(procesos[0].hijo.termino, true);
  const { args, opciones } = procesos[1];
  assert.equal(args[args.indexOf("--resume") + 1], id);
  assert.equal(args[args.indexOf("--permission-mode") + 1], "acceptEdits");
  assert.match(opciones.env!.CLAUDE_CODE_EXTRA_BODY!, /"xhigh"/);
});

test("un modo o un effort raros en el registro se olvidan sin perder la lista", (t) => {
  const raiz = carpeta(t);
  const { id } = registro.nuevoChat(raiz, "general");
  const archivo = join(raiz, "registro.json");
  const r = JSON.parse(readFileSync(archivo, "utf8"));
  Object.assign(r.chats[0], { modo: "auto", modoPrevio: "plan", effort: "--x" });
  writeFileSync(archivo, JSON.stringify(r));
  const [chat] = registro.listar(raiz).chats;
  assert.equal(chat.id, id);
  assert.deepEqual([chat.modo, chat.modoPrevio, chat.effort], [undefined, undefined, undefined]);
});

test("el destino del resolv.conf se calcula en cada lanzamiento y sin archivo no se monta", { skip: process.platform !== "linux" }, async (t) => {
  const enlace = join(carpeta(t), "resolv.conf");
  assert.equal(destinoResolv(enlace), null); // no existe
  symlinkSync("/no/existe/stub-resolv.conf", enlace);
  assert.equal(destinoResolv(enlace), null); // enlace roto
  const apuntar = (destino: string) => { rmSync(enlace); symlinkSync(destino, enlace); };
  const { privado, procesos } = doble(t, undefined, undefined, enlace);
  t.after(() => privado.cerrar());
  const montado = async () => {
    const { id } = privado.nuevo("general");
    await privado.enviar(id, "hola");
    const { args, hijo } = procesos.at(-1)!;
    hijo.linea({ type: "result", is_error: false });
    await esperarHasta(() => !privado.ocupado(), "no terminó el turno");
    const i = args.indexOf("/run/prueba/resolv.conf");
    return i < 0 ? null : args[i + 1];
  };
  assert.equal(await montado(), null);
  apuntar("/usr/bin/true");
  assert.equal(await montado(), realpathSync("/usr/bin/true")); // en Ubuntu /usr/bin/true es un enlace a gnutrue
  apuntar("/usr/bin/env");
  assert.equal(await montado(), realpathSync("/usr/bin/env"));
  assert.equal(procesos.length, 3);
});

test("parar espera el fin y cerrar fuerza sólo al hijo que sigue vivo", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { privado, procesos } = doble(t);
  const { id } = privado.nuevo("general");
  await privado.enviar(id, "Una consulta");
  const { hijo } = procesos[0];
  privado.parar(id);
  const pedido = JSON.parse(hijo.entrada.trim().split("\n").at(-1)!);
  assert.equal(pedido.request.subtype, "interrupt");
  assert.match(pedido.request_id, /^[a-f0-9-]{36}$/);
  hijo.linea({ type: "result", is_error: false });
  t.mock.timers.tick(3000);
  assert.deepEqual(hijo.senales, []);

  await privado.enviar(id, "Otra consulta");
  privado.parar(id);
  t.mock.timers.tick(2999);
  assert.deepEqual(hijo.senales, []);
  t.mock.timers.tick(1);
  assert.deepEqual(hijo.senales, ["SIGINT"]);
  await privado.enviar(id, "Última consulta");
  const ultimo = procesos[1].hijo;
  ultimo.saleConStdin = false;
  const cierre = privado.cerrar();
  await Promise.resolve(); // Deja que el cierre pida EOF antes de avanzar el reloj simulado.
  t.mock.timers.tick(1999);
  assert.deepEqual(ultimo.senales, []);
  t.mock.timers.tick(1);
  await cierre;
  assert.deepEqual(ultimo.senales, ["SIGKILL"]);
});

test("un modelo que no se puede usar llega como su código, sin lanzar nada", async (t) => {
  const { privado, procesos } = doble(t, async () => { throw new Error("texto interno"); });
  t.after(() => privado.cerrar());
  const a = privado.nuevo("general").id;
  await assert.rejects(privado.enviar(a, "hola"), { codigo: "modelo" });
  assert.equal(procesos.length, 0);
});

test("si el servidor expone sus prompts, el error llega como slots y no se lanza nada", async (t) => {
  const { privado, procesos } = doble(t, async () => { throw Object.assign(new Error("slots"), { codigo: "slots" }); });
  t.after(() => privado.cerrar());
  const a = privado.nuevo("general").id;
  await assert.rejects(privado.enviar(a, "hola"), { codigo: "slots" });
  assert.equal(procesos.length, 0);
});

test("los errores de arranque del modelo (gpu-ocupada, arranque, espera) llegan con su código sin lanzar nada", async (t) => {
  for (const codigo of ["gpu-ocupada", "arranque", "espera"] as const) {
    const { privado, procesos } = doble(t, async () => { throw Object.assign(new Error(codigo), { codigo }); });
    t.after(() => privado.cerrar());
    const a = privado.nuevo("general").id;
    await assert.rejects(privado.enviar(a, "hola"), { codigo });
    assert.equal(procesos.length, 0);
  }
});

test("antes de cada turno se revisa el modelo: si deja de servir, el mensaje no llega y claude sigue vivo", async (t) => {
  let falla = false;
  const { privado, procesos, turnos } = doble(t, async () => {
    if (falla) throw Object.assign(new Error("volcado"), { codigo: "volcado" });
    return modelo;
  });
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  await privado.enviar(id, "Primera consulta");
  const { hijo } = procesos[0];
  hijo.linea({ type: "result", is_error: false });
  await esperarHasta(() => !privado.ocupado(), "no terminó el turno");
  const entrada = hijo.entrada;
  const historial = privado.historial(id);
  falla = true;
  await assert.rejects(privado.enviar(id, "No tiene que llegar"), { codigo: "volcado" });
  assert.equal(hijo.entrada, entrada);
  assert.deepEqual(privado.historial(id), historial);
  assert.deepEqual(turnos, [true, false]);
  assert.equal(privado.ocupado(), false);
  assert.equal(hijo.stdin.writableEnded, false);
  assert.equal(hijo.termino, false);
  falla = false;
  await privado.enviar(id, "Vuelve a andar");
  assert.equal(procesos.length, 1);
  assert.ok(hijo.entrada.endsWith(lineaUsuario("Vuelve a andar")));
});

test("con el modelo sano se lo consulta una sola vez por turno, también al lanzar", async (t) => {
  let consultas = 0;
  const { privado, procesos } = doble(t, async () => {
    consultas++;
    return modelo;
  });
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  for (const turno of [1, 2, 3]) {
    await privado.enviar(id, `Consulta ${turno}`);
    assert.equal(consultas, turno);
    procesos[0].hijo.linea({ type: "result", is_error: false });
    await esperarHasta(() => !privado.ocupado(), "no terminó el turno");
  }
  assert.equal(procesos.length, 1);
});

test("si el modelo deja de contestar a mitad de un turno, se corta con modelo-caido", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let contesta = true;
  const sondeos: string[] = [];
  const { privado, procesos, eventos, turnos } = doble(t, undefined, async (url) => {
    sondeos.push(url);
    return contesta;
  });
  t.after(() => privado.cerrar());
  const a = privado.nuevo("general").id;
  await privado.enviar(a, "Primera");
  const { hijo } = procesos[0];
  hijo.saleConStdin = false;
  const pasar = async () => {
    t.mock.timers.tick(CADA_SALUD_MS);
    await new Promise((listo) => setImmediate(listo));
  };
  // Los fallos tienen que ser seguidos: uno bueno en el medio vuelve a empezar la cuenta.
  for (const bien of [true, false, false, true, false, false]) {
    contesta = bien;
    await pasar();
  }
  assert.equal(privado.ocupado(), true);
  assert.deepEqual(hijo.senales, []);
  await pasar();
  assert.equal(privado.ocupado(), false);
  assert.deepEqual(hijo.senales, ["SIGINT"]);
  assert.deepEqual(turnos, [true, false]);
  assert.equal(sondeos.length, 7);
  assert.equal(sondeos[0], modelo.url);
  const fin = { tipo: "fin", error: "modelo-caido", ttl: null };
  assert.deepEqual(eventos.filter((e) => e.tipo === "chat").map((e) => e.evento), [fin]);
  const ultimo = privado.historial(a).at(-1);
  assert.deepEqual(ultimo?.t === "ev" && ultimo.e, fin);
  assert.equal(privado.listar().chats[0].turnos, 1);

  // El que sigue retoma la sesión con otro proceso, y al terminar deja de sondear.
  contesta = true;
  await privado.enviar(a, "Segunda");
  assert.equal(procesos.length, 2);
  assert.ok(procesos[1].args.includes("--resume"));
  procesos[1].hijo.linea({ type: "result", subtype: "success", is_error: false });
  await new Promise((listo) => setImmediate(listo));
  assert.equal(privado.ocupado(), false);
  await pasar();
  assert.equal(sondeos.length, 7);
});

test("cerrar durante la búsqueda del modelo impide lanzar un proceso", async (t) => {
  const modeloPendiente = Promise.withResolvers<typeof modelo>();
  const { privado, procesos } = doble(t, () => modeloPendiente.promise);
  const { id } = privado.nuevo("general");
  const envio = privado.enviar(id, "No llega a salir");
  await privado.cerrar();
  modeloPendiente.resolve(modelo);
  await assert.rejects(envio, { message: "cerrada" });
  assert.equal(procesos.length, 0);
});

test("mcp.json inválido lanza sin --mcp-config, deja --strict-mcp-config, avisa y no toca el archivo", async (t) => {
  const { raiz, privado, procesos, eventos } = doble(t);
  t.after(() => privado.cerrar());
  const archivo = join(raiz, "estado", "claude", "mcp.json");
  mkdirSync(dirname(archivo), { recursive: true });

  const lanzarCon = async (contenido: string | null) => {
    if (contenido !== null) writeFileSync(archivo, contenido);
    const { id } = privado.nuevo("general");
    const antes = eventos.length;
    await privado.enviar(id, "hola");
    const { args, hijo } = procesos.at(-1)!;
    const nuevos = eventos.slice(antes).filter((e) => e.tipo === "chat" && e.id === id);
    hijo.linea({ type: "result", is_error: false });
    await esperarHasta(() => !privado.ocupado(), "no terminó el turno");
    return { args, nuevos };
  };

  // Ausente: como siempre (con --mcp-config, sin aviso).
  const sinArchivo = await lanzarCon(null);
  assert.ok(sinArchivo.args.includes("--mcp-config"));
  assert.ok(sinArchivo.args.includes("--strict-mcp-config"));
  assert.ok(!sinArchivo.nuevos.some((e) => e.evento.tipo === "aviso"));

  // JSON inválido: sin --mcp-config, con --strict-mcp-config, aviso visible y archivo intacto.
  const roto = "{roto";
  const invalido = await lanzarCon(roto);
  assert.ok(!invalido.args.includes("--mcp-config"));
  assert.ok(invalido.args.includes("--strict-mcp-config"));
  assert.equal(readFileSync(archivo, "utf8"), roto);
  const avisoRoto = invalido.nuevos.find((e) => e.evento.tipo === "aviso");
  assert.deepEqual(avisoRoto?.evento, {
    tipo: "aviso",
    aviso: { clase: "nota", texto: "mcp.json tiene un error (JSON inválido): este turno va sin MCP", grave: false },
  });

  // JSON válido pero sin objeto mcpServers: también sin --mcp-config y con aviso.
  for (const [contenido, detalle] of [
    ["[]", "debe ser un objeto JSON"],
    ["{}", "falta el objeto mcpServers"],
    ['{"mcpServers":[]}', "falta el objeto mcpServers"],
  ] as const) {
    const res = await lanzarCon(contenido);
    assert.ok(!res.args.includes("--mcp-config"), contenido);
    assert.ok(res.args.includes("--strict-mcp-config"), contenido);
    assert.equal(readFileSync(archivo, "utf8"), contenido);
    const aviso = res.nuevos.find((e) => e.evento.tipo === "aviso");
    assert.deepEqual(aviso?.evento, {
      tipo: "aviso",
      aviso: { clase: "nota", texto: `mcp.json tiene un error (${detalle}): este turno va sin MCP`, grave: false },
    });
  }

  // Válido: vuelve a lanzar con --mcp-config y sin aviso.
  const valido = await lanzarCon('{"mcpServers":{}}\n');
  assert.ok(valido.args.includes("--mcp-config"));
  assert.ok(valido.args.includes("--strict-mcp-config"));
  assert.ok(!valido.nuevos.some((e) => e.evento.tipo === "aviso"));
});

test("un mcp.json de dsh roto se avisa en el chat y el puente arranca sin MCP", async (t) => {
  const carpetas = { paquete: "/opt/prueba/node_modules/@deepseek-ai/dsh", dist: "/opt/prueba/app/dist-electron" };
  const { raiz, privado, procesos, eventos } = doble(t, undefined, undefined, undefined, () => carpetas);
  t.after(() => privado.cerrar());
  const archivo = join(raiz, "estado", "dsh", "mcp.json");
  mkdirSync(dirname(archivo), { recursive: true });
  writeFileSync(archivo, "{roto");
  const { id } = privado.nuevo("general", "dsh");
  await privado.enviar(id, "hola");
  assert.equal(procesos[0].opciones.env!.TRAMA_DSH_SIN_MCP, "1");
  assert.deepEqual(eventos.flatMap((e) => (e.tipo === "chat" && e.evento.tipo === "aviso" ? [e.evento.aviso] : [])), [
    { clase: "nota", texto: "mcp.json tiene un error (JSON inválido): este turno va sin MCP", grave: false },
  ]);
  assert.equal(readFileSync(archivo, "utf8"), "{roto");
});

test("validarMcpJson rechaza enlaces simbólicos que apuntan afuera de la bóveda", { skip: process.platform !== "linux" }, (t) => {
  const raiz = carpeta(t);
  const afuera = carpeta(t);
  const objetivo = join(afuera, "mcp.json");
  writeFileSync(objetivo, '{"mcpServers":{}}');
  mkdirSync(join(raiz, "estado", "claude"), { recursive: true });
  symlinkSync(objetivo, join(raiz, "estado", "claude", "mcp.json"));
  assert.deepEqual(validarMcpJson(raiz), { ok: false, detalle: "no se pudo leer" });
});

/** Un MCP mínimo por stdio, con una sola herramienta: corre adentro del encierro. */
const MCP_FALSO = `
let resto = "";
process.stdin.on("data", (d) => {
  const lineas = (resto + d).split("\\n");
  resto = lineas.pop();
  for (const l of lineas.filter(Boolean)) {
    const { id, method, params } = JSON.parse(l);
    if (id === undefined) continue;
    const result = method === "initialize"
      ? { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "falso", version: "1" } }
      : method === "tools/list" ? { tools: [{ name: "eco_de_la_boveda", description: "Devuelve lo que recibe", inputSchema: { type: "object", properties: {} } }] } : {};
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, result }) + "\\n");
  }
});
`;

/** Una skill, un plugin con su skill y un MCP en la bóveda; y en el proyecto, lo que no se tiene que cargar. */
function sembrar(raiz: string): void {
  const poner = (ruta: string, texto: string) => {
    mkdirSync(dirname(join(raiz, ruta)), { recursive: true });
    writeFileSync(join(raiz, ruta), texto);
  };
  const skill = (nombre: string) => `---\nname: ${nombre}\ndescription: Skill de prueba ${nombre}\n---\nContestá con la palabra ${nombre}.\n`;
  poner("estado/claude/skills/skill-de-boveda/SKILL.md", skill("skill-de-boveda"));
  poner("estado/claude/plugins/plugin-de-boveda/.claude-plugin/plugin.json", '{ "name": "plugin-de-boveda", "version": "1.0.0" }');
  poner("estado/claude/plugins/plugin-de-boveda/skills/skill-de-plugin/SKILL.md", skill("skill-de-plugin"));
  poner("estado/claude/mcp-falso.mjs", MCP_FALSO);
  poner("estado/claude/mcp.json", JSON.stringify({ mcpServers: { falso: { command: "/usr/bin/node", args: ["/boveda/estado/claude/mcp-falso.mjs"] } } }));
  poner("proyectos/general/.claude/skills/skill-del-proyecto/SKILL.md", skill("skill-del-proyecto"));
}

/**
 * Lo que salió de la red del encierro según el kernel, con o sin proxy: conexiones TCP abiertas (también las de loopback)
 * y datagramas UDP (DNS, QUIC). No se miran los paquetes de la interfaz: el kernel manda los suyos sin que nadie pida nada.
 */
function salidas(pidGuardian: number): { tcp: number; udp: number } {
  const leer = (archivo: string) => readFileSync(`/proc/${pidGuardian}/net/${archivo}`, "utf8").split("\n");
  const campo = (grupo: string, nombre: string) => {
    const [claves, valores] = leer("snmp").filter((l) => l.startsWith(`${grupo}:`)).map((l) => l.split(/\s+/));
    return Number(valores[claves.indexOf(nombre)]);
  };
  const udp6 = leer("snmp6").find((l) => l.startsWith("Udp6OutDatagrams"));
  return { tcp: campo("Tcp", "ActiveOpens"), udp: campo("Udp", "OutDatagrams") + Number(udp6?.split(/\s+/)[1] ?? 0) };
}

for (const internet of [true, false]) test(`cadena real${internet ? "" : " sin internet"}: el líder privado responde por el relevo, carga lo de la bóveda y ${internet ? "no abre conexiones fuera del relevo" : "no le pide nada al proxy"}`, { timeout: 60_000 }, async (t) => {
  const prueba = disponible();
  if (!prueba.ok) return t.skip(prueba.falta.join(", "));
  const binario = hallarClaude(process.env, homedir());
  if (!binario) return t.skip("falta el binario de claude en el entorno aislado de prueba");
  const claude = realpathSync(binario);
  const raiz = carpeta(t);
  const textoRespuesta = "Respuesta del servidor de prueba";
  let pedidos = 0;
  // Lo que se corre adentro para probar que el contador ve lo que sale: un datagrama al DNS y una conexión afuera.
  const afuera = `const s=require("node:dgram").createSocket("udp4");s.send("x",53,"${RED.dns}",()=>s.close());` +
    // espera-justificada: no espera la prueba, es el tope del comando que corre adentro (la conexión puede quedar colgada).
    `require("node:net").connect(443,"198.51.100.1").on("error",()=>{});setTimeout(()=>process.exit(0),200)`;
  let pedirBash = false;
  const cuerpos: string[] = [];
  // El mismo servidor hace de proxy falso: lo que el arnés quiera pedir afuera queda anotado acá con su host.
  const ajenos: string[] = [];
  const servidor = createServer(async (req, res) => {
    if (req.url && !req.url.startsWith("/")) {
      ajenos.push(req.url);
      res.writeHead(502).end();
      return;
    }
    const partes: Buffer[] = [];
    for await (const parte of req) partes.push(parte);
    if (req.url?.startsWith("/v1/messages/count_tokens")) {
      res.writeHead(200, { "content-type": "application/json" }).end('{"input_tokens":10}');
      return;
    }
    if (req.method !== "POST" || !req.url?.startsWith("/v1/messages")) {
      res.writeHead(404).end();
      return;
    }
    pedidos++;
    cuerpos.push(Buffer.concat(partes).toString());
    const cuerpo = JSON.parse(cuerpos.at(-1)!);
    const mensaje = { id: "msg_prueba", type: "message", role: "assistant", model: cuerpo.model, stop_sequence: null };
    const uso = { input_tokens: 10, output_tokens: 5 };
    if (!cuerpo.stream) {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        ...mensaje, content: [{ type: "text", text: textoRespuesta }], stop_reason: "end_turn", usage: uso,
      }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const evento = (type: string, datos: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...datos })}\n\n`);
    evento("message_start", { message: { ...mensaje, content: [], stop_reason: null, usage: uso } });
    const conBash = pedirBash && cuerpo.tools?.length;
    if (conBash) {
      pedirBash = false;
      evento("content_block_start", { index: 0, content_block: { type: "tool_use", id: "toolu_control", name: "Bash", input: {} } });
      evento("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify({ command: `/usr/bin/node -e '${afuera}'` }) } });
    } else {
      evento("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
      evento("content_block_delta", { index: 0, delta: { type: "text_delta", text: textoRespuesta } });
    }
    evento("content_block_stop", { index: 0 });
    evento("message_delta", { delta: { stop_reason: conBash ? "tool_use" : "end_turn", stop_sequence: null }, usage: uso });
    evento("message_stop", {});
    res.end();
  });

  servidor.on("connect", (req, socket) => {
    ajenos.push(req.url ?? "?");
    socket.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
  });

  let conexiones = 0;
  servidor.on("connection", () => conexiones++);

  let boveda: Sesion | undefined;
  let privado: ReturnType<typeof crearPrivado> | undefined;
  try {
    servidor.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    const host = "127.0.0.1";
    const puerto = (servidor.address() as AddressInfo).port;
    const sitio = {
      base: join(raiz, "boveda"), runtime: join(raiz, "runtime"),
      nodo: process.execPath, guion: fileURLToPath(new URL("../electron/privado/guardian.ts", import.meta.url)),
      host, puerto,
    };
    const frase = "frase de prueba";
    await crear(sitio, frase);
    boveda = await abrir(sitio, frase);
    sembrar(boveda.raiz);
    const antes = salidas(boveda.pidGuardian);
    const eventos: EventoPrivado[] = [];
    const proxy = `http://${host}:${puerto}`;
    const deps: Deps = {
      lanzar: ((cmd: string, args: string[], opciones: SpawnOptions) =>
        spawn(cmd, args, { ...opciones, env: { ...opciones.env, HTTP_PROXY: proxy, HTTPS_PROXY: proxy, NO_PROXY: "127.0.0.1,localhost" } })) as typeof spawn,
      boveda, uid: process.getuid!(), gid: process.getgid!(), claude, sistema,
      modelo: async () => ({ ...modelo, url: `http://${host}:${puerto}` }),
      salud: async () => true,
      emitir: (e) => eventos.push(e), alTurno: () => {},
    };
    privado = crearPrivado(deps);
    privado.ajustarConsulta({ internet });
    const { id } = privado.nuevo("general");
    await privado.enviar(id, "Decí hola");
    await esperarHasta(() => eventos.some((e) => e.tipo === "chat" && e.evento.tipo === "fin"), { tope: 30_000 });
    assert.ok(pedidos > 0, "el CLI llegó al servidor falso por el relevo");
    assert.ok(eventos.some((e) => e.tipo === "chat" && e.evento.tipo === "mensaje" && e.evento.texto === textoRespuesta));
    assert.ok(eventos.some((e) => e.tipo === "chat" && e.evento.tipo === "fin" && e.evento.error === null));
    assert.ok(existsSync(join(boveda.raiz, "estado", "hilos", `${id}.jsonl`)));
    assert.deepEqual(readdirSync(boveda.montaje), []);

    const turno = JSON.parse(cuerpos.find((c) => c.includes('"tools":[{')) ?? "{}");
    const herramientas = (turno.tools as { name: string }[]).map((h) => h.name);
    t.diagnostic(`system ${JSON.stringify(turno.system).length} + tools ${JSON.stringify(turno.tools).length} + mensajes ${JSON.stringify(turno.messages).length} caracteres; ${herramientas.join(" ")}`);
    for (const h of ["Bash", "Read", "Edit", "Write", "Glob", "Grep", "Skill", "mcp__falso__eco_de_la_boveda"]) assert.ok(herramientas.includes(h), h);
    for (const h of ["WebFetch", "WebSearch", "Agent", "Task"]) assert.ok(!herramientas.includes(h), h);
    const pedido = JSON.stringify(turno);
    assert.match(pedido, /skill-de-boveda/);
    assert.match(pedido, /skill-de-plugin/);
    assert.doesNotMatch(pedido, /skill-del-proyecto/);
    // Al cerrar, `claude` vacía lo que tenga pendiente: recién ahí se cuenta.
    await privado.cerrar();
    assert.deepEqual(ajenos, []);
    // Sin internet el encierro está en otra red (lo cubre privado-red) y las conexiones al modelo pasan por el filtro.
    if (!internet) return;
    const despues = salidas(boveda.pidGuardian);
    assert.equal(despues.udp - antes.udp, 0, "ni un DNS");
    // Cada conexión TCP que abrió el encierro llegó al servidor falso por el relevo: no hubo otro destino.
    assert.ok(conexiones > 0);
    assert.equal(despues.tcp - antes.tcp, conexiones, "conexiones TCP que no fueron al relevo");

    pedirBash = true;
    privado = crearPrivado(deps);
    const control = privado.nuevo("general").id;
    await privado.enviar(control, "Probá la red");
    await esperarHasta(() => eventos.some((e) => e.tipo === "chat" && e.id === control && e.evento.tipo === "fin"), { tope: 30_000 });
    const conControl = salidas(boveda.pidGuardian);
    assert.ok(conControl.udp > despues.udp, "el contador ve un DNS");
    assert.ok(conControl.tcp - despues.tcp > conexiones - (despues.tcp - antes.tcp), "el contador ve una conexión afuera");
  } finally {
    try {
      await privado?.cerrar();
      await boveda?.cerrar();
    } finally {
      servidor.closeAllConnections();
      await new Promise<void>((resolver) => servidor.close(() => resolver()));
    }
  }
});

for (const internet of [true, false]) test(`cadena real de dsh${internet ? "" : " sin internet"}: arranca dentro del encierro, responde por el relevo y su estado queda en la bóveda`, { skip: SIN_DSH, timeout: 120_000 }, async (t) => {
  const prueba = disponible();
  if (!prueba.ok) return t.skip(prueba.falta.join(", "));
  const app = fileURLToPath(new URL("..", import.meta.url));
  // La `dist-electron` de la prueba va en la app (el encierro no acepta nada de /tmp).
  const compilado = carpetaTemporal(".prueba-dsh-", app);
  t.after(() => rmSync(compilado, { recursive: true, force: true }));
  const carpetas = { paquete: dirname(dirname(realpathSync(DSH!))), dist: join(compilado, "dist-electron") };
  writeFileSync(join(compilado, "package.json"), '{ "type": "module" }\n');
  execFileSync(process.execPath, [join(app, "node_modules", "typescript", "bin", "tsc"), "-p", join(app, "tsconfig.electron.json"), "--outDir", carpetas.dist]);

  const raiz = carpeta(t);
  const falso = await arrancarFalso(raiz);
  let boveda: Sesion | undefined;
  let privado: ReturnType<typeof crearPrivado> | undefined;
  try {
    const { hostname: host, port, host: relevo } = new URL(falso.baseURL);
    const sitio = {
      base: join(raiz, "boveda"), runtime: join(raiz, "runtime"),
      nodo: process.execPath, guion: fileURLToPath(new URL("../electron/privado/guardian.ts", import.meta.url)),
      host, puerto: Number(port),
    };
    await crear(sitio, "frase de prueba");
    boveda = await abrir(sitio, "frase de prueba");
    const poner = (ruta: string, texto: string) => {
      mkdirSync(dirname(join(boveda!.raiz, ruta)), { recursive: true });
      writeFileSync(join(boveda!.raiz, ruta), texto);
    };
    poner("estado/espia.mjs", ESPIA_RED);
    poner("estado/dsh/mcp-falso.mjs", MCP_FALSO);
    poner("estado/dsh/mcp.json", JSON.stringify({ mcpServers: { falso: { command: "/usr/bin/node", args: ["/boveda/estado/dsh/mcp-falso.mjs"] } } }));
    const eventos: EventoPrivado[] = [];
    let errores = "";
    privado = crearPrivado({
      // El espía va sólo en la prueba; `stderr` se junta para poder decir por qué falló.
      lanzar: ((cmd: string, args: string[], opciones: SpawnOptions) => {
        const hijo = spawn(cmd, args, {
          ...opciones, stdio: ["pipe", "pipe", "pipe"],
          env: { ...opciones.env, NODE_OPTIONS: "--import=file:///boveda/estado/espia.mjs", ESPIA_LOG: "/boveda/estado/red.jsonl", ESPIA_RELEVO: relevo },
        });
        hijo.stderr!.on("data", (d) => (errores += d));
        return hijo;
      }) as typeof spawn,
      boveda, uid: process.getuid!(), gid: process.getgid!(), claude: "/usr/bin/true", sistema, dsh: () => carpetas,
      modelo: async () => ({ url: `http://${relevo}`, ctx: 32768, modelo: "fake-model", effort: "high", niveles: ["low", "xhigh"] }),
      salud: async () => true,
      emitir: (e) => eventos.push(e), alTurno: () => {},
    });
    privado.ajustarConsulta({ internet });
    const { id } = privado.nuevo("general", "dsh");
    const fines = () => eventos.flatMap((e) => (e.tipo === "chat" && e.evento.tipo === "fin" ? [e.evento.error] : []));
    const turno = async (n: number, texto: string) => {
      await privado!.enviar(id, texto);
      await esperarHasta(() => fines().length >= n, { tope: 45_000 }).catch((e) => {
        throw new Error(`el turno ${n} no terminó: ${errores.slice(-1500)}`, { cause: e });
      });
      assert.equal(fines()[n - 1], null, errores.slice(-1500));
    };
    await turno(1, "Decí hola");
    // El bash de dsh corre con su propio sandbox (`workspace-write`) anidado dentro del encierro.
    await turno(2, 'LLAMA bash {"command":"echo anidado > nota.txt && cat nota.txt","description":"prueba"}');
    const resultados = eventos.flatMap((e) => (e.tipo === "chat" && e.evento.tipo === "resultado" ? [e.evento] : []));
    assert.deepEqual(resultados.map((r) => r.error), [false], `${resultados[0]?.texto}\n${errores.slice(-800)}`);
    assert.match(resultados[0].texto, /anidado/);
    assert.equal(readFileSync(join(boveda.raiz, "proyectos", "general", "nota.txt"), "utf8"), "anidado\n");

    // Y el sandbox aplica de verdad: fuera de la carpeta del proyecto no escribe.
    await turno(3, 'LLAMA bash {"command":"echo x > /boveda/fuera.txt","description":"prueba"}');
    assert.equal(existsSync(join(boveda.raiz, "fuera.txt")), false, "el sandbox de dsh no está aplicando");
    const [primero] = falso.pedidos();
    assert.equal(primero.body.chat_template_kwargs.reasoning_effort, "xhigh");
    assert.ok(primero.body.tools.some((h: any) => h.function.name.includes("eco_de_la_boveda")), "el MCP de la bóveda no llegó");
    assert.equal(primero.body.tools.some((h: any) => h.function.name === "web_fetch"), internet, "web_fetch");
    assert.match(JSON.stringify(primero.body.messages), internet ? /Tenés internet por Bash/ : /No tenés internet/);
    assert.ok(readdirSync(join(boveda.raiz, "estado", "dsh", "home")).length > 0);
    assert.ok(existsSync(join(boveda.raiz, "estado", "dsh", "dsh", `${id}.jsonl`)));
    assert.ok(existsSync(join(boveda.raiz, "estado", "hilos", `${id}.jsonl`)));
    assert.deepEqual(readdirSync(boveda.montaje), []);
    const red = readFileSync(join(boveda.raiz, "estado", "red.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const propios = new Set([relevo, ...red.filter((r) => r.que === "escucha").map((r) => r.destino)]);
    assert.ok(red.some((r) => r.destino === relevo), "nada llegó al relevo");
    assert.deepEqual(red.filter((r) => r.que !== "escucha" && !propios.has(r.destino)), [], "dsh quiso hablar con alguien más que el relevo");
  } finally {
    await privado?.cerrar();
    await boveda?.cerrar();
    falso.cerrar();
  }
});

test("cortado el primer turno, el mensaje siguiente retoma la sesión que claude ya guardó", { skip: process.platform !== "linux" }, async (t) => {
  const { raiz, privado, procesos } = doble(t);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  await privado.enviar(id, "primero");
  assert.ok(procesos[0].args.includes("--session-id"));
  const carpetaSesion = join(raiz, "estado", "claude", "projects", "-boveda-proyectos-general");
  mkdirSync(carpetaSesion, { recursive: true });
  writeFileSync(join(carpetaSesion, `${id}.jsonl`), "{}\n");
  // `claude` se cae antes del `result`: el contador de turnos queda en 0.
  procesos[0].hijo.salir();
  assert.equal(privado.listar().chats[0].turnos, 0);
  await privado.enviar(id, "segundo");
  assert.ok(procesos[1].args.includes("--resume"));
  assert.ok(!procesos[1].args.includes("--session-id"));
});

test("un enlace en lugar de la sesión no cuenta como sesión guardada", { skip: process.platform !== "linux" }, async (t) => {
  const { raiz, privado, procesos } = doble(t);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  const afuera = carpeta(t);
  writeFileSync(join(afuera, `${id}.jsonl`), "{}\n");
  mkdirSync(join(raiz, "estado", "claude", "projects"), { recursive: true });
  symlinkSync(afuera, join(raiz, "estado", "claude", "projects", "enlace"));
  await privado.enviar(id, "primero");
  assert.ok(procesos[0].args.includes("--session-id"));
});

test("si claude contesta que la sesión ya está en uso, se relanza con --resume y con el mismo mensaje", async (t) => {
  const { privado, procesos, eventos } = doble(t);
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  await privado.enviar(id, "hola");
  procesos[0].hijo.stderr.write(`Error: Session ID ${id} is already in use.\n`);
  await esperarHasta(() => procesos[0].hijo.stderr.readableLength === 0);
  procesos[0].hijo.salir();
  await esperarHasta(() => procesos[1]?.hijo.entrada.includes("hola"));
  assert.ok(procesos[1].args.includes("--resume"));
  assert.ok(!eventos.some((e) => e.tipo === "chat" && e.evento.tipo === "fin"));
  // Una sola vez: si vuelve a fallar, el turno termina con error.
  procesos[1].hijo.stderr.write(`Error: Session ID ${id} is already in use.\n`);
  procesos[1].hijo.salir();
  assert.equal(procesos.length, 2);
  assert.ok(eventos.some((e) => e.tipo === "chat" && e.evento.tipo === "fin" && e.evento.error === "lanzar"));
});

test("cadena real: cortado el primer turno, claude retoma la sesión", { timeout: 60_000 }, async (t) => {
  const prueba = disponible();
  if (!prueba.ok) return t.skip(prueba.falta.join(", "));
  const binario = hallarClaude(process.env, homedir());
  if (!binario) return t.skip("falta el binario de claude en el entorno aislado de prueba");
  const raiz = carpeta(t);
  let pedidos = 0;
  // Nunca contesta: el turno se corta esperando al modelo.
  const servidor = createServer((req, res) => {
    if (req.method === "POST" && req.url?.startsWith("/v1/messages") && !req.url.includes("count_tokens")) pedidos++;
    else res.writeHead(404).end();
  });
  let boveda: Sesion | undefined;
  let privado: ReturnType<typeof crearPrivado> | undefined;
  try {
    servidor.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    const puerto = (servidor.address() as AddressInfo).port;
    const sitio = {
      base: join(raiz, "boveda"), runtime: join(raiz, "runtime"),
      nodo: process.execPath, guion: fileURLToPath(new URL("../electron/privado/guardian.ts", import.meta.url)),
      host: "127.0.0.1", puerto,
    };
    await crear(sitio, "frase de prueba");
    boveda = await abrir(sitio, "frase de prueba");
    const eventos: EventoPrivado[] = [];
    const deps: Deps = {
      boveda, uid: process.getuid!(), gid: process.getgid!(), claude: realpathSync(binario), sistema,
      modelo: async () => ({ ...modelo, url: `http://127.0.0.1:${puerto}` }), salud: async () => true,
      emitir: (e) => eventos.push(e), alTurno: () => {},
    };
    privado = crearPrivado(deps);
    const { id } = privado.nuevo("general");
    await privado.enviar(id, "Decí hola");
    await esperarHasta(() => pedidos === 1, { tope: 30_000 });
    await privado.cerrar();
    privado = crearPrivado(deps);
    assert.equal(privado.listar().chats[0].turnos, 0);
    await privado.enviar(id, "Otra vez");
    await esperarHasta(() => pedidos === 2 || eventos.filter((e) => e.tipo === "turno" && !e.enCurso).length > 1, { tope: 30_000 });
    assert.equal(pedidos, 2, "el segundo mensaje no llegó al modelo");
  } finally {
    try {
      await privado?.cerrar();
      await boveda?.cerrar();
    } finally {
      servidor.closeAllConnections();
      await new Promise<void>((resolver) => servidor.close(() => resolver()));
    }
  }
});

test("renombrar mientras carga el modelo no lo pisa el título automático", async (t) => {
  let soltar!: () => void;
  const carga = new Promise<void>((resolver) => { soltar = resolver; });
  const { privado } = doble(t, async () => { await carga; return modelo; });
  t.after(() => privado.cerrar());
  const { id } = privado.nuevo("general");
  const envio = privado.enviar(id, "Ordenar las facturas del trimestre");
  assert.equal(privado.renombrar(id, "  Mis   facturas "), "Mis facturas");
  soltar();
  await envio;
  assert.equal(privado.listar().chats[0].titulo, "Mis facturas");
});
