// Los subagentes que una sesión de Claude Code lanza con su herramienta Agent (en segundo plano o no).
// `pa` no sabe de ellos: cada uno escribe su transcript en
// `~/.claude/projects/<cwd>/<session_id>/subagents/agent-<id>.jsonl` (+ `.meta.json` con la descripción) y
// eso se mira con inotify: sin polling, y sin leer la conversación del líder. De ahí salen **sólo** lo que se
// muestra: descripción, modelo, estado, cuándo arrancó, la última herramienta o frase, los tokens y su informe.
// Estado: el último mensaje del subagente decide (cerró su turno → terminado; error de la API → error; si no,
// corriendo). Sólo se siguen sesiones con proceso vivo (`sincronizar`): una sin proceso no tiene a nadie corriendo.
// Sin Electron ni imports locales salvo mirar.ts: lo prueba `tests/subagentes.test.ts`.
import { open, readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { mirarCarpeta, type Mirada } from "./mirar.ts";
import { silencio } from "./log.ts";

export type EstadoSubagente = "corriendo" | "terminado" | "error" | "parado";

export type Subagente = {
  id: string;
  /** La sesión que lo lanzó. */
  sid: string;
  descripcion: string;
  /** Lindo ("Haiku 5.5"); si no se vio todavía, lo que pidió ("haiku") o `null`. */
  modelo: string | null;
  /** El tipo de agente ("general-purpose", "Explore"…), si lo dice. */
  tipo: string | null;
  estado: EstadoSubagente;
  /** Epoch s: su primer mensaje. */
  inicio: number;
  /** Epoch s del último mensaje (de ahí sale cuándo terminó). */
  ultimo_en: number;
  /** Lo último que hizo, una línea: "Bash: sleep 20" o el principio de lo que dijo. */
  ultimo: string | null;
  /** Tamaño de la conversación del subagente en su último mensaje (entrada + caché + salida). */
  tokens: number;
  /** Las primeras líneas de su informe, ya terminado. */
  resultado: string | null;
  /** El informe tiene más que `resultado`: se pide entero con `informe`. */
  hay_mas: boolean;
  /** Su último mensaje pidió una herramienta y todavía no volvió el resultado: está esperando, no colgado. */
  en_vuelo?: boolean;
  /** Lo lanzó en segundo plano: el líder puede cerrar su turno y él sigue. Uno en primer plano muere con el turno. */
  segundo_plano?: boolean;
  /** El esfuerzo con que corre ("high", "xhigh"…), o `null` si no se sabe. Sale de la llamada Agent, de su transcript o de su definición. */
  esfuerzo: string | null;
  /** El modelo no lo dijo la llamada, su definición ni su transcript: es el del líder que lo lanzó. */
  modelo_heredado?: boolean;
  /** El esfuerzo no lo dijo la llamada, su definición ni su transcript: es el del líder que lo lanzó. */
  esfuerzo_heredado?: boolean;
  /** El `tool_use_id` de la llamada Agent que lo lanzó (de su meta): une su burbuja en la conversación con su gasto. */
  tool_use_id?: string;
};

/** Lo que una definición de agente (`.claude/agents/<tipo>.md`) fija: su modelo y su esfuerzo, si los pone. */
export type Definicion = { modelo?: string | null; esfuerzo?: string | null };

/** Lo que tenía el líder cuando lanzó al subagente: su modelo y su esfuerzo. */
export type Herencia = { modelo: string | null; esfuerzo: string | null };

const LINEAS_RESUMEN = 6;
const CARACTERES_RESUMEN = 700;
/** Tope de lo que se lee de atrás: el final del transcript alcanza para el último mensaje. */
const COLA_BYTES = 1024 * 1024;
const TOPE_INFORME = 200_000;
const DEBOUNCE_MS = 200;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** "claude-haiku-5-5" → "Haiku 5.5"; lo que no reconoce queda como vino. */
export function modeloCorto(m: string): string {
  const x = m.match(/^claude-([a-z]+)-(\d+)-(\d+)/);
  return x ? `${x[1][0].toUpperCase()}${x[1].slice(1)} ${x[2]}.${x[3]}` : m;
}

const unaLinea = (t: string) => t.replace(/\s+/g, " ").trim();

/** Lo que hace una herramienta, en pocas palabras: el comando, el archivo, la búsqueda. */
function detalleHerramienta(nombre: string, input: any): string {
  const i = input && typeof input === "object" ? input : {};
  const v = i.command ?? i.file_path ?? i.path ?? i.pattern ?? i.url ?? i.query ?? i.description ?? i.prompt ?? "";
  const d = unaLinea(String(v)).slice(0, 300);
  return d ? `${nombre}: ${d}` : nombre;
}

type Mensaje = { tipo: "assistant" | "user"; ts: number; msg: any; error: boolean; esfuerzo: string | null; sidechain: boolean };

/** Un esfuerzo ("High" → "high") o `null`: "-", vacío o lo que no es texto no cuentan. */
const esfuerzoLimpio = (v: unknown): string | null => {
  const x = typeof v === "string" ? v.trim().toLowerCase() : "";
  return x && x !== "-" ? x : null;
};

/** Las líneas de mensaje (assistant/user) de un trozo de transcript; ignora lo demás y lo ilegible. */
function mensajesDe(texto: string): Mensaje[] {
  const r: Mensaje[] = [];
  for (const linea of texto.split("\n")) {
    if (!linea.includes('"message":') || linea.length > 300_000) continue;
    let o: any;
    try {
      o = JSON.parse(linea);
    } catch {
      continue;
    }
    if ((o?.type !== "assistant" && o?.type !== "user") || !o.message) continue;
    const ts = Date.parse(o.timestamp);
    r.push({
      tipo: o.type,
      ts: Number.isFinite(ts) ? Math.floor(ts / 1000) : 0,
      msg: o.message,
      error: o.isApiErrorMessage === true,
      esfuerzo: esfuerzoLimpio(o?.effort),
      sidechain: o.isSidechain === true,
    });
  }
  return r;
}

const textoDe = (msg: any): string =>
  typeof msg?.content === "string"
    ? msg.content
    : (Array.isArray(msg?.content) ? msg.content : [])
        .filter((b: any) => b?.type === "text" && typeof b.text === "string")
        .map((b: any) => b.text)
        .join("\n");

function tokensDe(u: any): number {
  if (!u || typeof u !== "object") return 0;
  return [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens, u.output_tokens].reduce<number>((s, x) => s + (typeof x === "number" ? x : 0), 0);
}

/** Primeras líneas de un informe, con tope; `mas` si había más. */
export function resumir(texto: string): { resumen: string; mas: boolean } {
  const lineas = texto.trim().split("\n");
  let r = lineas.slice(0, LINEAS_RESUMEN).join("\n");
  if (r.length > CARACTERES_RESUMEN) r = r.slice(0, CARACTERES_RESUMEN);
  return { resumen: r, mas: r.length < texto.trim().length };
}

/**
 * Lo que dicen el principio y el final del transcript de un subagente (y su meta). `cola`: el final, desde una línea
 * entera; `cabeza`: el principio, que trae el primer mensaje con la hora de arranque.
 */
export function leerSubagente(sid: string, id: string, meta: any, cabeza: string, cola: string, nacio: number, def: Definicion = {}): Subagente {
  const msgs = mensajesDe(cola);
  const primero = mensajesDe(cabeza)[0];
  const ultimoMsg = msgs[msgs.length - 1];
  // El esfuerzo que corrió (el último que dejó su transcript) cuenta antes que la definición, que pudo cambiar después.
  let propio: string | null = null;
  for (const m of msgs) if (m.esfuerzo) propio = m.esfuerzo;
  let ultimoAsistente: Mensaje | undefined;
  for (let i = msgs.length - 1; i >= 0 && !ultimoAsistente; i--) if (msgs[i].tipo === "assistant") ultimoAsistente = msgs[i];
  const inicio = primero?.ts || nacio;

  let estado: EstadoSubagente = "corriendo";
  if (ultimoMsg && ultimoMsg.tipo === "assistant") {
    if (ultimoMsg.error) estado = "error";
    else if (ultimoMsg.msg.stop_reason === "end_turn" || ultimoMsg.msg.stop_reason === "stop_sequence" || ultimoMsg.msg.stop_reason === "max_tokens") estado = "terminado";
  }
  // Al que cortaron le queda el aviso como último mensaje: ya no escribe más (los de un workflow no tienen otra señal).
  if (ultimoMsg?.tipo === "user") {
    const c = ultimoMsg.msg?.content;
    const t = typeof c === "string" ? c : Array.isArray(c) ? String(c.find((b: any) => b?.type === "text")?.text ?? "") : "";
    if (t.startsWith(INTERRUMPIDO)) estado = "parado";
  }
  // `finished` lo escribe Claude Code al cerrar el subagente: si dice que terminó y el final no se pudo leer, terminó.
  if (estado === "corriendo" && meta?.finished === true && !ultimoMsg) estado = "terminado";

  // Lo último que hizo: la herramienta del último mensaje con una, o la frase con la que cerró.
  let ultimo: string | null = null;
  for (let i = msgs.length - 1; i >= 0 && ultimo === null; i--) {
    const m = msgs[i];
    if (m.tipo !== "assistant" || !Array.isArray(m.msg.content)) continue;
    for (let j = m.msg.content.length - 1; j >= 0; j--) {
      const b = m.msg.content[j];
      if (b?.type === "tool_use") {
        ultimo = detalleHerramienta(String(b.name ?? "?"), b.input);
        break;
      }
      if (b?.type === "text" && unaLinea(b.text ?? "")) {
        ultimo = unaLinea(b.text).slice(0, 300);
        break;
      }
    }
  }

  const informe = estado === "terminado" && ultimoAsistente ? textoDe(ultimoAsistente.msg).trim() : "";
  const r = informe ? resumir(informe) : null;
  return {
    id,
    sid,
    descripcion: typeof meta?.description === "string" && meta.description ? meta.description : id,
    // El modelo que dice su último mensaje; si no hay ninguno todavía, el que pidió la llamada o su definición.
    modelo: ultimoAsistente?.msg?.model ? modeloCorto(String(ultimoAsistente.msg.model)) : modeloDePedido(meta, def),
    // Lo de la llamada Agent (su meta, igual a lo que se le pasó) manda; después lo que corrió; después la definición.
    esfuerzo: esfuerzoLimpio(meta?.effort) ?? propio ?? esfuerzoLimpio(def.esfuerzo),
    tipo: typeof meta?.agentType === "string" ? meta.agentType : null,
    estado,
    inicio,
    ultimo_en: ultimoMsg?.ts || inicio,
    ultimo,
    tokens: tokensDe(ultimoAsistente?.msg?.usage),
    resultado: r?.resumen ?? null,
    hay_mas: r?.mas ?? false,
    en_vuelo: estado === "corriendo" && ultimoMsg?.tipo === "assistant" && Array.isArray(ultimoMsg.msg.content) && ultimoMsg.msg.content.some((b: any) => b?.type === "tool_use"),
    segundo_plano: !(typeof meta?.requestShape === "string" && meta.requestShape !== "background"),
    ...(typeof meta?.toolUseId === "string" && meta.toolUseId ? { tool_use_id: meta.toolUseId } : {}),
  };
}

/** El modelo que pidió la llamada (su meta, un alias como "haiku") o, si no, su definición; `null` si nadie dijo nada. */
function modeloDePedido(meta: any, def: Definicion): string | null {
  const pedido = typeof meta?.model === "string" && meta.model.trim() ? meta.model.trim() : null;
  const x = pedido ?? def.modelo ?? null;
  return x ? modeloCorto(x) : null;
}

/** La carpeta de trabajo de la sesión, de la línea de un subagente (`"cwd"`); `null` si no trae. Ahí cuelga `.claude/agents/`. */
export function cwdDe(cabeza: string): string | null {
  const m = cabeza.match(/"cwd":"((?:[^"\\]|\\.)*)"/);
  if (!m) return null;
  try {
    const v = JSON.parse(`"${m[1]}"`);
    return typeof v === "string" && v ? v : null;
  } catch {
    return null;
  }
}

