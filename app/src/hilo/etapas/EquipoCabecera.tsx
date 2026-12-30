// Los ayudantes en la cabecera del chat (la computadora): el logo de cada uno con el dibujo de su etapa abajo a la derecha, todos en
// un solo botón que abre y cierra el mapa de Flujo, y a la izquierda un renglón que aparece sólo cuando hace falta (el señalado, el
// que pide algo, el que terminó, el que llegó), en el lugar libre entre el título y los logos. No cambia el alto de la cabecera.
// Cuándo está: useFranja.ts. Lo que decide qué se muestra: etapas-logica.ts.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import type { Hilo } from "../../datos/contrato";
import { t } from "../../i18n";
import { useIdioma } from "../../i18n/react";
import { decir, ocultarSecretos } from "../actividad-logica";
import { claveAyudante, MARGEN_VUELO_MS } from "../equipo-logica";
import { escenaDeWorker } from "../trabajando";
import { aLaVista, enMarcha, MAX_CABECERA, NOMBRA_NUEVO_MS, QUEDA_LISTO_MS, queDecir, urge } from "./etapas-logica";
import { useLugares, type Ubicado } from "./etapas-vivo";
import { Ficha, nombreDe, porLugar, quieto, rotuloEquipo, useNueva, useViajes } from "./Franja";
import { ICONO_LUGAR } from "./iconos";
import "./cabecera-equipo.css";

/** Lo que tarda en irse el que terminó (ms): el mismo tiempo de la transición de cabecera-equipo.css. */
const SALIDA_MS = 220;
/** El ancho de un logo en la cabecera, en rem: el de cabecera-equipo.css. */
const HUECO_REM = 2.125;

const VERBO = {
  pensando: "trabaja.pensando",
  leyendo: "trabaja.leyendo",
  escribiendo: "trabaja.escribiendo",
  corriendo: "trabaja.corriendo",
  buscando: "trabaja.buscando",
  mirando: "trabaja.mirando",
  delegando: "trabaja.delegando",
  sigue: "trabaja.sigue",
  esperando: "trabaja.esperando",
  termino: "trabaja.listoTodo",
} as const;

/** Qué está haciendo: la frase de su último paso si trabaja; si no, la palabra de su etapa. */
function queHace(h: Hilo, u: Ubicado): string {
  if (h.estado === "trabajando" && !h.en_cola && u.paso) {
    const e = escenaDeWorker(u.paso);
    return ocultarSecretos(e.dicho ? decir(e.dicho) : [t(VERBO[e.estado]), e.que].filter(Boolean).join(" "));
  }
  return t(`etapas.${u.lugar}`);
}

/**
 * Los que terminaron mientras otros siguen se quedan un rato con su tilde y se van. Con todos terminados no se va nadie más: se van
 * juntos cuando se va todo. El que ya había terminado al entrar al chat no está.
 */
function useIdos(hilos: readonly Hilo[], lugares: ReadonlyMap<string, Ubicado>) {
  const siguen = hilos.some((h) => enMarcha(h, Math.floor(Date.now() / 1000)));
  const listos = hilos.filter((h) => lugares.get(h.id)?.lugar === "listo").map((h) => claveAyudante(h.id));
  const [idos, setIdos] = useState<ReadonlySet<string>>(() => new Set(siguen ? listos : []));
  const [saliendo, setSaliendo] = useState<ReadonlySet<string>>(() => new Set());
  const [termino, setTermino] = useState<string | null>(null);
  const antes = useRef(new Set(listos));
  const relojes = useRef(new Map<string, number[]>());
  const clave = listos.join(" ");

  useEffect(() => {
    const ahora = new Set(clave ? clave.split(" ") : []);
    const nuevo = [...ahora].filter((id) => !antes.current.has(id)).at(-1);
    antes.current = ahora;
    if (nuevo) setTermino(nuevo);
    // El que volvió a estar en marcha (lo revisan de nuevo) vuelve a la vista.
    setIdos((s) => ([...s].every((id) => ahora.has(id)) ? s : new Set([...s].filter((id) => ahora.has(id)))));
  }, [clave]);

  useEffect(() => {
    if (!termino) return;
    // Se va un poco antes que su logo, para que el renglón no quede encima mientras los demás se corren.
    const r = window.setTimeout(() => setTermino(null), QUEDA_LISTO_MS - SALIDA_MS);
    return () => window.clearTimeout(r);
  }, [termino]);

  useEffect(() => {
    const ahora = new Set(siguen && clave ? clave.split(" ") : []);
    for (const [id, r] of relojes.current) {
      if (ahora.has(id)) continue;
      r.forEach(clearTimeout);
      relojes.current.delete(id);
      setSaliendo((s) => new Set([...s].filter((x) => x !== id)));
    }
    for (const id of ahora) {
      if (relojes.current.has(id) || idos.has(id)) continue;
      relojes.current.set(id, [
        window.setTimeout(() => setSaliendo((s) => new Set(s).add(id)), QUEDA_LISTO_MS - SALIDA_MS),
        window.setTimeout(() => {
          relojes.current.delete(id);
          setIdos((s) => new Set(s).add(id));
          setSaliendo((s) => new Set([...s].filter((x) => x !== id)));
        }, QUEDA_LISTO_MS),
      ]);
    }
  }, [clave, siguen, idos]);

  useEffect(() => {
    const todos = relojes.current;
    return () => {
      for (const r of todos.values()) r.forEach(clearTimeout);
      todos.clear();
    };
  }, []);

  return { idos, saliendo, termino };
}

