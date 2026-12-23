// La espera de Actualizar en la computadora: a quién espera y, desde el principio, «Reiniciar igual» (`actualizarTrama("ya")`) con lo
// que corta dicho al lado del botón. Sin estado propio: la prueba tests/tejido.test.ts la llama directo.
import { t } from "../i18n";

/** A quién se espera, en una frase. Sin nombres (workers sueltos o una integración) vale la cuenta. */
export function textoEspera(espera: readonly string[], que: string, preparando: boolean): string {
  const [a, b] = espera;
  if (espera.length === 1) return t("tj.esperaUno", { a });
  if (espera.length === 2) return t("tj.esperaDos", { a, b });
  if (espera.length > 2) return t("tj.esperaVarios", { a, b, n: espera.length - 2 });
  return preparando ? t("tj.esperaPreparando") : t("trama.esperando", { que: que || "…" });
}

export function EsperaTrama({ espera, que, preparando, alCancelar, alIgual }: { espera: readonly string[]; que: string; preparando: boolean; alCancelar: () => void; alIgual: () => void }) {
  return (
    <>
      <div className="avc-n" role="status">
        {textoEspera(espera, que, preparando)}
      </div>
      <div className="avc-n tj-corta" id="tj-corta">
        {que ? t("tj.cortaQue", { que }) : t("tj.corta")}
      </div>
      <div className="avc-a">
        <button type="button" className="avc-u" onClick={alCancelar}>
          {t("trama.cancelarEspera")}
        </button>
        <button type="button" className="avc-l" aria-describedby="tj-corta" onClick={alIgual}>
          {t("reinicio.igual")}
        </button>
      </div>
    </>
  );
}
