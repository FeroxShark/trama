// Enlaces (caches compartidos del worktree: node_modules, .venv, target, .env, transcript) y borrado que no los atraviesa.
//   carpeta: symlink en POSIX; junction en Windows (no pide privilegios; el destino tiene que ser absoluto).
//   archivo: symlink en POSIX; en Windows hardlink si el destino está en el mismo volumen, y si no, copia.
// Ojo en Windows: un hardlink o una copia NO siguen al original si una herramienta lo reescribe con rename (se desacoplan); para
// los `.env` y similares (se leen, no se reescriben) alcanza. Lo nuestro (`escribirAtomico*` de base/archivo.ts) ya escribe en el lugar
// cuando el archivo tiene otros nombres (enlace duro), así que `settings.json` y `CLAUDE.md` siguen juntos; una copia sí se desacopla
// hasta que `asegurarCuenta` la rehace. Ojo también con `realpath` sobre un junction: devuelve el destino.
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, linkSync, lstatSync, readdirSync, readFileSync, realpathSync, rmdirSync, statSync, symlinkSync, unlinkSync, chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { plataformaActual, type Plataforma } from "../../rutas.ts";
import { conReintentoSync, escribirAtomicoSync } from "./archivo.ts";

export type TipoEnlace = "symlink" | "junction" | "hardlink" | "copia";

export type OpcionesEnlace = {
  plat?: Plataforma;
  /** `fs.symlinkSync`, inyectable (los tests miran el tipo que se pide). */
  symlink?: (destino: string, enlace: string, tipo?: "dir" | "file" | "junction") => void;
  link?: (destino: string, enlace: string) => void;
  copiar?: (destino: string, enlace: string) => void;
};

/** `enlace` pasa a apuntar al directorio `destino`. Crea la carpeta de `enlace`. Devuelve qué se usó. Lanza EEXIST si ya hay algo. */
export function enlazarDir(destino: string, enlace: string, o: OpcionesEnlace = {}): TipoEnlace {
  const plat = o.plat ?? plataformaActual();
  const sym = o.symlink ?? ((d, e, t) => symlinkSync(d, e, t));
  mkdirSync(path.dirname(enlace), { recursive: true });
  if (plat === "win32") {
    sym(path.win32.resolve(destino), enlace, "junction");
    return "junction";
  }
  sym(destino, enlace, "dir");
  return "symlink";
}

/** `enlace` pasa a ser el archivo `destino` (symlink, hardlink o copia, según la plataforma). */
export function enlazarArchivo(destino: string, enlace: string, o: OpcionesEnlace = {}): TipoEnlace {
  const plat = o.plat ?? plataformaActual();
  mkdirSync(path.dirname(enlace), { recursive: true });
  if (plat !== "win32") {
    (o.symlink ?? ((d, e, t) => symlinkSync(d, e, t)))(destino, enlace, "file");
    return "symlink";
  }
  try {
    (o.link ?? linkSync)(destino, enlace);
    return "hardlink";
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "EEXIST" || code === "ENOENT") throw e;
    (o.copiar ?? ((d, l) => copyFileSync(d, l)))(destino, enlace); // EXDEV (otro volumen), EPERM (FAT/red)…
    return "copia";
  }
}

/**
 * ¿La carpeta real de `raiz/rel` está dentro de `raiz`? Con un enlace hacia afuera en el medio (`.claude` al del tree principal), lo que
 * se borre o se aparte ahí es el original. Compara las dos rutas ya resueltas (a `raiz` se puede llegar por un enlace); si no resuelven,
 * false.
 */
export function carpetaAdentro(raiz: string, rel: string): boolean {
  try {
    const norma = (p: string) => (plataformaActual() === "win32" ? p.toLowerCase() : p);
    const base = norma(realpathSync(raiz));
    const padre = norma(realpathSync(path.dirname(path.join(raiz, rel))));
    return padre === base || padre.startsWith(base + path.sep);
  } catch {
    return false;
  }
}

// Marcas de los archivos de claves enlazados: en la carpeta de estado del proyecto (nunca en el worktree) queda el inodo y el hash de lo
// que se enlazó o copió, jamás el contenido. Con eso se reconoce una copia vieja aunque el original haya cambiado después.

const sha256 = (x: string | Uint8Array) => createHash("sha256").update(x).digest("hex");

