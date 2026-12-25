// Lo que la app recuerda entre aperturas: `~/.local/state/hilos/preferencias.json`.
// El último esfuerzo que el usuario eligió para cada modelo en Nueva tarea (id de
// modelo → effort), el idioma de la interfaz, el tamaño de letra, las fuentes y
// los mensajes tiernos (Ajustes) y si el panel de consumo está a la vista.
// Se escribe sólo cuando cambia algo (pocas veces): sin debounce.
import { readFileSync } from "node:fs";
import path from "node:path";
import { ESTADO, escribirAtomico } from "./pa.ts";
import { silencio } from "./log.ts";
import { esModeloDictado } from "./dictado-modelos.ts";
import { aplicarOpGuias, normalizarGuias, type EstadoGuias } from "./guias-estado.ts";
import type { ModoAvisoLider } from "./avisos-worker.ts";
import { CONFIG_LIMPIEZA_DEFAULT, configLimpieza, limpiezaGuardada, type ConfigLimpieza } from "./limpieza-pa.ts";
import { esPrefCache, type PrefCache } from "./cache-pregunta.ts";
import { CONFIG_SIN_CONTESTAR, configSinContestar, type ConfigSinContestar } from "./sin-contestar.ts";
import { compararVersiones, versionNormal } from "./novedades-cambios.ts";
import { esTerminalAgentes, TERMINAL_AGENTES_DEFAULT, type TerminalAgentes } from "./terminal-agentes.ts";
import { crearFiel, discoFiel, fusionarClaves } from "./archivo-fiel.ts";
import { guardadoSeguro } from "./reintento.ts";

const ARCHIVO = path.join(ESTADO, "preferencias.json");
const VERSION = 1;

export type Idioma = "en" | "es";
/**
 * Tamaño de letra (px del texto base) y fuentes de la interfaz y del código.
 * Acá sólo se guardan: qué ids existen y entre qué px lo sabe el renderer
 * (src/tipografia.ts), que lleva a default lo que no conoce.
 */
export type TemaMio = { fondo: string; superficie: string; texto: string; acento: string };

/** El estilo de la ventana (tres formas de repartir vidrio y negro: ver estilos-ventana.css). Sin el campo, `vidrio`. */
export type EstiloVentana = "vidrio" | "ventana" | "islas";
export const ESTILOS_VENTANA = ["vidrio", "ventana", "islas"] as const;
export const ESTILO_DEFECTO: EstiloVentana = "vidrio";
export const esEstiloVentana = (x: unknown): x is EstiloVentana => x === "vidrio" || x === "ventana" || x === "islas";

export type Apariencia = {
  letra?: number;
  fuente?: string;
  mono?: string;
  tema?: string;
  acento?: string | null;
  mio?: TemaMio | null;
  estilo?: EstiloVentana;
};

function normalizarHex(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : null;
}

function esTemaMio(v: unknown): v is TemaMio {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    normalizarHex(o.fondo) !== null &&
    normalizarHex(o.superficie) !== null &&
    normalizarHex(o.texto) !== null &&
    normalizarHex(o.acento) !== null
  );
}

