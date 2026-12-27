// La contraseña de la PC para actualizar desde el celular (electron/clave-pc.ts), con un sudo y un unix_chkpwd de mentira: una mala nunca
// llega a sudo (cada una le anota dos fallos a pam_faillock), el tope queda en disco y se corta antes de comprobar, y no se filtra.
import { after, mock } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { registerHooks } from "node:module";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { crearClavePc, programasDeClave, relojReal, VENTANA_MS, type Instante } from "../electron/clave-pc.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("trama-clave-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const casa = path.join(tmp, "casa");
mkdirSync(casa, { recursive: true });
Object.assign(process.env, { HOME: casa, HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "s"), CLAUDE_CONFIG_DIR: path.join(tmp, "c"), PA_STATE: path.join(tmp, "pa"), HILOS_HISTORIAL: "0", HILOS_PRUEBA: "1" });
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];

const BUENA = "la-buena-ñ 1";
let n = 0;
/** Una máquina de mentira: `visto` junta cada llamada con sus argumentos, su entorno y si trajo la contraseña por stdin. */
function maquina(o: { sinClave?: boolean; sinPermiso?: boolean; /** Un archivo sin el que `unix_chkpwd` no contesta. */ espera?: string; /** Lo que dice `sudo -n` y con qué código sale. */ dice?: string; codigo?: number; /** Lo que hace sudo al recibir la contraseña, con `$ARCHIVO`. */ enSudo?: string; /** El reloj de verdad y no el de mentira. */ relojDeVerdad?: boolean } = {}) {
  const d = path.join(tmp, `m${++n}`);
  mkdirSync(d);
  const archivo = path.join(d, "estado", "clave.json");
  const visto = path.join(d, "visto");
  writeFileSync(visto, "");
  const guion = (nombre: string, cuerpo: string) => {
    const f = path.join(d, nombre);
    writeFileSync(f, `#!/bin/sh\necho "${nombre} $* | $(env | tr '\\n' ' ')" >> '${visto}'\n${cuerpo}\n`);
    chmodSync(f, 0o755);
    return f;
  };
  const sudo = guion("sudo", `case "$*" in *-n*) ${o.sinClave ? "exit 0" : `echo '${o.dice ?? "sudo: a password is required"}' >&2; exit ${o.codigo ?? 1}`};; esac
read -r c; [ "$c" = '${BUENA}' ] || { echo MALA-EN-SUDO >> '${visto}'; exit 1; }\nARCHIVO='${archivo}'; ${o.enSudo ?? ":"}\nexit ${o.sinPermiso ? 1 : 0}`);
  const chkpwd = guion("chkpwd", `${o.espera ? `while [ ! -e '${o.espera}' ]; do sleep 0.02; done; ` : ""}c=$(tr -d '\\0'); [ "$c" = '${BUENA}' ] && exit 0; exit 7`);
  let ahora: Instante = { arranque: "uno", ms: 3_600_000 };
  const nueva = () => crearClavePc({ archivo, sudo, chkpwd, usuario: "ana", ...(o.relojDeVerdad ? {} : { reloj: () => ahora }), topeMs: 10_000 });
  return { nueva, archivo, pasar: (ms: number) => void (ahora = { ...ahora, ms: ahora.ms + ms }), poner: (i: Instante) => void (ahora = i), guardado: () => JSON.parse(readFileSync(archivo, "utf8")) as { version: number; arranque: string; fallos: number[] }, visto: () => readFileSync(visto, "utf8").trim().split("\n").filter(Boolean) };
}

test("la buena pasa por stdin (ni argumentos ni entorno), con -k y sin dejar nada anotado", async () => {
  const m = maquina();
  assert.equal(await m.nueva().impedimento(), null);
  assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: true });
  const v = m.visto();
  assert.ok(!v.join("\n").includes(BUENA), "no está en argumentos ni en el entorno");
  assert.match(v.at(-1)!, /^sudo -k -S -v \|/);
  assert.deepEqual(m.guardado(), { version: 2, arranque: "uno", fallos: [] });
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

const motivo = async (r: Promise<unknown>) => ((await r) as { motivo?: string }).motivo ?? "ok";

test("cambiar la hora de la máquina, para adelante o para atrás, no da intentos de más ni deja el tope trabado", async () => {
  const m = maquina({ relojDeVerdad: true });
  const real = Date.now();
  let corrido = 86_400_000;
  const hora = mock.method(Date, "now", () => real + corrido);
  try {
    // Dos fallos con la hora un día adelantada; después se corrige, y después se atrasa y se vuelve a adelantar.
    for (const _ of [1, 2]) assert.equal(await motivo(m.nueva().comprobar("mala")), "mal");
    for (corrido of [0, -86_400_000, 86_400_000, 30 * 86_400_000]) {
      assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: false, motivo: "tope", minutos: 15 }, `hora corrida ${corrido}`);
    }
  } finally {
    hora.mock.restore();
  }
  const { arranque, ms } = relojReal();
  assert.deepEqual([m.guardado().arranque, m.guardado().fallos.every((x) => x <= ms)], [arranque, true]);
});

