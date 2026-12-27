// La tabla de modelos que ofrecen los selectores: UN lugar. Un modelo nuevo se agrega con una entrada acá
// (y su texto en i18n); los niveles de esfuerzo que muestra, cuál es el de arranque y si corre en la GPU
// local salen de su fila. Sin JSX ni imports locales de verdad: lo prueban los tests.
import { entrenaDe, filtrado } from "../../electron/opencode-entrenan.ts";
import type { ClaveSola } from "../i18n";

/** Los niveles de esfuerzo de Claude Code: `pa` y `claude --effort` los conocen. */
export const EFFORTS_CLAUDE = ["low", "medium", "high", "xhigh", "max"] as const;
/**
 * Los de un modelo local (llama-server con plantilla Qwen3.x): `off` apaga el razonamiento y `high` no existe
 * (la plantilla lo rechaza: el máximo es `xhigh`). Igual que `reasoningEfforts` de `~/.dsh/settings.yaml`.
 */
export const EFFORTS_LOCAL = ["off", "low", "medium", "xhigh"] as const;

/** Los de Opus 4.6 y Sonnet 4.6: sin `xhigh` (nace en Opus 4.7). Salen del catálogo del `claude` instalado (capacidades `effort` + `max_effort`). */
export const EFFORTS_CLAUDE_46 = ["low", "medium", "high", "max"] as const;

/** Quién hace el modelo: el menú los agrupa por empresa, con su nombre como divisor y su logo (`src/hilo/Logos.tsx`) junto a cada uno. */
export type Empresa = "anthropic" | "google" | "openai" | "local" | "ollama" | "dsh" | "opencode" | "grok";
/** El nombre de cada empresa, tal cual se escribe (un nombre propio: no se traduce). `local`: lo pone cada modelo (`empresaNombre`). */
export const EMPRESAS: Record<Empresa, string> = { anthropic: "Anthropic", google: "Google", openai: "OpenAI", local: "Local", ollama: "Ollama", dsh: "DeepSeek Harness", opencode: "OpenCode", grok: "Grok" };
/** La compañía que hace los modelos, donde no es el nombre con el que se la muestra en el menú. */
export const COMPANIA: Partial<Record<Empresa, string>> = { grok: "xAI" };

/** Los de Gemini (`agy`): tres niveles de razonamiento, el máximo por defecto. */
export const EFFORTS_GEMINI = ["low", "medium", "high"] as const;
/** Los de codex (ChatGPT): el nivel va en el nombre del modelo de `pa` (`codex:gpt-6.1-sol-high`). */
export const EFFORTS_CODEX = ["low", "medium", "high"] as const;
/** Los de Grok (`EFFORTS_GROK_PA` de electron/cli/grok-modelos.ts). */
export const EFFORTS_GROK = ["low", "medium", "high", "xhigh"] as const;
export const EFFORTS_HYDROGEN = ["low", "medium", "high", "xhigh"] as const;

export type ModeloDef = {
  /** Lo que viaja a `claude --model` / `pa -m` (el de Claude es el de la API; el local, el de nuestra tabla). */
  id: string;
  /** Lo que se busca en el id de modelo de un hilo ("claude-sonnet-5-5[1m]" → "sonnet"). */
  clave: string;
  nombre: string;
  empresa: Empresa;
  /** El divisor del menú si no es el de `EMPRESAS` (un local de llama-server dice quién lo hace en `locales.json`). */
  empresaNombre?: string;
  /** Para qué sirve, en una línea (clave de i18n). */
  desc: ClaveSola;
  /** El default de la tabla de routing. */
  rec?: boolean;
  /** Gratis (los `*-free` y `big-pickle` de OpenCode): el menú lo marca. */
  gratis?: boolean;
  /** OpenCode: usa lo que le mandás para entrenar, o no se sabe (opencode-entrenan.ts). El menú lo dice con palabras. */
  datos?: "entrena" | "nosabe";
  /** De OpenCode Go (plan pago de OpenCode, con el plan prendido en Ajustes > OpenCode): el menú lo marca con el texto «Plan Go». */
  go?: boolean;
  /** Corre en la GPU de esta máquina (llama-server): sin límites de Claude, con contexto a elegir. */
  local?: boolean;
  /** Sólo se puede elegir para un líder: `pa -m` no lo conoce (Gemini, Ollama). Fuera de los selectores de worker. */
  soloLider?: boolean;
  /** Un líder con este modelo no puede delegar con `pa` (Ollama: `pa` se niega bajo un endpoint local). La caja lo avisa. */
  sinWorkers?: boolean;
  /** Una generación anterior que el `claude` instalado todavía conoce: va debajo de los últimos, bajo el divisor «Anteriores». Siempre `soloLider`. */
  anterior?: boolean;
  /** Sólo se ofrece si el catálogo de la cuenta de Claude lo lista (Fable 5.2); sin catálogo no aparece. */
  soloCuenta?: boolean;
  /** Su proveedor no está conectado (sin sesión, sin instalar): se ve atenuado con «Sin conectar» y elegirlo no cambia el modelo, ofrece «Conectar». Lo pone `ponerConfig`. */
  sinConectar?: boolean;
  /** Una fila de relleno para un proveedor que todavía no tiene ningún modelo (Local sin llama-server ni Ollama): nunca es un modelo de verdad. Su nombre sale de esta clave de i18n. */
  relleno?: ClaveSola;
  /** Los niveles de esfuerzo que tiene, del más bajo al más alto. */
  efforts: readonly string[];
  /** Con el que arranca si el usuario no eligió otro para este modelo (ante la duda entre dos, el más alto en Claude). */
  effortDefecto: string;
};

