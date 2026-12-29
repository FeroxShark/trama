// tablero — el único lugar de pendientes, esperas, ideas y hecho del dueño. Port a TypeScript de motor/bin/tablero (misma CLI,
// misma salida, mismo formato de items.jsonl y de vista.json).
//
// Un item JSON por línea en $TABLERO_DIR/items.jsonl (default ~/tablero, repo git propio). Sin daemon: lo escriben a la vez `pa`, Shark
// y el jefe, así que toda escritura va con lock + archivo temporal + rename atómico, y los que leen no toman el lock. Las vistas
// (ficha, proyectos, hoy, resumen) se generan en el momento desde git + el estado de `pa` + el tablero.
//
// El lock es el de base/lock.ts (socket abstracto / named pipe) con `<dir>/.lock` como clave. El Python toma ése además de su `flock`
// (`candado_trama`), así que los dos se excluyen: si cambia el nombre del socket o la clave, va en los dos (tests/tablero-candado.test.ts).
// Entorno: TABLERO_DIR, TABLERO_VISTA, PA_STATE, PROYECTOS_REGISTRY, BARRENDERO_DIR, TRAMA_DUENO, TRAMA_PERFIL.
import { appendFileSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { caminoDe, configTrama, estadoPa, homeDe, plataformaActual, registroProyectos, vistaTablero, type Plataforma } from "../rutas.ts";
import { conReintentoSync } from "./base/archivo.ts";
import { esPrincipal } from "./base/principal.ts";
import { git } from "./base/git.ts";
import { tomar } from "./base/lock.ts";
import { pidDeRunning, pidsDeCorridas } from "./base/proc.ts";
import { jsonPy } from "./trama-estado.ts";
import { rutaReal } from "./proyecto-ruta.ts";
import { MARCA_DUENO } from "./tablero-ayuda.ts";
import { ErrorFoto, borrarFotos, conRutas, fotosDe, guardarFoto, nombraFoto, prepararFoto, sinFotos, type FotoLista } from "./tablero-fotos.ts";
import { palabras, sonParecidas, titulosIguales } from "../tablero-parecido.ts";
import { ErrorTipo, Salida, enteroPy, parsear, reprPy, type Accion, type Io, type Parser } from "./tablero-args.ts";
import { crearRegistro } from "../registro-cambios.ts";
import { slugDeNombre } from "../slug.ts";

type Env = Record<string, string | undefined>;
/** Lo que vino en `--imagen` (`null` = sacarla) y en cada `--opcion-imagen`. */
type Fotos = { entera?: FotoLista | null; opciones: [string, FotoLista | null][] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Item = Record<string, any>;
type Entrada = Record<string, unknown> & { name: string };

export const COLUMNAS = ["bandeja", "sigue", "en-curso", "espera-dueno", "espera-externo", "ideas", "hecho", "tirado"];
const CERRADAS = ["hecho", "tirado"];
const AREAS = ["sistema", "casa", "personal", "producto"];
// `estado` del registry -> etapa. Sin dato o con un valor que no está acá: "?".
const ETAPAS: Record<string, string> = {
  activo: "activo", "a-suplantar": "activo", pausado: "pausado", pausa: "pausado", idea: "idea", "en preparacion": "idea", "en preparación": "idea", infra: "infra", retirado: "retirado",
};
// vista.json: sube cuando un campo cambia de significado o se va; sumar un campo no la toca.
const VISTA_VERSION = 1;
const VISTA_HECHO_MAX = 50; // cerrados recientes que lleva la vista
const TITULO_MAX = 120; // tope del título de una integrada sacado del RESULTADO
const TIPOS = ["pregunta", "prueba"];
// `agregar`: el título tiene que decir algo (un #2287 entró titulado "nada."). Se cuentan letras.
const TITULO_MIN_LETRAS = 8;
// `vencer`: sin tocar hace tantos días en espera-dueno -> pruebas a tirado, preguntas a ideas.
export const VENCER_PRUEBA_DIAS = 21;
export const VENCER_PREGUNTA_DIAS = 45;
const ORIGENES_PERSONA = new Set(["usuario", "dueno", "dueño", "persona", "manual", "humano", "trama", "shark"]);
const STOP_TITULO = new Set(["a", "al", "con", "de", "del", "el", "en", "es", "la", "las", "lo", "los", "o", "para", "por", "que", "se", "si", "sin", "su", "sus", "un", "una", "unas", "unos", "y", "ya"]);

/** Tokens significativos de un título (minúscula, sin tildes, sin versiones `v?X.Y(.Z)` ni stopwords) para detectar duplicados. */
function tokensTitulo(t: string): Set<string> {
  const s = t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\bv?\d+(?:\.\d+)+\b/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!s) return new Set();
  return new Set(s.split(" ").filter((w) => w && !STOP_TITULO.has(w)));
}

/**
 * Comparación simple y determinista de dos títulos del mismo proyecto: iguales salvo versiones/puntuación/stopwords,
 * o solapamiento de Jaccard >= 0,75 sobre palabras significativas. Evita falsos positivos en preguntas distintas.
 */
export function titulosCasiIguales(a: string, b: string): boolean {
  const sa = tokensTitulo(a);
  const sb = tokensTitulo(b);
  if (!sa.size || !sb.size) return false;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  const union = sa.size + sb.size - inter;
  return union > 0 && inter / union >= 0.75;
}
// `agregar` mira también lo hecho en estos días, y nombra hasta tantos parecidos.
export const HECHO_RECIENTE_DIAS = 30;
const PARECIDOS_MAX = 3;
// Lo que corre solo (el modelo local, un hook, el cierre de un worker, un chequeo) no anota ideas por su cuenta: las ideas las anota una
// persona, un líder o un worker con `tablero agregar`. De acá salieron las cuatro iguales de «modelo local, sin revisar».
const ORIGENES_AUTOMATICOS = ["nightloop-ausente", "modelo-local", "hook", "doctor", "reparto", "repos-empujar"];
const RE_CLAVE_AUTOMATICA = /^(?:nlausente|hook|doctor|pa):/;
/** Una idea que nadie pidió: va a `ideas`, o es la tarea de «ideas de producto» del modelo local (que llegaba por la bandeja). */
export function esIdeaAutomatica(columna: string, origen: string, clave: string): boolean {
  if (columna === "ideas") return ORIGENES_AUTOMATICOS.includes(origen) || RE_CLAVE_AUTOMATICA.test(clave);
  return columna !== "espera-dueno" && clave.startsWith("nlausente:idea-");
}
// Orígenes cuyo espera-dueno es texto libre que el dueño lee, no una pregunta con botones: sin
// opciones entran igual. pa: la DECISION de una corrida (y sus preguntas, si el worker dio opciones).
// reparto: aviso de una cuenta (agy sin sesión). repos-empujar: repo con main divergido.
const ORIGENES_TEXTO_LIBRE = ["pa", "reparto", "repos-empujar"];
const LETRAS = "abcdefghijklmnopqrstuvwxyz"; // ids de las opciones, en orden
// Panel del Dell: cada llamada corta a PANEL_TIMEOUT_MS; resumen y listar esperan PANEL_TIMEOUT_LECTURA_MS y, con la marca
// `panel-caido` de hace menos de PANEL_VENTANA_MS, ni llaman (mismo criterio que el Python).
const PANEL_TIMEOUT_MS = 3000;
const PANEL_TIMEOUT_LECTURA_MS = 1500;
const PANEL_VENTANA_MS = 10 * 60 * 1000;
// Lo que el panel acepta en una decisión (panel-casa, servidor/panel_servidor.py: DEC_OPCION_MAX, DEC_OPCION_MAL y DEC_MAX_OPCIONES).
// Comas, punto y coma y comillas van bien. Mismos topes en motor/bin/tablero.
const PANEL_OPCION_MAX = 40;
const PANEL_OPCION_MAL = /[\x00-\x1f\x7f]/;
const PANEL_OPCIONES_MAX = 10;

// ------------------------------------------------------------------------------------------------ utilidades al estilo Python

const WS = "\\t\\n\\v\\f\\r \\x1c-\\x1f\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
const RE_WS = new RegExp(`[${WS}]+`, "g");
const RE_WS_BORDES = new RegExp(`^[${WS}]+|[${WS}]+$`, "g");
/** `str.strip()` */
const strip = (s: string) => s.replace(RE_WS_BORDES, "");
/** `" ".join(s.split())` */
const unirEspacios = (s: string) => strip(s).replace(RE_WS, " ");
/** Verdad de Python (`bool(x)`). */
const verdad = (x: unknown) => !(x === null || x === undefined || x === false || x === 0 || x === "" || (Array.isArray(x) && x.length === 0) || (typeof x === "object" && x !== null && !Array.isArray(x) && Object.keys(x).length === 0));
/** `str(x)` */
function strPy(x: unknown): string {
  if (x === null || x === undefined) return "None";
  if (x === true) return "True";
  if (x === false) return "False";
  if (typeof x === "object") return jsonPy(x);
  return String(x);
}
const esObjeto = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function recorte(txt: unknown, n: number): string {
  const t = unirEspacios(verdad(txt) ? String(txt) : "");
  const c = Array.from(t);
  return c.length <= n ? t : c.slice(0, n - 1).join("").replace(new RegExp(`[${WS}]+$`), "") + "…";
}

/** Como recorte, pero corta en un espacio: nunca deja una palabra por la mitad. */
function recortePalabra(txt: unknown, n: number): string {
  const t = unirEspacios(verdad(txt) ? String(txt) : "");
  const c = Array.from(t);
  if (c.length <= n) return t;
  let corte = c.slice(0, n);
  if (c[n] !== " " && corte.includes(" ")) corte = corte.slice(0, corte.lastIndexOf(" "));
  return corte.join("").replace(/[ ,;:]+$/, "") + "…";
}

// ---- fechas (hora local, como `datetime.now().astimezone()` y `date.today()`)

function isoLocal(d = new Date()): string {
  const off = -d.getTimezoneOffset();
  const s = off < 0 ? "-" : "+";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${s}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
}
const fechaLocal = (d: Date) => `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hoyStr = () => fechaLocal(new Date());

/** `datetime.fromisoformat(s)`: segundos desde la época y año-mes tal cual vienen escritos; null si no es una fecha ISO. */
function leerIso(s: unknown): { seg: number; ym: string; compacto: string } | null {
  if (typeof s !== "string") return null;
  const m = /^(\d{4})-?(\d\d)-?(\d\d)(?:[T ](\d\d)(?::?(\d\d))?(?::?(\d\d))?(?:[.,]\d+)?)?(Z|[+-]\d\d(?::?\d\d(?::?\d\d)?)?)?$/i.exec(strip(s) === s ? s : "\0");
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const [h, mi, se] = [m[4] ?? "0", m[5] ?? "0", m[6] ?? "0"];
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || Number(h) > 23 || Number(mi) > 59 || Number(se) > 59) return null;
  const compacto = `${m[1]}${m[2]}${m[3]}-${pad(Number(h))}${pad(Number(mi))}${pad(Number(se))}`;
  let seg: number;
  if (m[7]) {
    const z = m[7].toUpperCase();
    let off = 0;
    if (z !== "Z") {
      const t = z.replace(/[:]/g, "");
      off = (z[0] === "-" ? -1 : 1) * (Number(t.slice(1, 3)) * 3600 + Number(t.slice(3, 5) || 0) * 60 + Number(t.slice(5, 7) || 0));
    }
    seg = Date.UTC(y, mo - 1, d, Number(h), Number(mi), Number(se)) / 1000 - off;
  } else seg = new Date(y, mo - 1, d, Number(h), Number(mi), Number(se)).getTime() / 1000;
  return { seg, ym: `${m[1]}-${m[2]}`, compacto };
}

function edadSeg(s: number): string {
  s = Math.max(0, Math.trunc(s));
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 48 * 3600) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
function edad(iso: unknown): string {
  const f = leerIso(iso);
  return f ? edadSeg(Date.now() / 1000 - f.seg) : "?";
}

// ------------------------------------------------------------------------------------------------ registry

class Registro {
  private _proy: Entrada[] | null = null;
  private _rutas = new Map<unknown, string>();
  private ruta_: string;
  private home: string;
  constructor(ruta: string, home: string) {
    this.ruta_ = ruta;
    this.home = home;
  }

  get proyectos(): Entrada[] {
    if (this._proy === null) {
      try {
        const d = JSON.parse(readFileSync(this.ruta_, "utf8"));
        const lista = esObjeto(d) && Array.isArray(d.projects) ? d.projects : [];
        this._proy = lista.filter((p: unknown): p is Entrada => esObjeto(p) && verdad(p.name));
      } catch {
        this._proy = [];
      }
    }
    return this._proy;
  }

  /** Ruta real canónica, como proyecto-ruta: ~ expandido, archivo -> su carpeta, readlink -f. */
  ruta(p: Entrada): string {
    let r = this._rutas.get(p);
    if (r === undefined) {
      let x = verdad(p.path) ? String(p.path) : "";
      if (x === "~" || x.startsWith("~/")) x = this.home + x.slice(1);
      try {
        if (x && statSync(x).isFile()) x = path.dirname(x);
      } catch {
        /* no existe */
      }
      r = x ? (rutaReal(x) ?? realpathPy(x)) : "";
      this._rutas.set(p, r);
    }
    return r;
  }

  /** El slug de pa: basename de la ruta real en minúscula (carpeta de $PA_STATE y de pa/<slug>/*). */
  slug(p: Entrada): string {
    return slugDeNombre(path.basename(this.ruta(p)));
  }

  // Varios nombres con la MISMA carpeta son alias: el canónico es el primero.
  private canonico(p: Entrada): Entrada {
    const r = this.ruta(p);
    return this.proyectos.find((q) => this.ruta(q) === r) ?? p;
  }

  private static otrosNombres(p: Entrada): string[] {
    const v: unknown[] = [p.titulo];
    for (const k of ["alias", "aliases"]) {
      const x = p[k];
      v.push(...(Array.isArray(x) ? x : [x]));
    }
    return v.filter((a): a is string => typeof a === "string" && strip(a) !== "").map((a) => strip(a).toLowerCase());
  }

  /** -> [nombre canónico, entrada del registry o null, aviso o null]. */
  resolver(nombre: string | null | undefined): [string, Entrada | null, string | null] {
    const q = strip(nombre ?? "");
    if (!q) return ["", null, null];
    const ps = this.proyectos;
    const ql = q.toLowerCase();
    const conds: ((p: Entrada) => boolean)[] = [(p) => p.name === q, (p) => String(p.name).toLowerCase() === ql, (p) => this.slug(p) === ql, (p) => Registro.otrosNombres(p).includes(ql)];
    for (const cond of conds) {
      for (const p of ps) {
        if (cond(p)) {
          const c = this.canonico(p);
          return [c.name, c, null];
        }
      }
    }
    if (AREAS.includes(ql)) return [ql, null, null];
    const cands = ps.filter((p) => String(p.name).toLowerCase().includes(ql));
    const rutas = new Set(cands.map((p) => this.ruta(p)));
    if (rutas.size === 1) {
      const c = this.canonico(cands[0]!);
      return [c.name, c, null];
    }
    if (rutas.size > 1) return [q, null, `proyecto '${q}' es ambiguo (${cands.map((p) => p.name).join(", ")}); lo anoto tal cual`];
    return [q, null, `proyecto '${q}' no está en el registry ni es un área (${AREAS.join(", ")}); lo anoto igual`];
  }
}

/** `os.path.realpath` no estricto: resuelve lo que existe y deja el resto como está. */
function realpathPy(x: string): string {
  let abs = path.resolve(x);
  const cola: string[] = [];
  for (;;) {
    try {
      return path.join(realpathSync(abs), ...cola.reverse());
    } catch {
      const padre = path.dirname(abs);
      if (padre === abs) return path.resolve(x);
      cola.push(path.basename(abs));
      abs = padre;
    }
  }
}

const etapa = (ent: Record<string, unknown>) => ETAPAS[strip(strPyVacio(ent.estado)).toLowerCase()] ?? "?";
const strPyVacio = (x: unknown) => (verdad(x) ? String(x) : "");

// ------------------------------------------------------------------------------------------------ items

const abierto = (it: Item) => !CERRADAS.includes(it.columna);
const contestadoAnda = (it: Item) => it.respuesta?.anda === true;
/** Qué opciones rechazaría el panel y por qué ([] = entran todas). */
function opcionesQueElPanelRechaza(textos: string[]): string[] {
  const malas = textos.flatMap((t, i) => {
    const letras = [...t].length;
    const motivo = letras > PANEL_OPCION_MAX ? `tiene ${letras} letras y el tope es ${PANEL_OPCION_MAX}` : PANEL_OPCION_MAL.test(t) ? "tiene saltos de línea o caracteres de control" : "";
    return motivo ? [`la opción ${LETRAS[i]} («${t.replace(new RegExp(PANEL_OPCION_MAL, "g"), " ")}») ${motivo}`] : [];
  });
  if (textos.length > PANEL_OPCIONES_MAX) malas.push(`son ${textos.length} opciones y el tope es ${PANEL_OPCIONES_MAX}`);
  return malas;
}
const pospuesto = (it: Item, hoy = hoyStr()) => verdad(it.hasta) && String(it.hasta) > hoy;
const visible = (it: Item, hoy = hoyStr()) => abierto(it) && !pospuesto(it, hoy);
const idNum = (it: Item) => (typeof it.id === "number" ? it.id : verdad(it.id) ? Number(it.id) : 0);

function ponerColumna(it: Item, col: string, ts: string) {
  it.columna = col;
  if (CERRADAS.includes(col)) it.cerrado = verdad(it.cerrado) ? it.cerrado : ts;
  else it.cerrado = null;
}

/** Suma un renglón al detalle, salvo que ya lo diga: agregar dos veces lo mismo no lo repite. */
function sumarDetalle(it: Item, extra: string) {
  const antes = verdad(it.detalle) ? String(it.detalle) : "";
  if (extra && !antes.includes(extra)) it.detalle = (antes ? antes.replace(/\n+$/, "") + "\n" : "") + extra;
}

/** El item de esa clave: el abierto si hay; si no, el último cerrado (para reabrirlo). */
function porClave(items: Item[], clave: string): Item | null {
  let hallado: Item | null = null;
  for (const it of items) {
    if (it.clave === clave) {
      if (abierto(it)) return it;
      hallado = it;
    }
  }
  return hallado;
}

const textosOpciones = (it: Item): unknown[] => (Array.isArray(it.opciones) ? it.opciones : []).map((o: Item) => o.texto);
/** Lo que se le preguntó a la persona: si cambia, la respuesta que había era de otra cosa. */
const huellaPregunta = (it: Item) => JSON.stringify([it.titulo, it.titulo_simple ?? "", textosOpciones(it), tipoDe(it) === "prueba" ? it.prueba : ""]);

// ---- probar: un item por proyecto, plataforma y versión, con un renglón por PROBAR

const RE_VERSION = /^(v[0-9]+\.[0-9]+\.[0-9]+)(?![0-9])/;
const PLATAFORMAS = ["linux", "windows"];
const tituloProbar = (que: string, plat: string) => `Probar ${que} (${plat === "windows" ? "Windows" : "Linux"})`;
/** `prueba` = los renglones numerados, con su marca: lo que la interfaz de antes ya sabe mostrar. */
function ponerRenglones(it: Item) {
  it.prueba = (it.renglones as Item[]).map((r, i) => `${i + 1}. [${r.hecho ? "x" : " "}] ${r.texto}`).join("\n");
}

const linea = (it: Item) => [strPy(it.id), strPy(it.columna), verdad(it.proyecto) ? it.proyecto : "-", verdad(it.titulo) ? it.titulo : "", `(${edad(it.creado)})`].join("  ");

function ordenColumna(a: Item, b: Item): number {
  const ia = COLUMNAS.indexOf(a.columna);
  const ib = COLUMNAS.indexOf(b.columna);
  const ka = ia >= 0 ? ia : COLUMNAS.length;
  const kb = ib >= 0 ? ib : COLUMNAS.length;
  return ka - kb || idNum(a) - idNum(b);
}

/** proyecto -> su item `sigue` (el de clave sigue:<proyecto>, uno solo por proyecto). */
function sigueDe(items: Item[]): Map<unknown, Item> {
  const m = new Map<unknown, Item>();
  for (const it of items) if (abierto(it) && String(verdad(it.clave) ? it.clave : "").startsWith("sigue:")) m.set(it.proyecto, it);
  return m;
}

// ---- pregunta o prueba

function tipoDe(it: Item): string {
  return TIPOS.includes(it.tipo) ? it.tipo : verdad(it.prueba) ? "prueba" : "pregunta";
}
/** El item como sale en JSON (--json y vista.json): con `tipo` siempre. Al archivo no se escribe. */
const conTipo = (it: Item): Item => ({ ...it, tipo: tipoDe(it) });

function idOpcion(opciones: unknown, txt: unknown): string | null {
  const t = strip(String(txt)).toLowerCase();
  const ids = (Array.isArray(opciones) ? opciones : []).filter(esObjeto).map((o) => o.id as string);
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    return n >= 1 && n <= ids.length ? ids[n - 1]! : null;
  }
  return ids.includes(t) ? t : null;
}

function textoRespuesta(r: unknown): string {
  if (!esObjeto(r)) return strPy(r);
  const p: string[] = [];
  if ("anda" in r) p.push(verdad(r.anda) ? "anda" : "no anda");
  if (verdad(r.opcion)) p.push(`${strPy(r.opcion)}) ${verdad(r.opcion_texto) ? r.opcion_texto : ""}`.replace(new RegExp(`[${WS}]+$`), ""));
  if (verdad(r.texto)) p.push(String(r.texto));
  return p.join(" · ") + (verdad(r.fecha) ? `  (${strPy(r.fecha)})` : "");
}

function fechaArgDe(t: string): string | null | undefined {
  // AAAA-MM-DD (o AAAAMMDD) válida -> normalizada; si no, undefined
  const m = /^(\d{4})-?(\d\d)-?(\d\d)$/.exec(t);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1 || f.getUTCFullYear() !== y || f.getUTCMonth() !== mo - 1 || f.getUTCDate() !== d) return undefined;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

// ------------------------------------------------------------------------------------------------ el tablero

type Tx = { items: Item[]; cambio: boolean };

export class Tablero {
  home: string;
  dir: string;
  items: string;
  seq: string;
  archivo: string;
  vista: string;
  paState: string;
  registry: string;
  private _dueno: string | null = null;
  private _legadas: Set<string> | null = null;

  readonly env: Env;
  readonly io: Io;
  private leerStdin: () => string;

  readonly plat: Plataforma;

  constructor(env: Env, io: Io, leerStdin: () => string = () => readFileSync(0, "utf8"), plat: Plataforma = plataformaActual()) {
    this.env = env;
    this.io = io;
    this.leerStdin = leerStdin;
    this.plat = plat;
    this.home = homeDe(env, plat);
    this.dir = env.TABLERO_DIR || path.join(this.home, "tablero");
    this.items = path.join(this.dir, "items.jsonl");
    this.seq = path.join(this.dir, "seq");
    this.archivo = path.join(this.dir, "hecho");
    this.vista = vistaTablero(env, this.home, this.plat);
    this.paState = estadoPa(env, this.home, this.plat);
    this.registry = registroProyectos(env, this.home, this.plat);
  }

  aviso = (msg: string) => this.io.err(`tablero: ${msg}\n`);
  morir(msg: string, rc = 1): never {
    this.aviso(msg);
    throw new Salida(rc);
  }
  print = (s: string) => this.io.out(s + "\n");
  salidaJson = (d: unknown) => this.print(JSON.stringify(d, null, 1));
  registro = () => new Registro(this.registry, this.home);

  /** Nombre del dueño: TRAMA_DUENO -> `dueno` de perfil.json -> $USER con mayúscula inicial -> "el usuario". */
  get dueno(): string {
    if (this._dueno === null) {
      let n = strip(this.env.TRAMA_DUENO ?? "");
      if (!n) {
        const perfil = this.env.TRAMA_PERFIL || caminoDe(this.plat).join(configTrama(this.env, this.home, this.plat), "perfil.json");
        try {
          const j = JSON.parse(readFileSync(perfil, "utf8"));
          n = strip(esObjeto(j) && verdad(j.dueno) ? String(j.dueno) : "");
        } catch {
          n = "";
        }
      }
      if (!n) {
        const u = strip(this.env.USER ?? (this.plat === "win32" ? this.env.USERNAME : "") ?? "");
        n = u.slice(0, 1).toUpperCase() + u.slice(1);
      }
      this._dueno = n || "el usuario";
    }
    return this._dueno;
  }
  /** Texto con {D} = nombre del dueño; "a el usuario" y "de el usuario" quedan como "al" y "del". */
  D = (t: string) => t.replaceAll("{D}", this.dueno).replaceAll(" a el usuario", " al usuario").replaceAll(" de el usuario", " del usuario");
  /** La ayuda copiada del Python trae «ZZZZZ» donde va el dueño. */
  ayuda = (t: string) => this.D(t.replaceAll(MARCA_DUENO, "{D}"));

  /** Nombres viejos de la columna del dueño (`espera-<su nombre>`): se leen como espera-dueno. */
  private get legadas(): Set<string> {
    if (this._legadas === null) {
      const s = new Set<string>();
      for (const n of [this.dueno, this.env.USER ?? ""]) if (n) s.add("espera-" + n.toLowerCase());
      s.delete("espera-el usuario");
      this._legadas = s;
    }
    return this._legadas;
  }
  colCanon = (c: string) => (this.legadas.has(c) ? "espera-dueno" : c);
  colArg = (s: string) => this.colCanon(strip(s));

  // ---- fechas con error de uso

  /** AAAA-MM-DD, hoy, mañana, +3d, +2s (semanas). `ya` la borra (devuelve null). */
  fechaArg(txt: string): string | null {
    const t = strip(txt).toLowerCase();
    if (["", "ya", "nunca", "-"].includes(t)) return null;
    if (t === "hoy") return hoyStr();
    const sumar = (dias: number) => {
      const d = new Date();
      d.setDate(d.getDate() + dias);
      return fechaLocal(d);
    };
    if (t === "mañana" || t === "manana") return sumar(1);
    if (t.length > 2 && t[0] === "+" && "ds".includes(t[t.length - 1]!) && /^\d+$/.test(t.slice(1, -1))) return sumar(Number(t.slice(1, -1)) * (t.endsWith("s") ? 7 : 1));
    const f = fechaArgDe(t);
    if (f) return f;
    return this.morir(`fecha inválida: '${txt}' (AAAA-MM-DD, hoy, mañana, +3d, +2s)`, 2);
  }

  /** El texto de --detalle-archivo / --prueba-archivo / --sumar-archivo (`-` = stdin). */
  leerTexto(ruta: string, que: string): string {
    try {
      const bytes = ruta === "-" ? Buffer.from(this.leerStdin(), "utf8") : readFileSync(ruta);
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\n+|\n+$/g, "");
    } catch (e) {
      return this.morir(`${que}: no pude leer ${ruta}: ${errorPy(e, ruta)}`, 2);
    }
  }
  /** --<campo> o --<campo>-archivo (uno solo de los dos); null si no vino ninguno. */
  textoOArchivo(a: Item, campo: string): string | null {
    const directo = a[campo] ?? null;
    const archivo = a[campo + "_archivo"] ?? null;
    if (directo !== null && archivo !== null) this.morir(`${a.cmd}: --${campo} y --${campo}-archivo no van juntos`, 2);
    return archivo !== null ? this.leerTexto(archivo, `--${campo}-archivo`) : directo;
  }

  canon(reg: Registro, nombre: string): string {
    const [c, , av] = reg.resolver(nombre);
    if (av) this.aviso(av);
    return c;
  }

  // ---- leer y escribir

  leerJsonl(ruta: string, estricto = false): Item[] {
    const items: Item[] = [];
    let texto: string;
    try {
      texto = readFileSync(ruta, "utf8");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return items;
      throw e;
    }
    texto.split(/\r\n|\r|\n/).forEach((crudo, k) => {
      const l = strip(crudo);
      if (!l) return;
      let it: unknown;
      try {
        it = JSON.parse(l);
        if (!esObjeto(it)) throw new Error("no es un objeto");
        if (typeof it.columna === "string") it.columna = this.colCanon(it.columna);
      } catch {
        // Reescribir sin esa línea la perdería para siempre: el que escribe se niega.
        if (estricto) this.morir(`${ruta}:${k + 1}: línea que no es un item JSON; no escribo para no perderla`);
        this.aviso(`${ruta}:${k + 1}: línea que no es un item JSON, la salteo`);
        return;
      }
      items.push(it as Item);
    });
    return items;
  }
  leerItems = (estricto = false) => this.leerJsonl(this.items, estricto);

  leerArchivo(mes?: string): Item[] {
    let nombres: string[];
    try {
      nombres = readdirSync(this.archivo).filter((x) => x.endsWith(".jsonl")).sort();
    } catch {
      return [];
    }
    const items: Item[] = [];
    for (const x of nombres) if (mes === undefined || x === `${mes}.jsonl`) items.push(...this.leerJsonl(path.join(this.archivo, x)));
    return items;
  }

  escribirAtomico(ruta: string, texto: string, fsync = true) {
    const tmp = `${ruta}.${process.pid}.tmp`;
    try {
      const fd = openSync(tmp, "w");
      try {
        writeSync(fd, texto);
        if (fsync) fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      conReintentoSync(() => renameSync(tmp, ruta));
    } catch (e) {
      rmSync(tmp, { force: true });
      throw e;
    }
  }

  /** Primera escritura: ~/tablero es un repo git propio. Se llama con el lock tomado. */
  private async prepararRepo() {
    if (existsSync(path.join(this.dir, ".git")) && statSync(path.join(this.dir, ".git")).isDirectory()) return;
    const gi = path.join(this.dir, ".gitignore");
    if (!existsSync(gi)) this.escribirAtomico(gi, ".lock\n*.tmp\nvista.json\n", false);
    await git(["init", "-q", this.dir], { env: this.env, timeoutMs: 20_000 }).catch(() => {});
  }

  /** Lock exclusivo, items leídos adentro del lock y, si hubo cambio, items + vista reescritos. */
  async escritura<T>(f: (tx: Tx) => T | Promise<T>): Promise<T> {
    mkdirSync(this.archivo, { recursive: true });
    const archivoLock = path.join(this.dir, ".lock");
    closeSync(openSync(archivoLock, "a"));
    const lock = await tomar(archivoLock, { esperarMs: Infinity });
    try {
      await this.prepararRepo();
      const tx: Tx = { items: this.leerItems(true), cambio: false };
      const r = await f(tx);
      if (tx.cambio) {
        this.escribirAtomico(this.items, tx.items.map((it) => jsonPy(it) + "\n").join(""));
        this.escribirVista(tx.items);
      }
      return r;
    } finally {
      await lock?.liberar();
    }
  }

  /** Número incremental que no se reusa: `seq` sobrevive a que `archivar` saque los ids altos. */
  nuevoId(items: Item[]): number {
    let n = 0;
    try {
      const v = enteroPy(strip(readFileSync(this.seq, "utf8")) || "0");
      if (v !== null) n = v;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") {
        // sin seq (borrado a mano): que tampoco se reuse un id que ya está archivado
        for (const it of this.leerArchivo()) if (Number.isInteger(it.id)) n = Math.max(n, it.id);
      }
    }
    n = Math.max(n, ...items.filter((it) => Number.isInteger(it.id)).map((it) => it.id as number)) + 1;
    this.escribirAtomico(this.seq, `${n}\n`);
    return n;
  }

  buscar(items: Item[], i: number): Item {
    return items.find((it) => it.id === i) ?? this.morir(`no hay item ${i}`);
  }

  /** El item como sale en JSON (`--json` y vista.json): con `tipo` siempre y la ruta entera de sus fotos. Al archivo no se escribe. */
  private publico = (it: Item): Item => conRutas(conTipo(it), this.dir);

  // ---- las fotos de una pregunta (tablero-fotos.ts)

  /** `--imagen` y `--opcion-imagen`, ya leídas y achicadas (antes del lock: es lo que tarda). Una ruta que no sirve corta acá. */
  private leerFotos(a: Item): Fotos {
    const una = (ruta: string): FotoLista | null => {
      if (!strip(ruta)) return null;
      try {
        return prepararFoto(strip(ruta), this.home);
      } catch (e) {
        if (e instanceof ErrorFoto) return this.morir(`${a.cmd}: ${e.message}`, 2);
        throw e;
      }
    };
    const f: Fotos = { opciones: [] };
    if ((a.imagen ?? null) !== null) f.entera = una(a.imagen);
    for (const x of (a.opcion_imagen ?? []) as string[]) {
      const k = x.indexOf("=");
      if (k < 1) this.morir(`${a.cmd}: --opcion-imagen va como <letra>=<ruta> (vino '${x}')`, 2);
      f.opciones.push([x.slice(0, k), una(x.slice(k + 1))]);
    }
    return f;
  }

  /** Pone las fotos en el item (una ruta vacía la saca). Con `guardar`, además deja las copias en la carpeta. */
  private ponerFotos(it: Item, f: Fotos, cmd: string, guardar: boolean) {
    const poner = (o: Item, letra: string, x: FotoLista | null) => {
      if (!x) return void delete o.imagen;
      const ruta = `${it.id}-${letra}-${x.huella}.${x.ext}`;
      if (guardar) guardarFoto(this.dir, ruta, x.datos);
      o.imagen = { ruta, ancho: x.ancho, alto: x.alto };
    };
    const ops: Item[] = Array.isArray(it.opciones) ? it.opciones : [];
    const pares = f.opciones.map(([letra, x]): [Item, FotoLista | null] => {
      const id = idOpcion(ops, letra);
      const o = id === null ? undefined : ops.find((o) => o.id === id);
      return [o ?? this.morir(`${cmd}: --opcion-imagen '${letra}' no es una de las opciones (${ops.map((o) => o.id).join(", ") || "ninguna"})`, 2), x];
    });
    if (f.entera !== undefined) poner(it, "p", f.entera);
    for (const [o, x] of pares) poner(o, o.id, x);
  }

  // ---- pregunta o prueba: opciones, respuesta

  private armarOpciones(textos: string[], cmd: string) {
    if (textos.length > LETRAS.length) this.morir(`${cmd}: demasiadas opciones (${textos.length}; hasta ${LETRAS.length})`, 2);
    const ops = textos.map((t, i) => ({ id: LETRAS[i]!, texto: unirEspacios(t) }));
    if (ops.some((o) => !o.texto)) this.morir(`${cmd}: una --opcion está vacía`, 2);
    return ops;
  }

  /** --tipo, --simple, --contexto, --opcion y --defecto sobre un item. Sólo toca lo que vino; valida antes de cambiar nada. */
  poner_pregunta(it: Item, a: Item) {
    let opciones: { id: string; texto: string }[] | null = a.opcion !== null && a.opcion !== undefined ? this.armarOpciones(a.opcion, a.cmd) : null;
    if (a.sin_opciones) {
      if (opciones || (a.defecto ?? null) !== null) this.morir(`${a.cmd}: --sin-opciones no va con --opcion ni con --defecto`, 2);
      opciones = [];
    }
    let defecto: string | null = null;
    if ((a.defecto ?? null) !== null) {
      const finales = opciones === null ? it.opciones : opciones;
      defecto = idOpcion(finales, a.defecto);
      if (defecto === null) {
        const hay = (Array.isArray(finales) ? finales : []).map((o: Item) => o.id).join(", ") || "ninguna";
        this.morir(`${a.cmd}: --defecto '${a.defecto}' no es una de las opciones (${hay})`, 2);
      }
    }
    if ((a.tipo ?? null) !== null) it.tipo = a.tipo;
    for (const [k, v0] of [["titulo_simple", a.simple], ["contexto", a.contexto]] as const) {
      if (v0 === null || v0 === undefined) continue;
      const v = k === "titulo_simple" ? unirEspacios(v0) : strip(v0);
      if (v) it[k] = v;
      else delete it[k];
    }
    if (opciones !== null) {
      // Reemplazo entero: los ids se reparten de nuevo, así que el por_defecto de antes ya no apunta a lo mismo y se va.
      delete it.por_defecto;
      if (opciones.length) it.opciones = opciones;
      else delete it.opciones;
    }
    if (defecto !== null) it.por_defecto = defecto;
  }

  // ---- git y estado de pa (sólo lectura)

  /** pedidos: {clave: [ruta, args]}. Lanza todos juntos; -> {clave: stdout o null si falló}. */
  async gitVarios<K>(pedidos: Map<K, [string, string[]]>): Promise<Map<K, string | null>> {
    // GIT_OPTIONAL_LOCKS=0: `git status` no refresca el índice ni deja index.lock en un repo donde puede haber un worker commiteando.
    const env = { ...this.env, GIT_OPTIONAL_LOCKS: "0" };
    const claves = [...pedidos.keys()];
    const res = await Promise.all(claves.map((k) => git(["-C", pedidos.get(k)![0], ...pedidos.get(k)![1]], { env, timeoutMs: 15_000 })));
    return new Map(claves.map((k, i) => [k, res[i]!.codigo === 0 && !res[i]!.error ? res[i]!.salida : null]));
  }
  /** Como gitVarios pero de a tandas: para recorrer los 64 repos sin lanzar 64 git juntos. */
  async gitMuchos<K>(pedidos: Map<K, [string, string[]]>): Promise<Map<K, string | null>> {
    const out = new Map<K, string | null>();
    const claves = [...pedidos.keys()];
    for (let i = 0; i < claves.length; i += 16) {
      const tanda = new Map(claves.slice(i, i + 16).map((k) => [k, pedidos.get(k)!] as [K, [string, string[]]]));
      for (const [k, v] of await this.gitVarios(tanda)) out.set(k, v);
    }
    return out;
  }

  leerHilo(ruta: string): Record<string, string> {
    const d: Record<string, string> = {};
    try {
      for (const l of readFileSync(ruta, "utf8").split(/\r\n|\r|\n/)) {
        const i = l.indexOf("=");
        if (i >= 0) d[l.slice(0, i)] = l.slice(i + 1);
      }
    } catch {
      /* sin hilo */
    }
    return d;
  }

  /** id -> última fila de integradas.tsv (la última fila de un id manda). */
  leerIntegradas(): Map<string, string[]> {
    const ult = new Map<string, string[]>();
    try {
      for (const l of readFileSync(path.join(this.paState, "integradas.tsv"), "utf8").split(/\r\n|\r|\n/)) {
        const c = l.split("\t");
        if (c.length >= 10 && c[0] !== "fecha") ult.set(c[1]!, c);
      }
    } catch {
      /* sin integradas */
    }
    return ult;
  }

  private pidVivoArchivo(ruta: string): boolean {
    return pidsDeCorridas([ruta]).get(ruta) !== null;
  }

  /** La corrida `cid` de `slug` sigue viva: su `<id>.pid` (sólo --async lo escribe) o un `.running` con ese id y un pid vivo. */
  corridaViva(slug: string, cid: string): boolean {
    if (this.pidVivoArchivo(path.join(this.paState, slug, cid + ".pid"))) return true;
    let nombres: string[] = [];
    try {
      nombres = readdirSync(this.paState);
    } catch {
      return false;
    }
    const esDeSlug = (n: string) => n === `${slug}.running` || (n.startsWith(`${slug}@`) && n.endsWith(".running")) || (n.startsWith(`${slug}.leer-`) && n.endsWith(".running"));
    for (const n of nombres.filter(esDeSlug)) {
      const campos: Record<string, string> = {};
      try {
        for (const l of readFileSync(path.join(this.paState, n), "utf8").split(/\r\n|\r|\n/)) {
          const i = l.indexOf("=");
          const k = i >= 0 ? l.slice(0, i) : l;
          if (!(k in campos)) campos[k] = i >= 0 ? l.slice(i + 1) : "";
        }
      } catch {
        continue;
      }
      if (campos.id !== cid) continue;
      if (pidDeRunning(path.join(this.paState, n)) !== null) return true;
    }
    return false;
  }

  /** Primera oración del RESULTADO de una corrida (`.result` de su JSON), o "" si no hay. */
  primeraOracionResultado(rutaJson: string): string {
    let res: unknown;
    try {
      if (statSync(rutaJson).size > 8 << 20) return "";
      const j = JSON.parse(readFileSync(rutaJson, "utf8"));
      if (!esObjeto(j)) return "";
      res = j.result;
    } catch {
      return "";
    }
    if (typeof res !== "string") return "";
    let ini: number | null = null;
    for (const m of res.matchAll(ENCABEZADO)) if (m[1] === "RESULTADO") ini = m.index + m[0].length; // el último manda, como en `campo_de` de pa
    if (ini === null) return "";
    let t = res.slice(ini);
    let m = ENCABEZADO_UNO.exec(t);
    if (m) t = t.slice(0, m.index);
    m = OTRO_CAMPO.exec(t); // todo en una línea: "RESULTADO: listo. ARCHIVOS: ninguno."
    if (m) t = t.slice(0, m.index);
    t = unirEspacios(t.replaceAll("**", ""));
    m = FIN_ORACION.exec(t);
    if (m) t = t.slice(0, m.index + m[0].length);
    return recortePalabra(t, TITULO_MAX);
  }

  /** Qué se integró, en una oración: el RESULTADO de la última corrida de esa rama anterior a la integración. "" si ninguna lo tiene. */
  tituloIntegrada(slug: string, cid: string, fechaIso: string): string {
    const d = path.join(this.paState, slug);
    const tope = leerIso(fechaIso)?.compacto ?? "9";
    const ids = [cid];
    try {
      // los ids ordenan por fecha: sólo hace falta abrir los .hilo de después de la dueña
      for (const x of readdirSync(d).sort()) {
        if (x.endsWith(".hilo") && cid < x.slice(0, -5) && x.slice(0, 15) <= tope && this.leerHilo(path.join(d, x)).origen === cid) ids.push(x.slice(0, -5));
      }
    } catch {
      /* sin carpeta */
    }
    for (const i of ids.reverse()) {
      const t = this.primeraOracionResultado(path.join(d, i + ".json"));
      if (t) return t;
    }
    return "";
  }

  /** Últimas n corridas de pa del proyecto: fecha, tarea y en qué terminó. */
  corridas(slug: string, n = 3) {
    const d = path.join(this.paState, slug);
    let nombres: string[];
    try {
      nombres = readdirSync(d).filter((x) => x.endsWith(".hilo")).sort().reverse().slice(0, n);
    } catch {
      return [];
    }
    const integ = nombres.length ? this.leerIntegradas() : new Map<string, string[]>();
    return nombres.map((x) => {
      const cid = x.slice(0, -5);
      const h = this.leerHilo(path.join(d, x));
      const fila = integ.get(cid);
      let res: string;
      if (fila) res = fila[9]!;
      else if (!("decision_nada" in h)) res = this.corridaViva(slug, cid) ? "en curso" : "sin resultado";
      else if (h.decision_nada === "0") res = "espera decisión" + (h.decision ? `: ${recorte(h.decision, 80)}` : "");
      else if (h.leer === "1") res = "consulta";
      else res = h.rama ? "sin integrar" : "ok";
      const f = /^\d{8}/.test(cid) ? `${cid.slice(0, 4)}-${cid.slice(4, 6)}-${cid.slice(6, 8)}` : "?";
      return { id: cid, fecha: f, tarea: recorte(h.tarea ?? "", 70), resultado: res };
    });
  }

  /** Ramas pa/* de un repo leyendo sus refs del disco, sin lanzar git. */
  ramasPaEnDisco(ruta: string): string[] {
    let g = path.join(ruta, ".git");
    try {
      if (statSync(g).isFile()) {
        // worktree o submódulo: `gitdir: <ruta>` y, adentro, `commondir`
        g = path.resolve(ruta, strip(readFileSync(g, "utf8").split("gitdir:")[1] ?? "\0"));
        try {
          g = path.resolve(g, strip(readFileSync(path.join(g, "commondir"), "utf8")));
        } catch {
          /* sin commondir */
        }
      } else if (!statSync(g).isDirectory()) return [];
    } catch {
      return [];
    }
    const heads = path.join(g, "refs", "heads");
    const nombres = new Set<string>();
    const caminar = (d: string) => {
      let ents;
      try {
        ents = readdirSync(d, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of ents) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) caminar(p);
        else if (!e.name.endsWith(".lock")) nombres.add(path.relative(heads, p).split(path.sep).join("/"));
      }
    };
    caminar(path.join(heads, "pa"));
    const pk = path.join(g, "packed-refs");
    try {
      if (statSync(pk).size < 4 << 20) {
        for (const l of readFileSync(pk, "utf8").split(/\r\n|\r|\n/)) if (l.includes(" refs/heads/pa/")) nombres.add(strip(l.slice(l.indexOf(" ") + 1)).slice("refs/heads/".length));
      }
    } catch {
      /* sin packed-refs */
    }
    return [...nombres].sort();
  }

  /** pa/<slug>/<id> con su worker vivo: todavía no es una rama que espere integración. */
  ramaEnCurso(rama: string): boolean {
    const p = rama.split("/");
    return p.length === 3 && this.corridaViva(p[1]!, p[2]!);
  }

  /** Ramas pa/* sin mergear de todos los proyectos. Git sólo en los repos que tienen alguna. */
  async ramasSinIntegrar(reg: Registro): Promise<string[]> {
    const pedidos = new Map<string, [string, string[]]>();
    for (const p of reg.proyectos) {
      const r = reg.ruta(p);
      if (r && !pedidos.has(r) && this.ramasPaEnDisco(r).length) pedidos.set(r, [r, ["branch", "--no-merged", "HEAD", "--list", "pa/*", "--format=%(refname:short)"]]);
    }
    const ramas: string[] = [];
    for (const o of (await this.gitVarios(pedidos)).values()) ramas.push(...strip(o ?? "").split(RE_WS).filter((x) => x && !this.ramaEnCurso(x)));
    return ramas.sort();
  }

  // ---- vista.json

  /** Los proyectos retirados del registry, sin git: nombre, descripción, abiertos y su sigue. */
  filasRetirados(reg: Registro, items: Item[], sg: Map<unknown, Item>, hoy: string) {
    const abiertos = new Map<string, number>();
    for (const it of items) if (visible(it, hoy)) abiertos.set(it.proyecto || "", (abiertos.get(it.proyecto || "") ?? 0) + 1);
    const filas: { proyecto: string; etapa: string; dias: null; abiertos: number; sigue: unknown; desc: string }[] = [];
    const rutas = new Set<string>();
    for (const p of reg.proyectos) {
      const r = reg.ruta(p);
      if (etapa(p) !== "retirado" || rutas.has(r)) continue;
      rutas.add(r);
      filas.push({ proyecto: p.name, etapa: "retirado", dias: null, abiertos: abiertos.get(p.name) ?? 0, sigue: sg.get(p.name)?.titulo ?? null, desc: verdad(p.desc) ? String(p.desc) : "" });
    }
    return filas;
  }

  /** Lo de `datos_hoy` que no necesita git: integradas y cerrados. */
  private datosHoyBase(items: Item[], fecha: string, conArchivo: boolean) {
    const integradas: Item[] = [];
    for (const [cid, c] of this.leerIntegradas()) {
      if (c[9] === "integrada" && c[0]!.slice(0, 10) === fecha) {
        const h = this.leerHilo(path.join(this.paState, c[2]!, cid + ".hilo"));
        integradas.push({ id: cid, proyecto: c[2], hora: c[0]!.slice(11, 16), titulo: this.tituloIntegrada(c[2]!, cid, c[0]!) || recorte(h.tarea ?? "", 80), commits: /^\d+$/.test(c[7]!) ? Number(c[7]) : 0 });
      }
    }
    integradas.sort((x, y) => (x.hora < y.hora ? -1 : x.hora > y.hora ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const vistos = new Set<unknown>();
    const cerrados: Item[] = [];
    for (const it of [...items, ...(conArchivo ? this.leerArchivo(fecha.slice(0, 7)) : [])]) {
      if (strPy(verdad(it.cerrado) ? it.cerrado : "").slice(0, 10) === fecha && !vistos.has(it.id)) {
        vistos.add(it.id);
        cerrados.push(it);
      }
    }
    return { fecha, integradas, cerrados: cerrados.map(this.publico) } as { fecha: string; integradas: Item[]; cerrados: Item[]; commits?: Record<string, number> };
  }

  async datosHoy(reg: Registro, items: Item[], fecha: string) {
    const d = this.datosHoyBase(items, fecha, true);
    const pedidos = new Map<string, [string, string[]]>();
    const rutas = new Set<string>();
    for (const p of reg.proyectos) {
      const r = reg.ruta(p);
      if (r && !rutas.has(r) && statSyncDir(r)) {
        rutas.add(r);
        // `-- .`: un proyecto que es una subcarpeta de un repo cuenta sólo lo suyo
        pedidos.set(p.name, [r, ["rev-list", "--count", `--since=${fecha} 00:00:00`, `--until=${fecha} 23:59:59`, "HEAD", "--", "."]]);
      }
    }
    d.commits = {};
    for (const [k, v] of await this.gitMuchos(pedidos)) if (v && /^\d+$/.test(strip(v)) && Number(strip(v)) > 0) d.commits[k] = Number(strip(v));
    return d as typeof d & { commits: Record<string, number> };
  }

  /** Lo que leen el QML de Shark y Trama. Se regenera en cada escritura, con el lock tomado. */
  escribirVista(items: Item[]) {
    const hoy = hoyStr();
    const columnas: Record<string, Item[]> = {};
    for (const c of COLUMNAS) if (!CERRADAS.includes(c)) columnas[c] = [];
    const posp: Item[] = [];
    for (const it of [...items].sort(ordenColumna)) {
      if (!abierto(it)) continue;
      if (pospuesto(it, hoy)) posp.push(this.publico(it));
      else if (it.columna in columnas) columnas[it.columna]!.push(this.publico(it));
    }
    const h = this.datosHoyBase(items, hoy, false);
    const cont: Record<string, number> = {};
    for (const [c, v] of Object.entries(columnas)) cont[c] = v.length;
    cont.abiertos = Object.values(columnas).reduce((s, v) => s + v.length, 0);
    cont.pospuestos = posp.length;
    cont.cerrados_hoy = h.cerrados.length;
    cont.integradas_hoy = h.integradas.length;
    const hecho = items.filter((it) => it.columna === "hecho").sort((x, y) => (String(verdad(y.cerrado) ? y.cerrado : "") < String(verdad(x.cerrado) ? x.cerrado : "") ? -1 : String(verdad(y.cerrado) ? y.cerrado : "") > String(verdad(x.cerrado) ? x.cerrado : "") ? 1 : idNum(y) - idNum(x)));
    const sg = sigueDe(items);
    const retirados = this.filasRetirados(this.registro(), items, sg, hoy).map((f) => ({ proyecto: f.proyecto, desc: f.desc, abiertos: f.abiertos, sigue: f.sigue }));
    const sigue: Record<string, unknown> = {};
    for (const [p, it] of sg) sigue[strPy(p) === "None" ? "null" : String(p)] = { id: it.id ?? null, titulo: it.titulo ?? null, head: it.head ?? null, tocado: it.tocado ?? null };
    const v = {
      version: VISTA_VERSION,
      generado: isoLocal(),
      contadores: cont,
      columnas,
      sigue,
      hoy: h,
      // lo de acá abajo se sumó después (version 1): no está en `columnas` ni en `contadores`
      pospuestos: posp.sort((x, y) => (String(x.hasta) < String(y.hasta) ? -1 : String(x.hasta) > String(y.hasta) ? 1 : idNum(x) - idNum(y))),
      hecho: hecho.slice(0, VISTA_HECHO_MAX).map(this.publico),
      retirados,
    };
    try {
      mkdirSync(path.dirname(this.vista), { recursive: true });
      this.escribirAtomico(this.vista, jsonPy(v), false);
    } catch (e) {
      this.aviso(`no pude escribir la vista ${this.vista}: ${(e as NodeJS.ErrnoException).message}`);
    }
  }

  // ------------------------------------------------------------------------------------------ panel del Dell

  /** Panel del Dell (panel-casa): las decisiones con opciones llegan al celular con botones. Igual que el Python. */
  private get panelOn(): boolean {
    // Con otro TABLERO_DIR (una prueba, un ensayo) no se habla con el panel de verdad: sólo con el que diga TABLERO_PANEL_URL.
    return this.env.TABLERO_PANEL !== "0" && (!!this.env.TABLERO_PANEL_URL || this.dirDeSiempre());
  }
  /** ¿`dir` es el ~/tablero del usuario? El home sale del sistema y no de $HOME: una prueba con HOME de mentira tampoco cuenta. */
  private dirDeSiempre(): boolean {
    let casa: string;
    try {
      casa = os.userInfo().homedir;
    } catch {
      return false;
    }
    // Sólo se comparan las rutas: ni se mira el disco.
    return path.resolve(this.dir) === path.resolve(casa, "tablero");
  }
  private get panelUrl(): string {
    return (this.env.TABLERO_PANEL_URL || "http://100.112.210.22:8787").replace(/\/+$/, "");
  }
  /** Marca de «el panel no contesta»: vive junto a la vista (~/.local/state/tablero/panel-caido por defecto). */
  private get marca(): string {
    return path.join(path.dirname(this.vista), "panel-caido");
  }
  private panelCaidoReciente(): boolean {
    try {
      return statSync(this.marca).mtimeMs > Date.now() - PANEL_VENTANA_MS;
    } catch {
      return false;
    }
  }
  private marcarCaido() {
    try {
      mkdirSync(path.dirname(this.marca), { recursive: true });
      writeFileSync(this.marca, isoLocal() + "\n");
    } catch {
      /* sin marca el tablero sigue igual: sólo se pierde el atajo */
    }
  }
  private borrarMarca() {
    try {
      rmSync(this.marca, { force: true });
    } catch {
      /* idem */
    }
  }

  /** Una llamada al panel. null si está apagado, no contesta en `timeoutMs` o falla la red (o responde 5xx: se marca
   *  como caído). Un 2xx borra la marca. Nunca tira error. */
  private async panelLlamar(metodo: string, ruta: string, cuerpo?: unknown, timeoutMs = PANEL_TIMEOUT_MS): Promise<{ status: number; json: unknown } | null> {
    if (!this.panelOn) return null;
    let res: { status: number; json: unknown } | null = null;
    try {
      const r = await fetch(this.panelUrl + ruta, {
        method: metodo,
        headers: { "Content-Type": "application/json", "X-Panel": "1" },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const raw = await r.text();
      let json: unknown = null;
      try {
        json = raw.trim() ? JSON.parse(raw) : null;
      } catch {
        json = null;
      }
      res = { status: r.status, json };
    } catch {
      res = null;
    }
    if (res === null || res.status >= 500) this.marcarCaido();
    else if (res.status >= 200 && res.status < 300) this.borrarMarca();
    return res;
  }

  private origenPanel(): string {
    return os.hostname().toLowerCase().includes("laptop") ? "laptop" : "pc";
  }

  private decisionPendiente(it: Item): boolean {
    return it.columna === "espera-dueno" && tipoDe(it) === "pregunta" && Array.isArray(it.opciones) && it.opciones.length > 0 && !verdad(it.respuesta);
  }

  /** Con el lock tomado: permite volver a mandar la pregunta si se reabre. */
  private desmarcarPanel(it: Item): boolean {
    if (it.panel !== "enviado") return false;
    delete it.panel;
    return true;
  }

  private async retirarDelPanel(id: number) {
    await this.panelLlamar("POST", `/api/decisiones/${this.origenPanel()}/${id}/retirar`);
  }

  /** POST de la decisión. Fuera del lock (puede tardar hasta 3 s). Con 200 queda `panel: enviado`. */
  async mandarAlPanel(it: Item) {
    if (!this.panelOn || !this.decisionPendiente(it) || it.panel === "enviado") return;
    const malas = opcionesQueElPanelRechaza((it.opciones as Item[]).map((o) => String(o.texto)));
    if (malas.length) return this.avisarNoMandada(it, malas.join("; "));
    const titulo = verdad(it.titulo_simple) ? it.titulo_simple : it.titulo;
    const r = await this.panelLlamar("POST", "/api/decisiones", {
      origen: this.origenPanel(),
      id: it.id,
      titulo: recorte(verdad(it.proyecto) ? `${it.proyecto}: ${titulo}` : titulo, 120),
      opciones: (it.opciones as Item[]).map((o) => o.texto),
    });
    if (r?.status === 200) {
      const pendiente = await this.escritura((tx) => {
        const x = tx.items.find((y) => y.id === it.id);
        if (!x || !this.decisionPendiente(x)) return false;
        x.panel = "enviado";
        tx.cambio = true;
        return true;
      });
      // El item pudo cerrarse mientras el POST estaba en vuelo.
      if (!pendiente) await this.retirarDelPanel(it.id);
    } else if (r?.status === 400) {
      const motivo = (r.json as { error?: unknown } | null)?.error;
      this.avisarNoMandada(it, `el panel contestó 400${typeof motivo === "string" ? `: ${motivo}` : ""}`);
    }
  }

  private avisarNoMandada(it: Item, motivo: string) {
    this.aviso(`#${strPy(it.id)} quedó guardada pero NO se mandó al celular: ${motivo}`);
  }

  /** GET de lo que el usuario tocó en el panel. `lectura` (resumen, listar): 1,5 s y no llama si la marca es reciente.
   *  Cada respuesta se guarda como `responder <id> <opción>` si el item sigue abierto y sin respuesta; después se retira
   *  del panel (también las que ya no aplican). Devuelve los ids guardados, o null si el panel no contestó. */
  async traerRespuestas(lectura = false): Promise<number[] | null> {
    if (lectura && this.panelCaidoReciente()) return null;
    const origen = this.origenPanel();
    const r = await this.panelLlamar("GET", "/api/decisiones?" + new URLSearchParams({ origen, respondidas: "1" }), undefined, lectura ? PANEL_TIMEOUT_LECTURA_MS : PANEL_TIMEOUT_MS);
    if (r === null || r.status !== 200 || !Array.isArray(r.json)) return null;
    const recibidas: [number, string][] = [];
    for (const x of r.json) {
      if (!esObjeto(x)) continue;
      const id = Number(x.id);
      if (!Number.isInteger(id)) continue;
      recibidas.push([id, x.opcion === null || x.opcion === undefined ? "" : String(x.opcion)]);
    }
    const guardadas: number[] = [];
    if (recibidas.length) {
      await this.escritura((tx) => {
        for (const [rid, opcion] of recibidas) {
          const it = tx.items.find((x) => x.id === rid);
          const dicho = unirEspacios(opcion);
          if (!it || !abierto(it) || "respuesta" in it || !dicho) continue;
          // El panel devuelve el TEXTO de la opción que se tocó (la letra sólo si no es texto de ninguna). `panel_viejo`: el aviso
          // que hay en el celular es de la pregunta anterior (el panel no vuelve a avisar el mismo id).
          const ops: Item[] = Array.isArray(it.opciones) ? it.opciones : [];
          const o = it.panel_viejo ? undefined : ops.find((x) => x.texto === dicho) ?? ops.find((x) => x.id === dicho.toLowerCase());
          const ts = isoLocal();
          if (o) {
            it.respuesta = { texto: "", opcion: o.id, opcion_texto: o.texto, fecha: ts };
            guardadas.push(rid);
          } else {
            sumarDetalle(it, `desde el celular contestaron «${dicho}» a una versión anterior de esta pregunta`);
            this.aviso(`#${rid}: desde el celular contestaron «${dicho}» a una versión anterior de la pregunta; quedó anotado en el detalle`);
          }
          it.tocado = ts;
          this.desmarcarPanel(it);
          tx.cambio = true;
        }
      });
    }
    for (const [rid] of recibidas) await this.retirarDelPanel(rid);
    return guardadas;
  }

  async cmdRespuestas() {
    const ids = await this.traerRespuestas();
    if (ids === null) this.morir("respuestas: el panel no contesta (o está apagado: TABLERO_PANEL=0, o un TABLERO_DIR propio sin TABLERO_PANEL_URL)");
    if (!ids!.length) return this.print("sin respuestas nuevas");
    for (const it of this.leerItems()) {
      if (ids!.includes(it.id)) this.print(linea(it) + `  respuesta: ${textoRespuesta(it.respuesta)}`);
    }
  }

  // ------------------------------------------------------------------------------------------ comandos que escriben

  async cmdInit() {
    await this.escritura((tx) => void (tx.cambio = true));
    this.print(this.dir);
  }

  /** Una pregunta (tipo pregunta) a espera-dueno necesita de 2 a 4 opciones y un defecto. Antes de escribir (un morir no guarda nada). */
  validarPreguntaEspera(it: Item, a: Item) {
    if (it.columna !== "espera-dueno" || tipoDe(it) !== "pregunta" || ORIGENES_TEXTO_LIBRE.includes(a.origen)) return;
    const ops: unknown[] = Array.isArray(it.opciones) ? it.opciones : [];
    if (ops.length < 2 || ops.length > 4 || (it.por_defecto ?? null) === null)
      this.morir("agregar: una pregunta a espera-dueno necesita de 2 a 4 --opcion y un --defecto (su id o su número). " +
        "Ej.: tablero agregar \"Publicar v0.3.34\" --columna espera-dueno --tipo pregunta --simple \"¿Publicamos la v0.3.34?\" " +
        "--opcion \"Sí, publicar\" --opcion \"No, esperar\" --defecto a. Si es sólo un aviso y no una pregunta, " +
        "anotalo en --columna ideas o sin columna", 2);
  }

  /** Lo abierto y lo hecho hace poco de ese proyecto que dice lo mismo (el abierto manda) o algo muy parecido, lo más nuevo primero. */
  private parecidosDe(items: Item[], titulo: string, proy: string): { igual: Item | null; otros: Item[] } {
    const corte = Date.now() / 1000 - HECHO_RECIENTE_DIAS * 86400;
    const cuentan = items.filter((x) => (x.proyecto || "") === proy && (abierto(x) || (x.columna === "hecho" && (leerIso(x.cerrado)?.seg ?? 0) >= corte)));
    const iguales = cuentan.filter((x) => titulosIguales(strPyVacio(x.titulo), titulo));
    const mias = palabras(titulo);
    const otros = cuentan.filter((x) => !iguales.includes(x) && sonParecidas(palabras(strPyVacio(x.titulo)), mias)).sort((x, y) => idNum(y) - idNum(x));
    return { igual: iguales.find(abierto) ?? iguales.at(-1) ?? null, otros };
  }

  async cmdAgregar(a: Item) {
    const titulo = strip(a.titulo);
    if (!titulo) this.morir("agregar: el título está vacío", 2);
    if ([...titulo].filter((c) => /\p{L}/u.test(c)).length < TITULO_MIN_LETRAS)
      this.morir(`agregar: el título es muy corto (${reprPy(titulo)}): tiene que tener al menos ${TITULO_MIN_LETRAS} letras y decir qué hay que hacer o decidir`, 2);
    const proy = a.proyecto !== null ? this.canon(this.registro(), a.proyecto) : null;
    const hasta = a.hasta !== null ? this.fechaArg(a.hasta) : null;
    a.detalle = this.textoOArchivo(a, "detalle");
    a.prueba = this.textoOArchivo(a, "prueba");
    const colDest = a.columna || "bandeja";
    const fotos = this.leerFotos(a);
    let viejas: string[] = [];
    const { it, unido, parecidos } = await this.escritura((tx): { it: Item | null; unido: boolean; parecidos: Item[] } => {
      const ts = isoLocal();
      let it = verdad(a.clave) ? porClave(tx.items, a.clave) : null;
      let parecidos: Item[] = [];
      if (it === null) {
        if (esIdeaAutomatica(colDest, a.origen || "", a.clave || "")) return { it: null, unido: false, parecidos };
        const tmp: Item = { columna: colDest, prueba: a.prueba || "" };
        this.poner_pregunta(tmp, a); // valida antes de gastar un id o fusionar
        this.ponerFotos(tmp, fotos, a.cmd, false);
        this.validarPreguntaEspera(tmp, a);
        // Si trae opciones o la otra ya está contestada, «casi igual» no alcanza: se perdería la pregunta nueva o heredaría la respuesta.
        const nuevas = textosOpciones(tmp);
        const esLaMisma = (x: Item) =>
          titulosCasiIguales(String(x.titulo ?? ""), titulo) &&
          ((!nuevas.length && !verdad(x.respuesta)) || (titulosIguales(String(x.titulo ?? ""), titulo) && JSON.stringify(textosOpciones(x)) === JSON.stringify(nuevas)));
        const parecido =
          colDest === "espera-dueno" && proy && !a.igual_va
            ? tx.items.find((x) => abierto(x) && x.columna === "espera-dueno" && x.proyecto === proy && esLaMisma(x)) ?? null
            : null;
        if (parecido !== null) {
          sumarDetalle(parecido, strip(a.detalle ?? "") || (titulo !== parecido.titulo ? titulo : ""));
          parecido.tocado = ts;
          tx.cambio = true;
          return { it: parecido, unido: true, parecidos };
        }
        if (!a.igual_va && !CERRADAS.includes(colDest)) {
          const cerca = this.parecidosDe(tx.items, titulo, proy || "");
          // Con clave el item es de una fuente que después lo busca por ella, y una pregunta (o algo con opciones) tiene que llegarle entera a la persona: ésos se avisan y entran igual.
          if (cerca.igual && !verdad(a.clave) && !verdad(a.opcion) && colDest !== "espera-dueno") {
            sumarDetalle(cerca.igual, strip(a.detalle ?? ""));
            sumarDetalle(cerca.igual, strip(a.prueba ?? "") && a.prueba !== cerca.igual.prueba ? `probar: ${strip(a.prueba)}` : "");
            cerca.igual.tocado = ts;
            tx.cambio = true;
            return { it: cerca.igual, unido: true, parecidos };
          }
          parecidos = [...(cerca.igual ? [cerca.igual] : []), ...cerca.otros].slice(0, PARECIDOS_MAX);
        }
        it = { id: this.nuevoId(tx.items), columna: null, proyecto: proy || "", titulo, detalle: a.detalle || "", prueba: a.prueba || "", origen: a.origen || "", clave: a.clave || "", head: null, creado: ts, tocado: ts, cerrado: null, hasta };
        ponerColumna(it, colDest, ts);
        this.poner_pregunta(it, a);
        this.ponerFotos(it, fotos, a.cmd, true);
        tx.items.push(it);
      } else {
        viejas = fotosDe(it);
        const antes = huellaPregunta(it);
        const reabre = !abierto(it);
        const titulo0 = verdad(it.titulo_simple) ? it.titulo_simple : it.titulo;
        const respuesta0 = it.respuesta;
        this.poner_pregunta(it, a);
        this.ponerFotos(it, fotos, a.cmd, true);
        // Clave que ya está: se actualiza, no se duplica. Si estaba cerrada vuelve a abrirse y la edad arranca de nuevo.
        if (!abierto(it)) {
          it.cerrado = null;
          it.creado = ts;
          ponerColumna(it, colDest, ts);
        } else if (a.columna) ponerColumna(it, a.columna, ts);
        it.titulo = titulo;
        for (const k of ["detalle", "prueba", "origen"]) if (a[k] !== null && a[k] !== undefined) it[k] = a[k];
        if (proy !== null) it.proyecto = proy;
        if (a.hasta !== null) it.hasta = hasta;
        it.tocado = ts;
        // Reabierta o con otra pregunta: la respuesta que había no es de ésta. Queda anotada, no contestada.
        if (reabre || huellaPregunta(it) !== antes) {
          delete it.respuesta;
          if (verdad(respuesta0)) sumarDetalle(it, `respuesta a la pregunta anterior «${strPy(titulo0)}»: ${textoRespuesta(respuesta0)}`);
          if (!reabre && it.panel === "enviado") it.panel_viejo = true;
        }
      }
      this.validarPreguntaEspera(it, a);
      tx.cambio = true;
      return { it, unido: false, parecidos };
    });
    // Sin id en la salida y con código 0: el que llama solo no lo toma como una falla ni reintenta.
    if (it === null) return this.aviso(`no la anoto: lo que corre solo no crea ideas (${a.origen || a.clave}); una idea la anota una persona, un líder o un worker con \`tablero agregar\``);
    if (unido && it.columna === "hecho") this.aviso(`ya está hecho (#${strPy(it.id)} «${strPy(it.titulo)}»); sumé el detalle ahí. Si hay que hacerlo de nuevo, --igual-va lo anota aparte`);
    else if (unido) this.aviso(`ya existe un item parecido abierto (#${strPy(it.id)} «${strPy(it.titulo)}»); sumé el detalle ahí`);
    if (parecidos.length) this.aviso(`#${strPy(it.id)} se parece a ${parecidos.map((x) => `#${strPy(x.id)} (${strPy(x.columna)}) «${recorte(x.titulo, 80)}»`).join(", ")}`);
    if (unido && (fotos.entera || fotos.opciones.length)) this.aviso(`las fotos no se sumaron; van con \`tablero editar ${strPy(it.id)} --imagen <ruta>\` o \`--opcion-imagen a=<ruta>\``);
    else if (!fotosDe(it).length && [a.simple, a.contexto, ...(a.opcion ?? [])].some((x) => nombraFoto(x ?? "")))
      this.aviso(`el texto nombra una imagen y no pasaste ninguna foto: quien contesta no la ve. Sumala con \`tablero editar ${strPy(it.id)} --imagen <ruta>\` (una para toda la pregunta) o \`--opcion-imagen a=<ruta>\` (una por opción)`);
    borrarFotos(this.dir, viejas, new Set(fotosDe(it)));
    this.print(String(it.id));
    if (!unido) await this.mandarAlPanel(it);
  }

  async cmdMover(a: Item) {
    if (a.columna === null && a.proyecto === null && a.hasta === null) this.morir("mover: pasá --columna, --proyecto o --hasta", 2);
    const proy = a.proyecto !== null ? this.canon(this.registro(), a.proyecto) : null;
    const hasta = a.hasta !== null ? this.fechaArg(a.hasta) : null;
    const { it, retirar } = await this.escritura((tx) => {
      const it = this.buscar(tx.items, a.id);
      const ts = isoLocal();
      if (a.columna) ponerColumna(it, a.columna, ts);
      if (proy !== null) it.proyecto = proy;
      if (a.hasta !== null) it.hasta = hasta;
      it.tocado = ts;
      tx.cambio = true;
      const retirar = it.columna !== "espera-dueno" && this.desmarcarPanel(it);
      return { it, retirar };
    });
    this.print(linea(it));
    if (retirar) await this.retirarDelPanel(it.id);
    else await this.mandarAlPanel(it);
  }

  async cmdPosponer(a: Item) {
    const hasta = this.fechaArg(a.fecha);
    const objetivos = await this.escritura((tx) => {
      const objetivos = (a.ids as number[]).map((i) => this.buscar(tx.items, i));
      const ts = isoLocal();
      for (const it of objetivos) {
        if (!abierto(it)) this.morir(`posponer: el item ${strPy(it.id)} está cerrado (${strPy(it.columna)})`);
        it.hasta = hasta;
        it.tocado = ts;
        tx.cambio = true;
      }
      return objetivos;
    });
    const hoy = hoyStr();
    for (const it of objetivos) this.print(linea(it) + (pospuesto(it, hoy) ? `  hasta ${it.hasta}` : ""));
  }

  async cmdEditar(a: Item) {
    a.detalle = this.textoOArchivo(a, "detalle");
    a.prueba = this.textoOArchivo(a, "prueba");
    a.sumar = this.textoOArchivo(a, "sumar");
    if ([a.titulo, a.detalle, a.prueba, a.sumar, a.tipo, a.simple, a.contexto, a.opcion, a.defecto, a.imagen, a.opcion_imagen].every((x) => x === null || x === undefined) && !a.sin_opciones) {
      this.morir("editar: pasá --titulo, --detalle, --prueba, --sumar (o su -archivo), --tipo, --simple, --contexto, --opcion, --defecto, --imagen, --opcion-imagen o --sin-opciones", 2);
    }
    if (a.titulo !== null && !strip(a.titulo)) this.morir("editar: el título está vacío", 2);
    if (a.sumar !== null && !strip(a.sumar)) this.morir("editar: --sumar está vacío", 2);
    const fotos = this.leerFotos(a);
    let viejas: string[] = [];
    const { it, cambioPregunta } = await this.escritura((tx) => {
      const it = this.buscar(tx.items, a.id);
      const camposPregunta = ["titulo", "titulo_simple", "tipo", "opciones"];
      // Sin las fotos: al panel de casa van sólo los textos.
      const textos = () => JSON.stringify(camposPregunta.map((k) => sinFotos(it)[k]));
      const antes = textos();
      viejas = fotosDe(it);
      this.poner_pregunta(it, a);
      this.ponerFotos(it, fotos, a.cmd, true);
      for (const k of ["titulo", "detalle", "prueba"]) if (a[k] !== null) it[k] = k === "titulo" ? strip(a[k]) : a[k];
      if (a.sumar !== null) {
        // al final de lo que haya (también de un --detalle de esta misma llamada)
        it.detalle = (verdad(it.detalle) ? it.detalle.replace(/\n+$/, "") + "\n" : "") + a.sumar;
      }
      it.tocado = isoLocal();
      tx.cambio = true;
      const cambioPregunta = antes !== textos();
      return { it, cambioPregunta };
    });
    borrarFotos(this.dir, viejas, new Set(fotosDe(it)));
    this.print(linea(it));
    if (cambioPregunta) await this.mandarAlPanel(it);
  }

  /** La respuesta del dueño queda en el item; no lo cierra ni lo mueve (eso lo hace el que la lee). */
  async cmdResponder(a: Item) {
    if (a.texto !== null) {
      // `responder 42 "la opción 2"`: el texto suelto es --respuesta
      if (a.respuesta !== null) this.morir("responder: el texto va suelto o con --respuesta, no los dos", 2);
      a.respuesta = a.texto;
    }
    const prueba = a.anda !== null;
    if (a.borrar) {
      if (prueba || a.respuesta !== null || a.opcion !== null || a.nota !== null) this.morir("responder: --borrar va solo", 2);
    } else if (prueba && (a.respuesta !== null || a.opcion !== null)) this.morir("responder: --anda/--no-anda van con --nota, no con --respuesta ni --opcion", 2);
    else if (!prueba && a.nota !== null) this.morir("responder: --nota va con --anda o --no-anda", 2);
    else if (!prueba && a.respuesta === null && a.opcion === null) this.morir("responder: pasá --respuesta, --opcion, --anda o --no-anda", 2);
    const { it, retirar } = await this.escritura((tx) => {
      const it = this.buscar(tx.items, a.id);
      if (!abierto(it)) this.morir(`responder: el item ${strPy(it.id)} está cerrado (${strPy(it.columna)})`);
      const ts = isoLocal();
      if (a.borrar) {
        if (!("respuesta" in it)) return { it, retirar: false };
        delete it.respuesta;
      } else if (prueba) {
        if (tipoDe(it) !== "prueba") this.morir(`responder: el item ${strPy(it.id)} es una pregunta, no una prueba (--respuesta / --opcion)`, 2);
        it.respuesta = { anda: a.anda, texto: strip(a.nota ?? ""), fecha: ts };
      } else {
        const r: Item = { texto: strip(a.respuesta ?? "") };
        if (a.opcion !== null) {
          const oid = idOpcion(it.opciones, a.opcion);
          if (oid === null) {
            const hay = (Array.isArray(it.opciones) ? it.opciones : []).map((o: Item) => o.id).join(", ") || "ninguna";
            this.morir(`responder: --opcion '${a.opcion}' no es una de las opciones del item (${hay})`, 2);
          }
          // el texto viaja con el id: si después cambian las opciones, la respuesta se sigue entendiendo
          r.opcion = oid;
          r.opcion_texto = (it.opciones as Item[]).find((o) => o.id === oid)!.texto;
        } else if (!r.texto) this.morir("responder: --respuesta está vacía", 2);
        r.fecha = ts;
        it.respuesta = r;
      }
      it.tocado = ts;
      tx.cambio = true;
      const retirar = !a.borrar && this.desmarcarPanel(it);
      return { it, retirar };
    });
    this.print(linea(it) + (verdad(it.respuesta) ? `  respuesta: ${textoRespuesta(it.respuesta)}` : ""));
    if (retirar) await this.retirarDelPanel(it.id);
  }

  private async cerrarComo(a: Item, columna: string) {
    const clave = a.clave ?? null;
    const nota = a.nota ?? null;
    if (!(a.ids as number[]).length && !verdad(clave)) this.morir(`${a.cmd}: pasá un id` + (columna === "hecho" ? " o --clave" : ""), 2);
    const retiradas = await this.escritura((tx) => {
      const objetivos = (a.ids as number[]).map((i) => this.buscar(tx.items, i));
      // Sin item abierto con esa clave no es un error: el doctor cierra en cada pasada buena.
      if (verdad(clave)) objetivos.push(...tx.items.filter((it) => it.clave === clave && abierto(it)));
      const retiradas: number[] = [];
      const ts = isoLocal();
      for (const it of objetivos) {
        if (this.desmarcarPanel(it)) {
          retiradas.push(it.id);
          tx.cambio = true;
        }
        if (it.columna === columna) continue;
        it.columna = columna;
        it.cerrado = ts;
        it.tocado = ts;
        if (verdad(nota)) it.detalle = (verdad(it.detalle) ? it.detalle + "\n" : "") + `cierre: ${nota}`;
        tx.cambio = true;
        this.print(linea(it));
      }
      return retiradas;
    });
    for (const id of retiradas) await this.retirarDelPanel(id);
  }
  cmdCerrar = (a: Item) => this.cerrarComo(a, "hecho");
  cmdTirar = (a: Item) => this.cerrarComo(a, "tirado");

  async cmdSigue(a: Item) {
    const texto = strip(a.texto);
    if (!texto) this.morir("sigue: el texto está vacío", 2);
    const reg = this.registro();
    const [proy, ent, av] = reg.resolver(a.proyecto);
    if (!proy) this.morir("sigue: el proyecto está vacío", 2);
    if (av) this.aviso(av);
    let head: string | null = a.head;
    if (!verdad(head) && ent && statSyncDir(reg.ruta(ent))) head = strip((await this.gitVarios(new Map([["h", [reg.ruta(ent), ["rev-parse", "HEAD"]] as [string, string[]]]]))).get("h") ?? "") || null;
    const clave = `sigue:${proy}`;
    const it = await this.escritura((tx) => {
      const ts = isoLocal();
      let it = porClave(tx.items, clave);
      if (it === null) {
        it = { id: this.nuevoId(tx.items), columna: "sigue", proyecto: proy, titulo: texto, detalle: "", prueba: "", origen: "sigue", clave, head, creado: ts, tocado: ts, cerrado: null, hasta: null };
        tx.items.push(it);
      } else {
        // Uno solo por proyecto: el paso nuevo reemplaza al anterior en el mismo item.
        if (it.titulo !== texto || !abierto(it)) it.creado = ts;
        Object.assign(it, { columna: "sigue", proyecto: proy, titulo: texto, head, tocado: ts, cerrado: null, hasta: null });
      }
      tx.cambio = true;
      return it;
    });
    this.print(String(it.id));
  }

  /** La última versión commiteada del proyecto: el asunto `vX.Y.Z…` más nuevo de main (o del HEAD si no hay main); "" si no hay. */
  async versionDe(ruta: string): Promise<string> {
    const args = (ref: string) => ["log", "-1", "--format=%s", "-E", "--grep=^v[0-9]+[.][0-9]+[.][0-9]+([^0-9]|$)", ref, "--"];
    const r = await this.gitVarios(new Map([["main", [ruta, args("main")] as [string, string[]]], ["head", [ruta, args("HEAD")] as [string, string[]]]]));
    const s = r.get("main") ?? r.get("head") ?? "";
    return RE_VERSION.exec(s)?.[1] ?? "";
  }

  /**
   * Un PROBAR más: un renglón en el item abierto «Probar <proyecto> (<plataforma>)» (clave `probar:<proyecto>:<plataforma>`); si no hay,
   * lo crea. Si desde que se abrió se commiteó una versión nueva en main, ese item pasa a «Probar vX.Y.Z (…)» (con clave `…@vX.Y.Z`,
   * ya no recibe más) y el renglón va a uno nuevo. --clave: el mismo renglón (un `pa --seguir`) se actualiza, no se repite.
   */
  async cmdProbar(a: Item) {
    const texto = unirEspacios(a.texto);
    if (!texto) this.morir("probar: el texto está vacío", 2);
    const reg = this.registro();
    const [proy, ent, av] = reg.resolver(a.proyecto);
    if (!proy) this.morir("probar: el proyecto está vacío", 2);
    if (av) this.aviso(av);
    const plat: string = a.plataforma || (process.platform === "win32" ? "windows" : "linux");
    const version = ent && statSyncDir(reg.ruta(ent)) ? await this.versionDe(reg.ruta(ent)) : "";
    const base = `probar:${proy}:${plat}`;
    const it = await this.escritura((tx) => {
      const ts = isoLocal();
      let it = tx.items.find((x) => x.clave === base && abierto(x)) ?? null;
      if (it && version && strPyVacio(it.version_base) !== version) {
        it.titulo = it.titulo_simple = tituloProbar(version, plat);
        it.clave = `${base}@${version}`;
        it.tocado = ts;
        it = null;
      } else if (it && contestadoAnda(it)) {
        // Ya lo dieron por bueno: deja de recibir renglones y el nuevo abre otro item.
        it.clave = `${base}@anda-${strPy(it.id)}`;
        it = null;
      }
      const propio = (x: Item) => abierto(x) && (x.clave === base || String(x.clave ?? "").startsWith(`${base}@`)) && Array.isArray(x.renglones);
      const previo = verdad(a.clave) ? tx.items.filter(propio).flatMap((x) => (x.renglones as Item[]).map((r) => [x, r] as const)).find(([x, r]) => r.clave === a.clave && (r.texto === texto || !contestadoAnda(x))) : undefined;
      if (previo) {
        const [dueno, r] = previo;
        if (r.texto !== texto) Object.assign(r, { texto, hecho: false });
        ponerRenglones(dueno);
        dueno.tocado = ts;
        tx.cambio = true;
        return dueno;
      }
      if (it === null) {
        const titulo = tituloProbar(proy, plat);
        it = { id: this.nuevoId(tx.items), columna: "espera-dueno", proyecto: proy, titulo, detalle: "", prueba: "", origen: a.origen || "", clave: base, head: null, creado: ts, tocado: ts, cerrado: null, hasta: null, tipo: "prueba", titulo_simple: titulo, version_base: version, renglones: [] };
        tx.items.push(it);
      }
      it.renglones.push({ texto, hecho: false, clave: a.clave || "", creado: ts });
      ponerRenglones(it);
      it.tocado = ts;
      tx.cambio = true;
      return it;
    });
    this.print(String(it.id));
  }

  /** Tilda (o destilda con --no) renglones de un item; con todos tildados pasa a hecho, y destildar uno lo vuelve a abrir. */
  async cmdTildar(a: Item) {
    const it = await this.escritura((tx) => {
      const it = this.buscar(tx.items, a.id);
      const rs: Item[] = Array.isArray(it.renglones) ? it.renglones : [];
      if (!rs.length) this.morir(`tildar: el item ${strPy(it.id)} no tiene renglones`, 2);
      for (const n of a.n as number[]) if (n < 1 || n > rs.length) this.morir(`tildar: no hay renglón ${n} (el item ${strPy(it.id)} tiene ${rs.length})`, 2);
      const ts = isoLocal();
      for (const n of a.n as number[]) rs[n - 1]!.hecho = !a.no;
      ponerRenglones(it);
      if (rs.every((r) => r.hecho)) ponerColumna(it, "hecho", ts);
      else if (!abierto(it)) ponerColumna(it, "espera-dueno", ts);
      it.tocado = ts;
      tx.cambio = true;
      return it;
    });
    this.print(linea(it));
  }

  async cmdArchivar(a: Item) {
    const corte = Date.now() / 1000 - a.dias * 86400;
    let n = 0;
    await this.escritura((tx) => {
      const quedan: Item[] = [];
      const porMes = new Map<string, Item[]>();
      for (const it of tx.items) {
        let mes: string | null = null;
        if (!abierto(it)) {
          const f = leerIso(verdad(it.cerrado) ? it.cerrado : verdad(it.tocado) ? it.tocado : "");
          if (f && f.seg < corte) mes = f.ym;
        }
        if (mes) porMes.set(mes, [...(porMes.get(mes) ?? []), it]);
        else quedan.push(it);
      }
      // Primero al archivo y recién después fuera de items.jsonl: si se corta en el medio queda un item repetido en el archivo, no uno perdido.
      for (const [mes, its] of porMes) {
        const fd = openSync(path.join(this.archivo, `${mes}.jsonl`), "a");
        try {
          appendFileSync(fd, its.map((it) => jsonPy(sinFotos(it)) + "\n").join(""));
          fsyncSync(fd);
        } finally {
          closeSync(fd);
        }
        n += its.length;
      }
      if (n) {
        tx.items.splice(0, tx.items.length, ...quedan);
        tx.cambio = true;
      }
      // Acá se purgan las fotos (nunca al cerrar): las de lo archivado y las que ningún item nombra.
      borrarFotos(this.dir, null, new Set(quedan.flatMap(fotosDe)));
    });
    this.print(`archivados: ${n}`);
  }

  private esDePersona(it: Item): boolean {
    const o = strip(strPyVacio(it.origen)).toLowerCase();
    if (!o) return false;
    if (ORIGENES_PERSONA.has(o)) return true;
    const d = this.dueno.toLowerCase();
    return d !== "el usuario" && o === d;
  }

  /** Vence items viejos en espera-dueno: pruebas >=21d -> tirado; preguntas >=45d -> ideas. Nunca toca hasta futuro, respondidos ni de la persona. */
  async cmdVencer(a: Item) {
    const ahoraSeg = Date.now() / 1000;
    const hoy = hoyStr();
    const evaluar = (items: Item[]) => {
      const movs: { it: Item; tipo: "prueba" | "pregunta"; destino: "tirado" | "ideas"; dias: number }[] = [];
      for (const it of items) {
        if (it.columna !== "espera-dueno") continue;
        if (pospuesto(it, hoy)) continue;
        if ("respuesta" in it && verdad(it.respuesta)) continue;
        if (this.esDePersona(it)) continue;
        const f = leerIso(verdad(it.tocado) ? it.tocado : verdad(it.creado) ? it.creado : "");
        if (!f) continue;
        const dias = Math.floor((ahoraSeg - f.seg) / 86400);
        const tipo = tipoDe(it) === "prueba" ? "prueba" : "pregunta";
        const limite = tipo === "prueba" ? VENCER_PRUEBA_DIAS : VENCER_PREGUNTA_DIAS;
        if (dias < limite) continue;
        movs.push({ it, tipo, destino: tipo === "prueba" ? "tirado" : "ideas", dias });
      }
      return movs;
    };
    const suf = a.seco ? " (seco)" : "";
    if (a.seco || !existsSync(this.items)) {
      const movs = evaluar(this.leerItems());
      for (const m of movs) this.print(`  ${strPy(m.it.id)}  ${m.destino}  ${verdad(m.it.proyecto) ? m.it.proyecto : "-"}  ${verdad(m.it.titulo) ? m.it.titulo : ""}  (${m.tipo}, ${m.dias}d sin tocar)`);
      const np = movs.filter((m) => m.tipo === "prueba").length;
      const nq = movs.length - np;
      return this.print(movs.length ? `vencidos${suf}: ${movs.length} (${np} pruebas -> tirado, ${nq} preguntas -> ideas)` : `vencidos${suf}: 0`);
    }
    const movs = await this.escritura((tx) => {
      const lista = evaluar(tx.items);
      const ts = isoLocal();
      for (const m of lista) {
        ponerColumna(m.it, m.destino, ts);
        m.it.tocado = ts;
        const nota = `vencido (${hoy}): ${m.tipo} en espera-dueno sin tocar hace ${m.dias} días -> ${m.destino} (reversible: tablero mover ${strPy(m.it.id)} --columna espera-dueno)`;
        m.it.detalle = (verdad(m.it.detalle) ? String(m.it.detalle).replace(/\n+$/, "") + "\n" : "") + nota;
        tx.cambio = true;
      }
      return lista;
    });
    for (const m of movs) this.print(`  ${strPy(m.it.id)}  ${m.destino}  ${verdad(m.it.proyecto) ? m.it.proyecto : "-"}  ${verdad(m.it.titulo) ? m.it.titulo : ""}  (${m.tipo}, ${m.dias}d sin tocar)`);
    const np = movs.filter((m) => m.tipo === "prueba").length;
    const nq = movs.length - np;
    this.print(movs.length ? `vencidos: ${movs.length} (${np} pruebas -> tirado, ${nq} preguntas -> ideas)` : "vencidos: 0");
  }

  // ------------------------------------------------------------------------------------------ comandos que leen

  async cmdListar(a: Item) {
    await this.traerRespuestas(true);
    const items = this.leerItems();
    let cols: string[] | null = null;
    if (a.columna) {
      cols = (a.columna as string).split(",").filter((c) => strip(c)).map((c) => this.colCanon(strip(c)));
      const malas = cols.filter((c) => !COLUMNAS.includes(c));
      if (malas.length) this.morir(`columna desconocida: ${malas.join(", ")} (hay: ${COLUMNAS.join(", ")})`, 2);
    }
    const proy = a.proyecto ? this.registro().resolver(a.proyecto)[0] : null;
    const hoy = hoyStr();
    const sal: Item[] = [];
    for (const it of [...items].sort(ordenColumna)) {
      if (proy !== null && it.proyecto !== proy) continue;
      if (a.pospuestos) {
        // sólo los que están escondidos por su `hasta` (abiertos), para traerlos de vuelta
        if (!(abierto(it) && pospuesto(it, hoy)) || (cols !== null && !cols.includes(it.columna))) continue;
      } else if (cols !== null) {
        // una columna pedida por nombre se muestra aunque sea hecho/tirado; los pospuestos no
        if (!cols.includes(it.columna) || (pospuesto(it, hoy) && !a.todo)) continue;
      } else if (!a.todo && !visible(it, hoy)) continue;
      sal.push(it);
    }
    if (a.json) return this.salidaJson(sal.map(this.publico));
    for (const it of sal) this.print(linea(it) + (pospuesto(it, hoy) ? `  hasta ${it.hasta}` : ""));
  }

  cmdVer(a: Item) {
    const it = this.leerItems().find((x) => x.id === a.id) ?? this.leerArchivo().find((x) => x.id === a.id) ?? this.morir(`no hay item ${a.id}`);
    if (a.json) return this.salidaJson(this.publico(it));
    this.print(linea(it));
    this.print(`tipo: ${tipoDe(it)}`);
    for (const k of ["titulo_simple", "contexto", "detalle", "prueba"]) if (verdad(it[k])) this.print(`${k}: ${strPy(it[k])}`);
    const x = this.publico(it);
    if (verdad(x.imagen)) this.print(`imagen: ${x.imagen.ruta}`);
    if (verdad(x.opciones)) {
      this.print("opciones:");
      for (const o of x.opciones) this.print(`  ${strPy(o.id)}) ${strPy(o.texto)}` + (o.id === it.por_defecto ? "  (por defecto)" : "") + (verdad(o.imagen) ? `  [foto: ${o.imagen.ruta}]` : ""));
    }
    if (verdad(it.respuesta)) this.print(`respuesta: ${textoRespuesta(it.respuesta)}`);
    for (const k of ["origen", "clave", "head", "creado", "tocado", "cerrado", "hasta"]) if (verdad(it[k])) this.print(`${k}: ${strPy(it[k])}`);
  }

  async datosFicha(reg: Registro, nombre: string) {
    const [proy, ent, av] = reg.resolver(nombre);
    if (av) this.aviso(av);
    const items = this.leerItems();
    const hoy = hoyStr();
    const mios = items.filter((it) => it.proyecto === proy && visible(it, hoy));
    const d: Item = { proyecto: proy, desc: "", etapa: null, commit: null, sucio: null, ramas: [], sigue: null, espera_dueno: mios.filter((it) => it.columna === "espera-dueno").map(this.publico), en_curso: mios.filter((it) => it.columna === "en-curso").map(this.publico), corridas: [] };
    const sg = sigueDe(items).get(proy);
    if (sg) d.sigue = { id: sg.id ?? null, texto: sg.titulo ?? null, head: sg.head ?? null, viejo: null };
    if (!ent) return d;
    d.desc = verdad(ent.desc) ? ent.desc : "";
    d.etapa = etapa(ent);
    const ruta = reg.ruta(ent);
    const slug = reg.slug(ent);
    d.corridas = this.corridas(slug);
    if (!statSyncDir(ruta)) return d;
    const pedidos = new Map<string, [string, string[]]>([
      ["commit", [ruta, ["log", "-1", "--format=%h%x09%cs%x09%ct%x09%s", "--", "."]]],
      ["sucio", [ruta, ["status", "--porcelain", "--", "."]]],
      ["ramas", [ruta, ["branch", "--no-merged", "HEAD", "--list", `pa/${slug}/*`, "--format=%(refname:short)"]]],
    ]);
    if (sg && verdad(sg.head)) pedidos.set("viejo", [ruta, ["rev-list", "--count", `${sg.head}..HEAD`]]);
    const g = await this.gitVarios(pedidos);
    const c = (g.get("commit") ?? "").replace(/\n+$/, "").split("\t");
    if (c.length >= 4) {
      // sin esto no hay repo (o ningún commit toca la carpeta): se omite todo lo de git
      const asunto = c.slice(3).join("\t");
      d.commit = { hash: c[0], fecha: c[1], asunto, edad: /^\d+$/.test(c[2]!) ? edadSeg(Date.now() / 1000 - Number(c[2])) : "?" };
      d.sucio = verdad(strip(g.get("sucio") ?? ""));
      d.ramas = strip(g.get("ramas") ?? "").split(RE_WS).filter(Boolean).map((x) => ({ rama: x, en_curso: this.ramaEnCurso(x) }));
      if (pedidos.has("viejo")) {
        const v = strip(g.get("viejo") ?? "");
        // null de git: ese HEAD ya no existe en el repo (rebase, reset): seguro que está viejo
        d.sigue.viejo = /^\d+$/.test(v) ? Number(v) : -1;
      }
    }
    return d;
  }

  /** La semana del proyecto según el caché del registro (`pa --registro`); sin caché o sin cambios, nada. */
  private async semanaDeFicha(nombre: string): Promise<{ total7: number; ultimo: string } | null> {
    const reg = this.registro();
    const [, ent] = reg.resolver(nombre);
    if (!ent) return null;
    try {
      return await crearRegistro({ registry: "", paState: this.paState, hilosState: "", pacman: null }).semana(reg.ruta(ent));
    } catch {
      return null; // un repo roto no rompe la ficha
    }
  }

  async cmdFicha(a: Item) {
    const d = await this.datosFicha(this.registro(), a.proyecto);
    if (a.json) return this.salidaJson(d);
    const corta = a.corta;
    const L: string[] = [];
    let cab = d.proyecto + (d.etapa ? ` [${d.etapa}]` : !AREAS.includes(d.proyecto) ? " (no está en el registry)" : " (área)");
    if (d.desc) cab += " — " + recorte(d.desc, corta ? 100 : 200);
    L.push(cab);
    const c = d.commit;
    if (c) L.push(`commit: ${c.hash} ${c.fecha} ${recorte(c.asunto, 80)} (${c.edad}) · árbol ${d.sucio ? "sucio" : "limpio"}`);
    const semana = await this.semanaDeFicha(a.proyecto);
    if (semana) L.push(`esta semana: ${semana.total7} cambios, lo último: ${recorte(semana.ultimo, 90)}`);
    if (d.ramas.length) {
      const rs = d.ramas.map((r: Item) => r.rama + (r.en_curso ? " (en curso)" : ""));
      L.push(`ramas sin integrar (${rs.length}): ` + rs.slice(0, 6).join(", ") + (rs.length > 6 ? ` … +${rs.length - 6}` : ""));
    }
    const sg = d.sigue;
    if (sg) {
      const marca = marcaViejo(sg);
      L.push(`sigue: ${recorte(sg.texto, corta ? 160 : 400)}` + (marca ? ` (${marca})` : ""));
    }
    for (const [clave, titulo] of [["espera_dueno", "espera-dueno"], ["en_curso", "en-curso"]] as const) {
      const its: Item[] = d[clave];
      if (!its.length) continue;
      if (corta) L.push(`${titulo} (${its.length}): ` + recorte(its.map((it) => `#${it.id} ${strPy(it.titulo)}`).join("; "), 200));
      else {
        L.push(`${titulo} (${its.length}):`);
        L.push(...lineasColumnaFicha(titulo, d.proyecto, its));
      }
    }
    if (d.corridas.length) {
      if (corta) L.push("corridas: " + d.corridas.map((r: Item) => `${r.fecha.slice(5)} ${recorte(r.resultado, 30)} «${recorte(r.tarea, 40)}»`).join("; "));
      else {
        L.push("corridas:");
        for (const r of d.corridas) L.push(`  ${r.fecha}  ${r.resultado}  ${r.tarea}`);
      }
    }
    this.print((corta ? L.slice(0, 8) : L).join("\n"));
  }

  async cmdProyectos(a: Item) {
    const reg = this.registro();
    const items = this.leerItems();
    const hoy = hoyStr();
    const abiertos = new Map<string, number>();
    for (const it of items) if (visible(it, hoy)) abiertos.set(it.proyecto || "", (abiertos.get(it.proyecto || "") ?? 0) + 1);
    const sg = sigueDe(items);
    type Fila = { proyecto: string; etapa: string; dias: number | null; abiertos: number; sigue: unknown };
    const filas: Fila[] = [];
    const rutas = new Set<string>();
    const pedidos = new Map<string, [string, string[]]>();
    for (const p of reg.proyectos) {
      const et = etapa(p);
      const r = reg.ruta(p);
      if ((et === "retirado" && !a.retirados) || rutas.has(r)) continue;
      rutas.add(r);
      const n = p.name;
      const ab = abiertos.get(n) ?? 0;
      abiertos.delete(n);
      filas.push({ proyecto: n, etapa: et, dias: null, abiertos: ab, sigue: sg.get(n)?.titulo ?? null });
      if (r && statSyncDir(r)) pedidos.set(n, [r, ["log", "-1", "--format=%ct", "--", "."]]);
    }
    const t = Date.now() / 1000;
    for (const [n, o] of await this.gitMuchos(pedidos)) if (o && /^\d+$/.test(strip(o))) filas.find((f) => f.proyecto === n)!.dias = Math.floor((t - Number(strip(o))) / 86400);
    // los retirados (sólo con --retirados) van después de los vivos
    filas.sort((x, y) => Number(x.etapa === "retirado") - Number(y.etapa === "retirado") || Number(x.dias === null) - Number(y.dias === null) || (x.dias ?? 0) - (y.dias ?? 0) || (x.proyecto.toLowerCase() < y.proyecto.toLowerCase() ? -1 : x.proyecto.toLowerCase() > y.proyecto.toLowerCase() ? 1 : 0));
    // áreas y nombres sueltos con algo abierto: no están en el registry pero también son trabajo
    for (const n of [...abiertos.keys()].filter(Boolean).sort()) filas.push({ proyecto: n, etapa: AREAS.includes(n) ? "área" : "?", dias: null, abiertos: abiertos.get(n)!, sigue: sg.get(n)?.titulo ?? null });
    if (a.json) return this.salidaJson(filas);
    for (const f of filas) this.print([f.proyecto, f.etapa, f.dias === null ? "-" : `${f.dias}d`, `abiertos:${f.abiertos}`].join("  ") + (verdad(f.sigue) ? `  sigue: ${recorte(f.sigue, 100)}` : ""));
  }

  async cmdHoy(a: Item) {
    const fecha = a.fecha ? this.fechaArg(a.fecha) : hoyStr();
    if (!fecha) this.morir("hoy: --fecha vacía", 2);
    const d = await this.datosHoy(this.registro(), this.leerItems(), fecha);
    if (a.json) return this.salidaJson(d);
    if (!(d.integradas.length || d.cerrados.length || Object.keys(d.commits).length)) return this.print(`hoy ${fecha}: nada registrado`);
    this.print(`hoy ${fecha}`);
    if (d.integradas.length) {
      this.print(`integradas (${d.integradas.length}):`);
      for (const x of d.integradas) this.print(`  ${x.hora}  ${x.proyecto}  ${verdad(x.titulo) ? x.titulo : x.id}  (${x.commits} commits)`);
    }
    if (d.cerrados.length) {
      this.print(`cerrados (${d.cerrados.length}):`);
      for (const it of d.cerrados) this.print(`  ${strPy(it.id)}  ${strPy(it.columna)}  ${verdad(it.proyecto) ? it.proyecto : "-"}  ${strPy(it.titulo)}`);
    }
    const cs = Object.entries(d.commits);
    if (cs.length) this.print("commits: " + cs.sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${v}`).join(", "));
  }

  /** El informe de la última barrida nocturna (bin/barrendero), si es de hoy o ayer. */
  informeBarrendero(): Item | null {
    const ruta = path.join(this.env.BARRENDERO_DIR || path.join(this.home, ".local/state/barrendero"), "informe.json");
    let inf: unknown;
    let dias: number;
    try {
      inf = JSON.parse(readFileSync(ruta, "utf8"));
      const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(esObjeto(inf) ? String(inf.fecha) : "\0");
      if (!m) return null;
      const f = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      const h = new Date();
      dias = Math.round((Date.UTC(h.getFullYear(), h.getMonth(), h.getDate()) - f) / 86400000);
    } catch {
      return null;
    }
    return dias > 1 || !esObjeto(inf) ? null : inf;
  }

  async cmdResumen(a: Item) {
    await this.traerRespuestas(true);
    const reg = this.registro();
    const hoy = hoyStr();
    const vis = this.leerItems().filter((it) => visible(it, hoy));
    const esperan = vis.filter((it) => it.columna === "espera-dueno").sort((x, y) => {
      const cx = String(verdad(x.creado) ? x.creado : "");
      const cy = String(verdad(y.creado) ? y.creado : "");
      return cx < cy ? -1 : cx > cy ? 1 : idNum(x) - idNum(y);
    });
    const doctor = vis.filter((it) => String(verdad(it.origen) ? it.origen : "").startsWith("doctor") || String(verdad(it.clave) ? it.clave : "").startsWith("doctor:"));
    const bandeja = vis.filter((it) => it.columna === "bandeja").length;
    const ramas = await this.ramasSinIntegrar(reg);
    if (a.json) return this.salidaJson({ espera_dueno: esperan.map(this.publico), ramas, doctor: doctor.map(this.publico), bandeja, barrendero: this.informeBarrendero() });
    const cola: string[] = [];
    if (ramas.length) cola.push(`ramas sin integrar (${ramas.length}): ` + ramas.slice(0, 5).join(", ") + (ramas.length > 5 ? ` … +${ramas.length - 5}` : ""));
    if (doctor.length) cola.push(`doctor (${doctor.length}): ` + recorte(doctor.map((it) => `#${it.id} ${verdad(it.proyecto) ? it.proyecto : "-"} ${strPy(it.titulo)}`).join("; "), 220));
    if (bandeja) cola.push(`bandeja: ${bandeja} sin clasificar`);
    const barr = this.informeBarrendero();
    const lb = barr ? lineaBarrendero(barr) : null;
    if (lb) cola.push(lb);
    const L: string[] = [];
    if (esperan.length) {
      L.push(`te esperan ${esperan.length} (más viejo primero):`);
      const lugar = Math.max(1, a.max - cola.length - 1);
      const mostrar = esperan.length <= lugar ? esperan : esperan.slice(0, Math.max(0, lugar - 1));
      for (const it of mostrar) L.push(`  ${it.id}  ${verdad(it.proyecto) ? it.proyecto : "-"}  ${recorte(it.titulo, 120)}` + (verdad(it.prueba) ? ` · probar: ${recorte(it.prueba, 80)}` : "") + `  (${edad(it.creado)})`);
      if (mostrar.length < esperan.length) L.push(`  … y ${esperan.length - mostrar.length} más: tablero listar --columna espera-dueno`);
    }
    L.push(...cola);
    this.print(L.length ? L.slice(0, Math.max(1, a.max)).join("\n") : "tablero: nada pendiente");
  }
}

const ENCABEZADO = /^[*#> \t-]*(RESULTADO|ARCHIVOS|DECISI[OÓ]N|SIGUE)[*]*:[*]*[ \t]*/gm;
const ENCABEZADO_UNO = /^[*#> \t-]*(RESULTADO|ARCHIVOS|DECISI[OÓ]N|SIGUE)[*]*:[*]*[ \t]*/m;
const OTRO_CAMPO = /\b(ARCHIVOS|DECISI[OÓ]N|SIGUE)[*]*:/;
// fin de oración: punto, ! o ? seguido de un espacio y de algo que arranca otra oración (un "p. ej." o un `bin/pa.` seguido de minúscula no corta)
const FIN_ORACION = /[.!?…](?=\s+[A-ZÁÉÍÓÚÑ¿¡`"«(\d]|\s*$)/;

/** El texto del error de archivo como lo da Python (`[Errno 2] No such file or directory: 'x'`). */
function errorPy(e: unknown, ruta: string): string {
  const code = (e as NodeJS.ErrnoException).code;
  const tabla: Record<string, [number, string]> = { ENOENT: [2, "No such file or directory"], EACCES: [13, "Permission denied"], EISDIR: [21, "Is a directory"], ENOTDIR: [20, "Not a directory"], EPERM: [1, "Operation not permitted"] };
  const t = code ? tabla[code] : undefined;
  if (t) return `[Errno ${t[0]}] ${t[1]}: ${reprPy(ruta)}`;
  if (e instanceof TypeError) return "'utf-8' codec can't decode bytes: invalid data";
  return e instanceof Error ? e.message : String(e);
}

function statSyncDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function marcaViejo(sg: Item): string {
  const v = sg.viejo;
  if (!v) return "";
  return v > 0 ? `puede estar viejo: ${v} commits después` : "puede estar viejo: el HEAD de entonces ya no está";
}

// La ficha entra entera en el arranque de una sesión (un hook): una línea por item, con tope por columna. Igual que en motor/bin/tablero.
const FICHA_LINEA = 160; // largo máximo de la línea de un item
const FICHA_POR_COLUMNA = 6; // items sueltos por columna; el resto se cuenta
const FICHA_IDS_PROBAR = 12; // ids que nombra la línea de los «Probar …»

/** Una línea: id, título, edad y, si entra, el principio de `probar:`. Nunca pasa de FICHA_LINEA. */
function lineaItemFicha(it: Item): string {
  let linea = `  ${strPy(it.id)}  ${recorte(it.titulo, 100)}  (${edad(it.creado)})`;
  const sep = " · probar: ";
  const resto = FICHA_LINEA - Array.from(linea).length - Array.from(sep).length;
  const prueba = recorte(it.prueba, Math.max(resto, 1));
  if (prueba && resto >= 12) linea += sep + prueba;
  const c = Array.from(linea);
  return c.length <= FICHA_LINEA ? linea : c.slice(0, FICHA_LINEA - 1).join("").replace(/\s+$/, "") + "…";
}

const esProbar = (it: Item): boolean => strPy(it.titulo ?? "").startsWith("Probar ");

/** Los más nuevos primero: hasta FICHA_POR_COLUMNA sueltos, el resto contado, y los «Probar …» juntos en una línea. */
function lineasColumnaFicha(columna: string, proyecto: string, its: Item[]): string[] {
  const clave = (it: Item): [string, number] => [verdad(it.creado) ? String(it.creado) : "", verdad(it.id) ? Number(it.id) : 0];
  const nuevos = [...its].sort((a, b) => {
    const [ca, ia] = clave(a);
    const [cb, ib] = clave(b);
    return ca < cb ? 1 : ca > cb ? -1 : ib - ia;
  });
  const pruebas = nuevos.filter(esProbar);
  const sueltos = nuevos.filter((it) => !esProbar(it));
  const L = sueltos.slice(0, FICHA_POR_COLUMNA).map(lineaItemFicha);
  if (sueltos.length > FICHA_POR_COLUMNA) L.push(`  … y ${sueltos.length - FICHA_POR_COLUMNA} más (tablero listar --proyecto ${proyecto} --columna ${columna})`);
  if (pruebas.length) {
    const ids = pruebas.slice(0, FICHA_IDS_PROBAR).map((it) => strPy(it.id)).join(" ");
    const mas = pruebas.length > FICHA_IDS_PROBAR ? ` … +${pruebas.length - FICHA_IDS_PROBAR}` : "";
    L.push("  " + recorte(`Probar (${pruebas.length}): ${ids}${mas} · el más nuevo: «${recorte(pruebas[0]!.titulo, 50)}»`, FICHA_LINEA - 2));
  }
  return L;
}

function lineaBarrendero(inf: Item): string | null {
  const largo = (k: string) => (Array.isArray(inf[k]) ? inf[k].length : 0);
  const [c, m, f] = [largo("cerrados"), largo("movidos"), largo("fusionados")];
  if (!(c || m || f)) return null;
  const ids = ["cerrados", "fusionados", "movidos"].flatMap((k) => (Array.isArray(inf[k]) ? inf[k] : []).map((x: Item) => `#${strPy(x.id)}`));
  return `barrendero (${strPy(inf.fecha)}): cerró ${c}, movió ${m}, fusionó ${f} — ` + ids.slice(0, 8).join(", ") + (ids.length > 8 ? ` … +${ids.length - 8}` : "") + " (barrendero --deshacer)";
}

// ------------------------------------------------------------------------------------------------ línea de comandos

const conv = {
  id: (s: string): number => {
    const n = enteroPy(s.replace(/^#+/, ""));
    if (n === null) throw new ErrorTipo(`id inválido: ${s}`);
    return n;
  },
};

const val = (flag: string, o: Partial<Accion> = {}): Accion => ({ flags: [flag], dest: flag.slice(2).replaceAll("-", "_"), nombre: flag, tipo: "valor", ...o });
const bandera = (flag: string, o: Partial<Accion> = {}): Accion => ({ flags: [flag], dest: flag.slice(2).replaceAll("-", "_"), nombre: flag, tipo: "const", const: true, ...o });
const pos = (dest: string, nombre: string, o: Partial<Accion> = {}): Accion => ({ flags: [], dest, nombre, tipo: "pos", ...o });
const ajuste = (cmd: string, acciones: Accion[]): Parser => ({ prog: `tablero ${cmd}`, acciones });

function parsers(t: Tablero): Record<string, Parser> {
  const col = (flag: string): Accion => val(flag, { conv: t.colArg, choices: COLUMNAS });
  const preguntas = (): Accion[] => [
    val("--tipo", { choices: TIPOS }),
    val("--simple"),
    val("--contexto"),
    { flags: ["--opcion"], dest: "opcion", nombre: "--opcion", tipo: "anexar" },
    val("--defecto"),
    val("--imagen"),
    { flags: ["--opcion-imagen"], dest: "opcion_imagen", nombre: "--opcion-imagen", tipo: "anexar" },
  ];
  const json = (): Accion => bandera("--json");
  return {
    respuestas: ajuste("respuestas", []),
    agregar: ajuste("agregar", [pos("titulo", "<título>"), col("--columna"), val("--proyecto"), val("--detalle"), val("--detalle-archivo"), val("--prueba"), val("--prueba-archivo"), val("--origen"), val("--clave"), val("--hasta"), bandera("--igual-va"), ...preguntas()]),
    listar: ajuste("listar", [json(), val("--proyecto"), val("--columna"), bandera("--todo"), bandera("--pospuestos")]),
    ver: ajuste("ver", [json(), pos("id", "id", { conv: conv.id })]),
    mover: ajuste("mover", [pos("id", "id", { conv: conv.id }), col("--columna"), val("--proyecto"), val("--hasta")]),
    editar: ajuste("editar", [pos("id", "id", { conv: conv.id }), val("--titulo"), val("--detalle"), val("--detalle-archivo"), val("--prueba"), val("--prueba-archivo"), val("--sumar"), val("--sumar-archivo"), ...preguntas(), bandera("--sin-opciones")]),
    responder: ajuste("responder", [
      pos("id", "id", { conv: conv.id }),
      pos("texto", "texto", { nargs: "?" }),
      val("--respuesta"),
      val("--opcion"),
      { flags: ["--anda"], dest: "anda", nombre: "--anda", tipo: "const", const: true, defecto: null, grupo: 1 },
      { flags: ["--no-anda"], dest: "anda", nombre: "--no-anda", tipo: "const", const: false, grupo: 1 },
      val("--nota"),
      bandera("--borrar"),
    ]),
    posponer: ajuste("posponer", [pos("ids", "id", { nargs: "+", conv: conv.id }), pos("fecha", "<fecha|ya>")]),
    cerrar: ajuste("cerrar", [pos("ids", "id", { nargs: "*", conv: conv.id }), val("--clave"), val("--nota")]),
    tirar: ajuste("tirar", [pos("ids", "id", { nargs: "+", conv: conv.id })]),
    sigue: ajuste("sigue", [pos("proyecto", "proyecto"), pos("texto", "<texto>"), val("--head")]),
    probar: ajuste("probar", [pos("proyecto", "proyecto"), pos("texto", "<texto>"), val("--plataforma", { choices: PLATAFORMAS }), val("--clave"), val("--origen")]),
    tildar: ajuste("tildar", [pos("id", "id", { conv: conv.id }), pos("n", "n", { nargs: "+", conv: "int" }), bandera("--no")]),
    ficha: ajuste("ficha", [json(), pos("proyecto", "proyecto"), bandera("--corta")]),
    proyectos: ajuste("proyectos", [json(), bandera("--retirados")]),
    hoy: ajuste("hoy", [json(), val("--fecha")]),
    resumen: ajuste("resumen", [json(), val("--max", { conv: "int", defecto: 12 })]),
    archivar: ajuste("archivar", [val("--dias", { conv: "int", defecto: 30 })]),
    vencer: ajuste("vencer", [bandera("--seco")]),
    init: ajuste("init", []),
  };
}

const porDefecto = (): Io => {
  process.stdout.on("error", () => {}); // `tablero listar | head`: el lector cortó; no es un error de tablero
  return { out: (s) => void process.stdout.write(s), err: (s) => void process.stderr.write(s) };
};

export async function main(argv: string[], env: Env = process.env, io: Io = porDefecto(), leerStdin?: () => string): Promise<number> {
  const t = new Tablero(env, io, leerStdin);
  try {
    const r = parsear(argv, parsers(t), io, t.ayuda);
    const a: Item = { ...r.ns, cmd: r.cmd };
    const f: Record<string, (a: Item) => void | Promise<void>> = {
      agregar: (x) => t.cmdAgregar(x), listar: (x) => t.cmdListar(x), ver: (x) => t.cmdVer(x), mover: (x) => t.cmdMover(x), editar: (x) => t.cmdEditar(x), responder: (x) => t.cmdResponder(x),
      posponer: (x) => t.cmdPosponer(x), cerrar: (x) => t.cmdCerrar(x), tirar: (x) => t.cmdTirar(x), sigue: (x) => t.cmdSigue(x), probar: (x) => t.cmdProbar(x), tildar: (x) => t.cmdTildar(x), ficha: (x) => t.cmdFicha(x), proyectos: (x) => t.cmdProyectos(x),
      hoy: (x) => t.cmdHoy(x), resumen: (x) => t.cmdResumen(x), archivar: (x) => t.cmdArchivar(x), vencer: (x) => t.cmdVencer(x), init: () => t.cmdInit(), respuestas: () => t.cmdRespuestas(),
    };
    await f[r.cmd]!(a);
    return 0;
  } catch (e) {
    if (e instanceof Salida) return e.codigo;
    if ((e as NodeJS.ErrnoException).code === "EPIPE") return 0; // `tablero listar | head`: el lector cortó; no es un error de tablero
    throw e;
  }
}

if (esPrincipal(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
