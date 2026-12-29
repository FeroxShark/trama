// A qué reacciona el logo que trabaja (LogoTrabaja.tsx): un paso que falló y después salió, el ritmo de la respuesta, una espera
// larga y la persona escribiendo o hablando. Cada reacción sale de un dato; sin el dato no hay reacción. Sin React ni DOM:
// tests/reacciones.test.ts.
import { dichoDe, sinNovedades } from "./actividad-logica.ts";
import type { Canal } from "./bandeja-logica.ts";
import type { EstadoTrabajo, Golpe } from "./trabajando-tipos.ts";

// ---------- ¿era una prueba? ----------

type Tramo = { texto: string; /** El operador que lo une con el anterior. */ op: "" | "&&" | "||" | ";" | "|" | "&" };

/** El comando partido por sus operadores, sin mirar adentro de las comillas. */
function tramos(comando: string): Tramo[] {
  const s = comando.replace(/\\\n/g, " ");
  const salen: Tramo[] = [];
  let actual = "";
  let op: Tramo["op"] = "";
  let comilla = "";
  const cortar = (sigue: Tramo["op"]) => {
    if (actual.trim()) {
      salen.push({ texto: actual.trim(), op });
      op = sigue;
    } else if (sigue !== ";") op = sigue;
    actual = "";
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (comilla) {
      if (c === comilla) comilla = "";
      actual += c;
    } else if (c === '"' || c === "'") {
      comilla = c;
      actual += c;
    } else if (c === "&" && s[i + 1] === "&") cortar("&&"), i++;
    else if (c === "|" && s[i + 1] === "|") cortar("||"), i++;
    else if (c === "|") cortar("|");
    else if (c === ";" || c === "\n") cortar(";");
    // `2>&1` y `&>` son redirecciones.
    else if (c === "&" && s[i - 1] !== ">" && s[i + 1] !== ">") cortar("&");
    else actual += c;
  }
  cortar(";");
  if ((op as string) === "&") salen.push({ texto: "true", op });
  return salen;
}

/** Lo que prepara el comando sin ser él: moverse, variables, avisos. */
const PREPARA = /^(?:cd|export|set|source|\.|echo|printf|true)(?:\s|$)|^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s*)+$/;
/** Lo que sólo recorta la salida. */
const FILTRO = /^(?:tail|head|cat|tee|sed|awk|grep|rg|cut|sort|uniq|wc|less)(?:\s|$)/;

const principales = (ts: readonly Tramo[]) => ts.filter((t) => !(t.op === "|" && FILTRO.test(t.texto)) && !PREPARA.test(t.texto));

/** ¿Lo que devolvió el comando dice cómo salió lo que corrió? Con un `| tail`, un `|| true`, un `;` o un `&` en el medio, no. */
export function resultadoConfiable(comando: string): boolean {
  if (comando.includes("<<")) return false;
  const ts = tramos(comando);
  const tuberia = /\bpipefail\b/.test(comando);
  const desde = ts.findIndex((t) => !PREPARA.test(t.texto));
  if (desde < 0) return false;
  return ts.slice(desde + 1).every((t) => t.op === "&&" || (t.op === "|" && tuberia));
}

