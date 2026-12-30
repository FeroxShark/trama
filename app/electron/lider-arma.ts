// Lo puro de los líderes de la app (lider.ts): el argv y el entorno de
// `claude`, el parser de su stream-json, el de su transcript y el formato de
// `lideres.json`. Sin imports locales ni efectos al importar: lo prueba
// `tests/lider.test.ts`.
import { tokensDeUso } from "./uso-contexto.ts";
import { ausenciaSana, type Ausencia } from "./ausencia.ts";
import { perdidasDe } from "./cache-perdida.ts";
import type { EstadoPregunta } from "./preguntas-chat.ts";
import { notaDeOtroChat, textoDeNota } from "./mensajes-otro-chat.ts";
import path from "node:path";
import { ttlDeUso } from "./cache.ts";
import { esLimiteDeClaude } from "./limite-claude.ts";
import { clavePath, pathConLocal } from "./binario.ts";
import { errorT, textoT } from "./errores.ts";
import { deDueno } from "./dueno.ts";
import { cwdSeguro } from "./rutas.ts";
import { BASE64_MAX, contenidoUsuario, imagenesDeContenido, type Imagen } from "./imagenes.ts";
import { HERRAMIENTA_PREGUNTAS, preguntasDe, type Pregunta } from "./preguntas.ts";
import { ajustesExtras, argvFast, ultracodeEnVigor } from "./esfuerzo-extras.ts";
import { nombresSkills } from "./skills-nombres.ts";

type Env = Record<string, string | undefined>;

export const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Los modos de permisos que maneja la app (los de Claude Code menos `auto`,
 * que no está habilitado, y `dontAsk`). El default es bypass, como el usuario en la terminal.
 */
export const MODOS = ["default", "acceptEdits", "plan", "bypassPermissions"] as const;
export type Modo = (typeof MODOS)[number];
export const MODO_DEFAULT: Modo = "bypassPermissions";
export const esModo = (m: unknown): m is Modo => (MODOS as readonly unknown[]).includes(m);

/** Un líder con modelo local: llama-server (su API compatible con la de Anthropic, `/v1/messages`) y el contexto que tiene cargado. */
export type Local = { url: string; ctx: number; contexto?: string; prompt?: string; niveles?: readonly string[]; privado?: boolean; sinMcp?: boolean };

/** Un líder con un modelo de Ollama (`modelos.json`): el mismo `claude` de siempre contra otro endpoint; `modelo` es el nombre que Ollama conoce. */
export type Ollama = { url: string; modelo: string };

/**
 * De dónde sale una rama (Ramificar): la sesión de origen y el `uuid` de su último mensaje. Vive en el líder nuevo hasta que
 * termina su primer turno: el transcript de un `--fork-session` recién se escribe con el primer mensaje.
 */
export type Rama = { de: string; hasta: string };

/**
 * De qué líder salió uno que nació de otro (Ramificar, o Editar / Volver acá antes de una compactación): su sid y el título que
 * tenía entonces. Vive para siempre en `lideres.json` (`rama` se borra con el primer turno): con él la barra distingue a la rama de
 * su origen, que si no tendrían el mismo título (el del primer mensaje) y se confundirían tras un reinicio.
 */
export type Origen = { sid: string; titulo: string; /** Es un chat limpio que sigue a ése (chat-limpio.ts), no una rama. */ limpio?: true };

export type ArmarLider = {
  modelo: string;
  effort: string;
  sid: string;
  nombre: string;
  resume: boolean;
  modo?: Modo;
  local?: Local;
  ollama?: Ollama;
  /** Con `resume`: seguir desde este mensaje (`uuid`), no desde el final; lo posterior queda en el archivo pero ya no cuenta. */
  desde?: string;
  /** Una sesión nueva (`sid`) que arranca con la conversación de otra hasta un mensaje; la de origen no se toca. */
  rama?: Rama;
  /** Un archivo con lo hablado con otro motor antes del cambio (`relevo-motor.ts`): se le agrega al prompt de sistema (`--append-system-prompt-file`), no a la conversación. */
  relevo?: string;
  /** Una línea para el prompt de sistema (`--append-system-prompt`): en Windows con PowerShell, la de terminal-agentes.ts. */
  lineaSistema?: string;
  /** Un archivo con los servidores MCP propios de Trama (`mcp.ts`): `--mcp-config <archivo>`, SIN `--strict-mcp-config`, así los conectores de claude.ai y los de la config de Claude siguen. Un líder local u Ollama no lo lleva. */
  mcpConfig?: string;
  /**
   * El ÚNICO `--settings` del líder (`settingsLider`, `apagados.ts`): sus hooks (`settingsCierreCupo`: cierre por cupo y nota antes de
   * compactar) con el apagado global de Trama encima, como JSON o como archivo. Uno solo: Claude Code usa sólo el último `--settings`.
   * Un líder local u Ollama no lo lleva (ya va con `--bare` o sin MCP).
   */
  cierreCupo?: string;
  /** «Contexto antes de compactar» de la familia del modelo, en tokens (`--autocompact`, como un worker de `pa`); sin él (`null`) compacta Claude Code a su manera. Un líder local u Ollama no lo lleva (su ventana va en el entorno). */
  autocompact?: number | null;
  /** El asesor del advisor de Claude Code (`--advisor <familia>`, ya resuelto por `asesorDeLider`); sin él, el líder arranca sin asesor. Un local u Ollama no lo lleva. */
  advisor?: string | null;
  /** Fast prendido (`--fast-mode on`, sólo Opus y Fable): el modo rápido de Claude Code. Ultracode no va en el argv: se aplica tras el arranque (`lineaAjustes`). */
  fast?: boolean;
  /** Abierto por el MCP de Trama: donde iría `default` va `--permission-mode auto` (lideres-mcp.ts). */
  permisoAuto?: boolean;
};

/**
 * El prompt de sistema de un líder local, en lugar del de Claude Code (que con las herramientas pasa de 15K tokens y el
 * contexto de un modelo local es de 32K): corto, sin jefe ni `pa` ni tablero. Un líder local no lanza workers (no entran
 * dos modelos en la VRAM): `pa` además se niega solo con un `ANTHROPIC_BASE_URL` local (sale 88).
 */
/** Regla corta de cuándo usar el tablero (líderes): qué va, qué no y chequear duplicados antes. */
export const REGLA_TABLERO_LIDER =
  "El tablero es sólo para lo que sobrevive a la sesión y espera a una persona. Qué va: publicar, borrar sin vuelta, plata, alcance, un cambio grande que se ve, o algo que sólo la persona puede probar. Qué no va: decisiones técnicas, integrar o relanzar, «quedó sin terminar», pruebas que podés correr vos, supuestos ni lo que se resuelve en este mismo chat. Antes de agregar, corré `tablero listar --proyecto <X>`. Si hay que elegir algo que se ve, cada opción lleva su foto (`--opcion-imagen a=<ruta>`; una para toda la pregunta, `--imagen <ruta>`): nombrar el archivo en el texto no la muestra.";

export const PROMPT_LOCAL = [
  "Sos un asistente que corre entero en la GPU de esta máquina (un modelo local, no Claude), dentro de trama.",
  "Contestá en el idioma en que te escriben, claro y al grano.",
  "Tenés herramientas para leer, buscar y editar archivos y para correr comandos en esta máquina: usalas cuando hagan falta y contá qué hiciste.",
  "No lanzás workers ni delegás (no hay `pa` ni subagentes para vos): el trabajo lo hacés vos, acá.",
  `Los pendientes ${deDueno()} viven en \`tablero\`, que tenés por Bash: \`tablero listar\`, \`tablero ver <id>\`, \`tablero agregar\`, \`tablero cerrar <id>\`. Si no sabés algo ${deDueno()}, de sus proyectos o de sus pendientes, mirá abajo o consultalo ahí antes de decir que no existe.`,
  REGLA_TABLERO_LIDER,
  "Antes de algo que no se deshace (borrar, sobrescribir, publicar), preguntá.",
].join("\n");

/**
 * Las herramientas de un líder local: sin subagentes, skills, web ni tareas (cada una suma su esquema a cada pedido). `--bare`
 * ya deja sólo estas tres (≈ 1K tokens de esquemas; medido con claude 2.1.302 contra un servidor falso): se dicen igual por si cambia.
 */
export const HERRAMIENTAS_LOCAL = "Bash,Read,Edit";

/** Las herramientas del líder de Privado: las de archivos, Bash, `Skill`, el plan y las preguntas (internet va por Bash: sin WebFetch ni WebSearch). */
export const HERRAMIENTAS_PRIVADO = "Bash,Read,Edit,Write,Glob,Grep,Skill,ExitPlanMode,AskUserQuestion";

/**
 * Lo que cambia en Privado, en vez de `--bare` (que no carga skills ni plugins): sólo lo de la bóveda. `--setting-sources user` es
 * `CLAUDE_CONFIG_DIR`, que ahí es `/boveda/estado/claude` (sus skills y ajustes; nada de los `.claude` de los proyectos);
 * `--plugin-dir` sobre una carpeta de plugins carga cada uno. Con `sinMcp` se omite `--mcp-config` (queda `--strict-mcp-config`,
 * así un `mcp.json` roto no traba el arranque).
 */
const argvPrivado = (sinMcp?: boolean) => [
  "--setting-sources",
  "user",
  ...(sinMcp ? [] : ["--mcp-config", "/boveda/estado/claude/mcp.json"]),
  "--plugin-dir",
  "/boveda/estado/claude/plugins",
];

/** Saca `--mcp-config <ruta>` de un argv ya armado (deja `--strict-mcp-config`, así `claude` arranca sin cargar ningún MCP). */
export function sinMcpConfig(args: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--mcp-config") {
      i++;
      continue;
    }
    out.push(args[i]);
  }
  return out;
}

/**
 * Lo que se le agrega al argv de un líder local. `--bare`: sin CLAUDE.md, hooks, plugins, skills de orquestación ni memoria
 * (lo del usuario sin lo del jefe se lo da `contexto`, `contexto-local.ts`, dentro del prompt de sistema); su auth es sólo una key o `apiKeyHelper`, y la key es de mentira (va sólo a
 * llama-server, que no la mira: nunca `ANTHROPIC_API_KEY`). `--system-prompt-snapshot off`: si la sesión fue de Claude, no
 * reusar el prompt grabado. Sin `--effort` (los niveles locales no son los de Claude): va en el entorno (`entornoLocal`).
 */
const argvLocal = ({ contexto, prompt = PROMPT_LOCAL, privado, sinMcp }: Local) => [
  ...(privado ? argvPrivado(sinMcp) : ["--bare"]),
  "--settings",
  // En Privado, además, el plan no usa el clasificador del modo auto (no corre con un modelo local y negaba todo Bash).
  JSON.stringify({ apiKeyHelper: "echo trama-local", ...(privado ? { useAutoModeDuringPlan: false } : {}) }),
  "--strict-mcp-config",
  "--tools",
  privado ? HERRAMIENTAS_PRIVADO : HERRAMIENTAS_LOCAL,
  "--system-prompt",
  contexto ? `${prompt}\n\n${contexto}` : prompt,
  "--system-prompt-snapshot",
  "off",
];

/**
 * Herramientas de claude que ningún líder de la app usó: se apagan con `--disallowedTools` (cada definición suma su esquema a cada
 * pedido). Sale de los transcripts de líderes en `~` de las últimas dos semanas (64 sesiones, 2026-11-22): cero usos de estas tres
 * (Bash 3462, Read 290, Write 114, SendMessage 102, ToolSearch 47, Edit 22, WebSearch 18, Skill 17, AskUserQuestion 16, ListAgents 12,
 * Agent 8, TaskStop 6, ExitPlanMode 6). Nunca se apagan Agent, Workflow, Skill, Bash, Read, Edit, Write, ToolSearch, AskUserQuestion,
 * ExitPlanMode, TodoWrite ni las tareas programadas (Cron*, ScheduleWakeup): el líder las usa o las puede necesitar. Tampoco
 * ReportFindings, DesignSync ni RemoteTrigger, aunque no tuvieron usos: las piden /code-review, /design y /schedule.
 */
export const HERRAMIENTAS_APAGADAS_LIDER = ["EnterWorktree", "ExitWorktree", "NotebookEdit"].join(",");

/**
 * Lo que se le agrega al argv de un líder de Ollama: `--bare` (sin hooks, plugins, skills ni CLAUDE.md del usuario: son para los
 * modelos de Claude y pesan más de 15 000 tokens en cada pedido) y `--strict-mcp-config` (sin los MCP de la config del usuario; Trama
 * no le pasa el suyo). El login sigue andando: con `--bare` el `ANTHROPIC_AUTH_TOKEN` que pone `entornoOllama` llega igual como
 * `Authorization: Bearer` (comprobado con claude 2.1.330 contra un servidor falso). Sin `--effort` (Ollama no tiene esfuerzos de Claude).
 */
