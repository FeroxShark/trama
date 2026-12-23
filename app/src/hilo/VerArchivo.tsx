// Los archivos que una herramienta lee, escribe o edita (la actividad de un worker, de un subagente o de un líder) o que nombra
// un mensaje: una imagen abre el visor propio; PDF, markdown, texto, código, audio y video abren la hoja. Lo que ya no está dice
// "Archivo ya no disponible". Los bytes los lee el main por `archivo:ver` (electron/archivo-ver.ts), nunca `file://`.
import { useAtrasVisor } from "../angosto";
import { memo, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronLeft, ChevronRight, Copy, Download, Eye, FileAudio, FileText, FileVideo, FolderOpen, ImageIcon, Link2, Maximize, RotateCcw, RotateCw, SquareArrowOutUpRight, X, ZoomIn, ZoomOut } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { abribleConSistema, archivoDeRuta, extensionDe, tipoDeArchivo, type ArchivoDeHerramienta, type ArchivoVisto } from "../../electron/archivo-ruta";
import { nombreDe } from "../../electron/imagen-ruta";
import { fuente } from "../datos/fuente";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { esVentana } from "../puente";
import { Menu, type ItemMenu } from "../barra/Menu";
import { copiarConAviso, copiarImagen } from "../copiar";
import { Filas } from "./Diff";
import { MaquinaDelChat } from "./maquina-chat";
import { Texto } from "./Texto";
import { filasLeidas } from "./worker-datos";
import {
  cursorDeVisor,
  escalaAjuste,
  esMismaEscala,
  girar,
  limitarPan,
  medidaGirada,
  panConRueda,
  PASO_BOTON,
  PASO_RUEDA,
  PASO_TECLA_PAN,
  porcentajeZoom,
  puedeArrastrar,
  siguienteEscalaAlClic,
  vecino,
  zoomHaciaPunto,
  type Giro,
  type Punto,
  type Tamano,
  pellizco,
  pasoDeDedo,
  ruedaDeVisor,
  sumarAnteriores,
  type FotoGaleria,
  type GestoRueda,
} from "./visor-zoom";
import { useDosDedos } from "./dos-dedos";
import { Tooltip } from "../ui/apoyo";

/* Los ya leídos, para que volver a abrir (o repintar la línea) no los pida otra vez: pocos y chicos, un PDF pesa megas. */
const LEIDOS_MAX = 10;
export const PESO_CACHE = 3_000_000;
const leidos = new Map<string, ArchivoVisto>();
const claveVisto = (ruta: string, maquina: string | null) => (maquina ? `${maquina}\0${ruta}` : ruta);

const peso = (v: ArchivoVisto) => ("datos" in v ? v.datos.length : v.texto.length);

export function pedirArchivoVisto(ruta: string, maquina: string | null = null): Promise<ArchivoVisto | null> {
  const clave = claveVisto(ruta, maquina);
  if (!maquina) {
    const ya = leidos.get(clave);
    if (ya) return Promise.resolve(ya);
  }
  // En un chat remoto sólo se piden imágenes al host (`imagen:leer`, validado allá); nunca otros archivos ni el disco de acá.
  const prom: Promise<ArchivoVisto | null> = maquina
    ? tipoDeArchivo(ruta).tipo === "imagen"
      ? fuente.imagenLocal(ruta, maquina).then(
          (img) => (img ? { tipo: "imagen", mime: img.tipo, datos: img.datos } : null),
          () => null,
        )
      : Promise.resolve(null)
    : fuente.archivoVisto(ruta).catch(() => null);
  return prom.then((v) => {
    if (v && peso(v) <= PESO_CACHE) {
      if (leidos.size >= LEIDOS_MAX) leidos.delete(leidos.keys().next().value!);
      leidos.set(clave, v);
    } else if (!v && maquina) {
      leidos.delete(clave);
    }
    return v;
  });
}

/* El archivo de `ruta` (`undefined` mientras se lee; `null` si ya no está), sólo cuando `activo`. */
export function useArchivoVisto(ruta: string, activo: boolean): ArchivoVisto | null | undefined {
  const maquina = useContext(MaquinaDelChat);
  const clave = claveVisto(ruta, maquina);
  const bloqueadoRemoto = !!maquina && tipoDeArchivo(ruta).tipo !== "imagen";
  // Guarda de qué ruta y máquina es lo leído: al pasar a otra imagen no se ve, ni un cuadro, la anterior.
  const [s, setS] = useState<{ clave: string; v: ArchivoVisto | null | undefined }>(() => ({
    clave,
    v: !activo ? undefined : bloqueadoRemoto ? null : leidos.get(clave),
  }));
  useEffect(() => {
    if (!activo) return;
    if (bloqueadoRemoto) return void setS({ clave, v: null });
    let vigente = true;
    setS({ clave, v: leidos.get(clave) });
    void pedirArchivoVisto(ruta, maquina).then((x) => vigente && setS({ clave, v: x }));
    return () => {
      vigente = false;
    };
  }, [ruta, maquina, clave, activo, bloqueadoRemoto]);
  if (bloqueadoRemoto) return activo ? null : undefined;
  return s.clave === clave ? s.v : activo ? leidos.get(clave) : undefined;
}

/* Verdadero cuando el elemento entra en pantalla (la miniatura no se pide antes). Sin IntersectionObserver, de entrada. */
export function useVisible(el: React.RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(() => typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const e = el.current;
    if (visible || !e) return;
    const o = new IntersectionObserver((es) => es.some((x) => x.isIntersecting) && (setVisible(true), o.disconnect()), { rootMargin: "120px" });
    o.observe(e);
    return () => o.disconnect();
  }, [el, visible]);
  return visible;
}

/* Los bytes en base64 como una URL del navegador (un PDF en un iframe o un video no andan con una data: URL); se suelta al cerrar. */
function useUrlDe(v: ArchivoVisto | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!v || !("datos" in v)) return void setUrl(null);
    const bin = atob(v.datos);
    const b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    const u = URL.createObjectURL(new Blob([b], { type: v.mime }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [v]);
  return url;
}

