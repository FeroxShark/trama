// Lo de sistema en la conversación (B18, src/hilo/sistema-logica.ts), en la vista de
// un worker y en el chat de un líder: lo que dice Claude Code, una línea chica
// con su ícono (rojo el límite y los errores, gris lo demás); lo que inyecta
// como si fuera del usuario, una tarjeta centrada y plegada que al abrirse
// muestra el texto crudo. Compactar y venir de un relevo (B19), un divisor gris
// que se abre al resumen o al pedido del relevo. Y los avisos (una tarea de fondo
// que terminó o falló, un mensaje de otra sesión, un aviso de Trama): un renglón sin
// caja con la marca de quién avisa, lo que pasó (ícono y palabra) y sus acciones; con
// varios ayudantes, un título que suma y un renglón cada uno. Cómo llegan: avisos-llegada.ts.
import { memo, useState } from "react";
import {
  BellRing,
  Bot,
  Check,
  ChevronRight,
  CircleSlash,
  FileText,
  FoldVertical,
  GitMerge,
  Hourglass,
  Image,
  ArrowRightLeft,
  Info,
  LifeBuoy,
  Mail,
  MessagesSquare,
  Puzzle,
  Repeat,
  RotateCw,
  ScrollText,
  Settings2,
  SquareSlash,
  SquareTerminal,
  TriangleAlert,
  Webhook,
  X,
  type LucideIcon,
  CirclePause,
  Redo2,
} from "lucide-react";
import { locale, t, type ClaveSola } from "../i18n";
import { IcActividad, IcDecidir, IcFallo, IcOk, IcProbar } from "../ui/iconos";
import { fuente } from "../datos/fuente";
import { mensaje } from "../puente";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { hora } from "./Hace";
import { Boton } from "../ui/componentes";
import { Pastilla, Tooltip, type Tono } from "../ui/apoyo";
import { nombreModelo } from "./opciones";
import { TarjetaRemitente } from "./TarjetaRemitente";
import { Llegada, MarcaAviso, type ComoSalio, type DatosLlegada } from "./avisos-llegada";
import { irANota } from "./nota-compactar";
import type { AvisoTexto } from "../../electron/avisos-worker.ts";
import type { ClaseTarjeta, EstadoFilaAviso, Linea, Sistema as S, Tarjeta } from "./sistema-logica";
import { filasDeAviso, tonoDeEstado } from "./sistema-logica";
import "./atencion.css";

const ICONO: Record<ClaseTarjeta, LucideIcon> = {
  skill: Puzzle,
  tarea: BellRing,
  mensaje: MessagesSquare,
  comando: SquareSlash,
  salida: SquareTerminal,
  caveat: Info,
  recordatorio: ScrollText,
  resumen: FileText,
  hook: Webhook,
  continua: RotateCw,
  imagen: Image,
  meta: Settings2,
};

type LineaChica = Exclude<Linea, { clase: "compacto" | "viene" | "destrabo" | "cambio" | "aviso" | "remitente" }>;

function textoLinea(s: LineaChica): { texto: string; grave: boolean; Icono: LucideIcon } {
  switch (s.clase) {
    case "limite":
      return {
        texto: s.hasta !== null ? t(s.semana ? "sistema.limiteSemana" : "sistema.limite", { h: hora(s.hasta) }) : s.texto,
        grave: true,
        Icono: Hourglass,
      };
    case "error":
      return { texto: s.texto, grave: true, Icono: TriangleAlert };
    case "nota":
      return { texto: s.texto, grave: false, Icono: Info };
    case "interrumpido":
      return { texto: t(/tool use/.test(s.texto) ? "sistema.interrumpidoHerr" : "sistema.interrumpido"), grave: false, Icono: CircleSlash };
  }
}

