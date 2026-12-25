// Servicio indexador de la memoria buscable (memoria-buscable.md §1 y §2, pedazo 5). Una sola cola serializada: cada fuente
// (hilos, notas del líder, tablero, documentación .md) pasa en orden; cada documento se commitea entero en su transacción, así un
// corte deja la base consistente y la siguiente pasada retoma sólo lo que falta. Antes de cada tanda de 16 fragmentos mira el
// juego (si hay o no sabe → pausa, falla cerrado) y la guardia GPU. Watchers con debounce de 5 s, barrida de .md a los 30 s y
// cada 15 min. Todo lo externo entra por `DepsServicio`: los tests lo reemplazan y no lanzan nada. Pedazo 5: todavía no lo
// arranca nadie (se cablea en el pedazo 6). Apagado por defecto: sin `activada` no vigila ni escribe nada.
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, openSync, closeSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AlmacenMemoria, codificarVector, crearIndices, decodificarVector, type DocumentoEntrada, type FragmentoEntrada } from "./memoria-almacen.ts";
import type { ConfigMemoria } from "./memoria-config.ts";
import { fsReal, recolectar, type Fs, type Fuente, type Plan, type Previo } from "./memoria-fuentes.ts";
import type { ResultadoEmbed } from "./memoria-embed.ts";
import type { ResultadoGuardia } from "./memoria-gpu.ts";
import { trocearMarkdown } from "./memoria-troceo.ts";
import { mirarCarpeta } from "./mirar.ts";
import { log } from "./log.ts";

/** Fragmentos por tanda de embeddings (memoria-buscable.md §1: lotes de 16). */
export const TANDA = 16;
export const DEBOUNCE_MS = 5_000;
export const PRIMERA_BARRIDA_MS = 30_000;
export const BARRIDA_MD_MS = 15 * 60_000;
export const REINTENTO_JUEGO_MS = 30_000;
export const REINTENTO_ERROR_MS = 60_000;
/** Sin embebedor no hay prisa: los vectores que faltan se reintentan cada 15 min (la barrida de .md de siempre). */
export const REINTENTO_SIN_EMBEBEDOR_MS = BARRIDA_MD_MS;

const FUENTES: Fuente[] = ["hilo", "memoria", "tablero", "doc"];

/** Lo que el servicio necesita del equipo. Todo inyectable. */
export type DepsServicio = {
  /** Embeddings de una tanda (el cliente real de `memoria-embed.ts`). */
  embeber: (textos: string[]) => Promise<ResultadoEmbed>;
  /** Estado del juego: `"si" | "no" | "desconocido"`. Cualquier cosa distinta de `"no"` pausa. */
  juego: () => Promise<string>;
  /** Guardia GPU de la tanda (`evaluarGuardiaGpu`). Hoy sólo informa: el embedder corre en CPU. */
  gpu: (lote: number) => Promise<ResultadoGuardia>;
  /** Watcher de una carpeta (por defecto `mirarCarpeta`). Devuelve `null` si la carpeta no existe. */
  vigilar?: (dir: string, alEvento: () => void) => { cerrar(): void } | null;
  reloj: { poner(ms: number, fn: () => void): () => void; ahora(): number };
  fs?: Fs;
  log?: (nivel: "info" | "aviso" | "error", donde: string, detalle: unknown) => void;
};

export type OpcionesServicio = {
  cfg: ConfigMemoria;
  /** Ruta de `memoria.sqlite` (`indiceMemoria()` en la app). */
  rutaDb: string;
  modeloId: string;
  dims: number;
  deps: DepsServicio;
};

export type EstadoServicio = {
  activo: boolean;
  enCurso: boolean;
  pausadoPorJuego: boolean;
  /** `hibrido` si el último embebido anduvo; `palabras` si no hay embebedor (búsqueda sólo FTS5). Arranca en `palabras`. */
  modo: "hibrido" | "palabras";
  ultimoError: string | null;
  ultimaPasada: number | null;
  motivoGpu: string | null;
  pendientes: Fuente[];
};

export type ServicioMemoria = {
  iniciar(): void;
  detener(): Promise<void>;
  /** Pide una pasada de esa fuente (se encola si ya hay una corriendo). */
  encolar(fuente: Fuente): void;
  /** Pasada de `.md` acotada a un proyecto (la carpeta `<raíz>/<proyecto>`): al cerrar un worker. */
  encolarProyecto(proyecto: string): void;
  /** Resuelve cuando la cola quedó vacía. */
  reposo(): Promise<void>;
  estado(): EstadoServicio;
};

