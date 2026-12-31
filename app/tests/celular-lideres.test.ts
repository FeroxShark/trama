// Los chats que se manejan desde el celular (Claude Code Remote Control: `sdk-cli` con `bridgeSessionId`).
// Corren en esta máquina, pero Trama sólo los lee: salen en la barra (statusline), no se les escribe (cola,
// traer, MCP) y su chat muestra también lo que llegó de otra sesión y lo que trajo ReadNotifications.
import { notaDeOtroChat, textoDeNota, textoDeOtraSesion } from "../electron/mensajes-otro-chat.ts";
import { after, before } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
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

const tmp = realpathSync(carpetaTemporal("hilos-celular-"));
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.PROYECTOS_REGISTRY = path.join(tmp, "registry.json");
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
const dicho = path.join(tmp, "dicho.jsonl");
process.env.TRAMA_FALSO_DICHO = dicho;
process.env.TRAMA_FALSO_MS = "10";
mkdirSync(process.env.HILOS_STATE, { recursive: true });
mkdirSync(process.env.HILOS_SESIONES, { recursive: true });
writeFileSync(process.env.PROYECTOS_REGISTRY, "{}");

const { esRemota, sesionesVivas } = await import("../electron/sesiones.ts");
const { leerStatusline } = await import("../electron/statusline.ts");
const lider = await import("../electron/lider.ts");

const PROYECTOS = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects");
const CARPETA = path.join(tmp, "proyecto-celular");
const sid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hijos: ChildProcess[] = [];

/** Lo que hace falta de `/proc/<pid>/stat` (campo 22) para que la sesión no se tome por pid reusado. */
const arranque = (pid: number) => readFileSync(`/proc/${pid}/stat`, "utf8").slice(readFileSync(`/proc/${pid}/stat`, "utf8").lastIndexOf(")") + 2).split(" ")[19];

/** Un proceso vivo de mentira (un `sleep` nuestro): la sesión lo apunta y lo que hace Trama no debe tocarlo. */
function vivo(): ChildProcess {
  const p = spawn("sleep", ["120"], { stdio: "ignore" });
  hijos.push(p);
  return p;
}

/** Escribe `sessions/<pid>.json` como lo hace Claude Code. */
function sesion(x: { id: number; pid: number; entrypoint?: string; kind?: string; bridge?: boolean; cwd?: string; status?: string }) {
  const archivo = path.join(process.env.HILOS_SESIONES!, `${x.pid}.json`);
  const ahora = Date.now();
  writeFileSync(
    archivo,
    JSON.stringify({
      sessionId: sid(x.id),
      pid: x.pid,
      name: "",
      cwd: x.cwd ?? CARPETA,
      kind: x.kind ?? "interactive",
      entrypoint: x.entrypoint ?? "sdk-cli",
      status: x.status ?? "idle",
      startedAt: ahora,
      updatedAt: ahora,
      procStart: x.pid > 1 && existsSync(`/proc/${x.pid}/stat`) ? arranque(x.pid) : "1",
      ...(x.bridge ? { bridgeSessionId: "session_no_se_muestra_nunca" } : {}),
    }),
  );
}

