#!/usr/bin/env node
// Una ventana de la versión anterior contra el motor nuevo, con los fakes y todo en un tmp: arranca con su propio motor, ese motor se va y
// en el mismo socket queda el de esta versión. La ventana no puede relanzarse sola (el build que ve en su disco no cambió, como en una
// AppImage): recarga, vuelve sin `desde` y no tiene llave. Tiene que decir qué hacer, no quedar en «Reconectando».
// Hace falta la versión anterior compilada en otra carpeta, con otra `version` en su package.json:
//   git archive v0.3.85 app | tar -x -C /tmp/vieja && ln -s "$PWD/node_modules" /tmp/vieja/app/ && (cd /tmp/vieja/app && npm run build)
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-ventana-vieja.mjs /tmp/vieja/app [captura.png]
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "..");
const vieja = path.resolve(process.argv[2] ?? "");
if (!process.argv[2] || !existsSync(path.join(vieja, "dist-electron", "motor.js"))) {
  console.log("sin la versión anterior compilada no hay qué probar (uso: prueba-ventana-vieja.mjs <carpeta app> [captura.png])");
  process.exit(process.argv[2] ? 2 : 0);
}
const electron = path.join(raiz, "node_modules/electron/dist/electron");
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

async function probar(idioma, dice) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-vieja-")));
  const sock = path.join(tmp, "run", "motor.sock");
  for (const d of ["pa", "build", "casa"]) mkdirSync(path.join(tmp, d));
  writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [] }));
  const env = {
    ...process.env,
    HOME: path.join(tmp, "casa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_LOCAL: path.join(tmp, "run"),
    HILOS_FIXTURES: "0",
    HILOS_IDIOMA: idioma,
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_STATE: path.join(tmp, "pa"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: path.join(tmp, "sesiones"),
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    TRAMA_FALSO_LOG: path.join(tmp, "claude-falso.log"),
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy",
    NPM_FALSO_LOG: path.join(tmp, "npm-falso.log"),
    HILOS_TABLERO: "/bin/false",
    HILOS_TAILSCALE: "/bin/false",
    HILOS_HISTORIAL: "0",
    HILOS_BUILD: path.join(tmp, "build"),
  };
  for (const k of ["TRAMA_UNIDAD", "ELECTRON_RUN_AS_NODE", "XDG_CONFIG_HOME"]) delete env[k];
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const lanzarMotor = (app) => spawn(electron, [path.join(app, "dist-electron", "motor.js")], { env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: "ignore" });
  let motor = lanzarMotor(vieja);
  let app = null;
  try {
    ok(await hastaQue(() => existsSync(sock) && existsSync(path.join(tmp, "hilos", "dueno")), 15_000), `[${idioma}] el motor de antes escucha`);
    app = spawn(electron, [vieja, `--remote-debugging-port=${puerto}`, "--ozone-platform=headless", "--ozone-override-screen-size=1920,1200"], { env: { ...env, HILOS_PRUEBA: "90", HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil") }, stdio: "ignore" });
    let url = null;
    await hastaQue(async () => (url = await fetch(`http://127.0.0.1:${puerto}/json/list`).then((r) => r.json(), () => []).then((ts) => ts.find((t) => t.type === "page")?.webSocketDebuggerUrl)), 20_000);
    if (!url) throw new Error("la ventana de antes no abrió");
    const ws = new WebSocket(url);
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let n = 0;
    const pend = new Map();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      pend.get(m.id)?.(m);
      pend.delete(m.id);
    });
    const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
    const en = async (fn) => (await cdp("Runtime.evaluate", { expression: `(${fn})()`, awaitPromise: true, returnByValue: true })).result?.result?.value;
    ok(await hastaQue(() => en(() => !!document.querySelector(".cx") && !document.querySelector(".cx").hasAttribute("data-caida")), 15_000), `[${idioma}] la ventana de antes anda con su motor`);

    const salio = new Promise((r) => motor.once("exit", r));
    motor.kill("SIGKILL");
    await salio;
    motor = lanzarMotor(raiz);
    const texto = () => en(() => [...document.querySelectorAll(".avc-g, .cx[data-caida]")].map((x) => x.innerText.replace(/\s+/g, " ")).join(" | "));
    ok(await hastaQue(async () => dice.test((await texto()) ?? ""), 30_000), `[${idioma}] con el motor nuevo dice qué hacer: "${await texto()}"`);
    await espera(12_000);
    ok(dice.test((await texto()) ?? "") && !(await en(() => document.querySelector(".cx").hasAttribute("data-caida"))), `[${idioma}] y a los 12 s sigue ahí, sin «Reconectando»`);
    if (process.argv[3] && idioma === "es") writeFileSync(process.argv[3], Buffer.from((await cdp("Page.captureScreenshot")).result.data, "base64"));
    if (process.env.PRUEBA_VERBOSO) console.log(readFileSync(path.join(tmp, "hilos", "ventana.log"), "utf8").split("\n").slice(-12).join("\n"));
    ws.close();
  } catch (e) {
    ok(false, String(e?.stack ?? e));
  } finally {
    app?.kill("SIGKILL");
    motor.kill("SIGKILL");
    await espera(500);
    rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
}

await probar("es", /Reiniciá la ventana/);
await probar("en", /Restart the window/);
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo bien");
process.exit(fallas ? 1 : 0);
