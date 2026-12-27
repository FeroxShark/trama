// Actualizar con motor/scripts/instalar-producto.sh sobre una Trama ya instalada: qué se vuelve a bajar y en qué orden. Todo en un tmp
// con HOME propio, y `npm`, `systemctl`, `curl` y el install.js de Electron de mentira: no se baja ni se reinicia nada de verdad.
import { after, describe } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { esperarHasta } from "./esperar.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, closeSync, cpSync, existsSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const repo = path.join(import.meta.dirname, "..");
const instalador = path.join(repo, "..", "motor", "scripts", "instalar-producto.sh");
const tmp = carpetaTemporal("trama-actualizar-");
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
  run) if [ -n "$PRUEBA_COMPILA_ESPERA" ]; then mkdir -p dist; : >dist/a-medias; : >"$PRUEBA_COMPILA_ESPERA.llego"; while [ ! -e "$PRUEBA_COMPILA_ESPERA" ]; do /bin/sleep 0.05; done; fi
      if [ "$PRUEBA_FRENA" = compilar ]; then mkdir -p dist; : >dist/a-medias; : >"$PRUEBA_FRENADO"; exec sleep 60; fi
      [ -z "$PRUEBA_BUILD_FALLA" ] || exit 1
      mkdir -p dist dist-electron; cp package.json dist/index.html; : >dist-electron/motor.js; : >dist-electron/main.js
      [ -z "$PRUEBA_MOTOR" ] || cp "$PRUEBA_MOTOR" dist-electron/motor.js ;;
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
    # El motor nuevo: algo que queda vivo después del instalador.
    if [ -n "$PRUEBA_QUEDA_VIVO" ]; then /bin/sleep 60 & echo $! >"$PRUEBA_QUEDA_VIVO"; fi
    if [ "$PRUEBA_FRENA" = reiniciar ]; then : >"$PRUEBA_FRENADO"; exec sleep 60; fi
    echo "reinicia el motor: electron \${e:-falta}; pasos \${p% }" >>"$PRUEBA_LOG" ;;
esac
exit 0
`;

/** `mv` de verdad, salvo para frenarse justo antes de cambiar una versión por la otra, o para no saber cambiarlas de una. */
const MV = `#!/bin/sh
case "$1" in --exchange)
  if [ "$PRUEBA_FRENA" = cambiar ]; then : >"$PRUEBA_FRENADO"; exec sleep 60; fi
  if [ "$PRUEBA_FRENA" = guardar ]; then /bin/mv "$@" || exit 1; : >"$PRUEBA_FRENADO"; exec sleep 60; fi
  [ -z "$PRUEBA_SIN_CAMBIO" ] || exit 1 ;;
esac
exec /bin/mv "$@"
`;
/** `sync` corre con la versión nueva ya compilada y antes del cambio: acá se frena hasta que exista el archivo, o rompe lo compilado. */
const SYNC = `#!/bin/sh
[ "$1" = -f ] || exit 0
if [ -n "$PRUEBA_SYNC_ESPERA" ]; then : >"$PRUEBA_SYNC_ESPERA.llego"; while [ ! -e "$PRUEBA_SYNC_ESPERA" ]; do /bin/sleep 0.05; done; fi
[ ! -s "$2/.por-guardar" ] || echo "sync con la marca" >>"$PRUEBA_LOG"
[ -z "$PRUEBA_ROMPE" ] || (cd "$2" && eval "$PRUEBA_ROMPE")
exit 0
`;
/** `rm` de verdad, salvo para cortarse a medio borrar la carpeta de trabajo (ya sin la marca de sin confirmar). */
const RM = `#!/bin/sh
if [ "$PRUEBA_FRENA" = borrar ]; then
  for a; do case "$a" in */preparada/directa/app) /bin/rm -f "$a/.sin-confirmar"; : >"$PRUEBA_FRENADO"; exec sleep 60 ;; esac; done
