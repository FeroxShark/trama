// Qué máquinas hay y cómo están (electron/nucleo.ts `estadoMaquinas`): uno solo para el ícono de las filas y de la
// cabecera y para el aviso de la barra. Con una sola máquina configurada no hay nada que mostrar.
import { useSyncExternalStore } from "react";
import { fuente, type EstadoMaquina, type Maquinas } from "./datos/fuente";
import { t } from "./i18n";
import { maquinasGuardadas, nombreMaquina } from "./maquinas-puras";
import { MODO } from "./modo";
import type { Opcion } from "./hilo/Selector";

/** Las de la última vez (`maquinasGuardadas`). En una captura no se guarda ni se lee nada. */
const CLAVE = "trama.maquinas";
const guardadas = (): Maquinas | null => {
  try {
    return MODO.captura ? null : maquinasGuardadas(localStorage.getItem(CLAVE));
  } catch {
    return null;
  }
};

let estado: Maquinas = guardadas() ?? { esta: { id: "pc", nombre: "PC" }, otras: [] };
let armado = false;
const oyentes = new Set<() => void>();

function poner(m: Maquinas) {
  estado = m;
  try {
    if (!MODO.captura) m.otras.length ? localStorage.setItem(CLAVE, JSON.stringify(m)) : localStorage.removeItem(CLAVE);
  } catch {
    // Sin dónde guardar, la próxima vez los nombres llegan con los datos.
  }
  oyentes.forEach((f) => f());
}

function oir(fn: () => void) {
  if (!armado) {
    armado = true;
    // Si el main avisa antes de que conteste la primera lectura, vale el aviso.
    let avisado = false;
    fuente.alCambiarMaquinas((m) => {
      avisado = true;
      poner(m);
    });
    void fuente.maquinas().then((m) => !avisado && poner(m));
  }
  oyentes.add(fn);
  return () => void oyentes.delete(fn);
}

export const useMaquinas = () => useSyncExternalStore(oir, () => estado);
/** Lo mismo fuera de React (el texto de un aviso). */
export const maquinasAhora = (): Maquinas => estado;

/** Hay más de una máquina configurada: sólo entonces las filas y la cabecera dicen de cuál son. */
export const hayVarias = (m: Maquinas) => m.otras.length > 0;

/** Las otras que no están del todo bien: cada una con su aviso en la barra. */
export const conAviso = (m: Maquinas): { id: string; nombre: string; estado: EstadoMaquina }[] =>
  m.otras.filter((o) => o.estado === "sinConexion" || o.estado === "soloLectura");

export { maquinaDe, nombreMaquina, otraMaquina, puedeMaquina } from "./maquinas-puras";

const ESTADO: Record<EstadoMaquina, "maquina.estadoConectando" | "maquina.estadoLectura" | "maquina.estadoCaida" | null> = {
  conectando: "maquina.estadoConectando",
  conectada: null,
  soloLectura: "maquina.estadoLectura",
  sinConexion: "maquina.estadoCaida",
};

/** Las opciones de un selector de máquina: esta primero; la que no está para recibir algo se ve, con su estado, y no se elige. */
export const opcionesMaquina = (m: Maquinas): Opcion[] => [
  { id: m.esta.id, nombre: nombreMaquina(m, undefined), desc: "" },
  ...m.otras.map((o) => {
    const clave = ESTADO[o.estado];
    return { id: o.id, nombre: nombreMaquina(m, o.id), desc: clave ? t(clave) : "", deshabilitada: clave !== null };
  }),
];
