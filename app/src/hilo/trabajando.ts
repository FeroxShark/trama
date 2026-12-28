// Arma la escena de «el logo sale a trabajar» (trabajando-tipos.ts) con los eventos del motor (`EventoTrabajo`) y lo que la ventana ya
// sabe del turno. Puro y sin React: lo prueba tests/trabajando.test.ts. Las reglas de qué es cada herramienta son las de la tarjeta
// (actividad-logica.ts) y los workers llegan ya contados una vez (`armarTecho`).
import type { Hilo, HaceLider, Herramienta, Pregunta } from "../datos/contrato.ts";
import type { EventoTrabajo as DelMotor } from "../../electron/trabajo-tipos.ts";
import { clasificarPedido, delegaPa, dominio, iconoDe, limpiarComando, nombreArchivo, ocultarSecretos, recortarDetalle } from "./actividad-logica.ts";
import type { Techo } from "./techo-logica.ts";
import { TOPE_LARGO, TOPE_RENGLONES, type EstadoTrabajo, type EventoTrabajo, type RenglonTrabajo, type Trabajando, type WorkerTrabajo } from "./trabajando-tipos.ts";

// El motor declara los eventos por su cuenta (no puede importar de src/): si se desparejan, esto no compila.
type Cierto<T extends true> = T;
export type Espejo = Cierto<[EventoTrabajo] extends [DelMotor] ? ([DelMotor] extends [EventoTrabajo] ? true : false) : false>;

/** Cuánto queda la escena de «terminó» antes de irse. */
export const RECIEN_MS = 6000;
const SALIDAS_MAX = 8;
const ESCRITOS_MAX = 500;

type Escribe = Extract<EventoTrabajo, { tipo: "escribe" }>;
type Salida = Extract<EventoTrabajo, { tipo: "salida" }>;

/** Lo que se recuerda de los eventos de un turno (se vuelve a `sinTrabajo` cuando empieza otro). Con tope. */
export type MemoriaTrabajo = {
  escribe: Escribe | null;
  /** Las últimas salidas, por `tool_use_id`. */
  salidas: readonly Salida[];
  /** Renglones cambiados por cada archivo terminado; `null`: no se sabe (recortado, o de claves). */
  lineas: Readonly<Record<string, number | null>>;
};

export const sinTrabajo: MemoriaTrabajo = { escribe: null, salidas: [], lineas: {} };

/** Cuántos renglones iguales hay al principio y al final de los dos textos. */
function iguales(viejo: readonly string[], nuevo: readonly string[], conFinal: boolean): [number, number] {
  const n = Math.min(viejo.length, nuevo.length);
  let antes = 0;
  while (antes < n && viejo[antes] === nuevo[antes]) antes++;
  let despues = 0;
  while (conFinal && despues < n - antes && viejo[viejo.length - 1 - despues] === nuevo[nuevo.length - 1 - despues]) despues++;
  return [antes, despues];
}

/** Cuántos renglones cambió, o `null` si no se sabe (no hay nada que comparar, o alguno de los textos llegó recortado). */
function cambiados(viejo: readonly string[], nuevo: readonly string[]): number | null {
  if (viejo.length >= TOPE_RENGLONES || nuevo.length >= TOPE_RENGLONES) return null;
  const [antes, despues] = iguales(viejo, nuevo, true);
  return Math.max(viejo.length, nuevo.length) - antes - despues || null;
}

export function aplicarTrabajo(antes: MemoriaTrabajo, evento: EventoTrabajo): MemoriaTrabajo {
  if (evento.tipo === "salida") return { ...antes, salidas: [...antes.salidas.filter((s) => s.id !== evento.id), evento].slice(-SALIDAS_MAX) };
  if (!evento.entero) return { ...antes, escribe: evento };
  const lineas = Object.entries({ ...antes.lineas, [evento.id]: cambiados(evento.viejo, evento.nuevo) });
  return { ...antes, escribe: evento, lineas: Object.fromEntries(lineas.slice(-ESCRITOS_MAX)) };
}

/** Los renglones de la escena mientras escribe: lo que se saca, lo que entra y dónde va el logo. */
function renglonesDe(e: Escribe): { renglones: RenglonTrabajo[]; punta: number | null } {
  const [antes, despues] = iguales(e.viejo, e.nuevo, e.entero);
  const fila = (k: RenglonTrabajo["k"]) => (texto: string): RenglonTrabajo => ({ k, texto });
  const mas = e.nuevo.slice(antes, e.nuevo.length - despues);
  const todos = [
    ...e.viejo.slice(0, antes).map(fila("igual")),
    ...e.viejo.slice(antes, e.viejo.length - despues).map(fila("menos")),
    ...mas.map(fila("mas")),
    ...e.viejo.slice(e.viejo.length - despues).map(fila("igual")),
  ];
  const punta = !e.entero && mas.length ? todos.length - despues - 1 : null;
  // Con más del tope, el tramo que termina donde se está escribiendo.
  const desde = Math.max(0, Math.min((punta ?? todos.length - 1) - TOPE_RENGLONES + 1, todos.length - TOPE_RENGLONES));
  return { renglones: todos.slice(desde, desde + TOPE_RENGLONES), punta: punta === null ? null : punta - desde };
}

