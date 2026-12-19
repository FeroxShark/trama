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
import { mezclarPorUrgencia, quedan, type Caliente, type EstadoCaliente, type Suelto } from "./calientes-logica";
import { MarcaProyecto } from "./MarcaProyecto";
import { resumenWorkers } from "./lista-logica";
import { ayudaWorker, DetalleWorker } from "./DetalleWorker";
import { Reloj, tareaDe, tipoDe } from "./piezas";
import { armarTips } from "./tooltip";
import { latir } from "./latido";
import "./calientes-islas.css";
import "./calientes-bocetos.css";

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

/** «Tibia · quedan 55 min»: lo escribe el reloj compartido (un tic no re-renderiza el bloque). */
const pintorTibia =
  (vence: number): Pintor =>
  (a) => {
    const r = vence - a;
    if (r <= 0) return { texto: tr("calientes.enfriada"), en: Infinity };
    return { texto: tr("calientes.tibia", { t: textoQueda(r) }), en: r < 60 ? r : r % 60 || 60 };
  };

const pintorReciente =
  (actividad: number): Pintor =>
  (ahora) => {
    const segundos = Math.max(0, ahora - actividad);
    const m = Math.floor(segundos / 60);
    return { texto: tr("calientes.reciente", { m: m || "<1" }), en: 60 - (segundos % 60) };
  };

/**
 * Interruptor de PRUEBA (bocetos de «Calientes», sólo con `HILOS_VARIANTE=boceto-a|b|c` en la captura): a «por urgencia», b «el calor a la vista»,
 * c «compacta». Sin él nada de esto se dibuja y el bloque queda como siempre.
 */
type Boceto = "a" | "b" | "c";
const bocetoDe = (): Boceto | null => (/^boceto-([abc])$/.exec(MODO.variante ?? "")?.[1] as Boceto | undefined) ?? null;

/** Lo que queda de caché sobre lo que dura (de 0 a 1), escrito por el reloj compartido en `--calor` del nodo: no re-dibuja nada. */
const pintorCalor =
  (vence: number, ttl: number): Pintor =>
  (a) => {
    const r = vence - a;
    return { texto: "", en: r <= 0 ? Infinity : r < 60 ? r : r % 60 || 60, attrs: { style: `--calor:${Math.max(0, Math.min(1, r / ttl)).toFixed(3)}` } };
  };

/** Boceto b: el aro que rodea al logo del proyecto (`aro`) o la brasa que tiñe la tarjeta (`brasa`) y se va apagando con el caché. */
function Calor({ vence, ttl, forma }: { vence: number | null | undefined; ttl: number | null | undefined; forma: "aro" | "brasa" }) {
  const pintor = useMemo(() => (vence != null ? pintorCalor(vence, ttl && ttl > 0 ? ttl : 3600) : null), [vence, ttl]);
  if (!pintor) return null;
  return (
    <Reloj pintor={pintor} className={forma === "aro" ? "cal-aro" : "cal-brasa"} aria-hidden="true">
      {forma === "aro" ? (
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <circle className="cal-aro-pista" cx="20" cy="20" r="17" />
          <circle className="cal-aro-vivo" cx="20" cy="20" r="17" pathLength={100} />
        </svg>
      ) : null}
    </Reloj>
  );
}

