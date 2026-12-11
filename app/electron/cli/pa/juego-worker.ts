// Admisión protegida en destino para los encargos de otra máquina (docs/diseno/workers-en-otra-maquina.md, §4 y §7, pedazo 10).
// `Admision` (puestos.ts) pregunta acá antes de admitir y cada vez que sale de la cola. Sólo mira los encargos remotos con la
// capacidad encendida: una corrida local no cambia. Falla cerrado: sin garantías no entra, y el motivo empieza con «juego:».
// Mientras no haya control de GPU de punta a punta, un encargo remoto sólo infiere en la nube y no corre nada que pida GPU.
import path from "node:path";
import { ENV_JEFE_MAQUINA, workersRemotosActivos } from "./async.ts";
import type { Env, Pa } from "./entorno.ts";
import { esLocal } from "./modelos.ts";
import { VARS_ANULACION_POLITICA, verificarPoliticaJuegoLinux, type OpcionesPoliticaLinux } from "./prioridad.ts";

/** `1`: el encargo necesita la GPU. */
export const ENV_REQUIERE_GPU = "PA_REQUIERE_GPU";
/** `1`: el destino exige que ni un comando arbitrario del worker use la GPU. */
export const ENV_GARANTIA_GPU = "PA_EXIGIR_GARANTIA_GPU";

export interface OpcionesJuego {
  /** Inyectables para pruebas: los mismos de `verificarPoliticaJuegoLinux`. */
  anda?: OpcionesPoliticaLinux["anda"];
  correr?: OpcionesPoliticaLinux["correr"];
  /** Espera entre reintentos en cola (el detector es un proceso aparte: no se lo corre cada medio segundo). */
  pausaMs?: number;
}

export const PAUSA_JUEGO_MS = 5000;

/** ¿Es un encargo de otra máquina, con la capacidad encendida? */
export const encargoRemoto = (env: Env): boolean => workersRemotosActivos(env) && Boolean(env[ENV_JEFE_MAQUINA]);

/** Lo que ya se sabe que no se puede garantizar, sin consultar nada ("" = seguir). Se mira antes de tomar lugar o puesto. */
export function motivoSinGarantias(pa: Pa, modelo: string): string {
  if (!encargoRemoto(pa.env)) return "";
  if (pa.plat !== "linux") return "juego: este destino no tiene política nativa de CPU y GPU para proteger el juego";
  if (pa.env[ENV_REQUIERE_GPU] === "1" || pa.env[ENV_GARANTIA_GPU] === "1")
    return "juego: el encargo pide GPU y este destino todavía no puede controlarla";
  if (!modelo) return "juego: no se sabe con qué modelo corre el encargo";
  if (esLocal(modelo) || modelo.toLowerCase().startsWith("dsh:ollama"))
    return `juego: un encargo remoto sólo usa modelos de nube; '${modelo}' corre en la GPU de este equipo`;
  return "";
}

/**
 * Verifica (y aplica) el tope de CPU del juego ("" = se puede admitir). Si admite, saca del entorno con el que se va a lanzar
 * el worker las variables que lo sacarían del slice (`PA_SIN_SLICE` y las del detector).
 */
export function motivoPoliticaJuego(pa: Pa, o: OpcionesJuego = {}): string {
  if (!encargoRemoto(pa.env)) return "";
  const p = verificarPoliticaJuegoLinux({
    env: pa.env,
    plat: pa.plat,
    scriptTope: path.join(pa.bin, "trama-tope-juego"),
    remoto: true,
    anda: o.anda,
    correr: o.correr,
  });
  if (!p.ok) return `juego: ${p.motivo}`;
  for (const k of VARS_ANULACION_POLITICA) delete pa.env[k];
  return "";
}
