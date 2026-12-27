// Una marca por corte: de dos Trama con la misma carpeta de estado, una sola manda el «Volvió el cupo» (electron/toma-unica.ts, cierre-chats.ts).
import assert from "node:assert/strict";
import { readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { confirmarToma, estadoToma, limpiarTomas, PLAZO_TOMA_MS, tomarConPlazo, tomarUnaVez } from "../electron/toma-unica.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const dir = carpetaTemporal("toma-unica-");
after(() => rmSync(dir, { recursive: true, force: true }));

test("cada clave se toma una vez; un disco que no deja escribir no pierde el mensaje; las viejas se van", () => {
  const d = path.join(dir, "tomas");
  assert.deepEqual([tomarUnaVez(d, "a:1"), tomarUnaVez(d, "a:1"), tomarUnaVez(d, "a:2")], [true, false, true]);
  writeFileSync(path.join(dir, "archivo"), "");
  assert.equal(tomarUnaVez(path.join(dir, "archivo"), "x"), true);
  utimesSync(path.join(d, "a_1"), 1, 1);
  limpiarTomas(d, 86_400_000);
  assert.deepEqual(readdirSync(d), ["a_2"]);
  limpiarTomas(path.join(dir, "no-hay"), 1);
});

test("con plazo: la que se tomó y no se confirmó la toma otro pasado un rato, uno solo; confirmada, nadie más", () => {
  const d = path.join(dir, "plazo");
  const t0 = Date.now();
  assert.equal(estadoToma(d, "a:1"), null);
  assert.deepEqual([tomarConPlazo(d, "a:1", t0), tomarConPlazo(d, "a:1", t0 + 1000), estadoToma(d, "a:1")], ["mia", "espera", "espera"]);
  const tarde = t0 + PLAZO_TOMA_MS + 5000;
  assert.deepEqual([tomarConPlazo(d, "a:1", tarde), tomarConPlazo(d, "a:1", t0 + 1000)], ["mia", "espera"]);
  confirmarToma(d, "a:1");
  assert.deepEqual([estadoToma(d, "a:1"), tomarConPlazo(d, "a:1", tarde * 2), tomarConPlazo(d, "a:2", t0)], ["hecha", "hecha", "mia"]);
});
