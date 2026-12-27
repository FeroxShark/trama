// Las rayitas al borde izquierdo del chat: una por mensaje de la persona, para saltar de uno a otro. Se estiran bajo el mouse, con un
// globo que dice cómo empieza el mensaje, y abajo van las flechas y el contador. Lo puro está en rayitas-logica.ts; los mensajes que el
// chat no cargó salen de src/datos/marcas-chat.ts. Vive aparte de `ChatLider`: el texto que va llegando no la vuelve a dibujar, y se
// arma recién con los mensajes ya pintados: abrir un chat no la espera (scripts/medir-abrir.mjs).
import { ChevronDown, ChevronUp, Image } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useAngosto } from "../angosto";
import { es } from "../atajos";
import { rayitasAntes } from "../datos/marcas-chat";
import { t } from "../i18n";
import { useIdioma } from "../i18n/react";
import { cuando } from "../tiempo";
import { ALCANCE, cercana, conPregunta, deItems, dibujadas, distribuir, iguales, marcasQueEntran, onda, ultimaArriba, unir, type Rayita } from "./rayitas-logica";
import { AIRE_SALTO, soltarScroll } from "./scrollGuardado";
import type { Item } from "./turnos";
import "./tira-rayitas.css";

/** El margen que hace falta a la izquierda del texto para que no lo tapen (px). */
const LUGAR = 66;
/** Un mensaje que empieza hasta acá abajo del borde ya es el que se está leyendo (px). */
const LEYENDO = 140;

/** Las de cada chat que ya se abrió: al volver aparecen de entrada, sin esperar al main. */
const recordadas = new Map<string, Rayita[]>();
const MAX = 20;
function recordar(sid: string, r: Rayita[]) {
  recordadas.delete(sid);
  recordadas.set(sid, r);
  if (recordadas.size > MAX) recordadas.delete(recordadas.keys().next().value as string);
}

/** De dónde salen las de lo cargado. El objeto cambia sólo cuando cambia algo de esto, no con cada pedazo de texto. */
export type DatosRayitas = { items: readonly Item[]; /** Dónde está cada pregunta abierta (`conPregunta`). */ lugares: readonly string[]; ocupado: boolean };

/** Las de lo cargado: las mismas de antes si el cambio no las tocó. */
function useRayitas({ items, lugares, ocupado }: DatosRayitas): Rayita[] {
  const antes = useRef<Rayita[]>([]);
  const r = useMemo(() => deItems(items, conPregunta(items, new Set(lugares), ocupado)), [items, lugares, ocupado]);
  return (antes.current = iguales(antes.current, r) ? antes.current : r);
}

type Props = {
  sid: string;
  clave: string;
  zona: RefObject<HTMLDivElement | null>;
  datos: DatosRayitas;
  /** Desde qué mensaje está cargado (`null`: todavía no se leyó). */
  desde: number | null;
  /** La conversación cargada es sólo la cola de un archivo grande: todavía no se piden las marcas de todo el historial. */
  parcial?: boolean;
  /** Lleva el chat a ese mensaje, trayéndolo si hace falta. `false`: no se pudo o ya se pidió otro. */
  alIr: (r: Rayita) => Promise<boolean>;
};

export const Rayitas = memo(function Rayitas(p: Props) {
  const leido = p.desde !== null;
  const [pintado, setPintado] = useState(false);
  useEffect(() => {
    if (!leido) return;
    let ocio = 0;
    // El primer cuadro puede ser el que pinta los mensajes: desde el segundo ya se ven.
    let cuadro = requestAnimationFrame(() => {
      cuadro = requestAnimationFrame(() => {
        ocio = requestIdleCallback(() => setPintado(true), { timeout: 500 });
      });
    });
    return () => {
      cancelAnimationFrame(cuadro);
      cancelIdleCallback(ocio);
    };
  }, [leido]);
  return pintado ? <Tira {...p} /> : null;
});

