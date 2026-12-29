// El chat de un líder y, al costado, su mapa de flujo. El chat está siempre en el mismo lugar del árbol: abrir, cerrar, plegar o cambiar el
// ancho no lo vuelve a montar (no se relee, no pierde dónde estaba ni lo escrito en la caja).
// El ancho cambia de una vez y lo que se ve se desliza con `transform` desde donde estaba.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronsLeft, MessageSquare } from "lucide-react";
import { CURVA_SUAVE, DUR, reducido } from "../../movimiento";
import { t as tr } from "../../i18n";
import { Tooltip } from "../../ui/apoyo";
import { DIVISOR } from "./flujo-lugar";
import { leerElegido, LUGAR, medirLugar } from "./flujo-lugar-estado";
import "./flujo-lugar-estilos.css";

/** El ancho del mapa que eligió la persona, en px con la letra en 16. Sin la clave, lo justo. */
const CLAVE = "hilos:flujo:anchoMapa";
const PASO_TECLA = 24;

const unidad = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
const corrido = (n: HTMLElement) => new DOMMatrixReadOnly(getComputedStyle(n).transform).m41;

function leer(): number | null {
  try {
    return leerElegido(localStorage.getItem(CLAVE));
  } catch {
    return null;
  }
}
function anotar(v: number | null) {
  try {
    if (v === null) localStorage.removeItem(CLAVE);
    else localStorage.setItem(CLAVE, String(v));
  } catch {
    // Sin almacenamiento vale hasta cerrar.
  }
}

/** Lleva a `n` de donde se ve a `hasta`. Corta el deslizamiento que hubiera: quien llama ya midió desde dónde. */
function deslizar(n: HTMLElement, desde: number, hasta: number): Animation | null {
  for (const a of n.getAnimations()) if (a.id === "lugar") a.cancel();
  if (Math.abs(desde - hasta) < 1) return null;
  return n.animate([{ transform: `translateX(${desde}px)` }, { transform: `translateX(${hasta}px)` }], {
    id: "lugar",
    duration: DUR.entra,
    easing: CURVA_SUAVE,
    fill: hasta ? "forwards" : "none",
  });
}

type Props = {
  /** El chat abierto: al pasar a otro no se desliza nada. */
  clave: string;
  ve: boolean;
  /** El ancho justo del mapa. */
  justo: (u: number) => number;
  agrandado: boolean;
  plegado: boolean;
  alPlegar: (plegado: boolean) => void;
  /** Avisa si al costado del chat entra. */
  alEntrar: (entra: boolean) => void;
  chat: ReactNode;
  mapa: ReactNode;
};

type Visto = { clave: string; total: number; hueco: number; plegado: boolean; tirando: boolean };

