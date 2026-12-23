// De qué tipo es un cambio. Primero lo dice quien lo hizo (renglón `CAMBIO:` del cierre del worker); si no, la regla de
// `clasif.py` (maqueta del registro), pero SÓLO para Sistema y Textos, que es donde acierta (70-85 %). El resto queda sin tipo.
import { TIPOS_CAMBIO, type TipoCambio } from "./registro-contrato.ts";

export const FRASE_MAX = 160;

/** `CAMBIO: <tipo> — <frase>` (el último bien escrito del resultado). Mal escrito o ausente: null. */
export function renglonCambio(resultado: string): { tipo: TipoCambio; frase: string | null } | null {
  let r: { tipo: TipoCambio; frase: string | null } | null = null;
  for (const l of resultado.split("\n")) {
    const m = /^\s*\**CAMBIO\**:\**\s*\**([A-Za-zÁÉÍÓÚáéíóú]+)\**(?:\s*(?:—|–|-|:)\s*(.*))?$/.exec(l.trimEnd());
    if (!m) continue;
    const tipo = m[1]!.toLowerCase() as TipoCambio;
    if (!TIPOS_CAMBIO.includes(tipo)) continue;
    const frase = (m[2] ?? "").replace(/\s+/g, " ").trim();
    r = { tipo, frase: frase ? (frase.length > FRASE_MAX ? `${frase.slice(0, FRASE_MAX - 1)}…` : frase) : null };
  }
  return r;
}

const DOC = /\.(md|txt|rst)$|(^|\/)(docs?|novedades)\/|LICENSE/i;
const PRUEBA = /(^|\/)(tests?|pruebas?|bench|e2e|\.github)\/|(^|\/)(test|prueba|bench)[-_]|\.(test|spec)\.|_test\./i;
const TEXTOS = /^(\S+ )?(docs?\b|readme|claude\.md|novedades)|^[\p{L}\p{N}_ .-]{0,30}: docs?\b|\bi18n\b|traduc|en ingl[eé]s|working-on/iu;
const PRUEBAS_ASUNTO = /^([\p{L}\p{N}_ .-]{0,30}: )?(tests?|pruebas?|chore|ci|build|bench)\b|^(exercise|isolate)|\bbench\b|\btests?\b/iu;
const ARREGLO =
  /arregl|corrig|correg|correcci|\bfix|\bfall(o|a|ó|aba)\b|\bya no\b|\bno (se |lo |le |la )?(queda|pierde|borra|manda|pisa|cuelga|tapa|repite|rompe|vuelve|cuenta|parta|parte|cae|traba|dispar|bloque|aprueba|arranca|dej[ae]|instala)|\bsin (perder|romper|duplicar|trabar|error|bucles|dejar)|vuelve a|volvi[oó]|colgab|se cuelga|\brot[oa]s?\b|\bevit|\berror|hu[eé]rfan|preserve|restaur|reintent|\bkeep .* from\b|\btambi[eé]n\b|\bahora sí\b|\bdeja(ba)?n? de\b|\bstop |se vuelve a/i;
const SEGURIDAD =
  /segurid|\bseguro[s]? (en|de|para)\b|firewall|contrase|secreto|b[oó]veda|encierro|autentic|cifrad|security|sandbox|\bDNS rebinding|\bban(eo|)s?\b|\bsin marcas\b|no se aprueba|permiso|\bsudo\b|\bssh\b|confirma[nr]? (el dueño|la persona)|señuelo|\bcert/i;
const SISTEMA =
  /\bcpu\b|memoria|rendimiento|\bmedi(da|r|ci)|en reposo|measure|systemd|compose|docker|podman|\bupdate|instal|respaldo|backup|descansa|depend|initramfs|watchdog|^versi[oó]n |release|^v\d|\bCI\b|pa: cambios del worker/i;

/** La regla de `clasif.py` en su orden, contestando sólo cuando cae en Sistema o Textos. */
export function tipoPorRegla(asunto: string, archivos: readonly string[] = []): "sistema" | "textos" | null {
  if (archivos.length) {
    if (archivos.every((a) => DOC.test(a))) return "textos";
    if (archivos.every((a) => PRUEBA.test(a) || DOC.test(a))) return "sistema";
  }
  if (TEXTOS.test(asunto)) return "textos";
  if (PRUEBAS_ASUNTO.test(asunto)) return "sistema";
  if (ARREGLO.test(asunto) || SEGURIDAD.test(asunto)) return null; // ahí la regla no es confiable
  if (SISTEMA.test(asunto)) return "sistema";
  return null;
}
