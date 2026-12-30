// El techo de la caja de escribir: lo que está corriendo en este chat, en una sola pieza con el mensaje en espera (Bandeja.tsx) y la caja. Cerrado
// es una línea: lo más importante con palabras y cuánto más hay. Abierto, hasta tres partes (Ahora, Workers, De fondo), cada cosa con su tiempo, su
// salida y Parar. Sin nada corriendo no está. Qué se cuenta y qué manda lo decide techo-logica.ts: cada cosa entra una sola vez.
// La caja está anclada abajo: lo que aparece crece para arriba y ella no se mueve (techo-caja.css).
import { memo, useId, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, ChevronRight, CircleX } from "lucide-react";
import { useRemoto } from "../barra/Fila";
import { Reloj } from "../barra/piezas";
import type { Hilo, Lider, Mensaje } from "../datos/contrato";
import { fuente } from "../datos/fuente";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { MODO } from "../modo";
import { pintorDura } from "../tiempo";
import { Girando } from "../ui/Girando";
import { Actividad, Senal } from "./Actividad";
import { clasificar, detalleLinea, ocultarSecretos, vistaDe, type Paralela } from "./actividad-logica";
import { cuantos, EstadoTexto, ICONO, nombreDe } from "./EstadoChat";
import { abrirEstado } from "./estado-chat-abierto";
import { tandaDeWorkers, type FilaWorker } from "./estado-chat-logica";
import { FilaFondo, Salida } from "./Fondo";
import { tareasDeFondo } from "./fondo-logica";
import { useActividadViva } from "./Hace";
import { IconoClave } from "./IconoAccion";
import { Parar } from "./Parar";
import { Compactando, Pasando } from "./Posta";
import type { PrensaViva } from "./cerebro/LogoPrensa";
import { armarTecho, lineaTecho, unaSola, type FilaTecho, type Techo as Datos } from "./techo-logica";
import "./techo-caja.css";

/** Lo que hace el líder según quien monta la caja: `vivo`, lo cuenta su stream; con `desde`, trabaja y no dice en qué; `null`, nada que mostrar acá. */
export type PasoChat = "vivo" | "pasando" | { desde: number | null } | { compacta: number | null } | null;

type Props = {
  sid: string | null;
  /** Es un líder de la app: se sabe qué hace y se le puede parar una tarea. */
  app: boolean;
  l: Lider | null;
  corridas: readonly Hilo[];
  mensajes: readonly Mensaje[];
  paso: PasoChat;
  /** La compactación que se ve en este chat (con su final), si la escena de arriba no la está mostrando. */
  prensa?: PrensaViva | null;
  modelo: string | null;
  effort: string | null;
  piensa: boolean;
  alParar: (() => void) | null;
  alAbrirHilo?: (id: string) => void;
  /** Arriba está la escena de lo que hace el líder (LogoTrabaja.tsx): la línea no lo repite. */
  escena?: boolean;
  /** Arriba está el panel «Falta N, sigo solo»: la pieza de workers/fondo sigue acá sin repetir el número. */
  escenaSigue?: boolean;
  /** La persona pidió abrir el detalle desde la escena cuando no hay workers ni tareas de fondo. */
  detalleAbierto?: boolean;
  /** Los ayudantes están en la franja de etapas, arriba: acá no se listan ni se dice cuántos se esperan. */
  sinWorkers?: boolean;
};

/** Abierto se queda abierto al volver a ese chat (en esta sesión). */
const ABIERTOS = new Set<string>();
const SIN_MENSAJES: readonly Mensaje[] = [];
const EN_CAPTURA = MODO.captura === "lider-techo" && MODO.variante?.endsWith("abierto") === true;