/**
 * En el orden de los selectores (pedido del usuario, 2026-10-18): Fable, Opus, Sonnet, Haiku y después los locales. El menú
 * agrupa por empresa (Anthropic y las que traen los locales: las filas de una empresa van juntas) y marca con un chip a los locales. El default (`rec`) sigue siendo Opus, el de routing: el orden no lo cambia.
 */
const CLAUDE: ModeloDef[] = [
  // Fable 5.2: sólo si la cuenta lo tiene (catálogo del `claude`, `claudeModelos`). Fable 5.1 y 5.2 llevan el id entero de clave: si no, un hilo de uno se leería como el otro.
  { id: "claude-fable-5-2", clave: "claude-fable-5-2", empresa: "anthropic", nombre: "Fable 5.2", desc: "modelo.fable", soloCuenta: true, efforts: EFFORTS_CLAUDE, effortDefecto: "high" },
  { id: "claude-fable-5-1", clave: "claude-fable-5-1", empresa: "anthropic", nombre: "Fable 5.1", desc: "modelo.fable", efforts: EFFORTS_CLAUDE, effortDefecto: "high" },
  // El alias de familia (`opus`, `sonnet`) y la marca `rec` son del más nuevo; con catálogo los reparte `claudeDeCuenta`.
  { id: "claude-opus-5-6", clave: "opus", empresa: "anthropic", nombre: "Opus 5.6", desc: "modelo.opus", rec: true, efforts: EFFORTS_CLAUDE, effortDefecto: "high" },
  { id: "claude-opus-5-5", clave: "claude-opus-5-5", empresa: "anthropic", nombre: "Opus 5.5", desc: "modelo.opus", efforts: EFFORTS_CLAUDE, effortDefecto: "high" },
  { id: "claude-sonnet-5-6", clave: "sonnet", empresa: "anthropic", nombre: "Sonnet 5.6", desc: "modelo.sonnet", efforts: EFFORTS_CLAUDE, effortDefecto: "high" },
  { id: "claude-sonnet-5-5", clave: "claude-sonnet-5-5", empresa: "anthropic", nombre: "Sonnet 5.5", desc: "modelo.sonnet", efforts: EFFORTS_CLAUDE, effortDefecto: "high" },
  { id: "claude-haiku-5-5", clave: "haiku", empresa: "anthropic", nombre: "Haiku 5.5", desc: "modelo.haiku", efforts: EFFORTS_CLAUDE, effortDefecto: "high" },
  ...[
    // Las generaciones anteriores de Anthropic (docs/estado/modelos-todos.md: de dónde sale cada una). Sólo de líder: `reparto` y `pa -m` no las conocen.
    // El `clave` es el id entero (más largo que el de los últimos: `porClave` elige el más específico). Opus 4.1, Opus 4 y Sonnet 4 no están: probados el 2026-11-07, el primero y el segundo los sirve Opus 5.5 y el tercero da error.
    ["claude-fable-5", "claude-fable-5", "Fable 5", "modelo.fable", EFFORTS_CLAUDE, "high"],
    ["claude-opus-5", "claude-opus-5", "Opus 5", "modelo.opus", EFFORTS_CLAUDE, "high"],
    ["claude-opus-4-8", "claude-opus-4-8", "Opus 4.8", "modelo.opus", EFFORTS_CLAUDE, "high"],
    ["claude-opus-4-7", "claude-opus-4-7", "Opus 4.7", "modelo.opus", EFFORTS_CLAUDE, "xhigh"],
    ["claude-opus-4-6", "claude-opus-4-6", "Opus 4.6", "modelo.opus", EFFORTS_CLAUDE_46, "high"],
    ["claude-opus-4-5", "claude-opus-4-5", "Opus 4.5", "modelo.opus", [], "high"],
    ["claude-sonnet-5", "claude-sonnet-5", "Sonnet 5", "modelo.sonnet", EFFORTS_CLAUDE, "high"],
    ["claude-sonnet-4-6", "claude-sonnet-4-6", "Sonnet 4.6", "modelo.sonnet", EFFORTS_CLAUDE_46, "high"],
    ["claude-sonnet-4-5", "claude-sonnet-4-5", "Sonnet 4.5", "modelo.sonnet", [], "high"],
    ["claude-haiku-4-5", "claude-haiku-4-5", "Haiku 4.5", "modelo.haiku", [], "high"],
  ].map(([id, clave, nombre, desc, efforts, effortDefecto]) => ({ id, clave, nombre, desc, efforts, effortDefecto, empresa: "anthropic", anterior: true, soloLider: true }) as ModeloDef),
];
/** La tabla antes de leer el catálogo de la cuenta: sin lo que sólo existe si la cuenta lo tiene. */
const tabla: ModeloDef[] = CLAUDE.filter((m) => !m.soloCuenta);

