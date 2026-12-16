// Lo que un chat le pregunta a la persona se contesta ahí mismo, en UNA tarjeta arriba de la caja (estilo Islas: `.isla`, `.capsula`).
// Llegan tres clases de pedido y las tres se dibujan igual:
//  - la pregunta con opciones del propio modelo (AskUserQuestion: 1 a 4 preguntas, una o varias opciones), que se contesta por
//    `liderPermiso` (el resultado de la herramienta);
//  - el pedido que el líder o un worker suyo dejó en el tablero para este chat (`--simple`, `--contexto`, `--opcion`, `--defecto`):
//    la misma vía del panel Tablero (`tablero responder` + el aviso corto al líder, `armarAviso`);
//  - el «Te necesita» escrito en el texto de un worker (su DECISION), en su vista (`TarjetaDecision`).
// Un clic en una opción contesta; lo que se escribe en la caja mientras la tarjeta está abierta también (`responderConTexto`). Contestada,
// queda un renglón («Elegiste: …»). Varias abiertas: una debajo de la otra, la más vieja primero, con «1 de 3». Lo puro (qué está abierto, en
// qué orden, qué pasa al contestar) está en ./preguntas-logica.ts. La clase `pide` dentro de `.caja-zona` la usa «Responder en el chat» de Misión.
import { Fragment, memo, useEffect, useId, useReducer, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, ChevronUp, CircleHelp, CircleSlash, Send } from "lucide-react";
import type { Pregunta } from "../datos/contrato";
import { armarAviso } from "../datos/avisar";
import { fuente } from "../datos/fuente";
import { fuenteTablero } from "../datos/fuenteTablero";
import { desdeItem, sumarAlBorrador } from "../datos/pendientes";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { mensaje } from "../puente";
import { cuando, cuandoLargo } from "../tiempo";
import { BORRADOR_LIDER, leerBorrador, llenarBorrador } from "./borradores";
import { alternar, armar, completo, contestarConTexto, dichoPor, mandaSola, NADA, quienContestaConTexto, resultadoRespuestas, tarjetaDeDecision, tarjetaDeItem, tocadaDe, type Eleccion, type OpcionTarjeta, type TandaHilo, type Tarjeta } from "./preguntas-logica";
import { EnLinea, Texto } from "./Texto";
import { useTableroDejado } from "./tablero-dejado-fuente";
import { contestarPregunta, type Pedido } from "./vivo";
import "./tarjeta-pregunta.css";

/** Lo elegido en cada pedido sin mandar: cambiar de líder y volver no lo pierde. */
const elecciones = new Map<string, Eleccion[]>();

/** Lo que lee el modelo si el usuario no contesta (como Esc en la terminal). */
const NO_CONTESTA = "The user declined to answer the questions.";

type Tanda = Pedido & { preguntas: Pregunta[] };

// --- Lo escrito en la caja ------------------------------------------------------------------------------------------------------

/** `consumido`: la tarjeta lo tomó como respuesta (la caja no lo manda como mensaje); `sigue`: la caja lo manda como siempre. */
export type ResultadoTexto = "consumido" | "sigue";
const respondedores = new Map<string, (texto: string) => ResultadoTexto>();

/**
 * La caja del chat `sid` llama acá antes de mandar lo escrito: si hay una pregunta abierta, la contesta. Una del modelo lo consume (la
 * respuesta va por el resultado de la herramienta); una del tablero queda guardada y el texto sale igual como mensaje.
 */
export const responderConTexto = (sid: string, texto: string): ResultadoTexto => respondedores.get(sid)?.(texto) ?? "sigue";

// --- La pila del chat -----------------------------------------------------------------------------------------------------------

/**
 * Las preguntas pendientes del modelo y del tablero. `alMandar` avisa al líder por la caja del chat.
 */
