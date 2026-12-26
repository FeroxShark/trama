"use strict";
// La carcasa: una ventana que muestra Trama (http://localhost:8791, el motor). El motor corre en Windows, sin WSL ni bash: la
// carcasa lo supervisa como hijo (nativo.js) y queda en la bandeja al cerrar la ventana; arranca con la sesión por la clave Run
// (--segundo-plano: sin ventana). Si el motor no está, el asistente de primer arranque (src/ui/, pasos en pasos-nativo.js) deja
// todo listo y sólo entonces carga la página; acá sólo se conecta con Windows. Todo lo que la página le pide al main sale del
// contrato único de canales (app/electron/canales/contrato.ts, vía canales.json): ver ventana.js.

const { app, BrowserWindow, ipcMain, session, shell, Menu, Tray, dialog, clipboard, Notification, nativeImage, powerMonitor, nativeTheme } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { ErrorPaso, esPropio, sinConsulta } = require("./pasos-comun");
const { entornoWindows } = require("./entorno-windows");
const { armarCorrector } = require("./corrector");
const { crearGuardiaFoco } = require("./foco");
const { iniciarActualizador } = require("./actualizar");
const { opcionesTitulo, overlayDesde } = require("./titulo");
const nativo = require("./nativo");
const vidrio = require("./vidrio");
const { crearAsistenteNativo } = require("./pasos-nativo");
const { crearLimpiezaNativa } = require("./manifiesto-nativo");
const { crearCanalesVentana } = require("./ventana");
const reaparecer = require("./reaparecer");
const { crearAlmacen } = require("./arranque-seguro");
const discoInstalacion = require("./disco-instalacion");
const salud = require("./salud-eventos");
const { elegirIdioma, idiomaGuardado } = require("./idioma");
const { ENLACES } = require("./ui/enlaces");
const { traductor } = require("./ui/textos");
const { atenderSenales, crearVersionAnterior, fsCrudo, instalacionDe, lanzarRestauracion } = require("./version-anterior");

// TRAMA_CAPTURA=<png> (sólo para la prueba de arranque sin Windows): offscreen, foto a los 4 s y sale.
const CAPTURA = process.env.TRAMA_CAPTURA || "";

const COLOR_FONDO = "#0a0a0a";
const ENLACES_OK = new Set([...Object.values(ENLACES), "https://ollama.com"]);
// Lo mismo que CHANGELOG de app/electron/actualizacion.ts (la página de Trama lo abre por "claude:changelog").
const CHANGELOG = "https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md";
// Los textos del menú de la bandeja: la página los manda ya traducidos (bandeja:textos); hasta que llegan van los de ui/textos.js.
let textosBandeja = null;

// El desinstalador de Windows (build/installer.nsh) nos llama con --desinstalar: quita lo que Trama dejó fuera de su
// carpeta, sin ventana y sin candado de instancia única. Su userData va a una carpeta temporal para no recrear ni
// trabar %APPDATA%\Trama-nativo, que es justo una de las cosas que se pregunta si borrar.
const DESINSTALAR = process.argv.includes("--desinstalar");
// ¿Esta es la Trama de verdad (la que tiene el candado de instancia única)? Una segunda que se cierra sola no cuenta como un arranque.
let esLaPrimera = false;
// El AppUserModelId es el appId de electron-builder*.yml (con ése crea el instalador el atajo de Inicio): así la barra de
// tareas y las notificaciones son de Trama y no de Electron. Lo prueba tests/identidad.test.js.
app.setAppUserModelId("app.trama.windows");
// El árbol del Trama que trae el instalador (node.exe, app compilada, bin\*.cmd); en desarrollo, windows/payload-nativo/.
const dirPayloadNativo = () => (app.isPackaged ? path.join(process.resourcesPath, "payload-nativo") : path.join(__dirname, "..", "payload-nativo"));
// La carpeta de verdad (antes de moverla): ahí viven estado.json y carcasa.log. Es %APPDATA%\Trama-nativo y no la de siempre de
// Electron (%APPDATA%\Trama): esa es de la Trama vieja (su cuentas.json y sus cuentas, que `cuentas importar-perfiles` sólo lee y
// copia) y ni el asistente, ni Electron (cachés), ni el desinstalador tienen que pisarla.
const USERDATA = path.join(app.getPath("appData"), "Trama-nativo");
if (DESINSTALAR) app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "trama-desinstalar-")));
else {
  app.setPath("userData", USERDATA);
  if (!app.requestSingleInstanceLock()) app.quit();
  else esLaPrimera = true;
}

