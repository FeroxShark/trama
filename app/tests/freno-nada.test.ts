// `frenoEsNada` (decision-nada.ts): un FRENÓ «nada. <explicación>» no dispara autopsia ni aviso de frenado.
import assert from "node:assert/strict";
import test from "node:test";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { frenoEsNada } from "../electron/cli/pa/decision-nada.ts";
import { guardarAutopsia } from "../electron/cli/pa/resultado-lanzar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

test("frenoEsNada: «nada» + puntuación + explicación sin pendientes es nada", () => {
  for (const s of [
    "nada",
    "Nada.",
    "**nada**",
    "nada. Un fixture estaba incompleto y lo corregí",
    "Nada: el fixture estaba incompleto y lo corregí.",
    "nada — tuve que rehacer un test",
    "nada, un comando tardó y terminó",
  ])
    assert.equal(frenoEsNada(s), true, s);
});

test("frenoEsNada: lo que deja algo pendiente o no empieza con «nada» sigue siendo freno", () => {
  for (const s of [
    "",
    "me falta la contraseña",
    "nadar contra la corriente",
    "nadador",
    "nada que decidir, pero falta la contraseña",
    "nada. Salvo que el test siga colgado",
    "nada. No pude correr los tests.",
    "nada. Quedó sin terminar la migración.",
    "nada. ¿Se borra la tabla?",
  ])
    assert.equal(frenoEsNada(s), false, s);
});

test("guardarAutopsia: «FRENÓ: nada. …» con rc=0 no escribe autopsia; «FRENÓ: me falta la contraseña» sí", async () => {
  const dir = carpetaTemporal("freno-nada-");
  const probar = async (freno: string, id: string) => {
    const out = path.join(dir, `${id}.json`);
    const result = `RESULTADO: hecho.\nARCHIVOS: ninguno\nDECISION: nada\nSIGUE: nada\nFRENÓ: ${freno}`;
    writeFileSync(out, JSON.stringify({ result }));
    return guardarAutopsia(out, { proj: dir, rc: 0, transcript: "", modelo: "m", effort: "", motor: "gemini", topeTurnos: false, limiteSesion: false });
  };
  assert.equal(await probar("nada. Un fixture estaba incompleto y lo corregí", "a"), "");
  assert.notEqual(await probar("me falta la contraseña", "b"), "");
});
