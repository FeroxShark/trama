// Búsqueda rápida en la memoria (docs/diseno/memoria-buscable.md, pedazo 11): un modal con el buscador arriba, los filtros por fuente con su
// cantidad, la lista de aciertos y al pie el modo (Híbrido / Sólo palabras) y las máquinas que no contestaron. El foco queda en el buscador:
// ↑↓ marcan un acierto, Enter lo elige (`alElegir` y se cierra), Esc cierra. Los filtros trabajan sobre lo ya traído (hasta `LIMITE`), así
// cada cantidad coincide con lo que se ve al elegir el filtro. Lo que abre el modal (Ctrl+K y la lupa) lo pone la barra.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { BookText, Columns3, CornerDownLeft, Layers, MessagesSquare, Search, StickyNote, TriangleAlert, Type, Unplug, X } from "lucide-react";
import { buscarMemoria, type Resultado } from "../datos/fuente";
import type { AciertoMemoria, RespuestaBusqueda } from "../puente";
import type { FuenteMemoria } from "../../electron/memoria-almacen";
import { useFoco } from "../foco";
import { useSalida } from "../movimiento";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { pintorHace } from "../tiempo";
import "../hilo/seguir-dialogo.css";
import "./buscar-memoria.css";
import { Tooltip } from "../ui/apoyo";

/** Cuánto se espera desde la última tecla antes de buscar. */
const ESPERA_MS = 200;
/** El tope que acepta el motor (`memoria:buscar` acota a 1..25). */
const LIMITE = 25;

export type FiltroMemoria = "todas" | FuenteMemoria;

const FILTROS = [
  { id: "todas", clave: "memoria.fuente.todas", Icono: Layers },
  { id: "hilo", clave: "memoria.fuente.hilos", Icono: MessagesSquare },
  { id: "memoria", clave: "memoria.fuente.notas", Icono: StickyNote },
  { id: "tablero", clave: "memoria.fuente.tablero", Icono: Columns3 },
  { id: "doc", clave: "memoria.fuente.documentos", Icono: BookText },
] as const;

/** Cómo se encontró cada acierto, siempre en palabras (docs/diseno/memoria-buscable.md, sección 5). */
const ORIGEN = { hibrido: "memoria.origen.hibrido", palabras: "memoria.origen.palabras", semantico: "memoria.origen.semantico" } as const;

/** Lo que hay para mostrar. `consulta` es la que se contestó (no lo que se está tipeando). */
export type Busqueda = { consulta: string; cargando: boolean; respuesta: RespuestaBusqueda | null; error: string | null };
export const SIN_BUSCAR: Busqueda = { consulta: "", cargando: false, respuesta: null, error: null };

/**
 * La búsqueda mientras se tipea: espera `ESPERA_MS`, y sólo publica la respuesta del último pedido (una vieja que llega tarde se descarta).
 * Mientras llega la nueva quedan a la vista los aciertos anteriores.
 */
export function crearBusqueda(buscar: (consulta: string) => Promise<Resultado<RespuestaBusqueda>>, publicar: (b: Busqueda) => void, espera = ESPERA_MS) {
  let turno = 0;
  let reloj: ReturnType<typeof setTimeout> | undefined;
  let actual = SIN_BUSCAR;
  const poner = (b: Busqueda) => publicar((actual = b));
  const cortar = () => {
    turno++;
    clearTimeout(reloj);
  };
  const pedir = (texto: string) => {
    cortar();
    const consulta = texto.trim();
    if (!consulta) return poner(SIN_BUSCAR);
    const mio = turno;
    poner({ ...actual, cargando: true });
    reloj = setTimeout(async () => {
      const r = await buscar(consulta);
      if (mio !== turno) return;
      poner(r.ok ? { consulta, cargando: false, respuesta: r.datos, error: null } : { consulta, cargando: false, respuesta: null, error: r.error });
    }, espera);
  };
  return { pedir, cortar };
}

export function contarFuentes(resultados: readonly AciertoMemoria[]): Record<FiltroMemoria, number> {
  const n: Record<FiltroMemoria, number> = { todas: resultados.length, hilo: 0, memoria: 0, tablero: 0, doc: 0 };
  for (const r of resultados) if (r.fuente in n) n[r.fuente]++;
  return n;
}

export const filtrarFuente = (resultados: readonly AciertoMemoria[], filtro: FiltroMemoria) => (filtro === "todas" ? [...resultados] : resultados.filter((r) => r.fuente === filtro));

/** Qué va en el cuerpo del modal; `visibles` es cuántos aciertos deja el filtro. */
export function estadoDe(b: Busqueda, visibles: number): "inicial" | "cargando" | "error" | "apagada" | "vacio" | "resultados" {
  if (visibles > 0) return "resultados";
  if (b.cargando) return "cargando";
  if (b.error !== null) return "error";
  if (!b.respuesta) return "inicial";
  return b.respuesta.activa ? "vacio" : "apagada";
}

export type AccionTecla = { que: "marcar"; indice: number } | { que: "elegir"; indice: number } | { que: "cerrar" };

