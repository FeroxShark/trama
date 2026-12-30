#!/usr/bin/env node
// «Se abre» (src/hilo/abrir-chat/): el renglón tocado crece hasta ser el chat. En un celular de 412×915 y en una computadora de 1366×768,
// con fixtures y offscreen: que salga del renglón exacto y encaje en la cabecera, que al volver llegue a su renglón, que no se anime lo que
// no debe (teclado, deslizar, reducir movimiento), que no tape la caja de escribir y que no deje nada colgado. Nada toca la sesión real.
//   npm run build && node scripts/prueba-abrir-chat.mjs
//   FOTOS=<carpeta>   además deja los cuadros y un GIF de cada recorrido (pide ImageMagick)
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir(ancho, alto, celu, tema) {
  const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-seabre-")));
  const casa = path.join(tmp, "casa");
  mkdirSync(casa);
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_STATE: path.join(tmp, "estado"), HILOS_PERFIL: path.join(tmp, "perfil"), HILOS_AISLAR_PERMITE: path.resolve(raiz, "..", "motor"), HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: "estados-gestos-sin-abrir", HILOS_PANTALLA: path.join(tmp, "p"), HILOS_PANTALLA_MS: "600000", HILOS_TAM: `${ancho} ${alto}`, HILOS_ESCALA: "1", HILOS_TACTIL: celu ? "1" : "0", HILOS_IDIOMA: "es", ...(tema ? { HILOS_TEMA: tema } : null) },
    stdio: "ignore",
  });
  process.on("exit", () => app.kill("SIGKILL"));
  let url;
  for (let i = 0; i < 200 && !url; i++) {
    try {
      url = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page" && /^file:/.test(t.url))?.webSocketDebuggerUrl;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) throw new Error("la app no abrió el puerto de CDP");
  const ws = new WebSocket(url);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let n = 0;
  const pend = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    pend.get(m.id)?.(m);
  });
  const cdp = (method, params = {}) => new Promise((r) => { pend.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  async function en(fn, ...args) {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  }
  await espera(3000);
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  if (celu) {
    // Un teléfono de verdad: el dedo en vez del mouse (`pointer: coarse`), que es lo que prende el deslizar.
    await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 1, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await espera(400);
  }

  /** El toque de verdad: el dedo en el celular, el mouse en la computadora. */
  async function tocarEn(x, y) {
    if (celu) {
      await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else {
      await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
      await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    }
  }
  const caja = (sel) => en((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, sel);
  const centro = async (sel) => { const c = await caja(sel); return { x: Math.round(c.x + c.w / 2), y: Math.round(c.y + c.h / 2) }; };
  const tocar = async (sel) => { const p = await centro(sel); await tocarEn(p.x, p.y); };
  const ids = await en(() => [...document.querySelectorAll(".lista button[data-lider]")].map((b) => b.dataset.lider));
  const fila = (i) => `.lista button[data-lider="${ids[i]}"]`;
  const estado = () =>
    en(() => ({
      capas: document.querySelectorAll(".abrir-capa").length,
      sueltos: document.querySelectorAll(".abrir-capa, .abrir-logo, .abrir-titulo").length,
      marca: document.querySelector(".app").getAttribute("data-abre"),
      tapados: [...document.querySelectorAll(".migas :is(.ruta-tit, .mm-logo svg), .lista :is(.lch-logo, [data-titulo], .cal-tit-chat)")].filter((e) => e.style.opacity !== "").length,
      animaciones: document.getAnimations().filter((a) => ["linear", "cubic-bezier(0.2, 0, 0, 1)"].includes(a.effect?.getTiming().easing) && a.effect.getTiming().fill === "both" && !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).length,
    }));
  const limpio = (e) => e.sueltos === 0 && e.marca === null && e.tapados === 0 && e.animaciones === 0;
  const lento = (ms) => en((v) => document.documentElement.style.setProperty("--t-abrir", v), ms);
  /** Con la animación estirada: la para y la pone en el punto `p` (0 a 1). */
  const enPunto = (p) =>
    en(async (p) => {
      for (const a of document.getAnimations()) {
        const d = a.effect?.getTiming().duration;
        if (typeof d !== "number" || d < 50_000 || a instanceof CSSAnimation || a instanceof CSSTransition) continue;
        a.pause();
        a.currentTime = p * 100_000;
      }
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }, p);
  const png = async () => Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64");
  const cerrar = () => app.kill("SIGKILL");
  return { cdp, en, tocar, tocarEn, caja, centro, ids, fila, estado, limpio, lento, enPunto, png, cerrar };
}

const iguales = (a, b, t = 1.5) => !!a && !!b && ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) <= t);
const dice = (c) => (c ? `${Math.round(c.x)},${Math.round(c.y)} ${Math.round(c.w)}×${Math.round(c.h)}` : "nada");
/** La caja que deja ver la superficie ahora (su lugar más el `clip-path`). */
const seVe = (a) =>
  a.en(() => {
    const e = document.querySelector(".abrir-capa");
    if (!e) return null;
    const r = e.getBoundingClientRect();
    const [t, d = t, b = t, i = d] = getComputedStyle(e).clipPath.replace(/^inset\(| round.*$|\)$/g, "").split(" ").map(parseFloat);
    return { x: r.left + i, y: r.top + t, w: r.width - i - d, h: r.height - t - b };
  });

/** Los cuadros de un recorrido ya empezado (estirado) y su GIF al tiempo de verdad. */
async function filmar(a, nombre, antes) {
  if (!fotos) return;
  const dir = path.join(fotos, nombre);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const cuadros = [path.join(dir, "00-antes.png")];
  writeFileSync(cuadros[0], antes);
  const PUNTOS = 13;
  for (let i = 0; i < PUNTOS; i++) {
    await a.enPunto(i === PUNTOS - 1 ? 0.999 : i / PUNTOS);
    const f = path.join(dir, `${String(i + 1).padStart(2, "0")}-${String(i * 20).padStart(3, "0")}ms.png`);
    writeFileSync(f, await a.png());
    cuadros.push(f);
  }
  return async () => {
    const fin = path.join(dir, "14-despues.png");
    writeFileSync(fin, await a.png());
    const gif = path.join(fotos, `${nombre}.gif`);
    spawnSync("magick", ["-delay", "80", cuadros[0], "-delay", "2", ...cuadros.slice(1), "-delay", "110", fin, "-loop", "0", "-layers", "Optimize", gif]);
    spawnSync("magick", ["-delay", "80", cuadros[0], "-delay", "14", ...cuadros.slice(1), "-delay", "110", fin, "-loop", "0", "-layers", "Optimize", path.join(fotos, `${nombre}-lento.gif`)]);
    spawnSync("magick", ["montage", cuadros[0], ...[1, 2, 3, 5, 7, 9, 11].map((i) => cuadros[i]), fin, "-tile", "5x", "-geometry", "+6+6", "-background", "#777777", path.join(fotos, `${nombre}-cuadros.png`)]);
  };
}

async function recorrido(ancho, alto, celu, tema) {
  const tam = `${ancho}x${alto}${tema ? `-${tema}` : ""}`;
  const a = await abrir(ancho, alto, celu, tema);
  const volverALista = async () => {
    if (celu) await a.tocar(".hilo .migas .lado");
    await espera(700);
  };
  // En la computadora arranca en un chat cualquiera; en el celular, en la lista.
  if (!celu) {
    await a.tocar(a.fila(0));
    await espera(700);
  }
  const i = 2;
  const logo = await a.caja(`${a.fila(i)} .lch-logo`);
  const titulo = await a.caja(`${a.fila(i)} .cal-tit-chat`);
  const renglon = await a.caja(a.fila(i));
  const antes = await a.png();
  await a.lento("100s");
  await a.tocar(a.fila(i));
  await a.enPunto(0);
  const sale = await seVe(a);
  ok(iguales(sale, renglon), `${tam}: sale del renglón exacto (${dice(sale)} = ${dice(renglon)})`);
  const l0 = await a.caja(".abrir-logo");
  ok(!!l0 && Math.abs(l0.y + l0.h / 2 - (logo.y + logo.h / 2)) <= 1.5 && Math.abs(l0.x - logo.x) <= 1.5, `${tam}: el logo sale del de la fila (${dice(l0)} = ${dice(logo)})`);
  const t0 = await a.caja(".abrir-titulo");
  ok(!!t0 && Math.abs(t0.x - titulo.x) <= 1.5 && Math.abs(t0.y + t0.h / 2 - (titulo.y + titulo.h / 2)) <= 1.5, `${tam}: el título sale del de la fila (${dice(t0)} y ${dice(titulo)})`);
  const fin = await filmar(a, `abrir-${tam}`, antes);
  await a.enPunto(0.99999);
  const [lf, lc, tf, tc] = [await a.caja(".abrir-logo"), await a.caja(".hilo .migas .mm-logo svg"), await a.caja(".abrir-titulo"), await a.caja(".hilo .migas .ruta-tit")];
  ok(iguales(lf, lc), `${tam}: el logo termina en el de la cabecera, sin salto (${dice(lf)} = ${dice(lc)})`);
  ok(!!tf && !!tc && Math.abs(tf.x - tc.x) <= 1 && Math.abs(tf.y - tc.y) <= 1 && Math.abs(tf.h - tc.h) <= 1, `${tam}: el título termina en el de la cabecera, sin salto (${dice(tf)} = ${dice(tc)})`);
  const llega = await seVe(a);
  const escribir = await a.caja(".hilo .caja-zona .caja");
  ok(!!llega && (!escribir || llega.y + llega.h <= escribir.y + 1), `${tam}: la superficie no llega a la caja de escribir (${dice(llega)}; la caja en ${escribir && Math.round(escribir.y)})`);
  await a.enPunto(0);
  const texto = await a.caja(".hilo .caja textarea");
  const debajo = texto && (await a.en((x, y) => document.elementFromPoint(x, y)?.tagName, texto.x + texto.w / 2, texto.y + texto.h / 2));
  ok(!texto || debajo === "TEXTAREA", `${tam}: con la animación recién empezada, un toque en la caja de escribir llega a la caja (${debajo})`);
  // Una tecla la corta: queda todo como si no hubiera habido animación.
  await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Shift" });
  await espera(100);
  ok(a.limpio(await a.estado()), `${tam}: una tecla la corta y no queda nada`);
  await fin?.();

  if (celu) {
    // La vuelta, con el botón.
    const antesVuelta = await a.png();
    await a.tocar(".hilo .migas .lado");
    await espera(150);
    await a.enPunto(0);
    const desde = await seVe(a);
    ok(!!desde && desde.y === 0 && desde.w === ancho, `${tam}: la vuelta sale del chat entero (${dice(desde)})`);
    const finVuelta = await filmar(a, `volver-${tam}`, antesVuelta);
    await a.enPunto(0.99999);
    const hasta = await seVe(a);
    const ahora = await a.caja(a.fila(i));
    ok(iguales(hasta, ahora), `${tam}: la vuelta termina en su renglón (${dice(hasta)} = ${dice(ahora)})`);
    await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Shift" });
    await espera(400);
    ok(a.limpio(await a.estado()), `${tam}: después de volver no queda nada`);
    await finVuelta?.();
  }
  await a.lento("");

  // Al tiempo de verdad.
  await a.tocar(a.fila(1));
  await espera(40);
  ok((await a.estado()).capas === 1, `${tam}: al tiempo de verdad también se anima`);
  await espera(600);
  ok(a.limpio(await a.estado()), `${tam}: a los 600 ms ya no queda nada`);
  await volverALista();

  // Otro chat a mitad: corta y sigue con el nuevo.
  await a.lento("100s");
  await a.tocar(a.fila(0));
  await espera(100);
  if (celu) {
    await a.tocar(".hilo .migas .lado");
    await espera(150);
  }
  await a.tocar(a.fila(2));
  await espera(150);
  const mitad = await a.estado();
  ok(mitad.capas === 1, `${tam}: tocando otro chat a mitad queda una sola superficie (${mitad.capas})`);
  await a.lento("");
  await a.cdp("Input.dispatchKeyEvent", { type: "keyDown", key: "Shift" });
  await volverALista();

  // Veinte idas y vueltas seguidas, sin esperar a que terminen.
  const nodos = () => a.en(() => document.querySelectorAll("body > *").length);
  const antesDe = await nodos();
  for (let k = 0; k < 20; k++) {
    await a.tocar(a.fila(k % 2));
    await espera(k % 3 ? 60 : 380);
    if (celu) {
      await a.tocar(".hilo .migas .lado");
      await espera(k % 3 ? 90 : 420);
    }
  }
  await espera(900);
  const e = await a.estado();
  const despuesDe = await nodos();
  ok(a.limpio(e) && despuesDe === antesDe, `${tam}: 20 idas y vueltas no dejan nada colgado (${JSON.stringify(e)}; hijos de body ${antesDe} → ${despuesDe})`);

  // Lo que no se anima.
  await a.lento("100s");
  await a.en((sel) => document.querySelector(sel).focus(), a.fila(2));
  for (const type of ["keyDown", "keyUp"]) await a.cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: type === "keyDown" ? "\r" : undefined });
  await espera(300);
  const abierto = await a.en(() => document.querySelector(".hilo .ruta-tit")?.textContent);
  ok((await a.estado()).sueltos === 0 && !!abierto, `${tam}: con el teclado abre sin animar (${abierto})`);
  await a.lento("");
  await volverALista();
  await a.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await a.lento("100s");
  await a.tocar(a.fila(1));
  await espera(300);
  ok((await a.estado()).sueltos === 0, `${tam}: con «reducir movimiento» no se anima`);
  await a.lento("");
  await volverALista();
  await a.cdp("Emulation.setEmulatedMedia", { features: [] });

  if (celu) {
    // Sin el renglón a la vista, la salida de siempre.
    await a.tocar(a.fila(1));
    await espera(700);
    await a.en(() => { const l = document.querySelector(".lista"); l.scrollTop = l.scrollHeight; });
    await a.lento("100s");
    await a.tocar(".hilo .migas .lado");
    await espera(100);
    const lejos = await a.en((sel) => { const l = document.querySelector(".lista").getBoundingClientRect(); const f = document.querySelector(sel).getBoundingClientRect(); return f.bottom < l.top || f.top > l.bottom; }, a.fila(1));
    if (lejos) ok((await a.estado()).sueltos === 0, `${tam}: sin su renglón a la vista vuelve como siempre`);
    else console.log(`      (${tam}: la lista vuelve a mostrar el renglón abierto: no hay caso «fuera de la vista»)`);
    await a.lento("");
    await espera(700);
    // Deslizando con el dedo manda el gesto de siempre.
    await a.en(() => { document.querySelector(".lista").scrollTop = 0; });
    await a.tocar(a.fila(1));
    await espera(700);
    await a.lento("100s");
    await a.cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 60, y: 450 }] });
    for (let k = 1; k <= 14; k++) {
      await a.cdp("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 60 + k * 20, y: 450 }] });
      await espera(30);
    }
    await a.cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await espera(600);
    const enLista = await a.en(() => !document.querySelector(".app").hasAttribute("data-oculta"));
    const queda = await a.estado();
    ok(enLista && queda.sueltos === 0, `${tam}: deslizando se vuelve con el gesto de siempre, sin nada encima (en la lista: ${enLista}; capas ${queda.sueltos})`);
  }
  a.cerrar();
}

await recorrido(412, 915, true);
await recorrido(1366, 768, false);
await recorrido(412, 915, true, "claro");
await recorrido(1366, 768, false, "claro");
console.log(fallas ? `${fallas} fallas` : "todo bien");
process.exit(fallas ? 1 : 0);
