// Lógica pura de la tarjeta de pedido de sudo (src/hilo/TarjetaSudo.tsx): sin React ni Node,
// para poder probarla directo con node:test.
import type { HistorialSudo } from "../../electron/sudo-historial";

export type PedidoSudoVista = {
  id: string;
  lider: string;
  maquina: string;
  comando: string;
  motivo: string;
  creado: number;
  vence: number;
  /** Quién pide, según el núcleo. Sin comprobar, `nombre` es sólo lo que el pedido dice ser. */
  origen: OrigenSudo;
  error?: string;
};
export type OrigenSudo = { comprobado: boolean; nombre: string; proyecto: string };

export type PuenteSudo = {
  pendientes(): Promise<unknown>;
  aprobar(id: string, comando: string, clave: string): Promise<unknown>;
  rechazar(id: string): Promise<unknown>;
  /** `sudo:historial`; no está en un puente de antes. */
  historial?(): Promise<unknown>;
  alCambiar(cb: (lista?: unknown) => void): () => void;
};

/** Cuántas contraseñas fallaron en las últimas 24 h, de lo que contesta `sudo:historial`. */
export function fallidasDe(h: unknown): number {
  const n = h && typeof h === "object" ? (h as { fallidas?: unknown }).fallidas : 0;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0;
}

export type ErrorSudo = {
  claveIncorrecta: boolean;
  detalle: string | null;
};

const MS_UMBRAL = 1e11;

/** Acepta epoch en milisegundos o en segundos y lo devuelve siempre en milisegundos. */
export function venceEnMs(vence: number): number {
  if (!Number.isFinite(vence) || vence <= 0) return 0;
  return vence > MS_UMBRAL ? vence : vence * 1000;
}

const palabra = (x: unknown) => (typeof x === "string" ? x.trim() : "");
/** Lo que no diga claramente que está comprobado, no lo está. */
export function normalizarOrigen(x: unknown): OrigenSudo {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  return { comprobado: o.comprobado === true, nombre: palabra(o.nombre), proyecto: palabra(o.proyecto) };
}

/** Normaliza la respuesta cruda del puente (lista o `{ pedidos }`) descartando entradas rotas. */
export function normalizarPedidosSudo(valor: unknown): PedidoSudoVista[] {
  const crudo = Array.isArray(valor)
    ? valor
    : valor && typeof valor === "object" && Array.isArray((valor as { pedidos?: unknown }).pedidos)
      ? (valor as { pedidos: unknown[] }).pedidos
      : [];
  const salida: PedidoSudoVista[] = [];
  for (const item of crudo) {
    if (!item || typeof item !== "object") continue;
    const x = item as Record<string, unknown>;
    if (typeof x.id !== "string" || !x.id) continue;
    if (typeof x.lider !== "string" || !x.lider) continue;
    if (typeof x.maquina !== "string") continue;
    if (typeof x.comando !== "string") continue;
    if (typeof x.creado !== "number" || !Number.isFinite(x.creado)) continue;
    if (typeof x.vence !== "number" || !Number.isFinite(x.vence)) continue;
    const motivo = typeof x.motivo === "string" ? x.motivo : "";
    const error = typeof x.error === "string" && x.error.trim() ? x.error.trim() : undefined;
    salida.push({
      id: x.id,
      lider: x.lider,
      maquina: x.maquina,
      comando: x.comando,
      motivo,
      creado: x.creado,
      vence: x.vence,
      origen: normalizarOrigen(x.origen),
      ...(error ? { error } : {}),
    });
  }
  return salida;
}

/** Los pedidos del líder abierto, y los de origen desconocido: ésos van en cualquier chat (no son de ninguno que se pueda abrir). */
export function pedidosDeLider(lista: readonly PedidoSudoVista[], sid: string): PedidoSudoVista[] {
  if (!sid) return [];
  return lista.filter((p) => p.lider === sid || !p.origen.comprobado);
}

/** ¿El usuario modificó el comando propuesto por el agente? */
export function esComandoEditado(original: string, actual: string): boolean {
  return actual !== original;
}

