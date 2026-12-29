// Lo único de `modelos.json` que se puede cambiar desde el celular (`modelos:cambiar`): el dibujo del equipo (modelo del chat,
// tareas, estilo, cuándo y cuántos reparte), los avances en vivo, los tres ajustes de los ayudantes, qué modelos y esfuerzos están permitidos, el consejero (`advisor`),
// el contexto antes de compactar y «No usar modelos que entrenan». `modelos:guardar` manda la config entera (servidores locales,
// claves, topes de cupo, memoria compartida) y sigue siendo sólo de la PC.
// Acá está la lista cerrada de campos y de valores, validados con los mismos chequeos que `modelos:guardar`. Cada cambio viaja
// con lo que se veía antes: si en el archivo ya hay otra cosa, no se pisa.
// Puro, sin imports de Node: lo prueba tests/modelos-celular.test.ts.
import { parValido } from "./advisor.ts";
import { esPresetContextoOrq } from "./autocompact-tope.ts";
import { EFFORTS_CALIDAD, type EffortCalidad } from "./efforts-calidad.ts";
import {
  AUTOCOMPACT_FAMILIAS,
  AUTOCOMPACT_HAIKU,
  AYUDANTES,
  ayudantesValidos,
  CALIDAD_MAX,
  cuandoTextoValido,
  esCuandoOrq,
  esEstiloOrq,
  esModoOrq,
  EXCLUIR_MAX,
  PERFILES,
  FORMA_CALIDAD,
  FORMA_EXCLUIR,
  leerConfig,
  TIPOS,
  validarEleccion,
  type AjusteAyudantes,
  type AutocompactConfig,
  type ConfigModelos,
  type Tipo,
} from "./modelos-tipos.ts";
import { CLAVE_ENTRENAN, entrenaDe } from "./opencode-entrenan.ts";

export type CampoWorkerCelular = `worker:${Tipo}`;
export const CAMPOS_WORKERS_CELULAR = TIPOS.map((t): CampoWorkerCelular => `worker:${t}`);

export const CAMPOS_CELULAR = [
  "lider",
  "worker:default",
  "worker:codigo-acotado",
  "worker:codigo-multi",
  "worker:frontend",
  "worker:debug",
  "worker:diseno",
  "worker:lectura",
  "worker:mecanico",
  "orq_modo",
  "orq_estilo",
  "orq_cuando",
  "orq_cuando_texto",
  "orq_ayudantes",
  "avances_vivo",
  "seguir_solo",
  "avisar_repetidos",
  "revisar_entre_si",
  "excluir",
  "efforts_permitidos",
  "advisor",
  "advisor_orquestador",
  "autocompact",
  "autocompact_lider",
  "autocompact_orquestador",
  "preset_contexto",
  "evitar_modelos_que_entrenan",
  "perfil",
] as const;
export type CampoCelular = (typeof CAMPOS_CELULAR)[number];
export type CambioCelular = { campo: CampoCelular; antes: unknown; valor: unknown };

/** Los topes que se ofrecen desde el celular, en tokens (además de nativo, `null`): los atajos de Ajustes y el de fábrica de Haiku. */
export const TOPES_CELULAR: readonly number[] = [100_000, 200_000, AUTOCOMPACT_HAIKU, 500_000];

const esObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const esCampo = (x: unknown): x is CampoCelular => (CAMPOS_CELULAR as readonly unknown[]).includes(x);
const esFamilia = (k: string) => (AUTOCOMPACT_FAMILIAS as readonly string[]).includes(k);
const esWorker = (campo: CampoCelular): campo is Extract<CampoCelular, CampoWorkerCelular> => campo.startsWith("worker:");
const tipoDe = (campo: CampoWorkerCelular) => campo.slice("worker:".length) as Tipo;

