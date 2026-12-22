// La contraseña del usuario de la PC, para confirmar algo delicado: actualizar Trama desde el celular (nucleo.ts `trama:actualizar`) y
// aprobar un comando con sudo (`sudo:aprobar`, `sudo:aprobarTablero`). Las dos puertas usan la misma instancia y el mismo archivo: el tope
// de fallos es uno solo entre las dos.
// El celular entra por la identidad de Tailscale; quien lo agarra desbloqueado también. Por eso se pide la contraseña y se comprueba acá,
// en el mismo pedido que hace la cosa: el celular nunca dice «ya confirmé».
//
// Cómo se comprueba, en este orden:
//   1. `sudo -k -n -v`: si sale 0, esta máquina no pide contraseña y no hay nada que comprobar: desde el celular no se puede. Decide el
//      código: el texto cambia entre sudo («a password is required») y sudo-rs («interactive authentication is required»), y sólo se lee
//      para avisar antes de pedirla que este usuario no puede usar sudo. Un texto desconocido sigue: lo termina de decir el paso 3.
//   2. `unix_chkpwd <usuario>`: el programa con que pam_unix mira la contraseña propia. Una mala termina acá.
//   3. `sudo -k -S -v`: sólo con una que ya pasó el 2. Con `-k` no queda sudo abierto después.
// El 2 está por pam_faillock (3 fallos = 10 min sin sudo y sin desbloquear la pantalla): `sudo -S` con una contraseña mala y el stdin
// cerrado anota DOS fallos (el de la contraseña y el del segundo intento que se queda sin leer nada; medido con sudo 1.9.16 en un
// contenedor), así que dos errores desde el celular bloqueaban la cuenta. `unix_chkpwd` no anota ninguno. Sin él no se comprueba nada.
//
// Una que el 2 dio por buena y sudo no aceptó (`rootpw` en sudoers, otro PAM) ya le anotó hasta dos fallos a la cuenta: con otra igual serían
// cuatro. Al primer rechazo queda trabado, en disco y desde antes de llamar a sudo, y no se comprueba ninguna más hasta que la persona lo
// destrabe (`destrabar`, canal `sudo:destrabar`). Destrabar no borra los fallos: el tope de `VENTANA_MS` corre igual, así que pam_faillock ya
// se olvidó de los de antes. `trabar` es para el que corre el comando (sudo-pedidos.ts), que llama a sudo otra vez.
//
// Tope: `MAX_FALLOS` cada `VENTANA_MS`, en disco (reiniciar el motor no lo pone en cero) y anotado ANTES de comprobar; de a un intento.
// El tiempo se cuenta desde que prendió la máquina (`relojReal`) y no con la hora: adelantarla o atrasarla no regala intentos ni deja el
// tope trabado. Un fallo de antes de reiniciar la máquina cuenta como hecho al prenderla: no se sabe cuánto pasó, y así nunca vence antes.
// La contraseña va sólo por stdin: nunca en argumentos, entorno, registros ni errores (los de acá son motivos fijos). No se guarda.
// En Windows no hay con qué: `sin-sudo`. En otra máquina (`destino`, la del panel de sudo) corre lo mismo por ssh: allá una contraseña mala
// tampoco llega a sudo, y cuenta en este mismo tope. Lo prueba tests/clave-pc.test.ts, con un sudo y un unix_chkpwd de mentira.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const MAX_FALLOS = 2;
export const VENTANA_MS = 15 * 60_000;

/** `mal`: con `quedan` intentos. `tope`: hay que esperar `minutos`. `trabado`: sudo no aceptó una que era la del usuario; con `recien`, ésta. `sin-clave`: sudo no pide contraseña. `sin-sudo`: no hay con qué comprobarla (Windows, sin sudo o sin permiso de usarlo). `vacia`: no se escribió ninguna. */
export type ResultadoClave =
  | { ok: true }
  | { ok: false; motivo: "mal"; quedan: number; minutos: number }
  | { ok: false; motivo: "tope"; minutos: number }
  | { ok: false; motivo: "trabado"; recien?: true }
  | { ok: false; motivo: "en-curso" | "sin-clave" | "sin-sudo" | "fallo" | "vacia" };

/** Un momento, sin la hora: qué encendido de la máquina es y cuánto llevaba prendida (cuenta también lo suspendida). */
export type Instante = { arranque: string; ms: number };

