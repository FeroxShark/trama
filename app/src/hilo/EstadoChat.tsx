// Cómo va un chat, de un vistazo y sin preguntarlo. Mientras el líder espera workers, una tira arriba de la caja: «Esperando 3 workers», con
// el nombre corto y el estado de cada uno. Tocándola (o con «Cómo va» de la cabecera, o, en la computadora, al volver después de 30 minutos) se abre la tarjeta:
// Hecho, Corre ahora y Te toca a vos. Los datos los arma estado-chat-logica.ts con lo que ya hay; ningún modelo escribe nada acá.
// Lo único que se mueve es el anillo de la tira (latido.ts: se corta con «reducir movimiento» y baja sin foco); los «hace 12 m», el reloj compartido.
import { memo, useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, CircleCheck, CircleHelp, CirclePause, CirclePlay, CircleX, Clock, Copy, Hand, ListChecks, ShieldQuestion, TriangleAlert, X, type LucideIcon } from "lucide-react";
import { esAngosto, useAngosto } from "../angosto";
import { Reloj } from "../barra/piezas";
import { copiarConAviso } from "../copiar";
import type { Hilo, Lider } from "../datos/contrato";
import { useSesion } from "../datos/sesion-viva";
import { useTableroVivo } from "../datos/tablero-vivo";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { pedirItem } from "../paneles/tablero-abrir";
import { pintorEsperaCupo, pintorHace } from "../tiempo";
import { Girando } from "../ui/Girando";
import { IcDecidir, IcProbar } from "../ui/iconos";
import { FormDormir, TiraAusente } from "./Dormir";
import { fuente } from "../datos/fuente";
import { abrirDormir, abrirEstado, alternarEstado, cerrarEstado, useEstadoAbierto, useVuelta } from "./estado-chat-abierto";
import { abreSolaAlVolver, armarEstado, AUSENCIA_MS, fallaronDesde, hayAlgo, resumirNoche, recortar, tandaDeWorkers, type EstadoFila, type FilaHecha, type FilaWorker, type LineaNoche, type Tuyo } from "./estado-chat-logica";
import type { RefDejado } from "./tablero-dejado.ts";
import type { PedidoMin } from "../paneles/mision-logica";
import { EstadoCelular } from "./EstadoCelular";
import "./estado-chat.css";

/** Cuántos workers entran en la tira; los demás se cuentan. */
const EN_TIRA = 3;

export const ICONO: Record<EstadoFila, LucideIcon> = { corre: CirclePlay, quieto: TriangleAlert, cola: Clock, falta: CircleHelp, fallo: CircleX, frenado: CirclePause, termino: CircleCheck };
const ICONO_TUYO: Record<Tuyo["tipo"], LucideIcon> = { pregunta: IcDecidir, prueba: IcProbar, permiso: ShieldQuestion, plan: ListChecks, abierto: Hand };

/** El estado de un worker en palabras: «Corriendo hace 12 m», «En cola, espera memoria libre». */
export function EstadoTexto({ f }: { f: FilaWorker }) {
  const pintor = useMemo(() => (f.desde === null ? null : pintorHace(f.desde, () => `${t(`estadoChat.w.${f.estado}`)} `)), [f.desde, f.estado]);
  const espera = useMemo(() => (f.sigue === null ? null : pintorEsperaCupo(f.sigue)), [f.sigue]);
  if (espera) return <Reloj className="ech-e" pintor={espera} />;
  if (f.estado === "cola") return <span className="ech-e">{t(`estadoChat.cola.${f.motivo ?? "turno"}`)}</span>;
  return pintor ? <Reloj className="ech-e" pintor={pintor} /> : <span className="ech-e">{t(`estadoChat.w.${f.estado}`)}</span>;
}

export const nombreDe = (f: FilaWorker) => f.nombre || t("estadoChat.sinNombre");
const cuantos = (n: number) => t(n === 1 ? "estadoChat.espera1" : "estadoChat.esperaN", { n });

