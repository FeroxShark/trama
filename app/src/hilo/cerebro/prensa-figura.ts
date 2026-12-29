// El logo que se vuelve prensa mientras compacta la charla, lo puro (sin DOM ni React): las dos mitades del logo, cada una en su
// plato, aprietan los mensajes y sale la tarjeta con el resumen. Misma caja de 100×100 que figura.ts. A diferencia del cerebro y
// la consola, acá conviven varios colores del tema (tus mensajes, el fondo, el tilde y la cruz): entran como `Pintura`, ya leídos.
import { cursor, partesDelCerebro, partesDelLogo, partesDeLaConsola, signo, viaje, type Parteada } from "./consola-figura.ts";
import { cuadroEntra, ENTRA as ENTRA_CEREBRO, f, lerp, logoReal, parte, suave, tira, TINTA, tope, type Cuadro, type Datos, type Marca, type P, type Tam } from "./figura.ts";

export type Pintura = { texto: string; fondo: string; usuario: string; ok: string; mal: string };
/** Las tiras. `entc` y `entt`: entrar desde el cerebro o desde la terminal. */
export type Tira = "ent" | "entc" | "entt" | "vida" | "fin" | "mal" | "vuelve" | "vmal";
/** Cuadros de cada tira (uno cada 80 ms). */
export const CUADROS: Record<Tira, number> = { ent: 9, entc: 9, entt: 9, vida: 40, fin: 16, mal: 20, vuelve: 9, vmal: 9 };

/** Lo que es de cada dibujo: la marca, el tamaño y los colores; y un contador para que los ids no se repitan en la tira. */
type Ctx = { marca: Marca; tam: Tam; datos: Datos; p: Pintura; id: () => string };

const g = (d: string, op = 1) => (op <= 0.01 || !d ? "" : op < 0.99 ? `<g opacity="${f(op)}">${d}</g>` : d);
const caja = (x: number, y: number, w: number, h: number, c: string, rx = 0) => (w <= 0.2 || h <= 0.2 ? "" : `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" rx="${f(Math.min(rx, w / 2, h / 2))}" fill="${c}"/>`);
const circ = (cx: number, cy: number, r: number, c: string) => `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${c}"/>`;
const trazo = (l: P[], c: string, w: number, punta = "round") => `<polyline fill="none" stroke="${c}" stroke-width="${f(w)}" stroke-linecap="${punta}" stroke-linejoin="round" points="${l.map((q) => q.map(f).join(",")).join(" ")}"/>`;
const camino = (d: string, c: string) => `<path fill="${c}" d="${d}"/>`;
const en = (x: number, y: number, d: string, s = 1, rot = 0) => (d ? `<g transform="translate(${f(x)} ${f(y)})${rot ? ` rotate(${f(rot)})` : ""}${s !== 1 ? ` scale(${f(s)})` : ""}">${d}</g>` : "");
const entre = (i: number, a: number, b: number) => tope((i - a) / (b - a));
const acel = (t: number) => t * t;
const frena = (t: number) => 1 - (1 - t) * (1 - t);
const chispa = (x: number, y: number, r: number, c: string) =>
  camino(`M${f(x)} ${f(y - r)}Q${f(x + r * 0.14)} ${f(y - r * 0.14)} ${f(x + r)} ${f(y)}Q${f(x + r * 0.14)} ${f(y + r * 0.14)} ${f(x)} ${f(y + r)}Q${f(x - r * 0.14)} ${f(y + r * 0.14)} ${f(x - r)} ${f(y)}Q${f(x - r * 0.14)} ${f(y - r * 0.14)} ${f(x)} ${f(y - r)}Z`, c);

const google = (c: Ctx) => c.datos.google.map(([col]) => col) as [string, string, string, string]; // arriba, derecha, izquierda, abajo
/** El color de la marca; las que no tienen uno propio van con el texto del tema. */
function relleno(c: Ctx): string {
  if (c.marca === "claude") return c.datos.naranja;
  if (c.marca === "gemini") return "url(#G)";
  if (c.marca === "agy") return google(c)[1];
  return c.p.texto;
}
const de = (c: Ctx, i: number) => (c.marca === "agy" ? google(c)[((i % 4) + 4) % 4]! : relleno(c));

