import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState, type ClipboardEvent, type DragEvent, type ReactNode } from "react";
import { cifrasDe, margenNumeros } from "../hilo/numeros-lista";
import { ArrowUp, Clock, FastForward, Mic, Paperclip, Pause, Square, TriangleAlert } from "lucide-react";
import type { Comando } from "../../electron/lider-arma.ts";
import { aWav, empezar, ErrorDictado, MINIMO_S, soporte, TOPE_S, type Grabacion } from "../hilo/dictado.ts";
import { bloques, trozos, type Bloque } from "../hilo/markdown.ts";
import { t } from "../i18n/index.ts";
import { ActividadEnVivo, CargandoModelo, PensamientoPrivado } from "./ActividadPrivada.tsx";
import { AdjuntosCaja, AdjuntosMensaje } from "./AdjuntosPrivado.tsx";
import {
  archivosDeDatos,
  esImagenPrivada,
  nombreDeArchivo,
  separarAdjuntosTexto,
  tieneArchivos,
  type AdjuntoPendiente,
} from "./adjuntos.ts";
import { Cola } from "./Cola.tsx";
import { colaVacia, moverCola, siguienteDeCola, type ItemCola } from "./cola-logica.ts";
import {
  ejecutaDirecto,
  menuEnPrivado,
  moverSeleccion,
  reemplazarComando,
  tabCompleta,
  type SugerenciaPrivada,
} from "./comandos.ts";
import { compactarPrivado, despacharPrivado, registrarCompactarDe, type SalidaEnvio } from "./envio.ts";
import { effortCercano } from "./esfuerzo.ts";
import { claveError, claveEtiqueta, unirDictado, type EstadoDictado } from "./dictado-vista.ts";
import { codigoErrorEnvio, metaChat } from "./arnes.ts";
import { ConsultaHecha, TarjetaConsulta, type BorradorConsulta } from "./ConsultaClaude.tsx";
import { Herramienta } from "./Herramienta.tsx";
import { aplicar, NOTA_COMPACTADO, reconstruir, sumarConsulta, terminada, vaciar, type LineaPrivada } from "./hilo.ts";
import { MenuBarra } from "./MenuBarra.tsx";
import { ASPECTO, MODO_DEFAULT, siguienteModo, type Modo } from "./modos.ts";
import { Pedido, type Eleccion } from "./Pedidos.tsx";
import type { ArnesPrivado, Consulta, EventoPrivado, MotivoFiltro, PedidoPrivado, PuentePrivado, Res, RespuestaConsulta, RespuestaPedido } from "./tipos.ts";
import { Tooltip } from "../ui/apoyo.tsx";

/** La nota que deja el registro en un historial apartado (electron/privado/registro.ts). */
const NOTA_HISTORIAL_APARTADO = "privado:historial-apartado";

const ERRORES = ["frase", "montaje", "red", "gocryptfs", "tiempo", "existe", "abierta", "ocupado",
  "cerrada", "nombre", "modelo", "gpu-ocupada", "arranque", "espera", "slots", "volcado", "lanzar", "falta", "falta-dsh", "modelo-caido"] as const;

export function errorPrivado(codigo: string) {
  const conocido = ERRORES.find((e) => e === codigo);
  return t(conocido ? `privado.error.${conocido}` : "privado.error.generico");
}

export async function intentar<T>(accion: () => Promise<Res<T>>): Promise<Res<T>> {
  try {
    return await accion();
  } catch {
    return { ok: false, error: "" };
  }
}

function enLinea(texto: string, vivo: boolean) {
  return trozos(texto, { vivo }).map((x, i) => {
    let nodo: ReactNode;
    switch (x.tipo) {
      case "b": nodo = <strong>{x.texto}</strong>; break;
      case "i": nodo = <em>{x.texto}</em>; break;
      case "s": nodo = <s>{x.texto}</s>; break;
      case "code": nodo = <code>{x.texto}</code>; break;
      // Los destinos quedan como texto. El chat no abre rutas ni carga contenido externo.
      case "link": nodo = x.url && x.url !== x.texto ? `${x.texto} (${x.url})` : x.texto; break;
      case "img": nodo = x.texto; break;
      default: nodo = x.texto;
    }
    return <Fragment key={i}>{nodo}</Fragment>;
  });
}

