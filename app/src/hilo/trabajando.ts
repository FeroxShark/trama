// Arma la escena de «el logo sale a trabajar» (trabajando-tipos.ts) con los eventos del motor (`EventoTrabajo`) y lo que la ventana ya
// sabe del turno. Puro y sin React: lo prueba tests/trabajando.test.ts. Las reglas de qué es cada herramienta son las de la tarjeta
// (actividad-logica.ts) y los workers llegan ya contados una vez (`armarTecho`).
import { antesYDespues, type Prensa } from "./cerebro/prensa-logica.ts";
import type { EsperaLider, Hilo, HaceLider, Herramienta, Mensaje, Pregunta, SigueSolo } from "../datos/contrato.ts";
import { terminoTodo } from "../../electron/espera.ts";
import { pideRespuesta, preguntaDe, principioDe } from "../../electron/sin-contestar.ts";
import type { EventoTrabajo as DelMotor } from "../../electron/trabajo-tipos.ts";
import { esEspera } from "./accion-tipo.ts";
import { clasificarPedido, delegaPa, dichoDe, dominio, iconoDe, limpiarComando, nombreArchivo, ocultarSecretos, recortarDetalle } from "./actividad-logica.ts";
import { claveQueToca, comandoSinContenido, dichoDeAccion, esArchivoDeClaves, queHaceComando, renglonesDeComando, taparRenglones } from "./comando-logica.ts";
import type { PasoVivo } from "../../electron/worker-vivo-tipos.ts";
import type { TareaFondo } from "./fondo-logica.ts";
import type { Techo } from "./techo-logica.ts";
import { golpeDe, NO_ES_FALLA, resultadoConfiable } from "./reacciones-logica.ts";
import { loQueTrajo } from "./equipo-logica.ts";
import { TOPE_LARGO, TOPE_RENGLONES, type EstadoTrabajo, type EventoTrabajo, type OpcionTrabajo, type RenglonTrabajo, type Trabajando, type WorkerTrabajo } from "./trabajando-tipos.ts";

// El motor declara los eventos por su cuenta (no puede importar de src/): si se desparejan, esto no compila.
type Cierto<T extends true> = T;
export type Espejo = Cierto<[EventoTrabajo] extends [DelMotor] ? ([DelMotor] extends [EventoTrabajo] ? true : false) : false>;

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

export type TareasTurno = { hechas: number; total: number; completadas: string[] };

const limpiaTarea = (s: unknown): string => (typeof s === "string" ? ocultarSecretos(s.replace(/\s+/g, " ").trim()).slice(0, 140) : "");

/** La lista de tareas que el modelo llevó en este turno (`TodoWrite` o `TaskCreate`/`TaskUpdate`); `null` si no llevó ninguna. */
export function tareasDelTurno(pasos: readonly Herramienta[]): TareasTurno | null {
  let todos: { texto: string; hecha: boolean }[] | null = null;
  const creadas = new Map<string, { texto: string; hecha: boolean }>();
  let seq = 0;
  for (const p of pasos) {
    if (p.nombre === "TodoWrite" && Array.isArray(p.entrada.todos)) {
      const lista: { texto: string; hecha: boolean }[] = [];
      for (const item of p.entrada.todos as Record<string, unknown>[]) {
        const txt = limpiaTarea(item?.content);
        if (!txt) continue;
        lista.push({ texto: txt, hecha: item?.status === "completed" });
      }
      todos = lista;
    } else if (p.nombre === "TaskCreate") {
      const txt = limpiaTarea(p.entrada.subject ?? p.entrada.description);
      if (!txt) continue;
      const m = p.resultado?.texto ? /\btask\s*#?([\w-]+)/i.exec(p.resultado.texto) : null;
      const id = m?.[1] ?? String(++seq);
      creadas.set(id, { texto: txt, hecha: false });
    } else if (p.nombre === "TaskUpdate") {
      const id = typeof p.entrada.taskId === "string" || typeof p.entrada.taskId === "number" ? String(p.entrada.taskId) : "";
      if (!id) continue;
      if (p.entrada.status === "deleted") {
        creadas.delete(id);
        continue;
      }
      const prev = creadas.get(id);
      const txt = limpiaTarea(p.entrada.subject) || prev?.texto || "";
      if (!txt) continue;
      creadas.set(id, { texto: txt, hecha: p.entrada.status === "completed" ? true : p.entrada.status ? false : (prev?.hecha ?? false) });
    }
  }
  const lista = todos ?? (creadas.size ? [...creadas.values()] : null);
  if (!lista?.length) return null;
  const completadas = lista.filter((x) => x.hecha).map((x) => x.texto);
  return { hechas: completadas.length, total: lista.length, completadas };
}

