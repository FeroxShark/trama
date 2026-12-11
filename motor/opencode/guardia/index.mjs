// Plugin de OpenCode para los workers de `pa`: opencode no tiene hooks de shell, así que el candado de archivos de secretos entra por
// acá (lo anota `conGuardia` de ../config.mjs). Las reglas son las de la tabla de motor/hooks: sólo corren las que nombran a `opencode`.
import { guardiasWorker } from "../../hooks/guardias-worker.mjs";

const NOMBRES = { shell: "Bash", bash: "Bash", read: "Read", grep: "Grep", glob: "Glob" };

/** Tira (y opencode no ejecuta la herramienta: el modelo recibe el motivo) si la llamada choca con una regla. */
export function revisar(herramienta, args = {}, cwd = process.env.PWD || process.cwd()) {
  if (!Object.hasOwn(NOMBRES, herramienta)) return;
  const tool_input = {
    command: args?.command,
    workdir: args?.workdir,
    file_path: args?.filePath,
    path: args?.path,
    pattern: args?.pattern,
    glob: Array.isArray(args?.include) ? args.include.join(" ") : args?.include,
  };
  const motivo = guardiasWorker("opencode", { tool_name: NOMBRES[herramienta], tool_input, cwd });
  if (motivo) throw new Error(`BLOQUEADO: ${motivo}`);
}

export default {
  id: "trama-guardia",
  // OpenCode 2.x
  setup: async (ctx) => {
    await ctx.tool.hook("execute.before", (e) => revisar(e.tool, e.input));
  },
  // OpenCode 1.x
  server: async ({ directory } = {}) => ({
    "tool.execute.before": async ({ tool }, { args }) => revisar(tool, args, directory),
  }),
};
