// «Anteriores» junta los chats de todos los proyectos. El logo libera lugar para el título completo.
// El nombre del proyecto queda en el globo y el texto accesible. En «Por proyecto» van en grupos con su
// encabezado (logo, nombre, cantidad y flecha) dentro de la misma isla, y el renglón no repite el logo. Los botones conservan las señales de
// teclado, menú y edición de la lista de proyectos. El orden lo da lista-plana-logica.ts.
import { memo, useMemo, type CSSProperties, type ReactNode } from "react";
import { ChevronDown, ChevronRight, History } from "lucide-react";
import type { Lider } from "../datos/contrato";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { pintorEdad } from "../tiempo";
import { atencionItem, fin, type Item, type Rama } from "./arbol";
import { IcCelular } from "../ui/iconos";
import { MarcaModelo } from "../ui/MarcaModelo";
import { Workers } from "./Calientes";
import { esfuerzoDe } from "./esfuerzo";
import { globoWorker } from "./DetalleWorker";
import { gruposPlanos, totalPlanas, type EntradaPlana } from "./lista-plana-logica";
import { EtiquetaMaquina, useVariasMaquinas } from "./Maquina";
import { MarcaProyecto } from "./MarcaProyecto";
import { tonoRiel } from "./logo-logica";
import { cierre as cierreDe, Reloj, tareaDe, textoEstado, tipoDe } from "./piezas";
import "./lista-plana.css";
import { adelanto } from "../hilo/usePasos";

type Props = {
  /** El historial y el orden, a la derecha del título (sólo si éste es el primero de la lista). */
  controles?: ReactNode;
  entradas: readonly EntradaPlana[];
  nombreDe: (proyecto: string) => string;
  /** ¿Es el chat que está abierto? */
  elegida: (e: EntradaPlana) => boolean;
  /** El worker abierto y el que tiene el cursor del teclado (sus ids). */
  workerAbierto: string | null;
  cursor: string | null;
  /** ¿Van plegados los workers de este líder? Y cómo se pliegan o despliegan. */
  plegados: (r: Rama) => boolean;
  alPlegar: (r: Rama) => void;
  /** Sólo en «Por proyecto»: ¿va plegado el grupo? Con esto la isla va agrupada. Y cómo se pliega. */
  grupoPlegado?: (proyecto: string) => boolean;
  alPlegarGrupo: (proyecto: string) => void;
  alAbrirLider: (id: string) => void;
  alAbrirWorker: (id: string) => void;
  /** Lo ya contestado o visto: no cuenta como «falló» ni «te necesita». */
  resueltos: ReadonlySet<string>;
  /** Trae novedad sin abrir: su título va en negrita. */
  nuevo: (it: Item) => boolean;
  /** Los botones que salen con el hover de un renglón (`it` es el chat suelto o el worker; sin él, el del líder): los arma `Barra`. */
  acciones: (e: EntradaPlana, it: Item | null) => ReactNode;
};

