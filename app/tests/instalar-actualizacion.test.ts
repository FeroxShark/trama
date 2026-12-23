// Actualizar con motor/scripts/instalar-producto.sh sobre una Trama ya instalada: qué se vuelve a bajar y en qué orden. Todo en un tmp
// con HOME propio, y `npm`, `systemctl` y el install.js de Electron de mentira: no se baja ni se reinicia nada de verdad.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { esperarHasta } from "./esperar.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, closeSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const repo = path.join(import.meta.dirname, "..");
const instalador = path.join(repo, "..", "motor", "scripts", "instalar-producto.sh");
const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-actualizar-"));
const srv = http.createServer((_, res) => res.end("ok"));
// Algo que conteste en el puerto del motor, para no esperar los 20 s de motor_arriba.
await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
after(() => {
  srv.close();
  rmSync(tmp, { recursive: true, force: true });
});
const comoRoot = process.getuid?.() === 0 && "corre como root (el instalador del producto haría el paso apt)";

function ejecutable(ruta: string, texto: string) {
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, texto);
  chmodSync(ruta, 0o755);
}

/** `npm ci` borra node_modules y deja un Electron sin binario, de la versión del lock; `npm run build` deja el build. */
const NPM = `#!/bin/sh
echo "npm $1" >>"$PRUEBA_LOG"
case "$1" in
  ci) [ -z "$PRUEBA_NPM_FALLA" ] || { rm -rf node_modules; exit 1; }
      rm -rf node_modules; mkdir -p node_modules/.bin node_modules/electron
      for b in tsc vite; do printf '#!/bin/sh\\n' >node_modules/.bin/$b; chmod +x node_modules/.bin/$b; done
      v=$(sed -n 's/.*"electron-prueba": "\\(.*\\)".*/\\1/p' package-lock.json)
      echo "{\\"version\\":\\"$v\\"}" >node_modules/electron/package.json
      cat >node_modules/electron/install.js <<'JS'
const fs = require("fs");
const { version } = require("./package.json");
fs.appendFileSync(process.env.PRUEBA_LOG, "electron " + version + "\\n");
if (process.env.PRUEBA_ELECTRON_FALLA) process.exit(1);
fs.mkdirSync(__dirname + "/dist", { recursive: true });
fs.writeFileSync(__dirname + "/dist/electron", "#!/bin/sh\\n# " + version + "\\n", { mode: 0o755 });
fs.writeFileSync(__dirname + "/dist/version", version);
fs.writeFileSync(__dirname + "/path.txt", "electron");
JS
      ;;
  run) mkdir -p dist dist-electron; cp package.json dist/index.html; : >dist-electron/motor.js; : >dist-electron/main.js ;;
esac
exit 0
`;
/** Anota las llamadas; al reiniciar el motor, además, qué Electron hay puesto y qué pasos dijo ya el registro. */
const SYSTEMCTL = `#!/bin/sh
case "$*" in
  *is-enabled*) exit 1 ;;
  *"try-restart trama-motor"*)
    e=$(tail -n 1 "$HOME/.local/share/trama/app/node_modules/electron/dist/electron" 2>/dev/null | tr -d '# ')
    p=$(sed -n 's/^paso  *//p' "$PRUEBA_REGISTRO" | tr '\\n' ' ')
    echo "reinicia el motor: electron \${e:-falta}; pasos \${p% }" >>"$PRUEBA_LOG" ;;
esac
exit 0
`;