export const ARGV_OLLAMA = ["--bare", "--strict-mcp-config"];

/** Lo único que se pasa a `--advisor`: el alias de una familia (nada que parezca un flag). */
const ESASESOR = /^(haiku|sonnet|opus|fable)$/;

/**
 * `claude -p` persistente que lee y escribe stream-json. En bypass,
 * `--dangerously-skip-permissions` (como el líder de la terminal); en otro modo,
 * `--allow-dangerously-skip-permissions --permission-mode <modo>` (bypass queda
 * disponible para volver con `set_permission_mode`). Siempre
 * `--permission-prompt-tool stdio`: los pedidos de permiso (ExitPlanMode en plan,
 * cualquier herramienta en default) llegan como `control_request can_use_tool`
 * y los contesta la app. Sesión nueva: `--session-id` + `--name`; retomada:
 * `--resume` (el nombre ya está en el transcript).
 */
export function argvLider({ modelo, effort, sid, nombre, resume, modo = MODO_DEFAULT, local, ollama, desde, rama, relevo, lineaSistema, mcpConfig, cierreCupo, autocompact, advisor, fast, permisoAuto }: ArmarLider): string[] {
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid });
  for (const u of [desde, rama?.de, rama?.hasta]) if (u !== undefined && !SID.test(u)) throw errorT("main.sesionRara", { v: u });
  if (!esModo(modo)) throw errorT("main.modoRaro", { v: String(modo) });
  // `auto` no es un modo de la app (la ventana no lo ofrece). Lo que pregunta un hook llega igual a la persona (claude 2.1.354; docs/reglas/procesos.md). Su clasificador no corre con un modelo local ni con Ollama: ahí pregunta.
  const permisos = permisoAuto && modo === "default" && !local && !ollama ? "auto" : modo;
  for (const [clave, v] of [
    ["main.modeloRaro", ollama ? ollama.modelo : modelo],
    ["main.effortRaro", effort],
    ["main.nombreRaro", nombre],
  ])
    if (!v || v.startsWith("-") || /[\s\0]/.test(v)) throw errorT(clave, { v });
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
    // Un mensaje mandado a mitad de un turno ("Mandar ya") se entrega en el próximo límite de tool_result y el stream no dice nada;
    // con esto trae un `user` con `isReplay` al entregarlo (`replay`).
    "--replay-user-messages",
    ...(modo === "bypassPermissions" ? ["--dangerously-skip-permissions"] : ["--allow-dangerously-skip-permissions", "--permission-mode", permisos]),
    "--permission-prompt-tool",
    "stdio",
    "--model",
    // Ollama no entiende `claude-*` ni los esfuerzos de Claude: su modelo, y sin `--effort`.
    ollama ? ollama.modelo : modelo,
    ...(local ? argvLocal(local) : ollama ? ARGV_OLLAMA : ["--effort", effort]),
    // Un archivo y no el texto: el relevo puede pesar decenas de miles de caracteres (el argv de Windows tiene tope).
    ...(relevo ? ["--append-system-prompt-file", relevo] : []),
    ...(lineaSistema ? ["--append-system-prompt", lineaSistema] : []),
    // Menos carga fija en cada pedido: sin las herramientas que ningún líder usó y sin las secciones dinámicas del prompt de sistema
    // (cwd, git, memoria: pasan al primer mensaje), como un worker de `pa`. Un local u Ollama no las lleva (su prompt y sus tools son otros).
    ...(local || ollama ? [] : ["--disallowedTools", HERRAMIENTAS_APAGADAS_LIDER, "--exclude-dynamic-system-prompt-sections"]),
    ...(mcpConfig && !local && !ollama ? ["--mcp-config", mcpConfig] : []),
    ...(cierreCupo && !local && !ollama ? ["--settings", cierreCupo] : []),
    ...(autocompact && !local && !ollama ? ["--autocompact", String(autocompact)] : []),
    // Advisor de Claude Code: el asesor más fuerte que se eligió en Ajustes para este modelo (advisor.ts). Sólo un alias de familia.
    ...(advisor && !local && !ollama && ESASESOR.test(advisor) ? ["--advisor", advisor] : []),
    // Fast (modo rápido): `--fast-mode on` sólo con un modelo que lo sirva. En vivo se cambia con `lineaAjustes`.
    ...(local || ollama ? [] : argvFast(modelo, fast)),
  ];
  // Volver atrás y ramificar son del `claude` mismo (`--resume-session-at`, `--fork-session`): nunca se reescribe un transcript
  // ni se pasa por una compactación; el modelo recibe sólo la cadena hasta ese mensaje.
  if (rama) args.push("--resume", rama.de, "--fork-session", "--session-id", sid, "--resume-session-at", rama.hasta, "--name", nombre);
  else if (resume) args.push("--resume", sid, ...(desde ? ["--resume-session-at", desde] : []));
  else args.push("--session-id", sid, "--name", nombre);
  return args;
}

/**
 * El entorno del líder: el de la app sin nada heredado de otra sesión de Claude
 * (con `CLAUDE_CODE_CHILD_SESSION` no guarda transcript) ni de un worker de `pa`
 * (`PA_WORKER` hace que `pa` se niegue; `PA_JEFE*` le pondría a sus workers el
 * jefe equivocado), y sin nada de `ANTHROPIC_*` (facturación: siempre la
 * suscripción). `PA_STATE` queda (las pruebas lo usan). `~/.local/bin` adelante.
 */
export function entornoLider(env: Env, home: string): Env {
  const out: Env = {};
  for (const [k, v] of Object.entries(env)) {
    const mayus = k.toUpperCase();
    // CLAUDE_CONFIG_DIR queda: la app lee transcripts, sesiones y consumo de ahí, y el líder tiene que escribir en el mismo lugar.
    if ((mayus.startsWith("CLAUDE") && mayus !== "CLAUDE_CONFIG_DIR") || mayus.startsWith("ANTHROPIC_")) continue;
    if (mayus.startsWith("PA_") && mayus !== "PA_STATE") continue;
    out[k] = v;
  }
  out[clavePath(env)] = pathConLocal(env, home);
  return out;
}

/**
 * El entorno de un líder de Claude: el de siempre más la búsqueda diferida de herramientas siempre activa (el default `auto` la prende
 * recién al pasar el 10 % del contexto): con los MCP del usuario, sólo los nombres entran al contexto hasta que el líder los busca con
 * ToolSearch. Lo que la persona fijó en su entorno manda. Un local u Ollama no: su endpoint no entiende las referencias diferidas.
 */
export function entornoClaude(env: Env, home: string): Env {
  const out = entornoLider(env, home);
  if (!out.ENABLE_TOOL_SEARCH) out.ENABLE_TOOL_SEARCH = "true";
  // El final de un comando que falla (ver `SALIDA_DE_ERROR_MAX`, cli/hooks.ts: este archivo no la importa para seguir sin node:fs).
  if (!out.BASH_MAX_OUTPUT_LENGTH) out.BASH_MAX_OUTPUT_LENGTH = "150000";
  return out;
}

/** Sólo un llama-server de esta máquina: el endpoint de un líder local nunca sale de loopback (nada de proxies ni de Anthropic por otra puerta). */
export function esLoopback(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
  } catch {
    return false;
  }
}

/** Escala ordenada de esfuerzos para elegir el nivel más cercano que acepta la plantilla del modelo local. */
const ESCALA_EFFORT = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * Ajusta el esfuerzo a los niveles que acepta la plantilla del modelo local (`chat_template_caps.reasoning_effort_levels`).
 * Si `effort` no está en `niveles`, elige el más cercano en `minimal < low < medium < high < xhigh < max` (en empate, el mayor).
 * Sin `niveles` (o vacío), devuelve `effort` tal cual.
 */
export function effortLocal(effort: string, niveles?: readonly string[]): string {
  if (!niveles?.length || effort === "off" || niveles.includes(effort)) return effort;
  const idx = ESCALA_EFFORT.indexOf(effort as (typeof ESCALA_EFFORT)[number]);
  if (idx < 0) return effort;
  let mejor: string | null = null;
  let mejorDist = Infinity;
  let mejorIdx = -1;
  for (const n of niveles) {
    const j = ESCALA_EFFORT.indexOf(n as (typeof ESCALA_EFFORT)[number]);
    if (j < 0) continue;
    const dist = Math.abs(j - idx);
    if (dist < mejorDist || (dist === mejorDist && j > mejorIdx)) {
      mejor = n;
      mejorDist = dist;
      mejorIdx = j;
    }
  }
  return mejor ?? effort;
}

/**
 * El esfuerzo de un local, por el cuerpo de cada pedido (llama-server lo lleva a la plantilla): `off` apaga el razonamiento.
 * Siempre apaga `preserve_reasoning` y `preserve_thinking` para no arrastrar razonamiento de turnos viejos; con razonamiento y
 * `ctx`, fija el tope de razonamiento en la mitad de la salida máxima (`min(16384, ctx / 4)`).
 */
export function cuerpoLocal(effort: string, { niveles, ctx }: { niveles?: readonly string[]; ctx?: number } = {}): string {
  const cuerpo: Record<string, unknown> = {
    chat_template_kwargs: {
      ...(effort === "off" ? { enable_thinking: false } : { reasoning_effort: effortLocal(effort, niveles) }),
      preserve_reasoning: false,
      preserve_thinking: false,
    },
  };
  if (effort !== "off" && ctx && ctx > 0) {
    const tope = Math.floor(Math.min(16384, Math.floor(ctx / 4)) / 2);
    if (tope > 0) cuerpo.extra_params = { reasoning_budget_tokens: tope };
  }
  return JSON.stringify(cuerpo);
}

/**
 * El entorno de un líder local: el de siempre (sin nada de `ANTHROPIC_*` heredado) más el endpoint de llama-server SÓLO en
 * este proceso. Todo modelo (también el chico de los títulos) es el mismo local; el contexto y la compactación, los del
 * `-c` cargado (si no, Claude Code cree que tiene 200K y nunca compacta); sin tráfico a Anthropic que no haga falta.
 * `CLAUDE_LOCAL=1`: `pa` se niega a lanzar workers (no entran dos modelos en la GPU).
 */
export function entornoLocal(env: Env, home: string, x: { modelo: string; effort: string; local: Local }): Env {
  if (!esLoopback(x.local.url)) throw errorT("main.localNoLoopback", { v: x.local.url });
  const out = entornoLider(env, home);
  out.ANTHROPIC_BASE_URL = x.local.url;
  for (const k of ["ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_SMALL_FAST_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL"])
    out[k] = x.modelo;
  out.CLAUDE_CODE_EXTRA_BODY = cuerpoLocal(x.effort, { niveles: x.local.niveles, ctx: x.local.ctx });
  out.CLAUDE_CODE_MAX_CONTEXT_TOKENS = String(x.local.ctx);
  out.CLAUDE_CODE_AUTO_COMPACT_WINDOW = String(x.local.ctx);
  out.CLAUDE_CODE_MAX_OUTPUT_TOKENS = String(Math.min(16384, Math.floor(x.local.ctx / 4)));
  out.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
  out.DISABLE_AUTOUPDATER = "1";
  out.CLAUDE_LOCAL = "1";
  return out;
}

/**
 * El entorno de un líder de Ollama: el de siempre (sin nada de `ANTHROPIC_*` heredado) más el endpoint SÓLO en este
 * proceso (contrato `modelos.json`: nunca en otro proceso, nunca en `settings.json`, nunca para un modelo que no sea
 * `ollama:*`). `ANTHROPIC_API_KEY` vacía: ni la del usuario ni la de nadie. Todo modelo (también el chico de los títulos)
 * es el mismo de Ollama, si no Claude Code pediría un `claude-haiku` que Ollama no tiene.
 * `CLAUDE_LOCAL=1`: `pa` se niega a lanzar workers (sale 88); sus workers heredarían este endpoint y no entienden a Ollama.
 */
