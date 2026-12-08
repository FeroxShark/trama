// Escribe `maquinas.json` (las otras máquinas de trama) desde Ajustes y el primer arranque, sin tocar JSON a mano. Lo que llega
// se valida con el mismo parser que lo lee (maquinas-config.ts) y sólo se escribe lo que ese parser entiende: el archivo es el que
// el parser lee de vuelta. Escritura atómica (`escribirAtomicoSync`). Si el archivo que había no se entiende, se guarda una copia
// como `maquinas.json.roto` antes de reemplazarlo. Sin `electron`: lo prueba tests/maquinas-escribir.test.ts con un dir temporal.
import { copyFileSync, existsSync } from "node:fs";
import { escribirAtomicoSync } from "./cli/base/archivo.ts";
import { idDe, leerMaquinas, parsearMaquinas, SOLA, type ConfigMaquinas } from "./maquinas-config.ts";

/** Lo que llega de la pantalla: la forma del archivo sin `version` (la pone esta función). */
export type EntradaMaquinas = {
  esta: string;
  nombre?: string;
  color?: string;
  maquinas?: { id: string; nombre?: string; url: string; prender?: string | boolean }[];
};

/** El archivo tal como se escribe: lo que el parser entiende, sin nada de más. */
export function aArchivo(c: ConfigMaquinas): Record<string, unknown> {
  return {
    version: 1,
    esta: c.esta,
    ...(c.nombre ? { nombre: c.nombre } : {}),
    ...(c.color ? { color: c.color } : {}),
    maquinas: c.maquinas.map((m) => ({ id: m.id, nombre: m.nombre, url: m.url, ...(m.prender ? { prender: m.prender } : {}) })),
  };
}

/** Valida lo que llega con el parser: la config que resultaría, o por qué no (sin escribir nada). */
export function validarMaquinas(entrada: unknown): { ok: ConfigMaquinas } | { error: string } {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada)) return { error: "maquinas.json: no es un objeto" };
  const e = entrada as Partial<EntradaMaquinas>;
  if (typeof e.esta !== "string") return { error: 'maquinas.json: falta "esta"' };
  const r = parsearMaquinas({ ...e, version: 1 });
  if ("error" in r) return { error: r.error };
  if (r.malas.length) return { error: `maquinas.json: ${r.malas.join("; ")}` };
  return { ok: r };
}

/**
 * Lo que la pantalla muestra y edita. `nueva`: no hay archivo todavía (el primer arranque: el nombre sale del equipo y el id de
 * él). `roto`: el archivo que hay no se entiende (se muestra por qué; guardar lo reemplaza y deja una copia `.roto`).
 */
export type VistaMaquinas = { esta: string; nombre?: string; color?: string; maquinas: ConfigMaquinas["maquinas"]; nueva: boolean; roto?: string };

/** Lo que hay en `maquinas.json` para editar; `equipo` es el nombre de esta máquina (sólo sirve de sugerencia si no hay archivo). */
export function vistaMaquinas(archivo: string, equipo: string): VistaMaquinas {
  const sugerido = equipo.trim().slice(0, 40) || "trama";
  const c = leerMaquinas(archivo);
  if ("error" in c) return { esta: idDe(sugerido), nombre: sugerido, maquinas: [], nueva: false, roto: c.error };
  if (c === SOLA) return { esta: idDe(sugerido), nombre: sugerido, maquinas: [], nueva: true };
  return { esta: c.esta, ...(c.nombre ? { nombre: c.nombre } : {}), ...(c.color ? { color: c.color } : {}), maquinas: c.maquinas, nueva: false };
}

/**
 * Valida y escribe `maquinas.json`. Devuelve la config tal como quedó en el archivo; lanza un Error con el motivo si no
 * valida (y en ese caso no toca el archivo).
 */
export function escribirMaquinas(archivo: string, entrada: unknown): ConfigMaquinas {
  const v = validarMaquinas(entrada);
  if ("error" in v) throw new Error(v.error);
  if (existsSync(archivo) && "error" in leerMaquinas(archivo)) copyFileSync(archivo, `${archivo}.roto`);
  escribirAtomicoSync(archivo, JSON.stringify(aArchivo(v.ok), null, 2) + "\n");
  return v.ok;
}
