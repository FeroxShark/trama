// Volver como estaba: qué conversación (o panel) había abierto, en qué punto de cada conversación y lo escrito
// sin mandar en cada caja.
// - La ventana, en TODO arranque (Ctrl+Q, apagón, el reinicio del cartel): con cada cambio, demorado ~500 ms, le
//   manda al main lo abierto (`volver.json`, electron/volver.ts) y lo escrito sin mandar (`borradores.json`,
//   electron/borradores.ts); la trama nueva lo trae antes del primer render. Nada se guarda hasta haber traído lo
//   de la vez anterior: la foto vacía lo pisaría.
// - El navegador (el celular): lo escrito y la ruta de los archivos van a `localStorage` con cada cambio (hilo/cajas-locales.ts):
//   el teléfono cierra la app sin avisar. Las fotos, también las que están viajando, van a IndexedDB (datos/sin-mandar.ts). Lo abierto
//   y el scroll van a `sessionStorage` al irse o esconderse: alcanza para una recarga, sola o a mano. Lo que no entró en `localStorage`
//   o en IndexedDB también va ahí.
import { agregarAdjuntos, esArchivo, esImagen, fotoAdjuntos, fotoArchivos, fotoImagenes, leerAdjuntos, reemplazarArchivos, restaurarImagenes, type Archivo } from "./hilo/adjuntos";
import { acotarImagenes, type Imagen } from "../electron/imagenes";
import { crearFotosGuardadas } from "./datos/sin-mandar";
import { fotoBorradores, reemplazarBorrador } from "./hilo/borradores";
import { almacenLocal, crearCajasLocales } from "./hilo/cajas-locales";
import { alHaberCambios, huboCambio } from "./hilo/cambios";
import { fotoGuardable, fotoImagenesSinMandar, hayEnViaje, restaurarCaja } from "./hilo/envios-borrador";
import { crearEscribiendo } from "./hilo/escribiendo";
import { crearImagenesGuardadas, type ImagenRef } from "./hilo/imagenes-guardadas";
import { fotoScrolls, ponerScrolls } from "./hilo/scrollGuardado";
import { MODO } from "./modo";
import { esVentana } from "./puente";

export type Vuelta = {
  activa: string | null;
  panel: string | null;
  abierta: boolean;
  scrolls: Record<string, number>;
  borradores: [string, { texto: string; extra?: Record<string, string> }][];
};
type Vista = Pick<Vuelta, "activa" | "panel" | "abierta">;

const CLAVE = "trama:volver";
const CLAVE_ADJUNTOS = "trama:volver:adjuntos";
/** La ventana de Electron (el `preload` de verdad); si no, un navegador por la tailnet. */
const ventana = esVentana();
/** En el celular, lo escrito se guarda casi con cada letra: puede no haber otro aviso. */
const DEMORA_LOCAL_MS = 200;
/** Cuánto espera el primer render a que el main diga cómo estaba. */
const ESPERA_MS = 400;
/** Desde el último cambio hasta escribir en disco (varios seguidos, como un scroll o teclear, hacen una sola escritura). */
const DEMORA_MS = 500;

let vuelta: Vuelta | null = null;
let leerVista: (() => Vista) | null = null;

/** Cómo estaba la vista antes de reiniciar (o de recargar), o `null`: la barra arranca de ahí. */
export const vueltaInicial = () => vuelta;
/** La barra dice qué tiene abierto ahora. */
export function alLeerVista(fn: () => Vista) {
  leerVista = fn;
  return () => {
    if (leerVista === fn) leerVista = null;
  };
}

const foto = (): Vuelta | null => (leerVista ? { ...leerVista(), scrolls: fotoScrolls(), borradores: Object.entries(fotoGuardable()).map(([k, { texto, extra }]) => [k, extra ? { texto, extra } : { texto }]) } : null);

