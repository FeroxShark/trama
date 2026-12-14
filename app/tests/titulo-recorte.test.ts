import assert from "node:assert/strict";
import test from "node:test";
import { tituloCorto, tituloLider } from "../electron/tema.ts";

const LARGO =
  "Hola soy Gonza y necesito ayuda con mi PC estuve utilizando Gemini 3.8 flash en high para hacer algunas tareas y me empezó a spamear ventanas de CMD a la vez";

test("tituloCorto: saludo y presentación afuera, una frase corta de ≤60 caracteres", () => {
  const t = tituloCorto(LARGO);
  assert.ok(t.length <= 60, t);
  assert.ok(t.startsWith("Necesito ayuda con mi PC"), t);
  assert.ok(!/hola|gonza/i.test(t), t);
  assert.equal(tituloCorto("Hola, soy Ana. Revisá el build de omc. Falla en CI"), "Revisá el build de omc");
  assert.equal(tituloCorto("  Retomá omc v2.   Leé ~/omc/PLAN.md\nsegunda línea"), "Retomá omc v2. Leé ~/omc/PLAN.md");
  // Un mensaje que es sólo un saludo no queda vacío.
  assert.equal(tituloCorto("Hola"), "Hola");
});
