import { Fragment, memo, useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, Paperclip, Square, TriangleAlert } from "lucide-react";
import { bloques, trozos, type Bloque } from "../hilo/markdown.ts";
import { t } from "../i18n/index.ts";
import { aplicar, reconstruir, vaciar, type LineaPrivada } from "./hilo.ts";
import type { EventoPrivado, PuentePrivado, Res } from "./tipos.ts";

const ERRORES = ["frase", "montaje", "red", "gocryptfs", "tiempo", "existe", "abierta", "ocupado",
  "cerrada", "nombre", "modelo", "slots", "lanzar", "falta"] as const;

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
  if (l.t === "herramienta") {
    const estado = l.resultado ? (l.resultado.error ? "fallo" : "lista") : "pendiente";
    return <details className="pv-herramienta">
      <summary>{l.nombre} <span>· {t(`privado.herramienta.${estado}`)}</span></summary>
      <pre tabIndex={0}>{l.resultado?.texto || t(l.resultado ? "privado.herramienta.sinTexto" : "privado.herramienta.pendiente")}</pre>
    </details>;
  }
  if (l.t === "error") {
    return <p className="pv-error pv-con-icono" role="alert">
      <TriangleAlert size={16} aria-hidden /> <span>{t("privado.turnoError")} {l.texto}</span>
    </p>;
  }
  const propio = l.t === "yo";
  return <article className={propio ? "pv-mensaje pv-propio" : "pv-mensaje"} aria-label={t(propio ? "privado.vos" : "privado.asistente")}>
    <Markdown texto={l.texto} />
  </article>;
}

type ChatProps = { puente: PuentePrivado; id: string; activo: boolean; enCurso: boolean; sigueAbierto: () => boolean };

export function ChatPrivado({ puente, id, activo, enCurso, sigueAbierto }: ChatProps) {
  const [hilo, setHilo] = useState(vaciar);
  const [carga, setCarga] = useState<"cargando" | "fallo" | "lista">("cargando");
  const [intento, reintentar] = useState(0);
  const [borrador, escribir] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [adjuntando, setAdjuntando] = useState(false);
  const [parando, setParando] = useState(false);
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
    vigente.current = true;
    const salir = puente.alEvento((e) => {
      if (!sigue || !puedeOperar() || e.tipo !== "chat" || e.id !== id) return;
      if (leyendo) pendientes.push(e.evento);
      else setHilo((h) => aplicar(h, e.evento));
    });
    void intentar(() => puente.historial(id)).then((r) => {
      if (!sigue || !puedeOperar()) return;
      leyendo = false;
      if (r.ok) setHilo(reconstruir(r.items, pendientes));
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
  }, [activo, hilo, enCurso, enviando]);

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
      setError(r.error);
    }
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

  if (!activo) return null;
  const ultimaVoz = hilo.lineas.findLast((l) => l.t === "yo" || l.t === "asistente");
  const pensando = (enCurso || enviando) && !hilo.parcial && ultimaVoz?.t !== "asistente";
  const ocupado = enCurso || enviando;
  return <section className="pv-chat" aria-label={t("privado.conversacion")}>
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
      </div>
    </div>
    <form className="pv-composer" onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
      <textarea ref={caja} rows={2} aria-label={t("privado.mensaje")} placeholder={t("privado.mensaje")} value={borrador}
        spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off"
        disabled={carga !== "lista"} onChange={(e) => escribir(e.currentTarget.value)}
        onKeyDown={(e) => {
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
        {ocupado ? <button key="parar" type="button" disabled={!enCurso || parando} onClick={() => void parar()}>
          <Square size={13} aria-hidden /> {t(parando ? "privado.parando" : "privado.parar")}
        </button> : <button key="enviar" className="pv-primario" type="submit" disabled={!borrador.trim() || carga !== "lista" || adjuntando}>
          <ArrowUp size={16} aria-hidden /> {t("privado.enviar")}
        </button>}
      </div>
      {error !== null && <p role="alert" className="pv-error">{errorPrivado(error)}</p>}
    </form>
  </section>;
}
