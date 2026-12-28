// Qué skills carga un worker de Claude: sólo las que su `--tipo` usa. La lista entera (nombre y descripción de cada skill instalada)
// viaja en el primer pedido y se relee en todos los turnos. Se decide acá y se aplica sobre el `--settings` ya armado (`ajustarSkills`):
// - sin preset, `frontend` y `diseno` llevan las de diseño: las del preset de fábrica, las que nombra el CLAUDE.md de la persona (sus
//   reglas pueden exigirlas) y las que dicen ser de interfaz en su nombre o su descripción. Los demás tipos, ninguna;
// - una skill nombrada en el pedido va siempre, en cualquier tipo (y queda anotada en el `.hilo`: al retomar se carga igual);
// - un preset pedido manda (`presets.json`). Lo apagado en Trama (`apagados.json`) sigue apagado; las del repo no se tocan.
// Cómo se apaga (docs de Claude Code): `skillOverrides: "off"` para las propias, las sincronizadas de claude.ai y las incluidas;
// a las de un plugin no les llega, así que se apaga el plugin entero (`enabledPlugins`) si no aporta ninguna y no trae hooks ni LSP.
// `syncClaudeAiSkills: false` NO se usa: manda las ya bajadas a la papelera. Sin reloj ni orden de disco: la misma corrida da lo mismo.
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync } from "node:fs";
import path from "node:path";
import { leerApagadosTrama } from "../../apagados.ts";
import { archivoPresets, leerPresets } from "../../presets.ts";
import { type PresetSkills, presetsFabrica, resolverPreset, skillsFueraPorModo } from "../../presets-tipos.ts";
import { configTrama } from "../../rutas.ts";
import { nombreBien, PREFIJO_CLAUDEAI } from "../../skills-nombres.ts";
import type { Pa } from "./entorno.ts";
import { Modelos } from "./modelos.ts";

/**
 * Una skill (o un `/comando` propio, que se lista igual). `clave`: el nombre de su carpeta, con el que se prende y se apaga. `alias`: el
 * `name:` de su SKILL.md si es otro (`taste-skill` se llama `design-taste-frontend`). `plugin`: el id de `enabledPlugins` del que viene.
 */
export type SkillInstalada = { clave: string; descripcion: string; alias?: string; plugin?: string; proyecto?: true };
/** Un plugin habilitado. `solo`: no trae nada más que skills y comandos (apagarlo no le saca un hook ni un LSP a nadie). */
export type PluginInstalado = { id: string; solo: boolean };
export type InventarioSkills = { skills: SkillInstalada[]; plugins: PluginInstalado[] };

/** Lo que hace falta de la corrida. `skills`: las que ya venían nombradas en la corrida que se retoma (`skills=` del `.hilo`). */
export type CorridaSkills = { tipo?: string; preset?: string; leer?: boolean; tareaJefe?: string; tarea?: string; rutaTrabajo?: string; skills?: string[] };

/**
 * Las skills que trae Claude Code y un worker no usa (en 30 días de corridas, ninguna). No están en el disco: se listan acá. Una nueva que
 * falte sólo pesa de más. Quedan afuera de la lista las de diseño (`INCLUIDAS_DISENO`).
 */
export const INCLUIDAS_SIN_USO: readonly string[] = [
  "artifact-capabilities", "artifact-diagramming", "batch", "claude-api", "claude-approvals", "claude-in-chrome", "code-review", "debug",
  "design-sync", "eval-builder", "fewer-permission-prompts", "init", "keybindings-help", "loop", "plugin-authoring", "run",
  "run-skill-generator", "schedule", "security-review", "ship", "simplify", "slides", "steward", "update-config", "verify", "whiteboard",
  "workflow-authoring",
];
export const INCLUIDAS_DISENO: readonly string[] = ["dataviz", "design", "motion"];

const DE_DISENO = /\b(?:ui|ux|css|wcag|front-?end|interfaces?|interfaz|layout|animations?|animaci[oó]n|typography|tipograf[ií]a|dise[ñn]o|design)\b/i;
/** Cuánto de la descripción se mira: el comienzo dice qué es; más adelante, cualquiera nombra una interfaz de paso. */
const DESCRIPCION_MIRADA = 200;

const orden = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const corto = (clave: string) => clave.slice(clave.lastIndexOf(":") + 1);
const objeto = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

const leerJson = (f: string): Record<string, unknown> => {
  try {
    return objeto(JSON.parse(readFileSync(f, "utf8")));
  } catch {
    return {};
  }
};

const nombresEn = (dir: string): string[] => {
  try {
    return readdirSync(dir).sort(orden);
  } catch {
    return [];
  }
};

const frontmatter = (texto: string) => /^---\r?\n([\s\S]*?)(?:\r?\n---|$)/.exec(texto)?.[1] ?? "";

