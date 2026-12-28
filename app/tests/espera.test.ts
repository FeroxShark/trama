// "Te espera" (electron/espera.ts): cuándo un líder espera a Ana y cuándo deja de esperar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { clasificarFin, crearEspera, terminoTodo, type Clasificacion, type DatosFin } from "../electron/espera.ts";
import type { EsperaLider } from "../src/datos/contrato.ts";

type L = { id: string; vivo: boolean; ocupado: boolean; pide?: boolean; espera?: EsperaLider; sigueSolo?: { que: "fondo" | "hora"; cuando?: number } };
const A = "a1111111-0000-4000-8000-000000000001";
const B = "b2222222-0000-4000-8000-000000000002";
const lider = (id: string, c: Partial<L> = {}): L => ({ id, vivo: true, ocupado: false, ...c });

function armar() {
  let reloj = 1000;
  const e = crearEspera(() => reloj);
  return {
    e,
    avanzar: (ms: number) => (reloj += ms),
    /** Una lectura de la lista: lo que queda en cada líder. */
    leer(...ls: L[]) {
      e.aplicar(ls);
      return Object.fromEntries(ls.map((l) => [l.id, l.espera ?? null]));
    },
  };
}

test("un líder que se ve por primera vez ocioso no espera (ocioso hace rato no es urgente)", () => {
  const h = armar();
  assert.equal(h.leer(lider(A))[A], null);
  assert.equal(h.leer(lider(A))[A], null);
});

test("al terminar su turno espera (listo), con la hora en que terminó, y sigue igual en lecturas siguientes", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true }));
  h.avanzar(5000);
  assert.deepEqual(h.leer(lider(A))[A], { motivo: "listo", desde: 6000 });
  h.avanzar(60_000);
  assert.deepEqual(h.leer(lider(A))[A], { motivo: "listo", desde: 6000 });
});

test("mientras trabaja no espera, y al volver a trabajar (Ana le escribió) se apaga", () => {
  const h = armar();
  assert.equal(h.leer(lider(A, { ocupado: true }))[A], null);
  h.leer(lider(A));
  assert.equal(h.leer(lider(A, { ocupado: true }))[A], null);
});

test("un permiso o una pregunta sin contestar: espera (pide) aunque siga ocupado", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true }));
  h.avanzar(100);
  assert.deepEqual(h.leer(lider(A, { ocupado: true, pide: true }))[A], { motivo: "pide", desde: 1100 });
  // Contestado: sigue el turno, deja de esperar.
  assert.equal(h.leer(lider(A, { ocupado: true }))[A], null);
});

test("un pedido pendiente al arrancar la app ya espera", () => {
  const h = armar();
  assert.equal(h.leer(lider(A, { ocupado: true, pide: true }))[A]?.motivo, "pide");
});

test("de pide a listo dentro de un mismo tramo sin ver: conserva la hora (una sola notificación por turno)", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true }));
  h.avanzar(10);
  const p = h.leer(lider(A, { ocupado: true, pide: true }))[A]!;
  h.avanzar(10);
  // Terminal: dejó de pedir y de trabajar a la vez.
  const l = h.leer(lider(A))[A]!;
  assert.equal(l.motivo, "listo");
  assert.equal(l.desde, p.desde);
});

test("visto apaga la espera, y no vuelve en las lecturas siguientes", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true }));
  h.leer(lider(A));
  assert.equal(h.e.visto(A), true);
  assert.equal(h.leer(lider(A))[A], null);
  assert.equal(h.e.visto(A), false, "ya estaba apagada");
  assert.equal(h.e.cuantos(), 0);
});

test("abrir el chat no apaga un pedido; contestarlo sí, y uno nuevo vuelve a esperar", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true, pide: true }));
  assert.equal(h.e.visto(A), false);
  assert.equal(h.leer(lider(A, { ocupado: true, pide: true }))[A]?.motivo, "pide");
  assert.equal(h.e.contestado(A), true);
  assert.equal(h.leer(lider(A, { ocupado: true, pide: true }))[A], null);
  h.leer(lider(A, { ocupado: true }));
  assert.equal(h.leer(lider(A, { ocupado: true, pide: true }))[A]?.motivo, "pide");
});

