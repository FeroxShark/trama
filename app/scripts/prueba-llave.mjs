#!/usr/bin/env node
// Quién puede hablar con el núcleo, con el motor de verdad levantado en un tmp (estado, socket, config, tailscale de mentira en 127.0.0.1):
//   1. El socket local: sin llave (o con una inventada) no contesta ningún canal; `pa` sólo llega a los suyos; la ventana, a todos.
//   2. El navegador: el enlace de `trama-motor url` entra una sola vez y no lleva el token; el viejo con `?t=` va a la dirección limpia.
//   3. El celular (por la tailnet de mentira): actualizar Trama pide la contraseña y no instala nada; el que no la sabe mandar recibe por qué.
// Nunca manda una contraseña al sudo de la máquina: las malas y las buenas las prueba tests/clave-pc.test.ts con programas falsos.
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-llave.mjs
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { CANALES_PA } from "../dist-electron/llave.js";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-llave-")));
const en = (...p) => path.join(tmp, ...p);
for (const d of ["casa", "run", "pa", "sesiones", "claude", "hilos", "config/trama", "build/dist-electron", "build/dist"]) mkdirSync(en(d), { recursive: true });
writeFileSync(en("registry.json"), JSON.stringify({ projects: [] }));
writeFileSync(en("build/dist-electron/main.js"), "// v1\n");
writeFileSync(en("build/dist/index.html"), "<html><head></head><body></body></html>\n");
writeFileSync(en("tailscale"), `#!/bin/sh
case "$1" in
  status) printf '{"BackendState":"Running","MagicDNSSuffix":"x.ts.net.","Self":{"TailscaleIPs":["127.0.0.1"],"DNSName":"maquina.x.ts.net.","UserID":1}}' ;;
  whois) printf '{"Node":{"Name":"cel.x.ts.net.","User":1,"Addresses":["127.0.0.1/32"],"Hostinfo":{"OS":"android"}}}' ;;
  *) exit 1 ;;
esac
`);
chmodSync(en("tailscale"), 0o755);
const azar = Math.floor(Math.random() * 200);
const [puertoCel, puertoWeb] = [8300 + azar, 8900 + azar];
writeFileSync(en("hilos/remoto.json"), JSON.stringify({ version: 1, puerto: puertoCel, dispositivos: ["cel"] }));

const env = {
  PATH: process.env.PATH,
  HOME: en("casa"),
  XDG_CONFIG_HOME: en("config"),
  XDG_RUNTIME_DIR: en("run"),
  HILOS_STATE: en("hilos"),
  HILOS_LOCAL: en("run"),
  HILOS_FIXTURES: "0",
  HILOS_IDIOMA: "es",
  HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
  PA_FALSO_N: "0",
  PA_FALSO_LOG: en("pa-falso.log"),
  PA_STATE: en("pa"),
  PROYECTOS_REGISTRY: en("registry.json"),
  HILOS_SESIONES: en("sesiones"),
  HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
  CLAUDE_CONFIG_DIR: en("claude"),
  TRAMA_FALSO_LOG: en("claude-falso.log"),
  HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
  HILOS_AGY: "/nonexistent/agy",
  NPM_FALSO_LOG: en("npm-falso.log"),
  HILOS_TABLERO: "/bin/false",
  HILOS_TAILSCALE: en("tailscale"),
  HILOS_HISTORIAL: "0",
  HILOS_BUILD: en("build"),
  TRAMA_LOCAL: "1",
  TRAMA_PUERTO: String(puertoWeb),
};

let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
async function hastaQue(cond, ms) {
  const fin = Date.now() + ms;
  while (Date.now() < fin) {
    if (await cond()) return true;
    await espera(100);
  }
  return false;
}
const pedir = (op, cuerpo) =>
  new Promise((res) => {
    const req = http.request({ timeout: 20_000, ...op }, (r) => {
      let t = "";
      r.on("data", (d) => (t += d));
      r.on("end", () => {
        let json = null;
        try {
          json = JSON.parse(t);
        } catch {}
        res({ codigo: r.statusCode, texto: t, json, cabeceras: r.headers });
      });
    });
    req.on("timeout", () => req.destroy());
    req.on("error", (e) => res({ codigo: 0, texto: e.message, json: null, cabeceras: {} }));
    req.end(cuerpo);
  });
const llave = (rol) => readFileSync(en("run", `${rol}.llave`), "utf8").trim();
const socket = (canal, args, conLlave) =>
  pedir({ socketPath: en("run", "motor.sock"), path: "/rpc", method: "POST", headers: { "content-type": "application/json", "x-trama-cliente": "abcdef0123456789", ...(conLlave ? { "x-trama-llave": conLlave } : {}) } }, JSON.stringify({ canal, args }));
