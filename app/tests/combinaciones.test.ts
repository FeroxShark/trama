// «Los que más usás» del menú del modelo (src/hilo/combinaciones.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { masUsadas } from "../src/hilo/combinaciones.ts";

const c = (modelo: string, effort: string) => ({ modelo, effort });
const todas = () => true;

test("ordena por uso, sumando lo mandado y los chats, sin repetir", () => {
  const r = masUsadas({ "a|high": 2, "b|max": 5 }, [c("a", "high"), c("c", "low")], [], todas);
  assert.deepEqual(r, [c("b", "max"), c("a", "high"), c("c", "low")]);
});
test("completa con el relleno, al final y hasta cuatro", () => {
  const r = masUsadas({}, [c("z", "low")], [c("a", "high"), c("z", "low"), c("b", "high"), c("d", "high"), c("e", "high")], todas);
  assert.deepEqual(r, [c("z", "low"), c("a", "high"), c("b", "high"), c("d", "high")]);
});
test("lo que ya no sirve no se ofrece, y lo guardado roto no rompe", () => {
  const r = masUsadas({ "viejo|high": 9, "a|high": 1, sinbarra: 4, "b|low": Number.NaN }, [], [], (x) => x.modelo !== "viejo");
  assert.deepEqual(r, [c("a", "high")]);
});
