#!/usr/bin/env node
// La consola que corre un comando (src/hilo/cerebro/LogoConsola.tsx), en la app compilada y sin pantalla (`captura=cerebro-demo`,
// `HILOS_VARIANTE=consola`), a 412 px y en PC, con tema oscuro, claro y propio. Comprueba:
//   - cada empresa da un dibujo distinto corriendo, en los tres tamaños;
//   - `vuelve` deja el mismo SVG que `Logo` y los mismos píxeles que antes de animar;
//   - entrar (desde el logo y desde el cerebro) queda corriendo; bien y falla se quedan 1,6 s antes de avisar; uno más corto que
//     la entrada igual muestra cómo salió; volver a entrar no repite la entrada;
//   - los renglones empujan a lo sumo dos veces por segundo; con movimiento reducido no se anima nada;
//   - nodos por copia (< 15), la tarea más larga al armar las 27 (< 50 ms) y, con 20 mini corriendo, los recálculos de estilo
//     por segundo (< 5); fuera de la vista no se anima.
//   npm run build && python3 ../motor/scripts/guardia_pruebas.py -- node scripts/prueba-consola-logo.mjs
//   FOTOS=<carpeta>: deja una captura por tema (PC y celular) y el GIF del celular (necesita ffmpeg).
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { derivarTema } from "../src/temas.ts";
import { lanzarElectron } from "./electron-aislado.mjs";
import { carpetaTemporal } from "./temporales.mjs";

