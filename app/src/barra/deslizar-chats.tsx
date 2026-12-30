// Transiciones FLIP para los chats de la barra («Fijados», «Calientes» y «Anteriores»): cuando un chat cambia de bloque o de puesto, se desliza
// desde donde estaba y los vecinos se acomodan. Sin cambio de firma no mide nada (cero costo de layout en redibujos comunes).
// Sólo `transform` (translateY) y `opacity`, tiempos y curva de `movimiento.ts`, sin bloquear clics y conservando el foco del teclado.
import { Component, type ReactNode, type RefObject } from "react";
import { CURVA_SUAVE, DESPLAZA, DUR, reducido } from "../movimiento";
import {
  margenVista,
  planificarDeslizar,
  type BloqueChat,
  type EntradaFirma,
  type Pos,
  type VentanaLista,
} from "./deslizar-chats-logica";

export type PropsDeslizarChats = {
  /** Contenedor que scrollea (`.lista` de `Barra.tsx`). */
  lista: RefObject<HTMLElement | null>;
  /** Orden visible actual de los chats (para emparejar los que estaban fuera de la vista). */
  orden: readonly EntradaFirma[];
  /** Firma en texto del orden actual: si no cambió respecto al render previo, no se mide nada. */
  firma: string;
  /** Clave de corte (proyecto elegido, filtro, modo de orden, pliegues, ancho): si cambia, no se anima. */
  contexto: string;
  /** Falso en la primera carga, buscando, arrastrando o en capturas: ahí nunca se mide ni se anima. */
  activo: boolean;
  children: ReactNode;
  /** Sólo para tests: inyectar `prefers-reduced-motion`. */
  esReducido?: () => boolean;
};

type FocoChat =
  | { tipo: "lider"; id: string }
  | { tipo: "fila"; id: string }
  | { tipo: "wtog"; clave: string };

type Medida = {
  pos: Map<string, Pos>;
  nodos: Map<string, HTMLElement>;
  rango: { min: number; max: number } | null;
  bloqueAnt: number | null;
  antEl: HTMLElement | null;
  bloqueCal: number | null;
  calEl: HTMLElement | null;
  calCab: HTMLElement | null;
  fijCab: HTMLElement | null;
  grupos: Map<string, number>;
  nodosGrupos: Map<string, HTMLElement>;
  ventana: VentanaLista;
};

type Snapshot = {
  nodo: HTMLElement;
  medida: Medida;
  foco: FocoChat | null;
  antesOrden: readonly EntradaFirma[];
};

type Activa = {
  anim: Animation;
  el: HTMLElement;
  limpiar: () => void;
};

const SIN_ACTIVOS: ReadonlySet<HTMLElement> = new Set();

function claveDeElemento(li: HTMLElement): string | null {
  const fila = li.dataset?.fila;
  if (fila) return `s:${fila}`;
  const lider = li.querySelector<HTMLElement>("[data-lider]")?.dataset?.lider;
  return lider ? `l:${lider}` : null;
}

function capturarFoco(lista: HTMLElement): FocoChat | null {
  const el = typeof document !== "undefined" ? document.activeElement : null;
  if (!el || typeof HTMLElement === "undefined" || !(el instanceof HTMLElement) || !lista.contains(el)) return null;
  const lid = el.dataset.lider;
  if (lid) return { tipo: "lider", id: lid };
  if (el.classList.contains("wbtn")) {
    const fila = el.closest<HTMLElement>("[data-fila]")?.dataset.fila;
    if (fila) return { tipo: "fila", id: fila };
  }
  if (el.classList.contains("cal-wtog")) {
    const item = el.closest<HTMLElement>(".cal-isla, .lp-fila");
    const clave = item ? claveDeElemento(item) : null;
    if (clave) return { tipo: "wtog", clave };
  }
  return null;
}

