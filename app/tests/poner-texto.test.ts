import { test } from "node:test";
import assert from "node:assert/strict";
import { ponerTexto } from "../src/poner-texto.ts";

type Nodo = { nodeType: number; nodeValue: string | null };
/** Lo que se usa de un elemento: `textContent =` cambia sus nodos por uno nuevo, como en el navegador. */
function elemento(nodos: Nodo[]) {
  return {
    nodos,
    get firstChild() { return (this.nodos[0] ?? null) as unknown as ChildNode | null; },
    get lastChild() { return (this.nodos.at(-1) ?? null) as unknown as ChildNode | null; },
    get textContent() { return this.nodos.map((x) => x.nodeValue ?? "").join(""); },
    set textContent(t: string | null) { this.nodos = t ? [{ nodeType: 3, nodeValue: t }] : []; },
  };
}

test("un reloj cambia el texto en el nodo que ya está: no entra ninguno nuevo", () => {
  const el = elemento([]);
  ponerTexto(el, "1 s");
  const nodo = el.nodos[0];
  ponerTexto(el, "2 s");
  assert.equal(el.textContent, "2 s");
  assert.equal(el.nodos[0], nodo);
});

test("vacío, o con algo más que un texto adentro: se reemplaza todo", () => {
  const el = elemento([{ nodeType: 3, nodeValue: "1 s" }]);
  ponerTexto(el, "");
  assert.equal(el.nodos.length, 0);
  const otro = elemento([{ nodeType: 1, nodeValue: null }, { nodeType: 3, nodeValue: "x" }]);
  ponerTexto(otro, "3 s");
  assert.deepEqual(otro.nodos, [{ nodeType: 3, nodeValue: "3 s" }]);
});