/** Un divisor gris a lo ancho; con `crudo`, se abre a él (lo de adentro se arma al abrir). */
/** Cuándo siguió con otro modelo: la hora si fue hoy, si no el día y la hora. */
function horaDelCambio(ts: string | null): string {
  const ms = ts ? Date.parse(ts) : NaN;
  if (!Number.isFinite(ms)) return "";
  const h = hora(ms / 1000);
  const f = new Date(ms);
  return f.toDateString() === new Date().toDateString() ? h : `${f.toLocaleDateString(locale(), { day: "numeric", month: "short" })} ${h}`;
}

function Divisor({ Icono, texto, crudo, notaKey }: { Icono: LucideIcon; texto: string; crudo: string | null; notaKey?: string }) {
  const [abierta, setAbierta] = useState(false);
  const botonVer = notaKey ? (
    <>
      <span className="sis-div-sep" aria-hidden="true">·</span>
      <button type="button" className="sis-div-ver" onClick={(e) => irANota(e.currentTarget, notaKey)}>
        {t("sistema.verNota")}
      </button>
    </>
  ) : null;
  if (!crudo?.trim())
    return (
      <div className="sis-div">
        <span className="sis-div-t">
          <Icono size={12} strokeWidth={2} />
          <span>{texto}</span>
          {botonVer}
        </span>
      </div>
    );
  if (notaKey)
    return (
      <div className="sis-div" data-abierta={abierta ? "" : undefined}>
        <div className="sis-div-t">
          <button type="button" className="sis-div-b" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}>
            <Icono size={12} strokeWidth={2} />
            <span>{texto}</span>
            <ChevronRight className="sis-f" size={11} strokeWidth={2} />
          </button>
          {botonVer}
        </div>
        {abierta ? <pre>{crudo.trim()}</pre> : null}
      </div>
    );
  return (
    <details className="sis-div" open={abierta} onToggle={(e) => setAbierta(e.currentTarget.open)}>
      <summary className="sis-div-t">
        <Icono size={12} strokeWidth={2} />
        <span>{texto}</span>
        <ChevronRight className="sis-f" size={11} strokeWidth={2} />
      </summary>
      {abierta ? <pre>{crudo.trim()}</pre> : null}
    </details>
  );
}

function etiqueta(s: Tarjeta): string {
  const d = s.dato;
  switch (s.clase) {
    case "skill":
      return d ? t("sistema.skill", { n: d }) : t("sistema.skillSin");
    case "tarea":
      return t("av.tarea");
    case "mensaje":
      return s.chat ? t("sistema.mensajeChat") : d ? t("sistema.mensaje", { n: d }) : t("sistema.mensajeSin");
    case "comando":
      return d ? t("sistema.comando", { c: d }) : t("sistema.comandoSin");
    case "salida":
      return d ? t("sistema.salida", { d }) : t("sistema.salidaSin");
    default:
      return t(SOLA[s.clase]);
  }
}

const SOLA: Record<Exclude<ClaseTarjeta, "skill" | "tarea" | "mensaje" | "comando" | "salida">, ClaveSola> = {
  caveat: "sistema.caveat",
  recordatorio: "sistema.recordatorio",
  resumen: "sistema.resumen",
  hook: "sistema.hook",
  continua: "sistema.continua",
  imagen: "sistema.imagen",
  meta: "sistema.meta",
};

/** Cómo salió una tarea de fondo: la palabra va siempre; el color y la chapa sólo la acompañan. */
const SALIDA_TAREA: Record<string, { n: ComoSalio; palabra: ClaveSola; Chapa: LucideIcon }> = {
  completed: { n: "ok", palabra: "av.termino", Chapa: Check },
  failed: { n: "mal", palabra: "av.fallo", Chapa: X },
  error: { n: "mal", palabra: "av.fallo", Chapa: X },
  killed: { n: "otro", palabra: "av.parada", Chapa: CircleSlash },
  stopped: { n: "otro", palabra: "av.parada", Chapa: CircleSlash },
  cancelled: { n: "otro", palabra: "av.parada", Chapa: CircleSlash },
};

