// El bloque «Calientes», arriba de la lista de chats (debajo de la bandeja de proyectos): una isla por chat que espera tu respuesta, corre o
// sigue tibio o reciente, con sus workers adentro. Cada chat aparece sólo acá (la lista de abajo no lo repite). Qué entra y en qué orden:
// `calientes-logica.ts`. Las islas se comportan como las filas de la lista: `data-lider` y `data-fila` son los de siempre, así el clic, el
// menú contextual y las flechas (el cursor de `Barra`) funcionan sin código aparte. Un chat suelto (sin líder) que espera o corre tiene la
// MISMA isla que un líder (título y estado arriba; proyecto, modelo y esfuerzo abajo), con el botón de un worker (`wbtn`: el cursor lo busca ahí).
// Qué dice cada señal: CONVENCIONES.md.
import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Clock, Hand, Zap } from "lucide-react";
import type { Lider } from "../datos/contrato";
import { cacheAplica } from "../../electron/cache";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import type { Pintor } from "../reloj";
import { pintorDura } from "../tiempo";
import { Girando } from "../ui/Girando";
import { IcCelular } from "../ui/iconos";
import { MarcaModelo } from "../ui/MarcaModelo";
import { proximoVencimiento } from "./activas";
import type { Item } from "./arbol";
import { entradasCalientes, quedan, type Caliente, type EstadoCaliente, type Suelto } from "./calientes-logica";
import { MarcaAbierto } from "./MarcaAbierto";
import { MarcaProyecto } from "./MarcaProyecto";
import { resumenWorkers } from "./lista-logica";
import { ayudaWorker, DetalleWorker } from "./DetalleWorker";
import { Reloj, tareaDe, tipoDe } from "./piezas";
import { armarTips } from "./tooltip";
import { latir } from "./latido";
import "./calientes-islas.css";

type Props = {
  /** El historial y el orden, a la derecha del título (sólo si éste es el primero de la lista). */
  controles?: ReactNode;
  items: readonly Caliente[];
  /** Los chats sin líder que esperan una decisión del dueño o corren: van al final del bloque, con su proyecto. */
  sueltos?: readonly Suelto[];
  /** Los botones que salen con el hover de un chat suelto (Integrar, Archivar…): los arma `Barra`, que sabe qué le toca. */
  accionesSuelta?: (it: Item) => ReactNode;
  nombreDe: (proyecto: string) => string;
  /** El chat abierto (el id del líder) y el worker abierto (su id), si los hay. */
  liderAbierto: string | null;
  workerAbierto: string | null;
  /** El worker donde está el cursor del teclado. */
  cursor: string | null;
  /** Los chats cuyos workers están plegados (de fábrica, a la vista). */
  plegados: ReadonlySet<string>;
  alPlegar: (sid: string) => void;
  alAbrirLider: (id: string) => void;
  alAbrirWorker: (id: string) => void;
};

/**
 * La vuelta a mirar: cuando vence un caché o se cumple la hora de un chat reciente, el bloque se pone al día justo ahí (un timeout al vencimiento, no un
 * intervalo). Devuelve un contador que sube en ese momento; quien lo lee recalcula con la hora de ahora.
 */
export function useVencimiento(lideres: readonly Lider[]): number {
  const [tic, setTic] = useState(0);
  const proximo = useMemo(() => proximoVencimiento(lideres, Math.floor(Date.now() / 1000)), [lideres, tic]);
  useEffect(() => {
    if (proximo === null) return;
    // Al vencer se recalcula también el próximo, aunque la lista de líderes siga igual.
    const id = setTimeout(() => setTic((n) => n + 1), Math.max(0, proximo * 1000 - Date.now()) + 100);
    return () => clearTimeout(id);
  }, [proximo]);
  return tic;
}

