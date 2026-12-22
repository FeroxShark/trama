// «Seguir en un chat limpio»: cuándo se ofrece y el mensaje con que arranca el chat nuevo. Puro y sin imports de Node: lo usan el main
// (nucleo.ts) y la ventana (la tarjeta). Lo prueba tests/chat-limpio.test.ts.
import type { Datos } from "./resumen-traspaso.ts";

/**
 * Desde cuándo se ofrece, medido en 77 chats reales (170 compactaciones, 23/11 a 22/12/2026): un chat nuevo arranca con 44.935 tokens de mediana y
 * uno recién compactado con 73.054, pero desde la novena compactación lo que queda pasa de 91.000 (el doble que uno nuevo) y ya no baja. Hay
 * chats que llegan ahí antes: por eso también con tres compactaciones si la última dejó 90.000 o más. Con esta regla lo habrían visto 5 de 77.
 */
export const LIMPIO_COMPACTACIONES = 9;
export const LIMPIO_DEJO = 90_000;
const LIMPIO_MINIMO = 3;

export function ofrecerLimpio(c: { compactaciones?: number | null; dejo?: number | null }): boolean {
  const n = c.compactaciones ?? 0;
  return n >= LIMPIO_COMPACTACIONES || (n >= LIMPIO_MINIMO && (c.dejo ?? 0) >= LIMPIO_DEJO);
}

const ANTERIOR = { es: "anterior", en: "previous" } as const;
const SUFIJO = / \((?:anterior|previous)(?: \d+)?\)$/;
/** Lugar para el sufijo sin pasar el tope de un título (nombres.ts, 200). */
const TOPE_NOMBRE = 180;

/**
 * Cómo se llaman los dos chats: el nuevo se queda con el nombre y el de antes pasa a «… (anterior)», así el nombre lleva siempre al nuevo.
 * Desde uno que ya es «… (anterior)» (el nombre lo tiene otro) el nuevo es «… (2)». `tomados`: los títulos de los demás chats.
 */
export function nombresLimpio(titulo: string, tomados: readonly string[], idioma: "es" | "en"): { nuevo: string; viejo: string } {
  const usados = new Set(tomados);
  const libre = (de: (k: number) => string) => {
    let k = 1;
    while (usados.has(de(k))) k++;
    return de(k);
  };
  if (SUFIJO.test(titulo)) return { nuevo: libre((k) => titulo.replace(SUFIJO, k === 1 ? "" : ` (${k})`)), viejo: titulo };
  const base = [...titulo].slice(0, TOPE_NOMBRE).join("").trim();
  return { nuevo: base, viejo: libre((k) => `${base} (${ANTERIOR[idioma]}${k === 1 ? "" : ` ${k}`})`) };
}

export type WorkerLimpio = { id: string; proyecto: string; titulo: string; estado: string };
export type EntradaLimpio = {
  /** El chat del que sigue: su sesión y el título que se veía. */
  sid: string;
  titulo: string;
  dueno: string;
  datos: Datos;
  /** `<estado>/sesiones/<sid>.md` y la última nota de compactar, si las hay. */
  bitacora: string | null;
  nota: string | null;
  workers: readonly WorkerLimpio[];
  /** Mensajes que esperaban en su cola y preguntas sin contestar: pasan al nuevo por su cuenta; acá se nombran. */
  preguntas: readonly string[];
};

const MARCA = /^\[\[chat-limpio de="([0-9a-f-]{36})" titulo="([^"\n]*)"\]\]\n/;
/** Lo que se recorta (nunca los workers, los pendientes ni las preguntas abiertas). ~3.500 tokens. */
const TOPE_RESTO = 12_000;

const una = (s: string, n: number) => {
  const a = [...s.replace(/\s+/g, " ").trim()];
  return a.length <= n ? a.join("") : `${a.slice(0, n - 1).join("").trimEnd()}…`;
};
const lista = (xs: readonly string[], n: number) => xs.map((x) => `- ${una(x, n)}`).join("\n");

/** Las secciones de la bitácora (`pa --sesion`), por su título en minúsculas; sin los «(nada)». */
function seccionesDe(bitacora: string | null): Map<string, string[]> {
  const r = new Map<string, string[]>();
  let actual: string[] | null = null;
  for (const l of (bitacora ?? "").split("\n")) {
    const h = /^##\s+(.*)$/.exec(l);
    if (h) r.set(h[1]!.trim().toLowerCase(), (actual = []));
    else if (actual && l.trim() && !/^_.*_$/.test(l.trim())) actual.push(l.trimEnd());
  }
  return r;
}

