"use strict";
// Lo que el Trama de Windows deja fuera de la carpeta de la app, con las mismas reglas y campos que manifiesto.js (ver ahí):
// es la lista que usa la limpieza y el desinstalador (`--desinstalar`). De manifiesto.js se toman las entradas de la carcasa que
// valen igual (la instalación y el caché del actualizador); el resto es del motor nativo.
//
// Las rutas son las de app/electron/rutas.ts en win32 (%LOCALAPPDATA%\trama\…) y windows/src/nativo.js (rutasNativas).

const fs = require("node:fs/promises");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { crearLimpieza } = require("./limpieza");
const { ENTRADAS } = require("./manifiesto");

// OJO con %APPDATA%\\Trama: es la carpeta de la Trama nativa vieja (su cuentas.json y cuentas\\, que `cuentas importar-perfiles` sólo lee y
// copia). La carcasa nativa guarda lo suyo en %APPDATA%\\Trama-nativo (main.js) y esa es la única que este manifiesto ofrece quitar: el
// desinstalador nativo nunca toca %APPDATA%\\Trama.
const DE_LA_CARCASA = ["win-instalacion", "win-cache-actualizador"];

const nativa = (id, campos) => ({ id, ambito: "windows", grupo: "motor-nativo", desde: "0.2.0", hasta: null, auto: false, ...campos });

const ENTRADAS_NATIVO = [
  ...ENTRADAS.filter((e) => DE_LA_CARCASA.includes(e.id)),
  nativa("win-nativo-carcasa", {
    tipo: "carpeta",
    ruta: "%APPDATA%\\Trama-nativo",
    que: "Los ajustes de la app de Windows, su registro (carcasa.log) y el estado del asistente",
    quitar: "datos",
  }),
  nativa("win-nativo-arranque", {
    tipo: "registro",
    ruta: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run|Trama",
    que: "Entrada del registro que abre Trama en segundo plano al iniciar sesión (para que el motor esté andando)",
    quitar: "seguro",
  }),
  nativa("win-nativo-path", {
    tipo: "path",
    ruta: "%LOCALAPPDATA%\\trama\\bin",
    que: "La carpeta de los comandos de Trama (pa, trama-estado…) en el PATH de tu usuario",
    quitar: "seguro",
  }),
  nativa("win-nativo-app", { tipo: "carpeta", ruta: "%LOCALAPPDATA%\\trama\\app", que: "El motor de Trama y sus hooks", quitar: "seguro" }),
  nativa("win-nativo-node", { tipo: "carpeta", ruta: "%LOCALAPPDATA%\\trama\\node", que: "El Node.js propio de Trama (node.exe)", quitar: "seguro" }),
  nativa("win-nativo-bin", { tipo: "carpeta", ruta: "%LOCALAPPDATA%\\trama\\bin", que: "Los comandos de Trama (pa.cmd, trama-estado.cmd…)", quitar: "seguro" }),
  nativa("win-nativo-anterior", { tipo: "carpeta", ruta: "%LOCALAPPDATA%\\trama\\anterior", que: "La copia de la versión anterior de Trama, para volver a ella si la nueva no arranca bien", quitar: "seguro" }),
  nativa("win-nativo-run", { tipo: "carpeta", ruta: "%LOCALAPPDATA%\\trama\\run", que: "Archivos de cuando el motor está andando", quitar: "seguro" }),
  nativa("win-nativo-skill", {
    tipo: "carpeta",
    ruta: "%USERPROFILE%\\.claude\\skills\\trama-orquestar",
    que: "La skill «trama-orquestar» de Claude Code (copiada por Trama)",
    // La limpieza genérica nunca debe borrar esta carpeta por el nombre solo.
    quitar: "nunca",
    revisar: revisarSkill,
  }),
  nativa("win-nativo-estado", {
    tipo: "carpeta",
    ruta: "%LOCALAPPDATA%\\trama\\estado",
    que: "El estado de Trama: los hilos, el tablero, el historial de los workers",
    quitar: "datos",
  }),
  nativa("win-nativo-config", {
    tipo: "carpeta",
    ruta: "%LOCALAPPDATA%\\trama\\config",
    que: "La configuración de Trama: tus proyectos, modelos y el token de esta instalación",
    quitar: "datos",
  }),
  nativa("win-nativo-wt", {
    grupo: "sistema",
    tipo: "compartido",
    ruta: "%LOCALAPPDATA%\\trama\\wt",
    que: "Los worktrees de los workers en %LOCALAPPDATA%\\trama\\wt (puede haber trabajo sin integrar: revisalo antes de borrarlo)",
    quitar: "nunca",
  }),
  nativa("win-nativo-hooks", {
    grupo: "sistema",
    tipo: "compartido",
    ruta: "%USERPROFILE%\\.claude\\settings.json",
    que: "Los hooks de Trama en la configuración de Claude Code",
    quitar: "nunca",
    revisar: revisarHooks,
  }),
];

async function revisarSkill(win, ruta, quitar) {
  const tipo = await win.tipo(ruta);
  if (!tipo) return "ausente";
  if (tipo !== "carpeta" || (await win.tipo(path.join(ruta, ".de-trama"))) !== "archivo") return "ajeno";
  if (!quitar) return "presente";
  await win.borrar(ruta);
  return "quitado";
}

