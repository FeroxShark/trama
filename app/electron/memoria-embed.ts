// Cliente de embeddings de la memoria buscable (memoria-buscable.md §1). Habla HTTP con un servidor que ya esté corriendo
// (`/v1/embeddings` de llama-server o `/api/embed` de Ollama, este último sólo si el modelo ya está bajado) o levanta
// `llama-server --embedding` en CPU bajo demanda. Nunca lanza `ollama` (en Windows ni siquiera lo sondea: sólo el puerto
// de la config). Apaga lo que lanzó tras `inactividadMs` sin pedidos. Todo lo externo (HTTP, procesos, archivos, reloj)
// entra por `DepsEmbed`: los tests lo reemplazan y no lanzan nada real. Pedazo 4: todavía no lo usa nadie.
import { spawn } from "node:child_process";
import { access } from "node:fs/promises";
import { paraLanzar } from "./binario.ts";

/** El Matryoshka de EmbeddingGemma: 512 dimensiones (de 768). */
export const DIMS_DEFECTO = 512;
const PUERTO_LOCAL_DEFECTO = 8091;
/** Plazo sin pedidos antes de apagar lo lanzado. `memoria.json` → `apagarTrasMin` (1 a 30 min) lo cambia. */
export const INACTIVIDAD_DEFECTO_MS = 2 * 60_000;
const SONDEO_MS = 1500;
const ESPERA_ARRANQUE_INTENTOS = 60;
const ESPERA_ARRANQUE_CADA_MS = 500;
const PEDIDO_MS = 60_000;
/** Contexto del servidor (`-c`). El lote físico (`-ub`) va igual a `-b` y al contexto: así un fragmento largo no lo rechaza. */
export const CONTEXTO_TOKENS = 2048;
/** Tope de caracteres por entrada: con ~1 carácter por token como peor caso, nunca pasa del contexto. Lo que pasa se recorta y se cuenta. */
export const MAX_CARACTERES = CONTEXTO_TOKENS;

export type OpcionesEmbed = {
  /** Servidor ya corriendo (`http://127.0.0.1:8080`). Vacío: sólo se prueba Ollama en Linux y, si hay binario, se lanza uno. */
  url: string;
  /** Id del modelo (`embeddinggemma`). */
  modelo: string;
  /** Dimensiones que se guardan (recorte Matryoshka + normalización L2). */
  dims?: number;
  /** `llama-server` (en el PATH de Linux o ruta absoluta en Windows). Vacío: no se lanza nada. */
  binario: string;
  /** El `.gguf` del modelo. Sin archivo no se lanza. */
  archivoModelo: string;
  puertoLocal?: number;
  /** Hilos de CPU: 4 en la PC, 2 en la laptop. */
  hilos?: number;
  inactividadMs?: number;
};

export type DepsEmbed = {
  plataforma: string;
  /** POST JSON si `cuerpo` no es null, GET si es null. Devuelve el JSON o `null` (error, no 2xx, o timeout). */
  http: (url: string, cuerpo: unknown | null, ms: number) => Promise<unknown | null>;
  /** Lanza un proceso que sigue corriendo; `alSalir` se llama si se cae solo. */
  lanzar: (cmd: string, args: string[], alSalir: () => void) => { matar: () => void };
  existe: (ruta: string) => Promise<boolean>;
  dormir: (ms: number) => Promise<void>;
  temporizador: { poner: (ms: number, fn: () => void) => () => void };
};

export type ResultadoEmbed =
  | { ok: true; vectores: number[][]; origen: "openai" | "ollama" | "lanzado" | "vacio"; recortados?: number }
  | { ok: false; motivo: "sin-servidor" | "fallo" | "respuesta-rara" };

/** Recorta a `dims` y normaliza L2, así el coseno después es un producto punto. Si el modelo da menos dims, se usa lo que hay. */
export function normalizar(v: number[], dims: number): number[] {
  const corte = v.slice(0, dims);
  const norma = Math.sqrt(corte.reduce((s, x) => s + x * x, 0)) || 1;
  return corte.map((x) => x / norma);
}

