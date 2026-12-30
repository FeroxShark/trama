// La franja de arriba del chat en el celular: cinco etapas en fila (Busca, Escribe, Prueba, Revisa, Listo) con el logo de cada ayudante
// en la que está, y aparte lo que no va por el camino (piensa, en cola, espera, frenado, falló). Tocarla abre el mapa de Flujo. En la
// computadora los logos van en la cabecera (EquipoCabecera.tsx), que usa las piezas de acá. Lo que se mueve es sólo `transform` y
// `opacity`, una vez por cambio de etapa; quieta no gasta. Cuándo está: useFranja.ts.
import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { modeloCorto } from "../../barra/ficha";
import type { Hilo } from "../../datos/contrato";
import { t } from "../../i18n";
import { useIdioma } from "../../i18n/react";
import { MODO } from "../../modo";
import { tituloTarea } from "../../../electron/titulo-tarea.ts";
import { ocultarSecretos } from "../actividad-logica";
import { claveAyudante, MARGEN_VUELO_MS } from "../equipo-logica";
import { textoLlano } from "../estado-chat-logica";
import { LogoHijo, LogoVivo } from "../LogoTrabaja";
import { escenaDeWorker } from "../trabajando";
import type { Trabajando } from "../trabajando-tipos";
import { APARTES, caben, ETAPAS, type Lugar } from "./etapas-logica";
import { useLugares, type Ubicado } from "./etapas-vivo";
import { ICONO_LUGAR } from "./iconos";
import "./franja-estilos.css";

/** Los que ya salieron del líder: no vuelven a salir al volver a un chat ni al esconder y mostrar a los ayudantes. */
const salieron = new Set<string>();

export const quieto = () => MODO.quieto || matchMedia("(prefers-reduced-motion: reduce)").matches;
const VIAJE_MS = 460;
const NACE_MS = 620;
const CURVA = "cubic-bezier(.3,0,.1,1)";

type Punto = { x: number; y: number };

/** Dónde está `n` adentro de `raiz`, sin contar transformaciones: el que va viajando cuenta por donde va a quedar. */
function dentro(n: HTMLElement, raiz: HTMLElement): Punto {
  let x = n.offsetWidth / 2;
  let y = n.offsetHeight / 2;
  for (let e: HTMLElement | null = n; e && e !== raiz; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft;
    y += e.offsetTop;
  }
  return { x, y };
}

/** El logo del líder, de donde salen los nuevos: el de su escena o el de la caja. */
function logoDelLider(casa: Element | null): DOMRect | null {
  for (const sel of [".compo .lt-actor", ".compo .lt .lt-logo", ".caja .marca-modelo .mm-logo"]) {
    const r = casa?.querySelector<HTMLElement>(sel)?.getBoundingClientRect();
    if (r && r.width && r.height) return r;
  }
  return null;
}

/**
 * Cada logo (`[data-ay]`) viaja desde donde estaba; el nuevo sale del logo del líder. `raiz` necesita `position` propia.
 * `aLaDerecha`: los logos cuelgan del borde derecho, así que se miden desde ahí.
 */
export function useViajes(raiz: RefObject<HTMLElement | null>, hilos: readonly Hilo[], abiertoMs: number, aLaDerecha = false) {
  const antes = useRef(new Map<string, Punto>());
  useLayoutEffect(() => {
    const c = raiz.current;
    if (!c) return;
    const corre = aLaDerecha ? c.offsetWidth : 0;
    const medir = (n: HTMLElement) => {
      const p = dentro(n, c);
      // `data-borde`: lo que se estira se sigue por su borde derecho (el renglón de la cabecera).
      return { x: p.x - corre + (n.dataset.borde === undefined ? 0 : n.offsetWidth / 2), y: p.y };
    };
    const ahora = new Map<string, Punto>();
    const nuevos: { n: HTMLElement; id: string }[] = [];
    for (const n of c.querySelectorAll<HTMLElement>("[data-mas]")) {
      const p = medir(n);
      for (const id of n.dataset.mas!.split(" ")) ahora.set(id, p);
    }
    for (const n of c.querySelectorAll<HTMLElement>("[data-ay]")) {
      const id = n.dataset.ay!;
      const a = medir(n);
      const de = antes.current.get(id);
      ahora.set(id, a);
      if (!de) nuevos.push({ n, id });
      else if ((de.x !== a.x || de.y !== a.y) && !quieto()) n.animate?.([{ transform: `translate(${de.x - a.x}px,${de.y - a.y}px)` }, { transform: "none" }], { duration: VIAJE_MS, easing: CURVA });
    }
    antes.current = ahora;
    let k = 0;
    for (const { n, id } of nuevos) {
      const h = hilos.find((x) => claveAyudante(x.id) === id);
      const recien = !!h?.inicio && h.inicio * 1000 >= abiertoMs - MARGEN_VUELO_MS && !salieron.has(id);
      salieron.add(id);
      if (!recien || quieto()) continue;
      const lider = logoDelLider(c.closest(".hilo"));
      const r = n.getBoundingClientRect();
      const de = lider ? `translate(${lider.x + lider.width / 2 - r.x - r.width / 2}px,${lider.y + lider.height / 2 - r.y - r.height / 2}px)` : `translate(0,${r.height * 3}px)`;
      n.animate?.([{ transform: `${de} scale(1.5)`, opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: "none", opacity: 1 }], { duration: NACE_MS, delay: Math.min(360, k++ * 110), easing: CURVA, fill: "backwards" });
    }
    // Sin lista de dependencias: cualquier cambio de lugar o de ancho se mide en el mismo cuadro.
  });
}

