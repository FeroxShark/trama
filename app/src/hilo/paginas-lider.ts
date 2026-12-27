// Memoria única (RAM + instantánea liviana en disco) de las últimas páginas vistas de cada líder,
// más las funciones puras para combinar páginas parciales y pegar las imágenes que llegan después.
// Así volver a un chat, abrir/cerrar Flujo, plegar un panel o recargar la app pinta al instante
// lo último visto mientras se pone al día. Puro: lo prueba `tests/paginas-lider.test.ts`.
import type { Herramienta, ImagenesDeMensaje, Mensaje, RespuestaHilo, RespuestaImagenes, Tokens } from "../datos/contrato";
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
  /** Salió de la copia recortada del disco (textos cortados, sin fotos): lo nuevo la reemplaza, nunca se le suma. */
  deDisco?: true;
};

/** Máximo de mensajes recordados en memoria por chat (lo anterior se vuelve a pedir al subir). */
export const RECORDADOS = 200;
export const RECORDADOS_MEM = RECORDADOS;
/** Cuántas letras de una foto (base64) pesan como un mensaje en el tope de RAM. */
const FOTO_POR_MENSAJE = 50_000;
/** Máximo de chats y mensajes que se guardan livianos en localStorage (sólo texto, sin base64). */
export const MAX_DISCO_CHATS = 8;
export const MAX_DISCO_MENSAJES = 30;
/** Tope duro en bytes UTF-8 de todo lo guardado en localStorage bajo `CLAVE_DISCO`. */
export const MAX_DISCO_BYTES = 512 * 1024;
/** Topes por campo en la instantánea de disco para no inflar localStorage. */
const MAX_TEXTO_DISCO = 8_000;
const MAX_RESULTADO_DISCO = 2_000;
const MAX_ENTRADA_DISCO = 500;
const MAX_DET_DISCO = 40;
const MAX_HERRAMIENTA_DISCO = 200;
export const CLAVE_DISCO = "trama:conv-ultimas:v1";

type Img = { tipo: string; datos: string; pendiente?: true };
type ConMensajes = { mensajes: Mensaje[]; desde: number };
type Almacenamiento = Pick<Storage, "getItem" | "setItem"> & Partial<Pick<Storage, "removeItem">>;

const esReal = (im: Img) => !im.pendiente && !!im.datos;
const hayPendiente = (imgs?: readonly Img[]) => !!imgs?.some((im) => !esReal(im));
const diferir = (im: Img): Img => ({ tipo: im.tipo, datos: "", pendiente: true });
const deFotos = (fotos: readonly { datos: string }[] | undefined): number => (fotos ?? []).reduce((n, f) => n + (f.datos?.length ?? 0), 0);
const encoder = new TextEncoder();
const bytesUtf8 = (s: string): number => encoder.encode(s).length;

/** Peso en RAM de una página: cada mensaje cuenta 1 y cada ~50 KB de foto en base64 suma 1. */
export function pesoDe(p: Pick<ConMensajes, "mensajes">): number {
  let letras = 0;
  for (const m of p.mensajes) {
    letras += deFotos(m.imagenes);
    for (const d of m.det ?? []) letras += deFotos(d.resultado?.imagenes);
  }
  return p.mensajes.length + Math.ceil(letras / FOTO_POR_MENSAJE);
}

/** Los últimos `RECORDADOS`, con `desde` corrido para que lo de arriba se vuelva a pedir. */
export function recortar<P extends ConMensajes>(p: P): P {
  const fuera = p.mensajes.length - RECORDADOS;
  return fuera > 0 ? { ...p, mensajes: p.mensajes.slice(fuera), desde: p.mensajes[fuera]!.i } : p;
}

