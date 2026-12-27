// «Seguir con otro modelo» (#1791, parte 3), la lógica sin React (la prueba tests/seguir-con.test.ts): cuándo se ofrece, qué modelos se
// pueden usar ya y por qué no los demás, cómo se ordena la grilla y a dónde van las flechas. Lo dibuja
// `SeguirCon.tsx`; lo que se hace al elegir lo hace el main (`lider:seguirCon` o `workers:seguirCon`, con el resumen de traspaso).
import type { Estado } from "../datos/contrato.ts";
import type { AvisoVisto } from "./avisos.ts";
import type { EstadoCupo } from "./cupo-modelos.ts";
import { esAvisoSinCupoOpencode } from "./agotados.ts";
import { filtrarLista } from "./selector-lista.ts";

/** Lo mínimo de una opción del selector que hace falta acá (el `Opcion` de Selector.tsx lo cumple). */
export type OpcionSeguir = {
  id: string;
  nombre: string;
  /** Quién hace el modelo, según el catálogo. */
  empresa?: string;
  grupo?: string;
  col?: string;
  colNombre?: string;
  plegado?: boolean;
  deshabilitada?: boolean;
  /** No es un modelo: la fila que rellena una columna vacía del selector. */
  relleno?: boolean;
  /** Su proveedor no está conectado; `conectar` abre Ajustes en esa fila. */
  sinConectar?: boolean;
  conectar?: () => void;
  /** Usa lo que le mandás para entrenar, o no se sabe. */
  datos?: "entrena" | "nosabe";
};

/** Un worker se puede seguir con otro modelo cuando su proceso ya terminó y dejó su puesto y su rama: terminó, pide una decisión o murió. */
export const seguibleWorker = (estado: Estado): boolean => estado === "listo" || estado === "decision" || estado === "murio";

/** Un líder se puede seguir con otro modelo cuando no está respondiendo: lo hablado hasta ahora ya está entero en su transcript. */
export const seguibleLider = (l: { ocupado: boolean }): boolean => !l.ocupado;

/**
 * Los avisos de un turno que cortan por falta de cupo: el límite de uso rechazado (5 h, semana), el error 429 y el «se acabó el uso gratis
 * de OpenCode». Ahí «Seguir con otro modelo» es la salida natural; el resto de los avisos (reintento, compactó…) no lo ofrecen.
 */
export const ofreceSeguir = (a: AvisoVisto): boolean =>
  (a.clase === "limite" && a.rechazado) || (a.clase === "error" && (a.codigo === "rate_limit" || esAvisoSinCupoOpencode(a.texto)));

/**
 * ¿La suscripción de este modelo no tiene sesión? Con lo que dice el estado de cuentas de Ajustes > Cuentas: Gemini va por `agy` (Google AI
 * Pro) y Claude por `claude`. Sólo cuenta como «sin sesión» lo que el CLI dijo claro (`logueado: false` sin error): si no se pudo saber, no.
 */
export function sinSesionDe(modelo: string, cuentas: { claude: { logueado: boolean; error: string | null }; agy: { logueado: boolean; error: string | null } } | null): boolean {
  const c = modelo.startsWith("gemini") ? cuentas?.agy : modelo.startsWith("claude") ? cuentas?.claude : null;
  return !!c && !c.logueado && !c.error;
}

/** Por qué un modelo no está disponible. `aca`: es con el que se venía; `sinDato`: no se sabe cuánto cupo le queda. */
export type Motivo = "aca" | "sinSesion" | "sinPlan" | "sinCupo" | "pocoCupo" | "sinDato";

/** Lo que se sabe de los modelos al abrir la ventana. */
export type DatosSeguir = {
  cupos: ReadonlyMap<string, EstadoCupo>;
  /** El modelo con el que se venía. */
  actual: string | null;
  sinSesion?: ReadonlySet<string>;
  sinPlan?: ReadonlySet<string>;
};

export type FilaSeguir<T extends OpcionSeguir = OpcionSeguir> = { opcion: T; cupo: EstadoCupo | null; /** `null`: disponible. */ motivo: Motivo | null };

/**
 * Disponible es que se puede usar ya: con sesión, con plan y con cupo medido por encima del poco cupo. Otro modelo que gasta del mismo cupo
 * que se está acabando no lo está: su medida incluye ese cupo (Fable tiene su propio límite, pero también gasta la semana de Claude).
 */
export function motivoDe(o: OpcionSeguir, d: DatosSeguir): Motivo | null {
  if (o.id === d.actual) return "aca";
  if (o.sinConectar || d.sinSesion?.has(o.id)) return "sinSesion";
  if (d.sinPlan?.has(o.id)) return "sinPlan";
  const c = d.cupos.get(o.id);
  if (c?.sin) return "sinCupo";
  if (c?.poco) return "pocoCupo";
  return typeof c?.libre === "number" ? null : "sinDato";
}

/** Uno que no se elige ni con «Seguir igual»: el modelo con el que se venía o uno sin sesión. */
export const noElegible = (f: Pick<FilaSeguir, "motivo">): boolean => f.motivo === "aca" || f.motivo === "sinSesion";

const SUFIJO = /\s·\s[^·]+$/;

/**
 * Lo que dice cada caja: el modelo y la empresa, del catálogo. El nombre pierde lo que el menú le suma atrás («· por Google», «· Gratis»),
 * salvo que así dos cajas queden iguales.
 */
