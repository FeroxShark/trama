// El aviso y las acciones de cupo viven junto a la caja en la que se sigue el chat.
import { memo, useRef, useState, type ReactNode } from "react";
import { ArrowRightLeft, Ban, FileText, RotateCcw, TriangleAlert, X } from "lucide-react";
import { entradaRigeAModelo, suscripcionDeModelo } from "../../electron/cierre-cupo";
import type { CierreVisto } from "../../electron/cierre-chats";
import { Interruptor } from "../ui/componentes";
import type { Lider, Uso } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { hora } from "./Hace";
import { aLaHora } from "../tiempo";
import { SeguirCon } from "./SeguirCon";
import { ponerRetomar, useCierre } from "./cierre-vivo";
import { estadoCupoModelo, ubicacionDe, type EstadoCupo } from "./cupo-modelos";
import type { Opcion } from "./Selector";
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
  alCerrar?: () => void;
  abriendo?: boolean;
};

export const TarjetaCierre = memo(function TarjetaCierre({ c, lectura, proveedor, nuevo, borrador, alSeguir, alCerrar, abriendo }: PropsTarjeta) {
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
        {alCerrar ? (
          <button type="button" className="cq-cerrar" onClick={alCerrar} aria-label={t("cierre.cerrarAviso")} data-tip={t("cierre.cerrarAviso")}>
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div className="cq-acciones">
        {cupo && c?.fase !== "cerrando" && alSeguir ? (
          <div className="cq-seguir">
            <button type="button" className="cq-prim capsula" onClick={alSeguir} aria-haspopup="dialog" disabled={abriendo}>
              <ArrowRightLeft size={14} strokeWidth={2} aria-hidden="true" />
              {t("aviso.seguir")}
            </button>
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
      {noAbrio ? <p className="cq-s" role="alert">{t("archivo.noAbrio")}</p> : null}
    </section>
  );
});

/** Los avisos de cupo que la persona cerró. La clave cambia con la suscripción, la hora en que vuelve y si pasó de poco a nada: ahí sí vuelve a salir. */
const CLAVE_CERRADOS = "trama.cupo-cerrado";
const CERRADOS_MAX = 20;
function leerCerrados(): string[] {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(CLAVE_CERRADOS) ?? "[]");
    return Array.isArray(x) ? x.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}
export const claveAviso = (suscripcion: string, cupo: EstadoCupo): string => `${suscripcion}|${cupo.sin ? "sin" : "poco"}|${cupo.vuelve === null ? "" : Math.round(cupo.vuelve / 3600)}`;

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
  const cuposCaja = new Map(cupos);
  if (cupo ?? lectura) cuposCaja.set(modelo, (cupo ?? lectura)!);
  else cuposCaja.delete(modelo);
  const claveCartel = cupo ? claveAviso(`${ubicacionDe(modelo)?.suscripcion ?? ""}:${lider?.cuenta ?? ""}`, cupo) : null;
  const [cerrados, setCerrados] = useState(leerCerrados);
  const cerrarAviso = () => {
    if (!claveCartel) return;
    const nuevos = [...leerCerrados().filter((k) => k !== claveCartel), claveCartel].slice(-CERRADOS_MAX);
    setCerrados(nuevos);
    try {
      localStorage.setItem(CLAVE_CERRADOS, JSON.stringify(nuevos));
    } catch {
      // Sin lugar para guardarlo, queda cerrado mientras viva la ventana.
    }
  };
  // Un envío frenado o una respuesta pendiente se muestran igual: ahí el cartel explica por qué no salió el mensaje.
  const oculto = !!claveCartel && cerrados.includes(claveCartel) && !borrador && !c?.sinContestar;
  const continuar = async (elegido: string) => {
    if (enVuelo.current) return;
    enVuelo.current = true;
    setAbriendo(true);
    try {
      await alSeguir(elegido, borrador);
    } finally {
      enVuelo.current = false;
      setAbriendo(false);
    }
  };
  return (
    <>
      {(c || cupo) && !oculto ? (
        <TarjetaCierre
          c={c}
          lectura={cupo}
          proveedor={ubicacionDe(modelo)?.suscripcion}
          nuevo={!lider}
          borrador={borrador}
          alSeguir={ocupado ? undefined : lider ? abrirSeguir : alElegirModelo}
          alCerrar={claveCartel && !borrador && !c?.sinContestar ? cerrarAviso : undefined}
          abriendo={abriendo}
        />
      ) : null}
      {children(cuposCaja, (texto) => {
        if (!agotado || !esEnvio(texto)) return false;
        setFrenado(modelo);
        return true;
      })}
      {seguirAbierto && lider ? <SeguirCon de="lider" opciones={opciones} actual={modelo} cuenta={lider.cuenta} alElegir={continuar} alCerrar={cerrarSeguir} /> : null}
    </>
  );
}
