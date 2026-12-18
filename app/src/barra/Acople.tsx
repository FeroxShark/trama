// Paneles acoplables (src/barra/acople-logica.ts + acople-paneles.css): tres zonas (izq, der, abajo) alrededor del centro.
// Cada panel tiene encabezado con agarradera, ícono, título, plegar, menú "…" y cerrar; se arrastra con puntero o se mueve por teclado.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronDown, Ellipsis, GripVertical, PanelBottom, PanelLeft, PanelRight, X } from "lucide-react";
import { useIdioma } from "../i18n/react";
import { t } from "../i18n";
import { MODO } from "../modo";
import {
  ZONAS,
  barraInsercion,
  cajasSoltar,
  destino,
  disposicionAcople,
  disposicionConRiel,
  divisorPanelInerte,
  panelesDeTira,
  panelesEnZona,
  renglonesMenuPanel,
  zonaDe,
  zonaTodoPlegado,
  type CajaRelativa,
  type Destino,
  type EstadoRiel,
  type GeoDestino,
  type PanelId,
  type Rect,
  type Zona,
} from "./acople-logica";
import { useAcople, type UseAcople } from "./useAcople";
import "./acople-paneles.css";
import { Tooltip } from "../ui/apoyo";
import { soloCierra } from "../toque-afuera";

export type PanelDef = {
  titulo: string;
  icono: ReactNode;
  contenido: ReactNode;
  /** Un número en el encabezado (lo que espera a la persona); sin él o en 0 no se muestra. `contadorEtiqueta` lo dice con palabras. */
  contador?: number;
  contadorEtiqueta?: string;
  /** Sólo con el panel en la tira plegada de un costado: lo que pasa adentro sin desplegarlo (con ícono y palabras). */
  indicador?: ReactNode;
};

export type AcopleProps = {
  paneles: Partial<Record<PanelId, PanelDef>>;
  vivos: readonly PanelId[];
  centro: ReactNode;
  control?: UseAcople;
  /** El riel de la barra: va antes de los paneles o, con Chats solo a la izquierda, lo enmarca (columna única). */
  riel?: RielAcople;
};

export type RielAcople = {
  /** La persona lo achicó (Ctrl+B): en la columna única deja sólo los monogramas. */
  plegado: boolean;
  /** Lo que ocupa cuando va aparte, en px de letra 13. */
  anchoClasico: number;
  /** `marco` llega sólo con el estado `marco`: lo que va adentro y los controles de Chats para la cabecera. */
  dibujar: (estado: EstadoRiel, marco?: { contenido: ReactNode; controles: ReactNode }) => ReactNode;
};

type EstadoArrastre = {
  id: PanelId;
  x: number;
  y: number;
  cajas: Record<Zona, CajaRelativa>;
  insercion: CajaRelativa | null;
  destino: Destino | null;
};

type EstadoMenu = {
  id: PanelId;
  boton: HTMLButtonElement;
  x: number;
  y: number;
};

type EstadoCajon = {
  id: PanelId;
  zona: "izq" | "der";
};

const ANCHO_MIN_PANEL_AB = 240;
const ALTO_MIN_PANEL = 120;
const UMBRAL_ARRASTRE_PX = 6;
const PASO_TECLA_PX = 16;

const rectDe = (el: HTMLElement): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};

const escalaInv = (): number => {
  const fs = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const esc = (Number.isFinite(fs) && fs > 0 ? fs : 16) * 0.0625;
  return esc ** -1;
};

const acotar = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

const iconoZona = (z: Zona) =>
  z === "izq" ? <PanelLeft size={15} strokeWidth={1.8} aria-hidden /> : z === "der" ? <PanelRight size={15} strokeWidth={1.8} aria-hidden /> : <PanelBottom size={15} strokeWidth={1.8} aria-hidden />;

const textoMover = (z: Zona): string =>
  z === "izq" ? t("acople.moverIzq") : z === "der" ? t("acople.moverDer") : t("acople.moverAbajo");

const textoSoltar = (z: Zona): string =>
  z === "izq" ? t("acople.soltarIzq") : z === "der" ? t("acople.soltarDer") : t("acople.soltarAbajo");

