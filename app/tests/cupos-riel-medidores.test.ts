// Los medidores del bloque «Uso» (encargo 5 de la ronda Islas, tablero #2988): cuántas filas
// ocupan con 3, 7 y 9 cupos y con la columna de fábrica (416 px) o más angosta. Lógica pura: lo dibuja `CuposRiel.tsx`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ANCHO_UTIL_FABRICA_PX, MEDIDOR_MIN_PX, cuentasClaude, disposicionMedidores, limitesRiel, lineasModelos } from "../src/barra/cupos-riel-logica.ts";
import { columnasUso } from "../src/barra/riel-lista-logica.ts";
import { filasDeCupos, type ListaCuentas } from "../src/datos/cuentas.ts";
import type { Uso } from "../src/datos/contrato.ts";
import { t } from "../src/i18n/index.ts";
import { es } from "../src/i18n/es.ts";
import { en } from "../src/i18n/en.ts";

const AHORA = 1_000_000;

test("disposición: una sola fila con los que haya mientras entren; dos sólo si la columna es muy angosta", () => {
  assert.deepEqual(disposicionMedidores(3, ANCHO_UTIL_FABRICA_PX), { filas: 1, columnas: 3 });
  assert.deepEqual(disposicionMedidores(7, ANCHO_UTIL_FABRICA_PX), { filas: 1, columnas: 7 });
  assert.deepEqual(disposicionMedidores(9, ANCHO_UTIL_FABRICA_PX), { filas: 1, columnas: 9 });
  assert.deepEqual(disposicionMedidores(8, 1000), { filas: 1, columnas: 8 });
  // Columna de 370 px, con borde, márgenes y letra de 15.
  assert.deepEqual(disposicionMedidores(7, 334), { filas: 1, columnas: 7 });
  // Con NIM son ocho: también en una.
  assert.deepEqual(disposicionMedidores(8, 334), { filas: 1, columnas: 8 });
  // Columna más angosta que siete mínimos: siete pasan a dos filas, parejas.
  assert.deepEqual(disposicionMedidores(7, 7 * MEDIDOR_MIN_PX - 1), { filas: 2, columnas: 4 });
  assert.deepEqual(disposicionMedidores(7, 7 * MEDIDOR_MIN_PX), { filas: 1, columnas: 7 });
  assert.deepEqual(disposicionMedidores(3, 100), { filas: 2, columnas: 2 });
  // Sin medir todavía, el ancho de fábrica; sin cupos, nada.
  assert.deepEqual(disposicionMedidores(7, null), { filas: 1, columnas: 7 });
  assert.deepEqual(disposicionMedidores(0, 400), { filas: 0, columnas: 0 });
  // Sin lugar para dos, uno por fila: nunca menos de una columna.
  assert.deepEqual(disposicionMedidores(2, 10), { filas: 2, columnas: 1 });
});

test("el ancho de fábrica de la columna (416 px) alcanza para siete medidores", () => {
  assert.ok(7 * MEDIDOR_MIN_PX <= ANCHO_UTIL_FABRICA_PX);
});

test("el componente: un botón por medidor con globo, ícono distinto para aviso y agotado, y sigue abriendo el panel", () => {
  const comp = readFileSync(new URL("../src/barra/CuposRiel.tsx", import.meta.url), "utf8");
  assert.match(comp, /className="med"/);
  assert.match(comp, /<Ban className="uso-alerta" data-nivel="rojo"/, "agotado: círculo tachado");
  assert.match(comp, /<IcAtencion className="uso-alerta" data-nivel="ambar"/, "poco cupo: triángulo");
  assert.match(comp, /pintorColumnaTip\(m\.col\)/, "el globo con el detalle y la hora de vuelta");
  assert.match(comp, /aria-haspopup="dialog"/);
  assert.match(comp, /data-guia="uso"/);
});

test("el detalle marca aria-expanded sólo en el medidor que lo abrió", () => {
  const comp = readFileSync(new URL("../src/barra/CuposRiel.tsx", import.meta.url), "utf8");
  assert.match(comp, /abierto=\{abierto && sub === m\.proveedor\}/);
  assert.match(comp, /abrir\(b, m\.proveedor\)/);
  assert.doesNotMatch(comp, /<MedidorUso[^>]*abierto=\{abierto\}/s);
});

