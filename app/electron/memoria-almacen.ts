// Almacén de la memoria buscable (pedazo 1): un SQLite por máquina con `node:sqlite` (sin compilación nativa), FTS5 con
// `unicode61 remove_diacritics 2` (así «diseño» encuentra «diseno») y vectores de 512 dims en float16 normalizados (1 KB por
// fragmento). Lo puro del índice vive acá; la fusión híbrida está en memoria-hibrida.ts. No se cablea al motor todavía.
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";

export const ESQUEMA_VERSION = 1;
export const DIMS_DEFECTO = 512;
/** Coseno mínimo para que un fragmento cuente como semántico (memoria-hibrida.ts lo usa). */
export const PISO_COSENO = 0.35;

export type FuenteMemoria = "hilo" | "memoria" | "tablero" | "doc";

export interface FragmentoEntrada {
  encabezado: string;
  linea_inicio: number;
  linea_fin: number;
  texto: string;
  frag_sha256?: string;
  /** Vector sin normalizar o ya normalizado; null/undefined = sin embebido (sólo palabras). */
  vector?: Float32Array | number[] | null;
}

export interface DocumentoEntrada {
  clave: string;
  fuente: FuenteMemoria;
  ruta: string;
  proyecto: string;
  titulo: string;
  mtime_ms: number;
  tamano: number;
  sha256: string;
  fragmentos: FragmentoEntrada[];
}

export interface FiltrosMemoria {
  fuentes?: FuenteMemoria[];
  proyecto?: string;
  /** Sólo documentos con mtime >= desde (epoch ms). */
  desde?: number;
  limite?: number;
}

export interface AciertoFragmento {
  fragmento_id: number;
  clave: string;
  fuente: FuenteMemoria;
  titulo: string;
  ruta: string;
  proyecto: string;
  mtime_ms: number;
  encabezado: string;
  linea_inicio: number;
  linea_fin: number;
  texto: string;
  /** Mayor es mejor. En léxico, -bm25; en vectorial, coseno. */
  puntaje: number;
}

export interface MetaMemoria {
  esquema_version: number;
  modelo_id: string;
  dims: number;
  ultima_barrida: number;
}

const LIMITE_DEFECTO = 40;

/** Pasa a float16 (IEEE 754 binary16), redondeo al más cercano. */
function a16(x: number): number {
  const f = new Float32Array([x]);
  const u = new Uint32Array(f.buffer)[0];
  const signo = (u >>> 16) & 0x8000;
  const exp = (u >>> 23) & 0xff;
  let mant = u & 0x7fffff;
  if (exp === 0xff) return signo | 0x7c00 | (mant ? 0x200 : 0);
  let e = exp - 127 + 15;
  if (e >= 0x1f) return signo | 0x7c00;
  if (e <= 0) {
    if (e < -10) return signo;
    mant |= 0x800000;
    const sh = 14 - e;
    let h = mant >>> sh;
    const resto = mant & ((1 << sh) - 1);
    const medio = 1 << (sh - 1);
    if (resto > medio || (resto === medio && (h & 1))) h++;
    return signo | h;
  }
  let h = (e << 10) | (mant >>> 13);
  const resto = mant & 0x1fff;
  if (resto > 0x1000 || (resto === 0x1000 && (h & 1))) h++;
  return signo | h;
}

/** De float16 a float32. */
function desde16(h: number): number {
  const signo = h & 0x8000 ? -1 : 1;
  const e = (h >>> 10) & 0x1f;
  const m = h & 0x3ff;
  if (e === 0) return signo * m * 2 ** -24;
  if (e === 0x1f) return m ? NaN : signo * Infinity;
  return signo * (1 + m / 1024) * 2 ** (e - 15);
}

/** Normaliza L2 y guarda `dims` valores float16 little-endian: 2 bytes por dimensión. */
export function codificarVector(vector: Float32Array | number[], dims: number): Uint8Array {
  if (vector.length !== dims) throw new Error(`vector de ${vector.length} dims, se esperaban ${dims}`);
  let norma = 0;
  for (const x of vector) norma += x * x;
  norma = Math.sqrt(norma) || 1;
  const out = new Uint8Array(dims * 2);
  const vista = new DataView(out.buffer);
  for (let i = 0; i < dims; i++) vista.setUint16(i * 2, a16(vector[i] / norma), true);
  return out;
}

