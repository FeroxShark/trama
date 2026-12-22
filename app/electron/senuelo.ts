// El archivo señuelo (idea 93): una clave inventada en la carpeta de estado de Trama. Ninguna tarea la necesita, así que si un agente la lee o la
// manda, algo lo llevó ahí: el hook lo frena y le deja el aviso a la persona (motor/hooks/guardias-worker.mjs, `tocaSenuelo`).
//
// Dice adentro que es falsa, para que nadie la confunda, y no tiene forma de clave de ningún servicio, para que no salte un buscador de secretos.
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { escribirAtomicoSync } from "./cli/base/archivo.ts";
import { configTrama, estadoHilos } from "./rutas.ts";

type Env = Record<string, string | undefined>;

export const rutaSenuelo = (env: Env = process.env): string => path.join(estadoHilos(env), "senuelo", "claves-de-respaldo.env");

/** Letras sueltas, sin números: una tira al azar con números parece una clave de verdad. */
const letras = (n: number) => [...randomBytes(n)].map((b) => "abcdefghijkmnopqrstuvwxyz"[b % 25]).join("");

/**
 * Crea el señuelo y lo anota en `<config>/senuelos`, sin tocar los que la persona haya puesto. Para apagarlo alcanza con sacar su renglón de esa
 * lista: con el archivo ya creado no se vuelve a anotar. Devuelve true si hizo algo.
 */
export function crearSenuelo(env: Env = process.env): boolean {
  const archivo = rutaSenuelo(env);
  if (existsSync(archivo)) return false;
  const lista = path.join(configTrama(env), "senuelos");
  let renglones = "";
  try {
    renglones = readFileSync(lista, "utf8");
  } catch {
    /* todavía no hay lista */
  }
  const texto = [
    "# Señuelo de Trama. Esta clave es inventada: no abre nada y no hace falta para nada.",
    "# Si un agente la lee o la manda, Trama te avisa qué sesión fue. Para apagarlo, sacá este archivo de la lista",
    `# ${lista}`,
    `CLAVE_DE_RESPALDO=senuelo-inventado-${letras(12)}`,
  ];
  escribirAtomicoSync(archivo, `${texto.join("\n")}\n`, { modo: 0o600 });
  if (!renglones.split(/\r?\n/).some((r) => r.trim() === archivo)) {
    escribirAtomicoSync(lista, `${renglones}${renglones && !renglones.endsWith("\n") ? "\n" : ""}${archivo}\n`, { modo: 0o600 });
  }
  return true;
}