// El instalador usa node.exe y la ruta absoluta del script, con / y comillas si hay espacios.
// Comparar argumentos enteros evita confundir un homónimo o una mención de la ruta con un hook.
function comandoTrama(hook, raiz) {
  if (typeof hook?.command !== "string" || (hook.type && hook.type !== "command")) return null;
  const partes = /^(?:"([^"]+)"|(\S+))\s+(?:"([^"]+)"|(\S+))(?:\s+(.+))?$/.exec(hook.command.trim());
  if (!partes) return null;
  const normalizar = (ruta) => path.win32.normalize(ruta).toLowerCase();
  const node = normalizar(partes[1] || partes[2]);
  if (node !== "node" && node !== "node.exe" && node !== normalizar(path.win32.join(raiz, "node", "node.exe"))) return null;
  const script = normalizar(partes[3] || partes[4]);
  if (path.win32.dirname(script) !== normalizar(path.win32.join(raiz, "app", "hooks"))) return null;
  return { nombre: path.win32.basename(script), args: partes[5] || "" };
}

function sacarHooks(ajustes, raiz) {
  const propio = (h) => {
    const cmd = comandoTrama(h, raiz);
    if (!cmd) return false;
    if (cmd.nombre === "nota-compactar.mjs") return /^(?: --(?:umbral|umbral-tarea|base) \d+)*$/.test(cmd.args ? " " + cmd.args : "");
    return !cmd.args && ["destructive-guard.mjs", "cierre-cupo.mjs", "hook-compactando.mjs", "resumen-modelos.mjs", "ajustes-guard.mjs"].includes(cmd.nombre);
  };
  let cambio = false;
  for (const [evento, grupos] of Object.entries(ajustes?.hooks ?? {})) {
    if (!Array.isArray(grupos)) continue;
    const quedan = grupos.filter((grupo) => {
      if (!Array.isArray(grupo?.hooks) || !grupo.hooks.some(propio)) return true;
      cambio = true;
      grupo.hooks = grupo.hooks.filter((h) => !propio(h));
      return grupo.hooks.length > 0;
    });
    if (quedan.length) ajustes.hooks[evento] = quedan;
    else if (grupos.length) delete ajustes.hooks[evento];
  }
  if (cambio && !Object.keys(ajustes.hooks).length) delete ajustes.hooks;

  // El espejo de instalar-nativo puede envolver el comando que ya tenía la persona.
  const espejo = comandoTrama(ajustes?.statusLine, raiz);
  if (espejo?.nombre === "statusline-espejo.mjs") {
    const anterior = /^--comando "(.*)"$/.exec(espejo.args);
    if (anterior) ajustes.statusLine.command = anterior[1].replaceAll('\\"', '"');
    else if (!espejo.args) delete ajustes.statusLine;
    else return cambio;
    cambio = true;
  }
  return cambio;
}

async function revisarHooks(win, ruta, quitar) {
  const raiz = win.expandir("%LOCALAPPDATA%\\trama");
  if (!path.win32.isAbsolute(raiz) || raiz.includes("%") || (await win.tipo(ruta)) !== "archivo") return "ausente";
  const texto = await fs.readFile(ruta, "utf8");
  const ajustes = JSON.parse(texto.replace(/^\uFEFF/, ""));
  if (!sacarHooks(ajustes, raiz)) return "ausente";
  if (!quitar) return "presente";

  // Nunca truncar el archivo compartido ni pisar una edición mientras se preparaba el reemplazo.
  const temporal = ruta + "." + randomUUID() + ".tmp";
  try {
    await fs.writeFile(temporal, JSON.stringify(ajustes, null, 2) + "\n", { flag: "wx", mode: 0o600 });
    if ((await fs.readFile(ruta, "utf8")) !== texto) return "error";
    await fs.rename(temporal, ruta);
    return "quitado";
  } finally {
    await fs.rm(temporal, { force: true });
  }
}

// Claude comparte sus rutas con la persona. Se comprueban al armar el plan y de nuevo
// al ejecutar sólo los ids confirmados. Nunca se pasa settings.json a win.borrar.
function crearLimpiezaNativa(deps) {
  const entradas = deps.entradas ?? ENTRADAS_NATIVO;
  const especiales = entradas.filter((e) => e.revisar);
  const comun = crearLimpieza({ ...deps, entradas: entradas.filter((e) => !e.revisar) });

  async function revisar(e, quitar) {
    const ruta = deps.win.expandir(e.ruta);
    if (!path.win32.isAbsolute(ruta) || ruta.includes("%")) return "ajeno";
    try {
      return await e.revisar(deps.win, ruta, quitar);
    } catch {
      return "error";
    }
  }

  async function planificar(opciones) {
    const plan = await comun.planificar(opciones);
    if (plan.modo === "desinstalar") {
      for (const e of especiales) {
        const estado = await revisar(e, false);
        if (estado === "ausente") continue;
        const { id, ambito, tipo, ruta, que, grupo } = e;
        const accion = estado === "presente" ? "quitar" : estado === "ajeno" ? "ajeno" : "queda";
        plan.items.push({ id, ambito, tipo, ruta, que, grupo, accion, auto: false });
      }
    }
    return plan;
  }

  async function ejecutar({ modo, ids = [], datos } = {}) {
    const pedidos = especiales.filter((e) => modo === "desinstalar" && ids.includes(e.id));
    const { resultados } = await comun.ejecutar({ modo, ids: ids.filter((id) => !pedidos.some((e) => e.id === id)), datos });
    for (const e of pedidos) resultados.push({ id: e.id, estado: await revisar(e, true) });
    return { resultados };
  }

  return { ...comun, planificar, ejecutar };
}

module.exports = { ENTRADAS_NATIVO, crearLimpiezaNativa };