/** Una tarea de fondo: un renglón que se abre al texto crudo. */
function TareaDeFondo({ s, llega }: { s: Tarjeta; llega?: DatosLlegada }) {
  const [abierta, setAbierta] = useState(false);
  const salida = s.estado ? SALIDA_TAREA[s.estado] : undefined;
  const n = salida?.n ?? "otro";
  const palabra = salida ? t(salida.palabra) : (s.estado ?? t("av.tarea"));
  const que = s.dato ?? t("sistema.tareaSin");
  return (
    <Llegada llega={llega} texto={`${t("av.tarea")}. ${palabra}: ${que}`}>
      <details className="av-d" data-tarea="" onToggle={(e) => setAbierta(e.currentTarget.open)}>
        <summary className="av av-fila" data-n={n}>
          <MarcaAviso quien="terminal" n={n} generico={SquareTerminal} Chapa={salida?.Chapa ?? Info} />
          <span className="av-tx av-l1">
            <span className="av-oculto">{`${t("av.tarea")}: `}</span>
            <span className="av-pal">{palabra}</span>
            <span className="av-que">{que}</span>
          </span>
          <ChevronRight className="av-flecha" size={12} strokeWidth={2} aria-hidden="true" />
        </summary>
        {abierta ? <pre>{s.crudo.trim()}</pre> : null}
      </details>
    </Llegada>
  );
}

/** El mensaje de otra sesión o de otro chat: quién y el texto a la vista; el nombre abre el crudo. */
function MensajeAjeno({ s, llega }: { s: Tarjeta; llega?: DatosLlegada }) {
  const [abierta, setAbierta] = useState(false);
  const quien = etiqueta(s);
  return (
    <Llegada llega={llega} texto={`${quien}. ${s.texto ?? ""}`}>
      <div className="av av-fila av-msg" data-n="msg">
        <MarcaAviso quien={undefined} n="msg" generico={MessagesSquare} Chapa={Mail} />
        <div className="av-tx">
          <button type="button" className="av-pal av-crudo" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}>
            {quien}
            <ChevronRight className="av-flecha" size={12} strokeWidth={2} aria-hidden="true" />
          </button>
          {s.texto ? <p className="av-l2">{s.texto}</p> : null}
          {abierta ? <pre>{s.crudo.trim()}</pre> : null}
        </div>
      </div>
    </Llegada>
  );
}

function Tarjeta_({ s, llega }: { s: Tarjeta; llega?: DatosLlegada }) {
  // Captura con `HILOS_VARIANTE=abierta`: la de la skill, abierta.
  const [abierta, setAbierta] = useState(() => MODO.captura !== null && MODO.variante === "abierta" && s.clase === "skill");
  if (s.clase === "tarea") return <TareaDeFondo s={s} llega={llega} />;
  if (s.clase === "mensaje") return <MensajeAjeno s={s} llega={llega} />;
  const Icono = ICONO[s.clase];
  return (
    <details className="sis-t" open={abierta} onToggle={(e) => setAbierta(e.currentTarget.open)}>
      <summary>
        <Icono size={12} strokeWidth={2} />
        <span>{etiqueta(s)}</span>
        <ChevronRight className="sis-f" size={11} strokeWidth={2} />
      </summary>
      {/* El texto crudo se arma recién al abrir: el resumen de compactar pesa. */}
      {abierta ? <pre>{s.crudo.trim()}</pre> : null}
    </details>
  );
}