export function PreguntasDelChat({ sid, tandas, abiertas, plegadas, alPlegar, alMandar }: {
  sid: string;
  tandas: readonly Tanda[];
  abiertas: readonly Tarjeta[];
  plegadas: ReadonlySet<string>;
  alPlegar: (clave: string) => void;
  alMandar: (texto: string) => void;
}) {
  useIdioma();
  const [, repintar] = useReducer((n: number) => n + 1, 0);
  const [error, setError] = useState<string | null>(null);
  const [ocupadas, setOcupadas] = useState<ReadonlySet<string>>(new Set());
  const marcar = (clave: string, si: boolean) =>
    setOcupadas((o) => {
      const n = new Set(o);
      if (si) n.add(clave);
      else n.delete(clave);
      return n;
    });
  const guardar = (id: string, es: Eleccion[]) => {
    elecciones.set(id, es);
    setError(null);
    repintar();
  };

  /** Manda las respuestas de una tanda al modelo. */
  const enviarTanda = (tanda: Tanda, es: Eleccion[]) => {
    if (ocupadas.has(tanda.id)) return;
    marcar(tanda.id, true);
    const answers = armar(tanda.preguntas, es);
    fuente
      .liderPermiso(sid, tanda.id, true, undefined, answers)
      .then(() => {
        elecciones.delete(tanda.id);
        contestarPregunta(sid, tanda.id, tanda.tool_use_id, { texto: resultadoRespuestas(answers), error: false });
        marcar(tanda.id, false);
        repintar();
      })
      .catch((e) => {
        marcar(tanda.id, false);
        setError(mensaje(e));
      });
  };
  const saltar = (tanda: Tanda) => {
    if (ocupadas.has(tanda.id)) return;
    marcar(tanda.id, true);
    fuente
      .liderPermiso(sid, tanda.id, false, NO_CONTESTA)
      .then(() => {
        elecciones.delete(tanda.id);
        contestarPregunta(sid, tanda.id, tanda.tool_use_id, { texto: NO_CONTESTA, error: true });
        marcar(tanda.id, false);
      })
      .catch((e) => {
        marcar(tanda.id, false);
        setError(mensaje(e));
      });
  };
  const esDe = (tanda: Tanda) => elecciones.get(tanda.id) ?? tanda.preguntas.map(() => NADA);

  /** Un clic en una opción. */
  const elegir = (t: Tarjeta, o: OpcionTarjeta) => {
    if (t.origen === "modelo") {
      const tanda = tandas.find((x) => x.id === t.pedido);
      if (!tanda || t.q === undefined) return;
      const es = esDe(tanda).map((e, n) => (n === t.q ? alternar(tanda.preguntas[n], e, o.id) : e));
      guardar(tanda.id, es);
      if (mandaSola(tanda.preguntas) && completo(tanda.preguntas, es)) enviarTanda(tanda, es);
    } else if (t.item && !ocupadas.has(t.clave)) {
      const tocada = tocadaDe(t.item, o);
      if (!tocada) return;
      marcar(t.clave, true);
      // La misma vía del panel Tablero («Responder y avisar»): guarda la respuesta en el item y avisa al líder, que lo cierra.
      fuenteTablero.responder(t.item.id, tocada.cli).then(
        () => {
          marcar(t.clave, false);
          alMandar(armarAviso(t.item!.item.proyecto, tocada));
        },
        (e: unknown) => {
          marcar(t.clave, false);
          setError(mensaje(e));
        },
      );
    }
  };

  // Lo escrito en la caja contesta la primera abierta. Siempre la versión de este render: el registro se actualiza en cada uno.
  const ultimoTexto = useRef<(texto: string) => ResultadoTexto>(() => "sigue");
  ultimoTexto.current = (texto) => {
    const t = quienContestaConTexto(abiertas);
    if (!t) return "sigue";
    if (t.origen === "modelo") {
      const tanda = tandas.find((x) => x.id === t.pedido);
      if (!tanda) return "sigue";
      const es = contestarConTexto(tanda.preguntas, esDe(tanda), texto);
      guardar(tanda.id, es);
      if (completo(tanda.preguntas, es)) enviarTanda(tanda, es);
      return "consumido";
    }
    const tocada = t.item ? tocadaDe(t.item, null, texto) : null;
    if (tocada && t.item) void fuenteTablero.responder(t.item.id, tocada.cli).catch((e: unknown) => setError(mensaje(e)));
    return "sigue";
  };
  useEffect(() => {
    respondedores.set(sid, (texto) => ultimoTexto.current(texto));
    return () => void respondedores.delete(sid);
  }, [sid]);

  if (!abiertas.length) return null;
  return (
    <div className="tp-pila" data-guia="preguntas-chat">
      {abiertas.map((t, k) => {
        const tanda = t.origen === "modelo" ? tandas.find((x) => x.id === t.pedido) : undefined;
        const es = tanda ? esDe(tanda) : null;
        const e = es && t.q !== undefined ? es[t.q] : undefined;
        const ultimaDeTanda = !!tanda && t.q === tanda.preguntas.length - 1;
        return (
          <TarjetaPregunta
            key={t.clave}
            t={t}
            n={k + 1}
            total={abiertas.length}
            plegada={plegadas.has(t.clave)}
            alPlegar={() => alPlegar(t.clave)}
            elegidas={e?.elegidas ?? []}
            ocupada={ocupadas.has(t.clave) || (!!tanda && ocupadas.has(tanda.id))}
            alElegir={(o) => elegir(t, o)}
            alEnviar={tanda && ultimaDeTanda && !mandaSola(tanda.preguntas) ? { listo: completo(tanda.preguntas, es!), mandar: () => enviarTanda(tanda, es!) } : undefined}
            alSaltar={tanda && ultimaDeTanda ? () => saltar(tanda) : undefined}
          />
        );
      })}
      {error ? (
        <div className="caja-error" role="alert">
          {error}
        </div>
      ) : null}
    </div>
  );
}

