// El reloj del aviso semanal de ideas para repasar (src/aviso-repaso.ts decide si toca): mira al rato de abrir y cada hora, sólo en la ventana.
import { useEffect } from "react";
import { SID_REPASO, avisarRepaso, crearAvisoRepaso, ultimoAviso } from "../aviso-repaso";
import { fuente } from "../datos/fuente";
import { fuenteTablero } from "../datos/fuenteTablero";
import { repaso } from "../datos/repaso-vivo";
import { paraRepasar } from "../datos/tablero-repaso";
import { t } from "../i18n";
import { MODO } from "../modo";
import { esVentana } from "../puente";

const AL_ABRIR_MS = 60_000;
const CADA_MS = 3_600_000;

export function useAvisoRepaso() {
  useEffect(() => {
    if (MODO.fixtures || !esVentana()) return;
    const mirar = crearAvisoRepaso({
      prendido: avisarRepaso,
      ultimo: ultimoAviso,
      contar: async () => paraRepasar(await fuenteTablero.leer(), Date.now(), repaso.estado()).length,
      notificar: (n) => fuente.esperaNotificar({ sid: SID_REPASO, titulo: t("rp.avisoT", { n }), cuerpo: t("rp.avisoC") }),
    });
    const primera = setTimeout(() => void mirar(), AL_ABRIR_MS);
    const reloj = setInterval(() => void mirar(), CADA_MS);
    return () => {
      clearTimeout(primera);
      clearInterval(reloj);
    };
  }, []);
}
