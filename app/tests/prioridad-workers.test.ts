// Los workers de pa nunca le sacan CPU a un juego: corren en trama-workers.slice con prioridad baja
// (electron/cli/pa/prioridad.ts y `baja_prio` en motor/bin/pa), y motor/bin/trama-tope-juego le pone un
// CPUQuota al slice mientras hay un juego o un cliente de Moonlight. Las pruebas nunca tocan el systemd,
// el `modo` ni el Sunshine reales de la sesión: usan binarios falsos en un PATH aislado.
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import path from "node:path";
import { test, type TestContext } from "node:test";
import {
  SLICE_WORKERS,
  conBajaPrioridad,
  cuotaCpuPct,
  parsearCuotaUs,
  prefijoBajaPrioridad,
  sanearEntornoPolitica,
  verificarPoliticaJuegoLinux,
} from "../electron/cli/pa/prioridad.ts";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raizRepo = path.resolve(import.meta.dirname, "..", "..");
const TOPE = path.join(raizRepo, "motor", "bin", "trama-tope-juego");
const anda = () => true;
const noAnda = () => false;

/** Foto real de `modo estado --json` en la PC (rendimiento + viaje con Moonlight listo, gaming configurable). */
function fotoModoReal(gamingActivo: boolean): string {
  return JSON.stringify({
    modos: [
      {
        id: "rendimiento",
        nombre: "Rendimiento",
        detalle: "sin efectos ni blur, TTS en pausa",
        accion_inmediata: "on",
        activo: true,
        bloqueado: false,
        habilitado: true,
        perf: true,
        gaming: { activo: gamingActivo, bloqueado: false, forzado: false },
      },
      {
        id: "ausente",
        nombre: "Ausente",
        activo: false,
        bloqueado: false,
        habilitado: true,
        atenuar: false,
      },
      {
        id: "viaje",
        nombre: "Viaje",
        detalle: "pantallas apagadas, Moonlight listo",
        descripcion: "Deja la PC lista para usarla desde la laptop por Moonlight (Sunshine).",
        accion_inmediata: "on",
        activo: true,
        bloqueado: false,
        habilitado: true,
        candado: false,
      },
    ],
    vatios: 20.3,
    vram_libre: 17218,
    llms: [],
    ram: { disp_mib: 19674, total_mib: 31159, aviso: "ok" },
  });
}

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
  // lanzar.ts pasa además `{ unidad }` (el scope de la corrida, pa-corrida-<id>.scope): por eso no cierra el paréntesis acá
  assert.match(ts("lanzar.ts"), /conBajaPrioridad\(lanz\.file, lanz\.args, env, l\.pa\.plat\b/);
  assert.match(ts("otros-motores.ts"), /conBajaPrioridad\(prog\.cmd, prog\.args, entorno, pa\.plat\)/);
  const pa = readFileSync(path.join(raizRepo, "motor", "bin", "pa"), "utf8");
  const correr = pa.slice(pa.indexOf("\ncorrer() {"), pa.indexOf("\n}\n", pa.indexOf("\ncorrer() {")));
  const execs = correr.split("\n").filter((l) => /&& exec |^\s*exec /.test(l));
  assert.equal(execs.length, 6);
  for (const l of execs) assert.match(l, /exec "\$\{baja_prio\[@\]\}" /, l);
  assert.match(pa, /baja_prio=\(systemd-run --user --scope --slice=trama-workers\.slice -p CPUWeight=20 -p IOWeight=20 --quiet nice -n 10 ionice -c 3\)/);
  assert.match(pa, /"\$\{PA_SIN_SLICE:-\}" != 1/);
});

