// La repetición de un turno terminado: «Ver cómo lo hizo» abre encima del chat (que no se mueve) los momentos que salen de sus pasos
// (./repeticion-logica.ts). Nunca arranca sola; se pausa, se adelanta y se cierra con el dedo o con el teclado. Avanza con una sola
// animación (la barra del momento): sin abrirla no hay timers. Con movimiento reducido son cuadros fijos con «Siguiente».
import { useContext, useEffect, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type ReactNode, type Ref, type SyntheticEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { useReducedMotion } from "motion/react";
import { Check, ChevronLeft, ChevronRight, Eye, FileText, FlaskConical, Globe, Image, Pause, Pencil, Play, RotateCcw, Search, Square, Terminal, Users, Wrench, X, type LucideIcon } from "lucide-react";
import { esEnPc, esFalloImagen } from "../../electron/imagenes";
import type { Herramienta } from "../datos/contrato";
import { useFoco } from "../foco";
import { useAngosto } from "../angosto";
import { t, type Clave } from "../i18n";
import { useIdioma } from "../i18n/react";
import { decir } from "./actividad-logica";
import { urlDe } from "./adjuntos";
import { pedirImagen } from "./Imagenes";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { latir } from "../barra/latido";
import { arco } from "./manos-logica";
import { CaraDelLogo, LogoVivo, type Cara, type Mov } from "./LogoTrabaja";
import { hayRepeticion, MAX_COSAS, momentosDe, duraciones, type Actividad, type Cierre, type Clase, type Comparacion, type Ficha, type Imagen, type Momento } from "./repeticion-logica";
import "./repeticion-estilos.css";

const ICONOS: Record<Clase, LucideIcon> = { leyo: Eye, miro: Image, busco: Search, web: Globe, cambio: Pencil, probo: FlaskConical, corrio: Terminal, delego: Users, otro: Wrench };
/** Cuántas tildes se dibujan como mucho, una por prueba; con más, una sola grande. */
const TILDES = 24;
/** Cuántos papeles de archivo e imágenes entran en el cuadro. */
const MAX_PAPELES = 9;
const MAX_IMAGENES = 4;
/** Con hasta tantos momentos, cada tramo de la barra lleva su nombre. */
const MAX_NOMBRES = 4;

type Datos = { pasos: readonly Herramienta[]; respuesta?: string; parado?: boolean; modelo?: string | null };

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const tx = (clave: string) => (t as (k: Clave) => string)(clave as Clave);
/** «1 archivo leído» / «6 archivos leídos», sin el número: va aparte y grande. */
const rotulo = (clase: string, n: number) => tx(`rep.${clase}.${n === 1 ? "1" : "n"}`);

/** Lo que dice un momento, para quien lo escucha. */
function enPalabras(m: Momento): string {
  if (m.tipo === "comparo") return `${t("rep.comparo")}: ${m.nombre}`;
  if (m.tipo === "quedo") return [t("rep.quedo"), m.parado ? t("rep.parado") : "", m.texto].filter(Boolean).join(". ");
  if (m.tipo === "probo") {
    const c = m.cuentas;
    return [t("rep.probo"), c ? `${c.pasaron} ${rotulo("bien", c.pasaron)}` : "", c?.fallaron ? `${c.fallaron} ${rotulo("mal", c.fallaron)}` : "", m.fallo ? t("rep.fallo") : ""].filter(Boolean).join(", ");
  }
  return `${tx(`rep.${m.tipo}`)}: ${m.n} ${rotulo(m.tipo, m.n)}`;
}

/** El ícono y el nombre corto de un tramo de la barra. */
function tramoDe(m: Momento): [LucideIcon, string] {
  if (m.tipo === "comparo") return [Image, t("rep.c.comparo")];
  if (m.tipo === "quedo") return [m.parado ? Square : Check, t("rep.c.quedo")];
  return [ICONOS[m.tipo], m.tipo === "web" ? t("rep.c.web") : tx(`rep.${m.tipo}`)];
}

const Aviso = ({ children }: { children: string }) => (
  <p className="rep-aviso">
    <X size={14} strokeWidth={3} aria-hidden="true" />
    {children}
  </p>
);

/** La imagen de verdad (en base64 o leída del motor por `ruta` con el `sid` del chat); si no abre, su nombre. */
function Vista({ imagen, ruta, nombre, alt }: { imagen?: Imagen; ruta?: string; nombre: string; alt?: string }) {
  const maquina = useContext(MaquinaDelChat);
  const sid = useContext(SidDelChat);
  const [leida, setLeida] = useState<Imagen | null>(null);
  const [rota, setRota] = useState(false);
  useEffect(() => {
    if (imagen || !ruta) return;
    let vigente = true;
    setLeida(null);
    setRota(false);
    void pedirImagen(ruta, maquina, sid).then((r) => {
      if (!vigente) return;
      if (r && !esEnPc(r) && !esFalloImagen(r)) setLeida(r);
      else setRota(true);
    });
    return () => {
      vigente = false;
    };
  }, [imagen, ruta, maquina, sid]);
  const lista = imagen ?? leida;
  if (rota || !lista)
    return (
      <span className="rep-sin">
        <Image size={28} strokeWidth={1.6} aria-hidden="true" />
        {nombre}
      </span>
    );
  return <img src={urlDe(lista)} alt={alt ?? nombre} onError={() => setRota(true)} />;
}

/** Los archivos leídos, mirados o cambiados: un papel cada uno, en grilla; con muchos, los que entran y «y N más». */
function Papeles({ fichas, clase }: { fichas: readonly Ficha[]; clase: Clase }) {
  const miradas = clase === "miro" && fichas.some((f) => f.imagen || f.ruta);
  const tope = miradas ? MAX_IMAGENES : MAX_PAPELES;
  const van = fichas.slice(0, fichas.length > tope ? tope - 1 : tope);
  const mas = fichas.length - van.length;
  const I = clase === "miro" ? Image : FileText;
  return (
    <ul className="rep-papeles" data-forma={miradas ? "imagenes" : "fichas"} data-n={van.length + (mas ? 1 : 0)}>
      {van.map((f, i) => (
        <li key={i} className="rep-papel" data-vuela="">
          {miradas && (f.imagen || f.ruta) ? <Vista imagen={f.imagen} ruta={f.ruta} nombre={f.nombre} /> : <I size={30} strokeWidth={1.6} aria-hidden="true" />}
          {f.nombre ? <small>{f.nombre}</small> : null}
          {f.mas !== undefined ? (
            <span className="rep-lineas" aria-label={t("rep.lineas", { mas: f.mas, menos: f.menos ?? 0 })}>
              <b data-signo="mas" aria-hidden="true">{`+${f.mas}`}</b>
              <b data-signo="menos" aria-hidden="true">{`−${f.menos ?? 0}`}</b>
            </span>
          ) : null}
        </li>
      ))}
      {mas > 0 ? (
        <li className="rep-papel rep-mas" data-vuela="">
          {t("rep.mas", { n: mas })}
        </li>
      ) : null}
    </ul>
  );
}

/** Lo que no son archivos (búsquedas, comandos, encargos): un papel por renglón. */
function Renglones({ m }: { m: Actividad }) {
  const van = m.cosas.slice(0, MAX_COSAS);
  const mas = m.cosas.length - van.length;
  const I = ICONOS[m.tipo];
  return (
    <ul className="rep-papeles" data-forma="renglones">
      {van.map((c, i) => (
        <li key={i} className="rep-papel" data-vuela="">
          <I size={18} strokeWidth={1.8} aria-hidden="true" />
          <small>{mayuscula(decir(c, "v"))}</small>
        </li>
      ))}
      {mas > 0 ? (
        <li className="rep-papel rep-mas" data-vuela="">
          {t("rep.mas", { n: mas })}
        </li>
      ) : null}
    </ul>
  );
}

/** Una tilde por prueba, prendiéndose por tandas; con muchas (o sin saber cuántas), una sola grande. */
function Pruebas({ m }: { m: Actividad }) {
  const c = m.cuentas;
  const total = c ? c.pasaron + c.fallaron : 0;
  const mal = m.fallo || !!c?.fallaron;
  const columnas = total > 12 ? 6 : Math.min(4, total);
  return (
    <>
      {c && total <= TILDES ? (
        <span className="rep-tildes" style={{ gridTemplateColumns: `repeat(${columnas}, var(--rep-tilde))` }} data-muchas={total > 12 ? "" : undefined} aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className="rep-papel" data-mal={i >= c.pasaron ? "" : undefined}>
              {/* Se prende el envoltorio y no el `svg`, que el compositor no mueve. */}
              <i data-fila={Math.floor(i / columnas)}>{i < c.pasaron ? <Check size={24} strokeWidth={3} /> : <X size={24} strokeWidth={3} />}</i>
            </span>
          ))}
        </span>
      ) : (
        <span className="rep-papel rep-grande" data-mal={mal ? "" : undefined} data-vuela="" aria-hidden="true">
          {mal ? <X size={52} strokeWidth={2.6} /> : c ? <Check size={52} strokeWidth={2.6} /> : <FlaskConical size={48} strokeWidth={1.6} />}
        </span>
      )}
      {mal ? <Aviso>{c?.fallaron ? `${c.fallaron} ${rotulo("mal", c.fallaron)}` : t("rep.fallo")}</Aviso> : null}
      {m.antesFallo ? <p className="rep-nota">{t("rep.antesFallo")}</p> : null}
      {m.n > 1 ? <p className="rep-nota">{t("rep.veces", { n: m.n })}</p> : null}
    </>
  );
}

