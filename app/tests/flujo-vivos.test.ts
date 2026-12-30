// Las tarjetas del mapa miran cada una lo suyo (src/hilo/flujo/flujo-vivos.ts): un renglón nuevo de un worker no avisa a los otros.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { VistaWorkerVivo } from "../electron/worker-vivo-tipos.ts";
import { crearVivos } from "../src/hilo/flujo/flujo-vivos.ts";

const vista = (id: string, sello: string): VistaWorkerVivo => ({ id, sello, t: 1, paso: null });

test("avisa sólo al que cambió, y al que se fue lo deja sin vista", () => {
  const vivos = crearVivos();
  const avisos: string[] = [];
  vivos.escuchar("a", () => avisos.push("a"));
  const soltar = vivos.escuchar("b", () => avisos.push("b"));
  vivos.publicar(new Map([["a", vista("a", "1")], ["b", vista("b", "1")]]));
  const antes = vivos.de("a");
  vivos.publicar(new Map([["a", vista("a", "1")], ["b", vista("b", "2")]]));
  assert.deepEqual(avisos, ["a", "b", "b"]);
  assert.equal(vivos.de("a"), antes, "sin cambios devuelve el mismo objeto");
  vivos.publicar(new Map([["b", vista("b", "2")]]));
  assert.equal(vivos.de("a"), null);
  soltar();
  vivos.publicar(new Map());
  assert.deepEqual(avisos, ["a", "b", "b", "a"]);
});
