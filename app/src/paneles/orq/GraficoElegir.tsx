// El gráfico de la hoja de modelos: calidad contra gasto de la suscripción, una línea por modelo y un punto por esfuerzo. Es el
// selector: se toca un punto o se arrastra el dedo por una línea para cambiar el esfuerzo. Con teclado es un deslizador (flechas:
// izquierda y derecha el esfuerzo, arriba y abajo el modelo); los mismos datos van en la tabla de al lado. Cada modelo lleva su forma
// además del color de su empresa.
import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { t } from "../../i18n";
import { convienen, dibujable, escalasElegir, gastoDe, marcasCalidad, marcasGasto, type Linea, type Medida, type PuntoLinea } from "../../../electron/comparar-modelos";
import { ubicarRotulo, type Caja, type Circulo, type Lado } from "../curva-geometria";
import { cantidad, veces } from "./formato";

export const FORMAS = ["circulo", "anillo", "cuadrado", "rombo", "triangulo", "cruz"] as const;
export type Forma = (typeof FORMAS)[number];

export type LineaDibujo = { linea: Linea; nombre: string; empresa: string; forma: Forma; /** La segunda de una empresa va más clara. */ tono: number; fija: boolean; /** El esfuerzo con el que se compara. */ effort: string };

export function Marca({ forma, x = 0, y = 0, r = 4 }: { forma: Forma; x?: number; y?: number; r?: number }) {
  if (forma === "cuadrado") return <rect x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} rx={1} />;
  if (forma === "rombo") return <path d={`M${x} ${y - r * 1.25}L${x + r * 1.25} ${y}L${x} ${y + r * 1.25}L${x - r * 1.25} ${y}Z`} />;
  if (forma === "triangulo") return <path d={`M${x} ${y - r * 1.2}L${x + r * 1.15} ${y + r * 0.85}L${x - r * 1.15} ${y + r * 0.85}Z`} />;
  if (forma === "cruz") return <path d={`M${x - r * 0.35} ${y - r * 1.2}h${r * 0.7}v${r * 0.85}h${r * 0.85}v${r * 0.7}h${-r * 0.85}v${r * 0.85}h${-r * 0.7}v${-r * 0.85}h${-r * 0.85}v${-r * 0.7}h${r * 0.85}Z`} />;
  return <circle cx={x} cy={y} r={forma === "anillo" ? r * 0.85 : r} data-hueco={forma === "anillo" ? "" : undefined} />;
}

export function MarcaSuelta({ d }: { d: Pick<LineaDibujo, "forma" | "empresa" | "tono"> }) {
  return (
    <svg className="el-marca el-color" data-empresa={d.empresa} data-tono={d.tono} viewBox="-6 -6 12 12" aria-hidden="true">
      <Marca forma={d.forma} />
    </svg>
  );
}

/** El ancho disponible y el tamaño de letra: el dibujo sigue la letra de la persona. */
function useMedidas() {
  const ref = useRef<HTMLDivElement>(null);
  const [m, setM] = useState<{ ancho: number; letra: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mirar = () => {
      const ancho = Math.floor(el.clientWidth);
      const letra = parseFloat(getComputedStyle(el).fontSize) || 12;
      if (ancho) setM((v) => (v?.ancho === ancho && v.letra === letra ? v : { ancho, letra }));
    };
    const ro = new ResizeObserver(mirar);
    ro.observe(el);
    mirar();
    return () => ro.disconnect();
  }, []);
  return [ref, m] as const;
}

type Dibujado = { d: LineaDibujo; p: PuntoLinea; x: number; y: number };
const LADOS: readonly Lado[] = ["abajoDer", "arribaIzq", "der", "izq", "arriba", "abajo", "arribaDer", "abajoIzq"];

