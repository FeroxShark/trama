// `~/.config/trama/modelos.json`: la config de modelos que leen `pa` y trama (líder, modelo de cada tipo de worker,
// modelos locales de Ollama, cupo de Gemini). Acá se lee, se escribe (atómico, con `version`, sin perder las claves
// que no conoce) y se sondea Ollama. Sin archivo, Ajustes muestra lo de hoy y NO lo crea hasta que se guarda un cambio.
// Es EL lector del archivo: Ajustes (leer/guardar) y el líder (`modelosConfig`, `localOllama`, `vistaModelos`: qué modelo es el
// líder por defecto, qué locales de Ollama hay, si Gemini está habilitado) salen del mismo parseo (`analizar` + `leerConfig` de
// modelos-tipos.ts); el líder sólo le suma sus filtros de seguridad (nada que parezca un flag) y nunca escribe.
// Node puro: los tests lo usan directo (`TRAMA_MODELOS` o `HILOS_MODELOS` cambian la ruta; `pa` y Ollama, siempre falsos).
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { configTrama, homeDe } from "./rutas.ts";
import { hayAgy, hayClaude } from "./capacidades.ts";
import type { ModeloClaudeCuenta } from "./claude-catalogo.ts";
import { leerDestrabos, type CuentaDestrabos } from "./destrabar-registro.ts";
import { errorT, textoT } from "./errores.ts";
import { hayOpencode } from "./opencode.ts";
import { CLAVE_ENTRENAN, filtrado, usadosEnReglas } from "./opencode-entrenan.ts";
import {
  esPresetContextoOrq,
  PRESETS_CONTEXTO_ORQ,
  topeAutocompact,
  topeDeEntorno,
  topeOrquestadorDePreset,
  topeWorkerDePreset,
  type PresetContextoOrq,
  type TopeConf,
  type TopeEntorno,
} from "./autocompact-tope.ts";
import { CIERRE_DEFECTO, type AjustesCierre } from "./valida-ajustes.ts";
import { asesorDe, envDeSettings, motivoAdvisor, type AdvisorConfig, type FamiliaAdvisor, type MotivoAdvisor } from "./advisor.ts";
import { entornoLider } from "./lider-arma.ts";
import { CAMPOS_ORQ_ESTILO, destrabarActivo, leerConfig, memoriaCompartidaDe, NOTA_PCT_DEFECTO, NOTA_TAREA_PCT_DEFECTO, unir, urlOllama, validarConfig, TIPOS, type ConfigModelos, type ConfigOrquestacion, type Eleccion, type MotorMemoria, type Tipo } from "./modelos-tipos.ts";

import { apagaNoEntrenar, leerCambios, mismoValor, ponerCampo, valorDe, valorValido, vedadoNuevo } from "./modelos-celular.ts";

export { esPresetContextoOrq, PRESETS_CONTEXTO_ORQ, topeOrquestadorDePreset, topeWorkerDePreset, type ConfigOrquestacion, type PresetContextoOrq };

/** Dónde está el archivo (se mira cada vez: los tests lo cambian por el entorno). */
export const rutaModelos = () =>
  process.env.TRAMA_MODELOS ?? process.env.HILOS_MODELOS ?? path.join(configTrama(), "modelos.json");
export const RUTA_MODELOS = rutaModelos();

/** Lo que `reparto` elegiría hoy para un tipo de worker (`workers.<tipo>.reparto` de `pa --modelos --json`); sólo para mostrar. */
export type RepartoHoy = { modelo: string; effort: string | null; motor: string; motivo: string };

/** Lo que la tabla efectiva de `pa --modelos --json` dice de cada tipo; `null` si `pa` todavía no tiene el comando. */
export type EfectivoPa = {
  lider: Eleccion | null;
  workers: Partial<Record<Tipo, Eleccion>>;
  /** Con `reparto` automático, lo que elegiría hoy por tipo (`null`: no pudo elegir). Sin la clave: este `pa` no lo dice. */
  reparto?: Partial<Record<Tipo, RepartoHoy | null>>;
  /** Lo que elegiría con el perfil de la otra forma de trabajo, para mostrarlo antes de guardar. */
  otro?: { perfil: string; reparto: Partial<Record<Tipo, RepartoHoy | null>> };
};

export type EstadoModelos = {
  version: 1;
  ruta: string;
  /** El archivo existe: sin él se muestra lo de hoy y no se crea nada. */
  existe: boolean;
  config: ConfigModelos;
  /** Por qué no se pudo leer (JSON roto, otra versión): no se escribe encima. */
  error: string | null;
  efectivo: EfectivoPa | null;
  /** `agy` está instalado en esta máquina: los modelos de Google se ofrecen sin necesidad de `modelos.json`. */
  agy?: boolean;
  /** Grok instalado en esta máquina: `listo` si tiene sesión, con los modelos que dice su programa. Sin instalar, la clave falta. */
  grok?: { listo: boolean; modelos: { slug: string; nombre: string; efforts: string[] }[] };
  /** Hay `agy` y no `claude`: los defaults de los workers son los de Gemini. */
  solo_gemini?: boolean;
  /** Cuántas veces trama destrabó a un modelo que se repetía y cómo terminó (`destrabos.jsonl`); sin ninguna, todo en cero. */
  destrabo?: CuentaDestrabos;
  /** Si el advisor de Claude Code anda en esta máquina: `motivo: null` anda; si no, qué lo apaga (una variable o el proveedor). */
  advisor?: { motivo: MotivoAdvisor | null };
  /** Quien pregunta entró por la tailnet (el celular): sólo cambia los campos de `CAMPOS_CELULAR` (modelos-celular.ts). */
  soloPc?: boolean;
};

