// "Falta algo del setup": qué de lo que trama usa no está en esta máquina (git, Handy para dictar, agy, Ollama, el login de
// Claude). Es el aviso chico de la barra (src/barra/AvisoSetup.tsx). Sólo se mira cuando se pide (al abrir la app y con
// "Revisar"), nunca con un reloj. Sólo se avisa en el producto (`TRAMA_LOCAL=1`, la carcasa de Windows) o con
// `HILOS_SETUP=1`: en una instalación propia o en un servidor hay otras cosas y no se molesta con lo que a propósito no tienen.
// Cada falta se descarta aparte y queda en `$HILOS_STATE/setup.json`. Sin `electron`: lo prueba tests/setup.test.ts.
import { execFile } from "node:child_process";
import os from "node:os";
import { paraLanzar, resolverClaude } from "./binario.ts";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { hayAgy } from "./capacidades.ts";
import { hayHandy } from "./dictado-windows.ts";
import { modoLocal } from "./modo-local.ts";
import { sondearOllama } from "./modelos-config.ts";
import { URL_OLLAMA } from "./modelos-tipos.ts";
import { ESTADO, escribirAtomico } from "./pa.js";
import { silencio } from "./log.js";
import { guardadoSeguro } from "./reintento.ts";

export type FaltaId = "git" | "handy" | "agy" | "ollama" | "login";
/** Lo que falta y a dónde se va a conseguirlo (un enlace que se abre afuera). */
export type Falta = { id: FaltaId; url: string };
export type EstadoSetup = { version: 1; faltas: Falta[] };

export const URLS: Record<FaltaId, string> = {
  git: "https://git-scm.com/downloads",
  handy: "https://handy.computer",
  agy: "https://antigravity.google",
  ollama: "https://ollama.com/download",
  login: "https://docs.claude.com/en/docs/claude-code/quickstart",
};
const IDS = Object.keys(URLS) as FaltaId[];
const ARCHIVO = path.join(ESTADO, "setup.json");

/** Lo que se pregunta a la máquina: las pruebas lo reemplazan. */
export type Sondas = {
  /** ¿Se avisa? (producto o forzado). */
  activo: () => boolean;
  /** Sin git los workers no arrancan (cli/pa/worktrees.ts, `estadoGit`). */
  git: () => Promise<boolean>;
  handy: () => Promise<boolean>;
  agy: () => boolean;
  ollama: () => Promise<boolean>;
  /** `false` solo si Claude dice que no hay sesión (o no está); si no se sabe, `true`: nunca se acusa sin saber. */
  login: () => Promise<boolean>;
  descartados: () => Promise<FaltaId[]>;
};

/** Lo que falta, sin lo descartado. */
export async function estadoSetup(s: Sondas): Promise<EstadoSetup> {
  if (!s.activo()) return { version: 1, faltas: [] };
  const [descartados, git, handy, ollama, login] = await Promise.all([s.descartados(), s.git(), s.handy(), s.ollama(), s.login()]);
  const faltan: Record<FaltaId, boolean> = { git: !git, login: !login, handy: !handy, agy: !s.agy(), ollama: !ollama };
  return { version: 1, faltas: IDS.filter((id) => faltan[id] && !descartados.includes(id)).map((id) => ({ id, url: URLS[id] })) };
}

const esId = (x: unknown): x is FaltaId => typeof x === "string" && (IDS as string[]).includes(x);

/** Lo descartado que todavía no se pudo escribir, por archivo: ya cuenta. */
const anotados = new Map<string, { ids: Set<FaltaId>; guardar: () => Promise<boolean> }>();

export async function leerDescartados(archivo = ARCHIVO): Promise<FaltaId[]> {
  return [...new Set([...(await enDisco(archivo)), ...(anotados.get(archivo)?.ids ?? [])])];
}

async function enDisco(archivo: string): Promise<FaltaId[]> {
  try {
    const j = JSON.parse(await readFile(archivo, "utf8")) as { version?: unknown; descartados?: unknown };
    return j.version === 1 && Array.isArray(j.descartados) ? j.descartados.filter(esId) : [];
  } catch {
    return [];
  }
}

/** Anota que `id` no se avisa más (idempotente). Un id que no existe no escribe nada. */
export async function descartarSetup(id: unknown, archivo = ARCHIVO): Promise<void> {
  if (!esId(id)) return;
  if ((await leerDescartados(archivo)).includes(id)) return;
  let a = anotados.get(archivo);
  if (!a) {
    const ids = new Set<FaltaId>();
    const guardar = guardadoSeguro(async () => {
      const lista = await leerDescartados(archivo);
      await escribirAtomico(archivo, JSON.stringify({ version: 1, descartados: lista }));
      // Lo que ya está en disco manda desde ahí.
      for (const x of lista) ids.delete(x);
    }, { fallo: silencio("setup") });
    anotados.set(archivo, (a = { ids, guardar }));
  }
  a.ids.add(id);
  await a.guardar();
}

/** `claude auth status` dice `{"loggedIn": false}` sin sesión. Cualquier otra cosa (un claude falso, un error) no acusa. */
export const loginDe = (salida: string): boolean => {
  try {
    return (JSON.parse(salida) as { loggedIn?: unknown }).loggedIn !== false;
  } catch {
    return true;
  }
};

const sondasReales = (): Sondas => ({
  activo: () => modoLocal() || process.env.HILOS_SETUP === "1",
  // Sólo si no está: un git que falla no se arregla instalándolo.
  git: () => correrTexto("git", ["--version"], 8000).then(() => true, (e: NodeJS.ErrnoException) => e.code !== "ENOENT"),
  handy: () => hayHandy({ correr: (b, a, o) => correrTexto(b, a, o.timeout) }),
  agy: () => hayAgy(),
  ollama: async () => (await sondearOllama(URL_OLLAMA, 1500).catch(() => ({ ok: false }))).ok,
  login: async () => {
    const claude = resolverClaude(process.env, os.homedir());
    try {
      return loginDe(await correrTexto(claude, ["auth", "status"], 8000));
    } catch (e) {
      // `claude auth status` sale con 1 y dice el JSON igual cuando no hay sesión.
      const salida = (e as { stdout?: unknown }).stdout;
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
      return typeof salida === "string" ? loginDe(salida) : true;
    }
  },
  descartados: () => leerDescartados(),
});

function correrTexto(bin: string, args: string[], timeout: number): Promise<string> {
  const l = paraLanzar(bin, args);
  return new Promise((ok, mal) => execFile(l.file, l.args, { timeout, maxBuffer: 1 << 20, windowsHide: true, ...(l.verbatim ? { windowsVerbatimArguments: true } : {}) }, (e, stdout) => (e ? mal(Object.assign(e, { stdout: String(stdout) })) : ok(String(stdout)))));
}

export const setupDeEstaMaquina = () => estadoSetup(sondasReales());