test("un fallo anotado en el futuro se corrige en disco una sola vez y vence a los 15 min; el de antes de reiniciar, a los 15 de prendida", async () => {
  const m = maquina();
  await m.nueva().comprobar("mala");
  await m.nueva().comprobar("mala");
  m.poner({ arranque: "uno", ms: 1_000_000 });
  assert.equal(await motivo(m.nueva().comprobar(BUENA)), "tope");
  assert.deepEqual(m.guardado().fallos, [1_000_000, 1_000_000], "queda guardado con el momento corregido");
  m.pasar(VENTANA_MS - 1);
  assert.equal(await motivo(m.nueva().comprobar(BUENA)), "tope");
  m.pasar(1);
  assert.equal(await motivo(m.nueva().comprobar(BUENA)), "ok");

  for (const _ of [1, 2]) await m.nueva().comprobar("mala");
  m.poner({ arranque: "dos", ms: 60_000 });
  assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: false, motivo: "tope", minutos: 14 }, "reiniciar no da intentos");
  m.poner({ arranque: "dos", ms: VENTANA_MS });
  assert.equal(await motivo(m.nueva().comprobar(BUENA)), "ok");

  // El archivo de antes llevaba la hora del sistema: esos fallos cuentan desde ahora, y también vencen.
  writeFileSync(m.archivo, JSON.stringify({ version: 1, fallos: [9e15, 9e15] }));
  assert.equal(await motivo(m.nueva().comprobar(BUENA)), "tope");
  m.pasar(VENTANA_MS);
  assert.equal(await motivo(m.nueva().comprobar(BUENA)), "ok");
});

test("sudo de siempre, sudo-rs o uno que diga otra cosa: decide el código de salida; sólo «no puede» corta antes de pedirla", async () => {
  for (const dice of ["sudo: a password is required", "sudo: interactive authentication is required", "sudo-rs: algo que todavía no existe", ""]) {
    const m = maquina({ dice });
    assert.equal(await m.nueva().impedimento(), null, dice);
    assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: true }, dice);
    assert.equal(await motivo(m.nueva().comprobar("mala")), "mal", dice);
  }
  assert.equal(await motivo(maquina({ dice: "sudo: interactive authentication is required", codigo: 0 }).nueva().impedimento()), "sin-clave", "con 0 no pide nada, diga lo que diga");
  for (const dice of ["Sorry, user ana may not run sudo on pc.", "ana is not in the sudoers file.", 'sudo: The "no new privileges" flag is set'])
    assert.equal(await motivo(maquina({ dice }).nueva().impedimento()), "sin-sudo", dice);
  // Uno que no puede y lo dice de una forma que no se conoce: se entera al final, y no se instala nada.
  assert.equal(await motivo(maquina({ dice: "otra forma", sinPermiso: true }).nueva().comprobar(BUENA)), "trabado");
});

test("de a un intento; sin contraseña en sudo, sin permiso, en Windows o sin los programas no se puede", async () => {
  const m = maquina();
  const c = m.nueva();
  const dos = await Promise.all([c.comprobar("mala"), c.comprobar(BUENA)]);
  assert.deepEqual([(dos[0] as { motivo: string }).motivo, dos[1]], ["mal", { ok: false, motivo: "en-curso" }]);
  const libre = maquina({ sinClave: true });
  assert.deepEqual(await libre.nueva().impedimento(), { ok: false, motivo: "sin-clave" });
  assert.deepEqual(await libre.nueva().comprobar("cualquiera"), { ok: false, motivo: "sin-clave" });
  assert.deepEqual(await maquina({ sinPermiso: true }).nueva().comprobar(BUENA), { ok: false, motivo: "trabado", recien: true });
  assert.deepEqual(programasDeClave("win32"), { sudo: null, chkpwd: null });
  const sin = crearClavePc({ archivo: path.join(tmp, "x.json"), sudo: null, chkpwd: null, usuario: "ana", topeMs: 1000 });
  assert.deepEqual(await sin.comprobar(BUENA), { ok: false, motivo: "sin-sudo" });
});

/** Lo que llegó a `sudo -S`: cada una mala son hasta dos fallos en pam_faillock, y a los tres se bloquea la cuenta. */
const aSudo = (m: ReturnType<typeof maquina>) => m.visto().filter((l) => /^sudo .*-S/.test(l)).length;

test("si unix_chkpwd la acepta y sudo no, se traba al primer rechazo: ni el tiempo ni reiniciar lo sueltan, sólo la persona", async () => {
  const m = maquina({ dice: "otra forma", sinPermiso: true });
  assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: false, motivo: "trabado", recien: true });
  const antes = m.visto().length;
  for (const pasar of [() => {}, () => m.pasar(VENTANA_MS * 10), () => m.poner({ arranque: "dos", ms: VENTANA_MS * 3 })]) {
    pasar();
    assert.equal(await m.nueva().trabado(), true);
    for (const clave of [BUENA, "mala"]) assert.deepEqual(await m.nueva().comprobar(clave), { ok: false, motivo: "trabado" });
    assert.equal(await motivo(m.nueva().impedimento()), "trabado");
  }
  assert.equal(m.visto().length, antes, "no se corre ningún programa");
  assert.equal(aSudo(m), 1);
  assert.deepEqual(await m.nueva().destrabar(), { ok: true, minutos: null });
  assert.deepEqual([await m.nueva().trabado(), await motivo(m.nueva().comprobar(BUENA)), aSudo(m)], [false, "trabado", 2]);
});