function limpiarTemaMio(v: TemaMio): TemaMio {
  return {
    fondo: normalizarHex(v.fondo)!,
    superficie: normalizarHex(v.superficie)!,
    texto: normalizarHex(v.texto)!,
    acento: normalizarHex(v.acento)!,
  };
}
/** Qué muestra la barra: los líderes con sus workers colgando (`todo`) o sólo los líderes. */
/** `tiernos`: los mensajes tiernos (B17); sin el campo, prendidos. */
/** `autoIntegrar`: "Integrar solo lo seguro" de Ramas (B22); sin el campo, prendido. */
/** `consumo`: el panel de consumo (a la derecha) está a la vista; sin el campo, oculto. */
/** `avisarWorkers`: la notificación de escritorio (y del celular) cuando un worker falla o terminan todos los de una tanda; sin el campo, prendida. */
/** `avisarEspera`: la notificación de escritorio cuando un líder te espera y la ventana no tiene el foco; sin el campo, prendida. */
/** `bienvenida`: la pantalla de primer arranque ya se vio (o se cerró); sin el campo, se muestra. */
/** `dictadoModelo`: el modelo de Handy con que se transcribe el dictado (dictado-modelos.ts); sin el campo, Whisper Large v3 Turbo. */
/** `terminalAgentes`: en Windows, la terminal de líderes y workers (terminal-agentes.ts); sin el campo, PowerShell. */
export type Preferencias = {
  effort: Record<string, string>;
  idioma?: Idioma;
  tiernos?: boolean;
  terminalAgentes?: TerminalAgentes;
  avisarEspera?: boolean;
  /** `vidrio`: la ventana translúcida (vidrio.ts); sin el campo, según la sesión (prendida con Hyprland). Se aplica al reiniciar. */
  vidrio?: boolean;
  avisarWorkers?: boolean;
  /** `avisoLider`: cómo se avisa al líder de un worker que termina (avisos-worker.ts); sin el campo, al terminar la tanda. */
  avisoLider?: ModoAvisoLider;
  /** `cacheVencida`: qué hacer con el primer mensaje cuando la caché venció y el contexto es grande (cache-pregunta.ts); sin el campo, preguntar. */
  cacheVencida?: PrefCache;
  autoIntegrar?: boolean;
  consumo?: boolean;
  dictadoModelo?: string;
  bienvenida?: boolean;
  /** `novedades`: la última versión cuyas novedades se cerraron con «Listo» (X.Y.Z); sin el campo, ninguna (src/datos/novedades.ts). */
  novedades?: string;
  /** `queCambio`: la última versión cuya pantalla «Qué cambió» se cerró (X.Y.Z); sin el campo, nunca se vio (src/novedades). */
  queCambio?: string;
  /** `guias`: qué guías de pantalla ya se vieron (versión por id) y si están apagadas (src/guia); sin el campo, todas por ver. */
  guias?: EstadoGuias;
  /** `limpieza`: la limpieza de worktrees y ramas viejos de `pa` (limpieza-pa.ts): la pasada semanal, los días de antigüedad (7), si comprime las conversaciones de workers y si la persona ya contestó el aviso (hasta entonces no corre nada). */
  limpieza?: ConfigLimpieza;
  /** `sinContestar`: el aviso al panel del celular de un líder sin contestar (sin-contestar.ts); sin el campo, prendido a los 30 min y sin dirección (no manda nada). */
  sinContestar?: ConfigSinContestar;
  /** `datosApagado`: en qué proveedores la persona dijo que apagó el uso de sus chats para entrenar, y qué día (AAAA-MM-DD). Trama no lo puede comprobar. */
  datosApagado?: Record<string, string>;
} & Apariencia;

let prefs: Preferencias | null = null;

const texto = (r: unknown): r is Record<string, string> =>
  !!r && typeof r === "object" && Object.values(r).every((v) => typeof v === "string");
const esIdioma = (x: unknown): x is Idioma => x === "en" || x === "es";
const esAvisoLider = (x: unknown): x is ModoAvisoLider => x === "tanda" || x === "worker";
const esLetra = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 8 && x <= 40;
const esFuente = (x: unknown): x is string => typeof x === "string" && /^[a-z0-9-]{1,32}$/.test(x);

/** Sólo «proveedor → día»; lo que no tiene esa forma se descarta. */
export const datosApagadoValido = (x: unknown): Record<string, string> =>
  x && typeof x === "object" && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).filter(([k, v]) => /^[a-z][a-z0-9-]{0,31}$/.test(k) && typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)).slice(0, 50))
    : {};

