// La pieza de abajo de la barra: una columna por suscripción, sin barras aparte para los límites de adentro (src/barra/suscripciones-tira.ts).
import assert from "node:assert/strict";
import test from "node:test";
import { cuentasClaude, limitesRiel } from "../src/barra/cupos-riel-logica.ts";
import { columnasUso } from "../src/barra/riel-lista-logica.ts";
import { adentroTira, cifraTira, dichoTira, suscripcionesTira } from "../src/barra/suscripciones-tira.ts";
import { filasDeCupos } from "../src/datos/cuentas.ts";
import { t } from "../src/i18n/index.ts";
import type { SuscripcionCupo, Uso, VentanaCupo } from "../src/datos/contrato.ts";

const AHORA = 1_000_000;
const w = (id: string, pct: number | null, vuelve = AHORA + 3600): VentanaCupo => ({ id, pct, vuelve });
const google = (gemini: VentanaCupo[], claudeGpt: VentanaCupo[], argon: VentanaCupo[] = [w("7d", 40)]): SuscripcionCupo => ({
  id: "google",
  nombre: "Google AI Pro",
  proveedor: "google",
  ts: AHORA,
  grupos: [
    { id: "gemini", nombre: "Gemini", ventanas: gemini },
    { id: "claude-gpt", nombre: "Claude y GPT", ventanas: claudeGpt },
    { id: "gemini-4-argon", nombre: "Argon", ventanas: argon },
  ],
});
const chatgpt = (ventanas: VentanaCupo[]): SuscripcionCupo => ({ id: "chatgpt", nombre: "ChatGPT", proveedor: "chatgpt", ts: AHORA, ventanas });
const opencode: SuscripcionCupo = { id: "opencode", nombre: "OpenCode", proveedor: "opencode", ts: AHORA, ventanas: [{ id: "5h", pct: null, vuelve: null, pedidos: 3 }] };

function tira(suscripciones: SuscripcionCupo[], fable = 60, semana = 57) {
  const uso = { version: 1 as const, ts: AHORA, five_hour: { pct: 27, resets_at: AHORA + 3600 }, seven_day: { pct: semana, resets_at: AHORA + 86400 }, por_modelo: [{ modelo: "Fable", pct: fable, resets_at: AHORA + 86400 }], suscripciones } satisfies Uso;
  const filas = filasDeCupos(suscripciones, undefined, "principal").filas;
  const cuentas = cuentasClaude(uso, filas, "Claude", null);
  return suscripcionesTira(columnasUso(limitesRiel(uso, cuentas, filas), filas, null, AHORA), filas);
}

test("una columna por suscripción aunque estén Fable, Argon y Claude/GPT por Google, y el número es el de las ventanas generales", () => {
  const s = tira([google([w("5h", 8), w("7d", 12)], [w("7d", 90)]), chatgpt([w("7d", 21)]), opencode]);
  assert.deepEqual(s.map((x) => [x.nombre, cifraTira(x)]), [["Claude", "57 %"], ["Google", "12 %"], ["ChatGPT", "21 %"], ["OpenCode", t("riel.sinTopeCorto")]]);
  assert.equal(adentroTira(s[0]).length, 1, "Fable sigue en el globo");
  assert.equal(adentroTira(s[1]).length, 2);
});

test("un límite de adentro agotado marca la columna y va en un renglón, sin agotar la suscripción", () => {
  const g = tira([google([w("5h", 0), w("7d", 0)], [w("5h", 100, AHORA + 60), w("7d", 100, AHORA + 9000)])])[1];
  assert.deepEqual([cifraTira(g), g.aviso, g.marca], ["0 %", null, "rojo"]);
  assert.deepEqual(g.sinCupo, [{ clave: "google:claude-gpt", nombre: t("cu.gp.claude-gpt"), hasta: AHORA + 9000 }]);
  assert.ok(dichoTira(g).includes(t("cu.gp.claude-gpt")));
  const c = tira([], 100)[0];
  assert.deepEqual([cifraTira(c), c.marca, c.sinCupo.map((x) => x.nombre)], ["57 %", "rojo", ["Fable"]]);
});

test("con la suscripción entera sin cupo hay un renglón solo, el suyo", () => {
  const c = tira([], 100, 100)[0];
  assert.deepEqual([cifraTira(c), c.aviso, c.sinCupo.map((x) => x.nombre)], ["100 %", "rojo", ["Claude"]]);
});

test("sin lectura es una raya, no un 0 % ni «libre»; un 0 medido sí es 0 %", () => {
  assert.equal(cifraTira(tira([chatgpt([])])[1]), "—");
  assert.equal(cifraTira(tira([chatgpt([w("7d", null)])])[1]), "—");
  assert.equal(cifraTira(tira([chatgpt([w("7d", 0)])])[1]), "0 %");
  // Google sólo con dato de lo de adentro: su número no lo toma prestado.
  assert.equal(cifraTira(tira([google([], [w("7d", 30)])])[1]), "—");
});

test("un proveedor nuevo entra con su nombre sin tocar esta lógica", () => {
  const s = tira([{ id: "nuevo", nombre: "Nuevo", proveedor: "nuevo", ts: AHORA, ventanas: [w("7d", 14)] }])[1];
  assert.deepEqual([s.nombre, cifraTira(s)], ["Nuevo", "14 %"]);
});
