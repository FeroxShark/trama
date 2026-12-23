// Adjuntar, una sola pieza para la caja del líder y el editor de un mensaje (Privado no: sólo existe en la ventana de la PC y no importa de hilo/). En la computadora el clip abre el selector de siempre; en el
// celular abre una hoja (la de HojaCelular.tsx) con Fotos, Cámara y Archivos, y lo elegido se ve al instante en una tira de miniaturas.
// Lo que decide, en adjuntar-logica.ts.
import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Camera, ClipboardPaste, FileText, Folder, Images, RotateCw, TriangleAlert, X } from "lucide-react";
import { esTactil, useAngosto } from "../angosto";
import { latir } from "../barra/latido";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { colaDeSubidas, conHoja, elegirConSistema, imagenesDelPortapapeles, SELECTORES, type Fallo, type Selector, type Subida } from "./adjuntar-logica";
import { ErrorAdjunto } from "./adjuntos";
import { marcarAdjuntando } from "./hoja-celular-logica";
import { HojaCelular } from "./HojaCelular";
import { ARCHIVO_MAX } from "../../electron/imagenes";
import { mensaje } from "../puente";
import { VerFotos } from "./VerArchivo";
import "./adjuntar-celular.css";

/** Lo que se prepara o falló, por caja: vive fuera de la vista, como los adjuntos (cambiar de chat no lo pierde). */
export const subidas = colaDeSubidas();

export const useSubidas = (clave: string): readonly Subida[] => useSyncExternalStore(subidas.escuchar, () => subidas.leer(clave));

export const useCelular = (): boolean => conHoja(useAngosto(), esTactil());

/** Por qué no se pudo adjuntar, para la caja y el editor. */
export const explicarAdjunto = (e: unknown): Fallo =>
  !(e instanceof ErrorAdjunto)
    ? { motivo: mensaje(e), reintentable: true }
    : e.heic
      ? { motivo: t("adjunto.heic"), reintentable: false }
      : e.grande
        ? { motivo: t("adjunto.grande", { v: e.grande, n: ARCHIVO_MAX / 1024 / 1024 }), reintentable: false }
        : { motivo: t("adjunto.leer"), reintentable: true };

/**
 * El clip: `abrir` va en su `onClick` y `piezas` (los `<input>` y la hoja) se dibuja en cualquier lado de la caja. El selector del sistema se abre
 * en el mismo toque que elige la opción; la hoja se cierra ahí, así queda cerrada tanto si se elige como si se cancela.
 */
