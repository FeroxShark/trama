// «En qué anda» un worker, para el segundo renglón dentro de su tarjeta (dirección A): sale sólo de lo que la ventana ya tiene
// (motivo de la cola con `cola-motivo.ts`, último paso ya cargado en memoria o resultado/decisión), en una frase simple sin
// comandos, rutas ni ids. Sin dato devuelve `null`: no hay renglón ni hueco, y no dispara ninguna lectura al motor.
// Puro y con extensión en los imports: lo prueba `tests/worker-hace.test.ts`.
import type { Estado, Hilo } from "../datos/contrato.ts";
import type { VistaPasos } from "../datos/pasos.ts";
import { textoLlano } from "../hilo/estado-chat-logica.ts";
import { frasePaso, ultimoConFila } from "../hilo/worker-datos.ts";
import { t } from "../i18n/index.ts";
import { colaCorta } from "./cola-motivo.ts";

export type FraseWorker = {
  texto: string;
  /** Es una frase corta fija de la interfaz (motivo de la cola): no se corta con «…» si falta ancho, baja de renglón. */
  fijo: boolean;
};

const COMANDO_EN_COMILLAS = /`(?:sudo\s+)?(?:npx|npm|pnpm|yarn|node|git|pa|python3?|bash|sh|cargo|rg|grep|sed|awk|curl|rm|cp|mv|ls|cat|mkdir|chmod|cd|env|timeout|magick|tsc|vite|eslint)\b[^`]*`/gi;
const LINEA_COMANDO = /^\s*(?:\$\s+)?(?:sudo\s+)?(?:npx|npm|pnpm|yarn|node|git|pa|python3?|bash|sh|cargo|rg|grep|sed|awk|curl|rm|cp|mv|ls|cat|mkdir|chmod|cd|env|timeout|magick|tsc|vite|eslint)\b/;
const ETIQUETA = /^(?:RESULTADO|FALTA|DECISION|VERIFICACION|ARCHIVOS|SIGUE|FRENÓ|FRENO|HALLAZGO|CAMBIO)\s*:\s*/i;
const FLAGS = /(?:^|\s)--[a-z0-9-]+(?:=\S+)?/gi;

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Elige el primer renglón con sustancia (si trae `RESULTADO:`, manda ése) y lo deja en una frase simple sin comandos, rutas ni ids. */
export function limpiarFraseWorker(crudo: string, titulo = ""): string {
  const lineas = crudo.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lineas.length) return "";
  const preferida = lineas.find((l) => /^RESULTADO\s*:/i.test(l)) ?? lineas.find((l) => !LINEA_COMANDO.test(l));
  if (!preferida) return "";
  let s = preferida.replace(ETIQUETA, "").replace(COMANDO_EN_COMILLAS, "").replace(FLAGS, " ");
  if (LINEA_COMANDO.test(s)) return "";
  s = textoLlano(s);
  if (!s) return "";
  // Primera oración si el texto es largo, así entra limpia en un renglón.
  const punto = /^(.{12,}?[.!?])(?:\s|$)/.exec(s);
  if (punto && s.length > 72) s = punto[1]!;
  s = s.replace(/[.]+$/, "").trim();
  if (s.replace(/[^\p{L}]/gu, "").length < 2) return "";
  if (titulo && norm(s) === norm(titulo)) return "";
  return s;
}

type HiloHace = Pick<Hilo, "id" | "titulo" | "tarea" | "en_cola" | "cola_motivo" | "espera_cupo" | "resultado" | "decision" | "decision_nada" | "frenado_en" | "fallo" | "sin_arrancar">;

/**
 * Una frase corta de en qué anda el worker o qué dejó, con lo que ya tiene la ventana.
 * `vista`: los pasos ya leídos en memoria (`vistas.ver(h.id)`), nunca una lectura nueva.
 */
export function fraseWorkerHace(h: HiloHace, estado: Estado, vista?: VistaPasos | null): FraseWorker | null {
  const titulo = h.titulo || h.tarea;

  if (estado === "trabajando" && (h.en_cola || typeof h.espera_cupo === "number")) {
    // «En cola, vuelve a las 12:46» ya dice por qué espera en el renglón del estado.
    if (typeof h.espera_cupo === "number") return null;
    if (!h.cola_motivo?.trim()) return null;
    return { texto: colaCorta(h.cola_motivo), fijo: true };
  }

  if (estado === "decision") {
    const texto = limpiarFraseWorker(h.decision || h.resultado || "", titulo);
    return texto ? { texto, fijo: false } : null;
  }

  if (estado === "trabajando" || estado === "colgado") {
    if (vista?.hay && vista.pasos.length) {
      const paso = ultimoConFila(vista.pasos);
      if (paso) {
        // Una foto se dice como foto: sin esto `textoLlano` cambia el nombre del archivo por «un archivo».
        if (paso.detalle.clase === "leer" && paso.detalle.imagen) return { texto: t(estado === "trabajando" ? "wk.f.mirar.e" : "wk.f.mirar.v", { q: t("wk.unaFoto") }), fijo: false };
        const texto = limpiarFraseWorker(frasePaso(paso, estado === "trabajando"), titulo);
        if (texto) return { texto, fijo: false };
      }
    }
    return null;
  }

  const fuente = h.resultado?.trim() ? h.resultado : !h.decision_nada && h.decision?.trim() ? h.decision : "";
  const texto = limpiarFraseWorker(fuente, titulo);
  return texto ? { texto, fijo: false } : null;
}