fi
exec /bin/rm "$@"
`;
/** Todo lo que hay en una carpeta, con su inodo y su fecha: si algo lo tocó, cambia. */
function foto(dir: string): string[] {
  return (readdirSync(dir, { recursive: true }) as string[]).sort().map((f) => {
    const e = lstatSync(path.join(dir, f));
    return `${f} ${e.ino} ${e.isDirectory() ? "" : `${e.mtimeMs} ${e.size}`}`;
  });
}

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
  ejecutable(path.join(bin, "mv"), MV);
  ejecutable(path.join(bin, "sync"), SYNC);
  ejecutable(path.join(bin, "rm"), RM);
  ejecutable(path.join(bin, "curl"), "#!/bin/sh\nprintf 200\n"); // nada sale a la red
  const frenado = path.join(dir, "frenado");
  for (const d of ["scripts/instalar.sh", "scripts/registrar-hook.mjs", "systemd", "public/favicon.svg", "public/icon.png"])
    cpSync(path.join(repo, d), path.join(fuente, d), { recursive: true });
  const app = path.join(home, ".local", "share", "trama", "app");
  const nm = path.join(app, "node_modules");
  const preparada = path.join(home, ".local", "share", "trama", "preparada");
  return {
    app, dir, bin, home, preparada,
    candado: path.join(home, ".local", "share", "trama", ".instalar.lock"),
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
    /** La versión de cada pieza instalada: una sola si está entera. */
    puesta() {
      const v = [path.join(app, "package.json"), path.join(app, "dist", "index.html")].map(versionDe);
      assert.ok(existsSync(path.join(app, "dist-electron", "motor.js")) && existsSync(path.join(nm, "electron", "dist", "electron")), "está entera");
      assert.equal(new Set(v).size, 1, `mezcla de versiones: ${v}`);
      return v[0];
    },
    /** Prepara la versión de la fuente, como la app (electron/preparar-trama.ts). Devuelve la carpeta. */
    async preparar(v: string, extra: Record<string, string> = {}, sale = 0) {
      const d = path.join(preparada, `v${v}`);
      mkdirSync(d, { recursive: true });
      writeFileSync(path.join(d, ".trama-preparada"), "");
      return { carpeta: d, ...(await this.instalar(extra, ["--preparar", d, "--tag", `v${v}`, "--commit", "c0"], sale)) };
    },
    /** El entorno de prueba: nada de la casa ni de los programas de verdad. */
    entorno(extra: Record<string, string>, salida = registro) {
      return {
        ...process.env, USER: "trama", HOME: home, XDG_DATA_HOME: path.join(home, ".local", "share"), XDG_CONFIG_HOME: path.join(home, ".config"), XDG_RUNTIME_DIR: dir,
        HILOS_STATE: path.join(home, ".local", "state", "hilos"), HILOS_TAILSCALE: path.join(bin, "tailscale"),
        PATH: `${bin}:${process.env.PATH}`, TRAMA_INSTALAR_CLI: "0", TRAMA_PUERTO: String((srv.address() as { port: number }).port), TRAMA_SIN_REINICIO_VENTANA: "1",
        TRAMA_MOTOR_ESTABLE_S: "0", WAYLAND_DISPLAY: "", DISPLAY: "", PRUEBA_LOG: log, PRUEBA_REGISTRO: salida, PRUEBA_FRENADO: frenado, ...extra,
      };
    },
    /** Lanza el instalador con la salida a ese archivo, sin esperarlo. */
    lanzar(extra: Record<string, string>, mas: string[], salida: string) {
      const env = this.entorno(extra, salida);
      const fd = openSync(salida, "w");
      const hijo = spawn("bash", [instalador, "--app", fuente, ...mas], { env, detached: true, stdio: ["ignore", fd, fd] });
      closeSync(fd);
      return { hijo, fin: new Promise<number | null>((res) => hijo.on("close", res)) };
    },
    /** Corre el instalador como lo corre Actualizar (la salida a un archivo). Devuelve lo que hizo y lo que dijo. Con PRUEBA_FRENA lo mata ahí. */
    async instalar(extra: Record<string, string> = {}, mas: string[] = ["--escritorio"], sale = 0) {
      writeFileSync(log, "");
      rmSync(frenado, { force: true });
      const { hijo, fin } = this.lanzar(extra, mas, registro);
      if (extra.PRUEBA_FRENA) {
        await esperarHasta(() => existsSync(frenado), { tope: 30_000 });
        process.kill(-hijo.pid!, "SIGKILL");
      }
      const status = await fin;
      const dicho = readFileSync(registro, "utf8");
      assert.equal(status, extra.PRUEBA_FRENA ? null : sale, dicho);
      return { hizo: readFileSync(log, "utf8").trim().split("\n"), dicho };
    },
  };
}
const versionDe = (ruta: string) => JSON.parse(readFileSync(ruta, "utf8")).version as string;
const bajo = (hizo: string[]) => hizo.filter((l) => l === "npm ci" || l.startsWith("electron "));
const shaEntero = (ruta: string) => createHash("sha256").update(readFileSync(ruta)).digest("hex").slice(0, 16);

/** 0 si nadie tiene el candado. */
const candadoLibre = (ruta: string) => new Promise<number | null>((res) => spawn("flock", ["-n", ruta, "true"], { stdio: "ignore" }).on("close", res));

// Cada una en su casa: de a cuatro a la vez (de a una tardan más de un minuto).
describe("instalar encima de una Trama andando", { concurrency: 4 }, () => {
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

test("preparar deja la versión nueva lista sin tocar lo instalado ni reiniciar nada; aplicarla no compila y reinicia una vez", { skip: comoRoot }, async () => {
  const c = casa("preparar");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const antes = foto(c.app);
  const home = readdirSync(c.home).sort();
  c.version("0.1.1", { electron: "45.0.0" });
  const p = await c.preparar("0.1.1");
  assert.deepEqual(p.hizo, ["npm ci", "electron 45.0.0", "npm run"], p.dicho);
  assert.deepEqual(foto(c.app), antes, "lo instalado, igual byte por byte");
  assert.deepEqual(readdirSync(c.home).sort(), home);
  assert.match(readFileSync(path.join(p.carpeta, "lista"), "utf8"), /^tag v0\.1\.1\ncommit c0\nfuentes \w{16}\nbuild \w{16}\n$/);

  const r = await c.instalar({}, ["--escritorio", "--preparada", p.carpeta]);
  assert.deepEqual(r.hizo.filter((l) => l.startsWith("npm") || l.startsWith("electron")), [], r.dicho);
  assert.equal(r.hizo.filter((l) => l.startsWith("reinicia el motor: electron 45.0.0; pasos motor")).length, 1, r.hizo.join("\n"));
  assert.doesNotMatch(r.dicho, /^AVISO\s+app/m);
  assert.equal(c.puesta(), "0.1.1");
  assert.deepEqual(readdirSync(c.preparada), ["anterior"], "de lo preparado sólo queda la copia de la de antes");
  assert.equal(existsSync(path.join(c.app, ".reinicio-pendiente")), false);
});

test("lo preparado que no sirve (de otra versión, a medias, tocado) no se usa: se compila como siempre, sin contarlo como falla", { skip: comoRoot }, async () => {
  const c = casa("no-sirve");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const casos: [string, (d: string) => void][] = [
    ["es de otra versión", () => c.version("0.1.9", { electron: "44.0.0" })],
    ["quedó a medias", (d) => rmSync(path.join(d, "lista"))],
    ["lo compilado no está completo", (d) => appendFileSync(path.join(d, "app", "dist-electron", "main.js"), "// de más")],
    ["le falta Electron", (d) => rmSync(path.join(d, "app", "node_modules", "electron", "dist"), { recursive: true })],
  ];
  for (const [i, [motivo, romper]] of casos.entries()) {
    c.version(`0.2.${i}`, { electron: "44.0.0" });
    const p = await c.preparar(`0.2.${i}`);
    romper(p.carpeta);
    const r = await c.instalar({}, ["--escritorio", "--preparada", p.carpeta]);
    assert.ok(r.dicho.includes(`lo preparado no se usa (${motivo})`), `${motivo}: ${r.dicho}`);
    assert.ok(r.hizo.includes("npm run"), motivo);
    assert.doesNotMatch(r.dicho, /^AVISO\s+app/m, motivo);
    assert.equal(c.puesta(), i === 0 ? "0.1.9" : `0.2.${i}`);
    assert.deepEqual(readdirSync(c.preparada), ["anterior"], motivo);
  }
});

test("si la compilación falla, lo instalado no cambia ni un archivo (package.json incluido) y se puede reintentar", { skip: comoRoot }, async () => {
  const c = casa("compila-mal");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const antes = foto(c.app);
  c.version("0.1.1", { electron: "44.0.0" });
  const p = await c.preparar("0.1.1", { PRUEBA_BUILD_FALLA: "1" }, 1);
  assert.equal(existsSync(path.join(p.carpeta, "lista")), false);
  assert.deepEqual(foto(c.app), antes);
  const r = await c.instalar({ PRUEBA_BUILD_FALLA: "1" }, []);
  assert.match(r.dicho, /^AVISO {2}app: la compilación falló/m);
  assert.deepEqual(foto(c.app), antes);
  assert.equal(r.hizo.some((l) => l.startsWith("reinicia el motor")), false);
  await c.instalar();
  assert.equal(c.puesta(), "0.1.1");
});

test("un corte en cualquier punto deja una versión entera, y la próxima corrida termina lo que faltaba", { skip: comoRoot }, async () => {
  const c = casa("cortes");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const antes = foto(c.app);
  c.version("0.1.1", { electron: "44.0.0" });
  await c.preparar("0.1.1", { PRUEBA_FRENA: "compilar" });
  assert.deepEqual(foto(c.app), antes, "cortada preparando");
  await c.instalar({ PRUEBA_FRENA: "compilar" });
  assert.deepEqual(foto(c.app), antes, "cortada compilando");
  const p = await c.preparar("0.1.1");
  const aplicar = ["--escritorio", "--preparada", p.carpeta];
  await c.instalar({ PRUEBA_FRENA: "cambiar" }, aplicar);
  assert.deepEqual(foto(c.app), antes, "cortada justo antes del cambio");
  assert.equal(c.puesta(), "0.1.0");
  // Cambió y se cortó antes de reiniciar: el motor de antes sigue andando y lo que hay en el disco es la nueva, entera.
  await c.instalar({ PRUEBA_FRENA: "reiniciar" }, aplicar);
  assert.equal(c.puesta(), "0.1.1");
  assert.ok(existsSync(path.join(c.app, ".reinicio-pendiente")));
  const r = await c.instalar({}, aplicar);
  assert.equal(r.hizo.filter((l) => l.startsWith("reinicia el motor")).length, 1, "la próxima corrida reinicia lo que faltaba");
  assert.equal(r.hizo.includes("npm run"), false, r.dicho);
  assert.equal(existsSync(path.join(c.app, ".reinicio-pendiente")), false);
  const s = await c.instalar({}, ["--escritorio"]);
  assert.equal(s.hizo.some((l) => l.startsWith("reinicia el motor")), false, "y no reinicia de más");
});

test("cortada entre el cambio y guardar la de antes: la corrida siguiente la guarda, no la borra", { skip: comoRoot }, async () => {
  for (const [i, siguiente] of ["0.1.1", "0.1.2"].entries()) {
    const c = casa(`sin-guardar-${i}`);
    c.version("0.1.0", { electron: "44.0.0" });
    await c.instalar();
    c.version("0.1.1", { electron: "44.0.0" });
    await c.instalar({ PRUEBA_FRENA: "guardar" });
    assert.equal(c.puesta(), "0.1.1");
    c.version(siguiente, { electron: "44.0.0" });
    // La próxima falla al compilar: con otra versión por delante, lo de antes tiene que estar a salvo igual.
    const falla = siguiente !== "0.1.1";
    await c.instalar(falla ? { PRUEBA_BUILD_FALLA: "1" } : {});
    assert.equal(versionDe(path.join(c.preparada, "anterior", "app", "package.json")), "0.1.0", siguiente);
  }
});

test("cortada borrando una versión sin confirmar: la copia buena no se cambia por la medio borrada", { skip: comoRoot }, async () => {
  const c = casa("borrando");
  const anterior = () => versionDe(path.join(c.preparada, "anterior", "app", "package.json"));
  for (const [v, frena] of [["0.1.0", ""], ["0.1.1", ""], ["0.1.2", "reiniciar"], ["0.1.3", "borrar"]]) {
    c.version(v, { electron: "44.0.0" });
    await c.instalar(frena ? { PRUEBA_FRENA: frena } : {});
  }
  assert.equal(anterior(), "0.1.1");
  c.version("0.1.4", { electron: "44.0.0" });
  await c.instalar({ PRUEBA_BUILD_FALLA: "1" });
  assert.equal(anterior(), "0.1.1");
});

test("la marca de lo que falta guardar va al disco antes del cambio, y si quedó vacía la copia no se pierde", { skip: comoRoot }, async () => {
  const c = casa("marca-vacia");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  c.version("0.1.1", { electron: "44.0.0" });
  const { hizo } = await c.instalar({ PRUEBA_FRENA: "guardar" });
  assert.ok(hizo.includes("sync con la marca"), hizo.join(", "));
  writeFileSync(path.join(c.app, ".por-guardar"), "");
  await c.instalar();
  assert.equal(versionDe(path.join(c.preparada, "anterior", "app", "package.json")), "0.1.0");
});

test("sin el cambio de una (mv viejo y sin python3) también queda entera, y un corte entre las dos mudanzas se repara", { skip: comoRoot }, async () => {
  const c = casa("sin-cambio");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  c.version("0.1.1", { electron: "44.0.0" });
  ejecutable(path.join(c.bin, "python3"), "#!/bin/sh\nexit 1\n");
  const r = await c.instalar({ PRUEBA_SIN_CAMBIO: "1" });
  assert.equal(c.puesta(), "0.1.1", r.dicho);
  assert.deepEqual(readdirSync(c.preparada), ["anterior"]);
  // El corte: la instalada ya se movió y la nueva no llegó.
  const d = path.join(c.preparada, "directa");
  mkdirSync(d);
  writeFileSync(path.join(d, ".trama-preparada"), "");
  cpSync(c.app, path.join(d, "app.vieja"), { recursive: true });
  rmSync(c.app, { recursive: true });
  const s = await c.instalar();
  assert.match(s.dicho, /repuse la versión de antes/);
  assert.equal(c.puesta(), "0.1.1");
});

test("una carpeta que no creó Trama no se usa ni se borra", { skip: comoRoot }, async () => {
  const c = casa("ajena");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const ajena = path.join(c.preparada, "directa");
  mkdirSync(ajena, { recursive: true });
  writeFileSync(path.join(ajena, "mio.txt"), "x");
  c.version("0.1.1", { electron: "44.0.0" });
  let r = await c.instalar();
  assert.match(r.dicho, /^AVISO {2}app: no puedo usar .*no la creó Trama/m);
  assert.equal(c.puesta(), "0.1.0");
  const otra = path.join(c.dir, "otra");
  mkdirSync(otra);
  writeFileSync(path.join(otra, ".trama-preparada"), "");
  r = await c.instalar({}, ["--preparar", otra], 1);
  assert.match(r.dicho, /no es una carpeta de trabajo de Trama/);
  assert.deepEqual([readdirSync(ajena), readdirSync(otra)], [["mio.txt"], [".trama-preparada"]]);
});

test("dos instaladores a la vez: el segundo espera al primero y la instalada queda siempre entera", { skip: comoRoot }, async () => {
  const c = casa("dos");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const [sueltaA, sueltaB, dichoA, dichoB] = ["suelta-a", "suelta-b", "dicho-a", "dicho-b"].map((f) => path.join(c.dir, f));
  c.version("0.1.1", { electron: "44.0.0" });
  // A se frena con su versión compilada, justo antes de ponerla; B, si no lo para nadie, rearma la misma carpeta y se frena a medio compilar.
  const a = c.lanzar({ PRUEBA_SYNC_ESPERA: sueltaA }, ["--escritorio"], dichoA);
  await esperarHasta(() => existsSync(`${sueltaA}.llego`), { tope: 30_000 });
  c.version("0.1.2", { electron: "44.0.0" });
  const b = c.lanzar({ PRUEBA_COMPILA_ESPERA: sueltaB }, ["--escritorio"], dichoB);
  try {
    await esperarHasta(() => existsSync(`${sueltaB}.llego`) || /espero a que termine/.test(readFileSync(dichoB, "utf8")), { tope: 30_000 });
    writeFileSync(sueltaA, "");
    assert.equal(await a.fin, 0, readFileSync(dichoA, "utf8"));
    assert.equal(c.puesta(), "0.1.1", "la de A, entera");
  } finally {
    for (const f of [sueltaA, sueltaB]) writeFileSync(f, "");
    await Promise.all([a.fin, b.fin]);
  }
  const dicho = readFileSync(dichoB, "utf8");
  assert.equal(await b.fin, 0, dicho);
  assert.match(dicho, new RegExp(`^ok +espero a que termine la instalación desde .* \\(proceso \\d+, desde las \\d\\d:\\d\\d\\)`, "m"), "dice a quién espera");
  assert.doesNotMatch(dicho, /^AVISO\s+app/m);
  assert.equal(c.puesta(), "0.1.2", "y después la de B");
  assert.deepEqual(readdirSync(c.preparada), ["anterior"]);
});

test("si el otro no termina, sale con error sin tocar nada; vale para instalar y para preparar", { skip: comoRoot }, async () => {
  const c = casa("ocupado");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  c.version("0.1.1", { electron: "44.0.0" });
  const suelta = path.join(c.dir, "suelta");
  const carpeta = path.join(c.preparada, "v0.1.1");
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(path.join(carpeta, ".trama-preparada"), "");
  const p = c.lanzar({ PRUEBA_COMPILA_ESPERA: suelta }, ["--preparar", carpeta, "--tag", "v0.1.1", "--commit", "c0"], path.join(c.dir, "dicho-p"));
  try {
    await esperarHasta(() => existsSync(`${suelta}.llego`), { tope: 30_000 });
    const antes = foto(c.home);
    for (const mas of [["--escritorio"], ["--preparar", carpeta]]) {
      const r = await c.instalar({ TRAMA_INSTALAR_ESPERA_S: "1" }, mas, 75);
      assert.match(r.dicho.trim().split("\n").at(-1)!, /^AVISO {2}app: no toqué nada, sigue andando la preparación de v0\.1\.1 \(proceso \d+/);
      assert.deepEqual(r.hizo, [""], "ni npm ni systemctl");
      assert.deepEqual(foto(c.home), antes);
    }
  } finally {
    writeFileSync(suelta, "");
    await p.fin;
  }
  await c.instalar({}, ["--escritorio", "--preparada", carpeta]);
  assert.equal(c.puesta(), "0.1.1");
});

test("el candado no lo hereda lo que queda vivo, y se suelta solo si al instalador lo matan", { skip: comoRoot }, async () => {
  const c = casa("herencia");
  const vivo = path.join(c.dir, "vivo");
  c.version("0.1.0", { electron: "44.0.0" });
  // El instalador anterior dejó su motor (systemctl de mentira) andando con lo que heredó.
  const libre = () => candadoLibre(c.candado);
  await c.instalar({ PRUEBA_QUEDA_VIVO: vivo });
  const pid = Number(readFileSync(vivo, "utf8"));
  try {
    process.kill(pid, 0); // sigue vivo
    assert.match(readFileSync(c.candado, "utf8"), /^la instalación desde /);
    assert.equal(await libre(), 0);
  } finally {
    process.kill(pid, "SIGKILL");
  }
  c.version("0.1.1", { electron: "44.0.0" });
  await c.instalar({ PRUEBA_FRENA: "compilar" });
  await esperarHasta(async () => (await libre()) === 0);
});

test("si matan sólo al proceso que espera, el candado sigue tomado hasta que termine el que trabaja, que es el que figura", { skip: comoRoot }, async () => {
  const c = casa("huerfano");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  c.version("0.1.1", { electron: "44.0.0" });
  const suelta = path.join(c.dir, "suelta");
  const a = c.lanzar({ PRUEBA_COMPILA_ESPERA: suelta }, ["--escritorio"], path.join(c.dir, "dicho-a"));
  try {
    await esperarHasta(() => existsSync(`${suelta}.llego`), { tope: 30_000 });
    process.kill(a.hijo.pid!, "SIGKILL");
    await a.fin;
    assert.equal(await candadoLibre(c.candado), 1, "el que trabaja sigue");
    const pid = Number(/\(proceso (\d+),/.exec(readFileSync(c.candado, "utf8"))?.[1]);
    assert.notEqual(pid, a.hijo.pid);
    process.kill(pid, 0); // es uno vivo
    const r = await c.instalar({ TRAMA_INSTALAR_ESPERA_S: "1" }, ["--escritorio"], 75);
    assert.ok(r.dicho.includes(`(proceso ${pid}, `), r.dicho);
    assert.equal(c.puesta(), "0.1.0");
  } finally {
    writeFileSync(suelta, "");
  }
  await esperarHasta(async () => (await candadoLibre(c.candado)) === 0, { tope: 30_000 });
  assert.equal(c.puesta(), "0.1.1", "y la terminó bien");
});

test("a la instalada le falta una parte (sin cambiar de versión): la corrida siguiente la arma de nuevo", { skip: comoRoot }, async () => {
  const c = casa("incompleta");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  for (const falta of ["dist-electron/main.js", "node_modules"]) {
    rmSync(path.join(c.app, falta), { recursive: true });
    const r = await c.instalar();
    assert.ok(existsSync(path.join(c.app, falta)), `${falta}: ${r.dicho}`);
    assert.equal(c.puesta(), "0.1.0");
  }
});

test("sin flock en el sistema instala igual, y lo dice sin contarlo como falla", { skip: comoRoot }, async () => {
  const c = casa("sin-flock");
  const todo = path.join(c.dir, "path");
  mkdirSync(todo);
  for (const d of [c.bin, ...process.env.PATH!.split(":")].filter((x) => existsSync(x)))
    for (const f of readdirSync(d)) if (f !== "flock" && !lstatSync(path.join(todo, f), { throwIfNoEntry: false })) symlinkSync(path.join(d, f), path.join(todo, f));
  c.version("0.1.0", { electron: "44.0.0" });
  const r = await c.instalar({ PATH: todo });
  assert.match(r.dicho, /^ok +sin candado \(falta flock/m);
  assert.doesNotMatch(r.dicho, /^AVISO\s+app/m);
  assert.equal(c.puesta(), "0.1.0");
});

test("una versión nueva que no está entera al ir a ponerla no se pone: sale con error y sigue la de antes", { skip: comoRoot }, async () => {
  const c = casa("rota");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  const antes = foto(c.app);
  c.version("0.1.1", { electron: "44.0.0" });
  for (const [rompe, motivo] of [
    ["rm dist-electron/motor.js", "falta dist-electron/motor.js"], ["rm -r dist", "falta dist/index.html"],
    ["rm dist-electron/main.js", "falta dist-electron/main.js"], ["rm -r node_modules", "falta node_modules"],
    ["rm .build-huella", "falta .build-huella"], ["echo otra >.build-huella", "es de otras fuentes"],
  ]) {
    const r = await c.instalar({ PRUEBA_ROMPE: rompe }, ["--escritorio"], 1);
    assert.ok(r.dicho.trim().split("\n").at(-1)!.startsWith(`AVISO  app: la versión nueva no quedó entera (${motivo})`), r.dicho);
    assert.deepEqual(foto(c.app), antes, rompe);
    assert.equal(r.hizo.some((l) => l.startsWith("reinicia el motor")), false, rompe);
    assert.deepEqual(readdirSync(c.preparada), [], rompe);
  }
  await c.instalar();
  assert.equal(c.puesta(), "0.1.1");
});

test("cortada entre el cambio y el reinicio, la corrida siguiente también borra la carpeta de trabajo, sea la misma versión u otra preparada", { skip: comoRoot }, async () => {
  const c = casa("resto");
  c.version("0.1.0", { electron: "44.0.0" });
  await c.instalar();
  c.version("0.1.1", { electron: "44.0.0" });
  await c.instalar({ PRUEBA_FRENA: "reiniciar" });
  assert.deepEqual(readdirSync(c.preparada), ["anterior"], "quedó la de antes");
  const r = await c.instalar();
  assert.equal(r.hizo.filter((l) => l.startsWith("reinicia el motor")).length, 1);
  assert.deepEqual(readdirSync(c.preparada), ["anterior"]);
  assert.equal(c.puesta(), "0.1.1");

  c.version("0.1.2", { electron: "44.0.0" });
  await c.instalar({ PRUEBA_FRENA: "reiniciar" });
  c.version("0.1.3", { electron: "44.0.0" });
  const p = await c.preparar("0.1.3");
  await c.instalar({}, ["--escritorio", "--preparada", p.carpeta]);
  assert.deepEqual(readdirSync(c.preparada), ["anterior"]);
  assert.equal(c.puesta(), "0.1.3");
});
});

// Con un motor de verdad: el systemctl de mentira lanza el dist-electron/motor.js instalado, que atiende (o no) en un socket de la prueba.
const SYSTEMCTL_MOTOR = `#!/bin/sh
P="$HILOS_LOCAL/motor.pid"
vivo() { [ -s "$P" ] && ps -o state= -p "$(cat "$P")" 2>/dev/null | grep -qv Z; }
matar() { if vivo; then kill "$(cat "$P")"; while vivo; do /bin/sleep 0.05; done; fi; rm -f "$P" "$HILOS_LOCAL/motor.sock"; }
arrancar() { setsid node "$HOME/.local/share/trama/app/dist-electron/motor.js" >/dev/null 2>&1 </dev/null & echo $! >"$P"; }
case "$*" in
  *is-enabled*) exit 1 ;;
  *MainPID*) if vivo; then cat "$P"; else echo 0; fi ;;
  *"enable trama-confirmar"*) echo "habilita confirmar" >>"$PRUEBA_LOG" ;;
  *"is-active --quiet trama-motor"*) vivo || exit 3 ;;
  *"try-restart trama-motor"*) if vivo; then echo reinicia >>"$PRUEBA_LOG"; matar; arrancar; fi ;;
  *"restart trama-motor"*) echo reinicia >>"$PRUEBA_LOG"; matar; arrancar ;;
  *"start trama-motor"*) vivo || arrancar ;;
