// Lo del escenario de un worker que no es pintar: el pedido en una frase, los momentos de la línea de tiempo y sus rótulos, qué
// tiene entre manos, y lo que dejó (cambios guardados e imágenes). Todo sale de los mismos pasos (../worker-datos.ts). Puro: lo
// prueba `tests/worker-escenario.test.ts`.
import { t } from "../../i18n/index.ts";
import type { Estado, Herramienta, Hilo } from "../../datos/contrato.ts";
import type { Paso } from "../../datos/pasos.ts";
import { commitDe, esCambio, esCommit, esPrueba, falla, nombreDeArchivo, pensarConFila, testsDe } from "../worker-datos.ts";

/** En qué está la pantalla. «Sin conexión» no es uno de estos: va encima de cualquiera (sin botones). */
export type EstadoEscena = "trabajando" | "listo" | "trabado" | "falla" | "frenado" | "medias" | "siguio" | "pide" | "cola";

/** En qué está la escena de un worker. Al que le falta información espera, como el que pregunta; si nadie le contestó a tiempo, quedó frenado. */
export function escenaDe(h: Pick<Hilo, "en_cola" | "frenado_en" | "a_medias" | "continua" | "fallo" | "falta_vencida">, estado: Estado): EstadoEscena {
  if (h.en_cola && estado === "trabajando") return "cola";
  if (estado === "colgado") return "trabado";
  if (estado === "trabajando") return "trabajando";
  if (estado === "decision") return "pide";
  if (estado === "falta-info") return h.falta_vencida ? "frenado" : "pide";
  if (estado === "murio") return h.frenado_en != null ? "frenado" : "falla";
  if (h.a_medias && (estado === "entregado" || estado === "listo")) return h.continua ? "siguio" : "medias";
  return h.fallo ? "falla" : "listo";
}

export type ClaseMomento = "leer" | "mirar" | "buscar" | "cambiar" | "guardar" | "probar" | "correr" | "delegar" | "pensar" | "mensaje" | "otro";

/** Un punto de la línea de tiempo: pasos seguidos de la misma clase. `n`: el del primero (no cambia al sumar pasos). */
export type Momento = { n: number; clase: ClaseMomento; ps: Paso[] };

export function claseDe(p: Paso): ClaseMomento {
  const d = p.detalle;
  switch (d.clase) {
    case "leer":
      return d.imagen ? "mirar" : "leer";
    case "buscar":
      return "buscar";
    case "editar":
    case "escribir":
      return "cambiar";
    case "correr":
      return esCommit(d.comando.t) ? "guardar" : esPrueba(d.comando.t) ? "probar" : "correr";
    case "delegar":
      return "delegar";
    case "pensar":
      return "pensar";
    case "texto":
      return "mensaje";
    default:
      return "otro";
  }
}

/** Lo que no arma un momento propio: va adentro del de al lado (sigue a la vista en el detalle). */
const blanda = (c: ClaseMomento) => c === "pensar" || c === "mensaje";
/** Leer y buscar van en un mismo momento. */
const familia = (c: ClaseMomento): ClaseMomento => (c === "buscar" ? "leer" : c);

/**
 * Los momentos de una corrida, en orden. Cada cambio guardado es un momento; lo demás junta lo seguido de la misma clase. Los
 * pensamientos y mensajes van con lo que sigue (o, al final, con lo anterior): todo paso queda en algún momento.
 */
export function momentos(pasos: readonly Paso[]): Momento[] {
  const out: Momento[] = [];
  let sueltos: Paso[] = [];
  for (const p of pasos) {
    const c = claseDe(p);
    if (blanda(c)) {
      sueltos.push(p);
      continue;
    }
    const u = out[out.length - 1];
    if (u && c !== "guardar" && familia(u.clase) === familia(c)) {
      u.ps.push(...sueltos, p);
      // Sólo búsquedas se cuenta como buscar; con una lectura, como leer.
      if (c === "leer") u.clase = "leer";
    } else out.push({ n: (sueltos[0] ?? p).n, clase: c, ps: [...sueltos, p] });
    sueltos = [];
  }
  if (sueltos.length) {
    const u = out[out.length - 1];
    const ultimo = sueltos[sueltos.length - 1];
    // Pensando o escribiendo ahora mismo: es un momento aparte, el de ahora.
    if (u && ultimo.estado !== "corriendo") u.ps.push(...sueltos);
    else out.push({ n: sueltos[0].n, clase: claseDe(ultimo), ps: sueltos });
  }
  return out;
}

/** Con «Sólo cambios»: los momentos que cambiaron algo o salieron mal, sólo con esos pasos. */
export const soloCambios = (ms: readonly Momento[]): Momento[] =>
  ms.flatMap((m) => {
    const ps = m.ps.filter(esCambio);
    return ps.length ? [{ ...m, n: m.n, ps }] : [];
  });