/** Un transcript de Claude Code en la carpeta de `CARPETA` (su `cwd`). */
function transcript(id: number, lineas: object[]) {
  const dir = path.join(PROYECTOS, CARPETA.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(dir, { recursive: true });
  // Sin líneas: el archivo queda vacío (0 bytes), como una sesión que el servicio abrió y no usó.
  writeFileSync(path.join(dir, `${sid(id)}.jsonl`), lineas.map((l) => JSON.stringify(l) + "\n").join(""));
}

const ts = (min: number) => new Date(Date.parse("2026-12-16T10:00:00Z") + min * 60_000).toISOString();
const usuario = (uuid: string, min: number, contenido: unknown, origen?: string) => ({
  type: "user",
  uuid,
  timestamp: ts(min),
  cwd: CARPETA,
  ...(origen ? { origin: { kind: origen } } : {}),
  message: { role: "user", content: contenido },
});
const asistente = (uuid: string, min: number, contenido: unknown[]) => ({
  type: "assistant",
  uuid,
  timestamp: ts(min),
  message: { id: `msg-${uuid}`, role: "assistant", model: "claude-opus-5-5", content: contenido, usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
});

before(() => {
  mkdirSync(CARPETA, { recursive: true });
});

after(() => {
  for (const h of hijos) h.kill("SIGKILL");
});

test("esRemota: sólo sdk-cli con id de puente; un worker `-p` sin puente no lo es", () => {
  assert.equal(esRemota({ entrypoint: "sdk-cli", bridgeSessionId: "session_x" }), true);
  assert.equal(esRemota({ entrypoint: "sdk-cli" }), false);
  assert.equal(esRemota({ entrypoint: "sdk-cli", bridgeSessionId: "" }), false);
  assert.equal(esRemota({ entrypoint: "cli", bridgeSessionId: "session_x" }), false);
});

test("barra: una remota con mensajes sale como terminal con la marca; sin mensajes, no; un worker sdk-cli sin puente, no", async () => {
  const pRem = vivo();
  const pVacia = vivo();
  const pWorker = vivo();
  sesion({ id: 1, pid: pRem.pid!, bridge: true });
  sesion({ id: 2, pid: pVacia.pid!, bridge: true });
  sesion({ id: 3, pid: pWorker.pid! });
  transcript(1, [usuario("u1", 0, "hola desde el celular"), asistente("a1", 1, [{ type: "text", text: "listo" }])]);
  transcript(2, []);
  const sl = await leerStatusline();
  const ids = sl.lideres.lideres.map((l) => l.id);
  assert.deepEqual(ids.filter((i) => i === sid(1)).length, 1, "la remota con mensajes aparece una vez");
  const r = sl.lideres.lideres.find((l) => l.id === sid(1))!;
  assert.equal(r.origen, "terminal", "se lee, como una terminal");
  assert.equal(r.remota, true);
  assert.equal(ids.includes(sid(2)), false, "una remota vacía no se muestra");
  assert.equal(ids.includes(sid(3)), false, "un worker sdk-cli sin puente no se muestra");
  assert.equal(sl.lideres.lideres.find((l) => l.id === sid(1))!.pid, pRem.pid);
  assert.equal(JSON.stringify(sl).includes("session_no_se_muestra_nunca"), false, "el id del puente no sale a la ventana");
});

test("remota muerta: no es caída (no aparece como líder «caído» ni en caidos)", async () => {
  // Un pid que no existe: la sesión quedó sin proceso (el celular se cerró).
  sesion({ id: 4, pid: 2_000_000_000, bridge: true });
  transcript(4, [usuario("u4", 0, "ya no está")]);
  const sl = await leerStatusline();
  assert.equal(sl.lideres.lideres.some((l) => l.id === sid(4)), false);
  assert.equal((sl.lideres.caidos ?? []).some((c) => c.id === sid(4)), false);
});

test("traer y la cola: una remota no se trae ni se le escribe; su proceso queda como estaba", async () => {
  const p = vivo();
  sesion({ id: 5, pid: p.pid!, bridge: true });
  transcript(5, [usuario("u5", 0, "hola")]);
  assert.equal(await lider.seguidoDesdeCelular(sid(5)), true);
  assert.equal(await lider.disponible(sid(5)), "celular");
  const r = await lider.traer({ sid: sid(5), modelo: "claude-opus-5-5", effort: "medium" });
  assert.deepEqual(r, { ok: false, motivo: "abierto" });
  assert.equal(p.exitCode, null, "no lo mató");
  assert.ok(p.pid && (await sesionesVivas()).some((s) => s.id === sid(5)), "sigue vivo");
});

test("seguir acá en un chat nuevo: el del celular queda como estaba y el nuevo espera el pedido", { timeout: 20_000 }, async () => {
  const { nombresChats } = await import("../electron/titulo-fijo.ts");
  const p = vivo();
  sesion({ id: 11, pid: p.pid!, bridge: true });
  transcript(11, [usuario("u11", 0, "Arreglá el login de la tienda demo."), asistente("a11", 1, [{ type: "text", text: "Listo el botón." }])]);
  const archivo = path.join(PROYECTOS, CARPETA.replace(/[^A-Za-z0-9]/g, "-"), `${sid(11)}.jsonl`);
  const antes = readFileSync(archivo, "utf8");
  await nombresChats.titulo(sid(11), "el del login");
  await nombresChats.anclar(sid(11), true);
  // El pedido tal como llega del celular, por la tailnet.
  const nucleo = await import("../electron/nucleo.ts");
  nucleo.armarNucleo();
  const nuevo = (await nucleo.llamarRemoto("lider:seguirCon", [{ sid: sid(11), modelo: "claude-opus-5-5", effort: "medium" }], "cel", "100.64.0.9", { tailnet: true })) as string;
  try {
    assert.notEqual(nuevo, sid(11));
    const n = await nombresChats.leer();
    assert.equal(n.titulos[sid(11)], "el del login");
    assert.equal(n.titulos[nuevo], "↳ el del login", "no quedan dos con el mismo nombre");
    assert.deepEqual([n.anclados.includes(sid(11)), n.anclados.includes(nuevo)], [true, false], "el de antes sigue fijado");
    assert.equal((await lider.lideresApp()).find((l) => l.sid === nuevo)?.cwd, CARPETA);
    assert.equal(p.exitCode ?? p.signalCode, null, "no lo paró");
    assert.equal(readFileSync(archivo, "utf8"), antes, "no le escribió");
    assert.equal(await lider.disponible(sid(11)), "celular");
    const dijo = () => (existsSync(dicho) ? readFileSync(dicho, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { sid: string; texto: string }) : []);
    await esperarHasta(() => dijo().some((d) => d.sid === nuevo));
    const texto = dijo().find((d) => d.sid === nuevo)!.texto;
    assert.match(texto, /Arreglá el login de la tienda demo\./);
    assert.match(texto, /sigue abierta en la app de Claude/);
    assert.match(texto, /esperá el próximo mensaje/);
    assert.equal(dijo().some((d) => d.sid === sid(11)), false);
  } finally {
    await lider.cerrarTodos(true);
  }
});

test("el chat: lo que llegó de otra sesión y lo que trajo ReadNotifications también se lee", async () => {
  const p = vivo();
  sesion({ id: 6, pid: p.pid!, bridge: true });
  transcript(6, [
    usuario("u6", 0, "<cross-session-message from-name=\"ana-b\">¿avanzó el plan?</cross-session-message>", "peer"),
    asistente("a6", 1, [{ type: "tool_use", id: "tool-1", name: "ReadNotifications", input: {} }]),
    usuario("u7", 2, [{ type: "tool_result", tool_use_id: "tool-1", content: "Mensaje de ana-b: sí, mañana lo cierro" }]),
    asistente("a7", 3, [{ type: "text", text: "Bien, lo anoto." }]),
  ]);
  const pag = await lider.conversacionLider({ sid: sid(6), n: 50 });
  const peer = pag.mensajes.find((m) => m.origen === "peer");
  assert.ok(peer, "el mensaje de otra sesión está en el chat");
  assert.match(peer.texto, /avanzó el plan/);
  const uso = pag.mensajes.flatMap((m) => m.det ?? []).find((d) => d.nombre === "ReadNotifications");
  assert.ok(uso, "la llamada a ReadNotifications está");
  assert.match(String(uso.resultado?.texto ?? ""), /mañana lo cierro/, "y su resultado se lee");
  assert.equal(pag.mensajes.at(-1)?.texto, "Bien, lo anoto.");
});

const NOTA_INVENTADA = [
  '<cross-session-message from-session="8f3c2a1e-0000-4000-8000-000000000001">',
  "  This came from another Claude session. Reply with SendMessage.",
  '  <cited author="user" ts="2026-12-16T10:00:00Z">Decile que lo cierro hoy</cited>',
  "  <note>",
  "    Hola, te saluda Ana desde Claude Duet.",
  "  </note>",
  "</cross-session-message>",
].join("\n");

test("notas de otro chat: la nota sin sangría y las citas del dueño, sin el id de la sesión; sin <note>, null", () => {
  const x = notaDeOtroChat(NOTA_INVENTADA);
  assert.deepEqual(x, { nota: "Hola, te saluda Ana desde Claude Duet.", citas: ["Decile que lo cierro hoy"] });
  assert.equal(textoDeNota(x!).includes("8f3c2a1e"), false, "el id de la otra sesión no se muestra");
  assert.equal(notaDeOtroChat('<cross-session-message from-session="x">texto</cross-session-message>'), null);
  assert.equal(textoDeOtraSesion('<cross-session-message from-name="ana-b">¿Va?</cross-session-message>\n\nThis came from another Claude session.'), "¿Va?");
  assert.equal(textoDeOtraSesion("sin etiqueta"), "sin etiqueta");
});

test("el chat: la nota de ReadNotifications es una tarjeta de otro chat, antes de la respuesta; la cola no se dibuja", async () => {
  const p = vivo();
  sesion({ id: 7, pid: p.pid!, bridge: true });
  transcript(7, [
    { type: "user", uuid: "q7", timestamp: ts(1), cwd: CARPETA, origin: { kind: "task-notification" }, message: { role: "user", content: "<task-notification>\n<task-type>queued-remote-notifications</task-type>\n</task-notification>" } },
    asistente("a7", 2, [{ type: "tool_use", id: "tool-7", name: "ReadNotifications", input: {} }]),
    { type: "user", uuid: "r7", timestamp: ts(3), cwd: CARPETA, toolUseResult: { notifications: [{ notification_id: "n1", origin: "mcp_send_message", queued_at: ts(1), content: NOTA_INVENTADA }], remaining: 0 }, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tool-7", content: "1 notificación" }] } },
    asistente("a8", 4, [{ type: "text", text: "Listo, se lo digo." }]),
  ]);
  const pag = await lider.conversacionLider({ sid: sid(7), n: 50 });
  const i = pag.mensajes.findIndex((m) => m.origen === "otro-chat");
  assert.ok(i >= 0, "la tarjeta de otro chat está");
  assert.match(pag.mensajes[i]!.texto, /Hola, te saluda Ana desde Claude Duet\./);
  assert.match(pag.mensajes[i]!.texto, /Decile que lo cierro hoy/);
  assert.equal(pag.mensajes.some((m) => m.texto.includes("queued-remote-notifications")), false, "la cola no se dibuja");
  assert.equal(pag.mensajes[i - 1]!.herramientas.some((h) => h.includes("ReadNotifications")), true, "y va después de la lectura");
  assert.equal(pag.mensajes[i + 1]!.texto, "Listo, se lo digo.", "antes de la respuesta");
  assert.equal(JSON.stringify(pag).includes("8f3c2a1e"), false, "el id de la otra sesión no sale");
});

test("sin <note> la lectura queda como hoy: sin tarjeta y con su cola", async () => {
  const p = vivo();
  sesion({ id: 9, pid: p.pid!, bridge: true });
  transcript(9, [
    { type: "user", uuid: "q9", timestamp: ts(1), cwd: CARPETA, origin: { kind: "task-notification" }, message: { role: "user", content: "<task-notification>\n<task-type>queued-remote-notifications</task-type>\n</task-notification>" } },
    asistente("a9", 2, [{ type: "tool_use", id: "tool-9", name: "ReadNotifications", input: {} }]),
    { type: "user", uuid: "r9", timestamp: ts(3), cwd: CARPETA, toolUseResult: { notifications: [{ origin: "mcp_send_message", content: "<cross-session-message>sin nota</cross-session-message>" }], remaining: 0 }, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "tool-9", content: "x" }] } },
  ]);
  const pag = await lider.conversacionLider({ sid: sid(9), n: 50 });
  assert.equal(pag.mensajes.some((m) => m.origen === "otro-chat"), false);
  assert.equal(pag.mensajes.some((m) => m.texto.includes("queued-remote-notifications")), true);
});

test("mandar_mensaje a un chat del celular: error claro (no se encola)", async () => {
  const { textoT } = await import("../electron/errores.ts");
  const p = vivo();
  sesion({ id: 10, pid: p.pid!, bridge: true });
  transcript(10, [usuario("u10", 0, "hola")]);
  assert.equal(await lider.seguidoDesdeCelular(sid(10)), true);
  // El texto lo arma la ventana (i18n): acá se ve la clave del error.
  assert.match(textoT("main.mcpLiderCelular", { v: sid(10).slice(0, 40) }), /main\.mcpLiderCelular/);
});
