// Los chats que se manejan desde el celular (Claude Code Remote Control: `sdk-cli` con `bridgeSessionId`).
// Corren en esta máquina, pero Trama sólo los lee: salen en la barra (statusline), no se les escribe (cola,
// traer, MCP) y su chat muestra también lo que llegó de otra sesión y lo que trajo ReadNotifications.
import { after, before } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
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

const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "hilos-celular-")));
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.PROYECTOS_REGISTRY = path.join(tmp, "registry.json");
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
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
