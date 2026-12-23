// La hoja del celular: lo que el chat pregunta, el permiso y «Cómo va» suben desde abajo sobre la conversación atenuada (sólo con `useAngosto`).
// Una sola pieza: sigue al dedo 1 a 1 (desde la cabecera, o desde el contenido si está arriba de todo), se agarra a mitad de camino, y al bajarla
// queda la píldora arriba de la caja. El Atrás del teléfono la cierra a ella antes que al chat. Se dibuja adentro de `.hilo`: con la lista
// adelante se va con él. Lo recién aparecido no toma toques por un instante (`toqueVale`).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Hand } from "lucide-react";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { cerrarEstado, useEstadoAbierto } from "./estado-chat-abierto";
import { bajaAlSoltar, conDedo, cuadro, pedidoVigente, toqueVale, type Punto } from "./hoja-celular-logica";
import { aparecioPregunta } from "./preguntas-logica";
import "./hoja-celular.css";

const CAPA = "hoja";
let volviendo: ReturnType<typeof setTimeout> | null = null;

/** La entrada de la hoja en el historial, encima de la del chat. Si una hoja se cierra y otra se abre en el acto, usan la misma. */
function useAtrasHoja(abierta: boolean, alCerrar: () => void) {
  const cerrar = useRef(alCerrar);
  cerrar.current = alCerrar;
  useEffect(() => {
    if (!abierta) return;
    if (volviendo !== null) {
      clearTimeout(volviendo);
      volviendo = null;
    }
    if (history.state?.tramaCapa !== CAPA) history.pushState({ ...history.state, tramaCapa: CAPA }, "");
    const alVolver = () => history.state?.tramaCapa !== CAPA && cerrar.current();
    addEventListener("popstate", alVolver);
    return () => {
      removeEventListener("popstate", alVolver);
      if (history.state?.tramaCapa !== CAPA) return;
      volviendo = setTimeout(() => {
        volviendo = null;
        if (history.state?.tramaCapa === CAPA) history.back();
      }, 0);
    };
  }, [abierta]);
}

/** El chat está adelante (y no la lista): una hoja no se abre donde nadie la ve. */
function useALaVista(casa: HTMLElement | null): boolean {
  const [si, setSi] = useState(true);
  useLayoutEffect(() => {
    const app = casa?.closest(".app");
    if (!app) return;
    const mirar = () => setSi(app.hasAttribute("data-oculta"));
    mirar();
    const ojo = new MutationObserver(mirar);
    ojo.observe(app, { attributes: true, attributeFilter: ["data-oculta"] });
    return () => ojo.disconnect();
  }, [casa]);
  return si;
}

const sinMovimiento = () => MODO.quieto || matchMedia("(prefers-reduced-motion: reduce)").matches;

type Props = {
  abierta: boolean;
  /** Qué se ve: al cambiar, vuelve a ignorar toques un instante. */
  clave: string;
  /** El nombre para el lector de pantalla. */
  nombre: string;
  /** El renglón de arriba: lo que se agarra. */
  cabecera: ReactNode;
  /** La caja de escribir queda a la vista y en uso debajo de la hoja («Cómo va»). */
  conCaja?: boolean;
  alCerrar: () => void;
  /** La agarraron mientras bajaba y la soltaron arriba. */
  alAbrir?: () => void;
  children: ReactNode;
};

