// La guardia de pruebas (motor/scripts/guardia_pruebas.py), el entorno de `--integrar --tests` y la limpieza por cgroup de lo que
// una corrida deja vivo. Todo contra rutas y un /proc de mentira, salvo la limpieza real de un hijo propio (Linux).
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { bajables, bajarDeCorrida, procesosDeCorrida, VAR_CORRIDA } from "../electron/cli/pa/procesos-corrida.ts";
import { aislarEnv } from "../electron/cli/pa/ramas.ts";
import { esperarHasta } from "./esperar.ts";

const GUARDIA = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "motor", "scripts", "guardia_pruebas.py");
const linux = { skip: process.platform !== "linux" };
const uid = process.getuid?.() ?? 0;
const real = `/run/user/${uid}`;

test("la guardia: corta con 97 con cada cosa real y deja correr con el entorno aislado", linux, () => {
  const casa = os.userInfo().homedir;
  const falsa = mkdtempSync(path.join(os.tmpdir(), "guardia-"));
  const limpio = { PATH: process.env.PATH, HOME: falsa, XDG_RUNTIME_DIR: falsa };
  const correr = (extra: Record<string, string>, args: string[] = []) => spawnSync("python3", [GUARDIA, ...args], { env: { ...limpio, ...extra }, encoding: "utf8" });
  assert.equal(correr({}).status, 0, correr({}).stderr);
  for (const [extra, motivo] of [
    [{ HOME: casa }, /HOME es el real/],
    [{ XDG_RUNTIME_DIR: real }, /XDG_RUNTIME_DIR es el real/],
    [{ HYPRLAND_INSTANCE_SIGNATURE: "x", XDG_RUNTIME_DIR: real }, /HYPRLAND_INSTANCE_SIGNATURE/],
    [{ PIPEWIRE_RUNTIME_DIR: real }, /PipeWire/],
    [{ DBUS_SESSION_BUS_ADDRESS: `unix:path=${real}/bus` }, /DBus/],
  ] as const) {
    const r = correr(extra);
    assert.equal(r.status, 97, JSON.stringify(extra));
    assert.match(r.stderr, motivo);
  }
  // envuelto: aunque el entorno de afuera sea el real, adentro la guardia pasa
  const r = correr({ HOME: casa, XDG_RUNTIME_DIR: real, HYPRLAND_INSTANCE_SIGNATURE: "x", DBUS_SESSION_BUS_ADDRESS: `unix:path=${real}/bus` }, ["--", "python3", GUARDIA]);
  assert.equal(r.status, 0, r.stderr);
});

test("la guardia permite abrir el socket de Hyprland y borra el directorio privado al salir", linux, () => {
  const r = spawnSync("python3", [GUARDIA, "--", "python3", "-c", `
import os, socket
from pathlib import Path
run = Path(os.environ["XDG_RUNTIME_DIR"])
print(run)
assert run.stat().st_mode & 0o777 == 0o700
instancia = run / "hypr" / ("a" * 40 + "_1797800000_1234567890")
instancia.mkdir()
with socket.socket(socket.AF_UNIX) as s:
    s.bind(str(instancia / ".socket2.sock"))
`], { encoding: "utf8", env: { ...process.env, TMPDIR: os.homedir() } });
  assert.equal(r.status, 0, r.stderr);
  const run = r.stdout.trim();
  assert.doesNotMatch(run, /^\/tmp\//, "hay pruebas que controlan que la carpeta de ejecución no esté en /tmp");
  assert.ok(run.length < 40, run);
  assert.equal(existsSync(run), false);
});

test("la guardia: `import guardia_pruebas` anda sin tocar PYTHONPATH, y el que ya había sigue después", linux, () => {
  const r = spawnSync("python3", [GUARDIA, "--", "python3", "-c", `
import os, guardia_pruebas
guardia_pruebas.exigir()
propio, *resto = os.environ["PYTHONPATH"].split(":")
print(os.listdir(propio), resto)
`], { encoding: "utf8", env: { ...process.env, PYTHONPATH: "/de/antes", PYTHONDONTWRITEBYTECODE: "1" } });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "['guardia_pruebas.py'] ['/de/antes']");
});

