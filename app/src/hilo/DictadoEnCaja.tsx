// Animación del dictado adentro de la caja del líder (propuesta A + trazos suaves de C):
// 1. Hablando: el logo del modelo elegido baja a la caja (al final del borrador) y reacciona al volumen real (`nivelVoz`)
//    cada ~120 ms (o un latido suave si el navegador devuelve `null`).
// 2. Transcribiendo: el logo escribe en el lugar con trazos suaves del largo hablado (`segundosDe`) y, pasados 4 s, muestra
//    cuánto lleva («Transcribiendo · 5 s»), sin tapar nunca el nombre ni el logo del modelo ni cambiar el alto de la caja.
// 3. Al llegar las palabras: entran al borrador al instante y encima una copia convierte cada trazo en palabra mientras el
//    logo recorre el renglón y vuelve en arco a su lugar en el botón del modelo.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { t as tr } from "../i18n";
import { MODO } from "../modo";
import {
  escalaLogoVoz,
  escalonVoz,
  estadoRayoVoz,
  etiquetaEspera,
  fasesTrazo,
  MUESTRA_VOZ_MS,
  pasoPalabraDictado,
  puedeMostrarLlegada,
  separarLlegada,
  ubicacionEnCaja,
  UMBRAL_RELOJ_S,
  type UbicacionCaja,
} from "./dictado-caja-logica";
import {
  escucharEntregas,
  escucharFases,
  faseDe,
  nivelVoz,
  segundosDe,
  transcribiendoDesde,
  type EntregaDictado,
  type Fase,
} from "./dictado-chat";
import { enFase, LogoVivo } from "./LogoTrabaja";
import { puntosDeCurva, type Punto } from "./logo-trabaja-logica";
import "./dictado-caja.css";

type Props = {
  clave: string;
  modelo: string;
  texto: string;
  cajaRef: RefObject<HTMLTextAreaElement | null>;
  casaLogo: RefObject<HTMLElement | null>;
};

type CajaGeo = {
  left: number;
  top: number;
  width: number;
  height: number;
  scrollLeft: number;
  scrollTop: number;
  lh: number;
  padTop: number;
  padRight: number;
  padBottom: number;
  padLeft: number;
  logoPx: number;
  escalaRem: number;
  espejo: CSSProperties;
};

type Vuelo = { de: Punto; a: Punto; ms: number; tipo: "ida" | "vuelta" };

/** Entregas ya animadas: volver a un chat no repite lo que ya entró. */
const entregasVistas = new Set<number>();

const reducido = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const quieto = () => reducido() || (typeof document.hasFocus === "function" && !document.hasFocus());
const remPx = () => (typeof getComputedStyle === "function" && parseFloat(getComputedStyle(document.documentElement).fontSize)) || 16;

let lienzo: CanvasRenderingContext2D | null = null;
function medirEtiquetaPx(texto: string, rem: number): number {
  if (!texto) return 0;
  try {
    lienzo ??= document.createElement("canvas").getContext("2d");
    if (!lienzo) return texto.length * 7.5;
    const body = getComputedStyle(document.body);
    // `--letra-4` es 0.75rem con font-weight 500 (igual que `.dic-etiq`).
    lienzo.font = `500 ${(0.75 * rem).toFixed(2)}px ${body.fontFamily}`;
    return Math.ceil(lienzo.measureText(texto).width) + 2;
  } catch {
    return texto.length * 7.5;
  }
}

function centroDe(el: Element | null): Punto | null {
  const r = el?.getBoundingClientRect();
  return r && r.width > 0 && r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}

