// El único lugar de donde esta pantalla toma lo del motor: tipos, funciones del borrador y el canal.
import { MODO } from "../../modo";
import type { CambioReglas, EstadoOrquestacion } from "../../../electron/reglas-lider-tipos";
import { muestraOrquestacion } from "./muestra-orquestacion";

export type { CambioReglas, EstadoOrquestacion, ReglaLider, SeñalOrquestacion } from "../../../electron/reglas-lider-tipos";
export { fijarModeloTarea, orqVista, ponerAyudantesOrq, ponerCuandoOrq, ponerEstiloOrq, ponerModoOrq, soltarModeloTarea } from "../modelos-borrador";

export type CanalOrquestacion = { estado(): Promise<EstadoOrquestacion>; guardarReglas(cambio: CambioReglas): Promise<EstadoOrquestacion> };

let falso: CanalOrquestacion | null = null;
/** Con datos de ejemplo, la muestra. Si no, el puente; null si la ventana es de una versión que no lo trae. */
export function canalOrquestacion(): CanalOrquestacion | null {
  if (MODO.fixtures) return (falso ??= muestraOrquestacion());
  return (globalThis as { window?: { trama?: { orquestacion?: CanalOrquestacion } } }).window?.trama?.orquestacion ?? null;
}