/** Ícono y palabra de cada estado de un worker en un aviso: la palabra va siempre, el color (`tonoDeEstado`) sólo la acompaña. */
const ESTADO_AVISO: Record<EstadoFilaAviso, { Icono: LucideIcon; rotulo: ClaveSola; n: ComoSalio; Chapa: LucideIcon }> = {
  termino: { Icono: IcOk, rotulo: "av.listo", n: "ok", Chapa: Check },
  sinResumen: { Icono: FileText, rotulo: "sistema.avisoSinResumen", n: "ok", Chapa: Check },
  decision: { Icono: IcDecidir, rotulo: "sistema.avisoChipDecision", n: "aviso", Chapa: IcDecidir },
  faltaInfo: { Icono: Info, rotulo: "sistema.avisoFaltaInfo", n: "aviso", Chapa: Info },
  falla: { Icono: IcFallo, rotulo: "sistema.avisoFallo", n: "mal", Chapa: X },
  medias: { Icono: CirclePause, rotulo: "estado.medias", n: "aviso", Chapa: CirclePause },
  siguio: { Icono: Redo2, rotulo: "estado.siguio", n: "corre", Chapa: Redo2 },
  probar: { Icono: IcProbar, rotulo: "sistema.avisoProbar", n: "probar", Chapa: IcProbar },
  corre: { Icono: IcActividad, rotulo: "sistema.avisoCorre", n: "corre", Chapa: IcActividad },
};

/** Los contadores de una tanda, en este orden. Terminó con o sin resumen cuentan juntos. */
const CONTADORES: { estados: EstadoFilaAviso[]; tono: Tono; rotulo: "sistema.contOk" | "sistema.contDecision" | "sistema.contFaltaInfo" | "sistema.contFalla" | "sistema.contMedias" | "sistema.contSiguio" | "sistema.contProbar" | "sistema.contCorre" }[] = [
  { estados: ["termino", "sinResumen"], tono: "ok", rotulo: "sistema.contOk" },
  { estados: ["decision"], tono: "aviso", rotulo: "sistema.contDecision" },
  { estados: ["faltaInfo"], tono: "aviso", rotulo: "sistema.contFaltaInfo" },
  { estados: ["falla"], tono: "error", rotulo: "sistema.contFalla" },
  { estados: ["medias"], tono: "aviso", rotulo: "sistema.contMedias" },
  { estados: ["siguio"], tono: "acento", rotulo: "sistema.contSiguio" },
  { estados: ["probar"], tono: "neutro", rotulo: "sistema.contProbar" },
  { estados: ["corre"], tono: "acento", rotulo: "sistema.contCorre" },
];

function Contadores({ trabajos, resumen }: { trabajos: AvisoTexto["trabajos"]; resumen: string }) {
  return (
    <span className="sis-aviso-cont" role="group" aria-label={resumen}>
      {CONTADORES.map(({ estados, tono, rotulo }) => {
        const n = trabajos.filter((x) => estados.includes(x.estado)).length;
        if (!n) return null;
        const texto = t(rotulo, { n });
        return (
          <Tooltip key={rotulo} texto={texto}>
            <Pastilla icono={ESTADO_AVISO[estados[0]!].Icono} tono={tono} contador={n} role="img" aria-label={texto} tabIndex={0} />
          </Tooltip>
        );
      })}
    </span>
  );
}

/**
 * Una fila por worker, de la misma altura para todos: ícono y palabra de su estado, la tarea (entera al pasar el mouse) y, en la
 * misma línea, Relanzar si falló y «Abrir», que abre su hilo (el id va en su tooltip). No tiene fondo ni borde propios.
 */
export type IntegrarAviso = { puede: (id: string) => boolean; hacer: (id: string) => Promise<void> };

