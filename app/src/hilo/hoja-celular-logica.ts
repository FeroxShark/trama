// Lo que decide la hoja del celular (HojaCelular.tsx): cómo se mueve, cuándo un toque vale, qué pedido se muestra y cómo se cuenta un
// permiso en palabras simples. Puro: lo prueba `tests/hoja-celular.test.ts`.
import type { Herramienta, Lider } from "../datos/contrato";

// --- El movimiento -------------------------------------------------------------------------------------------------------------

/** Dónde está la hoja: `y` son px hacia abajo desde su lugar (0, abierta) y `v` la velocidad en px/s. */
export type Punto = { y: number; v: number };

const RESPUESTA_S = 0.32;
const FRENO = 0.92;

/** Un cuadro del resorte hacia `meta`. Sale de donde esté y con la velocidad que traiga: cortarlo a mitad no salta. */
export function cuadro(p: Punto, meta: number, dt: number): Punto {
  const w = (2 * Math.PI) / RESPUESTA_S;
  const h = Math.min(0.032, Math.max(0, dt)) / 4;
  let { y, v } = p;
  for (let i = 0; i < 4; i++) {
    v += (-w * w * (y - meta) - 2 * FRENO * w * v) * h;
    y += v * h;
  }
  return Math.abs(y - meta) < 0.4 && Math.abs(v) < 12 ? { y: meta, v: 0 } : { y, v };
}

/** El dedo la lleva 1 a 1 hacia abajo; hacia arriba se resiste, sin despegarse. */
export const conDedo = (d: number): number => (d >= 0 ? d : -14 * (1 - Math.exp(d / 60)));

/** Al soltar: baja si la llevó lejos o si la tiró hacia abajo; un tirón hacia arriba la deja abierta aunque esté baja. */
export function bajaAlSoltar(y: number, v: number, alto: number): boolean {
  if (v < -250) return false;
  return v > 450 || y > Math.min(140, alto * 0.35);
}

// --- Una hoja a la vez -----------------------------------------------------------------------------------------------------------

let adjuntando = 0;
/** La del clip quedó abierta (devuelve cómo soltarla): mientras está, «Cómo va» no sube solo, que sería una hoja sobre otra. */
export function marcarAdjuntando(): () => void {
  adjuntando++;
  return () => void adjuntando--;
}
export const hayAdjuntando = (): boolean => adjuntando > 0;

// --- El micrófono abierto --------------------------------------------------------------------------------------------------------

let grabando = 0;
/** Se está dictando (devuelve cómo soltarlo): la hoja de una pregunta se abre dejando la caja a la vista, así la grabación se puede terminar. */
export function marcarGrabando(): () => void {
  grabando++;
  return () => void grabando--;
}
export const hayGrabacion = (): boolean => grabando > 0;

// --- Lo que dice la píldora ------------------------------------------------------------------------------------------------------

/** La pregunta sin las marcas de markdown: la píldora es texto plano. */
export const enPlano = (s: string): string => s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();

// --- El toque accidental ---------------------------------------------------------------------------------------------------------

/** Cuánto ignora toques lo que recién aparece. */
export const ESPERA_TOQUE_MS = 450;

/** Un toque cuenta sólo si empezó con lo que se ve ya puesto hace un rato: ni el que venía de antes ni el que cae justo al aparecer. */
export const toqueVale = (apoyo: number, aparecio: number): boolean => apoyo - aparecio >= ESPERA_TOQUE_MS;

// --- Qué pedido se ve ------------------------------------------------------------------------------------------------------------

/** El que se estaba mirando sigue mientras exista, aunque lleguen otros: nada cambia bajo el dedo. Si se fue, el primero. */
export const pedidoVigente = (claves: readonly string[], actual: string | null): string | null => (actual !== null && claves.includes(actual) ? actual : (claves[0] ?? null));