function pieza(b: Bloque, vivo: boolean): ReactNode {
  const linea = (s: string) => enLinea(s, vivo);
  const piezas = (bs: Bloque[]) => bs.map((x, i) => <Fragment key={i}>{pieza(x, vivo)}</Fragment>);
  switch (b.tipo) {
    case "p": return <p>{linea(b.texto)}</p>;
    case "h": {
      const Titulo = (["h2", "h3", "h4", "h5", "h6", "h6"] as const)[b.nivel - 1];
      return <Titulo>{linea(b.texto)}</Titulo>;
    }
    case "pre": return <pre tabIndex={0}><code>{b.texto}</code></pre>;
    case "term": return <pre tabIndex={0}>{b.lineas.map((r) => [r.prompt, r.texto].filter(Boolean).join(" ")).join("\n")}</pre>;
    case "cita": return <blockquote>{piezas(b.bloques)}</blockquote>;
    case "hr": return <hr />;
    case "ul":
    case "ol": {
      const Lista = b.tipo;
      return <Lista start={b.desde} {...margenNumeros(cifrasDe(b))}>{b.items.map((x, i) => <li key={i}>
        {x.hecho !== undefined && <input type="checkbox" checked={x.hecho} disabled aria-label={x.texto} />}
        {linea(x.texto)}{x.bloques && piezas(x.bloques)}{x.sub && pieza(x.sub, vivo)}
      </li>)}</Lista>;
    }
    case "tabla": {
      const alinear = (i: number) => ({ l: "left", c: "center", r: "right" } as const)[b.alinea[i] ?? "l"];
      return <div className="pv-tabla" tabIndex={0}><table>
        <thead><tr>{b.cabeza.map((x, i) => <th scope="col" key={i} style={{ textAlign: alinear(i) }}>{linea(x)}</th>)}</tr></thead>
        <tbody>{b.filas.map((f, i) => <tr key={i}>{f.map((x, j) => <td key={j} style={{ textAlign: alinear(j) }}>{linea(x)}</td>)}</tr>)}</tbody>
      </table></div>;
    }
  }
}

const Markdown = memo(function Markdown({ texto, vivo = false }: { texto: string; vivo?: boolean }) {
  return bloques(texto, { vivo }).map((b, i) => <Fragment key={i}>{pieza(b, vivo)}</Fragment>);
});

function Linea({ linea: l, vistas }: { linea: LineaPrivada; vistas: ReadonlyMap<string, string> }) {
  if (l.t === "consulta") return <ConsultaHecha consulta={l.consulta} formatear={(texto) => <Markdown texto={texto} />} />;
  if (l.t === "pensamiento") return <PensamientoPrivado texto={l.texto} />;
  if (l.t === "herramienta") return <Herramienta linea={l} />;
  if (l.t === "aviso") {
    const texto = l.texto === NOTA_HISTORIAL_APARTADO
      ? t("privado.apartado.historial")
      : l.texto === NOTA_COMPACTADO
        ? t("privado.compactado")
        : l.texto;
    return <p className="pv-aviso pv-con-icono" role="status">
      <TriangleAlert size={16} aria-hidden /> <span>{texto}</span>
    </p>;
  }
  if (l.t === "error") {
    return <p className="pv-error pv-con-icono" role="alert">
      <TriangleAlert size={16} aria-hidden /> <span>{t("privado.turnoError")} {errorPrivado(l.texto)}</span>
    </p>;
  }
  const propio = l.t === "yo";
  if (propio) {
    const { cuerpo, rutas } = separarAdjuntosTexto(l.texto);
    return <article className="pv-mensaje pv-propio" aria-label={t("privado.vos")}>
      {rutas.length > 0 && <AdjuntosMensaje rutas={rutas} vistas={vistas} />}
      {cuerpo && <Markdown texto={cuerpo} />}
    </article>;
  }
  return <article className="pv-mensaje" aria-label={t("privado.asistente")}>
    <Markdown texto={l.texto} />
  </article>;
}

type ChatProps = {
  puente: PuentePrivado;
  id: string;
  titulo: string;
  arnes: ArnesPrivado;
  modelo: string | null;
  /** Desde cuándo se está cargando el modelo local; `null` si no está cargando. */
  cargandoDesde?: number | null;
  /** El modo y el esfuerzo guardados en el chat; sin ellos, automático y el del modelo. */
  modo?: Modo;
  effort?: string;
  niveles?: readonly string[];
  effortModelo?: string;
  activo: boolean;
  enCurso: boolean;
  sigueAbierto: () => boolean;
  skills?: readonly Comando[];
  alRecibirSkills?: (lista: readonly Comando[]) => void;
  alLimpiar?: () => void;
  alRegistrarCompactar?: (fn: (() => void) | null) => void;
};