function FilaAviso({ x, alAbrirHilo, integrar }: { x: { id: string; tarea: string; falla: boolean; estado: EstadoFilaAviso }; alAbrirHilo?: (id: string) => void; integrar?: IntegrarAviso }) {
  const { rotulo, n, Chapa } = ESTADO_AVISO[x.estado];
  const falla = x.estado === "falla";
  const terminada = x.estado === "termino" || x.estado === "sinResumen";
  const [relanzo, setRelanzo] = useState<"relanzando" | "hecho" | { error: string } | null>(null);
  const [integro, setIntegro] = useState<"integrando" | "hecho" | { error: string } | null>(null);
  const relanzar = () => {
    setRelanzo("relanzando");
    fuente.relanzarWorker(x.id).then(
      () => setRelanzo("hecho"),
      (e) => setRelanzo({ error: mensaje(e) }),
    );
  };
  const integrarYa = () => {
    if (!integrar || integro === "integrando" || integro === "hecho") return;
    setIntegro("integrando");
    integrar.hacer(x.id).then(
      () => setIntegro("hecho"),
      (e) => setIntegro({ error: mensaje(e) }),
    );
  };
  const mostrarIntegrar = terminada && !!integrar && (integrar.puede(x.id) || integro !== null);
  const rotuloRelanzar = t(relanzo === "relanzando" ? "avisoW.relanzando" : relanzo === "hecho" ? "avisoW.relanzado" : "sistema.avisoRelanzar");
  return (
    <li className="sis-aviso-fila" data-estado={x.estado}>
      <div className="sis-aviso-linea av av-fila" data-n={n}>
        <MarcaAviso quien={x.id} n={n} generico={Bot} Chapa={Chapa} />
        <span className="av-tx av-l1">
          <span className="sis-aviso-e" data-tono={tonoDeEstado(x.estado)}>
            <span>{t(rotulo)}</span>
          </span>
          <Tooltip texto={x.tarea}>
            <span className="sis-aviso-tarea" tabIndex={0}>
              {x.tarea}
            </span>
          </Tooltip>
        </span>
        <span className="av-botones">
          {falla ? (
            <button type="button" className="sis-aviso-r" data-estado={relanzo === null || typeof relanzo === "object" ? undefined : relanzo} disabled={relanzo === "relanzando" || relanzo === "hecho"} data-tip={t("avisoW.relanzarTip")} onClick={relanzar}>
              {relanzo === "hecho" ? <IcOk size={14} strokeWidth={2.2} aria-hidden="true" /> : <RotateCw size={14} strokeWidth={2.2} aria-hidden="true" />}
              {/* En reposo es sólo el ícono; mientras relanza y al terminar, además dice qué pasó. */}
              <span className={relanzo === "relanzando" || relanzo === "hecho" ? undefined : "av-oculto"}>{rotuloRelanzar}</span>
            </button>
          ) : null}
          {mostrarIntegrar ? (
            <button
              type="button"
              className="sis-aviso-i"
              data-integrar-aviso=""
              data-estado={integro === "hecho" ? "hecho" : integro === "integrando" ? "integrando" : undefined}
              disabled={integro === "integrando" || integro === "hecho"}
              data-tip={t("sistema.avisoIntegrarTip")}
              onClick={integrarYa}
            >
              {integro === "hecho" ? <IcOk size={12} strokeWidth={2.2} aria-hidden="true" /> : <GitMerge size={12} strokeWidth={2.2} aria-hidden="true" />}
              {t(integro === "integrando" ? "sistema.avisoIntegrando" : integro === "hecho" ? "sistema.avisoIntegrado" : "sistema.avisoIntegrar")}
            </button>
          ) : null}
          {alAbrirHilo ? (
            <button type="button" className="sis-aviso-ver" data-tip={t("sistema.avisoVer", { id: x.id })} aria-label={t("sistema.avisoAbrir", { id: x.id })} onClick={() => alAbrirHilo(x.id)}>
              {t("sistema.avisoAbrirCorto")}
            </button>
          ) : null}
        </span>
      </div>
      {relanzo && typeof relanzo === "object" ? (
        <div className="caja-error" role="alert">
          {t("avisoW.relanzarFallo", { e: relanzo.error })}
        </div>
      ) : null}
      {integro && typeof integro === "object" ? (
        <div className="caja-error" role="alert">
          {t("sistema.avisoIntegrarFallo", { e: integro.error })}
        </div>
      ) : null}
    </li>
  );
}

