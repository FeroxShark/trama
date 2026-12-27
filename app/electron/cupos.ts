// Los cupos de cada suscripción conectada (Claude, Google AI Pro, y las que vengan): los dice
// `reparto --cupos --json` (contrato `version: 1`, `suscripciones[]` con `ventanas[]` o `grupos[]`),
// el único lector. Genérico: una suscripción nueva aparece sola en la cabecera, sin tocar esto.
// Lo que no se sabe es `null` ("sin dato"), nunca un número inventado.
import { homedir } from "node:os";
import { comandoPropio, entornoPa, lanzarCmd } from "./binario.js";
import type { VentanaModelo } from "./uso.js";


/** El proveedor vació el uso antes de hora (`reinicios-cupo.ts`): se usa hasta `vence` (epoch s). */
export interface RegaloCupo {
  ventana: string;
  vence: number;
}

/** Reinicios guardados de Antigravity: los canjea la persona allá, Trama nunca. */
export interface GuardadosCupo {
  quedan: number;
  canjeables: number;
  motivo: "poco-uso" | "solo-titular" | null;
}

/** Los dos campos de un grupo o una suscripción que `reparto` manda sólo si existen. */
export interface Reinicios {
  regalo?: RegaloCupo;
  guardados?: GuardadosCupo;
}

/** Una ventana de cupo: `pct` 0..100 (`null`: sin dato) y cuándo vuelve (epoch s, `null`: no se sabe). */
export interface VentanaCupo {
  id: string;
  pct: number | null;
  vuelve: number | null;
  /** No rige ahora (Google: con la semana agotada el límite de 5 h no aplica): no es un 0 %. */
  deshabilitada?: boolean;
  /** Los pedidos contados en la ventana y el tope (OpenCode: los cuenta Trama, electron/opencode-pedidos.ts); sin tope, `pct` es `null`. */
  pedidos?: number;
  tope?: number;
}

export interface GrupoCupo extends Reinicios {
  id: string;
  nombre: string;
  ventanas: VentanaCupo[];
  /** Fecha ISO corta (YYYY-MM-DD) hasta la que vale el grupo. */
  hasta?: string;
  /** `reparto` lo marcó sin cupo (un 429) hasta ahí (epoch s): una marca, no un 100 % medido. */
  agotado?: number;
}

/** Una suscripción con ventanas propias (`ventanas`) o repartidas en grupos (`grupos`). `ts`: cuándo se leyó (epoch s). */
export interface SuscripcionCupo extends Reinicios {
  id: string;
  nombre: string;
  /** El proveedor (`claude`, `google`, `chatgpt`) y la cuenta (su id) cuando `reparto` los dice; la cuenta de siempre tiene el id del proveedor. */
  proveedor?: string;
  cuenta?: string;
  /** El plan de la cuenta, si el proveedor lo dice (ChatGPT: «free», «plus»…). */
  plan?: string;
  ts: number;
  ventanas?: VentanaCupo[];
  grupos?: GrupoCupo[];
  /** Límites semanales propios de cada modelo (Fable…) de una cuenta agregada de Claude (`modelos` de `reparto --cupos`). */
  por_modelo?: VentanaModelo[];
  agotado?: number;
}

export interface CuposLeidos {
  /** Epoch ms de la lectura. */
  ts: number;
  /** Las dos ventanas de Claude, si el reparto las sabe (una fuente más para la barra de Claude; epoch ms). */
  claude?: Reinicios & {
    /** `null`: esa ventana no se sabe (con la otra conocida); nunca se inventa un 0 %. */
    cincoH: number | null;
    sieteD: number | null;
    reseteaCincoH?: number;
    reseteaSieteD?: number;
    porModelo?: VentanaModelo[];
  };
  /** Cómo se llama la cuenta de siempre de Claude (se puede renombrar); la barra lo usa cuando hay más de una cuenta de Claude. */
  claudeNombre?: string;
  /** Las demás suscripciones (y las cuentas agregadas de Claude), en el orden del reparto. */
  suscripciones: SuscripcionCupo[];
}

const pctDe = (n: unknown): number | null => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n * 100))) : null);