const CLAVES_ORQ: Partial<Record<CampoCelular, "modo" | "estilo" | "cuando" | "cuando_texto" | "ayudantes">> = {
  orq_modo: "modo",
  orq_estilo: "estilo",
  orq_cuando: "cuando",
  orq_cuando_texto: "cuando_texto",
  orq_ayudantes: "ayudantes",
};

const esAyudantes = (c: CampoCelular): c is AjusteAyudantes => (AYUDANTES as readonly string[]).includes(c);

/** Lo que vale hoy un campo en la config leída; `null` si no está (el preset sin elegir es «equilibrado»; avances, `true`). */
export function valorDe(c: ConfigModelos, campo: CampoCelular): unknown {
  if (campo === "preset_contexto") return c.orquestacion?.preset_contexto ?? "equilibrado";
  const orq = CLAVES_ORQ[campo];
  if (orq) {
    const v = c.orquestacion?.[orq];
    return orq === "cuando_texto" ? (typeof v === "string" && v.trim() ? v.trim() : null) : (v ?? null);
  }
  if (esWorker(campo)) return c.workers[tipoDe(campo)] ?? null;
  if (campo === "avances_vivo") return c.avances_vivo ?? true;
  if (esAyudantes(campo)) return c[campo] ?? true;
  if (campo === "perfil") return c.perfil ?? "equilibrado";
  if (campo === "excluir") return c.excluir;
  if (campo === "efforts_permitidos") return c.efforts_permitidos && Object.keys(c.efforts_permitidos).length ? c.efforts_permitidos : null;
  // Lo que queda es una clave de la raíz del archivo, con el mismo nombre.
  return c[campo as Extract<CampoCelular, keyof ConfigModelos>] ?? null;
}

/** El mismo valor da el mismo texto, sin importar el orden de las claves. */
const huella = (x: unknown): string =>
  JSON.stringify(x ?? null, (_k, v: unknown) => (esObj(v) ? Object.fromEntries(Object.entries(v).sort(([a], [z]) => (a < z ? -1 : 1))) : v));
export const mismoValor = (a: unknown, b: unknown): boolean => huella(a) === huella(b);

/**
 * Lo que cambió entre lo leído y lo que se quiere guardar, sólo en los campos abiertos. «No entrenar» tiene su propio botón y el
 * borrador de la pantalla no lo lleva: que falte no es un cambio (si no, con el ajuste puesto, el celular no podría guardar nada).
 */
export const cambiosCelular = (antes: ConfigModelos, ahora: ConfigModelos): CambioCelular[] =>
  CAMPOS_CELULAR.filter((campo) => campo !== "evitar_modelos_que_entrenan" || ahora[campo] !== undefined).map((campo) => ({ campo, antes: valorDe(antes, campo), valor: valorDe(ahora, campo) })).filter((x) => !mismoValor(x.antes, x.valor));

/** La forma del pedido, o qué tiene de malo: `cerrado` (un campo que no se abre desde el celular) o `forma`. */
export function leerCambios(x: unknown): CambioCelular[] | "cerrado" | "forma" {
  if (!Array.isArray(x) || !x.length || x.length > CAMPOS_CELULAR.length) return "forma";
  const lista: CambioCelular[] = [];
  for (const c of x as unknown[]) {
    if (!esObj(c)) return "forma";
    if (!esCampo(c.campo)) return "cerrado";
    if (Object.keys(c).some((k) => !["campo", "antes", "valor"].includes(k)) || !("antes" in c) || !("valor" in c)) return "forma";
    if (lista.some((y) => y.campo === c.campo)) return "forma";
    lista.push({ campo: c.campo, antes: c.antes, valor: c.valor });
  }
  return lista;
}

const VACIO: AutocompactConfig = { defecto: null, por_modelo: {} };

/**
 * ¿Es un tope que se puede poner desde el celular? Por familia, nativo o uno de `TOPES_CELULAR`. Lo que el celular no ofrece (`defecto`, un
 * modelo por su id, un tope escrito a mano en la PC) sólo puede volver igual a como está en el archivo.
 */
