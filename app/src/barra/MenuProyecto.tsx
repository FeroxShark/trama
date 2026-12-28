// El menú que se abre al costado de la barra al tocar un proyecto quieto de «Demás proyectos», en la computadora: sus chats más nuevos,
// «+» para uno nuevo y «Ver todos los chats» (abre la carpeta en la lista, lo que antes hacía tocar la fila). En el celular no existe.
// Foco, teclado y cierre, como el menú del clic derecho (`Menu.tsx`). La prueba `tests/menu-proyecto.test.ts`.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, ChevronRight, Plus } from "lucide-react";
import { locale, t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import type { Pintor } from "../reloj";
import { soloCierra } from "../toque-afuera";
import { MarcaModelo } from "../ui/MarcaModelo";
import { marcaModelo } from "../ui/marca-modelo";
import { ocultoDe } from "./grupos-logica";
import type { EntradaPlana } from "./lista-plana-logica";
import { useAncla } from "./Menu";
import { Reloj, tareaDe } from "./piezas";
import "./menu-proyecto.css";

/** Cuántos chats entran en el menú; el resto, en «Ver todos los chats». */
export const TOPE_CHATS = 6;
const MARGEN = 8;
/** El aire entre la barra y el menú. */
const SEPARA = 10;
const DIA = 86400;

export type ChatMenu = {
  clave: string;
  /** El líder (sid) o, en un chat sin líder, el worker. */
  id: string;
  lider: boolean;
  titulo: string;
  modelo: string | null;
  effort: string | null;
  cuando: number;
  /** Lo que ese chat no puede callar, con su palabra. */
  senal: "fallo" | "espera" | "integrar" | null;
};

/** Los chats del menú: del más nuevo al más viejo (aunque en la lista estén ordenados a mano), hasta el tope. */
export function chatsDelMenu(frias: readonly EntradaPlana[], marcas: { resueltos?: ReadonlySet<string>; integrar: ReadonlySet<string> }, tope = TOPE_CHATS): ChatMenu[] {
  return [...frias]
    .sort((a, b) => b.reciente - a.reciente)
    .flatMap((e): ChatMenu[] => {
      const l = e.rama.lider;
      const it = e.rama.vivas[0];
      if (!l && !it) return [];
      const o = ocultoDe([e], marcas);
      const senal = o.murieron || o.fallaron ? "fallo" : o.esperan ? "espera" : o.integrar ? "integrar" : null;
      return [
        {
          clave: e.clave,
          id: l ? l.id : it!.h.id,
          lider: !!l,
          titulo: l ? l.nombre || tr("lider.sesionJefe") : it!.h.titulo || tareaDe(it!.h),
          modelo: (l ? l.modelo : it!.h.modelo)?.trim() || null,
          effort: (l ? l.effort : it!.h.effort) ?? null,
          cuando: e.reciente,
          senal,
        },
      ];
    })
    .slice(0, tope);
}

/** «hace 5 min», «ayer», «hace 12 días» y, pasado el mes, la fecha («2 dic»). */
export const pintorDias =
  (desde: number): Pintor =>
  (ahora) => {
    const d = Math.max(0, ahora - desde);
    if (d < 60) return { texto: tr("tiempo.haceMenos"), en: 60 - d };
    if (d < 3600) return { texto: tr("tiempo.haceM", { n: Math.floor(d / 60) }), en: 60 - (d % 60) };
    if (d < DIA) return { texto: tr("tiempo.haceH", { n: Math.floor(d / 3600) }), en: 3600 - (d % 3600) };
    if (d < 2 * DIA) return { texto: tr("tiempo.ayer"), en: 2 * DIA - d };
    if (d < 30 * DIA) return { texto: tr("menuProy.haceDias", { n: Math.floor(d / DIA) }), en: DIA - (d % DIA) };
    return { texto: new Date(desde * 1000).toLocaleDateString(locale(), { day: "numeric", month: "short" }).replace(/\./g, "").replace(/ de /g, " "), en: Infinity };
  };

type Caja = { left: number; right: number; top: number; width: number };

/**
 * Dónde va: al costado de la barra, del lado de adentro de la ventana, con el primer chat a la altura de la fila. Nunca se sale de la
 * pantalla. `lado` es hacia dónde se abre.
 */
export function ubicarMenu(
  barra: Caja,
  fila: { top: number },
  menu: { ancho: number; alto: number; cabecera: number },
  ventana: { ancho: number; alto: number },
): { lado: "der" | "izq"; left: number; top: number; velo: { left: number; right: number } } {
  const lado = barra.left + barra.width / 2 > ventana.ancho / 2 ? "izq" : "der";
  const x = lado === "der" ? barra.right + SEPARA : barra.left - SEPARA - menu.ancho;
  return {
    lado,
    left: Math.max(MARGEN, Math.min(x, ventana.ancho - menu.ancho - MARGEN)),
    top: Math.max(MARGEN, Math.min(fila.top - menu.cabecera, ventana.alto - menu.alto - MARGEN)),
    // Se oscurece el resto de la ventana, no la barra.
    velo: lado === "der" ? { left: barra.right, right: 0 } : { left: 0, right: Math.max(0, ventana.ancho - barra.left) },
  };
}

/**
 * Qué hace una tecla con el foco en el menú: cerrar (Esc, Tab o la flecha que apunta a la barra) o ir a otra opción (las flechas dan la
 * vuelta; Inicio y Fin van a las puntas). `null`: no es del menú (Enter y Espacio son del botón con foco).
 */
export function teclaMenu(tecla: string, lado: "der" | "izq", actual: number, n: number): { cerrar: true } | { ir: number } | null {
  if (tecla === "Escape" || tecla === "Tab" || tecla === (lado === "izq" ? "ArrowRight" : "ArrowLeft")) return { cerrar: true };
  if (!n) return null;
  if (tecla === "ArrowDown") return { ir: (actual + 1) % n };
  if (tecla === "ArrowUp") return { ir: actual <= 0 ? n - 1 : actual - 1 };
  if (tecla === "Home") return { ir: 0 };
  if (tecla === "End") return { ir: n - 1 };
  return null;
}

/** Qué hace tocar el encabezado de un proyecto. El menú es sólo para uno quieto y plegado, en la computadora; en lo demás, lo de siempre. */
export function alTocarProyecto(v: { vivo: boolean; angosto: boolean; pliega: boolean; abierto: boolean }): "menu" | "plegar" | null {
  if (!v.pliega) return null;
  return !v.vivo && !v.angosto && !v.abierto ? "menu" : "plegar";
}

type Props = {
  id: string;
  /** La fila que lo abrió: ahí vuelve el foco. */
  ancla: HTMLElement;
  nombre: string;
  /** Cuántos chats tiene el proyecto, los mismos que dice la fila. */
  cuenta: string;
  chats: readonly ChatMenu[];
  estilo?: CSSProperties;
  /** `volver`: el foco vuelve a la fila (no si se tocó otra cosa de la barra). */
  alCerrar: (volver: boolean) => void;
  alAbrir: (chat: ChatMenu) => void;
  alNuevo?: () => void;
  alVerTodos: () => void;
};

/** Lo que pasa en el menú es del menú: en un portal, los eventos de React igual subirían a la lista (menú del clic derecho, arrastre). */
const quieto = (e: SyntheticEvent) => e.stopPropagation();

export function MenuProyecto({ id, ancla, nombre, cuenta, chats, estilo, alCerrar, alAbrir, alNuevo, alVerTodos }: Props) {
  useIdioma();
  const caja = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<ReturnType<typeof ubicarMenu> | null>(null);
  const cerrar = useRef(alCerrar);
  cerrar.current = alCerrar;

  // En cada dibujo: con datos nuevos la fila puede haberse movido o el menú cambiado de alto.
  useLayoutEffect(() => {
    const el = caja.current;
    if (!el) return;
    const zona = ancla.closest<HTMLElement>(".acople-zona")?.getBoundingClientRect();
    const fila = ancla.getBoundingClientRect();
    // Con Chats en la zona de abajo la «barra» es todo el ancho: ahí se apoya en la fila.
    const barra = zona && zona.width < innerWidth * 0.6 ? zona : fila;
    const lista = el.querySelector<HTMLElement>(".mp-lista");
    const nueva = ubicarMenu(barra, fila, { ancho: el.offsetWidth, alto: el.offsetHeight, cabecera: lista?.offsetTop ?? 0 }, { ancho: innerWidth, alto: innerHeight });
    setPos((v) => (v && JSON.stringify(v) === JSON.stringify(nueva) ? v : nueva));
  });

  // Recién con el lugar puesto se ve, y sólo entonces puede tomar el foco: el primer chat.
  const puesto = pos !== null;
  useLayoutEffect(() => {
    if (!puesto) return;
    const el = caja.current;
    (el?.querySelector<HTMLElement>('.mp-lista [role="menuitem"]') ?? el?.querySelector<HTMLElement>('[role="menuitem"]'))?.focus({ preventScroll: true });
  }, [puesto]);

  useAncla(ancla, caja, () => cerrar.current(false));
  useEffect(() => {
    const afuera = (e: Event) => {
      const t = e.target as Element;
      // La fila cierra con su propio clic, y el velo con el suyo (cerrando antes, el clic caería en lo de abajo).
      if (caja.current?.contains(t) || ancla.contains(t) || t.classList?.contains("mp-velo")) return;
      soloCierra(e);
      cerrar.current(false);
    };
    const fuera = () => cerrar.current(false);
    document.addEventListener("pointerdown", afuera, true);
    window.addEventListener("blur", fuera);
    window.addEventListener("resize", fuera);
    return () => {
      document.removeEventListener("pointerdown", afuera, true);
      window.removeEventListener("blur", fuera);
      window.removeEventListener("resize", fuera);
    };
  }, [ancla]);

  const tecla = (e: KeyboardEvent) => {
    // Nada de lo que pasa en el menú llega a la barra (j/k, Esc, Enter).
    e.stopPropagation();
    const ops = [...(caja.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const que = teclaMenu(e.key, pos?.lado ?? "der", ops.indexOf(document.activeElement as HTMLElement), ops.length);
    if (!que) return;
    // Tab no se frena: con el foco ya de vuelta en la fila, sigue desde ahí.
    if (e.key !== "Tab") e.preventDefault();
    if ("cerrar" in que) alCerrar(true);
    else ops[que.ir]?.focus();
  };

  const tapar = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const total = `${cuenta} ${tr(cuenta === "1" ? "menuProy.chat" : "menuProy.chats")}`;

  return createPortal(
    <>
      <div
        className="mp-velo"
        aria-hidden="true"
        style={pos?.velo}
        onPointerDown={quieto}
        onMouseDown={tapar}
        onClick={(e) => {
          e.stopPropagation();
          alCerrar(true);
        }}
        onContextMenu={(e) => {
          tapar(e);
          alCerrar(true);
        }}
      />
      <div
        ref={caja}
        id={id}
        className="mp-menu"
        role="menu"
        tabIndex={-1}
        aria-label={`${nombre}, ${total}`}
        data-lado={pos?.lado}
        style={{ ...estilo, left: pos?.left ?? 0, top: pos?.top ?? 0, visibility: pos ? undefined : "hidden" }}
        onKeyDown={tecla}
        onClick={quieto}
        onPointerDown={quieto}
        onContextMenu={tapar}
      >
        <div className="mp-cab" role="presentation">
          <span className="mp-nombre">{nombre}</span>
          <span className="mp-cuenta" aria-hidden="true">{cuenta}</span>
          {alNuevo ? (
            <button type="button" role="menuitem" tabIndex={-1} className="mp-nuevo" aria-label={tr("barra.nuevaEn", { p: nombre })} data-tip={tr("barra.nuevaEn", { p: nombre })} onClick={alNuevo}>
              <Plus size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {chats.length ? (
          <div className="mp-lista" role="presentation">
            {chats.map((c) => (
              <Chat key={c.clave} c={c} alAbrir={alAbrir} />
            ))}
          </div>
        ) : (
          <p className="mp-vacio">{tr("menuProy.vacio")}</p>
        )}
        <button type="button" role="menuitem" tabIndex={-1} className="mp-todos" onClick={alVerTodos}>
          {tr("menuProy.verTodos")}
          <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </>,
    document.body,
  );
}

const SENAL = { fallo: "estado.fallo", espera: "estado.decision", integrar: "riel.res.integrar" } as const;

function Chat({ c, alAbrir }: { c: ChatMenu; alAbrir: (c: ChatMenu) => void }) {
  const marca = marcaModelo(c.modelo, c.effort);
  const cuando = useMemo(() => (c.cuando > 0 ? pintorDias(c.cuando) : null), [c.cuando]);
  return (
    <button type="button" role="menuitem" tabIndex={-1} className="mp-chat" data-chat={c.id} onClick={() => alAbrir(c)}>
      <span className="mp-logo" aria-hidden="true">
        {marca ? <MarcaModelo modelo={c.modelo} effort={c.effort} parte="logo" /> : null}
      </span>
      <span className="mp-texto">
        <span className="mp-titulo">{c.titulo}</span>
        <span className="mp-datos">
          {marca ? <span>{marca.nombre}</span> : null}
          {cuando ? <Reloj pintor={cuando} /> : null}
          {c.senal ? <span className="mp-senal" data-senal={c.senal}>{tr(SENAL[c.senal])}</span> : null}
        </span>
      </span>
      <ChevronRight className="mp-flecha" size={15} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
