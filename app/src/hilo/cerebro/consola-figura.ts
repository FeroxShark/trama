// La consola de cada logo, lo puro (sin DOM ni React): las partes del logo (o del cerebro) viajan y arman el signo «>», la marca
// queda de cursor y arriba suben renglones. Misma caja de 100×100 y mismas dos capas que figura.ts (`color` de la marca y `tinta`
// del tema). El tilde y la cruz van aparte, sólo como transparencia: la ventana los pinta con los tokens del tema.
import { cinta, colorPieza, conColor, cuadroEntra, ENTRA as ENTRA_CEREBRO, f, GROSOR, lerp, logoReal, mascara, mix, parte, partesLogo, piezasCerebro, polar, repartir, sirve, suave, tira, TINTA, tope, trazo, type Cuadro, type Datos, type Marca, type P, type Parte, type Tam } from "./figura.ts";

export const ENTRA = 9; // cuadros de logo a consola (0,72 s); para volver se pasan al revés
export const LINEAS = 30; // cuadros del ciclo de los renglones (2,4 s)

export type Capas<T = string | null> = { color: T; tinta: T };
export type Consola = { ent: Capas; entc: Capas; base: Capas; cursor: Capas; lineas: Capas };

type Tres = [P, P, P];
/** El «>»: arriba, vértice y abajo. En miniatura ocupa toda la altura: no hay renglones. */
export const SIGNO: Record<Tam, Tres> = { grande: [[10, 45], [39, 66.5], [10, 88]], chico: [[10, 41], [43, 66], [10, 91]], mini: [[15, 15], [48, 50], [15, 85]] };
/** Dónde va el cursor (centro y lado de la marca); ahí mismo quedan el tilde y la cruz. */
export const CURSOR: Record<Tam, { c: P; l: number }> = { grande: { c: [70, 69], l: 34 }, chico: { c: [73, 65], l: 40 }, mini: { c: [76, 66], l: 40 } };
const ANCHO: Record<Tam, number> = { grande: 10, chico: 14, mini: 22 };

export type Parteada = Parte & { color: string };
const NADA: Cuadro = { color: "", tinta: "" };
/** Lo de la marca va a `color` o a `tinta` según la marca. */
const capa = (marca: Marca, d: string): Cuadro => (conColor(marca) ? { color: d, tinta: "" } : { color: "", tinta: d });
const sumar = (...cs: Cuadro[]): Cuadro => ({ color: cs.map((c) => c.color).join(""), tinta: cs.map((c) => c.tinta).join("") });
const conOpacidad = (c: Cuadro, op: number): Cuadro => {
  const g = (d: string) => (d && op > 0.01 ? (op < 0.99 ? `<g opacity="${f(op)}">${d}</g>` : d) : "");
  return { color: g(c.color), tinta: g(c.tinta) };
};

const google = (datos: Datos) => datos.google.map(([c]) => c) as [string, string, string, string]; // arriba, derecha, izquierda, abajo
/** El color parejo de la marca (Gemini, el del medio de su degradé: en una raya chica el degradé no se ve). */
function liso(marca: Marca, datos: Datos): string {
  if (marca === "claude") return datos.naranja;
  if (marca === "gemini") return datos.degrade[Math.floor(datos.degrade.length / 2)]![1];
  if (marca === "agy") return google(datos)[1];
  return TINTA;
}

const punto = (p: P, r: number, c: string) => `<circle cx="${f(p[0])}" cy="${f(p[1])}" r="${f(r)}" fill="${c}"/>`;
const linea = (pts: P[], c: string, w: number, punta = "round", codo = "round") =>
  `<polyline fill="none" stroke="${c}" stroke-width="${f(w)}" stroke-linecap="${punta}" stroke-linejoin="${codo}" points="${pts.map((p) => p.map(f).join(",")).join(" ")}"/>`;
const bloque = (x: number, y: number, w: number, h: number, rx: number, c: string) => `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(rx)}" fill="${c}"/>`;
const forma = (d: string, c: string) => `<path fill="${c}" d="${d}"/>`;