type Destino = { base: string; formato: "openai" | "ollama"; origen: "openai" | "ollama" | "lanzado" };

/** Lo que devuelve cada servidor → vectores crudos, o `null` si no tiene la forma esperada. */
function extraer(r: unknown, formato: "openai" | "ollama", n: number): number[][] | null {
  let filas: unknown[] | null = null;
  if (formato === "openai") {
    const data = (r as { data?: { index?: number; embedding?: unknown }[] } | null)?.data;
    if (Array.isArray(data)) filas = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((x) => x.embedding);
  } else {
    const embs = (r as { embeddings?: unknown } | null)?.embeddings;
    if (Array.isArray(embs)) filas = embs;
  }
  if (!filas || filas.length !== n) return null;
  const out: number[][] = [];
  for (const f of filas) {
    if (!Array.isArray(f) || f.length === 0 || !f.every((x) => typeof x === "number" && Number.isFinite(x))) return null;
    out.push(f as number[]);
  }
  return out;
}

/** ¿Este `/api/tags` de Ollama tiene el modelo pedido (`nombre` o `nombre:tag`)? */
function tieneModelo(tags: unknown, modelo: string): boolean {
  const modelos = (tags as { models?: { name?: unknown }[] } | null)?.models;
  return Array.isArray(modelos) && modelos.some((m) => typeof m?.name === "string" && (m.name === modelo || m.name.startsWith(`${modelo}:`)));
}

