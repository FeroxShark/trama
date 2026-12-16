// electron/lideres-mcp.ts: lo que el MCP de Trama ve de los líderes (listar, leer, por nombre y abrir), con datos de mentira.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { carpetaBoveda, listarLideres, type DepsLideres, type LiderVisto, type MensajeCrudo } from "../electron/lideres-mcp.ts";

const AHORA = Date.parse("2026-12-16T12:00:00Z");
const hace = (h: number) => new Date(AHORA - h * 3600_000).toISOString();
const sid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const boveda = carpetaBoveda({}, path.resolve("casa"));
const lider = (n: number, x: Partial<LiderVisto> = {}): LiderVisto => ({ sid: sid(n), nombre: `Líder ${n}`, proyecto: "demo", modelo: "claude-opus-5-5", ocupado: false, pide: false, vivo: false, actividad: (AHORA - n * 3600_000) / 1000, ...x });
const deps = (ls: LiderVisto[], ms: Record<string, MensajeCrudo[]> = {}): DepsLideres => ({ lideres: async () => ls, mensajes: async (s) => ms[s] ?? [], boveda, ahora: () => AHORA });

test("listar: estado y horas; sin `todos` sólo vivos y de las últimas 48 h; lo de la bóveda nunca", async () => {
  const ls = [
    lider(1, { ocupado: true, vivo: true }),
    lider(2),
    lider(3),
    lider(100),
    lider(101, { vivo: true, proyecto: "otro" }),
    lider(4, { nombre: "Secreto", cwd: path.join(boveda, "x"), vivo: true }),
  ];
  const d = deps(ls, {
    [sid(2)]: [{ rol: "user", texto: "hacé X", ts: hace(3) }, { rol: "assistant", texto: "", ts: hace(2.5) }, { rol: "assistant", texto: "¿Y o Z?", ts: hace(2) }],
    [sid(3)]: [{ rol: "assistant", texto: "listo", ts: hace(5) }, { rol: "user", texto: "gracias", ts: hace(4) }, { rol: "user", texto: "[Aviso automático de Trama] Worker", ts: hace(3) }],
  });
  const r = await listarLideres(d);
  assert.deepEqual(r.map((l) => [l.sid, l.estado]), [[sid(1), "trabajando"], [sid(2), "esperando_al_dueño"], [sid(3), "inactivo"], [sid(101), "inactivo"]]);
  assert.deepEqual([r[1]!.ultimo_lider, r[1]!.ultima_respuesta], [hace(2), hace(3)]);
  assert.equal(r[2]!.ultima_respuesta, hace(4), "un aviso no es respuesta del dueño");
  assert.deepEqual((await listarLideres(d, { todos: true })).map((l) => l.sid), [1, 2, 3, 100, 101].map(sid));
  assert.deepEqual((await listarLideres(d, { proyecto: "OTRO" })).map((l) => l.sid), [sid(101)]);
  const muchos = Array.from({ length: 70 }, (_, i) => lider(i + 1));
  assert.equal((await listarLideres(deps(muchos), { todos: true })).length, 60);
});
