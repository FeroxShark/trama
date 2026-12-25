// Qué motor corre cada modelo de pa (agy, codex, dsh, opencode, ollama o claude), los modelos válidos de cada uno, su
// equivalente Claude cuando caen, y qué flags de pa no van con cada motor. Copia de motor/bin/pa (es_gemini, GEMINI_MODELOS,
// gemini_equivalente, es_codex, CODEX_MODELOS, codex_equivalente, es_dsh, es_opencode, DSH_MODELOS, OC_MODELOS, dsh_proveedor,
// dsh_modelo_de, dsh_gratis, opencode_gratis, es_local, proveedor_de_modelo, proveedor_cuenta_de y los rechazos del armado).

import { claudeActual } from "../../../claude-actual.ts";
import { homeDe, plataformaActual, type Plataforma } from "../../../rutas.ts";
import { familiaCodexDeId, resolverCodexPedido, resumenCodexAceptados } from "../../codex-modelos.ts";
import { esModeloGrokAjeno, resolverGrokPedido, resumenGrokAceptados } from "../../grok-modelos.ts";
import { GEMINI } from "../../../modelos-tipos.ts";
import type { Env } from "../entorno.ts";

/** El programa que corre al worker. `dsh` cubre también a opencode (runner node, stream NDJSON, sin --seguir). */
export type Motor = "claude" | "agy" | "codex" | "grok" | "dsh" | "ollama";
export type Proveedor = "claude" | "google" | "chatgpt" | "grok" | "opencode" | "";

/** Los Gemini que se lanzan por agy: la lista es `GEMINI` de modelos-tipos.ts (la misma de Ajustes). Un modelo nuevo se agrega sólo allá. */
export const GEMINI_MODELOS = `${GEMINI.map((m) => m.replaceAll(".", "\\.")).join("|")}|agy:(claude-(opus|sonnet)-5-5-(low|medium|high)|gpt-oss-120b-medium)`;
/** Esos mismos para la ayuda y los errores: `gemini-4-neon-{low,medium,high,xhigh}, gemini-helium-{…}`. */
export const resumenGemini = (): string => {
  const niveles = new Map<string, string[]>();
  for (const m of GEMINI) {
    const i = m.lastIndexOf("-");
    const base = m.slice(0, i);
    niveles.set(base, [...(niveles.get(base) ?? []), m.slice(i + 1)]);
  }
  return [...niveles].map(([base, n]) => `${base}-{${n.join(",")}}`).join(", ");
};
/** El error de un `-m` de agy que no existe, sin el punto final (politica.ts le suma lo que ofrece la cuenta). */
export const errorModeloAgy = (modelo: string) =>
  `pa: modelo '${modelo}' no va. Modelos de agy en pa: ${resumenGemini()}, agy:claude-{opus,sonnet}-5-5-{low,medium,high} o agy:gpt-oss-120b-medium`;
export { CODEX_MODELOS } from "../../codex-modelos.ts";
/** `[^[:space:]]` del bash: sin blancos ASCII. */
const NO_BLANCO = "[^ \\t\\n\\v\\f\\r]";
export const DSH_MODELOS = `dsh:(ollama|opencode|deepseek)/${NO_BLANCO}+`;
export const OC_MODELOS = `opencode:[A-Za-z0-9][A-Za-z0-9._-]*/${NO_BLANCO}+`;
/** Lo que `opencode models` lista como gratis cuando no contesta. */
export const OC_GRATIS_CONOCIDOS =
  "big-pickle beam-free deepseek-v4.1-flash-free flint-40b-free glm-5.3-flash-free mimo-v2.6-flash-free minimax-m3.1-flash-free nemotron-3-ultra-free nemotron-3.5-lightning-free nemotron-3.5-super-vl-free".split(" ");
export const DSH_DEEPSEEK_MODELOS = ["deepseek-v4-flash"];

/** `[[ x =~ ^(re)$ ]]`. */
export const calza = (re: string, x: string) => new RegExp(`^(${re})$`).test(x);

const min = (m: string) => m.toLowerCase();
export const esGemini = (m: string) => min(m).startsWith("gemini") || min(m).startsWith("agy:");
export const esCodex = (m: string) => min(m).startsWith("codex:");
export const esGrok = (m: string) => min(m).startsWith("grok:");
export const esOpencode = (m: string) => min(m).startsWith("opencode:");
export const esDsh = (m: string) => min(m).startsWith("dsh:") || esOpencode(m);
export const esLocal = (m: string) => min(m).startsWith("ollama:");

/** El motor de un modelo ya validado (el `motor` que deja el bash cuando nada cae). */
export function motorDe(m: string): Motor {
  if (esGemini(m)) return "agy";
  if (esCodex(m)) return "codex";
  if (esGrok(m)) return "grok";
  if (esDsh(m)) return "dsh";
  if (esLocal(m)) return "ollama";
  return "claude";
}

