// Lo que se escribe mientras un chat de Claude compacta llega al modelo una sola vez, con el claude falso de scripts/ (que, como el real, junta
// lo que le llegó mientras compactaba en un solo mensaje). Con el líder y la cola de verdad, cableados como en electron/nucleo.ts.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { esperarHasta as esperar } from "./esperar.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

// Con margen: en una máquina cargada el turno del falso (un proceso aparte) tarda más que el tope de siempre.
const esperarHasta = (cond: () => boolean) => esperar(cond, { tope: 15_000 });

const tmp = carpetaTemporal("hilos-compactar-cola-");
const DICHO = path.join(tmp, "dicho.jsonl");
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.HILOS_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
process.env.TRAMA_FALSO_TRANSCRIPT = "1";
process.env.TRAMA_FALSO_DICHO = DICHO;
process.env.TRAMA_FALSO_COMPACTA_MS = "1500";

const lider = await import("../electron/lider.ts");
const { crearCola, entroDesde } = await import("../electron/cola.ts");
type Ev = { sid: string; e: { tipo: string; texto?: string; ocupado?: boolean; error?: boolean; hace?: { que?: string } } };
const eventos: Ev[] = [];
const oyentes: ((x: Ev) => void)[] = [];
lider.alEvento((sid, e) => {
  const x = { sid, e: e as Ev["e"] };
  eventos.push(x);
  for (const f of oyentes) f(x);
});
after(() => lider.cerrarTodos(true));

const M = { modelo: "claude-opus-5-5", effort: "high" };
const PNG = { tipo: "image/png", datos: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==" };
const cuantos = (sid: string, tipo: string) => eventos.filter((x) => x.sid === sid && x.e.tipo === tipo).length;
/** Lo que le llegó al `claude` falso, mensaje por mensaje. */
const dichos = (sid: string): string[] =>
  readFileSync(DICHO, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { sid: string; texto: string })
    .filter((x) => x.sid === sid)
    .map((x) => x.texto);

/** Un líder que está compactando, con su cola: `mandar` es el que la prueba quiera. */
async function compactando(comando: string, mandar?: (texto: string) => Promise<void>) {
  const salidos: string[] = [];
  const cola = crearCola({
    disponible: (sid) => lider.disponible(sid),
    traer: async () => ({ ok: true }),
    mandar: async (sid, x) => {
      salidos.push(x.texto);
      if (mandar) return mandar(x.texto);
      await lider.mandar({ sid, texto: x.texto, imagenes: x.imagenes, modelo: x.modelo, effort: x.effort });
    },
    total: async (sid) => (await lider.conversacionLider({ sid, n: 1, completa: true })).total,
    textoError: (x) => ("motivo" in x ? x.motivo : String((x.error as Error).message)),
    guardar: async () => {},
    avisar: () => {},
    puedeEnTurno: (sid) => lider.puedeEnTurno(sid),
    enTurno: (sid, x) => lider.mandarDirecto({ sid, texto: x.texto, imagenes: x.imagenes, modelo: x.modelo, effort: x.effort }),
    verificar: (sid, texto, desde) => entroDesde((antes) => lider.conversacionLider({ sid, n: 500, antes, completa: true }), texto, desde),
    agrupar: 20,
    gracia: 300,
  });
  const sid = await lider.nuevo({ ...M, texto: "hola" });
  await esperarHasta(() => cuantos(sid, "fin") === 1);
  oyentes.push(({ sid: s, e }) => {
    if (s !== sid) return;
    if (e.tipo === "estado" && !e.ocupado) void cola.libre(sid);
    if (e.tipo === "entregado") cola.entro(sid, e.texto!);
    if (e.tipo === "fin") cola.finTurno(sid);
  });
  await lider.mandar({ sid, texto: comando, ...M });
  await esperarHasta(() => eventos.some((x) => x.sid === sid && x.e.hace?.que === "compactando"));
  return { sid, cola, salidos };
}

/** Dos mensajes que salen por separado hacia el motor, como los escribe la persona con un rato en el medio. */
async function dosEnCola(sid: string, cola: ReturnType<typeof crearCola>, imagenes?: (typeof PNG)[]) {
  cola.encolar(sid, { ...M, texto: "primero en cola" });
  await esperarHasta(() => lider.procDe(sid)?.directos === 1);
  cola.encolar(sid, { ...M, texto: "segundo en cola", ...(imagenes ? { imagenes } : {}) });
  await esperarHasta(() => lider.procDe(sid)?.directos === 2);
}

for (const conImagen of [false, true])
  test(`dos mensajes escritos mientras compacta${conImagen ? ", uno con imagen," : ""} entran una sola vez`, { timeout: 30_000 }, async () => {
    const { sid, cola, salidos } = await compactando("/compact");
    await dosEnCola(sid, cola, conImagen ? [PNG] : undefined);
    // El turno de /compact y el de lo que llegó mientras tanto.
    await esperarHasta(() => cuantos(sid, "fin") === 3);
    await esperarHasta(() => !cola.camino(sid).length && lider.procDe(sid)?.ocupado === false);
    assert.deepEqual(salidos, [], "la cola no lo manda de nuevo al terminar el turno");
    assert.deepEqual(cola.lista(sid), []);
    assert.deepEqual(eventos.filter((x) => x.sid === sid && x.e.tipo === "entregado").map((x) => x.e.texto), ["primero en cola", "segundo en cola"]);
    assert.equal(dichos(sid).filter((t) => t.includes("primero en cola")).length, 1);
    assert.equal(dichos(sid).filter((t) => t.includes("segundo en cola")).length, 1);
  });

test("si la entrega falla (el motor se cae al compactar y no vuelve a arrancar), los dos siguen en la cola, en orden y con su error", { timeout: 30_000 }, async () => {
  const { sid, cola, salidos } = await compactando("/compact morite", async () => {
    throw new Error("el motor no arrancó");
  });
  await dosEnCola(sid, cola);
  await esperarHasta(() => cola.error(sid) === "el motor no arrancó");
  assert.deepEqual(cola.lista(sid).map((x) => x.texto), ["primero en cola", "segundo en cola"]);
  assert.deepEqual(cola.camino(sid), []);
  assert.deepEqual(salidos, ["Mensaje 1 de 2:\nprimero en cola\n\n---\n\nMensaje 2 de 2:\nsegundo en cola"], "un solo intento, en el orden en que se escribieron");
});
