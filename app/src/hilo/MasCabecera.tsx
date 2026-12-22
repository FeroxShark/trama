// El «⋯» de la cabecera en el celular: lo que en el escritorio va suelto al lado del título (caché, dónde corre, cuánto lleva,
// los detalles de la corrida, Flujo y archivar o cerrar), con ícono y palabra. Arriba los datos, abajo las acciones.
import { Archive, Cpu, Ellipsis, Gauge, ListChecks, Moon, PanelRight, X, Zap } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { useRemoto } from "../barra/Fila";
import { Icono } from "../barra/Maquina";
import { Menu, type ItemMenu } from "../barra/Menu";
import { Reloj } from "../barra/piezas";
import type { Hilo, Lider } from "../datos/contrato";
import type { VistaPasos } from "../datos/pasos";
import { cacheSinTtlDe } from "../../electron/cache";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { hayVarias, nombreMaquina, useMaquinas } from "../maquinas";
import { MODO } from "../modo";
import { esperaTexto } from "../tiempo";
import { IcCelular } from "../ui/iconos";
import { abrirDormir, abrirEstado } from "./estado-chat-abierto";
import { useCacheLider, useResumenContextoLider } from "./flujo/ResumenLiderCab";
import type { FlujoVista } from "./Vista";
import { CabeceraModelo } from "./CabeceraModelo";
import { effortsDe } from "./modelos";
import { durWorker, filasPlaza, filasWorker, Tiempo } from "./Worker";

/** Un dato del menú: su ícono, qué es, cuánto vale y si el valor va en mono. */
export type DatoCabecera = { clave: string; icono?: ReactNode; texto: ReactNode; valor?: ReactNode; mono?: boolean };

export function MasCabecera({ datos, items }: { datos: DatoCabecera[]; items: ItemMenu[] }) {
  useIdioma();
  const boton = useRef<HTMLButtonElement>(null);
  /** Cuándo se cerró: con el mouse, apretar el botón ya lo cerró (tocar afuera) y el clic que sigue no lo reabre. */
  const cerro = useRef(-Infinity);
  const [abierto, setAbierto] = useState(MODO.captura !== null && MODO.variante === "mas");
  if (!datos.length && !items.length) return null;
  const cerrar = () => {
    cerro.current = performance.now();
    setAbierto(false);
    boton.current?.focus({ preventScroll: true });
  };
  const r = abierto ? boton.current?.getBoundingClientRect() : undefined;
  return (
    <>
      <button
        ref={boton}
        type="button"
        className="cab-mas"
        aria-label={t("cab.mas")}
        aria-haspopup={items.length ? "menu" : "dialog"}
        aria-expanded={abierto}
        onClick={() => performance.now() - cerro.current > 300 && setAbierto(true)}
      >
        <Ellipsis size={20} strokeWidth={1.8} aria-hidden />
      </button>
      {abierto ? (
        <Menu
          x={r?.right ?? innerWidth}
          y={r ? r.bottom + 4 : 56}
          nivel="cabecera"
          ancla={boton.current}
          className="cab-menu"
          ariaLabel={t("cab.mas")}
          items={items.map((it) => ({ ...it, alElegir: () => (cerrar(), it.alElegir()) }))}
          alCerrar={cerrar}
          datos={
            datos.length ? (
              <dl className="cab-datos">
                {datos.map((d) => (
                  <div key={d.clave} data-dato={d.clave}>
                    <dt>
                      {d.icono}
                      {d.texto}
                    </dt>
                    {d.valor !== undefined ? <dd className={d.mono ? "mono" : undefined}>{d.valor}</dd> : null}
                  </div>
                ))}
              </dl>
            ) : null
          }
        />
      ) : null}
    </>
  );
}

const ICO = { size: 18, strokeWidth: 1.8, "aria-hidden": true } as const;

/** Dónde corre, sólo si hay más de una máquina (como `MaquinaMigas`). */
function useDatoMaquina(maquina: string | undefined, estado?: string): DatoCabecera[] {
  const m = useMaquinas();
  if (!hayVarias(m)) return [];
  const nombre = nombreMaquina(m, maquina);
  return [{ clave: "maquina", icono: <Icono id={maquina ?? m.esta.id} size={18} />, texto: t("cab.corre"), valor: estado ? `${nombre} · ${estado}` : nombre }];
}

type PropsLider = {
  l: Lider;
  /** El chip de cómo está, si dice algo. */
  estado: ReactNode;
  flujo?: FlujoVista;
  /** Como en la cabecera ancha: cuántas ramas quedan sin integrar, o `null` si no se puede archivar (respondiendo, o de otro lado). */
  ramas: number | null;
  alSettle: (id: string) => void;
  alCerrar: (id: string, motivo: string) => void;
};

