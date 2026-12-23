// La versión de Trama que corre esta página, para el aviso de Trama nueva (AvisoClaude.tsx). Lo prueba tests/version-pagina.test.ts.
import type { EstadoActTrama } from "../datos/fuente.ts";

declare const __TRAMA_VERSION__: string | undefined;
/** La versión que corre esta página (la pone vite al compilar; en los tests no hay). */
const VERSION_PAGINA = typeof __TRAMA_VERSION__ === "string" ? __TRAMA_VERSION__ : null;
/** "1.2.10" contra "1.2.9", número a número; `null` si alguna no se entiende. */
function comparar(a: string, b: string): number | null {
  const [x, y] = [a, b].map((v) => /^(\d+)\.(\d+)\.(\d+)$/.exec(v)?.slice(1).map(Number));
  if (!x || !y) return null;
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
}
/**
 * ¿La ventana ya estrenó la que se instaló? Al volver el motor, la ventana se pone al día sola (ventana-cliente.ts: recarga la
 * página o relanza el proceso): si esta página ya es esa versión, o una más nueva (un «instalada» que nadie cerró y después se instaló
 * otra), pedir «Reiniciar la ventana» sería un segundo reinicio de más.
 */
export const yaEstrenada = (instalada: string, pagina: string | null = VERSION_PAGINA) => pagina !== null && (pagina === instalada || (comparar(pagina, instalada) ?? -1) > 0);

/** Qué pasa con Actualizar en `AvisoClaude`. */
export type FaseAct =
  | { tipo: "nada" }
  | { tipo: "actualizando" }
  | { tipo: "hecho"; version: string; abiertos: number }
  | { tipo: "error"; texto: string; /** A qué aviso (claveAviso) falló: si el aviso cambia o se va, el error ya no vale. */ aviso?: string | null }
  | { tipo: "esperando" }
  | { tipo: "instalada"; version: string }
  | { tipo: "reiniciando"; version: string }
  | { tipo: "reiniciado"; version: string; reiniciados: number; ocupados: number };

/**
 * Fase efectiva del aviso: en Trama manda el avance del main (`act`), salvo mientras un reintento local acaba de dispararse
 * (`fase.tipo === "actualizando"`) o falló antes de que el main cambiara de estado (`fase.tipo === "error"`), para que un
 * `act.fase === "error"` anterior no deje el botón de actualizar habilitado al reintentar.
 */
export const faseEfectiva = (trama: boolean, fase: FaseAct, act: EstadoActTrama, pagina: string | null = VERSION_PAGINA): FaseAct =>
  !trama
    ? fase
    : fase.tipo === "actualizando"
      ? fase
      : act.fase === "esperando"
        ? { tipo: "esperando" }
        : act.fase === "instalando"
          ? { tipo: "actualizando" }
          : act.fase === "hecho" && !yaEstrenada(act.version, pagina)
            ? { tipo: "instalada", version: act.version }
            : fase.tipo === "error"
              ? fase
              : act.fase === "error"
                ? { tipo: "error", texto: act.error }
                : fase;

/** Lo que se le cuenta a la persona de una actualización de Trama. `null`: nada que contar. */
export type EtapaTrama = "preparando" | "lista" | "esperando" | "aplicando" | "hecha" | "error";
/** El estado del motor en una palabra (la tabla está en electron/actualizacion-trama.ts). Un motor de antes, sin los campos nuevos, también da la suya. */
export function etapaTrama(act: EstadoActTrama): EtapaTrama | null {
  if (act.fase === "nada") return act.preparacion ?? null;
  if (act.fase === "esperando") return act.preparacion === "preparando" && !act.espera?.length ? "preparando" : "esperando";
  if (act.fase === "instalando") return act.paso === "motor" || act.paso === "ventana" ? "aplicando" : "preparando";
  return act.fase === "hecho" ? "hecha" : "error";
}

/** Qué aviso es (instalada → última): lo que identifica a un error de Actualizar con la versión que no pudo instalar. */
export const claveAviso = (a: { instalada: string; ultima: string } | null | undefined): string | null => (a ? `${a.instalada}>${a.ultima}` : null);

/**
 * El error de Actualizar de un CLI (Claude, agy, Codex) sólo vale mientras siga el mismo aviso. Si ya no hay (la instalada es la
 * última: se actualizó desde una terminal, por otro camino o al reiniciar) o cambió de versión, el error se descarta: si no, el
 * renglón se quedaba con «No se pudo actualizar» y el botón para algo que ya está instalado.
 */
export const faseVigente = (fase: FaseAct, aviso: { instalada: string; ultima: string } | null | undefined): FaseAct =>
  fase.tipo === "error" && fase.aviso !== undefined && fase.aviso !== claveAviso(aviso) ? { tipo: "nada" } : fase;
