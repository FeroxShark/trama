// El chat mientras el modelo trabaja («el logo sale a trabajar»): el logo deja la caja de escribir, hace lo suyo en cada estado al
// lado de lo que está pasando y vuelve al terminar. Es la parte de arriba de la pieza de la caja (`.compo`, techo-caja.css), no un
// mensaje: crece para arriba al empezar, mide lo mismo en todos los estados y al terminar se pliega en un renglón («Terminó» y qué
// hizo), que se va cuando `datos` es null. Se pliega también tocando el título, y con el teclado del celular abierto.
// Se alimenta sólo de `Trabajando` (./trabajando-tipos.ts).
// Lo que se mueve es `transform` y `opacity`, con transiciones y animaciones que hace el navegador (nada por cuadro); el alto
// cambia sólo al aparecer, plegarse o tocar «Ver más». Sin foco se frenan las que no terminan (escena-trabaja.css, con
// `data-sin-foco` de src/barra/latido.ts) y con «reducir movimiento» cada estado aparece terminado y quieto. La lógica sin DOM
// está en ./logo-trabaja-logica.ts.
import { Fragment, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, ChevronDown, ChevronsRight, CircleHelp, Eye, Hand, Hourglass, Image, Lightbulb, Mic, Pencil, RefreshCw, Search, SquareTerminal, TriangleAlert, Users, X, type LucideIcon } from "lucide-react";
import { useAngosto } from "../angosto";
import { latir } from "../barra/latido";
import { logoDeModelo } from "../barra/marca-familia";
import { Reloj as RelojTiempo } from "../barra/piezas";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { aLaHora, pintorHace } from "../tiempo";
import { fabricanteDe } from "../ui/marca-modelo";
import { Logo } from "./Logos";
import { LogoCerebro, precargarCerebro, type EstadoCerebro } from "./cerebro/LogoCerebro";
import { LogoConsola, precargarConsola, type EstadoConsola } from "./cerebro/LogoConsola";
import { LogoPrensa, useDesde, type PrensaViva } from "./cerebro/LogoPrensa";
import type { Tam } from "./cerebro/figura";
import type { Empresa } from "./modelos";
import { ImagenLocal } from "./Imagenes";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { escenaDeWorker } from "./trabajando";
import { aPedir, claveAyudante, enOrden, hayEquipo, piezasEquipo, puedeVolar, vivoAun, VUELTA_MS } from "./equipo-logica";
import { modeloCorto } from "../barra/ficha";
import { useWorkerVivo } from "./useWorkerVivo";
import type { VistaWorkerVivo } from "../../electron/worker-vivo-tipos.ts";
import {
  alCambiar,
  alLlegar,
  alturas,
  avanzar,
  claveEscena,
  colaInicial,
  CON_TECLADO,
  corridaAlLeer,
  cuentas,
  curva,
  enPalabras,
  esTrabajando,
  falta,
  faseInicial,
  filasDe,
  hayMas,
  MINIMO_MS,
  mmss,
  olvidarAnterior,
  piezas,
  primerRenglon,
  puntaDe,
  puntosDeCurva,
  ondaDeRayo,
  pasoPalabra,
  RAYOS,
  recibir,
  renglonesQueEntran,
  ESPERA_ACHICAR_MS,
  hayQueMostrar,
  SALIDA_MS,
  separarNumero,
  TALLE,
  VUELO_IDA_MS,
  VUELO_VUELTA_MS,
  type Cuenta,
  type Fase,
  type Punto,
} from "./logo-trabaja-logica";
import { decir, SIN_NOVEDADES_MS } from "./actividad-logica";
import { centro, emergerDesdeLogo, envioPendiente, envioTomado, lugarDelPaso, miniaturaALaVista, traerImagen, volarPapel } from "./manos";
import { destinoDelMensaje, duracion, seGuardo } from "./manos-logica";
import { debeAnimarEntrada, debeEmpezarPlegada, quedaPlegada } from "./necesita-logica";
import { MODO } from "../modo";
import type { PreguntaEscena } from "./Preguntas";
import { escalaVoz, VOZ_TOPE, ESPERA_MS, reaccion, SIN_REACCION, type Reaccion, type Senales } from "./reacciones-logica";
import type { EstadoTrabajo, RenglonTrabajo, Trabajando, WorkerTrabajo } from "./trabajando-tipos";
import "./escena-trabaja.css";
import "./necesita.css";

const EMPRESA = { anthropic: "anthropic", openai: "openai", google: "google", agy: "agy", opencode: "opencode", grok: "grok", generico: "local" } as const;

/** La empresa que se pasa a Logo, LogoCerebro y LogoConsola: manda `logoDeModelo`, con respaldo de fabricante y prefijo. */
export function empresaDe(modelo: string | null | undefined): Empresa | "agy" {
  const logo = logoDeModelo(modelo);
  if (logo) return logo;
  const m = modelo?.trim().toLowerCase() ?? "";
  if (m.startsWith("ollama:")) return "ollama";
  if (m.startsWith("dsh:")) return "dsh";
  return EMPRESA[fabricanteDe(modelo)];
}

/** Sin recorridos: con «reducir movimiento» o con la ventana sin foco cada estado aparece terminado. */
const quieto = () => !document.hasFocus() || (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
/** Los px de 1rem (la letra elegida cambia el tamaño de todo). */
const rem = () => (typeof getComputedStyle === "function" && parseFloat(getComputedStyle(document.documentElement).fontSize)) || 16;
const conVar = (v: Record<string, string | number>) => v as CSSProperties;

/** Todo en px: `px` es 1 rem, `alto` lo que mide lo de abajo del título. */
type Medidas = { angosto: boolean; px: number; lh: number; tam: number; filas: number; alto: number };

/** El celular con el teclado abierto (la misma consulta que celular-chat.css): no hay lugar para la escena. */
const TECLADO = "(max-width: 35rem) and (max-height: 40rem)";
const teclado = typeof matchMedia === "function" ? matchMedia(TECLADO) : null;
export function useTeclado() {
  return useSyncExternalStore(
    (f) => {
      teclado?.addEventListener("change", f);
      return () => teclado?.removeEventListener("change", f);
    },
    () => teclado?.matches ?? false,
  );
}

const alCambiarVentana = (f: () => void) => {
  addEventListener("resize", f);
  return () => removeEventListener("resize", f);
};

/** Plegada o desplegada: se recuerda en este dispositivo, para todos los chats. */
const CLAVE_PLEGADA = "trama.escena-plegada";
function leerPlegada(): boolean {
  try {
    return localStorage.getItem(CLAVE_PLEGADA) === "si";
  } catch {
    return false;
  }
}
function guardarPlegada(si: boolean) {
  try {
    si ? localStorage.setItem(CLAVE_PLEGADA, "si") : localStorage.removeItem(CLAVE_PLEGADA);
  } catch {
    // Sin storage: vale mientras el chat está abierto.
  }
}

// ---------- el logo ----------

/**
 * Los gestos van en la fase del reloj del documento: así sus escalones de 80 ms caen en el mismo cuadro y varios logos a la vez
 * cuestan lo que uno (medido con tres ayudantes: de 19 a 15 recálculos de estilo por segundo). Lo frenado no se toca: ponerle hora
 * de arranque lo echaría a andar.
 */
export function enFase(anims: readonly Animation[]) {
  for (const a of anims) if ("animationName" in a && a.playState === "running" && a.effect?.getComputedTiming().iterations === Infinity) a.startTime = 0;
}
const alArrancar = (e: { target: EventTarget }) => enFase((e.target as Element).getAnimations?.() ?? []);
/** Al volver el foco, lo que estaba frenado retoma corrido del resto: se acomoda en el cuadro siguiente. */
function useEnFaseAlVolver() {
  useEffect(() => {
    let cuadro = 0;
    const acomodar = () => {
      cuadro = requestAnimationFrame(() => enFase(document.getAnimations?.().filter((a) => (a.effect as KeyframeEffect | null)?.target?.closest(".lt-logo")) ?? []));
    };
    window.addEventListener("focus", acomodar);
    return () => {
      window.removeEventListener("focus", acomodar);
      cancelAnimationFrame(cuadro);
    };
  }, []);
}

export type Mov = "quieto" | "lento" | "piensa" | "lee" | "escribe" | "corre" | "busca" | "delega";
const MOV: Partial<Record<EstadoTrabajo, Mov>> = { pensando: "piensa", leyendo: "lee", mirando: "lee", escribiendo: "escribe", corriendo: "corre", buscando: "busca", delegando: "delega" };
const movDe = (e: EstadoTrabajo): Mov => MOV[e] ?? "quieto";

export type ObjetivoLogo = "piensa" | "corre" | "otro" | "quieto";
export type ResultadoConsola = "bien" | "falla" | null;
export type FormaLogo =
  | { tipo: "logo" }
  | { tipo: "cerebro"; estado: Exclude<EstadoCerebro, "logo"> }
  | { tipo: "consola"; estado: Exclude<EstadoConsola, "logo">; desde: "logo" | "cerebro"; listo?: boolean };

const LOGO: FormaLogo = { tipo: "logo" };
const SIN_PRENSA: PrensaViva = { fase: "logo", desde: "logo", base: null, cierre: null, alFin: () => {} };

export function objetivoDeMov(mov: Mov): ObjetivoLogo {
  if (mov === "piensa") return "piensa";
  if (mov === "corre") return "corre";
  if (mov === "quieto" || mov === "lento") return "quieto";
  return "otro";
}

/** Al entrar a un chat que ya pensaba o corría, aparece así sin repetir la entrada. */
export function formaInicialLogo(mov: Mov, deEntrada: boolean, res: ResultadoConsola = null): FormaLogo {
  if (!deEntrada) return { tipo: "logo" };
  if (mov === "piensa") return { tipo: "cerebro", estado: "piensa" };
  if (mov === "corre") return { tipo: "consola", estado: res ?? "corre", desde: "logo", ...(res ? { listo: true } : {}) };
  return { tipo: "logo" };
}

export function pasoFormaLogo(f: FormaLogo, obj: ObjetivoLogo, res: ResultadoConsola): FormaLogo {
  if (f.tipo === "logo") {
    if (obj === "piensa") return { tipo: "cerebro", estado: "entra" };
    if (obj === "corre") return { tipo: "consola", estado: "entra", desde: "logo" };
    return f;
  }
  if (f.tipo === "cerebro") {
    if (f.estado === "sale" || f.estado === "vuelve") return f;
    if (obj === "piensa") return f;
    if (obj === "corre") return { tipo: "consola", estado: "entra", desde: "cerebro" };
    return { tipo: "cerebro", estado: obj === "quieto" ? "vuelve" : "sale" };
  }
  if (f.estado === "vuelve") return f;
  if (f.estado === "bien" || f.estado === "falla") {
    if (obj === "corre") {
      if (res === null) return { tipo: "consola", estado: "corre", desde: f.desde };
      if (res !== f.estado) return { tipo: "consola", estado: res, desde: f.desde };
      return f;
    }
    if (f.listo) return { tipo: "consola", estado: "vuelve", desde: f.desde };
    return f;
  }
  if (obj === "corre") {
    if (res === "bien" || res === "falla") return { tipo: "consola", estado: res, desde: f.desde };
    return f;
  }
  if (res === "bien" || res === "falla") return { tipo: "consola", estado: res, desde: f.desde };
  return { tipo: "consola", estado: "vuelve", desde: f.desde };
}

export function finFormaLogo(f: FormaLogo, obj: ObjetivoLogo, res: ResultadoConsola): FormaLogo {
  if (f.tipo === "cerebro") {
    if (f.estado === "entra") return pasoFormaLogo({ tipo: "cerebro", estado: "piensa" }, obj, res);
    return pasoFormaLogo({ tipo: "logo" }, obj, res);
  }
  if (f.tipo === "consola") {
    if (f.estado === "entra") return pasoFormaLogo({ tipo: "consola", estado: "corre", desde: f.desde }, obj, res);
    if (f.estado === "bien" || f.estado === "falla") {
      if (obj === "corre") {
        if (res === f.estado) return f.listo ? f : { ...f, listo: true };
        return pasoFormaLogo({ tipo: "consola", estado: "corre", desde: f.desde }, obj, res);
      }
      return { tipo: "consola", estado: "vuelve", desde: f.desde };
    }
    return pasoFormaLogo({ tipo: "logo" }, obj, res);
  }
  return f;
}

/** `tapado`: en su lugar está la prensa; al destaparse arranca desde el logo. */
function useFormaLogo(mov: Mov, resultado: ResultadoConsola, deEntrada: boolean, tapado = false) {
  const obj = objetivoDeMov(mov);
  const objRef = useRef(obj);
  objRef.current = obj;
  const resRef = useRef(resultado);
  resRef.current = resultado;
  const [forma, setForma] = useState<FormaLogo>(() => formaInicialLogo(mov, deEntrada, resultado));
  const sig = !tapado ? pasoFormaLogo(forma, obj, resultado) : forma.tipo === "logo" ? forma : LOGO;
  if (sig !== forma) setForma(sig);
  const alFin = useCallback(() => {
    setForma((f) => finFormaLogo(f, objRef.current, resRef.current));
  }, []);
  return { forma: sig, alFin };
}

/** El logo de la empresa del modelo: pensando se vuelve cerebro, corriendo un comando se vuelve consola y en los demás gestos
 *  mueve el logo de `Logo` (el de Claude partido en rayos; los demás, enteros). Mantiene `modelo` y `mov` para quienes lo llaman solos. */
export function LogoVivo({
  modelo,
  mov,
  tam = "chico",
  renglon = 0,
  resultado = null,
  deEntrada = false,
  forma: formaExterna,
  alFin: alFinExterno,
  gesto: Gesto,
}: {
  modelo: string | null;
  mov: Mov;
  tam?: Tam;
  renglon?: number;
  resultado?: ResultadoConsola;
  deEntrada?: boolean;
  forma?: FormaLogo;
  alFin?: () => void;
  /** En el logo chico de un ayudante, el dibujo de lo que hace: a ese tamaño el movimiento solo no se distingue. */
  gesto?: LucideIcon | null;
}) {
  const interna = useFormaLogo(formaExterna ? "quieto" : mov, formaExterna ? null : resultado, deEntrada);
  const forma = formaExterna ?? interna.forma;
  const alFin = alFinExterno ?? interna.alFin;
  const fab = fabricanteDe(modelo);
  const empresa = empresaDe(modelo);
  const conDom = typeof document !== "undefined" && !!document.body?.classList;
  if (conDom && forma.tipo === "cerebro") {
    return (
      <span className="lt-logo" data-mov={mov} aria-hidden="true">
        <LogoCerebro empresa={empresa} estado={forma.estado} tam={tam} onFin={alFin} />
      </span>
    );
  }
  if (conDom && forma.tipo === "consola") {
    return (
      <span className="lt-logo" data-mov={mov} aria-hidden="true">
        <LogoConsola empresa={empresa} estado={forma.estado} tam={tam} renglon={renglon} desde={forma.desde} onFin={alFin} />
      </span>
    );
  }
  const logo = <Logo empresa={empresa} />;
  return (
    <span className="lt-logo" data-mov={mov} data-rayos={fab === "anthropic" ? "" : undefined} aria-hidden="true" onAnimationStart={alArrancar}>
      <span className="lt-giro">
      {fab === "anthropic" ? (
        <>
          {RAYOS.map((recorte, i) => (
            <span key={i} className="lt-rayo" style={{ ...conVar(ondaDeRayo(i)), clipPath: recorte }}>
              {logo}
            </span>
          ))}
          <span className="lt-centro">{logo}</span>
        </>
      ) : (
        <span className="lt-entero">{logo}</span>
      )}
      </span>
      {Gesto ? (
        <i className="lt-gesto">
          <Gesto strokeWidth={2.6} />
        </i>
      ) : null}
    </span>
  );
}

export type Cara = "ojo" | "correr" | "lupa" | "mano" | "lapiz" | "check" | null;

function caraDe(d: Trabajando): Cara {
  switch (d.estado) {
    case "leyendo":
    case "mirando":
      return "ojo";
    case "buscando":
      return "lupa";
    case "esperando":
      return "mano";
    // Sin renglones no hay dónde ser la punta del lápiz: se dice con el ícono.
    case "escribiendo":
      return d.renglones.length ? null : "lapiz";
    default:
      return null;
  }
}

const Ojo = () => (
  <svg className="lt-ojo" viewBox="0 0 24 24" aria-hidden="true">
    <g className="lt-ojo-p">
      <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <circle className="lt-ojo-n" cx="12" cy="12" r="3.2" fill="currentColor" />
    </g>
  </svg>
);

const ICONO = { correr: SquareTerminal, lupa: Search, mano: Hand, lapiz: Pencil, check: Check } as const;
/** El ícono del renglón cuando la escena está plegada (el logo está en la caja). */
const ICONO_ESTADO: Record<EstadoTrabajo, LucideIcon> = { pensando: Lightbulb, leyendo: Eye, escribiendo: Pencil, corriendo: SquareTerminal, buscando: Search, mirando: Image, delegando: Users, sigue: RefreshCw, esperando: Hand, termino: Check };

/** Flechas que giran con el latido compartido (`latido.ts`, cero animaciones CSS infinitas; quietas sin foco o con movimiento reducido). */
function IconoSigue({ size = 16, className }: { size?: number; className?: string }) {
  useEffect(() => {
    latir();
  }, []);
  return <RefreshCw className={className ? `${className} gira` : "gira"} size={size} strokeWidth={2.2} aria-hidden="true" />;
}

/** El centro del logo se abre y muestra qué está haciendo. */
export function CaraDelLogo({ cara }: { cara: Cara }) {
  const I = cara && cara !== "ojo" ? ICONO[cara] : null;
  return (
    <span className="lt-cara" data-hay={cara ? "" : undefined} data-cara={cara ?? undefined}>
      {cara ? <span key={cara}>{I ? <I strokeWidth={2.4} aria-hidden="true" /> : <Ojo />}</span> : null}
    </span>
  );
}

// ---------- el vuelo entre la caja y la escena ----------

/** Un punto de la ventana (el centro del logo) y su lado en px. */
type Lugar = { x: number; y: number; lado: number };
type Vuelo = { de: Lugar; a: Lugar; ms: number };

/** El logo en viaje: fijo sobre la ventana, entre dos partes de la misma pieza. A lo ancho y a lo alto con distinto ritmo: va en arco. */
function Viajero({ vuelo, modelo, tam, alLlegar: llego }: { vuelo: Vuelo; modelo: string; tam: number; alLlegar: () => void }) {
  const x = useRef<HTMLSpanElement>(null);
  const y = useRef<HTMLSpanElement>(null);
  const s = useRef<HTMLSpanElement>(null);
  const avisar = useRef(llego);
  avisar.current = llego;
  useLayoutEffect(() => {
    const { de, a, ms } = vuelo;
    const o = { duration: ms, fill: "both" as const };
    const anims = [
      x.current!.animate([{ transform: `translateX(${de.x}px)` }, { transform: `translateX(${a.x}px)` }], { ...o, easing: "cubic-bezier(.35,0,.1,1)" }),
      y.current!.animate([{ transform: `translateY(${de.y}px)` }, { transform: `translateY(${a.y}px)` }], { ...o, easing: "cubic-bezier(.55,0,.25,1)" }),
      s.current!.animate([{ transform: `scale(${de.lado / tam})` }, { transform: `scale(${a.lado / tam})` }], { ...o, easing: "cubic-bezier(.3,1.2,.4,1)" }),
    ];
    // El reloj, por si la animación no avisa (ventana oculta): el logo nunca se queda en el aire.
    const red = window.setTimeout(() => avisar.current(), ms + 40);
    return () => {
      window.clearTimeout(red);
      anims.forEach((an) => an.cancel());
    };
  }, [vuelo, tam]);
  return createPortal(
    <div className="lt-viaja" aria-hidden="true">
      <span ref={x} className="lt-ax">
        <span ref={y} className="lt-ay">
          <span ref={s} className="lt-as">
            <span className="lt-as-caja">
              <LogoVivo modelo={modelo} mov="quieto" />
            </span>
          </span>
        </span>
      </span>
    </div>,
    document.body,
  );
}

/** Apaga (o prende) el logo de la caja mientras anda afuera, y avisa al botón del modelo (ModosLogo.tsx) para que sus copias se vayan
 *  con él. El aviso es un atributo: un `:has([style…])` recalculaba la columna del chat entera con cada `style` que se escribía. */
function apagar(n: HTMLElement, fuera: boolean) {
  n.style.opacity = fuera ? "0" : "";
  n.closest(".ml")?.toggleAttribute("data-prestado", fuera);
}

function lugarDeCasa(casa: HTMLElement | null): Lugar | null {
  const r = casa?.getBoundingClientRect();
  return r && r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2, lado: r.width } : null;
}

