// El bloque «Calientes» de la barra (`Calientes.tsx`, arriba de la lista de chats): qué chats entran y en qué orden. Puro: lo prueba
// `tests/calientes.test.ts`. Un chat caliente sale de su proyecto en la lista y vive sólo en el bloque (una sola vez en toda la columna),
// con sus workers adentro de su isla.
import type { Lider } from "../datos/contrato.ts";
import { atencionItem, estadoLider, fin, type Arbol, type Carpeta, type EstadoLider, type Item } from "./arbol.ts";
import { vigenciaEnReposo, workerVivo } from "./activas.ts";

/**
 * Por qué un chat es caliente, en orden de prioridad: necesita tu respuesta (`espera`), se cortó, terminó y no lo viste (`listo`), corre (él,
 * sus subagentes o sus workers), sigue solo más tarde o quedó tibio o reciente.
 */
export type EstadoCaliente = EstadoLider | "tibia" | "reciente";

export type Caliente = {
  lider: Lider;
  /** La carpeta donde la lista lo mostraría (la del árbol). */
  proyecto: string;
  estado: EstadoCaliente;
  /** Cuándo (epoch s) se enfría por caché o por antigüedad. */
  vence: number | null;
  /** Sus workers a la vista (los que trabajan o piden algo), en el orden del árbol. */
  workers: readonly Item[];
};

const RANGO: Record<EstadoCaliente, number> = { espera: 0, corto: 1, listo: 2, corre: 3, sigue: 4, tibia: 5, reciente: 5 };

/** Los que no avanzan sin la persona: suben su proyecto arriba de todos y son los únicos que cuenta «Te necesita». */
export const necesitaAlgo = (e: EstadoCaliente): boolean => RANGO[e] <= RANGO.corto;

function calorChat(l: Lider, vivos: number, ahora: number): Pick<Caliente, "estado" | "vence"> | null {
  if (l.caido) return null;
  const estado = estadoLider(l, vivos);
  const reposo = vigenciaEnReposo(l, ahora);
  // Una pregunta que ya se vio y sigue sin contestar no tiene al chat arriba para siempre: frío, vuelve a su proyecto y lo avisa el encabezado.
  if (estado === "espera" && !l.espera && !reposo && !vivos) return null;
  return estado ? { estado, vence: null } : reposo;
}

export function estadoCaliente(l: Lider, vivos: number, ahora: number): EstadoCaliente | null {
  return calorChat(l, vivos, ahora)?.estado ?? null;
}

const porId = (a: Caliente, b: Caliente) => (a.lider.id < b.lider.id ? -1 : a.lider.id > b.lider.id ? 1 : 0);

/** Desde cuándo está quieto (epoch ms). Una pregunta ya vista no trae la hora: cuenta la última actividad. */
const desdeDe = (l: Lider) => l.espera?.desde ?? l.actividad * 1000;

/**
 * Por estado y, adentro de cada uno: los que necesitan algo, los cortados y los que terminaron, el que está así hace más, primero; los que
 * corren, lo último movido, primero; los que siguen solos, el que retoma antes, primero (sin hora, al final); los tibios y recientes, el que
 * se enfría antes, primero.
 */
function comparar(a: Caliente, b: Caliente): number {
  if (RANGO[a.estado] !== RANGO[b.estado]) return RANGO[a.estado] - RANGO[b.estado];
  const movido = b.lider.actividad - a.lider.actividad;
  const cuando = (c: Caliente) => c.lider.sigueSolo?.cuando ?? Number.MAX_SAFE_INTEGER;
  const d =
    RANGO[a.estado] <= RANGO.listo
      ? desdeDe(a.lider) - desdeDe(b.lider)
      : a.estado === "corre"
        ? movido
        : a.estado === "sigue"
          ? cuando(a) - cuando(b) || movido
          : (a.vence ?? 0) - (b.vence ?? 0);
  return d || porId(a, b);
}

