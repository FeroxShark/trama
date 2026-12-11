// Almacén y fórmula de puntaje del examen de obediencia (docs/diseno/examen-obediencia.md §4, pedazo 2).
// Guarda `<estado>/reparto/obediencia.json` (REPARTO_OBEDIENCIA lo cambia) con una entrada por modelo+effort, la nota (% de casos
// aprobados) y el detalle `por_caso`. Nada de esto corre todavía dentro de `reparto`: el cableado es el pedazo 5.
// Puro salvo leer/guardar el archivo; no lanza modelos ni toca `~/.claude`.
import { plataformaActual, caminoDe, estadoPa, type Plataforma } from "../rutas.ts";
import { canonico } from "./pa/modelo-canonico.ts";
import { escribirAtomicoSync, leerJsonSync } from "./base/archivo.ts";

/** Versión del formato de `obediencia.json`: otra versión se trata como vacío (no se adivina). */
export const VERSION_OBEDIENCIA = 1;
/** Peso máximo del examen en el puntaje de `reparto` (±; la integración en reparto es el pedazo 5). */
export const PESO_OBEDIENCIA = 5;
/** Nota neutra: 75 % de casos aprobados suma 0 puntos. */
export const NOTA_NEUTRA = 75;

/** Los casos sin respuesta evaluable se guardan como null, incluso si antes tenían nota. */
export type PorCaso = Record<string, boolean | null>;
const COBERTURA_MINIMA = 0.8;

export interface EntradaObediencia {
  modelo: string;
  effort: string;
  fecha: string;
  ok: number;
  total: number;
  /** Porcentaje entero de casos aprobados sobre los evaluados, con al menos 80 % de cobertura. */
  nota: number | null;
  dedup_de: string | null;
  por_caso: PorCaso;
  tokens?: { entrada: number; cache: number; salida: number };
  duracion_s?: number;
}

export interface Obediencia {
  version: typeof VERSION_OBEDIENCIA;
  suite_hash: string | null;
  /** Clave: `claveObediencia(modelo, effort)`. */
  modelos: Record<string, EntradaObediencia>;
}

export interface DatosExamen {
  modelo: string;
  effort: string;
  porCaso: PorCaso;
  fecha: string;
  suite_hash?: string | null;
  dedup_de?: string | null;
  tokens?: { entrada: number; cache: number; salida: number };
  duracion_s?: number;
}

export const vacioObediencia = (): Obediencia => ({ version: VERSION_OBEDIENCIA, suite_hash: null, modelos: {} });

/** La clave de una entrada: el mismo nombre único que `rindeDeModelos` (`modelo\teffort`). */
export function claveObediencia(modelo: string, effort?: string | null): string {
  const c = canonico(modelo, effort);
  return `${c.modelo}\t${c.effort}`;
}

/** Dónde queda el archivo: REPARTO_OBEDIENCIA, si no `<estado de pa>/reparto/obediencia.json` (estadoPa, con la plataforma pedida). */
export function rutaObediencia(env: NodeJS.ProcessEnv = process.env, home?: string, plat: Plataforma = plataformaActual()): string {
  if (env.REPARTO_OBEDIENCIA) return env.REPARTO_OBEDIENCIA;
  return caminoDe(plat).join(estadoPa(env, home, plat), "reparto", "obediencia.json");
}

/** Cuenta los casos aprobados y recalcula la nota desde `por_caso`; nunca confía en los números guardados. */
function conNota(e: Omit<EntradaObediencia, "ok" | "total" | "nota">): EntradaObediencia {
  const valores = Object.values(e.por_caso);
  const total = valores.filter((v) => v !== null).length;
  const ok = valores.filter((v) => v === true).length;
  const alcanza = total > 0 && total / valores.length >= COBERTURA_MINIMA;
  return { ...e, ok, total, nota: alcanza ? Math.round((ok * 100) / total) : null };
}

/** Valida el detalle de casos, incluido el formato anterior que sólo tenía booleanos. */
function porCasoValido(x: unknown): x is PorCaso {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  return Object.values(x).every((v) => v === null || typeof v === "boolean");
}

