// El Recorrido: lo que pasó mientras no estabas, una parada por chat y al final «estás al día». Arriba, pegado a la imagen, se
// contesta; abajo se pide algo nuevo. Nunca hay dos cajas abiertas a la vez. No llama al main: todo entra por props y sale por las
// acciones (quien lo conecte arma los pasos con `armarPasos`).
//
// Una respuesta sale recién cuando se vence «Deshacer» (2 s), al pasar de parada o al cerrarse la pantalla.
import { ChevronLeft, ChevronRight, Check, RotateCcw, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useAngosto } from "../angosto";
import type { Lider } from "../datos/contrato";
import { Galeria } from "../hilo/VisorImagen";
import type { FotoGaleria } from "../hilo/visor-zoom";
import { idioma, locale, t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MarcaModelo } from "../ui/MarcaModelo";
import { ponerBorrador, leerBorrador } from "../hilo/borradores";
import type { Archivo } from "../hilo/adjuntos";
import type { Imagen } from "../../electron/imagenes";
import type { Destino, ProyectoDestino } from "./destino";
import { Ficha } from "./Ficha";
import { Girando } from "./Girando";
import { sumarPasos } from "./logica";
import { Parada } from "./Parada";
import type { Paso, Recorrido as Datos } from "./pasos";
import { nombreDe, Pedido, type Elegido, type Vista } from "./Pedido";
import { claveOtro, Respuesta, type SrcDe } from "./Respuesta";
import "./pantalla.css";

/** Lo que dura «Deshacer» antes de que la respuesta salga. */
export const DESHACER_MS = 2000;

export type PropsRecorrido = Datos & {
  chats: readonly Lider[];
  proyectos: readonly ProyectoDestino[];
  /** Los bytes de una foto como `src` (data URL o similar); `null` si no están. */
  srcDe: SrcDe;
  /** Rechazan si no salió: el texto vuelve a su caja y se dice. */
  alResponder: (paso: Paso, texto: string) => void | Promise<void>;
  alPedir: (destino: Destino, texto: string, adjuntos: readonly (Imagen | Archivo)[]) => void | Promise<void>;
  /** Lo que se está viendo: el paso actual y el que sigue (lo caro se lee sólo para ésos). */
  alVer?: (pasos: readonly Paso[]) => void;
  /** Lo contestado (`null`: se deshizo o no salió). */
  alDicho?: (id: string, texto: string | null) => void;
  /** Por qué un paso no se contesta desde acá, o `null`. */
  soloAbrir?: (id: string) => string | null;
  alAbrir: (sid: string) => void;
  alSaltear: () => void;
  /** Cómo se llama una máquina en la cabecera (`null`: esta). */
  maquinaDe?: (maquina: string | null) => string | null;
  /** Lo que la caja del pedido muestra junto al micrófono (el modelo de adonde va). */
  herramientas?: (destino: Destino) => ReactNode;
  /** Arrancar en un estado dado (capturas y pruebas). */
  inicial?: { paso?: number | "fin"; contestados?: Record<string, string>; abierto?: boolean; vista?: Vista };
};

// El mismo resorte en todo: un resorte de verdad muestreado para `linear()`.
const resorte = (z: number) => {
  const w = 6.4 / z;
  const d = w * Math.sqrt(1 - z * z);
  const punto = (i: number) => {
    const s = i / 40;
    return i === 40 ? 1 : +(1 - Math.exp(-z * w * s) * (Math.cos(d * s) + ((z * w) / d) * Math.sin(d * s))).toFixed(4);
  };
  return `linear(${Array.from({ length: 41 }, (_, i) => punto(i)).join(",")})`;
};
const RESORTE = resorte(0.76);
const RESORTE_FIRME = resorte(0.94);
const quieto = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const enCampo = (e: EventTarget | null) => e instanceof HTMLElement && !!e.closest("textarea, input, select, [contenteditable='true']");

