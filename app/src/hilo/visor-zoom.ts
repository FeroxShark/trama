// Lógica pura del visor de imágenes (src/hilo/VisorImagen.tsx y visor-gestos.ts): ajuste al área disponible,
// zoom hacia un punto, límites de arrastre y cursor. Sin DOM ni React: la prueba tests/visor-zoom.test.ts.

export type Tamano = { ancho: number; alto: number };
export type Punto = { x: number; y: number };

export const ZOOM_MAX = 8;
export const ZOOM_MIN_PISO = 0.1;
export const PASO_RUEDA = 1.18;
export const PASO_BOTON = 1.25;
export const PASO_TECLA_PAN = 48;

const EPSILON_ESCALA = 0.005;

/** Escala inicial ("Ajustar"): entra entera en el área sin agrandar imágenes más chicas. */
export function escalaAjuste(imgAncho: number, imgAlto: number, areaAncho: number, areaAlto: number): number {
  if (imgAncho <= 0 || imgAlto <= 0 || areaAncho <= 0 || areaAlto <= 0) return 1;
  return Math.min(1, areaAncho / imgAncho, areaAlto / imgAlto);
}

/** Zoom mínimo permitido: como mucho 10 %, o la escala de ajuste si la imagen es enorme. */
export function escalaMinima(ajuste: number): number {
  return Math.min(ZOOM_MIN_PISO, ajuste);
}

/** Limita el desplazamiento (`pan`) para no mostrar huecos vacíos ni perder la imagen. */
export function limitarPan(pan: Punto, imgAncho: number, imgAlto: number, escala: number, areaAncho: number, areaAlto: number): Punto {
  const maxX = Math.max(0, (imgAncho * escala - areaAncho) / 2);
  const maxY = Math.max(0, (imgAlto * escala - areaAlto) / 2);
  return {
    x: maxX === 0 ? 0 : Math.max(-maxX, Math.min(maxX, pan.x)),
    y: maxY === 0 ? 0 : Math.max(-maxY, Math.min(maxY, pan.y)),
  };
}

/** Acota una escala al rango válido [escalaMinima, ZOOM_MAX] y encastra cerca de 1 o del ajuste. */
export function acotarEscala(objetivo: number, ajuste: number, actual?: number): number {
  const min = escalaMinima(ajuste);
  const acotada = Math.max(min, Math.min(ZOOM_MAX, objetivo));
  if (actual !== undefined) {
    if (Math.abs(actual - 1) > 0.02 && Math.abs(acotada - 1) <= 0.03) return 1;
    if (Math.abs(actual - ajuste) > 0.02 * ajuste && Math.abs(acotada - ajuste) <= 0.02 * ajuste) return ajuste;
  }
  return acotada;
}

/**
 * Calcula la nueva escala y el desplazamiento manteniendo fijo el punto `foco`
 * (coordenadas relativas al centro de la escena); sin `foco`, escala desde el centro actual.
 */
export function zoomHaciaPunto(
  actual: { escala: number; pan: Punto },
  objetivo: number,
  img: Tamano,
  area: Tamano,
  ajuste: number,
  foco?: Punto | null,
): { escala: number; pan: Punto } {
  const nueva = acotarEscala(objetivo, ajuste, actual.escala);
  const factor = actual.escala > 0 ? nueva / actual.escala : 1;
  const dx = foco?.x ?? 0;
  const dy = foco?.y ?? 0;
  const bruto = foco
    ? { x: dx - (dx - actual.pan.x) * factor, y: dy - (dy - actual.pan.y) * factor }
    : { x: actual.pan.x * factor, y: actual.pan.y * factor };
  return {
    escala: nueva,
    pan: limitarPan(bruto, img.ancho, img.alto, nueva, area.ancho, area.alto),
  };
}

/** ¿Está prácticamente en la escala objetivo (Ajustar o 100 %)? */
export function esMismaEscala(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPSILON_ESCALA;
}

/** Porcentaje entero para mostrar en la barra. */
export function porcentajeZoom(escala: number): number {
  return Math.round(escala * 100);
}

/** Giro de la imagen en grados horarios; sólo múltiplos de 90. */
export type Giro = 0 | 90 | 180 | 270;

/** El giro después de un cuarto de vuelta: `1` a la derecha (horario), `-1` a la izquierda. */
export function girar(giro: Giro, sentido: 1 | -1): Giro {
  return ((((giro + 90 * sentido) % 360) + 360) % 360) as Giro;
}

/** La medida que ocupa la imagen en pantalla: con un cuarto de vuelta se intercambian ancho y alto. */
export function medidaGirada(img: Tamano, giro: Giro): Tamano {
  return giro === 90 || giro === 270 ? { ancho: img.alto, alto: img.ancho } : img;
}

/** El lugar de la imagen vecina (`-1` anterior, `1` siguiente), o `null` en el extremo (no da la vuelta). */
export function vecino(indice: number, total: number, sentido: 1 | -1): number | null {
  const j = indice + sentido;
  return j >= 0 && j < total ? j : null;
}

