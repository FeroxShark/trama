// Las otras máquinas con trama: `$HILOS_STATE/maquinas.json`. Sin el archivo no hay ninguna
// y trama es la de siempre: nadie lo lee hasta que lo pide quien junta (costo cero). Sin `electron`
// ni estado propio: lo prueba tests/maquinas-config.test.ts.
import { readFileSync } from "node:fs";

/**
 * Otra máquina: su id (el prefijo de sus filas, `servidor:…`), cómo se la nombra y dónde escucha su motor.
 * `prender`: el comando que la prende (`prender-pc`, Wake-on-LAN). Con él es una máquina sólo para prender: la tiene la otra máquina para
 * mostrar "PC apagada · Prender" (electron/pc-estado.ts) y nunca se conecta a su motor (la confianza va en un solo sentido).
 */
export type Maquina = { id: string; nombre: string; url: string; prender?: string };

/** Dónde vive `prender-pc` en la otra máquina (`"prender": true`). */
export const PRENDER_DEFECTO = "~/.local/bin/prender-pc";

/**
 * Capacidad de workers en otra máquina: apagada por defecto hasta reunir los pedazos de seguridad,
 * revocación y admisión (docs/diseno/workers-en-otra-maquina.md, sección 7).
 */
export const WORKERS_OTRA_MAQUINA_ACTIVO = false;

/**
 * Par autorizado en `maquinas.json` (`workers.pares[]`) para encargar, consultar o seguir workers
 * en esta máquina. La identidad se valida por `nodo` (estable de Tailscale) y `generacion`; el alias
 * `maquina` sólo nombra al par una vez autenticado.
 */
export type ParWorker = {
  /** Id corto del par (`laptop`), el que esta máquina guarda en `jefe_maquina` al autenticarlo. */
  maquina: string;
  /** Nombre para mostrar del par. */
  nombre: string;
  /** Identidad estable del nodo en Tailscale (`Node.StableID`), sensible a mayúsculas. */
  nodo: string;
  /** Generación de la autorización (entero >= 1); reautorizar desde esta máquina sube este número. */
  generacion: number;
  /** Si este par concreto está habilitado; `false` lo suspende sin perder su generación. */
  habilitado: boolean;
};

/** Configuración de workers en otra máquina dentro de `maquinas.json`. Por defecto apagada. */
export type ConfigWorkers = {
  /** Interruptor explícito en `maquinas.json`; si falta o no es `true`, queda en `false`. */
  habilitado: boolean;
  /** Pares configurados con nodo estable y generación, sin repetir `maquina` ni `nodo`. */
  pares: ParWorker[];
};

/**
 * `esta`: el id de esta máquina para las demás (lo que ponen en sus filas). `maquinas`: las otras, sin
 * repetir ni ser `esta`. `workers`: pares autorizados para workers entre máquinas (ausente en una sola máquina).
 * `malas`: lo que no se entendió, una línea por entrada (al log, no rompe al resto).
 */
export type ConfigMaquinas = {
  esta: string;
  /** Cómo se llama esta máquina y su color (`#rrggbb`) en el celular: el título y el ícono de su entrada (electron/identidad.ts). Sólo si el archivo los trae. */
  nombre?: string;
  color?: string;
  maquinas: Maquina[];
  /** Configuración de workers en otra máquina (`workers` en `maquinas.json`). Ausente si no se configura. */
  workers?: ConfigWorkers;
  malas: string[];
};

/** Sin archivo: sólo esta máquina. */
export const SOLA: ConfigMaquinas = { esta: "pc", maquinas: [], malas: [] };

/** Un id corto, sin `:` (separa máquina e id) y en minúsculas: va en cada id de fila y en la URL. */
const ID = /^[a-z][a-z0-9-]{0,15}$/;

/** Comprueba si un valor es un id corto válido de máquina. */
export const esMaquinaId = (s: unknown): s is string => typeof s === "string" && ID.test(s);

/**
 * Identidad estable de un nodo de Tailscale (`Self.ID` en `status`, `Node.StableID` en `whois`).
 * Sensible a mayúsculas; rechaza nombres DNS (llevan punto), IPs, `nodekey:...` (llevan `:`), rutas y espacios.
 */
const NODO_ESTABLE = /^[A-Za-z0-9][A-Za-z0-9_-]{3,127}$/;

/** Comprueba si un valor tiene la forma de una identidad estable de nodo de Tailscale. */
export const esNodoEstable = (s: unknown): s is string => typeof s === "string" && NODO_ESTABLE.test(s);

