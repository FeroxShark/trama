import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Cast, Check, ChevronDown, ChevronUp, Copy, Folder, KeyRound, Lock, LockOpen, Plus, TriangleAlert, WifiOff } from "lucide-react";
import type { Comando } from "../../electron/lider-arma.ts";
import { t } from "../i18n/index.ts";
import { useIdioma } from "../i18n/react.ts";
import { actividadDeChat, actividadGeneral, anotarEsperan, chatsEnCurso, chatVisto, CLAVE_ACTIVIDAD, useActividad } from "./actividad.ts";
import { ARNESES, ARNES_DEFECTO, arnesDe, etiquetaArnes, metaChat } from "./arnes.ts";
import { ChatPrivado, errorPrivado, intentar } from "./ChatPrivado.tsx";
import { FilaChat } from "./FilaChat.tsx";
import { MarcaActividad } from "./MarcaActividad.tsx";
import { marcarAbierto } from "./marca.ts";
import { FilaModelo, useInfoModelo } from "./Modelo.tsx";
import { publicarModelo } from "./modelo-vivo.ts";
import type { ArnesPrivado, ChatPrivado as Chat, EstadoPrivado, EventoPrivado, Pantalla, PuentePrivado } from "./tipos.ts";
import { controlarVista, VISTA_PENDIENTE, type EstadoVista } from "./vista.ts";
import "./vista-privado.css";

type Motivo = Extract<EventoPrivado, { tipo: "bloqueada" }>["motivo"];
type Registro = { proyectos: string[]; chats: Chat[]; apartado?: boolean; sinInternet?: boolean };
type Seleccion = { proyecto: string; id: string | null };

const AVISO_PANTALLA = {
  negro: "privado.pantalla.negro",
  "sin-soporte": "privado.pantalla.sinSoporte",
  moonlight: "privado.pantalla.moonlight",
} as const;

function Frase({ crear, ocupado, error, motivo, enviar }: {
  crear: boolean; ocupado: boolean; error: string | null; motivo: Motivo | null; enviar: (frase: string) => void;
}) {
  const id = useId();
  const campo = useRef<HTMLInputElement>(null);
  const [frase, setFrase] = useState("");
  const [repetida, setRepetida] = useState("");
  const [validacion, setValidacion] = useState<"corta" | "distinta" | null>(null);

  useLayoutEffect(() => {
    if (!ocupado && (!crear || error !== null)) campo.current?.focus();
  }, [crear, error, ocupado]);

  function aceptar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado || !frase) return;
    if (crear && Array.from(frase).length < 12) return setValidacion("corta");
    if (crear && frase !== repetida) return setValidacion("distinta");
    setValidacion(null);
    setFrase("");
    setRepetida("");
    enviar(frase);
  }

  return <form className="pv-forma" onSubmit={aceptar}>
    <h1 className="pv-con-icono"><Lock size={20} aria-hidden /> {t(crear ? "privado.titulo" : "privado.bloqueado")}</h1>
    {crear && <div className="pv-descripcion">
      <p>{t("privado.queEs")}</p>
      <p>{t("privado.alcance")}</p>
      <p>{t("privado.perdida")}</p>
    </div>}
    {motivo && <p role="status" className="pv-secundario">{t(`privado.bloqueo.${motivo}`)}</p>}
    <label className="pv-campo">
      {t("privado.frase")}
      <input ref={campo} type="password" autoComplete="off" value={frase} disabled={ocupado}
        aria-describedby={crear ? id : undefined} aria-invalid={validacion === "corta" || undefined}
        onChange={(e) => { setFrase(e.currentTarget.value); setValidacion(null); }} />
    </label>
    {crear && <>
      <p id={id} className={validacion === "corta" ? "pv-error" : "pv-secundario"}
        role={validacion === "corta" ? "alert" : undefined}>{t("privado.corta")}</p>
      <label className="pv-campo">
        {t("privado.repetir")}
        <input type="password" autoComplete="off" value={repetida} disabled={ocupado}
          aria-invalid={validacion === "distinta" || undefined}
          onChange={(e) => { setRepetida(e.currentTarget.value); setValidacion(null); }} />
      </label>
    </>}
    {validacion === "distinta" && <p className="pv-error" role="alert">{t("privado.distinta")}</p>}
    {error !== null && <p className="pv-error" role="alert">{errorPrivado(error)}</p>}
    <button className="pv-primario" type="submit" disabled={ocupado || !frase || (crear && !repetida)}>
      {t(crear ? (ocupado ? "privado.creando" : "privado.crear") : (ocupado ? "privado.abriendo" : "privado.abrir"))}
    </button>
  </form>;
}

