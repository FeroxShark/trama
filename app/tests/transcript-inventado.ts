// Un transcript inventado con todo lo que mira el panel de contexto (prompt, herramientas, adjuntos, hooks, MCP, skills, pedidos
// repetidos, subagentes, compactación y líneas rotas). Lo usan las pruebas que comparan las cifras con `fixtures/contexto-cifras.json`.
const T = "2026-01-01T00:00:00.000Z";
const j = (o: unknown) => JSON.stringify(o);
const usage = (n: number) => ({ input_tokens: 4, cache_creation_input_tokens: 100, cache_read_input_tokens: n, output_tokens: 7 });
const asistente = (id: string, n: number, content: unknown[] = [], extra: Record<string, unknown> = {}) =>
  j({ type: "assistant", cwd: "/tmp/inventado", timestamp: T, message: { id, model: "claude-sonnet-5-6", role: "assistant", content, usage: usage(n) }, ...extra });
const usuario = (content: unknown, extra: Record<string, unknown> = {}) => j({ type: "user", cwd: "/tmp/inventado", timestamp: T, message: { role: "user", content }, ...extra });
const adjunto = (attachment: Record<string, unknown>, extra: Record<string, unknown> = {}) => j({ type: "attachment", attachment, ...extra });
const uso = (id: string, name: string, input: unknown = {}) => ({ type: "tool_use", id, name, input });
const resultado = (id: string, chars: number) => ({ type: "tool_result", tool_use_id: id, content: "r".repeat(chars) });
const herramienta = (name: string, chars: number) => ({ name, description: "d".repeat(chars), input_schema: { type: "object" } });

/** Las líneas del transcript. La última compactación queda sin pedido después si se corta antes del último pedido. */
export function transcriptInventado(): string[] {
  return [
    j({ type: "api-request-shape", version: "2.9.9", shape: { system: [{ type: "text", text: "You are Claude Code, inventado." }, { type: "text", text: "Introducción.\n\n# Harness\n" + "a".repeat(900) + "\n# Environment\n" + "b".repeat(400) }], tools: [herramienta("Bash", 2000), herramienta("Read", 900), herramienta("mcp__cosas__listar", 500), herramienta("Skill", 300)] } }),
    adjunto({ type: "prompt_snapshot", cliPrefix: "Prefijo", systemPrompt: ["Intro del snapshot", "__SYSTEM_PROMPT_DYNAMIC_BOUNDARY__", "# Memory\n" + "m".repeat(600), "suelto " + "s".repeat(300)] }),
    adjunto({ type: "instructions", files: [{ path: "/tmp/inventado/CLAUDE.md", type: "Project", content: "c".repeat(3500) }, { path: "/tmp/excluido/CLAUDE.md", type: "User", content: "e".repeat(700) }] }),
    adjunto({ type: "hook_success", hookName: "SessionStart:startup", hookEvent: "SessionStart", command: "node caveman.js", content: "CAVEMAN MODE ACTIVE " + "h".repeat(800) }),
    adjunto({ type: "hook_additional_context", hookName: "SessionStart", hookEvent: "SessionStart", content: ["contexto de arranque " + "i".repeat(500)] }),
    adjunto({ type: "mcp_instructions_delta", addedNames: ["cosas", "claude.ai Otra"], addedBlocks: ["n".repeat(700), "o".repeat(350)], removedNames: [] }),
    adjunto({ type: "deferred_tools_delta", addedNames: ["WebFetch", "mcp__cosas__crear", "mcp__cosas__borrar", "Sobra"], removedNames: [] }),
    adjunto({ type: "deferred_tools_delta", addedNames: [], removedNames: ["Sobra"] }),
    adjunto({ type: "agent_listing_delta", addedLines: ["agente uno " + "u".repeat(200), "agente dos"] }),
    adjunto({ type: "environment" }, { rendered: [{ content: "v".repeat(400) }] }),
    usuario("<command-name>/diseno</command-name>"),
    "esto no es json {",
    asistente("m1", 30_000, [uso("t1", "Bash"), uso("t2", "Skill", { skill: "/caveman" })]),
    asistente("m1", 30_000, [uso("t3", "mcp__cosas__listar")]),
    usuario([resultado("t1", 4000), resultado("t3", 2100)]),
    adjunto({ type: "environment" }, { rendered: [{ content: "w".repeat(400) }] }),
    adjunto({ type: "hook_success", hookName: "UserPromptSubmit", hookEvent: "UserPromptSubmit", command: "node caveman.js", content: "caveman por mensaje " + "p".repeat(900) }),
    adjunto({ type: "hook_success", hookName: "UserPromptSubmit", hookEvent: "UserPromptSubmit", command: "node caveman.js", content: "caveman por mensaje " + "p".repeat(900) }),
    adjunto({ type: "hook_additional_context", hookName: "UserPromptSubmit", content: ["caveman por mensaje " + "p".repeat(900) + "distinto"] }),
    adjunto({ type: "deferred_tools_record", entries: [herramienta("mcp__cosas__crear", 800)] }),
    asistente("lado", 999_999, [uso("x1", "Bash")], { isSidechain: true }),
    asistente("error", 5, [], { isApiErrorMessage: true }),
    j({ type: "assistant", message: { id: "sint", model: "<synthetic>", content: [], usage: usage(1) } }),
    asistente("m2", 48_000, [uso("t4", "mcp__cosas__crear"), uso("t5", "Read")]),
    usuario([resultado("t4", 900), { type: "text", text: "<command-name>caveman</command-name>" }]),
    j({ type: "system", subtype: "compact_boundary", timestamp: T, compactMetadata: { postTokens: 12_345 } }),
    asistente("m3", 61_000, [uso("t6", "mcp__otra__ver")]),
    usuario([resultado("t6", 1400)]),
  ];
}

/** Lo que el panel no saca del transcript (se mide de los archivos): fijo, para que las cifras no dependan de la máquina. */
export const DEL_DISCO = {
  tipo: "worker" as const,
  id: "20260101-000000-1",
  motor: "claude",
  memoria: [{ ruta: "/tmp/inventado/otro.md", tipo: "User", tokens: 100, estimado: true }],
  skills: [
    { nombre: "caveman", origen: "user", plugin: null, tokens: 120 },
    { nombre: "diseno", origen: "user", plugin: null, tokens: 80 },
    { nombre: "nunca-usada", origen: "user", plugin: null, tokens: 60 },
  ],
  excludes: ["/tmp/excluido/CLAUDE.md"],
};

export const RESPUESTA_CONTEXT = {
  model: "claude-sonnet-5-6",
  totalTokens: 70_000,
  rawMaxTokens: 1_000_000,
  categories: [
    { id: "system_prompt", name: "System prompt", tokens: 3000 },
    { id: "system_tools", name: "System tools", tokens: 900 },
    { id: "mcp_tools", name: "MCP tools", tokens: 500 },
    { id: "skills", name: "Skills", tokens: 200 },
    { id: "memory_files", name: "Memory files", tokens: 800 },
  ],
  mcpTools: [{ name: "mcp__cosas__listar", serverName: "cosas", tokens: 300, isLoaded: true }],
  skills: { skillFrontmatter: [{ name: "caveman", tokens: 100 }, { name: "diseno", tokens: 90 }] },
  memoryFiles: [{ path: "/tmp/inventado/CLAUDE.md", type: "Project", tokens: 700 }],
};
