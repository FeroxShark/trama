// Caché de imágenes remotas del cliente (en memoria y, con `disco`, también en disco), indexada por máquina + ruta + mtime.
// Evita transferir los mismos bytes por la red dos veces cuando la imagen no cambió en el host:
// manda `siMtime` y, si el host contesta `{ sinCambio: true, mtime }`, devuelve lo cacheado; si
// cambió el `mtime`, pisa la entrada vieja; si el archivo se borró o el host no responde, devuelve `null`.
// La miniatura del hilo (`ancho`) y la original del visor son dos entradas distintas.
import type { DiscoImagenes } from "./imagen-disco.ts";
import { esEnPc, esFalloImagen, imagenDe, type EnPc, type FalloImagen, type Imagen } from "./imagenes.ts";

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
  disco?: DiscoImagenes;
};

/** Una ruta de Privado (la bóveda, o como se ve desde adentro de su encierro). */
const DE_PRIVADO = /^\/boveda(\/|$)|[\\/]trama[\\/]boveda([\\/]|$)/i;

/**
 * ¿Puede quedar en el disco de acá? Sólo lo que el host dice que es de su zona: nada de Privado, nada de lo que dejó ver
 * sólo porque el chat lo puso (`soloChat`), y nada de un motor que no dice las medidas (0.4.8 o anterior: no avisa qué es
 * de cada cosa).
 */
function sePuedeGuardar(ruta: string, res: unknown): boolean {
  const o = res as { ancho?: unknown; soloChat?: unknown };
  return typeof o.ancho === "number" && o.soloChat !== true && !DE_PRIVADO.test(ruta);
}

export function crearCacheImagenesRemotas(opciones: OpcionesCacheImagenes = {}) {
  const maxEntradas = Math.max(1, opciones.maxEntradas ?? CACHE_REMOTA_MAX_ENTRADAS);
  const maxBytes = Math.max(1, opciones.maxBytes ?? CACHE_REMOTA_MAX_BYTES);
  /** Clave: `${maquina}\0${ruta}\0${mtime}` (en orden LRU: el más viejo primero). */
  const porClave = new Map<string, Entrada>();
  /** Último `mtime` conocido para `${maquina}\0${ruta}`. */
  const ultimoMtime = new Map<string, number>();
  /** Pedidos en curso por `${maquina}\0${ruta}` para no duplicar pedidos simultáneos. */
  const enVuelo = new Map<string, Promise<Imagen | EnPc | FalloImagen | null>>();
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

  /** Lo que ya hay de `id`: en memoria o, si no, en disco (que sube a memoria). */
  async function previa(maquina: string, variante: string): Promise<Entrada | undefined> {
    const m = ultimoMtime.get(idRuta(maquina, variante));
    const enMemoria = m !== undefined ? porClave.get(claveDe(maquina, variante, m)) : undefined;
    if (enMemoria || !opciones.disco) return enMemoria;
    const d = await opciones.disco.leer(idRuta(maquina, variante));
    const img = d && imagenDe(d);
    if (!d || !img) return undefined;
    guardar(maquina, variante, d.mtime, img);
    return { maquina, ruta: variante, mtime: d.mtime, img };
  }

  function olvidar(maquina: string, variante: string) {
    const m = ultimoMtime.get(idRuta(maquina, variante));
    if (m !== undefined) borrarClave(claveDe(maquina, variante, m));
    void opciones.disco?.borrar(idRuta(maquina, variante));
  }

  /**
   * `chat`: quién la pide; el host contesta según el chat, así que dos a la vez no comparten la respuesta.
   * `ancho`: la miniatura del hilo; sin él, la original. Si el host no achicó (GIF, una chica, un motor viejo), lo que
   * mandó es la original y sirve para las dos.
   */
  function obtener(maquina: string, ruta: string, pedir: (siMtime?: number) => Promise<unknown>, chat = "", ancho = 0): Promise<Imagen | EnPc | FalloImagen | null> {
    const chica = ancho ? `${ruta}\0${ancho}` : null;
    const vuelo = `${idRuta(maquina, chica ?? ruta)}\0${chat}`;
    const pendiente = enVuelo.get(vuelo);
    if (pendiente) return pendiente;

    const tarea = (async (): Promise<Imagen | EnPc | FalloImagen | null> => {
      let variante = chica ?? ruta;
      let prev = chica ? await previa(maquina, chica) : undefined;
      if (!prev) {
        prev = await previa(maquina, ruta);
        if (prev) variante = ruta;
      }
      let res: unknown;
      try {
        res = await pedir(prev?.mtime);
      } catch {
        return null;
      }
      if (esSinCambio(res) && prev && res.mtime === prev.mtime) {
        // Mueve la entrada al final (LRU) sin tocar los bytes.
        const clave = claveDe(maquina, variante, prev.mtime);
        if (porClave.delete(clave)) porClave.set(clave, prev);
        return prev.img;
      }
      const img = esEnPc(res) || esFalloImagen(res) ? null : imagenDe(res);
      if (!img) {
        // Ya no se ve (se borró, o quedó fuera de la zona): no queda copia de ninguna de las dos.
        olvidar(maquina, ruta);
        if (chica) olvidar(maquina, chica);
        return esEnPc(res) ? { enPc: true } : esFalloImagen(res) ? { motivo: res.motivo } : null;
      }
      const destino = (res as { miniatura?: unknown }).miniatura === true && chica ? chica : ruta;
      const mtime = mtimeDe(res);
      if (mtime === null) {
        olvidar(maquina, variante);
        return img;
      }
      if (variante !== destino) olvidar(maquina, variante);
      guardar(maquina, destino, mtime, img);
      if (sePuedeGuardar(ruta, res)) void opciones.disco?.guardar(idRuta(maquina, destino), { mtime, tipo: img.tipo, datos: img.datos });
      else void opciones.disco?.borrar(idRuta(maquina, destino));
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
