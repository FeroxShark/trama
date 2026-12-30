// La terminal con la que corren los comandos de los agentes (líderes y workers) en Windows: PowerShell por defecto, o Git Bash si
// el dueño lo cambió en Ajustes > General. Acá sólo lo que depende de eso: las variables del entorno de `claude` y la línea que el
// líder recibe en el prompt de sistema. Fuera de Windows no cambia nada. Sin efectos al importar: lo prueba tests/terminal-agentes.test.ts.

/** `powershell` (default): Claude Code usa su herramienta PowerShell. `gitbash`: la de siempre, con bash. */
import { orquestacionEfectiva, type CuandoOrq, type OrquestacionEstilo } from "./modelos-tipos.ts";
import type { ReglasLinea } from "./reglas-lider-tipos.ts";

export type TerminalAgentes = "powershell" | "gitbash";
export const TERMINAL_AGENTES_DEFAULT: TerminalAgentes = "powershell";
export const esTerminalAgentes = (x: unknown): x is TerminalAgentes => x === "powershell" || x === "gitbash";

/** La línea que Trama le pasa al líder en su prompt de sistema cuando corre con PowerShell en Windows. */
export const LINEA_POWERSHELL = "En Windows usá PowerShell para los comandos, no bash";

/** Las variables que se suman al entorno de `claude` (líder o worker): sólo en Windows y con PowerShell. */
export function envTerminalAgentes(plat: string, terminal: TerminalAgentes): Record<string, string> {
  return plat === "win32" && terminal === "powershell" ? { CLAUDE_CODE_USE_POWERSHELL_TOOL: "1" } : {};
}

/** La línea del prompt de sistema del líder, o `null` cuando no corresponde (Linux, o Git Bash). */
export const lineaTerminalAgentes = (plat: string, terminal: TerminalAgentes): string | null =>
  plat === "win32" && terminal === "powershell" ? LINEA_POWERSHELL : null;

/**
 * Lo que todo líder de Claude sabe del chat de Trama: dónde aparece una imagen. Un `![](ruta)` se dibuja ahí mismo, grande; una ruta de imagen
 * sólo entre comillas invertidas sale como tarjeta al pie del mensaje (src/hilo/TarjetaRuta.tsx), lejos de lo que la nombra. Y qué rutas se pueden
 * tocar (src/hilo/rutas-mencionadas.ts: absolutas, sin `:línea`; Claude Code por defecto escribe `ruta:línea`). Una sola línea, sin
 * saltos: en Windows puede pasar por cmd.exe (`claude.cmd`).
 */
export const LINEA_CHAT =
  "Tu respuesta se ve en el chat de Trama, que muestra Markdown. Para mostrar una imagen de esta máquina escribí `![descripción](ruta absoluta completa, sin ~)` en su propia línea, justo donde va en el texto: Trama la dibuja ahí, grande. Con el mismo formato pone ahí mismo un audio o un video para escucharlo: nunca los dejes sólo como ruta si la persona los tiene que escuchar, y si pesan más de 20 MB hacé antes una copia liviana (mp3 o m4a; mp4 H.264 con AAC, de 720 de ancho), que suele mirarlos desde el celular. Una ruta de imagen sólo entre comillas invertidas sale como tarjeta al final del mensaje. Para que una ruta de archivo o carpeta se pueda tocar, escribila absoluta (empieza con / o ~/) entre comillas invertidas y sin `:línea` al final (la línea va en el texto: «en la línea 472»); una ruta relativa o con `:número` queda como texto.";

/** Cómo se escribe una ruta absoluta que se pueda tocar. Windows: con unidad (`C:\\...`) o `~\\`; es lo que reconoce `rutas-mencionadas.ts` ahí. */
const ABSOLUTA_POSIX = "(empieza con / o ~/)";
const ABSOLUTA_WINDOWS = "(empieza con la unidad, como `C:\\Users\\...`, o con ~\\)";

/** `LINEA_CHAT` para la plataforma: igual en Linux; en Windows la ruta tocable empieza con la unidad, no con `/`. */
export const lineaChat = (plat: string): string => (plat === "win32" ? LINEA_CHAT.replace(ABSOLUTA_POSIX, ABSOLUTA_WINDOWS) : LINEA_CHAT);

/**
 * Cómo gastar menos cupo, para todo líder de Claude. Sale de medir el uso real (2026-11-26): la mayor parte se va en reescribir caché
 * (subagentes retomados con la caché vencida, chats retomados después de 1 h) y en releer contexto (CLAUDE.md enormes, lecturas de más).
 * Texto fijo, sin datos que cambien: si cambiara, rompería la caché del prompt de sistema. Una sola línea, como `LINEA_CHAT`.
 */