type Props = {
  l: Lider;
  corridas: readonly Hilo[];
  /** Lo que el chat dejó en el tablero (tablero-dejado.ts). */
  refs: readonly RefDejado[];
  pide: readonly PedidoMin[];
  ocupado: boolean;
  alAbrirHilo?: (id: string) => void;
  /** Le manda al líder el mensaje de «Me voy a dormir». */
  alAvisar?: (texto: string) => Promise<unknown>;
};

export const EstadoChat = memo(function EstadoChat(p: Props) {
  useIdioma();
  const { l, corridas } = p;
  const abierta = useEstadoAbierto(l.id);
  const angosto = useAngosto();
  /** Volvió: se leen los datos y, si hay algo que contar, se abre. */
  const [vuelta, setVuelta] = useState<number | null>(() => (MODO.captura === "lider-estado" && MODO.variante?.startsWith("vuelta") ? Math.floor(Date.now() / 1000) - 7200 : null));
  useVuelta(l.id, setVuelta);
  useEffect(() => {
    if (MODO.captura === "lider-estado" && MODO.variante?.startsWith("abierta")) abrirEstado(l.id);
    if (MODO.captura === "lider-estado" && MODO.variante === "dormir") abrirDormir(l.id);
    if (MODO.captura === "lider-estado" && MODO.variante?.startsWith("noche")) abrirEstado(l.id, { sola: true, ausente: Math.floor(Date.now() / 1000) - 5 * 3600, noche: true });
    return () => cerrarEstado(l.id);
  }, [l.id]);

  // Volvió de «Me voy a dormir»: el resumen corto, haya pasado algo o no. En otro aparato no hay «última vez»: vale que ya pasó la hora.
  const ausencia = l.ausencia;
  useEffect(() => {
    if (ausencia && document.hasFocus() && Date.now() / 1000 >= ausencia.hasta) setVuelta(ausencia.desde);
  }, [ausencia?.desde]);
  const volvioDeDormir = vuelta !== null && !!ausencia && Date.now() / 1000 - ausencia.desde >= AUSENCIA_MS / 1000;
  useEffect(() => {
    if (!volvioDeDormir || !ausencia) return;
    setVuelta(null);
    abrirEstado(l.id, { sola: true, ausente: ausencia.desde, noche: true });
    void fuente.liderAusencia(l.id, null).catch(() => {});
  }, [volvioDeDormir, ausencia, l.id]);

  const leer = (!!abierta && !abierta.dormir) || vuelta !== null;
  const firma = corridas.map((h) => `${h.id}:${h.estado}`).join(",");
  const { s: sesion, lista, falla } = useSesion(l.id, firma, leer);
  const tablero = useTableroVivo(leer);
  const ausente = abierta ? abierta.ausente : vuelta;
  const estado = useMemo(
    () => (leer ? armarEstado({ sesion, corridas, tablero: tablero.datos, refs: p.refs, pide: p.pide, sinDetalle: l.pide, maquina: l.maquina, ahora: Math.floor(Date.now() / 1000), ausente }) : null),
    [leer, sesion, corridas, tablero.datos, p.refs, p.pide, l.pide, l.maquina, ausente],
  );
  const contar = estado !== null && hayAlgo(estado);
  const leido = (lista || falla) && (tablero.datos !== null || tablero.error !== null);
  useEffect(() => {
    if (vuelta === null || volvioDeDormir) return;
    // En el celular la hoja taparía el chat al entrar: queda la tira, y se abre tocándola.
    if (!abreSolaAlVolver(angosto)) return setVuelta(null);
    // Se espera a tener las dos lecturas: abrirla a medias la haría crecer delante de quien la lee.
    if (!leido) return;
    if (contar && !abierta) abrirEstado(l.id, { sola: true, ausente: vuelta });
    setVuelta(null);
  }, [vuelta, volvioDeDormir, angosto, leido, contar, abierta, l.id]);

  // En el celular la tira es la misma y la tarjeta sube en la hoja (EstadoCelular.tsx).
  if (angosto) {
    const otra = abierta?.dormir ? <FormDormir l={l} alAvisar={p.alAvisar} /> : abierta?.noche && estado && abierta.ausente !== null ? <Noche {...p} estado={estado} cargando={!leido} desde={abierta.ausente} /> : null;
    return (
      <>
        <TiraAusente l={l} />
        <EstadoCelular l={l} corridas={corridas} abierta={abierta} estado={estado} cargando={!leido} falla={falla} alAbrirHilo={p.alAbrirHilo} otra={otra} />
        <Tira {...p} abierta={!!abierta} />
      </>
    );
  }
  if (abierta?.dormir) return <FormDormir l={l} alAvisar={p.alAvisar} />;
  if (abierta?.noche && estado && abierta.ausente !== null) return <Noche {...p} estado={estado} cargando={!leido} desde={abierta.ausente} />;
  if (abierta && estado) return <Tarjeta {...p} estado={estado} cargando={!leido} ausente={abierta.ausente} falla={falla} />;
  return (
    <>
      <TiraAusente l={l} />
      <Tira {...p} />
    </>
  );
});