/** Las dos capas de figura.ts en un solo dibujo: la `tinta` es una transparencia que se pinta con el color del texto. */
function pintar(c: Ctx, x: Cuadro): string {
  if (!x.tinta) return x.color;
  const id = c.id();
  return `${x.color}<mask id="${id}" mask-type="alpha" maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">${x.tinta}</mask><rect x="-20" y="-20" width="140" height="140" fill="${c.p.texto}" mask="url(#${id})"/>`;
}
const logo = (c: Ctx, l = 100, cx = 50, cy = 50) => pintar(c, logoReal(c.marca, c.datos, c.id(), l, cx, cy));

/** Un mensaje de la charla, centrado en (x, y), con la mano de cada marca. `lado` -1: de la IA; 1: tuyo. `cola` 0..1: su colita. */
function globo(c: Ctx, x: number, y: number, w: number, h: number, lado: number, i: number, cola: number): string {
  if (w <= 0.6 || h <= 0.6) return "";
  const col = lado < 0 ? de(c, i) : c.p.usuario;
  const x0 = x - w / 2;
  const y0 = y - h / 2;
  const punta = (abajo = 0.75) => {
    if (cola <= 0.05) return "";
    const xc = lado < 0 ? x0 : x0 + w;
    const s = lado < 0 ? 1 : -1;
    return camino(`M${f(xc + s * h * 0.1)} ${f(y)}L${f(xc - s * h * 0.12 * cola)} ${f(y0 + h + h * abajo * 0.45 * cola)}L${f(xc + s * h * 0.95)} ${f(y0 + h - 0.5)}Z`, col);
  };
  const orilla = lado < 0 ? x0 + h * 0.52 : x0 + w - h * 0.52;
  if (c.marca === "opencode" || c.marca === "dsh") return caja(x0, y0, w, h, col) + (cola > 0.05 ? caja(lado < 0 ? x0 : x0 + w - h * 0.5, y0 + h - 0.2, h * 0.5, h * 0.42 * cola, col) : "");
  if (c.marca === "grok") {
    const s = h * 0.34;
    return camino(`M${f(x0 + s)} ${f(y0)}H${f(x0 + w)}L${f(x0 + w - s)} ${f(y0 + h)}H${f(x0)}Z`, col) + punta(0.7);
  }
  if (c.marca === "local") return caja(x0, y0, w, h, col, h * 0.2) + punta() + (w > h * 2 ? circ(orilla, y, h * 0.24, c.p.fondo) : "");
  if (c.marca === "gpt") {
    // hueco, como los lazos del nudo
    const s = Math.min(h * 0.3, 3.6);
    return `<rect x="${f(x0 + s / 2)}" y="${f(y0 + s / 2)}" width="${f(Math.max(0, w - s))}" height="${f(Math.max(0, h - s))}" rx="${f(Math.max(0, h - s) / 2)}" fill="${h < 7.5 ? col : "none"}" stroke="${col}" stroke-width="${f(s)}"/>` + punta(0.7);
  }
  if (c.marca === "gemini") return caja(x0, y0, w, h, col, h / 2) + punta() + (lado < 0 && w > h * 2 ? chispa(x0 + w - h * 0.5, y, h * 0.42, c.p.texto) : "");
  return caja(x0, y0, w, h, col, h / 2) + punta();
}

// Las dos mitades del logo, cada una sobre su plato. `abre`/`cerr`: del centro al borde interno del plato.
const PRENSA = {
  grande: { l: 50, plato: 6.5, abre: 18.5, ancho: 84, cerr: 4.5 },
  chico: { l: 50, plato: 10, abre: 15, ancho: 92, cerr: 4.5 },
  mini: { l: 46, plato: 12, abre: 15, ancho: 96, cerr: 5 },
} as const;