function Activo({ m }: { m: Actividad }) {
  if (m.tipo === "probo") return <Pruebas m={m} />;
  return (
    <>
      {m.fichas ? <Papeles fichas={m.fichas} clase={m.tipo} /> : <Renglones m={m} />}
      {m.fallos ? <Aviso>{m.fallos === 1 ? t("rep.error1") : t("rep.errores", { n: m.fallos })}</Aviso> : null}
    </>
  );
}

/** La cortina: «ahora» entra desde la derecha y lo de adentro va al revés, así la imagen no se mueve; una línea marca el barrido. */
function Comparar({ m, quieta }: { m: Comparacion; quieta: boolean }) {
  // El marco toma la forma de la imagen: así la línea barre la imagen y no los costados vacíos.
  const [forma, setForma] = useState<number | null>(null);
  const alCargar = (e: SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
    if (w && h) setForma(Math.max(0.5, Math.min(2.4, w / h)));
  };
  if (quieta)
    return (
      <div className="rep-lado">
        {(["antes", "ahora"] as const).map((k) => (
          <figure key={k}>
            <Vista imagen={m[k]} nombre={m.nombre} alt={`${t(`rep.${k}`)}: ${m.nombre}`} />
            <figcaption>{t(`rep.${k}`)}</figcaption>
          </figure>
        ))}
      </div>
    );
  return (
    <>
      <div className="rep-cortina rep-papel" data-vuela="" style={forma ? ({ "--rep-forma": forma } as CSSProperties) : undefined}>
        <img src={urlDe(m.antes)} alt={`${t("rep.antes")}: ${m.nombre}`} onLoad={alCargar} />
        <span className="rep-corte">
          <img src={urlDe(m.ahora)} alt={`${t("rep.ahora")}: ${m.nombre}`} />
        </span>
        <span className="rep-borde" aria-hidden="true">
          <i />
        </span>
      </div>
      <p className="rep-cual" aria-hidden="true">
        <span data-cual="antes">{t("rep.antes")}</span>
        <span data-cual="ahora">{t("rep.ahora")}</span>
      </p>
    </>
  );
}