function leerGeo(ta: HTMLTextAreaElement): CajaGeo {
  const cs = getComputedStyle(ta);
  const rem = remPx();
  const fs = parseFloat(cs.fontSize) || rem;
  const lh = parseFloat(cs.lineHeight) || fs * 1.45;
  const padTop = parseFloat(cs.paddingTop) || 0;
  const padRight = parseFloat(cs.paddingRight) || 0;
  const padBottom = parseFloat(cs.paddingBottom) || 0;
  const padLeft = parseFloat(cs.paddingLeft) || 0;
  return {
    left: ta.offsetLeft,
    top: ta.offsetTop,
    width: ta.clientWidth,
    height: ta.clientHeight,
    scrollLeft: ta.scrollLeft,
    scrollTop: ta.scrollTop,
    lh,
    padTop,
    padRight,
    padBottom,
    padLeft,
    logoPx: Math.round(1.125 * rem),
    escalaRem: rem / 16,
    espejo: {
      width: `${ta.clientWidth}px`,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      fontWeight: cs.fontWeight,
      fontStyle: cs.fontStyle,
      lineHeight: cs.lineHeight,
      letterSpacing: cs.letterSpacing,
      wordSpacing: cs.wordSpacing,
      tabSize: cs.tabSize,
      paddingTop: cs.paddingTop,
      paddingRight: cs.paddingRight,
      paddingBottom: cs.paddingBottom,
      paddingLeft: cs.paddingLeft,
      borderTopWidth: cs.borderTopWidth,
      borderRightWidth: cs.borderRightWidth,
      borderBottomWidth: cs.borderBottomWidth,
      borderLeftWidth: cs.borderLeftWidth,
      borderStyle: "solid",
      borderColor: "transparent",
      boxSizing: cs.boxSizing as CSSProperties["boxSizing"],
      whiteSpace: cs.whiteSpace as CSSProperties["whiteSpace"],
      overflowWrap: cs.overflowWrap as CSSProperties["overflowWrap"],
      wordBreak: cs.wordBreak as CSSProperties["wordBreak"],
      textIndent: cs.textIndent,
      direction: cs.direction as CSSProperties["direction"],
    },
  };
}

