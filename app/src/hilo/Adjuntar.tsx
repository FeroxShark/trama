// Adjuntar, una sola pieza para la caja del líder y el editor de un mensaje (Privado no: sólo existe en la ventana de la PC y no importa de hilo/). En la computadora el clip abre el selector de siempre; en el
// celular abre la caja hacia arriba (MenuClip.tsx) con Fotos y videos, Cámara y Archivos, y lo elegido se ve al instante en una tira de miniaturas.
// Lo que decide, en adjuntar-logica.ts.
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { FileText, Paperclip, Pause, Play, RotateCw, TriangleAlert, X } from "lucide-react";
import { esTactil, useAngosto } from "../angosto";
import { latir } from "../barra/latido";
import { idioma, t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { avanceDe, conHoja, elegirConSistema, imagenesDelPortapapeles, medida, SELECTORES, type Selector, type Subida } from "./adjuntar-logica";
import { explicarAdjunto, restaurarSubidas, subidas } from "./subidas";
import { marcarAdjuntando } from "./hoja-celular-logica";
import { MODO } from "../modo";
import { MenuClip, SALIDA_MS, type OpcionClip } from "./MenuClip";
import { esVentana } from "../puente";
import { VerFotos } from "./VerArchivo";
import "./adjuntar-celular.css";
import "./adjuntar-subida.css";

/** Lo que se prepara o falló, por caja: vive fuera de la vista, como los adjuntos (cambiar de chat no lo pierde). */
export { explicarAdjunto, subidas };
// En el celular, lo que una recarga dejó a medio subir vuelve con su «Reintentar».
if (!esVentana() && !MODO.datosFijos) void restaurarSubidas();

export const useSubidas = (clave: string): readonly Subida[] => useSyncExternalStore(subidas.escuchar, () => subidas.leer(clave));

export const useCelular = (): boolean => conHoja(useAngosto(), esTactil());

/**
 * El clip: `boton` lo dibuja, `menu` va adentro de la caja (el menú del celular) y `piezas` (los `<input>`) en cualquier lado de ella. El
 * selector del sistema se abre en el mismo toque que elige la opción; el menú se cierra ahí, así queda cerrado tanto si se elige como si se cancela.
 */
export function useAdjuntar({ alElegir, alAbrir }: { alElegir: (fs: File[]) => void; /** Antes de abrir: para bajar la hoja que hubiera. */ alAbrir?: () => void }) {
  useIdioma();
  const celular = useCelular();
  const [abierta, setAbierta] = useState(false);
  const [pegables, setPegables] = useState<File[]>([]);
  const [porTeclado, setPorTeclado] = useState(false);
  const idMenu = useId();
  const vez = useRef(0);
  const entradas = useRef<Partial<Record<Selector, HTMLInputElement | null>>>({});
  const elegir = useRef(alElegir);
  elegir.current = alElegir;

  useEffect(() => {
    if (abierta && celular) return marcarAdjuntando();
  }, [abierta, celular]);
  const cerrar = useCallback(() => setAbierta(false), []);

  const clic = (e: MouseEvent) => {
    if (!celular) return entradas.current.escritorio?.click();
    if (abierta) return cerrar();
    alAbrir?.();
    setPegables([]);
    setPorTeclado(e.detail === 0);
    setAbierta(true);
    const esta = ++vez.current;
    void imagenesDelPortapapeles(navigator).then((fs) => esta === vez.current && setPegables(fs));
  };
  const opcion = (cual: OpcionClip) => {
    const input = () => entradas.current[cual]?.click();
    const directo = cual === "archivos" ? elegirConSistema(window) : null;
    if (directo) void directo.then((fs) => fs.length && elegir.current(fs), input);
    else input();
    setAbierta(false);
  };
  /** Lo pegado que todavía no entró en la caja. */
  const porEntrar = useRef<(() => void) | null>(null);
  // Si la caja se va antes, entra en el acto: queda en el borrador de ese chat y no se pierde.
  useEffect(() => () => porEntrar.current?.(), []);
  // Lo pegado entra cuando el menú terminó de bajar: la caja no crece abajo de algo que se está moviendo.
  const pegarCopiadas = () => {
    const fs = pegables;
    setAbierta(false);
    porEntrar.current?.();
    const entrar = () => {
      clearTimeout(reloj);
      porEntrar.current = null;
      elegir.current(fs);
    };
    const reloj = setTimeout(entrar, SALIDA_MS);
    porEntrar.current = entrar;
  };

  const entrada = (cual: Selector) => (
    <input
      key={cual}
      ref={(el) => void (entradas.current[cual] = el)}
      data-adjuntar={cual}
      type="file"
      {...SELECTORES[cual]}
      hidden
      onChange={(e) => {
        const fs = Array.from(e.currentTarget.files ?? []);
        e.currentTarget.value = "";
        if (fs.length) elegir.current(fs);
      }}
    />
  );

  /** El clip de siempre; en el celular, con el menú abierto es la cruz que lo cierra. */
  const boton = (tamaño: number, trazo: number) => {
    const nombre = t(abierta && celular ? "adjunto.cerrar" : "adjunto.adjuntar");
    return (
      <button
        type="button"
        className="clip"
        data-adj-clip={celular ? "" : undefined}
        aria-label={nombre}
        aria-expanded={celular ? abierta : undefined}
        aria-controls={abierta && celular ? idMenu : undefined}
        data-tip={nombre}
        // Sin sacarle el foco al texto: el teclado queda como estaba.
        onMouseDown={(e) => e.preventDefault()}
        onClick={clic}
      >
        <Paperclip size={tamaño} strokeWidth={trazo} aria-hidden="true" />
        {celular ? <X className="adj-cruz" size={tamaño} strokeWidth={trazo} aria-hidden="true" /> : null}
      </button>
    );
  };

  // Afuera de la conversación: con el menú abierto lo de atrás queda inerte, y el `<input>` tiene que responder.
  // Los mismos mientras no cambie el tipo de pantalla (adentro sólo usan refs): React reescribe el `type` y el `name` de un `<input>` en cada render de la caja.
  const piezas = useMemo(
    () => (celular ? createPortal(<>{(["fotos", "camara", "archivos"] as const).map(entrada)}</>, document.body) : entrada("escritorio")),
    [celular], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const menu = celular ? <MenuClip id={idMenu} abierta={abierta} pegables={pegables} porTeclado={porTeclado} alElegir={opcion} alPegar={pegarCopiadas} alCerrar={cerrar} /> : null;

  return { celular, boton, piezas, menu };
}

/** Algo que ya está en la caja. `vista`: la URL de la imagen; `null`: un archivo. */
export type Ficha = { id: number; nombre: string; vista: string | null };

/**
 * La primera miniatura, sin salto: el borde de arriba de la caja sube desde donde estaba, la tira aparece creciendo y, si el chat estaba
 * al pie, los mensajes suben a la par. La caja ya mide lo nuevo; sólo se anima lo que se ve.
 */
function useEntrada(tira: React.RefObject<HTMLDivElement | null>, hay: boolean) {
  const habia = useRef(hay);
  useLayoutEffect(() => {
    const antes = habia.current;
    habia.current = hay;
    const el = tira.current;
    if (antes || !hay || !el || MODO.quieto || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const como = { duration: 260, easing: "cubic-bezier(0.2, 0, 0, 1)" };
    el.animate([{ opacity: 0, transform: "translateY(16px) scale(0.86)" }, { opacity: 1, transform: "none" }], { ...como, composite: "replace" });
    const caja = el.closest<HTMLElement>(".caja");
    if (!caja) return;
    const radio = getComputedStyle(caja).borderTopLeftRadius;
    caja.animate([{ clipPath: `inset(${el.offsetHeight}px 0 0 0 round ${radio})` }, { clipPath: `inset(0 0 0 0 round ${radio})` }], como);
    const conv = caja.closest(".hilo")?.querySelector<HTMLElement>(".conv");
    const ultimo = conv?.lastElementChild;
    if (!conv?.parentElement || !ultimo) return;
    // Acá todavía no se movió el chat; el que lo sigue al pie avisa antes que este, que se creó después.
    const y = ultimo.getBoundingClientRect().top;
    const ojo = new ResizeObserver(() => {
      ojo.disconnect();
      const d = y - ultimo.getBoundingClientRect().top;
      if (d > 1) conv.animate([{ transform: `translateY(${d}px)` }, { transform: "none" }], como);
    });
    ojo.observe(conv.parentElement);
    return () => ojo.disconnect();
  }, [hay, tira]);
}

/** En qué está: «4 de 12 MB», o en un video grande «Achicando…» y después «Subiendo…», con una sola barra que no vuelve atrás. */
function Avance({ a }: { a: Subida }) {
  if (a.achicando === null) return <span>{t("adjuntar.turnoVideo")}</span>;
  const texto = typeof a.achicando === "number" ? t("adjuntar.achicando", { n: Math.floor(a.achicando * 100) }) : t(a.achicado ? "adjuntar.subiendoAvance" : "adjuntar.avance", medida(a.hecho ?? 0, a.total, idioma()));
  return (
    <span className="adj-avance">
      <span>{texto}</span>
      <progress max={1} value={avanceDe(a) ?? 0} aria-label={a.nombre} aria-valuetext={texto} />
    </span>
  );
}

/** ¿Hay algo para decir además de «Preparando…»? */
const conAvance = (a: Subida) => a.hecho !== undefined || a.achicando !== undefined;

/** La computadora: una ficha por cada cosa que todavía no está en la caja, con las mismas clases de las que ya están. */
export const FichasSubida = memo(function FichasSubida({ clave }: { clave: string }) {
  useIdioma();
  const pendientes = useSubidas(clave);
  if (!pendientes.length) return null;
  return (
    <div className="minis adjuntos adj-subidas">
      {pendientes.map((a) => (
        <div key={a.id} className="miniatura chip-archivo" data-estado={a.estado} data-tip={a.estado === "falla" ? a.motivo : undefined}>
          {a.vista ? <img src={a.vista} alt="" /> : <FileText size={18} strokeWidth={1.75} aria-hidden="true" />}
          <span className="adj-datos">
            <span className="adj-nombre">{a.nombre}</span>
            {a.estado === "falla" ? (
              <span className="adj-mal" role="alert">
                <TriangleAlert size={12} strokeWidth={2.2} aria-hidden="true" />
                <span>
                  {t("adjuntar.fallo")}: {a.motivo}
                </span>
              </span>
            ) : a.estado === "pausa" ? (
              <span className="adj-pausa" role="status">
                <Pause size={12} strokeWidth={2.2} aria-hidden="true" />
                {t("adjuntar.pausa")}
              </span>
            ) : conAvance(a) ? (
              <Avance a={a} />
            ) : (
              <span role="status">{t(a.estado === "listo" ? "adjuntar.listo" : "adjuntar.preparando")}</span>
            )}
          </span>
          {(a.estado === "falla" && a.reintentable) || a.estado === "pausa" ? (
            <button type="button" className="adj-reintentar" onMouseDown={(e) => e.preventDefault()} onClick={() => void subidas.reintentar(clave, a.id)}>
              {a.estado === "pausa" ? <Play size={12} strokeWidth={2.4} aria-hidden="true" /> : <RotateCw size={12} strokeWidth={2.4} aria-hidden="true" />}
              {t(a.estado === "pausa" ? "adjuntar.seguir" : "adjuntar.reintentar")}
            </button>
          ) : null}
          <button type="button" className="mini-x" aria-label={t("adjuntar.quitar", { nombre: a.nombre })} data-tip={t("adjunto.quitar")} onMouseDown={(e) => e.preventDefault()} onClick={() => subidas.quitar(clave, a.id)}>
            <X size={10} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
});

/** La tira del celular: lo que está en la caja, lo que se prepara y lo que falló. Se desliza de costado: la caja no crece a lo ancho. */
export const TiraAdjuntos = memo(function TiraAdjuntos({ clave, fichas, alQuitar }: { clave: string; fichas: readonly Ficha[]; alQuitar: (id: number) => void }) {
  useIdioma();
  const pendientes = useSubidas(clave);
  const [grande, setGrande] = useState<{ src: string; desde: HTMLElement } | null>(null);
  const cerrar = useCallback(() => setGrande(null), []);
  const gira = pendientes.some((x) => x.estado === "preparando");
  const raiz = useRef<HTMLDivElement>(null);
  useEntrada(raiz, fichas.length > 0 || pendientes.length > 0);
  useEffect(() => {
    if (gira) latir();
  }, [gira]);
  if (!fichas.length && !pendientes.length) return null;
  const imagen = (vista: string) => (
    <button type="button" className="adj-ver" data-foto="" aria-label={t("adjunto.ver")} onMouseDown={(e) => e.preventDefault()} onClick={(e) => setGrande({ src: vista, desde: e.currentTarget })}>
      <img src={vista} alt="" decoding="sync" />
    </button>
  );
  const documento = (nombre: string) => (
    <span className="adj-doc">
      <FileText size={22} strokeWidth={1.75} aria-hidden="true" />
      <span>{nombre}</span>
    </span>
  );
  const equis = (nombre: string, quitar: () => void) => (
    <button type="button" className="adj-x" aria-label={t("adjuntar.quitar", { nombre })} onMouseDown={(e) => e.preventDefault()} onClick={quitar}>
      <span>
        <X size={14} strokeWidth={2.6} aria-hidden="true" />
      </span>
    </button>
  );
  const fallas = pendientes.filter((x) => x.estado === "falla");
  return (
    <div ref={raiz} className="adj-caja">
      <div className="adj-tira" role="list" data-galeria="aparte" aria-label={t("adjuntar.tira")}>
        {fichas.map((a) => (
          <div key={a.id} role="listitem" className="adj-ficha">
            {a.vista ? imagen(a.vista) : documento(a.nombre)}
            {equis(a.nombre, () => alQuitar(a.id))}
          </div>
        ))}
        {pendientes.map((a) => (
          <div key={"s" + a.id} role="listitem" className="adj-ficha" data-estado={a.estado} data-avance={a.estado === "preparando" && conAvance(a) ? "" : undefined}>
            {a.vista ? imagen(a.vista) : documento(a.nombre)}
            {a.estado === "preparando" ? (
              <span className="adj-espera" role="status">
                {/* Gira con latido.ts, en escalones: una animación CSS sin fin compone la ventana en cada cuadro. */}
                <i className="gira-arco" aria-hidden="true" />
                {conAvance(a) ? <Avance a={a} /> : t(a.esImagen ? "adjuntar.preparando" : "adjuntar.subiendo")}
              </span>
            ) : null}
            {a.estado === "pausa" ? (
              <>
                <span className="adj-falla" role="status">
                  <Pause size={20} strokeWidth={2} aria-hidden="true" />
                  {t("adjuntar.pausa")}
                </span>
                <button type="button" className="adj-otra" onMouseDown={(e) => e.preventDefault()} onClick={() => void subidas.reintentar(clave, a.id)}>
                  <Play size={14} strokeWidth={2.4} aria-hidden="true" />
                  {t("adjuntar.seguir")}
                </button>
              </>
            ) : null}
            {a.estado === "falla" ? (
              <>
                <span className="adj-falla">
                  <TriangleAlert size={20} strokeWidth={2} aria-hidden="true" />
                  {t("adjuntar.fallo")}
                </span>
                {a.reintentable ? (
                  <button type="button" className="adj-otra" onMouseDown={(e) => e.preventDefault()} onClick={() => void subidas.reintentar(clave, a.id)}>
                    <RotateCw size={14} strokeWidth={2.4} aria-hidden="true" />
                    {t("adjuntar.reintentar")}
                  </button>
                ) : null}
              </>
            ) : null}
            {equis(a.nombre, () => subidas.quitar(clave, a.id))}
          </div>
        ))}
      </div>
      {fallas.length ? (
        <div className="adj-motivo" role="alert">
          {fallas.map((a) => (
            <p key={a.id}>
              <b>{a.nombre}</b>: {a.motivo}
            </p>
          ))}
        </div>
      ) : null}
      {grande ? <VerFotos src={grande.src} desde={grande.desde} alCerrar={cerrar} /> : null}
    </div>
  );
});
