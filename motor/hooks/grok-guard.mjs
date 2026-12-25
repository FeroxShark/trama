// PreToolUse de Grok para los workers de `pa` (lo pone `ponerGuardia`, app/electron/cli/pa/motores/grok.ts). Corre lo mismo que frena a los otros
// motores: las reglas de los workers (guardias-worker.mjs) y, en la terminal, destructive-guard.mjs, más lo que puede dañar el `.git` que el worktree
// comparte con el proyecto. El sandbox de Grok ya no deja escribir afuera, pero ese `.git` sí queda escribible, porque sin él no se puede commitear.
// Una herramienta que no está en la lista de lo permitido no corre: así una nueva que ejecute comandos no pasa sin revisar.
//
// Código 2 = no corre, con el motivo por stderr. Grok lo registra con `failClosed`: cualquier otra falla también frena.
import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { guardiasWorker, separar, subcomandoGit } from "./guardias-worker.mjs";

// Con un `import` común, un módulo que falta saldría con código 1. Así `revisar` lo dice y frena.
let sinModulos = "";
let loQueCorre, recorrer, destinoTemporal;
try {
  ({ loQueCorre, recorrer } = await import("./ajustes-guard.mjs"));
  ({ destinoTemporal } = await import("./destructive-guard.mjs"));
} catch (e) {
  sinModulos = `no cargó la guardia de comandos (${e?.message ?? e}), así que no dejo pasar nada. Cómo seguir: restaurá motor/hooks de Trama o reinstalá Trama.`;
}

/** Las herramientas permitidas de Grok (los nombres de sus dos juegos y los de Claude) → las de Claude, que son las que entienden las reglas. */
const DE_CLAUDE = {
  // `monitor` deja un comando corriendo y avisa por cada renglón: es otra terminal.
  Bash: ["run_terminal_command", "run_terminal_cmd", "Shell", "monitor", "Monitor"],
  Read: ["read_file", "hashline_read"],
  Grep: ["grep", "hashline_grep"],
  Glob: ["list_dir"],
  Edit: ["search_replace", "hashline_edit", "StrReplace", "EditNotebook", "Delete"],
  Write: ["write"],
  WebSearch: ["web_search", "XSearch"],
  WebFetch: ["web_fetch"],
  TodoWrite: ["todo_write"],
  // Leen o cortan algo que ya se revisó al arrancar.
  TaskOutput: ["get_task_output", "get_command_or_subagent_output", "wait_tasks", "wait_commands_or_subagents", "Await", "AwaitShell"],
  TaskStop: ["kill_task", "kill_command_or_subagent"],
  ReadLints: [],
  // Los MCP: si lo que piden trae un comando, se revisa como la terminal.
  MCP: ["search_tool", "use_tool", "GetMcpTools", "CallMcpTool", "ListMcpResources", "FetchMcpResource"],
};
const NOMBRES = new Map(Object.entries(DE_CLAUDE).flatMap(([claude, suyos]) => [claude, ...suyos].map((n) => [n, claude])));
const AQUI = path.dirname(fileURLToPath(import.meta.url));

/** Una ruta con su `~` del principio resuelto como en la terminal; null si es la casa de otro (`~ana/x`, `~+`): no se sabe cuál es. */
function conCasa(ruta, env) {
  if (!ruta.startsWith("~")) return ruta;
  return /^~(?:\/|$)/.test(ruta) ? (env.HOME || homedir()) + ruta.slice(1) : null;
}

/** Una carpeta como la lee Grok: `file://` es su ruta, `~` la casa, y una relativa sale de la carpeta de la sesión (el worktree). */
function carpetaDe(donde, raiz, env) {
  let d = donde;
  if (/^file:\/\//i.test(d)) {
    try {
      d = fileURLToPath(d);
    } catch {
      return path.parse(raiz).root; // no se sabe cuál es: cuenta como afuera
    }
  }
  return path.resolve(raiz, conCasa(d, env) ?? path.parse(raiz).root);
}

