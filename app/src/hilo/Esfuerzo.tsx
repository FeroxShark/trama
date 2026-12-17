// El esfuerzo de un líder en la barra de la caja: una cápsula («high») que con un clic abre un menú corto con los niveles que el modelo
// permite (el actual con tilde y palabra), y debajo Ultracode (a la izquierda) y Fast (a la derecha). Flechas recorren, Enter elige, Esc cierra; la
// rueda sobre la cápsula sube o baja el nivel sin abrir. Sin niveles no se dibuja. Lo puro del menú (filas, foco) está en `esfuerzo-menu.ts`
// (`tests/esfuerzo-menu.test.ts`); el de la rueda, en `electron/esfuerzo-extras.ts` (`tests/esfuerzo-extras.test.ts`).
import { IconoEsfuerzo } from "../ui/MarcaModelo";
import { llenasDe } from "../ui/marca-modelo";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronUp, Clock, Workflow, Zap } from "lucide-react";
import { t } from "../i18n";
import type { ResultadoExtras } from "../datos/fuente";
import { acumularRueda, indiceDe, nivelEn, nivelPorPasos } from "../../electron/esfuerzo-extras";
import { filaInicial, filasEsfuerzo, hayEsfuerzo, moverFoco } from "./esfuerzo-menu";
import { colocar, type Opcion } from "./Selector";
import { Tooltip } from "../ui/apoyo";

type Props = {
  /** Los niveles del modelo, en su orden (`effortsOpciones`); sin niveles no se dibuja nada. */
  niveles: Opcion[];
  valor: string;
  alElegir: (id: string) => void;
  /** Lo elegido difiere de lo que usa el turno en curso (el tooltip dice cuál usa): reloj y «próx.» junto al valor, no sólo color. */
  pendiente?: string;
  /** Ultracode: sólo con un modelo oficial de Anthropic. Sin `alUltracode` no hay botón. */
  ultracode?: boolean;
  alUltracode?: (v: boolean) => Promise<ResultadoExtras>;
  /** Fast: sólo con un modelo que lo sirva (Opus, Fable). */
  fast?: boolean;
  alFast?: (v: boolean) => Promise<ResultadoExtras>;
  /** Para las capturas: nace abierto, y con un aviso de rechazo de Ultracode. */
  abierto?: boolean;
  avisoInicial?: string;
};

/** Cuánto tarda la rueda quieta en olvidar lo que llevaba acumulado (ms). */
const OLVIDO_RUEDA_MS = 350;

