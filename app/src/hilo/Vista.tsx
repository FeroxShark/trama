// El panel derecho: la vista de un hilo (B3). Migas con el estado, la
// conversación de `pa --hilo` (paginada hacia arriba, el trabajo de cada turno
// colapsado) y la línea de meta. A un worker no se le escribe (B12): se habla
// con su líder; la vista es de sólo lectura, con Parar mientras trabaja y
// "Pasárselo a un líder" si pide algo y no tiene líder.
// Un líder (sesión jefe) abre su chat (src/hilo/Lider.tsx); uno de sus subagentes, sus pasos (src/hilo/Subagente.tsx).
import { ChipEspera } from "../barra/Espera";
import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Check, Archive, Cpu, MessageSquare, Square, Timer, X } from "lucide-react";
import { comoSettle, sinMaquina, VERSION, type Estado, type Hilo, type Lider, type Mensaje, type Tokens } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { useAngosto } from "../angosto";
import { Lado } from "./Lado";
import { MasDeLider, MasDeWorker } from "./MasCabecera";
import { motivoCola } from "./estado-chat-logica";
import { otrosEsperan } from "./hoja-celular-logica";
import { Filos } from "./Filos";
import { effortsDe } from "./modelos";
import { PildoraTrabajando } from "./PildoraTrabajando";
import { LogoCabecera } from "./LogoCabecera";
import "./cabecera-composer.css";
import { IconoMaquina, MaquinaMigas } from "../barra/Maquina";
import { arrancando, nombreCarpeta } from "../barra/arbol";
import { useTitulos } from "../barra/titulos";
import { MODO } from "../modo";
import { latir } from "../barra/latido";
import type { Como, Salida } from "../barra/arbol";
import { AccionesWorker, CerrarLider, SettleLider, useRemoto } from "../barra/Fila";
import { cierre, ChipFalta, Reloj, tareaDe, textoEstado, tipoDe } from "../barra/piezas";
import { colaCabeceraWorker } from "./cabecera-worker";
import { Leyendo } from "./Leyendo";
import { t as tr } from "../i18n";
import { useIdioma } from "../i18n/react";
import { pintorDura } from "../tiempo";
import { Contexto } from "./Contexto";
import { ChatLider } from "./Lider";
import { BotonDormir } from "./Dormir";
import { BotonEstado } from "./EstadoChat";
import { CabeceraModelo } from "./CabeceraModelo";
import { EscenaWorker } from "./EscenaWorker";
import { MaquinaDelChat, SidDelChat } from "./maquina-chat";
import { Marca } from "./Marca";
import { Texto } from "./Texto";
import { Hora, Turno } from "./Turno";
import { Sistema, type IntegrarAviso } from "./Sistema";
import { juntar, partirDecision, turnos, type Item } from "./turnos";
import { pasarConRespuesta, TarjetaDecision } from "./Preguntas";
import { aLaVista, anotar, bajar, noLlena, seguir } from "./seguir";
import { anotarScroll, faltaLlegar, guardarAncla, restaurarScroll, retomarScroll, soltarScroll, medirArriba, anclaDe, type Ancla } from "./scrollGuardado";
import { useCompactando } from "./compactando";
import { Compactando } from "./Posta";
import { usePrensa } from "./cerebro/LogoPrensa";
import { useSeguir } from "./useSeguir";
import { useChatEscritorio } from "./rueda-chat";
import { mensaje } from "../puente";
import { usePasos } from "./usePasos";
import { recientes } from "../datos/recientes";
import { vistaDe } from "../datos/pasos";
import { durWorker, filasPlaza, Tiempo, VistaWorker, WorkerExtras } from "./Worker";
import { vaBien } from "./worker-escenario/escenario-logica";
import { durCorta } from "./worker-datos";
import { Info, Tooltip } from "../ui/apoyo";
import { EstadoSub, SubagenteMigas, VistaSubagente } from "./Subagente";
import type { Subagente } from "../../electron/subagentes";
import { activo as subActivo } from "../barra/subagentes-logica";
import type { GrafoFlujo } from "./flujo/flujo-logica";
import type { AccionesCajon } from "./flujo/InspectorNodo";
import { ResumenLiderCab } from "./flujo/ResumenLiderCab";
import { traer } from "../perezoso";

const FlujoCanvas = lazy(() => traer("FlujoCanvas", () => import("./flujo/FlujoCanvas")).then((m) => ({ default: m.FlujoCanvas })));

const CLAVE_ANCHO_CHAT_B3 = "hilos:flujo:anchoChat";
const ANCHO_CHAT_DEF = 370;
const ANCHO_CHAT_MIN = 260;
const ANCHO_CHAT_MAX = 640;

function leerAnchoChat(): number {
  try {
    const v = Number(localStorage.getItem(CLAVE_ANCHO_CHAT_B3));
    return Number.isFinite(v) && v >= ANCHO_CHAT_MIN && v <= ANCHO_CHAT_MAX ? v : ANCHO_CHAT_DEF;
  } catch {
    return ANCHO_CHAT_DEF;
  }
}

