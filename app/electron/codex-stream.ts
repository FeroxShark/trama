// El stream de `codex exec --json` (ChatGPT) traducido al de Claude Code, que es el que pinta la app (`parsearLinea`,
// lider-arma.ts). Puro y sin Electron: lo usa el puente (codex-puente.ts) y lo prueba `tests/codex-stream.test.ts`.
//
// Lo que dice codex (una línea JSON por evento; el mismo formato que lee `pa` en cli/pa/hilo-stream.ts):
//   thread.started  { thread_id }                       el id con que se retoma (`codex exec resume <id>`)
//   turn.started    {}
//   item.started    { item: { id, type, … } }           command_execution empieza (con su `command`)
//   item.updated    { item }                            (todo_list): no se pinta
//   item.completed  { item: { id, type, … } }           agent_message {text}, reasoning {text}, command_execution {command,
//                                                       aggregated_output, exit_code, status}, file_change {changes[{path,kind}]},
//                                                       mcp_tool_call {server, tool, arguments, result?, error?}, web_search {query},
//                                                       error {message}
//   turn.completed  { usage: { input_tokens, cached_input_tokens, output_tokens } }   OJO: es lo ACUMULADO de todos los pedidos del
//                                                       turno (consumo), no lo que pesa el contexto: ése sale del rollout (codex-rollout.ts)
//   turn.failed     { error: { message } }
//   error           { message }

import { plataformaActual, type Plataforma } from "./rutas.ts";
import type { DatoRollout } from "./codex-rollout.ts";
import { EFFORTS_CODEX_PA, aliasMasNuevosCodex, leerCodexModelos, ventanaCodex } from "./cli/codex-modelos.ts";

/** La ventana de contexto de respaldo de los modelos de ChatGPT que corre codex (lo que dice el medidor del chat). */
export const VENTANA_CODEX = 400_000;

type Obj = Record<string, any>;

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Un ítem de codex como la herramienta de Claude Code que hace lo mismo (`null`: no es una herramienta). */
export function herramientaCodex(i: Obj): { name: string; input: Obj } | null {
  switch (i?.type) {
    case "command_execution":
      return { name: "Bash", input: { command: str(i.command) ?? "" } };
    case "file_change": {
      const cs = Array.isArray(i.changes) ? i.changes.filter((c: unknown) => c && typeof c === "object") : [];
      const rutas = cs.map((c: Obj) => str(c.path)).filter(Boolean) as string[];
      const kinds = new Set(cs.map((c: Obj) => c.kind));
      return { name: kinds.size === 1 && kinds.has("add") ? "Write" : "Edit", input: { file_path: rutas.join(", ") } };
    }
    case "mcp_tool_call":
      return { name: `mcp__${str(i.server) ?? "mcp"}__${str(i.tool) ?? "?"}`, input: i.arguments && typeof i.arguments === "object" ? { ...i.arguments } : {} };
    case "web_search":
      return { name: "WebSearch", input: { query: str(i.query) ?? "" } };
    default:
      return null;
  }
}

/** Lo que devolvió un ítem de herramienta, como el `tool_result` de Claude: el texto y si falló. */
function resultadoDe(i: Obj): { texto: string; error: boolean } {
  if (i.type === "command_execution") {
    const codigo = num(i.exit_code);
    return { texto: String(i.aggregated_output ?? "").replace(/\r\n/g, "\n"), error: (codigo !== null && codigo !== 0) || i.status === "failed" };
  }
  if (i.type === "file_change") {
    const cs = Array.isArray(i.changes) ? i.changes : [];
    return { texto: cs.map((c: Obj) => `${String(c?.kind ?? "update")} ${String(c?.path ?? "")}`).join("\n"), error: i.status === "failed" };
  }
  if (i.type === "mcp_tool_call") {
    const err = str(i.error?.message) ?? str(i.error);
    if (err) return { texto: err, error: true };
    const r = i.result;
    const texto = Array.isArray(r?.content) ? r.content.map((b: Obj) => (typeof b?.text === "string" ? b.text : "")).join("\n") : r === undefined || r === null ? "" : JSON.stringify(r);
    return { texto, error: i.status === "failed" };
  }
  return { texto: "", error: i.status === "failed" };
}