/** El paso del momento que se muestra al abrirlo: el último que falló o, si no, el último que hizo algo. */
export function pasoDe(m: Momento): Paso {
  for (let i = m.ps.length - 1; i >= 0; i--) if (falla(m.ps[i])) return m.ps[i];
  for (let i = m.ps.length - 1; i >= 0; i--) if (!blanda(claseDe(m.ps[i]))) return m.ps[i];
  return m.ps[m.ps.length - 1];
}

export const fallosDe = (m: Momento): number => m.ps.filter(falla).length;

const rutaDe = (p: Paso): string | null => {
  const d = p.detalle;
  return d.clase === "leer" || d.clase === "editar" || d.clase === "escribir" ? d.ruta : null;
};
const archivos = (ps: readonly Paso[], clase: ClaseMomento) => [...new Set(ps.filter((p) => claseDe(p) === clase).map((p) => rutaDe(p)!))];

/** El rótulo de un momento. `ahora`: es el que está pasando. */
export function rotulo(m: Momento, ahora = false): string {
  if (ahora) return t(`esc.ahora.${m.clase}`);
  switch (m.clase) {
    case "leer": {
      const a = archivos(m.ps, "leer");
      return a.length === 1 ? t("esc.m.leyo1", { a: nombreDeArchivo(a[0]) }) : t("esc.m.leyoN", { n: a.length });
    }
    case "buscar":
      return t("esc.m.busco");
    case "mirar": {
      const n = archivos(m.ps, "mirar").length;
      return n === 1 ? t("esc.m.miro1") : t("esc.m.miroN", { n });
    }
    case "cambiar": {
      const a = archivos(m.ps, "cambiar");
      if (a.length !== 1) return t("esc.m.cambioN", { n: a.length });
      const escrito = m.ps.every((p) => claseDe(p) !== "cambiar" || p.tipo === "escribir");
      return t(escrito ? "esc.m.escribio" : "esc.m.edito", { a: nombreDeArchivo(a[0]) });
    }
    case "guardar":
      return m.ps.some(falla) ? t("esc.m.noGuardo") : t("esc.m.guardo");
    case "probar": {
      const ultima = [...m.ps].reverse().find((p) => claseDe(p) === "probar")!;
      if (ultima.estado === "corriendo") return t("esc.m.sinResultado");
      return t(falla(ultima) ? "esc.m.pruebasMal" : "esc.m.pruebasOk");
    }
    case "correr": {
      const n = m.ps.filter((p) => claseDe(p) === "correr").length;
      return n === 1 ? t("esc.m.corrio1") : t("esc.m.corrioN", { n });
    }
    case "delegar":
      return t("esc.m.delego");
    case "pensar":
      return t("esc.m.penso");
    case "mensaje":
      return t("esc.m.mensaje");
    default:
      return t("esc.m.otro");
  }
}

/** Lo que tiene entre manos: el último paso con algo para mostrar (pensar y escribir un mensaje no tienen). */
export function enMano(pasos: readonly Paso[]): Paso | null {
  for (let i = pasos.length - 1; i >= 0; i--) if (!blanda(claseDe(pasos[i]))) return pasos[i];
  for (let i = pasos.length - 1; i >= 0; i--) if (pasos[i].detalle.clase === "texto" || pensarConFila(pasos[i])) return pasos[i];
  return null;
}

/** Lo último que contó. */
export function ultimoDicho(pasos: readonly Paso[]): string | null {
  for (let i = pasos.length - 1; i >= 0; i--) {
    const d = pasos[i].detalle;
    if (d.clase === "texto" && !d.final && d.texto.t.trim()) return d.texto.t.trim();
  }
  return null;
}

