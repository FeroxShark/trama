// Lógica pura de la animación de dictado adentro de la caja (src/hilo/DictadoEnCaja.tsx): volumen real de la voz,
// trazos suaves del largo hablado, ubicación en el renglón sin tapar el modelo ni cambiar el alto, y separación de
// las palabras recién llegadas. Sin React ni DOM: lo prueba tests/dictado-caja.test.ts.

/** Cada cuántos ms se lee `nivelVoz` mientras graba (~8,3 Hz, debajo del techo de 20 recalcs/s). */
export const MUESTRA_VOZ_MS = 120;
/** Pasados estos segundos transcribiendo aparece cuánto lleva («Transcribiendo · 5 s»). */
export const UMBRAL_RELOJ_S = 4;
/** Máxima pausa entre palabras al pasar de trazos a letras (ms) y tope total para que nunca demore. */
export const PASO_PALABRA_MAX_MS = 48;
export const TOTAL_PALABRAS_MS = 520;
/** Tope de escala del logo al hablar fuerte (1 a 1,34). */
const ESCALA_VOZ_MAX = 0.34;
/** Nivel RMS de habla normal a plena escala (igual que `escalaVoz` en reacciones-logica.ts). */
const RMS_PLENO = 0.12;

/** Normaliza el RMS del micrófono a 0..1; `null` si el navegador no da volumen. */
export function nivelNormalizado(rms: number | null): number | null {
  if (rms === null || !Number.isFinite(rms)) return null;
  return Math.min(1, Math.max(0, rms) / RMS_PLENO);
}

/** Cuántos escalones de volumen se distinguen: el logo sólo se redibuja cuando la voz cambia de escalón (techo de recálculos). */
const ESCALONES_VOZ = 2;
/** El RMS llevado a su escalón (silencio, normal, fuerte); `null` si el navegador no da volumen. */
export function escalonVoz(rms: number | null): number | null {
  const n = nivelNormalizado(rms);
  return n === null ? null : (Math.round(n * ESCALONES_VOZ) / ESCALONES_VOZ) * RMS_PLENO;
}

/** Escala del logo entero según el volumen real de la voz (1 en silencio). */
export function escalaLogoVoz(rms: number): number {
  const n = nivelNormalizado(rms) ?? 0;
  return Math.round((1 + n * ESCALA_VOZ_MAX) * 1000) / 1000;
}

/** Escala y opacidad de cada rayo del logo de Claude al escuchar la voz; en silencio vuelve quieto a 1. */
export function estadoRayoVoz(rms: number, indice: number, paso: number): { escala: number; opacidad: number } {
  const n = nivelNormalizado(rms) ?? 0;
  if (n <= 0.02) return { escala: 1, opacidad: 1 };
  const mod = 0.5 + 0.5 * Math.abs(Math.sin(indice * 1.4 + paso * 0.9));
  const escala = 1 + n * (0.62 * mod - 0.24);
  const opacidad = 1 - n * 0.42 * (1 - mod);
  return {
    escala: Math.round(escala * 1000) / 1000,
    opacidad: Math.round(opacidad * 1000) / 1000,
  };
}

/** Largos naturales de palabra (en px a letra base) para los trazos suaves mientras transcribe. */
const ANCHOS_BASE = [26, 40, 18, 34, 24, 38];

/**
 * Anchos en px de los trazos suaves según los segundos hablados y el lugar libre en el renglón.
 * Si no se sabe cuánto duró (`segundos <= 0`) no inventa trazos; si entra menos de uno, devuelve vacío.
 */
export function planearTrazos(segundos: number, presupuestoPx: number, escalaRem = 1): number[] {
  if (!Number.isFinite(segundos) || segundos <= 0) return [];
  const gap = Math.max(3, Math.round(5 * escalaRem));
  const minUno = Math.round(18 * escalaRem);
  if (presupuestoPx < minUno) return [];
  const cuantos = Math.max(2, Math.min(ANCHOS_BASE.length, Math.round(segundos * 1.2 + 1)));
  const anchos: number[] = [];
  let suma = 0;
  for (let i = 0; i < cuantos; i++) {
    const w = Math.round(ANCHOS_BASE[i]! * escalaRem);
    const extra = anchos.length ? gap : 0;
    if (suma + extra + w <= presupuestoPx) {
      anchos.push(w);
      suma += extra + w;
    }
  }
  if (anchos.length === 0) {
    const unico = Math.min(Math.round(30 * escalaRem), Math.floor(presupuestoPx));
    if (unico >= minUno) anchos.push(unico);
  }
  return anchos;
}

/**
 * Cuatro fases estáticas (`--p0..--p3` y `--x0..--x3`) para cada trazo: todos arrancan juntos con la misma
 * animación de escalones y sin `animation-delay` distinto por elemento.
 */
export function fasesTrazo(i: number, n: number): Record<string, string> {
  const total = Math.max(1, n);
  const out: Record<string, string> = {};
  for (let k = 0; k < 4; k++) {
    const f = (1 - Math.cos(2 * Math.PI * (i / total - k / 4))) / 2;
    out[`--p${k}`] = (0.38 + 0.54 * f).toFixed(3);
    out[`--x${k}`] = (0.95 + 0.05 * f).toFixed(3);
  }
  return out;
}

