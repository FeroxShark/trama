// En qué anda cada chat de Privado, para el candado de la barra: trabajando, esperando a la persona o terminado.
// Sólo identificadores y banderas, nunca texto del chat; vive en memoria. La barra le pasa los eventos de la bóveda
// (su vista no está montada siempre) y la vista abierta avisa cuál chat se está mirando.
import { useSyncExternalStore } from "react";
import type { EventoPrivado } from "./tipos.ts";

export type EstadoActividad = "espera" | "trabajando" | "termino";
type Chat = { enCurso: boolean; pedidos: ReadonlySet<string>; consulta: boolean; termino: boolean };

const QUIETO: Chat = { enCurso: false, pedidos: new Set(), consulta: false, termino: false };
let chats: ReadonlyMap<string, Chat> = new Map();
const oyentes = new Set<() => void>();

function poner(siguiente: ReadonlyMap<string, Chat>): void {
  chats = siguiente;
  for (const fn of [...oyentes]) fn();
}

function cambiar(id: string, x: Partial<Chat>): void {
  poner(new Map(chats).set(id, { ...(chats.get(id) ?? QUIETO), ...x }));
}

export function anotarActividad(e: EventoPrivado): void {
  if (e.tipo === "turno") {
    const antes = chats.get(e.id) ?? QUIETO;
    // Al terminar el turno no queda nada por contestar.
    cambiar(e.id, e.enCurso
      ? { enCurso: true, termino: false }
      : { enCurso: false, pedidos: new Set(), consulta: false, termino: antes.termino || antes.enCurso });
  } else if (e.tipo === "pedido" || e.tipo === "pedidoFuera") {
    const pedidos = new Set(chats.get(e.id)?.pedidos);
    if (e.tipo === "pedido") pedidos.add(e.pedido.id);
    else if (!pedidos.delete(e.pedido)) return;
    cambiar(e.id, { pedidos });
  } else if (e.tipo === "consulta") {
    cambiar(e.id, { consulta: e.consulta.estado === "pendiente" });
  } else if (e.tipo === "bloqueada") {
    // Bloquear corta lo que estaba en curso; que algo haya terminado sin verse se sigue sabiendo.
    poner(new Map([...chats].filter(([, c]) => c.termino).map(([id]) => [id, { ...QUIETO, termino: true }])));
  }
}

/** La persona está mirando ese chat: su «terminó» ya se vio. */
export function chatVisto(id: string): void {
  if (chats.get(id)?.termino) cambiar(id, { termino: false });
}

/** Deja todo en cero (tests). */
export function vaciarActividad(): void {
  if (chats.size) poner(new Map());
}

const de = (c: Chat): EstadoActividad | null =>
  c.pedidos.size > 0 || c.consulta ? "espera" : c.enCurso ? "trabajando" : c.termino ? "termino" : null;

export function actividadDeChat(id: string): EstadoActividad | null {
  return de(chats.get(id) ?? QUIETO);
}

/** Lo más urgente entre todos los chats (o todos menos `salvo`): que te esperen gana, después que alguno trabaje. */
export function actividadGeneral(salvo?: string): EstadoActividad | null {
  const hay = new Set([...chats].filter(([id]) => id !== salvo).map(([, c]) => de(c)));
  return (["espera", "trabajando", "termino"] as const).find((e) => hay.has(e)) ?? null;
}

export function chatsEnCurso(): string[] {
  return [...chats].filter(([, c]) => c.enCurso).map(([id]) => id);
}

export function suscribirActividad(fn: () => void): () => void {
  oyentes.add(fn);
  return () => {
    oyentes.delete(fn);
  };
}

/** Redibuja con cada cambio; lo que se muestra se lee con `actividadDeChat` y `actividadGeneral`. */
export function useActividad(): ReadonlyMap<string, unknown> {
  return useSyncExternalStore(suscribirActividad, () => chats, () => chats);
}

export const CLAVE_ACTIVIDAD = {
  espera: "privado.estado.espera",
  trabajando: "privado.estado.trabajando",
  termino: "privado.estado.termino",
} as const;