/** Parsea `workers` dentro de `maquinas.json`, fallando cerrado ante campos mal formados o colisiones. */
function parsearWorkers(crudo: unknown, esta: string, nombresPorId: ReadonlyMap<string, string>, malas: string[]): ConfigWorkers | undefined {
  if (crudo === undefined) return undefined;
  if (typeof crudo !== "object" || crudo === null || Array.isArray(crudo)) {
    malas.push("workers: debe ser un objeto");
    return undefined;
  }
  const w = crudo as { habilitado?: unknown; pares?: unknown };
  let habilitado = false;
  if (w.habilitado === true || w.habilitado === false) habilitado = w.habilitado;
  else if (w.habilitado !== undefined) malas.push("workers.habilitado: debe ser booleano");

  const candidatos: ParWorker[] = [];
  if (w.pares !== undefined && !Array.isArray(w.pares)) {
    malas.push("workers.pares: no es una lista");
  } else if (Array.isArray(w.pares)) {
    for (const [i, raw] of w.pares.entries()) {
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        malas.push(`workers.pares[#${i}]: no es un objeto`);
        continue;
      }
      const p = raw as { maquina?: unknown; nombre?: unknown; nodo?: unknown; generacion?: unknown; habilitado?: unknown };
      if (!esMaquinaId(p.maquina)) {
        malas.push(`workers.pares[#${i}]: maquina inválida`);
        continue;
      }
      if (p.maquina === esta) {
        malas.push(`workers.pares[${p.maquina}]: no puede ser esta máquina`);
        continue;
      }
      if (!esNodoEstable(p.nodo) || p.nodo.toLowerCase() === p.maquina || p.nodo.toLowerCase() === esta) {
        malas.push(`workers.pares[${p.maquina}]: nodo estable inválido`);
        continue;
      }
      if (typeof p.generacion !== "number" || !Number.isSafeInteger(p.generacion) || p.generacion < 1) {
        malas.push(`workers.pares[${p.maquina}]: generacion inválida`);
        continue;
      }
      let parHabilitado = true;
      if (p.habilitado === true || p.habilitado === false) parHabilitado = p.habilitado;
      else if (p.habilitado !== undefined) {
        malas.push(`workers.pares[${p.maquina}]: habilitado debe ser booleano`);
        continue;
      }
      const n = typeof p.nombre === "string" ? p.nombre.trim().slice(0, 40) : "";
      candidatos.push({
        maquina: p.maquina,
        nombre: n || nombresPorId.get(p.maquina) || p.maquina,
        nodo: p.nodo,
        generacion: p.generacion,
        habilitado: parHabilitado,
      });
    }
  }

  // Ante colisión de `maquina` o de `nodo`, fallamos cerrado descartando las entradas ambiguas.
  const cuentaMaquina = new Map<string, number>();
  const cuentaNodo = new Map<string, number>();
  for (const c of candidatos) {
    cuentaMaquina.set(c.maquina, (cuentaMaquina.get(c.maquina) ?? 0) + 1);
    cuentaNodo.set(c.nodo, (cuentaNodo.get(c.nodo) ?? 0) + 1);
  }
  const pares: ParWorker[] = [];
  const reportadosMaquina = new Set<string>();
  const reportadosNodo = new Set<string>();
  for (const c of candidatos) {
    const chocaMaquina = (cuentaMaquina.get(c.maquina) ?? 0) > 1;
    const chocaNodo = (cuentaNodo.get(c.nodo) ?? 0) > 1;
    if (chocaMaquina && !reportadosMaquina.has(c.maquina)) {
      reportadosMaquina.add(c.maquina);
      malas.push(`workers.pares[${c.maquina}]: maquina repetida`);
    }
    if (chocaNodo && !reportadosNodo.has(c.nodo)) {
      reportadosNodo.add(c.nodo);
      malas.push(`workers.pares[${c.maquina}]: nodo repetido`);
    }
    if (!chocaMaquina && !chocaNodo) pares.push(c);
  }

  return { habilitado, pares };
}