// --- La tira --------------------------------------------------------------------------------------------------------------------

function Tira({ l, corridas, ocupado, abierta = false }: Props & { /** En el celular la tira sigue debajo de la hoja. */ abierta?: boolean }) {
  const angosto = useAngosto();
  const tanda = useMemo(() => tandaDeWorkers(corridas, Math.floor(Date.now() / 1000)), [corridas]);
  if (!tanda.esperando) return null;
  // Respondiendo, el chat ya muestra qué hace, y en el celular no sobra lugar: de los workers queda sólo el renglón de arriba.
  const { visibles, resto } = ocupado || angosto ? { visibles: [], resto: 0 } : recortar(tanda.filas, EN_TIRA, false);
  const fallaron = tanda.fallaron ? t(tanda.fallaron === 1 ? "estadoChat.fallo1" : "estadoChat.falloN", { n: tanda.fallaron }) : "";
  const terminaron = tanda.terminaron ? t(tanda.terminaron === 1 ? "estadoChat.termino1" : "estadoChat.terminoN", { n: tanda.terminaron }) : "";
  return (
    <button type="button" className="ech-tira" data-guia="estado-chat" aria-expanded={abierta} aria-label={[cuantos(tanda.esperando), fallaron, terminaron, t("estadoChat.ver")].filter(Boolean).join(". ")} onClick={() => abrirEstado(l.id)}>
      <span className="ech-tira-cab">
        <Girando className="ech-i" size={14} strokeWidth={2.2} activo={tanda.filas.some((f) => f.estado === "corre")} />
        <b>{cuantos(tanda.esperando)}</b>
        {fallaron || terminaron ? (
          <span className="ech-cuenta">
            {fallaron ? <span data-fallo="">{fallaron}</span> : null}
            {fallaron && terminaron ? ", " : null}
            {terminaron}
          </span>
        ) : null}
        <ChevronDown className="ech-abrir" size={14} strokeWidth={2} aria-hidden="true" />
      </span>
      {visibles.map((f) => {
        const Icono = ICONO[f.estado];
        return (
          <span key={f.id} className="ech-mini" data-s={f.estado}>
            <Icono className="ech-i" size={14} strokeWidth={2} aria-hidden="true" />
            <span className="ech-n">{nombreDe(f)}</span>
            <EstadoTexto f={f} />
          </span>
        );
      })}
      {resto ? <span className="ech-mini ech-resto">{t("estadoChat.masWorkers", { n: resto })}</span> : null}
    </button>
  );
}

// --- La tarjeta -----------------------------------------------------------------------------------------------------------------

