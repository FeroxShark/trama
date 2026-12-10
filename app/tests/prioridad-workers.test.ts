// Los workers de pa nunca le sacan CPU a un juego: corren en trama-workers.slice con prioridad baja
// (electron/cli/pa/prioridad.ts y `baja_prio` en motor/bin/pa), y motor/bin/trama-tope-juego le pone un
// CPUQuota al slice mientras hay un juego. Las pruebas nunca tocan el systemd de la sesión: un `systemctl` falso.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { conBajaPrioridad, prefijoBajaPrioridad } from "../electron/cli/pa/prioridad.ts";
import { esperarHasta } from "./esperar.ts";

const raizRepo = path.resolve(import.meta.dirname, "..", "..");
const TOPE = path.join(raizRepo, "motor", "bin", "trama-tope-juego");
const anda = () => true;
const noAnda = () => false;

test("en Linux el worker va a trama-workers.slice con nice 10 e ionice idle, y el comando queda al final", () => {
  const r = conBajaPrioridad("/usr/bin/claude", ["-p", "hola"], {}, "linux", anda);
  assert.equal(r.cmd, "systemd-run");
  assert.deepEqual(r.args, [
    "--user", "--scope", "--slice=trama-workers.slice", "-p", "CPUWeight=20", "-p", "IOWeight=20", "--quiet",
    "nice", "-n", "10", "ionice", "-c", "3", "/usr/bin/claude", "-p", "hola",
  ]);
});

test("sin systemd-run de usuario, con PA_SIN_SLICE=1 o en Windows se lanza como siempre", () => {
  const tal = { cmd: "claude", args: ["-p"] };
  assert.deepEqual(conBajaPrioridad("claude", ["-p"], {}, "linux", noAnda), tal);
  assert.deepEqual(conBajaPrioridad("claude", ["-p"], { PA_SIN_SLICE: "1" }, "linux", anda), tal);
  assert.deepEqual(conBajaPrioridad("claude", ["-p"], {}, "win32", anda), tal);
  assert.deepEqual(prefijoBajaPrioridad({}, "darwin", anda), []);
});

test("los dos lanzamientos del pa de TS y todos los del bash pasan por la prioridad baja", () => {
  const ts = (f: string) => readFileSync(path.join(raizRepo, "app", "electron", "cli", "pa", f), "utf8");
  assert.match(ts("lanzar.ts"), /conBajaPrioridad\(lanz\.file, lanz\.args, env, l\.pa\.plat\)/);
  assert.match(ts("otros-motores.ts"), /conBajaPrioridad\(prog\.cmd, prog\.args, entorno, pa\.plat\)/);
  const pa = readFileSync(path.join(raizRepo, "motor", "bin", "pa"), "utf8");
  const correr = pa.slice(pa.indexOf("\ncorrer() {"), pa.indexOf("\n}\n", pa.indexOf("\ncorrer() {")));
  const execs = correr.split("\n").filter((l) => /&& exec |^\s*exec /.test(l));
  assert.equal(execs.length, 6);
  for (const l of execs) assert.match(l, /exec "\$\{baja_prio\[@\]\}" /, l);
  assert.match(pa, /baja_prio=\(systemd-run --user --scope --slice=trama-workers\.slice -p CPUWeight=20 -p IOWeight=20 --quiet nice -n 10 ionice -c 3\)/);
  assert.match(pa, /"\$\{PA_SIN_SLICE:-\}" != 1/);
});

