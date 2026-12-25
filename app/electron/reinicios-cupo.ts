// Reinicios de cupo con sorpresa (24/12/2026): funciones puras, sin Electron ni red. Lo usa el motor (`cli/reparto.ts`)
// para publicar en `--cupos` dos campos que sólo van si existen (contrato en el encabezado de la tarea):
// - `regalo`: el proveedor vació el uso antes de la hora prevista. Se deduce del historial de lecturas
//   (`cupos-historial.jsonl`: {t, clave, ventana, usado, vuelve}, epoch en segundos).
// - `guardados`: los reinicios guardados de Antigravity (`banked_resets` de `agy usage --json`), que la persona
//   puede canjear cuando quiere. Nadie vio todavía uno real: se tolera lo que falte y ante una forma desconocida
//   se devuelve null sin romper la lectura del cupo.

export type RegaloCupo = { ventana: string; cuando: string; antes: number; vence: string };
export type GuardadosCupo = { quedan: number; canjeables: number; vence: string | null; motivo: "poco-uso" | "solo-titular" | null };

/** Cuánto tiene que bajar el usado (0..1) entre dos lecturas seguidas para sospechar un regalo. */
export const BAJA_MINIMA_REGALO = 0.2;
/** La `vuelve` de la lectura anterior tenía que estar a más de esto (s) de la lectura nueva. */
export const MARGEN_REGALO_S = 600;
/** Si la `vuelve` nueva se corre hacia adelante más que esto, es una ventana que se deslizó (o la siguiente), no un regalo. */
const CORRIDA_TOLERADA_S = 300;
/** Si la lectura siguiente vuelve a este margen del uso de antes, el salto fue una lectura rara, no un regalo. */
const REBOTE_MARGEN = 0.1;

type Lectura = { t: number; ventana: string; usado: number; vuelve: number | null };

const esDict = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const esNumero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Un instante como epoch ms: acepta Date, epoch en segundos o en ms. */
function aMs(ahora: Date | number): number {
  if (ahora instanceof Date) return ahora.getTime();
  return Math.abs(ahora) > 1e11 ? ahora : ahora * 1000;
}

/** Como el `iso` de reparto: ISO en UTC sin milisegundos. */
const isoDeMs = (ms: number): string => new Date(ms).toISOString().slice(0, 19) + "Z";

/** Una línea del historial (objeto ya leído o JSON crudo) como Lectura de esta clave, o null si no sirve. */
function lecturaDe(linea: unknown, clave: string): Lectura | null {
  let v: unknown = linea;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v) as unknown;
    } catch {
      return null; // línea rota: se saltea, no rompe nada
    }
  }
  if (!esDict(v)) return null;
  if (v.clave !== clave) return null; // la clave lleva la cuenta: otra cuenta no mezcla sus lecturas
  if (!esNumero(v.t) || v.t <= 0) return null;
  if (typeof v.ventana !== "string" || !v.ventana) return null;
  if (!esNumero(v.usado) || v.usado < 0 || v.usado > 1) return null;
  let vuelve: number | null = null;
  if (v.vuelve === null || v.vuelve === undefined) vuelve = null;
  else if (esNumero(v.vuelve)) vuelve = v.vuelve;
  else return null;
  return { t: v.t, ventana: v.ventana, usado: v.usado, vuelve };
}

/**
 * El último regalo vigente de `clave`, o null. Hay regalo cuando entre dos lecturas seguidas de la misma
 * clave y ventana el usado baja 0,20 o más y la `vuelve` de la anterior todavía estaba a más de 10 minutos
 * de la lectura nueva. Quedan afuera los falsos avisos: el reinicio a su hora (la `vuelve` anterior ya venció),
 * la ventana de 5 h sin uso (la `vuelve` se corre sola hacia adelante), el salto de ida y vuelta (la lectura
 * siguiente vuelve al uso de antes) y cualquier línea que no se pueda leer.
 */
