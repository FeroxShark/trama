// Caché en memoria de imágenes remotas del cliente, indexada por máquina + ruta + mtime.
// Evita transferir los mismos bytes por la red dos veces cuando la imagen no cambió en el host:
// manda `siMtime` y, si el host contesta `{ sinCambio: true, mtime }`, devuelve lo cacheado; si
// cambió el `mtime`, pisa la entrada vieja; si el archivo se borró o el host no responde, devuelve `null`.
import { esEnPc, imagenDe, type EnPc, type Imagen } from "./imagenes.ts";

/** Cuántas imágenes remotas como máximo se guardan en memoria. */
export const CACHE_REMOTA_MAX_ENTRADAS = 48;
/** Tope total en memoria (caracteres de base64) de las imágenes remotas cacheadas. */
export const CACHE_REMOTA_MAX_BYTES = 32 * 1024 * 1024;

type Entrada = {
  maquina: string;
  ruta: string;
  mtime: number;
  img: Imagen;
};

type RespuestaSinCambio = { sinCambio: true; mtime: number };

function esSinCambio(x: unknown): x is RespuestaSinCambio {
  const o = x as { sinCambio?: unknown; mtime?: unknown } | null;
  return !!o && typeof o === "object" && o.sinCambio === true && typeof o.mtime === "number" && Number.isFinite(o.mtime);
}

function mtimeDe(x: unknown): number | null {
  const m = (x as { mtime?: unknown } | null)?.mtime;
  return typeof m === "number" && Number.isFinite(m) ? m : null;
}

export type OpcionesCacheImagenes = {
  maxEntradas?: number;
  maxBytes?: number;
};

export function crearCacheImagenesRemotas(opciones: OpcionesCacheImagenes = {}) {
  const maxEntradas = Math.max(1, opciones.maxEntradas ?? CACHE_REMOTA_MAX_ENTRADAS);
  const maxBytes = Math.max(1, opciones.maxBytes ?? CACHE_REMOTA_MAX_BYTES);
  /** Clave: `${maquina}\0${ruta}\0${mtime}` (en orden LRU: el más viejo primero). */
  const porClave = new Map<string, Entrada>();
  /** Último `mtime` conocido para `${maquina}\0${ruta}`. */
  const ultimoMtime = new Map<string, number>();
  /** Pedidos en curso por `${maquina}\0${ruta}` para no duplicar pedidos simultáneos. */
  const enVuelo = new Map<string, Promise<Imagen | EnPc | null>>();
  let bytes = 0;

  const idRuta = (maquina: string, ruta: string) => `${maquina}\0${ruta}`;
  const claveDe = (maquina: string, ruta: string, mtime: number) => `${maquina}\0${ruta}\0${mtime}`;

  function borrarClave(clave: string) {
    const e = porClave.get(clave);
    if (!e) return;
    porClave.delete(clave);
    bytes = Math.max(0, bytes - e.img.datos.length);
    const id = idRuta(e.maquina, e.ruta);
    if (ultimoMtime.get(id) === e.mtime) ultimoMtime.delete(id);
  }

  function guardar(maquina: string, ruta: string, mtime: number, img: Imagen) {
    const id = idRuta(maquina, ruta);
    const mPrev = ultimoMtime.get(id);
    if (mPrev !== undefined) borrarClave(claveDe(maquina, ruta, mPrev));
    if (img.datos.length > maxBytes) return;
    while (porClave.size >= maxEntradas || (porClave.size > 0 && bytes + img.datos.length > maxBytes)) {
      const vieja = porClave.keys().next().value;
      if (vieja === undefined) break;
      borrarClave(vieja);
    }
    const clave = claveDe(maquina, ruta, mtime);
    porClave.set(clave, { maquina, ruta, mtime, img });
    ultimoMtime.set(id, mtime);
    bytes += img.datos.length;
  }

  /** `chat`: quién la pide; el host contesta según el chat, así que dos a la vez no comparten la respuesta. */
  function obtener(maquina: string, ruta: string, pedir: (siMtime?: number) => Promise<unknown>, chat = ""): Promise<Imagen | EnPc | null> {
    const id = idRuta(maquina, ruta);
    const vuelo = `${id}\0${chat}`;
    const pendiente = enVuelo.get(vuelo);
    if (pendiente) return pendiente;

    const mPrev = ultimoMtime.get(id);
    const clavePrev = mPrev !== undefined ? claveDe(maquina, ruta, mPrev) : null;
    const prev = clavePrev ? porClave.get(clavePrev) : undefined;

    const tarea = (async (): Promise<Imagen | EnPc | null> => {
      let res: unknown;
      try {
        res = await pedir(prev?.mtime);
      } catch {
        return null;
      }
      if (esSinCambio(res) && prev && res.mtime === prev.mtime && clavePrev) {
        // Mueve la entrada al final (LRU) sin tocar los bytes.
        porClave.delete(clavePrev);
        porClave.set(clavePrev, prev);
        return prev.img;
      }
      if (esEnPc(res)) {
        if (clavePrev) borrarClave(clavePrev);
        return { enPc: true };
      }
      const img = imagenDe(res);
      if (!img) {
        if (clavePrev) borrarClave(clavePrev);
        return null;
      }
      const mtime = mtimeDe(res);
      if (mtime !== null) {
        guardar(maquina, ruta, mtime, img);
      } else if (clavePrev) {
        borrarClave(clavePrev);
      }
      return img;
    })().finally(() => {
      if (enVuelo.get(vuelo) === tarea) enVuelo.delete(vuelo);
    });

    enVuelo.set(vuelo, tarea);
    return tarea;
  }

  return {
    obtener,
    tamano: () => porClave.size,
    bytes: () => bytes,
    claves: () => [...porClave.keys()],
  };
}
