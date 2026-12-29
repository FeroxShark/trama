// Las reglas que la persona cambió o agregó para sus líderes, en `<config de Trama>/reglas-lider.json` (Linux:
// `~/.config/trama`). Sólo guarda lo que se tocó: con todo de fábrica la línea de sistema del líder sale igual que sin archivo.
// El prendido de `avances` NO vive acá: es `avances_vivo` de modelos.json. Un archivo roto se lee como vacío y leer
// nunca lo pisa. Lo prueba tests/reglas-lider.test.ts.
import { readFileSync } from "node:fs";
import { mkdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { errorT } from "./errores.ts";
import { avancesVivoGuardado, enFilaModelos, ponerAvancesVivoGuardado, tmpModelos } from "./modelos-config.ts";
import type { CambioReglas, ReglaLider, ReglasLinea } from "./reglas-lider-tipos.ts";
import { configTrama, plataformaActual, type Plataforma } from "./rutas.ts";
import { LINEA_AVANCES, lineaCache } from "./terminal-agentes.ts";

export * from "./reglas-lider-tipos.ts";

export const MIAS_MAX = 20;
export const TITULO_MAX = 80;
export const TEXTO_MAX = 1000;
/** El de una regla de fábrica cambiada: la de caché ya viene con casi 1000. */
export const TEXTO_FABRICA_MAX = 2000;
const ID = /^[a-z0-9-]{1,60}$/;
const DE_FABRICA = ["cache", "avances"] as const;
/** Cuántas reglas puede tener la lista entera (las de fábrica y las propias). */
const REGLAS_MAX = DE_FABRICA.length + MIAS_MAX;
type IdFabrica = (typeof DE_FABRICA)[number];

export type Mia = { id: string; titulo: string; texto: string; activa: boolean };
/** `celular`: id de regla → cuándo se cambió desde el celular. Va aparte para que una versión vieja la ignore sin perder la regla. */
export type Guardadas = { cache: { activa?: false; texto?: string }; avances: { texto?: string }; mias: Mia[]; celular?: Record<string, string> };

export function rutaReglas(env: NodeJS.ProcessEnv = process.env, home?: string, plat: Plataforma = plataformaActual()): string {
  return (plat === "win32" ? path.win32 : path.posix).join(configTrama(env, home, plat), "reglas-lider.json");
}

const esObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
/** Una sola línea: los saltos y demás caracteres de control pasan a espacios. */
const unaLinea = (s: string) => s.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim();
const vacias = (): Guardadas => ({ cache: {}, avances: {}, mias: [] });

/** Un texto de una línea de hasta `max`, o `null` si no es texto o se pasa. */
function texto(x: unknown, max: number): string | null {
  // Lo crudo se corta antes de normalizar: nada de pasarle la expresión a un texto enorme.
  if (typeof x !== "string" || x.length > max * 2) return null;
  const s = unaLinea(x);
  return s.length <= max ? s : null;
}

function mia(x: unknown): Mia | null {
  if (!esObj(x) || typeof x.id !== "string" || !ID.test(x.id) || (DE_FABRICA as readonly string[]).includes(x.id)) return null;
  if (Object.keys(x).some((k) => !["id", "titulo", "texto", "activa"].includes(k)) || typeof x.activa !== "boolean") return null;
  const titulo = texto(x.titulo, TITULO_MAX);
  const cuerpo = texto(x.texto, TEXTO_MAX);
  return titulo === null || cuerpo === null ? null : { id: x.id, titulo, texto: cuerpo, activa: x.activa };
}

/** Lo guardado. Sin archivo, roto o con algo que no vale: eso no está (y no se escribe nada). */
export function leerReglas(ruta = rutaReglas()): Guardadas {
  let j: unknown;
  try {
    j = JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    return vacias();
  }
  const g = vacias();
  if (!esObj(j)) return g;
  const fabrica = esObj(j.fabrica) ? j.fabrica : {};
  for (const id of DE_FABRICA) {
    const f = fabrica[id];
    if (!esObj(f)) continue;
    const t = texto(f.texto, TEXTO_FABRICA_MAX);
    if (t) g[id].texto = t;
    if (id === "cache" && f.activa === false) g.cache.activa = false;
  }
  for (const x of Array.isArray(j.mias) ? j.mias : []) {
    const m = mia(x);
    if (m && g.mias.length < MIAS_MAX && !g.mias.some((o) => o.id === m.id)) g.mias.push(m);
  }
  for (const [id, cuando] of Object.entries(esObj(j.celular) ? j.celular : {})) {
    if (ID.test(id) && typeof cuando === "string" && !Number.isNaN(Date.parse(cuando))) (g.celular ??= {})[id] = cuando;
  }
  return g;
}

export const reglasDeLinea = (g: Guardadas): ReglasLinea => ({
  cache: { activa: g.cache.activa !== false, ...(g.cache.texto ? { texto: g.cache.texto } : {}) },
  ...(g.avances.texto ? { avances: g.avances.texto } : {}),
  propias: g.mias.filter((m) => m.activa && m.texto).map((m) => m.texto),
});

/** Lo que se lee al abrir un líder (no en cada turno). */
export const reglasParaLinea = (ruta?: string): ReglasLinea => reglasDeLinea(leerReglas(ruta));

/** Las reglas como las muestra la pantalla: primero las de fábrica. */
export function reglasVista(g: Guardadas, plat: string, avances: boolean): ReglaLider[] {
  const fabrica: Record<IdFabrica, string> = { cache: lineaCache(plat), avances: LINEA_AVANCES };
  const marca = (id: string) => (g.celular?.[id] ? { celular: g.celular[id] } : {});
  return [
    ...DE_FABRICA.map((id): ReglaLider => ({ id, texto: g[id].texto ?? fabrica[id], textoFabrica: fabrica[id], activa: id === "cache" ? g.cache.activa !== false : avances, mia: false, ...marca(id) })),
    ...g.mias.map((m): ReglaLider => ({ ...m, mia: true, ...marca(m.id) })),
  ];
}

/** `avances_vivo` del archivo que se va a escribir (sin archivo o roto, prendido). */
function leerAvances(rutaModelos?: string): boolean {
  if (!rutaModelos) return avancesVivoGuardado();
  try {
    return (JSON.parse(readFileSync(rutaModelos, "utf8")) as { avances_vivo?: unknown }).avances_vivo !== false;
  } catch {
    return true;
  }
}

export const reglasActuales = (plat: string): ReglaLider[] => reglasVista(leerReglas(), plat, avancesVivoGuardado());

/** El pedido limpio; rechaza (sin escribir nada) lo que no conoce o no vale. */
export function validarCambio(x: unknown): CambioReglas {
  const mal = () => errorT("main.modelosForma");
  if (!esObj(x) || Object.keys(x).some((k) => k !== "fabrica" && k !== "mias")) throw mal();
  const r: CambioReglas = {};
  if (x.fabrica !== undefined) {
    if (!esObj(x.fabrica)) throw mal();
    r.fabrica = {};
    for (const [id, f] of Object.entries(x.fabrica)) {
      if (!(DE_FABRICA as readonly string[]).includes(id) || !esObj(f) || Object.keys(f).some((k) => k !== "activa" && k !== "texto")) throw mal();
      if (f.activa !== undefined && typeof f.activa !== "boolean") throw mal();
      const t = f.texto === undefined || f.texto === null ? f.texto : texto(f.texto, TEXTO_FABRICA_MAX);
      if (f.texto !== undefined && f.texto !== null && t === null) throw mal();
      r.fabrica[id] = { ...(f.activa !== undefined ? { activa: f.activa as boolean } : {}), ...(t !== undefined ? { texto: t as string | null } : {}) };
    }
  }
  if (x.mias !== undefined) {
    if (!Array.isArray(x.mias) || x.mias.length > MIAS_MAX) throw mal();
    r.mias = x.mias.map((m) => {
      const v = mia(m);
      if (!v) throw mal();
      return v;
    });
    if (new Set(r.mias.map((m) => m.id)).size !== r.mias.length) throw mal();
  }
  return r;
}

type BaseReglas = { cache: { activa: boolean; texto: string }; avances: { activa: boolean; texto: string }; mias: Mia[] };

/** Lo que la pantalla veía al abrirse (`ReglaLider[]`), normalizado para mezclar cambios concurrentes. */
function leerBase(x: unknown, fabrica: Record<IdFabrica, string>): BaseReglas | null {
  if (x === undefined || x === null) return null;
  const mal = () => errorT("main.modelosForma");
  if (!Array.isArray(x) || x.length > REGLAS_MAX) throw mal();
  const vistas = new Set<string>();
  let cache = { activa: true, texto: fabrica.cache };
  let avances = { activa: true, texto: fabrica.avances };
  const mias: Mia[] = [];
  for (const r of x) {
    if (!esObj(r) || typeof r.id !== "string" || typeof r.activa !== "boolean" || vistas.has(r.id)) throw mal();
    vistas.add(r.id);
    if (r.id === "cache" || r.id === "avances") {
      const t = texto(r.texto, TEXTO_FABRICA_MAX);
      if (t === null) throw mal();
      if (r.id === "cache") cache = { activa: r.activa, texto: t };
      else avances = { activa: r.activa, texto: t };
    } else {
      const m = mia({ id: r.id, titulo: r.titulo, texto: r.texto, activa: r.activa });
      if (!m || mias.length >= MIAS_MAX) throw mal();
      mias.push(m);
    }
  }
  return { cache, avances, mias };
}

const mismaMia = (a: Mia | undefined, b: Mia | undefined): boolean =>
  a === b || (!!a && !!b && a.id === b.id && a.titulo === b.titulo && a.texto === b.texto && a.activa === b.activa);

/** Mezcla tres versiones de `mias` por id: lo que no se tocó queda como está en el disco; un choque en el mismo id se rechaza. */
function mezclarMias(base: readonly Mia[], mio: readonly Mia[], disco: readonly Mia[], choque: () => Error): Mia[] {
  const deBase = new Map(base.map((m) => [m.id, m]));
  const deMio = new Map(mio.map((m) => [m.id, m]));
  const deDisco = new Map(disco.map((m) => [m.id, m]));
  const resultado: Mia[] = [];
  const vistos = new Set<string>();
  const agregar = (m: Mia) => {
    if (vistos.has(m.id)) return;
    vistos.add(m.id);
    resultado.push(m);
  };
  for (const id of [...disco.map((m) => m.id), ...mio.map((m) => m.id)]) {
    if (vistos.has(id)) continue;
    const b = deBase.get(id);
    const m = deMio.get(id);
    const d = deDisco.get(id);
    if (mismaMia(m, b)) {
      if (d) agregar(d);
    } else if (mismaMia(d, b) || mismaMia(d, m)) {
      if (m) agregar(m);
    } else {
      throw choque();
    }
  }
  if (resultado.length > MIAS_MAX) throw errorT("main.modelosForma");
  return resultado;
}

/** Anota (o saca, sin fecha) la marca «cambiada desde el celular» de esas reglas. */
function marcar(g: Guardadas, ids: readonly string[], cuando: string | null): void {
  const m = { ...g.celular };
  for (const id of ids) {
    if (cuando) m[id] = cuando;
    else delete m[id];
  }
  // Las de reglas propias que ya no están no se arrastran.
  for (const id of Object.keys(m)) if (!(DE_FABRICA as readonly string[]).includes(id) && !g.mias.some((o) => o.id === id)) delete m[id];
  if (Object.keys(m).length) g.celular = m;
  else delete g.celular;
}

async function escribirReglas(g: Guardadas, ruta: string): Promise<void> {
  await mkdir(path.dirname(ruta), { recursive: true });
  // Si es un enlace (dotfiles), se escribe el archivo al que apunta.
  const real = await realpath(ruta).catch(() => ruta);
  const tmp = tmpModelos(real);
  try {
    const datos = { version: 1, fabrica: { cache: g.cache, avances: g.avances }, mias: g.mias, ...(g.celular ? { celular: g.celular } : {}) };
    await writeFile(tmp, JSON.stringify(datos, null, 2) + "\n", { mode: 0o600 });
    await rename(tmp, real);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

/** Para lo que cambia una regla por fuera de `guardarReglas` (los avances van también en `modelos.json`). No escribe si no hay qué marcar o sacar. */
export async function marcarReglas(ids: readonly string[], desdeCelular: boolean, ruta = rutaReglas()): Promise<void> {
  await enFilaModelos(path.resolve(ruta), async () => {
    const g = leerReglas(ruta);
    if (!desdeCelular && !ids.some((id) => g.celular?.[id])) return;
    marcar(g, ids, desdeCelular ? new Date().toISOString() : null);
    await escribirReglas(g, ruta);
  });
}

/**
 * Aplica un cambio: el archivo de reglas (atómico, 600) y, para el prendido de `avances`, `avances_vivo` de modelos.json.
 * Con `base` (las reglas que la pantalla veía al abrirse) sólo escribe lo tocado: si en otro aparato cambió otra regla, se
 * conservan las dos; si cambió la misma, se rechaza entero sin escribir nada.
 */
export async function guardarReglas(
  x: unknown,
  ruta = rutaReglas(),
  rutaModelos?: string,
  plat: string = plataformaActual(),
  base?: unknown,
  esCelular = false,
): Promise<void> {
  const c = validarCambio(x);
  const fabrica: Record<IdFabrica, string> = { cache: lineaCache(plat), avances: LINEA_AVANCES };
  const vista = leerBase(base, fabrica);
  // Desde el celular, sin lo que se veía no se sabe qué se tocó: se pisaría lo ajeno.
  if (esCelular && !vista) throw errorT("main.modelosForma");
  const choque = () => errorT(esCelular ? "main.modelosCambioEnPc" : "main.modelosCambioOtro");
  const avances = c.fabrica?.avances?.activa;
  const tocaArchivo = c.mias !== undefined || c.fabrica?.cache !== undefined || c.fabrica?.avances?.texto !== undefined;
  /** Prende o apaga los avances en modelos.json; dice si de verdad cambió. */
  const ponerAvances = async (): Promise<boolean> => {
    if (avances === undefined) return false;
    const antes = leerAvances(rutaModelos);
    await ponerAvancesVivoGuardado(avances, rutaModelos, vista?.avances.activa, esCelular);
    return antes !== avances;
  };
  const escribirArchivo = async () => {
    const g = leerReglas(ruta);
    const cambiadas = new Set<string>();
    for (const id of DE_FABRICA) {
      const f = c.fabrica?.[id];
      if (f?.texto === undefined) continue;
      const deseado = !f.texto || f.texto === fabrica[id] ? fabrica[id] : f.texto;
      const actual = g[id].texto ?? fabrica[id];
      if (vista && actual !== deseado && actual !== vista[id].texto) throw choque();
      if (deseado !== actual) cambiadas.add(id);
      // Vacío, `null` o igual al de fábrica: no se guarda nada y vuelve a valer el de fábrica (también cuando cambie).
      if (deseado === fabrica[id]) delete g[id].texto;
      else g[id].texto = deseado;
    }
    const cache = c.fabrica?.cache?.activa;
    if (cache !== undefined) {
      const actual = g.cache.activa !== false;
      if (vista && actual !== cache && actual !== vista.cache.activa) throw choque();
      if (actual !== cache) cambiadas.add("cache");
      if (cache === false) g.cache.activa = false;
      else delete g.cache.activa;
    }
    if (c.mias !== undefined) {
      const antes = new Map(g.mias.map((m) => [m.id, m]));
      g.mias = vista ? mezclarMias(vista.mias, c.mias, g.mias, choque) : c.mias;
      for (const m of g.mias) if (!mismaMia(antes.get(m.id), m)) cambiadas.add(m.id);
    }
    if (await ponerAvances()) cambiadas.add("avances");
    marcar(g, [...cambiadas], esCelular ? new Date().toISOString() : null);
    await escribirReglas(g, ruta);
  };
  if (tocaArchivo) {
    await enFilaModelos(path.resolve(ruta), escribirArchivo);
  } else if (await ponerAvances()) {
    await marcarReglas(["avances"], esCelular, ruta);
  }
}
