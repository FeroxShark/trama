// El cerebro de cada logo, lo puro (sin DOM ni React): las partes del logo se curvan y son los pliegues. Todo se dibuja en una caja
// de 100×100 y sale como tiras de cuadros (un SVG ancho que la ventana sólo corre con `transform`, un cuadro cada 80 ms).
// Los trazos y colores reales de cada logo entran por parámetro (`Datos`, de src/hilo/Logos.tsx): acá no se copian.
//
// Cada tira puede tener dos capas:
//   `color`  lo que lleva los colores de la marca (Claude, Gemini, la «G» de Google);
//   `tinta`  lo que sigue el color del texto del tema: la ventana usa sólo su transparencia, como máscara.
// Los huecos (donde va la marca chica) son máscaras y nunca un color de fondo: se ve lo que haya detrás, en cualquier tema.

export const ENTRA = 14; // cuadros de logo a cerebro (1,12 s)
export const VIDA = 48; // cuadros del ciclo pensando (3,84 s)

export type Marca = "claude" | "gemini" | "agy" | "gpt" | "grok" | "opencode" | "local" | "ollama" | "dsh";
export type Tam = "grande" | "chico" | "mini";
export type Datos = {
  claude: string;
  gemini: string;
  gpt: string;
  /** La «G» de Google: color y trazo de cada parte, en el orden arriba, derecha, izquierda, abajo. */
  google: [string, string][];
  naranja: string;
  degrade: [string, string][];
};
export type Tiras = { ent: { color: string | null; tinta: string | null }; vida: { color: string | null; tinta: string | null } };

export type P = [number, number];
type Pieza = { p: P[]; ang: number };
export type Parte = { p: P[]; w: (s: number) => number };
export type Cuadro = { color: string; tinta: string };

export const TINTA = "#fff"; // en la capa `tinta` sólo cuenta la transparencia
const LUZ: Record<Marca, string> = { claude: "#ffd9c8", gemini: "#e4e8ff", agy: "#ffffff", gpt: TINTA, grok: TINTA, opencode: TINTA, local: TINTA, ollama: TINTA, dsh: TINTA };
export const conColor = (m: Marca) => m === "claude" || m === "gemini" || m === "agy";

// ---------- geometría ----------
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const mix = (p: P, q: P, t: number): P => [lerp(p[0], q[0], t), lerp(p[1], q[1], t)];
export const suave = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const tope = (v: number) => Math.min(1, Math.max(0, v));
const espejo = (pts: P[]): P[] => pts.map(([x, y]) => [100 - x, y]);
export const f = (n: number) => +n.toFixed(2);
const rad = (g: number) => (g * Math.PI) / 180;
export const polar = (g: number, r: number): P => [50 + r * Math.cos(rad(g)), 50 + r * Math.sin(rad(g))];
const arco = (a: number, b: number, r: number): P[] => Array.from({ length: 13 }, (_, i) => polar(lerp(a, b, i / 12), r));

function cubica(a: P, b: P, c: P, d: P, n = 14): P[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n;
    const u = 1 - t;
    return [0, 1].map((k) => u * u * u * a[k]! + 3 * u * u * t * b[k]! + 3 * u * t * t * c[k]! + t * t * t * d[k]!) as P;
  });
}

