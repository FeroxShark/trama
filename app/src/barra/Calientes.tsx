// El bloque «Calientes», arriba de la lista de chats (debajo de la bandeja de proyectos): una isla por chat que necesita tu respuesta, se cortó,
// terminó, corre, sigue solo o quedó tibio o reciente, con sus workers adentro. Cada chat aparece sólo acá (la lista de abajo no lo repite). Qué entra y en qué orden:
// `calientes-logica.ts`. Las islas se comportan como las filas de la lista: `data-lider` y `data-fila` son los de siempre, así el clic, el
// menú contextual y las flechas (el cursor de `Barra`) funcionan sin código aparte. Los workers sin líder cierran el bloque en una lista propia.
// Qué dice cada señal: CONVENCIONES.md.
import { useFilita } from "../hilo/etapas/Filita";
import { useCompactando } from "../hilo/compactando";
import { memo, useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Zap } from "lucide-react";
import type { Lider } from "../datos/contrato";
import { cacheAplica } from "../../electron/cache";
import { useAngosto } from "../angosto";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import type { Pintor } from "../reloj";
import { Girando } from "../ui/Girando";
import { Fallidos, Iguales } from "./SinTerminar";
import { juntar } from "./sin-terminar";
import { IcCelular } from "../ui/iconos";
import { MarcaModelo } from "../ui/MarcaModelo";
import { proximoVencimiento } from "./activas";
import type { Carpeta, Item } from "./arbol";
import { callaCompactando, proximoEnIrse, quedan, type Caliente, type EstadoCaliente, type Suelto } from "./calientes-logica";
import { ICONO_ESTADO, PALABRA_ESTADO, pintorSigue } from "./Espera";
import { EtiquetaMaquina } from "./Maquina";
import { Dibujito } from "./Dibujito";
import { FraseChat, LogoChat, useGesto } from "./LogoChat";
import { resumenWorkers } from "./lista-logica";
import { ayudaWorker, DetalleWorker, MotivoCola } from "./DetalleWorker";
import { Reloj, tipoDe } from "./piezas";
import { armarTips } from "./tooltip";
import { latir } from "./latido";
import "./calientes-islas.css";
import { adelanto } from "../hilo/adelanto";

