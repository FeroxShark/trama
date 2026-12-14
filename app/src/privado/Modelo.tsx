// Qué modelo local usa Privado y cuánto contexto lleva el chat: la fila de la cabecera y el resumen del panel derecho.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CircleCheck, CircleDashed, CircleHelp, LoaderCircle, MessageCircleQuestion, Minimize2, TriangleAlert, Wifi, WifiOff } from "lucide-react";
import { locale, t } from "../i18n/index.ts";
import { useIdioma } from "../i18n/react.ts";
import { inicioDeCarga } from "./carga.ts";
import { useModeloVivo } from "./modelo-vivo.ts";
import type { InfoModelo, PuentePrivado } from "./tipos.ts";
import "./vista-privado.css";
import { Tooltip } from "../ui/apoyo.tsx";

/** Desde acá el chat está por llenar el contexto: se dice con palabras. */
const CASI_LLENO = 85;
const ICONOS = { apagado: CircleDashed, cargando: LoaderCircle, listo: CircleCheck, error: TriangleAlert } as const;

const miles = (n: number) => n.toLocaleString(locale());

/** El modelo y el uso del chat: se relee con cada aviso de la carpeta y, por si cambia por fuera, cada tanto. */
export function useInfoModelo(puente: PuentePrivado, chat: string | null, turnoEnCurso: boolean) {
  const [leido, setLeido] = useState<{ info: InfoModelo; chat: string | null } | null>(null);
  const pedido = useRef(0);
  // La carga que avisó el motor: se muestra ya, sin esperar a releer.
  const [carga, setCarga] = useState<{ desde: number | undefined } | null>(null);
  const leer = useCallback(async () => {
    const n = ++pedido.current;
    try {
      const r = await puente.modeloInfo(chat);
      if (n === pedido.current && !("ok" in r)) setLeido({ info: r, chat });
    } catch {
      // Se vuelve a intentar en la próxima lectura.
    }
  }, [puente, chat]);

  useEffect(() => {
    void leer();
    const salir = puente.alEvento((e) => {
      if (e.tipo === "modelo" && e.estado) setCarga(e.estado === "cargando" ? { desde: e.desde } : null);
      if (e.tipo === "modelo" || (e.tipo === "chat" && e.id === chat && (e.evento.tipo === "contexto" || e.evento.tipo === "fin"))) void leer();
    });
    return () => {
      pedido.current++;
      salir();
    };
  }, [puente, chat, leer, turnoEnCurso]);

  const cargando = leido?.info.estado === "cargando";
  useEffect(() => {
    const reloj = setInterval(() => void leer(), cargando ? 3000 : 15_000);
    return () => clearInterval(reloj);
  }, [leer, cargando]);

  // Lo usado es de un chat: al cambiar de chat no se muestra el número del anterior.
  const info = leido && (leido.chat === chat ? leido.info : { ...leido.info, usados: null });
  const desde = useRef<number | null>(null);
  desde.current = inicioDeCarga(carga ? "cargando" : info?.estado, carga?.desde ?? info?.desde, desde.current, Date.now());
  return { info, leer, cargandoDesde: desde.current };
}

export function EstadoModelo({ estado }: { estado: InfoModelo["estado"] }) {
  const Icono = ICONOS[estado];
  return <span className="pv-modelo-estado" data-estado={estado} role="status">
    <Icono size={15} aria-hidden /> {t(`privado.modelo.${estado}`)}
  </span>;
}

export function lecturaTokens(info: InfoModelo): string {
  if (info.ctx === null) return t("privado.tokens.sinLimite");
  return info.usados === null
    ? t("privado.tokens.limite", { m: miles(info.ctx) })
    : t("privado.tokens.usados", { n: miles(info.usados), m: miles(info.ctx) });
}

