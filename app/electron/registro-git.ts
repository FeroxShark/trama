// Lectura de git para el registro, toda asíncrona y sin escribir en los repos. El HEAD se mira con el disco (sin lanzar git): un repo
// que no se movió no cuesta nada. Cuando cambió, dos `git log`.
import { execFile } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { tipoPorRegla } from "./registro-tipo.ts";

/** [hash, segundos, asunto, tipo por regla]. */
export type CommitLeido = [hash: string, ts: number, asunto: string, regla: "sistema" | "textos" | ""];
export type RepoLeido = { head: string; primero: number; commits: CommitLeido[] };

/** Cuántos días de commits se guardan (30 que se muestran, más margen para la semana anterior y el caché de un día para otro). */
export const DIAS_GUARDADOS = 45;
/** Y siempre los últimos N aunque sean viejos, para saber qué fue lo último de un proyecto quieto. */
const ULTIMOS = 20;
const COMMITS_MAX = 4000;
const ASUNTO_MAX = 160;
const TOPE_MS = 20_000;
const SALIDA_MAX = 32 * 1024 * 1024;

const texto = (f: string) => readFile(f, "utf8").then((s) => s.trim(), () => null);

/**
 * La carpeta `.git` que manda sobre `dir` (subiendo), o null si no hay. Se frena antes de `casa`: un repo en la carpeta personal (los
 * dotfiles de alguien) no es el de los proyectos que cuelgan de ella.
 */
async function gitDe(dir: string, casa: string): Promise<string | null> {
  for (let d = dir; ; d = path.dirname(d)) {
    if (d === casa && d !== dir) return null;
    const g = path.join(d, ".git");
    const s = await stat(g).catch(() => null);
    if (s?.isDirectory()) return g;
    if (s) {
      const m = /^gitdir:\s*(.+)$/m.exec((await texto(g)) ?? "");
      return m ? path.resolve(d, m[1]!.trim()) : g;
    }
    if (path.dirname(d) === d) return null;
  }
}

/**
 * El commit de HEAD leyendo los archivos de git. null: no hay repo. "": repo sin commits. "?": no se puede saber así (reftable,
 * repo roto): se trata como cambiado y git dirá.
 */
export async function headDe(dir: string, casa: string): Promise<string | null> {
  const g = await gitDe(dir, casa);
  if (!g) return null;
  const head = await texto(path.join(g, "HEAD"));
  if (head === null) return "?";
  const m = /^ref:\s*(.+)$/.exec(head);
  if (!m) return /^[0-9a-f]{40,64}$/.test(head) ? head : "?";
  const ref = m[1]!.trim();
  if (ref === "refs/heads/.invalid") return "?";
  const comun = await texto(path.join(g, "commondir"));
  const raiz = comun ? path.resolve(g, comun) : g;
  const suelta = (await texto(path.join(g, ref))) ?? (await texto(path.join(raiz, ref)));
  if (suelta) return /^[0-9a-f]{40,64}$/.test(suelta) ? suelta : "?";
  const empacadas = (await texto(path.join(raiz, "packed-refs"))) ?? "";
  for (const l of empacadas.split("\n")) if (l.endsWith(` ${ref}`)) return l.slice(0, l.indexOf(" "));
  return "";
}

function entorno(): NodeJS.ProcessEnv {
  const e: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0" };
  // Dentro de un hook de git estas apuntan al repo de quien nos llamó.
  for (const k of ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_OBJECT_DIRECTORY", "GIT_PREFIX"]) delete e[k];
  return e;
}

export function correrGit(dir: string, args: string[]): Promise<string> {
  return new Promise((resolver, fallar) => {
    execFile(
      "git",
      ["-C", dir, "-c", "core.quotePath=false", "-c", "log.showSignature=false", ...args],
      { env: entorno(), timeout: TOPE_MS, maxBuffer: SALIDA_MAX, windowsHide: true, encoding: "utf8" },
      (error, salida) => (error ? fallar(error) : resolver(salida)),
    );
  });
}

/** Los commits de `dir` (sin lo que está bajo `excluidas`, que son otros proyectos adentro). Tira si git no puede. */
export async function leerRepo(dir: string, excluidas: readonly string[], head: string, ahora: number): Promise<RepoLeido> {
  const rutas = ["--", ".", ...excluidas.map((e) => `:(exclude)${e}`)];
  const todo = (await correrGit(dir, ["log", "--no-merges", "--format=%ct%x09%H%x09%s", ...rutas])).split("\n").filter(Boolean);
  if (!todo.length) return { head, primero: 0, commits: [] };
  const corte = Math.floor(ahora / 1000) - DIAS_GUARDADOS * 86_400;
  const commits: CommitLeido[] = [];
  let primero = Infinity;
  for (const [i, l] of todo.entries()) {
    const a = l.indexOf("\t");
    const b = l.indexOf("\t", a + 1);
    const ts = Number(l.slice(0, a));
    if (ts < primero) primero = ts;
    if ((ts >= corte && commits.length < COMMITS_MAX) || i < ULTIMOS) commits.push([l.slice(a + 1, b), ts, l.slice(b + 1, b + 1 + ASUNTO_MAX), ""]);
  }
  // La regla de tipos mira los archivos tocados: sólo hace falta de los recientes.
  const archivos = new Map<string, string[]>();
  const conArchivos = await correrGit(dir, ["log", "--no-merges", "--name-only", `--since=${new Date(corte * 1000).toISOString()}`, "--format=%x01%H", ...rutas]);
  for (const bloque of conArchivos.split("\x01")) {
    const [h, ...resto] = bloque.split("\n");
    if (h) archivos.set(h, resto.filter(Boolean));
  }
  for (const c of commits) c[3] = tipoPorRegla(c[2], archivos.get(c[0]) ?? []) ?? "";
  return { head, primero, commits };
}

/** De a `n` a la vez. */
export async function enTandas<T>(cosas: readonly T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, cosas.length) }, async () => {
      while (i < cosas.length) await f(cosas[i++]!);
    }),
  );
}
