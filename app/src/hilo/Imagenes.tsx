// Las imágenes de un mensaje del usuario a un líder (B26): miniaturas en su globo
// (y en la caja, con × para sacarlas); un clic abre la imagen grande sobre la
// vista (un clic, Esc o su botón la cierran; mientras llega dice que está cargando). Un archivo que no es imagen es un chip con su
// nombre (en la caja, con ×; en el globo, sacado de la línea con su ruta).
import { memo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { FileText, ImageIcon, ImageOff, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { ArchivoAdjunto } from "../../electron/adjunto";
import type { Imagen } from "../../electron/imagenes";
import { nombreDe, rutaImagen } from "../../electron/imagen-ruta";
import { archivoDeRuta } from "../../electron/archivo-ruta";
import { fuente } from "../datos/fuente";
import { useAtrasVisor } from "../angosto";
import { useFoco } from "../foco";
import { MODO } from "../modo";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { esArchivo, urlDe, type Adjunto } from "./adjuntos";
import { MaquinaDelChat } from "./maquina-chat";
import { useDosDedos } from "./dos-dedos";
import { VerArchivo } from "./VerArchivo";
import { pellizco } from "./visor-zoom";

const ABRIR = { type: "spring", stiffness: 520, damping: 40 } as const;

/** La captura `lider-imagenes` con `HILOS_VARIANTE=visor`: el visor abierto y la imagen sin llegar, para ver el "Cargando…". */
const VISOR_CARGANDO = MODO.captura === "lider-imagenes" && MODO.variante === "visor";

/** Qué se ve en el visor mientras la imagen no está: nada que se mueva, una línea quieta. */
type Carga = "cargando" | "lista" | "falla";

export function Visor({ img, src, alCerrar }: { img?: Imagen; /** O la URL ya armada. */ src?: string; alCerrar: () => void }) {
  const quieto = useReducedMotion();
  // El atrás del celular cierra el visor, no el chat.
  const cerrar = useAtrasVisor(alCerrar);
  useIdioma();
  const [carga, setCarga] = useState<Carga>("cargando");
  const foto = useRef<HTMLImageElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  useFoco(caja, { alCerrar: cerrar });
  // Con dos dedos se agranda y con uno, agrandada, se corre. La cuenta es la del visor de archivos (visor-zoom.ts).
  const [vista, setVista] = useState({ escala: 1, pan: { x: 0, y: 0 } });
  const base = useRef(vista);
  useDosDedos(caja, {
    empezar: () => (base.current = vista),
    mover: (factor, antes, ahora) => {
      const f = foto.current;
      const c = caja.current;
      if (!f || !c) return;
      const r = c.getBoundingClientRect();
      const centro = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      setVista(
        pellizco(base.current, factor, { x: antes.x - centro.x, y: antes.y - centro.y }, { x: ahora.x - antes.x, y: ahora.y - antes.y }, { ancho: f.offsetWidth, alto: f.offsetHeight }, { ancho: r.width, alto: r.height }, 1, 1),
      );
    },
    puedeCorrer: () => vista.escala > 1.01,
  });
  // Una imagen que ya estaba en el caché del navegador no avisa con `load` si llegó antes de enganchar el aviso.
  useLayoutEffect(() => {
    const f = foto.current;
    if (!VISOR_CARGANDO && f?.complete) setCarga(f.naturalWidth > 0 ? "lista" : "falla");
  }, []);
  return createPortal(
    <motion.div
      ref={caja}
      className="visor"
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-label={t("adjunto.imagen")}
      aria-busy={carga === "cargando"}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: quieto ? 0 : 0.14 }}
      // Agrandada, un toque la vuelve a entera; entera, cierra.
      onClick={() => (vista.escala > 1.01 ? setVista({ escala: 1, pan: { x: 0, y: 0 } }) : cerrar())}
    >
      {carga !== "lista" ? (
        <div className="visor-estado" role="status" data-falla={carga === "falla" ? "" : undefined}>
          {t(carga === "falla" ? "adjunto.noAbre" : "adjunto.cargando")}
        </div>
      ) : null}
      <motion.img
        ref={foto}
        src={VISOR_CARGANDO ? undefined : (src ?? (img ? urlDe(img) : undefined))}
        // En variables: un `scale` en `style` lo toma Motion y lo pisa con su animación de entrada.
        style={{ "--zoom": vista.escala, "--dx": `${vista.pan.x}px`, "--dy": `${vista.pan.y}px` } as CSSProperties}
        alt={t("adjunto.imagen")}
        data-lista={carga === "lista" ? "" : undefined}
        onLoad={() => setCarga("lista")}
        onError={() => setCarga("falla")}
        initial={quieto ? false : { scale: 0.96 }}
        animate={{ scale: 1 }}
        transition={ABRIR}
      />
      <button
        type="button"
        className="visor-x"
        data-cerrar-visor
        aria-label={t("adjunto.cerrar")}
        data-tip={t("adjunto.cerrar")}
        onClick={(e) => {
          e.stopPropagation();
          cerrar();
        }}
      >
        <X size={16} strokeWidth={2.2} />
      </button>
    </motion.div>,
    document.body,
  );
}

