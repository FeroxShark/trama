// El modo de gasto de los workers (ahorrar / normal / gastar) y hasta cuándo vale: la misma tarjeta en el panel Cupo y en Ajustes > Plan y cupos.
// Se guarda al tocar, sin barra de Guardar (`plan.json`, electron/plan-dia.ts), en la PC y en el celular. Al vencer vuelve solo a normal.
import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { fuente, type EstadoPlanDia, type ModoPlanDia, type VencePlanDia } from "../datos/fuente";
import { sabido, useSabido } from "../datos/sabido";
import { t, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { mensaje } from "../puente";
import { cuandoFuturo } from "../tiempo";
import { Info } from "../ui/apoyo";
import { IcAviso, IcCerrar, IcOk, IcPerfilAgresivo, IcPerfilAhorro, IcPerfilEquilibrado } from "../ui/iconos";
import { diaDeVence, diaLocal, diaSiguiente, diaValido, formatearAusente, MARCHAS_PLAN_DIA, nombreDia } from "./panel-cupo-logica";
import "./panel-cupo.css";

const ICONOS_MARCHA = {
  ahorrar: IcPerfilAhorro,
  normal: IcPerfilEquilibrado,
  gastar: IcPerfilAgresivo,
} as const;

const CLAVES_MARCHA: Record<ModoPlanDia, { nombre: ClaveSola; que: ClaveSola }> = {
  ahorrar: { nombre: "pcupo.planDiaAhorrar", que: "pcupo.planDiaAhorrarQue" },
  normal: { nombre: "pcupo.planDiaNormal", que: "pcupo.planDiaNormalQue" },
  gastar: { nombre: "pcupo.planDiaGastar", que: "pcupo.planDiaGastarQue" },
};

type Tipo = "hoy" | "fecha" | "reinicio";
const CLAVES_VENCE: Record<Tipo, ClaveSola> = { hoy: "pcupo.venceHoy", fecha: "pcupo.venceFecha", reinicio: "pcupo.venceReinicio" };

/** El aviso (en `window`) con que las dos tarjetas de una misma ventana se cuentan que el modo cambió. */
const EVENTO_PLAN_DIA = "trama:plan-dia";
/** El reloj de una espera no pasa de 2^31 ms (unos 24 días). */
const ESPERA_MAX_MS = 2 ** 31 - 1;

/** Las flechas mueven el foco entre las opciones de un grupo. */
const flechas = (e: KeyboardEvent<HTMLDivElement>) => {
  const d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
  if (!d) return;
  const ops = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
  const i = ops.indexOf(document.activeElement as HTMLButtonElement);
  e.preventDefault();
  ops[(i + d + ops.length) % ops.length]?.focus();
};

/** Cuándo vuelve solo a normal, en una frase. */
function textoVence(p: EstadoPlanDia): string {
  if (!p.vence) return "";
  if (p.vence.tipo === "hoy") return t("pcupo.vuelveHoy");
  if (p.vence.tipo === "reinicio") return t("pcupo.vuelveReinicio", { cuando: cuandoFuturo(p.vence.en) });
  return t("pcupo.vuelveFecha", { dia: nombreDia(diaDeVence(p.vence.en)) });
}

export function TarjetaPlanDia({ enAjustes }: { enAjustes?: boolean }) {
  useIdioma();
  const id = useId();
  const [plan, setPlan] = useSabido<EstadoPlanDia>("plan-dia", { modo: "normal", vence: null, reinicio: null, tope: "", ausente: [] });
  const [cargado, setCargado] = useState(() => sabido("plan-dia") !== undefined);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Lo que se escribe en el campo de fecha mientras no es un día que valga; `null`: el que está puesto. */
  const [campo, setCampo] = useState<string | null>(null);
  const vivo = useRef(true);
  const ocupado = useRef(false);

  const leer = useCallback(() => {
    void fuente.planDia().then(
      (p) => {
        if (!vivo.current || ocupado.current) return;
        setPlan(p);
        setCargado(true);
        setError(null);
      },
      (x) => {
        if (!vivo.current || ocupado.current) return;
        setCargado(true);
        setError(t("pcupo.planDiaLeerFallo", { motivo: mensaje(x) }));
      },
    );
  }, []);

  useEffect(() => {
    vivo.current = true;
    leer();
    window.addEventListener("focus", leer);
    window.addEventListener(EVENTO_PLAN_DIA, leer);
    return () => {
      vivo.current = false;
      window.removeEventListener("focus", leer);
      window.removeEventListener(EVENTO_PLAN_DIA, leer);
    };
  }, [leer]);

  // Venció con la tarjeta a la vista: se relee y queda en normal.
  const fin = plan.vence?.en ?? null;
  useEffect(() => {
    if (fin === null) return;
    const r = setTimeout(leer, Math.min(ESPERA_MAX_MS, Math.max(0, fin * 1000 - Date.now()) + 1000));
    return () => clearTimeout(r);
  }, [fin, leer]);

  const guardar = async (modo: ModoPlanDia, hasta?: VencePlanDia) => {
    if (ocupado.current) return;
    const antes = plan;
    ocupado.current = true;
    setGuardando(true);
    setError(null);
    setPlan({ ...antes, modo, ...(modo === "normal" ? { vence: null } : {}) });
    try {
      const quedo = await fuente.fijarPlanDia(modo, hasta);
      if (vivo.current) {
        setPlan(quedo);
        setCampo(null);
        setCargado(true);
      }
    } catch (x) {
      if (vivo.current) {
        setPlan(antes);
        setError(t("pcupo.planDiaFallo", { motivo: mensaje(x) }));
      }
    } finally {
      ocupado.current = false;
      if (vivo.current) setGuardando(false);
      window.dispatchEvent(new Event(EVENTO_PLAN_DIA));
    }
  };

  const elegir = (nuevo: ModoPlanDia) => {
    if (cargado && nuevo === plan.modo && !error) return;
    void guardar(nuevo);
  };

  const hoy = diaLocal(new Date());
  const manana = diaSiguiente(hoy);
  const tipo = plan.vence?.tipo ?? null;
  const dia = plan.vence?.tipo === "fecha" ? diaDeVence(plan.vence.en) : "";
  // Sin saber cuándo vuelve el cupo no se ofrece esperar a que vuelva.
  const tipos: Tipo[] = plan.reinicio || tipo === "reinicio" ? ["hoy", "fecha", "reinicio"] : ["hoy", "fecha"];
  const hastaCuando = (x: Tipo) => {
    if (x === tipo && !error) return;
    void guardar(plan.modo, x === "fecha" ? manana : x);
  };
  const alEscribirDia = (v: string) => {
    if (!diaValido(v, hoy, plan.tope)) return setCampo(v);
    setCampo(null);
    if (v !== dia) void guardar(plan.modo, v);
  };
  const diaMal = campo !== null;

  const titulo = (
    <>
      {t("pcupo.planDiaTitulo")}
      {enAjustes ? <Info>{t("pcupo.planDiaQue")}</Info> : null}
    </>
  );
  const estado = guardando ? (
    <span className="pc-plan-estado" role="status">
      {t("pcupo.planDiaGuardando")}
    </span>
  ) : null;

  const cuerpo = (
    <>
      <div className="pc-marchas" role="radiogroup" aria-label={t("pcupo.planDiaTitulo")} onKeyDown={flechas}>
        {MARCHAS_PLAN_DIA.map((m) => {
          const Ic = ICONOS_MARCHA[m];
          const elegido = m === plan.modo;
          return (
            <button key={m} type="button" role="radio" aria-checked={elegido} className="pc-marcha" data-marcha={m} disabled={guardando && !elegido} onClick={() => elegir(m)}>
              <Ic size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>{t(CLAVES_MARCHA[m].nombre)}</span>
              {elegido ? <IcOk size={12} strokeWidth={2.5} className="pc-marcha-ok" aria-hidden="true" /> : null}
            </button>
          );
        })}
      </div>

      <p className="pc-plan-que">{t(CLAVES_MARCHA[plan.modo].que)}</p>

      {plan.modo !== "normal" ? (
        <div className="pc-vence">
          <span className="pc-vence-tit" id={`${id}-v`}>
            {t("pcupo.venceTitulo")}
          </span>
          <div className="pc-vence-ops" role="radiogroup" aria-labelledby={`${id}-v`} onKeyDown={flechas}>
            {tipos.map((x) => (
              <button key={x} type="button" role="radio" aria-checked={x === tipo} className="pc-marcha pc-vence-op" data-vence={x} disabled={guardando && x !== tipo} onClick={() => hastaCuando(x)}>
                <span>{t(CLAVES_VENCE[x])}</span>
                {x === tipo ? <IcOk size={12} strokeWidth={2.5} className="pc-marcha-ok" aria-hidden="true" /> : null}
              </button>
            ))}
          </div>
          {tipo === "fecha" ? (
            <input
              type="date"
              className="pc-vence-dia"
              aria-label={t("pcupo.venceDia")}
              aria-invalid={diaMal}
              aria-describedby={`${id}-c`}
              min={hoy}
              max={plan.tope || undefined}
              value={campo ?? dia}
              onChange={(e) => alEscribirDia(e.target.value)}
              onBlur={() => setCampo(null)}
            />
          ) : null}
          <p className="pc-vence-cuando" id={`${id}-c`} aria-live="polite">
            {diaMal ? t("pcupo.venceDiaMal", { dia: nombreDia(plan.tope) }) : textoVence(plan)}
          </p>
        </div>
      ) : null}

      {plan.ausente.length > 0 ? (
        <p className="pc-plan-aviso" role="note">
          <IcAviso size={13} strokeWidth={2} aria-hidden="true" />
          <span>{t("pcupo.planDiaAusente", { fechas: formatearAusente(plan.ausente) })}</span>
        </p>
      ) : null}

      {error ? (
        <p className="pc-plan-error" role="alert">
          <IcCerrar size={13} strokeWidth={2.2} aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : null}
    </>
  );

  return enAjustes ? (
    <section className="pn-sec pc-plan-ajustes" data-opc="pcupo.planDiaTitulo" aria-label={t("pcupo.planDiaTitulo")}>
      <h3 className="pn-h cu-h-info">
        {titulo}
        {estado}
      </h3>
      <div className="pc-bloque pc-plan-dia">{cuerpo}</div>
    </section>
  ) : (
    <section className="pc-bloque pc-plan-dia" aria-label={t("pcupo.planDiaTitulo")}>
      <header className="pc-bloque-cab">
        <div className="pc-tit-grupo">
          <h3>{titulo}</h3>
        </div>
        {estado}
      </header>
      {cuerpo}
    </section>
  );
}
