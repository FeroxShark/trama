// Las imágenes de un mensaje del usuario a un líder (B26): miniaturas en su globo
// (y en la caja, con × para sacarlas); un clic abre la imagen en el visor de
// VerArchivo.tsx, con las otras del chat (las de la caja, sólo entre ellas). Un archivo que no es imagen es un chip con su
// nombre (en la caja, con ×; en el globo, sacado de la línea con su ruta).
import { memo, useContext, useEffect, useState, type CSSProperties } from "react";
import { FileText, ImageIcon, ImageOff, Lock, X } from "lucide-react";
import type { ArchivoAdjunto } from "../../electron/adjunto";
import { esEnPc, esFalloImagen, type EnPc, type FalloImagen, type Imagen, type MotivoImagen } from "../../electron/imagenes";
import { nombreDe, rutaImagen } from "../../electron/imagen-ruta";
import { archivoDeRuta } from "../../electron/archivo-ruta";
import { fuente } from "../datos/fuente";
import { useMedida, type Medida } from "../datos/medidas-imagen";
import { esAngosto } from "../angosto";
import { esVentana } from "../puente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { esArchivo, urlDe, type Adjunto } from "./adjuntos";
import { MaquinaDelChat, SidDelChat, TextoVivo } from "./maquina-chat";
import { pedirConReintentos } from "./reintento-imagen";
import { VerArchivo, VerFotos, VISOR_CARGANDO } from "./VerArchivo";

/** Un archivo adjunto: su nombre (la ruta, en el tooltip). */
const Chip = ({ nombre }: { nombre: string }) => (
  <span className="chip-nombre">
    <FileText size={12} strokeWidth={2} />
    <span>{nombre}</span>
  </span>
);

const SIN_ARCHIVOS: readonly ArchivoAdjunto[] = [];

/** Una imagen del globo o de un resultado: puede venir diferida (`pendiente`) mientras se pinta primero el texto. */
export type ImagenMostrable = Imagen & { pendiente?: true };

