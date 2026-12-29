// El botón de dictar de la caja del líder: al lado de Mandar. Apretás y graba, sin tope de tiempo; apretás de nuevo y termina.
// El texto se AGREGA al borrador de la caja de donde se empezó, de a partes mientras se graba, y no se manda solo. Acá está sólo
// lo que se ve: la grabación y lo pendiente viven por chat en dictado-chat.ts, así cambiar de chat no pierde nada.
// Por http (el celular en la tailnet) el navegador no deja usar el micrófono: el botón se ve apagado y dice por qué.
import { LoaderCircle, Mic, RotateCcw, Square, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAngosto } from "../angosto";
import { latir } from "../barra/latido";
import { t as tr } from "../i18n";
import { MODO } from "../modo";
import { marcarGrabando } from "./hoja-celular-logica";
import { reloj, soporte } from "./dictado";
import { descartar, type Fase, faseDe, grabar, montar, parar, reintentar, segundosDe } from "./dictado-chat";

type Props = {
  /** La caja (borrador) a la que va lo dictado: la de donde se empezó a grabar. */
  clave: string;
  /** Un aviso que es un error (rojo) o nada. */
  alError: (m: string | null) => void;
  /** Un aviso que no es un error. */
  alNota: (m: string | null) => void;
  /** «Transcribiendo…» y «muy corto». Con `enCaja`, por acá sólo llega «muy corto» (lo otro lo cuenta `DictadoEnCaja`). */
  alAviso?: (m: string | null) => void;
  /** Cuando `DictadoEnCaja` muestra el estado adentro del texto, el micrófono queda apagado y sin aro giratorio al transcribir. */
  enCaja?: boolean;
  /** Ya está el texto en la caja de `clave`. */
  alListo: (clave: string) => void;
};

