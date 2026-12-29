// Actualizar Trama desde el celular: una pantalla con la tarjeta del equipo al que está conectado (su propio dibujo, que se llena
// con cada paso), lo que está corriendo con nombre y qué le pasa a cada cosa, la contraseña de la PC, el corte mientras el motor
// se reinicia y el final. El estado es el del motor; qué se ve lo decide celu-logica.ts. Las otras máquinas se muestran con lo que
// se sabe de ellas: actualizarlas desde acá todavía no se puede.
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Clock, MessageSquare, Scissors, TriangleAlert, Unplug, WifiOff } from "lucide-react";
import { useAtrasHoja, useAngosto } from "../angosto";
import { carcasa, carcasaActualiza } from "../carcasa";
import { fuente, SIN_OCUPAR, type EquipoTrama, type EstadoActTrama, type OcupacionTrama } from "../datos/fuente";
import { useFoco } from "../foco";
import { t, textoMain } from "../i18n";
import { useIdioma } from "../i18n/react";
import { useMaquinas } from "../maquinas";
import { esVentana, main } from "../puente";
import { despuesDeActualizar } from "../novedades/control";
import { Aparato } from "./Aparato";
import { useAvisoTrama } from "./AvisoCelu";
import { abrirActualizarCelu, cerrarActualizarCelu, recordado, recordar, useCelu } from "./celu-estado";
import { alDia, chatsCortados, corriendo, hayAlgo, NO_VUELVE_MS, palabraCelu, versionDe, vistaDe, type Paso } from "./celu-logica";
import { ClaveTrama } from "./ClaveTrama";
import { Icono } from "./Maquina";
import { hilosDe, motivoError } from "./tejido";
import { useTejido } from "./tejido-estado";
import { yaEstrenada } from "./version-pagina";
import "./actualizar-celu.css";

/** Cada cuánto se mira qué hay corriendo y en qué anda, con la pantalla abierta (ms). */
const MIRAR_MS = 3000;

/** Sólo en el angosto (el celular) y fuera de la carcasa de Windows, que actualiza el .exe con lo suyo. */
export const ActualizarCelu = memo(function ActualizarCelu() {
  const angosto = useAngosto();
  return angosto && !carcasa() && !carcasaActualiza ? <Vigia /> : null;
});

/** Lo recordado sigue a lo que dice el motor (celu-logica.ts `alDia`). */
function useAlDia(act: EstadoActTrama) {
  useEffect(() => {
    const r = alDia(recordado(), act);
    if (r) recordar(r);
  }, [act.fase, act.fase === "instalando" || act.fase === "hecho" ? act.version : ""]);
}

/** Cerrada también vigila: si se corta mientras instala, el equipo pasa al centro aunque se estuviera en otra cosa. */
function Vigia() {
  const { abierta, recuerdo } = useCelu();
  const { act } = useTejido();
  const [caidaDesde, setCaida] = useState<number | null>(null);
  useEffect(() => main?.conexion?.alCambiar((ok) => setCaida((c) => (ok === false ? (c ?? Date.now()) : null))), []);
  const instalando = act.fase === "instalando";
  useAlDia(act);
  useEffect(() => {
    if (!abierta) despuesDeActualizar();
  }, [abierta]);
  useEffect(() => {
    if (caidaDesde === null || !(instalando || recordado()?.instalando)) return;
    const r = recordado();
    recordar({ version: r?.version ?? (act.fase === "instalando" ? act.version : ""), cortados: r?.cortados ?? [], notas: r?.notas, abierta: true, instalando: true });
    abrirActualizarCelu();
  }, [caidaDesde, instalando]);
  // La tapa que puso index.html para la recarga: ya hay página.
  useEffect(() => {
    (window as unknown as { __act?: { fin(): void } }).__act?.fin();
  }, []);
  return abierta ? <Pantalla actTejido={act} caidaDesde={caidaDesde} recuerdoVersion={recuerdo?.version} /> : null;
}

