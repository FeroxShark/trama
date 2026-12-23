// Los workers que cortó el límite de Claude y quedaron sin proceso: siguen solos cuando se renueva (electron/retomar-workers.ts), y lo que
// se le dice al líder mientras tanto (avisos-worker.ts, avisos-pendientes.ts). Reloj, disco y `pa` de mentira.
import assert from "node:assert/strict";
import { test } from "node:test";
import { crearAvisosPendientes } from "../electron/avisos-pendientes.ts";
import { crearAvisosWorker, textoParaLider, type AvisoWorker, type FilaWorker } from "../electron/avisos-worker.ts";
import { frenaReinicio } from "../electron/relanzar.ts";
import { crearRetomarWorkers, MARGEN_S, REPROBAR_S, type FilaEspera } from "../electron/retomar-workers.ts";

const VUELVE = 1_000_000;

/** `disco`: lo que sobrevive a cerrar Trama (la espera de cada corrida y qué cortes ya se tomaron). */
function armar(o: { ahora?: number; solo?: boolean; rc?: number; disco?: { filas: Map<string, FilaEspera>; tomados: Set<string> }; cerrado?: number } = {}) {
  const e = { ahora: o.ahora ?? VUELVE - 3600, solo: o.solo ?? true, rc: o.rc ?? 0, cerrado: o.cerrado ?? null, volvio: false };
  const disco = o.disco ?? { filas: new Map(), tomados: new Set<string>() };
  const relanzados: string[] = [];
  const relojes = new Map<number, { en: number; fn: () => void }>();
  let n = 0;
  const r = crearRetomarWorkers<FilaEspera>({
    ahora: () => e.ahora,
    retomarSolo: () => e.solo,
    volvio: () => e.volvio,
    cerradoHasta: () => e.cerrado,
    tomar: (h) => !disco.tomados.has(`${h.id}:${h.espera_vez}`) && !!disco.tomados.add(`${h.id}:${h.espera_vez}`),
    relanzar: async (h) => {
      relanzados.push(h.id);
      if (e.rc === 0) disco.filas.delete(h.id); // `pa` archiva la que esperaba
      return e.rc;
    },
    posponer: (h, vuelve) => void (vuelve === null ? disco.filas.delete(h.id) : disco.filas.set(h.id, { ...h, espera_cupo: vuelve, espera_vez: (h.espera_vez ?? 1) + 1, espera_cayo: false })),
    releer: () => r.mirar([...disco.filas.values()]),
    poner: (ms, fn) => (relojes.set(++n, { en: e.ahora + ms / 1000, fn }), n),
    cancelar: (k) => void relojes.delete(k as number),
  });
  const pasar = async (hasta: number) => {
    for (;;) {
      const p = [...relojes].filter(([, x]) => x.en <= hasta).sort((a, b) => a[1].en - b[1].en)[0];
      if (!p) break;
      relojes.delete(p[0]);
      e.ahora = Math.max(e.ahora, p[1].en);
      p[1].fn();
      await r.enCurso();
    }
    e.ahora = hasta;
  };
  const mirar = () => r.mirar([...disco.filas.values()]);
  return { e, disco, r, relanzados, pasar, mirar, relojes };
}
const fila = (id: string, x: Partial<FilaEspera> = {}): FilaEspera => ({ id, proyecto: "demo", espera_cupo: VUELVE, espera_viva: false, espera_vez: 1, ...x });

test("se relanza una sola vez, al renovarse el cupo y no antes", async () => {
  const t = armar();
  t.disco.filas.set("a", fila("a")).set("b", fila("b")).set("viva", fila("viva", { espera_viva: true }));
  t.mirar();
  t.mirar();
  await t.pasar(VUELVE + MARGEN_S - 1);
  assert.deepEqual(t.relanzados, []);
  await t.pasar(VUELVE + MARGEN_S);
  t.r.mirar([fila("a")]); // una lista leída justo antes de que `pa` la archivara
  await t.pasar(VUELVE + 86_400);
  assert.deepEqual(t.relanzados, ["a", "b"], "la que tiene un `pa` esperando sigue sola");
});

test("Trama cerrada (o la PC apagada) a la hora: sigue al abrir, y reabrir otra vez no la repite", async () => {
  const antes = armar();
  antes.disco.filas.set("a", fila("a"));
  antes.mirar();
  antes.r.parar();
  assert.equal(antes.relojes.size, 0);
  const abre = armar({ ahora: VUELVE + 7 * 3600, disco: antes.disco });
  abre.mirar();
  await abre.pasar(abre.e.ahora);
  assert.deepEqual(abre.relanzados, ["a"]);
  const otra = armar({ ahora: VUELVE + 8 * 3600, disco: { filas: new Map([["a", fila("a")]]), tomados: antes.disco.tomados } });
  otra.mirar();
  await otra.pasar(otra.e.ahora + 60);
  assert.deepEqual(otra.relanzados, []);
});

