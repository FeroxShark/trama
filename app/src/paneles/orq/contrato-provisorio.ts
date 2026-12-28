// PROVISORIO: los nombres y firmas del contrato de la pantalla «Modelos» mientras el motor los escribe (`reglas-lider-tipos.ts`,
// el puente `trama.orquestacion` y las funciones nuevas de `modelos-borrador.ts`). Al integrar, `contrato.ts` deja de mirar acá.
import { orquestacionEfectiva, type CuandoOrq, type EstiloOrq, type ModoOrq } from "../../../electron/modelos-tipos";
import { MODO } from "../../modo";
import type { Borrador, Eleccion, Tipo } from "../modelos-borrador";

export type SeñalOrquestacion = { tipo: "agentes" | "skill" | "hook" | "texto"; nombre: string; donde: "global" | "proyecto" };
export type ReglaLider = { id: string; titulo?: string; texto: string; textoFabrica?: string; activa: boolean; mia: boolean };
export type EstadoOrquestacion = { detectada: { hay: boolean; señales: SeñalOrquestacion[] }; reglas: ReglaLider[]; soloPc: boolean };
export type CambioReglas = { fabrica?: Record<string, { activa?: boolean; texto?: string | null }>; mias?: { id: string; titulo: string; texto: string; activa: boolean }[] };

export type CanalOrquestacion = { estado(): Promise<EstadoOrquestacion>; guardarReglas(cambio: CambioReglas): Promise<EstadoOrquestacion> };

// --- Borrador --------------------------------------------------------------------------------------

type OrqExtra = { modo?: ModoOrq; estilo?: EstiloOrq; cuando?: CuandoOrq; cuandoTexto?: string; ayudantes?: number };
const orqDe = (b: Borrador) => b.orquestacion as Borrador["orquestacion"] & OrqExtra;
const conOrq = (b: Borrador, o: OrqExtra): Borrador => ({ ...b, orquestacion: o as Borrador["orquestacion"] });

export function ponerEstiloOrq(b: Borrador, estilo: EstiloOrq): Borrador {
  const { cuando: _, cuandoTexto: __, ayudantes: ___, ...resto } = orqDe(b);
  return conOrq(b, { ...resto, modo: "trama", estilo });
}
export const ponerModoOrq = (b: Borrador, modo: ModoOrq): Borrador => conOrq(b, { ...orqDe(b), modo });
export function ponerCuandoOrq(b: Borrador, cuando: CuandoOrq, texto?: string): Borrador {
  return conOrq(b, { ...orqDe(b), cuando, ...(texto !== undefined ? { cuandoTexto: texto } : {}) });
}
export const ponerAyudantesOrq = (b: Borrador, ayudantes: number): Borrador => conOrq(b, { ...orqDe(b), ayudantes });

export function orqVista(b: Borrador): { modo: ModoOrq; estilo: EstiloOrq; cuando: CuandoOrq; cuandoTexto: string; ayudantes: number; tocado: boolean } {
  const o = orqDe(b);
  const e = orquestacionEfectiva({ modo: o.modo, estilo: o.estilo, cuando: o.cuando, cuando_texto: o.cuandoTexto, ayudantes: o.ayudantes });
  const base = orquestacionEfectiva({ estilo: e.estilo });
  return { modo: e.modo, estilo: e.estilo, cuando: e.cuando, cuandoTexto: e.cuando_texto, ayudantes: e.ayudantes, tocado: e.cuando !== base.cuando || e.ayudantes !== base.ayudantes };
}

/** Una elección por tarea hecha en la pantalla: gana aun con Automático prendido. */
export const fijarModeloTarea = (b: Borrador, tipo: Tipo, eleccion: Eleccion): Borrador => ({ ...b, workers: { ...b.workers, [tipo]: { ...eleccion, fijo: true } } });
export function soltarModeloTarea(b: Borrador, tipo: Tipo): Borrador {
  const { [tipo]: _, ...workers } = b.workers;
  return { ...b, workers };
}

// --- Puente ----------------------------------------------------------------------------------------

/** Datos de muestra para las capturas: `…-otra` con una orquestación propia encontrada; `…-reglas` con una regla propia. */
function muestra(): CanalOrquestacion {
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
      return structuredClone(estado);
    },
  };
}

let falso: CanalOrquestacion | null = null;
export function canalOrquestacion(): CanalOrquestacion | null {
  const real = (globalThis as { window?: { trama?: { orquestacion?: CanalOrquestacion } } }).window?.trama?.orquestacion;
  return real ?? (MODO.fixtures ? (falso ??= muestra()) : null);
}