export const ListaPlana = memo(function ListaPlana({ entradas, nombreDe, elegida, workerAbierto, cursor, plegados, alPlegar, grupoPlegado, alPlegarGrupo, alAbrirLider, alAbrirWorker, resueltos, nuevo, acciones, controles }: Props) {
  useIdioma();
  if (!entradas.length) return null;
  const fila = (e: EntradaPlana) => {
    const nombre = nombreDe(e.proyecto);
    const sel = elegida(e);
    const estilo = { "--h": tonoRiel(e.proyecto) } as CSSProperties;
    const l = e.rama.lider;
    if (!l) {
      const it = e.rama.vivas[0];
      if (!it) return null;
      return (
        <li key={e.clave} className={sel ? "lp-fila isla-elegida" : "lp-fila"} data-proyecto={e.proyecto} data-fila={it.h.id} style={estilo}>
          <RenglonSuelto it={it} nombre={nombre} elegido={sel} cursor={cursor === it.h.id} nuevo={nuevo(it)} resueltos={resueltos} alAbrir={alAbrirWorker} acciones={acciones(e, it)} />
        </li>
      );
    }
    const titulo = l.nombre || tr("lider.sesionJefe");
    return (
      <li key={e.clave} className="lp-fila" data-proyecto={e.proyecto} style={estilo}>
        <RenglonLider l={l} proyecto={e.proyecto} nombre={nombre} elegido={sel} alAbrir={alAbrirLider} acciones={acciones(e, null)} />
        <Workers
          titulo={titulo}
          workers={e.rama.vivas}
          plegada={plegados(e.rama)}
          alPlegar={() => alPlegar(e.rama)}
          workerAbierto={workerAbierto}
          cursor={cursor}
          alAbrirWorker={alAbrirWorker}
          acciones={(it) => acciones(e, it)}
        />
      </li>
    );
  };
  return (
    <section className="lista-plana isla" aria-label={tr("listaPlana.aria")}>
      <div className="tit-fila">
        <h3 className="lp-cab" data-tip={tr("listaPlana.tip")}>
          <History className="lp-ico" size={14} strokeWidth={2} aria-hidden="true" />
          <span className="lp-tit">{tr("listaPlana.titulo")}</span>
          <span className="lp-n">{totalPlanas(entradas)}</span>
        </h3>
        {controles}
      </div>
      {grupoPlegado ? (
        <ul className="lp-grupos">
          {gruposPlanos(entradas).map((g) => {
            const nombre = nombreDe(g.proyecto);
            const plegado = grupoPlegado(g.proyecto);
            const Flecha = plegado ? ChevronRight : ChevronDown;
            return (
              <li key={g.proyecto} className="lp-grupo" data-grupo={g.proyecto} style={{ "--h": tonoRiel(g.proyecto) } as CSSProperties}>
                <h4 className="lp-grupo-h">
                  <button type="button" className="lp-grupo-cab" aria-expanded={!plegado} onClick={() => alPlegarGrupo(g.proyecto)}>
                    <MarcaProyecto proyecto={g.proyecto} nombre={nombre} />
                    <span className="lp-grupo-nom">
                      {nombre} <span className="lp-n">{totalPlanas(g.entradas)}</span>
                    </span>
                    <Flecha className="lp-grupo-flecha" size={14} strokeWidth={2} aria-hidden="true" />
                  </button>
                </h4>
                {plegado ? null : <ul className="lp-lista">{g.entradas.map(fila)}</ul>}
              </li>
            );
          })}
        </ul>
      ) : (
        <ul className="lp-lista">{entradas.map(fila)}</ul>
      )}
    </section>
  );
});

function Renglon({ titulo, nuevo, estado, marca, nombre, proyecto, cuando, maquina, modelo }: { titulo: string; nuevo?: boolean; estado: ReactNode; /** La marca del modelo, debajo. */ modelo?: ReactNode; /** Dónde corre (`undefined`: acá). */ maquina: string | undefined; /** Un ícono al lado del nombre (se maneja desde el celular). */ marca?: ReactNode; nombre: string; proyecto: string; cuando: ReturnType<typeof pintorEdad> }) {
  const varias = useVariasMaquinas();
  return (
    <>
      <MarcaProyecto proyecto={proyecto} nombre={nombre} />
      <span className="lp-proy-n">{nombre}</span>
      <span className="lp-nom" data-titulo="" data-nuevo={nuevo ? "" : undefined}>{titulo}{marca ? <> {marca}</> : null}</span>
      <Reloj pintor={cuando} className="lp-cuando" />
      {varias ? (
        <span className="lp-pie">
          {estado}
          {modelo}
          <EtiquetaMaquina maquina={maquina} />
        </span>
      ) : (
        <>
          {estado}
          {modelo}
        </>
      )}
    </>
  );
}

