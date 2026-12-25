// De dónde sale el tablero: del main (`vista.json` y el CLI `tablero`, electron/tablero.ts) o, en
// bench y capturas, del tablero inventado. Guarda la última lectura buena: al volver a abrir la
// pestaña se pinta al toque y se refresca atrás.
import { tableroEstado } from "./fixtures-estado";
import { MODO } from "../modo";
import { t } from "../i18n";
import { main, mensaje } from "../puente";
import { conDejados, conFotosViejas, conIdeasViejas, tableroFijo } from "./fixtures-tablero";
import { tableroReal } from "./fixtures-real";
import { ErrorTablero, validar, yaEstaba, type Abierta, type ItemId, type Tablero, type YaEstaba } from "./tablero";
import type { RespuestaCli } from "../../electron/tablero";
import { preguntasEsperan } from "../../electron/tablero-cuenta.ts";

export interface FuenteTablero {
  leer(): Promise<Tablero>;
  /** La última lectura buena, si hubo alguna. */
  guardado(): Tablero | null;
  /** El CLI reescribió la vista (alguien cargó, movió o cerró algo). */
  alCambiar(fn: () => void): () => void;
  /** `tablero mover <id> --columna <columna>`. Todas rechazan con lo que dijo el CLI. */
  mover(id: ItemId, columna: Abierta): Promise<void>;
  /** `tablero cerrar <id>`. */
  cerrar(id: ItemId): Promise<void>;
  /** `tablero tirar <id>`. */
  tirar(id: ItemId): Promise<void>;
  /** `tablero tildar <id> <n…>` (`--no` con `hecho: false`): renglones de una prueba; con todos tildados el CLI cierra el item. */
  tildar(id: ItemId, numeros: number[], hecho: boolean): Promise<void>;
  /** `tablero mover <id> --hasta <fecha>` (`mañana`, `+3d`, `+1s`, `AAAA-MM-DD`). */
  posponer(id: ItemId, hasta: string): Promise<void>;
  /** `tablero agregar "<texto>" [--proyecto P]`: a bandeja. Si eso mismo ya estaba no lo repite, y devuelve cuál es. */
  agregar(texto: string, proyecto: string | null, maquina?: string): Promise<YaEstaba | null>;
  /** `tablero responder <id> …`: guarda la respuesta en el item (no lo cierra ni lo mueve); `null` la borra. */
  responder(id: ItemId, r: RespuestaCli): Promise<void>;
  /** Cuántos items esperan al usuario sin respuesta (para el número del pie): barato, sin traer el tablero entero. */
  esperan(): Promise<number | null>;
}

let ultimo: Tablero | null = null;

const esperanDe = (t: Tablero) => preguntasEsperan(t.columnas["espera-dueno"]);

const mirado = (crudo: unknown): Tablero => {
  try {
    return (ultimo = validar(crudo));
  } catch (e) {
    throw e instanceof ErrorTablero ? new Error(t("tablero.errorForma")) : e;
  }
};

/** Lo que rechaza el main, con su mensaje pelado (y traducido si es una clave). */
const limpio = <T>(p: Promise<T>): Promise<T> =>
  p.catch((e) => {
    throw new Error(mensaje(e));
  });

const conMain = (m: NonNullable<typeof main>): FuenteTablero => ({
  leer: () => limpio(m.tablero.leer()).then(mirado),
  guardado: () => ultimo,
  alCambiar: (fn) => m.tablero.alCambiar(fn),
  mover: (id, columna) => limpio(m.tablero.mover(id, columna)),
  cerrar: (id) => limpio(m.tablero.cerrar(id)),
  tirar: (id) => limpio(m.tablero.tirar(id)),
  tildar: (id, numeros, hecho) => limpio(m.tablero.tildar(id, numeros, hecho)),
  posponer: (id, hasta) => limpio(m.tablero.posponer(id, hasta)),
  agregar: (texto, proyecto, maquina) => limpio(m.tablero.agregar(texto, proyecto, maquina)).then((r) => yaEstaba(r, maquina)),
  responder: (id, r) => limpio(m.tablero.responder(id, r)).then(() => {}),
  esperan: () => limpio(m.tablero.esperan()).then((n) => (typeof n === "number" ? n : null)),
});

/** El inventado: se lee siempre igual y las acciones no hacen nada (o fallan, con `HILOS_FALLA=tablero`). */
const fija: FuenteTablero = (() => {
  const ahora = Date.now();
  // Con los pendientes de muestra sólo en las capturas del tablero nuevo: el resto no cambia (ni el número del pie).
  const conPendientes = !!MODO.captura?.startsWith("tablero-nuevo") || MODO.captura === "acople-tablero" || MODO.captura === "lista-celular" || MODO.captura === "acople-app-tira" || (MODO.captura === "mision" && MODO.variante !== "vacio");
  // Con items de otra máquina y una caída sólo en `tablero-maquinas`.
  const conMaquinas = MODO.captura === "tablero-maquinas";
  const accion = async () => {
    if (MODO.falla === "tablero") throw new Error("tablero: no pude escribir items.jsonl");
  };
  // Sin tablero todavía (`tablero-vacio`): la vista no existe, como en una instalación nueva.
  const sinVista = MODO.captura === "tablero-vacio";
  return {
    leer: async () => mirado(MODO.real ? tableroReal(ahora) : sinVista ? { version: 1, vista: null, hecho: [], proyectos: [], pospuestosLista: [], aviso: null } : MODO.captura === "lider-estado" ? tableroEstado(tableroFijo(ahora, false, false), ahora, MODO.variante) : MODO.captura === "mision" && MODO.variante?.startsWith("foto") ? conFotosViejas(tableroFijo(ahora, conPendientes, conMaquinas), ahora, MODO.variante) : MODO.captura === "lider-tablero-dejado" || (MODO.captura === "tablero-nuevo-proyecto" && MODO.variante?.startsWith("foto")) ? conDejados(tableroFijo(ahora, conPendientes, conMaquinas), ahora, MODO.variante ?? undefined) : MODO.captura === "tablero-nuevo-repasar" ? conIdeasViejas(tableroFijo(ahora, conPendientes), ahora, MODO.variante ?? undefined) : tableroFijo(ahora, conPendientes, conMaquinas)),
    guardado: () => ultimo,
    alCambiar: () => () => {},
    mover: accion,
    cerrar: accion,
    tirar: accion,
    tildar: accion,
    posponer: accion,
    // Lo que se anote en una captura «ya estaba»: es la que está arriba de Bandeja.
    agregar: () => accion().then(() => ({ id: 1, hecho: false })),
    responder: accion,
    // `HILOS_VARIANTE=pie-130`: un número de tres cifras en el pie.
    esperan: async () => (MODO.real ? esperanDe(validar(tableroReal(ahora))) : MODO.variante?.includes("pie-130") ? 130 : conPendientes ? esperanDe(validar(tableroFijo(ahora, true))) : 0),
  };
})();

export const fuenteTablero: FuenteTablero = MODO.fixtures || !main ? fija : conMain(main);