export function useAdjuntar({ alElegir, alAbrir }: { alElegir: (fs: File[]) => void; /** Antes de subir la hoja: para bajar la que hubiera. */ alAbrir?: () => void }) {
  useIdioma();
  const celular = useCelular();
  const [abierta, setAbierta] = useState(false);
  const [pegables, setPegables] = useState<File[]>([]);
  const vez = useRef(0);
  const entradas = useRef<Partial<Record<Selector, HTMLInputElement | null>>>({});
  const elegir = useRef(alElegir);
  elegir.current = alElegir;

  useEffect(() => {
    if (abierta && celular) return marcarAdjuntando();
  }, [abierta, celular]);

  const abrir = () => {
    if (!celular) return entradas.current.escritorio?.click();
    alAbrir?.();
    setPegables([]);
    setAbierta(true);
    const esta = ++vez.current;
    void imagenesDelPortapapeles(navigator).then((fs) => esta === vez.current && setPegables(fs));
  };
  const opcion = (cual: "fotos" | "camara" | "archivos") => {
    const input = () => entradas.current[cual]?.click();
    const directo = cual === "archivos" ? elegirConSistema(window) : null;
    if (directo) void directo.then((fs) => fs.length && elegir.current(fs), input);
    else input();
    setAbierta(false);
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

  const piezas = !celular ? (
    entrada("escritorio")
  ) : (
    <>
      {/* Afuera de la conversación: con la hoja abierta lo de atrás queda inerte, y el `<input>` tiene que responder. */}
      {createPortal(<>{(["fotos", "camara", "archivos"] as const).map(entrada)}</>, document.body)}
      <HojaCelular
        abierta={abierta}
        clave="adjuntar"
        nombre={t("adjuntar.titulo")}
        alCerrar={() => setAbierta(false)}
        seSuelta
        cabecera={<p className="hoja-cab-t">{t("adjuntar.titulo")}</p>}
      >
        <div className="adj-hoja">
          <div className="adj-ops">
            {(
              [
                ["fotos", Images, t("adjuntar.fotos"), t("adjuntar.fotosD")],
                ["camara", Camera, t("adjuntar.camara"), t("adjuntar.camaraD")],
                ["archivos", Folder, t("adjuntar.archivos"), t("adjuntar.archivosD")],
              ] as const
            ).map(([cual, Icono, nombre, detalle]) => (
              <button key={cual} type="button" className="adj-op" data-op={cual} onClick={() => opcion(cual)}>
                <Icono size={30} strokeWidth={1.75} aria-hidden="true" />
                <b>{nombre}</b>
                <small>{detalle}</small>
              </button>
            ))}
          </div>
          {pegables.length ? (
            <button
              type="button"
              className="adj-pegar"
              data-op="pegar"
              onClick={() => {
                setAbierta(false);
                elegir.current(pegables);
              }}
            >
              <ClipboardPaste size={22} strokeWidth={1.9} aria-hidden="true" />
              {t("adjuntar.pegar")}
            </button>
          ) : null}
        </div>
      </HojaCelular>
    </>
  );

  return { celular, abrir, piezas };
}

/** Algo que ya está en la caja. `vista`: la URL de la imagen; `null`: un archivo. */
export type Ficha = { id: number; nombre: string; vista: string | null };

/** La tira del celular: lo que está en la caja, lo que se prepara y lo que falló. Se desliza de costado: la caja no crece a lo ancho. */
export const TiraAdjuntos = memo(function TiraAdjuntos({ clave, fichas, alQuitar }: { clave: string; fichas: readonly Ficha[]; alQuitar: (id: number) => void }) {
  useIdioma();
  const pendientes = useSubidas(clave);
  const [grande, setGrande] = useState<{ src: string; desde: HTMLElement } | null>(null);
  const cerrar = useCallback(() => setGrande(null), []);
  const gira = pendientes.some((x) => x.estado === "preparando");
  useEffect(() => {
    if (gira) latir();
  }, [gira]);
  if (!fichas.length && !pendientes.length) return null;
  const imagen = (vista: string) => (
    <button type="button" className="adj-ver" data-foto="" aria-label={t("adjunto.ver")} onMouseDown={(e) => e.preventDefault()} onClick={(e) => setGrande({ src: vista, desde: e.currentTarget })}>
      <img src={vista} alt="" decoding="async" />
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
    <div className="adj-caja">
      <div className="adj-tira" role="list" data-galeria="aparte" aria-label={t("adjuntar.tira")}>
        {fichas.map((a) => (
          <div key={a.id} role="listitem" className="adj-ficha">
            {a.vista ? imagen(a.vista) : documento(a.nombre)}
            {equis(a.nombre, () => alQuitar(a.id))}
          </div>
        ))}
        {pendientes.map((a) => (
          <div key={"s" + a.id} role="listitem" className="adj-ficha" data-estado={a.estado}>
            {a.vista ? imagen(a.vista) : documento(a.nombre)}
            {a.estado === "preparando" ? (
              <span className="adj-espera" role="status">
                {/* Gira con latido.ts, en escalones: una animación CSS sin fin compone la ventana en cada cuadro. */}
                <i className="gira-arco" aria-hidden="true" />
                {t(a.esImagen ? "adjuntar.preparando" : "adjuntar.subiendo")}
              </span>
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
