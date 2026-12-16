#!/usr/bin/env node
// Prueba de reordenar la barra arrastrando: abre la app offscreen (HILOS_PRUEBA, sin ventana) con
// el `pa` falso y cinco líderes de mentira (cada uno un `sleep` con su sesión), y con el mouse de
// verdad por CDP: un clic sin mover sigue abriendo, arrastrar un líder lo cambia de lugar en su
// carpeta (con la línea que dice dónde cae), Escape y soltar afuera cancelan, el orden queda en nombres.json y vuelve tal cual al abrir la app de nuevo.
// No toca `pa`, ni `claude`, ni el estado de verdad.
//   npm run build && node scripts/prueba-orden.mjs
//   FOTOS=<carpeta>   además deja la captura del arrastre a mitad de camino (de un líder)
// Con «Todos» la lista es la isla plana «Anteriores» (sin cabeceras de proyecto): reordenar a mano se hace con un proyecto elegido en la bandeja.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-orden-"));

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

for (const d of ["atlas", "brote"]) mkdirSync(path.join(tmp, "proy", d), { recursive: true });
mkdirSync(path.join(tmp, "pa"));
mkdirSync(path.join(tmp, "hilos"));
writeFileSync(
  path.join(tmp, "registry.json"),
  JSON.stringify({
    projects: [
      { name: "atlas", path: path.join(tmp, "proy", "atlas"), desc: "La web" },
      { name: "brote", path: path.join(tmp, "proy", "brote"), desc: "El jardín" },
    ],
  }),
);

// Cinco líderes de terminal de mentira: un `sleep` cada uno, con su sesión (pid y arranque reales).
// Tres viven en atlas (los movió el usuario: nombres.json) el cuarto en brote y el quinto hace visible la carpeta personal.
const ahora = Date.now();
const LIDERES = [
  { sid: "0a000000-0000-4000-8000-000000000001", nombre: "ana-uno", carpeta: "atlas" },
  { sid: "0a000000-0000-4000-8000-000000000002", nombre: "ana-dos", carpeta: "atlas" },
  { sid: "0a000000-0000-4000-8000-000000000003", nombre: "ana-tres", carpeta: "atlas" },
  { sid: "0a000000-0000-4000-8000-000000000004", nombre: "ana-cuatro", carpeta: "brote" },
  { sid: "0a000000-0000-4000-8000-000000000005", nombre: "ana-casa", carpeta: "general" },
  // Quieto en brote: ana-cuatro corre (tiene un worker vivo) y vive en «Calientes», no en la lista; este deja la carpeta a la vista como destino del arrastre.
  { sid: "0a000000-0000-4000-8000-000000000006", nombre: "ana-quieto", carpeta: "brote" },
];
const [UNO, DOS, TRES, CUATRO, , QUIETO] = LIDERES.map((l) => l.sid);
const sesiones = path.join(tmp, "sesiones");
mkdirSync(sesiones);
const procesos = LIDERES.map((l, i) => {
  const p = spawn("sleep", ["300"], { stdio: "ignore" });
  const arranque = Number(readFileSync(`/proc/${p.pid}/stat`, "utf8").split(") ").at(-1).split(" ")[19]);
  writeFileSync(
    path.join(sesiones, `${p.pid}.json`),
    JSON.stringify({
      pid: p.pid,
      sessionId: l.sid,
      cwd: l.carpeta === "general" ? os.homedir() : path.join(tmp, "proy", l.carpeta),
      kind: "interactive",
      entrypoint: "cli",
      name: l.nombre,
      // Creados con una hora de diferencia: el orden por defecto es uno, dos, tres.
      startedAt: Date.now() - (LIDERES.length - i) * 3_600_000,
      updatedAt: ahora,
      procStart: arranque,
    }),
  );
  return p;
});
const nombresJson = path.join(tmp, "hilos", "nombres.json");
// Orden fijo desde el arranque: los proyectos no flotan mientras se prueba el orden a mano.
writeFileSync(nombresJson, JSON.stringify({ version: 1, titulos: {}, proyectos: Object.fromEntries(LIDERES.map((l) => [l.sid, l.carpeta])), ocultos: [], orden: { carpetas: [], lideres: {}, prioridad: false } }));
const guardado = () => {
  try {
    return JSON.parse(readFileSync(nombresJson, "utf8"));
  } catch {
    return null;
  }
};

