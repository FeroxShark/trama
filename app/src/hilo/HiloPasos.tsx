// Los pasos de un turno como un hilo que sale de la escena del logo. Mientras el turno corre, cada paso que termina sube por el hilo,
// prende un nudo y dice en palabras qué hizo (el comando se ve al tocarlo); quedan los últimos 4 y los anteriores se juntan en
// «N pasos antes». Terminado, queda un renglón con los nudos y el resumen, que al tocarlo abre la lista entera. Se anima sólo lo que
// termina mientras se lo mira (./hilo-pasos-logica.ts) y, si la persona subió a leer, nada se junta hasta que vuelva abajo.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, Check, ChevronRight, Square, X } from "lucide-react";
import { Reloj } from "../barra/piezas";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { duracionFina, pintorDura } from "../tiempo";
import { decir } from "./actividad-logica";
import { PensamientosGrupo } from "./Actividad";
import { tiposDe } from "./accion-tipo";
import {
  corteDe,
  cuantos,
  dichoDeUso,
  fallados,
  nudosDe,
  nuevosDesde,
  seAnima,
  vista,
  yaVolvio,
  type Nudo,
} from "./hilo-pasos-logica";
import { IconoAccion, IconoLlamada } from "./IconoAccion";
import { Miniaturas } from "./Imagenes";
import { BotonRepeticion } from "./Repeticion";
import { Llamada } from "./Llamada";
import { fraseCorta, resumenConSkills } from "./resumen-pasos";
import { alScroll, anotar, bajar, seguidor, seguir } from "./seguir";
import { Tierno } from "./Tierno";
import type { Paso } from "./turnos";
import "./hilo-pasos.css";

/** Cómo terminó el último turno. */
export type FinVisto = { estado: "listo" | "parado"; dura: number | null };

export type PropsHilo = {
  pasos: Paso[];
  /** Pensamientos que van dentro de la lista. */
  pens?: string[];
  /** El turno corre y esto es lo último que hace: se ve el hilo. */
  corre: boolean;
  /** Sin escena arriba que lo diga (una terminal, el chat de un worker viejo): un renglón con el reloj y el paso en curso. */
  vivo?: boolean;
  /** El chat de un worker: un paso seguido por otro también terminó, traiga o no resultado. */
  porOrden?: boolean;
  desde?: number | null;
  dura?: number | null;
  semilla: string;
  /** Con la frase tierna delante del reloj. */
  tierno?: boolean;
  /** Para identificar los pasos que no traen id. */
  clave: string;
  fin?: FinVisto;
  estado?: "vivo" | "fin";
  /** El texto de cada tanda ya está en la conversación: no se repite en la lista. */
  sinTextos?: boolean;
  abrirInicial?: boolean;
  /** Con el turno terminado, lo que se puede volver a ver: sus pasos enteros (no sólo los de este hilo). `ultimo`: el botón se ve sin abrir la lista. */
  repetir?: { pasos: Paso[]; respuesta: string | null; modelo?: string; ultimo: boolean };
};

/** Los nudos que ya se vieron en esta sesión: al volver a un chat no se repite ninguna animación. */
const vistos = new Set<string>();

const sinMovimiento = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const cuentaPasos = (n: number) => (n === 1 ? t("pasos.uno") : t("pasos.n", { n }));
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** ¿La persona subió a leer? Mira la conversación que contiene al hilo (sólo mientras `activo`). */
function useLeyendo(ref: RefObject<HTMLElement | null>, activo: boolean): boolean {
  const [leyendo, setLeyendo] = useState(false);
  useEffect(() => {
    const z = activo ? ref.current?.closest<HTMLElement>(".conv-zona") : null;
    if (!z) return;
    const s = seguidor();
    // Sólo mira: con este piso de mentira, que el navegador lo suba solo no cuenta como haber vuelto abajo (el lugar lo sostiene el chat).
    s.piso = { poner: () => {}, sacar: () => {} };
    anotar(z, s);
    setLeyendo(!s.pegado);
    const mover = () => {
      alScroll(z, s);
      setLeyendo(!s.pegado);
    };
    // En captura: ve el lugar antes de que el chat saque su piso y lo corra.
    z.addEventListener("scroll", mover, { passive: true, capture: true });
    return () => z.removeEventListener("scroll", mover, { capture: true });
  }, [ref, activo]);
  return activo && leyendo;
}

/** Cuánto tarda en irse la fila que se junta, y en correrse las demás (ms). */
const SALIDA = 110;
const CORRIDA = 220;