/** Cuánto queda a la vista un worker que terminó bien mientras otros de su tanda siguen: alcanza para verlo llegar y después se va solo. */
export const TERMINADO_A_LA_VISTA_S = 5 * 60;

/** Los workers de la tanda en curso: los vivos más los que terminaron bien hace un rato, desde que arrancó el más viejo de los que siguen en marcha. */
function workersDeIsla(vivas: readonly Item[], viejas: readonly Item[], ahora: number): readonly Item[] {
  const marcha = vivas.filter((it) => (it.estado === "trabajando" || it.estado === "colgado" || it.h.en_cola) && typeof it.h.espera_cupo !== "number");
  if (!marcha.length || !viejas.length) return vivas;
  const desde = Math.max(ahora - TERMINADO_A_LA_VISTA_S, Math.min(...marcha.map((it) => it.h.inicio || ahora)));
  const retomados = new Set([...vivas, ...viejas].flatMap((it) => (it.h.sigue_de ? [it.h.sigue_de] : [])));
  const hechos = viejas.filter((it) => (it.estado === "listo" || it.estado === "entregado") && !it.h.fallo && !retomados.has(it.h.id) && fin(it.h) >= desde);
  return hechos.length ? [...vivas, ...hechos] : vivas;
}

/** Cuándo deja de verse el próximo worker que terminó hace poco (epoch s), o null: la lista se rehace sola en ese momento. */
export function proximoEnIrse(carpetas: readonly Carpeta[], ahora: number): number | null {
  let min: number | null = null;
  for (const c of carpetas) {
    for (const r of [...c.ramas, ...c.espera, ...c.dormidos]) {
      for (const it of r.viejas) {
        const se = fin(it.h) + TERMINADO_A_LA_VISTA_S + 1;
        if (se > ahora && fin(it.h) <= ahora && (min === null || se < min)) min = se;
      }
    }
  }
  return min;
}

/**
 * Los chats calientes del árbol que se ve (ya filtrado por proyecto y por estado: lo que el filtro saca, acá tampoco está). Cada chat
 * una sola vez, aunque aparezca en dos pliegues de su carpeta.
 */
export function calientesDe(carpetas: readonly Carpeta[], ahora: number): Caliente[] {
  const visto = new Set<string>();
  const out: Caliente[] = [];
  for (const c of carpetas) {
    for (const r of [...c.ramas, ...c.espera, ...c.dormidos]) {
      const l = r.lider;
      if (!l || visto.has(l.id)) continue;
      visto.add(l.id);
      const vivos = r.vivas.filter((it) => workerVivo({ estado: it.estado, en_cola: it.h.en_cola, espera_cupo: it.h.espera_cupo })).length;
      const calor = calorChat(l, vivos, ahora);
      if (calor) out.push({ lider: l, proyecto: c.proyecto, ...calor, workers: workersDeIsla(r.vivas, r.viejas, ahora) });
    }
  }
  return out.sort(comparar);
}

/** El árbol sin los chats que ya están en «Calientes»: así ninguno se repite en la lista de abajo. */
export function sinCalientes(a: Arbol, calientes: readonly Pick<Caliente, "lider">[]): Arbol {
  if (!calientes.length) return a;
  const ids = new Set(calientes.map((c) => c.lider.id));
  const sin = (rs: Carpeta["ramas"]) => rs.filter((r) => !r.lider || !ids.has(r.lider.id));
  return { ...a, carpetas: a.carpetas.map((c) => ({ ...c, ramas: sin(c.ramas), espera: sin(c.espera), dormidos: sin(c.dormidos) })) };
}

/** Un chat suelto (sin líder: lo lanzó el usuario o su líder ya no está) que espera una decisión del dueño o corre: va arriba, con los calientes. */
export type Suelto = { item: Item; proyecto: string; estado: "espera" | "corre" };