export function MasDeLider({ l, estado, flujo, ramas, alSettle, alCerrar }: PropsLider) {
  useIdioma();
  const { cache, sinTtl } = useCacheLider(l);
  const maquina = useDatoMaquina(l.maquina);
  const info = sinTtl ? cacheSinTtlDe(l.modelo) : null;
  const ctx = useResumenContextoLider(l);
  const datos: DatoCabecera[] = [
    ...(estado ? [{ clave: "estado", texto: t("cab.estado"), valor: estado }] : []),
    { clave: "modelo", icono: <Cpu {...ICO} />, texto: t("comun.modelo"), valor: <CabeceraModelo modelo={l.modelo} titulo={l.titulo} effort={l.effort ?? null} niveles={effortsDe(l.modelo)} /> },
    ...(ctx.textoCorto ? [{ clave: "contexto", icono: <Gauge {...ICO} />, texto: t("cab.contexto"), valor: `${Math.round(ctx.pct)} % (${ctx.textoCorto})` }] : []),
    ...(cache ? [{ clave: "cache", icono: <Zap {...ICO} />, texto: t("wk.infoCache"), valor: <Reloj pintor={cache} /> }] : info ? [{ clave: "cache", icono: <Zap {...ICO} />, texto: t(info.tip) }] : []),
    ...maquina,
    ...(l.remota ? [{ clave: "celular", icono: <IcCelular {...ICO} />, texto: t("lider.celular") }] : []),
  ];
  const items: ItemMenu[] = [{ clave: "estado", icono: <ListChecks {...ICO} />, texto: t("estadoChat.titulo"), alElegir: () => abrirEstado(l.id) }];
  if (l.origen === "app" && !l.caido) items.push({ clave: "dormir", icono: <Moon {...ICO} />, texto: t("dormir.titulo"), alElegir: () => abrirDormir(l.id) });
  // El botón del panel es de la ventana (Barra.tsx) y en el celular está escondido: se lo toca desde acá.
  items.push({ clave: "panel", icono: <PanelRight {...ICO} />, texto: t("ctxp.mostrar"), alElegir: () => document.querySelector<HTMLElement>(".app > .ctx-boton")?.click() });
  if (flujo?.disponible) items.push({ clave: "flujo", icono: <Cpu {...ICO} />, texto: t(flujo.abierto ? "flujo.ocultar" : "flujo.mostrar"), alElegir: flujo.alAlternar });
  if (ramas !== null && !l.remota)
    items.push({
      clave: "archivar",
      icono: <Archive {...ICO} />,
      texto: t("accion.archivar"),
      seguro: ramas > 0 ? t(ramas === 1 ? "lider.settleRamas1" : "lider.settleRamasN", { n: ramas }) : l.origen === "app" ? t("lider.archivarSeguro") : undefined,
      alElegir: () => alSettle(l.id),
    });
  else if (l.origen === "app")
    items.push({
      clave: "cerrar",
      icono: <X {...ICO} />,
      texto: t("lider.cerrar"),
      seguro: t(l.ocupado ? "lider.cortarCerrar" : "lider.cerrarSeguro"),
      peligro: true,
      alElegir: () => alCerrar(l.id, "cerrar"),
    });
  return <MasCabecera datos={datos} items={items} />;
}

export function MasDeWorker({ h, vista, vive, cola, remoto }: { h: Hilo; vista: VistaPasos | null; vive: boolean; cola: string; remoto: ReturnType<typeof useRemoto> }) {
  useIdioma();
  const estado = remoto && !remoto.manda ? t(remoto.estado === "sinConexion" ? "maquina.estadoCaida" : remoto.estado === "soloLectura" ? "maquina.estadoLectura" : "maquina.estadoConectando") : undefined;
  const maquina = useDatoMaquina(remoto?.id ?? h.maquina, estado);
  const dur = durWorker(h, vista);
  const datos: DatoCabecera[] = [
    ...maquina,
    ...(vive || dur !== null ? [{ clave: "tiempo", texto: t("cab.tiempo"), valor: <Tiempo inicio={h.inicio} dur={dur} vive={vive} /> }] : []),
    ...(h.espera_s ? [{ clave: "espera", texto: t("cab.espero"), valor: esperaTexto(h.espera_s) }] : []),
    ...(cola ? [{ clave: "entrego", texto: t("cab.entrego"), valor: cola }] : []),
    ...(vista ? filasWorker(h, vista, vive) : filasPlaza(h, vive)).map(([k, v, mono]) => ({ clave: k, texto: k, valor: v, mono })),
  ];
  return <MasCabecera datos={datos} items={[]} />;
}