export type FlujoVista = {
  disponible: boolean;
  abierto: boolean;
  alAlternar: () => void;
  grafo: GrafoFlujo;
  seleccionado: string | null;
  alSeleccionar: (id: string) => void;
  maximizado: boolean;
  alAlternarMaximizar: () => void;
  alCerrarDetalle: () => void;
  acciones: AccionesCajon;
};

/** Lo que manda la caja de un líder: texto, modelo y esfuerzo. */
export type Envio = { texto: string; modelo: string; effort: string; de?: string };

/** Un subagente abierto: su clave (`claveSub`), lo último que se supo de él (si se sabe) y su líder. */
export type SubAbiertoVista = { clave: string; u: Subagente | null; lider: Lider | null };

/** Scrolleando a menos de esto del tope se pide la página anterior. */
const MARGEN_PAGINA = 400;

type Props = {
  h: Hilo | null;
  /** El estado que se muestra (el optimista mientras corre un Cerrar). */
  estado: Estado | null;
  /** El Settle propio del worker (`salidaWorker`): terminó y no tiene líder a la vista. `null`, sin botones. */
  settle: Salida | null;
  /** Abierto un líder en vez de un hilo. */
  lider: Lider | null;
  /** Las corridas de ese líder, también las terminadas (la tarjeta «Cómo va»). */
  corridas?: readonly Hilo[];
  /** Abierto un subagente de un líder (sólo se mira). */
  sub?: SubAbiertoVista | null;
  /** El Settle del líder abierto: las ramas sin integrar, o `null` si no puede (responde o tiene workers vivos). */
  settleLider: number | null;
  /** Abierto el chat de un líder nuevo (todavía sin sesión). */
  liderNuevo: boolean;
  alLiderCreado: (sid: string, e: Envio) => void;
  /** /clear en la caja de un líder: uno nuevo, limpio. */
  alLiderNuevo: () => void;
  alCerrarLider: (sid: string, motivo: string) => void;
  alSettleLider: (sid: string) => void;
  /** Los líderes y cómo abrir uno: el chat lleva al que siguió después de un relevo (B19). */
  lideres?: ReadonlyMap<string, Lider>;
  alAbrirLider?: (id: string) => void;
  /** Abre el hilo de un worker: los ids de un aviso de Trama en la conversación. */
  alAbrirHilo?: (id: string) => void;
  integrar?: IntegrarAviso;
  barraAbierta: boolean;
  alAlternarBarra: () => void;
  /** En el celular: traer Misión. Sin función, este chat no tiene. */
  alMision?: () => void;
  alCerrar: (id: string, como?: Como) => void;
  /** "Pasárselo a un líder": abre uno nuevo con la caja llena. Rechaza si no se pudo armar el mensaje. */
  alPasar: (h: Hilo) => Promise<void>;
  /** Retomar (B22): un líder nuevo se hace cargo de lo que murió con commits. */
  alRetomar: (id: string) => void;
  /** Mapa de flujo interactivo B3 al costado del chat del líder. */
  flujo?: FlujoVista;
};

