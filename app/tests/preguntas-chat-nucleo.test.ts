// El recorrido entero de una pregunta contestada escribiendo en el chat: los canales de nucleo.ts, el `claude` falso (que absorbe el
// mensaje como el real), el CLI `tablero` de verdad en un tmp y la herramienta del MCP.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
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

const raiz = path.join(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-preguntas-");
const real = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && d !== real && !d.startsWith(`${real}/`)).join(":");
process.env.HOME = path.join(tmp, "casa");
mkdirSync(process.env.HOME);
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "PA_WORKER", "PA_JEFE", "PA_JEFE_ID"]) delete process.env[k];
const tableroSh = path.join(tmp, "tablero");
writeFileSync(tableroSh, `#!/bin/sh\nexec "${process.execPath}" "${path.join(raiz, "electron", "cli", "tablero.ts")}" "$@"\n`, { mode: 0o755 });
Object.assign(process.env, {
  HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa"),
  HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"), HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"), HILOS_HISTORIAL: "0", HILOS_CLAUDE_SETTINGS: path.join(tmp, "claude-settings.json"),
  HILOS_TABLERO: tableroSh, TABLERO_DIR: path.join(tmp, "tablero-dir"), PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
  TRAMA_FALSO_MS: "1", TRAMA_FALSO_DICHO: path.join(tmp, "dicho.jsonl"),
});

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
const { llamarHerramienta } = await import("../electron/cli/mcp-trama.ts");
nucleo.armarNucleo();
after(() => lider.cerrarTodos(true));

