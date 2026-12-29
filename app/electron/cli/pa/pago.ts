// El control de un modelo que se paga aparte del plan: sólo sale si lo eligió la persona. Lo usan los tres lugares que ponen un modelo:
// el pedido (politica.ts), la lista `-m a,b,c` (opciones.ts) y el que sigue de esa lista cuando el anterior cortó (cupo.ts).
import { cobraPorApi } from "../../modelos-celular.ts";
import type { Env } from "./entorno.ts";
import type { Modelos } from "./modelos.ts";

/** Lo aprobado viaja de `pa` a su hijo de `--async` (y de la ventana a `pa`) por acá: uno o más modelos, con coma. Los workers no lo heredan. */
export const ENV_PAGO_OK = "PA_PAGO_OK";

const min = (m: string) => m.trim().toLowerCase();
const partir = (aprobados: string) => aprobados.split(",").map(min).filter(Boolean);

export interface ContextoPago {
  env: Env;
  modelos: Pick<Modelos, "worker" | "lista">;
  /** El tipo de tarea ("" = no se sabe) y si es --leer: de ahí sale lo elegido en Ajustes. */
  tipo: string;
  leer: boolean;
  okDueno: boolean;
  /** Lo que traía `PA_PAGO_OK`. */
  aprobados: string;
}

/** ¿`modelo` se paga aparte y la persona no lo eligió para esto? En un worker (`PA_WORKER`) sólo vale lo que puso en Ajustes para esa tarea. */
export function pagoSinElegir(modelo: string, c: ContextoPago): boolean {
  if (!cobraPorApi(modelo)) return false;
  const m = min(modelo);
  if (!c.env.PA_WORKER && (c.okDueno || partir(c.aprobados).includes(m))) return false;
  const t = c.tipo || (c.leer ? "lectura" : "");
  return ![c.modelos.worker(t)?.modelo, ...(c.modelos.lista(t)?.opciones.map((o) => o.modelo) ?? [])].some((x) => !!x && min(x) === m);
}

/** Lo aprobado más `modelo` (si se paga aparte): lo que el padre de `--async` le pasa a su hijo. */
export const sumarAprobado = (aprobados: string, modelo: string): string => (cobraPorApi(modelo) ? [...new Set([...partir(aprobados), min(modelo)])].join(",") : aprobados);

export const avisoPagoSalteado = (modelo: string): string => `pa: -m: ${modelo} se paga aparte del plan y nadie lo eligió para esta tarea: lo salteo.\n`;
