// Los bloques del resumen de «Misión» y la tarjeta con el detalle de cada uno. Con mouse la tarjeta sale al costado del panel (al
// dejarlo encima, o fija con un clic); en el celular el bloque se despliega en el lugar. La demora, el cruce hasta la tarjeta y el
// «una sola a la vez» son los de los tooltips (`controlTip`), en un grupo propio.
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { controlTip, escaparTip, grupoTip, ubicarAlCostado, type ControlTip, type Costado } from "../ui/apoyo-logica";

/** Lo que tarda en salir con el mouse quieto encima y lo que da para cruzar hasta la tarjeta. */
const DEMORA_MS = 150;
const CRUCE_MS = 180;

export type Tarjetas = {
  abierta: string | null;
  /** La abierta quedó fija con un clic. */
  fija: boolean;
  /** Sin mouse: el detalle va adentro del bloque. */
  enLugar: boolean;
  entrar(id: string): void;
  salir(id: string): void;
  alternar(id: string): void;
  fijar(id: string): void;
  cerrar(): void;
};

export function useTarjetas(enLugar: boolean, inicial: string | null): Tarjetas {
  const [fija, setFija] = useState<string | null>(inicial);
  const [encima, setEncima] = useState<string | null>(null);
  const fijaRef = useRef(fija);
  fijaRef.current = fija;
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
    setFija(null);
    setEncima(null);
  }, []);
  const fijar = useCallback(
    (id: string) => {
      if (!enLugar) control(id).abrirYa();
      setFija(id);
    },
    [control, enLugar],
  );
  const abierta = fija ?? (enLugar ? null : encima);

  // Escape y el clic afuera la cierran. En el celular no: queda desplegada hasta que se vuelve a tocar.
  useEffect(() => {
    if (!abierta || enLugar) return;
    const tarjeta = () => document.querySelector<HTMLElement>(`[data-tarjeta="${abierta}"]`);
    const bloque = () => document.querySelector<HTMLElement>(`[data-bloque="${abierta}"]`);
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".visor, dialog[open]")) return;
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
      cerrar();
    };
    addEventListener("keydown", tecla, true);
    addEventListener("pointerdown", tocar, true);
    return () => {
      removeEventListener("keydown", tecla, true);
      removeEventListener("pointerdown", tocar, true);
    };
  }, [abierta, enLugar, cerrar]);

  return {
    abierta,
    fija: fija !== null,
    enLugar,
    entrar: (id) => {
      if (!enLugar && fijaRef.current === null) control(id).entrar();
    },
    salir: (id) => {
      if (!enLugar) control(id).salir();
    },
    alternar: (id) => (fijaRef.current === id ? cerrar() : fijar(id)),
    fijar,
    cerrar,
  };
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
  const abierta = tarjetas.abierta === id;
  const Flecha = tarjetas.enLugar ? ChevronDown : lado === "izquierda" ? ChevronLeft : ChevronRight;
  return (
    <section
      ref={ref}
      className="ms-sec ms-bloque"
      data-bloque={id}
      data-abierto={abierta || undefined}
      aria-labelledby={idCab}
      onPointerEnter={(e) => e.pointerType !== "touch" && tarjetas.entrar(id)}
      onPointerLeave={(e) => e.pointerType !== "touch" && tarjetas.salir(id)}
    >
      <h4 id={idCab}>
        {/* El botón se estira sobre todo el bloque (mision.css); lo que se toca adentro va por encima. */}
        <button
          type="button"
          className="ms-abrir"
          aria-expanded={abierta}
          aria-controls={idTarjeta}
          onClick={(e) => {
            tarjetas.alternar(id);
            // Con el teclado, el foco entra a la tarjeta que quedó fija.
            if (e.detail === 0 && !tarjetas.enLugar) requestAnimationFrame(() => document.getElementById(idTarjeta)?.focus({ preventScroll: true }));
          }}
        >
          <span>{titulo}</span>
          <Flecha className="ms-flecha" size={15} strokeWidth={2} aria-hidden />
        </button>
      </h4>
      {resumen}
      <Tarjeta id={idTarjeta} bloque={id} titulo={titulo} abierta={abierta} enLugar={tarjetas.enLugar} fila={ref} alEntrar={() => tarjetas.entrar(id)}>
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
