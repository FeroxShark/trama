// El chat de un líder y su mapa de flujo, al costado, arriba o flotando. El chat está siempre en el mismo lugar del árbol: abrir, cerrar,
// plegar, cambiar la medida o el lugar no lo vuelve a montar (no se relee, no pierde dónde estaba ni lo escrito en la caja).
// La medida cambia de una vez y lo que se ve se desliza con `transform` desde donde estaba.
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronsLeft, MessageSquare } from "lucide-react";
import { CURVA_SUAVE, DUR, reducido } from "../../movimiento";
import { t as tr } from "../../i18n";
import { Tooltip } from "../../ui/apoyo";
import { DIVISOR } from "./flujo-lugar";
import type { GrafoFlujo } from "./flujo-logica";
import { leerElegido, leerFlotando, medirFlotante, medirFranja, medirLugar, moverFlotante, type Flotando, type LugarMapa } from "./flujo-lugar-estado";
import "./flujo-lugar-estilos.css";

/** Lo que eligió la persona arrastrando el divisor, en px con la letra en 16. Sin la clave, lo justo. */
const CLAVE = { costado: "hilos:flujo:anchoMapa", arriba: "hilos:flujo:altoMapa" } as const;
type ConDivisor = keyof typeof CLAVE;
const CLAVE_FLOTANDO = "hilos:flujo:flotando";
const PASO_TECLA = 24;

const unidad = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;
type Eje = "X" | "Y";
const corrido = (n: HTMLElement, eje: Eje) => new DOMMatrixReadOnly(getComputedStyle(n).transform)[eje === "X" ? "m41" : "m42"];

function leer(clave: string): string | null {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
}
function anotar(clave: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(clave);
    else localStorage.setItem(clave, v);
  } catch {
    // Sin almacenamiento vale hasta cerrar.
  }
}

const cortar = (n: HTMLElement | null | undefined) => {
  for (const a of n?.getAnimations() ?? []) if (a.id === "lugar") a.cancel();
};
const opciones = (queda: boolean): KeyframeAnimationOptions => ({ id: "lugar", duration: DUR.entra, easing: CURVA_SUAVE, fill: queda ? "forwards" : "none" });

/** Lleva a `n` de donde se ve a `hasta`. Corta el deslizamiento que hubiera: quien llama ya midió desde dónde. */
function deslizar(n: HTMLElement, eje: Eje, desde: number, hasta: number): Animation | null {
  cortar(n);
  if (Math.abs(desde - hasta) < 1) return null;
  return n.animate([{ transform: `translate${eje}(${desde}px)` }, { transform: `translate${eje}(${hasta}px)` }], opciones(hasta !== 0));
}

/** El mapa flotando aparece y se va en su lugar. A mitad de camino, sigue desde como se lo ve. */
function asomar(n: HTMLElement, entra: boolean): Animation {
  const { opacity, transform } = getComputedStyle(n);
  const enCamino = n.getAnimations().some((a) => a.id === "lugar");
  cortar(n);
  const [ido, puesto] = [{ opacity: "0", transform: "scale(0.96)" }, { opacity: "1", transform: "scale(1)" }];
  return n.animate([enCamino ? { opacity, transform } : entra ? ido : puesto, entra ? puesto : ido], opciones(!entra));
}

type Props = {
  /** El chat abierto: al pasar a otro no se desliza nada. */
  clave: string;
  ve: boolean;
  lugar: LugarMapa;
  grafo: Pick<GrafoFlujo, "nodos" | "aristas"> | null;
  /** Hay un detalle abierto: arriba y flotando va al lado del mapa. */
  detalle: boolean;
  /** El ancho justo del mapa. */
  justo: (u: number) => number;
  agrandado: boolean;
  plegado: boolean;
  alPlegar: (plegado: boolean) => void;
  /** Avisa si al costado del chat entra. */
  alEntrar: (entra: boolean) => void;
  chat: ReactNode;
  mapa: (v: { achicado: boolean; alAchicar: (achicado: boolean) => void }) => ReactNode;
};

type Visto = { clave: string; lugar: LugarMapa; total: number; hueco: number; plegado: boolean; tirando: boolean };

