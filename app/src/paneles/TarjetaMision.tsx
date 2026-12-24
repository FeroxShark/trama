// Los bloques del resumen de «Misión» y la tarjeta con el detalle de cada uno. Con mouse, pasar por un bloque deja su detalle flotando al
// costado del panel; tocar su título o su flecha lo abre hacia abajo, dentro del panel, y queda así hasta que se vuelva a tocar (se recuerda
// entre reinicios, `mision-logica.ts`). Sin mouse (celular) el detalle sólo se despliega adentro del bloque. La demora, el cruce hasta la
// tarjeta y el «una sola a la vez» son los de los tooltips (`controlTip`), en un grupo propio.
import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { controlTip, escaparTip, grupoTip, ubicarAlCostado, type ControlTip, type Costado } from "../ui/apoyo-logica";
import { MODO } from "../modo";
import { soloCierra } from "../toque-afuera";
import { alternarAbierto, CLAVE_ABIERTOS_MISION, flotaAlPasar, leerAbiertos } from "./mision-logica";

/** Lo que tarda en salir con el mouse quieto encima y lo que da para cruzar hasta la tarjeta. */
const DEMORA_MS = 150;
const CRUCE_MS = 180;

export type Tarjetas = {
  /** Los bloques abiertos a mano: quedan abiertos en el panel y se recuerdan. */
  abiertos: readonly string[];
  /** Sin mouse: el detalle va adentro del bloque. */
  enLugar: boolean;
  /** La tarjeta que flota al costado ahora (mouse encima de un bloque que no está abierto a mano). */
  flotante: string | null;
  entrar(id: string): void;
  salir(id: string): void;
  /** Abre o cierra a mano el bloque (su título o su flecha). */
  alternar(id: string): void;
  /** Abre a mano el bloque, sin cerrar los demás (los enlaces que piden verlo). */
  fijar(id: string): void;
  /** Cierra la tarjeta flotante. No toca los bloques abiertos a mano. */
  cerrar(): void;
};

/** `inicial`: los bloques que una captura pide abiertos. Con `MODO.datosFijos` no se lee ni se guarda nada del usuario. */
export function useTarjetas(enLugar: boolean, inicial: readonly string[]): Tarjetas {
  const [abiertos, setAbiertos] = useState<string[]>(() => (MODO.datosFijos ? [...inicial] : leerAbiertos(guardado())));
  useEffect(() => {
    if (!MODO.datosFijos) guardar(abiertos);
  }, [abiertos]);
  const [encima, setEncima] = useState<string | null>(null);
  const [grupo] = useState(grupoTip);
  const controles = useRef(new Map<string, ControlTip>());
  const control = useCallback(
    (id: string) => {
      let c = controles.current.get(id);
      if (!c) {
        c = controlTip((si) => setEncima((v) => (si ? id : v === id ? null : v)), { demora: DEMORA_MS, cruce: CRUCE_MS, grupo });
        controles.current.set(id, c);
      }
      return c;
    },
    [grupo],
  );
  useEffect(() => () => controles.current.forEach((c) => c.soltar()), []);
  const cerrar = useCallback(() => {
    controles.current.forEach((c) => c.cerrarYa());
    setEncima(null);
  }, []);
  const alternar = useCallback((id: string) => {
    // Al cerrarlo con el mouse todavía encima, no vuelve a flotar hasta que el mouse salga y entre de nuevo.
    setEncima((e) => (e === id && abiertos.includes(id) ? null : e));
    setAbiertos((v) => alternarAbierto(v, id));
  }, [abiertos]);
  const fijar = useCallback((id: string) => setAbiertos((v) => (v.includes(id) ? v : [...v, id])), []);

  const flotante = encima !== null && flotaAlPasar(abiertos.includes(encima), enLugar) ? encima : null;

  // Escape y el clic afuera cierran la flotante. Las abiertas a mano no se cierran así: se cierran con su título o su flecha.
  useEffect(() => {
    if (!flotante) return;
    const tarjeta = () => document.querySelector<HTMLElement>(`[data-tarjeta="${flotante}"]`);
    const bloque = () => document.querySelector<HTMLElement>(`[data-bloque="${flotante}"]`);
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".visor, .visor-img, dialog[open]")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      // Primero el ⓘ o la ayuda que esté abierta adentro.
      if (escaparTip()) return;
      if (tarjeta()?.contains(document.activeElement)) bloque()?.querySelector<HTMLElement>(".ms-abrir")?.focus();
      cerrar();
    };
    const tocar = (e: PointerEvent) => {
      const de = e.target as Element;
      if (tarjeta()?.contains(de) || bloque()?.contains(de) || de.closest?.(".apoyo-tip, #tip, .visor, dialog")) return;
      soloCierra(e);
      cerrar();
    };
    addEventListener("keydown", tecla, true);
    addEventListener("pointerdown", tocar, true);
    return () => {
      removeEventListener("keydown", tecla, true);
      removeEventListener("pointerdown", tocar, true);
    };
  }, [flotante, cerrar]);

  return {
    abiertos,
    enLugar,
    flotante,
    entrar: (id) => {
      if (!enLugar && !abiertos.includes(id)) control(id).entrar();
    },
    salir: (id) => {
      if (!enLugar) control(id).salir();
    },
    alternar,
    fijar,
    cerrar,
  };
}