/* Captura `herramientas-resultados` con `HILOS_VARIANTE=archivo-<tipo>` (imagen, texto, md, pdf): el primer archivo de ese tipo sale abierto en el visor. */
const ABRIR_EN_CAPTURA = MODO.captura === "herramientas-resultados" ? (MODO.variante ?? "").replace(/^archivo-(md)$/, "markdown").replace(/^archivo-/, "") : "";
let abiertoEnCaptura = false;
const abrirEnCaptura = (tipo: string) => (ABRIR_EN_CAPTURA === tipo && !abiertoEnCaptura ? (abiertoEnCaptura = true) : false);

const ICONO = { imagen: ImageIcon, pdf: FileText, markdown: FileText, texto: FileText, audio: FileAudio, video: FileVideo, otro: SquareArrowOutUpRight } as const;
// --- La galería ---------------------------------------------------------------------------------------------------------
// Cada botón que abre una foto lleva `data-imagen-ruta` (un archivo) o `data-foto` (bytes: el `src` es el de su `<img>`). Lo que se
// recorre junto sale de dónde está el botón tocado: el chat (`.conv`) o un grupo (`data-galeria`: las de una pregunta; con "aparte", las
// sin mandar, que además no entran en la del chat).
const MARCAS = "[data-imagen-ruta], [data-foto]";
const claves = new WeakMap<Element, string>();
let sueltas = 0;

function fotoDe(e: Element): FotoGaleria | null {
  const ruta = e.getAttribute("data-imagen-ruta");
  if (ruta) return { clave: `r:${ruta}`, ruta };
  const src = e.querySelector("img")?.getAttribute("src");
  if (!src) return null;
  let clave = claves.get(e);
  if (!clave) claves.set(e, (clave = `b:${++sueltas}`));
  return { clave, src };
}

const esLaMisma = (a: FotoGaleria, b: FotoGaleria | null) => !!b && (a.ruta ? a.ruta === b.ruta : a.src === b.src);

type Juntadas = { fotos: FotoGaleria[]; clave: string; chat: Element | null; desde: HTMLElement | null };

/** Las fotos que se recorren con la tocada (`desde`; sin él, el botón que la muestra), en el orden en que aparecen. */
function fotosDe(desde: HTMLElement | null, inicial: FotoGaleria): Juntadas {
  const sola = (chat: Element | null, tocado: HTMLElement | null) => ({ fotos: [inicial], clave: inicial.clave, chat, desde: tocado });
  if (typeof document === "undefined") return sola(null, desde);
  const tocado = desde ?? [...document.querySelectorAll<HTMLElement>(MARCAS)].find((e) => esLaMisma(inicial, fotoDe(e))) ?? null;
  const grupo = tocado?.closest("[data-galeria], .conv") ?? null;
  if (!tocado || !grupo) return sola(null, tocado);
  const chat = grupo.matches(".conv") ? grupo : null;
  const todos = [...grupo.querySelectorAll<HTMLElement>(MARCAS)].filter((e) => !chat || !e.closest('[data-galeria="aparte"]'));
  // Un enlace a una imagen en medio del texto no lleva marca: entra donde está.
  if (!todos.includes(tocado)) {
    const k = todos.findIndex((e) => tocado.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING);
    todos.splice(k < 0 ? todos.length : k, 0, tocado);
  }
  const fotos: FotoGaleria[] = [];
  let clave = "";
  for (const e of todos) {
    const f = e === tocado && !e.matches(MARCAS) ? inicial : fotoDe(e);
    if (!f) continue;
    if (e === tocado) clave = f.clave;
    if (!fotos.some((x) => x.clave === f.clave)) fotos.push(f);
  }
  return clave ? { fotos, clave, chat, desde: tocado } : sola(chat, tocado);
}

/** La captura `lider-imagenes` con `HILOS_VARIANTE=visor`: el visor abierto y la imagen sin llegar, para ver el "Cargando…". */
export const VISOR_CARGANDO = MODO.captura === "lider-imagenes" && MODO.variante === "visor";

/** Una foto ya pedida: `src` en `null` si no está (`rota` en falso) o si no se pudo abrir. */
type Cargada = { src: string | null; rota: boolean; ancho: number; alto: number };

async function cargar(f: FotoGaleria, maquina: string | null): Promise<Cargada> {
  let src = f.src ?? null;
  if (f.ruta) {
    const v = await pedirArchivoVisto(f.ruta, maquina);
    src = v?.tipo === "imagen" ? `data:${v.mime};base64,${v.datos}` : null;
  }
  const sin = (rota: boolean): Cargada => ({ src: null, rota, ancho: 0, alto: 0 });
  if (!src) return sin(false);
  return new Promise((r) => {
    const i = new Image();
    // Decodificada antes de avisar: al pasar a la siguiente no parpadea.
    i.onload = () => {
      const lista = () => r(i.naturalWidth > 0 ? { src, rota: false, ancho: i.naturalWidth, alto: i.naturalHeight } : sin(true));
      void i.decode().then(lista, lista);
    };
    i.onerror = () => r(sin(true));
    i.src = src;
  });
}

/** La foto `i`, pedida junto con sus vecinas (nunca todas: en un chat largo serían muchos megas). */
function useFotos(fotos: readonly FotoGaleria[], i: number, maquina: string | null): Cargada | undefined {
  const guardadas = useRef(new Map<string, Cargada | "pidiendo">());
  const [, repintar] = useState(0);
  const cerca = [fotos[i], fotos[i + 1], fotos[i - 1]].filter((f): f is FotoGaleria => !!f);
  const cuales = cerca.map((f) => f.clave).join("\n");
  useEffect(() => {
    if (VISOR_CARGANDO) return;
    const m = guardadas.current;
    for (const k of [...m.keys()]) if (!cerca.some((f) => f.clave === k)) m.delete(k);
    for (const f of cerca) {
      if (m.has(f.clave)) continue;
      m.set(f.clave, "pidiendo");
      void cargar(f, maquina).then((c) => {
        if (m.get(f.clave) !== "pidiendo") return;
        m.set(f.clave, c);
        repintar((n) => n + 1);
      });
    }
  }, [cuales, maquina]);
  const c = guardadas.current.get(fotos[i]?.clave ?? "");
  return c === "pidiendo" ? undefined : c;
}

/** Pasar de foto: el lugar («N de M») y qué hacer con anterior y siguiente (`null` en el extremo). */
type Paso = { n: number; total: number; anterior: (() => void) | null; siguiente: (() => void) | null; buscando: boolean };

