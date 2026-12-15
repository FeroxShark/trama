// La bandeja de proyectos de arriba de la lista de chats (tablero #2988, encargo 6): «Todos N» y una ficha redonda por proyecto, con su logo.
// Un clic en una ficha deja en la lista sólo los chats de ese proyecto (el mismo filtro de siempre: lo guarda `Barra`, no esta bandeja) y la
// ficha se estira en una cápsula con el nombre; otro clic en ella, o en «Todos», lo quita. Un solo alto de Tab: las flechas pasan de una
// ficha a otra. La lógica (estado, cuentas, orden, iniciales) vive en `bandeja-proyectos-logica.ts`.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Folders, Hand, Home, X } from "lucide-react";
import { GENERAL } from "../datos/contrato";
import { OTRAS } from "./claude-code";
import { inicialesBandeja, totalChats, type FichaBandeja } from "./bandeja-proyectos-logica";
import { armarArrastreBandeja } from "./arrastre-bandeja";
import { descartar, useIconos } from "./Logo";
import { tono } from "./logo-logica";
import { useIdioma } from "../i18n/react";
import { t } from "../i18n";
import "./bandeja-proyectos.css";

/** Lo que se espera con el mouse encima antes de mostrar el globo; con el teclado sale al llegar. */
const DEMORA_GLOBO_MS = 150;

type Props = {
  fichas: readonly FichaBandeja[];
  /** El proyecto que filtra la lista (el mismo estado de siempre), o `null`. */
  filtro: string | null;
  nombreDe: (proyecto: string) => string;
  /** Elegir un proyecto, o quitar el filtro si ya era el elegido. */
  alElegir: (proyecto: string) => void;
  alTodos: () => void;
  /** Clic derecho (o la tecla de menú) en una ficha: el mismo menú de proyecto que abría la cabecera del proyecto en la lista. */
  alMenu?: (proyecto: string, e: MouseEvent<HTMLElement>) => void;
  /**
   * Arrastrar (`arrastre-bandeja.ts`): reordenar los proyectos arrastrando su ficha y mover un chat soltándolo sobre una. Sin esto la bandeja
   * sólo se hace clic. `lista`: el elemento de donde salen los chats.
   */
  arrastre?: {
    raiz: () => HTMLElement | null;
    lista: HTMLElement | null;
    proyectoDe: (sid: string) => string | undefined;
    alReordenar: (proyecto: string, junto: string, antes: boolean) => void;
    alMoverChat: (sid: string, proyecto: string) => void;
    alArrastrar?: (si: boolean) => void;
  };
};

const chatsTxt = (n: number) => (n === 1 ? t("bandejaProyectos.chats1") : t("bandejaProyectos.chatsN", { n }));
const esperanTxt = (n: number) => (n === 1 ? t("bandejaProyectos.esperan1") : t("bandejaProyectos.esperanN", { n }));
const estadoTxt = (f: FichaBandeja) => t(`bandejaProyectos.estado.${f.estado}`);

type Globo = { texto: string; x: number; y: number; visible: boolean };

