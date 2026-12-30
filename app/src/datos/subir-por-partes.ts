// Un adjunto que viaja a otra máquina va en partes (electron/archivos.ts las junta): así la ficha muestra cuánto subió de verdad,
// contando lo que el otro lado ya recibió, y la cruz corta la subida en vez de dejarla seguir sola. Puro: lo prueba
// tests/adjuntar-subida.test.ts.

/** `avance`: bytes que ya llegaron. `cortado`: la persona lo sacó de la caja. */
export type Control = {
  avance?: (hecho: number, total: number) => void;
  cortado?: () => boolean;
  /** Se corta cuando lo que se prepara se saca o se pausa: un video que se achica suelta todo en el acto. */
  senal?: AbortSignal;
  /** Un video grande: `parte` achicada, de 0 a 1; `null`, esperando su turno. */
  achicando?: (parte: number | null) => void;
  /** Ya achicado: lo que se sube ahora es `chico`. */
  achicado?: (chico: File) => void;
};

export type PedidoArchivo = { nombre: string; datos: Uint8Array; maquina?: string; parte?: { id?: string; desde: number; total: number; cortar?: boolean } };

export const PARTE_MIN = 256 * 1024;
export const PARTE_MAX = 2 * 1024 * 1024;
/** Cuánto se busca que tarde cada parte: la barra se mueve seguido y el costo de cada pedido no pesa. */
const PARTE_MS = 1500;

export async function subirPorPartes(mandar: (x: PedidoArchivo) => Promise<string>, x: { nombre: string; datos: Uint8Array; maquina?: string }, control: Control = {}, reloj: () => number = () => performance.now()): Promise<string> {
  const { datos } = x;
  const total = datos.byteLength;
  let desde = 0;
  let largo = PARTE_MIN;
  let id: string | undefined;
  control.avance?.(0, total);
  if (total <= PARTE_MIN) return mandar(x);
  for (;;) {
    if (control.cortado?.()) {
      if (id) await mandar({ ...x, datos: new Uint8Array(0), parte: { id, desde, total, cortar: true } }).catch(() => {});
      throw new Error("cortada");
    }
    // `slice` copia: una vista (`subarray`) podría llevarse el archivo entero en cada pedido.
    const trozo = datos.slice(desde, desde + largo);
    const antes = reloj();
    const r = await mandar({ ...x, datos: trozo, parte: { ...(id ? { id } : {}), desde, total } });
    desde += trozo.byteLength;
    if (desde >= total) {
      control.avance?.(total, total);
      return r;
    }
    // Un motor de antes no conoce las partes: guardó el pedazo como si fuera todo. Se manda entero, como siempre.
    if (!r.startsWith("parte:")) return mandar(x);
    id = r.slice("parte:".length);
    control.avance?.(desde, total);
    largo = Math.round(Math.min(PARTE_MAX, Math.max(PARTE_MIN, (trozo.byteLength * PARTE_MS) / Math.max(1, reloj() - antes))));
  }
}