const raiz = path.resolve(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-consola-");
const fotos = process.env.FOTOS ? path.resolve(process.env.FOTOS) : null;
if (fotos) mkdirSync(fotos, { recursive: true });
const puerto = 9300 + Math.floor(Math.random() * 600);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let fallas = 0;
const ok = (cond, que) => {
  console.log(`${cond ? "ok   " : "FALLA"} ${que}`);
  if (!cond) fallas++;
};

const casa = path.join(tmp, "casa");
mkdirSync(casa);
const env = { ...process.env };
for (const k of ["CLAUDE_CONFIG_DIR", "PA_STATE", "PROYECTOS_REGISTRY", "TABLERO_DIR", "TABLERO_VISTA"]) delete env[k];
const app = lanzarElectron([raiz, `--remote-debugging-port=${puerto}`], {
  env: {
    ...env,
    HOME: casa,
    XDG_CONFIG_HOME: path.join(casa, ".config"),
    XDG_DATA_HOME: path.join(casa, ".local/share"),
    XDG_CACHE_HOME: path.join(casa, ".cache"),
    XDG_STATE_HOME: path.join(casa, ".local/state"),
    HILOS_STATE: path.join(tmp, "estado"),
    HILOS_PERFIL: path.join(tmp, "perfil"),
    HILOS_AISLAR_PERMITE: path.resolve(raiz, "..", "motor"),
    HILOS_CAPTURA: "cerebro-demo",
    HILOS_VARIANTE: "consola",
    HILOS_PANTALLA: path.join(tmp, "pantalla"),
    HILOS_PANTALLA_MS: "600000",
    HILOS_TAM: "1600 1000",
    HILOS_ESCALA: "1",
    HILOS_IDIOMA: "es",
  },
  stdio: process.env.VERBOSO ? "inherit" : "ignore",
});
process.on("exit", () => app.kill("SIGKILL"));

async function conectar() {
  for (let i = 0; i < 300; i++) {
    try {
      const p = (await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json()).find((t) => t.type === "page");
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
const trazado = [];
let trazadoListo = null;
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.has(m.id)) {
    pend.get(m.id)(m);
    pend.delete(m.id);
  } else if (m.method === "Tracing.dataCollected") trazado.push(...m.params.value);
  else if (m.method === "Tracing.tracingComplete") trazadoListo?.();
});
const cdp = (method, params = {}) =>
  new Promise((r) => {
    pend.set(++n, r);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const en = async (fn, ...args) => {
  const r = await cdp("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "error en la página");
  return r.result?.result?.value;
};
const hasta = async (que, fn, ...args) => {
  for (let i = 0; i < 300; i++) {
    const v = await en(fn, ...args).catch(() => null);
    if (v) return v;
    await espera(40);
  }
  throw new Error(`no llegó: ${que}`);
};

await cdp("Page.enable");
await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
const medida = async ([width, height], escala, mobile) => {
  await cdp("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
  await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: escala, mobile });
};
const menosMovimiento = (si) => cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: si ? "reduce" : "no-preference" }] });
const cargar = async (variante = "consola") => {
  const u = new URL(await en(() => location.href));
  u.searchParams.set("captura", "cerebro-demo");
  u.searchParams.set("variante", variante);
  await en(() => (window.__vieja = true));
  await cdp("Page.navigate", { url: u.href });
  await hasta("la muestra", () => !window.__vieja && !!document.querySelector(".cbdemo .co"));
};
const tema = (t) => en((t) => (document.documentElement.dataset.tema = t), t);
const poner = (e) => en((e) => document.querySelector(`[data-consola="${e}"]`).click(), e);
const tocar = (sel) => en((s) => document.querySelector(s).click(), sel);
const cuantas = (e) => en((e) => document.querySelectorAll(`.cbdemo-fila-consola .co[data-e=${e}] > .co-cuerpo`).length, e);
const todas = (e) => hasta(`las 27 en ${e}`, (e) => document.querySelectorAll(`.cbdemo-fila-consola .co[data-e=${e}] > .co-cuerpo`).length === 27, e);
const fines = () => en(() => Number(document.querySelector("[data-consola-fines]").dataset.consolaFines));
const hastaFines = (n) => hasta(`${n} avisos`, (n) => Number(document.querySelector("[data-consola-fines]").dataset.consolaFines) >= n, n);
const foto = async () => (await cdp("Page.captureScreenshot", { format: "png" })).result.data;
/** Los recortes de cada caja de `sel`, en píxeles de la pantalla. */
const cajas = (sel) => en((sel) => [...document.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).map((r) => [r.x, r.y, r.width, r.height].map((v) => Math.round(v * devicePixelRatio))), sel);
/** Qué fracción de píxeles cambia entre dos recortes, de una captura o de dos (se compara adentro de la página). */
const comparar = (pngA, pngB, pares) =>
  en(
    async (pngs, pares) => {
      const lienzos = await Promise.all(
        pngs.map(async (png) => {
          const img = new Image();
          img.src = `data:image/png;base64,${png}`;
          await img.decode();
          const c = document.createElement("canvas");
          [c.width, c.height] = [img.width, img.height];
          const g = c.getContext("2d", { willReadFrequently: true });
          g.drawImage(img, 0, 0);
          return g;
        }),
      );
      return pares.map(([a, b]) => {
        const [x, y] = [lienzos[0].getImageData(...a).data, lienzos[1].getImageData(...b).data];
        let n = 0;
        for (let i = 0; i < x.length; i += 4) if (Math.abs(x[i] - y[i]) + Math.abs(x[i + 1] - y[i + 1]) + Math.abs(x[i + 2] - y[i + 2]) > 24) n++;
        return (n * 4) / x.length;
      });
    },
    [pngA, pngB],
    pares,
  );
const diferencias = (png, pares) => comparar(png, png, pares);
const diferencias2 = (antes, despues, cajas) => comparar(antes, despues, cajas.map((c) => [c, c]));

