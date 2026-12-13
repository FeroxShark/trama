// El MCP que corre DENTRO del encierro de Privado: ofrece `consultar_claude` y le pasa el pedido al host por el socket
// (delegar.ts). No decide nada: la aprobación la pone el host. Se monta solo, como un `.mjs`: sin imports fuera de `node:`.
//   node delegar-mcp.mjs <socket> [<ms antes de contestar «sigue pendiente»>]
import { connect } from "node:net";

const [socket, plazo] = process.argv.slice(2);
/** dsh corta una herramienta a los 60 s: antes se contesta que siga esperando. Sin plazo (Claude Code), se espera todo. */
const PLAZO_MS = Number(plazo) || 0;

type Respuesta = { ok: boolean; texto: string };
type Pedido = { respuesta: Promise<Respuesta>; cortar(): void };
type Mensaje = { jsonrpc?: string; id?: number | string; method?: string; params?: Record<string, any> };

const HERRAMIENTA = {
  name: "consultar_claude",
  description: "Ask Claude (a cloud model) one self-contained question. The person reads the exact text, may edit it, and decides whether to send it; nothing leaves without their click. Claude gets only that text: no files, no chat history. Never include passwords, keys, personal data, names or private paths. It may take several minutes.",
  inputSchema: {
    type: "object",
    properties: {
      pregunta: { type: "string", description: "The exact text to send, self-contained and with no private data." },
      para_que: { type: "string", description: "One line for the person: why you need it. It is not sent." },
    },
    required: ["pregunta", "para_que"],
  },
};

const enCurso = new Map<string, Pedido>();
const porLlamada = new Map<number | string, Pedido>();
const escribir = (m: object) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");

function pedir(pregunta: string, paraQue: string): Pedido {
  let cortar = () => {};
  const respuesta = new Promise<Respuesta>((ok) => {
    let entrada = "";
    const fallo = () => ok({ ok: false, texto: "The consultation could not be completed." });
    const c = connect(socket!, () => c.write(JSON.stringify({ pregunta, para_que: paraQue }) + "\n"));
    cortar = () => c.destroy();
    c.setEncoding("utf8");
    c.on("data", (trozo: string) => { entrada += trozo; });
    c.on("error", fallo);
    c.on("close", () => {
      try {
        const r = JSON.parse(entrada) as Respuesta;
        ok({ ok: r.ok === true, texto: String(r.texto) });
      } catch {
        fallo();
      }
    });
  });
  return { respuesta, cortar };
}

async function llamar(m: Mensaje): Promise<void> {
  const id = m.id!;
  const { pregunta, para_que } = (m.params?.arguments ?? {}) as { pregunta?: unknown; para_que?: unknown };
  if (m.params?.name !== HERRAMIENTA.name || typeof pregunta !== "string") {
    escribir({ id, error: { code: -32602, message: "bad arguments" } });
    return;
  }
  const clave = pregunta;
  const pedido = enCurso.get(clave) ?? pedir(pregunta, typeof para_que === "string" ? para_que : "");
  enCurso.set(clave, pedido);
  porLlamada.set(id, pedido);
  const token = m.params?._meta?.progressToken;
  let n = 0;
  // Con aviso de avance, el cliente no da la herramienta por colgada mientras la persona lee.
  const latido = token === undefined ? undefined
    : setInterval(() => escribir({ method: "notifications/progress", params: { progressToken: token, progress: ++n } }), 30_000);
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const pendiente = new Promise<null>((ok) => { if (PLAZO_MS) reloj = setTimeout(() => ok(null), PLAZO_MS); });
  const r = await Promise.race([pedido.respuesta, pendiente]);
  clearTimeout(reloj);
  clearInterval(latido);
  // Cancelada mientras esperaba: no se contesta.
  if (!porLlamada.delete(id)) return;
  if (r) enCurso.delete(clave);
  const texto = r ? r.texto : "Still waiting for the person to decide. Call consultar_claude again with exactly the same arguments to keep waiting.";
  escribir({ id, result: { content: [{ type: "text", text: texto }], isError: r ? !r.ok : false } });
}

function atender(m: Mensaje): void {
  if (m.method === "tools/call" && m.id !== undefined) {
    void llamar(m);
    return;
  }
  if (m.method === "notifications/cancelled") {
    const pedido = porLlamada.get(m.params?.requestId);
    if (!pedido) return;
    porLlamada.delete(m.params!.requestId);
    // Otra llamada con los mismos argumentos espera la misma respuesta: la tarjeta sigue.
    if ([...porLlamada.values()].includes(pedido)) return;
    for (const [clave, p] of enCurso) if (p === pedido) enCurso.delete(clave);
    pedido.cortar();
    return;
  }
  if (m.id === undefined) return;
  if (m.method === "initialize") {
    escribir({ id: m.id, result: { protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "trama", version: "1" } } });
  } else if (m.method === "tools/list") escribir({ id: m.id, result: { tools: [HERRAMIENTA] } });
  else if (m.method === "ping") escribir({ id: m.id, result: {} });
  else escribir({ id: m.id, error: { code: -32601, message: "method not found" } });
}

let resto = "";
process.stdin.setEncoding("utf8").on("data", (trozo: string) => {
  const lineas = (resto + trozo).split("\n");
  resto = lineas.pop()!;
  for (const linea of lineas) {
    try {
      atender(JSON.parse(linea) as Mensaje);
    } catch {
      // Una línea rota se ignora.
    }
  }
});
process.stdin.on("end", () => process.exit(0));
