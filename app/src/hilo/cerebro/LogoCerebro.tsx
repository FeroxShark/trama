// El logo de la empresa que se hace cerebro mientras el modelo piensa: las partes del propio logo se curvan y son los pliegues.
// Ocupa el 100 % de la caja donde lo pongan. Cada cerebro se arma una sola vez por empresa y tamaño (dos o tres imágenes SVG que
// comparten todas las copias) y sólo cuando se va a ver; cada copia son tres nodos. Es decorativo: la palabra del estado la dice
// quien lo use.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { latir } from "../../barra/latido";
import { DEGRADE_GEMINI, G_GOOGLE, Logo, NARANJA_CLAUDE, TRAZO_CLAUDE, TRAZO_GEMINI, TRAZO_OPENAI } from "../Logos";
import type { Empresa } from "../modelos";
import { dibujarTiras, type Datos, type Marca, type Tam } from "./figura";
import "./cerebro.css";

export type EstadoCerebro = "logo" | "entra" | "piensa" | "sale" | "vuelve";

export const DATOS: Datos = { claude: TRAZO_CLAUDE, gemini: TRAZO_GEMINI, gpt: TRAZO_OPENAI, google: G_GOOGLE, naranja: NARANJA_CLAUDE, degrade: DEGRADE_GEMINI };
export const MARCAS: Record<Empresa | "agy", Marca> = { agy: "agy", anthropic: "claude", google: "gemini", openai: "gpt", grok: "grok", opencode: "opencode", local: "local", ollama: "ollama", dsh: "dsh" };
/** Las tres animaciones de una vez: de qué cuadro a cuál (de los 14), cuántos escalones y cuánto duran. `sale` saltea uno de por medio. */
export const UNA_VEZ = {
  entra: { de: 0, a: 13, pasos: 14, ms: 1120 },
  sale: { de: 12, a: 0, pasos: 7, ms: 560 },
  vuelve: { de: 13, a: 0, pasos: 14, ms: 1120 },
} as const;
const enCuadro = (i: number) => `translateX(${(-100 * i) / 14}%)`;

// ---------- las imágenes compartidas ----------
export type Capas = { color?: string; tinta?: string };
type Armado = { ent: Capas; vida: Capas };
const armados = new Map<string, Armado>();
const pedidos = new Map<string, Promise<Armado>>();
let cola: Promise<unknown> = Promise.resolve();

export async function imagen(svg: string | null): Promise<string | undefined> {
  if (!svg) return undefined;
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  const img = new Image();
  img.src = url;
  await img.decode();
  return url;
}
const capas = async (c: { color: string | null; tinta: string | null }): Promise<Capas> => ({ color: await imagen(c.color), tinta: await imagen(c.tinta) });

/** De a uno y cada uno en su propia tarea: varios pedidos juntos no traban la ventana. La usa también la consola. */
export function enCola<T>(hacer: () => Promise<T>): Promise<T> {
  const p = cola.then(() => new Promise((r) => setTimeout(r))).then(hacer);
  cola = p.catch(() => {});
  return p;
}

function armar(marca: Marca, tam: Tam): Promise<Armado> {
  const clave = `${marca} ${tam}`;
  let p = pedidos.get(clave);
  if (!p) {
    p = enCola(async () => {
      const t = dibujarTiras(marca, tam, DATOS);
      const a = { ent: await capas(t.ent), vida: await capas(t.vida) };
      armados.set(clave, a);
      return a;
    });
    p.catch(() => pedidos.delete(clave));
    pedidos.set(clave, p);
  }
  return p;
}

/** Arma el cerebro de una empresa antes de que haga falta. */
export function precargarCerebro(empresa: Empresa | "agy", tam: Tam): Promise<void> {
  return armar(MARCAS[empresa], tam).then(() => {});
}

// ---------- menos movimiento (el sistema o `body.quieto`) ----------
const medio = () => (typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null);
export const sinMovimiento = () => !!medio()?.matches || document.body.classList.contains("quieto");
const oyentes = new Set<() => void>();
let soltar: (() => void) | null = null;
export function suscribirQuieto(f: () => void) {
  oyentes.add(f);
  if (!soltar) {
    const avisar = () => oyentes.forEach((o) => o());
    const m = medio();
    m?.addEventListener("change", avisar);
    const o = new MutationObserver(avisar);
    o.observe(document.body, { attributes: true, attributeFilter: ["class"] });
    soltar = () => {
      m?.removeEventListener("change", avisar);
      o.disconnect();
    };
  }
  return () => {
    oyentes.delete(f);
    if (!oyentes.size) {
      soltar?.();
      soltar = null;
    }
  };
}

