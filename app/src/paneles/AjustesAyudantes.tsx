// Ajustes > Modelos > «Cómo trabajan los ayudantes»: tres interruptores que lee `pa` (seguir solo, avisar encargos repetidos y que otro
// revise lo delicado). Trabaja sobre el borrador de Ajustes > Modelos: nada se escribe hasta Guardar. La explicación va a la vista (lo que
// gasta plan no puede quedar detrás de un globo) y también se cambia desde el celular (electron/modelos-celular.ts).
import { t, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { Interruptor } from "../ui/componentes";
import { AYUDANTES, type AjusteAyudantes } from "../../electron/modelos-tipos";
import { ponerAyudantes, type Borrador } from "./modelos-borrador";

const TEXTO: Record<AjusteAyudantes, { nombre: ClaveSola; que: ClaveSola }> = {
  seguir_solo: { nombre: "ajustes.ayuSeguir", que: "ajustes.ayuSeguirQue" },
  avisar_repetidos: { nombre: "ajustes.ayuRepetidos", que: "ajustes.ayuRepetidosQue" },
  revisar_entre_si: { nombre: "ajustes.ayuRevisar", que: "ajustes.ayuRevisarQue" },
};

export function AjustesAyudantes({ b, cambiar }: { b: Borrador; cambiar: (b: Borrador) => void }) {
  useIdioma();
  return (
    <section className="pn-sec mdl-ayu" aria-labelledby="mdl-ayu-t">
      <div className="mdl-cab">
        <span className="mdl-cab-t" id="mdl-ayu-t">
          {t("ajustes.ayuTitulo")}
        </span>
      </div>
      {AYUDANTES.map((k) => {
        const { nombre, que } = TEXTO[k];
        return (
          <div className="pn-dato" data-opc={nombre} key={k}>
            <div className="pn-dato-id">
              <div className="pn-dato-txt">
                <div className="pn-nom">{t(nombre)}</div>
                <div className="pn-que">{t(que)}</div>
              </div>
            </div>
            <div className="pn-val">
              <Interruptor activo={b.ayudantes[k]} alCambiar={(v) => cambiar(ponerAyudantes(b, k, v))} aria-label={t(nombre)} />
            </div>
          </div>
        );
      })}
    </section>
  );
}