/** Abre la app sobre el mismo estado y devuelve cómo manejarla. */
async function abrir() {
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const app = spawn(path.join(raiz, "node_modules/electron/dist/electron"), [raiz, `--remote-debugging-port=${puerto}`, "--ozone-platform=headless", "--ozone-override-screen-size=1920,1200"], {
    env: {
      ...process.env,
      HILOS_PRUEBA: "90",
      HILOS_FIXTURES: "0",
      HILOS_IDIOMA: "es",
      HILOS_TAM: "1560 1100",
      HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
      PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
      PA_FALSO_LIDER: CUATRO,
      PA_STATE: path.join(tmp, "pa"),
      HILOS_STATE: path.join(tmp, "hilos"),
      HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
      PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
      HILOS_SESIONES: sesiones,
      HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
      CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
      TRAMA_FALSO_LOG: path.join(tmp, "claude-falso.log"),
      HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
      HILOS_AGY: "/nonexistent/agy", // sin agy instalado: el aviso de agy no sale ni toca la red
      NPM_FALSO_LOG: path.join(tmp, "npm-falso.log"),
      HILOS_TABLERO: "/bin/false",
    },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 150 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page")?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) {
    app.kill();
    throw new Error("la app no abrió el puerto de CDP");
  }
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) {
      pend.get(m.id)(m);
      pend.delete(m.id);
    }
  });
  const cdp = (method, params = {}) =>
    new Promise((r) => {
      const id = ++n;
      pend.set(id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  /** Corre `fn` en la página (se manda como texto) y devuelve lo que devuelva. */
  async function en(fn, ...args) {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  }
  /** Espera hasta que `fn` devuelva algo verdadero (tope 10 s). */
  async function hasta(fn, que, ...args) {
    for (let i = 0; i < 100; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(100);
    }
    console.log(`      (se esperó en vano: ${que})`);
    return null;
  }
  /** La caja de `sel` en la ventana. */
  const caja = (sel) =>
    en((sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }, sel);
  const raton = (type, p, apretado) =>
    cdp("Input.dispatchMouseEvent", { type, x: Math.round(p.x), y: Math.round(p.y), button: type === "mouseMoved" ? "none" : "left", buttons: apretado ? 1 : 0, clickCount: type === "mouseMoved" ? 0 : 1 });
  /** Aprieta en `de` y lleva el mouse hasta `a` de a pasos, sin soltar. */
  async function llevar(de, a, pasos = 8) {
    await raton("mouseMoved", de, false);
    await raton("mousePressed", de, true);
    for (let i = 1; i <= pasos; i++) await raton("mouseMoved", { x: de.x + ((a.x - de.x) * i) / pasos, y: de.y + ((a.y - de.y) * i) / pasos }, true);
    await espera(60);
  }
  const soltar = async (p) => {
    await raton("mouseReleased", p, false);
    await espera(350);
  };
  async function foto(nombre) {
    if (!fotos) return;
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  }
  /** Los líderes de una carpeta y las carpetas, como se ven. */
  const lideresDe = (carpeta) =>
    en((carpeta) => [...document.querySelectorAll(`.proy:has(> .proy-cab [data-carpeta="${carpeta}"]) .lider[data-lider]`)].map((e) => e.dataset.lider), carpeta);
  const carpetas = () => en(() => [...document.querySelectorAll(".proy-nom[data-carpeta]")].map((e) => e.dataset.carpeta));
  const abierto = () => en(() => document.querySelector(".lider[data-activa]")?.dataset.lider ?? null);
  /** Las fichas de la bandeja, en el orden en que se ven. */
  const fichas = () => en(() => [...document.querySelectorAll(".bandeja-proy [data-ficha]")].map((e) => e.dataset.ficha));
  /** Lo que se ve de un arrastre sobre la bandeja: la línea entre fichas, la ficha apagada, la que recibe un chat y su globo. */
  const arrastrandoFicha = () =>
    en(() => {
      const l = document.querySelector(".bp-linea");
      const g = document.querySelector(".bandeja-globo");
      const d = document.querySelector(".bandeja-proy [data-destino]");
      return {
        moviendo: !!document.querySelector(".app[data-moviendo]"),
        movida: document.querySelector(".bandeja-proy [data-movida]")?.dataset.ficha ?? null,
        linea: !!l?.hasAttribute("data-ve") && getComputedStyle(l).opacity === "1",
        destino: d?.dataset.ficha ?? null,
        anillo: d ? getComputedStyle(d).outlineStyle !== "none" && parseFloat(getComputedStyle(d).outlineWidth) >= 2 : false,
        globo: g?.hasAttribute("data-visible") ? g.textContent : null,
      };
    });
  /** Lo que se ve del arrastre: la línea, lo apagado y la marca en la raíz. */
  const arrastrando = () =>
    en(() => {
      const l = document.querySelector(".cae");
      const r = l?.getBoundingClientRect();
      return {
        moviendo: !!document.querySelector(".app[data-moviendo]"),
        movida: document.querySelector("[data-movida]")?.dataset.mueve ?? null,
        linea: !!l?.hasAttribute("data-ve") && getComputedStyle(l).opacity === "1",
        y: r ? r.top + r.height / 2 : null,
        ancho: r?.width ?? 0,
      };
    });
  const cerrar = async () => {
    ws.close();
    app.kill();
    await espera(400);
  };
  async function tecla(key, modifiers = 0) {
    const windowsVirtualKeyCode = { Escape: 27, Enter: 13, Home: 36, End: 35, ArrowUp: 38, ArrowDown: 40 }[key] ?? key.toUpperCase().charCodeAt(0);
    const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
    const datos = { key, code, windowsVirtualKeyCode, modifiers };
    // Con el foco en un botón, Chromium necesita el retorno de Enter para disparar el clic nativo.
    const text = key === "Enter" ? "\r" : undefined;
    await cdp("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...datos, text });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...datos });
  }
  return { cdp, en, hasta, tecla, caja, raton, llevar, soltar, foto, lideresDe, carpetas, abierto, fichas, arrastrandoFicha, arrastrando, cerrar };
}

const fila = (sid) => `.lider[data-lider="${sid}"]`;
/** Elige un proyecto en la bandeja (la ficha cuyo nombre accesible empieza con su nombre) y espera a que la lista sea la de ese proyecto. */
const elegirProyecto = async (nombre) => {
  ok(await a.en((n) => {
    const f = [...document.querySelectorAll(".bp-ficha")].find((b) => b.getAttribute("aria-label")?.startsWith(n));
    if (!f) return false;
    if (f.getAttribute("aria-pressed") !== "true") f.click();
    return true;
  }, nombre), `la bandeja tiene la ficha de ${nombre}`);
  await a.hasta((n) => document.querySelectorAll(".lista .proy").length === 1, "lista del proyecto", nombre);
  await espera(300);
};
const centro = (c) => ({ x: c.x + Math.min(c.w / 2, 60), y: c.y + c.h / 2 });
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let a;
let esperado = [];
try {
  a = await abrir();
  // La carpeta personal arranca plegada por estar quieta.
  ok(await a.hasta(() => document.querySelectorAll(".lista-plana [data-lider]").length >= 4 && !!document.querySelector(".lista-plana"), "los líderes en la isla «Anteriores»"), "llegaron los líderes a la barra");
  ok(await a.en(() => !!document.querySelector('[data-marco] .riel .lista')), "Chats arranca dentro del riel");
  // «Todos»: una sola isla plana, sin cabeceras de proyecto, y ningún líder de Calientes repetido abajo.
  ok(await a.en((c) => document.querySelectorAll(".lista .proy").length === 0 && document.querySelectorAll(".lista .proy-cab").length === 0 && document.querySelectorAll(`.lista-plana [data-lider="${c}"]`).length === 0, CUATRO), "«Todos»: isla plana sin cabeceras de proyecto ni el chat caliente repetido");
  ok(await a.en(() => document.querySelectorAll(".lista-plana [data-lider]").length >= 4), "«Anteriores» trae los chats quietos de todos los proyectos");
  // «Por proyecto»: la isla agrupada, un grupo plegado, y las dos cosas se recuerdan al abrir de nuevo. Al final vuelve a «Recientes».
  const elegirModo = async (modo) => {
    const q = centro(await a.caja('button.orden[aria-haspopup="menu"]'));
    await a.raton("mouseMoved", q, false);
    await a.raton("mousePressed", q, true);
    await a.raton("mouseReleased", q, false);
    await espera(300);

    await a.en((m) => document.querySelector(`[role="menu"] [data-accion="${m}"]`).click(), modo);
    await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado");
    await espera(300);
  };
  const grupo = () => a.en(() => {
    const b = document.querySelector('.lp-grupo[data-grupo="atlas"] .lp-grupo-cab');
    return b ? { abierto: b.getAttribute("aria-expanded"), filas: document.querySelectorAll('.lp-grupo[data-grupo="atlas"] .lp-fila').length, boton: document.querySelector('button.orden[aria-haspopup="menu"]').textContent.trim() } : null;
  });
  await elegirModo("proyecto");
  let g = await grupo();
  ok(g?.abierto === "true" && g.filas > 0 && g.boton === "Por proyecto", `«Por proyecto» agrupa la isla: ${JSON.stringify(g)}`);
  await a.en(() => document.querySelector('.lp-grupo[data-grupo="atlas"] .lp-grupo-cab').click());
  await espera(300);
  ok((await grupo())?.abierto === "false" && (await grupo()).filas === 0, "el encabezado pliega su grupo");
  for (let i = 0; i < 30 && guardado()?.orden?.modo !== "proyecto"; i++) await espera(100);
  ok(guardado()?.orden?.modo === "proyecto", `el modo queda guardado: ${guardado()?.orden?.modo}`);
  await a.cdp("Page.reload", {});
  await espera(500);
  ok(await a.hasta(() => !!document.querySelector('.lp-grupo[data-grupo="atlas"] .lp-grupo-cab'), "los grupos tras recargar"), "al recargar sigue «Por proyecto»");
  g = await grupo();
  ok(g.abierto === "false" && g.filas === 0 && g.boton === "Por proyecto", `y el grupo sigue plegado: ${JSON.stringify(g)}`);
  await elegirModo("recientes");
  ok(await a.en(() => !document.querySelector(".lp-grupo") && !!document.querySelector(".lista-plana [data-lider]")), "«Recientes» vuelve a la isla plana");

  await elegirProyecto("atlas");
  ok(igual(await a.lideresDe("atlas"), [UNO, DOS, TRES]), `con atlas elegido, a igual actividad, por creación: ${JSON.stringify(await a.lideresDe("atlas"))}`);
  ok(await a.en(() => document.querySelectorAll(".lista .proy").length === 1 && !document.querySelector(".lista-plana")), "y se dibuja sólo ese proyecto");

  // Un clic sin mover abre la sesión, como siempre. Antes, que la barra deje de acomodarse (las filas entran animadas).
  let quieta = null;
  for (let i = 0; i < 30; i++) {
    const c = JSON.stringify(await a.caja(fila(DOS)));
    if (c === quieta) break;
    quieta = c;
    await espera(100);
  }
  let p = centro(await a.caja(fila(DOS)));
  await a.raton("mouseMoved", p, false);
  await a.raton("mousePressed", p, true);
  await a.raton("mouseReleased", p, false);
  ok((await a.hasta((sid) => document.querySelector(".lider[data-activa]")?.dataset.lider === sid, "el líder abierto", DOS)) === true, "un clic sin mover abre la sesión");
  // Un temblor de un par de píxeles sigue siendo un clic.
  p = centro(await a.caja(fila(UNO)));
  await a.llevar(p, { x: p.x + 2, y: p.y + 2 }, 2);
  ok(!(await a.arrastrando()).moviendo, "mover un par de píxeles no empieza el arrastre");
  await a.soltar({ x: p.x + 2, y: p.y + 2 });
  ok((await a.abierto()) === UNO, "y abre la sesión igual");
  ok(igual(await a.lideresDe("atlas"), [UNO, DOS, TRES]) && !guardado()?.orden?.lideres?.atlas, "los clics no cambian el orden ni guardan nada");

  // Arrastrar: el tercero arriba del primero.
  const de = centro(await a.caja(fila(TRES)));
  const cajaUno = await a.caja(`.arbol[data-mueve="${UNO}"]`);
  const hasta = { x: de.x + 8, y: cajaUno.y + 4 };
  await a.llevar(de, hasta);
  let v = await a.arrastrando();
  ok(v.moviendo && v.movida === TRES, "pasados unos píxeles empieza el arrastre: la fila queda apagada en su lugar");
  ok(v.linea && Math.abs(v.y - cajaUno.y) <= 6 && v.ancho > 100, `la línea marca dónde cae: arriba del primero (y ${v.y?.toFixed(1)}, la fila en ${cajaUno.y.toFixed(1)})`);
  ok(igual(await a.lideresDe("atlas"), [UNO, DOS, TRES]), "mientras se arrastra nada cambia de lugar");
  await a.foto("arrastre");
  await a.soltar(hasta);
  ok(igual(await a.lideresDe("atlas"), [TRES, UNO, DOS]), `al soltar queda donde decía la línea: ${JSON.stringify(await a.lideresDe("atlas"))}`);
  v = await a.arrastrando();
  ok(!v.moviendo && !v.movida && !v.linea, "y no queda nada del arrastre a la vista");
  ok((await a.abierto()) === UNO, "soltar no abre la sesión arrastrada");
  for (let i = 0; i < 30 && !guardado()?.orden?.lideres?.atlas; i++) await espera(100);
  ok(igual(guardado()?.orden?.lideres?.atlas, [TRES, UNO, DOS]), `nombres.json lo guarda: ${JSON.stringify(guardado()?.orden)}`);
  ok(igual(guardado()?.proyectos?.[UNO], "atlas"), "sin pisar lo demás que había en nombres.json");

  // Escape cancela (y no cierra lo abierto).
  const deDos = centro(await a.caja(fila(DOS)));
  const cajaTres = await a.caja(`.arbol[data-mueve="${TRES}"]`);
  await a.llevar(deDos, { x: deDos.x, y: cajaTres.y + 3 });
  ok((await a.arrastrando()).linea, "otro arrastre: la línea está");
  await a.tecla("Escape");
  await espera(100);
  v = await a.arrastrando();
  ok(!v.moviendo && !v.linea, "Escape corta el arrastre");
  await a.soltar({ x: deDos.x, y: cajaTres.y + 3 });
  ok(igual(await a.lideresDe("atlas"), [TRES, UNO, DOS]), "y no mueve nada");
  ok((await a.abierto()) === UNO, "ni cierra lo que estaba abierto");

  // Soltar afuera de la barra cancela.
  const deDos2 = centro(await a.caja(fila(DOS)));
  await a.llevar(deDos2, { x: 700, y: cajaTres.y + 3 });
  v = await a.arrastrando();
  ok(v.moviendo && !v.linea, "afuera de la barra no hay línea");
  await a.soltar({ x: 700, y: cajaTres.y + 3 });
  ok(igual(await a.lideresDe("atlas"), [TRES, UNO, DOS]), "soltar afuera no mueve nada");
  // La bandeja: arrastrar la ficha de un proyecto lo reordena (el home no se arrastra) y un clic sin mover la sigue eligiendo.
  const ficha = (proy) => `.bandeja-proy [data-ficha="${proy}"]`;
  const centroFicha = async (proy) => {
    const c = await a.caja(ficha(proy));
    return { x: c.x + c.w / 2, y: c.y + c.h / 2 };
  };
  const antes = await a.fichas();
  console.log("      fichas:", antes.join(" "));
  const libres = antes.filter((f) => f !== "general");
  ok(libres.length >= 2 && antes.includes("general"), `la bandeja tiene el home y al menos dos proyectos: ${antes.join(" ")}`);
  const movida = libres.at(-1);
  const objetivo = libres[0];
  esperado = [movida, ...libres.slice(0, -1)];
  // El home no se arrastra.
  let pf = await centroFicha("general");
  await a.llevar(pf, { x: pf.x + 80, y: pf.y }, 6);
  ok(!(await a.arrastrandoFicha()).moviendo, "la ficha del home no se arrastra");
  await a.soltar({ x: pf.x + 80, y: pf.y });
  await a.en(() => document.activeElement?.blur?.());
  await elegirProyecto("atlas");
  // Un temblor sobre una ficha es un clic: la elige y no reordena.
  const otro = libres.find((f) => f !== "atlas");
  pf = await centroFicha(otro);
  await a.llevar(pf, { x: pf.x + 2, y: pf.y + 1 }, 2);
  ok(!(await a.arrastrandoFicha()).moviendo, "mover un par de píxeles sobre una ficha no empieza el arrastre");
  await a.soltar({ x: pf.x + 2, y: pf.y + 1 });
  ok(await a.hasta((n) => document.querySelector(`.bandeja-proy [data-ficha="${n}"]`)?.getAttribute("aria-pressed") === "true", "ficha elegida", otro), "y un clic con el mouse la elige");
  ok(igual(await a.fichas(), antes) && !guardado()?.orden?.carpetas?.length, "los clics no reordenan ni guardan nada");
  await elegirProyecto("atlas");
  // Arrastrar la última ficha al principio de las que se mueven.
  const de1 = await centroFicha(movida);
  const cObj = await a.caja(ficha(objetivo));
  const a1 = { x: cObj.x + 3, y: cObj.y + cObj.h / 2 };
  await a.llevar(de1, a1);
  let vf = await a.arrastrandoFicha();
  ok(vf.moviendo && vf.movida === movida && vf.linea, `arrastrar una ficha: queda apagada en su lugar y una línea marca dónde cae (${JSON.stringify(vf)})`);
  ok(igual(await a.fichas(), antes), "mientras se arrastra no cambia nada de lugar");
  await a.foto("bandeja-arrastre");
  await a.soltar(a1);
  ok(igual((await a.fichas()).filter((f) => f !== "general"), esperado), `al soltar, la ficha queda donde decía la línea: ${JSON.stringify(await a.fichas())}`);
  vf = await a.arrastrandoFicha();
  ok(!vf.moviendo && !vf.movida && !vf.linea, "y no queda nada del arrastre a la vista");
  for (let i = 0; i < 30 && !guardado()?.orden?.carpetas?.length; i++) await espera(100);
  // Una ficha sin chats ni registro no se guarda (`podar`): no cuenta como orden puesto a mano.
  const guardadas = guardado()?.orden?.carpetas ?? [];
  ok(guardadas.length > 0 && igual(guardadas.filter((f) => f !== "general"), esperado.filter((f) => guardadas.includes(f))), `nombres.json guarda el orden de los proyectos (el de siempre: orden.carpetas): ${JSON.stringify(guardadas)} para ${JSON.stringify(esperado)}`);
  ok(await a.en(() => document.querySelectorAll(".lista .proy").length === 1), "arrastrar una ficha no cambia el proyecto elegido");
  // Escape cancela.
  await a.llevar(await centroFicha(objetivo), { x: (await centroFicha(movida)).x - 6, y: (await centroFicha(movida)).y });
  ok((await a.arrastrandoFicha()).moviendo, "otro arrastre de ficha");
  await a.tecla("Escape");
  await espera(100);
  ok(!(await a.arrastrandoFicha()).moviendo, "Escape corta el arrastre de la ficha");
  await a.soltar({ x: 5, y: 5 });
  ok(igual((await a.fichas()).filter((f) => f !== "general"), esperado), "y no mueve nada");

  // Mover un chat: soltarlo sobre la ficha de otro proyecto corre lo mismo que el menú «Mover». Con atlas elegido, desde su fila.
  const enAtlas = () => a.lideresDe("atlas");
  ok(igual(await enAtlas(), [TRES, UNO, DOS]) || (await enAtlas()).includes(TRES), "(el chat que se mueve está en atlas)");
  const deChat = centro(await a.caja(fila(TRES)));
  const cBrote = await a.caja(ficha("brote"));
  const aBrote = { x: cBrote.x + cBrote.w / 2, y: cBrote.y + cBrote.h / 2 };
  await a.llevar(deChat, aBrote);
  vf = await a.arrastrandoFicha();
  ok(vf.moviendo && vf.destino === "brote" && vf.anillo, `un chat sobre la ficha de otro proyecto: la ficha se marca con anillo (${JSON.stringify(vf)})`);
  ok(/^Mover a /.test(vf.globo ?? "") && /brote/i.test(vf.globo ?? ""), `y su globo dice «Mover a …»: ${vf.globo}`);
  await a.foto("bandeja-mover");
  await a.soltar(aBrote);
  for (let i = 0; i < 30 && guardado()?.proyectos?.[TRES] !== "brote"; i++) await espera(100);
  await a.hasta(async () => true, "");
  await espera(600);
  ok(guardado()?.proyectos?.[TRES] === "brote" && !(await enAtlas()).includes(TRES), `soltado sobre brote, el chat se mueve ahí (${guardado()?.proyectos?.[TRES]}; en atlas quedan ${JSON.stringify(await enAtlas())})`);
  ok(!(await a.arrastrandoFicha()).moviendo, "y no queda nada del arrastre");
  // Soltar sobre su propio proyecto, o afuera, no hace nada.
  await elegirProyecto("brote");
  const deChat2 = centro(await a.caja(fila(TRES)));
  const cBr = await a.caja(ficha("brote"));
  const sobreSi = { x: cBr.x + cBr.w / 2, y: cBr.y + cBr.h / 2 };
  await a.llevar(deChat2, sobreSi);
  vf = await a.arrastrandoFicha();
  ok(vf.moviendo && !vf.destino && !vf.globo, "sobre la ficha de su propio proyecto no se marca nada");
  await a.soltar(sobreSi);
  ok(guardado()?.proyectos?.[TRES] === "brote", "y soltarlo ahí no lo mueve");
  await a.llevar(centro(await a.caja(fila(TRES))), { x: 700, y: 500 });
  await a.soltar({ x: 700, y: 500 });
  ok(guardado()?.proyectos?.[TRES] === "brote", "soltarlo afuera tampoco");
  // Y de vuelta: sobre la ficha de atlas.
  const deChat3 = centro(await a.caja(fila(TRES)));
  const cAt = await a.caja(ficha("atlas"));
  const aAtlas = { x: cAt.x + cAt.w / 2, y: cAt.y + cAt.h / 2 };
  await a.llevar(deChat3, aAtlas);
  await a.soltar(aAtlas);
  for (let i = 0; i < 30 && guardado()?.proyectos?.[TRES] === "brote"; i++) await espera(100);
  ok(guardado()?.proyectos?.[TRES] !== "brote", `de vuelta sobre atlas: ${guardado()?.proyectos?.[TRES] ?? "(sin asignación a mano)"}`);
  // Con «Todos»: un renglón de «Anteriores» soltado sobre una ficha.
  await a.en(() => document.querySelector(".bp-todos").click());
  ok(await a.hasta(() => !!document.querySelector(".lista-plana [data-lider]"), "isla plana"), "con «Todos» vuelve la isla «Anteriores»");
  await espera(300);
  const deRenglon = centro(await a.caja(`.lista-plana [data-lider="${QUIETO}"]`));
  const cAt2 = await a.caja(ficha("atlas"));
  const aAtlas2 = { x: cAt2.x + cAt2.w / 2, y: cAt2.y + cAt2.h / 2 };
  await a.llevar(deRenglon, aAtlas2);
  vf = await a.arrastrandoFicha();
  ok(vf.moviendo && vf.destino === "atlas" && /^Mover a /.test(vf.globo ?? ""), `un renglón de «Anteriores» sobre una ficha: se marca y dice «Mover a …» (${JSON.stringify(vf)})`);
  await a.soltar(aAtlas2);
  for (let i = 0; i < 30 && guardado()?.proyectos?.[QUIETO] !== "atlas"; i++) await espera(100);
  ok(guardado()?.proyectos?.[QUIETO] === "atlas", `el renglón se mueve a atlas (${guardado()?.proyectos?.[QUIETO]})`);
  const deRenglon2 = centro(await a.caja(`.lista-plana [data-lider="${QUIETO}"]`));
  const cBr2 = await a.caja(ficha("brote"));
  const aBrote2 = { x: cBr2.x + cBr2.w / 2, y: cBr2.y + cBr2.h / 2 };
  await a.llevar(deRenglon2, aBrote2);
  await a.soltar(aBrote2);
  for (let i = 0; i < 30 && guardado()?.proyectos?.[QUIETO] === "atlas"; i++) await espera(100);
  ok(guardado()?.proyectos?.[QUIETO] !== "atlas", "y de vuelta a brote");
  await elegirProyecto("atlas");
  ok(igual((await a.fichas()).filter((f) => f !== "general"), esperado), "mover chats no toca el orden de las fichas");

  // Sin otro proyecto a la vista no hay cabeceras donde soltar: mover un chat de proyecto se hace con el menú; la carpeta del home no se arrastra.
  ok(await a.en(() => document.querySelectorAll(".lista .proy").length === 1), "con un proyecto elegido no hay otras cabeceras donde soltar");

  // Cerrar la app y abrirla de nuevo: el mismo orden.
  await a.cerrar();
  a = await abrir();
  ok(await a.hasta((n) => document.querySelectorAll(".lista-plana [data-lider]").length === n - 1, "los líderes quietos, otra vez", LIDERES.length), "vuelven los líderes a la isla plana (el que corre vive en Calientes)");
  ok(igual((await a.fichas()).filter((f) => f !== "general"), esperado), `tras abrir de nuevo, las fichas como quedaron: ${JSON.stringify(await a.fichas())}`);
  await elegirProyecto("atlas");
  ok(igual(await a.lideresDe("atlas"), [TRES, UNO, DOS]), `tras abrir de nuevo, los líderes como quedaron: ${JSON.stringify(await a.lideresDe("atlas"))}`);

  // El menú (clic derecho): Subir / Bajar mueven un lugar, Orden por defecto limpia todo lo puesto a mano.
  const menuDe = async (css) => {
    await a.en((css) => {
      const el = document.querySelector(css);
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + r.height / 2 }));
    }, css);
    await a.hasta(() => !!document.querySelector('[role="menu"]'), "el menú");
  };
  const elegir = async (accion) => {
    const c = await a.caja(`[role="menu"] [data-accion="${accion}"]`);
    const q = centro(c);
    await a.raton("mouseMoved", q, false);
    await a.raton("mousePressed", q, true);
    await a.raton("mouseReleased", q, false);
    await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado");
    await espera(300);
  };
  const acciones = () => a.en(() => [...document.querySelectorAll('[role="menu"] [data-accion]')].map((e) => e.dataset.accion));
  await menuDe(fila(TRES));
  let ac = await acciones();
  ok(!ac.includes("subir") && ac.includes("bajar") && ac.includes("defecto"), `el primero de su carpeta ofrece Bajar y no Subir (y Orden por defecto, que hay algo a mano): ${ac.join(" ")}`);
  await elegir("bajar");
  ok(igual(await a.lideresDe("atlas"), [UNO, TRES, DOS]), `Bajar lo pasa un lugar: ${JSON.stringify(await a.lideresDe("atlas"))}`);
  for (let i = 0; i < 30 && !igual(guardado()?.orden?.lideres?.atlas, [UNO, TRES, DOS]); i++) await espera(100);
  ok(igual(guardado()?.orden?.lideres?.atlas, [UNO, TRES, DOS]), "nombres.json lo guarda");
  await menuDe(fila(DOS));
  ac = await acciones();
  ok(ac.includes("subir") && !ac.includes("bajar"), `el último ofrece Subir y no Bajar: ${ac.join(" ")}`);
  await elegir("subir");
  ok(igual(await a.lideresDe("atlas"), [UNO, DOS, TRES]), `Subir lo pasa un lugar: ${JSON.stringify(await a.lideresDe("atlas"))}`);
  await menuDe(fila(DOS));
  ok((await acciones()).includes("defecto"), "con algo puesto a mano el menú ofrece Orden por defecto");
  await a.foto("menu-orden");
  await elegir("defecto");
  ok(igual(await a.lideresDe("atlas"), [UNO, DOS, TRES]), `Orden por defecto: todo vuelve a lo de siempre (${JSON.stringify(await a.lideresDe("atlas"))})`);
  for (let i = 0; i < 30 && guardado()?.orden?.carpetas?.length; i++) await espera(100);
  ok(!guardado()?.orden?.carpetas?.length && !Object.keys(guardado()?.orden?.lideres ?? {}).length, `nombres.json queda sin orden: ${JSON.stringify(guardado()?.orden)}`);
  await menuDe(fila(DOS));
  ok(!(await acciones()).includes("defecto"), "sin nada a mano, el menú no ofrece Orden por defecto");
  await a.tecla("Escape");
  await a.hasta(() => !document.querySelector('[role="menu"]'), "menú cerrado");

  // El menú real del panel hace viajar el árbol: con él se tienen que mover los oyentes y el foco.
  const cambiarZona = async (zona) => {
    await a.en(() => document.querySelector('[data-panel="chats"] [aria-haspopup="menu"].acople-cab-btn').click());
    ok(await a.hasta((texto) => {
      const b = [...document.querySelectorAll(".acople-menu-op")].find((b) => b.textContent === texto);
      if (!b) return false;
      b.click();
      return true;
    }, "mover Chats", zona === "der" ? "Mover a la derecha" : "Mover a la izquierda"), "el menú permite mover Chats");
    const sel = zona === "der" ? '[data-panel="chats"][data-zona="der"] .acople-panel-cuerpo' : "[data-marco] .riel";
    ok(await a.hasta((sel) => document.querySelectorAll(".lista").length === 1 && !!document.querySelector(`${sel} .lista`), "lista remontada", sel), `una sola lista en ${zona}`);
    return sel;
  };
  for (const zona of ["der", "izq"]) {
    const sel = await cambiarZona(zona);
    await a.tecla("f", 2);
    ok(await a.hasta((s) => document.activeElement.matches(`${s} .buscar input`), "buscador", sel), `Ctrl+F enfoca el buscador en ${zona}`);
    await a.tecla("Escape");
    const [primero, segundo] = zona === "der" ? [UNO, DOS] : [DOS, UNO];
    const c = await a.caja(fila(primero));
    const p = { x: centro(c).x, y: c.y + 3 };
    await a.llevar(centro(await a.caja(fila(segundo))), p);
    ok((await a.arrastrando()).linea, `línea de orden en ${zona}`);
    await a.soltar(p);
    ok(igual(await a.lideresDe("atlas"), [segundo, primero, TRES]), `se reordena en ${zona}`);
  }

  // Transición de chats («Anteriores» → «Calientes»): al mandar un mensaje a un chat quieto de abajo, su fila viaja con
  // transform distinto de cero a mitad de la animación, los vecinos se corren, y al final queda en cero (escritorio y 412 px).
  await a.cerrar();
  const VIAJE_ESC = "0b000000-0000-4000-8000-000000000001";
  const VIAJE_CEL = "0b000000-0000-4000-8000-000000000002";
  const lideresJson = path.join(tmp, "hilos", "lideres.json");
  const cwdAtlas = path.join(tmp, "proy", "atlas");
  const hace2h = Math.floor(Date.now() / 1000) - 7200;
  writeFileSync(
    lideresJson,
    JSON.stringify({
      version: 1,
      lideres: [
        { sid: VIAJE_ESC, nombre: "viaje-escritorio", modelo: "claude-opus-5-5", effort: "high", creado: hace2h, ultimo: hace2h, cache_ttl_s: 3600, modo: "bypassPermissions", cwd: cwdAtlas },
        { sid: VIAJE_CEL, nombre: "viaje-celular", modelo: "claude-opus-5-5", effort: "high", creado: hace2h - 60, ultimo: hace2h - 60, cache_ttl_s: 3600, modo: "bypassPermissions", cwd: cwdAtlas },
      ],
    }),
  );
  {
    const dirTr = path.join(tmp, "claude", "projects", cwdAtlas.replace(/[^A-Za-z0-9]/g, "-"));
    mkdirSync(dirTr, { recursive: true });
    writeFileSync(path.join(dirTr, `${VIAJE_ESC}.jsonl`), "");
    writeFileSync(path.join(dirTr, `${VIAJE_CEL}.jsonl`), "");
  }
  a = await abrir();
  ok(
    await a.hasta(
      (s1, s2) => !!document.querySelector(`.lista-plana [data-lider="${s1}"]`) && !!document.querySelector(`.lista-plana [data-lider="${s2}"]`) && !!document.querySelector(".calientes .cal-isla"),
      "chats de viaje en «Anteriores»",
      VIAJE_ESC,
      VIAJE_CEL,
    ),
    "los chats quietos arrancan en «Anteriores» (con «Calientes» arriba)",
  );
  const probarViaje = async (sid, etiqueta) => {
    ok(await a.en((s) => {
      const b = document.querySelector(`.lista-plana [data-lider="${s}"]`);
      if (!b) return false;
      b.click();
      return true;
    }, sid), `${etiqueta}: se abre el chat desde «Anteriores»`);
    ok(await a.hasta(() => !!document.querySelector(".caja-zona textarea"), `caja de texto (${etiqueta})`), `${etiqueta}: abre la caja del chat`);
    await a.hasta(() => ![...document.querySelectorAll(".lista, .lista .cal-isla, .lista .lista-plana, .lista .lp-fila")].some((n) => n.getAnimations().length > 0), `lista quieta (${etiqueta})`);
    // Sonda en el DOM: mide transform/z-index a mitad de la animación y espera al cierre.
    await a.en((s) => {
      const lista = document.querySelector(".lista");
      const estado = { vioEnCalientes: false, dyMax: 0, cuadros: 0, zMax: 0, vecinoMovio: false, finalTransform: null, finalZ: null, listo: false };
      window.__viaje = estado;
      const dyDe = (el) => {
        if (!el) return 0;
        const t = getComputedStyle(el).transform;
        if (!t || t === "none") return 0;
        return Math.abs(new DOMMatrixReadOnly(t).m42);
      };
      const paso = (enCuadro) => {
        const li = lista.querySelector(`.calientes [data-lider="${s}"]`)?.closest(".cal-isla");
        if (!li) return false;
        estado.vioEnCalientes = true;
        const dy = dyDe(li);
        if (dy > estado.dyMax) estado.dyMax = dy;
        if (enCuadro && dy > 1) estado.cuadros++;
        const z = Number(getComputedStyle(li).zIndex) || 0;
        if (z > estado.zMax) estado.zMax = z;
        const ant = lista.querySelector(".lista-plana");
        const vecinos = [...lista.querySelectorAll(".calientes .cal-isla, .lista-plana .lp-fila")].filter((n) => n !== li);
        if (dyDe(ant) > 1 || vecinos.some((n) => dyDe(n) > 1)) estado.vecinoMovio = true;
        const siguen = [li, ant, ...vecinos].some((n) => n && n.getAnimations().length > 0);
        if (siguen) requestAnimationFrame(() => paso(true));
        else {
          estado.finalTransform = getComputedStyle(li).transform;
          estado.finalZ = li.style.zIndex;
          estado.listo = true;
        }
        return true;
      };
      const obs = new MutationObserver(() => {
        if (paso(false)) obs.disconnect();
      });
      obs.observe(lista, { childList: true, subtree: true });
    }, sid);
    await a.en(() => {
      const ta = document.querySelector(".caja-zona textarea");
      ta.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(ta, "despacio");
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await a.tecla("Enter");
    const r = await a.hasta(() => (window.__viaje?.listo ? window.__viaje : null), `fin de animación (${etiqueta})`);
    ok(!!r?.vioEnCalientes, `${etiqueta}: el chat pasó a «Calientes»`);
    ok(!!r && r.dyMax > 10 && r.cuadros >= 1, `${etiqueta}: a mitad de la animación tiene transform distinto de cero (${JSON.stringify(r)})`);
    ok(!!r?.vecinoMovio && r.zMax >= 2, `${etiqueta}: viaja por encima (z=${r?.zMax}) y los vecinos se corren`);
    ok(r?.finalTransform === "none" && r?.finalZ === "", `${etiqueta}: al terminar queda en transform none y sin z-index (${JSON.stringify(r)})`);
  };
  await probarViaje(VIAJE_ESC, "escritorio");
  // Ancho de celular (412 px): el mismo viaje de «Anteriores» a «Calientes».
  await a.cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 844, deviceScaleFactor: 1, mobile: true });
  ok(await a.hasta(() => innerWidth === 412 && !document.querySelector(".app[data-acople]"), "modo celular 412 px"), "pasa a ancho de celular (412 px)");
  await a.en(() => document.querySelector(".migas .lado")?.click());
  ok(await a.hasta((s) => !document.querySelector(".app[data-oculta]") && !!document.querySelector(`.lista-plana [data-lider="${s}"]`), "lista visible en 412 px", VIAJE_CEL), "en 412 px se ve la lista con el segundo chat en «Anteriores»");
  await a.hasta(() => !document.querySelector(".barra-cuerpo")?.getAnimations().length, "barra quieta en 412 px");
  await probarViaje(VIAJE_CEL, "celular 412 px");
  await a.cdp("Emulation.clearDeviceMetricsOverride");
  writeFileSync(lideresJson, JSON.stringify({ version: 1, lideres: [] }));

  // Con un único proyecto de 201 workers se cruza el umbral justo. Las fechas fijan el orden.
  await a.cerrar();
  const ids = Array.from({ length: 201 }, (_, i) => `20261004-${100000 + i}-${10000 + i}`);
  const inicio = Math.floor(Date.now() / 1000);
  writeFileSync(path.join(tmp, "pa", "lanzados.tsv"), ids.map((id, i) => [id, "teclado", `Fila de prueba ${i + 1}`, "prueba", "medium", "", inicio - i].join("\t")).join("\n") + "\n");
  a = await abrir();
  ok(await a.hasta(() => document.querySelectorAll("[data-marco] .calientes [data-fila]").length >= 201, "proyecto de 201 filas"), "llegaron los 201 workers");
  await a.tecla("f", 2);
  await a.hasta(() => document.activeElement.matches(".buscar input"), "buscador");
  await a.cdp("Input.insertText", { text: "teclado" });
  const virtual = () => {
    const lista = document.querySelector(".lista");
    const n = lista?.querySelectorAll("[data-fila]").length;
    return n > 0 && n < 201 && !!lista.querySelector(".relleno") && lista.scrollHeight > lista.clientHeight;
  };
  ok(await a.hasta(virtual, "ventana virtual"), "con 201 filas se pinta sólo un tramo");
  const conFoco = (id) => {
    const b = document.activeElement;
    if (!b.matches(`[data-fila="${id}"] .wbtn[data-cursor]`)) return false;
    const lista = b.closest(".lista").getBoundingClientRect();
    const cab = b.closest(".proy").querySelector(".proy-cab").getBoundingClientRect();
    const r = b.getBoundingClientRect();
    return r.top >= Math.max(lista.top, cab.bottom) - 1 && r.bottom <= lista.bottom + 1;
  };
  const recorrer = async (tecla, i) => {
    await a.tecla(tecla);
    ok(await a.hasta(conFoco, `foco en fila ${i + 1}`, ids[i]), `${tecla} deja la fila ${i + 1} enfocada y a la vista`);
  };
  const abrirFila = async (i, zona) => {
    await a.tecla("Enter");
    ok(await a.hasta((id) => !!document.querySelector(`[data-fila="${id}"] .wbtn[data-activa]`), "fila abierta", ids[i]), `Enter abre la fila ${i + 1} en ${zona}`);
  };
  await recorrer("ArrowDown", 0);
  await recorrer("End", 200);
  for (const zona of ["der", "izq"]) {
    await cambiarZona(zona);
    ok(await a.hasta(conFoco, "foco al remontar", ids[200]) && await a.en(virtual), `al remontar en ${zona} sigue virtualizada y enfocada la última fila`);
    await recorrer("ArrowUp", 199);
    await recorrer("Home", 0);
    await recorrer("ArrowDown", 1);
    // La última no debe seguir abierta de la zona anterior cuando probamos Enter de nuevo.
    await abrirFila(1, zona);
    await recorrer("End", 200);
    await abrirFila(200, zona);
  }
} finally {
  await a?.cerrar();
  for (const p of procesos) p.kill();
  rmSync(tmp, { recursive: true, force: true });
}
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo bien");
process.exit(fallas ? 1 : 0);
