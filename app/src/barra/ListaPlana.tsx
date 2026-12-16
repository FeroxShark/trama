// La isla «Anteriores N», debajo de «Calientes» cuando la bandeja de proyectos dice «Todos»: los chats que no están en Calientes, planos
// (sin cabeceras de proyecto), en el orden de «Recientes / A-Z». Cada chat es UN renglón: a la izquierda el título (con puntos suspensivos); a
// la derecha, en gris, el estado (sólo si no está quieto), el punto del proyecto con su nombre y hace cuánto. El modelo y el esfuerzo quedan en
// el globo del renglón. Entre un renglón y el siguiente, una línea fina; el elegido lleva `.isla-elegida`. Un líder con workers lleva debajo la
// misma línea plegable «N workers» de las islas de Calientes (plegada de fábrica). Clic, clic derecho, renombrar y flechas son los de siempre:
// el renglón de un líder lleva `data-lider`; el de un chat suelto, `data-fila` y el botón `wbtn` de un worker (`Barra` los busca por ahí).
// Elegido un proyecto en la bandeja, esta isla no se dibuja: se ve sólo ese proyecto con su cabecera (`Carpeta`). La lógica: `lista-plana-logica.ts`.
import { memo, useMemo, type CSSProperties, type ReactNode } from "react";
import { History } from "lucide-react";
import type { Lider } from "../datos/contrato";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { pintorEdad } from "../tiempo";
import { atencionItem, fin, type Item, type Rama } from "./arbol";
import { MarcaModelo } from "../ui/MarcaModelo";
import { Workers } from "./Calientes";
import { esfuerzoDe } from "./esfuerzo";
import { ficha } from "./ficha";
import { totalPlanas, type EntradaPlana } from "./lista-plana-logica";
import { tonoRiel } from "./logo-logica";
import { cierre as cierreDe, Reloj, tareaDe, textoEstado, tipoDe } from "./piezas";
import "./lista-plana.css";

type Props = {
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
  alAbrirLider: (id: string) => void;
  alAbrirWorker: (id: string) => void;
  /** Lo ya contestado o visto: no cuenta como «falló» ni «te necesita». */
  resueltos: ReadonlySet<string>;
  /** Trae novedad sin abrir: su título va en negrita. */
  nuevo: (it: Item) => boolean;
  /** Los botones que salen con el hover de un renglón (`it` es el chat suelto o el worker; sin él, el del líder): los arma `Barra`. */
  acciones: (e: EntradaPlana, it: Item | null) => ReactNode;
};

export const ListaPlana = memo(function ListaPlana({ entradas, nombreDe, elegida, workerAbierto, cursor, plegados, alPlegar, alAbrirLider, alAbrirWorker, resueltos, nuevo, acciones }: Props) {
  useIdioma();
  if (!entradas.length) return null;
  return (
    <section className="lista-plana isla" aria-label={tr("listaPlana.aria")}>
      <h3 className="lp-cab" data-tip={tr("listaPlana.tip")}>
        <History className="lp-ico" size={14} strokeWidth={2} aria-hidden="true" />
        <span className="lp-tit">{tr("listaPlana.titulo")}</span>
        <span className="lp-n">{totalPlanas(entradas)}</span>
      </h3>
      <ul className="lp-lista">
        {entradas.map((e) => {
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
            <li key={e.clave} className={sel ? "lp-fila isla-elegida" : "lp-fila"} data-proyecto={e.proyecto} style={estilo}>
              <RenglonLider l={l} nombre={nombre} elegido={sel} alAbrir={alAbrirLider} acciones={acciones(e, null)} />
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
        })}
      </ul>
    </section>
  );
});

/** El renglón: título a la izquierda y, a la derecha, el estado (si lo hay), el proyecto y hace cuánto. */
function Renglon({ titulo, nuevo, estado, nombre, cuando }: { titulo: string; nuevo?: boolean; estado: ReactNode; nombre: string; cuando: ReturnType<typeof pintorEdad> }) {
  return (
    <>
      <span className="lp-nom" data-titulo="" data-nuevo={nuevo ? "" : undefined}>
        {titulo}
      </span>
      <span className="lp-meta">
        {estado}
        <span className="lp-proy">
          <span className="lp-punto" aria-hidden="true" />
          <span className="lp-proy-n">{nombre}</span>
        </span>
        <Reloj pintor={cuando} className="lp-cuando" />
      </span>
    </>
  );
}

/** El de un líder. Sin proceso (`caido`), la palabra de por qué; quieto, nada. */
const RenglonLider = memo(function RenglonLider({ l, nombre, elegido, alAbrir, acciones }: { l: Lider; nombre: string; elegido: boolean; alAbrir: (id: string) => void; acciones: ReactNode }) {
  useIdioma();
  const cuando = useMemo(() => pintorEdad(l.actividad), [l.actividad]);
  const titulo = l.nombre || tr("lider.sesionJefe");
  const palabra = l.caido ? tr(l.caido === "murio" ? "estado.fallo" : "lider.cerrado") : null;
  const esf = esfuerzoDe(l.modelo, l.effort);
  const tip = [titulo, tr("ficha.proyecto", { v: nombre }), l.modelo ? tr("ficha.modelo", { v: `${l.modelo}${esf ? ` · ${esf.nivel}` : ""}` }) : null].filter(Boolean).join("\n");
  return (
    <div className="lp-chat">
      <button type="button" className="lp-abrir" data-lider={l.id} data-caido={l.caido} data-tip={tip} aria-current={elegido ? "true" : undefined} onClick={() => alAbrir(l.id)}>
        <Renglon titulo={titulo} estado={palabra ? <span className="lp-est" data-tipo={l.caido === "murio" ? "fallo" : undefined}>{palabra}</span> : null} nombre={nombre} cuando={cuando} />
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
  const tip = [titulo, h.tarea !== titulo ? h.tarea : null, palabra, ficha(h, MODO.maquina)].filter(Boolean).join("\n");
  const marca = at ?? (t && (t.tipo === "fallo" || t.tipo === "trabado" || t.tipo === "nec" || t.tipo === "falta") ? t.tipo : undefined);
  return (
    <div className="lp-chat">
      <button
        type="button"
        className="lp-abrir wbtn"
        data-cursor={cursor ? "" : undefined}
        data-activa={elegido ? "" : undefined}
        aria-current={elegido ? "true" : undefined}
        data-tip={tip}
        onClick={() => alAbrir(h.id)}
      >
        <Renglon titulo={titulo} nuevo={nuevo} estado={palabra ? <span className="lp-est" data-tipo={marca}>{palabra}</span> : null} nombre={nombre} cuando={cuando} />
        <MarcaModelo modelo={h.modelo} effort={h.effort} tam="compacto" tip={false} />
      </button>
      {acciones}
    </div>
  );
});