export function crearClienteEmbed(op: OpcionesEmbed, d: DepsEmbed) {
  const dims = op.dims ?? DIMS_DEFECTO;
  const puertoLocal = op.puertoLocal ?? PUERTO_LOCAL_DEFECTO;
  const inactividadMs = op.inactividadMs ?? INACTIVIDAD_DEFECTO_MS;
  let destino: Destino | null = null;
  let proceso: { matar: () => void } | null = null;
  let arranque: Promise<Destino | null> | null = null;
  let cancelarApagado: (() => void) | null = null;

  /** Se apaga sólo lo que lanzamos nosotros; un Ollama externo lo maneja su `keep_alive`. */
  function apagar(): void {
    cancelarApagado?.();
    cancelarApagado = null;
    proceso?.matar();
    proceso = null;
    destino = null;
  }

  function programarApagado(): void {
    if (!proceso) return;
    cancelarApagado?.();
    cancelarApagado = d.temporizador.poner(inactividadMs, apagar);
  }

  /** Servidores que ya estaban arriba. Linux prueba también Ollama en 11434 (sólo lectura de `/api/tags`). Windows: sólo la URL de la config. */
  async function buscarExterno(): Promise<Destino | null> {
    const candidatos = [op.url, ...(d.plataforma === "linux" ? ["http://127.0.0.1:11434"] : [])].filter((u) => u);
    for (const base of candidatos) {
      if (tieneModelo(await d.http(`${base}/api/tags`, null, SONDEO_MS), op.modelo)) return { base, formato: "ollama", origen: "ollama" };
      if (base === op.url && (await d.http(`${base}/health`, null, SONDEO_MS))) return { base, formato: "openai", origen: "openai" };
    }
    return null;
  }

  /** Lanza llama-server en CPU (en `trama-workers.slice` en Linux) y espera a que conteste `/health`. */
  async function lanzarLocal(): Promise<Destino | null> {
    if (!op.binario || !op.archivoModelo) return null;
    if (!(await d.existe(op.archivoModelo))) return null;
    if (d.plataforma !== "linux" && !(await d.existe(op.binario))) return null;
    const base = `http://127.0.0.1:${puertoLocal}`;
    const argsLlama = ["--embedding", "-m", op.archivoModelo, "--host", "127.0.0.1", "--port", String(puertoLocal), "-c", String(CONTEXTO_TOKENS), "-b", String(CONTEXTO_TOKENS), "-ub", String(CONTEXTO_TOKENS), "-ngl", "0", "-dev", "none", "--threads", String(op.hilos ?? 4)];
    // Linux: el cgroup de los workers (con su tope de CPU). Windows: el binario directo (paraLanzar en el lanzador real).
    const [cmd, args] = d.plataforma === "linux" ? ["systemd-run", ["--user", "--scope", "--quiet", "--slice=trama-workers.slice", op.binario, ...argsLlama]] : [op.binario, argsLlama];
    // Si se cae solo, se olvida el destino (el próximo pedido lo vuelve a lanzar).
    const p: { matar: () => void } = d.lanzar(cmd, args, () => {
      if (proceso === p) {
        cancelarApagado?.();
        cancelarApagado = null;
        proceso = null;
        destino = null;
      }
    });
    proceso = p;
    for (let i = 0; i < ESPERA_ARRANQUE_INTENTOS; i++) {
      if (await d.http(`${base}/health`, null, SONDEO_MS)) return { base, formato: "openai", origen: "lanzado" };
      await d.dormir(ESPERA_ARRANQUE_CADA_MS);
    }
    apagar();
    return null;
  }

  async function asegurar(): Promise<Destino | null> {
    if (destino) return destino;
    if (!arranque) {
      arranque = (async () => (await buscarExterno()) ?? (await lanzarLocal()))().finally(() => {
        arranque = null;
      });
    }
    destino = await arranque;
    return destino;
  }

  async function embeber(textos: string[], prefijo = ""): Promise<ResultadoEmbed> {
    if (textos.length === 0) return { ok: true, vectores: [], origen: "vacio" };
    const dest = await asegurar();
    if (!dest) return { ok: false, motivo: "sin-servidor" };
    // Una entrada que aun así pasa del tope se recorta (sin perder el resto del lote) y se cuenta.
    let recortados = 0;
    const entradas = textos.map((t) => {
      const e = prefijo + t;
      if (e.length <= MAX_CARACTERES) return e;
      recortados++;
      return e.slice(0, MAX_CARACTERES);
    });
    const pedido =
      dest.formato === "ollama"
        ? { url: `${dest.base}/api/embed`, cuerpo: { model: op.modelo, input: entradas, options: { num_gpu: 0 }, keep_alive: "2m" } }
        : { url: `${dest.base}/v1/embeddings`, cuerpo: { model: op.modelo, input: entradas } };
    const r = await d.http(pedido.url, pedido.cuerpo, PEDIDO_MS);
    programarApagado();
    if (r === null) return { ok: false, motivo: "fallo" };
    const crudos = extraer(r, dest.formato, textos.length);
    if (!crudos) return { ok: false, motivo: "respuesta-rara" };
    return { ok: true, vectores: crudos.map((v) => normalizar(v, dims)), origen: dest.origen, ...(recortados > 0 ? { recortados } : {}) };
  }

  return {
    embeber,
    /** Apaga lo lanzado y olvida el destino. */
    cerrar: async () => apagar(),
    /** Para la UI: si hay un servidor conocido ahora. */
    estado: () => (destino ? destino.origen : "apagado"),
  };
}

/** Las dependencias reales (HTTP con `fetch`, procesos con `spawn` + `windowsHide`). Los tests no las usan. */
export function depsEmbedDeVerdad(): DepsEmbed {
  return {
    plataforma: process.platform,
    http: async (url, cuerpo, ms) => {
      try {
        const r = await fetch(url, {
          method: cuerpo === null ? "GET" : "POST",
          headers: cuerpo === null ? undefined : { "content-type": "application/json" },
          body: cuerpo === null ? undefined : JSON.stringify(cuerpo),
          signal: AbortSignal.timeout(ms),
        });
        return r.ok ? await r.json() : null;
      } catch {
        return null;
      }
    },
    lanzar: (cmd, args, alSalir) => {
      const l = paraLanzar(cmd, args, process.env);
      const hijo = spawn(l.file, l.args, { windowsHide: true, windowsVerbatimArguments: l.verbatim, stdio: "ignore" });
      hijo.on("exit", alSalir);
      return { matar: () => hijo.kill() };
    },
    existe: (ruta) => access(ruta).then(() => true, () => false),
    dormir: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    temporizador: {
      poner: (ms, fn) => {
        const t = setTimeout(fn, ms);
        return () => clearTimeout(t);
      },
    },
  };
}
