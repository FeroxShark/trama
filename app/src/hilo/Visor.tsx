// El marco del visor, uno solo para todo lo que se abre dentro de Trama (imagen, PDF, texto, markdown, audio y video): la barra con el
// título y los botones siempre en el mismo lugar (lo poco usado, en «más»), el clic derecho, Esc, el foco de vuelta y la capa sobre la
// app. Cambia sólo el contenido (`children`). El Atrás del celular lo pone quien lo abre (VerArchivo.tsx).
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Ellipsis, TriangleAlert, X } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { Menu, type ItemMenu } from "../barra/Menu";
import { useFoco } from "../foco";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { Tooltip } from "../ui/apoyo";

export type Accion = { clave: string; texto: string; icono: ReactNode; alElegir: () => void; /** Lo que dice el botón si no es `texto`. */ tip?: string; aria?: string; fallo?: boolean };

type Props = {
  tipo: string;
  nombre: string;
  ruta: string | null;
  icono: ReactNode;
  /** Datos cortos al lado del nombre (la medida, «N de M»). */
  detalle?: ReactNode;
  /** Los botones de la barra. */
  acciones: readonly Accion[];
  /** Lo menos usado: el menú «más». El clic derecho trae las dos. */
  mas: readonly Accion[];
  /** Un problema que hay que decir con palabras (no se pudo abrir la carpeta…). */
  aviso?: string | null;
  /** La barra escondida (un toque en la foto). */
  limpio?: boolean;
  alMostrarBarra?: () => void;
  ocupado?: boolean;
  caja: RefObject<HTMLDivElement | null>;
  onKeyDown?: (e: KeyboardEvent) => void;
  alCerrar: () => void;
  devolver?: () => HTMLElement | null;
  children: (abrirMenu: (x: number, y: number) => void) => ReactNode;
};

export function MarcoVisor({ tipo, nombre, ruta, icono, detalle, acciones, mas, aviso, limpio, alMostrarBarra, ocupado, caja, onKeyDown, alCerrar, devolver, children }: Props) {
  useIdioma();
  const quieto = useReducedMotion();
  // El foco, en el visor mismo: las flechas andan de entrada y no salta el globo de ningún botón.
  const [menu, setMenu] = useState<{ x: number; y: number; items: readonly Accion[] } | null>(null);
  // Con el menú abierto, Esc es del menú.
  useFoco(caja, { alCerrar: menu ? () => setMenu(null) : alCerrar, devolver, enfocar: "raiz" });
  const botonMas = useRef<HTMLButtonElement>(null);
  // Al cerrarse el menú el foco vuelve al visor: sin eso las flechas quedan sin quién las oiga.
  useEffect(() => {
    if (!menu && caja.current && document.activeElement === document.body) caja.current.focus({ preventScroll: true });
  }, [menu]);
  const items: ItemMenu[] = (menu?.items ?? []).map((a) => ({
    clave: a.clave,
    texto: a.texto,
    icono: a.icono,
    alElegir: () => {
      setMenu(null);
      a.alElegir();
    },
  }));
  const todas = [...acciones, ...mas];

  return createPortal(
    <motion.div
      ref={caja}
      className="visor-img"
      data-tipo={tipo}
      data-limpio={limpio ? "" : undefined}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      aria-label={nombre}
      aria-busy={ocupado}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: quieto ? 0 : 0.14 }}
      onKeyDown={(e) => {
        if (!menu) onKeyDown?.(e);
      }}
    >
      <div className="visor-fondo" data-tema="grafito" aria-hidden="true" />
      <div className="visor-img-barra" data-tema="grafito" onFocus={alMostrarBarra} onClick={(e) => e.stopPropagation()}>
        <span className="visor-img-icono" aria-hidden="true">
          {icono}
        </span>
        <div className="visor-img-info">
          {ruta ? (
            <Tooltip texto={ruta} lado="abajo">
              <span tabIndex={0} className="visor-img-nombre">
                {nombre}
              </span>
            </Tooltip>
          ) : (
            <span className="visor-img-nombre">{nombre}</span>
          )}
          {detalle ? <div className="visor-img-detalle">{detalle}</div> : null}
        </div>
        <div className="visor-img-acciones" role="group" aria-label={t("visor.accionesGrupo")}>
          {acciones.map((a) => (
            <button key={a.clave} type="button" className="visor-img-ib" data-accion={a.clave} data-fallo={a.fallo ? "" : undefined} aria-label={a.aria ?? a.texto} data-tip={a.tip ?? a.texto} data-tip-abajo="" onClick={a.alElegir}>
              {a.icono}
            </button>
          ))}
          {mas.length ? (
            <button
              ref={botonMas}
              type="button"
              className="visor-img-ib"
              data-accion="mas"
              aria-haspopup="menu"
              aria-expanded={!!menu}
              aria-label={t("visor.mas")}
              data-tip={t("visor.mas")}
              data-tip-abajo=""
              onClick={() => {
                const r = botonMas.current!.getBoundingClientRect();
                setMenu({ x: r.right, y: r.bottom + 4, items: mas });
              }}
            >
              <Ellipsis size={18} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
          <button type="button" className="visor-img-ib" data-cerrar-visor aria-label={t("adjunto.cerrar")} data-tip={t("visor.cerrarTip")} data-tip-abajo="" onClick={alCerrar}>
            <X size={18} strokeWidth={2.2} aria-hidden="true" />
          </button>
        </div>
      </div>
      {children((x, y) => todas.length && setMenu({ x, y, items: todas }))}
      {aviso ? (
        <div className="visor-aviso" data-tema="grafito" role="alert">
          <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
          {aviso}
        </div>
      ) : null}
      {menu ? <Menu x={menu.x} y={menu.y} items={items} nivel="visor" alCerrar={() => setMenu(null)} className="visor-img-menu" tema="grafito" ariaLabel={t("visor.menuAria")} /> : null}
    </motion.div>,
    document.body,
  );
}
