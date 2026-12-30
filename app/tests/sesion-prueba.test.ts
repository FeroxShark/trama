// Las pruebas y las capturas no ven la sesión de la persona (tablero #3069): toda ventana de Electron o Chrome pasa por
// scripts/electron-aislado.mjs, y un bus de D-Bus propio de una prueba no abre el portal del escritorio.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { aislarEnv } from "../electron/cli/pa/ramas.ts";
import { argsSinPantalla, esRunReal, PORTALES_TAPADOS, sinSesionReal, taparPortales } from "../electron/sesion-prueba.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const GUARDIA = path.join(raiz, "..", "motor", "scripts", "guardia_pruebas.py");
const linux = { skip: process.platform !== "linux" && "sólo Linux: en el resto no hay /run/user, D-Bus de sesión ni portales que tapar" };
/** Un entorno como el de la sesión, inventado. */
const SESION = {
  WAYLAND_DISPLAY: "wayland-1", WAYLAND_SOCKET: "3", DISPLAY: ":1", SWAYSOCK: "/x", HYPRLAND_INSTANCE_SIGNATURE: "abc", PIPEWIRE_REMOTE: "p", PULSE_SERVER: "s",
  XDG_RUNTIME_DIR: "/run/user/4321", DBUS_SESSION_BUS_ADDRESS: "unix:path=/run/user/4321/bus",
};

