// El contexto del usuario para un líder local (llama-server): lo que un líder Claude recibe solo (los CLAUDE.md, el índice de la
// memoria y la salida de los hooks SessionStart) y un modelo local, con `--bare`, no. Se arma al lanzar su proceso y va en el
// `--system-prompt` (`argvLider`). Sin workers: se sacan las secciones de jefe / `pa` / tabla de modelos de lo que se carga
// (por encabezado, no por texto copiado: sigue los cambios de los archivos). Sin GPU ni red: sólo archivos y el hook del usuario.
import { execFile } from "node:child_process";
import { access, readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { entornoLider } from "./lider-arma.ts";
import { deDueno, dueno } from "./dueno.ts";
import { shellDe } from "./procesos.ts";
import { importaAgents, resolverImports, sinImportAgents } from "./instrucciones-md.ts";
import { CHARS_POR_TOKEN, tokensAprox } from "./contexto-sesion.ts";
import { secretoEn } from "./cli/pa/motores/privacidad.ts";
import type { OrquestacionEstilo } from "./modelos-tipos.ts";
import { skillsFueraPorModo } from "./presets-tipos.ts";
import type { ReglasLinea } from "./reglas-lider-tipos.ts";
import { LINEA_ORQUESTADOR, lineaAvancesDe, lineaCacheDe, lineaDelegar, lineaChat, lineaPropias, lineaTerminalAgentes, TERMINAL_AGENTES_DEFAULT } from "./terminal-agentes.ts";

/** Los encabezados que no le tocan a un local: él no delega (no hay `pa`) ni elige workers. */
export const ENCABEZADOS_FUERA = /^(jefe|modelos)\b/i;

export { CHARS_POR_TOKEN, tokensAprox as tokensDe } from "./contexto-sesion.ts";

/** Tope de todo el contexto: ~15k tokens para locales (y nunca más de un cuarto de `-c`), ~20k para líderes cloud (`perfil: "gemini"`). */
export const TOPE_TOKENS = 15000;
export const TOPE_TOKENS_CLOUD = 20000;
export const topeParaCtx = (ctx: number, perfil?: "gemini") =>
  Math.max(1000, Math.min(perfil === "gemini" ? TOPE_TOKENS_CLOUD : TOPE_TOKENS, Math.floor(ctx / 4)));

/** Lo que más importa va primero y se recorta al final: trato + seguridad (CLAUDE.md del usuario), tablero (hook), memoria, proyecto. */
const TOPE_PARTE = { usuario: 1500, hook: 2500, memoria: 2000 };

/** Módulo `path` para operar sobre rutas de otra plataforma en tests o Windows real (unidad `C:\` o UNC `\\`). */
const esRutaWin = (p: string) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith("\\\\");
function pathDe(plat: string | undefined, ...rutas: string[]): typeof path {
  if (plat === "win32") return path.win32;
  if (plat === "linux" || plat === "darwin") return path.posix;
  return rutas.some(esRutaWin) ? path.win32 : path;
}

/** El texto sin las secciones cuyo encabezado (cualquier nivel) es de `fuera`, hasta el próximo encabezado del mismo nivel o mayor. */
export function sinSecciones(md: string, fuera: RegExp = ENCABEZADOS_FUERA): string {
  const out: string[] = [];
  let nivel = 0; // > 0: dentro de una sección que se descarta
  let cerca = false;
  for (const l of md.split("\n")) {
    if (/^\s*(```|~~~)/.test(l)) cerca = !cerca;
    const h = cerca ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) {
      if (nivel && h[1].length <= nivel) nivel = 0;
      if (!nivel && fuera.test(h[2].replace(/[`*_]/g, ""))) nivel = h[1].length;
    }
    if (!nivel) out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Recorta en un límite de línea a `tokens`; dice dónde está lo entero. */
export function recortar(texto: string, tokens: number, donde: string): string {
  if (tokensAprox(texto) <= tokens) return texto;
  const aviso = `\n[recortado por el tamaño; el archivo entero: ${donde}]`;
  const corte = texto.slice(0, Math.max(0, tokens - tokensAprox(aviso)) * CHARS_POR_TOKEN);
  const fin = corte.lastIndexOf("\n");
  return (fin > 0 ? corte.slice(0, fin) : corte).trimEnd() + aviso;
}