export function Esfuerzo({ niveles, valor, alElegir, pendiente, ultracode = false, alUltracode, fast = false, alFast, abierto: deEntrada = false, avisoInicial }: Props) {
  const [abierto, setAbierto] = useState(deEntrada);
  const [aviso, setAviso] = useState<string | null>(avisoInicial ?? null);
  const [ocupado, setOcupado] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const ids = useMemo(() => niveles.map((n) => n.id), [niveles]);
  const nivel = nivelEn(ids, indiceDe(ids, valor));
  const filas = useMemo(() => filasEsfuerzo(niveles, valor), [niveles, valor]);
  const etiqueta = t("comun.esfuerzo");

  // La rueda sobre el chip sube (hacia arriba) o baja el nivel sin abrirlo. Un oyente nativo, no `onWheel`: React los registra pasivos y no dejaría frenar el scroll.
  const ultimo = useRef({ ids, valor, alElegir });
  ultimo.current = { ids, valor, alElegir };
  useEffect(() => {
    const b = boton.current;
    if (!b) return;
    let acumulado = 0;
    let visto = 0;
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      const ahora = performance.now();
      if (ahora - visto > OLVIDO_RUEDA_MS) acumulado = 0;
      visto = ahora;
      // `deltaMode` 1 son líneas (algunos ratones): a píxeles.
      const r = acumularRueda(acumulado, e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY);
      acumulado = r.resto;
      const nuevo = nivelPorPasos(ultimo.current.ids, ultimo.current.valor, r.pasos);
      if (nuevo) {
        ultimo.current.valor = nuevo;
        ultimo.current.alElegir(nuevo);
      }
    };
    b.addEventListener("wheel", rueda, { passive: false });
    return () => b.removeEventListener("wheel", rueda);
  }, []);

  const cerrar = (conFoco = true) => {
    setAbierto(false);
    setAviso(null);
    if (conFoco) boton.current?.focus();
  };

  // Pegado a la cápsula (arriba si entra, si no abajo), y siguiéndolo si se hace scroll o cambia el tamaño.
  useLayoutEffect(() => {
    if (!abierto) return;
    const poner = () => {
      if (boton.current && menu.current) colocar(boton.current, menu.current);
    };
    poner();
    const alMover = (e: Event) => {
      if (e.target instanceof Node && menu.current?.contains(e.target)) return;
      poner();
    };
    window.addEventListener("resize", alMover);
    window.addEventListener("scroll", alMover, true);
    return () => {
      window.removeEventListener("resize", alMover);
      window.removeEventListener("scroll", alMover, true);
    };
  }, [abierto]);
  // Al abrir, el foco va al nivel puesto.
  useLayoutEffect(() => {
    if (!abierto) return;
    menu.current?.querySelectorAll<HTMLElement>('[role="option"]')[filaInicial(filas)]?.focus();
    // Sólo al abrir: elegir otro nivel cierra el menú.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abierto]);

  if (!hayEsfuerzo(niveles)) return null;

  const elegir = (id: string) => {
    if (id !== valor) alElegir(id);
    cerrar();
  };

  // Esc cierra (sin que llegue a la barra); las flechas recorren los niveles; Tab recorre lo del menú sin salirse de él.
  const teclaMenu = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      return cerrar();
    }
    const ops = [...(menu.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
    const en = ops.indexOf(document.activeElement as HTMLElement);
    // Enter elige el nivel con el foco (sin esperar al clic nativo del botón: así anda igual con cualquier teclado).
    if (e.key === "Enter" && en >= 0 && filas[en]) {
      e.preventDefault();
      return elegir(filas[en].id);
    }
    const a = en < 0 ? null : moverFoco(ops.length, en, e.key);
    if (a !== null) {
      e.preventDefault();
      ops[a]?.focus();
      return;
    }
    if (e.key !== "Tab") return;
    const f = [...(menu.current?.querySelectorAll<HTMLElement>('button:not(:disabled):not([role="option"])') ?? [])].filter((x) => !x.classList.contains("fondo"));
    if (!f.length) return;
    const k = f.indexOf(document.activeElement as HTMLElement);
    // Desde una fila de nivel (k < 0) Tab va al primer control que sigue y Mayús+Tab al último.
    const sig = k < 0 ? f[e.shiftKey ? f.length - 1 : 0] : f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length];
    e.preventDefault();
    sig?.focus();
  };

  /** Prende o apaga Ultracode o Fast: si Claude Code lo rechaza, queda como estaba y el popover dice por qué. */
  const cambiar = async (cual: "ultracode" | "fast") => {
    const f = cual === "ultracode" ? alUltracode : alFast;
    if (!f || ocupado) return;
    setOcupado(true);
    setAviso(null);
    const r = await f(!(cual === "ultracode" ? ultracode : fast)).catch((e: unknown) => ({ ok: false, motivo: e instanceof Error ? e.message : "" }) as ResultadoExtras);
    setOcupado(false);
    if (r.ok) return;
    setAviso(r.motivo ? t(cual === "ultracode" ? "esfuerzo.ultracodeNoMotivo" : "esfuerzo.fastNoMotivo", { motivo: r.motivo }) : t(cual === "ultracode" ? "esfuerzo.ultracodeNo" : "esfuerzo.fastNo"));
  };

  return (
    <div className="pick" data-esf-chip>
      <button
        ref={boton}
        type="button"
        className="pbtn esf-chip"
        data-ultra={ultracode ? "" : undefined}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={`${etiqueta}: ${nivel}${ultracode ? `, ${t("esfuerzo.ultracode")}` : ""}${fast ? `, ${t("esfuerzo.fast")}` : ""}${pendiente ? `, ${t("selector.pendienteEtiqueta")}` : ""}`}
        data-tip={[t("esfuerzo.chipTip", { nivel }), pendiente].filter(Boolean).join(" · ")}
        data-pendiente={pendiente ? "" : undefined}
        onClick={() => (abierto ? cerrar(false) : setAbierto(true))}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setAbierto(true);
          }
        }}
      >
        <IconoEsfuerzo llenas={llenasDe(nivel)} />
        <span className="esf-chip-n">{nivel}</span>
        {ultracode ? <Workflow className="esf-chip-ex" size={12} strokeWidth={2} aria-hidden="true" /> : null}
        {fast ? <Zap className="esf-chip-ex" size={12} strokeWidth={2} aria-hidden="true" /> : null}
        {pendiente ? (
          <span className="pbtn-pend" aria-hidden="true">
            <Clock size={11} strokeWidth={2.2} />
            <span className="pbtn-pend-t">{t("selector.proximo")}</span>
          </span>
        ) : null}
        <ChevronUp className="chev" size={12} strokeWidth={2} />
      </button>
      {abierto
        ? createPortal(
            <>
              <button type="button" className="fondo" tabIndex={-1} aria-label={t("comun.cerrarMenu")} onClick={() => cerrar(false)} />
              <div ref={menu} className="menu esf-pop" data-ultra={ultracode ? "" : undefined} role="dialog" aria-label={etiqueta} onKeyDown={teclaMenu}>
                <div className="esf-lista" role="listbox" aria-label={etiqueta}>
                  {filas.map((f) => (
                    <button key={f.id} type="button" role="option" className="op esf-fila" tabIndex={-1} aria-selected={f.actual} data-nivel-esf={f.id} onClick={() => elegir(f.id)}>
                      <span className="on1">
                        <IconoEsfuerzo llenas={f.llenas} />
                        <span className="on-n">{f.nombre}</span>
                      </span>
                      {f.desc ? <span className="md">{f.desc}</span> : null}
                      <Check className="ok" size={14} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  ))}
                </div>
                {alUltracode || alFast ? (
                  <div className="esf-pie">
                    {alUltracode ? (
                      <Tooltip texto={t("esfuerzo.ultracodeTip")}>
                        <button type="button" className="esf-tog" data-tipo="ultracode" aria-pressed={ultracode} aria-busy={ocupado || undefined} onClick={() => void cambiar("ultracode")}>
                          {ultracode ? <Check size={12} strokeWidth={2.4} aria-hidden="true" /> : <Workflow size={12} strokeWidth={2} aria-hidden="true" />}
                          {t("esfuerzo.ultracode")}
                        </button>
                      </Tooltip>
                    ) : null}
                    <span className="esp" />
                    {alFast ? (
                      <Tooltip texto={t("esfuerzo.fastTip")}>
                        <button type="button" className="esf-tog esf-tog-ico" data-tipo="fast" aria-pressed={fast} aria-busy={ocupado || undefined} aria-label={t("esfuerzo.fast")} onClick={() => void cambiar("fast")}>
                          <Zap size={16} strokeWidth={2} aria-hidden="true" />
                        </button>
                      </Tooltip>
                    ) : null}
                  </div>
                ) : null}
                {aviso ? (
                  <p className="esf-aviso" role="status">
                    {aviso}
                  </p>
                ) : null}
              </div>
            </>,
            document.body,
          )
        : null}
    </div>
  );
}
