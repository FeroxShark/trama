// La lógica pura del formulario de máquinas (Maquinas.tsx): el estado, cómo se arma desde lo que hay en maquinas.json, qué se
// valida (con claves de i18n), y cómo se suma o quita un equipo de la tailnet. Sin React ni Node: la prueba tests/maquinas-logica.test.ts.
// El main vuelve a validar todo con el parser (electron/maquinas-escribir.ts); esto sólo evita mandar lo que ya se sabe que no vale.
import type { EntradaMaquinas, VistaMaquinas } from "../../electron/maquinas-escribir";
import type { Equipo } from "../../electron/maquinas-equipos";
import type { ClaveSola } from "../i18n";

/** Los colores que se ofrecen para esta máquina (`color` de maquinas.json, `#rrggbb`); `clave` es su nombre en la interfaz. */
export const COLORES = [
  { id: "ambar", hex: "#d9a441", clave: "maq.cAmbar" },
  { id: "verde", hex: "#5fa776", clave: "maq.cVerde" },
  { id: "celeste", hex: "#5fa3c9", clave: "maq.cCeleste" },
  { id: "violeta", hex: "#9079c2", clave: "maq.cVioleta" },
  { id: "coral", hex: "#d9725c", clave: "maq.cCoral" },
  { id: "gris", hex: "#8a8f98", clave: "maq.cGris" },
] as const satisfies readonly { id: string; hex: string; clave: ClaveSola }[];

/** Una máquina de la lista. `key` es sólo para React (no va al archivo); `prender` se conserva tal como llegó. */
export type Fila = { key: string; id: string; nombre: string; url: string; prender?: string };
export type Form = { esta: string; nombre: string; color: string; filas: Fila[]; idTocado: boolean };

const ID = /^[a-z][a-z0-9-]{0,15}$/;
const URL_MOTOR = /^https?:\/\/[^/\s@]+$/;

/** Un id válido a partir de un nombre: igual que `idDe` de electron/maquinas-config.ts (lo compara tests/maquinas-logica.test.ts). */
export function idDe(nombre: string): string {
  const s = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16)
    .replace(/-+$/, "");
  if (!s) return "maquina";
  return /^[a-z]/.test(s) ? s : `m${s}`.slice(0, 16).replace(/-+$/, "");
}

let n = 0;
const nuevaKey = () => `f${++n}`;

/** Un id sin repetir entre `usados` (agrega -2, -3…). */
function idLibre(base: string, usados: ReadonlySet<string>): string {
  if (!usados.has(base)) return base;
  for (let i = 2; ; i++) {
    const sufijo = `-${i}`;
    const c = `${base.slice(0, 16 - sufijo.length)}${sufijo}`;
    if (!usados.has(c)) return c;
  }
}

/** Lo que hay en maquinas.json (o lo sugerido para el primer arranque) como estado editable. */
export function desdeVista(v: VistaMaquinas): Form {
  return {
    esta: v.esta,
    nombre: v.nombre ?? "",
    color: v.color ?? COLORES[0].hex,
    idTocado: !v.nueva,
    filas: v.maquinas.map((m) => ({ key: nuevaKey(), id: m.id, nombre: m.nombre, url: m.url, ...(m.prender ? { prender: m.prender } : {}) })),
  };
}

/** Lo que se manda al main: la forma del archivo. Un nombre vacío de una máquina queda con su id (como el parser). */
export function aEntrada(f: Form): EntradaMaquinas {
  return {
    esta: f.esta,
    nombre: f.nombre.trim(),
    color: f.color,
    maquinas: f.filas.map((r) => ({ id: r.id, nombre: r.nombre.trim() || r.id, url: r.url.trim(), ...(r.prender ? { prender: r.prender } : {}) })),
  };
}

/** Lo que está mal, con la clave de su texto. `esta` y `filas[key]` son null cuando está bien. */
export type Errores = { nombre: ClaveSola | null; esta: ClaveSola | null; filas: Record<string, ClaveSola | null>; hay: boolean };

export function validar(f: Form): Errores {
  const ids = new Set<string>([f.esta]);
  const filas: Record<string, ClaveSola | null> = {};
  let hay = false;
  const nombre: ClaveSola | null = f.nombre.trim() ? null : "maq.errNombre";
  const esta: ClaveSola | null = ID.test(f.esta) ? null : "maq.errId";
  for (const r of f.filas) {
    let e: ClaveSola | null = null;
    if (!ID.test(r.id) || ids.has(r.id)) e = "maq.errId";
    else if (!URL_MOTOR.test(r.url.trim()) || r.url.trim().length > 200) e = "maq.errDireccion";
    ids.add(r.id);
    filas[r.key] = e;
    if (e) hay = true;
  }
  return { nombre, esta, filas, hay: hay || nombre !== null || esta !== null };
}

/** El primer error del formulario, para mostrarlo en una línea (la bienvenida). */
export function primerError(e: Errores): ClaveSola | null {
  return e.nombre ?? e.esta ?? Object.values(e.filas).find((x) => x !== null) ?? null;
}

/** Cambia el nombre de esta máquina y, si no se tocó el id, lo sigue. */
export function conNombre(f: Form, nombre: string): Form {
  return { ...f, nombre, esta: f.idTocado ? f.esta : idDe(nombre) };
}

/** Un equipo de la tailnet está en la lista si su dirección ya está (la misma URL de motor). */
export const estaEnLista = (f: Form, e: Equipo): boolean => e.url !== null && f.filas.some((r) => r.url.trim() === e.url);

/** Suma el equipo a la lista, o lo quita si ya estaba. Sin URL no se puede (no tiene IP de tailnet). */
export function alternarEquipo(f: Form, e: Equipo): Form {
  if (e.url === null) return f;
  if (estaEnLista(f, e)) return { ...f, filas: f.filas.filter((r) => r.url.trim() !== e.url) };
  const usados = new Set<string>([f.esta, ...f.filas.map((r) => r.id)]);
  return { ...f, filas: [...f.filas, { key: nuevaKey(), id: idLibre(e.id, usados), nombre: e.nombre, url: e.url }] };
}

/** Una fila en blanco para cargar una máquina a mano (su dirección se escribe). */
export function agregarFila(f: Form): Form {
  return { ...f, filas: [...f.filas, { key: nuevaKey(), id: "", nombre: "", url: "http://" }] };
}

export function quitarFila(f: Form, key: string): Form {
  return { ...f, filas: f.filas.filter((r) => r.key !== key) };
}

export function cambiarFila(f: Form, key: string, cambio: Partial<Omit<Fila, "key">>): Form {
  return { ...f, filas: f.filas.map((r) => (r.key === key ? { ...r, ...cambio } : r)) };
}