/** Señal interna: la pasada se corta porque hay juego. No es un error: se reintenta. */
class Pausa extends Error {}

/** Lo que `mirarCarpeta` hace por defecto (los tests lo reemplazan). */
const vigilarReal = (dir: string, alEvento: () => void) => mirarCarpeta(dir, () => alEvento(), { donde: "memoria buscable" });

/** Pone las rutas de las fuentes que no son la pedida en una carpeta inexistente: el recolector no lee nada de ellas. */
function cfgDeFuente(cfg: ConfigMemoria, fuente: Fuente, apagado: string): ConfigMemoria {
  const off = { hilosDir: apagado, memoriaDir: apagado, tableroDir: apagado, raices: [] as string[], carpetasExtra: [] as string[] };
  switch (fuente) {
    case "hilo":
      return { ...cfg, ...off, hilosDir: cfg.hilosDir };
    case "memoria":
      return { ...cfg, ...off, memoriaDir: cfg.memoriaDir };
    case "tablero":
      return { ...cfg, ...off, tableroDir: cfg.tableroDir };
    case "doc":
      return { ...cfg, ...off, raices: cfg.raices, carpetasExtra: cfg.carpetasExtra };
  }
}

/** El troceo del pedazo 2, con el hash que usa el recolector. */
const trocear = (texto: string) => trocearMarkdown(texto).map((f) => ({ ...f, frag_sha256: createHash("sha256").update(f.texto).digest("hex") }));

/** 0600 en la base y en sus `-wal`/`-shm` (los que existan). El archivo principal se crea ya con 0600. */
function endurecer(ruta: string): void {
  for (const a of [ruta, `${ruta}-wal`, `${ruta}-shm`]) {
    if (existsSync(a)) chmodSync(a, 0o600);
  }
}

