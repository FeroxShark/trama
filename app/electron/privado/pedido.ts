// Privado: lo que la ventana ve de un pedido de permiso de `claude` (una herramienta, el plan o las preguntas). Puro.
// El input crudo se queda en el main. Nada se recorta: no se aprueba algo que no se puede leer entero.
import type { Evento } from "../lider-arma.ts";
import type { Pregunta } from "../preguntas.ts";

export type PedidoPrivado = {
  id: string;
  herramienta: string;
  /** El comando, o lo que diga qué va a hacer. */
  texto: string | null;
  /** Edit y Write: el archivo, lo que había y lo que queda. */
  cambio: { archivo: string; antes: string; despues: string } | null;
  plan: string | null;
  preguntas: Pregunta[] | null;
};

const texto = (x: unknown): string => (typeof x === "string" ? x : "");

export function pedidoDe(e: Extract<Evento, { tipo: "permiso" }>): PedidoPrivado {
  const base = { id: e.id, herramienta: e.herramienta, texto: null, cambio: null, plan: e.plan, preguntas: e.preguntas };
  if (e.plan !== null || e.preguntas !== null) return base;
  const x = (e.input && typeof e.input === "object" ? e.input : {}) as Record<string, unknown>;
  if (e.herramienta === "Bash" && typeof x.command === "string") return { ...base, texto: x.command };
  if ((e.herramienta === "Edit" || e.herramienta === "Write") && typeof x.file_path === "string") {
    const [antes, despues] = e.herramienta === "Edit" ? [texto(x.old_string), texto(x.new_string)] : ["", texto(x.content)];
    return { ...base, cambio: { archivo: x.file_path, antes, despues } };
  }
  const resto = Object.keys(x).length ? JSON.stringify(x, null, 2) : "";
  return { ...base, texto: resto || e.detalle };
}