export function entornoOllama(env: Env, home: string, x: Ollama): Env {
  if (!/^https?:\/\//.test(x.url)) throw errorT("main.ollamaUrlRara", { v: x.url });
  const out = entornoLider(env, home);
  out.ANTHROPIC_BASE_URL = x.url;
  out.ANTHROPIC_AUTH_TOKEN = "ollama";
  out.ANTHROPIC_API_KEY = "";
  for (const k of ["ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_SMALL_FAST_MODEL", "CLAUDE_CODE_SUBAGENT_MODEL"])
    out[k] = x.modelo;
  out.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
  out.DISABLE_AUTOUPDATER = "1";
  out.CLAUDE_LOCAL = "1";
  return out;
}

/**
 * Dónde y con qué corre un líder de la app: en el home, como abrir Claude Code
 * en `~` (es el jefe que delega con `pa`). Nuevo líder no pide proyecto; en la
 * barra va a la carpeta del home hasta que tenga workers. `cwd`: el de uno que
 * nació en una terminal en otra carpeta y se retomó desde la app (`--resume`
 * busca la sesión en la carpeta donde corre).
 */
export const opcionesLider = (env: Env, home: string, cwd?: string, local?: { modelo: string; effort: string; local: Local }, ollama?: Ollama) => ({
  cwd: cwdSeguro(cwd, env, home),
  env: local ? entornoLocal(env, home, local) : ollama ? entornoOllama(env, home, ollama) : entornoClaude(env, home),
});

/** "trama-" + 4 hex. */
export const nombreNuevo = (azar: () => number = Math.random) =>
  `trama-${Math.floor(azar() * 0x10000)
    .toString(16)
    .padStart(4, "0")}`;

/**
 * Una línea de usuario para el stdin; con imágenes (B26), `content` va en bloques. `directo` (sólo el puente de Gemini): marca un
 * «Mandar ya», que el puente entrega en el próximo límite de paso de agy en vez de dejarlo en su cola (`trama_directo`).
 */
export const lineaUsuario = (texto: string, imagenes: readonly Imagen[] = [], directo = false, uuid?: string) =>
  JSON.stringify({ type: "user", ...(directo ? { trama_directo: true } : {}), ...(uuid ? { uuid } : {}), message: { role: "user", content: contenidoUsuario(texto, imagenes) } }) + "\n";

const pedido = (id: string, request: object) => JSON.stringify({ type: "control_request", request_id: id, request }) + "\n";

/** El pedido de interrupción (lo contesta con un `control_response`). */
export const lineaParar = (id: string) => pedido(id, { subtype: "interrupt" });

/** Frenar una sola tarea de fondo, sin cortar el turno (contesta `success` o el motivo, y la sesión recibe su `<task-notification>`). */
export const lineaFrenarTarea = (id: string, tarea: string) => pedido(id, { subtype: "stop_task", task_id: tarea });

/** Cambiar el modo de permisos de la sesión viva (contesta `{ mode }` y manda `system/status` con `permissionMode`). */
export const lineaModo = (id: string, modo: Modo) => pedido(id, { subtype: "set_permission_mode", mode: modo });

/**
 * Cambiar el modelo de la sesión viva, sin relanzar (contesta `success` o `error` con el motivo).
 * Va con `await` de la respuesta antes del próximo mensaje: `claude` lo aplica diferido.
 */
export const lineaModelo = (id: string, modelo: string) => pedido(id, { subtype: "set_model", model: modelo });

/**
 * Cambiar el esfuerzo de la sesión viva (`apply_flag_settings` con `effortLevel`, como el Remote
 * Control). Ojo: con un nivel que no conoce contesta `success` igual; el filtro es la lista de la app.
 */
export const lineaEffort = (id: string, effort: string) => pedido(id, { subtype: "apply_flag_settings", settings: { effortLevel: effort } });

/**
 * Ultracode y Fast de la sesión viva (`apply_flag_settings` con `ultracode` y `fastMode`, comprobado con claude 2.1.329: contesta `success` siempre,
 * también con un modelo que no lo soporta; si quedó en vigor lo dice `lineaAjustesVigentes`). Ojo: un `effortLevel` posterior apaga Ultracode
 * (como `/effort <nivel>` en Claude Code): quien cambia el esfuerzo lo vuelve a mandar.
 */
export const lineaAjustes = (id: string, x: { ultracode?: boolean; fast?: boolean }) => pedido(id, { subtype: "apply_flag_settings", settings: ajustesExtras(x) });

/** Los ajustes en vigor de la sesión (`get_settings`: `applied.ultracode`, `ultracodeAvailable`…): sin turno ni interrupción. */
export const lineaAjustesVigentes = (id: string) => pedido(id, { subtype: "get_settings" });

/**
 * El output style (`/output-style`) por la vía de `/config`: `update_settings` en
 * `localSettings` lo escribe en el settings.local.json del proyecto (el líder corre en
 * `~`: `~/.claude/settings.local.json`, el mismo que usa la terminal en `~`) y lo aplica en
 * vivo. Contesta `success` aunque el estilo no exista: el filtro es la lista del initialize.
 */
export const lineaEstilo = (id: string, estilo: string) =>
  pedido(id, { subtype: "update_settings", source: "localSettings", settings: { outputStyle: estilo } });

/**
 * El desglose del contexto de la sesión viva (lo de `/context`), sin turno ni interrupción: `summary` sale del último `usage` y de
 * estimaciones locales, sin las llamadas de conteo por categoría que haría `full`.
 */
export const lineaContexto = (id: string) => pedido(id, { subtype: "get_context_usage", detail: "summary" });

/** Lo que manda el Agent SDK al arrancar: la respuesta trae `commands` (los slash commands con descripción). */
export const lineaInicio = (id: string) => pedido(id, { subtype: "initialize" });

/**
 * El uso del plan como lo dice claude.ai (lo de su página de uso), pedido por `claude` mismo con su
 * sesión: experimental desde 2.1.300 (la forma puede cambiar: `oficialDe`, en `uso.ts`, la lee con cuidado). Sin
 * `skip_behaviors` también calcula qué conviene hacer con el uso, que acá no se muestra.
 */
export const lineaUso = (id: string) => pedido(id, { subtype: "get_usage", skip_behaviors: true });

/**
 * Un `claude` de un rato sólo para `get_usage` cuando no hay líder de la app vivo: no guarda
 * transcript, no levanta MCP ni corre hooks (un SessionStart avisaría de una sesión que no es).
 * Nunca `--bare`: apaga el login de la suscripción, que es justo lo que pregunta.
 */
export const argvUso = () => [
  "-p",
  "--input-format",
  "stream-json",
  "--output-format",
  "stream-json",
  "--verbose",
  "--no-session-persistence",
  "--strict-mcp-config",
  "--settings",
  JSON.stringify({ disableAllHooks: true }),
];

/** La respuesta de la app a un `can_use_tool`: permitir (con el input tal cual) o negar con un mensaje para el modelo. */
export type Respuesta = { behavior: "allow"; updatedInput: unknown } | { behavior: "deny"; message: string };

export const lineaPermiso = (id: string, r: Respuesta, toolUseID: string | null) =>
  JSON.stringify({
    type: "control_response",
    response: { subtype: "success", request_id: id, response: toolUseID ? { ...r, toolUseID } : r },
  }) + "\n";

/** Lo que nunca se contesta solo: esperan a la persona (el plan, una pregunta) o, en plan, tocan archivos. */
const SIEMPRE_PREGUNTA = ["ExitPlanMode", "AskUserQuestion"];
const EDITAN = ["Edit", "MultiEdit", "Write", "NotebookEdit"];
/** Lo que dicen los dos motivos con los que pregunta `motor/hooks/ajustes-guard.mjs`. */
const DE_LA_GUARDIA = /ajustes que limitan al agente/;

/**
 * En bypass, `claude` igual pide permiso para algunos Bash: se contestan solos.
 * ExitPlanMode y AskUserQuestion no: esperan una respuesta de verdad.
 * En plan, si el líder venía de bypass (`previo`, ver `modoPrevio`), también se contesta solo todo (Bash incluido) salvo esas dos
 * y las que editan archivos (Edit, Write, NotebookEdit): un líder que no venía de bypass sigue preguntando.
 * `razon`: el motivo del pedido. Con el de la guardia de ajustes contesta siempre la persona, en cualquier modo.
 */
export const autoaprueba = (modo: string, herramienta: string, previo?: string | null, razon?: string | null) => {
  if (SIEMPRE_PREGUNTA.includes(herramienta) || (razon && DE_LA_GUARDIA.test(razon))) return false;
  if (modo === "bypassPermissions") return true;
  return modo === "plan" && previo === "bypassPermissions" && !EDITAN.includes(herramienta);
};

/**
 * ¿Ese motor tiene modos de permisos? Gemini, OpenCode y dsh no: sus puentes contestan siempre el suyo (bypass o acceptEdits), que no es
 * lo que eligió la persona y por eso no se guarda nunca.
 */
export const manejaModos = (clase: string) => clase !== "gemini" && clase !== "opencode" && clase !== "dsh";

/**
 * Anota un cambio de modo en el líder: al entrar en plan guarda de qué modo venía (`modoPrevio`, sobrevive a un reinicio porque
 * va en `lideres.json`); al salir de plan lo borra. Plan → plan no toca nada. Devuelve si algo cambió (hay que guardar).
 */
export function aplicarModo(g: Pick<Guardado, "modo" | "modoPrevio">, nuevo: Modo): boolean {
  if (g.modo === nuevo) return false;
  if (nuevo === "plan") g.modoPrevio = g.modo;
  else delete g.modoPrevio;
  g.modo = nuevo;
  return true;
}

// --- Herramientas ------------------------------------------------------------

const DETALLE = ["command", "file_path", "path", "Path", "AbsolutePath", "TargetFile", "pattern", "url", "query", "description", "skill", "prompt"];

/**
 * Tope de seguridad de lo concreto que viaja en cada cambio de la tarjeta (un prompt de Agent puede pesar kilobytes y
 * pasa por el IPC, el celular y los pasos de atrás). Más largo que esto se corta; la vista lo pliega, no lo corta.
 */
export const TOPE_DETALLE = 2000;

/** Lo concreto en una sola línea, entero (espacios y saltos colapsados), con el tope de `TOPE_DETALLE`. */
function entero(s: string): string {
  const l = s.replace(/\s+/g, " ").trim();
  return l.length > TOPE_DETALLE ? l.slice(0, TOPE_DETALLE) : l;
}

/**
 * Lo que hizo una herramienta en un renglón corto ("git status", "/x/y.ts"), o `null`. Con `completo`, lo
 * entero (sin cortar a 80): lo usa la tarjeta del chat (`detalleHace`), que lo lee con wrap.
 */
export function detalle(input: unknown, completo = false): string | null {
  const i = (input ?? {}) as Record<string, unknown>;
  const k = DETALLE.find((c) => typeof i[c] === "string" && i[c]);
  if (!k) return null;
  if (completo) return entero(String(i[k]));
  const d = String(i[k]).split("\n")[0].trim();
  return d.length > 80 ? `${d.slice(0, 79)}…` : d;
}

/**
 * Lo concreto de una herramienta para el indicador del chat (`Hace`): lo mismo que `detalle` salvo que
 * Grep y Glob dicen el patrón (no la carpeta) y, aparte (`extra`), dónde buscan o a quién delega Agent.
 * Todo entero (sin "…"): la tarjeta lo pliega si es muy largo.
 */
export function detalleHace(nombre: string, input: unknown): { detalle: string | null; extra?: string; desc?: string } {
  const i = (input ?? {}) as Record<string, unknown>;
  const corto = (x: unknown) => (typeof x === "string" && x.trim() ? entero(x) : null);
  if (nombre === "Grep" || nombre === "Glob") {
    const extra = corto(i.path);
    return { detalle: corto(i.pattern), ...(extra ? { extra } : {}) };
  }
  if (nombre === "Agent" || nombre === "Task") {
    const extra = corto(i.subagent_type);
    return { detalle: detalle(input, true), ...(extra ? { extra } : {}) };
  }
  // La descripción del comando (`description` del Bash, que el modelo escribe para quien mira): el título de la tarjeta.
  const d = detalle(input, true);
  const desc = corto(i.description);
  return { detalle: d, ...(desc && desc !== d ? { desc } : {}) };
}

/** "Bash: git status", "Read: /x/y.ts": la herramienta con lo que hizo, en un renglón corto. */
export function herramienta(nombre: string, input: unknown): string {
  const d = detalle(input);
  return d ? `${nombre}: ${d}` : nombre;
}

// --- Stream ------------------------------------------------------------------

/**
 * Qué está haciendo el líder ahora (el indicador del chat y de su fila).
 * `pidiendo`: esperando a la API (`system/status requesting`); `pensando`: un
 * bloque `thinking`; `escribiendo`: un bloque de texto; `herramienta`: un
 * `tool_use` (al empezar sólo el nombre, con el mensaje entero también el detalle);
 * `compactando`: `system/status compacting`.
 */
export type Hace =
  | { que: "pidiendo" | "pensando" | "escribiendo" | "compactando"; nombre: null; detalle: null }
  | { que: "herramienta"; nombre: string; detalle: string | null; extra?: string; desc?: string };

/**
 * Un aviso en línea del chat. Viene con datos, no con
 * texto: lo traduce la vista. Lo que ya viene escrito por `claude` (`texto`) no se traduce.
 */
export type Aviso =
  /** `system/api_retry`: la API falló (529 sobrecarga, 429 límite, 5xx) y reintenta. */
  | { clase: "reintento"; intento: number; max: number; espera_ms: number; estado: number | null; error: string | null }
  /** `rate_limit_event` con status ≠ allowed: cerca del límite o rechazado; `hasta` en epoch s. `extra`: usa crédito extra y el turno sigue. */
  | { clase: "limite"; rechazado: boolean; ventana: string | null; hasta: number | null; uso: number | null; extra?: true; cierre?: { suscripcion: string; restante: number } }
  /** Un error del turno: `result` con `is_error` (o `errors[]`), o un `assistant` con `error`. */
  | { clase: "error"; texto: string; codigo: string | null }
  /** `system/compact_boundary`: compactó (auto o /compact), con los tokens de antes. */
  | { clase: "compacto"; auto: boolean; antes: number | null; /** `post_tokens`: lo que quedó, si el motor lo dice. */ despues?: number | null }
  /** `system/notification` (color error/warning) o `system/informational` warning: el texto de `claude`. */
  | { clase: "nota"; texto: string; grave: boolean }
  /** Razonamiento de otra cuenta de Claude en la conversación (`esAvisoOtraCuenta`): `anterior` es la cuenta de antes, que pone lider.ts (id; `null`: no se sabe). */
  | { clase: "cuenta"; anterior: string | null }
  /** El chat no pudo pasar a la cuenta principal y sigue con la que tenía (lo arma lider.ts). */
  | { clase: "cuentaSigue"; motivo: "sinSesion" | "sinConversacion" }
  /** `system/model_fallback`: pasó a otro modelo. */
  | { clase: "modelo"; de: string; a: string }
  /** El proceso salió con código ≠ 0 o murió (lo arma lider.ts con el stderr resumido). */
  | { clase: "salio"; codigo: number | null; texto: string | null };

/** Lo que sale de una línea del stdout de `claude` y le importa a la vista. */
export type Evento =
  | { tipo: "parcial"; texto: string }
  /** El razonamiento que va llegando (`thinking_delta`); el entero viene en el `pensado` del mensaje. */
  | { tipo: "pensamiento"; texto: string }
  | { tipo: "mensaje"; mid: string | null; texto: string; herramientas: string[]; modelo: string | null; det: Det[]; pensado?: string }
  /** Lo que devolvió una herramienta (el final): va a su `det` por `id` (src/hilo/vivo.ts). */
  | { tipo: "resultado"; id: string; texto: string; error: boolean; imagenes?: Imagen[]; ts?: string; /** Una AskUserQuestion que sigue abierta, o contestada por el chat (preguntas-chat.ts). */ chat?: EstadoPregunta }
  /** `limite`: el turno terminó rechazado por el límite de uso de Claude. */
  | { tipo: "fin"; error: string | null; ttl: number | null; limite?: true }
  /** El eco de un mensaje del usuario (`--replay-user-messages`): el CLI lo entregó al modelo. Sólo el texto; lo cruza `lider.ts` con lo que mandó. */
  | { tipo: "replay"; texto: string; uuid?: string }
  /** La respuesta a un `control_request` de la app; `error`: el motivo, si no salió. */
  | { tipo: "control"; id: string; ok: boolean; error?: string; contexto?: unknown; /** La respuesta a `get_settings`: `true`/`false` si Ultracode está en vigor; `null` si no lo dice. */ ultracode?: boolean | null }
  | { tipo: "hace"; hace: Hace }
  /** Tokens de salida del mensaje en curso; `nuevo` al empezar un mensaje (el anterior ya cuenta entero). */
  | { tipo: "tokens"; salida: number; nuevo: boolean }
  | { tipo: "aviso"; aviso: Aviso }
  /** El modo de permisos de la sesión (init, `system/status`, la respuesta a `set_permission_mode`). */
  | { tipo: "modo"; modo: Modo }
  /**
   * `can_use_tool`: el líder pide permiso (ExitPlanMode en plan, cualquier
   * herramienta en default). Lo contesta la app (`lineaPermiso`); el input crudo
   * se queda en el main. `plan`: el plan de ExitPlanMode. `preguntas`: las de
   * AskUserQuestion (electron/preguntas.ts; `null` si es otra o vino rara).
   * `razon`/`ruta`: `decision_reason` y `blocked_path` del pedido, si vinieron
   * (qué regla del CLI lo disparó). `motivo`: lo que dijo un hook al preguntar; la tarjeta lo muestra.
   */
  | { tipo: "permiso"; id: string; herramienta: string; detalle: string | null; plan: string | null; preguntas: Pregunta[] | null; input: unknown; tool_use_id: string | null; razon?: string; motivo?: string; ruta?: string }
  /** `control_cancel_request`: `claude` retiró el pedido (lo interrumpieron). */
  | { tipo: "permisoFuera"; id: string }
  /** Los slash commands que ofrece la sesión (init: sólo nombres; initialize: con descripción). */
  | { tipo: "comandos"; lista: Comando[]; agy?: boolean }
  /**
   * El output style en uso y, del initialize, los que hay (los de fábrica y los de
   * `output-styles/` del usuario y del proyecto, como los lista el CLI); `null`: no lo dijo.
   */
  | { tipo: "estilos"; actual: string | null; lista: string[] | null }
  /**
   * Para el anillo de contexto (B16): el `usage` del mensaje que empieza (su
   * entrada es lo que pesa la conversación) y, al terminar el turno, la ventana
   * de cada modelo (`modelUsage.<modelo>.contextWindow` del `result`).
   */
  | { tipo: "contexto"; usage?: Tokens; ventanas?: Record<string, number> };

/** Los tokens de un mensaje, como los da la API (espejo de `Tokens` en src/datos/contrato.ts). */
export type Tokens = {
  input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  output_tokens?: number;
  /** Las llamadas de un mensaje que hizo varias (el advisor): los campos de arriba son su suma (electron/uso-contexto.ts). */
  iterations?: (Omit<Tokens, "iterations"> & { type?: string })[];
};

/** Un slash command de Claude Code (o skill) que se le puede mandar como prompt. */
export type Comando = { nombre: string; descripcion: string | null; args: string | null; agy?: boolean };

/** Los que sólo andan en la terminal (el init los lista en `terminal_slash_commands`). */
const DE_TERMINAL = new Set(["doctor", "color", "focus", "reload-plugins"]);

/** Los nombres de output style que sirven (sin repetir, sin espacios raros ni guiones adelante). */
export function estilosDe(lista: unknown): string[] {
  const out: string[] = [];
  for (const x of Array.isArray(lista) ? lista : []) {
    const s = typeof x === "string" ? x.trim() : "";
    if (s && s.length <= 100 && !s.startsWith("-") && !/[\0\n\r]/.test(s) && !out.includes(s)) out.push(s);
  }
  return out;
}

function comandosDe(lista: unknown, terminal: unknown): Comando[] {
  const fuera = new Set([...DE_TERMINAL, ...(Array.isArray(terminal) ? terminal.filter((x) => typeof x === "string") : [])]);
  const out: Comando[] = [];
  const vistos = new Set<string>();
  for (const c of Array.isArray(lista) ? lista : []) {
    const nombre = typeof c === "string" ? c : str(c?.name);
    if (!nombre || fuera.has(nombre) || vistos.has(nombre) || /\s/.test(nombre)) continue;
    vistos.add(nombre);
    out.push({ nombre, descripcion: typeof c === "string" ? null : str(c.description), args: typeof c === "string" ? null : str(c.argumentHint) });
  }
  return out;
}

const hace = (que: "pidiendo" | "pensando" | "escribiendo" | "compactando"): Evento => ({
  tipo: "hace",
  hace: { que, nombre: null, detalle: null },
});
const num = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);
const str = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

