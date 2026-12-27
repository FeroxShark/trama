// Pedazo 8 (docs/diseno/workers-en-otra-maquina.md §7): la vista juntada proyecta el jefe remoto de una corrida
// (`jefe_maquina`) y su máquina real. Sin motores de verdad: un cliente falso por máquina, que da lo que pide la
// unión (`hilos:leer`, statusline, compactando, colas, tablero) y deja cortar y reconectar a mano.
// Con `TRAMA_WORKERS_REMOTOS` sin `1` la unión queda como hoy: ni proyección ni canales nuevos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearMaquinas } from "../electron/maquinas.ts";
import type { ClienteMaquina, EstadoMaquina, OpcionesMaquina } from "../electron/maquina-cliente.ts";
import type { ConfigMaquinas } from "../electron/maquinas-config.ts";
import type { Hilo, Lider } from "../src/datos/contrato.ts";
import { workersDelFlujo } from "../src/hilo/flujo/flujo-logica.ts";

const ENV = "TRAMA_WORKERS_REMOTOS";
const SANO: EstadoMaquina = { fase: "conectada", saludo: null, acceso: "si" };
const CAIDA: EstadoMaquina = { fase: "caida", saludo: null, acceso: "no" };

type Fila = Record<string, unknown> & { id: string };
type Motor = {
  filas: Fila[];
  pedidos: string[];
  opts?: OpcionesMaquina;
  cliente: ClienteMaquina;
  /** Simula corte o reconexión: lo que la unión recibe por `alCambiar`. */
  ponerEstado(e: EstadoMaquina): void;
};

/** Un motor falso: `hilos:leer` devuelve sus filas; `ponerEstado` simula corte y reconexión. */
function motor(filas: Fila[]): Motor {
  const m: Motor = {
    filas,
    pedidos: [],
    cliente: {
      estado: () => estado,
      async pedir(canal: string) {
        m.pedidos.push(canal);
        if (canal === "hilos:leer" || canal === "hilos:completa") return { n: 1, datos: { version: 1, hilos: m.filas } };
        if (canal === "statusline:leer") return { lideres: { lideres: [] } };
        if (canal === "compactando:leer") return {};
        if (canal === "lider:colas") return [];
        return null;
      },
      cerrar() {},
    },
    ponerEstado(e: EstadoMaquina) {
      estado = e;
      m.opts?.alCambiar?.(e);
    },
  };
  let estado: EstadoMaquina = CAIDA;
  return m;
}

const hilo = (over: Partial<Fila> & { id: string }): Fila => ({
  proyecto: "trama",
  tarea: "t",
  modelo: "m",
  effort: "high",
  origen: "jefe",
  jefe: null,
  jefe_id: null,
  sigue_de: null,
  estado: "activo",
  en_cola: false,
  inicio: 1,
  duracion_s: null,
  puesto: null,
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: null,
  leer: false,
  ...over,
});

