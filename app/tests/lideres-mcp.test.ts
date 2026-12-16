// electron/lideres-mcp.ts: lo que el MCP de Trama ve de los líderes (listar, leer, por nombre y abrir), con datos de mentira.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { carpetaBoveda, leerLider, listarLideres, resolverLider, type DepsLideres, type LiderVisto, type MensajeCrudo } from "../electron/lideres-mcp.ts";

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

test("por nombre: igual sin mayúsculas ni tildes, o único que lo contiene; con cero o varios, tira con los candidatos", async () => {
  const d = deps([lider(1, { nombre: "Canto Estudio" }), lider(2, { nombre: "Canto Estudio móvil" }), lider(3, { nombre: "Menú" }), lider(4, { nombre: "Secreto", cwd: boveda })]);
  assert.equal((await resolverLider(d, "  canto estudio ")).sid, sid(1), "el igual gana aunque otro lo contenga");
  assert.equal((await resolverLider(d, "MENU")).sid, sid(3));
  assert.equal((await resolverLider(d, "móvil")).sid, sid(2));
  assert.equal((await resolverLider(d, sid(3))).sid, sid(3));
  await assert.rejects(resolverLider(d, "canto"), (e: Error) => /ambiguo/.test(e.message) && e.message.includes(sid(1)) && e.message.includes(sid(2)) && /proyecto demo/.test(e.message) && !e.message.includes(sid(3)));
  await assert.rejects(resolverLider(d, "nada"), (e: Error) => /ningún líder/.test(e.message) && e.message.includes(sid(3)) && !e.message.includes("Secreto"));
  for (const privado of ["Secreto", sid(4)]) await assert.rejects(resolverLider(d, privado), (e: Error) => !e.message.includes(sid(4)));
  const dos = deps([lider(1, { nombre: "Igual" }), lider(2, { nombre: "igual" })]);
  await assert.rejects(resolverLider(dos, "Igual"), /ambiguo/);
});

test("leer: los últimos n, con autor y tope de texto, sin mensajes que eran sólo herramientas", async () => {
  const ms: MensajeCrudo[] = [
    ...Array.from({ length: 8 }, (_, i) => ({ rol: "user", texto: `m${i}`, ts: hace(20 - i) })),
    { rol: "assistant", texto: "", ts: hace(2) },
    { rol: "assistant", texto: "x".repeat(3000), ts: hace(1) },
    { rol: "user", texto: "Mensaje de lider-b (por el MCP de Trama):\n\nhola", ts: hace(0.5) },
  ];
  const d = deps([lider(1), lider(2, { nombre: "Secreto", cwd: boveda })], { [sid(1)]: ms, [sid(2)]: ms });
  const r = await leerLider(d, { lider: sid(1) });
  assert.equal(r.mensajes.length, 6);
  assert.deepEqual(r.mensajes.map((m) => m.autor), ["dueño", "dueño", "dueño", "dueño", "lider", "aviso"]);
  assert.equal(r.mensajes[4]!.texto.length, 2000);
  assert.equal((await leerLider(d, { lider: "Líder 1", n: 30 })).mensajes.length, 10);
  for (const n of [0, 31, 1.5]) await assert.rejects(leerLider(d, { lider: sid(1), n }), /n inválido/);
  await assert.rejects(leerLider(d, { lider: sid(2) }), /no hay un líder/);
  await assert.rejects(leerLider(d, { lider: "secreto" }), /ningún líder/);
});