function casa(nombre: string) {
  const dir = path.join(tmp, nombre);
  const home = path.join(dir, "home");
  const bin = path.join(dir, "bin");
  const fuente = path.join(dir, "fuente");
  const log = path.join(dir, "log");
  const registro = path.join(dir, "registro");
  mkdirSync(home, { recursive: true });
  ejecutable(path.join(bin, "npm"), NPM);
  ejecutable(path.join(bin, "systemctl"), SYSTEMCTL);
  for (const d of ["scripts/instalar.sh", "scripts/registrar-hook.mjs", "systemd", "public/favicon.svg", "public/icon.png"])
    cpSync(path.join(repo, d), path.join(fuente, d), { recursive: true });
  const app = path.join(home, ".local", "share", "trama", "app");
  const nm = path.join(app, "node_modules");
  return {
    app, dir, bin,
    lanzador: path.join(home, ".local", "bin", "trama"),
    electron: path.join(nm, "electron", "dist", "electron"),
    huellaDeps: path.join(nm, ".lock-huella"),
    huellaElectron: path.join(nm, "electron", ".trama-huella"),
    /** Las fuentes de una versión de Trama, con esos paquetes. */
    version(v: string, deps: { electron: string; otra?: string }) {
      writeFileSync(path.join(fuente, "package.json"), JSON.stringify({ name: "trama", version: v }));
      const lock = { name: "trama", version: v, lockfileVersion: 3, packages: { "": { name: "trama", version: v }, "node_modules/electron": { "electron-prueba": deps.electron }, "node_modules/otra": { version: deps.otra ?? "1.0.0" } } };
      writeFileSync(path.join(fuente, "package-lock.json"), JSON.stringify(lock, null, 2));
    },
    /** Corre el instalador como lo corre Actualizar (la salida a un archivo). Devuelve lo que hizo y lo que dijo. */
    async instalar(extra: Record<string, string> = {}) {
      writeFileSync(log, "");
      const env = {
        ...process.env, USER: "trama", HOME: home, XDG_DATA_HOME: path.join(home, ".local", "share"), XDG_CONFIG_HOME: path.join(home, ".config"), XDG_RUNTIME_DIR: dir,
        PATH: `${bin}:${process.env.PATH}`, TRAMA_INSTALAR_CLI: "0", TRAMA_PUERTO: String((srv.address() as { port: number }).port), TRAMA_SIN_REINICIO_VENTANA: "1",
        WAYLAND_DISPLAY: "", DISPLAY: "", PRUEBA_LOG: log, PRUEBA_REGISTRO: registro, ...extra,
      };
      const fd = openSync(registro, "w");
      const status = await new Promise<number | null>((res) => spawn("bash", [instalador, "--app", fuente, "--escritorio"], { env, stdio: ["ignore", fd, fd] }).on("close", res));
      closeSync(fd);
      const dicho = readFileSync(registro, "utf8");
      assert.equal(status, 0, dicho);
      return { hizo: readFileSync(log, "utf8").trim().split("\n"), dicho };
    },
  };
}
const versionDe = (ruta: string) => JSON.parse(readFileSync(ruta, "utf8")).version as string;
const bajo = (hizo: string[]) => hizo.filter((l) => l === "npm ci" || l.startsWith("electron "));
const shaEntero = (ruta: string) => createHash("sha256").update(readFileSync(ruta)).digest("hex").slice(0, 16);

test("una versión nueva con las mismas dependencias no reinstala paquetes ni toca Electron", { skip: comoRoot }, async () => {
  const c = casa("iguales");
  c.version("0.1.0", { electron: "44.0.0" });
  assert.deepEqual(bajo((await c.instalar()).hizo), ["npm ci", "electron 44.0.0"]);
  const antes = statSync(c.electron);
  c.version("0.1.1", { electron: "44.0.0" });
  const r = await c.instalar();
  assert.deepEqual(bajo(r.hizo), [], r.dicho);
  assert.ok(r.hizo.includes("npm run"), "compila la versión nueva");
  assert.equal(versionDe(path.join(c.app, "dist", "index.html")), "0.1.1");
  const ahora = statSync(c.electron);
  assert.deepEqual([ahora.ino, ahora.mtimeMs], [antes.ino, antes.mtimeMs], "el binario es el mismo, sin tocar");
  assert.match(r.dicho, /^ok\s+app de escritorio: /m);
});

test("las huellas de un instalador de antes (el sha del lock entero) no fuerzan una reinstalación; una que no se entiende, una sola vez", { skip: comoRoot }, async () => {
  const c = casa("viejas");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const vieja = shaEntero(path.join(c.app, "package-lock.json"));
  writeFileSync(c.huellaDeps, `${vieja}\n`);
  writeFileSync(c.huellaElectron, `${vieja}\n`);
  c.version("0.1.1", { electron: "44.0.0" });
  let r = await c.instalar();
  assert.deepEqual(bajo(r.hizo), [], r.dicho);

  writeFileSync(c.huellaDeps, "quien-sabe\n");
  c.version("0.1.2", { electron: "44.0.0" });
  r = await c.instalar();
  assert.equal(r.hizo.filter((l) => l === "npm ci").length, 1, r.dicho);
  c.version("0.1.3", { electron: "44.0.0" });
  r = await c.instalar();
  assert.deepEqual(bajo(r.hizo), [], r.dicho);
});

