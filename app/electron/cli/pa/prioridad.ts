// Los workers nunca le sacan CPU a un juego (2026-12-10). En Linux, todo proceso de un worker corre en
// `trama-workers.slice` (systemd de usuario) con CPUWeight/IOWeight 20, `nice -n 10` e `ionice -c 3` (idle).
// `motor/bin/trama-tope-juego` (con su timer de usuario) le pone además un CPUQuota al slice mientras hay
// un juego o una sesión de Moonlight. Si `systemd-run --user` no anda (sin bus de usuario, contenedor) se lanza
// como siempre. PA_SIN_SLICE=1 lo apaga. En Windows no hace nada. El gemelo de bash: `baja_prio` en motor/bin/pa.
import { spawnSync } from "node:child_process";

export const SLICE_WORKERS = "trama-workers.slice";

type Env = Record<string, string | undefined>;

let probado: boolean | undefined;

/** ¿`systemd-run --user --scope` anda acá? Se prueba una vez por proceso. */
export function systemdRunAnda(env: Env): boolean {
  if (probado !== undefined) return probado;
  try {
    const r = spawnSync("systemd-run", ["--user", "--scope", "--quiet", `--slice=${SLICE_WORKERS}`, "true"], {
      env: env as NodeJS.ProcessEnv, stdio: "ignore", timeout: 5000, windowsHide: true,
    });
    probado = r.status === 0;
  } catch {
    probado = false;
  }
  return probado;
}

/** El prefijo que baja la prioridad de un worker ([] si no corresponde). */
export function prefijoBajaPrioridad(env: Env, plat: NodeJS.Platform | string, anda: (e: Env) => boolean = systemdRunAnda): string[] {
  if (plat !== "linux" || env.PA_SIN_SLICE === "1") return [];
  if (!anda(env)) return [];
  return [
    "systemd-run", "--user", "--scope", `--slice=${SLICE_WORKERS}`, "-p", "CPUWeight=20", "-p", "IOWeight=20", "--quiet",
    "nice", "-n", "10", "ionice", "-c", "3",
  ];
}

/** `cmd args` envuelto con el prefijo: systemd-run, nice e ionice hacen exec, así que el pid sigue siendo el del worker. */
export function conBajaPrioridad(cmd: string, args: string[], env: Env, plat: NodeJS.Platform | string, anda?: (e: Env) => boolean): { cmd: string; args: string[] } {
  const p = prefijoBajaPrioridad(env, plat, anda);
  if (!p.length) return { cmd, args };
  return { cmd: p[0]!, args: [...p.slice(1), cmd, ...args] };
}
