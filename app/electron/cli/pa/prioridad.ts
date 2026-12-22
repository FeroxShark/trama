// Los workers nunca le sacan CPU a un juego (2026-12-10). En Linux, todo proceso de un worker corre en
// `trama-workers.slice` (systemd de usuario) con CPUWeight/IOWeight 20, `nice -n 10` e `ionice -c 3` (idle).
// `motor/bin/trama-tope-juego` (con su timer de usuario) le pone además un CPUQuota al slice mientras hay
// un juego o una sesión de Moonlight. Si `systemd-run --user` no anda (sin bus de usuario, contenedor) se lanza
// como siempre, salvo cuando la política de juego está protegida (fallo cerrado). PA_SIN_SLICE=1 lo apaga en
// corridas locales, pero las llamadas remotas o protegidas la ignoran.
// Donde no hay slice (Windows, un contenedor sin systemd, PA_SIN_SLICE=1) el proceso del worker igual baja de prioridad apenas nace
// (`bajarPrioridad`): nice 10 en Linux, «por debajo de lo normal» en Windows; lo que lance después la hereda. PA_PRIORIDAD_NORMAL=1 lo apaga.
// El gemelo de bash: `baja_prio` en motor/bin/pa.
import { spawnSync } from "node:child_process";
import os from "node:os";

export const SLICE_WORKERS = "trama-workers.slice";
export const TOPE_JUEGO_PCT_DEFECTO = 25;

/** Variables que nunca puede inyectar una llamada remota o protegida para saltear el slice o el detector. */
export const VARS_ANULACION_POLITICA = ["PA_SIN_SLICE", "TRAMA_JUEGO_FORZAR", "TRAMA_PROC_DIR"] as const;

type Env = Record<string, string | undefined>;

export interface OpcionesPrioridad {
  /** Ignora `PA_SIN_SLICE=1` y las anulaciones del detector (pedidos remotos o destinos protegidos). */
  ignorarSinSlice?: boolean;
  /** Nombre del scope (`pa-corrida-<id>.scope`): así `pa` sabe qué procesos dejó la corrida y los baja al terminar (limpiar-scope.ts). */
  unidad?: string;
}

export type EstadoJuego = "si" | "no" | "desconocido";

export interface PoliticaJuegoLinux {
  /** La política de CPU en Linux quedó verificada y operativa (slice + detector + tope). */
  ok: boolean;
  /** Estado del juego o cliente de Moonlight: `"si"`, `"no"` o `"desconocido"` (fallo cerrado). */
  juego: EstadoJuego;
  /** Motivo legible del detector o del fallo que impidió verificar la política. */
  motivo: string;
  /** Slice de systemd donde corren los workers y sobre el que actúa el tope. */
  slice: string;
  /** Cuota aplicada en % de un núcleo (p. ej. 150 para 25 % de 6 núcleos), o null sin tope / desconocida. */
  cuotaPct: number | null;
}

export type ResultadoComando = { status: number | null; stdout: string; stderr: string };
export type CorrerComando = (cmd: string, args: string[], env: Env) => ResultadoComando;

export interface OpcionesPoliticaLinux {
  env: Env;
  plat: NodeJS.Platform | string;
  /** Ruta a `motor/bin/trama-tope-juego` resuelta por el motor local (nunca provista por el cliente remoto). */
  scriptTope: string;
  /** En llamadas remotas se limpian `PA_SIN_SLICE`, `TRAMA_JUEGO_FORZAR` y `TRAMA_PROC_DIR`. */
  remoto?: boolean;
  /** Inyectable para pruebas: comprueba si `systemd-run --user --scope` anda. */
  anda?: (env: Env) => boolean;
  /** Inyectable para pruebas: corre `trama-tope-juego --json`. */
  correr?: CorrerComando;
}

let probado: boolean | undefined;

/** Copia el entorno quitando las variables que anulan el slice o el detector de juego. */
export function sanearEntornoPolitica(env: Env): Env {
  const limpio: Env = { ...env };
  for (const k of VARS_ANULACION_POLITICA) delete limpio[k];
  return limpio;
}

