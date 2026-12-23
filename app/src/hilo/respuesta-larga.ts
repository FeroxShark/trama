// Una respuesta final muy larga se ve hasta un final de párrafo, con «Ver todo». Acá se decide dónde se corta (o que no se corta) y se
// recuerda lo que la persona abrió y si el recorte está prendido. Sin React: lo prueba tests/respuesta-larga.test.ts.
import { bloques, type Bloque, type Item, type Lista } from "./markdown.ts";

/** Cuánto se ve, en letras de un renglón lleno (`peso`). */
export const TOPE = 900;
/** Con menos que esto escondido, el botón ocupa casi lo mismo que lo que ahorra: se ve entera. */
export const SOBRA = 600;
/** Letras de un renglón del chat: un renglón corto ocupa el alto de uno lleno. */
const RENGLON = 80;

const alto = (s: string): number => s.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / RENGLON)) * RENGLON, 0);
const pesoItem = (x: Item): number => alto(x.texto) + (x.bloques ?? []).reduce((n, b) => n + peso(b), 0) + (x.sub ? peso(x.sub) : 0);
/** Lo que ocupa un bloque, en letras. */
export function peso(b: Bloque): number {
  if (b.tipo === "p" || b.tipo === "h" || b.tipo === "pre") return alto(b.texto);
  if (b.tipo === "ol" || b.tipo === "ul") return b.items.reduce((n, x) => n + pesoItem(x), 0);
  if (b.tipo === "cita") return b.bloques.reduce((n, x) => n + peso(x), 0);
  if (b.tipo === "term") return b.lineas.reduce((n, r) => n + alto(r.texto), 0);
  if (b.tipo === "tabla") return (b.filas.length + 1) * RENGLON * 1.5;
  return RENGLON;
}

// --- Lo que nunca queda escondido ----------------------------------------------------------------------------------------------------

/** Minúsculas y sin tildes. */
const llano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const PEDIDO =
  /[¿?]|\b(decime|decinos|confirmame|confirma (si|que)|elegi|avisame|contestame|respondeme|necesito que|te toca|tenes que|falta que (vos|me)|decision|pregunta|let me know|tell me|please|you need to|you have to|your call|up to you|choose)\b/;
