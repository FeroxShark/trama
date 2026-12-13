// Qué pasa al mandar desde la caja de Privado y al tocar «Compactar». Sin React: la vista pone los efectos.
import { textoConAdjuntos, type AdjuntoPendiente } from "./adjuntos.ts";
import { parsearComandoPrivado } from "./comandos.ts";
import type { Modo } from "./modos.ts";

export type SalidaEnvio = {
  /** Con un turno en marcha, lo que se mande va a la cola. */
  ocupado: () => boolean;
  encolar: (texto: string) => void;
  /** `reponer`: si falla, el texto vuelve a la caja. Lo que no salió de la caja no vuelve a ella. */
  mandar: (texto: string, reponer: boolean) => Promise<void>;
};

export type Envio = SalidaEnvio & {
  conModos: boolean;
  formato: (ruta: string) => string;
  limpiar?: () => void;
  /** `false` si el modo no se pudo cambiar. */
  cambiarModo: (modo: Modo) => Promise<boolean>;
  vaciarTexto: () => void;
  reponerTexto: (texto: string) => void;
  /** Se llama cuando los adjuntos ya salieron con un mensaje. */
  soltarAdjuntos: () => void;
};

export async function despacharPrivado(base: string, adjuntos: readonly AdjuntoPendiente[], e: Envio): Promise<void> {
  const rutas = adjuntos.map((a) => a.ruta);
  const accion = parsearComandoPrivado(base, e.conModos);
  if (accion.tipo === "limpiar" && !rutas.length) {
    e.vaciarTexto();
    e.limpiar?.();
    return;
  }
  let texto = textoConAdjuntos(base, rutas, e.formato);
  if (accion.tipo === "plan") {
    e.vaciarTexto();
    // Sin plan no se manda nada: saldría en el modo anterior.
    if (!await e.cambiarModo("plan")) return e.reponerTexto(base);
    texto = textoConAdjuntos(accion.resto, rutas, e.formato);
  }
  if (!texto.trim()) return;
  e.soltarAdjuntos();
  e.vaciarTexto();
  if (e.ocupado()) return e.encolar(texto);
  await e.mandar(texto, true);
}

/** «Compactar»: manda o encola `/compact` sin tocar el borrador ni los adjuntos. */
export async function compactarPrivado(s: SalidaEnvio): Promise<void> {
  if (s.ocupado()) return s.encolar("/compact");
  await s.mandar("/compact", false);
}

/**
 * Presta el botón «Compactar» de la cabecera al chat a la vista. Los ocultos no registran nada: un `null` suyo
 * borraría lo que puso el que se ve. Devuelve la limpieza del efecto.
 */
export function registrarCompactarDe(
  activo: boolean,
  conModos: boolean,
  registrar: ((fn: (() => void) | null) => void) | undefined,
  disparar: () => void,
): (() => void) | undefined {
  if (!registrar || !activo || !conModos) return undefined;
  registrar(disparar);
  return () => registrar(null);
}
