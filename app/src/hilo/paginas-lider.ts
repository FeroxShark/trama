// Caché en memoria y instantánea liviana en disco de las últimas páginas vistas de cada líder,
// más las funciones puras para combinar páginas parciales y pegar las imágenes que llegan después.
// Así volver a un chat (o abrirlo tras recargar) pinta al instante lo último visto mientras se actualiza.
import type { Herramienta, ImagenesDeMensaje, Mensaje, RespuestaHilo, Tokens } from "../datos/contrato";
import { recientes } from "../datos/recientes.ts";
import type { CacheDe } from "./aviso-cambio.ts";
import { juntar } from "./turnos.ts";

export type PaginaLider = {
  mensajes: Mensaje[];
  desde: number;
  total: number;
  usage: Tokens | null;
  transcript: string | null;
  compactada?: boolean;
  cacheDe?: CacheDe;
  dejo?: number;
  parcial?: boolean;
  colaInicio?: number;
};

/** Máximo de mensajes recordados en memoria por chat (lo más viejo se vuelve a pedir al subir). */
export const RECORDADOS_MEM = 200;
/** Máximo de chats y mensajes que se guardan livianos en localStorage (sólo texto, sin base64). */
export const MAX_DISCO_CHATS = 8;
export const MAX_DISCO_MENSAJES = 30;
/** Tope de texto por campo en la instantánea de disco para no inflar localStorage. */
const MAX_TEXTO_DISCO = 8_000;
const MAX_RESULTADO_DISCO = 2_000;
export const CLAVE_DISCO = "trama:conv-ultimas:v1";

type Img = { tipo: string; datos: string; pendiente?: true };

const esReal = (im: Img) => !im.pendiente && !!im.datos;
const hayPendiente = (imgs?: readonly Img[]) => !!imgs?.some((im) => !esReal(im));
const diferir = (im: Img): Img => ({ tipo: im.tipo, datos: "", pendiente: true });

/** ¿Algún mensaje de la lista todavía tiene imágenes en espera? */
export function tieneImagenesPendientes(mensajes: readonly Mensaje[]): boolean {
  return mensajes.some((m) => hayPendiente(m.imagenes) || !!m.det?.some((d) => hayPendiente(d.resultado?.imagenes)));
}

/** Pega las imágenes reales llegadas por `soloImagenes` sobre los mensajes ya pintados (por `uuid` o por índice `i`). */
export function aplicarImagenes(mensajes: Mensaje[], lista: readonly ImagenesDeMensaje[]): Mensaje[] {
  if (!lista.length || !mensajes.length) return mensajes;
  const porUuid = new Map<string, ImagenesDeMensaje>();
  const porI = new Map<number, ImagenesDeMensaje>();
  for (const e of lista) {
    if (e.uuid) porUuid.set(e.uuid, e);
    porI.set(e.i, e);
  }
  let cambio = false;
  const out = mensajes.map((m) => {
    const e = (m.uuid ? porUuid.get(m.uuid) : undefined) ?? porI.get(m.i);
    if (!e) return m;
    let imagenes = m.imagenes;
    let det = m.det;
    let toco = false;
    if (e.imagenes?.length) {
      imagenes = e.imagenes;
      toco = true;
    }
    if (e.det && det?.length) {
      let tocoDet = false;
      const nuevoDet = det.map((d, k) => {
        const imgs = e.det?.[d.id ?? `#${k}`];
        if (!imgs?.length || !d.resultado) return d;
        tocoDet = true;
        return { ...d, resultado: { ...d.resultado, imagenes: imgs } };
      });
      if (tocoDet) {
        det = nuevoDet;
        toco = true;
      }
    }
    if (!toco) return m;
    cambio = true;
    return { ...m, ...(imagenes ? { imagenes } : {}), ...(det ? { det } : {}) };
  });
  return cambio ? out : mensajes;
}

/**
 * Al refrescar una página con `sinImagenes: true`, conserva las imágenes reales ya cargadas en memoria para los mismos mensajes:
 * evita que las miniaturas parpadeen a marcador y ahorra volver a bajar las mismas fotos si nada cambió.
 */
