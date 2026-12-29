// Piezas chicas compartidas: el span del reloj y los puntos de estado.
import { useEffect, useLayoutEffect, useRef, type HTMLAttributes } from "react";
import { Info } from "lucide-react";
import type { Estado, Hilo } from "../datos/contrato";
import { pintorEsperaCupo } from "../tiempo";
import { t, type ClaveSola } from "../i18n";
import { suscribir, type Pintor } from "../reloj";
import { cacheSinTtlDe } from "../../electron/cache";
import { arrancando } from "./arbol";
import { latir } from "./latido";

export const cn = (...xs: (string | false | null | undefined)[]) => xs.filter(Boolean).join(" ");

/** Texto que cambia con el tiempo. Lo escribe el reloj compartido, no React: `pintor` tiene que ser estable. */
export function Reloj({ pintor, ...resto }: { pintor: Pintor } & HTMLAttributes<HTMLSpanElement>) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => suscribir(ref.current!, pintor), [pintor]);
  return <span ref={ref} {...resto} />;
}

/** Lo que se va de la fila de un chat cuando no entra, en orden. El tiempo no se pierde: sube al renglón del título. */
const SE_VA = ["esfuerzo", "maquina", "modelo", "tiempo"] as const;

/** Marca en `data-sin` del cuerpo lo que hay que sacar para que nada se pise ni se corte; el CSS lo saca (lista-grupos.css). */
function acomodar(cuerpo: HTMLElement) {
  const titulo = cuerpo.querySelector<HTMLElement>(".cal-r1 > .cal-tit-chat");
  const abajo = cuerpo.querySelector<HTMLElement>(":scope > .cal-r2");
  if (!titulo || !abajo) return;
  cuerpo.removeAttribute("data-sin");
  const sin = new Set<string>();
  const sacar = (que: (typeof SE_VA)[number]) => cuerpo.setAttribute("data-sin", [...sin.add(que)].join(" "));
  for (const que of SE_VA) {
    if (abajo.scrollWidth <= abajo.clientWidth) break;
    sacar(que);
  }
  // Arriba, la máquina no deja el título en dos letras.
  const minimo = 7 * parseFloat(getComputedStyle(document.documentElement).fontSize);
  if (titulo.scrollWidth > titulo.clientWidth && titulo.clientWidth < minimo && cuerpo.querySelector(".cal-r1 > .maq-e")) sacar("maquina");
}

/** La fila de un chat se acomoda sola: al cambiar de ancho o de letra, de estado o de texto (el reloj). Para su `.cal-cuerpo`. */
export function useEnFila() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const cuerpo = ref.current;
    if (!cuerpo || typeof ResizeObserver === "undefined") return;
    const medir = () => acomodar(cuerpo);
    medir();
    const ancho = new ResizeObserver(medir);
    ancho.observe(cuerpo);
    const textos = new MutationObserver(medir);
    textos.observe(cuerpo, { childList: true, characterData: true, subtree: true });
    // Con la fuente puesta los textos miden otra cosa sin que cambie la caja.
    void document.fonts?.ready.then(medir);
    return () => {
      ancho.disconnect();
      textos.disconnect();
    };
  }, []);
  return ref;
}

/** Chip informativo `⚡ ?` para motores cuyo caché no publica TTL en el stream (Codex, Gemini). */
export function CacheSinTtl({ modelo }: { modelo: string | null | undefined }) {
  const info = cacheSinTtlDe(modelo);
  if (!info) return null;
  const tip = t(info.tip);
  return (
    <span
      className="cache"
      {...(info.motor === "codex" ? { "data-codex": "" } : { "data-gemini": "" })}
      data-tip={tip}
      aria-label={tip}
    >
      {t("cache.codexCorto")}
    </span>
  );
}

/** Cómo se ve cada estado activo: la palabra, su color y qué punto lleva. */
export type Tipo = "trab" | "nec" | "falta" | "term" | "trabado" | "fallo" | "frenado" | "cola";