type Uso = { input_tokens?: number; output_tokens: number };

export type Opciones = {
  /** El id de sesión de Claude (el del líder en la barra): va en cada línea como `session_id`. */
  sid: string;
  /** El modelo que se dice en cada mensaje (el que se pidió: `codex:gpt-6.1-sol`). */
  modelo: string;
  /** Lo que pesaba el contexto al terminar el turno anterior: lo que se muestra hasta que codex dice el de este (llega recién en `turn.completed`). */
  contextoPrevio?: number | null;
  /** La ventana real que dijo el rollout en el turno anterior (hasta que éste diga la suya). */
  ventanaPrevia?: number | null;
};

/**
 * Traduce los eventos de UN turno de codex. `linea(obj)` devuelve las líneas del stream de Claude (objetos) que corresponden;
 * `fin(error)` cierra el turno si codex se fue sin decir `turn.completed`.
 */
export class Traductor {
  /** El `thread_id` de codex: con él se retoma la conversación. */
  conversacion: string | null = null;
  private herramientas = new Map<string, { id: string; resultado: boolean }>();
  private usoTurno: Uso = { output_tokens: 0 };
  /** Lo que gastó el turno entero (lo acumulado de `turn.completed`): consumo, no ocupación. */
  consumo: { input_tokens: number; cached_input_tokens: number; output_tokens: number } | null = null;
  private textos: string[] = [];
  private n = 0;
  private cerrado = false;
  /** Lo que pesaba el contexto en lo último que contestó el modelo (0: este turno no contestó nada). */
  contexto = 0;
  private readonly o: Opciones;
  /** La ventana de contexto: la del rollout (`model_context_window`) si la dijo; si no, la del catálogo. */
  ventana: number;
  /**
   * Lo que dice el rollout de la conversación (el último pedido). Lo pone quien corre a codex ANTES de pasar el `turn.completed`
   * (leerlo es asíncrono); `null`: no se encontró y el contexto queda desconocido, nunca el acumulado de `turn.completed`.
   */
  rollout: DatoRollout | null = null;

  constructor(o: Opciones) {
    this.o = o;
    this.ventana = o.ventanaPrevia && o.ventanaPrevia > 0 ? o.ventanaPrevia : ventanaCodex(o.modelo);
    this.contexto = o.contextoPrevio && o.contextoPrevio > 0 ? o.contextoPrevio : 0;
  }

  private base() {
    return { parent_tool_use_id: null, session_id: this.o.sid };
  }

  private ev(event: Obj): Obj {
    return { type: "stream_event", event, ...this.base() };
  }

  private idDe(prefijo: string, item: string) {
    return `${prefijo}_${this.conversacion ?? this.o.sid}_${item || ++this.n}`;
  }

  private mensaje(id: string, content: Obj[]): Obj {
    return { type: "assistant", message: { id, role: "assistant", model: this.o.modelo, content, ...(this.contexto ? { usage: { input_tokens: this.contexto, output_tokens: 0 } } : {}) }, ...this.base() };
  }

  /** Un evento de codex → las líneas de Claude. */
  linea(o: Obj): Obj[] {
    if (!o || typeof o !== "object" || this.cerrado) return [];
    switch (o.type) {
      case "thread.started":
        this.conversacion = str(o.thread_id) ?? this.conversacion;
        return [];
      case "item.started":
        return o.item?.type === "command_execution" ? this.herramienta(o.item, false) : [];
      case "item.completed":
        return this.completo(o.item ?? {});
      case "turn.completed":
        return this.resultado(o.usage ?? {});
      case "turn.failed":
        return this.fin(`codex: ${str(o.error?.message) ?? "el turno falló"}`);
      case "error":
        // Un `error` suelto (reintento de red) no cierra el turno: si fue fatal, viene un `turn.failed` o codex sale con error.
        return [];
      default:
        return [];
    }
  }

