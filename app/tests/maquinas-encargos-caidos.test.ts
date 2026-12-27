// Workers en otra máquina, §3 (docs/diseno/workers-en-otra-maquina.md): con la PC caída, la laptop conserva las filas de
// sus encargos (`workers-encargos.json`) con el último estado y la marca `sin_conexion`; lo demás de la PC se va como
// siempre. Sin motores de verdad: un cliente falso que deja cortar y reconectar a mano.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { crearMaquinas } from "../electron/maquinas.ts";
import type { ClienteMaquina, EstadoMaquina, OpcionesMaquina } from "../electron/maquina-cliente.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const SANO: EstadoMaquina = { fase: "conectada", saludo: null, acceso: "si" };
const CAIDA: EstadoMaquina = { fase: "caida", saludo: null, acceso: "no" };

type Fila = Record<string, unknown> & { id: string };

function motor(filas: Fila[]) {
  let estado: EstadoMaquina = CAIDA;
  let opts: OpcionesMaquina | undefined;
  const m = {
    filas,
    n: 0,
    armar(o: OpcionesMaquina): ClienteMaquina {
      opts = o;
      return {
        estado: () => estado,
        async pedir(canal: string) {
          if (canal === "hilos:leer" || canal === "hilos:completa") return { n: ++m.n, datos: { version: 1, hilos: m.filas } };
          if (canal === "statusline:leer") return { lideres: { lideres: [] } };
          if (canal === "compactando:leer") return {};
          if (canal === "lider:colas") return [];
          return null;
        },
        cerrar() {},
      };
    },
    poner(e: EstadoMaquina) {
      estado = e;
      opts?.alCambiar?.(e);
    },
  };
  return m;
}

const hilo = (id: string, over: Record<string, unknown> = {}): Fila => ({ id, proyecto: "trama", tarea: "t", estado: "trabajando", jefe_id: "sid-laptop", jefe_maquina: "laptop", ...over });

const encargo = (maquina: string, corrida: string, estado = "corriendo") => ({
  maquina,
  pedido: { id: `p-${corrida}`, proyecto: "trama", tarea: `tarea de ${corrida}`, jefe: { sid: "sid-laptop", nombre: "Líder laptop" } },
  corrida,
  estado,
  actualizado: 5000,
  cerrado: false,
});

const tick = () => new Promise((r) => setTimeout(r, 0));

/** La unión de `laptop` con `pc`, con `encargos` en un estado de prueba; restaura el entorno y borra lo creado. */
async function caso(flag: string | undefined, encargos: unknown[], filas: Fila[], f: (x: { leer(): Fila[]; guardados(): Fila[]; pc: ReturnType<typeof motor> }) => Promise<void>) {
  const dir = carpetaTemporal("trama-caidos-");
  writeFileSync(path.join(dir, "workers-encargos.json"), JSON.stringify({ version: 1, encargos }));
  const antes = { flag: process.env.TRAMA_WORKERS_REMOTOS, estado: process.env.HILOS_STATE };
  const poner = (k: string, v: string | undefined) => (v === undefined ? delete process.env[k] : (process.env[k] = v));
  poner("TRAMA_WORKERS_REMOTOS", flag);
  poner("HILOS_STATE", dir);
  try {
    const pc = motor(filas);
    const junta = crearMaquinas({
      config: { esta: "laptop", maquinas: [{ id: "pc", nombre: "pc", url: "http://100.64.0.5:8791" }] },
      alEvento() {},
      alCambio() {},
      cliente: (o) => pc.armar(o),
    });
    assert.ok(junta);
    const local = { n: 1, datos: { version: 1, hilos: [] } };
    await f({
      pc,
      leer: () => (junta.hilos(local) as { datos: { hilos: Fila[] } }).datos.hilos,
      guardados: () => (junta.guardados({ version: 1, hilos: [] }) as { hilos: Fila[] }).hilos,
    });
    junta.cerrar();
  } finally {
    poner("TRAMA_WORKERS_REMOTOS", antes.flag);
    poner("HILOS_STATE", antes.estado);
    rmSync(dir, { recursive: true, force: true });
  }
}

