// La tabla viaja con los hooks. Cada adaptador aporta los datos de su herramienta y conserva sus excepciones.
import { readFileSync } from "node:fs";

export const reglas = JSON.parse(readFileSync(new URL("reglas-worker.json", import.meta.url), "utf8"));
const porId = new Map(reglas.map((regla) => [regla.id, regla]));

export function patron(id, campo) {
  return porId.get(id).patron[campo];
}

/** Los patrones ya armados: un comando largo pregunta por el mismo cientos de miles de veces. */
const armados = new Map();
export function coincide(motor, id, campo, texto) {
  const regla = porId.get(id);
  if (!regla.motores.includes(motor)) return false;
  const clave = `${id} ${campo}`;
  let re = armados.get(clave);
  if (!re) armados.set(clave, (re = new RegExp(regla.patron[campo], regla.banderas?.[campo])));
  re.lastIndex = 0;
  return re.test(texto);
}

export function mensaje(motor, id, variables = {}, campo) {
  const regla = porId.get(id);
  const texto = regla[campo ?? ((motor === "codex" || motor === "grok") && regla.mensajeCodex ? "mensajeCodex" : "mensaje")];
  return texto.replace(/\{(\w+)\}/g, (marca, clave) => variables[clave] ?? marca);
}
