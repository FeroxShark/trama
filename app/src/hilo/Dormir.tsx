// «Me voy a dormir»: en el lugar de la tarjeta «Cómo va», hasta qué hora no va a estar la persona y qué puede decidir solo el líder. Al confirmar
// se guarda en el líder (electron/ausencia.ts) y le sale un mensaje común, que se puede leer en el chat. Mientras tanto queda una tira con la
// hora de vuelta; el resumen de la vuelta lo muestra EstadoChat.tsx.
import { memo, useId, useState } from "react";
import { Moon, Sunrise, X } from "lucide-react";
import { PERMISOS_AUSENCIA, PERMISOS_DE_SIEMPRE, AUSENCIA_MAX_S, proximaHora, vueltaPropuesta, type PermisoAusencia } from "../../electron/ausencia";
import type { Lider } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { abrirDormir, abrirEstado, cerrarEstado, useEstadoAbierto } from "./estado-chat-abierto";
import { AUSENCIA_MS, cuandoVuelve, mensajeDormir } from "./estado-chat-logica";

const ATAJOS = [8, 10, 12] as const;
const ahoraS = () => Math.floor(Date.now() / 1000);
/** Epoch s ↔ lo que entiende un campo `datetime-local` (hora local, sin zona). */
const aCampo = (s: number) => {
  const d = new Date(s * 1000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const deCampo = (v: string) => Math.floor(new Date(v).getTime() / 1000);
const alaCaja = () => document.querySelector<HTMLElement>(".caja-zona textarea")?.focus({ preventScroll: true });

export function FormDormir({ l, alAvisar }: { l: Lider; alAvisar?: (texto: string) => Promise<unknown> }) {
  useIdioma();
  const id = useId();
  const [campo, setCampo] = useState(() => aCampo(vueltaPropuesta(ahoraS())));
  const [puede, setPuede] = useState<readonly PermisoAusencia[]>(PERMISOS_DE_SIEMPRE);
  const [error, setError] = useState<string | null>(null);
  const [yendo, setYendo] = useState(false);
  const cerrar = () => (cerrarEstado(l.id), alaCaja());
  const avisar = () => {
    const hasta = deCampo(campo);
    const ahora = ahoraS();
    if (!(hasta > ahora) || hasta - ahora > AUSENCIA_MAX_S) return setError(t("dormir.horaMal"));
    setYendo(true);
    const mal = (e: unknown) => {
      setYendo(false);
      setError(e instanceof Error ? e.message : String(e));
    };
    fuente.liderAusencia(l.id, { hasta, puede: [...puede] }).then(
      () =>
        Promise.resolve(alAvisar?.(mensajeDormir(hasta, puede, ahora))).then(cerrar, (e: unknown) => {
          // El líder no se enteró: no queda anotado que la persona no está.
          void fuente.liderAusencia(l.id, null).catch(() => {});
          mal(e);
        }),
      mal,
    );
  };
  return (
    <section
      className="ech dor"
      data-dormir
      aria-labelledby={`${id}-t`}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        cerrar();
      }}
    >
      <header className="ech-cab">
        <Moon size={15} strokeWidth={2} aria-hidden="true" />
        <b id={`${id}-t`}>{t("dormir.titulo")}</b>
        <button type="button" className="ech-x" aria-label={t("dormir.cerrar")} data-tip={t("dormir.cerrar")} onClick={cerrar}>
          <X size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      <div className="dor-cuerpo">
        <div className="dor-hora">
          <label htmlFor={`${id}-h`}>{t("dormir.vuelvo")}</label>
          <input id={`${id}-h`} type="datetime-local" className="dor-campo" value={campo} min={aCampo(ahoraS())} onChange={(e) => (setCampo(e.target.value), setError(null))} />
          <span className="dor-atajos" role="group" aria-label={t("dormir.atajos")}>
            {ATAJOS.map((h) => {
              const v = aCampo(proximaHora(h, ahoraS()));
              return (
                <button key={h} type="button" className="dor-atajo" aria-pressed={campo === v} onClick={() => (setCampo(v), setError(null))}>
                  {`${String(h).padStart(2, "0")}:00`}
                </button>
              );
            })}
          </span>
        </div>
        <fieldset className="dor-puede">
          <legend>{t("dormir.puede")}</legend>
          {PERMISOS_AUSENCIA.map((p) => (
            <label key={p}>
              <input type="checkbox" checked={puede.includes(p)} onChange={(e) => setPuede(e.target.checked ? [...puede, p] : puede.filter((x) => x !== p))} />
              {t(`dormir.p.${p}`)}
            </label>
          ))}
        </fieldset>
      </div>
      {error ? <p className="dor-error" role="alert">{error}</p> : null}
      <footer className="dor-pie">
        <span>{t("dormir.nota")}</span>
        <button type="button" className="btn2" data-dormir-si disabled={yendo || !campo} onClick={avisar}>
          <Moon size={13} strokeWidth={2} aria-hidden="true" />
          {t("dormir.avisar")}
        </button>
      </footer>
    </section>
  );
}

/** Mientras no está: hasta cuándo, y volver con un toque (con lo que pasó, si ya pasó un rato). */
export const TiraAusente = memo(function TiraAusente({ l }: { l: Lider }) {
  useIdioma();
  const a = l.ausencia;
  if (!a) return null;
  const volver = () => {
    if (ahoraS() - a.desde >= AUSENCIA_MS / 1000) abrirEstado(l.id, { sola: true, ausente: a.desde, noche: true });
    void fuente.liderAusencia(l.id, null).catch(() => {});
  };
  return (
    <div className="ech dor-tira" role="status">
      <Moon size={14} strokeWidth={2} aria-hidden="true" />
      <span>{t("dormir.hasta", { cuando: cuandoVuelve(a.hasta, ahoraS()) })}</span>
      <button type="button" className="btn2" data-dormir-volvi onClick={volver}>
        <Sunrise size={13} strokeWidth={2} aria-hidden="true" />
        {t("dormir.volvi")}
      </button>
    </div>
  );
});

/** La luna de la cabecera; en el celular es un renglón del «⋯» (MasCabecera.tsx). */
export function BotonDormir({ sid }: { sid: string }) {
  useIdioma();
  const abierta = useEstadoAbierto(sid);
  return (
    <button type="button" className="flujo-toggle" data-boton-dormir aria-pressed={!!abierta?.dormir} aria-label={t("dormir.titulo")} data-tip={t("dormir.tip")} onClick={() => (abierta?.dormir ? cerrarEstado(sid) : abrirDormir(sid))}>
      <Moon size={13} strokeWidth={1.9} aria-hidden />
    </button>
  );
}
