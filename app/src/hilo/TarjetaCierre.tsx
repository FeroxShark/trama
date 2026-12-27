// El aviso y las acciones de cupo viven junto a la caja en la que se sigue el chat.
import { memo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ArrowRightLeft, Ban, FileText, LoaderCircle, RotateCcw, TriangleAlert } from "lucide-react";
import { entradaRigeAModelo, suscripcionDeModelo } from "../../electron/cierre-cupo";
import type { CierreVisto } from "../../electron/cierre-chats";
import { Interruptor } from "../ui/componentes";
import type { Lider, Uso } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { mensaje } from "../puente";
import { hora } from "./Hace";
import { aLaHora } from "../tiempo";
import { SeguirCon } from "./SeguirCon";
import { ponerRetomar, useCierre } from "./cierre-vivo";
import { estadoCupoModelo, ubicacionDe, type EstadoCupo } from "./cupo-modelos";
import type { Opcion } from "./Selector";
import { filasSeguir, listaSeguir, resaltadaInicial } from "./seguir-con";
import "./tarjeta-cierre.css";

const SUSCRIPCION: Record<string, string> = { google: "Google", chatgpt: "ChatGPT", claude: "Claude", opencode: "OpenCode" };

/** El cierre tiene que seguir rigiendo al modelo y la cuenta del líder. */
export function cierreRigeAlLider(c: Pick<CierreVisto, "proveedor" | "cuenta"> & { grupo?: string }, l: Pick<Lider, "modelo" | "cuenta">): boolean {
  return (
    suscripcionDeModelo(l.modelo) === c.proveedor &&
    (c.proveedor !== "claude" || c.cuenta === (l.cuenta ?? "claude")) &&
    entradaRigeAModelo(c, l.modelo)
  );
}

function cupoDelCierre(c: CierreVisto | null, ahora: number): EstadoCupo | null {
  if (!c || (c.fase !== "cerrando" && c.fase !== "cerrado") || (c.vuelve !== null && c.vuelve <= ahora)) return null;
  return { sin: c.restante <= 0, poco: c.restante > 0, libre: c.restante, vuelve: c.vuelve };
}

type PropsTarjeta = {
  c?: CierreVisto | null;
  lectura?: EstadoCupo | null;
  proveedor?: string;
  nuevo?: boolean;
  borrador?: boolean;
  alSeguir?: () => void;
  sugerido?: { nombre: string; alSeguir: () => void };
  abriendo?: boolean;
  error?: string | null;
};

