// El estado del Recorrido en la ventana: si está abierto, qué se vio en este dispositivo, los detalles ya leídos y lo que falló al
// salir. Vive fuera de React: la barra (Entrada), la pantalla (Pantalla) y Ajustes miran lo mismo. Va en el arranque: no importa
// la pantalla.
import { useSyncExternalStore } from "react";
import type { Lider } from "../datos/contrato";
import type { Detalle } from "./datos";

const CLAVE_VISTOS = "trama.recorrido.vistos";
const CLAVE_SOLA = "trama.recorrido.sola";
const CLAVE_DESDE = "trama.recorrido.desde";
const RECORDADOS = 300;

export type EstadoRecorrido = {
  abierto: boolean;
  /** Se abrió alguna vez desde que arrancó: al volver, la tarjeta dice «Estás al día» y deja verlo de nuevo. */
  recorrido: boolean;
  /** session_id → hasta cuándo se vio (epoch ms). */
  vistos: Readonly<Record<string, number>>;
  /** Desde cuándo se cuenta en este dispositivo (epoch ms): lo anterior no es nuevo, salvo lo que espera respuesta. */
  desde: number;
  /** Los chats de este recorrido: siguen en él aunque ya estén vistos. */
  enSesion: ReadonlySet<string>;
  detalles: ReadonlyMap<string, Detalle>;
  /** Lo contestado en este recorrido (para «Ver de nuevo»). */
  dichos: Readonly<Record<string, string>>;
  /** A qué chat no le llegó lo último que se le mandó (su nombre); `null`: todo salió. */
  fallo: string | null;
  /** Se abre sola en la computadora (Ajustes). */
  sola: boolean;
};

const leer = (clave: string): string | null => {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
};
const guardar = (clave: string, valor: string) => {
  try {
    localStorage.setItem(clave, valor);
  } catch {
    // Sin almacenamiento (modo privado del navegador) se recuerda hasta cerrar.
  }
};
function vistosGuardados(): Record<string, number> {
  try {
    const x: unknown = JSON.parse(leer(CLAVE_VISTOS) ?? "{}");
    return x && typeof x === "object" ? Object.fromEntries(Object.entries(x).filter((e): e is [string, number] => typeof e[1] === "number")) : {};
  } catch {
    return {};
  }
}

/** La marca de la primera vez: se pone al estrenar el Recorrido en este dispositivo (sin almacenamiento, vale hasta cerrar). */
function desdeGuardado(): number {
  const n = Number(leer(CLAVE_DESDE));
  if (n > 0) return n;
  const ahora = Date.now();
  guardar(CLAVE_DESDE, String(ahora));
  return ahora;
}

let actual: EstadoRecorrido = { abierto: false, recorrido: false, vistos: vistosGuardados(), desde: desdeGuardado(), enSesion: new Set(), detalles: new Map(), dichos: {}, fallo: null, sola: leer(CLAVE_SOLA) !== "0" };
const oyentes = new Set<() => void>();
function poner(p: Partial<EstadoRecorrido>) {
  actual = { ...actual, ...p };
  for (const f of oyentes) f();
}
export const estadoRecorrido = () => actual;
const suscribir = (f: () => void) => {
  oyentes.add(f);
  return () => void oyentes.delete(f);
};
export const useRecorridoEstado = () => useSyncExternalStore(suscribir, estadoRecorrido, estadoRecorrido);

/** Se abre con lo nuevo; sin nada nuevo, con lo del último (verlo de nuevo). */
export function abrirRecorrido(nuevos: readonly string[]) {
  poner({ abierto: true, recorrido: true, fallo: null, ...(nuevos.length ? { enSesion: new Set(nuevos), dichos: {} } : {}) });
}
export function cerrarRecorrido() {
  if (actual.abierto) poner({ abierto: false });
}

export function marcarVisto(id: string, ts: number) {
  if (ts <= (actual.vistos[id] ?? 0)) return;
  // Lo más viejo se olvida: la lista no crece sin fin. La marca sube hasta lo olvidado, así eso no vuelve como nuevo.
  const orden = Object.entries({ ...actual.vistos, [id]: ts }).sort((a, b) => b[1] - a[1]);
  const vistos = Object.fromEntries(orden.slice(0, RECORDADOS));
  const desde = Math.max(actual.desde, orden[RECORDADOS]?.[1] ?? 0);
  guardar(CLAVE_VISTOS, JSON.stringify(vistos));
  if (desde !== actual.desde) guardar(CLAVE_DESDE, String(desde));
  poner({ vistos, desde });
}
/** No salió: vuelve a contar como sin ver. */
export function desmarcarVisto(id: string) {
  const { [id]: _, ...vistos } = actual.vistos;
  guardar(CLAVE_VISTOS, JSON.stringify(vistos));
  poner({ vistos, enSesion: new Set([...actual.enSesion, id]) });
}

/** Un chat que se abre está visto. */
export function verChat(l: Lider | null | undefined) {
  if (l?.espera && typeof document !== "undefined" && document.visibilityState === "visible") marcarVisto(l.id, l.espera.desde);
}

export const anotarDetalle = (id: string, d: Detalle) => poner({ detalles: new Map(actual.detalles).set(id, d) });
export function olvidarDetalle(id: string) {
  const detalles = new Map(actual.detalles);
  if (detalles.delete(id)) poner({ detalles });
}
export const anotarDicho = (id: string, texto: string | null) => {
  const { [id]: _, ...resto } = actual.dichos;
  poner({ dichos: texto === null ? resto : { ...resto, [id]: texto } });
};
export const anotarFallo = (chat: string | null) => poner({ fallo: chat });
export function ponerSola(sola: boolean) {
  guardar(CLAVE_SOLA, sola ? "1" : "0");
  poner({ sola });
}