const cadena = (x: unknown): x is string => typeof x === "string";
function valida(x: unknown): Vuelta | null {
  const v = x as Partial<Vuelta> | null;
  if (!v || typeof v !== "object") return null;
  const borradores: Vuelta["borradores"] = [];
  for (const b of Array.isArray(v.borradores) ? v.borradores : []) {
    if (!Array.isArray(b) || !cadena(b[0]) || !b[1] || !cadena(b[1].texto)) continue;
    const extra = b[1].extra && typeof b[1].extra === "object" ? Object.fromEntries(Object.entries(b[1].extra).filter((e): e is [string, string] => cadena(e[1]))) : undefined;
    borradores.push([b[0], extra ? { texto: b[1].texto, extra } : { texto: b[1].texto }]);
  }
  const scrolls = v.scrolls && typeof v.scrolls === "object" && !Array.isArray(v.scrolls) ? v.scrolls : {};
  return { activa: cadena(v.activa) ? v.activa : null, panel: cadena(v.panel) ? v.panel : null, abierta: v.abierta !== false, scrolls, borradores };
}

function aplicar(x: unknown) {
  vuelta = valida(x);
  for (const [clave, b] of vuelta?.borradores ?? []) restaurarCaja(clave, b.texto, b.extra);
  ponerScrolls(vuelta?.scrolls);
}

// --- El celular ------------------------------------------------------------------------

/**
 * De a uno, y cada vez se escribe lo que ya entró: el que no quepa en el cupo del navegador queda afuera. Primero los archivos, que son
 * sólo una ruta (y sólo los de las cajas que no entraron en `localStorage`, `sueltas`).
 */
function guardarAdjuntos(sueltas: (clave: string) => boolean, sinFotos: (clave: string) => boolean) {
  sessionStorage.removeItem(CLAVE_ADJUNTOS);
  const r: Record<string, unknown[]> = {};
  const archivos = fotoAdjuntos().flatMap(([clave, l]) => (sueltas(clave) ? l.filter(esArchivo).map((a) => [clave, a] as const) : []));
  const fotos = Object.entries(fotoImagenesSinMandar()).flatMap(([clave, l]) => (sinFotos(clave) ? l.map((a) => [clave, a] as const) : []));
  const todos: (readonly [string, Archivo | Imagen])[] = [...archivos, ...fotos];
  for (const [clave, a] of todos.sort((x, y) => Number(esArchivo(y[1])) - Number(esArchivo(x[1])))) {
    (r[clave] ??= []).push(a);
    try {
      sessionStorage.setItem(CLAVE_ADJUNTOS, JSON.stringify(r));
    } catch {
      r[clave].pop();
    }
  }
}

function aplicarAdjuntos() {
  const crudo = sessionStorage.getItem(CLAVE_ADJUNTOS);
  sessionStorage.removeItem(CLAVE_ADJUNTOS);
  for (const [clave, l] of Object.entries((crudo ? JSON.parse(crudo) : {}) as Record<string, (Archivo | Leida)[]>)) agregarAdjuntos(clave, l);
}

// --- La ventana: a disco ---------------------------------------------------------------

type Guardado = { texto: string; extra?: Record<string, string>; archivos?: { nombre: string; ruta: string }[]; imagenes?: ImagenRef[] };
type Leida = { tipo: string; hash: string; datos: string };

/** Lo escrito sin mandar en todas las cajas, y los archivos adjuntos (por ruta) de cada una. */
function fotoDisco(imagenes: ReturnType<typeof crearImagenesGuardadas>): Record<string, Guardado> {
  const r: Record<string, Guardado> = fotoGuardable();
  // Las que están viajando también: si Trama se cierra antes de la respuesta, vuelven con su texto.
  const fotos = Object.fromEntries(Object.entries(fotoImagenesSinMandar()).map(([clave, l]) => [clave, acotarImagenes(l).entran]));
  for (const [clave, refs] of Object.entries(imagenes.refs(fotos))) r[clave] = { ...(r[clave] ?? { texto: "" }), imagenes: refs };
  return r;
}