/** El signo «>» de cada marca, hecho como está hecho su logo. */
export function signo(marca: Marca, tam: Tam, datos: Datos, id = "c"): Cuadro {
  const [a, v, b] = SIGNO[tam];
  const w = ANCHO[tam];
  const c = marca === "gemini" ? "url(#G)" : liso(marca, datos);
  const d = (): string => {
    if (marca === "claude") {
      // dos rayos: angostos donde se cruzan, gordos en la punta
      const gordo = tam === "mini" ? 1.2 : 1.55;
      const rayo = (p: P) => forma(cinta(repartir([p, v], 12), (u) => w * (gordo - (gordo - 1) * u - (tam === "mini" ? 0 : 0.15) * Math.sin(Math.PI * u))), c);
      return rayo(a) + rayo(b) + punto(v, w * 0.52, c);
    }
    if (marca === "gemini") {
      // en miniatura, dos puntas de la estrella: finas afuera y gordas donde se juntan
      if (tam === "mini") return [a, b].map((p) => forma(cinta(repartir([p, v], 12), (u) => w * (0.35 + 0.85 * u)), c)).join("") + punto(v, w * 0.6, c);
      // el lado cóncavo de la estrella, en punta
      const k = w * 0.95;
      return forma(
        `M${a[0] - 3} ${a[1] - 3}Q${v[0] - 8} ${v[1] - k * 1.5} ${v[0] + k * 0.7} ${v[1]}Q${v[0] - 8} ${v[1] + k * 1.5} ${b[0] - 3} ${b[1] + 3}Q${v[0] - k * 1.6} ${v[1] + k * 0.5} ${v[0] - k * 1.4} ${v[1]}Q${v[0] - k * 1.6} ${v[1] - k * 0.5} ${a[0] - 3} ${a[1] - 3}Z`,
        c,
      );
    }
    if (marca === "gpt") {
      // una cinta hueca, como los lazos del nudo; en miniatura, llena
      if (tam === "mini") return linea([a, v, b], c, w);
      const h = tam === "grande" ? 14 : 15;
      return `<path ${trazo(c, tam === "grande" ? 5.4 : 8)} d="M${a[0]} ${a[1] - 2}L${v[0] + 4} ${v[1]}L${b[0]} ${b[1] + 2}L${b[0] - 3} ${b[1] - h + 2}L${v[0] - h} ${v[1]}L${a[0] - 3} ${a[1] + h - 2}Z"/>`;
    }
    // Grok: la barra de su G, recta y con el codo
    if (marca === "grok") return linea([a, v, b], c, w * 0.82, "butt", "miter") + (tam === "mini" ? "" : linea([[v[0] + 2, v[1]], [v[0] - 14, v[1]]], c, w * 0.82, "butt"));
    if (marca === "opencode") {
      // escalera de cuadrados
      const s = tam === "grande" ? 12 : tam === "chico" ? 18 : 23;
      const n = tam === "chico" ? 3 : 5;
      return Array.from({ length: n }, (_, i) => {
        const t = i / (n - 1);
        const p = t <= 0.5 ? mix(a, v, t * 2) : mix(v, b, t * 2 - 1);
        return bloque(p[0] - s / 2, p[1] - s / 2, s, s, 0, c);
      }).join("");
    }
    if (marca === "local") {
      // un circuito: líneas con un nodo en cada vértice (hueco sólo en el grande)
      const r = w * (tam === "mini" ? 0.64 : 0.82);
      const nodos = [a, v, b].map((p) => punto(p, r, c)).join("");
      const todo = linea([a, v, b], c, w * 0.6) + nodos;
      if (tam !== "grande") return todo;
      return `${mascara(id + "n", [a, v, b].map((p) => punto(p, w * 0.32, "#000")).join(""))}<g mask="url(#${id}n)">${todo}</g>`;
    }
    // la llama: trazo redondo, como su contorno (la cara va en el cursor)
    if (marca === "ollama") return linea([a, v, b], c, w * 0.74);
    // DeepSeek Harness: el «>» de su marco, de puntas rectas
    if (marca === "dsh") return linea([a, v, b], c, w * (tam === "mini" ? 0.8 : 0.7), "square", "round");
    // Antigravity: los cuatro colores de la G
    const [arriba, der, izq, abajo] = google(datos);
    const [p, q] = [mix(a, v, 0.55), mix(v, b, 0.45)];
    return linea([a, p], arriba, w) + linea([q, b], abajo, w) + linea([p, v], der, w, "butt") + linea([v, q], izq, w, "butt") + punto(v, w / 2, der);
  };
  return capa(marca, d());
}