export function conservarImagenes(nuevos: Mensaje[], previos: readonly Mensaje[], porIndice: boolean): { mensajes: Mensaje[]; faltan: boolean } {
  if (!nuevos.length || !previos.length) return { mensajes: nuevos, faltan: tieneImagenesPendientes(nuevos) };
  const porUuid = new Map<string, Mensaje>();
  const porI = new Map<number, Mensaje>();
  for (const m of previos) {
    if (m.uuid) porUuid.set(m.uuid, m);
    if (porIndice) porI.set(m.i, m);
  }
  let cambio = false;
  const out = nuevos.map((m) => {
    const prev = (m.uuid ? porUuid.get(m.uuid) : undefined) ?? (porIndice ? porI.get(m.i) : undefined);
    if (!prev) return m;
    let imagenes = m.imagenes;
    let det = m.det;
    let toco = false;
    if (hayPendiente(imagenes) && prev.imagenes?.length === imagenes!.length && prev.imagenes.every(esReal)) {
      imagenes = prev.imagenes;
      toco = true;
    }
    if (det?.some((d) => hayPendiente(d.resultado?.imagenes)) && prev.det?.length) {
      const prevPorClave = new Map<string, Herramienta>();
      prev.det.forEach((d, k) => prevPorClave.set(d.id ?? `#${k}`, d));
      let tocoDet = false;
      const nuevoDet = det.map((d, k) => {
        const imgs = d.resultado?.imagenes;
        if (!hayPendiente(imgs)) return d;
        const pd = prevPorClave.get(d.id ?? `#${k}`);
        const pimgs = pd?.resultado?.imagenes;
        if (pimgs?.length === imgs!.length && pimgs.every(esReal)) {
          tocoDet = true;
          return { ...d, resultado: { ...d.resultado!, imagenes: pimgs } };
        }
        return d;
      });
      if (tocoDet) {
        det = nuevoDet;
        toco = true;
      }
    }
    if (!toco) return m;
    cambio = true;
    return { ...m, ...(imagenes ? { imagenes } : {}), ...(det ? { det } : {}) };
  });
  const res = cambio ? out : nuevos;
  return { mensajes: res, faltan: tieneImagenesPendientes(res) };
}

/** ¿Las dos páginas comparten el mismo origen de índices `i`? */
export function mismoEspacio(a: Pick<PaginaLider, "parcial" | "colaInicio">, b: Pick<RespuestaHilo, "parcial" | "colaInicio">): boolean {
  if (!a.parcial && !b.parcial) return true;
  if (a.parcial && b.parcial) return a.colaInicio !== undefined && a.colaInicio === b.colaInicio;
  return false;
}

/** Combina una página fresca (últimos mensajes) con lo que ya se veía, sin mezclar índices parciales con reales. */
export function combinarPagina(previa: PaginaLider | null, nueva: RespuestaHilo): { pagina: PaginaLider; faltanImagenes: boolean } {
  const mismo = !!previa && mismoEspacio(previa, nueva);
  const { mensajes: conImgs, faltan } = previa
    ? conservarImagenes(nueva.mensajes, previa.mensajes, mismo)
    : { mensajes: nueva.mensajes, faltan: Boolean(nueva.imagenesPendientes) || tieneImagenesPendientes(nueva.mensajes) };
  const empalma = mismo && nueva.desde <= previa!.total;
  const mensajes = empalma ? juntar(previa!.mensajes, conImgs) : conImgs;
  const desde = empalma ? Math.min(previa!.desde, nueva.desde) : nueva.desde;
  const pagina: PaginaLider = {
    mensajes,
    desde,
    total: nueva.total,
    usage: nueva.usage,
    transcript: nueva.transcript,
    compactada: nueva.compactada,
    dejo: nueva.dejo,
    cacheDe: nueva.cacheDe,
    ...(nueva.parcial ? { parcial: true, ...(nueva.colaInicio !== undefined ? { colaInicio: nueva.colaInicio } : {}) } : {}),
  };
  return { pagina, faltanImagenes: Boolean(nueva.imagenesPendientes) && faltan };
}

/** Ancla del primer mensaje con `uuid` para pasar de índices parciales a reales al subir (`anterior`). */
export function anclaAnterior(pag: PaginaLider): { parcial: true; antesUuid?: string; antesOffset?: number; parcialTotal: number } {
  const k = pag.mensajes.findIndex((m) => !!m.uuid);
  return {
    parcial: true,
    ...(k >= 0 ? { antesUuid: pag.mensajes[k]!.uuid, ...(k > 0 ? { antesOffset: k } : {}) } : {}),
    parcialTotal: pag.total,
  };
}

/** Antepone una página anterior (`anterior()`), aplicando `desplazamiento` si se pasó de lectura parcial a completa. */
export function anteponerPagina(previa: PaginaLider, anterior: RespuestaHilo): { pagina: PaginaLider; desplazamiento: number; faltanImagenes: boolean } {
  const d = typeof anterior.desplazamiento === "number" ? anterior.desplazamiento : 0;
  const existentes = d !== 0 ? previa.mensajes.map((m) => ({ ...m, i: m.i + d })) : previa.mensajes;
  const mensajes = juntar(anterior.mensajes, existentes);
  const desde = Math.min(previa.desde + d, anterior.desde);
  const total = Math.max(previa.total + d, anterior.total);
  const pagina: PaginaLider = {
    ...previa,
    mensajes,
    desde,
    total,
    ...(anterior.parcial ? { parcial: true, ...(anterior.colaInicio !== undefined ? { colaInicio: anterior.colaInicio } : {}) } : { parcial: undefined, colaInicio: undefined }),
  };
  return { pagina, desplazamiento: d, faltanImagenes: Boolean(anterior.imagenesPendientes) && tieneImagenesPendientes(anterior.mensajes) };
}