test("destrabar enseguida no deja probar otra hasta que pasan los 15 min: nunca se llega a tres fallos en la cuenta", async () => {
  const m = maquina({ dice: "otra forma", sinPermiso: true });
  for (let vuelta = 1; vuelta <= 3; vuelta++) {
    assert.equal(await motivo(m.nueva().comprobar(BUENA)), "trabado");
    assert.equal(aSudo(m), vuelta, "una sola por ventana");
    assert.deepEqual(await m.nueva().destrabar(), { ok: true, minutos: 15 });
    assert.deepEqual(await m.nueva().comprobar(BUENA), { ok: false, motivo: "tope", minutos: 15 });
    m.pasar(VENTANA_MS - 1);
    assert.equal(await motivo(m.nueva().comprobar(BUENA)), "tope");
    assert.equal(aSudo(m), vuelta);
    m.pasar(1);
  }
});

test("queda trabado desde antes de llamar a sudo, y lo que rechaza sudo al correr también traba, aunque se esté comprobando otra", async () => {
  const espera = path.join(tmp, "seguir-traba");
  const m = maquina({ espera });
  const c = m.nueva();
  await c.trabar();
  assert.deepEqual([m.guardado().fallos.length, await m.nueva().trabado(), await motivo(c.comprobar(BUENA))], [2, true, "trabado"]);
  m.pasar(VENTANA_MS);
  assert.deepEqual(await c.destrabar(), { ok: true, minutos: null });

  const fin = c.comprobar(BUENA);
  await esperarHasta(() => m.visto().some((l) => l.startsWith("chkpwd")));
  await c.trabar();
  assert.deepEqual(await c.destrabar(), { ok: false }, "con una en curso, no");
  writeFileSync(espera, "");
  assert.deepEqual(await fin, { ok: false, motivo: "trabado" });
  assert.deepEqual([aSudo(m), await m.nueva().trabado()], [0, true]);

  // El motor que se cae mientras sudo contesta: el archivo ya lo dice.
  const lento = maquina({ enSudo: `cp "$ARCHIVO" "$ARCHIVO.durante"` });
  assert.deepEqual(await lento.nueva().comprobar(BUENA), { ok: true });
  assert.equal((JSON.parse(readFileSync(`${lento.archivo}.durante`, "utf8")) as { trabado: boolean }).trabado, true);
  assert.equal(await lento.nueva().trabado(), false);
});

test("con una mala anotada, mirar si está frenado durante una comprobación no dice que sí; el intento está en disco igual", async () => {
  const espera = path.join(tmp, "seguir");
  const m = maquina({ espera });
  writeFileSync(espera, "");
  const c = m.nueva();
  assert.equal(await motivo(c.comprobar("mala")), "mal");
  rmSync(espera);
  const fin = c.comprobar(BUENA);
  await esperarHasta(() => m.guardado().fallos.length === 2);
  assert.deepEqual([await c.frenado(), await c.impedimento()], [null, null]);
  writeFileSync(espera, "");
  assert.deepEqual(await fin, { ok: true });
  assert.deepEqual([await c.frenado(), m.guardado().fallos.length], [null, 1]);
  assert.equal(await motivo(c.comprobar("mala")), "mal");
  assert.equal(await c.frenado(), 15, "recién con dos malas de verdad");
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

test("trama:buscar desde el celular consulta de verdad y contesta lo mismo que en la PC", async () => {
  const nucleo = await import("../electron/nucleo.ts");
  nucleo.armarNucleo();
  const checkout = path.join(tmp, "checkout");
  mkdirSync(path.join(checkout, ".git"), { recursive: true });
  mkdirSync(path.join(checkout, "motor", "scripts"), { recursive: true });
  writeFileSync(path.join(checkout, "motor", "scripts", "instalar-producto.sh"), "");
  mkdirSync(path.join(casa, ".config", "trama"), { recursive: true });
  writeFileSync(path.join(casa, ".config", "trama", "checkout"), `${checkout}\n`);
  const github = http.createServer((_q, r) => void r.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ tag_name: "v99.0.0" })));
  await new Promise<void>((ok) => github.listen(0, "127.0.0.1", ok));
  process.env.TRAMA_RELEASES_URL = `http://127.0.0.1:${(github.address() as AddressInfo).port}/`;
  try {
    const cel = await nucleo.llamarRemoto("trama:buscar", [], "cel", "100.64.0.9", { tailnet: true });
    assert.deepEqual(cel, { ultima: "99.0.0", nueva: true });
    assert.deepEqual(await new Map(nucleo.manejadoresAnotados()).get("trama:buscar")!({ sender: {} }), cel);
  } finally {
    delete process.env.TRAMA_RELEASES_URL;
    github.closeAllConnections();
    github.close();
  }
});