/** Un archivo adjunto: su nombre (la ruta, en el tooltip). */
const Chip = ({ nombre }: { nombre: string }) => (
  <span className="chip-nombre">
    <FileText size={12} strokeWidth={2} />
    <span>{nombre}</span>
  </span>
);

const SIN_ARCHIVOS: readonly ArchivoAdjunto[] = [];

/** Las miniaturas de un mensaje mandado (un clic, grande) y sus archivos. */
export const Miniaturas = memo(function Miniaturas({ imagenes, archivos = SIN_ARCHIVOS }: { imagenes: readonly Imagen[]; archivos?: readonly ArchivoAdjunto[] }) {
  useIdioma();
  const [abierta, setAbierta] = useState<number | null>(VISOR_CARGANDO ? 0 : null);
  return (
    <div className="minis">
      {imagenes.map((img, k) => (
        <button key={k} type="button" className="miniatura" aria-label={t("adjunto.ver")} data-tip={t("adjunto.ver")} onClick={() => setAbierta(k)}>
          <img src={urlDe(img)} alt="" loading="lazy" decoding="async" />
        </button>
      ))}
      {archivos.map((a, k) => (
        <div key={"a" + k} className="miniatura chip-archivo" data-tip={a.ruta}>
          <Chip nombre={a.nombre} />
        </div>
      ))}
      {abierta !== null && imagenes[abierta] ? <Visor img={imagenes[abierta]} alCerrar={() => setAbierta(null)} /> : null}
    </div>
  );
});

/** Las que esperan en la caja: con × para sacarlas. */
export const Adjuntos = memo(function Adjuntos({ lista, alQuitar }: { lista: readonly Adjunto[]; alQuitar: (id: number) => void }) {
  useIdioma();
  const [abierta, setAbierta] = useState<Imagen | null>(null);
  return (
    <div className="minis adjuntos">
      {lista.map((a) => (
        <div key={a.id} className={esArchivo(a) ? "miniatura chip-archivo" : "miniatura"} data-tip={esArchivo(a) ? a.ruta : undefined}>
          {esArchivo(a) ? (
            <Chip nombre={a.nombre} />
          ) : (
            <button type="button" className="mini-ver" aria-label={t("adjunto.ver")} onMouseDown={(e) => e.preventDefault()} onClick={() => setAbierta(a)}>
              <img src={urlDe(a)} alt="" decoding="async" />
            </button>
          )}
          <button
            type="button"
            className="mini-x"
            aria-label={t("adjunto.quitar")}
            data-tip={t("adjunto.quitar")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => alQuitar(a.id)}
          >
            <X size={10} strokeWidth={2.6} />
          </button>
        </div>
      ))}
      {abierta ? <Visor img={abierta} alCerrar={() => setAbierta(null)} /> : null}
    </div>
  );
});

// --- Imágenes que el modelo nombra en su texto -------------------------------------------------------------------
// `![](C:\ruta\x.png)`, un `/tmp/x.png` entre comillas invertidas o un data: de imagen. El archivo lo lee el main
// (canal `imagen:leer`: sólo rutas absolutas de imágenes, sólo lectura), así se ve igual en Linux, en Windows y en el
// celular; si no está, una línea con su nombre en vez de un ícono roto.

/** Las ya leídas, para que repintar el mensaje no las vuelva a pedir (pocas: una captura pesa megas). */
const LEIDAS_MAX = 12;
const leidas = new Map<string, Imagen>();
const claveImagen = (ruta: string, maquina: string | null) => (maquina ? `${maquina}\0${ruta}` : ruta);