const SEGUNDO_PLANO = process.argv.includes(nativo.SEGUNDO_PLANO);

// Volver como estaba tras un reinicio pedido (reaparecer.js).
const REAPARECER = path.join(USERDATA, "reaparecer.json");
// «Reiniciar la ventana» (ventana.js): el `before-quit` que sigue anota.
let porReiniciar = false;
// La ventana que vuelve no tenía el foco; y si volvió con otra versión, lo dice una vez.
let sinFoco = false;
let avisarActualizada = false;
function anotarReaparicion() {
  if (DESINSTALAR || CAPTURA || !esLaPrimera) return;
  const hay = !!ventana && !ventana.isDestroyed();
  reaparecer.anotar(REAPARECER, { visible: hay && ventana.isVisible(), foco: hay && ventana.isFocused(), version: app.getVersion() });
}

let ventana = null;
// La ventana actual se creó con el material acrílico (vidrio.js).
let acrilico = false;
let bandeja = null;
let saliendo = false;
let enMotor = false;
let ocupado = null;
let ultimaActualizacion = null;
let ultimaEspera = null;

const carpetaEstado = () => USERDATA;
const rutaLog = () => path.join(carpetaEstado(), "carcasa.log");
function log(m) {
  if (DESINSTALAR) return; // carcasa.log volvería a crear Trama-nativo después de «Borrarlos».
  try {
    fs.mkdirSync(carpetaEstado(), { recursive: true });
    fs.appendFileSync(rutaLog(), `${new Date().toISOString()} ${m}\n`);
  } catch {}
}

const store = {
  cargar() {
    try {
      return JSON.parse(fs.readFileSync(path.join(carpetaEstado(), "estado.json"), "utf8"));
    } catch {
      return {};
    }
  },
  guardar(o) {
    fs.mkdirSync(carpetaEstado(), { recursive: true });
    fs.writeFileSync(path.join(carpetaEstado(), "estado.json"), JSON.stringify(o, null, 2));
  },
};

// El árbol que trae el instalador (motor/ + app/); en desarrollo, windows/payload/.
const dirPayload = () => (app.isPackaged ? path.join(process.resourcesPath, "payload") : path.join(__dirname, "..", "payload"));
function versionPayload(dir = dirPayload()) {
  try {
    return fs.readFileSync(path.join(dir, ".version"), "utf8").trim() || null;
  } catch {
    return null;
  }
}

const guardiaFoco = crearGuardiaFoco();

const rutasNativas = nativo.rutasNativas();

// Se mira en cada texto: la persona puede elegir otro idioma en Trama con la carcasa andando. `getLocale` vale desde `ready`.
const idioma = () => elegirIdioma({ guardado: idiomaGuardado(rutasNativas.preferencias), sistema: app.getLocale() });
const t = (clave, vars) => traductor(idioma())(clave, vars);
const supervisor = nativo.crearSupervisor({
  lanzar: nativo.lanzarMotor(rutasNativas),
  chequear: nativo.chequearRpc({ token: () => nativo.leerToken(rutasNativas.token) }),
  matar: nativo.matarArbol,
  pidAdoptado: () => {
    try {
      return Number(JSON.parse(fs.readFileSync(rutasNativas.dueno, "utf8")).pid);
    } catch {
      return null;
    }
  },
  log: (m) => log(`motor: ${m}`),
});

