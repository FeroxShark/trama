// De qué trata un líder: el título que se ve en la barra y la carpeta a la que
// va mientras no tiene workers (B20). Sale de su transcript: el título que
// guarda Claude Code (`custom-title` de un /rename, `ai-title` del que pone
// solo) o, si no hay, su primer mensaje; la carpeta, del primer proyecto del
// registry que nombra ese mensaje. El transcript se lee una vez y después sólo
// la cola nueva (el statusline se relee seguido). Lo puro lo prueba
// `tests/tema.test.ts`.
import { open, stat } from "node:fs/promises";
import path from "node:path";
import { separarAdjuntos } from "./adjunto.ts";
import { cuerpoDe } from "./mensaje-lider.ts";
import { ALIAS_DEFECTO } from "./registro.ts";
import { claveRuta } from "./proyectos-auto.ts";
import { caminoDe, plataformaActual, type Plataforma } from "./rutas.ts";

/**
 * Lo que se sabe de un transcript leído hasta `bytes`. `resto`: la última línea, si quedó a medias.
 * `creado`: la hora (epoch) de su primera línea fechada, o sea cuándo empezó la conversación.
 */
export type Tema = { custom: string | null; ai: string | null; primero: string | null; creado: number | null; bytes: number; resto: string; pedidos?: string[]; /** El primer texto que contestó el líder (para nombrar un chat cuyo pedido es vago). */ respuesta?: string; usos?: Usos };

/**
 * Lo que el líder hizo y dice dónde trabaja (de sus `tool_use`): los comandos Bash que lanzan `pa` y los archivos que editó
 * (ruta → veces). Acotado: un transcript enorme no lo infla. Con eso y el registry se reubica un líder de la carpeta de inicio
 * (`proyectoPorUso`).
 */
export type Usos = { pa: string[]; rutas: Record<string, number> };
const USOS0: Usos = { pa: [], rutas: {} };
const PA_MAX = 40;
const RUTAS_MAX = 300;
const HERRAMIENTAS_ARCHIVO = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);

