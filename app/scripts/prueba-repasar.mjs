#!/usr/bin/env node
// Prueba de punta a punta de la pestaña «Repasar» del Tablero: abre la app offscreen, en el tamaño de un celular y con el dedo, contesta 20
// ideas a puro toque, deshace la última, recupera una tirada, repite con el teclado en la PC y anota dos veces lo mismo. Verifica contra `items.jsonl` que no se pierde
// ninguna. El tablero es TEMPORAL: ideas inventadas o, con `ITEMS=/ruta/items.jsonl`, una copia de ese archivo (el original no se toca).
//   npm run build && python3 "$PA_GUARDIA" -- node scripts/prueba-repasar.mjs      FOTOS=/carpeta deja capturas
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-repasar-"));
const puerto = 9300 + Math.floor(Math.random() * 600);
for (const d of ["pa", "sesiones", "tablero", "casa"]) mkdirSync(path.join(tmp, d), { recursive: true });
writeFileSync(path.join(tmp, "registry.json"), JSON.stringify({ projects: [] }));
const archivo = path.join(tmp, "tablero", "items.jsonl");
const DIA = 86_400_000;
const cosas = ["perro", "gato", "loro", "pez", "mate", "termo", "silla", "mesa", "lámpara", "cuadro", "puerta", "ventana", "techo", "patio", "jardín", "auto", "moto", "bici", "tren", "barco", "avión", "globo", "remo", "reloj"];
if (process.env.ITEMS) writeFileSync(archivo, readFileSync(process.env.ITEMS));
else
  writeFileSync(
    archivo,
    cosas
      .map((c, n) => {
        const f = new Date(Date.now() - (120 - n) * DIA).toISOString();
        return JSON.stringify({ id: n + 1, columna: "ideas", proyecto: "casa", titulo: `Comprar repuesto ${c}`, detalle: "", prueba: "", origen: "", clave: "", head: null, creado: f, tocado: f, cerrado: null, hasta: null });
      })
      .join("\n") + "\n",
  );