/** El de esta máquina. Cambiar la hora no lo mueve. */
export function relojReal(): Instante {
  let arranque = "?";
  try {
    arranque = readFileSync("/proc/sys/kernel/random/boot_id", "utf8").trim() || "?";
  } catch {}
  return { arranque, ms: Math.floor(os.uptime() * 1000) };
}

export type DepClave = {
  /** Dónde se anotan los fallos. */
  archivo: string;
  /** Rutas absolutas (un PATH ajeno no cambia qué se corre); `null`: no está. */
  sudo: string | null;
  chkpwd: string | null;
  usuario: string;
  /** Sin esto, `relojReal`. */
  reloj?: () => Instante;
  /** Lo que se espera a cada programa. */
  topeMs: number;
};

/** Otra máquina, por ssh (las de `maquinas-sudo.json`). Sin destino, esta. */
export type DestinoClave = { ssh: string; host: string };

/** Lo que se corre allá. Sin comillas simples adentro: va entero entre ellas, así lo entiende cualquier shell de entrada. */
const REMOTO = {
  noPide: "LC_ALL=C LANG=C /usr/bin/sudo -k -n -v",
  chkpwd: `sh -c 'for p in ${["/usr/bin/unix_chkpwd", "/usr/sbin/unix_chkpwd", "/sbin/unix_chkpwd"].join(" ")}; do [ -x "$p" ] && exec "$p" "$(id -un)" nonull; done; exit 97'`,
  sudo: "LC_ALL=C LANG=C /usr/bin/sudo -k -S -v -p ''",
} as const;

const primero = (rutas: string[]) => rutas.find((r) => existsSync(r)) ?? null;

/** Los de esta máquina; `null` los dos en Windows. */
export function programasDeClave(plat: NodeJS.Platform = process.platform): Pick<DepClave, "sudo" | "chkpwd"> {
  if (plat !== "linux") return { sudo: null, chkpwd: null };
  return { sudo: primero(["/usr/bin/sudo", "/bin/sudo"]), chkpwd: primero(["/usr/bin/unix_chkpwd", "/usr/sbin/unix_chkpwd", "/sbin/unix_chkpwd"]) };
}

/** Lo que dice sudo cuando no es cuestión de contraseña: este usuario no puede, o sudo no puede correr acá. */
export const SIN_PERMISO = /may not run|not allowed|not in the sudoers|no new privileges|setuid root|owned by uid 0/i;

/** Corre `bin` con `entrada` por stdin: su código (`null` si no arrancó o no terminó a tiempo). Su salida no sale de acá. */
function correr(bin: string, args: string[], entrada: string, topeMs: number, env: NodeJS.ProcessEnv = { PATH: "/usr/bin:/bin", LC_ALL: "C", LANG: "C" }): Promise<{ codigo: number | null; sinPermiso: boolean }> {
  return new Promise((listo) => {
    let err = "";
    let hecho = false;
    const fin = (codigo: number | null) => {
      if (hecho) return;
      hecho = true;
      clearTimeout(reloj);
      listo({ codigo, sinPermiso: SIN_PERMISO.test(err) });
    };
    const p = spawn(bin, args, { windowsHide: true, stdio: ["pipe", "ignore", "pipe"], env });
    const reloj = setTimeout(() => (p.kill("SIGKILL"), fin(null)), topeMs);
    p.stderr.setEncoding("utf8").on("data", (d: string) => (err = (err + d).slice(-4000)));
    p.on("error", () => fin(null));
    p.on("close", (c) => fin(c));
    p.stdin.on("error", () => {});
    p.stdin.end(entrada);
  });
}

type Anotado = { fallos: number[]; trabado: boolean };