/** La carpeta de configuración de Claude Code: `CLAUDE_CONFIG_DIR` (del `env` dado) o `~/.claude`. */
export const claudeDe = (home: string, env?: Record<string, string | undefined>, plat?: string): string => {
  const P = pathDe(plat, home);
  return env?.CLAUDE_CONFIG_DIR || P.join(home, ".claude");
};

/** La carpeta de memoria de Claude Code para un cwd: todo lo que no es letra o número, un guión. */
export const memoriaDe = (home: string, cwd: string, env?: Record<string, string | undefined>, plat?: string) => {
  const P = pathDe(plat, home, cwd);
  return P.join(claudeDe(home, env, plat), "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), "memory", "MEMORY.md");
};

/** Los CLAUDE.md que Claude Code cargaría: de `~` hacia el cwd (si el cwd está bajo `~`; si no, sólo el del cwd). */
export function carpetasDe(home: string, cwd: string, plat?: string): string[] {
  const P = pathDe(plat, home, cwd);
  const rel = P.relative(home, cwd);
  if (rel === ".." || rel.startsWith(".." + P.sep) || P.isAbsolute(rel)) return [cwd];
  const out = [home];
  let d = home;
  for (const p of rel.split(P.sep).filter(Boolean)) out.push((d = P.join(d, p)));
  return out;
}

const MAX_HOOK_BYTES = 200_000;

/** Corre un comando de hook como Claude Code (por `sh -c`; en Windows `cmd /c`, el JSON del evento por stdin); nunca falla ni pasa de `timeout`. */
function correrHook(comando: string, cwd: string, home: string, env: Record<string, string | undefined>, timeoutMs: number): Promise<string> {
  return new Promise((ok) => {
    const entrada = JSON.stringify({ hook_event_name: "SessionStart", source: "startup", cwd });
    const sh = shellDe("sh", comando, env);
    const p = execFile(sh.file, sh.args, { cwd, env: { ...env, HOME: home, CLAUDE_PROJECT_DIR: cwd }, timeout: timeoutMs, maxBuffer: MAX_HOOK_BYTES, windowsHide: true, windowsVerbatimArguments: sh.verbatim }, (err, stdout) => {
      ok(err ? "" : String(stdout));
    });
    p.stdin?.on("error", () => {});
    p.stdin?.end(entrada);
  });
}

/** Lo que un hook dijo: su stdout, o el `additionalContext` si contestó JSON. */
export function textoDeHook(salida: string): string {
  const s = salida.trim();
  if (!s.startsWith("{")) return s;
  try {
    const j = JSON.parse(s);
    const c = j?.hookSpecificOutput?.additionalContext ?? j?.additionalContext;
    return typeof c === "string" ? c.trim() : "";
  } catch {
    return s;
  }
}

/** Los comandos de SessionStart de `~/.claude/settings.json` (los que aplican a un arranque: sin matcher, o `startup`). */
export async function hooksDeArranque(home: string, leer: (ruta: string) => Promise<string | null>, env?: Record<string, string | undefined>, plat?: string): Promise<string[]> {
  const P = pathDe(plat, home);
  const t = await leer(P.join(claudeDe(home, env, plat), "settings.json"));
  if (!t) return [];
  try {
    const grupos = JSON.parse(t)?.hooks?.SessionStart;
    if (!Array.isArray(grupos)) return [];
    const out: string[] = [];
    for (const g of grupos) {
      if (g?.matcher && !new RegExp(`^(${g.matcher})$`).test("startup")) continue;
      for (const h of g?.hooks ?? []) if (h?.type === "command" && typeof h.command === "string") out.push(h.command);
    }
    return out;
  } catch {
    return [];
  }
}

export type DepsContexto = {
  leer: (ruta: string) => Promise<string | null>;
  hook: (comando: string, cwd: string) => Promise<string>;
};

const leerODejar = (ruta: string) => readFile(ruta, "utf8").catch(() => null);

/** Una parte del contexto: lo que quedó (`tokens`) y, si se recortó o no entró, cuántos tokens se cortaron (`cortados`). */
export type Parte = { titulo: string; tokens: number; recortado: boolean; cortados: number };
export type Contexto = { texto: string; partes: Parte[]; tokens: number };

/**
 * El contexto del usuario para un líder local en `cwd` (por defecto `home`), con `ctx` tokens de contexto cargado. Cada parte
 * va bajo su título y recortada a su tope; en total, `topeParaCtx(ctx)`. Una parte que no existe no aparece.
 */
export async function armarContexto(x: {
  /** Desde lejos: qué `@archivo` se pueden meter (zona-remota.ts). */
  puede?: (real: string) => boolean;
  home: string;
  cwd?: string;
  ctx: number;
  env?: Record<string, string | undefined>;
  deps?: Partial<DepsContexto>;
  /** `gemini`: un líder de agy, que sí delega con `pa` y no lee CLAUDE.md: sus secciones de jefe se quedan. Sólo decide eso; la memoria no depende del perfil. */
  perfil?: "gemini";
  /**
   * Si van la memoria del dueño (`MEMORY.md`) y la salida de los hooks de arranque (la ficha del tablero). Es el interruptor del motor en
   * `memoria_compartida` de modelos.json (Ajustes > Modelos > Memoria compartida); sin decirlo vale `true`: todo motor la recibe, y lo que se
   * manda llega al proveedor de ese motor. Apagado, esas dos partes no salen de la máquina por este camino.
   */
  compartir?: boolean;
  /**
   * `true` para motores que ya leen `AGENTS.md` del proyecto nativamente (`agy` y `codex`): omite stubs `@AGENTS.md`, quita esa línea si
   * `CLAUDE.md` trae contenido propio y no agrega `AGENTS.md` aparte. `false` por defecto (local, dsh, opencode).
   */
  leeAgentsNativo?: boolean;
  /** Plataforma para armar rutas (`path.win32` en `"win32"`). Por defecto, la del proceso (o `win32` si las rutas tienen unidad). */
  plat?: string;
}): Promise<Contexto> {
  const home = x.home;
  const cwd = x.cwd || home;
  const P = pathDe(x.plat, home, cwd);
  const leer = x.deps?.leer ?? leerODejar;
  const hook = x.deps?.hook ?? ((c: string, d: string) => correrHook(c, d, home, entornoLider(x.env ?? process.env, home), 5000));
  const gemini = x.perfil === "gemini";
  const compartir = x.compartir !== false;
  const leeAgentsNativo = x.leeAgentsNativo === true;
  const fuera = gemini ? /(?!)/ : ENCABEZADOS_FUERA;
  const total = topeParaCtx(x.ctx, x.perfil);
  let libre = total;
  const partes: Contexto["partes"] = [];
  const bloques: string[] = [];
  /** Agrega la parte y devuelve el texto que quedó de verdad (recortado si hizo falta; `""` si no entró). */
  const poner = (titulo: string, cuerpo: string, tope: number, donde: string, reservado = 0): string => {
    const limpio = cuerpo.trim();
    if (!limpio) return "";
    const disponible = Math.max(0, libre - reservado);
    const cupo = Math.min(tope, disponible);
    const tokensOrig = tokensAprox(limpio);
    const avisoMin = tokensAprox(`\n[recortado por el tamaño; el archivo entero: ${donde}]`);
    // Sin lugar (o no entra ni un renglón además del aviso): no entra, pero se anota todo lo cortado para que el panel lo diga.
    if (cupo <= 0 || (tokensOrig > cupo && cupo <= avisoMin)) {
      partes.push({ titulo, tokens: 0, recortado: true, cortados: tokensOrig });
      return "";
    }
    const t = recortar(limpio, cupo, donde);
    const tokens = tokensAprox(t);
    libre = Math.max(0, libre - tokens);
    const recortado = t !== limpio;
    partes.push({ titulo, tokens, recortado, cortados: recortado ? Math.max(0, tokensOrig - tokens) : 0 });
    bloques.push(`## ${titulo}\n${t}`);
    return t;
  };

  // Un `@archivo` suelto en su línea (el import de Claude Code: CLAUDE.md que sólo dice `@AGENTS.md`) se reemplaza por el contenido del archivo,
  // un nivel y dentro de su carpeta: un modelo que no sigue imports no puede quedar sin las instrucciones del proyecto.
  const conImports = async (ruta: string, texto: string | null) => (texto ? await resolverImports(texto, P.dirname(ruta), x.puede).catch(() => texto) : (texto ?? ""));

  type BloqueProyecto = { titulo: string; cuerpo: string; donde: string };
  type PlanDir = {
    archivos: BloqueProyecto[];
    agents?: BloqueProyecto & { crudo: string; forzado: boolean };
  };

  // Carpetas del proyecto (de `~` hacia `cwd` sin repetir `~`; si `cwd` está fuera de `~`, sólo `cwd`). Se leen antes para reservar su cupo.
  const proyectoDirs = carpetasDe(home, cwd, x.plat).filter((d) => P.relative(home, d) !== "");
  const planesProyecto: PlanDir[] = await Promise.all(
    proyectoDirs.map(async (dir) => {
      const claudeRuta = P.join(dir, "CLAUDE.md");
      const claudeDotRuta = P.join(dir, ".claude", "CLAUDE.md");
      const claudeLocalRuta = P.join(dir, "CLAUDE.local.md");
      const agentsRuta = P.join(dir, "AGENTS.md");
      const [claudeRaw, claudeDotRaw, claudeLocalRaw, agentsRaw] = await Promise.all([
        leer(claudeRuta),
        leer(claudeDotRuta),
        leer(claudeLocalRuta),
        leer(agentsRuta),
      ]);
      const hayAgents = Boolean(agentsRaw?.trim());
      let huboImportAgents = false;
      const archivos: BloqueProyecto[] = [];
      const entradas: Array<readonly [string, string, string | null, boolean]> = [
        [claudeRuta, `CLAUDE.md de ${dir}`, claudeRaw, true],
        [claudeDotRuta, `.claude/CLAUDE.md de ${dir}`, claudeDotRaw, false],
        [claudeLocalRuta, `CLAUDE.local.md de ${dir}`, claudeLocalRaw, true],
      ];
      for (const [ruta, titulo, raw, enRaizDir] of entradas) {
        if (raw === null) continue;
        let fuente = raw;
        if (enRaizDir && hayAgents && importaAgents(raw)) {
          huboImportAgents = true;
          // Si existe AGENTS.md, sacamos el `@AGENTS.md` del CLAUDE.md: con `leeAgentsNativo` el motor ya lo lee solo (si era stub se omite);
          // sin `leeAgentsNativo`, AGENTS.md se inyecta aparte una sola vez (con sus propios imports resueltos, evitando duplicados).
          fuente = sinImportAgents(raw);
          if (!fuente) continue;
        }
        const cuerpo = sinSecciones(await conImports(ruta, fuente), fuera);
        if (cuerpo.trim()) archivos.push({ titulo, cuerpo, donde: ruta });
      }
      let agents: PlanDir["agents"];
      if (!leeAgentsNativo && hayAgents) {
        const cuerpo = sinSecciones(await conImports(agentsRuta, agentsRaw), fuera);
        const crudo = sinSecciones(agentsRaw!, fuera).trim();
        if (cuerpo.trim()) {
          const yaCubierto =
            !huboImportAgents &&
            archivos.some((a) => a.cuerpo.includes(cuerpo.trim()) || (crudo !== "" && a.cuerpo.includes(crudo)));
          agents = {
            titulo: `AGENTS.md de ${dir} (instrucciones del proyecto para todos los modelos)`,
            cuerpo,
            crudo,
            donde: agentsRuta,
            forzado: huboImportAgents || !yaCubierto,
          };
        }
      }
      return { archivos, agents };
    }),
  );

  // Reservamos cupo para las instrucciones del proyecto para que global + home + hooks + memoria nunca lo dejen en 0 tokens.
  const necesitaProyecto = planesProyecto.reduce(
    (s, p) => s + p.archivos.reduce((a, f) => a + tokensAprox(f.cuerpo.trim()), 0) + (p.agents?.forzado ? tokensAprox(p.agents.cuerpo.trim()) : 0),
    0,
  );
  const pisoProyecto = gemini ? Math.max(Math.floor(total * 0.4), Math.min(6000, Math.floor(total * 0.5))) : Math.floor(total * 0.4);
  const reservaProyecto = Math.min(necesitaProyecto, pisoProyecto);

  const global = P.join(claudeDe(home, x.env, x.plat), "CLAUDE.md");
  poner(`Reglas globales ${deDueno()}`, sinSecciones(await conImports(global, await leer(global)), fuera), TOPE_PARTE.usuario, global, reservaProyecto);

  // El `CLAUDE.md` de `~` (trato, seguridad, tablero) va siempre, incluso si `cwd` está fuera de `~` (p. ej. otro disco en Windows).
  const homeClaude = P.join(home, "CLAUDE.md");
  poner("CLAUDE.md de ~", sinSecciones(await conImports(homeClaude, await leer(homeClaude)), fuera), 4000, homeClaude, reservaProyecto);
  const homeLocal = P.join(home, "CLAUDE.local.md");
  poner("CLAUDE.local.md de ~", sinSecciones(await conImports(homeLocal, await leer(homeLocal)), fuera), 2000, homeLocal, reservaProyecto);

  const salidas = !compartir ? [] : await Promise.all((await hooksDeArranque(home, leer, x.env, x.plat)).map((c) => hook(c, cwd).then(textoDeHook, () => "")));
  poner("Tablero y estado al arrancar (salida de los hooks de arranque)", salidas.filter(Boolean).join("\n"), TOPE_PARTE.hook, "`tablero resumen`", reservaProyecto);

  const mem = memoriaDe(home, cwd, x.env, x.plat);
  const memoria = !compartir ? "" : ((await leer(mem)) ?? "");
  // Una línea con pinta de clave, mail o teléfono no sale de la máquina (el mismo filtro que la memoria de los workers, `cli/pa/motores/prompt.ts`).
  poner(`Memoria sobre ${dueno()} (índice; cada archivo está en ${P.dirname(mem)}${P.sep}, leelo si hace falta)`, memoria.split("\n").slice(0, 200).filter((l) => secretoEn(l) === "").join("\n"), TOPE_PARTE.memoria, mem, reservaProyecto);

  for (const plan of planesProyecto) {
    const incluidos: string[] = [];
    for (const a of plan.archivos) {
      const inc = poner(a.titulo, a.cuerpo, libre, a.donde);
      if (inc) incluidos.push(inc);
    }
    if (plan.agents) {
      // Lo que se compara con AGENTS.md es lo que quedó de verdad: si un CLAUDE.md sin `@AGENTS.md` se recortó antes de sus reglas, va aparte.
      const yaEsta =
        !plan.agents.forzado &&
        incluidos.some((t) => t.includes(plan.agents!.cuerpo.trim()) || (plan.agents!.crudo !== "" && t.includes(plan.agents!.crudo)));
      if (!yaEsta) poner(plan.agents.titulo, plan.agents.cuerpo, libre, plan.agents.donde);
    }
  }

  return { texto: bloques.length ? `# Contexto ${deDueno()} (cargado al arrancar este líder)\n\n${bloques.join("\n\n")}` : "", partes, tokens: total - libre };
}

/** Lo del prompt que manda a delegar, y cómo queda cuando la persona eligió otra cosa (`orquestacion`). */
const MANDATO_DELEGAR = "coordinás y delegás el trabajo de código, pruebas o interfaz a workers con `pa` o la herramienta MCP lanzar_worker (que los corre en worktrees propios).";
const MANDATO_NEUTRO = "para repartir trabajo tenés workers con `pa` o la herramienta MCP lanzar_worker (que los corre en worktrees propios); cuándo usarlos lo dice la regla de reparto de más abajo.";
const MANDATO_NO_TOCAR = " No toques vos el código de un proyecto: delegá.";

/**
 * Lo que se le dice a un líder de Gemini antes de su primer mensaje (agy no lee CLAUDE.md ni sabe de `pa`): quién es, que
 * delega con `pa` y los CLAUDE.md de la persona tal cual (con la sección del jefe). El skill de orquestación lo ve solo
 * (el plugin `pa-worker` enlaza `~/.claude/skills`), y se le avisa.
 */
export const PROMPT_GEMINI = [
  "Sos un líder de Trama (una app para manejar workers de `pa` y chatear con sus líderes) y corrés como Gemini dentro de `agy`, no como Claude.",
  `Sos un líder de Trama (aunque tu sesión esté abierta dentro de un proyecto): ${MANDATO_DELEGAR} \`pa\` está en el PATH de tu herramienta de comandos (\`pa --help\` explica cómo se usa).`,
  "Cómo delegar, en corto (esto vale aunque no tengas ningún skill):",
  "- `pa <proyecto> --tipo <tipo> \"<tarea>\"` lanza un worker adentro del proyecto y espera su resultado (RESULTADO / ARCHIVOS / DECISION). Tipos: mecanico, lectura, codigo-acotado, codigo-multi, frontend, diseno, debug. Sin `-m`, `pa` elige el modelo según el tipo.",
  "- Varias tareas a la vez, o una larga: `pa <proyecto> --async --tipo <tipo> \"<tarea>\"` imprime el id; después `pa --esperar <proyecto> --id <id>` (o `pa --esperar-todos`) trae el resultado.",
  "- `<proyecto>` es uno de los que muestra `pa --proyectos`. Si no está, no inventes el nombre: si sabés cuál es su carpeta, anotala con `pa --proyecto-alta \"<carpeta>\"`; si no, preguntásela a la persona.",
  `- Lo que hace un worker queda en una rama: no está en main hasta \`pa <proyecto> --integrar <id>\`.${MANDATO_NO_TOCAR}`,
  "Antes de forzar un modelo con `-m`, mirá `reparto --resumen` (los modelos habilitados con su id para `-m`, inteligencia, costo, si son gratis, cuánto cupo les queda y cuándo se reinicia): `reparto` ya prefiere los planes que se reinician pronto con cupo de sobra, y los gratis cuando el cupo escasea. Lo normal es no pasar `-m`.",
  "Cuidá el cupo semanal de las suscripciones que la persona tenga (los workers gastan de ellas; no des por hecho cuáles son, `reparto` ya elige entre las que hay): `pa --plan ver` muestra el ritmo de la semana y los avisos. Si dice que no va a trabajar uno o más días (\"mañana no estoy\", \"me voy hasta el viernes\"), corré `pa --plan ausente <AAAA-MM-DD>[,..]` (también `hoy`, `manana`, `A..B`); si quiere gastar más o ahorrar, `pa --plan gastar` o `pa --plan ahorrar` (sólo hoy; con una fecha o `reinicio`, hasta ahí); `pa --plan borrar` lo deshace y todo vence solo. Después contale en una frase qué cambió (el ritmo antes y después que imprime el comando) y qué harán los workers (más suscripción hoy, o más modelos gratis).",
  "Si tenés el skill `trama-orquestar` (`~/.claude/skills/trama-orquestar/SKILL.md`), leelo con view_file antes de delegar algo más que lo básico: dice qué modelo y `--tipo` conviene, cómo integrar y cómo seguir a un worker.",
  "Tus herramientas son las de agy (comandos, archivos, búsqueda). Contestá en el idioma en que te escriben, claro y al grano, y contá qué hiciste.",
  "Antes de algo que no se deshace (borrar, sobrescribir, publicar), preguntá. Las reglas de abajo son los CLAUDE.md de esta persona: valen tal cual.",
].join("\n");

/** La skill genérica del producto: la del prompt de arriba y la que se usa si no hay otra. */
export const SKILL_GENERICA = "trama-orquestar";

/**
 * Qué skill de orquestación existe en `home`: la propia de la persona (otra `<algo>-orquestar` en `~/.claude/skills`, con
 * su SKILL.md; la primera por orden alfabético) manda; si no hay, la genérica del producto (`trama-orquestar`).
 */
export async function skillOrquestar(home: string, env?: Record<string, string | undefined>): Promise<string> {
  const dir = path.join(claudeDe(home, env), "skills");
  const nombres = (await readdir(dir).catch(() => [] as string[])).filter((n) => n.endsWith("-orquestar") && n !== SKILL_GENERICA).sort();
  for (const n of nombres) if (await access(path.join(dir, n, "SKILL.md")).then(() => true, () => false)) return n;
  return SKILL_GENERICA;
}

/**
 * Lo mismo para un líder de DeepSeek Harness (`dsh`, que tampoco lee CLAUDE.md): el prompt de Gemini con lo que cambia (quién corre y
 * con qué herramientas). Misma regla de privacidad: la memoria y la ficha del tablero van si el interruptor del motor (`memoria_compartida` de modelos.json) está prendido, que es lo normal; el modelo puede ser de un servicio en la nube y ese servicio las recibe.
 */
export const PROMPT_DSH = PROMPT_GEMINI.split("\n")
  .map((l) =>
    l.startsWith("Sos un líder de Trama (una app")
      ? "Sos un líder de Trama (una app para manejar workers de `pa` y chatear con sus líderes) y corrés dentro de DeepSeek Harness (`dsh`), no como Claude."
      : l.startsWith("Tus herramientas son")
        ? "Tus herramientas son las de dsh (bash, read, write, edit, glob, grep y la web). Contestá en el idioma en que te escriben, claro y al grano, y contá qué hiciste."
        : l.replaceAll("view_file", "read"),
  )
  .join("\n");

/** `avances` (por defecto sí) y `orquestador` (por defecto no) son las reglas opcionales de Trama; `plat` por defecto la del proceso. */
type EntradaPrefacio = {
  /** Desde lejos: qué `@archivo` se pueden meter (zona-remota.ts). */
  puede?: (real: string) => boolean;
  home: string;
  cwd?: string;
  pa?: string;
  env?: Record<string, string | undefined>;
  deps?: Partial<DepsContexto>;
  compartir?: boolean;
  avances?: boolean;
  orquestador?: boolean;
  /** `orquestacion` de modelos.json: cómo reparte (ver `lineaDelegar`). Sin nada elegido, el prefacio de siempre. */
  orquestacion?: OrquestacionEstilo;
  /** Lo que la persona cambió o agregó de las reglas (reglas-lider.ts). */
  reglas?: ReglasLinea;
  plat?: string;
};

/** El nombre de la parte con las instrucciones fijas de Trama (el prompt del motor): va primero en el desglose del panel. */
export const PARTE_INSTRUCCIONES = "Instrucciones de Trama para este motor";

/** El prefacio y sus partes: lo mismo que se le manda al motor, medido pieza por pieza (el prompt fijo y cada parte de `armarContexto`). */
async function armarPrefacio(prompt: string, x: EntradaPrefacio, leeAgentsNativo = false): Promise<{ texto: string; partes: Parte[] }> {
  const plat = x.plat ?? process.platform;
  const c = await armarContexto({ home: x.home, cwd: x.cwd, ctx: 80000, perfil: "gemini", compartir: x.compartir, env: x.env, deps: x.deps, leeAgentsNativo, plat: x.plat, puede: x.puede }).catch(() => null);
  const skill = await skillOrquestar(x.home, x.env);
  const reparto = lineaDelegar(x.orquestacion);
  // Con una forma de repartir elegida, el prompt no puede además mandar a delegar siempre: eso lo dice la línea.
  let propio = reparto.elegida ? prompt.replace(MANDATO_DELEGAR, MANDATO_NEUTRO).replace(MANDATO_NO_TOCAR, "") : prompt;
  // Con la forma propia (o ninguna) no se le manda leer la skill de reparto de Trama. La de la persona, si la tiene, sí.
  if (skill === SKILL_GENERICA && skillsFueraPorModo(x.orquestacion?.modo).length) propio = propio.split("\n").filter((l) => !l.startsWith("Si tenés el skill")).join("\n");
  const base = skill === SKILL_GENERICA ? propio : propio.replaceAll(SKILL_GENERICA, skill);
  const conPa = x.pa && path.isAbsolute(x.pa) ? `${base}\nSi un comando dice "pa: command not found", \`pa\` está en \`${x.pa}\`: llamalo con esa ruta.` : base;
  // Las reglas de Trama para todo líder que no es Claude: formato del chat, cuidado de caché, avances (por defecto), modo orquestador (si está) y PowerShell en Windows.
  // La guía de `lineaCache` es de la skill genérica: si la persona tiene la suya, se nombra esa (como en el resto del prompt).
  // La skill de la persona reemplaza a la genérica en lo de Trama, nunca dentro de lo que escribió ella.
  const deTrama = (l: string | null) => (l ?? "").replaceAll(SKILL_GENERICA, skill);
  const reglas = [
    deTrama(lineaChat(plat)),
    deTrama(lineaCacheDe(plat, x.reglas)),
    reparto.elegida ? deTrama(reparto.linea) : "",
    x.avances !== false ? lineaAvancesDe(plat, x.reglas) : "",
    x.orquestador === true && reparto.orquestador ? deTrama(LINEA_ORQUESTADOR) : "",
    lineaPropias(plat, x.reglas),
    lineaTerminalAgentes(plat, TERMINAL_AGENTES_DEFAULT),
  ]
    .filter(Boolean)
    .join(" ");
  const instrucciones = `${conPa}\n\n${reglas}`;
  return {
    texto: c?.texto ? `${instrucciones}\n\n${c.texto}` : instrucciones,
    partes: [{ titulo: PARTE_INSTRUCCIONES, tokens: tokensAprox(instrucciones), recortado: false, cortados: 0 }, ...(c?.partes ?? [])],
  };
}

const prefacioCon = async (prompt: string, x: EntradaPrefacio, leeAgentsNativo = false): Promise<string> => (await armarPrefacio(prompt, x, leeAgentsNativo)).texto;

/**
 * El prefacio completo de un líder de Gemini en `cwd`: lo de arriba más sus CLAUDE.md. Un archivo ilegible no lo tira.
 * `pa`: dónde está el binario si se encontró con ruta absoluta; se lo dice por si el PATH de la herramienta de comandos de
 * agy no lo trae (la unidad de systemd y el menú de apps arrancan sin `~/.local/bin`), así nunca queda en "pa: command not found".
 */
export const prefacioGemini = (x: EntradaPrefacio): Promise<string> => prefacioCon(PROMPT_GEMINI, x, true);

/** Lo mismo para un líder de `opencode acp` (los modelos de OpenCode): que no se crea DeepSeek ni Claude. */
export const PROMPT_OPENCODE = PROMPT_DSH.replace(
  "corrés dentro de DeepSeek Harness (`dsh`), no como Claude.",
  "corrés dentro de opencode (`opencode acp`), no como Claude ni dentro de DeepSeek Harness.",
).replace("las de dsh", "las de opencode");

/** Lo mismo para un líder de ChatGPT (`codex exec`, que lee AGENTS.md pero no CLAUDE.md): sus herramientas son las de codex. */
export const PROMPT_CODEX = PROMPT_DSH.replace(
  "corrés dentro de DeepSeek Harness (`dsh`), no como Claude.",
  "corrés como ChatGPT dentro de `codex` (OpenAI), no como Claude.",
).replace("Tus herramientas son las de dsh (bash, read, write, edit, glob, grep y la web).", "Tus herramientas son las de codex (la terminal y la edición de archivos).")
  .replace("leelo con read", "leelo con la terminal (`cat`)");

/** Lo mismo para un líder de Grok (`grok agent stdio`). No lee CLAUDE.md ni AGENTS.md: Trama le apaga lo de Claude y todo va acá. */
export const PROMPT_GROK = PROMPT_DSH.replace(
  "corrés dentro de DeepSeek Harness (`dsh`), no como Claude.",
  "corrés dentro de Grok (`grok`, de xAI), no como Claude.",
).replace("las de dsh", "las de Grok");

/**
 * El prefacio completo de un líder de dsh u opencode en `cwd` (ver `PROMPT_DSH`/`PROMPT_OPENCODE`). `modelo`: el id con el que lo lanzó
 * Trama; se le dice tal cual, así cuando le preguntan qué modelo es no adivina por el nombre del harness.
 */
export const prefacioDsh = (x: EntradaPrefacio & { motor?: "dsh" | "opencode" | "codex" | "grok"; modelo?: string }): Promise<string> => {
  const base = x.motor === "opencode" ? PROMPT_OPENCODE : x.motor === "codex" ? PROMPT_CODEX : x.motor === "grok" ? PROMPT_GROK : PROMPT_DSH;
  return prefacioCon(x.modelo ? `${base}\nEl modelo con el que corrés es \`${x.modelo}\`; si te preguntan qué modelo sos, decí ese.` : base, x, x.motor === "codex");
};

/**
 * Las partes del prefacio que Trama le manda a un líder que no es Claude (el panel Contexto): las mismas que `prefacioGemini` /
 * `prefacioDsh` (motor `gemini`, `dsh`, `opencode`, `codex`) o, en un modelo local u Ollama (`local`), las de `armarContexto` con el `-c` de su
 * llama-server (`ctx`), que es lo que lleva su `--system-prompt`. Sin leer nada nuevo ni lanzar nada: sólo archivos y el hook del usuario.
 */
export async function partesDePrefacio(x: EntradaPrefacio & { motor: "gemini" | "dsh" | "opencode" | "codex" | "grok" | "local"; modelo?: string; ctx?: number }): Promise<Parte[]> {
  if (x.motor === "local") return (await armarContexto({ home: x.home, cwd: x.cwd, ctx: x.ctx ?? 8192, compartir: x.compartir, env: x.env, deps: x.deps, plat: x.plat, puede: x.puede }).catch(() => null))?.partes ?? [];
  if (x.motor === "gemini") return (await armarPrefacio(PROMPT_GEMINI, x, true)).partes;
  const base = x.motor === "opencode" ? PROMPT_OPENCODE : x.motor === "codex" ? PROMPT_CODEX : x.motor === "grok" ? PROMPT_GROK : PROMPT_DSH;
  return (await armarPrefacio(x.modelo ? `${base}\nEl modelo con el que corrés es \`${x.modelo}\`; si te preguntan qué modelo sos, decí ese.` : base, x, x.motor === "codex")).partes;
}