/** La marca en pocos trazos y gruesos (la de 22 px), centrada en `c` con radio `r`. */
function glifo(marca: Exclude<Marca, "agy">, [x, y]: P, r: number, c: string): string {
  const en = (g: number, k = 1): P => [x + r * k * Math.cos((g * Math.PI) / 180), y + r * k * Math.sin((g * Math.PI) / 180)];
  const hexagono = (k: number) => [-90, -30, 30, 90, 150, 210, -90, -30].map((g) => en(g, k));
  if (marca === "claude") return [0, 45, 90, 135, 180, 225, 270, 315].map((g) => linea([en(g, 0.1), en(g)], c, r * 0.3)).join("");
  if (marca === "gemini") return forma(estrella(x, y, r * 1.12, r * 1.12), c);
  if (marca === "gpt") {
    const h = hexagono(0.86);
    return linea(h, c, r * 0.36) + [0, 2, 4].map((i) => linea([h[i]!, mix(h[(i + 2) % 6]!, h[i]!, 0.45)], c, r * 0.2)).join("");
  }
  if (marca === "grok") return linea(Array.from({ length: 19 }, (_, i) => en(20 + i * 17.2, 0.84)), c, r * 0.34) + linea([[x - r * 0.05, y + r * 0.04], [x + r * 0.84, y + r * 0.04]], c, r * 0.34);
  if (marca === "opencode")
    return `<rect fill="none" stroke="${c}" stroke-width="${f(r * 0.34)}" x="${f(x - r * 0.82)}" y="${f(y - r * 0.82)}" width="${f(r * 1.64)}" height="${f(r * 1.64)}"/>` + bloque(x - r * 0.28, y - r * 0.28, r * 0.56, r * 0.56, 0, c);
  if (marca === "local") return linea(hexagono(0.92), c, r * 0.28) + punto([x, y], r * 0.3, c);
  if (marca === "ollama") {
    const orejas = [-0.45, 0.45].map((k) => linea([[x + r * k, y - r * 0.25], [x + r * k, y - r]], c, r * 0.3)).join("");
    const cabeza = `<path ${trazo(c, f(r * 0.3))} d="M${f(x - r * 0.72)} ${f(y + r)}V${f(y + r * 0.2)}C${f(x - r * 0.72)} ${f(y - r * 0.65)} ${f(x + r * 0.72)} ${f(y - r * 0.65)} ${f(x + r * 0.72)} ${f(y + r * 0.2)}V${f(y + r)}"/>`;
    return orejas + cabeza + punto([x - r * 0.25, y + r * 0.25], r * 0.12, c) + punto([x + r * 0.25, y + r * 0.25], r * 0.12, c);
  }
  return `<rect ${trazo(c, f(r * 0.24))} x="${f(x - r)}" y="${f(y - r * 0.86)}" width="${f(r * 2)}" height="${f(r * 1.72)}" rx="${f(r * 0.4)}"/>` + linea([[x - r * 0.5, y - r * 0.35], [x - r * 0.1, y], [x - r * 0.5, y + r * 0.35]], c, r * 0.24) + linea([[x + r * 0.1, y + r * 0.35], [x + r * 0.55, y + r * 0.35]], c, r * 0.24);
}
/** La estrella de Gemini, con los lados cóncavos. */
const estrella = (x: number, y: number, rx: number, ry: number) =>
  `M${f(x)} ${f(y - ry)}Q${f(x + rx * 0.13)} ${f(y - ry * 0.13)} ${f(x + rx)} ${f(y)}Q${f(x + rx * 0.13)} ${f(y + ry * 0.13)} ${f(x)} ${f(y + ry)}Q${f(x - rx * 0.13)} ${f(y + ry * 0.13)} ${f(x - rx)} ${f(y)}Q${f(x - rx * 0.13)} ${f(y - ry * 0.13)} ${f(x)} ${f(y - ry)}Z`;