function rutaMarca(estado: string, wt: string, rel: string): string {
  let raiz = path.resolve(wt);
  try {
    raiz = realpathSync(raiz);
  } catch {
    /* no existe: vale la ruta como vino */
  }
  return path.join(estado, "marcas", `${sha256(`${raiz}\0${rel}`).slice(0, 32)}.json`);
}

/** Anota la marca de `wt/rel`, recién enlazado. Nunca tira: sin marca, sólo se lo reconoce comparándolo con el original. */
export function anotarMarca(estado: string, wt: string, rel: string): void {
  try {
    const p = path.join(wt, rel);
    const { ino } = statSync(p);
    escribirAtomicoSync(rutaMarca(estado, wt, rel), `${JSON.stringify({ ino, hash: sha256(readFileSync(p)) })}\n`, { modo: 0o600 });
  } catch {
    /* sin marca */
  }
}

/**
 * ¿`wt/rel` sigue teniendo lo que se enlazó? Decide el hash: un inodo igual con otro contenido es un cambio hecho en el worktree (o un
 * inodo reusado) y no se puede borrar. Una marca que falta o está rota da false.
 */
export function coincideMarca(estado: string, wt: string, rel: string): boolean {
  try {
    const m = JSON.parse(readFileSync(rutaMarca(estado, wt, rel), "utf8")) as { hash?: unknown };
    return m.hash === sha256(readFileSync(path.join(wt, rel)));
  } catch {
    return false;
  }
}

/**
 * Saca `wt/rel` (un archivo común, no un enlace) a la carpeta de estado, 0600, y devuelve dónde quedó. Copia y recién después quita el
 * del worktree: el estado puede estar en otro disco, donde `rename` no anda. Si no puede, tira y el del worktree queda como estaba.
 */
export function apartarArchivo(estado: string, wt: string, rel: string): string {
  const de = path.join(wt, rel);
  const carpeta = path.join(estado, "claves-apartadas");
  mkdirSync(carpeta, { recursive: true, mode: 0o700 });
  const a = path.join(carpeta, `${Date.now()}-${randomBytes(3).toString("hex")}-${path.basename(wt)}-${rel.replace(/[\\/]/g, "_")}.secreto`); // `.secreto`: el candado de secretos lo sigue tapando
  const contenido = readFileSync(de);
  writeFileSync(a, contenido, { mode: 0o600, flag: "wx" });
  if (!readFileSync(a).equals(contenido)) throw new Error("la copia apartada quedó distinta");
  unlinkSync(de);
  return a;
}

const esLink = (p: string) => {
  try {
    return lstatSync(p).isSymbolicLink(); // Node informa los junctions de Windows como symlink
  } catch {
    return false;
  }
};

function soltarLink(p: string) {
  try {
    unlinkSync(p);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return;
    if (code === "EPERM" || code === "EISDIR" || code === "EACCES") rmdirSync(p); // junction/symlink de carpeta en Windows
    else throw e;
  }
}

function borrar(p: string) {
  let st;
  try {
    st = lstatSync(p);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
  if (st.isSymbolicLink()) return soltarLink(p); // se borra el enlace, jamás lo que hay detrás
  if (st.isDirectory()) {
    for (const n of readdirSync(p)) borrar(path.join(p, n));
    try {
      rmdirSync(p);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
      throw e;
    }
    return;
  }
  try {
    unlinkSync(p);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return;
    if (code === "EPERM" || code === "EACCES") {
      chmodSync(p, 0o666); // archivos de sólo lectura (.git/objects) en Windows
      unlinkSync(p);
    } else throw e;
  }
}

/**
 * Borra `ruta` (archivo, carpeta o enlace) recursivamente SIN seguir symlinks ni junctions: un enlace dentro del árbol se quita
 * como enlace y su destino queda intacto (el `rm -r` sin barra final de bash). Reintenta ~2 s ante EBUSY/EPERM/EACCES/ENOTEMPTY
 * (antivirus). Si `ruta` no existe, no hace nada.
 */
export function borrarSinSeguir(ruta: string, o: { maxMs?: number } = {}): void {
  const fin = Date.now() + (o.maxMs ?? 2000);
  for (;;) {
    try {
      conReintentoSync(() => borrar(ruta), Math.max(0, fin - Date.now()));
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "ENOTEMPTY" || Date.now() >= fin) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

export { esLink };
