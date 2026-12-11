// Pedazo 2 de docs/diseno/memoria-buscable.md: barreras antes de abrir un archivo para la memoria buscable.
// Orden: (1) ruta y nombre (señuelos, rutas vigiladas, secretos, extensión, carpetas ignoradas) sin tocar el disco;
// (2) realpath de la carpeta dentro de la raíz y lstat (no sigue enlaces); (3) recién ahí se abre, con O_NOFOLLOW.
// Después redacta secretos del texto. Nada de esto corre todavía: lo llama el servicio indexador (pedazo 5).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { esArchivoSecreto, secretoEn } from "./cli/pa/motores/privacidad.ts";

/** Tope por archivo (2 MiB): arriba se descarta sin leerlo. */
export const TOPE_ARCHIVO = 2 * 1024 * 1024;

const EXTENSIONES = new Set([".md", ".hilo", ".jsonl", ".json"]);
const CARPETAS_IGNORADAS = new Set([".git", "node_modules", ".venv", "venv", "target", "dist", "build", ".next", "coverage", "__pycache__", "entregas"]);
// Rutas bajo el home que nunca se tocan (el vigía de secretos las observa). Relativas al home.
const VIGILADAS_HOME = [
  ".config/senuelos",
  ".ssh",
  ".config/gh",
  ".git-credentials",
  ".claude/.credentials.json",
  ".local/share/keyrings",
  ".mozilla",
  ".config/google-chrome",
  ".config/trama/claves.env",
  "servicios/vaultwarden",
];
// Asignación de credencial con valor largo (`token: abc…`, `password = …`): la línea entera se omite.
const ASIGNA = /(token|secret|secreto|password|passwd|pass|api[_-]?key|apikey|clave)[\w-]*["'`]?\s*[:=]\s*["'`]?[^\s"'`]{16,}/i;
const OMITIDO = "[secreto omitido]";

export type Opciones = {
  /** Carpetas permitidas (allowlist estricta): nada fuera de ellas se toca. */
  raices: string[];
  /** Señuelos: rutas absolutas (la carpeta o archivo y todo lo de adentro) o nombres de archivo sueltos. */
  senuelos?: string[];
  /** Home del usuario (inyectable para tests; por defecto `os.homedir()`). */
  home?: string;
  /** Tope de tamaño en bytes (por defecto `TOPE_ARCHIVO`). */
  tope?: number;
};

export type Veredicto = { ok: true; ruta: string } | { ok: false; motivo: string };
export type Leido = { ok: true; ruta: string; texto: string; redactado: number } | { ok: false; motivo: string };

const dentro = (p: string, carpeta: string) => p === carpeta || p.startsWith(carpeta + path.sep);

/** Por nombre y ruta, sin tocar el disco. "" si pasa. */
function motivoNombre(abs: string, o: Opciones): string {
  const home = o.home ?? os.homedir();
  for (const s of o.senuelos ?? []) {
    if (path.isAbsolute(s) ? dentro(abs, path.resolve(s)) : path.basename(abs) === s) return "señuelo";
  }
  for (const v of VIGILADAS_HOME) if (dentro(abs, path.join(home, v))) return "ruta vigilada";
  const nombre = path.basename(abs);
  // Pasa la ruta completa: el formato `.secretos/` (carpeta) sólo se ve con los segmentos; el nombre suelto no alcanza.
  if (esArchivoSecreto(abs)) return "nombre de secreto";
  if (!EXTENSIONES.has(path.extname(nombre).toLowerCase())) return "extensión no indexable";
  const partes = abs.split(path.sep);
  if (partes.some((p) => CARPETAS_IGNORADAS.has(p))) return "carpeta ignorada";
  for (let i = 1; i < partes.length; i++) if (partes[i] === "worktrees" && partes[i - 1] === "pa") return "worktree de pa";
  return "";
}

/** ¿Se puede indexar esta ruta? No abre el archivo: sólo mira nombres, carpetas reales y `lstat`. */
export function admitir(ruta: string, o: Opciones): Veredicto {
  const abs = path.resolve(ruta);
  const raiz = o.raices.map((r) => path.resolve(r)).find((r) => dentro(abs, r));
  if (!raiz) return { ok: false, motivo: "fuera de las raíces" };
  const previo = motivoNombre(abs, o);
  if (previo) return { ok: false, motivo: previo };

  // La carpeta real tiene que quedar dentro de la raíz real: un tramo que es enlace y sale de ahí corta acá.
  let raizReal: string;
  let carpetaReal: string;
  try {
    raizReal = fs.realpathSync(raiz);
    carpetaReal = fs.realpathSync(path.dirname(abs));
  } catch {
    return { ok: false, motivo: "no existe la carpeta" };
  }
  if (!dentro(carpetaReal, raizReal)) return { ok: false, motivo: "la carpeta sale de la raíz" };
  const realAbs = path.join(carpetaReal, path.basename(abs));
  const posterior = motivoNombre(realAbs, o);
  if (posterior) return { ok: false, motivo: posterior };

  let st: fs.Stats;
  try {
    st = fs.lstatSync(realAbs);
  } catch {
    return { ok: false, motivo: "no existe" };
  }
  if (st.isSymbolicLink()) return { ok: false, motivo: "enlace simbólico" };
  if (!st.isFile()) return { ok: false, motivo: "no es un archivo" };
  if (st.size > (o.tope ?? TOPE_ARCHIVO)) return { ok: false, motivo: "archivo demasiado grande" };
  return { ok: true, ruta: realAbs };
}

/** Binario: un NUL en los primeros 4 KiB, o más de 30 % de bytes de control. */
export function esBinario(buf: Buffer): boolean {
  const m = buf.subarray(0, 4096);
  if (m.length === 0) return false;
  if (m.includes(0)) return true;
  let raros = 0;
  for (const b of m) if ((b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 27) || b === 127) raros++;
  return raros / m.length > 0.3;
}

/** Reemplaza por `[secreto omitido]` las líneas con clave de API, bloque PEM, token largo o asignación de credencial. */
export function redactar(texto: string): { texto: string; redactado: number } {
  let n = 0;
  let enPem = false;
  const salida: string[] = [];
  for (const l of texto.split("\n")) {
    if (enPem) {
      if (l.includes("-----END")) enPem = false;
      continue;
    }
    if (l.includes("-----BEGIN")) {
      enPem = !l.includes("-----END");
      salida.push(OMITIDO);
      n++;
      continue;
    }
    // secretoEn devuelve sólo el primer hallazgo (mail antes que token): el token largo se mira aparte.
    const s = secretoEn(l);
    const tokenLargo = (l.match(/[A-Za-z0-9_+=]{32,}/g) ?? []).some((t) => /[0-9]/.test(t) && /[A-Za-z]/.test(t));
    if (s === "una clave de API" || s === "una clave privada (-----BEGIN)" || tokenLargo || ASIGNA.test(l)) {
      salida.push(OMITIDO);
      n++;
      continue;
    }
    salida.push(l);
  }
  return { texto: salida.join("\n"), redactado: n };
}

/** Admite, abre sin seguir enlaces, descarta binarios y redacta. El troceo lo hace `memoria-troceo.ts`. */
export function leerPermitido(ruta: string, o: Opciones): Leido {
  const v = admitir(ruta, o);
  if (!v.ok) return v;
  let buf: Buffer;
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0);
  let fd: number | undefined;
  try {
    fd = fs.openSync(v.ruta, flags);
    buf = fs.readFileSync(fd);
  } catch {
    return { ok: false, motivo: "no se pudo leer" };
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
  if (esBinario(buf)) return { ok: false, motivo: "binario" };
  const r = redactar(buf.toString("utf8"));
  return { ok: true, ruta: v.ruta, texto: r.texto, redactado: r.redactado };
}