/** Boceto a (la franja compacta) y c: el estado en pocas letras, con ícono y palabra o minutos (nunca sólo el color). */
function EstadoCorto({ estado, vence, actividad }: { estado: EstadoCaliente; vence?: number | null; actividad?: number }) {
  const pintor = useMemo<Pintor | null>(() => {
    if (estado === "reciente") return actividad != null ? pintorReciente(actividad) : null;
    return estado === "tibia" && vence != null ? pintorMin(vence) : null;
  }, [estado, vence, actividad]);
  return (
    <span className="cal-est" data-estado={estado}>
      {estado === "espera" ? (
        <>
          <Hand size={14} strokeWidth={2} aria-hidden="true" />
          {tr("estado.decision")}
        </>
      ) : estado === "corre" ? (
        <>
          <Girando size={14} strokeWidth={2} />
          {tr("calientes.corriendo")}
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

/** «52 min» a secas, para las filas compactas. */
const pintorMin =
  (vence: number): Pintor =>
  (a) => {
    const r = vence - a;
    return r <= 0 ? { texto: tr("calientes.enfriada"), en: Infinity } : { texto: textoQueda(r), en: r < 60 ? r : r % 60 || 60 };
  };

export function Calientes({ items, sueltos = [], accionesSuelta, nombreDe, liderAbierto, workerAbierto, cursor, plegados, alPlegar, alAbrirLider, alAbrirWorker, controles }: Props) {
  useIdioma();
  useEffect(() => {
    // La foto fija no arma los globos. Con pantalla interactiva se pueden abrir como en la lista real.
    if (MODO.captura === "calientes" && MODO.interactivo) armarTips();
  }, []);
  if (!items.length && !sueltos.length) return null;
  const v = bocetoDe();
  const islaDe = (c: Caliente, nivel?: number) => (
    <Isla
      key={c.lider.id}
      c={c}
      v={v}
      nivel={nivel}
      nombre={nombreDe(c.proyecto)}
      elegida={liderAbierto === c.lider.id}
      plegada={v === "c" ? !plegados.has(c.lider.id) : plegados.has(c.lider.id)}
      workerAbierto={workerAbierto}
      cursor={cursor}
      alPlegar={alPlegar}
      alAbrirLider={alAbrirLider}
      alAbrirWorker={alAbrirWorker}
    />
  );
  const sueltaDe = (x: Suelto, nivel?: number) => (
    <IslaSuelta key={x.item.h.id} x={x} v={v} nivel={nivel} nombre={nombreDe(x.proyecto)} abierto={workerAbierto === x.item.h.id} cursor={cursor === x.item.h.id} alAbrir={alAbrirWorker} acciones={accionesSuelta} />
  );
  return (
    <section className="calientes" aria-label={tr("calientes.aria")} data-calientes={v ?? undefined}>
      <div className="tit-fila">
        <h3 className="cal-cab" data-tip={tr("calientes.tip")}>
          <Zap className="cal-ico" size={14} strokeWidth={2} aria-hidden="true" />
          <span className="cal-tit">{tr("calientes.titulo")}</span>
          <span className="cal-n">{items.length + sueltos.length}</span>
        </h3>
        {controles}
      </div>
      <ul className="cal-lista">
        {v
          ? mezclarPorUrgencia(items, sueltos).map((e) => (e.tipo === "lider" ? islaDe(e.c, e.nivel) : sueltaDe(e.x, e.nivel)))
          : [...items.map((c) => islaDe(c)), ...sueltos.map((x) => sueltaDe(x))]}
      </ul>
    </section>
  );
}

/** Un chat sin líder que espera tu decisión o corre: la forma de la isla de un líder, con el botón de un worker (`wbtn`, así el cursor y el menú lo encuentran). */
const IslaSuelta = memo(function IslaSuelta({ x, v = null, nivel, nombre, abierto, cursor, alAbrir, acciones }: { x: Suelto; v?: Boceto | null; nivel?: number; nombre: string; abierto: boolean; cursor: boolean; alAbrir: (id: string) => void; acciones?: (it: Item) => ReactNode }) {
  useIdioma();
  const h = x.item.h;
  const titulo = h.titulo || tareaDe(h);
  const desde = useMemo(() => x.item.estado === "trabajando" && !h.en_cola && h.inicio > 0 ? pintorDura(h.inicio) : null, [x.item.estado, h.en_cola, h.inicio]);
  const enMarcha = x.estado === "corre" && !h.en_cola;
  useEffect(() => {
    if (enMarcha) latir();
  }, [enMarcha]);
  const compacta = v === "c" || (v === "a" && nivel === 3);
  const vence = cacheAplica(h.modelo) ? h.cache_vence : null;
  const r1 = (
    <span className="cal-r1">
      <span className="cal-tit-chat" data-titulo="">
        {titulo}
      </span>
      {h.en_cola ? <span className="cal-est">{tr("estado.enCola")}</span> : <Estado estado={x.estado} />}
    </span>
  );
  const r2 = (
    <span className="cal-r2">
      {v === "b" ? null : <MarcaProyecto proyecto={x.proyecto} nombre={nombre} />}
      <span className="cal-proy">{nombre}</span>
      {h.modelo?.trim() ? <MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} /> : null}
      {desde ? <Reloj className="dw-tiempo" pintor={desde} /> : null}
      <Queda modelo={h.modelo} vence={h.cache_vence} />
    </span>
  );
  return (
    <li className={enMarcha ? "cal-isla cal-suelta recorre-canto" : "cal-isla cal-suelta"} data-en-marcha={enMarcha || undefined} data-estado={x.estado} data-nivel={nivel} data-fila={h.id}>
      {v === "b" ? <Calor vence={vence} ttl={h.cache_ttl_s} forma="brasa" /> : null}
      <button
        type="button"
        className={abierto ? "cal-abrir wbtn isla-elegida" : "cal-abrir wbtn isla"}
        data-cursor={cursor ? "" : undefined}
        data-activa={abierto ? "" : undefined}
        data-compacta={compacta || undefined}
        aria-current={abierto ? "true" : undefined}
        {...ayudaWorker(h, x.item.estado)}
        onClick={() => alAbrir(h.id)}
      >
        {compacta ? (
          <>
            <MarcaProyecto proyecto={x.proyecto} nombre={nombre} />
            <span className="cal-tit-chat" data-titulo="">
              {titulo}
            </span>
            {h.en_cola ? <span className="cal-est">{tr("estado.enCola")}</span> : <EstadoCorto estado={x.estado} />}
          </>
        ) : v === "b" ? (
          <>
            <span className="cal-logo-aro">
              <Calor vence={vence} ttl={h.cache_ttl_s} forma="aro" />
              <MarcaProyecto proyecto={x.proyecto} nombre={nombre} />
            </span>
            <span className="cal-cuerpo">
              {r1}
              {r2}
            </span>
          </>
        ) : (
          <>
            {r1}
            {r2}
          </>
        )}
        {h.en_cola && h.cola_motivo ? <span className="dw-motivo">{h.cola_motivo}</span> : null}
      </button>
      {acciones?.(x.item)}
    </li>
  );
});

/** El estado de una isla, a la derecha del título: ícono y palabra (nunca sólo el color). */
function Estado({ estado, pintor }: { estado: EstadoCaliente; pintor?: Pintor | null }) {
  return (
    <span className="cal-est" data-estado={estado}>
      {estado === "espera" ? (
        <>
          <Hand size={14} strokeWidth={2} aria-hidden="true" />
          {tr("estado.decision")}
        </>
      ) : estado === "corre" ? (
        <>
          <Girando size={14} strokeWidth={2} />
          {tr("calientes.corriendo")}
        </>
      ) : (
        <>
          {estado === "reciente" ? <Clock size={14} aria-hidden="true" /> : <Zap size={14} strokeWidth={2} aria-hidden="true" />}
          {pintor ? <Reloj pintor={pintor} /> : null}
        </>
      )}
    </span>
  );
}

type PropsIsla = {
  c: Caliente;
  v?: Boceto | null;
  nivel?: number;
  nombre: string;
  elegida: boolean;
  plegada: boolean;
  workerAbierto: string | null;
  cursor: string | null;
  alPlegar: (sid: string) => void;
  alAbrirLider: (id: string) => void;
  alAbrirWorker: (id: string) => void;
};

const Isla = memo(function Isla({ c, v = null, nivel, nombre, elegida, plegada, workerAbierto, cursor, alPlegar, alAbrirLider, alAbrirWorker }: PropsIsla) {
  useIdioma();
  const l = c.lider;
  const titulo = l.nombre || tr("lider.sesionJefe");
  const pintor = useMemo(() => {
    if (c.estado === "reciente") return pintorReciente(l.actividad);
    return c.estado === "tibia" && c.vence !== null ? pintorTibia(c.vence) : null;
  }, [c.estado, c.vence, l.actividad]);
  const enMarcha = c.estado === "corre";
  useEffect(() => {
    if (enMarcha) latir();
  }, [enMarcha]);
  const compacta = v === "c" || (v === "a" && nivel === 3);
  const vence = c.vence ?? (cacheAplica(l.modelo) ? l.cache_vence : null);
  const r1 = (
    <span className="cal-r1">
      <span className="cal-tit-chat" data-titulo="">
        {titulo}
      </span>
      {v === "b" && c.estado === "tibia" ? <EstadoCorto estado="tibia" vence={c.vence} /> : <Estado estado={c.estado} pintor={pintor} />}
    </span>
  );
  const r2 = (
    <span className="cal-r2">
      {v === "b" ? null : <MarcaProyecto proyecto={c.proyecto} nombre={nombre} />}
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
  );
  return (
    <li className={enMarcha ? "cal-isla recorre-canto" : "cal-isla"} data-en-marcha={enMarcha || undefined} data-estado={c.estado} data-nivel={nivel}>
      {v === "b" ? <Calor vence={vence} ttl={l.cache_ttl_s} forma="brasa" /> : null}
      <button type="button" className={elegida ? "cal-abrir isla-elegida" : "cal-abrir isla"} data-lider={l.id} data-compacta={compacta || undefined} aria-current={elegida ? "true" : undefined} onClick={() => alAbrirLider(l.id)}>
        {compacta ? (
          <>
            <MarcaProyecto proyecto={c.proyecto} nombre={nombre} />
            <span className="cal-tit-chat" data-titulo="">
              {titulo}
            </span>
            <EstadoCorto estado={c.estado} vence={c.vence} actividad={l.actividad} />
          </>
        ) : v === "b" ? (
          <>
            <span className="cal-logo-aro">
              <Calor vence={vence} ttl={l.cache_ttl_s} forma="aro" />
              <MarcaProyecto proyecto={c.proyecto} nombre={nombre} />
            </span>
            <span className="cal-cuerpo">
              {r1}
              {r2}
            </span>
          </>
        ) : (
          <>
            {r1}
            {r2}
          </>
        )}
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
        <DetalleWorker h={h} estado={it.estado} />
      </button>
      {acciones?.(it)}
    </li>
  );
});
