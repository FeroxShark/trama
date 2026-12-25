// La caché de `pa --hilos` (`$STATE/hilos-cache.json`): lo que se sacó del transcript de cada corrida terminada, que no cambia y es lo caro
// de la lista. La llave son la ruta, el tamaño y la fecha de cada archivo leído; si algo de eso cambió, se relee. Es descartable: si falta, está
// rota o es de otra versión se ignora y se rehace, y si no se puede escribir la lista sale igual. Se poda sola: sólo queda lo que la última
// lista mostró. Sin lock: la escritura es atómica, y de dos `pa --hilos` a la vez queda entera la de uno.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { escribirAtomicoSync } from "../base/archivo.ts";

/** Subirla SIEMPRE que cambie lo que se guarda o cómo se lo saca del transcript (`leerDeTranscript`, `delgado`, `cacheCreada`, `pedidoDeMensaje`). */
export const VERSION_CACHE = 1;

/** Lo que la lista usa de un transcript. */
export interface DeTranscript {
  /** La última escritura de caché con TTL conocido y la última hora en que se la usó. */
  cache: { desde: number; ttl: number } | null;
  /** Modelo y carpeta del último mensaje del asistente. */
  modelo: string | null;
  cwd: string;
  /** El principio del primer mensaje del usuario: la tarea, si `pa` no la anotó. */
  tarea: string | null;
}

interface Entrada {
  /** La firma de los archivos leídos. */
  k: string;
  d: DeTranscript;
}

/** Ruta, tamaño y fecha de los que están; null si alguno no se puede mirar (entonces no se usa la caché). */
export function firmaDe(rutas: string[]): string | null {
  try {
    return JSON.stringify(
      rutas.flatMap((r) => {
        const s = statSync(r, { throwIfNoEntry: false });
        return s ? [[r, s.size, s.mtimeMs]] : [];
      }),
    );
  } catch {
    return null;
  }
}

const textoONull = (v: unknown) => v === null || typeof v === "string";

function esEntrada(x: unknown): x is Entrada {
  const e = x as Entrada | null;
  const d = e?.d;
  if (!e || typeof e.k !== "string" || !d || typeof d !== "object") return false;
  const c = d.cache;
  if (c !== null && !(typeof c === "object" && typeof c.desde === "number" && typeof c.ttl === "number")) return false;
  return textoONull(d.modelo) && typeof d.cwd === "string" && textoONull(d.tarea);
}

export class CacheHilos {
  private readonly archivo: string;
  private readonly leidas = new Map<string, Entrada>();
  private readonly quedan = new Map<string, Entrada>();
  private nuevas = false;

  constructor(state: string) {
    this.archivo = path.join(state, "hilos-cache.json");
    try {
      const j = JSON.parse(readFileSync(this.archivo, "utf8")) as { version?: unknown; corridas?: unknown } | null;
      if (j?.version !== VERSION_CACHE || !j.corridas || typeof j.corridas !== "object") return;
      for (const [k, v] of Object.entries(j.corridas)) if (esEntrada(v)) this.leidas.set(k, v);
    } catch {
      /* no está o está rota: se rehace */
    }
  }

  /** Lo guardado de esa corrida, si sus archivos son los mismos. */
  pedir(corrida: string, firma: string): DeTranscript | null {
    const e = this.leidas.get(corrida);
    if (!e || e.k !== firma) return null;
    this.quedan.set(corrida, e);
    return e.d;
  }

  poner(corrida: string, firma: string, d: DeTranscript): void {
    this.quedan.set(corrida, { k: firma, d });
    this.nuevas = true;
  }

  /** Escribe sólo si cambió algo: una lista igual a la anterior no toca el disco. */
  guardar(): void {
    if (!this.nuevas && this.quedan.size === this.leidas.size) return;
    try {
      escribirAtomicoSync(this.archivo, JSON.stringify({ version: VERSION_CACHE, corridas: Object.fromEntries(this.quedan) }) + "\n", { maxMs: 200 });
    } catch {
      /* sin permiso o sin disco: la próxima lista vuelve a leer */
    }
  }
}