export type CorrerPa = (args: string[]) => Promise<{ rc: number; out: string; dijo: string }>;

type Crudo = { texto: string | null; obj: Record<string, unknown> | null; error: string | null };

/** El texto del archivo → el objeto v1, o por qué no sirve (JSON roto, no es un objeto, otra versión). */
function analizar(texto: string, ruta: string): Crudo {
  let j: unknown;
  try {
    j = JSON.parse(texto);
  } catch (e) {
    return { texto, obj: null, error: textoT("main.modelosRoto", { ruta, e: (e as Error).message }) };
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { texto, obj: null, error: textoT("main.modelosRoto", { ruta, e: "no es un objeto" }) };
  const v = (j as { version?: unknown }).version;
  if (v !== 1) return { texto, obj: null, error: textoT("main.modelosVersion", { ruta, v: String(v).slice(0, 20) }) };
  return { texto, obj: j as Record<string, unknown>, error: null };
}

async function leerCrudo(ruta: string): Promise<Crudo> {
  let texto: string;
  try {
    texto = await readFile(ruta, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { texto: null, obj: null, error: null };
    return { texto: null, obj: null, error: textoT("main.noLeo", { ruta, e: (e as Error).message }) };
  }
  return analizar(texto, ruta);
}

/** La tabla efectiva de `pa --modelos --json`, si `pa` la tiene y la entiendo; si no, `null` y el panel la arma del archivo. */
export async function efectivoDePa(correr?: CorrerPa, conEntorno?: CorrerConEntorno, ruta = rutaModelos()): Promise<EfectivoPa | null> {
  if (!correr) return null;
  if (conEntorno) {
    const [hoy, otro] = await Promise.all([efectivoDePa(correr), otroPerfil(conEntorno, ruta).catch(() => undefined)]);
    return hoy && otro ? { ...hoy, otro } : hoy;
  }
  try {
    const r = await correr(["--modelos", "--json"]);
    if (r.rc !== 0) return null;
    const j: unknown = JSON.parse(r.out);
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    // Mismo molde que el archivo: `{ lider: {modelo, effort?}, workers: { tipo: {modelo, effort?} } }`.
    const c = leerConfig(j as Record<string, unknown>);
    const hay = c.lider || TIPOS.some((t) => c.workers[t]);
    if (!hay) return null;
    const reparto = repartoDe((j as { workers?: unknown }).workers);
    return { lider: c.lider ?? null, workers: c.workers, ...(reparto ? { reparto } : {}) };
  } catch {
    return null;
  }
}

/** `pa` con esas variables puestas encima de las suyas. */
export type CorrerConEntorno = (args: string[], extra: Record<string, string>) => ReturnType<CorrerPa>;

/**
 * Las formas de trabajo cambian entre `equilibrado` y `rendimiento`: para decir qué correría la otra sin guardar nada, `pa` lee una
 * copia temporal de modelos.json con ese perfil. Con `ahorro` o `agresivo` (los elige la persona) las formas no tocan el perfil.
 */
async function otroPerfil(conEntorno: CorrerConEntorno, ruta: string): Promise<EfectivoPa["otro"]> {
  const c = await leerCrudo(ruta);
  if (c.error) return undefined;
  const actual = leerConfig(c.obj ?? {}).perfil ?? "equilibrado";
  if (actual !== "equilibrado" && actual !== "rendimiento") return undefined;
  const perfil = actual === "equilibrado" ? "rendimiento" : "equilibrado";
  const dir = await mkdtemp(path.join(os.tmpdir(), "trama-forma-"));
  try {
    const copia = path.join(dir, "modelos.json");
    await writeFile(copia, JSON.stringify({ version: 1, ...c.obj, perfil }), { mode: 0o600 });
    const ef = await efectivoDePa((args) => conEntorno(args, { TRAMA_MODELOS: copia }));
    return ef?.reparto ? { perfil, reparto: ef.reparto } : undefined;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** `workers.<tipo>.reparto` de `pa --modelos --json`: sólo los campos de texto que se muestran; sin la clave (un `pa` viejo), `null`. */
function repartoDe(w: unknown): Partial<Record<Tipo, RepartoHoy | null>> | null {
  if (!w || typeof w !== "object") return null;
  const o: Partial<Record<Tipo, RepartoHoy | null>> = {};
  let vio = false;
  for (const t of TIPOS) {
    const r = (w as Record<string, unknown>)[t];
    if (!r || typeof r !== "object" || !("reparto" in r)) continue;
    vio = true;
    const x = (r as { reparto: unknown }).reparto;
    if (!x || typeof x !== "object") { o[t] = null; continue; }
    const { modelo, effort, motor, motivo } = x as Record<string, unknown>;
    if (typeof modelo !== "string" || !modelo) { o[t] = null; continue; }
    o[t] = { modelo, effort: typeof effort === "string" ? effort : null, motor: typeof motor === "string" ? motor : "", motivo: typeof motivo === "string" ? motivo.slice(0, 400) : "" };
  }
  return vio ? o : null;
}

export async function leerModelos(correr?: CorrerPa, ruta = rutaModelos()): Promise<EstadoModelos> {
  const [c, efectivo] = await Promise.all([leerCrudo(ruta), efectivoDePa(correr)]);
  return {
    version: 1,
    ruta,
    existe: c.texto !== null,
    config: c.obj ? leerConfig(c.obj) : leerConfig({}),
    error: c.error,
    efectivo,
    ...(hayAgy() ? { agy: true } : {}),
    ...(hayAgy() && !hayClaude() ? { solo_gemini: true } : {}),
    destrabo: leerDestrabos(),
    advisor: { motivo: advisorDisponible(entornoLider(process.env, homeDe()), homeDe()) },
  };
}

/**
 * Valida y escribe (tmp + rename en la misma carpeta; crea `~/.config/trama` si falta). Rechaza sin tocar nada si lo que
 * llega no vale o el archivo de ahora no se puede leer (no se escribe encima de un JSON roto ni de otra versión).
 */
export async function guardarModelos(x: unknown, correr?: CorrerPa, ruta = rutaModelos(), base?: unknown): Promise<EstadoModelos> {
  const c = validarConfig(x);
  const vista = base === undefined || base === null ? null : vistaDeBase(base);
  await reescribir(ruta, (obj) => {
    if (!vista) return unir(obj, c);
    const mio = canonica(c);
    // Sin nada tocado en la pantalla no hay qué escribir.
    if (mismoValor(mio, vista)) return null;
    return unir(obj, validarConfig(mezclar(vista, mio, canonica(leerConfig(obj ?? {})), [])));
  });
  return leerModelos(correr, ruta);
}

/** La config como queda al pasar por el archivo: lo que vale lo de fábrica sale, así «no estar» y «valer el default» no parecen un cambio. */
const canonica = (c: ConfigModelos): ConfigModelos => leerConfig(unir(null, c));

/** Lo que la pantalla tenía al abrirse, en la misma forma que lo del archivo; si no tiene la forma de una config, no se escribe nada. */
function vistaDeBase(base: unknown): ConfigModelos {
  try {
    return canonica(base as ConfigModelos);
  } catch {
    throw errorT("main.modelosForma");
  }
}

/** Objetos que se mezclan clave por clave; en los de esta lista, además, no estar es lo mismo que estar vacío. */
const POR_CLAVE: Record<string, object> = {
  workers: {},
  calidad: {},
  efforts_permitidos: {},
  autocompact: { defecto: null, por_modelo: {} },
  advisor: {},
  advisor_orquestador: {},
  orquestacion: { activo: false },
  memoria_compartida: {},
  cierre: {},
  claude: {},
  gemini: {},
  topes_uso: {},
  destrabar: {},
  planes: {},
};
/** Estos también van clave por clave, pero sólo si los tienen los dos lados: no estar quiere decir otra cosa que estar vacío. */
const SI_ESTAN = ["autocompact_lider", "autocompact_orquestador", "tope_vivos"];

const esObjeto = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/**
 * Tres versiones: `base` (lo que la pantalla tenía al abrirse), `mio` (lo que manda) y `disco` (lo de ahora). Lo que la pantalla no tocó
 * queda como está en el disco, lo que tocó se escribe, y si lo mismo cambió en los dos lados a valores distintos se rechaza todo.
 */
function mezclar(base: unknown, mio: unknown, disco: unknown, ruta: string[]): unknown {
  if (mismoValor(mio, base)) return disco;
  if (mismoValor(disco, base) || mismoValor(disco, mio)) return mio;
  const clave = ruta.at(-1)!;
  const vacio = ruta.length === 1 ? POR_CLAVE[clave] : clave === "por_modelo" ? {} : undefined;
  const lados = [base, mio, disco].map((x) => x ?? vacio);
  const entrar = ruta.length === 0 || vacio !== undefined || (ruta.length === 1 && SI_ESTAN.includes(clave));
  const [b, m, d] = lados;
  if (!entrar || !esObjeto(m) || !esObjeto(d)) throw errorT("main.modelosCambioOtro");
  const antes = esObjeto(b) ? b : {};
  const o: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(antes), ...Object.keys(m), ...Object.keys(d)])) {
    const v = mezclar(antes[k], m[k], d[k], [...ruta, k]);
    if (v !== undefined) o[k] = v;
  }
  return o;
}

/**
 * Cambia sólo el consejero y el contexto (`modelos:cambiar`, lo que se abre desde el celular; reglas en modelos-celular.ts). Se compara y se
 * escribe adentro de la fila: si un campo ya no vale lo que se veía al cambiarlo, rechaza sin tocar nada. O entran todos o ninguno.
 * `desdeCelular` suma lo que sólo se hace en la PC: apagar «No entrenar» y elegir un modelo que entrena o se paga por uso.
 */
export async function cambiarModelos(x: unknown, correr?: CorrerPa, ruta = rutaModelos(), desdeCelular = false): Promise<EstadoModelos> {
  const cambios = leerCambios(x);
  if (cambios === "cerrado") throw errorT("main.modelosSoloPc");
  if (cambios === "forma") throw errorT("main.modelosForma");
  await reescribir(ruta, (obj) => {
    const hoy = leerConfig(obj ?? {});
    let nuevo: Record<string, unknown> = obj ?? { version: 1 };
    for (const { campo, antes, valor } of cambios) {
      const actual = valorDe(hoy, campo);
      if (mismoValor(actual, valor)) continue;
      // Primero si cambió en la PC: un tope escrito ahí a mano también hace inválido el valor, y con el otro aviso el panel no se recarga.
      if (!mismoValor(actual, antes)) throw errorT("main.modelosCambioEnPc");
      if (!valorValido(campo, valor, hoy)) throw errorT("main.modelosValorCelular");
      if (desdeCelular) {
        if (apagaNoEntrenar(campo, valor)) throw errorT("main.modelosNoEntrenarSoloPc");
        const vedado = vedadoNuevo(campo, actual, valor);
        if (vedado) throw errorT(vedado.motivo === "entrena" ? "main.modelosCelularEntrena" : "main.modelosCelularApi", { v: vedado.modelo.slice(0, 60) });
      }
      nuevo = ponerCampo(nuevo, campo, valor);
    }
    return nuevo === obj || (!obj && Object.keys(nuevo).length === 1) ? null : nuevo;
  });
  return leerModelos(correr, ruta);
}

/** Lee el archivo, le aplica `fn` y lo escribe (tmp + rename), en fila con los demás guardados. `fn` devuelve `null` si no hay nada que escribir. */
/**
 * «No usar modelos que entrenan con tus datos» arranca prendido: con OpenCode instalado y sin la clave, se escribe. Si las reglas ya piden alguno
 * de esos modelos arranca apagado (Ajustes lo dice). Se escribe porque reparto y `pa` sólo filtran con la clave puesta. Un archivo que no se puede
 * leer queda como está.
 */
export async function asegurarEvitarEntrenan(ruta = rutaModelos(), hay: () => boolean = hayOpencode): Promise<void> {
  if (!hay()) return;
  await reescribir(ruta, (obj) =>
    typeof obj?.[CLAVE_ENTRENAN] === "boolean" ? null : { version: 1, ...obj, [CLAVE_ENTRENAN]: !usadosEnReglas(obj).length },
  ).catch(() => {});
}

/** Las dos claves de los créditos de API de Claude (creditos-claude.ts), sin tocar lo demás. «nunca» y sin día son lo de fábrica: se sacan. */
export async function ponerCreditosClaude(cambio: { modo?: "nunca" | "cuando-no-alcance" | "siempre"; dia?: number | null }, ruta = rutaModelos()): Promise<void> {
  await reescribir(ruta, (obj) => {
    const n: Record<string, unknown> = { version: 1, ...obj };
    if (cambio.modo === "nunca") delete n.creditosClaude;
    else if (cambio.modo) n.creditosClaude = cambio.modo;
    if (cambio.dia === null) delete n.creditosClaudeDia;
    else if (cambio.dia !== undefined) n.creditosClaudeDia = cambio.dia;
    // sin archivo y sin nada que anotar no se crea uno
    return !obj && Object.keys(n).length === 1 ? null : n;
  });
}

/** Prende o apaga `avances_vivo` sin tocar lo demás (lo cambia la pantalla de reglas del líder). Prendido no se escribe. Con `esperado`, rechaza si ya cambió en otro lado. */
export async function ponerAvancesVivoGuardado(activo: boolean, ruta = rutaModelos(), esperado?: boolean, esCelular = false): Promise<void> {
  await reescribir(ruta, (obj) => {
    const hoy = obj?.avances_vivo !== false;
    if (hoy === activo) return null;
    if (esperado !== undefined && hoy !== esperado) throw errorT(esCelular ? "main.modelosCambioEnPc" : "main.modelosCambioOtro");
    const o: Record<string, unknown> = { version: 1, ...obj, avances_vivo: false };
    if (activo) delete o.avances_vivo;
    return o;
  });
}

async function reescribir(ruta: string, fn: (obj: Record<string, unknown> | null) => Record<string, unknown> | null): Promise<void> {
  // Todo leer → unir → escribir va en fila por archivo: dos guardados seguidos se aplican uno tras otro (el segundo ve lo del primero).
  // La clave se saca sin esperar: con un `realpath` asíncrono el orden de la fila dependía de cuál terminaba primero, y en Windows el
  // realpath del archivo ya creado expande los nombres cortos (RUNNER~1) y daba otra clave que el del que todavía no existía.
  const clave = path.resolve(ruta);
  await enFilaModelos(clave, async () => {
    const crudo = await leerCrudo(ruta);
    if (crudo.error) throw new Error(crudo.error);
    const nuevo = fn(crudo.obj);
    if (!nuevo) return;
    const texto = JSON.stringify(nuevo, null, 2) + "\n";
    if (texto === crudo.texto) return;
    await mkdir(path.dirname(ruta), { recursive: true });
    // Si es un enlace (dotfiles), se escribe el archivo al que apunta.
    const real = crudo.texto === null ? ruta : await realpath(ruta);
    const tmp = tmpModelos(real);
    try {
      await writeFile(tmp, texto);
      await rename(tmp, real);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
  });
}

let tmps = 0;
/** Un temporal propio de cada guardado (pid + contador): dos guardados de `modelos.json` nunca comparten el mismo. */
export const tmpModelos = (real: string): string => `${real}.trama-${process.pid}-${++tmps}.tmp`;
const filas = new Map<string, Promise<unknown>>();
/** Corre `fn` cuando terminaron las anteriores con la misma `clave` (la ruta real del archivo); un fallo no frena a las que siguen. */
export function enFilaModelos<T>(clave: string, fn: () => Promise<T>): Promise<T> {
  const ant = filas.get(clave) ?? Promise.resolve();
  const p = ant.catch(() => {}).then(fn);
  const cola = p.catch(() => {});
  filas.set(clave, cola);
  void cola.then(() => {
    if (filas.get(clave) === cola) filas.delete(clave);
  });
  return p;
}

// --- Ollama ----------------------------------------------------------------------

export type Sondeo = { ok: true; modelos: { nombre: string; bytes: number | null }[] } | { ok: false; motivo: string };

/** `GET <url>/api/tags`: los modelos que Ollama tiene instalados, o por qué no contesta. No carga ningún modelo. */
export async function sondearOllama(url: unknown, espera_ms = 3000): Promise<Sondeo> {
  const base = urlOllama(url);
  if (!base) throw errorT("main.modelosUrl", { v: String(url).slice(0, 60) });
  try {
    const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(espera_ms), redirect: "error" });
    if (!r.ok) return { ok: false, motivo: textoT("main.ollamaHttp", { n: r.status }) };
    const j = (await r.json()) as { models?: { name?: unknown; model?: unknown; size?: unknown }[] };
    if (!Array.isArray(j.models)) return { ok: false, motivo: textoT("main.ollamaNoEs") };
    const modelos = j.models.flatMap((m) => {
      const nombre = typeof m?.name === "string" ? m.name : typeof m?.model === "string" ? m.model : "";
      return nombre ? [{ nombre, bytes: typeof m.size === "number" ? m.size : null }] : [];
    });
    return { ok: true, modelos };
  } catch (e) {
    const timeout = (e as Error).name === "TimeoutError" || (e as Error).name === "AbortError";
    return { ok: false, motivo: timeout ? textoT("main.ollamaTarda") : textoT("main.ollamaNoContesta") };
  }
}

