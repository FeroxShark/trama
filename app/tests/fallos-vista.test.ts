// El reloj de los fallos en la lista: 5 min desde el foco (o desde el fallo si la ventana lo tenía). Datos inventados.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FALLO_VISTA_S, falloEnLista, inicioConteoFallo, proximoVencimientoFallo, type Transicion } from "../src/barra/fallos-vista.ts";

const T0 = 1_800_000_000;
const MIN = 60;

test("el reloj arranca en el fallo si la ventana tenía el foco entonces", () => {
  const foco: Transicion[] = [{ t: T0 - 3600, enFoco: true }];
  assert.equal(inicioConteoFallo(T0, foco), T0);
  // Sigue visible hasta 5 min después del fallo, y deja de verse justo al cumplirse.
  assert.equal(falloEnLista(T0, T0 + FALLO_VISTA_S - 1, foco), true);
  assert.equal(falloEnLista(T0, T0 + FALLO_VISTA_S, foco), false);
});

test("si el fallo pasó sin foco, los 5 min cuentan desde que el usuario volvió a la ventana", () => {
  // Sin foco desde antes del fallo; vuelve 2 h después. Los 5 min corren desde ese regreso, no desde el fallo.
  const historial: Transicion[] = [
    { t: T0 - 600, enFoco: false },
    { t: T0 + 2 * 3600, enFoco: true },
  ];
  assert.equal(inicioConteoFallo(T0, historial), T0 + 2 * 3600);
  assert.equal(falloEnLista(T0, T0 + 2 * 3600 + 4 * MIN, historial), true, "todavía dentro de los 5 min desde que volvió");
  assert.equal(falloEnLista(T0, T0 + 2 * 3600 + 5 * MIN, historial), false, "a los 5 min desde que volvió, se va");
});

test("sin volver a la ventana, el fallo sigue en la lista (no cuenta todavía)", () => {
  const historial: Transicion[] = [{ t: T0 - 600, enFoco: true }, { t: T0 + 60, enFoco: false }];
  assert.equal(inicioConteoFallo(T0 + 120, historial), null);
  assert.equal(falloEnLista(T0 + 3 * 3600, T0 + 3 * 3600, historial), true, "horas después, sin foco, sigue viéndose");
});

test("un fallo anterior a todo el historial (app recién abierta) cuenta desde que la app tuvo el foco", () => {
  // La app arranca con foco en M; un fallo de antes de M no tiene registro: cuenta desde M.
  const M = T0 + 500;
  const historial: Transicion[] = [{ t: M, enFoco: true }];
  assert.equal(inicioConteoFallo(T0, historial), M);
  assert.equal(falloEnLista(T0, M + FALLO_VISTA_S - 1, historial), true);
  assert.equal(falloEnLista(T0, M + FALLO_VISTA_S, historial), false);
});

test("sin ningún registro de foco, el fallo se queda en la lista", () => {
  assert.equal(inicioConteoFallo(T0, []), null);
  assert.equal(falloEnLista(T0, T0 + 10 * FALLO_VISTA_S, []), true);
});

test("el foco que cambia dentro del historial: depende de con qué estaba la ventana en el momento del fallo", () => {
  const historial: Transicion[] = [
    { t: T0 - 900, enFoco: true },
    { t: T0 - 300, enFoco: false },
    { t: T0 - 100, enFoco: true },
    { t: T0 + 30, enFoco: false },
    { t: T0 + 90, enFoco: true },
  ];
  // Sin foco en T0-200 (entre T0-300 y T0-100): cuenta desde que volvió, T0-100.
  assert.equal(inicioConteoFallo(T0 - 200, historial), T0 - 100);
  // Con foco en T0 (volvió en T0-100 y lo perdió recién en T0+30): cuenta desde el fallo.
  assert.equal(inicioConteoFallo(T0, historial), T0);
});

test("proximoVencimientoFallo: el primero que vence, sólo entre los que todavía cuentan", () => {
  const foco: Transicion[] = [{ t: T0 - 3600, enFoco: true }];
  const f1 = T0 - 120; // vence en T0 - 120 + 300 = T0 + 180
  const f2 = T0 - 30; // vence en T0 + 270
  const viejo = T0 - 3000; // ya venció
  assert.equal(proximoVencimientoFallo([f2, f1, viejo], T0, foco), T0 + 180);
  // Un fallo sin foco no vence: no cuenta todavía.
  assert.equal(proximoVencimientoFallo([T0 - 10], T0, []), null);
  assert.equal(proximoVencimientoFallo([], T0, foco), null);
});