function topeValido(v: unknown, bases: AutocompactConfig[]): boolean {
  if (!esObj(v) || !esObj(v.por_modelo) || Object.keys(v).some((k) => k !== "defecto" && k !== "por_modelo")) return false;
  const por = v.por_modelo;
  return bases.some((b) => {
    if ((v.defecto ?? null) !== b.defecto) return false;
    const igual = (k: string) => Object.hasOwn(b.por_modelo, k) && Object.hasOwn(por, k) && por[k] === b.por_modelo[k];
    return (
      Object.entries(por).every(([k, n]) => igual(k) || (esFamilia(k) && (n === null || (TOPES_CELULAR as readonly unknown[]).includes(n)))) &&
      Object.keys(b.por_modelo).every((k) => esFamilia(k) || igual(k))
    );
  });
}

const OPCIONES_CELULAR_MAX = 6;

function eleccionValida(v: unknown, donde: string, hoy: ConfigModelos, permiteFijo: boolean): boolean {
  if (v === null) return true;
  if (!esObj(v)) return false;
  const permitidas = permiteFijo ? ["modelo", "effort", "fijo", "opciones"] : ["modelo", "effort"];
  if (Object.keys(v).some((k) => !permitidas.includes(k))) return false;
  if (permiteFijo && v.fijo !== undefined && v.fijo !== null && typeof v.fijo !== "boolean") return false;
  // Varios modelos para una tarea: de dos a seis, sin repetidos, cada uno una elección que valga, y siempre elegidos a mano.
  const ops = v.opciones;
  if (ops !== undefined) {
    if (v.fijo !== true || !Array.isArray(ops) || ops.length < 2 || ops.length > OPCIONES_CELULAR_MAX) return false;
    if (new Set(ops.map((o) => (esObj(o) ? o.modelo : o))).size !== ops.length) return false;
    if (!ops.every((o) => eleccionValida(o, donde, hoy, false) && o !== null)) return false;
  }
  try {
    validarEleccion(v, donde, hoy.locales);
    return true;
  } catch {
    return false;
  }
}

/** ¿Vale ese valor para ese campo, con lo que el archivo dice ahora? Mismos chequeos que `modelos:guardar`. */
export function valorValido(campo: CampoCelular, v: unknown, hoy: ConfigModelos): boolean {
  if (campo === "lider") return eleccionValida(v, "lider", hoy, false);
  if (esWorker(campo)) return eleccionValida(v, tipoDe(campo), hoy, true);
  if (campo === "orq_modo") return v === null || esModoOrq(v);
  if (campo === "orq_estilo") return v === null || esEstiloOrq(v);
  if (campo === "orq_cuando") return v === null || esCuandoOrq(v);
  if (campo === "orq_cuando_texto") return v === null || cuandoTextoValido(v);
  if (campo === "orq_ayudantes") return v === null || ayudantesValidos(v);
  if (campo === "avances_vivo" || esAyudantes(campo)) return typeof v === "boolean";
  if (campo === "perfil") return (PERFILES as readonly unknown[]).includes(v);
  if (campo === "excluir") {
    return Array.isArray(v) && v.length <= EXCLUIR_MAX && v.every((x) => typeof x === "string" && FORMA_EXCLUIR.test(x.trim()));
  }
  if (campo === "efforts_permitidos") {
    if (v === null) return true;
    if (!esObj(v)) return false;
    const ks = Object.keys(v);
    if (ks.length > CALIDAD_MAX) return false;
    return ks.every((k) => FORMA_CALIDAD.test(k) && Array.isArray(v[k]) && (v[k] as unknown[]).every((e) => (EFFORTS_CALIDAD as readonly unknown[]).includes(e)));
  }
  if (campo === "preset_contexto") return esPresetContextoOrq(v);
  if (campo === "evitar_modelos_que_entrenan") return typeof v === "boolean";
  if (campo === "advisor" || campo === "advisor_orquestador") return v === null || (esObj(v) && Object.entries(v).every(([k, a]) => parValido(k, a)));
  const workers = hoy.autocompact ?? VACIO;
  if (campo === "autocompact") return topeValido(v ?? VACIO, [workers]);
  // Los líderes y el orquestador: `null` es «igual que los workers»; al separarlos arrancan de una copia de lo de los workers.
  const propio = hoy[campo];
  return v === null || topeValido(v, propio ? [propio, workers] : [workers]);
}

