// La pestaña «Repasar» del Tablero: las ideas que nadie toca hace más de 30 días, para contestarlas de a toques. «Sí» la pasa a lo que
// sigue, «No» la tira y «Después» la esconde 30 días; las parecidas van juntas y se contestan de una vez. Nada se borra: Deshacer queda
// unos segundos al pie, y lo tirado se recupera desde su lista. Qué entra y qué se escribe: src/datos/tablero-repaso.ts.
// Cada fila que se contesta deja su lugar a la siguiente, sin animación: con el dedo o el mouse quietos se sigue tocando. Con teclado, las
// flechas mueven la fila marcada y S, N, D y Z contestan y deshacen.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowLeft, Check, Clock, Copy, ListChecks, Trash2, TriangleAlert, Undo2, X, type LucideIcon } from "lucide-react";
import { useNombreProyecto } from "../datos/proyectos";
import { repaso, useRepaso } from "../datos/repaso-vivo";
import { tono, type Item, type ItemId, type Tablero } from "../datos/tablero";
import { RESPUESTAS, agruparIdeas, antiguedad, ayudaDe, ideasTiradas, paraRepasar, type Contestada, type GrupoIdeas, type RespuestaRepaso } from "../datos/tablero-repaso";
import { ContextoPlegable } from "../hilo/ContextoPlegable";
import { t, type ClaveSola } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { Boton } from "../ui/componentes";
import "./repaso-vista.css";

/** Cuánto queda a la vista «Deshacer» (con el puntero o el foco encima, espera). */
const DESHACER_MS = 8000;
/** Un doble toque no contesta la que subió a ocupar el lugar. */
const REBOTE_MS = 250;

const ICONO: Record<RespuestaRepaso, LucideIcon> = { si: Check, no: X, despues: Clock };
const TEXTO: Record<RespuestaRepaso, ClaveSola> = { si: "rp.si", no: "rp.no", despues: "rp.despues" };
const QUE: Record<RespuestaRepaso, ClaveSola> = { si: "rp.siQue", no: "rp.noQue", despues: "rp.despuesQue" };
const HIZO = { si: ["rp.hizoSi", "rp.hizoSiN"], no: ["rp.hizoNo", "rp.hizoNoN"], despues: ["rp.hizoDespues", "rp.hizoDespuesN"] } as const;
const TECLAS: Record<string, RespuestaRepaso | "deshacer" | "sube" | "baja"> = { s: "si", y: "si", n: "no", d: "despues", l: "despues", z: "deshacer", arrowup: "sube", k: "sube", arrowdown: "baja", j: "baja" };

const tituloDe = (i: Item) => i.tituloSimple || i.titulo;

function hace(i: Item, ahora: number): string {
  const { unidad, n } = antiguedad(i.creado, ahora);
  if (unidad === "dias") return t(n === 1 ? "rp.haceDia" : "rp.haceDias", { n });
  if (unidad === "meses") return t("rp.haceMeses", { n });
  return t(n === 1 ? "rp.haceAnio" : "rp.haceAnios", { n });
}

/** Cuántas ideas quedan para repasar (el número de la pestaña). */
export function useQuedan(datos: Tablero | null): Item[] {
  const estado = useRepaso();
  return useMemo(() => (datos ? paraRepasar(datos, Date.now(), estado) : []), [datos, estado]);
}