/**
 * Lee el archivo. Ausente, vacío, roto o de otra versión: un almacén vacío (nunca tira). Las entradas que no traen un `por_caso`
 * válido se descartan; los números guardados (`ok`, `total`, `nota`) se recalculan desde `por_caso`.
 */
export function leerObediencia(ruta: string = rutaObediencia()): Obediencia {
  const crudo = leerJsonSync<unknown>(ruta, undefined) as Record<string, unknown> | undefined;
  if (!crudo || typeof crudo !== "object" || crudo.version !== VERSION_OBEDIENCIA) return vacioObediencia();
  const modelos: Record<string, EntradaObediencia> = {};
  const origen = crudo.modelos && typeof crudo.modelos === "object" && !Array.isArray(crudo.modelos) ? (crudo.modelos as Record<string, unknown>) : {};
  for (const [clave, v] of Object.entries(origen)) {
    if (!v || typeof v !== "object") continue;
    const e = v as Record<string, unknown>;
    if (!porCasoValido(e.por_caso)) continue;
    const resto = e;
    modelos[clave] = conNota({
      modelo: String(resto.modelo ?? ""),
      effort: String(resto.effort ?? ""),
      fecha: String(resto.fecha ?? ""),
      dedup_de: typeof resto.dedup_de === "string" ? resto.dedup_de : null,
      por_caso: resto.por_caso as PorCaso,
      ...(resto.tokens !== undefined ? { tokens: resto.tokens as EntradaObediencia["tokens"] } : {}),
      ...(typeof resto.duracion_s === "number" ? { duracion_s: resto.duracion_s } : {}),
    });
  }
  return { version: VERSION_OBEDIENCIA, suite_hash: typeof crudo.suite_hash === "string" ? crudo.suite_hash : null, modelos };
}

/** Guarda el almacén de forma atómica (tmp + rename, como el resto de `<estado>`), con `\n` final. Crea la carpeta. */
export function guardarObediencia(o: Obediencia, ruta: string = rutaObediencia()): void {
  escribirAtomicoSync(ruta, JSON.stringify(o, null, 2) + "\n");
}

/**
 * Fusión incremental (pura): mete los casos de un examen en la entrada de ese modelo. Los casos ya guardados se conservan, un caso
 * vuelto a correr pisa el anterior, y la nota sale de todo `por_caso`. `tokens` y `duracion_s` se conservan del último examen que los trajo.
 */
export function fusionarObediencia(o: Obediencia, d: DatosExamen): Obediencia {
  const clave = claveObediencia(d.modelo, d.effort);
  const c = canonico(d.modelo, d.effort);
  const previa = o.modelos[clave];
  const por_caso: PorCaso = { ...(previa?.por_caso ?? {}), ...d.porCaso };
  const entrada = conNota({
    modelo: c.modelo,
    effort: c.effort,
    fecha: d.fecha,
    dedup_de: d.dedup_de === undefined ? previa?.dedup_de ?? null : d.dedup_de,
    por_caso,
    tokens: d.tokens ?? previa?.tokens,
    duracion_s: d.duracion_s ?? previa?.duracion_s,
  });
  if (entrada.tokens === undefined) delete entrada.tokens;
  if (entrada.duracion_s === undefined) delete entrada.duracion_s;
  return {
    version: VERSION_OBEDIENCIA,
    suite_hash: d.suite_hash ?? o.suite_hash,
    modelos: { ...o.modelos, [clave]: entrada },
  };
}

/**
 * Puntos que el examen suma al puntaje de `reparto`: `peso * (nota - 75) / 25`, acotado a ±peso (100 % = +peso, ≤50 % = -peso).
 * Sin dato (`null`) o con `peso` 0 da 0: un modelo sin examen nunca se castiga.
 */
export function puntosObediencia(nota: number | null | undefined, peso: number = PESO_OBEDIENCIA): number {
  if (nota == null || !Number.isFinite(nota) || !peso) return 0;
  const crudo = (peso * (nota - NOTA_NEUTRA)) / 25;
  return Math.min(peso, Math.max(-peso, crudo));
}
