// «¿En qué chat?»: lo que se compartió desde otra app, los chats recientes (la fila de siempre) y «Chat nuevo», en la hoja del celular.
// Cerrarla de cualquier forma descarta lo compartido.
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Plus } from "lucide-react";
import { FilaLider } from "../barra/Fila";
import { TIPOS_IMAGEN } from "../../electron/imagenes";
import type { Lider } from "../datos/contrato";
import { BORRADOR_LIDER } from "../hilo/borradores";
import { HojaCelular } from "../hilo/HojaCelular";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { main } from "../puente";
import { soltar } from "./almacen";
import { entregar } from "./entregar";
import { chatsParaElegir, textoCompartido, type Compartido } from "./logica";
import "../hilo/adjuntar-celular.css";
import "./compartir.css";

type Props = {
  compartido: Compartido;
  /** Cuántos compartidos de antes siguen sin ubicar. */
  antes: number;
  lideres: readonly Lider[];
  /** La lista de chats ya llegó del motor. */
  listos: boolean;
  alAbrirChat: (sid: string) => void;
  alAbrirNuevo: () => void;
  alTerminar: () => void;
};

const nada = () => {};

export default function CompartirHoja({ compartido, antes, lideres, listos, alAbrirChat, alAbrirNuevo, alTerminar }: Props) {
  useIdioma();
  const [casa, setCasa] = useState<HTMLDivElement | null>(null);
  const [conectado, setConectado] = useState(true);
  useEffect(() => main?.conexion?.alCambiar((ok) => setConectado(ok === true)), []);
  const [vistas, setVistas] = useState<string[]>([]);
  useEffect(() => {
    const urls = compartido.archivos.map((a) => ((TIPOS_IMAGEN as readonly string[]).includes(a.tipo) ? URL.createObjectURL(a.datos) : ""));
    setVistas(urls);
    return () => urls.forEach((u) => u && URL.revokeObjectURL(u));
  }, [compartido]);

  const descartar = () => {
    alTerminar();
    void soltar(compartido).catch(() => {});
  };
  const elegir = (clave: string, maquina: string | undefined, abrir: () => void) => {
    void entregar(compartido, clave, maquina).catch(() => {});
    alTerminar();
    abrir();
  };
  const esperando = !conectado || !listos;
  const texto = textoCompartido(compartido);

  return createPortal(
    <div ref={setCasa} className="compartir">
      {casa ? (
        <HojaCelular casa={casa} abierta clave="compartir" nombre={t("compartir.titulo")} alCerrar={descartar} seSuelta cabecera={<p className="hoja-cab-t">{t("compartir.titulo")}</p>}>
          <div className="cmp">
            {compartido.archivos.length ? (
              <div className="adj-tira cmp-tira" role="list">
                {compartido.archivos.map((a, i) => (
                  <div key={i} role="listitem" className="adj-ficha">
                    {vistas[i] ? (
                      <img src={vistas[i]} alt={a.nombre} />
                    ) : (
                      <span className="adj-doc">
                        <FileText size={22} strokeWidth={1.75} aria-hidden="true" />
                        <span>{a.nombre}</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : null}
            {/* Siempre como texto: nada de HTML ni links que se abran. */}
            {texto ? <p className="cmp-texto">{texto.length > 4000 ? `${texto.slice(0, 4000)}…` : texto}</p> : null}
            {compartido.rechazados.map((r, i) => (
              <p key={i} className="cmp-nota" role="alert">
                {t(r.motivo === "grande" ? "compartir.noEntraGrande" : "compartir.noEntraMuchos", { nombre: r.nombre })}
              </p>
            ))}
            {compartido.cortado ? <p className="cmp-nota">{t("compartir.cortado")}</p> : null}
            {antes ? <p className="cmp-nota">{t("compartir.deAntes", { n: antes })}</p> : null}
            {/* Arriba de los chats: si esto no lo compartiste vos, la salida se ve sin bajar. */}
            <div className="cmp-salida">
              <p className="cmp-nota">{t("compartir.siNoFuiste")}</p>
              <button type="button" className="cmp-no" onClick={descartar}>
                {t("compartir.descartar")}
              </button>
            </div>
            {esperando ? (
              <p className="cmp-nota" role="status">
                {t("compartir.esperando")}
              </p>
            ) : (
              <div className="cmp-chats">
                <button type="button" className="fila lider cmp-nuevo" data-nuevo="" onClick={() => elegir(BORRADOR_LIDER, undefined, alAbrirNuevo)}>
                  <Plus size={18} strokeWidth={2} aria-hidden="true" />
                  <span className="txt">{t("compartir.nuevo")}</span>
                </button>
                {chatsParaElegir(lideres).map((l) => (
                  <FilaLider key={l.id} l={l} activa={false} settle={null} vivos={0} sinAcciones alAbrir={(sid) => elegir(`lider:${sid}`, l.maquina, () => alAbrirChat(sid))} alCerrar={nada} alSettle={nada} />
                ))}
              </div>
            )}
          </div>
        </HojaCelular>
      ) : null}
    </div>,
    document.body,
  );
}