export function Acople({ paneles, vivos, centro, control, riel }: AcopleProps) {
  useIdioma();
  const interno = useAcople(undefined, { desactivar: Boolean(control) });
  const ctrl = control ?? interno;
  const { acople, mover, cerrar, plegar, redimensionar, repartir, restablecerZona, restablecerPartes } = ctrl;

  const raizRef = useRef<HTMLDivElement>(null);
  const zonaRefs = useRef<Record<Zona, HTMLElement | null>>({ izq: null, der: null, abajo: null });
  const panelRefs = useRef<Partial<Record<PanelId, HTMLElement | null>>>({});
  const limpiarArrastreRef = useRef<(() => void) | null>(null);
  const limpiarDivisorRef = useRef<(() => void) | null>(null);

  const [arrastre, setArrastre] = useState<EstadoArrastre | null>(null);
  const [divisorActivo, setDivisorActivo] = useState<string | null>(null);
  const [menu, setMenu] = useState<EstadoMenu | null>(null);
  const [anuncio, setAnuncio] = useState("");
  const [anchoDisponible, setAnchoDisponible] = useState<number | null>(null);
  const [cajon, setCajon] = useState<EstadoCajon | null>(() =>
    MODO.captura === "acople-angosto-cajon" ? { id: "contexto", zona: "der" } : null,
  );
  const menuRef = useRef<HTMLDivElement>(null);
  const cajonRef = useRef<HTMLElement>(null);
  const tiraBtnRefs = useRef<Partial<Record<PanelId, HTMLButtonElement | null>>>({});
  const devolverFocoTiraRef = useRef<PanelId | null>(null);

  const anunciar = (texto: string) => {
    setAnuncio("");
    queueMicrotask(() => setAnuncio(texto));
  };

  const conRiel = riel !== undefined;

  useLayoutEffect(() => {
    // Con riel se mide lo que lo contiene: el ancho no puede depender de si va adentro o aparte.
    const el = conRiel ? raizRef.current?.parentElement : raizRef.current;
    if (!el) return;
    const medir = () => {
      const cs = getComputedStyle(el);
      const padH = (Number.parseFloat(cs.paddingLeft) || 0) + (Number.parseFloat(cs.paddingRight) || 0);
      const ancho = Math.max(0, Math.round((el.clientWidth - padH) * escalaInv()));
      setAnchoDisponible((prev) => (prev === ancho ? prev : ancho));
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [conRiel]);

  const vivosVisibles = useMemo(() => vivos.filter((id) => Boolean(paneles[id])), [vivos, paneles]);

  const plegadoRiel = riel?.plegado ?? false;
  const anchoRiel = riel?.anchoClasico ?? 0;
  const { estado: estadoRiel, disposicion } = useMemo(
    () =>
      conRiel
        ? disposicionConRiel(acople, vivosVisibles, anchoDisponible, anchoRiel, plegadoRiel)
        : { estado: "clasico" as const, disposicion: anchoDisponible === null ? null : disposicionAcople(acople, vivosVisibles, anchoDisponible) },
    [conRiel, acople, vivosVisibles, anchoDisponible, anchoRiel, plegadoRiel],
  );

  const rielAnterior = useRef(estadoRiel);
  useLayoutEffect(() => {
    const anterior = rielAnterior.current;
    rielAnterior.current = estadoRiel;
    if (anterior === estadoRiel || anterior === "clasico" || estadoRiel === "clasico") return;
    // El riel cambia de padre entre el marco y la tira. Recuperá el foco si quedó en el documento.
    if (document.activeElement === document.body) {
      raizRef.current?.parentElement?.querySelector<HTMLButtonElement>(".riel .riel-modo")?.focus({ preventScroll: true });
    }
  }, [estadoRiel]);

  const zonasVisibles = useMemo<Record<Zona, PanelId[]>>(
    () => ({
      // Plegada la columna única, Chats no se dibuja: quedan los monogramas del riel.
      izq: estadoRiel === "plegado" ? [] : panelesEnZona(acople, "izq", vivosVisibles),
      der: panelesEnZona(acople, "der", vivosVisibles),
      abajo: panelesEnZona(acople, "abajo", vivosVisibles),
    }),
    [acople, vivosVisibles, estadoRiel],
  );

  // Zona con todos sus paneles plegados: abajo queda en una tira baja y los costados en una tira angosta
  // (sólo ícono y botón de desplegar), para no dejar una columna vacía del ancho guardado.
  const todoPlegado = useMemo(
    () => ({
      izq: zonaTodoPlegado(acople, "izq", vivosVisibles),
      der: zonaTodoPlegado(acople, "der", vivosVisibles),
      abajo: zonaTodoPlegado(acople, "abajo", vivosVisibles),
    }),
    [acople, vivosVisibles],
  );
  const abajoTodoPlegado = todoPlegado.abajo;

  const forzadoTira = disposicion?.forzadas ?? { izq: false, der: false };
  const enTira = {
    izq: todoPlegado.izq || forzadoTira.izq,
    der: todoPlegado.der || forzadoTira.der,
    abajo: todoPlegado.abajo,
  };

  useEffect(() => {
    // Sin medir todavía no se sabe si la zona va como tira: el cajón no se cierra por eso.
    if (!cajon || !disposicion) return;
    const sigueForzado = forzadoTira[cajon.zona] && zonasVisibles[cajon.zona].includes(cajon.id);
    if (!sigueForzado) setCajon(null);
  }, [cajon, disposicion, forzadoTira.izq, forzadoTira.der, zonasVisibles]);

  useEffect(() => {
    if (cajon) {
      cajonRef.current?.focus();
      return;
    }
    const devolver = devolverFocoTiraRef.current;
    if (devolver) {
      devolverFocoTiraRef.current = null;
      tiraBtnRefs.current[devolver]?.focus();
    }
  }, [cajon]);

  useEffect(() => {
    if (!cajon) return;
    const alAfuera = (ev: PointerEvent) => {
      if (menu || arrastre) return;
      const tEl = ev.target as Node | null;
      if (cajonRef.current?.contains(tEl)) return;
      if (menuRef.current?.contains(tEl)) return;
      const btnTira = tiraBtnRefs.current[cajon.id];
      const panelTira = panelRefs.current[cajon.id];
      if (btnTira?.contains(tEl) || panelTira?.contains(tEl)) return;
      setCajon(null);
    };
    const alTeclado = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape" || menu || arrastre) return;
      ev.preventDefault();
      devolverFocoTiraRef.current = cajon.id;
      setCajon(null);
    };
    document.addEventListener("pointerdown", alAfuera, true);
    document.addEventListener("keydown", alTeclado, true);
    return () => {
      document.removeEventListener("pointerdown", alAfuera, true);
      document.removeEventListener("keydown", alTeclado, true);
    };
  }, [cajon, menu, arrastre]);

  useEffect(() => {
    return () => {
      limpiarArrastreRef.current?.();
      limpiarDivisorRef.current?.();
    };
  }, []);

  // Menú "…" del panel: foco inicial, teclado (Esc, flechas, Home, End, Tab) y clic afuera.
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!menu || !el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const r = menu.boton.getBoundingClientRect();
    const x = acotar(r.right - w, 8, Math.max(8, window.innerWidth - w - 8));
    const y = acotar(r.bottom + 6, 8, Math.max(8, window.innerHeight - h - 8));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    const primero = el.querySelector<HTMLButtonElement>("[role=menuitem]:not([aria-disabled=true])");
    primero?.focus();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const alAfuera = (ev: PointerEvent) => {
      const tEl = ev.target as Node | null;
      if (menuRef.current?.contains(tEl) || menu.boton.contains(tEl)) return;
      soloCierra(ev);
      setMenu(null);
    };
    const alTeclado = (ev: globalThis.KeyboardEvent) => {
      const el = menuRef.current;
      if (!el) return;
      const items = Array.from(el.querySelectorAll<HTMLButtonElement>("[role=menuitem]"));
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (ev.key === "Escape") {
        ev.preventDefault();
        const btn = menu.boton;
        setMenu(null);
        btn.focus();
      } else if (ev.key === "ArrowDown" && items.length > 0) {
        ev.preventDefault();
        items[(idx + 1) % items.length].focus();
      } else if (ev.key === "ArrowUp" && items.length > 0) {
        ev.preventDefault();
        items[(idx - 1 + items.length) % items.length].focus();
      } else if (ev.key === "Home" && items.length > 0) {
        ev.preventDefault();
        items[0].focus();
      } else if (ev.key === "End" && items.length > 0) {
        ev.preventDefault();
        items[items.length - 1].focus();
      } else if (ev.key === "Tab") {
        setMenu(null);
      }
    };
    document.addEventListener("pointerdown", alAfuera, true);
    document.addEventListener("keydown", alTeclado, true);
    return () => {
      document.removeEventListener("pointerdown", alAfuera, true);
      document.removeEventListener("keydown", alTeclado, true);
    };
  }, [menu]);

  const iniciarArrastrePanel = (e: ReactPointerEvent<HTMLElement>, id: PanelId) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
    const cab = e.currentTarget;
    const def = paneles[id];
    const raiz = raizRef.current;
    if (!def || !raiz) return;

    limpiarArrastreRef.current?.();
    const pointerId = e.pointerId;
    try {
      cab.setPointerCapture(pointerId);
    } catch {
      // algunos entornos sintéticos no soportan setPointerCapture
    }

    const x0 = e.clientX;
    const y0 = e.clientY;
    let activo = false;
    let geo: GeoDestino | null = null;
    let cajas: Record<Zona, CajaRelativa> | null = null;
    let destActual: Destino | null = null;

    const medirGeo = (): GeoDestino => {
      const zonasRect: Record<Zona, Rect | null> = { izq: null, der: null, abajo: null };
      const panelesRect: Record<Zona, Rect[]> = { izq: [], der: [], abajo: [] };
      for (const z of ZONAS) {
        const lista = zonasVisibles[z];
        const zEl = zonaRefs.current[z];
        zonasRect[z] = lista.length > 0 && zEl ? rectDe(zEl) : null;
        for (const p of lista) {
          if (p === id) continue;
          const pEl = panelRefs.current[p];
          if (pEl) panelesRect[z].push(rectDe(pEl));
        }
      }
      return { ventana: rectDe(raiz), zonas: zonasRect, paneles: panelesRect };
    };

    const soltarCaptura = () => {
      try {
        if (cab.hasPointerCapture(pointerId)) cab.releasePointerCapture(pointerId);
      } catch {
        // ignorar si ya se liberó
      }
    };

    const alMover = (ev: PointerEvent) => {
      if (!activo) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < UMBRAL_ARRASTRE_PX) return;
        activo = true;
        setMenu(null);
        geo = medirGeo();
        cajas = cajasSoltar(geo);
      }
      if (!geo || !cajas) return;
      destActual = destino(geo, ev.clientX, ev.clientY);
      setArrastre({
        id,
        x: ev.clientX,
        y: ev.clientY,
        cajas,
        insercion: destActual ? barraInsercion(geo, destActual) : null,
        destino: destActual,
      });
    };

    const limpiar = () => {
      cab.removeEventListener("pointermove", alMover);
      cab.removeEventListener("pointerup", alSoltar);
      cab.removeEventListener("pointercancel", alCancelar);
      document.removeEventListener("keydown", alEsc, true);
      soltarCaptura();
      setArrastre(null);
      if (limpiarArrastreRef.current === limpiar) limpiarArrastreRef.current = null;
    };

    const alSoltar = () => {
      const fueActivo = activo;
      const dest = destActual;
      limpiar();
      if (fueActivo && dest) {
        mover(id, dest.zona, dest.indice);
        anunciar(t("acople.movido", { panel: def.titulo }));
      }
    };

    const alCancelar = () => {
      limpiar();
    };

    const alEsc = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.stopPropagation();
      ev.preventDefault();
      limpiar();
      anunciar(t("acople.movimientoCancelado"));
    };

    limpiarArrastreRef.current = limpiar;
    cab.addEventListener("pointermove", alMover);
    cab.addEventListener("pointerup", alSoltar);
    cab.addEventListener("pointercancel", alCancelar);
    document.addEventListener("keydown", alEsc, true);
  };

  const iniciarDivisorZona = (e: ReactPointerEvent<HTMLDivElement>, zona: Zona) => {
    if (e.button !== 0) return;
    if (enTira[zona]) return;
    const div = e.currentTarget;
    const zonaEl = zonaRefs.current[zona];
    const raiz = raizRef.current;
    if (!zonaEl || !raiz) return;
    e.preventDefault();
    limpiarDivisorRef.current?.();

    const pointerId = e.pointerId;
    try {
      div.setPointerCapture(pointerId);
    } catch {
      // ignorar si no hay soporte
    }

    const inv = escalaInv();
    const tam0 = (zona === "abajo" ? zonaEl.offsetHeight : zonaEl.offsetWidth) * inv;
    const limite = zona === "abajo" ? Math.max(160, raiz.clientHeight * inv - 224) : undefined;
    const x0 = e.clientX;
    const y0 = e.clientY;
    setDivisorActivo(`zona:${zona}`);

    const alMover = (ev: PointerEvent) => {
      const delta =
        (zona === "izq" ? ev.clientX - x0 : zona === "der" ? x0 - ev.clientX : y0 - ev.clientY) * inv;
      redimensionar(zona, Math.round(tam0 + delta), limite);
    };

    const limpiar = () => {
      div.removeEventListener("pointermove", alMover);
      div.removeEventListener("pointerup", alFin);
      div.removeEventListener("pointercancel", alFin);
      try {
        if (div.hasPointerCapture(pointerId)) div.releasePointerCapture(pointerId);
      } catch {
        // ignorar
      }
      setDivisorActivo(null);
      if (limpiarDivisorRef.current === limpiar) limpiarDivisorRef.current = null;
    };

    const alFin = () => limpiar();

    limpiarDivisorRef.current = limpiar;
    div.addEventListener("pointermove", alMover);
    div.addEventListener("pointerup", alFin);
    div.addEventListener("pointercancel", alFin);
  };

  const teclaDivisorZona = (e: ReactKeyboardEvent<HTMLDivElement>, zona: Zona) => {
    if (enTira[zona]) return;
    let p = 0;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") p = -PASO_TECLA_PX;
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") p = PASO_TECLA_PX;
    if (!p) return;
    e.preventDefault();
    const inv = escalaInv();
    const raiz = raizRef.current;
    const limite = zona === "abajo" && raiz ? Math.max(160, raiz.clientHeight * inv - 224) : undefined;
    const delta = zona === "izq" ? p : -p;
    redimensionar(zona, acople.tam[zona] + delta, limite);
  };

  const medirLargoZona = (zona: Zona): number => {
    const inv = escalaInv();
    const horizontal = zona === "abajo";
    let total = 0;
    for (const p of zonasVisibles[zona]) {
      if (acople.plegados.includes(p)) continue;
      const el = panelRefs.current[p];
      if (el) total += (horizontal ? el.offsetWidth : el.offsetHeight) * inv;
    }
    return total;
  };

  const iniciarDivisorPanel = (e: ReactPointerEvent<HTMLDivElement>, zona: Zona, panelA: PanelId, panelB: PanelId) => {
    if (e.button !== 0 || divisorPanelInerte(acople, panelA, panelB)) return;
    const div = e.currentTarget;
    const elA = panelRefs.current[panelA];
    const elB = panelRefs.current[panelB];
    if (!elA || !elB) return;
    e.preventDefault();
    limpiarDivisorRef.current?.();

    const pointerId = e.pointerId;
    try {
      div.setPointerCapture(pointerId);
    } catch {
      // ignorar
    }

    const inv = escalaInv();
    const horizontal = zona === "abajo";
    const largo = medirLargoZona(zona);
    const tamA0 = (horizontal ? elA.offsetWidth : elA.offsetHeight) * inv;
    const tamB0 = (horizontal ? elB.offsetWidth : elB.offsetHeight) * inv;
    const min = horizontal ? ANCHO_MIN_PANEL_AB : ALTO_MIN_PANEL;
    const maxMas = Math.max(0, tamB0 - min);
    const maxMenos = Math.max(0, tamA0 - min);
    const x0 = e.clientX;
    const y0 = e.clientY;
    let ultimoAcotado = 0;
    setDivisorActivo(`panel:${zona}:${panelA}`);

    const alMover = (ev: PointerEvent) => {
      const deltaTotal = (horizontal ? ev.clientX - x0 : ev.clientY - y0) * inv;
      const acotado = acotar(deltaTotal, -maxMenos, maxMas);
      const paso = acotado - ultimoAcotado;
      if (Math.abs(paso) >= 0.5) {
        ultimoAcotado = acotado;
        repartir(zona, panelA, paso, largo);
      }
    };

    const limpiar = () => {
      div.removeEventListener("pointermove", alMover);
      div.removeEventListener("pointerup", alFin);
      div.removeEventListener("pointercancel", alFin);
      try {
        if (div.hasPointerCapture(pointerId)) div.releasePointerCapture(pointerId);
      } catch {
        // ignorar
      }
      setDivisorActivo(null);
      if (limpiarDivisorRef.current === limpiar) limpiarDivisorRef.current = null;
    };

    const alFin = () => limpiar();

    limpiarDivisorRef.current = limpiar;
    div.addEventListener("pointermove", alMover);
    div.addEventListener("pointerup", alFin);
    div.addEventListener("pointercancel", alFin);
  };

  const teclaDivisorPanel = (e: ReactKeyboardEvent<HTMLDivElement>, zona: Zona, panelA: PanelId, panelB: PanelId) => {
    if (divisorPanelInerte(acople, panelA, panelB)) return;
    let p = 0;
    if (e.key === "ArrowLeft" || e.key === "ArrowUp") p = -PASO_TECLA_PX;
    else if (e.key === "ArrowRight" || e.key === "ArrowDown") p = PASO_TECLA_PX;
    if (!p) return;
    e.preventDefault();
    const largo = medirLargoZona(zona);
    if (largo > 0) repartir(zona, panelA, p, largo);
  };

  const alternarCajon = (id: PanelId, zona: "izq" | "der") => {
    setCajon((prev) => {
      if (prev?.id === id) {
        devolverFocoTiraRef.current = id;
        return null;
      }
      return { id, zona };
    });
  };

  /** «Misión» cerrada sigue en la tira: tocarla la abre primera y desplegada (en ventana angosta, en su cajón). */
  const abrirDesdeTira = (id: PanelId) => {
    ctrl.abrir(id, true);
    ctrl.mover(id, "der", 0);
    if (forzadoTira.der) setCajon({ id, zona: "der" });
  };

  const botonMenu = (id: PanelId, panel: string) => {
    const abierto = menu?.id === id;
    return (
      <Tooltip texto={t("acople.masAccionesTitulo")} lado="abajo">
        <button
          type="button"
          className="acople-cab-btn"
          aria-haspopup="menu"
          aria-expanded={abierto}
          aria-label={t("acople.masAcciones", { panel })}
          onClick={(e) => {
            const btn = e.currentTarget;
            if (abierto) {
              setMenu(null);
            } else {
              const r = btn.getBoundingClientRect();
              setMenu({ id, boton: btn, x: r.right, y: r.bottom });
            }
          }}
        >
          <Ellipsis size={15} strokeWidth={1.8} aria-hidden />
        </button>
      </Tooltip>
    );
  };

  /** La columna única: el riel de marco, con Chats adentro y sus controles (agarre y menú, donde está «Plegar») en la cabecera. */
  const renderMarco = (def: PanelDef) => {
    const id: PanelId = "chats";
    const controles = (
      <div
        className="acople-marco-controles"
        // Al desplegar desde la tira el foco vuelve a este menú, que es el que pliega.
        ref={(el) => {
          tiraBtnRefs.current[id] = el?.querySelector("button") ?? null;
        }}
      >
        <span className="acople-agarradera" aria-hidden onPointerDown={(e) => iniciarArrastrePanel(e, id)}>
          <GripVertical size={16} strokeWidth={1.8} />
        </span>
        {botonMenu(id, def.titulo)}
      </div>
    );
    return (
      <section
        key={id}
        ref={(el) => {
          panelRefs.current[id] = el;
        }}
        className="acople-panel"
        data-panel={id}
        data-zona="izq"
        data-marco=""
        data-origen={arrastre?.id === id ? "" : undefined}
        aria-label={def.titulo}
        style={{ flex: "1 1 0%", alignSelf: "stretch" }}
      >
        {riel?.dibujar("marco", { contenido: def.contenido, controles })}
      </section>
    );
  };

  const renderPanel = (id: PanelId, zona: Zona) => {
    const def = paneles[id];
    if (!def) return null;
    if (id === "chats" && zona === "izq" && estadoRiel === "marco") return renderMarco(def);
    const enTiraForzada = (zona === "izq" || zona === "der") && forzadoTira[zona];
    const abiertoEnCajon = enTiraForzada && cajon?.id === id;
    const cerrado = zonaDe(acople, id) === null;
    const plegado = enTiraForzada ? !abiertoEnCajon : cerrado || acople.plegados.includes(id);
    const horizontal = zona === "abajo";
    const peso = acople.partes[id] ?? 1;
    const estiloPanel = enTiraForzada || plegado
      ? horizontal
        ? { flex: "0 0 16.25rem", alignSelf: "flex-start" as const }
        : { flex: "0 0 auto", alignSelf: "stretch" as const }
      : {
          flex: `${peso} 1 0%`,
          alignSelf: "stretch" as const,
          minHeight: horizontal ? undefined : `${ALTO_MIN_PANEL * 0.0625}rem`,
          minWidth: horizontal ? `${ANCHO_MIN_PANEL_AB * 0.0625}rem` : undefined,
        };
    const menuAbiertoAqui = menu?.id === id;

    return (
      <section
        key={id}
        ref={(el) => {
          panelRefs.current[id] = el;
        }}
        className="acople-panel"
        data-panel={id}
        data-zona={zona}
        data-plegado={enTiraForzada ? "" : plegado ? "" : undefined}
        data-cajon-abierto={abiertoEnCajon ? "" : undefined}
        data-origen={arrastre?.id === id ? "" : undefined}
        aria-label={def.titulo}
        style={estiloPanel}
      >
        <header
          className="acople-panel-cab"
          onPointerDown={(e) => {
            if (!enTiraForzada && !cerrado) iniciarArrastrePanel(e, id);
          }}
          onClick={(e) => {
            if (!enTiraForzada || (zona !== "izq" && zona !== "der")) return;
            if ((e.target as HTMLElement).closest("button")) return;
            if (cerrado) abrirDesdeTira(id);
            else alternarCajon(id, zona);
          }}
          onDoubleClick={(e) => {
            if (!enTiraForzada && !cerrado && !(e.target as HTMLElement).closest("button")) plegar(id);
          }}
        >
          <span className="acople-agarradera" aria-hidden>
            <GripVertical size={16} strokeWidth={1.8} />
          </span>
          <span className="acople-panel-ico" aria-hidden>
            {def.icono}
          </span>
          <h2 className="acople-panel-tit">{def.titulo}</h2>
          {zona !== "abajo" && enTira[zona] ? def.indicador : null}
          {def.contador ? (
            <span className="acople-panel-cuenta" role="img" aria-label={def.contadorEtiqueta ?? String(def.contador)}>
              {def.contador}
            </span>
          ) : null}
          <span className="acople-esp" />
          <Tooltip texto={plegado ? t("acople.desplegar", { panel: def.titulo }) : t("acople.plegar", { panel: def.titulo })} lado="abajo">
            <button
              ref={(el) => {
                tiraBtnRefs.current[id] = el;
              }}
              type="button"
              className="acople-cab-btn acople-panel-plegar"
              aria-expanded={enTiraForzada ? abiertoEnCajon : !plegado}
              aria-label={plegado ? t("acople.desplegar", { panel: def.titulo }) : t("acople.plegar", { panel: def.titulo })}
              onClick={() => {
                if (cerrado) abrirDesdeTira(id);
                else if (enTiraForzada && (zona === "izq" || zona === "der")) alternarCajon(id, zona);
                else {
                  plegar(id);
                  // Desplegar Chats lo pasa al marco, con otro botón: el foco va con él.
                  if (id === "chats") requestAnimationFrame(() => tiraBtnRefs.current[id]?.focus());
                }
              }}
            >
              <ChevronDown size={15} strokeWidth={1.8} aria-hidden />
            </button>
          </Tooltip>
          {botonMenu(id, def.titulo)}
          <Tooltip texto={t("acople.cerrar", { panel: def.titulo })} lado="abajo">
            <button
              type="button"
              className="acople-cab-btn"
              aria-label={t("acople.cerrar", { panel: def.titulo })}
              onClick={() => {
                if (menuAbiertoAqui) setMenu(null);
                cerrar(id);
              }}
            >
              <X size={15} strokeWidth={1.8} aria-hidden />
            </button>
          </Tooltip>
        </header>
        {enTiraForzada || cerrado ? null : (
          <div className="acople-panel-cuerpo" hidden={plegado}>
            {def.contenido}
          </div>
        )}
      </section>
    );
  };

  const renderCajon = () => {
    if (!cajon || !forzadoTira[cajon.zona]) return null;
    const def = paneles[cajon.id];
    if (!def) return null;
    const ancho = Math.max(240, acople.tam[cajon.zona] || 320);
    const menuAbiertoAqui = menu?.id === cajon.id;
    return (
      <section
        ref={cajonRef}
        tabIndex={-1}
        className="acople-panel acople-cajon"
        data-panel={cajon.id}
        data-zona={cajon.zona}
        aria-label={def.titulo}
        style={{ width: `${ancho * 0.0625}rem` }}
      >
        <header className="acople-panel-cab">
          <span className="acople-panel-ico" aria-hidden>
            {def.icono}
          </span>
          <h2 className="acople-panel-tit">{def.titulo}</h2>
          {def.contador ? (
            <span className="acople-panel-cuenta" role="img" aria-label={def.contadorEtiqueta ?? String(def.contador)}>
              {def.contador}
            </span>
          ) : null}
          <span className="acople-esp" />
          {botonMenu(cajon.id, def.titulo)}
          <Tooltip texto={t("acople.plegar", { panel: def.titulo })} lado="abajo">
            <button
              type="button"
              className="acople-cab-btn acople-panel-plegar"
              aria-label={t("acople.plegar", { panel: def.titulo })}
              onClick={() => {
                if (menuAbiertoAqui) setMenu(null);
                devolverFocoTiraRef.current = cajon.id;
                setCajon(null);
              }}
            >
              <X size={15} strokeWidth={1.8} aria-hidden />
            </button>
          </Tooltip>
        </header>
        <div className="acople-panel-cuerpo">
          {def.contenido}
        </div>
      </section>
    );
  };

  const renderListaZona = (zona: Zona) => {
    const tiraDer = zona === "der" && enTira.der;
    const ids = tiraDer ? panelesDeTira(acople, vivosVisibles) : zonasVisibles[zona];
    const horizontal = zona === "abajo";
    const sinDivisor = tiraDer || ((zona === "izq" || zona === "der") && forzadoTira[zona]);
    return ids.map((id, i) => {
      if (i === 0 || sinDivisor) return renderPanel(id, zona);
      const prevId = ids[i - 1];
      const inerte = divisorPanelInerte(acople, prevId, id);
      const titA = paneles[prevId]?.titulo ?? prevId;
      const titB = paneles[id]?.titulo ?? id;
      const claveDiv = `panel:${zona}:${prevId}`;
      return (
        <div key={`${prevId}-${id}`} style={{ display: "contents" }}>
          <div
            className="acople-divisor"
            role="separator"
            aria-orientation={horizontal ? "vertical" : "horizontal"}
            aria-label={t(horizontal ? "acople.divisorEntreAncho" : "acople.divisorEntreAlto", { a: titA, b: titB })}
            aria-disabled={inerte || undefined}
            data-inerte={inerte ? "" : undefined}
            data-activo={divisorActivo === claveDiv ? "" : undefined}
            tabIndex={inerte ? -1 : 0}
            onPointerDown={(e) => iniciarDivisorPanel(e, zona, prevId, id)}
            onKeyDown={(e) => teclaDivisorPanel(e, zona, prevId, id)}
            onDoubleClick={() => {
              if (!inerte) restablecerPartes(zona);
            }}
          />
          {renderPanel(id, zona)}
        </div>
      );
    });
  };

  const defMenu = menu ? paneles[menu.id] : undefined;

  return (
    <Fragment>
    {riel && estadoRiel !== "marco" ? riel.dibujar(estadoRiel) : null}
    <div
      ref={raizRef}
      className="acople"
      data-moviendo={arrastre ? "" : undefined}
      data-tirando={divisorActivo ? "" : undefined}
    >
      {zonasVisibles.izq.length > 0 ? (
        <>
          <section
            ref={(el) => {
              zonaRefs.current.izq = el;
            }}
            className="acople-zona"
            data-zona="izq"
            data-todo-plegado={todoPlegado.izq ? "" : undefined}
            data-forzado-tira={forzadoTira.izq ? "" : undefined}
            aria-label={t("acople.zonaIzq")}
            style={
              enTira.izq
                ? undefined
                : { width: `${(disposicion?.anchos.izq ?? acople.tam.izq) * 0.0625}rem` }
            }
          >
            {renderListaZona("izq")}
          </section>
          <div
            className="acople-divisor"
            role="separator"
            aria-orientation="vertical"
            aria-label={t("acople.divisorIzq")}
            aria-disabled={enTira.izq || undefined}
            data-inerte={enTira.izq ? "" : undefined}
            data-activo={divisorActivo === "zona:izq" ? "" : undefined}
            tabIndex={enTira.izq ? -1 : 0}
            onPointerDown={(e) => iniciarDivisorZona(e, "izq")}
            onKeyDown={(e) => teclaDivisorZona(e, "izq")}
            onDoubleClick={() => {
              if (!enTira.izq) restablecerZona("izq");
            }}
          />
        </>
      ) : null}

      <div className="acople-medio">
        <div className="acople-centro">{centro}</div>
        {zonasVisibles.abajo.length > 0 ? (
          <>
            <div
              className="acople-divisor"
              role="separator"
              aria-orientation="horizontal"
              aria-label={t("acople.divisorAbajo")}
              aria-disabled={abajoTodoPlegado || undefined}
              data-inerte={abajoTodoPlegado ? "" : undefined}
              data-activo={divisorActivo === "zona:abajo" ? "" : undefined}
              tabIndex={abajoTodoPlegado ? -1 : 0}
              onPointerDown={(e) => iniciarDivisorZona(e, "abajo")}
              onKeyDown={(e) => teclaDivisorZona(e, "abajo")}
              onDoubleClick={() => {
                if (!abajoTodoPlegado) restablecerZona("abajo");
              }}
            />
            <section
              ref={(el) => {
                zonaRefs.current.abajo = el;
              }}
              className="acople-zona"
              data-zona="abajo"
              data-todo-plegado={abajoTodoPlegado ? "" : undefined}
              aria-label={t("acople.zonaAbajo")}
              style={{ height: abajoTodoPlegado ? "auto" : `${acople.tam.abajo * 0.0625}rem` }}
            >
              {renderListaZona("abajo")}
            </section>
          </>
        ) : null}
        {renderCajon()}
      </div>

      {zonasVisibles.der.length > 0 ? (
        <>
          <div
            className="acople-divisor"
            role="separator"
            aria-orientation="vertical"
            aria-label={t("acople.divisorDer")}
            aria-disabled={enTira.der || undefined}
            data-inerte={enTira.der ? "" : undefined}
            data-activo={divisorActivo === "zona:der" ? "" : undefined}
            tabIndex={enTira.der ? -1 : 0}
            onPointerDown={(e) => iniciarDivisorZona(e, "der")}
            onKeyDown={(e) => teclaDivisorZona(e, "der")}
            onDoubleClick={() => {
              if (!enTira.der) restablecerZona("der");
            }}
          />
          <section
            ref={(el) => {
              zonaRefs.current.der = el;
            }}
            className="acople-zona"
            data-zona="der"
            data-todo-plegado={todoPlegado.der ? "" : undefined}
            data-forzado-tira={forzadoTira.der ? "" : undefined}
            aria-label={t("acople.zonaDer")}
            style={
              enTira.der
                ? undefined
                : { width: `${(disposicion?.anchos.der ?? acople.tam.der) * 0.0625}rem` }
            }
          >
            {renderListaZona("der")}
          </section>
        </>
      ) : null}

      {arrastre ? (
        <>
          <div className="acople-soltar" aria-hidden="true">
            {ZONAS.map((z) => {
              const c = arrastre.cajas[z];
              return (
                <div
                  key={z}
                  className="acople-soltar-zona"
                  data-zona={z}
                  data-sobre={arrastre.destino?.zona === z ? "" : undefined}
                  style={{ left: c.left, top: c.top, width: c.width, height: c.height }}
                >
                  <span>{textoSoltar(z)}</span>
                </div>
              );
            })}
            {arrastre.insercion ? (
              <div
                className="acople-insercion"
                style={{
                  left: arrastre.insercion.left,
                  top: arrastre.insercion.top,
                  width: arrastre.insercion.width,
                  height: arrastre.insercion.height,
                }}
              />
            ) : null}
          </div>
          <div
            className="acople-fantasma"
            style={{ transform: `translate3d(${arrastre.x + 14}px, ${arrastre.y + 10}px, 0)` }}
          >
            <span className="acople-fantasma-ico" aria-hidden>
              {paneles[arrastre.id]?.icono}
            </span>
            <span>{paneles[arrastre.id]?.titulo}</span>
          </div>
        </>
      ) : null}

      {menu && defMenu ? (
        <div
          ref={menuRef}
          className="acople-menu"
          role="menu"
          aria-label={defMenu.titulo}
          style={{ left: menu.x, top: menu.y }}
        >
          <div className="acople-menu-tit">{defMenu.titulo}</div>
          {renglonesMenuPanel(acople, menu.id).map((r) => (
            <button
              key={r.zona}
              type="button"
              role="menuitem"
              className="acople-menu-op"
              aria-disabled={r.deshabilitada || undefined}
              onClick={() => {
                if (r.deshabilitada) return;
                const id = menu.id;
                setMenu(null);
                mover(id, r.zona);
                anunciar(t("acople.movido", { panel: defMenu.titulo }));
              }}
            >
              {iconoZona(r.zona)}
              <span>{textoMover(r.zona)}</span>
              {r.deshabilitada ? <span className="acople-menu-estado">{t("acople.yaEstaAca")}</span> : null}
            </button>
          ))}
          <div className="acople-menu-sep" role="separator" />
          {menu.id === "chats" && estadoRiel === "marco" ? (
            <button
              type="button"
              role="menuitem"
              className="acople-menu-op"
              onClick={() => {
                const id = menu.id;
                setMenu(null);
                plegar(id);
                // El marco se va con el clic: el foco sigue en «Desplegar», en la tira.
                requestAnimationFrame(() => tiraBtnRefs.current[id]?.focus());
              }}
            >
              <ChevronDown size={15} strokeWidth={1.8} aria-hidden />
              <span>{t("acople.plegar", { panel: defMenu.titulo })}</span>
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className="acople-menu-op"
            onClick={() => {
              const id = menu.id;
              setMenu(null);
              cerrar(id);
            }}
          >
            <X size={15} strokeWidth={1.8} aria-hidden />
            <span>{t("acople.cerrarPanel")}</span>
          </button>
        </div>
      ) : null}

      <div className="acople-anuncio" role="status" aria-live="polite">
        {anuncio}
      </div>
    </div>
    </Fragment>
  );
}
