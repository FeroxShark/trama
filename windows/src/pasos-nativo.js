"use strict";
// El asistente de primer arranque del Trama nativo de Windows (sin WSL ni bash), sin Electron: cada
// paso sabe `comprobar()` y `hacer()`, todo lo de afuera entra por `deps` y el asistente mira el sistema en vez de recordar
// por dónde iba (retoma solo tras un cierre a la mitad o una actualización).
//   instalar  el payload del instalador (node.exe, la app compilada, los hooks .mjs, bin\*.cmd) copiado a %LOCALAPPDATA%\trama,
//             y `instalar-nativo` (los hooks en ~/.claude/settings.json, la skill, las plantillas, el registry)
//   sistema   bin\ en el PATH del usuario y la clave Run (Trama arranca con la sesión, en segundo plano)
//   login     Claude, Gemini o ChatGPT con sesión: con una alcanza (o «lo hago después»)
//   ollama    opcional; en Windows el localhost es el mismo
//   motor     el supervisor (nativo.js) lo lanza y espera a que conteste por /rpc

const { createHash, randomBytes } = require("node:crypto");
const { ErrorPaso, parsearEstado, ultimasLineas, OLLAMA_URL } = require("./pasos-comun");
const { BLOQUEOS } = require("./disco-instalacion");

// Latidos de la copia, cada 20 s: 4 minutos, más que los topes de los dos programas que se esperan (2 + 1).
const LATIDOS_MAX = 12;
const { MOTOR_URL_NATIVO, comandoArranque } = require("./nativo");
const { traductor } = require("./ui/textos");

// El título de cada paso lo pone la pantalla (`paso.<id>` en ui/textos.js).
const PASOS_NATIVO = [
  { id: "instalar", nativo: true },
  { id: "sistema", nativo: true },
  { id: "login", nativo: true },
  { id: "ollama", nativo: true },
  { id: "motor", nativo: true },
];

// Lo que se copia del payload a la carpeta de Trama (archivo por archivo: lo ajeno que haya adentro no se toca).
const CARPETAS_PAYLOAD = ["node", "app", "bin"];
// Lo que dice la marca de lo instalado mientras se copia encima de una versión anterior: si se corta (o la carcasa vuelve a la versión de
// antes), ninguna versión toma esa mezcla por la suya y el próximo arranque copia todo de nuevo.
const A_MEDIAS = "a-medias";

