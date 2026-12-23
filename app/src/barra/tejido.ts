// El logo que se teje mientras Trama se actualiza: los cuatro hilos de la marca son los cuatro pasos de verdad (bajando, compilando,
// motor, ventana). Puro, sin React: qué muestra cada hilo y qué palabra va debajo del nombre. Nada de porcentajes inventados: en Linux
// un hilo se teje cuando su paso terminó; en Windows, con el porcentaje real de la bajada. Lo prueba tests/tejido.test.ts.
import type { EstadoActTrama, PasoInstalacion } from "../datos/fuente.ts";
import type { EstadoActualizacion } from "../carcasa.ts";
import { PASOS } from "../ui/avance-logica.ts";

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

export type Palabra = { clave: string; vars?: Record<string, string | number>; icono?: "error" | "espera" };

const DEL_PASO = { bajando: "tj.bajando", compilando: "tj.compilando", motor: "tj.motor", ventana: "tj.ventana" } as const;

/** La palabra debajo del nombre. `tipo`: la fase que muestra el aviso (barra/version-pagina.ts `faseEfectiva`); `version`: la nueva. */
export function palabraDe(tipo: string, act: EstadoActTrama, version: string, ultimo?: PasoInstalacion): Palabra {
  if (tipo === "instalada") return { clave: "tj.instalada", vars: { v: version } };
  if (tipo === "error") return { clave: ultimo === "bajando" ? "tj.errorBajar" : "tj.error", icono: "error" };
  if (tipo === "esperando") {
    if (act.fase === "esperando" && act.preparacion === "preparando" && !act.espera?.length) return { clave: "tj.preparando" };
    const n = act.fase === "esperando" ? (act.espera?.length ?? 0) : 0;
    return { clave: n === 1 ? "tj.espera1" : n > 1 ? "tj.esperaN" : "tj.espera", vars: { n }, icono: "espera" };
  }
  if (tipo === "actualizando") return { clave: act.fase === "instalando" && act.paso ? DEL_PASO[act.paso] : "tj.preparando" };
  return { clave: "tj.hay", vars: { v: version } };
}

/** La palabra de Windows (sin botón: allá se actualiza desde Ajustes). */
export function palabraWindows(e: EstadoActualizacion | null): Palabra | null {
  if (e?.fase === "descargando") return { clave: "tj.bajandoPct", vars: { p: porciento(e) } };
  if (e?.fase === "instalando") return { clave: "tj.instalandoSin" };
  return null;
}
