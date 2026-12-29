// `pa --hilos [--json] [--todo]` (cmd_hilos de motor/bin/pa): el contrato JSON de las corridas para la app. Lectura pura: no toma locks
// ni toca las corridas (pasa con modelo local); lo único que escribe es su caché descartable (hilos-cache.ts). Un «hilo» es una corrida: su `.hilo` (o, en las de antes del `.hilo`, lo que quede de
// `.corrida`/`.json`) más su estado de ahora. El bash junta los hechos y UN jq arma la salida; acá es todo TypeScript (en Windows no
// hay jq), con las mismas reglas: `//` sólo cae con null (un "" cuenta), `.[a:b]` cuenta caracteres y el JSON sale con sangría de 2.
import { REVISIONES } from "../../revision-dicha.ts";
import { jefeDePa } from "../../jefe-vigente.ts";
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, type Dirent } from "node:fs";
import path from "node:path";
import { pedidoDeMensaje } from "../../cache.ts";
import { apartadoDe, comprimidoDe, estadoTranscriptSync, hayTranscriptSync, leerTranscriptSync } from "../../transcript-zst.ts";
import { claveRuta } from "../../proyectos-auto.ts";
import { registroProyectos, type Plataforma } from "../../rutas.ts";
import { git } from "../base/git.ts";
import { sinBase } from "./base-rama.ts";
import { resolverProyecto } from "../proyecto-ruta.ts";
import { carpetasDeProyecto, corridaEnCola, esArchivo, leerCampo, listar, nombreRegistry, pidCorridaVivo, runningVivo } from "./corridas.ts";
import type { Pa } from "./entorno.ts";
import { leerEspera } from "./espera-cupo.ts";
import { decisionEsNada } from "./decision-nada.ts";
import { FALTA_VENCE_S } from "./falta.ts";
import { CacheHilos, firmaDe, type DeTranscript } from "./hilos-cache.ts";
import { carpetaProyectosClaude } from "./worktrees.ts";
import { leerSalida, leerSalidaOPrimera } from "./resultado-lanzar.ts";

export type J = Record<string, unknown>;

// ---------------------------------------------------------------- piezas de jq

/** `.[a:b]` de un string: por caracteres (no por unidades UTF-16). */
export const cortar = (s: string, a: number, b: number) => [...s].slice(a, b).join("");

/** `nonempty`: null si es null o "". */
export const noVacio = <T>(v: T | null | undefined): T | null => (v === null || v === undefined || (v as unknown) === "" ? null : v);

/** `num`: el número de un texto (`tonumber?`), o null. */
export function num(v: unknown): number | null {
  if (typeof v === "number") return v;
  if (typeof v !== "string" || !/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** `tostring`. */
export const comoString = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v) ?? "null");

/** `trim_` de JQ_DECISION. */
export const trimJq = (s: string) => s.replace(/^\s+/, "").replace(/\s+$/, "");

/** `get` seguro: v.a.b.c (undefined si algo no es objeto). */
export function ruta(v: unknown, ...ks: string[]): unknown {
  let x = v;
  for (const k of ks) {
    if (x === null || typeof x !== "object" || Array.isArray(x)) return undefined;
    x = (x as J)[k];
  }
  return x;
}