export type EntradaUbicacion = {
  /** Posición del final del borrador adentro del `<textarea>` (ya con el scroll descontado). */
  x: number;
  y: number;
  lh: number;
  taAncho: number;
  taAlto: number;
  padIzq: number;
  padDer: number;
  padAbajo: number;
  logoPx: number;
  /** Ancho de «Transcribiendo» (o «Transcribiendo · 5 s»); 0 si no hay nada que decir. */
  anchoEtiqueta: number;
  /** Ancho de la forma corta («5 s»); 0 antes de los 4 s. */
  anchoCorta: number;
  segundos: number;
  escalaRem: number;
  /** El hueco libre de la fila de botones (con la caja de dos pisos), en las mismas coordenadas que `x`/`y`. */
  fila: { x: number; y: number; ancho: number } | null;
};

export type UbicacionCaja = {
  /** `linea`: sigue en el mismo renglón · `siguiente`: baja al renglón de abajo sin crecer la caja · `fila`: al hueco de los botones. */
  modo: "linea" | "siguiente" | "fila";
  x: number;
  y: number;
  trazos: number[];
  /** Qué forma de la etiqueta entra sin cortarse; `null`: ninguna (queda el `role="status"`). */
  etiqueta: "entera" | "corta" | null;
};

/**
 * Dónde van el logo, los trazos y la etiqueta: nunca encima de lo escrito ni de un botón, y sin cambiar el alto de la caja.
 * Primero se busca dónde entre la etiqueta entera, después la corta y después sólo el logo.
 */
export function ubicacionEnCaja(e: EntradaUbicacion): UbicacionCaja {
  const gap = Math.max(4, Math.round(6 * e.escalaRem));
  // Un renglón que quedó fuera de la vista (borrador largo corrido) se trae al borde de la caja.
  const y = Math.min(Math.max(0, e.y), Math.max(0, e.taAlto - e.lh));

  const lugares: { modo: UbicacionCaja["modo"]; x: number; y: number; libre: number }[] = [
    { modo: "linea", x: e.x, y, libre: e.taAncho - e.padDer - e.x },
  ];
  if (y + e.lh * 2 <= e.taAlto - e.padAbajo + 2) {
    lugares.push({ modo: "siguiente", x: e.padIzq, y: y + e.lh, libre: e.taAncho - e.padIzq - e.padDer });
  }
  if (e.fila) lugares.push({ modo: "fila", x: e.fila.x, y: e.fila.y, libre: e.fila.ancho });

  const formas = [
    { etiqueta: "entera" as const, ancho: e.anchoEtiqueta },
    { etiqueta: "corta" as const, ancho: e.anchoCorta },
    { etiqueta: null, ancho: 0 },
  ];
  for (const forma of formas) {
    if (forma.etiqueta && forma.ancho <= 0) continue;
    const reserva = forma.etiqueta ? gap + forma.ancho : 0;
    const l = lugares.find((c) => c.libre >= e.logoPx + reserva);
    if (l) return { modo: l.modo, x: l.x, y: l.y, etiqueta: forma.etiqueta, trazos: planearTrazos(e.segundos, l.libre - e.logoPx - gap - reserva, e.escalaRem) };
  }
  // Sin lugar ni para el logo (no pasa con los anchos reales): adentro de la caja, al borde del renglón.
  return { modo: "linea", x: Math.max(e.padIzq, e.taAncho - e.padDer - e.logoPx), y, etiqueta: null, trazos: [] };
}

/** Qué texto va en la etiqueta según cuántos segundos lleva transcribiendo. */
export function etiquetaEspera(segundos: number): { tipo: "simple" } | { tipo: "conSegundos"; s: number } {
  const s = Math.floor(segundos);
  return s >= UMBRAL_RELOJ_S ? { tipo: "conSegundos", s } : { tipo: "simple" };
}

/** Separa el texto nuevo en lo que ya estaba (`prefijo`, con su espacio) y cada palabra recién llegada. */
export function separarLlegada(antes: string, nuevo: string, agregado: string): { prefijo: string; piezas: { texto: string; esPalabra: boolean }[] } {
  const limpio = agregado.trim();
  if (!limpio || !nuevo.endsWith(limpio)) return { prefijo: nuevo, piezas: [] };
  const corte = nuevo.length - limpio.length;
  const prefijo = nuevo.slice(0, corte);
  // Si `antes` no coincide con el comienzo (el borrador cambió a mano), no animamos sobre texto ajeno.
  if (antes && !prefijo.startsWith(antes)) return { prefijo: nuevo, piezas: [] };
  const tokens = limpio.match(/\S+|\s+/g) ?? [];
  return {
    prefijo,
    piezas: tokens.map((texto) => ({ texto, esPalabra: /\S/.test(texto) })),
  };
}

/** Pausa entre palabras al revelar lo dictado (ms): rápida, y el total nunca supera `TOTAL_PALABRAS_MS`. */
export const pasoPalabraDictado = (palabras: number): number => Math.min(PASO_PALABRA_MAX_MS, Math.floor(TOTAL_PALABRAS_MS / Math.max(1, palabras)));

/** Volver a un chat no repite una llegada ya vista, y con movimiento reducido o sin foco no se anima. */
export const puedeMostrarLlegada = (vistas: ReadonlySet<number>, id: number, reducido: boolean, enfocado: boolean): boolean => !reducido && enfocado && !vistas.has(id);