function guardado(): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(CLAVE_ABIERTOS_MISION);
  } catch {
    return null;
  }
}

function guardar(lista: readonly string[]) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(CLAVE_ABIERTOS_MISION, JSON.stringify(lista));
  } catch {}
}

/** De qué lado del panel salen las tarjetas: hacia donde hay más ventana. */
function useCostado(ref: RefObject<HTMLElement | null>): Costado {
  const [lado, setLado] = useState<Costado>("izquierda");
  useLayoutEffect(() => {
    const medir = () => {
      const r = (ref.current?.closest(".cs") ?? ref.current)?.getBoundingClientRect();
      if (r) setLado(r.left >= innerWidth - r.right ? "izquierda" : "derecha");
    };
    medir();
    addEventListener("resize", medir);
    return () => removeEventListener("resize", medir);
  }, [ref]);
  return lado;
}

export function Bloque({ id, titulo, tarjetas, resumen, children }: { id: string; titulo: string; tarjetas: Tarjetas; resumen: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  const idCab = useId();
  const idTarjeta = useId();
  const lado = useCostado(ref);
  const fijada = tarjetas.abiertos.includes(id);
  const flotante = tarjetas.flotante === id;
  // Abierta a mano (o sin mouse), la tarjeta va dentro del bloque; flotando, sale al costado.
  const dentro = fijada || tarjetas.enLugar;
  return (
    <section
      ref={ref}
      className="ms-sec ms-bloque"
      data-bloque={id}
      data-abierto={fijada || flotante || undefined}
      data-fijada={fijada || undefined}
      data-desplegada={(dentro && (fijada || flotante)) || undefined}
      data-flecha={tarjetas.enLugar ? "abajo" : lado}
      aria-labelledby={idCab}
      onPointerEnter={(e) => e.pointerType !== "touch" && tarjetas.entrar(id)}
      onPointerLeave={(e) => e.pointerType !== "touch" && tarjetas.salir(id)}
    >
      <h4 id={idCab}>
        {/* El botón se estira sobre todo el bloque (mision.css); lo que se toca adentro va por encima. */}
        <button
          type="button"
          className="ms-abrir"
          aria-expanded={fijada}
          aria-controls={idTarjeta}
          onClick={(e) => {
            const abre = !fijada;
            tarjetas.alternar(id);
            // Con el teclado, al abrirlo el foco entra a la tarjeta.
            if (abre && e.detail === 0 && !tarjetas.enLugar) requestAnimationFrame(() => document.getElementById(idTarjeta)?.focus({ preventScroll: true }));
          }}
        >
          <span>{titulo}</span>
          <ChevronDown className="ms-flecha" size={15} strokeWidth={2} aria-hidden />
        </button>
      </h4>
      {resumen}
      <Tarjeta id={idTarjeta} bloque={id} titulo={titulo} abierta={fijada || flotante} enLugar={dentro} fila={ref} alEntrar={() => tarjetas.entrar(id)}>
        {children}
      </Tarjeta>
    </section>
  );
}

/** El detalle. Queda siempre montado (así no pierde la pestaña ni lo desplegado) y, cerrado, oculto. */
function Tarjeta({ id, bloque, titulo, abierta, enLugar, fila, alEntrar, children }: { id: string; bloque: string; titulo: string; abierta: boolean; enLugar: boolean; fila: RefObject<HTMLElement | null>; alEntrar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [destino, setDestino] = useState<Element | null>(null);
  // Afuera del panel (que recorta y contiene lo `fixed`) pero adentro de `.app`, de donde salen sus estilos.
  useEffect(() => setDestino(fila.current?.closest(".app") ?? document.body), [fila]);

  useLayoutEffect(() => {
    const el = ref.current;
    const de = fila.current;
    if (!el || !de || !abierta || enLugar) return;
    const panel = de.closest(".cs") ?? de;
    const poner = () => {
      el.style.width = "";
      const medir = () => ubicarAlCostado(panel.getBoundingClientRect(), de.getBoundingClientRect(), { ancho: el.offsetWidth, alto: el.offsetHeight }, { ancho: innerWidth, alto: innerHeight });
      el.style.width = `${medir().ancho}px`;
      // El alto depende del ancho: se ubica recién con el definitivo.
      const u = medir();
      el.style.left = `${u.x}px`;
      el.style.top = `${u.y}px`;
      el.dataset.lado = u.lado;
    };
    poner();
    const ro = new ResizeObserver(poner);
    ro.observe(el);
    ro.observe(panel);
    addEventListener("resize", poner);
    panel.addEventListener("scroll", poner, true);
    return () => {
      ro.disconnect();
      removeEventListener("resize", poner);
      panel.removeEventListener("scroll", poner, true);
    };
  }, [abierta, enLugar, fila, destino]);

  const cuerpo = (
    <div
      ref={ref}
      id={id}
      className="ms ms-tarjeta"
      data-tarjeta={bloque}
      data-en-lugar={enLugar || undefined}
      role="region"
      aria-label={titulo}
      tabIndex={-1}
      hidden={!abierta}
      // El mouse que llega a la tarjeta frena el cierre (React lo cuenta como seguir adentro del bloque, salvo al volver de afuera).
      onPointerEnter={(e) => e.pointerType !== "touch" && alEntrar()}
    >
      {children}
    </div>
  );
  return enLugar ? cuerpo : destino ? createPortal(cuerpo, destino) : null;
}
