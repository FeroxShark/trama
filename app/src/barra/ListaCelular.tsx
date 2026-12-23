// La lista de chats del celular (sólo con `useAngosto`): «Trama», buscar, chat nuevo y «⋯» arriba; los chats en cuatro grupos (Te espera,
// Trabajando, Terminó, Quietos) y la píldora abajo. En qué grupo va cada uno lo decide `pildora-celular-logica.ts`; acá sólo se dibuja.
// Las filas conservan `data-lider`, `data-fila` y `data-titulo`: el menú de mantener apretado, renombrar y las guías son los de siempre.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as RatonReact, type ReactNode, type RefObject } from "react";
import { Check, Ellipsis, Hand, Plus, Search, TriangleAlert, X } from "lucide-react";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { Girando } from "../ui/Girando";
import { IcCelular } from "../ui/iconos";
import { Workers } from "./Calientes";
import { conservarLugares, firmaCelular, GRUPOS_CELULAR, maquinaDeChat, pintorCelular, textoQue, totalCelular, type ChatCelular, type GruposCelular } from "./pildora-celular-logica";
import { EtiquetaMaquina, useVariasMaquinas } from "./Maquina";
import { Reloj } from "./piezas";

type Props = {
  /** Lo que se ve, con los filtros y la búsqueda. */
  grupos: GruposCelular;
  nombreDe: (proyecto: string) => string;
  /** Lo abierto (`lider:<id>` o el id de un worker). */
  activa: string | null;
  abrirLider: (id: string) => void;
  abrirWorker: (id: string) => void;
  /** Los datos ya llegaron. */
  lista: boolean;
  error: string | null;
  /** Sin conexión no se sabe si algo sigue corriendo: el aro se queda quieto. */
  enVivo: boolean;
  busqueda: string;
  alBuscar: (texto: string) => void;
  campo: RefObject<HTMLInputElement | null>;
  /** Qué se está filtrando, en palabras; `null`: nada. */
  filtro: string | null;
  alQuitarFiltro: () => void;
  /** Un menú abierto o algo a medio hacer: nada cambia de lugar. */
  quieta: boolean;
  conWorkers: boolean;
  plegados: ReadonlySet<string>;
  alPlegar: (sid: string) => void;
  /** Lo del final: los archivados, los cerrados y las conversaciones de Claude Code. */
  extra: ReactNode;
  refRueda: (el: HTMLDivElement | null) => void;
  alMenu: (e: RatonReact) => void;
  alNuevo: () => void;
  masAbierto: boolean;
  /** La marca sobre el «⋯»: hay avisos. Y cuántos esperan en el tablero. */
  avisos: boolean;
  tablero: number;
  alMas: () => void;
  /** La píldora y la hoja del «⋯». */
  children: ReactNode;
};

/** Después de que un chat cambió de lugar, el toque que cae enseguida iba para otro: no abre nada. */
const RECIEN_MOVIDO_MS = 350;
/** Con el dedo levantado la lista todavía se desliza: los lugares esperan un poco más. */
const SUELTA_MS = 350;

