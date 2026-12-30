// El panel acoplable «Tablero» (a la derecha del chat, como Cupo y Contexto): los items del tablero del PROYECTO del chat abierto.
// Primero lo que te pregunta alguien (con sus fotos; se contesta con un toque, con la sugerida marcada, o escribiendo otra cosa, y unos
// segundos se puede deshacer), después las esperas
// (pruebas con su comando a la vista y copiable) y los pendientes; cada uno se cierra desde acá. La lógica (qué es de la
// carpeta, el orden, el contador) vive en `panel-tablero-logica.ts`; la lectura viva, en `datos/tablero-vivo.ts`.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Send, Undo2, X } from "lucide-react";
import { fuenteTablero } from "../datos/fuenteTablero";
import { useNombreProyecto } from "../datos/proyectos";
import { numero, type Item, type ItemId, type Tablero } from "../datos/tablero";
import { FotoDePregunta, FotosElegibles, OpcionConFoto, useGrupoConFotos } from "../hilo/FotosPregunta";
import { rotuloDeOpcion, seMarca } from "../hilo/preguntas-logica";
import "../hilo/tarjeta-pregunta.css";
import { esTactil } from "../angosto";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { avanceRenglones, contestadoComo, gruposDelProyecto, opcionesDe, TODOS } from "./panel-tablero-logica";
import "./panel-tablero.css";
import { Tooltip } from "../ui/apoyo";

const COPIADO_MS = 1400;
/** Cuánto queda a la vista el «Deshacer» de lo último que se contestó. */
export const DESHACER_MS = 8000;

/** Lo último que se contestó, mientras se puede deshacer. */
type Contestada = { i: Item; texto: string };

type Props = {
  /** El slug de la carpeta del chat abierto; `null` o la general: los items sin proyecto; `TODOS`: sin filtrar. */
  carpeta: string | null;
  /** nombre del registry → slug (lo que el tablero escribe en `proyecto`). */
  slugs: Record<string, string>;
  datos: Tablero | null;
  /** Por qué no se pudo refrescar (se sigue viendo lo último que se leyó). */
  error: string | null;
  /** Después de contestar o cerrar, para ver el tablero ya cambiado. */
  alCambiar: () => void;
};