export function ChatPrivado({
  puente, id, titulo, arnes, modelo, cargandoDesde = null, modo: modoGuardado, effort: effortGuardado, niveles, effortModelo,
  activo, enCurso, sigueAbierto, skills, alRecibirSkills, alLimpiar, alRegistrarCompactar,
}: ChatProps) {
  const [hilo, setHilo] = useState(vaciar);
  const [pedidos, setPedidos] = useState<PedidoPrivado[]>([]);
  const [contestando, setContestando] = useState<string | null>(null);
  const [consulta, setConsulta] = useState<Consulta | null>(null);
  // Lo que la persona va editando de la consulta que espera: sólo en memoria.
  const [edicion, setEdicion] = useState<(BorradorConsulta & { id: string }) | null>(null);
  const [frenada, setFrenada] = useState<MotivoFiltro | null>(null);
  const [elecciones, setElecciones] = useState<Record<string, Eleccion[]>>({});
  // Lo recién elegido se ve enseguida; cuando llega lo guardado, manda eso.
  const [modoPuesto, ponerModoPuesto] = useState<Modo | null>(null);
  const [effortPuesto, ponerEffortPuesto] = useState<string | null>(null);
  useEffect(() => ponerModoPuesto(null), [modoGuardado]);
  useEffect(() => ponerEffortPuesto(null), [effortGuardado]);
  const modo = modoPuesto ?? modoGuardado ?? MODO_DEFAULT;
  const conModos = arnes === "claude";
  const [carga, setCarga] = useState<"cargando" | "fallo" | "lista">("cargando");
  const [intento, reintentar] = useState(0);
  const [borrador, escribir] = useState("");
  const [caret, setCaret] = useState(0);
  const [selMenu, setSelMenu] = useState(0);
  const [sinMenu, setSinMenu] = useState(false);
  const [cola, pasoCola] = useReducer(moverCola, colaVacia);
  const [adjuntos, setAdjuntos] = useState<AdjuntoPendiente[]>([]);
  const [vistas, setVistas] = useState<Map<string, string>>(() => new Map());
  const [arrastra, setArrastra] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [adjuntando, setAdjuntando] = useState(false);
  const [parando, setParando] = useState(false);
  const [dictado, setDictado] = useState<EstadoDictado>("reposo");
  const [avisoDictado, setAvisoDictado] = useState<{ texto: string; error: boolean } | null>(null);
  const colaId = useRef(0);
  const adjuntoId = useRef(0);
  const urlsActivas = useRef<Set<string>>(new Set());
  const enviandoRef = useRef(false);
  const caretPendiente = useRef<number | null>(null);
  const grabacion = useRef<{ g: Grabacion; desde: number } | null>(null);
  const tope = useRef<ReturnType<typeof setTimeout> | null>(null);
  const arrancando = useRef(false);
  const vigente = useRef(false);
  const puedeOperar = useCallback(() => vigente.current && sigueAbierto(), [sigueAbierto]);
  const archivo = useRef<HTMLInputElement>(null);
  const caja = useRef<HTMLTextAreaElement>(null);
  const historial = useRef<HTMLDivElement>(null);
  const scroll = useRef({ arriba: 0, alFinal: true });

  useLayoutEffect(() => {
    let leyendo = true;
    let sigue = true;
    const pendientes: Extract<EventoPrivado, { tipo: "chat" }>["evento"][] = [];
    const sobrePedidos: ((p: PedidoPrivado[]) => PedidoPrivado[])[] = [];
    const sobreConsultas: Consulta[] = [];
    const poner = (c: Consulta) => {
      setConsulta(terminada(c) ? null : c);
      setHilo((h) => sumarConsulta(h, c));
    };
    vigente.current = true;
    const salir = puente.alEvento((e) => {
      if (sigue && puedeOperar() && (e.tipo === "pedido" || e.tipo === "pedidoFuera") && e.id === id) {
        const cambio = (p: PedidoPrivado[]) => e.tipo === "pedido"
          ? [...p.filter((x) => x.id !== e.pedido.id), e.pedido]
          : p.filter((x) => x.id !== e.pedido);
        if (leyendo) sobrePedidos.push(cambio);
        else setPedidos(cambio);
        return;
      }
      if (sigue && puedeOperar() && e.tipo === "consulta" && e.id === id) {
        if (leyendo) sobreConsultas.push(e.consulta);
        else poner(e.consulta);
        return;
      }
      if (!sigue || !puedeOperar() || e.tipo !== "chat" || e.id !== id) return;
      if (e.evento.tipo === "fin") pasoCola({ tipo: "fin", error: e.evento.error !== null });
      if (leyendo) pendientes.push(e.evento);
      else setHilo((h) => aplicar(h, e.evento));
    });
    void intentar(() => puente.historial(id)).then((r) => {
      if (!sigue || !puedeOperar()) return;
      leyendo = false;
      if (r.ok) {
        setHilo(reconstruir(r.items, pendientes, r.consultas));
        setConsulta(r.consultas?.find((c) => !terminada(c)) ?? null);
        sobreConsultas.forEach(poner);
        setPedidos(sobrePedidos.reduce((p, cambio) => cambio(p), r.pedidos ?? []));
      }
      else setError(r.error);
      pendientes.length = 0;
      setCarga(r.ok ? "lista" : "fallo");
    });
    return () => {
      sigue = false;
      vigente.current = false;
      pendientes.length = 0;
      salir();
    };
  }, [puente, id, intento, puedeOperar]);

  useLayoutEffect(() => {
    const panel = historial.current;
    if (panel) panel.scrollTop = scroll.current.alFinal ? panel.scrollHeight : scroll.current.arriba;
  }, [activo, hilo, pedidos, consulta?.id, consulta?.estado, enCurso, enviando]);

  // En una ventana baja todo Privado se desplaza: algo nuevo que contestar tiene que quedar a la vista con sus botones.
  useLayoutEffect(() => {
    const privado = activo && (pedidos.length || consulta) ? historial.current?.closest(".privado") : null;
    if (privado) privado.scrollTop = privado.scrollHeight;
  }, [activo, pedidos, consulta?.id]);

  const revocarUrls = useCallback(() => {
    for (const u of urlsActivas.current) {
      if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(u);
    }
    urlsActivas.current.clear();
  }, []);

  useEffect(() => {
    if (hilo.comandos.length) alRecibirSkills?.(hilo.comandos);
  }, [hilo.comandos, alRecibirSkills]);

  useLayoutEffect(() => {
    const pos = caretPendiente.current;
    if (pos === null || !caja.current) return;
    caretPendiente.current = null;
    caja.current.focus();
    caja.current.setSelectionRange(pos, pos);
  }, [borrador]);

  const reponerTexto = useCallback((previo: string) => escribir((texto) => [previo, texto].filter(Boolean).join("\n")), []);

  const mandarAhora = useCallback(async (textoEnviar: string, deCola?: ItemCola, reponer = true) => {
    if (!puedeOperar() || enviandoRef.current) return;
    const item = { t: "yo", texto: textoEnviar, ts: Date.now() } as const;
    enviandoRef.current = true;
    setError(null);
    setEnviando(true);
    setHilo((h) => aplicar(h, item));
    scroll.current.alFinal = true;
    const r = await intentar(() => puente.enviar(id, item.texto));
    enviandoRef.current = false;
    if (!puedeOperar()) return;
    setEnviando(false);
    if (!r.ok) {
      setHilo((h) => ({ ...h, lineas: h.lineas.filter((l) => l !== item) }));
      if (deCola) {
        pasoCola({ tipo: "fallo", item: deCola });
      } else if (reponer) {
        reponerTexto(item.texto);
      }
      setError(codigoErrorEnvio(r.error, arnes));
    }
  }, [puedeOperar, puente, id, arnes, reponerTexto]);

  async function cambiarModo(nuevo: Modo): Promise<boolean> {
    if (!puedeOperar()) return false;
    ponerModoPuesto(nuevo);
    setError(null);
    const r = await intentar(() => puente.modo(id, nuevo));
    if (!puedeOperar()) return false;
    if (r.ok) return true;
    ponerModoPuesto(null);
    setError(r.error);
    return false;
  }

  const salida: SalidaEnvio = {
    ocupado: () => enCurso || enviandoRef.current,
    encolar: (texto) => pasoCola({ tipo: "encolar", texto, id: ++colaId.current }),
    mandar: (texto, reponer) => mandarAhora(texto, undefined, reponer),
  };

  async function despachar(textoBase: string, listaAdjuntos: readonly AdjuntoPendiente[]) {
    if (!puedeOperar() || carga !== "lista" || adjuntando) return;
    await despacharPrivado(textoBase, listaAdjuntos, {
      ...salida,
      conModos,
      formato: (ruta) => t("privado.adjunto", { ruta }),
      limpiar: alLimpiar,
      cambiarModo,
      vaciarTexto: () => {
        escribir("");
        setCaret(0);
        setSinMenu(false);
      },
      reponerTexto,
      soltarAdjuntos: () => {
        if (listaAdjuntos.some((a) => a.vista)) {
          setVistas((prev) => {
            const mapa = new Map(prev);
            for (const a of listaAdjuntos) if (a.vista) mapa.set(a.ruta, a.vista);
            return mapa;
          });
        }
        setAdjuntos([]);
      },
    });
  }

  async function enviar() {
    if (!borrador.trim() && !adjuntos.length) return;
    await despachar(borrador, adjuntos);
  }

  const compactarRef = useRef<() => void>(() => {});
  compactarRef.current = () => {
    if (!conModos || carga !== "lista" || !puedeOperar()) return;
    void compactarPrivado(salida);
  };
  useEffect(() => registrarCompactarDe(activo, conModos, alRegistrarCompactar, () => compactarRef.current()),
    [activo, conModos, alRegistrarCompactar]);

  useEffect(() => {
    if (carga !== "lista" || enCurso || enviando || pedidos.length > 0) return;
    const siguiente = siguienteDeCola(cola);
    if (!siguiente) return;
    pasoCola({ tipo: "sacar" });
    void mandarAhora(siguiente.texto, siguiente);
  }, [carga, enCurso, enviando, pedidos.length, cola, mandarAhora]);

  function mandarYa(itemId: number) {
    pasoCola({ tipo: "mandarYa", id: itemId, enCurso });
    if (enCurso && !parando) void parar();
  }

  /** El «Parar» de la persona: lo encolado espera a que lo pida. */
  function frenar() {
    pasoCola({ tipo: "parar" });
    void parar();
  }

  async function cambiarEffort(nuevo: string) {
    if (!puedeOperar()) return;
    ponerEffortPuesto(nuevo);
    setError(null);
    const r = await intentar(() => puente.effort(id, nuevo));
    if (!puedeOperar() || r.ok) return;
    ponerEffortPuesto(null);
    setError(r.error);
  }

  async function contestar(pedido: string, respuesta: RespuestaPedido) {
    if (!puedeOperar() || contestando) return;
    setContestando(pedido);
    setError(null);
    const r = await intentar(() => puente.permiso(id, pedido, respuesta));
    if (!puedeOperar()) return;
    setContestando(null);
    if (r.ok) setPedidos((p) => p.filter((x) => x.id !== pedido));
    else setError(r.error);
  }

  const borradorConsulta: BorradorConsulta = consulta && edicion?.id === consulta.id ? edicion : { texto: consulta?.texto ?? "", modelo: "sonnet" };

  async function responderConsulta(pedida: Consulta, respuesta: RespuestaConsulta) {
    if (!puedeOperar() || contestando) return;
    setContestando(pedida.id);
    setError(null);
    setFrenada(null);
    let motivo: MotivoFiltro | undefined;
    const r = await intentar(async (): Promise<Res> => {
      const res = await puente.responderConsulta(id, pedida.id, respuesta);
      if (!res.ok) motivo = res.motivo;
      return res;
    });
    if (!puedeOperar()) return;
    setContestando(null);
    if (r.ok) return;
    if (motivo) setFrenada(motivo);
    else setError(r.error);
  }

  async function adjuntarVarios(lista: readonly File[]) {
    if (!puedeOperar() || !lista.length) return;
    setAdjuntando(true);
    setError(null);
    const nuevos: AdjuntoPendiente[] = [];
    let primerError: string | null = null;
    for (let i = 0; i < lista.length; i++) {
      const f = lista[i];
      const nombre = nombreDeArchivo(f, i + 1);
      const r = await intentar(async () => {
        const datos = new Uint8Array(await f.arrayBuffer());
        try {
          return puedeOperar() ? await puente.adjuntar(id, nombre, datos) : { ok: false, error: "cerrada" };
        } finally {
          datos.fill(0);
        }
      });
      if (!puedeOperar()) return;
      if (!r.ok) {
        primerError ??= r.error;
        continue;
      }
      const esImg = esImagenPrivada(f.type, nombre);
      let vista: string | null = null;
      if (esImg && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
        vista = URL.createObjectURL(f);
        urlsActivas.current.add(vista);
      }
      nuevos.push({ id: ++adjuntoId.current, nombre, ruta: r.ruta, vista, esImagen: esImg });
    }
    setAdjuntando(false);
    if (nuevos.length) {
      setAdjuntos((prev) => [...prev, ...nuevos]);
      caja.current?.focus();
    }
    if (primerError !== null) setError(primerError);
  }

  function quitarAdjunto(adjId: number) {
    setAdjuntos((prev) => {
      const quitado = prev.find((a) => a.id === adjId);
      if (quitado?.vista && urlsActivas.current.delete(quitado.vista)) {
        if (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") URL.revokeObjectURL(quitado.vista);
      }
      return prev.filter((a) => a.id !== adjId);
    });
  }

  function pegar(e: ClipboardEvent<HTMLTextAreaElement>) {
    if (carga !== "lista") return;
    const archivos = archivosDeDatos(e.clipboardData);
    if (!archivos.length) return;
    if (!e.clipboardData.types.includes("text/plain")) e.preventDefault();
    void adjuntarVarios(archivos);
  }

  const soltable = {
    onDragOver: (e: DragEvent) => {
      if (carga !== "lista" || !tieneArchivos(e.dataTransfer)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!arrastra) setArrastra(true);
    },
    onDragLeave: (e: DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setArrastra(false);
    },
    onDrop: (e: DragEvent) => {
      if (carga !== "lista" || !tieneArchivos(e.dataTransfer)) return;
      e.preventDefault();
      setArrastra(false);
      const archivos = archivosDeDatos(e.dataTransfer);
      if (archivos.length) void adjuntarVarios(archivos);
    },
  };

  async function parar() {
    if (!puedeOperar()) return;
    setParando(true);
    setError(null);
    const r = await intentar(async () => {
      await puente.parar(id);
      return { ok: true };
    });
    if (!puedeOperar()) return;
    setParando(false);
    if (!r.ok) setError(r.error);
  }

  // Lo dictado vive sólo en la memoria de la página y llega al borrador: no se guarda en ningún otro lado.
  /** Suelta el micrófono y descarta lo grabado sin transcribirlo. */
  function soltarDictado() {
    if (tope.current) clearTimeout(tope.current);
    tope.current = null;
    grabacion.current?.g.cancelar();
    grabacion.current = null;
  }

  async function empezarDictado() {
    if (!puedeOperar() || dictado !== "reposo" || arrancando.current) return;
    arrancando.current = true;
    setAvisoDictado(null);
    try {
      const g = await empezar();
      // La caja se fue mientras se pedía el micrófono: se suelta ya.
      if (!puedeOperar()) return g.cancelar();
      grabacion.current = { g, desde: performance.now() };
      tope.current = setTimeout(() => void pararDictado(), TOPE_S * 1000);
      setDictado("grabando");
    } catch (e) {
      if (puedeOperar()) setAvisoDictado({ texto: t(e instanceof ErrorDictado ? (e.clave as "dictado.sinAcceso") : "dictado.sinAcceso"), error: true });
    } finally {
      arrancando.current = false;
    }
  }

  async function pararDictado() {
    const g = grabacion.current;
    if (!g) return;
    grabacion.current = null;
    if (tope.current) clearTimeout(tope.current);
    tope.current = null;
    const segundos = (performance.now() - g.desde) / 1000;
    setAvisoDictado(null);
    setDictado("transcribiendo");
    try {
      const blob = await g.g.parar();
      if (segundos < MINIMO_S) {
        if (puedeOperar()) {
          setDictado("reposo");
          setAvisoDictado({ texto: t("dictado.corto"), error: false });
        }
        return;
      }
      const wav = await aWav(blob);
      const r = await intentar(async () => {
        try {
          return puedeOperar() ? await puente.transcribir(wav) : { ok: false, error: "cerrada" };
        } finally {
          wav.fill(0);
        }
      });
      if (!puedeOperar()) return;
      setDictado("reposo");
      if (r.ok) {
        const texto = r.texto;
        escribir((b) => unirDictado(b, texto));
        caja.current?.focus();
      } else {
        setAvisoDictado({ texto: t(claveError(r.error)), error: true });
      }
    } catch (e) {
      if (!puedeOperar()) return;
      setDictado("reposo");
      setAvisoDictado({ texto: t(e instanceof ErrorDictado ? (e.clave as "dictado.noSeLee") : "dictado.noSeLee"), error: true });
    }
  }

  // Bóveda bloqueada: se suelta el micrófono, la cola y las miniaturas en RAM. Al desmontar, lo mismo.
  useEffect(() => {
    const salir = puente.alEvento((e) => {
      if (e.tipo !== "bloqueada") return;
      soltarDictado();
      setDictado("reposo");
      pasoCola({ tipo: "vaciar" });
      setAdjuntos([]);
      setVistas(new Map());
      revocarUrls();
    });
    return () => {
      salir();
      soltarDictado();
      revocarUrls();
    };
  }, [puente, revocarUrls]);

  // Chat oculto mientras se graba: no se deja el micrófono abierto sin botón para cortarlo.
  useEffect(() => {
    if (activo) return;
    soltarDictado();
    setDictado("reposo");
  }, [activo]);

  if (!activo) return null;
  const ocupado = enCurso || enviando;
  const mostrarActividad = ocupado && !pedidos.length && !consulta && (!hilo.parcial || hilo.hace?.que === "herramienta" || hilo.hace?.que === "compactando");
  const skillsActivas = hilo.comandos.length ? hilo.comandos : (skills ?? []);
  const menu = carga === "lista" && !sinMenu ? menuEnPrivado(borrador, caret, skillsActivas, conModos) : null;
  const elegirMenu = (item: SugerenciaPrivada, ejecutar: boolean) => {
    if (!menu) return;
    const { texto: nuevo, caret: pos } = reemplazarComando(borrador, menu, item);
    if (ejecutar && ejecutaDirecto(item) && menu.ini === 0) {
      void despachar(nuevo, adjuntos);
      return;
    }
    caretPendiente.current = pos;
    escribir(nuevo);
    setCaret(pos);
    setSelMenu(0);
    setSinMenu(false);
  };
  const sopDictado = soporte();
  const puedeDictar = carga === "lista" && sopDictado === "si" && typeof puente.transcribir === "function";
  // Por qué no se puede dictar, en texto: el botón apagado sola no lo dice.
  const motivoApagado = carga !== "lista" ? null
    : sopDictado === "inseguro" ? ("dictado.inseguro" as const)
    : sopDictado === "sin" ? ("dictado.sinSoporte" as const)
    : typeof puente.transcribir !== "function" ? ("privado.dictado.error.falta" as const)
    : null;
  const aviso = avisoDictado ?? (motivoApagado ? { texto: t(motivoApagado), error: false } : null);
  const grabando = dictado === "grabando" ? t("privado.dictado.grabando") : null;
  const transcribiendo = dictado === "transcribiendo";
  const etiquetaDictado = t(claveEtiqueta(dictado));
  const guardado = effortPuesto ?? effortGuardado;
  const effort = guardado ? effortCercano(guardado, niveles) : effortModelo;
  const Avance = ASPECTO[modo].icono === "avance" ? FastForward : Pause;
  const puedeEnviar = (borrador.trim().length > 0 || adjuntos.length > 0) && carga === "lista" && !adjuntando;
  return <section className="pv-chat" data-pide={pedidos.length || consulta ? "" : undefined} data-arrastra={arrastra ? "" : undefined}
    aria-label={t("privado.conversacion")} {...soltable}>
    <header className="pv-chat-cabecera">
      <div className="pv-chat-cabecera-dentro">
        <h2 className="pv-chat-cabecera-titulo">{titulo}</h2>
        <p className="pv-chat-cabecera-meta">{metaChat(arnes, modelo)}</p>
      </div>
    </header>
    <div className="pv-historial" ref={historial} role="region" tabIndex={0} aria-label={t("privado.mensajes")} onScroll={(e) => {
      const panel = e.currentTarget;
      scroll.current = { arriba: panel.scrollTop, alFinal: panel.scrollHeight - panel.scrollTop - panel.clientHeight < 24 };
    }}>
      <div className="pv-lineas">
        {carga === "cargando" && <p className="pv-secundario" role="status">{t("privado.cargandoChat")}</p>}
        {carga === "fallo" && <button type="button" onClick={() => { setCarga("cargando"); setError(null); reintentar(intento + 1); }}>{t("privado.reintentar")}</button>}
        {carga === "lista" && hilo.lineas.map((l, i) => <Linea key={i} linea={l} vistas={vistas} />)}
        {carga === "lista" && hilo.pensando.trim() && <PensamientoPrivado texto={hilo.pensando} vivo />}
        {carga === "lista" && hilo.parcial && <article className="pv-mensaje" aria-label={t("privado.asistente")}><Markdown texto={hilo.parcial} vivo /></article>}
        {carga === "lista" && (cargandoDesde !== null && !pedidos.length && !consulta && !hilo.parcial
          ? <CargandoModelo desde={cargandoDesde} antes={mostrarActividad && <ActividadEnVivo hace={hilo.hace} />} />
          : mostrarActividad && <ActividadEnVivo hace={hilo.hace} />)}
        {carga === "lista" && pedidos.map((p) => <Pedido key={p.id} pedido={p} mandando={contestando !== null}
          elecciones={elecciones[p.id]} elegir={(es) => setElecciones((todas) => ({ ...todas, [p.id]: es }))}
          contestar={(r) => void contestar(p.id, r)} formatear={(texto) => <Markdown texto={texto} />} />)}
        {carga === "lista" && consulta && <TarjetaConsulta key={consulta.id} consulta={consulta} borrador={borradorConsulta}
          cambiar={(b) => { setEdicion({ ...b, id: consulta.id }); setFrenada(null); }} mandando={contestando !== null} frenada={frenada}
          responder={(r) => void responderConsulta(consulta, r)} />}
      </div>
    </div>
    <form className="pv-composer" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
      <Cola items={cola.items} pausada={cola.pausada} parando={parando} alMandarYa={mandarYa}
        alQuitar={(idItem) => pasoCola({ tipo: "quitar", id: idItem })} />
      {arrastra && <p className="pv-soltar-aviso" role="status">{t("privado.adjuntos.soltar")}</p>}
      {menu && <MenuBarra filas={menu.filas} sel={selMenu} alSeleccionar={setSelMenu} alElegir={(item) => elegirMenu(item, true)} />}
      <AdjuntosCaja lista={adjuntos} alQuitar={quitarAdjunto} />
      <textarea ref={caja} rows={2} aria-label={t("privado.mensaje")}
        placeholder={t(ocupado ? "privado.mensajeOcupado" : "privado.mensaje")} value={borrador}
        spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
        disabled={carga !== "lista"}
        onPaste={pegar}
        onChange={(e) => {
          escribir(e.currentTarget.value);
          setCaret(e.currentTarget.selectionStart ?? e.currentTarget.value.length);
          setSelMenu(0);
          setSinMenu(false);
        }}
        onSelect={(e) => {
          const pos = e.currentTarget.selectionStart ?? 0;
          if (pos !== caret) {
            setCaret(pos);
            setSelMenu(0);
          }
        }}
        onKeyDown={(e) => {
          if (menu) {
            const mov = moverSeleccion(Math.min(selMenu, menu.filas.length - 1), menu.filas.length, e.key);
            if (mov !== null) {
              e.preventDefault();
              setSelMenu(mov);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setSinMenu(true);
              return;
            }
            if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey && !e.nativeEvent.isComposing) {
              const fila = menu.filas[Math.min(selMenu, menu.filas.length - 1)];
              if (e.key === "Tab" && !tabCompleta(borrador, menu, fila)) return setSinMenu(true);
              e.preventDefault();
              elegirMenu(fila, e.key === "Enter");
              return;
            }
          }
          // Shift+Tab rota el modo, como en el chat normal (también mientras responde).
          if (conModos && e.key === "Tab" && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
            e.preventDefault();
            void cambiarModo(siguienteModo(modo));
            return;
          }
          if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          void enviar();
        }} />
      <div className="pv-acciones">
        <input ref={archivo} type="file" multiple hidden onChange={(e) => {
          const fs = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          if (fs.length) void adjuntarVarios(fs);
        }} />
        <Tooltip texto={t("privado.adjuntar")}>
          <button type="button" disabled={carga !== "lista" || adjuntando} onClick={() => archivo.current?.click()}>
            <Paperclip size={15} aria-hidden /> <span className="pv-etq">{t(adjuntando ? "privado.adjuntando" : "privado.adjuntar")}</span>
          </button>
        </Tooltip>
        <Tooltip texto={t("privado.dictado.nota")}>
          <button type="button" aria-pressed={dictado === "grabando"}
            aria-label={grabando ? `${grabando} ${etiquetaDictado}` : etiquetaDictado}
            disabled={transcribiendo || (dictado === "reposo" && !puedeDictar)}
            onClick={() => void (dictado === "grabando" ? pararDictado() : empezarDictado())}>
            {grabando ? <Square size={11} aria-hidden /> : <Mic size={15} aria-hidden />}
            {" "}<span className="pv-etq">{transcribiendo ? t("privado.dictado.dictar") : etiquetaDictado}</span>
          </button>
        </Tooltip>
        {conModos && <Tooltip texto="Shift+Tab"><button type="button" className="pv-modo" style={{ color: ASPECTO[modo].color }}
          aria-label={t("modo.tip", { modo: t(ASPECTO[modo].clave) })}
          onMouseDown={(e) => e.preventDefault()} onClick={() => void cambiarModo(siguienteModo(modo))}>
          <Avance size={13} aria-hidden /> <span className="pv-modo-t">{t(ASPECTO[modo].clave)}</span>
        </button></Tooltip>}
        {niveles && niveles.length > 0 && <label className="pv-effort">
          <span className="pv-etq">{t("privado.effort")}</span>
          <select value={effort ?? ""} onChange={(e) => void cambiarEffort(e.currentTarget.value)}>
            {niveles.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>}
        <div className="pv-acciones-der">
          {ocupado && <Tooltip key="parar" texto={t("privado.parar")}><button type="button" disabled={!enCurso || parando} onClick={frenar}>
            <Square size={13} aria-hidden /> <span className="pv-etq">{t(parando ? "privado.parando" : "privado.parar")}</span>
          </button></Tooltip>}
          <Tooltip key="enviar" texto={t(ocupado ? "privado.cola.encolar" : "privado.enviar")}>
            <button className="pv-primario" type="submit" disabled={!puedeEnviar}>
              {ocupado ? <Clock size={15} aria-hidden /> : <ArrowUp size={16} aria-hidden />}
              {" "}<span className="pv-etq">{t(ocupado ? "privado.cola.encolar" : "privado.enviar")}</span>
            </button>
          </Tooltip>
        </div>
      </div>
      <div className="pv-dictado">
        {(grabando || transcribiendo) && <p className="pv-secundario">{t("privado.dictado.nota")}</p>}
        <div>
          {grabando && <p className="pv-dictado-estado">{grabando}</p>}
          {transcribiendo && <p className="pv-secundario">{etiquetaDictado}</p>}
          {aviso && <p role="status" className={aviso.error ? "pv-error" : "pv-secundario"}>{aviso.texto}</p>}
        </div>
      </div>
      {error !== null && <p role="alert" className="pv-error pv-con-icono"><TriangleAlert size={15} aria-hidden /> <span>{errorPrivado(error)}</span></p>}
    </form>
  </section>;
}