function desde(j: {
  version?: unknown;
  effort?: unknown;
  idioma?: unknown;
  letra?: unknown;
  fuente?: unknown;
  mono?: unknown;
  tema?: unknown;
  acento?: unknown;
  mio?: unknown;
  estilo?: unknown;
  tiernos?: unknown;
  terminalAgentes?: unknown;
  avisarEspera?: unknown;
  vidrio?: unknown;
  avisarWorkers?: unknown;
  avisoLider?: unknown;
  cacheVencida?: unknown;
  vista?: unknown;
  autoIntegrar?: unknown;
  consumo?: unknown;
  dictadoModelo?: unknown;
  bienvenida?: unknown;
  novedades?: unknown;
  queCambio?: unknown;
  guias?: unknown;
  limpieza?: unknown;
  sinContestar?: unknown;
  datosApagado?: unknown;
}): Preferencias {
  if (j.version !== VERSION) return { effort: {} };
  const p: Preferencias = { effort: texto(j.effort) ? j.effort : {} };
  if (esIdioma(j.idioma)) p.idioma = j.idioma;
  if (esLetra(j.letra)) p.letra = j.letra;
  if (esFuente(j.fuente)) p.fuente = j.fuente;
  if (esFuente(j.mono)) p.mono = j.mono;
  if (esFuente(j.tema)) p.tema = j.tema;
  const ac = normalizarHex(j.acento);
  if (ac) p.acento = ac;
  if (esTemaMio(j.mio)) p.mio = limpiarTemaMio(j.mio);
  if (esEstiloVentana(j.estilo)) p.estilo = j.estilo;
  if (typeof j.tiernos === "boolean") p.tiernos = j.tiernos;
  if (esTerminalAgentes(j.terminalAgentes)) p.terminalAgentes = j.terminalAgentes;
  if (typeof j.avisarEspera === "boolean") p.avisarEspera = j.avisarEspera;
  if (typeof j.vidrio === "boolean") p.vidrio = j.vidrio;
  if (typeof j.avisarWorkers === "boolean") p.avisarWorkers = j.avisarWorkers;
  if (esAvisoLider(j.avisoLider)) p.avisoLider = j.avisoLider;
  if (esPrefCache(j.cacheVencida) && j.cacheVencida !== "preguntar") p.cacheVencida = j.cacheVencida;
  if (typeof j.autoIntegrar === "boolean") p.autoIntegrar = j.autoIntegrar;
  if (typeof j.consumo === "boolean") p.consumo = j.consumo;
  if (esModeloDictado(j.dictadoModelo)) p.dictadoModelo = j.dictadoModelo;
  if (typeof j.bienvenida === "boolean") p.bienvenida = j.bienvenida;
  if (versionNormal(j.novedades)) p.novedades = versionNormal(j.novedades)!;
  if (versionNormal(j.queCambio)) p.queCambio = versionNormal(j.queCambio)!;
  if (j.guias && typeof j.guias === "object") p.guias = normalizarGuias(j.guias);
  if (j.limpieza && typeof j.limpieza === "object") p.limpieza = limpiezaGuardada(j.limpieza);
  if (j.sinContestar && typeof j.sinContestar === "object") p.sinContestar = configSinContestar(CONFIG_SIN_CONTESTAR, j.sinContestar);
  const datos = datosApagadoValido(j.datosApagado);
  if (Object.keys(datos).length) p.datosApagado = datos;
  return p;
}

/** `preferencias.json` sin volver a los valores de fábrica por una mala lectura (archivo-fiel.ts). */
const archivo = crearFiel<Preferencias>({
  disco: discoFiel(ARCHIVO, (f, t) => escribirAtomico(f, t, { firme: true }), escribirAtomico),
  version: VERSION,
  deJson: desde,
  aTexto: (p) => JSON.stringify({ version: VERSION, ...p }),
  vacio: () => ({ effort: {} }),
  fusionar: (base, mio, disco) => fusionarClaves(base, mio, disco, true),
  ver: () => prefs,
  poner: (p) => (prefs = p),
  fallo: silencio("preferencias"),
});

export async function leerPreferencias(): Promise<Preferencias> {
  return archivo.datos();
}

/** El JSON guardado, síncrono; si el archivo no se puede leer, está roto o es de otra versión, el de su respaldo. */
function leerYa(): Parameters<typeof desde>[0] {
  for (const f of [ARCHIVO, `${ARCHIVO}.bak`]) {
    try {
      const j = JSON.parse(readFileSync(f, "utf8"));
      if (j?.version === VERSION) return j;
    } catch {}
  }
  return {};
}

