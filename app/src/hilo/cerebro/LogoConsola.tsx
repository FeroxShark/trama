// El logo de la empresa que se vuelve consola mientras corre un comando: sus partes arman el «>», la marca es el cursor y suben
// renglones; si termina bien queda un tilde, si falla una cruz, y vuelve a ser el logo. Ocupa el 100 % de la caja donde lo pongan.
// Los dibujos se arman una vez por empresa y tamaño, los comparten todas las copias y sólo cuando se van a ver. Es decorativo:
// la palabra del estado la dice quien lo use.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { latir } from "../../barra/latido";
import { ID_ANIMACION } from "../../barra/latido-compositor";
import { Logo } from "../Logos";
import type { Empresa } from "../modelos";
import { CURSOR, dibujarConsola, ENTRA, LINEAS, resultado, type Desde } from "./consola-figura";
import type { Tam } from "./figura";
import { DATOS, enCola, imagen, MARCAS, mirar, sinMovimiento, suscribirQuieto, type Capas } from "./LogoCerebro";
import "./consola.css";

export type EstadoConsola = "logo" | "entra" | "corre" | "bien" | "falla" | "vuelve";

/** Un cuadro cada 80 ms: entrar y volver duran 9 cuadros (0,72 s). */
const PASO = 80;
/** Cuánto queda el tilde o la cruz antes de avisar con `onFin`. */
export const QUEDA = 1600;
/** Tope de empujones: dos por segundo. */
export const ENTRE_EMPUJONES = 500;

// ---------- las imágenes compartidas ----------
type Armado = { ent: Capas; entc: Capas; base: Capas; cursor: Capas; lineas: Capas; bien: string; mal: string };
const armados = new Map<string, Armado>();
const pedidos = new Map<string, Promise<Armado>>();
/** El tilde y la cruz no son de ninguna marca: uno por tamaño. */
const signos = new Map<string, Promise<string>>();
const signoDe = (tam: Tam, bien: boolean) => {
  const clave = `${tam} ${bien}`;
  let p = signos.get(clave);
  if (!p) signos.set(clave, (p = imagen(resultado(tam, bien)) as Promise<string>));
  return p;
};
const capas = async (c: { color: string | null; tinta: string | null }): Promise<Capas> => ({ color: await imagen(c.color), tinta: await imagen(c.tinta) });

function armar(empresa: Empresa | "agy", tam: Tam): Promise<Armado> {
  const clave = `${MARCAS[empresa]} ${tam}`;
  let p = pedidos.get(clave);
  if (!p) {
    p = enCola(async () => {
      const t = dibujarConsola(MARCAS[empresa], tam, DATOS);
      const a = { ent: await capas(t.ent), entc: await capas(t.entc), base: await capas(t.base), cursor: await capas(t.cursor), lineas: await capas(t.lineas), bien: await signoDe(tam, true), mal: await signoDe(tam, false) };
      armados.set(clave, a);
      return a;
    });
    p.catch(() => pedidos.delete(clave));
    pedidos.set(clave, p);
  }
  return p;
}

/** Arma la consola de una empresa antes de que haga falta. */
export function precargarConsola(empresa: Empresa | "agy", tam: Tam): Promise<void> {
  return armar(empresa, tam).then(() => {});
}

const imagenes = (c: Capas) => ({ ...(c.color && { "--co-color": `url("${c.color}")` }), ...(c.tinta && { "--co-tinta": `url("${c.tinta}")` }) }) as CSSProperties;
const clases = (base: string, c: Capas) => `${base}${c.color ? " co-color" : ""}${c.tinta ? " co-tinta" : ""}`;
const enCuadro = (i: number) => `translateX(${(-100 * i) / ENTRA}%)`;
/** Cuadros sueltos, sin interpolar: cada valor se sostiene 80 ms. */
const aEscalones = <T,>(valores: T[], pose: (v: T) => Keyframe): Keyframe[] => [...valores.map((v, i) => ({ ...pose(v), offset: i / valores.length, easing: "steps(1, end)" })), { ...pose(valores.at(-1)!), offset: 1 }];
const animar = (n: Element, valores: number[], pose: (v: number) => Keyframe) => n.animate(aEscalones(valores, pose), { duration: valores.length * PASO, fill: "both" });

const EMPUJE = [0, -9, -11, -6, 1, 0];
// Cuánto del tilde o la cruz (0..1, con su rebote), del cursor y cuánto se sacude todo, cuadro por cuadro.
const APARECE_BIEN = [0, 0, 0, 0.1, 0.65, 1.18, 1.05, 1, 1];
const APARECE_MAL = Array.from({ length: 17 }, (_, i) => (i < 2 ? 0 : Math.min(1, (i - 1) / 3)));
const SACUDE = [0, 0, -5, 6, -5, 4, -3, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0];

const terminado = (e: EstadoConsola) => e === "bien" || e === "falla";

