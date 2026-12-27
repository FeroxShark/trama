// «Me voy a dormir» de un líder: la hora de vuelta, los días que van al plan de `pa`, lo que se guarda y el mensaje que sale
// (electron/ausencia.ts, electron/plan-dia.ts y src/hilo/estado-chat-logica.ts).
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { AUSENCIA_MAX_S, ausenciaSana, diasEnteros, PERMISOS_DE_SIEMPRE, proximaHora, vueltaPropuesta } from "../electron/ausencia.ts";
import { leerGuardados } from "../electron/lider-arma.ts";
import { leerPlanDia, quitarAusentes, sumarAusentes } from "../electron/plan-dia.ts";
import { cuandoVuelve, mensajeDormir } from "../src/hilo/estado-chat-logica.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

cambiarIdioma("es");
const tmp = carpetaTemporal("trama-ausencia-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const s = (...a: [number, number, number, number, number?]) => Math.floor(new Date(...a).getTime() / 1000);
const NOCHE = s(2026, 11, 22, 23, 30);

test("la vuelta propuesta es a las 8, y si falta poco para las 8, dentro de 8 horas", () => {
  assert.equal(vueltaPropuesta(NOCHE), s(2026, 11, 23, 8));
  assert.equal(vueltaPropuesta(s(2026, 11, 23, 6)), s(2026, 11, 23, 14));
  assert.equal(proximaHora(10, s(2026, 11, 23, 10)), s(2026, 11, 24, 10), "la hora justa ya pasó");
});

test("una noche no suma días al plan; un viaje suma los días enteros del medio", () => {
  assert.deepEqual(diasEnteros(NOCHE, s(2026, 11, 23, 8)), []);
  assert.deepEqual(diasEnteros(NOCHE, s(2026, 11, 26, 8)), ["2026-12-23", "2026-12-24", "2026-12-25"]);
});

test("los días van al mismo plan que `pa --plan ausente`, y volver antes saca sólo los que agregó y no pasaron", () => {
  const ruta = path.join(tmp, "plan.json");
  const en = (now: Date) => ({ now, ruta });
  const hoy = en(new Date(2026, 11, 22, 23, 30));
  assert.deepEqual(sumarAusentes(["2026-12-25"], hoy), ["2026-12-25"]);
  const mios = sumarAusentes(["2026-12-23", "2026-12-24", "2026-12-25"], hoy);
  assert.deepEqual(mios, ["2026-12-23", "2026-12-24"], "el 25 ya lo había puesto la persona");
  assert.deepEqual(leerPlanDia(hoy).ausente, ["2026-12-23", "2026-12-24", "2026-12-25"]);
  const vuelve = en(new Date(2026, 11, 24, 9));
  quitarAusentes(mios, vuelve);
  assert.deepEqual(leerPlanDia(vuelve).ausente, ["2026-12-25"]);
});

test("lo guardado: sólo permisos conocidos y una vuelta posible; lo roto se descarta sin perder al líder", () => {
  assert.deepEqual(ausenciaSana({ desde: 10, hasta: 20, puede: ["plata", "volar", "pendiente"] }), { desde: 10, hasta: 20, puede: ["pendiente", "plata"] });
  for (const x of [null, "x", {}, { desde: 20, hasta: 10 }, { desde: 10, hasta: 11 + AUSENCIA_MAX_S }]) assert.equal(ausenciaSana(x), null);
  const l = { sid: "11111111-1111-4111-8111-111111111111", nombre: "uno", modelo: "claude-opus-5-5", effort: "high", creado: 1 };
  const leer = (ausencia: unknown) => leerGuardados(JSON.stringify({ version: 1, lideres: [{ ...l, ausencia }] }));
  assert.deepEqual(leer({ desde: 10, hasta: 20, puede: ["integrar"] })[0]?.ausencia, { desde: 10, hasta: 20, puede: ["integrar"] });
  assert.equal(leer("rota").length, 1);
  assert.equal(leer("rota")[0]?.ausencia, undefined);
});

test("de entrada no puede publicar, borrar ni gastar, y el mensaje lo dice", () => {
  assert.deepEqual([...PERMISOS_DE_SIEMPRE], ["pendiente", "integrar"]);
  const m = mensajeDormir(s(2026, 11, 23, 8), PERMISOS_DE_SIEMPRE, NOCHE);
  const [antes, despues] = m.split("Esto no lo hagas sin mí:");
  assert.match(antes!, /mañana a las 08:00/);
  assert.match(antes!, /- Seguir con lo pendiente\n- Integrar/);
  assert.match(despues!, /- Publicar.*\n- Borrar.*\n- Gastar plata/);
  assert.doesNotMatch(mensajeDormir(s(2026, 11, 23, 8), ["pendiente", "integrar", "publicar", "borrar", "plata"], NOCHE), /sin mí/);
});

test("cuándo vuelve, en palabras", () => {
  assert.equal(cuandoVuelve(s(2026, 11, 22, 23, 45), NOCHE), "hoy a las 23:45");
  assert.match(cuandoVuelve(s(2026, 11, 26, 9), NOCHE), /^el sábado,? 26 a las 09:00$/);
});
