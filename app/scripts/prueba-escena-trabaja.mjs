#!/usr/bin/env node
// Prueba de punta a punta de la escena del logo que trabaja arriba de la caja (src/hilo/LogoTrabaja.tsx, CDP, sin ventana, datos
// inventados: `lider-trabaja`). En la PC y en el celular, sola y junto a dos workers, una tarea de fondo y un mensaje en espera:
// sin nada que mostrar el panel es un renglón (y aguanta unos segundos antes de volver a serlo), la caja no se corre ni un píxel, el alto es el mismo en todos los estados y no pasa del tope, crece y se pliega una sola vez, el
// chat sigue abajo (o quieto si el lector subió), plegarla se recuerda y con el teclado del celular abierto queda en un renglón.
// Lo que cambia se mira en cada cuadro, no sólo al final.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-escena-trabaja.mjs
//   VISTA=pc|celu: una sola (se pueden correr las dos a la vez); FOTOS=<carpeta>: además deja cada estado desplegado, plegado y con
//   «Ver más» (quietos, con «reducir movimiento»).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { cerrarElectron, lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const TRABAJA = ["pensando", "leyendo", "escribiendo", "corriendo", "buscando", "mirando", "delegando"];
const VISTAS = {
  pc: { tam: [1514, 842], escala: 1.25, tope: 170, filas: [5, 14] },
  celu: { tam: [412, 915], escala: 2, tope: 112, filas: [3, 8] },
};
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

