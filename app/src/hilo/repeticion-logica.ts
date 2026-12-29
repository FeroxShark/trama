// La repetición de un turno (./Repeticion.tsx), sin DOM: de los pasos reales salen a lo sumo ocho momentos (qué leyó, qué cambió,
// qué probó y cómo quedó). Sólo cuenta lo que pasó: un paso sin resultado, rechazado o fallado no «leyó» ni «cambió» nada, y la
// cantidad de pruebas sale sólo si está escrita en la salida. Puro: lo prueba `tests/repeticion-logica.test.ts`.
import { rutaImagen } from "../../electron/imagen-ruta.ts";
import type { Herramienta } from "../datos/contrato.ts";
import { dichoDe, delegaPa, nombreArchivo, ocultarSecretos, recortarDetalle } from "./actividad-logica.ts";
import { esEspera } from "./accion-tipo.ts";
import { correPruebas, NO_ES_FALLA } from "./reacciones-logica.ts";
import { CORTE, diffLineas } from "./herramientas.ts";
import type { Dicho } from "./trabajando-tipos.ts";

export const MAX_MOMENTOS = 8;
/** Cuántas cosas (nombres o frases) se muestran en un momento; el resto va como «y N más». */
export const MAX_COSAS = 5;
/** Lo que dura como mucho todo lo que avanza solo (ms): con la entrada, menos de 12 segundos. */
export const TOTAL_MS = 10_500;
const MOMENTO_MAX_MS = 2200;

export type Clase = "leyo" | "miro" | "busco" | "web" | "cambio" | "probo" | "corrio" | "delego" | "otro";
export type Imagen = { tipo: string; datos: string };

export type Cuentas = { pasaron: number; fallaron: number };

/** Un archivo leído, mirado o cambiado, como se dibuja. `mas`/`menos` sólo si se saben enteros; `imagen` o `ruta`, sólo si la miró. */
export type Ficha = { nombre: string; mas?: number; menos?: number; imagen?: Imagen; ruta?: string };

export type Actividad = {
  tipo: Clase;
  /** Archivos distintos (leer, mirar, cambiar) o llamadas (el resto). En `probo`, corridas. */
  n: number;
  cosas: Dicho[];
  /** Sólo `leyo`, `miro` y `cambio`: uno por archivo distinto. */
  fichas?: Ficha[];
  /** Comandos que terminaron con error (`corrio`). */
  fallos: number;
  /** Sólo `probo`: la última corrida. `cuentas` en null: la salida no dice cuántas. */
  cuentas?: Cuentas | null;
  fallo?: boolean;
  antesFallo?: boolean;
};

export type Comparacion = { tipo: "comparo"; nombre: string; antes: Imagen; ahora: Imagen };

export type Cierre = {
  tipo: "quedo";
  parado: boolean;
  /** La primera oración de lo que contestó; `""` si no contestó nada. */
  texto: string;
  leidos: number;
  cambiados: number;
  /** `null`: no corrió pruebas. */
  pruebas: { cuentas: Cuentas | null; fallo: boolean } | null;
  /** Pasos que terminaron con error, de cualquier clase. */
  fallos: number;
  /** Cómo se veía al final: la última imagen que miró después del último cambio (`imagen` si trajo bytes, o `ruta` si se lee del disco). */
  imagen?: { nombre: string; imagen?: Imagen; ruta?: string };
};

export type Momento = Actividad | Comparacion | Cierre;

const COMANDOS = new Set(["Bash", "PowerShell"]);
const LEEN = new Set(["Read", "NotebookRead", "read_file", "view_file", "view_file_outline", "view_code_item"]);
const CAMBIAN = new Set(["Edit", "MultiEdit", "NotebookEdit", "Write", "edit_file", "replace_file_content", "multi_replace_file_content", "write_file", "write_to_file"]);
const BUSCAN = new Set(["Grep", "Glob", "grep_search", "find_by_name", "codebase_search"]);
const WEB = new Set(["WebSearch", "WebFetch", "search_web", "read_url_content"]);
const DELEGAN = new Set(["Task", "Agent", "invoke_subagent"]);
/** Lo que es del andamiaje y no del trabajo. */
const NO_CUENTA = /^(?:TodoWrite|TaskCreate|TaskUpdate|TaskList|TaskGet|TaskOutput|TaskStop|Skill|ToolSearch|AskUserQuestion|EnterPlanMode|ExitPlanMode|ReadNotifications)$/;
const ES_IMAGEN = /\.(?:png|jpe?g|gif|webp|bmp|avif|heic)$/i;
const ES_CAPTURA = /screenshot|screen_shot|captura|snapshot/i;

