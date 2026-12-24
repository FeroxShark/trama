// Un «Cómo verificar» con un hueco sin completar (`<los tuyos>`): pa ya no lo corre (comando-vedado.ts); acá, que al lanzar avise y que al
// terminar quede como «sin comando verificable».
import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoVerificacion, huecoDelBrief } from "../electron/cli/pa/verificar.ts";
import { motivoVedado } from "../electron/cli/pa/comando-vedado.ts";
import { avisarBrief } from "../electron/cli/pa/cli.ts";

const aviso = (v: string) => {
  let err = "";
  avisarBrief({ out: () => {}, err: (s) => (err += s) }, `Objetivo: x\nListo cuando: y\nCómo verificar: ${v}\nNo tocar: z`);
  return err;
};

test("hueco: al lanzar avisa que falta completarlo", () => {
  for (const v of ["node scripts/test.mjs <los tuyos>", "`npm test -- <archivo.test.ts>` desde app/", "<comando exacto>"]) assert.match(aviso(v), /falta completar <[^>]+>/, v);
});

test("hueco: no avisa por una redirección de verdad, un `<` entre comillas ni si hay otro comando completo", () => {
  for (const v of ["node x.mjs <entrada.txt", "node x.mjs <entrada.txt >salida.txt", "python3 - <<EOF", "git log --grep \"<b>\"", "npm test 2>&1", "\n- npm test -- <los tuyos>\n- npx tsc --noEmit"])
    assert.equal(aviso(v), "", v);
  // con un sh que no entiende `<(…)` (dash, el de Ubuntu) avisa que no se lee, pero nunca que falta completar un hueco
  assert.doesNotMatch(aviso("node x.mjs <(echo a) >b"), /falta completar/);
});

test("hueco: la comilla simple cita en Linux y Mac, no en el cmd.exe de Windows (ahí `<` redirige igual)", () => {
  const brief = "Cómo verificar: git log --grep '<b>'";
  assert.equal(huecoDelBrief(brief, "linux"), "");
  assert.equal(huecoDelBrief(brief, "win32"), "<b>");
});

test("hueco: al terminar queda «sin comando verificable»", () => {
  const motivo = motivoVedado("test -f <los tuyos>", "linux");
  assert.match(avisoVerificacion({ rc: 1, salida: "", noRepetible: motivo }, ""), /^sin comando verificable \(tiene un hueco sin completar \(«<los tuyos>»\)\)$/);
});

test("prosa: al lanzar avisa en una línea que no lo va a correr", () => {
  // el paréntesis suelto lo descubre `sh -n`, que en Windows no está
  for (const v of ["test de humo en la pantalla", ...(process.platform === "win32" ? [] : ["cargo test (con la guardia)"]), "mirar el formulario"])
    assert.match(aviso(v), /^pa: aviso: «Cómo verificar» no se lee como un comando[^\n]*\n$/, v);
  for (const v of ["npm test", "corré `npm test` y mirá"]) assert.equal(aviso(v), "", v);
});
