// Las fotos de una pregunta (`tablero agregar --imagen` / `--opcion-imagen`, o el `IMAGEN:` de un worker), adentro de la tarjeta donde se
// contesta: una arriba de cada opción, o una sola arriba de todas. Tocar la foto la abre en grande y NO elige: elegir es el botón de abajo.
// El marco reserva su lugar con la medida que trae el item, así nada salta al llegar la imagen. Los bytes van por el canal de siempre
// (`imagen:leer`, con la máquina del item), igual en la ventana y en el celular. Lo usan Preguntas.tsx y el panel Tablero (TableroNuevo.tsx).
import { useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ImageOff, Lock, Maximize2 } from "lucide-react";
import { archivoDeRuta } from "../../electron/archivo-ruta";
import { nombreDe } from "../../electron/imagen-ruta";
import { esEnPc, esFalloImagen } from "../../electron/imagenes";
import type { Foto } from "../datos/tablero";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { urlDe } from "./adjuntos";
import { formaDe } from "./fotos-forma";
import { imagenYaLeida, motivoDeFalloImagen, pedirImagen, textoFalloImagen, type ImagenLocalResultado } from "./Imagenes";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { useVisible, VerArchivo } from "./VerArchivo";
import "./fotos-pregunta.css";

const estilo = (fotos: readonly Foto[]) => ({ "--fp-forma": formaDe(fotos) }) as CSSProperties;

/** `ya`: se pide de una, sin esperar a que se vea (en «Te necesita», donde se llega deslizando). */
function Marco({ foto, nombre, ya = false }: { foto: Foto; nombre: string; ya?: boolean }) {
  useIdioma();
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
  return (
    <div className="fp-marco" ref={caja} data-estado={img === undefined ? "cargando" : lista ? "lista" : "falta"} aria-busy={img === undefined || undefined}>
      {lista ? (
        <button type="button" className="fp-ver" data-imagen-ruta={foto.ruta} aria-label={nombre ? t("pregunta.foto.verDe", { opcion: nombre }) : t("pregunta.foto.ver")} onClick={(e) => setAbierta(e.currentTarget)}>
          <img src={urlDe(img)} alt="" decoding="async" onError={() => setImg(null)} />
          <span className="fp-lupa" aria-hidden="true">
            <Maximize2 size={14} strokeWidth={2} />
          </span>
        </button>
      ) : motivo ? (
        <span className="fp-falta" data-motivo={motivo}>
          <IcoFallo size={16} strokeWidth={2} aria-hidden="true" />
          {textoFalloImagen(nombreDe(foto.ruta), motivo)}
        </span>
      ) : null}
      {abierta && a ? (
        <MaquinaDelChat.Provider value={maquina}>
          <VerArchivo a={a} desde={abierta} alCerrar={() => setAbierta(null)} />
        </MaquinaDelChat.Provider>
      ) : null}
    </div>
  );
}

/** La foto de la pregunta entera, arriba de las opciones. Sin foto no dibuja nada. */
export function FotoDePregunta({ foto, ya }: { foto?: Foto; ya?: boolean }) {
  return foto ? (
    <div className="fp-unica" data-galeria="" style={estilo([foto])}>
      <Marco key={foto.ruta} foto={foto} nombre="" ya={ya} />
    </div>
  ) : null;
}

/** Lo que se le suma al grupo de opciones si alguna trae foto: van lado a lado si entran todas y, si no, apiladas. Sin fotos, nada. */
export function grupoConFotos(opciones: readonly { foto?: Foto }[]) {
  const fotos = opciones.flatMap((o) => (o.foto ? [o.foto] : []));
  return fotos.length ? { "data-fotos": Math.min(opciones.length, 4), "data-galeria": "", style: estilo(fotos) } : {};
}

/** Una opción con su foto arriba. Si ninguna del grupo trae foto (`grupo` falso) es el botón de siempre, sin nada alrededor. */
export function OpcionConFoto({ grupo, foto, nombre, ya, children }: { grupo: boolean; foto?: Foto; nombre: string; ya?: boolean; children: ReactNode }) {
  if (!grupo) return children;
  return (
    <div className="fp-op">
      {foto ? <Marco key={foto.ruta} foto={foto} nombre={nombre} ya={ya} /> : null}
      {children}
    </div>
  );
}