export function Repasar({ datos, ideas }: { datos: Tablero; ideas: Item[] }) {
  useIdioma();
  const estado = useRepaso();
  const nombre = useNombreProyecto();
  const ahora = Date.now();
  const [sueltas, setSueltas] = useState<ReadonlySet<ItemId>>(new Set());
  const [enTiradas, setEnTiradas] = useState(MODO.variante === "tiradas");
  const grupos = useMemo(() => agruparIdeas(ideas, sueltas), [ideas, sueltas]);
  const tiradas = useMemo(() => ideasTiradas(datos, estado.devueltas), [datos, estado.devueltas]);
  useEffect(() => repaso.asentar(datos), [datos]);

  // La fila marcada: por su clave y, cuando se contestó, la que quedó en su lugar.
  const [marca, setMarca] = useState<{ clave: string | null; pos: number }>({ clave: null, pos: 0 });
  const hallada = marca.clave === null ? -1 : grupos.findIndex((g) => g.items.some((i) => String(i.id) === marca.clave));
  const activa = hallada >= 0 ? hallada : Math.min(marca.pos, grupos.length - 1);
  const lista = useRef<HTMLUListElement>(null);
  /** Cómo llevar el foco a la fila marcada después de pintar: con teclado se trae a la vista; con el puntero no se mueve nada. */
  const enfocar = useRef<"teclado" | "puntero" | null>(null);
  useLayoutEffect(() => {
    const como = enfocar.current;
    enfocar.current = null;
    if (!como) return;
    const fila = lista.current?.children[activa] as HTMLElement | undefined;
    fila?.focus({ preventScroll: true });
    if (como === "teclado") fila?.scrollIntoView({ block: "nearest" });
  });

  // Deshacer: se ve lo último que se contestó, un rato.
  const [aLaVista, setALaVista] = useState<number | null>(null);
  const [encima, setEncima] = useState(false);
  const ultima = estado.ultima && estado.ultima.n === aLaVista ? estado.ultima : null;
  useEffect(() => {
    if (aLaVista === null || encima) return;
    const reloj = setTimeout(() => setALaVista(null), DESHACER_MS);
    return () => clearTimeout(reloj);
  }, [aLaVista, encima]);

  const ultimoToque = useRef(-REBOTE_MS);
  const responder = (g: GrupoIdeas, n: number, r: RespuestaRepaso, como: "teclado" | "puntero") => {
    const ya = performance.now();
    if (como === "puntero" && ya - ultimoToque.current < REBOTE_MS) return;
    ultimoToque.current = ya;
    enfocar.current = como;
    setMarca({ clave: null, pos: n });
    void repaso.responder(g.items, r);
    setEncima(false);
    setALaVista(repaso.estado().ultima?.n ?? null);
  };
  const deshacer = (como: "teclado" | "puntero") => {
    const c = repaso.deshacer();
    if (!c) return;
    enfocar.current = "teclado";
    setEnTiradas(false);
    setMarca({ clave: String(c.items[0].id), pos: 0 });
    setEncima(false);
    setALaVista(como === "teclado" ? (repaso.estado().ultima?.n ?? null) : null);
  };

  // Para la captura (`HILOS_VARIANTE=deshacer`; con `HILOS_FALLA=tablero`, la que no se pudo guardar).
  useEffect(() => {
    if (MODO.captura === "tablero-nuevo-repasar" && MODO.variante === "deshacer") responder(grupos[0], 0, "no", "puntero");
  }, []);

  // Las teclas valen con el foco en el panel (o en ningún lado), nunca escribiendo ni con un diálogo abierto.
  const alTeclear = useRef<(e: KeyboardEvent) => void>(() => {});
  alTeclear.current = (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('[aria-modal="true"]')) return;
    const foco = document.activeElement;
    if (foco && foco !== document.body && !foco.contains(lista.current) && !foco.closest(".pd")) return;
    if (foco instanceof HTMLInputElement || foco instanceof HTMLTextAreaElement || foco instanceof HTMLSelectElement) return;
    const que = TECLAS[e.key.toLowerCase()];
    if (!que) return;
    if (que === "deshacer") {
      if (!estado.ultima) return;
      if (!e.repeat) deshacer("teclado");
    } else if (enTiradas || !grupos.length) return;
    else if (que === "sube" || que === "baja") {
      const n = Math.max(0, Math.min(grupos.length - 1, activa + (que === "baja" ? 1 : -1)));
      enfocar.current = "teclado";
      setMarca({ clave: grupos[n].clave, pos: n });
    } else if (!e.repeat) responder(grupos[activa], activa, que, "teclado");
    e.preventDefault();
    e.stopPropagation();
  };
  // En captura: las flechas y J / K son también de la barra (src/atajos.ts), que las escucha en `window`.
  useEffect(() => {
    const f = (e: KeyboardEvent) => alTeclear.current(e);
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, []);

  return (
    <section className="rp" aria-label={t("rp.tab")}>
      <header className="rp-cab">
        <div className="rp-cab-t">
          {/* Sin nada para repasar lo dice el estado vacío, no un «Quedan 0». */}
          {enTiradas || ideas.length ? (
            <>
              <h2 className="rp-h">{enTiradas ? t("rp.tiradasT") : t(ideas.length === 1 ? "rp.queda1" : "rp.quedanN", { n: ideas.length })}</h2>
              <p className="rp-sub">{t(enTiradas ? "rp.tiradasQue" : "rp.que")}</p>
            </>
          ) : null}
        </div>
        {enTiradas ? (
          <Boton className="rp-cambia" onClick={() => setEnTiradas(false)}>
            <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
            {t("rp.volver")}
          </Boton>
        ) : tiradas.length ? (
          <Boton className="rp-cambia" onClick={() => setEnTiradas(true)}>
            <Trash2 size={14} strokeWidth={2} aria-hidden="true" />
            {t("rp.tiradas", { n: tiradas.length })}
          </Boton>
        ) : null}
      </header>

      {enTiradas ? (
        tiradas.length ? (
          <ul className="rp-lista" aria-label={t("rp.tiradasT")}>
            {tiradas.map((i) => (
              <li key={String(i.id)} className="rp-fila rp-tirada">
                <div className="rp-txt">
                  <p className="rp-t">{tituloDe(i)}</p>
                  <Meta i={i} nombre={nombre} ahora={ahora} />
                </div>
                <Boton className="rp-b" aria-label={t("rp.deshacerDe", { titulo: tituloDe(i) })} onClick={() => void repaso.recuperar(i)}>
                  <Undo2 size={15} strokeWidth={2} aria-hidden="true" />
                  {t("rp.deshacer")}
                </Boton>
              </li>
            ))}
          </ul>
        ) : (
          <Nada titulo={t("rp.sinTiradas")} texto={t("rp.sinTiradasQue")} />
        )
      ) : grupos.length ? (
        <ul className="rp-lista" ref={lista} aria-label={t("rp.tab")}>
          {grupos.map((g, n) => (
            <Fila
              key={g.clave}
              g={g}
              activa={n === activa}
              nombre={nombre}
              ahora={ahora}
              alResponder={(r) => responder(g, n, r, "puntero")}
              alSeparar={() => setSueltas((s) => new Set([...s, ...g.items.map((i) => i.id)]))}
              alMarcar={() => setMarca({ clave: g.clave, pos: n })}
            />
          ))}
        </ul>
      ) : (
        <Nada titulo={t("rp.nada")} texto={t("rp.nadaQue")} />
      )}

      <footer className="rp-pie" data-aviso={ultima || estado.falla ? "" : undefined}>
        {estado.falla ? (
          <div className="rp-aviso" data-falla="" role="alert">
            <TriangleAlert size={15} strokeWidth={2} aria-hidden="true" />
            <span className="rp-aviso-t">{t("rp.falla", { motivo: estado.falla })}</span>
            <button type="button" className="rp-cerrar" aria-label={t("rp.ocultar")} data-tip={t("rp.ocultar")} onClick={() => repaso.olvidarFalla()}>
              <X size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        ) : ultima ? (
          <div className="rp-aviso" onPointerEnter={(e) => e.pointerType === "mouse" && setEncima(true)} onPointerLeave={() => setEncima(false)} onFocus={() => setEncima(true)} onBlur={() => setEncima(false)}>
            <Hizo c={ultima} />
            <button type="button" className="rp-deshacer" onClick={() => deshacer("puntero")}>
              <Undo2 size={15} strokeWidth={2.2} aria-hidden="true" />
              {t("rp.deshacer")}
            </button>
          </div>
        ) : grupos.length && !enTiradas ? (
          <p className="rp-teclas">
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> {t("rp.tMover")}
            </span>
            <span>
              <kbd>{t("rp.teclaSi")}</kbd> {t("rp.si")}
            </span>
            <span>
              <kbd>N</kbd> {t("rp.no")}
            </span>
            <span>
              <kbd>{t("rp.teclaDespues")}</kbd> {t("rp.despues")}
            </span>
            <span>
              <kbd>Z</kbd> {t("rp.deshacer")}
            </span>
          </p>
        ) : null}
        <span className="rp-dice" role="status">
          {ultima ? dijo(ultima) : ""}
        </span>
      </footer>
    </section>
  );
}

