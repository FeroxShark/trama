// La línea de tiempo del escenario de un worker: un punto por momento (./escenario-logica.ts), se toca y abre su detalle. Con pocos
// se reparten el ancho; con muchos la fila se corre de costado, con su punta a la vista mientras no se la haya movido para atrás.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Check, CircleHelp, CirclePause, Ellipsis, Eye, FlaskConical, GitCommitHorizontal, Hourglass, Image, type LucideIcon, MessageSquare, Pencil, Redo2, Search, Square, SquareTerminal, TriangleAlert, Users, Wrench, X } from "lucide-react";
import { t } from "../../i18n";
import { durCorta } from "../worker-datos";
import { fallosDe, rotulo, type ClaseMomento, type EstadoEscena, type Momento } from "./escenario-logica";

export const ICONO_MOMENTO: Record<ClaseMomento, LucideIcon> = {
  leer: Eye,
  mirar: Image,
  buscar: Search,
  cambiar: Pencil,
  guardar: GitCommitHorizontal,
  probar: FlaskConical,
  correr: SquareTerminal,
  delegar: Users,
  pensar: Ellipsis,
  mensaje: MessageSquare,
  otro: Wrench,
};

/** El punto del final, el que dice cómo quedó. */
export const ICONO_ESTADO: Record<Exclude<EstadoEscena, "trabajando">, LucideIcon> = { listo: Check, trabado: TriangleAlert, falla: X, frenado: Square, medias: CirclePause, siguio: Redo2, pide: CircleHelp, cola: Hourglass };
export const CLAVE_ESTADO = { listo: "esc.fin.listo", trabado: "esc.fin.trabado", falla: "esc.fin.falla", frenado: "esc.fin.frenado", medias: "estado.medias", siguio: "estado.siguio", pide: "esc.fin.pide", cola: "esc.fin.cola" } as const;

type Props = {
  momentos: readonly Momento[];
  estado: EstadoEscena;
  /** El momento abierto, por su `n`. */
  abierto: number | null;
  alAbrir: (m: Momento) => void;
  /** Desde dónde se cuentan las alturas de la corrida (ms). */
  cero: number | null;
  omitidos: number;
  /** A la derecha del título: «Sólo cambios» y la repetición. */
  controles: ReactNode;
  vacio: string | null;
};

export function LineaDeTiempo({ momentos, estado, abierto, alAbrir, cero, omitidos, controles, vacio }: Props) {
  const lista = useRef<HTMLOListElement>(null);
  // Pegada a la punta: sólo se corre sola si la persona no fue para atrás.
  const pegada = useRef(true);
  // Lo que ya estaba al abrir no se anima: recién lo que llega después.
  const [asentada, setAsentada] = useState(false);
  useEffect(() => {
    const c = requestAnimationFrame(() => setAsentada(true));
    return () => cancelAnimationFrame(c);
  }, []);
  const ultimo = momentos[momentos.length - 1];
  useLayoutEffect(() => {
    const el = lista.current;
    if (el && pegada.current) el.scrollLeft = el.scrollWidth;
  }, [momentos.length, ultimo?.ps.length, estado]);
  // Al cambiar el ancho (se abre un panel, se gira el celular) la punta sigue a la vista.
  useEffect(() => {
    const el = lista.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (pegada.current) el.scrollLeft = el.scrollWidth;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const alTeclear = (e: KeyboardEvent<HTMLOListElement>) => {
    const botones = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
    const i = botones.indexOf(e.target as HTMLButtonElement);
    const prox = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? botones.length - 1 : null;
    if (i < 0 || prox === null || !botones[prox]) return;
    e.preventDefault();
    botones[prox].focus();
  };

  // Trabajando, el último es «ahora»; terminado o frenado, al final va un punto que dice cómo quedó.
  const vive = estado === "trabajando";
  const Fin = estado === "trabajando" ? null : ICONO_ESTADO[estado];
  const foco = abierto ?? (Fin ? null : ultimo?.n);
  return (
    <section className="esc-linea" aria-label={t("esc.linea")}>
      <header>
        <h3>{t("esc.hecho")}</h3>
        {controles}
      </header>
      <ol
        ref={lista}
        data-asentada={asentada ? "" : undefined}
        onKeyDown={alTeclear}
        onScroll={(e) => {
          const el = e.currentTarget;
          pegada.current = el.scrollWidth - el.scrollLeft - el.clientWidth < 8;
        }}
      >
        {omitidos > 0 ? <li className="esc-omit">{t("wk.anteriores", { n: omitidos })}</li> : null}
        {vacio ? <li className="esc-omit">{vacio}</li> : null}
        {momentos.map((m, i) => {
          const ahora = vive && i === momentos.length - 1;
          const Icono = ICONO_MOMENTO[m.clase];
          const fallos = fallosDe(m);
          const nombre = rotulo(m, ahora);
          const falla = fallos ? (fallos === 1 ? t("esc.fallo1") : t("esc.falloN", { n: fallos })) : null;
          const seg = m.ps.reduce((a, p) => a + (p.dur ?? 0), 0);
          const desde = cero !== null && m.ps[0].t !== null ? Math.max(0, m.ps[0].t - cero) : null;
          return (
            <li key={m.n} data-ahora={ahora ? "" : undefined} data-mal={fallos ? "" : undefined}>
              <button
                type="button"
                data-momento={m.n}
                data-clase={m.clase}
                aria-pressed={abierto === m.n}
                tabIndex={foco === undefined || foco === null || foco === m.n ? 0 : -1}
                data-tip={desde !== null && seg >= 1000 ? t("wk.tiraTip", { d: durCorta(seg), a: durCorta(desde) }) : undefined}
                onClick={() => alAbrir(m)}
              >
                <span className="esc-nodo">
                  {fallos ? <X size={14} strokeWidth={2.6} aria-hidden="true" /> : <Icono size={14} strokeWidth={2} aria-hidden="true" />}
                </span>
                <span className="esc-rot">{nombre}</span>
                {falla ? <span className="esc-rot-mal">{falla}</span> : null}
              </button>
            </li>
          );
        })}
        {Fin && estado !== "trabajando" ? (
          <li className="esc-fin" data-estado={estado} data-ahora="">
            <span className="esc-nodo">
              <Fin size={14} strokeWidth={2.4} aria-hidden="true" />
            </span>
            <span className="esc-rot">{t(CLAVE_ESTADO[estado])}</span>
          </li>
        ) : null}
      </ol>
    </section>
  );
}