/** `dsh:opencode/big-pickle` → `opencode` (también `opencode:<proveedor>/…` → el proveedor). */
export const dshProveedor = (m: string) => {
  const r = m.slice(m.indexOf(":") + 1);
  const i = r.indexOf("/");
  return i < 0 ? r : r.slice(0, i);
};
/**
 * La clave de `memoria_compartida` (modelos.json) que manda sobre un worker: agy → gemini; codex → codex; grok → grok; opencode → opencode;
 * dsh con Ollama → local; dsh con otro proveedor → dsh.
 */
export function motorMemoria(motor: string, modelo: string): "gemini" | "codex" | "grok" | "dsh" | "opencode" | "local" {
  if (motor === "agy") return "gemini";
  if (motor === "codex") return "codex";
  if (motor === "grok") return "grok";
  if (esOpencode(modelo)) return "opencode";
  return dshProveedor(modelo) === "ollama" ? "local" : "dsh";
}
/** `dsh:opencode/big-pickle` → `big-pickle`. */
export const dshModeloDe = (m: string) => {
  const r = m.slice(m.indexOf(":") + 1);
  const i = r.indexOf("/");
  return i < 0 ? r : r.slice(i + 1);
};
/** ¿No cuesta? ollama siempre; opencode big-pickle y los *-free; deepseek nunca. */
export function dshGratis(m: string): boolean {
  const p = dshProveedor(m);
  if (p === "ollama") return true;
  if (p === "opencode") {
    const x = dshModeloDe(m);
    return x === "big-pickle" || x.endsWith("-free");
  }
  return false;
}
/** opencode: gratis son `opencode/big-pickle`, los `*-free` y los de NVIDIA NIM (`nvidia/*`, con NVIDIA_API_KEY). */
export function opencodeGratis(m: string): boolean {
  const v = m.startsWith("opencode:") ? m.slice("opencode:".length) : m;
  return v === "opencode/big-pickle" || v.endsWith("-free") || v.startsWith("nvidia/");
}
/** NVIDIA NIM (build.nvidia.com): opencode trae el proveedor `nvidia` y toma la key de NVIDIA_API_KEY; límite por minuto y por modelo. */
export const esNvidia = (m: string) => min(m).startsWith("opencode:nvidia/");
/** Minutos que enfría un 429 de NVIDIA NIM (PA_ENFRIAR_NVIDIA_MIN, default 5): el límite es por minuto, no las horas de los gratis de OpenCode. */
export const minutosEnfriarNvidia = (env: Record<string, string | undefined>) => {
  const n = Number(env.PA_ENFRIAR_NVIDIA_MIN ?? 5);
  return n > 0 ? n : 5;
};
/** Las horas que pa le pasa a `reparto --enfriar` para ese modelo (undefined: las de reparto). */
export const horasEnfriar = (m: string, env: Record<string, string | undefined>): string | undefined =>
  esNvidia(m) ? (minutosEnfriarNvidia(env) / 60).toFixed(4) : env.PA_ENFRIAR_HORAS || undefined;

/** La suscripción que paga el modelo (para reparto); vacío para un local o dsh. */
export function proveedorDeModelo(m: string): Proveedor {
  if (esLocal(m) || esDsh(m)) return "";
  if (esCodex(m)) return "chatgpt";
  if (esGrok(m)) return "grok";
  if (esGemini(m)) return "google";
  return "claude";
}
/** La de las cuentas: opencode:* también tiene cuentas (proveedor opencode). */
export const proveedorCuentaDe = (m: string): Proveedor => (esOpencode(m) ? "opencode" : proveedorDeModelo(m));