/** Una unión de `esta` con `otra` (id `otra`), su motor falso. */
function unir(esta: string, otra: string, m: Motor, locales: Fila[] = []) {
  const config: ConfigMaquinas = { esta, maquinas: [{ id: otra, nombre: otra, url: "http://100.64.0.5:8791" }] };
  const junta = crearMaquinas({
    config,
    alEvento() {},
    alCambio() {},
    cliente: (o) => {
      m.opts = o;
      return m.cliente;
    },
  });
  assert.ok(junta, "con una máquina configurada hay unión");
  const local = { hilos: { n: 1, datos: { version: 1, hilos: locales } } } as const;
  return { junta, local };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

/** Un entorno con la capacidad encendida o apagada para correr el caso (lo restaura al salir). */
async function conFlag(valor: string | undefined, f: () => Promise<void>) {
  const antes = process.env[ENV];
  if (valor === undefined) delete process.env[ENV];
  else process.env[ENV] = valor;
  try {
    await f();
  } finally {
    if (antes === undefined) delete process.env[ENV];
    else process.env[ENV] = antes;
  }
}

test("la PC: una corrida con jefe de la laptop proyecta el jefe como `laptop:<sid>` y la arista del líder de la laptop la toma", async () => {
  await conFlag("1", async () => {
    const laptop = motor([hilo({ id: "c-l", jefe: "Líder laptop", jefe_id: "sid-laptop" })]);
    const local = [hilo({ id: "c-pc", jefe: "Líder PC", jefe_id: "sid-pc" }), hilo({ id: "c-jefe", jefe: "Líder laptop", jefe_id: "sid-laptop", jefe_maquina: "laptop" })];
    const { junta } = unir("pc", "laptop", laptop, local);
    laptop.ponerEstado(SANO);
    await tick();
    const v =junta.hilos({ n: 1, datos: { version: 1, hilos: local } });
    const filas = (v as { datos: { hilos: Fila[] } }).datos.hilos;
    const porId = new Map(filas.map((f) => [f.id, f]));
    assert.equal(porId.get("c-jefe")?.jefe_id, "laptop:sid-laptop");
    assert.equal(porId.get("c-jefe")?.jefe_maquina, "laptop");
    assert.equal(porId.get("c-pc")?.jefe_id, "sid-pc", "una corrida local sigue igual");
    assert.equal(porId.get("laptop:c-l")?.jefe_id, "laptop:sid-laptop", "lo de la laptop lleva su prefijo, como antes");

    const lider: Lider = { id: "laptop:sid-laptop", nombre: "Líder laptop", proyecto: "trama" } as unknown as Lider;
    const hijos = workersDelFlujo(filas as unknown as Hilo[], lider, new Set()).map((h) => h.id);
    assert.deepEqual(hijos.sort(), ["c-jefe", "laptop:c-l"]);
    junta.cerrar();
  });
});

test("la laptop: una corrida de la PC con jefe local proyecta `pc:<corrida>` con su jefe sin prefijo, y el líder de acá la encuentra", async () => {
  await conFlag("1", async () => {
    const pc = motor([hilo({ id: "c-pc", jefe: "Líder laptop", jefe_id: "sid-laptop", jefe_maquina: "laptop" })]);
    // La laptop se llama `laptop` (`esta`) y la PC es `pc`: el jefe de la PC es de acá.
    const { junta } = unir("laptop", "pc", pc);
    pc.ponerEstado(SANO);
    await tick();
    const filas = (junta.hilos({ n: 1, datos: { version: 1, hilos: [] } }) as { datos: { hilos: Fila[] } }).datos.hilos;
    const f = filas.find((x) => x.id === "pc:c-pc");
    assert.ok(f, "la fila de la PC viene con su prefijo");
    assert.equal(f.maquina, "pc");
    assert.equal(f.jefe_id, "sid-laptop", "el jefe es de acá: sin prefijo");
    const lider: Lider = { id: "sid-laptop", nombre: "Líder laptop", proyecto: "trama" } as unknown as Lider;
    assert.deepEqual(workersDelFlujo(filas as unknown as Hilo[], lider, new Set()).map((h) => h.id), ["pc:c-pc"]);
    junta.cerrar();
  });
});

test("corta y reconecta: la fila de la PC desaparece con la caída y vuelve una sola vez, con el mismo id", async () => {
  await conFlag("1", async () => {
    const pc = motor([hilo({ id: "c-pc", jefe_id: "sid-laptop", jefe_maquina: "laptop" })]);
    const { junta } = unir("laptop", "pc", pc);
    pc.ponerEstado(SANO);
    await tick();
    const ids = () => (junta.hilos({ n: 1, datos: { version: 1, hilos: [] } }) as { datos: { hilos: Fila[] } }).datos.hilos.map((f) => f.id);
    assert.deepEqual(ids(), ["pc:c-pc"]);
    pc.ponerEstado(CAIDA);
    assert.deepEqual(ids(), [], "caída: no hay filas de la PC");
    pc.ponerEstado(SANO);
    await tick();
    assert.deepEqual(ids(), ["pc:c-pc"], "al volver, una sola fila por corrida");
    junta.cerrar();
  });
});

test("una fila que no es de la máquina elegida no vuelve al otro motor: la acción va por el id de la corrida y, caída, falla", async () => {
  await conFlag("1", async () => {
    const laptop = motor([hilo({ id: "c-l", jefe_id: "sid-laptop" })]);
    const local = [hilo({ id: "c-jefe", jefe_id: "sid-laptop", jefe_maquina: "laptop" })];
    const { junta } = unir("pc", "laptop", laptop, local);
    laptop.ponerEstado(SANO);
    await tick();
    // Su jefe en la laptop no es una acción sobre la corrida: la corrida local se para acá (null).
    assert.equal(junta.enrutar("pa:parar", ["c-jefe"], "barra"), null);
    // Una corrida de la laptop va a la laptop, con su id de allá.
    const r = junta.enrutar("pa:parar", ["laptop:c-l"], "barra");
    assert.ok(r);
    await r.catch(() => {});
    assert.ok(laptop.pedidos.includes("pa:parar"));
    // Con la laptop caída, la acción falla y no se hace acá.
    laptop.ponerEstado(CAIDA);
    const pedidos = laptop.pedidos.length;
    await assert.rejects(junta.enrutar("pa:parar", ["laptop:c-l"], "barra") as Promise<unknown>);
    assert.equal(laptop.pedidos.length, pedidos, "no le llega nada a una máquina caída");
    junta.cerrar();
  });
});

test("con `TRAMA_WORKERS_REMOTOS` sin 1: sin proyección del jefe ni canales nuevos", async () => {
  for (const valor of [undefined, "0", "true"]) {
    await conFlag(valor, async () => {
      const pc = motor([hilo({ id: "c-pc", jefe_id: "sid-laptop", jefe_maquina: "laptop" })]);
      const { junta } = unir("laptop", "pc", pc, [hilo({ id: "c-l", jefe_id: "sid-laptop", jefe_maquina: "laptop" })]);
      pc.ponerEstado(SANO);
      await tick();
      const filas = (junta.hilos({ n: 1, datos: { version: 1, hilos: [hilo({ id: "c-l", jefe_id: "sid-laptop", jefe_maquina: "laptop" })] } }) as { datos: { hilos: Fila[] } }).datos.hilos;
      const local = filas.find((f) => f.id === "c-l");
      assert.equal(local?.jefe_id, "sid-laptop", `flag ${valor}: sin proyección`);
      assert.equal(filas.find((f) => f.id === "pc:c-pc")?.jefe_id, "pc:sid-laptop", `flag ${valor}: como hoy`);
      assert.ok(pc.pedidos.every((c) => ["hilos:leer", "hilos:completa", "statusline:leer", "compactando:leer", "lider:colas", "tablero:leer"].includes(c)), `flag ${valor}: ${pc.pedidos}`);
      junta.cerrar();
    });
  }
});

test("una máquina que contesta sin ningún chat se distingue de una apagada", async () => {
  const pc = motor([]);
  const pedir = pc.cliente.pedir;
  pc.cliente.pedir = (async (canal: string, ...r: never[]) => (canal === "statusline:leer" ? { uso: null, lideres: { version: 1, lideres: [] } } : (pedir as (c: string, ...x: never[]) => Promise<unknown>)(canal, ...r))) as typeof pedir;
  const { junta } = unir("laptop", "pc", pc);
  const deAca = { uso: null, lideres: { version: 1, lideres: [] } };
  const contestaron = () => (junta.statusline(deAca) as { lideres: { maquinas?: string[] } }).lideres.maquinas;
  assert.equal(contestaron(), undefined);
  pc.ponerEstado(SANO);
  await tick();
  assert.deepEqual(contestaron(), ["pc"]);
  pc.ponerEstado(CAIDA);
  assert.equal(contestaron(), undefined);
  junta.cerrar();
});