  private completo(i: Obj): Obj[] {
    const item = String(i.id ?? "");
    if (i.type === "agent_message") {
      const texto = String(i.text ?? "").replace(/\s+$/, "");
      if (!texto) return [];
      this.textos.push(texto);
      const id = this.idDe("msg_codex", item);
      return [
        this.ev({ type: "message_start", message: { id, usage: { input_tokens: this.contexto, output_tokens: 0 } } }),
        this.ev({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
        this.ev({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: texto } }),
        this.ev({ type: "content_block_stop", index: 0 }),
        this.mensaje(id, [{ type: "text", text: texto }]),
        this.ev({ type: "message_stop" }),
      ];
    }
    if (i.type === "reasoning") {
      const pen = String(i.text ?? "").trim();
      if (!pen) return [];
      const id = this.idDe("msg_codex_p", item);
      return [
        this.ev({ type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "" } }),
        this.ev({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: pen } }),
        this.ev({ type: "content_block_stop", index: 0 }),
        this.mensaje(id, [{ type: "thinking", thinking: pen }]),
      ];
    }
    if (i.type === "error") {
      const t = str(i.message);
      return t ? [this.mensaje(this.idDe("msg_codex_e", item), [{ type: "text", text: `✗ codex: ${t}` }])] : [];
    }
    return this.herramienta(i, true);
  }

  private herramienta(i: Obj, hecho: boolean): Obj[] {
    const traducida = herramientaCodex(i);
    if (!traducida) return [];
    const item = String(i.id ?? "");
    const out: Obj[] = [];
    let h = item ? this.herramientas.get(item) : undefined;
    if (!h) {
      h = { id: this.idDe("toolu_codex", item), resultado: false };
      if (item) this.herramientas.set(item, h);
      // Como el real: el bloque empieza (sólo el nombre) y después sale el mensaje entero con su entrada.
      out.push(this.ev({ type: "content_block_start", index: 0, content_block: { type: "tool_use", id: h.id, name: traducida.name, input: {} } }));
      out.push(this.mensaje(this.idDe("msg_codex_t", item), [{ type: "tool_use", id: h.id, name: traducida.name, input: traducida.input }]));
    }
    if (hecho && !h.resultado) {
      h.resultado = true;
      const r = resultadoDe(i);
      out.push({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: h.id, content: r.texto, ...(r.error ? { is_error: true } : {}) }] }, ...this.base() });
    }
    return out;
  }

  /** Se cortó el turno con herramientas a medias: cada una queda cerrada con un error, para que el chat no la muestre corriendo. */
  cerrarAbiertas(motivo: string): Obj[] {
    const out: Obj[] = [];
    for (const h of this.herramientas.values()) {
      if (h.resultado) continue;
      h.resultado = true;
      out.push({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: h.id, content: motivo, is_error: true }] }, ...this.base() });
    }
    return out;
  }

  private resultado(u: Obj): Obj[] {
    // `usage` de `turn.completed` es lo ACUMULADO de todos los pedidos del turno: consumo, no contexto. El contexto es lo que entró en
    // el último pedido y sólo lo dice el rollout; sin él queda desconocido (0), nunca el acumulado.
    const r = this.rollout;
    this.contexto = r ? r.contexto : 0;
    if (r?.ventana) this.ventana = r.ventana;
    const salida = (num(u.output_tokens) ?? 0) + (num(u.reasoning_output_tokens) ?? 0);
    this.consumo = { input_tokens: num(u.input_tokens) ?? 0, cached_input_tokens: num(u.cached_input_tokens) ?? 0, output_tokens: salida };
    // `input_tokens` del `result` es la ocupación (así lo lee el medidor de un líder que no es de Claude); sin dato, no se pone.
    this.usoTurno = this.contexto ? { input_tokens: this.contexto, output_tokens: salida } : { output_tokens: salida };
    // El medidor de la ventana se mueve con el `message_start`: sin esto marcaría el turno anterior (o 0) hasta el que sigue.
    const vivo = this.contexto ? [this.ev({ type: "message_start", message: { id: this.idDe("msg_codex_u", ""), usage: { input_tokens: this.contexto, output_tokens: 0 } } })] : [];
    return [...vivo, ...this.cerrar(null)];
  }

  /** codex se fue sin `turn.completed` (se cayó, o lo cortaron): el turno termina igual, con el motivo. */
  fin(error: string | null): Obj[] {
    return this.cerrar(error);
  }

  private cerrar(error: string | null): Obj[] {
    if (this.cerrado) return [];
    this.cerrado = true;
    return [
      ...this.cerrarAbiertas(error ?? "El turno terminó antes de que este paso devolviera algo."),
      {
        type: "result",
        subtype: error ? "error_during_execution" : "success",
        is_error: !!error,
        result: error ?? this.textos.at(-1) ?? "",
        num_turns: 1,
        usage: this.usoTurno,
        ...(this.consumo ? { consumo_turno: this.consumo } : {}),
        modelUsage: { [this.o.modelo]: { contextWindow: this.ventana } },
        ...this.base(),
      },
    ];
  }
}

