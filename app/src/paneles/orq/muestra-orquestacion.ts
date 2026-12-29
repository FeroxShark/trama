// La orquestación de muestra de las capturas y de los datos de ejemplo: no toca nada de la máquina.
import { MODO } from "../../modo";
import type { CanalOrquestacion, EstadoOrquestacion } from "./contrato";

/** Datos de muestra para las capturas: `…-otra` con una orquestación propia encontrada; `…-reglas` con una regla propia. */
export function muestraOrquestacion(): CanalOrquestacion {
  const oyentes = new Set<() => void>();
  let estado: EstadoOrquestacion = {
    detectada: MODO.variante?.endsWith("-otra")
      ? { hay: true, señales: [{ tipo: "agentes", nombre: "revisor", donde: "global" }, { tipo: "skill", nombre: "mi-equipo", donde: "global" }] }
      : { hay: false, señales: [] },
    reglas: [
      { id: "cache", texto: "Cuidá el cupo: no dejes enfriar la conversación y no releas lo que ya sabés.", textoFabrica: "Cuidá el cupo: no dejes enfriar la conversación y no releas lo que ya sabés.", activa: true, mia: false },
      { id: "avances", texto: "En tareas de varios pasos, escribí una línea corta con cada hallazgo apenas ocurra.", textoFabrica: "En tareas de varios pasos, escribí una línea corta con cada hallazgo apenas ocurra.", activa: true, mia: false },
      { id: "mia-1", titulo: "Probar antes de dar por listo", texto: "No digas que algo quedó listo sin haberlo probado. Si algo falla, decime qué falló.", activa: true, mia: true },
    ],
    soloPc: false,
  };
  return {
    estado: async () => structuredClone(estado),
    guardarReglas: async (c) => {
      const fabrica = estado.reglas.filter((r) => !r.mia).map((r) => {
        const x = c.fabrica?.[r.id];
        return x ? { ...r, activa: x.activa ?? r.activa, texto: x.texto === null ? (r.textoFabrica ?? r.texto) : (x.texto ?? r.texto) } : r;
      });
      estado = { ...estado, reglas: [...fabrica, ...(c.mias?.map((m) => ({ ...m, mia: true })) ?? estado.reglas.filter((r) => r.mia))] };
      oyentes.forEach((fn) => fn());
      return structuredClone(estado);
    },
    alCambiar: (fn) => {
      oyentes.add(fn);
      return () => void oyentes.delete(fn);
    },
  };
}