const VISTAS = { celular: [[412, 900], 2, true], pc: [[1600, 900], 1, false] };
const EMPRESAS = ["anthropic", "google", "agy", "openai", "grok", "opencode", "local", "ollama", "dsh"];
const TAMS = ["grande", "chico", "mini"];
const PROPIO = derivarTema({ fondo: "#10261f", superficie: "#18372d", texto: "#eef7ea", acento: "#f0c27a" });
const TEMAS = { oscuro: "grafito", claro: "claro", propio: "mio" };
const ponerTema = (t) =>
  en(
    (id, vars) => {
      const raiz = document.documentElement;
      raiz.dataset.tema = id;
      if (id === "mio") for (const [k, v] of Object.entries(vars)) raiz.style.setProperty(k, v);
    },
    TEMAS[t],
    PROPIO.vars,
  );
const FILA = ".cbdemo-fila-consola .co";
const dibujos = () =>
  en(() =>
    [...document.querySelectorAll(".cbdemo-fila-consola")].every((f) => {
      const limpio = (n) => n.innerHTML.replace(/(id="|url\(#)[^")]+/g, "$1x");
      const [cos, refs] = [f.querySelectorAll(".co"), f.querySelectorAll(".cbdemo-ref")];
      return [...cos].every((c, i) => limpio(c) === limpio(refs[i]));
    }),
  );

for (const [vista, m] of Object.entries(VISTAS))
  for (const t of Object.keys(TEMAS)) {
    const donde = `${vista} ${t}`;
    await medida(...m);
    await menosMovimiento(false);
    await cargar();
    await ponerTema(t);
    await espera(400);
    const antes = await foto();
    const logos = await cajas(FILA);
    ok(await dibujos(), `${donde}: en reposo cada caja tiene el mismo SVG que Logo`);
    await menosMovimiento(true); // quieto: la comparación entre empresas es de la forma
    await poner("corre");
    await todas("corre");
    await espera(250);
    const png = await foto();
    const consolas = await cajas(FILA);
    for (let k = 0; k < 3; k++) {
      const pares = [];
      const quienes = [];
      for (let i = 0; i < 9; i++)
        for (let j = i + 1; j < 9; j++) {
          pares.push([consolas[i * 3 + k], consolas[j * 3 + k]]);
          quienes.push(`${EMPRESAS[i]} y ${EMPRESAS[j]}`);
        }
      const d = await diferencias(png, pares);
      const min = Math.min(...d);
      ok(min > 0.02, `${donde} ${TAMS[k]}: los nueve dibujos son distintos (los más parecidos, ${quienes[d.indexOf(min)]}: ${(min * 100).toFixed(1)} % de píxeles)`);
    }
    await menosMovimiento(false);
    await poner("vuelve");
    await hasta("el logo", () => !document.querySelector(".cbdemo-fila-consola .co-cuerpo"));
    await espera(150);
    ok(await dibujos(), `${donde}: vuelve deja el mismo SVG que Logo`);
    const d = await diferencias2(antes, await foto(), logos);
    const mal = d.flatMap((x, i) => (x ? [`${EMPRESAS[Math.floor(i / 3)]} ${TAMS[i % 3]} ${(x * 100).toFixed(2)} %`] : []));
    ok(!mal.length, `${donde}: vuelve deja los píxeles del logo de antes (27 comparados${mal.length ? `; distintos: ${mal.join(", ")}` : ", 0 píxeles distintos"})`);
    if (fotos) {
      // Las capturas, a escala 1 (también el celular), con las tres formas: corriendo, bien y falla.
      await medida(m[0], 1, m[2]);
      for (const e of ["corre", "bien", "falla"]) {
        await poner("corre");
        await todas("corre");
        await poner(e);
        await todas(e);
        await espera(e === "falla" ? 1500 : 900);
        writeFileSync(path.join(fotos, `${vista}-${t}-${e}.png`), Buffer.from(await foto(), "base64"));
      }
    }
  }

