// Lo que `pa` saca del texto de una tarea, sin modelos ni red: el `--tipo` cuando nadie lo pasó y las partes en que se podría repartir un pedido
// que trae varias cosas juntas. El tipo coincide con el que se había puesto a mano en más o menos un tercio (458 de 1294)
// de las tareas reales, por eso siempre se dice cuál se tomó. Todo es una sospecha: lo que dice la persona (`--tipo`, `--indivisible`) manda siempre.

/** Hasta cuántos archivos escritos es un pedazo (la skill trama-orquestar). */
export const MAX_ARCHIVOS_PEDAZO = 3;

/** Los tipos con qué es cada uno, para el error de uso y el aviso. */
export const TIPOS_EXPLICADOS: [string, string][] = [
  ["mecanico", "cambio repetido o sin decisiones"],
  ["lectura", "mirar y contestar, sin tocar nada"],
  ["codigo-acotado", "un cambio en pocos archivos"],
  ["codigo-multi", "un cambio que cruza varias partes"],
  ["frontend", "pantallas y estilos"],
  ["diseno", "decidir cómo se ve"],
  ["debug", "encontrar por qué falla"],
  ["final", "el cierre delicado"],
];

const CABECERA = /^[ \t]*(?:[#*]+[ \t]*)?(objetivo|archivos|listo\s+cuando|c[oó]mo\s+verificar|no\s+tocar|contexto|goal|files|done\s+when|how\s+to\s+verify|don'?t\s+touch)\**[ \t]*:/gimu;
const NOMBRES: Record<string, string> = { goal: "objetivo", files: "archivos", "don't touch": "no tocar", "dont touch": "no tocar" };

/** El texto partido por sus secciones (las del brief), en orden; lo de antes de la primera va con nombre "". */
function secciones(tarea: string): { nombre: string; texto: string }[] {
  const cs = [...tarea.matchAll(CABECERA)];
  const r = [{ nombre: "", texto: tarea.slice(0, cs[0]?.index ?? tarea.length) }];
  cs.forEach((m, i) => {
    const n = m[1]!.toLowerCase().replace(/\s+/g, " ");
    r.push({ nombre: NOMBRES[n] ?? n, texto: tarea.slice(m.index + m[0].length, cs[i + 1]?.index ?? tarea.length) });
  });
  return r.filter((s) => s.texto.trim());
}

/** Sin cortar, una palabra de cientos de KB hace que la búsqueda de archivos recorra el final en cada posición (O(n²)). */
const PALABRA_LARGA = /\S{201,}/gu;
const ARCHIVO = /[\w@.~-]+(?:\/[\w@.~-]+)*\.[A-Za-z][A-Za-z0-9]{0,4}\b/gu;

/** Las rutas y archivos distintos que nombra un texto. */
export const archivosDe = (texto: string): string[] => [...new Set(texto.replace(PALABRA_LARGA, (p) => p.slice(0, 200)).match(ARCHIVO) ?? [])];

/** Desde cuántos archivos, y de cuántas carpetas, un pedido ya no es una sola cosa. Medido con 1300 tareas reales: con menos, avisaba en 4 de cada 5. */
const MUCHOS_ARCHIVOS = 8;
const MUCHAS_CARPETAS = 4;
const MUCHAS_COSAS = 4;

/** Lo que se pide (sin «No tocar» ni cómo se comprueba) y los archivos donde se trabaja. */
function pedido(tarea: string): { objetivo: string; archivos: string[] } {
  const ss = secciones(tarea);
  const de = (...n: string[]) => ss.filter((s) => n.includes(s.nombre)).map((s) => s.texto).join("\n");
  const donde = de("archivos") || ss.filter((s) => s.nombre !== "no tocar").map((s) => s.texto).join("\n");
  return { objetivo: de("", "objetivo") || tarea, archivos: archivosDe(donde) };
}

/** En orden: gana la primera que calza. Español e inglés; el límite de palabra es a mano porque `\b` no entiende acentos. */
const palabra = (x: string) => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${x})(?![\\p{L}\\p{N}_])`, "iu");
const REGLAS: [string, RegExp][] = [
  ["lectura", palabra("(?:s[oó]lo|solo) lectura|read[- ]only|no (?:edites|toques|cambies|modifiques) (?:nada|c[oó]digo|archivos)|sin (?:editar|tocar|cambiar) nada|don'?t (?:edit|change) anything")],
  ["diseno", palabra("(?:re)?dise[ñn](?:o|á|ar|ás|os|ame)|(?:re)?design|maqueta\\p{L}*|mockups?|logo|paleta")],
  ["debug", palabra("debug\\p{L}*|bugs?|crash\\p{L}*|crashea|se cuelga|no (?:anda|funciona|arranca|abre)|(?:doesn'?t|does not) work|averigu[aá] por qu[eé]|por qu[eé] falla|falla|fallan|regresi[oó]n|se rompe|rompe|stack ?trace")],
  ["frontend", palabra("pantallas?|botones|bot[oó]n|interfaz|css|estilos?|panel(?:es)?|men[uú]s?|modal(?:es)?|layout|frontend|buttons?|screens?|tooltip")],
  ["mecanico", palabra("renombr\\p{L}+|rename|typos?|formate\\p{L}+|reemplaz\\p{L}+ (?:todos?|todas?|cada)|replace (?:all|every)|bump|sub[ií] la versi[oó]n|actualiz[aá] (?:la|las) (?:versi[oó]n|dependencias?)|orden[aá] (?:los )?imports")],
  ["lectura", palabra("audit[aá]|auditor[ií]a|revis[aá]|investig[aá]|analiz[aá]|explic[aá](?:me)?|resum[ií](?:me)?|list(?:á|ame)|cont(?:á|ame)|busc[aá]|le[eé]|review|investigate|analy[sz]e|explain|summari[sz]e")],
  // «haceme», «arreglalo», «ponele», «borrámelo»: el verbo con el pronombre pegado, con tilde o sin ella
  ["codigo-acotado", palabra("(?:arregl[aá]r?|correg[ií]r?|agreg[aá]r?|sum[aá]r?|a[ñn]ad[ií]r?|cre[aá]r?|escrib[ií]r?|hac[eé]r?|cambi[aá]r?|sac[aá]r?|borr[aá]r?|pon[eé]r?|mov[eé]r?|actualiz[aá]r?|migr[aá]r?)(?:me|te|se|nos)?(?:l[aeo]s?)?|fix|implement\\p{L}*|que \\p{L}+|test(?:s|ea|e[aá])?|funci[oó]n|script|add|create|write|make|change|remove|update|build|refactor\\p{L}*")],
];
const EXT_FRENTE = /\.(tsx|jsx|css|scss|qml|vue|svelte|html)$/i;

/** El tipo que se deduce de la tarea y por qué, o null si no hay de dónde agarrarse. */
export function deducirTipo(tarea: string, leer = false): { tipo: string; porque: string } | null {
  if (leer) return { tipo: "lectura", porque: "va con --leer" };
  const p = pedido(tarea);
  // el tipo está en lo primero que se pide; más abajo hay contexto que nombra de todo
  const objetivo = p.objetivo.trim().slice(0, 200);
  const archivos = p.archivos;
  const regla = REGLAS.find(([, re]) => re.test(objetivo));
  const dice = regla ? `dice «${regla[1].exec(objetivo)![0]}»` : "";
  if (regla && ["lectura", "diseno", "debug"].includes(regla[0]) && !(regla[0] === "lectura" && archivos.length && REGLAS.at(-1)![1].test(objetivo))) return { tipo: regla[0], porque: dice };
  const frente = archivos.filter((a) => EXT_FRENTE.test(a));
  if (frente.length && frente.length * 5 >= archivos.length * 2) return { tipo: "frontend", porque: `nombra ${frente[0]}` };
  if (archivos.length >= MUCHOS_ARCHIVOS) return { tipo: "codigo-multi", porque: `nombra ${archivos.length} archivos` };
  if (regla && regla[0] !== "lectura") return { tipo: regla[0], porque: dice };
  if (archivos.length) return { tipo: "codigo-acotado", porque: `nombra ${archivos[0]}` };
  if (regla) return { tipo: regla[0], porque: dice };
  // «apagá n8n»: un pedido que empieza con una orden, aunque el verbo no esté en la lista
  const orden = /^(?:objetivo:\s*)?(\p{L}+(?:[áéí]|[áéí]te|[áéí]lo))(?![\p{L}\p{N}])/iu.exec(objetivo);
  return orden ? { tipo: "codigo-acotado", porque: `dice «${orden[1]}»` } : null;
}

/** El tipo de un pedido que nadie puede aclarar: el de siempre antes de deducirlo. */
export const TIPO_DE_RESPALDO = "codigo-acotado";

/**
 * Para lo que lanza Trama (el MCP, el orquestador): `--tipo` sólo si `pa` no lo va a deducir. Sin él la corrida saldría con error de uso (2) y del otro
 * lado no hay una persona que la repita. Si se deduce no va, así `pa` dice cuál tomó y por qué.
 */
export const tipoSiFalta = (tarea: string, leer = false): string[] => (deducirTipo(tarea, leer) ? [] : ["--tipo", TIPO_DE_RESPALDO]);

const corto = (t: string) => {
  const u = t.replace(/[*_`]+/g, "").replace(/\s+/g, " ").trim();
  return u.length > 90 ? `${u.slice(0, 89).trimEnd()}…` : u;
};