function Pantalla({ actTejido, caidaDesde, recuerdoVersion }: { actTejido: EstadoActTrama; caidaDesde: number | null; recuerdoVersion: string | undefined }) {
  useIdioma();
  const { recuerdo } = useCelu();
  const { ultimo } = useTejido();
  const aviso = useAvisoTrama();
  const maquinas = useMaquinas();
  const [equipo, setEquipo] = useState<EquipoTrama | null>(null);
  const [ocup, setOcup] = useState<OcupacionTrama>(SIN_OCUPAR);
  const [paso, setPaso] = useState<Paso>("elegir");
  const [clave, setClave] = useState<{ modo: "ya" | "esperar"; error: string | null }>({ modo: "esperar", error: null });
  const [mandando, setMandando] = useState(false);
  const [noSePudo, setNoSePudo] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());
  // Contestó que no sabe qué equipo es (un motor anterior no tiene ese canal): se dice, en vez de «Mirando la PC» para siempre.
  const [sinEquipo, setSinEquipo] = useState(false);
  const noVuelveMs = (window as unknown as { __tramaNoVuelveMs?: number }).__tramaNoVuelveMs ?? NO_VUELVE_MS;

  // Lo que dijo el motor: el de la barra (eventos) o lo preguntado acá, lo último que haya llegado.
  const [act, setAct] = useState<EstadoActTrama>(actTejido);
  useEffect(() => setAct(actTejido), [actTejido]);
  useAlDia(act);

  const conectado = caidaDesde === null;
  useEffect(() => {
    if (!conectado) return;
    let vivo = true;
    const mirar = () => {
      void fuente.equipoTrama().then((e) => {
        if (!vivo) return;
        setSinEquipo(!e);
        if (e) setEquipo(e);
      });
      void fuente.ocupacionTrama().then((o) => vivo && setOcup(o));
      // Preguntar es lo que hace que el motor cierre un instalador que ya murió. Un pedido que no llega se lee como «nada»:
      // con una instalación en curso no se le cree (si de verdad terminó, lo dicen «hecho», el error o la versión del equipo).
      void fuente.estadoActTrama().then((e) => vivo && setAct((a) => (a.fase === "instalando" && e.fase === "nada" ? a : e)));
    };
    mirar();
    const id = setInterval(mirar, MIRAR_MS);
    return () => {
      vivo = false;
      clearInterval(id);
    };
  }, [conectado]);
  useEffect(() => {
    if (conectado) return;
    const id = setInterval(() => setAhora(Date.now()), 500);
    return () => clearInterval(id);
  }, [conectado]);

  const vista = vistaDe({ act, aviso, equipo, recuerdo, paso, caidaDesde, ahora: conectado ? 0 : Math.max(ahora, caidaDesde ?? 0), noVuelveMs });
  const version = versionDe(act, recuerdoVersion, aviso?.ultima);
  const instalada = aviso?.instalada ?? equipo?.version ?? "";
  const hilos = hilosDe(act, ultimo);
  const pasos = vista === "listo" || vista === "corte" ? 4 : vista === "curso" || vista === "error" ? (hilos?.filter((h) => h === "hecho").length ?? 0) : 4;
  const tipo = equipo?.tipo ?? "pc";
  const sinNada = !hayAlgo(ocup);

  const terminar = () => {
    fuente.limpiarTrama();
    recordar(null);
    cerrarActualizarCelu();
  };
  // Con todo terminado, salir por donde sea (botón, flecha, atrás del teléfono) es darlo por visto.
  const atras = useAtrasHoja(true, vista === "listo" ? terminar : cerrarActualizarCelu, "actualizar-celu");
  const caja = useRef<HTMLDivElement>(null);
  const volverAtras = useCallback(() => {
    setNoSePudo(null);
    if (paso === "clave" && hayAlgo(ocup)) return setPaso("corre");
    if (paso !== "elegir") return setPaso("elegir");
    atras();
  }, [paso, ocup, atras]);
  useFoco(caja, { alCerrar: volverAtras, enfocar: "raiz" });

  // El equipo viaja de su tarjeta al centro cuando se corta, y de vuelta.
  const dibujo = useRef<HTMLSpanElement>(null);
  const antes = useRef<{ rect: DOMRect; centro: boolean } | null>(null);
  const centro = vista === "corte" || vista === "novuelve";
  useLayoutEffect(() => {
    const el = dibujo.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const de = antes.current;
    antes.current = { rect, centro };
    if (!de || de.centro === centro || matchMedia("(prefers-reduced-motion: reduce)").matches || !rect.width) return;
    el.animate(
      [
        { transform: `translate(${de.rect.left - rect.left}px, ${de.rect.top - rect.top}px) scale(${de.rect.width / rect.width})`, transformOrigin: "0 0" },
        { transform: "none", transformOrigin: "0 0" },
      ],
      { duration: 520, easing: "cubic-bezier(.65,0,.15,1)" },
    );
  });

  /** El pedido al motor. Con `contra` vacía el motor no instala nada por la tailnet: contesta que falta. */
  const pedir = (modo: "ya" | "esperar", contra = "") => {
    setMandando(true);
    setNoSePudo(null);
    const cortados = modo === "ya" ? chatsCortados(ocup) : [];
    void fuente.actualizarTrama(modo, contra).then((r) => {
      setMandando(false);
      if (!r.ok && r.falta === "clave") {
        setClave({ modo, error: contra ? r.error : null });
        return setPaso("clave");
      }
      if (!r.ok) {
        setNoSePudo(r.error);
        return setPaso("elegir");
      }
      recordar({ version: r.version, cortados, notas: aviso?.notas, abierta: true, instalando: false });
      void fuente.estadoActTrama().then((e) => {
        setAct(e);
        setPaso("elegir");
      });
    });
  };
  /** Volver a probar sin recargar: el puente reconecta cuando la página «vuelve a mostrarse» (electron/remoto-cliente.ts). */
  const probar = () => document.dispatchEvent(new Event("visibilitychange"));

  const titulo =
    vista === "listo" ? t("ac.tituloListo") : vista === "error" ? t("ac.tituloError") : vista === "aldia" ? t("ac.tituloAlDia") : version ? t("ac.titulo", { v: version }) : "Trama";
  const sistema = equipo?.so === "win32" ? "Windows" : equipo?.so === "darwin" ? "macOS" : "Linux";
  const esperando = act.fase === "esperando" ? act : null;
  const cortadosAl = recuerdo?.cortados ?? [];

  if (centro)
    return (
      <div ref={caja} className="ac ac-corte" data-vista={vista} role="dialog" aria-modal="true" aria-label={t("ac.corte")} tabIndex={-1}>
        <Aparato ref={dibujo} tipo={tipo} pasos={4} modo={vista === "corte" ? "onda" : ""} grande />
        {vista === "corte" ? (
          <div role="status">
            <h1>{t("ac.corte")}</h1>
            <p>{t("ac.corteQue")}</p>
          </div>
        ) : (
          <div role="alert">
            <h1>
              <WifiOff className="ac-aviso-i" size={22} strokeWidth={2} aria-hidden="true" />
              {t("ac.noVuelve")}
            </h1>
            <p>{t("ac.noVuelveSigo")}</p>
            <p>{t("ac.noVuelveQue")}</p>
            <button type="button" className="ac-b" data-principal="" onClick={probar}>
              {t("ac.probar")}
            </button>
          </div>
        )}
      </div>
    );

  const linea =
    vista === "curso" ? (
      esperando && hayAlgo(ocup) ? (
        <p className="ac-l" data-tono="espera" role="status">
          <Clock size={16} strokeWidth={2} aria-hidden="true" />
          {t("ac.espera", { que: cuenta(ocup) })}
        </p>
      ) : (
        <p className="ac-l" role="status">
          {t(palabraCelu("actualizando", act, version, ultimo).clave as "ac.preparando")}
        </p>
      )
    ) : vista === "listo" ? (
      <p className="ac-l" data-tono="bien" role="status">
        <Check size={16} strokeWidth={2.4} aria-hidden="true" />
        {t("ac.lista", { v: version || equipo?.version || "" })}
      </p>
    ) : vista === "error" ? (
      <p className="ac-l" data-tono="mal" role="alert">
        <TriangleAlert size={16} strokeWidth={2.2} aria-hidden="true" />
        {t(palabraCelu("error", act, version, ultimo).clave as "tj.error")}
      </p>
    ) : (
      <p className="ac-l">{equipo ? t("ac.version", { v: instalada, so: sistema }) : sinEquipo ? "" : t("ac.mirando")}</p>
    );

  return (
    <div ref={caja} className="ac" data-vista={vista} role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1}>
      <header className="ac-cab">
        <button type="button" className="ac-volver" aria-label={t("ac.volver")} onClick={volverAtras}>
          <ArrowLeft size={22} strokeWidth={2} aria-hidden="true" />
        </button>
        <h1>{titulo}</h1>
      </header>

      <section className="ac-tj" data-equipo={tipo}>
        <div className="ac-tj-c">
          <Aparato ref={dibujo} tipo={tipo} pasos={pasos} modo={vista === "curso" && act.fase === "instalando" ? "corre" : vista === "error" ? "roto" : ""} />
          <div>
            <h2>{maquinas.esta.nombre}</h2>
            {linea}
          </div>
        </div>

        {noSePudo !== null ? (
          <p className="ac-nota" data-tono="mal" role="alert">
            <TriangleAlert size={18} strokeWidth={2.2} aria-hidden="true" />
            <span>{textoMain(noSePudo)}</span>
          </p>
        ) : null}

        {vista === "nopuede" ? <p className="ac-p">{t(equipo?.so === "win32" ? "ac.noPuedeWindows" : "ac.noPuede")}</p> : null}
        {vista === "aldia" ? <p className="ac-p">{t("ac.alDia")}</p> : null}
        {vista === "cargando" && sinEquipo ? (
          <>
            <p className="ac-p" role="alert">{t("ac.viejo")}</p>
            <button type="button" className="ac-b" data-principal="" data-recargar="" onClick={() => location.reload()}>
              {t("ac.recargar")}
            </button>
          </>
        ) : null}

        {vista === "elegir" ? (
          <>
            <p className="ac-l" data-corriendo="">
              {sinNada ? <Check size={16} strokeWidth={2.4} aria-hidden="true" /> : <i className="ac-rueda" aria-hidden="true" />}
              {ocup.leyendo ? t("ac.mirandoCorre") : sinNada ? t("ac.nada") : t("ac.trabajando", { que: cuenta(ocup) })}
            </p>
            {sinNada ? <p className="ac-p" data-fondo="">{t("ac.fondoCorta")}</p> : null}
            {aviso?.sucio ? <p className="ac-p">{t("trama.sucio")}</p> : null}
            <button type="button" className="ac-b" data-principal="" disabled={mandando || aviso?.sucio === true} onClick={() => (sinNada ? pedir("esperar") : setPaso("corre"))}>
              {t("ac.actualizar")}
            </button>
          </>
        ) : null}

        {vista === "corre" ? (
          <>
            <p className="ac-p">{sinNada ? t("ac.yaNada") : t("ac.siAhora")}</p>
            <ul className="ac-co">
              {ocup.leyendo ? <li data-tipo="mirando">{t("ac.mirandoCorre")}</li> : null}
              {corriendo(ocup).map((c) => (
                <li key={`${c.tipo}:${c.id}`} data-tipo={c.tipo}>
                  {c.tipo === "chat" ? (
                    <Scissors className="ac-se-corta" size={20} strokeWidth={2} aria-hidden="true" />
                  ) : c.tipo === "worker" ? (
                    <Check className="ac-sigue" size={20} strokeWidth={2.4} aria-hidden="true" />
                  ) : (
                    <TriangleAlert className="ac-se-corta" size={20} strokeWidth={2} aria-hidden="true" />
                  )}
                  <b>{c.tipo === "integracion" ? t("ac.integracion") : c.nombre}</b>
                  <span>
                    {c.tipo === "chat"
                      ? t("ac.chatCorta")
                      : c.tipo === "integracion"
                        ? t("ac.integracionCorta")
                        : c.enCola
                          ? t("ac.workerCola")
                          : c.chat
                            ? t("ac.workerSigueDe", { chat: c.chat })
                            : t("ac.workerSigue")}
                  </span>
                </li>
              ))}
            </ul>
            <p className="ac-p" data-fondo="">{t("ac.fondoCorta")}</p>
            <div className="ac-bs">
              <button type="button" className="ac-b" data-principal="" data-modo="esperar" disabled={mandando} onClick={() => pedir("esperar")}>
                {t("ac.cuandoTerminen")}
              </button>
              <button type="button" className="ac-b" data-modo="ya" disabled={mandando} onClick={() => pedir("ya")}>
                {textoAhora(chatsCortados(ocup).length)}
              </button>
            </div>
          </>
        ) : null}

        {vista === "clave" ? (
          <div className="ac-clave">
            <ClaveTrama error={clave.error} comprobando={mandando} alConfirmar={(c) => pedir(clave.modo, c)} alCancelar={volverAtras} />
          </div>
        ) : null}

        {vista === "curso" && esperando ? (
          <div className="ac-bs" data-dos="">
            <button type="button" className="ac-b" data-cancelar="" onClick={() => { fuente.cancelarEsperaTrama(); recordar(null); setAct({ fase: "nada" }); }}>
              {t("trama.cancelarEspera")}
            </button>
            <button type="button" className="ac-b" data-ahora="" disabled={mandando} onClick={() => pedir("ya")}>
              {textoAhora(chatsCortados(ocup).length)}
            </button>
          </div>
        ) : null}

        {vista === "error" && act.fase === "error" ? (
          <>
            <p className="ac-p">
              {t(motivoError(act.error) as "tj.motivoRed")} {instalada ? t("ac.sigueEn", { v: instalada }) : null}
            </p>
            <details className="ac-det">
              <summary>{t("ac.detalle")}</summary>
              <p>{textoMain(act.error)}</p>
            </details>
            <div className="ac-bs" data-dos="">
              <button type="button" className="ac-b" data-principal="" onClick={() => { fuente.limpiarTrama(); recordar(null); setAct({ fase: "nada" }); setPaso(sinNada ? "elegir" : "corre"); if (sinNada) pedir("esperar"); }}>
                {t("tj.reintentar")}
              </button>
              <button type="button" className="ac-b" data-descartar="" onClick={terminar}>
                {t("tj.descartar")}
              </button>
            </div>
          </>
        ) : null}
      </section>

      {vista === "elegir" || vista === "aldia" || vista === "nopuede" ? <Otras /> : null}

      {vista === "listo" && cortadosAl.length ? (
        <p className="ac-nota" data-tono="espera">
          <Scissors size={18} strokeWidth={2} aria-hidden="true" />
          <span>{cortadosAl.length === 1 ? t("ac.seCorto", { a: cortadosAl[0] }) : t("ac.seCortaron", { a: cortadosAl.map((n) => `«${n}»`).join(", ") })}</span>
        </p>
      ) : null}

      <div className="ac-pie">
        {vista === "curso" ? <p className="ac-podes">{t("ac.podesSalir")}</p> : null}
        {vista === "curso" || vista === "listo" || vista === "aldia" || vista === "nopuede" || (vista === "cargando" && sinEquipo) ? (
          <button type="button" className="ac-b" data-principal={vista === "listo" ? "" : undefined} data-chats="" onClick={atras}>
            <MessageSquare size={18} strokeWidth={2} aria-hidden="true" />
            {t("ac.volverChats")}
          </button>
        ) : null}
        {vista === "listo" && esVentana() && act.fase === "hecho" && !yaEstrenada(act.version) ? (
          <button type="button" className="ac-b" onClick={() => { fuente.limpiarTrama(); fuente.reiniciarVentana(); }}>
            {t("trama.reiniciarVentana")}
          </button>
        ) : null}
        {(vista === "listo" && recuerdo?.notas) || (vista === "elegir" && aviso?.notas) ? (
          <button type="button" className="ac-b" data-llano="" onClick={() => fuente.abrirNotasTrama((vista === "listo" ? recuerdo?.notas : aviso?.notas) ?? "")}>
            {t("trama.notas")}
          </button>
        ) : null}
        {vista === "elegir" ? (
          <button type="button" className="ac-b" data-llano="" onClick={() => { fuente.descartarAvisoTrama(); atras(); }}>
            {t("trama.descartar")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** «1 chat y 2 workers». */
function cuenta(o: OcupacionTrama): string {
  const partes = [
    o.lideres > 0 ? t(o.lideres === 1 ? "ac.chat1" : "ac.chats", { n: o.lideres }) : null,
    o.workers > 0 ? t(o.workers === 1 ? "ac.worker1" : "ac.workers", { n: o.workers }) : null,
    o.otras > 0 ? t("trama.integracion") : null,
  ].filter((x): x is string => x !== null);
  if (partes.length < 2) return partes[0] ?? "";
  return `${partes.slice(0, -1).join(", ")}${t("ac.y")}${partes[partes.length - 1]}`;
}

const textoAhora = (chats: number) => (chats === 0 ? t("ac.ahora") : chats === 1 ? t("ac.ahoraCorta1") : t("ac.ahoraCorta", { n: chats }));

/** Las otras máquinas que Trama ya conoce: su nombre y cómo están. Su versión no se sabe desde acá, y no hay botón. */
function Otras() {
  const { otras } = useMaquinas();
  if (!otras.length) return null;
  return (
    <div className="ac-otras">
      {otras.map((m) => (
        <section key={m.id} className="ac-tj ac-tj-c" data-otra="" data-estado={m.estado}>
          <span className="ac-otra-i" aria-hidden="true">
            {m.estado === "sinConexion" ? <Unplug size={32} strokeWidth={1.7} /> : <Icono maquina={m} size={32} />}
          </span>
          <div>
            <h2>{m.nombre}</h2>
            <p className="ac-l">
              {t(m.estado === "conectada" ? "ac.otraConectada" : m.estado === "soloLectura" ? "ac.otraVersion" : m.estado === "conectando" ? "ac.otraConectando" : "ac.otraSin")}
            </p>
          </div>
        </section>
      ))}
    </div>
  );
}