test("un turno nuevo después de visto vuelve a esperar al terminar", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true }));
  h.leer(lider(A));
  h.e.visto(A);
  h.leer(lider(A, { ocupado: true }));
  h.avanzar(1000);
  assert.deepEqual(h.leer(lider(A))[A], { motivo: "listo", desde: 2000 });
});

test("con algo en cola que sale solo, terminar el turno no es esperar", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true }));
  const l = lider(A);
  h.e.aplicar([l], new Set([A]));
  assert.equal(l.espera, undefined);
});

test("un líder sin proceso no espera, y cuantos no cuenta `listo`", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true }), lider(B, { ocupado: true }));
  h.leer(lider(A), lider(B, { vivo: false }));
  assert.equal(h.e.cuantos(), 0);
  assert.equal(h.leer(lider(A), lider(B, { vivo: false }))[B], null);
});

test("un líder que desaparece de la lista se olvida", () => {
  const h = armar();
  h.leer(lider(A, { ocupado: true }));
  h.leer(lider(A));
  h.leer();
  assert.equal(h.e.cuantos(), 0);
  // Si vuelve, se lo ve como nuevo: ocioso, no espera.
  assert.equal(h.leer(lider(A))[A], null);
});

/** Un motor con clasificación: cuántas veces se leyó y cuántas se pidió republicar. */
function conClasificar(c: Clasificacion | Error) {
  const n = { leidas: 0, avisos: 0 };
  const e = crearEspera(() => 5000, {
    clasificar: async () => {
      n.leidas++;
      if (c instanceof Error) throw c;
      return c;
    },
    alCambiar: () => n.avisos++,
  });
  const leer = (l: L) => (e.aplicar([l]), l);
  /** Un turno entero, hasta que llegó la clasificación. */
  const turno = async () => {
    leer(lider(A, { ocupado: true }));
    leer(lider(A));
    await new Promise((ok) => setImmediate(ok));
    return leer(lider(A));
  };
  return { e, n, leer, turno };
}

test("al terminar un turno lee una sola vez, por más sondeos que haya", async () => {
  const h = conClasificar({ motivo: "pregunta" });
  await h.turno();
  for (let i = 0; i < 20; i++) h.leer(lider(A));
  assert.deepEqual(h.n, { leidas: 1, avisos: 1 });
  assert.deepEqual(h.leer(lider(A)).espera, { motivo: "pregunta", desde: 5000 });
});

test("abrir el chat apaga listo, pero no pregunta ni corto; escribir o volver a trabajar apaga todo", async () => {
  for (const motivo of ["listo", "pregunta", "corto"] as const) {
    const h = conClasificar({ motivo });
    await h.turno();
    assert.equal(h.e.visto(A), motivo === "listo", motivo);
    assert.equal(h.leer(lider(A)).espera?.motivo, motivo === "listo" ? undefined : motivo);
    h.e.contestado(A);
    assert.equal(h.leer(lider(A)).espera, undefined);
    await h.turno();
    assert.equal(h.leer(lider(A, { ocupado: true })).espera, undefined);
  }
});

test("si no se puede leer el último mensaje, es pregunta; una respuesta que llega tarde se descarta", async () => {
  const h = conClasificar(new Error("sin transcript"));
  assert.equal((await h.turno()).espera?.motivo, "pregunta");
  h.leer(lider(A, { ocupado: true }));
  h.leer(lider(A));
  h.leer(lider(A, { ocupado: true }));
  await new Promise((ok) => setImmediate(ok));
  assert.equal(h.leer(lider(A, { ocupado: true })).espera, undefined);
});

test("listo visto mientras se clasificaba no aparece; sigueSolo queda puesto aunque se abra el chat", async () => {
  const h = conClasificar({ motivo: "listo", sigueSolo: { que: "fondo" } });
  h.leer(lider(A, { ocupado: true }));
  h.leer(lider(A));
  h.e.visto(A);
  await new Promise((ok) => setImmediate(ok));
  const l = h.leer(lider(A));
  assert.equal(l.espera, undefined);
  assert.deepEqual(l.sigueSolo, { que: "fondo" });
  assert.equal(h.leer(lider(A, { ocupado: true })).sigueSolo, undefined);
});

