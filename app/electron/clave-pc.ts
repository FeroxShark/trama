// La contraseña del usuario de la PC, para confirmar desde el celular algo delicado (hoy, actualizar Trama: nucleo.ts `trama:actualizar`).
// El celular entra por la identidad de Tailscale; quien lo agarra desbloqueado también. Por eso se pide la contraseña y se comprueba acá,
// en el mismo pedido que hace la cosa: el celular nunca dice «ya confirmé».
//
// Cómo se comprueba, en este orden:
//   1. `sudo -k -n -v`: si sale 0, esta máquina no pide contraseña y no hay nada que comprobar: desde el celular no se puede.
//   2. `unix_chkpwd <usuario>`: el programa con que pam_unix mira la contraseña propia. Una mala termina acá.
//   3. `sudo -k -S -v`: sólo con una que ya pasó el 2. Con `-k` no queda sudo abierto después.
// El 2 está por pam_faillock (3 fallos = 10 min sin sudo y sin desbloquear la pantalla): `sudo -S` con una contraseña mala y el stdin
// cerrado anota DOS fallos (el de la contraseña y el del segundo intento que se queda sin leer nada; medido con sudo 1.9.16 en un
// contenedor), así que dos errores desde el celular bloqueaban la cuenta. `unix_chkpwd` no anota ninguno. Sin él no se comprueba nada.
//
// Tope: `MAX_FALLOS` cada `VENTANA_MS`, en disco (reiniciar el motor no lo pone en cero) y anotado ANTES de comprobar; de a un intento.
// La contraseña va sólo por stdin: nunca en argumentos, entorno, registros ni errores (los de acá son motivos fijos). No se guarda.
// En Windows no hay con qué: `sin-sudo`. Lo prueba tests/clave-pc.test.ts, con un sudo y un unix_chkpwd de mentira.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const MAX_FALLOS = 2;
export const VENTANA_MS = 15 * 60_000;

/** `mal`: con `quedan` intentos. `tope`: hay que esperar `minutos`. `sin-clave`: sudo no pide contraseña. `sin-sudo`: no hay con qué comprobarla (Windows, sin sudo o sin permiso de usarlo). */
export type ResultadoClave =
  | { ok: true }
  | { ok: false; motivo: "mal"; quedan: number; minutos: number }
  | { ok: false; motivo: "tope"; minutos: number }
  | { ok: false; motivo: "en-curso" | "sin-clave" | "sin-sudo" | "fallo" };

export type DepClave = {
  /** Dónde se anotan los fallos. */
  archivo: string;
  /** Rutas absolutas (un PATH ajeno no cambia qué se corre); `null`: no está. */
  sudo: string | null;
  chkpwd: string | null;
  usuario: string;
  ahora: () => number;
  /** Lo que se espera a cada programa. */
  topeMs: number;
};

const primero = (rutas: string[]) => rutas.find((r) => existsSync(r)) ?? null;

/** Los de esta máquina; `null` los dos en Windows. */
export function programasDeClave(plat: NodeJS.Platform = process.platform): Pick<DepClave, "sudo" | "chkpwd"> {
  if (plat !== "linux") return { sudo: null, chkpwd: null };
  return { sudo: primero(["/usr/bin/sudo", "/bin/sudo"]), chkpwd: primero(["/usr/bin/unix_chkpwd", "/usr/sbin/unix_chkpwd", "/sbin/unix_chkpwd"]) };
}

/** Corre `bin` con `entrada` por stdin: su código (`null` si no arrancó o no terminó a tiempo). Su salida no sale de acá. */
function correr(bin: string, args: string[], entrada: string, topeMs: number): Promise<{ codigo: number | null; pideClave: boolean }> {
  return new Promise((listo) => {
    let err = "";
    let hecho = false;
    const fin = (codigo: number | null) => {
      if (hecho) return;
      hecho = true;
      clearTimeout(reloj);
      listo({ codigo, pideClave: /password is required/i.test(err) });
    };
    const p = spawn(bin, args, { windowsHide: true, stdio: ["pipe", "ignore", "pipe"], env: { PATH: "/usr/bin:/bin", LC_ALL: "C", LANG: "C" } });
    const reloj = setTimeout(() => (p.kill("SIGKILL"), fin(null)), topeMs);
    p.stderr.setEncoding("utf8").on("data", (d: string) => (err = (err + d).slice(-4000)));
    p.on("error", () => fin(null));
    p.on("close", (c) => fin(c));
    p.stdin.on("error", () => {});
    p.stdin.end(entrada);
  });
}

