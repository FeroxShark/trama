// Las fotos de una pregunta (`tablero agregar --imagen` / `--opcion-imagen`, o el `IMAGEN:` de un worker), adentro de la tarjeta donde se
// contesta: una al lado de cada opción, o una sola con el contexto. Tocar una foto SIEMPRE la agranda y nunca elige (se elegía sin querer):
// elegir es el botón de la opción o, con la foto en grande, «Elegir ésta» (`FotosElegibles`), que la deja marcada sin mandar. El lugar de
// cada foto no depende de que haya llegado: nada salta. Si no se sabe la medida, se mide antes de mostrarlas y el acomodo cambia una sola
// vez. Una más alta que 1:2 se muestra desde arriba, recortada (entera se ve al tocarla). Los bytes van por el canal de siempre
// (`imagen:leer`, con la máquina del item), igual en la ventana y en el celular. Lo usan Preguntas.tsx y los paneles del tablero.
import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Check, ImageOff, Lock, Maximize2 } from "lucide-react";
import { archivoDeRuta } from "../../electron/archivo-ruta";
import { nombreDe } from "../../electron/imagen-ruta";
import { esEnPc, esFalloImagen } from "../../electron/imagenes";
import type { Foto } from "../datos/tablero";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { urlDe } from "./adjuntos";
import { acomodoDe, esAlta, esParada, formaDe, formaPropia, sonAlgunas } from "./fotos-forma";
import { imagenYaLeida, motivoDeFalloImagen, pedirImagen, textoFalloImagen, type ImagenLocalResultado } from "./Imagenes";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { useVisible, VerArchivo } from "./VerArchivo";
import "./fotos-pregunta.css";

const estilo = (fotos: readonly Foto[]) => ({ "--fp-forma": formaDe(fotos) }) as CSSProperties;

/** Una opción que se puede elegir desde su foto en grande. `elegir` sólo marca: no manda nada. */
export type FotoElegible = { ruta: string; nombre: string; elegida: boolean; elegir: () => void };

const Elegibles = createContext<readonly FotoElegible[]>([]);

/** Adentro de esto, la foto en grande dice de qué opción es y tiene «Elegir ésta». */
export function FotosElegibles({ opciones, children }: { opciones: readonly FotoElegible[]; children: ReactNode }) {
  return <Elegibles.Provider value={opciones}>{children}</Elegibles.Provider>;
}