export function Vista({
  h,
  estado,
  settle,
  lider,
  corridas,
  sub = null,
  settleLider,
  liderNuevo,
  alLiderCreado,
  alLiderNuevo,
  alCerrarLider,
  alSettleLider,
  lideres,
  alAbrirLider,
  alAbrirHilo,
  integrar,
  barraAbierta,
  alAlternarBarra,
  alMision,
  alCerrar,
  alPasar,
  alRetomar,
  flujo,
}: Props) {
  useIdioma();
  // En el celular la cabecera es un solo piso: el estado va en el renglón del título y lo demás, en el «⋯» (MasCabecera.tsx).
  const angosto = useAngosto();
  const lado = barraAbierta ? tr("comun.ocultarBarra") : tr("comun.mostrarBarra");
  const titulos = useTitulos();
  // Encargo en otra máquina sin poder mandarle nada: se dice en la cabecera, como en la fila.
  const remoto = useRemoto(h);
  const t = estado && h ? tipoDe(h, estado) : undefined;
  // Los pasos de un worker (src/hilo/Worker.tsx): `undefined` leyendo, `null` o sin transcript, la vista de siempre.
  const pasos = usePasos(h && estado ? h.id : sub && !lider ? sub.clave : null);
  const conPasos = pasos && pasos.hay ? pasos : null;
  // Sin transcript el escenario igual se ve cuando no hay conversación que mostrar: en la cola o sin conexión a la otra máquina.
  const sinPasos = h && estado && !conPasos && ((h.en_cola && estado === "trabajando") || remoto?.estado === "sinConexion") ? vistaDe({ id: h.id, hay: false }) : null;
  const enEscena = conPasos ?? sinPasos;
  const cola = h ? colaCabeceraWorker({ commits: h.commits, archivos: conPasos?.encabezado.archivos.length ?? 0 }) : "";
  const vive = sub && !h ? (sub.u ? subActivo(sub.u) : false) : estado === "trabajando" || estado === "colgado";
  const [anchoChat, setAnchoChat] = useState(leerAnchoChat);
  const [chatPlegado, setChatPlegado] = useState(false);
  const [tirandoChat, setTirandoChat] = useState(false);
  useEffect(() => {
    if (t?.tipo === "nec") latir();
  }, [t]);

  const arrastrarDivisorChat = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (chatPlegado) return;
    e.preventDefault();
    setTirandoChat(true);
    const x0 = e.clientX;
    const w0 = anchoChat;
    let ultimo = w0;
    const mover = (e2: PointerEvent) => {
      ultimo = Math.max(ANCHO_CHAT_MIN, Math.min(ANCHO_CHAT_MAX, Math.round(w0 + (e2.clientX - x0))));
      setAnchoChat(ultimo);
    };
    const soltar = () => {
      setTirandoChat(false);
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", soltar);
      try {
        localStorage.setItem(CLAVE_ANCHO_CHAT_B3, String(ultimo));
      } catch {
        // sin storage
      }
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", soltar);
  };

  const teclaDivisorChat = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const delta = e.key === "ArrowLeft" ? -24 : 24;
    const next = Math.max(ANCHO_CHAT_MIN, Math.min(ANCHO_CHAT_MAX, anchoChat + delta));
    setAnchoChat(next);
    try {
      localStorage.setItem(CLAVE_ANCHO_CHAT_B3, String(next));
    } catch {
      // sin storage
    }
  };

  const mostrarFlujo = Boolean((lider || liderNuevo) && !h && !sub && flujo?.disponible && flujo.abierto);
  const chatLider = !h && Boolean(lider || liderNuevo);
  const alinearCabecera = chatLider && !mostrarFlujo;
  const cuentaFlujo = flujo ? flujo.grafo.resumen.corriendo + flujo.grafo.resumen.decision + flujo.grafo.resumen.error + flujo.grafo.resumen.cola : 0;
  const totalFlujo = flujo ? Math.max(0, flujo.grafo.nodos.length - 1) : 0;
  const maquinaVista = h
    ? (h.maquina ?? sinMaquina(h.id).maquina ?? null)
    : sub && !lider
      ? (sub.lider?.maquina ?? (sub.lider ? sinMaquina(sub.lider.id).maquina : undefined) ?? null)
      : (lider?.maquina ?? (lider ? sinMaquina(lider.id).maquina : undefined) ?? null);

  // «Va bien» sólo mientras corre, sin trabarse y sin que lo último ni las pruebas hayan fallado.
  const vaBienDicho = !!conPasos && estado === "trabajando" && !h?.en_cola && vaBien(conPasos.pasos);
  const estadoWorker =
    h && estado ? (
      t?.tipo === "falta" ? (
        <ChipFalta className="chip-falta-cab" />
      ) : (
        <span className={`estado c-${t?.tipo ?? "cerrado"}`} data-va-bien={vaBienDicho ? "" : undefined}>
          {vaBienDicho ? <Check className="estado-bien" size={13} strokeWidth={2.4} aria-hidden="true" /> : <i className="estado-punto">{t?.tipo === "nec" ? <span className="halo" /> : null}</i>}
          <span className="estado-t">{vaBienDicho ? tr("esc.vaBien") : angosto && t?.tipo === "cola" ? tr(`cola.corta.${motivoCola(h.cola_motivo)}`) : textoEstado(h, estado) ?? cierre(estado)}</span>
        </span>
      )
    ) : null;
  const estadoLider = lider ? (
    <>
      {lider.espera && !lider.ocupado && !lider.caido ? <ChipEspera espera={lider.espera} /> : null}
      <PildoraTrabajando l={lider} />
    </>
  ) : null;

  return (
    <main
      className="hilo"
      data-chat-lider={chatLider ? "" : undefined}
      // Lo mismo que `:has(> .migas-chat)`, para las reglas que terminan en una etiqueta (#2440).
      data-migas-chat={alinearCabecera ? "" : undefined}
      style={chatLider ? { "--modo-bypass-corto": JSON.stringify(tr("modo.bypassCorto")) } as CSSProperties : undefined}
    >
      {angosto ? <Filos alLista={alAlternarBarra} alMision={alMision} /> : null}
      <header className={alinearCabecera ? "migas migas-chat" : "migas"}>
        <Lado etq={lado} alAlternar={alAlternarBarra} esperan={angosto && lider && lideres ? otrosEsperan(lideres.values(), lider.id) : 0} />
        {h && estado ? (
          <>
            <div className="ruta" data-desliza>
              <b className="ruta-tit" title={tareaDe(h)}>{h.titulo || tareaDe(h)}</b>
              <span className="ruta-sub cab-worker">
                {angosto ? estadoWorker : null}
                {angosto && (vive || durWorker(h, conPasos) !== null) ? <span className="wk-tiempo"><Tiempo inicio={h.inicio} dur={durWorker(h, conPasos)} vive={vive} /></span> : null}
                <span className="cab-proy" title={nombreCarpeta(h.proyecto, MODO.usuario, tr("barra.home"), titulos[h.proyecto])}>{nombreCarpeta(h.proyecto, MODO.usuario, tr("barra.home"), titulos[h.proyecto])}</span>
                {angosto ? <MaquinaMigas maquina={h.maquina} /> : null}
                <CabeceraModelo modelo={conPasos?.encabezado.modelo ?? h.modelo} titulo="" effort={conPasos?.encabezado.effort ?? h.effort ?? null} niveles={effortsDe(conPasos?.encabezado.modelo ?? h.modelo)} />
                {cola && !angosto ? <span>{`· ${cola}`}</span> : null}
              </span>
            </div>
            {angosto ? (
              <MasDeWorker h={h} vista={conPasos} vive={vive} cola={cola} remoto={remoto} />
            ) : (
              <>
                {remoto && !remoto.manda ? (
                  <span className="maq-m" data-maquina-estado={remoto.estado} role="status" data-tip={remoto.estado === "soloLectura" ? tr("maquina.soloLecturaTip", { maquina: remoto.nombre }) : undefined}>
                    <IconoMaquina maquina={remoto.id} />
                    {tr(remoto.estado === "sinConexion" ? "maquina.estadoCaida" : remoto.estado === "soloLectura" ? "maquina.estadoLectura" : "maquina.estadoConectando")}
                  </span>
                ) : (
                  <MaquinaMigas maquina={h.maquina} />
                )}
                {estadoWorker}
                {conPasos ? (
                  <WorkerExtras h={h} vista={conPasos} vive={vive} />
                ) : (
                  <Info lado="abajo" etiqueta={tr("wk.info")}>
                    <dl className="wk-datos">
                      {filasPlaza(h, vive).map(([k, dato, mono]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd className={mono ? "mono" : undefined}>{dato}</dd>
                        </div>
                      ))}
                    </dl>
                  </Info>
                )}
              </>
            )}
          </>
        ) : sub && !lider ? (
          <>
            <div className="ruta" data-desliza>
              <b className="ruta-tit" title={sub.u?.descripcion}>{sub.u?.descripcion ?? tr("subv.marca")}</b>
              {sub.lider || (angosto && sub.u) ? (
                <span className="ruta-sub">
                  {angosto ? <EstadoSub u={sub.u} vive={vive} /> : null}
                  {sub.lider ? <>{nombreCarpeta(sub.lider.proyecto, MODO.usuario, tr("barra.home"), titulos[sub.lider.proyecto])} / {sub.lider.nombre}</> : null}
                </span>
              ) : null}
            </div>
            <SubagenteMigas u={sub.u} lider={sub.lider} vista={conPasos} vive={vive} angosto={angosto} />
          </>
        ) : lider || liderNuevo ? (
          <>
            {/* En el celular el logo que trabaja tiene su lugar antes del título: en el renglón de abajo no entra. */}
            {lider && angosto ? <LogoCabecera l={lider} /> : null}
            <div className="ruta" data-desliza>
              <b className="ruta-tit" title={lider?.nombre || undefined}>{lider ? lider.nombre || tr("lider.sesionJefe") : tr("lider.nuevo")}</b>
              {lider ? (
                <span className="ruta-sub cab-lider">
                  {angosto ? estadoLider : null}
                  <span className="cab-proy" title={nombreCarpeta(lider.proyecto, MODO.usuario, tr("barra.home"), titulos[lider.proyecto])}>{nombreCarpeta(lider.proyecto, MODO.usuario, tr("barra.home"), titulos[lider.proyecto])}</span>
                  <MaquinaMigas maquina={lider.maquina} />
                  <CabeceraModelo modelo={lider.modelo} titulo={lider.titulo} effort={lider.effort ?? null} niveles={effortsDe(lider.modelo)} />
                </span>
              ) : (
                <span className="ruta-sub">{tr("lider.nuevoSub")}</span>
              )}
            </div>
            {lider ? <ResumenLiderCab lider={lider} soloAnillo={angosto} /> : null}
            {angosto ? null : estadoLider}
            {lider && !angosto ? <BotonEstado sid={lider.id} /> : null}
            {lider?.origen === "app" && !angosto && !lider.caido ? <BotonDormir sid={lider.id} /> : null}
            {flujo?.disponible && !(angosto && lider) ? (
              <button
                type="button"
                className="flujo-toggle"
                aria-pressed={flujo.abierto}
                aria-label={tr(flujo.abierto ? "flujo.ocultar" : "flujo.mostrar")}
                data-tip={tr(flujo.abierto ? "flujo.ocultar" : "flujo.mostrar")}
                onClick={flujo.alAlternar}
              >
                <Cpu size={13} strokeWidth={1.9} aria-hidden />
                <span className="flujo-toggle-t">{tr("flujo.boton")}</span>
                {cuentaFlujo > 0 || totalFlujo > 0 ? (
                  <span className="flujo-toggle-n">{cuentaFlujo > 0 ? cuentaFlujo : totalFlujo}</span>
                ) : null}
              </button>
            ) : null}
          </>
        ) : null}
        {/* Quieto, Settle (a uno de la app también lo cierra); respondiendo, Cerrar líder (sólo los de la app). */}
        {angosto && !h && lider ? (
          <MasDeLider key={lider.id} l={lider} flujo={flujo} ramas={settleLider} alSettle={alSettleLider} alCerrar={alCerrarLider} />
        ) : !h && lider && !lider.remota && settleLider !== null ? (
          <SettleLider
            key={lider.id}
            l={lider}
            ramas={settleLider}
            alSettle={alSettleLider}
            className="btn2"
            armado={MODO.captura === "settle-confirmar"}
            icono={<Archive className="cab-ico" size={14} strokeWidth={1.9} aria-hidden />}
          />
        ) : !h && lider?.origen === "app" ? (
          <CerrarLider key={lider.id} l={lider} alCerrar={alCerrarLider} className="btn2" icono={<X className="cab-ico" size={14} strokeWidth={1.9} aria-hidden />} />
        ) : null}
      </header>
      <MaquinaDelChat.Provider value={maquinaVista}>
      {h && estado && pasos === undefined ? (
        <Leyendo key={h.id} espera />
      ) : h && estado && enEscena ? (
        <SidDelChat.Provider value={h.id}>
          <VistaWorker key={h.id} h={h} estado={estado} vista={enEscena} settle={settle} alCerrar={alCerrar} alRetomar={alRetomar} alPasar={alPasar} />
        </SidDelChat.Provider>
      ) : h && estado ? (
        <SidDelChat.Provider value={h.id}>
          <Cuerpo key={h.id} h={h} estado={estado} settle={settle} alCerrar={alCerrar} alRetomar={alRetomar} alPasar={alPasar} alAbrirHilo={alAbrirHilo} integrar={integrar} />
        </SidDelChat.Provider>
      ) : sub && !lider && pasos === undefined ? (
        <Leyendo key={sub.clave} />
      ) : sub && !lider ? (
        conPasos ? (
          <SidDelChat.Provider value={sub.clave}>
            <VistaSubagente key={sub.clave} u={sub.u} vista={conPasos} vive={vive} />
          </SidDelChat.Provider>
        ) : (
          <div className="vacio">
            <span data-desliza>{tr("subv.sinTranscript")}</span>
          </div>
        )
      ) : lider || liderNuevo ? (
        mostrarFlujo && flujo ? (
          <div className="hilo-b3">
            <div className="hilo-b3-chat" data-plegado={chatPlegado ? "true" : undefined} style={chatPlegado ? undefined : { width: `${anchoChat}px` }}>
              {chatPlegado ? (
                <>
                  <Tooltip texto={tr("flujo.mostrarChat")}>
                    <button
                      type="button"
                      className="flujo-cab-btn"
                      aria-label={tr("flujo.mostrarChat")}
                      onClick={() => setChatPlegado(false)}
                    >
                      <MessageSquare size={15} strokeWidth={1.8} />
                    </button>
                  </Tooltip>
                  <span className="hilo-b3-tira-rot">{tr("flujo.chatTira")}</span>
                </>
              ) : (
                <ChatLider
                  key={lider?.id ?? "nuevo"}
                  l={lider}
                  corridas={corridas}
                  conCabecera
                  alCreado={alLiderCreado}
                  alNuevo={alLiderNuevo}
                  lideres={lideres}
                  alAbrirLider={alAbrirLider}
                  alAbrirHilo={alAbrirHilo}
                  integrar={integrar}
                  archivar={
                    !lider?.caido ? null : settleLider !== null ? (
                      <SettleLider l={lider} ramas={settleLider} alSettle={alSettleLider} className="btn2" />
                    ) : (
                      <CerrarLider l={lider} alCerrar={alCerrarLider} className="btn2" quitar />
                    )
                  }
                />
              )}
            </div>
            <div
              role="separator"
              tabIndex={0}
              className="hilo-b3-divisor"
              data-activo={tirandoChat ? "true" : undefined}
              aria-orientation="vertical"
              aria-label={tr("flujo.divisor")}
              aria-valuemin={ANCHO_CHAT_MIN}
              aria-valuemax={ANCHO_CHAT_MAX}
              aria-valuenow={anchoChat}
              onPointerDown={arrastrarDivisorChat}
              onDoubleClick={() => setChatPlegado((p) => !p)}
              onKeyDown={teclaDivisorChat}
            />
            <Suspense fallback={null}>
              <FlujoCanvas
                grafo={flujo.grafo}
                seleccionado={flujo.seleccionado}
                alSeleccionar={flujo.alSeleccionar}
                maximizado={flujo.maximizado}
                alAlternarMaximizar={flujo.alAlternarMaximizar}
                lider={lider}
                acciones={flujo.acciones}
                alCerrarDetalle={flujo.alCerrarDetalle}
                tituloSesion={lider ? lider.nombre || tr("lider.sesionJefe") : tr("lider.nuevo")}
              />
            </Suspense>
          </div>
        ) : (
          <ChatLider
            key={lider?.id ?? "nuevo"}
            l={lider}
            corridas={corridas}
            conCabecera
            alCreado={alLiderCreado}
            alNuevo={alLiderNuevo}
            lideres={lideres}
            alAbrirLider={alAbrirLider}
            alAbrirHilo={alAbrirHilo}
            integrar={integrar}
            archivar={
              // Si no se puede retomar: Archivar; con algún worker todavía trabajando, al menos sacarlo de la barra.
              !lider?.caido ? null : settleLider !== null ? (
                <SettleLider l={lider} ramas={settleLider} alSettle={alSettleLider} className="btn2" />
              ) : (
                <CerrarLider l={lider} alCerrar={alCerrarLider} className="btn2" quitar />
              )
            }
          />
        )
      ) : (
        <div className="vacio">
          <span data-desliza>{tr("vista.elegi")}</span>
        </div>
      )}
      </MaquinaDelChat.Provider>
    </main>
  );
}

