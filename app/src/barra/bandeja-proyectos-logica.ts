// El orden y el estado de los proyectos en «Demás proyectos» de la lista (`ListaGrupos.tsx`), sin React: primero los que esperan al dueño, después
// lo que corre, lo tibio y lo quieto, y lo puesto a mano antes que todo. Pura: la prueba `tests/bandeja-proyectos.test.ts`.
import { vigenciaEnReposo } from "./activas.ts";
import { activo, atencionItem, fin, liderNecesita, type Arbol, type Carpeta, type Item, type Rama } from "./arbol.ts";
import { porManual } from "./orden.ts";
import { GENERAL } from "../datos/contrato.ts";
import { enMarcha } from "./riel-logica.ts";

/** En palabras: lo que te necesita (falló o espera una respuesta), lo que corre, lo tibio (caché vivo), lo reciente y lo quieto. */
export type EstadoBandeja = "necesita" | "corriendo" | "tibio" | "reciente" | "quieto";

/** El orden de los grupos: primero lo que espera al dueño. */
export const ESTADOS_BANDEJA: readonly EstadoBandeja[] = ["necesita", "corriendo", "tibio", "reciente", "quieto"];

export type FichaBandeja = {
  proyecto: string;
  estado: EstadoBandeja;
  /** Conversaciones: los líderes y, sin líder, los hilos sueltos. Los workers de un líder no suman aparte. */
  chats: number;
  /** Cuántos esperan al dueño: líderes que preguntan, piden un permiso o se cortaron, y workers que fallaron o piden decidir. */
  esperan: number;
  /** Alguno no avanza sin el dueño (lo de arriba, sin los workers que fallaron): va antes que el orden puesto a mano. */
  urge: boolean;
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

function estadoEnReposo(ramas: Rama[], ahora: number): EstadoBandeja {
  let estado: EstadoBandeja = "quieto";
  for (const r of ramas) {
    const vigencia = r.lider && vigenciaEnReposo(r.lider, ahora);
    if (vigencia?.estado === "tibia") return "tibio";
    if (vigencia) estado = "reciente";
  }
  return estado;
}

function fichaDe(c: Carpeta, activas: readonly Rama[], resueltos: ReadonlySet<string> | undefined, ahora: number): FichaBandeja {
  const ramas = ramasDe(c, activas);
  const items = ramas.flatMap(itemsDe);
  const lideres = ramas.filter((r) => r.lider && liderNecesita(r.lider)).length;
  const esperan = lideres + items.filter((it) => atencionItem(it, resueltos)).length;
  const urge = lideres > 0 || items.some((it) => atencionItem(it, resueltos) === "decision");
  const chats = ramas.reduce((n, r) => n + (r.lider ? 1 : itemsDe(r).length), 0);
  const vivo = enMarcha(c) > 0 || ramas.some(liderCorre) || items.some(activo);
  const estado: EstadoBandeja = esperan > 0 ? "necesita" : vivo ? "corriendo" : estadoEnReposo(ramas, ahora);
  const reciente = Math.max(0, c.reciente ?? 0, ...items.map((it) => fin(it.h)), ...ramas.map((r) => r.lider?.actividad ?? 0));
  return { proyecto: c.proyecto, estado, chats, esperan, urge, reciente };
}

/**
 * Las fichas de la bandeja, en su orden: primero los que esperan al dueño, después corriendo, tibios y quietos; dentro de cada grupo, el más
 * reciente primero (y por nombre si empatan, para que no salten). `manual`: el orden de las carpetas que el dueño acomodó arrastrando
 * (`Orden.carpetas`): esas fichas van primero y en ese orden, el resto después con el orden de siempre; el home va primero. Lo que no avanza
 * sin el dueño (`urge`) va arriba de todo eso, también entre sí con el orden a mano. `extras`: proyectos sin chats en la barra (sólo conversaciones de terminal),
 * quietos. `resueltos`: lo que ya se vio y no cuenta como pendiente.
 */
export function fichasBandeja(arbol: Entrada, { resueltos, ahora }: { resueltos?: ReadonlySet<string>; ahora: number }, extras: readonly string[] = [], manual: readonly string[] = []): FichaBandeja[] {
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
    fichas.push({ proyecto: p, estado: "quieto", chats: 0, esperan: 0, urge: false, reciente: 0 });
  }
  const rango = (f: FichaBandeja) => ESTADOS_BANDEJA.indexOf(f.estado === "reciente" ? "tibio" : f.estado);
  const defecto = (a: FichaBandeja, b: FichaBandeja) => rango(a) - rango(b) || b.reciente - a.reciente || (a.proyecto < b.proyecto ? -1 : a.proyecto > b.proyecto ? 1 : 0);
  const aMano = porManual(manual, (f: FichaBandeja) => f.proyecto, defecto);
  // Como en la lista de proyectos, el home va primero cuando hay un orden puesto a mano.
  return fichas.sort(manual.length ? (a, b) => Number(b.urge) - Number(a.urge) || (a.proyecto === GENERAL ? -1 : b.proyecto === GENERAL ? 1 : 0) || aMano(a, b) : defecto);
}