/** Lo que dejó el main de la vez anterior: borradores con sus adjuntos que todavía existen (el main ya filtró los perdidos). */
function aplicarBorradores(x: unknown, imagenes: ReturnType<typeof crearImagenesGuardadas>) {
  const b = (x as { borradores?: Record<string, Omit<Guardado, "imagenes"> & { archivos?: unknown; imagenes?: unknown }> } | null)?.borradores;
  if (!b || typeof b !== "object") return;
  for (const [clave, g] of Object.entries(b)) {
    if (!g || typeof g.texto !== "string") continue;
    const extra = g.extra && typeof g.extra === "object" ? Object.fromEntries(Object.entries(g.extra).filter((e): e is [string, string] => cadena(e[1]))) : undefined;
    if (g.texto || (extra && Object.keys(extra).length)) restaurarCaja(clave, g.texto, extra && Object.keys(extra).length ? extra : undefined);
    const archivos = Array.isArray(g.archivos) ? g.archivos.filter((a): a is { nombre: string; ruta: string } => !!a && cadena(a.nombre) && cadena(a.ruta)) : [];
    const leidas = Array.isArray(g.imagenes) ? g.imagenes.filter((i): i is Leida => !!i && cadena(i.tipo) && cadena(i.hash) && cadena(i.datos) && esImagen(i.tipo)) : [];
    // Llegó tarde y la caja ya tiene imágenes (pegó otra mientras tanto): no se duplican.
    if (leidas.length && !leerAdjuntos(clave).some((a) => !esArchivo(a))) {
      for (const i of leidas) imagenes.conocida(i.datos, i.hash); // ya están en su archivo: no se vuelven a subir
      agregarAdjuntos(clave, leidas.map((i) => ({ tipo: i.tipo, datos: i.datos })));
    }
    if (archivos.length) agregarAdjuntos(clave, archivos);
  }
}

/**
 * Antes del primer render: trae cómo estaba y deja listos los borradores. Devuelve una promesa sólo si
 * hay que esperar al main (la ventana); en capturas y mediciones no hace nada.
 */
