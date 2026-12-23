// El movimiento del visor de fotos: la tira de tres (anterior, actual, siguiente), el zoom, el arrastre con impulso, tirar para cerrar y
// la rueda. Mientras algo se mueve se escribe `transform` directo: React no redibuja por cuadro. Las cuentas puras, en visor-zoom.ts.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import {
  banda,
  encuadre,
  escalaAjuste,
  escalaConGoma,
  escalaGrande,
  esMismaEscala,
  girar,
  limitarPan,
  limites,
  medidaGirada,
  pasoDeDedo,
  porcentajeZoom,
  zoomHaciaPunto,
  ZOOM_MAX,
  PASO_RUEDA,
  type Encuadre,
  type Giro,
  type Punto,
  type Tamano,
} from "./visor-zoom";

/** El hueco entre una foto y la de al lado, mientras se pasa. */
export const SEPARACION = 24;

/** Cómo se ve una foto: escala, corrimiento del centro, ángulo (suma vueltas), y la medida y el área para las que se armó. */
type Vista = { s: number; x: number; y: number; a: number; giro: Giro; base: number; casa: Encuadre; firma: string };

export type ResumenVista = { usable: boolean; ajustada: boolean; cien: boolean; movible: boolean };

export type Opciones = {
  claves: readonly string[];
  actual: string;
  medida: (clave: string) => Tamano | null;
  area: Tamano;
  anchoEscena: number;
  /** Pasar a la de al lado; `null`, no hay. */
  anterior: (() => void) | null;
  siguiente: (() => void) | null;
  quieto: boolean;
  cerrar: () => void;
  tocar: () => void;
  textoPct: (n: number) => string;
  textoZoom: (n: number) => string;
};

export type Refs = {
  raiz: RefObject<HTMLDivElement | null>;
  escena: RefObject<HTMLDivElement | null>;
  tira: RefObject<HTMLDivElement | null>;
  areaEl: RefObject<HTMLDivElement | null>;
  pct: RefObject<HTMLSpanElement | null>;
};

/** Un resorte sin rebote hacia `a`, arrancando con la velocidad `v` (unidades por segundo). Devuelve cómo pararlo. */
function resorte(de: readonly number[], a: readonly number[], v: readonly number[], paso: (x: number[]) => void, fin: () => void): () => void {
  // Con envión, la rigidez se ablanda lo necesario para que la foto siga a la velocidad del dedo en vez de acelerar al soltarla.
  const haciaAlla = de[0] !== a[0] && Math.sign(v[0]) === Math.sign(a[0] - de[0]);
  const W = haciaAlla ? Math.max(13, Math.min(22, (2 * Math.abs(v[0])) / Math.abs(a[0] - de[0]))) : 22;
  let id = 0;
  let t0 = 0;
  const d0 = de.map((x, k) => x - a[k]);
  const cuadro = (t: number) => {
    t0 ||= t - 8;
    const s = (t - t0) / 1000;
    const e = Math.exp(-W * s);
    let vivo = false;
    const x = d0.map((d, k) => {
      let q = (d + (v[k] + W * d) * s) * e;
      // Sin pasarse del destino: una foto que rebota muestra el hueco de al lado.
      if (d && Math.sign(q) !== Math.sign(d)) q = 0;
      if (Math.abs(q) > (Math.abs(d) > 4 ? 0.5 : 0.002)) vivo = true;
      return a[k] + q;
    });
    if (vivo) {
      paso(x);
      id = requestAnimationFrame(cuadro);
    } else {
      paso([...a]);
      fin();
    }
  };
  id = requestAnimationFrame(cuadro);
  return () => cancelAnimationFrame(id);
}

