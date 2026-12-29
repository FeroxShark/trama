// Un archivo de estado que no se pisa por una mala lectura: lideres.json, preferencias.json y borradores.json. El esquema es el de
// nombres.ts (`.bak` con lo último que se escribió bien, no recordar una lectura mala), en una pieza para los tres:
//  - no está (ENOENT): vacío, y se puede escribir, pero queda en duda: pudo faltar un instante (otro programa lo movió o lo tenía tomado).
//    Se crea sin pisar (`crear`) y, antes de cada guardado de esa sesión, se mira si volvió: lo que traiga se junta;
//  - roto (JSON cortado, en cero, sin forma): vale el `.bak` y, antes de escribir encima, el roto se copia a `<archivo>.bak-<fecha>`;
//  - no se pudo leer (bloqueado, EIO): se trabaja con el `.bak` o con nada, se vuelve a leer en cada uso y no se escribe hasta poder. Lo que
//    se cambió mientras tanto se junta con lo que había (`fusionar`);
//  - de otra versión: no se escribe nunca. Lo que se cambie vale hasta cerrar Trama.
// Sin `electron`: lo prueban tests/estado-fiel.test.ts y tests/borradores.test.ts.
import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { nombreDeRespaldo } from "./cola-respaldo.ts";

export type DiscoFiel = {
  /** Lo que dice el archivo; `null` si no está. Cualquier otro error rechaza. */
  leer(): Promise<string | null>;
  escribir(texto: string): Promise<void>;
  /** Como `escribir`, para un archivo que no estaba: si apareció mientras tanto rechaza con EEXIST y no lo toca. */
  crear?(texto: string): Promise<void>;
  leerBak?(): Promise<string | null>;
  escribirBak?(texto: string): Promise<void>;
  /** Copia el archivo tal cual está a un lado. Sin esto, uno roto no se pisa. */
  apartar?(): Promise<void>;
  /** ¿Hay una copia apartada de los últimos `dias`? */
  apartado?(dias: number): Promise<boolean>;
};

/** El texto de `archivo`, o `null` si no está. */
export const leerSiEsta = (archivo: string): Promise<string | null> =>
  readFile(archivo, "utf8").catch((e: NodeJS.ErrnoException) => {
    if (e?.code === "ENOENT") return null;
    throw e;
  });

/** Copia `archivo` a `<archivo>.bak-<fecha>`; que no esté no es un error. */
export const apartar = (archivo: string): Promise<void> =>
  copyFile(archivo, nombreDeRespaldo(archivo)).catch((e: NodeJS.ErrnoException) => {
    if (e?.code !== "ENOENT") throw e;
  });

/** El disco de verdad: `archivo`, su `.bak` y sus copias apartadas. */
export function discoFiel(archivo: string, escribir: (archivo: string, texto: string) => Promise<void>, escribirBak = escribir): DiscoFiel {
  const bak = `${archivo}.bak`;
  return {
    leer: () => leerSiEsta(archivo),
    escribir: (texto) => escribir(archivo, texto),
    async crear(texto) {
      await mkdir(path.dirname(archivo), { recursive: true });
      await writeFile(archivo, texto, { flag: "wx", flush: true });
    },
    leerBak: () => leerSiEsta(bak),
    escribirBak: (texto) => escribirBak(bak, texto),
    apartar: () => apartar(archivo),
    async apartado(dias) {
      const dir = path.dirname(archivo);
      const desde = Date.now() - dias * 86_400_000;
      for (const n of await readdir(dir)) if (n.startsWith(`${path.basename(bak)}-`) && (await stat(path.join(dir, n))).mtimeMs >= desde) return true;
      return false;
    },
  };
}

type Mirada<T> = { como: "bien"; datos: T } | { como: "falta" | "roto" | "version" } | { como: "error"; error: unknown };

/** Qué es un texto guardado. `deJson` recibe el JSON de la versión pedida: `null` si no tiene la forma. */
export function mirarTexto<T>(crudo: string | null, version: number, deJson: (j: any) => T | null): Mirada<T> {
  if (crudo === null) return { como: "falta" };
  let j: any;
  try {
    j = JSON.parse(crudo);
  } catch {
    return { como: "roto" };
  }
  if (j?.version !== undefined && j.version !== version) return { como: "version" };
  const datos = j?.version === version ? deJson(j) : null;
  return datos === null ? { como: "roto" } : { como: "bien", datos };
}

const objeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Lo del disco con lo que se cambió en memoria sin haberlo podido leer: clave por clave, lo que en `mio` es distinto de `base` (de donde se
 * partió) gana; lo demás es lo del disco. `hondo`: también dentro de cada objeto.
 */
export function fusionarClaves<T extends object>(base: T, mio: T, disco: T, hondo = false): T {
  const [b, m, d] = [base, mio, disco] as Record<string, unknown>[];
  const r: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(d), ...Object.keys(m)])) {
    const v =
      JSON.stringify(b[k]) === JSON.stringify(m[k]) ? d[k]
      : hondo && objeto(m[k]) && objeto(d[k]) ? fusionarClaves(objeto(b[k]) ? b[k] : {}, m[k], d[k], true)
      : m[k];
    if (v !== undefined) r[k] = v;
  }
  return r as T;
}

export type EstadoFiel = "fiel" | "roto" | "error" | "version";

export type OpcionesFiel<T> = {
  disco: DiscoFiel;
  version: number;
  deJson: (j: any) => T | null;
  aTexto: (datos: T) => string;
  vacio: () => T;
  fusionar: (base: T, mio: T, disco: T) => T;
  /** La copia en memoria vive en el módulo que la usa: acá se la lee y se la pone. */
  ver: () => T | null;
  poner: (datos: T) => void;
  /** Un problema de lectura, una vez por cada tipo (el log). */
  fallo?: (e: unknown) => void;
};

/** Las esperas (ms) antes de volver a leer: al abrir, uno que no se dejó; siempre, uno que existía y no está. */
const REINTENTOS_MS = [40, 160];

