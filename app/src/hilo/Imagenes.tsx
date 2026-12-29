// Las imágenes de un mensaje del usuario a un líder (B26): miniaturas en su globo
// (y en la caja, con × para sacarlas); un clic abre la imagen en el visor de
// VerArchivo.tsx, con las otras del chat (las de la caja, sólo entre ellas). Un archivo que no es imagen es un chip con su
// nombre (en la caja, con ×; en el globo, sacado de la línea con su ruta).
import { memo, useContext, useEffect, useRef, useState, type CSSProperties } from "react";
import { FileText, ImageIcon, ImageOff, Lock, X } from "lucide-react";
import type { ArchivoAdjunto } from "../../electron/adjunto";
import { esEnPc, esFalloImagen, type Imagen, type MotivoImagen } from "../../electron/imagenes";
import { nombreDe, rutaImagen } from "../../electron/imagen-ruta";
import { archivoDeRuta } from "../../electron/archivo-ruta";
import { useMedida, type Medida } from "../datos/medidas-imagen";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { esArchivo, urlDe, type Adjunto } from "./adjuntos";
import { MaquinaDelChat, SidDelChat, TextoVivo } from "./maquina-chat";
import { decodificar, enPantalla, esImagenVista, hayRed, imagenYaLeida, pedirImagen, TURNO, useCerca, type ImagenLocalResultado } from "./imagenes-pedir";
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

export { anchoMiniatura, imagenYaLeida, pedirImagen, type ImagenLocalResultado } from "./imagenes-pedir";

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

/**
 * La imagen de `ruta`: `undefined` mientras se lee, `null` / fallo si no está o no se puede ver. Se pide cuando `el` (su lugar
 * en el chat) está en pantalla o por entrar; de algo que se mueve, primero el primer cuadro y después el movimiento.
 */
function useImagenLocal(ruta: string, maquina: string | null, el: Element | null): ImagenLocalResultado | undefined {
  const sid = useContext(SidDelChat);
  const vivo = useContext(TextoVivo);
  const clave = maquina ? `${maquina}\0${ruta}` : ruta;
  const vale = !!rutaImagen(ruta);
  const cerca = useCerca(el, hayRed(maquina));
  const [s, setS] = useState<{ clave: string; img: ImagenLocalResultado | undefined }>(() => ({ clave, img: vale ? imagenYaLeida(ruta, maquina) : null }));
  /** Lo que ya llegó entero: volver a la pantalla no lo pide otra vez. */
  const hecho = useRef("");
  const actual = useRef(clave);
  actual.current = clave;
  useEffect(() => {
    const marca = `${clave}\0${sid ?? ""}\0${vivo}`;
    if (!vale || !cerca || hecho.current === marca) return;
    let vigente = true;
    const poner = (img: ImagenLocalResultado) => actual.current === clave && setS({ clave, img });
    // Al salir de pantalla, lo que no empezó se saca de la cola.
    const corte = new AbortController();
    const señal = corte.signal;
    const turno = () => (el && !enPantalla(el) ? TURNO.cerca : TURNO.visible);
    const soltar = pedirConReintentos(
      () => pedirImagen(ruta, maquina, sid, { cuadro: true, turno, señal }),
      vivo,
      (img) => {
        poner(img);
        if (!esImagenVista(img) || !img.animada) {
          if (esImagenVista(img)) hecho.current = marca;
          return;
        }
        void pedirImagen(ruta, maquina, sid, { turno: () => TURNO.animacion, señal }).then(async (entera) => {
          if (!vigente || !esImagenVista(entera)) return;
          await decodificar(urlDe(entera));
          hecho.current = marca;
          poner(entera);
        });
      },
    );
    return () => {
      vigente = false;
      soltar();
      corte.abort();
    };
  }, [ruta, maquina, clave, sid, vivo, vale, cerca]);
  if (!vale) return null;
  return s.clave === clave ? s.img : imagenYaLeida(ruta, maquina);
}

/**
 * Una imagen ya lista, como miniatura grande que abre el visor; `img` en `undefined` es "cargando", y si no se pudo ver
 * muestra el motivo en palabras simples (no está más, pesa de más, está protegida, no es una imagen).
 * Con `medida` (ancho y alto del archivo), cargando es el hueco con la forma de la imagen y lista mide lo mismo.
 */
export function Figura({ img, nombre, ruta, alt, medida, lugar }: { img: ImagenLocalResultado | undefined; nombre: string; ruta?: string; alt?: string; medida?: Medida; lugar?: (e: Element | null) => void }) {
  useIdioma();
  const [abierta, setAbierta] = useState<HTMLElement | null>(null);
  const forma = medida ? ({ "--img-w": medida[0], "--img-h": medida[1] } as CSSProperties) : undefined;
  if (img === undefined && medida)
    return (
      <span ref={lugar} className="img-local" data-estado="hueco" data-medida="" style={forma} role="status" aria-label={t("adjunto.cargando")}>
        <span className="img-hueco">
          <ImageIcon size={20} strokeWidth={2} aria-hidden="true" />
        </span>
      </span>
    );
  if (img === undefined)
    return (
      <span ref={lugar} className="img-local" data-estado="cargando" role="status">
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
        ref={lugar}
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
  const [el, setEl] = useState<Element | null>(null);
  const img = useImagenLocal(ruta, maquina, el);
  const medida = useMedida(useContext(SidDelChat), rutaImagen(ruta)?.ruta ?? ruta);
  return <Figura img={img} nombre={nombreDe(ruta)} ruta={ruta} alt={alt} medida={medida} lugar={setEl} />;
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
