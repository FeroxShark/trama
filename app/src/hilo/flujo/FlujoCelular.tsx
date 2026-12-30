// El mapa de flujo en el celular: una hoja a pantalla completa que baja desde la cabecera del chat y se sube para volver. Se dibuja encima
// del chat, que sigue montado: abrir o cerrar no lo vuelve a leer. Sólo se toma el dedo en la cabecera del chat, en la del mapa y en la
// manija de abajo; adentro del mapa el dedo desplaza, y hacia los costados sigue siendo de los paneles (src/deslizar.ts).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CAPA_FLUJO, useAtrasHoja } from "../../angosto";
import { tomarGesto } from "../../deslizar";
import { t as tr } from "../../i18n";
import { MODO } from "../../modo";
import { bajaAlSoltar, conDedo, cuadro, type Punto } from "../hoja-celular-logica";
import "./flujo-celular.css";

const reducido = () => MODO.quieto || matchMedia("(prefers-reduced-motion: reduce)").matches;

type Mano = { tomar: () => void; llevar: (dy: number) => void; soltar: (corto: boolean, v: number) => void };

/** El dedo que tira de `el` hacia `sentido` (1 baja, −1 sube). Decide con la misma regla que el gesto de los costados: nunca lo toman los dos. */
export function seguirDedo(el: HTMLElement, de: string | null, sentido: 1 | -1, mano: { current: Mano }): () => void {
  let ini: { x: number; y: number; id: number } | null = null;
  let mio = false;
  let base = 0;
  let ultimo = { y: 0, t: 0, v: 0 };
  const baja = (e: TouchEvent) => {
    if (mio) return;
    const x = e.touches[0];
    ini = e.touches.length === 1 && x && (!de || (e.target as Element).closest(de)) ? { x: x.clientX, y: x.clientY, id: x.identifier } : null;
  };
  const mueve = (e: TouchEvent) => {
    const x = [...e.touches].find((q) => q.identifier === ini?.id);
    if (!ini || !x) return;
    if (!mio) {
      const dy = x.clientY - ini.y;
      const que = tomarGesto(x.clientX - ini.x, dy);
      if (que === "esperar") return;
      if (que === "tomar" || dy * sentido < 0 || !e.cancelable) return void (ini = null);
      mio = true;
      base = x.clientY;
      ultimo = { y: base, t: performance.now(), v: 0 };
      mano.current.tomar();
    }
    e.preventDefault();
    const t = performance.now();
    ultimo = { y: x.clientY, t, v: ultimo.v * 0.4 + ((x.clientY - ultimo.y) / Math.max(1, t - ultimo.t)) * 600 };
    mano.current.llevar(x.clientY - base);
  };
  const suelta = (e: TouchEvent) => {
    if (!ini) return;
    const cambio = e.changedTouches ? [...e.changedTouches].some((q) => q.identifier === ini!.id) : true;
    const sigue = [...(e.touches ?? [])].some((q) => q.identifier === ini!.id);
    if (!cambio && sigue) return;
    const corto = e.type === "touchcancel";
    // Se quedó quieto antes de soltar, o lo cortó el sistema: no hay tirón.
    if (mio) mano.current.soltar(corto, corto || performance.now() - ultimo.t > 80 ? 0 : ultimo.v);
    ini = null;
    mio = false;
  };
  // Esconder la ventana o girar el teléfono en pleno arrastre suelta el gesto sin salto. `blur` no: el foco también se va por cosas
  // que no levantan el dedo (el teclado, un iframe).
  const cortar = () => {
    if (mio) mano.current.soltar(true, 0);
    ini = null;
    mio = false;
  };
  el.addEventListener("touchstart", baja, { passive: true });
  el.addEventListener("touchmove", mueve, { passive: false });
  el.addEventListener("touchend", suelta);
  el.addEventListener("touchcancel", suelta);
  const alEsconder = () => document.hidden && cortar();
  document.addEventListener("visibilitychange", alEsconder);
  window.addEventListener("resize", cortar);
  return () => {
    el.removeEventListener("touchstart", baja);
    el.removeEventListener("touchmove", mueve);
    el.removeEventListener("touchend", suelta);
    el.removeEventListener("touchcancel", suelta);
    document.removeEventListener("visibilitychange", alEsconder);
    window.removeEventListener("resize", cortar);
  };
}

type Props = {
  abierto: boolean;
  alAbrir: () => void;
  alCerrar: () => void;
  /** El mapa. Se monta recién al abrirlo. */
  mapa: (volver: () => void) => ReactNode;
  /** Además de la cabecera: la franja de etapas, cuando está. */
  tirador?: HTMLElement | null;
};

