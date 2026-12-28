// Qué está haciendo un líder de la app, clasificado para la tarjeta del chat (src/hilo/Actividad.tsx, dirección C de
// referencias/maquetas/actividad): el tipo de escena (pensando, web, código, editando, comando, delegando, permiso,
// escribiendo), el verbo, lo concreto en una pastilla y los pasos que ya pasaron. Sin React: devuelve claves
// (`hz.*`) y textos ya limpios; los traduce la vista.
import type { EsperaWorker } from "./techo-logica.ts";
import type { HaceLider } from "../datos/contrato";
import { t, type Clave } from "../i18n/index.ts";
import { esEspera } from "./accion-tipo.ts";
import { ocultarSecretos } from "../../electron/ocultar-secretos.ts";
import type { Dicho } from "./trabajando-tipos.ts";

// Vive en electron/ porque el main tapa con la misma regla lo que escribe el modelo antes de mandarlo (trabajo-stream.ts).
export { ocultarSecretos };

// Los contadores del pie de la tarjeta, con el plural bien: una clave para el 1 y otra para el resto (como directo.espera / directo.esperaN).
export const cuentaPasos = (n: number) => (n === 1 ? t("hz.paso1") : t("hz.pasos", { n }));
export const cuentaMas = (n: number) => (n === 1 ? t("hz.mas1") : t("hz.mas", { n }));
/** `escrito`: el número ya como se muestra ("1,2k"); sólo exactamente 1 usa el singular. */
export const cuentaTokens = (n: number, escrito: string) => (n === 1 ? t("hace.token1") : t("hace.tokens", { n: escrito }));

export type Tipo = "pensando" | "web" | "codigo" | "editando" | "comando" | "delegando" | "permiso" | "escribiendo";

export type Actividad = {
  tipo: Tipo;
  /** Clave de i18n del verbo ("Leyendo"). */
  verbo: string;
  /** Lo concreto, ya limpio y corto (para la pastilla mono). Si es una clave de i18n, `detalleClave` la nombra. */
  detalle: string;
  /** Si la pastilla es una frase fija: su clave de i18n (con `detalle` de variable `d`, si hay). */
  detalleClave?: string;
  /** El dibujo de lo concreto (Bash → terminal, Read → archivo…). */
  icono: Icono;
};

/** Un paso que ya pasó: lo que hacía y cuánto tardó (en s; sólo importa para el razonamiento). */
export type Paso = { hace: HaceLider; seg: number };

/** Lo que dicen los pasos: la clave de i18n (`hz.p.*`) y su variable `d` (o `s`). */
export type TextoPaso = { clave: string; d: string; s?: number };

/** Los pasos de atrás que se muestran de entrada (el más reciente primero); el resto, tras "+N pasos". */
export const PASOS = 3;
/** Los pasos que se guardan del turno (los más viejos se pierden; `n` sigue contando). */
export const MAX_PASOS = 40;

/** En qué anda el líder, para el punto de color de la tarjeta. */
export type Estado = "espera" | "piensa" | "herramienta" | "escribe" | "permiso";

/** El estado de una actividad: esperando al modelo, razonando, con una herramienta, redactando o esperando al usuario. */
export function estadoDe(a: Actividad): Estado {
  if (a.tipo === "permiso") return "permiso";
  if (a.tipo === "escribiendo") return "escribe";
  if (a.tipo === "pensando") return a.detalleClave === "hz.d.esperando" ? "espera" : "piensa";
  return "herramienta";
}

/** La clase de icono de lo que hace o hizo (la vista elige el dibujo). */
export type Icono = "pensar" | "leer" | "buscar" | "editar" | "escribir" | "correr" | "web" | "delegar" | "esperar" | "texto" | "permiso" | "compactar" | "mcp" | "skill" | "fondo" | "otro";

export function iconoDe(h: HaceLider): Icono {
  if (h.que === "pensando" || h.que === "pidiendo") return "pensar";
  if (h.que === "escribiendo") return "texto";
  if (h.que === "compactando") return "compactar";
  if (h.que !== "herramienta") return "otro";
  if (esEspera(h.nombre, h.detalle)) return "esperar";
  if (h.nombre.startsWith("mcp__")) return "mcp";
  if (h.nombre === "Skill") return "skill";
  const p = partes(h);
  switch (p.tipo) {
    case "web":
      return "web";
    case "editando":
      return ESCRIBIR.has(h.nombre) ? "escribir" : "editar";
    case "delegando":
      return "delegar";
    case "permiso":
      return "permiso";
    case "codigo":
      return LEER.has(h.nombre) ? "leer" : "buscar";
    case "comando":
      return h.nombre === "Bash" ? "correr" : "otro";
    default:
      return "otro";
  }
}

/** Lo largo se pliega en la tarjeta (con "Ver todo"), nunca se corta: a partir de estos caracteres. */
export const PLIEGUE = 200;

/** ¿Pasa de `PLIEGUE`? La vista lo muestra plegado con un botón para desplegarlo. */
export const muyLargo = (s: string): boolean => s.length > PLIEGUE;

/** Una línea, sin espacios de más. Entera: lo largo lo pliega la vista, no lo corta acá. */
export function unaLinea(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** Una ruta con el home como `~`. Entera: se lee de punta a punta (con wrap). */
export function rutaLegible(r: string): string {
  return r.trim().replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~");
}

/** `cd /algún/lado && npm test` → `npm test` (lo que importa es el comando, no dónde se paró). */
export function limpiarComando(cmd: string): string {
  let c = cmd.trim();
  for (;;) {
    const m = c.match(/^cd\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:&&|;)\s*/);
    if (!m) break;
    c = c.slice(m[0].length);
  }
  return unaLinea(c || cmd);
}

