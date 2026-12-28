// La caja de abajo: sólo para pedir algo nuevo. Cerrada es un botón; abierta muestra a dónde va, por dos caminos bien distintos: un
// chat abierto (ficha llena, del color de su proyecto) o uno nuevo (hoja punteada con «+»). El elegido de entrada sale de
// `elegirDestino`; lo tocado a mano gana.
import { ArrowUp, Check, ChevronLeft, ChevronUp, CircleCheck, CircleX, Hand, Plus, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { esTactil } from "../angosto";
import type { Lider } from "../datos/contrato";
import { TiraAdjuntos, useAdjuntar, useSubidas } from "../hilo/Adjuntar";
import { agregarAdjuntos, archivosDeDatos, escucharAdjuntos, esArchivo, leerAdjuntos, quitarAdjunto, urlDe, vaciarAdjuntos, type Archivo } from "../hilo/adjuntos";
import { leerBorrador } from "../hilo/borradores";
import { Dictar } from "../hilo/Dictar";
import { subidas, tareaDeCaja } from "../hilo/subidas";
import type { Imagen } from "../../electron/imagenes";
import { esVentana } from "../puente";
import { t } from "../i18n";
import { elegirDestino, type Destino, type ProyectoDestino } from "./destino";
import { Ficha } from "./Ficha";
import { respuestaPropia } from "./pasos";
import { useBorrador } from "./useBorrador";
import { Girando } from "./Girando";

export const CLAVE_PEDIDO = "recorrido:pedido";

/** `null`: lo elige `elegirDestino` por el texto. «Nuevo» sin proyecto: el proyecto sigue saliendo del texto. */
export type Elegido = { camino: "chat"; sid: string } | { camino: "nuevo"; proyecto?: string | null } | null;
export type Vista = "chico" | "grande" | "proyectos";

type Props = {
  chats: readonly Lider[];
  proyectos: readonly ProyectoDestino[];
  /** Los chats a los que ya se les contestó en este recorrido. */
  contestados: ReadonlySet<string>;
  abierta: boolean;
  /** Se puede volver a cerrar (hay una pregunta esperando atrás). */
  cerrable: boolean;
  elegido: Elegido;
  vista: Vista;
  herramientas?: (destino: Destino) => ReactNode;
  alElegido: (e: Elegido) => void;
  alVista: (v: Vista) => void;
  alAbrir: (si: boolean) => void;
  /** Rechaza si no salió. */
  alMandar: (destino: Destino, texto: string, adjuntos: readonly (Imagen | Archivo)[]) => Promise<void>;
  alAviso: (m: string | null) => void;
};

/** El nombre de un chat o, sin ninguno, «Chat sin nombre». */
export const nombreDe = (nombre: string) => nombre.trim() || t("recorrido.sinNombre");

export function Pedido({ chats, proyectos, contestados, abierta, cerrable, elegido, vista, herramientas, alElegido, alVista, alAbrir, alMandar, alAviso }: Props) {
  const [texto, setTexto] = useBorrador(CLAVE_PEDIDO);
  const caja = useRef<HTMLTextAreaElement>(null);
  const posibles = chats.filter((l) => l.origen === "app" && !l.caido);

  const solo = elegirDestino({ texto, lideres: chats, proyectos, elegidoAMano: null });
  // El proyecto de un chat nuevo: el que nombra el texto; si no nombra ninguno pero sí un chat abierto, el de ese chat.
  const sinChats = (): Destino & { tipo: "nuevo" } => {
    const d = elegirDestino({ texto, lideres: [], proyectos, elegidoAMano: null }) as Destino & { tipo: "nuevo" };
    if (d.proyecto !== null || solo.tipo !== "chat") return d;
    const slug = chats.find((l) => l.id === solo.sid)?.proyecto;
    return { tipo: "nuevo", proyecto: proyectos.find((p) => p.slug === slug)?.ruta ?? null };
  };
  const destino: Destino =
    elegido?.camino === "chat"
      ? { tipo: "chat", sid: elegido.sid }
      : elegido?.camino === "nuevo"
        ? elegido.proyecto !== undefined
          ? { tipo: "nuevo", proyecto: elegido.proyecto }
          : sinChats()
        : solo;
  const aChat = destino.tipo === "chat" ? (posibles.find((l) => l.id === destino.sid) ?? null) : null;
  const nuevo = destino.tipo === "nuevo" ? destino : sinChats();
  const proyecto = nuevo.proyecto === null ? null : (proyectos.find((p) => p.ruta === nuevo.proyecto) ?? null);
  const hayTexto = respuestaPropia(texto) !== null;
  const nombreProyecto = proyecto ? proyecto.titulo || proyecto.nombre : null;
  const enProyecto = nombreProyecto ? t("recorrido.en", { proyecto: nombreProyecto }) : hayTexto || elegido ? t("recorrido.enCasa") : t("recorrido.eligeTrama");

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    el.style.height = "auto";
    if (abierta) el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [texto, abierta]);

  // El clip, el mismo de la caja del chat: sus adjuntos viven con la clave de esta caja.
  const adjuntos = useSyncExternalStore((f) => escucharAdjuntos(CLAVE_PEDIDO, f), () => leerAdjuntos(CLAVE_PEDIDO), () => leerAdjuntos(CLAVE_PEDIDO));
  const subiendo = useSubidas(CLAVE_PEDIDO).length > 0;
  const adjuntar = (fs: readonly File[]) => {
    if (!fs.length) return;
    alAbrir(true);
    const maquina = aChat?.maquina;
    const tarea = { ...tareaDeCaja(CLAVE_PEDIDO, maquina), entregar: (ok: Parameters<typeof agregarAdjuntos>[1]) => void agregarAdjuntos(CLAVE_PEDIDO, ok), repetido: (nombre: string) => alAviso(t("adjunto.repetido", { nombre })) };
    void subidas.subir(CLAVE_PEDIDO, fs, tarea, esVentana() ? {} : { copia: { maquina } });
  };
  const clip = useAdjuntar({ alElegir: adjuntar });

  const [mandando, setMandando] = useState(false);
  const mandar = () => {
    const limpio = respuestaPropia(texto);
    if (!limpio || mandando) return;
    if (subiendo) return alAviso(t("recorrido.subiendo"));
    setMandando(true);
    // El texto y los adjuntos se van recién cuando salió.
    alMandar(destino, limpio, adjuntos).then(
      () => {
        setMandando(false);
        if (leerBorrador(CLAVE_PEDIDO).texto.trim() === limpio) setTexto("");
        vaciarAdjuntos(CLAVE_PEDIDO);
      },
      (e: unknown) => {
        setMandando(false);
        alAviso(t("recorrido.noSalio", { motivo: e instanceof Error ? e.message : String(e) }));
      },
    );
  };
  const elegirChat = (sid: string) => {
    alElegido({ camino: "chat", sid });
    alVista("chico");
  };
  // Un toque en el otro camino lo elige; en el que ya está, o en «chat abierto», muestra todos.
  const puertaNuevo = () => {
    if (destino.tipo === "nuevo") return alVista("grande");
    alElegido({ camino: "nuevo" });
  };

  const estado = (l: Lider) => {
    const [icono, palabra] = contestados.has(l.id)
      ? [<Girando key="g" />, t("recorrido.haciendo.contestado")]
      : l.pide || l.espera?.motivo === "pide"
        ? [<Hand key="p" size={14} aria-hidden />, t("recorrido.haciendo.espera")]
        : l.ocupado
          ? [<Girando key="g" />, t("recorrido.haciendo.trabaja")]
        : l.espera?.motivo === "listo"
          ? [<CircleCheck key="ok" size={14} aria-hidden />, t("recorrido.haciendo.termino")]
          : l.espera?.motivo === "corto"
            ? [<CircleX key="x" size={14} aria-hidden />, t("recorrido.haciendo.fallo")]
            : l.espera
              ? [<Hand key="m" size={14} aria-hidden />, t("recorrido.haciendo.espera")]
              : [null, t("recorrido.haciendo.quieto")];
    return (
      <>
        {icono}
        <span>{palabra}</span>
      </>
    );
  };

  return (
    <div className="rc-compo" data-abierta={abierta ? "si" : "no"} data-vista={vista} data-va={destino.tipo}>
      {abierta && vista === "chico" ? (
        <div className="rc-caminos" role="group" aria-label={t("recorrido.aDonde")}>
          <button type="button" className="rc-puerta" data-camino="chat" aria-pressed={destino.tipo === "chat"} onClick={() => alVista("grande")}>
            {aChat ? (
              <Ficha proyecto={aChat.proyecto} proyectos={proyectos} />
            ) : (
              <span className="rc-pila">
                {posibles.slice(0, 4).map((l) => (
                  <Ficha key={l.id} proyecto={l.proyecto} proyectos={proyectos} />
                ))}
              </span>
            )}
            <span className="rc-pt">
              <b>{aChat ? nombreDe(aChat.nombre) : t("recorrido.chatAbierto")}</b>
              <small>{aChat ? aChat.proyecto : t("recorrido.hay", { n: posibles.length })}</small>
            </span>
            {destino.tipo === "chat" ? <ChevronUp className="rc-flecha" size={16} aria-hidden /> : null}
          </button>
          <button type="button" className="rc-puerta" data-camino="nuevo" aria-pressed={destino.tipo === "nuevo"} onClick={puertaNuevo}>
            <span className="rc-hoja-n" aria-hidden="true">
              <Plus size={20} strokeWidth={2.2} />
            </span>
            <span className="rc-pt">
              <b>{t("recorrido.chatNuevo")}</b>
              <small>{enProyecto}</small>
            </span>
            {destino.tipo === "nuevo" ? <ChevronUp className="rc-flecha" size={16} aria-hidden /> : null}
          </button>
          {cerrable ? (
            <button type="button" className="rc-i rc-cierra" data-ac="noPedir" aria-label={t("recorrido.dejarPedido")} onClick={() => alAbrir(false)}>
              <X size={18} aria-hidden />
            </button>
          ) : null}
        </div>
      ) : null}
      {abierta && vista !== "chico" ? (
        <div className="rc-todos" role="group" aria-label={t("recorrido.aDonde")}>
          <div className="rc-lado">
            <h2>{t("recorrido.seguirEnUno")}</h2>
            {[...posibles]
              .sort((a, b) => Number(b.id === aChat?.id) - Number(a.id === aChat?.id))
              .map((l) => (
                <button key={l.id} type="button" className="rc-ch" data-chat={l.id} aria-pressed={l.id === aChat?.id} onClick={() => elegirChat(l.id)}>
                  <Ficha proyecto={l.proyecto} proyectos={proyectos} />
                  <span className="rc-pt">
                    <b>{nombreDe(l.nombre)}</b>
                    <small>
                      <em>{l.proyecto}</em>
                      {estado(l)}
                    </small>
                  </span>
                  <span className="rc-ch-ok" aria-hidden="true">
                    <Check size={17} strokeWidth={2.6} />
                  </span>
                </button>
              ))}
          </div>
          <div className="rc-lado">
            {vista === "proyectos" ? (
              <div className="rc-hoja" data-elige="">
                <h2>
                  <button type="button" className="rc-i" aria-label={t("recorrido.volver")} onClick={() => alVista("grande")}>
                    <ChevronLeft size={18} aria-hidden />
                  </button>
                  {t("recorrido.enQueProyecto")}
                </h2>
                <div className="rc-proys">
                  {proyectos.map((p) => (
                    <button
                      key={p.slug}
                      type="button"
                      className="rc-pr"
                      data-proy={p.slug}
                      aria-pressed={p.ruta === nuevo.proyecto}
                      onClick={() => {
                        alElegido({ camino: "nuevo", proyecto: p.ruta });
                        alVista("grande");
                      }}
                    >
                      <Ficha proyecto={p.slug} proyectos={proyectos} />
                      <span>{p.titulo || p.nombre}</span>
                      {p.ruta === nuevo.proyecto ? <Check size={15} strokeWidth={2.6} aria-hidden /> : null}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rc-hoja" data-si={destino.tipo === "nuevo" ? "" : undefined}>
                <button
                  type="button"
                  className="rc-empezar"
                  aria-pressed={destino.tipo === "nuevo"}
                  onClick={() => {
                    if (destino.tipo !== "nuevo") alElegido({ camino: "nuevo" });
                    alVista("chico");
                  }}
                >
                  <span className="rc-hoja-mas" aria-hidden="true">
                    <Plus size={30} />
                  </span>
                  <span>{t("recorrido.empezarNuevo")}</span>
                  {destino.tipo === "nuevo" ? <Check size={18} strokeWidth={2.6} aria-hidden /> : null}
                </button>
                <button type="button" className="rc-en" data-ac="cambiarProyecto" onClick={() => alVista("proyectos")}>
                  {proyecto ? <Ficha proyecto={proyecto.slug} proyectos={proyectos} /> : null}
                  <span>
                    <b>{enProyecto}</b>
                    {proyecto ? <small>{elegido?.camino === "nuevo" && elegido.proyecto !== undefined ? t("recorrido.loElegiste") : t("recorrido.loEligio")}</small> : null}
                  </span>
                  <i>{t("recorrido.cambiar")}</i>
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}
      <div className="rc-caja" data-adjuntos={adjuntos.length || subiendo ? "" : undefined}>
        {abierta ? (
          <TiraAdjuntos clave={CLAVE_PEDIDO} fichas={adjuntos.map((a) => ({ id: a.id, nombre: esArchivo(a) ? a.nombre : t("adjunto.imagen"), vista: esArchivo(a) ? null : urlDe(a) }))} alQuitar={(id) => quitarAdjunto(CLAVE_PEDIDO, id)} />
        ) : null}
        {clip.piezas}
        {clip.menu}
        {abierta ? <span className="rc-clip">{clip.boton(18, 1.9)}</span> : null}
        <button type="button" className="rc-pedir" data-ac="pedir" onClick={() => (alAbrir(true), requestAnimationFrame(() => caja.current?.focus({ preventScroll: true })))}>
          <Plus size={19} aria-hidden />
          <span>{hayTexto ? t("recorrido.seguirPedido") : t("recorrido.pedirNuevo")}</span>
        </button>
        <textarea
          ref={caja}
          className="rc-tx"
          rows={1}
          value={texto}
          aria-label={t("recorrido.quePedir")}
          placeholder={t("recorrido.pedi")}
          onChange={(e) => setTexto(e.target.value)}
          onPaste={(e) => {
            const fs = archivosDeDatos(e.clipboardData);
            if (!fs.length) return;
            if (!e.clipboardData.types.includes("text/plain")) e.preventDefault();
            adjuntar(fs);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !esTactil()) {
              e.preventDefault();
              mandar();
            }
          }}
        />
        <div className="rc-der" data-texto={hayTexto ? "" : undefined}>
          {abierta ? herramientas?.(destino) : null}
          {/* Con la caja cerrada, el micrófono la abre y graba en el mismo toque. */}
          <span className="rc-mic" onClickCapture={() => alAbrir(true)}>
            <Dictar clave={CLAVE_PEDIDO} alError={alAviso} alNota={alAviso} alListo={() => caja.current?.focus({ preventScroll: true })} />
          </span>
          {abierta && hayTexto ? (
            <button
              type="button"
              className="rc-mandar"
              data-ac="mandarPedido"
              aria-label={aChat ? t("recorrido.mandarA", { chat: nombreDe(aChat.nombre) }) : t("recorrido.mandarNuevo", { donde: enProyecto })}
              onClick={mandar}
            >
              <ArrowUp size={20} strokeWidth={2} aria-hidden />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