const FAMILIAS_ORDEN = ["fable", "opus", "sonnet", "haiku"];
const familiaClaude = (id: string) => /^claude-([a-z]+)/.exec(id)?.[1] ?? "";
/** `claude-opus-5-6` → 506 (una fecha al final no cuenta): para poner el más nuevo de cada familia arriba. */
const versionClaude = (id: string) => {
  const v = /^claude-[a-z]+-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?/.exec(id);
  return v ? Number(v[1]) * 100 + Number(v[2] ?? 0) : 0;
};
/** Las familias con alias de `claude --model`: la clave del alias es del más nuevo. */
const FAMILIAS_ALIAS = ["opus", "sonnet", "haiku"];
const DESC_FAMILIA: Record<string, ModeloDef["desc"]> = { fable: "modelo.fable", opus: "modelo.opus", sonnet: "modelo.sonnet", haiku: "modelo.haiku" };

/** El catálogo de la cuenta de Claude: lo que el `claude` instalado dice que esta cuenta puede usar (`electron/claude-catalogo.ts`). */
export type ModeloClaudeCuenta = { id: string; nombre: string; principal: boolean; efforts: string[]; familia: string };

/**
 * Las filas de Claude según el catálogo de la cuenta: los modelos `main` van arriba (Fable, Opus, Sonnet, Haiku; dentro de cada
 * familia, el de versión más alta primero, que se queda con el alias y la marca `rec`), los `overflow` debajo como «Anteriores», uno que el código no conoce entra con lo que dice el catálogo, y un último que el
 * catálogo no lista no se ofrece. Una generación anterior que el catálogo no nombra se queda (se probó con el `claude` instalado).
 */
export function claudeDeCuenta(base: readonly ModeloDef[], cat: readonly ModeloClaudeCuenta[]): ModeloDef[] {
  const dueña = (r: ModeloDef) => cat.find((c) => c.id === r.id || new RegExp(`^${r.id}-\\d{8}$`).test(c.id));
  const peso = (m: ModeloDef) => {
    const f = FAMILIAS_ORDEN.indexOf(familiaClaude(m.id));
    return [f < 0 ? FAMILIAS_ORDEN.length : f, -versionClaude(m.id)] as const;
  };
  const filas: ModeloDef[] = [];
  for (const r of base.filter((m) => m.empresa === "anthropic")) {
    const c = dueña(r);
    if (!c) {
      if (r.anterior) filas.push({ ...r });
      continue;
    }
    const { soloCuenta: _s, ...fila } = r;
    filas.push(c.principal ? { ...fila, anterior: false, soloLider: r.anterior ? false : r.soloLider } : { ...fila, anterior: true, soloLider: true });
  }
  for (const c of cat) {
    if (filas.some((f) => dueña(f)?.id === c.id)) continue;
    const fam = c.familia || familiaClaude(c.id);
    filas.push({
      id: c.id, clave: c.id, empresa: "anthropic", nombre: c.nombre, desc: DESC_FAMILIA[fam] ?? "modelo.claudeCuenta",
      ...(c.principal ? {} : { anterior: true, soloLider: true }),
      efforts: c.efforts, effortDefecto: c.efforts.includes("high") ? "high" : (c.efforts[0] ?? "high"),
    });
  }
  const ordenar = (xs: ModeloDef[]) => xs.map((m, k) => ({ m, k, p: peso(m) })).sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1] || a.k - b.k).map((x) => x.m);
  const ultimos = ordenar(filas.filter((f) => !f.anterior));
  for (const fam of FAMILIAS_ALIAS) {
    const [nuevo, ...resto] = ultimos.filter((m) => familiaClaude(m.id) === fam);
    if (!nuevo) continue;
    nuevo.clave = fam;
    for (const m of resto) m.clave = m.id;
  }
  const opus = ultimos.find((m) => familiaClaude(m.id) === "opus");
  if (opus) {
    for (const m of filas) delete m.rec;
    opus.rec = true;
  }
  return [...ultimos, ...ordenar(filas.filter((f) => f.anterior))];
}

/**
 * Lo que `~/.config/trama/modelos.json` y `locales.json` agregan: sin esos archivos la tabla es la de arriba, igual que siempre. Gemini (`agy`) está
 * si el archivo lo habilita, cada modelo de Ollama que anota en `locales` es una fila más y cada uno de `locales.json` (llama-server, en la GPU) también. Se arma una vez, antes de pintar.
 */
const GEMINI: ModeloDef[] = [
  { id: "gemini-4-neon", clave: "gemini-4-neon", empresa: "google", nombre: "Gemini 4 Neon · por Google", desc: "modelo.neon", soloLider: true, efforts: EFFORTS_HYDROGEN, effortDefecto: "high" },
  { id: "gemini-helium", clave: "gemini-helium", empresa: "google", nombre: "Gemini Helium · por Google", desc: "modelo.helium", soloLider: true, efforts: EFFORTS_HYDROGEN, effortDefecto: "high" },
  { id: "gemini-4-argon", clave: "gemini-4-argon", empresa: "google", nombre: "Gemini 4 Argon · por Google", desc: "modelo.gemini4", soloLider: true, efforts: EFFORTS_GEMINI, effortDefecto: "high" },
  { id: "gemini-4-hydrogen", clave: "gemini-4-hydrogen", empresa: "google", nombre: "Gemini 4 Hydrogen · por Google", desc: "modelo.hydrogen", soloLider: true, efforts: EFFORTS_HYDROGEN, effortDefecto: "high" },
  { id: "agy:claude-opus-5-5", clave: "agy:claude-opus-5-5", empresa: "google", nombre: "Claude Opus 5.5 · por Google", desc: "modelo.agyOpus", soloLider: true, efforts: EFFORTS_GEMINI, effortDefecto: "high" },
  { id: "agy:claude-sonnet-5-5", clave: "agy:claude-sonnet-5-5", empresa: "google", nombre: "Claude Sonnet 5.5 · por Google", desc: "modelo.agySonnet", soloLider: true, efforts: EFFORTS_GEMINI, effortDefecto: "high" },
  { id: "agy:gpt-oss-120b", clave: "agy:gpt-oss-120b", empresa: "google", nombre: "GPT-OSS 120B · por Google", desc: "modelo.agyGpt", soloLider: true, efforts: EFFORTS_GEMINI, effortDefecto: "medium" },
];
/**
 * ChatGPT (`codex`, por la suscripción): los de `pa` (`CODEX_MODELOS` de electron/cli/pa/motores/modelos.ts). El id es `codex:<modelo>` sin el nivel
 * (como Gemini: el esfuerzo viaja aparte); un líder y un worker los corren igual. Siempre en la tabla: sin sesión de ChatGPT van «Sin conectar».
 */