export const LINEA_CACHE =
  "Cupo y caché: cada llamada relee todo el contexto; lo que está en caché cuesta ~1/10 y lo que se escribe o reescribe ~2×. La caché de tu chat dura 1 h; la de un subagente, 5 min. Por eso: no retomes (SendMessage) un subagente parado más de 5 min, que se reescribe entero: lanzá uno nuevo con un brief corto; dale a cada subagente una tarea cerrada que termine de una vez. Leé lo justo: Grep antes que Read, offset/limit en archivos grandes, no releas lo que ya tenés; una imagen ábrela sólo si hace falta verla y después describila en texto en vez de reabrirla. Effort alto y asesor sólo para lo difícil. Si el proyecto te hace perder pasos (CLAUDE.md de más de ~15 KB, muchas búsquedas antes de poder actuar, el mismo archivo releído, archivos gigantes), terminá lo pedido y seguí la guía RUTA_GUIA.";
const GUIA_POSIX = "`~/.claude/skills/trama-orquestar/ordenar-proyecto.md`";
const GUIA_WINDOWS = "`~\\.claude\\skills\\trama-orquestar\\ordenar-proyecto.md`"; // sin `%`: en Windows la línea puede pasar por cmd.exe

/** `LINEA_CACHE` con la ruta de la guía de la plataforma (en Windows, `~\.claude\skills`). */
export const lineaCache = (plat: string): string => LINEA_CACHE.replace("RUTA_GUIA", plat === "win32" ? GUIA_WINDOWS : GUIA_POSIX);

/** Delegar: el líder no edita código de proyectos directo; lo hacen workers de `pa` en ramas disjuntas. Una sola línea (ver `LINEA_CHAT`). */
export const LINEA_DELEGAR =
  "Sos líder de Trama: aunque esta sesión esté abierta en la carpeta de un proyecto, delegá los cambios de código, pruebas o interfaz a workers de pa (con la herramienta MCP lanzar_worker o pa <proyecto> --async --tipo <tipo>) sobre archivos disjuntos e integrá sus ramas al terminar; reservá tus ediciones directas sólo para respuestas rápidas o ajustes triviales de 1 archivo.";

/** Avances en vivo: el líder cuenta cada hallazgo o worker lanzado apenas ocurre (la Fase 2 de la ventana; configurable). Una sola línea. */
export const LINEA_AVANCES =
  "Avances en vivo: en tareas de varios pasos o al lanzar workers, escribí 1 línea corta con cada hallazgo concreto o worker lanzado apenas ocurra, sin repetirlo al cierre.";

/** Modo orquestador: las tareas no triviales van por `encargar_orquestador`, no por workers directos. Una sola línea. */
export const LINEA_ORQUESTADOR =
  "Modo orquestador activo: para tareas no triviales de un proyecto, prepará un encargo acotado (objetivo, restricciones textuales y verificación) y delegalo con encargar_orquestador en vez de abrir workers directo; si vuelve en estado consulta con observaciones u opciones, trasladáselo a la persona y retomá el mismo id con su decisión.";

/** Con `modo: "propia"`: Trama no dice cómo repartir. */
export const LINEA_PROPIA =
  "Sos líder de Trama. La persona usa su propia forma de repartir el trabajo: seguí sus reglas (sus instrucciones, CLAUDE.md, AGENTS.md o skills) sobre cuándo, cómo y con qué repartir.";

/** Con `modo: "ninguna"` o `estilo: "solo"`. */
export const LINEA_SOLO = "Sos líder de Trama. Hacé vos el trabajo en este chat: no lances workers salvo que la persona te lo pida.";

const CUANDO: Record<Exclude<CuandoOrq, "texto">, string> = {
  pedido: "hacé vos el trabajo en este chat y repartilo sólo cuando la persona te lo pida",
  grande: "repartí cuando el trabajo sea grande (varios archivos, partes que pueden ir en paralelo o pruebas largas); lo chico hacelo vos",
  siempre:
    "repartí todo cambio de código, pruebas o interfaz, aunque la sesión esté abierta en la carpeta del proyecto; reservá tus ediciones directas para respuestas rápidas o ajustes triviales de 1 archivo",
};

/**
 * La línea de delegar que sale de `orquestacion`. `propia`: hay algo elegido distinto de lo de siempre (los prefacios sacan entonces su propio
 * mandato de delegar). `orquestador`: si además puede ir `LINEA_ORQUESTADOR`. Sin nada elegido, `LINEA_DELEGAR` tal cual.
 */
