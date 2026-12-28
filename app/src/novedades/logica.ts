// Lo puro de «Qué cambió»: qué escenas tocan, cuántos cambios quedan para el historial y cuándo no se abre sola. Sin React ni fuente.
import { compararVersiones, versionNormal, type Entrada } from "../../electron/novedades-cambios.ts";
import type { Escena } from "./tipos";

export const TOPE = 5;

export type Tanda = {
  /** La más nueva primero, hasta `TOPE`. */
  escenas: readonly Escena[];
  /** Los cambios del historial que no tienen escena a la vista («y N arreglos más»). */
  mas: number;
};

/**
 * Las escenas de las versiones posteriores a `vista` y hasta `actual`, la más nueva primero (las de una misma versión, en el orden
 * del registro). `vista` null: nunca se vio esta pantalla (ya usaba Trama), van las últimas que haya. Una instalación nueva llega
 * con `vista` igual a `actual` (lo anota el main), así que no da nada; volver a una versión anterior, tampoco.
 */
export function queMostrar(escenas: readonly Escena[], entradas: readonly Entrada[], vista: string | null, actual: string | null): Tanda {
  const nada: Tanda = { escenas: [], mas: 0 };
  const act = versionNormal(actual);
  const v = vista === null ? null : versionNormal(vista);
  if (!act || (vista !== null && !v)) return nada;
  const nueva = (version: string) => compararVersiones(version, act) <= 0 && (v === null || compararVersiones(version, v) > 0);
  const salen = escenas
    .filter((e) => nueva(e.version))
    .sort((a, b) => compararVersiones(b.version, a.version))
    .slice(0, TOPE);
  if (!salen.length) return nada;
  // Nunca vista: se cuenta desde la versión más vieja que se muestra, no el historial entero.
  const piso = salen[salen.length - 1].version;
  const cambios = entradas.filter((e) => nueva(e.version) && (v !== null || compararVersiones(e.version, piso) >= 0)).reduce((n, e) => n + e.items.length, 0);
  return { escenas: salen, mas: Math.max(0, cambios - salen.length) };
}

/** Por qué no se abre sola. Con cualquiera en `true` queda la pastilla. */
export type Estorbos = {
  /** Ya empezó a escribir en algún campo desde que se abrió Trama. */
  escribio: boolean;
  /** Hay texto o archivos sin mandar en la caja. */
  borrador: boolean;
  /** Una pregunta o un permiso esperando respuesta. */
  pide: boolean;
  /** Otra ventana encima: un diálogo o un menú. */
  encima: boolean;
  /** El chat está recibiendo un dictado. */
  dictando: boolean;
};

export const seAbreSola = (e: Estorbos) => !e.escribio && !e.borrador && !e.pide && !e.encima && !e.dictando;

/** Lo que se ve en la página y no deja abrirla. Las guías (`.tour-*`) no cuentan: se esconden solas detrás de un diálogo. */
export function mirarPagina(doc: ParentNode): Pick<Estorbos, "borrador" | "encima" | "dictando"> {
  const campos = [...doc.querySelectorAll<HTMLTextAreaElement>("textarea, [contenteditable='true']")];
  const ventanas = [...doc.querySelectorAll<HTMLElement>('[aria-modal="true"], [role="dialog"], [role="alertdialog"], [role="menu"], [data-encima]')];
  return {
    borrador: campos.some((c) => (c.value ?? c.textContent ?? "").trim() !== ""),
    // Algunas quedan montadas y escondidas: sólo cuentan las que ocupan lugar.
    encima: ventanas.some((v) => !v.closest('[class*="tour-"]') && v.getClientRects().length > 0),
    dictando: doc.querySelector('.dic-t, .dic[data-fase="transcribiendo"]') !== null,
  };
}

/** A qué lámina lleva deslizar `dx` píxeles (o quedarse, si no alcanza o no hay más). */
export function alDeslizar(i: number, total: number, dx: number, umbral = 60): number {
  const j = dx < -umbral ? i + 1 : dx > umbral ? i - 1 : i;
  return Math.min(Math.max(j, 0), total - 1);
}

/** Cuánto se escala una escena de `ancho`×`alto` para entrar en el hueco, sin pasar de `tope`. */
export const escalaDe = (hueco: { ancho: number; alto: number }, escena: { ancho: number; alto: number }, tope: number) =>
  Math.max(0, Math.min(tope, hueco.ancho / escena.ancho, hueco.alto / escena.alto));