const codex = (id: string, nombre: string, desc: ModeloDef["desc"]): ModeloDef => ({ id: `codex:${id}`, clave: `codex:${id}`, empresa: "openai", nombre, desc, efforts: EFFORTS_CODEX, effortDefecto: "medium" });
const OPENAI: ModeloDef[] = [
  codex("gpt-6.3-astra", "GPT-6.3 Astra · OpenAI", "modelo.gpt63astra"),
  codex("gpt-6.2-sol", "GPT-6.2 Sol · OpenAI", "modelo.gpt62sol"),
  codex("gpt-6.1-sol", "GPT-6.1 Sol · OpenAI", "modelo.gpt61sol"),
  codex("gpt-6-sol", "GPT-6 Sol · OpenAI", "modelo.gpt6sol"),
  codex("gpt-6-luna", "GPT-6 Luna · OpenAI", "modelo.gpt6luna"),
  codex("gpt-6-astra", "GPT-6 Astra · OpenAI", "modelo.gpt6astra"),
];
/** Grok (`grok`, por la suscripción): `grok:<modelo>`, con el esfuerzo aparte. Los que ofrece los dice el main (`grokModelos`); sin conectar se ve uno solo. */
const grok = (slug: string, nombre: string, efforts: readonly string[] = EFFORTS_GROK): ModeloDef => ({ id: `grok:${slug}`, clave: `grok:${slug}`, empresa: "grok", nombre, desc: "modelo.grok", soloLider: true, efforts, effortDefecto: efforts.includes("high") ? "high" : (efforts.at(-1) ?? "high") });
/**
 * DeepSeek Harness (`dsh`): el de la API de DeepSeek, siempre (los gratis de OpenCode ya no están: sólo andan por el programa `opencode`, abajo); los de Ollama salen de `locales`
 * (`dsh:ollama/<modelo>`, el mismo modelo que ya agregó el usuario). Un líder de dsh sí delega con `pa` (no hay `sinWorkers`); sin
 * esfuerzo (el modelo no lo expone) y sólo de líder, igual que Gemini y Ollama.
 */
const dsh = (id: string, nombre: string, desc: ModeloDef["desc"]): ModeloDef => ({ id, clave: id, empresa: "dsh", nombre, desc, efforts: [], effortDefecto: "high" });
const DSH: ModeloDef[] = [
  dsh("dsh:deepseek/deepseek-v4-flash", "DeepSeek V4 Flash · DeepSeek", "modelo.dshDeepseek"),
];

/** `opencode/deepseek-v4.1-flash-free` → «DeepSeek V4.1 Flash»: el nombre que se lee de un id de `opencode models` (sin `-free`; las siglas en mayúsculas). */
export function nombreOpencode(valor: string): string {
  const modelo = (valor.split("/").pop() ?? valor).replace(/-free$/, "");
  const SIGLAS: Record<string, string> = { gpt: "GPT", glm: "GLM", vl: "VL", mimo: "MiMo", deepseek: "DeepSeek", oss: "OSS", llm: "LLM" };
  return modelo
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => SIGLAS[w] ?? (/^v?\d/.test(w) ? w.replace(/^v/, "V").replace(/(\d)b$/i, "$1B") : w[0]!.toUpperCase() + w.slice(1)))
    .join(" ");
}
/** ¿Es gratis? (`*-free` y `big-pickle` de OpenCode.) Igual que `esGratis` de electron/opencode.ts. */
export const esGratisOpencode = (valor: string) => /-free$/.test(valor) || valor === "opencode/big-pickle";
/** ¿Es de OpenCode Go? (proveedor `opencode-go`.) Igual que `esModeloGo` de electron/opencode.ts. */
export const esGoOpencode = (valor: string) => /^(?:opencode:)?opencode-go\//.test(valor);
/** Un modelo del programa `opencode`: el id es `opencode:<proveedor>/<modelo>` (lo que imprime `opencode models`, con el prefijo). Con el plan Go prendido, los de Go dicen «plan Go» (con texto, nunca sólo color). */
const opencode = (valor: string, niveles: readonly string[] = [], planGo = false): ModeloDef => {
  const gratis = esGratisOpencode(valor);
  const go = planGo && esGoOpencode(valor);
  const prov = valor.slice(0, valor.indexOf("/"));
  return {
    id: `opencode:${valor}`,
    clave: `opencode:${valor}`,
    empresa: "opencode",
    nombre: `${nombreOpencode(valor)} · ${gratis ? "Gratis" : go ? "Plan Go" : prov === "opencode" ? "Zen" : prov}`,
    desc: gratis ? "modelo.opencodeGratis" : go ? "modelo.opencodeGo" : "modelo.opencode",
    ...(gratis ? { gratis: true } : {}),
    ...(go ? { go: true } : {}),
    // Los niveles que `opencode models --verbose` dice (`variants`); sin ellos el modelo no razona y no hay selector. Por defecto `medium` si está.
    efforts: niveles,
    effortDefecto: niveles.includes("medium") ? "medium" : (niveles[0] ?? "high"),
  };
};
const BASE = CLAUDE.slice();
export const TABLA: readonly ModeloDef[] = tabla;

