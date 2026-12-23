// Recolector incremental de la memoria buscable (pedazo 3): junta `.hilo`, notas del líder, tablero y `.md` de proyectos, y dice qué
// cambió desde el índice anterior. Detección en dos niveles: `mtime`+`tamano` por archivo (si no cambiaron no se leen); si cambiaron,
// `sha256` por documento y hash por fragmento, así sólo se re-embebe lo nuevo o editado y se purga lo que ya no existe.
// Sólo calcula el plan: escribir en SQLite es del almacén (pedazo 1). El filtro de seguridad completo (barrera de señuelos, redacción de
// secretos) es del pedazo 2; acá sólo se usa `esArchivoSecreto` por nombre. El troceo por defecto es mínimo (encabezados `##`/`###`) y
// el pedazo 2 lo reemplaza por `memoria-troceo.ts` pasando `trocear`. Sin Electron: `fs` y `trocear` se inyectan en los tests.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { esArchivoSecreto } from "./cli/pa/motores/privacidad.ts";
import type { ConfigMemoria } from "./memoria-config.ts";

export type Fuente = "hilo" | "memoria" | "tablero" | "doc";

export type Fragmento = {
  orden: number;
  encabezado: string;
  linea_inicio: number;
  linea_fin: number;
  texto: string;
  frag_sha256: string;
};

export type Documento = {
  clave: string;
  fuente: Fuente;
  ruta: string;
  proyecto: string;
  titulo: string;
  mtime_ms: number;
  tamano: number;
  sha256: string;
  fragmentos: Fragmento[];
};

/** Lo que el índice guardó de un documento: basta para decidir sin volver a leer. */
export type Previo = {
  clave: string;
  ruta: string;
  mtime_ms: number;
  tamano: number;
  sha256: string;
  /** Hashes de sus fragmentos. */
  fragmentos: string[];
};

export type Plan = {
  /** Documentos que no estaban en el índice. */
  nuevos: Documento[];
  /** Documentos con contenido nuevo, o sólo con `mtime`/tamaño nuevo (en ese caso `embeber` queda vacío). */
  cambiados: Documento[];
  /** Claves de documentos que no cambiaron (ni se leyeron o se leyeron sin diferencias de texto). */
  intactos: string[];
  /** Claves que ya no existen: el almacén las borra con sus fragmentos. */
  borrados: string[];
  /** Fragmentos nuevos o editados, con su clave de documento. */
  embeber: (Fragmento & { clave: string })[];
  /** Hashes de fragmentos que ya no existen en su documento. */
  huerfanos: { clave: string; frag_sha256: string }[];
  /** Cuántos archivos se leyeron (los que tuvieron `mtime`/tamaño distinto). */
  leidos: number;
};

/** Operaciones de disco que usa el recolector. `stat` es `lstat`: un enlace simbólico no se sigue. */
export type Fs = {
  listar(dir: string): string[] | null;
  stat(ruta: string): { tipo: "archivo" | "carpeta" | "enlace" | "otro"; mtime_ms: number; tamano: number } | null;
  leer(ruta: string): string | null;
};

export const fsReal: Fs = {
  listar(dir) {
    try {
      return readdirSync(dir);
    } catch {
      return null;
    }
  },
  stat(ruta) {
    try {
      const s = lstatSync(ruta);
      const tipo = s.isSymbolicLink() ? "enlace" : s.isDirectory() ? "carpeta" : s.isFile() ? "archivo" : "otro";
      return { tipo, mtime_ms: Math.floor(s.mtimeMs), tamano: s.size };
    } catch {
      return null;
    }
  },
  leer(ruta) {
    try {
      return readFileSync(ruta, "utf8");
    } catch {
      return null;
    }
  },
};

const TOPE_BYTES = 2 * 1024 * 1024;
const PROFUNDIDAD_MAX = 8;
/** Carpetas que nunca se recorren (el índice no entra a dependencias ni a generados). */
const CARPETAS_IGNORADAS = new Set([".git", "node_modules", ".venv", "venv", "target", "dist", "build", ".next", "coverage", "__pycache__", "entregas", "worktrees", ".secretos"]);

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

