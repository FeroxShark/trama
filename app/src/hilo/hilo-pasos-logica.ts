// El hilo de pasos de un turno (./HiloPasos.tsx), sin DOM: qué pasos ya terminaron, cuáles quedan a la vista, cuáles se juntan en
// «N pasos antes» y cuáles se animan. Puro: lo prueba `tests/hilo-pasos-logica.test.ts`.
import { dichoDe } from "./actividad-logica.ts";
import type { Dicho } from "./trabajando-tipos.ts";
import { agrupar, type Grupo, type Uso } from "./herramientas.ts";
import type { Paso } from "./turnos.ts";

/** Cuántos pasos quedan a la vista mientras el turno corre; los anteriores se juntan. */
export const A_LA_VISTA = 4;

/** Un nudo del hilo: una llamada, o varias iguales y seguidas («×3»). */
export type Nudo = {
  id: string;
  g: Grupo;
  fallo: boolean;
  /** El texto que el modelo dijo antes de esta tanda (sólo en el primer nudo de la tanda). */
  texto: string;
};

/** Una llamada ya volvió: trae resultado, o no hay detalle del que esperarlo. */
export const yaVolvio = (u: Uso) => !u.det || !!u.det.resultado;

export const fallo = (u: Uso) => !!u.det?.resultado?.error;

/**
 * Los nudos de un turno, en orden. `corre`: sólo entra lo que ya terminó (lo que está en vuelo lo cuenta la escena). `porOrden`: en
 * el chat de un worker no todos los motores mandan el resultado, así que un paso seguido por otro mensaje también terminó.
 */
export function nudosDe(pasos: Paso[], { clave, corre = false, porOrden = false }: { clave: string; corre?: boolean; porOrden?: boolean }): Nudo[] {
  const salida: Nudo[] = [];
  let n = 0;
  pasos.forEach((p, i) => {
    const usos = corre ? p.usos.filter((u) => yaVolvio(u) || (porOrden && i < pasos.length - 1)) : p.usos;
    let texto = p.texto;
    for (const g of agrupar(usos)) {
      salida.push({ id: g.uso.det?.id || `${clave}:${n}`, g, fallo: g.todos.some(fallo), texto });
      texto = "";
      n++;
    }
  });
  return salida;
}

/** Cuántas llamadas hay en estos nudos (un nudo «×3» cuenta tres). */
export const cuantos = (nudos: Nudo[]) => nudos.reduce((s, x) => s + x.g.todos.length, 0);

/** Cuántas llamadas fallaron. */
export const fallados = (nudos: Nudo[]) => nudos.reduce((s, x) => s + x.g.todos.filter(fallo).length, 0);

/**
 * Qué se ve mientras el turno corre. Pegado al fondo, los últimos `A_LA_VISTA`. Con la persona leyendo más arriba (`desde`: dónde
 * empezaba la vista cuando subió) no se junta nada: lo nuevo se agrega abajo y nada de lo que está mirando cambia de lugar.
 */
export function vista(nudos: Nudo[], desde: number | null): { antes: Nudo[]; visibles: Nudo[] } {
  // Si la conversación se releyó y quedó más corta que ese corte, se ven los últimos: nunca un hilo vacío.
  const corte = desde === null || desde >= nudos.length ? corteDe(nudos.length) : desde;
  return { antes: nudos.slice(0, corte), visibles: nudos.slice(corte) };
}

export const corteDe = (total: number) => Math.max(0, total - A_LA_VISTA);

/** Las llamadas que llegaron desde que la persona subió (`habia`: cuántas había entonces). */
export const nuevosDesde = (nudos: Nudo[], habia: number | null) => (habia === null ? 0 : Math.max(0, cuantos(nudos) - habia));

/**
 * Si un nudo que aparece se anima: sólo lo que termina mientras se lo mira. Lo que ya estaba al armar el chat (un turno viejo,
 * recargado, o al volver a entrar), lo ya animado y lo que llega sin nadie mirando aparecen quietos.
 */
export function seAnima(id: string, { montado, mirando, vistos }: { montado: boolean; mirando: boolean; vistos: ReadonlySet<string> }): boolean {
  return montado && mirando && !vistos.has(id);
}

/** Lo que hizo un nudo, en palabras (nunca el comando crudo: ése se ve al tocarlo). */
export function dichoDeUso(u: Uso): Dicho {
  if (u.det) return dichoDe(u.nombre, u.det.entrada);
  // Sin detalle sólo queda el resumen: de un archivo es su ruta; de un comando puede ser el comando, así que no se usa.
  const archivo = u.nombre === "Read" || u.nombre === "Edit" || u.nombre === "Write" ? u.resumen : "";
  return dichoDe(u.nombre, archivo ? { file_path: archivo } : {});
}