/** ¿La ruta pertenece a la bóveda de Privado (Linux o Windows)? Nunca deja copia en disco fuera de la bóveda. */
export function esRutaPrivada(ruta: string | null | undefined): boolean {
  if (!ruta) return false;
  const norm = ruta.replace(/\\/g, "/");
  return /^\/boveda(?:\/|$)/i.test(norm) || /(?:^|\/)trama\/boveda(?:\/|$)/i.test(norm);
}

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
    // Por índice sólo si no tienen `uuid`: las fotos pueden venir contadas desde otro lado que lo pintado.
    const deI = porI.get(m.i);
    const e = (m.uuid ? porUuid.get(m.uuid) : undefined) ?? (deI && !deI.uuid && !m.uuid ? deI : undefined);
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
 * Normaliza la respuesta de `lider:conversacion` con `soloImagenes: true`.
 * Si la otra máquina corre una versión vieja e ignora `soloImagenes`, devuelve la página entera con `mensajes`:
 * acá sacamos sus fotos reales igual para que ambos lados se entiendan sin perder ninguna foto.
 */
export function imagenesDeRespuesta(r: unknown, id = ""): RespuestaImagenes {
  const o = r as { version?: unknown; id?: unknown; imagenes?: unknown; mensajes?: unknown } | null;
  const rid = typeof o?.id === "string" ? o.id : id;
  const version = typeof o?.version === "number" ? o.version : 1;
  if (Array.isArray(o?.imagenes)) {
    return { version, id: rid, imagenes: o.imagenes as ImagenesDeMensaje[] };
  }
  const imagenes: ImagenesDeMensaje[] = [];
  if (Array.isArray(o?.mensajes)) {
    for (const m of o.mensajes as Mensaje[]) {
      const u = m?.imagenes?.filter((im) => esReal(im)).map(({ tipo, datos }) => ({ tipo, datos }));
      const det: Record<string, { tipo: string; datos: string }[]> = {};
      let hayDet = false;
      for (const [k, d] of (m?.det ?? []).entries()) {
        const imgs = d?.resultado?.imagenes?.filter((im) => esReal(im)).map(({ tipo, datos }) => ({ tipo, datos }));
        if (imgs?.length) {
          det[d.id ?? `#${k}`] = imgs;
          hayDet = true;
        }
      }
      if (u?.length || hayDet) {
        imagenes.push({
          i: Number(m.i),
          ...(m.uuid ? { uuid: m.uuid } : {}),
          ...(u?.length ? { imagenes: u } : {}),
          ...(hayDet ? { det } : {}),
        });
      }
    }
  }
  return { version, id: rid, imagenes };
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
    const porId = m.uuid ? porUuid.get(m.uuid) : undefined;
    const candidatoI = porIndice ? porI.get(m.i) : undefined;
    // Dos mensajes con distinto `uuid` nunca se cruzan por índice (p. ej. si el chat se volvió atrás).
    const prev = porId ?? (candidatoI && (!m.uuid || !candidatoI.uuid || m.uuid === candidatoI.uuid) ? candidatoI : undefined);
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
export function mismoEspacio(
  a: Pick<PaginaLider, "parcial" | "colaInicio">,
  b: Pick<RespuestaHilo, "parcial" | "colaInicio">,
): boolean {
  if (!a.parcial && !b.parcial) return true;
  if (a.parcial && b.parcial) return a.colaInicio !== undefined && a.colaInicio === b.colaInicio;
  return false;
}

/**
 * ¿Lo leído sigue a lo que se veía?
 * No, si cambió el espacio de índices (parcial ↔ completo u otra cola), si hay un hueco en el medio
 * o si el chat quedó más corto (lo volvieron atrás desde otro lado).
 */
export function empalma(
  p: { total: number; parcial?: boolean; colaInicio?: number } | null,
  r: { desde: number; total: number; parcial?: boolean; colaInicio?: number },
): boolean {
  return !!p && mismoEspacio(p, r) && r.desde <= p.total && r.total >= p.total;
}

const correr = (ms: Mensaje[], d: number): Mensaje[] => (d === 0 ? ms : ms.map((m) => ({ ...m, i: m.i + d })));

/**
 * Lleva dos páginas contadas desde lugares distintos (la cola y el archivo entero, o dos colas) a los mismos índices, por un mensaje que
 * esté en las dos. Pasa con el chat abierto: el motor suelta el archivo entero a los 10 minutos y vuelve a contestar con la cola; sin
 * esto se perdía todo lo que la persona había subido a leer. Manda lo que ya se veía, salvo que lo nuevo traiga los índices reales: ahí
 * lo de antes se corre en `desplazamiento`. `null`: no comparten ningún mensaje.
 */
function alinear(previa: PaginaLider, nueva: RespuestaHilo): { previa: PaginaLider; nueva: RespuestaHilo; desplazamiento: number } | null {
  if (mismoEspacio(previa, nueva)) return { previa, nueva, desplazamiento: 0 };
  const lugar = new Map(previa.mensajes.flatMap((m) => (m.uuid ? [[m.uuid, m.i] as const] : [])));
  const comun = nueva.mensajes.findLast((m) => !!m.uuid && lugar.has(m.uuid));
  if (!comun) return null;
  const d = comun.i - lugar.get(comun.uuid!)!;
  if (!nueva.parcial) {
    if (previa.desde + d < 0) return null;
    return {
      previa: { ...previa, mensajes: correr(previa.mensajes, d), desde: previa.desde + d, total: previa.total + d, parcial: undefined, colaInicio: undefined },
      nueva,
      desplazamiento: d,
    };
  }
  // Lo anterior a lo que ya se veía se descarta: se pide al subir, como siempre.
  const mensajes = correr(nueva.mensajes, -d).filter((m) => m.i >= previa.desde);
  return {
    previa,
    nueva: { ...nueva, mensajes, desde: Math.max(previa.desde, nueva.desde - d), hasta: nueva.hasta - d, total: nueva.total - d, parcial: previa.parcial, colaInicio: previa.colaInicio },
    desplazamiento: 0,
  };
}

/**
 * La página que reemplaza a la copia del disco, contada como la copia siempre que se pueda: los mensajes que ya se veían conservan su
 * número (y su `key`), así la pantalla no los vuelve a armar. Si trae los índices reales van esos, y `desplazamiento` dice cuánto se corrieron.
 */
function renumerar(copia: PaginaLider, nueva: RespuestaHilo): { nueva: RespuestaHilo; desplazamiento: number } {
  if (mismoEspacio(copia, nueva)) return { nueva, desplazamiento: 0 };
  const lugar = new Map(copia.mensajes.flatMap((m) => (m.uuid ? [[m.uuid, m.i] as const] : [])));
  const comun = nueva.mensajes.findLast((m) => !!m.uuid && lugar.has(m.uuid));
  if (!comun) return { nueva, desplazamiento: 0 };
  const d = comun.i - lugar.get(comun.uuid!)!;
  // Contada como la copia, `desde` tiene que seguir diciendo que hay más arriba.
  if (!nueva.parcial || nueva.desde - d < 1) return { nueva, desplazamiento: d };
  return {
    nueva: { ...nueva, mensajes: correr(nueva.mensajes, -d), desde: nueva.desde - d, hasta: nueva.hasta - d, total: nueva.total - d, parcial: copia.parcial, colaInicio: copia.colaInicio },
    desplazamiento: 0,
  };
}

/** ¿La página nueva deja afuera el comienzo de la copia del disco? Quien estaba leyendo ahí perdería su lugar. */
export const quedaCorta = (copia: PaginaLider, nueva: Pick<RespuestaHilo, "mensajes" | "desde">): boolean => {
  const primero = copia.mensajes.find((m) => !!m.uuid)?.uuid;
  return !!primero && nueva.desde > 0 && !nueva.mensajes.some((m) => m.uuid === primero);
};

/** `nueva` con las páginas de más arriba que hagan falta para cubrir la copia del disco (unas pocas: si no aparece, ese mensaje ya no está). */
export async function cubrirCopia(copia: PaginaLider, nueva: RespuestaHilo, pedir: (antes: number, ancla: Partial<ReturnType<typeof anclaAnterior>>) => Promise<RespuestaHilo>): Promise<RespuestaHilo> {
  let r = nueva;
  for (let k = 0; k < 4 && quedaCorta(copia, r); k++) {
    const pag = combinarPagina(null, r).pagina;
    const mas = await pedir(pag.desde, pag.parcial ? anclaAnterior(pag) : {});
    if (!mas.mensajes.length) break;
    const { pagina } = anteponerPagina(pag, mas);
    r = { ...r, ...pagina, hasta: pagina.total, parcial: pagina.parcial, colaInicio: pagina.colaInicio, imagenesPendientes: r.imagenesPendientes || mas.imagenesPendientes };
  }
  return r;
}

/**
 * Las fotos de lo pintado, un pedido a la vez. Si mientras viajan entra otra recarga del mismo chat, lo que llega sirve igual (se pega
 * por `uuid`) y se vuelve a pedir sólo si al terminar falta alguna.
 */
export function pedidorDeFotos(d: { pedir: (n: number) => Promise<RespuestaImagenes>; sirve: () => boolean; llegaron: (lista: readonly ImagenesDeMensaje[]) => boolean }) {
  let viajando = false;
  let otra = 0;
  const pedir = async (n: number): Promise<void> => {
    if (viajando) return void (otra = Math.max(otra, n));
    viajando = true;
    let faltan = true;
    try {
      const r = await d.pedir(n);
      if (!d.sirve()) return;
      faltan = d.llegaron(r?.imagenes ?? []);
    } catch {
      // Sin fotos por ahora: la próxima recarga las pide de nuevo.
    } finally {
      viajando = false;
    }
    const m = otra;
    otra = 0;
    if (m && faltan && d.sirve()) return pedir(m);
  };
  return pedir;
}

/**
 * Combina una página fresca (últimos mensajes) con lo que ya se veía, sin mezclar índices parciales ni conservar mensajes borrados.
 * `desplazamiento`: cuánto se corrieron los índices de lo que ya se veía (0 casi siempre).
 */
export function combinarPagina(vista: PaginaLider | null, fresca: RespuestaHilo): { pagina: PaginaLider; faltanImagenes: boolean; desplazamiento: number } {
  if (vista?.deDisco) {
    const { nueva, desplazamiento } = renumerar(vista, fresca);
    return { ...combinarPagina(null, nueva), desplazamiento };
  }
  const a = vista ? alinear(vista, fresca) : null;
  // Si no empalman (hueco, o el chat quedó más corto) lo nuevo va como vino.
  const par = a && empalma(a.previa, a.nueva) ? a : null;
  const previa = par?.previa ?? vista;
  const nueva = par?.nueva ?? fresca;
  const mismo = !!previa && mismoEspacio(previa, nueva);
  const { mensajes: conImgs, faltan } = previa
    ? conservarImagenes(nueva.mensajes, previa.mensajes, mismo)
    : { mensajes: nueva.mensajes, faltan: Boolean(nueva.imagenesPendientes) || tieneImagenesPendientes(nueva.mensajes) };
  const sigue = empalma(previa, nueva);
  const mensajes = sigue ? juntar(previa!.mensajes, conImgs) : conImgs;
  const desde = sigue ? Math.min(previa!.desde, nueva.desde) : nueva.desde;
  const pagina: PaginaLider = {
    mensajes,
    desde,
    total: nueva.total,
    usage: nueva.usage,
    transcript: nueva.transcript,
    compactada: nueva.compactada,
    // Si lo leído fue sólo la cola, lo que ya se sabía vale hasta que llegue la cuenta entera.
    dejo: nueva.dejo ?? (nueva.conteoPendiente ? previa?.dejo : undefined),
    cacheDe: nueva.cacheDe,
    ...(nueva.parcial ? { parcial: true, ...(nueva.colaInicio !== undefined ? { colaInicio: nueva.colaInicio } : {}) } : {}),
  };
  return { pagina, faltanImagenes: Boolean(nueva.imagenesPendientes) && faltan, desplazamiento: par?.desplazamiento ?? 0 };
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

/** ¿La página anterior pedida cuando se veía `pedida` todavía va delante de `actual`? Mientras viajaba pudo cambiar desde dónde se cuenta. */
export const sigueSirviendo = (pedida: PaginaLider, actual: PaginaLider | null): boolean =>
  !!actual && mismoEspacio(pedida, actual) && actual.desde === pedida.desde;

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

/** Recorta los argumentos de una llamada para la instantánea en disco (evita guardar archivos enteros de `Write`/`Edit`). */
function adelgazarEntrada(entrada: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  let n = 0;
  for (const [k, v] of Object.entries(entrada)) {
    if (n++ >= 12) break;
    if (typeof v === "string") {
      out[k] = v.length > MAX_ENTRADA_DISCO ? v.slice(0, MAX_ENTRADA_DISCO) : v;
    } else if (typeof v === "number" || typeof v === "boolean" || v === null) {
      out[k] = v;
    } else if (v !== undefined) {
      try {
        const s = JSON.stringify(v);
        if (s.length <= MAX_ENTRADA_DISCO) out[k] = v;
      } catch {}
    }
  }
  return out;
}

/** Recorta una página para guardarla en disco (localStorage): últimos mensajes, sin base64 y textos/entradas acotados. */
function adelgazarParaDisco(pag: PaginaLider): PaginaLider {
  const cola = pag.mensajes.slice(-MAX_DISCO_MENSAJES).map((m): Mensaje => ({
    ...m,
    texto: m.texto.length > MAX_TEXTO_DISCO ? m.texto.slice(0, MAX_TEXTO_DISCO) : m.texto,
    herramientas: (m.herramientas ?? []).slice(-MAX_DET_DISCO).map((h) => (h.length > MAX_HERRAMIENTA_DISCO ? h.slice(0, MAX_HERRAMIENTA_DISCO) : h)),
    ...(m.pensado ? { pensado: m.pensado.length > MAX_TEXTO_DISCO ? m.pensado.slice(0, MAX_TEXTO_DISCO) : m.pensado } : {}),
    ...(m.imagenes?.length ? { imagenes: m.imagenes.map(diferir) } : {}),
    ...(m.det?.length
      ? {
          det: m.det.slice(-MAX_DET_DISCO).map((d) => ({
            ...d,
            entrada: adelgazarEntrada(d.entrada ?? {}),
            ...(d.resultado
              ? {
                  resultado: {
                    ...d.resultado,
                    texto: d.resultado.texto.length > MAX_RESULTADO_DISCO ? d.resultado.texto.slice(0, MAX_RESULTADO_DISCO) : d.resultado.texto,
                    ...(d.resultado.imagenes?.length ? { imagenes: d.resultado.imagenes.map(diferir) } : {}),
                  },
                }
              : {}),
          })),
        }
      : {}),
  }));
  return {
    ...pag,
    mensajes: cola,
    desde: cola.length ? cola[0]!.i : pag.desde,
  };
}

type Disco = Record<string, PaginaLider>;

/** Hasta 8 chats y unas 60 MB de fotos en RAM (el último visto queda siempre), más copia liviana y acotada en localStorage. */
export function crearAlmacenPaginas(storage: Almacenamiento | null = null, maxBytesDisco = MAX_DISCO_BYTES) {
  const mem = recientes<PaginaLider>(8, 1200, pesoDe);
  const oyentes = new Map<string, Set<() => void>>();
  const abiertos = new Map<string, number>();
  let ultimaLista: string | null = null;
  const maquinaDe = (sid: string) => sid.slice(0, Math.max(0, sid.indexOf(":")));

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

  const escribirDisco = (mapa: Disco) => {
    if (!storage) return;
    try {
      const claves = Object.keys(mapa);
      if (!claves.length) {
        if (storage.removeItem) storage.removeItem(CLAVE_DISCO);
        else storage.setItem(CLAVE_DISCO, "{}");
        return;
      }
      storage.setItem(CLAVE_DISCO, JSON.stringify(mapa));
    } catch {
      // Cuota llena o modo privado: la caché en memoria alcanza igual.
    }
  };

  const coincideSid = (clave: string, sid: string): boolean => clave === sid || (!sid.includes(":") && clave.endsWith(`:${sid}`));

  const borrarDeDisco = (sid: string) => {
    if (!storage) return;
    const mapa = leerDisco();
    let toco = false;
    for (const k of Object.keys(mapa)) {
      if (coincideSid(k, sid)) {
        delete mapa[k];
        toco = true;
      }
    }
    if (toco) escribirDisco(mapa);
  };

  const guardarDisco = (sid: string, pag: PaginaLider) => {
    if (!storage) return;
    if (esRutaPrivada(pag.transcript) || (pag.mensajes.length === 0 && pag.total === 0)) {
      borrarDeDisco(sid);
      return;
    }
    try {
      const mapa = leerDisco();
      // Depura cualquier entrada privada que pudiera haber quedado antes.
      for (const [k, v] of Object.entries(mapa)) {
        if (esRutaPrivada(v?.transcript)) delete mapa[k];
      }
      delete mapa[sid];
      mapa[sid] = adelgazarParaDisco(pag);
      const claves = Object.keys(mapa);
      while (claves.length > MAX_DISCO_CHATS) {
        const vieja = claves.shift()!;
        delete mapa[vieja];
      }
      let json = JSON.stringify(mapa);
      while (bytesUtf8(json) > maxBytesDisco && claves.length > 1) {
        const vieja = claves.shift()!;
        delete mapa[vieja];
        json = JSON.stringify(mapa);
      }
      // Si un solo chat todavía supera el tope, achicamos desde los mensajes más viejos (o sin `det`) hasta entrar.
      while (bytesUtf8(json) > maxBytesDisco && mapa[sid] && mapa[sid]!.mensajes.length > 1) {
        const ms = mapa[sid]!.mensajes;
        const mitad = Math.max(1, Math.floor(ms.length / 2));
        const rec = ms.slice(mitad);
        mapa[sid] = { ...mapa[sid]!, mensajes: rec, desde: rec[0]!.i };
        json = JSON.stringify(mapa);
      }
      if (bytesUtf8(json) > maxBytesDisco && mapa[sid]) {
        const ultimo = mapa[sid]!.mensajes.at(-1);
        if (ultimo) {
          const sinDet: Mensaje = { ...ultimo, det: undefined, texto: ultimo.texto.slice(0, 1_000), ...(ultimo.pensado ? { pensado: undefined } : {}) };
          mapa[sid] = { ...mapa[sid]!, mensajes: [sinDet], desde: sinDet.i };
          json = JSON.stringify(mapa);
        }
        if (bytesUtf8(json) > maxBytesDisco) {
          delete mapa[sid];
          escribirDisco(mapa);
          return;
        }
      }
      storage.setItem(CLAVE_DISCO, json);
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
      if (!d || !Array.isArray(d.mensajes) || esRutaPrivada(d.transcript)) return undefined;
      return { ...d, deDisco: true };
    },
    poner(sid: string, pag: PaginaLider, conDisco = true): void {
      const limpia = recortar(pag);
      if (esRutaPrivada(limpia.transcript)) {
        borrarDeDisco(sid);
        return;
      }
      mem.poner(sid, limpia);
      if (conDisco) guardarDisco(sid, limpia);
      avisar(sid);
    },
    /**
     * Saca del disco los chats que ya no están abiertos: los que se cerraron o borraron desde otro dispositivo. `contestaron`: las
     * máquinas que dieron su lista, aunque esté vacía (`""`, ésta). De una apagada no se toca nada.
     */
    depurar(abiertosAhora: readonly string[], contestaron: readonly string[] = []): void {
      const lista = [...new Set(abiertosAhora)].sort();
      const maquinas = new Set([...lista.map(maquinaDe), ...contestaron]);
      const firma = [...lista, "", ...[...maquinas].sort()].join("\n");
      // La lista de chats avisa seguido y casi siempre son los mismos: sólo entonces se lee el disco.
      if (firma === ultimaLista) return;
      ultimaLista = firma;
      const vivos = new Set(lista);
      const mapa = leerDisco();
      const sobran = Object.keys(mapa).filter((k) => !vivos.has(k) && maquinas.has(maquinaDe(k)));
      if (!sobran.length) return;
      for (const k of sobran) delete mapa[k];
      escribirDisco(mapa);
    },
    /** Saca un chat de la RAM y del disco (al cerrarlo o borrarlo no deja copia en localStorage). */
    olvidar(sid: string): void {
      const avisados = new Set<string>([sid]);
      for (const k of mem.claves()) {
        if (coincideSid(k, sid)) {
          mem.borrar(k);
          avisados.add(k);
        }
      }
      borrarDeDisco(sid);
      for (const k of avisados) avisar(k);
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

const storageGlobal = (): Almacenamiento | null => {
  try {
    return typeof window !== "undefined" && typeof window.localStorage !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

export const paginasLider = crearAlmacenPaginas(storageGlobal());