export function rotulosSeguir(opciones: readonly OpcionSeguir[]): Map<string, { nombre: string; empresa: string }> {
  const cortos = opciones.map((o) => ({ o, nombre: o.nombre.replace(SUFIJO, ""), empresa: o.empresa ?? o.colNombre ?? o.grupo ?? "" }));
  const veces = new Map<string, number>();
  const clave = (x: { nombre: string; empresa: string }) => `${x.nombre}\n${x.empresa}`;
  for (const x of cortos) veces.set(clave(x), (veces.get(clave(x)) ?? 0) + 1);
  return new Map(cortos.map((x) => [x.o.id, { nombre: veces.get(clave(x))! > 1 ? x.o.nombre : x.nombre, empresa: x.empresa }]));
}

export type FiltroSeguir = "disponibles" | "todos";
export type ListaSeguir<T extends OpcionSeguir = OpcionSeguir> = { filas: FilaSeguir<T>[]; /** Las generaciones anteriores, plegadas por defecto. */ anteriores: FilaSeguir<T>[] };

/** Las cajas de la grilla con ese filtro y esa búsqueda (por modelo o por empresa): primero lo disponible y después el resto, cada parte en el orden del catálogo. */
export function listaSeguir<T extends OpcionSeguir>(opciones: readonly T[], datos: DatosSeguir, filtro: FiltroSeguir, busqueda = ""): ListaSeguir<T> {
  const rotulos = rotulosSeguir(opciones);
  const buscables = opciones.filter((o) => !o.deshabilitada && !o.relleno).map((o) => ({ o, nombre: o.nombre, desc: rotulos.get(o.id)!.empresa }));
  const todas = filtrarLista(buscables, busqueda).map(({ o }): FilaSeguir<T> => ({ opcion: o, cupo: datos.cupos.get(o.id) ?? null, motivo: motivoDe(o, datos) }));
  const orden = [...todas.filter((f) => !f.motivo), ...(filtro === "todos" ? todas.filter((f) => f.motivo) : [])];
  return { filas: orden.filter((f) => !f.opcion.plegado), anteriores: orden.filter((f) => f.opcion.plegado) };
}

/** Cuántos modelos hay en una lista, plegados incluidos. */
export const cuantosSeguir = (l: ListaSeguir): number => l.filas.length + l.anteriores.length;

/** El primer modelo que vuelve a tener cupo y cuándo (epoch s); `null`: no se sabe de ninguno. `renuevan`: cuándo se renueva el de los que tienen poco. A la misma hora, uno que no sea el de ahora. */
export function primeroQueVuelve<T extends OpcionSeguir>(l: ListaSeguir<T>, renuevan: ReadonlyMap<string, number>): { opcion: T; cuando: number } | null {
  let mejor: { opcion: T; cuando: number; aca: boolean } | null = null;
  for (const f of [...l.filas, ...l.anteriores]) {
    if (f.motivo === "sinSesion" || f.motivo === "sinPlan") continue;
    const cuando = f.cupo?.sin ? f.cupo.vuelve : f.cupo?.poco ? (renuevan.get(f.opcion.id) ?? null) : null;
    if (cuando === null) continue;
    const aca = f.motivo === "aca";
    if (!mejor || cuando < mejor.cuando || (cuando === mejor.cuando && mejor.aca && !aca)) mejor = { opcion: f.opcion, cuando, aca };
  }
  return mejor && { opcion: mejor.opcion, cuando: mejor.cuando };
}

/** Al abrir no hay nada marcado: Enter no hace nada hasta que la persona baja con la flecha. */
export const resaltadaInicial = (): number => -1;

/** Un repintado conserva la selección si la búsqueda y el orden de las cajas siguen iguales. */
export const claveResaltada = (filas: readonly FilaSeguir[], busqueda: string): string =>
  JSON.stringify([busqueda, filas.map((f) => f.opcion.id)]);

export type Flecha = "ArrowDown" | "ArrowUp" | "ArrowLeft" | "ArrowRight";

/**
 * A qué caja va la marcada con una flecha. `partes`: cuántas cajas tiene cada grilla, de arriba abajo (la de siempre y, abierta, la de las
 * anteriores), que comparten `columnas`. Sin nada marcado (-1) sólo se entra bajando; subir desde el primer renglón vuelve al buscador (-1).
 */
export function moverSeguir(partes: readonly number[], columnas: number, i: number, tecla: Flecha): number {
  const total = partes.reduce((n, x) => n + x, 0);
  if (i < 0) return tecla === "ArrowDown" && total ? 0 : -1;
  if (tecla === "ArrowLeft") return Math.max(0, i - 1);
  if (tecla === "ArrowRight") return Math.min(total - 1, i + 1);
  // Todos los renglones, uno abajo del otro: dónde empieza cada uno y cuántas cajas tiene.
  const cols = Math.max(1, columnas);
  const renglones: { desde: number; n: number }[] = [];
  let desde = 0;
  for (const n of partes) {
    for (let k = 0; k < n; k += cols) renglones.push({ desde: desde + k, n: Math.min(cols, n - k) });
    desde += n;
  }
  const r = renglones.findIndex((x) => i < x.desde + x.n);
  const a = r + (tecla === "ArrowDown" ? 1 : -1);
  if (a < 0) return -1;
  const destino = renglones[a];
  return destino ? destino.desde + Math.min(i - renglones[r].desde, destino.n - 1) : i;
}
