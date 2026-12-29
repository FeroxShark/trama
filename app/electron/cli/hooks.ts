// Registro de los hooks del motor en `~/.claude/settings.json`, con la variante a elegir: los bash (`.sh`, los que se usan hoy en
// Linux) o los de Node (`.mjs`, sin jq ni bash; los de Windows y, desde la etapa 11, los de todos). Port a TypeScript de
// `registrar_hooks` de motor/scripts/instalar-producto.sh (que usa jq): mismo resultado en el settings, sin pisar lo que haya.
//
//   - PreToolUse (matcher `Bash|Read|Grep|Glob`; en Windows `Bash|PowerShell`): destructive-guard.
//   - statusLine: statusline-espejo envuelve al statusline de la persona (`<espejo> bash -c '<el de antes>'`) o, si no había,
//     va solo. Si ya lo envuelve, no se toca.
//
// Quién llama decide qué variante. Esta función NO cambia qué hooks se registran en Linux: `instalar-producto.sh` sigue con los .sh;
// el cambio a .mjs es la etapa 11 del port (motor/docs/port-windows-plan.md). Si ya hay un hook nuestro de la OTRA variante, se
// pasa a la pedida (es lo que hace falta para ese cambio); si es de la misma variante, no se toca aunque la ruta sea otra.
import { createHash } from "node:crypto";
import { copyFileSync, constants, existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { escribirAtomicoSync } from "./base/archivo.ts";

export type VarianteHook = "sh" | "mjs";
export type NombreHook = "latido" | "destructive-guard" | "statusline-espejo" | "agy-pa" | "cierre-cupo" | "nota-compactar" | "hook-compactando" | "resumen-modelos" | "filtro-inyecciones" | "ajustes-guard" | "salida-larga" | "pisada";

/** Los hooks que `instalar-producto.sh` enlaza en `~/.claude/hooks`. */
export const HOOKS_DE_CLAUDE: readonly NombreHook[] = ["latido", "destructive-guard", "statusline-espejo"];
/** El adaptador del plugin de agy (`~/.gemini/config/plugins/pa-worker`). */
export const HOOK_DE_AGY: NombreHook = "agy-pa";

/** `destructive-guard.sh` / `destructive-guard.mjs`. */
export const archivoHook = (nombre: NombreHook, variante: VarianteHook): string => `${nombre}.${variante}`;
/** Archivos que los hooks cargan desde su propia carpeta (tienen que viajar con ellos). */
export const apoyoDeHooks = (variante: VarianteHook): string[] => (variante === "sh" ? ["docker-guard.py"] : ["docker-guard.mjs"]);

/**
 * El aviso de cierre por cupo (`cierre-cupo.mjs`, con sus textos en `cierre-cupo-textos.mjs`): sólo existe en Node, también en Linux
 * (va con `node`, en las dos variantes). PostToolUse y UserPromptSubmit de cada sesión del `claude` oficial: líderes y workers.
 */
export const EVENTOS_CIERRE_CUPO = ["PostToolUse", "UserPromptSubmit"] as const;
export const ARCHIVOS_CIERRE_CUPO = ["cierre-cupo.mjs", "cierre-cupo-textos.mjs"] as const;
/** Su comando: `node '<carpeta>/cierre-cupo.mjs'`. */
export const comandoCierreCupo = (carpeta: string, o: OpcionesComando = {}): string => comandoHook("cierre-cupo", "mjs", carpeta, o);

/**
 * Lo que Claude Code lee de un comando que falla antes de sacarle el medio (default 30 000, máximo 150 000): con el default, a una salida
 * más larga le faltaba justo el final, donde está el error.
 */
export const SALIDA_DE_ERROR_MAX = "150000";
/** El grupo de PostToolUse que recorta una salida larga (`salida-larga.mjs`), en workers y líderes. Vacío si el motor no lo trae. */
export function hookSalidaLarga(carpeta: string, matcher: string, o: OpcionesComando = {}): Json[] {
  if (!existsSync(path.join(carpeta, "salida-larga.mjs"))) return [];
  return [{ matcher, hooks: [{ type: "command", command: comandoHook("salida-larga", "mjs", carpeta, o), timeout: 10 }] }];
}

/**
 * Nota antes de compactar (`nota-compactar.mjs`, con sus textos en `nota-compactar-textos.mjs`): pide una nota al pasar el umbral,
 * la copia antes de compactar y la devuelve tras compactar (`SessionStart` con matcher `compact`). Sólo existe en Node.
 */
export const EVENTOS_NOTA_COMPACTAR = [
  { evento: "PostToolUse" },
  { evento: "UserPromptSubmit" },
  { evento: "PreCompact" },
  { evento: "SessionStart", matcher: "compact" },
] as const;
export const ARCHIVOS_NOTA_COMPACTAR = ["nota-compactar.mjs", "nota-compactar-textos.mjs"] as const;
export type OpcionesNotaCompactar = OpcionesComando & {
  /** Umbral en tokens para pedir la nota (`--umbral <tokens>`). Sin él, la parte de «pedir» no corre. */
  umbral?: number | null;
  /** Umbral suave en tokens para sugerir la nota al terminar una tarea (`--umbral-tarea <tokens>`). */
  umbralTarea?: number | null;
  /** Techo en tokens contra el que se mide la ocupación (`--base <tokens>`): lo que el aviso suave dice como «%». Sin él, el aviso no dice porcentaje. */
  base?: number | null;
  /** La copia que Trama pasa por `--settings` (`--de-trama`): con `TRAMA_NOTA_SESION` en el entorno, la otra registrada no corre. */
  deTrama?: boolean;
};
/** Su comando: `node '<carpeta>/nota-compactar.mjs' --umbral <tokens> [--umbral-tarea <tokens>] [--base <tokens>]` (sin los flags si faltan). */
export function comandoNotaCompactar(carpeta: string, o: OpcionesNotaCompactar = {}): string {
  const base = comandoHook("nota-compactar", "mjs", carpeta, o);
  const u = typeof o.umbral === "number" && Number.isFinite(o.umbral) && o.umbral > 0 ? Math.round(o.umbral) : null;
  const ut = typeof o.umbralTarea === "number" && Number.isFinite(o.umbralTarea) && o.umbralTarea > 0 ? Math.round(o.umbralTarea) : null;
  const b = typeof o.base === "number" && Number.isFinite(o.base) && o.base > 0 ? Math.round(o.base) : null;
  return `${base}${u ? ` --umbral ${u}` : ""}${ut ? ` --umbral-tarea ${ut}` : ""}${b ? ` --base ${b}` : ""}${o.deTrama ? " --de-trama" : ""}`;
}

/**
 * Quién está compactando (`hook-compactando.mjs`, port a Node de `scripts/hook-compactando.sh`): PreCompact deja la marca y PostCompact la
 * saca (`electron/compactando.ts`). Mismo comando en los dos eventos, sin matcher. Va con `node` en todas las plataformas.
 */
export const EVENTOS_COMPACTANDO = ["PreCompact", "PostCompact"] as const;
export const comandoCompactando = (carpeta: string, o: OpcionesComando = {}): string => comandoHook("hook-compactando", "mjs", carpeta, o);

/**
 * El resumen de modelos para el líder (`resumen-modelos.mjs`, port a Node de `resumen-modelos.sh`): `SessionStart` sólo en `startup` y
 * `compact` (no al retomar ni al limpiar). Va con `node` en todas las plataformas.
 */
export const MATCHER_RESUMEN_MODELOS = "startup|compact";
export const comandoResumenModelos = (carpeta: string, o: OpcionesComando = {}): string => comandoHook("resumen-modelos", "mjs", carpeta, o);

/**
 * Los ajustes que limitan al agente (`ajustes-guard.mjs`): en un líder, cambiar settings, hooks, MCP o permisos pide el sí de la persona.
 * Se registra sólo para lo que edita: la terminal, Read y Grep (el archivo señuelo) los mira `destructive-guard`, que ya corre ahí, y
 * así no hay otro Node por comando. En Windows `destructive-guard` no ve las lecturas: Read lo arranca sólo si pide el señuelo (`if`
 * de Claude Code, probado con 2.1.354), y Grep no.
 * Los workers ya lo tienen en `latido`, donde es un no. Va con `node` en todas las plataformas.
 */
export const matcherAjustes = (plataforma: NodeJS.Platform = process.platform): string => `${plataforma === "win32" ? "" : "PowerShell|"}Edit|Write|MultiEdit|NotebookEdit`;
/** El que crea `electron/senuelo.ts`, en cualquier disco. */
export const LEE_SENUELO = "Read(//**/senuelo/claves-de-respaldo.env)";
export const comandoAjustesGuard = (carpeta: string, o: OpcionesComando = {}): string => comandoHook("ajustes-guard", "mjs", carpeta, o);

export type OpcionesComando = {
  /** El intérprete de la variante `.mjs` (default `node`; el instalador de Windows pasa el `node.exe` empaquetado). */
  node?: string;
  /** Con `win32` las rutas van con `/`: el shell con el que Claude Code corre los hooks las lee mejor. */
  plataforma?: NodeJS.Platform;
};

/**
 * La herramienta de shell sobre la que van las guardias (matcher de PreToolUse): `Bash`, y en Windows también `PowerShell`, la
 * terminal por defecto de Trama allá (`terminal-agentes.ts`). En Linux no cambia.
 */
export const matcherShell = (plataforma: NodeJS.Platform = process.platform): string => (plataforma === "win32" ? "Bash|PowerShell" : "Bash");

/**
 * El matcher del guard que se registra en el settings: fuera de Windows suma las herramientas de leer y buscar, para que el candado
 * de Privado (`privado-guard.mjs`) las vea también en los líderes (los workers ya lo tienen por `latido`).
 */
export const matcherGuard = (plataforma: NodeJS.Platform = process.platform): string =>
  plataforma === "win32" ? matcherShell(plataforma) : `${matcherShell(plataforma)}|Read|Grep|Glob`;

/** `@sh` de jq: siempre entre comillas simples. */
export const entreComillas = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

/**
 * Un argumento entre comillas para el shell con el que Claude Code corre los hooks. Linux: comillas simples (`@sh` de jq). Windows:
 * comillas dobles, las únicas que entienden `cmd.exe` (por donde pasa `correrHook` de `contexto-local.ts`) y Git Bash; una `"` dentro va
 * como `\"` (la lee igual el `node.exe` que recibe el argumento; una ruta de Windows no puede llevarla).
 */
export const comillasShell = (s: string, plataforma: NodeJS.Platform = process.platform): string =>
  plataforma === "win32" ? `"${s.replace(/"/g, '\\"')}"` : entreComillas(s);

function rutaParaShell(ruta: string, plataforma: NodeJS.Platform): string {
  return plataforma === "win32" ? ruta.replace(/\\/g, "/") : ruta;
}

/** El comando que se escribe en el settings (o en el JSON de `--settings` de `pa`): `bash '<ruta>.sh'` o `node '<ruta>.mjs'`. */
export function comandoHook(nombre: NombreHook, variante: VarianteHook, carpeta: string, o: OpcionesComando = {}): string {
  const plataforma = o.plataforma ?? process.platform;
  const ruta = rutaParaShell(plataforma === "win32" ? path.win32.join(carpeta, archivoHook(nombre, variante)) : path.posix.join(carpeta, archivoHook(nombre, variante)), plataforma);
  const interprete = variante === "sh" ? "bash" : rutaParaShell(o.node ?? "node", plataforma);
  const cmd = variante === "sh" || !/[\s'"]/.test(interprete) ? interprete : comillasShell(interprete, plataforma);
  return `${cmd} ${comillasShell(ruta, plataforma)}`;
}

/** El `hooks.json` del plugin de agy para la variante pedida (el de `motor/agy/pa-worker/hooks.json` es el de `sh`). */
export function hooksJsonAgy(variante: VarianteHook): Record<string, unknown> {
  const cmd = (fase: string) => (variante === "sh" ? `bash ./agy-pa.sh ${fase}` : `node ./agy-pa.mjs ${fase}`);
  return {
    "pa-worker": {
      PreToolUse: [{ matcher: "*", hooks: [{ type: "command", command: cmd("pre"), timeout: 30 }] }],
      PostToolUse: [{ matcher: "*", hooks: [{ type: "command", command: cmd("post"), timeout: 30 }] }],
      PostInvocation: [{ type: "command", command: cmd("inv"), timeout: 10 }],
    },
  };
}

type Json = Record<string, unknown>;
const esObjeto = (v: unknown): v is Json => v !== null && typeof v === "object" && !Array.isArray(v);
/** Una palabra del comando de un hook: entre comillas simples (con `'\''` adentro), dobles (con `\"` adentro) o sin comillas. */
const TOKEN = `(?:'(?:[^']|'\\\\'')*'|"(?:[^"\\\\]|\\\\.)*"|\\S+)`;
const marca = (nombre: NombreHook) => new RegExp(`${nombre}\\.(sh|mjs)`);
/** Dentro de un comando nuestro, la variante en la que está escrito. */
const varianteDe = (comando: string, nombre: NombreHook): VarianteHook | null => {
  const m = marca(nombre).exec(comando);
  return m ? (m[1] as VarianteHook) : null;
};

export type OpcionesRegistro = OpcionesComando & {
  /** La carpeta donde están los hooks (en Linux, `~/.claude/hooks`, que son enlaces a `motor/hooks`). */
  carpeta: string;
  variante: VarianteHook;
  /**
   * La nota antes de compactar de los líderes de terminal (`registrarCompactacionEnAjustes`): con umbral la registra en sus 4 eventos;
   * sin él (`null`: `nota_compactar` apagado en modelos.json) saca la que hubiera; sin la clave (`undefined`) no la toca.
   */
  nota?: OpcionesNotaCompactar | null;
};

/** Los hooks de los grupos de un evento (con `?` de jq: lo que no tiene la forma esperada se ignora). */
function comandosDe(grupos: unknown): Json[] {
  if (!Array.isArray(grupos)) return [];
  return grupos.flatMap((g) => (esObjeto(g) && Array.isArray(g.hooks) ? g.hooks.filter(esObjeto) : []));
}

const esGuard = (h: unknown): boolean => esObjeto(h) && typeof h.command === "string" && marca("destructive-guard").test(h.command);

/**
 * Un guard registrado antes sólo para `Bash` pasa a ver también Read, Grep y Glob. Si su grupo tiene hooks ajenos no se les
 * cambia el matcher: se agrega otro grupo sólo para el guard.
 */
function cubrirLectura(hooks: Json, plataforma: NodeJS.Platform | undefined): boolean {
  const grupos = hooks.PreToolUse;
  if (!Array.isArray(grupos)) return false;
  const conGuard = grupos.filter((g): g is Json & { hooks: unknown[] } => esObjeto(g) && Array.isArray(g.hooks) && g.hooks.some(esGuard));
  const ve = (matcher: unknown) => !matcher || matcher === "*" || String(matcher).includes("Read");
  if (conGuard.length === 0 || conGuard.some((g) => ve(g.matcher))) return false;
  const propio = conGuard.find((g) => g.matcher === "Bash" && g.hooks.every(esGuard));
  if (propio) propio.matcher = matcherGuard(plataforma);
  else {
    const command = (conGuard[0]!.hooks.find(esGuard) as Json).command;
    hooks.PreToolUse = [...grupos, { matcher: "Read|Grep|Glob", hooks: [{ type: "command", command }] }];
  }
  return true;
}

/**
 * Aplica el registro al objeto de settings (lo muta). Devuelve true si cambió algo. Tira si el settings tiene una forma que no se
 * puede tocar sin adivinar (el llamador avisa y no escribe nada).
 */
export function registrarEnAjustes(ajustes: Json, o: OpcionesRegistro): boolean {
  const guard = comandoHook("destructive-guard", o.variante, o.carpeta, o);
  const espejo = comandoHook("statusline-espejo", o.variante, o.carpeta, o);
  let cambio = false;

  // PreToolUse: el guard, una vez.
  if (ajustes.hooks !== undefined && ajustes.hooks !== null && !esObjeto(ajustes.hooks)) throw new Error("hooks no es un objeto");
  const hooks = (ajustes.hooks as Json | undefined) ?? undefined;
  const existentes = comandosDe(hooks?.PreToolUse).filter((h) => typeof h.command === "string" && marca("destructive-guard").test(h.command));
  if (existentes.length === 0) {
    const nuevoGrupo = { matcher: matcherGuard(o.plataforma), hooks: [{ type: "command", command: guard }] };
    const todos = (ajustes.hooks && esObjeto(ajustes.hooks) ? ajustes.hooks : (ajustes.hooks = {})) as Json;
    if (todos.PreToolUse !== undefined && todos.PreToolUse !== null && !Array.isArray(todos.PreToolUse)) throw new Error("hooks.PreToolUse no es una lista");
    todos.PreToolUse = [...((todos.PreToolUse as unknown[] | null | undefined) ?? []), nuevoGrupo];
    cambio = true;
  } else {
    for (const h of existentes) {
      if (varianteDe(h.command as string, "destructive-guard") !== o.variante) {
        h.command = guard;
        cambio = true;
      }
    }
    // En Windows, un guard registrado antes sólo para `Bash` pasa a cubrir también `PowerShell` (sin tocar el matcher de otros hooks).
    const matcher = matcherShell(o.plataforma);
    if (matcher !== "Bash" && Array.isArray(hooks?.PreToolUse)) {
      for (const g of hooks.PreToolUse) {
        if (esObjeto(g) && g.matcher === "Bash" && Array.isArray(g.hooks) && g.hooks.filter(esObjeto).some((h) => typeof h.command === "string" && marca("destructive-guard").test(h.command))) {
          g.matcher = matcher;
          cambio = true;
        }
      }
    }
  }

  if (matcherGuard(o.plataforma) !== matcherShell(o.plataforma)) cambio = cubrirLectura(ajustes.hooks as Json, o.plataforma) || cambio;

  // statusLine: el espejo envuelve al que haya.
  const sl = ajustes.statusLine;
  if (sl !== undefined && sl !== null && !esObjeto(sl)) throw new Error("statusLine no es un objeto");
  const actual = esObjeto(sl) && typeof sl.command === "string" ? sl.command : "";
  if (marca("statusline-espejo").test(actual)) {
    if (esObjeto(sl) && varianteDe(actual, "statusline-espejo") !== o.variante) {
      // `bash '<ruta>.sh' bash -c '…'` -> `node '<ruta>.mjs' bash -c '…'`: sólo cambia el principio (el intérprete y la ruta, entre comillas simples o dobles).
      const resto = actual.replace(new RegExp(`^${TOKEN}\\s+${TOKEN}`), "");
      sl.command = espejo + resto;
      cambio = true;
    }
  } else if (esObjeto(sl) && (sl.type === undefined || sl.type === null || sl.type === false ? "command" : sl.type) === "command" && actual !== "") {
    // En Windows con la variante .mjs el espejo encadena el statusline de antes en Node (`--comando`, por el shell de la plataforma): sin `bash -c`.
    sl.command = o.plataforma === "win32" && o.variante === "mjs" ? `${espejo} --comando ${comillasShell(actual, "win32")}` : `${espejo} bash -c ${entreComillas(actual)}`;
    cambio = true;
  } else if (sl === undefined || sl === null) {
    ajustes.statusLine = { type: "command", command: espejo };
    cambio = true;
  }
  return cambio;
}

/**
 * Cierre por cupo: PostToolUse y UserPromptSubmit, una vez cada uno (se agrega, nunca se pisa lo del usuario). Aparte de `registrarEnAjustes`
 * (que replica `registrar_hooks` de instalar-producto.sh) como `registrar_cierre`, su par en el .sh. Devuelve true si cambió algo.
 */
export function registrarCierreEnAjustes(ajustes: Json, o: OpcionesRegistro): boolean {
  let cambio = false;
  if (ajustes.hooks !== undefined && ajustes.hooks !== null && !esObjeto(ajustes.hooks)) throw new Error("hooks no es un objeto");
  const cierre = comandoCierreCupo(o.carpeta, o);
  for (const evento of EVENTOS_CIERRE_CUPO) {
    const h2 = (ajustes.hooks && esObjeto(ajustes.hooks) ? ajustes.hooks : (ajustes.hooks = {})) as Json;
    if (h2[evento] !== undefined && h2[evento] !== null && !Array.isArray(h2[evento])) throw new Error(`hooks.${evento} no es una lista`);
    if (comandosDe(h2[evento]).some((h) => typeof h.command === "string" && marca("cierre-cupo").test(h.command))) continue;
    h2[evento] = [...((h2[evento] as unknown[] | null | undefined) ?? []), { hooks: [{ type: "command", command: cierre, timeout: 10 }] }];
    cambio = true;
  }
  return cambio;
}

/**
 * ¿Ya está el cierre por cupo en este settings, en sus dos eventos? (el mismo criterio de `registrarCierreEnAjustes`). Un líder de
 * la app que lo ve registrado no lo repite en su `--settings`: correría dos veces por evento.
 */
export function cierreCupoRegistrado(ajustes: unknown): boolean {
  if (!esObjeto(ajustes) || !esObjeto(ajustes.hooks)) return false;
  const hooks = ajustes.hooks;
  return EVENTOS_CIERRE_CUPO.every((e) => comandosDe(hooks[e]).some((h) => typeof h.command === "string" && marca("cierre-cupo").test(h.command)));
}

/**
 * Asegura UN comando nuestro (el que tiene `marca`) en un evento: si ya está, lo deja con el `comando` pedido (y el matcher, si su
 * grupo es sólo nuestro); si no, agrega un grupo. Lo del usuario no se toca. `comando: null` lo saca. Devuelve true si cambió algo.
 */
function asegurarComando(hooks: Json, evento: string, o: { marca: RegExp; comando: string | null; matcher?: string; timeout?: number }): boolean {
  if (hooks[evento] !== undefined && hooks[evento] !== null && !Array.isArray(hooks[evento])) throw new Error(`hooks.${evento} no es una lista`);
  const grupos = ((hooks[evento] as unknown[] | null | undefined) ?? []).slice();
  const esMio = (h: unknown) => esObjeto(h) && typeof h.command === "string" && o.marca.test(h.command);
  let cambio = false;
  let puesto = false;
  const salida: unknown[] = [];
  for (const g of grupos) {
    if (!esObjeto(g) || !Array.isArray(g.hooks) || !g.hooks.some(esMio)) {
      salida.push(g);
      continue;
    }
    const otros = g.hooks.filter((h) => !esMio(h));
    if (o.comando === null || puesto) {
      cambio = true; // sacarlo (o un repetido)
      if (otros.length) salida.push({ ...g, hooks: otros });
      continue;
    }
    puesto = true;
    const mios = g.hooks.filter(esMio) as Json[];
    for (const h of mios) {
      if (h.command !== o.comando) {
        h.command = o.comando;
        cambio = true;
      }
      if (o.timeout && h.timeout !== o.timeout) {
        h.timeout = o.timeout;
        cambio = true;
      }
    }
    if (otros.length === 0 && o.matcher !== undefined && g.matcher !== o.matcher) {
      g.matcher = o.matcher;
      cambio = true;
    }
    salida.push(g);
  }
  if (!puesto && o.comando !== null) {
    const entrada: Json = { type: "command", command: o.comando, ...(o.timeout ? { timeout: o.timeout } : {}) };
    salida.push(o.matcher !== undefined ? { matcher: o.matcher, hooks: [entrada] } : { hooks: [entrada] });
    cambio = true;
  }
  if (cambio) {
    if (salida.length) hooks[evento] = salida;
    else delete hooks[evento];
  }
  return cambio;
}

/**
 * Lo de la compactación para los líderes de terminal, en Node para todas las plataformas (es lo que el instalador de Linux registra con
 * `scripts/registrar-hook.mjs` y `instalar-producto.sh`, y en Windows no había): `hook-compactando` (PreCompact y PostCompact), el
 * resumen de modelos (SessionStart `startup|compact`) y, con `o.nota`, `nota-compactar` en sus 4 eventos. Un registro de antes con la
 * variante .sh pasa a la .mjs. Devuelve true si cambió algo.
 */
export function registrarCompactacionEnAjustes(ajustes: Json, o: OpcionesRegistro): boolean {
  if (ajustes.hooks !== undefined && ajustes.hooks !== null && !esObjeto(ajustes.hooks)) throw new Error("hooks no es un objeto");
  const hooks = (ajustes.hooks && esObjeto(ajustes.hooks) ? ajustes.hooks : {}) as Json;
  let cambio = false;
  const comp = comandoCompactando(o.carpeta, o);
  for (const e of EVENTOS_COMPACTANDO) cambio = asegurarComando(hooks, e, { marca: marca("hook-compactando"), comando: comp }) || cambio;
  cambio = asegurarComando(hooks, "SessionStart", { marca: marca("resumen-modelos"), comando: comandoResumenModelos(o.carpeta, o), matcher: MATCHER_RESUMEN_MODELOS, timeout: 10 }) || cambio;
  const conNota = !!o.nota && typeof o.nota.umbral === "number" && o.nota.umbral > 0;
  const nota = conNota ? comandoNotaCompactar(o.carpeta, { ...o, ...o.nota }) : null;
  if (o.nota !== undefined) {
    for (const e of EVENTOS_NOTA_COMPACTAR) {
      // `SessionStart` ya tiene al resumen en otro grupo: el de la nota lleva su matcher `compact` y se distingue por la marca.
      cambio = asegurarComando(hooks, e.evento, { marca: marca("nota-compactar"), comando: nota, matcher: "matcher" in e ? e.matcher : undefined, timeout: 10 }) || cambio;
    }
  }
  if (cambio && ajustes.hooks !== hooks) ajustes.hooks = hooks;
  if (cambio && Object.keys(hooks).length === 0) delete ajustes.hooks;
  return cambio;
}

/**
 * La guardia de ajustes de los líderes, en PreToolUse. Aparte, como `registrar_ajustes` de instalar-producto.sh. Un registro de antes (corría con
 * cada herramienta) pasa a este. Devuelve true si cambió algo.
 */
export function registrarAjustesGuardEnAjustes(ajustes: Json, o: OpcionesRegistro): boolean {
  if (ajustes.hooks !== undefined && ajustes.hooks !== null && !esObjeto(ajustes.hooks)) throw new Error("hooks no es un objeto");
  const hooks = (ajustes.hooks && esObjeto(ajustes.hooks) ? ajustes.hooks : (ajustes.hooks = {})) as Json;
  if (hooks.PreToolUse !== undefined && hooks.PreToolUse !== null && !Array.isArray(hooks.PreToolUse)) throw new Error("hooks.PreToolUse no es una lista");
  const esMio = (h: unknown) => esObjeto(h) && typeof h.command === "string" && marca("ajustes-guard").test(h.command);
  const conMio = (g: unknown): g is Json & { hooks: unknown[] } => esObjeto(g) && Array.isArray(g.hooks) && g.hooks.some(esMio);
  const hook = { type: "command", command: comandoAjustesGuard(o.carpeta, o), timeout: 10 };
  const quiero: Json[] = [{ matcher: matcherAjustes(o.plataforma), hooks: [hook] }];
  if ((o.plataforma ?? process.platform) === "win32") quiero.push({ matcher: "Read", hooks: [{ ...hook, if: LEE_SENUELO }] });
  const grupos = (hooks.PreToolUse as unknown[] | null | undefined) ?? [];
  if (isDeepStrictEqual(grupos.filter(conMio), quiero)) return false;
  const ajenos = grupos.flatMap((g) => {
    if (!conMio(g)) return [g];
    const otros = g.hooks.filter((h) => !esMio(h));
    return otros.length ? [{ ...g, hooks: otros }] : [];
  });
  hooks.PreToolUse = [...ajenos, ...quiero];
  return true;
}

export type ResultadoRegistro =
  | { estado: "registrado"; destino: string; copia?: string }
  | { estado: "ya"; destino: string }
  | { estado: "invalido"; motivo: string };

const aaaammdd = (d: Date) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;

/**
 * Registra los hooks en un `settings.json` (lo crea si falta). Si es un enlace (dotfiles) escribe el archivo real. Antes de
 * cambiar uno que ya tenía algo deja una copia `<settings>.trama-bak-AAAAMMDD` (sin pisar una anterior). Si el archivo no es un
 * objeto JSON no lo toca. Conserva el modo del archivo (un settings con claves no queda legible por todos).
 */
export function registrarEnArchivo(settings: string, o: OpcionesRegistro, ahora: Date = new Date()): ResultadoRegistro {
  const existe = existsSync(settings);
  const real = existe ? realpathSync(settings) : settings;
  let ajustes: Json = {};
  if (existe) {
    const texto = readFileSync(real, "utf8").replace(/^﻿/, "");
    if (texto.trim() !== "") {
      try {
        const j: unknown = JSON.parse(texto);
        if (!esObjeto(j)) return { estado: "invalido", motivo: `${settings} no es un objeto JSON` };
        ajustes = j;
      } catch {
        return { estado: "invalido", motivo: `${settings} no es un JSON válido` };
      }
    }
  }
  const antes = JSON.stringify(ajustes);
  const vacio = antes === "{}";
  try {
    const a = registrarEnAjustes(ajustes, o);
    const b = registrarCierreEnAjustes(ajustes, o);
    const c = registrarCompactacionEnAjustes(ajustes, o);
    // Sólo si el archivo está: una instalación de antes sin él tendría un hook que falla en cada herramienta.
    const d = existsSync(path.join(o.carpeta, "ajustes-guard.mjs")) && registrarAjustesGuardEnAjustes(ajustes, o);
    if (!(a || b || c || d) || JSON.stringify(ajustes) === antes) return { estado: "ya", destino: real };
  } catch (e) {
    return { estado: "invalido", motivo: `${settings}: ${(e as Error).message}` };
  }
  let copia: string | undefined;
  if (existe && !vacio) {
    copia = `${settings}.trama-bak-${aaaammdd(ahora)}`;
    try {
      copyFileSync(settings, copia, constants.COPYFILE_EXCL);
    } catch {
      /* ya había una de hoy: no se pisa */
    }
  }
  escribirAtomicoSync(real, `${JSON.stringify(ajustes, null, 2)}\n`, { modo: existe ? statSync(real).mode & 0o777 : 0o600 });
  return { estado: "registrado", destino: real, copia };
}

// --- Guardia de Codex (`hooks.json` + confianza en `config.toml`) -----------------------------------------------------------------------
// En Codex 0.171+, el feature `hooks` viene habilitado por defecto (`stable: true`), pero un hook de usuario (`$CODEX_HOME/hooks.json`)
// sólo corre si tiene confianza guardada en `$CODEX_HOME/config.toml` bajo `[hooks.state."<ruta-hooks.json>:<evento>:<grupo>:<índice>"]`
// con `trusted_hash = "sha256:<hex>"` y sin `enabled = false` (`codex-rs/hooks/src/engine/discovery.rs`, `config_rules.rs` y `fingerprint.rs`).
// La ruta de la clave es la absoluta sin resolver symlinks (`AbsolutePathBuf::from_absolute_path`): si cambia `CODEX_HOME` (preset o cuenta
// agregada), la clave cambia aunque `hooks.json` sea un enlace.

export const MATCHER_GUARDIA_CODEX = "Bash|PowerShell|shell_command|exec_command";
export const MENSAJE_GUARDIA_CODEX = "Revisando las reglas del worker de Trama";
export const TIMEOUT_GUARDIA_CODEX = 10;
export const MATCHER_FILTRO_CODEX = `${MATCHER_GUARDIA_CODEX}|mcp__.*`;
export const MENSAJE_FILTRO_CODEX = "Marcando lo que viene de afuera (Trama)";

const comillasCodex = (s: string, win: boolean) => `'${s.replaceAll("'", win ? "''" : "'\\''")}'`;

/** El comando del hook PreToolUse de Codex (`guardias-worker.mjs codex`). */
export function comandoGuardiaCodex(guardia: string, o: OpcionesComando = {}): string {
  const win = (o.plataforma ?? process.platform) === "win32";
  const node = o.node ?? process.execPath;
  return `${win ? "& " : ""}${comillasCodex(node, win)} ${comillasCodex(guardia, win)} codex`;
}

export type DatosHashHookCodex = {
  /** Etiqueta de evento en `hooks.state` (`pre_tool_use`, `post_tool_use`, etc.). Default: `pre_tool_use`. */
  evento?: string;
  matcher?: string | null;
  command: string;
  /** Timeout en segundos (Codex normaliza a `timeout ?? 600`, mínimo 1; en `session_end`/`interrupt`, 1..3). */
  timeout?: number;
  async?: boolean;
  statusMessage?: string | null;
  additionalContextLimit?: number | null;
};

const ordenarJson = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(ordenarJson);
  if (esObjeto(v)) {
    const res: Json = {};
    for (const k of Object.keys(v).sort()) res[k] = ordenarJson(v[k]);
    return res;
  }
  return v;
};

/**
 * Huella `sha256:<hex>` que Codex 0.171+ compara contra `hooks.state."<clave>".trusted_hash`:
 * serializa `NormalizedHookIdentity` con claves ordenadas y JSON compacto (`version_for_toml`).
 */
export function hashHookCodex(o: DatosHashHookCodex): string {
  const evento = o.evento ?? "pre_tool_use";
  const timeout =
    evento === "session_end" || evento === "interrupt"
      ? Math.min(3, Math.max(1, o.timeout ?? 1))
      : Math.max(1, o.timeout ?? 600);
  const handler: Json = {
    type: "command",
    command: o.command,
    timeout,
    async: Boolean(o.async),
  };
  if (typeof o.statusMessage === "string") handler.statusMessage = o.statusMessage;
  if (typeof o.additionalContextLimit === "number" && o.additionalContextLimit !== 2500) {
    handler.additionalContextLimit = o.additionalContextLimit;
  }
  const identidad: Json = { event_name: evento, hooks: [handler] };
  if (typeof o.matcher === "string" && o.matcher.trim() !== "") identidad.matcher = o.matcher;
  const canon = JSON.stringify(ordenarJson(identidad));
  return `sha256:${createHash("sha256").update(canon, "utf8").digest("hex")}`;
}

/** Clave de `[hooks.state."<clave>"]` en `config.toml` (`codex-rs/hooks/src/lib.rs`: `hook_key`). */
export const claveEstadoHookCodex = (archivoHooks: string, evento: string, grupo: number, indice: number): string =>
  `${archivoHooks}:${evento}:${grupo}:${indice}`;

const RE_ENCABEZADO_HOOK_CODEX = /^\s*\[\s*hooks\s*\.\s*state\s*\.\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')\s*\](\s*(?:#.*)?)$/;

function encabezadoHookCodex(linea: string): { clave: string; cola: string } | null {
  const m = RE_ENCABEZADO_HOOK_CODEX.exec(linea);
  if (!m) return null;
  if (m[2] !== undefined) return { clave: m[2], cola: m[3] ?? "" };
  try {
    return { clave: JSON.parse(`"${m[1]}"`) as string, cola: m[3] ?? "" };
  } catch {
    return null;
  }
}

/**
 * Deja `[hooks.state."<clave>"]` con `enabled = true` y `trusted_hash = "<hash>"` en un `config.toml`, sin tocar el resto del archivo.
 * Idempotente: si ya tiene esos valores, devuelve el texto tal cual.
 */
export function aplicarConfianzaHookCodex(toml: string, clave: string, hash: string): string {
  const nl = toml.includes("\r\n") ? "\r\n" : "\n";
  const lineas = toml === "" ? [] : toml.split(/\r?\n/);
  const ini = lineas.findIndex((l) => encabezadoHookCodex(l)?.clave === clave);
  const bloque = [`[hooks.state.${JSON.stringify(clave)}]`, "enabled = true", `trusted_hash = ${JSON.stringify(hash)}`];
  if (ini < 0) {
    const cuerpo = `${bloque.join(nl)}${nl}`;
    if (toml === "") return cuerpo;
    const sep = toml.endsWith("\n") ? (toml.endsWith("\n\n") || toml.endsWith("\r\n\r\n") ? "" : nl) : `${nl}${nl}`;
    return `${toml}${sep}${cuerpo}`;
  }
  let fin = lineas.findIndex((l, i) => i > ini && /^\s*\[/.test(l));
  if (fin < 0) fin = lineas.length;
  let blancas = 0;
  while (fin - blancas - 1 > ini && lineas[fin - blancas - 1]!.trim() === "") blancas++;
  const res = [...lineas.slice(0, ini), ...bloque, ...lineas.slice(fin - blancas)].join(nl);
  return res.endsWith("\n") ? res : `${res}${nl}`;
}

/**
 * Reescribe las claves `[hooks.state."<origenHooks>:..."]` de un `config.toml` para que apunten a `<destinoHooks>:...`
 * (cuando se copia/enlaza `hooks.json` a un `CODEX_HOME` temporal de un preset).
 */
export function remapearConfianzaHooksCodex(toml: string, origenHooks: string, destinoHooks: string): string {
  if (!toml || origenHooks === destinoHooks) return toml;
  const prefijo = `${origenHooks}:`;
  const nl = toml.includes("\r\n") ? "\r\n" : "\n";
  return toml
    .split(/\r?\n/)
    .map((linea) => {
      const enc = encabezadoHookCodex(linea);
      if (!enc || !enc.clave.startsWith(prefijo)) return linea;
      const nueva = `${destinoHooks}:${enc.clave.slice(prefijo.length)}`;
      return `[hooks.state.${JSON.stringify(nueva)}]${enc.cola}`;
    })
    .join(nl);
}

const esHookGuardiaCodex = (h: unknown): h is Json =>
  esObjeto(h) &&
  (h.statusMessage === MENSAJE_GUARDIA_CODEX ||
    (typeof h.command === "string" && /guardias-worker\.mjs['"]?\s+codex(?:\s|$)/.test(h.command)));

function rutaDeComando(comando: string, archivo: string): string | null {
  const tokens = comando.match(/'(?:[^']|'\\''|'')*'|"(?:[^"\\]|\\.)*"|\S+/g) ?? [];
  for (const t of tokens) {
    const limpio =
      t.startsWith("'") && t.endsWith("'")
        ? t.slice(1, -1).replaceAll("'\\''", "'").replaceAll("''", "'")
        : t.startsWith('"') && t.endsWith('"')
          ? t.slice(1, -1).replace(/\\(["\\])/g, "$1")
          : t;
    if (limpio.endsWith(archivo)) return limpio;
  }
  return null;
}

function datosHashDesdeEntradaCodex(grupo: Json, hook: Json, evento = "pre_tool_use"): DatosHashHookCodex {
  return {
    evento,
    matcher: typeof grupo.matcher === "string" ? grupo.matcher : null,
    command: typeof hook.command === "string" ? hook.command : "",
    timeout: typeof hook.timeout === "number" ? hook.timeout : undefined,
    async: Boolean(hook.async),
    statusMessage: typeof hook.statusMessage === "string" ? hook.statusMessage : null,
    additionalContextLimit: typeof hook.additionalContextLimit === "number" ? hook.additionalContextLimit : null,
  };
}

/** Busca un hook de Trama en un evento de un `hooks.json` ya parseado. */
function ubicarHookCodex(config: Json, evento: string, es: (h: unknown) => h is Json): { grupo: number; indice: number; entradaGrupo: Json; entradaHook: Json } | null {
  const hooks = esObjeto(config.hooks) ? config.hooks : config;
  const grupos = hooks[evento];
  if (!Array.isArray(grupos)) return null;
  for (let g = 0; g < grupos.length; g++) {
    const grupo: unknown = grupos[g];
    if (!esObjeto(grupo) || !Array.isArray(grupo.hooks)) continue;
    for (let i = 0; i < grupo.hooks.length; i++) {
      const h: unknown = grupo.hooks[i];
      if (es(h)) return { grupo: g, indice: i, entradaGrupo: grupo, entradaHook: h };
    }
  }
  return null;
}
const ubicarGuardiaCodex = (config: Json) => ubicarHookCodex(config, "PreToolUse", esHookGuardiaCodex);

const confiarFiltroCodex = (toml: string, archivoHooks: string, m: { grupo: number; indice: number; entradaGrupo: Json; entradaHook: Json }): string =>
  aplicarConfianzaHookCodex(
    toml,
    claveEstadoHookCodex(archivoHooks, "post_tool_use", m.grupo, m.indice),
    hashHookCodex(datosHashDesdeEntradaCodex(m.entradaGrupo, m.entradaHook, "post_tool_use")),
  );

export type OpcionesGuardiaCodex = OpcionesComando & {
  /** Ruta absoluta a `guardias-worker.mjs`. */
  guardia: string;
  /**
   * Si true y ya hay un hook de `guardias-worker.mjs codex` en `hooks.json` cuyo archivo existe, conserva su comando
   * (evita pisar la instalación fija con un worktree temporal) y sólo garantiza su confianza en `config.toml`.
   */
  conservarExistente?: boolean;
};

export type ResultadoGuardiaCodex =
  | { estado: "registrado" | "ya"; archivoHooks: string; archivoConfig: string; clave: string; hash: string }
  | { estado: "invalido"; motivo: string };

/**
 * Registra el hook `guardias-worker.mjs codex` en `<carpetaCodex>/hooks.json` y deja su confianza (`enabled = true` + `trusted_hash`)
 * en `<carpetaCodex>/config.toml`. Conserva los demás hooks y ajustes; si los archivos son enlaces escribe el destino real, usando la
 * ruta sin resolver de `hooks.json` como clave (igual que Codex 0.171+). Si al lado de la guardia está `filtro-inyecciones.mjs`,
 * lo registra igual en PostToolUse (el mismo filtro que los workers de Claude).
 */
export function registrarGuardiaCodex(carpetaCodex: string, o: OpcionesGuardiaCodex): ResultadoGuardiaCodex {
  const archivoHooks = path.resolve(carpetaCodex, "hooks.json");
  const archivoConfig = path.resolve(carpetaCodex, "config.toml");
  const existeHooks = existsSync(archivoHooks);
  const realHooks = existeHooks ? realpathSync(archivoHooks) : archivoHooks;
  let config: Json = {};
  if (existeHooks) {
    const texto = readFileSync(realHooks, "utf8").replace(/^\uFEFF/, "");
    if (texto.trim() !== "") {
      try {
        const j: unknown = JSON.parse(texto);
        if (!esObjeto(j)) return { estado: "invalido", motivo: `${archivoHooks} no contiene un objeto JSON` };
        config = j;
      } catch {
        return { estado: "invalido", motivo: `no pude leer ${archivoHooks}` };
      }
    }
  }
  // Codex 0.171 exige el envoltorio `{ "hooks": { ... } }` (`HooksFile` tiene `deny_unknown_fields`).
  let hooks: Json;
  let cambioHooks = false;
  if (config.hooks !== undefined) {
    if (!esObjeto(config.hooks)) return { estado: "invalido", motivo: `hooks en ${archivoHooks} no es un objeto` };
    hooks = config.hooks;
  } else {
    const directos = Object.keys(config).filter((k) => /^[A-Z]/.test(k));
    hooks = {};
    for (const k of directos) {
      hooks[k] = config[k];
      delete config[k];
      cambioHooks = true;
    }
    config.hooks = hooks;
  }
  if (hooks.PreToolUse !== undefined && !Array.isArray(hooks.PreToolUse)) {
    return { estado: "invalido", motivo: `no pude leer PreToolUse de ${archivoHooks}` };
  }
  const grupos = (hooks.PreToolUse as unknown[] | undefined) ?? (hooks.PreToolUse = []);
  const registro: Json = {
    type: "command",
    command: comandoGuardiaCodex(o.guardia, o),
    timeout: TIMEOUT_GUARDIA_CODEX,
    statusMessage: MENSAJE_GUARDIA_CODEX,
  };
  let encontrado = ubicarGuardiaCodex(config);
  if (encontrado) {
    const actual = encontrado.entradaHook;
    const rutaActual = typeof actual.command === "string" ? rutaDeComando(actual.command, "guardias-worker.mjs") : null;
    const conservar = Boolean(o.conservarExistente && rutaActual && existsSync(rutaActual));
    if (!conservar && JSON.stringify(actual) !== JSON.stringify(registro)) {
      (encontrado.entradaGrupo.hooks as unknown[])[encontrado.indice] = registro;
      encontrado.entradaHook = registro;
      cambioHooks = true;
    }
  } else {
    const nuevoGrupo: Json = { matcher: MATCHER_GUARDIA_CODEX, hooks: [registro] };
    const idx = grupos.length;
    grupos.push(nuevoGrupo);
    encontrado = { grupo: idx, indice: 0, entradaGrupo: nuevoGrupo, entradaHook: registro };
    cambioHooks = true;
  }
  const modoHooks = existeHooks ? statSync(realHooks).mode & 0o777 : 0o600;
  const escribirHooks = () => {
    mkdirSync(path.dirname(realHooks), { recursive: true });
    escribirAtomicoSync(realHooks, `${JSON.stringify(config, null, 2)}\n`, { modo: modoHooks });
  };
  if (cambioHooks) escribirHooks();

  // El filtro de lo que viene de afuera. Un `PostToolUse` que no es una lista es de la persona: no se toca.
  const filtro = path.join(path.dirname(o.guardia), "filtro-inyecciones.mjs");
  let marca: { grupo: number; indice: number; entradaGrupo: Json; entradaHook: Json } | null = null;
  if (existsSync(filtro) && (hooks.PostToolUse === undefined || Array.isArray(hooks.PostToolUse))) {
    const post = (hooks.PostToolUse as unknown[] | undefined) ?? (hooks.PostToolUse = []);
    const registroFiltro: Json = {
      type: "command",
      command: comandoGuardiaCodex(filtro, o),
      timeout: TIMEOUT_GUARDIA_CODEX,
      statusMessage: MENSAJE_FILTRO_CODEX,
    };
    let cambioFiltro = false;
    marca = ubicarHookCodex(config, "PostToolUse", (h): h is Json => esObjeto(h) && h.statusMessage === MENSAJE_FILTRO_CODEX);
    if (marca) {
      const actual = marca.entradaHook;
      const rutaActual = typeof actual.command === "string" ? rutaDeComando(actual.command, "filtro-inyecciones.mjs") : null;
      const conservar = Boolean(o.conservarExistente && rutaActual && existsSync(rutaActual));
      if (!conservar && JSON.stringify(actual) !== JSON.stringify(registroFiltro)) {
        (marca.entradaGrupo.hooks as unknown[])[marca.indice] = registroFiltro;
        marca.entradaHook = registroFiltro;
        cambioFiltro = true;
      }
    } else {
      const entradaGrupo: Json = { matcher: MATCHER_FILTRO_CODEX, hooks: [registroFiltro] };
      marca = { grupo: post.length, indice: 0, entradaGrupo, entradaHook: registroFiltro };
      post.push(entradaGrupo);
      cambioFiltro = true;
    }
    if (cambioFiltro) {
      cambioHooks = true;
      escribirHooks();
    }
  }

  const clave = claveEstadoHookCodex(archivoHooks, "pre_tool_use", encontrado.grupo, encontrado.indice);
  const hash = hashHookCodex(datosHashDesdeEntradaCodex(encontrado.entradaGrupo, encontrado.entradaHook));
  const existeConfig = existsSync(archivoConfig);
  const realConfig = existeConfig ? realpathSync(archivoConfig) : archivoConfig;
  const tomlAntes = existeConfig ? readFileSync(realConfig, "utf8") : "";
  let tomlNuevo = aplicarConfianzaHookCodex(tomlAntes, clave, hash);
  if (marca) tomlNuevo = confiarFiltroCodex(tomlNuevo, archivoHooks, marca);
  const cambioConfig = tomlNuevo !== tomlAntes;
  if (cambioConfig) {
    mkdirSync(path.dirname(realConfig), { recursive: true });
    escribirAtomicoSync(realConfig, tomlNuevo, {
      modo: existeConfig ? statSync(realConfig).mode & 0o777 : 0o600,
    });
  }
  return { estado: cambioHooks || cambioConfig ? "registrado" : "ya", archivoHooks, archivoConfig, clave, hash };
}

/**
 * Copia `hooks.json` y `config.toml` de `orig` a un `CODEX_HOME` aislado (`tmp`), remapeando las claves `[hooks.state."..."]`
 * a `<tmp>/hooks.json` y asegurando que la guardia de Trama (si está en `hooks.json`) quede habilitada y confiable sin tocar `orig`.
 * Devuelve `false` si `orig/hooks.json` no existe (quien llama puede seguir enlazando `config.toml` como antes).
 */
export function copiarHooksCodexAislado(orig: string, tmp: string): boolean {
  const origHooks = path.resolve(orig, "hooks.json");
  if (!existsSync(origHooks)) return false;
  const tmpHooks = path.resolve(tmp, "hooks.json");
  const origConfig = path.resolve(orig, "config.toml");
  const tmpConfig = path.resolve(tmp, "config.toml");
  const textoHooks = readFileSync(origHooks, "utf8");
  writeFileSync(tmpHooks, textoHooks, { mode: 0o600 });
  const tomlOrig = existsSync(origConfig) ? readFileSync(origConfig, "utf8") : "";
  let toml = remapearConfianzaHooksCodex(tomlOrig, origHooks, tmpHooks);
  try {
    const parsed: unknown = JSON.parse(textoHooks.replace(/^\uFEFF/, ""));
    if (esObjeto(parsed)) {
      const guardia = ubicarGuardiaCodex(parsed);
      if (guardia) {
        const clave = claveEstadoHookCodex(tmpHooks, "pre_tool_use", guardia.grupo, guardia.indice);
        const hash = hashHookCodex(datosHashDesdeEntradaCodex(guardia.entradaGrupo, guardia.entradaHook));
        toml = aplicarConfianzaHookCodex(toml, clave, hash);
      }
    }
  } catch {
    /* hooks.json inválido: se deja lo remapeado */
  }
  writeFileSync(tmpConfig, toml, { mode: 0o600 });
  return true;
}