export type ConfigModelos = {
  /** «No usar modelos que entrenan» (OpenCode) prendido. */
  sinEntrenar?: boolean;
  /** Gemini disponible (el archivo lo habilita, o es el líder por defecto). */
  gemini: boolean;
  /** DeepSeek Harness disponible: `dsh` está instalado (o es el líder por defecto). */
  dsh?: boolean;
  /** Los modelos que lista `opencode models` (`<proveedor>/<modelo>`), si el programa `opencode` está instalado: los gratis primero. Sin él (o sin la clave), ninguno. */
  opencode?: string[];
  /** Los modelos que ofrece el `agy` de esta cuenta (ids de pa: `gemini-4-hydrogen-high`, `agy:claude-opus-4-6-thinking`). Sin la lista, los de Gemini son los de siempre. */
  agyModelos?: { id: string; nombre: string }[];
  /** Los modelos de Claude que ofrece esta cuenta (catálogo del `claude`). Sin la lista, los de siempre menos los `soloCuenta`. */
  claudeModelos?: ModeloClaudeCuenta[];
  /** Los modelos de Grok de esta cuenta (sólo con la sesión iniciada). */
  grokModelos?: { slug: string; nombre: string; efforts: string[] }[];
  /** Los niveles de esfuerzo completos de cada modelo de Codex (catálogo de `~/.codex/models_cache.json`, sin el recorte de `pa`). */
  codexEfforts?: Record<string, string[]>;
  /** Los niveles de esfuerzo de esos modelos (`opencode/xxx` → `["low","medium","high"]`); el que no figura no razona. */
  opencodeEfforts?: Record<string, string[]>;
  /** El plan de OpenCode Go prendido en Ajustes (`go` o `go-plus`); ausente: apagado, los modelos de OpenCode se ven como siempre. */
  opencodePlan?: "go" | "go-plus";
  /** Los modelos de Ollama del archivo: su id (`ollama:…`), el nombre que se ve y el que Ollama conoce (para `dsh:ollama/<modelo>`). Ni la url ni nada más llega acá. */
  locales: { id: string; nombre: string; modelo?: string }[];
  /** Los modelos de llama-server que declara `locales.json`: su id, el nombre y quién lo hace. Ni la unit ni las rutas llegan acá. */
  llama?: { id: string; nombre: string; empresa: string }[];
  /** El líder por defecto (`lider` del archivo), o `null`: el de siempre. */
  lider: { modelo: string; effort: string | null } | null;
  /**
   * Qué proveedores tienen su motor listo en esta máquina (sesión iniciada, programa instalado). Con esto el selector muestra SIEMPRE a todos
   * (Anthropic, Google, OpenAI, OpenCode, DeepSeek Harness y Local) y los que no están listos van «Sin conectar». Sin la clave (un main viejo, los tests)
   * la tabla es la de antes: sólo lo que está disponible.
   */
  conexion?: Partial<Record<Empresa, boolean>>;
};

/** `gemini-4-argon-high` → `["gemini-4-argon", "high"]` (y lo mismo con `grok:…`); cualquier otro, tal cual y sin nivel. */
export const partirGeminiId = (id: string): [string, string | null] => {
  const m = /^((?:gemini-|agy:|grok:).+?)-(low|medium|high|xhigh)$/.exec(id);
  return m ? [m[1]!, m[2]!] : [id, null];
};

/**
 * Los modelos de agy que ofrece ESTA cuenta, como filas del selector. Los que ya conocemos (`GEMINI`) conservan su texto y se
 * quedan con los niveles que la cuenta tiene; los que no conocemos entran con el nombre que dice agy y sin texto propio. Los
 * conocidos que la cuenta no ofrece no aparecen. Los ids con el nivel pegado (`…-medium`) se agrupan en un modelo con selector.
 */
