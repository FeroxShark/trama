// «De mano en mano» (src/hilo/manos-logica.ts): de qué dato sale cada viaje.
import assert from "node:assert/strict";
import { test } from "node:test";
import { arco, copiaCorta, destinoDelMensaje, duracion, seGuardo, TOPE_MS } from "../src/hilo/manos-logica.ts";
import type { Trabajando } from "../src/hilo/trabajando-tipos.ts";

test("la copia del mensaje es corta y es su primer renglón; sólo imágenes, sin texto", () => {
  assert.equal(copiaCorta("\n  Agrandá   este botón\nporque no se toca"), "Agrandá este botón");
  assert.equal(copiaCorta("a".repeat(200))!.length, 60);
  assert.equal(copiaCorta("   "), null);
});

test("el mensaje entra al logo donde esté de verdad; si todavía no salió de la caja, espera", () => {
  const base = { teclado: false, hayCabecera: false, plegada: false, post: false, fase: "casa" as const, deOtro: false };
  assert.equal(destinoDelMensaje(base), null);
  assert.equal(destinoDelMensaje({ ...base, fase: "sale" }), "escena");
  assert.equal(destinoDelMensaje({ ...base, fase: "fuera" }), "escena");
  assert.equal(destinoDelMensaje({ ...base, plegada: true }), "renglon");
  assert.equal(destinoDelMensaje({ ...base, post: true }), "renglon");
  assert.equal(destinoDelMensaje({ ...base, teclado: true, hayCabecera: true, plegada: true }), "cabecera");
  assert.equal(destinoDelMensaje({ ...base, teclado: true, plegada: true }), "renglon");
});

test("ningún viaje pasa del segundo y el arco sale y llega donde se le dice", () => {
  for (const d of ["cabecera", "renglon", "escena"] as const) assert.ok(duracion(d, 420) <= TOPE_MS);
  const a = arco({ x: 0, y: 500 }, { x: 100, y: 300 });
  assert.deepEqual([a[0]!.x, a[0]!.y, a.at(-1)!.x, a.at(-1)!.y], [0, 500, 100, 300]);
});

test("el renglón va al hilo de pasos sólo si el archivo se escribió", () => {
  const escena = (estado: Trabajando["estado"], clave: string, mas: Partial<Trabajando> = {}): Trabajando => ({ clave, estado, que: "boton.css", desde: 0, renglones: [{ k: "mas", texto: "x" }], punta: null, paginas: [], imagen: null, workers: [], resumen: null, ...mas });
  const escribe = escena("escribiendo", "escribiendo:t1");
  assert.deepEqual(seGuardo(escribe, escena("pensando", "pensando:")), { id: "t1", archivo: "boton.css" });
  assert.deepEqual(seGuardo(escribe, escena("escribiendo", "escribiendo:t2")), { id: "t1", archivo: "boton.css" });
  assert.equal(seGuardo(escribe, escena("escribiendo", "escribiendo:t1")), null);
  assert.equal(seGuardo(escribe, escena("esperando", "esperando:x")), null);
  assert.equal(seGuardo(escribe, escena("pensando", "pensando:", { golpe: { id: "t1", tipo: "fallo", prueba: false, que: { d: "x" } } })), null);
  assert.equal(seGuardo(escena("escribiendo", "escribiendo:t1", { renglones: [] }), escena("pensando", "pensando:")), null);
  assert.equal(seGuardo(escena("leyendo", "leyendo:r1"), escena("pensando", "pensando:")), null);
});
