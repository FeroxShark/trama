// Las piezas de «menos texto y más apoyo visual» (~/diseno): anillo de porcentaje, pastilla de estado, tooltip y ⓘ. Sin textos propios
// salvo el nombre del ⓘ. La lógica sin React está en apoyo-logica.ts; los estilos, en apoyo-estilos.css.
import { Info as IcInfo } from "lucide-react";
import {
  cloneElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentType,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { CON_ACCION, controlTip, hayTexto, tonoAuto, toqueLargo, ubicar, type Lado, type Tono } from "./apoyo-logica";
import "./apoyo-estilos.css";

export type { Lado, Tono };

// --- Anillo ---------------------------------------------------------------

const TRAZO = { 16: 2.5, 24: 3, 40: 4 } as const;

/**
 * Porcentaje como anillo. `fraccion` de 0 a 1 (`null`: sin dato, sólo la pista). La cifra la pasa quien lo usa como `children`:
 * adentro (por default en el de 40) o al lado. `etiqueta` es lo que lee el lector de pantalla; sin ella el anillo es decorativo
 * y alcanza con la cifra escrita.
 */
export function Anillo({
  fraccion,
  tamano = 24,
  tono = "auto",
  donde,
  etiqueta,
  children,
  className,
}: {
  fraccion: number | null;
  tamano?: 16 | 24 | 40;
  tono?: Tono | "auto";
  donde?: "adentro" | "lado";
  etiqueta?: string;
  children?: ReactNode;
  className?: string;
}) {
  const f = fraccion === null || !Number.isFinite(fraccion) ? null : Math.min(1, Math.max(0, fraccion));
  const trazo = TRAZO[tamano];
  const circulo = { cx: tamano / 2, cy: tamano / 2, r: (tamano - trazo) / 2, strokeWidth: trazo, pathLength: 100 };
  const adentro = (donde ?? (tamano === 40 ? "adentro" : "lado")) === "adentro";
  return (
    <span className={`apoyo-anillo ${className ?? ""}`} data-tono={tono === "auto" ? tonoAuto(f) : tono} data-tamano={tamano} data-adentro={adentro || undefined}>
      <span className="apoyo-anillo-dibujo" {...(etiqueta ? { role: "img", "aria-label": etiqueta } : { "aria-hidden": true })}>
        <svg viewBox={`0 0 ${tamano} ${tamano}`} aria-hidden>
          <circle className="apoyo-anillo-pista" {...circulo} />
          {/* Con 0 no se dibuja: la punta redonda dejaría un punto. */}
          {f ? <circle className="apoyo-anillo-arco" {...circulo} strokeDasharray={`${f * 100} 100`} /> : null}
        </svg>
      </span>
      {children !== undefined && children !== null ? <span className="apoyo-anillo-cifra">{children}</span> : null}
    </span>
  );
}

// --- Pastilla -------------------------------------------------------------

/** El ícono de una `Pastilla`: uno de Lucide o un componente SVG propio (el logo de un motor), que puede ignorar estas props. */
export type IconoPastilla = ComponentType<{ size?: number; strokeWidth?: number; "aria-hidden"?: boolean }>;

type PastillaProps = {
  icono: IconoPastilla;
  tono?: Tono;
  contador?: number | string;
  children?: ReactNode;
  ref?: Ref<HTMLElement>;
} & Omit<ButtonHTMLAttributes<HTMLElement>, "children">;

/**
 * Un estado: ícono + palabra o número (nunca sólo color). Con `onClick` es un botón (acepta `aria-pressed` para un filtro).
 * Pasa al elemento lo que reciba, así puede ir adentro de un `Tooltip`.
 */
export function Pastilla({ icono: Icono, tono = "neutro", contador, children, className, ref, ...r }: PastillaProps) {
  const comun = { ...r, className: `apoyo-pastilla ${className ?? ""}`, "data-tono": tono };
  const adentro = (
    <>
      <Icono size={14} strokeWidth={2} aria-hidden />
      {children !== undefined && children !== null ? <span className="apoyo-pastilla-txt">{children}</span> : null}
      {contador !== undefined ? <b className="apoyo-pastilla-n">{contador}</b> : null}
    </>
  );
  return r.onClick ? (
    <button type="button" {...comun} ref={ref as Ref<HTMLButtonElement>}>
      {adentro}
    </button>
  ) : (
    <span {...comun} ref={ref as Ref<HTMLSpanElement>}>
      {adentro}
    </span>
  );
}

// --- Tooltip --------------------------------------------------------------

/** Lo que dura la salida (la misma cifra que `--apoyo-sale` de apoyo-estilos.css). */
const SALE_MS = 80;

interface Disparador {
  ref?: Ref<HTMLElement>;
  "aria-describedby"?: string;
  onPointerEnter?: (e: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: (e: PointerEvent<HTMLElement>) => void;
  onPointerDown?: (e: PointerEvent<HTMLElement>) => void;
  onPointerMove?: (e: PointerEvent<HTMLElement>) => void;
  onPointerUp?: (e: PointerEvent<HTMLElement>) => void;
  onPointerCancel?: (e: PointerEvent<HTMLElement>) => void;
  onContextMenu?: (e: MouseEvent<HTMLElement>) => void;
  onClickCapture?: (e: MouseEvent<HTMLElement>) => void;
  "data-con-tip"?: string;
  onFocus?: (e: FocusEvent<HTMLElement>) => void;
  onBlur?: (e: FocusEvent<HTMLElement>) => void;
  onClick?: (e: MouseEvent<HTMLElement>) => void;
}

/**
 * La burbuja de ayuda de un elemento. Con el dedo sale manteniendo apretado (sin disparar el clic) y, si el hijo no hace nada al
 * tocarlo, también con un toque; se va sola o al tocar afuera. `children` es UN elemento del DOM (o una `Pastilla`) que reciba eventos; si no se llega con
 * Tab, ponerle `tabIndex={0}`. `alClic`: el clic la abre en vez de cerrarla (lo usa `Info`). `alPaso`: la burbuja no atrapa el mouse
 * (filas de una lista: taparía a la vecina). Sin texto no hay burbuja; el hijo queda en el mismo lugar del árbol, así no se remonta
 * cuando el texto aparece.
 */
export function Tooltip({ texto, lado = "arriba", alClic, alPaso, children }: { texto: ReactNode; lado?: Lado; alClic?: boolean; alPaso?: boolean; children: ReactElement }) {
  const id = useId();
  const [estado, setEstado] = useState({ abierto: false, instante: false });
  const [control] = useState(() => controlTip((abierto, instante) => setEstado({ abierto, instante })));
  const [destino, setDestino] = useState<Element | null>(null);
  const disparador = useRef<HTMLElement | null>(null);
  const burbuja = useRef<HTMLDivElement>(null);
  const hijo = children.props as Disparador;

  useEffect(() => setDestino(document.body), []);
  const [dedo] = useState(() =>
    toqueLargo(() => control.tocar()),
  );
  useEffect(
    () => () => {
      dedo.cancelar();
      control.soltar();
    },
    [control, dedo],
  );
  const hay = hayTexto(texto);
  useEffect(() => {
    if (!hay) control.cerrarYa();
  }, [hay, control]);

  // Adentro de un <dialog> modal, lo de afuera queda inerte: la burbuja se muda con su disparador.
  const anotar = (el: HTMLElement) => {
    disparador.current = el;
    setDestino(el.closest("dialog") ?? document.body);
  };

  useLayoutEffect(() => {
    const b = burbuja.current;
    const de = disparador.current;
    if (!b) return;
    if (!estado.abierto) {
      delete b.dataset.abierto;
      const fin = () => {
        if (b.matches(":popover-open")) b.hidePopover();
      };
      if (estado.instante) return fin();
      const r = setTimeout(fin, SALE_MS);
      return () => clearTimeout(r);
    }
    if (!de) return;
    b.dataset.abierto = "";
    if (!b.matches(":popover-open")) b.showPopover();
    const u = ubicar(de.getBoundingClientRect(), { ancho: b.offsetWidth, alto: b.offsetHeight }, { ancho: innerWidth, alto: innerHeight }, lado);
    b.style.left = `${u.x}px`;
    b.style.top = `${u.y}px`;
    b.style.transformOrigin = `${u.origen}px ${u.lado === "arriba" ? "100%" : "0"}`;
  }, [estado, destino, lado, texto]);

  useEffect(() => {
    if (!estado.abierto) return;
    const afuera = (e: Event) => !burbuja.current?.contains(e.target as Node);
    // En captura sobre `window`: Esc cierra la burbuja antes de que lo vea el modal de atrás.
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !control.escape()) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const tocar = (e: Event) => {
      if (afuera(e) && !disparador.current?.contains(e.target as Node)) control.cerrarYa();
    };
    const correr = (e: Event) => {
      if (afuera(e)) control.cerrarYa();
    };
    const cambio = () => control.cerrarYa();
    addEventListener("keydown", tecla, true);
    addEventListener("pointerdown", tocar, true);
    addEventListener("scroll", correr, true);
    addEventListener("resize", cambio);
    return () => {
      removeEventListener("keydown", tecla, true);
      removeEventListener("pointerdown", tocar, true);
      removeEventListener("scroll", correr, true);
      removeEventListener("resize", cambio);
    };
  }, [estado.abierto, control]);

  const props: Disparador = {
    "aria-describedby": [hijo["aria-describedby"], id].filter(Boolean).join(" "),
    onPointerEnter(e) {
      hijo.onPointerEnter?.(e);
      if (e.pointerType === "touch") return;
      anotar(e.currentTarget);
      control.entrar();
    },
    onPointerLeave(e) {
      hijo.onPointerLeave?.(e);
      if (e.pointerType !== "touch") control.salir();
    },
    onPointerDown(e) {
      hijo.onPointerDown?.(e);
      if (alClic) return;
      control.cerrarYa();
      if (e.pointerType !== "touch" || !e.isPrimary) return;
      anotar(e.currentTarget);
      dedo.apretar(e.clientX, e.clientY);
    },
    onFocus(e) {
      hijo.onFocus?.(e);
      if (!e.currentTarget.matches(":focus-visible")) return;
      anotar(e.currentTarget);
      control.abrirYa();
    },
    onBlur(e) {
      hijo.onBlur?.(e);
      control.cerrarYa();
    },
  };
  // El ⓘ (`alClic`) ya abre con un toque: no lleva nada de esto.
  if (!alClic)
    Object.assign(props, {
      // Así `barra/tooltip.ts` no le pone encima el menú de la fila al mantener apretado.
      "data-con-tip": "",
      onPointerMove(e) {
        hijo.onPointerMove?.(e);
        if (e.pointerType === "touch") dedo.mover(e.clientX, e.clientY);
      },
      onPointerUp(e) {
        hijo.onPointerUp?.(e);
        if (e.pointerType !== "touch" || !dedo.soltar()) return;
        if (!hijo.onClick && !e.currentTarget.closest(CON_ACCION)) control.tocar();
      },
      onPointerCancel(e) {
        hijo.onPointerCancel?.(e);
        dedo.cancelar();
      },
      onContextMenu(e) {
        if (!dedo.menu()) return hijo.onContextMenu?.(e);
        e.preventDefault();
        e.stopPropagation();
      },
      onClickCapture(e) {
        if (!dedo.clic()) return hijo.onClickCapture?.(e);
        e.preventDefault();
        e.stopPropagation();
      },
    } satisfies Disparador);
  // El `onClick` sólo se toca si hace falta: ponérselo a una `Pastilla` sin él la volvería botón.
  if (alClic)
    props.onClick = (e) => {
      hijo.onClick?.(e);
      // Un ⓘ adentro de una fila clickeable no abre la fila.
      e.stopPropagation();
      anotar(e.currentTarget);
      control.abrirYa();
    };

  return (
    <>
      {cloneElement(children, hay ? props : {})}
      {hay && destino
        ? createPortal(
            // Siempre montada (cerrada no se ve): así `aria-describedby` tiene a qué apuntar desde el primer foco.
            <div
              ref={burbuja}
              id={id}
              role="tooltip"
              popover="manual"
              className="apoyo-tip"
              data-instante={estado.instante || undefined}
              data-al-paso={alPaso || undefined}
              // Con el dedo no hay «encima»: tocar la burbuja no le cambia el reloj.
              onPointerEnter={(e) => e.pointerType !== "touch" && control.entrar()}
              onPointerLeave={(e) => e.pointerType !== "touch" && control.salir()}
              // El portal hace burbujear los eventos al árbol de React: tocar la ayuda no es tocar la fila de atrás.
              onPointerDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {texto}
            </div>,
            destino,
          )
        : null}
    </>
  );
}

// --- Info -----------------------------------------------------------------

/** El ⓘ: la explicación que antes estaba escrita en pantalla. `etiqueta` cambia el nombre («Más información»). */
export function Info({ children, lado, etiqueta, className }: { children: ReactNode; lado?: Lado; etiqueta?: string; className?: string }) {
  return (
    <Tooltip texto={children} lado={lado} alClic>
      <button type="button" className={`apoyo-info ${className ?? ""}`} aria-label={etiqueta ?? t("comun.masInfo")}>
        <IcInfo size={14} strokeWidth={2} aria-hidden />
      </button>
    </Tooltip>
  );
}