/** Las miniaturas de un mensaje mandado (un clic, grande) y sus archivos. */
export const Miniaturas = memo(function Miniaturas({ imagenes, archivos = SIN_ARCHIVOS }: { imagenes: readonly ImagenMostrable[]; archivos?: readonly ArchivoAdjunto[] }) {
  useIdioma();
  const [abierta, setAbierta] = useState<{ k: number; desde: HTMLElement | null } | null>(VISOR_CARGANDO ? { k: 0, desde: null } : null);
  return (
    <div className="minis">
      {imagenes.map((img, k) =>
        img.pendiente || !img.datos ? (
          <span key={k} className="miniatura miniatura-cargando" role="status" aria-label={t("adjunto.cargando")} />
        ) : (
          <button key={k} type="button" className="miniatura" data-foto="" aria-label={t("adjunto.ver")} data-tip={t("adjunto.ver")} onClick={(e) => setAbierta({ k, desde: e.currentTarget })}>
            <img src={urlDe(img)} alt="" loading="lazy" decoding="async" />
          </button>
        ),
      )}
      {archivos.map((a, k) => (
        <div key={"a" + k} className="miniatura chip-archivo" data-tip={a.ruta}>
          <Chip nombre={a.nombre} />
        </div>
      ))}
      {abierta && imagenes[abierta.k]?.datos ? <VerFotos src={urlDe(imagenes[abierta.k])} desde={abierta.desde} alCerrar={() => setAbierta(null)} /> : null}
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

/**
 * El lado más largo de la miniatura que pide el hilo: lo que la figura mide en píxeles de esta pantalla (28rem, o el ancho
 * entero en el celular), de a 64 para que la caché sirva. Más grande sería traer píxeles que no se van a ver.
 */
export function anchoMiniatura(): number {
  const rem = (typeof getComputedStyle === "function" && parseFloat(getComputedStyle(document.documentElement).fontSize)) || 16;
  const css = esAngosto() ? window.innerWidth : 28 * rem;
  return Math.min(1024, Math.max(384, Math.ceil((css * (globalThis.devicePixelRatio || 1)) / 64) * 64));
}
/** Con red de por medio (un chat de otra máquina, o el navegador) el hilo pide la miniatura; la original, el visor. */
const anchoDelHilo = (maquina: string | null) => (maquina || !esVentana() ? anchoMiniatura() : undefined);

/** Lo que puede devolver pedir una imagen local: sus bytes, `enPc` (fuera de zona), un motivo simple o `null`. */
export type ImagenLocalResultado = Imagen | EnPc | FalloImagen | null;

/** Clave de texto en palabras simples para una imagen que no se pudo mostrar (nunca «se abre en la PC»). */
export function motivoDeFalloImagen(img: ImagenLocalResultado): MotivoImagen {
  if (esEnPc(img)) return "protegida";
  if (esFalloImagen(img)) return img.motivo;
  return "falta";
}

export function textoFalloImagen(nombre: string, motivo: MotivoImagen): string {
  switch (motivo) {
    case "grande":
      return t("imagen.grande", { nombre });
    case "protegida":
      return t("imagen.protegida", { nombre });
    case "noEsImagen":
      return t("imagen.noEsImagen", { nombre });
    default:
      return t("imagen.falta", { nombre });
  }
}

export function pedirImagen(ruta: string, maquina: string | null = null, sid: string | null = null): Promise<ImagenLocalResultado> {
  const clave = claveImagen(ruta, maquina);
  if (!maquina) {
    const ya = leidas.get(clave);
    if (ya) return Promise.resolve(ya);
  }
  return fuente.imagenLocal(ruta, maquina ?? undefined, sid ?? undefined, anchoDelHilo(maquina)).then(
    (img) => {
      if (img && !esEnPc(img) && !esFalloImagen(img)) {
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

/** La que ya se leyó, para mostrarla en el acto. */
export const imagenYaLeida = (ruta: string, maquina: string | null = null) => leidas.get(claveImagen(ruta, maquina));

/** La imagen de `ruta`: `undefined` mientras se lee, `null` / fallo si no está o no se puede ver. */
function useImagenLocal(ruta: string, maquina: string | null): ImagenLocalResultado | undefined {
  const sid = useContext(SidDelChat);
  const vivo = useContext(TextoVivo);
  const clave = claveImagen(ruta, maquina);
  const [img, setImg] = useState<ImagenLocalResultado | undefined>(() => (rutaImagen(ruta) ? leidas.get(clave) : null));
  useEffect(() => {
    if (!rutaImagen(ruta)) return void setImg(null);
    setImg((antes) => leidas.get(clave) ?? (antes && esEnPc(antes) ? antes : undefined));
    return pedirConReintentos(() => pedirImagen(ruta, maquina, sid), vivo, setImg);
  }, [ruta, maquina, clave, sid, vivo]);
  return img;
}

/**
 * Una imagen ya lista, como miniatura grande que abre el visor; `img` en `undefined` es "cargando", y si no se pudo ver
 * muestra el motivo en palabras simples (no está más, pesa de más, está protegida, no es una imagen).
 * Con `medida` (ancho y alto del archivo), cargando es el hueco con la forma de la imagen y lista mide lo mismo.
 */
export function Figura({ img, nombre, ruta, alt, medida }: { img: ImagenLocalResultado | undefined; nombre: string; ruta?: string; alt?: string; medida?: Medida }) {
  useIdioma();
  const [abierta, setAbierta] = useState<HTMLElement | null>(null);
  const forma = medida ? ({ "--img-w": medida[0], "--img-h": medida[1] } as CSSProperties) : undefined;
  if (img === undefined && medida)
    return (
      <span className="img-local" data-estado="hueco" data-medida="" style={forma} role="status" aria-label={t("adjunto.cargando")}>
        <span className="img-hueco">
          <ImageIcon size={20} strokeWidth={2} aria-hidden="true" />
        </span>
      </span>
    );
  if (img === undefined)
    return (
      <span className="img-local" data-estado="cargando" role="status">
        {t("adjunto.cargando")}
      </span>
    );
  if (img === null || esEnPc(img) || esFalloImagen(img)) {
    const motivo = motivoDeFalloImagen(img);
    const Ico = motivo === "protegida" ? Lock : ImageOff;
    return (
      <span className="img-local" data-estado="falta" data-motivo={motivo} data-tip={ruta}>
        <Ico size={14} strokeWidth={2} aria-hidden="true" />
        <span>{textoFalloImagen(nombre, motivo)}</span>
      </span>
    );
  }
  // Las dos abren el mismo visor; una que llegó sólo con sus bytes (sin ruta) no ofrece carpeta ni copiar la ruta.
  const a = ruta ? archivoDeRuta(ruta, "leer") : null;
  const conRuta = a?.absoluta ? a : null;
  return (
    <>
      <button
        type="button"
        className="img-local"
        data-estado="lista"
        data-medida={forma ? "" : undefined}
        style={forma}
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
  const medida = useMedida(useContext(SidDelChat), rutaImagen(ruta)?.ruta ?? ruta);
  return <Figura img={img} nombre={nombreDe(ruta)} ruta={ruta} alt={alt} medida={medida} />;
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