/** `{ version: 1, esta, nombre?, color?, maquinas: [{ id, nombre, url }], workers?: { habilitado?, pares? } }`. Versión desconocida o JSON roto: error, no se adivina. */
export function parsearMaquinas(j: unknown): ConfigMaquinas | { error: string } {
  const o = (j ?? {}) as { version?: unknown; esta?: unknown; nombre?: unknown; color?: unknown; maquinas?: unknown; workers?: unknown };
  if (typeof j !== "object" || j === null) return { error: "maquinas.json no es un objeto" };
  if (o.version !== 1) return { error: `maquinas.json: versión desconocida ${JSON.stringify(o.version)}` };
  const esta = o.esta === undefined ? SOLA.esta : o.esta;
  if (typeof esta !== "string" || !ID.test(esta)) return { error: `maquinas.json: "esta" no es un id (${JSON.stringify(o.esta)})` };
  if (o.maquinas !== undefined && !Array.isArray(o.maquinas)) return { error: 'maquinas.json: "maquinas" no es una lista' };
  const maquinas: Maquina[] = [];
  const malas: string[] = [];
  const vistos = new Set([esta]);
  const nombresPorId = new Map<string, string>();
  for (const [i, m] of ((o.maquinas ?? []) as unknown[]).entries()) {
    const { id, nombre, url, prender } = (m ?? {}) as { id?: unknown; nombre?: unknown; url?: unknown; prender?: unknown };
    if (typeof id !== "string" || !ID.test(id)) {
      malas.push(`#${i}: id inválido`);
      continue;
    }
    if (vistos.has(id)) {
      malas.push(`${id}: repetido`);
      continue;
    }
    let u: URL | null = null;
    try {
      u = typeof url === "string" ? new URL(url) : null;
    } catch {}
    if (!u || (u.protocol !== "http:" && u.protocol !== "https:") || u.username || u.password) {
      malas.push(`${id}: url inválida`);
      continue;
    }
    // Una ruta absoluta o bajo `~/`, sin argumentos: el comando se corre solo, nunca con algo que venga de afuera.
    let cmd: string | undefined;
    if (prender === true) cmd = PRENDER_DEFECTO;
    else if (prender !== undefined && prender !== false) {
      if (typeof prender === "string" && /^(~\/|\/)[^\0\n]{1,300}$/.test(prender)) cmd = prender;
      else {
        malas.push(`${id}: prender no es una ruta`);
        continue;
      }
    }
    vistos.add(id);
    const n = typeof nombre === "string" ? nombre.trim().slice(0, 40) : "";
    const mostrado = n || id;
    nombresPorId.set(id, mostrado);
    maquinas.push({ id, nombre: mostrado, url: u.origin, ...(cmd ? { prender: cmd } : {}) });
  }
  const yo: { nombre?: string; color?: string } = {};
  if (typeof o.nombre === "string" && o.nombre.trim()) yo.nombre = o.nombre.trim().slice(0, 40);
  if (o.color !== undefined) {
    if (typeof o.color === "string" && /^#[0-9a-f]{6}$/i.test(o.color)) yo.color = o.color.toLowerCase();
    else malas.push("color: no es #rrggbb");
  }
  const workers = parsearWorkers(o.workers, esta, nombresPorId, malas);
  return { esta, ...yo, maquinas, ...(workers ? { workers } : {}), malas };
}

/**
 * Indica si la capacidad de workers en otra máquina está habilitada para esta configuración.
 * Por defecto permanece apagada (`WORKERS_OTRA_MAQUINA_ACTIVO = false`) hasta integrar todos los pedazos.
 */
export function workersOtraMaquinaHabilitados(config: ConfigMaquinas, o: { capacidadActiva?: boolean } = {}): boolean {
  if (!(o.capacidadActiva ?? WORKERS_OTRA_MAQUINA_ACTIVO)) return false;
  return config.workers?.habilitado === true;
}

/**
 * Busca un par habilitado únicamente por su identidad estable de nodo en Tailscale (comparación exacta).
 * Nunca busca por alias (`maquina`) ni por nombre, y falla cerrado si la capacidad está apagada.
 */
export function parWorkerPorNodo(config: ConfigMaquinas, nodo: string, o: { capacidadActiva?: boolean } = {}): ParWorker | null {
  if (!workersOtraMaquinaHabilitados(config, o)) return null;
  if (!esNodoEstable(nodo)) return null;
  const coincidencias = config.workers?.pares.filter((p) => p.nodo === nodo) ?? [];
  if (coincidencias.length !== 1) return null;
  const par = coincidencias[0];
  if (!par.habilitado || !esMaquinaId(par.maquina) || par.maquina === config.esta) return null;
  if (!Number.isSafeInteger(par.generacion) || par.generacion < 1) return null;
  return par;
}

/** Lee `maquinas.json`; si no está, `SOLA`. */
export function leerMaquinas(archivo: string): ConfigMaquinas | { error: string } {
  let texto: string;
  try {
    texto = readFileSync(archivo, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return SOLA;
    return { error: `maquinas.json: ${(e as Error).message}` };
  }
  try {
    return parsearMaquinas(JSON.parse(texto));
  } catch {
    return { error: "maquinas.json: JSON roto" };
  }
}

/** Un id válido para `maquinas.json` a partir de un nombre: sin tildes, minúsculas, letra al principio, máximo 16. */
export function idDe(nombre: string): string {
  const s = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16)
    .replace(/-+$/, "");
  if (!s) return "maquina";
  return /^[a-z]/.test(s) ? s : `m${s}`.slice(0, 16).replace(/-+$/, "");
}