/** El texto de un `content` de usuario: el string, o los bloques de texto unidos por saltos de línea. */
const textoDeContenido = (c: unknown): string =>
  typeof c === "string"
    ? c
    : Array.isArray(c)
      ? c
          .filter((b: any) => b?.type === "text" && typeof b.text === "string")
          .map((b: any) => b.text)
          .join("\n")
      : "";

/** El `usage` de un mensaje si trae tokens de entrada (lo que pesa el contexto); si no, `null`. */
function usoDe(u: any): Tokens | null {
  const uso: Tokens = {};
  let hay = false;
  for (const k of ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"] as const) {
    const n = num(u?.[k]);
    if (n === null) continue;
    uso[k] = n;
    if (k !== "output_tokens") hay = true;
  }
  if (hay && Array.isArray(u.iterations) && u.iterations.length) uso.iterations = u.iterations;
  return hay ? uso : null;
}

/** `modelUsage` del `result` → la ventana de contexto de cada modelo que la diga. */
function ventanasDe(mu: unknown): Record<string, number> | null {
  if (!mu || typeof mu !== "object") return null;
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(mu)) {
    const n = num((v as any)?.contextWindow);
    if (n !== null && n > 0) out[k] = n;
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** El razonamiento de un mensaje: sus bloques `thinking` con texto, juntos (el redactado y el vacío no dicen nada). */
function pensadoDe(c: any[]): string {
  return c
    .filter((b) => b?.type === "thinking" && typeof b.thinking === "string" && b.thinking.trim())
    .map((b) => b.thinking.trim())
    .join("\n\n");
}

function deStream(e: any): Evento[] {
  if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && typeof e.delta.text === "string")
    return [{ tipo: "parcial", texto: e.delta.text }];
  if (e?.type === "content_block_delta" && e.delta?.type === "thinking_delta" && typeof e.delta.thinking === "string")
    return [{ tipo: "pensamiento", texto: e.delta.thinking }];
  if (e?.type === "content_block_start") {
    const b = e.content_block;
    if (b?.type === "thinking" || b?.type === "redacted_thinking") return [hace("pensando")];
    if (b?.type === "text") return [hace("escribiendo")];
    if (b?.type === "tool_use" || b?.type === "server_tool_use")
      return [{ tipo: "hace", hace: { que: "herramienta", nombre: String(b.name ?? "?"), detalle: null } }];
    return [];
  }
  if (e?.type === "message_start") {
    const u = e.message?.usage;
    const n = num(u?.output_tokens);
    const uso = usoDe(u);
    return [{ tipo: "tokens", salida: n ?? 0, nuevo: true }, ...(uso ? [{ tipo: "contexto" as const, usage: uso }] : [])];
  }
  if (e?.type === "message_delta") {
    const n = num(e.usage?.output_tokens);
    return n === null ? [] : [{ tipo: "tokens", salida: n, nuevo: false }];
  }
  return [];
}