/** El mensaje de un `git commit`, del `-m` del comando (o del heredoc que lo arma); `null` si no está a la vista. */
export function mensajeDeCommit(comando: string): string | null {
  const desde = comando.search(/\bgit\b[^\n]*?\bcommit\b/);
  if (desde < 0) return null;
  const resto = comando.slice(desde);
  const marca = /\s-[a-zA-Z]*m\s*["']?\$\(cat <<-?\s*['"]?(\w+)['"]?[^\n]*\n\s*([^\n]+)/.exec(resto) ?? /\s-F\s*-\s*<<-?\s*['"]?(\w+)['"]?[^\n]*\n\s*([^\n]+)/.exec(resto);
  if (marca) return marca[2].trim();
  const m = /(?:\s-[a-zA-Z]*m|\s--message)(?:\s+|=)?(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^\s"';&|]+))/.exec(resto);
  const texto = (m?.[1]?.replace(/\\(["\\$`])/g, "$1") ?? m?.[2] ?? m?.[3] ?? "").split("\n")[0].trim();
  return texto || null;
}

export type Guardado = { n: number; hash: string | null; mensaje: string | null };

export const guardados = (pasos: readonly Paso[]): Guardado[] =>
  pasos.flatMap((p) => {
    const c = commitDe(p);
    return c && p.detalle.clase === "correr" && p.estado === "ok" ? [{ n: p.n, hash: c.hash, mensaje: mensajeDeCommit(p.detalle.comando.t) }] : [];
  });

/** Las imágenes que miró, una por archivo, en el orden en que las miró por última vez. */
export function imagenesDe(pasos: readonly Paso[]): { n: number; ruta: string }[] {
  const porRuta = new Map<string, number>();
  for (const p of pasos) {
    const d = p.detalle;
    if (d.clase !== "leer" || !d.imagen || p.estado === "fallo") continue;
    porRuta.delete(d.ruta);
    porRuta.set(d.ruta, p.n);
  }
  return [...porRuta].map(([ruta, n]) => ({ n, ruta }));
}

/** ¿Se puede decir que va bien? Ni las últimas pruebas ni el último paso terminado fallaron. */
export function vaBien(pasos: readonly Paso[]): boolean {
  if (testsDe(pasos)?.ok === false) return false;
  for (let i = pasos.length - 1; i >= 0; i--) {
    const p = pasos[i];
    if (p.estado === "corriendo" || blanda(claseDe(p))) continue;
    return !falla(p);
  }
  return true;
}

const TITULO = /^\s*(?:#+\s*)?(?:objetivo|objective|goal)\s*:?\s*/i;

/** El pedido en una frase: la primera del «Objetivo» del encargo o, sin esa parte, la primera del pedido. */
export function pedidoDe(tarea: string): string {
  const lineas = tarea.split("\n");
  let desde = lineas.findIndex((l) => TITULO.test(l) && (/^\s*#/.test(l) || /:/.test(l)));
  let parrafo = "";
  if (desde >= 0) parrafo = lineas[desde].replace(TITULO, "").trim();
  else desde = -1;
  if (!parrafo) {
    const i = lineas.findIndex((l, j) => j > desde && l.trim() && !/^\s*#/.test(l));
    if (i >= 0) desde = i;
    parrafo = (lineas[i] ?? lineas.find((l) => l.trim()) ?? "").trim();
  }
  // Una frase partida en renglones sigue en el de abajo.
  for (let i = desde + 1; i < lineas.length && !/[.!?]["»)]?(\s|$)/.test(parrafo); i++) {
    const l = lineas[i]?.trim();
    if (!l || /^(?:#|[-*•]\s|\d+[.)]\s)/.test(l)) break;
    parrafo = `${parrafo} ${l}`;
  }
  parrafo = parrafo.replace(/^#+\s*/, "");
  return /^[\s\S]*?[.!?]["»)]?(?=\s|$)/.exec(parrafo)?.[0] ?? parrafo;
}

/** Los pasos como las herramientas de un turno, para «Ver cómo lo hizo» (../Repeticion.tsx). */
export function comoHerramientas(pasos: readonly Paso[]): Herramienta[] {
  return pasos.flatMap((p): Herramienta[] => {
    const d = p.detalle;
    const h = (nombre: string, entrada: Record<string, unknown>, texto = "", cortado = false): Herramienta => ({ id: p.id, nombre, entrada, cortado, resultado: p.estado === "corriendo" ? null : { texto, error: falla(p) } });
    switch (d.clase) {
      case "leer":
        return [h("Read", { file_path: d.ruta }, d.texto?.t ?? "")];
      case "buscar":
        return [h(d.herramienta, { pattern: d.patron, query: d.patron, url: d.patron }, d.texto?.t ?? "")];
      case "editar":
        return [h("MultiEdit", { file_path: d.ruta, edits: d.cambios.map((c) => ({ old_string: c.viejo.t, new_string: c.nuevo.t, replace_all: c.todo })) }, "", d.masCambios > 0 || d.cambios.some((c) => c.viejo.recortado || c.nuevo.recortado))];
      case "escribir":
        return [h("Write", { file_path: d.ruta, content: d.contenido.t }, "", d.contenido.recortado)];
      case "correr":
        return [h("Bash", { command: d.comando.t, description: d.descripcion, run_in_background: d.fondo }, d.salida?.t ?? "")];
      case "delegar":
        return [h("Task", { description: d.descripcion, subagent_type: d.agente }, d.respuesta?.t ?? "")];
      case "otro":
        return [h(d.nombre, {}, d.salida?.t ?? "")];
      default:
        return [];
    }
  });
}
