// La tira «Calientes», arriba de la lista (debajo de «N falló / N esperan»): los líderes con el caché de Claude caliente, el que se
// enfría primero arriba. Es un índice: cada líder sigue en su proyecto, y tocarlo abre su chat como en la lista. Qué entra y en qué
// orden: `calientes-logica.ts`. El rayito y su tiempo salen del mismo pintor que la fila (`Fila.tsx`). Qué dice cada señal: CONVENCIONES.md.
import { memo, useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import { ChevronDown, Zap } from "lucide-react";
import type { Lider } from "../datos/contrato";
import { pintorCache } from "../tiempo";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { proximoVencimiento } from "./activas";
import type { Carpeta, Item, Rama } from "./arbol";
import { calientesDe, workersDeCaliente, type Caliente } from "./calientes-logica";
import { resumenWorkers, WORKERS_SUELTOS, type ResumenWorkers as Resumen } from "./lista-logica";
import { ResumenWorkers } from "./ResumenWorkers";
import { Glifo, glifoDe } from "./Glifo";
import { tonoRiel } from "./logo-logica";
import { cierre, Reloj, tareaDe, textoEstado, tipoDe } from "./piezas";
import "./calientes-tira.css";

type Props = {
  /** Los líderes que la barra conoce (con su nombre y sus subagentes); la tira filtra. */
  lideres: readonly Lider[];
  /** Las ramas que muestra el árbol, ya filtradas y ordenadas. */
  carpetas: readonly Carpeta[];
  conTerminados: boolean;
  /** Id del líder → la carpeta donde la lista lo muestra (sacada del mismo árbol). */
  carpetaDe: ReadonlyMap<string, string>;
  /** La carpeta → su nombre a la vista, igual que su encabezado en la lista. */
  nombreDe: (proyecto: string) => string;
  /** El líder abierto (el id), si hay uno: su fila va marcada como la de la lista. */
  abierto: string | null;
  workerAbierto: string | null;
  plegada: boolean;
  alPlegar: () => void;
  alAbrir: (id: string) => void;
  alAbrirWorker: (id: string) => void;
  /** ¿Los workers de este chat van en su línea resumen? (lo mismo que en la lista) */
  workersPlegados: (r: Rama) => boolean;
  alPlegarWorkers: (lider: string) => void;
  resueltos: ReadonlySet<string>;
  /** El mouse sobre la tira cuenta como sobre la lista: nada se va mientras tanto. */
  alEntrar: () => void;
  alSalir: () => void;
};

/** El mismo pintor del rayito que la fila del líder (`FilaLider`): misma clave, así el pulso de los 10 min es uno solo. */
const pintorDe = (f: Caliente) => pintorCache(`lider:${f.lider.id}:${f.vence}`, f.vence, f.lider.cache_ttl_s, false);

/**
 * La vuelta a mirar: cuando vence el primer caché que está vivo, la tira se pone al día justo ahí (un timeout al vencimiento, no un
 * intervalo). Devuelve un contador que sube en ese momento; quien lo lee recalcula con la hora de ahora.
 */
function useVencimiento(lideres: readonly Lider[]): number {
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

export function Calientes({ lideres, carpetas, conTerminados, carpetaDe, nombreDe, abierto, workerAbierto, plegada, alPlegar, alAbrir, alAbrirWorker, workersPlegados, alPlegarWorkers, resueltos, alEntrar, alSalir }: Props) {
  useIdioma();
  const id = useId();
  const tic = useVencimiento(lideres);
  const filas = useMemo(() => calientesDe(lideres, carpetaDe, Math.floor(Date.now() / 1000)), [lideres, carpetaDe, tic]);
  const primera = filas[0];
  // Plegada, el encabezado lleva el rayito del primero: lo que se enfría antes, sin desplegar.
  const pintorPrimera = useMemo(() => (primera ? pintorDe(primera) : null), [primera]);
  if (!primera || !pintorPrimera) return null;
  return (
    <section className="calientes" data-plegada={plegada ? "" : undefined} onPointerEnter={alEntrar} onPointerLeave={alSalir}>
      <button
        type="button"
        className="cal-cab"
        aria-expanded={!plegada}
        aria-controls={id}
        data-tip={tr("calientes.tip")}
        onClick={alPlegar}
      >
        <Zap className="cal-ico" size={12} strokeWidth={2.4} aria-hidden="true" />
        <span className="cal-tit">{tr("calientes.titulo")}</span>
        <span className="cal-n">{filas.length}</span>
        {plegada ? <Reloj pintor={pintorPrimera} className="cal-rayo" /> : null}
        <ChevronDown className="cal-chev" size={12} strokeWidth={2} aria-hidden="true" />
      </button>
      <ul id={id} className="cal-lista" aria-label={tr("calientes.aria")} hidden={plegada}>
        {filas.map((f) => {
          const workers = workersDeCaliente(f.lider, carpetas, conTerminados);
          const rama = carpetas.flatMap((c) => [...c.ramas, ...c.espera, ...c.dormidos]).find((r) => r.lider?.id === f.lider.id);
          return (
          <FilaCaliente
            key={f.lider.id}
            f={f}
            nombre={nombreDe(f.proyecto)}
            abierta={abierto === f.lider.id}
            alAbrir={alAbrir}
            workers={workers}
            resumen={rama && rama.vivas.length > WORKERS_SUELTOS ? resumenWorkers(rama.vivas, Math.floor(Date.now() / 1000), resueltos) : null}
            abiertos={!rama || !workersPlegados(rama)}
            alPlegarWorkers={alPlegarWorkers}
            workerAbierto={workerAbierto}
            alAbrirWorker={alAbrirWorker}
          />
          );
        })}
      </ul>
    </section>
  );
}

type PropsFila = Pick<Props, "alAbrir" | "alAbrirWorker" | "workerAbierto"> & {
  f: Caliente;
  nombre: string;
  abierta: boolean;
  workers: readonly Item[];
  resumen: Resumen | null;
  abiertos: boolean;
  alPlegarWorkers: (lider: string) => void;
};

const FilaCaliente = memo(function FilaCaliente({ f, nombre, abierta, alAbrir, workers, resumen, abiertos, alPlegarWorkers, workerAbierto, alAbrirWorker }: PropsFila) {
  const pintor = useMemo(() => pintorDe(f), [f]);
  const l = f.lider;
  return (
    <li style={{ "--h": tonoRiel(f.proyecto) } as CSSProperties}>
      <button
        type="button"
        className="cal-fila"
        data-lider={l.id}
        data-activa={abierta ? "" : undefined}
        aria-current={abierta ? "true" : undefined}
        onClick={() => alAbrir(l.id)}
      >
        <span className="cal-punto" aria-hidden="true" />
        <span className="cal-nom">{l.nombre || tr("lider.sesionJefe")}</span>
        <span className="cal-p">{nombre}</span>
        {f.espera ? (
          <span className="cal-espera" data-tip={tr(l.espera?.motivo === "pide" ? "espera.pide" : "espera.listo")}>
            {tr("barra.chipEspera")}
          </span>
        ) : null}
        <Reloj pintor={pintor} className="cal-rayo" />
      </button>
      {workers.length > 0 ? (
        <ul className="cal-workers">
          {resumen ? (
            <li>
              <ResumenWorkers r={resumen} abierto={abiertos} alPlegar={() => alPlegarWorkers(l.id)} />
            </li>
          ) : null}
          {(abiertos ? workers : []).map((it) => (
            <FilaWorker key={it.h.id} it={it} abierta={workerAbierto === it.h.id} alAbrir={alAbrirWorker} />
          ))}
        </ul>
      ) : null}
    </li>
  );
});

function FilaWorker({ it: { h, estado }, abierta, alAbrir }: { it: Item; abierta: boolean; alAbrir: Props["alAbrirWorker"] }) {
  useIdioma();
  const tipo = tipoDe(h, estado);
  const titulo = h.titulo || tareaDe(h);
  const palabra = tipo?.texto ?? cierre(estado);
  return (
    <li>
      <button
        type="button"
        className="cal-fila cal-worker"
        data-worker={h.id}
        data-tipo={tipo?.tipo}
        data-activa={abierta ? "" : undefined}
        aria-current={abierta ? "true" : undefined}
        data-tip={[titulo, textoEstado(h, estado) ?? palabra].filter(Boolean).join("\n")}
        onClick={() => alAbrir(h.id)}
      >
        <span className="cal-marca">
          {tipo?.tipo === "trab" || tipo?.tipo === "trabado" ? <span className="cal-punto" aria-hidden="true" /> : <Glifo g={glifoDe(tipo?.tipo)} />}
        </span>
        <span className="cal-nom">{titulo}</span>
        <span className="cal-estado">{palabra}</span>
      </button>
    </li>
  );
}