/** El dominio de una URL (`developer.mozilla.org`), o la URL acortada si no se entiende. */
export function dominio(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    const h = url.match(/^(?:[a-z]+:\/\/)?(?:www\.)?([^/\s?#]+)/i)?.[1];
    return h ?? unaLinea(url);
  }
}

// `pa <proyecto> "<tarea>"` lanza un worker: es delegar. Las demás formas (integrar, ver la lista, esperar…) son un comando más.
const PA_GESTION = new Set(["--integrar", "--no-integrar", "--hilos", "--hilo", "--esperar", "--parar", "--revertir", "--nota", "--rinde", "--leer", "--tests", "--archivar", "--descartar", "--retomar", "--ayuda", "-h", "--help", "--json"]);
const PA_VALOR = new Set(["--tipo", "--modelo", "--model", "--effort", "--esfuerzo", "--jefe", "--rama", "--en"]);

/** A quién delega un `pa …` del Bash ("hilos · arreglar el índice"), o `null` si no es lanzar un worker. */
export function delegaPa(cmd: string): string | null {
  const c = limpiarComando(cmd);
  if (!/^pa\s/.test(c)) return null;
  const toks = c.slice(2).match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  const libres: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const x = toks[i];
    if (PA_GESTION.has(x.split("=")[0])) return null;
    if (x === "--") {
      libres.push(...toks.slice(i + 1));
      break;
    }
    if (x.startsWith("-")) {
      if (PA_VALOR.has(x)) i++;
      continue;
    }
    libres.push(x);
  }
  const [proy, ...tarea] = libres;
  if (!proy || !/^[\w.-]+$/.test(proy)) return null;
  const t = tarea.join(" ").replace(/^["']|["']$/g, "");
  return t ? `${proy} · ${t}` : proy;
}

const LEER = new Set(["Read", "NotebookRead", "read_file", "view_file", "view_file_outline", "view_code_item"]);
const EDITAR = new Set(["Edit", "MultiEdit", "NotebookEdit", "edit_file", "replace_file_content", "multi_replace_file_content"]);
const ESCRIBIR = new Set(["Write", "write_file", "write_to_file"]);
const DELEGAR = new Set(["Task", "Agent", "invoke_subagent"]);

/** Un Grep: «patrón» en la carpeta. */
const buscando = (d: string, extra: string | undefined) => unaLinea(extra ? `«${d}» ${t("hz.d.enCarpeta", { e: rutaLegible(extra) })}` : `«${d}»`);

type Partes = { tipo: Tipo; verbo: string; paso: string; d: string | null; fija?: string };

function partes(h: HaceLider): Partes {
  if (h.que === "pidiendo") return { tipo: "pensando", verbo: "hz.pensando", paso: "hz.p.penso", d: null, fija: "hz.d.esperando" };
  if (h.que === "pensando") return { tipo: "pensando", verbo: "hz.pensando", paso: "hz.p.penso", d: null, fija: "hz.d.oculto" };
  if (h.que === "escribiendo") return { tipo: "escribiendo", verbo: "hz.escribiendo", paso: "hz.p.escribio", d: null, fija: "hz.d.respuesta" };
  if (h.que === "compactando") return { tipo: "pensando", verbo: "hace.compactando", paso: "hz.p.uso", d: null };
  if (h.que !== "herramienta") return { tipo: "pensando", verbo: "hz.pensando", paso: "hz.p.uso", d: null };
  const { nombre: n, detalle: d, extra } = h;
  if (n === "ExitPlanMode") return { tipo: "permiso", verbo: "hz.permiso", paso: "hz.p.uso", d: null, fija: "hz.d.plan" };
  if (n === "AskUserQuestion") return { tipo: "permiso", verbo: "hz.permiso", paso: "hz.p.uso", d: null, fija: "hz.d.pregunta" };
  if (n === "WebSearch") return { tipo: "web", verbo: "hz.web.buscar", paso: "hz.p.webBusco", d: d ? unaLinea(`«${d}»`) : n };
  if (n === "WebFetch") return { tipo: "web", verbo: "hz.web.leer", paso: "hz.p.leyo", d: d ? dominio(d) : n };
  if (LEER.has(n)) return { tipo: "codigo", verbo: "hz.leer", paso: "hz.p.leyo", d: d ? rutaLegible(d) : n };
  if (n === "Grep") return { tipo: "codigo", verbo: "hz.buscar", paso: "hz.p.busco", d: d ? buscando(d, extra) : n };
  if (n === "Glob") return { tipo: "codigo", verbo: "hz.buscarArchivos", paso: "hz.p.busco", d: d ? buscando(d, extra) : n };
  if (n === "ToolSearch") return { tipo: "codigo", verbo: "hz.buscar", paso: "hz.p.busco", d: d ? unaLinea(`«${d}»`) : n };
  if (EDITAR.has(n)) return { tipo: "editando", verbo: "hz.editar", paso: "hz.p.edito", d: d ? rutaLegible(d) : n };
  if (ESCRIBIR.has(n)) return { tipo: "editando", verbo: "hz.escribirArchivo", paso: "hz.p.escribioArchivo", d: d ? rutaLegible(d) : n };
  if (DELEGAR.has(n)) return { tipo: "delegando", verbo: "hz.delegar", paso: "hz.p.delego", d: d ? unaLinea(extra ? `${extra} · ${d}` : d) : (extra ?? n) };
  if (n === "Bash") {
    const pa = d ? delegaPa(d) : null;
    if (pa) return { tipo: "delegando", verbo: "hz.delegar", paso: "hz.p.delego", d: unaLinea(pa) };
    return { tipo: "comando", verbo: "hz.correr", paso: "hz.p.corrio", d: d ? limpiarComando(d) : n };
  }
  return { tipo: "comando", verbo: "hz.usar", paso: "hz.p.uso", d: unaLinea(d ? `${n}: ${d}` : n) };
}

/** Lo que hace el líder ahora, a la vista de la tarjeta. */
export function clasificar(h: HaceLider): Actividad {
  const p = partes(h);
  const icono = iconoDe(h);
  if (p.fija) return { tipo: p.tipo, verbo: p.verbo, detalle: p.d ?? "", detalleClave: p.fija, icono };
  return { tipo: p.tipo, verbo: p.verbo, detalle: p.d ?? "", icono };
}

/** Un pedido de permiso sin contestar (`Pedido` de vivo.ts): "Te necesita", con qué. */
export function clasificarPedido(p: { herramienta: string; detalle: string | null; plan: string | null; preguntas: { question: string }[] | null }): Actividad {
  if (p.plan !== null || p.herramienta === "ExitPlanMode") return { tipo: "permiso", verbo: "hz.permiso", detalle: "", detalleClave: "hz.d.plan", icono: "permiso" };
  if (p.preguntas?.length) return { tipo: "permiso", verbo: "hz.permiso", detalle: unaLinea(p.preguntas[0].question), detalleClave: "hz.d.pregunta", icono: "permiso" };
  const d = p.detalle ? (p.herramienta === "Bash" ? limpiarComando(p.detalle) : unaLinea(p.detalle)) : "";
  return { tipo: "permiso", verbo: "hz.permiso", detalle: unaLinea(d ? `${p.herramienta}: ${d}` : p.herramienta), detalleClave: "hz.d.permiso", icono: "permiso" };
}

/** El paso ya pasado, en palabras ("Leyó src/x.ts", "Pensó 6 s"), o `null` si no vale la pena mostrarlo. */
export function textoPaso(p: Paso): TextoPaso | null {
  if (p.hace.que === "pensando") return p.seg >= 1 ? { clave: "hz.p.penso", d: "", s: Math.round(p.seg) } : null;
  if (p.hace.que !== "herramienta") return null;
  const x = partes(p.hace);
  if (x.fija) return { clave: x.paso, d: p.hace.nombre };
  return { clave: x.paso, d: x.d ?? p.hace.nombre };
}

/** El seguimiento de los pasos de un turno (vive en el indicador de vivo.ts). */
export type Seguimiento = { hace: HaceLider | null; inicio: number; pasos: Paso[]; /** Cuántos pasos lleva el turno (los guardados son los últimos `MAX_PASOS`). */ n: number };

const SIN: Seguimiento = { hace: null, inicio: 0, pasos: [], n: 0 };
export const sinPasos = SIN;

/** Es la misma cosa que ya corría: igual, o la misma herramienta cuando todavía no se sabía su detalle (el stream la anuncia y después la completa). */
export function mismo(a: HaceLider, b: HaceLider): boolean {
  if (a.que !== b.que) return false;
  if (a.que !== "herramienta" || b.que !== "herramienta") return true;
  return a.nombre === b.nombre && (a.detalle === null || (a.detalle === b.detalle && a.extra === b.extra));
}

/**
 * Lo que `Indicador` guarda al cambiar lo que hace el líder: cuándo empezó esta cosa y los pasos de atrás. Lo que ya
 * corría y sólo se completa no es un paso nuevo; lo que se pasa de largo (pidiendo, escribiendo, compactar, un
 * razonamiento de menos de un segundo) no se cuenta. `nuevo: null` (terminó el turno) lo borra todo.
 */
export function avanzar(s: Seguimiento, nuevo: HaceLider | null, ahora: number): Seguimiento {
  if (nuevo === null) return s.hace === null && s.pasos.length === 0 ? s : SIN;
  if (s.hace && mismo(s.hace, nuevo)) return { ...s, hace: nuevo };
  let pasos = s.pasos;
  let n = s.n;
  if (s.hace && (s.hace.que === "herramienta" || s.hace.que === "pensando")) {
    const paso: Paso = { hace: s.hace, seg: Math.max(0, (ahora - s.inicio) / 1000) };
    if (textoPaso(paso)) {
      pasos = [paso, ...pasos].slice(0, MAX_PASOS);
      n++;
    }
  }
  return { hace: nuevo, inicio: ahora, pasos, n };
}

/** La primera línea con texto de un pensamiento, sin `#` de título ni `**` de negrita: lo que dice la línea plegada. */
export const primeraLineaPensada = (texto: string): string =>
  texto
    .split("\n")
    .map((l) => l.trim().replace(/^#+\s*/, "").replace(/^\*\*(.+?)\*\*:?$/, "$1"))
    .find(Boolean) ?? "";

/** La última frase de lo que lleva escrito un pensamiento que todavía llega, sin `#` ni `**`: lo que dice la línea plegada mientras corre. */
export const ultimaFrasePensada = (texto: string): string => {
  const linea = texto
    .split("\n")
    .map((l) => l.trim().replace(/^#+\s*/, "").replace(/\*\*/g, ""))
    .filter(Boolean)
    .at(-1);
  return linea?.split(/(?<=[.!?:;])\s+/).filter(Boolean).at(-1) ?? "";
};

// --- La tarjeta del líder trabajando (src/hilo/Actividad.tsx, propuesta Frase de maquetas/rediseno-0.4) ---------------------------------

/** Una clave de este módulo (viaja como texto) ya traducida. */
const tx = (clave: string, vars?: Record<string, string | number>) => (t as (k: Clave, v?: Record<string, string | number>) => string)(clave as Clave, vars);

/** Sin salida ni tokens durante este rato (ms), la tarjeta se tiñe y dice "Sin novedades hace 2 m". */
export const SIN_NOVEDADES_MS = 2 * 60_000;

/** ¿Hace `SIN_NOVEDADES_MS` que no llega nada? `novedad` 0: todavía no empezó. */
export const sinNovedades = (novedad: number, ahora: number): boolean => novedad > 0 && ahora - novedad >= SIN_NOVEDADES_MS;

/** Lo que devolvió un comando: su última línea y si dio error. */
export type Salida = { linea: string; error: boolean };

const TOPE_LINEA = 400;
const ANSI = new RegExp("\\u001b\\[[0-9;?]*[ -/]*[@-~]|\\u001b\\][^\\u0007]*\\u0007", "g");

/** La última línea con texto de una salida, sin colores de terminal; un `\\r` (una barra de progreso) cuenta como renglón. */
export function ultimaLinea(texto: string): string {
  const l =
    texto
      .replace(ANSI, "")
      .split(/\r\n|\n|\r/)
      .map((x) => x.trim())
      .filter(Boolean)
      .at(-1) ?? "";
  return l.length > TOPE_LINEA ? l.slice(0, TOPE_LINEA) : l;
}

/** Lo concreto: una frase fija (con su variable, si la lleva, y con mayúscula) o el comando / archivo / patrón tal cual. */
export const textoDetalle = (a: Actividad) => {
  if (!a.detalleClave) return a.detalle;
  const x = tx(a.detalleClave, { d: a.detalle });
  return x.charAt(0).toUpperCase() + x.slice(1);
};

/** Un paso ya pasado en palabras, o `null` si no vale la pena mostrarlo. */
export function lineaPaso(p: Paso): string | null {
  const x = textoPaso(p);
  return x ? tx(x.clave, { d: x.d, s: x.s ?? 0 }) : null;
}

const minuscula = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Cómo va una de las herramientas que corren a la vez. `espera`: se espera a otro (un subagente), no a que termine un comando. */
export type EstadoParalela = "corriendo" | "espera" | "listo" | "error";

/** Una de las herramientas que el modelo lanzó juntas en un mismo mensaje (`paralelasDe`, src/hilo/linea-tiempo.ts). */
export type Paralela = { nombre: string; icono: Icono; estado: EstadoParalela; detalle: string; /** Sólo espera workers (`pa --esperar`): el techo la cuenta como ellos. */ espera?: EsperaWorker };

/** Lo que va en el renglón de abajo de la tarjeta: el comando o lo concreto (mono), lo que piensa (texto), una ficha por herramienta o nada. */
export type DetalleVista = { tipo: "mono" | "texto"; texto: string } | { tipo: "chips"; items: Paralela[] } | { tipo: "vacio" };

/**
 * Lo que dice la tarjeta en dos renglones. `verbo`: qué pasa, con UN solo verbo ("Corriendo un comando", "Pensando", "Esperando 3 cosas en
 * paralelo"); `sub`: más tenue, la herramienta ("en Bash") o un resumen ("1 lista · 1 corriendo"); `detalle`: abajo. `n`: cuántas
 * herramientas corren a la vez (el círculo muestra el número en vez del ícono). Nunca la salida cruda de una herramienta como si fuera lo
 * que piensa: sin nada con sentido, el renglón queda vacío o dice lo último que se hizo.
 */
export type Vista = { verbo: string; sub: string | null; detalle: DetalleVista; n: number | null };

// El verbo de cada tipo de herramienta (el `verbo` de `clasificar` → la frase de la tarjeta).
const VERBO_TARJETA: Record<string, string> = {
  "hz.leer": "hz.c.leer",
  "hz.buscar": "hz.c.buscar",
  "hz.editar": "hz.c.editar",
  "hz.escribirArchivo": "hz.c.escribirArchivo",
  "hz.delegar": "hz.c.delegar",
  "hz.usar": "hz.c.usar",
  "hz.correr": "hz.c.comando",
};

/** Cuántas hay en cada estado, en palabras ("1 lista · 1 corriendo · 1 en espera"); lo que está en cero no se dice. */
export function resumenParalelas(items: Paralela[]): string {
  const n = (e: EstadoParalela) => items.filter((x) => x.estado === e).length;
  const listas = n("listo");
  return [
    listas ? (listas === 1 ? t("hz.c.lista", { n: listas }) : t("hz.c.listas", { n: listas })) : null,
    n("corriendo") ? t("hz.c.corriendo", { n: n("corriendo") }) : null,
    n("espera") ? t("hz.c.espera", { n: n("espera") }) : null,
    n("error") ? t("hz.c.error", { n: n("error") }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** ¿Varias herramientas a la vez y alguna sin terminar? Entonces la tarjeta cuenta cosas en vez de describir una. */
export const hayParalelas = (items: Paralela[]): boolean => items.length >= 2 && items.some((x) => x.estado === "corriendo" || x.estado === "espera");

/**
 * Los dos renglones de la tarjeta (dirección C · Anillo). Un permiso sin contestar manda; varias herramientas a la vez se cuentan; una
 * herramienta dice su verbo, su nombre y lo concreto (el comando); lo demás (pensando, escribiendo) dice su verbo y, abajo, lo que piensa
 * o lo último que hizo. `salida` (lo que devolvió el comando) sólo marca que ya volvió: la línea cruda no se muestra acá. `fallo`: el turno
 * terminó mal, y el verbo lo cuenta con lo último que hacía.
 */
export function vistaDe({ act, hace, pasos, salida = null, pensando = "", fallo = false, paralelas = [] }: { act: Actividad; hace: HaceLider | null; pasos: Paso[]; salida?: Salida | null; pensando?: string; fallo?: boolean; paralelas?: Paralela[] }): Vista {
  const antes = pasos.length ? lineaPaso(pasos[0]) : null;
  const deAntes: DetalleVista = antes ? { tipo: "texto", texto: t("hz.c.antes", { d: antes }) } : { tipo: "vacio" };
  if (act.tipo === "permiso") {
    const texto = textoDetalle(act);
    return { verbo: tx(act.verbo), sub: null, detalle: texto ? { tipo: "texto", texto } : { tipo: "vacio" }, n: null };
  }
  if (!fallo && hace?.que === "herramienta" && hayParalelas(paralelas)) {
    return { verbo: t("hz.c.paralelo", { n: paralelas.length }), sub: resumenParalelas(paralelas), detalle: { tipo: "chips", items: paralelas }, n: paralelas.length };
  }
  if (hace?.que === "herramienta") {
    const comando = act.tipo === "comando" && hace.nombre === "Bash";
    const volvio = comando && !!salida && !fallo;
    const base = comando && volvio ? t("hz.c.comandoListo") : VERBO_TARJETA[act.verbo] ? tx(VERBO_TARJETA[act.verbo]) : tx(act.verbo);
    const verbo = fallo ? t("hz.f.noTermino", { d: minuscula(base) }) : base;
    const en = t("hz.c.en", { h: hace.nombre });
    const sub = salida?.error && comando && !fallo ? `${en} · ${t("hz.c.salioMal")}` : en;
    // Lo concreto: el comando, el archivo, el patrón. Una herramienta sin detalle conocido deja el renglón vacío.
    const crudo = act.verbo === "hz.usar" ? (hace.detalle ? unaLinea(hace.detalle) : "") : act.detalle === hace.nombre ? "" : act.detalle;
    return { verbo, sub, detalle: crudo ? { tipo: "mono", texto: crudo } : { tipo: "vacio" }, n: null };
  }
  const verbo = fallo ? t("hz.f.noTerminoSolo") : act.tipo === "escribiendo" ? t("hz.c.respuesta") : tx(act.verbo);
  // Pensando: «contenido oculto» / «esperando al modelo»; escribiendo ya lo dice el verbo. Con lo que piensa a la vista, no es «oculto».
  const frase = pensando.trim() ? ultimaFrasePensada(pensando) : "";
  const sub = act.tipo === "pensando" && act.detalleClave && !(frase && act.detalleClave === "hz.d.oculto") ? tx(act.detalleClave) : null;
  return { verbo, sub, detalle: frase ? { tipo: "texto", texto: frase } : deAntes, n: null };
}

/** Lo más largo que muestra el detalle en gris en la línea compacta (el CSS igual trunca con el ancho). */
export const MAX_DETALLE_LINEA = 120;

/** El nombre del archivo al final de una ruta de Linux o Windows, sin la carpeta. */
export function nombreArchivo(ruta: string): string {
  const limpio = unaLinea(ruta).replace(/[\\/]+$/, "");
  const partesRuta = limpio.split(/[\\/]/).filter(Boolean);
  return partesRuta.at(-1) ?? limpio;
}

/** Una sola línea recortada a `max` caracteres con puntos suspensivos reales. */
export function recortarDetalle(s: string, max = MAX_DETALLE_LINEA): string {
  const limpio = unaLinea(s);
  return limpio.length > max ? `${limpio.slice(0, max - 1).trimEnd()}…` : limpio;
}

/**
 * El detalle útil en gris de la línea de estado compacta (arriba de la caja de escribir):
 * nunca repite «en Bash» ni «en Read», muestra el comando (su descripción va en el tooltip y al abrir),
 * deja sólo el nombre del archivo (la ruta completa queda en el tooltip), muestra qué busca
 * o lo último calculado por `lineaPaso`, y nunca deja ver un secreto.
 */
export function detalleLinea({
  act,
  hace,
  vista,
  salida = null,
  anterior = null,
  fallo = false,
  esperaTarea = false,
}: {
  act: Actividad;
  hace: HaceLider | null;
  vista: Vista;
  salida?: Salida | null;
  anterior?: string | null;
  fallo?: boolean;
  esperaTarea?: boolean;
}): { texto: string; tip: string } {
  if (act.tipo === "permiso") {
    const crudo = ocultarSecretos(vista.detalle.tipo === "texto" || vista.detalle.tipo === "mono" ? vista.detalle.texto : textoDetalle(act));
    return { texto: recortarDetalle(crudo), tip: crudo };
  }
  if (vista.n !== null) {
    const s = vista.sub ?? "";
    return { texto: s, tip: s };
  }
  if (hace?.que === "herramienta") {
    const desc = hace.desc?.trim() ? unaLinea(hace.desc) : "";
    if (esperaTarea) {
      const cmd = hace.detalle ? (hace.nombre === "Bash" ? limpiarComando(hace.detalle) : unaLinea(hace.detalle)) : "";
      const base = ocultarSecretos(desc || cmd);
      const tip = ocultarSecretos(desc && cmd && desc !== cmd ? `${desc} · ${cmd}` : base);
      return { texto: recortarDetalle(base), tip };
    }
    if (act.tipo === "comando" && hace.nombre === "Bash") {
      const cmd = hace.detalle ? limpiarComando(hace.detalle) : "";
      const base = ocultarSecretos(cmd || desc);
      const err = salida?.error && !fallo ? t("hz.c.salioMal") : "";
      const texto = [recortarDetalle(base), err].filter(Boolean).join(" · ");
      const tipBase = ocultarSecretos(desc && cmd && desc !== cmd ? `${desc} · ${cmd}` : base);
      const tip = [tipBase, err].filter(Boolean).join(" · ");
      return { texto, tip };
    }
    if (act.icono === "leer" || act.icono === "editar" || act.icono === "escribir") {
      if (!hace.detalle) return { texto: "", tip: "" };
      const corto = ocultarSecretos(nombreArchivo(hace.detalle));
      const largo = ocultarSecretos(rutaLegible(hace.detalle));
      return { texto: recortarDetalle(corto), tip: largo };
    }
    if (act.verbo === "hz.usar") {
      const det = hace.detalle ? unaLinea(hace.detalle) : "";
      const base = ocultarSecretos(desc ? `${hace.nombre} · ${desc}` : det ? `${hace.nombre}: ${det}` : hace.nombre);
      return { texto: recortarDetalle(base), tip: base };
    }
    const concreto = act.detalle === hace.nombre ? "" : act.detalle;
    const base = ocultarSecretos(concreto || desc);
    return { texto: recortarDetalle(base), tip: base };
  }
  if (hace?.que === "compactando") return { texto: "", tip: "" };
  const ultimo = anterior ?? (vista.detalle.tipo === "texto" || vista.detalle.tipo === "mono" ? vista.detalle.texto : "");
  if (ultimo) {
    const limpio = ocultarSecretos(ultimo);
    return { texto: recortarDetalle(limpio), tip: limpio };
  }
  if (act.tipo === "pensando" && act.detalleClave === "hz.d.esperando") {
    const esp = tx("hz.d.esperando");
    return { texto: esp, tip: esp };
  }
  return { texto: "", tip: "" };
}

// --- Lo que se hace, en palabras (la escena del logo, src/hilo/LogoTrabaja.tsx) ----------------------------------------------------
// Nunca se inventa: manda la descripción que escribió el modelo; sin ella, sólo se reconocen patrones simples y lo demás se dice
// en general («Corriendo un comando»). Las frases viven en i18n (`trabaja.f.<c>.e` en curso, `.v` hecho).

const frase = (c: string, v?: Record<string, string>): Dicho => (v ? { c, v } : { c });
const acortar = (s: string, max: number) => recortarDetalle(ocultarSecretos(s), max);

/** Un comando simple: sus palabras ya sin comillas y a qué archivo redirige. */
type Orden = { args: string[]; a: string | null };

/** Parte un comando de shell en órdenes (`&&`, `;`, renglón). De una tubería queda la primera; de un heredoc, no su cuerpo. */
function ordenes(cmd: string): Orden[] {
  const salen: Orden[] = [];
  let orden: Orden = { args: [], a: null };
  let palabra: string | null = null;
  let tubo = false;
  let redirige = false;
  let heredoc = false;
  const cerrarPalabra = () => {
    if (palabra === null) return;
    if (redirige) orden.a ??= palabra;
    else if (!tubo) orden.args.push(palabra);
    palabra = null;
    redirige = false;
  };
  const cerrar = () => {
    cerrarPalabra();
    if (orden.args.length) salen.push(orden);
    orden = { args: [], a: null };
    tubo = false;
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]!;
    if (c === "'" || c === '"') {
      let j = i + 1;
      let dentro = "";
      for (; j < cmd.length && cmd[j] !== c; j++) {
        if (c === '"' && cmd[j] === "\\" && j + 1 < cmd.length) j++;
        dentro += cmd[j];
      }
      palabra = (palabra ?? "") + dentro;
      i = j;
    } else if (c === "\\" && i + 1 < cmd.length) {
      if (cmd[++i] !== "\n") palabra = (palabra ?? "") + cmd[i];
    } else if (c === "\n" && heredoc) break;
    else if (c === "\n" || c === ";") cerrar();
    else if (c === "&" && cmd[i + 1] === "&") (cerrar(), i++);
    else if (c === "|" && cmd[i + 1] === "|") (cerrar(), i++);
    else if (c === "|") (cerrarPalabra(), (tubo = true));
    else if (c === "<" && cmd[i + 1] === "<") {
      cerrarPalabra();
      heredoc = true;
      i += cmd[i + 2] === "-" ? 2 : 1;
      // La marca del heredoc no es un argumento.
      const marca = /^\s*(?:'[^']*'|"[^"]*"|[\w\\-]+)/.exec(cmd.slice(i + 1));
      i += marca?.[0].length ?? 0;
    } else if (c === ">") {
      if (palabra !== null && /^\d$/.test(palabra)) palabra = null;
      cerrarPalabra();
      if (cmd[i + 1] === ">") i++;
      if (cmd[i + 1] === "&") i += 2;
      else redirige = true;
    } else if (c === " " || c === "\t") cerrarPalabra();
    else if ((c === "(" || c === ")") && palabra === null) continue;
    else palabra = (palabra ?? "") + c;
  }
  cerrar();
  return salen;
}

const nombreDe = (ruta: string) => ruta.split(/[\\/]/).filter(Boolean).at(-1) ?? ruta;
/** Los argumentos que no son banderas; `conValor`: las que se llevan la palabra de al lado. */
function sueltos(args: string[], conValor: RegExp | null = null): string[] {
  const salen: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const x = args[i]!;
    if (x.startsWith("-")) {
      if (conValor?.test(x)) i++;
    } else salen.push(x);
  }
  return salen;
}

/** Saca lo que envuelve a la orden de verdad: variables, `timeout`, `nice`, la guardia de las pruebas. */
function sinEnvoltorio(args: string[]): string[] {
  let a = args;
  for (;;) {
    const x = a[0];
    if (x === undefined) return a;
    if (/^[A-Za-z_]\w*=/.test(x) || /^(?:env|nice|nohup|time|sudo|command|exec)$/.test(x)) a = a.slice(1);
    else if (x === "timeout") a = sueltos(a.slice(1), /^-[sk]$/).length ? a.slice(a.findIndex((y, i) => i > 0 && /^\d/.test(y)) + 1 || a.length) : [];
    else if (/^python3?$/.test(x) && /guardia_pruebas\.py$/.test(a[1] ?? "") && a.includes("--")) a = a.slice(a.indexOf("--") + 1);
    else return a;
  }
}

const GIT_VERBO: Record<string, string> = {
  status: "estado",
  diff: "cambios",
  log: "historial",
  show: "historial",
  blame: "historial",
  push: "subir",
  pull: "traer",
  fetch: "traer",
  clone: "traer",
  commit: "guardar",
  add: "preparar",
  merge: "juntar",
  rebase: "juntar",
};

const patron = (q: string | undefined): Dicho => (q?.trim() ? frase("buscar", { q: acortar(q, 40) }) : frase("buscarAlgo"));
const leer = (f: string | undefined): Dicho => (f ? frase("leer", { f: acortar(nombreDe(f), 48) }) : frase("leerAlgo"));

/** Lo que hace una orden, o `null` si no se reconoce. */
function deOrden({ args, a }: Orden): Dicho | null {
  const [bin, ...resto] = args;
  if (!bin) return null;
  const n = nombreDe(bin).replace(/\.(?:exe|cmd)$/i, "");
  const escribe = a && a !== "/dev/null" ? frase("escribir", { f: acortar(nombreDe(a), 48) }) : null;
  if (escribe && /^(?:cat|echo|printf|tee)$/.test(n)) return escribe;
  if (n === "git") {
    let i = 0;
    while (resto[i]?.startsWith("-")) i += /^-[Cc]$/.test(resto[i]!) ? 2 : 1;
    const verbo = resto[i] ?? "";
    if (verbo === "grep") {
      const r = resto.slice(i + 1);
      const e = r.findIndex((x) => /^-[a-zA-Z]*e$/.test(x));
      return patron(e >= 0 ? r[e + 1] : sueltos(r, /^-[ABCfm]$/)[0]);
    }
    return Object.hasOwn(GIT_VERBO, verbo) ? frase(GIT_VERBO[verbo]!) : null;
  }
  if (/^(?:rg|grep|ag)$/.test(n)) {
    const e = resto.findIndex((x) => x === "-e" || x === "--regexp");
    return patron(e >= 0 ? resto[e + 1] : sueltos(resto, /^(?:-[ABCfmgtT]|--glob|--type|--include|--exclude)$/)[0]);
  }
  if (/^(?:find|fd)$/.test(n)) return frase("archivos");
  if (/^(?:ls|tree|eza)$/.test(n)) return frase("carpeta");
  if (/^(?:cat|head|tail|less|nl|bat|wc)$/.test(n)) return leer(sueltos(resto, /^-[nc]$/).filter((x) => !/^[+-]?\d+$/.test(x))[0]);
  if (n === "sed") {
    const libres = sueltos(resto, /^-[ef]$/);
    const f = libres[resto.some((x) => /^-[ef]$/.test(x)) ? 0 : 1];
    if (resto.some((x) => /^-[a-zA-Z]*i/.test(x) || x === "--in-place")) return f ? frase("escribir", { f: acortar(nombreDe(f), 48) }) : frase("escribirAlgo");
    return leer(f);
  }
  if (/^(?:npm|pnpm|yarn|bun)$/.test(n)) {
    const [v, s] = sueltos(resto, /^(?:--prefix|--workspace|-w)$/);
    const script = v === "run" ? s : v;
    if (/^t(?:est)?(?::|$)/.test(script ?? "")) return frase("pruebas");
    if (/^(?:type-?check|tsc)(?::|$)/.test(script ?? "")) return frase("tipos");
    if (/^build(?::|$)/.test(script ?? "")) return frase("compilar");
    if (/^(?:install|ci|i|add)$/.test(v ?? "")) return frase("deps");
    return v === "run" && s ? frase("script", { f: acortar(s, 40) }) : null;
  }
  if (n === "npx") {
    const [prog, ...otros] = sueltos(resto);
    if (prog === "tsc") return frase("tipos");
    if (/^(?:vitest|jest|mocha)$/.test(prog ?? "") || (prog === "playwright" && otros[0] === "test")) return frase("pruebas");
    return prog === "vite" && otros[0] === "build" ? frase("compilar") : null;
  }
  if (n === "tsc") return frase("tipos");
  if (/^(?:pytest|vitest|jest)$/.test(n)) return frase("pruebas");
  if (/^(?:cargo|go)$/.test(n)) return resto[0] === "test" ? frase("pruebas") : /^(?:build|check|clippy)$/.test(resto[0] ?? "") ? frase("compilar") : null;
  if (/^(?:node|python3?|bash|sh|zsh)$/.test(n)) {
    if (n === "node" && resto.includes("--test")) return frase("pruebas");
    if (/^python/.test(n) && resto[0] === "-m" && /^(?:pytest|unittest)$/.test(resto[1] ?? "")) return frase("pruebas");
    const inline = resto.some((x) => /^-[ce]$/.test(x)) || resto[0] === "-" || !sueltos(resto).length;
    const lenguaje = n === "node" ? "node" : /^python/.test(n) ? "python" : null;
    if (inline) return lenguaje ? frase(lenguaje) : null;
    if (resto[0] === "-m") return null;
    const [f, ...otros] = sueltos(resto);
    if (/^test\.m?[jt]s$/.test(nombreDe(f!))) return frase("pruebas");
    return frase("script", { f: acortar(nombreDe(f!), 48) + (otros.length && nombreDe(f!) === "test" ? ` ${otros[0]}` : "") });
  }
  if (n === "ssh") {
    const h = sueltos(resto, /^-[bcDEeFIiJLlmOopQRSWw]$/)[0];
    return h ? frase("remoto", { h: acortar(h.replace(/^.*@/, ""), 32) }) : null;
  }
  if (/^(?:curl|wget)$/.test(n)) {
    const url = resto.find((x) => /^https?:\/\//.test(x));
    return url ? frase("consultar", { s: acortar(dominio(url), 40) }) : null;
  }
  if (n === "rm") return frase("borrar");
  if (n === "mkdir") return frase("carpetaNueva");
  if (n === "sleep") return frase("esperar");
  return escribe;
}

/** Lo que más pesa de una cadena de órdenes, en este orden. */
const PESA = ["subir", "guardar", "pruebas", "tipos", "compilar", "deps"];
/** Lo que sólo prepara el terreno: se saltea si hay algo más. */
const PREVIO = /^(?:cd|export|set|source|\.|echo|printf|true|sleep|mkdir|pwd)$/;

/** Un comando de la terminal en palabras. */
export function dichoDeComando(cmd: string): Dicho {
  const limpias = ordenes(ocultarSecretos(cmd)).map((o) => ({ ...o, args: sinEnvoltorio(o.args) }));
  const todas = limpias.map((o) => ({ o, d: deOrden(o) }));
  for (const c of PESA) if (todas.some((x) => x.d && "c" in x.d && x.d.c === c)) return frase(c);
  const primera = todas.find((x) => x.o.args.length && (x.o.a || !PREVIO.test(x.o.args[0]!))) ?? todas.find((x) => x.d);
  return primera?.d ?? frase("comando");
}

/** Lo que hace una herramienta, en palabras, con su entrada (o lo que se sabe de ella mientras llega). */
export function dichoDe(nombre: string, entrada: Record<string, unknown>): Dicho {
  const s = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : "");
  const desc = s(entrada.description);
  const archivo = s(entrada.file_path ?? entrada.notebook_path ?? entrada.path);
  const f = archivo ? acortar(nombreDe(archivo), 48) : "";
  if (nombre === "Bash" || nombre === "PowerShell") {
    const cmd = s(entrada.command);
    const pa = cmd ? delegaPa(cmd) : null;
    if (desc) return { d: recortarDetalle(ocultarSecretos(desc)) };
    if (pa) return frase("delegar", { q: acortar(pa, 60) });
    if (cmd && esEspera(nombre, cmd)) return frase("workers");
    return cmd ? dichoDeComando(cmd) : frase("comando");
  }
  if (LEER.has(nombre)) return leer(archivo);
  if (EDITAR.has(nombre) || ESCRIBIR.has(nombre)) return f ? frase("escribir", { f }) : frase("escribirAlgo");
  if (nombre === "Grep") return patron(s(entrada.pattern));
  if (nombre === "Glob") return frase("archivos");
  if (nombre === "WebSearch") return s(entrada.query) ? frase("web", { q: acortar(s(entrada.query), 60) }) : frase("internet");
  if (nombre === "WebFetch") return s(entrada.url) ? frase("leer", { f: acortar(dominio(s(entrada.url)), 48) }) : frase("pagina");
  if (DELEGAR.has(nombre)) {
    const q = desc || s(entrada.prompt);
    return q ? frase("delegar", { q: acortar(q, 60) }) : frase("delegarAlgo");
  }
  if (/^(?:TodoWrite|TaskCreate|TaskUpdate|TaskList)$/.test(nombre)) return frase("tareas");
  if (desc) return { d: recortarDetalle(ocultarSecretos(desc)) };
  return frase("usar", { n: acortar(nombre.replace(/^mcp__/, "").replace(/__/g, " · "), 48) });
}

/** La frase ya traducida: en curso (`e`) o ya hecha (`v`). Una descripción va como la escribió el modelo. */
export function decir(dicho: Dicho, tiempo: "e" | "v" = "e"): string {
  return "d" in dicho ? dicho.d : tx(`trabaja.f.${dicho.c}.${tiempo}`, dicho.v);
}