export function crearClavePc(d: DepClave) {
  let ocupado = false;
  /** Sudo rechazó una y todavía no está en disco (se estaba comprobando otra): lo que ésta anote no lo borra. */
  let rechazada = false;
  /** Los fallos sin contar el intento que se está comprobando, que ya está en disco y todavía no se sabe si es malo. `vuelta` cambia con él. */
  let sinElDeAhora: number[] | null = null;
  let vuelta = 0;
  const enPrueba = (lista: number[] | null) => {
    sinElDeAhora = lista;
    vuelta++;
  };
  const reloj = d.reloj ?? relojReal;

  /** Uno de los tres pasos, acá o en `destino`. ssh necesita el entorno de la persona (su agente y su carpeta). */
  function paso(cual: keyof typeof REMOTO, entrada: string, destino?: DestinoClave) {
    if (destino) return correr(destino.ssh, ["-T", "-o", "BatchMode=yes", destino.host, REMOTO[cual]], entrada, d.topeMs, { ...process.env, LC_ALL: "C", LANG: "C" });
    if (cual === "chkpwd") return correr(d.chkpwd!, [d.usuario, "nonull"], entrada, d.topeMs);
    return correr(d.sudo!, cual === "noPide" ? ["-k", "-n", "-v"] : ["-k", "-S", "-v"], entrada, d.topeMs);
  }

  /** Los fallos que todavía cuentan, en ms de este encendido, y si quedó trabado. Un archivo ilegible cuenta como el tope: no se sabe cuántos hubo. */
  async function leer(): Promise<Anotado> {
    const { arranque, ms } = reloj();
    let t: string;
    try {
      t = await readFile(d.archivo, "utf8");
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "ENOENT" ? { fallos: [], trabado: rechazada } : { fallos: Array(MAX_FALLOS).fill(ms), trabado: rechazada };
    }
    let guardados: number[];
    let trabado = rechazada;
    let bien = false;
    try {
      const j = JSON.parse(t) as { version?: unknown; arranque?: unknown; fallos?: unknown; trabado?: unknown };
      if (j?.trabado === true) trabado = true;
      if (!Array.isArray(j?.fallos) || !j.fallos.every((x) => typeof x === "number" && Number.isFinite(x))) throw new Error("forma");
      const lista = j.fallos as number[];
      if (j.version === 2 && typeof j.arranque === "string") {
        bien = j.arranque === arranque && lista.every((x) => x <= ms);
        guardados = j.arranque === arranque ? lista.map((x) => Math.min(x, ms)) : lista.map(() => 0);
      } else if (j.version === 1) guardados = lista.map(() => ms); // con la hora del sistema: no se sabe cuánto pasó
      else throw new Error("version");
    } catch {
      guardados = Array(MAX_FALLOS).fill(ms);
    }
    // Lo que hubo que corregir se guarda ya: corregido sólo al leer, un momento futuro sería «recién» en cada lectura y no vencería nunca.
    if (!bien) await anotar(guardados, trabado).catch(() => {});
    return { fallos: guardados.filter((x) => ms - x < VENTANA_MS), trabado };
  }
  /** Los que cuentan, vistos desde afuera: con una comprobación andando, los de antes de ella. */
  async function vigentes(): Promise<Anotado> {
    for (;;) {
      const antes = vuelta;
      const { ms } = reloj();
      const r = sinElDeAhora ? { fallos: sinElDeAhora.filter((x) => ms - x < VENTANA_MS), trabado: rechazada } : await leer();
      if (antes === vuelta) return r;
    }
  }
  const topeDesdeAhora = (): number[] => Array(MAX_FALLOS).fill(reloj().ms);
  async function anotar(fallos: number[], trabado = false): Promise<void> {
    if (rechazada) [fallos, trabado] = [topeDesdeAhora(), true];
    await mkdir(path.dirname(d.archivo), { recursive: true });
    const tmp = `${d.archivo}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ version: 2, arranque: reloj().arranque, fallos, ...(trabado ? { trabado } : {}) }) + "\n", { mode: 0o600 });
    await rename(tmp, d.archivo);
  }
  const anotarRechazo = () => anotar([], true).then(() => void (rechazada = false), () => {});
  const faltan = (lista: number[]) => Math.max(1, Math.ceil((Math.min(...lista) + VENTANA_MS - reloj().ms) / 60_000));

  /** ¿Se puede comprobar una contraseña acá? `null` si sí. No gasta intentos ni manda ninguna. */
  async function impedimento(destino?: DestinoClave): Promise<Exclude<ResultadoClave, { ok: true }> | null> {
    if (!destino && (!d.sudo || !d.chkpwd)) return { ok: false, motivo: "sin-sudo" };
    const { fallos, trabado } = await vigentes();
    if (trabado) return { ok: false, motivo: "trabado" };
    if (fallos.length >= MAX_FALLOS) return { ok: false, motivo: "tope", minutos: faltan(fallos) };
    const r = await paso("noPide", "", destino);
    if (r.codigo === 0) return { ok: false, motivo: "sin-clave" };
    return r.codigo !== null && !r.sinPermiso ? null : { ok: false, motivo: "sin-sudo" };
  }

  async function intentar(clave: string, destino?: DestinoClave): Promise<ResultadoClave> {
    // Una vacía no es un intento: no se corre nada ni se anota.
    if (!clave) return { ok: false, motivo: "vacia" };
    const no = await impedimento(destino);
    if (no) return no;
    // Una contraseña no lleva saltos ni NUL: con uno, lo que lee cada programa no es lo mismo que se escribió.
    const mala = clave.length > 400 || /[\n\r\0]/.test(clave);
    const antes = (await leer()).fallos;
    enPrueba(antes);
    // Se anota antes de probar: si el motor se cae en el medio, ese intento cuenta.
    await anotar([...antes, reloj().ms]);
    const chk = mala ? { codigo: 7 } : await paso("chkpwd", `${clave}\0`, destino);
    if (chk.codigo === 7) {
      const ahora = [...antes, reloj().ms];
      await anotar(ahora);
      return { ok: false, motivo: "mal", quedan: Math.max(0, MAX_FALLOS - ahora.length), minutos: faltan(ahora) };
    }
    if (chk.codigo !== 0) {
      // `unix_chkpwd` no pudo decir nada: no fue un fallo.
      await anotar(antes);
      return { ok: false, motivo: "fallo" };
    }
    // Trabado antes de llamar a sudo: si el motor se cae en el medio, o sudo no contesta, no se prueba otra.
    await anotar(topeDesdeAhora(), true);
    if (rechazada) return { ok: false, motivo: "trabado" };
    if ((await paso("sudo", `${clave}\n`, destino)).codigo === 0) {
      await anotar(antes);
      return { ok: true };
    }
    await anotar(topeDesdeAhora(), true);
    return { ok: false, motivo: "trabado", recien: true };
  }

  return {
    impedimento,
    /** Los minutos que faltan si está frenado; `null` si se puede probar una contraseña. No corre ningún programa. */
    async frenado(): Promise<number | null> {
      const { fallos } = await vigentes();
      return fallos.length >= MAX_FALLOS ? faltan(fallos) : null;
    },
    /** ¿Hay que destrabarlo a mano? No corre ningún programa. */
    trabado: async (): Promise<boolean> => (await vigentes()).trabado,
    /** Sudo no aceptó la contraseña al correr un comando, después de que acá dio bien. */
    async trabar(): Promise<void> {
      rechazada = true;
      if (!ocupado) await anotarRechazo();
    },
    /** Lo pide la persona. Los minutos que faltan para poder probar otra (`null`: ya); `ok: false` si se está comprobando una o no se pudo anotar. */
    async destrabar(): Promise<{ ok: true; minutos: number | null } | { ok: false }> {
      if (ocupado) return { ok: false };
      ocupado = true;
      const antes = rechazada;
      try {
        const { fallos } = await leer();
        rechazada = false;
        await anotar(fallos);
        return { ok: true, minutos: fallos.length >= MAX_FALLOS ? faltan(fallos) : null };
      } catch {
        rechazada = antes;
        return { ok: false };
      } finally {
        ocupado = false;
      }
    },
    /** Comprueba la contraseña, acá o en `destino`. Nunca rechaza ni nombra la contraseña. */
    async comprobar(clave: string, destino?: DestinoClave): Promise<ResultadoClave> {
      if (ocupado) return { ok: false, motivo: "en-curso" };
      ocupado = true;
      try {
        return await intentar(clave, destino);
      } catch {
        // No se pudo anotar el intento (disco lleno, permisos): sin cuenta no hay tope, así que no se comprueba.
        return { ok: false, motivo: "fallo" };
      } finally {
        // Lo rechazado mientras tanto queda en disco aunque ésta haya salido bien.
        if (rechazada) await anotarRechazo();
        enPrueba(null);
        ocupado = false;
      }
    },
  };
}
export type ClavePc = ReturnType<typeof crearClavePc>;

/** La de esta máquina. */
export const clavePcReal = (estado: string): ClavePc =>
  crearClavePc({ archivo: path.join(estado, "clave-celular.json"), ...programasDeClave(), usuario: os.userInfo().username, topeMs: 20_000 });