test("Trama se cerró justo entre tomarlo y relanzarlo: no queda esperando para siempre", async () => {
  const t = armar({ ahora: VUELVE + 3600, disco: { filas: new Map([["a", fila("a")]]), tomados: new Set(["a:1"]) } });
  t.mirar();
  await t.pasar(VUELVE + 3600 + REPROBAR_S - 1);
  assert.deepEqual(t.relanzados, []);
  await t.pasar(VUELVE + 3600 + 3 * REPROBAR_S);
  assert.deepEqual(t.relanzados, ["a"]);
});

test("un reloj que salta antes de hora (la espera más larga que admite) vuelve a armarse", async () => {
  const t = armar({ ahora: VUELVE - 60 * 86_400 });
  t.disco.filas.set("a", fila("a"));
  t.mirar();
  await t.pasar(VUELVE + MARGEN_S);
  assert.deepEqual(t.relanzados, ["a"]);
});

test("«Retomar solo» apagado a mano, antes o mientras esperaba: no sigue y deja de figurar en espera", async () => {
  for (const cuando of ["antes", "mientras"]) {
    const t = armar({ solo: cuando !== "antes" });
    t.disco.filas.set("a", fila("a"));
    t.mirar();
    t.e.solo = false;
    await t.pasar(VUELVE + 86_400);
    assert.deepEqual([t.relanzados, t.disco.filas.size], [[], 0], cuando);
  }
});

test("si `pa` no lo puede relanzar, prueba hasta tres veces y se rinde", async () => {
  const t = armar({ rc: 76 });
  t.disco.filas.set("a", fila("a"));
  t.mirar();
  await t.pasar(VUELVE + MARGEN_S + 1);
  assert.equal(t.disco.filas.get("a")?.espera_cupo, VUELVE + MARGEN_S + REPROBAR_S);
  await t.pasar(VUELVE + 30 * 86_400);
  assert.deepEqual([t.relanzados.length, t.disco.filas.size], [3, 0]);
});

test("otra ventana de la cuenta sigue cerrada (el semanal): espera a ésa", async () => {
  const t = armar({ cerrado: VUELVE + 50_000 });
  t.disco.filas.set("a", fila("a"));
  t.mirar();
  await t.pasar(VUELVE + 40_000);
  assert.deepEqual(t.relanzados, []);
  await t.pasar(VUELVE + 50_000 + MARGEN_S);
  assert.deepEqual(t.relanzados, ["a"]);
});

// --- los avisos

const H = (id: string, x: Partial<FilaWorker> = {}): FilaWorker => ({ id, proyecto: "demo", estado: "trabajando", tarea: `Tarea ${id}`, modelo: "claude-opus-5-6", jefe_id: "L", ...x });
function avisos() {
  const dueno: AvisoWorker[] = [];
  const lider: AvisoWorker[] = [];
  const w = crearAvisosWorker({ leerRastro: async () => "You've hit your 5-hour limit · resets 8am", emitir: (a) => void dueno.push(a), alLider: (a) => void lider.push(a), ahora: () => 1000 });
  return { w, dueno, lider };
}
const ESPERA = { en_cola: true, espera_cupo: VUELVE };

test("el que espera cupo no avisa que falló ni frena a su tanda; avisa recién cuando termina", async () => {
  const { w, dueno, lider } = avisos();
  await w.hilos([H("a"), H("b")]);
  w.eventos([{ tipo: "fin", id: "b", rc: 76 }]);
  await w.hilos([H("a", { estado: "listo" }), H("b", ESPERA)]);
  assert.deepEqual(lider.map((a) => a.lineas?.map((l) => `${l.id}:${l.tipo}`)), [["a:fin"]]);
  assert.deepEqual(dueno.map((a) => a.clave), ["a:fin"]);
  w.eventos([{ tipo: "inicio", id: "b" }]);
  await w.hilos([H("a", { estado: "listo" }), H("b")]);
  await w.hilos([H("a", { estado: "listo" }), H("b", { estado: "listo" })]);
  assert.deepEqual(lider.at(-1)?.lineas?.map((l) => `${l.id}:${l.tipo}`), ["b:fin"]);
});