// --- Lo que desde el celular no se puede elegir: lo que entrena con tus datos o se paga por uso. La PC sí puede.

/** Proveedores de OpenCode que no cobran por uso: su plan Go, NVIDIA NIM (gratis) y los servidores locales. */
const SIN_COBRO = ["opencode-go", "nvidia", "ollama", "lmstudio", "llama.cpp", "github-copilot"];

/**
 * ¿Se paga por uso? DeepSeek con tu key, OpenCode Zen que no sea gratis y cualquier otro proveedor conectado a OpenCode (ante la duda, sí). Los
 * `…:free` son gratis. No mira espacios de más ni mayúsculas: `pa` lanza igual un `DSH:…`.
 */
export function cobraPorApi(crudo: string): boolean {
  const id = crudo.trim().toLowerCase();
  if (id.startsWith("dsh:deepseek/")) return true;
  const m = /^(?:opencode|dsh):([^/]+)\/(.+)$/.exec(id);
  if (!m || id.startsWith("dsh:ollama/")) return false;
  const [, proveedor, modelo] = m as unknown as [string, string, string];
  if (modelo.endsWith(":free")) return false;
  if (proveedor === "opencode") return !(modelo.endsWith("-free") || modelo === "big-pickle");
  return !SIN_COBRO.includes(proveedor);
}

export type MotivoVedado = "entrena" | "api";

/** Por qué ese modelo no se puede elegir desde el celular; `null`: se puede. Lo usan el motor y (para avisarlo antes) la ventana. */
export const motivoVedadoCelular = (id: string): MotivoVedado | null => (entrenaDe(id) === "entrena" ? "entrena" : cobraPorApi(id) ? "api" : null);

/** Los modelos que nombra una elección: el suyo y, si trae varios, los de `opciones`. */
function modelosDe(v: unknown): string[] {
  if (typeof v === "string") return [v];
  if (!esObj(v)) return [];
  return [...modelosDe(v.modelo), ...(Array.isArray(v.opciones) ? v.opciones.flatMap(modelosDe) : [])];
}

/**
 * El primer modelo vedado que ese cambio elegiría de nuevo (líder o tarea). Lo que ya estaba elegido desde la PC puede volver
 * igual; ponerlo «fijo» cuenta como elegirlo.
 */
export function vedadoNuevo(campo: CampoCelular, actual: unknown, valor: unknown): { modelo: string; motivo: MotivoVedado } | null {
  if (campo !== "lider" && !esWorker(campo)) return null;
  const seFija = esObj(valor) && valor.fijo === true && !(esObj(actual) && actual.fijo === true);
  const ya = seFija ? [] : modelosDe(actual);
  for (const modelo of modelosDe(valor)) {
    const motivo = ya.includes(modelo) ? null : motivoVedadoCelular(modelo);
    if (motivo) return { modelo, motivo };
  }
  return null;
}

/** «No usar modelos que entrenan» desde el celular sólo se prende: apagarlo es de la computadora. */
export const apagaNoEntrenar = (campo: CampoCelular, valor: unknown): boolean => campo === CLAVE_ENTRENAN && valor !== true;

const sobre = (viejo: unknown, nuevo: Record<string, unknown>, quitar: string[]) => {
  const o: Record<string, unknown> = esObj(viejo) ? { ...viejo } : {};
  for (const k of quitar) delete o[k];
  return Object.assign(o, nuevo);
};