export function HojaCelular(p: Props) {
  useIdioma();
  const { clave, conCaja = false, alCerrar, alAbrir } = p;
  const marca = useRef<HTMLSpanElement>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const hoja = useRef<HTMLDivElement>(null);
  const velo = useRef<HTMLDivElement>(null);
  const [casa, setCasa] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setCasa(marca.current?.closest<HTMLElement>(".hilo") ?? null), []);
  const alaVista = useALaVista(casa);
  const abierta = p.abierta && alaVista;
  const [montada, setMontada] = useState(false);
  if (abierta && !montada) setMontada(true);
  // Al bajar sigue mostrando lo último: vaciarla en el camino se vería como un salto.
  const visto = useRef(p);
  if (p.abierta) visto.current = p;
  useAtrasHoja(abierta, alCerrar);

  // --- Moverla ---
  const pos = useRef<Punto | null>(null);
  const pedido = useRef(0);
  const alto = () => (hoja.current?.offsetHeight ?? 0) + 32;
  const poner = (x: Punto) => {
    pos.current = x;
    if (hoja.current) hoja.current.style.transform = x.y ? `translate3d(0, ${x.y}px, 0)` : "";
    if (velo.current) velo.current.style.opacity = String(Math.min(1, Math.max(0, 1 - x.y / alto())));
  };
  const frenar = () => {
    cancelAnimationFrame(pedido.current);
    pedido.current = 0;
  };
  const ir = useCallback((arriba: boolean, v?: number) => {
    frenar();
    const listo = () => !arriba && setMontada(false);
    if (v !== undefined && pos.current) pos.current.v = v;
    if (sinMovimiento()) {
      if (arriba) poner({ y: 0, v: 0 });
      raiz.current?.toggleAttribute("data-fundida", !arriba);
      if (arriba) return;
      const reloj = setTimeout(listo, MODO.quieto ? 0 : 160);
      return () => clearTimeout(reloj);
    }
    let antes = performance.now();
    const paso = (ahora: number) => {
      const meta = arriba ? 0 : alto();
      const x = cuadro(pos.current ?? { y: alto(), v: 0 }, meta, (ahora - antes) / 1000);
      antes = ahora;
      poner(x);
      if (x.y === meta && !x.v) listo();
      else pedido.current = requestAnimationFrame(paso);
    };
    pedido.current = requestAnimationFrame(paso);
    return frenar;
  }, []);
  useLayoutEffect(() => {
    if (!montada || !hoja.current) return;
    if (!pos.current) poner({ y: alto(), v: 0 });
    return ir(abierta);
  }, [montada, abierta, casa, ir]);
  useEffect(() => {
    if (!montada) pos.current = null;
  }, [montada]);

  // --- El dedo ---
  const dedo = useRef<{ y0: number; base: number; y: number; t: number; v: number; movio: boolean } | null>(null);
  const arrastro = useRef(-Infinity);
  const tomar = (y: number) => {
    frenar();
    dedo.current = { y0: y, base: pos.current?.y ?? 0, y, t: performance.now(), v: 0, movio: false };
  };
  const llevar = (y: number) => {
    const d = dedo.current;
    if (!d) return;
    const ahora = performance.now();
    if (Math.abs(y - d.y0) > 6) d.movio = true;
    d.v = d.v * 0.4 + ((y - d.y) / Math.max(1, ahora - d.t)) * 1000 * 0.6;
    d.y = y;
    d.t = ahora;
    poner({ y: conDedo(d.base + y - d.y0), v: 0 });
  };
  const soltar = (corto = false) => {
    const d = dedo.current;
    if (!d) return;
    dedo.current = null;
    if (d.movio) arrastro.current = performance.now();
    // Se quedó quieto antes de soltar: no hay tirón.
    const v = performance.now() - d.t > 80 ? 0 : d.v;
    const baja = !corto && d.movio ? bajaAlSoltar(pos.current?.y ?? 0, v, alto()) : !abierta;
    ir(!baja, v);
    if (baja && abierta) alCerrar();
    else if (!baja && !abierta) alAbrir ? alAbrir() : ir(false, v);
  };
  const mano = useRef({ tomar, llevar, soltar });
  mano.current = { tomar, llevar, soltar };
  // Desde el contenido, sólo con lo de adentro arriba de todo y tirando hacia abajo: si no, el dedo desplaza lo que lee.
  useEffect(() => {
    const el = hoja.current;
    if (!el) return;
    let ini: { x: number; y: number; id: number } | null = null;
    let mio = false;
    const arriba = (de: EventTarget | null) => {
      for (let n = de as HTMLElement | null; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) return false;
      return true;
    };
    const baja = (e: TouchEvent) => {
      const x = e.touches[0];
      const de = e.target as HTMLElement;
      ini = e.touches.length === 1 && !de.closest(".hoja-cab, input, textarea") ? { x: x.clientX, y: x.clientY, id: x.identifier } : null;
    };
    const mueve = (e: TouchEvent) => {
      const x = [...e.touches].find((q) => q.identifier === ini?.id);
      if (!ini || !x) return;
      const dy = x.clientY - ini.y;
      if (!mio) {
        if (Math.abs(dy) < 8 && Math.abs(x.clientX - ini.x) < 8) return;
        if (dy <= Math.abs(x.clientX - ini.x) || !arriba(e.target) || !e.cancelable) return void (ini = null);
        mio = true;
        mano.current.tomar(x.clientY);
      }
      e.preventDefault();
      mano.current.llevar(x.clientY);
    };
    const suelta = (e: TouchEvent) => {
      if (mio) mano.current.soltar(e.type === "touchcancel");
      ini = null;
      mio = false;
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
  }, [montada, casa]);
  const cab = {
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || dedo.current) return;
      tomar(e.clientY);
      // Con la captura puesta de entrada, el clic de un botón de la cabecera se perdería: se toma al moverse.
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      if (!dedo.current) return;
      llevar(e.clientY);
      if (dedo.current.movio && !e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerUp: () => soltar(),
    onPointerCancel: () => soltar(true),
    onPointerLeave: (e: PointerEvent<HTMLDivElement>) => !e.currentTarget.hasPointerCapture(e.pointerId) && soltar(true),
  };

  // --- El toque accidental ---
  const aparecio = useRef(0);
  const apoyo = useRef(0);
  useLayoutEffect(() => {
    if (abierta) aparecio.current = MODO.quieto ? -Infinity : performance.now();
  }, [abierta, clave]);
  const filtrar = (e: MouseEvent) => {
    if (!raiz.current?.contains(e.target as Node)) return;
    const desde = e.detail ? apoyo.current : performance.now();
    if (abierta && toqueVale(desde, aparecio.current) && performance.now() - arrastro.current > 250) return;
    e.preventDefault();
    e.stopPropagation();
  };

  // --- Foco, lo de atrás y el lugar de la caja ---
  useEffect(() => {
    if (!abierta || !casa || !hoja.current) return;
    hoja.current.focus({ preventScroll: true });
    const atras = [...casa.children, casa.parentElement?.querySelector(":scope > .ctx-boton")].filter((n): n is HTMLElement => n instanceof HTMLElement && n !== raiz.current && !(conCaja && (n.matches(".caja-zona") || !!n.querySelector(".caja-zona"))));
    for (const n of atras) n.inert = true;
    return () => {
      const suyo = hoja.current?.contains(document.activeElement);
      for (const n of atras) n.inert = false;
      if (suyo) casa.querySelector<HTMLElement>(".hoja-pil")?.focus({ preventScroll: true });
    };
  }, [abierta, casa, conCaja, montada]);
  useLayoutEffect(() => {
    if (!montada || !casa) return;
    const vv = window.visualViewport;
    const caja = conCaja ? casa.querySelector<HTMLElement>(".caja-zona .caja") : null;
    const medir = () => {
      // Donde el teclado se dibuja encima en vez de achicar la página (Safari), la hoja sube lo que tapa.
      const teclado = vv && Math.abs(vv.scale - 1) < 0.01 ? Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) : 0;
      const piso = caja ? Math.max(0, casa.getBoundingClientRect().bottom - caja.getBoundingClientRect().top) : 0;
      raiz.current?.style.setProperty("--hoja-piso", `${Math.max(piso, teclado)}px`);
    };
    medir();
    const ojo = new ResizeObserver(medir);
    ojo.observe(casa);
    if (caja) ojo.observe(caja);
    vv?.addEventListener("resize", medir);
    return () => {
      ojo.disconnect();
      vv?.removeEventListener("resize", medir);
    };
  }, [montada, casa, conCaja]);

  const q = p.abierta ? p : visto.current;
  return (
    <>
      <span ref={marca} hidden />
      {casa && montada
        ? createPortal(
            <div
              ref={raiz}
              className="hoja-cel"
              data-agarre=""
              data-abierta={abierta || undefined}
              data-con-caja={conCaja || undefined}
              onPointerDownCapture={() => (apoyo.current = performance.now())}
              onClickCapture={filtrar}
              onKeyDown={(e) => {
                if (e.key !== "Escape" || e.defaultPrevented || !hoja.current?.contains(e.target as Node)) return;
                e.preventDefault();
                e.stopPropagation();
                alCerrar();
              }}
            >
              <div ref={velo} className="hoja-velo" onClick={alCerrar} />
              <div ref={hoja} className="hoja-c" role="dialog" aria-modal={conCaja ? undefined : true} aria-label={q.nombre} tabIndex={-1}>
                <div className="hoja-cab" {...cab}>
                  {q.cabecera}
                  <button type="button" className="hoja-ib" aria-label={t("hoja.achicar")} onClick={alCerrar}>
                    <ChevronDown size={22} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
                {q.children}
              </div>
            </div>,
            casa,
          )
        : null}
    </>
  );
}