type Pagina = { mensajes: Mensaje[]; desde: number; hasta: number; usage: Tokens | null; sinTranscript: boolean; transcript: string | null };

/** La conversación vista de cada worker, para pintarla en el primer cuadro al volver. */
const paginas = recientes<Pagina>(8, 800, (p) => p.mensajes.length);
/** Más que esto no se recuerda: quedan los últimos (lo anterior se vuelve a pedir al subir). */
const RECORDADOS = 200;

type PropsCuerpo = Pick<Props, "settle" | "alCerrar" | "alRetomar" | "alPasar" | "alAbrirHilo" | "integrar"> & { h: Hilo; estado: Estado };

function Cuerpo({ h, estado, settle, alCerrar, alRetomar, alPasar, alAbrirHilo, integrar }: PropsCuerpo) {
  const [pag, setPag] = useState<Pagina | null>(() => paginas.ver(h.id) ?? null);
  const [actualizando, setActualizando] = useState<boolean>(() => Boolean(paginas.ver(h.id)));
  const idioma = useIdioma();
  const [error, setError] = useState<string | null>(null);
  // El error de Parar o de Pasárselo, abajo.
  const [errorPie, setErrorPie] = useState<string | null>(null);
  const [parando, setParando] = useState(false);
  const [pasando, setPasando] = useState(false);
  const zona = useRef<HTMLDivElement>(null);
  // Qué hacer con el scroll después de pintar: al fondo, mantener lo que se ve
  // al anteponer una página (distancia al fondo), o nada.
  const scroll = useRef<{ tipo: "fondo" } | { tipo: "mantener"; alFondo: number; ancla: Ancla | null } | null>({ tipo: "fondo" });
  const pidiendo = useRef(false);
  /** Pide la página anterior si lo cargado no llena la zona (lo rearma cada página). */
  const rellenar = useRef<() => void>(() => {});
  // Pegado al fondo mientras llega contenido; si el usuario sube, se suelta (src/hilo/seguir.ts).
  const seg = useSeguir(zona);
  useChatEscritorio(zona, seg, h.id);

  // Mientras trabaja, Parar.
  const vive = estado === "trabajando" || estado === "colgado";
  // En cola: se la puede Parar, pero todavía no trabaja: sin el "turno en curso" de la frase que rota.
  const espera = estado === "trabajando" && h.en_cola;
  // En otra máquina: sin conexión queda lo guardado (sin animarlo como si corriera) y no se ofrece pedirle nada.
  const remoto = useRemoto(h);
  const manda = remoto?.manda ?? true;
  const enVivo = vive && (remoto?.abre ?? true);
  // Compactando su contexto (la marca del hook): la figurita al final de la conversación.
  const compacta = useCompactando(enVivo ? h.id : null);
  // Vista de un líder de terminal o de un worker: terminó sin más datos, así que la prensa vuelve al logo.
  const prensa = usePrensa(compacta !== null, null, h.id);

  // Cada relectura de la lista trae un `h` nuevo: la conversación depende sólo del id.
  const actual = useRef(h);
  actual.current = h;
  const leer = useCallback(
    async (antes: number | null) => {
      const r = await fuente.conversacion(actual.current, antes);
      if (r.version !== VERSION) throw new Error(tr("error.version", { que: "pa --hilo", v: r.version, conozco: VERSION }));
      return r;
    },
    [h.id],
  );

  // La última página: al abrir, cuando `pa` avisa algo de este hilo y cuando cambia su estado.
  const recargar = useCallback(() => {
    leer(null).then(
      (r) => {
        setError(null);
        setActualizando(false);
        setPag((p) => {
          // Si lo nuevo no empalma con lo que había (llegaron más de una página), se tira lo viejo.
          const empalma = p && r.desde <= p.hasta;
          // Lo mismo que ya se ve: no se vuelve a dibujar.
          if (p && empalma && r.hasta === p.hasta && r.transcript === p.transcript && JSON.stringify([r.mensajes, r.usage]) === JSON.stringify([p.mensajes.slice(-r.mensajes.length), p.usage])) return p;
          scroll.current = seg.pegado ? { tipo: "fondo" } : null;
          return {
            mensajes: empalma ? juntar(p.mensajes, r.mensajes) : r.mensajes,
            desde: empalma ? Math.min(p.desde, r.desde) : r.desde,
            hasta: r.hasta,
            usage: r.usage,
            sinTranscript: r.transcript === null,
            transcript: r.transcript,
          };
        });
      },
      (e) => {
        setActualizando(false);
        setError(mensaje(e));
      },
    );
  }, [leer, seg]);

  useEffect(() => {
    if (!pag) return;
    const fuera = Math.max(0, pag.mensajes.length - RECORDADOS);
    paginas.poner(h.id, fuera ? { ...pag, mensajes: pag.mensajes.slice(fuera), desde: pag.mensajes[fuera]!.i } : pag);
  }, [h.id, pag]);

  useEffect(recargar, [recargar, estado]);
  useEffect(() => fuente.alEvento((ids) => ids.includes(h.id) && recargar()), [h.id, recargar]);

  const anterior = useCallback(() => {
    const z = zona.current;
    if (!pag || pag.desde <= 0 || pidiendo.current || !z || seg.agarrado) return;
    pidiendo.current = true;
    leer(pag.desde).then(
      (r) => {
        pidiendo.current = false;
        const z = zona.current;
        scroll.current = z ? { tipo: "mantener", alFondo: z.scrollHeight - z.scrollTop, ancla: anclaDe(z) } : null;
        setPag((p) => p && { ...p, mensajes: juntar(r.mensajes, p.mensajes), desde: Math.min(p.desde, r.desde) });
      },
      (e) => {
        pidiendo.current = false;
        setError(mensaje(e));
      },
    );
  }, [pag, leer]);

  useLayoutEffect(() => {
    const z = zona.current;
    const s = scroll.current;
    scroll.current = null;
    if (!z || !pag) return;
    // Al abrir tras un reinicio, la conversación vuelve a donde el usuario la dejó (src/hilo/scrollGuardado.ts).
    if (restaurarScroll(z, seg, h.id, pag.desde > 0)) {
      // ya está
    } else if (s?.tipo === "fondo") bajar(z, seg);
    else if (s?.tipo === "mantener") {
      medirArriba(z, s.ancla);
      z.scrollTop = z.scrollHeight - s.alFondo;
      anotar(z, seg);
    } else seguir(z, seg);
    if (!seg.pegado) anotarScroll(h.id, z);
    // Si la página no llena la pantalla no hay scroll que la pida: se pide sola.
    rellenar.current = () => {
      if (pag.desde > 0 && (noLlena(z, MARGEN_PAGINA) || (aLaVista(z) && faltaLlegar(h.id)))) anterior();
    };
    rellenar.current();
  }, [pag, anterior, seg]);
  // Cargada con un panel encima no se pidió nada: se pide al volver a la vista.
  useEffect(() => {
    const z = zona.current;
    if (!z || typeof ResizeObserver === "undefined") return;
    let alto = z.clientHeight;
    const ro = new ResizeObserver(() => {
      if (!alto && z.clientHeight) rellenar.current();
      alto = z.clientHeight;
    });
    ro.observe(z);
    return () => ro.disconnect();
  }, []);

  // Volver a un hilo que ya estuvo abierto en esta sesión: donde el usuario lo dejó (abajo del todo, si estaba abajo).
  useLayoutEffect(() => {
    const z = zona.current;
    if (!z) return;
    retomarScroll(h.id);
    return () => guardarAncla(h.id, z, seg.pegado);
  }, [h.id]);

  // Sin transcript (o en vuelo): lo que dice la fila.
  const items = useMemo((): Item[] => {
    if (pag && pag.mensajes.length) return turnos(pag.mensajes, pag.transcript);
    if (!pag) return [];
    // Recién lanzado no se sabe su tarea todavía: no se la inventa ni se escribe "Arrancando…" como si la hubiera pedido el usuario.
    const its: Item[] = h.tarea || !arrancando(h, Math.floor(Date.now() / 1000)) ? [{ tipo: "yo", key: "tarea", texto: tareaDe(h), ts: h.inicio }] : [];
    if ((vive && !espera) || h.resultado)
      its.push({
        tipo: "turno",
        key: "resultado",
        pasos: [],
        texto: vive ? null : h.resultado,
        desde: h.inicio,
        hasta: h.duracion_s == null ? null : h.inicio + h.duracion_s,
      });
    return its;
  }, [pag, vive, espera, h, idioma]);
  let ultimoTurno = items.length - 1;
  while (ultimoTurno >= 0 && items[ultimoTurno].tipo !== "turno") ultimoTurno--;

  const parar = () => {
    if (parando) return;
    setParando(true);
    setErrorPie(null);
    fuente.parar(h).catch((e) => {
      setParando(false);
      setErrorPie(mensaje(e));
    });
  };

  const pasar = () => {
    if (pasando) return;
    setPasando(true);
    setErrorPie(null);
    alPasar(h).catch((e) => {
      setPasando(false);
      setErrorPie(mensaje(e));
    });
  };

  const dura = useMemo(() => pintorDura(h.inicio), [h.inicio]);
  // `decision` sólo llega acá sin líder (con líder se ve "Terminó", `estadoVisto`).
  const decide = estado === "decision";
  // La pregunta entera sale de la última respuesta (la de `pa` viene en un renglón y
  // recortada); si no se encuentra, la de `pa`.
  const ultimo = ultimoTurno >= 0 ? items[ultimoTurno] : null;
  const partida = decide && ultimo?.tipo === "turno" && ultimo.texto ? partirDecision(ultimo.texto) : null;
  const pregunta = partida?.decision ?? h.decision;

  return (
    <>
      <div
        className="conv-zona"
        ref={zona}
        onWheel={() => soltarScroll(h.id)}
        onPointerDown={() => soltarScroll(h.id)}
        onKeyDown={() => soltarScroll(h.id)}
        onScroll={(e) => {
          if (pag) anotarScroll(h.id, e.currentTarget);
          if (e.currentTarget.scrollTop < MARGEN_PAGINA) anterior();
        }}
      >
        <div className="conv" data-desliza>
          {pag && pag.desde > 0 ? <div className="conv-mas">{tr("vista.anteriores")}</div> : null}
          {!pag && !error ? <Leyendo espera /> : null}
          {items.map((x, i) =>
            x.tipo === "yo" ? (
              <Fragment key={x.key}>
                <Marca k={x.key} />
                <div className="yo">
                  <Texto texto={x.texto} propio />
                </div>
                {x.ts !== null ? <Hora ts={x.ts} der /> : null}
              </Fragment>
            ) : x.tipo === "sistema" ? (
              <Fragment key={x.key}>
                <Marca k={x.key} />
                <Sistema s={x.s} alAbrirHilo={alAbrirHilo} integrar={integrar} />
              </Fragment>
            ) : (
              <Fragment key={x.key}>
                <Marca k={x.key} />
                <Turno t={partida && i === ultimoTurno ? { ...x, texto: partida.antes || null } : x} vivo={enVivo && i === ultimoTurno} ultimo={i === ultimoTurno} semilla={h.id} />
              </Fragment>
            ),
          )}
          {prensa.fase !== "logo" ? <Compactando desde={compacta} modelo={h.modelo} prensa={prensa} /> : null}
          {decide && pregunta && !manda ? (
            <div className="pregunta">
              <div className="q">{tr("estado.decision")}</div>
              <Texto texto={pregunta} />
            </div>
          ) : null}
          {actualizando && pag ? (
            <div className="conv-actualizando" role="status">
              {tr("vista.actualizando")}
            </div>
          ) : null}
          {error ? (
            <div className="lista-aviso" data-error="" role="alert">
              {error}
            </div>
          ) : null}
        </div>
      </div>

      <div className="caja-zona solo-lectura" data-desliza>
        <EscenaWorker h={h} estado={estado} />
        {/* El «Te necesita» del worker: la tarjeta de preguntas, con sus opciones como cápsulas (Preguntas.tsx). */}
        {decide && pregunta && manda ? <TarjetaDecision clave={`d:${h.id}`} worker={h.id} texto={pregunta} alContestar={(dicho) => pasarConRespuesta(() => alPasar(h), dicho)} /> : null}
        {/* Vivo, Parar al medio; terminado, cómo terminó y su Settle (o Quitar). */}
        <div className="pie-worker" data-fin={manda && (vive || decide) ? undefined : ""}>
          {manda && vive ? (
            <button type="button" className="prim" data-texto="" data-parar disabled={parando} onClick={parar}>
              <Square size={12} strokeWidth={2.4} fill="currentColor" />
              {parando ? tr("accion.parando") : tr("accion.parar")}
            </button>
          ) : manda && decide ? (
            <button type="button" className="prim" data-texto="" data-pasar data-tip={tr("vista.pasarTip")} disabled={pasando} onClick={pasar}>
              {pasando ? tr("vista.pasando") : tr("vista.pasar")}
            </button>
          ) : (
            tipoDe(h, estado)?.tipo === "falta" ? (
              <ChipFalta />
            ) : (
              <span className={`estado c-${tipoDe(h, estado)?.tipo ?? "cerrado"}`}>
                <i className="estado-punto" />
                {textoEstado(h, estado) ?? cierre(estado)}
              </span>
            )
          )}
          {settle && !vive && manda ? <AccionesWorker key={h.id} id={h.id} salida={settle} como={comoSettle(h)} alCerrar={alCerrar} alRetomar={alRetomar} className="btn2" /> : null}
        </div>
        {errorPie ? <div className="caja-error" role="alert">{errorPie}</div> : null}
        <div className="meta">
          {pag?.usage ? <Contexto usage={pag.usage} tope={h.autocompact ?? null} modelo={h.modelo} vence={vive ? null : h.cache_vence} frio={h.cache_frio !== null} lado="izq" /> : null}
          {vive || h.duracion_s !== null ? (
            <span className="pie-dur">
              <Timer size={12} strokeWidth={2} aria-hidden="true" />
              {vive ? <Reloj pintor={dura} /> : durCorta((h.duracion_s ?? 0) * 1000)}
            </span>
          ) : null}
        </div>
      </div>
    </>
  );
}
