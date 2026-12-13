// Dictar en Privado: el WAV del chat (16 kHz mono, grabado y convertido en la página: src/hilo/dictado.ts) se transcribe
// con `handy --transcribe-file`. Handy guarda en `XDG_DATA_HOME` su historial, su configuración y su log (que lleva el
// texto), así que ese `XDG_DATA_HOME` es una carpeta de trabajo descartable en `$XDG_RUNTIME_DIR/trama/` (RAM, 0700),
// creada por el host con `mkdtemp`. NUNCA dentro de la bóveda: ahí manda el agente y un enlace plantado llevaba al host a
// borrar o escribir afuera. El encierro monta un `/run` vacío, así que el agente no la ve. Se borra al terminar, pase lo
// que pase, y al cerrar la bóveda (`limpiarDictados`). Lo demás (el modelo, el tope de tiempo, la cola de una a la vez,
// qué Handy hay) es lo del dictado normal (electron/dictado.ts), que no cambia. Un fallo sale como `ErrorPrivadoDictado`
// con sólo su código: nada del stderr, del mensaje de Handy ni de una ruta. Lo prueba tests/privado-dictado.test.ts.
import { execFile } from "node:child_process";
import { readdirSync, rmSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { entornoGrafico, transcribir, wavDe, type Ejecutar } from "./dictado.ts";
import type { Motor } from "./dictado-windows.ts";
import { MARCA } from "./errores.ts";

/** Cómo se corre un programa del dictado: además del tope, el entorno con que se lanza (las pruebas lo leen). */
export type EjecutarDictado = (bin: string, args: string[], o: { timeout: number; env: NodeJS.ProcessEnv; signal?: AbortSignal }) => Promise<string>;

export type OpcionesPrivadoDictado = {
  /** `XDG_RUNTIME_DIR` (absoluto): la carpeta de trabajo va en `<runtime>/trama/privado-dictado-*`. */
  runtime: string;
  /** El modelo elegido en Ajustes (`--model`). */
  modelo?: string;
  /** Sin elegido: éste, sólo si Handy lo tiene bajado (dictado-modelos.ts). */
  porDefecto?: string;
  /** Las pruebas: un `handy` falso. Sin él, se corre el de la máquina. */
  ejecutar?: EjecutarDictado;
  /** Las pruebas: los motores a usar (vacío: ninguno). Sin él, se buscan en la máquina (dictado-windows.ts). */
  motores?: Motor[];
  /** El entorno de partida (`process.env` por defecto). */
  entorno?: NodeJS.ProcessEnv;
};

/** Un fallo del dictado de Privado: sólo su código. `falta`: no hay Handy; `dictado`: cualquier otro. */
export class ErrorPrivadoDictado extends Error {
  readonly codigo: "dictado" | "falta";
  constructor(codigo: "dictado" | "falta") {
    super(codigo);
    this.codigo = codigo;
  }
}

const ejecutarDeVerdad: EjecutarDictado = (bin, args, o) =>
  new Promise((ok, mal) => {
    execFile(bin, args, { timeout: o.timeout, killSignal: "SIGKILL", maxBuffer: 4 * 1024 * 1024, env: o.env, signal: o.signal, windowsHide: true }, (e, stdout) => {
      // El stderr de Handy se descarta: no sale de acá.
      if (e) return mal(e);
      ok(String(stdout));
    });
  });

/** Una transcripción a la vez: la carpeta de trabajo se barre al empezar y se borra al terminar. */
let cola: Promise<unknown> = Promise.resolve();
/** Cuántas veces se limpió: un pedido anterior a un cierre de la bóveda ya no corre. */
let cierres = 0;
let corte: AbortController | undefined;

const PREFIJO = "privado-dictado-";

/** Borra las carpetas de trabajo (la de ahora y los restos de una app que se cerró a mitad). */
function barrer(runtime: string): void {
  const trama = path.join(runtime, "trama");
  let nombres: string[] = [];
  try {
    nombres = readdirSync(trama);
  } catch {
    return;
  }
  // Fuera de la bóveda y creadas por el host: acá no hay enlaces del agente.
  for (const nombre of nombres) if (nombre.startsWith(PREFIJO)) rmSync(path.join(trama, nombre), { recursive: true, force: true });
}

/** Al cerrar la bóveda: corta el Handy en curso, descarta los pedidos en fila y borra las carpetas de trabajo. */
export function limpiarDictados(runtime: string): void {
  cierres++;
  corte?.abort();
  if (path.isAbsolute(runtime)) barrer(runtime);
}

/** Transcribe el WAV y devuelve el texto. Rechaza con `ErrorPrivadoDictado`. */
export function transcribirPrivado(wav: Uint8Array, o: OpcionesPrivadoDictado): Promise<string> {
  const alPedir = cierres;
  const una = cola.then(() => correr(wav, o, alPedir));
  cola = una.catch(() => {});
  return una;
}

/** `falta` si no hay Handy (el mismo error que arma dictado.ts), `dictado` en cualquier otro caso. */
function codigoDe(e: unknown): "dictado" | "falta" {
  if (e instanceof ErrorPrivadoDictado) return e.codigo;
  const texto = e instanceof Error ? e.message : "";
  return texto.startsWith(`${MARCA}i18n:main.dictadoFalta${MARCA}`) ? "falta" : "dictado";
}

async function correr(wav: Uint8Array, o: OpcionesPrivadoDictado, alPedir: number): Promise<string> {
  const correrBase = o.ejecutar ?? ejecutarDeVerdad;
  const entorno = o.entorno ?? process.env;
  try {
    // Antes que nada se valida el WAV: uno que no es de 16 kHz mono no llega al disco.
    const datos = wavDe({ datos: wav });
    if (cierres !== alPedir || !path.isAbsolute(o.runtime)) throw new ErrorPrivadoDictado("dictado");
    barrer(o.runtime);
    const trama = path.join(o.runtime, "trama");
    await mkdir(trama, { recursive: true, mode: 0o700 });
    const trabajo = await mkdtemp(path.join(trama, PREFIJO));
    const actual = (corte = new AbortController());
    try {
      if (cierres !== alPedir) throw new ErrorPrivadoDictado("dictado");
      const datosHandy = path.join(trabajo, "datos");
      await mkdir(datosHandy, { mode: 0o700 });
      // Handy corre con su carpeta de datos en la de trabajo; el entorno gráfico es el mismo del dictado normal.
      const ejecutar: Ejecutar = (bin, args, x) =>
        correrBase(bin, args, { timeout: x.timeout, signal: actual.signal, env: { ...entornoGrafico(entorno), XDG_DATA_HOME: datosHandy } });
      const texto = await transcribir({ datos }, { dir: trabajo, ejecutar, motores: o.motores, modelo: o.modelo, porDefecto: o.porDefecto });
      if (cierres !== alPedir) throw new ErrorPrivadoDictado("dictado");
      return texto;
    } finally {
      // Se borra entera, con el WAV y la carpeta de Handy.
      await rm(trabajo, { recursive: true, force: true }).catch(() => {});
    }
  } catch (e) {
    throw new ErrorPrivadoDictado(codigoDe(e));
  }
}