export function ListaCelular(p: Props) {
  useIdioma();
  const { busqueda, campo } = p;
  const [buscando, setBuscando] = useState(busqueda !== "");
  const [dedo, setDedo] = useState(false);
  const suelta = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (suelta.current && clearTimeout(suelta.current)), []);
  useEffect(() => {
    if (buscando) campo.current?.focus({ preventScroll: true });
  }, [buscando]);

  // Con el dedo en la lista nada cambia de lugar; lo que dice cada fila sí. Buscar o filtrar es pedir otra lista: ahí no se conserva nada.
  const corte = `${busqueda}|${p.filtro ?? ""}`;
  const antes = useRef<{ corte: string; g: GruposCelular }>({ corte, g: p.grupos });
  const g = (dedo || p.quieta) && antes.current.corte === corte ? conservarLugares(antes.current.g, p.grupos) : p.grupos;
  const firma = firmaCelular(g);
  const movido = useRef({ firma, corte, cuando: -Infinity });
  useLayoutEffect(() => {
    antes.current = { corte, g };
    if (movido.current.firma === firma) return;
    movido.current = { firma, corte, cuando: movido.current.corte === corte && movido.current.firma !== "" ? performance.now() : -Infinity };
  });
  const apoyo = useRef(0);
  const tapar = (e: RatonReact) => {
    if (!e.detail || apoyo.current - movido.current.cuando > RECIEN_MOVIDO_MS) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const total = totalCelular(g);

  return (
    <div className="lc">
      <div
        ref={p.refRueda}
        className="lc-rueda"
        onContextMenu={p.alMenu}
        onPointerDownCapture={() => (apoyo.current = performance.now())}
        onTouchStart={() => {
          if (suelta.current) clearTimeout(suelta.current);
          setDedo(true);
        }}
        onTouchEnd={() => (suelta.current = setTimeout(() => setDedo(false), SUELTA_MS))}
        onTouchCancel={() => (suelta.current = setTimeout(() => setDedo(false), SUELTA_MS))}
      >
        {buscando ? (
          <label className="lc-busca">
            <Search size={18} strokeWidth={2} aria-hidden="true" />
            <input ref={campo} type="search" enterKeyHint="search" value={busqueda} placeholder={t("lc.buscar")} aria-label={t("lc.buscar")} spellCheck={false} onChange={(e) => p.alBuscar(e.target.value)} />
          </label>
        ) : null}
        {p.filtro ? (
          <button type="button" className="lc-filtro" aria-label={`${p.filtro}. ${t("lc.quitarFiltro")}`} onClick={p.alQuitarFiltro}>
            <span>{p.filtro}</span>
            <X size={16} strokeWidth={2.2} aria-hidden="true" />
          </button>
        ) : null}
        {p.error ? (
          <p className="lc-error" role="alert">
            {p.error}
          </p>
        ) : null}
        {!p.lista ? (
          p.error ? null : <p className="lc-leyendo">{t("barra.leyendo")}</p>
        ) : (
          <div onClickCapture={tapar}>
            {GRUPOS_CELULAR.map((k) =>
              g[k].length ? (
                <section key={k} className="lc-grupo" data-grupo={k}>
                  <h2>{t(`lc.grupo.${k}`)}</h2>
                  <ul>
                    {g[k].map((c) => (
                      <li key={c.clave} data-fila={c.lider ? undefined : c.item?.h.id}>
                        <Fila c={c} proyecto={p.nombreDe(c.proyecto)} abierta={p.activa !== null && (p.activa === (c.lider ? `lider:${c.lider.id}` : c.item?.h.id) || (!p.conWorkers && c.workers.some((w) => w.h.id === p.activa)))} enVivo={p.enVivo} alLider={p.abrirLider} alWorker={p.abrirWorker} />
                        {p.conWorkers && c.lider && c.workers.length ? (
                          <Workers titulo={c.titulo || t("lider.sesionJefe")} workers={c.workers} plegada={p.plegados.has(c.lider.id)} alPlegar={() => p.alPlegar(c.lider!.id)} workerAbierto={p.activa} cursor={null} alAbrirWorker={p.abrirWorker} />
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null,
            )}
          </div>
        )}
        {p.lista && !total && !p.error ? (
          busqueda.trim() || p.filtro ? (
            p.extra ? null : (
              <div className="lc-nadie">
                <h2>{t("lc.sinHallar")}</h2>
                <p>{t("lc.sinHallarQue")}</p>
              </div>
            )
          ) : (
            <div className="lc-nadie">
              <h2>{t("lc.vacio")}</h2>
              <p>{t("lc.vacioQue")}</p>
              <button type="button" className="lc-b" data-prim="" onClick={p.alNuevo}>
                {t("lc.vacioBoton")}
              </button>
            </div>
          )
        ) : null}
        {p.lista ? p.extra : null}
      </div>
      <header className="lc-cab">
        <h1>Trama</h1>
        <button
          type="button"
          className="lc-ib"
          aria-label={t(buscando ? "lc.buscarCerrar" : "lc.buscarAbrir")}
          aria-expanded={buscando}
          onClick={() => {
            if (buscando) p.alBuscar("");
            setBuscando(!buscando);
          }}
        >
          {buscando ? <X size={22} strokeWidth={2} aria-hidden="true" /> : <Search size={22} strokeWidth={2} aria-hidden="true" />}
        </button>
        <button type="button" className="lc-ib" data-guia="nueva" aria-label={t("lc.nuevo")} onClick={p.alNuevo}>
          <Plus size={22} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="lc-ib"
          data-guia="pie"
          aria-haspopup="dialog"
          aria-expanded={p.masAbierto}
          aria-label={[p.avisos ? t("lc.masAvisos") : null, p.tablero ? t("lc.masTablero", { n: p.tablero }) : null].filter(Boolean).join(". ") || t("lc.mas")}
          onClick={p.alMas}
        >
          <Ellipsis size={22} strokeWidth={2} aria-hidden="true" />
          {p.avisos ? <i className="lc-punto" aria-hidden="true" /> : null}
        </button>
      </header>
      {p.children}
    </div>
  );
}

/** Un chat: su marca, el nombre entero, desde cuándo y qué está pasando. */
const Fila = memo(function Fila({ c, proyecto, abierta, enVivo, alLider, alWorker }: { c: ChatCelular; proyecto: string; abierta: boolean; enVivo: boolean; alLider: (id: string) => void; alWorker: (id: string) => void }) {
  useIdioma();
  const pintor = useMemo(() => pintorCelular(c.desde), [c.desde]);
  const varias = useVariasMaquinas();
  const titulo = c.titulo || t("lider.sesionJefe");
  const que = (
    <span className="lc-que" data-mal={c.mal || undefined}>
      {textoQue(c, proyecto)}
    </span>
  );
  return (
    <button
      type="button"
      className={c.lider ? "lc-abrir" : "lc-abrir wbtn"}
      data-lider={c.lider?.id}
      data-grupo={c.grupo}
      aria-current={abierta ? "true" : undefined}
      onClick={() => (c.lider ? alLider(c.lider.id) : c.item && alWorker(c.item.h.id))}
    >
      <Marca c={c} enVivo={enVivo} />
      <span className="lc-tit" data-titulo="">
        {titulo}
        {c.lider?.remota ? (
          <>
            {" "}
            <span className="celular" role="img" aria-label={t("lider.celular")}>
              <IcCelular size={16} strokeWidth={1.8} aria-hidden />
            </span>
          </>
        ) : null}
      </span>
      <Reloj className="lc-cuando" pintor={pintor} />
      {varias ? (
        <span className="lc-segundo">
          {que}
          <EtiquetaMaquina maquina={maquinaDeChat(c)} size={15} />
        </span>
      ) : (
        que
      )}
      {c.que.que === "proyecto" ? null : <span className="lc-sr">{proyecto}</span>}
    </button>
  );
});

function Marca({ c, enVivo }: { c: ChatCelular; enVivo: boolean }) {
  if (c.grupo === "corre") return <span className="lc-marca" data-m="corre"><Girando size={20} strokeWidth={2.4} activo={enVivo} /></span>;
  if (c.mal) return <span className="lc-marca" data-m="mal"><TriangleAlert strokeWidth={2.4} aria-hidden="true" /></span>;
  if (c.grupo === "espera") return <span className="lc-marca" data-m="espera"><Hand strokeWidth={2.4} aria-hidden="true" /></span>;
  if (c.grupo === "termino") return <span className="lc-marca" data-m="termino"><Check strokeWidth={2.6} aria-hidden="true" /></span>;
  return <span className="lc-marca" data-m="quieto" aria-hidden="true" />;
}
