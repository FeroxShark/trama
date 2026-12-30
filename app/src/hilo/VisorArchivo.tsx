// Lo que no es imagen (PDF, texto, markdown, audio y video), en el mismo marco que las fotos (Visor.tsx): cambia sólo el contenido.
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Download, ExternalLink, FileAudio, FileText, FileVideo, FolderOpen, Link2, SquareArrowOutUpRight } from "lucide-react";
import { abribleConSistema, extensionDe, mimeDeBlob, type ArchivoDeHerramienta, type ArchivoVisto } from "../../electron/archivo-ruta";
import { nombreDe } from "../../electron/imagen-ruta";
import { direccionDeMedio, rutaMedio } from "../../electron/medio-ruta";
import { esTactil } from "../angosto";
import { copiarConAviso } from "../copiar";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { esVentana } from "../puente";
import { Filas } from "./Diff";
import { Texto } from "./Texto";
import { textoFalloImagen } from "./Imagenes";
import { SidDelChat } from "./maquina-chat";
import { Medio } from "./Medio";
import { MarcoVisor, type Accion } from "./Visor";
import { filasLeidas } from "./worker-datos";

/* Los bytes en base64 (o el texto) como una URL del navegador: un PDF en un iframe o un video no andan con una data: URL. Se suelta al cerrar. */
function useUrlDe(v: ArchivoVisto | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!v || v.tipo === "enPc" || v.tipo === "fallo") return void setUrl(null);
    let parte: BlobPart;
    if ("datos" in v) {
      const bin = atob(v.datos);
      const b = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
      parte = b;
    } else parte = v.texto;
    const u = URL.createObjectURL(new Blob([parte], { type: mimeDeBlob("datos" in v ? v.mime : "text/plain") }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [v]);
  return url;
}

/* El navegador de un celular no dibuja un PDF adentro de la página (Chrome de Android no trae visor; Safari muestra sólo la primera hoja). */
const pdfAdentro = () => navigator.pdfViewerEnabled !== false && (esVentana() || !esTactil());

const ICONO = { pdf: FileText, markdown: FileText, texto: FileText, audio: FileAudio, video: FileVideo, imagen: FileText, otro: SquareArrowOutUpRight } as const;