/** El cursor en miniatura: un bloque grueso al pie, con la silueta de la marca. A 16 px la marca entera no se lee. */
function cursorMini(marca: Marca, datos: Datos): string {
  const c = liso(marca, datos);
  const [x, y, w, h] = [57, 71, 41, 24];
  if (marca === "claude") return bloque(x, y, w, h, h / 2, c);
  // un rayo de la estrella, acostado: puntas en los dos extremos
  if (marca === "gemini") return forma(`M${x} ${y + h / 2}Q${x + w / 2} ${y - 7} ${x + w} ${y + h / 2}Q${x + w / 2} ${y + h + 7} ${x} ${y + h / 2}Z`, "url(#G)");
  if (marca === "agy") {
    const [, der, izq, abajo] = google(datos);
    return bloque(x, y, w / 3, h, 0, izq) + bloque(x + w / 3, y, w / 3, h, 0, abajo) + bloque(x + (2 * w) / 3, y, w / 3, h, 0, der);
  }
  if (marca === "gpt") return forma(`M${x} ${y + h / 2}L${x + 10} ${y - 4}H${x + w - 10}L${x + w} ${y + h / 2}L${x + w - 10} ${y + h}H${x + 10}Z`, c); // hexágono
  if (marca === "grok") return forma(`M${x + 12} ${y - 2}H${x + w}L${x + w - 12} ${y + h}H${x}Z`, c); // inclinado
  if (marca === "opencode") return `<rect fill="none" stroke="${c}" stroke-width="11" x="${x + 6}" y="${y - 20}" width="${w - 12}" height="${h + 14}"/>`; // el bloque hueco
  if (marca === "local") return punto([x + 9, y + 10], 12, c) + punto([x + w - 9, y + 10], 12, c); // dos nodos
  if (marca === "ollama") return bloque(x + 2, y - 8, w - 4, h + 8, 10, c) + bloque(x + 6, y - 26, 10, 24, 5, c) + bloque(x + w - 16, y - 26, 10, 24, 5, c); // la llama
  return bloque(x, y + 8, w, h - 8, 0, c); // DeepSeek Harness: el «_»
}

/** El cursor: la marca apoyada en su guion (en miniatura, sólo el bloque). */
export function cursor(marca: Marca, tam: Tam, datos: Datos, id = "c"): Cuadro {
  if (tam === "mini") return capa(marca, cursorMini(marca, datos));
  const { c, l } = CURSOR[tam];
  const [x, y, w, h] = tam === "grande" ? [53, 90, 35, 6] : [53, 89, 41, 9];
  const guion = capa(marca, bloque(x, y, w, h, 3, liso(marca, datos)));
  if (marca === "agy") {
    // la G de Google en pocos trazos; en el grande, con la insignia de Claude
    const [arriba, der, izq, abajo] = google(datos);
    const r = l * (tam === "grande" ? 0.48 : 0.46);
    const enArco = (g: number): P => {
      const [x, y] = polar(g, r * 0.82);
      return [c[0] + x - 50, c[1] + y - 50];
    };
    const tramo = (a: number, b: number, col: string) => linea(Array.from({ length: 13 }, (_, i) => enArco(lerp(a, b, i / 12))), col, r * 0.46, "butt");
    const g = tramo(-145, -40, arriba) + tramo(0, 48, der) + tramo(48, 142, abajo) + tramo(142, 217, izq) + linea([c, [c[0] + r, c[1]]], der, r * 0.42, "butt");
    if (tam !== "grande") return sumar({ color: g, tinta: "" }, guion);
    const [sx, sy, sr] = [c[0] + 16, c[1] + 11, 8];
    const claude = `<svg x="${f(sx - sr * 0.72)}" y="${f(sy - sr * 0.72)}" width="${f(sr * 1.44)}" height="${f(sr * 1.44)}" viewBox="0 0 24 24"><path fill="#000" d="${datos.claude}"/></svg>`;
    const sello = `${mascara(id + "s", claude)}<circle mask="url(#${id}s)" cx="${sx}" cy="${sy}" r="${sr}" fill="${TINTA}"/>`;
    const conHueco = `${mascara(id + "h", punto([sx, sy], sr + 2, "#000"))}<g mask="url(#${id}h)">${g}</g>`;
    return sumar({ color: conHueco, tinta: sello }, guion);
  }
  return sumar(tam === "grande" ? logoReal(marca, datos, id, l, c[0], c[1]) : capa(marca, glifo(marca, c, l * 0.46, marca === "gemini" ? "url(#G)" : liso(marca, datos))), guion);
}

