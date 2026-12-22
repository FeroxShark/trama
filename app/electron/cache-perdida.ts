// Por qué un pedido no encontró la caché y releyó el chat. Sale de lo que pasó en ese pedido (el `usage` de Claude: tokens leídos de la caché
// contra escritos y sin caché) y de lo que cambió desde el anterior, nunca de suponer que fue el último cambio de la persona: si nada de lo
// que se ve lo explica, el motivo es `nose`. Puro: lo prueba tests/cache-perdida.test.ts.
import { ttlDeUso } from "./cache.ts";
import { esClaudeOficial } from "./esfuerzo-extras.ts";
import { tokensDeUso, usoVigente } from "./uso-contexto.ts";

export type MotivoPerdida = "compacto" | "hora" | "minutos" | "modelo" | "esfuerzo" | "nose";
/** `tokens`: los que hubo que releer. `modelo`: el nuevo, si el motivo es el modelo. */
export type PerdidaCache = { motivo: MotivoPerdida; tokens: number; modelo?: string };

/** Debajo de este peso un chat es corto: ni se avisa antes ni se cuenta después. */
export const CHAT_LARGO = 40_000;
/** Lo que tiene que haber releído el pedido para que valga un renglón. */
const RELEIDO_MIN = 20_000;

/**
 * Los modelos de Claude donde cambiar el esfuerzo pierde la caché del chat. Es el único lugar donde se dice.
 * Medido el 2026-12-22 en los transcripts de Claude Code 2.1.301 a 2.1.353: con Opus 5.5 y 5.6, Fable 5.2, Sonnet 5.5 y Haiku 5.5, 36 de 36
 * cambios de esfuerzo la conservaron (cambiar de modelo la perdió 37 de 39 veces). Los de esta lista no aceptan el esfuerzo por mensaje
 * (documentación de la API de Claude, «prompt caching», 2026-11): el nivel va en el pedido y lo ya guardado no sirve.
 * Uno que no está acá, o de otra empresa, no avisa: mejor callar que decir algo falso.
 */
const ESFUERZO_PIERDE_CACHE = ["claude-fable-5", "claude-opus-4-8", "claude-opus-4-7", "claude-opus-4-6", "claude-opus-4-5", "claude-sonnet-5", "claude-sonnet-4-6"] as const;

export const esfuerzoPierdeCache = (modelo: string | null | undefined): boolean => {
  const m = (modelo ?? "").replace(/\[.*$/, "").replace(/-\d{8}$/, "");
  return (ESFUERZO_PIERDE_CACHE as readonly string[]).includes(m);
};

/** Un pedido contestado por el modelo. `ts` en epoch s; `ttl`, el de su escritura en la caché. */
export type PedidoCache = { modelo: string; effort: string | null; ts: number | null; entrada: number; leidos: number; ttl: number | null };

/** El pedido de un mensaje del asistente; `null` si no es de Claude o no trae cuánto leyó. */
export function pedidoCache(modelo: string | null | undefined, effort: string | null | undefined, ts: string | null | undefined, usage: unknown): PedidoCache | null {
  if (!modelo || !esClaudeOficial(modelo) || !usage || typeof usage !== "object") return null;
  const entrada = tokensDeUso(usage);
  const leidos = (usoVigente(usage) as { cache_read_input_tokens?: unknown }).cache_read_input_tokens;
  if (!entrada || typeof leidos !== "number") return null;
  const t = ts ? Date.parse(ts) / 1000 : NaN;
  return { modelo, effort: effort ?? null, ts: Number.isFinite(t) ? t : null, entrada, leidos, ttl: ttlDeUso(usage) };
}

/** ¿`ahora` perdió la caché que dejó `antes`? Con el motivo, o `null` si la aprovechó o el chat era corto. */
export function perdidaDe(antes: PedidoCache, ahora: PedidoCache, compacto: boolean): PerdidaCache | null {
  const tokens = ahora.entrada - ahora.leidos;
  if (antes.entrada < CHAT_LARGO || tokens < RELEIDO_MIN || ahora.leidos >= antes.entrada / 2) return null;
  if (compacto) return { motivo: "compacto", tokens };
  // Vencida ya no servía para nadie: el modelo o el esfuerzo que cambiaron después no costaron nada más.
  const paso = antes.ts !== null && ahora.ts !== null ? ahora.ts - antes.ts : 0;
  if (antes.ttl !== null && paso > antes.ttl) return { motivo: antes.ttl >= 3600 ? "hora" : "minutos", tokens };
  if (antes.modelo !== ahora.modelo) return { motivo: "modelo", tokens, modelo: ahora.modelo };
  if (antes.effort !== null && ahora.effort !== null && antes.effort !== ahora.effort && esfuerzoPierdeCache(ahora.modelo)) return { motivo: "esfuerzo", tokens };
  return { motivo: "nose", tokens };
}

type Linea = { modelo: string | null; effort?: string | null; ts: string | null; usage: unknown; rol: string; marcas: { compacto?: unknown; cambio?: unknown } };

/** Los pedidos de una conversación que perdieron la caché, por su lugar en `lineas`, y el último pedido (con qué modelo y esfuerzo quedó la caché). */
export function perdidasDe(lineas: readonly Linea[]): { perdidas: Map<number, PerdidaCache>; ultimo: PedidoCache | null } {
  const perdidas = new Map<number, PerdidaCache>();
  let antes: PedidoCache | null = null;
  let compacto = false;
  lineas.forEach((m, i) => {
    if (m.marcas.compacto) compacto = true;
    // Otro motor es otra conversación con otra caché: no hay con qué comparar.
    if (m.marcas.cambio) antes = null;
    if (m.rol !== "assistant") return;
    const p = pedidoCache(m.modelo, m.effort, m.ts, m.usage);
    if (!p) return;
    const x = antes && perdidaDe(antes, p, compacto);
    if (x) perdidas.set(i, x);
    // Un pedido que sólo leyó no dice cuánto vive la caché: vale lo último que se supo.
    antes = { ...p, ttl: p.ttl ?? antes?.ttl ?? null, effort: p.effort ?? antes?.effort ?? null };
    compacto = false;
  });
  return { perdidas, ultimo: antes };
}
