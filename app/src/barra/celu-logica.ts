// Actualizar desde el celular: qué se muestra en cada momento. Puro (lo prueba tests/actualizar-celu.test.ts); la pantalla es
// ActualizarCelu.tsx. El estado de verdad es el del motor (`EstadoActTrama`); acá sólo se suma lo que el motor no puede saber:
// que el celular se quedó sin él, y lo que se recuerda entre la recarga que hace la página al volver.
import type { AvisoClaude as Aviso, CorriendoTrama, EquipoTrama, EstadoActTrama, OcupacionTrama, PasoInstalacion } from "../datos/fuente.ts";

export type Vista = "cargando" | "nopuede" | "aldia" | "elegir" | "corre" | "clave" | "curso" | "corte" | "novuelve" | "listo" | "error";
/** Lo que la persona está haciendo antes de que arranque. */
export type Paso = "elegir" | "corre" | "clave";
/**
 * Lo que sobrevive a la recarga (sessionStorage): a qué versión se pidió ir, los chats a los que se les cortó la respuesta, las
 * notas del release, si la pantalla estaba abierta y si ya estaba instalando. Nunca la contraseña.
 */
export type Recuerdo = { version: string; cortados: string[]; notas?: string; abierta: boolean; instalando: boolean };

/** Cuánto se espera sin motor antes de decir que no vuelve (ms). El reinicio de verdad son unos segundos. */
export const NO_VUELVE_MS = 90_000;

export function recuerdoDe(json: string | null): Recuerdo | null {
  if (!json) return null;
  try {
    const r = JSON.parse(json) as Partial<Recuerdo>;
    if (typeof r.version !== "string" || !r.version) return null;
    return {
      version: r.version,
      cortados: Array.isArray(r.cortados) ? r.cortados.filter((x): x is string => typeof x === "string") : [],
      ...(typeof r.notas === "string" ? { notas: r.notas } : {}),
      abierta: r.abierta === true,
      instalando: r.instalando === true,
    };
  } catch {
    return null;
  }
}

/**
 * Lo recordado, puesto al día con lo que dice el motor; `null`: no cambia. Terminada (bien o mal) deja de «estar instalando»: si no,
 * cualquier corte de después abría la pantalla del reinicio. Y la versión es la del motor: pudo salir otra mientras se esperaba.
 */
export function alDia(r: Recuerdo | null, act: EstadoActTrama): Recuerdo | null {
  if (!r || act.fase === "nada" || act.fase === "esperando") return null;
  if (act.fase === "error") return r.instalando ? { ...r, instalando: false } : null;
  const instalando = act.fase === "instalando";
  if (r.instalando === instalando && r.version === act.version) return null;
  // Las notas anotadas son de la versión que se pidió.
  const { notas, ...resto } = r;
  return { ...resto, ...(notas !== undefined && r.version === act.version ? { notas } : {}), instalando, version: act.version };
}

/** La versión de la que se habla: la del motor mientras hace algo o al terminar; si no, la recordada o la que se ofrece. */
export const versionDe = (act: EstadoActTrama, recordada: string | undefined, ultima: string | undefined): string =>
  act.fase === "nada" || act.fase === "error" ? recordada || ultima || "" : act.version;

const DEL_PASO = { bajando: "ac.bajando", compilando: "ac.compilando", motor: "ac.motor", ventana: "ac.ventana" } as const;
export type Palabra = { clave: string; vars?: Record<string, string | number>; icono?: "error" | "espera" };

/** En qué anda, en pocas palabras (el aviso de la lista y la línea del equipo). */
export function palabraCelu(tipo: string, act: EstadoActTrama, version: string, ultimo?: PasoInstalacion): Palabra {
  if (tipo === "error") return { clave: ultimo === "bajando" ? "ac.errorBajar" : "tj.error", icono: "error" };
  if (tipo === "esperando") {
    if (act.fase === "esperando" && act.preparacion === "preparando" && !act.espera?.length) return { clave: "ac.preparando" };
    const n = act.fase === "esperando" ? (act.espera?.length ?? 0) : 0;
    return { clave: n === 1 ? "ac.enEspera1" : n > 1 ? "ac.enEsperaN" : "ac.enEspera", vars: { n }, icono: "espera" };
  }
  if (tipo === "actualizando") return { clave: act.fase === "instalando" && act.paso ? DEL_PASO[act.paso] : "ac.preparando" };
  return { clave: "ac.hay", vars: { v: version } };
}

export type Mirada = {
  act: EstadoActTrama;
  aviso: Aviso | null | undefined;
  equipo: EquipoTrama | null;
  recuerdo: Recuerdo | null;
  paso: Paso;
  /** Cuándo se cortó la conexión (ms), o `null`: conectado. */
  caidaDesde: number | null;
  ahora: number;
  noVuelveMs?: number;
};

export function vistaDe(m: Mirada): Vista {
  const instalando = m.act.fase === "instalando" || !!m.recuerdo?.instalando;
  const llego = !!m.recuerdo && (m.equipo?.version === m.recuerdo.version || (m.act.fase === "hecho" && m.act.version === m.recuerdo.version));
  if (m.caidaDesde !== null && instalando) return m.ahora - m.caidaDesde >= (m.noVuelveMs ?? NO_VUELVE_MS) ? "novuelve" : "corte";
  if (m.act.fase === "instalando" || m.act.fase === "esperando") return "curso";
  // Los pasos que la persona está dando tapan un resultado de antes (un error que se reintenta).
  if (m.paso !== "elegir") return m.paso;
  if (m.act.fase === "error") return "error";
  if (llego || m.act.fase === "hecho") return "listo";
  if (!m.equipo || m.aviso === undefined) return "cargando";
  if (!m.equipo.puede) return "nopuede";
  return m.aviso ? "elegir" : "aldia";
}

/** Los chats cuya respuesta se corta si se actualiza ahora. */
export const chatsCortados = (o: OcupacionTrama): string[] => (o.detalle ?? []).filter((c) => c.tipo === "chat").map((c) => c.nombre);
export const hayAlgo = (o: OcupacionTrama): boolean => o.leyendo || o.lideres + o.workers + o.otras > 0;
/** Los chats primero, después los workers y la integración: el orden en que importa leerlos. */
export const corriendo = (o: OcupacionTrama): CorriendoTrama[] => o.detalle ?? [];