const texto = (x: unknown): string => (typeof x === "string" ? x : "");
const rutaDe = (p: Herramienta) => texto(p.entrada.file_path ?? p.entrada.notebook_path ?? p.entrada.path ?? p.entrada.AbsolutePath ?? p.entrada.TargetFile);
const comandoDe = (p: Herramienta) => (COMANDOS.has(p.nombre) ? texto(p.entrada.command) : "");

/** El paso pasó de verdad: volvió, no lo rechazaron ni lo cortaron, y es trabajo (no andamiaje ni una espera). */
function ocurrio(p: Herramienta): boolean {
  const r = p.resultado;
  if (!r || NO_CUENTA.test(p.nombre) || (r.error && NO_ES_FALLA.test(r.texto))) return false;
  return !(COMANDOS.has(p.nombre) && esEspera(p.nombre, comandoDe(p)));
}

function claseDe(p: Herramienta): Clase {
  const cmd = comandoDe(p);
  if (COMANDOS.has(p.nombre)) {
    // Lanzado al fondo, lo que volvió no dice cómo salió: es un comando y no una prueba hecha.
    if (!p.entrada.run_in_background && correPruebas(cmd)) return "probo";
    return delegaPa(cmd) ? "delego" : "corrio";
  }
  if (LEEN.has(p.nombre)) return ES_IMAGEN.test(rutaDe(p)) ? "miro" : "leyo";
  if (CAMBIAN.has(p.nombre)) return "cambio";
  if (BUSCAN.has(p.nombre)) return "busco";
  if (WEB.has(p.nombre)) return "web";
  if (DELEGAN.has(p.nombre)) return "delego";
  if (ES_CAPTURA.test(p.nombre)) return "miro";
  return "otro";
}

const ERROR_SIN_EFECTO = new Set<Clase>(["leyo", "miro", "busco", "web", "cambio", "delego", "otro"]);

type Suelto = { clase: Clase; p: Herramienta };

/** Los pasos que cuentan, cada uno con su clase. Lo que falló sin ser un comando no hizo nada: no entra. */
function sueltos(pasos: readonly Herramienta[]): Suelto[] {
  return pasos.flatMap((p) => {
    if (!ocurrio(p)) return [];
    const clase = claseDe(p);
    return p.resultado!.error && ERROR_SIN_EFECTO.has(clase) ? [] : [{ clase, p }];
  });
}

/** Si el turno tiene algo para repetir. Barato: se pregunta en cada repintado. */
export const hayRepeticion = (pasos: readonly Herramienta[]): boolean => pasos.some((p) => ocurrio(p) && !(p.resultado!.error && ERROR_SIN_EFECTO.has(claseDe(p))));

// ---------- cuántas pasaron ----------

const ANSI = new RegExp("\\u001b\\[[0-9;?]*[ -/]*[@-~]", "g");

const contar = (s: string, palabra: string) => Number(new RegExp(`(\\d+) ${palabra}`).exec(s)?.[1] ?? 0);

/**
 * Cuántas pasaron y cuántas fallaron, sólo si la salida lo escribe (node --test, vitest, jest, pytest, unittest, cargo test).
 * La ventana recibe el final de la salida: recortada, cargo o varios corredores pueden haber dicho más arriba otra parte, y
 * entonces no se dice ningún número.
 */