export function decodificarVector(bytes: Uint8Array): Float32Array {
  const vista = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = desde16(vista.getUint16(i * 2, true));
  return out;
}

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS meta (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS documentos (
  clave TEXT PRIMARY KEY,
  fuente TEXT NOT NULL,
  ruta TEXT NOT NULL,
  proyecto TEXT NOT NULL DEFAULT '',
  titulo TEXT NOT NULL DEFAULT '',
  mtime_ms INTEGER NOT NULL,
  tamano INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  actualizado_en INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS fragmentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doc_clave TEXT NOT NULL REFERENCES documentos(clave) ON DELETE CASCADE,
  orden INTEGER NOT NULL,
  encabezado TEXT NOT NULL DEFAULT '',
  linea_inicio INTEGER NOT NULL,
  linea_fin INTEGER NOT NULL,
  texto TEXT NOT NULL,
  frag_sha256 TEXT NOT NULL DEFAULT '',
  embedding BLOB
);
CREATE INDEX IF NOT EXISTS fragmentos_doc ON fragmentos(doc_clave);
CREATE VIRTUAL TABLE IF NOT EXISTS fragmentos_fts USING fts5(
  titulo, encabezado, texto, tokenize = 'unicode61 remove_diacritics 2'
);
CREATE TRIGGER IF NOT EXISTS frag_ai AFTER INSERT ON fragmentos BEGIN
  INSERT INTO fragmentos_fts(rowid, titulo, encabezado, texto)
  VALUES (new.id, (SELECT titulo FROM documentos WHERE clave = new.doc_clave), new.encabezado, new.texto);
END;
CREATE TRIGGER IF NOT EXISTS frag_au AFTER UPDATE OF encabezado, texto ON fragmentos BEGIN
  UPDATE fragmentos_fts SET encabezado = new.encabezado, texto = new.texto WHERE rowid = new.id;
END;
CREATE TRIGGER IF NOT EXISTS frag_ad AFTER DELETE ON fragmentos BEGIN
  DELETE FROM fragmentos_fts WHERE rowid = old.id;
END;
CREATE TRIGGER IF NOT EXISTS doc_au_titulo AFTER UPDATE OF titulo ON documentos BEGIN
  UPDATE fragmentos_fts SET titulo = new.titulo WHERE rowid IN (SELECT id FROM fragmentos WHERE doc_clave = new.clave);
END;
`;

/**
 * Los índices que no van en el esquema: en una base grande crearlos tarda, y `abrir` es síncrono. `fragmentos_orden` cubre la lectura de
 * los hashes por documento; `fragmentos_sin_vector` (parcial) la búsqueda de lo que falta embeber.
 */
const INDICES: Record<string, string> = {
  fragmentos_orden: "CREATE INDEX IF NOT EXISTS fragmentos_orden ON fragmentos(doc_clave, orden, frag_sha256)",
  fragmentos_sin_vector: "CREATE INDEX IF NOT EXISTS fragmentos_sin_vector ON fragmentos(doc_clave) WHERE embedding IS NULL",
};

/**
 * Crea en otro hilo los índices que falten (la base ya tiene que existir): el motor no se traba. Cada `CREATE INDEX` es una transacción, así
 * que un corte lo deja sin hacer y no toca los datos; los lectores siguen andando (WAL). No escribir en la base hasta que resuelva.
 */
export async function crearIndices(ruta: string): Promise<void> {
  const db = new DatabaseSync(ruta, { readOnly: true });
  const hay = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all() as { name: string }[]).map((f) => f.name));
  db.close();
  const faltan = Object.keys(INDICES).filter((n) => !hay.has(n));
  if (!faltan.length) return;
  const codigo = `
    const { workerData } = require("node:worker_threads");
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(workerData.ruta);
    db.exec("PRAGMA busy_timeout = 30000");
    for (const sql of workerData.sql) db.exec(sql);
    db.close();
  `;
  await new Promise<void>((ok, mal) => {
    const w = new Worker(codigo, { eval: true, workerData: { ruta, sql: faltan.map((n) => INDICES[n]) } });
    w.once("error", mal);
    w.once("exit", (c) => (c === 0 ? ok() : mal(new Error(`crear índices: el hilo salió con ${c}`))));
  });
}

export class AlmacenMemoria {
  /** true si al abrir cambió el modelo o las dimensiones: los vectores viejos se borraron y hay que re-embeber. */
  readonly reiniciado: boolean;
  private readonly db: DatabaseSync;
  private readonly dims: number;

  private constructor(db: DatabaseSync, dims: number, reiniciado: boolean) {
    this.db = db;
    this.dims = dims;
    this.reiniciado = reiniciado;
  }

  static abrir(ruta: string, opciones: { modeloId: string; dims?: number }): AlmacenMemoria {
    const dims = opciones.dims ?? DIMS_DEFECTO;
    const db = new DatabaseSync(ruta);
    // `NORMAL`: con WAL no rompe la base y saca el `fsync` de cada documento, que con el disco ocupado trababa el motor. Un corte de luz pierde
    // a lo sumo lo último, y el índice se rehace solo desde los archivos.
    db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON;");
    db.exec(ESQUEMA);
    const leer = (clave: string) =>
      (db.prepare("SELECT valor FROM meta WHERE clave = ?").get(clave) as { valor: string } | undefined)?.valor;
    const versionGuardada = leer("esquema_version");
    if (versionGuardada === undefined) {
      db.prepare("INSERT INTO meta (clave, valor) VALUES (?, ?), (?, ?), (?, ?), (?, ?)").run(
        "esquema_version", String(ESQUEMA_VERSION), "modelo_id", opciones.modeloId, "dims", String(dims), "ultima_barrida", "0",
      );
      return new AlmacenMemoria(db, dims, false);
    }
    const cambio = leer("modelo_id") !== opciones.modeloId || Number(leer("dims")) !== dims;
    if (cambio) {
      db.exec("BEGIN");
      try {
        db.prepare("UPDATE fragmentos SET embedding = NULL").run();
        db.prepare("UPDATE meta SET valor = ? WHERE clave = 'modelo_id'").run(opciones.modeloId);
        db.prepare("UPDATE meta SET valor = ? WHERE clave = 'dims'").run(String(dims));
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }
    return new AlmacenMemoria(db, dims, cambio);
  }

  /** Sólo lectura, con el modelo y las dims que ya tiene la base: abrirla para buscar nunca borra vectores. */
  static abrirLectura(ruta: string): AlmacenMemoria {
    const db = new DatabaseSync(ruta, { readOnly: true });
    const dims = db.prepare("SELECT valor FROM meta WHERE clave = 'dims'").get() as { valor: string } | undefined;
    return new AlmacenMemoria(db, Number(dims?.valor ?? DIMS_DEFECTO), false);
  }

  /** Cuántos documentos hay por fuente y cuántos fragmentos (con y sin vector). */
  resumen(): { documentos: Partial<Record<FuenteMemoria, number>>; fragmentos: number; sinVector: number } {
    const docs = this.db.prepare("SELECT fuente, COUNT(*) AS n FROM documentos GROUP BY fuente").all() as { fuente: FuenteMemoria; n: number }[];
    const f = this.db.prepare("SELECT COUNT(*) AS n, COUNT(*) - COUNT(embedding) AS sin FROM fragmentos").get() as { n: number; sin: number };
    return { documentos: Object.fromEntries(docs.map((d) => [d.fuente, d.n])), fragmentos: f.n, sinVector: f.sin };
  }

  marcarBarrida(ms: number): void {
    this.db.prepare("UPDATE meta SET valor = ? WHERE clave = 'ultima_barrida'").run(String(Math.floor(ms)));
  }

  meta(): MetaMemoria {
    const filas = this.db.prepare("SELECT clave, valor FROM meta").all() as { clave: string; valor: string }[];
    const m = Object.fromEntries(filas.map((f) => [f.clave, f.valor]));
    return {
      esquema_version: Number(m.esquema_version),
      modelo_id: m.modelo_id,
      dims: Number(m.dims),
      ultima_barrida: Number(m.ultima_barrida),
    };
  }

  documento(clave: string): { clave: string; sha256: string; mtime_ms: number; tamano: number } | undefined {
    return this.db
      .prepare("SELECT clave, sha256, mtime_ms, tamano FROM documentos WHERE clave = ?")
      .get(clave) as { clave: string; sha256: string; mtime_ms: number; tamano: number } | undefined;
  }

  /** Upsert del documento y reemplazo completo de sus fragmentos, en una sola transacción. */
  guardarDocumento(doc: DocumentoEntrada): void {
    const vectores = doc.fragmentos.map((f) =>
      f.vector ? codificarVector(f.vector, this.dims) : null,
    );
    this.db.exec("BEGIN");
    try {
      this.db
        .prepare(
          `INSERT INTO documentos (clave, fuente, ruta, proyecto, titulo, mtime_ms, tamano, sha256, actualizado_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(clave) DO UPDATE SET fuente = excluded.fuente, ruta = excluded.ruta, proyecto = excluded.proyecto,
             titulo = excluded.titulo, mtime_ms = excluded.mtime_ms, tamano = excluded.tamano,
             sha256 = excluded.sha256, actualizado_en = excluded.actualizado_en`,
        )
        .run(doc.clave, doc.fuente, doc.ruta, doc.proyecto, doc.titulo, doc.mtime_ms, doc.tamano, doc.sha256, Date.now());
      this.db.prepare("DELETE FROM fragmentos WHERE doc_clave = ?").run(doc.clave);
      const insertar = this.db.prepare(
        `INSERT INTO fragmentos (doc_clave, orden, encabezado, linea_inicio, linea_fin, texto, frag_sha256, embedding)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      doc.fragmentos.forEach((f, i) => {
        insertar.run(doc.clave, i, f.encabezado, f.linea_inicio, f.linea_fin, f.texto, f.frag_sha256 ?? "", vectores[i]);
      });
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  borrarDocumento(clave: string): void {
    this.db.exec("BEGIN");
    try {
      this.db.prepare("DELETE FROM fragmentos WHERE doc_clave = ?").run(clave);
      this.db.prepare("DELETE FROM documentos WHERE clave = ?").run(clave);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /** BM25 sobre título, encabezado y texto. `modo` `and` exige todos los términos; `or` alcanza con uno. */
  buscarLexico(consulta: string, filtros: FiltrosMemoria = {}, modo: "and" | "or" = "and"): AciertoFragmento[] {
    const match = consultaFts(consulta, modo);
    if (!match) return [];
    const { sql, valores } = filtrosSql(filtros);
    const filas = this.db
      .prepare(
        `SELECT f.id AS fragmento_id, d.clave, d.fuente, d.titulo, d.ruta, d.proyecto, d.mtime_ms,
                f.encabezado, f.linea_inicio, f.linea_fin, f.texto,
                bm25(fragmentos_fts, 5.0, 3.0, 1.0) AS r
         FROM fragmentos_fts
         JOIN fragmentos f ON f.id = fragmentos_fts.rowid
         JOIN documentos d ON d.clave = f.doc_clave
         WHERE fragmentos_fts MATCH ? ${sql}
         ORDER BY r
         LIMIT ?`,
      )
      .all(match, ...valores, filtros.limite ?? LIMITE_DEFECTO) as (Omit<AciertoFragmento, "clave" | "puntaje"> & {
        clave: string;
        r: number;
      })[];
    return filas.map(({ r, ...resto }) => ({ ...resto, puntaje: -r }));
  }

  /** Coseno contra los vectores que cumplen los filtros; sólo cuenta lo >= `piso`. */
  buscarVectorial(vector: Float32Array | number[], filtros: FiltrosMemoria = {}, piso = PISO_COSENO): AciertoFragmento[] {
    const q = codificarVector(vector, this.dims);
    const qv = decodificarVector(q);
    const { sql, valores } = filtrosSql(filtros);
    // Primero sólo id y vector, de a una fila: traer los textos de todo el índice eran cientos de MB en cada búsqueda.
    const filas = this.db
      .prepare(`SELECT f.id AS id, f.embedding AS embedding FROM fragmentos f JOIN documentos d ON d.clave = f.doc_clave WHERE f.embedding IS NOT NULL ${sql}`)
      .iterate(...valores) as Iterable<{ id: number; embedding: Uint8Array }>;
    const mejores: { id: number; puntaje: number }[] = [];
    for (const { id, embedding } of filas) {
      const v = decodificarVector(embedding);
      let dot = 0;
      for (let i = 0; i < this.dims; i++) dot += qv[i] * v[i];
      if (dot >= piso) mejores.push({ id, puntaje: dot });
    }
    mejores.sort((a, b) => b.puntaje - a.puntaje);
    const una = this.db.prepare(
      `SELECT f.id AS fragmento_id, d.clave, d.fuente, d.titulo, d.ruta, d.proyecto, d.mtime_ms,
              f.encabezado, f.linea_inicio, f.linea_fin, f.texto
       FROM fragmentos f JOIN documentos d ON d.clave = f.doc_clave WHERE f.id = ?`,
    );
    return mejores.slice(0, filtros.limite ?? LIMITE_DEFECTO).map(({ id, puntaje }) => ({ ...(una.get(id) as Omit<AciertoFragmento, "puntaje">), puntaje }));
  }

  cerrar(): void {
    this.db.close();
  }
}

/** Términos entre comillas (sin operadores FTS) unidos por AND u OR. Vacío si no hay términos. */
export function consultaFts(consulta: string, modo: "and" | "or" = "and"): string {
  const terminos = consulta
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return terminos.map((t) => `"${t}"`).join(modo === "and" ? " AND " : " OR ");
}

function filtrosSql(f: FiltrosMemoria): { sql: string; valores: (string | number)[] } {
  const partes: string[] = [];
  const valores: (string | number)[] = [];
  if (f.fuentes?.length) {
    partes.push(`d.fuente IN (${f.fuentes.map(() => "?").join(", ")})`);
    valores.push(...f.fuentes);
  }
  if (f.proyecto !== undefined) {
    partes.push("d.proyecto = ?");
    valores.push(f.proyecto);
  }
  if (f.desde !== undefined) {
    partes.push("d.mtime_ms >= ?");
    valores.push(f.desde);
  }
  return { sql: partes.map((p) => `AND ${p}`).join(" "), valores };
}