/** El aviso que pone Claude Code cuando la conversación tiene razonamiento de otra cuenta (la app lo recibe en inglés, tal cual). */
export const esAvisoOtraCuenta = (texto: string) => /^Claude can['’]t use thinking from another organization/.test(texto);

function deSistema(o: any): Evento[] {
  switch (o.subtype) {
    case "status": {
      const out: Evento[] = esModo(o.permissionMode) ? [{ tipo: "modo", modo: o.permissionMode }] : [];
      if (o.status === "requesting") out.push(hace("pidiendo"));
      if (o.status === "compacting") out.push(hace("compactando"));
      return out;
    }
    case "init": {
      const out: Evento[] = esModo(o.permissionMode) ? [{ tipo: "modo", modo: o.permissionMode }] : [];
      if (Array.isArray(o.slash_commands)) out.push({ tipo: "comandos", lista: comandosDe(o.slash_commands, o.terminal_slash_commands) });
      if (str(o.output_style)) out.push({ tipo: "estilos", actual: str(o.output_style), lista: null });
      return out;
    }
    case "api_retry":
      return [
        {
          tipo: "aviso",
          aviso: {
            clase: "reintento",
            intento: num(o.attempt) ?? 1,
            max: num(o.max_retries) ?? 0,
            espera_ms: num(o.retry_delay_ms) ?? 0,
            estado: num(o.error_status),
            error: str(o.error),
          },
        },
      ];
    case "compact_boundary": {
      const m = o.compact_metadata ?? o.compactMetadata ?? {};
      return [{ tipo: "aviso", aviso: { clase: "compacto", auto: m.trigger === "auto", antes: num(m.pre_tokens ?? m.preTokens), ...(num(m.post_tokens ?? m.postTokens) !== null ? { despues: num(m.post_tokens ?? m.postTokens) } : {}) } }];
    }
    case "notification": {
      const texto = str(o.text);
      if (!texto || (o.color !== "error" && o.color !== "warning")) return [];
      if (esAvisoOtraCuenta(texto)) return [{ tipo: "aviso", aviso: { clase: "cuenta", anterior: null } }];
      return [{ tipo: "aviso", aviso: { clase: "nota", texto, grave: o.color === "error" } }];
    }
    case "informational": {
      const texto = str(o.content);
      if (!texto || o.level !== "warning") return [];
      if (esAvisoOtraCuenta(texto)) return [{ tipo: "aviso", aviso: { clase: "cuenta", anterior: null } }];
      return [{ tipo: "aviso", aviso: { clase: "nota", texto, grave: false } }];
    }
    case "model_fallback": {
      const de = str(o.original_model ?? o.originalModel);
      const a = str(o.fallback_model ?? o.fallbackModel);
      return de && a ? [{ tipo: "aviso", aviso: { clase: "modelo", de, a } }] : [];
    }
    default:
      return [];
  }
}

// --- Cada herramienta con su entrada (B19, espejo de `Herramienta` en src/datos/contrato.ts) ---

/** Lo mismo que deja `pa --hilo` de cada texto de la entrada. */
const CORTE = 2000;
/** Del resultado de una herramienta se guarda el final: las últimas líneas, hasta tantos caracteres. */
const COLA_LINEAS = 15;
const COLA_CHARS = 1500;

export type Det = {
  nombre: string;
  entrada: Record<string, unknown>;
  cortado?: boolean;
  id: string | null;
  resultado?: { texto: string; error: boolean; imagenes?: Imagen[]; ts?: string | null; chat?: EstadoPregunta } | null;
};

/**
 * ¿Esa llamada escribe o lee un archivo de claves? La regla es `herramientaDeClaves` (claves-herramienta.ts) y la enchufa
 * trabajo-stream.ts: este archivo lo carga también `privado/`, que no puede importar de `cli/`.
 */
type DondeSeMira = { cwd?: string; disco?: null };
let esDeClaves: (nombre: string, entrada: Record<string, unknown>, donde?: DondeSeMira) => boolean = () => false;
export function reglaDeClaves(regla: typeof esDeClaves): void {
  esDeClaves = regla;
}
/** Las llamadas que dieron que sí: de su resultado no sale nada. Va por delante de él, en el stream y en el transcript. */
const idsDeClaves = new Set<string>();
const IDS_DE_CLAVES_MAX = 5000;
/** También la enchufa trabajo-stream.ts, que sabe la carpeta del líder (un comando con un enlace relativo). */
export function marcarDeClaves(id: string): void {
  idsDeClaves.add(id);
  if (idsDeClaves.size > IDS_DE_CLAVES_MAX) idsDeClaves.delete(idsDeClaves.values().next().value!);
}
/** Los campos de una entrada que llevan el contenido del archivo. */
const CONTENIDO = new Set(["content", "old_string", "new_string", "new_source", "edits"]);

/** Un `tool_use` → nombre y entrada con los textos recortados (como `pa --hilo`). De un archivo de claves, sin contenido. */
export function detDe(b: any, donde?: DondeSeMira): Det {
  const entrada: Record<string, unknown> = {};
  let cortado = false;
  const recorta = (v: unknown): unknown => {
    if (typeof v === "string") {
      if (v.length > CORTE) cortado = true;
      return v.length > CORTE ? v.slice(0, CORTE) : v;
    }
    if (Array.isArray(v)) return v.map(recorta);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, recorta(x)]));
    return v;
  };
  const inp = b?.input && typeof b.input === "object" && !Array.isArray(b.input) ? b.input : {};
  // Una pregunta va entera: es conversación, y su texto es la clave con la que se encuentra su respuesta.
  const secreto = idsDeClaves.has(b?.id) || esDeClaves(String(b?.name ?? "?"), inp, donde);
  if (secreto && str(b.id)) marcarDeClaves(b.id);
  for (const [k, v] of Object.entries(inp)) {
    if (secreto && CONTENIDO.has(k)) continue;
    entrada[k] = b?.name === HERRAMIENTA_PREGUNTAS ? v : recorta(v);
  }
  return { nombre: String(b?.name ?? "?"), entrada, ...(cortado ? { cortado } : {}), id: str(b?.id) };
}

/** Lo contestado en una AskUserQuestion no se recorta: con el final solo, las primeras preguntas de la tanda quedaban como «No se contestó». */
const RESPUESTAS_PREGUNTAS = /^(?:The user answered|Your questions have been answered): "/;
const RESPUESTAS_MAX = 200_000;

/** El final del texto de un `tool_result` (entero si es lo que contestó la persona). */
export function colaDe(content: unknown): string {
  const t =
    typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content
            .filter((b: any) => b?.type === "text" && typeof b.text === "string")
            .map((b: any) => b.text)
            .join("\n")
        : "";
  if (t.length <= RESPUESTAS_MAX && RESPUESTAS_PREGUNTAS.test(t)) return t.trimEnd();
  const ls = t.trimEnd().split("\n");
  let cola = ls.slice(-COLA_LINEAS).join("\n");
  if (cola.length > COLA_CHARS) cola = cola.slice(-COLA_CHARS);
  return ls.length > COLA_LINEAS || cola.length < t.trimEnd().length ? `…\n${cola}` : cola;
}

/** Cuántas imágenes de un `tool_result` (un Read de un .png, una captura de MCP) se guardan, y de qué peso: base64 de hasta BASE64_MAX. */
const IMAGENES_RESULTADO = 4;

/** Los `tool_result` de un mensaje del usuario, con las imágenes que traen (bloques `image` en base64). */
function resultadosDe(c: unknown): { id: string; texto: string; error: boolean; imagenes?: Imagen[] }[] {
  if (!Array.isArray(c)) return [];
  return c
    .filter((b: any) => b?.type === "tool_result" && typeof b.tool_use_id === "string")
    .map((b: any) => {
      if (idsDeClaves.has(b.tool_use_id)) return { id: b.tool_use_id, texto: "••••", error: b.is_error === true };
      const imagenes = imagenesDeContenido(b.content).filter((i) => i.datos.length <= BASE64_MAX).slice(0, IMAGENES_RESULTADO);
      return { id: b.tool_use_id, texto: colaDe(b.content), error: b.is_error === true, ...(imagenes.length ? { imagenes } : {}) };
    });
}

/**
 * Una línea de stream-json → los eventos que le importan a la vista (vacío si
 * nada). Sólo lo del líder (`parent_tool_use_id` nulo): lo de sus subagentes no
 * se muestra, como en `pa --hilo` (`isSidechain`). Ejemplos en
 * `tests/fixtures/stream-*.jsonl`.
 */
export function parsearLinea(linea: string, { sinDisco = false }: { sinDisco?: boolean } = {}): Evento[] {
  let o: any;
  try {
    o = JSON.parse(linea);
  } catch {
    return [];
  }
  if (!o || typeof o !== "object") return [];
  if (o.parent_tool_use_id) return [];
  if (o.type === "stream_event") return deStream(o.event);
  if (o.type === "system") return deSistema(o);
  if (o.type === "user" && o.isReplay === true) return [{ tipo: "replay", texto: textoDeContenido(o.message?.content), ...(typeof o.uuid === "string" ? { uuid: o.uuid } : {}) }];
  if (o.type === "user") {
    const ts = typeof o.timestamp === "string" ? o.timestamp : null;
    return resultadosDe(o.message?.content).map((r) => ({ tipo: "resultado" as const, ...r, ...(ts ? { ts } : {}) }));
  }
  if (o.type === "assistant") {
    const c: any[] = Array.isArray(o.message?.content) ? o.message.content : [];
    const texto = c
      .filter((b) => b?.type === "text" && typeof b.text === "string")
      .map((b) => b.text)
      .join("\n");
    const pensado = pensadoDe(c);
    // Un mensaje de error (límite, sobrecarga, auth…) no es una respuesta: va como aviso.
    if (typeof o.error === "string" && o.error)
      return [{ tipo: "aviso", aviso: { clase: "error", texto: texto || o.error, codigo: o.error } }];
    const usos = c.filter((b) => b?.type === "tool_use");
    const herramientas = usos.map((b) => herramienta(String(b.name ?? "?"), b.input));
    if (!texto && !herramientas.length && !pensado) return [];
    const out: Evento[] = [
      {
        tipo: "mensaje",
        mid: typeof o.message?.id === "string" ? o.message.id : null,
        texto,
        herramientas,
        modelo: typeof o.message?.model === "string" ? o.message.model : null,
        det: usos.map((b) => detDe(b, sinDisco ? { disco: null } : typeof o.cwd === "string" ? { cwd: o.cwd } : undefined)),
        ...(pensado ? { pensado } : {}),
      },
    ];
    // El mensaje entero llega antes de que corra la herramienta: ahora se sabe qué hace.
    const u = usos.at(-1);
    if (u) {
      const nombre = String(u.name ?? "?");
      out.push({ tipo: "hace", hace: { que: "herramienta", nombre, ...detalleHace(nombre, u.input) } });
    }
    return out;
  }
  if (o.type === "rate_limit_event") {
    const r = o.rate_limit_info ?? {};
    if (r.status !== "allowed_warning" && r.status !== "rejected") return [];
    const ventana = str(r.rateLimitType);
    const uso = num(r.utilization) ?? (ventana ? num(r.unifiedWindows?.[ventana]?.utilization) : null);
    return [{ tipo: "aviso", aviso: { clase: "limite", rechazado: r.status === "rejected", ventana, hasta: num(r.resetsAt), uso, ...(r.isUsingOverage === true ? { extra: true as const } : {}) } }];
  }
  if (o.type === "result") {
    const ttl = ttlDeUso(o.usage);
    const errores = Array.isArray(o.errors) ? o.errors.filter((e: unknown) => typeof e === "string" && e) : [];
    const error = o.is_error ? errores.join(" · ") || String(o.result || o.subtype || textoT("main.fallo")) : null;
    const ventanas = ventanasDe(o.modelUsage);
    return [...(ventanas ? [{ tipo: "contexto" as const, ventanas }] : []), { tipo: "fin", error, ttl, ...(error !== null && esLimiteDeClaude(error, o) ? { limite: true as const } : {}) }];
  }
  if (o.type === "control_response" && typeof o.response?.request_id === "string") {
    const ok = o.response.subtype === "success";
    const out: Evento[] = [{ tipo: "control", id: o.response.request_id, ok, ...(ok ? {} : { error: String(o.response.error ?? "") }) }];
    const r = o.response.response ?? {};
    // La respuesta a `get_context_usage` (`lineaContexto`): va entera a quien la pidió (contexto-desglose.ts la lee).
    if (ok && Array.isArray(r.categories)) (out[0] as { contexto?: unknown }).contexto = r;
    // La respuesta a `get_settings` (`lineaAjustesVigentes`): si Ultracode quedó en vigor.
    if (ok && r.applied && typeof r.applied === "object") (out[0] as { ultracode?: boolean | null }).ultracode = ultracodeEnVigor(r);
    // `set_permission_mode` contesta `mode`; `initialize`, `current_permission_mode`.
    const modo = esModo(r.mode) ? r.mode : esModo(r.current_permission_mode) ? r.current_permission_mode : null;
    if (ok && modo) out.push({ tipo: "modo", modo });
    if (ok && Array.isArray(r.commands)) out.push({ tipo: "comandos", lista: comandosDe(r.commands, null) });
    if (ok && Array.isArray(r.available_output_styles))
      out.push({ tipo: "estilos", actual: str(r.output_style), lista: estilosDe(r.available_output_styles) });
    return out;
  }
  if (o.type === "control_request" && typeof o.request_id === "string" && o.request?.subtype === "can_use_tool") {
    const r = o.request;
    const nombre = String(r.tool_name ?? "?");
    const plan = nombre === "ExitPlanMode" && typeof r.input?.plan === "string" ? r.input.plan : null;
    const preguntas = nombre === HERRAMIENTA_PREGUNTAS ? preguntasDe(r.input) : null;
    // En una ruta que Claude Code protege, `decision_reason` es el suyo y lo del hook viene aparte.
    const motivo = str(r.hook_ask_reason) ?? (r.decision_reason_type === "hook" ? str(r.decision_reason) : null);
    const entera = motivo && detalle(r.input, true);
    return [
      {
        tipo: "permiso",
        id: o.request_id,
        herramienta: nombre,
        // Con un motivo hay algo que decidir: va lo que corre de verdad, no cómo lo describe el modelo.
        detalle: plan === null && preguntas === null ? (entera ? (entera.length < TOPE_DETALLE ? entera : `${entera}…`) : (str(r.description) ?? detalle(r.input))) : null,
        plan,
        preguntas,
        input: r.input ?? {},
        tool_use_id: str(r.tool_use_id),
        ...(str(r.decision_reason) ? { razon: str(r.decision_reason)! } : {}),
        ...(motivo ? { motivo } : {}),
        ...(str(r.blocked_path) ? { ruta: str(r.blocked_path)! } : {}),
      },
    ];
  }
  if (o.type === "control_cancel_request" && typeof o.request_id === "string") return [{ tipo: "permisoFuera", id: o.request_id }];
  return [];
}