/** Lo que el dedo sigue corriendo al soltar (px/ms), frenando de a poco, hasta el tope de cada eje. */
function impulso(de: Punto, v: Punto, max: Punto, paso: (p: Punto) => void, fin: () => void): () => void {
  let id = 0;
  let antes = 0;
  const p = { ...de };
  const u = { ...v };
  const cuadro = (t: number) => {
    const dt = antes ? Math.min(40, t - antes) : 16;
    antes = t;
    const k = Math.exp(-dt / 325);
    for (const e of ["x", "y"] as const) {
      p[e] += u[e] * dt;
      u[e] *= k;
      if (Math.abs(p[e]) > max[e]) {
        p[e] = Math.sign(p[e]) * max[e];
        u[e] = 0;
      }
    }
    paso(p);
    if (Math.hypot(u.x, u.y) > 0.02) id = requestAnimationFrame(cuadro);
    else fin();
  };
  id = requestAnimationFrame(cuadro);
  return () => cancelAnimationFrame(id);
}

export function useMovimiento(refs: Refs, imagenes: RefObject<Map<string, HTMLImageElement>>, opciones: Opciones) {
  const o = useRef(opciones);
  o.current = opciones;
  const vistas = useRef(new Map<string, Vista>());
  /* Lo que se está moviendo ahora: la tira (`tx`), y la foto que se tira para cerrar (`dy`). */
  const m = useRef({ tx: 0, dy: 0, tira: null as null | (() => void), foto: null as null | (() => void), baja: null as null | (() => void), gesto: false, velocidad: 0, previa: opciones.actual });
  const [resumen, setResumen] = useState<ResumenVista>({ usable: false, ajustada: true, cien: false, movible: false });

  // Sólo con la foto puesta: una vista guardada de una que se soltó de la caché no sirve hasta que vuelve a llegar.
  const actual = () => (o.current.medida(o.current.actual) ? vistas.current.get(o.current.actual) : undefined);
  const medidaDe = (clave: string, v: Vista) => medidaGirada(o.current.medida(clave)!, v.giro);
  const ajusteDe = (clave: string, v: Vista) => {
    const g = medidaDe(clave, v);
    return escalaAjuste(g.ancho, g.alto, o.current.area.ancho, o.current.area.alto);
  };
  const paso = () => o.current.anchoEscena + SEPARACION;

  const deCasa = (nat: Tamano, giro: Giro, a: number): Vista => {
    const area = o.current.area;
    const casa = encuadre(medidaGirada(nat, giro), area);
    return { s: casa.escala, x: casa.pan.x, y: casa.pan.y, a, giro, base: casa.escala, casa, firma: `${nat.ancho}x${nat.alto}|${area.ancho}x${area.alto}` };
  };

  const preparar = (clave: string): Vista | null => {
    const nat = o.current.medida(clave);
    const area = o.current.area;
    if (!nat || !area.ancho) return null;
    const v = vistas.current.get(clave);
    if (v && v.firma === `${nat.ancho}x${nat.alto}|${area.ancho}x${area.alto}`) return v;
    const nueva = deCasa(nat, v?.giro ?? 0, v?.a ?? 0);
    // Cambió el área (se giró el celular): lo agrandado a mano se conserva.
    if (v && !esMismaEscala(v.s, v.casa.escala)) {
      nueva.s = v.s;
      Object.assign(nueva, limitarPan(v, medidaGirada(nat, v.giro).ancho, medidaGirada(nat, v.giro).alto, v.s, area.ancho, area.alto));
    }
    vistas.current.set(clave, nueva);
    return nueva;
  };

  /** El zoom en número, la posición en lo que sobra y el cursor: lo de la foto que se mira. */
  const pintarDatos = (v: Vista) => {
    const { escena, pct } = refs;
    const e = escena.current;
    if (!e) return;
    const img = medidaDe(o.current.actual, v);
    const area = o.current.area;
    const max = limites(img, v.s, area);
    const n = porcentajeZoom(v.s);
    if (pct.current && pct.current.textContent !== o.current.textoPct(n)) {
      pct.current.textContent = o.current.textoPct(n);
      pct.current.setAttribute("aria-label", o.current.textoZoom(n));
    }
    e.toggleAttribute("data-movible", max.x > 0.5 || max.y > 0.5);
    for (const [eje, lado] of [["x", "ancho"], ["y", "alto"]] as const) {
      const hay = max[eje] > 1;
      e.toggleAttribute(`data-sobra-${eje}`, hay);
      if (!hay) continue;
      const largo = img[lado] * v.s;
      e.style.setProperty(`--vi-ver-${eje}`, `${area[lado] / largo}`);
      e.style.setProperty(`--vi-desde-${eje}`, `${Math.min(1, Math.max(0, (max[eje] - v[eje]) / largo))}`);
    }
    // «Sigue»: sólo en las largas, y mientras quede por ver.
    const sigue = v.casa.modo === "alta" ? v.y > -max.y + 24 : v.casa.modo === "ancha" ? v.x > -max.x + 24 : false;
    e.dataset.sigue = sigue ? v.casa.modo : "";
  };

  const pintar = (clave: string) => {
    const img = imagenes.current.get(clave);
    const v = preparar(clave);
    if (!img || !v) return;
    const nat = o.current.medida(clave)!;
    const mira = clave === o.current.actual;
    const dy = mira ? m.current.dy : 0;
    const achica = 1 - Math.min(1, Math.max(0, dy) / 600) * 0.3;
    img.style.width = `${nat.ancho * v.base}px`;
    img.style.height = `${nat.alto * v.base}px`;
    img.style.transform = `translate(-50%, -50%) translate(${v.x}px, ${v.y + dy}px) rotate(${v.a}deg) scale(${(v.s / v.base) * achica})`;
    img.dataset.lista = "";
    if (mira) pintarDatos(v);
  };
  const pintarActual = () => pintar(o.current.actual);

  const pintarTira = () => {
    const t = refs.tira.current;
    if (t) t.style.transform = m.current.tx ? `translate3d(${m.current.tx}px, 0, 0)` : "";
  };
  const pintarBaja = () => {
    refs.raiz.current?.style.setProperty("--vi-baja", `${Math.min(1, Math.max(0, m.current.dy) / 320)}`);
    pintarActual();
  };

  const resumir = () => {
    const v = actual();
    const nuevo: ResumenVista = v
      ? (() => {
          const max = limites(medidaDe(o.current.actual, v), v.s, o.current.area);
          return { usable: true, ajustada: esMismaEscala(v.s, ajusteDe(o.current.actual, v)), cien: esMismaEscala(v.s, 1), movible: max.x > 0.5 || max.y > 0.5 };
        })()
      : { usable: false, ajustada: true, cien: false, movible: false };
    setResumen((r) => (r.usable === nuevo.usable && r.ajustada === nuevo.ajustada && r.cien === nuevo.cien && r.movible === nuevo.movible ? r : nuevo));
  };

  /** Marca que algo se mueve (ahí las capas van a la GPU); quieto, se vuelven a dibujar nítidas. */
  const moviendo = (si: boolean) => refs.raiz.current?.toggleAttribute("data-moviendo", si);
  const asentar = () => {
    const x = m.current;
    if (x.gesto || x.tira || x.foto || x.baja) return;
    moviendo(false);
    // Las que quedaron al costado vuelven a como abren (ya no se ven).
    for (const [clave, v] of vistas.current) {
      if (clave === o.current.actual || !o.current.medida(clave)) continue;
      if (v.s !== v.casa.escala || v.x !== v.casa.pan.x || v.y !== v.casa.pan.y || v.giro) {
        vistas.current.set(clave, deCasa(o.current.medida(clave)!, 0, 0));
        pintar(clave);
      }
    }
    resumir();
  };

  const parar = () => {
    const x = m.current;
    x.tira?.();
    x.foto?.();
    x.baja?.();
    x.tira = x.foto = x.baja = null;
  };

  const tiraACero = (v = 0) => {
    const x = m.current;
    x.tira?.();
    x.tira = null;
    if (o.current.quieto || !x.tx) {
      x.tx = 0;
      pintarTira();
      return asentar();
    }
    moviendo(true);
    x.tira = resorte([x.tx], [0], [v * 1000], ([t]) => ((x.tx = t), pintarTira()), () => ((x.tira = null), asentar()));
  };

  /** Lleva la foto a `hasta` (escala y corrimiento, y el ángulo), acompañado. */
  const irVista = (hasta: { s: number; x: number; y: number; a?: number }, suave = true) => {
    const v = actual();
    if (!v) return;
    const x = m.current;
    x.foto?.();
    x.foto = null;
    const fin = { a: v.a, ...hasta };
    if (!suave || o.current.quieto) {
      Object.assign(v, fin);
      pintarActual();
      return asentar();
    }
    moviendo(true);
    // Un solo avance para todo: así el punto que se agranda no se mueve.
    const de = { s: v.s, x: v.x, y: v.y, a: v.a };
    x.foto = resorte([0], [1], [0], ([p]) => {
      for (const k of ["s", "x", "y", "a"] as const) v[k] = de[k] + (fin[k] - de[k]) * p;
      pintarActual();
    }, () => ((x.foto = null), asentar()));
  };

  const focoDe = (cx: number, cy: number): Punto | null => {
    const r = refs.areaEl.current?.getBoundingClientRect();
    return r ? { x: cx - (r.left + r.width / 2), y: cy - (r.top + r.height / 2) } : null;
  };

  const zoomA = (objetivo: number, foco: Punto | null = null, suave = true) => {
    const v = actual();
    if (!v) return;
    const r = zoomHaciaPunto({ escala: v.s, pan: v }, objetivo, medidaDe(o.current.actual, v), o.current.area, ajusteDe(o.current.actual, v), foco);
    irVista({ s: r.escala, ...r.pan }, suave);
  };
  const ajustar = () => {
    const v = actual();
    if (v) irVista({ s: ajusteDe(o.current.actual, v), x: 0, y: 0 });
  };
  /** Doble toque o doble clic: desde como abre, grande en ese punto; desde cualquier otra, vuelve a como abre. */
  const alternar = (cx: number, cy: number, dedo: boolean) => {
    const v = actual();
    if (!v) return;
    const img = medidaDe(o.current.actual, v);
    const foco = focoDe(cx, cy);
    if (esMismaEscala(v.s, v.casa.escala)) return zoomA(escalaGrande(img, o.current.area, v.casa.escala, dedo), foco);
    // Desde «Ajustar» de una larga se vuelve a su ancho, en el punto tocado.
    if (v.s < v.casa.escala) return zoomA(v.casa.escala, foco);
    irVista({ s: v.casa.escala, ...v.casa.pan });
  };
  const girarVista = (sentido: 1 | -1) => {
    const v = actual();
    if (!v) return;
    const nat = o.current.medida(o.current.actual)!;
    const giro = girar(v.giro, sentido);
    const nueva = deCasa(nat, giro, v.a);
    v.giro = giro;
    v.casa = nueva.casa;
    irVista({ s: nueva.s, x: nueva.x, y: nueva.y, a: v.a + 90 * sentido });
  };
  /** Correr (flechas, rueda): devuelve `false` si no hay nada que correr. */
  const mover = (dx: number, dy: number, suave = false): boolean => {
    const v = actual();
    if (!v) return false;
    const img = medidaDe(o.current.actual, v);
    const max = limites(img, v.s, o.current.area);
    if (max.x <= 0.5 && max.y <= 0.5) return false;
    const p = limitarPan({ x: v.x + dx, y: v.y + dy }, img.ancho, img.alto, v.s, o.current.area.ancho, o.current.area.alto);
    irVista({ s: v.s, ...p }, suave);
    return true;
  };

  // Al cambiar de foto, la tira se corre un lugar para que nada se mueva de golpe, y desde ahí termina el recorrido.
  useLayoutEffect(() => {
    const x = m.current;
    const { claves, actual: ahora } = o.current;
    if (x.previa !== ahora) {
      const d = claves.indexOf(ahora) - claves.indexOf(x.previa);
      const habia = claves.includes(x.previa);
      x.previa = ahora;
      x.foto?.();
      x.baja?.();
      x.foto = x.baja = null;
      x.dy = 0;
      if (habia && Math.abs(d) === 1 && !o.current.quieto) {
        x.tx = Math.max(-2 * paso(), Math.min(2 * paso(), x.tx + d * paso()));
        pintarTira();
        tiraACero(x.velocidad);
      } else {
        x.tx = 0;
        pintarTira();
        asentar();
      }
      x.velocidad = 0;
    }
    for (const clave of imagenes.current.keys()) pintar(clave);
    resumir();
  });

  useEffect(() => () => parar(), []);

  // --- Dedos y mouse ------------------------------------------------------------------------------------------------------
  useEffect(() => {
    const e = refs.escena.current;
    if (!e) return;
    type Dedo = { x: number; y: number };
    const dedos = new Map<number, Dedo>();
    type Modo = null | "tira" | "mover" | "cerrar" | "pellizco" | "nada";
    let modo: Modo = null;
    let eje: "x" | "y" = "x";
    let movio = false;
    let recorrido = 0;
    const capturar = () => {
      for (const id of dedos.keys()) {
        try {
          e.setPointerCapture(id);
        } catch {}
      }
    };
    let tipo = "mouse";
    let ini = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, dist: 1, centro: { x: 0, y: 0 }, foco: { x: 0, y: 0 }, base: { escala: 1, pan: { x: 0, y: 0 } } };
    let muestras: { t: number; x: number; y: number }[] = [];
    let atajado = false;
    let conBorde = { izq: false, der: false };
    let toque: { t: number; x: number; y: number } | null = null;
    let espera = 0;
    let enFoto = false;

    const dos = () => {
      const [a, b] = [...dedos.values()];
      return { centro: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    };
    const desde = (p: Dedo, t: number) => {
      const v = actual();
      ini = { ...ini, x: p.x, y: p.y, vx: v?.x ?? 0, vy: v?.y ?? 0, tx: m.current.tx };
      muestras = [{ t, x: p.x, y: p.y }];
    };
    const velocidad = (t: number): Punto => {
      const ultima = muestras[muestras.length - 1];
      // Quieto antes de soltar: sin envión.
      if (!ultima || t - ultima.t > 80) return { x: 0, y: 0 };
      const primera = muestras.find((q) => ultima.t - q.t <= 100)!;
      const dt = ultima.t - primera.t;
      return dt > 0 ? { x: (ultima.x - primera.x) / dt, y: (ultima.y - primera.y) / dt } : { x: 0, y: 0 };
    };
    const empezarPellizco = () => {
      const v = actual();
      clearTimeout(espera);
      toque = null;
      if (!v) return void (modo = "nada");
      modo = "pellizco";
      capturar();
      m.current.dy = 0;
      pintarBaja();
      tiraACero();
      const g = dos();
      ini = { ...ini, centro: g.centro, dist: g.dist, foco: focoDe(g.centro.x, g.centro.y) ?? { x: 0, y: 0 }, base: { escala: v.s, pan: { x: v.x, y: v.y } } };
    };

    const baja = (ev: PointerEvent) => {
      if (ev.button !== 0 || (ev.target as Element).closest("button, a, .visor-img-zoom")) return;
      tipo = ev.pointerType;
      // Sin esto el mouse arrastra la imagen del navegador o selecciona texto.
      ev.preventDefault();
      dedos.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      m.current.gesto = true;
      if (dedos.size === 1) {
        // Agarrar a mitad de camino: se para donde está.
        atajado = !!(m.current.tira || m.current.baja);
        movio = false;
        recorrido = 0;
        parar();
        moviendo(true);
        modo = null;
        enFoto = !!(ev.target as Element).closest("img");
        desde({ x: ev.clientX, y: ev.clientY }, ev.timeStamp);
        if (m.current.tx) modo = "tira";
      } else if (dedos.size === 2) empezarPellizco();
    };

    const mueve = (ev: PointerEvent) => {
      const d = dedos.get(ev.pointerId);
      if (!d) return;
      d.x = ev.clientX;
      d.y = ev.clientY;
      const x = m.current;
      const v = actual();
      const area = o.current.area;
      if (modo === "pellizco") {
        if (dedos.size < 2 || !v) return;
        const g = dos();
        const min = ajusteDe(o.current.actual, v);
        const s = escalaConGoma(ini.base.escala * (g.dist / ini.dist), min, Math.max(ZOOM_MAX, v.casa.escala));
        // Libre mientras los dedos están (lo que había entre ellos los sigue): los topes se acomodan al soltar.
        const k = s / ini.base.escala;
        v.s = s;
        v.x = ini.foco.x - (ini.foco.x - ini.base.pan.x) * k + g.centro.x - ini.centro.x;
        v.y = ini.foco.y - (ini.foco.y - ini.base.pan.y) * k + g.centro.y - ini.centro.y;
        pintarActual();
        return;
      }
      muestras.push({ t: ev.timeStamp, x: d.x, y: d.y });
      if (muestras.length > 20) muestras.shift();
      const dx = d.x - ini.x;
      const dy = d.y - ini.y;
      const max = v ? limites(medidaDe(o.current.actual, v), v.s, area) : { x: 0, y: 0 };
      const hayVarias = !!(o.current.anterior || o.current.siguiente);
      if (modo === null) {
        const umbral = tipo === "mouse" ? 4 : 8;
        const lejos = Math.hypot(dx, dy);
        if (lejos < umbral) return;
        clearTimeout(espera);
        const horizontal = Math.abs(dx) > Math.abs(dy);
        eje = horizontal ? "x" : "y";
        movio = true;
        capturar();
        x.foto?.();
        x.foto = null;
        if (tipo === "mouse") modo = max.x > 0.5 || max.y > 0.5 ? "mover" : "nada";
        else if (horizontal && max.x <= 0.5) modo = hayVarias ? "tira" : "nada";
        else if (!horizontal && max.x <= 0.5 && max.y <= 0.5) modo = dy > 0 ? "cerrar" : "nada";
        else modo = v ? "mover" : "nada";
        // Se descuenta sólo lo que hizo falta para decidir: desde acá la foto va pegada al dedo, sin salto.
        desde({ x: ini.x + (dx * umbral) / lejos, y: ini.y + (dy * umbral) / lejos }, ev.timeStamp);
        muestras = [{ t: ev.timeStamp, x: d.x, y: d.y }];
        conBorde = { izq: ini.vx >= max.x - 1, der: ini.vx <= -max.x + 1 };
        if (modo === "mover") e.toggleAttribute("data-agarrada", true);
        // Sigue de largo: este mismo movimiento ya se ve.
        return mueve(ev);
      }
      recorrido = dx;
      /* La tira no se va más de un lugar (salvo que se la haya agarrado más lejos), y sin foto de ese lado apenas cede. */
      const enTira = (t: number) => {
        const hay = o.current.claves[o.current.claves.indexOf(o.current.actual) + (t < 0 ? 1 : -1)];
        const tope = Math.max(paso(), Math.abs(ini.tx));
        return hay ? Math.max(-tope, Math.min(tope, t)) : banda(t, o.current.anchoEscena * 0.5);
      };
      movio = true;
      if (modo === "tira") {
        x.tx = enTira(ini.tx + dx);
        pintarTira();
      } else if (modo === "cerrar") {
        x.dy = dy > 0 ? dy : banda(dy, 80);
        pintarBaja();
      } else if (modo === "mover" && v) {
        const crudo = ini.vx + dx;
        const dentro = Math.max(-max.x, Math.min(max.x, crudo));
        const sobra = crudo - dentro;
        // Contra el borde, seguir deslizando de costado pasa a la otra.
        if (tipo !== "mouse" && hayVarias && eje === "x") {
          v.x = dentro;
          x.tx = sobra ? enTira(sobra) : 0;
          pintarTira();
        } else v.x = dentro + (tipo === "mouse" ? 0 : banda(sobra, 90));
        const cy = ini.vy + dy;
        const dy1 = Math.max(-max.y, Math.min(max.y, cy));
        if (!x.tx) v.y = dy1 + (tipo === "mouse" ? 0 : banda(cy - dy1, 90));
        pintarActual();
      }
    };

    const sube = (ev: PointerEvent) => {
      if (!dedos.has(ev.pointerId)) return;
      const soltado = dedos.get(ev.pointerId)!;
      dedos.delete(ev.pointerId);
      const x = m.current;
      const v = actual();
      const area = o.current.area;
      const cancelado = ev.type === "pointercancel";
      if (modo === "pellizco") {
        if (v) {
          const min = ajusteDe(o.current.actual, v);
          const s = Math.max(min, Math.min(Math.max(ZOOM_MAX, v.casa.escala), v.s));
          const otro = [...dedos.values()][0] ?? soltado;
          const f = focoDe((otro.x + soltado.x) / 2, (otro.y + soltado.y) / 2) ?? { x: 0, y: 0 };
          const img = medidaDe(o.current.actual, v);
          const p = limitarPan({ x: f.x - (f.x - v.x) * (s / v.s), y: f.y - (f.y - v.y) * (s / v.s) }, img.ancho, img.alto, s, area.ancho, area.alto);
          irVista({ s, ...p });
        }
        modo = null;
        const queda = [...dedos.values()][0];
        if (queda) {
          // El que queda puede seguir corriendo la foto, desde donde está.
          desde(queda, ev.timeStamp);
          atajado = true;
          return;
        }
      }
      if (dedos.size) return;
      x.gesto = false;
      e.removeAttribute("data-agarrada");
      const vel = cancelado ? { x: 0, y: 0 } : velocidad(ev.timeStamp);
      const como = modo;
      modo = null;
      if (x.tx) {
        // Desde el medio de una agrandada, un tirón corre la foto pero no la pasa: hay que haber arrancado en el borde.
        const borde = como !== "mover" || (x.tx < 0 ? conBorde.der : conBorde.izq);
        let s = cancelado ? null : pasoDeDedo(x.tx, borde ? vel.x : 0, o.current.anchoEscena);
        // Agarrada en camino: sin moverla sigue a donde iba; otro tirón pasa a la que sigue, aunque la de antes no haya llegado.
        if (atajado && como === "tira") {
          const tiron = movio && Math.abs(vel.x) >= 0.35 && Math.abs(recorrido) > 24 && Math.sign(vel.x) === Math.sign(recorrido);
          if (tiron) s = recorrido < 0 ? 1 : -1;
          else if (!movio || Math.abs(x.tx) < paso() / 2) s = null;
        }
        const ir = s === 1 ? o.current.siguiente : s === -1 ? o.current.anterior : null;
        if (ir) {
          const antes = o.current.actual;
          x.velocidad = vel.x;
          // Si cambia, el efecto de arriba sigue el recorrido; si hay que traer las de más arriba, vuelve.
          ir();
          requestAnimationFrame(() => o.current.actual === antes && !x.gesto && tiraACero());
        } else tiraACero(vel.x);
        return;
      }
      if (como === "cerrar") {
        if (!cancelado && (x.dy > 110 || (vel.y > 0.5 && x.dy > 30))) {
          if (o.current.quieto) return o.current.cerrar();
          x.baja = resorte([x.dy], [window.innerHeight * 0.7], [vel.y * 1000], ([d]) => ((x.dy = d), pintarBaja()), () => (x.baja = null));
          o.current.cerrar();
          return;
        }
        x.baja = resorte([x.dy], [0], [0], ([d]) => ((x.dy = d), pintarBaja()), () => ((x.baja = null), asentar()));
        return;
      }
      if (como === "mover" && v) {
        const img = medidaDe(o.current.actual, v);
        const max = limites(img, v.s, area);
        const p = limitarPan(v, img.ancho, img.alto, v.s, area.ancho, area.alto);
        if (Math.abs(p.x - v.x) > 0.5 || Math.abs(p.y - v.y) > 0.5) return irVista({ s: v.s, ...p });
        if (tipo !== "mouse" && !o.current.quieto && Math.hypot(vel.x, vel.y) > 0.1) {
          moviendo(true);
          x.foto = impulso(v, vel, max, (q) => ((v.x = q.x), (v.y = q.y), pintarActual()), () => ((x.foto = null), asentar()));
          return;
        }
        return asentar();
      }
      if (como !== null || cancelado || atajado) return asentar();
      // Un toque: con el dedo, muestra o esconde la barra (dos seguidos agrandan); con el mouse, al lado de la foto cierra.
      asentar();
      if (tipo === "mouse") {
        if (!enFoto) o.current.cerrar();
        return;
      }
      const t = { t: ev.timeStamp, x: ev.clientX, y: ev.clientY };
      clearTimeout(espera);
      if (toque && t.t - toque.t < 300 && Math.hypot(t.x - toque.x, t.y - toque.y) < 44) {
        toque = null;
        alternar(t.x, t.y, true);
      } else {
        toque = t;
        espera = window.setTimeout(() => ((toque = null), o.current.tocar()), 280);
      }
    };

    const doble = (ev: MouseEvent) => {
      if (tipo === "mouse" && document.elementFromPoint(ev.clientX, ev.clientY)?.closest("img")) alternar(ev.clientX, ev.clientY, false);
    };
    /* La rueda, con un oyente propio: el de React es pasivo y Ctrl + rueda agrandaría la página entera en el navegador. */
    const rueda = (ev: WheelEvent) => {
      ev.preventDefault();
      const v = actual();
      if (!v) return;
      const unidad = ev.deltaMode === 1 ? 40 : 1;
      // El pellizco del trackpad llega como rueda con Ctrl, en pasos chiquitos: cada uno agranda lo que dice.
      if (ev.ctrlKey) {
        const factor = Math.abs(ev.deltaY) < 40 && !ev.deltaMode ? Math.exp(-ev.deltaY / 100) : ev.deltaY < 0 ? PASO_RUEDA : 1 / PASO_RUEDA;
        return zoomA(v.s * factor, focoDe(ev.clientX, ev.clientY), false);
      }
      let dx = ev.deltaX * unidad;
      let dy = ev.deltaY * unidad;
      const max = limites(medidaDe(o.current.actual, v), v.s, o.current.area);
      // Shift, o que sólo sobre de costado: la rueda de siempre corre en horizontal.
      if (ev.shiftKey || max.y <= 0.5) [dx, dy] = [dx || dy, dx ? dy : 0];
      mover(-dx, -dy);
    };

    // Dedo apretado: sale el menú, y al levantar no cuenta como un toque.
    const menu = () => {
      atajado = true;
      clearTimeout(espera);
    };
    e.addEventListener("contextmenu", menu);
    e.addEventListener("pointerdown", baja);
    e.addEventListener("pointermove", mueve);
    e.addEventListener("pointerup", sube);
    e.addEventListener("pointercancel", sube);
    e.addEventListener("dblclick", doble);
    e.addEventListener("wheel", rueda, { passive: false });
    return () => {
      clearTimeout(espera);
      e.removeEventListener("contextmenu", menu);
      e.removeEventListener("pointerdown", baja);
      e.removeEventListener("pointermove", mueve);
      e.removeEventListener("pointerup", sube);
      e.removeEventListener("pointercancel", sube);
      e.removeEventListener("dblclick", doble);
      e.removeEventListener("wheel", rueda);
    };
  }, []);

  return { resumen, zoomA, ajustar, girarVista, mover, pintar, escalaActual: () => actual()?.s ?? 1 };
}
