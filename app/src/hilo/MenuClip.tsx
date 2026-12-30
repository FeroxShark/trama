// El menú del clip en el celular: la caja se abre hacia arriba. No es una hoja aparte ni mueve el chat: es una superficie que sale de
// atrás de la caja con sus mismos bordes, así las dos se ven como una sola pieza. Todo se mueve con `transform` y `opacity`, con
// transiciones de CSS: se puede cortar a la mitad y sigue desde donde estaba. Va adentro de la caja (`.caja`, o el globo `.yo` al
// editar un mensaje), que mientras tanto pinta su fondo por detrás (adjuntar-celular.css).
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent as EventoRaton, type PointerEvent } from "react";
import { useAtrasHoja } from "../angosto";
import { t } from "../i18n";
import { bajaAlSoltar, conDedo } from "./hoja-celular-logica";
import { DibujoArchivos, DibujoCamara, DibujoFotos, DibujoPegar } from "./iconos-clip";

export type OpcionClip = "fotos" | "camara" | "archivos";

/** Lo que tarda en bajar (el CSS usa lo mismo): recién ahí se desmonta, o entra lo pegado. */
export const SALIDA_MS = 240;

const OPCIONES = [
  ["fotos", DibujoFotos, "adjuntar.fotos"],
  ["camara", DibujoCamara, "adjuntar.camara"],
  ["archivos", DibujoArchivos, "adjuntar.archivos"],
] as const;

type Dedo = { id: number; x: number; y: number; ult: number; t: number; v: number; fila: HTMLElement | null; arrastra: boolean };

