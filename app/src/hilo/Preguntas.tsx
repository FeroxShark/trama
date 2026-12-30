// Lo que un chat le pregunta a la persona se contesta ahí mismo, en UNA tarjeta arriba de la caja (estilo Islas: `.isla`, `.capsula`).
// Llegan tres clases de pedido y las tres se dibujan igual:
//  - la pregunta con opciones del propio modelo (AskUserQuestion: 1 a 4 preguntas, una o varias opciones), que se contesta por
//    `liderPermiso` (el resultado de la herramienta);
//  - el pedido que el líder o un worker suyo dejó en el tablero para este chat (`--simple`, `--contexto`, `--opcion`, `--defecto`):
//    la misma vía del panel Tablero (`tablero responder` + el aviso corto al líder, `armarAviso`);
//  - el «Te necesita» escrito en el texto de un worker (su DECISION), en su vista (`TarjetaDecision`).
// Una pregunta se contesta tocando una opción, escribiendo en su campo propio, o por lo que la persona dice en el chat. Con fotos en las opciones
// o con el dedo, tocar la opción sólo la MARCA y la manda «Enviar» (`seMarca`): se mandaba sin querer. Lo mandado tiene «Cambiar». Acá lo que va en la caja
// del chat es siempre un mensaje: la interfaz nunca lo toma como respuesta (antes contestaba la primera y se guardaba una que nadie dio). Quien
// decide es el líder que preguntó: recibe el mensaje con la lista de lo que sigue abierto y, si contesta alguna, la da por contestada citando las
// palabras de la persona (electron/preguntas-chat.ts). Recién ahí la tarjeta se va y queda «Contestaste: …». Si no, sigue abierta, con lo marcado.
import { createContext, Fragment, useContext, memo, useEffect, useId, useLayoutEffect, useReducer, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, useSyncExternalStore } from "react";
import { ArrowUp, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, CircleHelp, CircleSlash, Image as IcoFoto, PencilLine, Send } from "lucide-react";
import type { DecisionMarca, Pregunta } from "../datos/contrato";
import { armarAviso } from "../datos/avisar";
import { fuente } from "../datos/fuente";
import { fuenteTablero } from "../datos/fuenteTablero";
import { desdeItem, sumarAlBorrador } from "../datos/pendientes";
import { esTactil, useAngosto } from "../angosto";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { mensaje } from "../puente";
import { cuando, cuandoLargo } from "../tiempo";
import { BORRADOR_LIDER, leerBorrador, llenarBorrador } from "./borradores";
import { alternar, armar, completo, conContestadas, contextoDePregunta, dichoPor, escribirEnPregunta, indicePregunta, mandaSola, moverPregunta, pasoPorTeclaPregunta, respuesta, resultadoRespuestas, rotuloDeOpcion, seMarca, tarjetaDeDecision, tarjetaDeItem, tocadaDe, type Eleccion, type OpcionTarjeta, type TandaHilo, type Tarjeta } from "./preguntas-logica";
import { borrarRespuesta, leerRespuesta, ponerRespuesta } from "./pregunta-borrador";
import { CampoPregunta, claveDictado, soltarDictado } from "./CampoPregunta";
import { anchaDe, FotoDePregunta, FotosElegibles, OpcionConFoto, useGrupoConFotos, VistaDeOpciones } from "./FotosPregunta";
import { Marca } from "./Marca";
import { SidDelChat } from "./maquina-chat";
import { centro, pulsoLogoEn, volarOpcionAlLogo } from "./manos";
import { copiaDeRespuesta, tituloPlegadoPregunta } from "./necesita-logica";
import { EnLinea, Texto } from "./Texto";
import { useTableroDejado } from "./tablero-dejado-fuente";
import { contestarPregunta, ponerPedidosAlDia, type Pedido } from "./vivo";
import "./tarjeta-pregunta.css";

/** Lo elegido en cada pedido sin mandar: cambiar de líder y volver no lo pierde. */
const elecciones = new Map<string, Eleccion[]>();
/** Lo mismo para un pedido del tablero: la opción marcada sin mandar (por la clave de su tarjeta). */
const marcasItem = new Map<string, string>();

/** Cuánto queda a la vista «Enviaste: …» con «Cambiar». */
const AVISO_ENVIADO_MS = 20_000;

type Enviado = { que: string; cambiar: () => void };

/** Lo que lee el modelo si el usuario no contesta (como Esc en la terminal). */
const NO_CONTESTA = "The user declined to answer the questions.";

type Tanda = Pedido & { preguntas: Pregunta[] };

/** La pregunta abierta lista para vivir en la escena «Te necesita» de LogoTrabaja. */
export type PreguntaEscena = {
  clave: string;
  titulo: string;
  total: number;
  nodo: ReactNode;
};

const quietoVuelo = () =>
  MODO.quieto ||
  typeof document === "undefined" ||
  !document.hasFocus?.() ||
  (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);

/** Lanza una copia chica de lo elegido (con su foto si la tiene) hacia el logo. Nunca demora el envío real. */
function lanzarVueloRespuesta(origen: HTMLElement | null | undefined, texto: string | null) {
  if (!texto || quietoVuelo()) return;
  const compo = origen?.closest(".compo") ?? document.querySelector(".compo");
  if (!compo) return;
  const de = centro(origen) ?? centro(compo.querySelector(".lt-nec-zona"));
  if (!de) return;
  const img =
    origen?.closest(".fp-op")?.querySelector<HTMLImageElement>(".fp-marco img") ??
    (origen?.dataset.num ? origen.closest(".tp")?.querySelector<HTMLImageElement>(`.fp-vista-una[data-de="${origen.dataset.num}"] img`) : null);
  const fotoSrc = img && img.complete && img.naturalWidth > 0 ? (img.currentSrc || img.src) : null;
  // El destino se mide dos cuadros después: la respuesta ya salió y el logo ya volvió a su lugar de trabajo (si no, apuntaría al aire).
  const despegar = () => {
    const logoEl =
      compo.querySelector('.lt[data-fase="fuera"]:not(.lt-necesita) .lt-as-caja') ??
      compo.querySelector(".lt-nec-sede") ??
      compo.querySelector(".caja .marca-modelo .mm-logo");
    const a = centro(logoEl);
    if (a) volarOpcionAlLogo({ texto, fotoSrc, de, a, alLlegar: () => pulsoLogoEn(compo) });
  };
  requestAnimationFrame(() => requestAnimationFrame(despegar));
}