/** Troceo mínimo: una sección por encabezado `##`/`###` (lo que haya antes del primero es un fragmento sin encabezado). */
export function trocearMinimo(texto: string): Omit<Fragmento, "orden">[] {
  const lineas = texto.split("\n");
  const salida: Omit<Fragmento, "orden">[] = [];
  let enc = "";
  let ini = 1;
  let cuerpo: string[] = [];
  const cerrar = (fin: number) => {
    const t = cuerpo.join("\n");
    if (t.trim() !== "") salida.push({ encabezado: enc, linea_inicio: ini, linea_fin: fin, texto: t, frag_sha256: sha(t) });
  };
  lineas.forEach((l, i) => {
    if (/^#{2,3} /.test(l)) {
      cerrar(i);
      enc = l.replace(/^#{2,3} /, "").trim();
      ini = i + 1;
      cuerpo = [l];
    } else cuerpo.push(l);
  });
  cerrar(lineas.length);
  return salida;
}

const conOrden = (fs: Omit<Fragmento, "orden">[]): Fragmento[] => fs.map((f, orden) => ({ orden, ...f }));

function tituloDeMd(texto: string, ruta: string): string {
  const h = texto.split("\n").find((l) => /^# /.test(l));
  return h ? h.slice(2).trim() : path.basename(ruta, path.extname(ruta));
}

/** Archivos candidatos de cada fuente. Sin enlaces ni carpetas ignoradas; los secretos por nombre se descartan antes de abrirlos. */
function archivosDe(cfg: ConfigMemoria, fs: Fs): { ruta: string; fuente: Fuente; proyecto: string }[] {
  const out: { ruta: string; fuente: Fuente; proyecto: string }[] = [];
  const soloArchivos = (dir: string, ext: string, fuente: Fuente) => {
    for (const n of fs.listar(dir) ?? []) {
      const r = path.join(dir, n);
      if (!n.endsWith(ext) || esArchivoSecreto(r)) continue;
      if (fs.stat(r)?.tipo === "archivo") out.push({ ruta: r, fuente, proyecto: "" });
    }
  };
  soloArchivos(cfg.hilosDir, ".hilo", "hilo");
  soloArchivos(cfg.memoriaDir, ".md", "memoria");
  for (const r of [path.join(cfg.tableroDir, "items.jsonl")]) if (fs.stat(r)?.tipo === "archivo") out.push({ ruta: r, fuente: "tablero", proyecto: "" });
  soloArchivos(path.join(cfg.tableroDir, "hecho"), ".jsonl", "tablero");

  const caminar = (raiz: string, dir: string, prof: number) => {
    for (const n of fs.listar(dir) ?? []) {
      if (CARPETAS_IGNORADAS.has(n)) continue;
      const r = path.join(dir, n);
      const s = fs.stat(r);
      if (!s) continue;
      if (s.tipo === "carpeta" && prof < PROFUNDIDAD_MAX) caminar(raiz, r, prof + 1);
      else if (s.tipo === "archivo" && n.endsWith(".md") && !esArchivoSecreto(r)) {
        const rel = path.relative(raiz, r).split(path.sep);
        out.push({ ruta: r, fuente: "doc", proyecto: rel.length > 1 ? rel[0] : "" });
      }
    }
  };
  for (const raiz of [...cfg.raices, ...cfg.carpetasExtra]) caminar(raiz, raiz, 0);
  return out;
}

/** Documentos de un archivo ya leído. Un `.jsonl` del tablero da un documento por línea (`tablero:<id>`). */
function documentosDe(a: { ruta: string; fuente: Fuente; proyecto: string }, texto: string, s: { mtime_ms: number; tamano: number }, trocear: (t: string) => Omit<Fragmento, "orden">[]): Documento[] {
  if (a.fuente === "tablero") {
    const out: Documento[] = [];
    texto.split("\n").forEach((linea, i) => {
      if (!linea.trim()) return;
      let o: Record<string, unknown>;
      try {
        o = JSON.parse(linea);
      } catch {
        return;
      }
      const id = String(o.id ?? `${path.basename(a.ruta)}:${i + 1}`);
      const titulo = String(o.titulo ?? id);
      const cuerpo = ["columna", "proyecto", "titulo", "detalle", "respuesta"].map((k) => String(o[k] ?? "")).filter(Boolean).join("\n");
      out.push({
        clave: `tablero:${id}`,
        fuente: "tablero",
        ruta: a.ruta,
        proyecto: String(o.proyecto ?? ""),
        titulo,
        mtime_ms: s.mtime_ms,
        tamano: s.tamano,
        sha256: sha(linea),
        fragmentos: conOrden([{ encabezado: titulo, linea_inicio: i + 1, linea_fin: i + 1, texto: cuerpo, frag_sha256: sha(cuerpo) }]),
      });
    });
    return out;
  }
  const titulo = a.fuente === "hilo" ? path.basename(a.ruta, ".hilo") : tituloDeMd(texto, a.ruta);
  const frags = a.fuente === "hilo" ? conOrden([{ encabezado: "", linea_inicio: 1, linea_fin: texto.split("\n").length, texto, frag_sha256: sha(texto) }]) : conOrden(trocear(texto));
  return [{ clave: `${a.fuente}:${a.ruta}`, fuente: a.fuente, ruta: a.ruta, proyecto: a.proyecto, titulo, mtime_ms: s.mtime_ms, tamano: s.tamano, sha256: sha(texto), fragmentos: frags }];
}

/** Plan de cambios desde el índice `previos` (clave → lo guardado). No escribe nada. Apagada la memoria, no lee ni un archivo. */
export function recolectar(cfg: ConfigMemoria, previos: Map<string, Previo>, opts: { fs?: Fs; trocear?: (t: string) => Omit<Fragmento, "orden">[] } = {}): Plan {
  const plan: Plan = { nuevos: [], cambiados: [], intactos: [], borrados: [], embeber: [], huerfanos: [], leidos: 0 };
  if (!cfg.activada) return plan;
  const fs = opts.fs ?? fsReal;
  const trocear = opts.trocear ?? trocearMinimo;
  const vistos = new Set<string>();
  // Lo guardado de cada archivo, agrupado una sola vez: buscarlo por archivo era cuadrático.
  const porRuta = new Map<string, Previo[]>();
  for (const p of previos.values()) {
    const lista = porRuta.get(p.ruta);
    if (lista) lista.push(p);
    else porRuta.set(p.ruta, [p]);
  }

  for (const a of archivosDe(cfg, fs)) {
    const s = fs.stat(a.ruta);
    if (!s || s.tipo !== "archivo" || s.tamano > TOPE_BYTES) continue;
    const delArchivo = porRuta.get(a.ruta) ?? [];
    // Sin cambio de mtime ni tamaño en ningún documento del archivo: no se lee.
    if (delArchivo.length > 0 && delArchivo.every((p) => p.mtime_ms === s.mtime_ms && p.tamano === s.tamano)) {
      for (const p of delArchivo) {
        vistos.add(p.clave);
        plan.intactos.push(p.clave);
      }
      continue;
    }
    const texto = fs.leer(a.ruta);
    plan.leidos++;
    // No se pudo leer: se conservan sus documentos (no es un borrado). Binario: se trata como ausente.
    if (texto === null) {
      for (const p of delArchivo) vistos.add(p.clave);
      continue;
    }
    if (texto.slice(0, 4096).includes("\0")) continue;

    for (const d of documentosDe(a, texto, s, trocear)) {
      vistos.add(d.clave);
      const prev = previos.get(d.clave);
      if (!prev) {
        plan.nuevos.push(d);
        plan.embeber.push(...d.fragmentos.map((f) => ({ ...f, clave: d.clave })));
        continue;
      }
      if (prev.sha256 === d.sha256 && prev.mtime_ms === d.mtime_ms && prev.tamano === d.tamano) {
        plan.intactos.push(d.clave);
        continue;
      }
      // Mismo contenido pero otro mtime/tamaño: se actualiza la fila sin re-embeber nada.
      plan.cambiados.push(d);
      const viejos = new Set(prev.fragmentos);
      const nuevos = new Set(d.fragmentos.map((f) => f.frag_sha256));
      for (const f of d.fragmentos) if (!viejos.has(f.frag_sha256)) plan.embeber.push({ ...f, clave: d.clave });
      for (const h of viejos) if (!nuevos.has(h)) plan.huerfanos.push({ clave: d.clave, frag_sha256: h });
    }
  }

  plan.borrados = [...previos.keys()].filter((c) => !vistos.has(c));
  return plan;
}

/** Lo que el índice guarda de un documento para la próxima pasada. */
export function aPrevio(d: Documento): Previo {
  return { clave: d.clave, ruta: d.ruta, mtime_ms: d.mtime_ms, tamano: d.tamano, sha256: d.sha256, fragmentos: d.fragmentos.map((f) => f.frag_sha256) };
}
