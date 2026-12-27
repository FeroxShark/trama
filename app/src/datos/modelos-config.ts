// Los modelos que agrega `~/.config/trama/modelos.json` (Gemini, Ollama, el líder por defecto): el main los lee y manda sólo lo que
// se muestra (ids y nombres; la url de un Ollama no sale del main). Se pide una vez, antes de pintar (src/main.tsx). Sin el archivo,
// sin puente o con una respuesta rara: nada cambia y la tabla es la de siempre.
import { main } from "../puente";
import { MODO } from "../modo";
import { LLAMA_FIJOS } from "./fixtures";
import { EFFORTS_GROK, EMPRESAS, type ConfigModelos, type Empresa, type ModeloClaudeCuenta } from "../hilo/modelos";

/** Lo que mandó el main, validado: lo que no se entiende no entra. */
export function configValida(x: unknown): ConfigModelos | null {
  const o = x as { version?: unknown; gemini?: unknown; dsh?: unknown; opencode?: unknown; opencodeEfforts?: unknown; opencodePlan?: unknown; agyModelos?: unknown; claudeModelos?: unknown; codexEfforts?: unknown; grokModelos?: unknown; conexion?: unknown; locales?: unknown; llama?: unknown; lider?: unknown; sinEntrenar?: unknown } | null;
  if (!o || typeof o !== "object" || o.version !== 1) return null;
  const locales = (Array.isArray(o.locales) ? o.locales : [])
    .filter((l): l is { id: string; nombre: string; modelo?: unknown } => !!l && typeof l.id === "string" && l.id.startsWith("ollama:") && typeof l.nombre === "string")
    .map((l) => ({ id: l.id, nombre: l.nombre, ...(typeof l.modelo === "string" && l.modelo ? { modelo: l.modelo } : {}) }));
  const llama = (Array.isArray(o.llama) ? o.llama : [])
    .filter((l): l is { id: string; nombre: string; empresa: string } => !!l && typeof l.id === "string" && typeof l.nombre === "string" && typeof l.empresa === "string")
    .map((l) => ({ id: l.id, nombre: l.nombre, empresa: l.empresa }));
  const opencode = (Array.isArray(o.opencode) ? o.opencode : []).filter((m): m is string => typeof m === "string" && /^[A-Za-z0-9][\w.-]*\/\S+$/.test(m));
  // Niveles de esfuerzo por modelo de opencode (`opencode/xxx` → ["low", …]); sólo los de modelos listados y con nombres sanos.
  const opencodeEfforts: Record<string, string[]> = {};
  if (o.opencodeEfforts && typeof o.opencodeEfforts === "object" && !Array.isArray(o.opencodeEfforts))
    for (const [m, v] of Object.entries(o.opencodeEfforts as Record<string, unknown>)) {
      const niveles = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[A-Za-z][\w-]{0,23}$/.test(x)) : [];
      if (opencode.includes(m) && niveles.length) opencodeEfforts[m] = niveles;
    }
  // El plan de OpenCode Go sólo cuenta si es uno de los dos pagos; cualquier otra cosa es «apagado».
  const opencodePlan = o.opencodePlan === "go" || o.opencodePlan === "go-plus" ? o.opencodePlan : null;
  // Los modelos que ofrece el agy de esta cuenta (ids de pa); sin lista, el selector muestra los de siempre.
  const agyModelos = (Array.isArray(o.agyModelos) ? o.agyModelos : [])
    .filter((m): m is { id: string; nombre: string } => !!m && typeof m.id === "string" && /^(?:agy:)?[a-z0-9][\w.-]{0,80}$/i.test(m.id) && typeof m.nombre === "string")
    .map((m) => ({ id: m.id, nombre: m.nombre.slice(0, 80) }));
  // Los modelos de Claude que ofrece la cuenta (catálogo del `claude`); sin lista, la tabla de siempre.
  const claudeModelos = (Array.isArray(o.claudeModelos) ? o.claudeModelos : [])
    .filter((m): m is ModeloClaudeCuenta => !!m && typeof m.id === "string" && /^claude-[a-z0-9][\w.-]{0,60}$/i.test(m.id) && typeof m.nombre === "string" && Array.isArray(m.efforts))
    .map((m) => ({ id: m.id, nombre: m.nombre.slice(0, 60), principal: m.principal === true, efforts: m.efforts.filter((e): e is string => typeof e === "string" && /^[a-z]{2,10}$/.test(e)), familia: typeof m.familia === "string" ? m.familia : "" }));
  // Niveles de esfuerzo completos por modelo de Codex (catálogo de `~/.codex/models_cache.json`).
  const codexEfforts: Record<string, string[]> = {};
  if (o.codexEfforts && typeof o.codexEfforts === "object" && !Array.isArray(o.codexEfforts))
    for (const [m, v] of Object.entries(o.codexEfforts as Record<string, unknown>)) {
      const niveles = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[a-z][\w-]{0,23}$/i.test(x)) : [];
      if (/^[a-z0-9][\w.-]{0,80}$/i.test(m) && niveles.length) codexEfforts[m] = niveles;
    }
  // Los modelos de Grok de esta cuenta; los de otras compañías no son `grok-*` y no entran.
  const grokModelos = (Array.isArray(o.grokModelos) ? o.grokModelos : [])
    .filter((m): m is { slug: string; nombre: string; efforts: unknown[] } => !!m && typeof m.slug === "string" && /^grok-[a-z0-9][\w.-]{0,60}$/.test(m.slug) && typeof m.nombre === "string" && Array.isArray(m.efforts))
    .map((m) => ({ slug: m.slug, nombre: m.nombre.slice(0, 60), efforts: EFFORTS_GROK.filter((e) => m.efforts.includes(e)) as string[] }));
  // Qué proveedores están conectados; sólo los booleanos de empresas que conocemos. Sin la clave, el selector es el de antes.
  const conexion: Partial<Record<Empresa, boolean>> = {};
  if (o.conexion && typeof o.conexion === "object" && !Array.isArray(o.conexion))
    for (const e of Object.keys(EMPRESAS) as Empresa[]) {
      const v = (o.conexion as Record<string, unknown>)[e];
      if (typeof v === "boolean") conexion[e] = v;
    }
  const l = o.lider as { modelo?: unknown; effort?: unknown } | null;
  const lider = l && typeof l.modelo === "string" ? { modelo: l.modelo, effort: typeof l.effort === "string" ? l.effort : null } : null;
  return {
    ...(o.sinEntrenar === true ? { sinEntrenar: true } : {}), gemini: o.gemini === true, ...(Object.keys(conexion).length ? { conexion } : {}), ...(agyModelos.length ? { agyModelos } : {}), ...(claudeModelos.length ? { claudeModelos } : {}), ...(Object.keys(codexEfforts).length ? { codexEfforts } : {}), ...(grokModelos.length ? { grokModelos } : {}), ...(o.dsh === true ? { dsh: true } : {}), ...(opencode.length ? { opencode } : {}), ...(Object.keys(opencodeEfforts).length ? { opencodeEfforts } : {}), ...(opencode.length && opencodePlan ? { opencodePlan } : {}), locales, llama, lider };
}