export type PedidoTrabajo = { herramienta: string; detalle: string | null; plan: string | null; preguntas: Pregunta[] | null; suelta?: boolean };

export type DatosTrabajando = {
  ahora: number;
  /** Cuándo empezó el turno en marcha (epoch ms); `null` sin turno. */
  desde: number | null;
  /** Cuándo terminó el último (epoch ms); `null` si no terminó ninguno. */
  fin: number | null;
  hace: HaceLider | null;
  memoria: MemoriaTrabajo;
  /** Las herramientas del turno, en orden (el `det` de sus mensajes). */
  pasos: readonly Herramienta[];
  /** El permiso, el plan o la pregunta sin contestar. */
  pedido: PedidoTrabajo | null;
  /** Lo que da `armarTecho`: cada worker una sola vez. */
  techo: Pick<Techo, "workers" | "cerrados">;
  corridas: readonly Hilo[];
};

function workersDe(techo: DatosTrabajando["techo"], corridas: readonly Hilo[]): WorkerTrabajo[] {
  const modelos = new Map(corridas.map((h) => [h.id, h.modelo]));
  const vistos = new Map<string, WorkerTrabajo>();
  for (const f of [...techo.workers, ...techo.cerrados]) {
    if (vistos.has(f.numero)) continue;
    const volvio = f.estado === "termino" || f.estado === "fallo" || f.estado === "falta" || f.estado === "frenado";
    vistos.set(f.numero, { id: f.id, nombre: ocultarSecretos(f.nombre || f.numero), modelo: modelos.get(f.id) || null, paso: null, volvio, fallo: f.estado === "fallo" });
  }
  return [...vistos.values()];
}

const texto = (x: unknown): string => (typeof x === "string" ? x : "");
const COMANDOS = new Set(["Bash", "PowerShell"]);
const ESCRIBEN = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const ES_IMAGEN = /\.(?:png|jpe?g|gif|webp|bmp|avif|heic)$/i;
const ES_CAPTURA = /screenshot|screen_shot|captura|snapshot/i;

const corto = (s: string): string | null => recortarDetalle(ocultarSecretos(s)) || null;

/** Los renglones de un texto de la entrada, como los de un evento: sin el vacío del último salto. */
const partir = (s: unknown): string[] => (typeof s === "string" && s ? s.replace(/\n$/, "").split("\n") : []);

/** Lo que cambió un Write o Edit: de su entrada si llegó entera; si no, de lo que dijo su evento. */
function lineasDe(p: Herramienta, memoria: MemoriaTrabajo): number | null {
  if (p.cortado) return (p.id && p.nombre !== "MultiEdit" && memoria.lineas[p.id]) || null;
  const e = p.entrada;
  const cambios = Array.isArray(e.edits) ? (e.edits as Record<string, unknown>[]) : [e];
  let total = 0;
  for (const c of cambios) {
    const viejo = partir(c.old_string);
    const nuevo = partir(c.new_string ?? c.content ?? c.new_source);
    const [antes, despues] = iguales(viejo, nuevo, true);
    total += Math.max(viejo.length, nuevo.length) - antes - despues;
  }
  return total || null;
}

/** Las cuentas del final: sólo lo que salió bien; si de algún archivo no se saben los renglones, no se dice ninguno. */
function resumenDe(d: DatosTrabajando, workers: number): NonNullable<Trabajando["resumen"]> {
  let lineas = 0;
  let sabidas = true;
  let comandos = 0;
  const archivos = new Set<string>();
  for (const p of d.pasos) {
    if (!p.resultado) continue;
    if (COMANDOS.has(p.nombre)) comandos++;
    if (!ESCRIBEN.has(p.nombre) || p.resultado.error) continue;
    archivos.add(texto(p.entrada.file_path ?? p.entrada.notebook_path) || (p.id ?? ""));
    const n = lineasDe(p, d.memoria);
    if (n === null) sabidas = false;
    else lineas += n;
  }
  return { lineas: sabidas ? lineas : 0, archivos: archivos.size, comandos, workers };
}

type Escena = Pick<Trabajando, "estado" | "que" | "renglones" | "punta" | "paginas" | "imagen"> & { id: string };

const escena = (estado: EstadoTrabajo, que: string | null = null, mas: Partial<Escena> = {}): Escena => ({ estado, que, renglones: [], punta: null, paginas: [], imagen: null, id: que ?? "", ...mas });