// --- Lo que lee el líder ----------------------------------------------------------

/** Un modelo local de Ollama del archivo. `id` lleva el prefijo (`ollama:…`); `modelo` es el nombre que Ollama conoce. */
export type LocalOllama = { id: string; nombre: string; url: string; modelo: string };

/** El local de Ollama de `modelos.json` que sirve ese modelo (el nombre que Ollama conoce), para un `dsh:ollama/<modelo>`; `null` si no está. */
export const localDeModelo = (modelo: string, cfg: ModelosConfig | null = modelosConfig()): LocalOllama | null => cfg?.locales.find((l) => l.modelo === modelo) ?? null;

export type ModelosConfig = {
  lider: { modelo: string; effort: string | null } | null;
  locales: LocalOllama[];
  /** El archivo trae la sección `gemini` (Gemini habilitado). */
  gemini: boolean;
  /** «No usar modelos que entrenan» prendido: el selector no los ofrece. */
  sinEntrenar?: boolean;
};

/** Qué clase de líder es un modelo: el `claude` de siempre, `agy` (Gemini), Ollama (el mismo `claude` contra otro endpoint) o `dsh` (DeepSeek Harness, `dsh:<proveedor>/<modelo>`). */
export type Clase = "claude" | "gemini" | "ollama" | "dsh" | "opencode" | "codex" | "grok";

