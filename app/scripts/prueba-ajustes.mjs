#!/usr/bin/env node
// Prueba de Ajustes editable (plan, red de seguridad y acceso desde el celular) con fixtures y `HILOS_FALLA=remoto-guardar`
// (el primer cambio del acceso del celular falla; después anda). El plan y la red de seguridad siguen con Guardar: lo escrito
// no se guarda hasta Guardar, lo que no vale se dice en línea y no deja guardar, Cancelar vuelve a lo guardado, y lo guardado
// vuelve al reabrir el panel. El acceso del celular no tiene Guardar: prender, apagar, agregar, quitar y el puerto se mandan al
// tocarlos (Enter o salir del campo, en el puerto), un error se dice en palabras y lo que vuelve del motor es lo que se muestra.
// Nada toca `pa`, el settings ni `remoto.json` de verdad.
//   npm run build && node scripts/prueba-ajustes.mjs        (FOTOS=<carpeta> deja capturas)
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "hilos-ajustes-")));
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const puerto = 9300 + Math.floor(Math.random() * 600);

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: {
    ...process.env,
    HILOS_PRUEBA: "60",
    HILOS_IDIOMA: "es",
    HILOS_FIXTURES: "1",
    HILOS_FALLA: "remoto-guardar",
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    HILOS_HYPRCTL: "/bin/false",
    HILOS_KITTEN: "/bin/false",
  },
  stdio: "ignore",
});

async function conectar() {
  for (let i = 0; i < 150; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      const p = ts.find((t) => t.type === "page");
      if (p) return p.webSocketDebuggerUrl;
    } catch {}
    await espera(100);
  }
  throw new Error("la app no abrió el puerto de CDP");
}

const ws = new WebSocket(await conectar());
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
async function en(fn, ...args) {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  return r.result?.result?.value;
}
async function hasta(fn, tope, ...args) {
  for (let i = 0; i < tope * 20; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(50);
  }
  return null;
}
async function foto(nombre) {
  if (!fotos) return;
  await espera(300);
  const r = await cdp("Page.captureScreenshot", { format: "png" });
  writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
}
/** Abre o cierra Ajustes: su botón del pie, por `data-panel` (no por posición: el orden del pie cambia). */
const alternar = () => en(() => document.querySelector('.pie button[data-panel="ajustes"]')?.click());
/** Escribe en un campo como lo haría el teclado (React escucha `input`). */
const escribir = (sel, valor) =>
  en(
    (sel, valor) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, valor);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    },
    sel,
    valor,
  );
const texto = (sel) => en((sel) => document.querySelector(sel)?.textContent ?? null, sel);
const valor = (sel) => en((sel) => document.querySelector(sel)?.value ?? null, sel);
/** La barra de Guardar es una sola (suma plan y compactación, modelos y celular): 0 Guardar, 1 Cancelar. */
const GUARDAR = 0;
const CANCELAR = 1;
const boton = (_b, cual) => en((c) => document.querySelectorAll(".pn-barra .btn2")[c === 0 ? 1 : 0]?.click(), cual);
const apagado = (_b, cual) => en((c) => document.querySelectorAll(".pn-barra .btn2")[c === 0 ? 1 : 0]?.disabled, cual);
/** Lo que dice la barra (también los avisos de los bloques, como "Apretá Agregar"). */
const aviso = () => en(() => document.querySelector(".pn-barra")?.textContent ?? "");
const PUERTO = '[data-celular] input[aria-label="Puerto"]';
const NUEVO = "[data-celular] .pn-nuevo .pn-campo";
/** La dirección está en el paso 3 de la guía, plegada cuando ya hay un celular conectado: se abre como lo haría la persona. */
const abrirGuia = () => en(() => document.querySelector("[data-celular] .cel-guia-b[aria-expanded='false']")?.click());
const agregar = () => en(() => document.querySelector("[data-celular] .pn-nuevo button")?.click());
const agregarApagado = () => en(() => document.querySelector("[data-celular] .pn-nuevo button")?.disabled);
const lista = async () => (await en(() => [...document.querySelectorAll("[data-celular] .pn-disp-nom")].map((e) => e.textContent))).join(",");
const errores = () => en(() => [...document.querySelectorAll("[data-celular] .pn-campo-error")].map((e) => e.textContent));
/** El interruptor del celular: abre su selector y elige la opción cuyo nombre empieza con `txt` ("Prendido" / "Apagado"). */
const ACCESO = "[data-opc='ajustes.celAcceso']";
const elegirAcceso = async (txt) => {
  await en((c) => document.querySelector(`${c} .pn-sel button`)?.click(), ACCESO);
  await hasta(() => document.querySelectorAll("[role=option]").length > 0, 3);
  await en((txt) => [...document.querySelectorAll("[role=option]")].find((o) => o.textContent.trim().startsWith(txt))?.click(), txt);
};

