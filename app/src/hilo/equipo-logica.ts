// El equipo que sale del logo (LogoTrabaja.tsx, `Equipo`), sin React ni DOM: cuántos ayudantes entran, a quién se le pide lo que
// hace, quién vuela al aparecer y la frase de lo que trajo. La prueba `tests/equipo.test.ts`.
import { ocultarSecretos } from "./actividad-logica.ts";
import { piezas } from "./logo-trabaja-logica.ts";
import type { WorkerTrabajo } from "./trabajando-tipos.ts";

/** Lo que tarda el que terminó en volver al logo y dejar su frase antes de que la escena cambie (ms). */
export const VUELTA_MS = 900;
/** Cuánto después de abrir el chat puede haber arrancado un ayudante y todavía «salir»: antes de eso, ya estaba. */
export const MARGEN_VUELO_MS = 10_000;

export const vivoAun = (w: WorkerTrabajo) => !w.volvio && !w.fallo;

/** El mismo ayudante antes y después de que `pa` lo liste (`espera:<n>`) y en otra máquina (`maquina:<n>`). */
export const claveAyudante = (id: string) => id.slice(id.lastIndexOf(":") + 1);

/** Cada uno se queda en su lugar: el orden es el de arranque (el id empieza con la fecha), no el de su estado. */
export const enOrden = (ws: readonly WorkerTrabajo[]) => [...ws].sort((a, b) => (claveAyudante(a.id) < claveAyudante(b.id) ? -1 : claveAyudante(a.id) > claveAyudante(b.id) ? 1 : 0));

/** Con el líder sin turno, el equipo se ve desde dos ayudantes trabajando; con uno solo va su código en vivo. */
export const hayEquipo = (ws: readonly WorkerTrabajo[]) => ws.filter(vivoAun).length >= 2;

/** Como `piezas`, pero el equipo siempre dice cuántos quedaron afuera, también sin «Ver más». */
export function piezasEquipo(n: number, filas: number, angosto: boolean): { ver: number; otros: number; paso: number } {
  const { paso } = piezas(n, filas, angosto);
  // `piezas` sin tope dice cuántos entran: los que muestra de un número enorme, abierta o cerrada.
  const x = piezas(1000, filas, angosto);
  const entran = x.otros ? x.ver + 1 : x.ver;
  if (n <= entran) return { ver: n, otros: 0, paso };
  const ver = Math.max(1, entran - 1);
  return { ver, otros: n - ver, paso };
}

/** A quién se le pide lo que hace (`worker:vivo`): los que están a la vista, siguen vivos y `pa` ya listó. */
export const aPedir = (aLaVista: readonly WorkerTrabajo[]) => aLaVista.filter((w) => vivoAun(w) && !w.id.startsWith("espera:")).map((w) => w.id);

/** Si sale volando del logo al aparecer: no salió antes, sigue vivo y arrancó con el chat ya abierto. */
export function puedeVolar(w: WorkerTrabajo, abiertoMs: number, salieron: ReadonlySet<string>): boolean {
  if (!vivoAun(w) || w.id.startsWith("espera:") || salieron.has(claveAyudante(w.id))) return false;
  return w.desde == null || w.desde * 1000 >= abiertoMs - MARGEN_VUELO_MS;
}

const TOPE_TRAJO = 140;

/** La frase de lo que trajo, del `resultado` de la corrida: la primera oración, sin marcas de markdown ni secretos. `null` sin nada. */
export function loQueTrajo(resultado: string | null | undefined): string | null {
  const s = (resultado ?? "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s#>*:-]+/, "")
    .trim();
  if (!s) return null;
  // El corte va después de tapar: cortada antes, el principio de una clave quedaba a la vista.
  const tapada = ocultarSecretos(s);
  const una = (/^.*?[.!?](?=\s|$)/.exec(tapada)?.[0] ?? tapada).replace(/\.$/, "");
  return una.length > TOPE_TRAJO ? `${una.slice(0, TOPE_TRAJO - 1).trimEnd()}…` : una || null;
}