test("cuotaCpuPct, parsearCuotaUs y política protegida en TS: ignora PA_SIN_SLICE en remoto y falla cerrado", () => {
  assert.equal(cuotaCpuPct(6), 150);
  assert.equal(cuotaCpuPct(8, 25), 200);
  assert.equal(cuotaCpuPct(0, 200), 25);
  assert.deepEqual(parsearCuotaUs("infinity"), { ok: true, us: null });
  assert.deepEqual(parsearCuotaUs("1.500000s"), { ok: true, us: 1_500_000 });
  assert.deepEqual(parsearCuotaUs("500ms"), { ok: true, us: 500_000 });
  assert.deepEqual(parsearCuotaUs("1min 30s"), { ok: true, us: 90_000_000 });
  assert.deepEqual(parsearCuotaUs("basura"), { ok: false });

  // Con ignorarSinSlice (llamada remota/protegida), PA_SIN_SLICE=1 no desactiva el slice
  const conSlice = conBajaPrioridad("/usr/bin/claude", ["-p"], { PA_SIN_SLICE: "1" }, "linux", anda, { ignorarSinSlice: true });
  assert.equal(conSlice.cmd, "systemd-run");
  assert.ok(conSlice.args.includes(`--slice=${SLICE_WORKERS}`));

  const saneado = sanearEntornoPolitica({ PATH: "/usr/bin", PA_SIN_SLICE: "1", TRAMA_JUEGO_FORZAR: "0", TRAMA_PROC_DIR: "/tmp/x" });
  assert.deepEqual(saneado, { PATH: "/usr/bin" });

  // Fuera de Linux falla cerrado
  const enWin = verificarPoliticaJuegoLinux({ env: {}, plat: "win32", scriptTope: "/motor/bin/trama-tope-juego", anda });
  assert.equal(enWin.ok, false);
  assert.equal(enWin.juego, "desconocido");

  // Sin systemd-run de usuario o con PA_SIN_SLICE=1 local falla cerrado
  const sinSlice = verificarPoliticaJuegoLinux({ env: {}, plat: "linux", scriptTope: "/motor/bin/trama-tope-juego", anda: noAnda });
  assert.equal(sinSlice.ok, false);
  assert.equal(sinSlice.juego, "desconocido");
  const apagadoLocal = verificarPoliticaJuegoLinux({ env: { PA_SIN_SLICE: "1" }, plat: "linux", scriptTope: "/motor/bin/trama-tope-juego", anda });
  assert.equal(apagadoLocal.ok, false);
  assert.equal(apagadoLocal.juego, "desconocido");

  // En remoto limpia PA_SIN_SLICE, TRAMA_JUEGO_FORZAR y TRAMA_PROC_DIR antes de llamar al detector
  let envVisto: Record<string, string | undefined> | undefined;
  const okRemoto = verificarPoliticaJuegoLinux({
    env: { PATH: "/usr/bin", PA_SIN_SLICE: "1", TRAMA_JUEGO_FORZAR: "0", TRAMA_PROC_DIR: "/tmp/falso" },
    plat: "linux",
    scriptTope: "/motor/bin/trama-tope-juego",
    remoto: true,
    anda,
    correr: (_cmd, args, env) => {
      envVisto = env;
      assert.deepEqual(args, ["--json"]);
      return {
        status: 0,
        stdout: JSON.stringify({ estado: "si", motivo: "modo estado", slice: SLICE_WORKERS, cuota_pct: 150, pct: 25, nucleos: 6, aplicado: true, cambio: true }),
        stderr: "",
      };
    },
  });
  assert.equal(okRemoto.ok, true);
  assert.equal(okRemoto.juego, "si");
  assert.equal(okRemoto.cuotaPct, 150);
  assert.equal(envVisto?.PA_SIN_SLICE, undefined);
  assert.equal(envVisto?.TRAMA_JUEGO_FORZAR, undefined);
  assert.equal(envVisto?.TRAMA_PROC_DIR, undefined);

  // Política desconocida o JSON roto -> fallo cerrado
  const roto = verificarPoliticaJuegoLinux({
    env: {},
    plat: "linux",
    scriptTope: "/motor/bin/trama-tope-juego",
    anda,
    correr: () => ({ status: 1, stdout: "", stderr: "trama-tope-juego: estado de juego desconocido (modo falló).\n" }),
  });
  assert.equal(roto.ok, false);
  assert.equal(roto.juego, "desconocido");
  assert.match(roto.motivo, /desconocido/);
});

interface EntornoFalso {
  env: NodeJS.ProcessEnv;
  dir: string;
  bin: string;
  procDir: string;
  llamadas: () => string[];
  cuotaActual: () => string;
  fijarSystemctlFalla: (falla: boolean) => void;
  fijarModo: (opts: { ausente?: boolean; rc?: number; salida?: string }) => void;
  fijarSunshine: (vivo: boolean) => void;
  fijarSs: (opts: { rc?: number; salida?: string }) => void;
  agregarProc: (pid: number, argv: string[]) => void;
}

