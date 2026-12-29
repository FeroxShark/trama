#!/usr/bin/env node
// Actualizar Trama desde el celular, de punta a punta: un Chrome sin ventana a 412×915 y con el dedo, contra un motor de prueba
// (scripts/motor-actualizar-falso.mjs) con un release, un checkout y un instalador de mentira. Recorre el aviso, elegir, lo que
// corre, la contraseña mala y la buena, esperar, cortar ya, el corte (matando el motor de prueba y volviéndolo a prender), que
// no vuelva, el final, un error y un motor que no puede actualizar. No toca la Trama instalada, ni sudo, ni GitHub.
//   npm run build && npx tsc -p tsconfig.electron.json && node scripts/prueba-actualizar-celu.mjs
//   FOTOS=<carpeta>  además deja las capturas de cada paso
import "./electron-aislado.mjs"; // primero: saca la pantalla, el D-Bus y el audio de la sesión antes de abrir nada
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { esperarYBorrar } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const CHROME = process.env.CHROME ?? "google-chrome-stable";
const BUENA = "la-buena";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-act-celu-"));
const de = (...p) => path.join(tmp, ...p);
for (const d of ["home/.config/trama", "hilos", "pa", "sesiones", "proy/atlas", "f", "chrome", "checkout/motor/scripts"]) mkdirSync(de(d), { recursive: true });
writeFileSync(de("registry.json"), JSON.stringify({ projects: [{ name: "Atlas Web", path: de("proy", "atlas"), desc: "La web", tests: "npm test" }] }));
writeFileSync(de("settings.json"), "{}");
writeFileSync(de("plan"), "max\n");
writeFileSync(de("CLAUDE.md"), "");

// El instalador de mentira: marca los pasos como el de verdad y espera a que la prueba le deje seguir.
writeFileSync(
  de("checkout", "motor", "scripts", "instalar-producto.sh"),
  `#!/usr/bin/env bash
F=${de("f")}
seguir() { while [ ! -e "$F/$1" ]; do sleep 0.1; done; }
echo "paso   compilando"; seguir compilado
if [ -e "$F/falla" ]; then echo "fatal: unable to access 'https://github.com/x/y/': Could not resolve host: github.com"; exit 1; fi
echo "paso   motor"; seguir motor
echo "paso   ventana"; seguir ventana
echo "listo."
`,
);
chmodSync(de("checkout", "motor", "scripts", "instalar-producto.sh"), 0o755);
const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=p", "-c", "user.email=p@p", "-c", "init.defaultBranch=main", ...a], { cwd, stdio: "pipe" });
git(de("checkout"), "init", "-q");
git(de("checkout"), "add", "motor/scripts/instalar-producto.sh");
git(de("checkout"), "commit", "-qm", "v");
git(de("checkout"), "tag", "v9.9.9");
git(tmp, "clone", "-q", "--bare", de("checkout"), de("origen.git"));
git(de("checkout"), "remote", "add", "origin", de("origen.git"));
const anotarCheckout = () => writeFileSync(de("home", ".config", "trama", "checkout"), de("checkout") + "\n");
anotarCheckout();

const releases = http.createServer((_q, r) => {
  r.writeHead(200, { "content-type": "application/json" });
  r.end(JSON.stringify({ tag_name: "v9.9.9" }));
});
await new Promise((r) => releases.listen(0, "127.0.0.1", r));

const azar = (base) => base + Math.floor(Math.random() * 600);
const puerto = azar(22000);
const cdpPuerto = azar(23000);
const entorno = {
  ...process.env,
  HOME: de("home"),
  XDG_CONFIG_HOME: de("home", ".config"),
  XDG_DATA_HOME: de("home", ".local", "share"),
  XDG_STATE_HOME: de("home", ".local", "state"),
  XDG_CACHE_HOME: de("home", ".cache"),
  PUERTO: String(puerto),
  CARPETA: de("f"),
  CLAVE_BUENA: BUENA,
  TRAMA_RELEASES_URL: `http://127.0.0.1:${releases.address().port}/`,
  HILOS_STATE: de("hilos"),
  PA_STATE: de("pa"),
  HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
  PA_FALSO_LOG: de("pa-falso.log"),
  PROYECTOS_REGISTRY: de("registry.json"),
  HILOS_SESIONES: de("sesiones"),
  HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
  HILOS_CLAUDE_SETTINGS: de("settings.json"),
  HILOS_CLAUDE_MD: de("CLAUDE.md"),
  HILOS_PA_PLAN: de("plan"),
  HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
  HILOS_AGY: "/nonexistent/agy",
  HILOS_OPENCODE: path.join(raiz, "scripts/falsos/opencode"),
  HILOS_TABLERO: "/bin/false",
  HILOS_IDIOMA: "es",
};
delete entorno.CLAUDE_CONFIG_DIR;

