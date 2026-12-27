// Dos pantallas del tablero a la vez (la PC y el celular) contra un mismo almacén: cada una es el `src/datos/tocado.ts`
// de verdad, cargado dos veces, con un puente de mentira hacia `electron/pendientes.ts`. Lo que se contesta en una
// no pisa lo de la otra, y lo que se borra en una no revive.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { almacenPendientes } from "../electron/pendientes.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    const pantalla = ctx.parentURL ? new URL(ctx.parentURL).searchParams.get("pantalla") : null;
    if (pantalla && (spec === "../puente" || spec === "../modo")) return { url: `doble:${spec.slice(3)}?pantalla=${pantalla}`, shortCircuit: true };
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.startsWith("file:")) {
      const f = path.join(path.dirname(fileURLToPath(ctx.parentURL)), `${spec}.ts`);
      if (existsSync(f)) return { url: pathToFileURL(f).href, shortCircuit: true };
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith("doble:")) return next(url, ctx);
    const u = new URL(url);
    const source = u.pathname === "modo" ? "export const MODO = { fixtures: false };" : `export const main = globalThis.__pantallas[${JSON.stringify(u.searchParams.get("pantalla"))}];`;
    return { format: "module", source, shortCircuit: true };
  },
});

type Tocado = typeof import("../src/datos/tocado.ts");

const dir = carpetaTemporal("hilos-dos-pantallas-");
test.after(() => rmSync(dir, { recursive: true, force: true }));

let serie = 0;
/** Un almacén (el motor) y las pantallas que se le cuelgan. `deja`: lo que viaja por el canal, como texto. */
async function armar(archivo = path.join(dir, `p${++serie}.json`)) {
  const almacen = almacenPendientes(archivo, async (a, texto) => writeFileSync(a, texto));
  const oyentes = new Set<() => void>();
  const enCurso = new Set<Promise<unknown>>();
  const seguir = <T>(p: Promise<T>): Promise<T> => {
    enCurso.add(p);
    void p.finally(() => enCurso.delete(p)).catch(() => {});
    return p;
  };
  const viaje = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
  const g = globalThis as unknown as { __pantallas?: Record<string, unknown> };
  g.__pantallas ??= {};

  async function pantalla() {
    const nombre = `n${++serie}`;
    const red = { cortada: false };
    g.__pantallas![nombre] = {
      pendientes: {
        leer: () => seguir(almacen.leer().then(viaje)),
        guardar: (x: unknown) => {
          if (red.cortada) return Promise.reject(new Error("sin red"));
          return seguir(
            almacen.guardar(viaje(x)).then(() => {
              for (const f of oyentes) f();
            }),
          );
        },
        // Cortada, los avisos tampoco le llegan.
        alCambiar: (f: () => void) => {
          const oye = () => void (red.cortada || f());
          oyentes.add(oye);
          return () => oyentes.delete(oye);
        },
      },
    };
    const t = (await import(`../src/datos/tocado.ts?pantalla=${nombre}`)) as Tocado;
    t.cargarTocado();
    return { ...t, red };
  }

  /** Pasa el respiro del guardado y espera a que no quede nada en viaje. */
  async function asentar() {
    for (let vuelta = 0; vuelta < 20; vuelta++) {
      mock.timers.tick(400);
      while (enCurso.size) await Promise.allSettled([...enCurso]);
      await new Promise((ok) => setImmediate(ok));
    }
  }
  return { pantalla, asentar, archivo, almacen };
}

test.beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_800_000_000_000 }));
test.afterEach(() => mock.timers.reset());

const si = (op: string) => ({ op, otra: "" });
/** Lo contestado (un borrador sin opción ni resultado queda en su pantalla y no cuenta). */
const claves = (x: { q: Record<string, { op: string | null }>; p: Record<string, { res: string | null }> }) => ({
  q: Object.keys(x.q).filter((k) => x.q[k]!.op).sort(),
  p: Object.keys(x.p).filter((k) => x.p[k]!.res).sort(),
});

test("tres contestadas en el celular y una en la PC: quedan las cuatro", async () => {
  const motor = await armar();
  const pc = await motor.pantalla();
  await motor.asentar();
  const celu = await motor.pantalla();
  await motor.asentar();

  celu.tocarPregunta(1, si("a"));
  celu.tocarPregunta(2, si("b"));
  celu.tocarPrueba(3, { res: "anda", nota: "" });
  await motor.asentar();
  pc.tocarPregunta(4, si("c"));
  await motor.asentar();

  const todo = { q: ["1", "2", "4"], p: ["3"] };
  assert.deepEqual(claves(await motor.almacen.leer()), todo);
  // Y las dos pantallas ven lo mismo sin recargar.
  assert.deepEqual(claves(pc.tocadoAhora()), todo);
  assert.deepEqual(claves(celu.tocadoAhora()), todo);
  // Una pantalla nueva (recargar) también.
  const otra = await motor.pantalla();
  await motor.asentar();
  assert.deepEqual(claves(otra.tocadoAhora()), todo);
});

