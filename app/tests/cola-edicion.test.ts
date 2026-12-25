// Lo que se está editando de un mensaje en cola no se pierde si el mensaje sale mientras tanto (src/hilo/cola-edicion.ts): la cola de verdad
// (electron/cola.ts) lo retiene 2 minutos, y con la app del celular en segundo plano nadie la renueva.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, mock, test } from "node:test";
import { crearCola, RETENER_MS } from "../electron/cola.ts";

registerHooks({
  resolve(spec, contexto, seguir) {
    try {
      return seguir(spec, contexto);
    } catch (e) {
      if (!spec.startsWith(".")) throw e;
      return seguir(`${spec}.ts`, contexto);
    }
  },
});
const { crearEspejo } = await import("../src/hilo/cola.ts");
const { leerBorrador, ponerBorrador, soltarBorrador } = await import("../src/hilo/borradores.ts");
const { fotoGuardable, restaurarCaja } = await import("../src/hilo/envios-borrador.ts");
const { guardando, leerEdicion, olvidarEdicion, ponerEdicion, revisarEdiciones } = await import("../src/hilo/cola-edicion.ts");

const S = "s1";
const K = `lider:${S}`;
const M = { modelo: "claude-opus-5-5", effort: "high" };
const x = (id: number, texto: string) => ({ id, texto, ...M });
const soltarMicro = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
beforeEach(() => soltarBorrador(K));

test("vence la retención con el editor abierto: sale la versión vieja y lo editado pasa a la caja", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    const espejo = crearEspejo();
    const salieron: string[] = [];
    let libre = false;
    const cola = crearCola({
      disponible: async () => (libre ? "app" : "ocupado"),
      traer: async () => ({ ok: true }),
      mandar: async (_s: string, e: { texto: string }) => void salieron.push(e.texto),
      total: async () => 0,
      textoError: () => "error",
      guardar: async () => {},
      avisar: (a: Parameters<typeof espejo.poner>[0]) => espejo.poner(a),
    } as never);
    let pasaron = 0;
    espejo.suscribir(S, () => (pasaron += revisarEdiciones(S, espejo.lista(S))));
    ponerBorrador(K, { texto: "otra cosa" });
    const e = cola.encolar(S, { texto: "versión vieja", ...M });
    cola.retener(S, true);
    ponerEdicion(S, e, { texto: "versión nueva", final: "versión nueva", sin: [] });
    libre = true;
    await cola.libre(S);
    assert.deepEqual(salieron, [], "retenida, no sale");
    mock.timers.tick(RETENER_MS);
    await soltarMicro();
    assert.deepEqual(salieron, ["versión vieja"]);
    assert.equal(leerBorrador(K).texto, "otra cosa\n\nversión nueva");
    assert.equal(pasaron, 1);
    assert.equal(leerEdicion(S, e), null, "una sola vez");
  } finally {
    mock.timers.reset();
  }
});

test("mientras sigue en la cola, lo editado vuelve al abrir el editor, también tras recargar", () => {
  ponerEdicion(S, x(3, "vieja"), { texto: "nueva", final: "nueva", sin: [1] });
  assert.equal(revisarEdiciones(S, [x(3, "vieja")]), 0);
  const g = structuredClone(fotoGuardable()[K]);
  soltarBorrador(K);
  restaurarCaja(K, g.texto, g.extra);
  assert.deepEqual(leerEdicion(S, x(3, "vieja")), { texto: "nueva", final: "nueva", sin: [1] });
  assert.equal(leerEdicion(S, x(3, "otro mensaje con ese número")), null);
  olvidarEdicion(S, 3);
  assert.equal(revisarEdiciones(S, []), 0);
  assert.equal(leerBorrador(K).texto, "");
});

test("lo que sí se guardó, o quedó igual, no vuelve a la caja", () => {
  ponerEdicion(S, x(4, "vieja"), { texto: "nueva", final: "nueva", sin: [] });
  assert.equal(revisarEdiciones(S, [x(4, "nueva")]), 0); // se guardó
  assert.equal(revisarEdiciones(S, []), 0);
  ponerEdicion(S, x(5, "igual"), { texto: "igual", final: "igual", sin: [] });
  assert.equal(revisarEdiciones(S, []), 0);
  ponerEdicion(S, x(6, "vieja"), { texto: "nueva", final: "nueva", sin: [] });
  guardando(S, 6, true); // yendo a guardarse: todavía no se sabe
  assert.equal(revisarEdiciones(S, []), 0);
  guardando(S, 6, false); // no llegó a tiempo
  assert.equal(revisarEdiciones(S, []), 1);
  assert.equal(leerBorrador(K).texto, "nueva");
});

test("volver a leer todas las colas vacía las que ya no están, salvo las que cambiaron mientras tanto", () => {
  const e = crearEspejo();
  const pon = (sid: string) => e.poner({ sid, lista: [x(1, "a")], error: null });
  pon("a");
  let avisos = 0;
  e.suscribir("a", () => avisos++);
  assert.equal(e.cargada(), false);
  const desde = e.marca();
  pon("b");
  e.sincronizar([], desde);
  assert.equal(e.lista("a").length, 0);
  assert.equal(e.lista("b").length, 1);
  assert.equal(avisos, 1);
  assert.equal(e.cargada(), true);
});