/** Lleva a donde se contesta en el chat (el permiso, el plan o la pregunta) o, sin tarjeta a la vista, a la caja. */
function irAContestar() {
  // En el celular se contesta en la hoja: la píldora la sube.
  const pildora = esAngosto() ? document.querySelector<HTMLElement>(".hoja-lugar.pide .hoja-pil") : null;
  if (pildora) return pildora.click();
  const pide = document.querySelector<HTMLElement>(".caja-zona .pide");
  const destino = pide?.querySelector<HTMLElement>("button:not(:disabled)") ?? document.querySelector<HTMLElement>(".caja-zona textarea");
  destino?.scrollIntoView({ block: "nearest" });
  destino?.focus({ preventScroll: true });
}

function Tarjeta({ l, estado, cargando, ausente, falla, alAbrirHilo }: Props & { estado: ReturnType<typeof armarEstado>; cargando: boolean; ausente: number | null; falla: boolean }) {
  const angosto = useAngosto();
  const [numeros, setNumeros] = useState(MODO.captura === "lider-estado" && !!MODO.variante?.endsWith("numeros"));
  const fue = useMemo(() => (ausente === null ? null : pintorHace(ausente, () => `${t("estadoChat.teFuiste")} `)), [ausente]);
  const { hecho, tanda, tuyo, nuevas, quedan } = estado;
  const hayNumeros = hecho.some((x) => x.numero) || tanda.filas.length > 0 || tuyo.some((x) => x.item !== null);
  return (
    <section
      className="ech"
      data-guia="estado-chat"
      aria-label={t("estadoChat.titulo")}
      aria-busy={cargando || undefined}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        cerrarEstado(l.id);
        document.querySelector<HTMLElement>(".caja-zona textarea")?.focus({ preventScroll: true });
      }}
    >
      <header className="ech-cab">
        <b>{t("estadoChat.titulo")}</b>
        {fue ? <Reloj className="ech-fue" pintor={fue} /> : null}
        <button type="button" className="ech-x" aria-label={t("estadoChat.cerrar")} data-tip={t("estadoChat.cerrar")} onClick={() => cerrarEstado(l.id)}>
          <X size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      <div className="ech-cuerpo">
        <Parte
          titulo={t("estadoChat.hecho")}
          nota={nuevas ? t(nuevas === 1 ? "estadoChat.nueva1" : "estadoChat.nuevaN", { n: nuevas }) : null}
          vacio={cargando ? t("estadoChat.leyendo") : falla ? t("estadoChat.sinLeer") : t("estadoChat.sinHecho")}
          lista={hecho}
          tope={angosto ? 2 : 3}
        >
          {(x) => <FilaHecho key={x.clave} x={x} numeros={numeros} />}
        </Parte>
        <Parte titulo={t("estadoChat.corre")} nota={tanda.esperando ? cuantos(tanda.esperando) : null} vacio={t(l.ocupado ? "estadoChat.soloLider" : "estadoChat.sinCorrer")} lista={tanda.filas} tope={angosto ? 3 : 4}>
          {(f) => <FilaDeWorker key={f.id} f={f} numeros={numeros} alAbrir={alAbrirHilo} />}
        </Parte>
      </div>
      {/* Fuera de lo que se desplaza: lo que espera a la persona se ve siempre, aunque lo de arriba no entre. */}
      <div className="ech-fija">
        <Parte tuyo titulo={t("estadoChat.tuyo")} nota={null} vacio={t(cargando ? "estadoChat.leyendo" : "estadoChat.sinTuyo")} lista={tuyo} tope={angosto ? 3 : 4}>
          {(x) => <FilaTuya key={x.clave} x={x} numeros={numeros} />}
        </Parte>
      </div>
      {quedan || hayNumeros ? (
        <footer className="ech-pie">
          {quedan ? <span>{t(quedan === 1 ? "estadoChat.queda1" : "estadoChat.quedaN", { n: quedan })}</span> : null}
          {hayNumeros ? (
            <button type="button" className="ech-lnk" aria-pressed={numeros} onClick={() => setNumeros((v) => !v)}>
              {t(numeros ? "estadoChat.ocultarNumeros" : "estadoChat.verNumeros")}
            </button>
          ) : null}
        </footer>
      ) : null}
    </section>
  );
}

