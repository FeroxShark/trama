#!/usr/bin/env node
// En el celular las imágenes de un mensaje se ven enteras dentro del ancho, sin deslizar de costado. Motor aislado y Chrome sin ventana
// a 412×915 y 360×640, con el dedo. Un chat por caso (suelta, en tabla, en lista, en cita, tarjetas, el globo propio…); de cada imagen se
// mira que no pase del ancho, que ningún antecesor deslice de costado y que cargue al tenerla a la altura de la vista.
// Aparte, con los pedidos de imagen colgados, lo mismo mientras cargan (con la medida conocida y sin ella).
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-imagenes-ancho.mjs [carpeta de otra app compilada]
// Y en la PC (sin táctil, tres anchos) las tablas con imágenes y las tarjetas.
// `FOTOS=<carpeta>`: una captura de cada caso. `SOLO=pc`: sólo la parte de la PC.
import "./electron-aislado.mjs"; // primero: Chrome y el motor quedan sin la sesión de la persona
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { carpetaTemporal } from "./temporales.mjs";

const TAMAÑOS = [[412, 915], [360, 640]];
/** La PC, sin táctil: la pantalla entera y la misma con el sistema al 125 % y al 150 %. */
const TAMAÑOS_PC = [[1366, 768], [1093, 614], [911, 512]];
const EN_PC = ["tabla-chica", "tabla-2", "tabla-2-celu", "tabla-3", "tabla-4", "tarjeta", "tarjetas"];
/** En una tabla, una imagen que se ve más angosta que esto (y que de verdad es más ancha) no sirve. */
const MINIMO_EN_TABLA = 120;
const args = process.argv;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

if (args[2] === "--servir") {
  const app = args[3];
  const de = (f) => import(pathToFileURL(path.join(app, "dist-electron", f)).href);
  const nucleo = await de("nucleo.js");
  const { crearRemoto } = await de("remoto.js");
  const { baseConsulta, crearConsulta } = await de("consulta.js");
  nucleo.armarNucleo();
  const remoto = crearRemoto({
    dist: path.join(app, "dist"), preload: path.join(app, "dist-electron", "preload.cjs"), nombres: ["localhost"], propias: [], entra: async (ip) => ip === "127.0.0.1",
    llamar: (canal, a, cliente, ip) => nucleo.llamarRemoto(canal, a, cliente, ip, { tailnet: true }),
    consulta: crearConsulta(baseConsulta(false), false), seFue: nucleo.soltarRemoto, changelog: "https://example.com/",
  });
  nucleo.escuchar(remoto.difundir);
  nucleo.contarClientes(remoto.conectados);
  console.log(`PUERTO ${(await remoto.escuchar("127.0.0.1", 0)).address().port}`);
  process.on("SIGTERM", () => process.exit(0));
} else await probar();