export function FlujoCelular({ abierto, alAbrir, alCerrar, mapa, tirador }: Props) {
  const marca = useRef<HTMLSpanElement>(null);
  const caja = useRef<HTMLDivElement>(null);
  const hoja = useRef<HTMLDivElement>(null);
  const [casa, setCasa] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setCasa(marca.current?.closest<HTMLElement>(".hilo") ?? null), []);
  const [montado, setMontado] = useState(false);
  if (abierto && !montado) setMontado(true);
  const cerrar = useAtrasHoja(abierto, alCerrar, CAPA_FLUJO);

  // `y`: cuántos px está subida (0, abierta).
  const pos = useRef<Punto | null>(null);
  const pedido = useRef(0);
  const limpiarAnim = useRef<(() => void) | null>(null);
  useEffect(() => () => limpiarAnim.current?.(), []);
  const alto = () => casa?.clientHeight || innerHeight;
  const poner = (p: Punto) => {
    pos.current = p;
    if (hoja.current) hoja.current.style.transform = p.y ? `translate3d(0, ${-p.y}px, 0)` : "";
  };
  const ir = (abre: boolean, v?: number) => {
    limpiarAnim.current?.();
    limpiarAnim.current = null;
    cancelAnimationFrame(pedido.current);
    if (v !== undefined && pos.current) pos.current.v = v;
    if (reducido()) {
      caja.current?.toggleAttribute("data-fundida", !abre);
      if (abre) return poner({ y: 0, v: 0 });
      const reloj = setTimeout(() => {
        limpiarAnim.current = null;
        setMontado(false);
      }, MODO.quieto ? 0 : 160);
      const limpiar = () => {
        clearTimeout(reloj);
        if (limpiarAnim.current === limpiar) limpiarAnim.current = null;
      };
      limpiarAnim.current = limpiar;
      return limpiar;
    }
    let antes = performance.now();
    const paso = (ahora: number) => {
      const meta = abre ? 0 : alto();
      const p = cuadro(pos.current ?? { y: alto(), v: 0 }, meta, (ahora - antes) / 1000);
      antes = ahora;
      // De un tirón no se pasa del borde: arriba de todo no hay nada que mostrar.
      poner(p.y < 0 ? { y: 0, v: 0 } : p);
      if (p.y === meta && !p.v) {
        limpiarAnim.current = null;
        return abre ? undefined : setMontado(false);
      }
      pedido.current = requestAnimationFrame(paso);
    };
    pedido.current = requestAnimationFrame(paso);
    const limpiar = () => {
      cancelAnimationFrame(pedido.current);
      if (limpiarAnim.current === limpiar) limpiarAnim.current = null;
    };
    limpiarAnim.current = limpiar;
    return limpiar;
  };
  const tirando = useRef(false);
  useLayoutEffect(() => {
    if (!montado) return void (pos.current = null);
    if (!pos.current) poner({ y: alto(), v: 0 });
    // Bajando con el dedo todavía no está abierto: lo lleva la mano.
    if (!tirando.current) return ir(abierto);
  }, [montado, abierto]);

  const baseY = useRef(0);
  const mano = useRef<Mano>(null!);
  mano.current = {
    tomar: () => {
      limpiarAnim.current?.();
      limpiarAnim.current = null;
      cancelAnimationFrame(pedido.current);
      caja.current?.removeAttribute("data-fundida");
      tirando.current = true;
      baseY.current = pos.current?.y ?? alto();
      setMontado(true);
    },
    llevar: (dy) => poner({ y: Math.min(alto(), Math.max(0, conDedo(baseY.current - dy))), v: 0 }),
    soltar: (corto, v) => {
      tirando.current = false;
      const y = pos.current?.y ?? 0;
      // Abierto, se cierra como las otras hojas; cerrado, se abre con lo mismo al revés.
      const queda = corto ? abierto : abierto ? !bajaAlSoltar(y, -v, alto()) : bajaAlSoltar(alto() - y, v, alto());
      ir(queda, corto ? 0 : -v);
      if (queda && !abierto) alAbrir();
      else if (!queda && abierto) cerrar();
    },
  };
  useEffect(() => {
    const cab = casa?.querySelector<HTMLElement>(":scope > .migas-chat");
    return cab ? seguirDedo(cab, null, 1, mano) : undefined;
  }, [casa]);
  useEffect(() => (tirador ? seguirDedo(tirador, null, 1, mano) : undefined), [tirador]);
  useEffect(() => (caja.current ? seguirDedo(caja.current, ".flujo-cab, .fcel-asa", -1, mano) : undefined), [montado]);

  // El foco entra al mapa y vuelve al botón de donde salió; lo de atrás no se alcanza mientras tanto.
  useEffect(() => {
    if (!abierto || !casa) return;
    hoja.current?.focus({ preventScroll: true });
    const atras = [...casa.children, casa.parentElement?.querySelector(":scope > .ctx-boton")].filter((n): n is HTMLElement => n instanceof HTMLElement && n !== caja.current && !n.inert);
    for (const n of atras) n.inert = true;
    return () => {
      const suyo = hoja.current?.contains(document.activeElement);
      for (const n of atras) n.inert = false;
      if (suyo) casa.querySelector<HTMLElement>(".migas-chat .cab-mas")?.focus({ preventScroll: true });
    };
  }, [abierto, casa]);

  const tecla = useCallback((e: React.KeyboardEvent) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    cerrar();
  }, [cerrar]);

  return (
    <>
      <span ref={marca} hidden />
      {montado ? (
        <div ref={caja} className="fcel" data-abierto={abierto || undefined}>
          <div ref={hoja} className="fcel-hoja" role="dialog" aria-modal aria-label={tr("flujo.titulo")} tabIndex={-1} onKeyDown={tecla}>
            {mapa(cerrar)}
            <button type="button" className="fcel-asa" aria-label={tr("flujo.volverChat")} onClick={cerrar} />
          </div>
        </div>
      ) : null}
    </>
  );
}