export function traerVuelta(): Promise<void> | null {
  const m = window.hilos;
  if (MODO.datosFijos || !m?.volver) return null;
  // Qué chats tienen algo escrito sin mandar en esta vista (hilo/escribiendo.ts): el motor no los compacta mientras tanto.
  const vista = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  alHaberCambios(
    crearEscribiendo({
      claves: () => [...fotoBorradores().flatMap(([k, b]) => (b.texto ? [k] : [])), ...Object.keys(fotoArchivos()), ...Object.keys(fotoImagenes())],
      decir: (sid, hay) => void m.lider.escribiendo?.({ sid, vista, hay })?.catch(() => {}),
      poner: (ms, f) => setTimeout(f, ms),
      soltar: (r) => clearTimeout(r as ReturnType<typeof setTimeout>),
    }),
  );
  if (!ventana) {
    const almacen = almacenLocal();
    const cajas = almacen
      ? crearCajasLocales({
          almacen,
          leer: fotoGuardable,
          ocupada: hayEnViaje,
          poner: (clave, c) => {
            restaurarCaja(clave, c?.texto ?? "", c?.extra, reemplazarBorrador);
            reemplazarArchivos(clave, c?.archivos ?? []);
          },
        })
      : null;
    /** Las cajas que no están en `localStorage` (`null`: ninguna está). */
    let sueltas: Set<string> | null = null;
    try {
      cajas?.abrir();
      if (cajas) sueltas = new Set();
    } catch {}
    try {
      const crudo = sessionStorage.getItem(CLAVE);
      sessionStorage.removeItem(CLAVE);
      if (crudo) aplicar(JSON.parse(crudo));
      aplicarAdjuntos();
    } catch {}
    const fotos = crearFotosGuardadas({ leer: fotoImagenesSinMandar, poner: restaurarImagenes });
    // Los cambios de un mismo golpe (salir de la caja y empezar a viajar) se miran juntos, ya terminados.
    let porMirar = false;
    alHaberCambios(() => {
      if (porMirar) return;
      porMirar = true;
      queueMicrotask(() => ((porMirar = false), fotos.guardar()));
    });
    let reloj: ReturnType<typeof setTimeout> | null = null;
    const guardarCajas = () => {
      if (reloj) clearTimeout(reloj);
      reloj = null;
      try {
        if (cajas) sueltas = new Set(cajas.guardar());
      } catch {
        sueltas = null;
      }
    };
    alHaberCambios(() => {
      reloj ??= setTimeout(guardarCajas, DEMORA_LOCAL_MS);
    });
    const suelta = (clave: string) => !sueltas || sueltas.has(clave);
    const guardar = () => {
      guardarCajas();
      fotos.guardar(); // lo que todavía no se miró queda como no guardado, y va también a `sessionStorage`
      try {
        const f = foto();
        if (f) sessionStorage.setItem(CLAVE, JSON.stringify({ ...f, borradores: f.borradores.filter(([clave]) => suelta(clave)) }));
      } catch {}
      try {
        guardarAdjuntos(suelta, (clave) => !fotos.guardada(clave));
      } catch {}
    };
    // `pagehide`: la recarga. Escondida: el teléfono puede descartar la pestaña sin avisar más.
    addEventListener("pagehide", guardar);
    const alDia = (k: string | null) => {
      guardarCajas(); // lo recién escrito acá, antes de mirar qué dejó la otra
      try {
        cajas?.alCambiar(k);
      } catch {}
    };
    addEventListener("storage", (e) => alDia(e.key));
    document.addEventListener("visibilitychange", () => (document.visibilityState === "hidden" ? guardar() : alDia(null)));
    const traidas = fotos.abrir();
    if (typeof indexedDB === "undefined") return null;
    return Promise.race([traidas, new Promise<void>((r) => setTimeout(r, ESPERA_MS))]);
  }
  m.volver.alPedir(() => void m.volver.guardar(foto()).catch(() => {}));

  // Lo escrito sin mandar vuelve en cualquier arranque. Si el main tarda más que la espera del primer render, igual se
  // aplica cuando llega (a la caja que siga vacía); hasta entonces no se guarda nada.
  let cargado = false;
  const imagenes = crearImagenesGuardadas((tipo, datos) => m.borradores.imagen(tipo, datos), huboCambio);
  let ultimoBorradores = "";
  let ultimaVista = "";
  const guardar = () => {
    if (!cargado) return;
    const b = JSON.stringify(fotoDisco(imagenes));
    if (b !== ultimoBorradores) {
      ultimoBorradores = b;
      void m.borradores.guardar(JSON.parse(b)).catch(() => {});
    }
    const f = leerVista ? { ...leerVista(), scrolls: fotoScrolls() } : null;
    const v = JSON.stringify(f);
    if (f && v !== ultimaVista) {
      ultimaVista = v;
      void m.volver.anotar(f).catch(() => {});
    }
  };
  let reloj: ReturnType<typeof setTimeout> | null = null;
  const parar = () => {
    if (reloj) clearTimeout(reloj);
    reloj = null;
  };
  alHaberCambios(() => {
    reloj ??= setTimeout(() => (parar(), guardar()), DEMORA_MS);
  });
  // Al irse (Ctrl+Q esconde la ventana antes de salir) no se espera la demora.
  const ya = () => (parar(), guardar());
  addEventListener("pagehide", ya);
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && ya());
  const lectura = m.borradores.leer().then(
    (x) => {
      aplicarBorradores(x, imagenes);
      cargado = true;
      ultimoBorradores = JSON.stringify(fotoDisco(imagenes));
    },
    () => {
      cargado = true;
    },
  );
  return Promise.race([Promise.all([m.volver.leer().then(aplicar, () => {}), lectura]).then(() => {}), new Promise<void>((r) => setTimeout(r, ESPERA_MS))]);
}
