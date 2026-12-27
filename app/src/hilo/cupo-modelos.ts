// Qué cupo tiene cada modelo y cada proveedor del selector de modelo, sin React. Sale del mismo `Uso` que la tarjeta de cupos de la
// barra y usa sus mismas funciones (src/barra/cuposVista.ts): un modelo se mira en la ventana o el grupo que le cobra (`ubicacionDe`),
// y un proveedor en su suscripción. Lo prueba tests/cupo-modelos.test.ts.
import type { SuscripcionCupo, Uso, VentanaCupo } from "../datos/contrato.ts";
import { entradaRigeAModelo, familiaDeLimite, grupoGoogleDeModelo, suscripcionDeModelo } from "../../electron/cierre-cupo.ts";
import { resumenGrupo, resumenSusc, resumenVentanas, type ResumenCupo } from "../barra/cuposVista.ts";

/** Desde cuánto uso el modelo (o el proveedor) se dice «poco cupo»: queda menos de este % libre. */
export const POCO_LIBRE = 15;

/**
 * Lo que el selector dibuja de un modelo o de un proveedor. `sin`: no se puede usar ahora (cupo lleno, o marcado sin cupo por un 429);
 * `vuelve`: cuándo vuelve (epoch s, `null`: no se sabe); `poco`: queda menos de `POCO_LIBRE` % libre y no está sin cupo;
 * `libre`: el % libre de lo más usado que rige (`null`: sin dato).
 */
export type EstadoCupo = { sin: boolean; vuelve: number | null; poco: boolean; libre: number | null };

/** Dónde cobra su cupo un modelo: la suscripción (`claude` es la de Claude, con sus ventanas de 5 h y semana) y, si la tiene, el grupo. */
export type Ubicacion = { suscripcion: string; grupo?: string };

