// El ÚNICO lugar donde se decide si una imagen (o un audio o video: medio-servir.ts) fuera de la zona remota puede mostrarse al celular o a otra máquina:
// nunca abre carpetas enteras; la imagen tiene que estar nombrada en el tablero (foto exacta de un item), en la
// conversación del líder (Claude, Antigravity, Codex, Grok u OpenCode, incluido su turno en vivo o su pregunta abierta),
// en el transcript o stream del worker, o en el transcript del subagente.
// Lo usan `imagen:leer`, `archivo:ver` (sólo imágenes raster) y `lider:conversacion` (`medidas`).
import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { accionDeHerramienta, rutaDeHerramienta } from "./archivo-ruta.ts";
import { sidDeWorker, transcriptDe } from "./consumo.ts";
import { claveRutaImagen } from "./imagen-ruta.ts";
import { claveRutaMostrable } from "./medio-ruta.ts";
import { rutasDePasos, rutasDeTablero, rutasDelLider, type MensajeDeChat } from "./imagenes-nombradas.ts";
import { conversacionDe, SID } from "./lider-arma.ts";
import { ArmadorStream } from "./pasos-stream.ts";
import { plataformaActual, type Plataforma } from "./rutas.ts";
import { abrirTranscript, estadoTranscript } from "./transcript-zst.ts";

const ID_WORKER = /^\d{8}-\d{6}-\d+$/;
const SUB = /^sub:([A-Za-z0-9][A-Za-z0-9._-]{0,127}):([A-Za-z0-9][A-Za-z0-9._-]{0,127})$/;

/** Tope de entradas recordadas en caché por worker/subagente (sólo rutas normalizadas, nada de transcripts). */
const CACHE_MAX = 32;
const RUTAS_MAX = 500;
/** Tope de bytes que se leen de un transcript de worker o subagente para buscar imágenes nombradas. */
const TRANSCRIPT_MAX_BYTES = 16 * 1024 * 1024;

export type PasoVivoMin = { nombre: string; detalle: string | null; entrada: Record<string, unknown> };

export type OpcionesAutorizador = {
  plat?: Plataforma;
  proyectos: string;
  paState: string;
  /** Lee `vista.json` del tablero (`null` si no existe). */
  leerTablero: () => Promise<unknown>;
  /** ¿El líder `sid` puso o abrió `ruta` (en su conversación, su turno en vivo o una pregunta abierta)? */
  delLider: (sid: string, ruta: unknown) => Promise<boolean>;
  /** ¿`sid` es un líder conocido (app, terminal viva o historial)? Valida el padre de un subagente. */
  esLider: (sid: string) => Promise<boolean>;
  /** El último paso en vivo de un worker (para la escena «mirando» antes de que el transcript termine). */
  workerVivoPaso?: (id: string) => Promise<PasoVivoMin | null>;
  /** Los workers vivos cuyo jefe es `sid` (para `LogoTrabaja` cuando muestra la escena de un worker único bajo el `sid` del líder). */
  workersVivosDe?: (sid: string) => readonly string[];
  /** Para probar sin disco real: lee las rutas ya extraídas de un transcript o stream. */
  leerArchivoTexto?: (ruta: string) => Promise<string | null>;
  /** Para probar sin disco real: firma del archivo (`size:mtimeMs`). */
  firmaArchivo?: (ruta: string) => Promise<string | null>;
};

async function leerTranscriptTexto(ruta: string): Promise<string | null> {
  try {
    const f = await abrirTranscript(ruta);
    try {
      const st = await f.stat();
      const largo = Math.min(st.size, TRANSCRIPT_MAX_BYTES);
      const desde = Math.max(0, st.size - largo);
      const b = Buffer.alloc(largo);
      let leido = 0;
      while (leido < largo) {
        const { bytesRead } = await f.read(b, leido, largo - leido, desde + leido);
        if (!bytesRead) break;
        leido += bytesRead;
      }
      return b.subarray(0, leido).toString("utf8");
    } finally {
      await f.close();
    }
  } catch {
    return null;
  }
}

