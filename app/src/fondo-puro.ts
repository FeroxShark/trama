// El fondo del celular, la parte pura (sin DOM: la prueba `tests/fondo-celular.test.ts`): qué se puede elegir, cómo se guarda y la
// cuenta que deja una foto lista (chica, nítida y con la luz acotada). Lo que toca la página va en src/fondo.ts.

/** Los fondos incluidos (ilustraciones propias en public/fondos). Los mismos ids que el script de index.html. */
export const FONDOS = ["aurora", "horizonte", "marea", "crepusculo", "brasa", "bosque"] as const;
export const FONDO_FOTO = "foto";
/** Cuánto deja ver el panel: los tintes están en src/fondo-celular.css. `nada` es sólido, la vista de fábrica: el fondo queda elegido y no se pinta. */
export const PASOS = ["nada", "poca", "media", "mucha"] as const;

export type FondoIncluido = (typeof FONDOS)[number];
export type FondoId = FondoIncluido | typeof FONDO_FOTO;
export type Paso = (typeof PASOS)[number];
/** `id: null` es «Sin fondo»: la vista de fábrica. */
export type Eleccion = { id: FondoId | null; paso: Paso };

export const SIN_FONDO: Eleccion = { id: null, paso: "nada" };
export const CLAVE_FONDO = "trama.fondo";
/** Desde el 2026-12-22 el celular es sólido de fábrica: lo guardado antes (sin versión) conserva su fondo, sin transparencia hasta que se la elija. */
const VERSION_FONDO = 2;
export const escribirEleccion = (e: Eleccion): string => JSON.stringify({ ...e, v: VERSION_FONDO });
/** Elegir un fondo es querer verlo: si estaba sólido, pasa al paso más suave. */
export const conCambio = (antes: Eleccion, cambio: Partial<Eleccion>): Eleccion => {
  const e = { ...antes, ...cambio };
  return cambio.id && !cambio.paso && e.paso === "nada" ? { ...e, paso: "poca" } : e;
};

/** Lo guardado en este dispositivo; lo que no se entiende es «Sin fondo». */
export function leerEleccion(crudo: string | null | undefined): Eleccion {
  if (!crudo) return SIN_FONDO;
  try {
    const x = JSON.parse(crudo) as { id?: unknown; paso?: unknown; v?: unknown } | null;
    const id = ([...FONDOS, FONDO_FOTO] as FondoId[]).find((f) => f === x?.id);
    if (!id) return SIN_FONDO;
    return { id, paso: (x?.v === VERSION_FONDO && PASOS.find((p) => p === x.paso)) || SIN_FONDO.paso };
  } catch {
    return SIN_FONDO;
  }
}

/** Tamaño suficiente para reconocer la foto en una pantalla de celular de doble densidad. */
export const LADO_FOTO = 1000;
/** Las dos versiones juntas ocupan, como máximo, 120 KB. */
export const PESO_FOTO = 120_000;

/** La medida achicada, con la proporción de la original; nunca agranda. */
export function medidaFoto(ancho: number, alto: number, lado = LADO_FOTO): { ancho: number; alto: number } {
  const k = Math.min(1, lado / Math.max(ancho, alto, 1));
  return { ancho: Math.max(1, Math.round(ancho * k)), alto: Math.max(1, Math.round(alto * k)) };
}

const lineal = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
/** Luminancia relativa (WCAG). */
export const luminancia = (r: number, g: number, b: number) => 0.2126 * lineal(r) + 0.7152 * lineal(g) + 0.0722 * lineal(b);

/** Margen para los pequeños cambios de luminancia que introduce la compresión de la foto. */
export const LUZ_MAX_OSCURO = 0.075;
export const LUZ_MIN_CLARO = 0.66;

/** Conserva los bordes y el color local, llevando la luminosidad a un rango seguro para el texto.
 * El histograma evita ordenar un millón de píxeles al elegir una imagen de la galería.
 */
export function acotarLuz(px: Uint8ClampedArray, claro: boolean) {
  const luma = (i: number) => Math.round(0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) hist[luma(i)]++;
  const percentil = (p: number) => {
    let resto = px.length / 4 * p;
    for (let i = 0; i < hist.length; i++) {
      resto -= hist[i];
      if (resto <= 0) return i;
    }
    return 255;
  };
  const min = percentil(0.02);
  const max = percentil(0.98);
  const rango = Math.max(max - min, 60);
  const piso = (min + max - rango) / 2;
  // Acota también los canales individuales, para que la saturación no suba la luminancia.
  const [desde, hasta] = claro ? [213, 252] : [9, 72];
  for (let i = 0; i < px.length; i += 4) {
    const y = luma(i);
    const nivel = Math.min(1, Math.max(0, (y - piso) / rango));
    const meta = desde + (nivel * 0.8 + y / 255 * 0.2) * (hasta - desde);
    for (let k = 0; k < 3; k++) {
      px[i + k] = Math.min(hasta, Math.max(desde, meta + (px[i + k] - y) * 0.16));
    }
    px[i + 3] = 255;
  }
}