/** Qué hace una tecla con la fila `marcado` de `total`. `null`: no es nuestra (la sigue manejando el campo). */
export function teclaDe(tecla: string, marcado: number, total: number): AccionTecla | null {
  if (tecla === "Escape") return { que: "cerrar" };
  if (!total) return null;
  if (tecla === "ArrowDown") return { que: "marcar", indice: (marcado + 1) % total };
  if (tecla === "ArrowUp") return { que: "marcar", indice: (marcado - 1 + total) % total };
  return tecla === "Enter" ? { que: "elegir", indice: marcado } : null;
}

/** Las dos últimas partes de la ruta y la línea: alcanza para reconocer el archivo; entera va en el `title`. */
export const rutaCorta = (ruta: string, linea: number) => ruta.split(/[\\/]/).filter(Boolean).slice(-2).join("/") + (linea > 0 ? `:${linea}` : "");

type VistaProps = {
  id: string;
  texto: string;
  busqueda: Busqueda;
  filtro: FiltroMemoria;
  marcado: number;
  /** Ahora, en segundos (para el «hace»). */
  ahora: number;
  alTexto: (s: string) => void;
  alFiltro: (f: FiltroMemoria) => void;
  alMarcar: (i: number) => void;
  alElegir: (r: AciertoMemoria) => void;
  alTecla: (e: KeyboardEvent<HTMLInputElement>) => void;
  alCerrar: () => void;
};

/** El contenido del diálogo, sin estado: cada estado de la búsqueda se dibuja con sus props. */
export function VistaMemoria({ id, texto, busqueda, filtro, marcado, ahora, alTexto, alFiltro, alMarcar, alElegir, alTecla, alCerrar }: VistaProps) {
  const todos = busqueda.respuesta?.resultados ?? [];
  const cuentas = contarFuentes(todos);
  const visibles = filtrarFuente(todos, filtro);
  const estado = estadoDe(busqueda, visibles.length);
  const activa = busqueda.respuesta?.activa === true;
  const palabras = busqueda.respuesta?.modo === "palabras";
  const IconoModo = palabras ? Type : Layers;

  const aviso =
    estado === "inicial"
      ? t("memoria.vacioInicial")
      : estado === "cargando"
        ? t("memoria.cargando")
        : estado === "error"
          ? t("memoria.error", { motivo: busqueda.error ?? "" })
          : estado === "apagada"
            ? t("memoria.ajustes.estado.apagado")
            : t("memoria.vacio", { consulta: busqueda.consulta });

  return (
    <div className="seg bm" role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} tabIndex={-1}>
      <h3 id={`${id}-t`} className="bm-titulo">
        {t("memoria.titulo")}
      </h3>
      <div className="bm-cab">
        <label className="seg-buscar bm-buscar">
          <Search size={16} strokeWidth={2} aria-hidden="true" />
          <input
            type="text"
            role="combobox"
            aria-label={t("memoria.titulo")}
            aria-expanded={estado === "resultados"}
            aria-controls={`${id}-l`}
            aria-activedescendant={estado === "resultados" ? `${id}-o${marcado}` : undefined}
            aria-autocomplete="list"
            autoComplete="off"
            spellCheck={false}
            value={texto}
            placeholder={t("memoria.placeholder")}
            onChange={(e) => alTexto(e.target.value)}
            onKeyDown={alTecla}
          />
        </label>
        <button type="button" className="bm-x" aria-label={t("memoria.cerrar")} onClick={alCerrar}>
          <X size={16} strokeWidth={2} />
        </button>
      </div>
      <div className="bm-chips" role="radiogroup" aria-label={t("memoria.filtros")}>
        {FILTROS.map((f) => (
          <button key={f.id} type="button" role="radio" aria-checked={filtro === f.id} className="bm-chip" onClick={() => alFiltro(f.id)}>
            {t(f.clave, { n: cuentas[f.id] })}
          </button>
        ))}
      </div>
      <div className="bm-cuerpo">
        <ul id={`${id}-l`} className="bm-lista" role="listbox" aria-label={t("memoria.titulo")}>
          {visibles.map((r, i) => {
            const fuente = FILTROS.find((f) => f.id === r.fuente) ?? FILTROS[4];
            const elegido = i === marcado;
            return (
              <li
                key={`${r.maquina}|${r.fuente}|${r.clave}|${r.linea_inicio}|${i}`}
                id={`${id}-o${i}`}
                role="option"
                aria-selected={elegido}
                className="bm-op"
                onMouseDown={(e) => e.preventDefault()}
                onMouseMove={() => !elegido && alMarcar(i)}
                onClick={() => alElegir(r)}
              >
                <fuente.Icono className="bm-ico" size={16} strokeWidth={2} aria-hidden="true" />
                <span className="bm-txt">
                  <span className="bm-linea">
                    <span className="bm-nombre">{r.titulo || rutaCorta(r.ruta, 0)}</span>
                    {r.fecha > 0 ? <span className="bm-hace">{pintorHace(Math.floor(r.fecha / 1000))(ahora).texto}</span> : null}
                  </span>
                  <span className="bm-frag">{r.fragmento}</span>
                  <span className="bm-meta">
                    {/* El nombre de la fuente es el de su filtro, sin la cantidad. */}
                    <span>{t(fuente.clave, { n: 0 }).split(" · ")[0]}</span>
                    <span className="bm-origen">{t(ORIGEN[r.origen])}</span>
                    {r.proyecto ? <span>{r.proyecto}</span> : null}
                    <Tooltip texto={r.ruta} alPaso>
                      <span className="bm-ruta">
                        {rutaCorta(r.ruta, r.linea_inicio)}
                      </span>
                    </Tooltip>
                    {r.maquina ? <span>{r.maquina}</span> : null}
                  </span>
                </span>
                <CornerDownLeft className="bm-enter" size={14} strokeWidth={2} aria-hidden="true" />
              </li>
            );
          })}
        </ul>
        {estado !== "resultados" ? (
          <p className="bm-aviso" data-error={estado === "error" ? "" : undefined} role={estado === "error" ? "alert" : "status"}>
            {estado === "error" ? <TriangleAlert size={16} strokeWidth={2} aria-hidden="true" /> : null}
            <span>{aviso}</span>
          </p>
        ) : null}
      </div>
      <div className="bm-pie" role="status">
        {busqueda.respuesta?.sin_respuesta.map((m) => (
          <p key={m} className="bm-caida">
            <Unplug size={14} strokeWidth={2} aria-hidden="true" />
            {t("memoria.maquinaSinConexion", { maquina: m })}
          </p>
        ))}
        {activa ? (
          <p className="bm-modo" data-palabras={palabras ? "" : undefined}>
            <IconoModo size={14} strokeWidth={2} aria-hidden="true" />
            {t("memoria.modo", { modo: t(palabras ? "memoria.modo.palabras" : "memoria.modo.hibrido") })}
          </p>
        ) : null}
        {busqueda.cargando && estado === "resultados" ? <p className="bm-cargando">{t("memoria.cargando")}</p> : null}
      </div>
    </div>
  );
}