// `texto` es un getter: dice la palabra en el idioma de ahora.
const tipo = (tipo: Tipo, clave: ClaveSola, glifo?: "siguio") => ({
  tipo,
  glifo,
  get texto() {
    return t(clave);
  },
});

export const TIPO: Partial<Record<Estado, { tipo: Tipo; glifo?: "siguio"; readonly texto: string }>> = {
  trabajando: tipo("trab", "estado.trabajando"),
  decision: tipo("nec", "estado.decision"),
  "falta-info": tipo("falta", "estado.faltaInfo"),
  listo: tipo("term", "estado.termino"),
  entregado: tipo("term", "estado.termino"),
  colgado: tipo("trabado", "estado.trabado"),
  murio: tipo("fallo", "estado.fallo"),
};

/** Un worker que frenó `pa --parar` a propósito: lo lista como `murio`, pero no es un fallo (apagado, sin rojo). */
const FRENADO = tipo("frenado", "estado.frenado");

/** Esperando puesto o lugar (`en_cola`): `pa --hilos` lo lista `trabajando`, pero no trabaja todavía. Quieto, sin onda ni frase. */
const COLA = tipo("cola", "estado.enCola");
/** Murió en la cola sin llegar a arrancar: no hay tarea que mostrar ni nada que se haya hecho. */
const NO_ARRANCO = tipo("fallo", "estado.noArranco");

/** Frenó a medias: ya no corre ni terminó. Apagado como lo frenado, con su palabra; si siguió solo (el trabajo va en otra corrida), con su glifo. */
const MEDIAS = tipo("frenado", "estado.medias");
const SIGUIO = tipo("frenado", "estado.siguio", "siguio");
/** Entregó, pero con código de salida ≠ 0 o `is_error` (B149): palabra «No terminó» y glifo de fallo, no «Terminó». */
const NO_TERMINO = tipo("fallo", "estado.noTermino");

/** Frenó por falta de información y nadie le contestó a tiempo: apagado, ya no pide. */
const SIN_RESPUESTA = tipo("frenado", "estado.sinRespuesta");

type ParaTipo = Pick<Hilo, "frenado_en"> & Partial<Pick<Hilo, "fallo" | "falta_vencida" | "a_medias" | "continua">> & Partial<Pick<Hilo, "en_cola" | "sin_arrancar" | "espera_cupo">>;

/** Lo cortó el límite de Claude y sigue solo a esa hora: en espera, con la hora (pasada, espera lugar); nunca «falló». */
const esperaCupo = (vuelve: number) => ({
  tipo: "cola" as const,
  glifo: undefined,
  get texto() {
    return pintorEsperaCupo(vuelve)(Date.now() / 1000).texto;
  },
});

/** El tipo de una fila: el de su estado, salvo `murio` frenado a propósito o sin arrancar, y `trabajando` en cola. */
export const tipoDe = (h: ParaTipo, estado: Estado) =>
  estado === "trabajando" && typeof h.espera_cupo === "number"
    ? esperaCupo(h.espera_cupo)
    : estado === "falta-info" && h.falta_vencida
    ? SIN_RESPUESTA
    : (estado === "entregado" || estado === "listo") && h.a_medias
    ? h.continua ? SIGUIO : MEDIAS
    : estado === "entregado" && h.fallo
    ? NO_TERMINO
    : estado === "murio" ? (h.frenado_en != null ? FRENADO : h.sin_arrancar ? NO_ARRANCO : TIPO[estado]) : estado === "trabajando" && h.en_cola ? COLA : TIPO[estado];

/** La palabra del estado; en cola, con su motivo ("En cola · tope global: 5 workers vivos"). */
export const textoEstado = (h: ParaTipo & Pick<Hilo, "cola_motivo">, estado: Estado): string | undefined => {
  const x = tipoDe(h, estado);
  return x && x.tipo === "cola" && h.cola_motivo && typeof h.espera_cupo !== "number" ? `${x.texto} · ${h.cola_motivo}` : x?.texto;
};