/** La salida del comando o las páginas de la búsqueda `p`, si ya llegaron. */
function loQueDejo(p: Herramienta | undefined, memoria: MemoriaTrabajo): Partial<Escena> {
  const s = p?.id ? memoria.salidas.find((x) => x.id === p.id) : undefined;
  if (!p || !s) return {};
  if (p.nombre === "WebSearch")
    return {
      paginas: s.lineas.map((l) => {
        const [titulo = "", sitio = ""] = l.split("\t");
        return { titulo, sitio };
      }),
    };
  return { renglones: s.lineas.slice(-TOPE_RENGLONES).map((l) => ({ k: s.error ? "mal" : "salida", texto: l.slice(0, TOPE_LARGO) })) };
}

/** `p` es la llamada que se está haciendo (hasta que llega su mensaje, la última es la anterior). */
function esLaDeAhora(p: Herramienta | undefined, hace: Extract<HaceLider, { que: "herramienta" }>): p is Herramienta {
  if (!p || p.nombre !== hace.nombre || hace.detalle === null) return false;
  const suyo = texto(p.entrada.command ?? p.entrada.file_path ?? p.entrada.query ?? p.entrada.url);
  const comun = (s: string) => s.replace(/\s+/g, " ").trim().slice(0, 100);
  return comun(suyo) === comun(hace.detalle);
}

function deLaHerramienta(hace: Extract<HaceLider, { que: "herramienta" }>, d: DatosTrabajando): Escena {
  const ultima = d.pasos.at(-1);
  const esta = esLaDeAhora(ultima, hace) ? ultima : undefined;
  const { nombre, detalle } = hace;
  const archivo = detalle ? corto(nombreArchivo(detalle)) : null;
  switch (iconoDe(hace)) {
    case "editar":
    case "escribir": {
      const e = d.memoria.escribe;
      const suyo = e && e.herramienta === nombre && (!detalle || !e.archivo || nombreArchivo(e.archivo) === nombreArchivo(detalle)) ? e : null;
      if (!suyo) return escena("escribiendo", archivo);
      const que = suyo.archivo ? corto(nombreArchivo(suyo.archivo)) : archivo;
      return escena("escribiendo", que, { id: suyo.id, ...renglonesDe(suyo) });
    }
    case "leer":
      return detalle && ES_IMAGEN.test(detalle) ? escena("mirando", archivo, { imagen: detalle }) : escena("leyendo", archivo);
    case "buscar":
      return escena("buscando", detalle ? corto(detalle) : null);
    case "web":
      return nombre === "WebFetch" ? escena("leyendo", detalle ? corto(dominio(detalle)) : null) : escena("buscando", detalle ? corto(detalle) : null, loQueDejo(esta, d.memoria));
    case "correr":
      return escena("corriendo", detalle ? corto(limpiarComando(detalle)) : null, loQueDejo(esta, d.memoria));
    case "delegar":
      return escena("delegando", corto((nombre === "Bash" && detalle ? delegaPa(detalle) : detalle) ?? ""));
    case "esperar":
    case "permiso":
      return escena("esperando");
    default: {
      const captura = ES_CAPTURA.test(nombre) || !!esta?.resultado?.imagenes?.length;
      return escena(captura ? "mirando" : "corriendo", corto(detalle ?? nombre.replace(/^mcp__/, "")));
    }
  }
}

/** La escena de ahora, o `null` sin turno en marcha ni recién terminado. */
export function armarTrabajando(d: DatosTrabajando): Trabajando | null {
  const enMarcha = d.desde !== null;
  if (!enMarcha && (d.fin === null || d.ahora - d.fin >= RECIEN_MS)) return null;
  const workers = workersDe(d.techo, d.corridas);
  if (!enMarcha)
    return { clave: `termino:${d.fin}`, estado: "termino", que: null, desde: d.fin!, renglones: [], punta: null, paginas: [], imagen: null, workers, resumen: resumenDe(d, workers.length) };

  let x: Escena;
  if (d.pedido && !d.pedido.suelta) {
    const p = clasificarPedido(d.pedido);
    x = escena("esperando", p.detalle ? corto(p.detalle) : null);
  } else if (d.hace?.que === "herramienta") x = deLaHerramienta(d.hace, d);
  else if (d.hace?.que === "escribiendo") x = escena("escribiendo");
  else {
    // Pensando: lo que dejó el último comando o búsqueda sigue a la vista.
    const ultima = d.pasos.at(-1);
    const dejo = loQueDejo(ultima, d.memoria);
    const que = dejo.renglones && ultima ? corto(limpiarComando(texto(ultima.entrada.command))) : null;
    x = escena("pensando", que, { ...dejo, id: "" });
  }
  const { id, ...resto } = x;
  return { ...resto, clave: `${x.estado}:${id}`, desde: d.desde!, workers, resumen: null };
}