/** Lo que hay en el chat más arriba de lo cargado se le pide al hilo (Lider.tsx escucha `trama:anteriores`). */
const hayMasArriba = (chat: Element | null) => !!chat?.querySelector(":scope > .conv-mas");

/** La galería abierta: qué foto se mira, pasar a las otras y, si se llega a la primera cargada, traer las de más arriba. */
function Galeria({ inicial, lista, desde, alCerrar }: { inicial: FotoGaleria; lista?: readonly FotoGaleria[]; desde?: HTMLElement | null; alCerrar: () => void }) {
  // El foco vuelve a la miniatura tocada; si se abrió desde la caja de escribir, se queda en la caja.
  const [enCampo] = useState(() => typeof document !== "undefined" && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? ""));
  const [s, setS] = useState<Juntadas>(() => ({ fotos: lista ? [...lista] : [inicial], clave: inicial.clave, chat: null, desde: desde ?? null }));
  // Se juntan al abrir, con todo ya dibujado (por eso no al crear el estado): lo que llegue después no mueve el lugar de la que se mira.
  useLayoutEffect(() => {
    if (!lista) setS(fotosDe(desde ?? null, inicial));
  }, []);
  const [buscando, setBuscando] = useState(false);
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);
  const i = Math.max(0, s.fotos.findIndex((f) => f.clave === s.clave));
  const actual = s.fotos[i] ?? inicial;
  const irA = (clave: string) => setS((x) => ({ ...x, clave }));

  /** Trae páginas de más arriba hasta que aparezca una foto anterior (o no quede más), y pasa a ella. */
  const traer = async () => {
    const chat = s.chat;
    if (!chat || !s.desde || buscando) return;
    setBuscando(true);
    while (vivo.current && hayMasArriba(chat)) {
      const pedido: { promesa?: Promise<boolean> } = {};
      chat.dispatchEvent(new CustomEvent("trama:anteriores", { detail: pedido }));
      if (!pedido.promesa) break;
      // Si la página no llegó (sin conexión), no se insiste solo.
      if (!(await pedido.promesa)) break;
      // Un respiro para que React dibuje los mensajes que llegaron.
      await new Promise((r) => setTimeout(r, 40));
      const todas = sumarAnteriores(s.fotos, fotosDe(s.desde?.isConnected ? s.desde : null, actual).fotos);
      const nuevas = todas.length - s.fotos.length;
      if (nuevas && vivo.current) {
        setS((x) => ({ ...x, fotos: todas, clave: todas[nuevas - 1].clave }));
        break;
      }
    }
    if (vivo.current) setBuscando(false);
  };

  const anterior = vecino(i, s.fotos.length, -1);
  const siguiente = vecino(i, s.fotos.length, 1);
  const masArriba = hayMasArriba(s.chat);
  const paso: Paso | null =
    s.fotos.length > 1 || masArriba
      ? {
          n: i + 1,
          total: s.fotos.length,
          anterior: anterior !== null ? () => irA(s.fotos[anterior].clave) : masArriba ? () => void traer() : null,
          siguiente: siguiente !== null ? () => irA(s.fotos[siguiente].clave) : null,
          buscando,
        }
      : null;
  return <VisorImagen fotos={s.fotos} i={i} paso={paso} alCerrar={alCerrar} devolver={() => (enCampo ? null : s.desde)} />;
}

/** Fotos de las que ya se tienen los bytes (las que manda la persona, las de una herramienta): el mismo visor, con su galería. */
export function VerFotos({ src, lista, indice = 0, desde, alCerrar }: { src?: string; lista?: readonly string[]; indice?: number; desde?: HTMLElement | null; alCerrar: () => void }) {
  // El atrás del celular cierra el visor, no el chat.
  const cerrar = useAtrasVisor(alCerrar);
  const [fotos] = useState(() => lista?.map((x, k): FotoGaleria => ({ clave: `l:${k}`, src: x })));
  const inicial: FotoGaleria = fotos?.[indice] ?? { clave: "b:0", src: src ?? "" };
  return <Galeria inicial={inicial} lista={fotos} desde={desde} alCerrar={cerrar} />;
}

/* Visor propio de imágenes: una barra de vidrio arriba (nombre, medida y «N de M» · zoom · girar, copiar, guardar, carpeta, sistema, cerrar) y la
   imagen debajo. Abre con la imagen ENTERA (ajustada al área, sin agrandar las chicas); clic o doble clic alterna entre Ajustar y 100 %, la rueda
   acerca hacia el puntero (con Shift desplaza), se arrastra siempre que no entre, y el clic derecho trae el mismo menú de copiar y abrir. Si el
   chat tiene varias imágenes, flechas a los costados (y ← →) pasan de una a otra. Girar sólo cambia cómo se ve: copiar y guardar usan el original.
   La cuenta: visor-zoom.ts. */
