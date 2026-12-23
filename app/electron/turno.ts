// El turno de las pruebas pesadas: una batería entera (npm test, check:changed, las de pantalla, `--integrar --tests`) a la vez en toda
// la máquina; las demás esperan diciendo a quién. Las pruebas sueltas no lo piden. Motivo: una batería llega a varios GB y dos o tres
// juntas dejaban la máquina sin memoria.
//
// El turno es un socket que el dueño escucha (Linux: abstracto; Windows: named pipe), sin archivo ni pid anotado: lo suelta el sistema
// cuando el proceso muere como sea, así que nunca queda trabado. No depende de HOME ni de XDG_RUNTIME_DIR (las pruebas corren con unos
// de mentira). Lo que ya corre adentro de quien tiene el turno (hijos) no lo vuelve a pedir. Sólo usa sintaxis que Node ejecuta
// directo (lo importan los scripts de app/scripts).
import { readFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";

type Env = Record<string, string | undefined>;

export interface Dueno {
  que: string;
  pid: number;
  /** Segundos desde que lo tomó. */
  desde: number;
}

export interface Turno {
  soltar(): void;
}

export interface OpcionesTurno {
  env?: Env;
  /** La integración pasa delante de las demás que esperan. */
  prioridad?: boolean;
  avisar?: (linea: string) => void;
  /** Cuánto espera antes de rendirse (devuelve null). Default: un worker (`PA_CORRIDA`) 180 s, para no chocar con el tope de su herramienta; el resto, sin límite. */
  esperaMs?: number;
  pasoMs?: number;
}

/** Un dueño que no suelta (colgado): pasado esto se sigue sin turno. `TRAMA_TURNO_MAX_S` lo cambia. */
const MAX_S = 45 * 60;
const SIN_TURNO: Turno = { soltar() {} };
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function ruta(env: Env, sufijo: string): string | null {
  const usuario = process.getuid?.() ?? os.userInfo().username;
  const nombre = `trama-turno-${env.TRAMA_TURNO_CLAVE || usuario}${sufijo}`;
  if (process.platform === "linux") return `\0${nombre}`;
  if (process.platform === "win32") return `\\\\.\\pipe\\${nombre}`;
  return null;
}

/** Escucha en `donde`; null si ya hay otro. Otro error (un encierro sin sockets) se tira: quien llama sigue sin turno. */
function escuchar(donde: string, dice: () => string): Promise<net.Server | null> {
  return new Promise((ok, mal) => {
    const s = net.createServer((c) => {
      c.on("error", () => {});
      c.end(dice());
    });
    s.once("error", (e: NodeJS.ErrnoException) => (e.code === "EADDRINUSE" ? ok(null) : mal(e)));
    s.listen(donde, () => {
      s.unref(); // tener el turno no mantiene vivo al proceso
      ok(s);
    });
  });
}

/** Lo que contesta quien escucha en `donde`; null si nadie escucha. */
function preguntar(donde: string): Promise<Partial<Dueno> | null> {
  return new Promise((ok) => {
    let t = "";
    const fin = (r: Partial<Dueno> | null) => {
      clearTimeout(reloj);
      c.destroy();
      ok(r);
    };
    const c = net.connect(donde);
    const reloj = setTimeout(() => fin({}), 2000);
    c.on("data", (d) => (t += d));
    c.on("end", () => {
      try {
        fin(JSON.parse(t) as Partial<Dueno>);
      } catch {
        fin({});
      }
    });
    c.on("error", () => fin(null));
  });
}

/** Linux: ¿`pid` es este proceso o uno de sus padres? (un hijo del dueño no espera al dueño aunque haya perdido el entorno). */
export function esAncestro(pid: number, leer: (p: number) => string = (p) => readFileSync(`/proc/${p}/stat`, "latin1")): boolean {
  let p = process.pid;
  for (let i = 0; i < 64 && p > 1; i++) {
    if (p === pid) return true;
    try {
      p = Number(leer(p).split(") ").at(-1)!.split(" ")[1]);
    } catch {
      return false;
    }
  }
  return false;
}

/** Quién lo tiene, en una línea. */
export function describirDueno(d: Partial<Dueno>, ahora: number = Date.now()): string {
  if (!d.que) return "otra batería de pruebas";
  const min = d.desde ? Math.max(0, Math.round((ahora / 1000 - d.desde) / 60)) : 0;
  return `${d.que} (pid ${d.pid ?? "?"}, hace ${min} min)`;
}

/**
 * Pide el turno para `que`. Devuelve el turno (que también se suelta solo al morir el proceso) o null si se cansó de esperar.
 * Nunca tira: sin sockets o fuera de Linux y Windows sigue sin turno.
 */
export async function tomarTurno(que: string, o: OpcionesTurno = {}): Promise<Turno | null> {
  const env = o.env ?? process.env;
  const donde = ruta(env, "");
  // También el del proceso: con un `env` propio (las pruebas de `pa` en el mismo proceso) se esperaría a la batería que las corre, y en
  // Windows `esAncestro` no lo salva. Una clave propia es otro turno.
  if (!donde || env.TRAMA_TURNO || (!env.TRAMA_TURNO_CLAVE && process.env.TRAMA_TURNO)) return SIN_TURNO;
  const avisar = o.avisar ?? ((l: string) => void process.stdout.write(`${l}\n`));
  const paso = o.pasoMs ?? 1000;
  const corrida = env.PA_CORRIDA ? ` · worker ${env.PA_CORRIDA}` : "";
  const yo: Dueno = { que: `${que}${corrida}`, pid: process.pid, desde: 0 };
  const max = (Number(env.TRAMA_TURNO_MAX_S) || MAX_S) * 1000;
  const presupuesto = o.esperaMs ?? (env.PA_CORRIDA && !o.prioridad ? (Number(env.TRAMA_TURNO_ESPERA_S) || 180) * 1000 : Infinity);
  const t0 = Date.now();
  let aviso = 0;
  let cola: net.Server | null = null;
  try {
    for (;;) {
      // Sin prioridad, con una integración en la fila no se intenta: pasa ella primero.
      const delante = o.prioridad ? null : await preguntar(ruta(env, "-prioridad")!);
      let dueno: Partial<Dueno> | null = delante;
      if (!delante) {
        const s = await escuchar(donde, () => JSON.stringify(yo));
        if (s) {
          yo.desde = Math.floor(Date.now() / 1000);
          if (aviso) avisar(`turno: es el mío tras ${Math.round((Date.now() - t0) / 1000)} s.`);
          return { soltar: () => void s.close() };
        }
        dueno = await preguntar(donde);
        if (!dueno) continue; // lo soltó justo ahora
        if (dueno.pid && process.platform === "linux" && esAncestro(dueno.pid)) return SIN_TURNO;
      }
      if (o.prioridad && !cola) cola = await escuchar(ruta(env, "-prioridad")!, () => JSON.stringify(yo));
      const van = Date.now() - t0;
      if (van >= presupuesto) return null;
      if (van >= max) {
        avisar(`turno: sigue ocupado por ${describirDueno(dueno ?? {})} tras ${Math.round(van / 60000)} min; corro igual.`);
        return SIN_TURNO;
      }
      if (Date.now() - aviso >= 30_000) {
        aviso = Date.now();
        avisar(`turno: esperando a ${describirDueno(dueno ?? {})}; una batería pesada a la vez (${Math.round(van / 1000)} s).`);
      }
      await dormir(paso);
    }
  } catch (e) {
    avisar(`turno: no se pudo pedir (${(e as Error).message}); corro sin turno.`);
    return SIN_TURNO;
  } finally {
    cola?.close();
  }
}

/** Para un script: toma el turno y lo deja tomado hasta salir; si se cansa de esperar, sale 75 diciendo que no es una falla. */
export async function turnoOSalir(que: string): Promise<void> {
  if (!(await tomarTurno(que))) {
    process.stdout.write("turno: sigue ocupado; NO corrí nada y no es una falla. Volvé a correr el mismo comando (con el timeout largo del tool).\n");
    process.exit(75);
  }
  process.env.TRAMA_TURNO = String(process.pid); // lo que este script lance no lo vuelve a pedir
}

/**
 * Cuántas cosas pesadas a la vez: por hilos y además por memoria disponible, dejando `pisoMb` libres para el escritorio y los juegos.
 * `porCadaMb`: lo que ocupa cada una. Nunca menos de 2.
 */
export function paraleloPorMemoria(porHilos: number, porCadaMb: number, dispMb: number = Math.floor(os.freemem() / 1048576), pisoMb = 4096): number {
  return Math.max(Math.min(2, porHilos), Math.min(porHilos, Math.floor((dispMb - pisoMb) / porCadaMb)));
}