const CIERRES = {
  integrado: "cierre.integrado",
  archivado: "cierre.archivado",
  descartado: "cierre.descartado",
  revertido: "cierre.revertido",
} as const satisfies Partial<Record<Estado, ClaveSola>>;

/** Lo ya cerrado, con la palabra de cómo se cerró (`undefined` si no está cerrado). */
/**
 * La tarea de un hilo; sin tarea, "Arrancando…" si recién lo lanzaron (`arrancando`: `pa` todavía no escribió
 * sus datos) o el texto de "No task". Se resuelve al pintar, en el idioma de ahora, no al leer la lista.
 */
export const tareaDe = (h: Pick<Hilo, "tarea" | "estado" | "rama" | "inicio" | "arrancando" | "en_cola" | "sin_arrancar">) =>
  h.tarea ||
  (arrancando(h, Math.floor(Date.now() / 1000))
    ? t("comun.arrancando")
    : h.sin_arrancar
      ? t("comun.sinArrancar")
      : h.en_cola
        ? t("estado.enCola")
        : t("comun.sinTarea"));

export const cierre = (e: Estado): string | undefined => (e in CIERRES ? t(CIERRES[e as keyof typeof CIERRES]) : undefined);

// Los puntos que ya hicieron su entrada (pop, sacudida): al volver a montarse
// (colapsar, buscar) aparecen quietos. Acotado: pasado el tope se olvidan los más viejos (a lo sumo repiten la entrada).
const entraron = new Set<string>();
const MAX_ENTRARON = 500;
const entro = (id: string) => {
  entraron.add(id);
  if (entraron.size > MAX_ENTRARON) entraron.delete(entraron.values().next().value!);
};

/**
 * El punto de estado de una fila. Trabajando: doble onda y latido. Te
 * necesita: halo que respira. Terminó: pop al aparecer. Trabado: anillo
 * punteado que gira. Falló: sacudida al aparecer. Lo que no termina lo mueve
 * `latido.ts`; pop y sacudida son CSS de una sola vez.
 */
export function Punto({ tipo, clave }: { tipo: Tipo; clave: string }) {
  const sinFin = tipo === "trab" || tipo === "nec" || tipo === "trabado";
  useEffect(() => {
    if (sinFin) latir();
  }, [sinFin]);
  const id = `${clave}:${tipo}`;
  const visto = entraron.has(id);
  useEffect(() => {
    // Recién cuando la entrada terminó: si se desmonta antes, la próxima la repite.
    const t = window.setTimeout(() => entro(id), 1100);
    return () => clearTimeout(t);
  }, [id]);

  switch (tipo) {
    case "trab":
      return (
        <>
          <span className="onda" />
          <span className="onda" data-b="" />
          <span className="pt pt-trab late" />
        </>
      );
    case "nec":
      return (
        <>
          <span className="halo" />
          <span className="pt pt-nec late" data-lento="" />
        </>
      );
    case "falta":
      return <span className="pt pt-falta" />;
    case "term":
      return <span className="pt pt-term" data-visto={visto ? "" : undefined} />;
    case "trabado":
      return <span className="pt pt-trabado gira" />;
    case "fallo":
      return <span className="pt pt-fallo" data-visto={visto ? "" : undefined} />;
    case "frenado":
      return <span className="pt pt-frenado" />;
    case "cola":
      return <span className="pt pt-cola" />;
  }
}

/**
 * El chip de un worker que frenó por falta de información (`falta-info`): ícono y palabra, en ámbar de aviso (no el coral del
 * fallo: el trabajo no se cayó, le falta algo que dar). Es el mismo en la fila de la barra y en la cabecera del worker.
 */
export function ChipFalta({ className }: { className?: string }) {
  return (
    <span className={cn("chip-at", className)} data-at="falta" data-tip={t("fila.chipFaltaTip")}>
      <Info size={11} strokeWidth={2.4} aria-hidden="true" />
      {t("fila.chipFalta")}
    </span>
  );
}