test("aunque a la PC no le llegue el aviso, lo suyo no pisa lo del celular", async () => {
  const motor = await armar();
  const pc = await motor.pantalla();
  await motor.asentar();
  const celu = await motor.pantalla();
  await motor.asentar();
  pc.red.cortada = true;
  celu.tocarPregunta(1, si("a"));
  celu.tocarPregunta(2, si("b"));
  celu.tocarPregunta(3, si("a"));
  await motor.asentar();
  pc.red.cortada = false;
  pc.tocarPregunta(4, si("c"));
  await motor.asentar();
  assert.deepEqual(claves(await motor.almacen.leer()), { q: ["1", "2", "3", "4"], p: [] });
});

test("lo borrado en una pantalla no revive en la otra", async () => {
  const motor = await armar();
  const pc = await motor.pantalla();
  await motor.asentar();
  const celu = await motor.pantalla();
  await motor.asentar();
  celu.tocarPregunta(1, si("a"));
  celu.tocarPrueba(2, { res: "anda", nota: "" });
  celu.tocarPregunta(3, si("a"));
  await motor.asentar();

  // La PC ya no oye: se queda con la copia vieja de lo que el celular borra (dejarla sin contestar, destildar, mandar).
  pc.red.cortada = true;
  celu.tocarPregunta(1, { op: null, otra: "" });
  celu.tocarPrueba(2, { res: null, nota: "" });
  celu.soltarTocado(new Set([3]));
  await motor.asentar();
  assert.deepEqual(claves(pc.tocadoAhora()), { q: ["1", "3"], p: ["2"] });
  pc.red.cortada = false;
  pc.tocarPregunta(4, si("c"));
  await motor.asentar();

  const queda = { q: ["4"], p: [] };
  assert.deepEqual(claves(await motor.almacen.leer()), queda);
  assert.deepEqual(claves(pc.tocadoAhora()), queda);
  assert.deepEqual(claves(celu.tocadoAhora()), queda);
});

test("un cambio viejo que llega tarde no pisa al más nuevo de la misma pregunta", async () => {
  const motor = await armar();
  const pc = await motor.pantalla();
  await motor.asentar();
  const celu = await motor.pantalla();
  await motor.asentar();
  celu.red.cortada = true;
  celu.tocarPregunta(1, si("vieja"));
  await motor.asentar();
  mock.timers.tick(60_000);
  pc.tocarPregunta(1, si("nueva"));
  await motor.asentar();
  celu.red.cortada = false;
  // Al volver al tablero el celular manda lo que le quedó, con su hora.
  celu.cargarTocado();
  await motor.asentar();
  assert.equal((await motor.almacen.leer()).q["1"]!.op, "nueva");
  assert.equal(celu.tocadoAhora().q["1"]!.op, "nueva");
  assert.equal(pc.tocadoAhora().q["1"]!.op, "nueva");
});

test("un tablero leído antes de que existiera la pregunta no borra lo que el otro contestó", async () => {
  const motor = await armar();
  const pc = await motor.pantalla();
  await motor.asentar();
  const celu = await motor.pantalla();
  await motor.asentar();
  const leidoEn = Date.now();
  mock.timers.tick(60_000);
  celu.tocarPregunta(9, si("a"));
  await motor.asentar();
  // La PC todavía tiene el tablero de antes, sin el item 9: poda con eso.
  pc.podarTocado([], leidoEn);
  await motor.asentar();
  assert.deepEqual(claves(await motor.almacen.leer()), { q: ["9"], p: [] });
  assert.deepEqual(claves(pc.tocadoAhora()), { q: ["9"], p: [] });
  // Con el tablero leído después, si el item ya no espera, se suelta en las dos.
  mock.timers.tick(60_000);
  pc.podarTocado([], Date.now());
  await motor.asentar();
  assert.deepEqual(claves(await motor.almacen.leer()), { q: [], p: [] });
  assert.deepEqual(claves(celu.tocadoAhora()), { q: [], p: [] });
});

test("un archivo del formato viejo se lee, se le suma y sigue legible", async () => {
  const archivo = path.join(dir, "viejo.json");
  writeFileSync(archivo, JSON.stringify({ version: 1, q: { "1": { op: "a", otra: "" }, "servidor:2": { op: "otra", otra: "a mano" } }, p: { "3": { res: "no-anda", nota: "se cuelga" } } }));
  const motor = await armar(archivo);
  const pc = await motor.pantalla();
  await motor.asentar();
  assert.deepEqual(claves(pc.tocadoAhora()), { q: ["1", "servidor:2"], p: ["3"] });
  assert.equal(pc.tocadoAhora().q["servidor:2"]!.otra, "a mano");
  assert.equal(pc.tocadoAhora().p["3"]!.nota, "se cuelga");
  pc.tocarPregunta(1, si("b"));
  await motor.asentar();
  const j = JSON.parse(readFileSync(archivo, "utf8"));
  // La versión no cambia: volver a la Trama anterior sigue leyendo lo contestado.
  assert.equal(j.version, 1);
  assert.equal(j.q["1"].op, "b");
  assert.equal(j.q["servidor:2"].otra, "a mano");
  assert.equal(j.p["3"].nota, "se cuelga");
});