/** «55 min», «1 h 5 min» o «menos de 1 min» (`r` en segundos, positivo). */
const textoQueda = (r: number) => {
  const { h, m } = quedan(r);
  return h > 0 ? tr("calientes.quedanHoras", { h, m }) : m > 0 ? tr("calientes.quedanMin", { m }) : tr("calientes.quedanPoco");
};

/** Lo que le queda al caché de un chat que espera o corre: el estado ya dice otra cosa, así que el tiempo va aparte. */
const pintorQueda =
  (vence: number): Pintor =>
  (a) => {
    const r = vence - a;
    return r <= 0 ? { texto: tr("calientes.enfriada"), en: Infinity } : { texto: textoQueda(r), en: r < 60 ? r : r % 60 || 60 };
  };

/** El rayito con lo que queda de caché. Sin vencimiento (un motor que no lo informa) no hay dato y no se dibuja nada. */
function Queda({ modelo, vence }: { modelo: string | null | undefined; vence: number | null | undefined }) {
  const pintor = useMemo(() => (vence != null && cacheAplica(modelo) ? pintorQueda(vence) : null), [modelo, vence]);
  if (!pintor) return null;
  return (
    <span className="cal-queda" data-tip={tr("calientes.cache")}>
      <Zap size={12} strokeWidth={2} aria-hidden="true" />
      <span className="sr-only">{tr("calientes.cache")}</span>
      <Reloj pintor={pintor} />
    </span>
  );
}

/** «55 min»: lo que le queda al caché de un chat tibio. Lo escribe el reloj compartido (un tic no re-renderiza el bloque). */
const pintorMin =
  (vence: number): Pintor =>
  (a) => {
    const r = vence - a;
    return r <= 0 ? { texto: tr("calientes.enfriada"), en: Infinity } : { texto: textoQueda(r), en: r < 60 ? r : r % 60 || 60 };
  };

const pintorReciente =
  (actividad: number): Pintor =>
  (ahora) => {
    const segundos = Math.max(0, ahora - actividad);
    const m = Math.floor(segundos / 60);
    return { texto: tr("calientes.reciente", { m: m || "<1" }), en: 60 - (segundos % 60) };
  };

/** Lo que queda de caché sobre lo que dura (de 0 a 1), escrito por el reloj compartido en `--calor` del nodo: no re-dibuja nada. Sube su pulso al de los minutos. */
const pintorCalor =
  (vence: number, ttl: number): Pintor =>
  (a) => {
    const r = vence - a;
    return { texto: "", en: r <= 0 ? Infinity : r < 60 ? r : r % 60 || 60, attrs: { style: `--calor:${Math.max(0, Math.min(1, r / ttl)).toFixed(3)}` } };
  };

/**
 * El calor de un chat: el aro que rodea al logo del proyecto (`aro`) o la brasa que tiñe la tarjeta (`brasa`); se apagan con el caché que queda.
 * Sólo muestra calor de verdad, el que informa el motor (`vence`): sin ese dato (GPT, Gemini, un chat suelto sin vencimiento) el aro es sólo su pista
 * apagada y no hay brasa, para no mostrar un calor que no existe.
 */
function Calor({ vence, ttl, forma }: { vence: number | null | undefined; ttl: number | null | undefined; forma: "aro" | "brasa" }) {
  const pintor = useMemo(() => (vence != null ? pintorCalor(vence, ttl && ttl > 0 ? ttl : 3600) : null), [vence, ttl]);
  if (forma === "brasa") return pintor ? <Reloj pintor={pintor} className="cal-brasa" aria-hidden="true" /> : null;
  return (
    <Reloj pintor={pintor ?? SIN_CALOR} className="cal-aro" aria-hidden="true">
      <svg viewBox="0 0 40 40" aria-hidden="true">
        <circle className="cal-aro-pista" cx="20" cy="20" r="17" />
        {pintor ? <circle className="cal-aro-vivo" cx="20" cy="20" r="17" pathLength={100} /> : null}
      </svg>
    </Reloj>
  );
}
/** El aro sin dato: nada que escribir ni que repintar. */
const SIN_CALOR: Pintor = () => ({ texto: "", en: Infinity });

