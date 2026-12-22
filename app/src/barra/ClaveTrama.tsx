// Actualizar Trama desde el celular: la confirmación con la contraseña de la PC, adentro del globito del aviso (AvisoClaude.tsx). La
// comprueba el motor en el mismo pedido que instala (electron/clave-pc.ts); acá sólo se escribe. Vive en el campo (sin estado de React) y
// se borra al mandarla, al cancelar, al irse y a los `VENCE_MS` sin tocar nada: nunca pasa a un store, a localStorage ni a la consola.
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Lock, TriangleAlert } from "lucide-react";
import { t } from "../i18n";
import { MODO } from "../modo";
import "./clave-trama.css";

/** Cuánto espera el campo sin que nadie escriba antes de cancelarse solo. */
const VENCE_MS = 2 * 60_000;

export function ClaveTrama({ error, comprobando, alConfirmar, alCancelar }: { error: string | null; comprobando: boolean; alConfirmar: (clave: string) => void; alCancelar: () => void }) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [hay, setHay] = useState(false);
  const vence = useRef(0);
  const cancelar = useRef(alCancelar);
  cancelar.current = alCancelar;

  const vaciar = useCallback(() => {
    if (campo.current) campo.current.value = "";
    setHay(false);
  }, []);
  const tocar = useCallback(() => {
    window.clearTimeout(vence.current);
    if (!MODO.quieto) vence.current = window.setTimeout(() => cancelar.current(), VENCE_MS);
  }, []);
  useEffect(() => {
    const el = campo.current;
    tocar();
    return () => {
      window.clearTimeout(vence.current);
      if (el) el.value = "";
    };
  }, [tocar]);
  // Al aparecer y después de una mala, el foco va al campo: es lo único que hay para hacer.
  useEffect(() => {
    if (!comprobando) campo.current?.focus({ preventScroll: true });
  }, [comprobando]);

  const mandar = (ev: FormEvent) => {
    ev.preventDefault();
    const clave = campo.current?.value ?? "";
    vaciar();
    tocar();
    if (clave && !comprobando) alConfirmar(clave);
  };

  return (
    <form className="avc-clave" onSubmit={mandar} autoComplete="off" data-clave-trama="">
      <p className="avc-n avc-clave-que">{t("trama.claveQue")}</p>
      <label htmlFor={id} className="avc-clave-et">
        <Lock size={13} strokeWidth={2} aria-hidden="true" />
        <span>{t("trama.clave")}</span>
      </label>
      <input
        ref={campo}
        id={id}
        className="pozo avc-clave-campo"
        type="password"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        enterKeyHint="go"
        disabled={comprobando}
        aria-invalid={error !== null || undefined}
        aria-describedby={error !== null ? `${id}-e` : undefined}
        onChange={(ev) => {
          setHay(ev.currentTarget.value.length > 0);
          tocar();
        }}
      />
      {error !== null ? (
        <div id={`${id}-e`} className="avc-clave-e" role="alert">
          <TriangleAlert size={14} strokeWidth={2.2} aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
      <div className="avc-a avc-clave-a">
        <button type="submit" className="avc-u" disabled={comprobando || !hay}>
          {t(comprobando ? "trama.claveComprobando" : "trama.claveConfirmar")}
        </button>
        <button
          type="button"
          className="avc-l"
          disabled={comprobando}
          onClick={() => {
            vaciar();
            alCancelar();
          }}
        >
          {t("trama.claveCancelar")}
        </button>
      </div>
    </form>
  );
}