esac
exit 0
`;
const atiende = (v: string, demora = 0) => `const s = process.env.HILOS_LOCAL + "/motor.sock";
setTimeout(() => { require("fs").rmSync(s, { force: true }); require("http").createServer((_, r) => r.end(${JSON.stringify(v)})).listen(s); }, ${demora});`;
const MOTORES = {
  "se cae al arrancar": "process.exit(1);",
  "queda el proceso y no atiende": "setInterval(() => {}, 1000);",
  "atiende un instante y se cae": `${atiende("x")}\nsetTimeout(() => process.exit(1), 700);`,
};

/** Disco lleno: lo que se escriba en lo que diga el patrón queda cortado y con error, como con un ENOSPC. */
const CAT_LLENO = `#!/bin/sh
destino=$(readlink /proc/$$/fd/1)
case "$destino" in $PRUEBA_LLENO_CAT) echo "cat: no queda espacio en el dispositivo" >&2; exit 1 ;; esac
exec /bin/cat "$@"
`;
const CP_LLENO = `#!/bin/sh
for destino; do :; done
case "$destino" in $PRUEBA_LLENO_CP) : >"$destino"; echo "cp: no queda espacio en el dispositivo" >&2; exit 1 ;; esac
exec /bin/cp "$@"
`;

/** Una casa con un motor de verdad. `poner(v, fuente)` instala la versión `v` con ese motor.js. */
async function casaConMotor(nombre: string) {
  const c = casa(nombre);
  const run = path.join(c.dir, "r");
  mkdirSync(run);
  ejecutable(path.join(c.bin, "systemctl"), SYSTEMCTL_MOTOR);
  rmSync(path.join(c.bin, "curl")); // el de verdad: sólo habla con el socket de la prueba y con un puerto cerrado
  const cerrado = http.createServer();
  await new Promise<void>((r) => cerrado.listen(0, "127.0.0.1", r));
  const puerto = String((cerrado.address() as { port: number }).port);
  cerrado.close();
  const env = { HILOS_LOCAL: run, TRAMA_PUERTO: puerto, TRAMA_MOTOR_ESPERA_S: "3", TRAMA_MOTOR_ESTABLE_S: "2" };
  const unidad = path.join(c.home, ".config", "systemd", "user", "trama-motor.service");
  return {
    ...c,
    env,
    unidad,
    motor(v: string, texto: string, electron = "44.0.0") {
      c.version(v, { electron });
      const f = path.join(c.dir, `motor-${v}.js`);
      writeFileSync(f, texto);
      return { ...env, PRUEBA_MOTOR: f };
    },
    /** Qué contesta el motor que anda, o null. */
    contesta: () =>
      new Promise<string | null>((res) => {
        http.get({ socketPath: path.join(run, "motor.sock"), path: "/" }, (r) => {
          let t = "";
          r.on("data", (d) => (t += d));
          r.on("end", () => res(t));
        }).on("error", () => res(null));
      }),
    /** Lo que hace systemd al iniciar la sesión con la unidad que dejó el instalador (su condición incluida). */
    async alIniciarSesion(extra: Record<string, string> = {}) {
      const texto = readFileSync(path.join(path.dirname(unidad), "trama-confirmar.service"), "utf8").replaceAll("%h", c.home);
      const dato = (k: string) => new RegExp(`^${k}=(.*)$`, "m").exec(texto)?.[1] ?? "";
      assert.match(dato("WantedBy"), /default\.target/);
      assert.ok(dato("After").includes("trama-motor.service"));
      writeFileSync(path.join(c.dir, "log"), "");
      const salida = path.join(c.dir, "dicho-sesion");
      const fd = openSync(salida, "w");
      const [cmd, ...args] = dato("ExecStart").split(" ");
      const corre = existsSync(dato("ConditionPathExists")); // se mira antes, como systemd
      const status = await new Promise<number | null>((res) => spawn(cmd, args, { env: c.entorno({ ...env, ...extra }), stdio: ["ignore", fd, fd] }).on("close", res));
      closeSync(fd);
      return { status, corre, dicho: readFileSync(salida, "utf8"), hizo: readFileSync(path.join(c.dir, "log"), "utf8").trim().split("\n") };
    },
    /** Instala `v` y corta todo (la luz) cuando el motor nuevo ya se reinició y todavía no está confirmada. */
    async cortarAntesDeConfirmar(v: string, texto: string, atiende: boolean) {
      const extra = { ...this.motor(v, texto), TRAMA_MOTOR_ESPERA_S: "60", TRAMA_MOTOR_ESTABLE_S: "60" };
      writeFileSync(path.join(c.dir, "log"), "");
      const a = c.lanzar(extra, ["--escritorio"], path.join(c.dir, `dicho-${v}`));
      await esperarHasta(async () => (atiende ? (await this.contesta()) === v : readFileSync(path.join(c.dir, "log"), "utf8").includes("reinicia")), { tope: 30_000 });
      return {
        /** Mientras el instalador sigue vivo. */
        cortar: async () => {
          process.kill(-a.hijo.pid!, "SIGKILL");
          await a.fin;
          assert.ok(existsSync(path.join(c.app, ".sin-confirmar")), "quedó sin confirmar");
        },
      };
    },
    bajar() {
      try {
        process.kill(Number(readFileSync(path.join(run, "motor.pid"), "utf8")), "SIGKILL");
      } catch {}
    },
  };
}
const primerAvisoApp = (dicho: string) => dicho.split("\n").find((l) => /^AVISO\s+app/.test(l)) ?? "";

describe("si el motor nuevo no atiende, vuelve la versión de antes", { concurrency: 3 }, () => {
for (const [i, [como, roto]] of Object.entries(MOTORES).entries()) {
  test(`el motor nuevo ${como}: vuelve la anterior entera, atendiendo, y sale con error diciéndolo`, { skip: comoRoot }, async () => {
    const c = await casaConMotor(`vuelta-${i}`);
    try {
      await c.instalar(c.motor("0.1.0", atiende("0.1.0")));
      assert.equal(await c.contesta(), "0.1.0");
      const antes = foto(c.app);
      appendFileSync(c.unidad, "# la de antes\n"); // la versión nueva la reescribe: tiene que volver ésta
      const unidad = readFileSync(c.unidad, "utf8");
      const r = await c.instalar(c.motor("0.1.1", roto, "45.0.0"), ["--escritorio"], 1);
      assert.deepEqual(foto(c.app), antes, "la de antes, con su node_modules");
      assert.equal(c.puesta(), "0.1.0");
      assert.match(readFileSync(c.electron, "utf8"), /44\.0\.0/);
      assert.equal(await c.contesta(), "0.1.0", "el motor de antes queda contestando");
      assert.match(primerAvisoApp(r.dicho), /no contestó: volví a la versión de antes, que ya está andando/, r.dicho);
      assert.equal(r.dicho.trim().split("\n").at(-1), primerAvisoApp(r.dicho), "es lo último que dice");
      assert.equal(r.hizo.filter((l) => l === "reinicia").length, 3, "la nueva dos veces (la app y la unit, que cambió) y la vieja una: sin ciclo");
      assert.equal(readFileSync(c.unidad, "utf8"), unidad);
      assert.deepEqual(readdirSync(c.preparada), []);
    } finally {
      c.bajar();
    }
  });
}

test("un motor lento no es uno roto: se le vuelve a preguntar y queda la versión nueva", { skip: comoRoot }, async () => {
  const c = await casaConMotor("lento");
  try {
    await c.instalar(c.motor("0.1.0", atiende("0.1.0")));
    const r = await c.instalar(c.motor("0.1.1", atiende("0.1.1", 4000)));
    assert.equal(c.puesta(), "0.1.1", r.dicho);
    assert.equal(await c.contesta(), "0.1.1");
    assert.doesNotMatch(r.dicho, /^AVISO\s+app/m);
    assert.deepEqual(readdirSync(c.preparada), ["anterior"], "la copia queda hasta la instalación siguiente");
    assert.equal(existsSync(path.join(c.app, ".sin-confirmar")), false);
  } finally {
    c.bajar();
  }
});

test("cortado mientras esperaba al motor: la copia no se borra y la corrida siguiente vuelve atrás", { skip: comoRoot }, async () => {
  const c = await casaConMotor("cortada-esperando");
  try {
    await c.instalar(c.motor("0.1.0", atiende("0.1.0")));
    const roto = c.motor("0.1.1", MOTORES["queda el proceso y no atiende"]);
    const dicho = path.join(c.dir, "dicho-cortada");
    writeFileSync(path.join(c.dir, "log"), "");
    const a = c.lanzar({ ...roto, TRAMA_MOTOR_ESPERA_S: "60" }, ["--escritorio"], dicho);
    await esperarHasta(() => readFileSync(path.join(c.dir, "log"), "utf8").includes("reinicia"), { tope: 30_000 });
    process.kill(-a.hijo.pid!, "SIGKILL");
    await a.fin;
    assert.deepEqual(readdirSync(c.preparada), ["anterior"]);
    const r = await c.instalar(roto, ["--escritorio"], 1);
    assert.equal(c.puesta(), "0.1.0", r.dicho);
    assert.equal(await c.contesta(), "0.1.0");
  } finally {
    c.bajar();
  }
});

test("corte antes de confirmar un motor roto: al iniciar la sesión vuelve la anterior", { skip: comoRoot }, async () => {
  const c = await casaConMotor("sesion-rota");
  try {
    // El motor de antes anota, al arrancar, si el registro de la actualización ya contaba la vuelta.
    const registroApp = path.join(c.home, ".local", "state", "hilos", "trama-actualizacion.log");
    const vio = path.join(c.dir, "vio");
    const cuenta = `const f = require("fs"), r = ${JSON.stringify(registroApp)}; f.appendFileSync(${JSON.stringify(vio)}, (f.existsSync(r) && /^AVISO\\s+app: la versión nueva no arrancó/m.test(f.readFileSync(r, "utf8")) ? "si" : "no") + "\\n");`;
    await c.instalar(c.motor("0.1.0", `${cuenta}\n${atiende("0.1.0")}`));
    mkdirSync(path.dirname(registroApp), { recursive: true });
    writeFileSync(registroApp, "ok  motor\n"); // lo que dejó la actualización que se cortó
    // La 0.4.3 toma como «anterior» lo que haya de respaldo, aunque sea la que se saca.
    const arranque = path.join(path.dirname(registroApp), "arranque.json");
    const copiaDe = (version: string) => ({ version, tipo: "carpeta", ruta: `/copias/${version}`, cuando: 1 });
    writeFileSync(arranque, JSON.stringify({ version: 1, actual: "0.1.1", buena: true, respaldo: copiaDe("0.1.1"), anterior: copiaDe("0.1.0") }));
    const corte = await c.cortarAntesDeConfirmar("0.1.1", MOTORES["queda el proceso y no atiende"], false);
    // Con el instalador todavía andando comparten candado: no toca nada.
    const junto = await c.alIniciarSesion({ TRAMA_INSTALAR_ESPERA_S: "1" });
    assert.equal(junto.status, 75, junto.dicho);
    assert.equal(c.puesta(), "0.1.1");
    await corte.cortar();
    const r = await c.alIniciarSesion();
    assert.ok(r.corre, "la condición de la unidad se cumple");
    assert.equal(r.status, 1, r.dicho);
    assert.equal(c.puesta(), "0.1.0", r.dicho);
    assert.equal(await c.contesta(), "0.1.0");
    assert.match(primerAvisoApp(r.dicho), /volví a la versión de antes, que ya está andando/, r.dicho);
    assert.match(readFileSync(registroApp, "utf8"), /^ok  motor\nAVISO  app: la versión nueva no arrancó/, "sumado a lo que había");
    const quedo = JSON.parse(readFileSync(arranque, "utf8"));
    assert.equal(quedo.respaldo, null, "lo que apuntaba a la que se sacó");
    assert.equal(quedo.anterior.version, "0.1.0");
    assert.equal(readFileSync(vio, "utf8").trim().split("\n").at(-1), "si", "ya estaba cuando arrancó el motor de antes");
  } finally {
    c.bajar();
  }
});

test("corte antes de confirmar un motor sano: al iniciar la sesión la confirma, y sin marca no hace nada", { skip: comoRoot }, async () => {
  const c = await casaConMotor("sesion-sana");
  try {
    await c.instalar(c.motor("0.1.0", atiende("0.1.0")));
    await (await c.cortarAntesDeConfirmar("0.1.1", atiende("0.1.1"), true)).cortar();
    const r = await c.alIniciarSesion();
    assert.equal(r.status, 0, r.dicho);
    assert.equal(c.puesta(), "0.1.1");
    assert.equal(existsSync(path.join(c.app, ".sin-confirmar")), false, r.dicho);
    assert.equal(versionDe(path.join(c.preparada, "anterior", "app", "package.json")), "0.1.0", "la copia sigue ahí");

    const antes = foto(c.home);
    const s = await c.alIniciarSesion();
    assert.equal(s.corre, false);
    assert.equal(s.status, 0, s.dicho);
    assert.equal(s.dicho, "");
    assert.deepEqual(s.hizo, [""], "no reinicia nada");
    assert.deepEqual(foto(c.home), antes);
  } finally {
    c.bajar();
  }
});

test("la red del arranque queda habilitada antes de reiniciar el motor con la versión nueva", { skip: comoRoot }, async () => {
  const c = await casaConMotor("red-antes");
  try {
    await c.instalar(c.motor("0.1.0", atiende("0.1.0")));
    const r = await c.instalar(c.motor("0.1.1", atiende("0.1.1")));
    const habilita = r.hizo.indexOf("habilita confirmar");
    assert.ok(habilita >= 0 && habilita < r.hizo.indexOf("reinicia"), r.hizo.join(", "));
  } finally {
    c.bajar();
  }
});

for (const [como, lleno, roto] of [
  ["escribiendo la unidad nueva", { PRUEBA_LLENO_CAT: "*/trama-motor.service*" }, false],
  ["guardando la unidad vieja", { PRUEBA_LLENO_CP: "*/unidad*" }, true],
] as const) {
  test(`disco lleno ${como}: la unidad del motor queda como estaba, byte por byte`, { skip: comoRoot }, async () => {
    const c = await casaConMotor(`lleno-${roto}`);
    try {
      await c.instalar(c.motor("0.1.0", atiende("0.1.0")));
      appendFileSync(c.unidad, "# la de antes\n"); // la versión nueva la escribiría distinta
      const antes = readFileSync(c.unidad);
      ejecutable(path.join(c.bin, "cat"), CAT_LLENO);
      ejecutable(path.join(c.bin, "cp"), CP_LLENO);
      const nuevo = c.motor("0.1.1", roto ? MOTORES["se cae al arrancar"] : atiende("0.1.1"));
      const r = await c.instalar({ ...nuevo, ...lleno }, ["--escritorio"], roto ? 1 : 0);
      assert.deepEqual(readFileSync(c.unidad), antes, r.dicho);
      assert.equal(await c.contesta(), roto ? "0.1.0" : "0.1.1", r.dicho);
    } finally {
      c.bajar();
    }
  });
}

test("disco lleno volviendo atrás: la unidad del motor no queda vacía", { skip: comoRoot }, async () => {
  const c = await casaConMotor("lleno-volviendo");
  try {
    await c.instalar(c.motor("0.1.0", atiende("0.1.0")));
    const buena = readFileSync(c.unidad, "utf8");
    appendFileSync(c.unidad, "# la de antes\n");
    ejecutable(path.join(c.bin, "cp"), CP_LLENO);
    const r = await c.instalar({ ...c.motor("0.1.1", MOTORES["se cae al arrancar"]), PRUEBA_LLENO_CP: "*/systemd/user/trama-motor.service*" }, ["--escritorio"], 1);
    assert.equal(readFileSync(c.unidad, "utf8"), buena, `quedó la nueva, entera\n${r.dicho}`);
    assert.equal(await c.contesta(), "0.1.0");
  } finally {
    c.bajar();
  }
});

test("marca vieja con el motor sano: la confirma antes de cambiar, y la copia es la de la última versión buena", { skip: comoRoot }, async () => {
  const c = await casaConMotor("marca-vieja");
  try {
    await c.instalar(c.motor("0.1.0", atiende("0.1.0")));
    await (await c.cortarAntesDeConfirmar("0.1.1", atiende("0.1.1"), true)).cortar();
    const r = await c.instalar(c.motor("0.1.2", MOTORES["se cae al arrancar"]), ["--escritorio"], 1);
    assert.equal(c.puesta(), "0.1.1", r.dicho);
    assert.equal(await c.contesta(), "0.1.1");
    await c.instalar(c.motor("0.1.3", atiende("0.1.3")));
    assert.equal(versionDe(path.join(c.preparada, "anterior", "app", "package.json")), "0.1.1");
  } finally {
    c.bajar();
  }
});

test("atiende en la PC y perdió la tailnet: avisa, no vuelve sola y la copia sigue ahí", { skip: comoRoot }, async () => {
  const c = await casaConMotor("tailnet");
  try {
    // La «tailnet» es otra IP de la propia máquina: el motor de antes atiende ahí además del socket; el nuevo, sólo en el socket.
    ejecutable(path.join(c.bin, "tailscale"), "#!/bin/sh\necho 127.0.0.2\n");
    const remoto = path.join(c.home, ".local", "state", "hilos", "remoto.json");
    mkdirSync(path.dirname(remoto), { recursive: true });
    writeFileSync(remoto, JSON.stringify({ version: 1, puerto: Number(c.env.TRAMA_PUERTO), dispositivos: ["celu"] }));
    const conTailnet = (v: string) => `${atiende(v)}\nrequire("http").createServer((_, r) => r.writeHead(403).end()).listen(${c.env.TRAMA_PUERTO}, "127.0.0.2");`;
    await c.instalar(c.motor("0.1.0", conTailnet("0.1.0")));
    const sana = await c.instalar(c.motor("0.1.1", conTailnet("0.1.1")));
    assert.doesNotMatch(sana.dicho, /^AVISO\s+celular/m, sana.dicho);
    const r = await c.instalar(c.motor("0.1.2", atiende("0.1.2")));
    assert.match(r.dicho, /^AVISO\s+celular: .*Tailscale/m, r.dicho);
    assert.doesNotMatch(r.dicho, /^AVISO\s+app/m, "no es una falla de la instalación");
    assert.equal(c.puesta(), "0.1.2");
    assert.equal(await c.contesta(), "0.1.2");
    assert.equal(versionDe(path.join(c.preparada, "anterior", "app", "package.json")), "0.1.1");
  } finally {
    c.bajar();
  }
});

test("si la de antes tampoco atiende, lo dice y no insiste", { skip: comoRoot }, async () => {
  const c = await casaConMotor("ninguna");
  try {
    const mudo = MOTORES["se cae al arrancar"];
    await c.instalar(c.motor("0.1.0", mudo));
    const r = await c.instalar(c.motor("0.1.1", mudo), ["--escritorio"], 1);
    assert.equal(c.puesta(), "0.1.0", r.dicho);
    assert.match(primerAvisoApp(r.dicho), /volví a la versión de antes, pero el motor todavía no contesta/, r.dicho);
  } finally {
    c.bajar();
  }
});
});
