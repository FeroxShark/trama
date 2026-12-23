// La hoja del «⋯» de la lista del celular: todo lo que no es un chat. Arriba los avisos y las actualizaciones (los mismos del riel, con su
// marca sobre el «⋯»), después el tablero y el cupo, cómo se ve la lista, y los demás paneles. Lo que lleva a otro lado la cierra.
import { useEffect, useRef, type MouseEvent as RatonReact, type ReactNode } from "react";
import { BarChart3, Bug, Check, ChevronRight, GitBranch, GitMerge, Hand, History, Lock, LockOpen, Settings, SquareKanban, TextSearch, Trash2, type LucideIcon } from "lucide-react";
import type { ModoOrden } from "./orden";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { PANELES, type CualPanel } from "../paneles/Panel";
import { Interruptor } from "../ui/componentes";
import { Girando } from "../ui/Girando";
import { AvisosRiel } from "./AvisosRiel";
import { CuposRiel } from "./CuposRiel";
import { cuentaCorta } from "./cuenta";
import { HojaLista } from "./HojaLista";
import { MarcaProyecto } from "./MarcaProyecto";
import { CLAVE_RESUMEN } from "./Riel";
import { RESUMENES, type FichaProyecto, type Resumen } from "./riel-lista-logica";
import "./hoja-mas.css";

type Props = {
  abierta: boolean;
  alCerrar: () => void;
  alAbrir: () => void;
  /** Queda algún aviso: el «⋯» lleva su marca. */
  alHaber: (hay: boolean) => void;
  /** Falso en la carcasa de Windows, que se actualiza con lo suyo. */
  trama: boolean;
  tablero: number;
  panel: CualPanel | null;
  alPanel: (p: CualPanel) => void;
  cuentas: Record<Resumen, number>;
  ver: Resumen | null;
  alVer: (r: Resumen) => void;
  fichas: readonly FichaProyecto[];
  nombreDe: (proyecto: string) => string;
  proyecto: string | null;
  alProyecto: (p: string | null) => void;
  alMenuProyecto: (p: string, e: RatonReact) => void;
  modos: readonly { modo: ModoOrden; texto: string; elegido: boolean }[];
  alModo: (m: ModoOrden) => void;
  conWorkers: boolean;
  alWorkers: (si: boolean) => void;
  alHistorial: () => void;
  alLimpiar: () => void;
  alMemoria: () => void;
  /** `null`: no hay Privado en este equipo. */
  privado: { abierto: boolean; texto: string; actividad: string | null } | null;
  /** `null`: acá no se reporta. `no`: por qué ahora no se puede. */
  reportar: { no: string | null; hacer: () => void } | null;
  cupos: Parameters<typeof CuposRiel>[0];
};

/**
 * Cada aviso decide solo si se dibuja: se mira el DOM, como en el riel. El que se abre solo (volvió a la versión anterior, la nueva ya quedó
 * instalada) sube la hoja: no puede quedar escondido.
 */
function useAvisos(caja: { current: HTMLDivElement | null }, alHaber: (hay: boolean) => void, alAbrir: () => void) {
  const f = useRef({ alHaber, alAbrir });
  f.current = { alHaber, alAbrir };
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    let habia: boolean | null = null;
    let dialogo = false;
    const mirar = () => {
      const hay = el.querySelector(".ra-pas > *, .ra-lin > *") !== null;
      if (hay !== habia) f.current.alHaber(hay);
      habia = hay;
      const ahora = el.querySelector('[role="dialog"]') !== null;
      if (ahora && !dialogo) f.current.alAbrir();
      dialogo = ahora;
    };
    mirar();
    const ojo = new MutationObserver(mirar);
    ojo.observe(el, { childList: true, subtree: true });
    return () => ojo.disconnect();
  }, []);
}