// Los pasos entre estados.
await medida([412, 900], 1, true);
await menosMovimiento(false);
for (const desde of ["logo", "cerebro"]) {
  await cargar();
  if (desde === "cerebro") await tocar("[data-desde]");
  let t0 = Date.now();
  await poner("entra");
  await hastaFines(27);
  ok((await cuantas("corre")) === 27, `desde el ${desde}: entra avisa y queda corriendo (${Date.now() - t0} ms)`);
}
await espera(300);
for (const e of ["bien", "falla"]) {
  await poner("corre");
  await todas("corre");
  const antes = await fines();
  const t0 = Date.now();
  await poner(e);
  await todas(e);
  await hastaFines(antes + 27);
  const ms = Date.now() - t0;
  const res = await en(() => [...document.querySelectorAll(".cbdemo-fila-consola .co-res")].every((n) => getComputedStyle(n).visibility === "visible" && Number(getComputedStyle(n).opacity) === 1));
  ok(ms >= 2200 && ms < 4500 && res, `${e}: aparece, se queda 1,6 s y recién ahí avisa (${ms} ms en total)`);
}
let antes = await fines();
await poner("entra");
await hastaFines(antes + 27);
ok((await cuantas("corre")) === 27, "entrar estando en consola no repite la entrada: sigue corriendo");
// Un comando más corto que la entrada: termina de entrar y muestra cómo salió.
await cargar();
// Cada consola arranca cuando su dibujo está armado: se frena la entrada de cada una apenas aparece, para tener las 27 a medias a la vez.
const cortas = await en(async () => {
  const boton = (e) => document.querySelector(`[data-consola="${e}"]`).click();
  const entrando = () => document.querySelectorAll(".cbdemo-fila-consola .co[data-e=entra] > .co-cuerpo").length;
  const frenadas = new Set();
  const frenar = () => {
    for (const n of document.querySelectorAll(".cbdemo-fila-consola .co[data-e=entra] .co-ent"))
      for (const a of n.getAnimations()) if (!frenadas.has(a)) (a.pause(), frenadas.add(a));
    return frenadas.size === 27;
  };
  await new Promise((r) => {
    const mira = new MutationObserver(() => frenar() && (mira.disconnect(), r()));
    mira.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-e"] });
    setTimeout(() => (mira.disconnect(), r()), 8000);
    boton("entra");
  });
  boton("falla");
  await new Promise((r) => setTimeout(r, 50));
  const n = entrando();
  frenadas.forEach((a) => a.play());
  return n;
});
ok(cortas === 27, `un comando más corto que la entrada la deja terminar (${cortas} de 27 siguen entrando)`);
await todas("falla");
await hastaFines(27);
await espera(200);
ok((await fines()) === 27, "y avisa una sola vez, después de mostrar cómo salió");

// Los renglones: cinco seguidos son un empujón; medio segundo después, otro.
await cargar();
await poner("corre");
await todas("corre");
await espera(700);
const empujes = () => en(() => document.getAnimations().filter((a) => a.effect?.target?.classList.contains("co-cuerpo") && a.playState === "running").map((a) => Math.round(a.startTime)));
for (let i = 0; i < 5; i++) await tocar("[data-renglon]");
await espera(60);
const uno = await empujes();
await espera(150);
await tocar("[data-renglon]");
const enSeguida = await empujes();
await espera(500);
await tocar("[data-renglon]");
await espera(60);
const otro = await empujes();
ok(uno.length === 18 && enSeguida.every((x) => uno.includes(x)) && otro.length === 18 && !otro.some((x) => uno.includes(x)), `renglones: cinco juntos son un empujón y a lo sumo dos por segundo (grande y chico: ${uno.length}, ${enSeguida.length} y ${otro.length} animaciones; la mini no se mueve)`);