export function pedirImagen(ruta: string, maquina: string | null = null): Promise<Imagen | null> {
  const clave = claveImagen(ruta, maquina);
  if (!maquina) {
    const ya = leidas.get(clave);
    if (ya) return Promise.resolve(ya);
  }
  return fuente.imagenLocal(ruta, maquina ?? undefined).then(
    (img) => {
      if (img) {
        if (leidas.size >= LEIDAS_MAX) leidas.delete(leidas.keys().next().value!);
        leidas.set(clave, img);
      } else if (maquina) {
        leidas.delete(clave);
      }
      return img;
    },
    () => null,
  );
}

/** La imagen de `ruta`: `undefined` mientras se lee, `null` si no está (o la ruta no vale: una relativa no se puede ubicar). */
function useImagenLocal(ruta: string, maquina: string | null): Imagen | null | undefined {
  const clave = claveImagen(ruta, maquina);
  const [img, setImg] = useState<Imagen | null | undefined>(() => (rutaImagen(ruta) ? leidas.get(clave) : null));
  useEffect(() => {
    if (!rutaImagen(ruta)) return void setImg(null);
    let vigente = true;
    setImg(leidas.get(clave));
    void pedirImagen(ruta, maquina).then((i) => vigente && setImg(i));
    return () => {
      vigente = false;
    };
  }, [ruta, maquina, clave]);
  return img;
}

/** Una imagen ya lista, como miniatura grande que abre el visor; `img` en `undefined` es "cargando", en `null`, "no disponible". */
export function Figura({ img, nombre, ruta, alt }: { img: Imagen | null | undefined; nombre: string; ruta?: string; alt?: string }) {
  useIdioma();
  const [abierta, setAbierta] = useState(false);
  if (img === undefined)
    return (
      <span className="img-local" data-estado="cargando" role="status">
        {t("adjunto.cargando")}
      </span>
    );
  if (img === null)
    return (
      <span className="img-local" data-estado="falta" data-tip={ruta}>
        <ImageOff size={14} strokeWidth={2} aria-hidden="true" />
        <span>{t("imagen.noDisponible", { nombre })}</span>
      </span>
    );
  // Una imagen de esta máquina abre el visor con la barra (zoom, girar, copiar, guardar, carpeta) y pasa a las otras del chat;
  // una que llegó sólo con sus bytes (sin ruta) abre el visor simple.
  const a = ruta ? archivoDeRuta(ruta, "leer") : null;
  const conRuta = a?.absoluta ? a : null;
  return (
    <>
      <button
        type="button"
        className="img-local"
        data-estado="lista"
        data-imagen-ruta={conRuta ? conRuta.ruta : undefined}
        aria-label={t("adjunto.ver")}
        data-tip={t("adjunto.ver")}
        onClick={() => setAbierta(true)}
      >
        <img src={urlDe(img)} alt={alt || nombre} loading="lazy" decoding="async" />
      </button>
      {abierta ? conRuta ? <VerArchivo a={conRuta} alCerrar={() => setAbierta(false)} /> : <Visor img={img} alCerrar={() => setAbierta(false)} /> : null}
    </>
  );
}

/** El `![alt](ruta)` de un mensaje: se lee de esta máquina o, en un chat remoto, del host de la sesión. */
export const ImagenLocal = memo(function ImagenLocal({ ruta, alt }: { ruta: string; alt?: string }) {
  const maquina = useContext(MaquinaDelChat);
  const img = useImagenLocal(ruta, maquina);
  return <Figura img={img} nombre={nombreDe(ruta)} ruta={ruta} alt={alt} />;
});

/** El `![alt](data:image/…;base64,…)` de un mensaje: ya trae los bytes. */
export const ImagenInsertada = memo(function ImagenInsertada({ img, alt }: { img: Imagen; alt?: string }) {
  return <Figura img={img} nombre={alt || t("adjunto.imagen")} alt={alt} />;
});

/** Al lado de un `código` que es la ruta de una imagen: un botón que la muestra abajo (no se lee nada hasta tocarlo). */
export const VerImagenLocal = memo(function VerImagenLocal({ ruta }: { ruta: string }) {
  useIdioma();
  const [ver, setVer] = useState(false);
  return (
    <>
      <button type="button" className="img-ver" aria-pressed={ver} aria-label={t("imagen.ver")} data-tip={t("imagen.ver")} onClick={() => setVer((v) => !v)}>
        <ImageIcon size={12} strokeWidth={2} aria-hidden="true" />
      </button>
      {ver ? <ImagenLocal ruta={ruta} /> : null}
    </>
  );
});
