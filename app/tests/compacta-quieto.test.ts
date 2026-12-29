// Cuándo se compacta un chat quieto y cuándo no (electron/compacta-quieto.ts), con el reloj y las lecturas inyectadas.
import assert from "node:assert/strict";
import test from "node:test";
import { AUSENTE_S, crearCompactaQuieto, crearEscribiendo, cuentaCompactar, decidirQuieto, ESCRIBIENDO_MS, MARGEN_S, type Quieto } from "../electron/compacta-quieto.ts";
import { debeAutoCompactar, limiteAuto } from "../electron/nota-compactar-main.ts";

const VISTO = 1_000_000;
const TOCA = VISTO + 3600 - MARGEN_S;
const base: Quieto = { sirve: true, ocupado: false, tokens: 160_000, dejo: null, ttl: 3600, visto: VISTO, yaCompacto: false, ausenteHasta: null, borrador: false, pregunta: false, workers: 0, fondo: false, cola: false };
const por = (q: Partial<Quieto>, ahora = TOCA, activo = true) => {
  const r = decidirQuieto({ ...base, ...q }, activo, ahora);
  return r.que === "no" ? r.por : r.que;
};

test("quieto, grande y con la caché por vencer: compacta", () => assert.equal(por({}), "compactar"));

test("los casos en que NO compacta", () => {
  assert.equal(por({ borrador: true }), "borrador");
  assert.equal(por({ pregunta: true }), "pregunta");
  assert.equal(por({ workers: 2 }), "workers");
  assert.equal(por({ yaCompacto: true }), "ya-compacto");
  assert.equal(por({ tokens: 60_000 }), "chico");
  assert.equal(por({ tokens: null }), "chico");
  assert.equal(por({ ocupado: true }), "trabajando");
  assert.equal(por({ fondo: true }), "fondo");
  assert.equal(por({ cola: true }), "cola");
  assert.equal(por({ sirve: false }), "no-sirve");
  assert.equal(por({}, TOCA, false), "apagado");
  assert.equal(por({ ttl: 300 }), "sin-cache");
  assert.equal(por({ ttl: null }), "sin-cache");
});

test("con la caché ya vencida (la PC estuvo suspendida) no: costaría lo mismo que se quiere evitar", () => {
  assert.equal(por({}, VISTO + 3600), "vencida");
  assert.equal(por({}, VISTO + 3600 - 60), "vencida");
});

test("sin saber si quedan workers, espera y vuelve a mirar", () => assert.equal(por({ workers: null }), "esperar"));

test("la cuenta: el ahorro esperado pasa el costo desde unos 109.000 tokens; yéndose a dormir, desde unos 90.000", () => {
  const conviene = (tokens: number, extra = {}) => {
    const c = cuentaCompactar({ tokens, ...extra });
    return c.ahorro > c.costo;
  };
  assert.equal(conviene(108_000), false);
  assert.equal(conviene(110_000), true);
  assert.equal(conviene(89_000, { ausente: true }), false);
  assert.equal(conviene(91_000, { ausente: true }), true);
  // Uno que queda alto al compactar tiene que estar bastante más lleno.
  assert.equal(conviene(150_000, { dejo: 112_000 }), false);
});

test("«Me voy a dormir»: a los 5 minutos de quedar quieto, no a la hora", () => {
  const ausenteHasta = VISTO + 8 * 3600;
  assert.equal(por({ ausenteHasta }, VISTO + AUSENTE_S), "compactar");
  assert.equal(por({ ausenteHasta: null }, VISTO + AUSENTE_S), "esperar");
  assert.equal(por({ ausenteHasta, workers: 1 }, VISTO + AUSENTE_S), "workers");
});

test("el reloj: compacta una sola vez hasta que la persona escriba, y escribir lo suelta", async () => {
  let ahora = VISTO * 1000;
  let reloj: { f: () => void; en: number } | null = null;
  const q = { ...base };
  let veces = 0;
  const c = crearCompactaQuieto({
    ahora: () => ahora,
    poner: (ms, f) => (reloj = { f, en: ahora + ms }),
    soltar: () => (reloj = null),
    activo: () => true,
    mirar: async () => q,
    compactar: () => {
      veces++;
      q.yaCompacto = true;
    },
    log: () => {},
  });
  c.programar("s", q);
  assert.equal(reloj!.en, TOCA * 1000);
  ahora = TOCA * 1000;
  assert.equal((await c.revisar("s"))?.que, "compactar");
  // Un aviso lo despertó y volvió a crecer, sin que la persona escriba.
  Object.assign(q, { visto: TOCA + 100, tokens: 180_000 });
  ahora = (q.visto + 3600 - MARGEN_S) * 1000;
  assert.deepEqual(await c.revisar("s"), { que: "no", por: "ya-compacto" });
  q.yaCompacto = false;
  assert.equal((await c.revisar("s"))?.que, "compactar");
  assert.equal(veces, 2);
  c.programar("s", q);
  c.soltar("s");
  assert.equal(reloj, null);
});

test("#2598: si la compactación anterior dejó el contexto alto, no se repite en seguida", () => {
  const umbrales = { fuerte: 212_000, suave: 175_000 };
  assert.equal(limiteAuto(umbrales, null), 175_000);
  assert.equal(limiteAuto(umbrales, 70_000), 175_000);
  assert.equal(limiteAuto(umbrales, 100_000), 212_000);
  assert.equal(limiteAuto(umbrales, 112_000), null);
  // Gemini y Codex no compactan solos: ahí queda el umbral fuerte.
  assert.equal(limiteAuto(umbrales, 112_000, false), 212_000);
  const e = { uso: 210_000, umbrales, notaMs: 2, compactadoMs: 1, yaEncolado: false };
  assert.equal(debeAutoCompactar({ ...e, dejo: 60_000 }), true);
  assert.equal(debeAutoCompactar({ ...e, dejo: 112_000 }), false);
});

test("lo que se escribe en el celular o en otra máquina frena hasta que esa misma vista lo suelta", () => {
  let ahora = 0;
  const e = crearEscribiendo(() => ahora);
  e.anotar("s", "celular", true);
  e.anotar("s", "laptop", true);
  e.anotar("s", "laptop", false);
  assert.equal(e.hay("s"), true);
  assert.equal(e.hay("otro"), false);
  e.anotar("s", "celular", false);
  assert.equal(e.hay("s"), false);
  // Una vista que se fue sin avisar no frena para siempre.
  e.anotar("s", "celular", true);
  ahora = ESCRIBIENDO_MS;
  assert.equal(e.hay("s"), false);
});

test("ya compactó: se vuelve a compactar sólo si creció a 1,5 veces lo que dejó, aunque nadie le haya escrito", () => {
  const de = (o: Partial<Quieto>) => decidirQuieto({ ...base, yaCompacto: true, dejo: 60_000, ...o }, true, VISTO + 3300);
  assert.deepEqual(de({ tokens: 89_000 }), { que: "no", por: "ya-compacto" });
  assert.deepEqual(de({ tokens: 200_000 }), { que: "compactar" });
  assert.deepEqual(de({ tokens: null }), { que: "no", por: "ya-compacto" }, "recién compactado, sin respuesta todavía");
  assert.deepEqual(de({ tokens: 100_000, dejo: null }), { que: "no", por: "ya-compacto" }, "sin saber cuánto dejó, no se repite");
});