/** La mitad de arriba (s=-1) o la de abajo (s=1) del logo, cortada en y=`corte`. */
function mitad(c: Ctx, s: number, corte: number): string {
  const { l } = PRENSA[c.tam];
  let d: string;
  if (c.marca === "grok") {
    // la G cortada no se lee: cada mitad lleva el aro y la barra
    const r = l * 0.42;
    const w = l * (c.tam === "grande" ? 0.1 : 0.14);
    d = `<circle cx="50" cy="${f(corte)}" r="${f(r)}" fill="none" stroke="${c.p.texto}" stroke-width="${f(w)}"/>` + trazo([[50, corte + s * w * 1.45], [50 + r, corte + s * w * 1.45]], c.p.texto, w, "butt");
  } else if (c.tam !== "grande" && (c.marca === "opencode" || c.marca === "local" || c.marca === "gpt")) {
    const r = l * 0.44;
    const w = l * 0.15;
    if (c.marca === "opencode") d = `<rect x="${f(50 - r)}" y="${f(corte - r)}" width="${f(2 * r)}" height="${f(2 * r)}" fill="none" stroke="${c.p.texto}" stroke-width="${f(w)}"/>`;
    else {
      const h = [-180, -120, -60, 0, 60, 120, 180].map((a): P => [50 + r * 1.08 * Math.cos((a * Math.PI) / 180), corte + r * 1.08 * Math.sin((a * Math.PI) / 180)]);
      d = trazo(h, c.p.texto, w) + (c.marca === "gpt" ? trazo([h[s < 0 ? 1 : 4]!, [50 + r * 0.3, corte + s * r * 0.3]], c.p.texto, w * 0.8) : circ(50, corte + s * r * 0.4, w * 0.8, c.p.texto));
    }
  } else d = logo(c, l, 50, corte);
  const id = c.id();
  return `<clipPath id="${id}"><rect x="-10" y="${f(s < 0 ? corte - 80 : corte)}" width="120" height="80"/></clipPath><g clip-path="url(#${id})">${d}</g>`;
}

/** Los dos platos con su medio logo. `h`: del centro al borde interno de cada plato. */
function mordaza(c: Ctx, h: number): string {
  const P = PRENSA[c.tam];
  let d = "";
  for (const s of [-1, 1]) {
    const dentro = 50 + s * h;
    const fuera = dentro + s * P.plato;
    d += mitad(c, s, fuera - s * 0.8);
    const x = 50 - P.ancho / 2;
    const y = Math.min(dentro, fuera);
    if (c.marca === "agy") google(c).forEach((col, k) => (d += caja(x + (P.ancho / 4) * k, y, P.ancho / 4 + 0.3, P.plato, col)));
    else d += caja(x, y, P.ancho, P.plato, relleno(c), c.marca === "opencode" || c.marca === "grok" || c.marca === "dsh" ? 0 : P.plato / 2);
    if (c.marca === "local" && c.tam === "grande") d += circ(x + 5, y + P.plato / 2, 1.9, c.p.fondo) + circ(x + P.ancho - 5, y + P.plato / 2, 1.9, c.p.fondo);
  }
  return d;
}

// Los mensajes entre los platos: [x, y, ancho, lado].
const PILA: Record<Tam, { h: number; m: [number, number, number, number][] }> = {
  grande: { h: 8.4, m: [[37, 38.5, 50, -1], [65, 50, 42, 1], [41, 61.5, 58, -1]] },
  chico: { h: 10.5, m: [[37, 43, 54, -1], [62, 57, 54, 1]] },
  mini: { h: 11.5, m: [[38, 43, 58, -1], [62, 57, 58, 1]] },
};
type Mueve = { dx?: (i: number, lado: number) => number; rot?: (i: number) => number; op?: (i: number) => number };
/** Los mensajes. `k` 0..1: cuánto los apretaron los platos (se juntan en el medio y se aplastan). */
function pila(c: Ctx, k: number, o: Mueve = {}): string {
  const P = PILA[c.tam];
  const { abre, cerr } = PRENSA[c.tam];
  const h = abre - k * (abre - cerr);
  return P.m
    .map(([x, y, w, lado], i) => {
      const yy = 50 + (y - 50) * tope(1 - k * 1.02);
      const hh = Math.min(P.h, Math.max(2.5, 2 * h) * (1 - 0.45 * k));
      const d = globo(c, 0, 0, lerp(w, 56, suave(k)), hh, lado, i, 1 - tope(k * 2.5));
      return g(en(lerp(x, 50, suave(k)) + (o.dx?.(i, lado) ?? 0), yy, d, 1, o.rot?.(i) ?? 0), o.op?.(i) ?? 1);
    })
    .join("");
}

