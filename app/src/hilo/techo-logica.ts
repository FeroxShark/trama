// El techo de la caja (Techo.tsx): lo que hace el líder, los workers que espera y lo que dejó de fondo, contado UNA vez. Una espera de `pa`
// (`pa --esperar … --id X`, `pa --esperar-todos`), corra de fondo o sea el paso de ahora, es el worker que espera, no otra cosa más. Puro y con
// extensión en los imports: lo prueba tests/techo-logica.test.ts.
import type { Hilo } from "../datos/contrato.ts";
import { estaEnMarcha } from "../paneles/mision-logica.ts";
import type { Paralela } from "./actividad-logica.ts";
import type { FilaWorker, Tanda } from "./estado-chat-logica.ts";
import type { TareaFondo } from "./fondo-logica.ts";

/** A quién espera un comando: los ids que nombra, un proyecto sin id, o a todos. */
export type EsperaWorker = { ids: string[]; proyecto: string | null; todos: boolean };

/** Parte un comando en los simples que lo arman (`&&`, `||`, `;`, `|`, renglón), sin cortar adentro de comillas. */
function simples(comando: string): string[] {
  const partes = [""];
  let comilla = "";
  const s = comando.replace(/\\\r?\n/g, " ");
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (comilla) comilla = c === comilla ? "" : comilla;
    else if (c === '"' || c === "'") comilla = c;
    else if (c === ";" || c === "\n" || c === "|" || (c === "&" && s[i + 1] === "&")) {
      if (s[i + 1] === c) i++;
      partes.push("");
      continue;
    }
    partes[partes.length - 1] += c;
  }
  return partes.map((p) => p.trim()).filter(Boolean);
}

