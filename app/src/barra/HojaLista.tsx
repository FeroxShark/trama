// Una hoja que sube desde abajo sobre la lista del celular: el «⋯» (HojaMas.tsx) y lo que dice la píldora sin conexión (PildoraCelular.tsx).
// Sigue al dedo 1 a 1, se agarra a mitad de camino y sale de donde esté con la velocidad que traiga. El Atrás del teléfono la cierra a ella.
// Está siempre montada: lo de adentro (los avisos) decide solo si tiene algo para decir, y no puede perder lo que estaba contando.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { ChevronDown } from "lucide-react";
import { useAtrasHoja } from "../angosto";
import { t } from "../i18n";
import { MODO } from "../modo";
import { conResistencia, destinoHoja } from "./pildora-celular-logica";

type Props = {
  abierta: boolean;
  /** El título de la hoja, que es también su nombre para el lector de pantalla. */
  titulo: string;
  alCerrar: () => void;
  /** La agarraron mientras bajaba y la soltaron arriba. */
  alAbrir: () => void;
  /** Terminó de irse. */
  alIrse?: () => void;
  children: ReactNode;
};

const sinMovimiento = () => MODO.quieto || matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Lo que hay que mover el dedo para que sea arrastrar y no tocar. */
const UMBRAL = 8;