export const claseDeModelo = (modelo: string): Clase =>
  modelo.startsWith("grok:") ? "grok" : modelo.startsWith("codex:") ? "codex" : modelo.startsWith("dsh:") ? "dsh" : modelo.startsWith("opencode:") ? "opencode" : modelo.startsWith("ollama:") ? "ollama" : /^(?:gemini-|agy:)/.test(modelo) ? "gemini" : "claude";

/**
 * El proceso que corre un líder: Gemini y dsh tienen puente propio y no cruzan con `claude` (ni entre sí) en la misma sesión;
 * `claude` y Ollama son el mismo `claude`. Cambiar de familia en una sesión no se puede (otro transcript, otro motor); dentro de
 * la misma, cambiar de modelo sí (dsh y Gemini relanzan su puente).
 */
export const familiaDeModelo = (modelo: string): "claude" | "gemini" | "dsh" | "opencode" | "codex" | "grok" => {
  const c = claseDeModelo(modelo);
  return c === "ollama" ? "claude" : c;
};

export const EFFORTS_GEMINI = ["low", "medium", "high"] as const;
/** Los niveles que agy acepta en el nombre: Neon e Hydrogen suman `xhigh`. */
const NIVEL_AGY = /-(low|medium|high|xhigh)$/;
/** Los esfuerzos que vale ese modelo: `xhigh` en Neon, Helium e Hydrogen. */
const nivelesDe = (modelo: string): readonly string[] => (modelo.includes("hydrogen") || modelo.includes("neon") || modelo.includes("helium") ? [...EFFORTS_GEMINI, "xhigh"] : EFFORTS_GEMINI);
export const EFFORT_GEMINI_DEFECTO = "high";