/** Pide la configuración al main; si tarda más de `tope` ms (el motor reconectando) se sigue sin ella. */
export async function pedirModelos(tope = 1500): Promise<ConfigModelos | null> {
  // Con fixtures (capturas, bench, navegador sin main) los locales son los de muestra: el archivo del usuario no entra.
  if (MODO.fixtures) {
    // `modelo` con `sin-cupo`: las cinco columnas a la vista (Google con modelos agotados, OpenCode gratis agotado) para ver el cupo de cada uno.
    // `lider-avisos` con `seguir-con*`: también Grok conectado y ChatGPT con sesión (y sin plan), como los ve «Seguir con otro modelo».
    const seguir = MODO.captura === "lider-avisos" && !!MODO.variante?.startsWith("seguir-con");
    const todas = seguir || (MODO.captura === "modelo" && MODO.variante === "sin-cupo");
    return {
      gemini: (MODO.captura === "lider-comandos" && MODO.variante === "agy") || MODO.captura === "lider-cambio-motor" || MODO.captura === "lider-revision-sin-sesion" || (MODO.captura === "lider-cierre" && !!MODO.variante?.startsWith("google-")) || todas,
      // `lider-cambio-motor`: todos los motores a la vista (el selector de una conversación que ya empezó muestra todas las columnas).
      ...(MODO.variante === "dsh-menu" || MODO.captura === "lider-cambio-motor" || todas ? { dsh: true } : {}),
      ...(MODO.captura === "lider-cambio-motor" || todas ? { opencode: ["opencode/big-pickle"] } : {}),
      locales: MODO.variante === "dsh-menu" || MODO.captura === "lider-cambio-motor" || todas ? [{ id: "ollama:qwen3-coder:30b", nombre: "Qwen3 Coder 30B", modelo: "qwen3-coder:30b" }] : [],
      llama: LLAMA_FIJOS,
      lider: null,
      // `modelo`: todos los proveedores a la vista, con OpenAI sin conectar para ver «Sin conectar» y «Conectar».
      // `lider-nuevo` con `sin-conectar` | `solo-chatgpt`: con qué arranca un chat nuevo sin Claude conectado.
      ...(MODO.captura === "lider-nuevo" && (MODO.variante === "sin-conectar" || MODO.variante === "solo-chatgpt")
        ? { llama: [], conexion: { anthropic: false, google: false, openai: MODO.variante === "solo-chatgpt", opencode: false, dsh: false, local: false } }
        : {}),
      // `HILOS_VARIANTE=grok`: Grok conectado, con sus modelos; sin ella, en `modelo`, está sin conectar.
      ...(MODO.variante === "grok" || seguir ? { grokModelos: ["4.6", "4.5"].map((v) => ({ slug: `grok-${v}`, nombre: `Grok ${v}`, efforts: [...EFFORTS_GROK] })), conexion: { grok: true } } : {}),
      ...(seguir ? { conexion: { anthropic: true, google: true, openai: true, grok: true, opencode: true, dsh: false, local: true } } : {}),
      ...(MODO.captura === "modelo" ? { conexion: { anthropic: true, google: true, openai: false, grok: MODO.variante === "grok", opencode: true, dsh: true, local: true } } : {}),
    };
  }
  const m = main?.modelos;
  if (!m) return null;
  const espera = new Promise<null>((ok) => setTimeout(() => ok(null), tope));
  return Promise.race([m.config().then(configValida, () => null), espera]);
}
