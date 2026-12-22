// El entorno con el que una prueba lanza `pa`: el del proceso sin lo que un líder o un worker de `pa` dejan puesto. Quien corre las pruebas suele ser
// un worker, y con sus PA_* (el tipo, el jefe, los turnos) una prueba da verde ahí y falla en una terminal. scripts/test.mjs también las saca, pero
// un archivo corrido a mano con `node --test` no pasa por él. Lo que la prueba necesita (PA_STATE, PA_TIPO…) lo dice ella, en `propias`.
import { Salida, type Env, type Pa } from "../electron/cli/pa/entorno.ts";
import { opcionesIniciales, parsearOpciones } from "../electron/cli/pa/opciones.ts";
import { exigirTipo, llamadaDe } from "../electron/cli/pa/politica.ts";

const DE_LA_SESION = new Set(["TRAMA_LOCAL", "TRAMA_LIDER_AGY", "TRAMA_WORKERS_REMOTOS", "TRAMA_LIDER_ETIQUETA"]);

export function entornoPa(propias: Record<string, string> = {}): Record<string, string> {
  const limpio = Object.entries(process.env).filter(([k, v]) => v !== undefined && !k.startsWith("PA_") && !DE_LA_SESION.has(k)) as [string, string][];
  // sin el slice de systemd: un worker de mentira no va al de la sesión real
  return { ...Object.fromEntries(limpio), PA_SIN_SLICE: "1", ...propias };
}

/** Con qué `--tipo` sale un `pa <argv>` sin PA_TIPO: el parseo y `exigirTipo` de verdad, sin lanzar nada. rc 2 = lo rechaza. */
export function tipoAlSalir(argv: string[], env: Env = {}): { rc: number; tipo: string; err: string } {
  let err = "";
  const io = { out: () => {}, err: (t: string) => void (err += t) };
  try {
    const l = llamadaDe(parsearOpciones(argv.slice(1), opcionesIniciales(argv[0]!, env, "max"), { env, io, dueno: "Ana", anotar: () => {} }));
    exigirTipo(l, { env, io } as unknown as Pa, l.objetivo ? `${l.objetivo}\n${l.tarea}` : l.tarea);
    return { rc: 0, tipo: l.tipo, err };
  } catch (e) {
    if (!(e instanceof Salida)) throw e;
    return { rc: e.codigo, tipo: "", err };
  }
}