export function LugarFlujo({ clave, ve, justo, agrandado, plegado, alPlegar, alEntrar, chat, mapa }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const ladoChat = useRef<HTMLDivElement>(null);
  const ladoMapa = useRef<HTMLDivElement>(null);
  const [{ total, u }, setMedida] = useState({ total: 0, u: 1 });
  const [elegido, setElegido] = useState(leer);
  const [tirando, setTirando] = useState(false);

  useLayoutEffect(() => {
    const n = caja.current;
    if (!n) return;
    const medir = () => {
      const m = { total: n.clientWidth, u: unidad() };
      // Escondido detrás de un panel mide 0: se queda con lo que medía.
      if (m.total) setMedida((v) => (v.total === m.total && v.u === m.u ? v : m));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(n);
    return () => ro.disconnect();
  }, []);

  const medidas = { total, justo: justo(u), elegido, u, agrandado };
  const suelto = medirLugar({ ...medidas, plegado: false });
  const entra = !total || suelto.mapa > 0;
  useLayoutEffect(() => alEntrar(entra), [entra, alEntrar]);

  const seMuestra = ve && total > 0 && (entra || plegado);
  const tira = seMuestra && plegado;
  const r = tira ? medirLugar({ ...medidas, plegado: true }) : suelto;
  const hueco = seMuestra ? r.mapa + DIVISOR * u : 0;
  // Al irse, el mapa sigue dibujado con su ancho hasta que terminó de salir.
  const [dibujado, setDibujado] = useState(0);
  if (hueco && dibujado !== hueco) setDibujado(hueco);
  const ancho = hueco || dibujado;
  /** Con qué ancho está saliendo; 0, quieto. */
  const saliendo = useRef(0);

  const visto = useRef<Visto | null>(null);
  useLayoutEffect(() => {
    const antes = visto.current;
    visto.current = { clave, total, hueco, plegado: tira, tirando };
    const m = ladoMapa.current;
    const c = ladoChat.current;
    if (!antes || !c || antes.hueco === hueco) return;
    const quieto = antes.clave !== clave || antes.total !== total || !antes.total || tirando || antes.tirando || reducido();
    const mx = m ? corrido(m) : 0;
    const cx = corrido(c);
    if (quieto) {
      for (const n of [m, c]) for (const a of n?.getAnimations() ?? []) if (a.id === "lugar") a.cancel();
      saliendo.current = 0;
      if (!hueco) setDibujado(0);
      return;
    }
    // El chat queda centrado en su lugar: se corre la mitad de lo que se corre el borde del mapa. Al plegar no hay chat que mover.
    if (tira || antes.plegado) deslizar(c, 0, 0);
    else deslizar(c, cx + (hueco - antes.hueco) / 2, 0);
    if (!m) return;
    if (hueco) {
      // Volvió a mitad de la salida: arranca de donde se veía.
      const borde = antes.hueco || saliendo.current;
      deslizar(m, borde ? hueco - borde + mx : hueco, 0);
      saliendo.current = 0;
      return;
    }
    saliendo.current = antes.hueco;
    const termino = () => {
      saliendo.current = 0;
      setDibujado(0);
    };
    const sale = deslizar(m, mx, antes.hueco);
    if (sale) sale.onfinish = termino;
    else termino();
  }, [clave, total, hueco, tira, tirando]);

  const poner = useCallback((px: number | null, guardar = true) => {
    const v = px === null ? null : Math.round(px / u);
    setElegido(v);
    if (guardar) anotar(v);
  }, [u]);
  const dentro = (px: number) => Math.min(Math.max(px, r.min), r.max);

  const soltarRef = useRef<(() => void) | null>(null);
  useEffect(() => () => soltarRef.current?.(), []);
  const tirar = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || tira) return;
    const x0 = e.clientX;
    const w0 = r.mapa;
    let ultimo: number | null = null;
    const mover = (e2: PointerEvent) => {
      // Un clic (o el primero de los dos del doble clic) no elige nada.
      if (ultimo === null && Math.abs(e2.clientX - x0) < 3) return;
      if (ultimo === null) setTirando(true);
      ultimo = dentro(w0 - (e2.clientX - x0));
      poner(ultimo, false);
    };
    const soltar = () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      window.removeEventListener("pointercancel", soltar);
      soltarRef.current = null;
      setTirando(false);
      if (ultimo !== null) poner(ultimo);
    };
    soltarRef.current = soltar;
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
    window.addEventListener("pointercancel", soltar);
  };
  const tecla = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (tira) return;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") poner(dentro(r.mapa + (e.key === "ArrowLeft" ? PASO_TECLA : -PASO_TECLA)));
    else if (e.key === "Home" || e.key === "Enter") poner(null);
    else return;
    e.preventDefault();
  };

  return (
    <div ref={caja} className="flujo-lugar" data-lugar={LUGAR} data-tirando={tirando || undefined}>
      <div ref={ladoChat} className="flujo-lugar-chat" data-plegado={tira || undefined} inert={tira} style={tira ? { width: total - (entra ? suelto.mapa + DIVISOR * u : 0) } : { right: hueco }}>
        {chat}
      </div>
      {tira ? (
        <div className="flujo-lugar-tira">
          <Tooltip texto={tr("flujo.mostrarChat")}>
            <button type="button" className="flujo-lugar-btn" aria-label={tr("flujo.mostrarChat")} onClick={() => alPlegar(false)}>
              <MessageSquare size={15} strokeWidth={1.8} aria-hidden />
            </button>
          </Tooltip>
          <span className="flujo-lugar-rot">{tr("flujo.chatTira")}</span>
        </div>
      ) : null}
      {ancho ? (
        <div ref={ladoMapa} className="flujo-lugar-mapa" inert={!hueco} style={{ width: ancho }}>
          <div
            role="separator"
            tabIndex={0}
            className="flujo-lugar-divisor"
            data-activo={tirando || undefined}
            data-fijo={tira || undefined}
            aria-orientation="vertical"
            aria-label={tr("flujoLugar.divisor")}
            aria-valuemin={Math.round(r.min)}
            aria-valuemax={Math.round(Math.max(r.max, r.mapa))}
            aria-valuenow={Math.round(r.mapa)}
            title={tira ? undefined : tr("flujoLugar.divisorTip")}
            onPointerDown={tirar}
            onDoubleClick={() => {
              if (!tira) poner(null);
            }}
            onKeyDown={tecla}
          />
          {tira ? null : (
            <button type="button" className="flujo-lugar-plegar" aria-label={tr("flujo.plegarChat")} title={tr("flujo.plegarChat")} onClick={() => alPlegar(true)}>
              <ChevronsLeft size={13} strokeWidth={2} aria-hidden />
            </button>
          )}
          {mapa}
        </div>
      ) : null}
    </div>
  );
}
