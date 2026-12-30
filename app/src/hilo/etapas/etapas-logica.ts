// En qué etapa anda cada ayudante, sin React ni DOM: la franja de arriba del chat (Franja.tsx) y la filita de la lista (Filita.tsx).
// Todo sale de hechos: lo que dice la corrida (`Hilo`) y la última herramienta que usó (`PasoVivo`). Lo que no se sabe no se inventa.
// Lo prueba `tests/etapas.test.ts`.
import { esTareaDeRevision } from "../../../electron/revision-dicha.ts";
import type { PasoVivo } from "../../../electron/worker-vivo-tipos.ts";
import type { Hilo } from "../../datos/contrato.ts";
import { estadoFila, tandaDeWorkers } from "../estado-chat-logica.ts";
import { claveAyudante, vivoAun } from "../equipo-logica.ts";
import { escenaDeWorker } from "../trabajando.ts";
import type { Trabajando } from "../trabajando-tipos.ts";
import { esPrueba } from "../worker-datos.ts";

/** El camino, en orden. */
export const ETAPAS = ["busca", "escribe", "prueba", "revisa", "listo"] as const;
export type Etapa = (typeof ETAPAS)[number];
/** Lo que no está en el camino y se dice aparte. Van de lo que más importa a lo que menos. */
export const APARTES = ["fallo", "pregunta", "frenado", "cola", "piensa"] as const;
export type Aparte = (typeof APARTES)[number];
export type Lugar = Etapa | Aparte;

export const esEtapa = (l: Lugar): l is Etapa => (ETAPAS as readonly string[]).includes(l);

/** La etapa que dice una herramienta; `null`: no dice nada (piensa, un comando cualquiera, delega) y sigue donde estaba. */
export function etapaDePaso(paso: PasoVivo | null): "busca" | "escribe" | "prueba" | null {
  if (!paso) return null;
  if ((paso.nombre === "Bash" || paso.nombre === "PowerShell") && esPrueba(paso.entrada.command ?? paso.detalle ?? "")) return "prueba";
  switch (escenaDeWorker(paso).estado) {
    case "leyendo":
    case "mirando":
    case "buscando":
      return "busca";
    case "escribiendo":
      return "escribe";
    default:
      return null;
  }
}

/** Cuánto puede quedar «la están revisando» sin noticias antes de darla por colgada (s). */
export const REVISION_VENCE_S = 40 * 60;

const finDe = (h: Hilo): number | null => h.murio_en ?? h.frenado_en ?? (h.duracion_s !== null && h.inicio ? h.inicio + h.duracion_s : null);

/** Otro modelo está mirando lo que dejó (cli/pa/revisor.ts). */
export function enRevision(h: Hilo, ahora: number): boolean {
  const f = finDe(h);
  return h.revision === "pendiente" && h.estado !== "trabajando" && (f === null || ahora - f < REVISION_VENCE_S);
}

/** El lugar que sale de la corrida sola; `null`: está trabajando y lo dice su última herramienta. */
export function lugarFijo(h: Hilo, ahora: number): Lugar | null {
  if (h.estado === "decision") return "pregunta";
  const e = estadoFila(h);
  switch (e) {
    case "cola":
      return "cola";
    case "falta":
      return "pregunta";
    case "frenado":
    case "medias":
      return "frenado";
    case "fallo":
      return "fallo";
    case "corre":
    case "quieto":
      return esTareaDeRevision(h.tarea) ? "revisa" : null;
    default:
      return enRevision(h, ahora) ? "revisa" : "listo";
  }
}

/** Todavía hay algo en marcha para este ayudante: corre, espera su turno o lo están revisando. */
export function enMarcha(h: Hilo, ahora: number): boolean {
  if (enRevision(h, ahora)) return true;
  const e = estadoFila(h);
  return e === "corre" || e === "quieto" || e === "cola";
}

/**
 * Los ayudantes que se muestran, en su orden de arranque: la tanda de ahora (los que siguen y los que terminaron mientras tanto), los
 * que esperan su revisión y los que ya estaban a la vista (`vistos`). El que siguió solo en otra corrida no se repite.
 */
export function equipoDe(corridas: readonly Hilo[], vistos: ReadonlySet<string>, ahora: number): Hilo[] {
  const tanda = new Set(tandaDeWorkers(corridas, ahora).filas.map((f) => f.id));
  const retomados = new Set(corridas.flatMap((h) => (h.sigue_de ? [h.sigue_de] : [])));
  return corridas
    .filter((h) => (enMarcha(h, ahora) || tanda.has(h.id) || vistos.has(claveAyudante(h.id))) && !retomados.has(h.id) && estadoFila(h) !== "siguio" && !h.sacada)
    .sort((a, b) => (claveAyudante(a.id) < claveAyudante(b.id) ? -1 : claveAyudante(a.id) > claveAyudante(b.id) ? 1 : 0));
}

// ---------- que no salte ----------

/** Cuánto tiene que durar una etapa nueva para que el ayudante se mude (ms): un comando suelto en el medio no lo mueve. */
export const DURA_MS = 3000;