function isoMs(s: unknown): number | null {
  if (typeof s !== "string" || !s.trim()) return null;
  const ms = Date.parse(s.trim());
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

const texto = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

const cantidad = (n: unknown): number => (typeof n === "number" && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);

/** `regalo` y `guardados` tal como vienen; lo que falta o no se entiende no se inventa. */
function reiniciosDe(o: Record<string, unknown>): Reinicios {
  const r = (o.regalo ?? {}) as Record<string, unknown>;
  const g = (o.guardados ?? {}) as Record<string, unknown>;
  const vence = isoMs(r.vence);
  const quedan = cantidad(g.quedan);
  return {
    ...(vence !== null ? { regalo: { ventana: texto(r.ventana), vence: Math.round(vence / 1000) } } : {}),
    ...(quedan ? { guardados: { quedan, canjeables: cantidad(g.canjeables), motivo: g.motivo === "poco-uso" || g.motivo === "solo-titular" ? g.motivo : null } } : {}),
  };
}

function ventanasDe(raw: unknown): VentanaCupo[] {
  if (!Array.isArray(raw)) return [];
  const res: VentanaCupo[] = [];
  for (const v of raw) {
    if (!v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const id = texto(o.id);
    if (!id) continue;
    const vuelve = isoMs(o.vuelve);
    // `deshabilitada` (o `disabled`, como lo dice /quota de agy): la ventana no rige ahora.
    const off = o.deshabilitada === true || o.disabled === true || o.aplica === false;
    res.push({ id, pct: pctDe(o.usado), vuelve: vuelve === null ? null : Math.round(vuelve / 1000), ...(off ? { deshabilitada: true } : {}) });
  }
  return res;
}

/**
 * Hoy `reparto` no distingue la 5 h «que no aplica» (agy: `disabled`, con la semana agotada): la manda como usado 0 sin hora de
 * vuelta. Si en el mismo grupo la semana está al 100 %, ese 0 no es un 0: se marca deshabilitada para que la vista no mienta.
 */
function inferirDeshabilitadas(vs: VentanaCupo[]): VentanaCupo[] {
  const semanaLlena = vs.some((v) => v.id === "7d" && v.pct !== null && v.pct >= 100 && !v.deshabilitada);
  if (!semanaLlena) return vs;
  return vs.map((v) => (v.id === "5h" && v.pct === 0 && v.vuelve === null ? { ...v, deshabilitada: true } : v));
}

/** `agotado` de `reparto` (ISO) a epoch s; sin marca o ya vencida, `undefined`. */
function agotadoDe(raw: unknown, ahoraMs: number): number | undefined {
  const ms = isoMs(raw);
  return ms !== null && ms > ahoraMs ? Math.round(ms / 1000) : undefined;
}

/** Un grupo con `hasta` vencido ya no cuenta (el día de `hasta` todavía vale hasta la medianoche LOCAL, como `hastaFin` de reparto). */
const vencido = (hasta: string | undefined, ahoraMs: number): boolean => {
  const f = hasta ? /^(\d{4})-(\d{2})-(\d{2})/.exec(hasta) : null;
  return !!f && ahoraMs >= new Date(Number(f[1]), Number(f[2]) - 1, Number(f[3]) + 1).getTime();
};

function gruposDe(raw: unknown, ahoraMs: number): GrupoCupo[] {
  if (!Array.isArray(raw)) return [];
  const res: GrupoCupo[] = [];
  for (const g of raw) {
    if (!g || typeof g !== "object") continue;
    const o = g as Record<string, unknown>;
    const id = texto(o.id);
    const ventanas = inferirDeshabilitadas(ventanasDe(o.ventanas));
    const hasta = texto(o.hasta) || undefined;
    const agotado = agotadoDe(o.agotado, ahoraMs);
    if (!id || ventanas.length === 0 || vencido(hasta, ahoraMs)) continue;
    res.push({ id, nombre: texto(o.nombre) || id, ventanas, ...(hasta ? { hasta } : {}), ...(agotado ? { agotado } : {}), ...reiniciosDe(o) });
  }
  return res;
}

/** Los límites semanales propios de cada modelo que `reparto --cupos` trae en `modelos[]` (Fable…), sólo los vigentes. */
function modelosDe(raw: unknown, ahoraMs: number): VentanaModelo[] {
  if (!Array.isArray(raw)) return [];
  const res: VentanaModelo[] = [];
  for (const m of raw) {
    if (!m || typeof m !== "object") continue;
    const o = m as Record<string, unknown>;
    const modelo = texto(o.nombre) || texto(o.id);
    if (!modelo) continue;
    const vs = ventanasDe(o.ventanas);
    const w = vs.find((v) => v.id === "7d" && v.pct !== null && !v.deshabilitada) ?? vs.find((v) => v.pct !== null && !v.deshabilitada);
    if (!w || w.pct === null) continue;
    if (w.vuelve !== null && w.vuelve * 1000 <= ahoraMs) continue;
    res.push({ modelo, pct: w.pct, resets_at: w.vuelve });
  }
  return res;
}

/** Parsea la salida de `reparto --cupos --json`. `null`: no es el contrato (otra versión, JSON roto) o no trae nada. */
export function parsearCuposReparto(salida: string, ahoraMs = Date.now()): CuposLeidos | null {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(salida) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || raw.version !== 1 || !Array.isArray(raw.suscripciones)) return null;
  const ts = isoMs(raw.leido) ?? ahoraMs;
  const tsS = Math.round(ts / 1000);

  let claude: CuposLeidos["claude"];
  let claudeNombre = "";
  const suscripciones: SuscripcionCupo[] = [];
  for (const s of raw.suscripciones) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    const id = texto(o.id);
    if (!id) continue;
    const ventanas = ventanasDe(o.ventanas);
    const porModelo = modelosDe(o.modelos, ahoraMs);
    if (id === "claude") {
      claudeNombre = texto(o.nombre);
      const c5 = ventanas.find((v) => v.id === "5h");
      const c7 = ventanas.find((v) => v.id === "7d");
      const reinicios = reiniciosDe(o);
      if (c5?.pct != null || c7?.pct != null || porModelo.length > 0 || reinicios.regalo || reinicios.guardados) {
        claude = {
          cincoH: c5?.pct ?? null,
          sieteD: c7?.pct ?? null,
          ...(c5?.pct != null && c5.vuelve !== null ? { reseteaCincoH: c5.vuelve * 1000 } : {}),
          ...(c7?.pct != null && c7.vuelve !== null ? { reseteaSieteD: c7.vuelve * 1000 } : {}),
          ...(porModelo.length ? { porModelo } : {}),
          ...reinicios,
        };
      }
      continue;
    }
    const grupos = gruposDe(o.grupos, ahoraMs);
    if (ventanas.length === 0 && grupos.length === 0 && porModelo.length === 0) continue;
    const proveedor = texto(o.proveedor);
    const cuenta = texto(o.cuenta);
    const plan = texto(o.plan);
    const agotado = agotadoDe(o.agotado, ahoraMs);
    suscripciones.push({
      id,
      nombre: texto(o.nombre) || id,
      ...(proveedor ? { proveedor } : {}),
      ...(cuenta ? { cuenta } : {}),
      ...(plan ? { plan } : {}),
      ts: tsS,
      ...(ventanas.length ? { ventanas } : {}),
      ...(grupos.length ? { grupos } : {}),
      ...(porModelo.length ? { por_modelo: porModelo } : {}),
      ...(agotado ? { agotado } : {}),
      ...reiniciosDe(o),
    });
  }
  if (!claude && suscripciones.length === 0) return null;
  return { ts, ...(claude ? { claude } : {}), ...(claudeNombre ? { claudeNombre } : {}), suscripciones };
}

