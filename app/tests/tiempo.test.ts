import { test } from "node:test";
import assert from "node:assert/strict";
import { cambiarIdioma } from "../src/i18n/index.ts";
import { cuando, cuandoLargo, pintorCuando, pintorEsperaCupo, pintorHace, pintorReinicio, pintorResta } from "../src/tiempo.ts";

const MIN = 60;
const HORA = 3600;
const DIA = 86400;

test("lo que falta para el reinicio: se lee, en largo y en corto", () => {
  const largo = pintorReinicio(1_000_000);
  const corto = pintorResta(1_000_000);
  const hace = (falta: number) => [largo(1_000_000 - falta).texto, corto(1_000_000 - falta).texto];
  assert.deepEqual(hace(16 * MIN), ["resets in 16 min", "in 16 min"]);
  assert.deepEqual(hace(13 * HORA + 25 * MIN + 30), ["resets in 13 h 25 min", "in 13 h 25 min"]);
  assert.deepEqual(hace(2 * HORA + 20), ["resets in 2 h", "in 2 h"]);
  assert.deepEqual(hace(20), ["resets in 1 min", "in 1 min"]);
  assert.deepEqual(hace(3 * DIA + 5 * HORA + 40 * MIN), ["resets in 3 d 5 h", "in 3 d 5 h"]);
  assert.deepEqual(hace(0), ["resets now", "now"]);
  cambiarIdioma("es");
  try {
    assert.deepEqual(hace(16 * MIN), ["se reinicia en 16 min", "en 16 min"]);
    assert.deepEqual(hace(13 * HORA + 25 * MIN), ["se reinicia en 13 h 25 min", "en 13 h 25 min"]);
    assert.deepEqual(hace(0), ["se reinicia ya", "ya"]);
  } finally {
    cambiarIdioma("en");
  }
  assert.equal(corto(1_000_050).en, Infinity);
});

test("el reinicio se repinta cuando cambia el texto", () => {
  for (const p of [pintorReinicio(1_000_000), pintorResta(1_000_000)]) {
    assert.equal(p(1_000_000 - (2 * HORA + 10 * MIN + 20)).en, 20);
    assert.equal(p(1_000_000 - 14 * MIN).en, MIN);
    assert.equal(p(1_000_000 - (3 * DIA + 5 * HORA + 40 * MIN)).en, 40 * MIN);
  }
});

test("el tooltip del reinicio dice la fecha y hora exactas, con el mes y el año sólo si no son los de ahora", () => {
  const a = new Date(2026, 9, 3, 16, 34).getTime() / 1000;
  const hoy = pintorCuando(new Date(2026, 9, 3, 16, 50).getTime() / 1000);
  const manana = pintorCuando(new Date(2026, 9, 4, 9, 0).getTime() / 1000);
  const jueves = pintorCuando(new Date(2026, 9, 8, 9, 0).getTime() / 1000);
  const otroMes = pintorCuando(new Date(2026, 10, 2, 9, 0).getTime() / 1000);
  const otroAnio = pintorCuando(new Date(2027, 0, 5, 9, 0).getTime() / 1000);
  assert.equal(hoy(a).texto, "resets Sat 3 at 16:50");
  assert.equal(hoy(a).en, 16 * MIN);
  assert.equal(hoy(a + 17 * MIN).texto, "resets now");
  assert.equal(manana(a).texto, "resets Sun 4 at 09:00");
  assert.equal(jueves(a).texto, "resets Thu 8 at 09:00");
  assert.equal(otroMes(a).texto, "resets Mon 2 Nov at 09:00");
  assert.equal(otroAnio(a).texto, "resets Tue 5 Jan 2027 at 09:00");
  // El texto no cambia hasta el reinicio: se repinta cuando llega.
  assert.equal(jueves(a).en, 4 * DIA + 16 * HORA + 26 * MIN);
  cambiarIdioma("es");
  try {
    assert.equal(hoy(a).texto, "vuelve el sáb 3 a las 16:50");
    assert.equal(manana(a).texto, "vuelve el dom 4 a las 09:00");
    assert.equal(jueves(a).texto, "vuelve el jue 8 a las 09:00");
    assert.equal(otroMes(a).texto, "vuelve el lun 2 nov a las 09:00");
    assert.equal(otroAnio(a).texto, "vuelve el mar 5 ene 2027 a las 09:00");
  } finally {
    cambiarIdioma("en");
  }
});