/** La que aparece con el chat ya abierto se funde; entrando a un chat con ayudantes está puesta. */
export function useNueva(hilos: readonly Hilo[], abiertoMs: number): boolean {
  const [nueva] = useState(() => hilos.every((h) => h.inicio * 1000 >= abiertoMs - MARGEN_VUELO_MS && !salieron.has(claveAyudante(h.id))));
  return nueva;
}

export const nombreDe = (h: Hilo) => ocultarSecretos(textoLlano(h.titulo || tituloTarea(h.tarea))) || (modeloCorto(h.modelo) ?? "");

/** Los ayudantes agrupados por el lugar en que están. */
export function porLugar(hilos: readonly Hilo[], lugares: ReadonlyMap<string, Ubicado>): Map<Lugar, Hilo[]> {
  const en = new Map<Lugar, Hilo[]>();
  for (const h of hilos) {
    const l = lugares.get(h.id)?.lugar ?? "piensa";
    en.set(l, [...(en.get(l) ?? []), h]);
  }
  return en;
}

/** Las etapas y quiénes, en palabras: lo que oye quien no ve los logos. `accion`: lo que hace tocarlos, si se puede. */
export function rotuloEquipo(en: ReadonlyMap<Lugar, readonly Hilo[]>, accion: string | null): string {
  const dicho = [...ETAPAS, ...APARTES]
    .filter((l) => en.has(l))
    .map((l) => t(`etapas.dicho`, { etapa: t(`etapas.${l}`), n: en.get(l)!.length, quienes: en.get(l)!.map(nombreDe).join(", ") }))
    .join(". ");
  return `${t("etapas.titulo")}. ${dicho}.${accion ? ` ${accion}` : ""}`;
}

/** El logo de un ayudante, con el gesto de lo que hace. `titulo`: su nombre al dejar el mouse encima. */
export function Ficha({ h, u, titulo = true }: { h: Hilo; u: Ubicado | undefined; titulo?: boolean }) {
  // Con lo que hace a la vista, el logo chico toma sus formas (cerebro, consola); sin leer o ya quieto, el logo solo.
  const vivo = u?.paso !== undefined && (u.lugar === "piensa" || u.lugar === "busca" || u.lugar === "escribe" || u.lugar === "prueba" || u.lugar === "revisa");
  const escena = useMemo<Trabajando | null>(() => {
    if (!vivo) return null;
    const x = escenaDeWorker(u!.paso ?? null);
    // Corriendo, el logo chico sería una consola y no se sabría qué modelo es: queda el logo, tecleando.
    return { ...x, estado: x.estado === "corriendo" ? "escribiendo" : x.estado, desde: 0, workers: [], resumen: null };
  }, [vivo, u?.paso]);
  return (
    <span className="fr-logo" data-ay={claveAyudante(h.id)} title={titulo ? nombreDe(h) : undefined}>
      {escena ? <LogoHijo modelo={h.modelo} escena={escena} deEntrada /> : <LogoVivo modelo={h.modelo} mov="quieto" tam="mini" />}
    </span>
  );
}