/** El idioma guardado, síncrono: el main lo pone en la query antes de cargar la página (sin parpadeo). */
export function idiomaGuardado(): Idioma | null {
  if (prefs) return prefs.idioma ?? null;
  try {
    return desde(leerYa()).idioma ?? null;
  } catch {
    return null;
  }
}

/** Tamaño de letra y fuentes guardados, síncrono: van en la query como el idioma. */
export function aparienciaGuardada(): Apariencia {
  let p = prefs;
  if (!p) {
    try {
      p = desde(leerYa());
    } catch {
      return {};
    }
  }
  return {
    letra: p.letra,
    fuente: p.fuente,
    mono: p.mono,
    tema: p.tema,
    acento: p.acento ?? null,
    mio: p.mio ?? null,
    estilo: p.estilo ?? ESTILO_DEFECTO,
  };
}

// Escribe `prefs`, la copia en memoria que todos cambian: un reintento lleva lo último elegido.
const guardar = guardadoSeguro(() => archivo.guardar(), { fallo: silencio("preferencias") });

/** Largo máximo de un modelo o un esfuerzo guardado. */
const TOPE_CLAVE = 100;

export async function guardarEffort(modelo: string, effort: string) {
  if (typeof modelo !== "string" || typeof effort !== "string" || !modelo || !effort) return;
  // Un cliente de la tailnet no puede hacer crecer preferencias.json con claves o valores enormes.
  if (modelo.length > TOPE_CLAVE || effort.length > TOPE_CLAVE) return;
  const p = await leerPreferencias();
  if (p.effort[modelo] === effort) return;
  p.effort[modelo] = effort;
  await guardar();
}

export async function guardarIdioma(idioma: unknown) {
  if (!esIdioma(idioma)) return;
  const p = await leerPreferencias();
  if (p.idioma === idioma) return;
  p.idioma = idioma;
  await guardar();
}

/** Sólo lo que viene y es válido; lo demás queda como estaba. */
export async function guardarApariencia(a: unknown) {
  if (!a || typeof a !== "object") return;
  const { letra, fuente, mono, tema, acento, mio, estilo } = a as Record<string, unknown>;
  const p = await leerPreferencias();
  let cambio = false;
  if (esLetra(letra) && p.letra !== letra) (p.letra = letra), (cambio = true);
  if (esFuente(fuente) && p.fuente !== fuente) (p.fuente = fuente), (cambio = true);
  if (esFuente(mono) && p.mono !== mono) (p.mono = mono), (cambio = true);
  if (esFuente(tema) && p.tema !== tema) (p.tema = tema), (cambio = true);
  if (esEstiloVentana(estilo) && (p.estilo ?? ESTILO_DEFECTO) !== estilo) (p.estilo = estilo), (cambio = true);
  if (acento === null) {
    if (p.acento !== undefined) (delete p.acento), (cambio = true);
  } else {
    const ac = normalizarHex(acento);
    if (ac && p.acento !== ac) (p.acento = ac), (cambio = true);
  }
  if (mio === null) {
    if (p.mio !== undefined) (delete p.mio), (cambio = true);
    if (p.tema === "mio") (p.tema = "grafito"), (cambio = true);
  } else if (esTemaMio(mio)) {
    const limpio = limpiarTemaMio(mio);
    if (
      !p.mio ||
      p.mio.fondo !== limpio.fondo ||
      p.mio.superficie !== limpio.superficie ||
      p.mio.texto !== limpio.texto ||
      p.mio.acento !== limpio.acento
    ) {
      p.mio = limpio;
      cambio = true;
    }
  }
  if (cambio) await guardar();
}

/** Los mensajes tiernos guardados, síncrono como el idioma: van en la query. Sin nada guardado, prendidos. */
export function tiernosGuardados(): boolean {
  if (prefs) return prefs.tiernos !== false;
  try {
    return desde(leerYa()).tiernos !== false;
  } catch {
    return true;
  }
}

