// Los archivos que una herramienta lee, escribe o edita (la actividad de un worker, de un subagente o de un líder) o que nombra
// un mensaje: los botones y miniaturas que abren el visor. El visor es uno solo (Visor.tsx: el marco) con dos contenidos: las fotos
// (VisorImagen.tsx) y lo demás (VisorArchivo.tsx). Los bytes los lee el main por `archivo:ver` (electron/archivo-ver.ts), nunca `file://`; el audio y el video, por partes (Medio.tsx).
import { useAtrasVisor } from "../angosto";
import { memo, useContext, useEffect, useState, type ReactNode } from "react";
import { Eye, ImageIcon, SquareArrowOutUpRight } from "lucide-react";
import { abribleConSistema, archivoDeRuta, type ArchivoDeHerramienta } from "../../electron/archivo-ruta";
import { nombreDe, rutaImagen } from "../../electron/imagen-ruta";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { esVentana } from "../puente";
import { urlDe } from "./adjuntos";
import { PESO_CACHE, useArchivoVisto } from "./archivo-visto";
import { anchoIcono, enPantalla, esImagenVista, imagenYaLeida, pedirImagen, TURNO, useCerca, type ImagenLocalResultado } from "./imagenes-pedir";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { VisorArchivo } from "./VisorArchivo";
import { Galeria } from "./VisorImagen";
import type { FotoGaleria } from "./visor-zoom";

export { PESO_CACHE, pedirArchivoVisto, useArchivoVisto } from "./archivo-visto";
export { VISOR_CARGANDO } from "./VisorImagen";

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

/* Captura `herramientas-resultados` con `HILOS_VARIANTE=archivo-<tipo>` (imagen, texto, md, pdf): el primer archivo de ese tipo sale abierto en el visor. */
const ABRIR_EN_CAPTURA = MODO.captura === "herramientas-resultados" ? (MODO.variante ?? "").replace(/^archivo-(md)$/, "markdown").replace(/^archivo-/, "") : "";
let abiertoEnCaptura = false;
// `archivo-video` no tiene archivo propio en las muestras: toma el primer texto y lo abre como video (la prueba le pone los bytes).
const abrirEnCaptura = (tipo: string) => (ABRIR_EN_CAPTURA.replace("video", "texto") === tipo && !abiertoEnCaptura ? (abiertoEnCaptura = true) : false);

/** Fotos de las que ya se tienen los bytes (las que manda la persona, las de una herramienta): el mismo visor, con su galería. */
export function VerFotos({ src, lista, indice = 0, desde, alCerrar }: { src?: string; lista?: readonly string[]; indice?: number; desde?: HTMLElement | null; alCerrar: () => void }) {
  // El atrás del celular cierra el visor, no el chat.
  const cerrar = useAtrasVisor(alCerrar);
  const [fotos] = useState(() => lista?.map((x, k): FotoGaleria => ({ clave: `l:${k}`, src: x })));
  const inicial: FotoGaleria = fotos?.[indice] ?? { clave: "b:0", src: src ?? "" };
  return <Galeria inicial={inicial} lista={fotos} desde={desde} alCerrar={cerrar} />;
}

/* El archivo abierto: una imagen, en el visor propio (con las otras del chat, para pasar de una a otra); lo demás, en el mismo marco. */
export function VerArchivo({ a, linea, desde, pie, alCerrar }: { a: ArchivoDeHerramienta; linea?: number | null; /** El botón que la abrió: de ahí sale la galería y ahí vuelve el foco. */ desde?: HTMLElement | null; /** Sólo con fotos: lo que va abajo, según cuál se mira. */ pie?: (actual: FotoGaleria, n: number, total: number, cerrar: () => void) => ReactNode; alCerrar: () => void }) {
  // El atrás del celular cierra el visor (y no la app): todo cierre pasa por acá.
  const cerrar = useAtrasVisor(alCerrar);
  const imagen = a.tipo === "imagen";
  const maquina = useContext(MaquinaDelChat);
  // El audio y el video no viajan enteros: el reproductor los pide por partes (Medio.tsx).
  const v = useArchivoVisto(a.ruta, !imagen && a.tipo !== "audio" && a.tipo !== "video");
  if (imagen || v?.tipo === "imagen") return <Galeria inicial={{ clave: `r:${a.ruta}`, ruta: a.ruta }} desde={desde} alCerrar={cerrar} pie={pie && ((actual, n, total) => pie(actual, n, total, cerrar))} />;
  return <VisorArchivo a={a} v={v} linea={linea} maquina={maquina} desde={desde} alCerrar={cerrar} />;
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

/*
 * Una imagen chica en la línea: se pide cuando entra en pantalla, del tamaño que se muestra (de un GIF, el primer cuadro) y sólo
 * si pesa poco. Lo que no es de píxeles (un SVG) va por el canal de archivos.
 */
function Miniatura({ ruta, lado }: { ruta: string; lado: "chica" | "grande" }) {
  const [el, setEl] = useState<Element | null>(null);
  const cerca = useCerca(el);
  const maquina = useContext(MaquinaDelChat);
  const sid = useContext(SidDelChat);
  const raster = !!rutaImagen(ruta);
  const clave = `${maquina ?? ""}\0${ruta}`;
  const [s, setS] = useState<{ clave: string; img: ImagenLocalResultado | undefined }>(() => ({ clave, img: raster ? imagenYaLeida(ruta, maquina, { ancho: anchoIcono(lado) }) : undefined }));
  const llego = s.clave === clave && s.img !== undefined;
  useEffect(() => {
    if (!raster || !cerca || llego) return;
    let vigente = true;
    const corte = new AbortController();
    const turno = () => (el && !enPantalla(el) ? TURNO.cerca : TURNO.visible);
    void pedirImagen(ruta, maquina, sid, { ancho: anchoIcono(lado), cuadro: true, turno, señal: corte.signal }).then((img) => vigente && setS({ clave, img }));
    return () => {
      vigente = false;
      corte.abort();
    };
  }, [ruta, maquina, sid, clave, lado, raster, cerca, llego]);
  const v = useArchivoVisto(ruta, !raster && cerca);
  const img = s.clave === clave ? s.img : undefined;
  const falta = raster ? img !== undefined : v !== undefined;
  const bytes = raster ? (esImagenVista(img) ? img : null) : v?.tipo === "imagen" ? { tipo: v.mime, datos: v.datos } : null;
  const src = bytes && bytes.datos.length <= PESO_CACHE ? urlDe(bytes) : null;
  return (
    <span ref={setEl} className="arch-mini" data-lado={lado} data-estado={src ? "lista" : falta ? "falta" : "cargando"}>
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
      {abierto ? <VerArchivo a={abierto === true && ABRIR_EN_CAPTURA === "video" ? { ...a, tipo: "video", ruta: "/home/ana/videos/recorrido.webm" } : a} desde={abierto === true ? null : abierto} alCerrar={() => setAbierto(false)} /> : null}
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
