// El proceso de Electron de scripts/prueba-achicar-video.mjs: abre la página fuera de pantalla, le pone cada video en el <input>
// (un File de verdad, leído de disco) y deja en `resultados.json` qué devolvió, los Workers vivos y la memoria.
const { app, BrowserWindow } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const { pagina, salida, casos } = JSON.parse(fs.readFileSync(process.env.ACHICAR_PEDIDO, "utf8"));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const memoria = () => Math.round(app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0) / 1024);
const cpu = () => app.getAppMetrics().filter((p) => p.type === "Tab").reduce((n, p) => n + p.cpu.percentCPUUsage, 0);

app.commandLine.appendSwitch("disable-gpu");
app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  const resultados = {};
  try {
    for (const c of casos) {
      const win = new BrowserWindow({ show: false, width: 800, height: 600, webPreferences: { offscreen: true, backgroundThrottling: false } });
      win.webContents.on("console-message", (e) => console.log(`  [pagina] ${e.message}`));
      await win.loadFile(pagina);
      const cdp = win.webContents.debugger;
      cdp.attach();
      const vivos = new Set();
      let lanzados = 0;
      cdp.on("message", (_e, metodo, p) => {
        if (metodo === "Target.attachedToTarget" && p.targetInfo.type === "worker") {
          vivos.add(p.sessionId);
          lanzados++;
        }
        if (metodo === "Target.detachedFromTarget") vivos.delete(p.sessionId);
      });
      await cdp.sendCommand("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
      const { root } = await cdp.sendCommand("DOM.getDocument");
      const { nodeId } = await cdp.sendCommand("DOM.querySelector", { nodeId: root.nodeId, selector: "input" });
      await cdp.sendCommand("DOM.setFileInputFiles", { nodeId, files: [c.archivo] });
      const base = memoria();
      let pico = base;
      const reloj = setInterval(() => (pico = Math.max(pico, memoria())), 250);
      const r = await win.webContents.executeJavaScript(`correr(${c.tope}, ${c.cortarEn ?? 0})`);
      clearInterval(reloj);
      if (r.bytes) {
        fs.writeFileSync(path.join(salida, `${c.nombre}.mp4`), r.bytes);
        r.peso = r.bytes.length;
        delete r.bytes;
      }
      if (c.cortarEn) {
        const antes = r.avances.length;
        await espera(1500);
        cpu();
        await espera(1000);
        r.cpuDespues = Math.round(cpu() * 10) / 10;
        r.avancesDespues = (await win.webContents.executeJavaScript("0"), r.avances.length - antes);
      }
      await espera(200);
      resultados[c.nombre] = { ...r, workersLanzados: lanzados, workersVivos: vivos.size, memoria: { base, pico } };
      fs.writeFileSync(path.join(salida, "resultados.json"), JSON.stringify(resultados));
      console.log(`  ${c.nombre}: ${r.ok ? (r.mismo ? "tal cual" : `${(r.peso / 1048576).toFixed(1)} MB`) : r.motivo} en ${(r.ms / 1000).toFixed(1)} s`);
      win.destroy();
    }
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