/** La tarjeta: lo que queda de la charla. `e`: escala; `liso`: sin nada adentro. */
function tarjeta(c: Ctx, x: number, y: number, e: number, liso = false): string {
  if (e <= 0.02) return "";
  const W = c.tam === "grande" ? 48 : c.tam === "chico" ? 56 : 60;
  const H = c.tam === "mini" ? 28 : 27;
  // Claude y Gemini llevan su marco y el papel claro de su marca; las demás, el papel del color del texto.
  const propia = c.marca === "claude" || c.marca === "gemini";
  const papel = c.marca === "claude" ? "#ffd9c8" : c.marca === "gemini" ? "#e6e2ff" : c.p.texto;
  const tinta = propia ? "#3a3a44" : c.p.fondo;
  const corto = c.marca === "opencode" || c.marca === "grok" || c.marca === "dsh" ? 0 : c.marca === "gpt" ? 12 : 7;
  let d = propia ? caja(-W / 2, -H / 2, W, H, relleno(c), 9) + caja(-W / 2 + 3.5, -H / 2 + 3.5, W - 7, H - 7, papel, 6) : caja(-W / 2, -H / 2, W, H, papel, corto);
  if (c.marca === "agy") google(c).forEach((col, k) => (d += caja(-W / 2 + (W / 4) * k, H / 2 - 5, W / 4 + 0.2, 5, col)));
  if (!liso && c.tam !== "mini") {
    // su marca chica y dos renglones: el resumen
    const m = H * 0.64;
    let marquita = logo(c, m, -W / 2 + 8 + m / 2 - 1, c.marca === "agy" ? -3 : 0);
    if (c.marca === "claude") marquita = marquita.replaceAll(c.datos.naranja, "#b4532f");
    else if (c.marca === "gemini") marquita = marquita.replaceAll("url(#g24)", "#6a55b0");
    else if (c.marca !== "agy") marquita = marquita.replaceAll(`fill="${c.p.texto}" mask=`, `fill="${c.p.fondo}" mask=`);
    const x0 = -W / 2 + 11 + m;
    const fin = W / 2 - 7 - x0;
    d += marquita + caja(x0, -6.5, fin, 4.6, tinta, corto ? 2.3 : 0) + caja(x0, 2, fin * 0.7, 4.6, tinta, corto ? 2.3 : 0);
  } else if (!liso) d += caja(-W / 2 + 10, -8, W - 20, 6, tinta) + caja(-W / 2 + 10, 4, W - 32, 6, tinta);
  return en(x, y, d, e);
}

function chispas(c: Ctx, t: number): string {
  if (t <= 0 || t >= 1 || c.tam === "mini") return "";
  const r = 7 * Math.sin(Math.PI * t) + 1;
  const col = c.marca === "agy" ? google(c)[2] : relleno(c);
  return chispa(12, 40 - 4 * t, r, col) + chispa(89, 57 + 4 * t, r * 0.8, col) + chispa(83, 36, r * 0.5, col);
}

/** El tilde o la cruz en su redondel: la forma los distingue, no sólo el color. */
const tilde = (c: Ctx, x: number, y: number, r: number) => circ(x, y, r + 3, c.p.fondo) + circ(x, y, r, c.p.ok) + trazo([[x - r * 0.48, y + r * 0.04], [x - r * 0.12, y + r * 0.4], [x + r * 0.52, y - r * 0.34]], c.p.fondo, r * 0.27);
const equis = (c: Ctx, x: number, y: number, r: number) =>
  circ(x, y, r + 3, c.p.fondo) + circ(x, y, r, c.p.mal) + trazo([[x - r * 0.4, y - r * 0.4], [x + r * 0.4, y + r * 0.4]], c.p.fondo, r * 0.3) + trazo([[x + r * 0.4, y - r * 0.4], [x - r * 0.4, y + r * 0.4]], c.p.fondo, r * 0.3);