// La limpieza sólo ve el lado de Windows (manifiesto-nativo.js), con el PATH de usuario.
const limpieza = crearLimpiezaNativa({ win: { ...entornoWindows(), path: nativo.pathUsuario(process.env, t) }, estado: store, version: app.getVersion() });

const disco = {
  existe: (r) => fs.existsSync(r),
  leer: (r) => {
    try {
      return fs.readFileSync(r, "utf8");
    } catch {
      return null;
    }
  },
  escribir: (r, t) => (fs.mkdirSync(path.dirname(r), { recursive: true }), fs.writeFileSync(r, t)),
  unir: (...p) => path.join(...p),
  // Sólo se pisan los archivos del payload; lo ajeno y lo bloqueado no frenan nada: ver disco-instalacion.js.
  medir: (de) => discoInstalacion.medir(de, fsCrudo()),
  instalarCarpeta: (de, a, marca, o) => discoInstalacion.instalarCarpeta(de, a, { ...o, marca, fs: fsCrudo() }),
};

const asistente = crearAsistenteNativo({
  rutas: rutasNativas,
  payload: { get dir() { return dirPayloadNativo(); }, get version() { return versionPayload(dirPayloadNativo()); } },
  disco,
  correrCli: nativo.correrCli(rutasNativas),
  pathUsuario: nativo.pathUsuario(process.env, t),
  arranque: nativo.arranqueSesion(undefined, t),
  supervisor,
  abrirConsola: nativo.abrirConsolaNativa(rutasNativas),
  fetch: (...a) => fetch(...a),
  estado: store,
  exe: process.platform === "win32" && app.isPackaged ? process.execPath : null,
  version: app.getVersion(),
  log,
  t,
});

function enviar(canal, dato) {
  if (ventana && !ventana.isDestroyed()) ventana.webContents.send(canal, dato);
}

function mostrarAsistente() {
  enMotor = false;
  return ventana.loadFile(path.join(__dirname, "ui", "index.html"), { query: { idioma: idioma() } });
}

let limpiezaProgramada = false;
function cargarMotor(url) {
  enMotor = true;
  versionAnterior.darTiempo();
  // Una vez por arranque, con la ventana ya andando: lo que esta versión dejó de usar y es seguro de quitar solo.
  if (!limpiezaProgramada) {
    limpiezaProgramada = true;
    setTimeout(() => limpieza.despuesDeActualizar().then((r) => r.hecho && log(`limpieza tras actualizar: ${JSON.stringify(r)}`), (e) => log(`limpieza tras actualizar: ${e.message}`)), 20000).unref?.();
  }
  return ventana.loadURL(url).catch((e) => {
    // Sin la query: trae el código para entrar (el mensaje de Electron repite la dirección entera).
    log(`no pude cargar ${sinConsulta(url)}: ${e.code || "sin código"}`);
    return mostrarAsistente();
  });
}

// Windows no deja a una app robar el foco; subirla un instante «siempre encima» sí la trae al frente.
// Sirve cuando otra app (por ejemplo, una ventana de bienvenida ajena) la tapó. Trama no arranca ningún programa por su cuenta.
function traerAlFrente() {
  if (!ventana || ventana.isDestroyed() || enMotor || !guardiaFoco.puedeTraer()) return;
  if (ventana.isMinimized()) ventana.restore();
  ventana.setAlwaysOnTop(true);
  ventana.show();
  ventana.focus();
  ventana.setAlwaysOnTop(false);
}

// Un pedido a la vez: si la ventana pide dos veces, la segunda espera la misma respuesta.
function correrAsistente() {
  if (!ocupado) {
    ocupado = asistente
      .avanzar((e) => {
        versionAnterior.darTiempo();
        enviar("asistente:evento", e);
      })
      .then(
        (r) => {
          if (r.listo) {
            cargarMotor(r.url);
            return { listo: true };
          }
          versionAnterior.pausar();
          // Al llegar a algo que espera a la persona (o cambiar lo que se ve), el asistente pasa al frente;
          // el sondeo que repite lo mismo cada pocos segundos no vuelve a robar el foco.
          const marca = `${r.espera}:${r.info?.detectado ?? ""}`;
          if (marca !== ultimaEspera) traerAlFrente();
          ultimaEspera = marca;
          return r;
        },
        (e) => {
          traerAlFrente();
          log(`${e.paso || "?"}: ${e.message}\n${e.detalle || e.stack || ""}`);
          return { error: { paso: e.paso || null, mensaje: e instanceof ErrorPaso ? e.message : t("error.inesperado", { motivo: e.message }), detalle: e.detalle || "" } };
        },
      )
      .finally(() => {
        ocupado = null;
      });
  }
  return ocupado;
}

