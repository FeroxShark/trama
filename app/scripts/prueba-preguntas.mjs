#!/usr/bin/env node
// Una pregunta en el celular, de punta a punta y en un celular de mentira (412×915): nunca sube sola (al entrar, escribiendo, dictando ni
// sin hacer nada) y se contesta escribiendo en el chat o desde la hoja. La app va offscreen, con un micrófono y un `handy` de mentira y el `claude`
// falso, que recibe la nota y contesta por el MCP de Trama de verdad (TRAMA_FALSO_MCP). Nada toca `pa`, el tablero ni Claude de verdad.
//   npm run build && node scripts/prueba-preguntas.mjs
//   FOTOS=<carpeta>   además deja las capturas de antes y después
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { lanzarElectron } from "./electron-aislado.mjs";
import { abrirDemas } from "./desplegar-carpetas.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
// Corrido desde un worker de pa o un líder, el entorno trae sus marcas (PA_WORKER, HILOS_MOTOR…) y el MCP de la app de
// prueba se creería worker, también por el de su proceso padre: se relanza limpio. El motor y el estado son de mentira.
// `TRAMA_TURNO` se queda: el turno ya lo tiene este proceso, y sin la marca el relanzado lo esperaba para siempre.
const marcas = Object.keys(process.env).filter((k) => (/^(PA|HILOS|TRAMA|CLAUDE)_/.test(k) && k !== "TRAMA_TURNO") || k === "CLAUDECODE");
if (marcas.length) {
  const limpio = Object.fromEntries(Object.entries(process.env).filter(([k]) => !marcas.includes(k)));
  process.exit(spawnSync(process.execPath, process.argv.slice(1), { env: limpio, stdio: "inherit", windowsHide: true }).status ?? 1);
}

const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const ALTO = 915;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