/** Las ventanas de Claude que sabe el reparto, como una lectura más para `usoDe` (cada ventana por separado; la que no se sabe, `null`). */
export function lecturaClaudeDeCupos(claude: CuposLeidos["claude"], tsS: number) {
  if (!claude || (claude.cincoH === null && claude.sieteD === null && !claude.porModelo?.length)) return null;
  const ventana = (pct: number | null, resetea: number | undefined) =>
    pct === null ? null : { pct, resets_at: resetea ? Math.round(resetea / 1000) : null, ts: tsS };
  return {
    five_hour: ventana(claude.cincoH, claude.reseteaCincoH),
    seven_day: ventana(claude.sieteD, claude.reseteaSieteD),
    ...(claude.porModelo?.length ? { por_modelo: claude.porModelo.map((m) => ({ ...m, ts: tsS })) } : {}),
  };
}

const TTL_CUPOS_MS = 60_000;
let cacheCupos: CuposLeidos | null = null;
let ultimoIntentoMs = 0;
let primeraTermino = false;
let enVuelo: Promise<CuposLeidos | null> | null = null;

/** Verdadero mientras sigue en curso la primera lectura de cupos (`reparto`). */
export function cuposLeyendo(): boolean {
  return !modoAisladoSinCupos() && !primeraTermino && enVuelo !== null;
}
const oyentes = new Set<() => void>();