/** `decision_de` de JQ_DECISION: la DECISION del último bloque del texto. */
export function decisionDe(texto: string): string {
  const l = texto.split("\n");
  let a = -1;
  l.forEach((x, i) => {
    if (/^[*#> \t-]*DECISI(?:O|Ó)N\*{0,}:/.test(x)) a = i;
  });
  let t: string;
  if (a >= 0) {
    const resto = l[a]!.replace(/^[*#> \t-]*DECISI(?:O|Ó)N\*{0,}:\*{0,}/, "");
    if (/^[ \t]*$/.test(resto)) {
      let acc = "";
      for (const x of l.slice(a + 1)) {
        if (/^[*#> \t-]*SIGUE\*{0,}:/.test(x)) break;
        if (/^[ \t]*$/.test(x)) {
          if (acc !== "") break;
        } else acc = acc === "" ? x : `${acc} ${x}`;
      }
      t = acc;
    } else t = resto;
  } else {
    const ms = l.filter((x) => /DECISI(?:O|Ó)N\*{0,}:/.test(x));
    const m = ms[ms.length - 1];
    t = m === undefined ? "" : (m.split(/DECISI(?:O|Ó)N\*{0,}:\*{0,}/).pop() ?? "");
  }
  t = t.replace(/[*#> \t-]*SIGUE\*{0,}:.*$/, "").replace(/^[ \t]+/, "").replace(/[ \t]+$/, "");
  return cortar(t, 0, 400);
}

/**
 * Sólo-TS: ¿el bloque final trae una FALTA de verdad (el worker frenó por falta de información)? No cuenta vacía ni «nada»; sólo
 * un encabezado al principio de línea (tolera markdown).
 */
export function hayFalta(texto: string): boolean {
  let v: string | null = null;
  for (const x of texto.split("\n")) {
    const m = /^[*#> \t-]*FALTA\*{0,}:\*{0,}(.*)$/.exec(x);
    if (m) v = m[1]!;
  }
  return v !== null && !decisionEsNada(v) && trimJq(v.replace(/\*/g, "")) !== "";
}

/** `decision_es_nada`. */
export { decisionEsNada };

// ---------------------------------------------------------------- archivos clave=valor y transcripts

/** `campos` del jq: las líneas `clave=valor` (clave en minúsculas y `_`) de un texto; la última repetida gana. */
export function campos(texto: string): Record<string, string> {
  const r: Record<string, string> = {};
  for (const l of texto.split("\n")) {
    const m = /^([a-z_]+)=(.*)$/.exec(l);
    if (m) r[m[1]!] = m[2]!;
  }
  return r;
}

const leerOpt = (f: string): string | null => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};
/** `[[ -s f ]]` + leerlo entero. */
const contenido = (f: string): string | null => {
  const t = leerOpt(f);
  return t ? t : null;
};

/** Las líneas de un transcript que está sólo comprimido (se lee entero); null si está el original. */
function lineasComprimidas(f: string): string[] | null {
  if (existsSync(f) || !existsSync(comprimidoDe(f))) return null;
  try {
    const ls = leerTranscriptSync(f).toString("utf8").split("\n");
    if (ls[ls.length - 1] === "") ls.pop();
    return ls;
  } catch {
    return null;
  }
}

const contarSaltos = (b: Buffer): number => {
  let n = 0;
  for (let i = b.indexOf(10); i >= 0; i = b.indexOf(10, i + 1)) n++;
  return n;
};

/** Las primeras `n` líneas de un archivo (sin leerlo entero). */
export function primerasLineas(f: string, n: number): string[] {
  const c = lineasComprimidas(f);
  if (c) return c.slice(0, n);
  let fd: number;
  try {
    fd = openSync(f, "r");
  } catch {
    return [];
  }
  try {
    const trozos: Buffer[] = [];
    let saltos = 0;
    for (;;) {
      const b = Buffer.alloc(65536);
      const k = readSync(fd, b, 0, b.length, null);
      if (k <= 0) break;
      const t = b.subarray(0, k);
      trozos.push(t);
      saltos += contarSaltos(t);
      if (saltos >= n) break;
    }
    const ls = Buffer.concat(trozos).toString("utf8").split("\n");
    if (ls[ls.length - 1] === "") ls.pop();
    return ls.slice(0, n);
  } catch {
    return [];
  } finally {
    closeSync(fd);
  }
}

/** `tail -n N`: las últimas `n` líneas de un archivo (sin leerlo entero). */
export function ultimasLineas(f: string, n: number): string[] {
  const c = lineasComprimidas(f);
  if (c) return c.slice(-n);
  let fd: number;
  try {
    fd = openSync(f, "r");
  } catch {
    return [];
  }
  try {
    let pos = fstatSync(fd).size;
    const trozos: Buffer[] = [];
    let saltos = 0;
    while (pos > 0 && saltos <= n) {
      const len = Math.min(262144, pos);
      pos -= len;
      const b = Buffer.alloc(len);
      readSync(fd, b, 0, len, pos);
      trozos.unshift(b);
      saltos += contarSaltos(b);
    }
    let t = Buffer.concat(trozos).toString("utf8");
    if (pos > 0) t = t.slice(t.indexOf("\n") + 1);
    const ls = t.split("\n");
    if (ls[ls.length - 1] === "") ls.pop();
    return ls.slice(-n);
  } catch {
    return [];
  } finally {
    closeSync(fd);
  }
}

const ultimasLineasAsistente = (f: string) => ultimasLineas(f, 200).filter((l) => l.includes('"type":"assistant"'));

/** El transcript `$PROJ/*\/<sid>.jsonl` de una sesión (el primero), o "". Si está sólo comprimido (transcript-zst.ts), la ruta del original. */
export function transcriptDe(pa: Pa, sid: string): string {
  if (!/^[A-Za-z0-9._-]+$/.test(sid)) return "";
  const proj = carpetaProyectosClaude(pa);
  for (const d of listar(proj)) {
    const t = path.join(proj, d, `${sid}.jsonl`);
    if (esArchivo(t) || hayTranscriptSync(t)) return t;
  }
  return "";
}

/** Todos los transcripts de una vez, sesión → ruta del original (de cada una, el de la primera carpeta, como `transcriptDe`). */
function indiceTranscripts(pa: Pa): Map<string, string> {
  const proj = carpetaProyectosClaude(pa);
  const r = new Map<string, string>();
  for (const d of listar(proj)) {
    let es: Dirent[];
    try {
      es = readdirSync(path.join(proj, d), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of es) {
      const sid = /^([A-Za-z0-9._-]+)\.jsonl(?:\.zst|\.apartado)?$/.exec(e.name)?.[1];
      if (!sid || r.has(sid) || (e.isSymbolicLink() && !existsSync(path.join(proj, d, e.name)))) continue;
      r.set(sid, path.join(proj, d, `${sid}.jsonl`));
    }
  }
  return r;
}

const parse = (l: string): unknown => {
  try {
    return JSON.parse(l);
  } catch {
    return undefined;
  }
};
const esObj = (v: unknown): v is J => v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * De un mensaje, sólo lo que mira `armar`: con cientos de corridas, guardar las líneas enteras (y con ellas los trozos de transcript
 * que leyó) eran cientos de MB en cada lista.
 */
export function delgado(m: J): J {
  const msg = esObj(m.message) ? m.message : {};
  // Del usuario, el principio de su texto (la tarea, si `pa` no la anotó); del asistente, modelo y consumo.
  let content: unknown;
  if (m.type === "user") {
    const corto = (t: unknown) => String(t ?? "").slice(0, 4000);
    content = typeof msg.content === "string" ? corto(msg.content) : Array.isArray(msg.content) ? msg.content.filter((e) => esObj(e) && e.type === "text").map((e) => ({ type: "text", text: corto((e as J).text) })) : undefined;
  }
  return {
    type: m.type,
    isSidechain: m.isSidechain,
    parent_tool_use_id: m.parent_tool_use_id,
    isApiErrorMessage: m.isApiErrorMessage,
    timestamp: m.timestamp,
    cwd: m.cwd,
    message: { model: msg.model, usage: msg.usage, content },
  };
}

// ---------------------------------------------------------------- tiempo

const dos = (n: number) => String(n).padStart(2, "0");
/** `date +%Y%m%d-%H%M%S` en hora local. */
const sello = (d: Date) => `${d.getFullYear()}${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}${dos(d.getSeconds())}`;

/** `strptime("%Y%m%d-%H%M%S") | mktime`: segundos como si el texto fuera UTC; null si no es una fecha. */
function comoUtc(t: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/.exec(t);
  if (!m) return null;
  const [a, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || s > 61) return null;
  return Date.UTC(a, mo - 1, d, h, mi, s) / 1000;
}

/** `fromdateiso8601` de «2026-10-28T10:10:10Z» (con o sin fracción). */
function deIso(t: unknown): number | null {
  if (typeof t !== "string") return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z$/.exec(t);
  if (!m) return null;
  const [a, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number];
  return Date.UTC(a, mo - 1, d, h, mi, s) / 1000;
}

/** La última escritura con TTL conocido da la duración; la última lectura o escritura da la hora. */
function cacheCreada(as: J[]): { ttl: number; desde: number } | null {
  let desde: number | null = null;
  for (let i = as.length - 1; i >= 0; i--) {
    const m = as[i]!;
    const pedido = pedidoDeMensaje(m);
    if (!pedido) continue;
    desde ??= deIso(m.timestamp);
    if (pedido.ttl !== null && desde !== null) return { desde, ttl: pedido.ttl };
  }
  return null;
}

const esAsistente = (m: J) => m.type === "assistant" && m.isSidechain !== true;

export function cacheDeSesion(pa: Pa, sid: string): ReturnType<typeof cacheCreada> {
  const trans = transcriptDe(pa, sid);
  return trans ? cacheCreada(ultimasLineasAsistente(trans).map(parse).filter(esObj).filter(esAsistente)) : null;
}

// ---------------------------------------------------------------- los hechos de cada corrida

const ID_RE = /^[0-9]{8}-[0-9]{6}-[0-9]+$/;

interface Hecho {
  id: string;
  slug: string;
  dir: string;
  vivo: string;
  enCola: boolean;
  iniRun: string;
  tareaRun: string;
  /** Lo que `pa --async` dejó en `<id>.jefe` antes del fork (tarea, modelo, effort, cuenta, jefe): lo único que se sabe de una corrida en cola. */
  pedido: Record<string, string>;
  /** Los campos de `.running` (si está viva) y de `.jefe`: de ahí sale el jefe remoto cuando no hay `.hilo` ni `.corrida`. */
  rastros: Record<string, string>[];
  acc: string;
  listo: boolean;
  /** El código de salida del worker que dejó pa en `.listo` (o `.entregado` si ya se cobró); null en las corridas viejas sin él. */
  rc: number | null;
  leer: boolean;
  commits: string;
  ppal: string;
  trans: string;
  sid: string;
  /** Lo que `armar` mira del transcript (de la caché, si la corrida terminó y el transcript no cambió). */
  de: DeTranscript;
}

/** De un transcript: el primer mensaje del usuario y los del asistente del final (200 líneas). */
function leerDeTranscript(trans: string): { d: DeTranscript; leyo: boolean } {
  const msgs: J[] = [];
  if (trans) {
    const u = primerasLineas(trans, 30).find((l) => l.includes('"type":"user"'));
    for (const l of u === undefined ? ultimasLineasAsistente(trans) : [u, ...ultimasLineasAsistente(trans)]) {
      const m = parse(l);
      if (esObj(m)) msgs.push(delgado(m));
    }
  }
  const as = msgs.filter(esAsistente);
  const primerUser = msgs.find((m) => m.type === "user");
  let tarea: string | null = null;
  if (primerUser) {
    const c = ruta(primerUser, "message", "content");
    const t = typeof c === "string" ? c : Array.isArray(c) ? c.filter((e) => esObj(e) && e.type === "text").map((e) => ((e as J).text === null || (e as J).text === undefined ? "" : String((e as J).text))).join(" ") : "";
    tarea = noVacio(cortar(trimJq(t.replace(/\s+/g, " ")), 0, 500));
  }
  const u: J = as.length ? as[as.length - 1]! : {};
  return {
    d: {
      cache: cacheCreada(as),
      modelo: noVacio(ruta(u, "message", "model") as string | null | undefined),
      cwd: typeof u.cwd === "string" ? u.cwd : "",
      tarea,
    },
    // sin un solo mensaje puede haber sido un error de lectura: eso no se guarda
    leyo: msgs.length > 0,
  };
}

/** Una integrada (revertida, descartada) hace menos que esto todavía se está cerrando: no sale de la caché. */
const RECIEN_S = 600;

class Hilos {
  readonly now = Math.floor(Date.now() / 1000);
  readonly corte: string;
  readonly runDe = new Map<string, string>();
  readonly accDe = new Map<string, string>();
  private readonly recienDe = new Set<string>();
  readonly cache: CacheHilos;
  private transcripts: Map<string, string> | null = null;
  private readonly rutaDe = new Map<string, string>();
  private readonly refsDe = new Set<string>();

  readonly pa: Pa;
  constructor(pa: Pa) {
    this.pa = pa;
    this.cache = new CacheHilos(pa.state);
    const d = new Date(this.now * 1000);
    d.setDate(d.getDate() - 7);
    this.corte = sello(d);
    for (const n of listar(pa.state, (x) => x.endsWith(".running") && x.length > 8)) {
      const f = path.join(pa.state, n);
      const k = leerCampo(f, "id");
      if (k && runningVivo(f)) this.runDe.set(k, f);
    }
    const t = leerOpt(path.join(pa.state, "integradas.tsv"));
    if (t) {
      t.split("\n").forEach((l, i) => {
        if (i === 0 || !l) return;
        const c = l.split("\t");
        if (!c[1]) return;
        this.accDe.set(c[1], c[9] ?? "");
        // con la fecha ilegible, la resta da NaN y cuenta como reciente
        if (!(this.now - Date.parse(c[0]!) / 1000 >= RECIEN_S)) this.recienDe.add(c[1]);
      });
    }
  }

  /** `ruta_ppal`: el tree principal de un proyecto (por slug), con sus ramas pa/<slug>/* a mano. */
  async rutaPpal(slug: string): Promise<string> {
    const c = this.rutaDe.get(slug);
    if (c !== undefined) return c;
    const { pa } = this;
    let r = "";
    try {
      const res = resolverProyecto(nombreRegistry(pa, slug), pa.env, registroProyectos(pa.env, pa.home, pa.plat));
      r = res.ok ? res.ruta : "";
    } catch {
      r = "";
    }
    this.rutaDe.set(slug, r);
    if (r) {
      const g = await git(["for-each-ref", "--format=%(refname:short)", `refs/heads/pa/${slug}/`], { cwd: r, env: pa.env });
      if (g.codigo === 0) for (const ref of g.salida.split("\n")) if (ref) this.refsDe.add(`${slug}/${ref}`);
    }
    return r;
  }
  tieneRef = (slug: string, rama: string) => this.refsDe.has(`${slug}/${rama}`);

  /** `pid_en_cola`: el pid de `$id.pid` es de verdad esa corrida (no un hilo ni un pid reciclado) y no hay `.listo` ni `.entregado`. */
  enCola(d: string, id: string): boolean {
    return corridaEnCola(d, id);
  }

  /** `en_ventana`: lo vivo, lo no cobrado, lo que tiene una rama viva sin integrar ni descartar ni archivar, y los últimos 7 días. */
  async enVentana(s: string, d: string, id: string): Promise<boolean> {
    if (!(id < this.corte) || this.runDe.has(id)) return true;
    if (this.enCola(d, id)) return true;
    if (!existsSync(path.join(d, `${id}.corrida`)) || this.accDe.get(id)) return false;
    const rama = leerCampo(path.join(d, `${id}.corrida`), "rama");
    if (!rama) return false;
    if (leerCampo(path.join(d, `${id}.hilo`), "archivado")) return false;
    await this.rutaPpal(s);
    return this.tieneRef(s, rama);
  }

  /** Lo del transcript de una corrida; `guardable`: ya terminó y nada la está moviendo. */
  deTranscript(corrida: string, trans: string, guardable: boolean): DeTranscript {
    // la firma se toma antes de leer: si cambia mientras tanto, la próxima lista relee
    const firma = guardable && trans ? firmaDe([trans, comprimidoDe(trans), apartadoDe(trans)]) : null;
    if (firma === null) return leerDeTranscript(trans).d;
    const guardado = this.cache.pedir(corrida, firma);
    if (guardado) return guardado;
    const { d, leyo } = leerDeTranscript(trans);
    if (leyo) this.cache.poner(corrida, firma, d);
    return d;
  }

  /** `hechos_de`: lo que el jq no puede ver. */
  async hechos(s: string, d: string, id: string, mtimes: string[]): Promise<Hecho> {
    const r = this.runDe.get(id);
    let vivo = "";
    let enCola = false;
    let iniRun = "";
    let tareaRun = "";
    if (r) {
      vivo = "trabajando";
      const ep = leerCampo(r.replace(/\.running$/, ".heartbeat"), "epoch");
      if (/^[0-9]+$/.test(ep) && this.now - Number(ep) > 600) vivo = "colgado";
      iniRun = leerCampo(r, "inicio");
      tareaRun = leerCampo(r, "tarea").replace(/\x1f/g, " ");
    } else if (this.enCola(d, id)) {
      vivo = "trabajando";
      enCola = true;
    }
    const corrida = path.join(d, `${id}.corrida`);
    const hilo = path.join(d, `${id}.hilo`);
    const rama = leerCampo(corrida, "rama") || leerCampo(hilo, "rama");
    const ppal = await this.rutaPpal(s);
    let commits = "";
    if (rama && ppal && this.tieneRef(s, rama)) {
      const g = await git(["rev-list", "--count", `HEAD..${rama}`, ...(await sinBase(ppal, rama, this.pa.env))], { cwd: ppal, env: this.pa.env });
      if (g.codigo === 0) commits = g.salida.replace(/\n+$/, "");
    }
    const sid = sidDe(d, id);
    let trans = "";
    if (/^[A-Za-z0-9._-]+$/.test(sid)) {
      this.transcripts ??= indiceTranscripts(this.pa);
      trans = this.transcripts.get(sid) ?? "";
    }
    const guardable = !vivo && !this.recienDe.has(id) && leerEspera(d, id)?.esperando !== true;
    const de = this.deTranscript(`${s}/${id}`, trans, guardable);
    if (!vivo && !this.accDe.get(id)) {
      for (const t of [path.join(d, `${id}.log`), path.join(d, `${id}.json`), path.join(d, `${id}.err`), trans]) if (t && hayTranscriptSync(t)) mtimes.push(t);
    }
    return {
      id,
      slug: s,
      dir: d,
      vivo,
      enCola,
      iniRun,
      tareaRun,
      pedido: enCola ? pedidoDeCola(path.join(d, `${id}.jefe`)) : {},
      rastros: [r ? campos(leerOpt(r) ?? "") : {}, pedidoDeCola(path.join(d, `${id}.jefe`))],
      acc: this.accDe.get(id) ?? "",
      listo: existsSync(path.join(d, `${id}.listo`)),
      rc: rcDurable(d, id),
      leer: existsSync(path.join(d, `${id}.leer`)),
      commits,
      ppal,
      trans,
      sid,
      de,
    };
  }
}

/** Los campos del `.jefe` de una corrida en cola (`tarea=`, `modelo=`…); vacío si no hay o es de antes de que guardara el pedido. */
function pedidoDeCola(f: string): Record<string, string> {
  const t = leerOpt(f);
  return t === null ? {} : campos(t);
}

/** El `rc=` de `<id>.listo`, o de `<id>.entregado` si la cobró un `--esperar`; null si no hay ninguno o no es un número. */
function rcDurable(d: string, id: string): number | null {
  for (const ext of [".listo", ".entregado"]) {
    const v = leerCampo(path.join(d, `${id}${ext}`), "rc").trim();
    if (/^-?[0-9]+$/.test(v)) return Number(v);
  }
  return null;
}

/** `linea_rapida`: la primera línea de un archivo, o null si no hay nada. */
function leerLinea(f: string): string | null {
  const t = leerOpt(f);
  if (t === null) return null;
  const l = t.split("\n")[0]!;
  return l === "" && t.length === 0 ? null : l;
}

// ---------------------------------------------------------------- cadenas de corridas

type Eslabon = { id: string; sid: string; origen: string; rama: string };

/**
 * ¿A esta corrida de la carpeta `dir` (un proyecto) la sigue otra de su cadena que llegó a arrancar (tiene `.corrida`)? Misma cadena:
 * la misma sesión, el mismo `origen`, nacida de ésta o la misma rama. Lee cada `.corrida` una sola vez y sólo las posteriores a lo
 * que se le pregunta.
 */
function indiceCadenas(dir: string): (yo: Eslabon) => boolean {
  // de la más nueva a la más vieja: lo primero que entra en cada índice es lo último de esa clave
  const ids = listar(dir, (x) => x.endsWith(".corrida"))
    .map((x) => x.slice(0, -".corrida".length))
    .filter((x) => ID_RE.test(x))
    .sort()
    .reverse();
  let leidas = 0;
  const sids = new Map<string, string>();
  const origenes = new Map<string, string>();
  const ramas = new Map<string, string>();
  const anotar = (m: Map<string, string>, k: string, id: string) => k && !m.has(k) && m.set(k, id);
  return (yo) => {
    while (leidas < ids.length && ids[leidas]! > yo.id) {
      const id = ids[leidas++]!;
      const x = path.join(dir, `${id}.`);
      const C = campos(leerOpt(`${x}corrida`) ?? "");
      const H = campos(leerOpt(`${x}hilo`) ?? "");
      anotar(sids, sidDe(dir, id), id);
      anotar(origenes, noVacio(H.origen) ?? C.origen ?? "", id);
      anotar(ramas, noVacio(C.rama) ?? H.rama ?? "", id);
    }
    const despues = (m: Map<string, string>, k: string) => k !== "" && (m.get(k) ?? "") > yo.id;
    return despues(sids, yo.sid) || despues(origenes, yo.origen) || despues(origenes, yo.id) || despues(ramas, yo.rama);
  };
}

/** La sesión de una corrida: su `.sid` o, si no, la que dice su `.json`. */
function sidDe(d: string, id: string): string {
  const sid = leerLinea(path.join(d, `${id}.sid`)) ?? "";
  if (sid) return sid;
  const x = contenido(path.join(d, `${id}.json`));
  const m = x === null ? null : /"session_id":"([A-Za-z0-9._-]+)"/.exec(x);
  return m ? m[1]! : "";
}

// ---------------------------------------------------------------- el armado del jq

/** Un hilo: el objeto de la salida (con las claves en el orden del jq). */
/**
 * ¿Son la misma carpeta? Con `\` o `/`, con o sin barra final y, en Windows, sin distinguir mayúsculas (`c:\x` y `C:\x`); en Linux sí
 * las distingue. Lo usa el chequeo del caché: una diferencia de escritura no es «otro directorio» (CTX-56).
 */
export const mismaCarpeta = (a: string, b: string, plat: Plataforma): boolean => claveRuta(a, plat) === claveRuta(b, plat);

function armar(h: Hecho, mtimes: Map<string, number>, ahora: number, offs: number, ultSid: Map<string, string>, plat: Plataforma, seguida: (dir: string, yo: Eslabon) => boolean): J {
  const hp = leerOpt(path.join(h.dir, `${h.id}.hilo`));
  const cp = leerOpt(path.join(h.dir, `${h.id}.corrida`));
  const H = hp ? campos(hp) : {};
  const C = cp ? campos(cp) : {};
  // Jefe de otra máquina: el primer rastro que lo nombre (`.hilo`, `.corrida`, `.running`, `.jefe`). Uno local no trae `jefe_maquina`.
  const remoto: Record<string, string> = [H, C, ...h.rastros].find((x) => noVacio(x.jefe_maquina) !== null) ?? {};
  // sin un `.json` bueno vale el primer resultado, si se cortó corrigiendo (devolver.ts): el texto ya dice que es el primero
  const Jo: J | null = (h.vivo === "" ? leerSalidaOPrimera : leerSalida)(path.join(h.dir, `${h.id}.json`));
  const result = Jo === null ? null : (Jo.result ?? null);
  const dec: string | null = H.decision ?? (Jo === null ? null : decisionDe(comoString(result ?? "")));
  const dnada: string | null = H.decision_nada ?? (H.decision === undefined && dec !== null ? (decisionEsNada(dec) ? "1" : "0") : null);
  const ini: number | null = num(H.inicio) ?? num(h.iniRun) ?? (() => {
    const u = comoUtc(h.id.slice(0, 15));
    return u === null ? null : u - offs;
  })();
  const esLeer = (H.leer ?? C.leer) === "1" || h.leer;
  // el modelo con más tokens de salida (en un empate, el último)
  let modelo: string | null = noVacio(H.modelo) ?? noVacio(h.pedido.modelo);
  if (modelo === null && Jo !== null) {
    const mu = Jo.modelUsage;
    let mejor: string | null = null;
    let mejorV = -Infinity;
    if (esObj(mu)) {
      for (const [k, v] of Object.entries(mu)) {
        const t = ruta(v, "outputTokens");
        const n = typeof t === "number" ? t : 0;
        if (n >= mejorV) {
          mejor = k;
          mejorV = n;
        }
      }
    }
    modelo = mejor;
  }
  // La lectura también renueva el caché con el TTL conocido.
  const { cache, cwd, tarea: tareaT } = h.de;
  const ttl = cache?.ttl ?? null;
  const vence = cache ? cache.desde + cache.ttl : null;
  const cmod = ttl === null ? null : h.de.modelo;
  const esperado = (noVacio(C.ruta_trabajo) ?? h.ppal).replace(/[\\/]$/, "");
  let frio: string | null = null;
  if (ttl !== null) {
    if (ahora >= vence!) frio = "vencido";
    else if (modelo !== null && cmod !== null && cmod !== modelo) frio = "modelo";
    else if (cwd !== "" && esperado !== "" && !mismaCarpeta(cwd, esperado, plat)) frio = "otro_dir";
  }
  const reciente = h.listo && ini !== null && ahora - ini < 86400;
  // una corrida que falló (código de salida ≠ 0 o is_error) no está «lista» ni pide decisión aunque haya dejado un resultado parcial
  const fallo = (h.rc !== null && h.rc !== 0) || (Jo !== null && Jo.is_error === true);
  // Cortada por el límite de Claude y sigue sola a su hora (con su `pa` esperando adentro, o sin proceso: la relanza Trama).
  const espera = leerEspera(h.dir, h.id);
  // La que la sigue todavía hace cola: mientras viva, ésta no se muestra ni se relanza; si murió, hay que volver a relanzar ésta.
  const relevada = espera?.esperando === true && !!espera.relevo && pidCorridaVivo(`${h.dir}/${espera.relevo}.pid`, plat) !== null;
  const esperaCupo = espera?.esperando === true && !relevada;
  const fin = num(H.fin);
  // FALTA: contestada si otra corrida de su cadena arrancó después; si no, vence a las `FALTA_VENCE_S` de haber terminado.
  const falta = h.vivo === "" && Jo !== null && !fallo && hayFalta(comoString(result ?? ""));
  const contestada = falta && seguida(h.dir, { id: h.id, sid: h.sid, origen: noVacio(H.origen) ?? C.origen ?? "", rama: noVacio(C.rama) ?? H.rama ?? "" });
  const termino = fin ?? mtimes.get(`${h.dir}/${h.id}.json`) ?? ini;
  const vencida = falta && !contestada && termino !== null && ahora - termino >= FALTA_VENCE_S;
  let estado: string;
  if (h.vivo !== "") estado = esperaCupo ? "trabajando" : h.vivo;
  else if (relevada || noVacio(H.archivado) !== null) estado = "archivado";
  else if (h.acc === "integrada") estado = "integrado";
  else if (h.acc === "revertida") estado = "revertido";
  else if (h.acc === "descartada") estado = "descartado";
  else if (esperaCupo) estado = "trabajando";
  else if (Jo === null) estado = "murio";
  else if (fallo) estado = "entregado";
  // vencida sigue siendo `falta-info` mientras tenga su `.listo`: pasado el día no puede volverse un «Terminó»
  else if (falta && !contestada && (reciente || (vencida && h.listo) || (noVacio(H.lanzo) ?? "jefe") !== "jefe")) estado = "falta-info";
  else if (noVacio(dec) !== null && dnada !== "1" && (reciente || (noVacio(H.lanzo) ?? "jefe") !== "jefe")) estado = "decision";
  else if (reciente) estado = "listo";
  else estado = "entregado";
  // Cuándo murió: exacta si pa la vio terminar (`fin=`); si no, lo último que se movió de lo suyo, y sin nada de eso, el inicio.
  let murioEn: number | null = null;
  if (estado === "murio") {
    if (fin !== null) murioEn = fin;
    else {
      const ms = [`${h.dir}/${h.id}.log`, `${h.dir}/${h.id}.json`, `${h.dir}/${h.id}.err`, h.trans !== "" && ultSid.get(h.sid) === h.id ? h.trans : ""]
        .map((k) => (k ? mtimes.get(k) : undefined))
        .filter((x): x is number => x !== undefined);
      murioEn = ms.length ? Math.max(...ms) : ini;
    }
  }
  let duracion: number | null = null;
  if (h.vivo !== "" && ini !== null) duracion = Math.floor(ahora - ini);
  else if (Jo !== null && typeof Jo.duration_ms === "number") duracion = Math.floor(Jo.duration_ms / 1000);
  let resultado: string | null = null;
  const rs = comoString(result ?? "");
  if (rs.includes("RESULTADO:")) {
    const m = /RESULTADO:\**\s*([\s\S]*)/.exec(rs);
    const r = (m?.[1] ?? "").split("ARCHIVOS:")[0]!.split("DECISI")[0]!;
    resultado = noVacio(cortar(trimJq(r.replace(/\s+/g, " ")), 0, 200));
  }
  return {
    id: h.id,
    proyecto: h.slug,
    tarea: noVacio(H.tarea) ?? noVacio(h.tareaRun) ?? noVacio(h.pedido.tarea) ?? tareaT,
    titulo: noVacio(H.titulo) ?? noVacio(h.pedido.titulo),
    modelo,
    effort: noVacio(H.effort) ?? noVacio(h.pedido.effort),
    cuenta: noVacio(H.cuenta) ?? noVacio(h.pedido.cuenta),
    origen: noVacio(H.lanzo) ?? "jefe",
    sigue_de: noVacio(H.origen) ?? noVacio(C.origen),
    jefe: noVacio(H.jefe) ?? noVacio(C.jefe) ?? noVacio(h.pedido.jefe) ?? noVacio(remoto.jefe),
    jefe_id: noVacio(H.jefe_id) ?? noVacio(C.jefe_id) ?? noVacio(h.pedido.jefe_id) ?? noVacio(remoto.jefe_id),
    // sólo en las de jefe remoto: la clave no aparece en las locales (mismo contrato que antes)
    ...(remoto.jefe_maquina ? { jefe_maquina: remoto.jefe_maquina } : {}),
    estado,
    // sólo en las que frenaron con FALTA: ya la contestó otra corrida, o nadie lo hizo y dejó de pedir
    ...(contestada ? { falta_contestada: true } : {}),
    ...(estado === "falta-info" && vencida ? { falta_vencida: true } : {}),
    // la que espera cupo está en cola, para todo el que lea la lista: ni corre, ni terminó, ni falló
    en_cola: h.enCola || (esperaCupo && estado === "trabajando"),
    // y sólo en ellas: cuándo vuelve (epoch s), si queda un `pa` esperando (si no, la relanza Trama) y qué vez es
    ...(esperaCupo && estado === "trabajando" ? { espera_cupo: espera!.vuelve, espera_viva: h.vivo !== "", espera_vez: espera!.retomas, ...(espera!.relevo ? { espera_cayo: true } : {}) } : {}),
    // ya siguió sola todas las veces y se volvió a cortar: el aviso al líder lo dice
    ...(noVacio(H.cupo_retomas) === null || h.vivo !== "" ? {} : { cupo_retomas: num(H.cupo_retomas) }),
    murio_en: murioEn,
    murio_en_exacta: estado === "murio" ? fin !== null : null,
    // sólo si terminó y se sabe: `inicio` + `duracion_s` no cuenta lo que esperó cupo (avisos-pendientes.ts)
    ...(estado !== "murio" && h.vivo === "" && fin !== null ? { fin } : {}),
    inicio: ini,
    duracion_s: duracion,
    puesto: esLeer ? null : (noVacio(H.puesto) ?? noVacio(C.puesto)),
    espera_s: num(H.espera),
    rama: noVacio(C.rama) ?? noVacio(H.rama),
    commits: num(h.commits),
    decision: noVacio(dec),
    decision_nada: dnada === null ? null : dnada === "1",
    rc: h.rc,
    // B149: un entregado que falló (rc ≠ 0 o is_error) no es «Terminó»: la barra lo dibuja «No terminó». Sólo cuando no hay otro estado que lo diga.
    fallo: estado === "entregado" && fallo,
    sigue: noVacio(H.sigue),
    verificado: noVacio(H.verificado) === null ? null : H.verificado === "1",
    // cómo le fue a `pa` al repetir la prueba del encargo (devolver.ts): ok, rojo o no-repetida; la clave no aparece si no había qué repetir
    ...(noVacio(H.verificacion) === null ? {} : { verificacion: H.verificacion }),
    // frenó a medias (seguir-solo.ts) y, si siguió sola, con qué corrida
    ...(noVacio(H.a_medias) === null ? {} : { a_medias: H.a_medias }),
    ...(noVacio(H.continua) === null ? {} : { continua: H.continua }),
    // si otro modelo revisó el cambio (revisor.ts); la clave no aparece si no hacía falta
    ...revisionDe(H, fin, ahora),
    resultado,
    archivado: noVacio(H.archivado),
    leer: esLeer,
    cache_ttl_s: ttl,
    cache_vence: vence,
    cache_frio: frio,
    cache_modelo: cmod,
    autocompact: (() => {
      const n = num(H.autocompact);
      return n !== null && n > 0 ? n : null;
    })(),
  };
}

/** Pasado esto desde que terminó el autor, una revisión que sigue `pendiente` se cortó (se apagó la máquina, la mataron). */
const REVISION_VENCE_S = 3 * 3600;
/** `revision`, quién revisó y por qué no se pudo, como salen en la fila. */
export function revisionDe(H: Record<string, string>, fin: number | null, ahora: number): J {
  const r = H.revision ?? "";
  if (!REVISIONES.includes(r)) return {};
  if (r === "pendiente" && fin !== null && ahora - fin > REVISION_VENCE_S) return { revision: "no-se-pudo", revision_motivo: "la revisión se cortó" };
  return { revision: r, ...(H.revision_de ? { revision_de: H.revision_de } : {}), ...(H.revision_motivo ? { revision_motivo: H.revision_motivo } : {}) };
}

/** `@tsv`: escapa la barra, el tab y los saltos. */
const tsv = (s: string) => s.replace(/\\/g, "\\\\").replace(/\t/g, "\\t").replace(/\n/g, "\\n").replace(/\r/g, "\\r");

export async function cmdHilos(pa: Pa, args: string[]): Promise<number> {
  let json = false;
  let todo = false;
  for (const a of args) {
    if (a === "--json") json = true;
    else if (a === "--todo") todo = true;
    else {
      pa.io.err("uso: pa --hilos [--json] [--todo]\n");
      return 2;
    }
  }
  const H = new Hilos(pa);
  const mtimes = new Map<string, number>();
  const rutas: string[] = [];
  const hechos: Hecho[] = [];
  const visto = new Set<string>();
  for (const s of carpetasDeProyecto(pa.state)) {
    if (s === "jefe") continue;
    const d = path.join(pa.state, s);
    for (const ext of [".hilo", ".corrida", ".json", ".pid", ".cola"]) {
      for (const n of listar(d, (x) => x.endsWith(ext) && x.length > ext.length)) {
        const id = n.slice(0, -ext.length);
        if (!ID_RE.test(id) || visto.has(`${s}/${id}`)) continue;
        visto.add(`${s}/${id}`);
        if (!todo && !(await H.enVentana(s, d, id))) continue;
        hechos.push(await H.hechos(s, d, id, rutas));
      }
    }
  }
  for (const r of rutas) {
    try {
      mtimes.set(r, Math.floor(estadoTranscriptSync(r).mtimeMs / 1000));
    } catch {
      /* se borró en el medio */
    }
  }
  // la última corrida de cada sesión: un --seguir escribe en el MISMO transcript que la que retoma
  const ultSid = new Map<string, string>();
  for (const h of hechos) if (h.sid && (ultSid.get(h.sid) ?? "") < h.id) ultSid.set(h.sid, h.id);
  const offs = -new Date().getTimezoneOffset() * 60;
  // la consulta de un worker no escribe nada en el estado
  if (!pa.env.PA_WORKER) H.cache.guardar();
  // Un chat que siguió en uno limpio le dejó sus workers (jefe-vigente.ts). Los de un jefe de otra máquina los resuelve la suya.
  const cadenas = new Map<string, ReturnType<typeof indiceCadenas>>();
  const seguida = (dir: string, yo: Eslabon) => {
    let de = cadenas.get(dir);
    if (!de) cadenas.set(dir, (de = indiceCadenas(dir)));
    return de(yo);
  };
  const hilos = hechos.map((h) => {
    const f = armar(h, mtimes, H.now, offs, ultSid, pa.plat, seguida);
    return typeof f.jefe_id === "string" && !f.jefe_maquina ? { ...f, jefe_id: jefeDePa(pa, f.jefe_id, h.id) } : f;
  });
  hilos.sort((a, b) => ((a.id as string) < (b.id as string) ? -1 : (a.id as string) > (b.id as string) ? 1 : 0));
  hilos.reverse();
  if (json) pa.io.out(`${JSON.stringify({ version: 1, hilos }, null, 2)}\n`);
  else
    for (const h of hilos) {
      const t = (h.tarea as string | null) ?? (h.resultado as string | null) ?? "";
      pa.io.out(`${[h.id, h.espera_cupo ? "espera-cupo" : h.estado, h.proyecto, cortar(t, 0, 70)].map((x) => tsv(String(x))).join("\t")}\n`);
    }
  return 0;
}