const env = {
  ...process.env,
  TABLERO_DIR: path.join(tmp, "tablero"),
  TABLERO_VISTA: path.join(tmp, "tablero", "vista.json"),
  TABLERO_PANEL: "0",
  PA_STATE: path.join(tmp, "pa"),
  PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
  HILOS_TABLERO: path.join(raiz, "..", "motor", "bin", "tablero"),
  HILOS_PRUEBA: "90",
  HILOS_FIXTURES: "0",
  HILOS_IDIOMA: "es",
  HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
  PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
  HILOS_STATE: path.join(tmp, "hilos"),
  HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
  HILOS_SESIONES: path.join(tmp, "sesiones"),
  HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
  HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
  NPM_FALSO_LOG: path.join(tmp, "npm-falso.log"),
  HILOS_AGY: "/nonexistent/agy",
};
const items = () => readFileSync(archivo, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const cuenta = () => {
  const c = {};
  for (const i of items()) c[i.columna] = (c[i.columna] ?? 0) + 1;
  return c;
};
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// La vista la arma el CLI (`init`); la app sólo la lee.
await new Promise((r) => spawn(env.HILOS_TABLERO, ["init"], { env, stdio: "ignore" }).on("exit", r));
const antes = items();
console.log(`antes: ${antes.length} items ${JSON.stringify(cuenta())}`);

const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], { env, stdio: "ignore" });
let ws;
try {
  let url;
  for (let i = 0; i < 200 && !url; i++) {
    url = await fetch(`http://127.0.0.1:${puerto}/json/list`).then((r) => r.json()).then((l) => l.find((t) => t.type === "page")?.webSocketDebuggerUrl, () => null);
    if (!url) await espera(100);
  }
  if (!url) throw new Error("la app no abrió el puerto de CDP");
  ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  ws.addEventListener("message", (m) => {
    const j = JSON.parse(m.data);
    pend.get(j.id)?.(j);
    pend.delete(j.id);
  });
  const cdp = (method, params = {}) => new Promise((r, mal) => (pend.set(++n, (j) => (j.error ? mal(new Error(j.error.message)) : r(j.result))), ws.send(JSON.stringify({ id: n, method, params }))));
  const en = async (f, ...a) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${f})(...${JSON.stringify(a)})`, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? "falló en la página");
    return r.result.value;
  };
  const hasta = async (f, que, ...a) => {
    for (let i = 0; i < 150; i++) {
      if (await en(f, ...a).catch(() => false)) return true;
      await espera(100);
    }
    ok(false, `no llegó: ${que}`);
    return false;
  };
  const enDisco = async (f, que) => {
    for (let i = 0; i < 200; i++) {
      if (f(items())) return ok(true, que);
      await espera(100);
    }
    ok(false, que);
  };
  /** El centro de un elemento a la vista, su tamaño y si de verdad es lo que está arriba en ese punto. */
  const donde = (sel, i = 0) =>
    en((s, k) => {
      const e = document.querySelectorAll(s)[k];
      if (!e) return null;
      const c = e.getBoundingClientRect();
      const x = c.left + c.width / 2;
      const y = c.top + c.height / 2;
      return { x, y, ancho: c.width, alto: c.height, arriba: e.contains(document.elementFromPoint(x, y)) };
    }, sel, i);
  const tocar = async (sel, i = 0) => {
    // Lo recién aparecido no se puede tocar hasta que se pinta (`content-visibility: auto` lo saltea en el primer cuadro): se espera un
    // rato corto; si algo lo tapa de verdad, sigue tapado y falla.
    let p = await donde(sel, i);
    for (let k = 0; k < 20 && !p?.arriba; k++) {
      await espera(50);
      p = await donde(sel, i);
    }
    if (!p?.arriba) throw new Error(`no se puede tocar ${sel}: ${JSON.stringify(p)}`);
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    return p;
  };
  const tecla = async (key) => {
    await cdp("Input.dispatchKeyEvent", { type: "keyDown", key, text: key.length === 1 ? key : undefined });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key });
  };
  const foto = async (nombre) => {
    if (!process.env.FOTOS) return;
    mkdirSync(process.env.FOTOS, { recursive: true });
    writeFileSync(path.join(process.env.FOTOS, `${nombre}.png`), Buffer.from((await cdp("Page.captureScreenshot")).data, "base64"));
  };
  const quedan = () => en(() => Number(document.querySelector(".rp-tab-n")?.textContent ?? 0));
  const abrir = async () => {
    await hasta(() => !!document.querySelector('.pie button[data-panel="tablero"]'), "la barra");
    await en(() => document.querySelector('.pie button[data-panel="tablero"]').click());
    await hasta(() => document.querySelectorAll(".pd .tb-vistas button").length >= 3, "las pestañas");
    await en(() => document.querySelectorAll(".pd .tb-vistas button")[1].click());
    await hasta(() => !!document.querySelector(".rp-fila"), "las ideas");
  };

  // --- El celular, con el dedo ---
  await cdp("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 1, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await cdp("Page.reload");
  await espera(500);
  await abrir();
  const total = await quedan();
  console.log(`para repasar: ${total}`);
  const contestadas = [];
  let chico = Infinity;
  for (let k = 0; k < 20; k++) {
    contestadas.push(await en(() => document.querySelector(".rp-fila").dataset.repasoId));
    const p = await tocar(".rp-fila:first-child .rp-b", k % 3);
    chico = Math.min(chico, p.alto, p.ancho);
    await espera(270);
  }
  ok(new Set(contestadas).size === 20, "20 toques contestaron 20 filas distintas, sin mover la lista");
  ok(chico >= 44, `los botones miden ${chico} px o más`);
  const tras = await quedan();
  ok(tras <= total - 20, `el contador bajó de ${total} a ${tras}`);
  const ultima = contestadas.at(-1);
  await foto("deshacer");
  const d = await tocar(".rp-deshacer");
  ok(d.alto >= 44, `Deshacer a la vista, de ${d.alto} px`);
  await hasta((id) => !!document.querySelector(`[data-repaso-id="${id}"]`), "la deshecha en la lista", ultima);
  await enDisco((l) => l.find((i) => String(i.id) === ultima)?.columna === "ideas" && l.filter((i) => i.tocado && antes.find((a) => a.id === i.id)?.tocado !== i.tocado).length >= 20, "el CLI escribió las 20 y la última volvió a ideas");
  await espera(1500);
  ok(await en((id) => !!document.querySelector(`[data-repaso-id="${id}"]`), ultima), "la deshecha sigue en la lista después de releer el tablero");
  console.log(`después de 20 y deshacer: ${items().length} items ${JSON.stringify(cuenta())}`);

  // Un doble toque contesta una sola.
  const q = await quedan();
  const filas = await en(() => document.querySelectorAll(".rp-fila").length);
  await tocar(".rp-fila:first-child .rp-b", 2);
  await tocar(".rp-fila:first-child .rp-b", 2);
  await espera(300);
  ok((await en(() => document.querySelectorAll(".rp-fila").length)) === filas - 1, `un doble toque contesta una sola fila (${q} → ${await quedan()})`);

  // Desde lo tirado.
  await hasta(() => !!document.querySelector(".rp-cab .rp-cambia"), "el botón de tiradas");
  await tocar(".rp-cab .rp-cambia");
  await hasta(() => !!document.querySelector(".rp-tirada"), "la lista de tiradas");
  await foto("tiradas");
  const t0 = cuenta().tirado;
  await tocar(".rp-tirada .rp-b");
  await enDisco(() => cuenta().tirado === t0 - 1, "deshacer desde lo tirado la devuelve a ideas");

  // --- La PC, con el teclado ---
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp("Page.reload");
  await espera(500);
  await abrir();
  const id = (k) => en((x) => document.querySelectorAll(".rp-fila")[x]?.dataset.repasoId, k);
  const segunda = await id(1);
  if (segunda) {
    const col = items().find((i) => String(i.id) === segunda).columna;
    // Como la persona: un clic de verdad en la pestaña le deja el foco.
    const pest = await donde(".pd .tb-vistas button", 1);
    for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x: pest.x, y: pest.y, button: "left", clickCount: 1 });
    await tecla("ArrowDown");
    await espera(100);
    ok((await en(() => document.activeElement?.dataset?.repasoId)) === segunda, `la flecha marca la segunda fila (foco en ${await en(() => `${document.activeElement?.tagName}.${document.activeElement?.className}`)}, diálogos ${await en(() => document.querySelectorAll('[aria-modal="true"]').length)})`);
    await tecla("s");
    await enDisco((l) => l.find((i) => String(i.id) === segunda).columna === "sigue", "S la pasa a lo que sigue");
    await foto("teclado");
    await tecla("z");
    await enDisco((l) => l.find((i) => String(i.id) === segunda).columna === col, "Z la devuelve");
    await espera(300);
    ok((await en(() => document.activeElement?.dataset?.repasoId)) === segunda, "y vuelve a quedar marcada");
  }

  // El alta rápida: lo que ya estaba no se repite, se dice y se abre de un toque.
  await en(() => document.querySelectorAll(".pd .tb-vistas button")[2].click());
  await hasta(() => !!document.querySelector(".tb-alta input"), "el alta");
  const nueva = "Regar las plantas del balcón";
  const n0 = items().length;
  const anotar = async (txt) => {
    await en(() => document.querySelector(".tb-alta input").focus());
    await cdp("Input.insertText", { text: txt });
    await en(() => document.querySelector(".tb-alta").requestSubmit());
    await hasta(() => document.querySelector(".tb-alta input").value === "", "que se anote");
  };
  await anotar(nueva);
  ok(items().length === n0 + 1 && !(await en(() => !!document.querySelector(".tb-ya"))), "lo nuevo se anota y no dice nada");
  await anotar(nueva.toUpperCase());
  await hasta(() => !!document.querySelector(".tb-ya"), "el cartel de que ya estaba");
  ok(items().length === n0 + 1, "lo repetido no se anota dos veces");
  await foto("alta");
  await en(() => document.querySelector(".tb-ya-abrir").click());
  await espera(300);
  ok(await en((txt) => [...document.querySelectorAll(".tb-det, [class*=tb-d]")].some((e) => e.textContent.includes(txt)) && !document.querySelector(".tb-ya"), nueva), "y un toque lo abre");
  writeFileSync(archivo, items().filter((i) => i.titulo !== nueva).map((i) => JSON.stringify(i)).join("\n") + "\n");

  const despues = items();
  const orden = (l) => JSON.stringify(l.map((i) => [i.id, i.titulo]).sort((a, b) => a[0] - b[0]));
  console.log(`después: ${despues.length} items ${JSON.stringify(cuenta())}`);
  ok(despues.length === antes.length && orden(despues) === orden(antes), "no se perdió ni cambió ninguna idea");
} catch (e) {
  ok(false, String(e?.stack ?? e));
} finally {
  ws?.close();
  app.kill();
}
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