export function Dictar({ clave, alError, alNota, alAviso = alNota, enCaja = false, alListo }: Props) {
  // Las capturas (`lider-dictado`) fuerzan un estado: no hay micrófono ni Handy en una ventana de prueba.
  const forzada = MODO.captura === "lider-dictado" ? (MODO.variante ?? "libre") : null;
  const sop = forzada ? (forzada === "inseguro" ? "inseguro" : "si") : soporte();
  const faseForzada: Fase | null =
    forzada === "grabando" || forzada === "transcribiendo" || forzada === "error"
      ? forzada
      : forzada === "transcribiendo-largo"
        ? "transcribiendo"
        : null;
  const [fase, setFase] = useState<Fase>(faseForzada ?? faseDe(clave));
  const [seg, setSeg] = useState(forzada === "grabando" ? 47 : 0);
  const avisos = useRef({ alError, alNota, alAviso, alListo });
  avisos.current = { alError, alNota, alAviso, alListo };

  useEffect(() => {
    if (forzada) return;
    return montar(clave, {
      pintar: () => {
        setFase(faseDe(clave));
        setSeg(Math.floor(segundosDe(clave)));
      },
      error: (m) => avisos.current.alError(m),
      nota: (m) => avisos.current.alNota(m),
      aviso: (m) => {
        // En la caja, «Transcribiendo…» ya lo cuenta `DictadoEnCaja`: sólo pasa lo demás («Muy corta…»).
        avisos.current.alAviso(enCaja && m === tr("dictado.transcribiendo") ? null : m);
      },
      listo: () => avisos.current.alListo(clave),
    });
  }, [clave]);

  // Las capturas de «transcribiendo» muestran el aviso sólo cuando no hay `DictadoEnCaja`.
  useEffect(() => {
    if (!enCaja && (forzada === "transcribiendo" || forzada === "transcribiendo-largo")) alAviso(tr("dictado.transcribiendo"));
  }, []);

  useEffect(() => {
    if (forzada !== "error") return;
    alError(tr("dictado.error", { motivo: tr("main.dictadoFalla", { motivo: "handy exited with code 1" }) }));
  }, []);

  // El contador: sólo mientras graba.
  useEffect(() => {
    if (fase !== "grabando" || forzada) return;
    const id = setInterval(() => setSeg(Math.floor(segundosDe(clave))), 250);
    return () => clearInterval(id);
  }, [fase]);

  // Con el micrófono abierto, la hoja de una pregunta deja la caja a la vista (HojaCelular.tsx).
  const angosto = useAngosto();
  useEffect(() => (fase === "pidiendo" || fase === "grabando" ? marcarGrabando() : undefined), [fase]);

  // Sin `enCaja`, el punto que late y el aro los mueve latido.ts (nada de animaciones CSS infinitas).
  useEffect(() => {
    if (!enCaja && (fase === "grabando" || fase === "transcribiendo")) latir();
  }, [fase, enCaja]);

  const clic = () => {
    if (forzada) return;
    if (sop !== "si") return alNota(tr(sop === "inseguro" ? "dictado.inseguro" : "dictado.sinSoporte"));
    if (fase === "libre") {
      alError(null);
      alNota(null);
      alAviso(null);
      void grabar(clave);
    } else if (fase === "grabando") void parar(clave);
    else if (fase === "error") void reintentar(clave);
  };

  const apagado = sop !== "si" || fase === "pidiendo" || fase === "transcribiendo";
  const tip =
    sop === "inseguro" ? tr("dictado.inseguro") : sop === "sin" ? tr("dictado.sinSoporte") : fase === "grabando" ? tr("dictado.parar") : fase === "error" ? tr("dictado.reintentarTip") : tr("dictado.dictar");
  const nombre = fase === "grabando" ? `${tr("dictado.parar")} (${reloj(seg)})` : fase === "transcribiendo" ? tr("dictado.transcribiendo") : fase === "error" ? tr("dictado.reintentar") : tr("dictado.dictar");

  return (
    <div className="dic" data-fase={fase} data-sop={sop === "si" ? undefined : sop}>
      {fase === "error" || (fase === "grabando" && angosto) ? (
        <button type="button" className="clip" aria-label={tr("dictado.descartar")} data-tip={tr("dictado.descartar")} onMouseDown={(e) => e.preventDefault()} onClick={() => descartar(clave)}>
          <X size={13} strokeWidth={2} />
        </button>
      ) : null}
      <button
        type="button"
        className="dic-b"
        data-fase={fase}
        data-en-caja={enCaja ? "" : undefined}
        aria-label={nombre}
        aria-disabled={apagado || undefined}
        aria-busy={fase === "pidiendo" || fase === "transcribiendo" || undefined}
        data-tip={tip}
        onMouseDown={(e) => e.preventDefault()}
        // Apagado por falta de contexto seguro: tocarlo explica el motivo (en el celular no hay hover).
        onClick={() => (sop !== "si" || !apagado) && clic()}
      >
        {fase === "grabando" ? (
          <>
            {/* En la caja ya escucha el logo del modelo: el punto queda quieto (latiendo eran 24 recálculos de estilo por segundo más). */}
            <span className={enCaja ? "dic-punto" : "dic-punto late"} aria-hidden />
            <span className="dic-t" aria-hidden>
              {reloj(seg)}
            </span>
            <Square size={11} strokeWidth={0} fill="currentColor" aria-hidden />
          </>
        ) : fase === "transcribiendo" ? (
          enCaja ? (
            <Mic size={14} strokeWidth={2} aria-hidden />
          ) : (
            <>
              <LoaderCircle className="gira" size={13} strokeWidth={2.2} aria-hidden />
              <span className="dic-t">{tr("dictado.transcribiendo")}</span>
            </>
          )
        ) : fase === "error" ? (
          <>
            <RotateCcw size={13} strokeWidth={2} aria-hidden />
            <span className="dic-t">{tr("dictado.reintentar")}</span>
          </>
        ) : (
          <Mic size={14} strokeWidth={2} aria-hidden />
        )}
      </button>
    </div>
  );
}