export const TarjetaCierre = memo(function TarjetaCierre({ c, lectura, proveedor, nuevo, borrador, alSeguir, sugerido, abriendo, error }: PropsTarjeta) {
  const [noAbrio, setNoAbrio] = useState(false);
  const idioma = useIdioma();
  // Un turno rechazado es un hecho: aunque la última lectura del uso sea vieja y diga que hay lugar, el cupo no volvió hasta su hora.
  const cupo = lectura !== undefined && !(lectura === null && c?.sinContestar) ? lectura : cupoDelCierre(c ?? null, Date.now() / 1000);
  if (!c && !cupo) return null;
  const s = SUSCRIPCION[proveedor ?? c?.proveedor ?? ""] ?? "";
  const vuelve = cupo ? cupo.vuelve : (c?.vuelve ?? null);
  const h = vuelve === null ? null : hora(vuelve);
  const pct = new Intl.NumberFormat(idioma, { maximumFractionDigits: 1 }).format(Math.max(0.1, cupo?.libre ?? 0));
  const titulo = cupo?.sin
    ? t(h ? "cierre.agotadoHora" : "cierre.agotado", { s, h: h ?? "" })
    : cupo
      ? t("cierre.bajo", { s, pct })
      : t(c?.fase === "retomado" ? "cierre.titulo.retomado" : "cierre.titulo.volvio");
  const retomarHora = c?.vuelve == null ? null : hora(c.vuelve);
  const retomarFrase = c?.vuelve == null ? "" : aLaHora(c.vuelve);
  // Un turno que rechazó el límite: se dice qué pasa con lo que quedó sin contestar.
  const rechazado = c && (c.sinContestar || c.sinResumen);
  const sub = c?.agotado && !borrador
    ? t("cierre.sub.agotado")
    : cupo
      ? rechazado && !borrador
        ? t(c.retomar && !c.duenoEscribio && c.vuelve !== null ? "cierre.sinContestar" : "cierre.sinContestarManual", { h: retomarFrase })
        : t(borrador ? "cierre.borrador" : nuevo ? "cierre.elegir" : c?.fase === "cerrando" ? "cierre.enCurso" : c?.fase === "cerrado" ? "cierre.guardado" : "cierre.historial")
      : t(rechazado ? (c.fase === "retomado" ? "cierre.sub.retomadoPendiente" : "cierre.sub.volvioPendiente") : c?.fase === "retomado" ? "cierre.sub.retomado" : "cierre.sub.volvio", { s });
  const Icono = cupo?.sin ? Ban : cupo ? TriangleAlert : RotateCcw;
  return (
    <section className="cq isla" data-fase={c?.fase} data-cupo={cupo?.sin ? "sin" : cupo ? "poco" : undefined} aria-label={titulo}>
      <div className="cq-cab" role="status">
        <span className="cq-ico" aria-hidden="true"><Icono size={16} strokeWidth={2} /></span>
        <div>
          <h4 className="cq-t">{titulo}</h4>
          <p className="cq-s">{sub}</p>
        </div>
      </div>
      <div className="cq-acciones">
        {cupo && c?.fase !== "cerrando" && alSeguir ? (
          <div className="cq-seguir">
            <button type="button" className="cq-prim capsula" onClick={alSeguir} aria-haspopup="dialog" disabled={abriendo}>
              <ArrowRightLeft size={14} strokeWidth={2} aria-hidden="true" />
              {t("aviso.seguir")}
            </button>
            {sugerido ? (
              <button type="button" className="capsula cq-directo" onClick={sugerido.alSeguir} disabled={abriendo} aria-busy={abriendo || undefined} aria-label={t("cierre.seguirCon", { modelo: sugerido.nombre })}>
                {abriendo ? <LoaderCircle size={14} className="gira" aria-hidden="true" /> : <ArrowRight size={14} aria-hidden="true" />}
                {sugerido.nombre}
              </button>
            ) : null}
          </div>
        ) : null}
        {c ? (
          <div className="cq-sec">
            {c.sinResumen ? null : (
              <button type="button" className="cq-enlace" onClick={() => void fuente.archivoAbrir(c.relevo).then((ok) => setNoAbrio(!ok), () => setNoAbrio(true))}>
                <FileText size={14} strokeWidth={2} aria-hidden="true" />
                {t("cierre.resumen")}
              </button>
            )}
            {cupo && retomarHora && !c.duenoEscribio && !c.agotado && (c.fase === "cerrando" || c.fase === "cerrado") ? (
              <label className="cq-retomar" data-tip={t("cierre.retomarHora", { h: retomarHora })}>
                <Interruptor activo={c.retomar} alCambiar={(v) => ponerRetomar(c.sid, v)} aria-label={t("cierre.retomarHora", { h: retomarHora })} />
                <span>{t("cierre.retomar")}</span>
              </label>
            ) : null}
          </div>
        ) : null}
      </div>
      {error || noAbrio ? <p className="cq-s" role="alert">{error ?? t("archivo.noAbrio")}</p> : null}
    </section>
  );
});

export function sugerenciaConCupo(opciones: readonly Opcion[], cupos: ReadonlyMap<string, EstadoCupo>, actual: string) {
  // El mismo orden inicial de SeguirCon, sólo entre modelos conectados con cupo medido y de sobra: otro de la misma
  // suscripción que se está acabando (Fable con la semana de Claude en 5 %) gasta de ese mismo resto y no sirve.
  const disponibles = opciones.filter((o) => {
    const c = cupos.get(o.id);
    return !o.sinConectar && c && !c.sin && !c.poco && (c.libre ?? 0) > 0;
  });
  const filas = filasSeguir(listaSeguir(disponibles, cupos, actual, ""));
  return filas[resaltadaInicial(filas)]?.opcion;
}