export function BandejaProyectos({ fichas, filtro, nombreDe, alElegir, alTodos, alMenu, arrastre }: Props) {
  useIdioma();
  const iconos = useIconos();
  const raiz = useRef<HTMLDivElement>(null);
  const [foco, setFoco] = useState(0);
  const [globo, setGlobo] = useState<Globo>({ texto: "", x: 0, y: 0, visible: false });
  const demora = useRef(0);

  const iniciales = useMemo(
    () => inicialesBandeja(fichas.map((f) => ({ proyecto: f.proyecto, nombre: nombreDe(f.proyecto), logo: !!iconos?.[f.proyecto] || f.proyecto === GENERAL || f.proyecto === OTRAS }))),
    [fichas, iconos, nombreDe],
  );

  // El índice 0 es «Todos»; la ficha elegida es el único alto de Tab (o «Todos», sin filtro).
  const elegido = filtro === null ? 0 : fichas.findIndex((f) => f.proyecto === filtro) + 1;
  const tab = foco >= 0 && foco <= fichas.length ? foco : elegido;

  const ocultar = useCallback(() => {
    window.clearTimeout(demora.current);
    setGlobo((g) => (g.visible ? { ...g, visible: false } : g));
  }, []);
  useEffect(() => () => window.clearTimeout(demora.current), []);

  const mostrar = (el: HTMLElement, texto: string, ya: boolean) => {
    window.clearTimeout(demora.current);
    const poner = () => {
      const r = el.getBoundingClientRect();
      setGlobo({ texto, x: Math.max(8, Math.round(r.left)), y: Math.round(r.bottom + 6), visible: true });
    };
    if (ya) poner();
    else demora.current = window.setTimeout(poner, DEMORA_GLOBO_MS);
  };
  const globoDe = (f: FichaBandeja) => t("bandejaProyectos.globo", { nombre: nombreDe(f.proyecto), estado: estadoTxt(f), chats: chatsTxt(f.chats) });
  const oyentes = (i: number, texto: string) => ({
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => e.pointerType === "mouse" && mostrar(e.currentTarget, texto, false),
    onPointerLeave: ocultar,
    // Con el teclado el globo sale al llegar; con un clic de mouse (foco sin `:focus-visible`) no hace falta.
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      setFoco(i);
      if (e.currentTarget.matches(":focus-visible")) mostrar(e.currentTarget, texto, true);
    },
    onBlur: ocultar,
  });

  // Los oyentes duran lo que dure la bandeja y usan la última versión de lo que pasa por `arrastre`.
  const ultimoArrastre = useRef(arrastre);
  ultimoArrastre.current = arrastre;
  const lista = arrastre?.lista ?? null;
  useEffect(() => {
    const el = raiz.current;
    if (!el || !lista) return;
    return armarArrastreBandeja(el, {
      raiz: () => ultimoArrastre.current?.raiz() ?? null,
      lista: () => lista,
      proyectoDe: (sid) => ultimoArrastre.current?.proyectoDe(sid),
      alReordenar: (p, j, a) => ultimoArrastre.current?.alReordenar(p, j, a),
      alMoverChat: (sid, p) => ultimoArrastre.current?.alMoverChat(sid, p),
      alArrastrar: (si) => {
        ocultar();
        ultimoArrastre.current?.alArrastrar?.(si);
      },
    });
  }, [lista, ocultar]);

  // La ficha sobre la que está un chat que se arrastra (`data-destino`, la pone `arrastre-bandeja.ts` o `arrastre.ts`): su globo dice qué pasa al soltar.
  const nombreRef = useRef(nombreDe);
  nombreRef.current = nombreDe;
  useEffect(() => {
    const el = raiz.current;
    if (!el) return;
    const ver = () => {
      const f = el.querySelector<HTMLElement>("[data-ficha][data-destino]");
      const p = f?.dataset.ficha;
      if (f && p) mostrar(f, t("bandejaProyectos.moverA", { nombre: nombreRef.current(p) }), true);
      else ocultar();
    };
    const mo = new MutationObserver(ver);
    mo.observe(el, { attributes: true, attributeFilter: ["data-destino"], subtree: true });
    return () => mo.disconnect();
    // `mostrar` sólo usa refs y el estado del globo: su identidad no cambia lo que hace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ocultar]);

  const mover = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") return ocultar();
    const total = fichas.length + 1;
    const desde = tab;
    const a =
      e.key === "ArrowRight" || e.key === "ArrowDown" ? Math.min(total - 1, desde + 1) : e.key === "ArrowLeft" || e.key === "ArrowUp" ? Math.max(0, desde - 1) : e.key === "Home" ? 0 : e.key === "End" ? total - 1 : null;
    if (a === null) return;
    e.preventDefault();
    setFoco(a);
    raiz.current?.querySelectorAll<HTMLElement>("[data-bp]")[a]?.focus();
  };

  return (
    <>
      <div ref={raiz} className="bandeja-proy" role="group" aria-label={t("bandejaProyectos.aria")} onKeyDown={mover} onScroll={ocultar}>
        <button
          type="button"
          data-bp=""
          className="capsula bp-todos"
          data-alto="boton"
          tabIndex={tab === 0 ? 0 : -1}
          aria-pressed={filtro === null}
          aria-label={t("bandejaProyectos.todosAria", { chats: chatsTxt(totalChats(fichas)) })}
          onClick={alTodos}
          onFocus={() => setFoco(0)}
        >
          {t("bandejaProyectos.todos")}
          <span className="bp-n">{totalChats(fichas)}</span>
        </button>
        {fichas.map((f, k) => {
          const i = k + 1;
          const nombre = nombreDe(f.proyecto);
          const elegida = filtro === f.proyecto;
          const aria =
            f.esperan > 0
              ? t("bandejaProyectos.fichaAriaEsperan", { nombre, estado: estadoTxt(f), chats: chatsTxt(f.chats), esperan: esperanTxt(f.esperan) })
              : t("bandejaProyectos.fichaAria", { nombre, estado: estadoTxt(f), chats: chatsTxt(f.chats) });
          const logo: ReactNode = <Logo ficha={f} src={iconos?.[f.proyecto]} inicial={iniciales[f.proyecto]} />;
          return (
            <button
              key={f.proyecto}
              type="button"
              data-bp=""
              data-ficha={f.proyecto}
              data-fijo={f.proyecto === GENERAL ? "" : undefined}
              className="bp-ficha"
              data-estado={f.estado}
              data-elegida={elegida ? "" : undefined}
              tabIndex={tab === i ? 0 : -1}
              aria-pressed={elegida}
              aria-label={aria}
              onClick={() => alElegir(f.proyecto)}
              onContextMenu={alMenu ? (e) => { ocultar(); alMenu(f.proyecto, e); } : undefined}
              {...oyentes(i, globoDe(f))}
            >
              {logo}
              {elegida ? <span className="bp-nombre">{nombre}</span> : null}
              {f.esperan > 0 ? (
                <span className="bp-marca" aria-hidden="true">
                  <Hand size={10} strokeWidth={2.4} />
                  {f.esperan}
                </span>
              ) : null}
              {elegida ? <X className="bp-quitar" size={12} strokeWidth={2.2} aria-hidden="true" /> : null}
            </button>
          );
        })}
        {/* Dónde cae la ficha que se arrastra: la ubica `arrastre-bandeja.ts`, sin render. */}
        <span className="bp-linea" aria-hidden="true" />
      </div>
      {createPortal(
        <div className="bandeja-globo" role="tooltip" data-visible={globo.visible && globo.texto ? "" : undefined} style={{ left: globo.x, top: globo.y }}>
          {globo.texto}
        </div>,
        document.body,
      )}
    </>
  );
}

/** El logo del proyecto, redondo: su ícono, el del home, o su inicial sobre un color que sale del nombre (siempre el mismo). */
function Logo({ ficha, src, inicial }: { ficha: FichaBandeja; src: string | undefined; inicial: string | undefined }) {
  const p = ficha.proyecto;
  if (p === GENERAL)
    return (
      <span className="bp-logo" data-neutro="" aria-hidden="true">
        <Home size={16} strokeWidth={2} />
      </span>
    );
  if (p === OTRAS)
    return (
      <span className="bp-logo" data-neutro="" aria-hidden="true">
        <Folders size={16} strokeWidth={2} />
      </span>
    );
  if (src) return <img className="bp-logo" src={src} alt="" draggable={false} onError={() => descartar(p)} />;
  return (
    <span className="bp-logo" style={{ background: tono(p) }} aria-hidden="true">
      {inicial}
    </span>
  );
}