// El aviso de versión nueva dentro de la página de Trama: una pastilla chica abajo a la izquierda.
const AVISO_JS = (version) => `(() => {
  if (document.getElementById("trama-carcasa-aviso") || !window.carcasa) return;
  const d = document.createElement("div");
  d.id = "trama-carcasa-aviso";
  d.style.cssText = "position:fixed;left:12px;bottom:12px;z-index:2147483647;display:flex;gap:10px;align-items:center;padding:6px 8px 6px 12px;background:#171717;color:#e5e5e5;border:1px solid #333;border-radius:999px;font:12px system-ui,sans-serif";
  const s = document.createElement("span"); s.textContent = ${JSON.stringify(t("actualizacion.lista", { version }))};
  const b = document.createElement("button"); b.textContent = ${JSON.stringify(t("actualizacion.reiniciar"))};
  b.style.cssText = "all:unset;cursor:pointer;padding:3px 10px;border-radius:999px;background:#fafafa;color:#0a0a0a;font-weight:500";
  b.onclick = () => window.carcasa.reiniciarParaActualizar();
  d.append(s, b); document.body.append(d);
})()`;

// El aviso corto de «Trama se actualizó», al volver a la vista; se va solo.
const VOLVIO_JS = () => `(() => {
  const d = document.createElement("div");
  d.setAttribute("role", "status");
  d.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:16px;z-index:2147483647;padding:8px 14px;background:#171717;color:#e5e5e5;border:1px solid #333;border-radius:10px;font:13px system-ui,sans-serif;pointer-events:none";
  d.textContent = ${JSON.stringify(t("actualizacion.volvio"))};
  document.body.append(d); setTimeout(() => d.remove(), 8000);
})()`;

const actualizador = { instalar() {}, buscar: async () => {}, refrescar: async () => {}, bajada: () => false };

// Los pedidos de la página (Ajustes) sólo valen si vienen del asistente o de la Trama de localhost.
const deConfianza = (e) => {
  return esPropio(e?.senderFrame?.url);
};
const protegido = (fn) => (e, ...a) => (deConfianza(e) ? fn(...a) : Promise.reject(new Error("No autorizado")));
const textoError = (e) => ({ error: e instanceof Error ? e.message : String(e), detalle: e?.detalle || "" });

// Actualizar seguro (arranque-seguro.js, version-anterior.js): cuenta si esta versión llega a «ventana lista» y, si una recién instalada
// no arranca bien, vuelve a la carpeta que se guardó antes de instalarla. Sólo en el .exe instalado; en desarrollo no hace nada.
const versionAnterior = crearVersionAnterior({
  almacen: crearAlmacen(path.join(USERDATA, "arranque.json")),
  version: app.getVersion(),
  inst: DESINSTALAR || CAPTURA || !esLaPrimera ? null : instalacionDe({ empaquetada: app.isPackaged, execPath: process.execPath }),
  base: path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "trama", "anterior"),
  // La restauración la hace un guion suelto cuando esta Trama ya salió (el .exe que corre tiene sus archivos abiertos).
  restaurar: (inst, c) => lanzarRestauracion({ origen: c.ruta, destino: inst.dir, exe: inst.exe, pid: process.pid, args: process.argv.slice(1) }),
  // Se baja el motor y se sale sin esperar a nadie (before-quit pediría confirmaciones y no es un cierre del usuario).
  salir: () => {
    anotarReaparicion();
    saliendo = true;
    return supervisor.parar().finally(() => app.exit(0));
  },
  log,
  // La vuelta a una versión anterior queda en el archivo de salud que lee el canal `salud:eventos` del motor.
  anotarSalud: (e) => salud.anotar(salud.archivoSalud(rutasNativas), e),
});