export function Recorrido(props: PropsRecorrido) {
  useIdioma();
  const angosto = useAngosto();
  const { chats, proyectos, srcDe, inicial } = props;
  const [pasos, setPasos] = useState<Paso[]>(() => sumarPasos([], props.pasos));
  useEffect(() => setPasos((a) => sumarPasos(a, props.pasos)), [props.pasos]);
  const [en, setEn] = useState<number | "fin">(inicial?.paso ?? (props.pasos.length ? 0 : "fin"));
  const n = en === "fin" || en >= pasos.length ? pasos.length : en;
  const paso: Paso | undefined = pasos[n];
  const [dichos, setDichos] = useState<Record<string, string>>(inicial?.contestados ?? {});
  const [elegidas, setElegidas] = useState<Record<string, string[]>>({});
  const [pendiente, setPendiente] = useState<string | null>(null);
  const [pide, setPide] = useState(inicial?.abierto ?? false);
  const [elegido, setElegido] = useState<Elegido>(null);
  const [vista, setVista] = useState<Vista>(inicial?.vista ?? "chico");
  const [aviso, setAviso] = useState<string | null>(null);
  const [foto, setFoto] = useState<{ lista: FotoGaleria[]; i: number; desde: HTMLElement } | null>(null);
  const raiz = useRef<HTMLDivElement>(null);
  const escena = useRef<HTMLDivElement>(null);
  const abierta = pide || !paso;

  const vivos = useRef(props);
  vivos.current = props;

  // La respuesta en espera: se manda una vez, o ninguna si se deshace.
  const cola = useRef<{ paso: Paso; texto: string; reloj: number } | null>(null);
  const soltar = () => {
    const c = cola.current;
    if (!c) return;
    cola.current = null;
    clearTimeout(c.reloj);
    setPendiente(null);
    void new Promise<void>((ok) => ok(vivos.current.alResponder(c.paso, c.texto))).catch((e: unknown) => noSalio(c.paso.id, c.texto, e));
  };
  const noSalio = (id: string, texto: string, e: unknown) => {
    if (!leerBorrador(claveOtro(id)).texto.trim()) ponerBorrador(claveOtro(id), { texto });
    anotar(id, null);
    setAviso(t("recorrido.noSalio", { motivo: e instanceof Error ? e.message : String(e) }));
  };
  const anotar = (id: string, texto: string | null) => {
    setDichos(({ [id]: _, ...resto }) => (texto === null ? resto : { ...resto, [id]: texto }));
    vivos.current.alDicho?.(id, texto);
  };
  useEffect(() => () => soltar(), []);

  const lado = useRef(0);
  const ir = (m: number) => {
    if (m < 0 || m > pasos.length || m === n) return;
    soltar();
    lado.current = m > n ? 1 : -1;
    // El foco que estaba en la parada que se va queda en la pantalla: las flechas siguen andando.
    if (escena.current?.contains(document.activeElement)) raiz.current?.focus({ preventScroll: true });
    setPide(false);
    setElegido(null);
    setVista("chico");
    setEn(m === pasos.length ? "fin" : m);
  };
  const irVivo = useRef(ir);
  irVivo.current = ir;

  const abrirPedido = (si: boolean) => {
    setPide(si);
    if (!si) {
      setElegido(null);
      setVista("chico");
    }
  };
  const pideVivo = useRef(pide);
  pideVivo.current = pide || !!foto;

  const contestar = (texto: string) => {
    if (!paso) return;
    soltar();
    const este = paso;
    anotar(este.id, texto);
    setPendiente(este.id);
    cola.current = {
      paso: este,
      texto,
      reloj: window.setTimeout(() => {
        soltar();
        if (!pideVivo.current) irVivo.current(n + 1);
      }, DESHACER_MS),
    };
  };
  const deshacer = () => {
    const c = cola.current;
    if (!c) return;
    cola.current = null;
    clearTimeout(c.reloj);
    setPendiente(null);
    anotar(c.paso.id, null);
  };

  const saltear = () => {
    ir(pasos.length);
    props.alSaltear();
  };

  // Teclado. Con el foco en una caja las flechas mueven el cursor, no la parada.
  const teclas = useRef<(e: KeyboardEvent) => void>(() => {});
  teclas.current = (e) => {
    if (foto || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    const dentro = e.target === document.body || (e.target instanceof Node && !!raiz.current?.contains(e.target));
    if (!dentro) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (vista !== "chico") return setVista("chico");
      if (pide) return abrirPedido(false);
      if (enCampo(e.target)) return (e.target as HTMLElement).blur();
      return saltear();
    }
    const s = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!s || e.shiftKey || enCampo(e.target) || (e.target as HTMLElement).closest?.(".rc-compo")) return;
    e.preventDefault();
    ir(n + s);
  };
  useEffect(() => {
    const oir = (e: KeyboardEvent) => teclas.current(e);
    document.addEventListener("keydown", oir);
    return () => document.removeEventListener("keydown", oir);
  }, []);

  // La rueda: de costado siempre; hacia abajo, sólo si la parada no tiene qué desplazar.
  const rueda = useRef({ suma: 0, hasta: 0 });
  const girar = (e: React.WheelEvent) => {
    if (pide || foto || Date.now() < rueda.current.hasta || enCampo(e.target)) return;
    const costado = Math.abs(e.deltaX) > Math.abs(e.deltaY);
    if (!costado && escena.current?.dataset.desplaza === "si") return;
    rueda.current.suma += costado ? e.deltaX : e.deltaY;
    if (Math.abs(rueda.current.suma) <= 50) return;
    ir(n + Math.sign(rueda.current.suma));
    rueda.current = { suma: 0, hasta: Date.now() + 550 };
  };

  // El dedo: la parada lo sigue y, al soltar, sigue o vuelve; bajarlo saltea.
  const toque = useRef<{ x: number; y: number; t: number; dx: number; dy: number; va: boolean; id: number } | null>(null);
  const arrastro = useRef(false);
  const hoja = () => escena.current?.firstElementChild as HTMLElement | null;
  const bajar = (e: React.PointerEvent) => {
    arrastro.current = false;
    if (pide || (e.pointerType === "mouse" && e.button) || enCampo(e.target)) return;
    toque.current = { x: e.clientX, y: e.clientY, t: Date.now(), dx: 0, dy: 0, va: false, id: e.pointerId };
  };
  const mover = (e: React.PointerEvent) => {
    const q = toque.current;
    if (!q || e.pointerId !== q.id) return;
    const dx = e.clientX - q.x;
    q.dy = e.clientY - q.y;
    if (!q.va && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(q.dy)) {
      q.va = true;
      escena.current?.setPointerCapture(e.pointerId);
    }
    if (!q.va) return;
    q.dx = (n === 0 && dx > 0) || (!paso && dx < 0) ? dx * 0.25 : dx;
    const p = hoja();
    if (p) p.style.transform = `translateX(${q.dx}px)`;
  };
  const levantar = (e: React.PointerEvent) => {
    const q = toque.current;
    if (!q || e.pointerId !== q.id) return;
    toque.current = null;
    if (!q.va) {
      if (e.type === "pointerup" && e.pointerType === "touch" && angosto && paso && q.dy > 110 && escena.current?.dataset.desplaza !== "si") {
        arrastro.current = true;
        saltear();
      }
      return;
    }
    arrastro.current = true;
    const p = hoja();
    if (p) p.style.transform = "";
    const v = Math.abs(q.dx) / Math.max(1, Date.now() - q.t);
    const pasa = e.type === "pointerup" && (Math.abs(q.dx) > 90 || (v > 0.4 && Math.abs(q.dx) > 24));
    const m = n + (q.dx < 0 ? 1 : -1);
    if (pasa && m >= 0 && m <= pasos.length) ir(m);
    else if (!quieto()) p?.animate([{ transform: `translateX(${q.dx}px)` }, { transform: "none" }], { duration: 420, easing: RESORTE });
  };

  // Lo nuevo entra del lado al que se pasó.
  useLayoutEffect(() => {
    const d = lado.current;
    lado.current = 0;
    if (!d || quieto()) return;
    escena.current?.querySelectorAll(".rc-dicho, .rc-ver, .rc-resp, .rc-fin > *").forEach((e, i) =>
      e.animate([{ opacity: 0, transform: `translateX(${d * 46}px)` }, { opacity: 1, transform: "none" }], { duration: 560, delay: 30 + i * 45, fill: "backwards", easing: RESORTE }),
    );
  }, [n]);

  // Cuánto ocupa la caja de abajo (lo de arriba se corre para no quedar tapado) y si la parada se desplaza.
  useLayoutEffect(() => {
    const r = raiz.current;
    const compo = r?.querySelector<HTMLElement>(".rc-compo");
    const e = escena.current;
    if (!r || !compo || !e) return;
    const medir = () => {
      r.style.setProperty("--compo", `${compo.offsetHeight}px`);
      const p = e.firstElementChild;
      e.dataset.desplaza = p && p.scrollHeight > p.clientHeight + 1 ? "si" : "no";
    };
    const o = new ResizeObserver(medir);
    o.observe(compo);
    o.observe(e);
    medir();
    return () => o.disconnect();
  }, [n, pide, vista, angosto, dichos]);

  useEffect(() => {
    if (!aviso) return;
    const id = setTimeout(() => setAviso(null), 2600);
    return () => clearTimeout(id);
  }, [aviso]);

  useEffect(() => {
    if (paso) vivos.current.alVer?.(pasos.slice(n, n + 2));
  }, [paso?.id, paso?.ts, pasos[n + 1]?.id]);

  const chat = paso ? chats.find((l) => l.id === paso.id) : undefined;
  const solo = paso ? (props.soloAbrir?.(paso.id) ?? null) : null;
  const nombre = paso ? nombreDe(paso.titulo) : "";
  const maquina = paso ? (props.maquinaDe ? props.maquinaDe(paso.maquina) : paso.maquina) : null;
  const estado = paso ? (paso.tipo === "fallo" ? t("recorrido.estado.fallo") : paso.tipo === "termino" ? t("recorrido.estado.termino") : t("recorrido.estado.pregunta")) : "";
  const cual = paso ? t("recorrido.cual", { n: n + 1, total: pasos.length }) : "";

  return (
    <div
      ref={raiz}
      className="rc"
      tabIndex={-1}
      role="region"
      aria-label={t("recorrido.nombre")}
      data-paso={paso ? n : "fin"}
      data-pide={pide && paso ? "si" : "no"}
      data-vista={abierta ? vista : "cerrada"}
      data-idioma={idioma()}
      style={{ "--resorte": RESORTE, "--resorte-firme": RESORTE_FIRME } as CSSProperties}
    >
      <header className="rc-cab">
        {paso ? (
          angosto ? (
            <button type="button" className="rc-quien" onClick={() => props.alAbrir(paso.id)} aria-label={t("recorrido.abrirDe", { chat: nombre })}>
              <Ficha proyecto={paso.proyecto} proyectos={proyectos} />
              <span>
                <b data-titulo title={nombre}>
                  {nombre}
                </b>
                <small>
                  {paso.proyecto} · {estado}
                </small>
              </span>
            </button>
          ) : (
            <div className="rc-quien">
              <span>
                <b data-titulo title={nombre}>
                  {nombre}
                </b>
                <small>
                  <span>{paso.proyecto}</span>
                  <span>{estado}</span>
                  {maquina ? <span>{maquina}</span> : null}
                  {chat?.modelo ? <MarcaModelo modelo={chat.modelo} effort={chat.effort} tam="compacto" tip={false} /> : null}
                </small>
              </span>
            </div>
          )
        ) : (
          <div className="rc-quien">
            <span>
              <b>{t("recorrido.loQuePaso")}</b>
              <small>{t("recorrido.vistas", { n: pasos.length })}</small>
            </span>
          </div>
        )}
        <div className="rc-nav">
          {paso ? (
            <>
              <span className="rc-n" aria-live="polite">
                {cual}
              </span>
              {angosto ? null : (
                <>
                  <button type="button" className="rc-i" data-ac="antes" aria-label={t("recorrido.anterior")} aria-disabled={n === 0 || undefined} onClick={() => ir(n - 1)}>
                    <ChevronLeft size={18} aria-hidden />
                  </button>
                  <button type="button" className="rc-i" data-ac="sigue" aria-label={t("recorrido.siguiente")} onClick={() => ir(n + 1)}>
                    <ChevronRight size={18} aria-hidden />
                  </button>
                  <button type="button" className="rc-boton" data-ac="abrir" onClick={() => props.alAbrir(paso.id)}>
                    {t("recorrido.abrirChat")}
                  </button>
                </>
              )}
              {angosto ? (
                <button type="button" className="rc-i" data-ac="saltear" aria-label={t("recorrido.saltear")} onClick={saltear}>
                  <X size={22} aria-hidden />
                </button>
              ) : (
                <button type="button" className="rc-boton" data-ac="saltear" onClick={saltear}>
                  {t("recorrido.saltear")}
                  <kbd>Esc</kbd>
                </button>
              )}
            </>
          ) : pasos.length ? (
            <button type="button" className="rc-boton" data-ac="deNuevo" onClick={() => ir(0)}>
              <RotateCcw size={16} aria-hidden />
              {t("recorrido.verDeNuevo")}
            </button>
          ) : null}
        </div>
      </header>
      {paso ? (
        <div className="rc-linea" aria-hidden="true">
          {pasos.map((p, i) => (
            <i key={p.id} data-es={i < n ? "vista" : i === n ? "va" : undefined} />
          ))}
        </div>
      ) : null}
      <div
        ref={escena}
        className="rc-escena"
        onWheel={girar}
        onPointerDown={bajar}
        onPointerMove={mover}
        onPointerUp={levantar}
        onPointerCancel={levantar}
        onClickCapture={(e) => {
          // El clic que cierra un arrastre no elige nada.
          if (arrastro.current) {
            arrastro.current = false;
            e.stopPropagation();
            e.preventDefault();
          }
        }}
        onClick={() => {
          if (vista !== "chico") setVista("chico");
          else if (pide) abrirPedido(false);
        }}
      >
        {paso ? (
          <Parada key={paso.id} paso={paso} nombre={nombre} srcDe={srcDe} inerte={pide} alAbrirFoto={(lista, i, desde) => setFoto({ lista, i, desde })}>
            <Respuesta
              paso={paso}
              nombre={nombre}
              srcDe={srcDe}
              soloAbrir={solo}
              alAbrir={() => props.alAbrir(paso.id)}
              dicho={dichos[paso.id] ?? null}
              deshacible={pendiente === paso.id}
              elegidas={elegidas[paso.id] ?? []}
              alElegir={(e) => setElegidas((x) => ({ ...x, [paso.id]: e }))}
              alContestar={contestar}
              alDeshacer={deshacer}
              alAviso={setAviso}
            />
          </Parada>
        ) : (
          <Fin pasos={pasos} siguen={props.siguen} dichos={dichos} alIr={ir} />
        )}
      </div>
      <div className="rc-pie">
        <p className="rc-aviso" role="status">
          {aviso}
        </p>
        <Pedido
          chats={chats}
          proyectos={proyectos}
          contestados={new Set(Object.keys(dichos))}
          abierta={abierta}
          cerrable={!!paso}
          elegido={elegido}
          vista={vista}
          herramientas={props.herramientas}
          alElegido={setElegido}
          alVista={setVista}
          alAbrir={abrirPedido}
          alAviso={setAviso}
          alMandar={async (destino, texto, adjuntos) => {
            await props.alPedir(destino, texto, adjuntos);
            const l = destino.tipo === "chat" ? chats.find((x) => x.id === destino.sid) : null;
            const p = destino.tipo === "nuevo" ? proyectos.find((x) => x.ruta === destino.proyecto) : null;
            setAviso(l ? t("recorrido.mandado", { chat: nombreDe(l.nombre) }) : p ? t("recorrido.empezado", { proyecto: p.titulo || p.nombre }) : t("recorrido.empezadoCasa"));
            abrirPedido(false);
          }}
        />
      </div>
      {foto ? (
        <Galeria
          inicial={foto.lista[foto.i]}
          lista={foto.lista}
          desde={foto.desde}
          alCerrar={() => setFoto(null)}
          pie={
            paso && !solo && !paso.varias && paso.opciones.length && !(paso.id in dichos) ? (
              <div className="rc-visor-ops" role="group" aria-label={paso.pregunta ?? nombre}>
                {paso.pregunta ? <p>{paso.pregunta}</p> : null}
                {paso.opciones.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    data-op={o.id}
                    onClick={() => {
                      setFoto(null);
                      contestar(o.etiqueta);
                    }}
                  >
                    {o.etiqueta}
                  </button>
                ))}
              </div>
            ) : null
          }
        />
      ) : null}
    </div>
  );
}

