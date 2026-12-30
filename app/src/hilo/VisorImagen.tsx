// El visor de fotos: la galería (qué fotos se recorren juntas) y la imagen dentro del marco común (Visor.tsx). Abre entera (las muy
// largas, llenando el ancho: `encuadre`, visor-zoom.ts) sobre una tira con la anterior y la siguiente. El dedo pasa, pellizca, agranda
// con dos toques y cierra tirando; con mouse, se arrastra, el doble clic alterna y Ctrl + rueda agranda (visor-gestos.ts). Girar sólo
// cambia cómo se ve: copiar y guardar usan el original.
import { useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowRight, Check, ChevronLeft, ChevronRight, Copy, Download, FolderOpen, ImageIcon, Link2, Maximize, RotateCcw, RotateCw, Scan, Share2, SquareArrowOutUpRight, TriangleAlert, ZoomIn, ZoomOut } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { abribleConSistema } from "../../electron/archivo-ruta";
import { nombreDe, rutaImagen } from "../../electron/imagen-ruta";
import type { MotivoImagen } from "../../electron/imagenes";
import { AVISO_IMAGEN_MS, compartirAnimada, copiarConAviso, copiarImagen, esCopiarFoto, prepararAviso } from "../copiar";
import { esAnimadaDatos } from "../imagen-animada";
import { fuente } from "../datos/fuente";
import { medidaDe } from "../datos/medidas-imagen";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { esVentana } from "../puente";
import { urlDe } from "./adjuntos";
import { pedirArchivoVisto } from "./archivo-visto";
import { mayorYaLeida } from "./imagenes-pedir";
import { textoFalloImagen } from "./Imagenes";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { MarcoVisor, type Accion } from "./Visor";
import { SEPARACION, useMovimiento } from "./visor-gestos";
import { PASO_BOTON, PASO_TECLA_PAN, sumarAnteriores, vecino, type FotoGaleria, type Tamano } from "./visor-zoom";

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

/** Una foto ya pedida: `src` en `null` si no está (`rota` en falso), no abrió o tiene un `motivo` simple. */
type Cargada = { src: string | null; rota: boolean; ancho: number; alto: number; motivo?: MotivoImagen; /** Es la miniatura del chat: la original no llegó. */ previa?: true };

/**
 * La miniatura que ya está, puesta con la medida de la original para que al llegar ésta nada se mueva. Sin saber esa medida no
 * hay previa. No se baja ni se copia: eso da siempre el archivo original.
 */
function previaDe(ruta: string, maquina: string | null, sid: string | null): Cargada | undefined {
  const img = mayorYaLeida(ruta, maquina);
  const medida = img?.medida ?? medidaDe(sid, rutaImagen(ruta)?.ruta ?? ruta);
  return img && medida ? { src: urlDe(img), rota: false, ancho: medida[0], alto: medida[1], previa: true } : undefined;
}