/** El lugar del `Uso` que cobra un modelo del selector; `null`: no tiene cupo medido (locales, DeepSeek Harness, los de pago de OpenCode). */
export function ubicacionDe(modelo: string): Ubicacion | null {
  const proveedor = suscripcionDeModelo(modelo);
  if (proveedor === "claude" || proveedor === "chatgpt") return { suscripcion: proveedor };
  const grupo = grupoGoogleDeModelo(modelo);
  if (grupo) return { suscripcion: "google", grupo };
  if (/^opencode:opencode\/(?:.+-free|big-pickle)$/.test(modelo)) return { suscripcion: "opencode", grupo: "opencode-free" };
  // Los de Go tienen cupo por modelo: su grupo es su propio id, en minúsculas (como `goAgotadosHasta`).
  if (/^opencode:opencode-go\//.test(modelo)) return { suscripcion: "opencode", grupo: modelo.toLowerCase() };
  return null;
}

/** Las dos ventanas de Claude (5 h y semana) en la forma de las de una suscripción; `null` si el `Uso` es un error. */
function ventanasClaude(uso: Uso, modelo?: string): VentanaCupo[] | null {
  if (!("five_hour" in uso)) return null;
  const de = (id: string, w: { pct: number; resets_at: number | null } | null): VentanaCupo[] => (w ? [{ id, pct: w.pct, vuelve: w.resets_at }] : []);
  const propias = modelo ? (uso.por_modelo ?? []).filter((v) => entradaRigeAModelo({ proveedor: "claude", grupo: familiaDeLimite(v.modelo) }, modelo)) : [];
  return [...de("5h", uso.five_hour), ...de("7d", uso.seven_day), ...propias.flatMap((v) => de("7d", v))];
}

/** La fila del `Uso` de una suscripción que no es la Claude de siempre. */
function suscripcionDe(uso: Uso, lugar: Ubicacion, cuenta: string): SuscripcionCupo | undefined {
  const suscripciones = "suscripciones" in uso ? uso.suscripciones : undefined;
  return suscripciones?.find((s) => {
    if (lugar.suscripcion === "claude") return (s.proveedor === "claude" || s.id === cuenta) && (s.cuenta ?? s.id) === cuenta;
    if (lugar.suscripcion === "chatgpt") return s.proveedor === "chatgpt" || s.id === "openai" || s.id === "chatgpt";
    return s.id === lugar.suscripcion;
  });
}

/** Las ventanas que rigen de lo que cobra un lugar (las que ya se reiniciaron no cuentan) y su marca de agotado; `null`: el `Uso` no trae ese lugar. */
function medidasDe(uso: Uso | null | undefined, lugar: Ubicacion, ahoraS: number, modelo?: string, cuenta = "claude"): { ventanas: VentanaCupo[]; agotado?: number } | null {
  if (!uso) return null;
  const vigentes = (vs: readonly VentanaCupo[]) => vs.filter((v) => v.vuelve === null || v.vuelve > ahoraS);
  if (lugar.suscripcion === "claude" && cuenta === "claude") {
    const ventanas = ventanasClaude(uso, modelo);
    return ventanas ? { ventanas: vigentes(ventanas) } : null;
  }
  const susc = suscripcionDe(uso, lugar, cuenta);
  if (!susc) return null;
  // `reparto` manda las ventanas de ChatGPT adentro de su único grupo (`codex`), no en la suscripción.
  const de = lugar.grupo ? susc.grupos?.find((g) => g.id === lugar.grupo) : susc.ventanas?.length ? susc : (susc.grupos?.[0] ?? susc);
  return de ? { ventanas: vigentes(de.ventanas ?? []), agotado: de.agotado } : null;
}

/** El resumen de lo que cobra un lugar, con las mismas funciones que la tarjeta; `null`: el `Uso` no trae ese lugar. */
function resumenDe(uso: Uso | null | undefined, lugar: Ubicacion, ahoraS: number, modelo?: string, cuenta?: string): ResumenCupo | null {
  const m = medidasDe(uso, lugar, ahoraS, modelo, cuenta);
  return m ? resumenVentanas(m.ventanas, m.agotado, ahoraS) : null;
}

/** Lo que el selector muestra de un resumen. `null` si no hay dato que mostrar (sin ventanas medidas, o sólo pedidos contados). */
function estadoDe(r: ResumenCupo): EstadoCupo | null {
  if (r.estado === "sin") return null;
  const sin = r.estado === "lleno" || r.estado === "marcado";
  const libre = r.pct === null ? null : 100 - r.pct;
  return { sin, vuelve: r.vuelve, poco: !sin && libre !== null && libre < POCO_LIBRE, libre };
}

/** El cupo de un modelo del selector, o `null` si el dato no dice nada de él. */
export function estadoCupoModelo(modelo: string, uso: Uso | null | undefined, ahoraS = Date.now() / 1000, cuenta?: string): EstadoCupo | null {
  const lugar = ubicacionDe(modelo);
  const r = lugar ? resumenDe(uso, lugar, ahoraS, modelo, cuenta) : null;
  return r ? estadoDe(r) : null;
}

/** Cuándo deja de tener poco cupo un modelo (epoch s): cuando se renueva la última de sus ventanas con menos de `POCO_LIBRE` % libre. `null`: no se sabe. */
export function renuevaModelo(modelo: string, uso: Uso | null | undefined, ahoraS = Date.now() / 1000, cuenta?: string): number | null {
  const lugar = ubicacionDe(modelo);
  const m = lugar ? medidasDe(uso, lugar, ahoraS, modelo, cuenta) : null;
  const justas = (m?.ventanas ?? []).filter((v) => !v.deshabilitada && v.pct !== null && 100 - v.pct < POCO_LIBRE).map((v) => v.vuelve);
  return justas.length && !justas.includes(null) ? Math.max(...(justas as number[])) : null;
}

/** ¿La cuenta que paga este modelo es gratis? Hoy sólo ChatGPT dice su plan (`planType` de Codex, electron/cli/cupo-codex.ts); sin el dato, no se sabe y es `false`. */
export function sinPlanModelo(modelo: string, uso: Uso | null | undefined): boolean {
  const lugar = ubicacionDe(modelo);
  return !!uso && lugar?.suscripcion === "chatgpt" && suscripcionDe(uso, lugar, "chatgpt")?.plan === "free";
}

/** El cupo de cada modelo de `ids` que el dato dice algo de ellos (los que no están en el mapa no tienen nada que marcar). `cuenta`: la de Claude que paga. */
export function estadosCupoModelos(ids: readonly string[], uso: Uso | null | undefined, ahoraS = Date.now() / 1000, cuenta?: string): Map<string, EstadoCupo> {
  const out = new Map<string, EstadoCupo>();
  for (const id of ids) {
    const e = estadoCupoModelo(id, uso, ahoraS, cuenta);
    if (e) out.set(id, e);
  }
  return out;
}

/**
 * El cupo de cada proveedor del selector (su columna, la `empresa`) que tiene su suscripción entera: Anthropic (las ventanas de Claude)
 * y Google (sus grupos). Sin entrada: OpenCode mezcla gratis y de pago, DeepSeek Harness y lo local no se miden por proveedor.
 * `sin` sólo cuando TODOS los grupos de Google están sin cupo; si sólo algunos, el proveedor no se marca (cada modelo lleva lo suyo).
 */
export function estadosCupoProveedores(uso: Uso | null | undefined, ahoraS = Date.now() / 1000): Map<string, EstadoCupo> {
  const out = new Map<string, EstadoCupo>();
  const anthropic = resumenDe(uso, { suscripcion: "claude" }, ahoraS);
  const e = anthropic ? estadoDe(anthropic) : null;
  if (e) out.set("anthropic", e);
  const suscripciones = uso && "suscripciones" in uso ? uso.suscripciones : undefined;
  const google = suscripciones?.find((s) => s.id === "google");
  if (!google) return out;
  const r = resumenSusc(google, ahoraS);
  if (r.nivel === "sin") return out;
  if (r.nivel === "lleno") return out.set("google", { sin: true, vuelve: r.vuelve, poco: false, libre: 0 });
  // Algún grupo sigue andando: el proveedor dice poco cupo si el que queda andando está por debajo del tope.
  const vivos = (google.grupos ?? []).map((g) => estadoDe(resumenGrupo(g, ahoraS))).filter((x): x is EstadoCupo => x !== null && !x.sin);
  if (!vivos.length) return out;
  const libres = vivos.map((x) => x.libre).filter((x): x is number => x !== null);
  const libre = libres.length ? Math.min(...libres) : null;
  return out.set("google", { sin: false, vuelve: null, poco: vivos.some((x) => x.poco), libre });
}