async function abrir() {
  await alternar();
  // Ajustes muestra una categoría a la vez y la barra de Guardar sólo aparece con cambios: se espera la barra lateral.
  return hasta(() => !!document.querySelector(".aj-it[data-cat]"), 8);
}
async function reabrir() {
  await alternar();
  await espera(300);
  return abrir();
}

try {
  ok(await hasta(() => !!document.querySelector(".pie button"), 15), "la app abrió");
  ok(await abrir(), "Ajustes abre con su barra de categorías");

  // --- La compactación (General): un selector de topes, borrador, cancelar y guardar -----------------------------------
  const COMP = "[data-opc='ajustes.compactar']";
  // El tope es un campo en miles de tokens con atajos (100 k … 300 k) y «Sin tope»: se lee el campo, o «Sin tope» si ese atajo está marcado.
  const tope = () =>
    en((c) => (document.querySelector(`${c} .pn-chips button:last-child`)?.getAttribute("aria-pressed") === "true" ? "Sin tope" : (document.querySelector(`${c} input`)?.value ?? "")), COMP);
  const atajos = () => en((c) => [...document.querySelectorAll(`${c} .pn-chips button`)].map((o) => o.textContent.replace(/\s+/g, " ").trim()), COMP);
  const elegirTope = async (txt) => {
    const lista = await atajos();
    await en((c, txt) => [...document.querySelectorAll(`${c} .pn-chips button`)].find((o) => o.textContent.includes(txt))?.click(), COMP, txt);
    await espera(150);
    return lista;
  };
  await en(() => document.querySelector(".aj-it[data-cat='general']")?.click());
  ok(await hasta(() => !!document.querySelector(".aj-cat:not([hidden]) [data-opc='ajustes.compactar']"), 3), "la compactación está en General");
  ok((await tope()) === "300", "el campo muestra lo guardado (300 mil tokens)");
  ok(await en(() => !document.querySelector(".pn-barra")), "sin cambios, la barra no se muestra");
  const opciones = await elegirTope("150");
  ok(["100", "150", "200", "300", "Sin tope"].every((x) => opciones.some((o) => o.includes(x))), "ofrece 100k, 150k, 200k, 300k y sin tope");
  ok((await en((c) => document.querySelector(`${c} input`)?.placeholder, COMP)) === "200", "y el default (200 mil) es lo que dice el campo vacío");
  ok((await tope()) === "150", "elegir un atajo lo pone en el campo");
  ok(/sin guardar/i.test(await aviso(0)) && !(await apagado(0, GUARDAR)), "con un cambio, la barra dice 'Cambios sin guardar' y Guardar se puede apretar");
  ok(await en(() => { const r = document.querySelector(".pn-barra")?.getBoundingClientRect(); return !!r && r.bottom <= innerHeight + 1 && r.top >= 0; }), "y la barra está a la vista");
  await foto("ajustes-compactar-editando");
  await boton(0, CANCELAR);
  await espera(150);
  ok((await tope()) === "300" && (await hasta(() => !document.querySelector(".pn-barra"), 3)), "Cancelar vuelve a lo guardado y la barra desaparece");
  await elegirTope("150");
  await reabrir();
  await en(() => document.querySelector(".aj-it[data-cat='general']")?.click());
  ok((await tope()) === "300", "lo elegido y no guardado no sobrevive: al reabrir sigue lo de antes");
  await elegirTope("Sin tope");
  await boton(0, GUARDAR);
  ok(await hasta(() => !document.querySelector(".pn-barra"), 5), "Guardar guarda y la barra desaparece");
  await reabrir();
  await en(() => document.querySelector(".aj-it[data-cat='general']")?.click());
  ok((await tope()) === "Sin tope", "y lo guardado vuelve al reabrir");
  await foto("ajustes-compactar-guardado");
  await en(() => document.querySelector(".aj-it[data-cat='modelos']")?.click());

  // --- El acceso desde el celular ------------------------------------------------------------------
  ok((await lista()) === "celu-de-prueba,tablet-sala", "la lista de dispositivos es la guardada");
  await escribir(NUEVO, "0.0.0.0");
  ok((await errores()).some((x) => /dirección/.test(x)), "0.0.0.0 como dispositivo se rechaza con el motivo en línea");
  ok(await agregarApagado(), "y Agregar no se puede apretar");
  await foto("ajustes-rechaza-direccion");
  await escribir(NUEVO, "");
  await escribir(PUERTO, "80");
  ok((await errores()).some((x) => /entre/.test(x)), "un puerto que no se puede abrir se rechaza en línea, sin mandarlo");
  await escribir(PUERTO, "8791");
  await escribir(NUEVO, "mi-tablet");
  ok(await en(() => !document.querySelector(".pn-barra")), "el celular no pasa por la barra de Guardar: lo escrito no la ensucia (sin cambios no hay barra)");
  await reabrir();
  await en(() => document.querySelector(".aj-it[data-cat='celular']")?.click());
  ok(await hasta(() => !!document.querySelector("[data-celular] .pn-nuevo"), 3), "la categoría Celular se abre");
  ok((await lista()) === "celu-de-prueba,tablet-sala", "un nombre escrito y no agregado no se manda: al reabrir no está");

  // Cada cambio se manda al tiro. El primero falla (HILOS_FALLA): el error va en palabras, la lista vuelve y el nombre escrito queda.
  await escribir(NUEVO, "mi-tablet");
  await agregar();
  ok(await hasta(() => /No se pudo aplicar/.test(document.querySelector("[data-celular] [role=alert]")?.textContent ?? ""), 5), "un cambio que falla dice por qué, en palabras");
  ok((await lista()) === "celu-de-prueba,tablet-sala" && (await valor(NUEVO)) === "mi-tablet", "y la lista vuelve a lo guardado, con el nombre escrito para reintentar");
  await foto("ajustes-guardar-falla");
  await agregar();
  ok(await hasta(() => (document.querySelector("[data-celular] .pn-disp")?.textContent ?? "").includes("mi-tablet"), 5), "al reintentar, Agregar lo aplica sin tocar Guardar");
  ok((await lista()) === "celu-de-prueba,tablet-sala,mi-tablet" && (await valor(NUEVO)) === "", "el dispositivo queda en la lista y el campo se vacía");
  await en(() => document.querySelectorAll("[data-celular] .pn-quitar")[0]?.click());
  ok(await hasta(() => !document.querySelector("[data-celular] [role=alert]"), 3) && (await lista()) === "tablet-sala,mi-tablet", "× lo quita y se aplica al momento");

  // Enter también agrega (el teclado real, no un evento sintético).
  await escribir(NUEVO, "mi-celu");
  await en((s) => document.querySelector(s)?.focus(), NUEVO);
  const enter = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", ...enter, text: "\r" });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...enter });
  ok(await hasta(() => [...document.querySelectorAll("[data-celular] .pn-disp-nom")].map((e) => e.textContent).join(",") === "tablet-sala,mi-tablet,mi-celu", 5), "Enter en el nombre lo agrega y lo aplica");

  // El puerto se manda al salir del campo: 8800, y se ve en la dirección cuando escucha.
  await escribir(PUERTO, "8800");
  await en((s) => {
    const el = document.querySelector(s);
    el?.focus();
    el?.blur();
  }, PUERTO);
  await abrirGuia();
  ok(await hasta(() => /8800/.test(document.querySelector("[data-celular] code")?.textContent ?? ""), 5), "el puerto se aplica al salir del campo y la dirección lo muestra");

  // Apagar y prender: 'Prendiendo…' mientras contesta; si había un nombre escrito, se agrega al prender.
  await elegirAcceso("Apagado");
  ok(await hasta(() => /Apagado/.test(document.querySelector("[data-celular] [role=status]")?.textContent ?? ""), 5), "apagar lo dice en el estado");
  await escribir(NUEVO, "mi-reloj");
  await elegirAcceso("Prendido");
  ok(await hasta(() => /Prendiendo/.test(document.querySelector("[data-celular] [role=status]")?.textContent ?? ""), 1), "prender muestra 'Prendiendo…' mientras contesta");
  ok(await hasta(() => /Escuchando/.test(document.querySelector("[data-celular] [role=status]")?.textContent ?? "") && /8800/.test(document.querySelector("[data-celular] code")?.textContent ?? ""), 5), "y después 'Escuchando' con la dirección y el código");
  await foto("ajustes-celular-escucha");
  ok((await lista()) === "tablet-sala,mi-tablet,mi-celu,mi-reloj" && (await valor(NUEVO)) === "", "al prender, el nombre escrito se agregó");
  await foto("ajustes-celular");

  // Quitar el último dispositivo deja el acceso apagado (uno por uno: cada quitar parte de lo que quedó).
  for (let i = 0; i < 4; i++) {
    await en(() => document.querySelector("[data-celular] .pn-quitar")?.click());
    await espera(300);
  }
  ok((await lista()) === "" && /Apagado/.test(await texto("[data-celular] [role=status]")), "quitar todos deja el acceso apagado, sin dispositivos");
  await elegirAcceso("Prendido");
  ok(await hasta(() => /agregá al menos un dispositivo/.test(document.querySelector("[data-celular] [role=alert]")?.textContent ?? ""), 5), "prender sin dispositivos dice por qué");
  ok(/Apagado/.test(await texto(`${ACCESO} .pn-sel button`)), "y el acceso sigue apagado");

  // Lo aplicado vuelve al reabrir (el motor lo guardó), no lo que se quedó escrito.
  await reabrir();
  await en(() => document.querySelector(".aj-it[data-cat='celular']")?.click());
  ok(await hasta(() => !!document.querySelector("[data-celular] .pn-nuevo"), 3), "la categoría Celular se abre de nuevo");
  ok((await lista()) === "" && /8800/.test(await valor(PUERTO)), "lo aplicado vuelve al reabrir: sin dispositivos, con el puerto 8800");

  // Vuelve a Modelos (la categoría con que arranca Ajustes): lo de abajo mira ese arranque.
  await en(() => document.querySelector(".aj-it[data-cat='modelos']")?.click());

  // --- La estructura: categorías a la izquierda, buscador arriba, una categoría a la vez --------------------------------
  const cats = () => en(() => [...document.querySelectorAll(".aj-it")].map((b) => b.dataset.cat).join(","));
  const activa = () => en(() => document.querySelector(".aj-it[aria-current='page']")?.dataset.cat ?? null);
  const visibles = () => en(() => [...new Set([...document.querySelectorAll(".aj-cat:not([hidden])")].map((c) => c.dataset.cat))].join(","));
  const ir = (c) => en((c) => document.querySelector(`.aj-it[data-cat="${c}"]`)?.click(), c);
  ok((await cats()) === "modelos,cupos,locales,opencode,dsh,conectores,celular,apariencia,proyectos,actualizaciones,privado,general,guia", "la barra lateral lista las categorías de esta máquina (sin Cuentas: es del .exe de Windows)");
  ok((await activa()) === "modelos" && (await visibles()) === "modelos", "arranca en Modelos y sólo se ve esa categoría");
  ok(await en(() => [...document.querySelectorAll(".aj-it")].every((b) => b.querySelector("svg"))), "cada categoría lleva su ícono");
  await ir("cupos");
  ok((await activa()) === "cupos" && (await visibles()) === "cupos" && (await en(() => location.hash)) === "#ajustes/cupos", "elegir una categoría muestra sólo esa y la recuerda en la URL");
  ok(await en(() => !!document.querySelector(".aj-cat:not([hidden]) [data-opc='cu.plan.claude']") && !document.querySelector(".aj-cat:not([hidden]) [data-opc='ajustes.idioma']")), "lo de otras categorías no se ve");
  await foto("ajustes-cupos");

  // Escribir y cambiar de categoría no pierde el borrador: todo sigue montado.
  await boton(0, CANCELAR);
  await ir("general");
  await elegirTope("100");
  await ir("cupos");
  await ir("general");
  ok(!(await apagado(0, GUARDAR)) && (await tope()) === "100", "un borrador sin guardar sobrevive a cambiar de categoría y la barra de abajo sigue a la vista");
  await boton(0, CANCELAR);

  // El buscador: por título, por sinónimo en otro idioma, sin resultados, Esc, y saltar a la fila resaltándola.
  const BUSCA = ".aj-busca-c";
  const filas = () => en(() => [...document.querySelectorAll(".aj-res-f .aj-res-n")].map((e) => e.textContent));
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await en(() => document.querySelector(".aj-busca-c")?.focus());
  await escribir(BUSCA, "language");
  ok(await hasta(() => document.querySelectorAll(".aj-res-f").length > 0, 3), "el buscador encuentra una opción por un sinónimo en otro idioma");
  ok((await filas()).includes("Idioma"), "y la muestra con su título");
  await foto("ajustes-busca");
  await escribir(BUSCA, "zzzxqy");
  ok(await hasta(() => !!document.querySelector(".aj-res-vacio"), 3), "sin resultados lo dice en una línea");
  await en(() => document.querySelector(".aj-busca-c")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  ok((await hasta(() => document.querySelector(".aj-busca-c")?.value === "", 3)) && (await en(() => !!document.querySelector(".aj-busca-c") && !!document.querySelector(".pn-ajustes"))), "Esc borra lo escrito y no cierra el panel");
  await en(() => document.querySelector(".aj-busca-c")?.focus());
  await escribir(BUSCA, "idioma");
  await hasta(() => document.querySelectorAll(".aj-res-f").length > 0, 3);
  await en(() => document.querySelector(".aj-busca-c")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  ok(await hasta(() => document.querySelector(".aj-it[aria-current='page']")?.dataset.cat === "general", 3), "Enter en un resultado salta a su categoría");
  ok(await hasta(() => document.querySelector("[data-opc='ajustes.idioma']")?.hasAttribute("data-resalta"), 3), "y resalta la fila");
  ok((await valor(BUSCA)) === "", "y deja el buscador vacío");
  await foto("ajustes-resalta");
  ok(await hasta(() => !document.querySelector("[data-resalta]"), 4), "el resalte se apaga solo");

  // Angosto: con el panel chico la barra lateral pasa a un selector arriba (una ventana de 800 px).
  await cdp("Emulation.setDeviceMetricsOverride", { width: 800, height: 800, deviceScaleFactor: 1, mobile: false });
  await espera(400);
  ok(await en(() => getComputedStyle(document.querySelector(".aj-nav")).display === "none" && getComputedStyle(document.querySelector(".aj-sel")).display !== "none"), "a 800 px la barra lateral se vuelve un selector");
  ok(await en(() => document.querySelector(".aj-sel .pbtn, .aj-sel button")?.textContent?.includes("General")), "que dice la categoría de ahora");
  ok(await en(() => document.documentElement.scrollWidth <= innerWidth + 1 && document.querySelector(".aj")?.getBoundingClientRect().right <= innerWidth + 1), "y nada se sale de la pantalla");
  await foto("ajustes-800");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await espera(300);
  ok(await en(() => getComputedStyle(document.querySelector(".aj-nav")).display !== "none" && getComputedStyle(document.querySelector(".aj-sel")).display === "none"), "a 1280 px vuelve la barra lateral y el selector se esconde");
} finally {
  ws.close();
  await cerrarElectron(app);
  rmSync(tmp, { recursive: true, force: true });
}
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
