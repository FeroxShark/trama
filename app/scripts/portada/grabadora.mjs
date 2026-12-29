// Graba la ventana a ritmo real por CDP (`Page.startScreencast`): Chromium manda un cuadro cada vez que pinta, con su hora, así que
// lo que se mueve sale a 30-60 cuadros por segundo sin cámara lenta. Corre DENTRO de la caja, lanzada por driver.py, que le habla
// por stdin, una orden por renglón (contesta `ok …` o `error …`):
//   ini <carpeta>   empieza a guardar cuadros ahí        fin   corta y deja <carpeta>/lista.txt (concat de ffmpeg, tiempos reales)
//   marca <nombre>  anota el momento (marcas.json)        celu <ancho> <alto> <escala>   pantalla de teléfono       salir
import { mkdirSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const puerto = Number(process.argv[2]);
const lista = await (await fetch(`http://127.0.0.1:${puerto}/json/list`)).json();
const pagina = lista.find((x) => x.type === "page");
const ws = new WebSocket(pagina.webSocketDebuggerUrl);
await new Promise((ok, mal) => { ws.onopen = ok; ws.onerror = mal; });
let n = 0;
const esperas = new Map();
const cdp = (method, params = {}) => new Promise((ok) => { const id = ++n; esperas.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });

let carpeta = null, cuadros = [], marcas = {};
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { esperas.get(m.id)?.(m); esperas.delete(m.id); return; }
  if (m.method !== "Page.screencastFrame") return;
  const { data, sessionId, metadata } = m.params;
  cdp("Page.screencastFrameAck", { sessionId });
  if (!carpeta) return;
  const nombre = `${String(cuadros.length).padStart(5, "0")}.png`;
  writeFileSync(`${carpeta}/${nombre}`, Buffer.from(data, "base64"));
  cuadros.push([nombre, metadata.timestamp]);
};
await cdp("Page.enable");

async function orden(linea) {
  const [que, ...resto] = linea.trim().split(" ");
  if (que === "ini") {
    carpeta = resto.join(" "); cuadros = []; marcas = {};
    mkdirSync(carpeta, { recursive: true });
    await cdp("Page.startScreencast", { format: "png", everyNthFrame: 2 });
  } else if (que === "marca") {
    marcas[resto[0]] = Date.now() / 1000;
  } else if (que === "fin") {
    const hasta = Date.now() / 1000;
    await cdp("Page.stopScreencast");
    if (!cuadros.length) throw new Error("no llegó ningún cuadro");
    let t = "";
    for (let i = 0; i < cuadros.length; i++) {
      const sig = i + 1 < cuadros.length ? cuadros[i + 1][1] : Math.max(hasta, cuadros[i][1] + 0.04);
      t += `file '${cuadros[i][0]}'\nduration ${Math.max(0.001, sig - cuadros[i][1]).toFixed(4)}\n`;
    }
    t += `file '${cuadros.at(-1)[0]}'\n`;
    writeFileSync(`${carpeta}/lista.txt`, t);
    const t0 = cuadros[0][1];
    writeFileSync(`${carpeta}/marcas.json`, JSON.stringify(Object.fromEntries(Object.entries(marcas).map(([k, v]) => [k, +(v - t0).toFixed(2)]))));
    const s = hasta - t0, r = `${cuadros.length} cuadros en ${s.toFixed(1)} s`;
    carpeta = null;
    return r;
  } else if (que === "celu") {
    const [width, height, deviceScaleFactor] = resto.map(Number);
    await cdp("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: true });
    await cdp("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    await cdp("Emulation.setEmitTouchEventsForMouse", { enabled: true, configuration: "mobile" });
  }
  return que;
}
for await (const linea of createInterface({ input: process.stdin })) {
  if (linea.trim() === "salir") break;
  try { console.log("ok " + (await orden(linea))); } catch (e) { console.log("error " + e.message); }
}
process.exit(0);