/** El que acaba de arrancar, con el chat abierto: se lo nombra un momento. */
function useLlego(hilos: readonly Hilo[], abiertoMs: number): string | null {
  const conocidos = useRef(new Set<string>());
  const [llego, setLlego] = useState<string | null>(null);
  const clave = hilos.map((h) => claveAyudante(h.id)).join(" ");
  useEffect(() => {
    let ultimo: string | null = null;
    for (const h of hilos) {
      const id = claveAyudante(h.id);
      if (conocidos.current.has(id)) continue;
      conocidos.current.add(id);
      if (h.inicio && h.inicio * 1000 >= abiertoMs - MARGEN_VUELO_MS) ultimo = id;
    }
    if (ultimo) setLlego(ultimo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave]);
  useEffect(() => {
    if (!llego) return;
    const r = window.setTimeout(() => setLlego(null), NOMBRA_NUEVO_MS);
    return () => window.clearTimeout(r);
  }, [llego]);
  return llego;
}

type Renglon = { clave: string; nombre: string; que: string | null; tono: "pregunta" | "fallo" | null };

/** El renglón se funde: el que se va baja la opacidad mientras entra el nuevo. */
function Dice({ r }: { r: Renglon | null }) {
  const [dos, setDos] = useState<{ ahora: Renglon | null; antes: Renglon | null }>({ ahora: r, antes: null });
  if (r?.clave !== dos.ahora?.clave) setDos({ ahora: r, antes: dos.ahora });
  else if (r && (r.nombre !== dos.ahora!.nombre || r.que !== dos.ahora!.que || r.tono !== dos.ahora!.tono)) setDos({ ahora: r, antes: dos.antes });
  const linea = (x: Renglon, sale: boolean) => (
    <span key={x.clave} className="eqc-linea" data-sale={sale ? "" : undefined} data-tono={x.tono ?? undefined}>
      <b>{x.nombre}</b>
      {x.que ? (
        <>
          <i>·</i>
          <span>{x.que}</span>
        </>
      ) : null}
    </span>
  );
  return (
    // Se corre junto con los logos cuando se suma o se va uno (useViajes), así no los pisa en el camino.
    <span className="eqc-dice" data-ay="renglon" data-borde="" aria-hidden="true">
      {dos.antes && dos.antes.clave !== dos.ahora?.clave ? linea(dos.antes, true) : null}
      {dos.ahora ? linea(dos.ahora, false) : null}
    </span>
  );
}

type Props = {
  hilos: readonly Hilo[];
  abiertoMs: number;
  /** Tocarlos abre o cierra el mapa de Flujo. Sin mapa, no son un botón. */
  alAbrir?: () => void;
  /** El mapa está a la vista. */
  apretado: boolean;
};

export function EquipoCabecera({ hilos, abiertoMs, alAbrir, apretado }: Props) {
  useIdioma();
  const lugares = useLugares(hilos);
  const raiz = useRef<HTMLSpanElement>(null);
  const [entran, setEntran] = useState(MAX_CABECERA);
  const { idos, saliendo, termino } = useIdos(hilos, lugares);
  const llego = useLlego(hilos, abiertoMs);
  const [senalado, setSenalado] = useState<string | null>(null);

  const lugarDe = (h: Hilo) => lugares.get(h.id)?.lugar ?? "piensa";
  const presentes = hilos.filter((h) => !idos.has(claveAyudante(h.id)));
  const { ver, resto } = aLaVista(presentes, entran, (h) => urge(lugarDe(h)));
  const porId = new Map(hilos.map((h) => [claveAyudante(h.id), h]));
  const pide = presentes.find((h) => urge(lugarDe(h)));
  const dice = queDecir({
    senalado: senalado && porId.has(senalado) ? senalado : null,
    urgente: pide ? claveAyudante(pide.id) : null,
    listos: hilos.filter((h) => lugarDe(h) === "listo").length,
    total: hilos.length,
    termino: termino && porId.has(termino) ? termino : null,
    llego: llego && porId.has(llego) ? llego : null,
  });
  let renglon: Renglon | null = null;
  if (dice && "todos" in dice) {
    const cuantos = t("etapas.numeros").split(",")[dice.todos - 2] ?? String(dice.todos);
    renglon = { clave: "todos", nombre: t("etapas.terminaron", { n: cuantos }), que: null, tono: null };
  } else if (dice) {
    const h = porId.get(dice.id)!;
    const u = lugares.get(h.id) ?? { lugar: "piensa" as const };
    const tono = u.lugar === "pregunta" || u.lugar === "fallo" ? u.lugar : null;
    renglon = { clave: `${dice.id}:${tono ?? u.lugar}`, nombre: nombreDe(h), que: queHace(h, u), tono };
  }

  // Cuántos logos entran en lo que queda libre; lo demás va en «+N».
  useLayoutEffect(() => {
    const c = raiz.current;
    if (!c) return;
    const medir = () => {
      const hueco = HUECO_REM * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
      const libre = c.clientWidth;
      // Sin medida (una prueba sin dibujo) quedan los de siempre.
      if (libre) setEntran((ya) => {
        const n = Math.max(2, Math.min(MAX_CABECERA, Math.floor((libre - 8) / hueco)));
        return n === ya ? ya : n;
      });
    };
    medir();
    if (typeof ResizeObserver !== "function") return;
    const ojo = new ResizeObserver(medir);
    ojo.observe(c);
    return () => ojo.disconnect();
  }, []);

  useViajes(raiz, hilos, abiertoMs, true);
  const nueva = useNueva(hilos, abiertoMs);

  const rotulo = rotuloEquipo(porLugar(hilos, lugares), alAbrir ? t(apretado ? "flujo.ocultar" : "etapas.abrir") : null);
  const soltar = () => setSenalado(null);
  // Con el teclado se nombra al que pide algo o al último, y las flechas pasan de uno a otro.
  const conTeclado = (el: HTMLElement) => {
    if (!el.matches(":focus-visible")) return;
    const h = pide ?? ver.at(-1);
    if (h) setSenalado(claveAyudante(h.id));
  };
  const flechas = (e: KeyboardEvent) => {
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || !ver.length) return;
    e.preventDefault();
    const i = ver.findIndex((h) => claveAyudante(h.id) === senalado);
    const k = i < 0 ? ver.length - 1 : (i + (e.key === "ArrowLeft" ? -1 : 1) + ver.length) % ver.length;
    setSenalado(claveAyudante(ver[k]!.id));
  };

  const cuerpo = (
    <>
      {ver.map((h) => {
        const id = claveAyudante(h.id);
        const u = lugares.get(h.id);
        const lugar = u?.lugar ?? "piensa";
        const Icono = ICONO_LUGAR[lugar];
        const vivo = enMarcha(h, Math.floor(Date.now() / 1000)) && !h.en_cola;
        return (
          <span key={id} className="eqc-uno" aria-hidden="true" data-lugar={lugar} data-vivo={vivo && !quieto() ? "" : undefined} data-sale={saliendo.has(id) ? "" : undefined} data-senalado={senalado === id ? "" : undefined} onPointerEnter={(e) => e.pointerType !== "touch" && setSenalado(id)}>
            <span className="eqc-logo">
              <Ficha h={h} u={u} titulo={false} />
            </span>
            {/* Al cambiar de etapa entra el dibujo nuevo. */}
            <i key={lugar} className="eqc-paso">
              <Icono size={14} strokeWidth={2.5} />
            </i>
          </span>
        );
      })}
      {resto.length ? (
        <span className="eqc-mas" aria-hidden="true" data-mas={resto.map((h) => claveAyudante(h.id)).join(" ")}>
          +{resto.length}
        </span>
      ) : null}
    </>
  );
  // El lugar de los primeros tres queda apartado: el título se corta antes de que los logos se pisen.
  const minimos = Math.min(3, presentes.length);

  return (
    <span className="eqc" ref={raiz} data-nueva={nueva ? "" : undefined} style={{ "--eqc-min": `${minimos * HUECO_REM + (presentes.length > 3 ? 2 : 0.5)}rem` } as CSSProperties}>
      <Dice r={renglon} />
      {alAbrir ? (
        <button type="button" className="eqc-logos" data-flujo="" aria-label={rotulo} aria-pressed={apretado} onClick={alAbrir} onPointerLeave={soltar} onFocus={(e) => conTeclado(e.currentTarget)} onBlur={soltar} onKeyDown={flechas}>
          {cuerpo}
        </button>
      ) : (
        <span className="eqc-logos" role="group" aria-label={rotulo} tabIndex={0} onPointerLeave={soltar} onFocus={(e) => conTeclado(e.currentTarget)} onBlur={soltar} onKeyDown={flechas}>
          {cuerpo}
        </span>
      )}
    </span>
  );
}