/** `"modelo effort"` del Claude oficial al que cae un modelo de agy (vacío si no hay). */
export function geminiEquivalente(m: string): string {
  const [opus, sonnet, haiku] = [claudeActual("opus"), claudeActual("sonnet"), claudeActual("haiku")];
  const fijos: Record<string, string> = {
    "gemini-4-neon-xhigh": `${opus} high`,
    "gemini-4-neon-high": `${opus} medium`,
    "gemini-4-neon-medium": `${sonnet} high`,
    "gemini-4-neon-low": `${sonnet} medium`,
    "gemini-helium-xhigh": `${opus} medium`,
    "gemini-helium-high": `${sonnet} high`,
    "gemini-helium-medium": `${sonnet} medium`,
    "gemini-helium-low": `${haiku} xhigh`,
    "gemini-4-argon-high": `${opus} medium`,
    "gemini-4-argon-medium": `${sonnet} high`,
    "gemini-4-argon-low": `${sonnet} medium`,
    "gemini-4-hydrogen-xhigh": `${sonnet} xhigh`,
    "gemini-4-hydrogen-high": `${sonnet} high`,
    "gemini-4-hydrogen-medium": `${sonnet} medium`,
    "gemini-4-hydrogen-low": `${haiku} xhigh`,
  };
  if (fijos[m]) return fijos[m];
  const e = m.slice(m.lastIndexOf("-") + 1);
  // un Claude por Google con versión cae al MISMO modelo por el oficial
  const mismo = /^agy:(claude-(?:opus|sonnet)-\d+-\d+)-(?:low|medium|high)$/.exec(m);
  if (mismo) return `${mismo[1]} ${e}`;
  if (m.startsWith("agy:gpt-oss-120b-")) return `${sonnet} medium`;
  return "";
}
/** `"modelo effort"` del Claude oficial al que cae un modelo de codex. */
export function codexEquivalente(m: string): string {
  const e = m.slice(m.lastIndexOf("-") + 1);
  const fam = familiaCodexDeId(m);
  if (fam === "astra") return `${claudeActual("opus")} ${e}`;
  if (fam === "luna") return `${claudeActual("haiku")} ${e === "low" ? "medium" : e === "medium" ? "high" : "xhigh"}`;
  if (m.startsWith("codex:")) return `${claudeActual("sonnet")} ${e}`;
  return "";
}

/** `"modelo effort"` del Claude oficial al que cae un modelo de Grok. */
export const grokEquivalente = (m: string): string => {
  const e = m.slice(m.lastIndexOf("-") + 1);
  return `${claudeActual("sonnet")} ${e === "xhigh" ? "high" : e}`;
};
/** El error de un `-m grok:…` que no va, sin el punto final. */
export const errorModeloGrok = (m: string, o: Parameters<typeof resumenGrokAceptados>[0] = {}): string =>
  `pa: modelo '${m}' no va. ${esModeloGrokAjeno(m) ? "Por Grok sólo van los modelos de xAI: los de otras compañías se cobran aparte. " : ""}Modelos de Grok en pa: ${resumenGrokAceptados(o)}`;
/** Por qué un worker de Grok no corre con `--leer` en Windows. */
export const GROK_SIN_LEER_WIN = "--leer (en Windows Grok no tiene un modo de sólo lectura que alcance a la terminal)";

// ---------------------------------------------------------------- validar el -m y los flags que no van

/** Lo que pidió la llamada y cambia lo que un motor acepta. */
export interface FlagsLanzar {
  /** --effort explícito (no PA_EFFORT ni modelos.json). */
  esfuerzoFlag?: boolean;
  seguir?: boolean;
  aca?: boolean;
  mcp?: boolean;
  leer?: boolean;
  maxBudget?: string;
  cuentaFlag?: string;
}

/** Un modelo de otro motor normalizado, o el mensaje de error (sale 2) tal cual lo dice el bash. */
export type Validacion = { ok: true; modelo: string; motor: Motor } | { ok: false; error: string };

const noVa = (m: string, que: string) => `pa: ${que} no va con '${m}'. Sacalo, o usá un modelo Claude.`;

/**
 * La validación del `-m` de un modelo que no es Claude y de los flags que ese motor no tiene (los `exit 2` del bash, en el mismo
 * orden). No mira la privacidad ni si el programa está: eso es `chequear` (motores/chequeo.ts). `null`: es un Claude.
 */