export function regaloDe(lineas: unknown, clave: string, ahora: Date | number): RegaloCupo | null {
  const ahoraMs = aMs(ahora);
  const crudas: unknown[] = typeof lineas === "string" ? lineas.split("\n") : Array.isArray(lineas) ? lineas : [];
  const porVentana = new Map<string, { lectura: Lectura; orden: number }[]>();
  crudas.forEach((linea, orden) => {
    const l = lecturaDe(linea, clave);
    if (!l) return;
    const arr = porVentana.get(l.ventana) ?? [];
    arr.push({ lectura: l, orden });
    porVentana.set(l.ventana, arr);
  });

  let mejor: { regalo: RegaloCupo; cuandoS: number; venceS: number } | null = null;
  for (const [ventana, arr] of porVentana) {
    // Desordenadas: manda la hora. A igual hora manda la última línea (es la copia más nueva de la misma lectura).
    arr.sort((a, b) => a.lectura.t - b.lectura.t || a.orden - b.orden);
    const seq: Lectura[] = [];
    for (const { lectura } of arr) {
      if (seq.length && seq[seq.length - 1]!.t === lectura.t) seq[seq.length - 1] = lectura;
      else seq.push(lectura);
    }
    for (let i = 1; i < seq.length; i++) {
      const prev = seq[i - 1]!;
      const curr = seq[i]!;
      if (prev.vuelve === null || curr.vuelve === null) continue; // sin `vuelve` no hay hora contra la que comparar
      if (prev.vuelve - curr.t <= MARGEN_REGALO_S) continue; // el reinicio ya estaba por vencer: fue a su hora
      if (curr.vuelve > prev.vuelve + CORRIDA_TOLERADA_S) continue; // la `vuelve` se corrió (5 h sin uso, ventana nueva)
      if (prev.usado - curr.usado < BAJA_MINIMA_REGALO - 1e-9) continue;
      const siguiente = seq[i + 1];
      if (siguiente && siguiente.usado >= prev.usado - REBOTE_MARGEN && siguiente.usado - curr.usado >= BAJA_MINIMA_REGALO - 1e-9) continue; // ida y vuelta
      if (curr.vuelve * 1000 <= ahoraMs) continue; // ya venció: no es vigente
      const candidato = {
        regalo: { ventana, cuando: isoDeMs(curr.t * 1000), antes: prev.usado, vence: isoDeMs(curr.vuelve * 1000) },
        cuandoS: curr.t,
        venceS: curr.vuelve,
      };
      if (!mejor || candidato.cuandoS > mejor.cuandoS || (candidato.cuandoS === mejor.cuandoS && candidato.venceS > mejor.venceS)) mejor = candidato;
    }
  }
  return mejor?.regalo ?? null;
}

// --- guardados (banked resets de Antigravity) -------------------------------------------------------------

type EntradaGuardada = { quedan: number; canjeables: number; venceMs: number | null; motivo: GuardadosCupo["motivo"] };

const CAMPOS_ENTRADA = ["reset_id", "display_label", "bucket_ids", "claimable", "ineligible_reason", "remaining_count", "expire_time"];

/** Un instante que viene como ISO, epoch en segundos/ms (número o texto numérico); null si no se puede leer. */
function fechaMs(v: unknown): number | null {
  if (esNumero(v)) return aMs(v);
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    if (Number.isFinite(n) && /^[+-]?[\d.]+$/.test(v.trim())) return aMs(n);
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  return null;
}

/** El motivo legible de un `ineligible_reason`, o null si es otro (no se inventa). */
function motivoDe(razon: unknown): GuardadosCupo["motivo"] {
  if (typeof razon !== "string") return null;
  if (razon.endsWith("USAGE_BELOW_THRESHOLD")) return "poco-uso";
  if (razon.endsWith("PLAN_MANAGER_ONLY")) return "solo-titular";
  return null;
}

