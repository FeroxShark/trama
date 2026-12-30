// Mapa vivo: el líder y sus ayudantes con flechas rectas, a tamaño real. Zoom, mover, arrastrar tarjetas, historial de ocultos y cajón
// del elegido. El lugar de cada cosa sale de `flujo-mapa.ts`. Sólo se mueve cuando pasa algo, y sólo con transform y opacity.
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronsUpDown, ChevronUp, Clock, Cpu, Crown, GripVertical, Maximize2, Minimize2, Minus, Network, PanelRight, PanelTop, Pause, PictureInPicture2, Play, Plus, Scan, ShieldCheck, XCircle } from "lucide-react";
import { t as tr } from "../../i18n";
import { useIdioma } from "../../i18n/react";
import type { Lider } from "../../datos/contrato";
import { sinMovimiento } from "../cerebro/LogoCerebro";
import { LogoHijo } from "../LogoTrabaja";
import { CajonNodo, type AccionesCajon } from "./InspectorNodo";
import { novedadesDe, trazoDe } from "./flujo-etiquetas";
import { cadenaRelacionada, type EstadoNodo, type GrafoFlujo, type NodoFlujo, type NodoHistorial } from "./flujo-logica";
import { activosDe } from "./flujo-lugar";
import { COLUMNAS, LUGARES, type LugarMapa } from "./flujo-lugar-estado";
import { camaraEntera, camaraJusta, caminoEntre, correrAncla, cuadrosDeViaje, encajarEnColumnas, flechasDe, M, ordenEstable, pantallasDe, quedanAbajo, sujetar, ubicarMapa, type Caja, type Camara, type Camino } from "./flujo-mapa";
import { crearVivos } from "./flujo-vivos";
import { Latido, TarjetaViva } from "./Pantallita";
import "./flujo.css";
import { Tooltip } from "../../ui/apoyo";
import { soloCierra } from "../../toque-afuera";
import { Menu } from "../../barra/Menu";

const ESTADOS: readonly EstadoNodo[] = ["lider", "orq", "run", "decision", "error", "verify", "ok", "queue", "pausa"];

function iconoEstado(e: EstadoNodo) {
  switch (e) {
    case "lider":
      return <Crown size={13} strokeWidth={2} aria-hidden />;
    case "orq":
      return <Cpu size={13} strokeWidth={2} aria-hidden />;
    case "run":
      return <Play size={13} strokeWidth={2} aria-hidden />;
    case "decision":
      return <AlertTriangle size={13} strokeWidth={2} aria-hidden />;
    case "error":
      return <XCircle size={13} strokeWidth={2} aria-hidden />;
    case "verify":
      return <ShieldCheck size={13} strokeWidth={2} aria-hidden />;
    case "ok":
      return <CheckCircle2 size={13} strokeWidth={2} aria-hidden />;
    case "queue":
      return <Clock size={13} strokeWidth={2} aria-hidden />;
    case "pausa":
      return <Pause size={13} strokeWidth={2} aria-hidden />;
  }
}

function textoEstadoNodo(e: EstadoNodo): string {
  switch (e) {
    case "lider":
      return tr("flujo.estado.lider");
    case "orq":
      return tr("flujo.estado.orq");
    case "run":
      return tr("flujo.estado.run");
    case "decision":
      return tr("flujo.estado.decision");
    case "error":
      return tr("flujo.estado.error");
    case "verify":
      return tr("flujo.estado.verify");
    case "ok":
      return tr("flujo.estado.ok");
    case "queue":
      return tr("flujo.estado.queue");
    case "pausa":
      return tr("flujo.estado.pausa");
  }
}

const formatearCuenta = (s: number): string => (s < 60 ? `${s} s` : `${Math.ceil(s / 60)} m`);

function hace(finEn: number): string {
  const s = Math.max(0, Date.now() * 0.001 - finEn);
  if (s < 60) return tr("flujo.recien");
  if (s < 3600) return tr("flujo.haceMin", { m: Math.floor(s / 60) });
  return tr("flujo.haceHora", { h: Math.floor(s / 3600) });
}

/**
 * Junta los eventos de puntero y aplica a lo sumo uno por frame; al soltar aplica el último. Devuelve cómo
 * cortarlo (otro dedo, desmontar): cortado por lo que sea, `alSoltar` se llama siempre y una sola vez.
 */
export function arrastrar(alMover: (e: PointerEvent) => void, alAplicar: (e: PointerEvent) => void, alSoltar: (cancelado: boolean) => void, pointerId?: number): () => void {
  let raf = 0;
  let ultimo: PointerEvent | null = null;
  let activo = true;
  const aplicar = () => {
    raf = 0;
    if (ultimo) alAplicar(ultimo);
    ultimo = null;
  };
  const quitar = () => {
    activo = false;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    ultimo = null;
    window.removeEventListener("pointermove", mover);
    window.removeEventListener("pointerup", soltar);
    window.removeEventListener("pointercancel", soltar);
    document.removeEventListener("visibilitychange", alEsconder);
  };
  const mover = (e: PointerEvent) => {
    if (pointerId !== undefined && e.pointerId !== pointerId) return;
    alMover(e);
    ultimo = e;
    if (!raf) raf = requestAnimationFrame(aplicar);
  };
  const soltar = (e: PointerEvent) => {
    if (pointerId !== undefined && e.pointerId !== pointerId) return;
    if (raf) cancelAnimationFrame(raf);
    aplicar();
    quitar();
    alSoltar(e.type === "pointercancel");
  };
  const cortar = () => {
    if (!activo) return;
    quitar();
    alSoltar(true);
  };
  // `blur` no: el foco también se va por cosas que no levantan el dedo (el teclado, un iframe).
  const alEsconder = () => document.hidden && cortar();
  window.addEventListener("pointermove", mover);
  window.addEventListener("pointerup", soltar);
  window.addEventListener("pointercancel", soltar);
  document.addEventListener("visibilitychange", alEsconder);
  return cortar;
}

const MUDA_MS = 260;
const VIAJE_MS = 620;
const SUAVE = "cubic-bezier(0.2, 0.8, 0.2, 1)";
/** Lo que llega apenas se abre el mapa (los datos entran de a tandas) ya estaba: no se anima. */
const RECIEN_ABIERTO_MS = 1500;

