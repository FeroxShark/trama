// Las imágenes de un mensaje del usuario a un líder (B26): miniaturas en su globo
// (y en la caja, con × para sacarlas); un clic abre la imagen en el visor de
// VerArchivo.tsx, con las otras del chat (las de la caja, sólo entre ellas). Un archivo que no es imagen es un chip con su
// nombre (en la caja, con ×; en el globo, sacado de la línea con su ruta).
import { memo, useContext, useEffect, useState } from "react";
import { FileText, ImageIcon, ImageOff, Monitor, X } from "lucide-react";
import type { ArchivoAdjunto } from "../../electron/adjunto";
import { esEnPc, type EnPc, type Imagen } from "../../electron/imagenes";
import { nombreDe, rutaImagen } from "../../electron/imagen-ruta";
import { archivoDeRuta } from "../../electron/archivo-ruta";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { esArchivo, urlDe, type Adjunto } from "./adjuntos";
import { MaquinaDelChat, SidDelChat, TextoVivo } from "./maquina-chat";
import { VerArchivo, VerFotos, VISOR_CARGANDO } from "./VerArchivo";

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
  const [abierta, setAbierta] = useState<{ k: number; desde: HTMLElement | null } | null>(VISOR_CARGANDO ? { k: 0, desde: null } : null);
  return (
    <div className="minis">
      {imagenes.map((img, k) => (
        <button key={k} type="button" className="miniatura" data-foto="" aria-label={t("adjunto.ver")} data-tip={t("adjunto.ver")} onClick={(e) => setAbierta({ k, desde: e.currentTarget })}>
          <img src={urlDe(img)} alt="" loading="lazy" decoding="async" />
        </button>
      ))}
      {archivos.map((a, k) => (
        <div key={"a" + k} className="miniatura chip-archivo" data-tip={a.ruta}>
          <Chip nombre={a.nombre} />
        </div>
      ))}
      {abierta && imagenes[abierta.k] ? <VerFotos src={urlDe(imagenes[abierta.k])} desde={abierta.desde} alCerrar={() => setAbierta(null)} /> : null}
    </div>
  );
});

/** Las que esperan en la caja: con × para sacarlas. */
export const Adjuntos = memo(function Adjuntos({ lista, alQuitar }: { lista: readonly Adjunto[]; alQuitar: (id: number) => void }) {
  useIdioma();
  const [abierta, setAbierta] = useState<{ src: string; desde: HTMLElement } | null>(null);
  return (
    <div className="minis adjuntos" data-galeria="aparte">
      {lista.map((a) => (
        <div key={a.id} className={esArchivo(a) ? "miniatura chip-archivo" : "miniatura"} data-tip={esArchivo(a) ? a.ruta : undefined}>
          {esArchivo(a) ? (
            <Chip nombre={a.nombre} />
          ) : (
            <button type="button" className="mini-ver" data-foto="" aria-label={t("adjunto.ver")} onMouseDown={(e) => e.preventDefault()} onClick={(e) => setAbierta({ src: urlDe(a), desde: e.currentTarget })}>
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
      {abierta ? <VerFotos src={abierta.src} desde={abierta.desde} alCerrar={() => setAbierta(null)} /> : null}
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

export function pedirImagen(ruta: string, maquina: string | null = null, sid: string | null = null): Promise<Imagen | EnPc | null> {
  const clave = claveImagen(ruta, maquina);
  if (!maquina) {
    const ya = leidas.get(clave);
    if (ya) return Promise.resolve(ya);
  }
  return fuente.imagenLocal(ruta, maquina ?? undefined, sid ?? undefined).then(
    (img) => {
      if (img && !esEnPc(img)) {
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

/** Cada cuánto se vuelve a pedir una imagen de un mensaje que todavía está llegando. */
const REINTENTO_MS = 3000;

/** La imagen de `ruta`: `undefined` mientras se lee, `null` si no está (o la ruta no vale: una relativa no se puede ubicar). */
function useImagenLocal(ruta: string, maquina: string | null): Imagen | EnPc | null | undefined {
  const sid = useContext(SidDelChat);
  const vivo = useContext(TextoVivo);
  const clave = claveImagen(ruta, maquina);
  const [img, setImg] = useState<Imagen | EnPc | null | undefined>(() => (rutaImagen(ruta) ? leidas.get(clave) : null));
  useEffect(() => {
    if (!rutaImagen(ruta)) return void setImg(null);
    let vigente = true;
    let otra: ReturnType<typeof setTimeout> | undefined;
    setImg((antes) => leidas.get(clave) ?? (antes && esEnPc(antes) ? antes : undefined));
    // Mientras el mensaje llega, todavía no está en la conversación y el main puede negarla: se insiste, y al terminar se pide de nuevo.
    const pedir = () =>
      void pedirImagen(ruta, maquina, sid).then((i) => {
        if (!vigente) return;
        setImg(i);
        if (vivo && i && esEnPc(i)) otra = setTimeout(pedir, REINTENTO_MS);
      });
    pedir();
    return () => {
      vigente = false;
      clearTimeout(otra);
    };
  }, [ruta, maquina, clave, sid, vivo]);
  return img;
}

/** Una imagen ya lista, como miniatura grande que abre el visor; `img` en `undefined` es "cargando", en `null`, "no disponible", y `enPc`, "se abre en la PC". */
export function Figura({ img, nombre, ruta, alt }: { img: Imagen | EnPc | null | undefined; nombre: string; ruta?: string; alt?: string }) {
  useIdioma();
  const [abierta, setAbierta] = useState<HTMLElement | null>(null);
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
  if (esEnPc(img))
    return (
      <span className="img-local" data-estado="falta" data-tip={ruta}>
        <Monitor size={14} strokeWidth={2} aria-hidden="true" />
        <span>{t("archivo.enPc", { nombre })}</span>
      </span>
    );
  // Las dos abren el mismo visor; una que llegó sólo con sus bytes (sin ruta) no ofrece carpeta ni copiar la ruta.
  const a = ruta ? archivoDeRuta(ruta, "leer") : null;
  const conRuta = a?.absoluta ? a : null;
  return (
    <>
      <button
        type="button"
        className="img-local"
        data-estado="lista"
        data-imagen-ruta={conRuta ? conRuta.ruta : undefined}
        data-foto={conRuta ? undefined : ""}
        aria-label={t("adjunto.ver")}
        data-tip={t("adjunto.ver")}
        onClick={(e) => setAbierta(e.currentTarget)}
      >
        <img src={urlDe(img)} alt={alt || nombre} loading="lazy" decoding="async" />
      </button>
      {abierta ? conRuta ? <VerArchivo a={conRuta} desde={abierta} alCerrar={() => setAbierta(null)} /> : <VerFotos src={urlDe(img)} desde={abierta} alCerrar={() => setAbierta(null)} /> : null}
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