/** El final: cuántas preguntas quedaron y qué sigue trabajando. */
function Fin({ pasos, siguen, dichos, alIr }: { pasos: Paso[]; siguen: Datos["siguen"]; dichos: Record<string, string>; alIr: (n: number) => void }) {
  const faltan = pasos.filter((p) => p.tipo === "pregunta" && !(p.id in dichos));
  const contestados = pasos.filter((p) => p.id in dichos).length;
  const otros = siguen.filter((s) => !(s.id in dichos));
  const items = [...otros.map((s) => nombreDe(s.titulo)), ...(contestados ? [contestados === 1 ? t("recorrido.marcha.contestado") : t("recorrido.marcha.contestados", { n: contestados })] : [])];
  const lista = new Intl.ListFormat(locale(), { type: "conjunction" }).formatToParts(items);
  let elemento = 0;
  const frase = items.length === 0 ? t("recorrido.marcha.nada") : items.length === 1 && !(contestados > 1) ? t("recorrido.marcha.sigue", { quien: "\u0000" }) : t("recorrido.marcha.siguen", { quienes: "\u0000" });
  const [antes, despues] = frase.split("\u0000");
  return (
    <section className="rc-parada" data-id="fin">
      <div className="rc-fin">
        <h1>{faltan.length === 0 ? t("recorrido.fin.alDia") : faltan.length === 1 ? t("recorrido.fin.queda") : t("recorrido.fin.quedan", { n: faltan.length })}</h1>
        <p>
          {items.length ? <Girando tam={18} /> : <Check size={18} aria-hidden />}
          <span>
            {antes}
            {lista.map((x, i) => (x.type === "element" && elemento++ < otros.length ? <b key={i}>{x.value}</b> : x.value))}
            {despues}
          </span>
        </p>
        {faltan.length ? (
          <div className="rc-faltan">
            {faltan.map((p) => (
              <button key={p.id} type="button" className="rc-boton" data-ir={p.id} onClick={() => alIr(pasos.indexOf(p))}>
                {t("recorrido.contestarA", { chat: nombreDe(p.titulo) })}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