/** El archivo con ese campo cambiado y todo lo demás tal cual (también lo que Trama no conoce). */
export function ponerCampo(obj: Record<string, unknown>, campo: CampoCelular, valor: unknown): Record<string, unknown> {
  const o = { ...obj };
  if (campo === "lider") {
    if (valor === null) delete o.lider;
    else {
      const e = valor as { modelo: string; effort?: string };
      const limpio: Record<string, unknown> = { modelo: e.modelo, ...(e.effort ? { effort: e.effort } : {}) };
      o.lider = sobre(o.lider, limpio, ["effort"]);
    }
    return o;
  }
  if (esWorker(campo)) {
    const tipo = tipoDe(campo);
    const w: Record<string, unknown> = esObj(o.workers) ? { ...o.workers } : {};
    if (valor === null) delete w[tipo];
    else {
      type E = { modelo: string; effort?: string };
      const e = valor as E & { fijo?: boolean; opciones?: E[] };
      const solo = ({ modelo, effort }: E) => ({ modelo, ...(effort ? { effort } : {}) });
      const limpio: Record<string, unknown> = { ...solo(e), ...(e.fijo === true ? { fijo: true } : {}), ...(e.opciones ? { opciones: e.opciones.map(solo) } : {}) };
      w[tipo] = sobre(w[tipo], limpio, ["effort", "fijo", "opciones"]);
    }
    if (Object.keys(w).length) o.workers = w;
    else delete o.workers;
    return o;
  }
  if (campo === "preset_contexto") {
    const orq: Record<string, unknown> = esObj(o.orquestacion) ? { ...o.orquestacion } : {};
    if (valor === "equilibrado") delete orq.preset_contexto;
    else orq.preset_contexto = valor;
    if (Object.keys(orq).length) o.orquestacion = orq;
    else delete o.orquestacion;
    return o;
  }
  const orqClave = CLAVES_ORQ[campo];
  if (orqClave) {
    const orq: Record<string, unknown> = esObj(o.orquestacion) ? { ...o.orquestacion } : {};
    if (valor === null) delete orq[orqClave];
    else orq[orqClave] = orqClave === "cuando_texto" ? (valor as string).trim() : valor;
    if (Object.keys(orq).length) o.orquestacion = orq;
    else delete o.orquestacion;
    return o;
  }
  if (campo === "perfil") {
    if (valor === "equilibrado") delete o.perfil;
    else o.perfil = valor;
    return o;
  }
  if (campo === "avances_vivo" || esAyudantes(campo)) {
    if (valor === false) o[campo] = false;
    else delete o[campo];
    return o;
  }
  if (campo === "excluir") {
    const lista: string[] = [];
    for (const x of valor as string[]) {
      const s = x.trim();
      if (!lista.includes(s)) lista.push(s);
    }
    if (lista.length) o.excluir = lista;
    else delete o.excluir;
    return o;
  }
  if (campo === "efforts_permitidos") {
    if (!esObj(valor) || !Object.keys(valor).length) delete o.efforts_permitidos;
    else {
      const ep: Record<string, EffortCalidad[]> = {};
      for (const [k, arr] of Object.entries(valor)) ep[k] = EFFORTS_CALIDAD.filter((e) => (arr as unknown[]).includes(e));
      o.efforts_permitidos = ep;
    }
    return o;
  }
  const propio = campo === "autocompact_lider" || campo === "autocompact_orquestador";
  // Vacío no se escribe, salvo el de los líderes y el del orquestador: presentes aunque vacíos quieren decir «el suyo».
  const vacio = valor === null || (!propio && mismoValor(valorDe(leerConfig({ [campo]: valor }), campo), null));
  if (vacio) delete o[campo];
  else o[campo] = valor;
  return o;
}