/** Contenido estable para deduplicar la misma entrada vista en dos lugares. */
function claveDe(v: Record<string, unknown>): string {
  if (typeof v.reset_id === "string" && v.reset_id) return `id:${v.reset_id}`;
  const ordenado = (x: unknown): unknown =>
    Array.isArray(x) ? x.map(ordenado) : esDict(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, ordenado(x[k])])) : x;
  return `json:${JSON.stringify(ordenado(v))}`;
}

/** Los bucket_ids que declara una entrada (lista o texto suelto); null si no declara ninguno válido. */
function bucketsDe(v: Record<string, unknown>): string[] | null {
  const b = v.bucket_ids;
  if (typeof b === "string" && b) return [b];
  if (Array.isArray(b)) {
    const ids = b.filter((x): x is string => typeof x === "string" && !!x);
    return ids.length ? ids : null;
  }
  return null;
}

/** La cantidad que declara una entrada: `remaining_count` si está; si falta, vale 1 (es un reinicio guardado). */
function cantidadDe(v: Record<string, unknown>): number | null {
  const c = v.remaining_count;
  if (c === undefined) return 1;
  const n = typeof c === "string" ? Number(c) : c;
  if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return null;
  return Math.floor(n);
}

function enConf(d: unknown, clave: string): unknown {
  return esDict(d) ? d[clave] : undefined;
}

/**
 * Los reinicios guardados de un grupo, o null si no hay ninguno que contar (ausente = no hay o no se sabe; nunca 0
 * inventado). Busca `banked_resets` primero en `command.data` y en cada grupo, como lista de entradas o como
 * resumen `{total_remaining, claimable_count}`. `idsDeVentana` son los ids de bucket del grupo (lista, conjunto,
 * mapa bucket→ventana o predicado): si viene no vacío, sólo cuentan las entradas de esos buckets. Las vencidas
 * se descartan y ante una forma desconocida se devuelve null sin romper la lectura del cupo.
 */
