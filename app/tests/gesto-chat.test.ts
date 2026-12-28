// Qué gesto y qué frase le toca al logo de un chat de la lista en cada estado (barra/gesto-logica.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { HaceLider } from "../src/datos/contrato.ts";
import { gestoDe } from "../src/barra/gesto-logica.ts";
import { cuadrosDeViaje } from "../src/barra/vuelo-logica.ts";

const de = (hace: HaceLider | null, mas: Partial<Parameters<typeof gestoDe>[0]> = {}) => gestoDe({ estado: "corre", hace, compactando: false, ayudantes: 0, ...mas });
const usa = (nombre: string, detalle: string) => de({ que: "herramienta", nombre, detalle });

test("cada herramienta tiene su gesto", () => {
  assert.equal(de({ que: "pensando", nombre: null, detalle: null }).gesto, "piensa");
  assert.equal(de({ que: "escribiendo", nombre: null, detalle: null }).gesto, "escribe");
  assert.equal(usa("Read", "/a/b.ts").gesto, "lee");
  assert.equal(usa("Edit", "/a/boton.css").gesto, "escribe");
  assert.equal(usa("Bash", "npm test").gesto, "corre");
  assert.equal(usa("Grep", "enviar").gesto, "busca");
  assert.equal(usa("Agent", "revisar").gesto, "reparte");
  assert.deepEqual(usa("Edit", "/a/boton.css").frase, { c: "escribir", v: { f: "boton.css" } });
});

test("sólo lo que se sabe: sin dato no hay gesto, y lo que no corre queda quieto", () => {
  assert.deepEqual(de(null), { gesto: "quieto", frase: null });
  for (const estado of ["espera", "corto", "listo", "sigue", "tibia", "reciente"] as const)
    assert.deepEqual(de({ que: "pensando", nombre: null, detalle: null }, { estado, ayudantes: 2 }), { gesto: "quieto", frase: null });
  assert.deepEqual(de(null, { ayudantes: 2 }), { gesto: "reparte", frase: { clave: "lch.ayudantesN", n: 2 } });
  assert.equal(de(null, { compactando: true }).gesto, "piensa");
});

test("el viaje va en un solo transform y termina donde y como tiene que terminar", () => {
  const k = cuadrosDeViaje({ x: 30, y: 300, lado: 20 }, { x: 40, y: 700, lado: 24 });
  assert.deepEqual(Object.keys(k[0]!), ["transform"]);
  // La copia se dibuja al tamaño del medio del viaje (56) y sólo se achica: sale como la de la fila y asienta como la de adentro.
  assert.equal(k[0]!.transform, "translate(20.0px, 290.0px) scale(0.357)");
  assert.match(k[1]!.transform as string, /scale\(1\.000\)$/);
  assert.equal(k.at(-1)!.transform, "translate(28.0px, 688.0px) scale(0.429)");
});