export function crearFiel<T>(o: OpcionesFiel<T>) {
  let estado: EstadoFiel = "fiel";
  let error: unknown = null;
  let base = "";
  let leyendo: Promise<void> | null = null;
  /** Al leerlo no estaba: puede volver con lo de antes. Dura hasta que vuelva o se cierre Trama. */
  let dudoso = false;
  /** Además hay señales de que existía: antes dio otro error, o está su respaldo. */
  let existia = false;
  /** En la última mirada no estaba: se escribe con `crear`. */
  let ausente = false;
  /** Los últimos textos que se mandaron a escribir: encontrarlos en el disco no es que haya vuelto lo de antes. */
  let escritos: string[] = [];
  const dichos = new Set<string>();
  const decir = (que: EstadoFiel, e: unknown) => {
    if (dichos.has(que)) return;
    dichos.add(que);
    o.fallo?.(e);
  };

  const mirar = async (leer: (() => Promise<string | null>) | undefined): Promise<Mirada<T> & { texto: string | null }> => {
    try {
      const texto = leer ? await leer() : null;
      return { ...mirarTexto(texto, o.version, o.deJson), texto };
    } catch (error) {
      return { como: "error", error, texto: null };
    }
  };

  /** `texto`: de dónde salieron los `datos`. `falta`: el principal no está. */
  async function leerDisco(): Promise<{ datos: T | null; texto: string | null; falta: boolean; estado: EstadoFiel; error?: unknown }> {
    const p = await mirar(o.disco.leer);
    if (p.como === "bien") return { datos: p.datos, texto: p.texto, falta: false, estado: "fiel" };
    const b = await mirar(o.disco.leerBak);
    const r = { datos: b.como === "bien" ? b.datos : null, texto: b.texto, falta: p.como === "falta" };
    if (p.como === "error") return { ...r, estado: "error", error: p.error };
    if (p.como === "version") return { ...r, estado: "version" };
    // Sin el principal, lo que diga el respaldo: si no se deja leer o es de otra versión, tampoco se sabe qué había.
    if (b.como === "error") return { ...r, estado: "error", error: b.error };
    if (b.como === "version") return { ...r, estado: "version" };
    return { ...r, estado: p.como === "roto" ? "roto" : "fiel" };
  }

  async function cargar(): Promise<void> {
    const antes = o.ver();
    let r = await leerDisco();
    for (const ms of REINTENTOS_MS) {
      if (r.estado === "error") existia = true;
      // Uno que nunca existió no espera; uno que existía y ahora no está se mira unas veces más antes de darlo por ausente.
      const volvera = r.falta && (existia || r.texto !== null || escritos.length > 0);
      if (!volvera && !(antes === null && r.estado === "error")) break;
      await new Promise((ok) => setTimeout(ok, ms));
      r = await leerDisco();
    }
    error = r.error ?? null;
    ausente = r.falta;
    if (r.falta) dudoso = true;
    if (r.estado === "error" || (r.falta && r.texto !== null && !escritos.includes(r.texto))) existia = true;
    if (r.estado === "error") decir("error", r.error);
    if (r.estado === "roto") decir("roto", new Error(`archivo roto: ${r.datos ? "vale el respaldo" : "no hay respaldo"}`));
    if (r.estado === "version") decir("version", new Error("archivo de otra versión: no se escribe"));
    const mio = o.ver();
    if (mio === null) {
      const datos = r.datos ?? o.vacio();
      base = JSON.stringify(datos);
      o.poner(datos);
      estado = r.estado;
      return;
    }
    // Sin nada que juntar (no se pudo leer, no hay nada sano o es lo que escribimos nosotros), lo de memoria queda como está.
    if (r.estado === "error" || r.datos === null || (r.texto !== null && escritos.includes(r.texto))) return void (estado = r.estado);
    const cambio = JSON.stringify(mio) !== base;
    o.poner(o.fusionar(JSON.parse(base), mio, r.datos));
    base = JSON.stringify(r.datos);
    if (!r.falta) dudoso = false;
    // Se cambió algo a ciegas: lo que había se conserva aparte antes de escribir la mezcla.
    estado = cambio && r.estado === "fiel" ? "roto" : r.estado;
  }

  /** Los datos en memoria, leídos si hace falta; tras un error de lectura, cada llamada vuelve a intentar. */
  async function datos(): Promise<T> {
    if (o.ver() === null || estado === "error") await releer();
    return o.ver()!;
  }
  const releer = (): Promise<void> => (leyendo ??= cargar().finally(() => (leyendo = null)));

  /** `false`: apareció uno mientras se lo creaba, hay que volver a mirar. `pisar`: ya se miró y sigue sin poder leerse como un archivo (un enlace a nada). */
  async function escribir(texto: string, pisar: boolean): Promise<boolean> {
    escritos = [...escritos.slice(-1), texto];
    if (!ausente || pisar || !o.disco.crear) await o.disco.escribir(texto);
    else
      try {
        await o.disco.crear(texto);
      } catch (e) {
        if ((e as NodeJS.ErrnoException)?.code === "EEXIST") return false;
        throw e;
      }
    ausente = false;
    return true;
  }

  return {
    datos,
    /** Cómo quedó la última lectura. Sin `fiel`, lo que falta en memoria puede estar en el disco. */
    estado: (): EstadoFiel => estado,
    /** ¿Lo de memoria es todo lo que había? Con el archivo ausente se mira otra vez, y si hay señales de que existía es que no. */
    async completo(): Promise<boolean> {
      if (!dudoso) return estado === "fiel";
      if (existia) return false;
      await releer();
      return dudoso && !existia && estado === "fiel";
    },
    /** Escribe lo que hay en memoria, si no pisa nada: rechaza mientras el archivo no se deje leer. */
    async guardar(): Promise<void> {
      await datos();
      let texto = "";
      for (let vuelta = 0; ; vuelta++) {
        if (dudoso) await releer();
        if (estado === "error") throw error;
        if (estado === "version") return;
        if (estado === "roto") {
          if (!o.disco.apartar) throw new Error("archivo roto y sin dónde apartarlo");
          await o.disco.apartar();
          estado = "fiel";
        }
        texto = o.aTexto(o.ver()!);
        if (await escribir(texto, vuelta > 0)) break;
      }
      // Igual a lo último que se escribió bien: si el archivo se rompe después, se vuelve a esto.
      await o.disco.escribirBak?.(texto).catch(() => {});
    },
  };
}
