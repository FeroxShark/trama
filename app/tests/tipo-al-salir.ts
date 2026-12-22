import { Salida, type Env, type Pa } from "../electron/cli/pa/entorno.ts";
import { opcionesIniciales, parsearOpciones } from "../electron/cli/pa/opciones.ts";
import { exigirTipo, llamadaDe } from "../electron/cli/pa/politica.ts";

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
