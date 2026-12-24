// El fondo del celular, la parte pura (sin DOM: la prueba `tests/fondo-celular.test.ts`): qué se puede elegir, cómo se guarda y la
// cuenta que deja una foto lista (chica, nítida y con la luz acotada). Lo que toca la página va en src/fondo.ts.

/** Los fondos incluidos (ilustraciones propias en public/fondos). Los mismos ids que el script de index.html. */
export const FONDOS = ["aurora", "horizonte", "marea", "crepusculo", "brasa", "bosque"] as const;
export const FONDO_FOTO = "foto";
export type FondoIncluido = (typeof FONDOS)[number];
export type FondoId = FondoIncluido | typeof FONDO_FOTO;
/** Los cuatro deslizadores, en porcentaje. Cada uno toca sólo lo suyo (src/fondo-celular.css; lo mide `scripts/prueba-fondo.mjs solidez`):
 *  `ver` el tinte del panel, `piezas` los globos, las tarjetas y las piezas de la lista, `barras` la cabecera y la caja de escribir,
 *  `borroso` la imagen. Con `ver` en 0 el fondo queda elegido y no se pinta. */
export type Ajustes = { ver: number; piezas: number; barras: number; borroso: number };
/** `id: null` es «Sin fondo»: la vista de fábrica. */
export type Eleccion = { id: FondoId | null } & Ajustes;

export const PASO_AJUSTE = 5;
/** Como en Telegram: el fondo entero, y lo que se lee, sólido. */
export const DE_FABRICA: Ajustes = { ver: 100, piezas: 100, barras: 100, borroso: 0 };
/** Lo menos sólido que puede ser cada cosa. El 30 sale de medir (2026-12-24, `prueba-fondo.mjs contraste` con CASOS): con todos los dibujos,
 *  una foto clara y una de máximo contraste, en claro y en oscuro, hasta ahí todo el texto de las piezas tiene 4,5:1; al 20 y al 15 ya bajan los números
 *  de los cambios de archivos y los renglones que pensó un worker (4,2 a 4,48). Las
 *  barras no tienen tope: aun en 0 su texto pasa, porque se acerca al tono que se lee sobre el dibujo mismo (`--f-l`). Los mismos números que el script de index.html. */
export const PISO: Ajustes = { ver: 0, piezas: 30, barras: 0, borroso: 0 };
export const SIN_FONDO: Eleccion = { id: null, ...DE_FABRICA };
export const esDeFabrica = (e: Ajustes) => (Object.keys(DE_FABRICA) as (keyof Ajustes)[]).every((k) => e[k] === DE_FABRICA[k]);

export const CLAVE_FONDO = "trama.fondo";
/** 3 (2026-12-24): los cuatro deslizadores. La 2 guardaba un paso de transparencia, y sin versión el fondo no se pintaba. */
const VERSION_FONDO = 3;
/** Lo que valía cada paso de la versión 2. */
export const PASOS_VIEJOS = { nada: 0, poca: 28, media: 60, mucha: 100 } as const;
export const escribirEleccion = (e: Eleccion): string => JSON.stringify({ ...e, v: VERSION_FONDO });
/** Elegir un fondo es querer verlo: si estaba en 0, se ve entero. */
export const conCambio = (antes: Eleccion, cambio: Partial<Eleccion>): Eleccion => {
  const e = { ...antes, ...cambio };
  return cambio.id && cambio.ver === undefined && e.ver === 0 ? { ...e, ver: DE_FABRICA.ver } : e;
};

/** Lo guardado en este dispositivo; lo que no se entiende es «Sin fondo», y un número roto, el de fábrica. */
export function leerEleccion(crudo: string | null | undefined): Eleccion {
  if (!crudo) return SIN_FONDO;
  try {
    const x = JSON.parse(crudo) as Record<string, unknown> | null;
    const id = ([...FONDOS, FONDO_FOTO] as FondoId[]).find((f) => f === x?.id);
    if (!x || !id) return SIN_FONDO;
    if (x.v !== VERSION_FONDO) {
      const paso = x.v === 2 && typeof x.paso === "string" && Object.hasOwn(PASOS_VIEJOS, x.paso) ? (x.paso as keyof typeof PASOS_VIEJOS) : "nada";
      return { id, ...DE_FABRICA, ver: PASOS_VIEJOS[paso] };
    }
    const n = (k: keyof Ajustes) => (typeof x[k] === "number" && Number.isFinite(x[k]) ? Math.min(100, Math.max(PISO[k], Math.round(x[k]))) : DE_FABRICA[k]);
    return { id, ver: n("ver"), piezas: n("piezas"), barras: n("barras"), borroso: n("borroso") };
  } catch {
    return SIN_FONDO;
  }
}

/** Con qué se guarda la imagen ya desenfocada: si cambia el fondo, la foto o el porcentaje, es otra. */
export const claveBorroso = (id: FondoId, borroso: number, sello = "") => `${id}:${borroso}:${sello}`;
/** La foto no tiene nombre: el peso de sus dos versiones alcanza para saber si es la misma. El mismo cálculo que index.html. */
export const selloFoto = (f: { oscuro: { size: number }; claro: { size: number } }) => `${f.oscuro.size}-${f.claro.size}`;

/** Cuánto se desenfoca al 100 %: el 4 % del lado mayor. */
const DESVIO_MAX = 0.04;
/** La imagen se achica antes de desenfocar: borrosa no pierde nada, y la cuenta tarda lo mismo con cualquier porcentaje. */
export function planBorroso(borroso: number): { lado: number; desvio: number } {
  const fraccion = (borroso / 100) * DESVIO_MAX;
  const lado = Math.round(Math.min(LADO_FOTO, Math.max(160, 6 / Math.max(fraccion, 1e-6))));
  return { lado, desvio: fraccion * lado };
}

/** Desenfoque parejo: tres pasadas de promedio por eje, que se parecen a una campana de Gauss. Los bordes se repiten hacia afuera. */
export function desenfocar(px: Uint8ClampedArray, ancho: number, alto: number, desvio: number) {
  const radio = Math.round((Math.sqrt(4 * desvio * desvio + 1) - 1) / 2);
  if (radio < 1) return;
  const linea = new Float32Array(Math.max(ancho, alto) * 3);
  const pasada = (inicio: number, salto: number, largo: number) => {
    for (let i = 0; i < largo; i++) for (let k = 0; k < 3; k++) linea[i * 3 + k] = px[inicio + i * salto + k];
    const [divisor, fin] = [2 * radio + 1, largo - 1];
    for (let k = 0; k < 3; k++) {
      let suma = 0;
      for (let i = -radio; i <= radio; i++) suma += linea[Math.min(fin, Math.max(0, i)) * 3 + k];
      for (let i = 0; i < largo; i++) {
        px[inicio + i * salto + k] = suma / divisor;
        suma += linea[Math.min(fin, i + radio + 1) * 3 + k] - linea[Math.max(0, i - radio) * 3 + k];
      }
    }
  };
  for (let n = 0; n < 3; n++) {
    for (let y = 0; y < alto; y++) pasada(y * ancho * 4, 4, ancho);
    for (let x = 0; x < ancho; x++) pasada(x * 4, ancho * 4, alto);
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
