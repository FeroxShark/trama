// La contraseña de la PC para actualizar desde el celular (electron/clave-pc.ts), con un sudo y un unix_chkpwd de mentira: una mala nunca
// llega a sudo (cada una le anota dos fallos a pam_faillock), el tope queda en disco y se corta antes de comprobar, y no se filtra.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { crearClavePc, programasDeClave, VENTANA_MS } from "../electron/clave-pc.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-clave-"));
after(() => rmSync(tmp, { recursive: true, force: true }));
const casa = path.join(tmp, "casa");
mkdirSync(casa, { recursive: true });
Object.assign(process.env, { HOME: casa, HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "s"), CLAUDE_CONFIG_DIR: path.join(tmp, "c"), PA_STATE: path.join(tmp, "pa"), HILOS_HISTORIAL: "0", HILOS_PRUEBA: "1" });
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];

const BUENA = "la-buena-ñ 1";
let n = 0;
/** Una máquina de mentira: `visto` junta cada llamada con sus argumentos, su entorno y si trajo la contraseña por stdin. */
function maquina(o: { sinClave?: boolean; sinPermiso?: boolean } = {}) {
  const d = path.join(tmp, `m${++n}`);
  mkdirSync(d);
  const visto = path.join(d, "visto");
  writeFileSync(visto, "");
  const guion = (nombre: string, cuerpo: string) => {
    const f = path.join(d, nombre);
    writeFileSync(f, `#!/bin/sh\necho "${nombre} $* | $(env | tr '\\n' ' ')" >> '${visto}'\n${cuerpo}\n`);
    chmodSync(f, 0o755);
    return f;
  };
  const sudo = guion("sudo", `case "$*" in *-n*) ${o.sinClave ? "exit 0" : "echo 'sudo: a password is required' >&2; exit 1"};; esac
read -r c; [ "$c" = '${BUENA}' ] || { echo MALA-EN-SUDO >> '${visto}'; exit 1; }\nexit ${o.sinPermiso ? 1 : 0}`);
  const chkpwd = guion("chkpwd", `c=$(tr -d '\\0'); [ "$c" = '${BUENA}' ] && exit 0; exit 7`);
  let reloj = 1_800_000_000_000;
  const archivo = path.join(d, "estado", "clave.json");
  const nueva = () => crearClavePc({ archivo, sudo, chkpwd, usuario: "ana", ahora: () => reloj, topeMs: 10_000 });
  return { nueva, archivo, pasar: (ms: number) => void (reloj += ms), visto: () => readFileSync(visto, "utf8").trim().split("\n").filter(Boolean) };
}

test("la buena pasa por stdin (ni argumentos ni entorno), con -k y sin dejar nada anotado", async () => {
  const m = maquina();
  assert.equal(await m.nueva().impedimento(), null);
  assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: true });
  const v = m.visto();
  assert.ok(!v.join("\n").includes(BUENA), "no está en argumentos ni en el entorno");
  assert.match(v.at(-1)!, /^sudo -k -S -p {2}-v \|/);
  assert.deepEqual(JSON.parse(readFileSync(m.archivo, "utf8")), { version: 1, fallos: [] });
});

test("dos malas cortan 15 min, contadas en disco (otro motor también), y ninguna llega a sudo", async () => {
  const m = maquina();
  assert.deepEqual(await m.nueva().comprobar("mala"), { ok: false, motivo: "mal", quedan: 1, minutos: 15 });
  m.pasar(60_000);
  assert.deepEqual(await m.nueva().comprobar(`${BUENA}\n${BUENA}`), { ok: false, motivo: "mal", quedan: 0, minutos: 14 }, "con un salto de línea no vale");
  const antes = m.visto().length;
  // Con otra instancia (el motor se reinició) sigue cortado, y ni la buena corre nada.
  assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: false, motivo: "tope", minutos: 14 });
  assert.equal(m.visto().length, antes, "se corta antes de llamar a nadie");
  assert.ok(!m.visto().some((l) => l.includes("MALA-EN-SUDO") || /^sudo .*-S/.test(l)), "sudo no vio ninguna mala");
  m.pasar(VENTANA_MS - 60_000 + 1);
  assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: true }, "la primera ya venció");
  writeFileSync(m.archivo, "{roto");
  assert.equal(((await m.nueva().comprobar(BUENA)) as { motivo: string }).motivo, "tope", "un archivo roto no regala intentos");
});

test("de a un intento; sin contraseña en sudo, sin permiso, en Windows o sin los programas no se puede", async () => {
  const m = maquina();
  const c = m.nueva();
  const dos = await Promise.all([c.comprobar("mala"), c.comprobar(BUENA)]);
  assert.deepEqual([(dos[0] as { motivo: string }).motivo, dos[1]], ["mal", { ok: false, motivo: "en-curso" }]);
  const libre = maquina({ sinClave: true });
  assert.deepEqual(await libre.nueva().impedimento(), { ok: false, motivo: "sin-clave" });
  assert.deepEqual(await libre.nueva().comprobar("cualquiera"), { ok: false, motivo: "sin-clave" });
  assert.deepEqual(await maquina({ sinPermiso: true }).nueva().comprobar(BUENA), { ok: false, motivo: "sin-sudo" });
  assert.deepEqual(programasDeClave("win32"), { sudo: null, chkpwd: null });
  const sin = crearClavePc({ archivo: path.join(tmp, "x.json"), sudo: null, chkpwd: null, usuario: "ana", ahora: Date.now, topeMs: 1000 });
  assert.deepEqual(await sin.comprobar(BUENA), { ok: false, motivo: "sin-sudo" });
});

test("trama:actualizar por la tailnet: sin la contraseña buena no llega a instalar; la página vieja recibe un motivo; la PC, igual que siempre", async () => {
  const nucleo = await import("../electron/nucleo.ts");
  nucleo.armarNucleo();
  const eventos: string[] = [];
  const soltar = nucleo.escuchar((c, d) => void eventos.push(JSON.stringify([c, d])));
  const m = maquina();
  nucleo.ponerClavePc(m.nueva());
  const cel = (...args: unknown[]) => nucleo.llamarRemoto("trama:actualizar", args, "cel", "100.64.0.9", { tailnet: true }) as Promise<{ ok: boolean; error: string; falta?: string }>;
  try {
    const vieja = await cel("ya");
    assert.deepEqual([vieja.ok, vieja.falta], [false, undefined]);
    assert.match(vieja.error, /versión anterior de Trama: recargala/);
    const pide = await cel("ya", "");
    assert.deepEqual([pide.ok, pide.falta], [false, "clave"]);
    const mala = await cel("ya", "mala-XYZ");
    assert.deepEqual([mala.ok, mala.falta], [false, "clave"]);
    assert.match(mala.error, /main\.claveMal/);
    // Lo que contesta la actualización misma (acá no hay checkout): sólo se llega con la buena, o desde la PC, que no pide nada.
    const pc = (await new Map(nucleo.manejadoresAnotados()).get("trama:actualizar")!({ sender: {} }, "ya")) as { error: string };
    const buena = await cel("ya", BUENA);
    assert.equal(buena.error, pc.error);
    assert.doesNotMatch(buena.error, /main\.clave/);
    const todo = eventos.join("\n") + JSON.stringify([vieja, pide, mala, buena]);
    assert.ok(!todo.includes("mala-XYZ") && !todo.includes(BUENA));
    assert.deepEqual(nucleo.redactarArgsRpc("trama:actualizar", ["ya", BUENA]), ["[redactado]"]);
  } finally {
    soltar();
    nucleo.ponerClavePc(null);
  }
});