export function LogoConsola({ empresa, estado, tam, renglon = 0, desde = "logo", onFin }: { empresa: Empresa | "agy"; estado: EstadoConsola; tam: Tam; renglon?: number; desde?: Desde; onFin?: () => void }) {
  const marca = MARCAS[empresa];
  const clave = `${marca} ${tam}`;
  const caja = useRef<HTMLSpanElement>(null);
  const cuerpo = useRef<HTMLSpanElement>(null);
  const tiraEnt = useRef<HTMLElement>(null);
  const tiraLineas = useRef<HTMLElement>(null);
  const cursorNodo = useRef<HTMLElement>(null);
  const resNodo = useRef<HTMLElement>(null);
  const alTerminar = useRef(onFin);
  alTerminar.current = onFin;
  const quieto = useSyncExternalStore(suscribirQuieto, sinMovimiento, () => false);
  /** null: todavía no se sabe. */
  const [aLaVista, setALaVista] = useState<boolean | null>(null);
  const [, repintar] = useState(0);
  /** La clave cuyo dibujo no se pudo armar. */
  const [fallo, setFallo] = useState<string | null>(null);
  // `fin`: la animación de una vez de este estado ya terminó. `entrando`: llegó otro estado con la entrada a medias, que termina
  // igual (un comando más corto que la entrada también muestra cómo salió). `sigue`: pidieron entrar y ya era consola.
  const [paso, setPaso] = useState({ estado, fin: false, entrando: false, sigue: false });
  if (paso.estado !== estado) {
    const aMedias = paso.entrando || (paso.estado === "entra" && !paso.fin && !paso.sigue);
    const consola = !aMedias && paso.estado !== "logo" && paso.estado !== "vuelve";
    setPaso({ estado, fin: false, entrando: aMedias && (estado === "corre" || terminado(estado)), sigue: estado === "entra" && consola });
  }
  const fase: EstadoConsola = paso.entrando ? "entra" : estado === "entra" ? (paso.fin || paso.sigue ? "corre" : "entra") : estado === "vuelve" && paso.fin ? "logo" : estado;
  const tiras = fase === "logo" ? undefined : armados.get(clave);
  const listo = !!tiras;
  const vive = fase === "corre" && listo && aLaVista === true && !quieto;
  const estadoActual = useRef(estado);
  estadoActual.current = estado;
  const vista = useRef({ quieto, aLaVista });
  vista.current = { quieto, aLaVista };
  const sinVer = () => vista.current.quieto || vista.current.aLaVista === false || document.hidden;
  /** En qué cuadro quedó una entrada cortada: desde ahí se vuelve. */
  const cortada = useRef<number | null>(null);
  /** Montado ya terminado: se muestra cómo salió, sin repetirlo. */
  const yaTerminado = useRef(terminado(estado));
  if (!terminado(fase)) yaTerminado.current = false;

  useEffect(() => mirar(caja.current!, setALaVista), []);

  // Armarlo sólo si se va a ver. Volver al logo de una consola que nunca se armó no arma nada.
  const hace = fase !== "logo" && fase !== "vuelve" && aLaVista === true && !listo;
  useEffect(() => {
    if (!hace) return;
    let vivo = true;
    armar(empresa, tam).then(
      () => vivo && repintar((n) => n + 1),
      () => vivo && setFallo(clave), // sin imagen queda el logo de siempre
    );
    return () => {
      vivo = false;
    };
  }, [hace, empresa, tam, clave]);

  // Pidieron entrar y ya estaba en su forma de consola: sigue, sin repetir la entrada.
  useEffect(() => {
    if (paso.sigue) alTerminar.current?.();
  }, [paso.sigue, estado]);

  // Entrar y volver: la tira de cuadros, para adelante o para atrás.
  const unaVez = fase === "entra" || fase === "vuelve" ? fase : null;
  useLayoutEffect(() => {
    if (!unaVez) return;
    let vivo = true;
    const terminar = () => {
      if (!vivo) return;
      vivo = false;
      // Con otro estado esperando, la entrada no avisa: avisa lo que sigue.
      if (unaVez === "vuelve" || estadoActual.current === "entra") {
        setPaso((p) => ({ ...p, fin: true }));
        alTerminar.current?.();
      } else setPaso((p) => ({ ...p, entrando: false }));
    };
    const nodo = tiraEnt.current;
    let animaciones: Animation[] = [];
    if (sinVer() || fallo === clave || (unaVez === "vuelve" && !armados.has(clave))) queueMicrotask(terminar);
    else if (nodo && aLaVista) {
      const ultimo = ENTRA - 1;
      const [de, a] = unaVez === "entra" ? [0, ultimo] : [cortada.current ?? ultimo, 0];
      const escalones = Math.abs(a - de) + 1;
      const tirada = nodo.animate([{ transform: enCuadro(de) }, { transform: enCuadro(a) }], { duration: escalones * PASO, easing: `steps(${Math.max(2, escalones)}, jump-none)`, fill: "both" });
      tirada.onfinish = terminar;
      animaciones = [tirada];
      if (unaVez === "vuelve" && tiraLineas.current && cortada.current === null) animaciones.push(animar(tiraLineas.current, [1, 0.5, 0], (opacity) => ({ opacity })));
      cortada.current = null;
    }
    return () => {
      const t = animaciones[0];
      if (unaVez === "entra" && vivo && t) cortada.current = Math.min(ENTRA - 1, Math.floor(Number(t.currentTime ?? 0) / PASO));
      vivo = false;
      animaciones.forEach((x) => x.cancel());
    };
  }, [unaVez, quieto, aLaVista, clave, fallo, listo]);

  // Terminado: los renglones quedan donde estaban, aparece el tilde o la cruz, se queda un rato y avisa.
  const salio = terminado(fase) ? fase : null;
  useLayoutEffect(() => {
    if (!salio) return;
    let espera = 0;
    const animaciones: Animation[] = [];
    const lineas = tiraLineas.current;
    const corriendo = lineas?.getAnimations().find((x) => x.id === ID_ANIMACION);
    if (lineas && corriendo) lineas.style.transform = `translateX(${(-100 * Math.floor((Number(corriendo.currentTime ?? 0) % (LINEAS * PASO)) / PASO)) / LINEAS}%)`;
    const res = resNodo.current;
    if (res && !yaTerminado.current && !sinVer()) {
      const bien = salio === "bien";
      const aparece = bien ? APARECE_BIEN : APARECE_MAL;
      animaciones.push(animar(res, aparece, (t) => ({ opacity: t <= 0 ? 0 : 1, transform: `scale(${(0.5 + 0.5 * t).toFixed(3)})` })));
      if (cursorNodo.current) animaciones.push(animar(cursorNodo.current, bien ? [1, 0.6, 0.2, 0] : [1, 0.5, 0], (opacity) => ({ opacity })));
      if (!bien) animaciones.push(animar(cuerpo.current!, SACUDE, (x) => ({ transform: `translateX(${x}%)` })));
    }
    const quedar = () => (espera = window.setTimeout(() => alTerminar.current?.(), QUEDA));
    let vivo = true;
    if (animaciones[0]) animaciones[0].onfinish = () => vivo && quedar();
    else quedar();
    return () => {
      vivo = false;
      clearTimeout(espera);
      animaciones.forEach((x) => x.cancel());
    };
  }, [salio, clave]);

  // Los renglones y el cursor los mueve el reloj común (en fase con lo demás que se mueve); avisarle cuando empieza y termina.
  useEffect(() => {
    if (!vive) return;
    if (tiraLineas.current) tiraLineas.current.style.transform = "";
    latir();
    return () => queueMicrotask(latir);
  }, [vive]);

  // Cada renglón nuevo de la salida es un empujón; los que llegan antes de medio segundo no suman. La miniatura no lleva renglones.
  const visto = useRef(renglon);
  const empujado = useRef(-ENTRE_EMPUJONES);
  useEffect(() => {
    const hay = renglon > visto.current;
    visto.current = renglon;
    if (!hay || !vive || tam === "mini" || document.hidden || performance.now() - empujado.current < ENTRE_EMPUJONES) return;
    empujado.current = performance.now();
    cuerpo.current?.animate(aEscalones(EMPUJE, (y) => ({ transform: `translateY(${y}%)` })), { duration: EMPUJE.length * PASO });
  }, [renglon, vive, tam]);

  const { c } = CURSOR[tam];
  const entrada = fase === "entra" && desde === "cerebro" ? tiras?.entc : tiras?.ent;

  return (
    <span ref={caja} className="co" data-marca={marca} data-e={fase} data-tam={tam} aria-hidden="true">
      {tiras ? (
        <span ref={cuerpo} className="co-cuerpo">
          {(tiras.lineas.color || tiras.lineas.tinta) && <i ref={tiraLineas} className={clases(vive ? "co-lineas co-lineas-mueve" : "co-lineas", tiras.lineas)} style={imagenes(tiras.lineas)} />}
          <i ref={tiraEnt} className={clases("co-ent", entrada!)} style={imagenes(entrada!)} />
          <i className={clases("co-base", tiras.base)} style={imagenes(tiras.base)} />
          <i ref={cursorNodo} className={clases(vive ? "co-cursor co-cursor-mueve" : "co-cursor", tiras.cursor)} style={imagenes(tiras.cursor)} />
          <i ref={resNodo} className="co-res" style={{ "--co-res": `url("${fase === "falla" ? tiras.mal : tiras.bien}")`, transformOrigin: `${c[0]}% ${c[1]}%` } as CSSProperties} />
        </span>
      ) : (
        <Logo empresa={empresa} />
      )}
    </span>
  );
}
