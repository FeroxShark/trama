// El título de un chat (líder) que ya se mostró no cambia solo. Lo que dice un transcript cambia solo (Claude Code reescribe su
// `ai-title`, un transcript ilegible un instante o releído tras un reinicio da otra cosa) y la barra se veía distinta. Acá se
// guarda, por sesión, lo que se mostró y de dónde salió (`titulos-fijos.json`, estado de la app). Su `origen`:
//   - `mano`: lo puso la persona desde Trama. Vive aparte (`nombres.json`, `titulos`), gana sobre todo y no se pisa nunca.
//   - `claude-code`: el `/rename` o el nombre de sesión que la persona eligió en Claude Code. Se vuelve a leer en cada vuelta (un
//     /rename nuevo lo reemplaza), se sigue mostrando si deja de verse y lo automático no lo pisa.
//   - `auto`: lo puso Trama. `provisorio` mientras ningún mensaje alcanza (el recorte del primero) y `final` con nombre. El nombre
//     lo escribe un modelo una vez (`nombre-modelo.ts`, `modelo`); hasta entonces, o si no puede, vale la heurística.
// El origen se guarda: no se adivina por la forma del nombre (un «trama-cc» puesto a mano se queda).
// El archivo y su escritura atómica llegan por parámetro: lo prueba `tests/titulo-estable.test.ts`.
import { readFile } from "node:fs/promises";
import { esDeLaApp } from "./nombre-corto.ts";
import { nombreDeCodigo, nombreInterno, type Tema, tituloCorto } from "./tema.ts";

export type Fase = "manual" | "provisorio" | "final";
export type Origen = "mano" | "claude-code" | "auto";
export type Fijo = { titulo: string; fase: Fase; origen: Origen; /** El automático lo escribió el modelo: no se vuelve a pedir. */ modelo?: true; /** Veces que el modelo no dio un nombre. */ fallos?: number };
/** Con tantos intentos sin nombre, queda el de la heurística. */
export const FALLOS_MAX = 3;
export type Fijos = Record<string, Fijo>;

const util = (s: string | null | undefined) => (s && !nombreInterno(s) ? s : null);

/** Lo puesto a mano en Claude Code: el `/rename` o el nombre de sesión que eligió la persona (`nombrePuesto`), nunca el interno de la app. */
export const manualDe = (t: Pick<Tema, "custom">, sesion: string): string | null => util(t.custom) ?? util(sesion);

/**
 * Qué título mostrar y qué hay que guardar (`fijar`, o `null` si ya está guardado). Puro.
 * `fijo`: lo que se mostró antes. `corto`: la «tarea corta» de sus pedidos, si ya hay uno que sirva.
 */
export function decidirTitulo(fijo: Fijo | undefined, t: Pick<Tema, "custom" | "primero">, sesion: string, corto?: string | null): { titulo: string; fijar: Fijo | null } {
  const manual = manualDe(t, sesion);
  if (manual) return { titulo: manual, fijar: fijo?.origen === "claude-code" && fijo.titulo === manual ? null : { titulo: manual, fase: "manual", origen: "claude-code" } };
  // Lo puesto a mano que dejó de verse no vuelve a lo automático, y lo automático no se regenera.
  if (fijo && (fijo.origen !== "auto" || fijo.fase === "final")) return { titulo: fijo.titulo, fijar: null };
  if (corto) return { titulo: corto, fijar: { titulo: corto, fase: "final", origen: "auto", ...(fijo?.fallos ? { fallos: fijo.fallos } : {}) } };
  if (fijo) return { titulo: fijo.titulo, fijar: null };
  const recorte = t.primero && !esDeLaApp(t.primero) ? tituloCorto(t.primero) : "";
  return { titulo: recorte, fijar: recorte ? { titulo: recorte, fase: "provisorio", origen: "auto" } : null };
}

/**
 * Una entrada del archivo. Las de antes de guardar el origen: lo «a mano» es de Claude Code, salvo que tenga forma de nombre de
 * código (entraba así el derivado de la sesión; es lo único que hay para distinguirlo, y sólo para esas), y lo demás, automático.
 */
function fijoDe(f: any): Fijo | null {
  if (typeof f?.titulo !== "string" || f.titulo === "" || (f.fase !== "manual" && f.fase !== "provisorio" && f.fase !== "final")) return null;
  const guardado = f.origen === "mano" || f.origen === "claude-code" || f.origen === "auto" ? (f.origen as Origen) : null;
  if (!guardado && f.fase === "manual" && nombreDeCodigo(f.titulo)) return null;
  return {
    titulo: f.titulo,
    fase: f.fase,
    origen: guardado ?? (f.fase === "manual" ? "claude-code" : "auto"),
    ...(f.modelo === true ? { modelo: true as const } : {}),
    ...(typeof f.fallos === "number" && f.fallos > 0 ? { fallos: f.fallos } : {}),
  };
}

