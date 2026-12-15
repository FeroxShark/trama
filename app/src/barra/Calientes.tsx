// El bloque «Calientes», arriba de la lista de chats (debajo de la bandeja de proyectos): una isla por chat que espera tu respuesta, corre o
// tiene el caché tibio, con sus workers adentro. Cada chat aparece sólo acá (la lista de abajo no lo repite). Qué entra y en qué orden:
// `calientes-logica.ts`. Las islas se comportan como las filas de la lista: `data-lider` y `data-fila` son los de siempre, así el clic, el
// menú contextual y las flechas (el cursor de `Barra`) funcionan sin código aparte. Qué dice cada señal: CONVENCIONES.md.
import { memo, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, Hand, LoaderCircle, Zap } from "lucide-react";
import type { Lider } from "../datos/contrato";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import type { Pintor } from "../reloj";
import { MarcaModelo } from "../ui/MarcaModelo";
import { proximoVencimiento } from "./activas";
import type { Item } from "./arbol";
import { quedan, type Caliente, type Suelto } from "./calientes-logica";
import { tonoRiel } from "./logo-logica";
import { cierre as cierreDe, Reloj, tareaDe, tipoDe } from "./piezas";
import "./calientes-islas.css";

type Props = {
  items: readonly Caliente[];
  /** Los chats sin líder que esperan una decisión del dueño: van al final del bloque, con su proyecto. */
  sueltos?: readonly Suelto[];
  /** La fila de siempre de un worker (`Fila.tsx`): la de un chat suelto la usa para heredar el chip, las acciones y el menú. Sin ella, la compacta de la isla. */
  filaSuelta?: (it: Item) => ReactNode;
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
 * La vuelta a mirar: cuando vence el primer caché que está vivo, el bloque se pone al día justo ahí (un timeout al vencimiento, no un
 * intervalo). Devuelve un contador que sube en ese momento; quien lo lee recalcula con la hora de ahora.
 */
export function useVencimiento(lideres: readonly Lider[]): number {
  const [tic, setTic] = useState(0);
  const proximo = useMemo(() => proximoVencimiento(lideres, Math.floor(Date.now() / 1000)), [lideres]);
  useEffect(() => {
    if (proximo === null) return;
    // 100 ms después del vencimiento: a esa hora el caché ya cuenta como vencido.
    const id = setTimeout(() => setTic((n) => n + 1), Math.max(0, proximo * 1000 - Date.now()) + 100);
    return () => clearTimeout(id);
  }, [proximo]);
  return tic;
}

/** «Tibia · quedan 55 min»: lo escribe el reloj compartido (un tic no re-renderiza el bloque). */
const pintorTibia =
  (vence: number): Pintor =>
  (a) => {
    const r = vence - a;
    if (r <= 0) return { texto: tr("calientes.enfriada"), en: Infinity };
    const { h, m } = quedan(r);
    const t = h > 0 ? tr("calientes.quedanHoras", { h, m }) : m > 0 ? tr("calientes.quedanMin", { m }) : tr("calientes.quedanPoco");
    return { texto: tr("calientes.tibia", { t }), en: r < 60 ? r : r % 60 || 60 };
  };

export function Calientes({ items, sueltos = [], filaSuelta, nombreDe, liderAbierto, workerAbierto, cursor, plegados, alPlegar, alAbrirLider, alAbrirWorker }: Props) {
  useIdioma();
  if (!items.length && !sueltos.length) return null;
  return (
    <section className="calientes" aria-label={tr("calientes.aria")}>
      <h3 className="cal-cab" data-tip={tr("calientes.tip")}>
        <Zap className="cal-ico" size={14} strokeWidth={2} aria-hidden="true" />
        <span className="cal-tit">{tr("calientes.titulo")}</span>
        <span className="cal-n">{items.length + sueltos.length}</span>
      </h3>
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
        {sueltos.map((x) => (
          <IslaSuelta key={x.item.h.id} x={x} nombre={nombreDe(x.proyecto)} abierto={workerAbierto === x.item.h.id} cursor={cursor === x.item.h.id} alAbrir={alAbrirWorker} fila={filaSuelta} />
        ))}
      </ul>
    </section>
  );
}

/** Un chat sin líder que espera tu decisión: su isla lleva el mismo botón que un worker (`wbtn`, así el cursor y el menú lo encuentran) y su proyecto. */
const IslaSuelta = memo(function IslaSuelta({ x, nombre, abierto, cursor, alAbrir, fila }: { x: Suelto; nombre: string; abierto: boolean; cursor: boolean; alAbrir: (id: string) => void; fila?: (it: Item) => ReactNode }) {
  useIdioma();
  return (
    <li className={abierto ? "cal-isla cal-suelta isla-elegida" : "cal-isla cal-suelta isla"} data-estado="espera" style={{ "--h": tonoRiel(x.proyecto) } as CSSProperties}>
      <ul className="cal-wlista">
        {fila ? fila(x.item) : <Worker it={x.item} abierto={abierto} cursor={cursor} alAbrir={alAbrir} />}
      </ul>
      <span className="cal-r2 cal-suelta-proy">
        <span className="cal-punto" aria-hidden="true" />
        <span className="cal-proy">{nombre}</span>
      </span>
    </li>
  );
});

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
  const pintor = useMemo(() => (c.estado === "tibia" && c.vence !== null ? pintorTibia(c.vence) : null), [c.estado, c.vence]);
  const n = c.workers.length;
  return (
    <li className={elegida ? "cal-isla isla-elegida" : "cal-isla isla"} data-estado={c.estado} style={{ "--h": tonoRiel(c.proyecto) } as CSSProperties}>
      <button type="button" className="cal-abrir" data-lider={l.id} aria-current={elegida ? "true" : undefined} onClick={() => alAbrirLider(l.id)}>
        <span className="cal-r1">
          <span className="cal-tit-chat">{titulo}</span>
          <span className="cal-est" data-estado={c.estado}>
            {c.estado === "espera" ? (
              <>
                <Hand size={14} strokeWidth={2} aria-hidden="true" />
                {tr("estado.decision")}
              </>
            ) : c.estado === "corre" ? (
              <>
                <LoaderCircle size={14} strokeWidth={2} aria-hidden="true" />
                {tr("calientes.corriendo")}
              </>
            ) : (
              <>
                <Zap size={14} strokeWidth={2} aria-hidden="true" />
                {pintor ? <Reloj pintor={pintor} /> : null}
              </>
            )}
          </span>
        </span>
        <span className="cal-r2">
          <span className="cal-punto" aria-hidden="true" />
          <span className="cal-proy">{nombre}</span>
          {l.modelo?.trim() ? <MarcaModelo modelo={l.modelo} effort={l.effort} tam="compacto" /> : null}
        </span>
      </button>
      {n > 0 ? (
        <div className="cal-workers">
          <button
            type="button"
            className="cal-wtog"
            aria-expanded={!plegada}
            aria-label={tr("calientes.workersDe", { c: titulo })}
            onClick={() => alPlegar(l.id)}
          >
            <ChevronDown className="cal-chev" size={12} strokeWidth={2} aria-hidden="true" />
            {n === 1 ? tr("calientes.worker1") : tr("calientes.workersN", { n })}
          </button>
          {plegada ? null : (
            <ul className="cal-wlista">
              {c.workers.map((it) => (
                <Worker key={it.h.id} it={it} abierto={workerAbierto === it.h.id} cursor={cursor === it.h.id} alAbrir={alAbrirWorker} />
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </li>
  );
});

/** Un worker dentro de la isla de su líder: su nombre y su estado en palabras. Es el mismo botón que el de la lista (`wbtn`: el cursor lo busca ahí). */
const Worker = memo(function Worker({ it, abierto, cursor, alAbrir }: { it: Item; abierto: boolean; cursor: boolean; alAbrir: (id: string) => void }) {
  useIdioma();
  const h = it.h;
  const tipo = tipoDe(h, it.estado);
  const palabra = tipo?.texto ?? cierreDe(it.estado) ?? "";
  return (
    <li data-fila={h.id} className="cal-w">
      <button
        type="button"
        className="wbtn cal-wbtn"
        data-cursor={cursor ? "" : undefined}
        data-activa={abierto ? "" : undefined}
        data-tipo={tipo?.tipo}
        aria-current={abierto ? "true" : undefined}
        onClick={() => alAbrir(h.id)}
      >
        <span className="cal-wn">{h.titulo || tareaDe(h)}</span>
        <span className="cal-we">{palabra}</span>
      </button>
    </li>
  );
});