/** Lo que envuelve a un corredor sin cambiar qué se corre. */
const ENVOLTORIOS = [/^(?:[A-Za-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+)+/, /^(?:time|nice|nohup)\s+/, /^timeout\s+(?:-\S+\s+)*\d+[smh]?\s+/, /^(?:python[\d.]*\s+)?\S*guardia_pruebas\.py\s+--\s+/, /^(?:uv|poetry|pipenv)\s+run\s+/];

const CORREDORES: readonly RegExp[] = [
  /^(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+(?:test|t)(?::\S+)?(?:\s|$)/,
  /^(?:(?:npx|bunx|yarn|pnpm(?:\s+exec|\s+dlx)?)\s+)?(?:vitest|jest|mocha|ava|tsc|pytest|svelte-check|playwright\s+test)(?:\s|$)/,
  /^python[\d.]*\s+-m\s+(?:pytest|unittest)(?:\s|$)/,
  /^cargo(?:\s+\+\S+)?\s+(?:test|nextest)(?:\s|$)/,
  /^(?:go|deno|make|just)\s+test(?:\s|$)/,
  /^node\s+(?:\S+\s+)*?--test(?:[\s=]|$)/,
  /^node\s+(?:\S*\/)?scripts\/test\.mjs(?:\s|$)/,
];
/** Con estas opciones no prueba nada. */
const NO_PRUEBA = /(?:^|\s)(?:--version|--help|--init|--collect-only|--listTests|--no-run)(?:\s|=|$)|\btsc\s+(?:-v|-h)(?:\s|$)/;

function esCorredor(tramo: string): boolean {
  let t = tramo;
  for (let antes = ""; antes !== t; ) {
    antes = t;
    for (const e of ENVOLTORIOS) t = t.replace(e, "");
  }
  return !NO_PRUEBA.test(t) && CORREDORES.some((c) => c.test(t));
}

/** ¿El comando era de verdad una prueba? Sólo si todo lo que corre son pruebas y lo que devuelve es cómo salieron. */
export function esPrueba(comando: string): boolean {
  const ts = principales(tramos(comando));
  return ts.length > 0 && resultadoConfiable(comando) && ts.every((t) => esCorredor(t.texto));
}

/** Cuántas de las órdenes del comando son corredores de pruebas, haya o no otras cosas alrededor (con un heredoc no se sabe: 0). */
export const correPruebas = (comando: string): number => (comando.includes("<<") ? 0 : principales(tramos(comando)).filter((t) => esCorredor(t.texto)).length);

// ---------- falló y después salió ----------

export type PasoHecho = { id?: string | null; nombre: string; entrada: Record<string, unknown>; resultado?: { texto: string; error?: boolean } | null };

export type Golpes = { abiertos: readonly { k: string; golpe: Golpe }[]; pasa: Golpe | null; vistos: readonly string[] };
export const SIN_GOLPES: Golpes = { abiertos: [], pasa: null, vistos: [] };

/** No falló: no lo dejaron correr, lo cortaron o se canceló porque falló otro. */
export const NO_ES_FALLA = /doesn't want to proceed|tool use was rejected|Request interrupted by user|Sibling tool call errored|Cancelled: parallel tool call/i;

const COMANDOS = new Set(["Bash", "PowerShell"]);

/** «Lo mismo»: la herramienta y sobre qué. De un comando, sin el `cd`, los filtros ni los espacios de más. */
function claveDe(p: PasoHecho): string {
  const e = p.entrada;
  const s = (x: unknown) => (typeof x === "string" ? x : "");
  if (COMANDOS.has(p.nombre)) return `${p.nombre}:${principales(tramos(s(e.command).replace(/\s*2>&1/g, ""))).map((t) => t.texto.replace(/\s+/g, " ")).join(" && ")}`;
  return `${p.nombre}:${s(e.file_path ?? e.pattern ?? e.query ?? e.url) || JSON.stringify(e)}`;
}

/** Suma un paso terminado. El mismo dos veces no cuenta. */
export function anotarPaso(m: Golpes, p: PasoHecho): Golpes {
  const id = p.id;
  const r = p.resultado;
  if (!id || !r || m.vistos.includes(id) || (r.error && NO_ES_FALLA.test(r.texto))) return m;
  const vistos = [...m.vistos, id].slice(-200);
  const k = claveDe(p);
  const comando = COMANDOS.has(p.nombre) && typeof p.entrada.command === "string" ? p.entrada.command : null;
  const golpe = (tipo: Golpe["tipo"]): Golpe => ({ id, tipo, prueba: comando !== null && esPrueba(comando), que: dichoDe(p.nombre, p.entrada) });
  const otros = m.abiertos.filter((x) => x.k !== k);
  if (r.error) return { abiertos: [...otros, { k, golpe: golpe("fallo") }].slice(-20), pasa: null, vistos };
  // Que salió bien sólo se dice si el comando lo dice: ni recortado por una tubería ni lanzado al fondo.
  const sabido = !p.entrada.run_in_background && (comando === null || resultadoConfiable(comando));
  if (otros.length < m.abiertos.length && sabido) return { abiertos: otros, pasa: golpe("pasa"), vistos };
  return { ...m, pasa: null, vistos };
}

/** Lo que hay que decir ahora: que algo por fin salió o, si no, lo último que sigue fallado. */
export const golpeDeAhora = (m: Golpes): Golpe | null => m.pasa ?? m.abiertos.at(-1)?.golpe ?? null;

export const golpeDe = (pasos: readonly PasoHecho[]): Golpe | null => golpeDeAhora(pasos.reduce(anotarPaso, SIN_GOLPES));

// ---------- ritmo y espera ----------

/** Desde cuándo una respuesta cuenta como rápida (tokens por segundo) y el mensaje más corto que se mide. */
export const RAPIDO_TPS = 80;
const MINIMO_TOKENS = 200;

/** Tokens por segundo del mensaje que empezó en `desde` y va `salida`; `null` si es muy corto para medirlo (o llegó todo junto). */
export function medirRitmo(desde: number, salida: number, ahora: number): number | null {
  const ms = ahora - desde;
  return desde > 0 && ms >= 1000 && salida >= MINIMO_TOKENS ? (salida * 1000) / ms : null;
}

/** Sin nada nuevo durante esto ya se dice «Esperando»; a los 2 min (`sinNovedades`), «Trabado». */
export const ESPERA_MS = 30_000;

// ---------- todo junto ----------

/** `pasa`: ya habló y el audio se está pasando a texto. */
export type Escucha = { como: "escribe" | "habla" | "pasa"; canal: Canal; /** Hay un mensaje en la cola que no pudo salir. */ trabada: boolean };

export type Senales = {
  /** Cuándo llegó lo último del turno (epoch ms); 0: no se sabe. */
  novedad: number;
  /** Tokens por segundo del último mensaje medido. */
  ritmo: number | null;
  escucha: Escucha | null;
};

export type Reaccion = {
  /** Reemplaza al título. */
  titulo: "esperando" | "trabado" | null;
  /** El renglón de abajo de la escena. */
  nota: ({ tipo: "escucha" } & Escucha) | Golpe | null;
  rapido: boolean;
};

export const SIN_REACCION: Reaccion = { titulo: null, nota: null, rapido: false };

export function reaccion(estado: EstadoTrabajo, golpe: Golpe | null, s: Senales | null, ahora: number): Reaccion {
  // Con una pregunta sin contestar, lo que se escribe la contesta y lo que se espera es a la persona.
  if (!s || estado === "esperando") return SIN_REACCION;
  const quieto = s.novedad > 0 && ahora - s.novedad >= ESPERA_MS;
  // Los workers pueden tardar mucho sin que acá llegue nada: eso es esperar, no estar trabado.
  const titulo = !quieto ? null : estado !== "delegando" && sinNovedades(s.novedad, ahora) ? "trabado" : "esperando";
  const nota = s.escucha && s.escucha.canal !== "ahora" ? { tipo: "escucha" as const, ...s.escucha } : golpe;
  return { titulo, nota, rapido: !titulo && s.ritmo !== null && s.ritmo >= RAPIDO_TPS };
}

/** Cuánto se abre el logo con el volumen de la voz (RMS de 0 a 1). */
export const VOZ_TOPE = 1.35;
export const escalaVoz = (nivel: number): number => Math.round((1 + Math.min(1, Math.max(0, nivel) / 0.12) * (VOZ_TOPE - 1)) * 100) / 100;