// Los que abren una ventana a propósito fuera del arnés, y por qué. Agregar uno acá es decidir que ve la sesión real.
const A_PROPÓSITO: Record<string, string> = {
  "electron-aislado.mjs": "es el arnés",
  "dev.mjs": "`npm run dev`: la ventana de quien desarrolla (un worker no la abre: corta con PA_CORRIDA)",
  "dev/bench.sh": "mide cuadros en la pantalla de verdad (un worker no lo corre: corta con PA_CORRIDA)",
  "dev/captura-maqueta.cjs": "corre adentro de Electron: lo abre electron-aislado.mjs",
  "achicar-video/ventana.cjs": "corre adentro de Electron: lo abre prueba-achicar-video.mjs con lanzarElectron",
  "instalar.sh": "instala la app de la persona",
  "portada/driver.py": "adentro de bwrap, con un compositor anidado (portada/sandbox.sh)",
};
const ABRE = /electron\/dist|"electron", "dist"|from "electron"|require\("electron"\)|google-chrome|chromium-browser/;
/** Lo que un script de scripts/ hace mal para abrir una ventana, o "". */
function mal(texto: string): string {
  const lineas = texto.split("\n").filter((l) => !/^\s*(\/\/|#|\*)/.test(l)).join("\n");
  if (/lanzarElectron|electron-aislado\.mjs/.test(lineas)) return /spawn(Sync)?\(\s*(electron|ELECTRON)\b|electron\/dist\/electron"\)?, \[/.test(lineas) ? "abre Electron sin lanzarElectron" : "";
  return ABRE.test(lineas) ? "nombra Electron o Chrome sin pasar por electron-aislado.mjs" : "";
}

test("ningún script abre Electron o Chrome sin el aislamiento", () => {
  const dir = path.join(raiz, "scripts");
  const archivos = readdirSync(dir, { recursive: true, encoding: "utf8" }).map((f) => f.replaceAll("\\", "/")).filter((f) => /\.(mjs|cjs|js|ts|sh|py)$/.test(f) && !f.startsWith("fixtures/"));
  assert.ok(archivos.filter((f) => f.startsWith("prueba-")).length > 30, "no encontró las pruebas de pantalla");
  const malos = archivos.filter((f) => !(f in A_PROPÓSITO)).map((f) => [f, mal(readFileSync(path.join(dir, f), "utf8"))]).filter(([, m]) => m);
  assert.deepEqual(malos, [], "abrí la ventana con lanzarElectron (scripts/electron-aislado.mjs)");
  for (const f of ["dev.mjs", "dev/bench.sh"]) assert.match(readFileSync(path.join(dir, f), "utf8"), /PA_CORRIDA/, f);
});

test("la regla ve una ventana abierta por afuera", () => {
  assert.ok(mal('const app = spawn(path.join(raiz, "node_modules/electron/dist/electron"), [raiz], { env });'));
  assert.ok(mal('import { lanzarElectron, ELECTRON } from "./electron-aislado.mjs";\nspawn(ELECTRON, [raiz]);'));
  assert.ok(mal('const nav = spawn("google-chrome-stable", ["--headless=new"]);'));
  assert.equal(mal('import { lanzarElectron } from "./electron-aislado.mjs";\nlanzarElectron([raiz], { env });'), "");
});

test("sinSesionReal: sin pantalla, compositor, D-Bus ni audio; un XDG_RUNTIME_DIR propio se respeta", linux, () => {
  const e = sinSesionReal({ ...SESION, PATH: "/bin" }, "/tmp/propio", 4321);
  assert.deepEqual(e, { PATH: "/bin", XDG_RUNTIME_DIR: "/tmp/propio", DBUS_SESSION_BUS_ADDRESS: "unix:path=/tmp/propio/sin-bus" });
  assert.equal(sinSesionReal({}, "/tmp/propio", 4321).XDG_RUNTIME_DIR, "/tmp/propio", "sin la variable todos caen en la real");
  assert.equal(sinSesionReal({ XDG_RUNTIME_DIR: "/tmp/otro" }, "/tmp/propio", 4321).XDG_RUNTIME_DIR, "/tmp/otro");
  assert.equal(esRunReal("/run/user/4321/trama", 4321), true);
  assert.equal(esRunReal("/run/user/43210", 4321), false);
});

test("argsSinPantalla: siempre headless, aunque se pida otra cosa, y respeta el tamaño dado", () => {
  assert.deepEqual(argsSinPantalla(["app", "--ozone-platform=wayland"]), ["app", "--ozone-platform=headless", "--ozone-override-screen-size=1920,1200"]);
  assert.deepEqual(argsSinPantalla(["app", "--ozone-override-screen-size=9,9"]), ["app", "--ozone-override-screen-size=9,9", "--ozone-platform=headless"]);
});

test("importar electron-aislado.mjs limpia el proceso, y lanzarElectron aunque le pasen el entorno de la sesión", linux, () => {
  const real = `/run/user/${process.getuid!()}`;
  const env = { ...process.env, ...SESION, XDG_RUNTIME_DIR: real, DBUS_SESSION_BUS_ADDRESS: `unix:path=${real}/bus` };
  const guion = `const crudo = { ...process.env };
    const m = await import("./scripts/electron-aislado.mjs");
    console.log(JSON.stringify({ proceso: { ...process.env }, app: m.preparar(["app"], crudo), nodo: m.preparar(["motor.js"], { ...crudo, ELECTRON_RUN_AS_NODE: "1" }).args }));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", guion], { cwd: raiz, env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const { proceso, app, nodo } = JSON.parse(r.stdout) as { proceso: Record<string, string>; app: { args: string[]; env: Record<string, string> }; nodo: string[] };
  for (const e of [proceso, app.env]) {
    for (const k of ["WAYLAND_DISPLAY", "WAYLAND_SOCKET", "DISPLAY", "HYPRLAND_INSTANCE_SIGNATURE", "PIPEWIRE_REMOTE", "PULSE_SERVER"]) assert.equal(e[k], undefined, k);
    assert.equal(esRunReal(e.XDG_RUNTIME_DIR), false);
    assert.equal(e.DBUS_SESSION_BUS_ADDRESS, `unix:path=${e.XDG_RUNTIME_DIR}/sin-bus`);
  }
  assert.ok(app.args.includes("--ozone-platform=headless"));
  assert.deepEqual(nodo, ["motor.js"], "como Node no hay pantalla que elegir");
  assert.equal(existsSync(proceso.XDG_RUNTIME_DIR), false, "el directorio propio se borra al salir");
});

test("esta misma prueba corre sin la sesión real (scripts/test.mjs)", linux, () => {
  for (const k of ["WAYLAND_DISPLAY", "DISPLAY", "HYPRLAND_INSTANCE_SIGNATURE"]) assert.equal(process.env[k], undefined, k);
  assert.equal(esRunReal(process.env.XDG_RUNTIME_DIR), false);
  assert.match(process.env.DBUS_SESSION_BUS_ADDRESS ?? "", /\/sin-bus$/);
});

const tapados = (base: string) => readdirSync(path.join(base, "dbus-1", "services")).sort();
const ESPERADOS = PORTALES_TAPADOS.map((n) => `${n}.service`).sort();

test("la guardia de Python y aislarEnv tapan los mismos portales", linux, () => {
  const e = aislarEnv({ HOME: "/home/x", PATH: "/bin" }, carpetaTemporal("portales-"));
  for (const b of [e.XDG_RUNTIME_DIR!, e.XDG_DATA_HOME!]) assert.deepEqual(tapados(b), ESPERADOS);
  const r = spawnSync("python3", [GUARDIA, "--", "sh", "-c", 'ls "$XDG_RUNTIME_DIR/dbus-1/services"; echo --; ls "$XDG_DATA_HOME/dbus-1/services"'], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.split("--\n").map((s) => s.trim().split("\n").sort()), [ESPERADOS, ESPERADOS]);
});

const sinHerramientas = process.platform !== "linux" || ["/usr/bin/dbus-run-session", "/usr/bin/dbus-send"].some((b) => !existsSync(b));
test("un dbus-daemon propio de la prueba no abre el portal: su servicio es el tapado", { skip: sinHerramientas }, () => {
  const base = carpetaTemporal("bus-");
  const [run, datos] = [path.join(base, "run"), path.join(base, "datos")];
  mkdirSync(run, { mode: 0o700 });
  const pedir = () =>
    PORTALES_TAPADOS.map((n) => {
      const r = spawnSync("dbus-run-session", ["--", "dbus-send", "--session", "--print-reply", "--dest=org.freedesktop.DBus", "/", "org.freedesktop.DBus.StartServiceByName", `string:${n}`, "uint32:0"], {
        env: { PATH: process.env.PATH, HOME: base, XDG_RUNTIME_DIR: run, XDG_DATA_HOME: datos }, encoding: "utf8", timeout: 20_000,
      });
      return `${r.status} ${r.stderr}`;
    });
  // Cada carpeta alcanza sola: una prueba puede cambiar una de las dos.
  taparPortales(datos);
  for (const r of pedir()) assert.match(r, /^1 .*(exited with status 1|Spawn\.ChildExited)/s);
});
