import assert from "node:assert/strict";
import { test } from "node:test";
import { crearFotos } from "../electron/foto-turno.ts";

const escribe = (id: string, entero = false) => ({ tipo: "escribe" as const, id, herramienta: "Write", archivo: "a.ts", viejo: [], nuevo: [id], entero });
const salida = (id: string) => ({ tipo: "salida" as const, id, lineas: ["ok"], error: false });

test("la foto del turno guarda desde cuándo, qué hace y lo último escrito o sacado", () => {
  let reloj = 100;
  const f = crearFotos(() => reloj);
  f.anotar("s", { tipo: "estado", ocupado: true } as never);
  reloj = 150;
  f.anotar("s", { tipo: "hace", hace: { que: "herramienta", nombre: "Write", detalle: "a.ts" } } as never);
  f.anotar("s", escribe("w"));
  f.anotar("s", escribe("w", true));
  for (let i = 0; i < 12; i++) f.anotar("s", salida(`c${i}`));
  const x = f.foto("s");
  assert.deepEqual([x.ocupado, x.desde, x.hace?.nombre], [true, 100, "Write"]);
  assert.equal(x.trabajo.filter((t) => t.tipo === "escribe").length, 1, "de cada llamada, lo último");
  assert.equal(x.trabajo.filter((t) => t.tipo === "salida").length, 8, "con tope");
  assert.ok(x.trabajo.some((t) => t.tipo === "escribe"), "los comandos no sacan lo último escrito");
});

test("al terminar el turno se suelta: el siguiente empieza de cero", () => {
  for (const fin of [{ tipo: "fin" }, { tipo: "salio" }, { tipo: "estado", ocupado: false }]) {
    let reloj = 1;
    const f = crearFotos(() => reloj);
    f.anotar("s", { tipo: "estado", ocupado: true } as never);
    f.anotar("s", escribe("w"));
    f.anotar("s", fin);
    reloj = 9;
    f.anotar("s", { tipo: "estado", ocupado: true } as never);
    assert.deepEqual(f.foto("s"), { ocupado: true, desde: 9, hace: null, trabajo: [] }, JSON.stringify(fin));
  }
});