const ADVERTENCIA =
  /[\u26a0\u274c\u26d4\u{1f6a8}\u{1f6d1}]|\b(ojo|cuidado|atencion|advertencias?|importante|peligros?|peligros[oa]s?|riesgos?|irreversibles?|no se puede deshacer|no vuelve atras|warnings?|caution|careful|important|danger(ous)?|beware|risks?|risky|heads up|(can't|cannot|can not) be undone)\b/u;
const ERROR =
  /\b(error(es|s)?|excepcion(es)?|exceptions?|fallos?|fallas?|falle|fallaron|no (se )?(pudo|pude|pudieron|puede)|no (anda|andan|funciona|funcionan)|(en|con) rojo|rot[oa]s?|fail(s|ed|ing|ures?)?|could ?n[o']t|could not|broken|crash(es|ed)?)\b/;
/** «Sin errores», «0 fallos»: no avisa nada. */
const SIN_NADA = /\b(sin|0|cero|ningun|ninguna|no|without|zero)\s+(error(es|s)?|excepcion(es)?|exceptions?|fallos?|fallas?|failures?|warnings?|advertencias?|riesgos?|risks?)\b/g;

const CONSOLA = new Set(["", "sh", "bash", "zsh", "fish", "shell", "console", "terminal", "shellsession", "powershell", "pwsh", "ps1", "ps", "cmd", "bat", "batch"]);
/** Un código en línea que se corre: `npm test`, `sudo …`, `./instalar.sh`. */
const ORDEN =
  /^(\$ |\.{0,2}\/\S+ |sudo |(npm|npx|pnpm|yarn|bun|node|git|gh|cargo|rustup|go|make|python3?|pip|uv|docker|podman|systemctl|journalctl|pacman|paru|yay|apt|dnf|brew|winget|curl|wget|ssh|scp|rsync|cp|mv|rm|mkdir|chmod|chown|cd|export|bash|sh|zsh|pwsh|powershell|adb|ollama|claude|agy|codex|opencode|pa|trama|tablero) \S)/;
/** …y que se le pide a la persona, no uno que el líder cuenta que ya corrió. */
const HACELO = /\b(corre(lo|la)?|ejecuta(lo|la)?|pega(lo|la)?|copia(lo|la)?|proba(lo|la)?|usa|abri|instala(lo|la)?|escribi|pone|lanza|con este comando|run|paste|copy|execute|try|type|use|install)\b/;

function pideCorrer(texto: string): boolean {
  const ordenes = [...texto.matchAll(/`([^`\n]+)`/g)].filter((m) => ORDEN.test(m[1].trim()));
  if (!ordenes.length) return false;
  const resto = llano(texto.replace(/`[^`\n]*`/g, " "));
  return HACELO.test(resto) || !/[a-z0-9]/.test(resto);
}

/** Una pregunta o un pedido, una advertencia, un error o un comando para copiar. */
export function esDeAviso(texto: string): boolean {
  // Lo de adentro de un código o de una dirección no le habla a la persona (`a?.b`, `?pagina=2`).
  const s = llano(texto.replace(/`[^`\n]*`/g, " ").replace(/https?:\/\/[^\s)]+/g, " ")).replace(SIN_NADA, " ");
  return PEDIDO.test(s) || ADVERTENCIA.test(s) || ERROR.test(s) || pideCorrer(texto);
}

function avisa(b: Bloque): boolean {
  if (b.tipo === "p" || b.tipo === "h") return esDeAviso(b.texto);
  if (b.tipo === "pre") return CONSOLA.has(b.lang.trim().toLowerCase());
  if (b.tipo === "ol" || b.tipo === "ul") return b.items.some((x) => esDeAviso(x.texto) || !!x.bloques?.some(avisa) || (!!x.sub && avisa(x.sub)));
  if (b.tipo === "cita") return b.bloques.some(avisa);
  if (b.tipo === "tabla") return [...b.cabeza, ...b.filas.flat()].some(esDeAviso);
  return b.tipo === "term";
}

// --- El corte ------------------------------------------------------------------------------------------------------------------------

/** `n` bloques enteros a la vista y, si el corte cae adentro de una lista, además `items` de los suyos. */
export type Corte = { n: number; items: number };

/** Parte los bloques en lo que se ve y lo que queda detrás de «Ver todo». */
export function partir(bs: Bloque[], c: Corte): { visibles: Bloque[]; resto: Bloque[] } {
  const l = bs[c.n];
  if (!c.items || (l?.tipo !== "ol" && l?.tipo !== "ul")) return { visibles: bs.slice(0, c.n), resto: bs.slice(c.n) };
  const antes: Lista = { ...l, items: l.items.slice(0, c.items) };
  const despues: Lista = { ...l, items: l.items.slice(c.items), ...(l.tipo === "ol" ? { desde: (l.desde ?? 1) + c.items } : {}) };
  return { visibles: [...bs.slice(0, c.n), antes], resto: [despues, ...bs.slice(c.n + 1)] };
}

/** Un título, un separador o «Quedó así:» presentan lo que sigue: no se corta justo después. */
const presenta = (b: Bloque): boolean => b.tipo === "h" || b.tipo === "hr" || (b.tipo === "p" && /:[*_\s]*$/.test(b.texto));

/** Dónde se corta esta respuesta; `null`: se ve entera (no es tan larga, o lo que quedaría escondido le habla a la persona). */
export function corteDe(bs: Bloque[]): Corte | null {
  const total = bs.reduce((n, b) => n + peso(b), 0);
  if (total < TOPE + SOBRA) return null;
  const lugares: (Corte & { va: number })[] = [];
  let va = 0;
  for (const [i, b] of bs.entries()) {
    const antes = va;
    if (b.tipo === "ol" || b.tipo === "ul") {
      let p = va;
      b.items.slice(0, -1).forEach((x, k) => {
        p += pesoItem(x);
        // Ni el primero ni el último quedan solos de un lado, ni se corta detrás de un ítem que presenta otra cosa.
        if (k > 0 && k < b.items.length - 2 && !presenta({ tipo: "p", texto: x.texto })) lugares.push({ n: i, items: k + 1, va: p });
      });
    }
    va += peso(b);
    // La tabla que cae en el tope no se corta ni se esconde: la respuesta se ve entera.
    if (b.tipo === "tabla" && antes < TOPE && va > TOPE) return null;
    if (!presenta(b)) lugares.push({ n: i + 1, items: 0, va });
  }
  const entran = lugares.filter((x) => x.va >= TOPE / 2);
  const c = entran.findLast((x) => x.va <= TOPE) ?? entran[0];
  if (!c || c.va > TOPE * 2 || total - c.va < SOBRA) return null;
  const corte = { n: c.n, items: c.items };
  return partir(bs, corte).resto.some(avisa) ? null : corte;
}

/** Lo mismo desde el texto de un mensaje terminado. */
export const corteDeTexto = (texto: string): Corte | null => (texto.length < SOBRA ? null : corteDe(bloques(texto)));

// --- Lo que la persona abrió ---------------------------------------------------------------------------------------------------------

/** La respuesta por lo que dice: la misma después de recargar, de compactar o de traer más mensajes. */
export function huella(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(36)}-${texto.length.toString(36)}`;
}

const CLAVE = "trama:respuestas-abiertas";
const MAX = 300;
let abiertas: string[] | null = null;
function leer(): string[] {
  if (abiertas) return abiertas;
  try {
    const x: unknown = JSON.parse(localStorage.getItem(CLAVE) ?? "[]");
    abiertas = Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : [];
  } catch {
    abiertas = [];
  }
  return abiertas;
}
export const respuestaAbierta = (h: string): boolean => leer().includes(h);
export function recordarAbierta(h: string, si: boolean): void {
  const resto = leer().filter((x) => x !== h);
  abiertas = si ? [h, ...resto].slice(0, MAX) : resto;
  try {
    localStorage.setItem(CLAVE, JSON.stringify(abiertas));
  } catch {
    // Sin almacenamiento: vale en esta sesión.
  }
}

// --- La que acaba de llegar ----------------------------------------------------------------------------------------------------------

/** Hasta dónde llegó la última respuesta que se vio escribirse. Al terminar, el chat la arma de nuevo con otra clave: se la reconoce por el texto. */
let llegando = "";
export const anotarLlegada = (texto: string): void => void (llegando = texto.trim());
export const acabaDeLlegar = (texto: string): boolean => llegando.length * 2 >= texto.length && texto.trim().startsWith(llegando);
/** El chat se cerró: la próxima vez que se abra, se recorta como cualquiera. */
export const olvidarLlegada = (): void => void (llegando = "");

// --- Prendido o apagado (Ajustes > General) ------------------------------------------------------------------------------------------

const PREF = "trama:recortar-respuestas";
let prendido: boolean | null = null;
const oyentes = new Set<() => void>();

/** De fábrica, apagado: un mensaje se ve entero, mida lo que mida (pedido del 2026-12-23). Vive en el navegador de quien mira, como `aplicar-auto.ts`: el celular puede querer otra cosa que la PC. */
export function recortar(): boolean {
  if (prendido === null)
    try {
      prendido = localStorage.getItem(PREF) === "1";
    } catch {
      prendido = false;
    }
  return prendido;
}
export function cambiarRecortar(si: boolean): void {
  prendido = si;
  try {
    localStorage.setItem(PREF, si ? "1" : "0");
  } catch {
    // Sin almacenamiento: vale en esta sesión.
  }
  oyentes.forEach((f) => f());
}
export const alCambiarRecortar = (f: () => void): (() => void) => (oyentes.add(f), () => void oyentes.delete(f));
