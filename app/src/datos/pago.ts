// La pregunta de un modelo que se paga aparte, del lado de la ventana (el que manda es el motor: electron/pago-celular.ts). Desde el celular
// se pregunta al elegirlo en el menú de un chat, y también cuando el motor rechaza un pedido sin confirmar. Lo aceptado queda en memoria para
// ese chat y ese modelo, y sirve para marcar los pedidos de ese chat; otro chat, otro modelo u otra cosa vuelve a preguntar. Se olvida apenas
// el modelo del chat cambia, por el camino que sea.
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

/** Cuántos chats nuevos se dejaron: lo que se contesta después de haberse ido no queda para el siguiente. */
let dejados = 0;

/** La pregunta del menú de un chat (`sid` nulo: el chat que todavía no existe). */
export async function confirmarEnChat(sid: string | null, modelo: string): Promise<boolean> {
  const desde = dejados;
  const si = await unaPregunta(sid ?? "", modelo, "chat");
  if (si && (sid || desde === dejados)) aceptados.set(sid ?? "", modelo);
  return si;
}

/** En la caja del chat quedó puesto `modelo`: lo aceptado para otro deja de valer. */
export function soltarPago(sid: string | null, modelo: string) {
  if (aceptados.get(sid ?? "") !== modelo) aceptados.delete(sid ?? "");
}

/** Se dejó el chat nuevo (se fue a otro, o se mandó): lo aceptado para él no sirve para el que venga después. */
export function soltarNuevo() {
  dejados++;
  aceptados.delete("");
}

/** El modelo que el motor tiene guardado de cada chat, según la última lista. */
let guardados = new Map<string, string>();

/**
 * Llegó la lista de chats: el que cambió de modelo (desde acá, la computadora u otro aparato) o ya no está pierde lo aceptado. Si cambió al
 * aceptado tampoco hace falta más: el motor no vuelve a preguntar por el que el chat ya tiene.
 */
export function modelosDelMotor(chats: readonly { id: string; modelo: string }[]) {
  const ahora = new Map(chats.map((c) => [c.id, c.modelo]));
  for (const [id, m] of guardados) if (ahora.get(id) !== m) aceptados.delete(id);
  guardados = ahora;
}

/** Lo aceptado para el chat nuevo que se está mandando ahora. */
let enViaje: string | null = null;

/** Manda el chat nuevo de la caja: sólo ese pedido usa lo aceptado ahí (otra pantalla que abra un chat pregunta por su cuenta). */
export async function mandandoNuevo<T>(mandar: () => Promise<T>): Promise<T> {
  enViaje = aceptados.get("") ?? null;
  soltarNuevo();
  try {
    return await mandar();
  } finally {
    enViaje = null;
  }
}

/** Lo que se le contesta al motor cuando rechaza un pedido: `true` lo repite con la marca. */
export async function responderPago(x: { modelo: string; canal: string; sid: string | null }): Promise<boolean> {
  if (x.canal === "lider:nuevo") {
    const ya = enViaje === x.modelo;
    enViaje = null;
    return ya || unaPregunta("", x.modelo, "chat");
  }
  if (CANALES_CON_MODELO[x.canal] !== "chat") return unaPregunta(x.sid ?? "", x.modelo, "vez");
  return (!!x.sid && aceptados.get(x.sid) === x.modelo) || confirmarEnChat(x.sid, x.modelo);
}
