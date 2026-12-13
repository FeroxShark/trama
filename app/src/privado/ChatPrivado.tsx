import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, FastForward, Mic, Paperclip, Pause, Square, TriangleAlert } from "lucide-react";
import { aWav, empezar, ErrorDictado, MINIMO_S, soporte, TOPE_S, type Grabacion } from "../hilo/dictado.ts";
import { bloques, trozos, type Bloque } from "../hilo/markdown.ts";
import { t } from "../i18n/index.ts";
import { effortCercano } from "./esfuerzo.ts";
import { claveError, claveEtiqueta, unirDictado, type EstadoDictado } from "./dictado-vista.ts";
import { codigoErrorEnvio, metaChat } from "./arnes.ts";
import { aplicar, reconstruir, sumarConsulta, terminada, vaciar, type LineaPrivada } from "./hilo.ts";
import { ConsultaHecha, TarjetaConsulta, type BorradorConsulta } from "./ConsultaClaude.tsx";
import { ASPECTO, MODO_DEFAULT, siguienteModo, type Modo } from "./modos.ts";
import { Pedido, type Eleccion } from "./Pedidos.tsx";
import type { ArnesPrivado, Consulta, EventoPrivado, MotivoFiltro, PedidoPrivado, PuentePrivado, Res, RespuestaConsulta, RespuestaPedido } from "./tipos.ts";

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
      return <Lista start={b.desde}>{b.items.map((x, i) => <li key={i}>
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

function Linea({ linea: l }: { linea: LineaPrivada }) {
  if (l.t === "consulta") return <ConsultaHecha consulta={l.consulta} formatear={(texto) => <Markdown texto={texto} />} />;
  if (l.t === "herramienta") {
    const estado = l.resultado ? (l.resultado.error ? "fallo" : "lista") : "pendiente";
    return <details className="pv-herramienta">
      <summary>{l.nombre.endsWith("consultar_claude") ? t("privado.consulta.titulo") : l.nombre} <span>· {t(`privado.herramienta.${estado}`)}</span></summary>
      <pre tabIndex={0}>{l.resultado?.texto || t(l.resultado ? "privado.herramienta.sinTexto" : "privado.herramienta.pendiente")}</pre>
    </details>;
  }
  if (l.t === "aviso") {
    return <p className="pv-aviso pv-con-icono" role="status">
      <TriangleAlert size={16} aria-hidden /> <span>{l.texto === NOTA_HISTORIAL_APARTADO ? t("privado.apartado.historial") : l.texto}</span>
    </p>;
  }
  if (l.t === "error") {
    return <p className="pv-error pv-con-icono" role="alert">
      <TriangleAlert size={16} aria-hidden /> <span>{t("privado.turnoError")} {errorPrivado(l.texto)}</span>
    </p>;
  }
  const propio = l.t === "yo";
  return <article className={propio ? "pv-mensaje pv-propio" : "pv-mensaje"} aria-label={t(propio ? "privado.vos" : "privado.asistente")}>
    <Markdown texto={l.texto} />
  </article>;
}

type ChatProps = {
  puente: PuentePrivado;
  id: string;
  titulo: string;
  arnes: ArnesPrivado;
  modelo: string | null;
  /** El modo y el esfuerzo guardados en el chat; sin ellos, automático y el del modelo. */
  modo?: Modo;
  effort?: string;
  niveles?: readonly string[];
  effortModelo?: string;
  activo: boolean;
  enCurso: boolean;
  sigueAbierto: () => boolean;
};

export function ChatPrivado({ puente, id, titulo, arnes, modelo, modo: modoGuardado, effort: effortGuardado, niveles, effortModelo, activo, enCurso, sigueAbierto }: ChatProps) {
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
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [adjuntando, setAdjuntando] = useState(false);
  const [parando, setParando] = useState(false);
  const [dictado, setDictado] = useState<EstadoDictado>("reposo");
  const [avisoDictado, setAvisoDictado] = useState<{ texto: string; error: boolean } | null>(null);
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

  async function enviar() {
    if (!puedeOperar() || !borrador.trim() || carga !== "lista" || enviando || enCurso || adjuntando) return;
    const item = { t: "yo", texto: borrador, ts: Date.now() } as const;
    setError(null);
    setEnviando(true);
    escribir("");
    setHilo((h) => aplicar(h, item));
    scroll.current.alFinal = true;
    const r = await intentar(() => puente.enviar(id, item.texto));
    if (!puedeOperar()) return;
    setEnviando(false);
    if (!r.ok) {
      setHilo((h) => ({ ...h, lineas: h.lineas.filter((l) => l !== item) }));
      escribir((texto) => [item.texto, texto].filter(Boolean).join("\n"));
      setError(codigoErrorEnvio(r.error, arnes));
    }
  }

  async function cambiarModo(nuevo: Modo) {
    if (!puedeOperar()) return;
    ponerModoPuesto(nuevo);
    setError(null);
    const r = await intentar(() => puente.modo(id, nuevo));
    if (!puedeOperar() || r.ok) return;
    ponerModoPuesto(null);
    setError(r.error);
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

  async function adjuntar(f: File) {
    if (!puedeOperar()) return;
    setAdjuntando(true);
    setError(null);
    const r = await intentar(async () => {
      const datos = new Uint8Array(await f.arrayBuffer());
      try {
        return puedeOperar() ? await puente.adjuntar(id, f.name, datos) : { ok: false, error: "cerrada" };
      } finally {
        datos.fill(0);
      }
    });
    if (!puedeOperar()) return;
    setAdjuntando(false);
    if (!r.ok) setError(r.error);
    else {
      escribir((texto) => [texto, t("privado.adjunto", { ruta: r.ruta })].filter(Boolean).join("\n"));
      caja.current?.focus();
    }
  }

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

  // Bóveda bloqueada: se suelta el micrófono y se descarta lo grabado. Al desmontar, lo mismo.
  useEffect(() => {
    const salir = puente.alEvento((e) => {
      if (e.tipo !== "bloqueada") return;
      soltarDictado();
      setDictado("reposo");
    });
    return () => {
      salir();
      soltarDictado();
    };
  }, [puente]);

  // Chat oculto mientras se graba: no se deja el micrófono abierto sin botón para cortarlo.
  useEffect(() => {
    if (activo) return;
    soltarDictado();
    setDictado("reposo");
  }, [activo]);

  if (!activo) return null;
  const ultimaVoz = hilo.lineas.findLast((l) => l.t === "yo" || l.t === "asistente");
  const pensando = (enCurso || enviando) && !pedidos.length && !consulta && !hilo.parcial && ultimaVoz?.t !== "asistente";
  const ocupado = enCurso || enviando;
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
  return <section className="pv-chat" data-pide={pedidos.length || consulta ? "" : undefined} aria-label={t("privado.conversacion")}>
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
        {carga === "lista" && hilo.lineas.map((l, i) => <Linea key={i} linea={l} />)}
        {carga === "lista" && hilo.parcial && <article className="pv-mensaje" aria-label={t("privado.asistente")}><Markdown texto={hilo.parcial} vivo /></article>}
        {carga === "lista" && pensando && <p className="pv-secundario" role="status">{t("privado.pensando")}</p>}
        {carga === "lista" && pedidos.map((p) => <Pedido key={p.id} pedido={p} mandando={contestando !== null}
          elecciones={elecciones[p.id]} elegir={(es) => setElecciones((todas) => ({ ...todas, [p.id]: es }))}
          contestar={(r) => void contestar(p.id, r)} formatear={(texto) => <Markdown texto={texto} />} />)}
        {carga === "lista" && consulta && <TarjetaConsulta key={consulta.id} consulta={consulta} borrador={borradorConsulta}
          cambiar={(b) => { setEdicion({ ...b, id: consulta.id }); setFrenada(null); }} mandando={contestando !== null} frenada={frenada}
          responder={(r) => void responderConsulta(consulta, r)} />}
      </div>
    </div>
    <form className="pv-composer" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
      <textarea ref={caja} rows={2} aria-label={t("privado.mensaje")} placeholder={t("privado.mensaje")} value={borrador}
        spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
        disabled={carga !== "lista"} onChange={(e) => escribir(e.currentTarget.value)}
        onKeyDown={(e) => {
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
        <input ref={archivo} type="file" hidden onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (f) void adjuntar(f);
        }} />
        <button type="button" disabled={carga !== "lista" || ocupado || adjuntando} onClick={() => archivo.current?.click()}>
          <Paperclip size={15} aria-hidden /> {t(adjuntando ? "privado.adjuntando" : "privado.adjuntar")}
        </button>
        <button type="button" aria-pressed={dictado === "grabando"}
          aria-label={grabando ? `${grabando} ${etiquetaDictado}` : etiquetaDictado}
          disabled={transcribiendo || (dictado === "reposo" && !puedeDictar)}
          onClick={() => void (dictado === "grabando" ? pararDictado() : empezarDictado())}>
          {grabando ? <Square size={11} aria-hidden /> : <Mic size={15} aria-hidden />}
          {" "}{transcribiendo ? t("privado.dictado.dictar") : etiquetaDictado}
        </button>
        {conModos && <button type="button" className="pv-modo" style={{ color: ASPECTO[modo].color }} title="Shift+Tab"
          aria-label={t("modo.tip", { modo: t(ASPECTO[modo].clave) })}
          onMouseDown={(e) => e.preventDefault()} onClick={() => void cambiarModo(siguienteModo(modo))}>
          <Avance size={13} aria-hidden /> <span className="pv-modo-t">{t(ASPECTO[modo].clave)}</span>
        </button>}
        {niveles && niveles.length > 0 && <label className="pv-effort">
          {t("privado.effort")}
          <select value={effort ?? ""} onChange={(e) => void cambiarEffort(e.currentTarget.value)}>
            {niveles.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>}
        {ocupado ? <button key="parar" type="button" disabled={!enCurso || parando} onClick={() => void parar()}>
          <Square size={13} aria-hidden /> {t(parando ? "privado.parando" : "privado.parar")}
        </button> : <button key="enviar" className="pv-primario" type="submit" disabled={!borrador.trim() || carga !== "lista" || adjuntando}>
          <ArrowUp size={16} aria-hidden /> {t("privado.enviar")}
        </button>}
      </div>
      <div className="pv-dictado">
        {!pedidos.length && !consulta && <p className="pv-secundario">{t("privado.dictado.nota")}</p>}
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