function Quedo({ m }: { m: Cierre }) {
  const p = m.pruebas;
  return (
    <>
      <ul className="rep-totales">
        {m.leidos ? (
          <li>
            <Eye size={15} aria-hidden="true" />
            {m.leidos} {rotulo("leyo", m.leidos)}
          </li>
        ) : null}
        {m.cambiados ? (
          <li>
            <Pencil size={15} aria-hidden="true" />
            {m.cambiados} {rotulo("cambio", m.cambiados)}
          </li>
        ) : null}
        {p ? (
          <li data-estado={p.fallo ? "mal" : p.cuentas ? "bien" : undefined}>
            {p.fallo ? <X size={15} aria-hidden="true" /> : <FlaskConical size={15} aria-hidden="true" />}
            {p.cuentas
              ? [`${p.cuentas.pasaron} ${rotulo("bien", p.cuentas.pasaron)}`, p.cuentas.fallaron ? `${p.cuentas.fallaron} ${rotulo("mal", p.cuentas.fallaron)}` : ""].filter(Boolean).join(", ")
              : p.fallo
                ? t("rep.pruebaFallo")
                : t("rep.probo")}
          </li>
        ) : null}
        {m.fallos ? (
          <li data-estado="mal">
            <X size={15} aria-hidden="true" />
            {m.fallos === 1 ? t("rep.error1") : t("rep.errores", { n: m.fallos })}
          </li>
        ) : null}
      </ul>
      {m.imagen ? (
        <div className="rep-final rep-papel" data-vuela="">
          <Vista imagen={m.imagen.imagen} ruta={m.imagen.ruta} nombre={m.imagen.nombre} />
        </div>
      ) : null}
      {m.texto ? (
        <div className="rep-dijo">
          <span>{t("rep.contesto")}</span>
          <p>{m.texto}</p>
        </div>
      ) : null}
    </>
  );
}

