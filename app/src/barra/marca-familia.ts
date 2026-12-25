// Qué familia de modelo corresponde a un id o nombre (para la marca de forma y color del chip de la barra).
export type Familia = "opus" | "sonnet" | "haiku" | "fable" | "otro";

const FAMILIAS: Exclude<Familia, "otro">[] = ["opus", "sonnet", "haiku", "fable"];

const PATRONES: readonly [Exclude<Familia, "otro">, RegExp][] = FAMILIAS.map((f) => [
  f,
  new RegExp(`(?:^|[^a-z])${f}(?:[^a-z]|$)`),
]);

/**
 * Devuelve la familia del modelo según su id o nombre entero, sin distinguir mayúsculas
 * («claude-opus-5-5», «Opus 5.5», «agy:claude-sonnet-5-5» → «opus»/«sonnet»; una inicial suelta como «O» → «otro»).
 */
export function familiaDe(modelo: string | null | undefined): Familia {
  const m = modelo?.trim().toLowerCase();
  if (!m) return "otro";
  return PATRONES.find(([, re]) => re.test(m))?.[0] ?? "otro";
}

/** El logo de motor que le toca a un modelo, por su id: lo de `agy:` (Claude y GPT por el cupo de Google AI Pro) lleva la «G» con la
 * insignia de Anthropic; Codex/GPT, el de OpenAI; Gemini, su estrella; Fable, el de Anthropic. `null`: el resto sigue como estaba. */
export type LogoDeMotor = "agy" | "openai" | "google" | "anthropic" | "grok";

export function logoDeModelo(modelo: string | null | undefined): LogoDeMotor | null {
  const m = modelo?.trim().toLowerCase() ?? "";
  if (m.startsWith("agy:")) return "agy";
  if (m.startsWith("codex:") || /^gpt-\d/.test(m)) return "openai";
  if (m.startsWith("gemini-")) return "google";
  if (m.startsWith("grok:")) return "grok";
  return familiaDe(m) === "fable" ? "anthropic" : null;
}
