// "Te espera" en la ventana (electron/espera.ts lo decide; acá se muestra y se avisa): el número en el título y en la bandeja,
// la notificación de escritorio (una por líder y por turno, sólo con la ventana sin el foco) y apagar el estado cuando el usuario
// ya tiene esa conversación a la vista. Sin timers: se mueve sólo cuando llega la lista de líderes o cambia el foco.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { SID_REPASO } from "../aviso-repaso";
import { suscribirAvisos, terminadosSinVer } from "../avisos-worker";
import type { EsperaLider, Lider } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { esperan, necesitan, porAvisar, avisarEspera } from "../espera";
import { t } from "../i18n";
import { maquinasAhora, otraMaquina } from "../maquinas";
import { pedirItem } from "../paneles/tablero-abrir";
import { AYUDA_ESPERA } from "./Espera";

const TITULO = typeof document === "undefined" ? "trama" : document.title || "trama";

/** El texto del tooltip de la bandeja y del título: "2 chats te necesitan". */
export const textoEspera = (n: number) => (n === 0 ? "" : n === 1 ? t("espera.uno") : t("espera.varios", { n }));

/** Lo que dice la bandeja: los chats que te necesitan y, aparte, los que terminaron y los workers que terminaron bien mientras no se miraba ("el punto"). */
export const textoBandeja = (necesitan: number, listos: number, terminados: number) =>
  [textoEspera(necesitan), listos > 0 ? t(listos === 1 ? "espera.listo1" : "espera.listosN", { n: listos }) : "", terminados > 0 ? t(terminados === 1 ? "avisoW.terminado1" : "avisoW.terminados", { n: terminados }) : ""].filter(Boolean).join(" · ");

/** Lo que dice la notificación; si el chat corre en otra máquina, también en cuál. */
export const cuerpoEspera = (motivo: EsperaLider["motivo"], otra: string | undefined) => {
  const que = t(AYUDA_ESPERA[motivo]);
  return otra ? t("espera.enMaquina", { maquina: otra, que }) : que;
};

const enfocada = () => typeof document !== "undefined" && document.hasFocus();

/**
 * `lideres`: la lista que se ve; `sid`: la conversación abierta (o null). El usuario "la tiene a la vista" si está abierta y la
 * ventana tiene el foco: ahí el líder deja de esperar (`fuente.liderVisto`) y no se avisa.
 */
export function useEspera(lideres: readonly Lider[], sid: string | null) {
  const ya = useRef(new Map<string, number>());
  const primera = useRef(true);
  const idioma = t("espera.uno");
  const terminados = useSyncExternalStore(suscribirAvisos, terminadosSinVer);

  // Título, bandeja y notificación, con cada lista nueva.
  useEffect(() => {
    const quienes = esperan(lideres);
    const n = quienes.length;
    const hay = n + terminados;
    if (typeof document !== "undefined") document.title = hay > 0 ? `(${hay}) ${TITULO}` : TITULO;
    void fuente.esperaEstado({ n: hay, texto: textoBandeja(necesitan(quienes).length, n - necesitan(quienes).length, terminados) });
    for (const l of porAvisar(lideres, ya.current, { avisar: avisarEspera(), enfocada: enfocada(), primera: primera.current })) {
      const nombre = l.nombre || t("lider.sesionJefe");
      fuente.esperaNotificar({ sid: l.id, titulo: nombre, cuerpo: cuerpoEspera(l.espera!.motivo, otraMaquina(maquinasAhora(), l.maquina)?.nombre) });
    }
    if (lideres.length > 0) primera.current = false;
  }, [lideres, idioma, terminados]);

  // El usuario mira esa conversación: deja de esperar.
  useEffect(() => {
    if (!sid) return;
    const visto = () => {
      if (enfocada() && lideres.some((l) => l.id === sid && l.espera)) fuente.liderVisto(sid);
    };
    visto();
    window.addEventListener("focus", visto);
    return () => window.removeEventListener("focus", visto);
  }, [sid, lideres]);
}

/** Lo que pasa al tocar la notificación: lo conecta la barra con su `abrirLider`. */
export function useAlAbrirEspera(abrir: (sid: string) => void) {
  // El aviso de ideas para repasar usa la misma notificación, pero abre el tablero.
  useEffect(() => fuente.alAbrirEspera((sid) => (sid === SID_REPASO ? pedirItem({ pestana: "repasar" }) : abrir(sid))), [abrir]);
}
