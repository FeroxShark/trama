// El `claude` de verdad con un modelo de mentira: un servidor de la API en esta máquina le va pidiendo, uno por turno, los comandos de una
// lista, y junta lo que devolvió cada uno. Sirve para probar lo que hace Claude Code con un comando (permisos, hooks, el encierro) sin
// gastar cupo, sin red y sin sesión: va con un HOME de mentira y una key inventada.
import { spawn } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export type Pedido = string | { command: string; [k: string]: unknown };
export interface Vuelta {
  comando: string;
  salida: string;
  error: boolean;
  /** Milisegundos entre que se le pidió y que volvió el resultado. */
  ms: number;
}
export interface Corrida {
  vueltas: Vuelta[];
  codigo: number | null;
  stderr: string;
}

interface Bloque {
  type: string;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}

const texto = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x as { text?: string }).text ?? "").join("") : "");

/** Una respuesta en el formato de streaming de la API, con un solo bloque. */
function responder(res: ServerResponse, modelo: string, bloque: { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown }) {
  res.writeHead(200, { "content-type": "text/event-stream" });
  const ev = (type: string, d: object) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`);
  const usage = { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  ev("message_start", { message: { id: `msg_${Math.random().toString(36).slice(2)}`, type: "message", role: "assistant", model: modelo, content: [], stop_reason: null, stop_sequence: null, usage } });
  const herramienta = bloque.type === "tool_use";
  ev("content_block_start", { index: 0, content_block: herramienta ? { ...bloque, input: {} } : { type: "text", text: "" } });
  ev("content_block_delta", { index: 0, delta: herramienta ? { type: "input_json_delta", partial_json: JSON.stringify(bloque.input) } : { type: "text_delta", text: bloque.text } });
  ev("content_block_stop", { index: 0 });
  ev("message_delta", { delta: { stop_reason: herramienta ? "tool_use" : "end_turn", stop_sequence: null }, usage });
  ev("message_stop", {});
  res.end();
}

const cuerpo = async (req: IncomingMessage) => {
  let t = "";
  for await (const x of req) t += x;
  return t;
};

/** Corre `claude -p` en `cwd` con ese `--settings` y le hace correr cada comando con Bash, en orden. */
export async function correrGuion(o: { claude: string; cwd: string; env: Record<string, string | undefined>; settings: string; comandos: Pedido[]; args?: string[]; topeMs?: number }): Promise<Corrida> {
  const vueltas: Vuelta[] = [];
  const pedidos = o.comandos.map((c) => (typeof c === "string" ? { command: c } : c));
  let desde = 0;
  const servidor = createServer((req, res) => {
    void (async () => {
      const b = JSON.parse((await cuerpo(req)) || "{}") as { model?: string; tools?: { name: string }[]; messages?: { content: unknown }[] };
      if (!req.url?.startsWith("/v1/messages") || req.url.includes("count_tokens")) return void res.writeHead(404).end("{}");
      const modelo = b.model ?? "claude-haiku-5-5";
      if (!b.tools?.some((t) => t.name === "Bash")) return responder(res, modelo, { type: "text", text: "listo" });
      const hechos = (b.messages ?? []).flatMap((m) => (Array.isArray(m.content) ? (m.content as Bloque[]) : [])).filter((x) => x.type === "tool_result");
      const ultimo = hechos.at(-1);
      if (ultimo && hechos.length > vueltas.length) {
        vueltas.push({ comando: pedidos[vueltas.length]!.command, salida: texto(ultimo.content), error: ultimo.is_error === true, ms: performance.now() - desde });
      }
      const sigue = pedidos[hechos.length];
      desde = performance.now();
      responder(res, modelo, sigue ? { type: "tool_use", id: `toolu_${hechos.length}`, name: "Bash", input: { description: "prueba", ...sigue } } : { type: "text", text: "listo" });
    })().catch(() => res.destroy());
  });
  await new Promise<void>((r) => servidor.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  try {
    return await new Promise<Corrida>((resolver, rechazar) => {
      const args = ["-p", "corré la lista", "--model", "claude-haiku-5-5", "--permission-mode", "bypassPermissions", "--output-format", "json", "--no-session-persistence", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--settings", o.settings, "--max-turns", String(pedidos.length + 3), ...(o.args ?? ["--tools", "Bash"])];
      const h = spawn(o.claude, args, {
        cwd: o.cwd,
        env: { ...o.env, ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: "de-mentira", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1" } as NodeJS.ProcessEnv,
        stdio: ["ignore", "ignore", "pipe"],
        windowsHide: true,
      });
      let stderr = "";
      h.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
      const reloj = setTimeout(() => h.kill("SIGKILL"), o.topeMs ?? 60_000);
      h.on("error", rechazar);
      h.on("close", (codigo) => {
        clearTimeout(reloj);
        resolver({ vueltas, codigo, stderr });
      });
    });
  } finally {
    servidor.closeAllConnections();
    servidor.close();
  }
}
