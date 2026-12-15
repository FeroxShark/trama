// La bandeja de proyectos de arriba de la lista de chats (tablero #2988, encargo 6), sin React: por proyecto, su estado en palabras,
// cuántos chats tiene y cuántos esperan al dueño; el orden de las fichas y las iniciales de los que no tienen logo. Pura: la prueba
// `tests/bandeja-proyectos.test.ts`.
import { cacheAplica } from "../../electron/cache.ts";
import { activo, atencionItem, fin, liderEspera, type Arbol, type Carpeta, type Item, type Rama } from "./arbol.ts";
import { monogramas } from "./logo-logica.ts";
import { enMarcha } from "./riel-logica.ts";

/** En palabras: lo que te necesita (falló o espera una respuesta), lo que corre, lo tibio (caché vivo) y lo quieto. */
export type EstadoBandeja = "necesita" | "corriendo" | "tibio" | "quieto";

/** El orden de los grupos: primero lo que espera al dueño. */
export const ESTADOS_BANDEJA: readonly EstadoBandeja[] = ["necesita", "corriendo", "tibio", "quieto"];

export type FichaBandeja = {
  proyecto: string;
  estado: EstadoBandeja;
  /** Conversaciones: los líderes y, sin líder, los hilos sueltos. Los workers de un líder no suman aparte. */
  chats: number;
  /** Cuántos esperan al dueño: líderes que preguntan o piden un permiso, y workers que fallaron o piden decidir. */
  esperan: number;
  /** Lo último que pasó (epoch s): ordena dentro de cada grupo. */
  reciente: number;
};

type Entrada = Pick<Arbol, "carpetas"> & { activas?: readonly Rama[] };

const itemsDe = (r: Rama): Item[] => [...r.vivas, ...r.viejas];
const liderCorre = (r: Rama) => !!r.lider && !r.lider.caido && (r.lider.ocupado || (r.lider.subagentes ?? 0) > 0);

/** Las ramas de una carpeta, también los líderes calientes que la lista muestra arriba, en «Activas». */
function ramasDe(c: Carpeta, activas: readonly Rama[]): Rama[] {
  const calientes = new Set((c.calientes ?? []).map((l) => l.id));
  return [...c.ramas, ...c.espera, ...c.dormidos, ...activas.filter((r) => r.lider && calientes.has(r.lider.id))];
}

const tibioEn = (r: Rama, ahora: number) => {
  const l = r.lider;
  return !!l && !l.caido && cacheAplica(l.modelo) && l.cache_vence != null && l.cache_vence > ahora;
};

function fichaDe(c: Carpeta, activas: readonly Rama[], resueltos: ReadonlySet<string> | undefined, ahora: number): FichaBandeja {
  const ramas = ramasDe(c, activas);
  const items = ramas.flatMap(itemsDe);
  const esperan = ramas.filter((r) => r.lider && liderEspera(r.lider)).length + items.filter((it) => atencionItem(it, resueltos)).length;
  const chats = ramas.reduce((n, r) => n + (r.lider ? 1 : itemsDe(r).length), 0);
  const vivo = enMarcha(c) > 0 || ramas.some(liderCorre) || items.some(activo);
  const estado: EstadoBandeja = esperan > 0 ? "necesita" : vivo ? "corriendo" : ramas.some((r) => tibioEn(r, ahora)) ? "tibio" : "quieto";
  const reciente = Math.max(0, c.reciente ?? 0, ...items.map((it) => fin(it.h)), ...ramas.map((r) => r.lider?.actividad ?? 0));
  return { proyecto: c.proyecto, estado, chats, esperan, reciente };
}

/**
 * Las fichas de la bandeja, en su orden: primero los que esperan al dueño, después corriendo, tibios y quietos; dentro de cada grupo, el más
 * reciente primero (y por nombre si empatan, para que no salten). `extras`: proyectos sin chats en la barra (sólo conversaciones de terminal),
 * quietos. `resueltos`: lo que ya se vio y no cuenta como pendiente.
 */
export function fichasBandeja(arbol: Entrada, { resueltos, ahora }: { resueltos?: ReadonlySet<string>; ahora: number }, extras: readonly string[] = []): FichaBandeja[] {
  const activas = arbol.activas ?? [];
  const vistas = new Set<string>();
  const fichas: FichaBandeja[] = [];
  for (const c of arbol.carpetas) {
    if (vistas.has(c.proyecto)) continue;
    vistas.add(c.proyecto);
    fichas.push(fichaDe(c, activas, resueltos, ahora));
  }
  for (const p of extras) {
    if (vistas.has(p)) continue;
    vistas.add(p);
    fichas.push({ proyecto: p, estado: "quieto", chats: 0, esperan: 0, reciente: 0 });
  }
  const rango = (f: FichaBandeja) => ESTADOS_BANDEJA.indexOf(f.estado);
  return fichas.sort((a, b) => rango(a) - rango(b) || b.reciente - a.reciente || (a.proyecto < b.proyecto ? -1 : a.proyecto > b.proyecto ? 1 : 0));
}

/** El número de «Todos»: los chats de todos los proyectos. */
export const totalChats = (fichas: readonly FichaBandeja[]): number => fichas.reduce((n, f) => n + f.chats, 0);

/**
 * Lo que va en la ficha sin logo, por proyecto: la inicial. Si otra ficha sin logo usa la misma, todas las que chocan toman dos letras que
 * las distinguen («shark», «sistema», «serie» → «Sh», «Si», «Se»; «shark» y «shell» → «Sh», «Sl»). Los que tienen logo no cuentan. Depende
 * de los nombres, no del orden de las fichas: no cambia cuando una sube de lugar.
 */
export function inicialesBandeja(proyectos: readonly { proyecto: string; nombre: string; logo: boolean }[]): Record<string, string> {
  const letra = (nombre: string) => [...(nombre.match(/\p{L}|\p{N}/u)?.[0] ?? "·")][0].toUpperCase();
  const sinLogo = proyectos.filter((p) => !p.logo).sort((a, b) => (a.proyecto < b.proyecto ? -1 : a.proyecto > b.proyecto ? 1 : 0));
  const porInicial = new Map<string, typeof sinLogo>();
  for (const p of sinLogo) porInicial.set(letra(p.nombre), [...(porInicial.get(letra(p.nombre)) ?? []), p]);
  const salida: Record<string, string> = {};
  for (const [inicial, grupo] of porInicial) {
    if (grupo.length === 1) salida[grupo[0].proyecto] = inicial;
    else monogramas(grupo.map((p) => p.nombre)).forEach((m, i) => (salida[grupo[i].proyecto] = m));
  }
  return salida;
}
