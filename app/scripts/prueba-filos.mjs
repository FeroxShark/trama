#!/usr/bin/env node
// Prueba del celular con el dedo (CDP, sin ventana, datos inventados): los filos del chat, los tres lugares (lista, chat y Misión), la fila que
// abre el chat con su pregunta arriba, y el Atrás en orden: hoja, Misión, chat, lista. Las cuentas puras están en tests/deslizar.test.ts y filos.test.ts.
//   npm run build && node scripts/prueba-filos.mjs
//   SOLO=dedo         sólo el panel pegado al dedo: lento, envión, ida y vuelta, diagonal, frenar, agarrar en el aire, topes y scroll vertical
//   SOLO=fria         sólo la lista con todo quieto (HILOS_VARIANTE=fria); con FOTOS, sus fotos: con y sin fondo, clara, en inglés, al final y con calientes
//   FOTOS=<carpeta>   en vez de probar, deja las fotos: lista, chat, izquierda y derecha a mitad, Misión y pregunta, en dos tamaños y dos temas
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { abrirDemas, desplegarCarpetas } from "./desplegar-carpetas.mjs";
import { lanzarElectron } from "./electron-aislado.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
/** Un chat de la lista, sea de «Calientes» (`.cal-abrir`) o de una carpeta; y el que tiene una pregunta sin contestar. */
const FILA = ".barra-cuerpo [data-lider]";
const QUE_ESPERA = '.barra-cuerpo [data-lider="s-act-c1"]';
let fallas = 0;
const lineas = [];
const ok = (cond, que) => {
  lineas.push(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

let puertos = 9300 + Math.floor(Math.random() * 500);
async function abrir(env, W = 412, H = 915) {
  const casa = mkdtempSync(path.join(os.tmpdir(), "trama-filos-"));
  mkdirSync(path.join(casa, "estado"));
  const puerto = puertos++;
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: { ...process.env, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "c"), XDG_DATA_HOME: path.join(casa, "d"), XDG_STATE_HOME: path.join(casa, "s"), HILOS_PRUEBA: "120", HILOS_IDIOMA: "es", HILOS_FIXTURES: "1", HILOS_CAPTURA_MS: "120000", HILOS_STATE: path.join(casa, "estado"), HILOS_PRUEBA_PERFIL: path.join(casa, "perfil"), HILOS_AGY: "/nonexistent/agy", ...env },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 200 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) throw new Error("la app no abrió");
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
  const en = async (fn, ...args) => {
    const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (fn, ...args) => {
    for (let i = 0; i < 60; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(50);
    }
    return null;
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: true });
  await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp("Page.reload");
  // Con la máquina cargada la app tarda bastante más que los 3 s de `hasta`.
  for (let i = 0; i < 10 && !(await hasta(() => !!document.querySelector(".app"))); i++);
  await espera(900);
  await en(() => document.querySelector(".app").classList.remove("pointer-events-none"));
  // Cada evento lleva la hora en que el dedo lo hizo, como en un teléfono: sin eso CDP le pone la hora en que la página lo atiende.
  const t = (type, x, y) => cdp("Input.dispatchTouchEvent", { type, touchPoints: x === undefined ? [] : [{ x, y }], timestamp: (performance.timeOrigin + performance.now()) / 1000 });
  const dedo = { apoyar: (x, y) => t("touchStart", x, y), mover: (x, y) => t("touchMove", x, y), levantar: () => t("touchEnd"), cancelar: () => t("touchCancel") };
  const tocar = async (x, y, ms = 0) => {
    await dedo.apoyar(x, y);
    if (ms) await espera(ms);
    await dedo.levantar();
  };
  const centro = (sel) =>
    en((sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length);
      const r = el?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    }, sel);
  const tocarSel = async (sel, ms) => {
    // Con la letra agrandada la fila buscada puede quedar más abajo que la pantalla: primero se la trae.
    await en((sel) => document.querySelector(sel)?.scrollIntoView({ block: "nearest" }), sel);
    const c = await centro(sel);
    if (c) await tocar(c.x, c.y, ms);
    return !!c;
  };
  const llevar = async (x, y, dx, dy = 0, { pasos = 10, cada = 14, soltar = true, pausa = 130 } = {}) => {
    await dedo.apoyar(x, y);
    const t0 = performance.now();
    const enviados = [];
    for (let i = 1; i <= pasos; i++) {
      const at = i * cada - (performance.now() - t0);
      if (at > 0) await espera(at);
      enviados.push(dedo.mover(x + (dx * i) / pasos, y + (dy * i) / pasos));
    }
    await Promise.all(enviados);
    if (soltar) {
      // Quieto antes de soltar: sin envión (pausa 0 = con el envión del dedo).
      if (pausa) await espera(pausa);
      await dedo.levantar();
    }
  };
  const lugar = () =>
    en(() => {
      const app = document.querySelector(".app");
      const h = document.querySelector(".app > .hilo").getBoundingClientRect().left;
      const m = document.querySelector(".app > .cs")?.getBoundingClientRect().left ?? null;
      return { donde: !app.hasAttribute("data-oculta") ? "lista" : app.hasAttribute("data-mision") ? "mision" : "chat", h, m, l: document.querySelector(".barra-cuerpo").getBoundingClientRect().right, mano: app.hasAttribute("data-arrastre"), hoja: !!document.querySelector(".hoja-cel[data-abierta]") };
    });
  /** Espera a que quede en ese lugar y todo quieto. */
  const queda = async (donde) =>
    !!(await hasta(
      (donde) => {
        const app = document.querySelector(".app");
        const es = !app.hasAttribute("data-oculta") ? "lista" : app.hasAttribute("data-mision") ? "mision" : "chat";
        const h = document.querySelector(".app > .hilo").getBoundingClientRect().left;
        return es === donde && Math.abs(h - { lista: innerWidth, chat: 0, mision: -innerWidth }[donde]) < 0.5 && !app.hasAttribute("data-arrastre");
      },
      donde,
    ));
  const hoja = async (si) => !!(await hasta((si) => !!document.querySelector(".hoja-cel[data-abierta]") === si, si));
  const foto = async (archivo) => writeFileSync(archivo, Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  return { W, H, cdp, en, hasta, dedo, tocar, tocarSel, centro, llevar, lugar, queda, hoja, foto, atras: () => en(() => history.back()), cerrar: () => (ws.close(), app.kill()) };
}