/** `codex:gpt-6.1-sol` (+ `high`) o `codex:gpt-6.1-sol-high` → el modelo de `codex -m` y el esfuerzo (`model_reasoning_effort`). */
export function partirCodex(modelo: string, effort?: string | null): { modelo: string; effort: string } {
  const base0 = modelo.replace(/^codex:/, "");
  const modelos = leerCodexModelos();
  const aliases = aliasMasNuevosCodex(modelos);
  const porSlug = (raw: string) => {
    const a = aliases[raw.toLowerCase()];
    const slug = a ? a.slug : raw;
    const cat = a ?? modelos.find((x) => x.slug.toLowerCase() === slug.toLowerCase());
    return { slug, cat };
  };
  const m = /^(.+?)-([a-z][a-z0-9]*)$/i.exec(base0);
  const sinSufijo = m ? porSlug(m[1]!) : null;
  const sufijo = m ? m[2]!.toLowerCase() : null;
  // El sufijo sólo se separa si existe en los efforts del catálogo de ese modelo (o los clásicos de `pa` si no está en caché).
  const conSufijoValido =
    !!(sinSufijo && sufijo && (sinSufijo.cat ? sinSufijo.cat.efforts.includes(sufijo) : (EFFORTS_CODEX_PA as readonly string[]).includes(sufijo)));
  const { slug, cat } = conSufijoValido ? sinSufijo! : porSlug(base0);
  const permitidos: readonly string[] = cat?.efforts.length ? cat.efforts : EFFORTS_CODEX_PA;
  const elegido = conSufijoValido ? sufijo : effort?.toLowerCase();
  const e0 = elegido && permitidos.includes(elegido) ? elegido : "medium";
  return { modelo: slug, effort: e0 };
}

/** El sandbox de codex para el modo de permisos del líder. */
export const sandboxDe = (m: string): string => (m === "plan" ? "read-only" : m === "bypassPermissions" ? "danger-full-access" : "workspace-write");

/** Lo que se le pasa a codex: el turno por la entrada estándar (`-`) y, si hay, la conversación que retoma. */
export function argsCodex(
  x: { modelo: string; effort: string; sandbox: string; cwd: string; imagenes: string[]; thread: string | null; fast?: boolean },
  plat: Plataforma = plataformaActual(),
): string[] {
  // En Windows `codex.cmd` va por cmd.exe, que no admite `"` en un argumento (`argParaCmd`): sin comillas codex toma el valor como texto.
  const q = plat === "win32" ? "" : '"';
  const fotos = x.imagenes.flatMap((i) => ["-i", i]);
  // En `codex exec`, `-i <FILE>...` acepta varios posicionales y se comía `resume`, el UUID y `-` como rutas de imagen.
  // Al retomar, `-i` va en el subcomando `resume` y `--` corta las opciones antes del prompt (`-`).
  return [
    "exec",
    "--json",
    "--skip-git-repo-check",
    "-m",
    x.modelo,
    "-c",
    `model_reasoning_effort=${q}${x.effort}${q}`,
    "-c",
    `approval_policy=${q}never${q}`,
    ...(x.fast ? ["-c", `service_tier=${q}fast${q}`] : []),
    "--sandbox",
    x.sandbox,
    "-C",
    x.cwd,
    ...(x.thread ? ["resume", x.thread, ...fotos] : fotos),
    ...(fotos.length ? ["--"] : []),
    "-",
  ];
}
