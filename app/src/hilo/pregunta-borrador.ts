// La respuesta a medio escribir en el campo de cada pregunta: va aparte del texto en el borrador de su chat (`Borrador.extra`), así
// sobrevive a cambiar de chat y a recargar. Se borra al contestar. Lo prueba tests/pregunta-borrador.test.ts.
import { leerBorrador, ponerBorrador } from "./borradores";

const PREFIJO = "pregunta:";
/** Una pregunta que se cerró desde otro lado deja lo suyo: se guardan sólo las últimas. */
const MAX = 20;

export const leerRespuesta = (chat: string, pregunta: string) => leerBorrador(chat).extra?.[PREFIJO + pregunta] ?? "";

export function ponerRespuesta(chat: string, pregunta: string, texto: string) {
  const { [PREFIJO + pregunta]: _, ...extra } = leerBorrador(chat).extra ?? {};
  if (texto) extra[PREFIJO + pregunta] = texto;
  for (const k of Object.keys(extra).filter((x) => x.startsWith(PREFIJO)).slice(0, -MAX)) delete extra[k];
  ponerBorrador(chat, { extra });
}

export function borrarRespuesta(chat: string, cual: (pregunta: string) => boolean) {
  const antes = Object.entries(leerBorrador(chat).extra ?? {});
  const quedan = antes.filter(([k]) => !k.startsWith(PREFIJO) || !cual(k.slice(PREFIJO.length)));
  if (quedan.length !== antes.length) ponerBorrador(chat, { extra: Object.fromEntries(quedan) });
}
