// Qué ofrece el menú del clic derecho de la barra (B20) según la fila y su
// estado. Puro: lo prueba `tests/menu.test.ts`; lo dibuja `Menu.tsx`.
import { cerrable, cerrado, type Estado, type Hilo, type Lider } from "../datos/contrato.ts";
import { seguibleLider, seguibleWorker } from "../hilo/seguir-con.ts";

export type Accion =
  | "renombrar"
  | "mover"
  | "anclar"
  | "soltar"
  | "settle"
  | "parar"
  | "seguir"
  | "copiar"
  | "borrar"
  | "descartar"
  | "nueva"
  | "limpiar"
  | "ocultar"
  | "mostrar"
  | "subir"
  | "bajar"
  | "defecto"
  | "prioridad"
  | "logo"
  | "logoQuitar"
  | "borrarProyecto";

/** Una opción del menú. `confirmar`: el primer Enter/clic sólo pregunta (en el mismo ítem); `peligro`: en rojo. */
export type Opcion = { a: Accion; confirmar?: boolean; peligro?: boolean };

/**
 * Lo que se puede hacer con el orden a mano desde el menú (el celular y el teclado no arrastran):
 * subir y bajar un lugar si hay adónde, y volver al orden por defecto si hay algo puesto a mano.
 */
export type LugarMenu = { sube: boolean; baja: boolean; defecto: boolean; prioridad?: boolean };

/** Subir / Bajar / Orden por defecto siguen con "Activas" prendido (lo caliente sale de su carpeta, el resto se acomoda igual); `prioridad` lo apaga o prende. */
const delOrden = (l?: LugarMenu): Opcion[] => [
  ...(l?.sube ? [{ a: "subir" } as const] : []),
  ...(l?.baja ? [{ a: "bajar" } as const] : []),
  ...(l?.defecto ? [{ a: "defecto" } as const] : []),
  ...(l ? [{ a: "prioridad" } as const] : []),
];

/**
 * Un worker: renombrar y copiar el id siempre; Settle si tiene uno propio
 * (`settleWorker`); Parar si corre; Seguir con otro modelo si ya terminó (#1791); Borrar (`pa --archivar`) si terminó; y
 * Descartar si además dejó una rama con commits (confirma, como en Ramas).
 */
export function accionesWorker(h: Pick<Hilo, "rama" | "commits">, estado: Estado, settle: boolean): Opcion[] {
  const fin = cerrable(estado) && !cerrado(estado);
  return [
    { a: "renombrar" },
    ...(settle ? [{ a: "settle" } as const] : []),
    ...(estado === "trabajando" || estado === "colgado" ? [{ a: "parar" } as const] : []),
    ...(seguibleWorker(estado) ? [{ a: "seguir" } as const] : []),
    { a: "copiar" },
    ...(fin ? [{ a: "borrar" } as const] : []),
    ...(fin && h.rama && h.commits > 0 ? [{ a: "descartar", confirmar: true, peligro: true } as const] : []),
  ];
}

/**
 * Un líder: renombrar, moverlo de carpeta, fijarlo arriba (o soltarlo, con `anclado`) y copiar el id siempre; Settle si
 * está quieto (`settleDe`: confirma si deja ramas sin integrar o si es de la app, que además se cierra). Seguir con otro modelo si no
 * está respondiendo (#1791). Parar y Borrar sólo a uno de la app: a uno de la terminal no se le escribe. Borrar
 * lo corta si responde y lo saca de la lista: siempre confirma.
 */
export function accionesLider(l: Pick<Lider, "origen" | "ocupado">, settle: number | null, lugar?: LugarMenu, anclado = false): Opcion[] {
  const app = l.origen === "app";
  return [
    { a: "renombrar" },
    { a: "mover" },
    { a: anclado ? "soltar" : "anclar" },
    ...delOrden(lugar),
    ...(settle !== null ? [{ a: "settle", confirmar: settle > 0 || app } as const] : []),
    ...(app && l.ocupado ? [{ a: "parar" } as const] : []),
    ...(seguibleLider(l) ? [{ a: "seguir" } as const] : []),
    { a: "copiar" },
    ...(app ? [{ a: "borrar", confirmar: true, peligro: true } as const] : []),
  ];
}

/**
 * Una carpeta: un líder nuevo que ya nace en ella, esconder (o volver a mostrar) sus workers terminados, limpiar sus chats viejos y su lugar en el orden.
 * `borrar`: «Borrar proyecto…» (también sólo un proyecto con registro). `logo` (sólo si es un proyecto con registro: no el home ni «otras»): renombrarlo, cambiar el logo a mano y, si ya tiene uno elegido, volver al automático.
 */
export const accionesCarpeta = (oculta: boolean, lugar?: LugarMenu, logo?: { propio: boolean }, borrar?: boolean): Opcion[] => [
  { a: "nueva" },
  { a: oculta ? "mostrar" : "ocultar" },
  { a: "limpiar" },
  ...delOrden(lugar),
  ...(logo ? [{ a: "renombrar" } as const, { a: "logo" } as const, ...(logo.propio ? [{ a: "logoQuitar" } as const] : [])] : []),
  // «Borrar proyecto…» abre un diálogo propio (sin doble clic): es lo último del menú y no depende de poder elegir un logo.
  ...(borrar ? [{ a: "borrarProyecto", peligro: true } as const] : []),
];

/** Filtra los ítems del menú sólo cuando el buscador está activo (`conBuscador`), conservando siempre los `fijo`. */
export function filtrarItemsMenu<T extends { fijo?: boolean; texto: string }>(items: readonly T[], filtro: string, conBuscador: boolean): T[] {
  if (!conBuscador) return [...items];
  const q = filtro.trim().toLowerCase();
  return q ? items.filter((it) => it.fijo || it.texto.toLowerCase().includes(q)) : [...items];
}