/** La píldora de arriba de la caja: qué hay, y un toque para verlo. */
export function Pildora({ icono, titulo, detalle, abierta, alAbrir, pide = false }: { icono: ReactNode; titulo: string; detalle: string; abierta: boolean; alAbrir: () => void; pide?: boolean }) {
  return (
    // `pide`: el mismo nombre de la tarjeta del escritorio, que es donde Misión y «Cómo va» van a contestar.
    <div className={pide ? "hoja-lugar pide" : "hoja-lugar"}>
      <button type="button" className="hoja-pil" aria-haspopup="dialog" aria-expanded={abierta} onClick={alAbrir}>
        {icono}
        <span className="hoja-pil-t">
          <b>{titulo}</b>
          <small>{detalle}</small>
        </span>
        <ChevronUp className="hoja-pil-ir" size={20} strokeWidth={2} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Algo que espera a la persona: su clave estable, en una línea, y lo que va adentro de la hoja. */
export type PedidoHoja = { clave: string; titulo: string; nodo: ReactNode };

/** Los permisos y las preguntas abiertas del chat, de a uno. Uno nuevo sube solo, salvo que la persona esté escribiendo o mirando «Cómo va». */
export function PedidosCelular({ sid, pedidos }: { sid: string; pedidos: readonly PedidoHoja[] }) {
  useIdioma();
  const claves = pedidos.map((x) => x.clave);
  const [actual, setActual] = useState<string | null>(null);
  const [abierta, setAbierta] = useState(false);
  const estado = useEstadoAbierto(sid);
  const antes = useRef<readonly string[]>([]);
  const vigente = pedidoVigente(claves, actual);
  const k = claves.indexOf(vigente ?? "");
  const x = pedidos[k];
  useEffect(() => {
    if (vigente !== actual) setActual(vigente);
    if (!claves.length) setAbierta(false);
    const escribe = document.activeElement?.matches("textarea, input:not([type=button])") ?? false;
    if (aparecioPregunta(antes.current, claves) && !escribe && (!estado || estado.sola)) {
      cerrarEstado(sid, true);
      setAbierta(true);
    }
    antes.current = claves;
  }, [claves.join("\n")]);
  useEffect(() => {
    if (estado && abierta) estado.sola ? cerrarEstado(sid) : setAbierta(false);
  }, [estado]);
  const n = pedidos.length;
  return (
    <>
      <HojaCelular
        abierta={abierta && !!x}
        clave={vigente ?? ""}
        nombre={x ? `${t("hoja.teEspera")}. ${x.titulo}` : t("hoja.teEspera")}
        alCerrar={() => setAbierta(false)}
        alAbrir={x ? () => setAbierta(true) : undefined}
        cabecera={
          <>
            <p className="hoja-cab-t" data-pide="">
              {t("hoja.teEspera")}
            </p>
            {n > 1 ? (
              <nav className="hoja-nav" aria-label={t("hoja.recorrer")}>
                <button type="button" className="hoja-ib" aria-label={t("hoja.anterior")} disabled={k <= 0} onClick={() => setActual(claves[k - 1])}>
                  <ChevronLeft size={20} strokeWidth={2} aria-hidden="true" />
                </button>
                <span aria-live="polite">{t("pregunta.tanda", { n: k + 1, total: n })}</span>
                <button type="button" className="hoja-ib" aria-label={t("hoja.siguiente")} disabled={k >= n - 1} onClick={() => setActual(claves[k + 1])}>
                  <ChevronRight size={20} strokeWidth={2} aria-hidden="true" />
                </button>
              </nav>
            ) : null}
          </>
        }
      >
        {x ? (
          <div key={x.clave} className="hoja-pedido">
            {x.nodo}
          </div>
        ) : null}
      </HojaCelular>
      {x ? (
        <Pildora
          pide
          icono={
            <span className="hoja-marca">
              <Hand size={15} strokeWidth={2.4} aria-hidden="true" />
            </span>
          }
          titulo={n > 1 ? t("hoja.teEsperanN", { n }) : t("hoja.teEspera")}
          detalle={x.titulo}
          abierta={abierta}
          alAbrir={() => {
            cerrarEstado(sid);
            setAbierta(true);
          }}
        />
      ) : null}
    </>
  );
}