export async function guardarTiernos(si: unknown) {
  if (typeof si !== "boolean") return;
  const p = await leerPreferencias();
  if ((p.tiernos !== false) === si) return;
  p.tiernos = si;
  await guardar();
}

/** El aviso de "te espera" guardado, síncrono como los tiernos: va en la query. Sin nada guardado, prendido. */
export function avisarEsperaGuardado(): boolean {
  if (prefs) return prefs.avisarEspera !== false;
  try {
    return desde(leerYa()).avisarEspera !== false;
  } catch {
    return true;
  }
}

export async function guardarAvisarEspera(si: unknown) {
  if (typeof si !== "boolean") return;
  const p = await leerPreferencias();
  if ((p.avisarEspera !== false) === si) return;
  p.avisarEspera = si;
  await guardar();
}

/** La ventana translúcida elegida, síncrona: la lee main.ts al crear la ventana. `undefined`: sin elegir. */
export function vidrioGuardado(): boolean | undefined {
  try {
    return (prefs ?? desde(leerYa())).vidrio;
  } catch {
    return undefined;
  }
}

export async function guardarVidrio(si: unknown) {
  if (typeof si !== "boolean") return;
  const p = await leerPreferencias();
  if (p.vidrio === si) return;
  p.vidrio = si;
  await guardar();
}

/** El aviso de workers guardado, síncrono como el de "te espera": va en la query. Sin nada guardado, prendido. */
export function avisarWorkersGuardado(): boolean {
  if (prefs) return prefs.avisarWorkers !== false;
  try {
    return desde(leerYa()).avisarWorkers !== false;
  } catch {
    return true;
  }
}

export async function guardarAvisarWorkers(si: unknown) {
  if (typeof si !== "boolean") return;
  const p = await leerPreferencias();
  if ((p.avisarWorkers !== false) === si) return;
  p.avisarWorkers = si;
  await guardar();
}

/** Cómo se avisa al líder de un worker (Ajustes > General): sin nada guardado, al terminar la tanda. Síncrono, como el de workers. */
export function avisoLiderGuardado(): ModoAvisoLider {
  if (prefs) return prefs.avisoLider ?? "tanda";
  try {
    return desde(leerYa()).avisoLider ?? "tanda";
  } catch {
    return "tanda";
  }
}

export async function guardarAvisoLider(v: unknown) {
  if (!esAvisoLider(v)) return;
  const p = await leerPreferencias();
  if ((p.avisoLider ?? "tanda") === v) return;
  p.avisoLider = v;
  await guardar();
}

/** La limpieza de `pa` (Ajustes > Proyectos): sin nada guardado, apagada, a los 7 días y con el aviso sin contestar. */
export async function leerLimpieza(): Promise<ConfigLimpieza> {
  return { ...CONFIG_LIMPIEZA_DEFAULT, ...(await leerPreferencias()).limpieza };
}

/** Guarda lo que cambió (`auto`, `dias`, `comprimir`); lo que no vale se ignora. Devuelve lo que quedó. */
export async function guardarLimpieza(cambio: unknown): Promise<ConfigLimpieza> {
  const p = await leerPreferencias();
  const actual = { ...CONFIG_LIMPIEZA_DEFAULT, ...p.limpieza };
  const nueva = configLimpieza(actual, cambio);
  if (nueva.auto !== actual.auto || nueva.dias !== actual.dias || nueva.comprimir !== actual.comprimir || nueva.contestado !== actual.contestado) {
    p.limpieza = nueva;
    await guardar();
  }
  return nueva;
}

/** "Integrar solo lo seguro" (B22): prendido o apagado. Devuelve si cambió. */
export async function guardarAutoIntegrar(si: unknown): Promise<boolean> {
  if (typeof si !== "boolean") return false;
  const p = await leerPreferencias();
  if ((p.autoIntegrar !== false) === si) return false;
  p.autoIntegrar = si;
  await guardar();
  return true;
}

/**
 * La terminal de los agentes, síncrona: la leen el líder al arrancar y `pa` al lanzar un worker (cada uno en su proceso, sin
 * esperar la app). Sin nada guardado, PowerShell.
 */
