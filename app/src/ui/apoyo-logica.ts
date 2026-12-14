// Lo que deciden las piezas de apoyo (src/ui/apoyo.tsx), sin React ni DOM: cuándo se abre y se cierra un tooltip, dónde va y el tono
// automático de un anillo. Puro: lo prueba `tests/apoyo.test.ts`.
import { nivelBarra } from "./barra-cupo-logica.ts";

/** Lo que tarda en salir con el mouse encima (al foco sale sin demora). */
export const DEMORA_MS = 700;
/** Cuánto sigue «caliente» después de cerrarse uno: en ese rato los vecinos salen al instante. */
export const ENFRIA_MS = 300;
/** El rato para cruzar del disparador a la burbuja sin que se cierre. */
export const CRUCE_MS = 100;

/** `instante`: sin animación (se pasa de un tooltip a otro). */
export type AlCambiar = (abierto: boolean, instante: boolean) => void;

export interface ControlTip {
  /** El mouse entró al disparador o a la burbuja. */
  entrar(): void;
  /** El mouse salió de cualquiera de los dos. */
  salir(): void;
  /** Sin demora: llegó el foco del teclado o se tocó el ⓘ. */
  abrirYa(): void;
  cerrarYa(): void;
  /** Esc: `true` si había una burbuja a la vista (la tecla queda consumida). Lo que estaba por salir ya no sale. */
  escape(): boolean;
  /** Se desmontó: sin relojes ni burbuja. El control se puede volver a usar. */
  soltar(): void;
}

// El estado es de toda la app: hay una sola burbuja a la vez y «caliente» vale para todos.
let actual: { cerrar(instante: boolean): void } | null = null;
let caliente = false;
let reloj: ReturnType<typeof setTimeout> | undefined;

export function controlTip(alCambiar: AlCambiar): ControlTip {
  let abierto = false;
  let abre: ReturnType<typeof setTimeout> | undefined;
  let cierra: ReturnType<typeof setTimeout> | undefined;
  const frenar = () => {
    clearTimeout(abre);
    clearTimeout(cierra);
    abre = cierra = undefined;
  };
  const yo = {
    cerrar(instante: boolean) {
      frenar();
      if (!abierto) return;
      abierto = false;
      actual = null;
      caliente = true;
      clearTimeout(reloj);
      reloj = setTimeout(() => (caliente = false), ENFRIA_MS);
      alCambiar(false, instante);
    },
  };
  const abrir = () => {
    frenar();
    if (abierto) return;
    actual?.cerrar(true);
    const instante = caliente;
    clearTimeout(reloj);
    caliente = true;
    abierto = true;
    actual = yo;
    alCambiar(true, instante);
  };
  return {
    entrar() {
      clearTimeout(cierra);
      if (abierto || abre !== undefined) return;
      if (caliente) abrir();
      else abre = setTimeout(abrir, DEMORA_MS);
    },
    salir() {
      frenar();
      if (abierto) cierra = setTimeout(() => yo.cerrar(false), CRUCE_MS);
    },
    abrirYa: abrir,
    cerrarYa: () => yo.cerrar(false),
    escape() {
      const habia = abierto;
      yo.cerrar(false);
      return habia;
    },
    soltar: () => yo.cerrar(true),
  };
}

/**
 * Esc para quien lo escucha antes que la burbuja (`useFoco`: su oyente se anotó primero y se comería la tecla): cierra la que esté a la
 * vista y devuelve `true`.
 */
export function escaparTip(): boolean {
  if (!actual) return false;
  actual.cerrar(false);
  return true;
}

/** Si hay algo para decir: sin texto, el `Tooltip` no dibuja burbuja (el 0 sí se dice). */
export const hayTexto = (texto: unknown): boolean => texto !== null && texto !== undefined && texto !== false && texto !== "";

export type Lado = "arriba" | "abajo";

interface Caja {
  left: number;
  top: number;
  bottom: number;
  width: number;
}

const BORDE = 8;
const SEPARA = 6;

/**
 * Dónde va la burbuja: centrada en el disparador, del lado pedido, y del otro si ahí no entra; nunca cortada por la ventana.
 * `origen` es el x (dentro de la burbuja) desde donde crece: el centro del disparador.
 */
export function ubicar(de: Caja, tam: { ancho: number; alto: number }, vista: { ancho: number; alto: number }, pedido: Lado = "arriba") {
  const entra = { arriba: de.top - SEPARA - tam.alto >= BORDE, abajo: de.bottom + SEPARA + tam.alto <= vista.alto - BORDE };
  const otro: Lado = pedido === "arriba" ? "abajo" : "arriba";
  const lado = entra[pedido] || !entra[otro] ? pedido : otro;
  const centro = de.left + de.width / 2;
  const x = Math.round(Math.max(BORDE, Math.min(centro - tam.ancho / 2, vista.ancho - tam.ancho - BORDE)));
  const libre = lado === "arriba" ? de.top - SEPARA - tam.alto : de.bottom + SEPARA;
  const y = Math.round(Math.max(BORDE, Math.min(libre, vista.alto - tam.alto - BORDE)));
  return { x, y, lado, origen: Math.round(Math.max(0, Math.min(centro - x, tam.ancho))) };
}

export type Tono = "ok" | "aviso" | "error" | "neutro" | "acento";

/** El tono de un anillo de cupo, con los cortes de las barras de cupo: neutro, ámbar desde 80 % y coral al 100 %. */
export function tonoAuto(fraccion: number | null): Tono {
  const nivel = nivelBarra(fraccion === null ? null : fraccion * 100);
  return nivel === "sin" ? "error" : nivel === "poco" ? "aviso" : "neutro";
}
