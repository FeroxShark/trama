// El control de un modelo que se paga aparte del plan: sólo sale si lo eligió la persona. Lo usan los tres lugares que ponen un modelo:
// el pedido (politica.ts), la lista `-m a,b,c` (opciones.ts) y el que sigue de esa lista cuando el anterior cortó (cupo.ts).
import { cobraPorApi } from "../../modelos-celular.ts";
import { conDueno, esAyudante, type Env } from "./entorno.ts";
import { esCodex, type Modelos } from "./modelos.ts";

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

/** ¿`modelo` se paga aparte y la persona no lo eligió para esto? */
export const pagoSinElegir = (modelo: string, c: ContextoPago): boolean => cobraPorApi(modelo) && sinElegir(modelo, c);

/** ¿La persona no eligió `modelo` para esto? En un worker sólo vale lo que puso en Ajustes para esa tarea. Aparte, para Codex con clave de API: el nombre no dice que cobra. */
export function sinElegir(modelo: string, c: ContextoPago): boolean {
  const m = min(modelo);
  if (!esAyudante(c.env) && (c.okDueno || partir(c.aprobados).includes(m))) return false;
  const t = c.tipo || (c.leer ? "lectura" : "");
  return ![c.modelos.worker(t)?.modelo, ...(c.modelos.lista(t)?.opciones.map((o) => o.modelo) ?? [])].some((x) => !!x && min(x) === m);
}

/** Lo aprobado más `modelo` (si se paga aparte, o es de Codex, que con clave de API también): lo que el padre de `--async` le pasa a su hijo. */
export const sumarAprobado = (aprobados: string, modelo: string): string => (cobraPorApi(modelo) || esCodex(modelo) ? [...new Set([...partir(aprobados), min(modelo)])].join(",") : aprobados);

export const avisoPagoSalteado = (modelo: string): string => `pa: -m: ${modelo} se paga aparte del plan y nadie lo eligió para esta tarea: lo salteo.\n`;

/** Por qué no salió uno que se paga aparte. `motivo`: lo que se sabe de más (Codex con clave de API). */
export const avisoPagoSinElegir = (modelo: string, motivo: string, env: Env, home?: string): string =>
  conDueno(`pa: '${modelo}' se paga aparte del plan${motivo && ` (${motivo})`} y @DUENO@ no lo eligió: no lancé nada. Que una regla o un pedido lo nombren no alcanza. Avisale; si te dice que sí para esta corrida, repetila con --ok-dueno. Si no, sacá -m y elige reparto.`, env, home);