export function LugarFlujo({ clave, ve, lugar, grafo, detalle, justo, agrandado, plegado, alPlegar, alEntrar, chat, mapa }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const ladoChat = useRef<HTMLDivElement>(null);
  const ladoMapa = useRef<HTMLDivElement>(null);
  const [{ total, alto, u }, setMedida] = useState({ total: 0, alto: 0, u: 1 });
  const [altoCaja, setAltoCaja] = useState(0);
  const [elegidos, setElegidos] = useState(() => ({ costado: leerElegido(leer(CLAVE.costado)), arriba: leerElegido(leer(CLAVE.arriba)) }));
  const [flota, setFlota] = useState(() => leerFlotando(leer(CLAVE_FLOTANDO)));
  const [tirando, setTirando] = useState(false);

  useLayoutEffect(() => {
    const n = caja.current;
    if (!n) return;
    const medir = () => {
      const m = { total: n.clientWidth, alto: n.clientHeight, u: unidad() };
      // Escondido detrás de un panel mide 0: se queda con lo que medía.
      if (m.total) setMedida((v) => (v.total === m.total && v.alto === m.alto && v.u === m.u ? v : m));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(n);
    return () => ro.disconnect();
  }, []);

  // La caja de escribir crece con lo que lleva encima: el mapa no la tapa ni la empuja.
  useLayoutEffect(() => {
    const c = ladoChat.current;
    if (!c) return;
    let mirada: HTMLElement | null = null;
    const medir = () => setAltoCaja((v) => mirada?.offsetHeight || v);
    const ro = new ResizeObserver(medir);
    const buscar = () => {
      const n = c.querySelector<HTMLElement>(":scope > .caja-zona");
      if (n === mirada) return;
      ro.disconnect();
      mirada = n;
      if (n) ro.observe(n);
      medir();
    };
    buscar();
    const mo = new MutationObserver(buscar);
    mo.observe(c, { childList: true });
    return () => {
      mo.disconnect();
      ro.disconnect();
    };
  }, []);

  const medidas = { total, justo: justo(u), elegido: elegidos.costado, u, agrandado };
  const suelto = medirLugar({ ...medidas, plegado: false });
  const { franja, flotante } = useMemo(() => {
    const m = { ancho: total, alto, caja: altoCaja, u, agrandado, detalle };
    return {
      franja: grafo && total && lugar === "arriba" ? medirFranja(grafo, { ...m, elegido: elegidos.arriba }) : null,
      flotante: grafo && total && lugar === "flotando" ? medirFlotante(grafo, m, flota) : null,
    };
  }, [grafo, lugar, total, alto, altoCaja, u, agrandado, detalle, elegidos.arriba, flota]);
  const alCostado = lugar === "costado";
  const entra = !alCostado || !total || suelto.mapa > 0;
  useLayoutEffect(() => alEntrar(entra), [entra, alEntrar]);
  // Sólo al costado el chat se pliega: en los otros lugares están los dos a la vista.
  useEffect(() => {
    if (!alCostado && plegado) alPlegar(false);
  }, [alCostado, plegado, alPlegar]);

  const seMuestra = ve && total > 0 && (alCostado ? entra || plegado : !!(franja ?? flotante));
  const tira = seMuestra && alCostado && plegado;
  const r = tira ? medirLugar({ ...medidas, plegado: true }) : suelto;
  /** Lo que el mapa le saca al chat, a lo ancho o a lo alto. Flotando no le saca nada: vale 1 si está. */
  const hueco = !seMuestra ? 0 : franja ? franja.alto + DIVISOR * u : flotante ? 1 : r.mapa + DIVISOR * u;
  // Al irse, el mapa sigue dibujado con su ancho hasta que terminó de salir.
  const [dibujado, setDibujado] = useState(0);
  if (hueco && dibujado !== hueco) setDibujado(hueco);
  const medida = hueco || dibujado;
  /** Con qué medida está saliendo; 0, quieto. */
  const saliendo = useRef(0);

  const visto = useRef<Visto | null>(null);
  useLayoutEffect(() => {
    const antes = visto.current;
    visto.current = { clave, lugar, total, hueco, plegado: tira, tirando };
    const m = ladoMapa.current;
    const c = ladoChat.current;
    if (!antes || !c || (antes.hueco === hueco && (antes.lugar === lugar || !hueco))) return;
    const eje: Eje = lugar === "arriba" ? "Y" : "X";
    const quieto = antes.clave !== clave || antes.total !== total || !antes.total || tirando || antes.tirando || reducido();
    const mx = m ? corrido(m, eje) : 0;
    const cx = corrido(c, "X");
    if (quieto) {
      for (const n of [m, c]) cortar(n);
      saliendo.current = 0;
      if (!hueco) setDibujado(0);
      return;
    }
    // Afuera: a la derecha de su lugar o por encima.
    const fuera = (h: number) => (lugar === "arriba" ? -h : h);
    if (antes.hueco && hueco && (antes.lugar !== lugar || !alCostado)) {
      // En otro lugar entra desde el suyo; si sólo cambió de medida, ya está donde va.
      for (const n of antes.lugar !== lugar ? [m, c] : []) cortar(n);
      saliendo.current = 0;
      if (antes.lugar === lugar || !m) return;
      if (lugar === "flotando") asomar(m, true);
      else deslizar(m, eje, fuera(hueco), 0);
      return;
    }
    if (alCostado) {
      // El chat queda centrado en su lugar: se corre la mitad de lo que se corre el borde del mapa. Al plegar no hay chat que mover.
      if (tira || antes.plegado) deslizar(c, "X", 0, 0);
      else deslizar(c, "X", cx + (hueco - antes.hueco) / 2, 0);
    }
    // Arriba no hay chat que mover: la conversación se ancla abajo (`anclarFondo`) y la franja sólo cubre o descubre lo de más arriba.
    if (!m) return;
    if (hueco) {
      // Volvió a mitad de la salida: arranca de donde se veía.
      const borde = antes.hueco || saliendo.current;
      if (lugar === "flotando") asomar(m, true);
      else deslizar(m, eje, borde ? fuera(hueco - borde) + mx : fuera(hueco), 0);
      saliendo.current = 0;
      return;
    }
    saliendo.current = antes.hueco;
    const termino = () => {
      saliendo.current = 0;
      setDibujado(0);
    };
    const sale = lugar === "flotando" ? asomar(m, false) : deslizar(m, eje, mx, fuera(antes.hueco));
    if (sale) sale.onfinish = termino;
    else termino();
  }, [clave, lugar, alCostado, total, hueco, tira, tirando]);

  const cual: ConDivisor = lugar === "arriba" ? "arriba" : "costado";
  const limites = franja ? { va: franja.alto, min: franja.min, max: franja.max } : { va: r.mapa, min: r.min, max: r.max };
  const poner = useCallback((px: number | null, guardar = true) => {
    const v = px === null ? null : Math.round(px / u);
    setElegidos((e) => ({ ...e, [cual]: v }));
    if (guardar) anotar(CLAVE[cual], v === null ? null : String(v));
  }, [u, cual]);
  const dentro = (px: number) => Math.min(Math.max(px, limites.min), limites.max);

  const soltarRef = useRef<(() => void) | null>(null);
  useEffect(() => () => soltarRef.current?.(), []);
  /** Sigue el puntero hasta soltar. `alFin` sólo si llegó a mover: un clic no elige nada. */
  const seguir = (e: ReactPointerEvent<HTMLElement>, alMover: (dx: number, dy: number) => void, alFin: () => void) => {
    // Con otro ya puesto, el de antes termina donde quedó.
    soltarRef.current?.();
    const { clientX: x0, clientY: y0, pointerId } = e;
    let movio = false;
    const mover = (e2: PointerEvent) => {
      if (e2.pointerId !== pointerId) return;
      const [dx, dy] = [e2.clientX - x0, e2.clientY - y0];
      if (!movio && Math.hypot(dx, dy) < 3) return;
      if (!movio) setTirando(true);
      movio = true;
      alMover(dx, dy);
    };
    const alLevantar = (e2: PointerEvent) => e2.pointerId === pointerId && soltar();
    const alEsconder = () => document.hidden && soltar();
    const soltar = () => {
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", alLevantar);
      window.removeEventListener("pointercancel", alLevantar);
      document.removeEventListener("visibilitychange", alEsconder);
      soltarRef.current = null;
      setTirando(false);
      if (movio) alFin();
    };
    soltarRef.current = soltar;
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", alLevantar);
    window.addEventListener("pointercancel", alLevantar);
    document.addEventListener("visibilitychange", alEsconder);
  };
  const tirar = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || tira) return;
    let ultimo = limites.va;
    seguir(
      e,
      (dx, dy) => poner((ultimo = dentro(limites.va + (franja ? dy : -dx))), false),
      () => poner(ultimo),
    );
  };
  const tecla = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (tira) return;
    const [mas, menos] = franja ? ["ArrowDown", "ArrowUp"] : ["ArrowLeft", "ArrowRight"];
    if (e.key === mas || e.key === menos) poner(dentro(limites.va + (e.key === mas ? PASO_TECLA : -PASO_TECLA)));
    else if (e.key === "Home" || e.key === "Enter") poner(null);
    else return;
    e.preventDefault();
  };

  const dejar = useCallback((f: Flotando, guardar = true) => {
    setFlota(f);
    if (guardar) anotar(CLAVE_FLOTANDO, JSON.stringify(f));
  }, []);
  const agarrar = (e: ReactPointerEvent<HTMLDivElement>) => {
    const t = e.target as Element;
    if (!flotante || e.button !== 0 || !t.closest(".flujo-cab") || t.closest("button:not(.flujo-cab-mover)")) return;
    let ultimo = flota;
    seguir(
      e,
      (dx, dy) => dejar((ultimo = moverFlotante(flota, flotante, flotante.x + dx, flotante.y + dy, u)), false),
      () => dejar(ultimo),
    );
  };
  const llevar = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!flotante || !(e.target as Element).closest(".flujo-cab-mover")) return;
    const paso = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!paso) return;
    e.preventDefault();
    dejar(moverFlotante(flota, flotante, flotante.x + paso[0]! * PASO_TECLA, flotante.y + paso[1]! * PASO_TECLA, u));
  };
  const alAchicar = useCallback(
    (achicado: boolean) =>
      setFlota((f) => {
        const v = { ...f, achicado };
        anotar(CLAVE_FLOTANDO, JSON.stringify(v));
        return v;
      }),
    [],
  );
  const achicado = lugar === "flotando" && flota.achicado;
  // Arrastrar el recuadro no vuelve a dibujar el mapa.
  const dibujo = useMemo(() => mapa({ achicado, alAchicar }), [mapa, achicado, alAchicar]);
  const detalleAncho = { "--flujo-detalle": `${(franja ?? flotante)?.detalle ?? 0}px` } as CSSProperties;
  const estiloMapa: CSSProperties = flotante
    ? { ...detalleAncho, width: flotante.w, height: flotante.h, translate: `${flotante.x}px ${flotante.y}px` }
    : lugar === "arriba"
      ? { ...detalleAncho, height: medida }
      : { width: medida };

  return (
    <div ref={caja} className="flujo-lugar" data-lugar={lugar} data-tirando={tirando || undefined}>
      <div ref={ladoChat} className="flujo-lugar-chat" data-plegado={tira || undefined} inert={tira} style={tira ? { width: total - (entra ? suelto.mapa + DIVISOR * u : 0) } : lugar === "arriba" ? { top: hueco, right: 0 } : { right: alCostado ? hueco : 0 }}>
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
      {medida ? (
        <div ref={ladoMapa} className="flujo-lugar-mapa" inert={!hueco} style={estiloMapa} onPointerDown={agarrar} onKeyDown={llevar}>
          {lugar === "flotando" ? null : (
            <div
              role="separator"
              tabIndex={0}
              className="flujo-lugar-divisor"
              data-activo={tirando || undefined}
              data-fijo={tira || undefined}
              aria-orientation={franja ? "horizontal" : "vertical"}
              aria-label={tr(franja ? "flujoLugar.divisorAlto" : "flujoLugar.divisor")}
              aria-valuemin={Math.round(limites.min)}
              aria-valuemax={Math.round(Math.max(limites.max, limites.va))}
              aria-valuenow={Math.round(limites.va)}
              title={tira ? undefined : tr(franja ? "flujoLugar.divisorAltoTip" : "flujoLugar.divisorTip")}
              onPointerDown={tirar}
              onDoubleClick={() => {
                if (!tira) poner(null);
              }}
              onKeyDown={tecla}
            />
          )}
          {tira || !alCostado ? null : (
            <button type="button" className="flujo-lugar-plegar" aria-label={tr("flujo.plegarChat")} title={tr("flujo.plegarChat")} onClick={() => alPlegar(true)}>
              <ChevronsLeft size={13} strokeWidth={2} aria-hidden />
            </button>
          )}
          <Fragment key="mapa">{dibujo}</Fragment>
        </div>
      ) : null}
    </div>
  );
}