/** Un cuadro de los renglones que suben (en miniatura no hay). Los anchos se repiten cada tres lugares: el ciclo cierra. */
export function renglones(marca: Marca, tam: Tam, datos: Datos, i: number): Cuadro {
  if (tam === "mini") return NADA;
  const n = tam === "grande" ? 3 : 2;
  const agy = marca === "agy" ? google(datos) : null;
  const colores = agy ? [agy[1], agy[3], agy[2]] : null;
  const anchos = [58, 82, 42];
  const h = tam === "grande" ? 6.4 : 8.6;
  const fase = (i / LINEAS) * 3; // en lugares
  let d = "";
  for (let k = 0; k < 3; k++) {
    const lugar = (k + fase) % 3; // 0 = abajo
    if (lugar >= n) continue;
    const y = n === 3 ? 30.5 - lugar * 10 : 24 - lugar * 12; // nunca pasa del borde de arriba
    const op = Math.min(1, 0.25 + lugar * 3) * Math.min(1, (n - lugar) * 1.15);
    d += `<rect x="9" y="${f(y)}" width="${anchos[k]}" height="${h}" rx="${f(h / 2)}" fill="${colores ? colores[k] : liso(marca, datos)}" opacity="${f(0.62 * op)}"/>`;
  }
  return capa(marca, d);
}

/** El tilde o la cruz, donde estaba el cursor. La forma los distingue; el color lo pone el tema. */
export function resultado(tam: Tam, bien: boolean): string {
  const { c, l } = CURSOR[tam];
  const s = l / 34;
  const w = tam === "grande" ? 9.5 : tam === "chico" ? 13 : 15;
  const p = (x: number, y: number): P => [c[0] + x * s, c[1] + y * s];
  const d =
    tam === "mini"
      ? bien
        ? linea([[60, 66], [71, 80], [91, 52]], TINTA, w)
        : linea([[62, 52], [90, 80]], TINTA, w) + linea([[90, 52], [62, 80]], TINTA, w)
      : bien
        ? linea([p(-15, 1), p(-4, 13), p(17, -12)], TINTA, w)
        : linea([p(-12, -12), p(12, 12)], TINTA, w) + linea([p(12, -12), p(-12, 12)], TINTA, w);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">${d}</svg>`;
}

// ---------- el viaje: las partes de un dibujo se mueven y son las del otro ----------
export function partesDelLogo(marca: Marca, datos: Datos): Parteada[] {
  return partesLogo(marca).map((s) => {
    const c = s.p[14]!;
    return { ...s, color: colorPieza(marca, Math.atan2(c[1] - 50, c[0] - 50), datos) };
  });
}
export const partesDelCerebro = (marca: Marca, tam: Tam, datos: Datos): Parteada[] =>
  piezasCerebro(marca)
    .filter((_, i) => sirve(i, tam))
    .map((z) => ({ p: z.p, w: () => GROSOR[tam], color: colorPieza(marca, z.ang, datos) }));