export function Parte<T>({ titulo, nota, vacio, lista, tope, tuyo = false, children }: { titulo: string; nota: string | null; vacio: string; lista: readonly T[]; tope: number; tuyo?: boolean; children: (x: T) => ReactNode }) {
  const [todo, setTodo] = useState(false);
  const id = useId();
  const { visibles, resto } = recortar(lista, tope, todo);
  return (
    <section className="ech-parte" data-tuyo={tuyo && lista.length ? "" : undefined} aria-labelledby={id}>
      <h3 id={id}>
        {titulo}
        {nota ? <small>{nota}</small> : null}
      </h3>
      {lista.length ? (
        <ul>
          {visibles.map(children)}
          {resto || (todo && lista.length > tope + 1) ? (
            <li>
              <button type="button" className="ech-lnk ech-mas" aria-expanded={todo} onClick={() => setTodo((v) => !v)}>
                {todo ? t("estadoChat.menos") : t("estadoChat.mas", { n: resto })}
              </button>
            </li>
          ) : null}
        </ul>
      ) : (
        <p className="ech-vacio">{vacio}</p>
      )}
    </section>
  );
}

/** El número de una corrida o de un item: se ve sólo si se pide, y un toque lo copia. */
export function Numero({ n }: { n: string }) {
  return (
    <button type="button" className="ech-num" aria-label={t("estadoChat.copiar", { n })} onClick={() => void copiarConAviso(n)}>
      <Copy size={11} strokeWidth={2} aria-hidden="true" />
      {n}
    </button>
  );
}

export function FilaHecho({ x, numeros }: { x: FilaHecha; numeros: boolean }) {
  const pintor = useMemo(() => (x.cuando === null ? null : pintorHace(x.cuando)), [x.cuando]);
  return (
    <li>
      <div className="ech-f" data-s="termino">
        <Check className="ech-i" size={15} strokeWidth={2.2} aria-hidden="true" />
        <span className="ech-n">{x.texto}</span>
        {pintor ? <Reloj className="ech-e" pintor={pintor} /> : null}
      </div>
      {numeros && x.numero ? <Numero n={x.numero} /> : null}
    </li>
  );
}

function FilaDeWorker({ f, numeros, alAbrir }: { f: FilaWorker; numeros: boolean; alAbrir?: (id: string) => void }) {
  const Icono = ICONO[f.estado];
  return (
    <li>
      <button type="button" className="ech-f" data-s={f.estado} disabled={!alAbrir} onClick={() => alAbrir?.(f.id)}>
        <Icono className="ech-i" size={15} strokeWidth={2} aria-hidden="true" />
        <span className="ech-n">{nombreDe(f)}</span>
        <EstadoTexto f={f} />
        <ChevronRight className="ech-ir" size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      {numeros ? <Numero n={f.numero} /> : null}
    </li>
  );
}

export function FilaTuya({ x, numeros }: { x: Tuyo; numeros: boolean }) {
  const Icono = ICONO_TUYO[x.tipo];
  const ir = useCallback(() => (x.item === null ? irAContestar() : pedirItem({ id: x.item })), [x.item]);
  return (
    <li>
      <button type="button" className="ech-f" data-s={x.tipo === "prueba" ? "prueba" : "pregunta"} onClick={ir}>
        <Icono className="ech-i" size={15} strokeWidth={2} aria-hidden="true" />
        <span className="ech-n">{x.texto || t(`estadoChat.pide.${x.tipo}`)}</span>
        <span className="ech-e">{t(x.tipo === "prueba" ? "estadoChat.probar" : "estadoChat.contestar")}</span>
        <ChevronRight className="ech-ir" size={14} strokeWidth={2} aria-hidden="true" />
      </button>
      {numeros && x.item !== null ? <Numero n={`#${String(x.item).replace(/^.*:/, "")}`} /> : null}
    </li>
  );
}