/** `ya`: se pide de una, sin esperar a que se vea (en «Te necesita», donde se llega deslizando). */
function Marco({ foto, nombre, ya = false, propia, alta = false, children }: { foto: Foto; nombre: string; ya?: boolean; propia?: number; alta?: boolean; children?: ReactNode }) {
  useIdioma();
  const elegibles = useContext(Elegibles);
  const caja = useRef<HTMLDivElement>(null);
  const visible = useVisible(caja) || ya;
  const maquina = foto.maquina ?? null;
  const sid = useContext(SidDelChat);
  const [img, setImg] = useState<ImagenLocalResultado | undefined>(() => imagenYaLeida(foto.ruta, maquina));
  const [abierta, setAbierta] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!visible) return;
    let vigente = true;
    // La que ya se leyó sigue puesta mientras se vuelve a pedir: si la tarjeta se rearma, el lugar no queda vacío.
    setImg((antes) => imagenYaLeida(foto.ruta, maquina) ?? antes);
    void pedirImagen(foto.ruta, maquina, sid).then((i) => vigente && setImg(i));
    return () => {
      vigente = false;
    };
  }, [visible, foto.ruta, maquina, sid]);
  const a = archivoDeRuta(foto.ruta, "leer");
  const lista = !!img && !esEnPc(img) && !esFalloImagen(img);
  const motivo = img !== undefined && !lista ? motivoDeFalloImagen(img) : null;
  const IcoFallo = motivo === "protegida" ? Lock : ImageOff;
  const verEtiqueta = nombre ? t("pregunta.foto.verDe", { opcion: nombre }) : t("pregunta.foto.ver");
  const imagen = lista ? <img src={urlDe(img)} alt="" decoding="async" onError={() => setImg(null)} /> : null;
  const falta = motivo ? (
    <span className="fp-falta" data-motivo={motivo}>
      <IcoFallo size={16} strokeWidth={2} aria-hidden="true" />
      {textoFalloImagen(nombreDe(foto.ruta), motivo)}
    </span>
  ) : null;
  const pie = elegibles.length
    ? (actual: { ruta?: string }, n: number, total: number, cerrar: () => void) => {
        const o = elegibles.find((x) => x.ruta === actual.ruta);
        return o ? (
          <div className="fp-pie-visor" data-tema="grafito">
            <p role="status">
              <b>{o.nombre}</b>
              {total > 1 ? <span> · {t("pregunta.tanda", { n, total })}</span> : null}
            </p>
            <button
              type="button"
              data-elegida={o.elegida || undefined}
              onClick={() => {
                if (!o.elegida) o.elegir();
                cerrar();
              }}
            >
              {o.elegida ? <Check size={16} strokeWidth={2.4} aria-hidden="true" /> : null}
              {t(o.elegida ? "pregunta.laElegida" : "pregunta.foto.elegir")}
            </button>
          </div>
        ) : null;
      }
    : undefined;
  return (
    <>
      <div className="fp-marco" ref={caja} style={propia ? ({ "--fp-propia": propia } as CSSProperties) : undefined} data-alta={alta || undefined} data-estado={img === undefined ? "cargando" : lista ? "lista" : "falta"} aria-busy={img === undefined || undefined}>
        {motivo ? (
          falta
        ) : (
          // Está desde antes de que llegue (apagado): así la galería cuenta todas. El `preventDefault` deja el foco (y el teclado) donde estaba.
          <button type="button" className="fp-ver" data-imagen-ruta={foto.ruta} aria-label={verEtiqueta} disabled={!lista} onMouseDown={(e) => e.preventDefault()} onClick={(e) => setAbierta(e.currentTarget)}>
            {imagen}
            <span className="fp-lupa" aria-hidden="true">
              <Maximize2 size={14} strokeWidth={2} />
            </span>
          </button>
        )}
        {abierta && a ? (
          <MaquinaDelChat.Provider value={maquina}>
            <VerArchivo a={a} desde={abierta} pie={pie} alCerrar={() => setAbierta(null)} />
          </MaquinaDelChat.Provider>
        ) : null}
      </div>
      {children}
    </>
  );
}

/** La medida de una foto que no la trae: se lee y se decodifica antes de acomodar. Si no se puede, queda sin medida. */
async function medir(foto: Foto, sid: string | null): Promise<[number, number]> {
  try {
    const r = await pedirImagen(foto.ruta, foto.maquina ?? null, sid);
    if (!r || esEnPc(r) || esFalloImagen(r)) return [0, 0];
    const i = new Image();
    i.src = urlDe(r);
    await i.decode();
    return [i.naturalWidth, i.naturalHeight];
  } catch {
    return [0, 0];
  }
}

