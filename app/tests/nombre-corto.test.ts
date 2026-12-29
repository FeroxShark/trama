import assert from "node:assert/strict";
import test from "node:test";
import { nombreCorto, nombreDePedidos } from "../electron/nombre-corto.ts";

const P = ["trama", "Trama", "canto-estudio"];
const casos: [string, string | null][] = [
  ["Quiero un panel y riel nuevos", "panel y riel nuevos"],
  ["Arreglá el mic cuando entro por Moonlight", "mic por Moonlight"],
  ["Privado: modo plan", "Privado: modo plan"],
  ["hola, soy Ana y necesito ayuda con mi PC", "ayuda con mi PC"],
  ["En Trama, el riel no anda", "riel no anda"],
  ["Revisá el build de canto estudio porque falla", null],
  ["che, podés agregar un botón de exportar a PDF en la app?", "botón de exportar PDF"],
  ["Fix the login page on Windows", "login page on Windows"],
  ["hola", null],
  ["Buenas! cómo va?", null],
  ["continuemos", null],
  ["ARREGLAR EL INSTALADOR NUEVO", "instalador nuevo"],
  ["[[revision-de-plan modelo=\"x\"]] mirá esto", null],
];

test("nombreCorto: 2 a 4 palabras del pedido, sin el proyecto, en minúscula salvo nombres propios", () => {
  for (const [m, esperado] of casos) assert.equal(nombreCorto(m, P), esperado, m);
});

test("nombreDePedidos: el primer mensaje que sirva; los saludos se saltean", () => {
  assert.equal(nombreDePedidos(["hola", "dale", "mejorá la barra lateral", "otra cosa distinta"]), "barra lateral");
  assert.equal(nombreDePedidos(["hola"]), null);
});

test("nombreCorto: un saludo no se come el principio de una palabra («Checkout», «Historial»)", () => {
  assert.match(nombreCorto("Checkout with cards") ?? "", /checkout/i);
  assert.match(nombreCorto("Historial de cambios") ?? "", /historial/i);
  assert.doesNotMatch(nombreCorto("che, arreglá el historial") ?? "", /\bche\b/i);
});
