// Las filas de la barra (rediseño 0.4, maquetas/rediseno-0.4/barra-densa-b.html): una línea por hilo. El worker colgado de su líder, el
// líder con su corona y lo ya cerrado. A la izquierda el glifo del estado (la corona, en el líder), el título, y a la derecha la palabra si
// pide algo, el rayito de caché y el tiempo. Lo que corre se mueve con `latido.ts`, no con una animación CSS infinita.
// Qué dice cada señal y por qué existe: CONVENCIONES.md, en esta carpeta. Lo controla `tests/barra-convenciones.test.ts`.
import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { ArrowUpFromLine, ChevronDown, CircleQuestionMark, Crown, X } from "lucide-react";
import { comoSettle, type Estado, type Hilo, type Lider } from "../datos/contrato";
import { MODO } from "../modo";
import { cuando as cuandoEpoch, pintorCache, pintorDura, pintorEdad } from "../tiempo";
import { cacheAplica, cacheSinTtlDe } from "../../electron/cache";
import { atencionItem, errorCorto, estadoLider, fin, type Atencion, type Como, type Salida } from "./arbol";
import { AYUDA_ESPERA, ICONO_ESTADO, PALABRA_ESTADO, pintorSigue } from "./Espera";
import { ficha } from "./ficha";
import { Glifo, glifoDe } from "./Glifo";
import { latir } from "./latido";
import { tonoRiel } from "./logo-logica";
import { CacheSinTtl, cierre as cierreDe, ChipFalta, Punto, Reloj, tareaDe, textoEstado, tipoDe } from "./piezas";
import { Resalte } from "./Resalte";
import { t as tr } from "../i18n";
import { IcCelular } from "../ui/iconos";
import { useIdioma } from "../i18n/react";
import { useCompactando } from "../hilo/compactando";
import { useSinSalir } from "../hilo/salida-marca";
import { adelanto } from "../hilo/adelanto";
import { FraseFila, TiempoFila } from "../hilo/Hace";
import { PrensaEnLugar } from "../hilo/cerebro/LogoPrensa";
import { empresaDe } from "../hilo/LogoTrabaja";
import { Tierno, useTiernos } from "../hilo/Tierno";
import { motion } from "motion/react";
import { RESORTE } from "../movimiento";
import { EtiquetaMaquina, IconoMaquina, useVariasMaquinas } from "./Maquina";
import { nombreMaquina, useMaquinas } from "../maquinas";
import { MarcaModelo } from "../ui/MarcaModelo";
import { marcaModelo } from "../ui/marca-modelo";
import { useAngosto } from "../angosto";

// El resorte de las filas vive con el resto del movimiento (src/movimiento.ts); acá se reexporta porque la barra y Ramas lo importan de este archivo.
export { RESORTE } from "../movimiento";

/** Cuántas veces renderizó una fila: el guion verifica que un tic del reloj no lo mueve. */
export const renders = { filas: 0 };

/**
 * Un encargo que corre en otra máquina: la fila trae `maquina` y `jefe_maquina` (lo segundo sólo con `TRAMA_WORKERS_REMOTOS=1`).
 * `null` en lo demás, que se ve como siempre. `aviso`: qué le pasa a la conexión (`null`, conectada); `abre`: se puede leer;
 * `manda`: se le puede pedir algo. Lo usan la fila y el detalle del Flow.
 */
export function useRemoto(h: Pick<Hilo, "maquina" | "jefe_maquina"> | null) {
  const m = useMaquinas();
  if (!h?.maquina || !h.jefe_maquina) return null;
  const estado = m.otras.find((o) => o.id === h.maquina)?.estado ?? "sinConexion";
  const nombre = nombreMaquina(m, h.maquina);
  return { id: h.maquina, nombre, estado, abre: estado === "conectada" || estado === "soloLectura", manda: estado === "conectada" };
}

