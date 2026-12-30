// Las rayitas del chat (PC al borde izquierdo, celular al borde derecho con dial en forma A): saltan entre tus mensajes y marcan las
// decisiones (rayita = mensaje tuyo, rombo lleno con «?» = te espera, rombo hueco = ya elegida o descartada). Tocar una decisión abre su
// tarjeta (reusando Preguntas.tsx) con la pregunta, las opciones (con sus fotos si las traía), cuál se eligió y «Ir al mensaje». Con una
// decisión sin contestar fuera de la vista, aparece un renglón fijo arriba del chat que lleva directo a ella.
// Lo puro está en rayitas-logica.ts; lo no cargado sale de src/datos/marcas-chat.ts. Vive aparte de `ChatLider`: el texto que va llegando
// no la vuelve a dibujar, y se arma recién con los mensajes ya pintados (scripts/medir-abrir.mjs).
import { ArrowDown, ChevronDown, ChevronUp, Image, X } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useAngosto, useAtrasHoja } from "../angosto";
import { es } from "../atajos";
import { rayitasAntes, type AnclaCola, type MarcasAntes } from "../datos/marcas-chat";
import type { Tablero } from "../datos/tablero";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { cuando } from "../tiempo";
import { VistaDecision } from "./Preguntas";
import type { Tarjeta } from "./preguntas-logica";
import {
  ALCANCE,
  bajoDedo,
  calado,
  conPregunta,
  correrRayita,
  deItems,
  dialParadas,
  dibujadas,
  distribuir,
  esDecision,
  estadoMarca,
  gestoEnBarra,
  iguales,
  lugarDelDedo,
  marcasQueEntran,
  onda,
  pendienteDeChat,
  ultimaArriba,
  unir,
  type Rayita,
} from "./rayitas-logica";
import { aireDeSalto, soltarScroll } from "./scrollGuardado";
import type { Item } from "./turnos";
import "./tira-rayitas.css";

/** El margen que hace falta a la izquierda del texto en PC para que no lo tapen (px). */
const LUGAR = 66;
/** Aire sobre el destino de un salto cuando hay una decisión sin contestar: el renglón fijado no lo tapa (px). */
const AIRE_FIJADA = 68;
/** Un mensaje que empieza hasta acá abajo del borde ya es el que se está leyendo (px). */
const LEYENDO = 140;
/** Con el dedo apoyado sin moverlo sobre el margen, cuándo aparece dónde está (ms). Corriéndolo no hay espera. */
const QUIETO_DIAL = 150;
/** Desde dónde se agarra la barra en el celular (px desde el borde): llega más adentro que el borde, que en Android es del Atrás. */
const FRANJA_DEDO = 56;
/** Hasta dónde un toque corto le pega a una marca (px). */
const FRANJA_TOQUE = 44;
/** El margen que deja `.conv` para la barra (px): ahí no hay texto. */
const MARGEN_BARRA = 28;
/** Lo que ocupan las marcas dibujadas, desde el borde derecho (px). */
const ANCHO_BARRA = 22;

/** Las de cada chat que ya se abrió: al volver aparecen de entrada, sin esperar al main. */
const recordadas = new Map<string, MarcasAntes & { cola: number | null }>();
const MAX = 20;
function recordar(sid: string, r: MarcasAntes & { cola: number | null }) {
  recordadas.delete(sid);
  recordadas.set(sid, r);
  if (recordadas.size > MAX) recordadas.delete(recordadas.keys().next().value as string);
}

/** De dónde salen las de lo cargado. El objeto cambia sólo cuando cambia algo de esto, no con cada pedazo de texto. */
export type DatosRayitas = {
  items: readonly Item[];
  /** Dónde está cada pregunta abierta (`conPregunta`). */
  lugares: readonly string[];
  ocupado: boolean;
  /** Las preguntas abiertas del chat (modelo y tablero), para marcar las que esperan y poder contestarlas. */
  preguntas?: readonly Tarjeta[];
  tandas?: readonly { id: string; tool_use_id: string | null }[];
  tablero?: Tablero | null;
};

/** Las de lo cargado: las mismas de antes si el cambio no las tocó. */
function useRayitas({ items, lugares, ocupado, preguntas, tandas, tablero }: DatosRayitas): Rayita[] {
  const antes = useRef<Rayita[]>([]);
  const r = useMemo(
    () => deItems(items, conPregunta(items, new Set(lugares), ocupado), { preguntas, tandas, tablero }),
    [items, lugares, ocupado, preguntas, tandas, tablero],
  );
  return (antes.current = iguales(antes.current, r) ? antes.current : r);
}

type Props = {
  sid: string;
  clave: string;
  zona: RefObject<HTMLDivElement | null>;
  datos: DatosRayitas;
  /** Desde qué mensaje está cargado (`null`: todavía no se leyó). */
  desde: number | null;
  /** De un archivo grande sólo se leyó la cola, y desde ahí se cuentan los mensajes: dónde empieza. `null`: los números son los del chat entero. */
  cola: number | null;
  /** Con qué ubicar en el chat entero lo que se ve, si sólo se leyó la cola. */
  alPedirCola: () => AnclaCola | null;
  /** Lleva el chat a ese mensaje, trayéndolo si hace falta. Devuelve la rayita con los números de ahora; `null`: no se pudo o ya se pidió otro; `otra`: cambió la cuenta en el viaje. */
  alIr: (r: Rayita) => Promise<Rayita | null | "otra">;
  /** Tarjeta viva de `PreguntasDelChat` para contestar una decisión abierta sin copiar lógica. */
  enHoja?: (clave: string) => ReactNode;
};

/** La marca por forma (visible también en blanco y negro): rayita, rombo lleno con «?» o rombo hueco. */
function FormaMarca({ r }: { r: Pick<Rayita, "decision"> }) {
  const est = estadoMarca(r);
  if (est === "espera")
    return (
      <span className="ray-mk ray-mk-espera" aria-hidden="true">
        <b>?</b>
      </span>
    );
  if (est === "elegida" || est === "descartada") return <span className="ray-mk ray-mk-lista" aria-hidden="true" />;
  return <span className="ray-mk ray-mk-yo" aria-hidden="true" />;
}