function VisorImagen({ fotos, i, paso, alCerrar, devolver }: { fotos: readonly FotoGaleria[]; i: number; paso: Paso | null; alCerrar: () => void; devolver: () => HTMLElement | null }) {
  const quieto = useReducedMotion();
  useIdioma();
  const caja = useRef<HTMLDivElement>(null);
  const escena = useRef<HTMLDivElement>(null);
  const foto = useRef<HTMLImageElement>(null);
  // El foco, en el visor mismo: las flechas andan de entrada y no salta el globo de ningún botón.
  useFoco(caja, { alCerrar, devolver, enfocar: "raiz" });
  const maquina = useContext(MaquinaDelChat);
  const clave = fotos[i].clave;
  // Sin ruta (los bytes ya estaban): no hay ruta que copiar ni carpeta que abrir, y guardar es bajarla.
  const ruta = fotos[i].ruta ?? null;
  const nombre = ruta ? nombreDe(ruta) : t("adjunto.imagen");
  const enVentana = esVentana() || MODO.fixtures;
  const puedeVentana = !!ruta && enVentana && !maquina;
  const sistema = puedeVentana && abribleConSistema(ruta!);
  const cargada = useFotos(fotos, i, maquina);
  const src = cargada?.src ?? null;
  const medida: Tamano | null = src ? cargada! : null;
  const bytes = src ? /^data:([^;,]+);base64,(.*)$/s.exec(src) : null;
  const datos = bytes ? { mime: bytes[1], datos: bytes[2] } : null;
  const puedeGuardar = !!src && (puedeVentana || (!ruta && enVentana));
  const [area, setArea] = useState<Tamano>({ ancho: 0, alto: 0 });
  // Lo que el dedo lleva corrida la foto mientras pasa a otra.
  const [dx, setDx] = useState(0);
  // `null` = Ajustar (sigue al área si la ventana cambia); un número = escala fija (1 = 100 %).
  const [zoom, setZoom] = useState<number | null>(null);
  const [pan, setPan] = useState<Punto>({ x: 0, y: 0 });
  // `giro` (0/90/180/270) decide la medida que ocupa; `angulo` suma las vueltas para que la animación gire siempre por el lado corto.
  const [vista, setVista] = useState<{ giro: Giro; angulo: number }>({ giro: 0, angulo: 0 });
  const [arrastrando, setArrastrando] = useState(false);
  const [animar, setAnimar] = useState(false);
  const [falloSistema, setFalloSistema] = useState(false);
  const [falloCarpeta, setFalloCarpeta] = useState(false);
  const [guardado, setGuardado] = useState<"ok" | "fallo" | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const arrastre = useRef<{ id: number; sx: number; sy: number; px: number; py: number; movio: boolean } | null>(null);
  const suprimirClic = useRef(false);

  // Al pasar a otra imagen: sin zoom ni giro.
  useLayoutEffect(() => {
    setDx(0);
    setArrastrando(false);
    setMenu(null);
    arrastre.current = null;
    setZoom(null);
    setPan({ x: 0, y: 0 });
    setVista({ giro: 0, angulo: 0 });
    setAnimar(false);
    setFalloSistema(false);
    setFalloCarpeta(false);
    setGuardado(null);
  }, [clave]);

  // El aviso de «Guardada» (o de que falló) se apaga solo.
  useEffect(() => {
    if (!guardado) return;
    const id = window.setTimeout(() => setGuardado(null), 2200);
    return () => window.clearTimeout(id);
  }, [guardado]);

  // El área útil: la escena menos su margen. Con ResizeObserver, Ajustar sigue a la ventana.
  useLayoutEffect(() => {
    const e = escena.current;
    if (!e) return;
    const medir = () => {
      const cs = getComputedStyle(e);
      const px = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
      const py = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
      setArea({ ancho: Math.max(0, e.clientWidth - px), alto: Math.max(0, e.clientHeight - py) });
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(medir);
    o.observe(e);
    return () => o.disconnect();
  }, []);

  // `natural` es la medida del archivo; `img`, la que ocupa en pantalla (girada de lado, ancho y alto cambian de lugar).
  const natural: Tamano = medida ?? { ancho: 0, alto: 0 };
  const img = medidaGirada(natural, vista.giro);
  const ajuste = medida ? escalaAjuste(img.ancho, img.alto, area.ancho, area.alto) : 1;
  const escala = zoom ?? ajuste;
  const movible = medida ? puedeArrastrar(img.ancho, img.alto, escala, area.ancho, area.alto) : false;
  const panVisto = limitarPan(pan, img.ancho, img.alto, escala, area.ancho, area.alto);
  const usable = !!medida;

  /** El punto de la pantalla relativo al centro de la escena (lo que espera zoomHaciaPunto). */
  const focoDe = (cx: number, cy: number): Punto | null => {
    const r = escena.current?.getBoundingClientRect();
    return r ? { x: cx - (r.left + r.width / 2), y: cy - (r.top + r.height / 2) } : null;
  };
  const ajustar = (suave = true) => {
    setZoom(null);
    setPan({ x: 0, y: 0 });
    setAnimar(suave);
  };
  const irA = (objetivo: number, foco: Punto | null = null, suave = true) => {
    if (!usable) return;
    const r = zoomHaciaPunto({ escala, pan: panVisto }, objetivo, img, area, ajuste, foco);
    if (esMismaEscala(r.escala, ajuste)) return ajustar(suave);
    setZoom(r.escala);
    setPan(r.pan);
    setAnimar(suave);
  };
  const mover = (dx: number, dy: number) => {
    if (!movible) return;
    setPan(limitarPan({ x: panVisto.x + dx, y: panVisto.y + dy }, img.ancho, img.alto, escala, area.ancho, area.alto));
    setAnimar(false);
  };
  const girarVista = (sentido: 1 | -1) => {
    if (!usable) return;
    setVista((x) => ({ giro: girar(x.giro, sentido), angulo: x.angulo + 90 * sentido }));
    setPan({ x: 0, y: 0 });
    setAnimar(true);
  };

  const mostrarCarpeta = () => {
    setFalloCarpeta(false);
    void fuente.carpetaAbrir(ruta!).then(
      (ok) => setFalloCarpeta(!ok),
      () => setFalloCarpeta(true),
    );
  };
  const abrirSistema = () => {
    setFalloSistema(false);
    void fuente.archivoAbrir(ruta!).then(
      (ok) => setFalloSistema(!ok),
      () => setFalloSistema(true),
    );
  };
  const guardarComo = () => {
    if (!ruta) {
      const l = document.createElement("a");
      l.href = src!;
      l.download = `imagen.${datos?.mime.split("/")[1]?.replace("jpeg", "jpg") ?? "png"}`;
      l.click();
      return;
    }
    void fuente.archivoGuardarComo(ruta).then(
      (r) => setGuardado(r === "guardado" ? "ok" : r === "fallo" ? "fallo" : null),
      () => setGuardado("fallo"),
    );
  };
  const copiarLaImagen = () => {
    if (datos) void copiarImagen(datos, foto.current);
  };
  const items: ItemMenu[] = [
    ...(datos ? [{ clave: "copiar", texto: t("visor.copiarImagen"), alElegir: () => (setMenu(null), copiarLaImagen()) }] : []),
    ...(ruta ? [{ clave: "ruta", texto: t("visor.copiarRuta"), alElegir: () => (setMenu(null), void copiarConAviso(ruta)) }] : []),
    ...(puedeGuardar && usable ? [{ clave: "guardar", texto: t("visor.guardarComo"), alElegir: () => (setMenu(null), guardarComo()) }] : []),
    ...(puedeVentana ? [{ clave: "carpeta", texto: t("visor.mostrarCarpeta"), alElegir: () => (setMenu(null), mostrarCarpeta()) }] : []),
    ...(sistema ? [{ clave: "sistema", texto: t("archivo.sistema"), alElegir: () => (setMenu(null), abrirSistema()) }] : []),
  ];

  // Captura `visor-imagen-menu`: el menú abierto en el medio, cuando la imagen ya está.
  useEffect(() => {
    if (MODO.captura !== "visor-imagen-menu" || !medida) return;
    const r = escena.current?.getBoundingClientRect();
    if (r) setMenu({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  }, [medida]);

  // Dos dedos: agrandar y correr a la vez. Con un dedo lo sigue corriendo el arrastre de la foto.
  const base = useRef({ escala: 1, pan: { x: 0, y: 0 } });
  useDosDedos(escena, {
    empezar: () => {
      base.current = { escala, pan: panVisto };
      arrastre.current = null;
      setArrastrando(false);
    },
    mover: (factor, antes, ahora) => {
      const foco = focoDe(antes.x, antes.y);
      if (!usable || !foco) return;
      const r = pellizco(base.current, factor, foco, { x: ahora.x - antes.x, y: ahora.y - antes.y }, img, area, ajuste);
      setZoom(r.escala);
      setPan(r.pan);
      setAnimar(false);
    },
  });

  const cargando = cargada === undefined;
  const falta = !!cargada && !cargada.src;
  const cursor = cursorDeVisor({ arrastrando, puedeArrastrar: movible, escala, ajuste });
  const ajustada = zoom === null;
  const alAnterior = paso?.anterior ?? null;
  const alSiguiente = paso?.siguiente ?? null;
  // Entera (sin agrandar), el dedo y la rueda pasan de foto; agrandada, la corren y la agrandan.
  const entera = !usable || escala <= ajuste + 0.005;
  const pasar = (s: 1 | -1) => (s > 0 ? alSiguiente : alAnterior)?.();

  // La rueda, con un oyente propio: el de React es pasivo y Ctrl + rueda agrandaría la página entera en el navegador.
  const gesto = useRef<GestoRueda | null>(null);
  const rueda = useRef<(e: WheelEvent) => void>(() => {});
  rueda.current = (e) => {
    e.preventDefault();
    if (e.shiftKey) {
      if (!usable) return;
      setPan(panConRueda(panVisto, e.deltaX, e.deltaY, img, escala, area));
      setAnimar(false);
      return;
    }
    const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 40 : 1);
    const r = ruedaDeVisor(gesto.current, { delta, ahora: e.timeStamp, pasa: !!paso && entera, ctrl: e.ctrlKey });
    gesto.current = r.gesto;
    if (r.accion === "zoom") {
      // El pellizco de un trackpad manda pasos chiquitos: cada uno agranda lo que dice.
      const factor = e.ctrlKey && Math.abs(e.deltaY) < 40 ? Math.exp(-e.deltaY / 100) : e.deltaY < 0 ? PASO_RUEDA : 1 / PASO_RUEDA;
      irA(escala * factor, focoDe(e.clientX, e.clientY), false);
    } else if (r.accion) pasar(r.accion);
  };
  useEffect(() => {
    const e = caja.current;
    if (!e) return;
    const oir = (ev: WheelEvent) => {
      if (escena.current?.contains(ev.target as Node)) rueda.current(ev);
      else if (ev.ctrlKey) ev.preventDefault();
    };
    e.addEventListener("wheel", oir, { passive: false });
    return () => e.removeEventListener("wheel", oir);
  }, []);

  // Un dedo sobre la foto entera: la sigue y, al soltar, pasa a la otra. Con dos (o agrandada) no.
  const dedos = useRef(new Set<number>());
  const dedo = useRef<{ id: number; x: number; y: number; t: number } | null>(null);
  const soltarDedo = (e: React.PointerEvent, vale: boolean) => {
    dedos.current.delete(e.pointerId);
    const d = dedo.current;
    if (!d || d.id !== e.pointerId) return;
    dedo.current = null;
    const corrido = e.clientX - d.x;
    const s = vale ? pasoDeDedo(corrido, e.clientY - d.y, e.timeStamp - d.t, area.ancho) : null;
    if (Math.abs(corrido) > 8) suprimirClic.current = true;
    setDx(0);
    setAnimar(true);
    if (s) pasar(s);
  };

  // Si un botón que tenía el foco se fue con la foto anterior, el foco vuelve al visor (las flechas siguen andando).
  useEffect(() => {
    if (document.activeElement === document.body) caja.current?.focus({ preventScroll: true });
  }, [clave, usable]);

  return createPortal(
    <motion.div
      ref={caja}
      className="visor-img"
      data-tema="grafito"
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-label={nombre}
      aria-busy={cargando}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: quieto ? 0 : 0.14 }}
      onKeyDown={(e) => {
        if (menu) return;
        const k = e.key;
        // Con varias imágenes, ← → pasan de una a otra (Shift desplaza de costado); sin galería, las flechas desplazan.
        if (paso && (k === "ArrowLeft" || k === "ArrowRight") && !e.shiftKey) {
          pasar(k === "ArrowLeft" ? -1 : 1);
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        if (!usable) return;
        if (k === "+" || k === "=") irA(escala * PASO_BOTON);
        else if (k === "-" || k === "_") irA(escala / PASO_BOTON);
        else if (k === "0") ajustar();
        else if (k === "1") irA(1);
        else if (k === "ArrowLeft") mover(PASO_TECLA_PAN, 0);
        else if (k === "ArrowRight") mover(-PASO_TECLA_PAN, 0);
        else if (k === "ArrowUp") mover(0, PASO_TECLA_PAN);
        else if (k === "ArrowDown") mover(0, -PASO_TECLA_PAN);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="visor-img-barra" onClick={(e) => e.stopPropagation()}>
        <div className="visor-img-info">
          <span className="visor-img-icono" aria-hidden="true">
            <ImageIcon size={15} strokeWidth={1.8} />
          </span>
          {ruta ? (
            <Tooltip texto={ruta} lado="abajo">
              <span tabIndex={0} className="visor-img-nombre">
                {nombre}
              </span>
            </Tooltip>
          ) : (
            <span className="visor-img-nombre">{nombre}</span>
          )}
          {medida ? <span className="visor-img-chip">{t("visor.medida", { ancho: medida.ancho, alto: medida.alto })}</span> : null}
          {paso ? (
            <span className="visor-img-chip visor-img-lugar" role="status">
              {paso.buscando ? t("visor.buscando") : t("visor.posicion", { n: paso.n, total: paso.total })}
            </span>
          ) : null}
        </div>
        {usable ? (
          <div className="visor-img-grupo" role="group" aria-label={t("visor.zoomGrupo")}>
            <button type="button" className="visor-img-ib" aria-label={t("visor.alejar")} data-tip={t("visor.alejar")} data-tip-abajo="" onClick={() => irA(escala / PASO_BOTON)}>
              <ZoomOut size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <span className="visor-img-pct" role="status" aria-label={t("visor.zoomActual", { n: porcentajeZoom(escala) })}>
              {t("visor.porcentaje", { n: porcentajeZoom(escala) })}
            </span>
            <button type="button" className="visor-img-ib" aria-label={t("visor.acercar")} data-tip={t("visor.acercar")} data-tip-abajo="" onClick={() => irA(escala * PASO_BOTON)}>
              <ZoomIn size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <span className="visor-img-sep" aria-hidden="true" />
            <button type="button" className="visor-img-ib" aria-pressed={ajustada} aria-label={t("visor.ajustarTip")} data-tip={t("visor.ajustarTip")} data-tip-abajo="" onClick={() => ajustar()}>
              <Maximize size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="visor-img-ib visor-img-ib-txt"
              aria-pressed={zoom !== null && esMismaEscala(zoom, 1)}
              aria-label={t("visor.cienTip")}
              data-tip={t("visor.cienTip")}
              data-tip-abajo=""
              onClick={() => irA(1)}
            >
              {t("visor.cien")}
            </button>
          </div>
        ) : null}
        <div className="visor-img-grupo visor-img-acciones" role="group" aria-label={t("visor.accionesGrupo")}>
          {usable ? (
            <>
              <button type="button" className="visor-img-ib" aria-label={t("visor.girarIzq")} data-tip={t("visor.girarIzq")} data-tip-abajo="" onClick={() => girarVista(-1)}>
                <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
              </button>
              <button type="button" className="visor-img-ib" aria-label={t("visor.girarDer")} data-tip={t("visor.girarDer")} data-tip-abajo="" onClick={() => girarVista(1)}>
                <RotateCw size={16} strokeWidth={2} aria-hidden="true" />
              </button>
              <span className="visor-img-sep" aria-hidden="true" />
              {datos ? (
                <button type="button" className="visor-img-ib" aria-label={t("visor.copiarImagen")} data-tip={t("visor.copiarImagen")} data-tip-abajo="" onClick={copiarLaImagen}>
                  <Copy size={16} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : null}
              {ruta ? (
                <button type="button" className="visor-img-ib" aria-label={t("visor.copiarRuta")} data-tip={t("visor.copiarRuta")} data-tip-abajo="" onClick={() => void copiarConAviso(ruta)}>
                  <Link2 size={16} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : null}
              {puedeGuardar ? (
                <button
                  type="button"
                  className="visor-img-ib"
                  data-fallo={guardado === "fallo" ? "" : undefined}
                  aria-label={t("visor.guardarComoAria", { nombre })}
                  data-tip={guardado === "fallo" ? t("visor.noGuardo") : guardado === "ok" ? t("visor.guardada") : t("visor.guardarComo")}
                  data-tip-abajo=""
                  onClick={guardarComo}
                >
                  {guardado === "ok" ? <Check size={16} strokeWidth={2.2} aria-hidden="true" /> : <Download size={16} strokeWidth={2} aria-hidden="true" />}
                </button>
              ) : null}
            </>
          ) : null}
          {puedeVentana || sistema ? <span className="visor-img-sep" aria-hidden="true" /> : null}
          {puedeVentana ? (
            <button
              type="button"
              className="visor-img-ib"
              data-fallo={falloCarpeta ? "" : undefined}
              aria-label={t("visor.mostrarCarpetaAria", { nombre })}
              data-tip={falloCarpeta ? t("visor.noAbrioCarpeta") : t("visor.mostrarCarpeta")}
              data-tip-abajo=""
              onClick={mostrarCarpeta}
            >
              <FolderOpen size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
          {sistema ? (
            <button
              type="button"
              className="visor-img-ib"
              data-fallo={falloSistema ? "" : undefined}
              aria-label={t("archivo.abrirSistema", { nombre })}
              data-tip={falloSistema ? t("archivo.noAbrio") : t("archivo.sistema")}
              data-tip-abajo=""
              onClick={abrirSistema}
            >
              <SquareArrowOutUpRight size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
          <span className="visor-img-sep" aria-hidden="true" />
          <button type="button" className="visor-img-ib" data-cerrar-visor aria-label={t("adjunto.cerrar")} data-tip={t("adjunto.cerrar")} data-tip-abajo="" onClick={alCerrar}>
            <X size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div
        ref={escena}
        className="visor-img-escena"
        onPointerDown={(e) => {
          suprimirClic.current = false;
          if (e.pointerType !== "touch") return;
          dedos.current.add(e.pointerId);
          dedo.current = null;
          if (dedos.current.size > 1) return setDx(0);
          if (paso && entera && !(e.target as Element).closest("button")) dedo.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp };
        }}
        onPointerMove={(e) => {
          const d = dedo.current;
          if (!d || d.id !== e.pointerId) return;
          const x = e.clientX - d.x;
          if (Math.abs(x) <= 8 || Math.abs(x) < Math.abs(e.clientY - d.y)) return;
          // En un extremo la foto acompaña apenas: se siente que no hay más.
          setDx((x > 0 ? alAnterior : alSiguiente) ? x : x / 4);
          setAnimar(false);
        }}
        onPointerUp={(e) => soltarDedo(e, true)}
        onPointerCancel={(e) => soltarDedo(e, false)}
        onContextMenu={(e) => {
          if (!usable) return;
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY });
        }}
        onClick={(e) => {
          if (suprimirClic.current) {
            suprimirClic.current = false;
            return;
          }
          if (e.target === e.currentTarget) alCerrar();
        }}
      >
        {cargando || falta ? (
          <div className="visor-estado" role="status" data-falla={falta ? "" : undefined}>
            {falta ? t(cargada?.rota ? "adjunto.noAbre" : "archivo.noDisponible", { nombre }) : t("adjunto.cargando")}
          </div>
        ) : null}
        {src ? (
          <img
            key={clave}
            ref={foto}
            className="visor-img-foto"
            src={src}
            alt={nombre}
            draggable={false}
            data-lista={area.ancho > 0 ? "" : undefined}
            data-animar={animar && !quieto ? "" : undefined}
            style={
              medida
                ? {
                    width: natural.ancho * escala,
                    height: natural.alto * escala,
                    cursor,
                    transform: `translate(-50%, -50%) translate3d(${panVisto.x + dx}px, ${panVisto.y}px, 0) rotate(${vista.angulo}deg)`,
                  }
                : undefined
            }
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              if (!movible) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              arrastre.current = { id: e.pointerId, sx: e.clientX, sy: e.clientY, px: panVisto.x, py: panVisto.y, movio: false };
              setAnimar(false);
            }}
            onPointerMove={(e) => {
              const st = arrastre.current;
              if (!st || st.id !== e.pointerId) return;
              const dx = e.clientX - st.sx;
              const dy = e.clientY - st.sy;
              if (!st.movio && Math.hypot(dx, dy) > 4) {
                st.movio = true;
                setArrastrando(true);
              }
              if (st.movio) setPan(limitarPan({ x: st.px + dx, y: st.py + dy }, img.ancho, img.alto, escala, area.ancho, area.alto));
            }}
            onPointerUp={(e) => {
              const st = arrastre.current;
              if (!st || st.id !== e.pointerId) return;
              arrastre.current = null;
              setArrastrando(false);
              if (st.movio) suprimirClic.current = true;
            }}
            onPointerCancel={(e) => {
              const st = arrastre.current;
              if (!st || st.id !== e.pointerId) return;
              arrastre.current = null;
              setArrastrando(false);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (suprimirClic.current) {
                suprimirClic.current = false;
                return;
              }
              if (e.detail > 1) return;
              const prox = siguienteEscalaAlClic(escala, ajuste);
              if (esMismaEscala(prox, ajuste)) ajustar();
              else irA(prox, focoDe(e.clientX, e.clientY));
            }}
          />
        ) : null}
        {paso ? (
          <>
            {/* Apagado y no deshabilitado en los extremos: un botón deshabilitado pierde el foco y con él las flechas. */}
            <button type="button" className="visor-img-nav" data-lado="anterior" aria-disabled={!alAnterior} aria-busy={paso.buscando} aria-label={t("visor.anterior")} data-tip={t("visor.anterior")} onClick={() => pasar(-1)}>
              <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
            </button>
            <button type="button" className="visor-img-nav" data-lado="siguiente" aria-disabled={!alSiguiente} aria-label={t("visor.siguiente")} data-tip={t("visor.siguiente")} onClick={() => pasar(1)}>
              <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
            </button>
          </>
        ) : null}
      </div>
      {menu ? <Menu x={menu.x} y={menu.y} items={items} nivel="visor" alCerrar={() => setMenu(null)} className="visor-img-menu" tema="grafito" ariaLabel={t("visor.menuAria")} /> : null}
    </motion.div>,
    document.body,
  );
}

/* Una vista del archivo sobre todo lo demás: un clic afuera, Esc o su botón la cierran. */
function Hoja({ a, v, linea, alCerrar }: { a: ArchivoDeHerramienta; v: ArchivoVisto | null | undefined; linea?: number | null; alCerrar: () => void }) {
  const quieto = useReducedMotion();
  useIdioma();
  const caja = useRef<HTMLDivElement>(null);
  useFoco(caja, { alCerrar });
  const url = useUrlDe(v);
  const nombre = nombreDe(a.ruta);
  const [fallo, setFallo] = useState(false);
  const Ico = ICONO[a.tipo];
  const sistema = esVentana() && abribleConSistema(a.ruta);
  // Abierto desde un resultado (`ruta:línea`): baja hasta esa línea, resaltada.
  const hayTexto = v?.tipo === "texto";
  useEffect(() => {
    if (hayTexto && linea != null) caja.current?.querySelector("[data-marca]")?.scrollIntoView({ block: "center" });
  }, [hayTexto, linea]);
  let cuerpo;
  if (v === undefined)
    cuerpo = (
      <div className="visor-estado" role="status">
        {t("archivo.cargando")}
      </div>
    );
  else if (v === null)
    cuerpo = (
      <div className="visor-estado" role="status" data-falla="">
        {t("archivo.noDisponible", { nombre })}
      </div>
    );
  else if (v.tipo === "pdf") cuerpo = url ? <iframe className="arch-pdf" src={url} title={nombre} /> : null;
  else if (v.tipo === "audio") cuerpo = url ? <audio className="arch-audio" src={url} controls autoPlay={false} /> : null;
  else if (v.tipo === "video") cuerpo = url ? <video className="arch-video" src={url} controls /> : null;
  else if (v.tipo === "markdown") cuerpo = <div className="arch-md el"><Texto texto={v.texto} /></div>;
  else if (v.tipo === "texto")
    cuerpo = (
      <div className="arch-texto">
        <Filas filas={filasLeidas(v.texto, 1)} lang={extensionDe(a.ruta)} marca={linea} />
        {v.recortado ? <div className="wk-nota">{t("archivo.recortado", { n: Math.round(v.texto.length / 1024) })}</div> : null}
      </div>
    );
  else cuerpo = null;
  return createPortal(
    <motion.div
      ref={caja}
      className="visor"
      data-archivo=""
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-label={nombre}
      aria-busy={v === undefined}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: quieto ? 0 : 0.14 }}
      onClick={alCerrar}
    >
      <div className="arch-hoja" onClick={(e) => e.stopPropagation()}>
        <div className="arch-h">
          <Ico size={14} strokeWidth={1.8} aria-hidden="true" />
          <span className="arch-nombre" data-tip={a.ruta}>
            {nombre}
          </span>
          {sistema && v ? (
            <button
              type="button"
              className="arch-sis"
              data-fallo={fallo ? "" : undefined}
              aria-label={t("archivo.abrirSistema", { nombre })}
              data-tip={fallo ? t("archivo.noAbrio") : t("archivo.sistema")}
              onClick={() => void fuente.archivoAbrir(a.ruta).then((ok) => setFallo(!ok))}
            >
              <SquareArrowOutUpRight size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>{fallo ? t("archivo.noAbrio") : t("archivo.sistema")}</span>
            </button>
          ) : null}
        </div>
        <div className="arch-c">{cuerpo}</div>
      </div>
      <button
        type="button"
        className="visor-x"
        data-cerrar-visor
        aria-label={t("adjunto.cerrar")}
        data-tip={t("adjunto.cerrar")}
        onClick={(e) => {
          e.stopPropagation();
          alCerrar();
        }}
      >
        <X size={16} strokeWidth={2.2} />
      </button>
    </motion.div>,
    document.body,
  );
}

/* El archivo abierto: una imagen, en el visor propio (con las otras del chat, para pasar de una a otra); lo demás, en la hoja. */
export function VerArchivo({ a, linea, desde, alCerrar }: { a: ArchivoDeHerramienta; linea?: number | null; /** El botón que la abrió: de ahí sale la galería y ahí vuelve el foco. */ desde?: HTMLElement | null; alCerrar: () => void }) {
  // El atrás del celular cierra el visor (y no la app): todo cierre pasa por acá.
  const cerrar = useAtrasVisor(alCerrar);
  const imagen = a.tipo === "imagen";
  const v = useArchivoVisto(a.ruta, !imagen);
  if (imagen || v?.tipo === "imagen") return <Galeria inicial={{ clave: `r:${a.ruta}`, ruta: a.ruta }} desde={desde} alCerrar={cerrar} />;
  return <Hoja a={a} v={v} linea={linea} alCerrar={cerrar} />;
}

/*
 * Una ruta dentro de un texto (la salida de un grep, un error con `ruta:línea`) que abre el archivo en el visor, en esa línea. Lo que no se
 * puede ubicar (una ruta relativa sin carpeta) o no se puede abrir queda como texto: nunca un enlace que no hace nada.
 */
export function EnlaceTexto({ ruta, linea = null, className, tip, children }: { ruta: string; linea?: number | null; className?: string; tip?: string; children: ReactNode }) {
  useIdioma();
  const a = archivoDeRuta(ruta, "leer");
  const [abierto, setAbierto] = useState(false);
  const [fallo, setFallo] = useState(false);
  const otro = a?.tipo === "otro";
  if (!a?.absoluta || (otro && !(esVentana() && abribleConSistema(ruta)))) return <span className={className} data-sin-enlace="">{children}</span>;
  return (
    <>
      <button type="button" className={className} data-fallo={fallo ? "" : undefined} data-tip={fallo ? t("archivo.noAbrio") : tip} onClick={() => (otro ? void fuente.archivoAbrir(ruta).then((ok) => setFallo(!ok)) : setAbierto(true))}>
        {children}
      </button>
      {abierto ? <VerArchivo a={a} linea={linea} alCerrar={() => setAbierto(false)} /> : null}
    </>
  );
}

/* Una imagen chica en la línea: se pide cuando entra en pantalla y sólo si pesa poco. */
function Miniatura({ ruta, lado }: { ruta: string; lado: "chica" | "grande" }) {
  const el = useRef<HTMLSpanElement>(null);
  const visible = useVisible(el);
  const v = useArchivoVisto(ruta, visible);
  const src = v?.tipo === "imagen" && v.datos.length <= PESO_CACHE ? `data:${v.mime};base64,${v.datos}` : null;
  return (
    <span ref={el} className="arch-mini" data-lado={lado} data-estado={!visible || v === undefined ? "cargando" : src ? "lista" : "falta"}>
      {src ? <img src={src} alt="" loading="lazy" decoding="async" /> : null}
    </span>
  );
}

/*
 * El botón de un archivo de la actividad: abre el visor (o la app del sistema, si el visor no lo muestra). `miniatura`: una
 * imagen chica en la línea; `etiqueta`: el nombre del archivo escrito al lado. Una ruta relativa no se puede ubicar: no hay botón.
 */
export const EnlaceArchivo = memo(function EnlaceArchivo({ a, miniatura = true, etiqueta = false }: { a: ArchivoDeHerramienta; miniatura?: boolean; etiqueta?: boolean }) {
  useIdioma();
  const [abierto, setAbierto] = useState<HTMLElement | boolean>(() => !!a.absoluta && abrirEnCaptura(a.tipo));
  const [fallo, setFallo] = useState(false);
  if (!a.absoluta) return null;
  const nombre = nombreDe(a.ruta);
  const otro = a.tipo === "otro";
  // Sin visor y sin app del sistema (el navegador del celular) no hay nada que hacer con un .docx.
  if (otro && !(esVentana() && abribleConSistema(a.ruta))) return null;
  const Ico = a.tipo === "imagen" ? ImageIcon : otro ? SquareArrowOutUpRight : Eye;
  const dice = fallo ? t("archivo.noAbrio") : t(otro ? "archivo.abrirSistema" : "archivo.ver", { nombre });
  return (
    <>
      <button
        type="button"
        className="arch-v"
        data-imagen-ruta={a.tipo === "imagen" ? a.ruta : undefined}
        data-fallo={fallo ? "" : undefined}
        aria-label={dice}
        data-tip={dice}
        onClick={(e) => (otro ? void fuente.archivoAbrir(a.ruta).then((ok) => setFallo(!ok)) : setAbierto(e.currentTarget))}
      >
        {miniatura && a.tipo === "imagen" ? <Miniatura ruta={a.ruta} lado="chica" /> : <Ico size={12} strokeWidth={2} aria-hidden="true" />}
        {etiqueta ? <span className="arch-et">{nombre}</span> : null}
      </button>
      {abierto ? <VerArchivo a={a} desde={abierto === true ? null : abierto} alCerrar={() => setAbierto(false)} /> : null}
    </>
  );
});

/* Una imagen que un worker leyó, más grande (el cuerpo del paso): un clic la abre en el visor. */
export const FotoArchivo = memo(function FotoArchivo({ a }: { a: ArchivoDeHerramienta }) {
  const [abierto, setAbierto] = useState<HTMLElement | null>(null);
  useIdioma();
  if (!a.absoluta) return null;
  return (
    <>
      <button type="button" className="arch-v arch-foto" data-imagen-ruta={a.ruta} aria-label={t("archivo.ver", { nombre: nombreDe(a.ruta) })} data-tip={t("archivo.ver", { nombre: nombreDe(a.ruta) })} onClick={(e) => setAbierto(e.currentTarget)}>
        <Miniatura ruta={a.ruta} lado="grande" />
      </button>
      {abierto ? <VerArchivo a={a} desde={abierto} alCerrar={() => setAbierto(null)} /> : null}
    </>
  );
});