/** Los `clave: valor` de la cabecera `---` de un `.md` de agente (lo que Claude Code lee de su definición). */
export function frontmatterDe(texto: string): Record<string, string> {
  const r: Record<string, string> = {};
  const m = texto.replace(/^\uFEFF/, "").match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return r;
  for (const linea of m[1].split(/\r?\n/)) {
    const x = linea.match(/^([A-Za-z_][\w-]*):\s*(.*?)\s*$/);
    if (x) r[x[1]] = x[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return r;
}

/** Un tipo de agente que se puede usar de nombre de archivo (los de plugin, con `:`, no). */
const TIPO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

/**
 * La definición del agente `tipo`: `<cwd>/.claude/agents/<tipo>.md` o, si no está, la del usuario en `<home>/.claude/agents/`
 * (gana la del proyecto, como en Claude Code). Sólo cuenta lo que fija el modelo y el esfuerzo; `model: inherit` no fija
 * nada (sale del líder). `{}` si no hay ninguna o no se lee.
 */
export async function definicionDe(cwd: string | null, tipo: unknown, home: string = os.homedir()): Promise<Definicion> {
  if (typeof tipo !== "string" || !TIPO.test(tipo)) return {};
  const carpetas = [cwd ? path.join(cwd, ".claude", "agents") : null, path.join(home, ".claude", "agents")];
  for (const carpeta of carpetas) {
    if (!carpeta) continue;
    const texto = await readFile(path.join(carpeta, `${tipo}.md`), "utf8").catch(() => null);
    if (texto === null) continue;
    const fm = frontmatterDe(texto);
    return { modelo: fm.model && fm.model !== "inherit" ? fm.model : null, esfuerzo: esfuerzoLimpio(fm.effort) };
  }
  return {};
}

/**
 * Con qué modelo (ya lindo) y esfuerzo estaba el líder cuando lanzó al subagente (`en`, epoch s): lo último que escribió
 * antes de esa hora en su transcript (`texto`, su final). Lo que no hay antes de `en` en lo leído queda `null`.
 */
export function liderEn(texto: string, en: number): Herencia {
  const r: Herencia = { modelo: null, esfuerzo: null };
  for (const m of mensajesDe(texto)) {
    if (m.tipo !== "assistant" || m.sidechain || !m.ts || m.ts > en) continue;
    const modelo = typeof m.msg?.model === "string" ? m.msg.model : "";
    if (modelo && !modelo.startsWith("<")) r.modelo = modeloCorto(modelo);
    if (m.esfuerzo) r.esfuerzo = m.esfuerzo;
  }
  return r;
}

/** Lo que al subagente le falta (modelo o esfuerzo) lo pone el del líder que lo lanzó, y se marca como heredado. */
export function conHerencia(u: Subagente, lider: Herencia): Subagente {
  const r: Subagente = { ...u };
  if (!r.modelo && lider.modelo) {
    r.modelo = lider.modelo;
    r.modelo_heredado = true;
  }
  if (!r.esfuerzo && lider.esfuerzo) {
    r.esfuerzo = lider.esfuerzo;
    r.esfuerzo_heredado = true;
  }
  return r;
}

/** Los `n` bytes del final de un archivo, empezando en una línea entera. */
async function colaDe(archivo: string, tamano: number, n = COLA_BYTES): Promise<string> {
  const fh = await open(archivo, "r");
  try {
    const desde = Math.max(0, tamano - n);
    const buf = Buffer.alloc(tamano - desde);
    await fh.read(buf, 0, buf.length, desde);
    const t = buf.toString("utf8");
    return desde > 0 ? t.slice(t.indexOf("\n") + 1) : t;
  } finally {
    await fh.close();
  }
}

async function cabezaDe(archivo: string): Promise<string> {
  const fh = await open(archivo, "r");
  try {
    const buf = Buffer.alloc(256 * 1024);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    const t = buf.toString("utf8", 0, bytesRead);
    const i = t.indexOf("\n");
    return i >= 0 ? t.slice(0, i) : t;
  } finally {
    await fh.close();
  }
}

/** Las carpetas donde la herramienta Workflow deja a sus agentes: `subagents/workflows/wf_<id>/`, un nivel más adentro que los demás. */
export async function carpetasDeWorkflow(dir: string): Promise<string[]> {
  const base = path.join(dir, "workflows");
  const es = await readdir(base, { withFileTypes: true }).catch(() => []);
  return es.filter((e) => e.isDirectory() && e.name.startsWith("wf_")).map((e) => path.join(base, e.name));
}

/** El transcript del subagente `id` de `dir` (la carpeta `subagents/`), suelto o de un workflow; `null` si no está. */
export async function rutaDeSubagente(dir: string, id: string): Promise<string | null> {
  if (!ID.test(id)) return null;
  const esta = (c: string) => stat(path.join(c, `agent-${id}.jsonl`)).then((s) => s.isFile(), () => false);
  if (await esta(dir)) return path.join(dir, `agent-${id}.jsonl`);
  for (const c of await carpetasDeWorkflow(dir)) if (await esta(c)) return path.join(c, `agent-${id}.jsonl`);
  return null;
}

/** El avance que anota un workflow en su `journal.jsonl`: cómo terminó cada agente que ya cerró. */
async function diarioDe(carpeta: string): Promise<Map<string, EstadoSubagente>> {
  const r = new Map<string, EstadoSubagente>();
  const texto = await readFile(path.join(carpeta, "journal.jsonl"), "utf8").catch(() => "");
  for (const linea of texto.split("\n")) {
    try {
      const o = JSON.parse(linea);
      if (typeof o?.agentId !== "string") continue;
      if (o.type === "result") r.set(o.agentId, "terminado");
      else if (o.type === "failed" || o.type === "error") r.set(o.agentId, "error");
      // Un agente que se vuelve a lanzar (el workflow retomado) corre de nuevo.
      else if (o.type === "started") r.delete(o.agentId);
    } catch {
      // una línea a medio escribir
    }
  }
  return r;
}

/**
 * Los subagentes de una carpeta `subagents/` (y los de sus workflows), los más nuevos primero. `cache` evita releer lo que no cambió.
 * `leerLider`: el final del transcript del líder, para lo que el subagente no dice (su modelo y su esfuerzo); se lee una vez.
 */
export async function leerCarpeta(dir: string, sid: string, cache?: Map<string, { firma: string; sub: Subagente }>, leerLider?: () => Promise<string>): Promise<Subagente[]> {
  let lider: Promise<string> | null = null;
  const unaVez = leerLider && (() => (lider ??= leerLider()));
  const r = await leerSueltos(dir, sid, cache, unaVez);
  for (const carpeta of await carpetasDeWorkflow(dir)) {
    const agentes = await leerSueltos(carpeta, sid, cache, unaVez);
    const diario = await diarioDe(carpeta);
    for (const u of agentes) {
      // Corren detrás aunque su meta diga «foreground»: que el líder cierre su turno no los para.
      const v: Subagente = { ...u, segundo_plano: true };
      const fin = diario.get(u.id);
      if (fin && v.estado === "corriendo") Object.assign(v, { estado: fin, en_vuelo: false });
      r.push(v);
    }
  }
  return r.sort((a, b) => b.inicio - a.inicio || (a.id < b.id ? -1 : 1));
}

/** Los `agent-<id>.jsonl` que están directamente en `dir`. */
async function leerSueltos(dir: string, sid: string, cache?: Map<string, { firma: string; sub: Subagente }>, leerLider?: () => Promise<string>): Promise<Subagente[]> {
  const nombres = await readdir(dir).catch(() => [] as string[]);
  const r: Subagente[] = [];
  for (const n of nombres) {
    const m = n.match(/^agent-(.+)\.jsonl$/);
    if (!m || !ID.test(m[1])) continue;
    const archivo = path.join(dir, n);
    const s = await stat(archivo).catch(() => null);
    if (!s?.isFile()) continue;
    const metaArchivo = path.join(dir, `agent-${m[1]}.meta.json`);
    const sm = await stat(metaArchivo).catch(() => null);
    const firma = `${s.size}:${s.mtimeMs}:${sm?.mtimeMs ?? 0}`;
    const previo = cache?.get(archivo);
    if (previo && previo.firma === firma) {
      r.push(previo.sub);
      continue;
    }
    try {
      const meta = sm ? JSON.parse(await readFile(metaArchivo, "utf8")) : null;
      const cabeza = await cabezaDe(archivo);
      const def = await definicionDe(cwdDe(cabeza), meta?.agentType);
      let sub = leerSubagente(sid, m[1], meta, cabeza, await colaDe(archivo, s.size), Math.floor(s.birthtimeMs / 1000), def);
      if ((!sub.modelo || !sub.esfuerzo) && leerLider) sub = conHerencia(sub, liderEn(await leerLider(), sub.inicio));
      cache?.set(archivo, { firma, sub });
      r.push(sub);
    } catch (e) {
      silencio("subagentes")(e);
    }
  }
  return r;
}

/** El informe entero de un subagente (el texto con el que cerró), con tope. `null` si no terminó o no se encuentra. */
export async function informeDe(dir: string, id: unknown): Promise<string | null> {
  const archivo = typeof id === "string" ? await rutaDeSubagente(dir, id) : null;
  const s = archivo ? await stat(archivo).catch(() => null) : null;
  if (!archivo || !s) return null;
  const msgs = mensajesDe(await colaDe(archivo, s.size));
  const ultimo = msgs[msgs.length - 1];
  if (!ultimo || ultimo.tipo !== "assistant") return null;
  const t = textoDe(ultimo.msg).trim();
  return t ? t.slice(0, TOPE_INFORME) : null;
}

/**
 * Los cierres que la sesión recibió de sus subagentes (`<task-notification>` en su transcript): id → último estado
 * y cuándo. Un subagente al que cortaron (`killed`, `stopped`) o que falló no escribe un último mensaje propio.
 */
export function avisosDe(texto: string): Map<string, { status: string; ts: number }> {
  const r = new Map<string, { status: string; ts: number }>();
  for (const linea of texto.split("\n")) {
    if (!linea.includes("<task-id>") || linea.length > 300_000) continue;
    const id = linea.match(/<task-id>([A-Za-z0-9._-]+)<\/task-id>/)?.[1];
    const status = linea.match(/<status>([a-z_]+)<\/status>/)?.[1];
    const ts = Date.parse(linea.match(/"timestamp":"([^"]+)"/)?.[1] ?? "");
    if (id && status) r.set(id, { status, ts: Number.isFinite(ts) ? Math.floor(ts / 1000) : 0 });
  }
  return r;
}

/** Lo que el líder escribió al interrumpirlo el usuario: "[Request interrupted by user]" o "… for tool use]". */
const INTERRUMPIDO = "[Request interrupted by user";

/**
 * Cuándo se cortó o cerró el turno del líder (su transcript): `interrupciones` son las veces que lo interrumpieron
 * y `cierre` el último mensaje suyo que terminó el turno. Sirve para saber que un subagente que seguía "corriendo"
 * ya no tiene a quién mandarle su resultado.
 */
export function cortesDe(texto: string): { interrupciones: number[]; cierre: number } {
  const interrupciones: number[] = [];
  let cierre = 0;
  for (const m of mensajesDe(texto)) {
    if (m.tipo === "user") {
      const c = m.msg?.content;
      const t = typeof c === "string" ? c : Array.isArray(c) ? (c.find((b: any) => b?.type === "text" && typeof b.text === "string")?.text ?? "") : "";
      if (t.startsWith(INTERRUMPIDO) && m.ts) interrupciones.push(m.ts);
    } else if (!m.error && m.msg?.stop_reason === "end_turn" && m.ts) cierre = Math.max(cierre, m.ts);
  }
  return { interrupciones, cierre };
}

/** Holgura entre la interrupción del líder y el último mensaje del subagente (puede alcanzar a escribir uno tras la orden). */
const HOLGURA_CORTE_S = 10;

const MAL_CERRADOS = new Set(["failed", "killed", "stopped"]);

export type Subagentes = Record<string, Subagente[]>;

type Opciones = {
  /** Dónde está el transcript de la sesión (su `.jsonl`); de ahí cuelga su carpeta. `null`: no se encontró. */
  transcript: (sid: string) => Promise<string | null>;
  alCambiar: (todos: Subagentes) => void;
};

type Seguida = { sid: string; dir: string; avisos: { firma: string; por: Map<string, { status: string; ts: number }>; cortes: ReturnType<typeof cortesDe> } | null; cache: Map<string, { firma: string; sub: Subagente }>; miradas: Mirada[]; mirando: string; lista: Subagente[] };

export function crearSubagentes(o: Opciones) {
  const seguidas = new Map<string, Seguida>();
  let espera: NodeJS.Timeout | null = null;
  let ultimo = "{}";
  let cerrado = false;

  const hay = (d: string) => stat(d).then((s) => s.isDirectory(), () => false);
  const dirDe = (x: Seguida) => path.join(x.dir, "subagents");

  /**
   * Un subagente que parece correr pero la sesión ya recibió que lo cortaron o falló: error. Y si interrumpieron al
   * líder después de su último mensaje (o, en primer plano, el líder cerró su turno) sin que llegara su resultado: parado.
   */
  async function conAvisos(x: Seguida, lista: Subagente[]): Promise<Subagente[]> {
    if (!lista.some((u) => u.estado === "corriendo")) return lista;
    const archivo = `${x.dir}.jsonl`;
    const s = await stat(archivo).catch(() => null);
    if (!s) return lista;
    const firma = `${s.size}:${s.mtimeMs}`;
    if (x.avisos?.firma !== firma) {
      const cola = await colaDe(archivo, s.size, 2 * COLA_BYTES).catch(() => "");
      x.avisos = { firma, por: avisosDe(cola), cortes: cortesDe(cola) };
    }
    const { por, cortes } = x.avisos;
    return lista.map((u) => {
      if (u.estado !== "corriendo") return u;
      const a = por.get(u.id);
      if (a && MAL_CERRADOS.has(a.status) && a.ts >= u.ultimo_en) return { ...u, estado: "error" as const };
      if (a?.status === "completed") return u;
      const cortado = cortes.interrupciones.some((t) => t + HOLGURA_CORTE_S >= u.ultimo_en && t >= u.inicio);
      const sinPadre = u.segundo_plano === false && cortes.cierre >= u.ultimo_en;
      return cortado || sinPadre ? { ...u, estado: "parado" as const } : u;
    });
  }

  /** Mira lo más cerca que exista: la carpeta de subagentes, la de la sesión o la de proyectos (para ver nacer a la sesión). */
  async function armar(x: Seguida) {
    const sub = await hay(dirDe(x));
    const ses = sub || (await hay(x.dir));
    const nivel = sub ? 2 : ses ? 1 : 0;
    // Pudo dejar de seguirse (o cerrarse todo) mientras se miraba el disco: no se arma un watcher que nadie va a cerrar.
    // Cada carpeta de workflow se mira aparte: lo que se escribe adentro no suena en `subagents/`.
    const adentro = sub ? await carpetasDeWorkflow(dirDe(x)) : [];
    const flujos = sub && (await hay(path.join(dirDe(x), "workflows"))) ? [path.join(dirDe(x), "workflows"), ...adentro] : [];
    if (cerrado || seguidas.get(x.sid) !== x) return;
    const firma = `${nivel}:${flujos.join("|")}`;
    if (firma === x.mirando && x.miradas.length > 0) return;
    for (const m of x.miradas) m.cerrar();
    x.miradas = [];
    x.mirando = firma;
    const objetivo = nivel === 2 ? dirDe(x) : nivel === 1 ? x.dir : path.dirname(x.dir);
    const programar = (_t?: string, nombre?: string | Buffer | null) => {
      // En la carpeta de proyectos suena todo lo que escribe cualquier sesión: sólo importa si nace la de ésta.
      if (nivel === 0 && String(nombre ?? "") !== x.sid) return;
      salir(x);
    };
    for (const carpeta of [objetivo, ...flujos]) {
      const m = mirarCarpeta(carpeta, programar, { donde: "subagentes", alRearmar: () => salir(x) });
      if (m) x.miradas.push(m);
    }
  }

  function salir(_x?: Seguida) {
    if (cerrado) return;
    if (espera) clearTimeout(espera);
    espera = setTimeout(() => void avisar(), DEBOUNCE_MS);
  }

  /** El final del transcript del líder de `x` (su `.jsonl`): de ahí sale con qué modelo y esfuerzo lanzó a cada subagente. Nunca falla: sin nada, `""`. */
  async function liderTexto(x: Seguida): Promise<string> {
    const archivo = `${x.dir}.jsonl`;
    const s = await stat(archivo).catch(() => null);
    return s?.isFile() ? colaDe(archivo, s.size, 2 * COLA_BYTES).catch(() => "") : "";
  }

  /** Lo de ahora de todas las sesiones seguidas: relee lo que cambió y mira dónde estar. */
  async function ahora(): Promise<Subagentes> {
    const todos: Subagentes = {};
    for (const x of [...seguidas.values()]) {
      await armar(x);
      if (seguidas.get(x.sid) !== x) continue;
      x.lista = await conAvisos(x, await leerCarpeta(dirDe(x), x.sid, x.cache, () => liderTexto(x)));
      if (x.lista.length) todos[x.sid] = x.lista;
    }
    return todos;
  }

  async function avisar() {
    espera = null;
    const todos = await ahora();
    const j = JSON.stringify(todos);
    if (j === ultimo || cerrado) return;
    ultimo = j;
    o.alCambiar(todos);
  }

  /** Las llamadas a `sincronizar` van de a una (cada statusline dispara una): dos en paralelo creaban dos `Seguida` para el mismo sid. */
  let cola: Promise<void> = Promise.resolve();

  /** Sigue a estas sesiones (las que tienen proceso) y deja de seguir a las demás. */
  function sincronizar(sids: readonly string[]): Promise<void> {
    const esta = cola.then(() => sincronizarYa(sids));
    cola = esta.catch(() => {});
    return esta;
  }

  async function sincronizarYa(sids: readonly string[]) {
    if (cerrado) return;
    const quiero = new Set(sids.filter((s) => ID.test(s)));
    let cambio = false;
    for (const [sid, x] of seguidas)
      if (!quiero.has(sid)) {
        for (const m of x.miradas) m.cerrar();
        seguidas.delete(sid);
        cambio = true;
      }
    for (const sid of quiero) {
      if (seguidas.has(sid)) continue;
      const t = await o.transcript(sid).catch(() => null);
      if (!t || cerrado) continue;
      seguidas.set(sid, { sid, dir: t.replace(/\.jsonl$/, ""), avisos: null, cache: new Map(), miradas: [], mirando: "", lista: [] });
      cambio = true;
    }
    if (cambio) await avisar();
  }

  /** Lo de ahora de todas las sesiones seguidas (lo pide la ventana al abrir). */
  async function leer(): Promise<Subagentes> {
    if (espera) {
      clearTimeout(espera);
      espera = null;
    }
    const todos = await ahora();
    ultimo = JSON.stringify(todos);
    return todos;
  }

  /** El informe entero de un subagente de una sesión seguida. */
  async function informe(sid: unknown, id: unknown): Promise<string | null> {
    const x = typeof sid === "string" ? seguidas.get(sid) : undefined;
    return x ? informeDe(dirDe(x), id) : null;
  }

  function cerrar() {
    cerrado = true;
    if (espera) clearTimeout(espera);
    for (const x of seguidas.values()) for (const m of x.miradas) m.cerrar();
    seguidas.clear();
  }

  /** ¿Algún subagente de esa sesión seguía corriendo en la última lectura? Sólo mira lo ya leído: no le saca a la vista un cambio pendiente (`leer` sí). */
  const corriendo = (sid: string) => !!seguidas.get(sid)?.lista.some((u) => u.estado === "corriendo");

  return { sincronizar, leer, informe, cerrar, corriendo };
}