/** Cuota de CPU en % de un núcleo (`nucleos * pct`, igual que `motor/bin/trama-tope-juego`). */
export function cuotaCpuPct(nucleos: number, pct = TOPE_JUEGO_PCT_DEFECTO): number {
  const n = Number.isFinite(nucleos) && nucleos >= 1 ? Math.floor(nucleos) : 1;
  const p = Number.isInteger(pct) && pct > 0 && pct <= 100 ? pct : TOPE_JUEGO_PCT_DEFECTO;
  return n * p;
}

/** Parsea `CPUQuotaPerSecUSec` de systemd (`infinity`/vacío → `null`, tiempos → microsegundos). */
export function parsearCuotaUs(valor: string): { ok: true; us: number | null } | { ok: false } {
  const v = valor.trim();
  if (!v || v === "infinity") return { ok: true, us: null };
  let total = 0;
  for (const parte of v.split(/\s+/)) {
    const m = /^(\d+(?:\.\d+)?)(min|s|ms|us)$/.exec(parte);
    if (!m) return { ok: false };
    const n = Number(m[1]);
    const u = m[2];
    if (u === "min") total += n * 60_000_000;
    else if (u === "s") total += n * 1_000_000;
    else if (u === "ms") total += n * 1_000;
    else total += n;
  }
  return { ok: true, us: Math.round(total) };
}

/** ¿`systemd-run --user --scope` anda acá? Se prueba una vez por proceso salvo con `sinCache: true`. */
export function systemdRunAnda(env: Env, o?: { sinCache?: boolean }): boolean {
  if (!o?.sinCache && probado !== undefined) return probado;
  let ok = false;
  try {
    const r = spawnSync("systemd-run", ["--user", "--scope", "--quiet", `--slice=${SLICE_WORKERS}`, "true"], {
      env: env as NodeJS.ProcessEnv, stdio: "ignore", timeout: 5000, windowsHide: true,
    });
    ok = r.status === 0;
  } catch {
    ok = false;
  }
  if (!o?.sinCache) probado = ok;
  return ok;
}

/** El prefijo que baja la prioridad de un worker ([] si no corresponde). */
export function prefijoBajaPrioridad(
  env: Env,
  plat: NodeJS.Platform | string,
  anda: (e: Env) => boolean = systemdRunAnda,
  o?: OpcionesPrioridad,
): string[] {
  if (plat !== "linux") return [];
  if (!o?.ignorarSinSlice && env.PA_SIN_SLICE === "1") return [];
  const envUso = o?.ignorarSinSlice ? sanearEntornoPolitica(env) : env;
  if (!anda(envUso)) return [];
  return [
    "systemd-run", "--user", "--scope", `--slice=${SLICE_WORKERS}`, ...(o?.unidad ? [`--unit=${o.unidad}`] : []), "-p", "CPUWeight=20", "-p", "IOWeight=20", "--quiet",
    "nice", "-n", "10", "ionice", "-c", "3",
  ];
}

/** `cmd args` envuelto con el prefijo: systemd-run, nice e ionice hacen exec, así que el pid sigue siendo el del worker. */
export function conBajaPrioridad(
  cmd: string,
  args: string[],
  env: Env,
  plat: NodeJS.Platform | string,
  anda?: (e: Env) => boolean,
  o?: OpcionesPrioridad,
): { cmd: string; args: string[] } {
  const p = prefijoBajaPrioridad(env, plat, anda, o);
  if (!p.length) return { cmd, args };
  return { cmd: p[0]!, args: [...p.slice(1), cmd, ...args] };
}

/**
 * Baja la prioridad de un worker recién lanzado que no salió por el slice. Sus hijos la heredan (Linux: nice, que también baja la de disco;
 * Windows: la clase «por debajo de lo normal»). Nunca la sube ni tira: si no se puede, el worker corre como antes.
 */