/** Cuándo se enfría el caché de un chat, si el motor lo informa: es lo único que mueve el aro y la brasa. */
const venceDe = (modelo: string | null | undefined, vence: number | null | undefined) => (cacheAplica(modelo) ? vence ?? null : null);

export function Calientes({ items, sueltos = [], accionesSuelta, nombreDe, liderAbierto, workerAbierto, cursor, plegados, alPlegar, alAbrirLider, alAbrirWorker, controles }: Props) {
  useIdioma();
  useEffect(() => {
    // La foto fija no arma los globos. Con pantalla interactiva se pueden abrir como en la lista real.
    if (MODO.captura === "calientes" && MODO.interactivo) armarTips();
  }, []);
  if (!items.length && !sueltos.length) return null;
  return (
    <section className="calientes" aria-label={tr("calientes.aria")}>
      <div className="tit-fila">
        <h3 className="cal-cab" data-tip={tr("calientes.tip")}>
          <Zap className="cal-ico" size={14} strokeWidth={2} aria-hidden="true" />
          <span className="cal-tit">{tr("calientes.titulo")}</span>
          <span className="cal-n">{items.length + sueltos.length}</span>
        </h3>
        {controles}
      </div>
      <ul className="cal-lista">
        {entradasCalientes(items, sueltos).map((e) =>
          e.tipo === "lider" ? (
            <Isla
              key={e.c.lider.id}
              c={e.c}
              nombre={nombreDe(e.c.proyecto)}
              elegida={liderAbierto === e.c.lider.id}
              plegada={plegados.has(e.c.lider.id)}
              workerAbierto={workerAbierto}
              cursor={cursor}
              alPlegar={alPlegar}
              alAbrirLider={alAbrirLider}
              alAbrirWorker={alAbrirWorker}
            />
          ) : (
            <IslaSuelta key={e.x.item.h.id} x={e.x} nombre={nombreDe(e.x.proyecto)} abierto={workerAbierto === e.x.item.h.id} cursor={cursor === e.x.item.h.id} alAbrir={alAbrirWorker} acciones={accionesSuelta} />
          ),
        )}
      </ul>
    </section>
  );
}

/** Un chat sin líder que espera tu decisión o corre: la misma tarjeta que la de un líder, con el botón de un worker (`wbtn`, así el cursor y el menú lo encuentran). */
const IslaSuelta = memo(function IslaSuelta({ x, nombre, abierto, cursor, alAbrir, acciones }: { x: Suelto; nombre: string; abierto: boolean; cursor: boolean; alAbrir: (id: string) => void; acciones?: (it: Item) => ReactNode }) {
  useIdioma();
  const h = x.item.h;
  const titulo = h.titulo || tareaDe(h);
  const desde = useMemo(() => x.item.estado === "trabajando" && !h.en_cola && h.inicio > 0 ? pintorDura(h.inicio) : null, [x.item.estado, h.en_cola, h.inicio]);
  const enMarcha = x.estado === "corre" && !h.en_cola;
  useEffect(() => {
    if (enMarcha) latir();
  }, [enMarcha]);
  const vence = venceDe(h.modelo, h.cache_vence);
  return (
    <li className={enMarcha ? "cal-isla cal-suelta recorre-canto" : "cal-isla cal-suelta"} data-en-marcha={enMarcha || undefined} data-estado={x.estado} data-fila={h.id}>
      <Calor vence={vence} ttl={h.cache_ttl_s} forma="brasa" />
      <button
        type="button"
        className="cal-abrir wbtn"
        data-cursor={cursor ? "" : undefined}
        data-activa={abierto ? "" : undefined}
        aria-current={abierto ? "true" : undefined}
        {...ayudaWorker(h, x.item.estado)}
        onClick={() => alAbrir(h.id)}
      >
        <span className="cal-logo-aro">
          <Calor vence={vence} ttl={h.cache_ttl_s} forma="aro" />
          <MarcaProyecto proyecto={x.proyecto} nombre={nombre} />
        </span>
        <span className="cal-cuerpo">
          <span className="cal-r1">
            <span className="cal-tit-chat" data-titulo="">
              <span className="cal-tit-t">{titulo}</span>
              {abierto ? <MarcaAbierto /> : null}
            </span>
            {h.en_cola ? <span className="cal-est">{tr("estado.enCola")}</span> : <Estado estado={x.estado} />}
          </span>
          <span className="cal-r2">
            <span className="cal-proy">{nombre}</span>
            {h.modelo?.trim() ? <MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} /> : null}
            {desde ? <Reloj className="dw-tiempo" pintor={desde} /> : null}
            <Queda modelo={h.modelo} vence={h.cache_vence} />
          </span>
        </span>
        {h.en_cola && h.cola_motivo ? <span className="dw-motivo">{h.cola_motivo}</span> : null}
      </button>
      {acciones?.(x.item)}
    </li>
  );
});

