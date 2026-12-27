// Mientras Actualizar instala, el motor viejo ve el build nuevo en el disco antes de que el instalador lo reinicie: no puede ofrecer
// «Actualizar» (otro reinicio) por esa misma instalación. Con el motor de verdad (electron/motor.ts), los fakes y todo en un tmp.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { esperarHasta } from "./esperar.ts";
import { CABECERA_LLAVE, leerLlave } from "../electron/llave.ts";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = path.join(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-instalando-");
const vivos = new Set<ChildProcess>();
after(() => {
  for (const p of vivos) p.kill("SIGKILL");
  rmSync(tmp, { recursive: true, force: true });
});
const gancho = path.join(tmp, "gancho.mjs");
writeFileSync(
  gancho,
  `import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});
`,
);

/** Un motor con su build de mentira y, si se pide, una instalación en curso (un proceso vivo que hace de instalador). */
function armar(nombre: string, instalando: boolean) {
  const dir = path.join(tmp, nombre);
  const build = path.join(dir, "build");
  const estado = path.join(dir, "estado");
  const run = path.join(dir, "run");
  for (const d of [path.join(build, "dist"), path.join(build, "dist-electron"), estado]) mkdirSync(d, { recursive: true });
  mkdirSync(run, { mode: 0o700 });
  writeFileSync(path.join(build, "dist", "index.html"), "uno");
  writeFileSync(path.join(build, "dist-electron", "main.js"), "// uno");
  const instalador = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  vivos.add(instalador);
  const log = path.join(estado, "trama-actualizacion.log");
  writeFileSync(log, "");
  if (instalando) writeFileSync(path.join(estado, "trama-actualizacion.json"), JSON.stringify({ fase: "instalando", version: "9.9.9", pid: instalador.pid, paso: "bajando", desde: Date.now() }));
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH, HOME: path.join(dir, "home"), XDG_RUNTIME_DIR: run, HILOS_STATE: estado, HILOS_SESIONES: path.join(dir, "sesiones"),
    CLAUDE_CONFIG_DIR: path.join(dir, "claude"), PA_STATE: path.join(dir, "pa"), PROYECTOS_REGISTRY: path.join(dir, "registry.json"),
    HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"), HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"),
    HILOS_TABLERO: "/bin/false", HILOS_TAILSCALE: "/bin/false", HILOS_HISTORIAL: "0", HILOS_BUILD: build,
  };
  let err = "";
  const motor = spawn(process.execPath, ["--import", gancho, path.join(raiz, "electron", "motor.ts")], { env, stdio: ["ignore", "ignore", "pipe"] });
  vivos.add(motor);
  motor.stderr!.on("data", (d) => (err += d));
  const sock = path.join(run, "trama", "motor.sock");
  const rpc = <T>(canal: string) =>
    new Promise<T>((ok, mal) => {
      const r = http.request({ socketPath: sock, path: "/rpc", method: "POST", headers: { "content-type": "application/json", "x-trama-cliente": "c0ffee02", [CABECERA_LLAVE]: leerLlave("ventana", path.dirname(sock)) } }, (res) => {
        let t = "";
        res.on("data", (d) => (t += d));
        res.on("end", () => ok(JSON.parse(t).valor));
      });
      r.on("error", mal);
      r.end(JSON.stringify({ canal, args: [] }));
    });
  return {
    instalador, log, rpc,
    arriba: () => esperarHasta(() => existsSync(sock) && existsSync(path.join(estado, "dueno")), { tope: 40_000 }).catch((e) => assert.fail(`${e}\n${err}`)),
    /**
     * Lo que hace el instalador al terminar de compilar (cambia el build y deja `.listo` al final), hasta que el motor lo ve. Se repite
     * con otro contenido: el motor atiende el socket un poco antes de empezar a mirar el build.
     */
    cambiarBuild() {
      let n = 0;
      return esperarHasta(() => {
        if (/hay un build nuevo|build nuevo visto/.test(err)) return true;
        writeFileSync(path.join(build, "dist-electron", "main.js"), `// otro ${++n}`);
        writeFileSync(path.join(build, "dist-electron", ".listo"), "1");
        return false;
      }, { tope: 30_000, cada: 1500 }).catch((e) => assert.fail(`${e}\n${err}`));
    },
  };
}

test("durante Actualizar, el motor viejo ve el build nuevo y no ofrece otro reinicio; sin instalación en curso sí lo ofrece", { timeout: 90_000 }, async () => {
  const con = armar("con", true);
  const sin = armar("sin", false);
  await Promise.all([con.arriba(), sin.arriba()]);
  await Promise.all([con.cambiarBuild(), sin.cambiarBuild()]);
  assert.equal((await sin.rpc<{ hay: boolean }>("reinicio:leer")).hay, true, "un build a mano se sigue avisando");
  assert.equal((await con.rpc<{ hay: boolean }>("reinicio:leer")).hay, false, "lo está instalando Actualizar: el reinicio viene solo");
});
