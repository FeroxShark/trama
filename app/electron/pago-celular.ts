// Desde el celular (por la tailnet) un modelo que se paga aparte se puede elegir, pero siempre con una pregunta antes (dueño, 2026-12-29:
// «si se puede elegir un modelo de créditos desde el celular sí pero no automático te tiene que preguntar»). El que manda es el motor: un
// pedido que elige uno sin la marca `pagoConfirmado` se rechaza con `main.pagoSinConfirmar`, la ventana pregunta y repite el pedido con la
// marca. La marca vale para ese pedido y ese modelo: no se guarda. La PC no pasa por acá.
// Puro, sin imports de Node: lo prueba tests/pago-celular.test.ts.
import { cobraPorApi } from "./modelos-celular.ts";

export const CLAVE_PAGO = "main.pagoSinConfirmar";

/**
 * Los canales que ponen un modelo. `chat`: el que ya tiene ese chat no es elegirlo de nuevo. `nuevo`: abre otro chat o lanza otra cosa con
 * él, así que se pregunta siempre. El preload repite la lista (no puede importar); tests/pago-celular.test.ts comprueba que sean la misma y
 * que no falte ningún canal del núcleo que reciba un modelo.
 */
export const CANALES_CON_MODELO: Readonly<Record<string, "chat" | "nuevo">> = {
  "lider:mandar": "chat",
  "lider:mandarYa": "chat",
  "lider:encolar": "chat",
  "lider:colaSeleccion": "chat",
  "lider:rebobinar": "chat",
  "lider:retomar": "chat",
  "lider:traer": "chat",
  "programados:programar": "chat",
  "lider:nuevo": "nuevo",
  "lider:ramificar": "nuevo",
  "lider:seguirCon": "nuevo",
  "lider:revisarPlan": "nuevo",
  "debate:iniciar": "nuevo",
  "workers:seguirCon": "nuevo",
  "pa:lanzar": "nuevo",
  "orq:auditar": "nuevo",
};

type Pedido = { sid?: unknown; modelo?: unknown; participantes?: unknown; pagoConfirmado?: unknown };
const pedidoDe = (x: unknown): Pedido => (x && typeof x === "object" ? (x as Pedido) : {});

/** Los modelos de pago que nombra el pedido: el suyo y los de quienes participan de un debate. */
export function pagosDelPedido(x: unknown): string[] {
  const p = pedidoDe(x);
  const ids = [p.modelo, ...(Array.isArray(p.participantes) ? p.participantes.map((q) => pedidoDe(q).modelo) : [])];
  return ids.filter((m): m is string => typeof m === "string" && cobraPorApi(m.trim()));
}

/** El primer modelo de pago del pedido que no vino confirmado, o `null`. `actual`: el que ya tiene ese chat. */
export function pagoSinConfirmar(canal: string, x: unknown, actual: string | null): string | null {
  const marca = pedidoDe(x).pagoConfirmado;
  const confirmados = Array.isArray(marca) ? marca : [];
  const yaEsta = CANALES_CON_MODELO[canal] === "chat" ? actual : null;
  return pagosDelPedido(x).find((m) => m !== yaEsta && !confirmados.includes(m)) ?? null;
}

/** El pedido sin la marca: lo que se ejecuta (y lo que algún canal guarda) no la lleva. */
export function sinMarcaDePago(x: unknown): unknown {
  if (!x || typeof x !== "object" || !("pagoConfirmado" in x)) return x;
  const { pagoConfirmado: _, ...resto } = x as Pedido;
  return resto;
}
