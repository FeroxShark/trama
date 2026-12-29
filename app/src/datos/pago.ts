// La pregunta de un modelo que se paga aparte, del lado de la ventana (el que manda es el motor: electron/pago-celular.ts). Desde el celular
// se pregunta al elegirlo en el menú de un chat, y también cuando el motor rechaza un pedido sin confirmar. Lo aceptado queda en memoria para
// ese chat y ese modelo, y sirve para marcar los pedidos de ese chat; otro chat, otro modelo u otra cosa vuelve a preguntar.
import { cobraPorApi } from "../../electron/modelos-celular";
import { CANALES_CON_MODELO } from "../../electron/pago-celular";

/** `chat`: ponerlo en un chat; `vez`: usarlo una vez en otra cosa (revisar, un ayudante, otro chat). */
export type DondePago = "chat" | "vez";
type Preguntar = (modelo: string, donde: DondePago) => Promise<boolean>;

let preguntar: Preguntar | null = null;
/** ¿Esta página entró por la tailnet? Lo dice el motor (`modelos:leer`). */
let lejos = false;
/** Lo aceptado: chat (`""`, el que todavía no existe) → modelo. */
const aceptados = new Map<string, string>();
/** Una sola pregunta por chat y modelo aunque dos pedidos la necesiten a la vez. */
const preguntando = new Map<string, Promise<boolean>>();

export function ponerPreguntaPago(fn: Preguntar | null) {
  preguntar = fn;
}
export function ponerDesdeElCelular(si: boolean) {
  lejos = si;
}

/** ¿Elegir `modelo` en el menú de un chat necesita la pregunta antes de cambiar nada? */
export const pideAntes = (modelo: string, actual: string): boolean => lejos && modelo !== actual && cobraPorApi(modelo);

function unaPregunta(clave: string, modelo: string, donde: DondePago): Promise<boolean> {
  const k = `${donde} ${clave} ${modelo}`;
  let p = preguntando.get(k);
  if (!p) {
    p = (preguntar ? preguntar(modelo, donde) : Promise.resolve(false)).finally(() => preguntando.delete(k));
    preguntando.set(k, p);
  }
  return p;
}

/** La pregunta del menú de un chat (`sid` nulo: el chat que todavía no existe). */
export async function confirmarEnChat(sid: string | null, modelo: string): Promise<boolean> {
  const si = await unaPregunta(sid ?? "", modelo, "chat");
  if (si) aceptados.set(sid ?? "", modelo);
  return si;
}

/** El chat pasó a otro modelo: lo aceptado deja de valer. */
export function soltarPago(sid: string | null, modelo: string) {
  if (aceptados.get(sid ?? "") !== modelo) aceptados.delete(sid ?? "");
}

/** Lo que se le contesta al motor cuando rechaza un pedido: `true` lo repite con la marca. */
export async function responderPago(x: { modelo: string; canal: string; sid: string | null }): Promise<boolean> {
  const nuevo = x.canal === "lider:nuevo";
  const delChat = nuevo || CANALES_CON_MODELO[x.canal] === "chat";
  if (!delChat) return unaPregunta(x.sid ?? "", x.modelo, "vez");
  const clave = nuevo ? "" : (x.sid ?? "");
  if (aceptados.get(clave) !== x.modelo && !(await confirmarEnChat(nuevo ? null : clave, x.modelo))) return false;
  // Lo del chat nuevo vale para ese chat: el que venga después pregunta.
  if (nuevo) aceptados.delete("");
  return true;
}