/** Un cuadro del ciclo (40 = 3,2 s): aprieta, sale la tarjeta, se va y llegan los mensajes que siguen. */
function vida(c: Ctx, i: number): string {
  const { abre, cerr } = PRENSA[c.tam];
  let h: number = abre;
  let k = 0;
  let d = "";
  let card = "";
  let luz = "";
  if (i >= 6 && i < 14) (k = acel(entre(i, 6, 13))), (h = lerp(abre, cerr, k));
  else if (i >= 14 && i < 19) (k = 1), (h = i === 14 ? cerr - 2 : cerr);
  else if (i >= 19 && i < 35) h = lerp(cerr, abre, frena(entre(i, 18, 23)));
  if (i < 14) d = pila(c, k);
  else if (i < 18) d = pila(c, 1) + (i >= 15 ? tarjeta(c, 50, 50, [0.5, 0.45, 0.42][i - 15]!, true) : "");
  else if (i < 30) {
    card = tarjeta(c, 50, 50, [0.5, 0.82, 1.08, 1.14, 1.04][i - 18] ?? 1);
    luz = chispas(c, entre(i, 19, 28));
  } else if (i < 35) {
    const t = acel(entre(i, 29, 35));
    card = g(tarjeta(c, 50 + 36 * t, 50, 1 - 0.6 * t), 1 - 0.85 * t);
  }
  if (i >= 32) {
    const llega = (j: number) => frena(entre(i, 31 + j * 2, Math.min(40, 36 + j * 2)));
    d = pila(c, 0, { dx: (j, lado) => lado * 22 * (1 - llega(j)), op: llega });
  }
  return d + mordaza(c, h) + card + luz;
}

/** Terminó bien (16 cuadros): golpe, abre y queda una sola tarjeta con su tilde. */
function fin(c: Ctx, i: number): string {
  const { abre, cerr } = PRENSA[c.tam];
  if (i === 0) return vida(c, 0);
  if (i < 6) {
    const k = acel(entre(i, 0, 5));
    return pila(c, k) + mordaza(c, lerp(abre, cerr, k));
  }
  const h = lerp(cerr, abre, [-0.2, 0.3, 0.75][i - 6] ?? 1);
  const e = [0.4, 0.65, 0.95, 1.14, 1.06][i - 6] ?? 1;
  const r = c.tam === "grande" ? 11.5 : c.tam === "chico" ? 15 : 17;
  const t = [0, 0, 0, 0, 0.5, 1.2, 1.05][i - 6] ?? 1;
  return mordaza(c, h) + tarjeta(c, 50, 50, e, i === 6) + (t ? tilde(c, c.tam === "grande" ? 74 : 73, 60, r * t) : "") + chispas(c, entre(i, 7, 15));
}

/** Falló (20 cuadros): baja, se traba a mitad de camino, tiembla y vuelve; los mensajes quedan torcidos y sin resumir. */
function falla(c: Ctx, i: number): string {
  const { abre, cerr } = PRENSA[c.tam];
  if (i === 0) return vida(c, 0);
  const k = [0, 0.2, 0.45, 0.6, 0.68, 0.58, 0.68, 0.58, 0.62, 0.38, 0.1][i] ?? 0;
  const x = [0, 0, 0, 0, -5, 5, -4, 3, -1][i] ?? 0;
  const torcer = tope((i - 9) / 3);
  const d = pila(c, k * 0.85, { rot: (j) => torcer * [-9, 11, -7][j]!, dx: (j) => torcer * [-5, 4, 3][j]! });
  const r = c.tam === "grande" ? 13 : c.tam === "chico" ? 17 : 19;
  const t = [0, 0, 0, 0, 0.7, 1.2, 1.05][i] ?? 1;
  return en(x, 0, d + mordaza(c, lerp(abre, cerr, k))) + (t ? equis(c, c.tam === "grande" ? 79 : 76, 50, r * t) : "");
}