/** Una guardia con una prueba colgada adentro: sus dos carpetas y el pid de esa prueba. */
async function colgada() {
  const g = spawn("python3", [GUARDIA, "--", "sh", "-c", 'echo "$XDG_RUNTIME_DIR $(dirname "$HOME") $$"; exec sleep 120'], { stdio: ["ignore", "pipe", "inherit"] });
  const salio = new Promise<number | null>((ok) => g.on("exit", ok));
  let texto = "";
  g.stdout.on("data", (d) => (texto += d));
  await esperarHasta(() => texto.includes("\n"), { tope: 10_000 });
  const [run, base, pid] = texto.trim().split(" ") as [string, string, string];
  assert.ok(existsSync(run) && existsSync(base));
  return { g, salio, run, base, pid };
}

test("la guardia cortada con una señal baja la prueba y borra sus carpetas", linux, async () => {
  for (const [senal, codigo] of [["SIGTERM", 143], ["SIGHUP", 129]] as const) {
    const { g, salio, run, base, pid } = await colgada();
    g.kill(senal);
    assert.equal(await salio, codigo);
    for (const f of [run, base, `/proc/${pid}`]) assert.equal(existsSync(f), false, `${senal}: ${f}`);
  }
});

test("la guardia muerta con SIGKILL: la prueba se baja y la próxima guardia borra lo suyo, no lo de una viva", linux, async () => {
  const muerta = await colgada();
  const viva = await colgada();
  try {
    muerta.g.kill("SIGKILL");
    await muerta.salio;
    await esperarHasta(() => !existsSync(`/proc/${muerta.pid}`), { tope: 5000 });
    assert.equal(spawnSync("python3", [GUARDIA, "--", "true"]).status, 0);
    for (const f of [muerta.run, muerta.base]) assert.equal(existsSync(f), false, f);
    for (const f of [viva.run, viva.base]) assert.ok(existsSync(f), f);
  } finally {
    viva.g.kill("SIGTERM");
    await viva.salio;
  }
});

// scripts/test.mjs corre sin el bus del usuario. Acá se lo nombra a propósito, sólo para la guardia (que le pide un scope) y para una
// unidad transitoria nuestra que hace de «servicio real»; la prueba de adentro no lo recibe.
const conBus = { ...process.env, XDG_RUNTIME_DIR: real, DBUS_SESSION_BUS_ADDRESS: `unix:path=${real}/bus` };
const systemctl = (...a: string[]) => spawnSync("systemctl", ["--user", ...a], { encoding: "utf8", env: conBus });
const sinSystemd = process.platform !== "linux" || systemctl("show-environment").status !== 0 || spawnSync("dbus-daemon", ["--version"]).status !== 0;
test("--systemd-propio: unidades de verdad en un systemd vacío, sin ver las del usuario y sin dejar nada", { skip: sinSystemd && "no hay systemd de usuario o dbus-daemon" }, () => {
  // Una unidad real, transitoria y de esta prueba: la de adentro no la tiene que ver ni poder parar.
  const ajena = `guardia-prueba-${process.pid}.service`;
  assert.equal(spawnSync("systemd-run", ["--user", "--quiet", "--collect", `--unit=${ajena}`, "sleep", "120"], { env: conBus }).status, 0);
  try {
    const r = spawnSync("python3", [GUARDIA, "--systemd-propio", "--", "sh", "-c", `
python3 ${GUARDIA} || exit 1
echo "anda=$(systemd-run --user --quiet --collect --wait --pipe echo si)"
echo "real=$(systemctl --user is-active ${ajena})"
systemctl --user stop ${ajena} 2>/dev/null
echo "instaladas=$(systemctl --user list-unit-files --type=service --no-legend | awk '{print $1}' | sort | xargs)"
echo "avisos=$(dbus-send --session --print-reply --dest=org.freedesktop.Notifications / org.freedesktop.DBus.Peer.Ping 2>&1 | grep -c ServiceUnknown)"
systemd-run --user --quiet --unit=queda sleep 120
echo "pid=$(systemctl --user show -P MainPID queda)"
`], { encoding: "utf8", env: conBus });
    assert.equal(r.status, 0, r.stderr);
    const pid = /pid=(\d+)/.exec(r.stdout)?.[1];
    assert.ok(Number(pid) > 0, r.stdout);
    assert.deepEqual(r.stdout.trim().split("\n").slice(0, 4), ["anda=si", "real=inactive", "instaladas=dbus.service systemd-exit.service", "avisos=1"]);
    assert.equal(existsSync(`/proc/${pid}`), false, "lo que la prueba dejó corriendo se baja");
    assert.equal(systemctl("is-active", ajena).stdout.trim(), "active");
  } finally {
    systemctl("stop", ajena);
  }
});