export function HojaMas(p: Props) {
  useIdioma();
  const avisos = useRef<HTMLDivElement>(null);
  useAvisos(avisos, p.alHaber, p.alAbrir);
  // La foto del reporte se saca con la hoja ya ida.
  const alIrse = useRef<(() => void) | null>(null);
  const cerrar = () => {
    // Los globitos abiertos se pliegan: si no, seguirían tomando el teclado sin verse.
    avisos.current?.querySelectorAll<HTMLElement>('[aria-expanded="true"]').forEach((b) => b.click());
    p.alCerrar();
  };
  const irse = (hacer: () => void) => () => {
    cerrar();
    hacer();
  };
  const panel = (cual: CualPanel) => irse(() => p.alPanel(cual));
  return (
    <HojaLista
      abierta={p.abierta}
      titulo={t("lc.mas")}
      alCerrar={cerrar}
      alAbrir={p.alAbrir}
      alIrse={() => {
        alIrse.current?.();
        alIrse.current = null;
      }}
    >
      <div ref={avisos} className="riel-avisos hm-avisos" role="group" aria-label={t("lc.hoja.avisos")}>
        <AvisosRiel trama={p.trama} />
      </div>
      <Renglon icono={SquareKanban} texto={t(PANELES.tablero)} n={p.tablero} elegido={p.panel === "tablero"} alTocar={panel("tablero")} />
      <section className="hm-sec hm-cupo">
        <h3>{t("lc.hoja.cupo")}</h3>
        <CuposRiel {...p.cupos} />
      </section>
      <section className="hm-sec">
        <h3>{t("lc.hoja.ver")}</h3>
        <div className="hm-chips" role="group" aria-label={t("riel.res.aria")}>
          {RESUMENES.map((r) => {
            const n = p.cuentas[r];
            const puesto = p.ver === r;
            return (
              <button key={r} type="button" className="hm-chip" data-res={r} aria-pressed={puesto} aria-disabled={(n === 0 && !puesto) || undefined} onClick={() => (n > 0 || puesto) && irse(() => p.alVer(r))()}>
                {r === "corriendo" ? <Girando size={18} strokeWidth={2.2} activo={n > 0 && p.abierta} /> : r === "necesita" ? <Hand size={18} strokeWidth={2} aria-hidden="true" /> : <GitMerge size={18} strokeWidth={2} aria-hidden="true" />}
                {t(CLAVE_RESUMEN[r])}
                <b>{cuentaCorta(n)}</b>
              </button>
            );
          })}
        </div>
      </section>
      {p.fichas.length ? (
        <section className="hm-sec">
          <h3>{t("lc.hoja.proyecto")}</h3>
          <div className="hm-chips" role="group" aria-label={t("riel.aria")} data-guia="riel">
            <button type="button" className="hm-chip" aria-pressed={p.proyecto === null} onClick={irse(() => p.alProyecto(null))}>
              {t("lc.hoja.todos")}
            </button>
            {p.fichas.map((f) => {
              const nombre = p.nombreDe(f.proyecto);
              const estado = f.estado === "quieto" ? null : t(`riel.estado.${f.estado}`);
              return (
                <button key={f.proyecto} type="button" className="hm-chip" data-estado={f.estado} aria-pressed={p.proyecto === f.proyecto} onClick={irse(() => p.alProyecto(f.proyecto))} onContextMenu={(e) => p.alMenuProyecto(f.proyecto, e)}>
                  <MarcaProyecto proyecto={f.proyecto} nombre={nombre} />
                  <span className="hm-chip-t">{nombre}</span>
                  {estado ? <small>{estado}</small> : null}
                </button>
              );
            })}
          </div>
        </section>
      ) : null}
      <section className="hm-sec">
        <h3>{t("lc.hoja.ordenar")}</h3>
        <div className="hm-chips" role="radiogroup" aria-label={t("lc.hoja.ordenar")}>
          {p.modos.map((m) => (
            <button key={m.modo} type="button" role="radio" className="hm-chip" aria-checked={m.elegido} onClick={() => p.alModo(m.modo)}>
              {m.elegido ? <Check size={16} strokeWidth={2.4} aria-hidden="true" /> : null}
              {m.texto}
            </button>
          ))}
        </div>
        <div className="hm-int">
          <span id="hm-workers">{t("lc.hoja.workers")}</span>
          <Interruptor activo={p.conWorkers} alCambiar={p.alWorkers} aria-labelledby="hm-workers" />
        </div>
      </section>
      <section className="hm-sec hm-lista">
        <Renglon icono={History} texto={t("historial.menu")} alTocar={irse(p.alHistorial)} />
        <Renglon icono={TextSearch} texto={t("lc.hoja.memoria")} alTocar={irse(p.alMemoria)} />
        <Renglon icono={Trash2} texto={t("limpiar.menu")} guia="limpiar-chats" alTocar={irse(p.alLimpiar)} />
        <Renglon icono={GitBranch} texto={t(PANELES.ramas)} elegido={p.panel === "ramas"} alTocar={panel("ramas")} />
        <Renglon icono={BarChart3} texto={t(PANELES.estadisticas)} elegido={p.panel === "estadisticas"} alTocar={panel("estadisticas")} />
        {p.privado ? <Renglon icono={p.privado.abierto ? LockOpen : Lock} texto={p.privado.texto} nota={p.privado.actividad} elegido={p.panel === "privado"} alTocar={panel("privado")} /> : null}
        {p.reportar ? (
          <Renglon
            icono={Bug}
            texto={t("reporte.boton")}
            nota={p.reportar.no}
            no={p.reportar.no !== null}
            alTocar={() => {
              alIrse.current = p.reportar!.hacer;
              cerrar();
            }}
          />
        ) : null}
        <Renglon icono={Settings} texto={t(PANELES.ajustes)} elegido={p.panel === "ajustes"} alTocar={panel("ajustes")} />
      </section>
    </HojaLista>
  );
}

function Renglon({ icono: Icono, texto, n = 0, nota, elegido, no, guia, alTocar }: { icono: LucideIcon; texto: string; n?: number; nota?: ReactNode; elegido?: boolean; no?: boolean; guia?: string; alTocar: () => void }) {
  return (
    <button type="button" className="hm-r" data-guia={guia} aria-current={elegido ? "true" : undefined} aria-disabled={no || undefined} onClick={() => !no && alTocar()}>
      <Icono size={20} strokeWidth={1.9} aria-hidden="true" />
      <span className="hm-r-t">
        {texto}
        {nota ? <small>{nota}</small> : null}
      </span>
      {n ? <b className="hm-n">{cuentaCorta(n)}</b> : null}
      <ChevronRight className="hm-ir" size={18} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