function Tira({ sid, clave, zona, datos, desde, parcial = false, alIr }: Props) {
  useIdioma();
  const rayitas = useRayitas(datos);
  const angosto = useAngosto();
  const [antes, setAntes] = useState<Rayita[] | null>(() => recordadas.get(sid) ?? null);
  const [lugar, setLugar] = useState<{ top: number; alto: number; panel: number } | null>(null);
  const [actual, setActual] = useState(-1);
  const [mira, setMira] = useState(-1);
  const [dicho, setDicho] = useState("");
  const via = useRef<HTMLDivElement>(null);
  const globo = useRef<HTMLDivElement>(null);

  // Lo que falta cargar se pregunta una vez. Hasta saberlo no se dibuja ninguna: aparecen todas juntas, ya en su lugar.
  const falta = !parcial && desde !== null && desde > 0;
  useEffect(() => {
    if (!falta || desde === null) return;
    let sigue = true;
    void rayitasAntes(sid, desde).then((r) => {
      if (!sigue) return;
      if (r) recordar(sid, r);
      setAntes((x) => r ?? x ?? []);
    });
    return () => {
      sigue = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sid, falta]);

  const lista = useMemo(() => (falta ? unir(antes ?? [], rayitas, desde ?? 0) : rayitas), [falta, antes, rayitas, desde]);
  const listo = desde !== null && (!falta || antes !== null);

  // --- Cuál es la actual ---
  const marcas = useRef(new Map<string, Element>());
  const elemento = useCallback(
    (key: string): Element | null => {
      const e = marcas.current.get(key);
      if (e?.isConnected) return e;
      marcas.current.clear();
      for (const m of zona.current?.querySelector(".conv")?.children ?? []) {
        const k = m.localName === "i" ? (m as HTMLElement).dataset.k : undefined;
        if (k && m.nextElementSibling) marcas.current.set(k, m.nextElementSibling);
      }
      return marcas.current.get(key) ?? null;
    },
    [zona],
  );
  /** A dónde se saltó: es la actual mientras siga donde se la dejó (la de abajo puede estar a la vista también). */
  const destino = useRef<string | null>(null);
  const vigente = useRef({ lista, desde, actual });
  const largo = useRef(lista.at(-1)?.key);
  vigente.current = { lista, desde, actual };
  const poner = useCallback((k: number) => {
    vigente.current.actual = k;
    setActual(k);
  }, []);
  const medir = useCallback(() => {
    const z = zona.current;
    const { lista, desde } = vigente.current;
    if (!z?.clientHeight || !lista.length) return;
    const arriba = z.getBoundingClientRect().top;
    const alFondo = z.scrollHeight - z.scrollTop - z.clientHeight < 4;
    if (destino.current) {
      const k = lista.findIndex((x) => x.key === destino.current);
      const e = k < 0 ? null : elemento(destino.current);
      // Sin elemento: está en camino.
      if (k >= 0 && (!e || alFondo || Math.abs(e.getBoundingClientRect().top - arriba - AIRE_SALTO) < 4)) return poner(k);
      destino.current = null;
    }
    if (alFondo) return poner(lista.length - 1);
    const k0 = Math.max(0, lista.findIndex((x) => x.i >= (desde ?? 0)));
    const k = ultimaArriba(lista.length - k0, (j) => (elemento(lista[k0 + j]!.key)?.getBoundingClientRect().top ?? -Infinity) - arriba, LEYENDO);
    poner(Math.max(0, k0 + k));
  }, [zona, elemento, poner]);

  useLayoutEffect(() => {
    // Mandó otro mensaje: el actual vuelve a ser el que se ve.
    const ultimo = lista.at(-1)?.key;
    if (ultimo !== largo.current) destino.current = null;
    largo.current = ultimo;
    medir();
  }, [lista, medir]);

  // Un cuadro por desplazamiento, y las medidas del lugar cuando cambia el tamaño del chat o de la caja.
  useLayoutEffect(() => {
    const z = zona.current;
    const panel = z?.parentElement;
    const conv = z?.querySelector<HTMLElement>(".conv");
    if (!z || !panel || !conv || angosto) return setLugar(null);
    let cuadro = 0;
    const alMover = () => {
      cuadro ||= requestAnimationFrame(() => {
        cuadro = 0;
        medir();
      });
    };
    const ubicar = () => {
      const p = panel.getBoundingClientRect();
      const r = z.getBoundingClientRect();
      if (!r.height) return;
      const texto = conv.getBoundingClientRect().left + (parseFloat(getComputedStyle(conv).paddingLeft) || 0) - p.left;
      const top = Math.round(r.top - p.top);
      const alto = Math.round(r.height);
      const alPanel = Math.round(p.height);
      setLugar((x) => (texto < LUGAR || alto < 240 ? null : x?.top === top && x.alto === alto && x.panel === alPanel ? x : { top, alto, panel: alPanel }));
      alMover();
    };
    ubicar();
    z.addEventListener("scroll", alMover, { passive: true });
    const ro = new ResizeObserver(ubicar);
    ro.observe(z);
    ro.observe(panel);
    return () => {
      z.removeEventListener("scroll", alMover);
      ro.disconnect();
      cancelAnimationFrame(cuadro);
    };
  }, [zona, medir, angosto]);

  // --- Saltar ---
  const ir = useCallback(
    (k: number) => {
      const { lista } = vigente.current;
      const n = Math.min(lista.length - 1, Math.max(0, k));
      const r = lista[n];
      if (!r) return;
      destino.current = r.key;
      poner(n);
      setDicho(t("rayitas.salto", { n: n + 1, total: lista.length, texto: r.texto || t("rayitas.sinTexto") }));
      void alIr(r).then((llego) => {
        const e = llego ? elemento(r.key) : null;
        if (!e) {
          if (!llego && destino.current === r.key) {
            destino.current = null;
            medir();
          }
          return;
        }
        medir();
        e.removeAttribute("data-llego");
        void (e as HTMLElement).offsetWidth;
        e.setAttribute("data-llego", "");
        e.addEventListener("animationend", () => e.removeAttribute("data-llego"), { once: true });
      });
    },
    [alIr, elemento, medir, poner],
  );
  useEffect(() => {
    const tecla = (e: globalThis.KeyboardEvent) => {
      const d = es("mensajeAnterior", e) ? -1 : es("mensajeSiguiente", e) ? 1 : 0;
      if (!d || e.defaultPrevented || !zona.current?.clientHeight || !vigente.current.lista.length) return;
      if (e.target instanceof HTMLSelectElement || document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      ir(vigente.current.actual + d);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [ir, zona]);

  const { ys, paso } = useMemo(() => distribuir(lista, lugar?.alto ?? 0), [lista, lugar?.alto]);
  const visibles = useMemo(() => dibujadas(ys, paso), [ys, paso]);
  const senales = useMemo(() => marcasQueEntran(lista, ys), [lista, ys]);
  const seVe = listo && !!lugar && lista.length > 1;

  // La rueda sobre las rayitas mueve el chat.
  useEffect(() => {
    const v = via.current;
    if (!v) return;
    const rueda = (e: WheelEvent) => {
      const z = zona.current;
      if (!z || e.ctrlKey || e.metaKey || !e.deltaY) return;
      e.preventDefault();
      soltarScroll(clave);
      z.scrollBy({ top: e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? z.clientHeight : 1), behavior: "instant" });
    };
    v.addEventListener("wheel", rueda, { passive: false });
    return () => v.removeEventListener("wheel", rueda);
  }, [seVe, zona, clave]);

  // La onda: sólo se tocan las vecinas de la del mouse, sin volver a dibujar las demás.
  useLayoutEffect(() => {
    const v = via.current;
    if (!v || mira < 0) return;
    let c = visibles.findIndex((k) => k >= mira);
    if (c < 0) c = visibles.length - 1;
    const tocadas: HTMLElement[] = [];
    for (let d = -ALCANCE; d <= ALCANCE; d++) {
      const k = visibles[c + d];
      for (const e of k === undefined ? [] : v.querySelectorAll<HTMLElement>(`[data-n="${k}"]`)) {
        e.style.setProperty("--o", onda(d).toFixed(3));
        e.toggleAttribute("data-mira", d === 0);
        tocadas.push(e);
      }
    }
    const g = globo.current;
    if (g && lugar) g.style.top = `${Math.max(12, Math.min(lugar.panel - g.offsetHeight - 12, lugar.top + ys[mira]! - g.offsetHeight / 2))}px`;
    return () =>
      tocadas.forEach((e) => {
        e.style.removeProperty("--o");
        e.removeAttribute("data-mira");
      });
  }, [mira, visibles, ys, lugar]);

  if (!seVe || !lugar) return <span className="ray-dicho" role="status">{dicho}</span>;
  const en = (y: number) => cercana(ys, y - (via.current?.getBoundingClientRect().top ?? 0));
  const teclas = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const k = { ArrowUp: actual - 1, ArrowDown: actual + 1, Home: 0, End: lista.length - 1 }[e.key];
    if (k === undefined) return;
    e.preventDefault();
    ir(k);
    setMira(Math.min(lista.length - 1, Math.max(0, k)));
  };
  const v = lista[mira];
  // Al cargar lo anterior la lista puede achicarse un dibujo antes de que `medir` corrija `actual`: esa rayita ya no existe.
  const sueltas = visibles.includes(actual) || !lista[actual] ? visibles : [...visibles, actual];
  return (
    <>
      <div
        ref={via}
        className="ray"
        role="listbox"
        tabIndex={0}
        aria-label={t("rayitas.lista")}
        aria-activedescendant={actual >= 0 ? `ray-${sid}-${actual}` : undefined}
        style={{ top: lugar.top, height: lugar.alto }}
        onPointerMove={(e) => setMira(en(e.clientY))}
        onPointerLeave={() => setMira(-1)}
        onClick={(e) => {
          const k = en(e.clientY);
          if (k >= 0) ir(k);
        }}
        onKeyDown={teclas}
        onFocus={(e) => e.currentTarget.matches(":focus-visible") && setMira(actual)}
        onBlur={() => setMira(-1)}
      >
        {sueltas.map((k) => (
          <Raya key={lista[k]!.key} id={`ray-${sid}-${k}`} n={k} total={lista.length} r={lista[k]!} y={ys[k]!} actual={k === actual} />
        ))}
        {senales.map((m) => (
          <b key={`${m.que}${lista[m.k]!.key}`} className="ray-m" data-n={m.k} data-que={m.que} data-junto={m.junto || undefined} data-actual={m.k === actual || undefined} style={{ top: ys[m.k] }} aria-hidden="true">
            {m.que === "pregunta" ? "?" : null}
          </b>
        ))}
      </div>
      <div className="ray-pie" style={{ top: lugar.top + lugar.alto }}>
        <button type="button" aria-label={t("rayitas.anterior")} data-tip={t("rayitas.anterior")} disabled={actual <= 0} onClick={() => ir(vigente.current.actual - 1)}>
          <ChevronUp size={16} strokeWidth={2} aria-hidden="true" />
        </button>
        <span>{`${actual + 1} / ${lista.length}`}</span>
        <button type="button" aria-label={t("rayitas.siguiente")} data-tip={t("rayitas.siguiente")} disabled={actual >= lista.length - 1} onClick={() => ir(vigente.current.actual + 1)}>
          <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
      {v ? (
        <div ref={globo} className="ray-globo" aria-hidden="true">
          <p>{v.texto || t("rayitas.sinTexto")}</p>
          {v.pregunta ? (
            <span data-que="pregunta">
              <b>?</b>
              {t("rayitas.pregunta")}
            </span>
          ) : null}
          {v.fotos ? (
            <span>
              <Image size={14} strokeWidth={2} />
              {t(v.fotos === 1 ? "rayitas.foto1" : "rayitas.fotoN", { n: v.fotos })}
            </span>
          ) : null}
          <div>
            <time>{v.ts === null ? "" : cuando(v.ts)}</time>
            <span>{t("rayitas.de", { n: mira + 1, total: lista.length })}</span>
          </div>
        </div>
      ) : null}
      <span className="ray-dicho" role="status">{dicho}</span>
    </>
  );
}

const Raya = memo(function Raya({ id, n, total, r, y, actual }: { id: string; n: number; total: number; r: Rayita; y: number; actual: boolean }) {
  const dice = [t("rayitas.salto", { n: n + 1, total, texto: r.texto || t("rayitas.sinTexto") }), r.pregunta ? t("rayitas.pregunta") : "", r.fotos ? t(r.fotos === 1 ? "rayitas.foto1" : "rayitas.fotoN", { n: r.fotos }) : ""];
  return <i id={id} className="ray-i" role="option" aria-selected={actual} aria-label={dice.filter(Boolean).join(". ")} data-n={n} style={{ top: y }} />;
});