async function probar() {
  const app = path.resolve(args[2] ?? path.join(import.meta.dirname, ".."));
  const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
  if (fotos) mkdirSync(fotos, { recursive: true });
  const tmp = carpetaTemporal("trama-img-ancho-");
  const de = (...p) => path.join(tmp, ...p);
  for (const d of ["pa", "hilos", "sesiones", "tablero", "home", "claude", "proy"]) mkdirSync(de(d));
  mkdirSync(de("proy", "img"));

  const img = (n) => de("proy", "img", n);
  const hacer = (n, w, h) => (execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `testsrc2=size=${w}x${h}:rate=1`, "-frames:v", "1", img(n)], { timeout: 60_000 }), img(n));
  const ancha = hacer("ancha.png", 2560, 1440);
  const alta = hacer("alta.png", 1080, 2400);
  const chica = hacer("chica.png", 64, 48);
  const [antes, despues, otra] = [hacer("antes.png", 1280, 800), hacer("despues.png", 1281, 800), hacer("otra.png", 1282, 800)];
  const [celuA, celuB] = [hacer("celu-antes.png", 412, 915), hacer("celu-despues.png", 413, 915)];
  const RUTA_WIN = "C:\\Users\\Persona\\AppData\\Local\\Temp\\claude\\C--Users-Persona-Proyectos-trama\\capturas\\pantalla-de-inicio-antes-del-cambio-2026-12-30.png";
  const v = (r, t = "x") => `![${t}](${r})`;
  const tabla = (cabeza, ...filas) => [cabeza, cabeza.map(() => "---"), ...filas].map((f) => `| ${f.join(" | ")} |`).join("\n");

  // [nombre, texto del mensaje, cuántas imágenes tiene que mostrar, opciones]
  const casos = [
    ["ancha", v(ancha), 1],
    ["alta", v(alta), 1],
    ["chica", v(chica), 1],
    ["mismo-renglon", `Las tres: ${v(antes)} ${v(despues)} ${v(otra)}`, 3],
    ["tabla-2", tabla(["Antes", "Después"], [v(antes), v(despues)]), 2],
    ["tabla-2-celu", tabla(["Antes de la corrección de la cabecera", "Después de la corrección de la cabecera"], [v(celuA), v(celuB)]), 2],
    ["tabla-3", tabla(["Pantalla", "Antes", "Después"], ["Inicio", v(antes), v(despues)], ["Ajustes", v(celuA), v(celuB)]), 4],
    ["tabla-4", tabla(["Pantalla", "Antes", "Después", "Qué cambió"], ["Inicio de la aplicación", v(antes), v(despues), "La cabecera ya no tapa el primer mensaje de la conversación"], ["Ajustes", v(celuA), v(chica), "Igual"]), 4],
    ["tabla-chica", tabla(["Ícono", "Nombre"], [v(chica), "El de la barra"]), 1],
    ["tabla-ruta", tabla(["Archivo", "Vista"], [`\`${RUTA_WIN}\``, v(antes)]), 1],
    ["lista", `- Primero\n  - Segundo nivel\n    - Tercero ${v(antes)}\n\n      ${v(alta)}`, 2],
    ["cita", `> Así quedó:\n> ${v(ancha)}\n>\n> > ${v(antes)} ${v(despues)}`, 3],
    ["ruta-larga", `${RUTA_WIN}\n\n\`${RUTA_WIN}\` ${v(antes)}`, 1],
    ["tarjeta", `Quedó en ${antes}`, 1],
    ["tarjetas", `Quedaron en:\n\n- ${antes}\n- ${alta}\n- \`${chica}\``, 3],
    ["globo-propio", "Recibidas.", 4, { propias: [antes, alta, chica, despues] }],
    ["tabla-propia", "Recibida.", 2, { pedido: tabla(["Antes", "Después"], [v(antes), v(despues)]) }],
  ];
  const SIN_IMAGENES = tabla(["Columna número uno", "Columna número dos", "Columna número tres", "Columna número cuatro"], ["a", "b", "c", "d"]);

  const ahora = Math.floor(Date.now() / 1000);
  const lideres = [];
  const sids = {};
  const chat = (nombre, texto, { propias = [], pedido: escrito = "mostrame", cwd = de("proy") } = {}) => {
    const sid = (sids[nombre] = randomUUID());
    const dir = de("claude", "projects", cwd.replace(/[^A-Za-z0-9]/g, "-"));
    mkdirSync(dir, { recursive: true });
    let padre = null;
    const linea = (o) => {
      const uuid = randomUUID();
      const t = JSON.stringify({ sessionId: sid, cwd, version: "2.0.0", isSidechain: false, userType: "external", ...o, uuid, parentUuid: padre, timestamp: new Date().toISOString() });
      padre = uuid;
      return t + "\n";
    };
    const pedido = propias.length
      ? [...propias.map((r) => ({ type: "image", source: { type: "base64", media_type: "image/png", data: readFileSync(r).toString("base64") } })), { type: "text", text: "miralas" }]
      : escrito;
    writeFileSync(path.join(dir, `${sid}.jsonl`), linea({ type: "user", message: { role: "user", content: pedido } }) + linea({ type: "assistant", message: { id: `m_${randomUUID()}`, model: "claude-opus-5-6", role: "assistant", content: [{ type: "text", text: texto }], usage: { input_tokens: 10, output_tokens: 10 } } }));
    lideres.push({ sid, nombre, modelo: "claude-opus-5-6", effort: "high", creado: ahora - 3600, ultimo: ahora - lideres.length, cache_ttl_s: 3600, modo: "default", cwd });
  };
  for (const [nombre, texto, , o] of casos) chat(nombre, texto, o);
  chat("sin-imagenes", SIN_IMAGENES);
  writeFileSync(de("hilos", "lideres.json"), JSON.stringify({ version: 1, lideres }));
  writeFileSync(de("registry.json"), JSON.stringify({ projects: [{ name: "Atlas", path: de("proy"), desc: "" }] }));

  const env = {
    ...process.env, HOME: de("home"), HILOS_PRUEBA: "1", HILOS_PA: path.join(import.meta.dirname, "pa-falso.sh"), PA_FALSO_LOG: de("pa.log"), PA_STATE: de("pa"), HILOS_STATE: de("hilos"), PROYECTOS_REGISTRY: de("registry.json"), HILOS_IDIOMA: "es",
    HILOS_SESIONES: de("sesiones"), HILOS_CLAUDE: path.join(import.meta.dirname, "claude-falso.mjs"), CLAUDE_CONFIG_DIR: de("claude"), HILOS_NPM: path.join(import.meta.dirname, "npm-falso.sh"), NPM_FALSO_LOG: de("npm.log"),
    HILOS_AGY: "/nonexistent/agy", HILOS_TABLERO: "/bin/false", TABLERO_DIR: de("tablero"), HILOS_TAILSCALE: "/bin/false", HILOS_IP: "/bin/false",
  };
  const procesos = [];
  const lee = (p, flujo, re) => new Promise((ok, mal) => {
    let t = "";
    p[flujo].on("data", (d) => ((t += d), re.test(t) && ok(re.exec(t)[1])));
    p.on("exit", () => mal(new Error(`no arrancó: ${t.slice(-400)}`)));
  });
  let fallas = 0;
  try {
    const srv = spawn(process.execPath, [import.meta.filename, "--servir", app], { env, stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
    procesos.push(srv);
    const url = `http://localhost:${await lee(srv, "stdout", /PUERTO (\d+)/)}/`;
    const chrome = ["google-chrome-stable", "google-chrome", "chromium", "chromium-browser"].map((b) => path.join("/usr/bin", b)).find(existsSync);
    if (!chrome) throw new Error("no hay Chrome");
    const nav = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${de("chrome")}`, "--no-first-run", "--disable-gpu", "--hide-scrollbars", "about:blank"], { env, stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    procesos.push(nav);
    const ws = new WebSocket(await lee(nav, "stderr", /(ws:\/\/\S+)\s/));
    await new Promise((r) => ws.addEventListener("open", r, { once: true }));
    let n = 0;
    const pend = new Map();
    ws.addEventListener("message", (e) => {
      const m = JSON.parse(e.data);
      if (m.id) (pend.get(m.id)?.(m.result ?? m), pend.delete(m.id));
    });
    const mandar = (method, params = {}, sessionId) => new Promise((r) => (pend.set(++n, r), ws.send(JSON.stringify({ id: n, method, params, sessionId }))));

    /** Un celular aparte, con su guardado vacío. `modo`: "" (todo llega), "colgado" (las imágenes no llegan) o "sin-medida" (y sin saber cuánto miden). */
    async function celular(ancho, alto, modo, dedo = true) {
      const { browserContextId } = await mandar("Target.createBrowserContext");
      const { targetId } = await mandar("Target.createTarget", { url: "about:blank", browserContextId });
      const { sessionId } = await mandar("Target.attachToTarget", { targetId, flatten: true });
      const cdp = (m, p) => mandar(m, p, sessionId);
      const en = async (x) => {
        const r = await cdp("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true });
        if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r?.result?.value;
      };
      await cdp("Page.enable");
      await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: dedo ? 2 : 1, mobile: dedo });
      if (dedo) await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      if (modo)
        await cdp("Page.addScriptToEvaluateOnNewDocument", {
          source: `{ const real = fetch.bind(window); window.fetch = async (u, o) => {
            if (String(o?.body ?? "").includes("imagen:leer") || String(o?.body ?? "").includes("archivo:ver")) return new Promise(() => {});
            const r = await real(u, o);
            if (${JSON.stringify(modo)} !== "sin-medida" || !String(o?.body ?? "").includes("lider:")) return r;
            const t = await r.text();
            return new Response(t.replace(/"medidas":/g, '"medidas-quitadas":'), { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json" } });
          }; }`,
        });
      const hasta = async (x, tope = 8000) => {
        for (const fin = Date.now() + tope; Date.now() < fin; await espera(50)) {
          const r = await en(x);
          if (r) return r;
        }
        return null;
      };
      await cdp("Page.navigate", { url });
      if (!(await hasta(`!!document.querySelector('[data-lider]')`, 30_000))) throw new Error("no apareció la lista");
      await espera(800);
      return { cdp, en, hasta, cerrar: () => mandar("Target.disposeBrowserContext", { browserContextId }) };
    }

    const IMAGENES = `[...document.querySelectorAll('.hilo .conv :is(.img-local, .tarjeta-img-btn, .minis > .miniatura)')]`;
    /** Trae cada imagen a la altura de la vista (sin deslizar de costado) y la mide. */
    const MEDIR = `(async () => {
      const lista = ${IMAGENES};
      const zona = document.querySelector('.hilo .conv').closest('.conv-zona');
      const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
      const lista2 = [];
      for (let k = 0; k < lista.length; k++) {
        const traer = () => { const e = ${IMAGENES}[k]; const r = e.getBoundingClientRect(), z = zona.getBoundingClientRect(); zona.scrollTop += r.top + Math.min(r.height, z.height) / 2 - z.top - z.height / 2; return e; };
        traer();
        let e, i;
        for (let v = 0; v < 60; v++) {
          await dormir(50);
          e = traer(); i = e.querySelector('img');
          if (v > 4 && i && i.complete && i.naturalWidth) break;
          if (v > 4 && window.__colgado) break;
        }
        await dormir(100);
        e = ${IMAGENES}[k]; i = e.querySelector('img');
        const r = e.getBoundingClientRect(), ri = (i ?? e).getBoundingClientRect();
        const deslizan = [];
        for (let a = e.parentElement; a && a !== zona.parentElement; a = a.parentElement)
          if (a.scrollWidth > a.clientWidth + 1 && getComputedStyle(a).overflowX !== 'visible') deslizan.push((a.className || a.tagName.toLowerCase()) + ' ' + a.scrollWidth + '>' + a.clientWidth);
        lista2.push({
          der: Math.round(Math.max(r.right, ri.right)), izq: Math.round(Math.min(r.left, ri.left)), ancho: Math.round(ri.width), natural: i?.naturalWidth ?? 0,
          cargada: !!(i && i.complete && i.naturalWidth), enTabla: !!e.closest('.tabla'), deslizan, estado: e.dataset.estado ?? '',
        });
      }
      return lista2;
    })()`;
    /** Las celdas de una tabla apilada dicen de qué columna son. */
    const TITULOS = `[...document.querySelectorAll('.hilo .conv .tabla td')].filter((td) => getComputedStyle(td).display !== 'table-cell' && td.textContent !== '' || getComputedStyle(td).display !== 'table-cell' && td.querySelector('.img-local'))
      .filter((td) => { const a = getComputedStyle(td, '::before').content; return !a || a === 'none' || a === '""'; }).length`;

    for (const [ancho, alto] of TAMAÑOS_PC) {
      const c = await celular(ancho, alto, "", false);
      for (const [nombre, , cuantas] of casos.filter(([n]) => EN_PC.includes(n))) {
        await c.en(`document.querySelector('[data-lider="${sids["sin-imagenes"]}"]').click()`);
        await c.hasta(`!!document.querySelector('.hilo .conv .tabla') && !${IMAGENES}.length`);
        await c.en(`document.querySelector('[data-lider="${sids[nombre]}"]').click()`);
        await c.hasta(`${IMAGENES}.length >= ${cuantas}`);
        await espera(500);
        const med = await c.en(MEDIR);
        const t = await c.en(`(() => { const t = document.querySelector('.hilo .conv .tabla'); return t && { caja: t.clientWidth, pide: t.scrollWidth, columnas: [...t.querySelectorAll('th')].map((x) => Math.round(x.getBoundingClientRect().width)) }; })()`);
        const problemas = [];
        if (med.length !== cuantas) problemas.push(`hay ${med.length} de ${cuantas} imágenes`);
        med.forEach((m, k) => {
          const p = [];
          if (m.der > ancho || m.izq < 0) p.push(`se sale de la pantalla: de ${m.izq} a ${m.der}`);
          if (m.deslizan.length) p.push(`desliza: ${m.deslizan.join(", ")}`);
          if (!m.cargada) p.push(`sin cargar (${m.estado || "sin estado"})`);
          if (m.enTabla && m.cargada && m.ancho < Math.min(MINIMO_EN_TABLA, m.natural) - 2) p.push(`queda de ${m.ancho} px en la tabla`);
          if (p.length) problemas.push(`img ${k + 1}: ${p.join("; ")}`);
        });
        const sinTitulo = await c.en(TITULOS);
        if (sinTitulo) problemas.push(`${sinTitulo} celdas apiladas sin el título de su columna`);
        const que = `${ancho}×${alto} pc ${nombre} [${med.map((m) => m.ancho).join(" ")}]${t ? ` tabla ${t.pide}/${t.caja} columnas ${t.columnas.join(" ")}` : ""}`;
        console.log(problemas.length ? `FALLA ${que}: ${problemas.join(" | ")}` : `ok    ${que}`);
        if (problemas.length) fallas++;
        if (fotos) {
          await c.en(`document.querySelector('.hilo .conv').closest('.conv-zona').scrollTop = 0`);
          await espera(300);
          writeFileSync(path.join(fotos, `${nombre}-${ancho}x${alto}-pc.png`), Buffer.from((await c.cdp("Page.captureScreenshot")).data, "base64"));
        }
      }
      await c.cerrar();
    }

    for (const [ancho, alto] of process.env.SOLO === "pc" ? [] : TAMAÑOS) {
      for (const modo of ["", "colgado", "sin-medida"]) {
        const c = await celular(ancho, alto, modo);
        const lista = modo ? casos.filter(([nombre]) => nombre !== "globo-propio") : casos;
        for (const [nombre, , cuantas] of [...lista, ...(modo ? [] : [["sin-imagenes", "", 0]])]) {
          const fila = `document.querySelector('[data-lider="${sids[nombre]}"]')`;
          await c.en(`${fila}.click()`);
          // Las tarjetas y el texto llegan con la conversación.
          await c.hasta(cuantas ? `${IMAGENES}.length >= ${cuantas}` : `!!document.querySelector('.hilo .conv .tabla')`);
          await espera(modo ? 300 : 500);
          if (modo) await c.en(`window.__colgado = true`);
          const problemas = [];
          if (!cuantas) {
            const t = await c.en(`(() => { const t = document.querySelector('.hilo .conv .tabla'); return t && { s: t.scrollWidth, c: t.clientWidth, d: getComputedStyle(t.querySelector('td')).display }; })()`);
            if (!t || !(t.s > t.c) || t.d !== "table-cell") problemas.push(`la tabla sin imágenes cambió: ${JSON.stringify(t)}`);
          } else {
            const med = await c.en(MEDIR);
            if (med.length !== cuantas) problemas.push(`hay ${med.length} de ${cuantas} imágenes`);
            med.forEach((m, k) => {
              const p = [];
              if (m.der > ancho || m.izq < 0) p.push(`se sale: de ${m.izq} a ${m.der} en ${ancho}`);
              if (m.deslizan.length) p.push(`desliza: ${m.deslizan.join(", ")}`);
              if (!modo && !m.cargada) p.push(`sin cargar (${m.estado || "sin estado"})`);
              if (!modo && m.enTabla && m.cargada && m.ancho < Math.min(MINIMO_EN_TABLA, m.natural) - 2) p.push(`queda de ${m.ancho} px en la tabla`);
              if (p.length) problemas.push(`img ${k + 1}: ${p.join("; ")}`);
            });
            const sinTitulo = await c.en(TITULOS);
            if (sinTitulo) problemas.push(`${sinTitulo} celdas apiladas sin el título de su columna`);
          }
          const que = `${ancho}×${alto} ${modo || "cargadas"} ${nombre}`;
          console.log(problemas.length ? `FALLA ${que}: ${problemas.join(" | ")}` : `ok    ${que}`);
          if (problemas.length) fallas++;
          if (fotos && !modo) {
            await c.en(`(() => { const z = document.querySelector('.hilo .conv').closest('.conv-zona'); z.scrollLeft = 0; z.scrollTop = 0; })()`);
            await espera(300);
            writeFileSync(path.join(fotos, `${nombre}-${ancho}x${alto}.png`), Buffer.from((await c.cdp("Page.captureScreenshot")).data, "base64"));
          }
          await c.en(`history.back()`);
          await c.hasta(`!!${fila}?.getClientRects().length && !document.querySelector('.hilo .conv :is(.img-local, .tabla)')`, 4000);
          await espera(200);
        }
        await c.cerrar();
      }
    }
    ws.close();
  } finally {
    await Promise.all(procesos.map((p) => new Promise((listo) => {
      if (p.exitCode !== null || p.signalCode) return listo();
      const tope = setTimeout(() => p.kill("SIGKILL"), 5000);
      p.once("exit", () => (clearTimeout(tope), listo()));
      p.kill();
    })));
    await espera(300);
  }
  console.log(fallas ? `${fallas} casos fallan` : "todo bien");
  process.exit(fallas ? 1 : 0);
}