const LugaresPregunta = createContext<ReadonlyMap<string, ReactNode[]>>(new Map());
export const useLugaresPregunta = () => useContext(LugaresPregunta);

export function PreguntasEnLugar({ lugar }: { lugar: string }) {
  return useLugaresPregunta().get(lugar) ?? null;
}

// --- La pila del chat -----------------------------------------------------------------------------------------------------------

/**
 * Las preguntas pendientes del modelo y del tablero. `alMandar` avisa al líder por la caja del chat.
 */
export function PreguntasDelChat({ sid, tandas, abiertas, alMandar, posiciones, enEscena = false, marcando = false, seguir, children }: {
  sid: string;
  tandas: readonly Tanda[];
  abiertas: readonly Tarjeta[];
  posiciones: ReadonlyMap<string, string>;
  /** `true`: la pregunta vive adentro de la escena «Te necesita» de LogoTrabaja, no en la conversación ni en la hoja. */
  enEscena?: boolean;
  /** `enHoja`: la tarjeta de una pregunta para la hoja del celular (HojaCelular.tsx), que ahí no va en la conversación. */
  /** `salto`: el pie es la cápsula «hay una pregunta», y la caja de abajo lo dice con un atributo (tarjeta-pregunta.css). */
  /** `preguntaPanel`: la pregunta armada para la escena «Te necesita» cuando `enEscena` es true. */
  children: (pie: ReactNode, enHoja: (clave: string) => ReactNode, salto: boolean, preguntaPanel?: PreguntaEscena | null) => ReactNode;
  alMandar: (texto: string) => void;
  /** Toda opción se marca y la manda «Enviar», también con el mouse («Mientras dormías», hilo/dormias/). */
  marcando?: boolean;
  /** Con la tarjeta suelta (`enHoja`) y otras de la tanda sin contestar: a dónde lleva «Seguir». */
  seguir?: () => void;
}) {
  useIdioma();
  const angosto = useAngosto();
  const chat = `lider:${sid}`;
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
  const [enviado, setEnviado] = useState<Enviado | null>(null);
  useEffect(() => {
    if (!enviado) return;
    const reloj = setTimeout(() => setEnviado(null), AVISO_ENVIADO_MS);
    return () => clearTimeout(reloj);
  }, [enviado]);
  /** Deja en la caja del chat un texto listo para corregir: el que preguntó ya siguió. */
  const corregirEnLaCaja = (pregunta: string, antes: string) =>
    llenarBorrador(chat, sumarAlBorrador(leerBorrador(chat).texto, tr("pregunta.cambiarTexto", { pregunta, respuesta: antes })));
  /** «B, Manta» cuando hubo que marcarla; con un clic, la etiqueta como se ve. */
  const seMarcaAca = (opciones: Tarjeta["opciones"]) => (marcando ? opciones.length > 0 : seMarca(opciones, esTactil()));
  const comoSeLee = (t: Tarjeta, o: OpcionTarjeta) => {
    if (!seMarcaAca(t.opciones)) return o.etiqueta;
    const r = rotuloDeOpcion(o.etiqueta, o.id, t.opciones.findIndex((x) => x.id === o.id));
    return `${r.letra}, ${r.corto}`;
  };
  const guardar = (id: string, es: Eleccion[]) => {
    elecciones.set(id, es);
    setError(null);
    repintar();
  };

  /** No se guardó: se dice por qué y se mira qué sigue abierto de verdad (la pudo haber contestado otro aparato, o retirado el líder). */
  const noSalio = (clave: string, e: unknown) => {
    marcar(clave, false);
    setError(mensaje(e));
    void ponerPedidosAlDia(sid).catch(() => {});
  };

  /** Manda las respuestas de una tanda al modelo en el mismo instante (la animación de vuelo nunca demora el envío). */
  const enviarTanda = (tanda: Tanda, es: Eleccion[], origen?: HTMLElement | null, copia?: string | null) => {
    if (ocupadas.has(tanda.id)) return;
    marcar(tanda.id, true);
    const answers = armar(tanda.preguntas, es);
    const dicho = tanda.preguntas.map((q, k) => {
      const t = abiertas.find((x) => x.clave === `${tanda.id}#${k}`);
      const o = t?.opciones.find((x) => respuesta(q, es[k]) === x.id);
      return t && o ? comoSeLee(t, o) : respuesta(q, es[k]);
    }).filter((x) => x && x !== "-").join(" · ");
    const pregunta = tanda.preguntas.map((q) => q.question).join(" · ");
    const pedido = fuente.liderPermiso(sid, tanda.id, true, undefined, answers);
    const resumen = copia ?? copiaDeRespuesta({ texto: Object.values(answers).filter(Boolean).join(", ") });
    if (enEscena) lanzarVueloRespuesta(origen, resumen);
    pedido
      .then(() => {
        elecciones.delete(tanda.id);
        borrarRespuesta(chat, (c) => c.startsWith(`${tanda.id}#`));
        tanda.preguntas.forEach((_, k) => soltarDictado(chat, `${tanda.id}#${k}`));
        contestarPregunta(sid, tanda.id, tanda.tool_use_id, { texto: resultadoRespuestas(answers), error: false });
        marcar(tanda.id, false);
        setEnviado({
          que: dicho,
          cambiar: () => {
            corregirEnLaCaja(pregunta, dicho);
            setEnviado(null);
          },
        });
        repintar();
      })
      .catch((e) => noSalio(tanda.id, e));
  };
  const saltar = (tanda: Tanda) => {
    if (ocupadas.has(tanda.id)) return;
    marcar(tanda.id, true);
    fuente
      .liderPermiso(sid, tanda.id, false, NO_CONTESTA)
      .then(() => {
        elecciones.delete(tanda.id);
        borrarRespuesta(chat, (c) => c.startsWith(`${tanda.id}#`));
        contestarPregunta(sid, tanda.id, tanda.tool_use_id, { texto: NO_CONTESTA, error: true });
        marcar(tanda.id, false);
      })
      .catch((e) => noSalio(tanda.id, e));
  };
  const esDe = (tanda: Tanda) => conContestadas(tanda.preguntas, elecciones.get(tanda.id) ?? [], tanda.contestadas, tanda.retiradas);

  /** «Cambiar» de un pedido del tablero: se le borra la respuesta y vuelve con lo que tenía. Si ya lo cerraron, se corrige por la caja. */
  const reabrir = (t: Tarjeta, tocada: NonNullable<ReturnType<typeof tocadaDe>>, que: string) => {
    if (tocada.cli.tipo !== "pregunta" || !t.item) return;
    const { opcion, texto } = tocada.cli;
    // Antes de pedirlo: la tarjeta lo lee al volver a aparecer.
    if (opcion) marcasItem.set(t.clave, opcion);
    else if (texto) ponerRespuesta(chat, t.clave, texto);
    setEnviado(null);
    fuenteTablero.responder(t.item.id, null).then(
      () => setSeleccion(t.clave),
      () => {
        marcasItem.delete(t.clave);
        borrarRespuesta(chat, (c) => c === t.clave);
        corregirEnLaCaja(t.pregunta, que);
      },
    );
  };

  /** Guarda la respuesta de un pedido del tablero y avisa al líder, que lo cierra: la misma vía del panel Tablero («Responder y avisar»). */
  const responderItem = (t: Tarjeta, tocada: ReturnType<typeof tocadaDe>, origen?: HTMLElement | null) => {
    if (!t.item || !tocada || ocupadas.has(t.clave)) return;
    marcar(t.clave, true);
    const cli = tocada.cli.tipo === "pregunta" ? { ...tocada.cli, siAbierta: true as const } : tocada.cli;
    const pedido = fuenteTablero.responder(t.item.id, cli);
    if (enEscena) lanzarVueloRespuesta(origen, copiaDeRespuesta({ texto: tocada.dice }));
    pedido.then(
      () => {
        marcar(t.clave, false);
        marcasItem.delete(t.clave);
        borrarRespuesta(chat, (c) => c === t.clave);
        soltarDictado(chat, t.clave);
        const o = tocada.cli.tipo === "pregunta" && tocada.cli.opcion ? t.opciones.find((x) => x.id === (tocada.cli as { opcion?: string }).opcion) : undefined;
        const que = o ? comoSeLee(t, o) : tocada.dice;
        setEnviado({ que, cambiar: () => reabrir(t, tocada, que) });
        alMandar(armarAviso(t.item!.item.proyecto, tocada));
      },
      (e: unknown) => {
        marcar(t.clave, false);
        setError(mensaje(e));
      },
    );
  };

  /** Un clic en una opción. Marcando (`seMarca`) no manda nada: la misma la saca. */
  const elegir = (t: Tarjeta, o: OpcionTarjeta, origen?: HTMLElement | null) => {
    const marca = seMarcaAca(t.opciones);
    if (t.origen === "modelo") {
      const tanda = tandas.find((x) => x.id === t.pedido);
      if (!tanda || t.q === undefined) return;
      // Tocar una opción reemplaza lo que ya se había contestado escribiendo.
      if (esDe(tanda)[t.q]?.otro) borrarRespuesta(chat, (c) => c === t.clave);
      const es = esDe(tanda).map((e, n) => (n === t.q ? alternar(tanda.preguntas[n], e, o.id, marca) : e));
      guardar(tanda.id, es);
      if (!marca && mandaSola(tanda.preguntas) && completo(tanda.preguntas, es)) enviarTanda(tanda, es, origen, copiaDeRespuesta({ etiqueta: o.etiqueta }));
    } else if (t.item && marca) {
      if (marcasItem.get(t.clave) === o.id) marcasItem.delete(t.clave);
      else {
        marcasItem.set(t.clave, o.id);
        // La marca reemplaza lo que se había escrito sin mandar.
        borrarRespuesta(chat, (c) => c === t.clave);
      }
      repintar();
    } else if (t.item) {
      responderItem(t, tocadaDe(t.item, o), origen);
    }
  };

  /** «Enviar» de un pedido del tablero: la opción marcada. */
  const mandarMarcada = (t: Tarjeta, origen?: HTMLElement | null) => {
    const o = t.opciones.find((x) => x.id === marcasItem.get(t.clave));
    if (t.item && o) responderItem(t, tocadaDe(t.item, o), origen);
  };

  /** Lo escrito en el campo propio de ESTA pregunta (nunca la caja del chat): es su respuesta, como «Otro». */
  const escribir = (t: Tarjeta, texto: string, origen?: HTMLElement | null) => {
    if (!texto.trim()) return;
    if (t.origen === "modelo") {
      const tanda = tandas.find((x) => x.id === t.pedido);
      if (!tanda || t.q === undefined || ocupadas.has(tanda.id)) return;
      const es = escribirEnPregunta(tanda.preguntas, esDe(tanda), t.q, texto);
      guardar(tanda.id, es);
      if (mandaSola(tanda.preguntas) && completo(tanda.preguntas, es)) enviarTanda(tanda, es, origen, copiaDeRespuesta({ texto }));
    } else if (t.item) {
      responderItem(t, tocadaDe(t.item, null, texto), origen);
    }
  };

  const descartar = (t: Tarjeta, tanda: Tanda | undefined) => {
    if (tanda) return saltar(tanda);
    if (!t.item || ocupadas.has(t.clave)) return;
    marcar(t.clave, true);
    void fuenteTablero.cerrar(t.item.id)
      .then(() => borrarRespuesta(chat, (c) => c === t.clave))
      .catch((e: unknown) => setError(mensaje(e)))
      .finally(() => marcar(t.clave, false));
  };

  const [seleccion, setSeleccion] = useState<string | null>(null);
  // Sin ninguna pregunta a la vista, el motivo se lee un rato y se va.
  const huerfano = !!error && !abiertas.length;
  useEffect(() => {
    if (!huerfano) return;
    const reloj = setTimeout(() => setError(null), 15_000);
    return () => clearTimeout(reloj);
  }, [huerfano]);
  const [cambio, setCambio] = useState(false);
  const nodos = useRef(new Map<string, HTMLDivElement>());
  const total = abiertas.length;
  // Captura estática `lider-preguntas` con `HILOS_VARIANTE=tres`: muestra la 2.ª de 3 (con ‹ y › habilitadas).
  const capturaSegunda = MODO.captura === "lider-preguntas" && MODO.variante === "tres" && !MODO.interactivo;
  const actual = seleccion === null && capturaSegunda && total >= 2 ? 1 : indicePregunta(abiertas, seleccion);
  const mover = (paso: -1 | 1) => {
    if (total < 2 || actual < 0) return;
    const actualClave = abiertas[actual].clave;
    const nueva = moverPregunta(abiertas, actualClave, paso);
    if (!nueva || nueva === actualClave) return;
    setCambio(true);
    setSeleccion(nueva);
  };
  const verActual = () => {
    if (actual < 0) return;
    const lugar = posiciones.get(abiertas[actual].clave) ?? "final";
    requestAnimationFrame(() => {
      const nodo = nodos.current.get(lugar);
      nodo?.scrollIntoView({ block: "center" });
      nodo?.focus({ preventScroll: true });
    });
  };
  useEffect(() => {
    if (total < 2 || actual < 0) return;
    const alTecla = (ev: globalThis.KeyboardEvent) => {
      const paso = pasoPorTeclaPregunta(ev);
      if (!paso) return;
      const el = ev.target as HTMLElement | null;
      if (el?.closest?.('dialog[open], [role="dialog"], .bm-fondo')) return;
      ev.preventDefault();
      const actualClave = abiertas[actual].clave;
      const nueva = moverPregunta(abiertas, actualClave, paso);
      if (!nueva || nueva === actualClave) return;
      setCambio(true);
      setSeleccion(nueva);
    };
    document.addEventListener("keydown", alTecla);
    return () => document.removeEventListener("keydown", alTecla);
  }, [total, abiertas, actual]);

  const tarjeta = (t: Tarjeta, sinTitulo = false, hoja = false, escena = false) => {
    const tanda = t.origen === "modelo" ? tandas.find((x) => x.id === t.pedido) : undefined;
    const es = tanda ? esDe(tanda) : null;
    const e = es && t.q !== undefined ? es[t.q] : undefined;
    const marca = seMarcaAca(t.opciones);
    const marcada = marcasItem.get(t.clave);
    /** La primera de la tanda (que no es ésta) que sigue sin respuesta. */
    const falta = tanda && es ? tanda.preguntas.findIndex((q, k) => k !== t.q && respuesta(q, es[k]) === "") : -1;
    return (
      <TarjetaPregunta
        t={t}
        n={actual + 1}
        total={hoja ? 1 : total}
        plegada={false}
        compacta
        hoja={hoja}
        enEscena={escena}
        sinTitulo={sinTitulo}
        alPlegar={() => {}}
        campo={{ escribir: (x, origen) => escribir(t, x, origen) }}
        borradorDe={chat}
        elegidas={e?.elegidas ?? (marcada ? [marcada] : [])}
        otro={e?.otro ?? null}
        marca={marca}
        faltan={falta >= 0}
        alSeguir={falta >= 0 && hoja && seguir ? seguir : falta >= 0 && !hoja && total > 1 ? () => {
          setCambio(true);
          setSeleccion(`${tanda!.id}#${falta}`);
        } : undefined}
        animar={cambio && !MODO.quieto}
        navegacion={
          total > 1 && !hoja
            ? {
                puedeAnterior: actual > 0,
                puedeSiguiente: actual < total - 1,
                anterior: () => mover(-1),
                siguiente: () => mover(1),
              }
            : undefined
        }
        ocupada={ocupadas.has(t.clave) || (!!tanda && ocupadas.has(tanda.id))}
        alElegir={(o, origen) => elegir(t, o, origen)}
        alEnviar={
          tanda && (marca || !mandaSola(tanda.preguntas))
            ? { listo: completo(tanda.preguntas, es!), mandar: (origen) => enviarTanda(tanda, es!, origen) }
            : !tanda && marca
              ? { listo: !!marcada, mandar: (origen) => mandarMarcada(t, origen) }
              : undefined
        }
        alSaltar={!t.opciones.length || !!tanda ? () => descartar(t, tanda) : undefined}
      />
    );
  };
  const visibles = actual >= 0 && !angosto && !enEscena ? [abiertas[actual]] : [];
  const lugares = new Map<string, ReactNode[]>();
  for (const t of visibles) {
    const lugar = posiciones.get(t.clave) ?? "final";
    const fila = (
      <div className="tp-pendientes tp-mensaje" data-guia="preguntas-chat"
        key={lugar} tabIndex={-1} ref={(nodo) => {
          if (nodo) nodos.current.set(lugar, nodo);
          else nodos.current.delete(lugar);
        }}>
        {tarjeta(t)}
      </div>
    );
    const grupo = lugares.get(lugar) ?? [];
    grupo.push(fila);
    lugares.set(lugar, grupo);
  }
  const aviso = error ? (
    <div className="caja-error" role="alert">{error}</div>
  ) : enviado ? (
    <div className="tp-enviado" role="status">
      <Check size={16} strokeWidth={2.4} aria-hidden="true" />
      <span>{tr("pregunta.enviaste", { respuesta: enviado.que })}</span>
      <button type="button" onClick={enviado.cambiar}>{tr("pregunta.cambiar")}</button>
    </div>
  ) : null;
  const enHoja = (clave: string) => {
    const t = abiertas.find((x) => x.clave === clave);
    return t ? (
      <>
        {tarjeta(t, false, true)}
        {aviso}
      </>
    ) : null;
  };
  const preguntaPanel: PreguntaEscena | null =
    enEscena && actual >= 0
      ? {
          clave: abiertas[actual].clave,
          titulo: tituloPlegadoPregunta(abiertas[actual].pregunta),
          total,
          nodo: (
            <>
              {tarjeta(abiertas[actual], false, false, true)}
              {aviso}
            </>
          ),
        }
      : null;
  return (
    <LugaresPregunta.Provider value={lugares}>
      <SidDelChat.Provider value={sid}>
        {children(
          enEscena ? (total ? null : aviso) : total && angosto ? null : total ? (
            <div className="tp-salto">
              <button type="button" className="capsula tp-chip" data-tip={tr("pregunta.ver")} onClick={verActual}>
                <ArrowUp size={14} aria-hidden="true" />
                {tr(total === 1 ? "pregunta.pendiente" : "pregunta.cantidad", { n: total })}
              </button>
              {aviso}
            </div>
          ) : aviso,
          enHoja,
          !enEscena && !!total && !angosto,
          preguntaPanel,
        )}
      </SidDelChat.Provider>
    </LugaresPregunta.Provider>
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
  /** Respuesta libre ya guardada para esta pregunta (al volver con ‹ / › se ve y se puede cambiar). */
  otro?: string | null;
  /** Fundido corto al cambiar de pregunta (no en la primera carga). */
  animar?: boolean;
  /** Flechas ‹ › para recorrer una tanda de 2 o más preguntas, deshabilitadas en los extremos. */
  navegacion?: {
    puedeAnterior: boolean;
    puedeSiguiente: boolean;
    anterior: () => void;
    siguiente: () => void;
  };
  ocupada: boolean;
  alElegir: (o: OpcionTarjeta, origen?: HTMLElement | null) => void;
  /** Tocar una opción sólo la marca (`seMarca`): la manda el botón de abajo, que dice cuál. */
  marca?: boolean;
  /** En una tanda, quedan otras sin respuesta; `alSeguir` lleva a la primera. */
  faltan?: boolean;
  alSeguir?: () => void;
  /** Con varias opciones (o varias preguntas con alguna de varias): «Enviar» al final de la tanda. */
  alEnviar?: { listo: boolean; mandar: (origen?: HTMLElement | null) => void };
  /** Sólo en una pregunta del modelo: no contestar (como Esc en la terminal). */
  alSaltar?: () => void;
  /** El campo propio de esta pregunta: lo que se escribe ahí es SU respuesta (lo de la caja del chat nunca lo es). */
  campo?: { escribir: (texto: string, origen?: HTMLElement | null) => void };
  /** La clave del borrador donde se guarda lo que se va escribiendo en el campo. */
  borradorDe?: string;
  compacta?: boolean;
  sinTitulo?: boolean;
  /** Adentro de la hoja del celular: el contexto va entero y la recomendada, en su renglón. */
  hoja?: boolean;
  /** Adentro de la escena «Te necesita» de LogoTrabaja (arriba de la caja). */
  enEscena?: boolean;
};

/**
 * Tab entra al grupo por una sola opción; las flechas pasan de una a otra y Enter elige.
 */
/** Ventana baja en la PC (una portátil con la escala de Windows al 150 %): ahí tampoco hay lugar para un título fijo. */
const BAJA = "(max-height: 34rem)";
const baja = typeof matchMedia === "function" ? matchMedia(BAJA) : null;
const useBaja = () =>
  useSyncExternalStore(
    (f) => (baja?.addEventListener("change", f), () => baja?.removeEventListener("change", f)),
    () => baja?.matches ?? false,
  );

export const TarjetaPregunta = memo(function TarjetaPregunta({ t, n, total, plegada, alPlegar, elegidas, otro, animar, navegacion, ocupada, alElegir, alEnviar, alSaltar, campo, borradorDe, compacta, sinTitulo, hoja = false, enEscena = false, marca = false, faltan = false, alSeguir }: PropsTarjeta) {
  useIdioma();
  const id = useId();
  const grupo = useRef<HTMLDivElement>(null);
  const refAnt = useRef<HTMLButtonElement>(null);
  const refSig = useRef<HTMLButtonElement>(null);
  const [claveVista, setClaveVista] = useState(t.clave);
  const [otroVisto, setOtroVisto] = useState(otro ?? "");
  const [activo, setActivo] = useState(0);
  const [mirada, setMirada] = useState(-1);
  const [escribiendo, setEscribiendo] = useState(false);
  const guardado = () => (borradorDe && leerRespuesta(borradorDe, t.clave)) || (otro ?? "");
  const [escrito, setEscrito] = useState(guardado);
  const contexto = compacta ? contextoDePregunta(t.pregunta, t.contexto) : t.contexto;
  // El contexto largo se pliega a unos renglones con «ver más»: nunca el título ni las opciones.
  const ctx = useRef<HTMLParagraphElement>(null);
  const [ctxLargo, setCtxLargo] = useState(false);
  const [ctxAbierto, setCtxAbierto] = useState(false);
  if (claveVista !== t.clave) {
    setClaveVista(t.clave);
    setOtroVisto(otro ?? "");
    setActivo(0);
    setMirada(-1);
    setEscribiendo(false);
    setEscrito(guardado());
    setCtxLargo(false);
    setCtxAbierto(false);
  } else if (otroVisto !== (otro ?? "")) {
    setOtroVisto(otro ?? "");
    setEscrito(otro ?? "");
  }
  useLayoutEffect(() => {
    const el = ctx.current;
    if (!el || ctxAbierto) return;
    const medir = () => setCtxLargo(el.scrollHeight > el.clientHeight + 1);
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [contexto, ctxAbierto, t.clave]);
  const hayDetalle = t.opciones.some((o) => o.detalle);
  const fotos = useGrupoConFotos(t.opciones);
  // En la bandeja de la PC, con foto sólo en algunas, la foto va en grande al costado: la de la opción que se mira (al empezar, la primera que tenga).
  const angosto = useAngosto();
  const vista = enEscena && !angosto && fotos.acomodo === "algunas";
  const conVista = t.opciones[mirada]?.foto ? mirada : t.opciones.findIndex((o) => o.foto);
  const mirar = (k: number) => {
    if (vista && t.opciones[k]?.foto) setMirada(k);
  };
  const etiquetaPliegue = tr(plegada ? "pregunta.desplegar" : "pregunta.plegar");
  const Flecha = plegada ? ChevronDown : ChevronUp;
  const guardada = !!otro && escrito.trim() === otro;
  const rotulos = t.opciones.map((o, k) => rotuloDeOpcion(o.etiqueta, o.id, k));
  // En una de una sola, lo escrito sin mandar reemplaza a la marca: se ve marcado sólo lo que va a salir.
  const pisada = marca && !t.varias && !!escrito.trim() && !guardada;
  const marcadas = pisada ? [] : t.opciones.flatMap((o, k) => (elegidas.includes(o.id) ? [k] : []));
  const nombreDeMarca = (k: number) => `${rotulos[k].letra}, ${rotulos[k].corto}`;
  /** El botón de mandar cuando se marca: dice siempre qué sale. */
  const envio: { texto: string; hace?: (origen?: HTMLElement | null) => void } = pisada
    ? { texto: tr(faltan ? "pregunta.guardarEscrito" : "pregunta.enviarEscrito"), hace: (origen) => campo?.escribir(escrito, origen) }
    : !marcadas.length && !otro
      ? { texto: tr(t.varias ? "pregunta.marcaVarias" : "pregunta.marcaUna") }
      : alSeguir
        ? { texto: tr("pregunta.seguir"), hace: () => alSeguir() }
        : !alEnviar?.listo
          ? { texto: tr("pregunta.falta") }
          : { texto: marcadas.length ? tr("pregunta.enviarEsto", { que: marcadas.length === 1 && !otro ? nombreDeMarca(marcadas[0]) : [...marcadas.map((k) => rotulos[k].letra), ...(otro ? [tr("pregunta.loEscrito")] : [])].join(", ") }) : tr("pregunta.enviar"), hace: alEnviar.mandar };
  /** Lo que mandan Enter en el campo y en la opción marcada. */
  const mandar = (origen?: HTMLElement | null) => {
    if (ocupada) return;
    if (!marca || t.varias) {
      if (escrito.trim() && !guardada) campo?.escribir(escrito, origen);
      else if (marca) envio.hace?.(origen);
      else if (escrito.trim()) campo?.escribir(escrito, origen);
    } else envio.hace?.(origen);
  };
  /** Con el teclado abierto, tocar un botón no le saca el foco al campo: las fotos volverían a crecer bajo el dedo. */
  const sinSacarFoco = (ev: { preventDefault: () => void }) => {
    if (escribiendo) ev.preventDefault();
  };
  const flechas = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const botones = [...(grupo.current?.querySelectorAll<HTMLButtonElement>("button.tp-op") ?? [])];
    const k = botones.indexOf(document.activeElement as HTMLButtonElement);
    if (k < 0 || !botones.length) return;
    // Marcando, Enter sobre la marcada la manda (sobre otra, la marca: es el clic del botón).
    if (marca && ev.key === "Enter" && !ev.repeat && botones[k].getAttribute("aria-pressed") === "true") {
      ev.preventDefault();
      mandar(botones[k]);
      return;
    }
    // El número que se ve en cada opción la elige, con el foco ya en las opciones (escribiendo en la caja, un número es un número).
    const pedida = /^[1-9]$/.test(ev.key) && !ev.repeat ? botones[Number(ev.key) - 1] : undefined;
    if (pedida) {
      ev.preventDefault();
      pedida.focus();
      pedida.click();
      return;
    }
    const nuevo = ev.key === "ArrowRight" || ev.key === "ArrowDown" ? (k + 1) % botones.length : ev.key === "ArrowLeft" || ev.key === "ArrowUp" ? (k - 1 + botones.length) % botones.length : ev.key === "Home" ? 0 : ev.key === "End" ? botones.length - 1 : -1;
    if (nuevo < 0) return;
    ev.preventDefault();
    setActivo(nuevo);
    botones[nuevo].focus();
  };
  const bloqueContexto = contexto ? (
        <div className="tp-ctx-bloque">
          <p className="tp-ctx" id={`${id}-ctx`} ref={ctx} data-plegado={(!ctxAbierto && !hoja) || undefined}>
            <EnLinea texto={contexto} />
          </p>
          {!hoja && (ctxLargo || ctxAbierto) ? (
            <button type="button" className="tp-mas" aria-expanded={ctxAbierto} aria-controls={`${id}-ctx`} onClick={() => setCtxAbierto((a) => !a)}>
              {tr(ctxAbierto ? "pregunta.verMenos" : "pregunta.verMas")}
            </button>
          ) : null}
        </div>
      ) : null;
  /** La foto de la pregunta va chica, al lado del contexto, así las opciones se ven sin deslizar: siempre si ellas traen fotos; si no, sólo en el celular. */
  const chica = t.foto && t.opciones.length ? (fotos.hay ? "fotos" : "texto") : undefined;
  const pocoAlto = useBaja();
  // Con la navegación al lado el título pierde la mitad del ancho; sin ella sólo gana algo yendo al rollo si es largo de verdad.
  // En el celular (o en una ventana baja), un título que no entra en un par de renglones se desliza con las opciones (un solo rollo) y la navegación queda sola arriba.
  const tituloEnRollo = enEscena && (angosto || pocoAlto) && !sinTitulo && t.pregunta.length > (total > 1 ? 60 : 120);
  const titulo = (
    <h3 key={t.clave} className="tp-q" data-larga={t.pregunta.length > 120 || undefined} data-cambio={animar || undefined}>
            {plegada ? t.pregunta : <EnLinea texto={t.pregunta} />}
          </h3>
  );
  /** Lo que se lee y se elige. En «Te necesita» se desliza adentro de su lugar: el título y el campo quedan siempre a la vista. */
  const lectura = (
    <>
      {chica ? (
        <div className="tp-ctx-fila" data-chica={chica}>
          {bloqueContexto}
          <FotoDePregunta foto={t.foto} ya={enEscena} />
        </div>
      ) : (
        <>
          {bloqueContexto}
          <FotoDePregunta foto={t.foto} ya={enEscena} />
        </>
      )}
      {t.opciones.length ? (
        <div className={fotos.hay && !vista ? "tp-opciones fp-grupo" : "tp-opciones"}>
          <div className="tp-ops" data-detalladas={hayDetalle || undefined} {...(vista ? {} : fotos.atributos)} role="group" aria-label={t.pregunta} ref={grupo} onKeyDown={flechas}>
            {t.opciones.map((o, k) => {
              const si = elegidas.includes(o.id) && !pisada;
              const boton = (
                <button
                    type="button"
                    className="capsula tp-op"
                    data-alto="boton"
                    data-num={k + 1}
                    data-mirada={(vista && k === conVista) || undefined}
                    data-sugerida={o.sugerida ? "" : undefined}
                    aria-pressed={si}
                    tabIndex={k === activo ? 0 : -1}
                    disabled={ocupada}
                    onFocus={() => {
                      setActivo(k);
                      mirar(k);
                    }}
                    onPointerEnter={() => mirar(k)}
                    onMouseDown={sinSacarFoco}
                    onClick={(ev) => alElegir(o, ev.currentTarget)}
                  >
                    {marca ? <span className="tp-letra">{rotulos[k].letra}</span> : null}
                    <span className="tp-op-nombre">
                      {si && !marca ? <Check size={14} strokeWidth={2.4} aria-hidden="true" /> : null}
                      <span>{marca ? rotulos[k].nombre : o.etiqueta}</span>
                      {o.sugerida ? <span className="tp-sug">{tr(hoja ? "hoja.recomendada" : "pregunta.sugerida")}</span> : null}
                      {si && marca ? (
                        <span className="tp-elegida">
                          <Check size={14} strokeWidth={2.6} aria-hidden="true" />
                          {tr("pregunta.laElegida")}
                        </span>
                      ) : null}
                    </span>
                    {o.detalle ? <span className="tp-op-detalle">{o.detalle}</span> : null}
                    {vista && o.foto ? <IcoFoto className="tp-op-foto" size={16} strokeWidth={1.8} aria-hidden="true" /> : null}
                  </button>
              );
              return vista ? (
                <Fragment key={o.id}>{boton}</Fragment>
              ) : (
                <OpcionConFoto key={o.id} grupo={fotos} foto={o.foto} nombre={o.etiqueta} ya={enEscena} elige>
                  {boton}
                </OpcionConFoto>
              );
            })}
          </div>
          {enEscena ? null : <div className="tp-borde" aria-hidden="true" />}
        </div>
      ) : null}
    </>
  );
  return (
    <FotosElegibles opciones={marca && !ocupada ? t.opciones.flatMap((o, k) => (o.foto ? [{ ruta: o.foto.ruta, nombre: nombreDeMarca(k), elegida: marcadas.includes(k), elegir: () => alElegir(o, null) }] : [])) : []}>
    <section className="pide tp isla" data-marca={marca || undefined} data-escribiendo={escribiendo || undefined} data-origen={t.origen} data-compacta={compacta || undefined} data-hoja={hoja || undefined} data-escena={enEscena || undefined} data-plegada={plegada || undefined} data-vista={(vista && !plegada) || undefined} style={vista ? ({ "--fp-ancha": anchaDe(fotos, t.opciones) } as CSSProperties) : undefined} aria-label={tr("pregunta.titulo")} aria-busy={ocupada || undefined}>
      {sinTitulo || (tituloEnRollo && total < 2) ? null : <div className="tp-cab">
        {compacta ? null : <CircleHelp className="tp-icono ico-renglon" size={18} strokeWidth={2} aria-hidden="true" />}
        {tituloEnRollo ? null : titulo}
        {navegacion ? (
          <nav className="tp-nav" aria-label={tr("pregunta.navegar")}>
            <button
              ref={refAnt}
              type="button"
              className="capsula tp-nav-btn"
              aria-label={tr("pregunta.anterior")}
              data-tip={tr("pregunta.anteriorTip")}
              disabled={!navegacion.puedeAnterior}
              onClick={(ev) => {
                navegacion.anterior();
                if (ev.detail === 0 && n === 2) refSig.current?.focus();
              }}
            >
              <ChevronLeft size={16} strokeWidth={2} aria-hidden="true" />
            </button>
            <span className="tp-n" aria-live="polite">{tr("pregunta.tanda", { n, total })}</span>
            <button
              ref={refSig}
              type="button"
              className="capsula tp-nav-btn"
              aria-label={tr("pregunta.siguiente")}
              data-tip={tr("pregunta.siguienteTip")}
              disabled={!navegacion.puedeSiguiente}
              onClick={(ev) => {
                navegacion.siguiente();
                if (ev.detail === 0 && n === total - 1) refAnt.current?.focus();
              }}
            >
              <ChevronRight size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          </nav>
        ) : total > 1 ? (
          <span className="tp-n">{tr("pregunta.tanda", { n, total })}</span>
        ) : null}
        {compacta ? null : <button type="button" className="capsula tp-pliegue" aria-label={etiquetaPliegue} data-tip={etiquetaPliegue} aria-expanded={!plegada} aria-controls={id} onClick={alPlegar}>
          <Flecha size={16} aria-hidden="true" />
        </button>}
      </div>}
      <div key={t.clave} id={id} className="tp-cuerpo" data-con-opciones={t.opciones.length > 0 || undefined} data-cambio={animar || undefined} hidden={plegada}>
        {enEscena && (tituloEnRollo || contexto || t.foto || t.opciones.length) ? (
          <div className="tp-rollo">
            {tituloEnRollo ? titulo : null}
            {lectura}
            <div className="tp-borde" aria-hidden="true" />
          </div>
        ) : (
          lectura
        )}
        <div className="tp-pie" data-enviar={!!alEnviar || undefined} data-campo={!!campo || undefined}>
          {campo ? (
            <CampoPregunta
              valor={escrito}
              alCambiar={(v) => {
                setEscrito(v);
                if (borradorDe) ponerRespuesta(borradorDe, t.clave, v);
              }}
              alMandar={() => mandar(null)}
              alFoco={setEscribiendo}
              ayuda={tr(t.opciones.length ? "pregunta.escribi" : "pregunta.escribiLibre")}
              apagado={ocupada}
              dictado={borradorDe ? claveDictado(borradorDe, t.clave) : undefined}
              guardada={guardada}
              icono={enEscena ? <PencilLine className="tp-campo-ico" size={15} strokeWidth={1.9} aria-hidden="true" /> : null}
            >
              {compacta && (!marca || t.varias) ? (
                <button type="button" className="capsula tp-campo-env" aria-label={tr(guardada ? "pregunta.guardada" : "pregunta.enviar")} disabled={ocupada || !escrito.trim()} onMouseDown={sinSacarFoco} onClick={(ev) => campo.escribir(escrito, ev.currentTarget)}>
                  {guardada ? <Check size={16} strokeWidth={2.2} aria-hidden="true" /> : <ArrowUp size={16} strokeWidth={2.2} aria-hidden="true" />}
                </button>
              ) : null}
            </CampoPregunta>
          ) : compacta ? null : (
            <span className="tp-escribi">{tr("pregunta.escribi")}</span>
          )}
          {marca ? (
            <button type="button" className="capsula tp-enviar" data-marca="" data-alto="boton" disabled={!envio.hace || ocupada} onMouseDown={sinSacarFoco} onClick={(ev) => envio.hace?.(ev.currentTarget)}>
              <Send size={14} strokeWidth={2.2} aria-hidden="true" />
              <span>{envio.texto}</span>
            </button>
          ) : alEnviar ? (
            <button type="button" className="capsula tp-enviar" data-alto="boton" disabled={!alEnviar.listo || ocupada} data-tip={alEnviar.listo ? undefined : tr("pregunta.falta")} onClick={(ev) => alEnviar.mandar(ev.currentTarget)}>
              <Send size={14} strokeWidth={2.2} aria-hidden="true" />
              {tr("pregunta.enviar")}
            </button>
          ) : null}
          {alSaltar ? (
            <button type="button" className="tp-saltar" disabled={ocupada} onClick={alSaltar}>
              {tr(t.origen === "modelo" ? "pregunta.saltar" : "pregunta.descartar")}
            </button>
          ) : null}
        </div>
      </div>
      {vista && !plegada ? (
        <VistaDeOpciones grupo={fotos} opciones={t.opciones} mirada={conVista} letras={marca ? rotulos.map((r) => r.letra) : t.opciones.map((_, k) => String(k + 1))} />
      ) : null}
    </section>
    </FotosElegibles>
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
  const [marcada, setMarcada] = useState<string | null>(null);
  const item = (tablero?.columnas["espera-dueno"] ?? []).find((i) => i.tipo === "pregunta" && !i.maquina && /^pa:/.test(i.clave) && i.clave.split(":")[1] === worker) ?? null;
  const pend = item ? desdeItem(item) : null;
  const t = pend && pend.opciones.length && !pend.respuesta ? tarjetaDeItem(pend) : tarjetaDeDecision(clave, texto);
  const chat = `pregunta:${worker}`;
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
        () => {
          borrarRespuesta(chat, () => true);
          setDicho(dice);
        },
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
  const marca = seMarca(t.opciones, esTactil());
  return (
    <>
      <TarjetaPregunta key={t.clave} t={t} n={1} total={1} plegada={plegada === t.clave} alPlegar={() => setPlegada(plegada === t.clave ? null : t.clave)} elegidas={marcada ? [marcada] : []} ocupada={ocupada} marca={marca}
        alElegir={(o) => (marca ? setMarcada((m) => (m === o.id ? null : o.id)) : contestar(o))}
        alEnviar={marca ? { listo: !!marcada, mandar: () => contestar(t.opciones.find((o) => o.id === marcada) ?? null) } : undefined}
        campo={{ escribir: (x) => contestar(null, x) }} borradorDe={chat} />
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
          <Marca k={`dec:${tanda.id}#${k}`} />
          <section className="pq-hilo isla" data-pregunta-hilo="" aria-label={tr("pregunta.titulo")}>
            <div className="pq-hilo-cab">
              <CircleHelp className="tp-icono ico-renglon" size={17} strokeWidth={2} aria-hidden="true" />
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
              <Texto texto={p.porChat ? tr("pregunta.contestaste", { texto: p.respuesta }) : p.respuesta} propio />
            </div>
          ) : null}
          {tanda.ts !== null && (p.descartada || p.respuesta !== null) ? (
            <div className="hora" data-der="">
              <span className="hora-t" data-tip={cuandoLargo(tanda.ts)}>{cuando(tanda.ts)}</span>
            </div>
          ) : null}
        </Fragment>
      ))}
    </>
  );
});