type Props = {
  abierto: boolean;
  alCerrar: () => void;
  /** El acierto elegido (abrir el archivo, ir al hilo o al ítem del tablero lo hace quien monta el modal). */
  alElegir: (resultado: AciertoMemoria) => void;
};

export function BuscarMemoria({ abierto, ...p }: Props) {
  // Se monta de cero en cada apertura: no queda la búsqueda anterior.
  return abierto ? <Dialogo {...p} /> : null;
}

function Dialogo({ alCerrar: alCerrarYa, alElegir }: Omit<Props, "abierto">) {
  const [alCerrar, saliendo] = useSalida(alCerrarYa);
  useIdioma();
  const id = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const [texto, setTexto] = useState("");
  const [busqueda, setBusqueda] = useState(SIN_BUSCAR);
  const [filtro, setFiltro] = useState<FiltroMemoria>("todas");
  const [marcado, setMarcado] = useState(0);
  const [motor] = useState(() =>
    crearBusqueda(
      (consulta) => buscarMemoria({ consulta, limite: LIMITE }),
      (b) => {
        setBusqueda(b);
        if (!b.cargando) setMarcado(0);
      },
    ),
  );
  useEffect(() => motor.cortar, [motor]);
  useFoco(raiz, { alCerrar, enfocar: "primero" });

  const visibles = filtrarFuente(busqueda.respuesta?.resultados ?? [], filtro);
  const actual = Math.min(marcado, Math.max(0, visibles.length - 1));

  const elegir = (r: AciertoMemoria) => {
    alElegir(r);
    alCerrar();
  };
  // Esc lo toma `useFoco` antes (desde cualquier control del diálogo); acá llegan las flechas y Enter.
  const tecla = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    const a = teclaDe(e.key, actual, visibles.length);
    if (!a) return;
    e.preventDefault();
    if (a.que === "cerrar") alCerrar();
    else if (a.que === "elegir") elegir(visibles[a.indice]!);
    else {
      setMarcado(a.indice);
      raiz.current?.querySelector(`[id="${id}-o${a.indice}"]`)?.scrollIntoView({ block: "nearest" });
    }
  };

  return createPortal(
    <div ref={raiz} className="seg-fondo bm-fondo" data-saliendo={saliendo ? "" : undefined} onMouseDown={(e) => e.target === e.currentTarget && alCerrar()}>
      <VistaMemoria
        id={id}
        texto={texto}
        busqueda={busqueda}
        filtro={filtro}
        marcado={actual}
        ahora={Math.floor(Date.now() / 1000)}
        alTexto={(s) => {
          setTexto(s);
          motor.pedir(s);
        }}
        alFiltro={(f) => {
          setFiltro(f);
          setMarcado(0);
        }}
        alMarcar={setMarcado}
        alElegir={elegir}
        alTecla={tecla}
        alCerrar={alCerrar}
      />
    </div>,
    document.body,
  );
}
