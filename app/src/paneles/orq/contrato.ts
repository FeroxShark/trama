// El único lugar de donde esta pantalla toma lo del motor: tipos, funciones del borrador y el canal.
import { MODO } from "../../modo";
import { main } from "../../puente";
import type { CambioReglas, EstadoOrquestacion, ReglaLider } from "../../../electron/reglas-lider-tipos";
import { muestraOrquestacion } from "./muestra-orquestacion";
import * as borrador from "../modelos-borrador";
import type { Borrador, Eleccion, Tipo } from "../modelos-borrador";

export type { CambioReglas, EstadoOrquestacion, ReglaLider, SeñalOrquestacion } from "../../../electron/reglas-lider-tipos";
export { fijarModeloTarea, orqVista, ponerAyudantesOrq, ponerCuandoOrq, ponerEstiloOrq, ponerModoOrq, soltarModeloTarea } from "../modelos-borrador";

export type CanalOrquestacion = {
  estado(): Promise<EstadoOrquestacion>;
  guardarReglas(cambio: CambioReglas, base?: ReglaLider[]): Promise<EstadoOrquestacion>;
  alCambiar?(fn: () => void): () => void;
};

let falso: CanalOrquestacion | null = null;
/** Con datos de ejemplo, la muestra. Si no, el puente (`window.hilos.orquestacion`); null si la ventana es de una versión que no lo trae. */
export function canalOrquestacion(): CanalOrquestacion | null {
  if (MODO.fixtures) return (falso ??= muestraOrquestacion());
  return main?.orquestacion ?? (globalThis as { window?: { trama?: { orquestacion?: CanalOrquestacion } } }).window?.trama?.orquestacion ?? null;
}

// --- Varios modelos por tarea ----------------------------------------------------------------------
// PROVISORIO: el motor (rama 20261229-000803) suma `alternarModeloTarea` y `opcionesDeTarea` a `modelos-borrador.ts`. Mientras no estén,
// valen estos reemplazos; si están, mandan ellas. AL JUNTAR: borrar este bloque y sumar las dos al `export { … } from "../modelos-borrador"`.
export type EleccionMarcada = Eleccion & { fijo?: boolean; opciones?: Eleccion[] };
type DelMotor = {
  alternarModeloTarea?: (b: Borrador, tipo: Tipo, eleccion: Eleccion) => Borrador;
  opcionesDeTarea?: (b: Borrador, tipo: Tipo) => Eleccion[];
};
const motor = borrador as unknown as Record<string, unknown> as DelMotor;
const limpia = ({ modelo, effort }: Eleccion): Eleccion => (effort ? { modelo, effort } : { modelo });

function opcionesProvisorias(b: Borrador, tipo: Tipo): Eleccion[] {
  const w = b.workers[tipo] as EleccionMarcada | undefined;
  return w?.fijo ? (w.opciones ?? [w]).map(limpia) : [];
}

function alternarProvisorio(b: Borrador, tipo: Tipo, eleccion: Eleccion): Borrador {
  const antes = opcionesProvisorias(b, tipo);
  const sin = antes.filter((o) => o.modelo !== eleccion.modelo);
  const ahora = sin.length < antes.length ? sin : [...antes, limpia(eleccion)].slice(0, 6);
  if (!ahora.length) return borrador.soltarModeloTarea(b, tipo);
  const w: EleccionMarcada = { ...ahora[0]!, fijo: true, ...(ahora.length > 1 ? { opciones: ahora } : {}) };
  return { ...b, workers: { ...b.workers, [tipo]: w } };
}

/** Los modelos entre los que la persona dejó elegir a Trama en esa tarea (vacío: no eligió ninguno). */
export const opcionesDeTarea = (b: Borrador, tipo: Tipo): Eleccion[] => (motor.opcionesDeTarea ?? opcionesProvisorias)(b, tipo);
/** Suma o saca un modelo de las opciones de esa tarea. */
export const alternarModeloTarea = (b: Borrador, tipo: Tipo, eleccion: Eleccion): Borrador => (motor.alternarModeloTarea ?? alternarProvisorio)(b, tipo, eleccion);
