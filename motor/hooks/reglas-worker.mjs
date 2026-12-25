// La tabla viaja con los hooks. Cada adaptador aporta los datos de su herramienta y conserva sus excepciones.
import { readFileSync } from "node:fs";

export const reglas = JSON.parse(readFileSync(new URL("reglas-worker.json", import.meta.url), "utf8"));
const porId = new Map(reglas.map((regla) => [regla.id, regla]));

export function patron(id, campo) {
  return porId.get(id).patron[campo];
}

export function coincide(motor, id, campo, texto) {
  const regla = porId.get(id);
  return regla.motores.includes(motor) && new RegExp(regla.patron[campo], regla.banderas?.[campo]).test(texto);
}

export function mensaje(motor, id, variables = {}, campo) {
  const regla = porId.get(id);
  const texto = regla[campo ?? ((motor === "codex" || motor === "grok") && regla.mensajeCodex ? "mensajeCodex" : "mensaje")];
  return texto.replace(/\{(\w+)\}/g, (marca, clave) => variables[clave] ?? marca);
}
