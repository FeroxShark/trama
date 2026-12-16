// Nombre para la barra y los avisos. El texto original queda en h.tarea, para el globo y la vista del worker.
import { nombreCorto } from "./nombre-corto.ts";

export const TITULO_TAREA_MAX = 60;

/** Los rótulos de un brief (Objetivo / Archivos / Listo cuando / Cómo verificar / No tocar, y Contexto). */
const ROTULO = "(?:objetivo|goal|contexto|context|archivos|files|listo\\s+cuando|done\\s+when|c[oó]mo\\s+verificar|how\\s+to\\s+verify|no\\s+tocar|do\\s+not\\s+touch)";
const OBJETIVO = new RegExp(`(?:^|\\n|\\s)(?:objetivo|goal)\\s*:\\s*([\\s\\S]*?)(?=\\n\\s*${ROTULO}\\s*:|\\s${ROTULO}\\s*:|$)`, "i");
// En la cola y en el .hilo también llega el brief aplastado en un solo renglón.
const TITULO = new RegExp(`(?:^|[.!?…]\\s+|^\\[[^\\]]+\\]\\s*)[ \\t]*(?:t[ií]tulo|title)[ \\t]*:[ \\t]*(.+?)(?=\\s${ROTULO}\\s*:|$)`, "im");
const SILENCIO = /^(?:importante|important)\s*:\s*(?:trabaj[aá] en silencio|work (?:in silence|silently))\b/i;
const ES_CONTEXTO = /^\s*(?:\[[^\]]*\]\s*)?(?:contexto|context)\s*:/i;

/**
 * Una línea de reglas: el encabezado que el jefe le pone a casi todos los briefs («Seguí AGENTS.md (…). Usá ui-ux-pro-max y taste-skill.
 * Respetá app/src/barra/CONVENCIONES.md.»). No dice qué hace el worker: no sirve de título. Lo es si TODAS sus oraciones mandan seguir
 * un documento o una skill (verbo de mandato + AGENTS.md, CLAUDE.md, CONVENCIONES, una skill…), o si trae el rótulo «Reglas:».
 */
const ROTULO_REGLAS = /^\s*(?:reglas|rules)(?:\s+del\s+proyecto)?\s*:/i;
const MANDATO = /^\s*(?:segu[ií]|sigue|follow|us[aá]|use|respet[aá]|respect|le[eé]|read|carg[aá]|load|apliqu?[eé]|apply|cumpl[ií]|tené en cuenta|recordá|obedec[eé])(?![\p{L}])/iu;
const DOCUMENTO = /agents\.md|claude\.md|convenciones|skills?\b|ui-ux-pro-max|taste-skill|frontend-design|tokens\.css|\bi18n\b|docs?\//i;
const esReglas = (linea: string): boolean => {
  if (ROTULO_REGLAS.test(linea)) return true;
  // Oraciones: se corta en «. » sin romper rutas ni «AGENTS.md»: el punto debe ir seguido de espacio y mayúscula.
  const oraciones = linea.trim().split(/(?<=[.;])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])/).filter(Boolean);
  return oraciones.length > 0 && oraciones.every((o) => MANDATO.test(o) && DOCUMENTO.test(o));
};

const corto = (s: string, tope: number) => {
  const l = s.replace(/\s+/g, " ").trim();
  if (l.length <= tope) return l;
  const corte = l.slice(0, tope - 1);
  const i = corte.lastIndexOf(" ");
  return `${(i > tope / 2 ? corte.slice(0, i) : corte).replace(/[\s,;:.-]+$/u, "")}…`;
};

/** El objetivo, o la primera línea de trabajo después de las instrucciones. */
function tema(t: string): string {
  const o = OBJETIVO.exec(t)?.[1]?.replace(/\s+/g, " ").trim();
  if (o) return o;
  for (const linea of t.split("\n")) {
    const l = linea.replace(/^\s*(\[[^\]]*\]\s*)?/, "").trim();
    if (l && !ES_CONTEXTO.test(linea) && !esReglas(l) && !SILENCIO.test(l)) return l;
  }
  // Todo era «Contexto:» o reglas: mejor ese texto que nada.
  return t.replace(ES_CONTEXTO, "").trim();
}

/** Respetá el título explícito. Sin él, conservá los pedidos cortos y resumí los demás en dos a cinco palabras. */
export function tituloTarea(tarea: string | null | undefined, tope = TITULO_TAREA_MAX): string {
  const brief = tarea?.trim();
  if (!brief) return "";
  const titulo = TITULO.exec(brief)?.[1]?.trim();
  if (titulo) return corto(titulo, tope);
  const pedido = tema(brief);
  const palabras = pedido.split(/\s+/);
  const inicio = palabras.slice(0, 5).join(" ").replace(/(?:\s+(?:que|se|el|la|de|con|para|the|of|to))+$/i, "");
  const nombre = palabras.length <= 5 && pedido.length <= 32
    ? pedido
    : nombreCorto(pedido) ?? inicio;
  const t = corto(nombre, tope);
  return t.charAt(0).toUpperCase() + t.slice(1);
}