export const Techo = memo(function Techo(p: Props) {
  useIdioma();
  const { sid, l, corridas, paso } = p;
  const quieto = !!useReducedMotion();
  const id = useId();
  const { viva: v, crudo, compactando } = useActividadViva(sid ?? "", p);
  const viva = paso === "vivo" ? v : null;
  const mensajes = l && !l.caido ? p.mensajes : SIN_MENSAJES;
  const fondo = useMemo(() => tareasDeFondo(mensajes), [mensajes]);
  const tanda = useMemo(() => tandaDeWorkers(corridas, Math.floor(Date.now() / 1000)), [corridas]);
  // Compactar, pasar la posta o un líder de terminal: hace algo suyo, sin herramienta que mirar. Un permiso sin contestar también manda.
  const desdeCompacta = paso && typeof paso === "object" && "compacta" in paso ? paso.compacta : null;
  const figura = paso === "pasando" ? <Pasando /> : p.prensa ? <Compactando desde={desdeCompacta} modelo={p.modelo} prensa={p.prensa} /> : paso === "vivo" && compactando && !p.escena ? <Compactando modelo={p.modelo} /> : null;
  const sinDetalle = paso && typeof paso === "object" && "desde" in paso ? paso : null;
  const espera = viva && viva.act.tipo !== "permiso" && viva.hace?.que === "herramienta" ? viva : null;
  const herramienta = espera?.hace?.nombre ?? null;
  const comando = herramienta === "Bash" ? (crudo ?? espera?.hace?.detalle ?? null) : null;
  const trabaja = !!(figura || sinDetalle || viva);
  const juntas = espera?.paralelas;
  const armado = useMemo(() => armarTecho({ paso: trabaja ? { herramienta, comando } : null, paralelas: juntas, corridas, tanda, fondo }), [trabaja, herramienta, comando, juntas, corridas, tanda, fondo]);
  const datos = useMemo(() => (p.sinWorkers ? { ...armado, workers: [], cerrados: [] } : armado), [armado, p.sinWorkers]);
  // Compactar o pasar la posta no lo cuenta la escena: eso lo sigue diciendo la línea.
  const linea = lineaTecho(datos, !!p.escena && !figura);
  const [abierto, setAbierto] = useState(() => EN_CAPTURA || (sid !== null && ABIERTOS.has(sid)));
  const alternar = () => {
    if (sid) abierto ? ABIERTOS.delete(sid) : ABIERTOS.add(sid);
    setAbierto(!abierto);
  };
  // Lo que queda por mirar adentro: una figura sola (compactando, pasando la posta) no tiene nada más.
  const seAbre = datos.workers.length > 0 || datos.fondo.length > 0 || (datos.ahora && !figura && !sinDetalle);
  const propia = viva && datos.ahora ? soloPropias(viva, datos.paralelas) : null;
  const mostrar = Boolean(linea || (p.detalleAbierto && seAbre));
  const abiertoAhora = (abierto || !!p.detalleAbierto) && seAbre;
  return (
    <AnimatePresence initial={false}>
      {mostrar ? (
        <motion.section
          key="techo"
          className="techo"
          aria-label={t("techo.region")}
          data-guia="fondo"
          data-abierto={abiertoAhora ? "" : undefined}
          data-estado={propia?.quieto != null ? "quieto" : undefined}
          data-t={propia?.act.tipo}
          initial={quieto ? false : { height: 0, opacity: 0, overflow: "hidden" }}
          animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
          exit={quieto ? { opacity: 0, transition: { duration: 0 } } : { height: 0, opacity: 0, overflow: "hidden" }}
          transition={{ duration: quieto ? 0 : 0.18, ease: [0.2, 0, 0, 1] }}
        >
          {linea ? (
            <Linea
              datos={datos}
              fallaron={p.sinWorkers ? 0 : tanda.fallaron}
              linea={linea}
              sinNumero={!!p.escenaSigue}
              cabeza={figura ?? (propia ? <Actividad {...propia} parte="linea" /> : sinDetalle && datos.ahora ? <SinDetalle desde={sinDetalle.desde} /> : null)}
              figura={!!figura}
              abrir={seAbre ? { abierto: abiertoAhora, id, alternar } : null}
            />
          ) : null}
          {abiertoAhora ? (
            <div className="techo-cuerpo" id={id}>
              <Detalle {...p} datos={datos} tanda={tanda} propia={propia} figura={!!figura} sinDetalle={sinDetalle} />
            </div>
          ) : null}
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
});

type Viva = ComponentProps<typeof Actividad>;

/** Lo que hace el líder sin contar la espera de un worker que lanzó junto con otra cosa: si queda una sola, la línea habla de ésa. */
function soloPropias(viva: Viva, paralelas: Paralela[]): Viva {
  if (!viva.paralelas?.some((x) => x.espera)) return viva;
  const sola = paralelas.find((x) => x.estado === "corriendo" || x.estado === "espera");
  if (paralelas.length > 1 || !sola) return { ...viva, paralelas };
  const hace = { que: "herramienta" as const, nombre: sola.nombre, detalle: sola.detalle || null };
  return { ...viva, paralelas: [], hace, act: clasificar(hace), crudo: null, salida: null };
}

function SinDetalle({ desde }: { desde: number | null }) {
  const reloj = useMemo(() => (desde !== null ? pintorDura(desde) : null), [desde]);
  return (
    <>
      <Senal />
      <span className="tv-encabezado">
        <span className="tv-accion">{t("estado.trabajando")}</span>
        {reloj ? <Reloj className="tv-tiempo" aria-live="off" pintor={reloj} /> : null}
      </span>
    </>
  );
}

const masWorkers = (n: number) => t(n === 1 ? "techo.masWorker1" : "techo.masWorkers", { n });

/** La línea: cerrada, lo más importante, cuánto más hay y desde cuándo; abierta, sólo el título, porque lo demás está abajo (salvo una figura, que abajo no está). */
function Linea({ datos, fallaron, linea, sinNumero, cabeza, figura, abrir }: { datos: Datos; fallaron: number; linea: NonNullable<ReturnType<typeof lineaTecho>>; sinNumero: boolean; cabeza: ReactNode; figura: boolean; abrir: { abierto: boolean; id: string; alternar: () => void } | null }) {
  const { workers, fondo } = datos;
  const w = workers[0];
  const f = fondo[0];
  const desde = linea.principal === "workers" ? (workers.reduce<number | null>((a, x) => (x.desde !== null && (a === null || x.desde < a) ? x.desde : a), null)) : linea.principal === "fondo" && f?.desde ? f.desde / 1000 : null;
  const pintor = useMemo(() => (desde !== null ? pintorDura(desde) : null), [desde]);
  const titulo =
    linea.principal === "workers"
      ? sinNumero
        ? t("techo.workers")
        : cuantos(workers.length)
      : sinNumero
        ? t("techo.deFondo")
        : fondo.length > 1
          ? t("fondo.cuantas", { n: fondo.length })
          : t("techo.enFondo");
  const detalle = linea.principal === "workers" ? (w ? nombreDe(w) : "") : (f?.que ?? "");
  const cerrada = (
    <>
      {linea.principal === "ahora" ? (
        cabeza
      ) : (
        <>
          <Girando className="techo-anillo" size={18} strokeWidth={2.2} activo={linea.principal === "fondo" || workers.some((x) => x.estado === "corre")} />
          <span className="tv-encabezado">
            <span className="tv-accion">{titulo}</span>
            {pintor ? <Reloj className="tv-tiempo" aria-live="off" pintor={pintor} /> : null}
          </span>
          <span className="tv-detalle">{detalle}</span>
        </>
      )}
      <span className="techo-mas">
        {fallaron ? (
          <span data-fallo="">
            <CircleX size={13} strokeWidth={2} aria-hidden="true" />
            {t(fallaron === 1 ? "estadoChat.fallo1" : "estadoChat.falloN", { n: fallaron })}
          </span>
        ) : null}
        {linea.masWorkers ? <span>{masWorkers(linea.masWorkers)}</span> : null}
        {linea.masFondo ? <span>{t("techo.masFondo", { n: linea.masFondo })}</span> : null}
      </span>
    </>
  );
  const dentro = !abrir?.abierto ? cerrada : figura ? cabeza : <span className="tv-accion">{t("techo.region")}</span>;
  return (
    <>
      {abrir ? (
        <button type="button" className="techo-linea" data-linea-pasos="" aria-expanded={abrir.abierto} aria-controls={abrir.abierto ? abrir.id : undefined} onClick={abrir.alternar}>
          {dentro}
          <ChevronDown className="techo-chev" size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      ) : (
        <div className="techo-linea">{dentro}</div>
      )}
      {/* Se anuncia cuando cambia a quién se espera; los pasos del líder y los relojes, no: serían un aviso por segundo. */}
      <span className="oculto" role="status">
        {linea.principal === "ahora" ? "" : [titulo, detalle].filter(Boolean).join(": ")}
      </span>
    </>
  );
}

function Parte({ titulo, nota, accion, children }: { titulo: string; nota?: string | null; accion?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <section className="techo-parte" aria-labelledby={id}>
      <div className="techo-parte-t">
        <h3 id={id}>{titulo}</h3>
        {nota ? <small>{nota}</small> : null}
        {accion}
      </div>
      <ul>{children}</ul>
    </section>
  );
}

function Detalle({ app, l, corridas, datos, tanda, propia, figura, sinDetalle, alParar, alAbrirHilo }: Props & { datos: Datos; tanda: ReturnType<typeof tandaDeWorkers>; propia: Viva | null; figura: boolean; sinDetalle: { desde: number | null } | null }) {
  const sola = unaSola(datos);
  const porId = useMemo(() => new Map(corridas.map((h) => [h.id, h])), [corridas]);
  const nota = [tanda.fallaron ? t(tanda.fallaron === 1 ? "estadoChat.fallo1" : "estadoChat.falloN", { n: tanda.fallaron }) : "", tanda.terminaron ? t(tanda.terminaron === 1 ? "estadoChat.termino1" : "estadoChat.terminoN", { n: tanda.terminaron }) : ""].filter(Boolean).join(", ");
  return (
    <>
      <div className="techo-rollo">
        {datos.ahora && !figura && (propia || sinDetalle) ? (
          <Parte titulo={t("techo.ahora")}>{propia ? <FilaAhora key={propia.desde ?? 0} viva={propia} sola={sola} alParar={alParar} /> : <FilaSinDetalle desde={sinDetalle!.desde} />}</Parte>
        ) : null}
        {datos.workers.length ? (
          <Parte titulo={t("techo.workers")} nota={nota}>
            {datos.workers.map((f) => (
              <FilaWorkerTecho key={f.id} f={f} h={porId.get(f.id) ?? null} sola={sola} alAbrir={alAbrirHilo} />
            ))}
            {datos.cerrados.map((f) => (
              <FilaCerrada key={f.id} f={f} alAbrir={alAbrirHilo} />
            ))}
          </Parte>
        ) : null}
        {datos.fondo.length ? (
          <Parte titulo={t("techo.deFondo")}>
            {datos.fondo.map((x) => (
              <FilaFondo key={x.id} x={x} abierta={sola || EN_CAPTURA} alParar={app && l ? () => fuente.liderFrenarTarea(l.id, x.id) : undefined} />
            ))}
          </Parte>
        ) : null}
      </div>
      {l ? (
        <footer className="techo-pie">
          <button type="button" className="techo-lnk" onClick={() => abrirEstado(l.id)}>
            {t("estadoChat.ver")}
          </button>
        </footer>
      ) : null}
    </>
  );
}

const FICHA = { corriendo: "hz.c.e.corriendo", espera: "hz.c.e.espera", listo: "hz.c.e.listo", error: "hz.c.e.error" } as const;

/** El paso del líder: su detalle de siempre (comando, salida, pasos, razonamiento, tokens) al desplegarlo y, si lanzó varias cosas juntas, cómo va cada una. */
function FilaAhora({ viva, sola, alParar }: { viva: Viva; sola: boolean; alParar: (() => void) | null }) {
  const [abierta, setAbierta] = useState(sola || viva.abierto);
  const pintor = useMemo(() => (viva.desde !== null ? pintorDura(viva.desde) : null), [viva.desde]);
  const vista = vistaDe({ act: viva.act, hace: viva.hace, pasos: viva.pasos, salida: viva.salida, pensando: viva.razon?.pensando, paralelas: viva.paralelas });
  const cuerpo = <Actividad {...viva} abierto parte="cuerpo" />;
  // Plegada dice en qué está (el comando, el archivo); desplegada ya está entero en el cuerpo, y con varias a la vez va una fila por cada una.
  const enQue = abierta || vista.detalle.tipo === "chips" ? "" : detalleLinea({ act: viva.act, hace: viva.hace, vista, salida: viva.salida }).texto;
  const alternar = () => {
    viva.alAbrir(!abierta);
    setAbierta(!abierta);
  };
  return (
    <>
      <li>
        <div className="techo-f">
          <button type="button" className="techo-f-b" data-techo-ahora aria-expanded={abierta} aria-label={t("techo.detalle", { que: vista.verbo })} onClick={alternar}>
            <ChevronRight className="techo-f-c" size={14} strokeWidth={2} aria-hidden="true" />
            <span className="techo-f-n techo-f-v">{vista.verbo}</span>
            {enQue ? <span className="techo-f-q">{enQue}</span> : null}
          </button>
          {pintor ? <Reloj className="techo-t" pintor={pintor} /> : null}
          {alParar ? <Parar parar={async () => alParar()} nombre={t("hoja.pararDe", { nombre: vista.verbo })} texto={t("accion.parar")} clase="techo-parar" claseError="techo-error" /> : null}
        </div>
        {abierta ? <div className="techo-det">{cuerpo}</div> : null}
      </li>
      {!abierta && vista.detalle.tipo === "chips"
        ? vista.detalle.items.map((x, i) => (
            <li key={i} className="techo-f techo-junta">
              <IconoClave clave={x.icono} propios={{}} className="tv-ic" size={14} />
              <span className="techo-f-n">{ocultarSecretos(x.detalle || x.nombre)}</span>
              <span className="techo-t">{t(FICHA[x.estado])}</span>
            </li>
          ))
        : null}
    </>
  );
}

function FilaSinDetalle({ desde }: { desde: number | null }) {
  const pintor = useMemo(() => (desde !== null ? pintorDura(desde) : null), [desde]);
  return (
    <li className="techo-f">
      <span className="techo-f-n">{t("estado.trabajando")}</span>
      {pintor ? <Reloj className="techo-t" pintor={pintor} /> : null}
    </li>
  );
}

const Abrir = ({ f, alAbrir }: { f: FilaWorker; alAbrir?: (id: string) => void }) =>
  alAbrir ? (
    <button type="button" className="techo-lnk" aria-label={t("techo.abrirWorker", { nombre: nombreDe(f) })} onClick={() => alAbrir(f.id)}>
      {t("techo.abrir")}
      <ChevronRight size={13} strokeWidth={2} aria-hidden="true" />
    </button>
  ) : null;

/** Un worker en marcha. Si el líder dejó una espera corriendo, su salida en vivo se despliega acá mismo; Abrir lleva a su conversación entera. */
function FilaWorkerTecho({ f, h, sola, alAbrir }: { f: FilaTecho; h: Hilo | null; sola: boolean; alAbrir?: (id: string) => void }) {
  const [abierta, setAbierta] = useState(sola && !!f.tarea);
  const remoto = useRemoto(h);
  const Icono = ICONO[f.estado];
  const nombre = nombreDe(f);
  const cara = (
    <>
      <Icono className="ech-i" size={15} strokeWidth={2} aria-hidden="true" />
      <span className="techo-f-n">{nombre}</span>
    </>
  );
  return (
    <li>
      <div className="techo-f" data-s={f.estado}>
        {f.tarea ? (
          <button type="button" className="techo-f-b" data-s={f.estado} aria-expanded={abierta} aria-label={t("fondo.ver", { que: nombre })} onClick={() => setAbierta((x) => !x)}>
            <ChevronRight className="techo-f-c" size={14} strokeWidth={2} aria-hidden="true" />
            {cara}
          </button>
        ) : (
          <span className="techo-f-b" data-s={f.estado}>
            {cara}
          </span>
        )}
        <EstadoTexto f={f} />
        {f.conocido ? <Abrir f={f} alAbrir={alAbrir} /> : null}
        {h && (!remoto || remoto.manda) ? <Parar parar={() => fuente.parar(h)} nombre={t("hoja.pararDe", { nombre })} texto={t("accion.parar")} clase="techo-parar" claseError="techo-error" /> : null}
      </div>
      {f.tarea && abierta ? (
        <div className="techo-det">
          <Salida ruta={f.tarea.salida} que={nombre} />
        </div>
      ) : null}
    </li>
  );
}

/** Uno de la misma tanda que ya terminó o falló: su estado y cómo abrirlo. */
function FilaCerrada({ f, alAbrir }: { f: FilaWorker; alAbrir?: (id: string) => void }) {
  const Icono = ICONO[f.estado];
  return (
    <li className="techo-f" data-s={f.estado}>
      <span className="techo-f-b" data-s={f.estado}>
        <Icono className="ech-i" size={15} strokeWidth={2} aria-hidden="true" />
        <span className="techo-f-n">{nombreDe(f)}</span>
      </span>
      <EstadoTexto f={f} />
      <Abrir f={f} alAbrir={alAbrir} />
    </li>
  );
}