export type UltimoTurno = {
  pasos: Herramienta[];
  ultimoTexto: string;
  ultimoTs: number | null;
  tuvoError: boolean;
  huboRespuesta: boolean;
};

const esPedidoReal = (m: Mensaje) => m.rol === "user" && !m.meta && !m.aviso && !m.remitente && m.origen !== "task-notification";

/** Las herramientas, el último texto y la hora del último turno del chat (sirve en vivo y al reabrir el chat o Trama). */
export function ultimoTurnoDe(mensajes: readonly Mensaje[]): UltimoTurno {
  let desde = -1;
  for (let i = mensajes.length - 1; i >= 0; i--) {
    if (esPedidoReal(mensajes[i]!)) {
      desde = i;
      break;
    }
  }
  const pasos: Herramienta[] = [];
  let ultimoTexto = "";
  let ultimoTs: number | null = null;
  let tuvoError = false;
  let huboRespuesta = false;
  for (let i = desde + 1; i < mensajes.length; i++) {
    const m = mensajes[i]!;
    if (m.rol !== "assistant") continue;
    huboRespuesta = true;
    if (m.det?.length) pasos.push(...m.det);
    if (m.texto.trim()) {
      ultimoTexto = m.texto;
      tuvoError = m.error != null;
    } else if (m.error != null) {
      tuvoError = true;
    }
    if (m.ts) {
      const t = Date.parse(m.ts);
      if (Number.isFinite(t)) ultimoTs = t;
    }
  }
  return { pasos, ultimoTexto, ultimoTs, tuvoError, huboRespuesta };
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
  /** El razonamiento que va llegando: se pasa sólo si hoy ya se ve en el chat. */
  pensando?: string | null;
  /** Por qué espera según el motor (`Lider.espera`). */
  espera?: EsperaLider | null;
  /** Sigue solo tras contestar (`Lider.sigueSolo`: fondo u hora programada). */
  sigueSolo?: SigueSolo | null;
  /** Tareas de fondo vivas que no son espera de workers (`armarTecho().fondo`). */
  fondo?: readonly TareaFondo[];
  /** Mensajes en cola esperando salir. */
  cola?: number;
  /** El último texto del asistente en ese turno (para detectar pregunta en texto plano). */
  ultimoTexto?: string | null;
  /** El último turno terminó con error o lo paró la persona. */
  tuvoError?: boolean;
  tuvoParado?: boolean;
  /** Ya hay una tarjeta de permiso a la vista sobre la caja: no se duplica. */
  conTarjetaPregunta?: boolean;
  /** Hay preguntas abiertas para dibujar adentro de la escena «Te necesita». */
  hayPreguntas?: boolean;
  /** Clave estable de la pregunta abierta actual (para que la escena no cambie si sigue la misma). */
  preguntaClave?: string | null;
  /** Texto de la pregunta abierta actual (resumen cuando está plegada). */
  preguntaTexto?: string | null;
};