const puesto = (x: number, y: number, s = 1) => `translate(${x}px, ${y}px) scale(${s})`;
const enRem = () => (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16;

type ViajeFlujo = { clave: string; camino: Camino; vuelta: boolean; tono: EstadoNodo; espera: number };

/** El encargo que va o el resultado que vuelve, por la flecha, una sola vez. */
function Viaje({ v, alFin }: { v: ViajeFlujo; alFin: (clave: string) => void }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const cuadros = cuadrosDeViaje(v.camino, v.vuelta).map(({ x, y, offset }) => ({ transform: puesto(x, y), offset, opacity: 1 }));
    const an = ref.current?.animate(cuadros, { duration: VIAJE_MS, delay: v.espera, easing: "ease-in-out" });
    // El reloj, por si la animación no avisa (ventana oculta): nada queda en el aire.
    const red = window.setTimeout(() => alFin(v.clave), VIAJE_MS + v.espera);
    return () => {
      window.clearTimeout(red);
      an?.cancel();
    };
  }, [v, alFin]);
  return <i ref={ref} className="flujo-viaje" data-tipo={v.tono} aria-hidden="true" />;
}

/** El modelo como lo entiende el logo: el id entero, no su nombre lindo. */
const modeloDeLogo = (n: NodoFlujo, lider: Lider | null | undefined) => n.hilo?.modelo ?? n.subagente?.modelo ?? n.encargo?.modelo ?? (n.tipo === "lider" ? (lider?.modelo ?? null) : null);

function Estado({ e }: { e: EstadoNodo }) {
  return (
    <span className="flujo-est" data-estado={e}>
      {iconoEstado(e)}
      {textoEstadoNodo(e)}
    </span>
  );
}

const textoSeVa = (n: NodoFlujo) => (n.expiraEnS != null ? tr("flujo.seOcultaEn", { t: formatearCuenta(n.expiraEnS) }) : undefined);

/** La tarjeta sin pantallita: el líder, y el que terminó, espera, falló, pide algo o no tiene transcript. */
function Tarjeta({ n, lider, espera, celular }: { celular: boolean; n: NodoFlujo; lider: Lider | null | undefined; espera: string }) {
  const logo = (
    <span className="flujo-logo" aria-hidden="true">
      <LogoHijo modelo={modeloDeLogo(n, lider)} escena={null} deEntrada />
    </span>
  );
  if (n.tipo === "lider") {
    const contexto = n.contexto?.split(" · ").slice(0, 2).join(" · ");
    return (
      <>
        {logo}
        <strong className="flujo-tit">{n.titulo}</strong>
        <Estado e={n.estado} />
        <span className="flujo-hace">{espera || n.subtitulo}</span>
        {/* El caché no entra: está en la cabecera del chat y en el detalle. */}
        <span className="flujo-meta">{celular ? [n.modelo, contexto].filter(Boolean).join(" · ") : n.modelo}</span>
        {contexto && !celular ? <span className="flujo-meta">{contexto}</span> : null}
      </>
    );
  }
  const tiempo = (
    <Tooltip texto={textoSeVa(n)} alPaso>
      <span className="flujo-tiempo">{n.tiempo}</span>
    </Tooltip>
  );
  if (n.estado === "ok") {
    return (
      <>
        {logo}
        <strong className="flujo-tit">{n.titulo}</strong>
        <Estado e="ok" />
        {tiempo}
      </>
    );
  }
  return (
    <>
      {logo}
      <strong className="flujo-tit">{n.titulo}</strong>
      {tiempo}
      <span className="flujo-hace">{n.subtitulo}</span>
      <span className="flujo-linea">
        <Estado e={n.estado} />
        <span className="flujo-meta">{n.modelo}</span>
      </span>
    </>
  );
}

const ICONO_LUGAR = { costado: PanelRight, arriba: PanelTop, flotando: PictureInPicture2 } as const;
const nombreLugar = (l: LugarMapa) => tr(l === "costado" ? "flujoLugar.costado" : l === "arriba" ? "flujoLugar.arriba" : "flujoLugar.flotando");

/** El único lugar donde se elige dónde va el mapa. */
function ElegirLugar({ lugar, alElegir }: { lugar: LugarMapa; alElegir: (l: LugarMapa) => void }) {
  const boton = useRef<HTMLButtonElement>(null);
  const [en, setEn] = useState<{ x: number; y: number } | null>(null);
  const Icono = ICONO_LUGAR[lugar];
  const cerrar = () => {
    setEn(null);
    boton.current?.focus();
  };
  const texto = tr("flujoLugar.elegir", { lugar: nombreLugar(lugar) });
  return (
    <>
      <Tooltip texto={en ? undefined : texto} lado="abajo">
        <button
          ref={boton}
          type="button"
          className="flujo-cab-btn"
          data-elegir-lugar=""
          aria-label={texto}
          aria-haspopup="menu"
          aria-expanded={en !== null}
          onClick={() => {
            const r = boton.current!.getBoundingClientRect();
            setEn(en ? null : { x: r.left, y: r.bottom + 4 });
          }}
        >
          <Icono size={16} strokeWidth={1.8} aria-hidden />
        </button>
      </Tooltip>
      {en ? (
        <Menu
          x={en.x}
          y={en.y}
          nivel="lugar"
          ancla={boton.current}
          ariaLabel={tr("flujoLugar.menu")}
          alCerrar={cerrar}
          items={LUGARES.map((l) => {
            const I = ICONO_LUGAR[l];
            return {
              clave: l,
              texto: nombreLugar(l),
              icono: <I size={15} strokeWidth={1.8} aria-hidden />,
              marcado: l === lugar,
              alElegir: () => {
                cerrar();
                alElegir(l);
              },
            };
          })}
        />
      ) : null}
    </>
  );
}

export type PropsFlujoCanvas = {
  lugar: LugarMapa;
  alElegirLugar: (l: LugarMapa) => void;
  /** Flotando: sólo la cabecera. */
  achicado: boolean;
  alAchicar: (achicado: boolean) => void;
  grafo: GrafoFlujo;
  seleccionado: string | null;
  alSeleccionar: (id: string) => void;
  maximizado: boolean;
  alAlternarMaximizar: () => void;
  tituloSesion: string;
  lider?: Lider | null;
  acciones?: AccionesCajon;
  alCerrarDetalle?: () => void;
  /** En el celular (FlujoCelular.tsx): de arriba hacia abajo y con el desplazamiento del navegador; no hay zoom ni se corren tarjetas. */
  celular?: { alVolver: () => void };
};