test("un Electron nuevo queda entero antes de reiniciar el motor, y no se escribe encima del que está en uso", { skip: comoRoot }, async () => {
  const c = casa("electron");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  // El que corre la ventana: por este enlace se ve si alguien le escribe encima.
  const enUso = path.join(c.dir, "en-uso");
  linkSync(c.electron, enUso);
  c.version("0.1.1", { electron: "45.0.0" });
  const r = await c.instalar();
  assert.deepEqual(bajo(r.hizo), ["npm ci", "electron 45.0.0"], r.dicho);
  const reinicio = r.hizo.findIndex((l) => l.startsWith("reinicia el motor"));
  assert.match(r.hizo[reinicio] ?? "", /electron 45\.0\.0/, "al reiniciar el motor ya está el nuevo");
  assert.ok(r.hizo.indexOf("electron 45.0.0") < reinicio);
  // Los pasos que ve la persona: lo que se baja va antes de «compilando», y «motor» empieza cuando el motor se reinicia de verdad.
  assert.match(r.hizo[reinicio], /pasos compilando motor$/);
  assert.deepEqual([...r.dicho.matchAll(/^paso +(\w+)$/gm)].map((m) => m[1]), ["compilando", "motor", "ventana"]);
  assert.ok(r.dicho.indexOf("bajando Electron") < r.dicho.indexOf("paso   compilando"), r.dicho);
  assert.match(readFileSync(enUso, "utf8"), /44\.0\.0/, "el viejo quedó como estaba");
  assert.notEqual(statSync(enUso).ino, statSync(c.electron).ino);

  // Cambia otro paquete y Electron no: es el mismo archivo, sin bajarlo.
  const ino = statSync(c.electron).ino;
  c.version("0.1.2", { electron: "45.0.0", otra: "2.0.0" });
  const s = await c.instalar();
  assert.deepEqual(bajo(s.hizo), ["npm ci"], s.dicho);
  assert.equal(statSync(c.electron).ino, ino);
  assert.match(s.hizo.find((l) => l.startsWith("reinicia el motor")) ?? "", /electron 45\.0\.0/);
  for (const resto of [".deps-nuevo", ".build-viejo", ".build-nuevo", "node_modules/.electron-nuevo"]) assert.equal(existsSync(path.join(c.app, resto)), false, resto);
});

test("si no se pudo bajar Electron o los paquetes, queda andando la versión de antes, entera y sin reiniciar el motor", { skip: comoRoot }, async () => {
  const c = casa("falla");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  c.version("0.1.1", { electron: "45.0.0" });
  for (const falla of ["PRUEBA_ELECTRON_FALLA", "PRUEBA_NPM_FALLA"]) {
    const r = await c.instalar({ [falla]: "1" });
    assert.match(r.dicho, /^AVISO {2}app: /m, falla);
    assert.equal(r.hizo.some((l) => l.startsWith("reinicia el motor")), false, falla);
    assert.equal(versionDe(path.join(c.app, "dist", "index.html")), "0.1.0", falla);
    assert.match(readFileSync(c.electron, "utf8"), /44\.0\.0/, falla);
  }
  const r = await c.instalar();
  assert.equal(versionDe(path.join(c.app, "dist", "index.html")), "0.1.1", r.dicho);
  assert.match(readFileSync(c.electron, "utf8"), /45\.0\.0/);
});

test("el lanzador espera a un Electron a medio escribir en vez de salir con 126 (systemd insistiría hasta rendirse)", { skip: comoRoot }, async () => {
  const c = casa("lanzador");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const durmio = path.join(c.dir, "durmio");
  ejecutable(path.join(c.bin, "sleep"), `#!/bin/sh\necho x >>'${durmio}'\nexec /bin/sleep 0.1\n`);
  const fd = openSync(c.electron, "r+");
  const sale = new Promise<number | null>((res) =>
    spawn(c.lanzador, [], { env: { ...process.env, HOME: path.join(c.dir, "home"), XDG_RUNTIME_DIR: c.dir, TRAMA_UNIDAD: "1", PATH: `${c.bin}:${process.env.PATH}` }, stdio: "ignore" }).on("close", res));
  await esperarHasta(() => existsSync(durmio), { tope: 15_000 });
  closeSync(fd);
  assert.equal(await sale, 0);
});