test("se cae la PC: el encargo queda con su último estado y «sin conexión»; vuelve y se actualiza sin duplicarse", async () => {
  const filas = [hilo("c-mia", { commits: 2 }), hilo("c-ajena", { jefe_id: "sid-pc", jefe_maquina: undefined })];
  await caso("1", [encargo("pc", "c-mia")], filas, async ({ pc, leer, guardados }) => {
    pc.poner(SANO);
    await tick();
    assert.deepEqual(leer().map((h) => h.id), ["pc:c-mia", "pc:c-ajena"]);
    assert.equal(leer()[0].sin_conexion, undefined);

    pc.poner(CAIDA);
    const [f, ...resto] = leer();
    assert.deepEqual(resto, [], "lo que no es un encargo de esta laptop se va");
    assert.equal(f.id, "pc:c-mia");
    assert.equal(f.maquina, "pc");
    assert.equal(f.jefe_maquina, "laptop");
    assert.equal(f.jefe_id, "sid-laptop");
    assert.equal(f.estado, "trabajando");
    assert.equal(f.commits, 2, "el último estado visto");
    assert.equal(f.sin_conexion, true);
    assert.deepEqual(guardados().map((h) => h.id), ["pc:c-mia"]);

    pc.filas = [hilo("c-mia", { estado: "listo", commits: 3 })];
    pc.poner(SANO);
    await tick();
    const vuelta = leer();
    assert.deepEqual(vuelta.map((h) => h.id), ["pc:c-mia"]);
    assert.equal(vuelta[0].estado, "listo");
    assert.equal(vuelta[0].sin_conexion, undefined);
  });
});

test("sin red desde el arranque: las filas salen de lo anotado en workers-encargos.json", async () => {
  const anotados = [
    encargo("pc", "c-corre"),
    encargo("pc", "c-cola", "en-cola"),
    encargo("pc", "c-fin", "terminado"),
    encargo("pc", "", "confirmacion-pendiente"),
    encargo("pc", "c-cancel", "cancelado"),
    encargo("otra", "c-otra"),
  ];
  await caso("1", anotados, [], async ({ leer }) => {
    const filas = leer();
    assert.deepEqual(filas.map((h) => [h.id, h.estado, h.en_cola]), [
      ["pc:c-corre", "trabajando", false],
      ["pc:c-cola", "trabajando", true],
      ["pc:c-fin", "entregado", false],
    ]);
    assert.ok(filas.every((h) => h.sin_conexion === true && h.maquina === "pc" && h.jefe_maquina === "laptop" && h.jefe_id === "sid-laptop"));
    assert.equal(filas[0].tarea, "tarea de c-corre");
  });
});

test("sin `TRAMA_WORKERS_REMOTOS=1` la caída borra todas las filas, como siempre", async () => {
  await caso(undefined, [encargo("pc", "c-mia")], [hilo("c-mia")], async ({ pc, leer, guardados }) => {
    assert.deepEqual(leer(), []);
    pc.poner(SANO);
    await tick();
    assert.deepEqual(leer().map((h) => h.id), ["pc:c-mia"]);
    pc.poner(CAIDA);
    assert.deepEqual(leer(), []);
    assert.deepEqual(guardados(), []);
  });
});

test("el chat siguió en uno limpio: las filas de la PC son del nuevo, con la PC a la vista y caída", async () => {
  const movido = { ...encargo("pc", "c-mia"), jefe_ahora: "sid-limpio" };
  await caso("1", [movido, encargo("pc", "c-otra")], [hilo("c-mia"), hilo("c-otra")], async ({ pc, leer }) => {
    pc.poner(SANO);
    await tick();
    await tick();
    const jefes = () => Object.fromEntries(leer().map((h) => [h.id, h.jefe_id]));
    assert.deepEqual(jefes(), { "pc:c-mia": "sid-limpio", "pc:c-otra": "sid-laptop" });
    pc.poner(CAIDA);
    assert.deepEqual(jefes(), { "pc:c-mia": "sid-limpio", "pc:c-otra": "sid-laptop" });
  });
});