// --- La vuelta de «Me voy a dormir» ------------------------------------------------------------------------------------------------

const ICONO_NOCHE: Record<LineaNoche["tipo"], LucideIcon> = { hecho: Check, fallo: CircleX, tuyo: Hand };

function Noche({ l, corridas, estado, cargando, desde, alAbrirHilo }: Props & { estado: ReturnType<typeof armarEstado>; cargando: boolean; desde: number }) {
  const fue = useMemo(() => pintorHace(desde, () => `${t("estadoChat.teFuiste")} `), [desde]);
  const lineas = resumirNoche({ hecho: estado.hecho.filter((x) => x.cuando !== null && x.cuando >= desde), fallaron: fallaronDesde(corridas, desde), tuyo: estado.tuyo });
  const ir = (x: LineaNoche) => (x.tipo === "fallo" ? alAbrirHilo?.(x.hilo!) : x.item == null ? irAContestar() : pedirItem({ id: x.item }));
  return (
    <section
      className="ech ech-noche"
      aria-label={t("dormir.mientras")}
      aria-busy={cargando || undefined}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        cerrarEstado(l.id);
      }}
    >
      <header className="ech-cab">
        <b>{t("dormir.mientras")}</b>
        <Reloj className="ech-fue" pintor={fue} />
        <button type="button" className="ech-x" aria-label={t("dormir.cerrar")} data-tip={t("dormir.cerrar")} onClick={() => cerrarEstado(l.id)}>
          <X size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </header>
      {cargando || !lineas.length ? (
        <p className="ech-vacio">{t(cargando ? "estadoChat.leyendo" : "dormir.nada")}</p>
      ) : (
        <ul>
          {lineas.map((x) => {
            const Icono = ICONO_NOCHE[x.tipo];
            const dentro = (
              <>
                <Icono className="ech-i" size={15} strokeWidth={2} aria-hidden="true" />
                <span className="ech-que">{t(`dormir.q.${x.tipo}`)}</span>
                <span className="ech-n">{x.texto}</span>
                {x.mas ? <span className="ech-e">{t("dormir.mas", { n: x.mas })}</span> : null}
              </>
            );
            const s = { hecho: "termino", fallo: "fallo", tuyo: "pregunta" }[x.tipo];
            return <li key={x.clave}>{x.tipo === "hecho" ? <div className="ech-f" data-s={s}>{dentro}</div> : <button type="button" className="ech-f" data-s={s} onClick={() => ir(x)}>{dentro}</button>}</li>;
          })}
        </ul>
      )}
      <footer className="ech-pie">
        <button type="button" className="ech-lnk" onClick={() => abrirEstado(l.id, { sola: false, ausente: desde })}>
          {t("dormir.verTodo")}
        </button>
      </footer>
    </section>
  );
}

// --- El botón de la cabecera ----------------------------------------------------------------------------------------------------

/** «Cómo va» en la cabecera ancha; en el celular es un renglón del «⋯» (MasCabecera.tsx). */
export function BotonEstado({ sid }: { sid: string }) {
  useIdioma();
  const abierta = useEstadoAbierto(sid);
  return (
    <button type="button" className="flujo-toggle" data-estado-chat aria-pressed={!!abierta && !abierta.dormir} aria-label={t("estadoChat.titulo")} data-tip={t("estadoChat.tip")} onClick={() => alternarEstado(sid)}>
      <ListChecks size={13} strokeWidth={1.9} aria-hidden />
      <span className="flujo-toggle-t">{t("estadoChat.titulo")}</span>
    </button>
  );
}