/** El pedido de Grok con la forma del de Claude Code. `raiz`: el worktree de la corrida. */
export function comoClaude(d, raiz = d.workspaceRoot ?? d.cwd ?? process.cwd(), env = process.env) {
  const e = d.toolInput ?? d.tool_input ?? {};
  const nombre = d.toolName ?? d.tool_name;
  const comando = [e, e.arguments, e.tool_input, e.input].map((x) => x?.command).find((c) => typeof c === "string");
  const claude = NOMBRES.get(nombre) ?? (/[^_]__[^_]/.test(nombre) ? "MCP" : undefined);
  const archivo = d.resolvedPath ?? e.file_path ?? e.target_file ?? e.target_notebook ?? e.path;
  // El del comando manda sobre el del evento, que según la versión ya lo trae resuelto.
  const donde = [e.working_directory, e.workdir, e.cwd].find((c) => typeof c === "string" && c);
  return {
    hook_event_name: "PreToolUse",
    tool_name: claude === "MCP" ? (comando === undefined ? nombre : "Bash") : claude,
    tool_input: { ...e, workdir: undefined, ...(comando === undefined ? {} : { command: comando }), ...(archivo === undefined ? {} : { file_path: archivo }) },
    cwd: donde ? carpetaDe(donde, raiz, env) : (d.cwd ?? raiz),
  };
}