/** Suma los `tool_use` de una línea del modelo a `usos` (los de subagentes, no). */
function sumarUsos(usos: Usos | undefined, o: any): Usos | undefined {
  if (o?.type !== "assistant" || o.isSidechain === true || !Array.isArray(o.message?.content)) return usos;
  let u = usos;
  for (const b of o.message.content) {
    if (b?.type !== "tool_use") continue;
    const e = b.input;
    if (b.name === "Bash" && typeof e?.command === "string" && /(?:^|[\s;&|(])pa\s/.test(e.command)) {
      if ((u ?? USOS0).pa.length < PA_MAX) u = { ...(u ?? USOS0), pa: [...(u ?? USOS0).pa, e.command.slice(0, 400)] };
    } else if (HERRAMIENTAS_ARCHIVO.has(b.name)) {
      const f = e?.file_path ?? e?.notebook_path;
      if (typeof f !== "string" || !f) continue;
      const base = u ?? USOS0;
      if (!(f in base.rutas) && Object.keys(base.rutas).length >= RUTAS_MAX) continue;
      u = { ...base, rutas: { ...base.rutas, [f]: (base.rutas[f] ?? 0) + 1 } };
    }
  }
  return u;
}

export const TEMA0: Tema = { custom: null, ai: null, primero: null, creado: null, bytes: 0, resto: "" };

/** El nombre que la app le pone a un líder suyo (`nombreNuevo` en lider-arma.ts): no dice nada, no se muestra. */
export const nombreInterno = (s: string) => /^trama-[0-9a-f]{4}$/.test(s);

/**
 * Un nombre que no eligió nadie: el interno de la app o el que Claude Code le deriva a la sesión de la carpeta («casa-a7»,
 * «servicios-02»), que cambia en cada `--resume`.
 */
export const nombreDeCodigo = (s: string) => nombreInterno(s) || /^\S+-[0-9a-f]{2}$/.test(s);

/**
 * El nombre de una sesión si lo eligió una persona (`--name`, `/rename`), o "". Lo dice `nameSource` (`derived` y `auto` son de
 * Claude Code); sólo un Claude Code viejo, que no lo anota, se adivina por la forma.
 */
export const nombrePuesto = (nombre: string, fuente: unknown): string =>
  fuente === "derived" || fuente === "auto" || (fuente === undefined && nombreDeCodigo(nombre)) ? "" : nombre;

/** Lo del primer mensaje que se guarda: alcanza para buscar proyectos. */
const PRIMERO_MAX = 4000;

/** Cuántos mensajes de la persona se guardan para nombrar el chat (`nombre-corto.ts`): los primeros pueden ser saludos. */
const PEDIDOS_MAX = 5;
const RESPUESTA_MAX = 600;

/** El texto de un mensaje del usuario (no un tool_result, ni lo que inyecta Claude Code). */
function textoUsuario(o: any): string | null {
  if (o.isMeta === true || o.isSidechain === true) return null;
  const c = o.message?.content;
  const t =
    typeof c === "string"
      ? c
      : Array.isArray(c) && !c.some((b: any) => b?.type === "tool_result")
        ? c
            .filter((b: any) => b?.type === "text")
            .map((b: any) => String(b.text ?? ""))
            .join("\n")
        : "";
  // Sin la nota que Trama le antepone a un mensaje (`MARCA_AVISO`, lider-arma.ts): no es lo que dijo la persona.
  const s = cuerpoDe(t.trim().replace(/^(?:\[trama\] [\s\S]*?\n\n)+/, "")).trim();
  if (!s || /^<(command-|local-command|system-reminder|bash-)/.test(s) || s.startsWith("Caveat:")) return null;
  return s;
}

/** El texto que contestó el líder en una línea (no el de un subagente ni el que arma Claude Code), o `undefined`. */
function textoLider(o: any): string | undefined {
  if (o.isSidechain === true || o.message?.model === "<synthetic>" || !Array.isArray(o.message?.content)) return undefined;
  const b = o.message.content.find((x: any) => x?.type === "text" && typeof x.text === "string" && x.text.trim());
  return b ? String(b.text).trim().slice(0, RESPUESTA_MAX) : undefined;
}

/** Suma un pedazo del transcript (lo que sigue a `t.bytes`, que mide `n` bytes). Puro. */
export function avanzarTema(t: Tema, pedazo: string, n: number = Buffer.byteLength(pedazo)): Tema {
  const lineas = (t.resto + pedazo).split("\n");
  const resto = lineas.pop() ?? "";
  let { custom, ai, primero, creado } = t;
  let pedidos = t.pedidos ?? [];
  let usos = t.usos;
  let respuesta = t.respuesta;
  for (const l of lineas) {
    // Sin parsear lo que seguro no sirve: casi todo el transcript, una vez que se tiene el primer mensaje.
    const titulo = l.includes('"custom-title"') || l.includes('"ai-title"');
    const fechada = creado === null && l.includes('"timestamp"');
    const hace = l.includes('"type":"tool_use"') && (l.includes('"name":"Bash"') || l.includes('"file_path"') || l.includes('"notebook_path"'));
    const contesta = respuesta === undefined && primero !== null && l.includes('"type":"assistant"') && l.includes('"type":"text"');
    if (!titulo && !fechada && !hace && !contesta && (pedidos.length >= PEDIDOS_MAX || !l.includes('"user"'))) continue;
    let o: any;
    try {
      o = JSON.parse(l);
    } catch {
      continue;
    }
    if (fechada && typeof o?.timestamp === "string") {
      const ms = Date.parse(o.timestamp);
      if (Number.isFinite(ms)) creado = Math.floor(ms / 1000);
    }
    if (o?.type === "custom-title" && typeof o.customTitle === "string") custom = o.customTitle.trim() || null;
    else if (o?.type === "ai-title" && typeof o.aiTitle === "string") ai = o.aiTitle.trim() || null;
    else if (o?.type === "user" && pedidos.length < PEDIDOS_MAX) {
      const dicho = textoUsuario(o)?.slice(0, PRIMERO_MAX);
      if (dicho) pedidos = [...pedidos, dicho];
      primero ??= dicho ?? null;
    }
    else if (o?.type === "assistant") {
      if (contesta) respuesta = textoLider(o);
      if (hace) usos = sumarUsos(usos, o);
    }
    else if (hace) usos = sumarUsos(usos, o);
  }
  return { custom, ai, primero, creado, bytes: t.bytes + n, resto, pedidos, ...(respuesta === undefined ? {} : { respuesta }), ...(usos ? { usos } : {}) };
}

/**
 * Cuándo se creó un líder (`Lider.creado`, su lugar fijo en la barra): lo primero de su
 * transcript; uno de la app, desde que se lo creó acá (su transcript llega con el primer
 * mensaje). Sin transcript todavía, lo que haya: el arranque de la sesión, o cuándo se lo vio.
 */
export const creadoEn = (transcript: number | null, app: number | undefined, ...resto: (number | undefined)[]) => {
  const antes = [transcript ?? 0, app ?? 0].filter((x) => x > 0);
  return antes.length ? Math.min(...antes) : (resto.find((x) => x && x > 0) ?? 0);
};

/** Una línea: lo primero que dice, sin saltos ni espacios de más. */
export const unaLinea = (s: string) =>
  s
    .split("\n")
    .map((x) => x.trim())
    .find((x) => x !== "")
    ?.replace(/\s+/g, " ") ?? "";

/**
 * El título de un líder: el que le puso Claude Code (un /rename, o el nombre
 * de su sesión si no es el interno de la app), el que generó solo, o su primer
 * mensaje en una línea. Nada: "" (la barra dice "Sesión jefe"). El rename de
 * trama gana sobre todo esto, pero vive en el renderer (`nombres.json`).
 */
export function tituloLider(t: Pick<Tema, "custom" | "ai" | "primero">, sesion: string): string {
  const util = (s: string | null | undefined) => (s && !nombreInterno(s) ? s : null);
  return util(t.custom) ?? util(sesion) ?? t.ai ?? (t.primero ? tituloCorto(t.primero) : "");
}

const TOPE_TITULO = 60;
const SALUDO = /^(?:hola+|holi+|buen(?:os|as)(?:\s+(?:d[ií]as|tardes|noches))?|buen\s+d[ií]a|hey|ey|che|hi|hello|good\s+(?:morning|afternoon|evening))(?:\s+(?:a\s+todos|equipo|claude|gente))?[\s,!.:;¡-]*/iu;
const PRESENTACION = /^(?:[Ss]oy|[Mm]e\s+llamo|[Mm]i\s+nombre\s+es|I['’]?m|I\s+am|[Mm]y\s+name\s+is)\s+\p{Lu}\p{L}*[\s,!.:;-]*(?:y\s+|and\s+)?/u;

/**
 * El título de un líder cuando nadie le puso otro: su primer mensaje en una frase corta (≤60 caracteres). Sin el saludo ni la
 * presentación ("Hola, soy Ana y necesito…" → "Necesito…"), hasta el fin de la primera frase (si es muy corta, con la que sigue)
 * y, si aun así pasa del tope, cortado en una palabra entera con "…". Sin archivos adjuntos (`tituloDeTexto`).
 */
export function tituloCorto(s: string): string {
  const base = tituloDeTexto(s);
  // Sólo traía archivos: sus nombres, tal cual.
  if (!unaLinea(separarAdjuntos(s).texto)) return base;
  let t = base;
  for (const re of [SALUDO, PRESENTACION]) t = t.replace(re, "");
  // Sólo se cuenta como fin de frase un punto con espacio detrás ("Gemini 4.0 Hydrogen" sigue entera).
  const frases = t.split(/(?<=[.!?…])\s+/u).filter((x) => x.trim());
  let f = "";
  for (const x of frases) {
    f = f ? `${f} ${x}` : x;
    if (f.replace(/[.!?…]+$/u, "").length >= 15) break;
  }
  f = f.replace(/[.!?…]+$/u, "").trim() || base;
  if (f.length > TOPE_TITULO) {
    const corte = f.slice(0, TOPE_TITULO - 1);
    const i = corte.lastIndexOf(" ");
    f = `${(i > 20 ? corte.slice(0, i) : corte).replace(/[\s,;:.-]+$/u, "")}…`;
  }
  // Mayúscula inicial sólo si se le sacó el saludo o la presentación: lo que la persona escribió tal cual se deja tal cual.
  return f && t !== base ? f[0].toLocaleUpperCase() + f.slice(1) : f;
}

/**
 * El título de un líder que salió de otro (Ramificar, Editar antes de una compactación): su transcript trae el mismo primer mensaje
 * que el del origen, así que sin esto las dos filas se llaman igual y tras un reinicio se confunden. Mientras tenga el mismo título
 * que el origen lleva "↳ "; uno propio (un /rename, otro título) se deja como está.
 */
export const tituloDeRama = (nombre: string, origen?: { titulo: string }) => (origen && nombre && nombre === origen.titulo ? `↳ ${nombre}` : nombre);

/** Un mensaje como título: sin las líneas de archivo adjunto; si sólo traía archivos, sus nombres. */
export function tituloDeTexto(s: string): string {
  const { texto, archivos } = separarAdjuntos(s);
  return unaLinea(texto) || archivos.map((a) => a.nombre).join(", ");
}

/** Lo que hace falta de un proyecto del registry para reconocerlo en un texto. */
export type ProyectoTexto = { nombre: string; slug: string; ruta: string; alias?: string[]; /** El nombre para mostrar del registry (`titulo`): también cuenta como nombre del proyecto. */ titulo?: string | null };

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * El patrón de una ruta: los separadores valen "/" o "\" (en Windows la app las guarda con "\" y el texto puede traerlas con
 * "/", o al revés). El resto va escapado.
 */
const patronDeRuta = (ruta: string): string => ruta.split(/[\\/]/).map(escapar).join("[\\\\/]");

/**
 * La plataforma que parece tener una ruta: de Windows si tiene unidad ("C:\…") o es UNC ("\\servidor\…"); de POSIX si
 * arranca con "/"; si no, la de acá. Un transcript puede traer rutas de otra máquina: la forma de la ruta manda.
 */
const platDeRuta = (ruta: string, plat: Plataforma): Plataforma => {
  if (/^[A-Za-z]:[\\/]/.test(ruta) || ruta.startsWith("\\\\")) return "win32";
  if (ruta.startsWith("/")) return plat === "win32" ? "linux" : plat;
  return plat;
};

/** La ruta del proyecto con "~" en vez del home, si está dentro de él (`null` si no). En Windows, sin distinguir mayúsculas. */
const conTilde = (ruta: string, home: string, plat: Plataforma): string | null => {
  const h = home.replace(/[\\/]+$/, "");
  if (!h || ruta.length <= h.length) return null;
  const igual = plat === "win32" ? (a: string, b: string) => a.toLowerCase() === b.toLowerCase() : (a: string, b: string) => a === b;
  if (!igual(ruta.slice(0, h.length), h)) return null;
  const c = ruta[h.length];
  if (c !== caminoDe(plat).sep && c !== "/") return null;
  return "~" + ruta.slice(h.length);
};

/**
 * El proyecto del que habla un mensaje: el que aparece primero, por nombre del
 * registry, slug o ruta (la real, con `~/` o por el último pedazo). Devuelve el
 * slug (la carpeta de la barra) o `null`. Un nombre suelto cuenta como palabra
 * entera ("omc" sí en "Retomá omc v2", no en "nomcito").
 */
const DETERMINANTE_PREVIO = new RegExp("(?:^|\\s)(?:el|la|los|las|un|una|unos|unas|al|del|su|sus|mi|mis|tu|tus|nuestr[oa]s?|vuestr[oa]s?|este|esta|est[oe]s|esas?|aquell[oa]s?|the|a|an|my|your|his|her|its|our|their|this|that|these|those)\\s+$", "i");
const PREFIJO_EXPLICITO = new RegExp("(?:^|\\s)(?:proyecto|repo|carpeta|project|repository)\\s+(?:de\\s+)?$", "i");
// Un proyecto que se llama como una palabra de todos los días («que me des ideas») sólo se nombra si se dice que es un
// proyecto, o con «en»; su ruta vale siempre.
const NOMBRES_COMUNES = new Set(["idea", "ideas"]);
const PREFIJO_LUGAR = new RegExp("(?:^|\\s)(?:en|in)\\s+$", "i");

type Coincidencia = {
  slug: string;
  i: number;
  largo: number;
  peso: number;
};

export const nombresDe = (p: ProyectoTexto) => {
  const alias = [...(p.alias ?? []), ...(ALIAS_DEFECTO[p.slug] ?? ALIAS_DEFECTO[p.nombre] ?? [])];
  return [...new Set([p.nombre, p.slug, path.basename(p.ruta), ...(p.titulo ? [p.titulo] : []), ...alias])].filter((x) => x.length >= 2);
};

export function proyectoEnTexto(texto: string, proyectos: ProyectoTexto[], home: string): string | null {
  let mejor: Coincidencia | null = null;
  const textoLimpio = separarAdjuntos(texto).texto;
  const bajo = textoLimpio.toLowerCase();

  for (const p of proyectos) {
    const plat = platDeRuta(p.ruta, plataformaActual());
    const rutas = [p.ruta, conTilde(p.ruta, home, plat)].filter((x): x is string => !!x);
    const nombres = nombresDe(p);

    for (const r of rutas) {
      const re = new RegExp(patronDeRuta(r.toLowerCase()) + "(?![\\w.-])", "g");
      for (const m of bajo.matchAll(re)) {
        if (m.index === undefined) continue;
        const largo = m[0].length;
        const c: Coincidencia = { slug: p.slug, i: m.index, largo, peso: 2 };
        if (!mejor || c.peso > mejor.peso || (c.peso === mejor.peso && (c.i < mejor.i || (c.i === mejor.i && c.largo > mejor.largo)))) {
          mejor = c;
        }
      }
    }

    for (const n of nombres) {
      const re = new RegExp("(?<![\\w./-])" + escapar(n.toLowerCase()) + "(?![\\w-])", "g");
      for (const m of bajo.matchAll(re)) {
        if (m.index === undefined) continue;
        const largo = m[0].length;
        const antes = textoLimpio.slice(0, m.index);
        const original = textoLimpio.slice(m.index, m.index + largo);
        if (NOMBRES_COMUNES.has(n.toLowerCase()) && !PREFIJO_EXPLICITO.test(antes) && !PREFIJO_LUGAR.test(antes)) continue;
        const esPalabraComun = original === original.toLowerCase() && DETERMINANTE_PREVIO.test(antes) && !PREFIJO_EXPLICITO.test(antes);
        const peso = esPalabraComun ? 1 : 2;
        const c: Coincidencia = { slug: p.slug, i: m.index, largo, peso };
        if (!mejor || c.peso > mejor.peso || (c.peso === mejor.peso && (c.i < mejor.i || (c.i === mejor.i && c.largo > mejor.largo)))) {
          mejor = c;
        }
      }
    }
  }
  return mejor?.slug ?? null;
}

// --- Reubicar un líder por lo que hace --------------------------------------------

/** Flags de `pa` que llevan un valor: ese valor no es el proyecto. */
const FLAGS_CON_VALOR = new Set(["--tipo", "-m", "--model", "--effort", "-e", "--id", "--cuenta", "--fase", "--tarea", "--subtarea", "--titulo", "--rubrica", "--leccion", "--integrar", "--descartar", "--actualizar", "--auditar", "--decisiones", "--nota", "--brief-archivo"]);

/** El proyecto que nombra un comando que lanza `pa` (`pa puente-usb --tipo …`, `pa --leer puente-usb "…"`): el primer argumento suelto que es un nombre del registry. */
export function proyectoDeComandoPa(cmd: string, proyectos: ProyectoTexto[]): string | null {
  for (const m of cmd.matchAll(/(?:^|[\s;&|(])pa\s+([^\n;&|]*)/g)) {
    const toks = m[1].split(/\s+/).filter(Boolean);
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (/^["'`$]/.test(t)) break;
      if (t.startsWith("-")) {
        if (FLAGS_CON_VALOR.has(t)) i++;
        continue;
      }
      const bajo = t.toLowerCase();
      const p = proyectos.find((x) => nombresDe(x).some((n) => n.toLowerCase() === bajo));
      if (p) return p.slug;
    }
  }
  return null;
}

/**
 * El proyecto del registry donde trabaja un líder, por lo que hizo y no por lo que dijo su primer mensaje: el primero al que
 * lanzó `pa`, o aquel donde cayó la mayoría de sus Edit/Write (al menos 2 y más de la mitad). Sin evidencia clara, `null`.
 * Sólo vale para un líder que arrancó en el home: lo decide quien llama.
 */
export function proyectoPorUso(usos: Usos | undefined, proyectos: ProyectoTexto[], home: string, plat: Plataforma = plataformaActual()): string | null {
  if (!usos) return null;
  for (const c of usos.pa) {
    const slug = proyectoDeComandoPa(c, proyectos);
    if (slug) return slug;
  }
  const veces = new Map<string, number>();
  let total = 0;
  for (const [f, n] of Object.entries(usos.rutas)) {
    total += n;
    const abs = f.startsWith("~/") ? home + f.slice(1) : f;
    // La plataforma de la ruta (una de Windows en una máquina de Linux, o al revés): el separador y las mayúsculas mandan.
    const p = platDeRuta(abs, plat);
    const sep = caminoDe(p).sep;
    const kAbs = claveRuta(abs, p);
    const kHome = platDeRuta(home, plat) === p ? claveRuta(home, p) : null;
    // El más específico: un proyecto dentro de otro (la ruta más larga que contiene el archivo).
    let mejor: ProyectoTexto | null = null;
    let mejorLargo = 0;
    for (const pr of proyectos) {
      const kRuta = claveRuta(pr.ruta, p);
      if (kRuta === kHome) continue;
      if (kAbs !== kRuta && !kAbs.startsWith(kRuta + sep)) continue;
      if (!mejor || kRuta.length > mejorLargo) {
        mejor = pr;
        mejorLargo = kRuta.length;
      }
    }
    if (mejor) veces.set(mejor.slug, (veces.get(mejor.slug) ?? 0) + n);
  }
  let ganador: string | null = null;
  let max = 0;
  for (const [slug, n] of veces) if (n > max) [ganador, max] = [slug, n];
  return ganador && max >= 2 && max * 2 > total ? ganador : null;
}

// --- Del disco, con caché por sesión ----------------------------------------------

/** Más de esto por lectura: un transcript enorme se lee de a pedazos, sin cargarlo entero. */
const PEDAZO = 1 << 22;

const cache = new Map<string, { archivo: string; tema: Tema }>();

/** El tema del transcript de `sid`, leyendo sólo lo que creció desde la última vez. Nunca rechaza. */
export async function temaDe(sid: string, archivo: string | null): Promise<Tema> {
  if (!archivo) return TEMA0;
  let c = cache.get(sid);
  if (!c || c.archivo !== archivo) cache.set(sid, (c = { archivo, tema: TEMA0 }));
  try {
    const { size } = await stat(archivo);
    // Más chico: lo reescribieron. Se empieza de nuevo.
    if (size < c.tema.bytes) c.tema = TEMA0;
    if (size === c.tema.bytes) return c.tema;
    const f = await open(archivo, "r");
    try {
      let t = c.tema;
      const buf = Buffer.alloc(Math.min(PEDAZO, size - t.bytes));
      while (t.bytes < size) {
        const { bytesRead } = await f.read(buf, 0, Math.min(buf.length, size - t.bytes), t.bytes);
        if (bytesRead <= 0) break;
        // Corta en el último salto de línea: un carácter de varios bytes no queda partido.
        const fin = buf.lastIndexOf(10, bytesRead - 1);
        const n = fin < 0 ? bytesRead : fin + 1;
        t = avanzarTema(t, buf.toString("utf8", 0, n), n);
      }
      c.tema = t;
    } finally {
      await f.close();
    }
  } catch {}
  return c.tema;
}
