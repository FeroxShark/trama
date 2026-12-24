// Cuánto tardó cada paso las últimas veces (electron/actualizacion-tiempos.ts): lo que sostiene «Falta cerca de N min».
import { test } from "node:test";
import assert from "node:assert/strict";
import { previstoDe, sumarCorrida, tiemposValidos, totalPrevisto, vinetasDe, type Tiempos } from "../electron/actualizacion-tiempos.ts";

test("se recuerdan las últimas cinco y se estima con la mediana", () => {
  let h: Tiempos[] = [];
  for (const s of [900, 100, 110, 120, 130, 140]) h = sumarCorrida(h, { compilando: s * 1000 });
  assert.equal(h.length, 5);
  assert.deepEqual(previstoDe(h), { compilando: 120_000 });
  assert.deepEqual(previstoDe([]), {});
});

test("una máquina suspendida en el medio no es una medida", () => {
  assert.deepEqual(tiemposValidos({ compilando: 3 * 3600_000, motor: -1, ventana: 9000, otra: 5 }), { ventana: 9000 });
  assert.deepEqual(sumarCorrida([], { compilando: 3 * 3600_000 }), []);
});

test("el total sólo si están todos los pasos que van a correr", () => {
  assert.equal(totalPrevisto({ motor: 20_000, ventana: 10_000 }, true), 30_000);
  assert.equal(totalPrevisto({ motor: 20_000, ventana: 10_000 }, false), undefined);
});

test("las viñetas de las notas, sin markdown", () => {
  const cuerpo = "## 0.3.92\n\n- **La barra ocupa menos:** ahora es una.\n- El [chat](https://x) usa `toda` la pantalla\n  - anidada\n- tres\n- cuatro";
  assert.deepEqual(vinetasDe(cuerpo), ["La barra ocupa menos.", "El chat usa toda la pantalla", "tres"]);
  assert.deepEqual(vinetasDe(null), []);
});