// ---------- a la vista: un solo observador para todas las copias ----------
const miradas = new WeakMap<Element, (v: boolean) => void>();
let mira: IntersectionObserver | null = null;
export function mirar(n: Element, f: (v: boolean) => void) {
  if (typeof IntersectionObserver !== "function") {
    f(true);
    return () => {};
  }
  mira ??= new IntersectionObserver((es) => es.forEach((e) => miradas.get(e.target)?.(e.isIntersecting)));
  miradas.set(n, f);
  mira.observe(n);
  return () => {
    mira?.unobserve(n);
    miradas.delete(n);
  };
}

const imagenes = (c: Capas) => ({ ...(c.color && { "--cb-color": `url("${c.color}")` }), ...(c.tinta && { "--cb-tinta": `url("${c.tinta}")` }) }) as CSSProperties;
const clases = (base: string, c: Capas) => `${base}${c.color ? " cb-color" : ""}${c.tinta ? " cb-tinta" : ""}`;

export function LogoCerebro({ empresa, estado, tam, onFin }: { empresa: Empresa | "agy"; estado: EstadoCerebro; tam: Tam; onFin?: () => void }) {
  const marca = MARCAS[empresa];
  const clave = `${marca} ${tam}`;
  const caja = useRef<HTMLSpanElement>(null);
  const tiraEnt = useRef<HTMLElement>(null);
  const alTerminar = useRef(onFin);
  alTerminar.current = onFin;
  const quieto = useSyncExternalStore(suscribirQuieto, sinMovimiento, () => false);
  /** null: todavía no se sabe. */
  const [aLaVista, setALaVista] = useState<boolean | null>(null);
  const [, repintar] = useState(0);
  /** La clave cuyo dibujo no se pudo armar. */
  const [fallo, setFallo] = useState<string | null>(null);
  // Una animación de una vez que ya terminó; se olvida apenas cambia el estado.
  const [paso, setPaso] = useState({ estado, terminado: false });
  if (paso.estado !== estado) setPaso({ estado, terminado: false });
  const terminado = paso.estado === estado && paso.terminado;
  const fase: EstadoCerebro = !terminado ? estado : estado === "entra" ? "piensa" : "logo";
  const tiras = fase === "logo" ? undefined : armados.get(clave);
  const unaVez = fase === "entra" || fase === "sale" || fase === "vuelve" ? fase : null;
  const vive = fase === "piensa" && !!tiras && aLaVista === true && !quieto;

  useEffect(() => mirar(caja.current!, setALaVista), []);

  // Armarlo sólo si se va a ver. Volver al logo de un cerebro que nunca se armó no arma nada.
  const hace = (fase === "entra" || fase === "piensa") && aLaVista === true && !tiras;
  useEffect(() => {
    if (!hace) return;
    let vivo = true;
    armar(marca, tam).then(
      () => vivo && repintar((n) => n + 1),
      () => vivo && setFallo(clave), // sin imagen queda el logo de siempre
    );
    return () => {
      vivo = false;
    };
  }, [hace, marca, tam, clave]);

  useLayoutEffect(() => {
    if (!unaVez) return;
    let vivo = true;
    const terminar = () => {
      if (!vivo) return;
      vivo = false;
      setPaso({ estado: unaVez, terminado: true });
      alTerminar.current?.();
    };
    const sinVer = quieto || aLaVista === false || document.hidden || fallo === clave || (unaVez !== "entra" && !armados.has(clave));
    const nodo = tiraEnt.current;
    let animacion: Animation | undefined;
    if (sinVer) queueMicrotask(terminar);
    else if (nodo && aLaVista) {
      const u = UNA_VEZ[unaVez];
      animacion = nodo.animate([{ transform: enCuadro(u.de) }, { transform: enCuadro(u.a) }], { duration: u.ms, easing: `steps(${u.pasos}, jump-none)`, fill: "both" });
      animacion.onfinish = terminar;
    }
    return () => {
      vivo = false;
      animacion?.cancel();
    };
  }, [unaVez, quieto, aLaVista, clave, fallo, !!tiras]);

  // La vida la mueve el reloj común (en fase con lo demás que se mueve); avisarle cuando empieza y cuando termina.
  useEffect(() => {
    if (!vive) return;
    latir();
    return () => queueMicrotask(latir);
  }, [vive]);

  return (
    <span ref={caja} className="cb" data-marca={marca} data-e={fase} aria-hidden="true">
      {tiras ? (
        <>
          <i ref={tiraEnt} className={clases("cb-ent", tiras.ent)} style={imagenes(tiras.ent)} />
          <i className={clases(vive ? "cb-vida cb-vida-mueve" : "cb-vida", tiras.vida)} style={imagenes(tiras.vida)} />
        </>
      ) : (
        <Logo empresa={empresa} />
      )}
    </span>
  );
}