export function partesDeLaConsola(marca: Marca, tam: Tam, datos: Datos): Parteada[] {
  const [a, v, b] = SIGNO[tam];
  const { c, l } = CURSOR[tam];
  const w = ANCHO[tam];
  const col = (i: number) => (marca === "agy" ? google(datos)[i]! : marca === "gemini" ? "url(#G)" : liso(marca, datos));
  const trozo = (p: P, q: P, color: string): Parteada => ({ ...parte([p, q], () => w), color });
  const pie: [P, P] = tam === "mini" ? [[64, 83], [90, 83]] : [[c[0] - l * 0.3, c[1]], [c[0] + l * 0.3, c[1]]];
  return [
    trozo(a, mix(a, v, 0.5), col(0)),
    trozo(mix(a, v, 0.5), v, col(1)),
    trozo(v, mix(v, b, 0.5), col(2)),
    trozo(mix(v, b, 0.5), b, col(3)),
    trozo(pie[0], pie[1], col(1)),
    trozo(tam === "mini" ? pie[0] : [c[0], c[1] - l * 0.3], tam === "mini" ? pie[1] : [c[0], c[1] + l * 0.3], col(1)),
  ];
}
const porAngulo = (l: Parteada[]) => [...l].sort((a, b) => Math.atan2(a.p[12]![1] - 50, a.p[12]![0] - 50) - Math.atan2(b.p[12]![1] - 50, b.p[12]![0] - 50));
export function viaje(desde: Parteada[], hacia: Parteada[], e: number): string {
  const [a, b] = [porAngulo(desde), porAngulo(hacia)];
  const n = Math.max(a.length, b.length);
  let d = "";
  for (let i = 0; i < n; i++) {
    const s = a[Math.floor((i * a.length) / n)]!;
    const t = b[Math.floor((i * b.length) / n)]!;
    const p = s.p.map((q, j) => mix(q, t.p[j]!, suave(tope(e * (1 + 0.16 * Math.sin((Math.PI * j) / 23))))));
    d += forma(cinta(p, (u) => lerp(s.w(u), t.w(u), e)), e < 0.5 ? s.color : t.color);
  }
  return d;
}

export type Desde = "logo" | "cerebro";
/** Un cuadro del paso a consola: el 0 es el logo (o el cerebro) y el último, el signo con su cursor. */
export function cuadroConsola(marca: Marca, tam: Tam, datos: Datos, i: number, desde: Desde = "logo"): Cuadro {
  const id = `${desde === "logo" ? "k" : "q"}${i}`;
  // el cerebro trae sus propios ids: en una tira se repetirían de un cuadro al otro
  const propios = (d: string) => d.replace(/(id="|url\(#)(?=e\d)/g, `$1${id}`);
  const cerebro = (): Cuadro => {
    const c = cuadroEntra(marca, tam, datos, ENTRA_CEREBRO - 1);
    return i === 0 ? c : { color: propios(c.color), tinta: propios(c.tinta) };
  };
  const origen = () => (desde === "logo" ? logoReal(marca, datos, id) : cerebro());
  if (i === 0) return origen();
  const fin = () => sumar(signo(marca, tam, datos, id), cursor(marca, tam, datos, id));
  if (i === ENTRA - 1) return fin();
  const e = suave(i / (ENTRA - 1));
  const partes = desde === "logo" ? partesDelLogo(marca, datos) : partesDelCerebro(marca, tam, datos);
  return sumar(
    conOpacidad(origen(), 1 - tope(e / 0.3)),
    conOpacidad(capa(marca, viaje(partes, partesDeLaConsola(marca, tam, datos), e)), tope(e / 0.18) * (1 - tope((e - 0.66) / 0.3))),
    conOpacidad(fin(), tope((e - 0.62) / 0.3)),
  );
}

/** Todo lo de una empresa en un tamaño. */
export function dibujarConsola(marca: Marca, tam: Tam, datos: Datos): Consola {
  const tiras = (cs: Cuadro[]): Capas => ({ color: tira(cs.map((c) => c.color), datos), tinta: tira(cs.map((c) => c.tinta), datos) });
  const veces = (n: number, de: (i: number) => Cuadro) => tiras(Array.from({ length: n }, (_, i) => de(i)));
  return {
    ent: veces(ENTRA, (i) => cuadroConsola(marca, tam, datos, i)),
    entc: veces(ENTRA, (i) => cuadroConsola(marca, tam, datos, i, "cerebro")),
    base: tiras([signo(marca, tam, datos)]),
    cursor: tiras([cursor(marca, tam, datos)]),
    lineas: veces(LINEAS, (i) => renglones(marca, tam, datos, i)),
  };
}