// ---------- los papeles salen del logo y vuelven a él ----------

const centro = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

type Curva = readonly [number, number, number, number];
/** La de los vuelos que salen del logo y la del cuadro que vuelve. */
const SALE: Curva = [0.3, 0.7, 0.3, 1];
const VUELVE: Curva = [0.5, 0, 0.8, 0.6];
/** Puntos de una curva (p = tiempo, v = avance), para escribirla adentro de los keyframes. */
function puntos([x1, y1, x2, y2]: Curva, n = 16): { p: number; v: number }[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const s = i / n;
    const b = (uno: number, dos: number) => 3 * (1 - s) ** 2 * s * uno + 3 * (1 - s) * s ** 2 * dos + s ** 3;
    return { p: b(x1, x2), v: b(y1, y2) };
  });
}

/** Un movimiento de la tanda: empieza a los `desde` ms y dura `dura`; `p` va de 0 a 1 dentro de ese rato. */
type Paso = { nodo: Element; desde: number; dura: number; cuadros: (Keyframe & { p: number })[]; queda?: boolean; alFinal?: () => void };
/**
 * Todo lo corto de un cuadro arranca y termina junto: la espera y el final quieto de cada cosa van adentro de sus keyframes. Cada
 * animación que empieza o termina en un cuadro propio le cuesta al hilo principal un recálculo de estilo (con `delay` suelto y
 * un número que se redibujaba, la repetición pasaba los 20 por segundo).
 */
function correr(pasos: Paso[], minimo: number) {
  const total = Math.max(minimo, ...pasos.map((x) => x.desde + x.dura));
  for (const { nodo, desde, dura, cuadros, queda, alFinal } of pasos) {
    const suyos: Keyframe[] = cuadros.map(({ p, ...c }) => ({ ...c, offset: Math.min(1, (desde + p * dura) / total) }));
    const a = nodo.animate([{ ...suyos[0], offset: 0 }, ...suyos, { ...suyos[suyos.length - 1], offset: 1 }], { duration: total, fill: queda ? "forwards" : "none" });
    if (alFinal) a.onfinish = alFinal;
  }
}

