// La actividad de un líder de la app: una línea con el estado, el tiempo y el último paso.
// El detalle, las herramientas en paralelo y el progreso se ven al abrirla. Un error queda a la vista.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Activity, Brain, ChevronDown, ChevronRight, FoldVertical, Hand, MessageSquare, Pause, X, type LucideIcon } from "lucide-react";
import type { HaceLider } from "../datos/contrato";
import { latir } from "../barra/latido";
import { Reloj } from "../barra/piezas";
import { t } from "../i18n";
import { duracionFina, pintorDura } from "../tiempo";
import { alScroll, bajar, seguidor, seguir } from "./seguir";
import { cuentaMas, cuentaPasos, detalleLinea, estadoDe, iconoDe, lineaPaso, muyLargo, ocultarSecretos, PASOS, primeraLineaPensada, textoDetalle, ultimaFrasePensada, vistaDe, type Actividad as Act, type EstadoParalela, type Icono, type Paralela, type Paso, type Salida } from "./actividad-logica";
import type { LineaTiempo } from "./linea-tiempo";
import { Tierno } from "./Tierno";
import { EnlaceArchivo } from "./VerArchivo";
import { marcaModelo } from "../ui/marca-modelo";
import { MarcaModelo } from "../ui/MarcaModelo";
import { claseDeClave, esEspera, type ClaseAccion } from "./accion-tipo";
import { IconoClave } from "./IconoAccion";

/** Los dibujos que no son una herramienta; los de las herramientas salen del mapa único (./accion-tipo.ts) con su color suave. */
const PROPIOS: Record<string, LucideIcon> = {
  pensar: Brain,
  texto: MessageSquare,
  permiso: Hand,
  compactar: FoldVertical,
  quieto: Pause,
  trabajo: Activity,
};

const claseLineaPasos = "tv-linea flex w-full min-w-0 items-center gap-[var(--esp-2)] px-[var(--esp-1)] min-h-[var(--esp-8)] text-left text-[length:var(--letra-5)] text-[color:var(--texto-5)] tabular-nums whitespace-nowrap";
export const claseTextoPasos = "min-w-0 truncate";
export const claseEstadoPasos = "max-w-[50%] shrink-0 truncate";

/** El mismo control para el progreso en vivo y el resumen de un turno terminado. */
export function LineaPasos({ children, abierto, alAbrir }: { children: ReactNode; abierto: boolean; alAbrir?: (abierto: boolean) => void }) {
  if (!alAbrir) return <div className={claseLineaPasos}>{children}</div>;
  return (
    <button type="button" data-linea-pasos="" className={`${claseLineaPasos} cursor-pointer rounded-[var(--r-xs)] hover:text-[color:var(--texto-3)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--texto-5)]`} aria-expanded={abierto} onClick={() => alAbrir(!abierto)}>
      <ChevronRight className="shrink-0 data-[abierto]:rotate-90" data-abierto={abierto ? "" : undefined} size={13} aria-hidden="true" />
      {children}
    </button>
  );
}

/**
 * La señal de vida de la línea de estado: pista circular completa y tenue con un arco que gira (`gira-arco` de `latido.ts`)
 * alrededor del ícono de la acción. En permiso, espera, quieto o movimiento reducido queda un anillo entero sin giro.
 */
function Senal({ clave = "trabajo", clase = "neutro", gira = true }: { clave?: string; clase?: ClaseAccion; gira?: boolean }) {
  useEffect(() => {
    if (gira) latir();
  }, [gira]);
  return (
    <span className="tv-senal" data-icono={clave} data-clase={clase} data-quieto={gira ? undefined : ""} aria-hidden="true">
      <svg className="tv-pista" viewBox="0 0 28 28" aria-hidden="true">
        <circle cx="14" cy="14" r="12.5" fill="none" stroke="currentColor" strokeWidth="1.75" />
      </svg>
      {gira ? (
        <svg className="tv-aro gira-arco" viewBox="0 0 28 28" aria-hidden="true">
          <circle cx="14" cy="14" r="12.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeDasharray="24 55" transform="rotate(-90 14 14)" />
        </svg>
      ) : null}
      <span className="tv-senal-ic" key={clave}>
        <IconoClave clave={clave} propios={PROPIOS} className="tv-senal-svg" size={14} />
      </span>
    </span>
  );
}