/** Hasta tres marcas amontonadas: los que avisan juntos. */
function Pila({ ids }: { ids: string[] }) {
  return (
    <span className="av-pila" aria-hidden="true">
      {ids.slice(0, 3).map((id) => (
        <MarcaAviso key={id} quien={id} n="otro" generico={Bot} />
      ))}
    </span>
  );
}

/**
 * Un aviso de Trama. Uno solo: su renglón. Varios: el título que suma (con los contadores) y un renglón cada uno; primero los que
 * piden decisión, después los que fallaron y los terminados. Con más de cinco, los terminados se pliegan en «N terminados»
 * (desplegable, cerrado).
 */
function Aviso({ a, alAbrirHilo, integrar, llega }: { a: AvisoTexto; alAbrirHilo?: (id: string) => void; integrar?: IntegrarAviso; llega?: DatosLlegada }) {
  const fallas = a.trabajos.filter((x) => x.falla).length;
  const { visibles, plegadas } = filasDeAviso(a.trabajos);
  const varios = a.trabajos.length > 1;
  const titulo = t("av.ayudantes", { n: a.trabajos.length });
  const resumen = `${t("sistema.avisoTanda", { n: a.trabajos.length })}${fallas ? ` · ${t("sistema.avisoFallas", { k: fallas })}` : ""}`;
  const solo = a.trabajos.length === 1 ? a.trabajos[0] : null;
  const sinWorkers = t(a.volvioCupo ? "sistema.avisoVolvioCupo" : "sistema.avisoSin");
  const dicho = solo ? `${t(ESTADO_AVISO[solo.estado].rotulo)}: ${solo.tarea}` : varios ? resumen : sinWorkers;
  return (
    <Llegada llega={llega} texto={`${t("sistema.avisoRotulo")}. ${dicho}`}>
      <div className="sis-aviso" role="group" aria-label={t("sistema.avisoRotulo")} data-varios={varios ? "" : undefined}>
        {varios ? (
          <div className="sis-aviso-h">
            <Pila ids={a.trabajos.map((x) => x.id)} />
            <span className="av-tit">{titulo}</span>
            <Contadores trabajos={a.trabajos} resumen={resumen} />
          </div>
        ) : null}
        {a.trabajos.length ? (
          <>
            {visibles.length ? (
              <ul className="sis-aviso-l">
                {visibles.map((x) => (
                  <FilaAviso key={x.id} x={x} alAbrirHilo={alAbrirHilo} integrar={integrar} />
                ))}
              </ul>
            ) : null}
            {plegadas.length ? (
              <details className="sis-aviso-pliegue">
                <summary>
                  <ChevronRight className="sis-aviso-flecha" size={11} strokeWidth={2} aria-hidden="true" />
                  <span>{plegadas.length === 1 ? t("sistema.avisoPliegueUno") : t("sistema.avisoPliegue", { n: plegadas.length })}</span>
                </summary>
                <ul className="sis-aviso-l">
                  {plegadas.map((x) => (
                    <FilaAviso key={x.id} x={x} alAbrirHilo={alAbrirHilo} integrar={integrar} />
                  ))}
                </ul>
              </details>
            ) : null}
          </>
        ) : (
          <div className="av av-fila" data-n="otro">
            <MarcaAviso quien={undefined} n="otro" generico={BellRing} Chapa={Info} />
            <span className="av-tx">
              <span className="sis-aviso-tarea">{sinWorkers}</span>
            </span>
          </div>
        )}
      </div>
    </Llegada>
  );
}

/** `nombre`: el del líder, para "Viene de …" (los workers no tienen relevo). `alAbrirHilo`: abre el hilo de un worker (los ids de un aviso). */
type Props = {
  s: S;
  nombre?: string | null;
  alAbrirHilo?: (id: string) => void;
  /** «Seguir con otro modelo» (#1791): lo ofrece la línea del último límite de uso, mientras el líder no trabaja. */
  alSeguir?: () => void;
  integrar?: IntegrarAviso;
  /** Abre el chat de quien mandó un mensaje. */
  alAbrirLider?: (id: string) => void;
  /** Este aviso llegó con el chat abierto: se anima una vez (avisos-llegada.ts). */
  llega?: DatosLlegada;
};

