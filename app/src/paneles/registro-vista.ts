// Las cuentas de la pantalla «Registro» (src/paneles/Registro.tsx): puro, sin React ni textos. Los datos son los de
// electron/registro-contrato.ts. Las cifras grandes son SIEMPRE las de 7 días («esta semana»); el 7 / 30 cambia cuántos días se dibujan.
import type { CambioProyecto, ChatCambio, ConteoTipos, ProyectoRegistro, TipoCambio } from "../../electron/registro-contrato";

export const RANGOS = [7, 30] as const;
export type Rango = (typeof RANGOS)[number];
/** Cuántas filas enteras se ven antes de plegar el resto en un renglón. */
export const FILAS_A_LA_VISTA = 8;
/** Cuántos quietos se ven antes de «Ver más». */
export const QUIETOS_A_LA_VISTA = 5;

export type Comparacion = { como: "mas" | "menos" | "igual"; pct: number } | { como: "sinAntes" };

export function comparacion(ahora: number, antes: number): Comparacion {
  if (antes <= 0) return { como: "sinAntes" };
  const pct = Math.round((Math.abs(ahora - antes) / antes) * 100);
  return { como: pct === 0 ? "igual" : ahora > antes ? "mas" : "menos", pct };
}

/** La parte del uso en puntos; `"<1"` cuando hubo algo y redondea a cero. */
export function parteUso(parte: number): number | "<1" {
  const p = Math.round(parte * 100);
  return p === 0 && parte > 0 ? "<1" : p;
}

export const diasDe = (dias: readonly number[], rango: Rango) => dias.slice(-rango);

/** La columna más alta entre TODOS los proyectos en el rango: la escala única de las filas (también las plegadas: abrirlas no reescala). */
export const tope = (proyectos: readonly ProyectoRegistro[], rango: Rango) => proyectos.reduce((m, p) => Math.max(m, ...diasDe(p.dias, rango)), 0);

/** El alto de una columna, en % de la más alta. */
export const alto = (n: number, max: number) => (n <= 0 || max <= 0 ? 0 : Math.min(100, (n / max) * 100));

/** El día de la columna `i` de `rango` columnas cuando la última es `hoy` (AAAA-MM-DD). */
export function diaDeColumna(hoy: string, i: number, rango: Rango): Date {
  const [a = 1970, m = 1, d = 1] = hoy.split("-").map(Number);
  return new Date(a, m - 1, d - (rango - 1 - i));
}

/**
 * Los que tuvieron algo esta semana (filas) y los que no (quietos, el más viejo primero). Los retirados quietos no se listan.
 * La `abierta` es fila aunque no tenga nada esta semana: se puede llegar a ella desde el chat.
 */
export function repartir(proyectos: readonly ProyectoRegistro[], abierta: string | null = null) {
  const filas = proyectos.filter((p) => p.total7 > 0 || p.slug === abierta);
  const quietos = proyectos
    .filter((p) => p.total7 === 0 && p.slug !== abierta && p.diasSinTocar !== null && p.estadoRegistry !== "retirado")
    .sort((a, b) => (b.diasSinTocar ?? 0) - (a.diasSinTocar ?? 0));
  return { filas, quietos };
}

/**
 * Con una fila abierta, un refresco no reordena: la lista queda como estaba (lo que se está leyendo no se mueve) y lo nuevo va al final.
 * Sin ninguna abierta manda el orden de los datos.
 */
export function ordenEstable<T extends { slug: string }>(filas: readonly T[], previo: readonly string[], abierta: string | null): T[] {
  if (!abierta || !previo.includes(abierta)) return [...filas];
  const lugar = new Map(previo.map((s, i) => [s, i]));
  return [...filas].sort((a, b) => (lugar.get(a.slug) ?? previo.length) - (lugar.get(b.slug) ?? previo.length));
}

/** Las filas enteras y las plegadas. La abierta siempre está entre las enteras. */
export function aLaVista<T extends { slug: string }>(filas: readonly T[], todas: boolean, abierta: string | null) {
  if (todas || filas.length <= FILAS_A_LA_VISTA + 1) return { vistas: [...filas], resto: [] as T[] };
  const vistas = filas.filter((p, i) => i < FILAS_A_LA_VISTA || p.slug === abierta);
  return { vistas, resto: filas.filter((p) => !vistas.includes(p)) };
}

export type Parte = { tipo: TipoCambio | "sinTipo"; n: number };
const ORDEN = ["nuevo", "arreglo", "aspecto", "seguridad", "sistema", "textos", "sinTipo"] as const;
export const reparto = (c: ConteoTipos): Parte[] => ORDEN.map((tipo) => ({ tipo, n: c[tipo] })).filter((x) => x.n > 0);

export type Renglon = { clave: string; ts: number; tipo: TipoCambio | null; texto: string; chat: ChatCambio | null; mas: number };

/**
 * Los renglones de una fila abierta. La frase del worker es de toda la corrida: sus commits van en UN renglón (`mas`: cuántos otros hay
 * detrás). Sin frase, un renglón por commit con su asunto.
 */
export function renglones(cambios: readonly CambioProyecto[]): Renglon[] {
  const r: Renglon[] = [];
  const porCorrida = new Map<string, Renglon>();
  for (const c of cambios) {
    const k = c.frase && c.corrida ? `${c.corrida}\n${c.frase}` : null;
    const ya = k ? porCorrida.get(k) : undefined;
    if (ya) {
      ya.mas++;
      ya.tipo ??= c.tipo;
      ya.chat ??= c.chat;
      continue;
    }
    const nuevo = { clave: c.hash, ts: c.ts, tipo: c.tipo, texto: c.frase || c.asunto, chat: c.chat, mas: 0 };
    if (k) porCorrida.set(k, nuevo);
    r.push(nuevo);
  }
  return r;
}
