// Un archivo de estado que no se pisa por una mala lectura: lideres.json, preferencias.json y borradores.json. El esquema es el de
// nombres.ts (`.bak` con lo último que se escribió bien, no recordar una lectura mala), en una pieza para los tres:
//  - no está (ENOENT): vacío, y se puede escribir;
//  - roto (JSON cortado, en cero, sin forma): vale el `.bak` y, antes de escribir encima, el roto se copia a `<archivo>.bak-<fecha>`;
//  - no se pudo leer (bloqueado, EIO): se trabaja con el `.bak` o con nada, se vuelve a leer en cada uso y no se escribe hasta poder. Lo que
//    se cambió mientras tanto se junta con lo que había (`fusionar`);
//  - de otra versión: no se escribe nunca. Lo que se cambie vale hasta cerrar Trama.
// Sin `electron`: lo prueban tests/estado-fiel.test.ts y tests/borradores.test.ts.
import { copyFile, readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { nombreDeRespaldo } from "./cola-respaldo.ts";

export type DiscoFiel = {
  /** Lo que dice el archivo; `null` si no está. Cualquier otro error rechaza. */
  leer(): Promise<string | null>;
  escribir(texto: string): Promise<void>;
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

/** Las esperas (ms) antes de volver a leer un archivo que no se dejó, sólo al abrir: lo bloqueado un instante no se nota. */
const REINTENTOS_MS = [40, 160];

export function crearFiel<T>(o: OpcionesFiel<T>) {
  let estado: EstadoFiel = "fiel";
  let error: unknown = null;
  let base = "";
  let leyendo: Promise<void> | null = null;
  const dichos = new Set<string>();
  const decir = (que: EstadoFiel, e: unknown) => {
    if (dichos.has(que)) return;
    dichos.add(que);
    o.fallo?.(e);
  };

  const mirar = (leer: (() => Promise<string | null>) | undefined): Promise<Mirada<T>> =>
    leer ? leer().then((t) => mirarTexto(t, o.version, o.deJson), (e) => ({ como: "error", error: e })) : Promise.resolve({ como: "falta" });

  async function leerDisco(): Promise<{ datos: T | null; estado: EstadoFiel; error?: unknown }> {
    const p = await mirar(o.disco.leer);
    if (p.como === "bien") return { datos: p.datos, estado: "fiel" };
    const b = await mirar(o.disco.leerBak);
    const datos = b.como === "bien" ? b.datos : null;
    if (p.como === "error") return { datos, estado: "error", error: p.error };
    if (p.como === "version") return { datos, estado: "version" };
    // Sin el principal, lo que diga el respaldo: si no se deja leer o es de otra versión, tampoco se sabe qué había.
    if (b.como === "error") return { datos, estado: "error", error: b.error };
    if (b.como === "version") return { datos, estado: "version" };
    return { datos, estado: p.como === "roto" ? "roto" : "fiel" };
  }

  async function cargar(): Promise<void> {
    const antes = o.ver();
    let r = await leerDisco();
    if (antes === null) for (const ms of REINTENTOS_MS) if (r.estado === "error") (await new Promise((ok) => setTimeout(ok, ms)), (r = await leerDisco()));
    error = r.error ?? null;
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
    if (r.estado === "error") return;
    const cambio = JSON.stringify(mio) !== base;
    o.poner(o.fusionar(JSON.parse(base), mio, r.datos ?? o.vacio()));
    // Se cambió algo a ciegas: lo que había se conserva aparte antes de escribir la mezcla.
    estado = cambio && r.estado === "fiel" ? "roto" : r.estado;
  }

  /** Los datos en memoria, leídos si hace falta; tras un error de lectura, cada llamada vuelve a intentar. */
  async function datos(): Promise<T> {
    if (o.ver() === null || estado === "error") await (leyendo ??= cargar().finally(() => (leyendo = null)));
    return o.ver()!;
  }

  return {
    datos,
    /** Cómo quedó la última lectura. Sin `fiel`, lo que falta en memoria puede estar en el disco. */
    estado: (): EstadoFiel => estado,
    /** Escribe lo que hay en memoria, si no pisa nada: rechaza mientras el archivo no se deje leer. */
    async guardar(): Promise<void> {
      await datos();
      if (estado === "error") throw error;
      if (estado === "version") return;
      if (estado === "roto") {
        if (!o.disco.apartar) throw new Error("archivo roto y sin dónde apartarlo");
        await o.disco.apartar();
        estado = "fiel";
      }
      const texto = o.aTexto(o.ver()!);
      await o.disco.escribir(texto);
      // Igual a lo último que se escribió bien: si el archivo se rompe después, se vuelve a esto.
      await o.disco.escribirBak?.(texto).catch(() => {});
    },
  };
}