/** Reparte `n` puntos a la misma distancia sobre una línea quebrada. */
export function repartir(pts: P[], n: number): P[] {
  const largo = [0];
  for (let i = 1; i < pts.length; i++) largo.push(largo[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  const total = largo.at(-1) || 1;
  let j = 1;
  return Array.from({ length: n }, (_, i) => {
    const s = (i / (n - 1)) * total;
    while (j < pts.length - 1 && largo[j]! < s) j++;
    const tramo = largo[j]! - largo[j - 1]! || 1;
    return mix(pts[j - 1]!, pts[j]!, tope((s - largo[j - 1]!) / tramo));
  });
}

// La mitad derecha del cerebro visto de arriba; la izquierda es su espejo.
type Forma = { borde: P[][]; pliegues: P[][] };
/** Un borde de panzas redondas: entre muesca y muesca, una curva con sus dos tiradores. */
const panzas = (muescas: P[], tiradores: [P, P][]): P[][] => tiradores.map(([c, d], i) => cubica(muescas[i]!, c, d, muescas[i + 1]!));
const poli = (p: P[]): P[][] => p.slice(1).map((q, i) => [p[i]!, q]);

function redonda(): Forma {
  return {
    borde: panzas(
      [[50, 17], [69, 15], [85, 29], [91, 51], [84, 71], [68, 85], [50, 82]],
      [[[53, 5], [67, 5]], [[81, 10], [90, 19]], [[97, 31], [100, 46]], [[99, 59], [95, 72]], [[86, 84], [78, 91]], [[62, 94], [52, 91]]],
    ),
    pliegues: [
      // el gancho de arriba y el de abajo: sin ellos parece una nube
      [...cubica([85, 29], [74, 29], [66, 34], [67, 43]), ...cubica([67, 43], [68, 50], [77, 50], [78, 45], 8)],
      [...cubica([84, 71], [82, 62], [73, 57], [65, 61]), ...cubica([65, 61], [59, 65], [60, 70], [61, 72], 6)],
    ],
  };
}
const cuadrada = (): Forma => ({
  borde: poli([[50, 12], [72, 12], [72, 22], [85, 22], [85, 36], [93, 36], [93, 62], [86, 62], [86, 76], [74, 76], [74, 88], [50, 88]]),
  pliegues: [
    [[85, 36], [68, 36], [68, 49], [77, 49]],
    [[86, 62], [65, 62], [65, 75]],
  ],
});
const facetada = (): Forma => ({
  borde: poli([[50, 16], [66, 8], [76, 20], [89, 26], [87, 40], [95, 52], [86, 62], [89, 74], [74, 79], [68, 91], [50, 83]]),
  pliegues: [
    [[87, 40], [71, 32], [65, 44], [75, 51]],
    [[86, 62], [70, 58], [62, 66], [62, 75]],
  ],
});
// Grok: los ganchos son la barra de su G (recta y con el codo), para no confundirse con ChatGPT.
const deGrok = (): Forma => ({
  borde: redonda().borde,
  pliegues: [
    [[85, 29], [66, 29], [66, 40]],
    [[91, 51], [66, 51], [66, 66]],
  ],
});
// Ollama: las dos orejas de la llama asoman arriba del cerebro.
function deOllama(): Forma {
  const borde = panzas(
    [[50, 23], [61, 22], [77, 25], [90, 41], [89, 63], [72, 83], [50, 83]],
    [[[52, 15], [59, 15]], [[60, 12], [62, 7]], [[89, 23], [96, 31]], [[99, 46], [99, 57]], [[97, 74], [87, 85]], [[68, 95], [54, 93]]],
  );
  borde[1] = [...cubica([61, 22], [60, 12], [63, 6], [69, 6]), ...cubica([69, 6], [76, 6], [79, 15], [77, 25])];
  return {
    borde,
    pliegues: [
      [...cubica([77, 25], [73, 34], [65, 34], [66, 43]), ...cubica([66, 43], [67, 50], [77, 50], [78, 45], 8)],
      [...cubica([89, 63], [83, 57], [73, 57], [66, 62]), ...cubica([66, 62], [60, 66], [61, 70], [62, 73], 6)],
    ],
  };
}
// El arnés de DeepSeek: un cerebro de esquinas cuadradas (su marco), con el signo «>» y la raya de su terminal como pliegues.
const deDsh = (): Forma => ({
  borde: panzas(
    [[50, 15], [72, 13], [93, 34], [90, 50], [93, 66], [72, 87], [50, 85]],
    [[[54, 6], [68, 6]], [[87, 12], [93, 19]], [[97, 38], [96, 47]], [[96, 53], [97, 62]], [[93, 81], [87, 88]], [[68, 94], [54, 93]]],
  ),
  pliegues: [
    [[65, 25], [79, 37], [65, 49]],
    [[93, 66], [63, 66]],
  ],
});
const FORMAS: Partial<Record<Marca, () => Forma>> = { opencode: cuadrada, local: facetada, grok: deGrok, ollama: deOllama, dsh: deDsh };

/** Las 12 piezas del cerebro: por lado, borde en tres partes, dos pliegues y medio surco del medio. */
export function piezasCerebro(marca: Marca): Pieza[] {
  const fm = (FORMAS[marca] ?? redonda)();
  const n = fm.borde.length;
  const cortes = [0, Math.round(n / 3), Math.round((2 * n) / 3), n];
  const mitad = [0, 1, 2].map((i) => fm.borde.slice(cortes[i], cortes[i + 1]).flat());
  const arriba = fm.borde[0]![0]!;
  const abajo = fm.borde.at(-1)!.at(-1)!;
  const medio: P = [50, (arriba[1] + abajo[1]) / 2];
  const der = [...mitad, ...fm.pliegues];
  const todas = [...der, [arriba, medio], ...der.map(espejo), [medio, abajo]];
  return todas.map((pts) => {
    const p = repartir(pts, 24);
    const c = p[12]!;
    return { p, ang: Math.atan2(c[1] - 50, c[0] - 50) };
  });
}

// ---------- el logo real ----------
const CAJA: Record<Marca, [number, number, number]> = {
  claude: [0, 0, 24], gemini: [0, 0, 24], gpt: [165, 165, 386], grok: [0, 0, 24], opencode: [0, 0, 24], local: [0, 0, 24], agy: [0, 0, 55], ollama: [0, 0, 24], dsh: [0, 0, 24],
};
export const trazo = (c: string, w = 2) => `fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`;
/** La «G» del logo de Grok como trazo: una imagen SVG no ve las fuentes de la página. */
const G_DE_GROK = "M14.9 9.8C14.3 9 13.4 8.6 12.3 8.6C10.2 8.6 9 10 9 12C9 14 10.2 15.4 12.3 15.4C13.4 15.4 14.3 15 14.9 14.5V12.3H12.5";
const grados = (datos: Datos, id: string, lado: number) =>
  `<linearGradient id="${id}" x1="0" y1="${lado}" x2="${lado}" y2="0" gradientUnits="userSpaceOnUse">${datos.degrade.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join("")}</linearGradient>`;
/** Una máscara que deja todo menos `hueco` (negro). */
export const mascara = (id: string, hueco: string, lado = 100) =>
  `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${lado}" height="${lado}"><path fill="#fff" d="M0 0h${lado}v${lado}H0z"/>${hueco}</mask>`;

/** El logo tal como está en Trama, puesto en la caja de 100 (lado `l`, centrado). `id` distingue sus máscaras dentro de la tira. */
export function logoReal(marca: Marca, datos: Datos, id: string, l = 100, cx = 50, cy = 50): Cuadro {
  const [vx, vy, v] = CAJA[marca];
  const caja = (d: string) => (d ? `<svg x="${f(cx - l / 2)}" y="${f(cy - l / 2)}" width="${f(l)}" height="${f(l)}" viewBox="${vx} ${vy} ${v} ${v}" overflow="visible">${d}</svg>` : "");
  const c = TINTA;
  if (marca === "claude") return { color: caja(`<path fill="${datos.naranja}" d="${datos.claude}"/>`), tinta: "" };
  if (marca === "gemini") return { color: caja(`<path fill="url(#g24)" d="${datos.gemini}"/>`), tinta: "" };
  if (marca === "agy")
    return {
      color: caja(`${mascara(id + "g", '<circle cx="42" cy="42" r="15.5" fill="#000"/>', 55)}<g mask="url(#${id}g)">${datos.google.map(([col, d]) => `<path fill="${col}" d="${d}"/>`).join("")}</g>`),
      tinta: caja(`${mascara(id + "c", `<path fill="#000" transform="translate(31.8 31.8) scale(.85)" d="${datos.claude}"/>`, 55)}<circle mask="url(#${id}c)" cx="42" cy="42" r="13" fill="${c}"/>`),
    };
  const d: Record<Exclude<Marca, "claude" | "gemini" | "agy">, string> = {
    gpt: `<path fill="${c}" d="${datos.gpt}"/>`,
    grok: `<circle ${trazo(c)} cx="12" cy="12" r="9.5"/><path ${trazo(c, 1.8)} d="${G_DE_GROK}"/>`,
    opencode: `<path ${trazo(c)} d="M4 4h16v16H4Z M9 9h6v6H9Z"/>`,
    local: `<path ${trazo(c)} d="M12 2.5 20.2 7.25v9.5L12 21.5 3.8 16.75v-9.5Z"/><circle ${trazo(c)} cx="12" cy="11.6" r="3.1"/><path ${trazo(c)} d="m14.3 13.9 2.2 2.6"/>`,
    ollama: `<path ${trazo(c)} d="M7.5 9.5V3.8m9 5.7V3.8M6 21v-6.2c0-3.2 2.7-5.3 6-5.3s6 2.1 6 5.3V21"/><circle cx="9.7" cy="13.2" r="0.9" fill="${c}"/><circle cx="14.3" cy="13.2" r="0.9" fill="${c}"/>`,
    dsh: `<rect ${trazo(c)} x="3" y="4" width="18" height="16" rx="3.5"/><path ${trazo(c)} d="m7.8 9.5 3 2.5-3 2.5M13 14.8h3.4"/>`,
  };
  return { color: "", tinta: caja(d[marca]) };
}

// ---------- las partes de cada logo (de dónde nace cada pieza) ----------
export const parte = (pts: P[], w: Parte["w"]): Parte => ({ p: repartir(pts, 24), w });
/** Un punto de la caja de 24 de un logo, en la caja de 100 (logo a 92 de lado). */
const de24 = (x: number, y: number): P => [4 + (x * 92) / 24, 4 + (y * 92) / 24];
export function partesLogo(marca: Marca): Parte[] {
  const fino = () => 7.5;
  if (marca === "claude") return [11, 29, 51, 77, 103, 132, 163, 199, 241, 275, 310, 342].map((g) => parte([polar(g, 6), polar(g, 43)], fino));
  if (marca === "gemini") return [-90, 0, 90, 180].map((g) => parte([polar(g, 1), polar(g, 45)], (s) => 1 + 27 * Math.pow(1 - s, 2.4)));
  if (marca === "gpt") return [0, 1, 2, 3, 4, 5].map((i) => parte([polar(i * 60 - 100, 15), polar(i * 60 - 90, 39), polar(i * 60 - 45, 40), polar(i * 60 - 20, 27)], () => 8));
  if (marca === "grok") return [-135, -45, 45, 135].map((a) => parte(arco(a, a + 90, 36), () => 8));
  if (marca === "agy") return [-135, -45, 45, 135].map((a) => parte(arco(a, a + 90, 33), () => 15));
  if (marca === "opencode")
    return (
      [
        [[19, 50], [19, 19], [50, 19]],
        [[50, 19], [81, 19], [81, 50]],
        [[81, 50], [81, 81], [50, 81]],
        [[50, 81], [19, 81], [19, 50]],
        [[38, 38], [62, 38], [62, 62], [38, 62], [38, 38]],
      ] as P[][]
    ).map((p) => parte(p, fino));
  if (marca === "ollama") {
    const ojo = (x: number) => Array.from({ length: 13 }, (_, i) => de24(x + 0.9 * Math.cos(rad(i * 30)), 13.2 + 0.9 * Math.sin(rad(i * 30))));
    return [
      [de24(7.5, 9.5), de24(7.5, 3.8)],
      [de24(16.5, 9.5), de24(16.5, 3.8)],
      [de24(6, 21), de24(6, 14.8)],
      cubica(de24(6, 14.8), de24(6, 11.6), de24(8.7, 9.5), de24(12, 9.5)),
      cubica(de24(12, 9.5), de24(15.3, 9.5), de24(18, 11.6), de24(18, 14.8)),
      [de24(18, 14.8), de24(18, 21)],
      ojo(9.7),
      ojo(14.3),
    ].map((p) => parte(p, fino));
  }
  if (marca === "dsh")
    return [
      [de24(3, 12), de24(3, 7.5), ...cubica(de24(3, 7.5), de24(3, 5.5), de24(4.5, 4), de24(6.5, 4)), de24(12, 4)],
      [de24(12, 4), de24(17.5, 4), ...cubica(de24(17.5, 4), de24(19.5, 4), de24(21, 5.5), de24(21, 7.5)), de24(21, 12)],
      [de24(21, 12), de24(21, 16.5), ...cubica(de24(21, 16.5), de24(21, 18.5), de24(19.5, 20), de24(17.5, 20)), de24(12, 20)],
      [de24(12, 20), de24(6.5, 20), ...cubica(de24(6.5, 20), de24(4.5, 20), de24(3, 18.5), de24(3, 16.5)), de24(3, 12)],
      [de24(7.8, 9.5), de24(10.8, 12), de24(7.8, 14.5)],
      [de24(13, 14.8), de24(16.4, 14.8)],
    ].map((p) => parte(p, fino));
  const h = [-90, -30, 30, 90, 150, 210].map((g) => polar(g, 39));
  return [...h.map((p, i) => parte([p, h[(i + 1) % 6]!], fino)), parte(arco(0, 360, 12).map(([x, y]) => [x, y - 1.5] as P), fino)];
}
function cercana(partes: Parte[], ang: number): Parte {
  let mejor = partes[0]!;
  let d = 9;
  for (const s of partes) {
    const c = s.p[14]!;
    const de = Math.atan2(c[1] - 50, c[0] - 50) - ang;
    const dif = Math.abs(Math.atan2(Math.sin(de), Math.cos(de)));
    if (dif < d) [mejor, d] = [s, dif];
  }
  return mejor;
}

/** Una línea con ancho variable y puntas redondas, como relleno. */
export function cinta(p: P[], ancho: (u: number) => number): string {
  const n = p.length - 1;
  const izq: P[] = [];
  const der: P[] = [];
  const nor = (i: number): P => {
    const a = p[Math.max(0, i - 1)]!;
    const b = p[Math.min(n, i + 1)]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  };
  p.forEach((q, i) => {
    const [nx, ny] = nor(i);
    const r = ancho(i / n) / 2;
    izq.push([q[0] + nx * r, q[1] + ny * r]);
    der.push([q[0] - nx * r, q[1] - ny * r]);
  });
  const tapa = (i: number, signo: number): P[] => {
    const [nx, ny] = nor(i);
    const r = ancho(i / n) / 2;
    const a = Math.atan2(ny * signo, nx * signo);
    return [1, 2, 3, 4, 5].map((k) => [p[i]![0] + r * Math.cos(a - (k * Math.PI) / 6), p[i]![1] + r * Math.sin(a - (k * Math.PI) / 6)]);
  };
  const todo = [...izq, ...tapa(n, 1), ...der.reverse(), ...tapa(0, -1)];
  return "M" + todo.map(([x, y]) => `${f(x)} ${f(y)}`).join("L") + "Z";
}

export function colorPieza(marca: Marca, ang: number, datos: Datos): string {
  if (marca === "claude") return datos.naranja;
  if (marca === "gemini") return "url(#G)";
  if (marca !== "agy") return TINTA;
  const g = (ang * 180) / Math.PI;
  const [arriba, der, izq, abajo] = datos.google.map(([c]) => c) as [string, string, string, string];
  return g > -140 && g < -40 ? arriba : g >= -40 && g <= 45 ? der : g > 45 && g < 135 ? abajo : izq;
}
const linea = (pts: P[], color: string, w: number) => `<polyline ${trazo(color, w)} points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}"/>`;

// Grosor de la línea: en miniatura, más gruesa y con menos trazos (sin los pliegues de abajo).
export const GROSOR: Record<Tam, number> = { grande: 6.6, chico: 7.4, mini: 9.4 };
export const sirve = (i: number, tam: Tam) => tam !== "mini" || (i !== 4 && i !== 10);

// ---------- la marca chica: distingue a las blancas (y el sello de Antigravity) ----------
type Sello = { hueco: string; dibujo: string };
function selloDe(marca: Marca, tam: Tam, datos: Datos, id: string): Sello | null {
  const circulo = (cx: number, cy: number, r: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#000"/>`;
  if (tam === "mini") {
    // ChatGPT, el nudo hexagonal abierto; el modelo local, su nodo lleno.
    if (marca === "gpt") {
      const d = `M${[-90, -30, 30, 90, 150, 210].map((g) => polar(g, 16).map(f).join(" ")).join("L")}Z`;
      return { hueco: `<path fill="#000" stroke="#000" stroke-width="8" stroke-linejoin="round" d="${d}"/>`, dibujo: `<path fill="none" stroke="${TINTA}" stroke-width="8" stroke-linejoin="round" d="${d}"/>` };
    }
    if (marca === "local") return { hueco: circulo(50, 50, 16.5), dibujo: `<circle cx="50" cy="50" r="11.5" fill="${TINTA}"/>` };
    return null;
  }
  if (marca === "agy") {
    const [cx, cy, r] = [82, 82, 14];
    const claude = `<svg x="${f(cx - r * 0.72)}" y="${f(cy - r * 0.72)}" width="${f(r * 1.44)}" height="${f(r * 1.44)}" viewBox="0 0 24 24"><path fill="#000" d="${datos.claude}"/></svg>`;
    return { hueco: circulo(cx, cy, r + 3), dibujo: `${mascara(id + "s", claude)}<circle mask="url(#${id}s)" cx="${cx}" cy="${cy}" r="${r}" fill="${TINTA}"/>` };
  }
  if (marca === "gpt") return { hueco: circulo(50, 50, 13), dibujo: logoReal("gpt", datos, "s", 22).tinta };
  if (marca === "grok") return { hueco: circulo(50, 50, 12), dibujo: logoReal("grok", datos, "s", 25).tinta };
  if (marca === "local") return { hueco: circulo(50, 50, 9), dibujo: `<circle ${trazo(TINTA, 4.5)} cx="50" cy="49" r="6"/><path ${trazo(TINTA, 4.5)} d="m54.5 53.5 5 5.5"/>` };
  if (marca === "opencode") return { hueco: '<path fill="#000" d="M41 41h18v18H41z"/>', dibujo: `<rect ${trazo(TINTA, 5)} x="43.5" y="43.5" width="13" height="13"/>` };
  // Ollama, los dos ojos de la llama.
  if (marca === "ollama") return { hueco: '<ellipse cx="50" cy="50" rx="16" ry="9" fill="#000"/>', dibujo: `<circle cx="42" cy="50" r="5" fill="${TINTA}"/><circle cx="58" cy="50" r="5" fill="${TINTA}"/>` };
  // DeepSeek Harness, su «>_».
  if (marca === "dsh") return { hueco: '<path fill="#000" d="M36 38h28v24H36z"/>', dibujo: `<path ${trazo(TINTA, 5)} d="m40 43 8 7-8 7M52 57h9"/>` };
  return null;
}

/** El cerebro (`piezas`) con el hueco de la marca chica abierto y la marca encima. `op`: cuánto de la marca se ve. */
function conSello(marca: Marca, tam: Tam, datos: Datos, id: string, piezas: Cuadro, op: number): Cuadro {
  const s = op > 0 ? selloDe(marca, tam, datos, id) : null;
  if (!s) return piezas;
  const abrir = (d: string) => (d ? `${mascara(id, `<g opacity="${f(op)}">${s.hueco}</g>`)}<g mask="url(#${id})">${d}</g>` : "");
  const marcaChica = `<g opacity="${f(op)}">${s.dibujo}</g>`;
  // Sólo en Antigravity las piezas son de color y la marca de tinta: el hueco se abre en las de color.
  return { color: abrir(piezas.color), tinta: conColor(marca) ? marcaChica : abrir(piezas.tinta) + marcaChica };
}

/** Un cuadro del paso de logo (i = 0) a cerebro (i = n - 1). */
export function cuadroEntra(marca: Marca, tam: Tam, datos: Datos, i: number, n = ENTRA): Cuadro {
  const id = `e${i}`;
  if (i === 0) return logoReal(marca, datos, id);
  const t = i / (n - 1);
  const e = suave(t);
  const partes = partesLogo(marca);
  const piezas = piezasCerebro(marca);
  const w = GROSOR[tam];
  let d = "";
  piezas.forEach((pz, k) => {
    const s = cercana(partes, pz.ang);
    // la pieza viaja curvándose: el medio se adelanta y las puntas la siguen
    const pts = s.p.map((q, j) => {
      const desfase = 0.14 * Math.sin((Math.PI * j) / 23);
      return mix(q, pz.p[j]!, suave(tope(t * (1 + desfase))));
    });
    // cada pieza se separa de la vecina: se sigue viendo que son partes del logo
    const corte = tam === "mini" ? 0 : marca === "claude" ? 0.075 : 0.035;
    const punta = (u: number) => (marca === "claude" ? 0.38 + 0.9 * Math.sin(Math.PI * (0.06 + 0.88 * u)) : 1);
    const chica = sirve(k, tam) ? 1 : 1 - e;
    const m = pts.length - 1;
    const corto = corte
      ? Array.from({ length: m + 1 }, (_, j) => {
          const x = lerp(corte * e, 1 - corte * e, j / m) * m;
          const a = Math.floor(x);
          return mix(pts[a]!, pts[Math.min(m, a + 1)]!, x - a);
        })
      : pts;
    if (chica > 0.02) d += `<path fill="${colorPieza(marca, pz.ang, datos)}" d="${cinta(corto, (u) => lerp(s.w(u), w * punta(u), e) * chica)}"/>`;
  });
  const enColor = conColor(marca);
  const viajan = d ? `<g opacity="${f(tope(t / 0.18))}">${d}</g>` : "";
  const fin = conSello(marca, tam, datos, id, { color: enColor ? viajan : "", tinta: enColor ? "" : viajan }, tope((t - 0.6) / 0.4));
  if (t >= 0.3) return fin;
  // El logo se apaga debajo; achica de su tamaño de siempre (100) al de las partes (92) en los primeros cuadros.
  const logo = logoReal(marca, datos, id + "l", lerp(100, 92, tope(t / 0.15)));
  const apagado = (x: string) => (x ? `<g opacity="${f(1 - t / 0.3)}">${x}</g>` : "");
  return { color: apagado(logo.color) + fin.color, tinta: apagado(logo.tinta) + fin.tinta };
}

/** Un cuadro de la vida pensando: una pieza por vez se engorda y se aclara, saltando de un lado al otro. */
export function cuadroVida(marca: Marca, tam: Tam, datos: Datos, i: number): Cuadro {
  const orden = [0, 6, 3, 9, 1, 7, 4, 10, 2, 8, 5, 11];
  const k = orden[Math.floor(i / 4)]!;
  const fuerza = [0.5, 1, 1, 0.5][i % 4]!;
  if (!sirve(k, tam)) return { color: "", tinta: "" };
  const pz = piezasCerebro(marca)[k]!;
  const w = GROSOR[tam];
  const d = `<g opacity="${fuerza}">${linea(pz.p, LUZ[marca], w * 0.62)}</g><g opacity="${f(fuerza * 0.28)}">${linea(pz.p, colorPieza(marca, pz.ang, datos), w * 1.9)}</g>`;
  const enColor = conColor(marca);
  return conSello(marca, tam, datos, `v${i}`, { color: enColor ? d : "", tinta: enColor ? "" : d }, 1);
}

/** Los cuadros en fila, como una sola imagen SVG; null si la capa está vacía. */
export function tira(cuadros: string[], datos: Datos): string | null {
  if (!cuadros.some(Boolean)) return null;
  const n = cuadros.length;
  const todo = cuadros.map((c, i) => (c ? `<svg x="${i * 100}" width="100" height="100" viewBox="0 0 100 100">${c}</svg>` : "")).join("");
  const defs = todo.includes("url(#g") || todo.includes("url(#G)") ? `<defs>${grados(datos, "G", 100)}${grados(datos, "g24", 24)}</defs>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n * 100}" height="100" viewBox="0 0 ${n * 100} 100" preserveAspectRatio="none">${defs}${todo}</svg>`;
}

/** Las tiras de una empresa en un tamaño: la de logo a cerebro y la de la vida. */
export function dibujarTiras(marca: Marca, tam: Tam, datos: Datos): Tiras {
  const ent = Array.from({ length: ENTRA }, (_, i) => cuadroEntra(marca, tam, datos, i));
  const vida = Array.from({ length: VIDA }, (_, i) => cuadroVida(marca, tam, datos, i));
  const capas = (cs: Cuadro[]) => ({ color: tira(cs.map((c) => c.color), datos), tinta: tira(cs.map((c) => c.tinta), datos) });
  return { ent: capas(ent), vida: capas(vida) };
}