/** PATH aislado (sin `modo` ni `sunshine` reales del host) con `systemctl`, `nproc`, `pgrep` y `ss` falsos. */
function systemdFalso(t: TestContext, opts: { procReal?: boolean } = {}): EntornoFalso {
  const dir = carpetaTemporal("tope-juego-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = path.join(dir, "bin");
  const procDir = path.join(dir, "proc");
  mkdirSync(bin);
  mkdirSync(procDir);
  const estado = path.join(dir, "cuota");
  const log = path.join(dir, "llamadas");
  const sysFalla = path.join(dir, "systemctl-falla");
  const sunshineVivo = path.join(dir, "sunshine-vivo");
  const ssSalida = path.join(dir, "ss-salida");
  const ssRc = path.join(dir, "ss-rc");
  const modoBin = path.join(bin, "modo");
  writeFileSync(estado, "infinity");
  writeFileSync(log, "");
  writeFileSync(ssSalida, "");
  writeFileSync(ssRc, "0");

  writeFileSync(path.join(bin, "systemctl"), `#!/usr/bin/env bash
if [ -f "${sysFalla}" ]; then
  echo "Failed to connect to bus" >&2
  exit 1
fi
case "$*" in
  "--user show trama-workers.slice -p CPUQuotaPerSecUSec --value") cat "${estado}" ;;
  "--user set-property --runtime trama-workers.slice CPUQuota=") echo "$*" >>"${log}"; echo infinity >"${estado}" ;;
  "--user set-property --runtime trama-workers.slice CPUQuota="*%) echo "$*" >>"${log}"; q="\${5#CPUQuota=}"; q="\${q%\\%}"; echo "$(( q / 100 )).$(printf %02d $(( q % 100 )))0000s" >"${estado}" ;;
  *) echo "systemctl falso: $*" >&2; exit 9 ;;
esac
`);
  writeFileSync(path.join(bin, "nproc"), "#!/bin/sh\necho 6\n");
  writeFileSync(path.join(bin, "pgrep"), `#!/usr/bin/env bash
if [ "$1" = "-x" ] && [ "$2" = "sunshine" ]; then
  [ -f "${sunshineVivo}" ] && exit 0 || exit 1
fi
exit 1
`);
  writeFileSync(path.join(bin, "ss"), `#!/usr/bin/env bash
rc="$(cat "${ssRc}")"
if [ "$rc" -ne 0 ]; then exit "$rc"; fi
cat "${ssSalida}"
`);
  for (const f of ["systemctl", "nproc", "pgrep", "ss"]) chmodSync(path.join(bin, f), 0o755);

  // Saca del PATH cualquier carpeta que contenga el `modo` real del host (p. ej. ~/.local/bin)
  const pathBase = (process.env.PATH ?? "/usr/bin:/bin")
    .split(path.delimiter)
    .filter((d) => d && !existsSync(path.join(d, "modo")))
    .join(path.delimiter);
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: `${bin}${path.delimiter}${pathBase}` };
  delete env.PA_SIN_SLICE;
  delete env.TRAMA_JUEGO_FORZAR;
  delete env.TRAMA_TOPE_PCT;
  if (opts.procReal) delete env.TRAMA_PROC_DIR;
  else env.TRAMA_PROC_DIR = procDir;

  return {
    env,
    dir,
    bin,
    procDir,
    llamadas: () => readFileSync(log, "utf8").split("\n").filter(Boolean),
    cuotaActual: () => readFileSync(estado, "utf8").trim(),
    fijarSystemctlFalla: (falla) => {
      if (falla) writeFileSync(sysFalla, "1");
      else rmSync(sysFalla, { force: true });
    },
    fijarModo: ({ ausente, rc = 0, salida = "" }) => {
      if (ausente) {
        rmSync(modoBin, { force: true });
        return;
      }
      const archivo = path.join(dir, "modo-salida");
      writeFileSync(archivo, salida);
      writeFileSync(modoBin, `#!/usr/bin/env bash\ncat "${archivo}"\nexit ${rc}\n`);
      chmodSync(modoBin, 0o755);
    },
    fijarSunshine: (vivo) => {
      if (vivo) writeFileSync(sunshineVivo, "1");
      else rmSync(sunshineVivo, { force: true });
    },
    fijarSs: ({ rc = 0, salida = "" }) => {
      writeFileSync(ssRc, String(rc));
      writeFileSync(ssSalida, salida);
    },
    agregarProc: (pid, argv) => {
      const p = path.join(procDir, String(pid));
      mkdirSync(p, { recursive: true });
      writeFileSync(path.join(p, "cmdline"), `${argv.join("\0")}\0`);
    },
  };
}