/** El de un líder. Sin proceso (`caido`), la palabra de por qué; quieto, nada. */
const RenglonLider = memo(function RenglonLider({ l, proyecto, nombre, elegido, alAbrir, acciones }: { l: Lider; proyecto: string; nombre: string; elegido: boolean; alAbrir: (id: string) => void; acciones: ReactNode }) {
  useIdioma();
  const cuando = useMemo(() => pintorEdad(l.actividad), [l.actividad]);
  const titulo = l.nombre || tr("lider.sesionJefe");
  const palabra = l.caido ? tr(l.caido === "murio" ? "estado.fallo" : "lider.cerrado") : null;
  const esf = esfuerzoDe(l.modelo, l.effort);
  const tip = [titulo, tr("ficha.proyecto", { v: nombre }), l.modelo ? tr("ficha.modelo", { v: `${l.modelo}${esf ? ` · ${esf.nivel}` : ""}` }) : null, l.remota ? tr("lider.celular") : null].filter(Boolean).join("\n");
  return (
    <div className={elegido ? "lp-chat isla-elegida" : "lp-chat"}>
      <button type="button" className="lp-abrir" data-lider={l.id} data-caido={l.caido} data-tip={tip} aria-current={elegido ? "true" : undefined} onClick={() => alAbrir(l.id)}>
        <Renglon titulo={titulo} proyecto={proyecto} maquina={l.maquina} estado={palabra ? <span className="lp-est" data-tipo={l.caido === "murio" ? "fallo" : undefined}>{palabra}</span> : null} marca={l.remota ? <span className="celular" role="img" aria-label={tr("lider.celular")}><IcCelular size={14} strokeWidth={1.8} aria-hidden /></span> : null} nombre={nombre} cuando={cuando} />
      </button>
      {acciones}
    </div>
  );
});

/** El de un chat sin líder: el botón de un worker (`wbtn`). Lo que pide algo, falló o espera lo dice con su palabra. */
const RenglonSuelto = memo(function RenglonSuelto({ it, nombre, elegido, cursor, nuevo, resueltos, alAbrir, acciones }: { it: Item; nombre: string; elegido: boolean; cursor: boolean; nuevo: boolean; resueltos: ReadonlySet<string>; alAbrir: (id: string) => void; acciones: ReactNode }) {
  useIdioma();
  const h = it.h;
  const cuando = useMemo(() => pintorEdad(fin(h)), [h]);
  const t = tipoDe(h, it.estado);
  const at = atencionItem(it, resueltos);
  const palabra = at === "fallo" ? tr("fila.chipFallo") : at === "decision" ? tr("barra.chipDecidir") : t ? (t.tipo === "term" ? (h.commits > 0 ? tr("riel.res.integrar") : null) : t.tipo === "trab" ? null : textoEstado(h, it.estado)) : (cierreDe(it.estado) ?? null);
  const titulo = h.titulo || tareaDe(h);
  const tip = [globoWorker(h, it.estado), tr("ficha.proyecto", { v: nombre })].join("\n");
  const marca = at ?? (t && (t.tipo === "fallo" || t.tipo === "trabado" || t.tipo === "nec" || t.tipo === "falta") ? t.tipo : undefined);
  return (
    <div className="lp-chat">
      <button
        type="button"
        className="lp-abrir wbtn"
        {...adelanto(h.id)}
        data-cursor={cursor ? "" : undefined}
        data-activa={elegido ? "" : undefined}
        aria-current={elegido ? "true" : undefined}
        data-tip={tip}
        onClick={() => alAbrir(h.id)}
      >
        <Renglon titulo={titulo} proyecto={h.proyecto} maquina={h.maquina} nuevo={nuevo} estado={palabra ? <span className="lp-est" data-tipo={marca}>{palabra}</span> : null} nombre={nombre} cuando={cuando} modelo={<MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} />} />
      </button>
      {acciones}
    </div>
  );
});