/**
 * Los modelos de agy que esta cuenta ofrece SIN nivel en el nombre (`agy:claude-sonnet-4-6-thinking`): el catálogo de `agy models`
 * depende de la cuenta, la región y la versión. Al lanzar se mandan tal cual; ponerles `-high` daría "modelo no reconocido".
 */
let SIN_NIVEL = new Set<string>();
export function recordarAgySinNivel(ids: readonly string[]): void {
  SIN_NIVEL = new Set(ids.filter((i) => !NIVEL_AGY.test(i)));
}

/** `gemini-4-argon-high` → `{ modelo: "gemini-4-argon", effort: "high" }`; sin sufijo, el esfuerzo es el default. */
export function partirGemini(id: string, effort?: string | null): { modelo: string; effort: string } {
  const m = /^((?:gemini-|agy:).+?)-(low|medium|high|xhigh)$/.exec(id);
  if (m) return { modelo: m[1], effort: m[2] };
  const def = id === "agy:gpt-oss-120b" ? "medium" : EFFORT_GEMINI_DEFECTO;
  return { modelo: id, effort: effort && nivelesDe(id).includes(effort) ? effort : def };
}

/** Lo que se le pasa a `agy --model`: el modelo con su esfuerzo (`gemini-4-hydrogen-low`). */
export const idAgy = (modelo: string, effort: string) =>
  NIVEL_AGY.test(modelo) || SIN_NIVEL.has(modelo) ? modelo : `${modelo}-${nivelesDe(modelo).includes(effort) ? effort : EFFORT_GEMINI_DEFECTO}`;