// --- Pasar de una foto a otra, y los gestos ------------------------------------------------------------------------------

/** Con esta velocidad (px/ms) un tirón corto alcanza. */
const TIRON = 0.35;

/**
 * Al soltar la tira corrida `tx` px con el dedo yendo a `vx` px/ms: `1` pasa a la siguiente (hacia la izquierda), `-1` a la anterior,
 * `null` vuelve. Un tirón en sentido contrario al corrido la devuelve aunque haya pasado la mitad.
 */
export function pasoDeDedo(tx: number, vx: number, ancho: number): 1 | -1 | null {
  if (Math.abs(tx) < 12) return null;
  const sentido = tx < 0 ? 1 : -1;
  if (Math.abs(vx) >= TIRON) return Math.sign(vx) === Math.sign(tx) ? sentido : null;
  return Math.abs(tx) >= Math.min(160, ancho * 0.3) ? sentido : null;
}

/** Resistencia de goma: lo que se ve de un corrimiento `d` más allá de un tope, con `dim` como lo máximo que puede llegar a ceder. */
export function banda(d: number, dim: number): number {
  if (dim <= 0) return 0;
  return Math.sign(d) * dim * (1 - 1 / ((Math.abs(d) * 0.55) / dim + 1));
}

/** La escala de un pellizco, con rebote blando pasados los topes (al soltar vuelve a `acotar`). */
export function escalaConGoma(s: number, min: number, max: number): number {
  if (s < min) return min * (s / min) ** 0.4;
  if (s > max) return max * (s / max) ** 0.3;
  return s;
}

/** Lo más que puede correrse el centro de la imagen en cada eje, a esa escala. */
export function limites(img: Tamano, escala: number, area: Tamano): Punto {
  return { x: Math.max(0, (img.ancho * escala - area.ancho) / 2), y: Math.max(0, (img.alto * escala - area.alto) / 2) };
}

// --- Cómo abre una imagen ----------------------------------------------------------------------------------------------------

/** Más alta que esto (alto / ancho) es una tira: una captura de página. Una captura de celular entera (hasta 20:9) queda por debajo. */
export const LARGA_ALTA = 2.5;
/** Más ancha que esto (ancho / alto) es una panorámica. */
export const LARGA_ANCHA = 3;
/** Sólo se abre llenando un eje si entera quedaría bastante más chica que así. */
const PERDIDA = 0.8;

export type Encuadre = { modo: "entera" | "alta" | "ancha"; escala: number; pan: Punto };

/**
 * Cómo abre una imagen: entera (ajustada, sin agrandar las chicas) salvo las muy largas, que abren llenando el ancho (las altas, desde
 * arriba) o el alto (las panorámicas, desde la izquierda) y se recorren como una página.
 */
export function encuadre(img: Tamano, area: Tamano): Encuadre {
  const ajuste = escalaAjuste(img.ancho, img.alto, area.ancho, area.alto);
  const entera: Encuadre = { modo: "entera", escala: ajuste, pan: { x: 0, y: 0 } };
  if (img.ancho <= 0 || img.alto <= 0 || area.ancho <= 0 || area.alto <= 0) return entera;
  const alta = img.alto / img.ancho > LARGA_ALTA;
  if (!alta && img.ancho / img.alto <= LARGA_ANCHA) return entera;
  const escala = Math.min(1, alta ? area.ancho / img.ancho : area.alto / img.alto);
  if (ajuste >= escala * PERDIDA) return entera;
  const m = limites(img, escala, area);
  return { modo: alta ? "alta" : "ancha", escala, pan: alta ? { x: 0, y: m.y } : { x: m.x, y: 0 } };
}

/** A dónde agranda el doble toque (o doble clic): lo que llene la pantalla y bastante más que entera; con mouse, el tamaño real. */
export function escalaGrande(img: Tamano, area: Tamano, casa: number, dedo: boolean): number {
  const llena = Math.max(area.ancho / img.ancho, area.alto / img.alto);
  const real = !dedo && casa < 0.95 ? 1 : 0;
  return Math.min(ZOOM_MAX, real || Math.max(casa * 2.5, llena));
}

/** Una foto de la galería: un archivo por su ruta, o los bytes que ya se tienen (`src`: data: o blob:). */
export type FotoGaleria = { clave: string; ruta: string; src?: undefined } | { clave: string; ruta?: undefined; src: string };

/** Llegaron mensajes de más arriba: suma adelante las fotos que quedaron antes de la primera que ya se tenía. */
export function sumarAnteriores(viejas: readonly FotoGaleria[], nuevas: readonly FotoGaleria[]): FotoGaleria[] {
  const primera = viejas[0];
  const i = primera ? nuevas.findIndex((x) => (primera.ruta ? x.ruta === primera.ruta : x.src === primera.src)) : -1;
  const antes = i > 0 ? nuevas.slice(0, i).filter((x) => !x.ruta || !viejas.some((y) => y.ruta === x.ruta)) : [];
  return [...antes, ...viejas];
}