const web = (puerto, ruta, extra = {}) => pedir({ host: "127.0.0.1", port: puerto, path: ruta, headers: { host: `localhost:${puerto}`, ...extra } });
const celular = (canal, args) =>
  pedir({ host: "127.0.0.1", port: puertoCel, path: "/rpc", method: "POST", headers: { host: `127.0.0.1:${puertoCel}`, origin: `http://127.0.0.1:${puertoCel}`, "content-type": "application/json", "x-trama-cliente": "fedcba9876543210" } }, JSON.stringify({ canal, args }));

const motor = spawn(process.execPath, [path.join(raiz, "dist-electron", "motor.js")], { env: { ...env, HILOS_MOTOR: "1" }, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
let err = "";
motor.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
try {
  const listo = await hastaQue(async () => existsSync(en("run", "ventana.llave")) && (await web(puertoWeb, "/")).codigo === 401, 30_000);
  ok(listo, "el motor escucha en el socket y en 127.0.0.1");
  if (!listo) throw new Error(err);

  ok(["ventana", "pa"].every((r) => (statSync(en("run", `${r}.llave`)).mode & 0o777) === 0o600) && llave("ventana") !== llave("pa"), "las dos llaves: distintas y 0600");
  const canales = (await socket("local:canales", [], llave("ventana"))).json?.valor ?? [];
  ok(canales.length > 200, `con la llave de la ventana, local:canales contesta (${canales.length} canales)`);
  const todos = [...canales, "local:canales"];
  for (const [quien, k] of [["sin llave", ""], ["con una llave inventada", "0".repeat(64)]]) {
    const r = await Promise.all(todos.map((c) => socket(c, [], k)));
    const no = r.filter((x) => x.codigo === 401 && x.json?.ok === false && x.json.error).length;
    ok(no === todos.length, `${quien}: rechazo en ${no} de ${todos.length} canales`);
    if (k === "") console.log(`      ${r[0].codigo} ${r[0].json?.error}`);
  }
  ok((await pedir({ socketPath: en("run", "motor.sock"), path: "/eventos?cliente=abcdef0123456789" })).codigo === 401, "sin llave tampoco hay eventos");
  const ajenos = todos.filter((c) => !CANALES_PA.has(c));
  const dePa = await Promise.all(ajenos.map((c) => socket(c, [], llave("pa"))));
  ok(dePa.every((x) => x.json?.ok === false && /sólo de la ventana/.test(x.json.error)), `con la llave de pa: rechazo en los ${ajenos.length} canales que no son suyos`);
  ok((await socket("lider:listarAgente", [{}], llave("pa"))).json?.ok === true, "y lider:listarAgente, que es suyo, contesta");

  const url = execFileSync("bash", [path.join(raiz, "../motor/bin/trama-motor"), "url"], { env, encoding: "utf8", windowsHide: true }).trim();
  const token = readFileSync(en("config/trama/token"), "utf8").trim();
  const ruta = url.slice(url.indexOf("/?"));
  ok(ruta.startsWith("/?e=") && !url.includes(token), "trama-motor url: un código, sin el token");
  const entra = await web(puertoWeb, ruta);
  const cookie = String(entra.cabeceras["set-cookie"] ?? "").split(";")[0];
  ok(entra.codigo === 303 && entra.cabeceras.location === "/" && (await web(puertoWeb, "/", { cookie })).codigo === 200, "entra y queda en la dirección limpia");
  ok((await web(puertoWeb, ruta)).codigo === 401, "el mismo enlace, otra vez: 401");
  const viejo = await web(puertoWeb, `/?t=${token}`, { cookie });
  ok(viejo.codigo === 303 && viejo.cabeceras.location === "/", "un acceso guardado con ?t= pasa a la dirección limpia");

  ok(await hastaQue(async () => (await celular("trama:version", [])).codigo === 200, 15_000), "el celular entra por la tailnet");
  const sin = (await celular("trama:actualizar", ["ahora", ""])).json;
  ok(sin?.ok === true && sin.valor?.ok === false, `el celular, sin contraseña: no instala nada (${sin?.valor?.falta ?? "-"}: ${sin?.valor?.error})`);
  const vieja = (await celular("trama:actualizar", ["ahora"])).json;
  ok(vieja?.valor?.ok === false && /versión anterior/.test(vieja.valor.error), `una página de antes: ${vieja?.valor?.error}`);
  ok(!existsSync(en("hilos/clave-celular.json")), "y no se comprobó ninguna contraseña");
  const hist = (await celular("sudo:historial", [])).json;
  ok(hist?.valor?.encendido === false && hist.valor.registros.length === 0, "sudo:historial: el panel sigue apagado");
  ok((await celular("sudo:pedir", [{ lider: "x", comando: "id" }])).json?.ok === false, "el celular no puede abrir un pedido de sudo");
} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  motor.kill("SIGTERM");
  if (!(await hastaQue(() => motor.exitCode !== null || motor.signalCode !== null, 10_000))) motor.kill("SIGKILL");
  ok(!existsSync(en("run", "ventana.llave")) && !existsSync(en("run", "pa.llave")), "al salir, el motor borra las llaves");
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