export type Puesto = { etapa: Etapa | "piensa"; pide: { etapa: Etapa; desde: number } | null };

/**
 * Suma lo último que se vio de un ayudante trabajando. La primera etapa que se le conoce vale en el acto; un cambio, recién cuando
 * duró `DURA_MS` sin que volviera a lo de antes. `nueva` en `null` (no dice nada) deja todo como está y deja correr lo pedido.
 */
export function asentar(prev: Puesto | undefined, nueva: Etapa | null, ahora: number): Puesto {
  if (!prev || (prev.etapa === "piensa" && nueva)) return { etapa: nueva ?? "piensa", pide: null };
  if (nueva === prev.etapa) return prev.pide ? { etapa: prev.etapa, pide: null } : prev;
  const pide = nueva && nueva !== prev.pide?.etapa ? { etapa: nueva, desde: ahora } : prev.pide;
  if (pide && ahora - pide.desde >= DURA_MS) return { etapa: pide.etapa, pide: null };
  return pide === prev.pide ? prev : { etapa: prev.etapa, pide };
}

// ---------- cuántos entran y cuántos son ----------

/** Con más de los que entran, los primeros y «+N» (que ocupa un lugar). */
export function caben<T>(ids: readonly T[], lugares: number): { ver: T[]; resto: T[] } {
  if (ids.length <= lugares) return { ver: [...ids], resto: [] };
  const n = Math.max(1, lugares - 1);
  return { ver: ids.slice(0, n), resto: ids.slice(n) };
}

// ---------- los logos de la cabecera (la computadora) ----------

/** Cuántos logos como mucho en la cabecera; los demás van en «+N». */
export const MAX_CABECERA = 6;
/** Cuánto se queda con su tilde el que terminó mientras otros siguen (ms). */
export const QUEDA_LISTO_MS = 3000;
/** Cuánto se nombra solo al recién llegado (ms). */
export const NOMBRA_NUEVO_MS = 2000;

/** El que pide algo: no puede quedar escondido y se nombra mientras dure. */
export const urge = (l: Lugar): boolean => l === "pregunta" || l === "fallo";

/** Los primeros `max` y el resto. Si uno que urge quedaba afuera, entra en el lugar del último que no urge; el orden no cambia. */
export function aLaVista<T>(todos: readonly T[], max: number, urgente: (x: T) => boolean): { ver: T[]; resto: T[] } {
  const dentro = todos.slice(0, max);
  for (const x of todos.slice(max)) {
    if (!urgente(x)) continue;
    let k = dentro.length - 1;
    while (k >= 0 && urgente(dentro[k]!)) k--;
    if (k < 0) break;
    dentro.splice(k, 1);
    dentro.push(x);
  }
  const ver = todos.filter((x) => dentro.includes(x));
  return { ver, resto: todos.filter((x) => !dentro.includes(x)) };
}

export type Dice = { id: string } | { todos: number } | null;

/**
 * De quién habla el renglón de la cabecera: el señalado con el mouse o el teclado; si no, el que pide algo; con todos listos, el
 * cierre; si no, el que acaba de terminar y después el que acaba de llegar.
 */
export function queDecir(d: { senalado: string | null; urgente: string | null; listos: number; total: number; termino: string | null; llego: string | null }): Dice {
  if (d.senalado) return { id: d.senalado };
  if (d.urgente) return { id: d.urgente };
  if (d.total > 1 && d.listos === d.total) return { todos: d.total };
  if (d.termino) return { id: d.termino };
  return d.llego ? { id: d.llego } : null;
}

/** Cuántos hay en cada lugar que tiene a alguien: primero el camino y después lo aparte. */
export function cuentaPorLugar(lugares: Iterable<Lugar>): { lugar: Lugar; n: number }[] {
  const n = new Map<Lugar, number>();
  for (const l of lugares) n.set(l, (n.get(l) ?? 0) + 1);
  return [...ETAPAS, ...APARTES].flatMap((lugar) => (n.has(lugar) ? [{ lugar, n: n.get(lugar)! }] : []));
}

// ---------- lo de abajo ----------

/**
 * La escena de la caja con la franja a la vista: los ayudantes no se repiten. Delegando o esperando a su equipo queda el renglón del
 * líder (`equipoArriba`); con una tarea de fondo o una hora para retomar, eso sigue como siempre y sólo se descuentan ellos.
 */
export function soloDelLider(d: Trabajando): Trabajando {
  if (d.estado === "delegando") return { ...d, workers: [], equipoArriba: true };
  if (d.estado !== "sigue") return d.workers.length ? { ...d, workers: [] } : d;
  const ellos = d.workers.filter(vivoAun).length;
  if (!ellos) return { ...d, workers: [] };
  const resto = Math.max(0, (d.pendientes ?? 0) - ellos);
  if (resto) return { ...d, workers: [], pendientes: resto, ...(d.fondoSalida ? { que: d.fondoSalida.que || null } : {}) };
  return { ...d, workers: [], que: null, equipoArriba: true };
}
