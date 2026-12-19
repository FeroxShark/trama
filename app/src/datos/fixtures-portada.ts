// La demo pública de la portada de GitHub: la misma historia en la captura y en los cuadros del GIF.
import type { Desglose, FilaCategoria } from "../../electron/contexto-desglose";
import { MODO } from "../modo";
import type { EventoLider, Hilo, Lider, Mensaje, RespuestaHilos, RespuestaLideres, Uso } from "./contrato";

export const portada = MODO.datosFijos && MODO.fixtures && (MODO.captura === "lider" || MODO.captura === "contexto-panel") && MODO.variante?.startsWith("portada-") ? MODO.variante.slice(8) : null;
export const PROYECTOS_PORTADA = ["landing-site", "mobile-app", "billing-api"];
export const SID_PORTADA = "demo-billing";
const MODELO = "claude-sonnet-5-5";
const ahora = Math.floor(Date.now() / 1000);
const titulo = "Add rate limiting to the invoices API";
const trabajando = portada === "compactando" || portada === "siguiente";

function lider(id: string, proyecto: string, nombre: string, actividad: number, extra: Partial<Lider> = {}): Lider {
  return { id, proyecto, nombre, titulo: "Sonnet 5.5", modelo: MODELO, effort: "high", origen: "app", modo: "default", vivo: true, ocupado: false, pid: null, actividad: ahora - actividad, creado: ahora - 3600, cache_ttl_s: 3600, cache_vence: ahora + 1800, inferido: proyecto, ...extra };
}

export const LIDERES_PORTADA: RespuestaLideres = {
  version: 1,
  lideres: [
    lider(SID_PORTADA, "billing-api", titulo, 10, { ocupado: trabajando }),
    ...(portada === "hero" ? [
      lider("demo-landing", "landing-site", "Pricing section for the homepage", 20, { pide: true, espera: { motivo: "pide", desde: (ahora - 20) * 1000 } }),
      lider("demo-mobile", "mobile-app", "Offline mode for the sync queue", 34),
    ] : []),
  ],
};

function worker(id: string, jefe: string, proyecto: string, tarea: string, segundos: number, estado: Hilo["estado"] = "trabajando"): Hilo {
  return { id, proyecto, tarea, modelo: MODELO, effort: "high", origen: "jefe", jefe, jefe_id: jefe, sigue_de: null, estado, en_cola: false, inicio: ahora - segundos, duracion_s: estado === "murio" ? 12 : null, puesto: "1", rama: `pa/${proyecto}/${id}`, commits: 0, decision: null, decision_nada: null, resultado: null, archivado: false, leer: false, cache_ttl_s: null, cache_vence: null, cache_frio: null, cache_modelo: null };
}

export const HILOS_PORTADA: RespuestaHilos = {
  version: 1,
  hilos: [
    ...(portada === "hero" ? [
      worker("demo-footer", "demo-landing", "landing-site", "Rebuild the footer layout", 32),
      worker("demo-e2e", "demo-mobile", "mobile-app", "Write end-to-end tests for offline mode", 29),
      worker("demo-nav", "demo-mobile", "mobile-app", "Upgrade the navigation library", 22, "murio"),
      worker("demo-audit", SID_PORTADA, "billing-api", "Audit the webhook signatures", 28),
    ] : []),
    worker("demo-load", SID_PORTADA, "billing-api", "Load test the invoices endpoint", 39),
  ],
};

export const USO_PORTADA: Uso = { version: 1, ts: ahora, five_hour: { pct: 18, resets_at: ahora + 12000 }, seven_day: { pct: 31, resets_at: ahora + 345600 } };

const nota = [
  "Objective: protect the public API from bursts.",
  "Decisions: token bucket, 100 req/min per API key; answer 429 with Retry-After.",
  "Status: invoices endpoint limited and tested (14 passing).",
  "Next: apply the same limiter to webhooks.",
  "Do not: change the response schema.",
].join("\n");

export function charlaPortada(sid: string): Mensaje[] {
  if (sid !== SID_PORTADA) return [];
  const pedido = (texto: string) => ({ rol: "user" as const, texto, herramientas: [], modelo: null, origen: "human" });
  const respuesta = (texto: string, herramientas: string[]) => ({ rol: "assistant" as const, texto, herramientas, modelo: MODELO });
  const crudos: Omit<Mensaje, "i" | "ts">[] = [
    pedido(titulo),
    respuesta("Invoices are now rate limited: **100 requests per minute** per API key, with a 429 and `Retry-After`. Tests are still missing.", ["Read: src/routes/invoices.ts", "Edit: src/routes/invoices.ts"]),
    pedido("Add tests and wrap up"),
    respuesta(`Tests added and the work is wrapped up: invoices allow **100 requests per minute** per API key, 14 tests pass.\n\n[[nota-compactar]]\n${nota}\n[[/nota-compactar]]`, ["Bash: npm test", "Edit: tests/invoices.test.ts"]),
    pedido("/compact"),
    { ...respuesta("", []), compacto: { auto: false, antes: 148_000 } },
    pedido("Now the same for webhooks"),
    respuesta("Done. Webhooks use the same limiter as invoices: token bucket, **100 req/min** per API key, 429 with `Retry-After`. Response schema unchanged.", ["Edit: src/routes/webhooks.ts", "Bash: npm test"]),
  ];
  const hasta = portada === "inicio" ? 2 : portada === "pruebas" ? 4 : portada === "compactando" ? 5 : portada === "compactado" ? 6 : portada === "siguiente" ? 7 : 8;
  return crudos.slice(0, hasta).map((m, i) => ({ ...m, i, ts: new Date((ahora - 90 + i * 10) * 1000).toISOString() }));
}

export const tokensPortada = portada === "inicio" ? 146_000 : portada === "siguiente" ? 24_000 : portada === "fin" || portada === "hero" ? 29_000 : portada === "compactado" ? 0 : 148_000;

export function actividadPortada(): EventoLider[] {
  if (!trabajando) return [];
  return [
    { tipo: "estado", ocupado: true, vivo: true },
    { tipo: "hace", hace: portada === "compactando" ? { que: "compactando", nombre: null, detalle: null } : { que: "herramienta", nombre: "Edit", detalle: "src/routes/webhooks.ts" } },
  ];
}

export function desglosePortada(quien: Desglose["quien"]): Desglose {
  const lider = quien.tipo === "lider";
  const usado = lider ? tokensPortada || null : 38_000;
  const cat = (id: FilaCategoria["id"], tokens: number): FilaCategoria => ({ id, nombre: null, tokens, estimado: true });
  return {
    version: 1, quien, motor: "claude", fuente: "transcript", estimado: true, modelo: MODELO,
    usado, ventana: 200_000, ventanaEstimada: true, tope: 200_000,
    categorias: usado === null ? [] : [cat("sistema", 24_000), cat("mensajes", usado - 24_000), cat("libre", 200_000 - usado)],
    herramientas: [], mcp: [], skills: [], memoria: [], sistema: [], usos: { herramientas: {}, skills: {}, mcp: {}, hook: {} },
    medidoEn: null, desactualizado: false, sinUso: { herramientas: [], mcp: [], skills: [] }, motivo: usado === null ? "sin-uso" : null,
  };
}