const SIN_ANALIZAR = "no puedo ver qué correría ese comando por dentro, así que no lo dejo pasar. Escribilo directo, sin `bash -c`, `eval` ni una tubería a una terminal, o guardalo en un archivo de tu worktree y corré ese archivo.";
const PREVIAS = /^(?:[{!]|if|then|else|elif|do|while|until|time|command|builtin)$/;
const ASIGNACION = /^[A-Za-z_]\w*=/;
/** Corren el programa que se les nombra después. */
const ENVUELVE = /^(?:sudo|doas|env|nice|ionice|nohup|timeout|exec|xargs|parallel|stdbuf|setsid|flock|watch|find)$/;
const SHELL = /^(?:bash|sh|zsh|dash|ksh|ash|fish)$/;

const binario = (s) => path.win32.basename(s ?? "").toLowerCase().replace(/\.exe$/, "");
const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/** ¿`escrito`, visto desde esas carpetas, puede quedar afuera de las `raices`, ser una de ellas o estar en un `.git` (o en el `.grok` donde vive este hook)? Lo que no se sabe, cuenta como afuera. */
function seSale(escrito, carpetas, raices, env) {
  const destino = conCasa(escrito, env);
  if (destino === null) return true;
  const enGit = (f) => f.split(path.sep).some((t) => t === ".git" || t === ".grok");
  const temporal = destinoTemporal(escrito, () => null, { entorno: env });
  if (!temporal && (!carpetas || /[$\x60]/.test(destino))) return true;
  // Un comodín en /tmp no puede agarrar un worktree que vive ahí.
  if (temporal && /[*?[{]/.test(destino) && raices.some((r) => r.startsWith("/tmp/"))) return true;
  return (carpetas ?? ["/"]).some((c) => {
    const f = path.resolve(c, destino);
    const r = raices.find((x) => f.startsWith(x + path.sep));
    // Un tramo `~ana` es de un `cd ~ana`: es la casa de otro, no una carpeta de acá.
    if (r) return enGit(f.slice(r.length)) || f.slice(r.length).split(path.sep).some((t) => /^~./.test(t));
    return !temporal || enGit(f) || raices.some((x) => x === f || x.startsWith(f + path.sep));
  });
}

/** Un nombre que agarra todo: `*`, `**`, `*.*`, `.*`. */
const TODO = /^[.?*]*\*[.?*]*$/;
/** ¿La ruta es una de las `raices`, o todo lo que tiene adentro (`*`, `./*`)? Se mira desde la última carpeta donde se paró: `cd sub && rm -r *` es de `sub`. */
function barreRaiz(escrito, carpetas, raices, env) {
  const tramos = (conCasa(escrito, env) ?? "").replace(/\/+$/, "").split("/");
  while (TODO.test(tramos.at(-1) ?? "")) tramos.pop();
  return raices.includes(path.resolve(carpetas?.at(-1) ?? "/", tramos.join("/") || (escrito.startsWith("/") ? "/" : ".")));
}
/** ¿El `find` elige qué borrar? `-type f` y `-name '*'` solos agarran todo. */
const elige = (args) => args.some((a, i) => (/^-(?:i?name|i?path|i?wholename|i?regex|l?name|type)$/.test(a) ? !TODO.test(args[i + 1] ?? "*") && !(a === "-type" && args[i + 1] === "f") : /^-(?:xtype|size|empty|[acm]min|[acm]time|newer\w*|user|group|uid|gid|nouser|nogroup|perm|links|samefile|inum|ilname)$/.test(a)));

/** Las palabras de un comando sin sus redirecciones, y qué le entra: un archivo (`< x`), un texto (`<<< x`) o nada. */
function sinRedirecciones(palabras) {
  const args = [];
  let entra = null;
  for (let i = 0; i < palabras.length; i++) {
    const t = palabras[i];
    if (t !== "<" && t !== ">") {
      args.push(t);
      continue;
    }
    if (/^\d$/.test(palabras[i - 1] ?? "")) args.pop();
    let n = 1;
    while (palabras[i + n] === t) n++;
    if (t === "<" && n !== 2) entra = { texto: n === 3 ? palabras[i + n] ?? "" : undefined };
    i += n; // y el nombre que sigue
  }
  return { args, entra };
}

/** Lo que corre una terminal con esos argumentos: `codigo` (el de `-c`), `lee` (lo que le entre) o nada de eso (un archivo, `--version`). */
function pedidoDeShell(args) {
  let conCodigo = false;
  let lee = false;
  let k = 0;
  for (; k < args.length && /^[-+]/.test(args[k]) && args[k] !== "-"; k++) {
    const a = args[k];
    if (/^--(?:version|help)$/.test(a)) return {};
    if (/^--command=/.test(a)) return { codigo: a.slice(10) };
    if (a === "--command") conCodigo = true;
    else if (/^--(?:rcfile|init-file)$/.test(a)) k++;
    else if (a === "--") {
      k++;
      break;
    } else if (!a.startsWith("--")) {
      if (a.includes("c")) conCodigo = true;
      if (a.includes("s")) lee = true;
      if (/[oO]$/.test(a)) k++; // `-o pipefail`, `-eo pipefail`
    }
  }
  if (conCodigo) return { codigo: args[k] ?? null };
  return { lee: lee || args[k] === undefined || /^(?:-|\/dev\/(?:stdin|fd\/0))$/.test(args[k]) };
}

/**
 * El motivo si el comando borra una carpeta afuera del worktree o le saca ramas o historia al `.git` compartido; null si no. `raiz` es el worktree de la
 * corrida, no la carpeta donde se para el comando. Mira también adentro de `bash -c`, `eval`, `env -S`, `$(…)` y los heredocs: lo que ahí no se puede leer
 * se niega. `d` es de uso interno: cuánto se revisó ya, y si el texto es el código de otra terminal.
 */
export function danaElRepo(comando, cwd, env = process.env, raiz = cwd, d = { cuenta: { n: 0 }, codigo: false }) {
  if (++d.cuenta.n > 200) return SIN_ANALIZAR;
  const fija = path.resolve(raiz);
  const raices = [...new Set([fija, real(fija)])];
  const adentro = (texto, carpetas, codigo) => {
    if (typeof texto !== "string") return SIN_ANALIZAR;
    for (const c of carpetas ?? [path.parse(fija).root]) {
      const m = danaElRepo(texto, c, env, raiz, { cuenta: d.cuenta, codigo });
      if (m) return m;
    }
    return null;
  };
  const [principal, ...heredocs] = loQueCorre(comando);
  const grupos = separar(principal, cwd, env);
  if (d.codigo && grupos.cortado) return SIN_ANALIZAR;
  const todas = [...new Set([cwd, ...grupos.flatMap((g) => g.carpetas ?? [path.parse(fija).root])])];
  for (const h of heredocs) {
    const m = adentro(h, todas, true);
    if (m) return m;
  }
  for (const { cuerpo } of recorrer(principal).corren) {
    const m = adentro(cuerpo, todas, d.codigo);
    if (m) return m;
  }
  let leen = 0;
  for (const { args: palabras, carpetas } of grupos) {
    const { args: todos, entra } = sinRedirecciones(palabras);
    const primero = todos.findIndex((a) => !PREVIAS.test(a) && !ASIGNACION.test(a));
    if (primero < 0) continue;
    if (d.codigo && /^[$\x60]/.test(todos[primero])) return SIN_ANALIZAR;
    const envuelto = ENVUELVE.test(binario(todos[primero]));
    for (let i = primero; i < todos.length; i++) {
      const programa = binario(todos[i]);
      const args = todos.slice(i + 1);
      const corre = i === primero || envuelto;
      if (programa === "eval" && corre) {
        const m = adentro(args.join(" "), carpetas, true);
        if (m) return m;
        break;
      }
      if (programa === "env" && corre) {
        const k = args.findIndex((a) => /^(?:-S|--split-string)/.test(a));
        const m = k < 0 ? null : adentro([args[k].replace(/^(?:-S|--split-string=?)/, ""), ...args.slice(k + 1)].join(" "), carpetas, true);
        if (m) return m;
      }
      if (SHELL.test(programa)) {
        const p = pedidoDeShell(args);
        if (p.codigo !== undefined && (corre || p.codigo !== null)) {
          const m = adentro(p.codigo, carpetas, true);
          if (m) return m;
        }
        if (p.lee && i === primero) {
          if (entra?.texto !== undefined) {
            const m = adentro(entra.texto, carpetas, true);
            if (m) return m;
          } else if (!entra) leen++;
        }
      }
      if (programa === "rm" && args.some((a) => /^-[a-z]*r/i.test(a) || a === "--recursive")) {
        const destinos = args.filter((a) => !a.startsWith("-"));
        if (!destinos.length || destinos.some((a) => seSale(a, carpetas, raices, env) || barreRaiz(a, carpetas, raices, env))) return "borrar una carpeta afuera de tu worktree, el worktree entero o algo de .git o .grok. Borrá sólo lo tuyo, con su ruta relativa.";
      }
      if (programa === "find" && (args.includes("-delete") || args.some((a, k) => /^-(exec|execdir|ok|okdir)$/.test(a) && binario(args[k + 1]) === "rm"))) {
        // Las opciones que van antes de la ruta (`find -L x`, `find -D tree x`) no la cortan.
        let ini = 0;
        while (/^-(?:[HLP]|D.*|O.*|-)$/.test(args[ini] ?? "")) ini += args[ini] === "-D" ? 2 : 1;
        const corte = args.findIndex((a, k) => k >= ini && /^[-(!]/.test(a));
        const desde = args.slice(ini, corte < 0 ? args.length : corte);
        const esRaiz = (f) => raices.includes(f);
        // `find . -name x -delete` limpia adentro del worktree: ahí la raíz vale como punto de partida.
        const puntos = desde.length ? desde : ["."];
        if (!carpetas || puntos.some((a) => carpetas.some((c) => !esRaiz(path.resolve(c, conCasa(a, env) ?? "/")) && seSale(a, [c], raices, env)))) return "un find que borra afuera de tu worktree o en .git. Acotalo a una carpeta tuya.";
        if (!elige(args) && puntos.some((a) => barreRaiz(a, carpetas, raices, env))) return "un find que borra el worktree entero. Decile qué borrar (`-name`) o acotalo a una carpeta tuya.";
      }
      if (programa === "git") {
        const { sub, resto } = subcomandoGit(args);
        const borra = (sub === "update-ref" && resto.some((a) => a === "-d" || a === "--stdin")) || (sub === "symbolic-ref" && resto.some((a) => a === "-d" || a === "--delete")) || (sub === "reflog" && /^(expire|delete|drop)$/.test(resto[0] ?? "")) || sub === "prune" || (sub === "gc" && resto.some((a) => a.startsWith("--prune")));
        if (borra) return "ese comando de git borra ramas o historia, y el .git es el mismo del proyecto y de los otros workers.";
      }
      if (["rm", "git"].includes(programa)) break;
    }
  }
  // Una terminal que lee lo que le llega (`curl … | sh`): sólo se sabe qué corre si es un heredoc, que ya se revisó.
  return leen > heredocs.length ? SIN_ANALIZAR : null;
}

/** El motivo por el que no corre, o null. `raiz`: el worktree de la corrida. */
export function revisar(pedido, env = process.env, raiz = undefined) {
  if (sinModulos) return sinModulos;
  if (pedido === null || typeof pedido !== "object" || typeof (pedido.toolName ?? pedido.tool_name) !== "string") return "no pude leer qué se quiere correr, así que no lo dejo pasar. Volvé a mandarlo.";
  const base = raiz ?? pedido.workspaceRoot ?? pedido.cwd ?? process.cwd();
  const d = comoClaude(pedido, base, env);
  if (d.tool_name === undefined) return `la herramienta ${pedido.toolName ?? pedido.tool_name} no está en la lista de las que puede usar un worker. Usá la terminal y las de leer, buscar y editar archivos.`;
  const reglas = guardiasWorker("grok", d, env);
  if (reglas) return reglas;
  if (d.tool_name !== "Bash") return null;
  if (typeof d.tool_input.command !== "string") return "el pedido no trae el comando, así que no lo dejo pasar.";
  const repo = danaElRepo(d.tool_input.command, d.cwd, env, base);
  if (repo) return repo;
  const r = spawnSync(process.execPath, [path.join(AQUI, "destructive-guard.mjs"), "sin-ajustes"], { input: JSON.stringify(d), encoding: "utf8", env, timeout: 10_000, windowsHide: true });
  return r.status === 0 ? null : (r.stderr || "").trim() || "no pude revisar el comando, así que no lo dejo pasar.";
}

/**
 * El pedido de un líder (un chat de la ventana): corre lo mismo que frena a los de Claude, `destructive-guard.mjs`, sin las reglas de los workers.
 * `{ frena }`: no corre. `{ pregunta }`: el JSON con que la guardia pide el sí de la persona. Vacío: sigue lo que diga el modo del chat.
 */
export function revisarLider(pedido, env = process.env, raiz = undefined, plat = process.platform) {
  if (sinModulos) return { frena: sinModulos };
  if (pedido === null || typeof pedido !== "object" || typeof (pedido.toolName ?? pedido.tool_name) !== "string") return { frena: "no pude leer qué se quiere correr, así que no lo dejo pasar. Volvé a mandarlo." };
  const d = comoClaude(pedido, raiz, env);
  // Una herramienta que no está en la lista pero trae un comando es una terminal.
  if (d.tool_name === undefined) d.tool_name = typeof d.tool_input.command === "string" ? "Bash" : (pedido.toolName ?? pedido.tool_name);
  if (d.tool_name === "Bash" && typeof d.tool_input.command !== "string") return { frena: "el pedido no trae el comando, así que no lo dejo pasar." };
  // En Windows la terminal de Grok es PowerShell, y las reglas de sus cmdlets (que suman a las otras) sólo valen con ese nombre.
  if ((d.tool_name === "Bash" && plat === "win32") || (pedido.toolName ?? pedido.tool_name) === "PowerShell") d.tool_name = "PowerShell";
  const r = spawnSync(process.execPath, [path.join(AQUI, "destructive-guard.mjs")], { input: JSON.stringify(d), encoding: "utf8", env, timeout: 10_000, windowsHide: true });
  if (r.status !== 0) return { frena: (r.stderr || "").trim() || "no pude revisar el pedido, así que no lo dejo pasar." };
  return (r.stdout || "").trim() ? { pregunta: r.stdout.trim() } : {};
}

/**
 * Lo que corre el hook: el pedido por stdin. La llama el `node -e` que registra `ponerGuardia` con el worktree (suelta, con `correr` como argumento).
 * Con `lider`, la de un chat: la corre el puente antes de cada permiso y el hook que Trama le pasa a Grok en ese chat (`grok-lider.ts`).
 */
export function correr(raiz = undefined, lider = false) {
  let pedido = null;
  try {
    pedido = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    /* `revisar` lo frena */
  }
  const r = lider ? revisarLider(pedido, process.env, raiz) : { frena: revisar(pedido, process.env, raiz) };
  if (r.pregunta) process.stdout.write(r.pregunta);
  const motivo = r.frena;
  if (!motivo) return;
  process.stderr.write(`BLOQUEADO: ${motivo.replace(/^BLOQUEADO: /, "")}\n`);
  process.exitCode = 2;
}
if (process.argv[2] === "correr") correr();
if (process.argv[2] === "lider") correr(process.argv[3], true);
