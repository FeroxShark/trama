// Plugin de OpenCode para los workers de `pa`: opencode no tiene hooks de shell, así que el candado de archivos de secretos entra por
// acá (lo anota `conGuardia` de ../config.mjs). Las reglas son las de la tabla de motor/hooks: sólo corren las que nombran a `opencode`.
// También va la marca de «esto es un dato» de lo que llega de afuera: el mismo filtro que los hooks de Claude y Codex.
//
// OpenCode 2.x es un ejecutable de Bun: su `argv[1]` es una ruta de adentro del binario (`/$bunfs/root/opencode`) que no está en el disco.
// Los módulos de reglas lo buscan al cargar, para saber si los corren sueltos, y sin encontrarlo no cargan: la guardia frenaba todas las
// herramientas. Acá nunca van sueltos, así que cargan sin `argv[1]`.
const programa = process.argv[1];
process.argv[1] = "";
const [{ guardiasWorker }, { aviso }] = await Promise.all([
  import("../../hooks/guardias-worker.mjs"),
  import("../../hooks/filtro-inyecciones.mjs"),
]).finally(() => (process.argv[1] = programa));

const NOMBRES = { shell: "Bash", bash: "Bash", read: "Read", grep: "Grep", glob: "Glob" };
/** Las que además traen cosas de afuera. */
const DE_AFUERA = { ...NOMBRES, webfetch: "WebFetch", websearch: "WebSearch" };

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

/** La marca para el resultado de una herramienta que trajo algo de afuera, o nada. Un error del filtro no corta al worker. */
export async function marcar(herramienta, args = {}, respuesta, cwd = process.env.PWD || process.cwd()) {
  if (!Object.hasOwn(DE_AFUERA, herramienta)) return;
  const tool_input = { command: args?.command, file_path: args?.filePath ?? args?.path };
  try {
    return await aviso({ tool_name: DE_AFUERA[herramienta], tool_input, tool_response: respuesta, cwd });
  } catch {
    return undefined;
  }
}

export default {
  id: "trama-guardia",
  // OpenCode 2.x
  setup: async (ctx) => {
    await ctx.tool.hook("execute.before", (e) => revisar(e.tool, e.input));
    await ctx.tool.hook("execute.after", async (e) => {
      if (e.status !== "completed") return;
      const nota = await marcar(e.tool, e.input, e.result?.content ?? e.result?.output);
      if (!nota) return;
      const { content } = e.result;
      const antes = typeof content === "string" ? [{ type: "text", text: content }] : (content ?? []);
      e.result = { ...e.result, content: [...[antes].flat(), { type: "text", text: nota }] };
    });
  },
  // OpenCode 1.x
  server: async ({ directory } = {}) => ({
    "tool.execute.before": async ({ tool }, { args }) => revisar(tool, args, directory),
    "tool.execute.after": async ({ tool, args }, salida) => {
      const nota = await marcar(tool, args, salida?.output, directory);
      if (nota) salida.output = `${salida.output}\n\n${nota}`;
    },
  }),
};
