// El historial de los pedidos de sudo que ve la persona (Ajustes > General y la tarjeta del pedido): las últimas líneas de la auditoría en
// disco (`auditorEnDisco`, sudo-pedidos.ts), leídas de atrás y sólo con los campos que se muestran, y cuántas contraseñas fallaron en
// las últimas 24 h. También entran ahí las que fallan al actualizar Trama desde el celular (`COMANDO_CELULAR`).
import { chmodSync, closeSync, fstatSync, openSync, readSync } from "node:fs";
import path from "node:path";
import { estadoHilos } from "./rutas.ts";

export const rutaAuditoria = (): string => path.join(estadoHilos(), "sudo-auditoria.jsonl");

/** Deja la auditoría sólo para su dueño (lleva los comandos enteros): `mode` no cambia el de un archivo que ya estaba, creado por una Trama de antes. */
export function cerrarAuditoria(ruta = rutaAuditoria()): void {
  try {
    chmodSync(ruta, 0o600);
  } catch {
    // no está, o no es nuestra
  }
}

export type EstadoSudo = "ejecutado" | "rechazado" | "vencido" | "clave_incorrecta" | "clave_rechazada" | "sin_respuesta";
export type RegistroSudoVista = {
  id: string;
  /** Quién lo pidió; `null` en lo anotado antes de que se comprobara. */
  origen: { comprobado: boolean; nombre: string; proyecto: string } | null;
  maquina: string;
  /** El que corrió (o el pedido, si no corrió nada). */
  comando: string;
  editado: boolean;
  estado: EstadoSudo;
  codigo: number | null;
  /** Milisegundos. */
  ts: number;
};
/** `trabado`: sudo no aceptó la contraseña del usuario y hay que destrabarlo a mano (clave-pc.ts). */
export type HistorialSudo = { encendido: boolean; registros: RegistroSudoVista[]; fallidas: number; trabado?: boolean };

/** El «comando» de una contraseña que falló al actualizar desde el celular: no es de sudo, la ventana lo pone en palabras. */
export const COMANDO_CELULAR = "trama:actualizar";
export const MAX_HISTORIAL = 50;
export const FALLIDAS_MS = 24 * 60 * 60_000;
/** Lo que se lee del final del archivo: la auditoría no se recorta nunca y puede crecer. */
const COLA_BYTES = 512 * 1024;

const ESTADOS: readonly string[] = ["ejecutado", "rechazado", "vencido", "clave_incorrecta", "clave_rechazada", "sin_respuesta"] satisfies EstadoSudo[];
const corto = (x: unknown, n: number) => (typeof x === "string" ? x.slice(0, n) : "");

/** Una línea de la auditoría como se muestra, o `null` si está rota. Campo por campo: nada que no esté acá sale hacia la ventana. */
export function registroVista(linea: string): RegistroSudoVista | null {
  let r: Record<string, unknown>;
  try {
    r = JSON.parse(linea) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!r || typeof r !== "object" || typeof r.ts !== "number" || !Number.isFinite(r.ts) || !ESTADOS.includes(r.estado as string)) return null;
  const o = r.origen as Record<string, unknown> | undefined;
  return {
    id: corto(r.id, 60),
    origen: o && typeof o === "object" ? { comprobado: o.comprobado === true, nombre: corto(o.nombre, 80), proyecto: corto(o.proyecto, 80) } : null,
    maquina: corto(r.maquina, 80),
    comando: corto(r.comandoFinal, 4000) || corto(r.comandoPedido, 4000),
    editado: r.editado === true,
    estado: r.estado as EstadoSudo,
    codigo: typeof r.codigo === "number" ? r.codigo : null,
    ts: r.ts,
  };
}

function colaDe(ruta: string): string[] {
  let fd: number;
  try {
    fd = openSync(ruta, "r");
  } catch {
    return [];
  }
  try {
    const total = fstatSync(fd).size;
    const desde = Math.max(0, total - COLA_BYTES);
    const b = Buffer.alloc(total - desde);
    const n = readSync(fd, b, 0, b.length, desde);
    const lineas = b.toString("utf8", 0, n).split("\n");
    // Empezando por el medio, la primera viene cortada.
    if (desde > 0) lineas.shift();
    return lineas.filter(Boolean);
  } catch {
    return [];
  } finally {
    closeSync(fd);
  }
}

/** Lo último primero. `fallidas` cuenta todas las de las últimas 24 h, también las que no entran en la lista. */
export function leerHistorialSudo(encendido: boolean, { ruta = rutaAuditoria(), ahora = Date.now() }: { ruta?: string; ahora?: number } = {}): HistorialSudo {
  const todos = colaDe(ruta).flatMap((l) => registroVista(l) ?? []);
  return {
    encendido,
    registros: todos.slice(-MAX_HISTORIAL).reverse(),
    fallidas: todos.filter((r) => r.estado === "clave_incorrecta" && ahora - r.ts < FALLIDAS_MS).length,
  };
}