export function agyDeCuenta(ofrecidos: readonly { id: string; nombre: string }[]): ModeloDef[] {
  const grupos = new Map<string, { nombre: string; niveles: string[] }>();
  for (const o of ofrecidos) {
    const [base, nivel] = partirGeminiId(o.id);
    const g = grupos.get(base) ?? { nombre: o.nombre.replace(/\s*\((?:low|medium|high|xhigh)\)\s*$/i, ""), niveles: [] };
    if (nivel && !g.niveles.includes(nivel)) g.niveles.push(nivel);
    grupos.set(base, g);
  }
  return [...grupos].flatMap(([id, g]) => {
    const conocido = GEMINI.find((m) => m.id === id);
    // Flash y los «Orchestrator» de agy no se ofrecen. Otro Gemini que no conocemos (Google cambia nombres, y el agy de Windows
    // puede venir con otra versión) entra con el nombre de agy: descartarlo dejaba a Windows sin ningún Gemini.
    if (!conocido && /^gemini-(?:[\d.]+-flash|pro-orchestrator)/.test(id)) return [];
    const niveles = (conocido?.efforts ?? EFFORTS_HYDROGEN).filter((e) => g.niveles.includes(e));
    const effortDefecto = niveles.includes(conocido?.effortDefecto as never) ? conocido!.effortDefecto : niveles.includes("high") ? "high" : (niveles[0] ?? "high");
    return [
      conocido
        ? { ...conocido, efforts: niveles, effortDefecto }
        : { id, clave: id, empresa: "google" as const, nombre: `${g.nombre} · por Google`, desc: "modelo.agyOfrecido" as const, soloLider: true, efforts: niveles, effortDefecto },
    ];
  });
}

/**
 * Deja la tabla como la piden `modelos.json` y `locales.json`: llama-server, Gemini y Ollama agregados (cada empresa contigua, los locales de GPU antes de Ollama) y,
 * si el archivo dice un líder por defecto que existe en la tabla, ése lleva la marca de default y su esfuerzo. Devuelve el id de ese líder
 * (`null`: Opus, el de siempre). Idempotente. Los ids de Ollama traen el prefijo; la clave es el id entero (un nombre como "haiku" dentro no confunde).
 */
export function ponerConfig(c: ConfigModelos | null): { modelo: string; effort: string | null } | null {
  sinEntrenar = c?.sinEntrenar === true;
  const ollama: ModeloDef[] = (c?.locales ?? []).map((l) => ({
    id: l.id,
    clave: l.id,
    empresa: "ollama" as const,
    nombre: l.nombre,
    desc: "modelo.ollama" as const,
    soloLider: true,
    sinWorkers: true,
    efforts: [],
    effortDefecto: "high",
  }));
  // Cada empresa en filas contiguas (el divisor del menú es uno por empresa), en el orden en que aparece en `locales.json`.
  const empresasLlama = [...new Set((c?.llama ?? []).map((l) => l.empresa))];
  const llama: ModeloDef[] = [...(c?.llama ?? [])].sort((x, y) => empresasLlama.indexOf(x.empresa) - empresasLlama.indexOf(y.empresa)).map((l) => ({
    id: l.id,
    clave: l.id,
    empresa: "local" as const,
    empresaNombre: l.empresa,
    nombre: l.nombre,
    desc: "modelo.llama" as const,
    local: true,
    efforts: EFFORTS_LOCAL,
    effortDefecto: "medium",
  }));
  // Un líder por defecto de dsh aparece aunque `dsh` ya no esté instalado; los de Ollama de dsh, los del mismo archivo que los de Ollama.
  const delLider = c?.lider && esDsh(c.lider.modelo) ? c.lider.modelo : null;
  const dshOllama = (c?.locales ?? []).flatMap((l) => (l.modelo ? [dsh(`dsh:ollama/${l.modelo}`, `${l.nombre} · Ollama`, "modelo.dshOllama")] : []));
  const dshTodos = c?.dsh || delLider ? [...DSH.map((m) => ({ ...m })), ...dshOllama] : [];
  if (delLider && !dshTodos.some((m) => m.id === delLider)) dshTodos.push(dsh(delLider, delLider.slice("dsh:".length), delLider.startsWith("dsh:opencode/") ? "modelo.dshOpencode" : delLider.startsWith("dsh:deepseek/") ? "modelo.dshDeepseek" : "modelo.dshOllama"));
  // Un líder por defecto de opencode aparece aunque el programa ya no lo liste; los gratis, primero.
  const delOpencode = c?.lider && esOpencode(c.lider.modelo) ? c.lider.modelo.slice("opencode:".length) : null;
  const valores = [...new Set([...(c?.opencode ?? []), ...(delOpencode ? [delOpencode] : [])])];
  const planGo = !!c?.opencodePlan;
  // Gratis primero y, con el plan Go prendido, los de Go enseguida; el resto de Zen / proveedores propios al final.
  const ordenOc = (v: string) => (esGratisOpencode(v) ? 0 : planGo && esGoOpencode(v) ? 1 : 2);
  const opencodeTodos = [...valores].sort((a, b) => ordenOc(a) - ordenOc(b)).map((v) => opencode(v, c?.opencodeEfforts?.[v] ?? [], planGo));
  const base = c?.claudeModelos?.length ? claudeDeCuenta(BASE, c.claudeModelos) : BASE.filter((m) => !m.soloCuenta).map((m) => ({ ...m }));
  const con = c?.conexion;
  // Con `conexion`, todos los proveedores están siempre: lo que falta se rellena con una fila conocida (Google, OpenAI, DeepSeek Harness, OpenCode) o una de relleno (Local).
  const google = c?.gemini ? (c.agyModelos?.length ? agyDeCuenta(c.agyModelos) : GEMINI.map((m) => ({ ...m }))) : con ? GEMINI.map((m) => ({ ...m })) : [];
  const openai = con
    ? OPENAI.map((m) => {
        const efs = c?.codexEfforts?.[m.id.slice("codex:".length)];
        if (!efs?.length) return { ...m };
        const effortDefecto = efs.includes(m.effortDefecto) ? m.effortDefecto : efs.includes("medium") ? "medium" : efs[0]!;
        return { ...m, efforts: [...efs], effortDefecto };
      })
    : [];
  // Grok sólo figura si el main dijo cómo está: conectado, con los modelos de la cuenta; si no, uno para poder conectarlo.
  const grokFilas = con?.grok === undefined ? [] : con.grok && c?.grokModelos?.length ? c.grokModelos.map((m) => grok(m.slug, m.nombre, m.efforts)) : [grok("grok-4.6", "Grok 4.6")];
  const opencodeFilas = opencodeTodos.length || !con ? opencodeTodos : [opencode(c?.sinEntrenar ? "opencode/deepseek-v4.1-flash-free" : "opencode/big-pickle")];
  const dshFilas = dshTodos.length || !con ? dshTodos : DSH.map((m) => ({ ...m }));
  const localesFilas: ModeloDef[] = con && !llama.length && !ollama.length ? [{ id: "local:sin-modelos", clave: "local:sin-modelos", empresa: "local", nombre: "", relleno: "modelo.sinLocalesNombre", desc: "modelo.sinLocales", efforts: [], effortDefecto: "medium" }] : [];
  tabla.length = 0;
  tabla.push(...base, ...llama, ...google, ...openai, ...grokFilas, ...ollama, ...localesFilas, ...[...dshFilas, ...opencodeFilas].filter((m) => !filtrado(m.id, c?.sinEntrenar)));
  for (const m of tabla) {
    const d = m.empresa === "opencode" || m.id.startsWith("dsh:opencode/") ? entrenaDe(m.id) : null;
    if (d === "entrena" || d === "nosabe") Object.assign(m, { datos: d, desc: d === "entrena" ? "modelo.opencodeEntrena" : "modelo.opencodeNoSabe" } satisfies Partial<ModeloDef>);
  }
  if (con) for (const m of tabla) if (con[m.empresa === "ollama" ? "local" : m.empresa] === false) m.sinConectar = true;
  const lider = c?.lider ?? null;
  const [id, nivel] = partirGeminiId(lider?.modelo ?? "");
  const fila = lider ? tabla.find((m) => m.id === id) : undefined;
  if (!lider || !fila) {
    // Nadie eligió: si el de siempre no está conectado, el default (y su marca) pasa al recomendado del primer proveedor que sí.
    const otro = tabla.find((m) => m.rec)?.sinConectar ? recomendadoConectado() : undefined;
    if (otro) {
      for (const m of tabla) delete m.rec;
      otro.rec = true;
    }
    return null;
  }
  const effort = [nivel, lider.effort].find((e): e is string => !!e && fila.efforts.includes(e)) ?? null;
  for (const m of tabla) delete m.rec;
  fila.rec = true;
  if (effort) fila.effortDefecto = effort;
  return { modelo: fila.id, effort };
}