// Movimiento reducido: el sistema y `body.quieto`.
for (const [que, prender] of [
  ["menos movimiento del sistema", () => menosMovimiento(true)],
  ["body.quieto", () => en(() => document.body.classList.add("quieto"))],
]) {
  await menosMovimiento(false);
  await cargar();
  await prender();
  await poner("entra");
  await hastaFines(27);
  await espera(700);
  await tocar("[data-renglon]");
  await espera(100);
  const animaciones = () => en(() => document.getAnimations().filter((a) => a.playState === "running").length);
  await todas("corre").catch(() => {});
  ok((await animaciones()) === 0 && (await cuantas("corre")) === 27, `${que}: la consola corriendo, quieta (${await animaciones()} animaciones, ${await cuantas("corre")} consolas)`);
  await poner("bien");
  await espera(300);
  ok((await animaciones()) === 0 && (await cuantas("bien")) === 27, `${que}: el tilde sin animar`);
  await poner("vuelve");
  ok(await hasta("vuelve quieto", () => !document.querySelector(".cbdemo-fila-consola .co-cuerpo")), `${que}: vuelve es el logo de una`);
}
await menosMovimiento(false);

// Peso: nodos por copia y la tarea más larga al armar las 27 de una.
await cargar();
await en(() => document.body.classList.remove("quieto"));
await espera(500);
await cdp("Tracing.start", { traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "__metadata"] }, transferMode: "ReportEvents" });
await poner("corre");
await todas("corre");
await espera(500);
const listo = new Promise((r) => (trazadoListo = r));
await cdp("Tracing.end");
await listo;
const principales = new Set(trazado.filter((e) => e.name === "thread_name" && e.args?.name === "CrRendererMain").map((e) => `${e.pid} ${e.tid}`));
// `tdur`: lo que trabajó el hilo. El reloj (`dur`) suma lo que esperó por un servidor cargado.
const tareas = trazado.filter((e) => e.name === "RunTask" && principales.has(`${e.pid} ${e.tid}`) && e.dur).map((e) => (e.tdur ?? e.dur) / 1000);
const larga = Math.max(...tareas);
ok(tareas.length > 0 && larga < 50, `tarea más larga al armar 27 consolas: ${larga.toFixed(1)} ms (${tareas.length} tareas medidas)`);
const nodos = await en(() => Math.max(...[...document.querySelectorAll(".cbdemo-fila-consola .co")].map((c) => 1 + c.querySelectorAll("*").length)));
ok(nodos < 15, `nodos de DOM por copia corriendo: ${nodos}`);
const imagenes = await en(() => new Set([...document.querySelectorAll(".co-base")].map((i) => i.getAttribute("style"))).size);
ok(imagenes === 27, `cada consola se arma una vez y se comparte (${imagenes} dibujos distintos para 27 copias)`);

// Veinte mini corriendo: el hilo principal no trabaja.
await cargar("consola-veinte");
await hasta("veinte corriendo", () => document.querySelectorAll(".co-cursor-mueve").length === 20);
await espera(1500);
await cdp("Performance.enable");
const metricas = async () => Object.fromEntries((await cdp("Performance.getMetrics")).result.metrics.map((x) => [x.name, x.value]));
const [a, ta] = [await metricas(), Date.now()];
await espera(6000);
const [b, seg] = [await metricas(), (Date.now() - ta) / 1000];
const porSeg = (k) => (b[k] - a[k]) / seg;
ok(porSeg("RecalcStyleCount") < 5, `20 mini corriendo: ${porSeg("RecalcStyleCount").toFixed(2)} recálculos de estilo/s, ${porSeg("LayoutCount").toFixed(2)} layouts/s, script ${(porSeg("ScriptDuration") * 1000).toFixed(1)} ms/s`);
const fases = await en(() => {
  const as = document.getAnimations().filter((x) => x.id === "latido-compositor" && x.playState === "running");
  return { n: as.length, inicios: [...new Set(as.map((x) => x.startTime))] };
});
ok(fases.n === 20 && fases.inicios.join() === "0", `las 20 andan y en fase (${fases.n} animaciones, startTime ${fases.inicios.join()})`);
await en(() => (document.querySelector(".cbdemo-veinte").style.marginTop = "3000px"));
ok(await hasta("se sueltan", () => !document.getAnimations().some((x) => x.id === "latido-compositor")).catch(() => false), "fuera de la vista no queda ninguna animando");

