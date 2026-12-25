// El modo de gasto (cli/modo-gasto.ts) en los líderes que no son de Claude (Gemini, ChatGPT, OpenCode, dsh): no corren hooks, así que Trama les
// antepone la línea al mensaje que sale. La misma línea y la misma marca (`$PA_STATE/cierre-cupo/modo/<sid>`) que usa el hook
// `motor/hooks/cierre-cupo.mjs` con los de Claude: una vez al arrancar, después de compactar, y cuando cambia o vence. En normal, nada.
// Lo prueba tests/modo-gasto-lider.test.ts.
import { readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { carpetaHooksCierre, type Idioma } from "./cierre-cupo-texto.ts";

/** Los motores que reciben la línea por el mensaje. Un modelo local (Ollama) no maneja `pa`: no le sirve. */
const POR_MENSAJE: ReadonlySet<string> = new Set(["gemini", "codex", "opencode", "dsh", "grok"]);

type Hook = { lineaDeModo?: (o: { plan: unknown; sesion: string; e: object; estado: string; idioma: Idioma; ahora?: number }) => Promise<string> };

/**
 * La línea del modo para anteponer al mensaje, o "" si no hay nada nuevo que decir. Va con la marca de los avisos de Trama (`[trama] …` hasta el
 * renglón en blanco): `sinAviso` (lider-arma.ts) la saca de la vista del chat. A un comando (`/compact`) no se le antepone nada: dejaría de serlo.
 */
export async function lineaModoLider(o: { sid: string; clase: string; texto: string; paState: string; plan: string; idioma: Idioma; hooks?: string | null; ahora?: number }): Promise<string> {
  if (!POR_MENSAJE.has(o.clase) || o.texto.trimStart().startsWith("/")) return "";
  try {
    const hooks = o.hooks === undefined ? carpetaHooksCierre() : o.hooks;
    if (!hooks) return "";
    const { lineaDeModo } = (await import(pathToFileURL(path.join(hooks, "cierre-cupo.mjs")).href)) as Hook;
    if (!lineaDeModo) return ""; // un motor de antes del modo de gasto
    let plan: unknown = null;
    try {
      plan = JSON.parse(readFileSync(o.plan, "utf8"));
    } catch {
      // sin archivo es normal: igual se dice si a este líder se le había dicho otro modo
    }
    const linea = await lineaDeModo({ plan, sesion: o.sid, e: {}, estado: o.paState, idioma: o.idioma, ahora: o.ahora });
    return linea ? `${linea.replace(/^\[Trama\]/, "[trama]")}\n\n` : "";
  } catch {
    return ""; // nunca frena el mensaje
  }
}

/** Que se le vuelva a decir en el próximo mensaje: compactó o cambió de motor, y pudo haber perdido la línea. */
export const olvidarModoLider = (sid: string, paState: string): Promise<void> => rm(path.join(paState, "cierre-cupo", "modo", sid), { force: true }).catch(() => {});