test("lo siguió otra corrida: de la vieja no se dice nada y la nueva avisa al terminar", async () => {
  const { w, dueno } = avisos();
  await w.hilos([H("a", ESPERA)]);
  await w.hilos([H("a", { estado: "archivado" }), H("c")]);
  await w.hilos([H("a", { estado: "archivado" }), H("c", { estado: "listo" })]);
  assert.deepEqual(dueno.map((a) => a.clave), ["c:fin"]);
});

test("cortó tres veces: deja de insistir y lo avisa, al dueño y al líder", async () => {
  const { w, dueno, lider } = avisos();
  await w.hilos([H("a")]);
  w.eventos([{ tipo: "fin", id: "a", rc: 76 }]);
  await w.hilos([H("a", { estado: "entregado", cupo_retomas: 3 })]);
  assert.deepEqual([dueno[0]?.tipo, lider[0]?.tipo], ["cupo", "cupo"]);
  assert.deepEqual([dueno[0]!.retomas, dueno[0]!.motivo], [3, ""], "el número: cada uno lo dice en su idioma");
  assert.match(textoParaLider(lider[0]!), /Ya siguió solo 3 veces y el límite lo volvió a cortar: no insisto\./);
});

test("el aviso al líder dice cuántos siguen solos, para que no los relance", () => {
  const textos: string[] = [];
  const a = crearAvisosPendientes({ guardar: () => {}, proceso: () => ({ modelo: "m", effort: "e" }), puedeEnTurno: () => true, encolar: (_s, x) => void textos.push(x.texto), filas: () => [H("a", { estado: "listo" }), H("b", ESPERA), H("c", ESPERA)], ahora: () => VUELVE * 1000 - 3_600_000 });
  const fin: AvisoWorker = { tipo: "fin", clave: "a:fin", id: "a", proyecto: "demo", tarea: "Tarea a", modelo: "", jefe_id: "L", jefe: null, motivo: "", ts: 1 };
  a.registrar(fin);
  a.soltarHuerfanos();
  a.entregar("L");
  assert.match(textos[0]!, /Otros 2 esperan que se renueve el cupo y siguen solos a las \d\d:\d\d: no los relances/);
});

test("esperar cupo no frena el reinicio de Trama", () => {
  assert.deepEqual([frenaReinicio(H("a")), frenaReinicio(H("a", { en_cola: true })), frenaReinicio(H("a", ESPERA))], [true, true, false]);
});

test("la máquina se suspende y despierta pasada la hora: el reloj va de a tramos cortos y sigue enseguida", async () => {
  const t = armar();
  t.disco.filas.set("a", fila("a"));
  t.mirar();
  const [[id, r]] = [...t.relojes];
  assert.ok(r.en - t.e.ahora <= 300);
  t.e.ahora = VUELVE + 8 * 3600;
  t.relojes.delete(id);
  r.fn();
  await t.r.enCurso();
  assert.deepEqual(t.relanzados, ["a"]);
});

test("la que la seguía murió haciendo cola: se relanza otra vez, contando una más, y no dos a la vez", async () => {
  const t = armar();
  t.disco.filas.set("a", fila("a"));
  t.mirar();
  await t.pasar(VUELVE + MARGEN_S);
  assert.deepEqual(t.relanzados, ["a"]);
  t.disco.filas.set("a", fila("a", { espera_cayo: true })); // vuelve a la lista cuando muere el relevo
  t.mirar();
  assert.equal(t.disco.filas.get("a")?.espera_vez, 2);
  t.disco.filas.set("a", { ...t.disco.filas.get("a")!, espera_cayo: false });
  t.mirar();
  assert.deepEqual(t.relanzados, ["a"], "no enseguida");
  await t.pasar(t.e.ahora + REPROBAR_S + MARGEN_S);
  assert.deepEqual(t.relanzados, ["a", "a"]);
});

test("el cupo volvió antes de la hora: lo nota al minuto y sigue, salvo que otra ventana siga cerrada", async () => {
  const t = armar();
  t.disco.filas.set("a", fila("a"));
  t.mirar();
  await t.pasar(t.e.ahora + 120);
  assert.deepEqual(t.relanzados, []);
  const reset = t.e.ahora;
  t.e.volvio = true;
  t.e.cerrado = reset + 600;
  await t.pasar(reset + 300);
  assert.deepEqual(t.relanzados, [], "la semanal sigue cerrada");
  t.e.cerrado = null;
  await t.pasar(reset + 420);
  assert.deepEqual(t.relanzados, ["a"]);
});