test("sin --systemd-propio, la prueba no llega al systemd del usuario; si no se puede armar, sale 98", linux, () => {
  const r = spawnSync("python3", [GUARDIA, "--", "systemctl", "--user", "is-system-running"], { encoding: "utf8" });
  assert.notEqual(r.status, 0);
  const python = spawnSync("python3", ["-c", "import sys; print(sys.executable)"], { encoding: "utf8" }).stdout.trim();
  const s = spawnSync(python, [GUARDIA, "--systemd-propio", "--", "true"], { encoding: "utf8", env: { ...process.env, PATH: "/no-existe" } });
  assert.equal(s.status, 98, s.stderr);
  assert.match(s.stderr, /--systemd-propio no anda acá: falta systemd-run/);
});

test("--integrar --tests: el entorno de los tests no tiene camino a la sesión real", () => {
  const base = mkdtempSync(path.join(os.tmpdir(), "aislar-env-"));
  const e = aislarEnv({ HOME: "/home/x", XDG_RUNTIME_DIR: real, HYPRLAND_INSTANCE_SIGNATURE: "x", WAYLAND_DISPLAY: "wayland-1", PIPEWIRE_REMOTE: "p", PATH: "/bin" }, base);
  assert.equal(e.HOME, path.join(base, "home"));
  assert.equal(e.XDG_RUNTIME_DIR, path.join(base, "run"));
  assert.ok(existsSync(e.XDG_RUNTIME_DIR!));
  for (const k of ["HYPRLAND_INSTANCE_SIGNATURE", "WAYLAND_DISPLAY", "PIPEWIRE_REMOTE"]) assert.equal(e[k], undefined, k);
  assert.equal(e.PATH, "/bin");
});

test("bajables: sólo la etiqueta de la corrida, en el cgroup de pa, sin pa ni sus padres", () => {
  const procDir = mkdtempSync(path.join(os.tmpdir(), "proc-"));
  const poner = (pid: string, cgroup: string, vars = "", ppid = 1) => {
    mkdirSync(path.join(procDir, pid));
    writeFileSync(path.join(procDir, pid, "cgroup"), cgroup);
    writeFileSync(path.join(procDir, pid, "environ"), `${vars}\0`);
    writeFileSync(path.join(procDir, pid, "cmdline"), "x\0");
    writeFileSync(path.join(procDir, pid, "stat"), `${pid} (a b) S ${ppid} 0 0`);
  };
  const mia = `${VAR_CORRIDA}=c1`;
  poner("self", "0::/motor\n");
  poner("7001", "0::/motor\n", mia);
  poner("7002", "0::/otro.service\n", mia);
  poner("7003", "0::/motor\n", `${VAR_CORRIDA}=c2`);
  poner("7004", "0::/motor\n", mia); // padre de pa
  poner("7005", "0::/motor\n", "", 7004); // pa
  assert.deepEqual(bajables("c1", { procDir, plat: "linux", propio: 7005 }).map((q) => q.pid), [7001]);
});

test("bajarDeCorrida de verdad: baja el suelto de esa corrida (aunque ignore TERM) y deja el de otra", linux, async () => {
  const lanzar = (id: string) =>
    // espera-justificada: no es una espera del test; son los hijos, que viven hasta que se los baje
    spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setTimeout(() => {}, 120000)"], { env: { ...process.env, [VAR_CORRIDA]: id }, stdio: "ignore", detached: true });
  const [a, b] = [`20261209-1-${process.pid}`, `20261209-2-${process.pid}`];
  const mio = lanzar(a);
  const ajeno = lanzar(b);
  try {
    await esperarHasta(() => procesosDeCorrida(a).length === 1 && procesosDeCorrida(b).length === 1, { tope: 5000 });
    assert.deepEqual((await bajarDeCorrida(a, { esperaMs: 300 })).map((q) => q.pid), [mio.pid]);
    await esperarHasta(() => !procesosDeCorrida(a).length, { tope: 5000 });
    assert.deepEqual(procesosDeCorrida(b).map((q) => q.pid), [ajeno.pid]);
  } finally {
    mio.kill("SIGKILL");
    ajeno.kill("SIGKILL");
  }
});
