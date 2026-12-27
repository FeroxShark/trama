// Lo puro de la espera de cupo: reconocer el corte de Claude y su hora (electron/limite-claude.ts), y el `<id>.cupo` (cli/pa/espera-cupo.ts).
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { leerEspera, MAX_RETOMAS, ponerEspera, posponerEspera, quitarEspera, retomaSolo, tomarEspera } from "../electron/cli/pa/espera-cupo.ts";
import { epochReset } from "../electron/cli/pa/resultado-lanzar.ts";
import { esLimiteDeClaude, REINTENTO_S, vuelveDeClaude } from "../electron/limite-claude.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const dir = carpetaTemporal("espera-cupo-");
after(() => rmSync(dir, { recursive: true, force: true }));
const s = (iso: string) => Date.parse(iso) / 1000;
const vuelve = (texto: string, ahora: string) => vuelveDeClaude(texto, epochReset(texto, { TZ: "UTC" }, Date.parse(ahora)), Date.parse(ahora), "UTC");

test("reconoce las frases del límite de Claude Code, y el campo aunque la frase cambie", () => {
  for (const x of ["5-hour", "session", "weekly", "usage", "Fable", "Opus"]) assert.ok(esLimiteDeClaude(`You've hit your ${x} limit · resets 8am`), x);
  assert.ok(esLimiteDeClaude("una frase nueva", { api_error: "usage_limit_reached" }));
  for (const x of ["API Error: 529 Overloaded", "HTTP 429 Too Many Requests", "falló el test", "limit of 5 files"]) assert.ok(!esLimiteDeClaude(x), x);
});

test("cuándo vuelve: hora suelta, fecha del semanal, cambio de año y zona del texto", () => {
  assert.equal(vuelve("You've hit your 5-hour limit · resets 8am (America/Argentina/Cordoba) · out of usage credits", "2026-12-22T10:01:00Z"), s("2026-12-22T11:00:00Z"));
  assert.equal(vuelve("You've hit your weekly limit · resets Dec 25, 8:30am (America/Argentina/Cordoba)", "2026-12-22T10:01:00Z"), s("2026-12-25T11:30:00Z"));
  assert.equal(vuelve("You've hit your weekly limit · resets Jan 2 at 12am (UTC)", "2026-12-28T10:00:00Z"), s("2027-01-02T00:00:00Z"));
  assert.equal(vuelve("You've hit your weekly limit · resets Jan 2, 2027, 5pm (Zona/Rara)", "2026-12-28T10:00:00Z"), s("2027-01-02T17:00:00Z"));
  assert.equal(vuelve("You've hit your weekly limit", "2026-12-28T10:00:00Z"), null);
});

test("una hora que acaba de pasar no es la de mañana: se reintenta a los minutos", () => {
  assert.equal(vuelve("You've hit your 5-hour limit · resets 8am (UTC)", "2026-12-22T08:01:00Z"), s("2026-12-22T08:01:00Z") + REINTENTO_S);
  // El semanal y el de un modelo, sin fecha porque faltaba menos de un día: tampoco esperan 24 h de más.
  for (const x of ["weekly", "Fable", "usage"]) {
    assert.equal(vuelve(`You've hit your ${x} limit · resets 8am (UTC)`, "2026-12-22T08:01:00Z"), s("2026-12-22T08:01:00Z") + REINTENTO_S, x);
    assert.equal(vuelve(`You've hit your ${x} limit · resets 8am (UTC)`, "2026-12-22T09:00:00Z"), s("2026-12-23T08:00:00Z"), `${x}: a 23 h es la de mañana`);
  }
});

test("el registro va y vuelve; roto o de otra forma no cuenta; un corte se toma una sola vez", () => {
  assert.equal(leerEspera(dir, "a"), null);
  ponerEspera(dir, "a", { esperando: true, vuelve: 10, retomas: 1, modelo: "claude-opus-5-6", effort: "high" });
  assert.deepEqual(leerEspera(dir, "a"), { version: 1, esperando: true, vuelve: 10, retomas: 1, modelo: "claude-opus-5-6", effort: "high" });
  assert.deepEqual([tomarEspera(dir, "a", 1), tomarEspera(dir, "a", 1), tomarEspera(dir, "a", 2)], [true, false, false], "la vez 2 todavía no existe");
  quitarEspera(dir, "a");
  assert.equal(leerEspera(dir, "a"), null);
  assert.equal(tomarEspera(dir, "a", 1), false, "la pararon después de leer la lista: no se relanza");
  writeFileSync(path.join(dir, "b.cupo"), "{roto");
  assert.equal(leerEspera(dir, "b"), null);
  assert.equal(MAX_RETOMAS, 3);
});

test("retomar solo: de fábrica sí; sólo un `false` escrito lo apaga", () => {
  const f = path.join(dir, "modelos.json");
  assert.equal(retomaSolo(f), true);
  for (const [cierre, va] of [[undefined, true], [{ umbral: 8 }, true], [{ retomar_solo: null }, true], [{ retomar_solo: false }, false]] as const) {
    writeFileSync(f, JSON.stringify({ version: 1, cierre }));
    assert.equal(retomaSolo(f), va);
  }
});

test("posponer no revive a una que pararon mientras tanto, ni pisa un corte más nuevo ni a la que ya la sigue", () => {
  const e = { esperando: true, vuelve: 10, retomas: 1, modelo: "claude-opus-5-6", effort: "high" };
  ponerEspera(dir, "p", { ...e, desde: 5, ventana: { ventana: "5h" } });
  assert.equal(posponerEspera(dir, "p", 1, 700), true);
  assert.deepEqual(leerEspera(dir, "p"), { version: 1, ...e, vuelve: 700, retomas: 2 });
  for (const vuelve of [900, null]) assert.equal(posponerEspera(dir, "p", 1, vuelve), false, "la lista era de antes del segundo corte");
  assert.equal(leerEspera(dir, "p")?.retomas, 2);
  ponerEspera(dir, "p", { ...e, relevo: "q" });
  assert.equal(posponerEspera(dir, "p", 1, 900), false, "otra la sigue y hace cola");
  assert.equal(posponerEspera(dir, "p", 1, 900, true), true, "ésa murió en cola");
  assert.equal(posponerEspera(dir, "p", 2, null), true);
  assert.equal(leerEspera(dir, "p"), null);
  assert.equal(posponerEspera(dir, "p", 2, 900), false, "la pararon");
  assert.equal(leerEspera(dir, "p"), null);
  ponerEspera(dir, "p", { ...e, esperando: false });
  assert.equal(posponerEspera(dir, "p", 1, 900), false, "ya siguió");
  assert.equal(leerEspera(dir, "p")?.esperando, false);
});
