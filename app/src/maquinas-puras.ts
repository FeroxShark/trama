// Lo puro de las máquinas (sin React ni la puente): lo prueba `node --test` y lo usa la vista de Ramas.
// Lo reexporta `maquinas.ts`, así que la barra sigue importándolo de ahí.
import type { EstadoMaquina, Maquinas } from "./datos/fuente";

/** Sin nombre puesto el nombre es el id: se lo muestra como lo muestra la propia máquina (`identidadDe`): «PC», «Laptop». */
const presentable = (id: string, nombre: string) => (nombre !== id ? nombre : id === "pc" ? "PC" : id.charAt(0).toUpperCase() + id.slice(1));

/** El nombre de una máquina por su id (el del `maquina` de una fila; sin él, la de esta trama). */
export function nombreMaquina(m: Maquinas, id: string | undefined): string {
  if (id === undefined || id === m.esta.id) return presentable(m.esta.id, m.esta.nombre);
  return presentable(id, m.otras.find((o) => o.id === id)?.nombre ?? id);
}

/**
 * ¿Se le puede mandar algo a esa máquina (`undefined`: esta)? Sólo si está conectada y con el mismo build: en otra
 * versión se ve y nada más; caída o conectando, no hay a quién. Lo de acá, siempre.
 */
export const puedeMaquina = (m: Maquinas, id: string | undefined) => id === undefined || id === m.esta.id || m.otras.find((o) => o.id === id)?.estado === "conectada";

/** Qué clase de equipo es: decide el ícono. `otra`: no se sabe, y va el genérico. */
export type TipoMaquina = "laptop" | "pc" | "servidor" | "otra";

/** Las largas valen adentro de una palabra («milaptop»); las cortas, sólo enteras (o con un número: «nas2»), para no ver una PC en «upcoming». */
const TIPOS: readonly (readonly [Exclude<TipoMaquina, "otra">, RegExp])[] = [
  ["laptop", /laptop|notebook|netbook|macbook|chromebook|thinkpad|ideapad|zenbook|vivobook|portatil/],
  ["servidor", /servidor|(?<!ob)server|raspberry|homelab|\b(nas|vps|srv|rpi)\d*\b/],
  ["pc", /desktop|escritorio|workstation|sobremesa|computadora|ordenador|imac|\b(pc|torre|tower|compu)\d*\b/],
];
const tipoDeTexto = (s: string): TipoMaquina => {
  // «MiPC» se parte en dos y «MacBook» no: se mira de las dos formas.
  const palabras = `${s} ${s.replace(/([a-z])([A-Z])/g, "$1 $2")}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ");
  return TIPOS.find(([, re]) => re.test(palabras))?.[0] ?? "otra";
};

/** Se deduce del nombre que se le puso y, si no dice nada, de su id. */
export function tipoMaquina(id: string, nombre: string): TipoMaquina {
  const t = tipoDeTexto(nombre);
  return t === "otra" ? tipoDeTexto(id) : t;
}

/** Lo que se muestra de la máquina de un chat. */
export type VistaMaquina = {
  id: string;
  nombre: string;
  tipo: TipoMaquina;
  color?: string;
  /** Es la de esta trama (en el celular, la del motor al que está conectado). */
  esta: boolean;
  /** No contesta: lo que se ve de ella es lo último que se supo. */
  sinConexion: boolean;
};

/**
 * La máquina de una fila (`maquina`: el de la fila; sin él, esta). `null` con una sola configurada: ahí no se dice nada.
 * Una que ya no está en la configuración se ve con su id y sin conexión: no hay a quién preguntarle.
 */
export function maquinaDe(m: Maquinas, maquina: string | undefined): VistaMaquina | null {
  if (!m.otras.length) return null;
  const id = maquina ?? m.esta.id;
  const nombre = nombreMaquina(m, id);
  const esta = id === m.esta.id;
  const otra = esta ? undefined : m.otras.find((o) => o.id === id);
  const color = esta ? m.esta.color : otra?.color;
  return { id, nombre, tipo: tipoMaquina(id, nombre), ...(color ? { color } : {}), esta, sinConexion: !esta && (otra?.estado ?? "sinConexion") === "sinConexion" };
}

/** La de un chat que llama desde afuera de la lista (la píldora, un aviso): sólo si es otra; de la de acá no hace falta decirlo. */
export function otraMaquina(m: Maquinas, maquina: string | undefined): VistaMaquina | null {
  const v = maquinaDe(m, maquina);
  return v?.esta ? null : v;
}

const ESTADOS: ReadonlySet<EstadoMaquina> = new Set<EstadoMaquina>(["conectando", "conectada", "soloLectura", "sinConexion"]);
/** Lo guardado de la última vez, para que los nombres estén desde el primer dibujo y nada se corra al llegar. Las otras, `conectando` hasta saber. */
export function maquinasGuardadas(json: string | null): Maquinas | null {
  if (!json) return null;
  try {
    const g = JSON.parse(json) as Maquinas;
    const vale = (x: unknown) => !!x && typeof (x as { id?: unknown }).id === "string" && typeof (x as { nombre?: unknown }).nombre === "string";
    if (!vale(g?.esta) || !Array.isArray(g.otras) || !g.otras.length || !g.otras.every((o) => vale(o) && ESTADOS.has(o.estado))) return null;
    return { esta: g.esta, otras: g.otras.map((o) => ({ ...o, estado: "conectando" })) };
  } catch {
    return null;
  }
}