let motor = null;
let salidaMotor = "";
async function prender() {
  motor = spawn(process.execPath, [path.join(raiz, "scripts/motor-actualizar-falso.mjs")], { env: entorno, stdio: ["ignore", "pipe", "pipe"] });
  motor.stderr.on("data", (d) => (salidaMotor += d));
  await new Promise((r, x) => {
    motor.stdout.on("data", (d) => String(d).includes("listo") && r());
    motor.on("exit", (c) => x(new Error(`el motor de prueba salió (${c}): ${salidaMotor.slice(-2000)}`)));
  });
}
const apagar = async () => {
  if (!motor || motor.exitCode !== null) return;
  const fin = new Promise((r) => motor.once("exit", r));
  motor.kill("SIGKILL");
  await fin;
};
const dejar = (nombre) => writeFileSync(de("f", nombre), "");
const sacar = (...n) => n.forEach((x) => rmSync(de("f", x), { force: true }));
const OCUPADA = {
  lideres: 1,
  workers: 2,
  otras: 0,
  leyendo: false,
  nombres: ["Catálogo de plantas"],
  detalle: [
    { tipo: "chat", id: "c1", nombre: "Catálogo de plantas" },
    { tipo: "worker", id: "w1", nombre: "Fotos del vivero", chat: "Catálogo de plantas" },
    { tipo: "worker", id: "w2", nombre: "Precios de las macetas", chat: "Turnos de la peluquería" },
  ],
};
const ocupar = (o) => writeFileSync(de("f", "ocupacion.json"), JSON.stringify(o));
ocupar(OCUPADA);