/** Abre la app con `env` (y, si se da, ese `maquinas.json` en su estado propio) y devuelve cómo manejarla. */
async function abrir(env, maquinas = null) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "hilos-celular-"));
  mkdirSync(path.join(tmp, "hilos"));
  // La guía de pantalla taparía lo que se mide: apagada.
  writeFileSync(path.join(tmp, "hilos", "preferencias.json"), JSON.stringify({ guias: { off: true, vistas: {} } }));
  if (maquinas) {
    writeFileSync(path.join(tmp, "hilos", "maquinas.json"), JSON.stringify(maquinas));
  }
  const puerto = 9300 + Math.floor(Math.random() * 600);
  for (const d of ["atlas", "brote"]) mkdirSync(path.join(tmp, "proy", d), { recursive: true });
  mkdirSync(path.join(tmp, "pa"));
  mkdirSync(path.join(tmp, "sesiones"));
  writeFileSync(
    path.join(tmp, "registry.json"),
    JSON.stringify({
      projects: [
        { name: "Atlas Web", path: path.join(tmp, "proy", "atlas"), desc: "La web", tests: "npm test" },
        { name: "brote", path: path.join(tmp, "proy", "brote"), desc: "El jardín" },
      ],
    }),
  );
  writeFileSync(path.join(tmp, "settings.json"), JSON.stringify({ autoCompactWindow: 200_000 }));
  writeFileSync(path.join(tmp, "plan"), "max\n");
  writeFileSync(path.join(tmp, "CLAUDE.md"), "");
  // Igual que en prueba-acciones: la guardia aísla la prueba de la sesión gráfica.
  const entorno = {
    ...process.env,
    HILOS_PRUEBA: "400", // segundos hasta que la app se cierra sola: la barra en cuatro anchos tarda más de 90
    HILOS_IDIOMA: "es",
    HILOS_PA: path.join(raiz, "scripts/pa-falso.sh"),
    PA_FALSO_LOG: path.join(tmp, "pa-falso.log"),
    PA_STATE: path.join(tmp, "pa"),
    HILOS_STATE: path.join(tmp, "hilos"),
    HILOS_PRUEBA_PERFIL: path.join(tmp, "perfil"),
    PROYECTOS_REGISTRY: path.join(tmp, "registry.json"),
    HILOS_SESIONES: path.join(tmp, "sesiones"),
    HILOS_CLAUDE: path.join(raiz, "scripts/claude-falso.mjs"),
    HILOS_CLAUDE_SETTINGS: path.join(tmp, "settings.json"),
    HILOS_CLAUDE_MD: path.join(tmp, "CLAUDE.md"),
    HILOS_PA_PLAN: path.join(tmp, "plan"),
    HILOS_NPM: path.join(raiz, "scripts/npm-falso.sh"),
    HILOS_AGY: "/nonexistent/agy", // sin agy instalado: el aviso de agy no sale ni toca la red
    HILOS_TABLERO: "/bin/false",
    HILOS_TAILSCALE: "/bin/false",
    HILOS_HISTORIAL: "0",
    HILOS_HANDY: path.join(raiz, "scripts/handy-falso.sh"),
    HILOS_LOCAL: path.join(tmp, "run"),
    HILOS_BUILD: tmp,
    CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
    AVISO_CONTEXTO: "",
    ...env,
  };
  // El motor aparte, con su socket: es por donde el MCP de Trama le habla.
  const motor = lanzarElectron([path.join(raiz, "dist-electron", "motor.js")], { env: { ...entorno, ELECTRON_RUN_AS_NODE: "1" }, stdio: "ignore" });
  for (let i = 0; i < 150 && !existsSync(path.join(tmp, "run", "motor.sock")); i++) await espera(100);
  const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
    env: entorno,
    stdio: "ignore",
  });

  let url = null;
  for (let i = 0; i < 150 && !url; i++) {
    try {
      const ts = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
      // Con la página ya pedida: recargar una ventana que todavía no cargó nada le corta la carga y queda en blanco.
      url = ts.find((t) => t.type === "page" && /^(file|https?):/.test(t.url))?.webSocketDebuggerUrl ?? null;
    } catch {}
    if (!url) await espera(100);
  }
  if (!url) {
    app.kill();
    motor.kill();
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
  // Con fixtures la guía se recuerda en el navegador: se apaga ahí y se recarga.
  await cdp("Page.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem("trama.guias", JSON.stringify({ off: true, vistas: {} }))` });
  // El micrófono es un tono: nunca el de la máquina.
  await cdp("Page.addScriptToEvaluateOnNewDocument", {
    source: `navigator.mediaDevices.getUserMedia = async () => { const c = new AudioContext(); const o = c.createOscillator(); const d = c.createMediaStreamDestination(); o.connect(d); o.start(); return d.stream; };`,
  });
  await cdp("Page.reload");
  await hasta(() => !!document.querySelector(".app"), "la app montada");
  await espera(500);
  /** La pantalla del teléfono: ancho, alto y el dedo en vez del mouse. */
  async function pantalla(ancho, alto = ALTO) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: 2, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await espera(150);
  }
  /** Dónde tocar: el centro del primer `sel` visible que contenga `texto` (si se da). */
  const centro = (sel, texto = null) =>
    en(
      (sel, texto) => {
        const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length && (texto === null || e.textContent.includes(texto)));
        if (!el || el.disabled) return null;
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      },
      sel,
      texto,
    );
  /** Un toque con el dedo; con `ms`, mantenido. */
  async function tocar(sel, texto = null, ms = 0) {
    // Recién recargada, la página todavía se acomoda: se toca cuando el lugar ya no cambia.
    let p = await centro(sel, texto);
    for (let i = 0, iguales = 0; p && i < 40 && iguales < 3; i++) {
      await espera(50);
      const q = await centro(sel, texto);
      iguales = q && q.x === p.x && q.y === p.y ? iguales + 1 : 0;
      p = q;
    }
    if (!p) return false;
    await tocarEn(p.x, p.y, ms);
    return true;
  }
  /** Un toque en un punto de la pantalla. */
  async function tocarEn(x, y, ms = 0) {
    await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    if (ms) await espera(ms);
    await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await espera(60);
  }
  /** El dedo suelto: apoyar, mover, levantar y cancelar (lo que pasa con un segundo dedo o si el navegador se lo lleva). */
  const dedo = {
    apoyar: (x, y) => cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }),
    mover: (x, y) => cdp("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y }] }),
    levantar: () => cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }),
    cancelar: () => cdp("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] }),
  };
  /** Un arrastre: apoya en (x, y) y recorre (dx, dy) en `pasos` movimientos, uno cada `cada` ms. Con `soltar: false` deja el dedo puesto. */
  async function arrastrar({ x, y, dx, dy = 0, pasos = 10, cada = 16, soltar = true }) {
    await dedo.apoyar(x, y);
    for (let i = 1; i <= pasos; i++) {
      await dedo.mover(x + (dx * i) / pasos, y + (dy * i) / pasos);
      await espera(cada);
    }
    if (soltar) await dedo.levantar();
  }
  async function foto(nombre) {
    if (!fotos) return;
    // Que termine lo que se está moviendo (la lista se desliza 220 ms).
    await espera(350);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(fotos, `${nombre}.png`), Buffer.from(r.result.data, "base64"));
  }
  const cerrar = () => {
    ws.close();
    app.kill();
    motor.kill();
  };
  return { cdp, en, hasta, pantalla, tocar, tocarEn, dedo, arrastrar, foto, cerrar, tmp };
}