// La página de Trama avisa que dibujó (app/src/avisar-dibujada.ts, por preload.js): recién ahí la versión es buena. Una sola vez.
let paginaDibujada = false;
ipcMain.on("pagina:dibujada", (e) => {
  if (paginaDibujada || !ventana || ventana.isDestroyed() || e.sender !== ventana.webContents) return;
  paginaDibujada = true;
  void versionAnterior.alVentanaLista();
});

// Lo de la pantalla de la PC (ventana.js): la página lo pide por window.carcasa.ventana (preload.js), no al motor, que lo rechaza por red.
const canalesVentana = crearCanalesVentana({
  electron: { app, BrowserWindow, dialog, clipboard, shell, Notification, nativeImage },
  changelog: CHANGELOG,
  // Cuántos líderes responden, preguntado al motor (`lider:ocupados`); sin respuesta, `null` y la salida no se frena.
  ocupados: async () => {
    const r = await nativo.llamarRpc({ canal: "lider:ocupados", token: () => nativo.leerToken(rutasNativas.token), timeoutMs: 3000 })();
    return r.ok ? (r.valor ?? null) : null;
  },
  bandeja: {
    textos(t) {
      textosBandeja = t;
      bandeja?.setContextMenu(menuBandeja());
    },
    espera(e) {
      bandeja?.setToolTip(e.n > 0 ? e.texto : "Trama");
    },
  },
  abrirLogin(id) {
    return nativo.abrirConsolaNativa(rutasNativas)(`cuentas login ${id}`);
  },
  abrirLimiteReset() {
    return nativo.abrirConsolaNativa(rutasNativas)("claude /limit-reset").then(() => ({ ok: true }));
  },
  versionAnterior,
  antesDeReiniciar: () => (porReiniciar = true),
  // Tocó la notificación de un líder: la ventana se trae y la página abre esa conversación.
  abrirAviso(sid) {
    mostrarVentana();
    enviar("espera:abrir", sid);
  },
  log,
});
for (const [canal, fn] of Object.entries(canalesVentana)) {
  ipcMain.handle(canal, (e, ...a) => (deConfianza(e) ? fn(e, ...a) : Promise.reject(new Error("No autorizado"))));
}

// ---- --desinstalar: lo único que hace este modo ----
// En modo nativo el motor (node.exe, de la carcasa que quedó en la bandeja) tiene abiertos los archivos que se van a borrar:
// se lo baja primero, con todo lo que lanzó. Su pid está en `dueno` (motor.ts).
async function bajarMotorNativo() {
  try {
    const pid = Number(JSON.parse(fs.readFileSync(rutasNativas.dueno, "utf8")).pid);
    if (Number.isInteger(pid) && pid > 0) await nativo.matarArbol(pid);
  } catch {}
}