type Props = {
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
export function useVencimiento(lideres: readonly Lider[], carpetas: readonly Carpeta[]): number {
  const [tic, setTic] = useState(0);
  const proximo = useMemo(() => {
    const ahora = Math.floor(Date.now() / 1000);
    const a = proximoVencimiento(lideres, ahora);
    const b = proximoEnIrse(carpetas, ahora);
    return a === null ? b : b === null ? a : Math.min(a, b);
  }, [lideres, carpetas, tic]);
  useEffect(() => {
    if (proximo === null) return;
    // Al vencer se recalcula también el próximo, aunque la lista de líderes siga igual.
    const id = setTimeout(() => setTic((n) => n + 1), Math.max(0, proximo * 1000 - Date.now()) + 100);
    return () => clearTimeout(id);
  }, [proximo]);
  return tic;
}

/** «55 min», «1 h 5 min» o «menos de 1 min» (`r` en segundos, positivo). */
export const textoQueda = (r: number) => {
  const { h, m } = quedan(r);
  return h > 0 ? tr("calientes.quedanHoras", { h, m }) : m > 0 ? tr("calientes.quedanMin", { m }) : tr("calientes.quedanPoco");
};

/** El tiempo de caché del segundo renglón, también en los chats tibios. */
const pintorQueda =
  (vence: number): Pintor =>
  (a) => {
    const r = vence - a;
    return r <= 0 ? { texto: tr("calientes.enfriada"), en: Infinity } : { texto: textoQueda(r), en: r < 60 ? r : r % 60 || 60 };
  };

/** Proyecto y modelo comparten el espacio que deja libre el reloj. */
function ProyectoModelo({ nombre, modelo, effort }: { nombre: string; modelo?: string | null; effort?: string | null }) {
  return (
    <span className="cal-proy-modelo">
      <span className="cal-proy" title={nombre}>{nombre}</span>
      {modelo?.trim() ? <MarcaModelo modelo={modelo} effort={effort} tam="compacto" /> : null}
    </span>
  );
}

/** El rayito con lo que queda de caché. Sin vencimiento (un motor que no lo informa) no hay dato y no se dibuja nada. */
export function Queda({ modelo, vence }: { modelo: string | null | undefined; vence: number | null | undefined }) {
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

export const pintorReciente =
  (actividad: number): Pintor =>
  (ahora) => {
    const segundos = Math.max(0, ahora - actividad);
    const m = Math.floor(segundos / 60);
    return { texto: tr("calientes.reciente", { m: m || "<1" }), en: 60 - (segundos % 60) };
  };

/** El texto que cambia con el reloj en el estado de un chat: hace cuánto (reciente) o a qué hora sigue solo. Los demás tienen palabra fija. */
export const pintorEstado = (estado: EstadoCaliente, actividad: number, cuando: number | undefined): Pintor | null =>
  estado === "reciente" ? pintorReciente(actividad) : estado === "sigue" ? pintorSigue(cuando) : null;

export { callaCompactando };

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

export function Calientes({ items, sueltos = [], accionesSuelta, nombreDe, liderAbierto, workerAbierto, cursor, plegados, alPlegar, alAbrirLider, alAbrirWorker }: Props) {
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
          <Zap className="cal-ico" size={16} strokeWidth={2} aria-hidden="true" />
          <span className="cal-tit">{tr("calientes.titulo")}</span>
          <span className="cal-n">{items.length + sueltos.length}</span>
        </h3>
      </div>
      {items.length ? (
        <ul className="cal-lista">
          {items.map((c) => (
            <Isla
              key={c.lider.id}
              c={c}
              nombre={nombreDe(c.proyecto)}
              elegida={liderAbierto === c.lider.id}
              plegada={plegados.has(c.lider.id)}
              workerAbierto={workerAbierto}
              cursor={cursor}
              alPlegar={alPlegar}
              alAbrirLider={alAbrirLider}
              alAbrirWorker={alAbrirWorker}
            />
          ))}
        </ul>
      ) : null}
      {sueltos.length ? (
        <div className="cal-sueltos">
          <h4 className="cal-cab">{tr("calientes.sinLider")}</h4>
          <ul className="cal-wlista">
            {juntar(sueltos, (x) => x.item).map((j) => {
              const filas = j.de.map(({ item, proyecto }) => (
                <Worker key={item.h.id} it={item} proyecto={nombreDe(proyecto)} abierto={workerAbierto === item.h.id} cursor={cursor === item.h.id} alAbrir={alAbrirWorker} acciones={accionesSuelta} />
              ));
              return j.de.length === 1 ? filas : <Iguales key={j.clave} titulo={j.titulo} items={j.de.map((x) => x.item)}>{filas}</Iguales>;
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** El estado de una tarjeta, a la derecha del título: ícono y palabra; nunca sólo el color. */
export function Estado({ sid, estado, pintor, breve = false }: { sid: string; estado: EstadoCaliente; pintor?: Pintor | null; /** En un renglón fino: «Te necesita» en vez de «Necesita tu respuesta». */ breve?: boolean }) {
  // Compactando (la marca de compactando.ts): lo dice en vez de «Corriendo», como la fila. Si necesita algo, se cortó o terminó, manda eso.
  const compacta = useCompactando(sid);
  if (compacta !== null && !callaCompactando(estado))
    return (
      <span className="cal-est" data-estado="corre" data-compactando>
        {tr("hace.compactando")}
      </span>
    );
  const Icono = ICONO_ESTADO[estado];
  return (
    <span className="cal-est" data-estado={estado}>
      {estado === "corre" ? <Girando size={14} strokeWidth={2} /> : <Icono size={14} strokeWidth={2} aria-hidden="true" />}
      {pintor ? <Reloj pintor={pintor} /> : estado === "reciente" ? null : <span className="cal-est-t">{tr(breve && estado === "espera" ? "calientes.pideCorto" : PALABRA_ESTADO[estado])}</span>}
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
  const g = useGesto(c);
  const titulo = l.nombre || tr("lider.sesionJefe");
  const pintor = useMemo(() => pintorEstado(c.estado, l.actividad, l.sigueSolo?.cuando), [c.estado, l.actividad, l.sigueSolo?.cuando]);
  const enMarcha = c.estado === "corre";
  useEffect(() => {
    if (enMarcha) latir();
  }, [enMarcha]);
  // «Reciente» se cuenta desde la última actividad, no desde el caché: ahí no hay calor que mostrar.
  const vence = venceDe(l.modelo, l.cache_vence);
  return (
    <li className={enMarcha ? "cal-isla recorre-canto" : "cal-isla"} data-con-workers={c.workers.length ? "" : undefined} data-en-marcha={enMarcha || undefined} data-estado={c.estado}>
      <Calor vence={vence} ttl={l.cache_ttl_s} forma="brasa" />
      <button type="button" className="cal-abrir" data-lider={l.id} aria-current={elegida ? "true" : undefined} onClick={() => alAbrirLider(l.id)}>
        <span className="cal-logo-aro">
          <Calor vence={vence} ttl={l.cache_ttl_s} forma="aro" />
          <LogoChat sid={l.id} modelo={l.modelo} estado={c.estado} gesto={g.gesto} marca={g.gesto === "quieto" ? null : <Dibujito g={g} />} />
        </span>
        <span className="cal-cuerpo">
          <span className="cal-r1">
            <span className="cal-tit-chat" data-titulo="" title={titulo}>{titulo}</span>
            {g.frase ? <span className="sr-only"><Estado sid={l.id} estado={c.estado} pintor={pintor} /></span> : <Estado sid={l.id} estado={c.estado} pintor={pintor} />}
          </span>
          <span className="cal-r2">
            {g.frase ? <FraseChat frase={g.frase} /> : <ProyectoModelo nombre={nombre} modelo={l.modelo} effort={l.effort} />}
            {l.remota ? (
              <span className="celular" role="img" aria-label={tr("lider.celular")} data-tip={tr("lider.celular")}>
                <IcCelular size={14} strokeWidth={1.8} aria-hidden />
              </span>
            ) : null}
            <EtiquetaMaquina maquina={l.maquina} />
            <Queda modelo={l.modelo} vence={l.cache_vence} />
          </span>
        </span>
      </button>
      <Workers titulo={titulo} workers={c.workers} plegada={plegada} alPlegar={() => alPlegar(l.id)} workerAbierto={workerAbierto} cursor={cursor} alAbrirWorker={alAbrirWorker} />
      <Fallidos sid={l.id} />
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

/** Los workers de un chat, adentro de su tarjeta: la línea «N workers · M corriendo» plegable y, abierta, cada worker colgado de su línea de árbol. */
export function Workers({ titulo, workers, plegada, alPlegar, workerAbierto, cursor, alAbrirWorker, acciones }: PropsWorkers) {
  useIdioma();
  const filita = useFilita(workers.map((it) => it.h));
  if (!workers.length) return null;
  const { n, corriendo } = resumenWorkers(workers, Math.floor(Date.now() / 1000));
  const marcha = filita ? ` · ${filita.rotulo}` : corriendo ? ` · ${tr("barra.nCorriendo", { n: corriendo })}` : "";
  return (
    <div className="cal-workers pozo">
      {/* A la derecha del segundo renglón del chat. Abiertos, cada worker dice lo suyo: cuántos corren se escribe sólo con ellos plegados. */}
      <button type="button" className="cal-wtog" aria-expanded={!plegada} aria-label={tr("calientes.workersDe", { c: titulo, n }) + marcha} onClick={alPlegar}>
        {filita ? filita.dibujo : <span>{n === 1 ? tr("calientes.worker1") : tr("calientes.workersN", { n })}{plegada ? marcha : ""}</span>}
        <ChevronDown className="cal-chev" size={16} strokeWidth={2} aria-hidden="true" />
      </button>
      {plegada ? null : (
        <ul className="cal-wlista" data-arbol="">
          {workers.map((it) => (
            <Worker key={it.h.id} it={it} arbol abierto={workerAbierto === it.h.id} cursor={cursor === it.h.id} alAbrir={alAbrirWorker} acciones={acciones} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** Un worker dentro de la tarjeta de su líder (o suelto): es el mismo botón que el de la lista (`wbtn`: el cursor lo busca ahí). */
export const Worker = memo(function Worker({ it, proyecto, abierto, cursor, alAbrir, acciones, unRenglon = false, arbol = false }: { it: Item; proyecto?: string; abierto: boolean; cursor: boolean; alAbrir: (id: string) => void; acciones?: (it: Item) => ReactNode; /** Un suelto adentro de su carpeta, en la computadora: también en un renglón, con lo que le queda de caché. */ unRenglon?: boolean; /** Adentro de la tarjeta de su chat: colgado de la línea de árbol (dirección A). */ arbol?: boolean }) {
  useIdioma();
  const h = it.h;
  const tipo = tipoDe(h, it.estado);
  const angosto = useAngosto();
  const renglon = !arbol && !angosto && (proyecto == null || unRenglon);
  return (
    <li data-fila={h.id} data-arbol={arbol ? "" : undefined} className={proyecto != null ? "cal-w cal-suelta" : "cal-w"}>
      <button
        type="button"
        className="wbtn cal-wbtn"
        {...adelanto(h.id)}
        data-cursor={cursor ? "" : undefined}
        data-activa={abierto ? "" : undefined}
        data-tipo={tipo?.tipo}
        data-renglon={renglon ? "" : undefined}
        data-arbol={arbol ? "" : undefined}
        {...ayudaWorker(h, it.estado)}
        aria-current={abierto ? "true" : undefined}
        onClick={() => alAbrir(h.id)}
      >
        <DetalleWorker h={h} estado={it.estado} arbol={arbol} renglon={renglon} cache={renglon && unRenglon ? <Queda modelo={h.modelo} vence={h.cache_vence} /> : null} datosSuelto={proyecto != null ? (
          <>
            <ProyectoModelo nombre={proyecto} modelo={h.modelo} effort={h.effort} />
            <EtiquetaMaquina maquina={h.maquina} />
            <Queda modelo={h.modelo} vence={h.cache_vence} />
          </>
        ) : null} />
      </button>
      {arbol ? null : <MotivoCola h={h} estado={it.estado} />}
      {acciones?.(it)}
    </li>
  );
});