export function MenuClip({
  id,
  abierta,
  pegables,
  porTeclado,
  alElegir,
  alPegar,
  alCerrar,
}: {
  id: string;
  abierta: boolean;
  /** Las imágenes copiadas: con alguna aparece «Pegar imagen». */
  pegables: readonly File[];
  /** Se abrió sin el dedo (teclado o lector de pantalla): el foco va a la primera opción. */
  porTeclado: boolean;
  alElegir: (cual: OpcionClip) => void;
  alPegar: () => void;
  alCerrar: () => void;
}) {
  const [montado, setMontado] = useState(false);
  const [puesto, setPuesto] = useState(false);
  if (abierta && !montado) setMontado(true);
  const ventana = useRef<HTMLDivElement>(null);
  const cuerpo = useRef<HTMLDivElement>(null);
  const cerrar = useRef(alCerrar);
  cerrar.current = alCerrar;
  useAtrasHoja(abierta, alCerrar, "hoja");

  useLayoutEffect(() => {
    if (!montado) return;
    if (!abierta) {
      setPuesto(false);
      const reloj = setTimeout(() => setMontado(false), SALIDA_MS);
      return () => clearTimeout(reloj);
    }
    const v = ventana.current!;
    // Para qué lado hay lugar: en la caja siempre es arriba; un mensaje que se edita puede estar pegado al borde de arriba del chat.
    const caja = v.closest<HTMLElement>(".caja, .yo");
    const tope = caja?.closest(".conv")?.parentElement ?? v.closest(".hilo");
    if (caja && tope) {
      const c = caja.getBoundingClientRect();
      const m = tope.getBoundingClientRect();
      const arriba = c.top - m.top;
      v.dataset.lado = arriba < v.offsetHeight && m.bottom - c.bottom > arriba ? "abajo" : "arriba";
      // Un mensaje que se edita en una pantalla baja puede no tener lugar para ningún lado: el chat corre lo que falta, o la última opción
      // queda cortada contra la caja de abajo.
      const falta = v.dataset.lado === "abajo" ? v.getBoundingClientRect().bottom - m.bottom : 0;
      if (falta > 0) tope.scrollTop += Math.ceil(falta);
    }
    cuerpo.current!.style.removeProperty("--tiro");
    cuerpo.current!.querySelectorAll("[data-elegida]").forEach((x) => x.removeAttribute("data-elegida"));
    // Que el navegador vea el estado cerrado antes de abrir: sin esto no hay transición.
    void cuerpo.current!.getBoundingClientRect();
    setPuesto(true);
  }, [abierta, montado]);

  // «Pegar imagen» llega un instante después de abrir: el menú crece desde donde estaba, sin salto.
  const habia = useRef(false);
  useLayoutEffect(() => {
    const hay = pegables.length > 0;
    const fila = cuerpo.current?.querySelector<HTMLElement>('[data-op="pegar"]');
    if (hay && !habia.current && puesto && fila && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const signo = ventana.current!.dataset.lado === "abajo" ? -1 : 1;
      cuerpo.current!.animate([{ translate: `0 ${signo * fila.offsetHeight}px` }, { translate: "0 0" }], { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" });
    }
    habia.current = hay;
  }, [pegables, puesto]);

  // Esc, tocar fuera y, para el lector de pantalla, lo de atrás apagado.
  useEffect(() => {
    if (!abierta || !montado) return;
    const v = ventana.current!;
    const caja = v.closest<HTMLElement>(".caja, .yo");
    const clip = () => caja?.querySelector<HTMLElement>("[data-adj-clip]");
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      cerrar.current();
    };
    const afuera = (e: Event) => {
      const n = e.target as Element;
      // El velo cierra en su `onClick`: cerrando al apoyar, el clic caería en lo que tapaba.
      if (!v.contains(n) && !n.closest?.(".adj-velo") && !clip()?.contains(n)) cerrar.current();
    };
    addEventListener("keydown", tecla, true);
    document.addEventListener("pointerdown", afuera, true);
    const casa = caja?.classList.contains("caja") ? caja.closest<HTMLElement>(".hilo") : null;
    const atras = casa ? [...casa.children].filter((n): n is HTMLElement => n instanceof HTMLElement && !n.inert && !n.contains(caja)) : [];
    for (const n of atras) n.inert = true;
    return () => {
      removeEventListener("keydown", tecla, true);
      document.removeEventListener("pointerdown", afuera, true);
      for (const n of atras) n.inert = false;
      if (v.contains(document.activeElement)) clip()?.focus({ preventScroll: true });
    };
  }, [abierta, montado]);

  useEffect(() => {
    if (puesto && porTeclado) cuerpo.current?.querySelector<HTMLElement>("[data-op]")?.focus({ preventScroll: true });
  }, [puesto, porTeclado]);

  // --- El dedo: la respuesta sale al apoyar, y tirando del menú se baja ---
  const dedo = useRef<Dedo | null>(null);
  const arrastro = useRef(-Infinity);
  const soltarFila = () => dedo.current?.fila?.removeAttribute("data-apretada");
  const apoyar = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || dedo.current) return;
    const fila = (e.target as Element).closest<HTMLElement>("[data-op]");
    dedo.current = { id: e.pointerId, x: e.clientX, y: e.clientY, ult: e.clientY, t: e.timeStamp, v: 0, fila, arrastra: false };
    if (!fila) return;
    const r = fila.getBoundingClientRect();
    fila.style.setProperty("--x", `${e.clientX - r.left}px`);
    fila.style.setProperty("--y", `${e.clientY - r.top}px`);
    fila.setAttribute("data-apretada", "");
    if (e.pointerType === "touch") navigator.vibrate?.(8);
  };
  const signo = () => (ventana.current?.dataset.lado === "abajo" ? -1 : 1);
  const mover = (e: PointerEvent<HTMLDivElement>) => {
    const d = dedo.current;
    if (!d || d.id !== e.pointerId) return;
    if (!d.arrastra) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 10) return;
      soltarFila();
      d.arrastra = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      cuerpo.current!.setAttribute("data-arrastra", "");
    }
    d.v = ((e.clientY - d.ult) / Math.max(1, e.timeStamp - d.t)) * 1000;
    d.ult = e.clientY;
    d.t = e.timeStamp;
    cuerpo.current!.style.setProperty("--tiro", `${conDedo((e.clientY - d.y) * signo()) * signo()}px`);
  };
  const levantar = (e: PointerEvent<HTMLDivElement>, cortado = false) => {
    const d = dedo.current;
    if (!d || d.id !== e.pointerId) return;
    soltarFila();
    dedo.current = null;
    if (!d.arrastra) return;
    arrastro.current = performance.now();
    cuerpo.current!.removeAttribute("data-arrastra");
    // Si se quedó quieto antes de soltar, no hay tirón.
    const v = e.timeStamp - d.t > 80 ? 0 : d.v * signo();
    // Al cerrar, `--tiro` queda: la bajada sigue desde donde la dejó el dedo.
    if (!cortado && bajaAlSoltar((e.clientY - d.y) * signo(), v, cuerpo.current!.offsetHeight)) cerrar.current();
    else cuerpo.current!.style.removeProperty("--tiro");
  };
  const elegir = (e: EventoRaton<HTMLButtonElement>, hacer: () => void) => {
    if (!abierta || performance.now() - arrastro.current < 250) return;
    // El gesto del dibujo se sigue viendo mientras el menú baja.
    e.currentTarget.setAttribute("data-elegida", "");
    hacer();
  };

  if (!montado) return null;
  return (
    <div className="adj-menu" data-abierto={puesto || undefined}>
      <div className="adj-velo" data-agarre="" onClick={() => cerrar.current()} />
      <div ref={ventana} className="adj-ventana">
        <div
          ref={cuerpo}
          id={id}
          className="adj-cuerpo"
          role="dialog"
          aria-label={t("adjuntar.titulo")}
          data-agarre=""
          onPointerDown={apoyar}
          onPointerMove={mover}
          onPointerUp={levantar}
          onPointerCancel={(e) => levantar(e, true)}
        >
          {OPCIONES.map(([cual, Dibujo, nombre], i) => (
            <button key={cual} type="button" className="adj-op" data-op={cual} style={{ "--i": OPCIONES.length - i } as React.CSSProperties} onMouseDown={(e) => e.preventDefault()} onClick={(e) => elegir(e, () => alElegir(cual))}>
              <Dibujo />
              <b>{t(nombre)}</b>
            </button>
          ))}
          {pegables.length ? (
            <button type="button" className="adj-op" data-op="pegar" style={{ "--i": 0 } as React.CSSProperties} onMouseDown={(e) => e.preventDefault()} onClick={(e) => elegir(e, alPegar)}>
              <DibujoPegar />
              <b>{t("adjuntar.pegar")}</b>
              <Copiada archivo={pegables[0]} />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** La imagen copiada, chiquita, al final de «Pegar imagen»: se ve qué se va a pegar. */
function Copiada({ archivo }: { archivo: File }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    const u = URL.createObjectURL(archivo);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [archivo]);
  // Lo que no se puede mostrar no deja un ícono roto.
  return url ? <img className="adj-copiada" src={url} alt="" onError={(e) => (e.currentTarget.style.visibility = "hidden")} /> : null;
}