export function FilaModelo({
  puente,
  info,
  releer,
  compactar,
  ocupado = false,
}: {
  puente: PuentePrivado;
  info: InfoModelo | null;
  releer: () => Promise<void>;
  compactar?: (() => void) | null;
  ocupado?: boolean;
}) {
  const id = useId();
  const [aviso, setAviso] = useState<"cambio" | "noCambio" | null>(null);
  const [guardando, setGuardando] = useState(false);
  if (!info) return <p className="pv-modelo pv-secundario">{t("privado.modelo.leyendo")}</p>;

  async function elegir(local: string) {
    setGuardando(true);
    setAviso(null);
    let bien = false;
    try {
      bien = (await puente.ajustar({ local })).ok;
    } catch {
      bien = false;
    }
    await releer();
    setGuardando(false);
    setAviso(bien ? "cambio" : "noCambio");
  }

  const conocido = info.opciones.some((o) => o.id === info.elegido);
  return <div className="pv-modelo">
    {info.opciones.length > 0 ? <>
      <label className="pv-secundario" htmlFor={id}>{t("privado.modelo.elegir")}</label>
      <select id={id} value={conocido ? info.elegido! : ""} disabled={guardando} onChange={(e) => void elegir(e.currentTarget.value)}>
        {!conocido && <option value="" disabled>{info.nombre ?? t("privado.modelo.ninguno")}</option>}
        {info.opciones.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
      </select>
      <EstadoModelo estado={info.estado} />
      <span className="pv-modelo-ctx">
        <span className="pv-modelo-tokens">{lecturaTokens(info)}</span>
        {compactar && (
          <Tooltip texto={t("privado.compactarTip")}>
            <button
              type="button"
              className="pv-compactar"
              disabled={ocupado}
              onClick={compactar}
            >
              <Minimize2 size={13} aria-hidden />
              <span>{t("privado.compactar")}</span>
            </button>
          </Tooltip>
        )}
      </span>
    </> : <span className="pv-aviso pv-con-icono"><TriangleAlert size={16} aria-hidden /> {t("privado.modelo.ninguno")}</span>}
    {aviso && <p role="status" className={aviso === "cambio" ? "pv-secundario" : "pv-error"}>{t(`privado.modelo.${aviso}`)}</p>}
  </div>;
}

/** El panel de la derecha en Privado, con el mismo molde que «Misión»: arriba el modelo local, en el medio internet y las consultas, abajo el contexto. */
export function ResumenModelo() {
  useIdioma();
  const vivo = useModeloVivo();
  if (!vivo) return <p className="pv-mision pv-secundario">{t("privado.contexto.bloqueado")}</p>;
  const { info, chat, compactar, ocupado, internet, consultas, actividad } = vivo;
  if (!info) return <p className="pv-mision pv-secundario">{t("privado.modelo.leyendo")}</p>;
  const pct = info.ctx !== null && info.usados !== null ? Math.min(100, Math.round((info.usados / info.ctx) * 100)) : null;
  const lleno = pct !== null && pct >= CASI_LLENO;
  return <div className="pv-mision">
    <div className="pv-mision-cuerpo">
      <section className="pv-mision-carta">
        <h3>{info.nombre ?? t("privado.modelo.ninguno")}</h3>
        <EstadoModelo estado={info.estado} />
      </section>
      {actividad === "espera" ? (
        <p className="pv-mision-carta pv-mision-espera pv-con-icono" role="status">
          <CircleHelp size={16} aria-hidden /> <span>{t("privado.mision.teEspera")}</span>
        </p>
      ) : actividad === "trabajando" ? (
        <p className="pv-mision-carta pv-con-icono" role="status">
          <LoaderCircle size={16} aria-hidden /> <span>{t("privado.estado.trabajando")}</span>
        </p>
      ) : null}
      <ul className="pv-mision-filas">
        {internet !== null && internet !== undefined ? (
          <li>
            {internet ? <Wifi size={16} aria-hidden /> : <WifiOff size={16} aria-hidden />}
            <span>{t("privado.mision.internet")}</span>
            <b>{t(internet ? "privado.mision.prendido" : "privado.mision.apagado")}</b>
          </li>
        ) : null}
        {consultas !== null && consultas !== undefined ? (
          <li>
            <MessageCircleQuestion size={16} aria-hidden />
            <span>{t("privado.mision.consultas")}</span>
            <b>{t(consultas ? "privado.mision.conToque" : "privado.mision.apagadas")}</b>
          </li>
        ) : null}
      </ul>
    </div>
    <section className="pv-mision-ctx" data-lleno={lleno ? "" : undefined}>
      <h3>{t("privado.contexto.uso")}</h3>
      <div className="pv-mision-fila">
        <div className="pv-anillo" role="meter" aria-label={t("privado.contexto.uso")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0} aria-valuetext={lecturaTokens(info)}>
          <svg viewBox="0 0 36 36" aria-hidden>
            <circle cx="18" cy="18" r="15.5" pathLength="100" />
            {pct !== null ? <circle className="pv-anillo-arco" cx="18" cy="18" r="15.5" pathLength="100" strokeDasharray={`${pct} 100`} /> : null}
          </svg>
          <b aria-hidden>{pct === null ? "—" : `${pct} %`}</b>
        </div>
        <div>
          <p className="pv-mision-tokens">{lecturaTokens(info)}</p>
          {pct !== null ? <p className="pv-secundario">{t("privado.contexto.quedan", { n: miles(Math.max(0, info.ctx! - info.usados!)), p: pct })}</p> : <p className="pv-secundario">{t(chat ? "privado.contexto.sinUso" : "privado.contexto.sinChat")}</p>}
        </div>
      </div>
      {lleno && <p className="pv-aviso pv-con-icono"><TriangleAlert size={16} aria-hidden /> <span>{t(compactar ? "privado.contexto.lleno" : "privado.contexto.llenoSinCompactar")}</span></p>}
      {compactar && (
        <Tooltip texto={t("privado.compactarTip")}>
          <button type="button" className="pv-compactar" disabled={ocupado} onClick={compactar}>
            <Minimize2 size={13} aria-hidden />
            <span>{t("privado.compactar")}</span>
          </button>
        </Tooltip>
      )}
    </section>
    <p className="pv-mision-pie pv-secundario">{t("privado.contexto.local")}</p>
  </div>;
}