/** El `name:` del frontmatter; "" si no tiene o no puede ser el de una skill. */
export function nombreDe(texto: string): string {
  const n = /^name:[ \t]*(["']?)([^\r\n]*?)\1[ \t]*(?:#.*)?\r?$/m.exec(frontmatter(texto))?.[2] ?? "";
  return nombreBien(n) ? n : "";
}

/** La `description` del frontmatter (en una línea o plegada con `>-`); "" si no tiene. */
export function descripcionDe(texto: string): string {
  const m = /^description:[ \t]*(.*(?:\r?\n[ \t]+.*)*)/m.exec(frontmatter(texto));
  return m ? m[1]!.replace(/^[>|][+-]?\s*/, "").replace(/\s+/g, " ").replace(/^["']/, "").trim() : "";
}

/** El comienzo de un archivo (una skill puede ser larga y sólo interesa su frontmatter). */
function comienzo(f: string): string {
  let fd: number | null = null;
  try {
    fd = openSync(f, "r");
    const b = Buffer.alloc(4096);
    return b.toString("utf8", 0, readSync(fd, b, 0, b.length, 0));
  } catch {
    return "";
  } finally {
    if (fd !== null) closeSync(fd);
  }
}

/** La skill de una carpeta: `n` es su nombre y `prefijo` el del plugin o la cuenta de los que viene. */
function deArchivo(f: string, prefijo: string, n: string, extra: Partial<SkillInstalada> = {}): SkillInstalada {
  const texto = comienzo(f);
  const alias = nombreDe(texto);
  return { clave: prefijo + n, descripcion: descripcionDe(texto), ...(alias && alias !== n ? { alias: prefijo + alias } : {}), ...extra };
}

/** Las skills de `<dir>/skills` y los comandos de `<dir>/commands` (una subcarpeta va con `:`, como los lista Claude Code). */
function deCarpeta(dir: string, prefijo: string, extra: Partial<SkillInstalada> = {}): SkillInstalada[] {
  const r: SkillInstalada[] = [];
  for (const n of nombresEn(path.join(dir, "skills"))) {
    const f = path.join(dir, "skills", n, "SKILL.md");
    if (existsSync(f)) r.push(deArchivo(f, prefijo, n, extra));
  }
  const comandos = (sub: string, pre: string, hondo: number) => {
    for (const n of nombresEn(sub)) {
      if (n.endsWith(".md")) r.push({ clave: pre + n.slice(0, -3), descripcion: descripcionDe(comienzo(path.join(sub, n))), ...extra });
      else if (hondo > 0 && !n.includes(".")) comandos(path.join(sub, n), `${pre}${n}:`, hondo - 1);
    }
  };
  comandos(path.join(dir, "commands"), prefijo, 3);
  return r;
}

/** Lo que un plugin puede traer además de skills: con algo de esto no se apaga. */
const MAS_EN_MANIFIESTO = ["hooks", "lspServers", "outputStyles", "monitors"];
const MAS_EN_DISCO = ["hooks", ".lsp.json", "output-styles", "monitors", "mods"];

function dePlugin(dir: string, id: (nombre: string) => string, porDefecto: string): { plugin: PluginInstalado; skills: SkillInstalada[] } {
  const manifiesto = leerJson(path.join(dir, ".claude-plugin", "plugin.json"));
  const nombre = typeof manifiesto.name === "string" && manifiesto.name ? manifiesto.name : porDefecto;
  const solo = !MAS_EN_MANIFIESTO.some((k) => manifiesto[k] !== undefined) && !MAS_EN_DISCO.some((x) => existsSync(path.join(dir, x)));
  const plugin = { id: id(nombre), solo };
  return { plugin, skills: deCarpeta(dir, `${nombre}:`, { plugin: plugin.id }) };
}

/** Lo que Claude Code listaría en esta máquina: lo propio, lo sincronizado de claude.ai, los plugins habilitados y lo del repo. */
export function inventarioSkills(claude: string, repo?: string): InventarioSkills {
  const skills = deCarpeta(claude, "");
  const plugins: PluginInstalado[] = [];
  const sumar = (x: { plugin: PluginInstalado; skills: SkillInstalada[] }) => {
    if (plugins.some((p) => p.id === x.plugin.id)) return;
    plugins.push(x.plugin);
    skills.push(...x.skills);
  };
  const sincronizadas = path.join(claude, "skills", "synced");
  for (const cuenta of nombresEn(sincronizadas)) {
    for (const n of nombresEn(path.join(sincronizadas, cuenta))) {
      const f = path.join(sincronizadas, cuenta, n, "SKILL.md");
      if (existsSync(f)) skills.push(deArchivo(f, PREFIJO_CLAUDEAI, n));
    }
  }
  const habilitados = objeto(leerJson(path.join(claude, "settings.json")).enabledPlugins);
  const instalados = objeto(leerJson(path.join(claude, "plugins", "installed_plugins.json")).plugins);
  for (const id of Object.keys(instalados).sort(orden)) {
    if (habilitados[id] !== true) continue;
    for (const inst of Array.isArray(instalados[id]) ? (instalados[id] as unknown[]) : []) {
      const dir = objeto(inst).installPath;
      if (typeof dir === "string" && dir) sumar(dePlugin(dir, () => id, id.split("@")[0]!));
    }
  }
  const bajados = path.join(claude, "plugins", "synced");
  for (const cuenta of nombresEn(bajados)) {
    for (const n of nombresEn(path.join(bajados, cuenta))) {
      const dir = path.join(bajados, cuenta, n);
      if (!existsSync(path.join(dir, ".claude-plugin", "plugin.json"))) continue;
      const x = dePlugin(dir, (nombre) => `${nombre}@synced`, n);
      if (habilitados[x.plugin.id] !== false) sumar(x);
    }
  }
  if (repo && path.resolve(repo, ".claude") !== path.resolve(claude)) skills.push(...deCarpeta(path.join(repo, ".claude"), "", { proyecto: true }));
  return { skills, plugins };
}

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** ¿El texto nombra esa skill? Un nombre compuesto (`ui-ux-pro-max`) alcanza solo; uno de una palabra (`run`, `docs`) tiene que ir como skill. */
function nombra(texto: string, n: string): boolean {
  const e = literal(n);
  if (/[-:]/.test(n) && new RegExp(`(?<![\\w:-])${e}(?![\\w:-])`).test(texto)) return true;
  return (
    new RegExp(`(?:^|[\\s\`"'(«])/${e}(?=$|[\\s\`"')».,;:])`, "m").test(texto) ||
    new RegExp(`\\bskills?[/\\\\]${e}(?![\\w-])`).test(texto) ||
    new RegExp(`\\bskills?\\s+${e}(?![\\w-])`, "i").test(texto) ||
    new RegExp(`\\bskills?\\b[^.\\n]{0,60}[\`"'«]${e}[\`"'»]`, "i").test(texto) ||
    new RegExp(`[\`"'«]${e}[\`"'»]\\s+skill\\b`, "i").test(texto)
  );
}

/** Las claves que nombra un texto, ordenadas. Si varias comparten el nombre corto, la que se llama justo así tapa a las demás. */
export function skillsNombradas(texto: string, claves: readonly string[]): string[] {
  if (!texto) return [];
  const todas = new Set(claves);
  return [...todas].filter((c) => nombra(texto, c) || (c !== corto(c) && !todas.has(corto(c)) && nombra(texto, corto(c)))).sort(orden);
}

/** Lo mismo sobre lo instalado: también por el `name:` del SKILL.md, y siempre devuelve la clave (la carpeta). */
export function instaladasNombradas(texto: string, skills: readonly SkillInstalada[], otras: readonly string[] = []): string[] {
  const claves = [...skills.map((s) => s.clave), ...otras];
  // Si un `name:` es también la carpeta de otra, ese nombre es el de la otra.
  const conAlias = skills.filter((s) => s.alias && !skills.some((o) => o.clave === s.alias));
  const nombradas = new Set(skillsNombradas(texto, [...claves, ...conAlias.map((s) => s.alias!)]));
  return [...new Set([...claves.filter((c) => nombradas.has(c)), ...conAlias.filter((s) => nombradas.has(s.alias!)).map((s) => s.clave)])].sort(orden);
}

/** Las que pide la corrida: las que ya traía el hilo más las que nombra el pedido del jefe. */
export function skillsPedidas(claude: string, c: CorridaSkills, inv?: InventarioSkills): string[] {
  const texto = c.tareaJefe || c.tarea || "";
  // Sin una pista en el texto no hace falta leer el disco.
  const instaladas = () => (inv ?? inventarioSkills(claude, c.rutaTrabajo)).skills;
  const nuevas = /[-:/]|skill/i.test(texto) ? instaladasNombradas(texto, instaladas(), [...INCLUIDAS_SIN_USO, ...INCLUIDAS_DISENO]) : [];
  return [...new Set([...(c.skills ?? []), ...nuevas])].sort(orden);
}

const tipoPlano = (tipo?: string) => tipo?.toLowerCase().replace("diseño", "diseno");
export const tipoDeDiseno = (tipo?: string): boolean => ["frontend", "diseno"].includes(tipoPlano(tipo) ?? "");

/** Las de diseño de esta máquina. `reglas`: el CLAUDE.md de la persona. Una sincronizada o de un plugin que repite una propia no suma. */
export function skillsDeDiseno(inv: InventarioSkills, reglas: string): string[] {
  const propias = new Set(inv.skills.filter((s) => !s.clave.includes(":")).map((s) => s.clave));
  const fabrica = new Set(presetsFabrica().presets.diseno!.skills);
  const enReglas = new Set(instaladasNombradas(reglas, inv.skills));
  return inv.skills
    .filter((s) => !(s.clave.includes(":") && propias.has(corto(s.clave))))
    .filter((s) => fabrica.has(s.clave) || enReglas.has(s.clave) || DE_DISENO.test(`${s.clave.replace(/[-_:]/g, " ")} ${s.descripcion.slice(0, DESCRIPCION_MIRADA)}`))
    .map((s) => s.clave);
}

export type AjusteSkills = { skillOverrides: Record<string, "off">; enabledPlugins: Record<string, false> };

/** El pedazo de settings que deja sólo `conservar` (y, con `diseno`, las incluidas de diseño). Lo del repo no se toca. Siempre en el mismo orden. */
export function dejarSolo(inv: InventarioSkills, conservar: ReadonlySet<string>, diseno = false): AjusteSkills {
  const quedan = new Set(inv.skills.filter((s) => conservar.has(s.clave) && s.plugin).map((s) => s.plugin!));
  const delRepo = new Set(inv.skills.filter((s) => s.proyecto).map((s) => s.clave));
  const fuera = [...inv.skills.filter((s) => !s.plugin && !s.proyecto).map((s) => s.clave), ...INCLUIDAS_SIN_USO, ...(diseno ? [] : INCLUIDAS_DISENO)].filter((n) => !conservar.has(n) && !delRepo.has(n));
  return {
    skillOverrides: Object.fromEntries([...new Set(fuera)].sort(orden).map((n) => [n, "off" as const])),
    enabledPlugins: Object.fromEntries(inv.plugins.filter((p) => p.solo && !quedan.has(p.id)).map((p) => p.id).sort(orden).map((id) => [id, false as const])),
  };
}

const mismoPreset = (a: PresetSkills, b: PresetSkills) => a.modo === b.modo && [...a.skills].sort(orden).join("\n") === [...b.skills].sort(orden).join("\n");

/** El CLAUDE.md global de la persona: sólo se mira qué skills nombra. */
function reglasDe(claude: string): string {
  try {
    return readFileSync(path.join(claude, "CLAUDE.md"), "utf8");
  } catch {
    return "";
  }
}

/** Las que este worker no carga por la forma de repartir elegida; con un preset pedido manda el preset, y lo nombrado va igual. */
export function fueraPorModo(pa: Pa, preset: string | undefined, pedidas: readonly string[]): string[] {
  if (preset) return [];
  const modo = new Modelos(pa.env, { out: () => {}, err: () => {} }, pa.home, pa.plat).modoOrq();
  return skillsFueraPorModo(modo).filter((n) => !pedidas.includes(n));
}

/** El `--settings` del worker con sus skills recortadas. Si el worker no carga ninguna (`usa` en false) queda como estaba. */
export function ajustarSkills(pa: Pa, claude: string, c: CorridaSkills, usa: boolean, settings: string): string {
  if (!usa) return settings;
  const dir = configTrama(pa.env, pa.home, pa.plat);
  const inv = inventarioSkills(claude, c.rutaTrabajo);
  const pedidas = skillsPedidas(claude, c, inv);
  const diseno = tipoDeDiseno(c.tipo);
  const fabrica = presetsFabrica().presets.diseno!;
  const res = c.preset || (diseno && existsSync(archivoPresets(dir))) ? resolverPreset(leerPresets(dir), { preset: c.preset, tipo: tipoPlano(c.tipo), leer: c.leer }) : null;
  /** Lo único que queda; null: no se recorta (un preset que no es `solo`, o que no existe). */
  let conservar: Set<string> | null = null;
  if (!c.preset && diseno && (!res || mismoPreset(res.preset, fabrica))) conservar = new Set([...skillsDeDiseno(inv, reglasDe(claude)), ...pedidas]);
  else if (res?.preset.modo === "solo") conservar = new Set([...res.preset.skills, ...pedidas]);
  else if (!res && !c.preset) conservar = new Set(pedidas);

  const s = objeto(JSON.parse(settings));
  const globales = new Set(leerApagadosTrama(dir).skills);
  const overrides: Record<string, unknown> = { ...objeto(s.skillOverrides) };
  for (const n of conservar ?? pedidas) if (!globales.has(n)) delete overrides[n];
  if (conservar) {
    const a = dejarSolo(inv, conservar, diseno);
    Object.assign(overrides, a.skillOverrides);
    s.enabledPlugins = { ...a.enabledPlugins, ...objeto(s.enabledPlugins) };
  }
  for (const n of fueraPorModo(pa, c.preset, pedidas)) overrides[n] = "off";
  if (Object.keys(overrides).length) s.skillOverrides = overrides;
  else delete s.skillOverrides;
  return JSON.stringify(s);
}