/** El modelo recomendado del primer proveedor conectado, en el orden del menú (Claude, Google, OpenAI, Grok, OpenCode, DeepSeek Harness, locales). */
function recomendadoConectado(): ModeloDef | undefined {
  for (const e of ["anthropic", "google", "openai", "grok", "opencode", "dsh", "local", "ollama"] as const) {
    const filas = tabla.filter((m) => m.empresa === e && !m.sinConectar && !m.relleno && !m.anterior);
    // agy lista los de Google en cualquier orden: manda el nuestro
    const f = e === "google" ? (GEMINI.map((g) => filas.find((m) => m.id === g.id)).find(Boolean) ?? filas[0]) : filas[0];
    if (f) return f;
  }
  return undefined;
}

/** La fila de un modelo por su id exacto (o por la clave dentro del id de un hilo, que puede traer fecha o sufijo). */
/** El ajuste «No usar modelos que entrenan» como lo tiene la tabla de ahora. */
let sinEntrenar = false;

/** ¿Es un modelo que el ajuste sacó de la tabla? El chat que lo usaba lo sigue mostrando como suyo. */
export const noDisponible = (modelo: string | null | undefined): boolean => !!modelo && filtrado(modelo, sinEntrenar);

/** La fila de un modelo sacado por el ajuste: sólo para la caja del chat que lo tiene. */
export function filaNoDisponible(id: string): ModeloDef {
  const m = opencode(id.replace(/^(?:opencode|dsh):/, ""));
  return { ...m, id, clave: id, desc: "modelo.opencodeBloqueado", datos: "entrena", ...(id.startsWith("dsh:") ? { empresa: "dsh" as const } : {}) };
}

export const defDe = (modelo: string | null | undefined): ModeloDef | undefined => {
  if (!modelo) return undefined;
  const base = partirGeminiId(modelo)[0];
  const prefijo = /^(?:ollama|agy|dsh|opencode|codex|grok):/.exec(modelo)?.[0];
  return (
    TABLA.find((m) => m.id === modelo || m.id === base) ??
    porClave(
      TABLA.filter((m) => (prefijo ? m.id.startsWith(prefijo) : !/^(?:ollama|agy|dsh|opencode|codex|grok):/.test(m.id))),
      modelo,
    )
  );
};

