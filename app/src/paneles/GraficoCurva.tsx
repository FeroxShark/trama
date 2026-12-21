// El SVG de «Qué modelo conviene» (lo usa CurvaModelos.tsx): puntos, línea de los que convienen, rótulos y tooltip. Cada empresa lleva
// forma y color. Los rótulos buscan un lugar libre (curva-geometria.ts) y, si no hay, quedan sólo en el tooltip.
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { idioma, t } from "../i18n";
import { superadoPor, type GrupoCurva, type PuntoCurva } from "../../electron/curva-modelos";
import { escalas, ubicarRotulo, type Caja, type Circulo, type Lado } from "./curva-geometria";

export const GRUPOS: GrupoCurva[] = ["anthropic", "google", "openai", "otras"];
export const nombreGrupo = (g: GrupoCurva) => (g === "anthropic" ? "Anthropic" : g === "google" ? "Google" : g === "openai" ? "OpenAI" : t("curva.otras"));

export const numero = (n: number, cifras = 2) => new Intl.NumberFormat(idioma() === "en" ? "en-US" : "es-AR", n >= 100 ? { maximumFractionDigits: 0 } : { maximumSignificantDigits: cifras }).format(n);
/** USD por tarea → «1,3 ¢». */
export const centavos = (usd: number) => `${numero(usd * 100)} ¢`;
export const puntaje = (n: number) => numero(n, 3);
export const nombreDe = (p: PuntoCurva) => (p.effort ? `${p.modelo} ${p.effort}` : p.modelo);

/** Con quién pierde y por cuánto, en una frase. */
export function fraseSuperado(p: PuntoCurva, por: PuntoCurva): string {
  const modelo = nombreDe(por);
  const n = por.inteligencia - p.inteligencia;
  const c = p.costo - por.costo;
  if (n > 0 && c > 0) return t("curva.superaAmbos", { modelo, puntos: puntaje(n), costo: centavos(c) });
  if (c > 0) return t("curva.superaCosto", { modelo, costo: centavos(c) });
  if (n > 0) return t("curva.superaPuntos", { modelo, puntos: puntaje(n) });
  return t("curva.superaIgual", { modelo });
}

/** Las líneas del tooltip (y de la etiqueta accesible). */
export function detalleDe(p: PuntoCurva, frontera: readonly PuntoCurva[]): string[] {
  const por = superadoPor(p, frontera);
  return [
    t("curva.tipInteligencia", { n: puntaje(p.inteligencia) }),
    t("curva.tipCosto", { costo: centavos(p.costo) }),
    p.plan ? t("curva.tipPlan", { plan: p.plan }) : t("curva.tipApi"),
    ...(p.preliminar ? [t("curva.tipEstimado")] : []),
    ...(por ? [fraseSuperado(p, por)] : []),
  ];
}

export function Forma({ grupo, r }: { grupo: GrupoCurva; r: number }) {
  if (grupo === "google") return <rect x={-r * 0.9} y={-r * 0.9} width={r * 1.8} height={r * 1.8} rx={1} />;
  if (grupo === "openai") return <path d={`M0 ${-r * 1.25}L${r * 1.25} 0L0 ${r * 1.25}L${-r * 1.25} 0Z`} />;
  if (grupo === "otras") return <path d={`M0 ${-r * 1.2}L${r * 1.2} ${r * 0.9}L${-r * 1.2} ${r * 0.9}Z`} />;
  return <circle r={r} />;
}

export const Muestra = ({ grupo, hueco = false }: { grupo: GrupoCurva; hueco?: boolean }) => (
  <svg className="curva-muestra" viewBox="-8 -8 16 16" aria-hidden="true">
    <g className="curva-forma" data-grupo={grupo} data-hueco={hueco || undefined}>
      <Forma grupo={grupo} r={5.5} />
    </g>
  </svg>
);

const R_FUERTE = 6.5;
const R_TENUE = 4;
/** Cuán cerca tiene que estar el puntero: 28 px de diámetro. */
const ALCANCE = 14;

export type Medir = (texto: string, fuerte: boolean) => number;