/** Las piezas que se corren: las filas a la vista y «N pasos antes». `lejos`: a cuánto están del borde de abajo del hilo. */
type Foto = Map<string, { el: HTMLElement; lejos: number }>;

function fotografiar(caja: HTMLElement | null): Foto | null {
  if (!caja) return null;
  const fondo = caja.getBoundingClientRect().bottom;
  return new Map([...caja.querySelectorAll<HTMLElement>(":scope > .hp-antes, :scope > .hp-lista > li")].map((el) => [el.dataset.id ?? "antes", { el, lejos: fondo - el.getBoundingClientRect().bottom }]));
}

function mover(caja: HTMLElement, habia: Foto) {
  if (typeof caja.animate !== "function") return;
  // Si todavía se estaban corriendo, la foto ya trae dónde iban: se corta y se sigue desde ahí.
  for (const { el } of habia.values()) for (const a of el.getAnimations()) if (a.id === "hp-corre") a.cancel();
  const hay = fotografiar(caja)!;
  const seVan = [...habia].filter(([id]) => !hay.has(id));
  const espera = seVan.length ? SALIDA : 0;
  caja.style.setProperty("--hp-espera", `${espera}ms`);
  for (const [, { el, lejos }] of seVan) {
    const velo = el.cloneNode(true) as HTMLElement;
    velo.className = "hp-va";
    velo.removeAttribute("data-nuevo");
    velo.setAttribute("aria-hidden", "true");
    velo.inert = true;
    velo.style.bottom = `${lejos}px`;
    caja.append(velo);
    velo.animate([{ opacity: 1 }, { opacity: 0 }], { duration: SALIDA, fill: "forwards" }).onfinish = () => velo.remove();
  }
  for (const [id, { el, lejos }] of hay) {
    const antes = habia.get(id);
    if (!antes) {
      // «N pasos antes» aparece en el lugar de la que se juntó: después de que se fue. Un paso nuevo entra por sus animaciones.
      if (id === "antes") el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: CORRIDA, delay: espera, fill: "backwards", id: "hp-corre" });
    } else if (Math.abs(lejos - antes.lejos) > 1) {
      el.animate([{ transform: `translateY(${lejos - antes.lejos}px)` }, { transform: "none" }], { duration: CORRIDA, delay: espera, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards", id: "hp-corre" });
    }
  }
}

/** El resumen con sus cantidades si entra en un renglón; si no, la frase corta (en el celular, siempre: hilo-pasos.css). */
function Resumen({ todo, corto }: { todo: string; corto: string }) {
  const mide = useRef<HTMLSpanElement>(null);
  const [largo, setLargo] = useState(false);
  useLayoutEffect(() => {
    const regla = mide.current;
    const caja = regla?.parentElement;
    if (!regla || !caja) return;
    const medir = () => caja.clientWidth && setLargo(regla.firstElementChild!.getBoundingClientRect().width > caja.clientWidth + 1);
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(caja);
    return () => ro.disconnect();
  }, [todo]);
  return (
    <>
      <span className="hp-res" data-largo={largo ? "" : undefined}>
        <span className="hp-res-todo">{todo}</span>
        <span className="hp-res-corto">{corto}</span>
      </span>
      <span ref={mide} className="hp-res hp-mide" aria-hidden="true">
        <span>{todo}</span>
      </span>
    </>
  );
}

/** Un nudo del hilo: ícono del tipo, la frase y, al tocarlo, todo lo de la llamada. */
function Fila({ nudo, montado, mirando, estado, abierta: deEntrada }: { nudo: Nudo; montado: boolean; mirando: boolean; estado?: "vivo" | "fin"; abierta: boolean }) {
  const [nuevo, setNuevo] = useState(() => seAnima(nudo.id, { montado, mirando, vistos }) && !sinMovimiento());
  const [abierta, setAbierta] = useState(deEntrada);
  const { uso, todos } = nudo.g;
  const frase = mayuscula(decir(dichoDeUso(uso), "v"));
  const imagenes = todos.flatMap((u) => u.det?.resultado?.imagenes ?? []);
  return (
    <li className="hp-paso" data-id={nudo.id} data-nuevo={nuevo ? "" : undefined} data-fallo={nudo.fallo ? "" : undefined} onAnimationEnd={(e) => e.animationName === "hp-sale" && setNuevo(false)}>
      {nuevo ? <span className="hp-chispa" aria-hidden="true" /> : null}
      <div className="hp-fila">
        <button type="button" className="hp-b" aria-expanded={abierta} onClick={() => setAbierta((a) => !a)}>
          <span className="hp-nudo" aria-hidden="true">
            <IconoLlamada u={uso} />
            {nudo.fallo ? (
              <span className="hp-cruz">
                <X size={9} strokeWidth={3.2} />
              </span>
            ) : null}
          </span>
          <span className="hp-frase">
            {frase}
            {todos.length > 1 ? <span className="hp-veces"> ×{todos.length}</span> : null}
            {nudo.fallo ? <span className="hp-falla">{t("pasos.fallo")}</span> : null}
          </span>
          <ChevronRight className="hp-fl" size={12} strokeWidth={2} aria-hidden="true" />
        </button>
        {!abierta && imagenes.length ? <Miniaturas imagenes={imagenes.slice(0, 1)} /> : null}
      </div>
      {abierta ? (
        <div className="hp-det">
          <Llamada g={nudo.g} estado={estado} abiertaDeEntrada />
        </div>
      ) : null}
    </li>
  );
}