/** Un PATH con un `systemctl` falso que guarda el CPUQuotaPerSecUSec en un archivo y anota cada set-property. */
function systemdFalso(t: TestContext): { env: NodeJS.ProcessEnv; llamadas: () => string[]; dir: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), "tope-juego-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  mkdirSync(bin);
  const estado = path.join(dir, "cuota");
  const log = path.join(dir, "llamadas");
  writeFileSync(estado, "infinity");
  writeFileSync(log, "");
  writeFileSync(path.join(bin, "systemctl"), `#!/usr/bin/env bash
case "$*" in
  "--user show trama-workers.slice -p CPUQuotaPerSecUSec --value") cat "${estado}" ;;
  "--user set-property --runtime trama-workers.slice CPUQuota=") echo "$*" >>"${log}"; echo infinity >"${estado}" ;;
  "--user set-property --runtime trama-workers.slice CPUQuota="*%) echo "$*" >>"${log}"; q="\${4#CPUQuota=}"; q="\${q%\\%}"; echo "$(( q / 100 )).$(printf %02d $(( q % 100 )))0000s" >"${estado}" ;;
  *) echo "systemctl falso: $*" >&2; exit 9 ;;
esac
`);
  writeFileSync(path.join(bin, "nproc"), "#!/bin/sh\necho 6\n");
  chmodSync(path.join(bin, "systemctl"), 0o755);
  chmodSync(path.join(bin, "nproc"), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  delete env.TRAMA_JUEGO_FORZAR;
  delete env.TRAMA_TOPE_PCT;
  return { env, dir, llamadas: () => readFileSync(log, "utf8").split("\n").filter(Boolean) };
}

const correrTope = (env: NodeJS.ProcessEnv, ...args: string[]) => spawnSync(TOPE, args, { env, encoding: "utf8" });

test("trama-tope-juego: con juego pone el 25 % de los núcleos, no repite y sin juego vuelve a infinity", { skip: process.platform !== "linux" }, (t) => {
  const { env, llamadas } = systemdFalso(t);
  const juego = { ...env, TRAMA_JUEGO_FORZAR: "1" };
  let r = correrTope(juego, "--estado");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /juego: sí \(TRAMA_JUEGO_FORZAR=1\)\ntope: CPUQuota=150% \(25 % de 6 núcleos\).*recién aplicado/);
  assert.deepEqual(llamadas(), ["--user set-property --runtime trama-workers.slice CPUQuota=150%"]);
  // idempotente y callado
  r = correrTope(juego);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout + r.stderr, "");
  assert.equal(llamadas().length, 1);
  r = correrTope({ ...env, TRAMA_JUEGO_FORZAR: "0" }, "--estado");
  assert.match(r.stdout, /juego: no\ntope: ninguno en trama-workers\.slice \(recién sacado\)/);
  assert.deepEqual(llamadas().at(-1), "--user set-property --runtime trama-workers.slice CPUQuota=");
  r = correrTope({ ...env, TRAMA_JUEGO_FORZAR: "0" });
  assert.equal(r.stdout + r.stderr, "");
  assert.equal(llamadas().length, 2);
});

test("trama-tope-juego: ve un juego de Proton por su ejecutable, pero no un proceso que sólo nombra steamapps en los argumentos", { skip: process.platform !== "linux" }, async (t) => {
  const { env, llamadas } = systemdFalso(t);
  const lanzar = (argv0: string, ...args: string[]) => {
    const h = spawn("sleep", ["30", ...args], { argv0, stdio: "ignore", windowsHide: true });
    t.after(() => h.kill("SIGKILL"));
    return h;
  };
  // sólo en los argumentos: no cuenta (antes un `pgrep -f` lo tomaba por juego)
  const ruido = lanzar("sleep", "steamapps/common/x");
  await esperarHasta(() => readFileSync(`/proc/${ruido.pid}/cmdline`, "utf8").includes("steamapps"));
  let r = correrTope({ ...env, TRAMA_JUEGO_FORZAR: "" }, "--estado");
  // la máquina de prueba podría tener un juego abierto de verdad: sólo se exige que el ruido no lo sea
  if (!/juego de Steam/.test(r.stdout)) assert.match(r.stdout, /juego: no/);
  else t.diagnostic("hay un juego de Steam abierto en esta máquina: no se puede probar el caso sin juego");
  const juego = lanzar("Z:\\home\\x\\steamapps\\common\\rocketleague\\Binaries\\Win64\\RocketLeague.exe");
  await esperarHasta(() => readFileSync(`/proc/${juego.pid}/cmdline`, "utf8").includes("RocketLeague"));
  r = correrTope({ ...env, TRAMA_JUEGO_FORZAR: "" }, "--estado");
  assert.match(r.stdout, /juego: sí \(juego de Steam\)/);
  assert.equal(llamadas().at(-1), "--user set-property --runtime trama-workers.slice CPUQuota=150%");
});