async function cargar(f: FotoGaleria, maquina: string | null, sid: string | null): Promise<Cargada> {
  let src = f.src ?? null;
  if (f.ruta) {
    const v = await pedirArchivoVisto(f.ruta, maquina, sid);
    if (v?.tipo === "enPc") return { src: null, rota: false, ancho: 0, alto: 0, motivo: "protegida" };
    if (v?.tipo === "fallo") return { src: null, rota: false, ancho: 0, alto: 0, motivo: v.motivo };
    src = v?.tipo === "imagen" ? `data:${v.mime};base64,${v.datos}` : null;
  }
  const sin = (rota: boolean, motivo?: MotivoImagen): Cargada => ({ src: null, rota, ancho: 0, alto: 0, ...(motivo ? { motivo } : {}) });
  if (!src) return sin(false, "falta");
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

/** Las fotos alrededor de `i`: se piden la que se mira y sus vecinas (nunca todas: en un chat largo serían muchos megas). */
function useFotos(fotos: readonly FotoGaleria[], i: number, maquina: string | null, sid: string | null): (clave: string) => Cargada | undefined {
  const guardadas = useRef(new Map<string, Cargada | "pidiendo">());
  const [, repintar] = useState(0);
  const cerca = [fotos[i], fotos[i + 1], fotos[i - 1]].filter((f): f is FotoGaleria => !!f);
  const cuales = cerca.map((f) => f.clave).join("\n");
  useEffect(() => {
    if (VISOR_CARGANDO) return;
    const m = guardadas.current;
    // Dos para cada lado quedan: pasando rápido, la que sale todavía se ve.
    const quedan = new Set(fotos.slice(Math.max(0, i - 2), i + 3).map((f) => f.clave));
    for (const k of [...m.keys()]) if (!quedan.has(k)) m.delete(k);
    for (const f of cerca) {
      if (m.has(f.clave)) continue;
      m.set(f.clave, "pidiendo");
      void cargar(f, maquina, sid).then((c) => {
        if (m.get(f.clave) !== "pidiendo") return;
        m.set(f.clave, c);
        repintar((n) => n + 1);
      });
    }
  }, [cuales, maquina, sid]);
  const previas = useRef(new Map<string, Cargada>());
  return (clave) => {
    const c = guardadas.current.get(clave);
    if (c && c !== "pidiendo") return c;
    const ya = previas.current.get(clave);
    if (ya) return ya;
    const ruta = VISOR_CARGANDO ? undefined : fotos.find((f) => f.clave === clave)?.ruta;
    const previa = ruta ? previaDe(ruta, maquina, sid) : undefined;
    if (previa) previas.current.set(clave, previa);
    return previa;
  };
}

/** Pasar de foto: el lugar («N de M») y qué hacer con anterior y siguiente (`null` en el extremo). */
type Paso = { n: number; total: number; anterior: (() => void) | null; siguiente: (() => void) | null; buscando: boolean };

/** Lo que hay en el chat más arriba de lo cargado se le pide al hilo (Lider.tsx escucha `trama:anteriores`). */
const hayMasArriba = (chat: Element | null) => !!chat?.querySelector(":scope > .conv-mas");

type PropsGaleria = { inicial: FotoGaleria; lista?: readonly FotoGaleria[]; desde?: HTMLElement | null; alCerrar: () => void; /** Algo que se hace con la foto a la vista, abajo (el Recorrido contesta desde acá, y una pregunta la elige). Como función, sabe cuál se mira. */ pie?: ReactNode | ((actual: FotoGaleria, n: number, total: number) => ReactNode) };

/** La galería abierta: qué foto se mira, pasar a las otras y, si se llega a la primera cargada, traer las de más arriba. */
export function Galeria({ inicial, lista, desde, alCerrar, pie }: PropsGaleria) {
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
  return <VisorImagen fotos={s.fotos} i={i} paso={paso} alCerrar={alCerrar} devolver={() => (enCampo ? null : s.desde)} pie={typeof pie === "function" ? pie(actual, i + 1, s.fotos.length) : pie} />;
}

// --- La foto ------------------------------------------------------------------------------------------------------------

const EXTENSION = (src: string) => /^data:image\/([a-z+]+)/.exec(src)?.[1]?.replace("jpeg", "jpg").replace("svg+xml", "svg") ?? "png";

function VisorImagen({ fotos, i, paso, alCerrar, devolver, pie }: { fotos: readonly FotoGaleria[]; i: number; paso: Paso | null; alCerrar: () => void; devolver: () => HTMLElement | null; pie?: ReactNode }) {
  const quieto = !!useReducedMotion();
  useIdioma();
  const caja = useRef<HTMLDivElement>(null);
  const escena = useRef<HTMLDivElement>(null);
  const tira = useRef<HTMLDivElement>(null);
  const areaEl = useRef<HTMLDivElement>(null);
  const pct = useRef<HTMLSpanElement>(null);
  const imagenes = useRef(new Map<string, HTMLImageElement>());
  const maquina = useContext(MaquinaDelChat);
  const clave = fotos[i].clave;
  // Sin ruta (los bytes ya estaban): no hay ruta que copiar ni carpeta que abrir, y guardar es bajarla.
  const ruta = fotos[i].ruta ?? null;
  const nombre = ruta ? nombreDe(ruta) : t("adjunto.imagen");
  const puedeVentana = !!ruta && (esVentana() || MODO.fixtures) && !maquina;
  const sistema = puedeVentana && abribleConSistema(ruta!);
  const sid = useContext(SidDelChat);
  const de = useFotos(fotos, i, maquina, sid);
  const cargada = de(clave);
  const src = cargada?.src ?? null;
  const usable = !!src && !cargada?.previa;
  const [medidas, setMedidas] = useState({ area: { ancho: 0, alto: 0 } as Tamano, escena: 0 });
  const [limpio, setLimpio] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardado, setGuardado] = useState<"ok" | "fallo" | null>(null);
  const [copiada, setCopiada] = useState<{ ok: boolean } | null>(null);

  // El área donde entra la foto (la escena menos la barra y el zoom): con ResizeObserver, sigue a la ventana.
  useLayoutEffect(() => {
    const a = areaEl.current;
    const e = escena.current;
    if (!a || !e) return;
    const medir = () => setMedidas({ area: { ancho: a.clientWidth, alto: a.clientHeight }, escena: e.clientWidth });
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(medir);
    o.observe(a);
    return () => o.disconnect();
  }, []);

  const mov = useMovimiento({ raiz: caja, escena, tira, areaEl, pct }, imagenes, {
    claves: fotos.map((f) => f.clave),
    actual: clave,
    medida: (c) => {
      const x = de(c);
      return x?.src ? x : null;
    },
    area: medidas.area,
    anchoEscena: medidas.escena,
    anterior: paso?.anterior ?? null,
    siguiente: paso?.siguiente ?? null,
    quieto,
    cerrar: alCerrar,
    tocar: () => setLimpio((x) => !x),
    textoPct: (n) => t("visor.porcentaje", { n }),
    textoZoom: (n) => t("visor.zoomActual", { n }),
  });

  useLayoutEffect(() => {
    setAviso(null);
    setGuardado(null);
    setCopiada(null);
  }, [clave]);

  useEffect(() => prepararAviso(), []);

  // La tilde del botón de copiar dura lo que el aviso. Es un objeto nuevo cada vez: copiar de nuevo vuelve a contar.
  useEffect(() => {
    if (!copiada) return;
    const id = window.setTimeout(() => setCopiada(null), AVISO_IMAGEN_MS);
    return () => window.clearTimeout(id);
  }, [copiada]);

  // El aviso de «Guardada» (o de que falló) se apaga solo.
  useEffect(() => {
    if (!guardado) return;
    const id = window.setTimeout(() => setGuardado(null), 2200);
    return () => window.clearTimeout(id);
  }, [guardado]);

  // Si un botón que tenía el foco se fue con la foto anterior, el foco vuelve al visor (las flechas siguen andando).
  useEffect(() => {
    if (document.activeElement === document.body) caja.current?.focus({ preventScroll: true });
  }, [clave, usable]);

  const bytes = () => {
    const x = src ? /^data:([^;,]+);base64,/.exec(src) : null;
    return x ? { mime: x[1], datos: src!.slice(x[0].length) } : null;
  };
  const fallo = (que: Promise<boolean>, dice: string) => {
    setAviso(null);
    void que.then(
      (ok) => !ok && setAviso(dice),
      () => setAviso(dice),
    );
  };
  const guardar = () => {
    if (!puedeVentana) {
      const l = document.createElement("a");
      l.href = src!;
      l.download = ruta ? nombre : `imagen.${EXTENSION(src!)}`;
      l.click();
      return;
    }
    void fuente.archivoGuardarComo(ruta!).then(
      (r) => {
        setGuardado(r === "guardado" ? "ok" : r === "fallo" ? "fallo" : null);
        if (r === "fallo") setAviso(t("visor.noGuardo"));
      },
      () => setAviso(t("visor.noGuardo")),
    );
  };

  // Un GIF o WebP animado no se copia (el portapapeles sólo lleva un cuadro): se comparte el original, o queda Descargar.
  const copiable = usable && src.startsWith("data:") && !!bytes() && !esAnimadaDatos(bytes()!);
  const copiarFoto = () => void copiarImagen(bytes()!, imagenes.current.get(clave) ?? null).then((ok) => setCopiada({ ok }));

  const icono = { size: 18, strokeWidth: 2, "aria-hidden": true } as const;
  const acciones: Accion[] = [
    ...(copiable
      ? [
          {
            clave: "copiar",
            texto: t("visor.copiarImagen"),
            tip: copiada ? t(copiada.ok ? "visor.copiada" : "visor.noCopioImagen") : t("visor.copiarImagen"),
            fallo: copiada?.ok === false,
            icono: !copiada ? <Copy {...icono} /> : copiada.ok ? <Check {...icono} /> : <TriangleAlert {...icono} />,
            alElegir: copiarFoto,
          },
        ]
      : []),
    ...(usable && src.startsWith("data:") && bytes() && esAnimadaDatos(bytes()!) && typeof navigator !== "undefined" && typeof navigator.share === "function"
      ? [{ clave: "compartir", texto: t("visor.compartir"), icono: <Share2 {...icono} />, alElegir: () => void compartirAnimada(bytes()!).then((r) => r === "no" && guardar()) }]
      : []),
    ...(usable
      ? [
          {
            clave: "guardar",
            texto: t("visor.guardarComo"),
            aria: t("visor.guardarComoAria", { nombre }),
            tip: guardado === "fallo" ? t("visor.noGuardo") : guardado === "ok" ? t("visor.guardada") : t("visor.guardarComo"),
            fallo: guardado === "fallo",
            icono: guardado === "ok" ? <Check {...icono} /> : <Download {...icono} />,
            alElegir: guardar,
          },
        ]
      : []),
  ];
  const mas: Accion[] = [
    ...(usable
      ? [
          { clave: "girar-izq", texto: t("visor.girarIzq"), icono: <RotateCcw {...icono} />, alElegir: () => mov.girarVista(-1) },
          { clave: "girar-der", texto: t("visor.girarDer"), icono: <RotateCw {...icono} />, alElegir: () => mov.girarVista(1) },
          { clave: "cien", texto: t("visor.cienTip"), icono: <Scan {...icono} />, alElegir: () => mov.zoomA(1) },
        ]
      : []),
    ...(ruta ? [{ clave: "ruta", texto: t("visor.copiarRuta"), icono: <Link2 {...icono} />, alElegir: () => void copiarConAviso(ruta) }] : []),
    ...(puedeVentana ? [{ clave: "carpeta", texto: t("visor.mostrarCarpeta"), icono: <FolderOpen {...icono} />, alElegir: () => fallo(fuente.carpetaAbrir(ruta!), t("visor.noAbrioCarpeta")) }] : []),
    ...(sistema ? [{ clave: "sistema", texto: t("archivo.sistema"), icono: <SquareArrowOutUpRight {...icono} />, alElegir: () => fallo(fuente.archivoAbrir(ruta!), t("archivo.noAbrio")) }] : []),
  ];

  const abrirMenu = useRef<(x: number, y: number) => void>(() => {});
  // Captura `visor-imagen-menu`: el menú abierto en el medio, cuando la imagen ya está.
  useEffect(() => {
    if (MODO.captura === "visor-imagen-menu" && usable) abrirMenu.current(window.innerWidth / 2, window.innerHeight / 2);
  }, [usable]);

  const pasar = (s: 1 | -1) => (s > 0 ? paso?.siguiente : paso?.anterior)?.();
  // La anterior, la actual y la siguiente (y dos más allá si ya están, para que pasando rápido no quede un hueco).
  const hojas = fotos.map((f, k) => ({ f, lugar: k - i })).filter(({ f, lugar }) => Math.abs(lugar) <= 1 || (Math.abs(lugar) === 2 && de(f.clave)?.src));
  const separa = medidas.escena + SEPARACION;

  return (
    <MarcoVisor
      tipo="imagen"
      caja={caja}
      nombre={nombre}
      ruta={ruta}
      icono={<ImageIcon size={15} strokeWidth={1.8} />}
      detalle={
        src || paso ? (
          <>
            {src ? <span className="visor-img-chip">{t("visor.medida", { ancho: cargada!.ancho, alto: cargada!.alto })}</span> : null}
            {cargada?.previa ? (
              <span className="visor-img-chip" role="status">
                {t("adjunto.cargando")}
              </span>
            ) : null}
            {paso ? (
              <span className="visor-img-chip visor-img-lugar" role="status">
                {paso.buscando ? t("visor.buscando") : t("visor.posicion", { n: paso.n, total: paso.total })}
              </span>
            ) : null}
          </>
        ) : null
      }
      acciones={acciones}
      mas={mas}
      aviso={aviso}
      limpio={limpio}
      alMostrarBarra={() => setLimpio(false)}
      ocupado={cargada === undefined || !!cargada.previa}
      alCerrar={alCerrar}
      devolver={devolver}
      onKeyDown={(e) => {
        const k = e.key;
        const enBoton = (e.target as Element).closest("button");
        const pagina = medidas.area.alto * 0.85;
        if (copiable && esCopiarFoto(e, window.getSelection()?.toString() ?? "")) {
          // Con la tecla apretada no se copia una y otra vez.
          if (!e.repeat) copiarFoto();
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        // Con varias imágenes, ← → pasan de una a otra (Shift corre de costado); sin galería, las flechas corren.
        if (paso && (k === "ArrowLeft" || k === "ArrowRight") && !e.shiftKey) pasar(k === "ArrowLeft" ? -1 : 1);
        else if (!usable) return;
        else if (k === "+" || k === "=") mov.zoomA(mov.escalaActual() * PASO_BOTON);
        else if (k === "-" || k === "_") mov.zoomA(mov.escalaActual() / PASO_BOTON);
        else if (k === "0") mov.ajustar();
        else if (k === "1") mov.zoomA(1);
        else if (k === "ArrowLeft") mov.mover(PASO_TECLA_PAN, 0);
        else if (k === "ArrowRight") mov.mover(-PASO_TECLA_PAN, 0);
        else if (k === "ArrowUp") mov.mover(0, PASO_TECLA_PAN);
        else if (k === "ArrowDown") mov.mover(0, -PASO_TECLA_PAN);
        else if (k === "PageUp") mov.mover(0, pagina, true);
        else if (k === "PageDown" || (k === " " && !enBoton)) mov.mover(0, -pagina, true);
        else if (k === "Home") mov.mover(1e7, 1e7, true);
        else if (k === "End") mov.mover(-1e7, -1e7, true);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {(menu) => {
        abrirMenu.current = menu;
        return (
          <>
            <div
              ref={escena}
              className="visor-img-escena"
              data-tema="grafito"
              onContextMenu={(e) => {
                if (!usable) return;
                e.preventDefault();
                menu(e.clientX, e.clientY);
              }}
            >
              {pie ? <div className="visor-img-pie" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>{pie}</div> : null}
              <div ref={areaEl} className="visor-img-area" aria-hidden="true" />
              <div ref={tira} className="visor-img-tira">
                {hojas.map(({ f, lugar }) => {
                  const c = de(f.clave);
                  const suNombre = f.ruta ? nombreDe(f.ruta) : t("adjunto.imagen");
                  const falta = !!c && !c.src;
                  return (
                    <div key={f.clave} className="visor-img-hoja" data-actual={lugar === 0 ? "" : undefined} aria-hidden={lugar === 0 ? undefined : true} style={{ transform: `translate3d(${lugar * separa}px, 0, 0)` }}>
                      {!c?.src ? (
                        <div className="visor-estado" role="status" data-falla={falta && c.motivo !== "protegida" ? "" : undefined} data-motivo={falta ? c.motivo : undefined}>
                          {falta ? (c.rota ? t("adjunto.noAbre") : textoFalloImagen(suNombre, c.motivo ?? "falta")) : t("adjunto.cargando")}
                        </div>
                      ) : (
                        <img
                          ref={(el) => {
                            if (!el) return;
                            imagenes.current.set(f.clave, el);
                            return () => void imagenes.current.delete(f.clave);
                          }}
                          className="visor-img-foto"
                          src={c.src}
                          alt={suNombre}
                          draggable={false}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              <span className="visor-img-riel" data-eje="x" aria-hidden="true">
                <span />
              </span>
              <span className="visor-img-riel" data-eje="y" aria-hidden="true">
                <span />
              </span>
              <span className="visor-img-sigue" data-eje="y" aria-hidden="true">
                {t("visor.sigue")}
                <ArrowDown size={14} strokeWidth={2.2} />
              </span>
              <span className="visor-img-sigue" data-eje="x" aria-hidden="true">
                {t("visor.sigue")}
                <ArrowRight size={14} strokeWidth={2.2} />
              </span>
              {paso ? (
                <>
                  {/* Apagado y no deshabilitado en los extremos: un botón deshabilitado pierde el foco y con él las flechas. */}
                  <button type="button" className="visor-img-nav" data-lado="anterior" aria-disabled={!paso.anterior} aria-busy={paso.buscando} aria-label={t("visor.anterior")} data-tip={t("visor.anterior")} onClick={() => pasar(-1)}>
                    <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
                  </button>
                  <button type="button" className="visor-img-nav" data-lado="siguiente" aria-disabled={!paso.siguiente} aria-label={t("visor.siguiente")} data-tip={t("visor.siguiente")} onClick={() => pasar(1)}>
                    <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
                  </button>
                </>
              ) : null}
              <div className="visor-img-zoom" role="group" aria-label={t("visor.zoomGrupo")} hidden={!usable}>
                <button type="button" className="visor-img-ib" aria-label={t("visor.alejar")} data-tip={t("visor.alejar")} onClick={() => mov.zoomA(mov.escalaActual() / PASO_BOTON)}>
                  <ZoomOut size={18} strokeWidth={2} aria-hidden="true" />
                </button>
                <span ref={pct} className="visor-img-pct" role="status" />
                <button type="button" className="visor-img-ib" aria-label={t("visor.acercar")} data-tip={t("visor.acercar")} onClick={() => mov.zoomA(mov.escalaActual() * PASO_BOTON)}>
                  <ZoomIn size={18} strokeWidth={2} aria-hidden="true" />
                </button>
                <button type="button" className="visor-img-ib visor-img-ib-txt" data-accion="ajustar" aria-pressed={mov.resumen.ajustada} data-tip={t("visor.ajustarTip")} onClick={mov.ajustar}>
                  <Maximize size={16} strokeWidth={2} aria-hidden="true" />
                  {t("visor.ajustar")}
                </button>
              </div>
            </div>
          </>
        );
      }}
    </MarcoVisor>
  );
}
