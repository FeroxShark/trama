// El logo que se teje mientras Trama se actualiza: los cuatro hilos de la marca son los cuatro pasos de verdad (bajando, compilando,
// motor, ventana). Puro, sin React: qué muestra cada hilo y qué se cuenta en la cabecera. Nada de porcentajes inventados: en Linux
// un hilo se teje cuando su paso terminó; en Windows, con el porcentaje real de la bajada. Lo prueba tests/tejido.test.ts.
import type { EstadoActTrama, PasoInstalacion } from "../datos/fuente.ts";
import type { EstadoActualizacion } from "../carcasa.ts";
import { PASOS } from "../ui/avance-logica.ts";
import { historiaValida, sumarCorrida, type Tiempos } from "../../electron/actualizacion-tiempos.ts";

/** `corre`: late. `roto`: el paso que falló (rayado, además de la palabra y el ícono). */
export type Hilo = "hecho" | "corre" | "falta" | "roto";

const armar = (hechos: number, actual: Hilo = "falta"): Hilo[] => PASOS.map((_, i) => (i < hechos ? "hecho" : i === hechos ? actual : "falta"));

/** Los cuatro hilos, o `null`: nada que tejer (el logo de siempre). `ultimo`: el último paso que se vio andando, para el error. */
export function hilosDe(act: EstadoActTrama, ultimo?: PasoInstalacion): Hilo[] | null {
  if (act.fase === "instalando") return armar(act.paso ? PASOS.indexOf(act.paso) : 0, "corre");
  if (act.fase === "esperando") {
    if (act.preparacion === "preparando" && !act.espera?.length) return armar(0, "corre");
    // Preparada: bajar y compilar ya pasaron.
    return armar(act.preparacion === "lista" ? 2 : 0);
  }
  if (act.fase === "error") return armar(ultimo ? PASOS.indexOf(ultimo) : 0, "roto");
  return null;
}

/** Los hilos en Windows, con lo que informa su actualizador. */
export function hilosWindows(e: EstadoActualizacion | null): Hilo[] | null {
  if (e?.fase === "descargando") {
    const n = Math.min(PASOS.length - 1, Math.floor((porciento(e) / 100) * PASOS.length));
    return armar(n, "corre");
  }
  if (e?.fase === "instalando") return armar(PASOS.length - 1, "corre");
  return null;
}

const porciento = (e: EstadoActualizacion) => Math.min(100, Math.max(0, Math.round(e.progreso ?? 0)));

/**
 * Por qué falló, en una frase llana (la clave del texto). Lo que llega es la última línea de git, del instalador o un mensaje de Trama
 * (su clave `main.*` o ya traducido); lo crudo queda en el tooltip y en el registro. El orden importa: el disco lleno rompe lo demás.
 */
const MOTIVOS: [RegExp, string][] = [
  [/no space left|ENOSPC|disk quota|EDQUOT/i, "tj.motivoDisco"],
  [/sigue andando|otra instalación de Trama|index\.lock|tramaYaEnCurso|ya hay una actualización|update already/i, "tj.motivoOtro"],
  [/could not resolve|unable to access 'https?:|failed to connect|couldn't connect|could not read from remote|network is unreachable|connection (timed out|refused|reset)|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ETIMEDOUT|ECONNRESET/i, "tj.motivoRed"],
  [/compilación falló|no quedó entera|no puedo compilar|error TS\d+/i, "tj.motivoCompilar"],
  [/tramaInterrumpida|se interrumpió antes de terminar|interrupted before/i, "tj.motivoCortada"],
  [/tramaSucio|cambios sin commitear|uncommitted changes/i, "tj.motivoSucio"],
];
export const motivoError = (texto: string): string => MOTIVOS.find(([re]) => re.test(texto))?.[1] ?? "tj.motivoOtraCosa";

/** El paso en que va una instalación, 1 a 4. */
export const numeroDePaso = (paso: PasoInstalacion | undefined): number => Math.max(0, PASOS.indexOf(paso ?? PASOS[0])) + 1;

/**
 * Cuánto de cada tramo de la barra va lleno (0 a 1). El que corre se llena sólo si hay una medida (`parte`); si no, `null` y late.
 */
export const tramosDe = (hilos: readonly Hilo[], parte: number | null = null): { estado: Hilo; lleno: number | null }[] =>
  hilos.map((estado) => ({ estado, lleno: estado === "hecho" ? 1 : estado === "corre" ? (parte === null ? null : Math.min(0.92, Math.max(0.04, parte))) : 0 }));

/** «Falta cerca de N min» (o menos de uno). */
export const textoFalta = (ms: number): { clave: string; vars?: { n: number } } => (ms < 60_000 ? { clave: "tj.faltaPoco" } : { clave: "tj.falta", vars: { n: Math.round(ms / 60_000) } });

/** Lo que se recuerda en Windows entre arranques: cuánto tardaron la bajada y la instalación, y lo que está en curso. */
export type MemoriaWindows = { historia: Tiempos[]; bajaDesde?: number; instalaDesde?: number; version?: string };

export function leerMemoria(texto: string | null): MemoriaWindows {
  try {
    const o = JSON.parse(texto ?? "") as Partial<MemoriaWindows>;
    return { ...o, historia: historiaValida(o.historia) };
  } catch {
    return { historia: [] };
  }
}

/** Un evento del actualizador de la carcasa: la bajada se mide de «descargando» a «lista»; la instalación arranca en «instalando». */
export function anotarWindows(m: MemoriaWindows, e: EstadoActualizacion, ahora: number): MemoriaWindows {
  if (e.fase === "descargando") return m.bajaDesde ? m : { ...m, bajaDesde: ahora };
  if (e.fase === "lista") return m.bajaDesde ? { historia: sumarCorrida(m.historia, { bajando: ahora - m.bajaDesde }) } : m;
  if (e.fase === "instalando") return m.instalaDesde ? m : { historia: m.historia, instalaDesde: ahora, version: e.version };
  if (e.fase === "error") return { historia: m.historia };
  return m;
}

/** Al arrancar: si corre la que se estaba instalando, la instalación salió bien y su tiempo se guarda. */
export function arrancoWindows(m: MemoriaWindows, version: string, ahora: number): MemoriaWindows {
  if (!m.instalaDesde) return m;
  return { historia: m.version === version ? sumarCorrida(m.historia, { ventana: ahora - m.instalaDesde }) : m.historia };
}

/** Qué dice la cabecera en Windows mientras baja (con el porcentaje de verdad) o instala; `null`: nada que contar. */
export function palabraWindows(e: EstadoActualizacion | null): { clave: string; vars?: { p: number } } | null {
  if (e?.fase === "descargando") return { clave: "tj.bajandoPct", vars: { p: porciento(e) } };
  if (e?.fase === "instalando") return { clave: "tj.instalandoSin" };
  return null;
}