/** El estado de una tarjeta, a la derecha del título: ícono y palabra (o los minutos que le quedan al caché); nunca sólo el color. */
function Estado({ estado, pintor }: { estado: EstadoCaliente; pintor?: Pintor | null }) {
  return (
    <span className="cal-est" data-estado={estado}>
      {estado === "espera" ? (
        <>
          <Hand size={14} strokeWidth={2} aria-hidden="true" />
          <span className="cal-est-t">{tr("estado.decision")}</span>
        </>
      ) : estado === "corre" ? (
        <>
          <Girando size={14} strokeWidth={2} />
          <span className="cal-est-t">{tr("calientes.corriendo")}</span>
        </>
      ) : (
        <>
          {estado === "reciente" ? <Clock size={14} aria-hidden="true" /> : <Zap size={14} strokeWidth={2} aria-hidden="true" />}
          {estado === "tibia" ? <span className="sr-only">{tr("calientes.cache")}</span> : null}
          {pintor ? <Reloj pintor={pintor} /> : null}
        </>
      )}
    </span>
  );
}

type PropsIsla = {
  c: Caliente;
  nombre: string;
  elegida: boolean;
  plegada: boolean;
  workerAbierto: string | null;
  cursor: string | null;
  alPlegar: (sid: string) => void;
  alAbrirLider: (id: string) => void;
  alAbrirWorker: (id: string) => void;
};

const Isla = memo(function Isla({ c, nombre, elegida, plegada, workerAbierto, cursor, alPlegar, alAbrirLider, alAbrirWorker }: PropsIsla) {
  useIdioma();
  const l = c.lider;
  const titulo = l.nombre || tr("lider.sesionJefe");
  const pintor = useMemo(() => {
    if (c.estado === "reciente") return pintorReciente(l.actividad);
    return c.estado === "tibia" && c.vence !== null ? pintorMin(c.vence) : null;
  }, [c.estado, c.vence, l.actividad]);
  const enMarcha = c.estado === "corre";
  useEffect(() => {
    if (enMarcha) latir();
  }, [enMarcha]);
  // «Reciente» se cuenta desde la última actividad, no desde el caché: ahí no hay calor que mostrar.
  const vence = venceDe(l.modelo, l.cache_vence);
  return (
    <li className={enMarcha ? "cal-isla recorre-canto" : "cal-isla"} data-en-marcha={enMarcha || undefined} data-estado={c.estado}>
      <Calor vence={vence} ttl={l.cache_ttl_s} forma="brasa" />
      <button type="button" className="cal-abrir" data-lider={l.id} aria-current={elegida ? "true" : undefined} onClick={() => alAbrirLider(l.id)}>
        <span className="cal-logo-aro">
          <Calor vence={vence} ttl={l.cache_ttl_s} forma="aro" />
          <MarcaProyecto proyecto={c.proyecto} nombre={nombre} />
        </span>
        <span className="cal-cuerpo">
          <span className="cal-r1">
            <span className="cal-tit-chat" data-titulo="">
              <span className="cal-tit-t">{titulo}</span>
              {elegida ? <MarcaAbierto /> : null}
            </span>
            <Estado estado={c.estado} pintor={pintor} />
          </span>
          <span className="cal-r2">
            <span className="cal-proy">{nombre}</span>
            {l.modelo?.trim() ? <MarcaModelo modelo={l.modelo} effort={l.effort} tam="compacto" /> : null}
            {l.remota ? (
              <span className="celular" role="img" aria-label={tr("lider.celular")} data-tip={tr("lider.celular")}>
                <IcCelular size={14} strokeWidth={1.8} aria-hidden />
              </span>
            ) : null}
            {/* Tibio ya lo dice arriba, junto al estado. */}
            {c.estado === "tibia" ? null : <Queda modelo={l.modelo} vence={l.cache_vence} />}
          </span>
        </span>
      </button>
      <Workers titulo={titulo} workers={c.workers} plegada={plegada} alPlegar={() => alPlegar(l.id)} workerAbierto={workerAbierto} cursor={cursor} alAbrirWorker={alAbrirWorker} />
    </li>
  );
});