if (fotos) {
  // El GIF del celular: entra, corre (dos vueltas de cursor, con dos renglones), bien, corre, falla y vuelve, cuadro por cuadro
  // (cada 80 ms) sobre las animaciones de la app.
  const cuadros = path.join(tmp, "cuadros");
  mkdirSync(cuadros);
  await medida([412, 900], 2, true);
  await cargar();
  let k = 0;
  const sacar = async () => writeFileSync(path.join(cuadros, `${String(k++).padStart(4, "0")}.png`), Buffer.from(await foto(), "base64"));
  const pintado = () => en(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  /** Pone cada animación en su momento: las del reloj común en `reloj`; las de una vez, en `ms` desde que arrancaron. */
  const fijar = async (ms, reloj = ms) => {
    await en((ms, reloj) => document.getAnimations().forEach((x) => (x.pause(), (x.currentTime = x.id === "latido-compositor" ? reloj : ms))), ms, reloj);
    await pintado();
  };
  const quietas = async (n) => {
    for (let i = 0; i < n; i++) await sacar();
  };
  const unaVez = async (estado, pasos) => {
    await poner(estado);
    await hasta(`${estado} en marcha`, (e) => document.querySelectorAll(`.cbdemo-fila-consola .co[data-e=${e}]`).length === 27 && document.getAnimations().some((x) => x.id !== "latido-compositor"), estado);
    await en(() => document.getAnimations().forEach((x) => x.id !== "latido-compositor" && x.pause()));
    for (let i = 0; i < pasos; i++) {
      await fijar(i * 80 + 1);
      await sacar();
    }
    // Las de una vez quedaron en pausa: terminarlas, para que la app siga.
    await en(() => document.getAnimations().forEach((x) => x.id !== "latido-compositor" && x.finish()));
  };
  const correr = async (pasos, renglonEn = []) => {
    await poner("corre");
    await hasta("corre en marcha", () => document.getAnimations().filter((x) => x.id === "latido-compositor").length >= 27);
    for (let i = 0; i < pasos; i++) {
      if (renglonEn.includes(i)) {
        await tocar("[data-renglon]");
        await hasta("empuje", () => document.getAnimations().some((x) => x.id !== "latido-compositor" && x.playState === "running"));
        await en(() => document.getAnimations().forEach((x) => x.id !== "latido-compositor" && x.pause()));
        for (let j = 0; j < 6; j++, i++) {
          await fijar(j * 80 + 1, i * 80 + 1);
          await sacar();
        }
        await en(() => document.getAnimations().forEach((x) => x.id !== "latido-compositor" && x.cancel()));
      }
      await fijar(0, i * 80 + 1);
      await sacar();
    }
  };
  // Antes, una vuelta para armar los dibujos: así los cuadros salen de una corrida sin esperas.
  await poner("corre");
  await todas("corre");
  await poner("vuelve");
  await hasta("logo", () => !document.querySelector(".cbdemo-fila-consola .co-cuerpo"));
  await poner("logo");
  await espera(200);
  await quietas(8);
  await unaVez("entra", 9);
  await correr(36, [8, 22]);
  await unaVez("bien", 9);
  await quietas(20);
  await correr(16);
  await unaVez("falla", 17);
  await quietas(20);
  await unaVez("vuelve", 9);
  await poner("logo");
  await espera(200);
  await quietas(8);
  const gif = path.join(fotos, "celu-entra-corre-bien-falla-vuelve.gif");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", "12.5", "-i", path.join(cuadros, "%04d.png"), "-vf", "scale=412:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse", gif]);
  console.log(`GIF: ${gif} (${k} cuadros)`);
}

console.log(fallas ? `\n${fallas} FALLA(S)` : "\nTodo bien");
process.exit(fallas ? 1 : 0);