/** Corta lo que llega por stdout en líneas completas; lo que queda a medias vuelve como resto. */
export function cortar(resto: string, trozo: string): { lineas: string[]; resto: string } {
  const t = resto + trozo;
  const fin = t.lastIndexOf("\n");
  if (fin < 0) return { lineas: [], resto: t };
  return { lineas: t.slice(0, fin).split("\n").filter(Boolean), resto: t.slice(fin + 1) };
}

// --- lideres.json --------------------------------------------------------------

export const VERSION_LIDERES = 1;

/** Un líder lanzado desde la app (`~/.local/state/hilos/lideres.json`). */
export type Guardado = {
  sid: string;
  nombre: string;
  modelo: string;
  effort: string;
  /** Epoch: cuándo se creó y cuándo terminó su último turno (0 si nunca). */
  creado: number;
  ultimo: number;
  /** El TTL del caché de su último turno (s), si se supo. */
  cache_ttl_s: number | null;
  /** El último modo de permisos que se le vio (con el que se retoma). */
  modo: Modo;
  /** Sólo en plan: el modo en que estaba antes de entrar (si era bypass, en plan se autoaprueba como en bypass; ver `autoaprueba`). */
  modoPrevio?: Modo;
  /** "analista": el chat de Ramas (B22), que no va en la barra con los demás. */
  rol?: "analista";
  /** Dónde corre, si no es el home: uno que nació en una terminal y se retomó desde la app. */
  cwd?: string;
  /** La cuenta agregada de Claude con que corre (id de `cuentas.json`); sin ella, la de siempre. Sigue a la principal (`cuentas preferir`) desde el próximo mensaje, salvo `cuentaFija`. Nunca cambia por el cupo. */
  cuenta?: string;
  /** `true`: la persona le eligió la cuenta a mano y queda con ésa. `false`: sigue a la principal. Ausente (guardado de antes): a mano si tiene `cuentaAnterior`. */
  cuentaFija?: boolean;
  /** Ultracode prendido (flujos de varios agentes de Claude Code): se aplica tras cada arranque y en vivo. Sin él, apagado. Sólo modelos oficiales de Anthropic. */
  ultracode?: boolean;
  /** Fast prendido (modo rápido de Claude Code, `--fast-mode on`): sólo Opus y Fable. Sin él, apagado. */
  fast?: boolean;
  /** «Me voy a dormir»: hasta cuándo no está la persona y qué dejó decidir solo (ausencia.ts). Se borra cuando vuelve. */
  ausencia?: Ausencia;
  /** Lo abrió el MCP de Trama: en `default` se relanza en `auto`. Se borra cuando alguien le cambia el modo. */
  permisoAuto?: true;
  /** Las skills que casi no se usaban cuando se lanzó por primera vez (skills-lider.ts): van en «sólo nombre» en todas sus vueltas. */
  skillsNombre?: string[];
  /** Al retomar con `--resume` salió «No conversation found» y la conversación está con otra cuenta: su id (`claude`, la de siempre). Lo borra el cambio de cuenta o un arranque bueno. */
  otraCuenta?: string;
  /** La cuenta de Claude que tenía antes del último cambio que hizo la persona (id; `claude`, la de siempre): el aviso de razonamiento de otra cuenta ofrece volver a ella. */
  cuentaAnterior?: string;
  /** Epoch: cuándo se lo retomó desde la app sin proceso (vuelve a la barra un día más). */
  retomado?: number;
  /** Epoch: cuándo se vio morir a su proceso sin que la app lo cerrara (kill, OOM, se cayó). Hasta que se lo retome, la barra lo marca Murió. */
  murio?: number;
  /** Por qué murió (lo que dijo su proceso, o por qué no se pudo levantar): se muestra en Murió. */
  motivo?: string;
  /** Epoch: trama se cerró (reinicio, salida) con su proceso vivo. Al arrancar se lo levanta de nuevo con `--resume`. */
  dormido?: number;
  /** Epoch: cuándo se lanzó su proceso y todavía no terminó. Si trama se corta con él vivo (la PC, la app), al arrancar es Murió (`marcarCortados`). */
  corriendo?: number;
  /** Una rama de otro líder que todavía no tuvo su primer turno: se lanza (y se vuelve a lanzar) con `--fork-session`. */
  rama?: Rama;
  /** De qué líder salió (Ramificar / Editar antes de una compactación / «Seguir en un chat limpio»); no se borra. */
  origen?: Origen;
  /** «Seguir en un chat limpio»: en qué líder siguió éste (el último) y cuándo (epoch s). */
  sigueEn?: { sid: string; ts: number };
  /** Cuántas compactaciones llevaba cuando la persona descartó la oferta de seguir en uno limpio. */
  limpioNo?: number;
  /** Lo que pesó el primer pedido después de su última compactación, en tokens. */
  dejo?: number;
  /** Epoch: cuándo compactó por última vez. Se borra cuando la persona escribe: sin eso no se lo vuelve a compactar quieto (compacta-quieto.ts). */
  compactado?: number;
  /**
   * Las veces que la conversación siguió con un modelo de OTRO motor (Claude, Gemini, dsh, opencode), de la más vieja a la más
   * nueva. El líder es el mismo (mismo `sid`, misma fila y título); cada motor guarda su transcript aparte y la vista los junta.
   */
  cambios?: Cambio[];
  /**
   * Los puntos a los que se volvió atrás (Volver acá / Editar) donde el motor no puede retroceder su propia sesión (Gemini, dsh,
   * opencode, o un mensaje de otro motor): la vista oculta lo que había entre ese mensaje y el momento del corte. Los transcripts no se tocan.
   */
  cortes?: Corte[];
  /**
   * Una rama (Ramificar) hecha con un relevo y no con `--fork-session`: la conversación de otro líder hasta el mensaje `hasta`
   * (su `uuid`). La vista la muestra delante de lo propio; el motor nuevo la recibió como relevo, no como sesión.
   */
  heredado?: Rama;
};

/** Un corte: cuándo se volvió atrás (epoch ms) y el `uuid` del último mensaje que se conserva. */
export type Corte = { ts: number; uuid: string };

/** Los cortes que se pueden leer de un `lideres.json`: lo que no tiene forma se descarta. */
const cortesDe = (v: unknown): Corte[] =>
  Array.isArray(v) ? v.filter((c: any) => Number(c?.ts) > 0 && SID.test(String(c?.uuid))).map((c: any) => ({ ts: Number(c.ts), uuid: String(c.uuid) })) : [];

/** Un cambio de motor: cuándo (epoch ms), el modelo con el que venía y el que siguió. */
export type Cambio = { ts: number; de: string; a: string };

/** Los cambios de motor que se pueden leer de un `lideres.json`: lo que no tiene forma se descarta. */
const cambiosDe = (v: unknown): Cambio[] =>
  Array.isArray(v)
    ? v
        .filter((c: any) => Number(c?.ts) > 0 && typeof c?.de === "string" && c.de && typeof c?.a === "string" && c.a)
        .map((c: any) => ({ ts: Number(c.ts), de: String(c.de).slice(0, 200), a: String(c.a).slice(0, 200) }))
    : [];

/** ¿Sirve como id de cuenta (`claude`, la de siempre, incluida)? La forma de `uso-cuentas.ts`, que acá no se importa: esto es puro. */
const esIdCuenta = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(v);

/** El contenido de `lideres.json` → la lista; lo que no tiene forma se descarta (versión rara: vacío). */
export function leerGuardados(texto: string): Guardado[] {
  let j: any;
  try {
    j = JSON.parse(texto);
  } catch {
    return [];
  }
  if (j?.version !== VERSION_LIDERES || !Array.isArray(j.lideres)) return [];
  return j.lideres
    .filter(
      (l: any) =>
        typeof l?.sid === "string" &&
        SID.test(l.sid) &&
        typeof l.nombre === "string" &&
        typeof l.modelo === "string" &&
        typeof l.effort === "string",
    )
    .map(
      (l: any): Guardado => ({
        sid: l.sid,
        nombre: l.nombre,
        modelo: l.modelo,
        effort: l.effort,
        creado: Number(l.creado) || 0,
        ultimo: Number(l.ultimo) || 0,
        cache_ttl_s: typeof l.cache_ttl_s === "number" ? l.cache_ttl_s : null,
        modo: esModo(l.modo) ? l.modo : MODO_DEFAULT,
        ...(l.modo === "plan" && esModo(l.modoPrevio) && l.modoPrevio !== "plan" ? { modoPrevio: l.modoPrevio as Modo } : {}),
        ...(l.rol === "analista" ? { rol: "analista" as const } : {}),
        ...(typeof l.cwd === "string" && path.isAbsolute(l.cwd) ? { cwd: l.cwd } : {}),
        // La cuenta es del chat: sin estas cuatro, reiniciar Trama lo pasaba a la de siempre. A uno que no la tiene no se le inventa.
        ...(esIdCuenta(l.cuenta) && l.cuenta !== "claude" ? { cuenta: l.cuenta } : {}),
        ...(typeof l.cuentaFija === "boolean" ? { cuentaFija: l.cuentaFija } : {}),
        ...(esIdCuenta(l.cuentaAnterior) ? { cuentaAnterior: l.cuentaAnterior } : {}),
        ...(esIdCuenta(l.otraCuenta) ? { otraCuenta: l.otraCuenta } : {}),
        ...(l.ultracode === true ? { ultracode: true } : {}),
        ...(l.fast === true ? { fast: true } : {}),
        ...(ausenciaSana(l.ausencia) ? { ausencia: ausenciaSana(l.ausencia)! } : {}),
        ...(l.permisoAuto === true ? { permisoAuto: true as const } : {}),
        ...(SID.test(String(l.sigueEn?.sid)) && Number(l.sigueEn.ts) > 0 ? { sigueEn: { sid: String(l.sigueEn.sid), ts: Number(l.sigueEn.ts) } } : {}),
        ...(Number.isInteger(l.limpioNo) && l.limpioNo >= 0 ? { limpioNo: l.limpioNo } : {}),
        ...(Number(l.dejo) > 0 ? { dejo: Number(l.dejo) } : {}),
        ...(Number(l.compactado) > 0 ? { compactado: Number(l.compactado) } : {}),
        ...(Array.isArray(l.skillsNombre) ? { skillsNombre: nombresSkills(l.skillsNombre) } : {}),
        ...(Number(l.retomado) > 0 ? { retomado: Number(l.retomado) } : {}),
        ...(Number(l.murio) > 0 ? { murio: Number(l.murio) } : {}),
        ...(typeof l.motivo === "string" && l.motivo ? { motivo: l.motivo.slice(0, 300) } : {}),
        ...(Number(l.dormido) > 0 ? { dormido: Number(l.dormido) } : {}),
        ...(Number(l.corriendo) > 0 ? { corriendo: Number(l.corriendo) } : {}),
        ...(SID.test(String(l.rama?.de)) && SID.test(String(l.rama?.hasta)) ? { rama: { de: String(l.rama.de), hasta: String(l.rama.hasta) } } : {}),
        ...(SID.test(String(l.origen?.sid)) ? { origen: { sid: String(l.origen.sid), titulo: String(l.origen.titulo ?? "").slice(0, 300), ...(l.origen.limpio === true ? { limpio: true as const } : {}) } } : {}),
        ...(cambiosDe(l.cambios).length ? { cambios: cambiosDe(l.cambios) } : {}),
        ...(cortesDe(l.cortes).length ? { cortes: cortesDe(l.cortes) } : {}),
        ...(SID.test(String(l.heredado?.de)) && SID.test(String(l.heredado?.hasta)) ? { heredado: { de: String(l.heredado.de), hasta: String(l.heredado.hasta) } } : {}),
      }),
    );
}

/** El `cwd` de una sesión, del principio de su transcript (las primeras líneas pueden no traerlo). */
export function cwdDeTranscript(texto: string): string | null {
  for (const l of texto.split("\n")) {
    try {
      const cwd = JSON.parse(l)?.cwd;
      if (typeof cwd === "string" && path.isAbsolute(cwd)) return cwd;
    } catch {}
  }
  return null;
}

/** El nombre de sesión de un líder que se retoma: el suyo si sirve para `argvLider`, si no uno interno. */
export const nombreRetomado = (nombre: unknown, azar?: () => number) =>
  typeof nombre === "string" && /^[^\s\0-][^\s\0]*$/.test(nombre) ? nombre : nombreNuevo(azar);