const con = async (env, W, H, fn) => {
  const a = await abrir(env, W, H);
  try {
    await fn(a);
  } catch (e) {
    ok(false, `${env.HILOS_CAPTURA ?? "app"} ${W}×${H}: ${e.stack?.split("\n").slice(0, 3).join(" ")}`);
  } finally {
    a.cerrar();
  }
};

// --- Los lugares, la hoja y el Atrás --------------------------------------------------------------------------------------------------------
const lugares = (W, H, extra = {}) =>
  con({ HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: "tres", ...extra }, W, H, async (a) => {
    const q = `${W}${extra.HILOS_LETRA ? ` letra ${extra.HILOS_LETRA}` : ""}: `;
    const y = Math.round(H * 0.4);
    const largo0 = await a.en(() => history.length);
    await a.tocarSel(QUE_ESPERA);
    ok((await a.queda("chat")) && !!(await a.hasta(() => !!document.querySelector(".hoja-pil"))), q + "tocar el chat que espera lo abre con la pregunta en la píldora");
    await espera(500);
    ok(!(await a.lugar()).hoja, q + "y la hoja no sube sola");
    await a.tocarSel(".hoja-pil");
    ok(await a.hoja(true), q + "tocar la píldora la sube");
    if (!(await a.lugar()).hoja) return;
    await espera(500);
    await a.llevar(W * 0.3, y * 0.5, W * 0.5, 0, { soltar: false });
    let l = await a.lugar();
    ok(!l.mano && l.h === 0, q + "con la hoja abierta los costados no se arrastran");
    await a.dedo.levantar();
    await espera(100);
    if (!(await a.lugar()).hoja) await a.tocarSel(".hoja-pil");
    await a.hoja(true);
    await a.atras();
    ok((await a.hoja(false)) && (await a.queda("chat")), q + "Atrás cierra la hoja y deja el chat");
    ok((await a.en(() => document.querySelector(".lado-n")?.textContent)) === "2", q + "la flecha dice que otros 2 chats esperan");
    const filos = await a.en(() => [...document.querySelectorAll(".filo")].map((f) => ({ n: f.getAttribute("aria-label"), w: f.getBoundingClientRect().width, tapa: [...document.querySelectorAll(".conv > *")].some((c) => {
      // Lo de adentro del globo: su borde y su margen pueden quedar debajo de la pestaña, el texto no.
      const r = c.getBoundingClientRect();
      const e = getComputedStyle(c);
      const izq = r.left + parseFloat(e.paddingLeft) + parseFloat(e.borderLeftWidth);
      const der = r.right - parseFloat(e.paddingRight) - parseFloat(e.borderRightWidth);
      const t = f.querySelector("i").getBoundingClientRect();
      return r.width > 0 && izq < t.right - 0.5 && der > t.left + 0.5;
    }) })));
    ok(filos.length === 2 && filos.every((f) => f.n && f.w >= 44 && !f.tapa), q + `los dos filos con nombre, 44 px y sin tapar texto (${filos.map((f) => `${f.n}, ${f.w}`).join("; ")})`);
    ok(await a.en(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".hilo").scrollWidth <= innerWidth), q + "nada más ancho que la pantalla");
    const cab = await a.en(() => {
      const m = document.querySelector(".hilo > .migas .mm-nombre");
      const n = document.querySelector(".hilo .lado-n")?.getBoundingClientRect();
      const caja = document.querySelector(".hilo > .migas .cab-modelo");
      return { modelo: caja.textContent, cortado: m.scrollWidth > m.clientWidth + 1 || caja.scrollWidth > caja.parentElement.clientWidth + 1, arriba: n?.top ?? null };
    });
    ok(!cab.cortado && cab.arriba >= 4, q + `en la cabecera el modelo va entero y el número no toca el borde (${cab.modelo}, a ${cab.arriba} px)`);
    await a.hasta(() => !!document.querySelector(".app > .cs .ms-franja"));

    // Atrás ya la dio por cerrada, pero la hoja sigue bajando: apoyar el dedo sobre ella en el aire la agarra a ella y no al chat.
    await a.hasta((x, y) => !document.elementFromPoint(x, y)?.closest(".hoja-cel"), W * 0.8, y);
    // Derecha a mitad, devolver, y pasada la mitad.
    await a.llevar(W * 0.8, y, -W * 0.4, 0, { soltar: false });
    l = await a.lugar();
    ok(l.mano && Math.abs(l.h + W * 0.4) < 3 && Math.abs(l.m - (l.h + W)) < 1, q + `Misión sigue al dedo pegada al chat (${l.h.toFixed(0)}, ${l.m?.toFixed(0)})`);
    await espera(130);
    await a.dedo.levantar();
    ok(await a.queda("chat"), q + "soltada antes de la mitad, vuelve al chat");
    // Uno que se vea entero bajo el dedo: con la letra agrandada, los primeros quedan arriba, fuera de la pantalla.
    const texto = await a.en(() => {
      const z = document.querySelector(".conv-zona").getBoundingClientRect();
      for (const el of document.querySelectorAll(".conv > .el")) {
        const r = el.getBoundingClientRect();
        const p = { x: r.left + r.width / 2, y: (Math.max(r.top, z.top) + Math.min(r.bottom, z.bottom)) / 2 };
        if (r.height && el.contains(document.elementFromPoint(p.x, p.y))) return p;
      }
      return null;
    });
    // En 360 con la letra grande, la tira, la tarjeta y el aviso de cupo de este chat no dejan ningún mensaje entero a la vista.
    if (texto) {
      const abiertos = () => a.en(() => document.querySelectorAll(".am[data-sobre]").length);
      await a.llevar(texto.x, texto.y, -W * 0.3);
      await a.queda("chat");
      const conArrastre = await abiertos();
      await a.tocar(texto.x, texto.y);
      await espera(120);
      ok(conArrastre === 0 && (await abiertos()) === 1, q + "arrastrar desde un mensaje no muestra sus botones; tocarlo, sí");
    } else lineas.push(`--   ${q}sin mensaje a la vista: sus botones no se prueban en esta medida`);
    await a.llevar(W * 0.9, y, -W * 0.65);
    ok(await a.queda("mision"), q + "pasada la mitad, queda Misión");
    await a.atras();
    ok(await a.queda("chat"), q + "Atrás cierra Misión antes que el chat");

    // Cada lugar conserva su lugar en la conversación.
    await a.en(() => (document.querySelector(".conv-zona").scrollTop = 360));
    const scrollChat = await a.en(() => document.querySelector(".conv-zona").scrollTop);
    await a.llevar(W * 0.9, y, -W * 0.65);
    await a.queda("mision");
    await a.atras();
    await a.queda("chat");
    ok((await a.en(() => document.querySelector(".conv-zona").scrollTop)) === scrollChat, q + "el chat conserva su scroll al ir a Misión y volver");

    // El dedo que sale de Misión no pasa de largo hasta la lista.
    await a.llevar(W * 0.9, y, -W * 0.65);
    await a.queda("mision");
    await a.llevar(20, y, W - 30);
    ok(await a.queda("chat"), q + "de Misión se vuelve al chat, no a la lista");

    // Un pulgar de verdad: un deslizamiento corto con envión alcanza, y uno que arranca al costado y sigue vertical no se roba el scroll.
    await a.llevar(W * 0.65, y, -90, 0, { pasos: 12, cada: 25, pausa: 0 });
    ok(await a.queda("mision"), q + "un deslizamiento corto y lento con envión alcanza para pasar a Misión");
    await a.atras();
    await a.queda("chat");
    await a.llevar(W * 0.6, y, -30, 0, { pasos: 4, cada: 15, pausa: 0 });
    await espera(400);
    ok(await a.queda("chat"), q + "un toquecito rápido de 30 px no cambia de lugar");
    await a.llevar(W * 0.9, y, -W * 0.3, 0, { soltar: false });
    ok((await a.lugar()).mano && (await a.en(() => String(getSelection()))) === "", q + "arrastrar no selecciona texto");
    await espera(130);
    await a.dedo.levantar();
    await a.queda("chat");
    await a.en(() => (document.querySelector(".conv-zona").scrollTop = 300));
    await espera(150);
    const antesVert = await a.en(() => document.querySelector(".conv-zona").scrollTop);
    const medio = await a.en(() => { const r = document.querySelector(".conv-zona").getBoundingClientRect(); return { y: (r.top + r.bottom) / 2, recorrido: Math.max(120, Math.min(200, r.height * 0.4)), bajo: !!document.elementFromPoint(innerWidth * 0.6, (r.top + r.bottom) / 2)?.closest(".conv-zona") }; });
    ok(medio.bajo, q + "en el medio de la conversación no hay nada flotando");
    // Con la letra grande a esta conversación le quedan unos 90 px (la tira, la tarjeta y el aviso de cupo): el dedo arranca adentro y
    // recorre al menos 120, o no llega a pasar el umbral del toque. Sigue siendo de la conversación aunque salga de ella.
    const desde = medio.y + Math.min(medio.recorrido / 2, 30);
    await a.dedo.apoyar(W * 0.6, desde);
    for (let i = 1; i <= 3; i++) {
      await a.dedo.mover(W * 0.6 - (10 * i) / 3, desde);
      await espera(18);
    }
    for (let i = 1; i <= 12; i++) {
      await a.dedo.mover(W * 0.6 - 10, desde - (medio.recorrido * i) / 12);
      await espera(18);
    }
    // Quieto antes de soltar: sin inercia, que un toque durante ella sólo la frena (no hace clic).
    await espera(130);
    await a.dedo.levantar();
    await espera(200);
    const vertDespues = await a.en(() => document.querySelector(".conv-zona").scrollTop);
    const lVert = await a.lugar();
    ok((await a.queda("chat")) && vertDespues > antesVert, q + `10 px de costado y después vertical desplaza la conversación y no cambia de lugar (${antesVert}→${vertDespues}, ${lVert.donde})`);

    // Tocar los filos, y agarrar en el aire lo que se abrió tocando.
    const zona = await a.en(() => { const r = document.querySelector(".conv-zona").getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    await a.tocar(W - 6, zona);
    ok(await a.queda("mision"), q + "tocar el filo derecho abre Misión");
    await a.tocarSel(".cs .cp-cab .lado");
    ok(await a.queda("chat"), q + "la flecha de Misión vuelve al chat");
    await a.en((z, W) => { const o = document.querySelector('.filo[data-lado="mision"]'); o.click(); }, zona, W);
    await espera(70);
    await a.dedo.apoyar(W * 0.5, y);
    l = await a.lugar();
    const h1 = l.h;
    await a.dedo.mover(W * 0.5 + 40, y);
    await espera(60);
    l = await a.lugar();
    ok(l.mano && Math.abs(l.h - Math.min(0, h1 + 40)) < 3, q + `lo que se abre tocando se agarra en el aire (${h1.toFixed(0)} → ${l.h.toFixed(0)})`);
    await a.dedo.levantar();
    await espera(500);
    if ((await a.lugar()).donde === "mision") await a.atras();
    await a.queda("chat");

    // Responder desde Misión: se va ella y sube la hoja; el Atrás queda en orden.
    await a.tocar(W - 6, zona);
    await a.queda("mision");
    ok(await a.tocarSel(".ms-responder"), q + "Misión ofrece responder");
    ok((await a.queda("chat")) && (await a.hoja(true)), q + "Responder vuelve al chat con la pregunta arriba");
    await espera(500);
    await a.atras();
    ok((await a.hoja(false)) && (await a.queda("chat")), q + "Atrás baja esa hoja");
    // Que termine de bajar: apoyar el dedo sobre la hoja en el aire la agarra, y llevarla para arriba la vuelve a abrir.
    await a.hasta((x, y) => !document.elementFromPoint(x, y)?.closest(".hoja-cel"), W / 2, y + 100);

    // Vertical, cancelado por el sistema, y selección.
    await a.llevar(W / 2, y + 100, 12, -120, { soltar: false });
    ok(!(await a.lugar()).mano, q + "un movimiento vertical no mueve los costados");
    await a.dedo.levantar();
    await a.llevar(12, y, 90, 0, { soltar: false });
    await a.dedo.cancelar();
    ok(await a.queda("chat"), q + "si Android se queda con el dedo en el borde, todo vuelve a su lugar");
    await a.dedo.apoyar(W / 2, y);
    await a.en(() => getSelection().selectAllChildren(document.querySelector(".conv > *:not(.k)")));
    for (let i = 1; i < 8; i++) await a.dedo.mover(W / 2 + i * 14, y);
    ok(!(await a.lugar()).mano, q + "elegir texto manteniendo apretado no arrastra");
    await a.dedo.levantar();
    await a.en(() => getSelection().removeAllRanges());

    // Menos movimiento: sigue al dedo y al soltar cambia de golpe.
    await a.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await a.llevar(W * 0.9, y, -W * 0.65);
    ok((await a.queda("mision")) && (await a.en(() => document.querySelector(".cs").getAnimations().length === 0)), q + `con menos movimiento llega igual, sin animar (${JSON.stringify([await a.lugar(), ...await a.en(() => [document.querySelector(".cs").getAnimations().map((x) => x.transitionProperty ?? "waapi"), matchMedia("(prefers-reduced-motion: reduce)").matches, getComputedStyle(document.querySelector(".cs")).transitionDuration])])})`);
    await a.atras();
    await a.queda("chat");
    await a.cdp("Emulation.setEmulatedMedia", { features: [] });

    // El filo izquierdo, y el Atrás hasta la lista sin pasos de más.
    await a.tocar(6, zona);
    ok(await a.queda("lista"), q + "tocar el filo izquierdo abre la lista");
    await espera(300);
    await a.tocarSel(FILA);
    await a.queda("chat");
    await espera(700);
    if ((await a.lugar()).hoja) await a.atras();
    await a.hoja(false);
    await a.llevar(W * 0.9, y, -W * 0.65);
    await a.queda("mision");
    await a.atras();
    await a.queda("chat");
    await a.atras();
    ok((await a.queda("lista")) && (await a.en(() => !history.state?.trama && !history.state?.tramaCapa)), q + "Atrás: Misión, chat, lista, y no queda ningún paso de más");
    ok((await a.en(() => history.length)) - largo0 <= 3, q + "el historial no crece con cada ida y vuelta");
  });

// --- La lista con el dedo, y un worker abierto desde Misión: sin el modo captura, que apaga el toque largo ------------------------------------
const lista = () =>
  con({}, 412, 915, async (a) => {
    const q = "lista: ";
    const W = a.W;
    const H = a.H;
    // Lo frío nace plegado: se abren las carpetas.
    await a.hasta(() => !!document.querySelector(".gl-dem"));
    await desplegarCarpetas(a.en);
    ok(await a.hasta((f) => document.querySelectorAll(f).length > 3, FILA), q + "llegan los chats");
    await espera(400);
    await a.tocarSel(FILA, 700);
    ok(await a.hasta(() => !!document.querySelector(".cmenu")), q + `mantener apretado un chat abre su menú (${JSON.stringify([(await a.lugar()).donde, await a.en(() => [...document.querySelectorAll("[role=menu]")].map((x) => x.className))])})`);
    ok((await a.lugar()).donde === "lista", q + "y no abre el chat");
    await a.en(() => dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    await a.tocar(W / 2, H - 200);
    await a.hasta(() => !document.querySelector(".cmenu"));
  });

// --- Un worker en cola: la frase corta y, al tocarla, el porqué --------------------------------------------------------------------------------
const cola = () =>
  con({ HILOS_CAPTURA: "lista-celular" }, 412, 915, async (a) => {
    await a.queda("lista");
    const corta = await a.hasta(() => document.querySelector(".dw-cola")?.textContent);
    await espera(400);
    await a.tocarSel(".dw-cola");
    const porque = await a.hasta(() => document.querySelector(".dw-porque")?.textContent);
    ok(corta === "Espera memoria" && /GB de memoria/.test(porque ?? "") && (await a.lugar()).donde === "lista", `cola: «${corta}» y al tocarla, el detalle, sin abrir nada`);
  });

// --- La lista con todo quieto: cada cosa en su pieza, adentro de los márgenes -----------------------------------------------------------------
const FONDO = { id: "aurora", ver: 60, v: 3 };
/** Pone un fondo elegido como lo deja Ajustes y recarga. */
const conFondo = async (a) => {
  // El fondo es del navegador del teléfono: con la marca de Electron la página no lo pone.
  await a.cdp("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36" });
  await a.en((f) => (window.__vieja = true, localStorage.setItem("trama.fondo", f)), JSON.stringify(FONDO));
  await a.cdp("Page.reload");
  if (!(await a.hasta(() => !window.__vieja && document.documentElement.hasAttribute("data-fondo") && !!document.querySelector(".gl-cab")))) throw new Error("el fondo no se puso");
  await espera(700);
};
const medirQuieta = () => {
  const lista = document.querySelector(".riel[data-celular] .lista");
  const e = getComputedStyle(lista);
  const l = lista.getBoundingClientRect();
  const izq = l.left + parseFloat(e.paddingLeft);
  const der = l.right - parseFloat(e.paddingRight);
  const caja = (el) => el.getBoundingClientRect();
  const nombre = (el) => (el.querySelector(".gl-nom, .lp-nom")?.textContent ?? el.textContent).slice(0, 24);
  const piezas = [...lista.querySelectorAll(".gl-quietos .gl-cab, .lp-fila, .gl-otros .mini-pliegue")];
  // El contorno del elegido puede ser un dibujo aparte (`::after`) que se estira afuera de su caja: también cuenta.
  const estira = (el) => ["::before", "::after"].some((p) => { const s = getComputedStyle(el, p); return s.content !== "none" && s.position === "absolute" && (parseFloat(s.left) < 0 || parseFloat(s.right) < 0); });
  const fuera = piezas.filter((p) => caja(p).left < izq - 0.5 || caja(p).right > der + 0.5 || [p, ...p.querySelectorAll("*")].some(estira) || [...p.querySelectorAll("*")].some((x) => x.getClientRects().length && !x.closest(".sr-only") && (caja(x).left < caja(p).left - 0.5 || caja(x).right > caja(p).right + 0.5))).map(nombre);
  const anchas = [...lista.querySelectorAll(".gl-quietos .gl-cab, .lp-fila")].filter((p) => Math.abs(caja(p).left - izq) > 0.5 || Math.abs(caja(p).right - der) > 0.5).map(nombre);
  const chats = [...lista.querySelectorAll(".lp-fila")].map((f) => {
    const t = f.querySelector(".lp-nom");
    const est = f.querySelector(".lp-est, .lp-cuando");
    const tog = f.querySelector(".cal-chev, .dw-ico");
    const s = getComputedStyle(f);
    const cab = f.closest(".gl-proy").querySelector(".gl-cab");
    return { aire: caja(t).left - caja(f).left, cola: caja(f).right - caja(est).right, titulo: caja(t).left - caja(cab.querySelector(".gl-nom")).left, orilla: caja(cab.querySelector(".gl-flecha")).right - caja(est).right, visible: getComputedStyle(est).visibility === "visible", borde: parseFloat(s.borderTopWidth), color: s.borderTopColor, elegido: !!f.querySelector("[aria-current]"), workers: tog ? Math.abs(caja(tog).left - caja(t).left) : 0, cajas: [...f.querySelectorAll(".cal-workers, .cal-wbtn")].filter((x) => getComputedStyle(x).backgroundColor !== "rgba(0, 0, 0, 0)").length };
  });
  const cabs = [...lista.querySelectorAll(".gl-quietos .gl-cab")];
  const columna = (sel) => { const xs = cabs.map((c) => c.querySelector(sel)).filter((x) => x?.getClientRects().length).map((x) => caja(x).right); return Math.max(...xs) - Math.min(...xs); };
  return { cuantas: piezas.length, fuera, anchas, chats, columnas: [columna(".gl-n"), columna(".gl-flecha"), columna(".gl-mas, .gl-senal")], cabs: cabs.length, arch: caja(lista.querySelector("[data-archivados]")).height, dedo: 2.75 * parseFloat(getComputedStyle(document.documentElement).fontSize) };
};
const fria = (W, H, extra = {}, fondo = false) =>
  con({ HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: "fria", ...extra }, W, H, async (a) => {
    const q = `quieta ${W}${extra.HILOS_LETRA ? ` letra ${extra.HILOS_LETRA}` : ""}${fondo ? " con fondo" : ""}: `;
    await a.queda("lista");
    if (fondo) await conFondo(a);
    await a.hasta(() => !!document.querySelector(".gl-dem"));
    await abrirDemas(a.en);
    await a.hasta(() => document.querySelectorAll(".lp-fila").length >= 2 && !!document.querySelector("[data-archivados]") && document.querySelectorAll(".gl-cab").length >= 9);
    // Con el foco en el chat elegido (así queda al volver a la lista) su hora sigue a la vista.
    await a.en(() => document.querySelector(".lp-fila [aria-current]").focus());
    const m = await a.en(medirQuieta);
    ok(m.cuantas >= 12 && m.cabs >= 9 && !m.fuera.length, q + `ninguna de las ${m.cuantas} piezas se sale de los márgenes ni deja salir lo suyo (${m.fuera.join("; ")})`);
    ok(!m.anchas.length, q + `proyectos y chats van de orilla a orilla (${m.anchas.join("; ")})`);
    ok(m.chats.length === 2 && m.chats.every((c) => c.aire >= 12 && c.cola >= 8 && Math.abs(c.titulo) < 1 && Math.abs(c.orilla) < 1.5), q + `el título en la columna del nombre de su proyecto y el estado en la de su flecha, con aire a los dos lados (${m.chats.map((c) => `${c.aire.toFixed(1)}/${c.cola.toFixed(1)}, corridos ${c.titulo.toFixed(1)}/${c.orilla.toFixed(1)}`).join("; ")})`);
    ok(m.chats.every((c) => c.visible && c.workers < 3 && !c.cajas && c.borde > 0), q + `cada chat con su borde, su estado a la vista y sus workers alineados y sin otra caja (${JSON.stringify(m.chats)})`);
    ok(m.chats[0].elegido && !m.chats[1].elegido && m.chats[0].color !== m.chats[1].color, q + "el elegido lleva otro borde en su propia pieza");
    ok(m.columnas.every((d) => d < 1), q + `las columnas de la derecha coinciden entre proyectos (${m.columnas.map((d) => d.toFixed(1)).join(", ")})`);
    ok(m.arch >= 43.5 && m.arch <= m.dedo + 8, q + `«Archivados» mide lo que el dedo o poco más (${m.arch} de ${m.dedo})`);
    const fin = await a.en(async () => {
      const l = document.querySelector(".riel[data-celular] .lista");
      l.scrollTop = l.scrollHeight;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const u = [...l.querySelectorAll(".gl-cab")].at(-1).getBoundingClientRect();
      return document.querySelector(".riel-nav-celular").getBoundingClientRect().top - u.bottom;
    });
    ok(fin >= 24, q + `al final el último proyecto se ve entero y con aire (${fin.toFixed(0)} px hasta la barra)`);
  });

// --- El panel pegado al dedo ------------------------------------------------------------------------------------------------------------------
/** Lo que tarda el panel en alcanzar al dedo cuando empieza a seguirlo (ALCANCE_MS de deslizar.ts, con aire para un cuadro). */
const ALCANCE = 130;
const pegado = () =>
  con({ HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: "tres" }, 412, 915, async (a) => {
    const W = 412;
    const y = 420;
    await a.tocarSel(QUE_ESPERA);
    await a.queda("chat");
    await a.hasta(() => !!document.querySelector(".app > .cs .ms-franja"));
    await espera(600);
    // Lo que dice el dedo (el último pointermove) contra lo que se escribe en el chat, cada vez que se escribe.
    await a.en(() => {
      const d = (window.__dedo = { x0: 0, x: 0, abajo: false, log: [], clics: 0 });
      addEventListener("pointerdown", (e) => Object.assign(d, { x0: e.clientX, x: e.clientX, abajo: true, log: [] }), true);
      addEventListener("pointermove", (e) => (d.x = e.clientX), true);
      addEventListener("pointerup", () => (d.abajo = false), true);
      addEventListener("pointercancel", () => (d.abajo = false), true);
      const h = document.querySelector(".app > .hilo");
      new MutationObserver(() => {
        const m = /translate3d\((-?[\d.]+)px/.exec(h.style.transform);
        if (m && d.abajo) d.log.push({ t: performance.now(), dx: d.x - d.x0, p: Number(m[1]) });
      }).observe(h, { attributes: true, attributeFilter: ["style"] });
    });
    const volver = async () => {
      await espera(380);
      if ((await a.lugar()).donde !== "chat") {
        await a.atras();
        await a.queda("chat");
      }
      await espera(120);
    };
    const donde = async () => {
      await espera(450);
      return (await a.lugar()).donde;
    };
    /** Recorre `tramos` [{dx, dy?, ms}] (posición del dedo desde donde apoyó) a paso de cuadro; `quieto`: ms sin moverse antes de soltar. */
    const trazo = async (x, yy, tramos, { quieto = 0, soltar = true } = {}) => {
      await a.dedo.apoyar(x, yy);
      let de = { dx: 0, dy: 0 };
      const enviados = [];
      for (const t of tramos) {
        const a1 = { dx: t.dx, dy: t.dy ?? de.dy };
        const n = Math.max(1, Math.round(t.ms / 16));
        const t0 = performance.now();
        for (let i = 1; i <= n; i++) {
          const falta = (i * t.ms) / n - (performance.now() - t0);
          if (falta > 0) await espera(falta);
          enviados.push(a.dedo.mover(x + de.dx + ((a1.dx - de.dx) * i) / n, yy + de.dy + ((a1.dy - de.dy) * i) / n));
        }
        de = a1;
      }
      await Promise.all(enviados);
      if (quieto) await espera(quieto);
      if (soltar) await a.dedo.levantar();
    };
    /** El desvío entre el dedo y el panel: `tomado` (pasado el alcance) y `alEntrar` (el primer cuadro que se mueve). */
    const desvio = (base = 0) =>
      a.en(
        (base, ALCANCE) => {
          const l = window.__dedo.log;
          if (!l.length) return { n: 0, tomado: null, maximo: null, corrido: 0, salto: 0 };
          const t0 = l[0].t;
          const de = (e) => Math.abs(e.p - base - e.dx);
          const despues = l.filter((e) => e.t - t0 >= ALCANCE);
          let salto = 0;
          for (let i = 1; i < l.length; i++) salto = Math.max(salto, Math.abs(l[i].p - l[i - 1].p - (l[i].dx - l[i - 1].dx)));
          return { n: l.length, // Un gesto más corto que el alcance: cuenta dónde quedó.
            tomado: despues.length ? Math.max(...despues.map(de)) : de(l[l.length - 1]), maximo: Math.max(...l.map(de)), corrido: Math.max(...l.map((e) => Math.abs(e.p - base))), salto };
        },
        base,
        ALCANCE,
      );
    const num = (v) => (v === null || v === undefined ? "—" : v.toFixed(1));
    const caso = async (nombre, tramos, { quiere = "chat", x = W * 0.75, yy = y, quieto = 0, visible = null } = {}) => {
      await volver();
      await trazo(x, yy, tramos, { quieto });
      const d = await desvio();
      const fue = await donde();
      const pegadoBien = d.n > 0 && d.tomado <= 2 && (visible === null || d.corrido >= visible - 2);
      ok(pegadoBien && fue === quiere, `dedo: ${nombre}: desvío ${num(d.tomado)} px (al entrar ${num(d.maximo)}), corrido ${num(d.corrido)}, termina en ${fue}`);
    };

    for (const px of [20, 40, 80]) await caso(`arrastre lento de ${px} px`, [{ dx: -px, ms: px * 9 }], { visible: px });
    // 0,12 px/ms hasta el final, sin parar.
    await caso("lento hasta 45 % y soltar", [{ dx: -W * 0.45, ms: (W * 0.45) / 0.12 }], { visible: W * 0.45 });
    await caso("lento hasta 60 % y soltar", [{ dx: -W * 0.6, ms: (W * 0.6) / 0.12 }], { quiere: "mision", x: W * 0.85, visible: W * 0.6 });
    await caso("envión corto (60 px en 90 ms)", [{ dx: -60, ms: 90 }], { quiere: "mision" });
    await caso("ir y volver sin soltar (250 y de vuelta a 20)", [{ dx: -250, ms: 500 }, { dx: -250, ms: 80 }, { dx: -20, ms: 500 }], { visible: 250 });
    await caso("ir, pasar de largo el arranque hacia la lista y volver", [{ dx: -150, ms: 300 }, { dx: 60, ms: 420 }, { dx: 0, ms: 200 }], { x: W * 0.55, visible: 150 });
    await caso("pasada la mitad, el dedo vuelve rápido: gana la vuelta", [{ dx: -300, ms: 500 }, { dx: -240, ms: 150 }], { x: W * 0.85 });
    await caso("pasada la mitad, el dedo vuelve despacio: gana la vuelta", [{ dx: -300, ms: 500 }, { dx: -260, ms: 340 }], { x: W * 0.85 });
    await caso("arrancar en diagonal", [{ dx: -12, dy: -9, ms: 80 }, { dx: -20, dy: -13, ms: 80 }, { dx: -150, dy: -16, ms: 500 }], { quiere: "mision", visible: 150 });
    await caso("frenar 300 ms a 30 % y soltar", [{ dx: -W * 0.3, ms: 250 }], { quieto: 300 });
    await caso("frenar 300 ms a 70 % y soltar", [{ dx: -W * 0.7, ms: 350 }], { quiere: "mision", x: W * 0.9, quieto: 300 });

    // Encima de lo que se apoya: un bloque de código en su final, una imagen y un botón.
    await volver();
    const puestos = await a.en(() => {
      const caja = document.createElement("div");
      caja.id = "__puestos";
      caja.style.cssText = "position:absolute;z-index:4;left:40px;right:40px;top:30%;display:grid;gap:12px;background:var(--sup-2);padding:8px";
      caja.innerHTML = '<pre style="overflow-x:auto;white-space:pre;margin:0;height:48px">' + "const algoLargo = 1; ".repeat(12) + '</pre><img alt="" style="width:100%;height:60px" src="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2710%27 height=%2710%27%3E%3Crect width=%2710%27 height=%2710%27 fill=%27gray%27/%3E%3C/svg%3E"><button type="button" style="height:48px">Botón</button>';
      document.querySelector(".app > .hilo").append(caja);
      caja.querySelector("button").addEventListener("click", () => window.__dedo.clics++);
      const pre = caja.querySelector("pre");
      pre.scrollLeft = 1e5;
      return [...caja.children].map((c) => { const r = c.getBoundingClientRect(); return { x: r.right - 30, y: r.top + r.height / 2 }; });
    });
    const sobre = ["un bloque de código (en su final)", "una imagen", "un botón"];
    for (let i = 0; i < 3; i++) await caso(`empezar sobre ${sobre[i]}`, [{ dx: -150, ms: 400 }], { quiere: "mision", x: puestos[i].x, yy: puestos[i].y, visible: 150 });
    ok((await a.en(() => window.__dedo.clics)) === 0, "dedo: arrastrar desde el botón no lo aprieta");
    await volver();
    await trazo(puestos[2].x - 40, puestos[2].y, [{ dx: -5, ms: 50 }]);
    await espera(400);
    ok((await a.en(() => window.__dedo.clics)) === 1, "dedo: un toque con 5 px de temblor sí aprieta el botón");
    await a.en(() => document.querySelector("#__puestos").remove());

    // Mantener apretado eligió texto: el dedo está extendiendo la selección, no corre nada.
    await volver();
    await a.dedo.apoyar(W / 2, y);
    const elegido = await a.en(() => (getSelection().selectAllChildren(document.querySelector(".conv > *:not(.k)")), String(getSelection()).length));
    for (let i = 1; i < 8; i++) await a.dedo.mover(W / 2 - i * 14, y);
    await espera(60);
    const conTexto = await a.lugar();
    await a.dedo.levantar();
    await a.en(() => getSelection().removeAllRanges());
    ok(elegido > 0 && !conTexto.mano && conTexto.h === 0, `dedo: con texto recién elegido no arrastra (${elegido} letras, ${conTexto.h.toFixed(0)} px)`);

    // Agarrar el panel a mitad de su animación.
    await volver();
    await a.en(() => document.querySelector('.filo[data-lado="mision"]').click());
    await espera(70);
    await a.dedo.apoyar(W * 0.5, y);
    const h1 = (await a.lugar()).h;
    for (let i = 1; i <= 8; i++) {
      await a.dedo.mover(W * 0.5 + i * 5, y);
      await espera(16);
    }
    await espera(60);
    const d = await desvio(h1);
    ok(h1 < -5 && h1 > -W + 5 && d.n > 0 && d.maximo <= 2, `dedo: agarrar a mitad de la animación: desvío ${num(d.maximo)} px desde ${h1.toFixed(0)}`);
    await a.dedo.levantar();

    // Soltar a mitad del recorrido y volver a agarrarlo mientras termina.
    await volver();
    await trazo(W * 0.85, y, [{ dx: -260, ms: 300 }], { quieto: 200 });
    await espera(60);
    await a.dedo.apoyar(W * 0.5, y);
    const h2 = (await a.lugar()).h;
    for (let i = 1; i <= 8; i++) {
      await a.dedo.mover(W * 0.5 + i * 8, y);
      await espera(16);
    }
    await espera(60);
    const d2 = await desvio(h2);
    ok(h2 < -5 && h2 > -W + 5 && d2.n > 0 && d2.maximo <= 2, `dedo: se vuelve a agarrar mientras termina: desvío ${num(d2.maximo)} px desde ${h2.toFixed(0)}`);
    await a.dedo.levantar();

    // En el tope (la lista, hacia la derecha) cede un poco, con resistencia, y vuelve.
    await volver();
    await a.atras();
    await a.queda("lista");
    await espera(400);
    await a.dedo.apoyar(W * 0.3, y);
    for (let i = 1; i <= 12; i++) {
      await a.dedo.mover(W * 0.3 + i * 20, y);
      await espera(16);
    }
    await espera(80);
    const tope = await a.en(() => document.querySelector(".barra-cuerpo").getBoundingClientRect().left);
    await a.dedo.levantar();
    await espera(450);
    const vuelta = await a.en(() => document.querySelector(".barra-cuerpo").getBoundingClientRect().left);
    ok(tope > 8 && tope < 80 && Math.abs(vuelta) < 1 && (await a.lugar()).donde === "lista", `dedo: en el tope de la lista cede ${tope.toFixed(0)} px de 240 y vuelve (${vuelta.toFixed(0)})`);
    await a.tocarSel(FILA);
    await a.queda("chat");
    await espera(600);
    if ((await a.lugar()).hoja) await a.atras();
    await a.hoja(false);

    // El scroll vertical, sin robos: diagonales y arranques de costado.
    const recta = (dx, dy) => [{ dx, dy, ms: 300 }];
    const verticales = [
      ["derecho con deriva (−18, −200)", recta(-18, -200)],
      ["diagonal (−60, −200)", recta(-60, -200)],
      ["diagonal (−110, −190), 30° de la vertical", recta(-110, -190)],
      ["diagonal (−140, −170), 40° de la vertical", recta(-140, -170)],
      ["3 px de costado y después vertical", [{ dx: -3, dy: 0, ms: 40 }, { dx: -3, dy: -190, ms: 260 }]],
      ["10 px de costado y después vertical", [{ dx: -10.2, dy: 0, ms: 240 }, { dx: -10, dy: -190, ms: 260 }]],
      ["arco que arranca 40° y se endereza", [{ dx: -9, dy: -7, ms: 40 }, { dx: -16, dy: -40, ms: 60 }, { dx: -30, dy: -190, ms: 220 }]],
    ];
    for (const [nombre, tramos] of verticales) {
      await volver();
      await a.en(() => (document.querySelector(".conv-zona").scrollTop = 300));
      await espera(150);
      const antes = await a.en(() => document.querySelector(".conv-zona").scrollTop);
      await trazo(W * 0.6, 520, tramos, { quieto: 130 });
      await espera(300);
      const despues = await a.en(() => document.querySelector(".conv-zona").scrollTop);
      const l = await a.lugar();
      ok(despues - antes > 40 && l.donde === "chat" && !l.mano && Math.abs(l.h) < 0.5, `dedo: vertical, ${nombre}: scrollTop ${antes}→${despues}, ${l.donde}`);
    }
  });

// --- Lo que se desplaza de costado ------------------------------------------------------------------------------------------------------------
const codigo = () =>
  con({ HILOS_CAPTURA: "lider-formato" }, 412, 915, async (a) => {
    await a.queda("chat");
    const caja = await a.hasta(() => {
      const el = [...document.querySelectorAll(".conv *")].find((e) => e.scrollWidth > e.clientWidth + 60 && /auto|scroll/.test(getComputedStyle(e).overflowX) && e.getBoundingClientRect().top > 80 && e.getBoundingClientRect().bottom < 700);
      if (!el) return null;
      el.setAttribute("data-prueba-caja", "");
      const r = el.getBoundingClientRect();
      return { y: r.top + r.height / 2 };
    });
    ok(!!caja, "código: hay un bloque más ancho que la pantalla");
    const corrido = () => a.en(() => document.querySelector("[data-prueba-caja]").scrollLeft);
    await a.llevar(330, caja.y, -60, 0, { soltar: false });
    ok(!(await a.lugar()).mano && (await corrido()) > 20, `código: con lugar para correr se corre él (${await corrido()} px) y Misión no se mueve`);
    await a.dedo.levantar();
    await a.en(() => (document.querySelector("[data-prueba-caja]").scrollLeft = 1e5));
    await espera(200);
    await a.llevar(330, caja.y, -160, 0, { soltar: false });
    ok((await a.lugar()).mano, "código: ya en su final, el mismo gesto trae Misión");
    await a.dedo.cancelar();
    await a.queda("chat");
    // La caja llega a su tope a mitad del gesto: ese dedo es de ella (como en una app nativa) y el siguiente trae Misión.
    await a.en(() => { const e = document.querySelector("[data-prueba-caja]"); e.scrollLeft = Math.max(0, e.scrollWidth - e.clientWidth - 8); });
    // Soltado quieto: un toque durante la inercia de la caja sólo la frena.
    await a.llevar(330, caja.y, -220, 0, { pasos: 14, cada: 16 });
    ok((await a.queda("chat")) && (await corrido()) > 100, "código: si la caja llega a su tope a mitad del gesto, ese gesto no cambia de lugar");
    await espera(200);
    await a.llevar(330, caja.y, -160, 0, { pasos: 14, cada: 16, pausa: 0 });
    ok(await a.queda("mision"), "código: y el siguiente trae Misión");
    await a.atras();
    await a.queda("chat");
    // En su principio, ir hacia la lista no se queda trabado en la caja.
    await a.en(() => (document.querySelector("[data-prueba-caja]").scrollLeft = 0));
    await a.llevar(110, caja.y, 160, 0, { pasos: 12, cada: 16, pausa: 0 });
    ok(await a.queda("lista"), "código: desde su principio el gesto hacia la lista pasa a la lista");
    await a.tocarSel(FILA);
    await a.queda("chat");
    await espera(500);
    if ((await a.lugar()).hoja) await a.atras();
    await a.hoja(false);
    await a.queda("chat");
    const antes = await a.en(() => document.querySelector(".conv-zona").scrollTop);
    await a.llevar(8, 300, 0, 150);
    ok((await a.en(() => document.querySelector(".conv-zona").scrollTop)) < antes, "el dedo sobre el filo sigue desplazando la conversación");
  });

// Sin líder no hay Misión: sólo asoma la lista.
const sinMision = () =>
  con({ HILOS_CAPTURA: "lider-nuevo" }, 412, 915, async (a) => {
    await a.queda("chat");
    ok((await a.en(() => [...document.querySelectorAll(".filo")].map((f) => f.dataset.lado).join())) === "lista", "en un chat nuevo sólo asoma la lista");
    await a.llevar(360, 300, -250, 0, { soltar: false });
    await espera(100);
    const cede = (await a.lugar()).h;
    await a.dedo.levantar();
    ok(cede < -8 && cede > -60 && (await a.queda("chat")), `y hacia ese lado cede apenas (${cede.toFixed(0)} px de 250) y vuelve`);
  });

const quietas = () => [fria(412, 915), fria(360, 640), fria(360, 740, { HILOS_LETRA: "18", HILOS_IDIOMA: "en" }), fria(412, 915, {}, true)];
if (fotos && process.env.SOLO === "fria") {
  mkdirSync(fotos, { recursive: true });
  const una = (nombre, W, H, { fondo, fin, abrir: que, variante = "fria", ...env } = {}) =>
    con({ HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: variante, ...env }, W, H, async (a) => {
      await a.queda("lista");
      if (fondo) await conFondo(a);
      if (que) await a.tocarSel(que);
      if (fin) await a.en(() => { const l = document.querySelector(".lista"); l.scrollTop = l.scrollHeight; });
      await espera(500);
      await a.foto(path.join(fotos, `${nombre}-${W}x${H}.png`));
    });
  const tandas = [[412, 915], [360, 640]].flatMap(([W, H]) => [
    () => una("fria", W, H),
    () => una("fria-aurora", W, H, { fondo: true }),
    () => una("fria-claro", W, H, { HILOS_TEMA: "claro" }),
    () => una("fria-ingles", W, H, { HILOS_IDIOMA: "en" }),
    () => una("fria-dos-maquinas-aurora", W, H, { fondo: true, variante: "fria-dosmaq" }),
    () => una("fria-al-final", W, H, { fin: true }),
    () => una("fria-archivados-abierto", W, H, { abrir: "[data-archivados] .mini-pliegue" }),
    () => una("calientes", W, H, { variante: "" }),
    () => una("calientes-aurora", W, H, { fondo: true, variante: "" }),
  ]);
  // De a seis: más ventanas a la vez cargan la máquina y las fotos salen a medio dibujar.
  while (tandas.length) await Promise.all(tandas.splice(0, 6).map((f) => f()));
} else if (process.env.SOLO === "fria") await Promise.all(quietas());
else if (fotos) {
  mkdirSync(fotos, { recursive: true });
  const una = (tema, W, H) =>
    con({ HILOS_CAPTURA: "lista-celular", HILOS_VARIANTE: "tres", HILOS_TEMA: tema }, W, H, async (a) => {
      const f = (x) => a.foto(path.join(fotos, `${x}-${W}x${H}-${tema}.png`));
      const y = Math.round(H * 0.4);
      await f("1-lista");
      await a.tocarSel(QUE_ESPERA);
      await a.queda("chat");
      await a.hoja(true);
      await espera(900);
      await f("6-pregunta");
      await a.atras();
      await a.hoja(false);
      await a.hasta(() => !!document.querySelector(".app > .cs .ms-franja"));
      await espera(700);
      await f("2-chat");
      await a.llevar(W * 0.25, y, W * 0.5, 0, { soltar: false });
      await espera(100);
      await f("3-izquierda-a-mitad");
      await a.dedo.cancelar();
      await a.queda("chat");
      await a.llevar(W * 0.8, y, -W * 0.5, 0, { soltar: false });
      await espera(100);
      await f("4-derecha-a-mitad");
      await a.dedo.cancelar();
      await a.queda("chat");
      await a.llevar(W * 0.9, y, -W * 0.65);
      await a.queda("mision");
      await espera(400);
      await f("5-mision");
    });
  await Promise.all([una("oscuro", 412, 915), una("claro", 412, 915), una("oscuro", 360, 740), una("claro", 360, 740)]);
} else if (process.env.SOLO === "dedo") await pegado();
else {
  await Promise.all([lugares(412, 915), lugares(360, 740, { HILOS_LETRA: "18" }), codigo(), sinMision(), lista(), cola(), ...quietas()]);
  // Sola: las velocidades del dedo se miden con la máquina sin las otras ventanas.
  await pegado();
}
console.log(lineas.join("\n"));
console.log(fallas ? `\n${fallas} fallas` : "\ntodo bien");
process.exit(fallas ? 1 : 0);