export function lineaDelegar(cfg?: OrquestacionEstilo | null): { linea: string; elegida: boolean; orquestador: boolean } {
  const o = orquestacionEfectiva(cfg);
  if (o.modo === "propia") return { linea: LINEA_PROPIA, elegida: true, orquestador: false };
  if (o.modo === "ninguna" || o.estilo === "solo") return { linea: LINEA_SOLO, elegida: true, orquestador: false };
  if (o.estilo === "equilibrado" && cfg?.cuando === undefined && cfg?.ayudantes === undefined) return { linea: LINEA_DELEGAR, elegida: false, orquestador: true };
  // Las comillas dobles no pasan por cmd.exe (`claude.cmd` en Windows): van simples.
  const cuando = o.cuando === "texto" ? `la persona decidió así cuándo repartir: «${o.cuando_texto.replaceAll('"', "'")}»` : CUANDO[o.cuando];
  return {
    linea: `Sos líder de Trama: ${cuando}. Para repartir usá workers de pa (con la herramienta MCP lanzar_worker o pa <proyecto> --async --tipo <tipo>), hasta ${o.ayudantes} a la vez, sobre archivos disjuntos, e integrá sus ramas al terminar.`,
    elegida: true,
    orquestador: true,
  };
}

/**
 * Lo que escribió la persona, apto para la línea: en Windows puede pasar por cmd.exe (`claude.cmd`), que no admite comillas dobles ni `%`.
 * Los saltos de línea ya vienen sacados (reglas-lider.ts).
 */
const segura = (plat: string, s: string): string => (plat === "win32" ? s.replaceAll('"', "'").replaceAll("%", "％") : s);

/** La regla de caché: la de fábrica, la que escribió la persona o ninguna si la apagó. */
export const lineaCacheDe = (plat: string, r?: ReglasLinea): string | null =>
  r?.cache.activa === false ? null : r?.cache.texto ? segura(plat, r.cache.texto) : lineaCache(plat);

/** El texto de avances (si va o no lo decide `avances_vivo`). */
export const lineaAvancesDe = (plat: string, r?: ReglasLinea): string => (r?.avances ? segura(plat, r.avances) : LINEA_AVANCES);

/** Las reglas que agregó la persona, o `null` sin ninguna prendida. */
export const lineaPropias = (plat: string, r?: ReglasLinea): string | null =>
  r?.propias.length ? segura(plat, `Reglas propias de la persona: ${r.propias.map((t) => (/[.!?…:;]$/.test(t) ? t : `${t}.`)).join(" ")}`) : null;

/**
 * El recordatorio de las reglas de Trama que se re-inyecta tras `/compact` (Gemini, ChatGPT): delegar con `pa`, formato del chat y,
 * si corresponden, avances, modo orquestador y las reglas propias. Un bloque de una sola línea, sin `%` (en Windows puede pasar por cmd.exe).
 */
export const recordatorioLiderPostCompact = (plat: string, opts?: { avances?: boolean; orquestador?: boolean; orquestacion?: OrquestacionEstilo; reglas?: ReglasLinea }): string => {
  const d = lineaDelegar(opts?.orquestacion);
  return [
    "Recordatorio de Trama (seguí valiendo tras compactar):",
    d.linea,
    lineaChat(plat),
    opts?.avances ? lineaAvancesDe(plat, opts.reglas) : null,
    opts?.orquestador && d.orquestador ? LINEA_ORQUESTADOR : null,
    lineaPropias(plat, opts?.reglas),
  ]
    .filter(Boolean)
    .join(" ");
};

/**
 * El agregado al prompt de sistema de un líder de Claude: lo del chat, cómo ahorrar cupo y, en Windows con PowerShell, la línea de la terminal.
 * Con `extra` (sólo en líderes que lo piden) suma delegar con `pa` (según `orquestacion`, ver `lineaDelegar`), avances y/o modo orquestador.
 * `reglas`: lo que la persona cambió o agregó (reglas-lider.ts). Sin nada de eso, lo de siempre, byte por byte.
 */
export const lineaSistemaLider = (
  plat: string,
  terminal: TerminalAgentes,
  extra?: { avances?: boolean; delegar?: boolean; orquestador?: boolean; orquestacion?: OrquestacionEstilo },
  reglas?: ReglasLinea,
): string => {
  const d = extra ? lineaDelegar(extra.orquestacion) : null;
  return [
    lineaChat(plat),
    lineaCacheDe(plat, reglas),
    extra?.delegar ? d!.linea : null,
    extra?.avances ? lineaAvancesDe(plat, reglas) : null,
    extra?.orquestador && d!.orquestador ? LINEA_ORQUESTADOR : null,
    lineaPropias(plat, reglas),
    lineaTerminalAgentes(plat, terminal),
  ]
    .filter(Boolean)
    .join(" ");
};