type PropsWorkers = {
  titulo: string;
  workers: readonly Item[];
  plegada: boolean;
  alPlegar: () => void;
  workerAbierto: string | null;
  cursor: string | null;
  alAbrirWorker: (id: string) => void;
  /** Los botones que salen con el hover de un worker (sólo la isla «Anteriores» los pasa). */
  acciones?: (it: Item) => ReactNode;
};

/** Los workers de un chat, adentro de su isla: la línea «N workers» que se pliega y, abierta, un renglón por worker. Sin workers no hay nada. */
export function Workers({ titulo, workers, plegada, alPlegar, workerAbierto, cursor, alAbrirWorker, acciones }: PropsWorkers) {
  useIdioma();
  if (!workers.length) return null;
  const { n, corriendo } = resumenWorkers(workers, Math.floor(Date.now() / 1000));
  const marcha = corriendo ? ` · ${tr("barra.nCorriendo", { n: corriendo })}` : "";
  return (
    <div className="cal-workers pozo">
      <button type="button" className="cal-wtog" aria-expanded={!plegada} aria-label={tr("calientes.workersDe", { c: titulo, n }) + marcha} onClick={alPlegar}>
        <ChevronDown className="cal-chev" size={12} strokeWidth={2} aria-hidden="true" />
        <span>{n === 1 ? tr("calientes.worker1") : tr("calientes.workersN", { n })}{marcha}</span>
      </button>
      {plegada ? null : (
        <ul className="cal-wlista">
          {workers.map((it) => (
            <Worker key={it.h.id} it={it} abierto={workerAbierto === it.h.id} cursor={cursor === it.h.id} alAbrir={alAbrirWorker} acciones={acciones} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Un worker dentro de la isla de su líder: su nombre y su estado en palabras. Es el mismo botón que el de la lista (`wbtn`: el cursor lo busca ahí). */
const Worker = memo(function Worker({ it, abierto, cursor, alAbrir, acciones }: { it: Item; abierto: boolean; cursor: boolean; alAbrir: (id: string) => void; acciones?: (it: Item) => ReactNode }) {
  useIdioma();
  const h = it.h;
  const tipo = tipoDe(h, it.estado);
  return (
    <li data-fila={h.id} className="cal-w">
      <button
        type="button"
        className="wbtn cal-wbtn"
        data-cursor={cursor ? "" : undefined}
        data-activa={abierto ? "" : undefined}
        data-tipo={tipo?.tipo}
        {...ayudaWorker(h, it.estado)}
        aria-current={abierto ? "true" : undefined}
        onClick={() => alAbrir(h.id)}
      >
        <DetalleWorker h={h} estado={it.estado} abierto={abierto} />
      </button>
      {acciones?.(it)}
    </li>
  );
});