const TABLA_AGY: Record<string, string> = {
  "gpt-oss-120b-low": "gpt-oss-120b-medium",
  "gpt-oss-120b-medium": "gpt-oss-120b-medium",
  "gpt-oss-120b-high": "gpt-oss-120b-medium",
};

/** El nombre real que acepta `agy --model` (`agy:claude-opus-5-5-high` → `claude-opus-5-5-high`). */
export function modeloAgy(modelo: string): string {
  const sin = modelo.startsWith("agy:") ? modelo.slice("agy:".length) : modelo;
  if (SIN_NIVEL.has(modelo)) return sin;
  const con = NIVEL_AGY.test(sin) ? sin : `${sin}-${sin === "gpt-oss-120b" ? "medium" : EFFORT_GEMINI_DEFECTO}`;
  return TABLA_AGY[con] ?? con;
}

/** Un valor que va a un archivo de config o a una línea de comandos: sin espacios ni nulos y que no empiece con guion (iría como flag). */
const sano = (v: unknown): v is string => typeof v === "string" && !!v && !/[\s\0]/.test(v) && !v.startsWith("-");

/**
 * El texto del archivo → lo que usa el líder. `null`: no es un contrato que se conozca (otra versión, no es un objeto). Lo roto
 * de a una entrada se descarta.
 */
export function leerLider(texto: string): ModelosConfig | null {
  const { obj } = analizar(texto, "");
  if (!obj) return null;
  const c = leerConfig(obj);
  const locales: LocalOllama[] = [];
  for (const l of c.locales) {
    if (!l.id.startsWith("ollama:") || !sano(l.id) || !sano(l.modelo) || locales.some((x) => x.id === l.id)) continue;
    locales.push({ id: l.id, nombre: l.nombre.trim().slice(0, 60) || l.modelo, url: l.url, modelo: l.modelo });
  }
  const lider = c.lider && sano(c.lider.modelo) ? { modelo: c.lider.modelo, effort: sano(c.lider.effort) ? c.lider.effort : null } : null;
  const g = obj.gemini;
  return { lider, locales, gemini: !!g && typeof g === "object", ...(c.evitar_modelos_que_entrenan ? { sinEntrenar: true } : {}) };
}

/** El archivo de verdad; `null` si no existe o no se entiende (y entonces todo es como siempre). */
export function modelosConfig(): ModelosConfig | null {
  try {
    return leerLider(readFileSync(rutaModelos(), "utf8"));
  } catch {
    return null;
  }
}

/** La lista de `excluir` del archivo guardado (la que miran `reparto` y el panel de Ajustes); vacía si no hay archivo o no se entiende. */
export function excluirGuardado(): string[] {
  try {
    return leerConfig(JSON.parse(readFileSync(rutaModelos(), "utf8"))).excluir;
  } catch {
    return [];
  }
}

/** Los `efforts_permitidos` del archivo guardado (lo que Ajustes > Modelos dejó prendido por modelo); `null` si no hay archivo o no dice nada. */
export function effortsPermitidosGuardado(): Record<string, string[]> | null {
  try {
    return leerConfig(JSON.parse(readFileSync(rutaModelos(), "utf8"))).efforts_permitidos ?? null;
  } catch {
    return null;
  }
}

/** ¿«Destrabar solo cuando se repite» está prendido para este modelo? Lo mira el puente de agy en cada turno (sin archivo o roto: la fábrica). */
export function destrabarModelo(modelo: string): boolean {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    return destrabarActivo(modelo, obj ? leerConfig(obj).destrabar : undefined);
  } catch {
    return destrabarActivo(modelo, undefined);
  }
}

/** El `autocompact` del archivo guardado (`null` si no hay archivo, no se entiende o no dice nada: vale lo de fábrica). */
export function autocompactGuardado(): TopeConf | null {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    return (obj ? leerConfig(obj).autocompact : undefined) ?? null;
  } catch {
    return null;
  }
}

/** El tope de los líderes: `autocompact_lider` si el archivo lo trae; si no, el de los workers (`autocompact`). */
export function autocompactLiderGuardado(): TopeConf | null {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    const c = obj ? leerConfig(obj) : null;
    return c?.autocompact_lider ?? c?.autocompact ?? null;
  } catch {
    return null;
  }
}

/** ¿El hook `nota-compactar` está prendido en `modelos.json`? Booleana, por defecto prendida (`true`): sin archivo, roto o sin la clave vale `true`. */
export function notaCompactarGuardado(): boolean {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    return obj ? leerConfig(obj).nota_compactar !== false : true;
  } catch {
    return true;
  }
}

/** ¿Recibe este motor la memoria y la ficha del tablero (`memoria_compartida` de `modelos.json`)? Por defecto sí: sin archivo, roto o sin la clave vale `true`. */
export function memoriaCompartidaGuardada(motor: MotorMemoria): boolean {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    return obj ? memoriaCompartidaDe(leerConfig(obj), motor) : true;
  } catch {
    return true;
  }
}

