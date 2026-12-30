// La pantalla de un worker, «el escenario»: el pedido en una frase, el logo de su modelo grande, lo que tiene entre manos y la línea
// de tiempo con lo que hizo; tocando un momento se abre su detalle. Acá sólo se arma: qué es cada cosa sale de ./escenario-logica.ts,
// y los visores de un paso y los botones los pone src/hilo/Worker.tsx.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, History, Hourglass, X } from "lucide-react";
import { latir } from "../../barra/latido";
import { t } from "../../i18n";
import { aLaHora } from "../../tiempo";
import type { Paso, VistaPasos } from "../../datos/pasos";
import { archivoDeRuta } from "../../../electron/archivo-ruta";
import { empresaDe, LogoVivo, type Mov } from "../LogoTrabaja";
import { LogoPrensa, useDesde, type PrensaViva } from "../cerebro/LogoPrensa";
import { Entero } from "../Entero";
import { FotoArchivo } from "../VerArchivo";
import { baseTira, durCorta, esCambio, falla, frasePaso, nombreDeArchivo, pensarConFila, visibles } from "../worker-datos";
import { claseDe, enMano, guardados, imagenesDe, momentos, pasoDe, pedidoDe, rotulo, soloCambios, ultimoDicho, type ClaseMomento, type EstadoEscena, type Momento } from "./escenario-logica";
import { ICONO_ESTADO, ICONO_MOMENTO, LineaDeTiempo } from "./LineaDeTiempo";
import "./escenario-estilos.css";

const MOV: Partial<Record<ClaseMomento, Mov>> = { pensar: "piensa", leer: "lee", mirar: "lee", cambiar: "escribe", guardar: "corre", probar: "corre", correr: "corre", buscar: "busca", delegar: "delega" };
const MINIATURAS = 4;
const GUARDADOS = 6;

export type PropsEscenario = {
  vista: VistaPasos;
  estado: EstadoEscena;
  /** El pedido entero; sin él no se muestra nada. */
  tarea: string | null;
  /** El nombre de la otra máquina, si no hay conexión con ella. */
  sinConexion: string | null;
  /** Por qué espera en la cola. */
  colaMotivo?: string | null;
  /** Desde cuándo no hay novedades (ms), trabado. */
  corte: number | null;
  /** Lo que dijo al terminar (la sección RESULTADO). */
  resultado: string | null;
  /** La pregunta, con sus botones. */
  pregunta: ReactNode;
  /** Tests, archivos y supuestos; `alElegir` abre el paso. */
  chips: (alElegir: (n: number) => void) => ReactNode;
  hayPruebas: boolean;
  /** Debajo de la frase, de más: cómo terminó (el último paso, la rama). */
  sub: ReactNode;
  acciones: ReactNode;
  error: string | null;
  compactando: ReactNode;
  prensa: PrensaViva;
  repeticion: ReactNode;
  /** Un paso entero: comando o ruta, cuerpo y pie. `enEscena`: sin el reloj del paso que corre (hay uno solo, arriba). */
  detalle: (p: Paso, enEscena: boolean) => ReactNode;
};