const dijo = (c: Contestada) => {
  const [una, varias] = HIZO[c.respuesta];
  return c.items.length === 1 ? t(una) : t(varias, { n: c.items.length });
};

/** Lo último que se contestó: qué pasó, con palabra e ícono, y de cuál. */
function Hizo({ c }: { c: Contestada }) {
  const Ico = ICONO[c.respuesta];
  return (
    <span className="rp-aviso-t">
      <Ico size={15} strokeWidth={2.2} aria-hidden="true" />
      <b>{dijo(c)}</b>
      <span className="rp-aviso-de">{tituloDe(c.items[0])}</span>
    </span>
  );
}

function Nada({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="pd-nada rp-nada" role="status">
      <ListChecks size={20} strokeWidth={1.6} aria-hidden="true" />
      <b>{titulo}</b>
      <span>{texto}</span>
    </div>
  );
}

function Meta({ i, nombre, ahora }: { i: Item; nombre: (p: string) => string; ahora: number }) {
  return (
    <p className="rp-meta">
      <span className="pd-punto" style={{ "--tono": tono(i.proyecto) } as CSSProperties} aria-hidden="true" />
      <span className="rp-proy">{i.proyecto ? nombre(i.proyecto) : t("pd.sinProyecto")}</span>
      <span className="rp-hace">{hace(i, ahora)}</span>
      {i.maquinaNombre ? <span className="rp-hace">{i.maquinaNombre}</span> : null}
    </p>
  );
}

