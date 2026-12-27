// La paridad en partes (`TRAMA_PARIDAD_PARTE`): pedir una que no existe falla con el motivo en vez de dar verde sin correr nada; y los datos de
// `--bien-auto` salen iguales aunque un lado los arme en otro segundo que el otro (tablero #3101).
import assert from "node:assert/strict";
import { readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import type { Contexto } from "./paridad/arnes.ts";
import { casos } from "./paridad/casos.ts";
import { casosMedicion } from "./paridad/casos-medicion.ts";
import { casosDeLaParte } from "./paridad/parte.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

test("las partes cubren todos los casos una sola vez; una que no existe, mal escrita o vacía es un error que lo dice", () => {
  const casos = Array.from({ length: 20 }, (_, i) => i);
  assert.deepEqual(casosDeLaParte(casos, undefined), casos);
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => casosDeLaParte(casos, `${i}/8`)).flat().sort((a, b) => a - b), casos);
  assert.throws(() => casosDeLaParte(casos, "8/8"), /la parte 8\/8 no existe: las de 8 van de 0\/8 a 7\/8/);
  for (const mal of ["3", "a/8", "1/0", "-1/8"]) assert.throws(() => casosDeLaParte(casos, mal), /no se entiende/, mal);
  assert.throws(() => casosDeLaParte([1, 2], "5/8"), /no tiene casos/);
  assert.throws(() => casosDeLaParte([], undefined), /ningún caso coincide/);
});

test("repartir `casos` en 16 partes corre todos los casos una sola vez y deja el más lento en la parte 0", () => {
  const repartidos = Array.from({ length: 16 }, (_, i) => casosDeLaParte(casos, `${i}/16`));
  assert.equal(repartidos.flat().length, casos.length);
  assert.equal(new Set(repartidos.flat()).size, casos.length);
  assert.equal(repartidos[0]?.[0]?.nombre, "workers: ver: el transcript no aparece");
  assert.equal(
    repartidos[0]!.filter((c) => c.nombre.startsWith("workers: ver ")).length,
    0,
    "la parte 0 ya tiene la espera de 30 s: no suma las de 2 s de workers: ver",
  );
});

test("los datos de bien-auto no dependen del segundo en que se arman", (t) => {
  const caso = casosMedicion.find((c) => c.nombre.endsWith("bien-auto completa bien, integrada y retrabajo"))!;
  const inicio = Date.now();
  let paso = 0;
  t.mock.method(Date, "now", () => inicio + 1000 * paso++); // cada lectura del reloj cae en otro segundo
  const armar = () => {
    const estado = carpetaTemporal("paridad-datos-");
    try {
      caso.preparar!({ estado } as Contexto);
      return (readdirSync(estado, { recursive: true }) as string[]).sort().filter((f) => /\.\w+$/.test(f)).map((f) => `${f}\n${readFileSync(path.join(estado, f), "utf8")}`);
    } finally {
      rmSync(estado, { recursive: true, force: true });
    }
  };
  const a = armar();
  assert.ok(a.length > 5);
  assert.deepEqual(armar(), a);
});