export function terminalAgentesGuardada(): TerminalAgentes {
  if (prefs) return prefs.terminalAgentes ?? TERMINAL_AGENTES_DEFAULT;
  try {
    return desde(leerYa()).terminalAgentes ?? TERMINAL_AGENTES_DEFAULT;
  } catch {
    return TERMINAL_AGENTES_DEFAULT;
  }
}

/** La terminal de los agentes (Ajustes > General, sólo en Windows): al toque y a preferencias.json. */
export async function guardarTerminalAgentes(t: unknown): Promise<boolean> {
  if (!esTerminalAgentes(t)) return false;
  const p = await leerPreferencias();
  if ((p.terminalAgentes ?? TERMINAL_AGENTES_DEFAULT) === t) return false;
  p.terminalAgentes = t;
  await guardar();
  return true;
}

/** El panel de consumo a la vista, síncrono como la vista de la barra: va en la query. Sin nada guardado, oculto. */
export function consumoGuardado(): boolean {
  if (prefs) return prefs.consumo === true;
  try {
    return desde(leerYa()).consumo === true;
  } catch {
    return false;
  }
}

export async function guardarConsumo(si: unknown) {
  if (typeof si !== "boolean") return;
  const p = await leerPreferencias();
  if ((p.consumo === true) === si) return;
  p.consumo = si;
  await guardar();
}

/** El modelo del dictado que se eligió en Ajustes (rige desde la próxima transcripción). Devuelve si cambió. */
export async function guardarDictadoModelo(id: unknown): Promise<boolean> {
  if (!esModeloDictado(id)) return false;
  const p = await leerPreferencias();
  if (p.dictadoModelo === id) return false;
  p.dictadoModelo = id;
  await guardar();
  return true;
}

/**
 * ¿Hay que abrir la bienvenida sola? Sí si nunca se vio. Una corrida de prueba (bench, captura, pruebas, fixtures: las mismas
 * señales de `enPrueba`, `aislar.ts`) dice que no, para que ningún script la encuentre encima de lo que mira.
 */
export async function bienvenidaPendiente(): Promise<boolean> {
  const e = process.env;
  if (e.HILOS_BENCH || e.HILOS_CAPTURA || e.HILOS_CAPTURA_PNG || e.HILOS_PRUEBA || e.HILOS_GUION || e.HILOS_FIXTURES === "1") return false;
  return (await leerPreferencias()).bienvenida !== true;
}

export async function guardarBienvenida(si: unknown) {
  if (typeof si !== "boolean") return;
  const p = await leerPreferencias();
  if ((p.bienvenida === true) === si) return;
  p.bienvenida = si;
  await guardar();
}

/** Una corrida de prueba (bench, captura, pruebas, fixtures): ninguna abre avisos ni guardas por su cuenta. */
const corridaDePrueba = () => {
  const e = process.env;
  return !!(e.HILOS_BENCH || e.HILOS_CAPTURA || e.HILOS_CAPTURA_PNG || e.HILOS_PRUEBA || e.HILOS_GUION || e.HILOS_FIXTURES === "1");
};

/**
 * La última versión de la que se cerraron las novedades (`vista`), para decidir qué mostrar al arrancar con `actual`.
 * Primera instalación (la bienvenida sin ver y nada guardado): se anota `actual` y no hay nada que contar. Ya usaba Trama antes de
 * que existieran las novedades: `null` (se muestra sólo la de ahora). Una corrida de prueba dice que ya está vista.
 */
export async function novedadesVista(actual: string | null): Promise<string | null> {
  const a = versionNormal(actual);
  if (!a) return null;
  if (corridaDePrueba()) return a;
  const p = await leerPreferencias();
  if (p.novedades) return p.novedades;
  if (p.bienvenida === true) return null;
  p.novedades = a;
  await guardar();
  return a;
}

/** «Listo»: las novedades hasta esa versión ya se vieron. Nunca retrocede (volver a una versión vieja no las reabre). */
export async function guardarNovedadesVista(v: unknown) {
  const n = versionNormal(v);
  if (!n) return;
  const p = await leerPreferencias();
  if (p.novedades && compararVersiones(p.novedades, n) >= 0) return;
  p.novedades = n;
  await guardar();
}