// ---------- dónde se para el logo en cada estado ----------

type Parada = { x: number; y: number; s: number };
type Recorrido = { t: number; dur: number; x: number; y: number }[];
type Plan = { fin: Parada; recorrido?: Recorrido; viaje: number };

/** Dónde está `n` adentro de `raiz`, sin contar transformaciones. */
function dentro(n: HTMLElement, raiz: HTMLElement): Punto {
  let x = 0;
  let y = 0;
  for (let e: HTMLElement | null = n; e && e !== raiz; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return { x, y };
}

const CADA_LECTURA = 340;

/** Dónde para el logo con el equipo dibujado y de dónde salen sus hilos: la misma cuenta, desde la esquina de la escena. */
const centroEquipo = (m: Medidas): Punto => ({ x: m.tam / 2 + 0.25 * m.px, y: m.alto / 2 });
const conEquipo = (d: Trabajando) => d.estado === "delegando" && d.workers.length > 0;

/** El plan del logo para la escena `d`, en px desde la esquina de `raiz`. */
function planear(raiz: HTMLElement, escena: HTMLElement, cuerpo: HTMLElement, d: Trabajando, m: Medidas, mira: boolean): Plan {
  const o = dentro(cuerpo, raiz);
  const r = m.tam / 2;
  const en = (x: number, y: number, s = 1): Parada => ({ x: o.x + x, y: o.y + y, s });
  const n = d.renglones.length;
  // Con el equipo, de su lugar no se mueve (los hilos quedarían naciendo del aire): si la persona habla, la mira desde ahí.
  if (conEquipo(d)) {
    const c = centroEquipo(m);
    return { fin: en(c.x, c.y), viaje: 420 };
  }
  // Mirando una foto, cada uno en su lugar: el logo en su columna, a media altura, y ahí se queda aunque la persona hable.
  if (d.estado === "mirando") {
    const foto = escena.querySelector<HTMLElement>(".lt-foto");
    if (foto) return { fin: en(r, foto.offsetHeight / 2), viaje: 420 };
  }
  // La persona escribe o habla: baja a mirarla, al lado de la caja.
  if (mira) return { fin: en(r * 0.8, m.alto + m.lh - r * 0.8, 0.8), viaje: 420 };
  // Entre los dos primeros renglones, al lado del texto.
  const quietoArriba: Plan = { fin: en(r, m.lh), viaje: 420 };
  if (d.estado === "leyendo" && n) {
    const paradas = d.renglones.map((_, i) => ({ t: i * CADA_LECTURA + (i ? 300 : 0), dur: i ? 200 : 300, ...en(r, (i - corridaAlLeer(i, n, m.filas)) * m.lh + m.lh / 2) }));
    const ult = paradas[paradas.length - 1]!;
    return { fin: { x: ult.x, y: ult.y, s: 1 }, recorrido: paradas, viaje: 360 };
  }
  if (d.estado === "escribiendo" && n) {
    const punta = puntaDe(d.renglones, d.punta);
    const i = punta ?? n - 1;
    const s = m.angosto ? 0.6 : 0.5;
    const fila = escena.querySelector<HTMLElement>(`[data-fila="${i}"] .lt-fin`);
    const x = fila ? dentro(fila, raiz).x - o.x + r * s + 0.375 * m.px : r;
    const y = (i - primerRenglon(n, m.filas, punta)) * m.lh + m.lh / 2;
    return { fin: en(Math.min(x, cuerpo.clientWidth - r * s), y, s), viaje: 360 };
  }
  if (d.estado === "corriendo" && n) return { fin: en(r, (m.filas - 0.5) * m.lh), viaje: 360 };
  if (d.estado === "buscando" && d.paginas.length) return { fin: en(r, m.alto / 2), viaje: 420 };
  return quietoArriba;
}

// ---------- reacciones ----------

/** Lo ya reaccionado: volver a un chat no lo repite. */
const yaVisto = new Set<string>();

const SACUDIDA: Keyframe[] = [
  { transform: "none" },
  { transform: "translateX(-11px) rotate(-22deg) scale(.82)" },
  { transform: "translateX(9px) rotate(16deg) scale(.82)" },
  { transform: "translateX(-6px) rotate(-10deg) scale(.86)" },
  { transform: "translateY(5px) scale(.86)", offset: 0.75 },
  { transform: "none" },
];
const FESTEJO: Keyframe[] = [
  { transform: "none" },
  { transform: "translateY(3px) scale(1.14,.86)", offset: 0.14 },
  { transform: "translateY(-18px) scale(.94,1.1) rotate(160deg)", offset: 0.48 },
  { transform: "translateY(2px) scale(1.12,.9) rotate(360deg)", offset: 0.76 },
  { transform: "rotate(360deg)" },
];
const ENVION: Keyframe[] = [{ transform: "none" }, { transform: "translateX(5px) scale(1.2,.84)", offset: 0.35 }, { transform: "none" }];

/** Vuelve a dibujar justo cuando la falta de novedades pasa a ser espera y cuando pasa a ser traba. Un reloj por cada umbral. */
function useUmbrales(novedad: number) {
  const [, setVez] = useState(0);
  useEffect(() => {
    if (!novedad) return;
    const relojes = [ESPERA_MS, SIN_NOVEDADES_MS].map((u) => novedad + u - Date.now()).filter((ms) => ms > 0).map((ms) => window.setTimeout(() => setVez((v) => v + 1), ms + 20));
    return () => relojes.forEach((r) => window.clearTimeout(r));
  }, [novedad]);
}

/** «Trabado · nada nuevo hace 2:10»: la palabra, el ícono y el tiempo que corre. */
function TituloQuieto({ tipo, desde, que, plegado }: { tipo: "esperando" | "trabado"; desde: number; que: string; plegado: boolean }) {
  const [, setVez] = useState(0);
  useEffect(() => {
    const i = window.setInterval(() => setVez((v) => v + 1), 1000);
    return () => window.clearInterval(i);
  }, []);
  const I = tipo === "trabado" ? TriangleAlert : Hourglass;
  const tiempo = mmss(Date.now() - desde);
  return (
    <div className="lt-t" data-estado={tipo}>
      {plegado || tipo === "trabado" ? <I className="lt-ic" strokeWidth={2} aria-hidden="true" /> : null}
      <b>{t(`trabaja.r.${tipo}`)}</b>
      <Que>{tipo === "trabado" ? t("trabaja.r.sinNada", { t: tiempo }) : t("trabaja.r.esperandoQue", { t: tiempo, que })}</Que>
    </div>
  );
}

type Nota = NonNullable<Reaccion["nota"]>;

/** El título y lo que sigue de un renglón de reacción. */
const TITULO_ESCUCHA = { habla: "trabaja.r.escucha", pasa: "trabaja.r.escuchado", escribe: "trabaja.r.mira" } as const;
/** `corto`: al lado de una foto en el celular, donde el detalle largo no entra. */
function textoNota(n: Nota, corto = false): { titulo: string; detalle: string } {
  if (n.tipo === "escucha") return { titulo: t(TITULO_ESCUCHA[n.como]), detalle: t(n.trabada ? "trabaja.r.trabada" : n.canal === "fin" ? "trabaja.r.fin" : n.canal === "terminal" ? "trabaja.r.terminal" : corto ? "trabaja.r.turnoCorto" : "trabaja.r.turno") };
  const clave = n.tipo === "fallo" ? (n.prueba ? "trabaja.r.falloPrueba" : "trabaja.r.fallo") : n.prueba ? "trabaja.r.pasaPrueba" : "trabaja.r.pasa";
  return { titulo: t(clave), detalle: decir(n.que) };
}

const claveNota = (n: Nota) => (n.tipo === "escucha" ? "escucha" : `${n.tipo}:${n.id}`);
const iconoNota = (n: Nota): LucideIcon => (n.tipo !== "escucha" ? (n.tipo === "fallo" ? X : Check) : n.como === "escribe" ? Eye : Mic);

// ---------- piezas de las escenas ----------

/** Palabras que entran de a una; las que ya estaban no vuelven a entrar. */
function Palabras({ texto, desde = 0 }: { texto: string; desde?: number }) {
  const previas = useRef(0);
  const ws = texto.match(/\S+\s*/g) ?? [];
  const ya = previas.current;
  useEffect(() => void (previas.current = ws.length));
  const paso = `${pasoPalabra(ws.length - ya)}ms`;
  return (
    <>
      {ws.map((w, i) => (
        <span key={i} className="lt-pal" style={conVar({ "--i": Math.max(0, i - ya) + desde, "--paso": paso })}>
          {w}
        </span>
      ))}
    </>
  );
}

const SIGNO = { menos: "−", mas: "+" } as const;

function Leyendo({ d, m }: { d: Trabajando; m: Medidas }) {
  const n = d.renglones.length;
  const lista = useRef<HTMLDivElement>(null);
  const desde = corridaAlLeer(Math.max(0, n - 1), n, m.filas);
  const vacio = !n;
  const nacio = useRef<number | null>(null);
  // La ventana sigue al ojo: una sola animación con todas las paradas, sin timer.
  useLayoutEffect(() => {
    if (!lista.current || vacio || quieto()) return;
    nacio.current ??= performance.now();
    const paradas = Array.from({ length: n }, (_, i) => corridaAlLeer(i, n, m.filas));
    const total = n * CADA_LECTURA + 500;
    const cuadros: Keyframe[] = [{ offset: 0, transform: "translateY(0px)" }];
    let antes = 0;
    paradas.forEach((c, i) => {
      if (c === antes) return;
      const t0 = i * CADA_LECTURA + 300;
      cuadros.push({ offset: t0 / total, transform: `translateY(${-antes * m.lh}px)` }, { offset: (t0 + 200) / total, transform: `translateY(${-c * m.lh}px)` });
      antes = c;
    });
    cuadros.push({ offset: 1, transform: `translateY(${-antes * m.lh}px)` });
    const an = lista.current.animate(cuadros, { duration: total });
    an.currentTime = performance.now() - nacio.current;
    return () => an.cancel();
  }, [vacio, n, m.filas, m.lh]);
  return (
    <div className="lt-rg lt-lee">
      <div className="lt-lista" ref={lista} style={{ transform: `translateY(${-desde * m.lh}px)` }}>
        {d.renglones.map((r, i) => {
          const { n: num, texto } = separarNumero(r.texto);
          return (
            <div key={i} className="lt-fila" data-ultima={i === n - 1 ? "" : undefined} style={conVar({ "--t": `${300 + i * CADA_LECTURA - 140}ms` })}>
              <span className="lt-num">{num ?? ""}</span>
              <span className="lt-txt">
                {texto || " "}
                <span className="lt-cerca" aria-hidden="true">
                  {texto}
                </span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** El texto del renglón donde escribe: palabra por palabra, con una marca de dónde termina (ahí va el logo). */
function Escrito({ texto }: { texto: string }) {
  const { sangria, palabras } = enPalabras(texto);
  const previas = useRef(0);
  const ya = previas.current;
  useEffect(() => void (previas.current = palabras.length));
  const paso = `${pasoPalabra(palabras.length - ya)}ms`;
  return (
    <>
      {sangria}
      {palabras.map((p, i) => (
        <span key={i} className="lt-tp" style={conVar({ "--i": Math.max(0, i - ya), "--paso": paso })}>
          {p}
        </span>
      ))}
      <span className="lt-fin" />
    </>
  );
}

function Escribiendo({ d, m }: { d: Trabajando; m: Medidas }) {
  const punta = puntaDe(d.renglones, d.punta);
  const desde = primerRenglon(d.renglones.length, m.filas, punta);
  const actual = punta ?? d.renglones.length - 1;
  return (
    <div className="lt-rg lt-pluma">
      <div className="lt-lista" style={{ transform: `translateY(${-desde * m.lh}px)` }}>
        {d.renglones.map((r, i) => {
          const sangria = /^\s*/.exec(r.texto)![0];
          return (
            <div key={i} className="lt-fila" data-fila={i} data-k={r.k} data-punta={i === punta ? "" : undefined}>
              <span className="lt-num" aria-hidden="true">
                {r.k === "menos" || r.k === "mas" ? SIGNO[r.k] : ""}
              </span>
              {r.k === "menos" || r.k === "mas" ? <span className="lt-oculto">{t(r.k === "menos" ? "trabaja.quitado" : "trabaja.agregado")}: </span> : null}
              <span className="lt-txt">
                {r.k === "menos" ? (
                  <>
                    {sangria}
                    <span className="lt-tacha">
                      {r.texto.slice(sangria.length)}
                      <i />
                    </span>
                    <span className="lt-fin" />
                  </>
                ) : i === actual ? (
                  <Escrito texto={r.texto} />
                ) : (
                  <>
                    {r.texto || " "}
                    <span className="lt-fin" />
                  </>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Cada resultado nuevo entra un poco más grande abajo, al lado del logo; los de antes suben y se achican. */
function Corriendo({ d, m }: { d: Trabajando; m: Medidas }) {
  const n = d.renglones.length;
  const caben = m.filas - 1;
  const primero = Math.max(0, n - caben - 1);
  const mal = d.renglones.some((r) => r.k === "mal");
  return (
    <div className="lt-sube">
      <p className="lt-etiqueta">
        <b>{t(mal ? "trabaja.devolvioMal" : "trabaja.devolvio")}</b>
        {!m.angosto && comandoDe(d) ? <code>{comandoDe(d)}</code> : null}
      </p>
      {d.renglones.slice(primero).map((r: RenglonTrabajo, j) => {
        const i = primero + j;
        const p = n - 1 - i;
        const escala = [1.12, 1][p] ?? 0.94;
        return (
          <div
            key={i}
            className="lt-su"
            data-k={r.k}
            data-nuevo={p === 0 ? "" : undefined}
            style={{ ...conVar({ "--i": Math.max(0, j - 1) }), transform: `translateY(${(m.filas - 1 - p) * m.lh}px) scale(${escala})`, opacity: p >= caben ? 0 : 1 }}
          >
            <span className="lt-su-in">
              {r.k === "bien" ? <Check strokeWidth={2} aria-hidden="true" /> : r.k === "mal" ? <X strokeWidth={2.4} aria-hidden="true" /> : null}
              {r.k === "bien" || r.k === "mal" ? <span className="lt-oculto">{t(r.k === "bien" ? "trabaja.bien" : "trabaja.mal")}: </span> : null}
              <span className="lt-txt">{r.texto}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Algo que viaja por un hilo, de `a` a `b` (o al revés): cuadros sacados de la curva. */
function viajar(n: HTMLElement, a: Punto, b: Punto, o: { espera: number; vuelta?: boolean; queda?: boolean }) {
  const ps = puntosDeCurva(a, b);
  if (o.vuelta) ps.reverse();
  const cuadros = ps.map((p, k) => ({ transform: `translate(${p.x}px,${p.y}px)`, opacity: k === 0 ? 0 : k === ps.length - 1 && !o.queda ? 0 : 1 }));
  return n.animate(cuadros, { duration: 620, delay: o.espera, fill: "both" });
}

const Hilos = ({ ancho, alto, ds }: { ancho: number; alto: number; ds: string[] }) => (
  <svg className="lt-hilos" width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`} aria-hidden="true">
    {ds.map((d, i) => (
      <path key={i} d={d} />
    ))}
  </svg>
);

/** La punta de los hilos en la PC: hasta dónde llegan desde el logo. */
const puntaDeHilo = (m: Medidas) => 8.5 * m.px;

function Buscando({ d, m }: { d: Trabajando; m: Medidas }) {
  const { ver: n, otros, paso: renglones } = piezas(d.paginas.length, m.filas, m.angosto);
  const ps = d.paginas.slice(0, n);
  const paso = renglones * m.lh;
  const ys = alturas(n + (otros ? 1 : 0), paso, m.alto);
  const de = { x: m.tam + 0.375 * m.px, y: m.alto / 2 };
  const x1 = puntaDeHilo(m);
  const puntos = useRef<(HTMLElement | null)[]>([]);
  useLayoutEffect(() => {
    if (quieto()) return;
    // Van a buscar y vuelven con lo que encontraron: una vez, sin bucle.
    const anims = ps.flatMap((_, k) => {
      const punto = puntos.current[k];
      if (!punto) return [];
      const a = { x: x1, y: ys[k]! };
      const ida = viajar(punto, de, a, { espera: 480 + k * 300 });
      let vuelta: Animation | null = null;
      ida.finished.then(
        () => (vuelta = viajar(punto, de, a, { espera: 300 + k * 100, vuelta: true })),
        () => {},
      );
      return [{ cancel: () => (ida.cancel(), vuelta?.cancel()) }];
    });
    return () => anims.forEach((a) => a.cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ps.length, x1, m.alto]);
  if (!n) return null;
  return (
    <div className="lt-red">
      {m.angosto ? null : <Hilos ancho={x1} alto={m.alto} ds={ps.map((_, k) => curva(de, { x: x1, y: ys[k]! }))} />}
      {ps.map((p, k) => (
        <p key={k} className="lt-pieza" style={conVar({ "--t": `${m.angosto ? k * 120 : 880 + k * 300}ms`, "--y": `${ys[k]!}px`, "--alto": `${paso}px` })}>
          <b>{p.titulo}</b>
          <span className="lt-como">{p.sitio}</span>
        </p>
      ))}
      {m.angosto ? null : ps.map((_, k) => <i key={`v${k}`} className="lt-punto" ref={(x) => void (puntos.current[k] = x)} />)}
      {m.angosto ? null : ps.map((_, k) => <i key={`f${k}`} className="lt-punto lt-punto-fijo" style={{ ...conVar({ "--t": `${860 + k * 300}ms` }), transform: `translate(${x1}px,${ys[k]}px)` }} />)}
      {otros ? <Otros n={otros} y={ys[n]!} paso={paso} /> : null}
    </div>
  );
}

const Otros = ({ n, y, paso, texto }: { n: number; y: number; paso: number; texto?: string }) => (
  <p className="lt-pieza lt-otros" style={conVar({ "--t": "0ms", "--y": `${y}px`, "--alto": `${paso}px` })}>
    {texto ?? t("trabaja.otros", { n })}
  </p>
);

/** Los que ya salieron del logo: volver a un chat o a la escena no repite el vuelo. */
const salieron = new Set<string>();

/** El camino del logo chico entre el grande y su lugar, con su tamaño: un solo `transform`, en arco. */
function volar(n: HTMLElement, de: Punto, a: Punto, o: { espera: number; vuelta?: boolean }) {
  const ps = puntosDeCurva(de, a);
  const cuadros = ps.map((p, k) => {
    const u = k / (ps.length - 1);
    return { transform: `translate(${p.x}px,${p.y}px) scale(${Math.round((0.35 + 0.65 * u) * 100) / 100})`, opacity: k ? 1 : 0 };
  });
  if (o.vuelta) cuadros.reverse();
  // Sin `forwards`: al llegar manda el estilo, así el lugar puede cambiar («Ver más») sin volver a volar.
  return n.animate(cuadros, { duration: VUELO_AYUDANTE_MS, delay: o.espera, fill: "backwards", easing: "ease-in-out" });
}

const VUELO_AYUDANTE_MS = 620;
const NEGADO: Keyframe[] = [0, -4, 4, -3, 2, 0].map((x) => ({ transform: `translateX(${x}px)` }));

/** Lo que en un logo chico no se distingue por el movimiento lleva su dibujo; pensar y correr ya cambian de forma. */
const GESTO_CHICO: Partial<Record<EstadoTrabajo, LucideIcon>> = { leyendo: Eye, mirando: Image, escribiendo: Pencil, buscando: Search, delegando: Users };

/** La escena de un ayudante con la retención de la del logo grande: un paso muy corto no titila. */
function useRetenida(d: Trabajando | null): Trabajando | null {
  const quieta = !!useReducedMotion();
  const [cola, setCola] = useState(() => d && colaInicial(d, performance.now()));
  if (!d !== !cola) setCola(d && colaInicial(d, performance.now()));
  useEffect(() => {
    if (d) setCola((c) => c && recibir(c, d, performance.now(), quieta));
  }, [d, quieta]);
  useEffect(() => {
    const ms = cola && falta(cola, performance.now());
    if (ms === null) return;
    const cumplido = cola!.entro + MINIMO_MS;
    const espera = window.setTimeout(() => setCola((c) => c && avanzar(c, Math.max(performance.now(), cumplido))), ms);
    return () => window.clearTimeout(espera);
  }, [cola]);
  return d && (cola?.visible ?? d);
}

/** El logo chico de un ayudante, con las formas del grande: cerebro, consola (con su tilde o cruz) o el gesto con su dibujo. */
export function LogoHijo({ modelo, escena, deEntrada }: { modelo: string | null; escena: Trabajando | null; deEntrada: boolean }) {
  const d = useRetenida(escena);
  const [seguido, setSeguido] = useState<SeguimientoComando | null>(null);
  const cmd = d && (seguido ? avanzarComando(seguido, d, claveEscena(d)) : inicioComando(d, claveEscena(d)));
  if (cmd !== seguido) setSeguido(cmd);
  const mov = d ? movDe(d.estado) : "quieto";
  return <LogoVivo modelo={modelo} mov={mov} resultado={cmd?.resultado ?? null} gesto={d ? GESTO_CHICO[d.estado] : null} tam="mini" deEntrada={deEntrada} />;
}

/** Un ayudante: su logo sale del grande, trabaja en su lugar y vuelve con lo que trajo; el que falla se queda. */
function Hijo({ w, vista, de, a, vuela, espera }: { w: WorkerTrabajo; vista: VistaWorkerVivo | null; de: Punto; a: Punto; vuela: boolean; espera: number }) {
  const puesto = useRef<HTMLSpanElement>(null);
  const viaje = useRef<HTMLSpanElement>(null);
  const falta = !!w.falta && !w.fallo;
  const volvio = w.volvio && !w.fallo && !falta;
  const termino = volvio || falta || w.fallo;
  // Sin respuesta no se sabe qué hace; contestado y sin paso es que está pensando, como en el logo grande.
  const escena = useMemo<Trabajando | null>(() => (vista && !termino ? { ...escenaDeWorker(vista.paso), desde: 0, workers: [], resumen: null } : null), [vista, termino]);
  const [vuelve, setVuelve] = useState(false);
  const antes = useRef(termino);
  useLayoutEffect(() => {
    salieron.add(claveAyudante(w.id));
    if (!vuela || quieto() || !puesto.current) return;
    const an = volar(puesto.current, de, a, { espera });
    return () => an.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Sólo si se lo ve terminar: el que ya había terminado al aparecer está puesto.
  useLayoutEffect(() => {
    if (termino === antes.current) return;
    antes.current = termino;
    if (!termino || quieto()) return;
    if (volvio) setVuelve(true);
    else if (w.fallo) puesto.current?.firstElementChild?.animate?.(NEGADO, { duration: 420 });
  }, [termino, volvio]);
  useLayoutEffect(() => {
    if (!vuelve || !viaje.current) return;
    const an = volar(viaje.current, de, a, { espera: 0, vuelta: true });
    // El reloj, por si la animación no avisa (ventana oculta): el logo nunca se queda en el aire.
    const red = window.setTimeout(() => setVuelve(false), VUELO_AYUDANTE_MS);
    return () => {
      window.clearTimeout(red);
      an.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vuelve]);
  const lugar = { transform: `translate(${a.x}px,${a.y}px)` };
  return (
    <>
      <span ref={puesto} className="lt-hijo" data-volvio={volvio ? "" : undefined} aria-hidden="true" style={lugar}>
        <span>
          {/* El que ya estaba aparece en su forma, sin repetir la transformación cuando llega lo que hace. */}
          <LogoHijo key={!vuela && escena ? "con" : "sin"} modelo={w.modelo} escena={escena} deEntrada={!vuela} />
        </span>
        {termino ? (
          <i className="lt-marca" data-fallo={w.fallo ? "" : undefined} data-falta={falta ? "" : undefined}>
            {w.fallo ? <X strokeWidth={3} /> : falta ? <CircleHelp strokeWidth={3} /> : <Check strokeWidth={3} />}
          </i>
        ) : null}
      </span>
      {vuelve ? (
        <span ref={viaje} className="lt-hijo lt-vuelve" aria-hidden="true" style={{ transform: `translate(${de.x}px,${de.y}px) scale(.35)`, opacity: 0 }}>
          <span>
            <LogoVivo modelo={w.modelo} mov="quieto" />
          </span>
        </span>
      ) : null}
    </>
  );
}

/** El renglón de un ayudante: su nombre y qué hace; sin pasos, su modelo; al terminar, lo que trajo. */
function Ayudante({ w, hace, estilo, vuela }: { w: WorkerTrabajo; hace: string | null; estilo: CSSProperties; vuela: boolean }) {
  const termino = w.volvio || w.fallo;
  // La frase de la vuelta entra cuando el logo ya llegó; la que ya estaba, de una.
  const [alAparecer] = useState(termino);
  const trajo = w.trajo ?? w.paso;
  const falta = !!w.falta && !w.fallo;
  // El que falló o frenó lo dice siempre con su palabra, y después lo que dejó dicho.
  const palabra = w.fallo ? t("trabaja.e.fallo") : falta ? t("trabaja.e.falta") : null;
  const texto = palabra ? (trajo ? `${palabra}: ${trajo}` : palabra) : w.volvio ? (trajo ?? t("trabaja.e.volvio")) : (hace ?? modeloCorto(w.modelo));
  return (
    <div className="lt-pieza lt-ayudante" data-ayudante={w.id} data-volvio={termino ? "" : undefined} data-puesto={vuela ? undefined : ""} data-recien={w.volvio && !w.fallo && !falta && !alAparecer ? "" : undefined} style={estilo}>
      <b title={w.nombre}>{w.nombre}</b>
      {texto ? (
        <span className="lt-como">
          {w.fallo ? <X data-fallo="" strokeWidth={2.4} aria-hidden="true" /> : falta ? <CircleHelp data-falta="" strokeWidth={2.2} aria-hidden="true" /> : w.volvio ? <Check strokeWidth={2} aria-hidden="true" /> : null}
          <span key={texto} title={texto}>
            {texto}
          </span>
        </span>
      ) : null}
    </div>
  );
}

/**
 * El equipo sale del logo: en la PC, un hilo por ayudante con su logo en la punta; en el celular, un renglón por ayudante. Lo que
 * hace cada uno se pide (`worker:vivo`) sólo para los que están a la vista y siguen vivos; la escena que se está yendo no pide.
 */
function Delegando({ d, m, activo, abiertoMs }: { d: Trabajando; m: Medidas; activo: boolean; abiertoMs: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const { ver: n, otros, paso: renglones } = piezasEquipo(d.workers.length, m.filas, m.angosto);
  const ws = d.workers.slice(0, n);
  const vivo = useWorkerVivo(aPedir(ws), null, activo, ref);
  // Se decide una vez por ayudante, cuando aparece.
  const vuelos = useRef(new Map<string, { vuela: boolean; espera: number }>());
  let nuevos = 0;
  for (const w of ws) {
    const k = claveAyudante(w.id);
    if (vuelos.current.has(k)) continue;
    const vuela = puedeVolar(w, abiertoMs, salieron);
    vuelos.current.set(k, { vuela, espera: vuela ? Math.min(360, nuevos++ * 130) : 0 });
  }
  if (!n) return null;
  const paso = renglones * m.lh;
  const ys = alturas(n + (otros ? 1 : 0), paso, m.alto);
  const de = centroEquipo(m);
  // En el celular el logo va al principio de su renglón (`--lt-col` y medio logo chico).
  const x = m.angosto ? m.tam + 1.1875 * m.px : puntaDeHilo(m);
  return (
    <div className="lt-red" ref={ref} data-equipo="">
      {m.angosto ? null : <Hilos ancho={x} alto={m.alto} ds={ws.map((_, k) => curva(de, { x, y: ys[k]! }))} />}
      {ws.map((w, k) => {
        const v = vivo.vistas.get(w.id)?.paso;
        const escena = v && !w.volvio && !w.fallo ? escenaDeWorker(v) : null;
        const vuelo = vuelos.current.get(claveAyudante(w.id))!;
        const hace = escena ? fraseDe(escena) : w.paso;
        return (
          <Fragment key={claveAyudante(w.id)}>
            <Ayudante w={w} hace={hace} vuela={vuelo.vuela} estilo={conVar({ "--t": `${vuelo.vuela ? vuelo.espera + 420 : 0}ms`, "--y": `${ys[k]!}px`, "--alto": `${paso}px` })} />
            <Hijo w={w} vista={vivo.vistas.get(w.id) ?? null} de={de} a={{ x, y: ys[k]! }} vuela={vuelo.vuela} espera={vuelo.espera} />
          </Fragment>
        );
      })}
      {otros ? <Otros n={otros} y={ys[n]!} paso={paso} texto={t("trabaja.e.otros", { n: otros })} /> : null}
    </div>
  );
}

function textoCuenta(c: Cuenta): string {
  const uno = c.n === 1;
  if (c.que === "lineas") {
    const base = uno ? t("trabaja.cambioLinea") : t("trabaja.cambioLineas", { n: c.n });
    return c.en ? `${base} ${t("trabaja.enArchivos", { n: c.en })}` : base;
  }
  if (c.que === "archivos") return uno ? t("trabaja.cambioArchivo") : t("trabaja.cambioArchivos", { n: c.n });
  if (c.que === "comandos") return uno ? t("trabaja.comando") : t("trabaja.comandos", { n: c.n });
  return uno ? t("trabaja.volvioWorker") : t("trabaja.volvieronWorkers", { n: c.n });
}

const mayus = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

/** Los 1 a 3 renglones de lo hecho en «Listo, ya está todo»: lista de tareas del modelo o resumen de hechos; sin datos, vacío. */
function hechosDe(d: Trabajando, max: number): string[] {
  if (d.hechos?.length) return d.hechos.slice(0, max);
  return cuentas(d.resumen).map((c) => mayus(textoCuenta(c))).slice(0, max);
}

const juntar = (rs: readonly RenglonTrabajo[]) => rs.map((r) => r.texto).join(" ").trim();

function tituloSigueDe(d: Trabajando): string {
  if (d.pendientes === 1) return t("trabaja.faltaUno");
  if (d.pendientes && d.pendientes > 1) return t("trabaja.faltanN", { n: d.pendientes });
  return t("trabaja.sigue");
}

function subSigueDe(d: Trabajando): string {
  if (d.sigueCuando) return t("trabaja.noEsperesQue", { que: t("trabaja.retomaA", { hora: aLaHora(Math.floor(d.sigueCuando / 1000)) }) });
  if (d.que) return t("trabaja.noEsperesQue", { que: d.que });
  return t("trabaja.noEsperes");
}

/** Debajo de «Falta N»: la frase va siempre entera; el nombre del trabajo es un dato, va aparte y es lo que se recorta. */
function SubSigue({ d, alTocar }: { d: Trabajando; alTocar: () => void }) {
  if (d.sigueCuando || !d.que) return <p className="lt-post-sub">{subSigueDe(d)}</p>;
  return (
    <p className="lt-post-sub">
      <span>{t("trabaja.noEsperes")}</span>
      {/* Recibe el mouse para mostrar su globo: tocarlo pliega, como el resto del panel. */}
      <span className="lt-post-que" title={d.que} onClick={alTocar}>
        {d.que}
      </span>
    </p>
  );
}

/** Sin otra cosa que mostrar: lo que hace en palabras y, en chico, el comando. La escena nunca queda vacía. */
function EnPalabras({ frase, comando }: { frase: string; comando?: string | null }) {
  return (
    <div className="lt-dicho">
      <p>{frase}</p>
      {comando ? <code>{comando}</code> : null}
    </div>
  );
}

/** El título: la palabra que brilla y lo que sigue. Con descripción, «Corriendo · <descripción>»; sin ella, la frase partida. */
function tituloDe(d: Trabajando): { verbo: string; resto: string | null } {
  if (d.estado === "sigue") return { verbo: tituloSigueDe(d), resto: d.que };
  if (!d.dicho) return { verbo: t(VERBO[d.estado]), resto: d.que };
  if ("d" in d.dicho) return { verbo: t(VERBO[d.estado]), resto: `· ${d.dicho.d}` };
  const frase = decir(d.dicho);
  const corte = frase.indexOf(" ");
  const cambia = d.cambia ? ` · ${d.cambia === 1 ? t("trabaja.unRenglon") : t("trabaja.renglones", { n: d.cambia })}` : "";
  return corte < 0 ? { verbo: frase, resto: cambia || null } : { verbo: frase.slice(0, corte), resto: frase.slice(corte + 1) + cambia };
}

const comandoDe = (d: Trabajando) => (d.estado === "corriendo" ? d.que : null);

/** Lo que va debajo del título en cada estado mientras trabaja. */
function Escena({ d, m, conFallo = false, activo, abiertoMs }: { d: Trabajando; m: Medidas; conFallo?: boolean; activo: boolean; abiertoMs: number }) {
  switch (d.estado) {
    case "pensando": {
      const texto = juntar(d.renglones);
      if (texto)
        return (
          <div className="lt-idea">
            <p>
              <Palabras texto={texto} desde={4} />
            </p>
          </div>
        );
      const r = d.recien;
      // Compactando, el renglón cuenta eso y no el pedido.
      const cual = d.clave === "compactar" && d.dicho && "c" in d.dicho ? d.dicho.c : null;
      if (cual) return <EnPalabras frase={t(cual === "compactar" ? "prensa.resume" : cual === "compactoMal" ? "prensa.entera" : "prensa.sigue")} />;
      if (!r || (r.fallo && conFallo)) return <EnPalabras frase={t("trabaja.viendo")} />;
      const clave = r.fallo ? "trabaja.recienMal" : "d" in r.dicho ? "trabaja.loUltimo" : "trabaja.recien";
      return <EnPalabras frase={t(clave, { x: decir(r.dicho, r.fallo ? "e" : "v") })} />;
    }
    case "leyendo":
      return d.renglones.length ? <Leyendo d={d} m={m} /> : <EnPalabras frase={fraseDe(d)} />;
    case "escribiendo":
      return d.renglones.length ? <Escribiendo d={d} m={m} /> : <EnPalabras frase={fraseDe(d)} />;
    case "corriendo":
      return d.renglones.length ? <Corriendo d={d} m={m} /> : <EnPalabras frase={fraseDe(d)} comando={comandoDe(d)} />;
    case "buscando":
      return d.paginas.length ? <Buscando d={d} m={m} /> : <EnPalabras frase={fraseDe(d)} />;
    case "mirando": {
      const texto = juntar(d.renglones);
      if (!d.imagen && !texto) return <EnPalabras frase={fraseDe(d)} />;
      return (
        <div className="lt-mira">
          {d.imagen ? (
            <figure className="lt-foto">
              <ImagenLocal ruta={d.imagen} />
            </figure>
          ) : null}
          {texto ? (
            <p data-sola={d.imagen ? undefined : ""}>
              <Palabras texto={texto} desde={6} />
            </p>
          ) : null}
        </div>
      );
    }
    case "delegando":
      return d.workers.length ? <Delegando d={d} m={m} activo={activo} abiertoMs={abiertoMs} /> : <EnPalabras frase={fraseDe(d)} />;
    case "esperando":
      return <EnPalabras frase={juntar(d.renglones) || (d.dicho ? decir(d.dicho) : t("trabaja.pregunta"))} />;
    default:
      return null;
  }
}

const VERBO = {
  pensando: "trabaja.pensando",
  leyendo: "trabaja.leyendo",
  escribiendo: "trabaja.escribiendo",
  corriendo: "trabaja.corriendo",
  buscando: "trabaja.buscando",
  mirando: "trabaja.mirando",
  delegando: "trabaja.delegando",
  sigue: "trabaja.sigue",
  esperando: "trabaja.esperando",
  termino: "trabaja.listoTodo",
} as const;

/** Id de la luz de la palabra (las pruebas la distinguen de una animación colada). */
const ID_LUZ = "lt-luz";
const LUZ_MS = 2100;
const LUZ_DEMORA_MS = 70;
const LUZ: Keyframe[] = [
  { opacity: 0, offset: 0, easing: "steps(12)" },
  { opacity: 1, offset: 0.2 },
  { opacity: 1, offset: 0.3, easing: "steps(12)" },
  { opacity: 0, offset: 0.52 },
  { opacity: 0, offset: 1 },
];

/**
 * Una luz recorre la palabra: letras claras (`::after`) encima de letras apagadas, sólo con opacidad. Va como animación web y no
 * como CSS infinita: React escucha `animationiteration` en la raíz y cada vuelta de cada letra recalculaba estilo (medido: de 7 a
 * 22 por segundo). Sin foco o con «reducir movimiento» no hay animación.
 */
function useLuz(activa: boolean, palabra: string) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const letras = activa ? [...(ref.current?.querySelectorAll("i") ?? [])] : [];
    if (!letras[0]?.animate) return;
    let luces: Animation[] = [];
    const apagar = () => {
      for (const a of luces) a.cancel();
      luces = [];
    };
    const prender = () => {
      apagar();
      if (quieto()) return;
      // Todas con el reloj del documento: el título que entra sigue la luz donde iba.
      luces = letras.map((l, i) =>
        Object.assign(l.animate(LUZ, { duration: LUZ_MS, delay: i * LUZ_DEMORA_MS - LUZ_MS, iterations: Infinity, pseudoElement: "::after", id: ID_LUZ }), { startTime: 0 }),
      );
    };
    prender();
    const movimiento = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
    window.addEventListener("focus", prender);
    window.addEventListener("blur", apagar);
    movimiento?.addEventListener("change", prender);
    return () => {
      apagar();
      window.removeEventListener("focus", prender);
      window.removeEventListener("blur", apagar);
      movimiento?.removeEventListener("change", prender);
    };
  }, [activa, palabra]);
  return ref;
}

/** Plegado lleva ícono y, si hay lugar, lo que hace o el avance de la lista de tareas (si el modelo llevó una). */
/** El renglón que sigue al verbo. Si termina en un nombre de archivo, lo que se acorta es el nombre: la extensión queda entera. */
function Que({ children }: { children: ReactNode }) {
  // Uno corto entra siempre: queda como un solo texto.
  const partes = typeof children === "string" && children.length > 14 ? /^([\s\S]*\S)(\.(?=\w*[a-z])\w{1,5})$/i.exec(children) : null;
  if (!partes) return <span className="lt-que">{children}</span>;
  return (
    <span className="lt-que lt-archivo">
      <span>{partes[1]}</span>
      <span className="lt-ext">{partes[2]}</span>
    </span>
  );
}

function Titulo({ d, plegado }: { d: Trabajando; plegado: boolean }) {
  const { verbo, resto } = tituloDe(d);
  const brilla = esTrabajando(d.estado);
  const luz = useLuz(brilla, verbo);
  const I = ICONO_ESTADO[d.estado];
  const cuentaTareas = d.tareas && d.tareas.total > 0 ? t("trabaja.tareas", { hechas: d.tareas.hechas, total: d.tareas.total }) : null;
  const dicho = d.estado === "termino" ? hechosDe(d, 1)[0] ?? null : d.estado === "esperando" ? (juntar(d.renglones) || resto) : resto;
  // Con la cuenta de tareas adelante, el punto que separa ya lo pone ella.
  const baseQue = cuentaTareas && dicho ? dicho.replace(/^\s*·\s*/, "") : dicho;
  return (
    <div className="lt-t" data-estado={d.estado}>
      {plegado ? d.estado === "sigue" ? <IconoSigue className="lt-ic" size={16} /> : <I className="lt-ic" strokeWidth={2} aria-hidden="true" /> : null}
      <b ref={luz}>
        {brilla
          ? [...verbo].map((l, i) => (
              <i key={i} style={conVar({ "--i": i })} data-l={l}>
                {l}
              </i>
            ))
          : verbo}
      </b>
      {!cuentaTareas && baseQue ? <Que>{baseQue}</Que> : null}
      {cuentaTareas ? (
        <span className="lt-que">
          {cuentaTareas ? (
            <>
              {/* En una columna angosta la cuenta va corta, para que no se la coman los puntos suspensivos. */}
              <span className="lt-n-largo">{cuentaTareas}</span>
              <span className="lt-n-corto">
                {d.tareas!.hechas}/{d.tareas!.total}
              </span>
              {baseQue ? " · " : null}
            </>
          ) : null}
          {baseQue}
        </span>
      ) : null}
    </div>
  );
}

/** El tiempo de esta escena mientras trabaja; sólo actualiza su texto, una vez por segundo. */
function RelojEscena({ desde }: { desde: number }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    setAhora(Date.now());
    const i = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(i);
  }, [desde]);
  return <time className="lt-reloj">{mmss(ahora - desde)}</time>;
}

/** Los tres estados después de contestar (Dirección A): «Listo, ya está todo», «Falta N, sigo solo» y «Necesita tu respuesta». */
function PanelPost({
  d,
  modelo,
  angosto,
  conTeclado,
  fija,
  plegado,
  morph,
  alternar,
  alElegirOpcion,
  repetir,
}: {
  d: Trabajando;
  modelo: string;
  angosto: boolean;
  conTeclado: boolean;
  /** Plegada a la fuerza (teclado o panel abierto): no se toca. */
  fija: boolean;
  plegado: boolean;
  morph: boolean;
  alternar: () => void;
  alElegirOpcion?: (id: string) => void;
  repetir?: ReactNode;
}) {
  const id = useId();
  const quieta = !!useReducedMotion();
  const pliegue = { duration: quieta ? 0 : PLIEGUE_S, ease: SUAVE };
  const pintorFin = useMemo(() => (d.estado === "termino" ? pintorHace(Math.floor(d.desde / 1000)) : null), [d.estado, d.desde]);
  const hechos = d.estado === "termino" ? hechosDe(d, angosto ? 2 : 3) : [];
  const pregunta = d.estado === "esperando" ? juntar(d.renglones) || d.que || "" : "";
  const titulo = d.estado === "termino" ? t("trabaja.listoTodo") : d.estado === "sigue" ? tituloSigueDe(d) : t("trabaja.esperando");
  const resumenVoz = d.estado === "termino" ? [titulo, ...hechos].join(". ") : d.estado === "sigue" ? `${titulo}. ${subSigueDe(d)}` : [titulo, pregunta].filter(Boolean).join(": ");
  const sePliega = !fija;

  if (plegado) {
    return (
      <div className="lt lt-es-post" data-estado={d.estado} data-fase="casa" data-plegada="">
        <span className="lt-oculto" role="status">
          {resumenVoz}
        </span>
        <div className="lt-cab" style={{ height: `${conTeclado ? CON_TECLADO : angosto ? TALLE.celu.plegada : TALLE.pc.plegada}rem` }}>
          {sePliega ? <button type="button" className="lt-plegar" data-lt-plegar="" aria-expanded={false} aria-label={t("trabaja.ahora", { que: titulo })} onClick={alternar} /> : null}
          <div className="lt-tit">
            <Titulo d={d} plegado />
          </div>
          {pintorFin ? <RelojTiempo className="lt-reloj" pintor={pintorFin} /> : null}
          {sePliega ? <ChevronDown className="lt-chev" size={15} strokeWidth={2} aria-hidden="true" /> : null}
        </div>
      </div>
    );
  }

  return (
    <motion.div
      className="lt lt-es-post"
      data-estado={d.estado}
      data-fase="casa"
      initial={quieta ? false : { opacity: 0.92 }}
      animate={{ opacity: 1 }}
      transition={pliegue}
    >
      <span className="lt-oculto" role="status">
        {resumenVoz}
      </span>
      <div className="lt-post" id={id}>
        {sePliega ? <button type="button" className="lt-post-plegar" data-lt-plegar="" aria-expanded={true} aria-controls={id} aria-label={t("trabaja.plegar")} onClick={alternar} /> : null}
        <div className="lt-emb" data-morph={d.estado === "termino" && morph && !quieta ? "" : undefined} aria-hidden="true">
          {d.estado === "termino" ? (
            <>
              {morph && !quieta ? <LogoVivo modelo={modelo} mov="quieto" /> : null}
              <span className="lt-medallon">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </span>
            </>
          ) : (
            <>
              <LogoVivo modelo={modelo} mov="quieto" />
              <span className="lt-emb-cara" data-k={d.estado === "sigue" ? "sigue" : "mano"}>
                {d.estado === "sigue" ? <IconoSigue size={14} /> : <Hand size={14} strokeWidth={2.2} />}
              </span>
            </>
          )}
        </div>
        <div className="lt-post-cuerpo">
          <div className="lt-post-top">
            {d.estado === "sigue" ? <IconoSigue size={16} className="lt-est-ic" /> : d.estado === "esperando" ? <Hand className="lt-est-ic" size={16} strokeWidth={2.2} aria-hidden="true" /> : null}
            <p className={d.estado === "termino" ? "lt-post-tit lt-post-tit-ok" : "lt-post-tit"}>{titulo}</p>
            <span className="lt-post-der">
              {!angosto && d.estado === "termino" ? <span className="lt-pill" data-k="ok">{t("trabaja.yaPodesSeguir")}</span> : null}
              {!angosto && d.estado === "sigue" ? <span className="lt-pill" data-k="sigue">{t("trabaja.enMarcha")}</span> : null}
              {!angosto && d.estado === "esperando" && d.tareas && d.tareas.hechas > 0 ? <span className="lt-pill" data-k="aviso">{t("trabaja.hechasFalta", { hechas: d.tareas.hechas })}</span> : null}
              {pintorFin ? <RelojTiempo className="lt-reloj" pintor={pintorFin} /> : null}
              {sePliega ? <ChevronDown className="lt-chev" size={15} strokeWidth={2} aria-hidden="true" /> : null}
            </span>
          </div>
          {d.estado === "termino" && hechos.length > 0 ? (
            <ul className="lt-hechos">
              {hechos.map((linea, i) => (
                <li key={i}>
                  <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                  <span>{linea}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {d.estado === "termino" ? repetir : null}
          {d.estado === "sigue" ? <SubSigue d={d} alTocar={alternar} /> : null}
          {d.estado === "esperando" && (pregunta || d.opciones?.length) ? (
            <div className="lt-dec" data-con-ops={d.opciones?.length ? "" : undefined}>
              {pregunta ? <p className="lt-dec-preg">{pregunta}</p> : null}
              {d.opciones?.length ? (
                <div className="lt-dec-ops" role="group" aria-label={t("trabaja.opciones")}>
                  {d.opciones.map((o) => (
                    <button key={o.id} type="button" className="lt-dec-op" data-rec={o.recomendada ? "" : undefined} onClick={() => alElegirOpcion?.(o.id)}>
                      {o.texto}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </motion.div>
  );
}

/** Lo ya visto de una pregunta abierta: volver a un chat con la pregunta ya puesta la muestra quieta, sin repetir la entrada. */
const preguntasVistas = new Set<string>();

/** «Te necesita»: el logo deja de trabajar, trae la pregunta con sus opciones y espera al lado; plegada queda en un renglón. */
function PanelNecesita({
  pregunta,
  modelo,
  angosto,
  conTeclado,
  fija,
  plegado,
  alternar,
  deEntrada,
  desdeLogo,
  alLugarLogo,
  alFocoCampo,
  llegadaPlegada,
}: {
  pregunta: PreguntaEscena;
  modelo: string;
  angosto: boolean;
  conTeclado: boolean;
  fija: boolean;
  plegado: boolean;
  alternar: () => void;
  deEntrada: boolean;
  desdeLogo: Lugar | null;
  alLugarLogo: (l: Lugar | null) => void;
  alFocoCampo: (si: boolean) => void;
  llegadaPlegada: number;
}) {
  const id = useId();
  const quieta = !!useReducedMotion();
  const sede = useRef<HTMLDivElement>(null);
  const zona = useRef<HTMLDivElement>(null);
  const titulo = pregunta.total > 1 ? t("trabaja.n.esperanN", { n: pregunta.total }) : t("trabaja.n.titulo");
  const subtitulo = pregunta.total > 1 ? t("trabaja.n.esperanN", { n: pregunta.total }) : t("trabaja.n.esperando");
  const sePliega = !fija;

  // Se decide una sola vez al aparecer desplegada: volver al chat o cambiar de pregunta dentro de la tanda no repite la entrada.
  const animarRef = useRef<boolean | null>(null);
  if (!plegado && animarRef.current === null) {
    animarRef.current = debeAnimarEntrada({ clave: pregunta.clave, deEntrada, vistas: preguntasVistas, quieto: quieto() });
  }
  const animar = !plegado && !!animarRef.current && !quieta;

  useLayoutEffect(() => {
    if (plegado) {
      preguntasVistas.add(pregunta.clave);
      return;
    }
    const s = sede.current;
    const z = zona.current;
    const eraNueva = animarRef.current;
    preguntasVistas.add(pregunta.clave);
    if (s) alLugarLogo(lugarDeCasa(s));
    const anims: Animation[] = [];
    if (eraNueva && !quieto()) {
      if (desdeLogo && s?.animate) {
        const r = s.getBoundingClientRect();
        if (r.width > 0) {
          const dx = desdeLogo.x - (r.left + r.width / 2);
          const dy = desdeLogo.y - (r.top + r.height / 2);
          const sc = desdeLogo.lado / r.width;
          anims.push(
            s.animate(
              [
                { transform: `translate(${dx.toFixed(1)}px,${dy.toFixed(1)}px) scale(${sc.toFixed(3)})` },
                { transform: "translate(0px,0px) scale(1)" },
              ],
              { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" },
            ),
          );
        }
      }
      if (z && s) {
        const c = centro(s);
        const an = c ? emergerDesdeLogo(z, c) : null;
        if (an) anims.push(an);
      }
    }
    return () => {
      if (s) alLugarLogo(lugarDeCasa(s));
      anims.forEach((a) => a.cancel());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plegado]);

  if (plegado) {
    return (
      <div className="lt lt-necesita" data-estado="esperando" data-fase="casa" data-plegada="">
        <span className="lt-oculto" role="status">
          {`${titulo}: ${pregunta.titulo}`}
        </span>
        <div className="lt-cab" style={{ height: `${conTeclado ? CON_TECLADO : angosto ? TALLE.celu.plegada : TALLE.pc.plegada}rem` }}>
          {sePliega ? <button type="button" className="lt-plegar" data-lt-plegar="" aria-expanded={false} aria-label={t("trabaja.n.desplegar")} onClick={alternar} /> : null}
          <div className="lt-tit">
            <div className="lt-t" data-estado="esperando">
              <Hand className="lt-ic" strokeWidth={2.2} aria-hidden="true" />
              <b>{titulo}</b>
              {pregunta.titulo ? <span className="lt-que">{pregunta.titulo}</span> : null}
            </div>
          </div>
          {sePliega ? <ChevronDown className="lt-chev" size={15} strokeWidth={2} aria-hidden="true" /> : null}
          {llegadaPlegada > 0 ? <span key={llegadaPlegada} className="lt-nec-aviso" aria-hidden="true" /> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="lt lt-necesita" data-estado="esperando" data-fase="fuera" data-necesita="">
      <span className="lt-oculto" role="status">
        {`${titulo}: ${pregunta.titulo}`}
      </span>
      <div className="lt-nec-cab">
        {sePliega ? <button type="button" className="lt-nec-plegar" data-lt-plegar="" aria-expanded={true} aria-controls={id} aria-label={t("trabaja.n.plegar")} onClick={alternar} /> : null}
        <div className="lt-nec-sede" ref={sede} aria-hidden="true">
          {animar ? <i className="lt-nec-onda" /> : null}
          <LogoVivo modelo={modelo} mov="lento" />
          <span className="lt-nec-badge" data-quieta={animar ? undefined : ""}>
            <Hand strokeWidth={2.6} aria-hidden="true" />
          </span>
        </div>
        <div className="lt-nec-tit">
          <b>{t("trabaja.n.titulo")}</b>
          <small className="lt-nec-sub">{subtitulo}</small>
        </div>
        {sePliega ? <ChevronDown className="lt-chev" size={15} strokeWidth={2} aria-hidden="true" /> : null}
      </div>
      <div
        id={id}
        ref={zona}
        className="lt-nec-zona"
        tabIndex={-1}
        onFocusCapture={(e) => {
          if ((e.target as HTMLElement)?.classList?.contains("tp-campo")) alFocoCampo(true);
        }}
        onBlurCapture={(e) => {
          // Tocar una opción o una foto con el teclado abierto sigue siendo estar en la pregunta: si se plegara acá, el toque se perdía.
          if (!e.currentTarget.contains(e.relatedTarget)) alFocoCampo(false);
        }}
      >
        {pregunta.nodo}
      </div>
    </div>
  );
}

// ---------- el componente ----------

type Props = {
  datos: Trabajando;
  modelo: string;
  casa: RefObject<HTMLElement | null>;
  /** Ya estaba trabajando o terminado al entrar al chat: aparece de una, sin volar desde la caja ni repetir la transformación. */
  deEntrada?: boolean;
  alElegirOpcion?: (id: string) => void;
  /** La tarjeta real de la pregunta abierta (PreguntasDelChat): va adentro de «Te necesita». */
  preguntaPanel?: PreguntaEscena | null;
  /** En el celular, la persona está escribiendo o dictando en la caja: la pregunta nueva aparece plegada, sin saltar encima. */
  cajaOcupada?: boolean;
  /** Abre el chat del worker que se está viendo. */
  alAbrirWorker?: (id: string) => void;
  /** El botón para volver a ver el turno terminado (./Repeticion.tsx). */
  repetir?: ReactNode;
  /** Abre o cierra el detalle del techo (pasos, comando entero, tokens, Parar) cuando no hay workers ni fondo propios. */
  alDetalle?: () => void;
  detalleAbierto?: boolean;
  /** Hay un panel abierto junto a la caja (conectores): la escena queda en su renglón para no sacarle alto. */
  recogida?: boolean;
  /** Al chat le queda tan poco alto que la escena abierta sacaría la caja de escribir de la vista: queda en su renglón. */
  sinAlto?: boolean;
  /** Compactando (o mostrando cómo terminó): el logo es la prensa. */
  prensa?: PrensaViva | null;
  /** Lo que escucha además del turno (reacciones-logica.ts); sin esto no reacciona. */
  senales?: Senales | null;
  /** El volumen del micrófono mientras se dicta. */
  nivel?: () => number | null;
};

/** `datos` en null: no hay turno y el panel no está. Al aparecer y al irse crece y se pliega para arriba: la caja no se mueve. */
export function LogoTrabaja({ datos, ...p }: Omit<Props, "datos"> & { datos: Trabajando | null }) {
  useIdioma();
  const quieta = !!useReducedMotion();
  const seccion = useRef<HTMLElement>(null);
  useEnFaseAlVolver();
  return (
    <AnimatePresence initial={false}>
      {datos ? (
        <motion.section
          key="escena"
          ref={seccion}
          className="lt-panel"
          aria-label={t("trabaja.region")}
          initial={quieta || p.deEntrada ? false : { height: 0, opacity: 0, overflow: "hidden" }}
          animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
          exit={quieta ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0, overflow: "hidden" }}
          transition={{ duration: quieta ? 0 : PLIEGUE_S, ease: SUAVE }}
        >
          {datos.equipoArriba ? <RenglonEquipo d={datos} modelo={p.modelo} casa={p.casa} /> : <Panel datos={datos} {...p} seccion={seccion} />}
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}

/** Con los ayudantes en la franja de arriba: el logo del líder haciendo lo suyo y en qué está, en un renglón. */
function RenglonEquipo({ d, modelo, casa }: { d: Trabajando; modelo: string; casa: RefObject<HTMLElement | null> }) {
  const { verbo, resto } = d.estado === "sigue" ? { verbo: t("trabaja.esperaEquipo"), resto: null } : tituloDe(d);
  // El logo anda afuera: el de la caja se apaga, como con la escena.
  useLayoutEffect(() => {
    const n = casa.current;
    if (!n) return;
    apagar(n, true);
    return () => apagar(n, false);
  });
  return (
    <div className="lt lt-equipo" data-estado={d.estado} data-plegada="">
      <span className="lt-oculto" role="status">
        {[verbo, resto].filter(Boolean).join(" ")}
      </span>
      <div className="lt-cab" aria-hidden="true">
        <span className="lt-equipo-logo">
          <LogoVivo modelo={modelo} mov="delega" />
        </span>
        <div className="lt-tit">
          <div className="lt-t" data-estado={d.estado}>
            <b>{verbo}</b>
            {resto ? <Que>{resto}</Que> : null}
          </div>
        </div>
        <RelojEscena desde={d.desde} />
      </div>
    </div>
  );
}

const PLIEGUE_S = 0.2;
const SUAVE: [number, number, number, number] = [0.2, 0, 0, 1];

const fraseDe = (d: Pick<Trabajando, "estado" | "que" | "dicho">) => (d.dicho ? decir(d.dicho) : [t(VERBO[d.estado]), d.que].filter(Boolean).join(" "));

/**
 * Lo que se dibuja: lo del líder; con ayudantes, el equipo en su orden; o, con el líder sin turno y uno solo trabajando (o una
 * tarea de fondo), lo que hace ahora con las mismas piezas. `activo`: la escena está desplegada; si no, no se pide nada.
 */
function useConWorkers(datos: Trabajando, activo: boolean, ref: RefObject<Element | null>): Trabajando {
  const sid = useContext(SidDelChat);
  const sigue = datos.estado === "sigue";
  const corriendo = datos.workers.filter(vivoAun);
  const varios = sigue && hayEquipo(datos.workers);
  // Al pasar de dos a uno, el que terminó vuelve al logo y recién después aparece el código del que queda.
  const [habia, setHabia] = useState(varios);
  if (varios && !habia) setHabia(true);
  if (!sigue && habia) setHabia(false);
  useEffect(() => {
    if (!habia || varios) return;
    const espera = window.setTimeout(() => setHabia(false), VUELTA_MS);
    return () => window.clearTimeout(espera);
  }, [habia, varios]);
  const equipo = sigue && (varios || habia);
  const fondo = sigue && !equipo && !corriendo.length && datos.fondoSalida && sid ? { id: sid, salida: datos.fondoSalida.salida, comando: datos.fondoSalida.comando } : null;
  const hayQueVer = sigue && !equipo && (corriendo.length > 0 || !!fondo);
  // Lo de cada uno en el equipo lo pide `Delegando`, sólo para los que están a la vista.
  const vivo = useWorkerVivo(
    corriendo.map((w) => w.id),
    fondo,
    hayQueVer && activo,
    ref,
  );
  return useMemo(() => {
    // La misma clave mientras haya equipo: la escena no vuelve a entrar en cada paso del líder.
    if (equipo) return { ...datos, estado: "delegando", clave: "equipo", que: null, dicho: null, resumen: null, faltan: true, workers: enOrden(datos.workers) };
    if (datos.estado === "delegando" && datos.workers.length) return { ...datos, clave: "equipo", workers: enOrden(datos.workers) };
    if (!hayQueVer) return datos;
    // Plegada no se pide nada y queda el renglón; desplegada y sin nada que leer, lo de siempre.
    if (activo && vivo.leido && !vivo.elegido) return datos;
    const id = vivo.elegido?.id;
    const w = corriendo.find((x) => x.id === id) ?? corriendo[0];
    const escena = escenaDeWorker(vivo.elegido?.paso ?? null);
    return {
      ...escena,
      // Lo que delega el worker no son los workers de este chat: se dice en palabras (sin ellos).
      clave: `vivo:${w?.id ?? "fondo"}:${escena.clave}`,
      desde: datos.desde,
      workers: [],
      resumen: null,
      pendientes: datos.pendientes,
      vivo: { id: w?.id ?? null, nombre: w?.nombre ?? datos.fondoSalida?.que ?? "", modelo: w?.modelo ?? null },
    };
  }, [datos, vivo, activo, hayQueVer, equipo]);
}

/** Lo que la consola sabe del comando que muestra: cuántos renglones de salida llegaron y cómo terminó. */
export type SeguimientoComando = {
  clave: string;
  estado: EstadoTrabajo;
  /** El último cierre ya visto: el que había al montar es de antes y no se marca. */
  cierreId: string | null;
  renglonesLen: number;
  ultimoRenglon: string;
  renglon: number;
  resultado: ResultadoConsola;
};

export function inicioComando(d: Trabajando, clave: string): SeguimientoComando {
  const corre = d.estado === "corriendo";
  return {
    clave,
    estado: d.estado,
    cierreId: d.cierre?.id ?? null,
    renglonesLen: corre ? d.renglones.length : 0,
    ultimoRenglon: corre ? (d.renglones.at(-1)?.texto ?? "") : "",
    renglon: 0,
    resultado: null,
  };
}

export function avanzarComando(prev: SeguimientoComando, d: Trabajando, clave: string): SeguimientoComando {
  const cierreId = d.cierre?.id ?? prev.cierreId;
  const nuevo = d.cierre && d.cierre.id !== prev.cierreId ? d.cierre.como : undefined;
  const corre = d.estado === "corriendo";
  const renglonesLen = corre ? d.renglones.length : 0;
  const ultimoRenglon = corre ? (d.renglones.at(-1)?.texto ?? "") : "";
  // La misma frase sin salida después de haberla tenido es otro comando igual al anterior: no hereda su marca.
  const sigue = corre && prev.estado === "corriendo" && prev.clave === clave && !(prev.renglonesLen > 0 && !renglonesLen);
  const sube = !sigue ? 0 : renglonesLen > prev.renglonesLen ? renglonesLen - prev.renglonesLen : renglonesLen > 0 && ultimoRenglon !== prev.ultimoRenglon ? 1 : 0;
  // Sigue el mismo comando, o se acaba de salir de él: vale lo que se sabía. Uno nuevo, o ya lejos, arranca sin marca.
  const resultado = nuevo !== undefined ? nuevo : sigue || (!corre && prev.estado === "corriendo") ? prev.resultado : null;
  if (
    prev.clave === clave &&
    prev.estado === d.estado &&
    prev.cierreId === cierreId &&
    prev.renglonesLen === renglonesLen &&
    prev.ultimoRenglon === ultimoRenglon &&
    prev.resultado === resultado
  )
    return prev;
  return { clave, estado: d.estado, cierreId, renglonesLen, ultimoRenglon, renglon: prev.renglon + sube, resultado };
}

function Panel({ datos: delLider, modelo: delChat, casa, deEntrada = false, alElegirOpcion, preguntaPanel = null, cajaOcupada = false, alAbrirWorker, alDetalle, detalleAbierto = false, recogida = false, sinAlto = false, prensa = null, senales = null, nivel, repetir, seccion }: Props & { seccion: RefObject<HTMLElement | null> }) {
  useIdioma();
  const id = useId();
  const maquina = useContext(MaquinaDelChat);
  const angosto = useAngosto();
  const conTeclado = useTeclado();
  const quieta = !!useReducedMotion();
  const raiz = useRef<HTMLDivElement>(null);
  const cuerpo = useRef<HTMLDivElement>(null);
  const ax = useRef<HTMLSpanElement>(null);
  const ay = useRef<HTMLSpanElement>(null);
  const as = useRef<HTMLSpanElement>(null);
  const parada = useRef<Parada>({ x: 0, y: 0, s: 1 });
  const ultimoLugarLogo = useRef<Lugar | null>(null);
  const paseo = useRef<{ clave: string; desde: number } | null>(null);
  const sidDelChat = useContext(SidDelChat);
  const [elegida, setElegida] = useState(leerPlegada);
  const [plegadoPost, setPlegadoPost] = useState(false);
  const [focoCampo, setFocoCampo] = useState(false);
  const [plegadoNecesita, setPlegadoNecesita] = useState(() =>
    debeEmpezarPlegada({ angosto, conTeclado, cajaOcupada, recogida, capturaPildora: MODO.variante?.includes("pildora") }),
  );
  const [plegadoSuelta, setPlegadoSuelta] = useState(true);
  const [llegadaPlegada, setLlegadaPlegada] = useState(0);
  const habiaPregunta = useRef(!!preguntaPanel);
  const [abierto, setAbierto] = useState(false);
  const fija = conTeclado || recogida || sinAlto;
  // La persona la quiso abierta (la tocó o escribió en su campo): el teclado no la vuelve a tapar hasta que se abra de nuevo para la caja.
  const [pedida, setPedida] = useState(false);
  const [tecladoAntes, setTecladoAntes] = useState(conTeclado);
  if (conTeclado !== tecladoAntes) {
    setTecladoAntes(conTeclado);
    if (conTeclado && !focoCampo) setPedida(false);
  }
  if (focoCampo && !pedida) setPedida(true);
  const plegadaAhora = (elegidaAMano: boolean) => quedaPlegada({ elegida: elegidaAMano, recogida, conTeclado, focoCampo, pedida });
  const enNecesita = !!preguntaPanel && delLider.estado === "esperando";
  const necesitaAbierta = enNecesita && !plegadaAhora(plegadoNecesita);
  // Donde la poca altura ya cuenta como teclado (una ventana baja) no hay cambio que avisar: se mira el foco que va a la caja.
  useEffect(() => {
    const alFoco = (e: FocusEvent) => {
      if ((e.target as Element | null)?.closest?.(".compo .caja")) setPedida(false);
    };
    document.addEventListener("focusin", alFoco);
    return () => document.removeEventListener("focusin", alFoco);
  }, []);
  /** El toque sobre la cabecera o el renglón. Al abrir con el teclado de la caja, la caja suelta el foco (lo escrito queda). */
  const alternarNecesita = (elegidaAMano: boolean, poner: (v: boolean) => void) => () => {
    const abrir = plegadaAhora(elegidaAMano);
    poner(!abrir);
    setPedida(abrir);
    const foco = document.activeElement as HTMLElement | null;
    if (abrir && conTeclado && foco?.closest(".compo .caja")) foco.blur();
  };
  // Al llegar una pregunta nueva (cuando antes no había), decide si nace desplegada o plegada a un renglón (en el celular, plegada si escribe o dicta).
  if (!!preguntaPanel !== habiaPregunta.current) {
    habiaPregunta.current = !!preguntaPanel;
    if (preguntaPanel) {
      const plega = debeEmpezarPlegada({ angosto, conTeclado: conTeclado && !focoCampo, cajaOcupada, recogida, capturaPildora: MODO.variante?.includes("pildora") });
      setPlegadoNecesita(plega);
      setPlegadoSuelta(true);
      if (plega && !deEntrada) setLlegadaPlegada((n) => n + 1);
    } else {
      setFocoCampo(false);
    }
  }
  const estabaEnNecesita = useRef(enNecesita);
  // En «Falta N» plegada a mano (el post) no se cambia por la escena del worker: queda su renglón.
  const enPost = delLider.estado === "sigue" && (fija || plegadoPost);
  // Los ayudantes que ya estaban al abrir el chat aparecen puestos.
  const [abiertoMs] = useState(() => (delLider.workers.forEach((w) => salieron.add(claveAyudante(w.id))), Date.now()));
  const conWorkers = useConWorkers(delLider, !elegida && !fija && !plegadoPost && !enNecesita, seccion);
  const datos = enPost ? delLider : conWorkers;
  const [cola, setCola] = useState(() => colaInicial(datos, performance.now()));
  const [fase, setFase] = useState<Fase>(() => (necesitaAbierta ? "fuera" : faseInicial(datos.estado, leerPlegada() || conTeclado || recogida, deEntrada)));
  const [vuelo, setVuelo] = useState<Vuelo | null>(null);
  const vioTrabajar = useRef(esTrabajando(datos.estado));

  // Al contestar la pregunta, la escena vuelve a trabajar en el acto (sin esperar MINIMO_MS de la cola).
  useEffect(() => {
    if (estabaEnNecesita.current && !enNecesita) setCola(colaInicial(datos, performance.now()));
    estabaEnNecesita.current = enNecesita;
  }, [enNecesita, datos]);

  const d = cola.visible;
  const clave = claveEscena(d);
  const post = !esTrabajando(d.estado);
  const modelo = d.vivo?.modelo ?? delChat;
  const enVivo = !!d.vivo;
  const talle = TALLE[angosto ? "celu" : "pc"];
  const px = rem();
  const lh = talle.lh * px;
  const entran = useSyncExternalStore(
    alCambiarVentana,
    useCallback(() => renglonesQueEntran(typeof innerHeight === "number" ? innerHeight : 900, lh), [lh]),
  );
  const plegada = elegida || fija;
  // Sin nada que mostrar, un renglón. Al vaciarse aguanta un rato con lo último; con contenido (o la escena de un worker) crece en el acto.
  const lleno = !!d.vivo || hayQueMostrar(d);
  const [vacia, setVacia] = useState(() => !lleno);
  const ultima = useRef<Trabajando | null>(null);
  if (post || d.vivo) ultima.current = null;
  else if (lleno) ultima.current = d;
  const debeVacia = post ? true : lleno ? false : vacia;
  if (debeVacia !== vacia) setVacia(debeVacia);
  useEffect(() => {
    if (lleno || vacia || post) return;
    const espera = window.setTimeout(() => setVacia(true), ESPERA_ACHICAR_MS);
    return () => window.clearTimeout(espera);
  }, [lleno, vacia, post]);
  const chica = !plegada && !lleno && vacia;
  /** Lo anterior, que sigue a la vista mientras todavía no se achica. */
  const sostenida = !lleno && !vacia ? ultima.current : null;
  const mostrada = sostenida ?? d;
  // La escena de un worker y los estados de después del turno no reaccionan.
  const oye = post || d.vivo || d.faltan ? null : senales;
  useUmbrales(oye?.novedad ?? 0);
  const golpe = delLider.golpe ?? null;
  const rea = oye ? reaccion(d.estado, golpe, oye, Date.now()) : SIN_REACCION;
  const mira = rea.nota?.tipo === "escucha";
  const todas = filasDe(talle, abierto, entran);
  // El renglón de la reacción sale de la escena: el panel mide lo mismo. Con el equipo va en el título, que nadie quede afuera.
  const equipo = mostrada.estado === "delegando" && mostrada.workers.length > 0;
  const filas = rea.nota && !plegada && !chica && !equipo ? todas - 1 : todas;
  const m: Medidas = { angosto, px, lh, tam: talle.logo * px, filas, alto: filas * lh };

  const sePliega = !fija;
  const alternar = () => {
    guardarPlegada(!elegida);
    setElegida(!elegida);
  };

  if (esTrabajando(d.estado)) vioTrabajar.current = true;
  // Al entrar a un estado post-turno nuevo, vuelve desplegado.
  useEffect(() => {
    if (post) setPlegadoPost(false);
  }, [post, d.estado, d.clave]);

  // El mínimo en pantalla se cuenta desde que la escena se dibujó, no desde que se pidió.
  useLayoutEffect(() => void (cola.entro = performance.now()), [clave]);
  useEffect(() => setCola((c) => recibir(c, datos, performance.now(), quieta)), [datos, quieta]);
  useEffect(() => {
    if (quieta) return;
    const ms = falta(cola, performance.now());
    if (ms === null) return;
    // Un timer corta los decimales y puede sonar un instante antes del mínimo: vale como cumplido, o la escena nueva no entraría nunca.
    const cumplido = cola.entro + MINIMO_MS;
    const espera = window.setTimeout(() => setCola((c) => avanzar(c, Math.max(performance.now(), cumplido))), ms);
    return () => window.clearTimeout(espera);
  }, [cola, quieta]);
  useEffect(() => {
    if (!cola.anterior) return;
    const espera = window.setTimeout(() => setCola(olvidarAnterior), quieto() ? 0 : SALIDA_MS);
    return () => window.clearTimeout(espera);
  }, [cola.anterior]);
  // «Ver más» dura lo que el turno.
  useEffect(() => {
    if (post) setAbierto(false);
  }, [post]);

  // La imagen que mira llega a su marco: desde su miniatura, si se ve, o desde la mano del logo. Una vez por imagen, y la que ya
  // estaba al abrir el chat está puesta.
  const yaPuesta = useRef(deEntrada && d.estado === "mirando" ? d.imagen : null);
  useLayoutEffect(() => {
    const ruta = d.estado === "mirando" ? d.imagen : null;
    const marco = cuerpo.current?.querySelector<HTMLElement>(":scope > .lt-sw:not([data-sale]) .lt-foto");
    const vista = ruta ? `imagen:${sidDelChat}:${ruta}` : null;
    if (!ruta || !vista || !marco || yaVisto.has(vista) || ruta === yaPuesta.current || quieto()) return;
    // La mano se anota ahora: el logo todavía no salió para este lugar.
    const mano = centro(as.current?.querySelector(".lt-as-caja"));
    const traer = () => {
      const panel = seccion.current;
      if (!panel || yaVisto.has(vista)) return;
      yaVisto.add(vista);
      traerImagen(marco, miniaturaALaVista(ruta, panel), mano);
    };
    const img = marco.querySelector("img");
    if (img?.complete) return traer();
    // Todavía se está leyendo: viaja cuando hay algo que mostrar.
    marco.addEventListener("load", traer, { capture: true, once: true });
    return () => marco.removeEventListener("load", traer, { capture: true });
  }, [clave, plegada, chica]);

  // Dónde va el logo: se calcula con lo que ya se dibujó. El viaje entre paradas lo hacen las transiciones del CSS.
  const medidas = `${m.lh}:${m.tam}:${filas}:${angosto}:${plegada}:${post}:${mira}:${chica}:${claveEscena(mostrada)}`;
  const reponer = useRef(() => {});
  /** Si la última parada fue la del equipo y cuándo termina de llegar. */
  const llegada = useRef({ equipo: false, llega: 0 });
  useLayoutEffect(() => {
    const r = raiz.current;
    const c = cuerpo.current;
    const escena = c?.querySelector<HTMLElement>(":scope > .lt-sw:not([data-sale])");
    // En un renglón, el logo va en él, adelante de lo que hace.
    const cab = chica ? r?.querySelector<HTMLElement>(":scope > .lt-cab") : null;
    if (!post && !plegada && r && cab) {
      const o = dentro(cab, r);
      parada.current = { x: o.x + m.tam / 2, y: o.y + (talle.plegada * m.px) / 2, s: 1 };
      llegada.current = { equipo: false, llega: 0 };
      reponer.current = () => {};
      r.removeAttribute("data-clavado");
      r.style.setProperty("--lt-viaje", "420ms");
      ax.current!.style.transform = `translateX(${parada.current.x}px)`;
      ay.current!.style.transform = `translateY(${parada.current.y}px)`;
      as.current!.style.transform = "scale(1)";
      return;
    }
    if (post || plegada || chica || !r || !c || !escena) return;
    let origen: Punto;
    const poner = () => {
      origen = dentro(c, r);
      const plan = planear(r, escena, c, mostrada, m, mira);
      const equipo = conEquipo(mostrada);
      const antes = llegada.current;
      const ahora = performance.now();
      // Ya quieto con el equipo, una medida nueva no es un viaje: cambia en el mismo cuadro que los hilos.
      const clavar = equipo && antes.equipo && ahora >= antes.llega;
      r.toggleAttribute("data-clavado", clavar);
      const igual = antes.equipo && plan.fin.x === parada.current.x && plan.fin.y === parada.current.y;
      llegada.current = { equipo, llega: clavar || !r.hasAttribute("data-listo") ? 0 : igual ? antes.llega : ahora + plan.viaje };
      parada.current = plan.fin;
      r.style.setProperty("--lt-viaje", `${plan.viaje}ms`);
      ax.current!.style.transform = `translateX(${plan.fin.x}px)`;
      ay.current!.style.transform = `translateY(${plan.fin.y}px)`;
      as.current!.style.transform = `scale(${plan.fin.s})`;
      return plan;
    };
    const plan = poner();
    reponer.current = () => {
      const o = dentro(c, r);
      if (o.x !== origen.x || o.y !== origen.y) poner();
    };
    if (!plan.recorrido || quieto()) return;
    const k = `${claveEscena(mostrada)}:${mostrada.renglones.length > 0}`;
    if (paseo.current?.clave !== k) paseo.current = { clave: k, desde: performance.now() };
    const ps = plan.recorrido;
    const ult = ps[ps.length - 1]!;
    const total = ult.t + ult.dur;
    const pasar = (n: HTMLElement, eje: "x" | "y", css: (v: number) => string) => {
      let antes = ps[0]![eje];
      const cuadros: Keyframe[] = [{ offset: 0, transform: css(antes) }];
      ps.forEach((p, i) => {
        if (!i) return;
        cuadros.push({ offset: p.t / total, transform: css(antes), easing: "cubic-bezier(.35,0,.1,1)" });
        antes = p[eje];
        cuadros.push({ offset: Math.min(p.t + p.dur, ps[i + 1]?.t ?? total) / total, transform: css(antes) });
      });
      cuadros.push({ offset: 1, transform: css(antes) });
      const an = n.animate(cuadros, { duration: total });
      an.currentTime = performance.now() - paseo.current!.desde;
      return an;
    };
    const anims = [pasar(ax.current!, "x", (v) => `translateX(${v}px)`), pasar(ay.current!, "y", (v) => `translateY(${v}px)`)];
    return () => anims.forEach((a) => a.cancel());
  }, [d, medidas]);

  // Lo de arriba de la escena cambia de alto de a poco (el renglón del título al desplegar, o al pasar a la escena de un
  // worker): se vuelve a medir en ese mismo cuadro, o el logo queda parado donde estaba antes.
  useLayoutEffect(() => {
    const r = raiz.current;
    if (post || plegada || !r || typeof ResizeObserver !== "function") return;
    const ojo = new ResizeObserver(() => reponer.current());
    for (const n of [r, r.querySelector(".lt-cab"), cuerpo.current]) if (n) ojo.observe(n);
    return () => ojo.disconnect();
  }, [post, plegada, enNecesita, chica]);

  // La primera parada se pone sin transición: el logo no cruza la escena desde la esquina. Al volver a desplegar, igual.
  useEffect(() => {
    if (post || plegada) {
      llegada.current = { equipo: false, llega: 0 };
      return raiz.current?.removeAttribute("data-listo");
    }
    const espera = window.setTimeout(() => raiz.current?.setAttribute("data-listo", ""), 30);
    return () => window.clearTimeout(espera);
  }, [post, plegada]);

  // Plegada por elección o por el teclado, o en un estado post-turno, el logo vuelve a la caja.
  const sinEscena = elegida || fija;
  // Con la pregunta abierta en «Te necesita», el logo queda afuera esperando al lado; plegada, vuelve a la caja.
  useEffect(
    () =>
      setFase((f) =>
        enNecesita ? (necesitaAbierta ? "fuera" : "casa") : enVivo ? (sinEscena ? "casa" : "fuera") : alCambiar(f, post, sinEscena),
      ),
    [post, sinEscena, enVivo, enNecesita, necesitaAbierta],
  );

  // Recuerda el último lugar visible del logo (en escena o en la caja) para pasar sin saltos a «Te necesita».
  useLayoutEffect(() => {
    if (enNecesita) return;
    const cajaLogo = !post && !plegada && fase === "fuera" ? as.current?.querySelector<HTMLElement>(".lt-as-caja") ?? null : casa.current;
    const l = lugarDeCasa(cajaLogo);
    if (l) ultimoLugarLogo.current = l;
  });

  /** Dónde para el logo con el panel ya desplegado: mientras crece o se pliega, lo que no se mueve es el borde de abajo. */
  const lugarDeEscena = (): Lugar | null => {
    const r = raiz.current?.parentElement?.getBoundingClientRect();
    if (!r) return null;
    const p = parada.current;
    const alto = chica ? talle.plegada * m.px : (talle.cab + talle.pie) * m.px + todas * m.lh;
    return { x: r.left + p.x, y: r.bottom - alto + p.y, lado: m.tam * p.s };
  };

  // Cada tramo del viaje. Depende sólo de la fase, así volver a correrlo no lo deja a mitad de camino.
  useEffect(() => {
    setVuelo(null);
    if (fase === "casa" || fase === "fuera") return;
    const seguir = () => setFase(alLlegar);
    if (quieto()) {
      setFase(fase === "sale" ? "fuera" : "casa");
      return;
    }
    const ida = fase === "sale";
    const puntas = [lugarDeCasa(casa.current), lugarDeEscena()];
    const [de, a] = ida ? puntas : puntas.reverse();
    if (de && a) setVuelo({ de, a, ms: ida ? VUELO_IDA_MS : VUELO_VUELTA_MS });
    else seguir();
  }, [fase]);

  // Al aterrizar, el logo de la caja lo acusa: crece un poco y vuelve.
  const venia = useRef(fase);
  useEffect(() => {
    if (venia.current === "vuelve" && fase === "casa" && !quieto()) casa.current?.animate?.([{ transform: "scale(1)" }, { transform: "scale(1.18)", offset: 0.5 }, { transform: "scale(1)" }], { duration: 220 });
    venia.current = fase;
  }, [fase]);

  // El logo de la caja se apaga mientras anda afuera (sólo opacidad: la caja no se mueve). Sin dependencias: si la caja lo redibujó, se vuelve a apagar.
  const apagada = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const n = casa.current;
    if (apagada.current && apagada.current !== n) apagar(apagada.current, false);
    apagada.current = n;
    if (n) apagar(n, necesitaAbierta || (!enNecesita && fase !== "casa" && !enVivo));
  });
  useLayoutEffect(
    () => () => {
      if (apagada.current) apagar(apagada.current, false);
    },
    [],
  );

  // Seguimiento real de comandos (renglones nuevos y resultado bien/falla) y forma del logo (cerebro / consola / logo).
  const [cmdEstado, setCmdEstado] = useState<SeguimientoComando>(() => inicioComando(d, clave));
  const cmd = avanzarComando(cmdEstado, d, clave);
  if (cmd !== cmdEstado) setCmdEstado(cmd);
  const trabajando = !post && !plegada && (fase === "fuera" || fase === "despide");
  const movActual: Mov = trabajando && !mira && !d.faltan && rea.titulo !== "trabado" ? movDe(d.estado) : "quieto";
  const resConsola: ResultadoConsola = mira || rea.titulo === "trabado" ? null : cmd.resultado;
  const prensando = !!prensa && prensa.fase !== "logo";
  const { forma: formaLogo, alFin: alFinLogo } = useFormaLogo(movActual, resConsola, deEntrada, prensando);
  const prensaLogo = useDesde(prensa ?? SIN_PRENSA, formaLogo.tipo);

  // Precargar cerebro y consola de esta empresa mientras trabaja (nunca en reposo ni plegado).
  const empresaChat = empresaDe(modelo);
  useEffect(() => {
    if (post || plegada) return;
    void precargarCerebro(empresaChat, "chico");
    void precargarConsola(empresaChat, "chico");
  }, [empresaChat, post, plegada]);

  // Las reacciones mueven al logo donde esté: en la escena o, plegada, en la caja. Una vez cada una.
  // Si la consola ya se sacude porque falló ese comando, no se suma la sacudida del logo: una sola.
  // Se mira lo del líder y no lo de la escena, que puede llegar un cuadro después que el golpe.
  const reacciona = useRef<HTMLSpanElement>(null);
  const voz = useRef<HTMLSpanElement>(null);
  const logoDeAhora = (dentro: HTMLElement | null) => (plegada ? casa.current : dentro);
  const golpeNuevo = oye && golpe ? `${golpe.tipo}:${golpe.id}` : null;
  const sacudeConsola = !plegada && formaLogo.tipo === "consola" && delLider.cierre?.como === "falla" && delLider.cierre.id === golpe?.id;
  useEffect(() => {
    if (!golpeNuevo || yaVisto.has(golpeNuevo)) return;
    yaVisto.add(golpeNuevo);
    const fallo = golpeNuevo.startsWith("fallo");
    if (fallo && sacudeConsola) return;
    if (!quieto()) logoDeAhora(reacciona.current)?.animate?.(fallo ? SACUDIDA : FESTEJO, { duration: fallo ? 900 : 800, easing: "ease-in-out" });
  }, [golpeNuevo, sacudeConsola]);
  const iba = useRef(rea.rapido);
  useEffect(() => {
    if (rea.rapido && !iba.current && !quieto()) logoDeAhora(reacciona.current)?.animate?.(ENVION, { duration: 500 });
    iba.current = rea.rapido;
  }, [rea.rapido]);
  // Late con la voz: se lee el volumen sólo mientras se graba con la escena trabajando.
  const late = rea.nota?.tipo === "escucha" && rea.nota.como === "habla";
  useEffect(() => {
    if (!late || !nivel || quieta) return;
    const n = logoDeAhora(voz.current);
    if (!n?.animate) return;
    // Una animación en pausa que se corre a mano. Escribir el `style` en cada nivel recalculaba toda la columna del chat (sus
    // `:has` y lo que va anclado: 24 recálculos y 12 layouts por segundo); esto toca sólo al logo.
    const pulso = n.animate([{ transform: "scale(1)" }, { transform: `scale(${VOZ_TOPE})` }], { id: "lt-voz", duration: 1000, fill: "both" });
    pulso.pause();
    let antes = 0;
    const reloj = window.setInterval(() => {
      const v = nivel();
      const momento = v === null || !document.hasFocus() ? 0 : Math.round(((escalaVoz(v) - 1) / (VOZ_TOPE - 1)) * 1000);
      if (momento !== antes) pulso.currentTime = antes = momento;
    }, 110); // En escalones: con una transición entre valores, el estilo se recalculaba en cada cuadro (46 por segundo).
    return () => {
      window.clearInterval(reloj);
      pulso.cancel();
    };
  }, [late, nivel, quieta, plegada]);

  // De mano en mano (manos.ts). Lo mandado entra al logo, donde esté; si recién sale de la caja, donde va a aterrizar.
  useEffect(() => {
    if (!sidDelChat || !envioPendiente(sidDelChat)) return;
    // Un cuadro después: con el teclado abierto, el logo de la cabecera se dibuja recién con el turno ya empezado (se lo espera
    // unos cuadros; si no llega, entra al renglón de la escena).
    let cuadro = 0;
    let esperas = 8;
    const salir = () => {
      const e = envioPendiente(sidDelChat);
      if (!e) return;
      if (quieto()) return envioTomado(sidDelChat);
      const cabecera = conTeclado ? document.querySelector(".lch-cabecera") : null;
      if (conTeclado && !cabecera && esperas-- > 0) return void (cuadro = requestAnimationFrame(salir));
      const destino = destinoDelMensaje({ teclado: conTeclado, hayCabecera: !!cabecera, plegada: plegada || (post && plegadoPost), post, fase, deOtro: enVivo });
      if (!destino) return;
      const panel = raiz.current ?? seccion.current;
      const a = destino === "cabecera" ? centro(cabecera) : destino === "escena" ? lugarDeEscena() : (centro(panel?.querySelector(".lt-cab .lt-ic, .lt-post .lt-ic")) ?? centro(casa.current));
      if (!a) return;
      envioTomado(sidDelChat);
      volarPapel({
        texto: e.texto ?? t("trabaja.m.imagen"),
        clase: "lt-papel-mensaje",
        de: e.de,
        apoyado: true,
        a,
        ms: duracion(destino, VUELO_IDA_MS),
        // El logo lo acusa al recibirlo.
        alLlegar: () => void (destino === "cabecera" ? cabecera : (voz.current ?? casa.current))?.animate?.([{ transform: "scale(1)" }, { transform: "scale(1.28)", offset: 0.45 }, { transform: "scale(1)" }], { duration: 240, composite: "add" }),
      });
    };
    cuadro = requestAnimationFrame(salir);
    return () => cancelAnimationFrame(cuadro);
  }, [sidDelChat, fase, clave, plegada, post]);

  // Lo que terminó de escribir se va, con su nombre, al renglón del hilo de pasos.
  const antesEscena = useRef(d);
  useLayoutEffect(() => {
    const antes = antesEscena.current;
    antesEscena.current = d;
    const g = seGuardo(antes, d);
    const panel = seccion.current;
    if (!g || plegada || !panel || quieto()) return;
    const renglon = raiz.current?.querySelector(".lt-pluma .lt-fila[data-k='mas'] .lt-txt") ?? raiz.current?.querySelector(".lt-cab");
    const r = renglon?.getBoundingClientRect();
    if (!r) return;
    // En el cuadro siguiente: el paso ya terminado tiene que estar dibujado en la conversación.
    requestAnimationFrame(() => {
      const a = lugarDelPaso(g.id, panel);
      if (a) volarPapel({ texto: g.archivo, hecho: true, clase: "lt-papel-paso", de: { x: r.left, y: r.top }, a, ms: 560 });
    });
  }, [d]);

  // Un worker que vuelve: el logo grande lo recibe con un golpecito.
  const vueltos = d.workers.filter((w) => w.volvio || w.fallo).length;
  const antes = useRef(vueltos);
  useEffect(() => {
    if (vueltos > antes.current && !quieto()) {
      const s = parada.current.s;
      as.current?.animate([{ transform: `scale(${s})` }, { transform: `scale(${s * 1.22})`, offset: 0.3 }, { transform: `scale(${s})` }], { duration: 350, delay: 560 });
    }
    antes.current = vueltos;
  }, [vueltos]);

  if (enNecesita && preguntaPanel) {
    return (
      <PanelNecesita
        pregunta={preguntaPanel}
        modelo={modelo}
        angosto={angosto}
        conTeclado={conTeclado}
        fija={recogida}
        plegado={plegadaAhora(plegadoNecesita)}
        alternar={alternarNecesita(plegadoNecesita, setPlegadoNecesita)}
        deEntrada={deEntrada && !vioTrabajar.current}
        desdeLogo={ultimoLugarLogo.current}
        alLugarLogo={(l) => {
          if (l) ultimoLugarLogo.current = l;
        }}
        alFocoCampo={setFocoCampo}
        llegadaPlegada={llegadaPlegada}
      />
    );
  }

  if (post) {
    return (
      <>
        <PanelPost
          d={d}
          modelo={modelo}
          angosto={angosto}
          conTeclado={conTeclado}
          fija={fija}
          plegado={plegadoPost || fija}
          morph={vioTrabajar.current && !deEntrada}
          alternar={() => setPlegadoPost((v) => !v)}
          alElegirOpcion={alElegirOpcion}
          repetir={repetir}
        />
        {vuelo ? <Viajero vuelo={vuelo} modelo={modelo} tam={m.tam} alLlegar={() => setFase(alLlegar)} /> : null}
      </>
    );
  }

  const escenas = cola.anterior && esTrabajando(cola.anterior.estado) && claveEscena(cola.anterior) !== clave ? [cola.anterior, d] : [d];
  const pliegue = { duration: quieta ? 0 : PLIEGUE_S, ease: SUAVE };
  const cara: Cara = !trabajando || formaLogo.tipo !== "logo" ? null : mira ? "ojo" : caraDe(d);
  const tituloVivo = d.vivo || d.faltan ? tituloSigueDe(d) : null;
  const conFoto = mostrada.estado === "mirando" && !!mostrada.imagen && !plegada && !chica;
  const nota = rea.nota ? textoNota(rea.nota, conFoto && angosto) : null;
  const paso = fraseDe(d);
  // Plegada o en un renglón no hay lugar abajo: la reacción va en el del título.
  const enTitulo = (plegada || chica || equipo) && nota ? nota : null;
  // Con lo anterior sostenido no entra una escena vacía ni se va otra: queda eso, sin volver a animarse.
  const enCuerpo = sostenida ? [sostenida] : escenas.filter((e) => e === d || hayQueMostrar(e));
  const dicho = tituloVivo ?? (rea.titulo ? t(`trabaja.r.${rea.titulo}`) : [t(VERBO[d.estado]), d.que].filter(Boolean).join(" "));
  const titulos = enTitulo ? (
    <div className="lt-tit" aria-hidden="true">
      <div className="lt-t" data-estado="nota" data-nota={rea.nota!.tipo}>
        {(() => {
          const I = iconoNota(rea.nota!);
          return <I className="lt-ic" strokeWidth={2.2} aria-hidden="true" />;
        })()}
        <b>{enTitulo.titulo}</b>
        <span className="lt-que">{enTitulo.detalle}</span>
      </div>
    </div>
  ) : rea.titulo ? (
    <div className="lt-tit" aria-hidden="true">
      <TituloQuieto tipo={rea.titulo} desde={oye!.novedad} que={paso} plegado={plegada} />
    </div>
  ) : (
    <div className="lt-tit" aria-hidden="true">
      {escenas.map((e) => (
        <div key={claveEscena(e)} className="lt-sw" data-sale={e !== d ? "" : undefined}>
          <Titulo d={e} plegado={plegada} />
        </div>
      ))}
    </div>
  );
  const estilo = conVar({ "--lt-cab": `${talle.cab}rem`, "--lt-lh": `${talle.lh}rem`, "--lt-tam": `${talle.logo}rem`, "--lt-filas": todas });
  return (
    <div className="lt" ref={raiz} style={estilo} data-estado={d.estado} data-fase={fase} data-abierto={abierto ? "" : undefined} data-plegada={plegada ? "" : undefined} data-chica={chica ? "" : undefined} data-vivo={d.vivo ? "" : undefined} data-nota={nota && !plegada && !chica && !equipo ? "" : undefined} data-reaccion={rea.titulo ?? undefined} data-mira={mira ? "" : undefined} data-foto={conFoto ? "" : undefined}>
      <span className="lt-oculto" role="status">
        {nota ? `${dicho}. ${nota.titulo}: ${nota.detalle}` : dicho}
      </span>
      {/* El alto del renglón y el de la escena van con el mismo reloj: la suma sólo crece o sólo baja. */}
      <motion.div className="lt-cab" initial={false} animate={{ height: (!plegada ? (d.vivo ? talle.vivoCab : chica ? talle.plegada : talle.cab) : conTeclado ? CON_TECLADO : talle.plegada) * px }} transition={pliegue}>
        {/* Todo el renglón se toca; «Ver más» y «Detalle» quedan por encima. */}
        {sePliega && !chica ? <button type="button" className="lt-plegar" data-lt-plegar="" aria-expanded={!plegada} aria-controls={plegada ? undefined : id} aria-label={t("trabaja.ahora", { que: dicho })} onClick={alternar} /> : null}
        {tituloVivo ? (
          <div className="lt-tit" aria-hidden="true">
            <div className="lt-t" data-estado="sigue">
              <IconoSigue className="lt-ic" size={14} />
              <b>{tituloVivo}</b>
            </div>
          </div>
        ) : (
          titulos
        )}
        {!plegada && !chica && (abierto || hayMas(mostrada, talle)) ? (
          <button type="button" className="lt-mas" data-lt-mas="" aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto((v) => !v)}>
            {t(abierto ? "trabaja.verMenos" : "trabaja.verMas")}
          </button>
        ) : null}
        {alDetalle ? (
          <button type="button" className="lt-mas" data-lt-detalle="" aria-expanded={detalleAbierto} onClick={alDetalle}>
            {t(detalleAbierto ? "trabaja.ocultarDetalle" : "trabaja.detalle")}
          </button>
        ) : null}
        {rea.rapido && !(plegada && angosto) ? (
          <span className="lt-rapido">
            <ChevronsRight size={14} strokeWidth={2.4} aria-hidden="true" />
            {t("trabaja.r.rapido")}
          </span>
        ) : null}
        <RelojEscena desde={d.desde} />
        {sePliega && !chica ? <ChevronDown className="lt-chev" size={15} strokeWidth={2} aria-hidden="true" /> : null}
      </motion.div>
      <AnimatePresence initial={false}>
        {plegada || chica ? null : (
          <motion.div
            key="cuerpo"
            className="lt-hueco"
            id={id}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: todas * m.lh + (d.vivo ? talle.quien : talle.pie) * px, opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={pliegue}
          >
            {d.vivo ? (
              <div className="lt-quien" style={{ height: `${talle.quien}rem` }}>
                {d.vivo.id && alAbrirWorker ? (
                  <button type="button" className="lt-quien-n" data-lt-worker="" title={d.vivo.nombre} aria-label={t("trabaja.abrirWorker", { nombre: d.vivo.nombre })} onClick={() => alAbrirWorker(d.vivo!.id!)}>
                    <span>{d.vivo.nombre}</span>
                  </button>
                ) : (
                  <span className="lt-quien-n" title={d.vivo.nombre}>
                    {d.vivo.nombre}
                  </span>
                )}
                {titulos}
              </div>
            ) : null}
            {/* Las imágenes de un worker de otra máquina se leen en la suya. */}
            <MaquinaDelChat.Provider value={d.vivo?.id?.includes(":") ? d.vivo.id.slice(0, d.vivo.id.indexOf(":")) : maquina}>
            <div className="lt-cuerpo" ref={cuerpo}>
              {enCuerpo.map((e) => (
                <div key={claveEscena(e)} className="lt-sw" data-estado={e.estado} data-sale={e !== mostrada ? "" : undefined} inert={e !== d}>
                  <Escena d={e} m={m} conFallo={rea.nota?.tipo === "fallo"} activo={e === d} abiertoMs={abiertoMs} />
                </div>
              ))}
              {nota && !equipo
                ? (() => {
                    const I = iconoNota(rea.nota!);
                    return (
                      <p key={claveNota(rea.nota!)} className="lt-nota" data-tipo={rea.nota!.tipo} aria-hidden="true">
                        {/* Con `key`: al pasar de un paso a otro el texto nuevo aparece, sin que se mueva nada. */}
                        <I key={`i:${nota.titulo}`} strokeWidth={2.4} />
                        <b key={nota.titulo}>{nota.titulo}</b>
                        <span key={nota.detalle}>{nota.detalle}</span>
                      </p>
                    );
                  })()
                : null}
            </div>
            </MaquinaDelChat.Provider>
          </motion.div>
        )}
      </AnimatePresence>
      <span className="lt-actor" aria-hidden="true">
        <span ref={ax} className="lt-ax">
          <span ref={ay} className="lt-ay">
            <span ref={as} className="lt-as">
              {/* `data-lt-agarra`: de acá lo agarra y reacciona un aviso que llega (avisos-llegada.ts). */}
              <span className="lt-as-caja" data-lt-agarra="">
                <span ref={reacciona} className="lt-reacciona">
                  <span ref={voz} className="lt-voz">
                    {prensando ? (
                      <span className="lt-logo">
                        <LogoPrensa empresa={empresaChat} tam="chico" prensa={prensaLogo} />
                      </span>
                    ) : (
                      <LogoVivo modelo={modelo} mov={movActual} tam="chico" renglon={cmd.renglon} resultado={resConsola} deEntrada={deEntrada} forma={formaLogo} alFin={alFinLogo} />
                    )}
                    {prensando ? null : <CaraDelLogo cara={cara} />}
                  </span>
                </span>
              </span>
            </span>
          </span>
        </span>
      </span>
      {vuelo ? <Viajero vuelo={vuelo} modelo={modelo} tam={m.tam} alLlegar={() => setFase(alLlegar)} /> : null}
      {preguntaPanel ? (
        <div className="lt-nec-suelta">
          <PanelNecesita
            pregunta={preguntaPanel}
            modelo={modelo}
            angosto={angosto}
            conTeclado={conTeclado}
            fija={recogida}
            plegado={plegadaAhora(plegadoSuelta)}
            alternar={alternarNecesita(plegadoSuelta, setPlegadoSuelta)}
            deEntrada
            desdeLogo={null}
            alLugarLogo={() => {}}
            alFocoCampo={setFocoCampo}
            llegadaPlegada={0}
          />
        </div>
      ) : null}
    </div>
  );
}