export function CupoDelChat({ lider, modelo, uso, cupos, opciones, ocupado, hayBorrador, seguirAbierto, abrirSeguir, cerrarSeguir, alSeguir, alElegirModelo, esEnvio, children }: {
  lider: Lider | null;
  modelo: string;
  uso: Uso | null;
  cupos: ReadonlyMap<string, EstadoCupo>;
  opciones: readonly Opcion[];
  ocupado: boolean;
  hayBorrador: boolean;
  seguirAbierto: boolean;
  abrirSeguir: () => void;
  cerrarSeguir: () => void;
  alSeguir: (modelo: string, conBorrador: boolean) => Promise<void>;
  alElegirModelo: () => void;
  esEnvio: (texto: string) => boolean;
  children: (cupos: ReadonlyMap<string, EstadoCupo>, frenarEnvio: (texto: string) => boolean) => ReactNode;
}) {
  const cierre = useCierre(lider?.id ?? "");
  const c = lider && cierre && cierreRigeAlLider(cierre, lider) && cierreRigeAlLider(cierre, { modelo, cuenta: lider.cuenta }) ? cierre : null;
  const ahora = Date.now() / 1000;
  const lectura = estadoCupoModelo(modelo, uso, ahora, lider?.cuenta);
  const delCierre = cupoDelCierre(c, ahora);
  // El dato actual distingue los cierres preventivos de los que llegaron a cero.
  const cupo = lectura?.sin || lectura?.poco ? lectura : lectura && delCierre?.sin ? null : delCierre;
  const agotado = !!cupo?.sin;
  const [frenado, setFrenado] = useState<string | null>(null);
  const borrador = agotado && hayBorrador && frenado === modelo;
  const enVuelo = useRef(false);
  const [abriendo, setAbriendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cuposCaja = new Map(cupos);
  if (cupo ?? lectura) cuposCaja.set(modelo, (cupo ?? lectura)!);
  else cuposCaja.delete(modelo);
  const sugerido = lider && cupo && !ocupado
    ? sugerenciaConCupo(opciones, lider.cuenta && suscripcionDeModelo(lider.modelo) === "claude"
        ? new Map(opciones.flatMap((o) => {
            const disponible = estadoCupoModelo(o.id, uso, ahora, lider.cuenta);
            return disponible ? [[o.id, disponible] as const] : [];
          }))
        : cupos, modelo)
    : undefined;
  const continuar = async (elegido: string) => {
    if (enVuelo.current) return;
    enVuelo.current = true;
    setAbriendo(true);
    setError(null);
    try {
      await alSeguir(elegido, borrador);
    } finally {
      enVuelo.current = false;
      setAbriendo(false);
    }
  };
  return (
    <>
      {c || cupo ? (
        <TarjetaCierre
          c={c}
          lectura={cupo}
          proveedor={ubicacionDe(modelo)?.suscripcion}
          nuevo={!lider}
          borrador={borrador}
          alSeguir={ocupado ? undefined : lider ? abrirSeguir : alElegirModelo}
          sugerido={sugerido ? {
            nombre: sugerido.nombre.split(" · ")[0],
            alSeguir: () => void continuar(sugerido.id).catch((e) => setError(mensaje(e))),
          } : undefined}
          abriendo={abriendo}
          error={error}
        />
      ) : null}
      {children(cuposCaja, (texto) => {
        if (!agotado || !esEnvio(texto)) return false;
        setFrenado(modelo);
        return true;
      })}
      {seguirAbierto && lider ? <SeguirCon de="lider" opciones={opciones} actual={modelo} preferido={sugerido?.id} alElegir={continuar} alCerrar={cerrarSeguir} /> : null}
    </>
  );
}