async function desinstalar() {
  await bajarMotorNativo();
  const lista = (items) => items.map((i) => `• ${t(`que.${i.id}`)}`).join("\n");
  const preguntar = (opts) => dialog.showMessageBox({ type: "question", noLink: true, defaultId: 0, cancelId: 0, title: t("quitar.titulo"), ...opts });
  let plan;
  try {
    plan = await limpieza.planificar({ modo: "desinstalar" });
  } catch (e) {
    log(`desinstalar: ${e.message}\n${e.detalle || ""}`);
    return;
  }
  const quitar = plan.items.filter((i) => i.accion === "quitar");
  const ids = [];
  if (quitar.length) {
    const r = await preguntar({
      message: t("quitar.fuera"),
      detail: t("quitar.fueraDetalle", { lista: lista(quitar) }),
      buttons: [t("quitar.todo"), t("quitar.dejarlo")],
      cancelId: 1,
    });
    if (r.response === 0) ids.push(...quitar.map((i) => i.id));
  }
  const datos = plan.items.filter((i) => i.accion === "datos");
  const borrarDatos = [];
  if (datos.length) {
    const r = await preguntar({
      message: t("quitar.datos"),
      detail: t("quitar.datosDetalle", { lista: lista(datos) }),
      buttons: [t("quitar.conservar"), t("quitar.borrar")],
      cancelId: 0,
    });
    if (r.response === 1) borrarDatos.push(...datos.map((i) => i.id));
  }
  if (ids.length || borrarDatos.length) {
    try {
      const { resultados } = await limpieza.ejecutar({ modo: "desinstalar", ids, datos: borrarDatos });
      log(`desinstalar: ${JSON.stringify(resultados)}`);
    } catch (e) {
      log(`desinstalar: ${e.message}\n${e.detalle || ""}`);
    }
  }
  const quedan = plan.items.filter((i) => i.accion === "queda");
  if (quedan.length) {
    await dialog.showMessageBox({
      type: "info",
      noLink: true,
      title: t("quitar.titulo"),
      message: t("quitar.queda"),
      detail: lista(quedan),
    });
  }
}

function arrancar() {
  Menu.setApplicationMenu(null);
  // Corrector en español e inglés (Chromium trae sólo el idioma del sistema); el interruptor de Ajustes sólo apaga el subrayado.
  armarCorrector(session.defaultSession);
  // El material se decide al crear la ventana: el ajuste «se aplica al reiniciar».
  const guardadas = vidrio.leerPreferencias(rutasNativas.preferencias);
  const estado = CAPTURA
    ? "sin"
    : vidrio.estadoVidrio({ plataforma: process.platform, compilacion: vidrio.compilacionDe(os.release()), efectos: !nativeTheme.prefersReducedTransparency, ajuste: guardadas.vidrio });
  acrilico = estado === "si";
  if (acrilico) nativeTheme.themeSource = vidrio.modoGuardado(guardadas);
  ventana = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 720,
    minHeight: 520,
    show: false,
    ...vidrio.opcionesVidrio(acrilico, COLOR_FONDO),
    title: "Trama",
    icon: path.join(__dirname, "..", "build", "icon.png"),
    ...opcionesTitulo(),
    webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: !!CAPTURA, additionalArguments: [`--trama-vidrio=${estado}`] },
  });
  // La página del motor trae su propio <title> (app/index.html): la ventana se llama Trama aunque la página diga otra cosa.
  ventana.webContents.on("page-title-updated", (e) => e.preventDefault());
  ventana.once("ready-to-show", () => {
    if (sinFoco) ventana.showInactive();
    else ventana.show();
    sinFoco = false;
  });
  ventana.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  ventana.webContents.on("will-navigate", (e, url) => {
    if (!esPropio(url)) {
      e.preventDefault();
      if (/^https?:\/\//.test(url)) shell.openExternal(url);
    }
  });
  ventana.webContents.on("did-fail-load", (_e, _c, desc, url, principal) => {
    if (principal && enMotor && esPropio(url) && !url.startsWith("file:")) {
      log(`falló la carga de ${sinConsulta(url)}: ${desc}`);
      mostrarAsistente();
    }
  });
  // Actualizar seguro: cargar destraba la copia del payload; la versión es buena recién con el aviso «pagina:dibujada».
  ventana.webContents.once("did-finish-load", () => versionAnterior.alVentanaCargada());
  ventana.webContents.on("did-finish-load", () => {
    if (enMotor && avisarActualizada) {
      avisarActualizada = false;
      ventana.webContents.executeJavaScript(VOLVIO_JS()).catch(() => {});
    }
    if (enMotor && ultimaActualizacion?.fase === "lista") ventana.webContents.executeJavaScript(AVISO_JS(ultimaActualizacion.version)).catch(() => {});
  });
  // Al enfocar la ventana se pregunta a GitHub de nuevo (con un mínimo entre preguntas: ver actualizar.js).
  ventana.on("focus", () => {
    guardiaFoco.volvio();
    void actualizador.refrescar();
  });
  // Cerrar la ventana la esconde (el motor y sus líderes siguen; se sale desde la bandeja).
  ventana.on("close", (e) => {
    if (!saliendo && !CAPTURA) {
      e.preventDefault();
      ventana.hide();
    }
  });
  ventana.on("closed", () => (ventana = null));
  if (CAPTURA) {
    ventana.setContentSize(1180, 760);
    setTimeout(async () => {
      fs.writeFileSync(CAPTURA, (await ventana.webContents.capturePage()).toPNG());
      app.exit(0);
    }, 4000);
  }
  mostrarAsistente();
}