test("los textos nuevos están en español e inglés con las mismas claves", () => {
  for (const clave of ["riel.usoLeyenda"] as const) {
    assert.ok(es[clave], clave);
    assert.ok(en[clave], clave);
  }
  assert.equal(es["riel.usoLeyenda"], "lo más usado de cada una");
  assert.equal(en["riel.usoLeyenda"], "highest use of each");
});

test("con 2 cuentas de Claude, el medidor de Fable sigue a la cuenta en uso (no mezcla el límite de la otra)", () => {
  const cuentas: ListaCuentas = {
    version: 1,
    cuentas: [
      { id: "claude", proveedor: "claude", nombre: "Personal", defecto: true, preferida: false, logueado: true },
      { id: "max-curat", proveedor: "claude", nombre: "Max Curat", defecto: false, preferida: true, logueado: true },
    ],
  };
  const datos = {
    version: 1 as const,
    ts: AHORA,
    claudeNombre: "Personal",
    five_hour: { pct: 10, resets_at: AHORA + 3600 },
    seven_day: { pct: 20, resets_at: AHORA + 5 * 86400 },
    por_modelo: [{ modelo: "Fable", pct: 9, resets_at: AHORA + 5 * 86400 }],
    suscripciones: [
      {
        id: "max-curat",
        nombre: "Max Curat",
        proveedor: "claude",
        cuenta: "max-curat",
        ts: AHORA,
        ventanas: [
          { id: "5h", pct: 2, vuelve: AHORA + 3600 },
          { id: "7d", pct: 77, vuelve: AHORA + 5 * 86400 },
        ],
        por_modelo: [{ modelo: "Fable", pct: 42, resets_at: AHORA + 5 * 86400 }],
      },
    ],
  } as Extract<Uso, { ts: number }>;

  const cupos = filasDeCupos(datos.suscripciones, datos.claudeNombre, "Principal");
  const todas = cuentasClaude(datos, cupos.filas, cupos.claudeCorto ?? datos.claudeNombre ?? "Claude", cuentas);
  const ls = limitesRiel(datos, todas, cupos.filas);

  // En uso (Max Curat): tanto Claude (2 | 77) como Fable (– | 42) salen de Max Curat, nunca el 9 de Personal.
  const msEnUso = columnasUso(ls, cupos.filas, null, AHORA);
  assert.deepEqual(
    msEnUso.map((m) => [m.nombre, m.h5?.pct ?? null, m.sem?.pct ?? null]),
    [
      ["Claude", 2, 77],
      ["Fable", null, 42],
    ],
  );
  // El detalle bajo la cuenta en uso también toma el porModelo de Max Curat.
  assert.deepEqual(
    lineasModelos(todas[0].porModelo ? { por_modelo: [...todas[0].porModelo] } : null).map((l) => [l.nombre, l.pct]),
    [["Fable", 42]],
  );

  // Si el contexto apunta explícitamente a la cuenta de siempre ("claude"), ambos medidores siguen a Personal.
  const msOtra = columnasUso(ls, cupos.filas, "claude", AHORA);
  assert.deepEqual(
    msOtra.map((m) => [m.nombre, m.h5?.pct ?? null, m.sem?.pct ?? null]),
    [
      ["Claude", 10, 20],
      ["Fable", null, 9],
    ],
  );

  // Si la cuenta en uso no trajo límite de Fable, no se filtra el 9 de la otra cuenta.
  const sinFableEnUso = {
    ...datos,
    suscripciones: [{ ...datos.suscripciones![0], por_modelo: undefined }],
  } as Extract<Uso, { ts: number }>;
  const cuposSin = filasDeCupos(sinFableEnUso.suscripciones, sinFableEnUso.claudeNombre, "Principal");
  const todasSin = cuentasClaude(sinFableEnUso, cuposSin.filas, "Personal", cuentas);
  const msSin = columnasUso(limitesRiel(sinFableEnUso, todasSin, cuposSin.filas), cuposSin.filas, null, AHORA);
  assert.deepEqual(
    msSin.map((m) => [m.nombre, m.h5?.pct ?? null, m.sem?.pct ?? null]),
    [["Claude", 2, 77]],
  );
});