/** El renglón de un turno sin escena: la frase tierna o «Trabajando», el reloj y lo que está en vuelo. */
function Vivo({ desde, semilla, tierno, detalle, abierto, alTocar }: { desde: number | null; semilla: string; tierno: boolean; detalle: string; abierto: boolean; alTocar?: () => void }) {
  const reloj = useMemo(() => (desde !== null ? pintorDura(desde) : null), [desde]);
  return (
    <button type="button" className="hp-vivo trabajo-res" data-linea-pasos="" aria-expanded={abierto} onClick={alTocar} disabled={!alTocar}>
      <span className="hp-nudo" aria-hidden="true">
        <span className="hp-punto" />
      </span>
      <span className="hp-vivo-t">
        {tierno ? <Tierno semilla={semilla} limpia /> : <span>{t("estado.trabajando")}</span>}
        {reloj ? (
          <span aria-live="off">
            {" "}
            · <Reloj pintor={reloj} />
          </span>
        ) : null}
        {detalle ? (
          <span className="hp-detalle" title={detalle}>
            {" "}
            · {detalle}
          </span>
        ) : null}
      </span>
    </button>
  );
}

export const HiloPasos = memo(function HiloPasos({ pasos, pens = [], corre, vivo = false, porOrden = false, desde = null, dura = null, semilla, tierno = false, clave, fin, estado, sinTextos = false, abrirInicial = false, repetir }: PropsHilo) {
  useIdioma();
  const captura = MODO.captura === "herramientas" || MODO.captura === "herramientas-resultados" || (MODO.captura === "lider-pasos" && !!MODO.variante?.includes("abierto"));
  const [abierto, setAbierto] = useState(abrirInicial || captura);
  const [junto, setJunto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const corrio = useRef(false);
  corrio.current ||= corre;
  const leyendo = useLeyendo(raiz, corrio.current);
  // Terminó mientras la persona leía más arriba: el hilo se junta recién cuando vuelve abajo.
  const enHilo = corre || (corrio.current && leyendo);
  const nudos = nudosDe(pasos, { clave, corre, porOrden });
  const total = cuantos(nudos);

  const quieto = useRef<{ desde: number; habia: number } | null>(null);
  if (!leyendo) quieto.current = null;
  else quieto.current ??= { desde: corteDe(nudos.length), habia: total };
  const { antes, visibles } = vista(nudos, quieto.current?.desde ?? null);

  const montado = useRef(false);
  useEffect(() => void (montado.current = true), []);
  // Todo lo que el hilo ya tiene queda visto, esté dibujado o no: abrir la lista no anima los pasos que estaban juntados.
  useEffect(() => {
    for (const n of nudos) vistos.add(n.id);
  });
  const mirando = !leyendo && (typeof document === "undefined" || document.visibilityState !== "hidden");

  useEffect(() => {
    if (enHilo || !corrio.current) return;
    corrio.current = false;
    if (mirando) setJunto(true);
  }, [enHilo, mirando]);

  // Las filas que quedan van de donde estaban a su lugar nuevo, y la que se junta se desvanece antes de que otra ocupe su lugar.
  const filas = enHilo && !abierto ? `${antes.length ? "antes" : ""}|${visibles.map((n) => n.id).join()}` : "";
  const ultimas = useRef("");
  const leia = useRef(false);
  // Dónde está cada fila se mira justo antes de cambiar el DOM: guardado del cambio anterior quedaría viejo (la escena o la cola
  // cambian de alto sin que el hilo se repinte) y la fila saldría de un lugar donde no estaba.
  const foto = filas !== ultimas.current && filas && ultimas.current && !leyendo && !leia.current && mirando && !sinMovimiento() ? fotografiar(raiz.current) : null;
  useLayoutEffect(() => {
    ultimas.current = filas;
    leia.current = leyendo;
    if (foto && raiz.current) mover(raiz.current, foto);
  }, [filas, leyendo]); // eslint-disable-line react-hooks/exhaustive-deps

  // La lista entera tiene su scroll: si el turno corre, sigue el último paso hasta que la persona suba.
  const lista = useRef<HTMLUListElement>(null);
  const seg = useRef(seguidor()).current;
  const abrio = useRef(false);
  useLayoutEffect(() => {
    const u = lista.current;
    if (!u) return void (abrio.current = false);
    if (!abrio.current) {
      abrio.current = true;
      if (corre) bajar(u, seg);
      else seg.pegado = false;
    } else if (corre) seguir(u, seg);
  });

  // «N pasos nuevos»: flota al pie de la conversación mientras se lee más arriba.
  const nuevos = nuevosDesde(nudos, quieto.current?.habia ?? null);
  const hayAviso = leyendo && (nuevos > 0 || !corre);
  const [pie, setPie] = useState<{ en: HTMLElement; abajo: number; zona: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    const zona = hayAviso ? raiz.current?.closest<HTMLElement>(".conv-zona") : null;
    const en = zona?.parentElement;
    setPie(zona && en ? { en, zona, abajo: en.getBoundingClientRect().bottom - zona.getBoundingClientRect().bottom } : null);
  }, [hayAviso, nuevos]);

  const usos = pasos.flatMap((p) => p.usos);
  const enVuelo = vivo && corre ? usos.filter((u) => !yaVolvio(u)) : [];
  const actual = enVuelo.at(-1);
  const detalle = actual && !nudos.some((n) => n.g.todos.includes(actual)) ? mayuscula(decir(dichoDeUso(actual))) : "";

  const hay = nudos.length > 0 || pens.length > 0 || (vivo && corre) || (!corre && pasos.length > 0);
  if (!hay) return <div ref={raiz} className="hp-vacio" hidden />;

  const todos = (
    <ul ref={lista} className="hp-lista hp-todo" aria-label={t("pasos.lista")} onScroll={(e) => alScroll(e.currentTarget, seg)}>
      {pens.length ? (
        <li className="hp-pens">
          <PensamientosGrupo items={pens} />
        </li>
      ) : null}
      {nudos.map((n) => (
        <FilaConTexto key={n.id} texto={sinTextos ? "" : n.texto}>
          <Fila nudo={n} montado={montado.current} mirando={mirando} estado={estado} abierta={MODO.captura === "herramientas-resultados"} />
        </FilaConTexto>
      ))}
    </ul>
  );

  let cuerpo: ReactNode;
  if (enHilo) {
    cuerpo = (
      <>
        {antes.length ? (
          <button type="button" className="hp-antes" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}>
            <span className="hp-puntos" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>
              <b>{t("pasos.antes", { p: cuentaPasos(cuantos(antes)) })}</b>
              <span className="hp-pista">{t(abierto ? "pasos.menos" : "pasos.verlos")}</span>
            </span>
          </button>
        ) : null}
        {abierto ? (
          todos
        ) : (
          <ol className="hp-lista" aria-label={t("pasos.lista")}>
            {visibles.map((n) => (
              <Fila key={n.id} nudo={n} montado={montado.current} mirando={mirando} estado={estado} abierta={false} />
            ))}
          </ol>
        )}
        {vivo && corre ? (
          <Vivo desde={desde} semilla={semilla} tierno={tierno} detalle={detalle} abierto={abierto} alTocar={nudos.length || pens.length ? () => setAbierto((a) => !a) : undefined} />
        ) : null}
        <span className="hp-cola" aria-hidden="true" />
      </>
    );
  } else {
    const resumen = resumenConSkills(usos);
    const malos = fallados(nudos);
    const tardo = fin?.dura ?? dura;
    const solo = tardo !== null ? t("turno.trabajo", { d: duracionFina(tardo) }) : t("turno.trabajoSolo");
    const titulo = total ? (tardo !== null ? t("pasos.en", { p: cuentaPasos(total), d: duracionFina(tardo) }) : cuentaPasos(total)) : pens.length && !pasos.length ? t("turno.penso") : solo;
    const parado = fin?.estado === "parado";
    cuerpo = (
      <>
        <div className="hp-fin-fila">
        <button type="button" className="hp-fin trabajo-res" data-linea-pasos="" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}>
          <span className="hp-nudos" aria-hidden="true">
            {tiposDe(usos).map((k) => (
              <span key={k} className="hp-nudo">
                <IconoAccion tipo={k} />
              </span>
            ))}
            <span className="hp-nudo hp-marca" data-parado={parado ? "" : undefined}>
              {parado ? <Square size={9} strokeWidth={3} /> : <Check size={12} strokeWidth={3} />}
            </span>
          </span>
          <span className="hp-fin-t">
            <span className="hp-cab">
              <span className="hp-tit">{parado ? `${t("hz.f.parado")} · ${titulo}` : titulo}</span>
              {malos ? (
                <span className="hp-falla">
                  <X size={11} strokeWidth={3} aria-hidden="true" />
                  {malos === 1 ? t("pasos.fallaron1") : t("pasos.fallaron", { n: malos })}
                </span>
              ) : null}
            </span>
            {resumen ? <Resumen todo={resumen} corto={fraseCorta(usos)} /> : null}
          </span>
          <ChevronRight className="hp-fl" size={13} strokeWidth={2} aria-hidden="true" />
        </button>
        {repetir && !corre ? (
          <BotonRepeticion enRenglon pasos={detallesDe(repetir.pasos)} respuesta={repetir.respuesta ?? ""} parado={parado} modelo={repetir.modelo} visible={repetir.ultimo || abierto} />
        ) : null}
        </div>
        {/* La lista se arma recién al abrir: una página puede traer cientos de pasos. */}
        {abierto ? todos : null}
      </>
    );
  }

  return (
    <div ref={raiz} className="trabajo hp" data-corre={enHilo ? "" : undefined} data-junta={junto && !enHilo ? "" : undefined} data-fin={fin?.estado}>
      {cuerpo}
      {pie
        ? createPortal(
            <button
              type="button"
              className="hp-nuevos"
              style={{ bottom: `calc(${pie.abajo}px + var(--esp-2))` }}
              onClick={() => {
                pie.zona.scrollTop = pie.zona.scrollHeight;
              }}
            >
              {!corre ? t("pasos.termino") : nuevos === 1 ? t("pasos.nuevos1") : t("pasos.nuevos", { n: nuevos })}
              <ArrowDown size={13} strokeWidth={2.4} aria-hidden="true" />
            </button>,
            pie.en,
          )
        : null}
    </div>
  );
}, igual);