/** En el celular el mapa va en una caja que se desplaza sola: así el dedo hacia los costados sigue siendo de los paneles. */
function Rollo({ caja, alto, children }: { caja: RefObject<HTMLDivElement | null> | null; alto: number; children: ReactNode }) {
  return caja ? (
    <div ref={caja} className="flujo-rollo">
      <div style={{ height: alto }}>{children}</div>
    </div>
  ) : (
    children
  );
}

export function FlujoCanvas({
  lugar,
  alElegirLugar,
  achicado,
  alAchicar,
  grafo,
  seleccionado,
  alSeleccionar,
  maximizado,
  alAlternarMaximizar,
  tituloSesion,
  lider,
  acciones,
  alCerrarDetalle,
  celular,
}: PropsFlujoCanvas) {
  useIdioma();
  const stageRef = useRef<HTMLDivElement>(null);
  const mundoRef = useRef<HTMLDivElement>(null);
  const rolloRef = useRef<HTMLDivElement>(null);
  /** Celular: todo a la vista aunque se achique. */
  const [entero, setEntero] = useState(false);
  const cablesRef = useRef<SVGSVGElement>(null);
  const nodoRefs = useRef(new Map<string, HTMLDivElement>());
  const idFlechas = useId().replace(/\W/g, "");
  const idPuntos = `flujo-puntos-${idFlechas}`;

  const [tam, setTam] = useState({ w: 0, h: 0, u: 1 });
  /** La cámara que puso la persona; sin ella, la justa (100 %, centrada o desde arriba). */
  const [camSuya, setCamSuya] = useState<Camara | null>(null);
  const [arrastrandoFondo, setArrastrandoFondo] = useState(false);
  /** El arrastre que está corriendo una tarjeta: cada uno suelta sólo el suyo. */
  const tirandoNodo = useRef<object | null>(null);
  const arrastreRef = useRef<(() => void) | null>(null);
  useEffect(() => () => arrastreRef.current?.(), []);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [desplazamientos, setDesplazamientos] = useState<Record<string, { dx: number; dy: number }>>({});
  const [viajes, setViajes] = useState<ViajeFlujo[]>([]);
  const [histAbierto, setHistAbierto] = useState(false);
  const histBtnRef = useRef<HTMLButtonElement>(null);
  const histPopRef = useRef<HTMLDivElement>(null);
  const idHist = useId();
  const liderId = grafo.nodos[0]?.id ?? "";

  // En otro chat se empieza de nuevo.
  // Y en otro lugar también: la vista y lo corrido a mano eran de la forma de antes.
  const cual = `${lugar}:${liderId}`;
  const [deQuien, setDeQuien] = useState(cual);
  if (deQuien !== cual) {
    setDeQuien(cual);
    setCamSuya(null);
    setDesplazamientos({});
    setViajes([]);
  }

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const medir = () => {
      const s = { w: el.clientWidth, h: el.clientHeight, u: enRem() };
      setTam((a) => (a.w === s.w && a.h === s.h && a.u === s.u ? a : s));
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Lo que hace cada uno: un solo pedido para todos los que corren (`Latido`), y cada tarjeta mira lo suyo.
  const [vivos] = useState(crearVivos);
  const corren = grafo.nodos.filter((n) => n.estado === "run" && n.hilo).map((n) => n.hilo!.id);
  const activos = activosDe(grafo.resumen);
  const enCelular = Boolean(celular);
  const conPantallas = corren.length > 0;

  // Con pantallitas, los que ya estaban no se cambian de lugar y los nuevos van al final: nada salta de donde se lo mira.
  const ordenRef = useRef<{ lider: string; ids: string[] }>({ lider: "", ids: [] });
  const { nodos, aristas } = useMemo(() => {
    const ahora = grafo.nodos.slice(1).map((n) => n.id);
    const ids = conPantallas && ordenRef.current.lider === liderId ? ordenEstable(ordenRef.current.ids, ahora) : ahora;
    ordenRef.current = { lider: liderId, ids };
    const va = new Map(ids.map((id, i) => [id, i + 1]));
    const en = (id: string) => va.get(id) ?? 0;
    return { nodos: [...grafo.nodos].sort((a, b) => en(a.id) - en(b.id)), aristas: [...grafo.aristas].sort((a, b) => en(a.a) - en(b.a)) };
  }, [grafo.nodos, grafo.aristas, liderId, conPantallas]);

  /** Los controles van arriba cuando abajo taparían una pantallita y hay ancho en la cabecera. */
  const controlesArriba = lugar === "arriba" || (lugar === "costado" && !enCelular && conPantallas && tam.w >= 440 * tam.u);
  const pieOcupado = lugar === "costado" && !enCelular && !controlesArriba;
  const { mapa, z: zJusto } = useMemo(() => {
    const m = { ancho: tam.w, alto: tam.h, u: tam.u, celular: enCelular, caja: pantallasDe(nodos), pie: pieOcupado };
    return enCelular || lugar === "costado" ? { mapa: ubicarMapa(nodos, aristas, m), z: 1 } : encajarEnColumnas(nodos, aristas, m, COLUMNAS[lugar]);
  }, [nodos, aristas, tam, lugar, enCelular, pieOcupado]);
  const altoPantalla = mapa.altoCaja ?? 0;
  const soloLider = grafo.nodos.length === 1;
  const cajaLider = mapa.cajas.get(liderId);
  /** El lugar del primero, con sus palabras, mientras no hay nadie. */
  const alLado = mapa.forma === "columnas";
  const liderArriba = mapa.forma === "baja" || mapa.forma === "monitores" || mapa.forma === "espina" || (mapa.forma === "recta" && altoPantalla > 0);
  const vacio: Caja | null = !soloLider || !cajaLider ? null : enCelular ? { x: M.calle * tam.u, y: cajaLider.y + cajaLider.h + 18 * tam.u, w: mapa.w - (M.calle + M.margen) * tam.u, h: M.altoLiderBajo * tam.u } : alLado ? { x: cajaLider.x + cajaLider.w + M.calle * tam.u, y: cajaLider.y + ((M.altoLider - M.altoLiderBajo) / 2) * tam.u, w: M.carta * tam.u, h: M.altoLiderBajo * tam.u } : { x: Math.max(M.margen * tam.u, (mapa.w - M.carta * tam.u) / 2), y: cajaLider.y + cajaLider.h + M.calle * tam.u, w: Math.min(M.carta * tam.u, mapa.w - M.margen * 2 * tam.u), h: M.altoLiderBajo * tam.u };
  const medida = { w: mapa.w, h: vacio && !alLado ? vacio.y + vacio.h + M.margen * tam.u : mapa.h };
  // Con lo que la persona corrió a mano.
  const cajas = useMemo(() => new Map([...mapa.cajas].map(([id, c]) => [id, desplazamientos[id] ? { ...c, x: c.x + desplazamientos[id]!.dx, y: c.y + desplazamientos[id]!.dy } : c])), [mapa.cajas, desplazamientos]);
  const flechas = useMemo(() => {
    // La calle es de todas: las que ya no llevan nada van debajo, así se la ve del color de las que trabajan.
    const viva = (e: EstadoNodo) => (e === "ok" || e === "queue" || e === "pausa" ? 0 : 1);
    return flechasDe(aristas, cajas, liderId, mapa.forma, tam.u).sort((a, b) => viva(a.tipo) - viva(b.tipo));
  }, [aristas, cajas, liderId, mapa.forma, tam.u]);
  const cadena = useMemo(() => cadenaRelacionada(grafo.aristas, hoverId), [grafo.aristas, hoverId]);
  const zEntero = Math.max(0.35, Math.min(1, tam.h / Math.max(1, medida.h)));
  const zCel = entero ? zEntero : 1;
  const justa = camaraJusta(medida, tam.w, tam.h, zJusto);
  // Al costado, con pantallitas, desde arriba: que uno termine no corra a los demás.
  const cam = enCelular ? { x: Math.round((tam.w - medida.w * zCel) / 2), y: 0, z: zCel } : (camSuya ?? (altoPantalla && lugar === "costado" ? { ...justa, y: 0 } : justa));
  const camRef = useRef(cam);
  camRef.current = cam;

  // ---------- lo que se mira no salta ----------
  const vistaAntes = useRef<{ lider: string; cajas: ReadonlyMap<string, Caja>; estados: ReadonlyMap<string, EstadoNodo> } | null>(null);
  /** Cuánto se corrió en este cambio lo que se está mirando (px del mapa): la mudanza arranca desde donde se veía. */
  const corrida = useRef(0);
  useLayoutEffect(() => {
    const a = vistaAntes.current;
    const estados = new Map(nodos.map((n) => [n.id, n.estado]));
    vistaAntes.current = { lider: liderId, cajas: mapa.cajas, estados };
    corrida.current = 0;
    if (!a || a.lider !== liderId || !altoPantalla) return;
    const cambiaron = new Set([liderId, ...nodos.filter((n) => a.estados.get(n.id) !== n.estado).map((n) => n.id)]);
    const rollo = rolloRef.current;
    if (rollo) {
      const dy = correrAncla(a.cajas, mapa.cajas, rollo.scrollTop / zCel, cambiaron);
      corrida.current = dy;
      if (dy) rollo.scrollTop += dy * zCel;
      return;
    }
    const v = camSuya;
    if (!v) return;
    const dy = correrAncla(a.cajas, mapa.cajas, -v.y / v.z, cambiaron);
    corrida.current = dy;
    // Sin agrandar ni achicar, además, que no quede corrido de costado ni más allá del final.
    const corrido = { ...v, y: v.y - Math.round(dy * v.z) };
    const nueva = v.z === 1 ? sujetar({ ...corrido, x: medida.w <= tam.w ? justa.x : corrido.x }, medida, tam.w, tam.h) : corrido;
    if (nueva.x !== v.x || nueva.y !== v.y) setCamSuya(nueva);
    // Sólo cuando cambia el mapa: lo que la persona mueve a mano queda como lo dejó.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapa]);

  // ---------- hay más abajo ----------
  const [rodado, setRodado] = useState(0);
  const abajoCel = useCallback(() => setRodado(rolloRef.current?.scrollTop ?? 0), []);
  useEffect(() => {
    const el = rolloRef.current;
    if (!el) return;
    let raf = 0;
    const alRodar = () => {
      raf ||= requestAnimationFrame(() => {
        raf = 0;
        abajoCel();
      });
    };
    el.addEventListener("scroll", alRodar, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("scroll", alRodar);
    };
  }, [abajoCel]);
  const vistaY = enCelular ? -rodado : cam.y;
  const masAbajo = altoPantalla && tam.h && !achicado ? quedanAbajo(cajas, liderId, vistaY, cam.z, tam.h) : 0;
  const bajar = () => {
    // Hasta el primero que no se ve entero.
    const margen = M.margen * tam.u;
    const tops = [...cajas].filter(([id, c]) => id !== liderId && vistaY + (c.y + c.h) * cam.z > tam.h).map(([, c]) => c.y * cam.z - margen);
    const meta = Math.min(...tops.filter((y) => y > margen - vistaY), tam.h * 0.8 - vistaY);
    if (enCelular) {
      rolloRef.current?.scrollTo({ top: meta, behavior: sinMovimiento() ? "auto" : "smooth" });
      return;
    }
    const nueva = sujetar({ ...cam, y: -meta }, medida, tam.w, tam.h);
    if (!sinMovimiento()) mundoRef.current?.animate([{ transform: puesto(cam.x, cam.y, cam.z) }, { transform: puesto(nueva.x, nueva.y, nueva.z) }], { duration: MUDA_MS, easing: SUAVE });
    setCamSuya(nueva);
  };

  // ---------- lo que se mueve ----------
  const antes = useRef<{ lider: string; desde: number; tam: typeof tam; cam: Camara; estados: ReadonlyMap<string, EstadoNodo>; cajas: ReadonlyMap<string, Caja> } | null>(null);
  const mudanzas = useRef(new Map<string, Animation>());
  useLayoutEffect(() => {
    if (!tam.w) return;
    const a = antes.current;
    const estados = new Map(nodos.map((n) => [n.id, n.estado]));
    const mismo = a?.lider === liderId;
    const desde = mismo ? a.desde : performance.now();
    antes.current = { lider: liderId, desde, tam, cam, estados, cajas };
    if (!mismo || a.tam !== tam || tirandoNodo.current || performance.now() - desde < RECIEN_ABIERTO_MS || document.hidden || sinMovimiento()) return;

    const nov = novedadesDe(a.estados, estados);
    const cl = cajas.get(liderId);
    let mudo = nov.nacen.length > 0;
    const animar = (id: string, el: Element, de: string, a2: string, ms: number, opacidad?: number) => {
      const an = el.animate([{ transform: de, ...(opacidad == null ? {} : { opacity: opacidad }) }, { transform: a2, ...(opacidad == null ? {} : { opacity: 1 }) }], { duration: ms, easing: SUAVE });
      mudanzas.current.set(id, an);
      an.onfinish = an.oncancel = () => {
        if (mudanzas.current.get(id) === an) mudanzas.current.delete(id);
      };
    };
    for (const [id, c] of cajas) {
      const el = nodoRefs.current.get(id);
      const vieja = a.cajas.get(id);
      if (!el) continue;
      if (!vieja) {
        // Nace de la tarjeta del líder.
        if (cl) animar(id, el, puesto(cl.x + cl.w / 2 - c.w * 0.15, cl.y + cl.h / 2 - c.h * 0.15, 0.3), puesto(c.x, c.y), 380, 0);
        continue;
      }
      if (vieja.x !== c.x || vieja.y + corrida.current !== c.y) {
        // Si todavía venía en camino, sigue desde donde se la ve.
        const viene = mudanzas.current.get(id);
        const de = viene ? getComputedStyle(el).transform : puesto(vieja.x, vieja.y + corrida.current);
        viene?.cancel();
        animar(id, el, de, puesto(c.x, c.y), MUDA_MS);
        mudo = true;
      }
      // El alto cambia de una; lo que se ve achicarse es el fondo.
      if (vieja.h !== c.h) el.querySelector(".flujo-fondo")?.animate([{ transform: `scaleY(${vieja.h / c.h})` }, { transform: "none" }], { duration: MUDA_MS, easing: SUAVE });
    }
    if (mudo) cablesRef.current?.animate([{ opacity: 0 }, { opacity: 0, offset: 0.4 }, { opacity: 1 }], { duration: MUDA_MS });
    // La vista se acomoda con ellas sólo si la eligió el mapa.
    if (mudo && !camSuya && a.cam.z === cam.z && (a.cam.x !== cam.x || a.cam.y !== cam.y)) mundoRef.current?.animate([{ transform: puesto(a.cam.x, a.cam.y, a.cam.z) }, { transform: puesto(cam.x, cam.y, cam.z) }], { duration: MUDA_MS, easing: SUAVE });
    for (const id of [...nov.piden, ...nov.terminan]) {
      nodoRefs.current.get(id)?.querySelector(".flujo-est svg")?.animate([{ transform: "scale(0.4)", opacity: 0 }, { transform: "scale(1.35)", opacity: 1, offset: 0.6 }, { transform: "none", opacity: 1 }], { duration: 420, easing: "ease-out" });
    }
    const marca = Math.round(performance.now());
    const nuevos = flechas.flatMap((f): ViajeFlujo[] => {
      const v = { clave: `${f.id}:${marca}`, camino: f.camino, tono: f.tipo };
      if (nov.nacen.includes(f.a)) return [{ ...v, tono: "run", vuelta: false, espera: 240 }];
      return nov.piden.includes(f.a) || nov.terminan.includes(f.a) ? [{ ...v, vuelta: true, espera: 0 }] : [];
    });
    if (nuevos.length) setViajes((vs) => [...vs, ...nuevos]);
  });
  const quitarViaje = useCallback((clave: string) => setViajes((vs) => vs.filter((v) => v.clave !== clave)), []);

  // ---------- la vista ----------
  const hacerZoom = useCallback(
    (delta: number, cx?: number, cy?: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      const px = cx !== undefined && rect ? cx - rect.left : tam.w / 2;
      const py = cy !== undefined && rect ? cy - rect.top : tam.h / 2;
      setCamSuya((suya) => {
        const c = suya ?? camRef.current;
        const z = Math.max(0.35, Math.min(1.65, Math.round((c.z + delta) * 100) / 100));
        return { z, x: Math.round(px - ((px - c.x) / c.z) * z), y: Math.round(py - ((py - c.y) / c.z) * z) };
      });
    },
    [tam.w, tam.h],
  );
  const noEntra = medida.w * zJusto > tam.w + 1 || medida.h * zJusto > tam.h + 1;
  // La rueda agranda y achica, como siempre; con más ayudantes de los que entran, desliza (y con Ctrl, el zoom).
  const rueda = useRef<(e: WheelEvent) => void>(() => {});
  rueda.current = (e) => {
    if (enCelular || (e.target as Element).closest(".flujo-hist-pop")) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || !noEntra) return hacerZoom(e.deltaY < 0 ? 0.08 : -0.08, e.clientX, e.clientY);
    const paso = e.deltaMode === 1 ? 20 : 1;
    const [dx, dy] = e.shiftKey && !e.deltaX ? [e.deltaY, 0] : [e.deltaX, e.deltaY];
    setCamSuya((suya) => {
      const c = suya ?? camRef.current;
      return sujetar({ ...c, x: c.x - dx * paso, y: c.y - dy * paso }, medida, tam.w, tam.h);
    });
  };
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const alRodar = (e: WheelEvent) => rueda.current(e);
    // A mano y no pasiva: con `onWheel` de React no se puede frenar el desplazamiento de afuera.
    el.addEventListener("wheel", alRodar, { passive: false });
    return () => el.removeEventListener("wheel", alRodar);
  }, []);

  /** Trae una tarjeta a la vista si quedó afuera (con el teclado, o tapada al abrirse su detalle). */
  const asomar = useCallback(
    (id: string) => {
      const c = cajas.get(id);
      if (!c || !tam.w) return;
      const v = camRef.current;
      const rollo = rolloRef.current;
      if (rollo) {
        const m = M.margen * tam.u;
        const [arriba, abajo] = [c.y * v.z - m, (c.y + c.h) * v.z + m];
        if (arriba < rollo.scrollTop) rollo.scrollTop = arriba;
        else if (abajo > rollo.scrollTop + rollo.clientHeight) rollo.scrollTop = abajo - rollo.clientHeight;
        return;
      }
      const eje = (ini: number, largo: number, lugar: number, cam0: number) => {
        const m = M.margen * tam.u;
        const p = cam0 + ini * v.z;
        if (p < m || largo * v.z > lugar - m * 2) return cam0 + m - p;
        return p + largo * v.z > lugar - m ? cam0 + lugar - m - (p + largo * v.z) : cam0;
      };
      const x = Math.round(eje(c.x, c.w, tam.w, v.x));
      const y = Math.round(eje(c.y, c.h, tam.h, v.y));
      if (x !== v.x || y !== v.y) setCamSuya({ ...v, x, y });
    },
    [cajas, tam],
  );
  useEffect(() => {
    if (seleccionado) asomar(seleccionado);
    // Sólo al elegirla o al cambiar el lugar: si después la persona mueve el mapa, manda ella.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seleccionado, tam]);

  const alBajarFondo = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || enCelular) return;
    if ((e.target as HTMLElement).closest(".flujo-nodo,.flujo-hud,.flujo-hist-pop,.flujo-mas-abajo")) return;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const cam0 = camRef.current;
    arrastreRef.current?.();
    setArrastrandoFondo(true);
    arrastreRef.current = arrastrar(
      () => {},
      (e2) => setCamSuya({ ...cam0, x: Math.round(cam0.x + (e2.clientX - x0)), y: Math.round(cam0.y + (e2.clientY - y0)) }),
      () => {
        arrastreRef.current = null;
        setArrastrandoFondo(false);
      },
      e.pointerId,
    );
  };

  const alBajarNodo = (n: NodoFlujo, e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const x0 = e.clientX;
    const y0 = e.clientY;
    // Con el dedo, o tirando de la pantallita cuando no entran, se desliza el mapa; la tarjeta se corre desde su cabecera.
    if (conPantallas && (e.pointerType === "touch" || (noEntra && (e.target as Element).closest(".flujo-pantalla")))) {
      const cam0 = camRef.current;
      let movio = false;
      arrastreRef.current?.();
      arrastreRef.current = arrastrar(
        (e2) => {
          movio ||= Math.hypot(e2.clientX - x0, e2.clientY - y0) > 6;
        },
        (e2) => {
          if (movio) setCamSuya(sujetar({ ...cam0, x: cam0.x + (e2.clientX - x0), y: cam0.y + (e2.clientY - y0) }, medida, tam.w, tam.h));
        },
        (cancelado) => {
          arrastreRef.current = null;
          if (!movio && !cancelado) alSeleccionar(n.id);
        },
        e.pointerId,
      );
      return;
    }
    const d0 = desplazamientos[n.id] ?? { dx: 0, dy: 0 };
    const z0 = cam.z;
    let movio = false;
    const este = {};
    arrastreRef.current?.();
    arrastreRef.current = arrastrar(
      (e2) => {
        if (!movio && Math.hypot(e2.clientX - x0, e2.clientY - y0) / z0 > 4) {
          movio = true;
          tirandoNodo.current = este;
          mudanzas.current.get(n.id)?.cancel();
        }
      },
      (e2) => {
        if (!movio) return;
        const dx = Math.round(d0.dx + (e2.clientX - x0) / z0);
        const dy = Math.round(d0.dy + (e2.clientY - y0) / z0);
        setDesplazamientos((prev) => ({ ...prev, [n.id]: { dx, dy } }));
      },
      (cancelado) => {
        arrastreRef.current = null;
        if (movio) requestAnimationFrame(() => tirandoNodo.current === este && (tirandoNodo.current = null));
        else if (!cancelado) alSeleccionar(n.id);
      },
      e.pointerId,
    );
  };

  const alTeclaNodo = (id: string, e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      alSeleccionar(id);
    }
  };

  const encuadrar = () => setCamSuya(camaraEntera(vacio ? [...cajas.values(), vacio] : cajas.values(), tam.w, tam.h));
  const ordenar = () => {
    setDesplazamientos({});
    setCamSuya(null);
  };

  const hayOcultos = grafo.ocultos.length > 0;
  const histVisible = histAbierto && hayOcultos && !achicado;
  useEffect(() => {
    if (!histVisible) return;
    histPopRef.current?.focus();
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setHistAbierto(false);
      histBtnRef.current?.focus();
    };
    const afuera = (e: PointerEvent) => {
      const t = e.target as Node;
      if (histPopRef.current?.contains(t) || histBtnRef.current?.contains(t)) return;
      soloCierra(e);
      setHistAbierto(false);
    };
    document.addEventListener("keydown", tecla, true);
    document.addEventListener("pointerdown", afuera, true);
    return () => {
      document.removeEventListener("keydown", tecla, true);
      document.removeEventListener("pointerdown", afuera, true);
    };
  }, [histVisible]);

  const abrirDeHistorial = (o: NodoHistorial): (() => void) | null => {
    const h = o.hilo;
    if (o.tipo === "worker" && h && acciones?.alAbrirHilo) return () => acciones.alAbrirHilo(h.id);
    const u = o.subagente;
    if (o.tipo === "subagente" && u && lider && acciones?.alAbrirSub) return () => acciones.alAbrirSub(lider.id, u.id);
    return null;
  };

  const nodoActivo = seleccionado ? (grafo.nodos.find((n) => n.id === seleccionado) ?? null) : null;

  // Resumen legible de cabecera.
  const resumenPartes: string[] = [];
  if (grafo.resumen.corriendo) resumenPartes.push(tr("flujo.res.corriendo", { n: grafo.resumen.corriendo }));
  if (grafo.resumen.decision) resumenPartes.push(tr("flujo.res.decision", { n: grafo.resumen.decision }));
  if (grafo.resumen.error) resumenPartes.push(tr("flujo.res.error", { n: grafo.resumen.error }));
  if (grafo.resumen.cola) resumenPartes.push(tr("flujo.res.cola", { n: grafo.resumen.cola }));
  if (grafo.resumen.listo) resumenPartes.push(tr("flujo.res.listo", { n: grafo.resumen.listo }));
  const resumenTexto = resumenPartes.length ? resumenPartes.join(" · ") : tr("flujo.res.sinWorkers");

  const espera = grafo.nodos[0]?.estado === "lider" && activos ? (activos === 1 ? tr("flujo.esperaUno") : tr("flujo.esperaVarios", { n: activos })) : "";

  const controles = (
    <div className="flujo-hud" role="toolbar" aria-label={tr("flujo.controles")}>
      <Tooltip texto={tr("flujo.alejar")}>
        <button type="button" className="flujo-hud-btn" onClick={() => hacerZoom(-0.12)} aria-label={tr("flujo.alejar")}>
          <Minus size={14} strokeWidth={2} aria-hidden />
        </button>
      </Tooltip>
      <span className="flujo-zoom-val">{Math.round(cam.z * 100)}%</span>
      <Tooltip texto={tr("flujo.acercar")}>
        <button type="button" className="flujo-hud-btn" onClick={() => hacerZoom(0.12)} aria-label={tr("flujo.acercar")}>
          <Plus size={14} strokeWidth={2} aria-hidden />
        </button>
      </Tooltip>
      <button type="button" className="flujo-hud-btn" aria-label={lugar === "costado" && !controlesArriba ? undefined : tr("flujo.ordenar")} title={lugar === "costado" && !controlesArriba ? undefined : tr("flujo.ordenar")} onClick={ordenar}>
        {lugar === "costado" && !controlesArriba ? tr("flujo.ordenar") : <Network className="flujo-ico-ordenar" size={15} strokeWidth={1.8} aria-hidden />}
      </button>
    </div>
  );

  return (
    <section className="flujo-panel" data-lugar={lugar} data-celular={enCelular || undefined} data-achicado={achicado || undefined} aria-label={tr("flujo.cabTitulo", { nombre: tituloSesion })}>
      <header className="flujo-cab">
        {lugar === "flotando" ? (
          <button type="button" className="flujo-cab-mover" aria-label={tr("flujoLugar.mover")} title={tr("flujoLugar.moverTip")}>
            <GripVertical size={14} strokeWidth={1.8} aria-hidden />
          </button>
        ) : null}
        <div className="flujo-cab-txt">
          <span className="flujo-cab-tit">{tr("flujo.titulo")}</span>
          <span className="flujo-cab-resumen">{resumenTexto}</span>
        </div>
        {controlesArriba ? controles : null}
        {hayOcultos && !achicado ? (
          <Tooltip texto={tr("flujo.historialAria")} lado="abajo">
            <button
              ref={histBtnRef}
              type="button"
              className="flujo-hist-btn"
              aria-expanded={histVisible}
              aria-controls={histVisible ? idHist : undefined}
              aria-label={tr("flujo.historialAria")}
              onClick={() => setHistAbierto((v) => !v)}
            >
              {tr("flujo.historial", { n: grafo.ocultos.length })}
            </button>
          </Tooltip>
        ) : null}
        {celular ? (
          <>
            {entero || noEntra ? (
              <button type="button" className="flujo-cab-btn" aria-label={tr("flujo.encuadrar")} aria-pressed={entero} onClick={() => setEntero((v) => !v)}>
                <Scan size={20} strokeWidth={1.8} aria-hidden />
              </button>
            ) : null}
            <button type="button" className="flujo-cab-btn" aria-label={tr("flujo.volverChat")} onClick={celular.alVolver}>
              <ChevronUp size={22} strokeWidth={1.8} aria-hidden />
            </button>
          </>
        ) : (
          <>
            {achicado ? null : (
              <>
                <ElegirLugar lugar={lugar} alElegir={alElegirLugar} />
                <Tooltip texto={tr("flujo.encuadrar")} lado="abajo">
                  <button type="button" className="flujo-cab-btn" aria-label={tr("flujo.encuadrar")} onClick={encuadrar}>
                    <Scan size={16} strokeWidth={1.8} />
                  </button>
                </Tooltip>
              </>
            )}
            {achicado ? null : (
              <Tooltip texto={tr(maximizado ? "flujo.restaurar" : "flujo.maximizar")} lado="abajo">
                <button
                  type="button"
                  className="flujo-cab-btn"
                  aria-label={tr(maximizado ? "flujo.restaurar" : "flujo.maximizar")}
                  aria-pressed={maximizado}
                  onClick={alAlternarMaximizar}
                >
                  {maximizado ? <Minimize2 size={16} strokeWidth={1.8} /> : <Maximize2 size={16} strokeWidth={1.8} />}
                </button>
              </Tooltip>
            )}
            {lugar === "flotando" ? (
              <Tooltip texto={tr(achicado ? "flujoLugar.agrandar" : "flujoLugar.achicar")} lado="abajo">
                <button type="button" className="flujo-cab-btn" data-achicar="" aria-label={tr(achicado ? "flujoLugar.agrandar" : "flujoLugar.achicar")} aria-expanded={!achicado} onClick={() => alAchicar(!achicado)}>
                  {achicado ? <ChevronsUpDown size={16} strokeWidth={1.8} aria-hidden /> : <Minus size={16} strokeWidth={1.8} aria-hidden />}
                </button>
              </Tooltip>
            ) : null}
          </>
        )}
      </header>

      <div ref={stageRef} className="flujo-stage" data-arrastrando={arrastrandoFondo ? "true" : undefined} onPointerDown={alBajarFondo}>
        <svg className="flujo-grid-bg" aria-hidden="true">
          <defs>
            <pattern id={idPuntos} width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="1.5" cy="1.5" r="1" fill="currentColor" opacity="0.09" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill={`url(#${idPuntos})`} />
        </svg>

        <Rollo caja={celular ? rolloRef : null} alto={medida.h * zCel}>
        <div ref={mundoRef} className="flujo-mundo" style={{ transform: puesto(cam.x, cam.y, cam.z) }}>
          <svg ref={cablesRef} className="flujo-svg" aria-hidden="true">
            <defs>
              {ESTADOS.map((k) => (
                <marker key={k} id={`${idFlechas}-${k}`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                  <path className="flujo-punta" data-tipo={k} d="M 0 0.5 L 9 5 L 0 9.5 z" />
                </marker>
              ))}
            </defs>
            {flechas.map((f) => {
              const punta = `url(#${idFlechas}-${f.tipo})`;
              return (
                <path
                  key={f.id}
                  className={`flujo-cable${cadena && !(cadena.has(f.de) && cadena.has(f.a)) ? " flujo-dim" : ""}`}
                  data-tipo={f.tipo}
                  d={trazoDe(f.camino, 8 * tam.u)}
                  markerStart={f.inversa ? punta : undefined}
                  markerEnd={f.inversa ? undefined : punta}
                />
              );
            })}
            {vacio && cajaLider ? <path className="flujo-cable" data-tipo="queue" d={enCelular ? trazoDe(caminoEntre(cajaLider, vacio, "baja", tam.u), 8 * tam.u) : alLado ? `M ${cajaLider.x + cajaLider.w} ${cajaLider.y + cajaLider.h / 2} H ${vacio.x - 3}` : `M ${cajaLider.x + cajaLider.w / 2} ${cajaLider.y + cajaLider.h} V ${vacio.y - 3}`} markerEnd={`url(#${idFlechas}-queue)`} /> : null}
          </svg>

          {viajes.map((v) => (
            <Viaje key={v.clave} v={v} alFin={quitarViaje} />
          ))}

          {tam.w
            ? nodos.map((n) => {
                const c = cajas.get(n.id);
                if (!c) return null;
                const viva = altoPantalla > 0 && n.estado === "run" && Boolean(n.hilo);
                const idHace = `${idFlechas}-hace-${n.id}`;
                const dim = Boolean(cadena && !cadena.has(n.id));
                return (
                  <div
                    key={n.id}
                    ref={(el) => {
                      if (el) nodoRefs.current.set(n.id, el);
                      else nodoRefs.current.delete(n.id);
                    }}
                    role="button"
                    tabIndex={0}
                    className={`flujo-nodo${dim ? " flujo-dim" : ""}`}
                    data-estado={n.estado}
                    data-corto={n.tipo === "lider" && c.h < M.altoLiderBajo * tam.u ? "" : undefined}
                    data-tarjeta={n.tipo === "lider" ? (liderArriba ? "lider-baja" : "lider") : n.estado === "ok" ? "lista" : viva ? "pantalla" : "ayudante"}
                    data-sel={seleccionado === n.id ? "true" : undefined}
                    aria-label={[n.titulo, textoEstadoNodo(n.estado), viva ? null : n.tipo === "lider" ? espera || n.subtitulo : n.subtitulo, n.modelo, n.tiempo].filter(Boolean).join(", ")}
                    aria-describedby={viva ? idHace : undefined}
                    aria-pressed={seleccionado === n.id}
                    style={{ transform: puesto(c.x, c.y), width: c.w, height: c.h }}
                    onPointerDown={enCelular ? undefined : (e) => alBajarNodo(n, e)}
                    onClick={enCelular ? () => alSeleccionar(n.id) : undefined}
                    onKeyDown={(e) => alTeclaNodo(n.id, e)}
                    onFocus={(e) => e.currentTarget.matches(":focus-visible") && asomar(n.id)}
                    onMouseEnter={enCelular ? undefined : () => setHoverId(n.id)}
                    onMouseLeave={() => setHoverId(null)}
                  >
                    <span className="flujo-fondo" aria-hidden="true" />
                    {viva ? (
                      <TarjetaViva n={n} vivos={vivos} modelo={modeloDeLogo(n, lider)} ancho={c.w} alto={altoPantalla} u={tam.u} celular={enCelular} seVa={textoSeVa(n)} idHace={idHace} />
                    ) : (
                      <Tarjeta n={n} lider={lider} espera={n.tipo === "lider" ? espera : ""} celular={enCelular} />
                    )}
                  </div>
                );
              })
            : null}

          {vacio ? (
            <div className="flujo-ranura-vacia" style={{ transform: puesto(vacio.x, vacio.y), width: vacio.w, minHeight: vacio.h }}>
              <strong>{tr("flujo.vacioTitulo")}</strong>
              <span>{tr("flujo.vacioSub")}</span>
            </div>
          ) : null}
        </div>
        </Rollo>

        {celular || controlesArriba ? null : controles}
        {masAbajo ? (
          <button type="button" className="flujo-mas-abajo" data-al-costado={pieOcupado ? "" : undefined} onClick={bajar}>
            <ChevronDown size={15} strokeWidth={2.2} aria-hidden />
            {tr("flujo.masAbajo", { n: masAbajo })}
          </button>
        ) : null}

        {histVisible ? (
          <div
            ref={histPopRef}
            id={idHist}
            className="flujo-hist-pop"
            role="dialog"
            aria-label={tr("flujo.historialTitulo")}
            tabIndex={-1}
          >
            <div className="flujo-hist-cab">
              <strong>{tr("flujo.historialTitulo")}</strong>
              <span>
                {tr("flujo.historialResumen", {
                  fallos: grafo.ocultos.filter((o) => o.estado === "error").length,
                  listos: grafo.ocultos.filter((o) => o.estado === "ok").length,
                })}
              </span>
            </div>
            <div className="flujo-hist-lista">
              {grafo.ocultos.map((o) => {
                const abrir = abrirDeHistorial(o);
                const contenido = (
                  <>
                    <span className="flujo-dot" data-estado={o.estado} aria-hidden="true" />
                    <Tooltip texto={textoEstadoNodo(o.estado)} alPaso>
                      <span tabIndex={abrir ? undefined : 0} className="flujo-hist-ico" data-estado={o.estado}>
                        {iconoEstado(o.estado)}
                        <span className="flujo-solo-lector">{textoEstadoNodo(o.estado)}</span>
                      </span>
                    </Tooltip>
                    <Tooltip texto={o.titulo} alPaso>
                      <span tabIndex={abrir ? undefined : 0} className="flujo-hist-tit">{o.titulo}</span>
                    </Tooltip>
                    <span className="flujo-hist-t">{hace(o.finEn)}</span>
                  </>
                );
                return abrir ? (
                  <button
                    key={o.id}
                    type="button"
                    className="flujo-hist-fila"
                    onClick={() => {
                      setHistAbierto(false);
                      abrir();
                    }}
                  >
                    {contenido}
                  </button>
                ) : (
                  <div key={o.id} className="flujo-hist-fila">
                    {contenido}
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <Latido ids={corren} vivos={vivos} donde={stageRef} />

      {nodoActivo && !achicado ? (
        <CajonNodo key={nodoActivo.id} nodo={nodoActivo} lider={lider ?? null} acciones={acciones} alCerrar={alCerrarDetalle} />
      ) : null}
    </section>
  );
}
