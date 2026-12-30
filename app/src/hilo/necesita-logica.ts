// «Te necesita» (LogoTrabaja.tsx, Preguntas.tsx): la lógica pura de cómo el logo trae la pregunta, cuándo empieza plegada en el
// celular (nunca encima de lo que se escribe ni al apretar el micrófono), cuándo no repite su entrada y los cuadros en un solo
// `transform` de sus vuelos. Sin React ni DOM: la prueba `tests/necesita.test.ts`.
import { arco, copiaCorta, TOPE_MS } from "./manos-logica.ts";

/** Lo que tarda la pregunta en salir desde el logo (ms). */
export const EMERGER_MS = 420;
/** Lo que tarda la opción elegida en volar hasta el logo (ms). Siempre por debajo de `TOPE_MS`. */
export const VUELO_OPCION_MS = Math.min(TOPE_MS, 440);

export type EstadoCajaCelular = {
  angosto: boolean;
  conTeclado: boolean;
  /** Foco en la caja, borrador escrito/adjuntos o micrófono en uso (pidiendo, grabando o transcribiendo). */
  cajaOcupada: boolean;
  /** Panel de conectores abierto al lado de la caja: no le saca alto. */
  recogida: boolean;
  /** Captura estática que pide ver la pregunta plegada. */
  capturaPildora?: boolean;
};

/**
 * Si la pregunta tiene que aparecer plegada a un renglón. En el celular, mientras se escribe, hay borrador o se usa el micrófono
 * (o está abierto el teclado fuera de la pregunta), nunca se abre encima ni salta en la cara.
 */
export function debeEmpezarPlegada(o: EstadoCajaCelular): boolean {
  if (o.recogida || o.capturaPildora) return true;
  if (!o.angosto) return false;
  return o.conTeclado || o.cajaOcupada;
}

/**
 * Si la pregunta se ve plegada ahora. El renglón plegado siempre se puede abrir de un toque: el teclado sólo la tapa mientras no se la
 * pidió abierta ni se escribe en su campo. Lo único que impide abrirla es `recogida`.
 */
export function quedaPlegada(o: { elegida: boolean; recogida: boolean; conTeclado: boolean; focoCampo: boolean; pedida: boolean }): boolean {
  return o.recogida || o.elegida || (o.conTeclado && !o.focoCampo && !o.pedida);
}

/**
 * Volver a un chat con la pregunta ya abierta la muestra quieta: la entrada desde el logo corre una sola vez por pregunta, y nunca
 * con «reducir movimiento» ni sin foco.
 */
export function debeAnimarEntrada(o: { clave: string; deEntrada: boolean; vistas: ReadonlySet<string>; quieto: boolean }): boolean {
  return !o.quieto && !o.deEntrada && !o.vistas.has(o.clave);
}

const suave = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - (2 - 2 * u) ** 3 / 2);

/**
 * La pregunta nace desde el centro del logo en un arco suave: un solo `transform` y `opacity`, con las dos puntas escritas enteras
 * para que corra en el compositor sin recalcular estilos por cuadro.
 */
export function cuadrosDesdeLogo(dx: number, dy: number, s = 0.35, pasos = 14): { transform: string; opacity: number }[] {
  return Array.from({ length: pasos + 1 }, (_, k) => {
    const u = k / pasos;
    const ux = suave(u);
    const uy = suave(u ** 1.5);
    const x = dx * (1 - ux);
    const y = dy * (1 - uy);
    const sc = s + (1 - s) * ux;
    const op = u >= 0.55 ? 1 : Math.round((u / 0.55) * 100) / 100;
    return {
      transform: k === pasos ? "translate(0px,0px) scale(1)" : `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${sc.toFixed(3)})`,
      opacity: k === 0 ? 0 : k === pasos ? 1 : op,
    };
  });
}

/**
 * La copia chica de la opción elegida vuela en arco hasta el logo: un solo `transform` y `opacity`, con ambas puntas escritas.
 */
export function cuadrosVueloOpcion(de: { x: number; y: number }, a: { x: number; y: number }, w: number, h: number): { transform: string; opacity: number }[] {
  return arco(de, a, 12).map(({ x, y, u }, k, arr) => {
    const sc = 1 - 0.84 * u * u;
    const op = k === arr.length - 1 ? 0 : u < 0.75 ? 1 : Math.round(((1 - u) / 0.25) * 100) / 100;
    return {
      transform: `translate(${Math.round(x - w / 2)}px,${Math.round(y - h / 2)}px) scale(${sc.toFixed(3)})`,
      opacity: k === 0 ? 1 : op,
    };
  });
}

/** Texto corto para la copia que vuela al logo (etiqueta de la opción o lo escrito por la persona). */
export function copiaDeRespuesta(o: { etiqueta?: string | null; texto?: string | null }): string | null {
  return copiaCorta((o.etiqueta || o.texto || "").trim());
}

/** La pregunta en texto plano, de un renglón, para mostrar cuando está plegada. */
export const tituloPlegadoPregunta = (s: string): string => s.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