/** El logo en su caja fija; sólo se mueve cuando está a la vista. */
function Actor({ modelo, mov, insignia, estado, prensa }: { modelo: string | null; mov: Mov; insignia: ReactNode; estado: EstadoEscena; prensa: PrensaViva }) {
  // La forma del logo antes de compactar: pensando era cerebro; corriendo, consola.
  const conDesde = useDesde(prensa, mov === "piensa" ? "cerebro" : mov === "corre" ? "consola" : "logo");
  const prensando = prensa.fase !== "logo";
  const caja = useRef<HTMLDivElement>(null);
  const [visto, setVisto] = useState(true);
  useEffect(() => {
    const el = caja.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((es) => setVisto(es[es.length - 1].isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const anda = visto ? mov : "quieto";
  // El latido marca la ventana sin foco, que frena el logo (escena-trabaja.css).
  useLayoutEffect(() => {
    if (anda !== "quieto") return latir();
  }, [anda]);
  return (
    <div className="esc-actor" ref={caja} data-estado={estado}>
      <span className="esc-logo">
        {prensando ? <LogoPrensa empresa={empresaDe(modelo)} tam="grande" prensa={conDesde} /> : <LogoVivo modelo={modelo} mov={anda} />}
        <span className="esc-insignia" aria-hidden="true">
          {prensando ? null : insignia}
        </span>
      </span>
    </div>
  );
}

/** El encabezado de lo que tiene entre manos: el nombre de lo que toca y cuánto cambió. */
function CabObjeto({ p, dicho }: { p: Paso; dicho: string }) {
  const d = p.detalle;
  const clase = claseDe(p);
  const Icono = ICONO_MOMENTO[clase];
  const nombre = d.clase === "leer" || d.clase === "editar" || d.clase === "escribir" ? nombreDeArchivo(d.ruta) : d.clase === "buscar" ? d.patron : frasePaso(p);
  // Un comando se nombra con su frase, que suele estar en el título de abajo («Trabado: corre los tests»): una vez alcanza. Un archivo se
  // queda: su encabezado lleva además cuánto cambió.
  const archivo = d.clase === "leer" || d.clase === "editar" || d.clase === "escribir" || d.clase === "buscar";
  // De una foto, igual: «Mirando m.png» ya está abajo y ese renglón le come alto.
  if ((!archivo || clase === "mirar") && dicho.toLocaleLowerCase().includes(nombre.toLocaleLowerCase())) return null;
  return (
    <div className="esc-obj-cab">
      <Icono size={15} strokeWidth={2} aria-hidden="true" />
      <b>{nombre}</b>
      {d.clase === "editar" || d.clase === "escribir" ? (
        <span className="wk-cnt">
          {d.mas ? <span className="wk-mas">+{d.mas}</span> : null}
          {d.menos ? <span className="wk-menos">−{d.menos}</span> : null}
        </span>
      ) : null}
    </div>
  );
}

export function Escenario(x: PropsEscenario) {
  const { vista, estado, sinConexion, corte } = x;
  const vive = estado === "trabajando" || estado === "trabado";
  const pasos = useMemo(() => visibles(vista.pasos), [vista.pasos]);
  const todos = useMemo(() => momentos(pasos), [pasos]);
  const [solo, setSolo] = useState(false);
  const filtrados = useMemo(() => (solo ? soloCambios(todos) : todos), [todos, solo]);
  const cambios = useMemo(() => pasos.filter(esCambio).length, [pasos]);
  const [abierto, setAbierto] = useState<number | null>(null);
  const momento = abierto === null ? null : (filtrados.find((m) => m.ps.some((p) => p.n === abierto)) ?? null);
  const desde = useRef<HTMLElement | null>(null);
  const abrir = (n: number) => {
    desde.current = document.activeElement as HTMLElement | null;
    setAbierto(n);
  };
  const cerrar = () => {
    setAbierto(null);
    desde.current?.focus?.();
  };
  // Elegir desde los chips: aunque «Sólo cambios» lo esconda.
  const elegir = (n: number) => {
    if (solo && !pasos.some((p) => p.n === n && esCambio(p))) setSolo(false);
    abrir(n);
  };

  const corriendo = [...pasos].reverse().find((p) => p.estado === "corriendo") ?? null;
  const conFila = [...pasos].reverse().find((p) => p.detalle.clase !== "pensar" || pensarConFila(p)) ?? null;
  const ahora = vive ? (corriendo ?? conFila ?? pasos[pasos.length - 1] ?? null) : null;
  const mano = enMano(pasos);
  const fallado = [...pasos].reverse().find(falla) ?? null;
  // Lo que se muestra en el medio: el paso que tiene entre manos; terminado, la entrega.
  const objeto = vive ? mano : estado === "falla" || estado === "frenado" ? fallado : null;
  const entrega = estado === "listo" || estado === "medias" || estado === "siguio" || ((estado === "falla" || estado === "frenado") && !objeto);
  const clase = ahora ? claseDe(ahora) : null;
  const mov: Mov = estado === "trabajando" && !sinConexion && clase ? (MOV[clase] ?? "quieto") : "quieto";
  const Insignia = estado === "trabajando" ? (clase ? ICONO_MOMENTO[clase] : null) : ICONO_ESTADO[estado];

  const dicho = ultimoDicho(vista.pasos);
  let titulo: string;
  if (estado === "trabajando") titulo = !ahora ? t("wk.espera") : clase === "pensar" && ahora.estado === "corriendo" ? t("esc.ahora.pensar") : frasePaso(ahora);
  else if (estado === "trabado") titulo = ahora ? t("wk.trabadoEn", { q: minuscula(frasePaso(ahora)) }) : t("wk.trabadoSolo");
  else if (estado === "falla") titulo = t("wk.tituloFalla");
  else if (estado === "frenado") titulo = t("wk.tituloFrenado");
  else if (estado === "pide") titulo = t("wk.tituloDecision");
  else if (estado === "medias" || estado === "siguio") titulo = t(estado === "medias" ? "estado.medias" : "estado.siguio");
  else if (estado === "cola") titulo = t("esc.cola");
  else titulo = t("esc.fin.listo");

  const imagenes = useMemo(() => imagenesDe(pasos), [pasos]);
  const guardado = useMemo(() => guardados(pasos), [pasos]);
  const archivos = vista.encabezado.archivos.length;
  const cero = baseTira(pasos, vista.encabezado.inicio, vista.omitidos);
  const pedido = x.tarea ? pedidoDe(x.tarea) : "";
  const [brief, setBrief] = useState(false);

  return (
    <>
      <div className="esc-rollo">
        <div className="esc-in" data-estado={estado}>
          {x.tarea ? (
            <header className="esc-pedido">
              <p>
                <span className="esc-pidio">{t("esc.pidio")}: </span>
                {pedido}{" "}
                <button type="button" className="esc-brief-b" aria-expanded={brief} onClick={() => setBrief(!brief)}>
                  {brief ? t("esc.briefCerrar") : t("esc.brief")}
                </button>
              </p>
              {brief ? (
                <div className="esc-brief" tabIndex={0}>
                  {x.tarea}
                </div>
              ) : null}
            </header>
          ) : null}

          <section className="esc-escena" aria-label={t("wk.resultado")} data-estado={estado}>
            <Actor modelo={vista.encabezado.modelo ?? null} mov={mov} estado={estado} prensa={x.prensa} insignia={Insignia ? <Insignia size={18} strokeWidth={2.4} /> : null} />
            <div className="esc-obj" data-que={x.pregunta ? "pregunta" : entrega ? "entrega" : estado === "cola" ? "cola" : objeto ? "paso" : "nada"}>
              {x.pregunta ? (
                x.pregunta
              ) : entrega ? (
                <div className="esc-entregado">
                  <h3>{t("esc.entrega")}</h3>
                  {x.resultado ? <Entero texto={x.resultado} className="wk-txt" /> : <p className="esc-vacio">{t("wk.sinResultado")}</p>}
                  {x.chips(elegir)}
                  {x.hayPruebas ? null : <p className="esc-vacio">{t("esc.noProbo")}</p>}
                </div>
              ) : estado === "cola" ? (
                <div className="esc-espera">
                  <Hourglass size={28} strokeWidth={1.6} aria-hidden="true" />
                  <p>{x.colaMotivo || t("esc.cola")}</p>
                </div>
              ) : objeto ? (
                <div className="esc-paso" key={objeto.n}>
                  <CabObjeto p={objeto} dicho={titulo} />
                  {x.detalle(objeto, true)}
                </div>
              ) : (
                <p className="esc-vacio">{t("esc.nada")}</p>
              )}
            </div>
            <div className="esc-leyenda">
              <div className="esc-dice">
                <h2 className="esc-tit">{titulo}</h2>
                {estado === "trabado" && corte !== null ? <p className="esc-aviso">{t("esc.sinNovedad", { h: aLaHora(corte / 1000) })}</p> : null}
                {sinConexion ? <p className="esc-aviso">{t("esc.sinConexion", { m: sinConexion })}</p> : null}
                {estado === "trabajando" && ahora && ahora.estado !== "corriendo" ? <p className="esc-sub">{t("wk.pensandoProx")}</p> : null}
                {x.sub ? <p className="esc-sub">{x.sub}</p> : null}
                {vive && dicho ? <p className="esc-dicho">«{dicho}»</p> : null}
                {(estado === "pide" || (!entrega && (estado === "falla" || estado === "frenado"))) && x.resultado ? <Entero texto={x.resultado} className="wk-txt esc-sub" /> : null}
                {x.compactando}
              </div>
              {x.error ? (
                <div className="caja-error" role="alert">
                  {x.error}
                </div>
              ) : null}
              <div className="wk-acc esc-acc">{x.acciones}</div>
            </div>
          </section>

          <LineaDeTiempo
            momentos={filtrados}
            estado={estado}
            abierto={momento?.n ?? null}
            alAbrir={(m: Momento) => (momento?.n === m.n ? cerrar() : abrir(pasoDe(m).n))}
            cero={cero}
            omitidos={solo ? 0 : vista.omitidos}
            vacio={!pasos.length ? t("wk.sinPasos") : !filtrados.length ? t("wk.sinCambios") : null}
            controles={
              <div className="esc-controles">
                {pasos.length ? (
                  <button type="button" className="wk-solo" role="switch" aria-checked={solo} onClick={() => setSolo(!solo)}>
                    <span className="wk-solo-t" aria-hidden="true">
                      <i />
                    </span>
                    {t("wk.soloCambios")}
                    <span className="wk-solo-n">{cambios}</span>
                  </button>
                ) : null}
                {x.repeticion}
              </div>
            }
          />

          {guardado.length || imagenes.length || (!entrega && (archivos || pasos.length)) ? (
            <div className="esc-dejo">
              {guardado.length ? (
                <section className="esc-guardados">
                  <h4>{guardado.length === 1 ? t("esc.cambios1") : t("esc.cambiosN", { n: guardado.length })}</h4>
                  <ul>
                    {guardado.length > GUARDADOS ? <li className="esc-mas">{t("esc.mas", { n: guardado.length - GUARDADOS })}</li> : null}
                    {guardado.slice(-GUARDADOS).map((g) => (
                      <li key={g.n}>
                        <button type="button" onClick={() => elegir(g.n)}>
                          <History size={13} strokeWidth={2} aria-hidden="true" />
                          <span>{g.mensaje ?? t("esc.sinMensaje")}</span>
                          {g.hash ? <span className="wk-hash">{g.hash}</span> : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {imagenes.length ? (
                <section className="esc-imagenes">
                  <h4>{imagenes.length === 1 ? t("esc.img1") : t("esc.imgN", { n: imagenes.length })}</h4>
                  <div className="esc-minis">
                    {imagenes.slice(-MINIATURAS).map((i) => {
                      const a = archivoDeRuta(i.ruta, "leer");
                      return a?.absoluta ? (
                        <FotoArchivo key={i.ruta} a={a} />
                      ) : (
                        <button key={i.ruta} type="button" className="ui-chip wk-chip" onClick={() => elegir(i.n)}>
                          {nombreDeArchivo(i.ruta)}
                        </button>
                      );
                    })}
                  </div>
                </section>
              ) : null}
              {!entrega && (archivos || pasos.length) ? (
                <section className="esc-archivos">
                  <h4>{archivos ? (archivos === 1 ? t("wk.arch1") : t("wk.archN", { n: archivos })) : t("esc.pruebas")}</h4>
                  {x.chips(elegir)}
                  {x.hayPruebas ? null : <p className="esc-vacio">{t(vive ? "esc.sinPruebas" : "esc.noProbo")}</p>}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
      {momento ? <Detalle m={momento} elegido={abierto!} alElegir={setAbierto} alCerrar={cerrar} detalle={x.detalle} vive={vive} ahora={estado === "trabajando" && momento === filtrados[filtrados.length - 1]} /> : null}
    </>
  );
}

const minuscula = (s: string) => (s.length > 1 && s[1] === s[1].toLocaleLowerCase() ? s[0].toLocaleLowerCase() + s.slice(1) : s);

/** El detalle de un momento: sus pasos y, del elegido, todo. */
function Detalle({ m, elegido, alElegir, alCerrar, detalle, vive, ahora }: { m: Momento; elegido: number; alElegir: (n: number) => void; alCerrar: () => void; detalle: PropsEscenario["detalle"]; vive: boolean; ahora: boolean }) {
  const p = m.ps.find((q) => q.n === elegido) ?? pasoDe(m);
  const cerrarB = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    cerrarB.current?.focus({ preventScroll: true });
  }, []);
  // Al abrir, el elegido a la vista; lo que llegue después no mueve nada.
  useLayoutEffect(() => {
    lista.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [m.n]);
  return (
    <aside
      className="esc-det"
      aria-label={t("esc.detalle")}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        alCerrar();
      }}
    >
      <header>
        <b>{rotulo(m, ahora)}</b>
        <button ref={cerrarB} type="button" className="esc-cerrar" aria-label={t("esc.cerrar")} data-tip={t("esc.cerrar")} onClick={alCerrar}>
          <X size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      {m.ps.length > 1 ? (
        <ul className="esc-det-pasos" ref={lista}>
          {m.ps.map((q) => {
            const Icono = ICONO_MOMENTO[claseDe(q)];
            return (
              <li key={q.n}>
                <button type="button" aria-current={q.n === p.n ? "step" : undefined} data-mal={falla(q) ? "" : undefined} onClick={() => alElegir(q.n)}>
                  {falla(q) ? <X size={13} strokeWidth={2.6} aria-hidden="true" /> : <Icono size={13} strokeWidth={2} aria-hidden="true" />}
                  <span>{frasePaso(q, vive)}</span>
                  {falla(q) ? <em>{t("wk.chipFalla")}</em> : null}
                  {q.dur !== null && q.dur >= 1000 ? <span className="wk-dur">{durCorta(q.dur)}</span> : null}
                  <ChevronRight size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="esc-det-paso" data-t={p.tipo} key={p.n}>
        <p className="esc-det-frase">{frasePaso(p, vive)}</p>
        {detalle(p, false)}
      </div>
    </aside>
  );
}