export function alCambiarCupos(fn: () => void): () => void {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

function notificarCupos(): void {
  for (const fn of oyentes) fn();
}

function modoAisladoSinCupos(): boolean {
  if (process.env.HILOS_REPARTO) return false;
  return process.env.HILOS_PRUEBA === "1" || process.env.HILOS_CAPTURA === "1" || process.env.HILOS_BENCH === "1";
}

/**
 * Vida de la caché de `agy -p /quota` para la lectura de FONDO (el minuto de la cabecera): 10 min. Cada `agy -p` levanta un language
 * server y escribe un log nuevo; con la vida de siempre de `reparto` (120 s, y 30 s si algún grupo está bajo la mitad) eran uno cada
 * 3 min (20 por hora, 1884 logs en una semana en una PC real) sólo para repintar un número. Lo que decide de verdad (`pa` al elegir
 * modelo) y lo que pide la persona (abrir cupos, iniciar sesión) sigue leyendo con la vida corta.
 */
export const CACHE_QUOTA_FONDO_S = 600;

/** El entorno de `reparto --cupos`; en la lectura de fondo, con la caché larga de /quota (salvo que la persona ya haya fijado la suya). */
export function entornoCupos(env: NodeJS.ProcessEnv, fondo: boolean): NodeJS.ProcessEnv {
  return fondo && !env.REPARTO_CACHE_S ? { ...env, REPARTO_CACHE_S: String(CACHE_QUOTA_FONDO_S) } : env;
}

async function consultarCupos(fondo = false): Promise<CuposLeidos | null> {
  if (modoAisladoSinCupos()) return null;
  try {
    const env = entornoCupos(entornoPa(process.env, homedir()) as NodeJS.ProcessEnv, fondo);
    const cmd = comandoPropio("reparto", process.env, homedir());
    const stdout = await new Promise<string>((ok, mal) => lanzarCmd(cmd, ["--cupos", "--json"], { env, timeout: 20_000, maxBuffer: 512 * 1024 }, (e, o) => (e ? mal(e) : ok(o))));
    return parsearCuposReparto(stdout, Date.now());
  } catch {
    return null; // sin `reparto`: la cabecera queda con lo de Claude
  }
}

/** Las suscripciones sin la hora de la lectura: lo que decide si hay algo nuevo que avisar. */
const huella = (c: CuposLeidos | null): string => JSON.stringify(c ? { claude: c.claude, n: c.claudeNombre, s: c.suscripciones.map((x) => ({ ...x, ts: 0 })) } : null);

/**
 * Relee `reparto` si venció el TTL (o `forzar`); avisa a los oyentes si algo cambió. Lo que falla deja la última lectura.
 * `fondo`: la lectura periódica, que no necesita el /quota de agy al día (ver CACHE_QUOTA_FONDO_S).
 */
export function refrescarCupos(forzar = false, fondo = false): Promise<CuposLeidos | null> {
  if (modoAisladoSinCupos()) return Promise.resolve(null);
  const ahora = Date.now();
  if (!forzar && ultimoIntentoMs > 0 && ahora - ultimoIntentoMs < TTL_CUPOS_MS) return Promise.resolve(cacheCupos);
  if (enVuelo) return enVuelo;
  ultimoIntentoMs = ahora;
  enVuelo = consultarCupos(fondo)
    .then((res) => {
      enVuelo = null;
      const eraPrimera = !primeraTermino;
      primeraTermino = true;
      if (res) {
        const cambio = huella(cacheCupos) !== huella(res);
        cacheCupos = res;
        if (cambio || eraPrimera) notificarCupos();
      } else if (eraPrimera) {
        notificarCupos();
      }
      return cacheCupos;
    })
    .catch(() => {
      enVuelo = null;
      const eraPrimera = !primeraTermino;
      primeraTermino = true;
      if (eraPrimera) notificarCupos();
      return cacheCupos;
    });
  return enVuelo;
}

/**
 * La lectura del minuto de la cabecera: pide el uso de las cuentas agregadas y, a la vez, relee `reparto`; si el pedido trajo datos
 * nuevos, relee otra vez para mostrarlos. TODAS las lecturas son de fondo (CACHE_QUOTA_FONDO_S): la de después del pedido, con la vida
 * corta del /quota de agy, levantaba un `agy -p` más (language server y un log nuevo) cada 5 min sólo para repintar el mismo número.
 */
export function sondeoDeFondo(pedirUso: () => Promise<boolean>, refrescar: typeof refrescarCupos = refrescarCupos): void {
  // En serie, no en paralelo: `reparto --cupos` (agy, opencode) y los `claude` de cada cuenta juntos eran decenas de procesos a la vez
  // al arrancar (en Windows, node.exe de ~50 MB cada uno). Primero la lectura (la cabecera no espera), después el pedido, y otra
  // lectura sólo si el pedido trajo datos nuevos.
  void refrescar(true, true)
    .then(() => pedirUso())
    .then((nuevo) => (nuevo ? refrescar(true, true) : undefined))
    .then(() => undefined, () => undefined);
}

/** La última lectura en caché; dispara un refresco de fondo si venció el TTL. */
export function cuposActuales(): CuposLeidos | null {
  if (modoAisladoSinCupos()) return null;
  if (ultimoIntentoMs === 0 || Date.now() - ultimoIntentoMs >= TTL_CUPOS_MS) void refrescarCupos(false);
  return cacheCupos;
}