/**
 * Entre las filas cuyo `clave` está dentro del id de un hilo, la más específica (la clave más larga). Una clave de id entero
 * (`claude-opus-5`) no vale si sigue un número de versión (`claude-opus-5-5`: ése es otro modelo); una fecha (`-20250805`) sí.
 */
export function porClave<T extends { clave: string }>(filas: readonly T[], modelo: string): T | undefined {
  const dentro = (clave: string) => {
    const i = modelo.indexOf(clave);
    return i >= 0 && !(clave.startsWith("claude-") && /^-\d{1,2}(?!\d)/.test(modelo.slice(i + clave.length)));
  };
  return filas.filter((m) => dentro(m.clave)).reduce<T | undefined>((mejor, m) => (!mejor || m.clave.length > mejor.clave.length ? m : mejor), undefined);
}

export const esLocal = (modelo: string | null | undefined) => defDe(modelo)?.local === true;

/** ¿Un líder con este modelo corre por `agy` (`gemini-*` o `agy:*`)? */
export const esAgy = (modelo: string | null | undefined): boolean =>
  defDe(modelo)?.empresa === "google" || /^(?:gemini-|agy:)/.test(modelo ?? "");

/** ¿Un líder con este modelo corre por DeepSeek Harness (`dsh:<proveedor>/<modelo>`)? */
export const esDsh = (modelo: string | null | undefined): boolean => /^dsh:/.test(modelo ?? "");

/** ¿Un líder con este modelo corre por el programa `opencode` (`opencode:<proveedor>/<modelo>`)? */
export const esOpencode = (modelo: string | null | undefined): boolean => /^opencode:/.test(modelo ?? "");

/** ¿Un líder con este modelo corre por `codex` (ChatGPT, `codex:<modelo>`)? */
export const esCodex = (modelo: string | null | undefined): boolean => /^codex:/.test(modelo ?? "");

/** ¿Un líder con este modelo corre por `grok` (`grok:<modelo>`)? */
export const esGrok = (modelo: string | null | undefined): boolean => /^grok:/.test(modelo ?? "");

/**
 * El motor de un líder: un líder no cambia de uno a otro en la misma sesión (otro proceso, otro transcript); dentro del mismo sí.
 * Claude y Ollama son el mismo `claude`.
 */
export const familiaDe = (modelo: string | null | undefined): "claude" | "agy" | "dsh" | "opencode" | "codex" | "grok" => (esGrok(modelo) ? "grok" : esCodex(modelo) ? "codex" : esOpencode(modelo) ? "opencode" : esDsh(modelo) ? "dsh" : esAgy(modelo) ? "agy" : "claude");

/**
 * El motor que corre un modelo, para decirlo en la caja ("arranca una sesión nueva de Gemini (agy)"). Nombres propios: no se traducen.
 * Un modelo de Ollama corre por su endpoint (el mismo `claude` contra otro destino), pero es lo que la persona reconoce.
 */
export const motorNombre = (modelo: string | null | undefined): string =>
  esGrok(modelo) ? "Grok" : esCodex(modelo) ? "ChatGPT (codex)" : esOpencode(modelo) ? "OpenCode" : esDsh(modelo) ? "DeepSeek Harness" : esAgy(modelo) ? "Gemini (agy)" : /^ollama:/.test(modelo ?? "") ? "Ollama" : "Claude Code";

/** ¿Un líder con este modelo no puede delegar con `pa`? Los locales de GPU y Ollama. */
export const sinWorkers = (modelo: string | null | undefined) => {
  const d = defDe(modelo);
  return d?.local === true || d?.sinWorkers === true;
};

/** Los niveles de un modelo; uno que la tabla no conoce tiene los de Claude (salvo uno de OpenCode o dsh: no los inventa, no tiene). */
export const effortsDe = (modelo: string | null | undefined): readonly string[] =>
  defDe(modelo)?.efforts ?? (esOpencode(modelo) || esDsh(modelo) ? [] : esGrok(modelo) ? EFFORTS_GROK : esCodex(modelo) ? EFFORTS_CODEX : esAgy(modelo) ? EFFORTS_GEMINI : EFFORTS_CLAUDE);

/** El esfuerzo de ese modelo si existe en su lista, si no `null`. */
export const effortDeModelo = (modelo: string | null | undefined, e: string | null | undefined): string | null =>
  e && effortsDe(modelo).includes(e) ? e : null;

/**
 * El esfuerzo de un modelo: el último que el usuario eligió para él (si todavía es un nivel suyo) o el de la tabla.
 * Un modelo que la tabla no conoce usa `high`.
 */
export const effortPara = (modelo: string, prefs: Record<string, string>): string =>
  effortDeModelo(modelo, prefs[modelo]) ?? defDe(modelo)?.effortDefecto ?? "high";

/**
 * Al cambiar de modelo: el esfuerzo que le toca a ese modelo, que siempre es un nivel suyo (el último que el usuario eligió para él, o
 * el de la tabla). Se recuerda por modelo (Opus vuelve a `high` aunque Sonnet quedó en `medium`); el `actual` sólo sirve para
 * que el resultado, si el modelo nuevo no lo tiene, no lo arrastre: nunca queda un nivel que el modelo no existe (`off` en Claude, `high`/`max` en un local).
 */
export const reajustarEffort = (modelo: string, _actual: string | null | undefined, prefs: Record<string, string>): string => effortPara(modelo, prefs);