export function crearServicioMemoria(o: OpcionesServicio): ServicioMemoria {
  const { cfg, rutaDb, modeloId, dims, deps } = o;
  const fs = deps.fs ?? fsReal;
  const vigilar = deps.vigilar ?? vigilarReal;
  const escribir = deps.log ?? ((nivel, donde, detalle) => log.escribir(nivel, donde, detalle));
  // Un directorio que no existe: las fuentes apagadas de cada pasada apuntan acá.
  const apagado = path.join(path.dirname(rutaDb), ".apagado");

  let almacen: AlmacenMemoria | null = null;
  let lector: DatabaseSync | null = null;
  /** La creación de los índices que faltan (una vez por servicio; si falla, se sigue sin ellos). */
  let indices: Promise<void> | null = null;
  /** `detener` no espera a un índice a medio crear: SQLite lo termina o lo descarta entero. */
  let soltar = () => {};
  let alDetener = new Promise<void>((ok) => (soltar = ok));
  /** Fuentes que hay que re-embeber desde cero (cambió el modelo al abrir la base). */
  let forzar = new Set<Fuente>();
  let iniciado = false;
  let procesando: Promise<void> | null = null;
  const pendientes = new Set<Fuente>();
  const proyectos = new Set<string>();
  let detenido = false;
  const timers: (() => void)[] = [];
  const debounce = new Map<Fuente, () => void>();
  const vigias: { cerrar(): void }[] = [];
  let reintento: (() => void) | null = null;
  /** Hubo una pasada sin embebedor en esta corrida de la cola: hay vectores pendientes de reintentar. */
  let sinEmbebedor = false;
  const st: Omit<EstadoServicio, "activo" | "enCurso" | "pendientes"> = {
    pausadoPorJuego: false,
    modo: "palabras",
    ultimoError: null,
    ultimaPasada: null,
    motivoGpu: null,
  };

  function poner(ms: number, fn: () => void): () => void {
    const cancelar = deps.reloj.poner(ms, fn);
    timers.push(cancelar);
    return cancelar;
  }

  /** Abre la base una sola vez: archivo 0600 antes de todo, escritor y un lector aparte. */
  function abrirBase(): { almacen: AlmacenMemoria; lector: DatabaseSync } {
    if (almacen && lector) return { almacen, lector };
    mkdirSync(path.dirname(rutaDb), { recursive: true, mode: 0o700 });
    if (!existsSync(rutaDb)) closeSync(openSync(rutaDb, "a", 0o600));
    almacen = AlmacenMemoria.abrir(rutaDb, { modeloId, dims });
    if (almacen.reiniciado) forzar = new Set(FUENTES);
    lector = new DatabaseSync(rutaDb, { readOnly: true });
    endurecer(rutaDb);
    return { almacen, lector };
  }

  /** Lo que el índice guarda de cada documento de esa fuente (para decidir sin leer). */
  function previosDe(l: DatabaseSync, fuente: Fuente): Map<string, Previo> {
    const out = new Map<string, Previo>();
    const docs = l
      .prepare("SELECT clave, ruta, mtime_ms, tamano, sha256 FROM documentos WHERE fuente = ?")
      .all(fuente) as { clave: string; ruta: string; mtime_ms: number; tamano: number; sha256: string }[];
    for (const d of docs) out.set(d.clave, { ...d, fragmentos: [] });
    // Sólo los de esa fuente: traer los de toda la base eran cientos de MB por pasada. El índice `fragmentos_orden` los da sin abrir la tabla.
    const frags = l
      .prepare("SELECT f.doc_clave AS doc_clave, f.frag_sha256 AS frag_sha256 FROM documentos d JOIN fragmentos f ON f.doc_clave = d.clave WHERE d.fuente = ? ORDER BY d.clave, f.orden")
      .all(fuente) as { doc_clave: string; frag_sha256: string }[];
    for (const f of frags) out.get(f.doc_clave)?.fragmentos.push(f.frag_sha256);
    return out;
  }

  /** Claves de documentos de la fuente que tienen al menos un fragmento sin vector. */
  function documentosSinVectores(l: DatabaseSync, fuente: Fuente): string[] {
    const filas = l
      // `CROSS JOIN` fija el orden: primero los fragmentos sin vector (índice parcial `fragmentos_sin_vector`), que son pocos o ninguno.
      .prepare("SELECT DISTINCT d.clave AS clave FROM fragmentos f CROSS JOIN documentos d ON d.clave = f.doc_clave WHERE f.embedding IS NULL AND d.fuente = ?")
      .all(fuente) as { clave: string }[];
    return filas.map((f) => f.clave);
  }

  /** Completa sólo los vectores NULL de un documento (por `orden`): no toca textos, ids ni metadatos. */
  function fijarVectores(clave: string, vectores: (Float32Array | null)[]): void {
    const w = new DatabaseSync(rutaDb);
    try {
      w.exec("BEGIN");
      const upd = w.prepare("UPDATE fragmentos SET embedding = ? WHERE doc_clave = ? AND orden = ? AND embedding IS NULL");
      vectores.forEach((v, orden) => {
        if (v) upd.run(codificarVector(v, dims), clave, orden);
      });
      w.exec("COMMIT");
    } catch (e) {
      w.exec("ROLLBACK");
      throw e;
    } finally {
      w.close();
    }
    endurecer(rutaDb);
  }

  /** Vectores ya guardados de un documento, por hash de fragmento (los NULL no cuentan). */
  function vectoresDe(l: DatabaseSync, clave: string): Map<string, Float32Array> {
    const out = new Map<string, Float32Array>();
    const filas = l
      .prepare("SELECT frag_sha256, embedding FROM fragmentos WHERE doc_clave = ? AND embedding IS NOT NULL")
      .all(clave) as { frag_sha256: string; embedding: Uint8Array }[];
    for (const f of filas) out.set(f.frag_sha256, decodificarVector(f.embedding));
    return out;
  }

  async function juegoActivo(): Promise<boolean> {
    const j = await deps.juego();
    st.pausadoPorJuego = j !== "no";
    return st.pausadoPorJuego;
  }

  /** Una pasada de una fuente (o de un proyecto, en `doc`). Commit por documento; lanza `Pausa` si hay juego y error si el embedder falla. */
  async function pasar(fuente: Fuente, proyecto?: string): Promise<void> {
    if (await juegoActivo()) throw new Pausa("juego");
    const { almacen: almc, lector: l } = abrirBase();
    // Antes de escribir nada: mientras se crea un índice la base no admite otra escritura.
    await Promise.race([(indices ??= crearIndices(rutaDb).catch((e) => escribir("aviso", "memoria índices", e instanceof Error ? e.message : String(e)))), alDetener]);
    if (detenido) throw new Pausa("detenido");
    let cfgF = cfgDeFuente(cfg, fuente, apagado);
    let reales = previosDe(l, fuente);
    let disco = fs;
    if (proyecto !== undefined) {
      // De cada raíz sólo se mira la carpeta del proyecto, y sólo lo indexado ahí puede borrarse.
      cfgF = { ...cfgF, carpetasExtra: [] };
      const dirs = cfgF.raices.map((r) => path.join(r, proyecto) + path.sep);
      reales = new Map([...reales].filter(([, p]) => dirs.some((d) => p.ruta.startsWith(d))));
      disco = { ...fs, listar: (d) => (cfgF.raices.includes(d) ? (fs.listar(d)?.filter((n) => n === proyecto) ?? null) : fs.listar(d)) };
    }
    // Documentos guardados sin ningún vector (se indexaron sin embebedor): se releen para que el embebido de hoy los complete.
    const sinVectores = new Set(documentosSinVectores(l, fuente).filter((c) => reales.has(c)));
    const previos = forzar.has(fuente) ? new Map<string, Previo>() : new Map([...reales].filter(([c]) => !sinVectores.has(c)));
    const plan: Plan = recolectar(cfgF, previos, { fs: disco, trocear });

    // Documentos a escribir: los nuevos y los cuyo contenido cambió. Los vectores que ya existen se reusan por hash de fragmento.
    const trabajo = [...plan.nuevos, ...plan.cambiados];
    const vecs = trabajo.map((d) => {
      const viejos = vectoresDe(l, d.clave);
      return d.fragmentos.map((f) => viejos.get(f.frag_sha256) ?? null);
    });
    let restantes = vecs.reduce((n, v) => n + v.filter((x) => x === null).length, 0);
    // Sin embebedor (`sin-servidor`) la pasada no falla: guarda el texto con vector NULL y sigue. Modo `palabras` (FTS5 solo).
    let sinSrv = false;
    let embebio = false;

    for (let i = 0; i < trabajo.length; i++) {
      // Que el motor atienda lo demás entre documento y documento: sin nada que embeber, nada de acá suelta el bucle.
      await new Promise((ok) => setImmediate(ok));
      if (detenido) throw new Pausa("detenido");
      const d = trabajo[i];
      const sinVec = d.fragmentos.map((_, j) => j).filter((j) => vecs[i][j] === null);
      for (let k = 0; k < sinVec.length && !sinSrv; k += TANDA) {
        const tanda = sinVec.slice(k, k + TANDA);
        const g = await deps.gpu(restantes);
        st.motivoGpu = g.motivo;
        if (await juegoActivo()) throw new Pausa("juego");
        const r = await deps.embeber(tanda.map((j) => d.fragmentos[j].texto));
        if (!r.ok && r.motivo === "sin-servidor") {
          sinSrv = true;
          break;
        }
        if (!r.ok) throw new Error(`embeber: ${r.motivo}`);
        embebio = true;
        if ((r.recortados ?? 0) > 0) escribir("aviso", `memoria ${fuente}`, `${r.recortados} fragmento(s) recortados al contexto del embebedor`);
        tanda.forEach((j, n) => (vecs[i][j] = new Float32Array(r.vectores[n])));
        restantes -= tanda.length;
      }
      // Un documento que ya estaba (sólo le faltan vectores): se completan los NULL en su sitio, sin reescribir textos ni ids.
      const soloVectores = sinVectores.has(d.clave) && reales.get(d.clave)?.sha256 === d.sha256;
      if (soloVectores) {
        if (vecs[i].some((v) => v === null)) continue;
        fijarVectores(d.clave, vecs[i]);
        continue;
      }
      const fragmentos: FragmentoEntrada[] = d.fragmentos.map((f, j) => ({
        encabezado: f.encabezado,
        linea_inicio: f.linea_inicio,
        linea_fin: f.linea_fin,
        texto: f.texto,
        frag_sha256: f.frag_sha256,
        vector: vecs[i][j],
      }));
      const entrada: DocumentoEntrada = {
        clave: d.clave,
        fuente: d.fuente,
        ruta: d.ruta,
        proyecto: d.proyecto,
        titulo: d.titulo,
        mtime_ms: d.mtime_ms,
        tamano: d.tamano,
        sha256: d.sha256,
        fragmentos,
      };
      almc.guardarDocumento(entrada);
      endurecer(rutaDb);
    }

    // Lo que estaba en el índice de esta fuente y ya no está en disco se borra.
    const vistos = new Set([...plan.nuevos, ...plan.cambiados].map((d) => d.clave).concat(plan.intactos));
    for (const clave of reales.keys()) if (!vistos.has(clave)) almc.borrarDocumento(clave);

    if (proyecto === undefined) forzar.delete(fuente);
    st.ultimoError = null;
    st.ultimaPasada = deps.reloj.ahora();
    almc.marcarBarrida(st.ultimaPasada);
    if (sinSrv) st.modo = "palabras";
    else if (embebio) st.modo = "hibrido";
    if (sinSrv) sinEmbebedor = true;
  }

  function programarReintento(ms: number, todas = false) {
    reintento?.();
    if (detenido) return;
    reintento = poner(ms, () => {
      reintento = null;
      if (todas) for (const f of FUENTES) pendientes.add(f);
      procesar();
    });
  }

  /** Cola única: una pasada a la vez, en orden de llegada. Un juego o un error corta la cola y programa el reintento. */
  function procesar(): Promise<void> {
    if (procesando) return procesando;
    procesando = (async () => {
      sinEmbebedor = false;
      while (!detenido && (pendientes.size > 0 || proyectos.size > 0)) {
        // La barrida entera de .md ya cubre cualquier proyecto; y con la base recién reiniciada hay que pasar todo.
        if (pendientes.has("doc")) proyectos.clear();
        const proyecto = pendientes.size > 0 ? undefined : (proyectos.values().next().value as string);
        const fuente = proyecto === undefined ? (pendientes.values().next().value as Fuente) : "doc";
        if (proyecto === undefined) pendientes.delete(fuente);
        else proyectos.delete(proyecto);
        try {
          await pasar(fuente, forzar.has("doc") ? undefined : proyecto);
        } catch (e) {
          if (proyecto === undefined) pendientes.add(fuente);
          else proyectos.add(proyecto);
          if (e instanceof Pausa) {
            programarReintento(REINTENTO_JUEGO_MS);
          } else {
            st.ultimoError = e instanceof Error ? e.message : String(e);
            escribir("aviso", `memoria ${fuente}`, st.ultimoError);
            programarReintento(REINTENTO_ERROR_MS);
          }
          return;
        }
      }
      if (sinEmbebedor && !detenido) programarReintento(REINTENTO_SIN_EMBEBEDOR_MS, true);
    })().finally(() => {
      procesando = null;
    });
    return procesando;
  }

  function alCambiar(fuente: Fuente) {
    debounce.get(fuente)?.();
    debounce.set(
      fuente,
      poner(DEBOUNCE_MS, () => {
        debounce.delete(fuente);
        encolar(fuente);
      }),
    );
  }

  function encolar(fuente: Fuente): void {
    if (!cfg.activada) return;
    pendientes.add(fuente);
    void procesar();
  }

  function programarPeriodica() {
    poner(BARRIDA_MD_MS, () => {
      if (!iniciado) return;
      // Sin juego, la barrida de .md corre; con juego se omite hasta la próxima vuelta.
      void deps.juego().then((j) => {
        if (iniciado && j === "no") encolar("doc");
        if (iniciado) programarPeriodica();
      });
    });
  }

  return {
    iniciar() {
      if (!cfg.activada || iniciado) return;
      iniciado = true;
      detenido = false;
      alDetener = new Promise<void>((ok) => (soltar = ok));
      const vigiadas: [string, Fuente][] = [
        [cfg.hilosDir, "hilo"],
        [cfg.memoriaDir, "memoria"],
        [cfg.tableroDir, "tablero"],
      ];
      for (const [dir, fuente] of vigiadas) {
        const v = vigilar(dir, () => alCambiar(fuente));
        if (v) vigias.push(v);
      }
      poner(PRIMERA_BARRIDA_MS, () => {
        for (const f of FUENTES) encolar(f);
      });
      programarPeriodica();
    },

    encolarProyecto(proyecto: string) {
      // Sólo un nombre de carpeta: nada de rutas.
      if (!cfg.activada || detenido || !proyecto || proyecto.startsWith(".") || /[\\/]/.test(proyecto)) return;
      proyectos.add(proyecto);
      void procesar();
    },

    async detener() {
      iniciado = false;
      detenido = true;
      soltar();
      for (const c of timers) c();
      timers.length = 0;
      for (const v of vigias.splice(0)) v.cerrar();
      await reposoFn();
      lector?.close();
      lector = null;
      almacen?.cerrar();
      almacen = null;
    },

    encolar,

    reposo: () => reposoFn(),

    estado(): EstadoServicio {
      return {
        activo: iniciado,
        enCurso: procesando !== null,
        pausadoPorJuego: st.pausadoPorJuego,
        modo: st.modo,
        ultimoError: st.ultimoError,
        ultimaPasada: st.ultimaPasada,
        motivoGpu: st.motivoGpu,
        pendientes: [...pendientes],
      };
    },
  };

  async function reposoFn(): Promise<void> {
    while (procesando) await procesando;
  }
}