function workersDe(techo: DatosTrabajando["techo"], corridas: readonly Hilo[]): WorkerTrabajo[] {
  const porId = new Map(corridas.map((h) => [h.id, h]));
  const vistos = new Map<string, WorkerTrabajo>();
  for (const f of [...techo.workers, ...techo.cerrados]) {
    if (vistos.has(f.numero)) continue;
    const volvio = f.estado === "termino" || f.estado === "fallo" || f.estado === "falta" || f.estado === "frenado" || f.estado === "medias" || f.estado === "siguio";
    const h = porId.get(f.id);
    const trajo = volvio ? loQueTrajo(h?.resultado) : null;
    vistos.set(f.numero, { id: f.id, nombre: ocultarSecretos(f.nombre || f.numero), modelo: h?.modelo || null, paso: null, volvio, fallo: f.estado === "fallo", ...(f.estado === "falta" ? { falta: true } : {}), ...(trajo ? { trajo } : {}), ...(h?.inicio ? { desde: h.inicio } : {}) });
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

type Escena = Pick<Trabajando, "estado" | "que" | "renglones" | "punta" | "paginas" | "imagen" | "opciones" | "dicho" | "recien" | "cambia" | "comando"> & { id: string };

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

/** Los renglones leídos por `Read`, si ya llegó su resultado y no es de claves. */
function renglonesLeidos(p: Herramienta | undefined): RenglonTrabajo[] {
  const t = p?.resultado && !p.resultado.error ? p.resultado.texto : "";
  if (!t || t === "••••") return [];
  return partir(t)
    .slice(0, TOPE_RENGLONES)
    .map((l) => ({ k: "igual", texto: ocultarSecretos(l).slice(0, TOPE_LARGO) }));
}

/** La entrada de la llamada de ahora: la de su mensaje si ya llegó; si no, lo que se sabe por el indicador. */
export function entradaDe(hace: Extract<HaceLider, { que: "herramienta" }>, esta: Herramienta | undefined): Record<string, unknown> {
  if (esta) return esta.entrada;
  const d = hace.detalle ?? undefined;
  const n = hace.nombre;
  const clave = n === "Bash" || n === "PowerShell" ? "command" : n === "Grep" || n === "Glob" ? "pattern" : n === "WebSearch" ? "query" : n === "WebFetch" ? "url" : "file_path";
  const desc = n === "Agent" || n === "Task" ? d : hace.desc;
  return { ...(d ? { [clave]: d } : {}), ...(desc ? { description: desc } : {}) };
}

/** Todos juntos, no de a uno: una clave de varios renglones se reconoce por el que la abre. */
function cambiosTapados(cambios: NonNullable<ReturnType<typeof queHaceComando>["cambios"]>): RenglonTrabajo[] {
  const textos = taparRenglones(cambios.map((c) => c.texto));
  return cambios.map((c, i) => ({ k: c.k, texto: textos[i]! }));
}

/** El comando para la pantalla de Flow: entero y tapado, o sólo qué programa toca cuál archivo si es de claves. */
function comandoALaVista(cmd: string, esta: Herramienta | undefined): Pick<Escena, "comando"> {
  if (!cmd.trim()) return {};
  const clave = claveQueToca(cmd);
  const secreto = clave !== null || esta?.resultado?.texto === "••••";
  const renglones = secreto ? [comandoSinContenido(cmd, clave)] : renglonesDeComando(cmd).slice(0, TOPE_RENGLONES);
  return { comando: taparRenglones(renglones) };
}

/** Escena de un comando `Bash` / `PowerShell` según lo que hace de verdad (`comando-logica.ts`). */
function escenaDeComando(cmd: string, esta: Herramienta | undefined, d: DatosTrabajando, dichoBase: ReturnType<typeof dichoDe>): Escena {
  const r = queHaceComando(cmd);
  const dicho = dichoDeAccion(r, dichoBase);
  const archivo = r.archivo ? corto(nombreArchivo(r.archivo)) : null;
  const idBase = esta?.id ?? "";
  switch (r.que) {
    case "delega":
      return escena("delegando", corto(r.dato ?? ""), { dicho, ...(idBase ? { id: idBase } : {}) });
    case "escribe": {
      const secreto = claveQueToca(cmd) !== null || esArchivoDeClaves(r.archivo) || esta?.resultado?.texto === "••••";
      const renglones: RenglonTrabajo[] = secreto
        ? []
        : r.cambios
          ? cambiosTapados(r.cambios.slice(0, TOPE_RENGLONES))
          : taparRenglones(r.renglones).map((t) => ({ k: "mas", texto: t }));
      const cambia = !secreto && r.renglones.length > 0 && r.renglones.length < TOPE_RENGLONES ? r.renglones.length : null;
      return escena("escribiendo", archivo, { id: idBase || (archivo ?? ""), dicho, renglones, cambia, ...(renglones.length ? {} : comandoALaVista(cmd, esta)) });
    }
    case "lee": {
      const secreto = esArchivoDeClaves(r.archivo) || esta?.resultado?.texto === "••••";
      const sal = esta?.id ? d.memoria.salidas.find((x) => x.id === esta.id) : undefined;
      const renglones: RenglonTrabajo[] = secreto
        ? []
        : sal
          ? sal.error
            ? []
            : sal.lineas.slice(-TOPE_RENGLONES).map((l) => ({ k: "igual", texto: ocultarSecretos(l).slice(0, TOPE_LARGO) }))
          : renglonesLeidos(esta);
      return escena("leyendo", archivo, { id: idBase || (archivo ?? corto(limpiarComando(cmd)) ?? ""), dicho, renglones });
    }
    case "busca": {
      const que = r.dato ? corto(r.dato) : archivo;
      return escena("buscando", que, { id: idBase || (que ?? corto(limpiarComando(cmd)) ?? ""), dicho });
    }
    default: {
      const cmdCorto = cmd ? corto(limpiarComando(cmd)) : null;
      return escena("corriendo", cmdCorto, { dicho, ...loQueDejo(esta, d.memoria), ...comandoALaVista(cmd, esta) });
    }
  }
}

/** El modelo todavía escribe el comando (sólo llegó el nombre) y lo último fue leer, buscar o escribir: eso sigue a la vista. */
const sigueLoUltimo = (hace: Extract<HaceLider, { que: "herramienta" }>, pasos: readonly Herramienta[]): boolean => {
  const p = pasos.at(-1);
  if (!COMANDOS.has(hace.nombre) || hace.detalle || !p?.resultado || p.resultado.error) return false;
  if (p.nombre === "Read") return true;
  const cmd = COMANDOS.has(p.nombre) ? texto(p.entrada.command) : "";
  return !!cmd && !esEspera(p.nombre, cmd) && ["lee", "busca", "escribe"].includes(queHaceComando(cmd).que);
};

/**
 * El comando terminado de escribir llega en dos avisos: primero el mensaje (ya está en los pasos, sin resultado) y después lo que hace,
 * con el detalle. Dibujada entre los dos (pasa con la máquina cargada o por la red), la herramienta todavía «sin detalle» es ese
 * paso: sin esto se veía un instante «Corriendo un comando», y la escena lo sostenía su mínimo en pantalla.
 */
const completa = (hace: HaceLider | null, pasos: readonly Herramienta[]): HaceLider | null => {
  if (hace?.que !== "herramienta" || hace.detalle !== null || !COMANDOS.has(hace.nombre)) return hace;
  const p = pasos.at(-1);
  const cmd = p?.nombre === hace.nombre && !p.resultado ? texto(p.entrada.command) : "";
  if (!cmd) return hace;
  const desc = texto(p!.entrada.description);
  return { ...hace, detalle: cmd, ...(desc ? { desc } : {}) };
};

function deLaHerramienta(hace: Extract<HaceLider, { que: "herramienta" }>, d: DatosTrabajando): Escena {
  const ultima = d.pasos.at(-1);
  const esta = esLaDeAhora(ultima, hace) ? ultima : undefined;
  const { nombre, detalle } = hace;
  const archivo = detalle ? corto(nombreArchivo(detalle)) : null;
  const dicho = dichoDe(nombre, entradaDe(hace, esta));
  const icono = iconoDe(hace);
  if (COMANDOS.has(nombre) && icono !== "esperar") {
    const cmd = texto(esta?.entrada.command) || (detalle ?? "");
    return escenaDeComando(cmd, esta, d, dicho);
  }
  switch (icono) {
    case "editar":
    case "escribir": {
      const e = d.memoria.escribe;
      const suyo = e && e.herramienta === nombre && (!detalle || !e.archivo || nombreArchivo(e.archivo) === nombreArchivo(detalle)) ? e : null;
      if (!suyo) return escena("escribiendo", archivo, { dicho });
      const que = suyo.archivo ? corto(nombreArchivo(suyo.archivo)) : archivo;
      return escena("escribiendo", que, {
        id: suyo.id,
        dicho: que ? { c: "escribir", v: { f: que } } : dicho,
        cambia: suyo.entero ? cambiados(suyo.viejo, suyo.nuevo) : null,
        ...renglonesDe(suyo),
      });
    }
    case "leer":
      return detalle && ES_IMAGEN.test(detalle)
        ? escena("mirando", archivo, { imagen: detalle, dicho: { c: "mirar", v: { f: archivo! } } })
        : escena("leyendo", archivo, { dicho, renglones: renglonesLeidos(esta) });
    case "buscar":
      return escena("buscando", detalle ? corto(detalle) : null, { dicho });
    case "web":
      return nombre === "WebFetch"
        ? escena("leyendo", detalle ? corto(dominio(detalle)) : null, { dicho })
        : escena("buscando", detalle ? corto(detalle) : null, { dicho, ...loQueDejo(esta, d.memoria) });
    case "correr": {
      const cmd = detalle ? corto(limpiarComando(detalle)) : null;
      // Dos comandos distintos con la misma frase son dos escenas.
      return escena("corriendo", cmd, { dicho, ...loQueDejo(esta, d.memoria) });
    }
    case "delegar":
      return escena("delegando", corto((nombre === "Bash" && detalle ? delegaPa(detalle) : detalle) ?? ""), { dicho });
    // Esperar a un worker, a una tarea o al reloj es seguir trabajando: «Necesita tu respuesta» es sólo de un pedido real (`d.pedido`).
    case "esperar":
      return /--esperar/.test(detalle ?? "")
        ? escena("delegando", null, { dicho: "d" in dicho ? dicho : { c: "workers" } })
        : escena("corriendo", detalle ? corto(limpiarComando(detalle)) : null, { dicho, ...loQueDejo(esta, d.memoria), ...(COMANDOS.has(nombre) ? comandoALaVista(texto(esta?.entrada.command) || (detalle ?? ""), esta) : {}) });
    case "permiso":
      return escena("pensando");
    default: {
      const captura = ES_CAPTURA.test(nombre) || !!esta?.resultado?.imagenes?.length;
      return escena(captura ? "mirando" : "corriendo", corto(detalle ?? nombre.replace(/^mcp__/, "")), { dicho });
    }
  }
}

/**
 * Cómo terminó el último comando con resultado. «falla» es el error de la herramienta (no cuenta uno rechazado o cortado); «bien»
 * sólo si el comando lo dice: ni recortado por una tubería ni lanzado al fondo. La tarea de fondo (`fondo`) todavía no terminó.
 */
function cierreDe(pasos: readonly Herramienta[], memoria: MemoriaTrabajo): Trabajando["cierre"] {
  for (let i = pasos.length - 1; i >= 0; i--) {
    const p = pasos[i]!;
    if (!COMANDOS.has(p.nombre) || !p.id || p.id === "fondo") continue;
    const salida = memoria.salidas.find((x) => x.id === p.id);
    if (!salida && !p.resultado) continue;
    const comando = texto(p.entrada.command);
    let como: "bien" | "falla" | null;
    if (salida?.error || p.resultado?.error) como = NO_ES_FALLA.test(p.resultado?.texto || salida?.lineas.join("\n") || "") ? null : "falla";
    else como = !p.entrada.run_in_background && comando && resultadoConfiable(comando) ? "bien" : null;
    return { id: p.id, como };
  }
  return undefined;
}

/** Las piezas de la escena para lo que hace ahora un worker (`PasoVivo`, ya tapado): las mismas que las del líder. Sin paso, pensando. */
export function escenaDeWorker(paso: PasoVivo | null): Omit<Trabajando, "desde" | "workers" | "resumen"> {
  let x: Escena = escena("pensando", null, { id: "" });
  if (paso) {
    const { nombre, detalle, entrada, resultado, evento } = paso;
    const h: Herramienta = { nombre, entrada, id: paso.id, resultado };
    const desc = typeof entrada.description === "string" ? entrada.description : undefined;
    const memoria = evento ? aplicarTrabajo(sinTrabajo, evento) : sinTrabajo;
    x = deLaHerramienta({ que: "herramienta", nombre, detalle, ...(desc ? { desc } : {}) }, { pasos: [h], memoria } as unknown as DatosTrabajando);
  }
  // Una imagen que no se pudo leer no está para mostrar.
  if (paso?.resultado?.error) x = { ...x, imagen: null };
  const { id, ...resto } = x;
  const cierre = paso ? cierreDe([{ nombre: paso.nombre, entrada: paso.entrada, id: paso.id, resultado: paso.resultado }], paso.evento ? aplicarTrabajo(sinTrabajo, paso.evento) : sinTrabajo) : undefined;
  return { ...resto, clave: `${x.estado}:${paso?.id ?? id}`, ...(cierre ? { cierre } : {}) };
}

/** Lo último que hizo en el turno, para «Pensando»: nunca la salida vieja como si fuera lo que escribe. */
function loUltimo(pasos: readonly Herramienta[]): Escena["recien"] {
  const p = [...pasos].reverse().find((x) => x.nombre !== "AskUserQuestion" && x.nombre !== "ExitPlanMode");
  return p ? { dicho: dichoDe(p.nombre, p.entrada), fallo: !!p.resultado?.error } : null;
}

/** Opciones reales de una pregunta simple de `AskUserQuestion`; nunca se inventan. */
function opcionesDePedido(p: PedidoTrabajo): OpcionTrabajo[] | undefined {
  if (p.preguntas?.length !== 1) return undefined;
  const q = p.preguntas[0]!;
  if (q.multiSelect || !q.options.length) return undefined;
  return q.options.map((o, i) => ({ id: o.label, texto: ocultarSecretos(o.label), ...(i === 0 ? { recomendada: true } : {}) }));
}

/** La escena de ahora, o `null` sin turno en marcha ni estado post-turno que mostrar. */
export function armarTrabajando(d: DatosTrabajando): Trabajando | null {
  const enMarcha = d.desde !== null;
  const workers = workersDe(d.techo, d.corridas);
  const tareas = tareasDelTurno(d.pasos);
  const tareasResumen = tareas ? { hechas: tareas.hechas, total: tareas.total } : null;

  if (!enMarcha) {
    if (d.hayPreguntas && !d.conTarjetaPregunta) {
      const preg = d.preguntaTexto ? ocultarSecretos(d.preguntaTexto).slice(0, TOPE_LARGO) : "";
      return {
        clave: `esperando:${d.preguntaClave ?? preg}`,
        estado: "esperando",
        que: null,
        desde: d.espera?.desde ?? d.fin ?? d.ahora,
        renglones: preg ? [{ k: "salida", texto: preg }] : [],
        punta: null,
        paginas: [],
        imagen: null,
        workers,
        resumen: null,
        ...(tareasResumen ? { tareas: tareasResumen } : {}),
      };
    }
    if (d.tuvoError || d.tuvoParado || d.espera?.motivo === "corto") return null;
    const pideEnTexto = Boolean(d.ultimoTexto && pideRespuesta(d.ultimoTexto));
    const necesita = d.espera?.motivo === "pregunta" || d.espera?.motivo === "pide" || pideEnTexto;
    if (necesita) {
      if (d.conTarjetaPregunta) return null;
      const preg = d.ultimoTexto ? principioDe(ocultarSecretos(preguntaDe(d.ultimoTexto)), TOPE_LARGO) : "";
      return {
        clave: `esperando:${preg}`,
        estado: "esperando",
        que: null,
        desde: d.espera?.desde ?? d.fin ?? d.ahora,
        renglones: preg ? [{ k: "salida", texto: preg }] : [],
        punta: null,
        paginas: [],
        imagen: null,
        workers,
        resumen: null,
        ...(tareasResumen ? { tareas: tareasResumen } : {}),
      };
    }

    const nWorkers = d.techo.workers.length;
    const nFondo = (d.fondo ?? []).length;
    const nSolo = d.sigueSolo && !(d.sigueSolo.que === "fondo" && (nFondo > 0 || nWorkers > 0)) ? 1 : 0;
    const pendientes = nWorkers + nFondo + nSolo;
    if (pendientes > 0) {
      const queCrudo = nFondo > 0 ? d.fondo![0]!.que : nWorkers > 0 ? d.techo.workers[0]!.nombre || d.techo.workers[0]!.numero : null;
      const que = queCrudo ? corto(queCrudo) : null;
      const tarea = nWorkers === 0 ? d.fondo?.find((x) => x.salida) : undefined;
      const sigueCuando = d.sigueSolo?.que === "hora" && typeof d.sigueSolo.cuando === "number" ? d.sigueSolo.cuando : null;
      return {
        clave: `sigue:${pendientes}:${que ?? sigueCuando ?? ""}`,
        estado: "sigue",
        que,
        desde: d.fin ?? d.ahora,
        renglones: [],
        punta: null,
        paginas: [],
        imagen: null,
        workers,
        resumen: null,
        pendientes,
        ...(tarea?.salida ? { fondoSalida: { salida: tarea.salida, comando: tarea.comando, que: corto(tarea.que) ?? "" } } : {}),
        ...(sigueCuando !== null ? { sigueCuando } : {}),
        ...(tareasResumen ? { tareas: tareasResumen } : {}),
      };
    }

    if (d.fin === null) return null;
    const esperaEfectiva: EsperaLider = d.espera ?? { motivo: "listo", desde: d.fin };
    if (!terminoTodo({ espera: esperaEfectiva, sigueSolo: d.sigueSolo ?? undefined, workers: nWorkers, cola: d.cola ?? 0 })) return null;
    // Charla corta sin trabajo (sin herramientas ni workers en el turno): no sale el panel de «Listo, ya está todo».
    if (!d.pasos.length && !d.techo.cerrados.length) return null;
    const hechos = tareas?.completadas.length ? tareas.completadas.slice(0, 3) : undefined;
    return {
      clave: `termino:${d.fin}`,
      estado: "termino",
      que: null,
      desde: d.fin,
      renglones: [],
      punta: null,
      paginas: [],
      imagen: null,
      workers,
      resumen: resumenDe(d, workers.length),
      ...(tareasResumen ? { tareas: tareasResumen } : {}),
      ...(hechos ? { hechos } : {}),
    };
  }

  let x: Escena;
  const hace = completa(d.hace, d.pasos);
  if (d.pedido && !d.pedido.suelta) {
    if (d.conTarjetaPregunta) return null;
    const p = clasificarPedido(d.pedido);
    const preg = d.pedido.preguntas?.[0]?.question ? ocultarSecretos(d.pedido.preguntas[0].question).slice(0, TOPE_LARGO) : "";
    const opciones = opcionesDePedido(d.pedido);
    x = escena("esperando", p.detalle ? corto(p.detalle) : null, {
      ...(preg ? { renglones: [{ k: "salida", texto: preg }] } : {}),
      ...(opciones ? { opciones } : {}),
    });
  } else if (hace?.que === "herramienta" && !sigueLoUltimo(hace, d.pasos)) x = deLaHerramienta(hace, d);
  else if (d.hace?.que === "escribiendo") x = escena("escribiendo");
  else if (d.hace?.que === "pensando" && d.pensando?.trim()) {
    x = escena("pensando", null, { renglones: [{ k: "salida", texto: ocultarSecretos(d.pensando.trim()).slice(-TOPE_LARGO) }], id: "piensa" });
  } else {
    const ultima = d.pasos.at(-1);
    // Un Read o un comando de leer, buscar o escribir dura un instante: sigue a la vista mientras el modelo lo piensa.
    const cmdUlt = ultima && COMANDOS.has(ultima.nombre) && ultima.resultado && !ultima.resultado.error ? texto(ultima.entrada.command) : "";
    const accUlt = cmdUlt && !esEspera(ultima!.nombre, cmdUlt) ? queHaceComando(cmdUlt) : null;
    const ruta = ultima?.nombre === "Read" && ultima.resultado && !ultima.resultado.error ? texto(ultima.entrada.file_path) : "";
    const f = (ruta && corto(nombreArchivo(ruta))) || "";
    const leidos = ruta && !ES_IMAGEN.test(ruta) ? renglonesLeidos(ultima) : [];
    if (ES_IMAGEN.test(ruta)) x = escena("mirando", f, { imagen: ruta, dicho: { c: "mirar", v: { f } } });
    else if (leidos.length) x = escena("leyendo", f, { renglones: leidos, dicho: dichoDe("Read", ultima!.entrada) });
    else if (accUlt && (accUlt.que === "lee" || accUlt.que === "busca" || accUlt.que === "escribe")) x = escenaDeComando(cmdUlt, ultima, d, dichoDe(ultima!.nombre, ultima!.entrada));
    else x = escena("pensando", null, { recien: loUltimo(d.pasos), id: "" });
  }
  const { id, ...resto } = x;
  const golpe = golpeDe(d.pasos);
  const cierre = cierreDe(d.pasos, d.memoria);
  return { ...resto, clave: `${x.estado}:${id}`, desde: d.desde!, workers, resumen: null, ...(tareasResumen ? { tareas: tareasResumen } : {}), ...(golpe ? { golpe } : {}), ...(cierre ? { cierre } : {}) };
}

/** La escena mientras compacta: la misma de siempre, sin piezas; el título dice en qué está y el logo lo pone la prensa. */
export function escenaDeCompactar(p: Pick<Prensa, "fase" | "cierre">, desde: number): Trabajando {
  const n = antesYDespues(p.cierre);
  const falla = p.fase === "mal" || p.fase === "vmal";
  const listo = p.fase === "ok" || p.fase === "vuelve";
  const dicho = falla ? { c: "compactoMal" } : !listo ? { c: "compactar" } : n ? { c: "compactadoDeA", v: { a: String(n.antes), b: String(n.despues) } } : { c: "compactado" };
  return { clave: "compactar", estado: "pensando", que: null, dicho, desde, renglones: [], punta: null, paginas: [], imagen: null, workers: [], resumen: null };
}