// La página pide los símbolos del tema que pintó: los botones nativos siguen al tema.
ipcMain.handle("ventana:titulo", (e, t) => {
  const v = BrowserWindow.fromWebContents(e.sender);
  if (v && !v.isDestroyed() && process.platform === "win32") v.setTitleBarOverlay(overlayDesde(t?.simbolo));
  if (acrilico) nativeTheme.themeSource = vidrio.modoPintado(t);
});
ipcMain.handle("asistente:pasos", () => asistente.PASOS);
ipcMain.handle("asistente:avanzar", protegido(() => versionAnterior.esperarLista().then(correrAsistente)));
ipcMain.handle("asistente:conectar", protegido((proveedor) => (guardiaFoco.consolaAbierta(), asistente.conectar(proveedor)).then(() => ({}), (e) => ({ error: e.message }))));
ipcMain.handle("asistente:saltarLogin", protegido((proveedor) => void asistente.saltarLogin(proveedor)));
ipcMain.handle("asistente:continuarLogin", protegido(() => asistente.continuarLogin().then(() => ({}), (e) => ({ error: e.message }))));
ipcMain.handle("asistente:cuentas", protegido(() => asistente.cuentas().then((c) => c, (e) => ({ error: e.message }))));
ipcMain.handle("asistente:saltarOllama", protegido(() => void asistente.saltarOllama()));
ipcMain.handle("app:abrir", (_e, url) => (ENLACES_OK.has(url) ? shell.openExternal(url) : undefined));
ipcMain.handle("app:version", () => app.getVersion());
ipcMain.handle("actualizar:estado", () => ultimaActualizacion);
ipcMain.handle("actualizar:instalar", protegido(() => actualizador.instalar()));
ipcMain.handle("actualizar:buscar", protegido(() => actualizador.buscar()));
// Quitar restos de versiones anteriores (Ajustes > Acerca de): primero el plan, la persona confirma, después se quita.
ipcMain.handle("restos:plan", protegido(() => limpieza.planificar({ modo: "restos" }).catch(textoError)));
ipcMain.handle("restos:quitar", protegido((ids) => limpieza.ejecutar({ modo: "restos", ids: Array.isArray(ids) ? ids.map(String) : [] }).catch(textoError)));

function mostrarVentana() {
  if (!ventana) return arrancar();
  if (ventana.isMinimized()) ventana.restore();
  ventana.show();
  ventana.focus();
}

// El ícono de la bandeja es lo que queda cuando la ventana está cerrada (o arrancó con la sesión, sin ventana).
function menuBandeja() {
  return Menu.buildFromTemplate([
    { label: textosBandeja?.abrir ?? t("bandeja.abrir"), click: () => mostrarVentana() },
    { type: "separator" },
    { label: textosBandeja?.cerrar ?? t("bandeja.cerrar"), click: () => app.quit() },
  ]);
}
function crearBandeja() {
  if (bandeja) return;
  bandeja = new Tray(path.join(__dirname, "..", "build", "icon.png"));
  bandeja.setToolTip("Trama");
  bandeja.setContextMenu(menuBandeja());
  bandeja.on("click", () => mostrarVentana());
}