function Logos({ hs, lugares, entran }: { hs: readonly Hilo[]; lugares: ReadonlyMap<string, Ubicado>; entran: number }) {
  const { ver, resto } = caben(hs, entran);
  return (
    <span className="fr-logos">
      {ver.map((h) => (
        <Ficha key={claveAyudante(h.id)} h={h} u={lugares.get(h.id)} />
      ))}
      {resto.length ? (
        <span className="fr-mas" data-mas={resto.map((h) => claveAyudante(h.id)).join(" ")}>
          +{resto.length}
        </span>
      ) : null}
    </span>
  );
}

type Props = {
  hilos: readonly Hilo[];
  abiertoMs: number;
  /** Tocarla abre el mapa de Flujo. Sin mapa, no es un botón. */
  alAbrir?: () => void;
  /** El elemento del que se tira para bajar el mapa. */
  refTirador?: (el: HTMLElement | null) => void;
};

export function Franja({ hilos, abiertoMs, alAbrir, refTirador }: Props) {
  useIdioma();
  const lugares = useLugares(hilos);
  const cinta = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(0);

  const en = porLugar(hilos, lugares);
  const apartes = APARTES.filter((a) => en.has(a));
  const columnas = ETAPAS.length + (apartes.length ? 1 : 0);
  // Cuántos logos entran en una etapa, según el ancho.
  const entran = ancho ? Math.max(2, Math.min(3, Math.floor((ancho / columnas - 2) / 17))) : 3;

  useLayoutEffect(() => {
    const c = cinta.current;
    if (!c) return;
    setAncho(c.clientWidth);
    if (typeof ResizeObserver !== "function") return;
    const ojo = new ResizeObserver(() => setAncho(c.clientWidth));
    ojo.observe(c);
    return () => ojo.disconnect();
  }, []);

  useViajes(cinta, hilos, abiertoMs);
  const nueva = useNueva(hilos, abiertoMs);
  const rotulo = rotuloEquipo(en, alAbrir ? t("etapas.abrir") : null);
  // Con más de tres grupos aparte no entran las palabras: cada uno va con su dibujo y sus logos, de a dos por renglón.
  const apretados = apartes.length > 3;

  const cuerpo = (
    <div className="fr-cinta" ref={cinta} data-varios={apartes.length > 1 ? "" : undefined} aria-hidden="true">
      {ETAPAS.map((e) => {
        const Icono = ICONO_LUGAR[e];
        const hs = en.get(e) ?? [];
        return (
          <span key={e} className="fr-paso" data-lugar={e} data-hay={hs.length ? "" : undefined}>
            <span className="fr-nodo">
              <Icono size={14} strokeWidth={2.2} />
            </span>
            <span className="fr-txt">
              <b>{t(`etapas.${e}`)}</b>
              <Logos hs={hs} lugares={lugares} entran={entran} />
            </span>
          </span>
        );
      })}
      {apartes.length === 1 ? (
        (() => {
          const a = apartes[0]!;
          const Icono = ICONO_LUGAR[a];
          return (
            <span className="fr-paso fr-aparte" data-lugar={a} data-hay="">
              <span className="fr-nodo">
                <Icono size={14} strokeWidth={2.2} />
              </span>
              <span className="fr-txt">
                <b>{t(`etapas.${a}`)}</b>
                <Logos hs={en.get(a)!} lugares={lugares} entran={entran} />
              </span>
            </span>
          );
        })()
      ) : apartes.length ? (
        // Varios a la vez: un renglón cada uno, con su dibujo, su palabra y sus logos.
        <span className="fr-paso fr-aparte fr-varios" data-apretados={apretados ? "" : undefined}>
          {apartes.map((a) => {
            const Icono = ICONO_LUGAR[a];
            return (
              <span key={a} className="fr-renglon" data-lugar={a}>
                <Icono size={12} strokeWidth={2.4} />
                {apretados ? null : <b>{t(`etapas.${a}`)}</b>}
                <Logos hs={en.get(a)!} lugares={lugares} entran={2} />
              </span>
            );
          })}
        </span>
      ) : null}
    </div>
  );

  return alAbrir ? (
    <button type="button" className="franja" ref={refTirador} aria-label={rotulo} data-nueva={nueva ? "" : undefined} data-tira={refTirador ? "" : undefined} onClick={alAbrir}>
      {cuerpo}
    </button>
  ) : (
    <div className="franja" role="group" aria-label={rotulo} data-nueva={nueva ? "" : undefined}>
      {cuerpo}
    </div>
  );
}