function crearAsistenteNativo(deps) {
  const {
    rutas, // rutasNativas() de nativo.js
    payload, // {dir, version}: el payload-nativo que trae el instalador
    disco, // {existe(r), leer(r) → string|null, escribir(r, t), medir(de) → Promise<{archivos, bytes}>,
    //  instalarCarpeta(de, a, marca, {medida, alAvanzar(bytes)}) → Promise<{apartados, sinReemplazar}>, unir(...partes)}
    correrCli, // (nombre, args) → {code, stdout, stderr}: node.exe <app>\dist-electron\cli\<nombre>.js
    pathUsuario, // {tiene(c), agregar(c)}
    arranque, // {leer() → string|null, registrar(cmd)}
    supervisor, // crearSupervisor() de nativo.js
    abrirConsola, // (programa)
    fetch,
    estado: store, // {cargar(), guardar(obj)}
    exe = null, // el Trama.exe instalado (sin él, en desarrollo, no se toca la clave Run)
    version = null,
    log = () => {},
    t = traductor("es"), // (clave, vars) → el texto en el idioma de la persona (ui/textos.js)
  } = deps;

  const guardado = () => ({ ...(store.cargar() || {}) });
  const guardar = (cambios) => store.guardar({ ...guardado(), ...cambios });

  async function estadoTrama() {
    const r = await correrCli("trama-estado", ["--json"], { timeoutMs: 30000 });
    if (r.code !== 0 && !String(r.stdout).includes("{")) throw new ErrorPaso("login", t("falla.estado"), ultimasLineas(r.stderr || r.stdout));
    return parsearEstado(r.stdout, t);
  }

  // `trama-estado` no dice nada de ChatGPT y el motor (que sí lo sabe) todavía no corre: sale de `cuentas --json`, que sólo lista la
  // cuenta de siempre de ChatGPT si encuentra `codex`. Si no se pudo saber, queda como no instalado y no frena a las otras dos.
  async function estadoCodex() {
    try {
      const r = await correrCli("cuentas", ["--json"], { timeoutMs: 30000 });
      const c = JSON.parse(String(r.stdout)).cuentas.find((x) => x.id === "chatgpt");
      return { instalado: !!c, logueado: c?.logueado === true };
    } catch (e) {
      log(`cuentas --json: ${e.message}`);
      return { instalado: false, logueado: false };
    }
  }

  // ---------- instalar ----------
  /** «Se importaron N cuentas de tu Trama anterior» (una cuenta: «Se importó 1 cuenta…»). */
  const textoImportadas = (n) => (n === 1 ? t("linea.importada") : t("linea.importadas", { n }));

  // Una sola vez: `cuentas importar-perfiles` copia (nunca mueve) las cuentas de Claude de una Trama vieja (perfiles_claude\) y no hace
  // nada si esa carpeta no existe. Si falla no frena la instalación y se reintenta en la próxima; el resultado queda en el estado
  // (`cuentasImportadas`) para que la pantalla de cuentas lo muestre. Nunca se loguea más que el conteo: las credenciales no se leen acá.
  async function importarCuentasViejas(emit) {
    if (guardado().cuentasImportadas) return;
    let n = null;
    try {
      const r = await correrCli("cuentas", ["importar-perfiles", "--json"], { timeoutMs: 60000 });
      const m = r.code === 0 ? /\{[^{}]*"importadas"\s*:\s*(\d+)[^{}]*\}/.exec(String(r.stdout)) : null;
      if (m) n = Number(m[1]);
      else log(`cuentas importar-perfiles terminó con ${r.code}`);
    } catch (e) {
      log(`cuentas importar-perfiles: ${e.message}`);
    }
    if (n === null) return;
    guardar({ cuentasImportadas: { n, fecha: new Date().toISOString() } });
    if (n > 0) emit({ tipo: "linea", texto: textoImportadas(n) });
  }

  const instalado = () => (disco.leer(rutas.marca) || "").trim();
  // Una copia a la vez: mientras corre se atienden otros pedidos (el arranque en segundo plano copia y la persona abre la ventana). El
  // segundo que la pide espera la misma y ve el mismo avance.
  let instalando = null;
  const mirando = new Set();
  const pasoInstalar = {
    async comprobar() {
      const hay = disco.existe(rutas.node) && disco.existe(rutas.motor);
      const al_dia = !payload.version || instalado() === payload.version;
      return { ok: hay && al_dia, actualizacion: (hay || instalado() === A_MEDIAS) && !al_dia };
    },
    hacer(emit) {
      mirando.add(emit);
      instalando ??= pasoInstalar.copiar((e) => mirando.forEach((f) => f(e))).finally(() => {
        instalando = null;
        mirando.clear();
      });
      return instalando;
    },
    async copiar(emit) {
      if (!payload.version || !disco.existe(payload.dir)) throw new ErrorPaso("instalar", t("falla.sinArchivos"), t("falla.faltaRuta", { ruta: payload.dir }));
      // Con el código del disco: con él, version-anterior.js sabe que no es la versión la que está rota.
      const noPude = (a, e) => Object.assign(new ErrorPaso("instalar", t("falla.copiar"), `${a}: ${e.message}`), { code: e.code });
      // El total se sabe antes de empezar: el avance es de bytes copiados, entre las tres carpetas.
      const medidas = new Map();
      let total = 0;
      for (const c of CARPETAS_PAYLOAD) {
        const de = disco.unir(payload.dir, c);
        if (!disco.existe(de)) throw new ErrorPaso("instalar", t("falla.incompleto"), t("falla.faltaRuta", { ruta: de }));
        const m = await disco.medir(de).catch((e) => { throw noPude(de, e); });
        medidas.set(c, m);
        total += m.bytes;
      }
      let hechos = 0;
      let porcentaje = -1;
      const alAvanzar = (bytes) => {
        hechos += bytes;
        const n = total > 0 ? Math.min(100, Math.floor((hechos * 100) / total)) : 100;
        if (n === porcentaje) return;
        porcentaje = n;
        emit({ tipo: "progreso", porcentaje: n });
      };
      // Con el motor andando, node.exe y la app están en uso: se lo para antes de reemplazarlos (el paso motor lo relanza).
      await supervisor.parar();
      // Sólo se toca lo que trae el payload (ver disco-instalacion.js): en esa carpeta hay archivos de otros programas, abiertos o no.
      const marca = Date.now().toString(36);
      const sinReemplazar = [];
      if (instalado()) {
        try {
          disco.escribir(rutas.marca, A_MEDIAS);
        } catch (e) {
          throw noPude(rutas.marca, e);
        }
      }
      for (const c of CARPETAS_PAYLOAD) {
        const de = disco.unir(payload.dir, c);
        const a = disco.unir(rutas.raiz, c);
        emit({ tipo: "linea", texto: t("linea.copiando", { carpeta: c }) });
        let r;
        try {
          r = await disco.instalarCarpeta(de, a, marca, { medida: medidas.get(c), alAvanzar });
        } catch (e) {
          throw noPude(a, e);
        }
        if (r.apartados.length) {
          log(`instalar: ${c}: aparté ${r.apartados.length} archivo(s) en uso`);
          emit({ tipo: "linea", texto: t("linea.enUso", { n: r.apartados.length, carpeta: c }) });
        }
        sinReemplazar.push(...r.sinReemplazar);
      }
      if (sinReemplazar.length) {
        const nombres = sinReemplazar.slice(0, 3).map((x) => x.ruta.split(/[\\/]/).slice(-2).join("\\"));
        const archivos = sinReemplazar.length > 3 ? t("falla.yMas", { archivos: nombres.join(", "), n: sinReemplazar.length - 3 }) : nombres.join(", ");
        const error = new ErrorPaso("instalar", t("falla.reemplazar", { archivos }), sinReemplazar.map((x) => `${x.ruta}: ${x.motivo}`).join("\n"));
        const enUso = sinReemplazar.find((x) => BLOQUEOS.has(x.motivo) || x.motivo === "ENOSPC");
        throw Object.assign(error, { code: enUso?.motivo });
      }
      emit({ tipo: "linea", texto: t("linea.hooks") });
      // Con un latido: en una PC lenta estos dos callan más que el plazo para dar por rota la versión nueva (version-anterior.js).
      // Con tope: si un proceso nieto retiene la salida, el programa no «cierra» nunca, y el plazo tiene que poder vencer.
      let latidos = 0;
      const latido = setInterval(() => (++latidos > LATIDOS_MAX ? clearInterval(latido) : emit({ tipo: "latido" })), 20_000);
      try {
        const r = await correrCli("instalar-nativo", [], { timeoutMs: 120000 });
        for (const l of String(r.stdout).split(/\r?\n/).filter(Boolean)) emit({ tipo: "linea", texto: l });
        if (r.code === -1) throw new ErrorPaso("instalar", t("falla.instalador"), ultimasLineas(r.stderr));
        // Con avisos (un settings.json que no se pudo tocar) se sigue: el motor anda igual; quedan en el registro.
        if (r.code !== 0) log(`instalar-nativo terminó con ${r.code}:\n${ultimasLineas(r.stdout + r.stderr)}`);
        await importarCuentasViejas(emit);
      } finally {
        clearInterval(latido);
      }
      disco.escribir(rutas.marca, payload.version);
      guardar({ instalado: { version, payload: payload.version, fecha: new Date().toISOString(), modo: "nativo" } });
      return {};
    },
  };

  // ---------- sistema: PATH y arranque ----------
  const pasoSistema = {
    async comprobar() {
      const enPath = await pathUsuario.tiene(rutas.bin);
      const conArranque = !exe || (await arranque.leer()) === comandoArranque(exe);
      return { ok: enPath && conArranque, enPath, conArranque };
    },
    async hacer(emit) {
      emit({ tipo: "linea", texto: t("linea.path") });
      await pathUsuario.agregar(rutas.bin);
      if (exe) {
        emit({ tipo: "linea", texto: t("linea.arranque") });
        await arranque.registrar(comandoArranque(exe));
      }
      return {};
    },
  };

  // ---------- login ----------
  const PROVEEDORES_LOGIN = { claude: "claude", gemini: "agy", chatgpt: "codex login" };
  const pasoLogin = {
    async comprobar() {
      const [e, dicho] = await Promise.all([estadoTrama(), estadoCodex()]);
      const g = guardado();
      const saltado = g.loginSaltado || {};
      const claude = { ...e.claude, saltado: !!saltado.claude };
      const agy = { ...e.agy, saltado: !!saltado.gemini };
      const codex = { ...dicho, saltado: !!saltado.chatgpt };
      const resuelto = (p) => p.logueado || p.saltado;
      const algunaConectada = claude.logueado || agy.logueado || codex.logueado;
      // Quien ya había pasado este paso salteando Claude y Gemini, cuando ChatGPT no estaba, no lo ve de nuevo por la tarjeta nueva.
      const pasado = !!g.loginHecho && (algunaConectada || (resuelto(claude) && resuelto(agy)));
      const ok = pasado || [claude, agy, codex].every(resuelto);
      return { ok, claude, agy, codex, puedeContinuar: algunaConectada, nativo: true, cuentasImportadas: (g.cuentasImportadas && g.cuentasImportadas.n) || 0 };
    },
  };

  function saltarLogin(proveedor) {
    if (!Object.hasOwn(PROVEEDORES_LOGIN, proveedor)) throw new Error(t("falla.proveedor", { proveedor }));
    guardar({ loginSaltado: { ...(guardado().loginSaltado || {}), [proveedor]: true } });
  }

  async function continuarLogin() {
    const c = await pasoLogin.comprobar();
    if (!c.puedeContinuar) throw new Error(t("falla.sinCuenta"));
    guardar({ loginHecho: true });
  }

  async function cuentas() {
    const [e, codex] = await Promise.all([estadoTrama(), estadoCodex()]);
    return { claude: e.claude, agy: e.agy, codex };
  }

  async function conectar(proveedor) {
    const cli = Object.hasOwn(PROVEEDORES_LOGIN, proveedor) ? PROVEEDORES_LOGIN[proveedor] : null;
    if (!cli) throw new Error(t("falla.proveedor", { proveedor }));
    await abrirConsola(cli);
  }

  // ---------- ollama ----------
  async function ollamaWindows() {
    try {
      const r = await fetch(`${OLLAMA_URL}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!r.ok) return { responde: false, modelos: [] };
      const j = await r.json();
      return { responde: true, modelos: (j.models || []).map((m) => m.name || m.model).filter(Boolean) };
    } catch {
      return { responde: false, modelos: [] };
    }
  }

  const pasoOllama = {
    async comprobar() {
      if (guardado().ollamaResuelto) return { ok: true, resuelto: true };
      const w = await ollamaWindows();
      if (w.responde) {
        guardar({ ollamaResuelto: true });
        return { ok: true, detectado: true, modelos: w.modelos };
      }
      return { ok: false, detectado: false, modelos: [] };
    },
  };
  const saltarOllama = () => guardar({ ollamaResuelto: true });

  // ---------- motor ----------
  const pasoMotor = {
    async comprobar() {
      const f = supervisor.estado().fase;
      return { ok: f === "vivo" || f === "adoptado" };
    },
    async hacer(emit) {
      emit({ tipo: "linea", texto: t("linea.motor") });
      await supervisor.iniciar();
      if (await supervisor.esperarVivo(60000)) return {};
      const e = supervisor.estado();
      throw new ErrorPaso("motor", t("falla.motor"), [e.ultimo, ultimasLineas(disco.leer(rutas.logMotor) || "", 20)].filter(Boolean).join("\n"));
    },
  };

  const comprobaciones = { instalar: pasoInstalar, sistema: pasoSistema, login: pasoLogin, ollama: pasoOllama, motor: pasoMotor };

  /**
   * La URL para entrar al motor, con un código de un solo uso que vale dos minutos: la misma cuenta que codigoEntrada() de
   * app/electron/token.ts. El token de la instalación no va en la dirección; el motor cambia el código por una cookie.
   */
  function urlMotor() {
    const t = (disco.leer(rutas.token) || "").trim();
    if (!/^[0-9a-f]{16,}$/i.test(t)) return MOTOR_URL_NATIVO;
    const ms = Date.now();
    const azar = randomBytes(16).toString("hex");
    const firma = createHash("sha256").update(`trama-entrada:${ms}:${azar}:${t}`).digest("hex");
    return `${MOTOR_URL_NATIVO}/?e=${ms}.${azar}.${firma}`;
  }

  async function avanzar(emit = () => {}) {
    for (const { id } of PASOS_NATIVO) {
      const p = comprobaciones[id];
      let c = await p.comprobar();
      if (c.ok) {
        emit({ tipo: "ok", paso: id });
        continue;
      }
      if (!p.hacer) return { espera: id, paso: id, info: c };
      emit({ tipo: "inicia", paso: id, actualizacion: !!c.actualizacion });
      // Con el paso puesto aunque el error no sea suyo: de eso depende el plazo de la vuelta atrás (version-anterior.js).
      await p.hacer((e) => emit({ ...e, paso: id })).catch((e) => {
        throw Object.assign(e, { paso: e.paso || id });
      });
      c = await p.comprobar();
      if (!c.ok) throw new ErrorPaso(id, t("falla.sigueSinEstar"));
      emit({ tipo: "ok", paso: id });
    }
    if (!guardado().loginHecho) guardar({ loginHecho: true });
    return { listo: true, url: urlMotor() };
  }

  // En segundo plano (clave Run): sin ventana ni preguntas. Si nunca se instaló no hace nada (espera a que abran Trama); si
  // el payload cambió (una actualización de la carcasa) lo copia antes, en silencio; después arranca el motor.
  async function arrancarSoloMotor() {
    const c = await pasoInstalar.comprobar();
    if (!c.ok && !c.actualizacion) return false;
    if (c.actualizacion) await pasoInstalar.hacer(() => {});
    await supervisor.iniciar();
    return true;
  }

  return {
    PASOS: PASOS_NATIVO,
    avanzar,
    conectar,
    comprobar: (id) => comprobaciones[id].comprobar(),
    saltarOllama,
    saltarLogin,
    continuarLogin,
    cuentas,
    estadoTrama,
    urlMotor,
    arrancarSoloMotor,
  };
}

module.exports = { crearAsistenteNativo, PASOS_NATIVO, CARPETAS_PAYLOAD, A_MEDIAS };