export function textoLimpio(e: EntradaLimpio): string {
  const b = seccionesDe(e.bitacora);
  const seccion = (empieza: string) => [...b].find(([k]) => k.startsWith(empieza))?.[1] ?? [];
  const pendientes = seccion("pendiente").filter((l) => !l.startsWith("- [x]"));
  const enBitacora = new Set([...seccion("en curso"), ...seccion("espera")].flatMap((l) => l.match(/\d{8}-\d{6}-\d+/g) ?? []));
  const workers = [...seccion("en curso"), ...seccion("espera"), ...e.workers.filter((w) => !enBitacora.has(w.id)).map((w) => `- ${w.proyecto} · ${w.id} · ${una(w.titulo, 90)} · ${w.estado}`)];
  const todos = [...new Set(e.datos.pendientes)];
  const fijas: [string, string][] = [
    ["Workers y ramas que ahora son tuyos", workers.join("\n")],
    ["Pendiente", [...pendientes, ...todos.map((t) => `- ${una(t, 200)}`)].join("\n")],
    [`Preguntas que ${e.dueno} todavía no contestó`, lista(e.preguntas, 400)],
  ];
  const pedidos = [e.datos.objetivo, ...e.datos.pedidos].filter(Boolean);
  const resto: [string, string][] = [
    [`Pedidos de ${e.dueno}`, seccion("pedidos").length ? seccion("pedidos").join("\n") : lista(pedidos.slice(0, 1).concat(pedidos.slice(1).slice(-14)), 260)],
    ["No perder", seccion("no perder").join("\n")],
    [`Decisiones de ${e.dueno}`, lista(e.datos.preguntas.slice(-10), 400)],
    ["Decisiones tomadas en el camino", lista(e.datos.decisiones.slice(-10), 220)],
    ["Nota que dejaste antes de compactar", e.nota ? una(e.nota, 3000) : ""],
    ["Cómo quedó", una(e.datos.estado, 1800)],
    ["Hecho", seccion("hecho").slice(-10).join("\n")],
    ["Archivos que se tocaron", lista(e.datos.archivos.slice(-20), 160)],
  ];
  const cabeza = [
    `[[chat-limpio de="${e.sid}" titulo="${una(e.titulo, 120).replace(/["\n]/g, "'")}"]]`,
    `Este chat sigue uno que quedó largo. Abajo está lo que había: es contexto, no un pedido nuevo. Los avisos de esos workers te llegan a vos y la bitácora (\`pa --sesion\`) ya es tuya. Si te falta un detalle, el chat anterior es la sesión ${e.sid}.`,
    "Contestá sólo una línea que empiece con «Retomo» (en qué estabas) y siga con «falta» (lo próximo). No lances nada ni leas archivos hasta que te escriban o llegue un aviso.",
  ].join("\n");
  const pintar = ([t, c]: [string, string]) => (c.trim() ? `\n\n## ${t}\n${c.trim()}` : "");
  let cuerpo = "";
  for (const s of resto) {
    const p = pintar(s);
    const queda = TOPE_RESTO - cuerpo.length;
    if (p.length <= queda) cuerpo += p;
    else if (queda > 400) cuerpo += `${p.slice(0, queda - 2).trimEnd()} …`;
  }
  return cabeza + fijas.map(pintar).join("") + cuerpo;
}

export type LimpioVista = { de: string; titulo: string; cuerpo: string; workers: number; pendientes: number; preguntas: number };
/** El primer mensaje de un chat limpio, para la tarjeta; `null` si no lo es. */
export function leerLimpio(texto: string): LimpioVista | null {
  const m = MARCA.exec(texto);
  if (!m) return null;
  const k = texto.indexOf("\n\n## ");
  const cuerpo = k < 0 ? "" : texto.slice(k + 2);
  // Lo fijo va primero y es nuestro: los títulos de `textoLimpio`.
  const cuantos = (titulo: string) => (cuerpo.split(/^## /m).find((s) => s.startsWith(titulo))?.match(/^- /gm) ?? []).length;
  return { de: m[1]!, titulo: m[2]!, cuerpo, workers: cuantos("Workers y ramas"), pendientes: cuantos("Pendiente"), preguntas: cuantos("Preguntas que") };
}