export function bajarPrioridad(pid: number, env: Env, o: { leer?: (pid: number) => number; poner?: (pid: number, p: number) => void } = {}): boolean {
  if (env.PA_PRIORIDAD_NORMAL === "1") return false;
  const baja = os.constants.priority.PRIORITY_BELOW_NORMAL; // 10
  try {
    if ((o.leer ?? os.getPriority)(pid) >= baja) return true;
    (o.poner ?? os.setPriority)(pid, baja);
    return true;
  } catch {
    return false;
  }
}

/** Este proceso (y lo que lance) pasa a la prioridad más baja de CPU y, en Linux, de disco: una limpieza que corre sola no se nota. Nunca tira. */
export function irAlFondo(env: Env, plat: NodeJS.Platform | string): void {
  try {
    os.setPriority(os.constants.priority.PRIORITY_LOW);
  } catch {
    /* sin permiso: corre como está */
  }
  if (plat === "linux") correrSync("ionice", ["-c", "3", "-p", String(process.pid)], env);
}

function correrSync(cmd: string, args: string[], env: Env): ResultadoComando {
  try {
    const r = spawnSync(cmd, args, { env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 10_000, windowsHide: true });
    return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  } catch (e) {
    return { status: null, stdout: "", stderr: (e as Error).message };
  }
}

/**
 * Verifica y aplica la política de juego y CPU en Linux (mismo slice y `CPUQuota` que `trama-tope-juego`).
 * Falla cerrado (`ok: false`, `juego: "desconocido"`) fuera de Linux, si falta systemd de usuario o el slice,
 * o si el detector no puede confirmar el estado. En modo `remoto: true` ignora `PA_SIN_SLICE` y overrides.
 */
export function verificarPoliticaJuegoLinux(o: OpcionesPoliticaLinux): PoliticaJuegoLinux {
  const fallo = (motivo: string): PoliticaJuegoLinux => ({
    ok: false, juego: "desconocido", motivo, slice: SLICE_WORKERS, cuotaPct: null,
  });
  if (o.plat !== "linux") return fallo("el tope de CPU por slice sólo existe en Linux");
  if (!o.remoto && o.env.PA_SIN_SLICE === "1") return fallo("PA_SIN_SLICE=1 desactiva el slice");
  const envUso = o.remoto ? sanearEntornoPolitica(o.env) : o.env;
  const anda = o.anda ?? ((e: Env) => systemdRunAnda(e, { sinCache: true }));
  if (!anda(envUso)) return fallo(`no se puede usar ${SLICE_WORKERS} en systemd de usuario`);
  if (!o.scriptTope) return fallo("falta trama-tope-juego para verificar la política");

  const r = (o.correr ?? correrSync)(o.scriptTope, ["--json"], envUso);
  let datos: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(r.stdout.trim());
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) datos = parsed as Record<string, unknown>;
  } catch {
    datos = null;
  }

  if (r.status === 0 && datos && datos.slice === SLICE_WORKERS) {
    if (datos.estado === "si") {
      const cuota = datos.cuota_pct;
      if (typeof cuota === "number" && Number.isFinite(cuota) && cuota > 0 && datos.aplicado === true) {
        return {
          ok: true,
          juego: "si",
          motivo: typeof datos.motivo === "string" && datos.motivo ? datos.motivo : "juego activo",
          slice: SLICE_WORKERS,
          cuotaPct: cuota,
        };
      }
      return fallo("sin cuota de CPU verificada con juego activo");
    }
    if (datos.estado === "no" && datos.aplicado === false && datos.cuota_pct === null) {
      return { ok: true, juego: "no", motivo: "", slice: SLICE_WORKERS, cuotaPct: null };
    }
  }

  const motivoJson = typeof datos?.motivo === "string" ? datos.motivo.trim() : "";
  const motivoErr = r.stderr.trim().split("\n")[0] ?? "";
  return fallo(motivoJson || motivoErr || "no se pudo verificar la política de juego");
}