/** Vuelo del logo en arco entre `.cm-casa` y la caja: un solo `transform` y las dos puntas escritas. */
function ViajeroDictado({ vuelo, modelo, alLlegar }: { vuelo: Vuelo; modelo: string; alLlegar: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const avisar = useRef(alLlegar);
  avisar.current = alLlegar;
  useLayoutEffect(() => {
    const n = ref.current;
    if (!n || !n.animate) {
      avisar.current();
      return;
    }
    const ps = puntosDeCurva(vuelo.de, vuelo.a, 10);
    const cuadros: Keyframe[] = ps.map((p, k) => ({
      offset: k / (ps.length - 1),
      transform: `translate(${p.x}px, ${p.y}px)`,
    }));
    const an = n.animate(cuadros, { duration: vuelo.ms, fill: "both", easing: "linear" });
    const red = window.setTimeout(() => avisar.current(), vuelo.ms + 30);
    return () => {
      window.clearTimeout(red);
      an.cancel();
    };
  }, [vuelo]);
  return createPortal(
    <div ref={ref} className="dic-viaja" aria-hidden="true">
      <LogoVivo modelo={modelo} mov="quieto" />
    </div>,
    document.body,
  );
}

const alAnimar = (e: { target: EventTarget }) => enFase((e.target as Element).getAnimations?.() ?? []);

/** El hueco de la fila de botones, en coordenadas del texto del `<textarea>`; `null` si la caja es de un solo piso. */
function huecoDeFila(ta: HTMLTextAreaElement, lh: number): { x: number; y: number; ancho: number } | null {
  const barra = ta.parentElement;
  const mic = barra?.querySelector(".dic .dic-b")?.getBoundingClientRect();
  const clip = barra?.querySelector(":scope > .clip")?.getBoundingClientRect();
  const der = barra?.querySelector(":scope > .barra-der");
  const r = ta.getBoundingClientRect();
  if (!mic || !clip || !der || mic.top < r.bottom - 4) return null;
  const izquierdas = [...der.children].map((c) => c.getBoundingClientRect()).filter((c) => c.width > 0).map((c) => c.left);
  const desde = clip.right + 6;
  const ancho = Math.min(...izquierdas) - 6 - desde;
  return ancho > 0 ? { x: desde - r.left, y: mic.top + mic.height / 2 - r.top - lh / 2, ancho } : null;
}

export function DictadoEnCaja({ clave, modelo, texto, cajaRef, casaLogo }: Props) {
  const forzada = MODO.captura === "lider-dictado" ? (MODO.variante ?? "libre") : null;
  const faseReal = useSyncExternalStore(escucharFases, () => faseDe(clave));
  const fase: Fase =
    forzada === "grabando"
      ? "grabando"
      : forzada === "transcribiendo" || forzada === "transcribiendo-largo"
        ? "transcribiendo"
        : forzada === "error"
          ? "error"
          : forzada === "libre" || forzada === "inseguro"
            ? "libre"
            : faseReal;

  const [llegando, setLlegando] = useState<EntregaDictado | null>(null);
  const [vuelo, setVuelo] = useState<Vuelo | null>(null);
  const [segEspera, setSegEspera] = useState(() => (forzada === "transcribiendo-largo" ? 5 : 0));
  const [medida, setMedida] = useState<{ geo: CajaGeo; ubic: UbicacionCaja } | null>(null);

  const srRef = useRef<HTMLSpanElement>(null);
  const capaRef = useRef<HTMLDivElement>(null);
  const espejoRef = useRef<HTMLDivElement>(null);
  const finRef = useRef<HTMLSpanElement>(null);
  const vozRef = useRef<HTMLSpanElement>(null);
  const logoCajaRef = useRef<HTMLSpanElement>(null);
  const llegaRef = useRef<HTMLDivElement>(null);
  const escritorRef = useRef<HTMLDivElement>(null);
  const ultimaPosLogo = useRef<Punto | null>(null);
  const faseAnterior = useRef<Fase>(fase);
  const pendienteIda = useRef(false);
  const [tickGeo, setTickGeo] = useState(0);

  const activo = fase === "grabando" || fase === "transcribiendo" || llegando !== null;

  // Escucha las entregas del dictado en el mismo cuadro en que entran al borrador.
  useEffect(() => {
    if (forzada) return;
    return escucharEntregas(clave, (e) => {
      if (!puedeMostrarLlegada(entregasVistas, e.id, reducido(), typeof document.hasFocus !== "function" || document.hasFocus())) {
        entregasVistas.add(e.id);
        return;
      }
      entregasVistas.add(e.id);
      setLlegando(e);
    });
  }, [clave, forzada]);

  // Si la persona escribe, borra o manda el mensaje mientras se animan las palabras, se suelta al instante.
  useEffect(() => {
    if (llegando && texto !== llegando.nuevo && texto !== llegando.antes) setLlegando(null);
  }, [llegando, texto]);

  // Al cambiar de chat se limpia cualquier vuelo o llegada pendiente.
  useEffect(() => {
    setLlegando(null);
    setVuelo(null);
  }, [clave]);

  // Reloj de espera mientras transcribe: sin timers antes de 4 s (un solo timeout), después 1 Hz.
  useEffect(() => {
    if (forzada === "transcribiendo-largo") return void setSegEspera(5);
    if (forzada || fase !== "transcribiendo") return void setSegEspera(0);
    const desde = transcribiendoDesde(clave) ?? performance.now();
    let intervalo = 0;
    const actualizar = () => setSegEspera(Math.max(0, Math.floor((performance.now() - desde) / 1000)));
    const ya = (performance.now() - desde) / 1000;
    if (ya >= UMBRAL_RELOJ_S) {
      actualizar();
      intervalo = window.setInterval(actualizar, 1000);
      return () => window.clearInterval(intervalo);
    }
    setSegEspera(0);
    const esperaMs = Math.max(0, Math.ceil((UMBRAL_RELOJ_S - ya) * 1000));
    const t0 = window.setTimeout(() => {
      actualizar();
      intervalo = window.setInterval(actualizar, 1000);
    }, esperaMs);
    return () => {
      window.clearTimeout(t0);
      if (intervalo) window.clearInterval(intervalo);
    };
  }, [clave, fase, forzada]);

  // Etiqueta visible y de lector de pantalla.
  const etiquetaTexto = useMemo(() => {
    if (fase !== "transcribiendo") return "";
    const e = etiquetaEspera(segEspera);
    return e.tipo === "conSegundos" ? tr("dictado.caja.transcribiendoSeg", { s: e.s }) : tr("dictado.caja.transcribiendo");
  }, [fase, segEspera]);

  const textoEstadoSr =
    fase === "grabando"
      ? tr("dictado.caja.escuchando")
      : fase === "transcribiendo"
        ? etiquetaTexto
        : "";

  // Atributos en `.barra-c` para ocultar el placeholder, el logo en casa (sin pisar `LogoTrabaja`) y el texto durante `llegando`.
  const logoFuera = activo || vuelo !== null;
  useLayoutEffect(() => {
    // Desde el elemento propio: al montar, la ref del padre todavía no está puesta.
    const b = srRef.current?.closest<HTMLElement>(".barra-c");
    if (!b) return;
    if (llegando) b.dataset.dic = "llegando";
    else if (fase === "grabando" || fase === "transcribiendo") b.dataset.dic = fase;
    else delete b.dataset.dic;
    b.toggleAttribute("data-dic-logo", logoFuera);
    return () => {
      delete b.dataset.dic;
      b.removeAttribute("data-dic-logo");
    };
  }, [fase, llegando, logoFuera]);

  // Observa tamaño y scroll del `<textarea>` sólo mientras el dictado está activo en la caja.
  useEffect(() => {
    const ta = cajaRef.current;
    if (!activo || !ta) return;
    const pedir = () => setTickGeo((v) => v + 1);
    ta.addEventListener("scroll", pedir, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(pedir);
      ro.observe(ta);
      const der = ta.parentElement?.querySelector(":scope > .barra-der");
      if (der) ro.observe(der);
    }
    return () => {
      ta.removeEventListener("scroll", pedir);
      ro?.disconnect();
    };
  }, [activo, cajaRef]);

  // Mide la posición exacta del final del borrador y calcula si entran los trazos y la etiqueta.
  // Grabando, `segundosDe` cambia en cada lectura: como dependencia haría medir y dibujar sin fin (React lo corta con el #185).
  const segundos = fase !== "transcribiendo" ? 0 : forzada === "transcribiendo" ? 3.5 : forzada === "transcribiendo-largo" ? 5 : segundosDe(clave);
  useLayoutEffect(() => {
    const ta = cajaRef.current;
    if (!activo || !ta) return void setMedida(null);
    const geo = leerGeo(ta);
    let x = geo.padLeft;
    let y = geo.padTop;
    if (texto && espejoRef.current && finRef.current) {
      // Aseguramos el ancho y el estilo del espejo antes de medir el marcador de fin.
      const esp = espejoRef.current;
      Object.assign(esp.style, geo.espejo);
      const mr = esp.getBoundingClientRect();
      const fr = finRef.current.getBoundingClientRect();
      if (mr.width > 0) {
        x = Math.max(geo.padLeft, fr.left - mr.left - geo.scrollLeft);
        y = Math.round(fr.top + fr.height / 2 - mr.top - geo.lh / 2 - geo.scrollTop);
      }
    }
    const anchoEtiqueta = fase === "transcribiendo" ? medirEtiquetaPx(etiquetaTexto, remPx()) : 0;
    const anchoCorta = fase === "transcribiendo" && segEspera >= UMBRAL_RELOJ_S ? medirEtiquetaPx(tr("dictado.caja.segundos", { s: segEspera }), remPx()) : 0;
    const ubic = ubicacionEnCaja({
      x,
      y,
      lh: geo.lh,
      taAncho: geo.width,
      taAlto: geo.height,
      padIzq: geo.padLeft,
      padDer: geo.padRight,
      padAbajo: geo.padBottom,
      logoPx: geo.logoPx,
      anchoEtiqueta,
      anchoCorta,
      fila: huecoDeFila(ta, geo.lh),
      segundos,
      escalaRem: geo.escalaRem,
    });
    // Lo mismo que ya estaba no vuelve a dibujar.
    setMedida((m) => (m && JSON.stringify(m) === JSON.stringify({ geo, ubic }) ? m : { geo, ubic }));
  }, [activo, cajaRef, texto, fase, etiquetaTexto, segEspera, segundos, tickGeo]);

  // Anota la última posición en pantalla del logo en la caja para poder volar de vuelta si se cancela o falla.
  useLayoutEffect(() => {
    const c = centroDe(logoCajaRef.current);
    if (c) ultimaPosLogo.current = c;
  });

  // Vuelos de ida (al empezar a grabar o reintentar) y de vuelta (si se cancela o falla sin llegada).
  useLayoutEffect(() => {
    const antes = faseAnterior.current;
    faseAnterior.current = fase;
    if (forzada || quieto()) {
      pendienteIda.current = false;
      return;
    }
    if ((antes === "libre" || antes === "pidiendo" || antes === "error") && (fase === "grabando" || fase === "transcribiendo")) {
      pendienteIda.current = true;
    } else if ((antes === "grabando" || antes === "transcribiendo") && (fase === "libre" || fase === "error") && !llegando) {
      pendienteIda.current = false;
      const de = ultimaPosLogo.current;
      const a = centroDe(casaLogo.current);
      if (de && a && Math.hypot(a.x - de.x, a.y - de.y) > 4) setVuelo({ de, a, ms: 280, tipo: "vuelta" });
    }
  }, [fase, forzada, casaLogo, llegando]);

  // Lanza el vuelo de ida apenas `logoCajaRef` tiene su coordenada medida (en el mismo cuadro antes de pintar).
  useLayoutEffect(() => {
    if (!pendienteIda.current || !medida || !logoCajaRef.current) return;
    pendienteIda.current = false;
    const de = centroDe(casaLogo.current);
    const a = centroDe(logoCajaRef.current);
    if (de && a && Math.hypot(a.x - de.x, a.y - de.y) > 4) setVuelo({ de, a, ms: 260, tipo: "ida" });
  }, [medida, casaLogo]);

  // Muestreo real del volumen cada ~120 ms sólo mientras graba; sin dato (`null`), latido suave.
  useEffect(() => {
    if (fase !== "grabando") return;
    const el = vozRef.current;
    if (!el) return;
    const limpiar = () => {
      el.style.transform = "";
      delete el.dataset.latido;
      el.querySelectorAll<HTMLElement>(".lt-rayo").forEach((r) => {
        r.style.transform = "";
        r.style.opacity = "";
      });
    };
    if (reducido()) return limpiar;
    if (forzada === "grabando") {
      el.dataset.latido = "suave";
      return limpiar;
    }
    let paso = 0;
    let antes: number | null | undefined;
    const muestrear = () => {
      if (typeof document.hasFocus === "function" && !document.hasFocus()) return;
      const v = escalonVoz(nivelVoz(clave));
      // El mismo escalón que ya está puesto no vuelve a tocar el estilo.
      if (v === antes) return;
      antes = v;
      if (v === null) {
        el.style.transform = "";
        el.dataset.latido = "suave";
        el.querySelectorAll<HTMLElement>(".lt-rayo").forEach((r) => {
          r.style.transform = "";
          r.style.opacity = "";
        });
        return;
      }
      delete el.dataset.latido;
      paso++;
      el.style.transform = `scale(${escalaLogoVoz(v)})`;
      const rayos = el.querySelectorAll<HTMLElement>(".lt-rayo");
      rayos.forEach((r, idx) => {
        const st = estadoRayoVoz(v, idx, paso);
        r.style.transform = `scale(${st.escala})`;
        r.style.opacity = String(st.opacidad);
      });
    };
    muestrear();
    const id = window.setInterval(muestrear, MUESTRA_VOZ_MS);
    return () => {
      window.clearInterval(id);
      limpiar();
    };
  }, [clave, fase, forzada, modelo, !!medida, !!llegando]);

  // Animación de llegada: los trazos de cada palabra se convierten en letras y el logo recorre los renglones.
  const llegada = useMemo(() => (llegando ? separarLlegada(llegando.antes, llegando.nuevo, llegando.agregado) : null), [llegando]);
  const numPalabras = useMemo(() => (llegada ? llegada.piezas.filter((p) => p.esPalabra).length : 0), [llegada]);
  const pasoPal = pasoPalabraDictado(numPalabras);

  useLayoutEffect(() => {
    if (!llegando || !llegada || !numPalabras) {
      if (llegando) setLlegando(null);
      return;
    }
    if (quieto()) {
      setLlegando(null);
      return;
    }
    const capa = capaRef.current;
    const esc = escritorRef.current;
    const cont = llegaRef.current;
    if (!capa || !esc || !cont) return;
    const cr = capa.getBoundingClientRect();
    const pals = [...cont.querySelectorAll<HTMLElement>(".dic-pal")];
    if (!pals.length) return void setLlegando(null);

    const logoR = (medida?.geo.logoPx ?? 18) / 2;
    const padDer = medida?.geo.padRight ?? 4;
    const maxX = Math.max(logoR, cr.width - padDer - logoR);

    // Recorrido renglón por renglón, medido sobre las palabras reales ya puestas.
    const paradas: { x: number; y: number }[] = [];
    let yLinea = pals[0]!.getBoundingClientRect().top;
    const r0 = pals[0]!.getBoundingClientRect();
    paradas.push({ x: Math.min(maxX, Math.max(logoR, r0.left - cr.left)), y: r0.top + r0.height / 2 - cr.top });

    for (let i = 0; i < pals.length; i++) {
      const r = pals[i]!.getBoundingClientRect();
      const sig = pals[i + 1]?.getBoundingClientRect();
      const cambia = !sig || Math.abs(sig.top - yLinea) > 4;
      if (cambia) {
        paradas.push({ x: Math.min(maxX, Math.max(logoR, r.right - cr.left + logoR + 4)), y: r.top + r.height / 2 - cr.top });
        if (sig) {
          yLinea = sig.top;
          paradas.push({ x: Math.min(maxX, Math.max(logoR, sig.left - cr.left)), y: sig.top + sig.height / 2 - cr.top });
        }
      }
    }

    const durMs = Math.max(240, numPalabras * pasoPal + 120);
    const cuadros: Keyframe[] = paradas.map((p, k) => ({
      offset: paradas.length > 1 ? k / (paradas.length - 1) : 1,
      transform: `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`,
    }));
    if (cuadros.length === 1) cuadros.unshift({ offset: 0, transform: cuadros[0]!.transform });
    const an = esc.animate?.(cuadros, { duration: durMs, fill: "both", easing: "ease-out" });

    const ult = paradas[paradas.length - 1]!;
    const fin = window.setTimeout(() => {
      const de: Punto = { x: cr.left + ult.x, y: cr.top + ult.y };
      const a = centroDe(casaLogo.current);
      setLlegando(null);
      if (faseDe(clave) === "libre" && a && !quieto() && Math.hypot(a.x - de.x, a.y - de.y) > 4) {
        setVuelo({ de, a, ms: 320, tipo: "vuelta" });
      }
    }, durMs + 50);

    return () => {
      window.clearTimeout(fin);
      an?.cancel();
    };
  }, [llegando, llegada, numPalabras, pasoPal, clave, casaLogo, medida?.geo.width, medida?.geo.height, medida?.geo.logoPx, medida?.geo.padRight]);

  const alLlegarVuelo = () => {
    const eraVuelta = vuelo?.tipo === "vuelta";
    setVuelo(null);
    if (eraVuelta && !quieto()) {
      const casa = casaLogo.current;
      // Si `LogoTrabaja` tiene el logo afuera (`style.opacity === "0"`), no lo tocamos.
      if (casa && casa.style.opacity !== "0") {
        casa.animate?.([{ transform: "scale(1)" }, { transform: "scale(1.16)", offset: 0.5 }, { transform: "scale(1)" }], { duration: 200 });
      }
    }
  };

  const textoEspejo = texto ? (/\s$/.test(texto) ? texto : `${texto} `) : "";
  const geo = medida?.geo;
  const ubic = medida?.ubic;

  return (
    <>
      <span ref={srRef} className="oculto" role="status" aria-live="polite">
        {textoEstadoSr}
      </span>
      {activo ? (
        <div
          ref={capaRef}
          className="dic-capa"
          aria-hidden="true"
          style={
            geo
              ? { left: `${geo.left}px`, top: `${geo.top}px`, width: `${geo.width}px`, height: `${geo.height}px` }
              : { inset: 0 }
          }
        >
          {/* Espejo invisible para medir la coordenada exacta donde termina el borrador (sólo montado mientras dicta). */}
          <div ref={espejoRef} className="dic-espejo" style={geo?.espejo}>
            {textoEspejo}
            <span ref={finRef} className="dic-fin">
              {"\u200b"}
            </span>
          </div>

          {llegando && llegada && geo && texto === llegando.nuevo ? (
            <>
              <div
                ref={llegaRef}
                className="dic-llega"
                style={{
                  ...geo.espejo,
                  transform: `translate(${-geo.scrollLeft}px, ${-geo.scrollTop}px)`,
                }}
              >
                <span>{llegada.prefijo}</span>
                {(() => {
                  let idx = 0;
                  return llegada.piezas.map((p, k) =>
                    p.esPalabra ? (
                      <span key={k} className="dic-pal" style={{ "--i": idx++, "--paso": `${pasoPal}ms` } as CSSProperties}>
                        <span className="dic-pal-t">{p.texto}</span>
                        <i className="dic-pal-trazo" aria-hidden="true" />
                      </span>
                    ) : (
                      <span key={k}>{p.texto}</span>
                    ),
                  );
                })()}
              </div>
              <div ref={escritorRef} className="dic-escritor">
                <LogoVivo modelo={modelo} mov="escribe" />
              </div>
            </>
          ) : null}
        </div>
      ) : null}
      {activo && ubic && geo && !(llegando && llegada && texto === llegando.nuevo) ? (
            <span
              className="dic-slot"
              data-fase={fase}
              data-modo={ubic.modo}
              aria-hidden="true"
              style={{
                height: `${geo.lh}px`,
                transform: `translate(${geo.left + ubic.x}px, ${geo.top + ubic.y}px)`,
              }}
            >
              <span ref={logoCajaRef} className="dic-logo-caja" data-oculto={vuelo?.tipo === "ida" ? "" : undefined}>
                <span ref={vozRef} className="dic-voz" data-escribe={fase === "transcribiendo" ? "" : undefined} onAnimationStart={alAnimar}>
                  <LogoVivo modelo={modelo} mov={fase === "transcribiendo" ? "escribe" : "quieto"} />
                </span>
              </span>
              {fase === "transcribiendo" && ubic.trazos.length > 0 ? (
                <span className="dic-trazos" onAnimationStart={alAnimar}>
                  {ubic.trazos.map((w, i) => (
                    <i key={i} style={{ width: `${w}px`, ...fasesTrazo(i, ubic.trazos.length) } as CSSProperties} />
                  ))}
                </span>
              ) : null}
              {fase === "transcribiendo" && ubic.etiqueta ? (
                <span className="dic-etiq">{ubic.etiqueta === "entera" ? etiquetaTexto : tr("dictado.caja.segundos", { s: segEspera })}</span>
              ) : null}
            </span>
      ) : null}
      {vuelo ? <ViajeroDictado vuelo={vuelo} modelo={modelo} alLlegar={alLlegarVuelo} /> : null}
    </>
  );
}