/** Cuántos chats, sin contar el que se mira, no avanzan sin la persona: una pregunta o un permiso sin contestar, o se cortaron. */
export function otrosEsperan(lideres: Iterable<Pick<Lider, "id" | "pide" | "espera" | "caido">>, id: string | null): number {
  let n = 0;
  for (const l of lideres) if (l.id !== id && !l.caido && (l.pide || (l.espera && l.espera.motivo !== "listo"))) n++;
  return n;
}

// --- El permiso en palabras simples ----------------------------------------------------------------------------------------------

export type ClavePermiso = "permiso.quiere.comando" | "permiso.quiere.leer" | "permiso.quiere.cambiar" | "permiso.quiere.pagina" | "permiso.quiere.buscar" | "permiso.quiere.delegar" | "permiso.titulo";
const QUIERE: Record<string, ClavePermiso> = {
  Bash: "permiso.quiere.comando",
  Read: "permiso.quiere.leer",
  Glob: "permiso.quiere.leer",
  Grep: "permiso.quiere.leer",
  LS: "permiso.quiere.leer",
  Write: "permiso.quiere.cambiar",
  Edit: "permiso.quiere.cambiar",
  MultiEdit: "permiso.quiere.cambiar",
  NotebookEdit: "permiso.quiere.cambiar",
  WebFetch: "permiso.quiere.pagina",
  WebSearch: "permiso.quiere.buscar",
  Task: "permiso.quiere.delegar",
  Agent: "permiso.quiere.delegar",
};

export type PermisoClaro = {
  /** La clave del título (`permiso.titulo` lleva el nombre de la herramienta). */
  titulo: ClavePermiso;
  /** Para qué es, como lo describió quien lo pide; `""`: no lo dijo. */
  para: string;
  /** Lo que corre de verdad, entero y con sus renglones; `null`: no se sabe. */
  corre: string | null;
  /** Lo que corre llegó recortado. */
  cortado: boolean;
  /** Se ve sin tocar nada: hay un motivo para mirarlo, o ninguna descripción que lo cuente. */
  aLaVista: boolean;
};

const texto = (x: unknown): string => (typeof x === "string" ? x : x === undefined || x === null ? "" : JSON.stringify(x, null, 2));

/** Todo lo que recibe la herramienta, sin su descripción: el comando tal cual o, en las demás, cada dato con su nombre. */
function entero(d: Pick<Herramienta, "entrada">): string {
  if (typeof d.entrada.command === "string") return d.entrada.command;
  const datos = Object.entries(d.entrada).filter(([k, v]) => k !== "description" && texto(v));
  return datos.length === 1 ? texto(datos[0][1]) : datos.map(([k, v]) => `${k}: ${texto(v)}`).join("\n");
}

/** La llamada de un pedido, buscada desde el final de lo que se ve. */
export function llamadaDe(id: string | null, mensajes: readonly { det?: readonly Herramienta[] }[]): Herramienta | null {
  if (id) for (let i = mensajes.length - 1; i >= 0; i--) for (const d of mensajes[i].det ?? []) if (d.id === id) return d;
  return null;
}

/**
 * El permiso como se le cuenta a la persona. Con un motivo (lo dijo un hook) manda lo que corre, a la vista, y no cómo lo describe el modelo.
 * Nada dice si se puede deshacer: la app no lo sabe.
 */
export function permisoClaro(p: { herramienta: string; detalle: string | null; motivo?: string }, llamada: Pick<Herramienta, "entrada" | "cortado"> | null): PermisoClaro {
  const titulo = Object.hasOwn(QUIERE, p.herramienta) ? QUIERE[p.herramienta] : "permiso.titulo";
  if (!llamada) return { titulo, para: p.motivo ? "" : (p.detalle ?? ""), corre: p.motivo ? p.detalle : null, cortado: !!p.motivo && !!p.detalle?.endsWith("…"), aLaVista: !!p.motivo };
  const dice = p.motivo ? "" : texto(llamada.entrada.description).trim();
  const corre = entero(llamada) || p.detalle;
  return { titulo, para: dice, corre, cortado: !!llamada.cortado, aLaVista: !dice };
}
