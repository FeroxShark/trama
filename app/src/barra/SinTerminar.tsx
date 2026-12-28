// Los renglones plegados de la lista: «N no terminaron» al final de un proyecto, «N fallaron» debajo de un líder y «Título · N» para varias
// corridas iguales. La lógica: `sin-terminar.ts`.
import { createContext, useContext, useState, type ReactNode } from "react";
import { ChevronDown, CircleSlash, CircleX } from "lucide-react";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { Girando } from "../ui/Girando";
import { faltaVencida, type Item } from "./arbol";
import { Worker } from "./Calientes";
import { Glifo, glifoDe } from "./Glifo";
import { textoEstado, tipoDe } from "./piezas";
import { juntar, SIN_APARTAR } from "./sin-terminar";
import "./plegados.css";

export type Pliegues = {
  porProyecto: ReadonlyMap<string, Item[]>;
  porLider: ReadonlyMap<string, Item[]>;
  /** Los que se acaban de quitar y todavía se pueden deshacer (no se archivaron). */
  porQuitar: ReadonlySet<string>;
  errores: ReadonlyMap<string, string>;
  abierto: string | null;
  cursor: string | null;
  alAbrir: (id: string) => void;
  acciones: (it: Item) => ReactNode;
  alQuitar: (proyecto: string, items: readonly Item[]) => void;
  alDeshacer: (proyecto: string) => void;
};

const nada = () => {};
export const SinTerminarCtx = createContext<Pliegues>({ ...SIN_APARTAR, porQuitar: new Set(), errores: new Map(), abierto: null, cursor: null, alAbrir: nada, acciones: () => null, alQuitar: nada, alDeshacer: nada });

/** Abierto a mano, o porque adentro está lo que se mira o el cursor del teclado. */
function useAbre(items: readonly Item[]): [boolean, () => void] {
  const { abierto, cursor } = useContext(SinTerminarCtx);
  const [aMano, setAMano] = useState(false);
  const dentro = items.some((it) => it.h.id === abierto || it.h.id === cursor);
  return [aMano || dentro, () => setAMano((v) => !v)];
}

function Renglon({ abierto, alTocar, icono, texto, n }: { abierto: boolean; alTocar: () => void; icono: ReactNode; texto: string; n?: number }) {
  return (
    <button type="button" className="st-tog" aria-expanded={abierto} onClick={alTocar}>
      <span className="st-ico" aria-hidden="true">{icono}</span>
      <span className="st-tx">{texto}</span>
      {n ? <span className="st-n">{`· ${n}`}</span> : null}
      <ChevronDown className="st-flecha" size={14} strokeWidth={2} aria-hidden="true" />
    </button>
  );
}

/** Varias corridas con el mismo título: una fila con la cantidad y, al tocarla, cada una. */
export function Iguales({ titulo, items, children }: { titulo: string; items: readonly Item[]; children: ReactNode }) {
  useIdioma();
  const [abierto, alternar] = useAbre(items);
  const primero = items[0]!;
  const tipo = tipoDe(primero.h, primero.estado)?.tipo;
  const palabra = items.every((it) => tipoDe(it.h, it.estado)?.tipo === tipo) ? textoEstado(primero.h, primero.estado) : null;
  return (
    <li className="st-iguales" data-tipo={tipo}>
      <Renglon abierto={abierto} alTocar={alternar} icono={tipo === "trab" || tipo === "trabado" ? <Girando size={14} strokeWidth={2} /> : <Glifo g={glifoDe(tipo)} />} texto={titulo} n={items.length} />
      {palabra ? <span className="sr-only">{palabra}</span> : null}
      {abierto ? <ul className="cal-wlista st-dentro">{children}</ul> : null}
    </li>
  );
}

function Corridas({ items }: { items: readonly Item[] }) {
  const p = useContext(SinTerminarCtx);
  const fila = (it: Item) => <Worker key={it.h.id} it={it} abierto={p.abierto === it.h.id} cursor={p.cursor === it.h.id} alAbrir={p.alAbrir} acciones={p.acciones} />;
  return (
    <ul className="cal-wlista st-lista">
      {juntar(items, (it) => it).map((g) => (g.de.length === 1 ? fila(g.de[0]!) : <Iguales key={g.clave} titulo={g.titulo} items={g.de}>{g.de.map(fila)}</Iguales>))}
    </ul>
  );
}

/** «N fallaron» debajo de un líder vivo: los maneja él, así que no pide nada ni prende marcas. */
export function Fallidos({ sid }: { sid: string }) {
  useIdioma();
  const items = useContext(SinTerminarCtx).porLider.get(sid);
  return items ? <FallidosDe items={items} /> : null;
}

function FallidosDe({ items }: { items: readonly Item[] }) {
  const [abierto, alternar] = useAbre(items);
  const n = items.length;
  // Con alguno que frenó sin respuesta, «fallaron» no es la palabra: «no terminaron».
  const sinRespuesta = items.some(faltaVencida);
  const clave = sinRespuesta ? (n === 1 ? "plegado.no1" : "plegado.noN") : n === 1 ? "plegado.fallo1" : "plegado.falloN";
  const Icono = sinRespuesta ? CircleSlash : CircleX;
  return (
    <div className="st st-lider">
      <Renglon abierto={abierto} alTocar={alternar} icono={<Icono size={14} strokeWidth={2} />} texto={tr(clave, { n })} />
      {abierto ? <Corridas items={items} /> : null}
    </div>
  );
}

/** «N no terminaron», al final de un proyecto, con «Quitar todos» (se archiva; los resultados y las ramas quedan) y «Deshacer». */
export function SinTerminar({ proyecto }: { proyecto: string }) {
  useIdioma();
  const items = useContext(SinTerminarCtx).porProyecto.get(proyecto);
  return items ? <SinTerminarDe proyecto={proyecto} items={items} /> : null;
}

function SinTerminarDe({ proyecto, items }: { proyecto: string; items: readonly Item[] }) {
  const { porQuitar, errores, alQuitar, alDeshacer } = useContext(SinTerminarCtx);
  const quedan = items.filter((it) => !porQuitar.has(it.h.id));
  const quitados = items.length - quedan.length;
  const [abierto, alternar] = useAbre(quedan);
  const n = quedan.length;
  const fallo = quedan.some((it) => errores.has(it.h.id));
  return (
    <div className="st st-proyecto" data-abierto={abierto || quitados ? "" : undefined}>
      {n ? <Renglon abierto={abierto} alTocar={alternar} icono={<CircleSlash size={14} strokeWidth={2} />} texto={tr(n === 1 ? "plegado.no1" : "plegado.noN", { n })} /> : null}
      {n && abierto ? (
        <>
          <Corridas items={quedan} />
          <button type="button" className="st-quitar" onClick={() => alQuitar(proyecto, quedan)}>{tr("plegado.quitarTodos")}</button>
          {fallo ? <p className="st-error" role="alert">{tr("plegado.errorQuitar")}</p> : null}
        </>
      ) : null}
      {quitados ? (
        <div className="st-quitados" role="status">
          <span>{tr(quitados === 1 ? "plegado.quitado1" : "plegado.quitadoN", { n: quitados })}</span>
          <button type="button" onClick={() => alDeshacer(proyecto)}>{tr("plegado.deshacer")}</button>
        </div>
      ) : null}
    </div>
  );
}
