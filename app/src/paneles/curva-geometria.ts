// La geometría del gráfico «Qué modelo conviene»: escalas (costo logarítmico, inteligencia lineal), marcas de los ejes y dónde va cada
// rótulo sin pisar a otro ni salirse. Puro: lo prueba tests/curva-modelos.test.ts.

export type Margenes = { izq: number; der: number; arriba: number; abajo: number };
export type Escalas = { x: (costo: number) => number; y: (inteligencia: number) => number; marcasX: number[]; marcasY: number[] };

/** `costos` en la unidad que se rotula (centavos). El aire de la izquierda deja lugar al rótulo del primer punto. */
export function escalas(costos: number[], inteligencias: number[], ancho: number, alto: number, m: Margenes): Escalas {
  const min = costos.length ? Math.min(...costos) : 1;
  const max = costos.length ? Math.max(...costos) : 10;
  const x0 = Math.log10(min * 0.45);
  const x1 = Math.log10(max * 1.4);
  const tope = Math.max(10, Math.ceil(((inteligencias.length ? Math.max(...inteligencias) : 0) + 4) / 10) * 10);
  const x = (c: number) => m.izq + ((Math.log10(c) - x0) / (x1 - x0)) * (ancho - m.izq - m.der);
  const y = (i: number) => alto - m.abajo - (i / tope) * (alto - m.arriba - m.abajo);
  // Marcas 1-2-5 por década; en angosto, sólo las que no se enciman (primero las potencias de 10).
  const todas: number[] = [];
  for (let e = Math.floor(x0); e <= Math.ceil(x1); e++) for (const k of [1, 2, 5]) todas.push(Number((k * 10 ** e).toPrecision(1)));
  const dentro = todas.filter((v) => Math.log10(v) >= x0 && Math.log10(v) <= x1);
  const marcasX: number[] = [];
  const primeraCifra = (v: number) => Number(v.toExponential()[0]);
  for (const v of [...dentro].sort((a, b) => primeraCifra(a) - primeraCifra(b) || a - b)) if (marcasX.every((u) => Math.abs(x(u) - x(v)) >= 46)) marcasX.push(v);
  const marcasY: number[] = [];
  for (let i = 0; i <= tope; i += 10) marcasY.push(i);
  return { x, y, marcasX: marcasX.sort((a, b) => a - b), marcasY };
}

export type Caja = { x: number; y: number; w: number; h: number };
export type Circulo = { x: number; y: number; r: number; /** De los grandes (la frontera y los mejores): un rótulo nunca los tapa. */ fuerte: boolean };
export type Lado = "arriba" | "izq" | "der" | "abajo" | "arribaIzq" | "arribaDer" | "abajoIzq" | "abajoDer";
export type Rotulo = { x: number; y: number; r: number; w: number; h: number; lados: readonly Lado[] };

export function cajaDe(p: { x: number; y: number; r: number }, w: number, h: number, lado: Lado): Caja {
  const d = p.r + 5;
  const izq = lado === "izq" || lado === "arribaIzq" || lado === "abajoIzq";
  const der = lado === "der" || lado === "arribaDer" || lado === "abajoDer";
  const x = lado === "izq" ? p.x - d - w : lado === "der" ? p.x + d : izq ? p.x - w : der ? p.x : p.x - w / 2;
  const y = lado === "izq" || lado === "der" ? p.y - h / 2 : lado.startsWith("arriba") ? p.y - d - h : p.y + d;
  return { x, y, w, h };
}

export const seSolapan = (a: Caja, b: Caja, aire = 2) => a.x < b.x + b.w + aire && b.x < a.x + a.w + aire && a.y < b.y + b.h + aire && b.y < a.y + a.h + aire;

const tocaCirculo = (c: Caja, p: Circulo) => Math.hypot(p.x - Math.max(c.x, Math.min(p.x, c.x + c.w)), p.y - Math.max(c.y, Math.min(p.y, c.y + c.h))) < p.r + 1;

/** ¿El tramo a→b pasa por dentro de la caja? (recorte de Liang-Barsky). */
export function cruza(c: Caja, a: readonly [number, number], b: readonly [number, number]): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  for (const [p, q] of [[-dx, a[0] - c.x], [dx, c.x + c.w - a[0]], [-dy, a[1] - c.y], [dy, c.y + c.h - a[1]]] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/**
 * El rótulo va en el primer lado libre: dentro de los límites, sin tocar otro rótulo ni un punto grande, sin que lo cruce la línea y,
 * de ser posible, sin tapar puntos tenues. Si no entra en ninguno, no sale (queda el tooltip).
 */
export function ubicarRotulo(r: Rotulo, puestos: readonly Caja[], puntos: readonly Circulo[], linea: readonly (readonly [number, number])[], limites: Caja): Caja | null {
  const libres = r.lados
    .map((l) => cajaDe(r, r.w, r.h, l))
    .filter((c) => c.x >= limites.x && c.y >= limites.y && c.x + c.w <= limites.x + limites.w && c.y + c.h <= limites.y + limites.h)
    .filter((c) => !puestos.some((o) => seSolapan(c, o)) && !puntos.some((p) => p.fuerte && tocaCirculo(c, p)))
    .filter((c) => !linea.some((p, i) => i > 0 && cruza(c, linea[i - 1]!, p)));
  // Entre los libres, el que menos puntos tenues tapa (a igual cantidad, el lado preferido).
  const tapados = (c: Caja) => puntos.filter((p) => !p.fuerte && tocaCirculo(c, p)).length;
  return libres.map((c) => [c, tapados(c)] as const).sort((a, b) => a[1] - b[1])[0]?.[0] ?? null;
}