/** Compactar un chat quieto antes de que venza su caché (compacta-quieto.ts): prendido salvo `false`. */
export const compactarQuietoGuardado = (): boolean => configGuardada()?.compactar_quieto !== false;
/** Ofrecer seguir en un chat limpio (chat-limpio.ts): apagado salvo `true`. El cartel interrumpía a quien estaba trabajando (pedido del 2026-12-23). */
export const chatLimpioGuardado = (): boolean => configGuardada()?.chat_limpio === true;

/** Umbral fuerte de «nota-compactar» en `modelos.json` (entero 50..95, default 85). */
export function notaCompactarPctGuardado(): number {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    const v = obj ? leerConfig(obj).nota_compactar_pct : undefined;
    return v !== undefined ? v : NOTA_PCT_DEFECTO;
  } catch {
    return NOTA_PCT_DEFECTO;
  }
}

/** Umbral suave al terminar una tarea en `modelos.json` (`0` = apagado o entero 30..90, default 60). */
export function notaCompactarTareaPctGuardado(): number {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    const v = obj ? leerConfig(obj).nota_compactar_tarea_pct : undefined;
    return v !== undefined ? v : NOTA_TAREA_PCT_DEFECTO;
  } catch {
    return NOTA_TAREA_PCT_DEFECTO;
  }
}

/** `cierre` del archivo guardado con lo de fábrica en lo que falte (sin archivo o roto: de fábrica). Lo lee el vigilante (cierre-cupo-disco.ts). */
export function cierreGuardado(): AjustesCierre {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    return { ...CIERRE_DEFECTO, ...((obj ? leerConfig(obj).cierre : undefined) ?? {}) };
  } catch {
    return { ...CIERRE_DEFECTO };
  }
}

/** El `advisor` del archivo guardado (`null`: sin archivo, roto o sin la clave: sin asesor). */
export function advisorGuardado(): AdvisorConfig | null {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    return (obj ? leerConfig(obj).advisor : undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * ¿Anda el advisor en esta máquina? El entorno que verá el líder (`entorno`: el de la app ya filtrado por `entornoLider`) más el bloque `env` de
 * `~/.claude/settings.json` (Claude Code lo aplica a su proceso). `null`: anda; si no, lo que lo apaga.
 */
export function advisorDisponible(entorno: Record<string, string | undefined>, home: string): MotivoAdvisor | null {
  let settings = "";
  try {
    settings = readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR ?? path.join(home, ".claude"), "settings.json"), "utf8");
  } catch {
    /* sin settings.json: sólo cuenta el entorno */
  }
  return motivoAdvisor({ ...entorno, ...envDeSettings(settings) });
}

/** El asesor (`--advisor`) con que arranca un líder de Claude con ese modelo: lo elegido en Ajustes si el advisor anda; si no, `null`. */
export const asesorDeLider = (modelo: string, entorno: Record<string, string | undefined>, home: string): FamiliaAdvisor | null => {
  const a = asesorDe(modelo, advisorGuardado());
  return a && !advisorDisponible(entorno, home) ? a : null;
};

/** Config parseada del archivo guardado; `null` si no existe o no se entiende. */
function configGuardada(): ConfigModelos | null {
  try {
    const { obj } = analizar(readFileSync(rutaModelos(), "utf8"), "");
    return obj ? leerConfig(obj) : null;
  } catch {
    return null;
  }
}

/** ¿«No usar modelos que entrenan» está prendido (según el archivo de ahora) y éste entrena? */
export const bloqueadoPorEntrenar = (modelo: string): boolean => filtrado(modelo, configGuardada()?.evitar_modelos_que_entrenan);

/** El `autocompact_orquestador` del archivo guardado (`null` si no hay archivo, no se entiende o no dice nada). */
export const autocompactOrquestadorGuardado = (): TopeConf | null => configGuardada()?.autocompact_orquestador ?? null;

/** El `advisor_orquestador` del archivo guardado (`null`: sin archivo, roto o sin la clave: sin asesor). */
export const advisorOrquestadorGuardado = (): AdvisorConfig | null => configGuardada()?.advisor_orquestador ?? null;

/** El asesor (`--advisor`) con que arranca un orquestador de Claude con ese modelo: lo elegido en Ajustes si el advisor anda; si no, `null`. */
export const asesorDeOrquestador = (modelo: string, entorno: Record<string, string | undefined>, home: string): FamiliaAdvisor | null => {
  const a = asesorDe(modelo, advisorOrquestadorGuardado());
  return a && !advisorDisponible(entorno, home) ? a : null;
};

/** ¿Mostrar avances en vivo (`avances_vivo` de `modelos.json`)? Por defecto `true`; `false` sólo si se apagó. */
export const avancesVivoGuardado = (): boolean => configGuardada()?.avances_vivo !== false;

/** Configuración de `orquestacion` del archivo guardado, con defaults para lo que falte. */
export function orquestacionGuardada(): ConfigOrquestacion {
  const o = configGuardada()?.orquestacion;
  return {
    activo: o?.activo === true,
    ...(o?.modelo ? { modelo: o.modelo } : {}),
    revision_previa: o?.revision_previa ?? true,
    preset_contexto: o?.preset_contexto ?? "equilibrado",
    // Las de cómo repartir van sólo si están escritas: sin ellas, el líder recibe lo de siempre.
    ...Object.fromEntries(CAMPOS_ORQ_ESTILO.flatMap((k) => (o?.[k] === undefined ? [] : [[k, o[k]]]))),
  };
}