function Rescate({ clave, continuar }: { clave: string; continuar: () => void }) {
  const [guardada, setGuardada] = useState(false);
  const [copia, setCopia] = useState<"lista" | "fallo" | null>(null);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(clave);
      setCopia("lista");
    } catch {
      setCopia("fallo");
    }
  }
  return <div className="pv-forma">
    <h1 className="pv-con-icono"><KeyRound size={20} aria-hidden /> {t("privado.rescate")}</h1>
    <p>{t("privado.rescateAyuda")}</p>
    <code className="pv-clave">{clave}</code>
    <button type="button" onClick={() => void copiar()}>
      {copia === "lista" ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
      {t(copia === "lista" ? "privado.copiada" : "privado.copiar")}
    </button>
    {copia === "fallo" && <p className="pv-error" role="alert">{t("privado.copiaFallo")}</p>}
    <label className="pv-confirmar"><input type="checkbox" checked={guardada} onChange={(e) => setGuardada(e.currentTarget.checked)} />
      {t("privado.guardada")}
    </label>
    <button className="pv-primario" type="button" disabled={!guardada} onClick={continuar}>{t("privado.continuar")}</button>
  </div>;
}

function Abierto({ puente, pantalla, sigueAbierto, bloquear }: {
  puente: PuentePrivado; pantalla: EstadoPrivado["pantalla"]; sigueAbierto: () => boolean; bloquear: () => void;
}) {
  const [registro, setRegistro] = useState<Registro | null>(null);
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const [vistos, setVistos] = useState<string[]>([]);
  // Al reabrir el panel a mitad de un turno, se sabe cuál sigue en curso por lo que anotó la barra.
  const [turnos, setTurnos] = useState<Set<string>>(() => new Set(chatsEnCurso()));
  const [nombre, setNombre] = useState<string | null>(null);
  const [creandoChat, setCreandoChat] = useState(false);
  const [arnesNuevo, setArnesNuevo] = useState<ArnesPrivado>(ARNES_DEFECTO);
  const [error, setError] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(true);
  const [ocupado, setOcupado] = useState(false);
  const [skills, setSkills] = useState<readonly Comando[]>([]);
  const [compactarFn, setCompactarFn] = useState<(() => void) | null>(null);
  const idArnes = useId();
  const idLista = useId();
  // Con el panel angosto la lista de chats se pliega: un selector en la cabecera la abre (en ancho, el CSS la muestra siempre).
  const [listaAbierta, setListaAbierta] = useState(false);
  const selector = useRef<HTMLButtonElement>(null);
  const cerrarLista = useCallback(() => {
    setListaAbierta(false);
    // El selector sólo se ve en angosto: en ancho el foco se queda donde estaba.
    queueMicrotask(() => selector.current?.focus());
  }, []);
  const registrarCompactar = useCallback((fn: (() => void) | null) => {
    setCompactarFn(() => fn);
  }, []);
  const recibirSkills = useCallback((lista: readonly Comando[]) => {
    setSkills(lista);
  }, []);
  const vigente = useRef(false);
  const lectura = useRef(0);
  const proyectoNuevo = useRef<HTMLInputElement>(null);

  const cargar = useCallback(async () => {
    const actual = ++lectura.current;
    setLeyendo(true);
    const r = await intentar(() => puente.listar());
    if (!vigente.current || !sigueAbierto() || lectura.current !== actual) return;
    setLeyendo(false);
    if (!r.ok) return setError(r.error);
    anotarEsperan(r.esperan ?? []);
    setRegistro({ apartado: r.apartado, sinInternet: r.sinInternet, proyectos: r.proyectos, chats: r.chats.slice().sort((a, b) => b.tocado - a.tocado || b.creado - a.creado) });
  }, [puente, sigueAbierto]);

  useLayoutEffect(() => {
    vigente.current = true;
    const salir = puente.alEvento((e) => {
      if (!vigente.current || !sigueAbierto()) return;
      if (e.tipo === "registro") void cargar();
      if (e.tipo === "turno") setTurnos((anteriores) => {
        const ids = new Set(anteriores);
        if (e.enCurso) ids.add(e.id);
        else ids.delete(e.id);
        return ids;
      });
    });
    void cargar();
    return () => {
      vigente.current = false;
      lectura.current++;
      salir();
    };
  }, [puente, cargar, sigueAbierto]);

  const primero = registro?.chats[0];
  const proyecto = seleccion?.proyecto ?? primero?.proyecto ?? registro?.proyectos[0];
  const chat = seleccion === null ? primero?.id : seleccion.id;
  const ids = chat && !vistos.includes(chat) ? [...vistos, chat] : vistos;
  useLayoutEffect(() => {
    if (primero) setSeleccion((actual) => actual ?? { proyecto: primero.proyecto, id: primero.id });
    if (chat) setVistos((abiertos) => abiertos.includes(chat) ? abiertos : [...abiertos, chat]);
  }, [chat, primero]);

  async function crearProyecto(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const limpio = nombre?.trim();
    if (!limpio || ocupado || !sigueAbierto()) return;
    setOcupado(true);
    setError(null);
    const r = await intentar(() => puente.crearProyecto(limpio));
    if (!vigente.current || !sigueAbierto()) return;
    setOcupado(false);
    if (!r.ok) return setError(r.error);
    setNombre(null);
    setSeleccion({ proyecto: limpio, id: null });
    void cargar();
  }

  async function nuevo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!proyecto || ocupado || !sigueAbierto()) return;
    const arnes = arnesNuevo;
    setOcupado(true);
    setError(null);
    const r = await intentar(() => puente.nuevo(proyecto, { arnes }));
    if (!vigente.current || !sigueAbierto()) return;
    setOcupado(false);
    if (!r.ok) return setError(r.error);
    const ahora = Date.now();
    setRegistro((actual) => actual && !actual.chats.some((c) => c.id === r.id)
      ? { ...actual, chats: [{ id: r.id, titulo: "", proyecto, creado: ahora, tocado: ahora, turnos: 0, arnes }, ...actual.chats] }
      : actual);
    setCreandoChat(false);
    setSeleccion({ proyecto, id: r.id });
    cerrarLista();
    void cargar();
  }

  async function crearLimpio(proy: string, arnes: ArnesPrivado) {
    if (ocupado || !sigueAbierto()) return;
    setOcupado(true);
    setError(null);
    const r = await intentar(() => puente.nuevo(proy, { arnes }));
    if (!vigente.current || !sigueAbierto()) return;
    setOcupado(false);
    if (!r.ok) return setError(r.error);
    const ahora = Date.now();
    setRegistro((actual) => actual && !actual.chats.some((c) => c.id === r.id)
      ? { ...actual, chats: [{ id: r.id, titulo: "", proyecto: proy, creado: ahora, tocado: ahora, turnos: 0, arnes }, ...actual.chats] }
      : actual);
    setSeleccion({ proyecto: proy, id: r.id });
    void cargar();
  }

  async function renombrarChat(idChat: string, titulo: string): Promise<boolean> {
    if (!sigueAbierto()) return false;
    setError(null);
    const r = await intentar(() => puente.renombrar(idChat, titulo));
    if (!vigente.current || !sigueAbierto()) return false;
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    setRegistro((actual) => actual
      ? { ...actual, chats: actual.chats.map((c) => (c.id === idChat ? { ...c, titulo: r.titulo } : c)) }
      : actual);
    void cargar();
    return true;
  }

  async function borrarChat(idChat: string, proy: string): Promise<boolean> {
    if (!sigueAbierto() || turnos.size > 0) return false;
    setError(null);
    const r = await intentar(() => puente.borrar(idChat));
    if (!vigente.current || !sigueAbierto()) return false;
    if (!r.ok) {
      setError(r.error);
      return false;
    }
    setVistos((abiertos) => abiertos.filter((x) => x !== idChat));
    setRegistro((actual) => {
      if (!actual) return actual;
      const restantes = actual.chats.filter((c) => c.id !== idChat);
      if (chat === idChat) {
        const siguiente = restantes.find((c) => c.proyecto === proy) ?? restantes[0] ?? null;
        setSeleccion({ proyecto: siguiente?.proyecto ?? proy, id: siguiente?.id ?? null });
      }
      return { ...actual, chats: restantes };
    });
    void cargar();
    return true;
  }

  const actividad = useActividad();
  useEffect(() => {
    if (chat) chatVisto(chat);
  }, [chat, actividad]);
  // Lo de otro chat que se avisa en el selector (con la lista plegada no se ve su fila).
  const deOtro = actividadGeneral(chat ?? undefined);

  const chatOcupado = !!chat && turnos.has(chat);
  const modelo = useInfoModelo(puente, chat ?? null, chatOcupado);
  // Para el panel de la derecha: internet y consultas salen de los ajustes de la bóveda (todo en memoria; se vacía al salir).
  const [ajustes, setAjustes] = useState<{ internet: boolean; consultas: boolean } | null>(null);
  useEffect(() => {
    let vivo = true;
    void intentar(() => puente.consultas()).then((r) => {
      if (vivo && sigueAbierto() && r.ok) setAjustes({ internet: r.internet, consultas: r.activa && r.disponible });
    });
    return () => {
      vivo = false;
    };
  }, [puente, sigueAbierto, registro]);
  const general = actividadGeneral();
  useEffect(
    () => publicarModelo({ info: modelo.info, chat: chat ?? null, compactar: compactarFn, ocupado: chatOcupado, internet: ajustes?.internet ?? null, consultas: ajustes?.consultas ?? null, actividad: general }),
    [modelo.info, chat, compactarFn, chatOcupado, ajustes, general],
  );
  useEffect(() => () => publicarModelo(null), []);

  // Sin ningún chat no hay conversación que tapar: la lista queda abierta.
  const verLista = listaAbierta || (!chat && !!registro);
  const tituloActual = registro?.chats.find((c) => c.id === chat)?.titulo || t(chat ? "privado.nuevoChat" : "privado.chats");

  return <>
    <header className="pv-cabecera" data-lista={verLista ? "" : undefined}>
      <div className="pv-acciones pv-cabecera-fila">
        <h1 className="pv-con-icono"><LockOpen size={18} aria-hidden /> <span className="pv-titulo">{t("privado.abierto")}</span></h1>
        <button ref={selector} type="button" className="pv-selector" aria-expanded={verLista} aria-controls={idLista}
          aria-label={[`${t("privado.chats")}: ${tituloActual}`, deOtro && t(CLAVE_ACTIVIDAD[deOtro])].filter(Boolean).join(", ")} onClick={() => setListaAbierta((v) => !v)}>
          <span>{tituloActual}</span>
          {deOtro && !verLista && <MarcaActividad estado={deOtro} />}
          {verLista ? <ChevronUp size={15} aria-hidden /> : <ChevronDown size={15} aria-hidden />}
        </button>
        {registro?.sinInternet && <p role="status" className="pv-sin-internet pv-secundario pv-con-icono">
          <WifiOff size={16} aria-hidden /> <span>{t("privado.sinInternet")}</span>
        </p>}
        <button type="button" className="pv-bloquear" onClick={bloquear}>{t("privado.bloquear")}</button>
      </div>
      {pantalla && <p role="status" className={pantalla === "negro" ? "pv-secundario pv-pantalla-negro" : "pv-aviso pv-con-icono"}>
        {pantalla === "sin-soporte" && <TriangleAlert size={16} aria-hidden />}
        {pantalla === "moonlight" && <Cast size={16} aria-hidden />}
        <span>{t(AVISO_PANTALLA[pantalla])}</span>
      </p>}
      <FilaModelo puente={puente} info={modelo.info} releer={modelo.leer} compactar={compactarFn} ocupado={chatOcupado} />
    </header>
    <div className="pv-abierto" data-lista={verLista ? "" : undefined} onKeyDown={(e) => {
      if (e.key === "Escape" && listaAbierta && !e.defaultPrevented && !creandoChat && nombre === null) cerrarLista();
    }}>
      <aside id={idLista} className="pv-proyectos" aria-label={t("privado.proyectos")}>
        <div className="pv-altas">
          <button type="button" aria-expanded={creandoChat} disabled={!proyecto || ocupado} onClick={() => {
            if (creandoChat) setCreandoChat(false);
            else {
              setNombre(null);
              setArnesNuevo(ARNES_DEFECTO);
              setCreandoChat(true);
            }
          }}>
            <Plus size={16} aria-hidden /> {t("privado.nuevoChat")}
          </button>
          <button type="button" aria-expanded={nombre !== null} disabled={ocupado} onClick={() => {
            setCreandoChat(false);
            if (nombre === null) setNombre("");
            else proyectoNuevo.current?.focus();
          }}>
            <Folder size={16} aria-hidden /> {t("privado.nuevoProyecto")}
          </button>
        </div>
        {creandoChat && <form className="pv-alta-chat" onSubmit={(e) => void nuevo(e)} onKeyDown={(e) => {
          if (e.key === "Escape") setCreandoChat(false);
        }}>
          <fieldset className="pv-arnes-grupo" disabled={ocupado}>
            <legend className="pv-secundario">{t("privado.arnes.titulo")}</legend>
            <div className="pv-arnes-opciones">
              {ARNESES.map((a) => <label key={a} className="pv-arnes-opcion" data-activo={arnesNuevo === a ? "" : undefined}>
                <input type="radio" name={idArnes} value={a} checked={arnesNuevo === a}
                  autoFocus={a === ARNES_DEFECTO}
                  onChange={() => setArnesNuevo(a)} />
                <span>{etiquetaArnes(a)}<small className="pv-arnes-que pv-secundario">{t(`privado.arnes.${a}Que`)}</small></span>
              </label>)}
            </div>
          </fieldset>
          <p className="pv-arnes-nota pv-secundario">
            {modelo.info?.nombre
              ? t("privado.arnes.modeloLocal", { modelo: modelo.info.nombre })
              : t("privado.arnes.soloLocal")}
          </p>
          <div className="pv-altas pv-alta-acciones">
            <button type="button" disabled={ocupado} onClick={() => setCreandoChat(false)}>{t("privado.cancelar")}</button>
            <button type="submit" className="pv-primario" disabled={!proyecto || ocupado}>{t("privado.crearChat")}</button>
          </div>
        </form>}
        {nombre !== null && <form className="pv-alta-proyecto" onSubmit={(e) => void crearProyecto(e)} onKeyDown={(e) => {
          if (e.key === "Escape") setNombre(null);
        }}>
          <label className="pv-campo">{t("privado.nombreProyecto")}
            <input ref={proyectoNuevo} autoFocus type="text" value={nombre} disabled={ocupado}
              spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" onChange={(e) => setNombre(e.currentTarget.value)} />
          </label>
          <div className="pv-altas pv-alta-acciones">
            <button type="button" disabled={ocupado} onClick={() => setNombre(null)}>{t("privado.cancelar")}</button>
            <button type="submit" className="pv-primario" disabled={ocupado || !nombre.trim()}>{t("privado.crearProyecto")}</button>
          </div>
        </form>}
        {error !== null && <p className="pv-error" role="alert">{errorPrivado(error)}</p>}
        {registro?.apartado && !registro.chats.length && <p className="pv-aviso pv-con-icono" role="status">
          <TriangleAlert size={16} aria-hidden /> <span>{t("privado.apartado.lista")}</span>
        </p>}
        {leyendo && !registro && <p className="pv-secundario" role="status">{t("privado.cargando")}</p>}
        {!leyendo && !registro && <button type="button" onClick={() => { setError(null); void cargar(); }}>{t("privado.reintentar")}</button>}
        {registro?.proyectos.map((p) => <div className="pv-grupo" key={p}>
          <button className="pv-fila pv-proyecto" type="button" aria-pressed={proyecto === p} onClick={() => {
            if (proyecto !== p) setSeleccion({ proyecto: p, id: registro.chats.find((c) => c.proyecto === p)?.id ?? null });
          }}><Folder size={16} aria-hidden /><span>{p}</span></button>
          {registro.chats.filter((c) => c.proyecto === p).map((c) => {
            const titulo = c.titulo || t("privado.nuevoChat");
            // La fila no nombra el modelo: vale para todos y no queda guardado cuál usó cada chat.
            const meta = metaChat(arnesDe(c), null);
            return <FilaChat
              key={c.id}
              id={c.id}
              titulo={titulo}
              meta={meta}
              estado={actividadDeChat(c.id)}
              activo={chat === c.id}
              bloqueado={turnos.size > 0}
              alAbrir={() => { setSeleccion({ proyecto: p, id: c.id }); if (listaAbierta) cerrarLista(); }}
              alRenombrar={(nuevoTitulo) => renombrarChat(c.id, nuevoTitulo)}
              alBorrar={() => borrarChat(c.id, p)}
            />;
          })}
        </div>)}
      </aside>
      {ids.map((id) => {
        const datos = registro?.chats.find((c) => c.id === id);
        const proyChat = datos?.proyecto ?? proyecto;
        const arnesChat = arnesDe(datos);
        return <ChatPrivado key={id} puente={puente} id={id}
          titulo={datos?.titulo || t("privado.nuevoChat")}
          arnes={arnesChat}
          modelo={modelo.info?.nombre ?? null}
          cargandoDesde={modelo.cargandoDesde}
          modo={datos?.modo} effort={datos?.effort} niveles={modelo.info?.niveles} effortModelo={modelo.info?.effort}
          activo={chat === id} enCurso={turnos.has(id)} sigueAbierto={sigueAbierto}
          skills={skills} alRecibirSkills={recibirSkills}
          alLimpiar={proyChat ? () => void crearLimpio(proyChat, arnesChat) : undefined}
          alRegistrarCompactar={registrarCompactar} />;
      })}
      {!chat && registro && <p className="pv-vacio pv-secundario">{t(proyecto ? "privado.sinChat" : "privado.sinProyecto")}</p>}
    </div>
  </>;
}

