// Cada chat en su propio scope de systemd (Linux), fuera del cgroup del motor. systemd-oomd mata cgroups ENTEROS: con los chats como
// hijos del motor, uno que se comía la RAM (o la app que había lanzado) se llevaba puesto a trama-motor.service con todos los demás
// (2026-11-28, dos veces). Ahora el cgroup que mata es el del chat culpable.
//
// Cómo: un `/bin/sh` le pide a systemd (por `busctl`) un scope con SU pid, espera a estar adentro y hace `exec` del programa. Queda el mismo
// pid, el mismo grupo, el mismo stdio. No es `systemd-run --scope` a propósito: si ése no puede crear el scope, sale 1 sin correr nada; acá
// cualquier fallo (sin systemd de usuario, contenedor, nombre repetido, bus colgado: tope 2 s) lanza el programa igual, como siempre. Por
// eso no hace falta probar antes si anda. Cuesta ~15 ms, en el hijo: el motor no espera.
//
// `trama-chats.slice` no baja la prioridad (la de los workers sí: cli/pa/prioridad.ts). PA_SIN_SLICE=1 apaga las dos cosas (las pruebas).
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { accessSync, constants, readFileSync } from "node:fs";
import path from "node:path";
import { type Plataforma, plataformaActual } from "./rutas.ts";

type Env = Record<string, string | undefined>;

export const SLICE_CHATS = "trama-chats.slice";
/** Los `pa --async`: cada uno en su scope, aparte del chat que lo lanzó. El worker de adentro va a trama-workers.slice. */
export const SLICE_PA = "trama-pa.slice";

/**
 * $1 unidad, $2 slice, $3 unidad antes de la cual va (puede ser vacía), el resto el comando.
 * - OOMPolicy=continue: si el kernel mata a UN hijo (un build), el chat sigue; con el default (stop) systemd bajaba el scope entero.
 * - Before=<motor>: al apagar la máquina para primero el motor, que cierra bien a sus chats; si no, les llegaba un SIGTERM y quedaban «Murió».
 * - CollectMode: un scope fallido no queda cargado.
 */
const GUION = `u=$1 s=$2 m=$3; shift 3
if XDG_RUNTIME_DIR="\${XDG_RUNTIME_DIR:-/run/user/$(id -u)}" busctl --user --timeout=2 --quiet call org.freedesktop.systemd1 /org/freedesktop/systemd1 org.freedesktop.systemd1.Manager StartTransientUnit "ssa(sv)a(sa(sv))" "$u" fail 6 PIDs au 1 $$ Slice s "$s" OOMPolicy s continue CollectMode s inactive-or-failed TimeoutStopUSec t 10000000 Before as \${m:+1} \${m:-0} 0 </dev/null >/dev/null 2>&1; then
  i=0
  while [ $i -lt 100 ]; do
    while read -r l; do case $l in */"$u") break 2;; esac; done </proc/self/cgroup
    i=$((i+1)); sleep 0.01
  done
fi
exec "$@"`;

export interface OpcionesScope {
  /** Nombre de la unidad, con `.scope` (`unidadNueva`). */
  unidad: string;
  slice: string;
  /** Entorno con que corre el programa (su PATH dice si existe). */
  env: Env;
  /** La unidad que tiene que parar antes que este scope (`unidadDelMotor`). */
  antesDe?: string | null;
  plat?: Plataforma;
  /** De quién se lee PA_SIN_SLICE (por defecto, de este proceso y de `env`). */
  propio?: Env;
}

/** `trama-<que>-<id>-<azar>.scope`: el azar evita chocar con el scope de la vez anterior, que puede seguir vivo por algo que dejó corriendo. */
export const unidadNueva = (que: string, id = "", azar = randomBytes(4).toString("hex")): string =>
  `trama-${[que, id.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 100), azar].filter(Boolean).join("-")}.scope`;

function existePrograma(cmd: string, env: Env): boolean {
  const ok = (f: string) => {
    try {
      accessSync(f, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  };
  if (cmd.includes("/")) return ok(cmd);
  return (env.PATH ?? "").split(":").some((d) => d && ok(path.join(d, cmd)));
}

/**
 * `cmd args` para que nazca en su scope. Tal cual (`unidad: null`) fuera de Linux, con PA_SIN_SLICE=1, o si el programa no existe: así el
 * spawn sigue dando su ENOENT y quien llama dice qué falta.
 */
export function enScope(cmd: string, args: string[], o: OpcionesScope): { cmd: string; args: string[]; unidad: string | null } {
  const propio = o.propio ?? process.env;
  if ((o.plat ?? plataformaActual()) !== "linux" || propio.PA_SIN_SLICE === "1" || o.env.PA_SIN_SLICE === "1" || !existePrograma(cmd, o.env)) return { cmd, args, unidad: null };
  return { cmd: "/bin/sh", args: ["-c", GUION, "trama-scope", o.unidad, o.slice, o.antesDe ?? "", cmd, ...args], unidad: o.unidad };
}

/** La unidad de systemd de este proceso según su cgroup, si termina en `sufijo`; si no, null. */
export function unidadPropia(sufijo: ".service" | ".scope", leer: () => string = () => readFileSync("/proc/self/cgroup", "utf8")): string | null {
  try {
    const u = /^0::.*\/([^/\n]+)$/m.exec(leer())?.[1] ?? "";
    return u.endsWith(sufijo) ? u : null;
  } catch {
    return null;
  }
}

/** Lo que systemd anota en el journal de la unidad, sin depender del idioma: lo mató el kernel (SD_MESSAGE_UNIT_OUT_OF_MEMORY) o systemd-oomd (SD_MESSAGE_UNIT_OOMD_KILL). */
const MENSAJES_MEMORIA = new Set(["fe6faa94e7774663a0da52717891d8ef", "d989611b15e44c9dbf31e3c81256e4ed"]);

/** ¿Hay en esta salida de `journalctl -o json` una muerte por memoria de `desdeMs` en adelante? */
export function hayMuertePorMemoria(json: string, desdeMs: number): boolean {
  return json.split("\n").some((l) => {
    try {
      const j = JSON.parse(l) as { MESSAGE_ID?: string; __REALTIME_TIMESTAMP?: string };
      return MENSAJES_MEMORIA.has(j.MESSAGE_ID ?? "") && Number(j.__REALTIME_TIMESTAMP) / 1000 >= desdeMs;
    } catch {
      return false;
    }
  });
}

const journal = (unidad: string): Promise<string> =>
  new Promise((ok) => {
    execFile("journalctl", [`--user-unit=${unidad}`, "-o", "json", "--output-fields=MESSAGE_ID", "-n", "50", "--no-pager", "-q"], { timeout: 1500, windowsHide: true }, (_e, out) => ok(out ?? ""));
  });

/**
 * A un proceso de `unidad` lo acaban de matar con SIGKILL: ¿fue el sistema, por falta de memoria? El journal puede llegar un momento después
 * que la salida, así que se mira unas veces (~0,6 s como mucho). Sólo cuenta lo de los últimos 10 s: un hijo que murió por memoria hace una
 * hora no explica esta muerte. Nunca rechaza.
 */
export async function murioPorMemoria(unidad: string | null, o: { leer?: (u: string) => Promise<string>; pausaMs?: number; ahora?: number } = {}): Promise<boolean> {
  if (!unidad) return false;
  const desde = (o.ahora ?? Date.now()) - 10_000;
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise((r) => setTimeout(r, o.pausaMs ?? 120));
    if (hayMuertePorMemoria(await (o.leer ?? journal)(unidad).catch(() => ""), desde)) return true;
  }
  return false;
}