let chrome = null;
try {
  await prender();
  chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${cdpPuerto}`, `--user-data-dir=${de("chrome")}`, "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--hide-scrollbars", "about:blank"], { env: entorno, stdio: "ignore" });
  let wsUrl = null;
  for (let i = 0; i < 100 && !wsUrl; i++) {
    try {
      wsUrl = (await (await fetch(`http://127.0.0.1:${cdpPuerto}/json/list`)).json()).find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!wsUrl) await espera(100);
  }
  if (!wsUrl) throw new Error("Chrome no abrió el puerto de CDP");
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  const errores = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown") errores.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.id && pend.has(m.id)) pend.get(m.id)(m), pend.delete(m.id);
  });
  const cdp = (method, params = {}) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params }))));
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, que, ...args) => {
    for (let i = 0; i < 150; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(100);
    }
    ok(false, `no llegó: ${que}`);
    console.log(`      en pantalla: ${await en(() => (document.querySelector(".ac") ?? document.body).innerText.slice(0, 600)).catch(() => "?")}`);
    return null;
  };
  const vista = (v) => hasta((v) => document.querySelector(".ac")?.dataset.vista === v, `la vista «${v}»`, v);
  const texto = () => en(() => (document.querySelector(".ac") ?? document.body).innerText);
  const tocar = async (sel) => {
    const p = await hasta(
      (sel) => {
        const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length && !e.disabled);
        if (!el) return null;
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      `algo para tocar en ${sel}`,
      sel,
    );
    if (!p) return;
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await espera(120);
  };
  const escribir = async (t) => {
    await en(() => document.querySelector(".ac-clave input").focus());
    await cdp("Input.insertText", { text: t });
    await espera(80);
    await tocar(".ac-clave button[type=submit]");
  };
  const foto = async (nombre) => {
    if (!fotos) return;
    await espera(700);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  };
  /** Lo que se ve a la vez: nada más ancho que la pantalla y cada botón de la pantalla, del tamaño del dedo. */
  const medidas = async (donde) => {
    const r = await en(() => ({
      ancho: Math.max(document.documentElement.scrollWidth, document.querySelector(".ac")?.scrollWidth ?? 0),
      chicos: [...document.querySelectorAll(".ac button, .ac summary, [data-aviso-celu]")].filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 43).map((b) => b.textContent),
    }));
    ok(r.ancho <= 412 && r.chicos.length === 0, `${donde}: entra a lo ancho y los botones miden para el dedo (${r.ancho} px, chicos: ${JSON.stringify(r.chicos)})`);
  };

  await cdp("Runtime.enable");
  await cdp("Page.enable");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `window.__tramaNoVuelveMs = 6000;` });
  await cdp("Page.navigate", { url: `http://127.0.0.1:${puerto}/` });

  // 1. El aviso a la vista, en la lista.
  await hasta(() => document.querySelector("[data-aviso-celu]")?.textContent.includes("Actualizar a la 9.9.9"), "el aviso debajo de «Trama»");
  ok(true, "el aviso «Actualizar a la 9.9.9» está a la vista en la lista");
  await medidas("lista");
  // 1b. Navegador nuevo: la guía está abierta y no puede tapar la pantalla.
  await hasta(() => !!document.querySelector(".tour")?.getClientRects().length, "la guía de un navegador nuevo");
  await tocar("[data-aviso-celu]");
  await vista("elegir");
  ok(await en(() => !document.querySelector(".tour")?.getClientRects().length), "la guía no tapa la pantalla de actualizar");
  await tocar(".ac .ac-volver");
  await hasta(() => !document.querySelector(".ac"), "la flecha cierra");
  await espera(800);
  await en(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Desactivar guías")?.click());
  await foto("1-aviso");

  // 2. La tarjeta del equipo.
  await tocar("[data-aviso-celu]");
  await vista("elegir");
  await hasta(() => document.querySelector(".ac [data-corriendo]")?.textContent.includes("1 chat y 2 workers"), "lo que corre, en la tarjeta");
  ok(await en(() => !!document.querySelector(".ac-tj .ac-ap[data-tipo] svg")), "la tarjeta lleva el dibujo del equipo");
  ok((await texto()).includes("Corriendo: 1 chat y 2 workers"), "lo que corre");
  await medidas("elegir");
  await foto("2-elegir");

  // 3. Qué está corriendo, con nombre.
  await tocar(".ac [data-principal]");
  await vista("corre");
  const corre = await texto();
  ok(corre.includes("que un chat tenga de fondo se cortan"), "avisa que lo de fondo se corta");
  ok(["Catálogo de plantas", "Fotos del vivero", "Precios de las macetas", "Se corta la respuesta", "Sigue trabajando"].every((x) => corre.includes(x)), "cada chat y worker con su nombre y qué le pasa");
  ok(corre.includes("Actualizar cuando terminen") && corre.includes("Actualizar ahora y cortar el chat"), "las dos salidas");
  await medidas("corriendo");
  await foto("3-corriendo");

  // 4. La contraseña: mala y después buena, esperando.
  await tocar(".ac [data-modo=esperar]");
  await vista("clave");
  await foto("4-contrasena");
  await medidas("contraseña");
  await escribir("mal");
  await hasta(() => document.querySelector(".ac [role=alert]")?.textContent.includes("Contraseña incorrecta"), "el aviso de contraseña mala");
  ok(!existsSync(de("hilos", "trama-actualizacion.json")), "con la contraseña mala no arrancó nada");
  await foto("4b-contrasena-mal");
  ok(!(await en(() => Object.values({ ...sessionStorage, ...localStorage }).join(" ").includes("mal"))) && (await en(() => document.querySelector(".ac-clave input").value)) === "", "la contraseña no queda en el campo ni guardada");
  await escribir(BUENA);
  await vista("curso");
  await hasta(() => document.querySelector(".ac .ac-l[data-tono=espera]")?.textContent.includes("Espera a 1 chat y 2 workers"), "la espera dicha");
  ok(true, "esperar: «Espera a 1 chat y 2 workers»");
  await foto("5b-esperando");
  ok(!(await en(() => Object.values({ ...sessionStorage, ...localStorage }).join(" "))).includes(BUENA), "la contraseña buena no queda guardada");
  await tocar(".ac [data-cancelar]");
  await vista("elegir");
  ok(true, "cancelar la espera vuelve a elegir");

  // 5. Actualizar ya, cortando el chat.
  await tocar(".ac [data-principal]");
  await vista("corre");
  await tocar(".ac [data-modo=ya]");
  await vista("clave");
  await escribir(BUENA);
  await vista("curso");
  await hasta(() => document.querySelector(".ac .ac-l")?.textContent.includes("Compilando, 2 de 4") && document.querySelector(".ac-tj .ac-ap").dataset.n === "1", "el paso de verdad en el dibujo");
  ok(true, "en curso: «Compilando, 2 de 4» y el dibujo en 1 de 4");
  await medidas("en curso");
  await foto("5-en-curso");
  dejar("compilado");
  await hasta(() => document.querySelector(".ac .ac-l")?.textContent.includes("Instalando, 3 de 4"), "el paso del motor");

  // 6. El corte: el motor de prueba se va.
  await apagar();
  await vista("corte");
  const corte = await texto();
  ok(corte.includes("Sin conexión con la PC") && corte.includes("Si está reiniciando Trama, vuelve sola"), "el corte lo dice sin afirmar que ya reinicia");
  await foto("6-corte");
  await vista("novuelve");
  const no = await texto();
  ok(no.includes("todavía no contesta") && no.includes("prendida y con internet"), "si no vuelve, lo dice con qué hacer");
  await medidas("no vuelve");
  await foto("6b-no-vuelve");
  await prender();
  await tocar(".ac-corte [data-principal]");
  await hasta(() => ["curso", "listo"].includes(document.querySelector(".ac")?.dataset.vista), "la pantalla vuelve sola al reconectar");
  ok(true, "volvió sola, sin recargar a mano");
  dejar("motor");
  dejar("ventana");

  // 7. Listo, con lo que se cortó.
  await vista("listo");
  await hasta(() => document.querySelector(".ac")?.textContent.includes("Se cortó la respuesta de «Catálogo de plantas»"), "qué se cortó");
  ok((await texto()).includes("Lista, con la 9.9.9"), "listo: «Lista, con la 9.9.9»");
  await medidas("listo");
  await foto("7-listo");
  await tocar(".ac [data-chats]");
  await hasta(() => !document.querySelector(".ac") && !sessionStorage.getItem("trama.actualizar-celu"), "volver a los chats cierra y olvida");

  // 8. Error: el instalador falla.
  sacar("compilado", "motor", "ventana");
  dejar("falla");
  dejar("compilado");
  ocupar({ lideres: 0, workers: 0, otras: 0, leyendo: false, detalle: [] });
  await tocar("[data-aviso-celu]");
  await vista("elegir");
  await hasta(() => document.querySelector(".ac [data-corriendo]")?.textContent.includes("Ningún chat respondiendo ni workers"), "nada respondiendo");
  ok((await texto()).includes("que un chat tenga de fondo se cortan"), "sin nada respondiendo también avisa lo de fondo");
  await tocar(".ac [data-principal]");
  await vista("clave");
  await escribir(BUENA);
  await vista("error");
  const err = await texto();
  ok(err.includes("No hay conexión a internet") && err.includes("sigue en la"), "el error en llano, y que la PC sigue como antes");
  await medidas("error");
  await foto("8-error");
  sacar("falla", "compilado");
  await tocar(".ac [data-principal]");
  await vista("clave");
  await escribir(BUENA);
  await vista("curso");
  ok(true, "reintentar pide la contraseña y vuelve a instalar");
  dejar("compilado");
  dejar("motor");
  dejar("ventana");
  await vista("listo");
  // 8b. Salir con la flecha da por visto el final: un corte posterior no es un reinicio.
  await tocar(".ac .ac-volver");
  await hasta(() => !document.querySelector(".ac") && !sessionStorage.getItem("trama.actualizar-celu"), "la flecha en «listo» cierra y olvida");
  await apagar();
  await espera(2500);
  ok(!(await en(() => !!document.querySelector(".ac"))), "sin instalar nada, quedarse sin PC no abre la pantalla del reinicio");

  // 8c. Página nueva contra un motor anterior: no queda «Mirando la PC» sin salida.
  dejar("viejo");
  await prender();
  await cdp("Page.reload");
  await tocar("[data-aviso-celu]");
  await hasta(() => !!document.querySelector(".ac [data-recargar]"), "recargar");
  ok((await texto()).includes("Puede tener una Trama anterior") && !(await texto()).includes("Mirando la PC") && (await en(() => !!document.querySelector(".ac [data-chats]"))), "dice qué pasa, deja recargar y volver");
  await medidas("motor anterior");
  await foto("10-motor-anterior");
  sacar("viejo");
  await tocar(".ac [data-chats]");

  // 9. Un motor que no puede actualizar (sin checkout, como en Windows): se dice, sin botón.
  rmSync(de("home", ".config", "trama", "checkout"));
  await apagar();
  await prender();
  await cdp("Page.reload");
  await hasta(() => !!document.querySelector('[data-panel="ajustes"]'), "la lista");
  await tocar('[data-panel="ajustes"]');
  await tocar('.aj-it[data-cat="actualizaciones"]');
  await tocar("[data-actualizar-celu]");
  await vista("nopuede");
  ok((await texto()).includes("no se puede actualizar desde el celular") && !(await en(() => document.querySelector(".ac [data-principal]"))), "lo dice claro y no ofrece un botón que no anda");
  await foto("9-no-puede");

  ok(errores.length === 0, `sin errores en la página (${errores.slice(0, 3).join(" | ")})`);
  ws.close();
} catch (e) {
  ok(false, e instanceof Error ? e.stack : String(e));
  if (salidaMotor) console.log(salidaMotor.slice(-2000));
} finally {
  chrome?.kill("SIGKILL");
  await apagar();
  releases.close();
  // El instalador de mentira queda suelto a propósito (como el de verdad): que ninguno se quede esperando.
  for (const f of ["compilado", "motor", "ventana"]) dejar(f);
  await espera(500);
  await esperarYBorrar(tmp, chrome);
}
console.log(fallas ? `\n${fallas} fallas` : "\ntodo bien");
process.exit(fallas ? 1 : 0);