/** Antes del primer dato del motor, o en un líder de terminal que sólo avisa que está ocupado. */
export function TrabajoSinDetalle({ desde }: { desde: number | null }) {
  const reloj = useMemo(() => (desde !== null ? pintorDura(desde) : null), [desde]);
  return (
    <div className="tv" data-estado="corre" data-clase="neutro">
      <div className="tv-viva" role="status">
        <LineaPasos abierto={false}>
          <Senal clave="trabajo" clase="neutro" gira />
          <span className="tv-encabezado">
            <span className="tv-accion">{t("estado.trabajando")}</span>
            {reloj ? <Reloj className="tv-tiempo" aria-live="off" pintor={reloj} /> : null}
          </span>
        </LineaPasos>
      </div>
    </div>
  );
}

/** Un texto entero: lo muy largo se pliega (con fundido abajo) y "Ver todo" lo despliega. Nunca se corta con "…". */
function Entero({ texto, className }: { texto: string; className: string }) {
  const [abierto, setAbierto] = useState(false);
  const pliega = muyLargo(texto);
  return (
    <div className="tv-ent">
      <span className={pliega && !abierto ? `${className} tv-pliega` : className}>{texto}</span>
      {pliega ? (
        <button type="button" className="tv-mas" aria-expanded={abierto} onClick={() => setAbierto((x) => !x)}>
          {abierto ? t("hz.menos") : t("hz.todo")}
          <ChevronDown className="tv-fl" size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * Un pensamiento: una línea compacta y gris ("Pensó: " y su primera línea, con "…" si no entra) que es un botón; un clic lo despliega
 * entero y otro lo pliega. Nada se pierde al llegar el siguiente: cada uno es su propia línea. El que todavía llega (`vivo`) dice
 * "Pensando…" y, plegado, muestra la última frase que escribió en esa misma línea (no empuja la conversación); abierto, sigue lo último que
 * escribe hasta que se sube.
 */
export function Pensamiento({ texto, vivo = false, abierto: inicial = false }: { texto: string; vivo?: boolean; abierto?: boolean }) {
  const [manual, setManual] = useState<boolean | null>(inicial ? true : null);
  const abierto = manual ?? false;
  const caja = useRef<HTMLDivElement>(null);
  const seg = useRef(seguidor()).current;
  const abrio = useRef(false);
  useLayoutEffect(() => {
    const u = caja.current;
    if (!u) return void (abrio.current = false);
    if (!abrio.current) {
      abrio.current = true;
      if (vivo) bajar(u, seg);
      else seg.pegado = false;
    } else if (vivo) seguir(u, seg);
  });
  return (
    <div className="tv-pl" data-abierto={abierto ? "" : undefined} data-vivo={vivo ? "" : undefined}>
      <button type="button" className="tv-pb" aria-expanded={abierto} onClick={() => setManual(!abierto)}>
        <ChevronRight className="tv-pf" size={11} strokeWidth={2} aria-hidden="true" />
        <span className="tv-pq">{vivo ? t("turno.pensando") : `${t("turno.penso")}:`}</span>
        {abierto ? null : <span className="tv-pr">{vivo ? ultimaFrasePensada(texto) : primeraLineaPensada(texto)}</span>}
      </button>
      {abierto ? (
        <div className="tv-pe" ref={caja} onScroll={(e) => alScroll(e.currentTarget, seg)}>
          {texto}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Varios pensamientos de un mismo tramo en UNA fila plegada ("Pensó · 10"); abierta, cada uno es su `Pensamiento` de siempre. Con uno solo
 * no hace falta: se pinta él (`Pensados`).
 */
export function PensamientosGrupo({ items, abierto: inicial = false }: { items: string[]; abierto?: boolean }) {
  const [abierto, setAbierto] = useState(inicial);
  return (
    <div className="tv-pl tv-pg" data-abierto={abierto ? "" : undefined}>
      <button type="button" className="tv-pb" aria-expanded={abierto} onClick={() => setAbierto((x) => !x)}>
        <ChevronRight className="tv-pf" size={11} strokeWidth={2} aria-hidden="true" />
        <span className="tv-pq">{t("turno.penso.n", { n: items.length })}</span>
      </button>
      {abierto ? (
        <div className="tv-pgl">
          {items.map((x, i) => (
            <Pensamiento key={i} texto={x} abierto={inicial} />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Los pensamientos de un tramo: los terminados, plegados en un solo grupo si son más de uno (si es uno, como siempre) y, si el último
 * todavía llega (`vivo`), ése aparte, debajo, a la vista.
 */
export function Pensados({ items, vivo = false, abierto = false }: { items: string[]; vivo?: boolean; abierto?: boolean }) {
  const hechos = vivo ? items.slice(0, -1) : items;
  return (
    <>
      {hechos.length > 1 ? <PensamientosGrupo items={hechos} abierto={abierto} /> : hechos.map((x, i) => <Pensamiento key={i} texto={x} abierto={abierto} />)}
      {vivo && items.length ? <Pensamiento texto={items[items.length - 1]} vivo abierto={abierto} /> : null}
    </>
  );
}

/** El estado de una herramienta del progreso (corriendo / ok / error), con el mismo punto que en el trabajo del turno. */
const EstadoLinea = ({ estado }: { estado: Extract<LineaTiempo, { tipo: "herramienta" }>["estado"] }) =>
  estado ? (
    <span className="ll-e" data-e={estado}>
      {t(`llamada.${estado}`)}
    </span>
  ) : null;

/**
 * El progreso del turno de un motor que deja ver su razonamiento: lo que fue pasando, en orden (los pensamientos terminados, plegados,
 * y las herramientas con su ícono, su nombre y su archivo o comando) y, abajo, el pensamiento que todavía llega escribiéndose. Una
 * ventana que sigue lo último que llegó hasta que se sube. No tapa la respuesta: vive dentro de la tarjeta.
 */
function Progreso({ lineas, pensando }: { lineas: LineaTiempo[]; pensando: string }) {
  const caja = useRef<HTMLUListElement>(null);
  const seg = useRef(seguidor()).current;
  const abrio = useRef(false);
  useLayoutEffect(() => {
    const u = caja.current;
    if (!u) return void (abrio.current = false);
    if (!abrio.current) {
      abrio.current = true;
      bajar(u, seg);
    } else seguir(u, seg);
  });
  const vivo = pensando.trim();
  if (!lineas.length && !vivo) return null;
  // Los pensamientos terminados, si son varios, en un solo grupo arriba: nunca N filas sueltas entre las herramientas.
  const pensados = lineas.flatMap((x) => (x.tipo === "pensamiento" ? [x.texto] : []));
  const agrupa = pensados.length > 1;
  return (
    // Dentro de un `role=status`: ni el texto que llega ni cada línea se anuncian de a pedazos.
    <ul className="tv-lt" ref={caja} aria-label={t("hz.progreso")} aria-live="off" onScroll={(e) => alScroll(e.currentTarget, seg)}>
      {agrupa ? (
        <li key="grupo" className="tv-li" data-k="pensamiento">
          <PensamientosGrupo items={pensados} />
        </li>
      ) : null}
      {lineas.map((x) => {
        if (x.tipo === "pensamiento")
          return agrupa ? null : (
            <li key={x.key} className="tv-li" data-k="pensamiento">
              <Pensamiento texto={x.texto} />
            </li>
          );
        return (
          <li key={x.key} className="tv-li" data-k="herramienta">
            <IconoClave clave={x.icono} propios={PROPIOS} className="tv-ic" />
            <span className="tv-ln">{x.nombre}</span>
            <Entero texto={x.detalle} className="tv-pt" />
            {x.archivo ? <EnlaceArchivo a={x.archivo} /> : null}
            <EstadoLinea estado={x.estado} />
          </li>
        );
      })}
      {vivo ? (
        <li key="vivo" className="tv-li" data-k="vivo">
          <Pensamiento texto={vivo} vivo />
        </li>
      ) : null}
    </ul>
  );
}

type Props = {
  act: Act;
  /** Lo que hace (o lo último que hizo, si el turno falló): de acá sale el título. */
  hace: HaceLider | null;
  pasos: Paso[];
  /** Cuántos pasos lleva el turno (`pasos` guarda los últimos). */
  pasosN?: number;
  /** Desde cuándo responde el líder (s), o `null`. */
  desde: number | null;
  /** Los tokens de salida del turno, ya escritos ("1,2k"), o `null`. */
  tokens: string | null;
  /** Con los mensajes tiernos prendidos, la frase de siempre en vez del verbo genérico (pensando / escribiendo). */
  tierno?: string;
  /**
   * Un motor que deja ver su razonamiento: lo que lleva el turno (puede estar vacío), en orden: los pensamientos terminados y las
   * herramientas (`lineaDeTiempo`) y el pensamiento que todavía llega. `undefined`: no lo deja ver, y se muestran los pasos de siempre.
   */
  razon?: { lineas: LineaTiempo[]; pensando: string };
  /** Las herramientas que el último mensaje lanzó juntas y cómo va cada una (`paralelasDe`): con dos o más sin terminar, la tarjeta las cuenta. */
  paralelas?: Paralela[];
  /** Qué modelo (su id) y esfuerzo corre ("claude-sonnet-5-5", "high"), cuando se saben. */
  modelo?: string | null;
  effort?: string | null;
  /** La última línea de lo que devolvió el comando. */
  salida?: Salida | null;
  /** El comando entero, con sus renglones ("Ver todo"). */
  crudo?: string | null;
  /** Hace 2 min que no llega nada: desde cuándo (ms). */
  quieto?: number | null;
  /** Una herramienta andando sin soltar nada desde hace tanto (ms): no es un cuelgue, la tarjeta sigue como trabajando y lo dice en neutro. */
  callado?: number | null;
  /** "Ver todo" abierto (lo guarda quien la monta: sigue abierto en el próximo turno). */
  abierto: boolean;
  alAbrir: (abierto: boolean) => void;
  /** El turno terminó mal: cuánto duró y el error, a la vista. */
  fallo?: { dura: number | null; error: ReactNode };
  /** Se está yendo: el turno terminó bien y la tarjeta se pliega. */
  saliendo?: boolean;
};

const estadoVisible = (quieto: boolean, fallo: boolean) => (fallo ? "fallo" : quieto ? "quieto" : "corre");

const ESTADO_PARALELA = { corriendo: "hz.c.e.corriendo", espera: "hz.c.e.espera", listo: "hz.c.e.listo", error: "hz.c.e.error" } as const satisfies Record<EstadoParalela, string>;

/** Cómo se llama una herramienta en su ficha: un subagente, por su nombre en palabras. */
const nombreFicha = (x: Paralela) => (x.icono === "delegar" && (x.nombre === "Task" || x.nombre === "Agent") ? t("hz.c.subagente") : x.nombre);

export function Actividad({ act, hace, pasos, pasosN, desde, tokens, tierno, razon, paralelas = [], modelo, effort, salida, crudo, quieto = null, callado = null, abierto, alAbrir, fallo, saliendo }: Props) {
  const [todos, setTodos] = useState(false);
  const dura = useMemo(() => (desde !== null ? pintorDura(desde) : null), [desde]);
  const sinNovedad = useMemo(() => (quieto !== null ? pintorDura(quieto / 1000, () => `${t("hz.quieto")} `) : null), [quieto]);
  const sinSalida = useMemo(() => (callado !== null ? pintorDura(callado / 1000, () => `${t("hz.callado")} `) : null), [callado]);
  const conRazon = !!razon && !fallo;
  const vista = vistaDe({ act, hace, pasos, salida, pensando: razon?.pensando, fallo: !!fallo, paralelas });
  const enParalelo = vista.n !== null;
  const lineas = pasos
    .map((p) => ({ l: lineaPaso(p), i: iconoDe(p.hace) }))
    .filter((x): x is { l: string; i: Icono } => x.l !== null)
    .map((x) => ({ ...x, l: ocultarSecretos(x.l) }));
  // Con el progreso a la vista (pensamientos y herramientas en orden) los pasos de atrás sobran: serían lo mismo dos veces.
  const vis = conRazon ? [] : todos ? lineas : lineas.slice(0, PASOS);
  const ocultos = conRazon ? 0 : lineas.length - PASOS;
  const estado = estadoDe(act);
  // Lo entero de lo que arriba se ve en una línea: el comando con sus renglones, la pregunta o el permiso. Con varias a la vez no es de ninguna.
  const entero = ocultarSecretos(enParalelo ? "" : act.tipo === "permiso" ? textoDetalle(act) : hace?.que === "herramienta" ? (crudo ?? (act.detalle !== hace.nombre ? act.detalle : "")) : "");
  const descripcion = ocultarSecretos(!enParalelo && act.tipo !== "permiso" && hace?.que === "herramienta" ? (hace.desc ?? "") : "");
  const devuelto = !enParalelo && hace?.que === "herramienta" ? (salida?.linea ?? "") : "";
  const hayProgreso = conRazon && (razon.lineas.length > 0 || !!razon.pensando.trim());
  const hayCuerpo = !!entero || !!descripcion || !!devuelto || enParalelo || lineas.length > 0 || hayProgreso;
  const cuenta = [tokens, pasosN ? cuentaPasos(pasosN) : null].filter(Boolean).join(" · ");
  const detalle = vista.detalle;
  const anterior = detalle.tipo === "texto" && act.tipo !== "permiso" && razon?.pensando.trim() && lineas[0]?.l ? t("hz.c.antes", { d: lineas[0].l }) : null;
  const esperaTarea = !enParalelo && !salida && act.tipo !== "permiso" && hace?.que === "herramienta" && esEspera(hace.nombre, hace.detalle);
  const accion = esperaTarea ? t("hz.c.esperaTarea") : vista.verbo;
  const claveSenal = sinNovedad ? "quieto" : act.tipo === "permiso" ? "permiso" : enParalelo ? "fondo" : esperaTarea ? "esperar" : act.icono;
  const claseSenal = claseDeClave(claveSenal);
  const paralelasEnEspera = enParalelo && !paralelas.some((x) => x.estado === "corriendo");
  const giraSenal = !sinNovedad && act.tipo !== "permiso" && !esperaTarea && !paralelasEnEspera;
  const detalleBar = detalleLinea({ act, hace, vista, salida, anterior, fallo: !!fallo, esperaTarea });
  const hayDetalleVivo = hayCuerpo || !!modelo || !!cuenta || !!sinSalida;
  const marca = marcaModelo(modelo, effort);
  const modeloDetalle = marca ? (
    <span className="tv-modelo" aria-label={[t("hz.modelo"), marca.nombre, marca.esfuerzo, cuenta].filter(Boolean).join(" · ")} data-tip={cuenta || undefined} tabIndex={cuenta ? 0 : undefined}>
      <MarcaModelo modelo={modelo} effort={effort} tam="compacto" tip={false} />
    </span>
  ) : null;
  if (saliendo) return null;
  return (
    <div className="tv" data-t={act.tipo} data-e={estado} data-estado={estadoVisible(quieto !== null, !!fallo)} data-clase={claseSenal} data-abierto={abierto ? "" : undefined} data-error={fallo ? "" : undefined}>
      <div className={fallo ? "tv-raiz tv-tar" : "tv-raiz"}>
        {fallo ? (
          <>
            <span className="tv-an" data-clase="fallo" aria-hidden="true">
              <i className="tv-arco" />
              <X size={16} strokeWidth={2.2} />
            </span>
            <div className="tv-cu">
              <div className="tv-1">
                <span className="tv-v">{vista.verbo}</span>
                {vista.sub ? <span className="tv-sub">{vista.sub}</span> : null}
              </div>
              {/* `aria-live` apagado: lo que cambia solo no se anuncia de a pedazos. */}
              <div className="tv-2" aria-live="off">
                {detalle.tipo === "mono" || detalle.tipo === "texto" ? (
                  <span className="tv-out" key={detalle.texto} data-mono={detalle.tipo === "mono" ? "" : undefined}>
                    {detalle.texto}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="tv-der">
              <span className="tv-est">
                <X size={14} strokeWidth={2.4} aria-hidden="true" />
                {t("hz.t.error")}
                {fallo.dura !== null ? ` · ${duracionFina(fallo.dura)}` : ""}
              </span>
              {modeloDetalle}
            </div>
            {hayCuerpo ? (
              <button type="button" className="tv-ver" aria-expanded={abierto} onClick={() => alAbrir(!abierto)}>
                {abierto ? t("hz.menos") : t("hz.todo")}
                <ChevronDown className="tv-fl" size={12} strokeWidth={2} aria-hidden="true" />
              </button>
            ) : null}
            <div className="tv-err" role="status">{fallo.error}</div>
          </>
        ) : (
          <div className="tv-viva" role="status">
            <LineaPasos abierto={abierto} alAbrir={hayDetalleVivo ? alAbrir : undefined}>
              <Senal clave={claveSenal} clase={claseSenal} gira={giraSenal} />
              <span className="tv-encabezado">
                <span className="tv-accion" data-tip={accion}>{accion}</span>
                {dura ? <Reloj pintor={dura} className="tv-tiempo" aria-live="off" /> : null}
              </span>
              {/* El reloj y las frases rotativas no se anuncian a cada cambio. */}
              {sinNovedad ? (
                <>
                  <span className="sr-only">{t("hz.sinNovedad")}</span>
                  <Reloj pintor={sinNovedad} className={`${claseTextoPasos} tv-detalle`} aria-hidden="true" />
                </>
              ) : tierno ? (
                <span className={`${claseTextoPasos} tv-detalle`} aria-hidden="true"><Tierno semilla={tierno} limpia /></span>
              ) : detalleBar.texto ? (
                <span className={`${claseTextoPasos} tv-detalle`} data-tip={detalleBar.tip || undefined}>{detalleBar.texto}</span>
              ) : null}
            </LineaPasos>
          </div>
        )}
        {(fallo ? hayCuerpo : abierto && hayDetalleVivo) ? (
          // En el error el pliegue conserva su transición. En vivo los pasos se arman al abrir.
          <div className="tv-plieg">
            <div className="tv-cuerpo" inert={!abierto}>
              {fallo ? null : modeloDetalle}
              {sinSalida ? <Reloj pintor={sinSalida} className="tv-cuenta" /> : null}
              {descripcion ? (
                <div className="tv-det" data-fija="">
                  <span className="tv-dt">{descripcion}</span>
                </div>
              ) : null}
              {entero ? (
                <div className="tv-det" data-fija={act.tipo === "permiso" ? "" : undefined}>
                  {act.tipo === "permiso" ? null : <IconoClave clave={claveSenal} propios={PROPIOS} className="tv-ic" size={13} />}
                  <span className="tv-dt">{entero}</span>
                </div>
              ) : null}
              {devuelto ? (
                <div className="tv-det">
                  <span className="tv-dt">{t("hz.c.salida", { d: devuelto })}</span>
                </div>
              ) : null}
              {enParalelo && detalle.tipo === "chips" ? (
                <ul className="tv-pasos">
                  {detalle.items.map((x, i) => (
                    <li key={i}>
                      <IconoClave clave={x.icono} propios={PROPIOS} className="tv-ic" />
                      <span className="tv-pt">{[`${nombreFicha(x)} · ${t(ESTADO_PARALELA[x.estado])}`, x.detalle].filter(Boolean).join(" — ")}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {vis.length ? (
                <ul className="tv-pasos">
                  {vis.map((p, i) => {
                    return (
                      <li key={i}>
                        <IconoClave clave={p.i} propios={PROPIOS} className="tv-ic" />
                        <Entero texto={p.l} className="tv-pt" />
                      </li>
                    );
                  })}
                </ul>
              ) : null}
              {ocultos > 0 ? (
                <button type="button" className="tv-mas" aria-expanded={todos} onClick={() => setTodos((x) => !x)}>
                  {todos ? t("hz.menos") : cuentaMas(ocultos)}
                  <ChevronDown className="tv-fl" size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              ) : null}
              {conRazon ? <Progreso lineas={razon.lineas} pensando={razon.pensando} /> : null}
              {/* Lo mismo que el tooltip del modelo, para quien no tiene mouse (el celular). */}
              {cuenta ? <span className="tv-cuenta">{cuenta}</span> : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
