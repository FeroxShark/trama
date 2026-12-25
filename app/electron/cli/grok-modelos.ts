// Catálogo y detección de sesión de Grok (xAI) mediante el CLI oficial `grok`.
// Reglas clave (docs/reglas/grok.md):
// - Sólo modelos `grok-*`: cualquier otro modelo que ofrezca Grok se cobra aparte y jamás se ofrece ni se lanza.
// - Jamás se lee, loguea ni manda el contenido de `~/.grok/auth.json` (sólo se mira si existe y no está vacío).
// - Jamás se usa `XAI_API_KEY`: se borra del entorno y se fija `GROK_DISABLE_API_KEY_AUTH=true`.
// - Modelos dinámicos desde `grok models` con caché en disco (TTL 6 h); el respaldo sólo se usa si falta caché y el CLI no responde.
import { execFile, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { hallarGrok, paraLanzar } from "../binario.ts";
import { caminoDe, estadoPa, homeDe, plataformaActual, type Plataforma } from "../rutas.ts";

/** Ventana de contexto por defecto cuando Grok no informa otra. */
export const VENTANA_GROK_DEFECTO = 256_000;

/** Niveles de razonamiento que `pa` pasa a `grok --reasoning-effort`. */
export const EFFORTS_GROK_PA = ["low", "medium", "high", "xhigh"] as const;

/** Tiempo de vida del caché en disco de `grok models` (6 horas). */
export const TTL_CACHE_GROK_MS = 6 * 3600 * 1000;

/** Timeout de consulta a `grok models` (ms). */
const TIMEOUT_MODELOS_MS = 15_000;

export type GrokModelo = {
  /** Slug crudo de Grok (ej. `"grok-4.6"`). Siempre empieza con `grok-`. */
  slug: string;
  /** Identificador de Trama / `pa` (`"grok:grok-4.6"`). */
  id: string;
  /** Nombre legible (ej. `"Grok 4.6"`). */
  nombre: string;
  /** Familia en `reparto` / `modelos.json` (`"grok"`). */
  familia: string;
  /** Versión numérica extraída del slug (`"4.6"`, `"4.5"`). */
  version: string;
  /** Partes numéricas de `version` para comparar (`[4, 6]`). */
  versionPartes: number[];
  /** Esfuerzos soportados por `pa`. */
  efforts: string[];
  /** Si `grok models` lo marcó como `(default)`. */
  porDefecto: boolean;
  /** Orden en la salida de `grok models` (1 = primero). */
  priority: number;
  /** Ventana de contexto. */
  ventana: number;
};

export type ResultadoModelosGrok = {
  modelos: GrokModelo[];
  autenticado: boolean;
  defaultSlug: string | null;
  descartados: number;
};

export type OpcionesGrok = {
  env?: Record<string, string | undefined>;
  home?: string;
  plat?: Plataforma;
  /** Ruta del archivo de caché en disco (`grok-modelos.json`). */
  rutaCache?: string;
  /** Reemplaza `hallarGrok` en pruebas. */
  buscar?: () => string | null;
  /** Reemplaza el chequeo de existencia de `auth.json` en pruebas (sin leer su contenido). */
  tieneAuth?: () => boolean;
  /** Reemplaza la ejecución de `grok models` en pruebas (devuelve stdout+stderr y código). */
  correrModelos?: () => Promise<{ codigo: number; salida: string }>;
  /** Versión síncrona de `correrModelos` para llamadas puras/síncronas. */
  correrModelosSync?: () => { codigo: number; salida: string };
  /** Si es `true`, evita usar caché y vuelve a consultar `grok models`. */
  forzar?: boolean;
  /** Tiempo actual en ms (para pruebas sin reloj). */
  ahoraMs?: number;
  /** Timeout en ms al consultar `grok models`. */
  timeoutMs?: number;
  /** Si es `false` en `grokListo`, sólo mira binario + existencia de `auth.json` sin lanzar `grok models`. */
  verificar?: boolean;
};

const FORMA_GROK_SLUG = /^grok-[a-z0-9][a-z0-9._-]{0,60}$/i;
const SIN_SESION_RE = /\byou are not authenticated\b|\bnot signed in\b|\brun [`'"]?grok login\b/i;

/** ¿Esa salida de `grok` dice que no hay sesión? */
export const sinSesionGrok = (salida: string): boolean => SIN_SESION_RE.test(salida);

/** ¿El slug es un modelo propio de Grok (`grok-*`)? Descarta modelos de terceros (Claude, GPT, Gemini…). */
export function esModeloGrokValido(slug: string): boolean {
  return FORMA_GROK_SLUG.test(slug.trim());
}

/** Partes numéricas de la versión de un slug (`grok-4.6` → `[4, 6]`, `grok-4-7` → `[4, 7]`). */
export function versionPartesGrok(slugOrVer: string): number[] {
  const limpio = slugOrVer.trim().toLowerCase().replace(/^grok:/, "").replace(/^grok-/, "");
  const m = /^(\d+(?:[.-]\d+)*)/.exec(limpio);
  if (!m) return [];
  return m[1]!.split(/[.-]/).map((n) => Number.parseInt(n, 10)).filter((n) => Number.isFinite(n));
}

/** Versión en texto extraída de un slug (`grok-4.6` → `"4.6"`). */
export function versionGrokDeSlug(slug: string): string {
  const ps = versionPartesGrok(slug);
  return ps.length ? ps.join(".") : "";
}

/** Compara dos versiones de Grok (`4.7 > 4.6 > 4.5`). Positivo si `a > b`. */
export function compararVersionGrok(a: string | readonly number[], b: string | readonly number[]): number {
  const pa = typeof a === "string" ? versionPartesGrok(a) : a;
  const pb = typeof b === "string" ? versionPartesGrok(b) : b;
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** `"grok-4.6"` → `"Grok 4.6"`, `"grok-4.6-mini"` → `"Grok 4.6 Mini"`. */
export function nombreGrokLegible(slug: string): string {
  const partes = slug.trim().toLowerCase().split("-").filter(Boolean);
  if (!partes.length) return "Grok";
  return partes
    .map((p, i) => {
      if (i === 0 && p === "grok") return "Grok";
      if (/^\d/.test(p)) return p;
      return p[0]!.toUpperCase() + p.slice(1);
    })
    .join(" ");
}

/** Familia de Grok (para `reparto` / `modelos.json`). */
export function familiaGrokDeSlug(_slug: string): string {
  return "grok";
}

/** Familia a partir de un id `grok:…` (`"grok"`), o `""` si no es Grok. */
export function familiaGrokDeId(modelo: string): string {
  return modelo.trim().toLowerCase().startsWith("grok:") ? "grok" : "";
}

function crearModeloGrok(slug: string, priority: number, porDefecto = false): GrokModelo {
  const s = slug.trim().toLowerCase();
  const version = versionGrokDeSlug(s);
  return {
    slug: s,
    id: `grok:${s}`,
    nombre: nombreGrokLegible(s),
    familia: "grok",
    version,
    versionPartes: versionPartesGrok(version),
    efforts: [...EFFORTS_GROK_PA],
    porDefecto,
    priority,
    ventana: VENTANA_GROK_DEFECTO,
  };
}

/** Respaldo sólo cuando falta el caché en disco y `grok models` no se pudo consultar. */
export const GROK_RESPALDO: readonly GrokModelo[] = [
  crearModeloGrok("grok-4.6", 1, true),
  crearModeloGrok("grok-4.5", 2, false),
];

const clonar = (m: GrokModelo): GrokModelo => ({ ...m, versionPartes: [...m.versionPartes], efforts: [...m.efforts] });

/** Carpeta de datos de Grok (`$GROK_HOME` o `~/.grok`). */
export function grokHome(
  env: Record<string, string | undefined> = process.env,
  home?: string,
  plat: Plataforma = plataformaActual(),
): string {
  const c = caminoDe(plat);
  const h = home ?? homeDe(env, plat);
  return env.GROK_HOME ? env.GROK_HOME : c.join(h, ".grok");
}

/** Ruta de `auth.json` de Grok (`$GROK_HOME/auth.json` o `~/.grok/auth.json`). Nunca se lee su contenido. */
export function rutaGrokAuth(
  env: Record<string, string | undefined> = process.env,
  home?: string,
  plat: Plataforma = plataformaActual(),
): string {
  return caminoDe(plat).join(grokHome(env, home, plat), "auth.json");
}

/**
 * ¿Existe el archivo de sesión de Grok (`auth.json`) y tiene contenido?
 * Mira sólo metadatos (`statSync`: es archivo y `size > 0`): jamás lee, parsea ni loguea su contenido.
 */
export function tieneArchivoSesionGrok(
  env: Record<string, string | undefined> = process.env,
  home?: string,
  plat: Plataforma = plataformaActual(),
  existe?: (ruta: string) => boolean,
): boolean {
  const ruta = rutaGrokAuth(env, home, plat);
  if (existe) return existe(ruta);
  try {
    const st = statSync(ruta);
    return st.isFile() && st.size > 0;
  } catch {
    return false;
  }
}

/** Ruta del caché en disco de `grok models` (`<reparto-state>/grok-modelos.json`). */
export function rutaCacheModelosGrok(
  env: Record<string, string | undefined> = process.env,
  home?: string,
  plat: Plataforma = plataformaActual(),
): string {
  const c = caminoDe(plat);
  const base = env.REPARTO_STATE || c.join(estadoPa(env, home, plat), "reparto");
  return c.join(base, "grok-modelos.json");
}

/** Entorno limpio para consultar `grok`: sin `XAI_API_KEY`, auth por API apagada, sin telemetría ni auto-update. */
export function entornoConsultaGrok(env: Record<string, string | undefined> = process.env): Record<string, string | undefined> {
  const e: Record<string, string | undefined> = { ...env };
  delete e.XAI_API_KEY;
  e.GROK_DISABLE_API_KEY_AUTH = "true";
  e.GROK_TELEMETRY_ENABLED = "0";
  e.GROK_TELEMETRY_TRACE_UPLOAD = "0";
  e.DISABLE_TELEMETRY = "1";
  e.DISABLE_ERROR_REPORTING = "1";
  e.GROK_DISABLE_AUTOUPDATER = "1";
  e.NO_COLOR = "1";
  return e;
}

/**
 * Parsea la salida de `grok models`:
 *   Default model: grok-4.6
 *   Available models:
 *     * grok-4.6 (default)
 *     - grok-4.5
 * Detecta `You are not authenticated.` / `Not signed in` (incluso si `grok models` sale con 0) y descarta todo lo que no sea `grok-*`.
 */
export function parsearModelosGrok(salida: string): ResultadoModelosGrok {
  const autenticado = !SIN_SESION_RE.test(salida);
  let defaultSlug: string | null = null;
  const vistos = new Set<string>();
  const modelos: GrokModelo[] = [];
  let descartados = 0;

  for (const linea of salida.split(/\r?\n/)) {
    const def = /^\s*Default model:\s+([a-z0-9][a-z0-9._-]+)/i.exec(linea);
    if (def) {
      const s = def[1]!.toLowerCase();
      if (esModeloGrokValido(s)) defaultSlug = s;
      continue;
    }
    const item = /^\s*([*-])\s+([a-z0-9][a-z0-9._-]+)(.*)$/i.exec(linea);
    if (!item) continue;
    const marca = item[1]!;
    const slug = item[2]!.toLowerCase();
    const cola = item[3] ?? "";
    if (!esModeloGrokValido(slug)) {
      descartados++;
      continue;
    }
    const esDef = marca === "*" || /\(default\)/i.test(cola);
    if (esDef) defaultSlug = slug;
    if (vistos.has(slug)) continue;
    vistos.add(slug);
    modelos.push(crearModeloGrok(slug, modelos.length + 1, esDef));
  }

  if (!modelos.length && defaultSlug) {
    modelos.push(crearModeloGrok(defaultSlug, 1, true));
  }
  if (defaultSlug) {
    for (const m of modelos) m.porDefecto = m.slug === defaultSlug;
  }
  return { modelos, autenticado, defaultSlug, descartados };
}

/** Parsea la lista fija de pruebas (`REPARTO_GROK_MODELOS_FIJO="grok-4.6,grok-4.5"`). */
function modelosDesdeFijo(texto: string): GrokModelo[] {
  const vistos = new Set<string>();
  const salida: GrokModelo[] = [];
  for (const raw of texto.split(/[\s,]+/)) {
    const slug = raw.trim().toLowerCase().replace(/^grok:/, "");
    if (!slug || !esModeloGrokValido(slug) || vistos.has(slug)) continue;
    vistos.add(slug);
    salida.push(crearModeloGrok(slug, salida.length + 1, salida.length === 0));
  }
  return salida;
}

type CacheDisco = {
  ts?: number;
  modelos?: { slug: string; porDefecto?: boolean }[];
};

/** Lee el caché en disco si existe y no venció (o aunque esté vencido si `aceptarVencido` es true). */
export function leerCacheModelosGrok(
  ruta: string,
  { ttlMs = TTL_CACHE_GROK_MS, ahoraMs = Date.now(), aceptarVencido = false } = {},
): { modelos: GrokModelo[]; vigente: boolean } | null {
  let raw: string;
  try {
    raw = readFileSync(ruta, "utf8");
  } catch {
    return null;
  }
  try {
    const j = JSON.parse(raw) as CacheDisco;
    if (!j || !Array.isArray(j.modelos)) return null;
    const vistos = new Set<string>();
    const modelos: GrokModelo[] = [];
    for (const item of j.modelos) {
      const slug = typeof item?.slug === "string" ? item.slug.trim().toLowerCase() : "";
      if (!slug || !esModeloGrokValido(slug) || vistos.has(slug)) continue;
      vistos.add(slug);
      modelos.push(crearModeloGrok(slug, modelos.length + 1, Boolean(item.porDefecto)));
    }
    if (!modelos.length) return null;
    const vigente = typeof j.ts === "number" && ahoraMs - j.ts < ttlMs;
    if (!vigente && !aceptarVencido) return null;
    return { modelos, vigente };
  } catch {
    return null;
  }
}

/** Guarda el catálogo en disco de forma atómica. Nunca tira. */
export function escribirCacheModelosGrok(ruta: string, modelos: readonly GrokModelo[], ahoraMs = Date.now()): void {
  if (!modelos.length) return;
  try {
    mkdirSync(path.dirname(ruta), { recursive: true });
    const tmp = `${ruta}.tmp.${process.pid}`;
    writeFileSync(
      tmp,
      JSON.stringify({
        ts: ahoraMs,
        modelos: modelos.map((m) => ({ slug: m.slug, porDefecto: m.porDefecto })),
      }) + "\n",
    );
    renameSync(tmp, ruta);
  } catch {
    /* caché es best-effort */
  }
}

function ejecutarGrokModelos(
  bin: string,
  env: Record<string, string | undefined>,
  plat: Plataforma,
  timeoutMs: number,
): Promise<{ codigo: number; salida: string }> {
  return new Promise((resolve) => {
    const l = paraLanzar(bin, ["models", "--no-auto-update"], env, plat);
    execFile(
      l.file,
      l.args,
      {
        env: entornoConsultaGrok(env) as NodeJS.ProcessEnv,
        timeout: timeoutMs,
        windowsHide: true,
        windowsVerbatimArguments: l.verbatim,
        encoding: "utf8",
      },
      (err, stdout, stderr) => {
        const codigo = err ? (typeof err.code === "number" ? err.code : 1) : 0;
        resolve({ codigo, salida: `${stdout ?? ""}\n${stderr ?? ""}`.trim() });
      },
    );
  });
}

function ejecutarGrokModelosSync(
  bin: string,
  env: Record<string, string | undefined>,
  plat: Plataforma,
  timeoutMs: number,
): { codigo: number; salida: string } {
  const l = paraLanzar(bin, ["models", "--no-auto-update"], env, plat);
  const r = spawnSync(l.file, l.args, {
    env: entornoConsultaGrok(env) as NodeJS.ProcessEnv,
    timeout: timeoutMs,
    windowsHide: true,
    windowsVerbatimArguments: l.verbatim,
    encoding: "utf8",
  });
  const codigo = r.error ? 1 : (r.status ?? 1);
  return { codigo, salida: `${r.stdout ?? ""}\n${r.stderr ?? ""}`.trim() };
}

/**
 * Consulta `grok models` (con caché en disco de 6 h) y devuelve sólo los modelos `grok-*`.
 * Función exportada por la parte 1 para la parte 2 y para `reparto`.
 * Si `REPARTO_GROK_MODELOS_FIJO` está definida, devuelve esa lista sin lanzar el binario.
 */
export async function modelosGrok(opc: OpcionesGrok = {}): Promise<GrokModelo[]> {
  const env = opc.env ?? process.env;
  const plat = opc.plat ?? plataformaActual();
  const home = opc.home ?? homeDe(env, plat);
  const ahoraMs = opc.ahoraMs ?? Date.now();

  if (env.REPARTO_GROK_MODELOS_FIJO) {
    const fijos = modelosDesdeFijo(env.REPARTO_GROK_MODELOS_FIJO);
    if (fijos.length) return fijos;
  }

  const rutaCache = opc.rutaCache ?? rutaCacheModelosGrok(env, home, plat);
  if (!opc.forzar) {
    const cache = leerCacheModelosGrok(rutaCache, { ahoraMs });
    if (cache?.vigente) return cache.modelos.map(clonar);
  }

  const bin = opc.buscar ? opc.buscar() : hallarGrok(env, home, undefined, plat);
  if (bin || opc.correrModelos) {
    const res = opc.correrModelos
      ? await opc.correrModelos()
      : await ejecutarGrokModelos(bin!, env, plat, opc.timeoutMs ?? TIMEOUT_MODELOS_MS);
    const parsed = parsearModelosGrok(res.salida);
    if (parsed.modelos.length) {
      escribirCacheModelosGrok(rutaCache, parsed.modelos, ahoraMs);
      return parsed.modelos.map(clonar);
    }
  }

  const vencido = leerCacheModelosGrok(rutaCache, { ahoraMs, aceptarVencido: true });
  if (vencido?.modelos.length) return vencido.modelos.map(clonar);
  return GROK_RESPALDO.map(clonar);
}

/**
 * ¿Está Grok instalado y con sesión iniciada?
 * Comprueba primero el binario y la existencia de `auth.json` (sin leerlo); si ambos existen y `verificar !== false`,
 * confirma con `grok models --no-auto-update` que no diga «You are not authenticated» / «Not signed in».
 * Función exportada por la parte 1 para la parte 2.
 */
export async function grokListo(opc: OpcionesGrok = {}): Promise<boolean> {
  const env = opc.env ?? process.env;
  const plat = opc.plat ?? plataformaActual();
  const home = opc.home ?? homeDe(env, plat);
  const bin = opc.buscar ? opc.buscar() : hallarGrok(env, home, undefined, plat);
  if (!bin) return false;
  const hayAuth = opc.tieneAuth ? opc.tieneAuth() : tieneArchivoSesionGrok(env, home, plat);
  if (!hayAuth) return false;
  if (opc.verificar === false) return true;
  const guardado = veredictoGrok(opc);
  if (guardado?.vigente && !opc.forzar) return guardado.listo;
  const res = opc.correrModelos
    ? await opc.correrModelos()
    : await ejecutarGrokModelos(bin, env, plat, opc.timeoutMs ?? TIMEOUT_SESION_MS);
  const parsed = parsearModelosGrok(res.salida);
  if (parsed.autenticado && parsed.modelos.length) {
    const rutaCache = opc.rutaCache ?? rutaCacheModelosGrok(env, home, plat);
    escribirCacheModelosGrok(rutaCache, parsed.modelos, opc.ahoraMs ?? Date.now());
  }
  // Sin una respuesta clara (sin red, se venció el tiempo) vale lo último que se supo. Se anota por un rato corto, así `reparto` no la espera cada vez.
  const claro = !parsed.autenticado || (res.codigo === 0 && parsed.modelos.length > 0);
  if (!claro) {
    guardarVeredicto(opc, guardado?.listo ?? false, false);
    return guardado?.listo ?? false;
  }
  guardarVeredicto(opc, parsed.autenticado);
  return parsed.autenticado;
}

/** Cuánto vale lo que contestó `grok models` sobre la sesión, y cuánto se lo espera: `reparto` lo pregunta en cada reparto. */
export const TTL_SESION_GROK_MS = 10 * 60_000;
/** Cuánto vale un «no contestó». */
export const TTL_SIN_RESPUESTA_GROK_MS = 60_000;
const TIMEOUT_SESION_MS = 4_000;

function rutaVeredicto(opc: OpcionesGrok): { archivo: string; auth: number } {
  const env = opc.env ?? process.env;
  const plat = opc.plat ?? plataformaActual();
  const home = opc.home ?? homeDe(env, plat);
  let auth = 0;
  try {
    auth = statSync(rutaGrokAuth(env, home, plat)).mtimeMs;
  } catch {
    /* sin archivo: el veredicto queda atado a eso */
  }
  const c = caminoDe(plat);
  return { archivo: c.join(c.dirname(opc.rutaCache ?? rutaCacheModelosGrok(env, home, plat)), "grok-sesion.json"), auth };
}

/** Lo último que se supo de la sesión, sin lanzar nada. Vigente: tiene menos de 10 minutos y `auth.json` no cambió (entrar o salir lo cambia). `claro`: false si la
 *  última vez no contestó; ahí `listo` es lo que se sabía de antes, vale un minuto y un `listo: false` quiere decir «no sé». */
export function veredictoGrok(opc: OpcionesGrok = {}): { listo: boolean; vigente: boolean; claro: boolean } | null {
  const { archivo, auth } = rutaVeredicto(opc);
  try {
    const j = JSON.parse(readFileSync(archivo, "utf8")) as { ts?: number; listo?: boolean; auth?: number; claro?: boolean };
    if (typeof j.ts !== "number" || typeof j.listo !== "boolean") return null;
    const edad = (opc.ahoraMs ?? Date.now()) - j.ts;
    const claro = j.claro !== false;
    return { listo: j.listo, vigente: j.auth === auth && edad >= 0 && edad < (claro ? TTL_SESION_GROK_MS : TTL_SIN_RESPUESTA_GROK_MS), claro };
  } catch {
    return null;
  }
}

function guardarVeredicto(opc: OpcionesGrok, listo: boolean, claro = true): void {
  const { archivo, auth } = rutaVeredicto(opc);
  try {
    mkdirSync(path.dirname(archivo), { recursive: true });
    const tmp = `${archivo}.tmp.${process.pid}`;
    writeFileSync(tmp, `${JSON.stringify({ ts: opc.ahoraMs ?? Date.now(), listo, auth, ...(claro ? {} : { claro }) })}\n`);
    renameSync(tmp, archivo);
  } catch {
    /* la próxima se vuelve a preguntar */
  }
}

/** Lectura síncrona del catálogo de Grok (para validadores puros en `pa`): fijo → caché en disco → CLI opcional → respaldo. */
export function leerCatalogoGrokSync(
  opc: OpcionesGrok & { consultarCli?: boolean } = {},
): { modelos: GrokModelo[]; fallback: boolean; ruta: string } {
  const env = opc.env ?? process.env;
  const plat = opc.plat ?? plataformaActual();
  const home = opc.home ?? homeDe(env, plat);
  const ahoraMs = opc.ahoraMs ?? Date.now();
  const ruta = opc.rutaCache ?? rutaCacheModelosGrok(env, home, plat);

  if (env.REPARTO_GROK_MODELOS_FIJO) {
    const fijos = modelosDesdeFijo(env.REPARTO_GROK_MODELOS_FIJO);
    if (fijos.length) return { modelos: fijos, fallback: false, ruta };
  }
  if (!opc.forzar) {
    const cache = leerCacheModelosGrok(ruta, { ahoraMs, aceptarVencido: !opc.consultarCli });
    if (cache && (cache.vigente || !opc.consultarCli)) {
      return { modelos: cache.modelos.map(clonar), fallback: false, ruta };
    }
  }
  if (opc.consultarCli) {
    const bin = opc.buscar ? opc.buscar() : hallarGrok(env, home, undefined, plat);
    if (bin || opc.correrModelosSync) {
      const res = opc.correrModelosSync
        ? opc.correrModelosSync()
        : ejecutarGrokModelosSync(bin!, env, plat, opc.timeoutMs ?? TIMEOUT_MODELOS_MS);
      const parsed = parsearModelosGrok(res.salida);
      if (parsed.modelos.length) {
        escribirCacheModelosGrok(ruta, parsed.modelos, ahoraMs);
        return { modelos: parsed.modelos.map(clonar), fallback: false, ruta };
      }
    }
    const vencido = leerCacheModelosGrok(ruta, { ahoraMs, aceptarVencido: true });
    if (vencido?.modelos.length) return { modelos: vencido.modelos.map(clonar), fallback: false, ruta };
  }
  return { modelos: GROK_RESPALDO.map(clonar), fallback: true, ruta };
}

/**
 * Lo que se sabe de Grok sin lanzar nada (Ajustes > Modelos, que tiene que abrir enseguida): null si no está instalado; `listo` por el archivo de
 * sesión, salvo que la última respuesta vigente haya dicho que no; los modelos, del caché aunque esté vencido.
 */
export function grokSinLanzar(opc: OpcionesGrok = {}): { listo: boolean; modelos: GrokModelo[] } | null {
  const env = opc.env ?? process.env;
  const plat = opc.plat ?? plataformaActual();
  const home = opc.home ?? homeDe(env, plat);
  if (!(opc.buscar ? opc.buscar() : hallarGrok(env, home, undefined, plat))) return null;
  const v = veredictoGrok(opc);
  const listo = (opc.tieneAuth ? opc.tieneAuth() : tieneArchivoSesionGrok(env, home, plat)) && !(v?.vigente && v.claro && !v.listo);
  return { listo, modelos: listo ? leerCatalogoGrokSync(opc).modelos : [] };
}

/** ¿El modelo pedido empieza con `grok:` pero nombra un modelo que NO es `grok-*` (ej. `grok:claude-opus-5-5-high`)? */
export function esModeloGrokAjeno(modeloConPrefijo: string): boolean {
  const raw = modeloConPrefijo.trim().toLowerCase();
  if (!raw.startsWith("grok:")) return false;
  const resto = raw.slice("grok:".length);
  const i = resto.lastIndexOf("-");
  const slug = i > 0 ? resto.slice(0, i) : resto;
  return Boolean(slug) && !slug.startsWith("grok-");
}

/** Valida `grok:<slug>-<effort>` contra el catálogo de modelos `grok-*`. Nunca acepta modelos de terceros. */
export function resolverGrokPedido(
  modeloConPrefijo: string,
  opc?: OpcionesGrok & { consultarCli?: boolean },
): { id: string; slug: string; effort: string } | null {
  const raw = modeloConPrefijo.trim().toLowerCase();
  if (!raw.startsWith("grok:")) return null;
  const resto = raw.slice("grok:".length);
  const i = resto.lastIndexOf("-");
  if (i <= 0) return null;
  const slug = resto.slice(0, i);
  const ef = resto.slice(i + 1);
  if (!esModeloGrokValido(slug)) return null;
  if (!(EFFORTS_GROK_PA as readonly string[]).includes(ef)) return null;

  const { modelos } = leerCatalogoGrokSync({ ...opc, consultarCli: false });
  if (modelos.some((m) => m.slug === slug)) return { id: `grok:${slug}-${ef}`, slug, effort: ef };
  // Si el slug `grok-*` no figuraba en el caché o respaldo y no consultamos aún al CLI, reintentamos consultando `grok models`.
  if (opc?.consultarCli) {
    const fresco = leerCatalogoGrokSync({ ...opc, forzar: true, consultarCli: true });
    if (fresco.modelos.some((m) => m.slug === slug)) return { id: `grok:${slug}-${ef}`, slug, effort: ef };
  }
  return null;
}

/** Lista formateada para mensajes de error de `pa`: `grok:{grok-4.6,grok-4.5}-{low,medium,high,xhigh}`. */
export function resumenGrokAceptados(opc?: OpcionesGrok): string {
  const { modelos } = leerCatalogoGrokSync(opc);
  const slugs = modelos.map((m) => m.slug);
  return `grok:{${slugs.join(",")}}-{${EFFORTS_GROK_PA.join(",")}}`;
}