export function cuentasDePruebas(salida: string, comando: string): Cuentas | null {
  const recortada = salida.startsWith("…\n");
  if (recortada && (/\bcargo\b/.test(comando) || correPruebas(comando) > 1)) return null;
  let pasaron = 0;
  let fallaron = 0;
  let hubo = false;
  let corridas: number | null = null;
  const sumar = (p: number, f: number) => {
    pasaron += p;
    fallaron += f;
    hubo = true;
  };
  for (const cruda of salida.replace(ANSI, "").split("\n")) {
    const l = cruda.trim();
    let m: RegExpExecArray | null;
    if ((m = /^(?:#|ℹ) (pass|fail|cancelled) (\d+)$/.exec(l))) {
      if (m[1] === "pass") sumar(Number(m[2]), 0);
      else fallaron += Number(m[2]);
    } else if ((m = /^Tests\s+(\d+ .*)\(\d+\)$/.exec(l) ?? /^Tests:\s+(.*),\s*\d+ total$/.exec(l))) {
      sumar(contar(m[1]!, "passed"), contar(m[1]!, "failed"));
    } else if ((m = /^=*\s*((?:\d+ (?:passed|failed|errors?|skipped|deselected|xfailed|xpassed|warnings?|rerun)(?:, )?)+) in [\d.]+s(?: \([\d:]+\))?\s*=*$/.exec(l))) {
      if (/passed|failed/.test(m[1]!)) sumar(contar(m[1]!, "passed"), contar(m[1]!, "failed") + contar(m[1]!, "errors?"));
    } else if ((m = /^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed;/.exec(l))) {
      sumar(Number(m[1]), Number(m[2]));
    } else if ((m = /^Ran (\d+) tests? in [\d.]+s$/.exec(l))) {
      corridas = Number(m[1]);
    } else if (corridas !== null && (m = /^(?:OK|FAILED)(?: \((.*)\))?$/.exec(l))) {
      const x = m[1] ?? "";
      const n = (k: string) => Number(new RegExp(`${k}=(\\d+)`).exec(x)?.[1] ?? 0);
      const mal = n("failures") + n("errors");
      sumar(Math.max(0, corridas - mal - n("skipped")), mal);
      corridas = null;
    }
  }
  return hubo && pasaron + fallaron > 0 ? { pasaron, fallaron } : null;
}

// ---------- los momentos ----------

/** El nombre corto de lo que toca un paso, en palabras. */
function cosaDe({ clase, p }: Suelto): Dicho | null {
  if (clase === "leyo" || clase === "cambio" || clase === "miro") {
    const r = rutaDe(p);
    return r ? { d: recortarDetalle(ocultarSecretos(nombreArchivo(r)), 40) } : null;
  }
  if (clase === "delego") {
    const q = texto(p.entrada.description) || delegaPa(comandoDe(p)) || texto(p.entrada.prompt);
    return q ? { d: recortarDetalle(ocultarSecretos(q), 60) } : null;
  }
  return dichoDe(p.nombre, p.entrada);
}

// ---------- lo que se dibuja de cada archivo ----------

/** La imagen que devolvió el paso, si sus datos están. */
function imagenDe(p: Herramienta): Imagen | null {
  const img = p.resultado?.imagenes?.[0];
  return img && !img.pendiente && img.datos ? { tipo: img.tipo, datos: img.datos } : null;
}

/** Un texto de la entrada que llegó entero: cortado (en el chat o en la copia del disco) no se puede contar. */
const entero = (v: unknown): v is string => typeof v === "string" && v.length < CORTE && v.length !== 500;

/** Cuántas líneas puso y sacó esa edición; `null` si no se sabe (escritura entera, recortada, «reemplazar todo» u otra herramienta). */
export function lineasCambiadas(p: Herramienta): { mas: number; menos: number } | null {
  if (p.cortado || (p.nombre !== "Edit" && p.nombre !== "MultiEdit")) return null;
  const cambios = Array.isArray(p.entrada.edits) ? (p.entrada.edits as Record<string, unknown>[]) : [p.entrada];
  let mas = 0;
  let menos = 0;
  for (const c of cambios) {
    if (c.replace_all || !entero(c.old_string) || !entero(c.new_string)) return null;
    for (const l of diffLineas(c.old_string, c.new_string)) {
      if (l.tipo === "+") mas++;
      else if (l.tipo === "-") menos++;
    }
  }
  return mas || menos ? { mas, menos } : null;
}

function fichasDe(clase: Clase, de: Suelto[]): Ficha[] {
  const porRuta = new Map<string, { ficha: Ficha; sinCifras: boolean }>();
  for (const { p } of de) {
    const ruta = rutaDe(p);
    const k = ruta || p.id || p.nombre;
    const x = porRuta.get(k) ?? { ficha: { nombre: ruta ? recortarDetalle(ocultarSecretos(nombreArchivo(ruta)), 40) : "" }, sinCifras: false };
    porRuta.set(k, x);
    if (clase === "miro") {
      x.ficha.imagen = imagenDe(p) ?? x.ficha.imagen;
      // Sin sus datos (llegan diferidos), se lee del disco; si la lectura falló, no hubo imagen.
      if (!x.ficha.imagen && !p.resultado?.error && ruta && rutaImagen(ruta)) x.ficha.ruta = ruta;
    }
    if (clase !== "cambio") continue;
    const c = lineasCambiadas(p);
    if (!c) x.sinCifras = true;
    else Object.assign(x.ficha, { mas: (x.ficha.mas ?? 0) + c.mas, menos: (x.ficha.menos ?? 0) + c.menos });
  }
  return [...porRuta.values()].map(({ ficha, sinCifras }) => (sinCifras ? { nombre: ficha.nombre } : ficha));
}

/** La última imagen que miró después del último cambio; sin cambios no hay «cómo quedó» que mostrar. */
function comoQuedo(xs: Suelto[]): Cierre["imagen"] {
  const cambio = xs.map((s) => s.clase).lastIndexOf("cambio");
  if (cambio < 0) return undefined;
  for (const { clase, p } of xs.slice(cambio + 1).reverse()) {
    if (clase !== "miro") continue;
    const ruta = rutaDe(p);
    const imagen = imagenDe(p);
    if (imagen) return { nombre: ocultarSecretos(nombreArchivo(ruta)), imagen };
    if (!p.resultado?.error && ruta && rutaImagen(ruta)) return { nombre: ocultarSecretos(nombreArchivo(ruta)), ruta };
  }
  return undefined;
}

const clave = (d: Dicho) => ("d" in d ? d.d : `${d.c}:${JSON.stringify(d.v ?? {})}`);

function momentoDe(clase: Clase, de: Suelto[]): Actividad {
  const cosas = new Map<string, Dicho>();
  for (const s of de) {
    const c = cosaDe(s);
    if (c) cosas.set(clave(c), c);
  }
  const porArchivo = clase === "leyo" || clase === "cambio" || clase === "miro";
  const fichas = porArchivo ? fichasDe(clase, de) : null;
  const a: Actividad = { tipo: clase, n: fichas ? fichas.length : de.length, cosas: [...cosas.values()], fallos: de.filter((s) => s.p.resultado!.error).length };
  if (fichas) a.fichas = fichas;
  if (clase !== "probo") return a;
  const mal = (s: Suelto) => s.p.resultado!.error || !!cuentasDePruebas(s.p.resultado!.texto, comandoDe(s.p))?.fallaron;
  const ultima = de.at(-1)!;
  a.cuentas = cuentasDePruebas(ultima.p.resultado!.texto, comandoDe(ultima.p));
  a.fallo = mal(ultima);
  a.antesFallo = !a.fallo && de.slice(0, -1).some(mal);
  return a;
}

/** Cuando no entran todas las clases, cuáles se quedan con un momento propio. */
const IMPORTA: Clase[] = ["cambio", "probo", "leyo", "delego", "corrio", "busco", "miro", "web", "otro"];

function agrupar(xs: Suelto[], lugares: number): { clase: Clase; de: Suelto[] }[] {
  // Primero los seguidos de la misma clase: así la repetición va en el orden en que pasó.
  const tandas: { clase: Clase; de: Suelto[] }[] = [];
  for (const s of xs) {
    const u = tandas.at(-1);
    if (u?.clase === s.clase) u.de.push(s);
    else tandas.push({ clase: s.clase, de: [s] });
  }
  if (tandas.length <= lugares) return tandas;
  // No entran: una por clase. Las pruebas van donde fue la última (es lo que quedó); el resto, donde empezó.
  const porClase = new Map<Clase, { de: Suelto[]; en: number }>();
  xs.forEach((s, i) => {
    const g = porClase.get(s.clase) ?? { de: [], en: i };
    g.de.push(s);
    if (s.clase === "probo") g.en = i;
    porClase.set(s.clase, g);
  });
  let grupos = [...porClase].map(([clase, g]) => ({ clase, ...g }));
  if (grupos.length > lugares) {
    const quedan = new Set(IMPORTA.filter((c) => porClase.has(c) && c !== "otro").slice(0, lugares - 1));
    const resto = grupos.filter((g) => !quedan.has(g.clase));
    grupos = [...grupos.filter((g) => quedan.has(g.clase)), { clase: "otro", de: resto.flatMap((g) => g.de), en: Infinity }];
  }
  return grupos.sort((a, b) => a.en - b.en);
}

/** Dos miradas a una imagen con el mismo nombre, con algo distinto entre una y otra; la comparación más reciente. */
export function antesYAhora(pasos: readonly Herramienta[]): Comparacion | null {
  const vistas = new Map<string, { nombre: string; antes: Imagen; ahora: Imagen | null; en: number }>();
  pasos.forEach((p, i) => {
    const img = p.resultado && !p.resultado.error && LEEN.has(p.nombre) && ES_IMAGEN.test(rutaDe(p)) ? p.resultado.imagenes?.[0] : null;
    if (!img || img.pendiente || !img.datos) return;
    const nombre = nombreArchivo(rutaDe(p));
    const k = nombre.toLowerCase();
    const v = vistas.get(k);
    const imagen = { tipo: img.tipo, datos: img.datos };
    if (!v) vistas.set(k, { nombre, antes: imagen, ahora: null, en: i });
    else if (imagen.datos !== v.antes.datos) Object.assign(v, { ahora: imagen, en: i });
    else Object.assign(v, { ahora: null });
  });
  const par = [...vistas.values()].filter((v) => v.ahora).sort((a, b) => b.en - a.en)[0];
  return par ? { tipo: "comparo", nombre: ocultarSecretos(par.nombre), antes: par.antes, ahora: par.ahora! } : null;
}

/** La primera oración de la respuesta, sin marcas de markdown. */
export function primeraOracion(respuesta: string, max = 160): string {
  const renglon =
    respuesta
      .replace(/```[\s\S]*?(?:```|$)/g, "\n")
      .split("\n")
      .map((l) => l.replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/, "").replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]{1,3}(?=\S)|(?<=\S)[*_`]{1,3}(?![\w])/g, "").trim())
      .find((l) => l && !l.startsWith("|") && !/:$/.test(l)) ?? "";
  const corte = /^.*?[.!?](?=\s|$)/.exec(renglon)?.[0] ?? renglon;
  return recortarDetalle(ocultarSecretos(corte), max);
}

/** Los momentos del turno, en orden y terminando en cómo quedó; vacío si no hay nada que repetir. */
export function momentosDe(pasos: readonly Herramienta[], { respuesta = "", parado = false }: { respuesta?: string; parado?: boolean } = {}): Momento[] {
  const xs = sueltos(pasos);
  if (!xs.length) return [];
  const par = antesYAhora(pasos);
  const actos = agrupar(xs, MAX_MOMENTOS - 1 - (par ? 1 : 0)).map((g) => momentoDe(g.clase, g.de));
  const de = (c: Clase) => xs.filter((s) => s.clase === c);
  const probadas = de("probo").length ? momentoDe("probo", de("probo")) : null;
  const cierre: Cierre = {
    tipo: "quedo",
    parado,
    texto: primeraOracion(respuesta),
    leidos: momentoDe("leyo", de("leyo")).n,
    cambiados: momentoDe("cambio", de("cambio")).n,
    pruebas: probadas ? { cuentas: probadas.cuentas ?? null, fallo: !!probadas.fallo } : null,
    fallos: pasos.filter((p) => ocurrio(p) && p.resultado!.error).length,
  };
  const imagen = comoQuedo(xs);
  if (imagen) cierre.imagen = imagen;
  return [...actos, ...(par ? [par] : []), cierre];
}

/**
 * Cuánto se queda cada momento antes de pasar solo (ms); el último (cómo quedó) no pasa: va 0. El antes y ahora vale por dos: la
 * cortina tarda 1,2 s y después hay que llegar a mirar.
 */
export function duraciones(momentos: readonly Momento[]): number[] {
  const peso = momentos.map((m, i) => (i === momentos.length - 1 ? 0 : m.tipo === "comparo" ? 2 : 1));
  const uno = Math.min(MOMENTO_MAX_MS, Math.floor(TOTAL_MS / Math.max(1, peso.reduce((s: number, p) => s + p, 0))));
  return peso.map((p) => p * uno);
}
