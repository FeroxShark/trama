// El fondo del celular, la parte pura (sin DOM: la prueba `tests/fondo-celular.test.ts`): qué se puede elegir, cómo se guarda y la
// cuenta que deja una foto lista (chica, desenfocada y con la luz acotada). Lo que toca la página va en src/fondo.ts.

/** Los fondos incluidos (degradés de src/fondo-celular.css, con los colores del tema). Los mismos ids que el script de index.html. */
export const FONDOS = ["aurora", "horizonte", "marea", "crepusculo", "brasa", "bosque"] as const;
export const FONDO_FOTO = "foto";
/** Cuánto deja ver el panel: los tintes están en src/fondo-celular.css. */
export const PASOS = ["poca", "media", "mucha"] as const;

export type FondoIncluido = (typeof FONDOS)[number];
export type FondoId = FondoIncluido | typeof FONDO_FOTO;
export type Paso = (typeof PASOS)[number];
/** `id: null` es «Sin fondo»: la vista de fábrica. */
export type Eleccion = { id: FondoId | null; paso: Paso };

export const SIN_FONDO: Eleccion = { id: null, paso: "media" };
export const CLAVE_FONDO = "trama.fondo";

/** Lo guardado en este dispositivo; lo que no se entiende es «Sin fondo». */
export function leerEleccion(crudo: string | null | undefined): Eleccion {
  if (!crudo) return SIN_FONDO;
  try {
    const x = JSON.parse(crudo) as { id?: unknown; paso?: unknown } | null;
    const id = ([...FONDOS, FONDO_FOTO] as FondoId[]).find((f) => f === x?.id);
    if (!id) return SIN_FONDO;
    return { id, paso: PASOS.find((p) => p === x?.paso) ?? SIN_FONDO.paso };
  } catch {
    return SIN_FONDO;
  }
}

/** El lado mayor de la foto guardada: estirada a la pantalla ya se ve desenfocada. */
export const LADO_FOTO = 200;
/** Radio de cada pasada del desenfoque (px de la foto achicada). */
export const RADIO_FOTO = 4;

/** La medida achicada, con la proporción de la original; nunca agranda. */
export function medidaFoto(ancho: number, alto: number, lado = LADO_FOTO): { ancho: number; alto: number } {
  const k = Math.min(1, lado / Math.max(ancho, alto, 1));
  return { ancho: Math.max(1, Math.round(ancho * k)), alto: Math.max(1, Math.round(alto * k)) };
}

/** Desenfoque de caja en tres pasadas (casi gaussiano), sobre los píxeles RGBA: `ctx.filter` no existe en todos los navegadores. */
export function desenfocar(px: Uint8ClampedArray, ancho: number, alto: number, radio = RADIO_FOTO) {
  const tmp = new Uint8ClampedArray(px.length);
  const pasada = (de: Uint8ClampedArray, a: Uint8ClampedArray, largo: number, lineas: number, paso: number, salto: number) => {
    for (let l = 0; l < lineas; l++) {
      for (let c = 0; c < 4; c++) {
        const en = (i: number) => de[l * salto + Math.min(largo - 1, Math.max(0, i)) * paso + c];
        let suma = 0;
        for (let i = -radio; i <= radio; i++) suma += en(i);
        for (let i = 0; i < largo; i++) {
          a[l * salto + i * paso + c] = suma / (2 * radio + 1);
          suma += en(i + radio + 1) - en(i - radio);
        }
      }
    }
  };
  for (let n = 0; n < 3; n++) {
    pasada(px, tmp, ancho, alto, 4, ancho * 4);
    pasada(tmp, px, alto, ancho, ancho * 4, 4);
  }
}

const lineal = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
/** Luminancia relativa (WCAG). */
export const luminancia = (r: number, g: number, b: number) => 0.2126 * lineal(r) + 0.7152 * lineal(g) + 0.0722 * lineal(b);

/** Hasta dónde puede brillar la foto en un tema oscuro y hasta dónde oscurecerse en uno claro: con estos topes el texto pasa AA en los tres pasos. */
export const LUZ_MAX_OSCURO = 0.08;
export const LUZ_MIN_CLARO = 0.55;

/**
 * Lleva la foto a la luz del tema: oscura para los oscuros, clara para el claro. Primero reparte su propio rango (una foto muy
 * clara no queda como una placa gris) y después acota cada píxel, así ninguna foto puede tapar el texto.
 */
export function acotarLuz(px: Uint8ClampedArray, claro: boolean) {
  const luma = (i: number) => 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  const todas: number[] = [];
  for (let i = 0; i < px.length; i += 4) todas.push(luma(i));
  todas.sort((a, b) => a - b);
  const min = todas[Math.floor(todas.length * 0.02)] ?? 0;
  const max = todas[Math.floor(todas.length * 0.98)] ?? 255;
  const [desde, hasta] = claro ? [190, 250] : [12, 84];
  // Sin estirar de más una foto casi lisa (saldría el ruido), y la mitad de la cuenta es su luz de verdad: la nieve no queda negra.
  const rango = Math.max(max - min, 60);
  const piso = (min + max - rango) / 2;
  for (let i = 0; i < px.length; i += 4) {
    const y = luma(i);
    const meta = desde + ((Math.min(1, Math.max(0, (y - piso) / rango)) + y / 255) / 2) * (hasta - desde);
    let c = [px[i], px[i + 1], px[i + 2]];
    // El color se conserva: en oscuro se escala hacia el negro; en claro, hacia el blanco.
    c = claro ? c.map((v) => 255 - ((255 - v) * (255 - meta)) / Math.max(255 - y, 1)) : c.map((v) => (v * meta) / Math.max(y, 1));
    c = c.map((v) => Math.min(255, Math.max(0, v)));
    for (let n = 0; n < 40; n++) {
      const l = luminancia(c[0], c[1], c[2]);
      if (claro ? l >= LUZ_MIN_CLARO : l <= LUZ_MAX_OSCURO) break;
      c = claro ? c.map((v) => v + (255 - v) * 0.06) : c.map((v) => v * 0.95);
    }
    for (let k = 0; k < 3; k++) px[i + k] = claro ? Math.ceil(c[k]) : Math.floor(c[k]);
    px[i + 3] = 255;
  }
}