/** Tiempo que falta hasta `vence` (en ms o s). Devuelve el tramo legible y cada cuántos segundos repintar. */
export function restanteSudo(vence: number, ahoraMs: number): { vencido: boolean; texto: string; en: number } {
  const fin = venceEnMs(vence);
  const restaMs = fin - ahoraMs;
  if (restaMs <= 0) return { vencido: true, texto: "", en: Infinity };
  const totalS = Math.ceil(restaMs / 1000);
  if (totalS < 60) return { vencido: false, texto: `${totalS} s`, en: 1 };
  if (totalS < 3600) {
    const m = Math.floor(totalS / 60);
    const s = totalS % 60;
    const texto = s > 0 ? `${m} min ${String(s).padStart(2, "0")} s` : `${m} min`;
    return { vencido: false, texto, en: 1 };
  }
  const h = Math.floor(totalS / 3600);
  const m = Math.floor((totalS % 3600) / 60);
  const texto = m > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${h} h`;
  return { vencido: false, texto, en: 60 };
}

/** Detecta si una cadena de error corresponde al código `clave_incorrecta`. */
export function esCodigoClaveIncorrecta(texto: string | null | undefined): boolean {
  return typeof texto === "string" && /\bclave_incorrecta\b/.test(texto);
}

/** Interpreta un resultado resuelto o un rechazo de `aprobar`/`rechazar` sin exponer nada sensible. */
export function errorDeRespuestaSudo(resultado: unknown, errorCapturado?: string | null): ErrorSudo | null {
  if (errorCapturado) {
    if (esCodigoClaveIncorrecta(errorCapturado)) return { claveIncorrecta: true, detalle: null };
    return { claveIncorrecta: false, detalle: errorCapturado };
  }
  if (typeof resultado === "string" && resultado.trim()) {
    if (esCodigoClaveIncorrecta(resultado)) return { claveIncorrecta: true, detalle: null };
    return { claveIncorrecta: false, detalle: resultado.trim() };
  }
  if (resultado && typeof resultado === "object") {
    const x = resultado as { ok?: unknown; error?: unknown };
    const err = typeof x.error === "string" ? x.error.trim() : "";
    if (err && esCodigoClaveIncorrecta(err)) return { claveIncorrecta: true, detalle: null };
    if (x.ok === false || err) return { claveIncorrecta: false, detalle: err || null };
  }
  return null;
}

/** Datos de muestra para la captura `lider-sudo` (sin tocar el sistema ni pedir clave real). */
export function fixtureSudo(sid: string, variante: string | null, ahoraMs: number, enIngles = false): PedidoSudoVista[] {
  if (!sid) return [];
  const pedido: PedidoSudoVista = {
    id: "sudo-demo-1",
    lider: sid,
    maquina: "servidor-casa",
    comando: "sudo systemctl restart caddy.service",
    motivo: enIngles
      ? "Restart the reverse proxy to apply the renewed TLS certificate"
      : "Reiniciar el proxy para aplicar el certificado TLS renovado",
    creado: ahoraMs - 28_000,
    vence: ahoraMs + 272_000,
    origen: { comprobado: variante !== "desconocido", nombre: enIngles ? "Renew the certificates" : "Renovar los certificados", proyecto: "atlas" },
    ...(variante === "error" ? { error: "clave_incorrecta" } : {}),
  };
  return [pedido];
}

/** Datos de muestra para la captura `ajustes-sudo` (con `vacio`, el panel prendido y sin pedidos). */
export function historialSudoDeMuestra(ahoraMs: number, variante: string | null): HistorialSudo {
  if (variante === "vacio") return { encendido: true, registros: [], fallidas: 0 };
  const ana = { comprobado: true, nombre: "ana-c7", proyecto: "atlas" };
  const base = { maquina: "servidor", editado: false, codigo: null };
  const min = 60_000;
  return {
    encendido: true,
    fallidas: 2,
    registros: [
      { ...base, id: "h1", origen: ana, comando: "systemctl restart caddy.service", estado: "ejecutado", codigo: 0, ts: ahoraMs - 4 * min },
      { ...base, id: "h1", origen: ana, comando: "systemctl restart caddy.service", estado: "clave_incorrecta", ts: ahoraMs - 5 * min },
      { ...base, id: "h2", origen: { comprobado: false, nombre: "ana-c7", proyecto: "atlas" }, maquina: "local", comando: "cat /etc/shadow", estado: "rechazado", ts: ahoraMs - 50 * min },
      { ...base, id: "h3", origen: null, maquina: "local", comando: "trama:actualizar", estado: "clave_incorrecta", ts: ahoraMs - 190 * min },
      { ...base, id: "h4", origen: { comprobado: true, nombre: "cauce-e9", proyecto: "cauce" }, comando: "apt-get install -y ripgrep", editado: true, estado: "ejecutado", codigo: 100, ts: ahoraMs - 2 * 1440 * min },
      { ...base, id: "h5", origen: { comprobado: true, nombre: "cauce-e9", proyecto: "cauce" }, comando: "journalctl -u caddy --since today", estado: "vencido", ts: ahoraMs - 3 * 1440 * min },
    ],
  };
}