async function firmaTranscript(ruta: string): Promise<string | null> {
  try {
    const st = await estadoTranscript(ruta);
    return `${st.size}:${Math.trunc(st.mtimeMs)}`;
  } catch {
    return null;
  }
}

async function buscarStreamWorker(paState: string, id: string): Promise<string | null> {
  for (const c of await readdir(paState).catch(() => [] as string[])) {
    const f = path.join(paState, c, `${id}.stream.jsonl`);
    if (await stat(f).then((s) => s.isFile(), () => false)) return f;
  }
  return null;
}

/** ¿El paso en vivo (un `Read`, `view_file`, `Write`, `Edit`…) está mirando o tocando la imagen `pedida`? */
export function coincidePasoVivo(paso: PasoVivoMin | null | undefined, pedida: string, plat?: Plataforma): boolean {
  if (!paso || !accionDeHerramienta(paso.nombre)) return false;
  const r = rutaDeHerramienta(paso.nombre, paso.entrada) ?? paso.detalle;
  return !!r && claveRutaMostrable(r, plat) === pedida;
}

/**
 * Crea el autorizador único de imágenes fuera de la zona remota.
 * Devuelve `(sid, ruta) => Promise<boolean>` sin lanzar nunca.
 */
export function crearAutorizadorImagenes(o: OpcionesAutorizador) {
  const plat = o.plat ?? plataformaActual();
  const leerTexto = o.leerArchivoTexto ?? leerTranscriptTexto;
  const firmaDe = o.firmaArchivo ?? firmaTranscript;
  /** Caché acotada por archivo de worker/subagente (`clave -> { firma, rutas }`). */
  const cache = new Map<string, { firma: string; rutas: Set<string> }>();
  const enVuelo = new Map<string, Promise<Set<string>>>();

  function guardar(clave: string, firma: string, rutas: Set<string>): Set<string> {
    const acotadas = rutas.size > RUTAS_MAX ? new Set([...rutas].slice(-RUTAS_MAX)) : rutas;
    cache.delete(clave);
    cache.set(clave, { firma, rutas: acotadas });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    return acotadas;
  }

  async function leerConCache(clave: string, firma: string, calcular: () => Promise<Set<string>>): Promise<Set<string>> {
    const ya = cache.get(clave);
    if (ya && ya.firma === firma) {
      cache.delete(clave);
      cache.set(clave, ya);
      return ya.rutas;
    }
    const vuelo = `${clave}\0${firma}`;
    let p = enVuelo.get(vuelo);
    if (!p) {
      p = calcular().then((r) => guardar(clave, firma, r));
      enVuelo.set(vuelo, p);
      void p.finally(() => {
        if (enVuelo.get(vuelo) === p) enVuelo.delete(vuelo);
      }).catch(() => {});
    }
    return p;
  }

  /** `subagente`: su transcript es entero `isSidechain`, que el armador de la conversación principal saltea. */
  async function rutasDeTranscriptJsonl(id: string, archivo: string, subagente = false): Promise<Set<string>> {
    const firma = await firmaDe(archivo);
    if (!firma) return new Set();
    return leerConCache(`jsonl:${id}:${archivo}`, firma, async () => {
      const texto = await leerTexto(archivo);
      if (!texto) return new Set();
      const conv = conversacionDe(id, archivo, subagente ? texto.replaceAll('"isSidechain":true', '"isSidechain":false') : texto);
      return rutasDelLider(conv.mensajes as MensajeDeChat[], plat);
    });
  }

  async function rutasDeStream(id: string, archivo: string): Promise<Set<string>> {
    const firma = await stat(archivo).then((s) => `${s.size}:${Math.trunc(s.mtimeMs)}`, () => null);
    if (!firma) return new Set();
    return leerConCache(`stream:${id}:${archivo}`, firma, async () => {
      const armador = new ArmadorStream(archivo, { inicio: 0 });
      await armador.leer();
      const rutas = rutasDePasos(armador.vista(id).pasos, plat);
      // Grok escribe los mensajes de la API, como el stream de Claude: los lee el mismo armador de conversaciones.
      const texto = await leerTexto(archivo);
      if (texto?.includes('"type":"assistant"')) {
        for (const r of rutasDelLider(conversacionDe(id, archivo, texto).mensajes as MensajeDeChat[], plat)) rutas.add(r);
      }
      return rutas;
    });
  }

  async function deWorker(id: string, pedida: string): Promise<boolean> {
    // 1. Paso en vivo (la escena «mirando» mientras corre).
    if (o.workerVivoPaso) {
      const paso = await o.workerVivoPaso(id).catch(() => null);
      if (coincidePasoVivo(paso, pedida, plat)) return true;
    }
    // 2. Transcript de Claude (`.jsonl` o `.jsonl.zst`).
    const wSid = await sidDeWorker(o.paState, id);
    if (wSid) {
      const t = await transcriptDe(o.proyectos, wSid);
      if (t && (await rutasDeTranscriptJsonl(wSid, t)).has(pedida)) return true;
    }
    // 3. Stream de otro motor (`agy`, `codex`, `opencode`, `grok`, `dsh`).
    const stream = await buscarStreamWorker(o.paState, id);
    if (stream && (await rutasDeStream(id, stream)).has(pedida)) return true;
    return false;
  }

  async function deSubagente(parentId: string, agentId: string, pedida: string): Promise<boolean> {
    let sesionSid: string | null = null;
    if (SID.test(parentId) && (await o.esLider(parentId).catch(() => false))) {
      sesionSid = parentId;
    } else if (ID_WORKER.test(parentId)) {
      sesionSid = await sidDeWorker(o.paState, parentId);
    }
    if (!sesionSid) return false;
    const sesion = await transcriptDe(o.proyectos, sesionSid);
    if (!sesion) return false;
    const archivo = path.join(sesion.replace(/\.jsonl$/, ""), "subagents", `agent-${agentId}.jsonl`);
    return (await rutasDeTranscriptJsonl(`sub:${sesionSid}:${agentId}`, archivo, true)).has(pedida);
  }

  async function deTablero(pedida: string): Promise<boolean> {
    const vista = await o.leerTablero().catch(() => null);
    return vista ? rutasDeTablero(vista, plat).has(pedida) : false;
  }

  return async function autorizar(sid: string | null | undefined, ruta: unknown): Promise<boolean> {
    const pedida = claveRutaMostrable(ruta, plat);
    if (!pedida) return false;
    // Fotos exactas de preguntas del tablero (panel Tablero, tarjeta de pregunta, Recorrido): nunca abre carpetas enteras.
    if (claveRutaImagen(ruta, plat) && (await deTablero(pedida))) return true;
    if (typeof sid !== "string" || !sid) return false;
    const sub = SUB.exec(sid);
    if (sub) return deSubagente(sub[1]!, sub[2]!, pedida);
    if (ID_WORKER.test(sid)) return deWorker(sid, pedida);
    if (SID.test(sid)) {
      if (await o.delLider(sid, ruta).catch(() => false)) return true;
      // Escena de un worker corriendo bajo el chat del líder (`LogoTrabaja` o Flow con el `sid` del líder):
      // `deWorker` mira el paso en vivo y el transcript/stream, así sigue valiendo mientras la cajita sostiene la imagen.
      if (o.workersVivosDe) {
        for (const wid of o.workersVivosDe(sid)) {
          if (!ID_WORKER.test(wid)) continue;
          if (await deWorker(wid, pedida)) return true;
        }
      }
      return false;
    }
    return false;
  };
}