// --- La tarjeta -----------------------------------------------------------------------------------------------------------------

type PropsTarjeta = {
  t: Tarjeta;
  /** «1 de 3»: cuál es, de cuántas abiertas (sólo se dice con más de una). */
  n: number;
  total: number;
  plegada: boolean;
  alPlegar: () => void;
  /** Lo ya marcado (ids de opción), si la pregunta tiene varias o hay otras de su tanda sin contestar. */
  elegidas: readonly string[];
  ocupada: boolean;
  alElegir: (o: OpcionTarjeta) => void;
  /** Con varias opciones (o varias preguntas con alguna de varias): «Enviar» al final de la tanda. */
  alEnviar?: { listo: boolean; mandar: () => void };
  /** Sólo en una pregunta del modelo: no contestar (como Esc en la terminal). */
  alSaltar?: () => void;
  /** Sin caja de chat (la vista de un worker): un campo para escribir la respuesta. */
  campo?: { escribir: (texto: string) => void };
};

/**
 * Tab entra al grupo por una sola opción; las flechas pasan de una a otra y Enter elige.
 */
export const TarjetaPregunta = memo(function TarjetaPregunta({ t, n, total, plegada, alPlegar, elegidas, ocupada, alElegir, alEnviar, alSaltar, campo }: PropsTarjeta) {
  useIdioma();
  const id = useId();
  const grupo = useRef<HTMLDivElement>(null);
  const [activo, setActivo] = useState(0);
  const [escrito, setEscrito] = useState("");
  const hayDetalle = t.opciones.some((o) => o.detalle);
  const etiquetaPliegue = tr(plegada ? "pregunta.desplegar" : "pregunta.plegar");
  const Flecha = plegada ? ChevronDown : ChevronUp;
  const flechas = (ev: KeyboardEvent<HTMLDivElement>) => {
    const botones = [...(grupo.current?.querySelectorAll<HTMLButtonElement>("button.tp-op") ?? [])];
    const k = botones.indexOf(document.activeElement as HTMLButtonElement);
    if (k < 0 || !botones.length) return;
    const nuevo = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? (k + 1) % botones.length : ev.key === "ArrowLeft" || ev.key === "ArrowUp" ? (k - 1 + botones.length) % botones.length : ev.key === "Home" ? 0 : ev.key === "End" ? botones.length - 1 : -1;
    if (nuevo < 0) return;
    ev.preventDefault();
    setActivo(nuevo);
    botones[nuevo].focus();
  };
  return (
    <section className="pide tp isla" data-origen={t.origen} data-plegada={plegada || undefined} aria-label={tr("pregunta.titulo")} aria-busy={ocupada || undefined}>
      <div className="tp-cab">
        <CircleHelp className="tp-icono" size={18} strokeWidth={2} aria-hidden="true" />
        <h3 className="tp-q" data-larga={t.pregunta.length > 120 || undefined}>
          {plegada ? t.pregunta : <EnLinea texto={t.pregunta} />}
        </h3>
        {total > 1 ? <span className="tp-n">{tr("pregunta.tanda", { n, total })}</span> : null}
        <button type="button" className="capsula tp-pliegue" aria-label={etiquetaPliegue} data-tip={etiquetaPliegue} aria-expanded={!plegada} aria-controls={id} onClick={alPlegar}>
          <Flecha size={16} aria-hidden="true" />
        </button>
      </div>
      <div id={id} className="tp-cuerpo" hidden={plegada}>
        {t.contexto ? (
          <p className="tp-ctx">
            <EnLinea texto={t.contexto} />
          </p>
        ) : null}
        {t.opciones.length ? (
          <div className="tp-opciones">
            <div className="tp-ops" data-detalladas={hayDetalle || undefined} role="group" aria-label={t.pregunta} ref={grupo} onKeyDown={flechas}>
              {t.opciones.map((o, k) => {
                const si = elegidas.includes(o.id);
                return (
                  <button
                    key={o.id}
                    type="button"
                    className="capsula tp-op"
                    data-alto="boton"
                    data-sugerida={o.sugerida ? "" : undefined}
                    aria-pressed={si}
                    tabIndex={k === activo ? 0 : -1}
                    disabled={ocupada}
                    onFocus={() => setActivo(k)}
                    onClick={() => alElegir(o)}
                  >
                    <span className="tp-op-nombre">
                      {si ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
                      <span>{o.etiqueta}</span>
                      {o.sugerida ? <span className="tp-sug">{tr("pregunta.sugerida")}</span> : null}
                    </span>
                    {o.detalle ? <span className="tp-op-detalle">{o.detalle}</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="tp-borde" aria-hidden="true" />
          </div>
        ) : null}
        <div className="tp-pie">
          {campo ? (
            <input
              className="pozo capsula tp-campo"
              type="text"
              value={escrito}
              placeholder={tr("pregunta.escribi")}
              aria-label={tr("pregunta.escribi")}
              disabled={ocupada}
              onChange={(ev) => setEscrito(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key !== "Enter" || ev.nativeEvent.isComposing || !escrito.trim()) return;
                ev.preventDefault();
                campo.escribir(escrito);
              }}
            />
          ) : (
            <span className="tp-escribi">{tr("pregunta.escribi")}</span>
          )}
          {alEnviar ? (
            <button type="button" className="capsula tp-enviar" data-alto="boton" disabled={!alEnviar.listo || ocupada} data-tip={alEnviar.listo ? undefined : tr("pregunta.falta")} onClick={alEnviar.mandar}>
              <Send size={14} strokeWidth={2.2} aria-hidden="true" />
              {tr("pregunta.enviar")}
            </button>
          ) : null}
          {alSaltar ? (
            <button type="button" className="tp-saltar" disabled={ocupada} onClick={alSaltar}>
              {tr("pregunta.saltar")}
            </button>
          ) : null}
        </div>
      </div>
    </section>
  );
});

// --- El «Te necesita» de un worker ----------------------------------------------------------------------------------------------

/**
 * Pasa el worker a un líder nuevo (lo de siempre: su RESULTADO y su DECISION en la caja) y deja ahí también lo que la persona contestó. La caja
 * del líder nuevo es el único chat que hay para contestarle a un worker sin líder.
 */
export async function pasarConRespuesta(pasar: () => Promise<void>, dicho: string): Promise<void> {
  await pasar();
  llenarBorrador(BORRADOR_LIDER, sumarAlBorrador(leerBorrador(BORRADOR_LIDER).texto, tr("pregunta.respuestaDecision", { respuesta: dicho })));
}

/**
 * La DECISION de un worker sin líder (su vista): la misma tarjeta. Con un item suyo en el tablero (`pa:<id>`) usa sus opciones y sugerida; sin él, la
 * lista que escribió en el texto. Contestar guarda la respuesta en su item (si lo hay) y llama a `alContestar` (pasarlo a un líder con la respuesta).
 */
export function TarjetaDecision({ clave, worker, texto, alContestar }: { clave: string; worker: string; texto: string; alContestar: (dicho: string) => Promise<void> }) {
  useIdioma();
  const tablero = useTableroDejado();
  const [dicho, setDicho] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState(false);
  const [plegada, setPlegada] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const item = (tablero?.columnas["espera-dueno"] ?? []).find((i) => i.tipo === "pregunta" && !i.maquina && /^pa:/.test(i.clave) && i.clave.split(":")[1] === worker) ?? null;
  const pend = item ? desdeItem(item) : null;
  const t = pend && pend.opciones.length && !pend.respuesta ? tarjetaDeItem(pend) : tarjetaDeDecision(clave, texto);
  const contestar = (o: OpcionTarjeta | null, escrito?: string) => {
    const dice = dichoPor(o, escrito);
    if (!dice || ocupada) return;
    setOcupada(true);
    setError(null);
    const tocada = pend ? tocadaDe(pend, o, escrito) : null;
    const guardada = tocada && pend ? fuenteTablero.responder(pend.id, tocada.cli) : Promise.resolve();
    guardada
      .then(() => alContestar(dice))
      .then(
        () => setDicho(dice),
        (e: unknown) => {
          setOcupada(false);
          setError(mensaje(e));
        },
      );
  };
  if (dicho !== null || pend?.respuesta) {
    const r = dicho ?? pend?.respuesta?.opcionTexto ?? pend?.respuesta?.texto ?? "";
    return (
      <p className="tp-hecha" title={t?.pregunta}>
        <Check size={14} strokeWidth={2.2} aria-hidden="true" />
        <span>{tr("pregunta.elegiste", { respuesta: r })}</span>
      </p>
    );
  }
  if (!t) return null;
  return (
    <>
      <TarjetaPregunta key={t.clave} t={t} n={1} total={1} plegada={plegada === t.clave} alPlegar={() => setPlegada(plegada === t.clave ? null : t.clave)} elegidas={[]} ocupada={ocupada} alElegir={(o) => contestar(o)} campo={{ escribir: (x) => contestar(null, x) }} />
      {error ? (
        <div className="caja-error" role="alert">
          {error}
        </div>
      ) : null}
    </>
  );
}

/**
 * Una tanda de AskUserQuestion ya contestada (o descartada), como conversación en el hilo (fuera del plegado de herramientas).
 * Con varias preguntas, un bloque por pregunta: del lado del líder, la pregunta entera y sus opciones en chico (la elegida con tilde
 * y palabra); del lado del dueño, su respuesta como un mensaje propio con su hora.
 */
export const PreguntaEnHilo = memo(function PreguntaEnHilo({ tanda }: { tanda: TandaHilo }) {
  useIdioma();
  return (
    <>
      {tanda.preguntas.map((p, k) => (
        <Fragment key={`${tanda.id}#${k}`}>
          <section className="pq-hilo isla" data-pregunta-hilo="" aria-label={tr("pregunta.titulo")}>
            <div className="pq-hilo-cab">
              <CircleHelp className="tp-icono" size={17} strokeWidth={2} aria-hidden="true" />
              <p className="pq-hilo-q">
                <EnLinea texto={p.question} />
              </p>
            </div>
            {p.opciones.length ? (
              <ul className="pq-hilo-ops" aria-label={tr("pregunta.opciones")}>
                {p.opciones.map((o) => (
                  <li key={o.id} className="pq-hilo-op" data-elegida={o.elegida ? "" : undefined}>
                    {o.elegida ? <Check className="pq-hilo-ok" size={12} strokeWidth={2.6} aria-hidden="true" /> : null}
                    <span className="pq-hilo-et">{o.etiqueta}</span>
                    {o.elegida ? <span className="pq-hilo-marca">{tr("pregunta.elegida")}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
          {p.descartada ? (
            <div className="yo pq-resp pq-descartada" data-pregunta-descartada="">
              <CircleSlash size={14} strokeWidth={2} aria-hidden="true" />
              <span>{tr("pregunta.noContestada")}</span>
            </div>
          ) : p.respuesta !== null ? (
            <div className="yo pq-resp" data-pregunta-resp="">
              <Texto texto={p.respuesta} propio />
            </div>
          ) : null}
          {tanda.ts !== null && (p.descartada || p.respuesta !== null) ? (
            <div className="hora" data-der="">
              <span data-tip={cuandoLargo(tanda.ts)}>{cuando(tanda.ts)}</span>
            </div>
          ) : null}
        </Fragment>
      ))}
    </>
  );
});