export function guardadosDe(
  json: unknown,
  idsDeVentana?: Iterable<string> | Record<string, unknown> | ((bucketId: string) => boolean) | string | null,
  ahora: Date | number = Date.now(),
): GuardadosCupo | null {
  const ahoraMs = aMs(ahora);
  const predicado = typeof idsDeVentana === "function" ? (idsDeVentana as (bucketId: string) => boolean) : null;
  const permitidos = new Set<string>();
  if (typeof idsDeVentana === "string") permitidos.add(idsDeVentana);
  else if (idsDeVentana instanceof Map) {
    for (const k of idsDeVentana.keys()) if (typeof k === "string") permitidos.add(k);
  } else if (idsDeVentana && typeof idsDeVentana === "object" && Symbol.iterator in Object(idsDeVentana)) {
    for (const x of idsDeVentana as Iterable<unknown>) if (typeof x === "string") permitidos.add(x);
  } else if (esDict(idsDeVentana)) {
    for (const k of Object.keys(idsDeVentana)) permitidos.add(k);
  }
  const filtra = predicado !== null || permitidos.size > 0;
  const entra = (buckets: string[] | null): boolean => {
    if (!filtra) return true;
    if (!buckets) return false;
    return buckets.some((b) => (predicado ? predicado(b) : permitidos.has(b)));
  };

  let raiz: unknown = json;
  if (typeof raiz === "string") {
    try {
      raiz = JSON.parse(raiz) as unknown;
    } catch {
      return null;
    }
  }

  // Fuentes en orden: `command.data`, sus grupos, y las formas cortas (`data`/suelta) por si cambia el envoltorio.
  const fuentes: unknown[] = [];
  const datos = enConf(enConf(raiz, "command"), "data");
  const dataSuelta = enConf(raiz, "data");
  for (const d of [datos, enConf(raiz, "command"), dataSuelta, raiz]) if (esDict(d) && "banked_resets" in d) fuentes.push(d.banked_resets);
  for (const d of [datos, dataSuelta, raiz, enConf(raiz, "command")]) {
    const grupos = enConf(d, "groups");
    if (Array.isArray(grupos)) for (const g of grupos) if (esDict(g) && "banked_resets" in g) fuentes.push(g.banked_resets);
  }
  if (Array.isArray(raiz)) fuentes.push(raiz);

  const vistas = new Set<string>();
  const entradas: EntradaGuardada[] = [];
  const sumar = (e: EntradaGuardada | null) => {
    if (e) entradas.push(e);
  };

  const desdeEntrada = (v: Record<string, unknown>): EntradaGuardada | null => {
    if (!CAMPOS_ENTRADA.some((c) => c in v)) return null;
    if (!entra(bucketsDe(v))) return null;
    const venceMs = fechaMs(v.expire_time);
    if (venceMs !== null && venceMs <= ahoraMs) return null; // vencido: no cuenta
    const quedan = cantidadDe(v);
    if (quedan === null) return null;
    const motivo = motivoDe(v.ineligible_reason);
    const claimable = typeof v.claimable === "boolean" ? v.claimable : !(typeof v.ineligible_reason === "string" && !!v.ineligible_reason);
    return { quedan, canjeables: claimable ? quedan : 0, venceMs, motivo: claimable ? null : motivo };
  };

  const desdeResumen = (v: Record<string, unknown>): EntradaGuardada | null => {
    if (!("total_remaining" in v) && !("claimable_count" in v)) return null;
    if (!entra(bucketsDe(v))) return null;
    const total = v.total_remaining === undefined ? undefined : typeof v.total_remaining === "string" ? Number(v.total_remaining) : v.total_remaining;
    const recl = v.claimable_count === undefined ? undefined : typeof v.claimable_count === "string" ? Number(v.claimable_count) : v.claimable_count;
    if ((total !== undefined && (typeof total !== "number" || !Number.isFinite(total) || total < 0)) || (recl !== undefined && (typeof recl !== "number" || !Number.isFinite(recl) || recl < 0))) return null;
    const quedan = total === undefined ? (recl ?? 0) : Math.floor(total);
    const motivo = motivoDe(v.ineligible_reason);
    const canjeables = recl === undefined ? (motivo ? 0 : quedan) : Math.max(0, Math.floor(recl));
    const venceMs = fechaMs(v.expire_time);
    if (venceMs !== null && venceMs <= ahoraMs) return null;
    return { quedan, canjeables, venceMs, motivo: canjeables === 0 ? motivo : null };
  };

  const ver = (fuente: unknown, profundidad: number): void => {
    if (profundidad > 3) return;
    if (Array.isArray(fuente)) {
      for (const item of fuente) {
        if (!esDict(item)) continue;
        const k = claveDe(item);
        if (vistas.has(k)) continue;
        const e = desdeEntrada(item) ?? desdeResumen(item);
        if (e) {
          vistas.add(k);
          sumar(e);
        }
      }
      return;
    }
    if (!esDict(fuente)) return; // forma desconocida (texto, número…): no cuenta, no rompe
    if ("banked_resets" in fuente) {
      ver(fuente.banked_resets, profundidad + 1);
      return;
    }
    for (const c of ["resets", "items", "entries"]) {
      if (Array.isArray(fuente[c])) {
        ver(fuente[c], profundidad + 1);
        return;
      }
    }
    const k = claveDe(fuente);
    if (vistas.has(k)) return;
    const e = desdeResumen(fuente) ?? desdeEntrada(fuente);
    if (e) {
      vistas.add(k);
      sumar(e);
    }
  };
  for (const f of fuentes) ver(f, 0);

  let quedan = 0;
  let canjeables = 0;
  let venceMs: number | null = null;
  let motivo: GuardadosCupo["motivo"] = null;
  for (const e of entradas) {
    if (e.quedan <= 0) continue;
    quedan += e.quedan;
    canjeables += e.canjeables;
    if (e.venceMs !== null && (venceMs === null || e.venceMs < venceMs)) venceMs = e.venceMs;
    if (motivo === null && e.motivo !== null) motivo = e.motivo;
  }
  if (quedan <= 0) return null;
  return { quedan, canjeables, vence: venceMs === null ? null : isoDeMs(venceMs), motivo };
}