/**
 * ¿El pedido trae a las claras varias partes? Los pedazos sugeridos (2 o más) y por qué, o null. Son partes: más de un «Objetivo», una lista de
 * 4 o más cosas en lo que se pide (los «Pasos» de una misma cosa no cuentan) o muchos archivos de muchas carpetas.
 */
export function variasPartes(tarea: string): { porque: string; pedazos: string[] } | null {
  const objetivos = secciones(tarea).filter((s) => s.nombre === "objetivo");
  if (objetivos.length > 1) return { porque: `trae ${objetivos.length} «Objetivo»`, pedazos: objetivos.map((s) => corto(s.texto.trim().split("\n")[0]!)) };
  const { objetivo, archivos } = pedido(tarea);
  // sin las secciones del brief, una lista puede ser contexto: sólo cuenta la que está en el «Objetivo», o en un pedido que es sólo eso
  if (archivos.length !== 1 && (objetivos.length || secciones(tarea).length === 1)) {
    const lista = objetivos[0]?.texto ?? objetivo;
    const cosas: string[] = [];
    let enPasos = false;
    for (const l of lista.split("\n")) {
      const item = /^(?:\d{1,3}[.):]|[a-z]\)|[-*•])\s+(\S.*)$/iu.exec(l);
      if (item && !enPasos) cosas.push(corto(item[1]!));
      else if (!item && l.trim() && !/^\s/.test(l)) enPasos = /(?:pasos|steps)[^:]*:\s*$/i.test(l);
    }
    if (cosas.length >= MUCHAS_COSAS) return { porque: `pide ${cosas.length} cosas en una lista`, pedazos: cosas };
  }
  if (archivos.length < MUCHOS_ARCHIVOS) return null;
  const porCarpeta = new Map<string, string[]>();
  for (const a of archivos) {
    const c = a.includes("/") ? a.slice(0, a.lastIndexOf("/")) : ".";
    porCarpeta.set(c, [...(porCarpeta.get(c) ?? []), a]);
  }
  return porCarpeta.size >= MUCHAS_CARPETAS ? { porque: `nombra ${archivos.length} archivos de ${porCarpeta.size} carpetas`, pedazos: [...porCarpeta.values()].map((as) => corto(as.join(", "))) } : null;
}