/** Lo que se sabe de las fotos de un grupo de opciones: `atributos` van en el grupo y `medida` da cada foto con su tamaño. */
export function useGrupoConFotos(opciones: readonly { foto?: Foto }[]) {
  const sid = useContext(SidDelChat);
  const [medidas, setMedidas] = useState<ReadonlyMap<string, [number, number]>>(new Map());
  const fotos = opciones.flatMap((o) => (o.foto ? [o.foto] : []));
  const faltan = fotos.filter((f) => !(f.ancho > 0 && f.alto > 0) && !medidas.has(f.ruta));
  const clave = faltan.map((f) => f.ruta).join("\n");
  useEffect(() => {
    if (!clave) return;
    let vigente = true;
    // Todas juntas: el acomodo cambia una sola vez.
    void Promise.all(faltan.map(async (f) => [f.ruta, await medir(f, sid)] as const)).then((m) => vigente && setMedidas((antes) => new Map([...antes, ...m])));
    return () => {
      vigente = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, sid]);
  const medida = (f: Foto): Foto => {
    const m = f.ancho > 0 && f.alto > 0 ? null : medidas.get(f.ruta);
    return m ? { ...f, ancho: m[0], alto: m[1] } : f;
  };
  const midiendo = faltan.length > 0;
  const medidasYa = fotos.map(medida);
  // «algunas» se sabe sin medir ninguna: el acomodo no cambia cuando llegan.
  const acomodo = !fotos.length ? undefined : sonAlgunas(opciones) ? "algunas" : midiendo ? undefined : acomodoDe(medidasYa);
  const atributos = fotos.length
    ? { "data-fotos": Math.min(opciones.length, 4), "data-cuantas": opciones.length, "data-forma": acomodo, "data-midiendo": midiendo || undefined, "data-galeria": "", style: estilo(medidasYa) }
    : {};
  return { hay: fotos.length > 0, midiendo, acomodo, atributos, medida };
}

/** La foto de la pregunta entera, arriba de las opciones. Sin foto no dibuja nada. */
export function FotoDePregunta({ foto, ya }: { foto?: Foto; ya?: boolean }) {
  const grupo = useGrupoConFotos(foto ? [{ foto }] : []);
  return foto ? (
    <div className="fp-unica" data-galeria="" data-midiendo={(grupo.atributos as { "data-midiendo"?: boolean })["data-midiendo"]} style={estilo([grupo.medida(foto)])}>
      <Marco key={foto.ruta} foto={foto} nombre="" ya={ya} />
    </div>
  ) : null;
}

/** Con foto sólo en algunas opciones y lugar al costado (la bandeja de la PC): las opciones van en renglones y acá se ve, en grande, la foto de la
 *  que se está mirando, con su número. Están todas puestas una sobre otra: cambiar es sólo un fundido y nada se mueve. */
export function VistaDeOpciones({ grupo, opciones, mirada, letras }: { grupo: ReturnType<typeof useGrupoConFotos>; opciones: readonly { foto?: Foto; etiqueta: string }[]; mirada: number; letras: readonly string[] }) {
  return (
    <div className="fp-vista" data-galeria="" data-midiendo={grupo.midiendo || undefined}>
      {opciones.map((o, k) => {
        if (!o.foto) return null;
        const propia = formaPropia(grupo.medida(o.foto));
        return (
          <div key={o.foto.ruta + k} className="fp-vista-una" data-de={k + 1} data-mirada={k === mirada || undefined} inert={k !== mirada} style={{ "--fp-propia": propia } as CSSProperties}>
            <Marco foto={o.foto} nombre={o.etiqueta} ya propia={propia}>
              <span className="fp-vista-pie" data-num={letras[k]} aria-hidden="true" />
            </Marco>
          </div>
        );
      })}
    </div>
  );
}

/** Lo ancha que puede ser la foto más ancha de un grupo: la columna de la vista mide eso y no cambia al pasar de una a otra. */
export const anchaDe = (grupo: ReturnType<typeof useGrupoConFotos>, opciones: readonly { foto?: Foto }[]) => Math.max(0, ...opciones.flatMap((o) => (o.foto ? [formaPropia(grupo.medida(o.foto))] : [])));

/** Una opción con su foto. Si ninguna del grupo trae foto es el botón de siempre, sin nada alrededor. `elige`: `children` es el botón que la
 *  elige (cambia el acomodo, no lo que hace tocar la foto). */
export function OpcionConFoto({ grupo, foto, nombre, ya, elige = false, children }: { grupo: ReturnType<typeof useGrupoConFotos>; foto?: Foto; nombre: string; ya?: boolean; elige?: boolean; children: ReactNode }) {
  if (!grupo.hay) return children;
  if (!foto) return <div className="fp-op">{children}</div>;
  const f = grupo.medida(foto);
  return (
    <div className="fp-op" data-elige={elige || undefined} data-parada={(grupo.acomodo === "mezcla" && esParada(f)) || undefined} style={{ "--fp-propia-op": formaPropia(f) } as CSSProperties}>
      <Marco key={foto.ruta} foto={foto} nombre={nombre} ya={ya} propia={formaPropia(f)} alta={esAlta(f)}>
        {children}
      </Marco>
    </div>
  );
}