/**
 * La vista de una decisión (pregunta, opciones con fotos si las traía, y cuál se eligió o si sigue esperando) para reusar desde las
 * rayitas sin copiar el dibujo de las opciones ni de las fotos.
 */
export const VistaDecision = memo(function VistaDecision({ d }: { d: DecisionMarca }) {
  useIdioma();
  const fotos = useGrupoConFotos(d.opciones);
  const libre = d.estado === "elegida" && d.elegida && !d.elegidas.length;
  return (
    <div className="vd-dec" data-estado={d.estado}>
      <p className="pq-hilo-q vd-q">
        <EnLinea texto={d.pregunta} />
      </p>
      <FotoDePregunta foto={d.foto} />
      {d.opciones.length ? (
        <div className={fotos.hay ? "tp-opciones fp-grupo vd-ops-caja" : "tp-opciones vd-ops-caja"}>
          <ul className={fotos.hay ? "tp-ops vd-ops" : "pq-hilo-ops vd-ops"} {...fotos.atributos} aria-label={tr("pregunta.opciones")}>
            {d.opciones.map((o) => {
              const si = d.elegidas.includes(o.id);
              const cuerpo = (
                <div className="pq-hilo-op vd-op" data-elegida={si ? "" : undefined} data-atenuada={d.estado === "elegida" && !si ? "" : undefined}>
                  {si ? <Check className="pq-hilo-ok" size={13} strokeWidth={2.8} aria-hidden="true" /> : null}
                  <span className="pq-hilo-et">{o.etiqueta}</span>
                  {si ? <span className="pq-hilo-marca">{tr("pregunta.elegida")}</span> : null}
                </div>
              );
              return (
                <li key={o.id} className="vd-li" data-elegida={si ? "" : undefined} data-atenuada={d.estado === "elegida" && !si ? "" : undefined}>
                  <OpcionConFoto grupo={fotos} foto={o.foto} nombre={o.etiqueta}>
                    {cuerpo}
                  </OpcionConFoto>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {libre && d.elegida ? (
        <p className="vd-libre">
          <Check className="pq-hilo-ok" size={13} strokeWidth={2.6} aria-hidden="true" />
          <span>{tr("pregunta.elegiste", { respuesta: d.elegida })}</span>
        </p>
      ) : null}
      {d.estado === "descartada" ? (
        <p className="vd-descartada">
          <CircleSlash size={13} strokeWidth={2} aria-hidden="true" />
          <span>{tr("pregunta.noContestada")}</span>
        </p>
      ) : null}
    </div>
  );
});