export function VisorArchivo({ a, v, linea, maquina, desde, alCerrar }: { a: ArchivoDeHerramienta; v: ArchivoVisto | null | undefined; linea?: number | null; maquina: string | null; desde?: HTMLElement | null; alCerrar: () => void }) {
  useIdioma();
  const caja = useRef<HTMLDivElement>(null);
  const url = useUrlDe(v);
  const sid = useContext(SidDelChat);
  // Audio y video: el mismo reproductor del chat, sin traer el archivo entero ni tope de peso.
  const medio = rutaMedio(a.ruta);
  const nombre = nombreDe(a.ruta);
  const [aviso, setAviso] = useState<string | null>(null);
  const Ico = ICONO[a.tipo];
  const ventana = esVentana() && !maquina;
  const sistema = ventana && abribleConSistema(a.ruta);
  // Abierto desde un resultado (`ruta:línea`): baja hasta esa línea, resaltada.
  const hayTexto = v?.tipo === "texto";
  useEffect(() => {
    if (hayTexto && linea != null) caja.current?.querySelector("[data-marca]")?.scrollIntoView({ block: "center" });
  }, [hayTexto, linea]);

  const fallo = (que: Promise<boolean>, dice: string) => {
    setAviso(null);
    void que.then(
      (ok) => !ok && setAviso(dice),
      () => setAviso(dice),
    );
  };
  const deBajar = medio ? direccionDeMedio(medio.ruta, sid, location.protocol === "file:") : url;
  const bajar = () => {
    const l = document.createElement("a");
    l.href = deBajar!;
    l.download = nombre;
    l.click();
  };
  const icono = { size: 18, strokeWidth: 2, "aria-hidden": true } as const;
  const acciones: Accion[] = [
    ...(sistema && (v || medio) ? [{ clave: "sistema", texto: t("archivo.sistema"), aria: t("archivo.abrirSistema", { nombre }), icono: <SquareArrowOutUpRight {...icono} />, alElegir: () => fallo(fuente.archivoAbrir(a.ruta), t("archivo.noAbrio")) }] : []),
    // Fuera de la ventana no hay app del sistema: se baja. Un texto recortado no, que no es el archivo entero.
    ...(!esVentana() && deBajar && !(v?.tipo === "texto" && v.recortado) ? [{ clave: "bajar", texto: t("visor.descargar"), icono: <Download {...icono} />, alElegir: bajar }] : []),
  ];
  const mas: Accion[] = [
    { clave: "ruta", texto: t("visor.copiarRuta"), icono: <Link2 {...icono} />, alElegir: () => void copiarConAviso(a.ruta) },
    ...(ventana && (v || medio) ? [{ clave: "carpeta", texto: t("visor.mostrarCarpeta"), icono: <FolderOpen {...icono} />, alElegir: () => fallo(fuente.carpetaAbrir(a.ruta), t("visor.noAbrioCarpeta")) }] : []),
  ];

  let cuerpo: ReactNode = null;
  if (medio && !maquina) cuerpo = <Medio ruta={medio.ruta} alt={nombre} />;
  else if (v === undefined || v === null)
    cuerpo = (
      <div className="visor-estado" role="status" data-falla={v === null ? "" : undefined}>
        {v === null ? t("archivo.noDisponible", { nombre }) : t("archivo.cargando")}
      </div>
    );
  else if (v.tipo === "fallo")
    cuerpo = (
      <div className="visor-estado" role="status" data-falla={v.motivo !== "protegida" ? "" : undefined} data-motivo={v.motivo}>
        {textoFalloImagen(nombre, v.motivo)}
      </div>
    );
  else if (v.tipo === "enPc")
    cuerpo = (
      <div className="visor-estado" role="status">
        {t("archivo.enPc", { nombre })}
      </div>
    );
  else if (v.tipo === "pdf")
    cuerpo = !url ? null : pdfAdentro() ? (
      <iframe className="arch-pdf" src={url} title={nombre} />
    ) : (
      <div className="arch-sin">
        <FileText size={32} strokeWidth={1.5} aria-hidden="true" />
        <p>{t("visor.pdfNoSeVe")}</p>
        <a className="arch-sin-b" data-principal="" href={url} target="_blank" rel="noopener noreferrer">
          <ExternalLink size={16} strokeWidth={2} aria-hidden="true" />
          {t("visor.abrirPdf")}
        </a>
        <a className="arch-sin-b" href={url} download={nombre}>
          <Download size={16} strokeWidth={2} aria-hidden="true" />
          {t("visor.descargar")}
        </a>
      </div>
    );
  else if (v.tipo === "markdown")
    cuerpo = (
      <div className="arch-doc arch-md el">
        <Texto texto={v.texto} />
      </div>
    );
  else if (v.tipo === "texto")
    cuerpo = (
      <div className="arch-doc arch-texto">
        <Filas filas={filasLeidas(v.texto, 1)} lang={extensionDe(a.ruta)} marca={linea} />
        {v.recortado ? <div className="wk-nota">{t("archivo.recortado", { n: Math.round(v.texto.length / 1024) })}</div> : null}
      </div>
    );

  return (
    <MarcoVisor tipo={a.tipo} caja={caja} nombre={nombre} ruta={a.ruta} icono={<Ico size={15} strokeWidth={1.8} />} acciones={acciones} mas={mas} aviso={aviso} ocupado={!medio && v === undefined} alCerrar={alCerrar} devolver={desde ? () => desde : undefined}>
      {(menu) => (
        <div
          className="arch-c"
          onClick={(e) => {
            // Al lado del contenido cierra, como con las fotos (con el dedo no: un toque al costado no cierra nada).
            if (e.target === e.currentTarget && !esTactil()) alCerrar();
          }}
          onContextMenu={(e) => {
            // Sobre el texto queda el menú del navegador (copiar lo marcado); afuera, el del visor.
            if (e.target !== e.currentTarget) return;
            e.preventDefault();
            menu(e.clientX, e.clientY);
          }}
        >
          {cuerpo}
        </div>
      )}
    </MarcoVisor>
  );
}