/** Etiqueta de estado con palabras (nunca sólo color). */
function textoEstado(r: Rayita): string {
  const d = r.decision;
  if (!d) return r.ts === null ? t("rayitas.vos") : `${t("rayitas.vos")} · ${cuando(r.ts)}`;
  if (d.estado === "espera") return t("rayitas.teEspera");
  if (d.estado === "elegida" && d.elegida) return t("rayitas.elegiste", { opcion: d.elegida });
  return t("rayitas.noContestada");
}

function etiquetaStop(r: Rayita, n: number, total: number): string {
  if (r.decision) {
    const base =
      r.decision.estado === "espera"
        ? t("rayitas.decisionEspera", { texto: r.decision.pregunta })
        : r.decision.estado === "elegida"
          ? t("rayitas.decisionTomada", { texto: r.decision.pregunta })
          : t("rayitas.decisionSinRespuesta", { texto: r.decision.pregunta });
    return `${base}. ${textoEstado(r)}`;
  }
  return [
    t("rayitas.salto", { n: n + 1, total, texto: r.texto || t("rayitas.sinTexto") }),
    r.pregunta ? t("rayitas.pregunta") : "",
    r.fotos ? t(r.fotos === 1 ? "rayitas.foto1" : "rayitas.fotoN", { n: r.fotos }) : "",
  ]
    .filter(Boolean)
    .join(". ");
}

export const Rayitas = memo(function Rayitas(p: Props) {
  const leido = p.desde !== null;
  const [pintado, setPintado] = useState(false);
  useEffect(() => {
    if (!leido) return;
    let ocio = 0;
    // El primer cuadro puede ser el que pinta los mensajes: desde el segundo ya se ven.
    let cuadro = requestAnimationFrame(() => {
      cuadro = requestAnimationFrame(() => {
        ocio = requestIdleCallback(() => setPintado(true), { timeout: 500 });
      });
    });
    return () => {
      cancelAnimationFrame(cuadro);
      cancelIdleCallback(ocio);
    };
  }, [leido]);
  return pintado ? <Tira {...p} /> : null;
});

type Lugar = { top: number; alto: number; panel: number; movil: boolean };
type DialEstado = { k: number; cy: number; nace: boolean };
type TarjetaAbierta = { k: number; cy: number };
/** Lo que faltaba hasta el final, no el scrollTop: no cambia al sumar mensajes de más arriba. */
type VueltaEstado = { alFinal: number; fondo: boolean };

