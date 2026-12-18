import { test } from "node:test";
import assert from "node:assert/strict";
import { soloCierra } from "../src/toque-afuera.ts";

// Con el dedo, el toque que cierra un menú no activa lo de abajo (src/toque-afuera.ts): su clic no llega a nadie.
const ventana = new EventTarget();
Object.assign(globalThis, { addEventListener: ventana.addEventListener.bind(ventana), removeEventListener: ventana.removeEventListener.bind(ventana) });

const ev = (tipo: string, mas: object = {}) => Object.assign(new Event(tipo, { cancelable: true }), mas);
let abiertos = 0;
/** Manda el evento y dice si le llegó a lo de abajo (que escucha después que la trampa, como en el DOM). */
function llega(e: Event): boolean {
  const antes = abiertos;
  const abajo = () => void abiertos++;
  ventana.addEventListener(e.type, abajo);
  ventana.dispatchEvent(e);
  ventana.removeEventListener(e.type, abajo);
  return abiertos > antes;
}
const toque = () => soloCierra(ev("pointerdown", { pointerType: "touch" }));

test("el clic del toque que cerró no llega, y el siguiente sí", () => {
  toque();
  assert.equal(llega(ev("mousedown")), false);
  const clic = ev("click", { detail: 1 });
  assert.equal(llega(clic), false);
  assert.equal(clic.defaultPrevented, true);
  assert.equal(llega(ev("click", { detail: 1 })), true);
});

test("con el mouse no cambia nada", () => {
  soloCierra(ev("pointerdown", { pointerType: "mouse" }));
  assert.equal(llega(ev("click", { detail: 1 })), true);
});

test("si el toque terminó en arrastre, el próximo toque funciona", () => {
  toque();
  ventana.dispatchEvent(ev("pointercancel"));
  assert.equal(llega(ev("click", { detail: 1 })), true);
  toque();
  ventana.dispatchEvent(ev("pointerdown", { pointerType: "touch" }));
  assert.equal(llega(ev("click", { detail: 1 })), true);
});

test("un clic del teclado o de código pasa", () => {
  toque();
  assert.equal(llega(ev("click", { detail: 0 })), true);
  assert.equal(llega(ev("click", { detail: 1 })), false);
});

test("si dos menús cierran con el mismo toque, sólo se come un clic", () => {
  const e = ev("pointerdown", { pointerType: "touch" });
  soloCierra(e);
  soloCierra(e);
  assert.equal(llega(ev("mousedown")), false);
  assert.equal(llega(ev("click", { detail: 1 })), false);
  assert.equal(llega(ev("click", { detail: 1 })), true);
});