/**
 * Los chats sueltos calientes: los que esperan al dueño (los que cuenta la píldora «Te necesita»; el que espera hace más, primero) y, después, los
 * que corren (el que arrancó último, primero). `resueltos`: lo que ya se contestó o se vio y no cuenta (`atencion-vigente.ts`). Sólo lo que está a
 * la vista (`vivas`) de una rama sin líder; uno en cola no corre todavía y se queda abajo.
 */
export function sueltosCalientes(carpetas: readonly Carpeta[], resueltos?: ReadonlySet<string>): Suelto[] {
  const visto = new Set<string>();
  const out: Suelto[] = [];
  for (const c of carpetas)
    for (const r of [...c.ramas, ...c.espera, ...c.dormidos]) {
      if (r.lider) continue;
      for (const item of r.vivas) {
        if (visto.has(item.h.id)) continue;
        const estado = atencionItem(item, resueltos) === "decision" ? "espera" : item.estado === "trabajando" && !item.h.en_cola ? "corre" : null;
        if (!estado) continue;
        visto.add(item.h.id);
        out.push({ item, proyecto: c.proyecto, estado });
      }
    }
  const porId = (a: Suelto, b: Suelto) => (a.item.h.id < b.item.h.id ? -1 : 1);
  return out.sort((a, b) =>
    a.estado !== b.estado ? (a.estado === "espera" ? -1 : 1) : a.estado === "espera" ? a.item.h.inicio - b.item.h.inicio || porId(a, b) : b.item.h.inicio - a.item.h.inicio || porId(a, b),
  );
}

/** El árbol sin los sueltos que ya están arriba: así no se repiten en la lista de abajo. */
export function sinSueltos(a: Arbol, sueltos: readonly Suelto[]): Arbol {
  if (!sueltos.length) return a;
  const ids = new Set(sueltos.map((s) => s.item.h.id));
  const sin = (rs: Carpeta["ramas"]) => rs.map((r) => (r.lider || !r.vivas.some((it) => ids.has(it.h.id)) ? r : { ...r, vivas: r.vivas.filter((it) => !ids.has(it.h.id)) }));
  return { ...a, carpetas: a.carpetas.map((c) => ({ ...c, ramas: sin(c.ramas), espera: sin(c.espera), dormidos: sin(c.dormidos) })) };
}

/** Una tarjeta del bloque: de un líder (con sus workers adentro) o de un chat suelto. */
export type EntradaCaliente = { tipo: "lider"; c: Caliente } | { tipo: "suelto"; x: Suelto };

/** Cada grupo ya viene ordenado por prioridad. El teclado y el desplazamiento siguen el mismo orden que las dos listas. */
export function entradasCalientes(items: readonly Caliente[], sueltos: readonly Suelto[]): EntradaCaliente[] {
  return [...items.map((c): EntradaCaliente => ({ tipo: "lider", c })), ...sueltos.map((x): EntradaCaliente => ({ tipo: "suelto", x }))];
}

/** Los workers que el teclado recorre en el bloque: los de las tarjetas que no están plegadas y los chats sueltos, en el orden en que se ven. */
export function workersRecorribles(calientes: readonly Caliente[], plegados: ReadonlySet<string>, sueltos: readonly Suelto[] = []): Item[] {
  return entradasCalientes(calientes, sueltos).flatMap((e) => (e.tipo === "suelto" ? [e.x.item] : plegados.has(e.c.lider.id) ? [] : [...e.c.workers]));
}

/** Lo que le queda al caché, en horas y minutos enteros (`r` en segundos). */
export function quedan(r: number): { h: number; m: number } {
  const m = Math.max(0, Math.floor(r / 60));
  return { h: Math.floor(m / 60), m: m % 60 };
}

/** Lo que manda sobre «Compactando»: el turno ya terminó y hay algo que decir. */
export const callaCompactando = (estado: EstadoCaliente): boolean => estado === "espera" || estado === "corto" || estado === "listo";