const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<any>;
const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const tope = { tope: 15_000 };
const dichos = (sid: string) => readFileSync(process.env.TRAMA_FALSO_DICHO!, "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((x) => x.sid === sid).map((x) => x.texto as string);
const contestar = (sid: string, respuestas: object[], env = {}) => llamarHerramienta("contestar_pregunta", { respuestas }, { pa: async () => ({ rc: 1, out: "", err: "" }), motor: (c, a) => pedir(c, ...a) }, { PA_JEFE_ID: sid, ...env });
const pregunta = async (texto: string) => {
  const sid = await lider.nuevo({ ...MODELO, texto, carpeta: carpetaTemporal("p-", tmp) });
  await esperarHasta(() => lider.pendientes(sid).length === 1, tope);
  return { sid, id: lider.pendientes(sid)[0]!.id };
};
const libre = (sid: string) => esperarHasta(() => lider.procDe(sid)?.ocupado === false, tope);

test("AskUserQuestion abierta + mensaje en el chat: al líder le llega ya, con la nota; contesta dos de tres y tocar la tarjeta todavía sirve", { timeout: 60_000 }, async () => {
  const { sid, id } = await pregunta("tres preguntas");
  const t0 = Date.now();
  await pedir("lider:encolar", { sid, texto: "postgres, y publicar ya. ¿Cómo viene el logo?", ...MODELO });
  await libre(sid);
  assert.ok(Date.now() - t0 < 6000, "no espera los 8 s de agrupar ni a que se conteste la pregunta");
  const [, llego] = dichos(sid);
  assert.match(llego!, /^\[trama\] Nota interna/);
  assert.ok(llego!.includes(`- id "${id}#2"`) && llego!.endsWith("\n\npostgres, y publicar ya. ¿Cómo viene el logo?"));
  // Nadie la dio por contestada: sigue abierta, cuenta como que espera a la persona y no hay ninguna respuesta guardada.
  assert.equal(lider.procDe(sid)!.pide, true);
  assert.deepEqual(lider.pendientes(sid)[0]!.contestadas, {});

  await assert.rejects(contestar(sid, [{ id: `${id}#0`, texto: "sqlite" }]), /no está en ningún mensaje/);
  await assert.rejects(contestar(sid, [{ id: "ajena#0", texto: "postgres" }]), /no hay una pregunta abierta/);
  await assert.rejects(contestar(sid, [{ id: `${id}#0`, texto: "postgres" }], { PA_WORKER: "1" }), /un worker/);
  const r = await contestar(sid, [{ id: `${id}#0`, texto: "postgres", opciones: ["Postgres"] }, { id: `${id}#1`, texto: "publicar ya" }]);
  assert.doesNotMatch(r, /NO se contestó/);
  await assert.rejects(contestar(sid, [{ id: `${id}#0`, texto: "postgres" }]), /ya está contestada/);
  assert.deepEqual(lider.pendientes(sid)[0]!.contestadas, { "¿Qué base usamos?": "Postgres", "¿Lo publico hoy?": "publicar ya" });
  assert.equal(lider.procDe(sid)!.pide, true);

  const antes = dichos(sid).length;
  await pedir("lider:permiso", { sid, id, ok: true, respuestas: { "¿Qué base usamos?": "Postgres", "¿Lo publico hoy?": "publicar ya", "¿Qué idioma va primero?": "Inglés" } });
  assert.deepEqual([lider.pendientes(sid), lider.procDe(sid)!.pide], [[], false], "baja de las pendientes y de los contadores");
  await esperarHasta(() => dichos(sid).length > antes, tope);
  assert.equal(dichos(sid).at(-1), "Respuesta a tu pregunta «¿Qué idioma va primero?»: Inglés");
  await libre(sid);
  assert.ok(existsSync(path.join(tmp, "estado", "preguntas-chat.json")));
});

test("un mensaje de otro chat o un aviso de Trama no suelta la pregunta ni cuenta como dicho por la persona", { timeout: 60_000 }, async () => {
  const { sid, id } = await pregunta("tres preguntas");
  await pedir("lider:encolarAgente", { sid, texto: "postgres" });
  assert.equal(lider.frenadoPorPregunta(sid), true);
  await assert.rejects(contestar(sid, [{ id: `${id}#0`, texto: "postgres" }]), /no hay una pregunta abierta/);
  lider.responderPermiso(sid, id, { ok: false });
  await libre(sid);
  assert.equal(lider.procDe(sid)!.pide, false, "por el camino de siempre no queda nada abierto");
});

test("tablero: el líder guarda la respuesta en el item con el texto literal, sin otro turno; lo que no contesta queda abierto", { timeout: 60_000 }, async () => {
  const cli = (...a: string[]) => execFileSync(tableroSh, a, { encoding: "utf8" });
  const agregar = (t: string) => Number(cli("agregar", "--columna", "espera-dueno", "--tipo", "pregunta", "--opcion", "El de correo", "--opcion", "El de chat", "--defecto", "a", t).trim());
  const [a, b, ajena] = [agregar("¿Qué canal se apaga?"), agregar("¿Y cuál queda?"), agregar("¿De otro chat?")];
  const ver = (n: number) => JSON.parse(cli("listar", "--columna", "espera-dueno", "--json")).find((i: { id: number }) => i.id === n);
  const sid = await lider.nuevo({ ...MODELO, texto: "hola", carpeta: carpetaTemporal("p-", tmp) });
  await libre(sid);
  // Con los relojes del CLI en segundos, el mensaje es posterior.
  await pedir("lider:mandar", { sid, texto: "apagá el de correo, después vemos el resto", preguntas: [a, b], ...MODELO });
  await libre(sid);
  assert.match(dichos(sid).at(-1)!, new RegExp(`- id "#${a}": ¿Qué canal se apaga\\? \\(opciones: El de correo \\| El de chat\\)`));
  assert.ok(!ver(a).respuesta, "mandar el mensaje no guarda ninguna respuesta");
  const antes = await pedir("tablero:esperan");
  const n = dichos(sid).length;
  await assert.rejects(contestar(sid, [{ id: `#${ajena}`, texto: "el de correo" }]), /no hay una pregunta abierta/);
  await contestar(sid, [{ id: `#${a}`, texto: "apagá el de correo", opciones: ["el de correo"] }]);
  assert.deepEqual([ver(a).respuesta.texto, ver(a).respuesta.opcion_texto], ["apagá el de correo", "El de correo"]);
  assert.ok(!ver(b).respuesta);
  assert.equal(await pedir("tablero:esperan"), antes - 1);
  await assert.rejects(contestar(sid, [{ id: `#${a}`, texto: "apagá el de correo" }]), /no hay una pregunta abierta/);
  assert.equal(lider.procDe(sid)!.ocupado, false);
  assert.equal(dichos(sid).length, n, "al líder no le llega un segundo aviso");
});

test("contestada desde otro aparato: la segunda respuesta se rechaza (viva o suelta) y no le llega al líder", { timeout: 60_000 }, async () => {
  const { sid, id } = await pregunta("tres preguntas");
  const con = (base: string) => ({ sid, id, ok: true, respuestas: { "¿Qué base usamos?": base, "¿Lo publico hoy?": "No", "¿Qué idioma va primero?": "Inglés" } });
  await pedir("lider:permiso", con("Postgres"));
  await assert.rejects(pedir("lider:permiso", con("SQLite")), /pedidoYaCerrado/);
  await libre(sid);

  const otra = await pregunta("tres preguntas");
  await pedir("lider:encolar", { sid: otra.sid, texto: "después lo veo", ...MODELO });
  await libre(otra.sid);
  const r = await Promise.allSettled([pedir("lider:permiso", { ...con("Postgres"), ...otra }), pedir("lider:permiso", { ...con("SQLite"), ...otra })]);
  assert.deepEqual(r.map((x) => x.status), ["fulfilled", "rejected"]);
  await esperarHasta(() => dichos(otra.sid).some((x) => x.includes("»: Postgres")), tope);
  assert.ok(!dichos(otra.sid).some((x) => x.includes("»: SQLite")));
  await libre(otra.sid);
});

test("tablero: desde la tarjeta de un chat no se pisa lo que ya se contestó en otro lado", { timeout: 60_000 }, async () => {
  const cli = (...a: string[]) => execFileSync(tableroSh, a, { encoding: "utf8" });
  const n = Number(cli("agregar", "--columna", "espera-dueno", "--tipo", "pregunta", "--opcion", "Rojo", "--opcion", "Azul", "--defecto", "a", "¿De qué color va el botón?").trim());
  await pedir("tablero:responder", n, { tipo: "pregunta", opcion: "a", siAbierta: true });
  await assert.rejects(pedir("tablero:responder", n, { tipo: "pregunta", opcion: "b", siAbierta: true }), /pedidoYaCerrado/);
  assert.equal(JSON.parse(cli("listar", "--columna", "espera-dueno", "--json")).find((i: { id: number }) => i.id === n).respuesta.opcion, "a");
  await pedir("tablero:responder", n, { tipo: "pregunta", opcion: "b" });
});

// Va último: `alEvento` tiene un solo oyente y acá se lo saca al núcleo.
test("el líder retira una que ya no hace falta y las demás siguen; al cerrar el chat no queda ninguna abierta", { timeout: 60_000 }, async () => {
  const { sid, id } = await pregunta("tres preguntas");
  await pedir("lider:encolar", { sid, texto: "seguí con otra cosa", ...MODELO });
  await libre(sid);
  await contestar(sid, [{ id: `${id}#0`, retirar: true }]);
  assert.deepEqual(lider.pendientes(sid)[0]!.retiradas, ["¿Qué base usamos?"]);
  await assert.rejects(contestar(sid, [{ id: `${id}#0`, texto: "seguí con otra cosa" }]), /ya la retiraste/);
  const vistos: { tipo: string }[] = [];
  lider.alEvento((s, e) => void (s === sid && vistos.push(e)));
  await lider.cerrar(sid);
  assert.deepEqual(lider.pendientes(sid), []);
  assert.ok(vistos.some((e) => e.tipo === "permisoFuera"), "la tarjeta se va de las vistas abiertas");
  await assert.rejects(pedir("lider:permiso", { sid, id, ok: true, respuestas: {} }), /pedidoYaCerrado/);
});