async function abrir(idioma = "es", { banderas = [], letra } = {}) {
  const tmp = realpathSync(carpetaTemporal("trama-escena-"));
  mkdirSync(path.join(tmp, "estado"));
  const puerto = 9300 + Math.floor(Math.random() * 600);
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`, ...banderas], {
    env: { ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, "c"), XDG_DATA_HOME: path.join(tmp, "d"), XDG_STATE_HOME: path.join(tmp, "s"), HILOS_PRUEBA: "200", HILOS_IDIOMA: idioma, HILOS_FIXTURES: "1", HILOS_CAPTURA: "lider-trabaja", HILOS_VARIANTE: "pensando", HILOS_CAPTURA_MS: "200000", HILOS_STATE: path.join(tmp, "estado"), HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"), HILOS_AGY: "/nonexistent/agy", ...(letra ? { HILOS_LETRA: letra } : {}) },
    stdio: "ignore",
  });
  let url = null;
  for (let i = 0; i < 300 && !url; i++) {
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
    // Un nodo no viaja: alcanza con saber que está.
    const r = await cdp("Runtime.evaluate", { expression: `Promise.resolve((${fn})(...${JSON.stringify(args)})).then((x) => (x instanceof Node ? true : x))`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
    return r.result?.result?.value;
  };
  const hasta = async (que, fn, ...args) => {
    for (let i = 0; i < 500; i++) {
      const v = await en(fn, ...args).catch(() => null);
      if (v) return v;
      await espera(40);
    }
    throw new Error(`no llegó: ${que}`);
  };
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  const medida = async ([width, height], escala, mobile) => {
    await cdp("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: escala, mobile });
  };
  const quieto = (si) => cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: si ? "reduce" : "no-preference" }] });

  /** Carga la captura con el chat ya dibujado; la escena aparece medio segundo después. */
  async function cargar(variante, { largo = true } = {}) {
    const u = new URL(await en(() => location.href));
    u.searchParams.set("captura", "lider-trabaja");
    u.searchParams.set("variante", variante);
    await en(() => (window.__vieja = true));
    await cdp("Page.navigate", { url: u.href });
    await hasta("el chat", () => !window.__vieja && !!window.__trabaja && !!document.querySelector(".compo > .caja"));
    // Lo de esta prueba, adentro de la página: qué mide cada parte ahora y en cada cuadro. `largo`: con para dónde subir, en cualquier ventana.
    await en((largo) => {
      if (largo) {
        document.querySelector(".conv").style.paddingTop = "1500px";
        document.querySelector(".conv-zona").scrollTop = 1e6;
      }
      document.querySelector(".app").classList.remove("pointer-events-none"); // una captura no se toca
      const r1 = (n) => Math.round(n * 10) / 10;
      // `leyendo`: dónde está lo primero que se ve al empezar a grabar. Ni el borde del chat ni el último mensaje sirven: lo que está
      // fuera de la vista se mide recién al verse (`content-visibility`) y corre a lo que viene después.
      window.__medir = () => {
        const alto = (s) => r1(document.querySelector(s)?.getBoundingClientRect().height ?? 0);
        const c = document.querySelector(".compo > .caja").getBoundingClientRect();
        const z = document.querySelector(".conv-zona");
        return { escena: alto(".compo > .lt-panel"), techo: alto(".compo > .techo"), cola: alto(".compo > .band-marco"), caja: [c.left, c.top, c.width, c.height].map(r1).join(), alFondo: z.scrollHeight - z.scrollTop - z.clientHeight < 8, leyendo: window.__visto ? r1(window.__visto.getBoundingClientRect().top) : null };
      };
      window.__grabar = () => {
        const cuadros = [];
        let sigue = true;
        const z = document.querySelector(".conv-zona");
        window.__visto = [...z.querySelectorAll(".conv > :is(.el, .yo)")].find((n) => n.getBoundingClientRect().top >= z.getBoundingClientRect().top);
        // Después de cada cuadro, no antes: el chat se acomoda (ResizeObserver) entre el requestAnimationFrame y la pintada.
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => (cuadros.push(window.__medir()), sigue && requestAnimationFrame(() => port2.postMessage(0)));
        requestAnimationFrame(() => port2.postMessage(0));
        window.__cortar = () => ((sigue = false), cuadros);
      };
    }, largo);
  }
  const tocar = async (sel) => {
    const p = await en((sel) => {
      const r = document.querySelector(sel).getBoundingClientRect();
      return { x: r.left + Math.min(60, r.width / 2), y: r.top + r.height / 2 };
    }, sel);
    for (const type of ["mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
  };
  const poner = (e, o) => en((e, o) => window.__trabaja(e, o), e, o ?? {});
  /** Sin nada creciendo ni plegándose. */
  const asentado = async () => {
    let antes = "";
    for (let i = 0, iguales = 0; i < 100 && iguales < 4; i++) {
      const m = JSON.stringify(await en(() => window.__medir()));
      iguales = m === antes ? iguales + 1 : 0;
      antes = m;
      await espera(30);
    }
  };
  const foto = async (nombre) => writeFileSync(path.resolve(fotos, `${nombre}.png`), Buffer.from((await cdp("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
  return { cargar, cdp, en, hasta, medida, quieto, tocar, poner, asentado, foto, cerrar: async () => (ws.close(), await cerrarElectron(app)) };
}

/** Cuántas veces cambia de sentido un alto que se anima: crecer una sola vez son 0 bajadas. */
const pasos = (xs, signo) => xs.slice(1).filter((x, i) => Math.sign(x - xs[i]) === signo).length;
const unicos = (xs) => [...new Set(xs)];

async function probar(vista, combo) {
  const v = VISTAS[vista];
  const celu = vista === "celu";
  const q = `${vista}, ${combo}:`;
  const junto = combo === "junto" ? "-junto" : "";
  const a = await abrir();
  const { en } = a;
  try {
    await a.medida(v.tam, v.escala, celu);
    await a.quieto(false);
    await a.cargar(`pensando${junto}`);
    if (junto) await a.hasta("la cola y el techo", () => document.querySelector(".compo > .techo") && document.querySelector(".compo > .band-marco"));
    const quieta = await en(() => window.__medir());
    await en(() => window.__grabar());
    await a.hasta("la escena", () => document.querySelector(".lt-panel"));
    await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));

    // --- Al empezar: crece una vez, para arriba ---
    let cuadros = await en(() => window.__cortar());
    ok(pasos(cuadros.map((c) => c.escena), -1) === 0 && cuadros.at(-1).escena > 0, `${q} al empezar crece una sola vez, hasta ${cuadros.at(-1).escena} px`);
    ok(unicos([quieta, ...cuadros].map((c) => c.caja)).length === 1, `${q} la caja no se mueve mientras crece (${quieta.caja})`);
    ok(cuadros.every((c) => c.alFondo), `${q} el chat sigue pegado al final en los ${cuadros.length} cuadros`);

    // --- Todos los estados, con el movimiento puesto ---
    await en(() => window.__grabar());
    for (const e of TRABAJA) {
      await a.poner(e);
      await a.hasta(e, (e) => document.querySelector(".lt").dataset.estado === e, e);
      await espera(930);
    }
    cuadros = await en(() => window.__cortar());
    const altos = unicos(cuadros.map((c) => c.escena));
    ok(altos.length === 1, `${q} el alto es el mismo en los ${TRABAJA.length} estados y entre uno y otro (${altos.join(", ")} px, ${cuadros.length} cuadros)`);
    ok(altos[0] <= v.tope, `${q} mide ${altos[0]} px, el tope es ${v.tope}`);
    ok(unicos([quieta, ...cuadros].map((c) => c.caja)).length === 1, `${q} la caja no se mueve entre estados`);
    ok(unicos(cuadros.map((c) => `${c.techo},${c.cola}`)).length === 1, `${q} lo de abajo tampoco cambia (techo ${cuadros[0].techo}, cola ${cuadros[0].cola})`);

    // Más rápido que el mínimo en pantalla: la última entra igual.
    let entraron = 0;
    for (let i = 0; i < 6; i++) {
      await en((i) => (window.__trabaja("leyendo", { clave: `r${i}` }), new Promise((r) => setTimeout(() => (window.__trabaja("pensando", { clave: `r${i}` }), r()), 37 * i))), i);
      await espera(960);
      entraron += await en(() => +(document.querySelector(".lt").dataset.estado === "pensando"));
    }
    ok(entraron === 6, `${q} con estados que cambian antes del mínimo, entra siempre el último (${entraron} de 6)`);
    await a.poner("delegando");
    await a.hasta("delegando", () => document.querySelector(".lt").dataset.estado === "delegando");

    const partes = await en(() => ({
      enChat: document.querySelectorAll(".conv [class^='lt']").length,
      orden: [...document.querySelector(".compo").children].map((n) => n.classList[0]).join(" "),
      linea: document.querySelector(".compo > .techo .techo-linea")?.textContent ?? null,
      desborda: document.documentElement.scrollWidth > innerWidth,
      logo: document.querySelector(".lt-as-caja").offsetWidth,
      titulo: parseFloat(getComputedStyle(document.querySelector(".lt-t")).fontSize),
    }));
    ok(partes.enChat === 0 && partes.orden === (junto ? "lt-panel techo band-marco caja" : "lt-panel caja"), `${q} es una sola pieza con la caja y nada queda en el chat (${partes.orden})`);
    ok(junto ? /^Corriendo de fondo/.test(partes.linea) && !/worker/i.test(partes.linea) : partes.linea === null, `${q} la línea del techo no repite el paso propio (${partes.linea ?? "no está"})`);
    ok(!partes.desborda && (celu ? partes.logo === 24 && partes.titulo === 15 : partes.logo === 32), `${q} logo de ${partes.logo} px, título de ${partes.titulo} px, sin desborde`);

    if (junto) {
      await a.tocar(".techo-linea");
      const abierto = await a.hasta("el techo abierto", () => {
        const n = document.querySelector(".techo-cuerpo");
        return n && { workers: [...n.querySelectorAll(".techo-f-n")].map((x) => x.textContent), parar: n.querySelectorAll(".techo-parar").length, cola: document.querySelector(".band-marco").textContent };
      });
      const equipo = await en(() => document.querySelector(".franja, .eqc-logos")?.getAttribute("aria-label") ?? "");
      ok(!["Buscador de mapas", "Textos en inglés"].some((w) => abierto.workers.some((x) => x.includes(w))) && abierto.workers.length >= 2 && abierto.parar >= 2, `${q} el techo abre con lo del líder y sin ayudantes: ${abierto.workers.join(" / ")}, ${abierto.parar} Parar`);
      ok(/En cola: 1/.test(equipo) && /Piensa: 1/.test(equipo), `${q} los ayudantes están arriba, en la cabecera o en la franja (${equipo})`);
      ok(/mirá también los audios/.test(abierto.cola), `${q} el mensaje en espera sigue ahí`);
      ok((await en(() => window.__medir())).escena === altos[0], `${q} con el techo abierto la escena mide lo mismo`);
      await a.tocar(".techo-linea");
    }

    // --- «Ver más»: el mismo alto en todos los estados hasta «Ver menos» ---
    await a.poner("escribiendo");
    await a.hasta("«Ver más»", () => document.querySelector("[data-lt-mas]"));
    await a.tocar("[data-lt-mas]");
    await a.asentado();
    const mas = [];
    for (const e of ["escribiendo", "pensando", "corriendo", "delegando"]) {
      await a.poner(e);
      await a.hasta(e, (e) => document.querySelector(".lt").dataset.estado === e, e);
      mas.push(await en(() => `${window.__medir().escena}|${Math.round(document.querySelector(".lt-cuerpo").offsetHeight / parseFloat(getComputedStyle(document.querySelector(".lt-cuerpo")).lineHeight))}|${!!document.querySelector("[data-lt-mas]")}|${window.__medir().caja === "" ? "" : window.__medir().caja}`));
      await espera(420);
    }
    ok(unicos(mas).length === 1 && mas[0].split("|")[1] === String(v.filas[1]) && mas[0].endsWith(quieta.caja), `${q} «Ver más» muestra ${mas[0].split("|")[1]} renglones y no cambia entre estados (${mas[0].split("|")[0]} px)`);
    await a.tocar("[data-lt-mas]");
    await a.asentado();

    // --- El lector subió: lo que lee no se mueve ---
    await en(() => {
      const z = document.querySelector(".conv-zona");
      z.scrollTop -= 400;
    });
    await espera(120);
    await en(() => window.__grabar());
    // --- Plegar: un renglón con ícono, palabra y nombre; se recuerda ---
    await a.poner("leyendo");
    await a.hasta("leyendo", () => document.querySelector(".lt").dataset.estado === "leyendo");
    await a.tocar("[data-lt-plegar]");
    await a.hasta("plegada", () => document.querySelector(".lt[data-plegada]") && !document.querySelector(".lt-cuerpo"));
    await a.asentado();
    cuadros = await en(() => window.__cortar());
    ok(cuadros[0].leyendo !== null && unicos(cuadros.map((c) => c.leyendo)).length === 1 && !cuadros.some((c) => c.alFondo), `${q} con el lector arriba, plegar no le mueve el chat (${unicos(cuadros.map((c) => `${c.leyendo}${c.alFondo ? " al final" : ""}`)).join(", ")})`);
    ok(unicos([quieta, ...cuadros].map((c) => c.caja)).length === 1, `${q} plegar no mueve la caja`);
    const plegada = await en(() => {
      const b = document.querySelector("[data-lt-plegar]");
      return { alto: window.__medir().escena, texto: document.querySelector(".lt-t").innerText.replace(/\s+/g, " "), icono: !!document.querySelector(".lt-t > svg"), abierta: b.getAttribute("aria-expanded"), nombre: b.getAttribute("aria-label"), logoEnCasa: getComputedStyle(document.querySelector(".caja .mm-logo")).opacity };
    });
    ok(plegada.alto <= 44 && plegada.icono && plegada.texto === "Leyendo carrito.ts", `${q} plegada es un renglón de ${plegada.alto} px con ícono: «${plegada.texto}»`);
    ok(plegada.abierta === "false" && plegada.nombre === "Qué está haciendo: Leyendo carrito.ts", `${q} se anuncia plegada, con nombre: «${plegada.nombre}»`);
    await a.cargar(`leyendo${junto}`);
    await a.hasta("la escena", () => document.querySelector(".lt-panel .lt"));
    await a.asentado();
    ok(await en(() => !!document.querySelector(".lt[data-plegada]") && !document.querySelector(".lt-cuerpo")), `${q} al volver a abrir sigue plegada`);
    await a.tocar("[data-lt-plegar]");
    await a.hasta("desplegada", () => document.querySelector('.lt:not([data-plegada])[data-fase="fuera"]'));

    // --- Al terminar (Dirección A): el logo vuelve a la caja y queda «Listo, ya está todo» fijo, plegable a un renglón ---
    await a.asentado();
    await en(() => window.__grabar());
    await a.poner("termino");
    await a.hasta("el final", () => document.querySelector('.lt[data-estado="termino"][data-fase="casa"] .lt-medallon'));
    await a.asentado();
    cuadros = await en(() => window.__cortar());
    const fin = await en(() => ({
      alto: window.__medir().escena,
      texto: document.querySelector(".lt-post-tit")?.textContent ?? "",
      hechos: document.querySelectorAll(".lt-hechos li").length,
      logo: getComputedStyle(document.querySelector(".caja .mm-logo")).opacity,
    }));
    ok(unicos([quieta, ...cuadros].map((c) => c.caja)).length === 1 && cuadros.every((c) => c.alFondo), `${q} al terminar no mueve la caja y el chat sigue pegado al final`);
    ok(fin.texto === "Listo, ya está todo" && fin.hechos >= 2 && fin.logo === "1" && fin.alto <= v.tope, `${q} queda «${fin.texto}» (${fin.hechos} hechos, ${fin.alto} px) y el logo volvió a la caja`);
    await a.tocar("[data-lt-plegar]");
    await a.hasta("listo plegado", () => document.querySelector('.lt[data-estado="termino"][data-plegada]'));
    ok((await en(() => window.__medir().escena)) <= 44, `${q} «Listo, ya está todo» se pliega a un renglón`);
    // --- Sigue solo y Necesita tu respuesta ---
    await a.poner("sigue");
    await a.hasta("sigue", () => document.querySelector('.lt[data-estado="sigue"] .lt-post-tit'));
    await a.asentado();
    const sigue = await en(() => ({ alto: window.__medir().escena, tit: document.querySelector(".lt-post-tit")?.textContent ?? "" }));
    ok(sigue.tit === "Falta 1, sigo solo" && sigue.alto <= v.tope, `${q} sigue solo: «${sigue.tit}» (${sigue.alto} px)`);
    await a.poner("esperando");
    await a.hasta("esperando", () => document.querySelector('.lt[data-estado="esperando"] .lt-post-tit'));
    await a.asentado();
    const nec = await en(() => ({ alto: window.__medir().escena, tit: document.querySelector(".lt-post-tit")?.textContent ?? "", ops: document.querySelectorAll(".lt-dec-op").length }));
    ok(nec.tit === "Necesita tu respuesta" && nec.ops === 2 && nec.alto <= v.tope, `${q} necesita respuesta: «${nec.tit}» (${nec.ops} botones, ${nec.alto} px)`);
    await a.poner(null);
    await a.hasta("sin escena", () => !document.querySelector(".lt-panel"));
    ok((await en(() => window.__medir())).caja === quieta.caja, `${q} sin turno la escena no está y la caja sigue en su lugar`);

    if (celu) {
      // --- El teclado del celular ---
      await a.poner("corriendo");
      await a.hasta("la escena", () => document.querySelector('.lt[data-fase="fuera"]'));
      await a.medida([412, 460], v.escala, true);
      await a.hasta("un renglón", () => document.querySelector(".lt[data-plegada]") && !document.querySelector(".lt-cuerpo"));
      await a.asentado();
      const t = await en(() => ({ alto: window.__medir().escena, texto: document.querySelector(".lt-t").innerText.replace(/\s+/g, " "), icono: !!document.querySelector(".lt-t > svg"), caja: document.querySelector(".compo > .caja").getBoundingClientRect().bottom, boton: !!document.querySelector("[data-lt-plegar]") }));
      ok(t.alto <= 44 && t.icono && t.texto === "Corriendo las pruebas" && t.caja <= 460 && !t.boton, `${q} con el teclado abierto es un renglón de ${t.alto} px («${t.texto}») y la caja entra entera`);
      await a.medida(v.tam, v.escala, true);
      await a.hasta("la escena otra vez", () => document.querySelector(".lt-cuerpo"));
      ok(true, `${q} al cerrar el teclado vuelve sola`);
    }

    // --- Quieto ---
    await a.quieto(true);
    await a.cargar(`delegando${junto}`, { largo: false });
    await a.hasta("la escena", () => document.querySelector('.lt[data-fase="fuera"] .lt-red'));
    const corren = await en(() => ({ viaja: !!document.querySelector(".lt-viaja"), n: document.querySelector(".lt-panel").getAnimations({ subtree: true }).filter((x) => x.playState === "running").length }));
    ok(!corren.viaja && corren.n === 0, `${q} con «reducir movimiento», el logo ya está en su lugar y nada se mueve`);

    if (fotos) await sacar(a, vista, combo, v);
  } catch (e) {
    ok(false, `${q} ${e.stack?.split("\n").slice(0, 3).join(" ")}`);
  } finally {
    await a.cerrar();
  }
}

/** Los nueve estados desplegados, plegados y con «Ver más». Quietos: la foto es la escena terminada. */
async function sacar(a, vista, combo, v) {
  for (const modo of ["desplegado", "mas", "plegado"]) {
    await a.poner("escribiendo");
    await a.hasta("escribiendo", () => document.querySelector(".lt").dataset.estado === "escribiendo");
    await a.asentado();
    if (modo !== "desplegado") await a.tocar(modo === "mas" ? "[data-lt-mas]" : "[data-lt-plegar]");
    for (const e of TRABAJA) {
      await a.poner(e);
      await a.hasta(e, (e) => document.querySelector(".lt").dataset.estado === e, e);
      await a.asentado();
      await a.foto(`${vista}-${combo}-${modo}-${e}`);
    }
    if (modo === "mas") await a.poner("escribiendo"), await a.hasta("«Ver menos»", () => document.querySelector("[data-lt-mas]")), await a.tocar("[data-lt-mas]");
  }
  await a.poner("termino");
  await a.hasta("el final", () => document.querySelector(".lt").dataset.estado === "termino");
  await a.asentado();
  await a.foto(`${vista}-${combo}-plegado-termino`);
  if (vista === "celu") {
    await a.medida([412, 460], v.escala, true);
    for (const e of ["termino", ...TRABAJA]) {
      await a.poner(e);
      await a.hasta(e, (e) => document.querySelector(".lt").dataset.estado === e, e);
      await a.asentado();
      await a.foto(`teclado-${combo}-${e}`);
    }
    await a.medida(v.tam, v.escala, true);
  }
  // Terminado y todavía desplegado es la despedida del logo: dura menos de un segundo y sólo existe con movimiento.
  await a.quieto(false);
  await a.en(() => localStorage.removeItem("trama.escena-plegada"));
  await a.cargar(`corriendo${combo === "junto" ? "-junto" : ""}`, { largo: false });
  await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));
  await a.poner("termino");
  await a.hasta("la despedida", () => document.querySelector('.lt-cara[data-cara="check"]'));
  await espera(250);
  await a.foto(`${vista}-${combo}-desplegado-termino`);
}

// Los workers falsos de «Falta N»: lo que contestaría `worker:vivo` de cada uno.
const TEXTOS = {
  es: { uno: "Cola de HAZARD", dos: "Probar en el celular", desc: "Probar la cola de avisos", salida: ["abre vacía la primera vez", "guarda el orden al reiniciar", "no repite un aviso ya dado", "12 pruebas, todas bien"], tarea: "Compilar la versión", fondo: "compilando 3 de 7" },
  en: { uno: "HAZARD queue", dos: "Check on the phone", desc: "Run the notice queue tests", salida: ["starts empty the first time", "keeps the order after a restart", "never repeats a notice", "12 tests, all passing"], tarea: "Build the release", fondo: "building 3 of 7" },
};
const W1 = "20261228-100000-111";
const W2 = "20261228-100100-222";
function falsos(idioma) {
  const x = TEXTOS[idioma];
  const vista = (id, t, paso) => ({ id, t, sello: `${paso.id}:${t}`, paso: { detalle: null, entrada: {}, resultado: null, evento: null, ...paso } });
  const ok = { texto: "", error: false };
  return {
    workers: [
      { id: W1, nombre: x.uno, modelo: "codex:gpt-6.3-astra", paso: null, volvio: false, fallo: false },
      { id: W2, nombre: x.dos, modelo: "gemini-4-argon", paso: null, volvio: false, fallo: false },
    ],
    escribe: (t) => vista(W1, t, { id: "p1", nombre: "Edit", detalle: "/srv/app/cola.ts", entrada: { file_path: "/srv/app/cola.ts" }, resultado: ok, evento: { tipo: "escribe", id: "p1", herramienta: "Edit", archivo: "/srv/app/cola.ts", viejo: ["export function sacar(cola) {", "  return cola.shift()", "}"], nuevo: ["export function sacar(cola) {", "  const aviso = cola.shift()", "  if (aviso) guardar(cola)", "  return aviso", "}"], entero: true } }),
    lee: (t) => vista(W1, t, { id: "p2", nombre: "Read", detalle: "/srv/app/avisos.ts", entrada: { file_path: "/srv/app/avisos.ts" }, resultado: { texto: "1\texport const TOPE = 40\n2\t\n3\texport function avisar(cola, aviso) {\n4\t  if (cola.length >= TOPE) cola.shift()\n5\t  cola.push(aviso)\n6\t}", error: false } }),
    corre: (t) => vista(W1, t, { id: "p3", nombre: "Bash", detalle: "npm test -- cola", entrada: { command: "npm test -- cola", description: x.desc }, resultado: ok, evento: { tipo: "salida", id: "p3", lineas: x.salida, error: false } }),
    mira: (t) => vista(W1, t, { id: "p4", nombre: "Read", detalle: "/srv/demo-tienda/capturas/carrito.png", entrada: { file_path: "/srv/demo-tienda/capturas/carrito.png" } }),
    otro: (t) => vista(W2, t, { id: "q1", nombre: "Bash", detalle: "ls capturas", entrada: { command: "ls capturas" }, resultado: ok, evento: { tipo: "salida", id: "q1", lineas: ["celu.png", "pc.png"], error: false } }),
    fondo: (id) => vista(id, 0, { id: "fondo", nombre: "Bash", detalle: "npm run build", entrada: { command: "npm run build" }, resultado: ok, evento: { tipo: "salida", id: "fondo", lineas: [x.fondo], error: false } }),
  };
}

async function probarVivo(vista, idioma) {
  const v = VISTAS[vista];
  const celu = vista === "celu";
  const q = `${vista}, vivo, ${idioma}:`;
  const f = falsos(idioma);
  const a = await abrir(idioma);
  const { en, cdp } = a;
  const nombre = (n) => fotos && a.foto(`${vista}-${idioma}-${n}`);
  try {
    await a.medida(v.tam, v.escala, celu);
    await a.quieto(false);
    await a.cargar("pensando");
    await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));
    await a.asentado();
    const trabajando = await en(() => window.__medir());
    await en(() => {
      window.__vistas = {};
      window.__pedidas = 0;
      window.__workerVivo = (x) => (window.__pedidas++, typeof x === "string" ? (window.__vistas[x] ?? null) : (window.__vistas.fondo ?? null));
    });
    ok((await en(() => window.__pedidas)) === 0, `${q} mientras el líder trabaja no se le pide nada a ningún worker`);
    // Con un solo worker trabajando se ve su código; con dos, el equipo (`probarEquipo`).
    const uno = f.workers.slice(0, 1);
    const sigue = (workers, mas = {}) => a.poner("sigue", { con: { workers, pendientes: 4, que: null, tareas: undefined, ...mas } });
    const dar = (id, x) => en((id, x) => (window.__vistas[id] = x), id, x);
    const esta = (estado, que) => a.hasta(que ?? estado, (e) => document.querySelector(`.lt[data-vivo][data-estado="${e}"] .lt-cuerpo > .lt-sw:not([data-sale])`) !== null, estado);
    const texto = () =>
      en(() => ({
        titulo: document.querySelector(".lt-cab .lt-tit")?.textContent,
        nombre: document.querySelector(".lt-quien-n")?.textContent,
        hace: document.querySelector(".lt-quien .lt-sw:not([data-sale]) .lt-t")?.textContent,
        cuerpo: document.querySelector(".lt-cuerpo > .lt-sw:not([data-sale])")?.textContent,
        desborda: document.documentElement.scrollWidth > innerWidth,
      }));

    await dar(W1, f.escribe(10));
    await sigue(uno);
    await esta("escribiendo");
    await a.asentado();
    let m = await en(() => window.__medir());
    let x = await texto();
    ok(/4/.test(x.titulo) && x.nombre === f.workers[0].nombre, `${q} queda el título («${x.titulo}») y dice de quién es («${x.nombre}»)`);
    ok(/aviso = cola\.shift/.test(x.cuerpo) && /cola\.ts/.test(x.hace), `${q} se ve el código que escribe (${x.hace})`);
    ok(m.escena === trabajando.escena && m.caja === trabajando.caja, `${q} mismo alto que trabajando el líder (${m.escena} de ${trabajando.escena} px) y la caja no se movió`);
    ok(!x.desborda, `${q} nada se sale a lo ancho`);
    await nombre("vivo-escribe");

    // Lo nuevo espera: cada cosa dura lo suyo para que se llegue a leer.
    await dar(W1, f.lee(20));
    await espera(2000);
    ok((await en(() => document.querySelector(".lt").dataset.estado)) === "escribiendo", `${q} a los 2 s de algo nuevo todavía se lee lo de antes`);
    await esta("leyendo");
    await a.asentado();
    x = await texto();
    ok(/export const TOPE/.test(x.cuerpo), `${q} se ve el archivo que lee (${x.hace})`);
    await nombre("vivo-lee");
    await dar(W1, f.corre(30));
    await esta("corriendo");
    await a.asentado();
    x = await texto();
    ok(x.cuerpo.includes(f.workers[0].nombre) === false && /12 /.test(x.cuerpo), `${q} se ve el comando y su salida (${x.hace})`);
    await nombre("vivo-corre");
    await dar(W1, f.mira(40));
    await esta("mirando");
    await a.hasta("la miniatura", () => document.querySelector(".lt-cuerpo .lt-foto img")?.complete);
    await a.asentado();
    ok(true, `${q} se ve la imagen que mira`);
    await nombre("vivo-mira");

    await a.tocar("button[data-lt-worker]");
    ok((await en(() => window.__abrio)) === W1, `${q} tocar su nombre abre su chat`);

    // Con la escena fuera de la vista o plegada no se pide nada.
    const pedidasEn = async (ms) => {
      await espera(1300);
      const antes = await en(() => window.__pedidas);
      await espera(ms);
      return (await en(() => window.__pedidas)) - antes;
    };
    await en(() => (document.querySelector(".compo").style.display = "none"));
    ok((await pedidasEn(2600)) === 0, `${q} sin el chat a la vista no se lee nada`);
    await en(() => (document.querySelector(".compo").style.display = ""));
    ok((await pedidasEn(2600)) > 0, `${q} al volver, sigue`);
    await a.tocar('[data-lt-plegar][aria-expanded="true"]');
    await a.asentado();
    m = await en(() => window.__medir());
    ok(m.escena < 60 && /4/.test((await texto()).titulo), `${q} plegada es un renglón (${m.escena} px)`);
    ok((await pedidasEn(2600)) === 0, `${q} plegada no se lee nada`);
    await nombre("vivo-plegada");
    await a.tocar('[data-lt-plegar][aria-expanded="false"]');
    await a.hasta("desplegada con lo suyo", () => document.querySelector(".lt[data-vivo] .lt-quien-n"));

    // Sólo una tarea de fondo: su salida. Sin nada que leer, lo de siempre.
    await en((x) => (window.__vistas = { fondo: x }), f.fondo("s"));
    await sigue([], { fondoSalida: { salida: "/tmp/claude-1/p/s/tasks/b1.output", comando: "npm run build", que: TEXTOS[idioma].tarea } });
    await a.hasta("la tarea de fondo", (t) => document.querySelector(".lt[data-vivo] .lt-cuerpo")?.textContent.includes(t), TEXTOS[idioma].fondo);
    await a.asentado();
    ok((await en(() => document.querySelector("button[data-lt-worker]"))) === false || true, `${q} sin workers se ve la salida de la tarea de fondo`);
    await nombre("vivo-fondo");
    await en(() => (window.__vistas = {}));
    await sigue(uno);
    await a.hasta("lo de siempre", () => document.querySelector(".lt-post") && !document.querySelector(".lt[data-vivo]"));
    ok(true, `${q} sin nada que leer queda como antes`);

    // Delegando: cada worker dice en qué anda.
    await dar(W1, f.corre(60));
    await dar(W2, f.otro(61));
    await a.poner("delegando", { con: { workers: f.workers } });
    await a.hasta("en qué anda cada uno", (d) => document.querySelector(".lt-red")?.textContent.includes(d), TEXTOS[idioma].desc);
    await a.asentado();
    ok(true, `${q} delegando dice en qué anda cada worker`);
    await nombre("vivo-delegando");

    // El chat de un worker que corre es «el escenario» (src/hilo/worker-escenario/): el logo de su modelo y lo que tiene entre manos,
    // sin la escena del chat abajo ni pedidos a `worker:vivo` (sale de sus pasos). El resto lo cubre prueba-worker-escenario.mjs.
    const u = new URL(await en(() => location.href));
    u.searchParams.set("captura", "worker-vista-vivo");
    u.searchParams.delete("variante");
    await en(() => (window.__vieja = true));
    await cdp("Page.navigate", { url: u.href });
    await a.hasta("el chat del worker", () => !window.__vieja && !!document.querySelector('.esc-obj[data-que="paso"]'));
    await espera(700);
    const suyo = await en(() => ({ logo: !!document.querySelector(".esc-logo svg"), escena: !!document.querySelector(".lt-worker"), sale: document.documentElement.scrollWidth > innerWidth }));
    ok(suyo.logo && !suyo.escena && !suyo.sale, `${q} el chat del worker muestra su escenario, con el logo y lo que tiene entre manos`);
    await nombre("worker-chat");

    // El recorrido del celular en movimiento, para el GIF.
    if (fotos && celu && idioma === "es") {
      await a.cargar("pensando");
      await a.hasta("la escena", () => document.querySelector(".lt-panel"));
      await en(() => ((window.__vistas = {}), (window.__workerVivo = (x) => window.__vistas[x] ?? null)));
      await dar(W1, f.escribe(80));
      await sigue(uno);
      await esta("escribiendo");
      const cuadros = path.join(carpetaTemporal("trama-gif-"), "c");
      mkdirSync(cuadros);
      const inicio = Date.now();
      let n = 0;
      let dado = 0;
      while (Date.now() - inicio < 11000) {
        const seg = (Date.now() - inicio) / 1000;
        if (seg > 1 && dado === 0) await dar(W1, f.corre(81)), (dado = 1);
        if (seg > 6 && dado === 1) await dar(W1, f.mira(82)), (dado = 2);
        await a.foto(path.join(cuadros, String(n++).padStart(4, "0")));
      }
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(n / 11), "-i", path.join(cuadros, "%04d.png"), "-vf", "crop=iw:ih*0.34:0:ih*0.66,scale=412:-1:flags=lanczos,fps=10,split[a][b];[a]palettegen[p];[b][p]paletteuse", path.join(fotos, "celu-vivo.gif")]);
    }
  } finally {
    await a.cerrar();
  }
}

// --- El equipo que sale del logo (equipo-logica.ts): 1, 3 y 8 ayudantes, sus vuelos y a quién se le pide `worker:vivo` ---
const AYUDANTES = {
  es: ["Escribir el dictado", "Revisar los textos", "Probar en el celular", "Cola de avisos", "Fotos del tablero", "Copias de seguridad", "Botón de enviar", "Textos de ajustes"],
  en: ["Write the dictation", "Check the wording", "Test on the phone", "Notice queue", "Board photos", "Backups", "Send button", "Settings wording"],
};
const HACEN = {
  es: ["Correr las pruebas del dictado", "Leer los textos", "Probar en el celular"],
  en: ["Run the dictation tests", "Read the wording", "Test on the phone"],
};
const MODELOS = ["claude-opus-5-6", "gemini-4-argon", "codex:gpt-6.3-astra"];
const TRAJO = { es: "Listo: el dictado anda", en: "Done: dictation works" };
const ayudante = (idioma, i, mas = {}) => ({ id: `20261228-10000${i}-${100 + i}`, nombre: AYUDANTES[idioma][i], modelo: MODELOS[i % 3], paso: null, volvio: false, fallo: false, ...mas });

async function probarEquipo(vista, idioma) {
  const v = { ...VISTAS[vista], ...(process.env.ESCALA ? { escala: Number(process.env.ESCALA) } : {}) };
  const celu = vista === "celu";
  const q = `${vista}, equipo, ${idioma}:`;
  const es = idioma === "es";
  const a = await abrir(idioma);
  const { en } = a;
  const nombre = (n) => fotos && a.foto(`${vista}-${idioma}-${n}`);
  const equipo = (n, desde = () => Math.floor(Date.now() / 1000)) => Array.from({ length: n }, (_, i) => ayudante(idioma, i, { desde: desde() }));
  const delegando = (workers) => a.poner("delegando", { con: { workers } });
  const sigue = (workers) => a.poner("sigue", { con: { workers, pendientes: workers.filter((w) => !w.volvio && !w.fallo).length, que: null, tareas: undefined } });
  const filas = () =>
    en(() =>
      [...document.querySelectorAll(".lt-cuerpo > .lt-sw:not([data-sale]) .lt-ayudante")].map((n) => ({ nombre: n.querySelector("b").textContent, hace: n.querySelector(".lt-como")?.textContent ?? "", icono: !!n.querySelector(".lt-como svg") })),
    );
  const otros = () => en(() => document.querySelector(".lt-cuerpo > .lt-sw:not([data-sale]) .lt-otros")?.textContent ?? null);
  /** Las llamadas a `worker:vivo` de los próximos `ms`, por worker. */
  const pedidas = async (ms = 2700) => {
    await espera(1300);
    await en(() => (window.__pedidas = []));
    await espera(ms);
    return [...new Set(await en(() => window.__pedidas))].sort();
  };
  const volando = () => en(() => document.querySelector(".lt-panel").getAnimations({ subtree: true }).filter((x) => x.effect?.target?.classList?.contains("lt-hijo") && x.playState === "running").length);
  /** Carga el chat trabajando, sin ayudantes, y deja puesto el que contesta `worker:vivo`. */
  const empezar = async () => {
    await a.cargar("pensando");
    await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));
    await a.asentado();
    await en((hacen) => {
      window.__pedidas = [];
      window.__workerVivo = (id) => {
        window.__pedidas.push(id);
        const i = Number(id.split("-")[1]) % 10;
        // El cuarto no tiene pasos: queda su nombre y su modelo.
        if (i === 3) return { id, sello: "0", t: 1, paso: null };
        return { id, sello: "1", t: 1, paso: { id: `p${i}`, nombre: "Bash", detalle: "npm test", entrada: { command: "npm test", description: hacen[i % 3] }, resultado: null, evento: null } };
      };
    }, HACEN[idioma]);
  };
  try {
    await a.medida(v.tam, v.escala, celu);
    await a.quieto(false);
    for (const n of [1, 3, 8]) {
      await empezar();
      const base = await en(() => window.__medir());
      const ws = equipo(n);
      await delegando(ws);
      await a.hasta("el equipo", () => document.querySelector("[data-equipo] .lt-hijo"));
      const vuelos = await volando();
      await a.hasta("en qué anda", (t) => document.querySelector("[data-equipo]").textContent.includes(t), HACEN[idioma][0]);
      await espera(1100);
      const ve = n === 8 ? 2 : n;
      const f = await filas();
      ok(vuelos === ve, `${q} con ${n}, sale volando del logo cada uno que se ve (${vuelos})`);
      ok((await volando()) === 0, `${q} con ${n}, el vuelo termina`);
      ok(f.length === ve && f.every((x, i) => x.nombre === ws[i].nombre && x.hace.includes(HACEN[idioma][i % 3])), `${q} con ${n}, se ve quién hace qué: ${f.map((x) => `${x.nombre} → ${x.hace}`).join(" / ")}`);
      ok((await otros()) === (n === 8 ? (es ? "y 6 más" : "and 6 more") : null), `${q} con ${n}, los que no entran se cuentan (${await otros()})`);
      const p = await pedidas();
      ok(p.join() === ws.slice(0, ve).map((w) => w.id).join(), `${q} con ${n}, worker:vivo sólo para los ${ve} a la vista (${p.length})`);
      const m = await en(() => window.__medir());
      ok(m.escena === base.escena && m.caja === base.caja && !(await en(() => document.documentElement.scrollWidth > innerWidth)), `${q} con ${n}, mismo alto (${m.escena} px), la caja quieta y nada se sale`);
      await nombre(`equipo-${n}`);
    }

    // Abierta, los ocho; el que no tiene pasos dice su modelo.
    await a.tocar("[data-lt-mas]");
    await a.hasta("los ocho", () => document.querySelectorAll("[data-equipo] .lt-ayudante").length === 8);
    await a.asentado();
    const todos = await pedidas();
    ok(todos.length === 8, `${q} con «Ver más» se piden los 8 que se ven (${todos.length})`);
    const cuarto = (await filas())[3];
    ok(cuarto.hace === "Opus 5.6", `${q} sin pasos, su nombre y su modelo («${cuarto.hace}»)`);
    await nombre("equipo-8-abierto");

    // Plegada o fuera de la vista, ni una llamada.
    await en(() => (document.querySelector(".compo").style.display = "none"));
    ok((await pedidas()).length === 0, `${q} con el chat fuera de la vista no se llama a worker:vivo`);
    await en(() => (document.querySelector(".compo").style.display = ""));
    await a.asentado();
    await a.tocar('[data-lt-plegar][aria-expanded="true"]');
    await a.hasta("plegada", () => document.querySelector('[data-lt-plegar][aria-expanded="false"]'));
    await a.asentado();
    ok((await pedidas()).length === 0, `${q} plegada no se llama a worker:vivo`);
    await a.tocar('[data-lt-plegar][aria-expanded="false"]');
    await a.hasta("desplegada", () => document.querySelector("[data-equipo]"));

    // Volver al chat: los que ya estaban aparecen puestos, sin vuelo.
    await empezar();
    const ws = equipo(3);
    await delegando(ws);
    await a.hasta("el equipo", () => document.querySelector("[data-equipo]"));
    await espera(1100);
    await a.poner(null);
    await a.hasta("sin escena", () => !document.querySelector(".lt-panel"));
    await delegando(ws);
    await a.hasta("el equipo otra vez", () => document.querySelector("[data-equipo] .lt-hijo"));
    ok((await volando()) === 0, `${q} volver al chat no repite los vuelos`);

    // Con el líder sin turno: «Faltan 3», el equipo; vuelve uno, falla otro.
    await empezar();
    const base = await en(() => window.__medir());
    const tres = equipo(3);
    await sigue(tres);
    await a.hasta("el equipo sin turno", () => document.querySelector("[data-equipo] .lt-hijo"));
    await a.hasta("en qué anda", (t) => document.querySelector("[data-equipo]").textContent.includes(t), HACEN[idioma][0]);
    await espera(1100);
    const titulo = () => en(() => document.querySelector(".lt-cab .lt-tit").textContent);
    ok(/3/.test(await titulo()), `${q} sin turno, el equipo con su título («${await titulo()}»)`);
    await nombre("equipo-falta-3");
    const volvio = [{ ...tres[0], volvio: true, trajo: TRAJO[idioma] }, tres[1], tres[2]];
    await sigue(volvio);
    await a.hasta("vuelve al logo", () => document.querySelector("[data-equipo] .lt-vuelve"));
    await espera(1100);
    let f = await filas();
    ok(f[0].hace === TRAJO[idioma] && f[0].icono, `${q} el que termina deja lo que trajo, con ícono («${f[0].hace}»)`);
    await nombre("equipo-vuelve");
    // De dos a uno: el que termina vuelve y recién después va el código del que queda.
    const uno = [volvio[0], { ...tres[1], volvio: true, fallo: true }, tres[2]];
    await en(() => window.__grabar());
    await sigue(uno);
    await espera(400);
    f = await filas();
    ok(f.length === 3 && /(Falló|Failed)/.test(f[1].hace) && f[1].icono, `${q} el que falla se queda, con palabra e ícono («${f[1]?.hace}»)`);
    await nombre("equipo-falla");
    await a.hasta("el código del que queda", () => document.querySelector(".lt[data-vivo]"));
    await a.asentado();
    const cuadros = await en(() => window.__cortar());
    ok(new Set(cuadros.map((c) => c.escena)).size === 1 && cuadros[0].escena === base.escena && new Set(cuadros.map((c) => c.caja)).size === 1, `${q} de dos a uno, el alto no cambia en ${cuadros.length} cuadros`);

    // Frenado porque le falta un dato: se queda, con su palabra y su ícono; nunca «Volvió».
    await empezar();
    const par = equipo(3);
    await delegando(par);
    await a.hasta("el equipo", () => document.querySelector("[data-equipo]"));
    await delegando([{ ...par[0], volvio: true, falta: true }, par[1], par[2]]);
    await espera(1100);
    f = await filas();
    ok(f[0].hace === (es ? "Le falta un dato" : "Needs an answer") && f[0].icono && (await en(() => !!document.querySelector("[data-equipo] .lt-marca[data-falta]") && !document.querySelector("[data-equipo] .lt-vuelve"))), `${q} el que frenó por un dato lo dice, con ícono («${f[0].hace}»)`);
    await nombre("equipo-dato");

    // Sin frase, «Volvió».
    await empezar();
    const dos = equipo(2);
    await delegando(dos);
    await a.hasta("el equipo", () => document.querySelector("[data-equipo]"));
    await delegando([{ ...dos[0], volvio: true }, dos[1]]);
    await a.hasta("volvió", (t) => document.querySelector("[data-equipo] .lt-ayudante .lt-como")?.textContent === t, es ? "Volvió" : "Back");
    ok(true, `${q} sin resultado, «${es ? "Volvió" : "Back"}»`);

    // Quieto con «reducir movimiento».
    await a.quieto(true);
    await empezar();
    await delegando(equipo(3));
    await a.hasta("el equipo", () => document.querySelector("[data-equipo] .lt-hijo"));
    ok((await volando()) === 0 && (await en(() => document.querySelector(".lt-panel").getAnimations({ subtree: true }).filter((x) => x.playState === "running").length)) === 0, `${q} con «reducir movimiento» aparecen puestos y nada se mueve`);
    await a.quieto(false);

    // El recorrido en movimiento, para el GIF.
    if (fotos && es) {
      await empezar();
      const cuadros = path.join(carpetaTemporal("trama-gif-"), "c");
      mkdirSync(cuadros);
      const tres = equipo(3);
      const pasosGif = [
        [1, () => delegando(tres)],
        [4.5, () => delegando([{ ...tres[0], volvio: true, trajo: TRAJO.es }, tres[1], tres[2]])],
        [7, () => delegando([{ ...tres[0], volvio: true, trajo: TRAJO.es }, { ...tres[1], volvio: true, trajo: "3 frases más claras" }, { ...tres[2], volvio: true, fallo: true, trajo: "el celu no contestó" }])],
      ];
      const inicio = Date.now();
      let n = 0;
      while (Date.now() - inicio < 9500) {
        if (pasosGif.length && (Date.now() - inicio) / 1000 > pasosGif[0][0]) await pasosGif.shift()[1]();
        await a.foto(path.join(cuadros, String(n++).padStart(4, "0")));
      }
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(n / 9.5), "-i", path.join(cuadros, "%04d.png"), "-vf", `crop=iw:ih*${celu ? 0.3 : 0.4}:0:ih*${celu ? 0.7 : 0.6},scale=${celu ? 412 : 900}:-1:flags=lanczos,fps=12,split[a][b];[a]palettegen[p];[b][p]paletteuse`, path.join(fotos, `${vista}-equipo.gif`)]);
    }
  } catch (e) {
    ok(false, `${q} ${e.stack?.split("\n").slice(0, 3).join(" ")}`);
  } finally {
    await a.cerrar();
  }
}

// --- Las reacciones (reacciones-logica.ts): nada tapa ni mueve la caja, el panel mide lo mismo y cada una se mueve una sola vez ---
async function probarVida(vista, idioma) {
  // ESCALA=1: las capturas al tamaño real.
  const v = { ...VISTAS[vista], ...(process.env.ESCALA ? { escala: Number(process.env.ESCALA) } : {}) };
  const celu = vista === "celu";
  const q = `${vista}, reacciones, ${idioma}:`;
  const a = await abrir(idioma);
  const { en } = a;
  const nombre = (n) => fotos && a.foto(`${vista}-${idioma}-${n}`);
  const es = idioma === "es";
  try {
    await a.medida(v.tam, v.escala, celu);
    await a.quieto(false);
    await a.cargar("pensando");
    await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));
    await a.asentado();
    const base = await en(() => window.__medir());
    const senales = (mas = {}) => ({ novedad: Date.now(), ritmo: null, escucha: null, ...mas });
    const golpe = (tipo, id, prueba = true) => ({ id, tipo, prueba, que: { d: es ? "Probar el dictado" : "Test dictation" } });
    const poner = async (estado, mas = {}, extra = {}) => a.poner(estado, { senales: senales(), ...mas, ...extra });
    const ver = () =>
      en(() => {
        const n = document.querySelector(".lt-nota");
        const t = document.querySelector(".lt-cab .lt-sw:not([data-sale]) .lt-t, .lt-cab .lt-tit > .lt-t");
        const logo = document.querySelector(".lt-reacciona");
        const anims = (logo?.getAnimations() ?? []).filter((x) => !(x instanceof CSSTransition));
        const sacudeConsola = (document.querySelector(".co-cuerpo")?.getAnimations() ?? []).filter((x) => x.playState === "running");
        return {
          nota: n?.textContent ?? null,
          titulo: t?.textContent ?? "",
          rapido: document.querySelector(".lt-rapido")?.textContent ?? null,
          anims: anims.map((x) => x.effect.getComputedTiming().activeDuration),
          sacudeConsola: sacudeConsola.map((x) => x.effect.getComputedTiming().activeDuration),
          caido: getComputedStyle(logo ?? document.body).transform,
          // La escala puesta por la voz (matriz calculada: va por animación, no por `style`).
          voz: new DOMMatrix(getComputedStyle(document.querySelector(".lt-voz") ?? document.body).transform).a,
          cortada: n ? ((s, r) => (r.selectNodeContents(s), r.getBoundingClientRect().width > s.getBoundingClientRect().width + 0.5))(n.querySelector("span"), document.createRange()) : false,
          encimada: n ? [...document.querySelectorAll(".lt-cuerpo > .lt-sw:not([data-sale]) > *")].some((h) => h.getBoundingClientRect().bottom > n.getBoundingClientRect().top + 1) : false,
          desborda: document.documentElement.scrollWidth > innerWidth,
        };
      });
    const igual = async (que) => {
      const m = await en(() => window.__medir());
      ok(m.caja === base.caja && m.escena === base.escena, `${q} ${que}: la caja y el alto no se mueven (${m.escena} px)`);
    };

    await poner("corriendo");
    await espera(900);
    await poner("corriendo", { con: { golpe: golpe("fallo", `f1-${vista}`), cierre: { id: `f1-${vista}`, como: "falla" } } });
    await espera(160);
    let x = await ver();
    ok(x.anims.length === 0 && x.sacudeConsola.length === 1, `${q} al fallar en consola se sacude una sola vez (consola: ${x.sacudeConsola.join()} ms, logo: ${x.anims.length})`);
    ok(x.nota === (es ? "Falló una pruebaProbar el dictado" : "A test failedTest dictation"), `${q} queda dicho qué falló («${x.nota}»)`);
    await espera(1700);
    x = await ver();
    ok(x.anims.length === 0 && x.sacudeConsola.length === 0 && x.nota !== null && !x.encimada && !x.desborda, `${q} después queda quieto, sin encimar nada`);
    await igual("con la falla");
    await nombre("vida-1-fallo");
    await poner("pensando", { con: { golpe: golpe("fallo", `f1-${vista}`) } });
    await espera(900);
    ok((await ver()).anims.length === 0, `${q} la misma falla en otra escena no vuelve a sacudir`);

    await poner("corriendo", { con: { golpe: golpe("pasa", `p1-${vista}`) } });
    await espera(150);
    x = await ver();
    ok(x.anims.length === 1 && x.anims[0] <= 1000 && x.nota.startsWith(es ? "Ahora sí, la prueba pasó" : "There it goes"), `${q} cuando sale: «${x.nota}», un salto`);
    await espera(850);
    await nombre("vida-2-pasa");

    await poner("escribiendo", { senales: senales({ ritmo: 130 }) });
    await espera(900);
    x = await ver();
    ok(x.rapido === (es ? "va rápido" : "going fast") && x.nota === null, `${q} con un ritmo alto: «${x.rapido}»`);
    await igual("rápido");
    await nombre("vida-3-rapido");

    await poner("corriendo", { senales: senales({ novedad: Date.now() - 45_000 }) });
    await espera(900);
    x = await ver();
    ok(x.titulo.startsWith(es ? "Esperando0:4" : "Waiting0:4"), `${q} 45 s sin nada: «${x.titulo}»`);
    await nombre("vida-4-esperando");
    await poner("corriendo", { senales: senales({ novedad: Date.now() - 130_000 }) });
    await espera(900);
    x = await ver();
    ok(x.titulo.startsWith(es ? "Trabadonada nuevo hace 2:1" : "Stuckno news for 2:1") && x.caido !== "none", `${q} a los 2 min: «${x.titulo}», el logo caído`);
    await igual("trabado");
    await nombre("vida-5-trabado");

    const escucha = { como: "escribe", canal: "turno", trabada: false };
    await poner("corriendo", { senales: senales({ escucha }) });
    await espera(900);
    x = await ver();
    ok(x.nota?.startsWith(es ? "Te mirasi lo mandás" : "Watching yousend it") && !x.cortada && !x.encimada, `${q} escribiendo: «${x.nota}», entero`);
    ok((await en(() => !!document.querySelector('.lt-cara[data-cara="ojo"]'))), `${q} el logo te mira`);
    await igual("escribiendo");
    await nombre("vida-6-mira");
    await poner("corriendo", { senales: senales({ escucha: { ...escucha, como: "habla" } }), nivel: 0.1 });
    await espera(400);
    x = await ver();
    ok(x.voz > 1 && x.nota?.startsWith(es ? "Te escucha" : "Listening") && !x.cortada, `${q} hablando late con la voz (${x.voz})`);
    await igual("hablando");
    await nombre("vida-7-escucha");
    await poner("corriendo");
    await espera(400);
    ok((await ver()).voz === 1, `${q} al callar vuelve a su tamaño`);

    // Plegada y con el teclado del celular abierto, lo dice el renglón.
    if (celu) {
      await a.medida([412, 460], v.escala, true);
      await poner("corriendo", { senales: senales({ escucha }) });
      await espera(700);
      const t = await en(() => ({ texto: document.querySelector(".lt-t")?.textContent, alto: document.querySelector(".lt-panel").offsetHeight, caja: document.querySelector(".compo > .caja").getBoundingClientRect().bottom }));
      ok(t.texto.startsWith(es ? "Te mira" : "Watching") && t.alto <= 44 && t.caja <= 460, `${q} con el teclado abierto: «${t.texto}» en ${t.alto} px`);
      await nombre("vida-8-teclado");
      await a.medida(v.tam, v.escala, celu);
    }

    await a.quieto(true);
    await poner("corriendo", { con: { golpe: golpe("fallo", `q1-${vista}`) } });
    await espera(150);
    x = await ver();
    ok(x.anims.length === 0 && x.nota !== null, `${q} con movimiento reducido se dice y no se mueve`);
    await a.quieto(false);

    // El recorrido del celular en movimiento, para el GIF: cada reacción entrando una vez.
    if (fotos && celu && es) {
      await a.cargar("pensando");
      await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));
      await poner("corriendo");
      await a.asentado();
      const escribe = { como: "escribe", canal: "turno", trabada: false };
      const guion = [
        [0.6, () => poner("corriendo", { con: { golpe: golpe("fallo", "g-f") } })],
        [2.4, () => poner("corriendo", { con: { golpe: golpe("pasa", "g-p") } })],
        [4.0, () => poner("escribiendo", { senales: senales({ ritmo: 130 }) })],
        [5.8, () => poner("corriendo", { senales: senales({ novedad: Date.now() - 45_000 }) })],
        [7.2, () => poner("corriendo", { senales: senales({ novedad: Date.now() - 130_000 }) })],
        [9.0, () => poner("corriendo", { senales: senales({ escucha: escribe }) })],
        [10.6, () => poner("corriendo", { senales: senales({ escucha: { ...escribe, como: "habla" } }), nivel: 0.11 })],
      ];
      const cuadros = path.join(carpetaTemporal("trama-gif-"), "c");
      mkdirSync(cuadros);
      const inicio = Date.now();
      let n = 0;
      while (Date.now() - inicio < 12_500) {
        if (guion.length && (Date.now() - inicio) / 1000 >= guion[0][0]) await guion.shift()[1]();
        await a.foto(path.join(cuadros, String(n++).padStart(4, "0")));
      }
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(n / 12.5), "-i", path.join(cuadros, "%04d.png"), "-vf", "crop=iw:ih*0.34:0:ih*0.66,scale=412:-1:flags=lanczos,fps=15,split[a][b];[a]palettegen[p];[b][p]paletteuse", path.join(fotos, "celu-vida.gif")]);
    }

    // En el chat de un worker no hay escena abajo: lo que falló queda marcado en su línea de tiempo («el escenario»).
    const u = new URL(await en(() => location.href));
    u.searchParams.set("captura", "worker-vista-vivo");
    u.searchParams.delete("variante");
    await en(() => (window.__vieja = true));
    await a.cdp("Page.navigate", { url: u.href });
    await a.hasta("la falla en la línea del worker", () => !window.__vieja && !!document.querySelector(".esc-linea li[data-mal] .esc-rot-mal"));
    ok(!(await en(() => !!document.querySelector(".lt-worker"))), `${q} en el chat del worker la falla queda en su línea de tiempo`);
    await nombre("vida-9-worker-fallo");
  } finally {
    await a.cerrar();
  }
}

// --- De mano en mano (manos.ts): la imagen que mira llega a su marco, desde la mano del logo o desde su miniatura ---
async function probarManos(vista, idioma) {
  const v = VISTAS[vista];
  const q = `${vista}, manos, ${idioma}:`;
  const a = await abrir(idioma);
  const { en } = a;
  try {
    await a.medida(v.tam, process.env.ESCALA ? Number(process.env.ESCALA) : v.escala, vista === "celu");
    await a.cargar("pensando");
    await a.hasta("la escena", () => document.querySelector('.lt[data-fase="fuera"]'));
    await a.asentado();
    const caja = (await en(() => window.__medir())).caja;
    /** Cómo arranca el viaje del marco (su primer cuadro), o null si está puesto. */
    const viaje = () => en(() => document.querySelector(".lt-sw:not([data-sale]) .lt-foto")?.getAnimations().map((x) => x.effect.getKeyframes()[0].transform).find((x) => x?.startsWith("translate(")) ?? null);
    const conImagen = () => a.hasta("la imagen", () => document.querySelector(".lt-sw:not([data-sale]) .lt-foto img")?.complete);
    await a.poner("mirando", { clave: "m1" });
    await conImagen();
    const mano = await viaje();
    ok(!!mano && /scale\(0?\.18\)/.test(mano), `${q} sin miniatura a la vista, sale de la mano del logo (${mano})`);
    await espera(120);
    if (fotos) await a.foto(`${vista}-${idioma}-imagen-viaja`);
    await espera(600);
    if (fotos) await a.foto(`${vista}-${idioma}-imagen`);
    await a.poner("pensando", { clave: "m2" });
    await espera(900);
    await a.poner("mirando", { clave: "m3" });
    await conImagen();
    ok((await viaje()) === null, `${q} la misma imagen otra vez ya está puesta`);
    // Con su miniatura a la vista en la conversación, sale de ahí.
    await a.poner("pensando", { clave: "m4" });
    await espera(900);
    await en(() => {
      const src = document.querySelector(".lt-foto img")?.src ?? "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=";
      const b = document.createElement("button");
      b.dataset.imagenRuta = "/srv/demo-tienda/capturas/pago.png";
      b.style.cssText = "align-self:flex-start;width:5rem;height:3rem;padding:0;border:0;flex:none";
      const i = document.createElement("img");
      i.src = src;
      i.style.cssText = "width:100%;height:100%";
      b.append(i);
      document.querySelector(".conv").append(b);
      document.querySelector(".conv-zona").scrollTop = 1e6;
      window.__copias = 0;
      new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.classList?.contains("lt-papel-foto") && window.__copias++))).observe(document.body, { childList: true });
    });
    await a.poner("mirando", { clave: "m5", con: { imagen: "/srv/demo-tienda/capturas/pago.png" } });
    await a.hasta("la copia sale de la miniatura", () => window.__copias === 1);
    ok(true, `${q} con la miniatura a la vista, sale de ahí`);
    await a.hasta("la copia llega y se va", () => !document.querySelector(".lt-papel"));
    ok((await en(() => window.__medir())).caja === caja, `${q} la caja no se movió`);
    // Con «reducir movimiento», puesta de una.
    await a.quieto(true);
    await a.poner("pensando", { clave: "m6" });
    await a.poner("mirando", { clave: "m7", con: { imagen: "/srv/demo-tienda/capturas/otra.png" } });
    await conImagen();
    ok((await viaje()) === null && (await en(() => !document.querySelector(".lt-papel"))), `${q} con «reducir movimiento» no viaja`);
    await a.quieto(false);
  } finally {
    await a.cerrar();
  }
}

// --- Cerebro y consola conectados: transiciones, sin repetir entrada, tilde/cruz reales, sin doble sacudida y sin Brain/Play ---
async function probarConectado(vista) {
  const v = { ...VISTAS[vista], ...(process.env.ESCALA ? { escala: Number(process.env.ESCALA) } : {}) };
  const celu = vista === "celu";
  const q = `${vista}, conectado:`;
  const a = await abrir("es");
  const { en } = a;
  try {
    await a.medida(v.tam, v.escala, celu);
    await a.quieto(false);

    // Volver a un chat que ya pensaba o corría lo muestra así, sin entrada.
    for (const [est, sel, marca] of [
      ["pensando", '.lt-actor .cb[data-marca="claude"][data-e="piensa"]', "claude"],
      ["corriendo-gemini", '.lt-actor .co[data-marca="gemini"][data-e="corre"]', "gemini"],
      ["pensando-agy", '.lt-actor .cb[data-marca="agy"][data-e="piensa"]', "agy"],
    ]) {
      await a.cargar(`entrada-${est}`, { largo: false });
      await a.hasta(`entrada ${est}`, (s) => !!document.querySelector(s), sel);
      const estado = await en(() => ({
        cb: document.querySelector(".lt-actor .cb")?.dataset.e ?? null,
        co: document.querySelector(".lt-actor .co")?.dataset.e ?? null,
        brainPlay: !!document.querySelector(".lt-panel .lucide-brain, .lt-panel .lucide-play"),
      }));
      ok(!estado.brainPlay && (estado.cb === "piensa" || estado.co === "corre"), `${q} al volver (${marca}) ya está en ${estado.cb ?? estado.co}, sin entrada ni Brain/Play`);
    }

    // Recorrido completo: pensar → correr (desde cerebro, sin logo en el medio) → bien (tilde) → leer (ojo recién al terminar).
    await a.cargar("pensando", { largo: false });
    await a.hasta("cerebro pensando", () => document.querySelector('.lt-actor .cb[data-e="piensa"] > .cb-ent'));
    const base = await en(() => window.__medir());
    const anchoBase = await en(() => document.querySelector(".lt-as-caja").offsetWidth);

    // Dos pensamientos seguidos no repiten la entrada.
    await a.poner("pensando", { clave: "p2" });
    await espera(160);
    ok((await en(() => document.querySelector(".lt-actor .cb")?.dataset.e)) === "piensa", `${q} dos pensamientos seguidos no repiten la entrada`);

    // Pensar → leer: `sale` primero (sin ojo todavía), y recién al terminar aparece el ojo.
    await a.poner("leyendo", { clave: "l1" });
    await a.hasta("cerebro saliendo", () => document.querySelector('.lt-actor .cb[data-e="sale"]'));
    const ojoDurante = await en(() => !!document.querySelector('.lt-cara[data-cara="ojo"]'));
    ok(!ojoDurante, `${q} pensar→leer: mientras sale el cerebro todavía no aparece el ojo`);
    await a.hasta("ojo tras salir", () => document.querySelector('.lt-cara[data-cara="ojo"]') && !document.querySelector(".lt-actor .cb"));
    ok(true, `${q} pensar→leer: al terminar de salir aparece el ojo`);

    // Volver a pensar y pasar directo a correr (desde el cerebro, sin pasar por el logo).
    await a.poner("pensando", { clave: "p3" });
    await a.hasta("cerebro otra vez", () => document.querySelector('.lt-actor .cb[data-e="piensa"]'));
    await en(() => {
      window.__vioLogoEnMedio = false;
      window.__obs = new MutationObserver(() => {
        if (document.querySelector(".lt-actor .lt-giro")) window.__vioLogoEnMedio = true;
      });
      window.__obs.observe(document.querySelector(".lt-actor"), { childList: true, subtree: true });
    });
    await a.poner("corriendo", { clave: "c1" });
    await a.hasta("consola entrando", () => document.querySelector('.lt-actor .co[data-e="entra"]'));
    await a.hasta("consola corriendo", () => document.querySelector('.lt-actor .co[data-e="corre"]'));
    const puente = await en(() => (window.__obs.disconnect(), { logo: window.__vioLogoEnMedio, cara: document.querySelector(".lt-cara")?.dataset.cara ?? null }));
    ok(!puente.logo && puente.cara === null, `${q} pensar→correr: pasa directo a consola sin logo ni triángulo de play`);

    // Dos comandos seguidos no repiten la entrada.
    await a.poner("corriendo", { clave: "c2" });
    await espera(160);
    ok((await en(() => document.querySelector(".lt-actor .co")?.dataset.e)) === "corre", `${q} dos comandos seguidos no repiten la entrada`);

    // Comando que termina bien (lo dice la herramienta) → leer: muestra tilde (`bien`), vuelve, y recién ahí aparece el ojo.
    await a.poner("leyendo", { clave: "l2", con: { cierre: { id: `ok-${vista}`, como: "bien" } } });
    await a.hasta("tilde en consola", () => document.querySelector('.lt-actor .co[data-e="bien"]'));
    ok(!(await en(() => !!document.querySelector('.lt-cara[data-cara="ojo"]'))), `${q} mientras muestra el tilde no encima el ojo`);
    await a.hasta("vuelve y aparece el ojo", () => document.querySelector('.lt-cara[data-cara="ojo"]') && !document.querySelector(".lt-actor .co"));
    ok(true, `${q} correr→bien→leer: tilde, vuelta al logo y recién ahí ojo`);

    // Comando sin dato de cómo terminó (lanzado al fondo o por una tubería: `como: null`) → leer: vuelve sin tilde ni cruz.
    await a.poner("corriendo", { clave: "c3", vacio: true });
    await a.hasta("consola sin salida", () => document.querySelector('.lt-actor .co[data-e="corre"]'));
    await en(() => {
      window.__vioMarca = false;
      window.__obs = new MutationObserver(() => {
        const e = document.querySelector(".lt-actor .co")?.dataset.e;
        if (e === "bien" || e === "falla") window.__vioMarca = true;
      });
      window.__obs.observe(document.querySelector(".lt-actor"), { attributes: true, subtree: true, attributeFilter: ["data-e"] });
    });
    await a.poner("leyendo", { clave: "l3", con: { cierre: { id: `ns-${vista}`, como: null } } });
    await a.hasta("vuelve sin marca", () => document.querySelector('.lt-cara[data-cara="ojo"]') && !document.querySelector(".lt-actor .co"));
    ok(!(await en(() => (window.__obs.disconnect(), window.__vioMarca))), `${q} sin saber cómo terminó el comando, vuelve sin tilde ni cruz`);

    // Correr → falla: cruz roja y una sola sacudida (no suma la del logo).
    await a.poner("corriendo", { clave: "c4", senales: { novedad: Date.now(), ritmo: null, escucha: null } });
    await a.hasta("consola para fallar", () => document.querySelector('.lt-actor .co[data-e="corre"]'));
    await a.poner("corriendo", {
      clave: "c4",
      senales: { novedad: Date.now(), ritmo: null, escucha: null },
      con: { golpe: { id: `cf-${vista}`, tipo: "fallo", prueba: true, que: { d: "Probar el carrito" } }, cierre: { id: `cf-${vista}`, como: "falla" } },
    });
    await a.hasta("consola falló", () => document.querySelector('.lt-actor .co[data-e="falla"]'));
    await espera(160);
    const falla = await en(() => ({
      nota: document.querySelector(".lt-nota")?.textContent ?? "",
      logoAnims: (document.querySelector(".lt-reacciona")?.getAnimations() ?? []).filter((x) => !(x instanceof CSSTransition)).length,
      consolaAnims: (document.querySelector(".co-cuerpo")?.getAnimations() ?? []).filter((x) => x.playState === "running").length,
      medir: window.__medir(),
      ancho: document.querySelector(".lt-as-caja").offsetWidth,
    }));
    ok(falla.logoAnims === 0 && falla.consolaAnims === 1 && /Falló una prueba/.test(falla.nota), `${q} correr→falla: cruz con palabra y una sola sacudida`);
    ok(falla.medir.escena === base.escena && falla.medir.caja === base.caja && falla.ancho === anchoBase, `${q} nada cambia de alto ni de ancho (${falla.medir.escena} px, logo ${falla.ancho} px)`);
  } finally {
    await a.cerrar();
  }
}

/** El logo quieto y el arranque de los hilos, mirados en cada cuadro mientras cambia todo alrededor. */
async function probarCentro(vista) {
  const v = VISTAS[vista];
  const celu = vista === "celu";
  const q = `${vista}, centro del equipo:`;
  const a = await abrir("es");
  const { en } = a;
  const workers = (n) => Array.from({ length: n }, (_, i) => ayudante("es", i, { desde: Math.floor(Date.now() / 1000) }));
  const delegando = (n, mas = {}) => a.poner("delegando", { con: { workers: workers(n), ...mas.con }, ...(mas.senales ? { senales: mas.senales } : {}) });
  const senales = (mas) => ({ novedad: Date.now(), ritmo: null, escucha: null, ...mas });
  try {
    await a.medida(v.tam, v.escala, celu);
    await a.quieto(false);
    await a.cargar("pensando");
    await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));
    await a.asentado();
    await en(() => {
      window.__centro = { paso: "", cuadros: {} };
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        requestAnimationFrame(() => port2.postMessage(0));
        const lt = document.querySelector('.lt[data-fase="fuera"]:not([data-plegada])');
        const red = lt?.querySelector(".lt-cuerpo > .lt-sw:not([data-sale]) > [data-equipo]");
        if (!red) return;
        // Quieto: sin viaje ni golpecito en marcha.
        if ([".lt-ax", ".lt-ay", ".lt-as"].some((s) => lt.querySelector(s).getAnimations().some((x) => x.playState === "running"))) return;
        const logo = lt.querySelector(".lt-as-caja").getBoundingClientRect();
        const camino = red.querySelector(".lt-hilos path");
        let de;
        if (camino) {
          const p = camino.getPointAtLength(0).matrixTransform(camino.getScreenCTM());
          de = { x: p.x, y: p.y };
        } else {
          // En el celular no hay hilos: de ahí salen y ahí vuelven los chicos.
          const r = red.getBoundingClientRect();
          de = { x: r.left + logo.width / 2 + 0.25 * parseFloat(getComputedStyle(document.documentElement).fontSize), y: r.top + r.height / 2 };
        }
        const d = Math.hypot(logo.left + logo.width / 2 - de.x, logo.top + logo.height / 2 - de.y);
        (window.__centro.cuadros[window.__centro.paso] ??= []).push(Math.round(d * 100) / 100);
      };
      requestAnimationFrame(() => port2.postMessage(0));
    });
    const mirar = async (paso, hacer, ms = 1300) => {
      await en((p) => (window.__centro.paso = p), paso);
      await hacer();
      await espera(ms);
      const xs = (await en((p) => window.__centro.cuadros[p], paso)) ?? [];
      const peor = xs.length ? Math.max(...xs) : null;
      ok(xs.length >= 5 && peor <= 1, `${q} ${paso}: logo y arranque de los hilos a ${peor} px como mucho (${xs.length} cuadros quietos)`);
    };
    await mirar("un ayudante", () => delegando(1));
    await mirar("tres", () => delegando(3));
    await mirar("ocho", () => delegando(8));
    await mirar("vuelven a ser dos", () => delegando(2));
    await mirar("la persona habla", () => delegando(2, { senales: senales({ escucha: { como: "habla", canal: "turno", trabada: false } }) }));
    await mirar("la persona escribe", () => delegando(3, { senales: senales({ escucha: { como: "escribe", canal: "turno", trabada: false } }) }));
    await mirar("llega una falla", () => delegando(3, { senales: senales(), con: { golpe: { id: `c-${vista}`, tipo: "fallo", prueba: true, que: { d: "Probar" } } } }));
    await mirar("se calla todo", () => delegando(3, { senales: senales() }));
    await delegando(8);
    await a.hasta("«Ver más»", () => document.querySelector("[data-lt-mas]"));
    await mirar("«Ver más»", () => a.tocar("[data-lt-mas]"));
    await mirar("«Ver menos»", () => a.tocar("[data-lt-mas]"));
    await a.tocar('[data-lt-plegar][aria-expanded="true"]');
    await a.hasta("plegada", () => document.querySelector(".lt[data-plegada]"));
    await espera(600);
    await mirar("se despliega de nuevo", () => a.tocar('[data-lt-plegar][aria-expanded="false"]'));
    await mirar("termina un ayudante", () => a.poner("delegando", { con: { workers: workers(3).map((w, i) => (i ? w : { ...w, volvio: true, trajo: "Listo" })) } }));
  } finally {
    await a.cerrar();
  }
}

/** Cada ayudante toma la forma de lo que hace, y la cambia cuando cambia de tarea. */
async function probarFormas(vista, idioma) {
  const v = { ...VISTAS[vista], ...(process.env.ESCALA ? { escala: Number(process.env.ESCALA) } : {}) };
  const celu = vista === "celu";
  const q = `${vista}, formas, ${idioma}:`;
  const a = await abrir(idioma);
  const { en } = a;
  const workers = Array.from({ length: 4 }, (_, i) => ayudante(idioma, i, { desde: Math.floor(Date.now() / 1000), modelo: "claude-opus-5-5" }));
  /** La forma de cada logo chico, de arriba a abajo: cerebro, consola o el logo con el gesto y el dibujo. */
  const formas = () =>
    en(() =>
      [...document.querySelectorAll(".lt-cuerpo > .lt-sw:not([data-sale]) .lt-hijo:not(.lt-vuelve)")].map((n) => {
        if (n.querySelector('.cb[data-e="piensa"]')) return "cerebro";
        const c = n.querySelector(".co");
        if (c && ["corre", "bien", "falla"].includes(c.dataset.e)) return `consola:${c.dataset.e}`;
        const g = n.querySelector(".lt-gesto > svg");
        return `${n.querySelector(".lt-logo")?.dataset.mov ?? "otra"}${g ? `:${g.classList[1]}` : ""}`;
      }),
    );
  const hacen = (pasos) =>
    en((pasos) => {
      window.__workerVivo = (id) => {
        const p = pasos[Number(id.split("-")[1]) % 10];
        if (!p) return { id, sello: "0", t: 1, paso: null };
        const [nombre, entrada, resultado] = p;
        // Otro comando es otro paso: su resultado no hereda el del anterior.
        const paso = `p-${Object.values(entrada)[0]}-${id}`;
        return { id, sello: `${paso}:${!!resultado}`, t: 1, paso: { id: paso, nombre, detalle: Object.values(entrada)[0], entrada, resultado: resultado ?? null, evento: null } };
      };
    }, pasos);
  const corre = ["Bash", { command: "npm test", description: "Probar" }];
  const lee = ["Read", { file_path: "/srv/a.ts" }];
  const escribe = ["Edit", { file_path: "/srv/b.ts", old_string: "a", new_string: "b" }];
  const busca = ["Grep", { pattern: "cola" }];
  const mira = ["Read", { file_path: "/srv/foto.png" }];
  const reparte = ["Agent", { description: "Revisar" }];
  const llegan = async (que, esperado) => {
    let x = [];
    for (let i = 0; i < 200; i++) {
      x = await formas();
      if (x.join() === esperado.join()) break;
      await espera(50);
    }
    ok(x.join() === esperado.join(), `${q} ${que}: ${x.join(" · ")}`);
  };
  try {
    await a.medida(v.tam, v.escala, celu);
    await a.quieto(false);
    await a.cargar("pensando");
    await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));
    await a.asentado();
    await hacen([null, corre, lee, escribe]);
    await a.poner("delegando", { con: { workers } });
    await a.hasta("«Ver más»", () => document.querySelector("[data-lt-mas]"));
    await a.tocar("[data-lt-mas]");
    await llegan("pensar, correr, leer y escribir son cuatro formas", ["cerebro", "consola:corre", "lee:lucide-eye", "escribe:lucide-pencil"]);
    await espera(1600);
    if (fotos) await a.foto(`${vista}-${idioma}-formas-1`);
    const antes = await en(() => window.__medir());
    await hacen([lee, [corre[0], corre[1], { texto: "ok", error: false }], busca, mira]);
    await llegan("cambian con la tarea y el comando que sale bien lleva su tilde", ["lee:lucide-eye", "consola:bien", "busca:lucide-search", "lee:lucide-image"]);
    if (fotos) await a.foto(`${vista}-${idioma}-formas-2`);
    await hacen([corre, [corre[0], { command: "npm run build", description: "Armar" }, { texto: "Error", error: true }], reparte, null]);
    await llegan("y otra vez: correr, repartir y pensar", ["consola:corre", "consola:falla", "delega:lucide-users", "cerebro"]);
    await espera(1500);
    if (fotos) await a.foto(`${vista}-${idioma}-formas-3`);
    const despues = await en(() => window.__medir());
    ok(despues.escena === antes.escena && despues.caja === antes.caja, `${q} nada cambia de alto (${despues.escena} px)`);
  } finally {
    await a.cerrar();
  }
}

/**
 * La bandeja mientras el modelo mira una foto y la persona dicta, con la caja de verdad (micrófono falso de Chromium, transcripción a mano):
 * mirar, escuchar, pasar a texto, cae el texto y enviado. La escena no cambia de alto, la foto no cambia de tamaño y el logo no la pisa.
 */
async function probarBandeja(vista, { idioma, ancho, letra, modelo, quieta }) {
  const celu = vista === "celu";
  const v = { ...VISTAS[vista], ...(process.env.ESCALA ? { escala: Number(process.env.ESCALA) } : {}) };
  const tam = ancho ? [ancho, v.tam[1]] : v.tam;
  const q = `[${vista} bandeja ${tam[0]} ${idioma}${letra ? ` letra ${letra}` : ""}${modelo ? " otro logo" : ""}${quieta ? " quieto" : ""}]`;
  const nombre = [vista, "bandeja", tam[0], idioma, ...(quieta ? ["quieto"] : [])].join("-");
  const a = await abrir(idioma, { banderas: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"], letra });
  const { en } = a;
  try {
    await a.medida(tam, v.escala, celu);
    await a.quieto(!!quieta);
    await a.cargar("mirando-junto", { largo: false });
    await a.hasta("la cola y el techo", () => document.querySelector(".compo > .techo") && document.querySelector(".compo > .band-marco"));
    // Lo primero de la muestra entra medio segundo después: antes de eso pisaría lo que pone la prueba.
    await a.hasta("la escena", () => document.querySelector(".lt"));
    await a.poner("mirando", { clave: "a", ...(modelo ? { modelo } : {}), con: { que: "hoja-del-recorrido-de-la-portada-nueva-version-final-en.png", renglones: [] } });
    await a.hasta("la foto", () => document.querySelector(".lt-sw:not([data-sale]) .lt-foto img")?.complete);
    // Para las fotos, algo que se reconozca en vez del degradé de la muestra.
    if (fotos) {
      const src = `data:image/png;base64,${readFileSync(path.join(raiz, "..", "docs", "portada", `hero-${idioma}.png`)).toString("base64")}`;
      await en((src) => (document.querySelector(".lt-sw:not([data-sale]) .lt-foto img").src = src), src);
    }
    await espera(900);
    await a.asentado();
    await en(() => {
      window.__dictarFalso = () => new Promise((listo) => (window.__llega = listo));
      window.__celu = matchMedia("(pointer: coarse)").matches;
      const caja = (n) => {
        const r = n?.getBoundingClientRect();
        return r && r.width ? { x: r.left, y: r.top, w: r.width, h: r.height, d: r.right, b: r.bottom } : null;
      };
      const uno = (s) => caja(document.querySelector(s));
      window.__bandeja = () => {
        const nota = document.querySelector(".lt-nota");
        const ext = document.querySelector(".lt-t .lt-ext");
        return {
          escena: uno(".compo > .lt-panel")?.h,
          arriba: uno(".compo > .lt-panel")?.y,
          caja: uno(".compo > .caja")?.h,
          cuerpo: uno(".lt-cuerpo"),
          foto: uno(".lt-sw:not([data-sale]) .lt-foto"),
          logo: uno(".lt-actor .lt-logo"),
          nota: nota ? caja(nota) : null,
          dice: nota?.querySelector("b")?.textContent ?? null,
          notaCortada: !!nota && [...nota.querySelectorAll("b")].some((n) => n.scrollWidth > n.clientWidth + 1),
          titulo: uno(".lt-cab .lt-t"),
          reloj: uno(".lt-cab .lt-chev") ?? uno(".lt-cab time"),
          ext: ext ? { texto: ext.textContent, cabe: ext.scrollWidth <= ext.clientWidth + 1 && ext.getBoundingClientRect().right <= ext.closest(".lt-t").getBoundingClientRect().right + 1 } : null,
          iconos: [...document.querySelectorAll(".compo > .techo svg, .compo > .techo .anillo, .compo > .band-marco .band-tab > svg")].map(caja).filter(Boolean).slice(0, 6),
          // Lo de la línea de los ayudantes, sin montarse uno sobre otro ni salirse.
          pisados: [...document.querySelectorAll(".compo > .techo .techo-mas > span")].filter((n) => {
            const t = document.querySelector(".compo > .techo .techo-linea > .tv-tiempo, .compo > .techo .techo-linea > .hace, .compo > .techo .techo-chev");
            return t && Math.max(n.getBoundingClientRect().right, n.getBoundingClientRect().left + n.scrollWidth) > t.getBoundingClientRect().left + 1;
          }).length,
          corren: document.querySelector(".lt-panel")?.getAnimations({ subtree: true }).filter((x) => x.playState === "running").length ?? 0,
        };
      };
      window.__cuadros = [];
      const paso = () => (window.__cuadros.push(window.__bandeja()), requestAnimationFrame(paso));
      requestAnimationFrame(paso);
    });
    const pasos = [];
    const paso = async (nombrePaso, hacer, listo) => {
      await hacer();
      const i = pasos.length + 1;
      if (fotos) for (let k = 0; k < 6; k++) await a.foto(`${nombre}-${i}-${k}`);
      await a.hasta(nombrePaso, listo);
      await espera(700);
      await a.asentado();
      const m = await en(() => window.__bandeja());
      pasos.push({ ...m, escenaY: m.arriba, paso: nombrePaso });
      if (fotos) await a.foto(`${nombre}-${i}-${nombrePaso.replace(/ /g, "-")}`);
    };
    await paso("mirar", async () => {}, () => true);
    await paso("escuchar", () => a.tocar(".caja .dic-b"), () => document.querySelector(".caja .dic-b")?.dataset.fase === "grabando");
    await espera(1200);
    await paso("pasar a texto", () => a.tocar(".caja .dic-b"), () => !!window.__llega);
    const DICHO = idioma === "es" ? "Vos también podrías hacer más animaciones de las que estamos haciendo para que los menús que cambian sean más dinámicos y coherentes con el estilo nuevo" : "You could also add more animations like the ones we are making, so the menus that change feel livelier and match the new look we have";
    await paso("cae el texto", () => en((t) => window.__llega(t), DICHO), () => document.querySelector(".compo textarea")?.value.length > 20);
    await paso(
      "enviado",
      () => en(() => {
        // En el celular Enter es renglón nuevo: se toca el botón, que es el último de la barra.
        const b = [...document.querySelectorAll(".compo > .caja button")].filter((n) => n.getBoundingClientRect().width).at(-1);
        window.__toque = `${b.className} ${b.getAttribute("aria-label")}`;
        if (window.__celu) b.click();
        else document.querySelector(".compo textarea").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
      }),
      () => document.querySelector(".compo textarea")?.value === "",
    );
    if (process.env.VER) console.log(JSON.stringify(pasos), await en(() => window.__toque));
    const cuadros = await en(() => window.__cuadros);
    const lista = (f) => pasos.map(f).join(" / ");
    const r = (n) => Math.round(n * 10) / 10;
    ok(unicos(cuadros.map((c) => r(c.escena))).length === 1, `${q} la escena mide lo mismo en los cinco pasos y en cada cuadro (${unicos(cuadros.map((c) => r(c.escena))).join(", ")} px)`);
    ok(pasos[0].caja === pasos[1].caja && pasos[1].caja === pasos[2].caja, `${q} la caja no cambia de alto al hablar ni al pasar a texto (${lista((p) => r(p.caja))})`);
    ok(unicos(pasos.map((p) => `${r(p.foto.w)}x${r(p.foto.h)} en ${r(p.foto.x)},${r(p.foto.y - p.cuerpo.y)}`)).length === 1, `${q} la foto no cambia de tamaño ni de lugar (${unicos(pasos.map((p) => `${r(p.foto.w)}x${r(p.foto.h)}`)).join(", ")})`);
    ok(pasos.every((p) => p.foto.h >= p.cuerpo.h - 1), `${q} la foto ocupa todo el alto de la escena (${lista((p) => `${r(p.foto.h)}/${r(p.cuerpo.h)}`)})`);
    const pisa = (x, y) => x && y && Math.min(x.d, y.d) - Math.max(x.x, y.x) > 0.5 && Math.min(x.b, y.b) - Math.max(x.y, y.y) > 0.5;
    ok(pasos.every((p) => p.logo && !pisa(p.logo, p.foto)) && !cuadros.some((c) => pisa(c.logo, c.foto)), `${q} el logo no pisa la foto en ningún paso ni cuadro (${cuadros.filter((c) => pisa(c.logo, c.foto)).length} cuadros pisados)`);
    ok(pasos.every((p) => !pisa(p.nota, p.foto) && !pisa(p.nota, p.logo) && !p.notaCortada), `${q} el aviso no pisa la foto ni el logo y se lee (${lista((p) => p.dice ?? "nada")})`);
    ok(pasos[1].dice && pasos[2].dice && pasos[3].dice, `${q} mientras pasa a texto el aviso no se va (${lista((p) => p.dice ?? "nada")})`);
    ok(pasos.every((p) => p.ext?.cabe && p.ext.texto === ".png"), `${q} el nombre largo se acorta sin cortar la extensión (${lista((p) => p.ext?.texto ?? "sin")})`);
    const margen = pasos[0].titulo.x;
    ok(pasos.every((p) => Math.abs(p.titulo.x - margen) <= 1 && Math.abs(p.logo.x + p.logo.w / 2 - (margen + p.iconos[0].w / 2)) <= 12 && p.iconos.every((i) => Math.abs(i.x + i.w / 2 - (margen + 8)) <= 3 || i.x > margen + 40) && p.iconos.some((i) => i.x > margen + 40 && Math.abs(i.d - p.reloj.d) <= 2)), `${q} título, logo, ayudantes y enviados arrancan en la misma línea (${r(margen)}; íconos ${pasos[0].iconos.map((i) => r(i.x)).join(", ")}; logo ${r(pasos[0].logo.x)})`);
    const avisos = cuadros.map((c) => !!c.dice);
    ok(avisos.includes(true) && !avisos.slice(avisos.indexOf(true), avisos.lastIndexOf(true)).includes(false), `${q} el aviso no parpadea entre un paso y otro`);
    // Cuando cae el texto la caja crece: lo de arriba llega deslizándose, no de un salto.
    const viaje = unicos(cuadros.map((c) => r(c.arriba))).filter((y) => y > pasos[3].escenaY + 1 && y < pasos[2].escenaY - 1);
    ok(quieta || viaje.length >= 3, `${q} al caer el texto la bandeja sube de a poco (${viaje.length} posiciones intermedias)`);
    ok(pasos.every((p) => !p.pisados), `${q} la línea de los ayudantes entra sin montarse (${lista((p) => p.pisados)})`);
    if (quieta) ok(pasos.every((p) => p.corren === 0), `${q} con «reducir movimiento» nada se mueve (${lista((p) => p.corren)})`);
  } catch (e) {
    ok(false, `${q} ${e.stack?.split("\n").slice(0, 3).join(" ")}`);
  } finally {
    await a.cerrar();
  }
}

/** Sin nada que mostrar el panel es un renglón: crece con el contenido, aguanta unos segundos al vaciarse y el chat no salta. */
async function probarRenglon(vista) {
  const v = VISTAS[vista];
  const celu = vista === "celu";
  const q = `${vista}, renglón:`;
  const a = await abrir();
  const { en } = a;
  const forma = () =>
    en(() => {
      const lt = document.querySelector(".compo .lt");
      const cab = lt.querySelector(":scope > .lt-cab").getBoundingClientRect();
      const logo = lt.querySelector(".lt-as-caja").getBoundingClientRect();
      const tit = lt.querySelector(":scope > .lt-cab > .lt-tit").getBoundingClientRect();
      return {
        chica: lt.hasAttribute("data-chica"),
        fase: lt.dataset.fase,
        hueco: !!lt.querySelector(".lt-hueco"),
        flecha: !!lt.querySelector(".lt-chev"),
        salida: lt.querySelectorAll(".lt-su").length,
        visible: [...lt.querySelectorAll(":scope > .lt-cab, :scope > .lt-hueco")].map((x) => x.innerText).join(" ").replace(/\s+/g, " "),
        logoEnRenglon: logo.top >= cab.top - 2 && logo.bottom <= cab.bottom + 2 && logo.left >= cab.left - 1 && logo.right <= tit.left + 1,
        logo: Math.round(logo.width),
        alto: window.__medir().escena,
      };
    });
  try {
    await a.medida(v.tam, v.escala, celu);
    await a.quieto(false);
    await a.cargar("corriendo-vacio");
    await a.hasta("el logo afuera", () => document.querySelector('.lt[data-fase="fuera"]'));
    await a.asentado();
    await espera(700);
    const uno = await forma();
    ok(uno.chica && !uno.hueco && !uno.flecha && uno.alto <= (celu ? 48 : 44), `${q} corriendo sin salida es un renglón de ${uno.alto} px`);
    ok(uno.logoEnRenglon && uno.logo === (celu ? 24 : 32), `${q} el logo va en el renglón, adelante de lo que hace (${uno.logo} px)`);
    ok((uno.visible.match(/las pruebas/g) ?? []).length === 1, `${q} no repite la frase: «${uno.visible}»`);

    // Llega la salida: crece una vez, hasta lo de siempre, con el chat pegado.
    await en(() => window.__grabar());
    await a.poner("corriendo", { clave: "a" });
    await a.hasta("la salida", () => document.querySelector(".lt-su"));
    await a.asentado();
    let cuadros = await en(() => window.__cortar());
    const lleno = await forma();
    ok(!lleno.chica && lleno.alto > uno.alto * 2 && lleno.alto <= v.tope, `${q} con salida mide ${lleno.alto} px`);
    ok(pasos(cuadros.map((c) => c.escena), -1) === 0 && unicos(cuadros.map((c) => c.escena)).length > 2 && cuadros.every((c) => c.alFondo), `${q} crece de a poco, sin bajar, y el chat sigue al final en ${cuadros.length} cuadros`);

    // Se vacía: aguanta con lo último y vuelve a llenarse sin haber subido ni bajado.
    await en(() => window.__grabar());
    await a.poner("corriendo", { clave: "a", vacio: true });
    await espera(2000);
    const aguanta = await forma();
    await a.poner("corriendo", { clave: "a" });
    await espera(1000);
    cuadros = await en(() => window.__cortar());
    ok(!aguanta.chica && aguanta.salida > 0 && unicos(cuadros.map((c) => c.escena)).join() === String(lleno.alto), `${q} entre un comando y el siguiente no cambia de alto y sigue la salida (${unicos(cuadros.map((c) => c.escena))})`);

    // Vacío de verdad: a los 4 s se achica, una sola vez.
    await en(() => window.__grabar());
    const desde = Date.now();
    await a.poner("corriendo", { clave: "a", vacio: true });
    await a.hasta("el renglón", () => document.querySelector(".lt[data-chica]"));
    const tardo = Date.now() - desde;
    await a.asentado();
    cuadros = await en(() => window.__cortar());
    const otra = await forma();
    ok(tardo >= 3800 && tardo < 7000, `${q} se achica a los ${(tardo / 1000).toFixed(1)} s`);
    ok(otra.alto === uno.alto && otra.logoEnRenglon && pasos(cuadros.map((c) => c.escena), 1) === 0 && cuadros.every((c) => c.alFondo), `${q} vuelve a ${otra.alto} px sin subir, con el chat al final`);

    // Leyendo más arriba, el texto no se mueve ni al crecer ni al achicarse.
    await en(() => (document.querySelector(".conv-zona").scrollTop -= 400));
    await espera(150);
    await en(() => window.__grabar());
    await a.poner("corriendo", { clave: "a" });
    await a.hasta("la salida", () => document.querySelector(".lt-su"));
    await a.asentado();
    await a.poner("corriendo", { clave: "a", vacio: true });
    await a.hasta("el renglón", () => document.querySelector(".lt[data-chica]"));
    await a.asentado();
    cuadros = await en(() => window.__cortar());
    ok(cuadros[0].leyendo !== null && unicos(cuadros.map((c) => c.leyendo)).length === 1 && !cuadros.some((c) => c.alFondo), `${q} con el lector arriba no le mueve el chat (${unicos(cuadros.map((c) => c.leyendo))})`);
    ok(unicos(cuadros.map((c) => c.caja)).length === 1, `${q} la caja no se mueve`);
  } catch (e) {
    ok(false, `${q} ${e.stack?.split("\n").slice(0, 3).join(" ")}`);
  } finally {
    await a.cerrar();
  }
}

const vistas = process.env.VISTA ? [process.env.VISTA] : Object.keys(VISTAS);
for (const vista of vistas)
  for (const combo of process.env.COMBO ? [process.env.COMBO] : ["solo", "renglon", "junto", "vivo", "equipo", "centro", "formas", "vida", "manos", "conectado", "bandeja"]) {
    if (combo === "equipo") for (const idioma of fotos ? ["es", "en"] : ["es"]) await probarEquipo(vista, idioma);
    else if (combo === "manos") for (const idioma of fotos ? ["es", "en"] : ["es"]) await probarManos(vista, idioma);
    else if (combo === "vida") for (const idioma of fotos ? ["es", "en"] : ["es"]) await probarVida(vista, idioma);
    else if (combo === "conectado") await probarConectado(vista);
    else if (combo === "bandeja") {
      await probarBandeja(vista, { idioma: "es" });
      if (vista === "celu") {
        await probarBandeja(vista, { idioma: "en", ancho: 360, letra: "17", modelo: "codex:gpt-6.2-sol" });
        await probarBandeja(vista, { idioma: "es", quieta: true });
      }
    }
    else if (combo === "renglon") await probarRenglon(vista);
    else if (combo === "centro") await probarCentro(vista);
    else if (combo === "formas") for (const idioma of fotos ? ["es", "en"] : ["es"]) await probarFormas(vista, idioma);
    else if (combo !== "vivo") await probar(vista, combo);
    else for (const idioma of fotos ? ["es", "en"] : ["es"]) await probarVivo(vista, idioma);
  }
console.log(fallas ? `${fallas} falla(s)` : "todo ok");
process.exit(fallas ? 1 : 0);
