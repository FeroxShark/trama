// El reloj del aviso del archivo señuelo (src/aviso-senuelo.ts): mira los eventos de salud cada medio minuto, sólo en la ventana.
import { useEffect } from "react";
import { crearAvisoSenuelo } from "../aviso-senuelo";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { MODO } from "../modo";
import { esVentana } from "../puente";

const CADA_MS = 30_000;

export function useAvisoSenuelo() {
  useEffect(() => {
    if (MODO.fixtures || !esVentana()) return;
    const mirar = crearAvisoSenuelo({
      leer: () => fuente.saludEventos(1),
      almacen: localStorage,
      notificar: (e) =>
        fuente.esperaNotificar({
          sid: e.abrir || e.sid || "senuelo",
          titulo: t("se.avisoT"),
          cuerpo: t(e.worker ? "se.avisoWorker" : "se.avisoLider", { proyecto: e.proyecto || "?", sesion: (e.worker ? e.corrida || e.sid : e.sid).slice(0, 40) || "?" }),
        }),
    });
    void mirar();
    const reloj = setInterval(() => void mirar(), CADA_MS);
    return () => clearInterval(reloj);
  }, []);
}
