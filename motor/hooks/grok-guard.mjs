// PreToolUse de Grok para los workers de `pa` (lo pone `ponerGuardia`, app/electron/cli/pa/motores/grok.ts). Corre lo mismo que frena a los otros
// motores: las reglas de los workers (guardias-worker.mjs) y, en la terminal, destructive-guard.mjs, más lo que puede dañar el `.git` que el worktree
// comparte con el proyecto. El sandbox de Grok ya no deja escribir afuera, pero ese `.git` sí queda escribible, porque sin él no se puede commitear.
//
// Código 2 = no corre, con el motivo por stderr. Grok lo registra con `failClosed`: cualquier otra falla también frena.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { guardiasWorker, separar, subcomandoGit } from "./guardias-worker.mjs";

/** Los nombres de las herramientas de Grok (sus dos juegos) → los de Claude, que son los que entienden las reglas. */
const NOMBRES = {
  run_terminal_command: "Bash", run_terminal_cmd: "Bash", Shell: "Bash", read_file: "Read", grep: "Grep", list_dir: "Glob",
  search_replace: "Edit", StrReplace: "Edit", EditNotebook: "Edit", write: "Write", Delete: "Edit",
};
const AQUI = path.dirname(fileURLToPath(import.meta.url));

/** El pedido de Grok con la forma del de Claude Code. */
export function comoClaude(d) {
  const e = d.toolInput ?? d.tool_input ?? {};
  const nombre = d.toolName ?? d.tool_name;
  const archivo = d.resolvedPath ?? e.file_path ?? e.target_file ?? e.target_notebook ?? e.path;
  return { hook_event_name: "PreToolUse", tool_name: NOMBRES[nombre] ?? nombre, tool_input: { ...e, ...(archivo === undefined ? {} : { file_path: archivo }) }, cwd: e.cwd ? path.resolve(d.cwd ?? ".", e.cwd) : d.cwd };
}

const binario = (s) => path.win32.basename(s ?? "").toLowerCase().replace(/\.exe$/, "");
/** ¿`destino`, visto desde esas carpetas, puede quedar afuera de `raiz`, ser ella misma o estar en un `.git`? Lo que no se sabe, cuenta como afuera. */
function seSale(destino, carpetas, raiz) {
  if (!carpetas || /[$\x60]/.test(destino)) return true;
  return carpetas.some((c) => {
    const f = path.resolve(c, destino);
    return !f.startsWith(raiz + path.sep) || f.slice(raiz.length).split(path.sep).includes(".git");
  });
}

/** El motivo si el comando borra una carpeta afuera del worktree o le saca ramas o historia al `.git` compartido; null si no. */
export function danaElRepo(comando, cwd, env = process.env) {
  const raiz = path.resolve(cwd);
  for (const { args: todos, carpetas } of separar(comando, cwd, env)) {
    for (let i = 0; i < todos.length; i++) {
      const programa = binario(todos[i]);
      const args = todos.slice(i + 1);
      if (programa === "rm" && args.some((a) => /^-[a-z]*r/i.test(a) || a === "--recursive")) {
        const destinos = args.filter((a) => !a.startsWith("-"));
        if (!destinos.length || destinos.some((a) => seSale(a, carpetas, raiz))) return "borrar una carpeta afuera de tu worktree, el worktree entero o algo de .git. Borrá sólo lo tuyo, con su ruta relativa.";
      }
      if (programa === "find" && (args.includes("-delete") || args.some((a, k) => /^-(exec|execdir|ok|okdir)$/.test(a) && binario(args[k + 1]) === "rm"))) {
        const corte = args.findIndex((a) => /^[-(!]/.test(a));
        const desde = args.slice(0, corte < 0 ? args.length : corte);
        // `find . -name x -delete` limpia adentro del worktree: ahí la raíz vale como punto de partida.
        if (!carpetas || desde.some((a) => carpetas.some((c) => path.resolve(c, a) !== raiz) && seSale(a, carpetas, raiz)) || (!desde.length && carpetas.some((c) => c !== raiz && seSale(".", [c], raiz)))) return "un find que borra afuera de tu worktree o en .git. Acotalo a una carpeta tuya.";
      }
      if (programa === "git") {
        const { sub, resto } = subcomandoGit(args);
        const borra = (sub === "update-ref" && resto.some((a) => a === "-d" || a === "--stdin")) || (sub === "symbolic-ref" && resto.some((a) => a === "-d" || a === "--delete")) || (sub === "reflog" && /^(expire|delete|drop)$/.test(resto[0] ?? "")) || sub === "prune" || (sub === "gc" && resto.some((a) => a.startsWith("--prune")));
        if (borra) return "ese comando de git borra ramas o historia, y el .git es el mismo del proyecto y de los otros workers.";
      }
      if (["rm", "find", "git"].includes(programa)) break;
    }
  }
  return null;
}

/** El motivo por el que no corre, o null. */
export function revisar(pedido, env = process.env) {
  if (pedido === null || typeof pedido !== "object" || typeof (pedido.toolName ?? pedido.tool_name) !== "string") return "no pude leer qué se quiere correr, así que no lo dejo pasar. Volvé a mandarlo.";
  const d = comoClaude(pedido);
  const reglas = guardiasWorker("grok", d, env);
  if (reglas) return reglas;
  if (d.tool_name !== "Bash") return null;
  if (typeof d.tool_input.command !== "string") return "el pedido no trae el comando, así que no lo dejo pasar.";
  const repo = danaElRepo(d.tool_input.command, d.cwd ?? process.cwd(), env);
  if (repo) return repo;
  const r = spawnSync(process.execPath, [path.join(AQUI, "destructive-guard.mjs"), "sin-ajustes"], { input: JSON.stringify(d), encoding: "utf8", env, timeout: 10_000, windowsHide: true });
  return r.status === 0 ? null : (r.stderr || "").trim() || "no pude revisar el comando, así que no lo dejo pasar.";
}

/** Lo que corre el hook: el pedido por stdin. La llama el `node -e` que registra `ponerGuardia` (suelta, con `correr` como argumento). */
export function correr() {
  let pedido = null;
  try {
    pedido = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    /* `revisar` lo frena */
  }
  const motivo = revisar(pedido);
  if (!motivo) return;
  process.stderr.write(`BLOQUEADO: ${motivo.replace(/^BLOQUEADO: /, "")}\n`);
  process.exitCode = 2;
}
if (process.argv[2] === "correr") correr();