const correrTope = (env: NodeJS.ProcessEnv, ...args: string[]) =>
  spawnSync(TOPE, args, { env, encoding: "utf8", windowsHide: true });

/** Un `awk` que no sabe cortar en NUL (sale 3 en la pasada de Steam): `juego_steam` cae en el bucle de bash. */
function sinNulEnAwk(f: EntornoFalso): void {
  const real = spawnSync("sh", ["-c", "command -v awk"], { encoding: "utf8", windowsHide: true }).stdout.trim();
  writeFileSync(path.join(f.bin, "awk"), `#!/bin/sh\ncase "$*" in *SteamLaunch*) exit 3 ;; esac\nexec "${real}" "$@"\n`);
  chmodSync(path.join(f.bin, "awk"), 0o755);
}

const CASOS_STEAM: [nombre: string, cmdline: string | Buffer, esJuego: boolean][] = [
  ["espacios, ñ, salto de línea y mayúsculas", "/x/SteamApps/Common/Juego ñ\n(2) *?[a]/j.exe\0", true],
  ["bytes que no son UTF-8", Buffer.from("/x/steamapps/common/\xff\xfe/j\0", "latin1"), true],
  ["barras de Windows", "Z:\\x\\steamapps\\common\\j.exe\0", true],
  ["primer argumento vacío", "\0\0/x/steamapps/common/j\0", true],
  ["reaper solo", "reaper\0", true],
  ["reaper con ruta", "/a b/reaper\0-x\0", true],
  ["reaper con mayúscula", "/usr/bin/Reaper\0", false],
  ["termina en reaper pero no lo es", "/usr/bin/grim-reaper\0", false],
  ["reaper con salto de línea", "/usr/bin/reaper\n\0", false],
  ["carpeta reaper", "/x/reaper/\0", false],
  ["steamapps sólo en los argumentos", "sleep\0steamapps/common/x\0", false],
  ["SteamLaunch como argumento", "0\0SteamLaunch\0AppId=1\0", true],
  ["SteamLaunch sin NUL final", "x\0SteamLaunch", true],
  ["SteamLaunch como ejecutable", "SteamLaunch\0", false],
  ["casi SteamLaunch", "x\0SteamLaunch \0steamlaunch\0a\nSteamLaunch\0", false],
  ["vacío (hilo del kernel)", "", false],
];

test("trama-tope-juego: la pasada de awk y el bucle de bash dan lo mismo con nombres raros", { skip: process.platform !== "linux" }, (t) => {
  const rapido = systemdFalso(t);
  const lento = systemdFalso(t);
  sinNulEnAwk(lento);
  for (const [nombre, cmdline, esJuego] of CASOS_STEAM) {
    for (const f of [rapido, lento]) {
      mkdirSync(path.join(f.procDir, "1001"), { recursive: true });
      writeFileSync(path.join(f.procDir, "1001", "cmdline"), cmdline);
      const r = spawnSync("bash", ["-x", TOPE, "--estado"], { env: f.env, encoding: "utf8", windowsHide: true });
      assert.equal(r.status, 0, `${nombre}: ${r.stderr}`);
      assert.match(r.stdout, esJuego ? /juego: sí \(juego de Steam\)/ : /juego: no/, `${nombre} (${f === rapido ? "awk" : "bash"})`);
      assert.equal(/^\++ juego_steam_bash/m.test(r.stderr), f === lento, `${nombre}: corrió la otra implementación`);
    }
  }
});