/** Cómo se llama en el historial un chat que salió de la barra: como se llamaba, salvo que su transcript traiga un `/rename` (`puesto`). */
export const tituloDeHistorial = (v: { sid: string; titulo: string; puesto?: true }, visto: (sid: string) => string | undefined): string => (v.puesto ? v.titulo : (visto(v.sid) ?? v.titulo));

const VERSION = 1;

const deTexto = (crudo: string): Fijos | null => {
  try {
    const j = JSON.parse(crudo);
    if (j?.version !== VERSION || !j.fijos || typeof j.fijos !== "object" || Array.isArray(j.fijos)) return null;
    const r: Fijos = {};
    for (const [sid, f] of Object.entries<any>(j.fijos)) {
      const fijo = fijoDe(f);
      if (fijo) r[sid] = fijo;
    }
    return r;
  } catch {
    return null;
  }
};

/**
 * El almacén de lo mostrado. Un archivo que falta es "todavía nada"; uno que no se pudo leer (roto a medias, bloqueado) se
 * prueba con el `.bak` y, si tampoco, NO se escribe nada encima (se sigue sin recordar, pero no se pisa lo guardado).
 */
export function almacenTitulos(archivo: string, escribir: (archivo: string, texto: string) => Promise<void>) {
  let fijos: Fijos | null = null;
  let seguro = true;
  let cola: Promise<void> = Promise.resolve();

  async function cargar(): Promise<Fijos> {
    if (fijos) return fijos;
    let crudo: string | null = null;
    let codigo: string | undefined;
    try {
      crudo = await readFile(archivo, "utf8");
    } catch (e) {
      codigo = (e as NodeJS.ErrnoException)?.code;
    }
    let leido = crudo !== null ? deTexto(crudo) : null;
    if (!leido) leido = await readFile(`${archivo}.bak`, "utf8").then(deTexto, () => null);
    if (!leido && !(crudo === null && codigo === "ENOENT")) {
      // Ilegible y sin respaldo: no se recuerda (la próxima vuelta reintenta) y no se escribe encima.
      seguro = false;
      return {};
    }
    seguro = true;
    return (fijos = leido ?? {});
  }

  function guardar(f: Fijos): void {
    const texto = JSON.stringify({ version: VERSION, fijos: f });
    cola = cola
      .then(() => escribir(archivo, texto))
      .then(() => escribir(`${archivo}.bak`, texto).catch(() => {}))
      .catch(() => {});
  }

  return {
    /** El título a mostrar para `sid`, guardando lo que haga falta. */
    async titulo(sid: string, t: Pick<Tema, "custom" | "primero">, sesion: string, corto?: string | null): Promise<string> {
      const f = await cargar();
      const r = decidirTitulo(f[sid], t, sesion, corto);
      if (r.fijar && seguro) {
        f[sid] = r.fijar;
        if (fijos) guardar(f);
      }
      return r.titulo;
    },
    /** La conversación sigue en otro session_id (resumen, copia antes de una compactación): se lleva el título que tenía. */
    async heredar(de: string, a: string): Promise<void> {
      const f = await cargar();
      if (!f[de] || !seguro) return;
      f[a] = f[de];
      if (fijos) guardar(f);
    },
    /** ¿Falta que un modelo le ponga nombre? Sólo a lo automático ya mostrado, y hasta `FALLOS_MAX` intentos. */
    quiereModelo(sid: string): boolean {
      const f = fijos?.[sid];
      return !!f && f.origen === "auto" && !f.modelo && (f.fallos ?? 0) < FALLOS_MAX;
    },
    /** El nombre que escribió el modelo: queda. Si mientras tanto llegó uno puesto a mano, no lo pisa. */
    async ponerModelo(sid: string, titulo: string): Promise<void> {
      const f = await cargar();
      if (!seguro || f[sid]?.origen !== "auto") return;
      f[sid] = { titulo, fase: "final", origen: "auto", modelo: true };
      if (fijos) guardar(f);
    },
    async falloModelo(sid: string): Promise<void> {
      const f = await cargar();
      const x = f[sid];
      if (!seguro || x?.origen !== "auto") return;
      f[sid] = { ...x, fallos: (x.fallos ?? 0) + 1 };
      if (fijos) guardar(f);
    },
    /** Lo que se mostró de `sid` (si el archivo ya se leyó), sin calcular nada. */
    visto: (sid: string): string | undefined => fijos?.[sid]?.titulo,
    cargar,
    /** Espera a que lo pendiente esté en disco (para los tests). */
    vaciar: () => cola,
  };
}