type Props = {
  /** Lo pone AnimatePresence (popLayout) para sacar la fila del flujo al irse. */
  ref?: Ref<HTMLLIElement>;
  h: Hilo;
  /** El estado que se muestra: el de `pa`, o el optimista mientras corre un Cerrar. */
  estado: Estado;
  cursor: boolean;
  activa: boolean;
  /** De un líder y ya terminada: se ve apagada, no compite con lo que trabaja. */
  apagada?: boolean;
  /** Trae algo que el usuario todavía no abrió: el título va en negrita. */
  nuevo: boolean;
  /** Falló o pidió una decisión, pero ya no la pide (relanzado, visto, contestado: `atencion-vigente.ts`): no se resalta. */
  resuelto?: boolean;
  error: string | null;
  /** Su Settle propio (`salidaWorker`): terminó y no cuelga de un líder a la vista. `null`, sin botones. */
  settle: Salida | null;
  alAbrir: (id: string) => void;
  alCerrar: (id: string, como?: Como) => void;
  /** Retomar (B22): lo que murió con commits; un líder nuevo se hace cargo. */
  alRetomar?: (id: string) => void;
  /** Lista virtualizada: entra sin animar (aparece por el scroll, no porque sea nueva). */
  quieta?: boolean;
};

export const Fila = memo(function Fila({ ref, h, estado, apagada, cursor, activa, nuevo, resuelto, error, settle, alAbrir, alCerrar, alRetomar, quieta }: Props) {
  renders.filas++;
  useIdioma();
  const t = tipoDe(h, estado);
  const remoto = useRemoto(h);
  const varias = useVariasMaquinas();
  // En la computadora, un worker adentro de su chat es el renglón de «Calientes»: estado, nombre, ícono del modelo y tiempo.
  const renglon = !useAngosto() && !!h.jefe_id;
  const marcaM = renglon ? marcaModelo(h.modelo, h.effort) : null;
  const corre = estado === "trabajando" && !h.en_cola && typeof h.espera_cupo !== "number";
  // Sin noticias de su máquina se muestra lo guardado, sin animarlo como si corriera.
  const enVivo = corre && (remoto?.abre ?? true);
  // Compactando su contexto (la marca del hook): las hojas en vez del glifo, y desde cuándo.
  const compacta = useCompactando(corre ? h.id : null);
  const duraCompacta = useMemo(() => (compacta !== null ? pintorDura(compacta) : null), [compacta]);
  // Lo que corre dice cuánto lleva ("38 s", "1 h 05 m"); lo demás, hace cuánto terminó ("3 h", "ayer", "27 oct").
  // Corriendo, con la palabra: «corre 4 m» (sin ella, «4 m» se confundía con lo que terminó); cuándo empezó, en el tooltip.
  // En el renglón de un worker (`renglon`) va el tiempo solo, como en «Calientes»: que corre lo dice el punto que se mueve.
  const cuando = useMemo(() => (corre ? pintorDura(h.inicio, renglon ? undefined : () => tr("tiempo.correPre")) : pintorEdad(fin(h))), [h, corre, renglon]);
  const tierno = useTiernos();
  const cache = useMemo(
    () =>
      h.cache_vence === null || !cacheAplica(h.modelo)
        ? null
        : pintorCache(`${h.id}:${h.cache_vence}`, h.cache_vence, h.cache_ttl_s, h.cache_frio !== null),
    [h],
  );
  // Falló o pide una decisión: la fila resalta (tinte, borde, glifo en círculo y la palabra en una píldora).
  const at = resuelto ? null : atencionItem({ h, estado });
  // La palabra que acompaña al tiempo, sólo si dice algo que el glifo solo no alcanza: en cola, trabado, frenado, cerrado.
  const palabra = at || !t ? (t ? null : cierreDe(estado)) : t.tipo === "cola" || t.tipo === "trabado" || t.tipo === "frenado" || t.tipo === "fallo" ? (t.tipo === "cola" ? t.texto : textoEstado(h, estado)) : null;
  // Lo que esperó su turno o pide una decisión no dice tiempo: importa que espera, no desde cuándo.
  const sinTiempo = at === "decision" || t?.tipo === "cola" || t?.tipo === "falta";
  const titulo = h.titulo || tareaDe(h);
  // Lo que ya no entra en una línea, en el tooltip: el título entero, el estado con sus commits, y dónde y con qué corrió.
  const estadoTip = [t ? textoEstado(h, estado) : cierreDe(estado), h.commits > 0 ? tr(h.commits === 1 ? "comun.commit" : "comun.commits", { n: h.commits }) : null].filter(Boolean).join(" · ");

  const modeloDicho = marcaM ? [marcaM.nombre, marcaM.esfuerzo].filter(Boolean).join(" · ") : null;
  const motivo = t?.tipo === "cola" ? h.cola_motivo : null;
  const ayuda = [titulo, h.tarea !== titulo ? h.tarea : null, [estadoTip, renglon ? motivo : null].filter(Boolean).join(" · "), modeloDicho, ficha(h, remoto?.nombre ?? MODO.maquina)].filter(Boolean).join("\n");

  return (
    <motion.li
      ref={ref}
      layout="position"
      initial={quieta ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={RESORTE}
      data-fila={h.id}
      data-apagada={apagada ? "" : undefined}
      className="w"
      // Lo cerrado va fuera de su proyecto: lo dice con el color del proyecto (y el nombre, en el tooltip).
      style={t ? undefined : ({ "--h": tonoRiel(h.proyecto) } as CSSProperties)}
    >
      {enVivo && !at ? <HiloVivo /> : null}
      <button
        type="button"
        className="fila wbtn"
        // El puntero sobre la fila (o el dedo en ella) ya deja leído al worker.
        {...adelanto(h.id)}
        data-cursor={cursor ? "" : undefined}
        data-activa={activa ? "" : undefined}
        data-atencion={at ?? undefined}
        data-renglon={renglon ? "" : undefined}
        data-tipo={renglon ? t?.tipo : undefined}
        // El renglón escribe poco: el globo es de la fila entera, así también sale al llegar con el teclado.
        data-tip={renglon ? ayuda : undefined}
        aria-current={activa ? "true" : undefined}
        onClick={() => alAbrir(h.id)}
      >
        <PrensaEnLugar
          compactando={!!duraCompacta && !at}
          empresa={empresaDe(h.modelo)}
          className="pt-prensa"
          sino={
            at ? (
              <Llamado at={at} />
            ) : t?.tipo === "trab" || t?.tipo === "trabado" ? (
              <span className="g-punto" role="img" aria-label={t.texto}>
                <Punto tipo={t.tipo} clave={h.id} />
              </span>
            ) : (
              <Glifo g={t?.glifo ?? glifoDe(t?.tipo)} palabra={t?.tipo === "term" ? t.texto : undefined} />
            )
          }
        />
        <span className="l1">
          <span className="t" data-nuevo={nuevo ? "" : undefined}>
            <Resalte texto={titulo} />
          </span>
          {enVivo && !at && !duraCompacta && tierno ? <Tierno semilla={h.id} limpia className="tierno-fila" /> : null}
        </span>
        {/* Con qué modelo, dónde corre y lo demás: en el tooltip (`ficha`). */}
        <span className="l2" data-tip={renglon ? undefined : ayuda}>
          {/* La máquina va acá y no con el título: con la frase tierna, `.l1` baja lo que sigue a una línea recortada. */}
          {remoto ? <IconoMaquina maquina={remoto.id} /> : null}
          {/* Sin poder mandarle nada, el lugar del modelo (queda en el tooltip) es del aviso: el título no se aplasta. */}
          {/* Un chat sin líder es de una línea: con más de una máquina, ese mismo lugar dice dónde corre (el modelo queda en el tooltip). */}
          {remoto && !remoto.manda ? null : varias && !remoto && !h.jefe_id ? <EtiquetaMaquina maquina={h.maquina} /> : renglon ? null : <ChipMod modelo={h.modelo} effort={h.effort} />}
          {cache && t && !corre && !at ? <Reloj pintor={cache} className="cache" /> : null}
          {at ? (
            <span className="chip-at" data-at={at} data-tip={at === "fallo" ? textoEstado(h, estado) : tr("fila.chipDecision")}>
              {renglon ? (t?.texto ?? tr(at === "fallo" ? "fila.chipFallo" : "barra.chipDecidir")) : tr(at === "fallo" ? "fila.chipFallo" : "barra.chipDecidir")}
            </span>
          ) : null}
          {t?.tipo === "falta" && !at ? <ChipFalta /> : null}
          {error ? (
            <span className="pal error" data-tip={error}>
              {textoError(error)}
            </span>
          ) : remoto && !remoto.manda ? (
            <span className="pal" data-maquina-estado={remoto.estado} data-tip={remoto.estado === "soloLectura" ? tr("maquina.soloLecturaTip", { maquina: remoto.nombre }) : undefined}>
              {/* Cuál es la máquina lo dice su ícono, al lado. */}
              {tr(remoto.estado === "sinConexion" ? "maquina.estadoCaida" : remoto.estado === "soloLectura" ? "maquina.estadoLectura" : "maquina.estadoConectando")}
            </span>
          ) : duraCompacta ? (
            <span className="pal" data-compactando>
              {tr("barra.compactando")}
            </span>
          ) : palabra ? (
            <span className="pal" data-tip={t?.tipo === "cola" ? h.cola_motivo ?? undefined : undefined}>
              {palabra}
            </span>
          ) : null}
          {/* Último antes del tiempo, como en «Calientes». Sin poder mandarle nada, su lugar es del aviso. */}
          {marcaM && (remoto?.manda ?? true) ? (
            <span className="chip-mod">
              <MarcaModelo modelo={h.modelo} effort={h.effort} parte="logo" />
              <span className="sr-only">{[modeloDicho, motivo].filter(Boolean).join(" · ")}</span>
            </span>
          ) : null}
          {sinTiempo ? (renglon ? <span className="cuando" /> : null) : <Reloj pintor={duraCompacta ?? cuando} className="cuando" data-tip={!renglon && corre && !duraCompacta ? tr("fila.correTip", { cuando: cuandoEpoch(h.inicio) }) : undefined} />}
        </span>
      </button>
      {settle && (remoto?.manda ?? true) ? (
        <Acciones>
          <AccionesWorker id={h.id} salida={settle} como={comoSettle(h)} alCerrar={alCerrar} alRetomar={alRetomar} className="mini" />
        </Acciones>
      ) : null}
    </motion.li>
  );
});

/**
 * El tramo del hilo del proyecto al lado de un worker que corre: se enciende en el color del proyecto y una lanzadera lo recorre (el
 * telar del nombre). Decora: lo que dice que corre es el glifo y, sin movimiento (`prefers-reduced-motion`), el tramo encendido quieto.
 */
function HiloVivo() {
  useEffect(latir, []);
  return (
    <span className="hilo-vivo" aria-hidden="true">
      <i className="lanzadera" />
    </span>
  );
}

/**
 * La marca del modelo en gris, sin caja (logo, nombre, barritas y palabra; en la barra angosta la palabra queda en el tooltip). El título
 * se corta antes que ella. Sin modelo no hay nada (no se inventa).
 */
function ChipMod({ modelo, effort }: { modelo: string | null | undefined; effort: string | null | undefined }) {
  if (!modelo?.trim()) return null;
  return (
    <span className="chip-mod" data-chip-mod>
      <MarcaModelo modelo={modelo} effort={effort} tam="compacto" />
    </span>
  );
}

/** El glifo de lo que pide atención, con un halo que respira: lo que está esperando es lo único que llama desde lejos. */
function Llamado({ at }: { at: Atencion }) {
  useEffect(latir, []);
  return (
    <span className="llamado" data-at={at}>
      <span className="halo" />
      <Glifo g={at === "fallo" ? "falla" : "pide"} />
    </span>
  );
}

/**
 * "N terminados" debajo de un líder (o "N terminadas", lo lanzado sin líder): sólo la palabra y la flecha. Sin palomita: al lado de la corona
 * se leía como que el líder terminó algo, y él no terminó nada. La palomita dice "terminó" únicamente en la fila del worker que terminó.
 */
export function PliegueTerminados({ n, lider, plegada, alPlegar }: { n: number; lider: boolean; plegada: boolean; alPlegar: () => void }) {
  const cuantos = lider ? (n === 1 ? "barra.terminado1" : "barra.terminadosN") : n === 1 ? "barra.terminada1" : "barra.terminadaN";
  const ocultar = lider ? "barra.ocultarTerminados" : "barra.ocultarTerminadas";
  return (
    <li className="w pliegue" data-abierto={plegada ? undefined : ""}>
      <button type="button" className="mini-pliegue" aria-expanded={!plegada} onClick={alPlegar}>
        {plegada ? tr(cuantos, { n }) : tr(ocultar)}
        <ChevronDown className="chevron" size={11} strokeWidth={2} />
      </button>
    </li>
  );
}

/** El ícono de estado en un recuadro de color: coral con una X (falló) o ámbar con un ? (pide una decisión). Va con su palabra al lado. */
export function IconoAtencion({ at, className }: { at: Atencion; className?: string }) {
  const I = at === "fallo" ? X : CircleQuestionMark;
  return (
    <span className={className ? `ico-at ${className}` : "ico-at"} data-at={at} aria-hidden="true">
      <I size={11} strokeWidth={3} />
    </span>
  );
}

/** El error en la fila: corto y entero (sin cortar a mitad de palabra); lo que dijo `pa`, en el tooltip. */
const textoError = errorCorto;

/**
 * Los botones que salen con el hover de una fila. Le avisan a la fila cuánto miden (`--acc-w`, en el padre) para que su texto
 * se corte antes de llegar a ellos en vez de quedar tapado a medias (index.css, `.acc`).
 */
export function Acciones({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    const fila = el?.parentElement;
    if (!el || !fila || typeof ResizeObserver === "undefined") return;
    const medir = () => fila.style.setProperty("--acc-w", `${el.offsetWidth}px`);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <span ref={ref} className="acc">
      {children}
    </span>
  );
}

type PropsAcciones = {
  id: string;
  salida: Salida;
  /** Qué hace el botón de cerrar (`comoSettle`), que es lo que dice: Integrar (sube su rama a main) o Archivar (lo saca de la lista). */
  como: "integrar" | "archivar";
  alCerrar: (id: string, como?: Como) => void;
  /** Con commits y sin nadie: Retomar va primero (B22); Integrar y Quitar quedan detrás. */
  alRetomar?: (id: string) => void;
  className: string;
};

/**
 * Los botones del cierre propio de un worker (fila y vista): Integrar o Archivar, según
 * lo que le toca (`comoSettle`); o, si murió,
 * Quitar (sin commits no hay nada que perder) o Integrar + Quitar, que confirma con
 * un segundo clic porque borra la rama con sus commits. Con commits, adelante va
 * Retomar (B22): un líder nuevo mira la rama y decide si seguirla.
 */
export function AccionesWorker({ id, salida, como, alCerrar, alRetomar, className }: PropsAcciones) {
  const [seguro, setSeguro] = useState(false);
  if (salida === "settle")
    return (
      <button
        type="button"
        className={className}
        data-cerrar={como}
        data-tip={tr(como === "integrar" ? "accion.integrarTip" : "accion.archivarTip")}
        onClick={() => alCerrar(id)}
      >
        {tr(como === "integrar" ? "accion.integrar" : "accion.archivar")}
      </button>
    );
  const confirma = salida === "elegir";
  return (
    <>
      {confirma && alRetomar ? (
        <button type="button" className={className} data-retomar data-primario onClick={() => alRetomar(id)}>
          {tr("accion.retomar")}
        </button>
      ) : null}
      {confirma ? (
        <button type="button" className={className} data-integrar onClick={() => alCerrar(id, "integrar")}>
          {tr("accion.integrar")}
        </button>
      ) : null}
      <button
        type="button"
        className={className}
        data-quitar
        aria-pressed={seguro || undefined}
        onBlur={() => setSeguro(false)}
        onKeyDown={(e) => e.key === "Escape" && seguro && (e.stopPropagation(), setSeguro(false))}
        onClick={() => (confirma && !seguro ? setSeguro(true) : alCerrar(id, "quitar"))}
      >
        {tr(seguro ? "accion.quitarSeguro" : "accion.quitar")}
      </button>
    </>
  );
}

/**
 * El líder: una sesión de Claude Code con la que habla el usuario, arriba de sus workers, en una línea. Lo marca la corona: dorada y con un
 * fulgor que respira si responde, dorada sin fulgor si sólo corren sus workers, gris si está quieto. Si te espera, en un círculo ámbar con su
 * palabra al lado. Uno sin proceso (`caido`) sigue acá con sus workers: corona roja y "Murió" si lo mataron, apagada y "Cerrado" si cerró; se
 * retoma desde su vista.
 */
type PropsLider = {
  l: Lider;
  activa: boolean;
  /** Quieto (`settleLider`): cuántas ramas con commits quedan sin integrar; `null`, sin Settle. */
  settle: number | null;
  /** El glifo en círculo y su palabra: el líder mismo espera tu respuesta o, plegados, un worker suyo falló o pide una decisión. */
  atencion?: Atencion | null;
  /** Cuántos workers suyos están vivos: el glifo dice que corre aunque él esté quieto. */
  vivos: number;
  alAbrir: (id: string) => void;
  alCerrar: (id: string) => void;
  alSettle: (id: string) => void;
  /** En «Compartir en un chat» la fila sólo se toca: sin Cerrar ni Settle. */
  sinAcciones?: boolean;
};

/**
 * "Cerrar líder" (sólo los de la app: a uno de terminal no se lo toca), o "Quitar" a uno sin proceso. Siempre
 * pide confirmación en el mismo botón, como Borrar del menú: el primer clic pregunta, otro clic confirma
 * (Esc o irse del botón, no). Si está respondiendo, la pregunta dice que lo corta.
 */
export function CerrarLider({
  l,
  alCerrar,
  className,
  quitar = false,
  icono,
}: {
  l: Lider;
  alCerrar: (id: string, motivo: string) => void;
  className: string;
  quitar?: boolean;
  /** Sólo en la cabecera del chat: con el chat angosto queda este ícono en lugar de la palabra (cabecera-composer.css). */
  icono?: ReactNode;
}) {
  const [seguro, setSeguro] = useState(false);
  const texto = seguro ? tr(l.ocupado ? "lider.cortarCerrar" : "lider.cerrarSeguro") : tr(quitar ? "accion.quitar" : "lider.cerrar");
  return (
    <button
      type="button"
      className={className}
      data-cerrar-lider
      data-quitar-lider={quitar ? "" : undefined}
      data-tip={icono ? tr("lider.cerrar") : undefined}
      aria-pressed={seguro || undefined}
      onBlur={() => setSeguro(false)}
      onKeyDown={(e) => e.key === "Escape" && seguro && (e.stopPropagation(), setSeguro(false))}
      onClick={() => (seguro ? alCerrar(l.id, quitar ? "quitar" : "cerrar") : setSeguro(true))}
    >
      {icono}
      {icono ? <span className="btn2-t">{texto}</span> : texto}
    </button>
  );
}

/**
 * Archivar un líder quieto (el "Settle" de antes): oculta su conversación y archiva sus workers
 * terminados. A uno de la app además lo cierra, y si quedan ramas sin integrar, el primer clic pregunta en línea
 * (otro clic confirma; Esc o irse del botón, no); un líder de terminal sin ramas se archiva con un clic.
 */
type PropsSettle = {
  l: Lider;
  ramas: number;
  alSettle: (id: string) => void;
  className: string;
  /** Para la captura: nace con la confirmación armada. */
  armado?: boolean;
  /** Como en `CerrarLider`. */
  icono?: ReactNode;
};

export function SettleLider({ l, ramas, alSettle, className, armado = false, icono }: PropsSettle) {
  const pregunta = ramas > 0 || l.origen === "app";
  const [seguro, setSeguro] = useState(armado && pregunta);
  return (
    <>
      <button
        type="button"
        className={className}
        data-settle-lider
        data-tip={tr("lider.settleTip")}
        aria-pressed={seguro || undefined}
        onBlur={() => setSeguro(false)}
        onKeyDown={(e) => e.key === "Escape" && seguro && (e.stopPropagation(), setSeguro(false))}
        onClick={() => (pregunta && !seguro ? setSeguro(true) : alSettle(l.id))}
      >
        {icono}
        {icono ? <span className="btn2-t">{tr("accion.archivar")}</span> : tr("accion.archivar")}
      </button>
      {seguro ? (
        <span className="settle-conf" role="alert">
          {ramas === 0 ? tr("lider.archivarSeguro") : tr(ramas === 1 ? "lider.settleRamas1" : "lider.settleRamasN", { n: ramas })}
        </span>
      ) : null}
    </>
  );
}

/** "N subagentes": corren y la sesión está activa. */
export function ChipSubagentes({ n, clave, corto }: { n: number; clave: string; /** En la fila de la barra: "2 sub." (la frase, en el tooltip). */ corto?: boolean }) {
  useIdioma();
  const texto = tr(n === 1 ? "sub.chip1" : "sub.chip", { n });
  return (
    <span className="subs-chip" data-subs-chip data-tip={corto ? `${texto}: ${tr("sub.chipTip")}` : tr("sub.chipTip")} aria-label={corto ? texto : undefined}>
      <span className="res-pt">
        <Punto tipo="trab" clave={`sub:${clave}`} />
      </span>
      {corto ? tr("sub.chipCorto", { n }) : texto}
    </span>
  );
}

/** La corona del líder. `estado` lo dice el CSS con su color; la palabra (si pide algo, murió o cerró) va en la fila: nunca sólo el color. */
function Corona({ estado, at }: { estado: "responde" | "dirige" | "quieto" | "murio" | "cerrado"; at: Atencion | null }) {
  const fulgor = estado === "responde" && !at;
  useEffect(() => {
    if (fulgor || at) latir();
  }, [fulgor, at]);
  return (
    <span className="corona" data-estado={estado} data-at={at ?? undefined} aria-hidden="true">
      {fulgor ? <span className="fulgor" /> : null}
      {at ? <span className="halo" /> : null}
      <Crown size={13} strokeWidth={2} />
    </span>
  );
}

export const FilaLider = memo(function FilaLider({
  l,
  activa,
  settle,
  atencion = null,
  vivos,
  alAbrir,
  alCerrar,
  alSettle,
  sinAcciones,
}: PropsLider) {
  useIdioma();
  const cuando = useMemo(() => pintorEdad(l.actividad), [l.actividad]);
  // Sin proceso (`caido`): en vez del modelo, que murió o que está cerrado.
  const marca = l.caido ? tr(l.caido === "murio" ? "estado.fallo" : "lider.cerrado") : null;
  // Con subagentes corriendo la sesión trabaja: el numerito de caché no cuenta (se muestra el chip).
  const cache = useMemo(
    () => (l.cache_vence === null || l.subagentes || !cacheAplica(l.modelo) ? null : pintorCache(`lider:${l.id}:${l.cache_vence}`, l.cache_vence, l.cache_ttl_s, false)),
    [l],
  );
  // Codex (ChatGPT) y Gemini (agy) no informan vencimiento del caché: muestran `⚡ ?` informativo sin marcar frío por reloj.
  const cacheSinTtl = !cache && !l.caido && !l.subagentes && l.actividad > 0 && cacheSinTtlDe(l.modelo) !== null;
  const sinSalir = useSinSalir(`lider:${l.id}`);
  // Uno de terminal no cuenta qué hace: que compacta lo dice la marca del hook (uno de la app, su stream).
  const compacta = useCompactando(l.caido ? null : l.id);
  const duraCompacta = useMemo(() => (compacta !== null ? pintorDura(compacta) : null), [compacta]);
  const corre = !l.caido && (l.ocupado || vivos > 0 || (l.subagentes ?? 0) > 0);
  const estado = l.caido === "murio" ? "murio" : l.caido ? "cerrado" : l.ocupado || (l.subagentes ?? 0) > 0 ? "responde" : vivos > 0 ? "dirige" : "quieto";
  // Lo que hay que decir de él: necesita una respuesta, se cortó, terminó o sigue solo. Lo que corre lo dice la corona.
  const dice = estadoLider(l, vivos);
  const espera = dice === "corre" ? null : dice;
  const Icono = espera ? ICONO_ESTADO[espera] : null;
  const pintor = useMemo(() => (espera === "sigue" ? pintorSigue(l.sigueSolo?.cuando) : null), [espera, l.sigueSolo?.cuando]);

  return (
    <div className="lw">
      <button
        type="button"
        className="fila lider"
        data-activa={activa ? "" : undefined}
        data-cursor={MODO.captura === "lider-hover" ? "" : undefined}
        aria-current={activa ? "true" : undefined}
        data-lider={l.id}
        data-caido={l.caido}
        data-calmo={!corre && !atencion ? "" : undefined}
        data-espera-tu={espera === "espera" ? "" : undefined}
        data-atencion={atencion ?? undefined}
        onClick={() => alAbrir(l.id)}
      >
        <PrensaEnLugar compactando={compacta !== null && !atencion} sid={l.id} empresa={empresaDe(l.modelo)} className="pt-prensa" sino={<Corona estado={estado} at={atencion} />} />
        <span className="txt">
          <span className="t">
            <span className="nom">
              <Resalte texto={l.nombre || tr("lider.sesionJefe")} />
            </span>
            {l.remota ? (
              <span className="celular" role="img" aria-label={tr("lider.celular")} data-tip={tr("lider.celular")}>
                <IcCelular size={12} strokeWidth={1.8} aria-hidden />
              </span>
            ) : null}
          </span>
          {espera || duraCompacta ? null : <FraseFila sid={l.id} />}
          <EtiquetaMaquina maquina={l.maquina} />
        </span>
        {l.caido ? null : <ChipMod modelo={l.modelo} effort={l.effort} />}
        {cache ? (
          <Reloj pintor={cache} className="cache" />
        ) : cacheSinTtl ? (
          <CacheSinTtl modelo={l.modelo} />
        ) : null}
        {l.subagentes ? <ChipSubagentes n={l.subagentes} clave={l.id} corto /> : null}
        {sinSalir ? (
          <span className="pal" data-sin-salir="">
            <ArrowUpFromLine size={12} strokeWidth={2.2} aria-hidden="true" />
            {tr("salida.marca")}
          </span>
        ) : null}
        {Icono && (espera === "espera" || espera === "corto") ? (
          <span className="chip-at" data-at={espera === "espera" ? "decision" : "fallo"} data-tip={tr(AYUDA_ESPERA[espera === "corto" ? "corto" : (l.espera?.motivo ?? "pide")])}>
            <Icono size={12} strokeWidth={2.4} aria-hidden="true" />
            {tr(PALABRA_ESTADO[espera])}
          </span>
        ) : atencion === "fallo" ? (
          <span className="chip-at" data-at="fallo">
            {tr("fila.chipFallo")}
          </span>
        ) : atencion ? (
          <span className="chip-at" data-at="decision">
            {tr("barra.chipDecidir")}
          </span>
        ) : compacta !== null ? (
          <span className="pal">{tr("barra.compactando")}</span>
        ) : Icono && espera ? (
          <span className="pal" data-estado={espera} data-tip={tr(espera === "sigue" ? "calientes.sigueTip" : "espera.listo")}>
            <Icono size={12} strokeWidth={2} aria-hidden="true" />
            {pintor ? <Reloj pintor={pintor} /> : tr("calientes.listo")}
          </span>
        ) : marca ? (
          <span className="pal" data-caido={l.caido}>
            {marca}
          </span>
        ) : null}
        {/* El modelo, en el tooltip del tiempo: ya no hay segunda línea. Con una palabra de estado, mandan ella y el rayito: el tiempo no entra al lado. */}
        {espera ? null : duraCompacta ? <Reloj pintor={duraCompacta} className="cuando" /> : <TiempoFila sid={l.id} quieto={<Reloj pintor={cuando} className="cuando" data-tip={l.titulo || undefined} />} />}
      </button>
      {/* Quieto, Settle (a uno de la app también lo cierra); respondiendo, Cerrar líder (sólo los de la app). */}
      {sinAcciones ? null : settle !== null ? (
        <Acciones>
          <SettleLider l={l} ramas={settle} alSettle={alSettle} className="mini" />
        </Acciones>
      ) : l.origen === "app" ? (
        <Acciones>
          <CerrarLider l={l} alCerrar={alCerrar} className="mini" />
        </Acciones>
      ) : null}
    </div>
  );
});