/**
 * Un líder murió si su proceso se fue sin que la app lo cerrara y no fue una salida limpia: lo mató una señal
 * (`codigo` null: OOM, `kill -9`) o salió con error. Lo que cierra la app (`adrede`) o sale con 0 no cuenta.
 */
export const murioProceso = (adrede: boolean, codigo: number | null, error: string | null) => !adrede && (codigo === null || codigo !== 0 || error !== null);

/** La marca con que empieza el aviso que Trama le antepone a un mensaje: la vista no lo muestra. */
const MARCA_AVISO = "[trama] ";

/**
 * Al traer un líder de una terminal a Trama (o retomar uno que murió sin cerrar) se cortan las esperas en
 * segundo plano de ese proceso (un `pa --esperar`): sus workers siguen, pero nadie los recoge. El primer
 * mensaje que sale lo avisa.
 */
export const avisoTraido = (workers: number, origen: "terminal" | "murio" = "terminal") =>
  workers > 0
    ? `${MARCA_AVISO}${origen === "murio" ? "Te retomaron en Trama después de que murió tu proceso" : "Te trajeron de una terminal a Trama"} y se cortaron tus esperas: ${workers === 1 ? "tenés 1 worker corriendo" : `tenés ${workers} workers corriendo`}. Recogé ${workers === 1 ? "su resultado" : "sus resultados"} con pa --esperar-todos antes de seguir con lo demás.\n\n`
    : "";

/** Lo que los puentes (agy, dsh) ponen delante de un mensaje mandado a mitad de un turno, antes del aviso de Trama. */
const DIRECTO = /^\[Mensaje [^\n\]]*mientras trabajabas[^\n\]]*\]\n/;

/** El texto de un mensaje del usuario sin el aviso que le antepuso Trama (`avisoTraido`). */
export const sinAviso = (texto: string) => {
  const directo = DIRECTO.exec(texto)?.[0] ?? "";
  let resto = texto.slice(directo.length);
  // Pueden ir dos seguidos: el de traerlo de una terminal y la nota interna (preguntas-chat.ts, desde-donde.ts).
  while (resto.startsWith(MARCA_AVISO)) {
    const i = resto.indexOf("\n\n");
    if (i < 0) break;
    resto = resto.slice(i + 2);
  }
  return directo + resto;
};

export const escribirGuardados = (ls: Guardado[]) => JSON.stringify({ version: VERSION_LIDERES, lideres: ls }, null, 1) + "\n";

// --- Transcript ----------------------------------------------------------------
// La conversación de un líder, leída de su transcript
// (`~/.claude/projects/<dir>/<sid>.jsonl`) con las mismas reglas que
// `pa --hilo --json` (bin/pa, cmd_hilo): usuario con texto, asistente con texto
// y herramientas, los pedazos del mismo mensaje juntos, sin subagentes, y la
// misma paginación. Diferencia: cada herramienta lleva lo que hizo ("Bash: git status").

export type Crudo = {
  rol: "user" | "assistant";
  texto: string;
  herramientas: string[];
  det: Det[];
  ts: string | null;
  modelo: string | null;
  /** El esfuerzo con que contestó (`effort` de la línea del transcript). */
  effort?: string | null;
  mid: string | null;
  usage: unknown;
  /**
   * El `uuid` de su última línea del transcript (incluidos los `tool_result` que le contestan): hasta ahí se puede volver con
   * `--resume-session-at`. `null` si no se puede (las marcas, como la de compactar).
   */
  uuid: string | null;
  /** Es anterior a la última compactación: el `claude` no lo alcanza con `--resume-session-at` y hace falta una copia. */
  previa?: boolean;
  /** En una conversación con cortes o cambios de motor (`unirConvs`): el motor de cuyo transcript sale. Sin él (una parte heredada de otro líder) el mensaje no está en ningún transcript de este. */
  motor?: "claude" | "gemini" | "dsh" | "opencode" | "codex" | "grok";
  /** Lo que dice de dónde salió (espejo de `Mensaje` en src/datos/contrato.ts; src/hilo/sistema-logica.ts). */
  marcas: Marcas;
  /** Las imágenes que mandó el usuario (B26). */
  imagenes?: Imagen[];
  /** Su razonamiento (los bloques `thinking` con texto), si el transcript lo trae. */
  pensado?: string;
  /** Ids de procesos de fondo que cerraron justo después de este mensaje (adjunto `task-notification`, no es un mensaje). */
  cierres?: string[];
};

type Marcas = {
  meta?: boolean;
  /** La cola de notificaciones de otro chat (`queued-remote-notifications`), cuando la lectura que le siguió trajo mensajes: no se dibuja. */
  oculto?: boolean;
  resumen?: boolean;
  origen?: string | null;
  error?: string | null;
  compacto?: { auto: boolean; antes: number | null };
  /** `system/trama_destrabo` (agy-puente): trama cortó un bucle del modelo y le mandó el aviso; `agotado`: ya no lo intenta más. */
  destrabo?: { que: string; agotado: boolean };
  /** El líder siguió desde acá con un modelo de otro motor (`Guardado.cambios`): `modelo` es el nuevo. No sale de ningún transcript. */
  cambio?: { modelo: string };
};

/** Los campos del transcript que dicen que una línea no la escribió el usuario ni la contestó el modelo. */
function marcasDe(o: any): Marcas {
  const m: Marcas = {};
  if (o.isMeta === true) m.meta = true;
  if (o.isCompactSummary === true) m.resumen = true;
  const k = str(o.origin?.kind);
  if (k) m.origen = k;
  if (o.type === "assistant" && (o.isApiErrorMessage === true || o.message?.model === "<synthetic>"))
    m.error = str(o.error) ?? (o.isApiErrorMessage === true ? "unknown" : null);
  return m;
}

const sintetico = (m: Crudo) => m.modelo === "<synthetic>" || m.marcas.error != null;

export type Pagina = { n?: number; antes?: number | null; parcial?: boolean; colaInicio?: number; sinImagenes?: boolean };

/** El directorio de `~/.claude/projects` de una sesión abierta en `cwd` ("/Users/ana" → "-Users-ana"). */
export const dirProyecto = (cwd: string) => cwd.replace(/[^A-Za-z0-9]/g, "-");

/** Un `<task-id>` de un `<task-notification>` (el cierre de un proceso de fondo). */
const CIERRE_FONDO = /<task-id>\s*([^<\s]+)\s*<\/task-id>/g;

/** Lo que se va sabiendo de una conversación mientras se lee su transcript: sigue de donde quedó (`avanzarConv`). */
export type EstadoConv = {
  todos: Crudo[];
  /** Cada `tool_use` por su id, para pegarle el final de su `tool_result` (llega en un mensaje del usuario). */
  porId: Map<string, Det>;
  compactaciones: number;
  /** Compactó después del último mensaje del asistente: su `usage` es de antes. */
  compactada: boolean;
  /** El `uuid` de la última línea leída: si la que sigue no cuelga de ella, la conversación volvió atrás (ver `recortarConv`). */
  cola: string | null;
  /** Cada `uuid` de línea → el lugar en `todos` del mensaje que la contiene. */
  posDe: Map<string, number>;
};

export const convNueva = (): EstadoConv => ({ todos: [], porId: new Map(), compactaciones: 0, compactada: false, cola: null, posDe: new Map() });

/**
 * Deja sólo los primeros `n` mensajes. Volver atrás en el mismo transcript (`--resume-session-at`) no borra nada: lo de
 * después queda en el archivo, en una rama que ya no sigue nadie, y la línea nueva cuelga de un `uuid` anterior.
 */
function recortarConv(est: EstadoConv, n: number): void {
  est.todos.length = n;
  for (const [u, k] of est.posDe) if (k >= n) est.posDe.delete(u);
  est.compactaciones = est.todos.filter((m) => m.marcas.compacto).length;
  const marca = est.todos.findLastIndex((m) => m.marcas.compacto);
  est.compactada = marca >= 0 && !est.todos.some((m, i) => i > marca && m.rol === "assistant" && m.usage && !sintetico(m));
}

/** La conversación hasta el mensaje que contiene la línea `uuid` (el de una rama que todavía no tiene transcript), sin tocar el estado de origen. */
export function hastaUuid(est: EstadoConv, uuid: string): EstadoConv {
  const k = est.posDe.get(uuid);
  return { ...est, todos: est.todos.slice(0, k === undefined ? 0 : k + 1) };
}

/** Las notas que `ReadNotifications` trajo de otro chat (`toolUseResult.notifications`, `origin: mcp_send_message`), una tarjeta de mensaje cada una. */
function notasDeOtroChat(o: any, ts: string | null): Crudo[] {
  const ns: any[] = Array.isArray(o.toolUseResult?.notifications) ? o.toolUseResult.notifications : [];
  return ns.flatMap((n) => {
    const x = n?.origin === "mcp_send_message" && typeof n.content === "string" ? notaDeOtroChat(n.content) : null;
    return x ? [{ rol: "user" as const, texto: textoDeNota(x), herramientas: [], det: [], ts, modelo: null, mid: null, usage: null, uuid: null, marcas: { origen: "otro-chat" } }] : [];
  });
}

/** La cola de notificaciones (`queued-remote-notifications`) no se dibuja cuando la lectura que le sigue trajo mensajes. */
function ocultarColaRemota(todos: Crudo[]): void {
  const m = todos.findLast((x) => x.marcas.origen === "task-notification" && x.texto.includes("queued-remote-notifications"));
  if (m) m.marcas.oculto = true;
}

/** Suma al estado las líneas de `texto` (un transcript entero o sólo lo que creció). */
export function avanzarConv(est: EstadoConv, texto: string): void {
  for (const linea of texto.split("\n")) {
    if (!linea) continue;
    let o: unknown;
    try {
      o = JSON.parse(linea);
    } catch {
      continue;
    }
    sumarAConv(est, o);
  }
}