const detallesDe = (pasos: Paso[]) => pasos.flatMap((p) => p.usos.flatMap((u) => (u.det ? [u.det] : [])));

/** El texto que el modelo dijo antes de una tanda va arriba de su primer paso, sólo en la lista entera. */
function FilaConTexto({ texto, children }: { texto: string; children: ReactNode }) {
  if (!texto) return <>{children}</>;
  return (
    <>
      <li className="hp-dijo">
        <span className="paso">{texto.split("\n")[0]!.slice(0, 240)}</span>
      </li>
      {children}
    </>
  );
}

/** El chat se repinta con cada pedazo que llega: el hilo sólo si cambió algo suyo. */
function firma(pasos: Paso[]): string {
  return pasos.map((p) => `${p.texto.length}:${p.usos.map((u) => `${u.det?.id ?? u.resumen}${u.det?.resultado ? (u.det.resultado.error ? "!" : "+") : ""}${u.det?.resultado?.imagenes?.filter((i) => !i.pendiente).length || ""}`).join(",")}`).join("|");
}

function igual(a: PropsHilo, b: PropsHilo): boolean {
  return (
    !a.repetir === !b.repetir &&
    a.repetir?.ultimo === b.repetir?.ultimo &&
    a.repetir?.respuesta === b.repetir?.respuesta &&
    a.repetir?.modelo === b.repetir?.modelo &&
    (!a.repetir || firma(a.repetir.pasos) === firma(b.repetir!.pasos)) &&
    a.corre === b.corre &&
    !a.vivo === !b.vivo &&
    a.desde === b.desde &&
    a.dura === b.dura &&
    a.semilla === b.semilla &&
    a.tierno === b.tierno &&
    a.clave === b.clave &&
    a.estado === b.estado &&
    a.fin?.estado === b.fin?.estado &&
    a.fin?.dura === b.fin?.dura &&
    a.sinTextos === b.sinTextos &&
    (a.pens?.length ?? 0) === (b.pens?.length ?? 0) &&
    firma(a.pasos) === firma(b.pasos)
  );
}
