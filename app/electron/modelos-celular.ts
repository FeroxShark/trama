// Lo único de `modelos.json` que se puede cambiar desde el celular (`modelos:cambiar`): el consejero (`advisor`), el contexto antes de
// compactar y «No usar modelos que entrenan». `modelos:guardar` manda la config entera (a dónde van los prompts, las direcciones de Ollama) y sigue siendo sólo de la PC.
// Acá está la lista cerrada de campos y de valores, que el motor revisa (`cambiarModelos`, modelos-config.ts) y la vista también usa para
// ofrecer lo mismo. Cada cambio viaja con lo que se veía antes: si en el archivo ya hay otra cosa, no se pisa.
// Puro, sin imports de Node: lo prueba tests/modelos-celular.test.ts.
import { parValido } from "./advisor.ts";
import { esPresetContextoOrq } from "./autocompact-tope.ts";
import { AUTOCOMPACT_FAMILIAS, AUTOCOMPACT_HAIKU, leerConfig, type AutocompactConfig, type ConfigModelos } from "./modelos-tipos.ts";

export const CAMPOS_CELULAR = ["advisor", "advisor_orquestador", "autocompact", "autocompact_lider", "autocompact_orquestador", "preset_contexto", "evitar_modelos_que_entrenan"] as const;
export type CampoCelular = (typeof CAMPOS_CELULAR)[number];
export type CambioCelular = { campo: CampoCelular; antes: unknown; valor: unknown };

/** Los topes que se ofrecen desde el celular, en tokens (además de nativo, `null`): los atajos de Ajustes y el de fábrica de Haiku. */
export const TOPES_CELULAR: readonly number[] = [100_000, 200_000, AUTOCOMPACT_HAIKU, 500_000];

const esObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const esCampo = (x: unknown): x is CampoCelular => (CAMPOS_CELULAR as readonly unknown[]).includes(x);
const esFamilia = (k: string) => (AUTOCOMPACT_FAMILIAS as readonly string[]).includes(k);

/** Lo que vale hoy un campo en la config leída; `null` si no está (el preset sin elegir es «equilibrado»). */
export function valorDe(c: ConfigModelos, campo: CampoCelular): unknown {
  if (campo === "preset_contexto") return c.orquestacion?.preset_contexto ?? "equilibrado";
  return c[campo] ?? null;
}

/** El mismo valor da el mismo texto, sin importar el orden de las claves. */
const huella = (x: unknown): string =>
  JSON.stringify(x ?? null, (_k, v: unknown) => (esObj(v) ? Object.fromEntries(Object.entries(v).sort(([a], [z]) => (a < z ? -1 : 1))) : v));
export const mismoValor = (a: unknown, b: unknown): boolean => huella(a) === huella(b);

/** Lo que cambió entre lo leído y lo que se quiere guardar, sólo en los campos abiertos. */
export const cambiosCelular = (antes: ConfigModelos, ahora: ConfigModelos): CambioCelular[] =>
  CAMPOS_CELULAR.map((campo) => ({ campo, antes: valorDe(antes, campo), valor: valorDe(ahora, campo) })).filter((x) => !mismoValor(x.antes, x.valor));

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

/** ¿Vale ese valor para ese campo, con lo que el archivo dice ahora? */
export function valorValido(campo: CampoCelular, v: unknown, hoy: ConfigModelos): boolean {
  if (campo === "preset_contexto") return esPresetContextoOrq(v);
  if (campo === "evitar_modelos_que_entrenan") return typeof v === "boolean";
  if (campo === "advisor" || campo === "advisor_orquestador") return v === null || (esObj(v) && Object.entries(v).every(([k, a]) => parValido(k, a)));
  const workers = hoy.autocompact ?? VACIO;
  if (campo === "autocompact") return topeValido(v ?? VACIO, [workers]);
  // Los líderes y el orquestador: `null` es «igual que los workers»; al separarlos arrancan de una copia de lo de los workers.
  const propio = hoy[campo];
  return v === null || topeValido(v, propio ? [propio, workers] : [workers]);
}

/** El archivo con ese campo cambiado y todo lo demás tal cual (también lo que Trama no conoce). */
export function ponerCampo(obj: Record<string, unknown>, campo: CampoCelular, valor: unknown): Record<string, unknown> {
  const o = { ...obj };
  if (campo === "preset_contexto") {
    const orq: Record<string, unknown> = esObj(o.orquestacion) ? { ...o.orquestacion } : {};
    if (valor === "equilibrado") delete orq.preset_contexto;
    else orq.preset_contexto = valor;
    if (Object.keys(orq).length) o.orquestacion = orq;
    else delete o.orquestacion;
    return o;
  }
  const propio = campo === "autocompact_lider" || campo === "autocompact_orquestador";
  // Vacío no se escribe, salvo el de los líderes y el del orquestador: presentes aunque vacíos quieren decir «el suyo».
  const vacio = valor === null || (!propio && mismoValor(valorDe(leerConfig({ [campo]: valor }), campo), null));
  if (vacio) delete o[campo];
  else o[campo] = valor;
  return o;
}