test("tras reiniciar vuelven pide, pregunta y corto cuando el chat aparece vivo; listo y lo ya tocado, no", () => {
  for (const motivo of ["pide", "pregunta", "corto"] as const) {
    const h = armar();
    assert.equal(h.e.recuperar(A, { motivo }, 700), true);
    assert.equal(h.leer(lider(A, { vivo: false }))[A], null);
    assert.deepEqual(h.leer(lider(A))[A], { motivo, desde: 700 });
  }
  const h = armar();
  assert.equal(h.e.recuperar(A, { motivo: "listo" }, 700), false);
  h.e.contestado(B);
  assert.equal(h.e.recuperar(B, { motivo: "pregunta" }, 700), false);
  assert.equal(h.leer(lider(A), lider(B))[B], null);
});

const datos = (c: Partial<DatosFin> = {}): DatosFin => ({ mensajes: [{ rol: "assistant", texto: "Listo." }], errorFin: null, preguntaAbierta: false, conProceso: true, subagentes: false, retomaCupo: null, ahora: 1000, ...c });

test("clasificarFin: pide, pregunta, corto, listo y cómo sigue solo", () => {
  const dice = (texto: string, c = {}) => ({ mensajes: [{ rol: "assistant", texto, ...c }] });
  assert.deepEqual(clasificarFin(datos()), { motivo: "listo" });
  assert.deepEqual(clasificarFin(datos(dice("¿Lo publico?"))), { motivo: "pregunta" });
  assert.deepEqual(clasificarFin(datos({ preguntaAbierta: true })), { motivo: "pide" });
  assert.deepEqual(clasificarFin(datos({ errorFin: "se cortó" })), { motivo: "corto" });
  assert.deepEqual(clasificarFin(datos(dice("API Error: 529", { error: "server_error" }))), { motivo: "corto" });
  // Después del error respondió bien: ya no está cortado.
  assert.deepEqual(clasificarFin(datos({ mensajes: [...dice("x", { error: "e" }).mensajes, ...dice("Ya está.").mensajes] })), { motivo: "listo" });
  assert.deepEqual(clasificarFin(datos({ errorFin: "límite", retomaCupo: 9000 })), { motivo: "listo", sigueSolo: { que: "hora", cuando: 9000 } });
  assert.deepEqual(clasificarFin(datos({ subagentes: true })), { motivo: "listo", sigueSolo: { que: "fondo" } });
  assert.deepEqual(clasificarFin(datos({ subagentes: true, conProceso: false })), { motivo: "listo" });
  const fondo = [{ rol: "assistant", texto: "Sigo.", det: [{ nombre: "Bash", entrada: {}, resultado: { texto: "Command running in background with ID: ab12." } }] }];
  assert.deepEqual(clasificarFin(datos({ mensajes: fondo })).sigueSolo, { que: "fondo" });
  const despierta = [{ rol: "assistant", ts: new Date(1000).toISOString(), texto: "Vuelvo.", det: [{ nombre: "ScheduleWakeup", entrada: { delaySeconds: 60 }, resultado: { texto: "" } }] }];
  assert.deepEqual(clasificarFin(datos({ mensajes: despierta })).sigueSolo, { que: "hora", cuando: 61_000 });
});

test("terminoTodo: sólo con listo, sin workers, sin seguir solo y sin cola", () => {
  const listo: EsperaLider = { motivo: "listo", desde: 1 };
  assert.equal(terminoTodo({ espera: listo, workers: 0, cola: 0 }), true);
  assert.equal(terminoTodo({ workers: 0, cola: 0 }), false);
  assert.equal(terminoTodo({ espera: { motivo: "pregunta", desde: 1 }, workers: 0, cola: 0 }), false);
  assert.equal(terminoTodo({ espera: listo, workers: 1, cola: 0 }), false);
  assert.equal(terminoTodo({ espera: listo, workers: null, cola: 0 }), false);
  assert.equal(terminoTodo({ espera: listo, workers: 0, cola: 1 }), false);
  assert.equal(terminoTodo({ espera: listo, sigueSolo: { que: "fondo" }, workers: 0, cola: 0 }), false);
});