test("la hora de un mensaje: hoy sólo la hora, ayer, otro día con la fecha, otro año con el año", () => {
  // En hora local, como la muestra la vista.
  const en = (y: number, m: number, d: number, h: number, mi: number) => new Date(y, m, d, h, mi).getTime() / 1000;
  const ahora = en(2026, 9, 3, 0, 30);
  assert.equal(cuando(en(2026, 9, 3, 0, 5), ahora), "00:05");
  assert.equal(cuando(en(2026, 9, 2, 22, 41), ahora), "yesterday 22:41", "pasada la medianoche ya es ayer");
  assert.equal(cuando(en(2026, 9, 1, 9, 5), ahora), "Oct 1 09:05");
  assert.equal(cuando(en(2025, 11, 31, 9, 5), ahora), "Dec 31, 2025 09:05");
  assert.equal(cuando(en(2026, 9, 3, 0, 40), ahora), "00:40", "un reloj adelantado no da fechas raras");
  cambiarIdioma("es");
  assert.equal(cuando(en(2026, 9, 2, 22, 41), ahora), "ayer 22:41");
  assert.equal(cuando(en(2026, 9, 1, 9, 5), ahora), "1 oct 09:05");
  assert.match(cuandoLargo(en(2026, 9, 2, 22, 41)), /2 de octubre de 2026.*22:41/);
  cambiarIdioma("en");
});

test("hace cuánto: menos de 24 h nunca dice «ayer» (hace 6 h, hace 23 h); «ayer» es de 24 a 48 h; recién desde una semana, la fecha", () => {
  const AHORA = Date.parse("2026-11-02T03:00:00") / 1000; // de madrugada: lo de las 22 h de «ayer» (calendario) tiene 5 h
  cambiarIdioma("es");
  try {
    const hace = (seg: number) => pintorHace(AHORA - seg)(AHORA).texto;
    assert.equal(hace(30 * MIN), "hace 30 m");
    assert.equal(hace(5 * HORA), "hace 5 h", "las 22 h del día anterior no son «ayer»: pasaron 5 h");
    assert.equal(hace(6 * HORA), "hace 6 h");
    assert.equal(hace(23 * HORA + 59 * MIN), "hace 23 h");
    assert.equal(hace(24 * HORA), "ayer");
    assert.equal(hace(47 * HORA), "ayer");
    assert.equal(hace(6 * DIA), "hace 6 d");
    assert.match(hace(8 * DIA), /\d/, "pasada la semana es una fecha corta");
    assert.doesNotMatch(hace(8 * DIA), /hace/);
  } finally {
    cambiarIdioma("en");
  }
});

test("lo que espera cupo: a qué hora sigue, con el día si es el semanal; pasada la hora no la repite", () => {
  const a = new Date(2026, 11, 22, 6, 0).getTime() / 1000;
  const hoy = pintorEsperaCupo(new Date(2026, 11, 22, 8, 0).getTime() / 1000);
  const viernes = pintorEsperaCupo(new Date(2026, 11, 25, 8, 0).getTime() / 1000);
  assert.equal(viernes(a).texto, "Waiting for quota, resumes on Fri 25 at 08:00 AM");
  cambiarIdioma("es");
  try {
    assert.equal(hoy(a).texto, "Espera cupo, sigue a las 08:00");
    assert.equal(hoy(a).en, 2 * HORA, "se repinta a la hora");
    assert.equal(hoy(a + 2 * HORA).texto, "Volvió el cupo, sigue cuando haya lugar");
    assert.equal(viernes(a).texto, "Espera cupo, sigue el vie 25 a las 08:00");
  } finally {
    cambiarIdioma("en");
  }
});