/** `PA_AUTOCOMPACT` del entorno de la app (el del líder no lo hereda: `entornoLider` saca todo `PA_*`; acá se lee antes). */
export const topeEntorno = (env: NodeJS.ProcessEnv = process.env): TopeEntorno => topeDeEntorno(env.PA_AUTOCOMPACT);

/**
 * El tope de «Contexto antes de compactar» de un líder de Claude: las mismas reglas que `pa` para un worker (por modelo o familia,
 * `null` = nativo, `PA_AUTOCOMPACT` pisa), con `autocompact_lider` si existe. `null`: no se pasa `--autocompact` y compacta Claude Code a su manera.
 */
export const topeDeLider = (modelo: string, env: NodeJS.ProcessEnv = process.env): number | null => topeAutocompact(modelo, autocompactLiderGuardado(), topeEntorno(env));

/**
 * El tope de «Contexto antes de compactar» del orquestador: `PA_AUTOCOMPACT` pisa todo; si no, `autocompact_orquestador` si existe;
 * si `orquestacion.preset_contexto` no es `"manual"`, usa el preset; si no, cae al `autocompact` general.
 */
export function topeDeOrquestador(modelo: string, env: NodeJS.ProcessEnv = process.env): number | null {
  const e = topeEntorno(env);
  if (e !== null) return e === "nativo" ? null : e;
  const c = configGuardada();
  if (c?.autocompact_orquestador) return topeAutocompact(modelo, c.autocompact_orquestador, null);
  const preset = c?.orquestacion?.preset_contexto ?? "equilibrado";
  if (preset !== "manual") return topeOrquestadorDePreset(preset);
  return topeAutocompact(modelo, c?.autocompact ?? null, null);
}

/** El local de Ollama que ese id nombra, del archivo; `null` si no está (un modelo `ollama:*` que no figura en `locales` no se lanza). */
export const localOllama = (id: string, cfg: ModelosConfig | null = modelosConfig()): LocalOllama | null => cfg?.locales.find((l) => l.id === id) ?? null;

/**
 * Lo que sabe el renderer: sin url ni nada que no sea para mostrar (`src/datos/modelos-config.ts`). Gemini está si el archivo
 * lo habilita o es el líder por defecto. `null`: no hay archivo y todo es como siempre (ni `agy`, ni `dsh`, ni modelos locales).
 */
export function vistaModelos(
  cfg: ModelosConfig | null = modelosConfig(),
  agy = false,
  llama: { id: string; nombre: string; empresa: string }[] = [],
  dsh = false,
  opencode: string[] = [],
  opencodeEfforts: Record<string, string[]> = {},
  opencodePlan: string = "gratis",
  agyModelos: { id: string; nombre: string }[] = [],
  claudeModelos: ModeloClaudeCuenta[] | null = null,
  conexion: Record<string, boolean> | null = null,
  codexEfforts: Record<string, string[]> | null = null,
  grokModelos: { slug: string; nombre: string; efforts: string[] }[] = [],
) {
  // El plan de OpenCode Go sólo viaja si está prendido (go / go-plus): el selector rotula así sus modelos. Sin plan Go, nada cambia.
  // Los modelos que `agy models` ofrece en esta cuenta (ids de pa); sin la lista, el selector muestra los de siempre.
  const ag = agy && agyModelos.length ? { agyModelos } : {};
  // Los de Claude que ofrece la cuenta (catálogo del `claude`); sin catálogo, la tabla de siempre.
  const cl = claudeModelos?.length ? { claudeModelos } : {};
  // Los niveles completos de cada modelo de Codex (catálogo de `~/.codex/models_cache.json`), sin el recorte de `pa`.
  const cx = codexEfforts && Object.keys(codexEfforts).length ? { codexEfforts } : {};
  // Con `conexion` el selector muestra a todos los proveedores y marca «Sin conectar» a los que no están listos.
  const ef = { ...ag, ...cl, ...cx, ...(grokModelos.length ? { grokModelos } : {}), ...(conexion ? { conexion } : {}), ...(opencode.length && Object.keys(opencodeEfforts).length ? { opencodeEfforts } : {}), ...(opencode.length && (opencodePlan === "go" || opencodePlan === "go-plus") ? { opencodePlan } : {}) };
  if (!cfg) return agy || llama.length || dsh || opencode.length || conexion ? { version: 1, gemini: agy, dsh, ...(opencode.length ? { opencode } : {}), ...ef, locales: [], llama, lider: null } : null;
  return {
    version: 1,
    // DeepSeek Harness se ofrece si `dsh` está instalado o ya es el líder por defecto.
    dsh: dsh || (cfg.lider !== null && claseDeModelo(cfg.lider.modelo) === "dsh"),
    // Los modelos de `opencode models` (con el programa instalado), `opencode/…` sin el prefijo de Trama.
    ...(opencode.length ? { opencode } : {}),
    ...ef,
    gemini: agy || cfg.gemini || (cfg.lider !== null && claseDeModelo(cfg.lider.modelo) === "gemini"),
    locales: cfg.locales.map((l) => ({ id: l.id, nombre: l.nombre, modelo: l.modelo })),
    llama,
    lider: cfg.lider,
    ...(cfg.sinEntrenar ? { sinEntrenar: true } : {}),
  };
}
