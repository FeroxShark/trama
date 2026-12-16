// La bandeja de proyectos de arriba de la lista de chats (tablero #2988, encargo 6), sin React: por proyecto, su estado en palabras,
// cuántos chats tiene y cuántos esperan al dueño; el orden de las fichas y las iniciales de los que no tienen logo. Pura: la prueba
// `tests/bandeja-proyectos.test.ts`.
import { vigenciaEnReposo } from "./activas.ts";
import { activo, atencionItem, fin, liderEspera, type Arbol, type Carpeta, type Item, type Rama } from "./arbol.ts";
import { monogramas } from "./logo-logica.ts";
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
  const esperan = ramas.filter((r) => r.lider && liderEspera(r.lider)).length + items.filter((it) => atencionItem(it, resueltos)).length;
  const chats = ramas.reduce((n, r) => n + (r.lider ? 1 : itemsDe(r).length), 0);
  const vivo = enMarcha(c) > 0 || ramas.some(liderCorre) || items.some(activo);
  const estado: EstadoBandeja = esperan > 0 ? "necesita" : vivo ? "corriendo" : estadoEnReposo(ramas, ahora);
  const reciente = Math.max(0, c.reciente ?? 0, ...items.map((it) => fin(it.h)), ...ramas.map((r) => r.lider?.actividad ?? 0));
  return { proyecto: c.proyecto, estado, chats, esperan, reciente };
}

/**
 * Las fichas de la bandeja, en su orden: primero los que esperan al dueño, después corriendo, tibios y quietos; dentro de cada grupo, el más
 * reciente primero (y por nombre si empatan, para que no salten). `manual`: el orden de las carpetas que el dueño acomodó arrastrando
 * (`Orden.carpetas`): esas fichas van primero y en ese orden, el resto después con el orden de siempre; el home va primero. `extras`: proyectos sin chats en la barra (sólo conversaciones de terminal),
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
    fichas.push({ proyecto: p, estado: "quieto", chats: 0, esperan: 0, reciente: 0 });
  }
  const rango = (f: FichaBandeja) => ESTADOS_BANDEJA.indexOf(f.estado === "reciente" ? "tibio" : f.estado);
  const defecto = (a: FichaBandeja, b: FichaBandeja) => rango(a) - rango(b) || b.reciente - a.reciente || (a.proyecto < b.proyecto ? -1 : a.proyecto > b.proyecto ? 1 : 0);
  const aMano = porManual(manual, (f: FichaBandeja) => f.proyecto, defecto);
  // Como en la lista de proyectos, el home va primero cuando hay un orden puesto a mano.
  return fichas.sort(manual.length ? (a, b) => (a.proyecto === GENERAL ? -1 : b.proyecto === GENERAL ? 1 : 0) || aMano(a, b) : defecto);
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

/** Una caja en pantalla (lo que da `getBoundingClientRect`, sin más). */
export type Caja = { left: number; right: number; top: number; bottom: number };

/** La ficha que está bajo el punto (x, y), o `null`: a qué proyecto se suelta un chat. */
export function fichaBajo(fichas: readonly { proyecto: string; caja: Caja }[], x: number, y: number): string | null {
  return fichas.find(({ caja: c }) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom)?.proyecto ?? null;
}

/**
 * Entre qué dos fichas cae el punto (x, y): el hueco `0…cajas.length` (`i` = antes de la ficha `i`). Las fichas fluyen en filas; se elige la fila
 * más cercana en vertical y, adentro, se cuentan las fichas cuyo centro queda a la izquierda. `cajas` va en el orden en que se ven.
 */
export function huecoEntre(cajas: readonly Caja[], x: number, y: number): number {
  if (!cajas.length) return 0;
  const filas: { desde: number; hasta: number; top: number; bottom: number }[] = [];
  cajas.forEach((c, i) => {
    const f = filas[filas.length - 1];
    // Una ficha pertenece a la fila anterior si su centro vertical cae dentro de ella.
    if (f && (c.top + c.bottom) / 2 < f.bottom && (c.top + c.bottom) / 2 > f.top) {
      f.hasta = i;
      f.top = Math.min(f.top, c.top);
      f.bottom = Math.max(f.bottom, c.bottom);
    } else filas.push({ desde: i, hasta: i, top: c.top, bottom: c.bottom });
  });
  const dist = (f: (typeof filas)[number]) => (y < f.top ? f.top - y : y > f.bottom ? y - f.bottom : 0);
  const fila = filas.reduce((mejor, f) => (dist(f) < dist(mejor) ? f : mejor));
  let hueco = fila.desde;
  for (let i = fila.desde; i <= fila.hasta; i++) if ((cajas[i].left + cajas[i].right) / 2 < x) hueco = i + 1;
  return hueco;
}

/**
 * Qué orden pide soltar la ficha `id` en el hueco `hueco` de `ids` (las fichas en el orden en que se ven): al lado de qué proyecto y si antes.
 * `fijos`: las fichas que no se mueven ni cuentan como vecinas (el home, que va primero siempre). Soltarla donde ya está no pide nada: `null`.
 */
export function ordenAlSoltar(ids: readonly string[], id: string, hueco: number, fijos: ReadonlySet<string> = new Set()): { junto: string; antes: boolean } | null {
  if (fijos.has(id)) return null;
  const libres = ids.filter((x) => !fijos.has(x));
  const yo = libres.indexOf(id);
  if (yo < 0 || libres.length < 2) return null;
  // El hueco en la lista completa pasa a ser el hueco entre las que se pueden mover.
  const i = ids.slice(0, Math.max(0, Math.min(hueco, ids.length))).filter((x) => !fijos.has(x)).length;
  if (i === yo || i === yo + 1) return null;
  return i < libres.length ? { junto: libres[i], antes: true } : { junto: libres[libres.length - 1], antes: false };
}

/** El proyecto al que se suelta un chat: el de la ficha bajo el puntero, salvo el propio del chat (soltarlo ahí no hace nada). */
export const destinoDeChat = (bajo: string | null, propio: string | undefined): string | null => (bajo && bajo !== propio ? bajo : null);