/** El gráfico solo, para un ancho dado (`medir` y `letra` salen del CSS ya aplicado; sin ellos, una estimación). */
export function GraficoCurva({ puntos, frontera, ancho, medir, letra = 12, abierto = null }: { puntos: PuntoCurva[]; frontera: PuntoCurva[]; ancho: number; medir?: Medir; letra?: number; /** Un punto con el tooltip ya abierto (capturas: sin mouse ni foco). */ abierto?: string | null }) {
  const [sobre, setSobre] = useState<string | null>(abierto);
  const [foco, setFoco] = useState<string | null>(null);
  const nodos = useRef(new Map<string, SVGGElement>());

  const alto = Math.round(Math.max(340, Math.min(500, ancho * 0.6)));
  const m = { izq: Math.round(letra * 2.6), der: 12, arriba: 12, abajo: Math.round(letra * 3.8) };
  const e = escalas(puntos.map((p) => p.costo * 100), puntos.map((p) => p.inteligencia), ancho, alto, m);
  const xy = (p: PuntoCurva) => [e.x(p.costo * 100), e.y(p.inteligencia)] as const;
  const enLinea = new Set(frontera.map((p) => p.id));
  // El mejor de cada grupo también va grande y con rótulo.
  const mejores = GRUPOS.map((g) => puntos.filter((p) => p.grupo === g).sort((a, b) => b.inteligencia - a.inteligencia || a.costo - b.costo)[0]).filter((p): p is PuntoCurva => !!p && !enLinea.has(p.id));
  const fuertes = new Set([...enLinea, ...mejores.map((p) => p.id)]);
  const linea = frontera.map(xy);

  const circulos: Circulo[] = puntos.map((p) => ({ x: xy(p)[0], y: xy(p)[1], r: fuertes.has(p.id) ? R_FUERTE : R_TENUE, fuerte: fuertes.has(p.id) }));
  // Ni sobre los números del eje ni fuera del dibujo.
  const limites: Caja = { x: m.izq, y: 0, w: ancho - m.izq - 2, h: alto - m.abajo - 4 };
  const ancha = medir ?? ((s: string, fuerte: boolean) => s.length * letra * (fuerte ? 0.62 : 0.56));
  const puestos: Caja[] = [];
  const rotulos: { p: PuntoCurva; caja: Caja; nombre: string; effort: string }[] = [];
  const rotular = (p: PuntoCurva, conNombre: boolean) => {
    const nombre = conNombre || !p.effort ? p.modelo : "";
    const w = (nombre ? ancha(nombre, true) : 0) + (p.effort ? ancha(nombre ? ` ${p.effort}` : p.effort, false) : 0) + 2;
    const lados: Lado[] = nombre
      ? ["izq", "arribaIzq", "arriba", "der", "abajoDer", "arribaDer", "abajo", "abajoIzq"]
      : ["arriba", "abajoDer", "arribaIzq", "der", "izq", "abajo", "arribaDer", "abajoIzq"];
    const [x, y] = xy(p);
    const caja = ubicarRotulo({ x, y, r: R_FUERTE, w, h: Math.round(letra * 1.25), lados }, puestos, circulos, linea, limites);
    if (!caja) return false;
    puestos.push(caja);
    rotulos.push({ p, caja, nombre, effort: p.effort });
    return true;
  };
  // En la línea, dos puntos seguidos del mismo modelo: el segundo dice sólo el esfuerzo (si el nombre ya salió).
  let nombrado: string | null = null;
  frontera.forEach((p, i) => {
    if (frontera[i - 1]?.modelo !== p.modelo) nombrado = null;
    if (rotular(p, nombrado !== p.modelo)) nombrado = p.modelo;
  });
  for (const p of mejores) rotular(p, true);

  const tabulable = puntos.some((p) => p.id === foco) ? foco : (frontera[0]?.id ?? puntos[0]?.id);
  const activo = puntos.find((p) => p.id === sobre) ?? null;

  const mover = (ev: PointerEvent<SVGSVGElement>) => {
    const b = ev.currentTarget.getBoundingClientRect();
    const escala = b.width ? ancho / b.width : 1;
    const px = (ev.clientX - b.left) * escala;
    const py = (ev.clientY - b.top) * escala;
    let mejor: string | null = null;
    let d = ALCANCE;
    for (const p of puntos) {
      const [x, y] = xy(p);
      const dist = Math.hypot(x - px, y - py) - (fuertes.has(p.id) ? 2 : 0);
      if (dist <= d) {
        d = dist;
        mejor = p.id;
      }
    }
    setSobre(mejor);
  };
  const teclas = (ev: KeyboardEvent) => {
    if (ev.key === "Escape") return setSobre(null);
    const i = puntos.findIndex((p) => p.id === tabulable);
    const j = ev.key === "ArrowRight" || ev.key === "ArrowUp" ? i + 1 : ev.key === "ArrowLeft" || ev.key === "ArrowDown" ? i - 1 : ev.key === "Home" ? 0 : ev.key === "End" ? puntos.length - 1 : null;
    if (j === null) return;
    ev.preventDefault();
    const p = puntos[Math.max(0, Math.min(puntos.length - 1, j))];
    if (p) nodos.current.get(p.id)?.focus();
  };

  // Los tenues abajo, la línea, y los grandes arriba.
  const punto = (p: PuntoCurva) => {
    const [x, y] = xy(p);
    const fuerte = fuertes.has(p.id);
    return (
      <g
        key={p.id}
        ref={(n) => void (n ? nodos.current.set(p.id, n) : nodos.current.delete(p.id))}
        className="curva-forma curva-punto"
        data-id={p.id}
        data-grupo={p.grupo}
        data-fuerte={fuerte || undefined}
        data-hueco={p.base === "api" || undefined}
        data-frontera={enLinea.has(p.id) || undefined}
        transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}
        role="img"
        aria-label={`${nombreDe(p)}, ${p.empresa}. ${detalleDe(p, frontera).join(". ")}`}
        tabIndex={p.id === tabulable ? 0 : -1}
        onFocus={() => {
          setFoco(p.id);
          setSobre(p.id);
        }}
        onBlur={() => setSobre(null)}
      >
        <circle className="curva-foco" r={ALCANCE - 2} />
        <Forma grupo={p.grupo} r={fuerte ? R_FUERTE : R_TENUE} />
      </g>
    );
  };

  const anchoTip = Math.min(272, ancho - 8);
  const tip = activo ? { x: xy(activo)[0], y: xy(activo)[1] } : null;
  return (
    <div className="curva-plano" style={{ height: alto }}>
      <svg className="curva-svg" width={ancho} height={alto} viewBox={`0 0 ${ancho} ${alto}`} role="group" aria-label={t("curva.graficoAria")} onPointerMove={mover} onPointerLeave={() => setSobre(null)} onKeyDown={teclas}>
        <g className="curva-ejes" aria-hidden="true">
          {e.marcasY.map((i) => (
            <g key={i}>
              <line x1={m.izq} x2={ancho - m.der} y1={e.y(i)} y2={e.y(i)} />
              <text x={m.izq - 8} y={e.y(i)} textAnchor="end" dominantBaseline="central">
                {i}
              </text>
            </g>
          ))}
          {e.marcasX.map((c) => (
            <text key={c} x={e.x(c)} y={alto - m.abajo + letra * 1.6} textAnchor="middle">
              {numero(c, 1)} ¢
            </text>
          ))}
          <text x={(m.izq + ancho - m.der) / 2} y={alto - 4} textAnchor="middle">
            {t("curva.ejeX")}
          </text>
        </g>
        {puntos.filter((p) => !fuertes.has(p.id)).map(punto)}
        {linea.length > 1 ? <polyline className="curva-linea" points={linea.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} aria-hidden="true" /> : null}
        {puntos.filter((p) => fuertes.has(p.id)).map(punto)}
        <g className="curva-rotulos" aria-hidden="true">
          {rotulos.map(({ p, caja, nombre, effort }) => (
            <text key={p.id} data-rotulo={p.id} x={caja.x + 1} y={caja.y + caja.h / 2} dominantBaseline="central">
              {nombre ? <tspan className="curva-rot-m">{nombre}</tspan> : null}
              {effort ? <tspan className="curva-rot-e">{nombre ? ` ${effort}` : effort}</tspan> : null}
            </text>
          ))}
        </g>
      </svg>
      {activo && tip ? (
        <div className="curva-tip" role="tooltip" style={{ width: anchoTip, left: Math.max(4, Math.min(ancho - anchoTip - 4, tip.x - anchoTip / 2)), ...(tip.y > alto * 0.5 ? { bottom: alto - tip.y + 14 } : { top: tip.y + 14 }) }}>
          <strong>{nombreDe(activo)}</strong>
          <span className="curva-tip-e">{activo.empresa}</span>
          {detalleDe(activo, frontera).map((l) => (
            <span key={l}>{l}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