const a = await abrir({ HILOS_FIXTURES: "0", TRAMA_FALSO_TRANSCRIPT: "1", TRAMA_FALSO_MCP: path.join(raiz, "dist-electron", "cli", "mcp-trama.js") });
// En el celular no hay chip sobre la caja: las preguntas salen en una hoja (`PedidosCelular`, src/hilo/HojaCelular.tsx) y,
// achicada, queda la píldora («Te esperan 3», y abajo la pregunta que toca). Con la hoja arriba la caja no se puede tocar.
const tarjetas = () => a.en(() => [...document.querySelectorAll(".hoja-pil-t > *")].map((e) => e.textContent).join(" · "));
const hojaArriba = () => !!document.querySelector(".hoja-cel[data-abierta]");
/** La flecha de la cabecera: baja la hoja y deja la caja libre. */
async function achicar() {
  ok(await a.tocar(".hoja-cab > .hoja-ib"), "achica la hoja");
  ok(await a.hasta(() => !document.querySelector(".hoja-cel[data-abierta]") && !document.querySelector(".caja-zona").closest("[inert]"), "la caja libre"), "y la caja se puede usar");
}
const globos = (t) => a.en((t) => [...document.querySelectorAll(".conv .yo")].filter((e) => e.textContent.includes(t)).length, t);
async function escribir(t) {
  await a.tocar(".caja textarea");
  await a.cdp("Input.insertText", { text: t });
  ok(await a.tocar(".caja .prim"), `manda: ${t}`);
}
const libre = () => a.hasta(() => ![...document.querySelectorAll(".caja .caja-parar")].some((e) => e.getClientRects().length), "fin del turno");
try {
  await a.pantalla(412);
  ok(await a.hasta(() => !!document.querySelector(".nueva"), "la lista"), "abre la lista");
  await a.tocar(".nueva");
  await a.hasta(() => !!document.querySelector(".caja textarea"), "la caja");
  await escribir("tres preguntas");
  ok(await a.hasta(() => /^Te esperan 3/.test(document.querySelector(".hoja-pil-t b")?.textContent ?? ""), "las tres"), `el líder pregunta tres cosas (${await tarjetas()})`);
  // Sin hacer nada: sólo la píldora, con la señal y el anuncio; el foco no se mueve.
  await a.hasta(() => !!document.querySelector(".hoja-senal"), "la señal");
  ok(!(await a.en(hojaArriba)), "quieto: la hoja no sube sola");
  ok(await a.en(() => !!document.querySelector(".hoja-senal") && /Te espera: ¿Qué base usamos\?/.test(document.querySelector('.hoja-voz[role="status"]')?.textContent ?? "")), "la píldora avisa que llegó, a la vista y para el lector");
  ok(await a.en(() => !document.activeElement?.closest(".hoja-cel, .hoja-pil")), "sin llevarse el foco");
  ok((await tarjetas()).includes("¿Qué base usamos?"), "y dice qué se pregunta");
  await espera(1800); // la señal termina de apagarse
  await a.foto("pildora");
  ok(await a.tocar(".hoja-pil"), "tocar la píldora");
  ok(await a.hasta(hojaArriba, "la hoja"), "la sube");
  await a.foto("hoja-sin-fotos");
  await achicar();

  const t0 = Date.now();
  await escribir("che, el logo quedó corrido");
  ok(await a.hasta(() => document.querySelector(".conv")?.textContent.includes("seguí con: che, el logo quedó corrido"), "que siga"), "un mensaje de otra cosa le llega sin contestar la pregunta");
  ok(Date.now() - t0 < 6000, `y enseguida (${Date.now() - t0} ms)`);
  await libre();
  ok(/^Te esperan 3 ·/.test(await tarjetas()), `las tres siguen abiertas (${await tarjetas()})`);
  ok(!(await a.en(hojaArriba)), "la hoja no se vuelve a subir sola");
  ok(!(await a.en(() => !!document.querySelector("[data-pregunta-resp], [data-pregunta-descartada]"))), "y ninguna figura contestada ni descartada");
  ok(!(await a.en(() => /Nota interna/.test(document.body.textContent))), "la nota no se ve");
  await a.foto("2-otra-cosa-siguen-abiertas");

  await escribir("postgres, y publicar ya");
  ok(await a.hasta(() => document.querySelectorAll("[data-pregunta-resp]").length === 2, "dos contestadas"), "un mensaje que contesta dos las cierra");
  ok(await a.en(() => [...document.querySelectorAll("[data-pregunta-resp]")].every((e) => e.textContent.includes("Contestaste: postgres, y publicar ya"))), "con lo que dijo la persona");
  ok((await a.en(() => [...document.querySelectorAll(".pq-hilo-op[data-elegida]")].map((e) => e.textContent).join(" "))).includes("Postgres"), "y la opción elegida");
  await libre();
  ok(await a.hasta(() => /^Te espera ·/.test([...document.querySelectorAll(".hoja-pil-t > *")].map((e) => e.textContent).join(" · ")), "una sola"), `queda una (${await tarjetas()})`);
  await a.en(() => document.querySelector("[data-pregunta-resp]")?.scrollIntoView({ block: "center" }));
  await a.foto("3-despues-contestadas-por-el-chat");

  await a.cdp("Page.reload");
  await a.hasta(() => !!document.querySelector(".app"), "la app de nuevo");
  await espera(800);
  if (!(await a.en(() => !!document.querySelector(".conv .yo")))) {
    // El chat quieto vive plegado en su carpeta, adentro de «Demás proyectos»: los dos avisan que te espera y, abiertos, lo muestran.
    ok(await a.hasta(() => !!document.querySelector('.gl-dem[aria-expanded="true"], .gl-dem [data-senal="espera"], .calientes [data-senal="espera"]'), "la señal afuera"), "«Demás proyectos» cerrado avisa que te espera");
    await abrirDemas(a.en);
    ok(await a.hasta(() => [...document.querySelectorAll(".gl-cab")].some((e) => e.querySelector('[data-senal="espera"]')), "la señal"), "la carpeta plegada avisa que te espera");
    await a.en(() => [...document.querySelectorAll(".gl-cab")].find((e) => e.querySelector('[data-senal="espera"]'))?.click());
    await a.hasta(() => [...document.querySelectorAll("[data-lider]")].some((e) => e.textContent.includes("tres preguntas")), "el chat");
    await a.tocar("[data-lider]", "tres preguntas");
  }
  ok(await a.hasta(() => document.querySelectorAll("[data-pregunta-resp]").length === 2 && document.querySelector(".hoja-pil-t b")?.textContent === "Te espera", "lo mismo al recargar"), "recargar conserva las dos cosas");

  // Al entrar a un chat con una pregunta ya abierta.
  await espera(900);
  ok(!(await a.en(hojaArriba)), "al entrar: la hoja no sube sola");
  ok(await a.tocar(".hoja-pil"), "se abre tocándola");
  ok(await a.hasta(hojaArriba, "la hoja"), "con la que queda");
  ok(await a.tocar(".hoja-c .tp-op", "Inglés"), "tocar la que queda");
  ok(await a.hasta(() => document.querySelectorAll("[data-pregunta-resp]").length === 3 && !document.querySelector(".hoja-pil") && !document.querySelector(".hoja-cel[data-abierta]"), "ninguna abierta"), "todavía sirve: no queda ninguna abierta");
  ok(await a.hasta(() => document.querySelector(".conv")?.textContent.includes("eco: Respuesta a tu pregunta"), "que le llegue"), "y al líder le llega como respuesta");
  ok((await globos("Nota interna")) === 0, "la nota sigue sin verse");
  await a.foto("4-despues-todas-contestadas");
  await libre();

  // Escribiendo: llega con el teclado en la caja y algo a medio escribir.
  await escribir("tres preguntas en un rato");
  await a.tocar(".caja textarea");
  await a.cdp("Input.insertText", { text: "esto va a medias" });
  ok(await a.hasta(() => !!document.querySelector(".hoja-pil"), "la píldora"), "escribiendo: llega la pregunta");
  await espera(700);
  ok(!(await a.en(hojaArriba)), "escribiendo: la hoja no sube sola");
  ok(await a.en(() => document.activeElement?.matches(".caja textarea") && document.activeElement.value === "esto va a medias"), "el foco y lo escrito siguen ahí");
  // Se sueltan para la prueba que sigue.
  await a.tocar(".hoja-pil");
  await a.hasta(hojaArriba, "la hoja");
  await espera(600);
  ok(await a.tocar(".hoja-c .tp-saltar"), "no contestarlas");
  ok(await a.hasta(() => !document.querySelector(".hoja-pil") && !document.querySelector(".hoja-cel[data-abierta]"), "sin preguntas"), "se van");
  await libre();
  await a.en(() => {
    const c = document.querySelector(".caja textarea");
    c.focus();
    c.select();
    document.execCommand("delete");
  });

  // Dictando: el micrófono abierto, sin foco en ningún campo.
  await escribir("tres preguntas en un rato");
  await a.en(() => document.activeElement?.blur());
  ok(await a.tocar(".dic .dic-b"), "apretar el micrófono");
  ok(await a.hasta(() => document.querySelector(".dic .dic-b")?.dataset.fase === "grabando", "grabando"), "graba");
  ok(await a.hasta(() => !!document.querySelector(".hoja-pil"), "la píldora"), "dictando: llega la pregunta");
  await espera(900);
  ok(!(await a.en(hojaArriba)), "dictando: la hoja no sube sola");
  ok(await a.en(() => document.querySelector(".dic .dic-b")?.dataset.fase === "grabando"), "y sigue grabando");
  await a.foto("dictando-con-pregunta");
  ok(await a.tocar(".hoja-pil"), "abrir la hoja grabando");
  ok(await a.hasta(hojaArriba, "la hoja"), "sube");
  await espera(700);
  const libres = () =>
    a.en(() =>
      [...document.querySelectorAll(".dic button")].every((b) => {
        const r = b.getBoundingClientRect();
        return !b.closest("[inert]") && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      }),
    );
  ok((await a.en(() => document.querySelectorAll(".dic button").length)) === 2 && (await libres()), "con la hoja arriba se puede terminar o cancelar");
  ok(await a.en(() => document.querySelector(".hoja-c").getBoundingClientRect().bottom <= document.querySelector(".caja-zona .caja").getBoundingClientRect().top), "la hoja no tapa la caja");
  await a.foto("5-hoja-grabando");
  ok(await a.tocar('.dic .dic-b[data-fase="grabando"]'), "terminar");
  ok(await a.hasta(() => document.querySelector(".caja textarea")?.value.startsWith("dictado de prueba"), "el texto"), "lo dictado queda en la caja del chat");
  ok(await a.en(() => [...document.querySelectorAll(".hoja-c .tp-campo")].every((c) => !c.value)), "y no en la respuesta de la pregunta");
  ok((await a.en(hojaArriba)) && /^Te esperan 3/.test(await tarjetas()), "la pregunta sigue abierta");
  await achicar();
  ok(await a.en(() => document.querySelector(".caja textarea").value.startsWith("dictado de prueba")), "bajarla no pierde nada");
  // Cancelar: la grabación se va y lo escrito queda.
  const escrito = await a.en(() => document.querySelector(".caja textarea").value);
  ok(await a.tocar(".dic .dic-b"), "grabar otra vez");
  ok(await a.hasta(() => document.querySelector(".dic .dic-b")?.dataset.fase === "grabando", "grabando"), "graba");
  ok(await a.tocar(".dic .clip"), "cancelar");
  ok(await a.hasta(() => document.querySelector(".dic .dic-b")?.dataset.fase === "libre", "libre"), "corta sin transcribir");
  ok((await a.en(() => document.querySelector(".caja textarea").value)) === escrito, "y no toca lo escrito");
} finally {
  a.cerrar();
}
console.log(fallas ? `\n${fallas} falla(s)` : "\ntodo ok");
process.exit(fallas ? 1 : 0);
