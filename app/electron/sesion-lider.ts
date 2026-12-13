// `sesion:leer`: la bitácora de un líder para el panel «Misión». Sólo lee `<estado de la app>/sesiones/<id>.md` (la escribe `pa`).
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { rutaSesion } from "./cli/pa/sesion.ts";
import type { Plataforma } from "./rutas.ts";
import { leerSesionTexto, SESION_VACIA, type SesionLider } from "./sesion-lider-texto.ts";

export async function leerSesionLider(id: unknown): Promise<SesionLider> {
  if (typeof id !== "string" || !id) return SESION_VACIA;
  try {
    return leerSesionTexto(await readFile(rutaSesion({ env: process.env, home: homedir(), plat: process.platform as Plataforma }, id), "utf8"));
  } catch {
    return SESION_VACIA; // todavía no hay bitácora
  }
}