const palabras = (s: string) => (s.match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []).map((p) => p.replace(/["']/g, ""));
/** Lo que acompaña a una espera sin ser otro trabajo: moverse de carpeta, recortar o mostrar lo que devolvió. */
const ACOMPANA = new Set(["cd", "echo", "printf", "tail", "head", "cat", "grep", "sed", "awk", "cut", "sort", "tee", "wc", "jq", "true", "date", "sleep", "set", "export", "for", "done", "fi", "exit"]);
const PREFIJO = new Set(["timeout", "nohup", "exec", "command", "time", "env", "do", "while", "until", "if", "then", "else", "!"]);
const ID = /^[\w.:-]+$/;

/** A quién espera un comando que SÓLO espera workers; `null` si no espera a ninguno o si además hace otra cosa. */
export function esperaDeWorker(comando: unknown): EsperaWorker | null {
  if (typeof comando !== "string" || !comando.includes("--esperar")) return null;
  const e: EsperaWorker = { ids: [], proyecto: null, todos: false };
  let espera = false;
  for (const parte of simples(comando)) {
    const ps = palabras(parte);
    // Lo de adelante: variables, `timeout 540`, las palabras de un bucle.
    while (ps.length && (/^\w+=/.test(ps[0]!) || PREFIJO.has(ps[0]!) || /^(?:-\S*|\d+[smh]?)$/.test(ps[0]!))) ps.shift();
    if (!ps.length) continue;
    const programa = ps[0]!.replace(/^.*[\\/]/, "");
    if (programa !== "pa") {
      if (ACOMPANA.has(programa)) continue;
      return null;
    }
    if (ps.includes("--esperar-todos")) {
      espera = e.todos = true;
      continue;
    }
    const k = ps.indexOf("--esperar");
    if (k < 0) {
      // Mirar una corrida después de esperarla no es otro trabajo; lanzar o integrar, sí.
      if (/^--(?:hilos?|estado|sesion)$/.test(ps[1] ?? "")) continue;
      return null;
    }
    espera = true;
    const ids = ps.flatMap((p, i) => (p === "--id" ? [ps[i + 1] ?? ""] : p.startsWith("--id=") ? [p.slice(5)] : []));
    if (ids.some((x) => !ID.test(x))) e.todos = true;
    e.ids.push(...ids.filter((x) => ID.test(x)));
    const proyecto = ps[k + 1];
    if (!ids.length) proyecto && ID.test(proyecto) && !proyecto.startsWith("--") ? (e.proyecto = proyecto) : (e.todos = true);
  }
  return espera ? e : null;
}

/** El paso del líder, con lo justo para saber si es una espera. */
export type PasoTecho = { herramienta: string | null; comando: string | null };

/** Un worker del techo. `tarea`: la espera de fondo que lo sigue (de ahí sale su salida en vivo). `conocido`: está en la lista de `pa` (se abre y se para). */
export type FilaTecho = FilaWorker & { tarea: TareaFondo | null; conocido: boolean };

export type Techo = {
  /** El líder hace algo propio, que no es esperar a un worker ni a una tarea de fondo que ya están abajo. */
  ahora: boolean;
  /** Las herramientas que lanzó juntas, sin las que sólo esperan un worker. */
  paralelas: Paralela[];
  /** Los que están en marcha (corriendo, en cola): los que se cuentan. */
  workers: FilaTecho[];
  /** Los de esta tanda que ya no corren: van al pie de la sección, no suman a la cuenta. */
  cerrados: FilaWorker[];
  fondo: TareaFondo[];
};

const sinPrefijo = (id: string) => id.slice(id.indexOf(":") + 1);
const sinTerminar = (p: Paralela) => p.estado === "corriendo" || p.estado === "espera";

export function armarTecho(o: { paso: PasoTecho | null; paralelas?: readonly Paralela[]; corridas: readonly Hilo[]; tanda: Tanda; fondo: readonly TareaFondo[] }): Techo {
  const marcha = new Map(o.corridas.filter(estaEnMarcha).map((h) => [h.id, h]));
  const conocidas = new Set(o.corridas.map((h) => sinPrefijo(h.id)));
  const workers: FilaTecho[] = o.tanda.filas.filter((f) => marcha.has(f.id)).map((f) => ({ ...f, tarea: null, conocido: true }));
  const cerrados = o.tanda.filas.filter((f) => !marcha.has(f.id));

  /** Suma lo que se espera a la lista de workers: el que ya está no se repite; uno que `pa` todavía no listó entra una vez. */
  const contar = (e: EsperaWorker, tarea: TareaFondo | null) => {
    const suyos = workers.filter((w) => e.ids.includes(w.numero) || (e.proyecto !== null && marcha.get(w.id)?.proyecto === e.proyecto));
    if (tarea && suyos.length === 1) suyos[0]!.tarea ??= tarea;
    const nuevos = e.ids.map(sinPrefijo).filter((id) => !conocidas.has(id) && !workers.some((w) => w.numero === id));
    if (!e.ids.length && !suyos.length && !workers.length) nuevos.push(e.proyecto ?? "");
    for (const id of new Set(nuevos))
      workers.push({ id: `espera:${id}`, numero: id, nombre: tarea && tarea.que !== tarea.comando ? tarea.que : "", estado: "corre", motivo: null, sigue: null, desde: tarea?.desde ? Math.floor(tarea.desde / 1000) : null, tarea, conocido: false });
  };

  const fondo: TareaFondo[] = [];
  for (const x of o.fondo) {
    const e = esperaDeWorker(x.comando);
    e ? contar(e, x) : fondo.push(x);
  }

  const juntas = o.paralelas ?? [];
  const varias = juntas.length >= 2 && juntas.some(sinTerminar);
  let ahora = false;
  if (varias) {
    for (const p of juntas) if (p.espera && sinTerminar(p)) contar(p.espera, null);
    ahora = juntas.some((p) => sinTerminar(p) && !p.espera);
  } else if (o.paso) {
    const e = esperaDeWorker(o.paso.comando);
    if (e) contar(e, null);
    // Leer la salida de una tarea de fondo mientras termina: es esa tarea.
    ahora = !e && !(o.paso.herramienta === "TaskOutput" && o.fondo.length > 0);
  }
  return { ahora, paralelas: varias ? juntas.filter((p) => !p.espera) : [], workers, cerrados, fondo };
}

/** Lo que dice la línea cerrada: lo más importante y cuánto más hay de cada cosa. `null`: no corre nada y la línea no está. */
export type LineaTecho = { principal: "ahora" | "workers" | "fondo"; masWorkers: number; masFondo: number };

/** Primero lo que hace el líder; si sólo espera, a quién; si ya terminó, lo que dejó de fondo. Con la escena arriba (LogoTrabaja.tsx),
 *  lo que hace el líder ya está dicho: la línea habla del resto, y sin resto no está. */
export function lineaTecho(t: Pick<Techo, "ahora" | "workers" | "fondo">, conEscena = false): LineaTecho | null {
  if (t.ahora && !conEscena) return { principal: "ahora", masWorkers: t.workers.length, masFondo: t.fondo.length };
  if (t.workers.length) return { principal: "workers", masWorkers: 0, masFondo: t.fondo.length };
  return t.fondo.length ? { principal: "fondo", masWorkers: 0, masFondo: 0 } : null;
}

/** Con una sola cosa, abrir el techo ya la muestra desplegada: un toque alcanza para lo que antes era un toque. */
export const unaSola = (t: Pick<Techo, "ahora" | "workers" | "fondo">): boolean => Number(t.ahora) + t.workers.length + t.fondo.length === 1;
