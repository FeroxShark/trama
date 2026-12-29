// Lo de los créditos de API de Claude que comparten la ventana y el proceso principal. Puro, sin imports de Node.
import type { ModoCreditos } from "./cli/pa/creditos-claude.ts";

export type { ModoCreditos };
export const MODOS_CREDITOS: readonly ModoCreditos[] = ["nunca", "cuando-no-alcance", "siempre"];

/** Lo que trae el plan Max por ciclo, en dólares (lo que Trama deja gastar es `tope`). */
export const CREDITOS_DEL_PLAN_USD = 100;

/** La forma de una clave de API de Console. Las de administración y las de sesión (`oat`, `ort`) no pagan con créditos. */
export const FORMA_CLAVE_CREDITOS = /^sk-ant-(?!admin|oat|ort)[A-Za-z0-9_-]{20,500}$/;

/** Lo que la pantalla sabe de los créditos. La clave no está: sólo si hay una con forma válida. */
export type EstadoCreditos = {
  conectado: boolean;
  modo: ModoCreditos;
  /** Dólares según el libro de Trama; `null`: no se sabe (el libro se perdió o no se entiende). */
  gastado: number | null;
  reservado: number | null;
  quedan: number | null;
  tope: number;
  /** El día del mes en que se renuevan (lo elige la persona) y la próxima fecha, en epoch s. */
  dia: number | null;
  renueva: number | null;
  problema: "agotado" | "clave" | "sin-cuenta" | null;
  /** Con `agotado`, desde cuándo Trama los vuelve a usar (epoch s); `null`: no se sabe. */
  vuelve: number | null;
  /** Quien pregunta entra por la tailnet: no puede pegar la clave ni prender el gasto. */
  soloPc: boolean;
};