function Tira({ sid, clave, zona, datos, desde, cola, alPedirCola, alIr, enHoja }: Props) {
  useIdioma();
  const rayitas = useRayitas(datos);
  const angosto = useAngosto();
  const [previas, setPrevias] = useState<MarcasAntes | null>(() => {
    const x = recordadas.get(sid);
    return x && (cola === null || x.cola === cola) ? x : null;
  });
  const [fallo, setFallo] = useState(false);
  const [intento, setIntento] = useState(0);
  const [trayendo, setTrayendo] = useState<{ r: Rayita; cy: number } | null>(null);
  /** Con el dedo corriendo la barra no cambia de largo: lo que llega se aplica al soltar. */
  const corriendo = useRef(false);
  const llegadas = useRef<MarcasAntes | null>(null);
  const [lugar, setLugar] = useState<Lugar | null>(null);
  const [actual, setActual] = useState(-1);
  const [mira, setMira] = useState(-1);
  const [dial, setDial] = useState<DialEstado | null>(null);
  const [tarjeta, setTarjeta] = useState<TarjetaAbierta | null>(null);
  const [vuelta, setVuelta] = useState<VueltaEstado | null>(null);
  const [pendienteOculta, setPendienteOculta] = useState(false);
  const [dicho, setDicho] = useState("");
  const via = useRef<HTMLDivElement>(null);
  const tira = useRef<HTMLDivElement>(null);
  const globo = useRef<HTMLDivElement>(null);
  const tarjetaEl = useRef<HTMLDivElement>(null);

  // Lo que falta cargar se pregunta una vez. Hasta saberlo no se dibuja ninguna: aparecen todas juntas, ya en su lugar.
  const falta = desde !== null && desde > 0;
  const abiertasIds = useMemo(
    () => new Set((datos.tandas ?? []).map((x) => x.tool_use_id).filter((id): id is string => !!id)),
    [datos.tandas],
  );
  useEffect(() => {
    if (!falta || desde === null) return;
    let sigue = true;
    setFallo(false);
    void rayitasAntes(sid, desde, datos.tablero, abiertasIds, cola === null ? null : alPedirCola()).then((r) => {
      if (!sigue) return;
      if (!r) return setFallo(true);
      recordar(sid, { ...r, cola });
      if (corriendo.current) llegadas.current = r;
      else setPrevias(r);
    });
    return () => {
      sigue = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid, falta, cola, intento]);
  const aplicarLlegadas = useCallback(() => {
    const r = llegadas.current;
    llegadas.current = null;
    if (r) setPrevias(r);
  }, []);
  const estadoPrevias = useRef(fallo);
  estadoPrevias.current = fallo;
  const reintentar = useCallback(() => {
    if (estadoPrevias.current) setIntento((n) => n + 1);
  }, []);

  // Las de antes llevan los números del chat entero: si la vista cuenta desde la cola, se corren a los suyos.
  const antes = useMemo(() => previas && (cola === null || !previas.desfase ? previas.rayitas : previas.rayitas.map((r) => correrRayita(r, -previas.desfase))), [previas, cola]);
  const lista = useMemo(() => (falta ? unir(antes ?? [], rayitas, desde ?? 0) : rayitas), [falta, antes, rayitas, desde]);
  /** Todavía no se sabe qué hay más arriba de lo cargado. */
  const faltaSaber = falta && antes === null;
  // En el celular la barra ya sirve con lo cargado, y la tarjeta dice que falta el resto; en la PC aparecen todas juntas, ya en su lugar.
  const listo = desde !== null && (!faltaSaber || fallo || angosto);
  const pendiente = useMemo(() => pendienteDeChat(lista), [lista]);

  const cerrarTarjeta = useCallback(() => {
    setTarjeta(null);
    setMira(-1);
  }, []);
  useAtrasHoja(angosto && tarjeta !== null, cerrarTarjeta, "rayitas");

  // Si la decisión abierta en la tarjeta cambió (se contestó) o desapareció, cerrar o mantenerla al día.
  useEffect(() => {
    if (tarjeta && !lista[tarjeta.k]) setTarjeta(null);
  }, [tarjeta, lista]);

  const hayPendiente = !!pendiente;
  useLayoutEffect(() => {
    const z = zona.current;
    if (!z || !hayPendiente) return;
    z.dataset.aire = String(AIRE_FIJADA);
    return () => {
      delete z.dataset.aire;
    };
  }, [zona, hayPendiente]);

  // --- Cuál es la actual y si la decisión pendiente está fuera de la vista ---
  const marcas = useRef(new Map<string, Element>());
  const elemento = useCallback(
    (key: string): Element | null => {
      const e = marcas.current.get(key);
      if (e?.isConnected) return e;
      marcas.current.clear();
      for (const m of zona.current?.querySelector(".conv")?.children ?? []) {
        const k = m.localName === "i" ? (m as HTMLElement).dataset.k : undefined;
        if (k && m.nextElementSibling) marcas.current.set(k, m.nextElementSibling);
      }
      return marcas.current.get(key) ?? null;
    },
    [zona],
  );
  const elementoDe = useCallback(
    (r: Rayita): Element | null => elemento(r.key) ?? (r.irA ? elemento(r.irA) : null) ?? elemento(`m${r.i}`),
    [elemento],
  );

  /** A dónde se saltó: es la actual mientras siga donde se la dejó (la de abajo puede estar a la vista también). */
  const destino = useRef<string | null>(null);
  const vigente = useRef({ lista, desde, actual, pendiente, angosto, vuelta });
  const largo = useRef(lista.at(-1)?.key);
  vigente.current = { lista, desde, actual, pendiente, angosto, vuelta };
  const poner = useCallback((k: number) => {
    vigente.current.actual = k;
    setActual(k);
  }, []);

  const medir = useCallback(() => {
    // Con el dedo en la barra manda el dedo.
    if (corriendo.current) return;
    const z = zona.current;
    const { lista, desde, pendiente, vuelta } = vigente.current;
    if (!z?.clientHeight || !lista.length) return;
    const zr = z.getBoundingClientRect();
    const arriba = zr.top;
    const alFondo = z.scrollHeight - z.scrollTop - z.clientHeight < 4;
    if (alFondo && vuelta?.fondo) setVuelta(null);
    // ¿La decisión pendiente está a la vista?
    if (!pendiente) {
      setPendienteOculta(false);
    } else if (pendiente.r.claveAbierta && z.parentElement?.querySelector(".caja-zona .tp[data-escena]:not([data-plegada])")) {
      // Ya está preguntada abajo, en la caja.
      setPendienteOculta(false);
    } else if (pendiente.r.i < (desde ?? 0)) {
      setPendienteOculta(true);
    } else {
      const elPend =
        elementoDe(pendiente.r) ??
        (!vigente.current.angosto ? z.querySelector(".conv .tp-pendientes") : null);
      if (elPend) {
        const er = elPend.getBoundingClientRect();
        const enVista = er.bottom > zr.top + 32 && er.top < zr.bottom - 32;
        setPendienteOculta(!enVista);
      } else {
        // Sin elemento propio en `.conv`: si está al final y el chat está al fondo, se considera a la vista.
        const alFinal = pendiente.k >= lista.length - 2;
        setPendienteOculta(!(alFondo && alFinal));
      }
    }
    if (destino.current) {
      const k = lista.findIndex((x) => x.key === destino.current);
      const e = k < 0 ? null : elementoDe(lista[k]!);
      // Sin elemento: está en camino.
      if (k >= 0 && (!e || alFondo || Math.abs(e.getBoundingClientRect().top - arriba - aireDeSalto(z)) < 4)) return poner(k);
      destino.current = null;
    }
    if (alFondo) return poner(lista.length - 1);
    const k0 = Math.max(0, lista.findIndex((x) => x.i >= (desde ?? 0)));
    const k = ultimaArriba(lista.length - k0, (j) => (elementoDe(lista[k0 + j]!)?.getBoundingClientRect().top ?? -Infinity) - arriba, LEYENDO);
    poner(Math.max(0, k0 + k));
  }, [zona, elementoDe, poner]);

  useLayoutEffect(() => {
    // Mandó otro mensaje: el actual vuelve a ser el que se ve.
    const ultimo = lista.at(-1)?.key;
    if (ultimo !== largo.current) destino.current = null;
    largo.current = ultimo;
    medir();
  }, [lista, medir]);

  // Un cuadro por desplazamiento, y las medidas del lugar cuando cambia el tamaño del chat o de la caja.
  useLayoutEffect(() => {
    const z = zona.current;
    const panel = z?.parentElement;
    const conv = z?.querySelector<HTMLElement>(".conv");
    if (!z || !panel || !conv) return setLugar(null);
    let cuadro = 0;
    const alMover = () => {
      cuadro ||= requestAnimationFrame(() => {
        cuadro = 0;
        medir();
      });
    };
    const ubicar = () => {
      const p = panel.getBoundingClientRect();
      const r = z.getBoundingClientRect();
      if (!r.height) return;
      const top = Math.round(r.top - p.top);
      const alto = Math.round(r.height);
      const alPanel = Math.round(p.height);
      if (angosto) {
        setLugar((x) =>
          alto < 160
            ? null
            : x?.movil && x.top === top && x.alto === alto && x.panel === alPanel
              ? x
              : { top, alto, panel: alPanel, movil: true },
        );
      } else {
        const texto = conv.getBoundingClientRect().left + (parseFloat(getComputedStyle(conv).paddingLeft) || 0) - p.left;
        setLugar((x) =>
          texto < LUGAR || alto < 240
            ? null
            : x && !x.movil && x.top === top && x.alto === alto && x.panel === alPanel
              ? x
              : { top, alto, panel: alPanel, movil: false },
        );
      }
      alMover();
    };
    ubicar();
    z.addEventListener("scroll", alMover, { passive: true });
    const ro = new ResizeObserver(ubicar);
    ro.observe(z);
    ro.observe(panel);
    return () => {
      z.removeEventListener("scroll", alMover);
      ro.disconnect();
      cancelAnimationFrame(cuadro);
    };
  }, [zona, medir, angosto]);

  // --- Saltar ---
  const ir = useCallback(
    async (k: number, opts?: { recordarVuelta?: boolean }): Promise<void> => {
      const { lista } = vigente.current;
      const n = Math.min(lista.length - 1, Math.max(0, k));
      const r = lista[n];
      if (!r) return;
      const z = zona.current;
      if (opts?.recordarVuelta && z && !vigente.current.vuelta) {
        const fondo = z.scrollHeight - z.scrollTop - z.clientHeight < 4;
        setVuelta({ alFinal: z.scrollHeight - z.scrollTop, fondo });
      }
      destino.current = r.key;
      poner(n);
      setDicho(
        r.decision
          ? t("rayitas.saltoDecision", { n: n + 1, total: lista.length, texto: r.decision.pregunta })
          : t("rayitas.salto", { n: n + 1, total: lista.length, texto: r.texto || t("rayitas.sinTexto") }),
      );
      const alla = await alIr(r);
        // Cambió desde dónde se cuenta mientras viajaba: la misma rayita, con el número de ahora.
        if (alla === "otra") {
          const n = vigente.current.lista.findIndex((x) => x.ts === r.ts && x.texto === r.texto);
          return n < 0 ? undefined : ir(n);
        }
        const llego = alla !== null;
        if (alla && destino.current === r.key) destino.current = alla.key;
        const e = alla ? elementoDe(alla) : null;
        if (!e) {
          if (!llego && destino.current === r.key) {
            destino.current = null;
            medir();
          }
          return;
        }
        medir();
        e.removeAttribute("data-llego");
        void (e as HTMLElement).offsetWidth;
        e.setAttribute("data-llego", "");
        e.addEventListener("animationend", () => e.removeAttribute("data-llego"), { once: true });
    },
    [alIr, elementoDe, medir, poner, zona],
  );

  const volverDondeEstaba = useCallback(() => {
    const z = zona.current;
    const v = vigente.current.vuelta;
    if (!z || !v) return;
    soltarScroll(clave);
    destino.current = null;
    z.scrollTop = v.fondo ? z.scrollHeight : z.scrollHeight - v.alFinal;
    setVuelta(null);
    medir();
  }, [zona, clave, medir]);

  // Alt+↑ / Alt+↓ en PC y Escape para cerrar la tarjeta abierta.
  useEffect(() => {
    const tecla = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && (tarjeta !== null || dial !== null)) {
        e.preventDefault();
        setTarjeta(null);
        setDial(null);
        return;
      }
      if (angosto) return;
      const d = es("mensajeAnterior", e) ? -1 : es("mensajeSiguiente", e) ? 1 : 0;
      if (!d || e.defaultPrevented || !zona.current?.clientHeight || !vigente.current.lista.length) return;
      if (e.target instanceof HTMLSelectElement || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      ir(vigente.current.actual + d);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [ir, zona, angosto, tarjeta, dial]);

  const { ys, paso } = useMemo(
    () =>
      distribuir(
        lista,
        lugar?.alto ?? 0,
        lugar?.movil ? { pie: 16, aire: 24, pasoMax: 14 } : undefined,
      ),
    [lista, lugar?.alto, lugar?.movil],
  );
  const visibles = useMemo(() => dibujadas(ys, paso, (k) => esDecision(lista[k]!)), [ys, paso, lista]);
  const senales = useMemo(() => (lugar?.movil ? [] : marcasQueEntran(lista, ys)), [lista, ys, lugar?.movil]);
  const tieneDecisiones = useMemo(() => lista.some(esDecision), [lista]);
  const seVe = listo && !!lugar && (lista.length > 1 || tieneDecisiones);

  // En el celular: un poquito de aire a la derecha de `.conv` sólo cuando la barra está visible, así no tapa el texto.
  useLayoutEffect(() => {
    const panel = zona.current?.parentElement;
    if (!panel) return;
    const ponerAire = seVe && !!lugar?.movil;
    panel.toggleAttribute("data-rayitas-movil", ponerAire);
    return () => panel.removeAttribute("data-rayitas-movil");
  }, [zona, seVe, lugar?.movil]);

  // La rueda sobre las rayitas mueve el chat (PC).
  useEffect(() => {
    const v = via.current;
    if (!v || lugar?.movil) return;
    const rueda = (e: WheelEvent) => {
      const z = zona.current;
      if (!z || e.ctrlKey || e.metaKey || !e.deltaY) return;
      e.preventDefault();
      soltarScroll(clave);
      z.scrollBy({ top: e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? z.clientHeight : 1), behavior: "instant" });
    };
    v.addEventListener("wheel", rueda, { passive: false });
    return () => v.removeEventListener("wheel", rueda);
  }, [seVe, zona, clave, lugar?.movil]);

  // La onda del mouse en PC: sólo se tocan las vecinas, sin volver a dibujar las demás.
  useLayoutEffect(() => {
    const v = via.current;
    if (!v || lugar?.movil || mira < 0) return;
    let c = visibles.findIndex((k) => k >= mira);
    if (c < 0) c = visibles.length - 1;
    const tocadas: HTMLElement[] = [];
    for (let d = -ALCANCE; d <= ALCANCE; d++) {
      const k = visibles[c + d];
      for (const e of k === undefined ? [] : v.querySelectorAll<HTMLElement>(`[data-n="${k}"]`)) {
        e.style.setProperty("--o", onda(d).toFixed(3));
        e.toggleAttribute("data-mira", d === 0);
        tocadas.push(e);
      }
    }
    const g = globo.current;
    if (g && lugar) g.style.top = `${Math.max(12, Math.min(lugar.panel - g.offsetHeight - 12, lugar.top + ys[mira]! - g.offsetHeight / 2))}px`;
    return () =>
      tocadas.forEach((e) => {
        e.style.removeProperty("--o");
        e.removeAttribute("data-mira");
      });
  }, [mira, visibles, ys, lugar]);

  // Ubicación vertical de la tarjeta abierta (PC y celular): siempre adentro del panel.
  useLayoutEffect(() => {
    const el = tarjetaEl.current;
    if (!el || !lugar) return;
    const cy = dial ? lugar.top + dial.cy : trayendo ? lugar.top + trayendo.cy : tarjeta ? lugar.top + tarjeta.cy : null;
    if (cy === null) return;
    const altoT = el.offsetHeight;
    const minTop = Math.max(8, lugar.top + 8);
    const maxTop = Math.max(minTop, lugar.panel - altoT - 8);
    el.style.translate = `0 ${Math.round(Math.max(minTop, Math.min(maxTop, cy - altoT / 2)))}px`;
  }, [dial, tarjeta, trayendo, lugar, faltaSaber, fallo]);

  // Quitar la clase `nace` tras el primer cuadro del dial (así el primer encuadre no salta y el movimiento posterior es suave).
  useLayoutEffect(() => {
    if (!dial?.nace) return;
    const id = requestAnimationFrame(() => setDial((d) => (d ? { ...d, nace: false } : null)));
    return () => cancelAnimationFrame(id);
  }, [dial?.nace]);

  // --- El dedo en el celular: apoyar y correr, sin esperar. De costado no es nuestro (los filos), y un toque corto sigue de largo salvo sobre una decisión ---
  const datosMovil = useRef({ lista, ys, lugar, ir, desde });
  datosMovil.current = { lista, ys, lugar, ir, desde };
  useEffect(() => {
    const z = zona.current;
    if (!z || !seVe || !lugar?.movil) return;
    const t = tira.current;
    let timer = 0;
    let cuadro = 0;
    let activo = false;
    let comido = false;
    let pid = -1;
    let x0 = 0;
    let y0 = 0;
    let t0 = 0;
    let enMargen = false;
    let tocable = false;
    let ry = 0;
    let ultimoK = -1;
    let ultimoCy = 0;
    let inicio: VueltaEstado = { alFinal: 0, fondo: true };

    const limpiar = () => {
      if (timer) clearTimeout(timer);
      if (cuadro) cancelAnimationFrame(cuadro);
      timer = 0;
      cuadro = 0;
      pid = -1;
      activo = false;
    };
    const terminar = () => {
      corriendo.current = false;
      setDial(null);
      aplicarLlegadas();
    };
    const cargada = (k: number) => k >= 0 && datosMovil.current.lista[k]!.i >= (datosMovil.current.desde ?? 0);
    /** El chat, donde está el dedo: entre dos mensajes cargados pasa de uno al otro sin saltos. */
    const llevar = () => {
      const { lista, ys } = datosMovil.current;
      const { k, f } = lugarDelDedo(ys, ry);
      if (!cargada(k)) return;
      if (k === lista.length - 1 && f >= 0 && ry >= ys[k]!) {
        z.scrollTop = z.scrollHeight;
        return;
      }
      const arriba = z.getBoundingClientRect().top + aireDeSalto(z);
      const donde = (n: number) => {
        const e = lista[n] && cargada(n) ? elementoDe(lista[n]!) : null;
        return e ? e.getBoundingClientRect().top - arriba : null;
      };
      const y = donde(k);
      if (y === null) return;
      const c = calado(f);
      const otra = c ? donde(k + Math.sign(c)) : null;
      const d = otra === null ? y : y + (otra - y) * Math.abs(c);
      if (Math.abs(d) > 0.5) z.scrollTop += d;
    };
    const pintar = () => {
      cuadro = 0;
      if (!activo) return;
      const { lista, ys, lugar } = datosMovil.current;
      const k = bajoDedo(lista, ys, ry, 13);
      if (k < 0) return;
      const cy = Math.max(20, Math.min((lugar?.alto ?? z.clientHeight) - 20, ry));
      ultimoK = k;
      ultimoCy = cy;
      llevar();
      setDial((d) => (d && d.k === k && Math.abs(d.cy - cy) < 1 ? d : { k, cy, nace: !d }));
    };
    const moverA = (clientY: number) => {
      ry = clientY - z.getBoundingClientRect().top;
      cuadro ||= requestAnimationFrame(pintar);
    };
    const empezar = (clientY: number, porQuieto = false) => {
      if (timer) clearTimeout(timer);
      timer = 0;
      const app = z.closest<HTMLElement>(".app");
      // Si el dedo estuvo quieto y el costado ya asomó, no abrir el dial por espera (sin soltar el puntero por si endereza).
      if (porQuieto && app?.hasAttribute("data-arrastre")) return;
      // Corriendo en vertical, sólo cede si el costado ya capturó el puntero.
      if (pid !== -1 && app?.hasPointerCapture?.(pid)) return limpiar();
      activo = true;
      corriendo.current = true;
      destino.current = null;
      inicio = { alFinal: z.scrollHeight - z.scrollTop, fondo: z.scrollHeight - z.scrollTop - z.clientHeight < 4 };
      soltarScroll(clave);
      setTarjeta(null);
      setTrayendo(null);
      reintentar();
      moverA(clientY);
    };
    const decisionEn = (clientY: number): number => {
      const { lista, ys } = datosMovil.current;
      // La marca gana también a la altura de la manija de Misión (Filos.tsx): el filo sigue en el resto del borde y con el arrastre.
      const y = clientY - z.getBoundingClientRect().top;
      let mejor = -1;
      let dist = 18;
      for (let k = 0; k < lista.length; k++) {
        if (!esDecision(lista[k]!)) continue;
        const d = Math.abs(ys[k]! - y);
        if (d <= dist) {
          dist = d;
          mejor = k;
        }
      }
      return mejor;
    };
    /** Una caja de adentro que baja con el dedo (un código largo) se queda con él, salvo sobre la barra. */
    const enCajaPropia = (el: Element | null) => {
      for (let e = el; e && e !== z; e = e.parentElement) {
        if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) return true;
      }
      return false;
    };
    const bajar = (e: PointerEvent) => {
      if (e.button !== 0 || pid !== -1) return;
      const el = e.target as HTMLElement | null;
      if (el?.closest("input, textarea, select, .ray-tarjeta, .hoja-cel, .am-fila")) return;
      if (document.querySelector(".hoja-cel[data-abierta]")) return;
      const r = z.getBoundingClientRect();
      const adentro = r.right - e.clientX;
      if (adentro < 0 || adentro > FRANJA_DEDO || e.clientY < r.top || e.clientY > r.bottom) return;
      if (adentro > MARGEN_BARRA && enCajaPropia(el)) return;
      comido = false;
      pid = e.pointerId;
      x0 = e.clientX;
      y0 = e.clientY;
      t0 = e.timeStamp;
      enMargen = adentro <= MARGEN_BARRA;
      // Sobre la barra ganan las rayitas aunque abajo haya un renglón tocable de lado a lado (un comando); más adentro, gana él.
      tocable = adentro <= ANCHO_BARRA || (adentro <= FRANJA_TOQUE && !el?.closest("button, a, summary"));
      // Dejar el dedo quieto en el margen también dice dónde está; más adentro hay texto, y mantener apretado es del texto.
      if (!enMargen) return;
      // Con la ventana ocupada la espera vence antes de que lleguen los movimientos que ya estaban en camino: esos entran
      // justo antes del cuadro siguiente, así que recién ahí se sabe si el dedo estuvo quieto.
      const mia = window.setTimeout(() => requestAnimationFrame(() => timer === mia && empezar(y0, true)), QUIETO_DIAL);
      timer = mia;
    };
    const mover = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      const dx = e.clientX - x0;
      const dy = e.clientY - y0;
      if (activo) {
        // Si los filos habían asomado con un arranque torcido, dejar pasar un movimiento vertical claro para que suelten y vuelvan el panel.
        const app = z.closest<HTMLElement>(".app");
        const cederFilos = app?.hasAttribute("data-arrastre") && Math.abs(dy) >= 12 && Math.abs(dy) >= Math.abs(dx) * 1.5;
        if (!cederFilos) e.stopPropagation();
        moverA(e.clientY);
        return;
      }
      // Si ya se movió al menos 4 px no está quieto: cancelar la espera para que no se cruce con la decisión.
      if (timer && Math.max(Math.abs(dx), Math.abs(dy)) >= 4) {
        clearTimeout(timer);
        timer = 0;
      }
      // El movimiento que decide sigue de largo: así el gesto de los costados y el de mantener apretado también lo ven y lo sueltan.
      const que = gestoEnBarra(dx, dy, 4, enMargen);
      if (que === "correr") empezar(e.clientY);
      else if (que === "soltar") limpiar();
    };
    const subir = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      if (!activo) {
        const corto = tocable && e.timeStamp - t0 < QUIETO_DIAL + 150;
        limpiar();
        const k = corto ? decisionEn(e.clientY) : -1;
        if (k < 0) return;
        comido = true;
        const zr = z.getBoundingClientRect();
        setTarjeta({ k, cy: Math.max(20, Math.min(zr.height - 20, e.clientY - zr.top)) });
        return;
      }
      // Lo último que se movió puede no haberse dibujado: se suelta donde está el dedo.
      ry = e.clientY - z.getBoundingClientRect().top;
      if (cuadro) cancelAnimationFrame(cuadro);
      pintar();
      limpiar();
      comido = true;
      const k = ultimoK;
      const r = datosMovil.current.lista[k];
      const esta = cargada(k);
      terminar();
      if (!r) return;
      const lejos = Math.abs(z.scrollHeight - z.scrollTop - inicio.alFinal) > z.clientHeight / 2;
      if (lejos) setVuelta((v) => v ?? inicio);
      if (esDecision(r)) setTarjeta({ k, cy: ultimoCy });
      else if (!esta) {
        setTrayendo({ r, cy: ultimoCy });
        setVuelta((v) => v ?? inicio);
        void datosMovil.current.ir(k).finally(() => setTrayendo((x) => (x?.r === r ? null : x)));
        return;
      }
      medir();
    };
    const cancelar = (e: PointerEvent) => {
      if (e.pointerId !== pid) return;
      const eraActivo = activo;
      limpiar();
      if (eraActivo) terminar();
    };
    /** La ventana se escondió con el dedo puesto: puede no llegar nunca el final. */
    const alEsconder = () => {
      if (!document.hidden) return;
      const eraActivo = activo;
      limpiar();
      if (eraActivo) terminar();
    };
    const sinScroll = (e: TouchEvent) => {
      if (activo && e.cancelable) e.preventDefault();
    };
    const finToque = (e: TouchEvent) => {
      if (comido && e.cancelable) e.preventDefault();
      comido = false;
    };
    const sinMenu = (e: Event) => {
      if (timer || activo) e.preventDefault();
    };

    /** Un toque corto en la tira que no fue de la barra es de lo que hay debajo (la flecha de un comando de lado a lado). */
    const pasar = (e: MouseEvent) => {
      const abajo = document.elementsFromPoint(e.clientX, e.clientY).find((n) => z.contains(n));
      const boton = abajo?.closest<HTMLElement>("button, a, summary, [role='button']");
      if (!boton || !z.contains(boton)) return;
      e.preventDefault();
      boton.click();
    };
    t?.addEventListener("click", pasar);
    document.addEventListener("visibilitychange", alEsconder);
    const nodos = t ? [z, t] : [z];
    for (const n of nodos) {
      n.addEventListener("pointerdown", bajar);
      n.addEventListener("pointermove", mover);
      n.addEventListener("pointerup", subir);
      n.addEventListener("pointercancel", cancelar);
      n.addEventListener("touchmove", sinScroll, { passive: false });
      n.addEventListener("touchend", finToque, { passive: false });
      n.addEventListener("contextmenu", sinMenu);
    }
    return () => {
      // Al girar el teléfono con el dedo puesto se desmonta sin final: lo que llegó mientras tanto entra igual.
      limpiar();
      terminar();
      t?.removeEventListener("click", pasar);
      document.removeEventListener("visibilitychange", alEsconder);
      for (const n of nodos) {
        n.removeEventListener("pointerdown", bajar);
        n.removeEventListener("pointermove", mover);
        n.removeEventListener("pointerup", subir);
        n.removeEventListener("pointercancel", cancelar);
        n.removeEventListener("touchmove", sinScroll);
        n.removeEventListener("touchend", finToque);
        n.removeEventListener("contextmenu", sinMenu);
      }
    };
  }, [zona, seVe, lugar?.movil, clave, elementoDe, medir, aplicarLlegadas, reintentar]);

  if (!seVe || !lugar) return <span className="ray-dicho" role="status">{dicho}</span>;

  const movil = lugar.movil;
  const enPc = (y: number) => bajoDedo(lista, ys, y - (via.current?.getBoundingClientRect().top ?? 0), 7, 14);
  const teclas = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape") return cerrarTarjeta();
    if (e.key === "Enter" && actual >= 0 && esDecision(lista[actual]!)) {
      e.preventDefault();
      setTarjeta({ k: actual, cy: ys[actual]! });
      return;
    }
    const k = { ArrowUp: actual - 1, ArrowDown: actual + 1, Home: 0, End: lista.length - 1 }[e.key];
    if (k === undefined) return;
    e.preventDefault();
    const n = Math.min(lista.length - 1, Math.max(0, k));
    ir(n);
    setMira(n);
  };

  // Al cargar lo anterior la lista puede achicarse un dibujo antes de que `medir` corrija `actual`: esa rayita ya no existe.
  const sueltas = visibles.includes(actual) || !lista[actual] ? visibles : [...visibles, actual];
  const v = !movil && !tarjeta && mira >= 0 ? lista[mira] : undefined;
  const rDial = dial ? lista[dial.k] : undefined;
  const rTarjeta = tarjeta ? lista[tarjeta.k] : undefined;
  const paradas = dial ? dialParadas(lista.length, dial.k, dial.cy, lugar.alto, !movil) : [];
  const pistaY = dial ? Math.max(6, Math.min(Math.max(6, lugar.alto - 326), dial.cy - 160)) : 0;
  const mostrarFijada = !!pendiente && pendienteOculta && !dial && !tarjeta;

  const tocarFijada = () => {
    if (!pendiente) return;
    ir(pendiente.k, { recordarVuelta: true });
    if (movil) setTarjeta({ k: pendiente.k, cy: Math.min(180, lugar.alto / 2) });
  };

  const renderTarjeta = (r: Rayita, corta: boolean) => {
    const dec = r.decision;
    const viva = !corta && dec?.estado === "espera" && r.claveAbierta && enHoja ? enHoja(r.claveAbierta) : null;
    return (
      <div
        ref={tarjetaEl}
        className="ray-tarjeta"
        data-movil={movil || undefined}
        data-corta={corta || undefined}
        data-estado={estadoMarca(r)}
        role="dialog"
        aria-label={etiquetaStop(r, dial ? dial.k : tarjeta?.k ?? 0, lista.length)}
      >
        {!corta ? (
          <button type="button" className="ray-cerrar" aria-label={t("rayitas.cerrarTarjeta")} onClick={cerrarTarjeta}>
            <X size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        ) : null}
        {dec ? (
          corta ? (
            <>
              <p className="ray-tar-q">{dec.pregunta}</p>
              <div className="ray-tar-est" data-estado={dec.estado}>
                <FormaMarca r={r} />
                <span>{textoEstado(r)}</span>
              </div>
            </>
          ) : viva ? (
            <>
              <div className="ray-tar-viva">{viva}</div>
              <div className="ray-tar-pie">
                <span className="ray-tar-est" data-estado={dec.estado}>
                  <FormaMarca r={r} />
                  <span>{textoEstado(r)}</span>
                </span>
                <button
                  type="button"
                  className="ray-ir"
                  onClick={() => {
                    const k = tarjeta?.k ?? 0;
                    cerrarTarjeta();
                    ir(k, { recordarVuelta: true });
                  }}
                >
                  {t("rayitas.irAlMensaje")}
                </button>
              </div>
            </>
          ) : (
            <>
              <VistaDecision d={dec} />
              <div className="ray-tar-pie">
                <span className="ray-tar-est" data-estado={dec.estado}>
                  <FormaMarca r={r} />
                  <span>{textoEstado(r)}</span>
                </span>
                <button
                  type="button"
                  className="ray-ir"
                  onClick={() => {
                    const k = tarjeta?.k ?? 0;
                    cerrarTarjeta();
                    ir(k, { recordarVuelta: true });
                  }}
                >
                  {t("rayitas.irAlMensaje")}
                </button>
              </div>
            </>
          )
        ) : (
          <>
            <div className="ray-tar-est" data-estado="yo">
              <FormaMarca r={r} />
              <span>{textoEstado(r)}</span>
            </div>
            <p className="ray-tar-dicho">{r.texto || t("rayitas.sinTexto")}</p>
            {r.fotos ? (
              <span className="ray-tar-fotos">
                <Image size={14} strokeWidth={2} aria-hidden="true" />
                {t(r.fotos === 1 ? "rayitas.foto1" : "rayitas.fotoN", { n: r.fotos })}
              </span>
            ) : null}
            {corta && (trayendo || (faltaSaber && (fallo || dial))) ? (
              <span className="ray-tar-falta" role="status">
                {t(trayendo ? "rayitas.trayendo" : fallo ? "rayitas.sinAntes" : "rayitas.faltaAntes")}
              </span>
            ) : null}
            {!corta ? (
              <div className="ray-tar-pie ray-tar-pie-solo">
                <button
                  type="button"
                  className="ray-ir"
                  onClick={() => {
                    const k = tarjeta?.k ?? 0;
                    cerrarTarjeta();
                    ir(k, { recordarVuelta: true });
                  }}
                >
                  {t("rayitas.irAlMensaje")}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
    );
  };

  return (
    <>
      {mostrarFijada && pendiente?.r.decision ? (
        <button
          type="button"
          className="ray-fijada"
          data-movil={movil || undefined}
          style={{ top: lugar.top + 6 }}
          onClick={tocarFijada}
        >
          <FormaMarca r={pendiente.r} />
          <span className="ray-fijada-tx">
            <b>{t("rayitas.teEsperaUna")}</b>
            <small>{pendiente.r.decision.pregunta}</small>
          </span>
        </button>
      ) : null}

      {dial || tarjeta || trayendo ? (
        <div
          className="ray-velo"
          // Con el chat moviéndose abajo del dedo no se lo tapa: sólo donde todavía no hay nada que mostrar.
          data-claro={rDial && rDial.i >= (desde ?? 0) ? "" : undefined}
          data-movil={movil || undefined}
          style={{ top: lugar.top, height: lugar.alto }}
          onClick={() => {
            setDial(null);
            cerrarTarjeta();
          }}
        />
      ) : null}

      {movil ? <div ref={tira} className="ray-tira" style={{ top: lugar.top, height: lugar.alto }} aria-hidden="true" /> : null}

      <div
        ref={via}
        className="ray"
        data-movil={movil || undefined}
        data-abierto={dial ? "" : undefined}
        role="listbox"
        tabIndex={movil ? -1 : 0}
        aria-label={t(tieneDecisiones ? "rayitas.listaDecisiones" : "rayitas.lista")}
        aria-activedescendant={actual >= 0 ? `ray-${sid}-${actual}` : undefined}
        style={{ top: lugar.top, height: lugar.alto }}
        onPointerMove={movil ? undefined : (e) => !tarjeta && setMira(enPc(e.clientY))}
        onPointerLeave={movil ? undefined : () => setMira(-1)}
        onClick={
          movil
            ? undefined
            : (e) => {
                const k = enPc(e.clientY);
                if (k < 0) return;
                const r = lista[k]!;
                if (esDecision(r)) {
                  setMira(-1);
                  setTarjeta({ k, cy: ys[k]! });
                } else {
                  cerrarTarjeta();
                  ir(k);
                }
              }
        }
        onKeyDown={movil ? undefined : teclas}
        onFocus={movil ? undefined : (e) => e.currentTarget.matches(":focus-visible") && setMira(actual)}
        onBlur={movil ? undefined : () => setMira(-1)}
      >
        {sueltas.map((k) => {
          const r = lista[k]!;
          if (esDecision(r)) {
            return (
              <DecisionStop
                key={r.key}
                id={`ray-${sid}-${k}`}
                n={k}
                total={lista.length}
                r={r}
                y={ys[k]!}
                actual={k === actual || tarjeta?.k === k}
              />
            );
          }
          return <Raya key={r.key} id={`ray-${sid}-${k}`} n={k} total={lista.length} r={r} y={ys[k]!} actual={k === actual} />;
        })}
        {senales.map((m) => (
          <b key={`${m.que}${lista[m.k]!.key}`} className="ray-m" data-n={m.k} data-que={m.que} data-junto={m.junto || undefined} data-actual={m.k === actual || undefined} style={{ top: ys[m.k] }} aria-hidden="true">
            {m.que === "pregunta" ? "?" : null}
          </b>
        ))}
      </div>

      {!movil ? (
        <div className="ray-pie" style={{ top: lugar.top + lugar.alto }}>
          <button type="button" aria-label={t("rayitas.anterior")} data-tip={t("rayitas.anterior")} disabled={actual <= 0} onClick={() => ir(vigente.current.actual - 1)}>
            <ChevronUp size={16} strokeWidth={2} aria-hidden="true" />
          </button>
          <span>{`${actual + 1} / ${lista.length}`}</span>
          <button type="button" aria-label={t("rayitas.siguiente")} data-tip={t("rayitas.siguiente")} disabled={actual >= lista.length - 1} onClick={() => ir(vigente.current.actual + 1)}>
            <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {dial ? (
        <div className="ray-dial" data-nace={dial.nace || undefined} style={{ top: lugar.top, height: lugar.alto }} aria-hidden="true">
          <i className="ray-pista" style={{ transform: `translateY(${pistaY}px)` }} />
          {paradas.map((p) => {
            const r = lista[p.k]!;
            return (
              <span
                key={r.key}
                className="ray-g"
                data-sel={p.sel || undefined}
                data-estado={estadoMarca(r)}
                style={{
                  transform: `translate(${p.dx.toFixed(1)}px, ${p.y.toFixed(1)}px) scale(${p.escala.toFixed(3)})`,
                  opacity: p.opacidad,
                }}
              >
                <FormaMarca r={r} />
              </span>
            );
          })}
        </div>
      ) : null}

      {rDial ? renderTarjeta(rDial, true) : trayendo ? renderTarjeta(trayendo.r, true) : rTarjeta ? renderTarjeta(rTarjeta, false) : null}

      {v ? (
        <div ref={globo} className="ray-globo" data-estado={estadoMarca(v)} aria-hidden="true">
          {v.decision ? (
            <>
              <p>{v.decision.pregunta}</p>
              <span data-que={v.decision.estado === "espera" ? "pregunta" : "decision"}>
                <FormaMarca r={v} />
                {textoEstado(v)}
              </span>
            </>
          ) : (
            <>
              <p>{v.texto || t("rayitas.sinTexto")}</p>
              {v.pregunta ? (
                <span data-que="pregunta">
                  <b>?</b>
                  {t("rayitas.pregunta")}
                </span>
              ) : null}
              {v.fotos ? (
                <span>
                  <Image size={14} strokeWidth={2} />
                  {t(v.fotos === 1 ? "rayitas.foto1" : "rayitas.fotoN", { n: v.fotos })}
                </span>
              ) : null}
            </>
          )}
          <div>
            <time>{v.ts === null ? "" : cuando(v.ts)}</time>
            <span>{t("rayitas.de", { n: mira + 1, total: lista.length })}</span>
          </div>
        </div>
      ) : null}

      {vuelta && !dial && !tarjeta ? (
        <button
          type="button"
          className="ray-vuelta"
          data-movil={movil || undefined}
          style={{ top: lugar.top + lugar.alto - 54 }}
          onClick={volverDondeEstaba}
        >
          <ArrowDown size={16} strokeWidth={2.2} aria-hidden="true" />
          <span>{t("rayitas.volver")}</span>
        </button>
      ) : null}

      <span className="ray-dicho" role="status">{dicho}</span>
    </>
  );
}

const Raya = memo(function Raya({ id, n, total, r, y, actual }: { id: string; n: number; total: number; r: Rayita; y: number; actual: boolean }) {
  return <i id={id} className="ray-i" role="option" aria-selected={actual} aria-label={etiquetaStop(r, n, total)} data-n={n} style={{ top: y }} />;
});

const DecisionStop = memo(function DecisionStop({ id, n, total, r, y, actual }: { id: string; n: number; total: number; r: Rayita; y: number; actual: boolean }) {
  const est = estadoMarca(r);
  return (
    <span
      id={id}
      className="ray-d"
      role="option"
      aria-selected={actual}
      aria-label={etiquetaStop(r, n, total)}
      data-n={n}
      data-estado={est}
      style={{ top: y }}
    >
      <FormaMarca r={r} />
    </span>
  );
});