test("trama-tope-juego: un proceso que desaparece o falla a media pasada no corta la búsqueda", { skip: process.platform !== "linux", timeout: 30_000 }, async (t) => {
  for (const conBash of [false, true]) {
    for (const hayJuego of [false, true]) {
      const f = systemdFalso(t);
      if (conBash) sinNulEnAwk(f);
      const victima = spawn("sh", ["-c", "read x"], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
      t.after(() => victima.kill("SIGKILL"));
      await once(victima, "spawn");
      // 1000 es un FIFO: la pasada queda parada ahí, con la lista de archivos ya armada, hasta que se lo escribe.
      for (const pid of ["1000", "1500", "2001"]) mkdirSync(path.join(f.procDir, pid));
      const fifo = path.join(f.procDir, "1000", "cmdline");
      assert.equal(spawnSync("mkfifo", [fifo], { windowsHide: true }).status, 0);
      symlinkSync("/proc/self/mem", path.join(f.procDir, "1500", "cmdline")); // abre y falla al leer
      symlinkSync(`/proc/${victima.pid}/cmdline`, path.join(f.procDir, "2001", "cmdline"));
      if (hayJuego) f.agregarProc(3001, ["x", "SteamLaunch"]);
      const p = spawn(TOPE, ["--estado"], { env: f.env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      t.after(() => p.kill("SIGKILL"));
      let salida = "";
      let errores = "";
      p.stdout.on("data", (d) => (salida += d));
      p.stderr.on("data", (d) => (errores += d));
      const fin = once(p, "close");
      const escritor = await open(fifo, "w"); // se abre recién cuando la pasada lo está leyendo
      const muerta = once(victima, "exit");
      victima.kill("SIGKILL");
      await muerta;
      await escritor.write("sleep\0a medio escribir");
      await escritor.close();
      const [codigo] = await fin;
      assert.equal(codigo, 0, errores);
      assert.equal(errores, "");
      assert.match(salida, hayJuego ? /juego: sí \(juego de Steam\)/ : /juego: no/);
    }
  }
});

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

test("trama-tope-juego: entiende la foto real de modo (modos[].gaming.activo) y no confunde viaje activo con cliente conectado", { skip: process.platform !== "linux" }, (t) => {
  const f = systemdFalso(t);
  // Viaje activo ("Moonlight listo") y rendimiento activo, pero gaming.activo=false -> sin tope
  f.fijarModo({ salida: fotoModoReal(false) });
  let pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.deepEqual(pol, { ok: true, juego: "no", motivo: "", slice: SLICE_WORKERS, cuotaPct: null });
  assert.deepEqual(f.llamadas(), []);

  // gaming.activo=true -> aplica CPUQuota=150% en trama-workers.slice
  f.fijarModo({ salida: fotoModoReal(true) });
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.deepEqual(pol, { ok: true, juego: "si", motivo: "modo estado", slice: SLICE_WORKERS, cuotaPct: 150 });
  assert.deepEqual(f.llamadas(), [`--user set-property --runtime ${SLICE_WORKERS} CPUQuota=150%`]);

  // Al salir del juego -> saca el tope (vuelve a infinity)
  f.fijarModo({ salida: fotoModoReal(false) });
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.deepEqual(pol, { ok: true, juego: "no", motivo: "", slice: SLICE_WORKERS, cuotaPct: null });
  assert.equal(f.llamadas().at(-1), `--user set-property --runtime ${SLICE_WORKERS} CPUQuota=`);
  assert.equal(f.cuotaActual(), "infinity");
});

test("trama-tope-juego: distingue cliente de Moonlight conectado de Sunshine sólo escuchando, con el mismo slice y CPUQuota", { skip: process.platform !== "linux" }, (t) => {
  const f = systemdFalso(t);
  f.fijarModo({ salida: fotoModoReal(false) });
  f.fijarSunshine(true);

  // Sunshine sólo escuchando (sin conexiones establecidas) -> sin tope
  f.fijarSs({ salida: "" });
  let pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.equal(pol.ok, true);
  assert.equal(pol.juego, "no");
  assert.deepEqual(f.llamadas(), []);

  // Incluso si ss devolviera líneas LISTEN (peer *:*), no cuenta como cliente conectado
  f.fijarSs({ salida: "LISTEN 0 4096 100.120.178.61:48010 0.0.0.0:*\n" });
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.equal(pol.ok, true);
  assert.equal(pol.juego, "no");
  assert.deepEqual(f.llamadas(), []);

  // Cliente conectado en puerto de Sunshine -> mismo slice y mismo CPUQuota=150%
  f.fijarSs({ salida: "0 0 100.120.178.61:48010 100.77.225.62:54321\n" });
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.deepEqual(pol, {
    ok: true,
    juego: "si",
    motivo: "Sunshine con cliente conectado",
    slice: SLICE_WORKERS,
    cuotaPct: 150,
  });
  assert.deepEqual(f.llamadas(), [`--user set-property --runtime ${SLICE_WORKERS} CPUQuota=150%`]);

  // Al desconectar el cliente -> saca el tope
  f.fijarSs({ salida: "" });
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.deepEqual(pol, { ok: true, juego: "no", motivo: "", slice: SLICE_WORKERS, cuotaPct: null });
  assert.equal(f.llamadas().at(-1), `--user set-property --runtime ${SLICE_WORKERS} CPUQuota=`);
  assert.equal(f.cuotaActual(), "infinity");
});

test("trama-tope-juego: política desconocida falla cerrado y no quita un tope ya aplicado", { skip: process.platform !== "linux" }, (t) => {
  const f = systemdFalso(t);
  // Primero aplica tope con juego real
  f.fijarModo({ salida: fotoModoReal(true) });
  let r = correrTope(f.env, "--estado");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(f.cuotaActual(), "1.500000s");
  assert.equal(f.llamadas().length, 1);

  // 1. `modo` instalado pero falla (rc=1) y sin respaldo positivo -> desconocido y conserva el tope
  f.fijarModo({ rc: 1, salida: "" });
  r = correrTope(f.env, "--estado");
  assert.equal(r.status, 1);
  assert.match(r.stdout, /juego: desconocido/);
  assert.equal(f.cuotaActual(), "1.500000s");
  assert.equal(f.llamadas().length, 1);
  let pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.equal(pol.ok, false);
  assert.equal(pol.juego, "desconocido");

  // 2. `modo` devuelve JSON roto -> desconocido y conserva el tope
  f.fijarModo({ rc: 0, salida: "{roto" });
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.equal(pol.ok, false);
  assert.equal(pol.juego, "desconocido");
  assert.equal(f.cuotaActual(), "1.500000s");

  // 3. `modo` falla, pero Sunshine sí ve cliente conectado -> respaldo positivo aplica/mantiene el tope
  f.fijarSunshine(true);
  f.fijarSs({ salida: "0 0 100.120.178.61:47984 100.77.225.62:50001\n" });
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.equal(pol.ok, true);
  assert.equal(pol.juego, "si");
  assert.equal(pol.cuotaPct, 150);

  // 4. Sin `modo`, con Sunshine vivo pero `ss` roto -> desconocido y conserva el tope
  f.fijarModo({ ausente: true });
  f.fijarSs({ rc: 1, salida: "" });
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.equal(pol.ok, false);
  assert.equal(pol.juego, "desconocido");
  assert.equal(f.cuotaActual(), "1.500000s");

  // 5. `systemctl --user` no responde -> desconocido
  f.fijarSunshine(false);
  f.fijarSystemctlFalla(true);
  pol = verificarPoliticaJuegoLinux({ env: f.env, plat: "linux", scriptTope: TOPE, anda });
  assert.equal(pol.ok, false);
  assert.equal(pol.juego, "desconocido");
});

test("trama-tope-juego: un proceso que muere mientras se lee su línea de comandos no lo deja girando", { skip: process.platform !== "linux", timeout: 30_000 }, async (t) => {
  const f = systemdFalso(t);
  sinNulEnAwk(f); // el bucle de bash es el que podía quedar girando
  // Un proceso de verdad con tantos argumentos que leerlos lleva un rato: se lo mata cuando el script ya abrió su `cmdline`.
  const victima = spawn("sh", ["-c", "read x", "sh", ...Array<string>(100_000).fill("a")], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
  t.after(() => victima.kill("SIGKILL"));
  await once(victima, "spawn");
  const cmdline = `/proc/${victima.pid}/cmdline`;
  mkdirSync(path.join(f.procDir, "2001"));
  symlinkSync(cmdline, path.join(f.procDir, "2001", "cmdline"));
  const leyendo = (pid: number | undefined) => {
    try {
      return readdirSync(`/proc/${pid}/fd`).some((n) => {
        try {
          return readlinkSync(`/proc/${pid}/fd/${n}`) === cmdline;
        } catch {
          return false;
        }
      });
    } catch {
      return false;
    }
  };
  // Leer la línea lleva pocos milisegundos: si el script terminó antes de que se lo viera leyendo, se lo lanza de nuevo.
  const atrapar = async () => {
    for (let i = 0; i < 100; i++) {
      const p = spawn(TOPE, ["--estado"], { env: f.env, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
      t.after(() => p.kill("SIGKILL"));
      const r = { tope: p, salida: "", fin: once(p, "close") };
      p.stdout.on("data", (d) => (r.salida += d));
      await esperarHasta(() => leyendo(p.pid) || p.exitCode !== null, { tope: 10_000, cada: 1 });
      // Quieto hasta que el proceso muera del todo: de un zombi se lee vacío (y corta bien); el error sale recién cuando ya no está.
      p.kill("SIGSTOP");
      if (p.exitCode === null && leyendo(p.pid)) return r;
      p.kill("SIGCONT");
      await r.fin;
    }
    throw new Error("nunca se lo vio leyendo la línea de comandos");
  };
  const corrida = await atrapar();
  const { tope, fin } = corrida;
  const muerta = once(victima, "exit");
  victima.kill("SIGKILL");
  await muerta;
  tope.kill("SIGCONT");
  const reloj = new AbortController();
  // espera-justificada: es el tope que dice que el script quedó girando
  const colgado = setTimeout(() => reloj.abort(), 10_000);
  const codigo = await Promise.race([fin.then(([c]) => c as number), once(reloj.signal, "abort").then(() => "quedó girando")]);
  clearTimeout(colgado);
  assert.equal(codigo, 0);
  assert.match(corrida.salida, /juego: no/);
});

test("trama-tope-juego: ve un juego de Proton por su ejecutable, pero no un proceso que sólo nombra steamapps en los argumentos", { skip: process.platform !== "linux" }, async (t) => {
  // 1. Prueba determinista con /proc falso (cubre ruido, Proton, reaper y SteamLaunch sin carreras)
  const f = systemdFalso(t);
  f.agregarProc(1001, ["sleep", "30", "steamapps/common/x"]);
  let r = correrTope(f.env, "--estado");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /juego: no/);
  assert.deepEqual(f.llamadas(), []);

  f.agregarProc(1002, ["Z:\\home\\x\\steamapps\\common\\rocketleague\\Binaries\\Win64\\RocketLeague.exe"]);
  r = correrTope(f.env, "--estado");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /juego: sí \(juego de Steam\)/);
  assert.equal(f.llamadas().at(-1), "--user set-property --runtime trama-workers.slice CPUQuota=150%");

  // 2. Prueba contra /proc real con procesos que permanecen vivos (`sh -c 'read _'` con stdin abierto;
  //    antes `sleep 30 steamapps/common/x` salía con error en ~1 ms y generaba ENOENT/timeout bajo carga).
  const real = systemdFalso(t, { procReal: true });
  const lanzarVivo = (argv0: string, ...args: string[]) => {
    const h = spawn("sh", ["-c", "read _", "--", ...args], { argv0, stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
    t.after(() => {
      try {
        h.stdin?.destroy();
      } catch {
        /* nada */
      }
      h.kill("SIGKILL");
    });
    return h;
  };
  const leerCmdline = (pid: number | undefined): string => {
    if (!pid) return "";
    try {
      return readFileSync(`/proc/${pid}/cmdline`, "utf8");
    } catch {
      return "";
    }
  };

  const ruido = lanzarVivo("sh", "steamapps/common/x");
  await esperarHasta(() => ruido.exitCode === null && leerCmdline(ruido.pid).includes("steamapps"));
  r = correrTope(real.env, "--estado");
  assert.equal(ruido.exitCode, null, "el proceso de ruido tiene que seguir vivo durante la lectura de /proc");
  assert.equal(r.status, 0, r.stderr);
  // la máquina de prueba podría tener un juego de Steam abierto de verdad: sólo se exige que el ruido no lo sea
  if (!/juego de Steam/.test(r.stdout)) assert.match(r.stdout, /juego: no/);
  else t.diagnostic("hay un juego de Steam abierto en esta máquina: no se puede probar el caso sin juego");

  const juego = lanzarVivo("Z:\\home\\x\\steamapps\\common\\rocketleague\\Binaries\\Win64\\RocketLeague.exe");
  await esperarHasta(() => juego.exitCode === null && leerCmdline(juego.pid).includes("RocketLeague"));
  r = correrTope(real.env, "--estado");
  assert.equal(juego.exitCode, null, "el proceso del juego tiene que seguir vivo durante la lectura de /proc");
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /juego: sí \(juego de Steam\)/);
  assert.equal(real.llamadas().at(-1), "--user set-property --runtime trama-workers.slice CPUQuota=150%");
});