/** De `de` a `a` (desplazamientos desde su lugar) en arco, achicándose del lado del logo. */
function enArco(de: { x: number; y: number }, a: { x: number; y: number }, escala: (u: number) => number, opacidad: (u: number) => number, curva: Curva): Paso["cuadros"] {
  const xs = arco(de, a).map(({ x, y, u }) => [x, y, escala(u), opacidad(u)] as const);
  return puntos(curva).map(({ p, v }) => {
    const i = Math.min(xs.length - 2, Math.floor(v * (xs.length - 1)));
    const f = v * (xs.length - 1) - i;
    const [x, y, e, o] = [0, 1, 2, 3].map((k) => xs[i]![k]! + (xs[i + 1]![k]! - xs[i]![k]!) * f) as [number, number, number, number];
    return { p, transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${e.toFixed(3)})`, opacity: +o.toFixed(2) };
  });
}

/** Una entrada de dos puntas, con la curva que tendría en CSS. */
const entra = (nodo: Element, desde: number, dura: number, de: Keyframe, easing = "ease"): Paso => ({ nodo, desde, dura, cuadros: [{ p: 0, ...de, easing }, { p: 1, opacity: 1, transform: "none" }] });

/**
 * El cuadro de un momento. Al entrar, sus papeles salen del logo uno por uno; al irse, el cuadro vuelve entero a él. `salida`
 * guarda la copia del que se va hasta que el que llega la pone a volar: así se mide una sola vez por cambio.
 */
function Escena({ quieta, primera, tipo, dura, salida, alTocar, children }: { quieta: boolean; primera: boolean; tipo: Momento["tipo"]; dura: number; salida: { current: HTMLElement | null }; alTocar: () => void; children: ReactNode }) {
  const caja = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const escena = caja.current;
    const tarjeta = escena?.closest<HTMLElement>(".rep");
    const logo = tarjeta?.querySelector(".rep-logo");
    const copia = salida.current;
    salida.current = null;
    if (quieta || !escena || !tarjeta || !logo || typeof escena.animate !== "function") return;
    // Primero se mide todo y después se escribe: intercalados, cada papel costaba un recálculo de estilo.
    const delLogo = centro(logo.getBoundingClientRect());
    const entran = [...escena.querySelectorAll("[data-vuela]")].map((n) => ({ n, c: centro(n.getBoundingClientRect()) }));
    const base = tarjeta.getBoundingClientRect();
    const borde = { x: tarjeta.clientLeft, y: tarjeta.clientTop };
    const r = escena.getBoundingClientRect();
    // El gesto del logo arranca en este mismo cuadro, ya medido: lo que él lee no cuesta otro recálculo.
    latir();
    const tanda: Paso[] = entran.map(({ n, c }, i) => ({
      nodo: n,
      desde: (primera ? 0 : 160) + Math.min(i, 8) * 80,
      dura: 380,
      cuadros: enArco({ x: delLogo.x - c.x, y: delLogo.y - c.y }, { x: 0, y: 0 }, (u) => 0.15 + 0.85 * u, (u) => Math.min(1, u * 2.5), SALE),
    }));
    // Las tildes se prenden por filas.
    for (const n of escena.querySelectorAll<HTMLElement>("[data-fila]")) tanda.push(entra(n, Math.min(Number(n.dataset.fila), 8) * 80, 240, { opacity: 0, transform: "scale(0.4)" }));
    // La cara nueva del logo brota con los demás (su animación de la escena está apagada acá).
    const cara = tarjeta.querySelector<HTMLElement>(".rep-logo .lt-cara > span:not([data-brotada])");
    if (cara) {
      cara.dataset.brotada = "";
      tanda.push(entra(cara, 0, 260, { opacity: 0, transform: "scale(0.5)" }, "cubic-bezier(0.2, 0.8, 0.2, 1)"));
    }
    const cifra = tarjeta.querySelector(".rep-cifra");
    if (cifra) tanda.push(entra(cifra, 0, 240, { opacity: 0, transform: "translateY(0.5rem)" }));
    // El número sube de a un renglón de su tira.
    const tira = cifra?.querySelector("b > i");
    const van = tira?.children.length ?? 0;
    if (tira && van > 1) tanda.push({ nodo: tira, desde: 0, dura: (van - 1) * 120, cuadros: Array.from({ length: van }, (_, j) => ({ p: j / (van - 1), transform: `translateY(${-j * RENGLON}em)`, easing: "step-end" })) });
    // La copia del cuadro anterior, donde estaba, vuela entera de vuelta: una sola animación, no una por papel.
    if (copia) {
      copia.classList.add("rep-vuela");
      copia.setAttribute("aria-hidden", "true");
      Object.assign(copia.style, { left: `${r.left - base.left - borde.x}px`, top: `${r.top - base.top - borde.y}px`, width: `${r.width}px`, height: `${r.height}px` });
      tarjeta.append(copia);
      const c = centro(r);
      const vuelta = enArco({ x: 0, y: 0 }, { x: delLogo.x - c.x, y: delLogo.y - c.y }, (u) => 1 - 0.95 * u, (u) => Math.min(1, (1 - u) * 1.6), VUELVE);
      tanda.push({ nodo: copia, desde: 0, dura: 280, cuadros: vuelta, queda: true, alFinal: () => copia.remove() });
    }
    // Termina junto con la barra: un final suelto a mitad del momento es un cuadro más.
    if (tanda.length) correr(tanda, dura);
    return () => {
      // Todavía está en la página: se copia antes de que React lo saque.
      if (escena.querySelector(".rep-papel")) salida.current = escena.cloneNode(true) as HTMLElement;
    };
  }, []);
  return (
    <div ref={caja} className="rep-escena" data-tipo={tipo} onClick={alTocar}>
      {children}
    </div>
  );
}

// ---------- abajo: el logo y la cuenta ----------

const GESTO: Partial<Record<Momento["tipo"], [Mov, Cara]>> = {
  leyo: ["lee", "ojo"],
  miro: ["lee", "ojo"],
  comparo: ["lee", "ojo"],
  busco: ["busca", "lupa"],
  web: ["busca", "lupa"],
  cambio: ["escribe", "lapiz"],
  probo: ["corre", "correr"],
  corrio: ["corre", "correr"],
  delego: ["delega", null],
  otro: ["piensa", null],
};

/** El alto de un renglón del número, en `em` (el `line-height` de `.rep-cifra`). */
const RENGLON = 1.3;

/**
 * El número sube mientras salen las cosas: una tira con los valores, uno debajo del otro, que corre la tanda del cuadro (con un
 * reloj que redibujaba, cada valor era un recálculo más). Los valores van por `::before`, para que el texto no los junte.
 */
function Sube({ n, quieta }: { n: number; quieta: boolean }) {
  const van = [quieta ? n : Math.min(1, n)];
  const salto = Math.ceil(n / 3);
  while (van[van.length - 1]! < n) van.push(Math.min(n, van[van.length - 1]! + salto));
  return (
    <b aria-hidden="true">
      <i data-n={n} style={{ transform: `translateY(${-(van.length - 1) * RENGLON}em)` }}>
        {van.map((v, j) => (
          <span key={j} data-v={v} style={{ top: `${j * RENGLON}em` }} />
        ))}
      </i>
    </b>
  );
}

/** El logo del modelo que hizo el turno, con el gesto del momento (al final, la tilde), y al lado la cuenta. */
function Narra({ m, modelo, quieta, parada }: { m: Momento; modelo: string | null; quieta: boolean; parada: boolean }) {
  const [mov, cara] = GESTO[m.tipo] ?? ["quieto", null];
  const fin = m.tipo === "quedo" ? (m.parado ? "parado" : m.pruebas?.fallo ? "mal" : "bien") : null;
  const Marca = fin === "parado" ? Square : fin === "mal" ? X : Check;
  const n = m.tipo === "quedo" || m.tipo === "comparo" ? 0 : m.tipo === "probo" ? (m.cuentas?.pasaron ?? 0) : m.n;
  // El gesto lo mueve el compositor (`gm-*`, como en la lista de chats): no le cuesta nada al hilo principal.
  const gesto = quieta || parada || mov === "quieto" ? null : mov === "delega" ? "reparte" : mov;
  useEffect(() => {
    if (gesto) latir();
  }, [gesto]);
  const texto =
    m.tipo === "quedo"
      ? t(m.parado ? "rep.parado" : "rep.quedo")
      : m.tipo === "comparo"
        ? m.nombre
        : m.tipo === "probo"
          ? m.cuentas
            ? rotulo("bien", n)
            : t(m.fallo ? "rep.pruebaFallo" : "rep.probo")
          : rotulo(m.tipo, n);
  return (
    <div className="rep-narra">
      <span className="rep-logo">
        {fin ? (
          <span className="rep-marca" data-estado={fin} aria-hidden="true">
            <Marca size={fin === "parado" ? 14 : 22} strokeWidth={3} />
          </span>
        ) : (
          <>
            <span className={gesto ? `rep-gesto gm-${gesto}` : "rep-gesto"}>
              <LogoVivo modelo={modelo} mov="quieto" />
            </span>
            <CaraDelLogo cara={cara} />
          </>
        )}
      </span>
      <p key={`${m.tipo}-${texto}`} className="rep-cifra" data-numero={n ? "" : undefined}>
        {n ? <Sube n={n} quieta={quieta} /> : null}
        {n ? <span className="rep-oculto">{n}</span> : null} <span>{texto}</span>
      </p>
    </div>
  );
}

/** Si nada del turno pide lugar (ni imágenes, ni más de dos filas de papeles, ni más de tres de tildes), la tarjeta es más baja. */
function bajo(m: Momento): boolean {
  if (m.tipo === "comparo") return false;
  if (m.tipo === "quedo") return !m.imagen;
  if (m.tipo === "probo") return !m.cuentas || m.cuentas.pasaron + m.cuentas.fallaron <= 12 || m.cuentas.pasaron + m.cuentas.fallaron > TILDES;
  return m.fichas ? m.fichas.length <= 6 && !m.fichas.some((f) => f.imagen) : m.cosas.length <= 4;
}

const frenar = (e: SyntheticEvent) => e.stopPropagation();

/** Un botón redondo de la fila de abajo (o la cruz): sólo el ícono, con su nombre para quien lo escucha. */
function Control({ nombre, icono: I, ...resto }: { nombre: string; icono: LucideIcon } & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  return (
    <button type="button" className="rep-ctl" aria-label={nombre} data-tip={nombre} {...resto}>
      <I size={18} aria-hidden="true" />
    </button>
  );
}

function Capa({ datos, alCerrar }: { datos: Datos; alCerrar: () => void }) {
  useIdioma();
  const quieta = !!useReducedMotion();
  // Una foto al abrir: si el chat sigue, lo que se está mirando no cambia debajo.
  const [momentos] = useState(() => momentosDe(datos.pasos, datos));
  const [ms] = useState(() => duraciones(momentos));
  const [modelo] = useState(() => datos.modelo ?? null);
  const [k, setK] = useState(0);
  const [pausa, setPausa] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const barra = useRef<HTMLElement>(null);
  const principal = useRef<HTMLButtonElement>(null);
  const reloj = useRef<Animation | null>(null);
  const movido = useRef(false);
  const ultimo = momentos.length - 1;
  const fin = k >= ultimo;
  const conNombres = momentos.length <= MAX_NOMBRES;
  if (k) movido.current = true;
  const ir = (n: number) => setK(Math.max(0, Math.min(ultimo, n)));

  useFoco(caja, { alCerrar, enfocar: false });
  useEffect(() => principal.current?.focus({ preventScroll: true }), []);
  const salida = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const b = barra.current;
    if (quieta || fin || !b || typeof b.animate !== "function") return;
    const a = b.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: ms[k]!, easing: "linear", fill: "both" });
    // Se redibuja ya, dentro del cuadro en que terminó la barra, y no en otro aparte.
    a.onfinish = () => flushSync(() => setK((x) => x + 1));
    reloj.current = a;
    return () => {
      a.onfinish = null;
      a.cancel();
      reloj.current = null;
    };
  }, [k, quieta, fin, ms]);
  useEffect(() => {
    if (pausa) reloj.current?.pause();
    else reloj.current?.play();
  }, [pausa, k]);

  const m = momentos[k];
  if (!m) return null;
  return createPortal(
    // Lo que pasa acá adentro no es del chat: por el portal, React se lo llevaría igual a sus manejadores.
    <div
      className="rep-velo"
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) alCerrar();
      }}
      onPointerDown={frenar}
      onPointerOver={frenar}
      onWheel={frenar}
      onTouchStart={frenar}
      onTouchMove={frenar}
      onTouchEnd={frenar}
      onContextMenu={frenar}
    >
      <div
        ref={caja}
        className="rep"
        data-donde={k + 1}
        data-bajo={momentos.every(bajo) ? "" : undefined}
        data-pausa={pausa ? "" : undefined}
        role="dialog"
        aria-modal="true"
        aria-label={t("rep.boton")}
        tabIndex={-1}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "ArrowRight") ir(k + 1);
          else if (e.key === "ArrowLeft") ir(k - 1);
          else if (e.key === " " && !(e.target as Element).closest("button")) setPausa((p) => !p);
          else return;
          e.preventDefault();
        }}
      >
        <div className="rep-cab">
          <div className="rep-tramos">
            <div className="rep-segs" aria-hidden="true">
              {momentos.map((x, i) => {
                const [I, nombre] = tramoDe(x);
                return (
                  <span key={i} className="rep-seg" data-estado={i < k || (i === k && (fin || quieta)) ? "visto" : i === k ? "ahora" : undefined}>
                    <span className="rep-barra">
                      <i ref={i === k ? barra : undefined} />
                    </span>
                    {conNombres ? (
                      <span className="rep-nombre-tramo" data-largo={x.tipo === "comparo" ? "" : undefined}>
                        <I size={13} strokeWidth={2.2} />
                        {nombre}
                      </span>
                    ) : null}
                  </span>
                );
              })}
            </div>
            {conNombres ? null : <span className="rep-donde">{t("rep.de", { i: k + 1, n: momentos.length })}</span>}
          </div>
          <Control nombre={t("rep.cerrar")} icono={X} onClick={alCerrar} />
        </div>
        {/* Un toque en el cuadro adelanta; con el teclado están los botones y las flechas. */}
        <Escena key={k} quieta={quieta} primera={!movido.current} tipo={m.tipo} dura={ms[k]!} salida={salida} alTocar={() => ir(k + 1)}>
          {m.tipo === "comparo" ? <Comparar m={m} quieta={quieta} /> : m.tipo === "quedo" ? <Quedo m={m} /> : <Activo m={m} />}
        </Escena>
        <span className="rep-oculto" role="status">
          {enPalabras(m)}
        </span>
        <div className="rep-pie">
          <Narra m={m} modelo={modelo} quieta={quieta} parada={pausa} />
          <div className="rep-ctls">
            <Control nombre={t("rep.anterior")} icono={ChevronLeft} disabled={k === 0} onClick={() => ir(k - 1)} />
            {quieta ? null : (
              <Control
                ref={principal}
                nombre={fin ? t("rep.otraVez") : pausa ? t("rep.seguir") : t("rep.pausar")}
                icono={fin ? RotateCcw : pausa ? Play : Pause}
                onClick={() => {
                  if (!fin) return setPausa((p) => !p);
                  setPausa(false);
                  setK(0);
                }}
              />
            )}
            <Control ref={quieta ? principal : undefined} nombre={fin ? t("rep.cerrar") : t("rep.siguiente")} icono={fin ? Check : ChevronRight} onClick={() => (fin ? alCerrar() : ir(k + 1))} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** El botón chico y, al tocarlo, la repetición. Sin pasos no hay nada. `visible`: en un turno viejo sólo se ofrece con su lista abierta. */
export function BotonRepeticion({ visible = true, enRenglon = false, ...datos }: Datos & { visible?: boolean; enRenglon?: boolean }) {
  useIdioma();
  const angosto = useAngosto();
  const [abierta, setAbierta] = useState(false);
  if ((!visible && !abierta) || !hayRepeticion(datos.pasos)) return null;
  return (
    <div className="rep-fila" onClick={frenar}>
      <button
        type="button"
        className="rep-boton"
        aria-haspopup="dialog"
        aria-label={t("rep.boton")}
        onClick={(e) => {
          e.stopPropagation();
          setAbierta(true);
        }}
      >
        <RotateCcw size={13} strokeWidth={2.4} aria-hidden="true" />
        {/* Al lado del renglón de pasos, en el celular no entra la frase entera. */}
        <span>{enRenglon && angosto ? t("rep.corto") : t("rep.boton")}</span>
      </button>
      {abierta ? <Capa datos={datos} alCerrar={() => setAbierta(false)} /> : null}
    </div>
  );
}