/** Las partes de la prensa quieta: de dónde salen y adónde van las del logo, el cerebro o la terminal. */
function partesDeLaPrensa(c: Ctx): Parteada[] {
  const P = PRENSA[c.tam];
  const Q = PILA[c.tam];
  const trozo = (a: P, b: P, w: number, color: string): Parteada => ({ ...parte([a, b], () => w), color });
  const l: Parteada[] = [];
  for (const s of [-1, 1]) {
    const y = 50 + s * (P.abre + P.plato / 2);
    const x0 = 50 - P.ancho / 2;
    for (let k = 0; k < 4; k++) l.push(trozo([x0 + (P.ancho / 4) * k + 3, y], [x0 + (P.ancho / 4) * (k + 1) - 3, y], P.plato, de(c, k)));
  }
  Q.m.forEach(([x, y, w, lado], i) => l.push(trozo([x - w / 2 + Q.h / 2, y], [x + w / 2 - Q.h / 2, y], Q.h, lado < 0 ? de(c, i) : c.p.usuario)));
  return l;
}

/** Las de una marca sin color propio vienen en blanco: van con el texto del tema. */
const teñidas = (c: Ctx, l: Parteada[]) => l.map((x) => (x.color === TINTA ? { ...x, color: c.p.texto } : x));
/** Las partes de un dibujo viajan y son las del otro; al final aparece el dibujo entero. */
const cambia = (desde: string, partesDesde: Parteada[], hasta: string, partesHasta: Parteada[], e: number) =>
  g(desde, 1 - tope(e / 0.3)) + g(`<g>${viaje(partesDesde, partesHasta, e)}</g>`, tope(e / 0.18) * (1 - tope((e - 0.66) / 0.3))) + g(hasta, tope((e - 0.6) / 0.34));

/** De dónde entra: el logo, el cerebro que pensaba o la terminal que corría. */
function origen(c: Ctx, cual: "ent" | "entc" | "entt"): [string, Parteada[]] {
  if (cual === "ent") return [logo(c), teñidas(c, partesDelLogo(c.marca, c.datos))];
  if (cual === "entt") {
    const dibujos = [signo(c.marca, c.tam, c.datos, c.id()), cursor(c.marca, c.tam, c.datos, c.id())];
    return [dibujos.map((d) => pintar(c, d)).join(""), teñidas(c, partesDeLaConsola(c.marca, c.tam, c.datos))];
  }
  // el cerebro trae sus propios ids: se le antepone uno para que no choquen
  const id = c.id();
  const x = cuadroEntra(c.marca, c.tam, c.datos, ENTRA_CEREBRO - 1);
  const propios = (d: string) => d.replace(/(id="|url\(#)(?=e\d)/g, `$1${id}`);
  return [pintar(c, { color: propios(x.color), tinta: propios(x.tinta) }), teñidas(c, partesDelCerebro(c.marca, c.tam, c.datos))];
}

/** Una tira entera como imagen SVG. */
export function dibujarPrensa(marca: Marca, tam: Tam, datos: Datos, p: Pintura, cual: Tira): string {
  let n = 0;
  const c: Ctx = { marca, tam, datos, p, id: () => `p${++n}` };
  const total = CUADROS[cual];
  const cuadros = Array.from({ length: total }, (_, i): string => {
    if (cual === "vida") return vida(c, i);
    if (cual === "fin") return fin(c, i);
    if (cual === "mal") return falla(c, i);
    const e = suave(i / (total - 1));
    if (cual === "vuelve" || cual === "vmal") {
      const ultimo = () => (cual === "vuelve" ? fin(c, CUADROS.fin - 1) : falla(c, CUADROS.mal - 1));
      if (i === 0) return ultimo();
      if (i === total - 1) return logo(c);
      return cambia(ultimo(), partesDeLaPrensa(c), logo(c), teñidas(c, partesDelLogo(c.marca, c.datos)), e);
    }
    const [desde, partes] = origen(c, cual);
    if (i === 0) return desde;
    if (i === total - 1) return vida(c, 0);
    return cambia(desde, partes, vida(c, 0), partesDeLaPrensa(c), e);
  });
  return tira(cuadros, datos)!;
}