/**
 * La última versión cuya pantalla «Qué cambió» se cerró. Primera instalación (ni bienvenida ni novedades guardadas): se anota
 * `actual` y no hay nada que mostrar. Ya usaba Trama y nunca la vio: `null`. Una corrida de prueba dice que ya está vista.
 * Se llama antes que `novedadesVista`, que en una instalación nueva anota `novedades` y la haría parecer usada.
 */
export async function queCambioVista(actual: string | null): Promise<string | null> {
  const a = versionNormal(actual);
  if (!a) return null;
  if (corridaDePrueba()) return a;
  const p = await leerPreferencias();
  if (p.queCambio) return p.queCambio;
  if (p.bienvenida === true || p.novedades) return null;
  p.queCambio = a;
  await guardar();
  return a;
}

/** Salir de «Qué cambió», de cualquier forma. Nunca retrocede. */
export async function guardarQueCambio(v: unknown) {
  const n = versionNormal(v);
  if (!n) return;
  const p = await leerPreferencias();
  if (p.queCambio && compararVersiones(p.queCambio, n) >= 0) return;
  p.queCambio = n;
  await guardar();
}

/**
 * El estado de las guías de pantalla. Una corrida de prueba (las mismas señales que la bienvenida) las trae apagadas, para que ningún
 * script encuentre un globo encima de lo que mira.
 */
export async function guiasEstado(): Promise<EstadoGuias> {
  const e = process.env;
  const g = normalizarGuias((await leerPreferencias()).guias);
  if (e.HILOS_BENCH || e.HILOS_CAPTURA || e.HILOS_CAPTURA_PNG || e.HILOS_PRUEBA || e.HILOS_GUION || e.HILOS_FIXTURES === "1") return { ...g, off: true };
  return g;
}

/** Un cambio de las guías (vista, apagar/prender, reiniciar); lo inválido se ignora. Devuelve el estado que quedó. */
export async function guardarGuias(op: unknown): Promise<EstadoGuias> {
  const p = await leerPreferencias();
  const antes = normalizarGuias(p.guias);
  const despues = aplicarOpGuias(antes, op);
  if (despues !== antes) {
    p.guias = despues;
    await guardar();
  }
  return despues;
}

/** Lo que se recordó para el primer mensaje con la caché vencida (Ajustes > General); `preguntar` borra lo recordado. */
export async function guardarCacheVencida(v: unknown) {
  if (!esPrefCache(v)) return;
  const p = await leerPreferencias();
  if ((p.cacheVencida ?? "preguntar") === v) return;
  if (v === "preguntar") delete p.cacheVencida;
  else p.cacheVencida = v;
  await guardar();
}

export async function sinContestarGuardado(): Promise<ConfigSinContestar> {
  return (await leerPreferencias()).sinContestar ?? CONFIG_SIN_CONTESTAR;
}

/** Devuelve lo que quedó guardado (los minutos, dentro de los topes; una dirección mal escrita no pisa la anterior). */
export async function guardarSinContestar(x: unknown): Promise<ConfigSinContestar> {
  const p = await leerPreferencias();
  p.sinContestar = configSinContestar(p.sinContestar ?? CONFIG_SIN_CONTESTAR, x);
  await guardar();
  return p.sinContestar;
}

/** «Ya lo apagué» (o deshacerlo) en un proveedor, con el día de hoy. Devuelve cómo quedó la lista. */
export async function guardarDatosApagado(proveedor: unknown, si: unknown, ahora = new Date()): Promise<Record<string, string>> {
  const p = await leerPreferencias();
  if (typeof proveedor !== "string") return p.datosApagado ?? {};
  const { [proveedor]: _, ...resto } = p.datosApagado ?? {};
  const dos = (n: number) => String(n).padStart(2, "0");
  p.datosApagado = datosApagadoValido(si === true ? { ...resto, [proveedor]: `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}` } : resto);
  await guardar();
  return p.datosApagado;
}