export function GraficoElegir({
  lineas,
  medida,
  activo,
  alElegir,
  rotulo,
  dicho,
}: {
  lineas: LineaDibujo[];
  medida: Medida;
  activo: { base: string; effort: string };
  alElegir: (base: string, effort: string) => void;
  /** «Sonnet 5.6 · Medio» de un punto. */
  rotulo: (base: string, effort: string) => string;
  /** Lo que un lector de pantalla dice del punto elegido. */
  dicho: string;
}) {
  const [ref, m] = useMedidas();
  const toque = useRef<{ x: number; y: number; id: number; base: string; arrastra: boolean } | null>(null);

  const ancho = m?.ancho ?? 0;
  const letra = m?.letra ?? 12;
  const alto = Math.round(letra * 15.5);
  const margen = { izq: letra * 2.4, der: letra * 0.9, arriba: letra * 2.1, abajo: letra * 3.4 };
  const todos = lineas.flatMap((d) => d.linea.puntos.filter(dibujable).map((p) => ({ gasto: gastoDe(p, medida)!, inteligencia: p.inteligencia })));
  const e = escalasElegir(todos.length ? todos : [{ gasto: 1, inteligencia: 50 }], Math.max(ancho, 200), alto, margen);
  const porLinea: Dibujado[][] = lineas.map((d) =>
    d.linea.puntos
      .filter(dibujable)
      .map((p) => ({ d, p, x: e.x(gastoDe(p, medida)!), y: e.y(p.inteligencia) }))
      .filter((q) => Number.isFinite(q.x)),
  );
  const fijas = porLinea.filter((l) => l[0]?.d.fija);
  const puntos = porLinea.flat();
  const elegido = puntos.find((q) => q.d.linea.base === activo.base && q.p.effort === activo.effort) ?? null;
  const camino = (l: Dibujado[]) => l.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join("");
  const frontera = convienen(lineas.map((d) => d.linea), medida).map((c) => `${e.x(c.gasto).toFixed(1)},${e.y(c.inteligencia).toFixed(1)}`);
  const minimo = todos.length ? Math.min(...todos.map((p) => p.gasto)) : 1;
  const marcasX = marcasGasto(e.dominio.x0, e.dominio.x1, medida, minimo);
  const marcasY = marcasCalidad(e.dominio.y0, e.dominio.y1);

  // Los rótulos: el del punto elegido y, de cada otra línea fija, el del esfuerzo con el que se compara.
  const circulos: Circulo[] = puntos.map((q) => ({ x: q.x, y: q.y, r: q.d.fija ? 5 : 3, fuerte: q.d.fija }));
  const limites: Caja = { x: margen.izq, y: margen.arriba - letra, w: Math.max(0, ancho - margen.izq - margen.der), h: alto - margen.arriba - margen.abajo + letra * 1.6 };
  const rotulos: { texto: string; caja: Caja; fuerte: boolean }[] = [];
  const otros = fijas.filter((l) => l[0]!.d.linea.base !== activo.base).map((l) => l.find((q) => q.p.effort === q.d.effort) ?? l.at(-1)!);
  for (const [q, fuerte] of [...(elegido ? [[elegido, true] as const] : []), ...otros.map((q) => [q, false] as const)]) {
    const texto = rotulo(q.d.linea.base, q.p.effort);
    const caja = ubicarRotulo(
      { x: q.x, y: q.y, r: fuerte ? 10 : 5, w: texto.length * letra * 0.55 + 6, h: letra * 1.35, lados: LADOS },
      rotulos.map((r) => r.caja),
      circulos,
      fijas.flatMap((l) => l.map((p): [number, number] => [p.x, p.y])),
      limites,
    );
    if (caja) rotulos.push({ texto, caja, fuerte });
  }

  const donde = (ev: PointerEvent<SVGSVGElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    return { x: ((ev.clientX - r.left) / (r.width || 1)) * ancho, y: ((ev.clientY - r.top) / (r.height || 1)) * alto };
  };
  const cerca = (l: Dibujado[], p: { x: number; y: number }, pesoY: number) => {
    let mejor: Dibujado | null = null;
    let d = Infinity;
    for (const q of l) {
      const x = Math.hypot(q.x - p.x, (q.y - p.y) * pesoY);
      if (x < d) [mejor, d] = [q, x];
    }
    return mejor;
  };
  const elegir = (q: Dibujado | null) => q && (q.d.linea.base !== activo.base || q.p.effort !== activo.effort) && alElegir(q.d.linea.base, q.p.effort);

  // El dedo: un toque elige el punto más cercano; de costado se sigue la línea; de arriba abajo la hoja se desplaza (`pan-y`).
  const baja = (ev: PointerEvent<SVGSVGElement>) => {
    if (!ev.isPrimary || ev.button > 0) return;
    const p = donde(ev);
    // Los de las líneas fijas ganan: un punto apagado sólo si no hay uno fijo al alcance.
    const fijo = cerca(fijas.flat(), p, 1);
    const q = fijo && Math.hypot(fijo.x - p.x, fijo.y - p.y) <= letra * 2.5 ? fijo : cerca(puntos, p, 1);
    if (!q) return;
    toque.current = { x: ev.clientX, y: ev.clientY, id: ev.pointerId, base: q.d.linea.base, arrastra: false };
    if (ev.pointerType === "mouse") {
      toque.current.arrastra = true;
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
      elegir(q);
    }
  };
  const mueve = (ev: PointerEvent<SVGSVGElement>) => {
    const t0 = toque.current;
    if (!t0 || t0.id !== ev.pointerId) return;
    if (!t0.arrastra) {
      const dx = Math.abs(ev.clientX - t0.x);
      if (dx < 6 || dx < Math.abs(ev.clientY - t0.y)) return;
      t0.arrastra = true;
      ev.currentTarget.setPointerCapture?.(ev.pointerId);
    }
    elegir(cerca(porLinea.find((l) => l[0]?.d.linea.base === t0.base) ?? [], donde(ev), 0.25));
  };
  const sube = (ev: PointerEvent<SVGSVGElement>) => {
    const t0 = toque.current;
    // Otro dedo que se levanta no corta el que elige.
    if (!t0 || t0.id !== ev.pointerId) return;
    toque.current = null;
    if (t0.arrastra) return;
    const p = donde(ev);
    elegir(cerca(porLinea.find((l) => l[0]?.d.linea.base === t0.base) ?? [], p, 1));
  };

  const teclas = (ev: KeyboardEvent<HTMLDivElement>) => {
    const linea = porLinea.find((l) => l[0]?.d.linea.base === activo.base) ?? porLinea.find((l) => l.length) ?? [];
    const i = linea.findIndex((q) => q.p.effort === activo.effort);
    const lista = (fijas.length ? fijas : porLinea).filter((l) => l.length);
    const li = lista.findIndex((l) => l[0]!.d.linea.base === activo.base);
    let q: Dibujado | undefined | null;
    if (ev.key === "ArrowRight") q = linea[Math.min(linea.length - 1, i + 1)];
    else if (ev.key === "ArrowLeft") q = linea[Math.max(0, i - 1)];
    else if (ev.key === "Home") q = linea[0];
    else if (ev.key === "End") q = linea.at(-1);
    else if (ev.key === "ArrowUp" || ev.key === "ArrowDown") {
      const otra = lista[(li + (ev.key === "ArrowDown" ? 1 : -1) + lista.length) % lista.length];
      q = otra && cerca(otra, elegido ?? { x: 0, y: 0 }, 0);
    } else return;
    ev.preventDefault();
    elegir(q ?? null);
  };

  const actual = porLinea.find((l) => l[0]?.d.linea.base === activo.base) ?? [];
  const paso = Math.max(0, actual.findIndex((q) => q.p.effort === activo.effort));

  return (
    <div
      className="el-plano"
      ref={ref}
      tabIndex={0}
      role="slider"
      aria-label={t("elegir.graficoAria")}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, actual.length - 1)}
      aria-valuenow={paso}
      aria-valuetext={dicho}
      onKeyDown={teclas}
    >
      {m ? (
        <svg width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`} aria-hidden="true" onPointerDown={baja} onPointerMove={mueve} onPointerUp={sube} onPointerCancel={(ev) => void (toque.current?.id === ev.pointerId && (toque.current = null))}>
          <g className="el-ejes">
            <text x={margen.izq - letra * 1.8} y={letra * 1.1} className="el-eje-t">
              {t("elegir.ejeY")}
            </text>
            {marcasY.map((v) => (
              <g key={v}>
                <line x1={margen.izq} x2={ancho - margen.der} y1={e.y(v)} y2={e.y(v)} />
                <text x={margen.izq - 6} y={e.y(v)} textAnchor="end" dominantBaseline="middle">
                  {v}
                </text>
              </g>
            ))}
            {marcasX.map((x) => (
              <text key={x.n} x={Math.min(Math.max(e.x(x.gasto), margen.izq + letra * 1.6), ancho - margen.der - letra * 1.6)} y={alto - margen.abajo + letra * 1.5} textAnchor="middle">
                {medida === "semana" ? t("elegir.porSem", { n: cantidad(x.n) }).replace(/^~/, "") : `${veces(x.n)}×`}
              </text>
            ))}
            <text x={(margen.izq + ancho - margen.der) / 2} y={alto - letra * 0.5} textAnchor="middle" className="el-eje-x">
              {t("elegir.ejeX")}
            </text>
          </g>
          {porLinea.map((l) =>
            l.length ? (
              <g key={l[0]!.d.linea.base} className="el-linea el-color" data-empresa={l[0]!.d.empresa} data-tono={l[0]!.d.tono} data-fija={l[0]!.d.fija ? "" : undefined} data-base={l[0]!.d.linea.base}>
                <path d={camino(l)} />
                {l.map((q) => (
                  <g key={q.p.effort} className="el-punto" data-effort={q.p.effort}>
                    <Marca forma={q.d.forma} x={q.x} y={q.y} r={q.d.fija ? 4.5 : 2.5} />
                  </g>
                ))}
              </g>
            ) : null,
          )}
          {frontera.length > 1 ? <polyline className="el-convienen" points={frontera.join(" ")} /> : null}
          {elegido ? (
            <g className="el-elegido el-color" data-empresa={elegido.d.empresa} data-tono={elegido.d.tono}>
              <path className="el-guia" d={`M${margen.izq} ${elegido.y}H${elegido.x}V${alto - margen.abajo}`} />
              <circle className="el-halo" cx={elegido.x} cy={elegido.y} r={11} />
              <Marca forma={elegido.d.forma} x={elegido.x} y={elegido.y} r={6} />
            </g>
          ) : null}
          {rotulos.map((r) => (
            <g key={r.texto} className="el-rotulo" data-fuerte={r.fuerte ? "" : undefined}>
              <rect x={r.caja.x} y={r.caja.y} width={r.caja.w} height={r.caja.h} rx={4} />
              <text x={r.caja.x + r.caja.w / 2} y={r.caja.y + r.caja.h / 2} textAnchor="middle" dominantBaseline="central">
                {r.texto}
              </text>
            </g>
          ))}
        </svg>
      ) : (
        <div style={{ height: alto }} />
      )}
    </div>
  );
}
