// Lo propio de un chat (líder) de Grok: cómo se lanza `grok agent stdio` (ACP) y qué se hace con cada permiso que pide. Lo usa el puente
// (dsh-puente.ts) y lo prueba tests/grok-chat.test.ts. Sin Electron. Reglas: docs/reglas/grok.md, «El chat».
// - Grok se lanza siempre en su modo de preguntar, y si la configuración de la persona le aprueba cosas por adelantado no arranca (grok-permisos.ts).
//   El modo del chat lo aplica Trama al contestar, después de la guardia y del candado de secretos.
// - Un permiso que no se entiende se niega, y nunca se contesta «siempre»: eso lo guardaría Grok en la carpeta de la persona.
import { execFile } from "node:child_process";
import { mkdirSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { PedidoPermiso } from "./acp.ts";
import { CLAVES_DE_TRAMA, clavesMovidas, esSecreto, globsSecretos, sinMayusculas } from "./archivos-secretos.ts";
import { entornoAgy } from "./binario.ts";
import { grokSinCupo } from "./cli/pa/cupo-grok.ts";
import { entornoConsultaGrok, esModeloGrokValido, grokHome, sinSesionGrok } from "./cli/grok-modelos.ts";
import { noEntraEnWindows, SIN_COMPAT } from "./cli/pa/motores/grok.ts";
import { errorT, textoT } from "./errores.ts";
import { impedimentoGrok } from "./grok-permisos.ts";
import { configTrama, plataformaActual, type Plataforma } from "./rutas.ts";

type Obj = Record<string, any>;
type Env = Record<string, string | undefined>;

/** `grok:grok-4.6` → `grok-4.6`; null si no es un modelo de Grok (los de otras compañías se cobran aparte y no se lanzan). */
export function parsearGrok(modelo: string): string | null {
  const m = /^grok:(.+)$/i.exec(modelo.trim());
  return m && esModeloGrokValido(m[1]!) ? m[1]!.toLowerCase() : null;
}

/** Una ruta como la escriben las reglas de Grok: con `/`, y sin los signos que ahí significan otra cosa. */
const limpia = (f: string) => f.replace(/\\/g, "/").replace(/[[\]{}()]/g, "?");

/**
 * Los secretos como reglas de Grok: leer no pide permiso, así que ahí el candado son éstas. Salen de la misma lista que `esSecreto` y
 * `clavesMovidas` (archivos-secretos.ts): se agregan allá, no acá.
 */
export function reglasSecretosGrok(env: Env, home: string, plat: Plataforma = plataformaActual()): string[] {
  // Las movidas pueden ser un archivo o una carpeta. La carpeta de cuentas de Trama va entera, como en el encierro de los lectores.
  const movidas = [...clavesMovidas({ env, home, plat }), ...CLAVES_DE_TRAMA.map((x) => path.join(configTrama(env, home, plat), x))].map(limpia);
  // Y lo que Grok deje al lado de su sesión.
  const globs = globsSecretos();
  // En Windows las variantes no entran holgadas en la línea de comandos.
  const nombres = plat === "win32" ? globs : [...globs, ...globs.map(sinMayusculas)];
  const propias = [...movidas.flatMap((x) => [x, `${x}/**`]), `${limpia(grokHome(env, home, plat))}/auth*`];
  const rutas = [...nombres, ...propias.flatMap((x) => conCasa(x, home, plat))];
  return [...new Set(rutas)].map((x) => `Read(${x})`);
}

/** Lo que cae en la casa va además con `~/`: Grok compara un pedido escrito así sin expandirlo (guía 22). */
function conCasa(ruta: string, home: string, plat: Plataforma): string[] {
  const casa = `${limpia(home).replace(/\/+$/, "")}/`;
  const igual = (x: string) => (plat === "win32" ? x.toLowerCase() : x);
  return igual(ruta).startsWith(igual(casa)) ? [ruta, `~/${ruta.slice(casa.length)}`] : [ruta];
}

/** Argumentos y entorno del `grok` de un chat. `guardia`: la carpeta del plugin con el hook (`ponerPluginGuardia`). */
export function armarGrokLider(o: { programa: string; slug: string; plan: boolean; guardia: string; env: Env; home: string; sid: string; nombre: string; cwd: string; plat?: Plataforma; sistema?: string }): { args: string[]; env: Env } {
  const plat = o.plat ?? plataformaActual();
  const impide = impedimentoGrok({ env: o.env, home: o.home, cwd: o.cwd, plat, sistema: o.sistema });
  if (impide) throw errorT(impide.clave, { archivo: impide.archivo });
  // En plan, que no edite lo garantiza Grok: `deny` les gana a los permisos que la persona tenga guardados.
  const negar = [...reglasSecretosGrok(o.env, o.home, plat), ...conCasa(`${limpia(grokHome(o.env, o.home, plat))}/**`, o.home, plat).map((x) => `Edit(${x})`),...(o.plan ? ["Edit"] : [])];
  // `--no-leader`: con el proceso compartido de Grok, las reglas y el plugin de este chat no valdrían.
  // El modo de preguntar va en la línea de comandos, que le gana a la configuración.
  const args = ["--permission-mode", "default", ...negar.flatMap((r) => ["--deny", r]), "agent", "--no-leader", "-m", o.slug, "--plugin-dir", o.guardia, "stdio"];
  const larga = plat === "win32" ? noEntraEnWindows(o.programa, args) : "";
  if (larga) throw new Error(larga);
  const { CLAUDE_CONFIG_DIR: _c, TRAMA_MCP_ACP: _m, GROK_CONFIG: _g, GROK_CONFIG_PATH: _p, ...limpio } = o.env;
  // La guardia cuenta con que en Windows la terminal es PowerShell.
  if (plat === "win32") delete limpio.GROK_SHELL;
  return {
    args,
    env: { ...entornoAgy(entornoConsultaGrok({ ...limpio, PA_JEFE: o.nombre, PA_JEFE_ID: o.sid }), o.home), ...SIN_COMPAT, GROK_MEMORY: "0", GROK_WORKFLOWS: "0", GROK_SUBAGENTS: "0", GROK_AUTO_PERMISSION_MODE: "0", GROK_SANDBOX_AUTO_ALLOW_BASH: "0" },
  };
}

/**
 * El hook de la guardia, como un plugin que Trama le pasa a ese proceso (`--plugin-dir`): no toca la carpeta de Grok de la persona ni la del proyecto.
 * Es la segunda barrera, para lo que Grok corre sin preguntar (algo que la persona ya permitió siempre).
 */
export function ponerPluginGuardia(estado: string, guardia: string, node = process.execPath): string {
  const dir = path.join(estado, "grok", "plugin-guardia");
  mkdirSync(path.join(dir, "hooks"), { recursive: true, mode: 0o700 });
  const hook = { type: "command", command: node, args: [guardia, "lider"], env: { ELECTRON_RUN_AS_NODE: "1" }, timeout: 20, failClosed: true };
  const archivos: [string, unknown][] = [["plugin.json", { name: "trama-guardia", version: "1.0.0", description: "La guardia de comandos de Trama" }], [path.join("hooks", "hooks.json"), { hooks: { PreToolUse: [{ hooks: [hook] }] } }]];
  for (const [f, x] of archivos) {
    const tmp = path.join(dir, `${f}.${process.pid}.tmp`);
    writeFileSync(tmp, `${JSON.stringify(x, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, path.join(dir, f));
  }
  return dir;
}

// --- las herramientas ---------------------------------------------------------------------------------------------

const DE_CLAUDE: Record<string, string> = Object.fromEntries(
  Object.entries({
    Bash: ["run_terminal_cmd", "run_terminal_command", "Shell", "monitor"],
    Read: ["read_file", "hashline_read"],
    Grep: ["grep", "hashline_grep"],
    LS: ["list_dir"],
    Edit: ["search_replace", "hashline_edit", "StrReplace", "EditNotebook", "Delete"],
    Write: ["write"],
    WebSearch: ["web_search", "XSearch"],
    WebFetch: ["web_fetch"],
    TodoWrite: ["todo_write"],
  }).flatMap(([c, suyos]) => [c, ...suyos].map((n) => [n, c])),
);
const DE_KIND: Record<string, string> = { execute: "Bash", read: "Read", edit: "Edit", delete: "Edit", move: "Edit", search: "Grep", fetch: "WebFetch" };

const texto = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** El nombre propio de una herramienta (viene en `_meta`; si no, en el título) y el de Claude que hace lo mismo (null: ninguno). */
export function nombreGrok(t: Obj): { nombre: string; claude: string | null } {
  const nombre = texto(t._meta?.["x.ai/tool"]?.name) ?? texto(t._meta?.toolName) ?? texto(t.toolName) ?? texto(t.title) ?? "?";
  const mcp = /^[\w.-]+__[\w.-]+$/.test(nombre) ? (nombre.startsWith("mcp__") ? nombre : `mcp__${nombre}`) : null;
  return { nombre, claude: DE_CLAUDE[nombre] ?? mcp ?? DE_KIND[String(t.kind)] ?? null };
}

/** La entrada con los campos que la ventana sabe leer. */
export function entradaClaude(claude: string, e: Obj, t: Obj = {}): Obj {
  const ruta = texto(e.file_path) ?? texto(e.target_file) ?? texto(e.target_notebook) ?? texto(e.path) ?? texto(e.target_directory) ?? texto(t.locations?.[0]?.path) ?? texto(t.content?.find?.((c: Obj) => c?.type === "diff")?.path);
  const con = (o: Obj) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
  switch (claude) {
    case "Bash":
      return con({ command: texto(e.command), description: texto(e.description), cwd: texto(e.working_directory) ?? texto(e.workdir) ?? texto(e.cwd) });
    case "Read":
      return con({ file_path: ruta });
    case "LS":
      return con({ path: ruta });
    case "Grep":
      return con({ pattern: texto(e.pattern) ?? texto(e.query), path: ruta });
    case "Edit":
      return con({ file_path: ruta, old_string: e.old_string ?? e.old_str, new_string: e.new_string ?? e.new_str });
    case "Write":
      return con({ file_path: ruta, content: e.content ?? e.contents });
    default:
      return { ...e };
  }
}

export type PedidoGrok = { nombre: string; claude: string; input: Obj };

/** Qué quiere hacer Grok. null: no se entiende (una herramienta desconocida, una terminal sin su comando, una edición sin archivo) y se niega. */
export function pedidoGrok(p: Pick<PedidoPermiso, "entrada" | "toolCall">): PedidoGrok | null {
  const { nombre, claude } = nombreGrok(p.toolCall);
  const cruda = { ...(p.entrada ?? {}), ...(p.toolCall.rawInput && typeof p.toolCall.rawInput === "object" ? p.toolCall.rawInput : {}) };
  // Lo que trae un comando es una terminal, se llame como se llame.
  const c = typeof cruda.command === "string" ? "Bash" : claude;
  if (!c) return null;
  const input = entradaClaude(c, cruda, p.toolCall);
  if (c === "Bash" && !input.command) return null;
  if ((c === "Edit" || c === "Write") && !input.file_path) return null;
  return { nombre, claude: c, input };
}

// --- por qué se negó ----------------------------------------------------------------------------------------------

export type Idioma = "es" | "en";
/**
 * Van en el resultado de la herramienta, que la ventana recorta y muestra tal cual y que el relevo a otro motor puede citar: por eso son texto en
 * el idioma de la persona y no una clave de i18n.
 */
const MOTIVOS = {
  guardia: { es: "La guardia de comandos de Trama no está, así que no se corre nada. Reinstalá Trama.", en: "Trama's command guard is missing, so nothing runs. Reinstall Trama." },
  raro: { es: "Trama no entendió qué quería hacer Grok, así que no lo dejó.", en: "Trama did not understand what Grok wanted to do, so it was not allowed." },
  secreto: { es: "Es un archivo de claves: Grok no lo puede leer ni tocar.", en: "It is a secrets file: Grok cannot read or touch it." },
  plan: { es: "En modo plan no se editan archivos.", en: "Files are not edited in plan mode." },
} as const;

// --- el candado de secretos y la guardia --------------------------------------------------------------------------

/** El archivo de claves que tocaría ese pedido, o null. Un enlace vale por el archivo al que lleva. */
export function secretoDe(p: PedidoGrok, cwd: string): string | null {
  const base = path.resolve(cwd, texto(p.input.cwd) ?? ".");
  const es = (f: string) => {
    if (esSecreto(f)) return true;
    try {
      return esSecreto(realpathSync(path.resolve(base, f)));
    } catch {
      return false;
    }
  };
  const rutas = [p.input.file_path, p.input.path].filter((x): x is string => typeof x === "string");
  // En un comando se miran las palabras con forma de ruta: «credentials» suelta en un mensaje no es un archivo.
  const palabras = p.claude === "Bash" ? String(p.input.command).split(/[\s"'`=:;|&<>()]+/).filter((x) => /[./\\]/.test(x)) : [];
  return [...rutas, ...palabras].find(es) ?? null;
}

/** Corre la guardia de Trama. `frena`: por qué no va. `pregunta`: por qué lo tiene que decidir la persona, en cualquier modo. */
export function correrGuardia(p: PedidoGrok, o: { guardia: string | null; cwd: string; env: Env; node?: string; idioma?: Idioma; plat?: Plataforma }): Promise<{ frena?: string; pregunta?: string }> {
  const guardia = o.guardia;
  const falta = MOTIVOS.guardia[o.idioma ?? "es"];
  if (!guardia) return Promise.resolve({ frena: falta });
  return new Promise((ok) => {
    const h = execFile(o.node ?? process.execPath, [guardia, "lider", o.cwd], { env: { ...o.env, ELECTRON_RUN_AS_NODE: "1" } as NodeJS.ProcessEnv, cwd: o.cwd, timeout: 15_000, windowsHide: true }, (e, salida, err) => {
      if (e) return ok({ frena: String(err).trim().slice(0, 600) || falta });
      if (!salida.trim()) return ok({});
      try {
        const r = JSON.parse(salida).hookSpecificOutput;
        ok(r?.permissionDecision === "ask" ? { pregunta: String(r.permissionDecisionReason ?? "") } : { frena: String(r?.permissionDecisionReason || falta) });
      } catch {
        ok({ frena: falta });
      }
    });
    h.stdin?.on("error", () => {});
    const terminal = p.claude === "Bash" && (o.plat ?? plataformaActual()) === "win32" ? "PowerShell" : p.claude;
    h.stdin?.end(JSON.stringify({ toolName: terminal.startsWith("mcp__") ? terminal.slice(5) : terminal, toolInput: p.input, cwd: o.cwd }));
  });
}

export type Decision = { que: "negar"; motivo: string } | { que: "permitir" } | { que: "preguntar"; motivo?: string };

/** Qué se hace con un permiso: el candado y la guardia primero; después, el modo del chat. `preguntar` lo contesta la ventana. */
export async function decidirGrok(p: PedidoGrok | null, o: { modo: string; cwd: string; guardia: string | null; env: Env; node?: string; idioma?: Idioma; plat?: Plataforma }): Promise<Decision> {
  const motivo = (k: keyof typeof MOTIVOS) => MOTIVOS[k][o.idioma ?? "es"];
  if (!p) return { que: "negar", motivo: motivo("raro") };
  if (secretoDe(p, o.cwd)) return { que: "negar", motivo: motivo("secreto") };
  const edita = p.claude === "Edit" || p.claude === "Write";
  if (edita && o.modo === "plan") return { que: "negar", motivo: motivo("plan") };
  const g = await correrGuardia(p, o);
  if (g.frena) return { que: "negar", motivo: g.frena };
  if (g.pregunta !== undefined) return { que: "preguntar", motivo: g.pregunta };
  if (edita && o.modo === "acceptEdits") {
    const r = path.relative(o.cwd, path.resolve(o.cwd, p.input.file_path));
    if (r && !r.startsWith("..") && !path.isAbsolute(r) && !r.split(/[\\/]/).some((x) => x === ".git" || x === ".grok" || x === ".claude")) return { que: "permitir" };
  }
  return { que: "preguntar" };
}

/** Un error de Grok en palabras: sin sesión, sin cupo, o null si es otra cosa. */
export const errorConocidoGrok = (dicho: string): string | null =>
  sinSesionGrok(dicho) || /\bauth_required\b|authentication required/i.test(dicho) ? textoT("main.grokChatSinSesion") : grokSinCupo(dicho) ? textoT("main.grokChatSinCupo") : null;