export function crearClavePc(d: DepClave) {
  let ocupado = false;

  /** Los fallos que todavía cuentan. Un archivo ilegible cuenta como el tope: no se sabe cuántos hubo. */
  async function fallos(): Promise<number[]> {
    const ahora = d.ahora();
    let t: string;
    try {
      t = await readFile(d.archivo, "utf8");
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === "ENOENT" ? [] : Array(MAX_FALLOS).fill(ahora);
    }
    try {
      const j = JSON.parse(t) as { version?: unknown; fallos?: unknown };
      if (j?.version !== 1 || !Array.isArray(j.fallos) || !j.fallos.every((x) => typeof x === "number" && Number.isFinite(x))) throw new Error("forma");
      // Una hora del futuro (cambió el reloj) vale como recién: ni se olvida ni bloquea de más.
      return (j.fallos as number[]).map((x) => Math.min(x, ahora)).filter((x) => ahora - x < VENTANA_MS);
    } catch {
      const llenos = Array(MAX_FALLOS).fill(ahora);
      await anotar(llenos).catch(() => {});
      return llenos;
    }
  }
  async function anotar(lista: number[]): Promise<void> {
    await mkdir(path.dirname(d.archivo), { recursive: true });
    const tmp = `${d.archivo}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify({ version: 1, fallos: lista }) + "\n", { mode: 0o600 });
    await rename(tmp, d.archivo);
  }
  const faltan = (lista: number[]) => Math.max(1, Math.ceil((Math.min(...lista) + VENTANA_MS - d.ahora()) / 60_000));

  /** ¿Se puede comprobar una contraseña acá? `null` si sí. No gasta intentos ni manda ninguna. */
  async function impedimento(): Promise<Exclude<ResultadoClave, { ok: true }> | null> {
    if (!d.sudo || !d.chkpwd) return { ok: false, motivo: "sin-sudo" };
    const lista = await fallos();
    if (lista.length >= MAX_FALLOS) return { ok: false, motivo: "tope", minutos: faltan(lista) };
    const r = await correr(d.sudo, ["-k", "-n", "-v"], "", d.topeMs);
    if (r.codigo === 0) return { ok: false, motivo: "sin-clave" };
    return r.codigo !== null && r.pideClave ? null : { ok: false, motivo: "sin-sudo" };
  }

  async function intentar(clave: string): Promise<ResultadoClave> {
    const no = await impedimento();
    if (no) return no;
    // Una contraseña no lleva saltos ni NUL: con uno, lo que lee cada programa no es lo mismo que se escribió.
    const mala = !clave || clave.length > 400 || /[\n\r\0]/.test(clave);
    const antes = await fallos();
    // Se anota antes de probar: si el motor se cae en el medio, ese intento cuenta.
    await anotar([...antes, d.ahora()]);
    const chk = mala ? { codigo: 7 } : await correr(d.chkpwd!, [d.usuario, "nonull"], `${clave}\0`, d.topeMs);
    if (chk.codigo === 7) {
      const ahora = [...antes, d.ahora()];
      await anotar(ahora);
      return { ok: false, motivo: "mal", quedan: Math.max(0, MAX_FALLOS - ahora.length), minutos: faltan(ahora) };
    }
    const sudo = chk.codigo === 0 ? await correr(d.sudo!, ["-k", "-S", "-p", "", "-v"], `${clave}\n`, d.topeMs) : null;
    // La contraseña era buena, o el programa no pudo decir nada: no fue un fallo de la persona.
    await anotar(antes);
    if (sudo?.codigo === 0) return { ok: true };
    return { ok: false, motivo: sudo && sudo.codigo !== null ? "sin-sudo" : "fallo" };
  }

  return {
    impedimento,
    /** Comprueba la contraseña. Nunca rechaza ni nombra la contraseña. */
    async comprobar(clave: string): Promise<ResultadoClave> {
      if (ocupado) return { ok: false, motivo: "en-curso" };
      ocupado = true;
      try {
        return await intentar(clave);
      } catch {
        // No se pudo anotar el intento (disco lleno, permisos): sin cuenta no hay tope, así que no se comprueba.
        return { ok: false, motivo: "fallo" };
      } finally {
        ocupado = false;
      }
    },
  };
}
export type ClavePc = ReturnType<typeof crearClavePc>;

/** La de esta máquina. */
export const clavePcReal = (estado: string): ClavePc =>
  crearClavePc({ archivo: path.join(estado, "clave-celular.json"), ...programasDeClave(), usuario: os.userInfo().username, ahora: Date.now, topeMs: 20_000 });