export function HojaLista({ abierta, titulo, alCerrar, alAbrir, alIrse, children }: Props) {
  const raiz = useRef<HTMLDivElement>(null);
  const hoja = useRef<HTMLElement>(null);
  const alto = useRef(1);
  const y = useMotionValue(0);
  const velo = useTransform(y, (v) => 1 - Math.min(1, Math.max(0, v / alto.current)));
  const [fuera, setFuera] = useState(!abierta);
  const vuelo = useRef<{ stop: () => void } | null>(null);
  const quien = useRef<HTMLElement | null>(null);
  useAtrasHoja(abierta, alCerrar);

  const medir = () => (alto.current = (hoja.current?.offsetHeight ?? 0) + 40);
  const seFue = useRef(alIrse);
  seFue.current = alIrse;
  const ir = (arriba: boolean, velocidad = 0) => {
    vuelo.current?.stop();
    medir();
    const listo = () => {
      if (arriba) return;
      setFuera(true);
      seFue.current?.();
    };
    if (sinMovimiento()) {
      // Sin deslizar: se funde (pildora-celular.css) y recién ahí se va.
      y.set(0);
      const reloj = setTimeout(listo, MODO.quieto || arriba ? 0 : 160);
      vuelo.current = { stop: () => clearTimeout(reloj) };
      return;
    }
    vuelo.current = animate(y, arriba ? 0 : alto.current, { type: "spring", bounce: 0, visualDuration: arriba ? 0.3 : 0.22, velocity: velocidad, onComplete: listo });
  };
  const primera = useRef(true);
  useLayoutEffect(() => {
    if (primera.current && !abierta) return void (primera.current = false);
    primera.current = false;
    if (abierta && fuera) {
      setFuera(false);
      y.set(sinMovimiento() ? 0 : medir());
    }
    ir(abierta);
  }, [abierta]);
  useEffect(() => () => vuelo.current?.stop(), []);

  // El foco entra a la hoja, lo de atrás queda quieto y al cerrar vuelve a quien la abrió.
  useEffect(() => {
    const caja = raiz.current;
    if (!abierta || !caja) return;
    quien.current = document.activeElement as HTMLElement | null;
    hoja.current?.focus({ preventScroll: true });
    const atras = [...(caja.parentElement?.children ?? [])].filter((n): n is HTMLElement => n instanceof HTMLElement && n !== caja && !n.classList.contains("hl"));
    for (const n of atras) n.inert = true;
    return () => {
      const suyo = caja.contains(document.activeElement);
      for (const n of atras) n.inert = false;
      if (suyo) quien.current?.focus({ preventScroll: true });
    };
  }, [abierta]);

  const mano = useRef({ ir, abierta, alCerrar, alAbrir });
  mano.current = { ir, abierta, alCerrar, alAbrir };
  useEffect(() => {
    const el = hoja.current;
    if (!el) return;
    let ini: { x: number; y: number; id: number; cab: boolean } | null = null;
    let base = 0;
    let mio = false;
    let ultimo = { y: 0, t: 0, v: 0 };
    const baja = (e: TouchEvent) => {
      const d = e.touches[0];
      ini = e.touches.length === 1 ? { x: d.clientX, y: d.clientY, id: d.identifier, cab: !!(e.target as HTMLElement).closest(".hl-cab") } : null;
      // Se la agarra en el aire: se frena bajo el dedo.
      if (ini?.cab) vuelo.current?.stop();
    };
    const mueve = (e: TouchEvent) => {
      const d = [...e.touches].find((q) => q.identifier === ini?.id);
      if (!ini || !d) return;
      const dy = d.clientY - ini.y;
      if (!mio) {
        const dx = Math.abs(d.clientX - ini.x);
        if (Math.abs(dy) < UMBRAL && dx < UMBRAL) return;
        // Desde lo de adentro sólo si está arriba de todo y tira hacia abajo: si no, el dedo desplaza lo que lee.
        const leyendo = (el.querySelector(".hl-rueda")?.scrollTop ?? 0) > 0 || dy <= 0;
        if (dx > Math.abs(dy) || (!ini.cab && leyendo) || !e.cancelable) {
          if (ini.cab) mano.current.ir(mano.current.abierta);
          return void (ini = null);
        }
        mio = true;
        vuelo.current?.stop();
        medir();
        ini.y = d.clientY;
        base = y.get();
        ultimo = { y: d.clientY, t: e.timeStamp, v: 0 };
      }
      e.preventDefault();
      const ms = Math.max(1, e.timeStamp - ultimo.t);
      ultimo = { y: d.clientY, t: e.timeStamp, v: ultimo.v * 0.4 + ((d.clientY - ultimo.y) / ms) * 1000 * 0.6 };
      y.set((1 - conResistencia(1 - (base + d.clientY - ini.y) / alto.current)) * alto.current);
    };
    const suelta = (e: TouchEvent) => {
      const { ir, abierta, alCerrar, alAbrir } = mano.current;
      if (!mio) {
        if (ini?.cab) ir(abierta);
        ini = null;
        return;
      }
      ini = null;
      mio = false;
      const v = e.timeStamp - ultimo.t > 80 ? 0 : ultimo.v;
      const arriba = e.type === "touchcancel" ? abierta : destinoHoja(1 - y.get() / alto.current, -v / alto.current) === 1;
      ir(arriba, v);
      if (arriba !== abierta) (arriba ? alAbrir : alCerrar)();
    };
    el.addEventListener("touchstart", baja, { passive: true });
    el.addEventListener("touchmove", mueve, { passive: false });
    el.addEventListener("touchend", suelta);
    el.addEventListener("touchcancel", suelta);
    return () => {
      el.removeEventListener("touchstart", baja);
      el.removeEventListener("touchmove", mueve);
      el.removeEventListener("touchend", suelta);
      el.removeEventListener("touchcancel", suelta);
    };
  }, []);

  return (
    <div
      ref={raiz}
      className="hl"
      data-abierta={abierta || undefined}
      data-fuera={fuera || undefined}
      inert={!abierta}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        alCerrar();
      }}
    >
      <motion.div className="hl-velo" style={{ opacity: velo }} onClick={alCerrar} />
      <motion.section ref={hoja} className="hl-c" style={{ y }} role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1}>
        <header className="hl-cab">
          <h2>{titulo}</h2>
          <button type="button" className="lc-ib" aria-label={t("lc.achicar")} onClick={alCerrar}>
            <ChevronDown size={22} strokeWidth={2} aria-hidden="true" />
          </button>
        </header>
        <div className="hl-rueda">{children}</div>
      </motion.section>
    </div>
  );
}