/** Una línea ya parseada: quien además arma otra cosa del mismo transcript (hilo-motor.ts) la lee una sola vez. */
export function sumarAConv(est: EstadoConv, o: any): void {
  const { todos, porId } = est;
  if (!o || typeof o !== "object" || o.isSidechain === true) return;
  if (o.type === "system" && o.subtype === "compact_boundary") {
    est.compactaciones++;
    est.compactada = true;
    const cm = o.compactMetadata ?? o.compact_metadata ?? {};
    const compacto = { auto: cm.trigger === "auto", antes: num(cm.preTokens ?? cm.pre_tokens) };
    // Lo anterior a una compactación el `claude` ya no lo carga ("No message found with message.uuid"): conserva su `uuid`
    // pero queda `previa`, y volver o ramificar ahí pasa por una copia de la cadena (`copiarHasta`, electron/lider.ts).
    for (const m of todos) if (m.uuid) m.previa = true;
    todos.push({ rol: "assistant", texto: "", herramientas: [], det: [], ts: o.timestamp ?? null, modelo: null, mid: null, usage: null, uuid: null, marcas: { compacto } });
    est.cola = typeof o.uuid === "string" ? o.uuid : null;
    return;
  }
  if (o.type === "system" && o.subtype === "trama_destrabo") {
    const destrabo = { que: str(o.que) ?? "", agotado: o.agotado === true };
    todos.push({ rol: "assistant", texto: "", herramientas: [], det: [], ts: o.timestamp ?? null, modelo: null, mid: null, usage: null, uuid: null, marcas: { destrabo } });
    return;
  }
  // Lo que el usuario mandó a mitad de un turno ("Mandar ya") no es una línea `user`: el CLI lo guarda como adjunto `queued_command`
  // al entregarlo en el límite de un tool_result. Se cuenta como un mensaje suyo, con su `uuid` (Editar, Volver acá, Ramificar).
  // Los que no son `prompt` (una `task-notification` de un proceso de fondo) no son del usuario.
  if (o.type === "attachment" && o.attachment?.type === "queued_command" && o.attachment.commandMode === "prompt") {
    const uuid = typeof o.uuid === "string" ? o.uuid : null;
    const texto = textoDeContenido(o.attachment.prompt);
    const imagenes = imagenesDeContenido(o.attachment.prompt);
    if (!texto && !imagenes.length) return;
    const m: Crudo = { rol: "user", texto: sinAviso(texto), herramientas: [], det: [], ts: o.timestamp ?? null, modelo: null, mid: null, usage: null, uuid, marcas: {} };
    if (imagenes.length) m.imagenes = imagenes;
    todos.push(m);
    if (uuid) {
      est.cola = uuid;
      est.posDe.set(uuid, todos.length - 1);
    }
    return;
  }
  // El aviso de un proceso de fondo que terminó a mitad de un turno: otro adjunto `queued_command`, con `commandMode: "task-notification"`.
  // No es un mensaje del usuario ni tiene `uuid` propio: cierra su tarea en el mensaje anterior (`cierres`). No toca `cola` ni `posDe`.
  if (o.type === "attachment" && o.attachment?.type === "queued_command" && o.attachment.commandMode === "task-notification") {
    const ids = [...textoDeContenido(o.attachment.prompt).matchAll(CIERRE_FONDO)].map((c) => c[1]);
    const ult = todos[todos.length - 1];
    if (ult && ids.length) ult.cierres = [...(ult.cierres ?? []), ...ids];
    return;
  }
  if (o.type !== "user" && o.type !== "assistant") return;
  const uuid = typeof o.uuid === "string" ? o.uuid : null;
  const padre = typeof o.parentUuid === "string" ? o.parentUuid : null;
  // Una línea que cuelga de un mensaje anterior al último: se volvió atrás desde ahí, lo de después es de otra rama.
  if (padre && padre !== est.cola) {
    const k = est.posDe.get(padre);
    if (k !== undefined && k < todos.length - 1) recortarConv(est, k + 1);
  }
  if (uuid) est.cola = uuid;
  const c = o.message?.content;
  let m: Crudo;
  if (o.type === "user") {
    const ts = typeof o.timestamp === "string" ? o.timestamp : null;
    for (const r of resultadosDe(c)) {
      const d = porId.get(r.id);
      if (d)
        d.resultado = {
          texto: r.texto,
          error: r.error,
          ...(r.imagenes ? { imagenes: r.imagenes } : {}),
          ...(d.nombre === HERRAMIENTA_PREGUNTAS && ts ? { ts } : {}),
        };
    }
    // Lo que ReadNotifications trajo de otro chat: una tarjeta por nota, en el lugar de la lectura.
    const notas = notasDeOtroChat(o, ts);
    if (notas.length) ocultarColaRemota(todos);
    // Bloque por bloque: lo que llegó mientras compactaba viene junto, y cada uno con su aviso.
    const t = textoDeContenido(Array.isArray(c) ? c.map((b: any) => (b?.type === "text" && typeof b.text === "string" ? { ...b, text: sinAviso(b.text) } : b)) : c);
    const imagenes = imagenesDeContenido(c);
    if (!t && !imagenes.length) {
      // Sólo resultados de herramientas: son parte del mensaje del asistente que las pidió (volver a él las incluye).
      const ult = todos[todos.length - 1];
      if (uuid && ult?.rol === "assistant" && ult.uuid !== null) {
        ult.uuid = uuid;
        est.posDe.set(uuid, todos.length - 1);
      }
      todos.push(...notas);
      return;
    }
    m = { rol: "user", texto: sinAviso(t), herramientas: [], det: [], ts: o.timestamp ?? null, modelo: null, mid: null, usage: null, uuid, marcas: marcasDe(o) };
    if (imagenes.length) m.imagenes = imagenes;
    todos.push(...notas);
  } else {
    // El mensaje sintético (límite, error de la API) no pasó por el modelo: su `usage` va en cero.
    if (o.message?.usage && o.message?.model !== "<synthetic>") est.compactada = false;
    const bs: any[] = Array.isArray(c) ? c : [];
    const usos = bs.filter((b) => b?.type === "tool_use");
    // La carpeta del chat en ese momento: desde ahí valen los enlaces relativos.
    const det = usos.map((b) => detDe(b, typeof o.cwd === "string" ? { cwd: o.cwd } : undefined));
    for (const d of det) if (d.id) porId.set(d.id, d);
    m = {
      rol: "assistant",
      texto: bs
        .filter((b) => b?.type === "text")
        .map((b) => b.text)
        .join("\n"),
      herramientas: usos.map((b) => herramienta(String(b.name ?? "?"), b.input)),
      det,
      ts: o.timestamp ?? null,
      modelo: o.message?.model ?? null,
      ...(typeof o.effort === "string" && o.effort ? { effort: o.effort } : {}),
      mid: o.message?.id ?? null,
      usage: o.message?.usage ?? null,
      uuid,
      marcas: marcasDe(o),
    };
    const pensado = pensadoDe(bs);
    if (pensado) m.pensado = pensado;
  }
  const prev = todos[todos.length - 1];
  if (m.rol === "assistant" && prev?.rol === "assistant" && m.mid !== null && prev.mid === m.mid && !sintetico(m) && !sintetico(prev)) {
    prev.texto = [prev.texto, m.texto].filter((x) => x !== "").join("\n");
    prev.herramientas.push(...m.herramientas);
    prev.det.push(...m.det);
    if (m.pensado) prev.pensado = [prev.pensado, m.pensado].filter(Boolean).join("\n\n");
    prev.usage = m.usage ?? prev.usage;
    prev.modelo = m.modelo ?? prev.modelo;
    if (uuid) {
      prev.uuid = uuid;
      est.posDe.set(uuid, todos.length - 1);
    }
  } else {
    todos.push(m);
    if (uuid) est.posDe.set(uuid, todos.length - 1);
  }
}

export function conversacionDe(id: string, transcript: string | null, texto: string, pag: Pagina = {}) {
  const est = convNueva();
  avanzarConv(est, texto);
  return paginaDe(est, id, transcript, pag);
}

/** El `uuid` del mensaje que precede al `i` de `lista`, sin contar las rayas de cambio de motor (el mensaje de después de una raya sigue al último del otro motor). */
function previoDe(lista: Crudo[], i: number): string | undefined {
  let q = i - 1;
  while (q >= 0 && lista[q].marcas.cambio) q--;
  return (q >= 0 ? lista[q].uuid : null) ?? undefined;
}

/**
 * Los mensajes que se ven, en orden: el lugar en esta lista es el `i` de cada uno en la vista. Un paso que sólo razonó (Gemini: el
 * razonamiento y su herramienta son mensajes aparte) cuenta: la tanda del stream lo tiene igual.
 */
export const visibles = (todos: readonly Crudo[]): Crudo[] =>
  todos.filter((m) => !m.marcas.oculto && (m.texto !== "" || m.herramientas.length > 0 || m.pensado || m.marcas.compacto || m.marcas.destrabo || m.marcas.cambio || m.imagenes));

/** Las imágenes de un mensaje reemplazadas por marcadores livianos (`pendiente: true`) para que la primera pantalla viaje sin megas de base64. */
export type ImagenDiferida = Imagen & { pendiente?: true };

/** Las imágenes reales de un mensaje de una página, para entregarlas enseguida después del texto (`soloImagenes`). */
export type ImagenesDeMensaje = {
  i: number;
  uuid?: string;
  imagenes?: Imagen[];
  det?: Record<string, Imagen[]>;
};

const diferirImagen = (i: Imagen): ImagenDiferida => ({ tipo: i.tipo, datos: "", pendiente: true });

/** Una página de la conversación, con la forma de `pa --hilo --json`. */
export function paginaDe(est: EstadoConv, id: string, transcript: string | null, { n = 50, antes = null, parcial = false, colaInicio = 0, sinImagenes = false }: Pagina = {}) {
  const { todos, compactaciones, compactada } = est;
  const lista = visibles(todos);
  const base = parcial ? 1 : 0;
  const total = lista.length + base;
  const k = Math.max(1, Math.min(500, Math.floor(n) || 50));
  const hastaLocal = antes == null ? lista.length : Math.min(lista.length, Math.max(0, Math.floor(antes) - base));
  const desdeLocal = Math.max(0, hastaLocal - k);
  const desde = desdeLocal + base;
  const hasta = hastaLocal + base;
  // El último que contestó el modelo: el sintético y la marca de compactar no traen `usage`.
  // Tras un cambio de motor, lo que pesaba la conversación del otro motor no es de este: hasta que conteste el nuevo, nada.
  const corte = lista.findLastIndex((m) => m.marcas.cambio);
  const k0 = lista.findLastIndex((m) => m.rol === "assistant" && !sintetico(m) && !m.marcas.compacto && !m.marcas.destrabo && !m.marcas.cambio);
  const ult = k0 > corte ? lista[k0] : undefined;
  const { perdidas, ultimo } = perdidasDe(lista);
  let imagenesPendientes = false;
  return {
    version: 1,
    id,
    proyecto: "",
    transcript,
    total,
    desde,
    hasta,
    ...(parcial ? { parcial: true as const, ...(colaInicio > 0 ? { colaInicio } : {}) } : {}),
    mensajes: lista.slice(desdeLocal, hastaLocal).map((m, j) => {
      const idx = desdeLocal + j;
      let det: Det[] | undefined = m.det.length ? m.det : undefined;
      if (sinImagenes && det?.some((d) => d.resultado?.imagenes?.length)) {
        imagenesPendientes = true;
        det = det.map((d) =>
          d.resultado?.imagenes?.length ? { ...d, resultado: { ...d.resultado, imagenes: d.resultado.imagenes.map(diferirImagen) } } : d,
        );
      }
      let imagenes: ImagenDiferida[] | undefined = m.imagenes;
      if (sinImagenes && imagenes?.length) {
        imagenesPendientes = true;
        imagenes = imagenes.map(diferirImagen);
      }
      return {
        i: desde + j,
        rol: m.rol,
        // Para volver atrás, editar y ramificar (`--resume-session-at`): hasta este mensaje, y hasta el que le precede.
        ...(m.uuid ? { uuid: m.uuid } : {}),
        ...(m.uuid && m.previa ? { previa: true } : {}),
        ...(m.uuid && previoDe(lista, idx) ? { previo: previoDe(lista, idx) } : {}),
        texto: m.texto,
        herramientas: m.herramientas,
        ...(det ? { det } : {}),
        ...(imagenes ? { imagenes } : {}),
        ...(m.pensado ? { pensado: m.pensado } : {}),
        ...(m.cierres ? { cierres: m.cierres } : {}),
        ts: m.ts,
        modelo: m.modelo,
        ...(perdidas.has(idx) ? { cachePerdida: perdidas.get(idx)! } : {}),
        ...m.marcas,
      };
    }),
    ...(imagenesPendientes ? { imagenesPendientes: true as const } : {}),
    /** Con qué modelo y esfuerzo quedó escrita la caché del chat (el último pedido contestado). */
    ...(ultimo ? { cacheDe: { modelo: ultimo.modelo, effort: ultimo.effort } } : {}),
    usage: ult?.usage ?? null,
    modelo: ult?.modelo ?? null,
    /** Cuántas veces compactó la sesión (`system/compact_boundary`); `pa --hilo` no lo trae. */
    compactaciones,
    compactada,
    /** Lo que pesó el primer pedido después de la última compactación, en tokens. */
    ...dejoDe(todos),
  };
}

/** Extrae sólo las imágenes pesadas de una página ya armada, para mandarlas en un segundo viaje tras pintar el texto. */
export function imagenesDePagina(pag: { id: string; mensajes: readonly { i: number; uuid?: string; imagenes?: readonly Imagen[]; det?: readonly Det[] }[] }) {
  const imagenes: ImagenesDeMensaje[] = [];
  for (const m of pag.mensajes) {
    const u = m.imagenes?.filter((x) => !!x.datos);
    const det: Record<string, Imagen[]> = {};
    let hayDet = false;
    for (const [k, d] of (m.det ?? []).entries()) {
      const imgs = d.resultado?.imagenes?.filter((x) => !!x.datos);
      if (imgs?.length) {
        det[d.id ?? `#${k}`] = imgs;
        hayDet = true;
      }
    }
    if (u?.length || hayDet) {
      imagenes.push({
        i: m.i,
        ...(m.uuid ? { uuid: m.uuid } : {}),
        ...(u?.length ? { imagenes: u } : {}),
        ...(hayDet ? { det } : {}),
      });
    }
  }
  return { version: 1, id: pag.id, imagenes };
}

/** Cuántas veces compactó la conversación y lo que quedó después de la última. */
export const conteoDe = (est: EstadoConv): { compactaciones: number; dejo?: number } => ({ compactaciones: est.compactaciones, ...dejoDe(est.todos) });

/** Deja de cada mensaje sólo lo que hace falta para seguir contando (y para seguir una vuelta atrás): sin textos, llamadas ni fotos. */
export function adelgazarConv(est: EstadoConv): void {
  for (const m of est.todos) {
    m.texto = "";
    if (m.det.length) m.det = [];
    if (m.herramientas.length) m.herramientas = [];
    delete m.imagenes;
    delete m.pensado;
    delete m.cierres;
  }
  est.porId.clear();
}

/** `{ dejo }` si compactó y ya contestó algo después; si no, nada. */
function dejoDe(todos: readonly Crudo[]): { dejo?: number } {
  const k = todos.findLastIndex((m) => m.marcas.compacto);
  const u = k < 0 ? null : todos.slice(k + 1).find((m) => m.rol === "assistant" && m.usage && !sintetico(m))?.usage;
  const dejo = u ? tokensDeUso(u) : null;
  return dejo ? { dejo } : {};
}
