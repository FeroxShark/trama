// Las cuentas del renglón del Registro en el chat (src/hilo/registro-renglon-logica.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { RenglonChat } from "../electron/registro-contrato.ts";
import { AL_PRINCIPIO, leerRenglones, lugaresDe, resumen, sinMover, textoDe, ubicar } from "../src/hilo/registro-renglon-logica.ts";

const r = (ts: number, x: Partial<RenglonChat> = {}): RenglonChat => ({ ts, corrida: `c${ts}`, proyecto: "trama", tipo: "arreglo", frase: "Una frase", asuntos: [], commits: 1, revertido: false, ...x });
const lugares = [{ key: "m0", ts: 100 }, { key: "m1", ts: 200 }, { key: "s", ts: null }, { key: "m3", ts: 300 }];
const enLugares = (rs: RenglonChat[], hayAnteriores = false) => [...ubicar(lugares, rs, hayAnteriores)].map(([k, g]) => [k, g.map((x) => x.ts)]);

test("cada renglón va después del último mensaje que empezó antes, y los seguidos quedan juntos", () => {
  assert.deepEqual(enLugares([r(150), r(200), r(250), r(260), r(900)]), [["m0", [150]], ["m1", [200, 250, 260]], ["m3", [900]]]);
});

test("lo anterior a lo cargado va al principio, o espera a la página de antes", () => {
  assert.deepEqual(enLugares([r(50)]), [[AL_PRINCIPIO, [50]]]);
  assert.deepEqual(enLugares([r(50), r(150)], true), [["m0", [150]]]);
  assert.equal(ubicar([], [r(50)], false).size, 0);
});

test("la hora de cada item es la del mensaje que lo abre", () => {
  const msgs = [{ i: 0, ts: "2026-12-23T10:00:00.000Z" }, { i: 1, ts: null }];
  assert.deepEqual(lugaresDe([{ key: "m0" }, { key: "m1" }, { key: "m9" }], msgs), [{ key: "m0", ts: Date.parse(msgs[0].ts!) }, { key: "m1", ts: null }, { key: "m9", ts: null }]);
});

test("la frase manda; sin frase, el primer asunto y cuántos más", () => {
  assert.deepEqual(textoDe(r(1, { asuntos: ["a", "b"], commits: 3 })), { texto: "Una frase", mas: 0 });
  assert.deepEqual(textoDe(r(1, { frase: null, asuntos: ["a", "b"], commits: 7 })), { texto: "a", mas: 6 });
  assert.deepEqual(textoDe(r(1, { frase: null, asuntos: ["a"] })), { texto: "a", mas: 0 });
  assert.deepEqual(textoDe(r(1, { frase: null, commits: 3 })), { texto: null, mas: 0 });
});

test("la línea cerrada junta proyectos y tipos sin repetir y cuenta los revertidos", () => {
  assert.deepEqual(resumen([r(1), r(2, { tipo: null, revertido: true }), r(3, { proyecto: "shell" })]), { proyectos: ["trama", "shell"], tipos: ["arreglo", null], revertidos: 1 });
});

test("lo que llega sin la forma se ignora y queda lo más viejo primero", () => {
  assert.deepEqual(leerRenglones(null), []);
  const leidos = leerRenglones([r(2, { tipo: "inventado" as never, frase: "  " }), null, { ts: "1" }, r(1)]);
  assert.deepEqual(leidos.map((x) => [x.ts, x.tipo, x.frase]), [[1, "arreglo", "Una frase"], [2, null, null]]);
});

test("al llegar un renglón por arriba, lo que se está leyendo no se corre; pegado al fondo, sigue al fondo", () => {
  // Un mensaje que empieza en la posición `y` del contenido; lo que se ve arranca en `scrollTop`.
  let y = 500;
  const z = {
    scrollTop: 480,
    scrollHeight: 1000,
    clientHeight: 300,
    getBoundingClientRect: () => ({ top: 0 }),
    firstElementChild: { children: [{ isConnected: true, getClientRects: () => [1], getBoundingClientRect: () => ({ top: y - z.scrollTop, bottom: y - z.scrollTop + 100 }) }] },
  };
  const llega = () => {
    y += 40;
    z.scrollHeight += 40;
  };
  sinMover(z, { pegado: false, top: 480, alto: 1000 }, llega);
  assert.equal(z.scrollTop, 520);
  z.scrollTop = z.scrollHeight - z.clientHeight;
  const seg = { pegado: true, top: z.scrollTop, alto: z.scrollHeight };
  sinMover(z, seg, llega);
  assert.equal(z.scrollTop, z.scrollHeight);
});