/** Cada pasada de `turnos()` arma objetos nuevos: lo de un mismo mensaje no cambia (el crudo, sin serializar: pesa). */
const igual = ({ s: a, nombre: na, alAbrirHilo: ha, alSeguir: sa, integrar: ia, alAbrirLider: la }: Props, { s: b, nombre: nb, alAbrirHilo: hb, alSeguir: sb, integrar: ib, alAbrirLider: lb }: Props) =>
  la === lb &&
  na === nb &&
  ha === hb &&
  !sa === !sb &&
  (a.tipo === "linea" && a.clase === "aviso" ? ia === ib : !ia === !ib) &&
  (a === b ||
  (a.tipo === "tarjeta" && b.tipo === "tarjeta"
    ? a.clase === b.clase && a.dato === b.dato && a.estado === b.estado && a.crudo === b.crudo
    : a.tipo === "linea" && b.tipo === "linea" && JSON.stringify(a) === JSON.stringify(b)));

/** Una línea o una tarjeta de sistema. */
export const Sistema = memo(function Sistema({ s, nombre, alAbrirHilo, alSeguir, integrar, alAbrirLider, llega }: Props) {
  useIdioma();
  if (s.tipo === "tarjeta") return <Tarjeta_ s={s} llega={llega} />;
  if (s.clase === "compacto") {
    const k = s.antes ? t("aviso.antes", { k: Math.max(1, Math.round(s.antes / 1000)) }) : "";
    const base = t(s.auto ? "sistema.compactadaAuto" : "sistema.compactada") + k;
    const texto = s.nota ? `${base} · ${t("sistema.compactadaConNota")}` : base;
    return <Divisor Icono={FoldVertical} texto={texto} crudo={s.resumen ?? null} notaKey={s.nota} />;
  }
  if (s.clase === "cambio") {
    const h = horaDelCambio(s.ts);
    return <Divisor Icono={ArrowRightLeft} texto={s.modelo ? t("sistema.cambio", { m: nombreModelo(s.modelo), h }) : t("sistema.cambioSin", { h })} crudo={null} />;
  }
  if (s.clase === "destrabo")
    return <Divisor Icono={LifeBuoy} texto={t(s.agotado ? "hz.destraboTope" : "hz.destrabo", { que: s.que })} crudo={null} />;
  if (s.clase === "viene")
    return <Divisor Icono={Repeat} texto={nombre ? t("relevo.viene", { n: nombre }) : t("relevo.vieneSin")} crudo={s.texto} />;
  if (s.clase === "remitente") return <TarjetaRemitente remitente={s.remitente} texto={s.texto} enCola={s.enCola} alAbrir={alAbrirLider} llega={llega} />;
  if (s.clase === "aviso") return <Aviso a={s.aviso} alAbrirHilo={alAbrirHilo} integrar={integrar} llega={llega} />;
  const { texto, grave, Icono } = textoLinea(s);
  // El límite dice la hora en palabras de la app; el texto de `claude`, al pasar el mouse.
  const crudo = s.clase === "limite" && s.hasta !== null ? s.texto : undefined;
  return (
    <div className="sis" data-tono={grave ? "grave" : undefined} data-tip={crudo}>
      <Icono size={12} strokeWidth={2} />
      <span>{texto}</span>
      {alSeguir && s.clase === "limite" ? (
        <Boton type="button" className="aviso-accion aviso-seguir" data-seguir-con onClick={alSeguir}>
          <ArrowRightLeft size={12} strokeWidth={2} aria-hidden="true" />
          {t("aviso.seguir")}
        </Boton>
      ) : null}
    </div>
  );
}, igual);
