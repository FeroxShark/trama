// La pastilla de la actualización lista, junto a «Trama» (AvisosRiel.tsx): «Actualizar» reinicia. Trama no se reinicia sola: sale
// cuando el usuario la toca. Si un reinicio cortaría algo (un líder respondiendo o esperando a sus workers, una integración) la
// pastilla dice «En espera» y su globito a quién espera, por su nombre; Cancelar deja de esperar. Si lo que espera lleva 20 min sin
// un evento, además ofrece "Reiniciar igual". Lo decide el main (electron/relanzar.ts); es el mismo en la ventana y en el celular.
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { fuente } from "../datos/fuente";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { useReinicio } from "../reinicio";
import { soloCierra } from "../toque-afuera";

/** Lo que espera, en palabras: "Espera a que termine ana-ab". Sin nombres (no se sabe quién) vale la cuenta de tareas. */
function esperaDe(r: { tareas: number; espera: string[]; integrando: boolean }): string {
  const [a, b] = r.espera;
  if (r.espera.length === 1) return t("reinicio.espera.uno", { a });
  if (r.espera.length === 2) return t("reinicio.espera.dos", { a, b });
  if (r.espera.length > 2) return t("reinicio.espera.varios", { a, b, n: r.espera.length - 2 });
  if (r.integrando) return t("reinicio.espera.integracion");
  return r.tareas === 1 ? t("reinicio.espera1") : t("reinicio.esperaN", { n: r.tareas });
}

export const Reinicio = memo(function Reinicio() {
  useIdioma();
  const r = useReinicio();
  const espera = r.hay && r.pedido && !r.saliendo;
  const colgado = espera && r.colgado;
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const globo = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  // Al empezar a esperar, y si se cuelga, el globito se abre solo: hay que saber a qué espera.
  useEffect(() => setAbierto(espera), [espera, colgado]);
  const alCerrar = useCallback(() => setAbierto(false), []);
  useFoco(globo, { activo: abierto && espera, alCerrar, devolver: () => boton.current, atrapar: false, enfocar: false });
  useEffect(() => {
    if (!abierto) return;
    const afuera = (e: PointerEvent) => {
      if (caja.current?.contains(e.target as Node)) return;
      soloCierra(e);
      setAbierto(false);
    };
    addEventListener("pointerdown", afuera, true);
    return () => removeEventListener("pointerdown", afuera, true);
  }, [abierto]);
  if (!r.hay) return null;

  if (r.saliendo)
    return (
      <div className="avc rei">
        <span className="rei-p" role="status">
          {t("riel.av.reiniciando")}
        </span>
      </div>
    );
  if (!r.pedido)
    return (
      <div className="avc rei" role="status">
        <button
          type="button"
          className="rei-p"
          aria-label={`${t("riel.av.actualizar")}: ${t("reinicio.hay")}`}
          data-tip={`${t("reinicio.hay")}. ${t("reinicio.tip")}`}
          onClick={() => fuente.pedirReinicio()}
        >
          <span className="ra-corta">{t("riel.av.actualizar")}</span>
          <span className="ra-larga">{`${t("reinicio.hay")}: ${t("reinicio.boton")}`}</span>
        </button>
      </div>
    );
  return (
    <div className="avc rei" ref={caja} data-espera="" data-colgado={colgado ? "" : undefined}>
      <button
        ref={boton}
        type="button"
        className="rei-p"
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={`${t("riel.av.espera")}: ${esperaDe(r)}`}
        data-tip={abierto ? undefined : esperaDe(r)}
        onClick={() => setAbierto((x) => !x)}
      >
        <Clock size={11} strokeWidth={2.4} aria-hidden="true" />
        {t("riel.av.espera")}
      </button>
      {abierto ? (
        <div ref={globo} className="avc-g" role="dialog" aria-label={t("reinicio.hay")} tabIndex={-1}>
          <div className="avc-t">{t("reinicio.hay")}</div>
          <div className="avc-n" role="status">
            {esperaDe(r)}
            {colgado ? `. ${t("reinicio.colgado")}` : ""}
          </div>
          <div className="avc-a">
            {colgado ? (
              <button type="button" className="avc-u" data-tip={t("reinicio.igualTip")} onClick={() => fuente.pedirReinicio(true)}>
                {t("reinicio.igual")}
              </button>
            ) : null}
            <button type="button" onClick={() => fuente.cancelarReinicio()}>
              {t("reinicio.cancelar")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
});