export function validarOtroMotor(
  modelo: string,
  f: FlagsLanzar = {},
  env: Env = process.env,
  home: string = homeDe(env),
  plat: Plataforma = plataformaActual(),
): Validacion | null {
  const err = (error: string): Validacion => ({ ok: false, error });
  if (esGemini(modelo)) {
    if (!calza(GEMINI_MODELOS, min(modelo)))
      return err(`${errorModeloAgy(modelo)}.`);
    const m = min(modelo);
    if (f.esfuerzoFlag) return err(`pa: --effort no va con '${m}': en agy el effort es parte del nombre (…-low, …-medium, …-high).`);
    if (f.seguir) return err(noVa(m, "--seguir (agy no retoma una sesión de pa)"));
    if (f.aca) return err(noVa(m, "--aca/--sucio-mio (un worker de agy trabaja siempre en su worktree)"));
    if (f.mcp) return err(noVa(m, "--mcp (los MCP de claude.ai no existen en agy)"));
    if (f.maxBudget) return err(`pa: --max-budget-usd no va con '${m}' (agy se paga con el cupo, no en US$).`);
    return { ok: true, modelo: m, motor: "agy" };
  }
  if (esCodex(modelo)) {
    const resuelto = resolverCodexPedido(min(modelo), { env, home, plat });
    if (!resuelto)
      return err(`pa: modelo '${modelo}' no va. Modelos de codex en pa: ${resumenCodexAceptados({ env, home, plat })}.`);
    const m = resuelto.id;
    if (f.esfuerzoFlag) return err(`pa: --effort no va con '${m}': en codex el effort es parte del nombre (…-low, …-medium, …-high).`);
    if (f.seguir) return err(noVa(m, "--seguir (codex no retoma una sesión de pa)"));
    if (f.aca) return err(noVa(m, "--aca/--sucio-mio (un worker de codex trabaja siempre en su worktree)"));
    if (f.mcp) return err(noVa(m, "--mcp (los MCP de claude.ai no existen en codex)"));
    if (f.maxBudget) return err(`pa: --max-budget-usd no va con '${m}' (codex se paga con la suscripción de ChatGPT, no en US$).`);
    return { ok: true, modelo: m, motor: "codex" };
  }
  if (esGrok(modelo)) {
    const resuelto = resolverGrokPedido(modelo, { env, home, plat, consultarCli: true });
    if (!resuelto) return err(`${errorModeloGrok(modelo, { env, home, plat })}.`);
    const m = resuelto.id;
    if (f.esfuerzoFlag) return err(`pa: --effort no va con '${m}': en Grok el effort es parte del nombre (…-low, …-medium, …-high, …-xhigh).`);
    if (f.aca) return err(noVa(m, "--aca/--sucio-mio (un worker de Grok trabaja siempre en su worktree)"));
    if (f.mcp) return err(noVa(m, "--mcp (los MCP de claude.ai no existen en Grok)"));
    if (f.leer && plat === "win32") return err(noVa(m, GROK_SIN_LEER_WIN));
    if (f.maxBudget) return err(`pa: --max-budget-usd no va con '${m}' (Grok se paga con la suscripción de X, no en US$).`);
    return { ok: true, modelo: m, motor: "grok" };
  }
  if (esDsh(modelo)) {
    let m: string;
    let eng: string;
    if (esOpencode(modelo)) {
      eng = "opencode";
      m = `opencode:${modelo.slice(modelo.indexOf(":") + 1)}`;
      if (!calza(OC_MODELOS, m))
        return err(`pa: modelo '${m}' no va. Los de opencode son opencode:<proveedor>/<modelo> (ej. opencode:opencode/deepseek-v4.1-flash-free; la lista sale de \`opencode models\`).`);
    } else {
      eng = "dsh";
      m = `dsh:${dshProveedor(modelo).replace(/[A-Z]/g, (c) => c.toLowerCase())}/${dshModeloDe(modelo)}`;
      if (!calza(DSH_MODELOS, m))
        return err(`pa: modelo '${m}' no va. Los de dsh son dsh:<ollama|opencode|deepseek>/<modelo> (ej. dsh:ollama/qwen3-coder:30b); los gratis de OpenCode van con opencode:opencode/<modelo>.`);
      if (f.esfuerzoFlag) return err(`pa: --effort no va con '${m}': ${eng} no tiene effort.`);
    }
    if (f.seguir) return err(noVa(m, `--seguir (${eng} no retoma una sesión de pa)`));
    if (f.aca) return err(noVa(m, `--aca/--sucio-mio (un worker de ${eng} trabaja siempre en su worktree)`));
    if (f.mcp) return err(noVa(m, `--mcp (los MCP de claude.ai no existen en ${eng})`));
    if (f.leer) return err(noVa(m, `--leer (${eng} no tiene un modo de sólo lectura que alcance al bash)`));
    if (f.maxBudget) return err(`pa: --max-budget-usd no va con '${m}' (${eng} no mide el gasto en US$).`);
    if (f.cuentaFlag && !esOpencode(m)) return err(`pa: --cuenta no va con '${m}': ${eng} no usa ninguna suscripción de pa.`);
    return { ok: true, modelo: m, motor: "dsh" };
  }
  if (esLocal(modelo)) {
    if (!/^[Oo][Ll][Ll][Aa][Mm][Aa]:[^ \t\n\v\f\r]+$/.test(modelo)) return err(`pa: modelo '${modelo}' no va: un local es ollama:<modelo> (ej. ollama:qwen3-coder:30b).`);
    const m = `ollama:${modelo.slice(modelo.indexOf(":") + 1)}`;
    if (f.esfuerzoFlag) return err(`pa: --effort no va con '${m}': un modelo local no tiene effort.`);
    if (f.maxBudget) return err(`pa: --max-budget-usd no va con '${m}' (un local no se paga en US$).`);
    return { ok: true, modelo: m, motor: "ollama" };
  }
  return null;
}