// Una segunda instancia que llega antes de que el arranque termine (antes de `ready`, o mientras se decide si se vuelve a la versión
// anterior) no puede abrir la ventana ya: `session` todavía no existe. Se anota y se abre al terminar el arranque.
let arranqueListo = false;
let ventanaPedida = false;
app.on("second-instance", () => (arranqueListo ? mostrarVentana() : (ventanaPedida = true)));
app.on("before-quit", (e) => {
  if (saliendo) return;
  versionAnterior.alSalir("before-quit");
  // Sólo de una actualización o un reinicio: «Salir» de la bandeja no anota nada.
  if (porReiniciar || ultimaActualizacion?.fase === "instalando") anotarReaparicion();
  // Se baja el motor antes de salir (sin systemd, nadie más lo haría): una sola vez, y después se sale de verdad.
  saliendo = true;
  e.preventDefault();
  // Si hay una versión nueva bajada, electron-updater la instala al salir: antes se guarda la que corre (si no se guardó ya).
  const guardar = actualizador.bajada() ? versionAnterior.guardarAntes() : Promise.resolve();
  Promise.all([supervisor.parar(), guardar]).finally(() => app.quit());
});

// Sin este oyente Electron saldría al cerrar la última ventana: acá cerrar la ventana la esconde y el motor sigue (se sale desde la bandeja).
app.on("window-all-closed", () => {});

app.whenReady().then(async () => {
  if (DESINSTALAR) {
    try {
      await desinstalar();
    } finally {
      app.exit(0);
    }
    return;
  }
  // Una señal (Ctrl+C, la consola que se cierra) es una salida a propósito, no «se cerró sola»: se anota antes de `alArrancar`.
  // `app.quit` pasa por before-quit, que baja el motor.
  atenderSenales(process, (s) => versionAnterior.alSalir(s), () => app.quit());
  // Una versión recién instalada que ya se cerró sola dos veces no abre nada: vuelve a la anterior y esta Trama se va.
  if (await versionAnterior.alArrancar()) return;
  crearBandeja();
  // Con la sesión (clave Run): sin ventana, sólo el motor, y sólo si ya quedó instalado (si no, espera a que abran Trama).
  const vuelta = esLaPrimera && !CAPTURA ? reaparecer.gastar(REAPARECER) : null;
  if (vuelta?.visible) {
    sinFoco = !vuelta.foco;
    avisarActualizada = !!vuelta.version && vuelta.version !== app.getVersion();
  }
  // Lo anotado al irse manda sobre cómo se arrancó (el instalador relanza sin `--segundo-plano`).
  if (vuelta ? !vuelta.visible : SEGUNDO_PLANO) {
    // Sin ventana que esperar: la carcasa en la bandeja es lo que hay. Se anota antes de copiar nada (ver esperarLista).
    void versionAnterior.alVentanaLista();
    void asistente.arrancarSoloMotor().catch((e) => log(`segundo plano: ${e.message}`));
  } else arrancar();
  arranqueListo = true;
  if (ventanaPedida) mostrarVentana();
  const u = iniciarActualizador({
    app,
    recursos: process.resourcesPath,
    canal: "nativo",
    onEstado: (e) => {
      ultimaActualizacion = e;
      enviar("actualizar:cambio", e);
      if (enMotor && ventana && e.fase === "lista") ventana.webContents.executeJavaScript(AVISO_JS(e.version)).catch(() => {});
    },
    // La que corre se guarda mientras se baja la nueva, y el reinicio se ofrece con la copia hecha (Actualizar seguro).
    antesDeLista: () => versionAnterior.guardarAntes(),
    rechazada: () => versionAnterior.rechazada(),
    log,
  });
  // La copia ya está hecha: esto sólo la rehace si antes falló, y mientras tanto ya se dice «instalando».
  actualizador.instalar = () => u.instalar(() => versionAnterior.guardarAntes());
  actualizador.buscar = u.buscar;
  actualizador.refrescar = u.refrescar;
  actualizador.bajada = u.bajada;
  // Al volver de la suspensión se pregunta de nuevo (el ciclo de 2 min y el reintento de la red cubren el resto).
  powerMonitor.on("resume", () => void actualizador.refrescar());
  setTimeout(() => u.buscar(), 4000);
});