/** Recorta una página para guardarla en disco (localStorage): últimos mensajes, sin base64 y textos acotados. */
function adelgazarParaDisco(pag: PaginaLider): PaginaLider {
  const cola = pag.mensajes.slice(-MAX_DISCO_MENSAJES).map((m): Mensaje => ({
    ...m,
    texto: m.texto.length > MAX_TEXTO_DISCO ? m.texto.slice(0, MAX_TEXTO_DISCO) : m.texto,
    ...(m.pensado ? { pensado: m.pensado.length > MAX_TEXTO_DISCO ? m.pensado.slice(0, MAX_TEXTO_DISCO) : m.pensado } : {}),
    ...(m.imagenes?.length ? { imagenes: m.imagenes.map(diferir) } : {}),
    ...(m.det?.length
      ? {
          det: m.det.map((d) =>
            d.resultado
              ? {
                  ...d,
                  resultado: {
                    ...d.resultado,
                    texto: d.resultado.texto.length > MAX_RESULTADO_DISCO ? d.resultado.texto.slice(0, MAX_RESULTADO_DISCO) : d.resultado.texto,
                    ...(d.resultado.imagenes?.length ? { imagenes: d.resultado.imagenes.map(diferir) } : {}),
                  },
                }
              : d,
          ),
        }
      : {}),
  }));
  return {
    ...pag,
    mensajes: cola,
    desde: cola.length ? cola[0]!.i : pag.desde,
  };
}

function recortarMemoria(pag: PaginaLider): PaginaLider {
  const sobra = Math.max(0, pag.mensajes.length - RECORDADOS_MEM);
  if (!sobra) return pag;
  const mensajes = pag.mensajes.slice(sobra);
  return { ...pag, mensajes, desde: mensajes[0]!.i };
}

type Disco = Record<string, PaginaLider>;

export function crearAlmacenPaginas(storage: Pick<Storage, "getItem" | "setItem"> | null = null) {
  const mem = recientes<PaginaLider>(8, 800, (p) => p.mensajes.length);
  const oyentes = new Map<string, Set<() => void>>();
  const abiertos = new Map<string, number>();

  const leerDisco = (): Disco => {
    if (!storage) return {};
    try {
      const crudo = storage.getItem(CLAVE_DISCO);
      if (!crudo) return {};
      const parsed = JSON.parse(crudo);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Disco) : {};
    } catch {
      return {};
    }
  };

  const guardarDisco = (sid: string, pag: PaginaLider) => {
    if (!storage) return;
    try {
      const mapa = leerDisco();
      delete mapa[sid];
      mapa[sid] = adelgazarParaDisco(pag);
      const claves = Object.keys(mapa);
      while (claves.length > MAX_DISCO_CHATS) {
        const vieja = claves.shift()!;
        delete mapa[vieja];
      }
      storage.setItem(CLAVE_DISCO, JSON.stringify(mapa));
    } catch {
      // Cuota llena o modo privado: la caché en memoria alcanza igual.
    }
  };

  const avisar = (sid: string) => {
    oyentes.get(sid)?.forEach((fn) => fn());
  };

  return {
    ver(sid: string, conDisco = true): PaginaLider | undefined {
      const m = mem.ver(sid);
      if (m) return m;
      if (!conDisco) return undefined;
      const d = leerDisco()[sid];
      return d && Array.isArray(d.mensajes) ? d : undefined;
    },
    poner(sid: string, pag: PaginaLider, conDisco = true): void {
      const limpia = recortarMemoria(pag);
      mem.poner(sid, limpia);
      if (conDisco) guardarDisco(sid, limpia);
      avisar(sid);
    },
    suscribir(sid: string, fn: () => void): () => void {
      let s = oyentes.get(sid);
      if (!s) oyentes.set(sid, (s = new Set()));
      s.add(fn);
      return () => {
        s.delete(fn);
        if (!s.size) oyentes.delete(sid);
      };
    },
    /** Marca que `ChatLider` está montado para `sid` (así Misión toma sus imágenes de acá sin pedir otra vez el transcript). */
    abrir(sid: string): () => void {
      abiertos.set(sid, (abiertos.get(sid) ?? 0) + 1);
      return () => {
        const n = (abiertos.get(sid) ?? 1) - 1;
        if (n <= 0) abiertos.delete(sid);
        else abiertos.set(sid, n);
      };
    },
    estaAbierto(sid: string): boolean {
      return (abiertos.get(sid) ?? 0) > 0;
    },
  };
}

const storageGlobal = (): Pick<Storage, "getItem" | "setItem"> | null => {
  try {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

export const paginasLider = crearAlmacenPaginas(storageGlobal());