export function Privado({ puente }: { puente: PuentePrivado }) {
  useIdioma();
  const [estado, setEstado] = useState<EstadoPrivado | null>(null);
  const [motivo, setMotivo] = useState<Motivo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [clave, setClave] = useState<string | null>(null);
  const [operacion, setOperacion] = useState<"crear" | "abrir" | "bloquear" | null>(null);
  const [falloBloqueo, setFalloBloqueo] = useState(false);
  const [formulario, renovarFormulario] = useState(0);
  const [sesion, setSesion] = useState(0);
  const [vista, setVista] = useState<EstadoVista>(VISTA_PENDIENTE);
  const version = useRef(0);
  const pantallaVista = useRef<Pantalla | null>(null);
  const vistaCtrl = useRef<ReturnType<typeof controlarVista> | null>(null);
  // La barra lee esta marca (botón del pie, «Reportar un bug»): se pone cada vez que cambia si la bóveda está abierta.
  const abiertaEstado = estado?.abierta;
  useEffect(() => {
    if (abiertaEstado !== undefined) marcarAbierto(abiertaEstado);
  }, [abiertaEstado]);
  // Invalida de inmediato las respuestas pendientes aunque React todavía no haya desmontado el chat.
  const sigueAbierto = useCallback(() => version.current === sesion, [sesion]);
  const ultimaActividad = useRef(-Infinity);

  const leer = useCallback(async () => {
    const actual = ++version.current;
    const r = await intentar(async () => ({ ok: true, estado: await puente.estado() }));
    if (version.current !== actual) return;
    if (!r.ok) setError(r.error);
    else {
      if (r.estado.abierta) setSesion(actual);
      setEstado(r.estado.abierta && !r.estado.pantalla && pantallaVista.current
        ? { ...r.estado, pantalla: pantallaVista.current }
        : r.estado);
    }
  }, [puente]);

  const cerrarVista = useCallback((razon: Motivo) => {
    version.current++;
    pantallaVista.current = null;
    setEstado((e) => ({ disponible: true, falta: [], bloqueoMin: 0, ...e, existe: true, abierta: false, pantalla: null }));
    setMotivo(razon);
    setError(null);
    setClave(null);
    setOperacion(null);
    setFalloBloqueo(false);
    renovarFormulario((n) => n + 1);
  }, []);

  useLayoutEffect(() => {
    setEstado(null);
    setMotivo(null);
    setError(null);
    setClave(null);
    setOperacion(null);
    setFalloBloqueo(false);
    pantallaVista.current = null;
    setVista(VISTA_PENDIENTE);
    let vigente = true;
    const salir = puente.alEvento((e) => {
      if (!vigente) return;
      if (e.tipo === "bloqueada") cerrarVista(e.motivo);
      if (e.tipo === "pantalla") {
        pantallaVista.current = e.pantalla;
        setEstado((s) => s?.abierta ? { ...s, pantalla: e.pantalla } : s);
      }
    });
    const ctrl = controlarVista({
      vista: (visible, seleccion) => puente.vista(visible, seleccion),
      doc: typeof document === "undefined" ? null : document,
      alCambiar(v) {
        if (!vigente) return;
        setVista(v);
        if (v.lista) {
          pantallaVista.current = v.pantalla;
          if (v.pantalla !== null) setEstado((s) => s?.abierta ? { ...s, pantalla: v.pantalla } : s);
        } else {
          pantallaVista.current = null;
        }
      },
    });
    vistaCtrl.current = ctrl;
    void leer();
    return () => {
      vigente = false;
      version.current++;
      vistaCtrl.current = null;
      ctrl.cerrar();
      salir();
    };
  }, [puente, cerrarVista, leer]);

  async function autenticar(frase: string) {
    if (!estado || operacion) return;
    const actual = ++version.current;
    setError(null);
    if (!estado.existe) {
      setOperacion("crear");
      const r = await intentar(() => puente.crear(frase));
      if (actual !== version.current) return;
      if (r.ok) {
        setEstado({ ...estado, existe: true });
        setClave(r.claveRescate);
      } else setError(r.error);
    } else {
      setOperacion("abrir");
      const r = await intentar(() => puente.abrir(frase));
      if (actual !== version.current) return;
      if (r.ok) {
        pantallaVista.current = r.pantalla;
        if (typeof document === "undefined" || !document.hidden) setVista({ lista: true, pantalla: r.pantalla, error: null });
        setSesion(actual);
        setEstado({ ...estado, abierta: true, pantalla: r.pantalla });
        setMotivo(null);
      } else setError(r.error);
    }
    setOperacion(null);
  }

  async function bloquear() {
    cerrarVista("pedido");
    const actual = version.current;
    setOperacion("bloquear");
    const r = await intentar(async () => {
      await puente.bloquear();
      return { ok: true };
    });
    if (actual !== version.current) return;
    setOperacion(null);
    if (!r.ok) setFalloBloqueo(true);
  }

  function tocar() {
    const ahora = performance.now();
    if (ahora - ultimaActividad.current < 10_000) return;
    ultimaActividad.current = ahora;
    puente.tocar();
  }

  let contenido;
  if (!estado) contenido = <div className="pv-forma">
    {error === null ? <p role="status">{t("privado.cargando")}</p> : <>
      <p className="pv-error" role="alert">{errorPrivado(error)}</p>
      <button type="button" onClick={() => { setError(null); void leer(); }}>{t("privado.reintentar")}</button>
    </>}
  </div>;
  else if (!estado.disponible) contenido = <div className="pv-forma">
    <h1 className="pv-con-icono"><TriangleAlert size={20} aria-hidden /> {t("privado.noDisponible")}</h1>
    {estado.falta.length > 0 && <p>{t("privado.falta", { requisitos: estado.falta.join(", ") })}</p>}
  </div>;
  else if (clave !== null) contenido = <Rescate clave={clave} continuar={() => setClave(null)} />;
  else if (estado.abierta && !vista.lista) contenido = <div className="pv-forma">
    {vista.error === null ? <p role="status">{t("privado.cargando")}</p> : <>
      <p className="pv-error" role="alert">{errorPrivado(vista.error)}</p>
      <button type="button" onClick={() => vistaCtrl.current?.pedir()}>{t("privado.reintentar")}</button>
    </>}
  </div>;
  else if (estado.abierta) contenido = <Abierto puente={puente} pantalla={estado.pantalla} sigueAbierto={sigueAbierto} bloquear={() => void bloquear()} />;
  else if (operacion === "bloquear" || falloBloqueo) contenido = <div className="pv-forma">
    <h1 className="pv-con-icono"><Lock size={20} aria-hidden /> {t("privado.titulo")}</h1>
    {falloBloqueo ? <>
      <p className="pv-error" role="alert">{t("privado.bloqueoFallo")}</p>
      <button type="button" onClick={() => void bloquear()}>{t("privado.bloquear")}</button>
    </> : <p role="status">{t("privado.bloqueando")}</p>}
  </div>;
  else contenido = <Frase key={formulario} crear={!estado.existe} ocupado={operacion !== null} error={error} motivo={motivo}
    enviar={(valor) => void autenticar(valor)} />;

  return <section className="privado" aria-label={t("privado.titulo")} onKeyDownCapture={tocar} onPointerDownCapture={tocar}
    onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onDragStart={(e) => e.preventDefault()}>
    {contenido}
  </section>;
}