export function PanelTablero({ carpeta, slugs, datos, error, alCambiar }: Props) {
  useIdioma();
  const nom = useNombreProyecto();
  const [ocupados, setOcupados] = useState<ReadonlySet<ItemId>>(new Set());
  const [falla, setFalla] = useState<string | null>(null);

  const sinProyecto = !carpeta || carpeta === "general";
  const todos = carpeta === TODOS;
  // Sin filtrar, cada tarjeta dice de qué proyecto es.
  const de = (i: Item) => (todos && i.proyecto.trim() ? <p className="ptab-estado">{nom(i.proyecto.trim())}</p> : null);
  const g = useMemo(() => gruposDelProyecto(datos, carpeta, slugs), [datos, carpeta, slugs]);
  const hay = g.preguntas.length + g.esperas.length + g.pendientes.length > 0;

  const hacer = async (id: ItemId, accion: () => Promise<void>) => {
    if (ocupados.has(id)) return;
    setOcupados((s) => new Set(s).add(id));
    setFalla(null);
    try {
      await accion();
      alCambiar();
      return true;
    } catch (e) {
      setFalla(t("ptab.error.accion", { motivo: (e as Error).message }));
      return false;
    } finally {
      setOcupados((s) => {
        const n = new Set(s);
        n.delete(id);
        return n;
      });
    }
  };

  const [ultima, setUltima] = useState<Contestada | null>(null);
  // Lo contestado no se ofrece de nuevo mientras el tablero todavía lo traiga sin respuesta (p. ej. si el refresco tarda o falla).
  const [idas, setIdas] = useState<ReadonlySet<ItemId>>(() => new Set());
  useEffect(() => {
    setIdas((s) => {
      if (!s.size) return s;
      const vivas = new Set(g.preguntas.map((i) => i.id));
      const quedan = [...s].filter((id) => vivas.has(id));
      return quedan.length === s.size ? s : new Set(quedan);
    });
  }, [g.preguntas]);
  // Lo escrito y sin mandar en cada pregunta: vive acá para que esté otra vez al deshacer.
  const [escrito, setEscrito] = useState<Readonly<Record<string, string>>>({});
  const reloj = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(reloj.current), []);
  const escribir = (id: ItemId, texto: string) => setEscrito((e) => ({ ...e, [String(id)]: texto }));
  const contarPlazo = () => {
    clearTimeout(reloj.current);
    reloj.current = setTimeout(() => setUltima(null), DESHACER_MS);
  };
  const contestar = async (i: Item, r: { opcion: string } | { texto: string }) => {
    if (!(await hacer(i.id, () => fuenteTablero.responder(i.id, { tipo: "pregunta", ...r })))) return;
    if (ultima && ultima.i.id !== i.id) escribir(ultima.i.id, "");
    setIdas((s) => new Set(s).add(i.id));
    setUltima({ i, texto: "texto" in r ? r.texto : (i.opciones.find((o) => o.id === r.opcion)?.texto ?? r.opcion) });
    contarPlazo();
  };
  const deshacer = async ({ i }: Contestada) => {
    clearTimeout(reloj.current);
    if (!(await hacer(i.id, () => fuenteTablero.responder(i.id, null)))) return contarPlazo();
    setIdas((s) => {
      const n = new Set(s);
      n.delete(i.id);
      return n;
    });
    // Si mientras tanto se contestó otra, su «Deshacer» se queda.
    setUltima((u) => (u?.i.id === i.id ? null : u));
  };
  const preguntas = idas.size ? g.preguntas.filter((i) => !idas.has(i.id)) : g.preguntas;
  const cerrar = (i: Item) => hacer(i.id, () => fuenteTablero.cerrar(i.id));

  return (
    <div className="panel-tablero">
      <Tooltip texto={sinProyecto || todos ? undefined : carpeta ?? undefined}>
        <p tabIndex={sinProyecto || todos ? undefined : 0} className="ptab-proy">
          {todos ? t("ptab.todos") : sinProyecto ? t("ptab.sinProyecto") : t("ptab.proyecto", { proyecto: nom(carpeta ?? "") })}
        </p>
      </Tooltip>

      {error ? (
        <p className="ptab-aviso" role="status">
          {t("ptab.errorLeer", { motivo: error })}
        </p>
      ) : null}
      {falla ? (
        <p className="ptab-aviso" role="alert">
          {falla}
        </p>
      ) : null}

      <div className="ptab-scroll">
        {!datos ? (
          <p className="ptab-vacio">{t("ptab.cargando")}</p>
        ) : !hay ? (
          <p className="ptab-vacio">{t(todos ? "ptab.vacioTodos" : sinProyecto ? "ptab.vacioGeneral" : "ptab.vacioProyecto")}</p>
        ) : (
          <>
            <Grupo titulo={t("ptab.preguntas")} items={preguntas}>
              {(i) => <Pregunta de={de(i)} i={i} ocupado={ocupados.has(i.id)} escrito={escrito[String(i.id)] ?? ""} alEscribir={escribir} alContestar={contestar} alCerrar={cerrar} />}
            </Grupo>
            <Grupo titulo={t("ptab.esperas")} items={g.esperas}>
              {(i) => <Espera de={de(i)} i={i} ocupado={ocupados.has(i.id)} alCerrar={cerrar} />}
            </Grupo>
            <Grupo titulo={t("ptab.pendientes")} items={g.pendientes}>
              {(i) => <Pendiente de={de(i)} i={i} ocupado={ocupados.has(i.id)} alCerrar={cerrar} />}
            </Grupo>
          </>
        )}
      </div>

      <div role="status">
        {ultima ? (
          <div className="ptab-hecha">
            <p className="ptab-hecha-txt">
              <span className="ptab-hecha-de">{titulo(ultima.i)}</span>
              <span className="ptab-hecha-r">{t("ptab.contestaste", { texto: ultima.texto })}</span>
            </p>
            <button type="button" className="ptab-deshacer" aria-label={t("ptab.deshacerDe", { titulo: titulo(ultima.i) })} disabled={ocupados.has(ultima.i.id)} onClick={() => void deshacer(ultima)}>
              <Undo2 size={15} strokeWidth={2} aria-hidden />
              {t("tbl.deshacer")}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Grupo({ titulo, items, children }: { titulo: string; items: Item[]; children: (i: Item) => React.ReactNode }) {
  if (!items.length) return null;
  return (
    <section className="ptab-grupo" aria-label={titulo}>
      <h3 className="ptab-grupo-tit">
        {titulo}
        <span className="ptab-grupo-cuenta">{items.length}</span>
      </h3>
      <ul className="ptab-lista">
        {items.map((i) => (
          <li key={String(i.id)} className="ptab-item">
            {children(i)}
          </li>
        ))}
      </ul>
    </section>
  );
}

const titulo = (i: Item): string => i.tituloSimple.trim() || i.titulo;

function BotonCerrar({ i, ocupado, alCerrar }: { i: Item; ocupado: boolean; alCerrar: (i: Item) => void }) {
  const etq = t("ptab.cerrarItem", { n: numero(i.id), titulo: titulo(i) });
  return (
    <button type="button" className="ptab-cerrar" aria-label={etq} data-tip={t("ptab.cerrar")} disabled={ocupado} onClick={() => alCerrar(i)}>
      <X size={13} strokeWidth={2} aria-hidden />
    </button>
  );
}

/** El título y, pegado abajo, de qué proyecto es: los dos al lado del botón de cerrar, que es más alto que un renglón. */
function Cabeza({ de, i, ocupado, alCerrar }: { de: React.ReactNode; i: Item; ocupado: boolean; alCerrar: (i: Item) => void }) {
  return (
    <div className="ptab-cab">
      <div className="ptab-cab-txt">
        <p className="ptab-tit">{titulo(i)}</p>
        {de}
      </div>
      <BotonCerrar i={i} ocupado={ocupado} alCerrar={alCerrar} />
    </div>
  );
}

type PropsPregunta = {
  de: React.ReactNode;
  i: Item;
  ocupado: boolean;
  /** Lo escrito en «O escribí otra cosa…», todavía sin mandar. */
  escrito: string;
  alEscribir: (id: ItemId, texto: string) => void;
  alContestar: (i: Item, r: { opcion: string } | { texto: string }) => void;
  alCerrar: (i: Item) => void;
};

function Pregunta({ de, i, ocupado, escrito, alEscribir, alContestar, alCerrar }: PropsPregunta) {
  const ops = opcionesDe(i);
  const fotos = useGrupoConFotos(ops);
  // Con fotos o con el dedo, tocar la opción sólo la marca: la manda el botón de abajo (como en la tarjeta del chat).
  const marca = seMarca(ops, esTactil());
  const [marcada, setMarcada] = useState<string | null>(null);
  const rotulos = ops.map((o, k) => rotuloDeOpcion(o.texto, o.id, k));
  const k = ops.findIndex((o) => o.id === marcada);
  const elegibles = marca && !ocupado ? ops.flatMap((o, n) => (o.foto ? [{ ruta: o.foto.ruta, nombre: `${rotulos[n].letra}, ${rotulos[n].corto}`, elegida: o.id === marcada, elegir: () => setMarcada(o.id) }] : [])) : [];
  const texto = escrito.trim();
  const ayuda = ops.length ? t("pd.otraPh") : t("pd.respondePh");
  const mandar = () => {
    if (texto && !ocupado) alContestar(i, { texto });
  };
  return (
    <article className="ptab-card" data-ocupado={ocupado ? "" : undefined}>
      <Cabeza de={de} i={i} ocupado={ocupado} alCerrar={alCerrar} />
      {i.contexto.trim() ? <p className="ptab-ctx">{i.contexto.trim()}</p> : null}
      <FotoDePregunta foto={i.foto} />
      {ops.length ? (
        <FotosElegibles opciones={elegibles}>
          <div className={fotos.hay ? "fp-grupo" : undefined}>
            <div className="ptab-ops" {...fotos.atributos} role="group" aria-label={titulo(i)}>
              {ops.map((o, n) => (
                <OpcionConFoto key={o.id} grupo={fotos} foto={o.foto} nombre={o.texto} elige>
                  <button
                    type="button"
                    className="ptab-op"
                    data-sugerida={o.sugerida ? "" : undefined}
                    aria-pressed={marca ? o.id === marcada : undefined}
                    aria-label={marca ? undefined : t(o.sugerida ? "ptab.contestarSugerida" : "ptab.contestar", { n: numero(i.id), opcion: o.texto })}
                    disabled={ocupado}
                    onClick={() => (marca ? setMarcada((m) => (m === o.id ? null : o.id)) : alContestar(i, { opcion: o.id }))}
                  >
                    {marca ? <span className="tp-letra">{rotulos[n].letra}</span> : null}
                    <span>{marca ? rotulos[n].nombre : o.texto}</span>
                    {o.sugerida ? <span className="ptab-sug">{t("ptab.sugerida")}</span> : null}
                    {marca && o.id === marcada ? (
                      <span className="tp-elegida">
                        <Check size={14} strokeWidth={2.6} aria-hidden />
                        {t("pregunta.laElegida")}
                      </span>
                    ) : null}
                  </button>
                </OpcionConFoto>
              ))}
            </div>
          </div>
        </FotosElegibles>
      ) : null}
      {marca ? (
        <button type="button" className="ptab-enviar" disabled={ocupado || k < 0} onClick={() => k >= 0 && alContestar(i, { opcion: ops[k].id })}>
          <Send size={16} strokeWidth={2} aria-hidden />
          <span>{k < 0 ? t("pregunta.marcaUna") : t("pregunta.enviarEsto", { que: `${rotulos[k].letra}, ${rotulos[k].corto}` })}</span>
        </button>
      ) : null}
      <form
        className="ptab-otra"
        onSubmit={(e) => {
          e.preventDefault();
          mandar();
        }}
      >
        <textarea
          rows={1}
          value={escrito}
          placeholder={ayuda}
          aria-label={`${ayuda} ${titulo(i)}`}
          disabled={ocupado}
          onChange={(e) => alEscribir(i.id, e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.nativeEvent.isComposing) return;
            e.preventDefault();
            mandar();
          }}
        />
        <button type="submit" className="ptab-mandar" aria-label={t("ptab.mandarEscrito", { n: numero(i.id) })} data-tip={t("ptab.mandarEscrito", { n: numero(i.id) })} disabled={ocupado || !texto}>
          <Send size={16} strokeWidth={2} aria-hidden />
        </button>
      </form>
    </article>
  );
}

function Espera({ de, i, ocupado, alCerrar }: { de: React.ReactNode; i: Item; ocupado: boolean; alCerrar: (i: Item) => void }) {
  const avance = avanceRenglones(i);
  const contestada = contestadoComo(i);
  const estado = i.columna === "espera-externo" ? t("ptab.espera.externo") : i.respuesta ? t("ptab.espera.contestada") : t("ptab.espera.prueba");
  return (
    <article className="ptab-card" data-ocupado={ocupado ? "" : undefined}>
      <Cabeza de={de} i={i} ocupado={ocupado} alCerrar={alCerrar} />
      <p className="ptab-estado">{estado}</p>
      {contestada ? <p className="ptab-ctx">{t("ptab.contestaste", { texto: contestada })}</p> : null}
      {i.prueba.trim() && !avance ? <Comando texto={i.prueba.trim()} /> : null}
      {avance ? <p className="ptab-ctx">{t("ptab.avance", { hechos: avance.hechos, total: avance.total })}</p> : null}
    </article>
  );
}

function Pendiente({ de, i, ocupado, alCerrar }: { de: React.ReactNode; i: Item; ocupado: boolean; alCerrar: (i: Item) => void }) {
  return (
    <article className="ptab-card" data-ocupado={ocupado ? "" : undefined}>
      <Cabeza de={de} i={i} ocupado={ocupado} alCerrar={alCerrar} />
      <p className="ptab-estado">{t(`tablero.col.${i.columna}` as never)}</p>
      {i.prueba.trim() ? <Comando texto={i.prueba.trim()} /> : null}
    </article>
  );
}

/** Lo que hay que probar, a la vista y con su botón de copiar. */
function Comando({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  const etq = copiado ? t("tablero.copiado") : t("tablero.copiar");
  return (
    <div className="ptab-cmd">
      <span className="ptab-cmd-lbl">{t("ptab.paraProbar")}</span>
      <div className="ptab-cmd-fila">
        <code>{texto}</code>
        <button
          type="button"
          className="ptab-copiar"
          data-copiado={copiado ? "" : undefined}
          aria-label={etq}
          data-tip={etq}
          onClick={() => {
            void navigator.clipboard?.writeText(texto).then(() => {
              setCopiado(true);
              setTimeout(() => setCopiado(false), COPIADO_MS);
            });
          }}
        >
          {copiado ? <Check size={13} strokeWidth={2} aria-hidden /> : <Copy size={13} strokeWidth={2} aria-hidden />}
        </button>
      </div>
    </div>
  );
}