function Fila({
  g,
  activa,
  nombre,
  ahora,
  alResponder,
  alSeparar,
  alMarcar,
}: {
  g: GrupoIdeas;
  activa: boolean;
  nombre: (p: string) => string;
  ahora: number;
  alResponder: (r: RespuestaRepaso) => void;
  alSeparar: () => void;
  alMarcar: () => void;
}) {
  const [i, ...otras] = g.items;
  const n = g.items.length;
  const ayuda = ayudaDe(i);
  const tab = activa ? 0 : -1;
  return (
    <li className="rp-fila" data-activa={activa ? "" : undefined} data-repaso-id={g.clave} tabIndex={tab} onFocus={(e) => e.target === e.currentTarget || activa || alMarcar()}>
      <div className="rp-txt">
        <p className="rp-t">{tituloDe(i)}</p>
        <Meta i={i} nombre={nombre} ahora={ahora} />
        {ayuda ? <ContextoPlegable clase="pd-ctx rp-ayuda" texto={ayuda} /> : null}
        {otras.length ? (
          <div className="rp-grupo">
            <p className="rp-grupo-t">
              <Copy size={13} strokeWidth={2} aria-hidden="true" />
              {t(otras.length === 1 ? "rp.parecida1" : "rp.parecidasN", { n: otras.length })}
            </p>
            <ul>
              {otras.map((x) => (
                <li key={String(x.id)}>{tituloDe(x)}</li>
              ))}
            </ul>
            <button type="button" className="rp-separar" tabIndex={tab} onClick={alSeparar}>
              {t("rp.separar")}
            </button>
          </div>
        ) : null}
      </div>
      <div className="rp-acc" role="group" aria-label={n === 1 ? tituloDe(i) : t("rp.grupoDe", { n, titulo: tituloDe(i) })}>
        {RESPUESTAS.map((r) => {
          const Ico = ICONO[r];
          return (
            <Boton key={r} className="rp-b" data-r={r} data-tip={t(QUE[r])} tabIndex={tab} onClick={() => alResponder(r)}>
              <Ico size={15} strokeWidth={2.2} aria-hidden="true" />
              {t(TEXTO[r])}
            </Boton>
          );
        })}
      </div>
    </li>
  );
}