function restaurarFoco(lista: HTMLElement, foco: FocoChat | null) {
  if (!foco || typeof document === "undefined") return;
  const actual = document.activeElement;
  if (actual && typeof HTMLElement !== "undefined" && actual instanceof HTMLElement && lista.contains(actual)) return;
  // Si el foco pasó a otro control real (la caja de texto, un modal), no lo robamos.
  if (actual && actual !== document.body && actual !== document.documentElement) return;
  const esc = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape : (s: string) => s.replace(/["\\]/g, "\\$&");
  let destino: HTMLElement | null = null;
  if (foco.tipo === "lider") destino = lista.querySelector<HTMLElement>(`[data-lider="${esc(foco.id)}"]`);
  else if (foco.tipo === "fila") destino = lista.querySelector<HTMLElement>(`[data-fila="${esc(foco.id)}"] .wbtn`);
  else {
    for (const item of lista.querySelectorAll<HTMLElement>(".cal-isla, .lp-fila")) {
      if (claveDeElemento(item) === foco.clave) {
        destino = item.querySelector<HTMLElement>(".cal-wtog");
        break;
      }
    }
  }
  destino?.focus({ preventScroll: true });
}

/**
 * Mide sólo los chats cercanos a lo visible en `.lista` (búsqueda binaria sobre los quietos en listas largas + parada al pasar el borde
 * inferior), más los que venían animándose (para seguir desde donde se ven sin saltar). Todo en coordenadas del contenido que scrollea.
 */
function medirLista(lista: HTMLElement, orden: readonly EntradaFirma[], activos: ReadonlySet<HTMLElement>): Medida {
  const caja = lista.getBoundingClientRect();
  const scrollTop = lista.scrollTop;
  const alto = lista.clientHeight;
  const ventana: VentanaLista = { arriba: scrollTop, alto };
  const margen = margenVista(alto);
  const minY = scrollTop - margen;
  const maxY = scrollTop + alto + margen;
  const toY = (top: number) => top - caja.top + scrollTop;

  const pos = new Map<string, Pos>();
  const nodos = new Map<string, HTMLElement>();
  const indiceDeClave = new Map<string, number>();
  for (let i = 0; i < orden.length; i++) indiceDeClave.set(orden[i].clave, i);
  let minIdx = Infinity;
  let maxIdx = -1;

  const anotar = (el: HTMLElement, bloque: BloqueChat, r: DOMRect, enTramo: boolean) => {
    const clave = claveDeElemento(el);
    if (!clave) return;
    pos.set(clave, { y: toY(r.top), h: r.height, bloque });
    nodos.set(clave, el);
    if (enTramo) {
      const idx = indiceDeClave.get(clave);
      if (idx !== undefined) {
        if (idx < minIdx) minIdx = idx;
        if (idx > maxIdx) maxIdx = idx;
      }
    }
  };

  const medirTramo = (lis: readonly HTMLElement[], bloque: BloqueChat) => {
    if (!lis.length) return;
    // Los que no tienen animación propia están en orden estricto de arriba hacia abajo: sirve búsqueda binaria y cortar apenas pasamos maxY.
    const quietos = activos.size === 0 ? lis : lis.filter((el) => !activos.has(el));
    let inicio = 0;
    if (quietos.length > 24) {
      let lo = 0;
      let hi = quietos.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        const r = quietos[mid].getBoundingClientRect();
        if (toY(r.bottom) < minY) lo = mid + 1;
        else hi = mid;
      }
      inicio = lo;
    }
    for (let i = inicio; i < quietos.length; i++) {
      const el = quietos[i];
      const r = el.getBoundingClientRect();
      const y = toY(r.top);
      if (y > maxY) break;
      if (y + r.height >= minY) anotar(el, bloque, r, true);
    }
    if (activos.size > 0) {
      for (const el of lis) {
        if (!activos.has(el)) continue;
        anotar(el, bloque, el.getBoundingClientRect(), false);
      }
    }
  };

  const fijEl = lista.querySelector<HTMLElement>(".fijados");
  const fijCab = fijEl?.querySelector<HTMLElement>(".cal-cab") ?? null;
  if (fijEl) medirTramo([...fijEl.querySelectorAll<HTMLElement>(".fj-fila")], "fij");

  const calEl = lista.querySelector<HTMLElement>(".calientes");
  const bloqueCal = calEl ? toY(calEl.getBoundingClientRect().top) : null;
  const calCab = calEl?.querySelector<HTMLElement>(".cal-cab") ?? null;
  if (calEl) medirTramo([...calEl.querySelectorAll<HTMLElement>(".cal-isla, .cal-suelta, .lp-fila")], "cal");

  const antEl = lista.querySelector<HTMLElement>(".lista-plana");
  const bloqueAnt = antEl ? toY(antEl.getBoundingClientRect().top) : null;
  const grupos = new Map<string, number>();
  const nodosGrupos = new Map<string, HTMLElement>();
  if (antEl) {
    medirTramo([...antEl.querySelectorAll<HTMLElement>(".lp-fila")], "ant");
    const grps = antEl.querySelectorAll<HTMLElement>(".gl-proy");
    if (grps.length > 0) {
      for (const g of grps) {
        const slug = g.dataset?.proyecto;
        const h = g.querySelector<HTMLElement>(".gl-cab-fila");
        if (!slug || !h) continue;
        const r = h.getBoundingClientRect();
        const y = toY(r.top);
        if (y > maxY) break;
        if (y + r.height >= minY) {
          const clave = `g:${slug}`;
          grupos.set(clave, y);
          nodosGrupos.set(clave, h);
        }
      }
    }
  }

  return {
    pos,
    nodos,
    rango: maxIdx >= minIdx ? { min: minIdx, max: maxIdx } : null,
    bloqueAnt,
    antEl,
    bloqueCal,
    calEl,
    calCab,
    fijCab,
    grupos,
    nodosGrupos,
    ventana,
  };
}

export class DeslizarChats extends Component<PropsDeslizarChats> {
  private activas: Activa[] = [];
  private nodosActivos = new Set<HTMLElement>();

  override getSnapshotBeforeUpdate(prevProps: PropsDeslizarChats): Snapshot | null {
    // Sin cambio de firma no se toca el DOM: la barra se redibuja seguido y no puede costar layout.
    if (prevProps.firma === this.props.firma) return null;
    if (!prevProps.activo || !this.props.activo) return null;
    if (prevProps.contexto !== this.props.contexto) return null;
    if (!prevProps.firma || !this.props.firma) return null;
    const lista = this.props.lista.current;
    if (!lista || lista.clientHeight <= 0) return null;
    return {
      nodo: lista,
      medida: medirLista(lista, prevProps.orden, this.nodosActivos),
      foco: capturarFoco(lista),
      antesOrden: prevProps.orden,
    };
  }

  override componentDidUpdate(prevProps: PropsDeslizarChats, _prevState: unknown, snap: Snapshot | null) {
    if (!snap) {
      if (!this.props.activo || prevProps.contexto !== this.props.contexto) this.cancelar();
      return;
    }
    const lista = this.props.lista.current;
    this.cancelar();
    if (!lista || lista !== snap.nodo || lista.clientHeight <= 0) return;

    restaurarFoco(lista, snap.foco);

    const despues = medirLista(lista, this.props.orden, SIN_ACTIVOS);
    const reducir = this.props.esReducido ? this.props.esReducido() : reducido();
    const plan = planificarDeslizar({
      antesOrden: snap.antesOrden,
      despuesOrden: this.props.orden,
      antesPos: snap.medida.pos,
      despuesPos: despues.pos,
      rangoMedidoAntes: snap.medida.rango,
      bloqueAnteriores: { antes: snap.medida.bloqueAnt, despues: despues.bloqueAnt },
      bloqueCalientes: { antes: snap.medida.bloqueCal, despues: despues.bloqueCal },
      gruposAntes: snap.medida.grupos,
      gruposDespues: despues.grupos,
      ventana: despues.ventana,
      reducir,
    });

    if (plan.apareceCalientes && despues.calCab) {
      this.animar(despues.calCab, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.fundido, easing: "ease-out" }, 0, false);
    }

    if (plan.apareceFijados && despues.fijCab) {
      this.animar(despues.fijCab, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.fundido, easing: "ease-out" }, 0, false);
    }

    if (plan.dyBloqueCalientes !== 0 && despues.calEl) {
      this.animar(despues.calEl, [{ transform: `translateY(${plan.dyBloqueCalientes}px)` }, { transform: "none" }], { duration: DUR.entra, easing: CURVA_SUAVE }, 0, false);
    }

    if (plan.dyBloqueAnteriores !== 0 && despues.antEl) {
      this.animar(
        despues.antEl,
        [{ transform: `translateY(${plan.dyBloqueAnteriores}px)` }, { transform: "none" }],
        { duration: DUR.entra, easing: CURVA_SUAVE },
        plan.elevarBloqueAnteriores ? 1 : 0,
        plan.elevarBloqueAnteriores,
      );
    }

    for (const paso of plan.chats) {
      const el = despues.nodos.get(paso.clave);
      if (!el) continue;
      if (paso.dy === 0 && paso.fundir) {
        const entraCorriendo = !reducir && el.hasAttribute("data-en-marcha");
        const frames = entraCorriendo
          ? [{ transform: `translateY(${DESPLAZA.lista}px)`, opacity: 0 }, { transform: "none", opacity: 1 }]
          : [{ opacity: 0 }, { opacity: 1 }];
        this.animar(el, frames, { duration: entraCorriendo ? DUR.entra : DUR.fundido, easing: CURVA_SUAVE }, paso.capa, false);
      } else if (paso.dy !== 0) {
        const frames: Keyframe[] = paso.fundir
          ? [{ transform: `translateY(${paso.dy}px)`, opacity: 0 }, { transform: "none", opacity: 1 }]
          : [{ transform: `translateY(${paso.dy}px)` }, { transform: "none" }];
        this.animar(el, frames, { duration: DUR.entra, easing: CURVA_SUAVE }, paso.capa, false);
      }
    }

    for (const g of plan.grupos) {
      const el = despues.nodosGrupos.get(g.clave);
      if (!el) continue;
      this.animar(el, [{ transform: `translateY(${g.dy}px)` }, { transform: "none" }], { duration: DUR.entra, easing: CURVA_SUAVE }, 0, false);
    }
  }

  override componentWillUnmount() {
    this.cancelar();
  }

  private animar(el: HTMLElement, frames: Keyframe[], opts: KeyframeAnimationOptions, capa: 0 | 1 | 2, conPosition: boolean) {
    if (typeof el.animate !== "function") return;
    const zPrev = capa > 0 ? el.style.zIndex : null;
    const posPrev = conPosition ? el.style.position : null;
    if (capa > 0) {
      el.style.zIndex = String(capa);
      el.setAttribute?.("data-viaja", "");
    }
    if (conPosition) el.style.position = "relative";

    let anim: Animation;
    try {
      anim = el.animate(frames, opts);
    } catch {
      try {
        anim = el.animate(frames, { duration: opts.duration, easing: "ease-out" });
      } catch {
        if (zPrev !== null) el.style.zIndex = zPrev;
        if (posPrev !== null) el.style.position = posPrev;
        if (capa > 0) el.removeAttribute?.("data-viaja");
        return;
      }
    }

    let limpio = false;
    const limpiar = () => {
      if (limpio) return;
      limpio = true;
      if (capa > 0) el.removeAttribute?.("data-viaja");
      if (zPrev !== null) el.style.zIndex = zPrev;
      if (posPrev !== null) el.style.position = posPrev;
      const idx = this.activas.findIndex((a) => a.anim === anim);
      if (idx >= 0) this.activas.splice(idx, 1);
      if (!this.activas.some((a) => a.el === el)) this.nodosActivos.delete(el);
    };
    const registro: Activa = { anim, el, limpiar };
    this.activas.push(registro);
    this.nodosActivos.add(el);
    if (typeof anim.addEventListener === "function") {
      anim.addEventListener("finish", limpiar, { once: true });
      anim.addEventListener("cancel", limpiar, { once: true });
    } else {
      anim.onfinish = limpiar;
      anim.oncancel = limpiar;
    }
  }

  private cancelar() {
    if (!this.activas.length) return;
    const pendientes = this.activas.splice(0);
    this.nodosActivos.clear();
    for (const a of pendientes) {
      a.limpiar();
      try {
        a.anim.cancel();
      } catch {
        // El nodo pudo haberse desmontado.
      }
    }
  }

  override render() {
    return this.props.children;
  }
}
