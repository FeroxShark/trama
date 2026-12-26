"use strict";
// El asistente del Trama nativo (src/pasos-nativo.js) con todo lo de afuera falso: el disco es un Map, el PATH y la clave Run
// viven en memoria, `correrCli` contesta como trama-estado e instalar-nativo y el supervisor es de mentira.
const test = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const V = require("../src/version-anterior");
const R = require("../src/arranque-seguro");
const assert = require("node:assert/strict");
const path = require("node:path");
const { crearAsistenteNativo, PASOS_NATIVO, A_MEDIAS } = require("../src/pasos-nativo");
const { rutasNativas, agregarAlPath } = require("../src/nativo");
const { TEXTOS, traductor } = require("../src/ui/textos");

const EXE = "C:\\Users\\Ana\\AppData\\Local\\Programs\\Trama\\Trama.exe";
const estadoJson = (o = {}) =>
  JSON.stringify({
    version: 1,
    claude: { instalado: true, logueado: false, ...o.claude },
    agy: { instalado: false, logueado: false, ...o.agy },
    ollama: { url: "http://localhost:11434", responde: false, modelos: [] },
    motor: { vivo: false, url: "http://127.0.0.1:8791" },
  });

function banco(sobre = {}) {
  const rutas = rutasNativas({ LOCALAPPDATA: "C:\\Users\\Ana\\AppData\\Local", USERPROFILE: "C:\\Users\\Ana" });
  const archivos = new Map();
  const PAYLOAD = "C:\\Programs\\Trama\\resources\\payload-nativo";
  for (const c of ["", "node", "app", "bin"]) archivos.set(path.win32.join(PAYLOAD, c), "dir");
  const b = {
    rutas,
    archivos,
    copias: [],
    marcas: [],
    lineas: [],
    cli: [],
    pathUsuario: "C:\\Windows",
    run: null,
    estadoTrama: estadoJson(),
    // Lo que lista `cuentas --json`: la de ChatGPT sólo está si encuentra codex.
    cuentas: [{ id: "claude", logueado: false }, { id: "google", logueado: null }],
    ollama: null,
    fasesup: "parado",
    sup: [],
    guardado: {},
    instaladorRc: 0,
  };
  const disco = {
    existe: (r) => archivos.has(r),
    leer: (r) => (archivos.has(r) ? archivos.get(r) : null),
    escribir: (r, t) => archivos.set(r, t),
    medir: async (de) => ({ archivos: [], bytes: de.endsWith("\\node") ? 800 : 100 }),
    instalarCarpeta: async (de, a, marca, o) => {
      b.copias.push([de, a]);
      b.marcaAlCopiar = archivos.get(rutas.marca) ?? null;
      await b.alCopiar?.(a);
      o.alAvanzar(o.medida.bytes / 2);
      o.alAvanzar(o.medida.bytes / 2);
      b.marcas.push(marca);
      archivos.set(a, "dir");
      if (a.endsWith("\\node")) archivos.set(rutas.node, "exe");
      if (a.endsWith("\\app")) archivos.set(rutas.motor, "js");
      return b.resultadoCarpeta?.(a) ?? { copiados: 1, apartados: [], sinReemplazar: [], quitados: 0 };
    },
    unir: (...p) => path.win32.join(...p),
  };
  b.asistente = crearAsistenteNativo({
    rutas,
    payload: { dir: PAYLOAD, version: "v2" },
    disco,
    correrCli: async (nombre, args) => {
      b.cli.push([nombre, ...args]);
      if (nombre === "trama-estado") return { code: 0, stdout: b.estadoTrama, stderr: "" };
      if (nombre === "cuentas" && args[0] === "--json") return { code: 0, stdout: JSON.stringify({ version: 1, cuentas: b.cuentas }), stderr: "" };
      if (nombre === "cuentas") return { code: b.importarRc ?? 0, stdout: b.importarOut ?? '{"importadas": 0, "omitidas": 0, "cuentas": []}\n', stderr: "" };
      if (nombre === "instalar-nativo") return { code: b.instaladorRc, stdout: "hecho  settings.json: destructive-guard y statusline-espejo registrados\n", stderr: "" };
      return { code: 1, stdout: "", stderr: "?" };
    },
    pathUsuario: {
      tiene: async (c) => agregarAlPath(b.pathUsuario, c) === null,
      agregar: async (c) => (b.pathUsuario = agregarAlPath(b.pathUsuario, c) ?? b.pathUsuario),
    },
    arranque: { leer: async () => b.run, registrar: async (c) => (b.run = c) },
    supervisor: {
      iniciar: async () => (b.sup.push("iniciar"), (b.fasesup = "vivo")),
      parar: async () => (b.sup.push("parar"), (b.fasesup = "parado")),
      esperarVivo: async () => b.fasesup === "vivo",
      estado: () => ({ fase: b.fasesup, ultimo: null }),
    },
    abrirConsola: async (p) => b.lineas.push(`consola ${p}`),
    fetch: async () => {
      if (!b.ollama) throw new Error("no escucha");
      return { ok: true, json: async () => ({ models: b.ollama.map((name) => ({ name })) }) };
    },
    estado: { cargar: () => b.guardado, guardar: (o) => (b.guardado = o) },
    exe: EXE,
    version: "0.2.0",
    ...sobre,
  });
  return b;
}

test("los pasos nativos no tienen WSL ni Ubuntu, y la pantalla sabe que son nativos", () => {
  assert.deepEqual(PASOS_NATIVO.map((p) => p.id), ["instalar", "sistema", "login", "ollama", "motor"]);
  assert.ok(PASOS_NATIVO.every((p) => p.nativo && !/wsl|ubuntu/i.test(TEXTOS.es[`paso.${p.id}`] + TEXTOS.en[`paso.${p.id}`])));
});

test("de cero: copia el payload, corre instalar-nativo, PATH y Run, y se para en las cuentas", async () => {
  const b = banco();
  const ev = [];
  const r = await b.asistente.avanzar((e) => ev.push(e));
  assert.deepEqual(r, { espera: "login", paso: "login", info: r.info });
  assert.deepEqual(b.copias.map(([, a]) => a), ["node", "app", "bin"].map((c) => `C:\\Users\\Ana\\AppData\\Local\\trama\\${c}`));
  assert.deepEqual(b.sup, ["parar"], "antes de copiar se para el motor (node.exe en uso)");
  assert.equal(b.archivos.get(b.rutas.marca), "v2");
  assert.deepEqual(b.cli[0], ["instalar-nativo"]);
  assert.equal(b.pathUsuario, "C:\\Windows;C:\\Users\\Ana\\AppData\\Local\\trama\\bin");
  assert.equal(b.run, `"${EXE}" --segundo-plano`);
  assert.equal(b.guardado.instalado.modo, "nativo");
  assert.ok(ev.some((e) => e.tipo === "linea" && /destructive-guard/.test(e.texto)), "las líneas de instalar-nativo llegan a la pantalla");
  assert.deepEqual(ev.filter((e) => e.tipo === "ok").map((e) => e.paso), ["instalar", "sistema"]);
  assert.equal(r.info.nativo, true);
});

test("con Claude conectado y Ollama de Windows andando, arranca el motor y da la URL con un código de un solo uso", async () => {
  const b = banco();
  b.estadoTrama = estadoJson({ claude: { logueado: true } });
  b.guardado.loginHecho = true;
  b.ollama = ["qwen3:8b"];
  b.archivos.set(b.rutas.token, `${"a1".repeat(32)}\n`);
  const r = await b.asistente.avanzar();
  assert.equal(r.listo, true);
  // Un código de un solo uso con la misma cuenta que codigoEntrada() de app/electron/token.ts: el token no va en la dirección.
  const [, ms, azar, firma] = /^http:\/\/localhost:8791\/\?e=(\d{13})\.([0-9a-f]{32})\.([0-9a-f]{64})$/.exec(r.url) ?? assert.fail(r.url);
  assert.ok(!r.url.includes("a1".repeat(32)));
  assert.equal(firma, require("node:crypto").createHash("sha256").update(`trama-entrada:${ms}:${azar}:${"a1".repeat(32)}`).digest("hex"));
  assert.notEqual(b.asistente.urlMotor(), r.url, "cada vez uno nuevo");
  assert.deepEqual(b.sup, ["parar", "iniciar"]);
  assert.equal(b.guardado.ollamaResuelto, true);
});

test("sin Ollama espera a la persona; «continuar sin Ollama» lo resuelve", async () => {
  const b = banco();
  b.estadoTrama = estadoJson({ claude: { logueado: true } });
  b.guardado.loginHecho = true;
  const r = await b.asistente.avanzar();
  assert.equal(r.espera, "ollama");
  assert.equal(r.info.detectado, false);
  b.asistente.saltarOllama();
  assert.equal((await b.asistente.avanzar()).listo, true);
});

test("ya instalado y al día no copia nada; una versión nueva del payload reinstala (actualización)", async () => {
  const b = banco();
  b.estadoTrama = estadoJson({ claude: { logueado: true } });
  b.guardado = { loginHecho: true, ollamaResuelto: true };
  await b.asistente.avanzar();
  const copias = b.copias.length;
  b.fasesup = "vivo";
  await b.asistente.avanzar();
  assert.equal(b.copias.length, copias, "al día: nada que copiar");
  b.archivos.set(b.rutas.marca, "v1");
  const ev = [];
  await b.asistente.avanzar((e) => ev.push(e));
  assert.equal(b.copias.length, copias + 3);
  assert.ok(ev.some((e) => e.tipo === "inicia" && e.paso === "instalar" && e.actualizacion));
});

test("un archivo propio en uso se aparta (sin tocar a nadie): se avisa en una línea y la instalación termina", async () => {
  const logs = [];
  const b = banco({ log: (m) => logs.push(m) });
  b.resultadoCarpeta = (a) => (a.endsWith("\\node") ? { copiados: 3, apartados: ["x\\node.exe.viejo-k"], sinReemplazar: [], quitados: 0 } : undefined);
  const ev = [];
  await b.asistente.avanzar((e) => ev.push(e));
  assert.deepEqual(b.copias.map(([, a]) => path.win32.basename(a)), ["node", "app", "bin"]);
  assert.ok(ev.some((e) => e.tipo === "linea" && /Había programas usando 1 archivo\(s\) de node/.test(e.texto)));
  assert.ok(logs.some((m) => /node: aparté 1/.test(m)));
  assert.equal(b.archivos.get(b.rutas.marca), "v2");
});

test("un archivo propio que ni se puede apartar: error claro del paso instalar con el archivo, no un EPERM crudo, y sin marcar como instalado", async () => {
  const b = banco();
  b.resultadoCarpeta = (a) =>
    a.endsWith("\\app") ? { copiados: 1, apartados: [], quitados: 0, sinReemplazar: [{ ruta: "C:\\Users\\Ana\\AppData\\Local\\trama\\app\\dist-electron\\motor.js", motivo: "EPERM" }] } : undefined;
  await assert.rejects(b.asistente.avanzar(), (e) => e.paso === "instalar" && /No pude reemplazar dist-electron\\motor\.js: otro programa/.test(e.message) && !/EPERM/.test(e.message) && /motor\.js: EPERM/.test(e.detalle));
  assert.equal(b.archivos.has(b.rutas.marca), false);
  assert.equal(b.cli.some(([n]) => n === "instalar-nativo"), false, "no sigue con una instalación a medias");
});

test("la marca de lo apartado es la misma en todas las carpetas, y una carpeta que no se puede copiar es un error del paso instalar con su ruta", async () => {
  const b = banco();
  await b.asistente.avanzar();
  assert.equal(new Set(b.marcas).size, 1);
  const c = banco();
  c.asistente = banco({ disco: undefined }).asistente;
  const d = banco();
  const orig = d.resultadoCarpeta;
  d.resultadoCarpeta = () => {
    throw new Error("ENOSPC");
  };
  await assert.rejects(d.asistente.avanzar(), (e) => e.paso === "instalar" && /No pude copiar los archivos/.test(e.message) && /trama\\node: ENOSPC/.test(e.detalle));
  void orig;
});

test("un instalador sin payload es un error del paso instalar", async () => {
  const b = banco({ payload: { dir: "C:\\no\\hay", version: null } });
  await assert.rejects(b.asistente.avanzar(), (e) => e.paso === "instalar" && /no trae los archivos/.test(e.message));
});

test("instalar-nativo con avisos no frena la instalación (queda en el registro)", async () => {
  const logs = [];
  const b = banco({ log: (m) => logs.push(m) });
  b.instaladorRc = 1;
  const r = await b.asistente.avanzar();
  assert.equal(r.espera, "login");
  assert.ok(logs.some((l) => /instalar-nativo terminó con 1/.test(l)));
});

test("en desarrollo (sin Trama.exe) no se toca la clave Run", async () => {
  const b = banco({ exe: null });
  await b.asistente.avanzar();
  assert.equal(b.run, null);
  assert.ok((await b.asistente.comprobar("sistema")).ok);
});

test("el motor que no contesta es un error del paso motor, con el final de motor.log", async () => {
  const b = banco({
    supervisor: { iniciar: async () => {}, parar: async () => {}, esperarVivo: async () => false, estado: () => ({ fase: "caido", ultimo: "el motor salió con 1" }) },
  });
  b.estadoTrama = estadoJson({ claude: { logueado: true } });
  b.guardado = { loginHecho: true, ollamaResuelto: true };
  b.archivos.set(b.rutas.logMotor, "línea 1\nError: EADDRINUSE 127.0.0.1:8791\n");
  await assert.rejects(b.asistente.avanzar(), (e) => e.paso === "motor" && /el motor salió con 1/.test(e.detalle) && /EADDRINUSE/.test(e.detalle));
});

test("conectar abre la consola con el CLI del proveedor; uno desconocido es un error", async () => {
  const b = banco();
  await b.asistente.conectar("claude");
  await b.asistente.conectar("gemini");
  await b.asistente.conectar("chatgpt");
  assert.deepEqual(b.lineas, ["consola claude", "consola agy", "consola codex login"]);
  await assert.rejects(b.asistente.conectar("otro"), /desconocido/);
});

test("en segundo plano: sin instalar no hace nada; instalado arranca el motor; desactualizado copia en silencio y arranca", async () => {
  const b = banco();
  assert.equal(await b.asistente.arrancarSoloMotor(), false);
  assert.deepEqual(b.sup, []);
  b.archivos.set(b.rutas.node, "exe");
  b.archivos.set(b.rutas.motor, "js");
  b.archivos.set(b.rutas.marca, "v2");
  assert.equal(await b.asistente.arrancarSoloMotor(), true);
  assert.deepEqual(b.sup, ["iniciar"]);
  b.archivos.set(b.rutas.marca, "v1");
  b.fasesup = "parado";
  assert.equal(await b.asistente.arrancarSoloMotor(), true);
  assert.equal(b.copias.length, 3);
  assert.equal(b.archivos.get(b.rutas.marca), "v2");
});

test("al instalar corre `cuentas importar-perfiles` una sola vez y muestra «Se importaron N cuentas de tu Trama anterior»", async () => {
  const b = banco();
  b.importarOut = '{"importadas": 2, "omitidas": 1, "cuentas": ["ana", "bruno"]}\n';
  const ev = [];
  const r = await b.asistente.avanzar((e) => ev.push(e));
  assert.deepEqual(b.cli.filter(([n, a]) => n === "cuentas" && a === "importar-perfiles"), [["cuentas", "importar-perfiles", "--json"]]);
  assert.ok(ev.some((e) => e.tipo === "linea" && e.texto === "Se importaron 2 cuentas de tu Trama anterior"));
  assert.equal(b.guardado.cuentasImportadas.n, 2);
  assert.equal(r.info.cuentasImportadas, 2, "la pantalla de cuentas lo recibe");
  // otra instalación (actualización): no se vuelve a correr
  b.archivos.set(b.rutas.marca, "v1");
  await b.asistente.avanzar();
  assert.equal(b.cli.filter(([n, a]) => n === "cuentas" && a === "importar-perfiles").length, 1);
});

test("sin Trama vieja (0 importadas) no dice nada; si el comando falla no frena la instalación y se reintenta", async () => {
  const b = banco();
  const ev = [];
  await b.asistente.avanzar((e) => ev.push(e));
  assert.ok(!ev.some((e) => e.tipo === "linea" && /Trama anterior/.test(e.texto)));
  assert.equal(b.guardado.cuentasImportadas.n, 0);

  const c = banco();
  c.importarRc = 1;
  const r = await c.asistente.avanzar(() => {});
  assert.equal(r.espera, "login", "la instalación siguió");
  assert.equal(c.guardado.cuentasImportadas, undefined, "sin marca: se reintenta");
});

test("un nombre heredado de Object (toString, constructor) no es un proveedor de login", async () => {
  const b = banco();
  for (const mal of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
    await assert.rejects(b.asistente.conectar(mal), /desconocido/);
    assert.throws(() => b.asistente.saltarLogin(mal), /desconocido/);
  }
  assert.deepEqual(b.lineas, []);
});

test("el avance es de bytes entre las tres carpetas, sube de 0 a 100 y no se repite", async () => {
  const b = banco();
  const ev = [];
  await b.asistente.avanzar((e) => ev.push(e));
  assert.deepEqual(ev.filter((e) => e.tipo === "progreso").map((e) => [e.paso, e.porcentaje]), [40, 80, 85, 90, 95, 100].map((n) => ["instalar", n]));
});

test("una actualización cortada por la mitad: ni la versión nueva ni la de antes toman la mezcla por buena, y el próximo arranque la termina", async () => {
  const b = banco();
  b.archivos.set(b.rutas.node, "exe");
  b.archivos.set(b.rutas.motor, "js");
  b.archivos.set(b.rutas.marca, "v1");
  // El proceso muere copiando app: la copia no vuelve nunca.
  let llego;
  const enApp = new Promise((r) => (llego = r));
  b.alCopiar = (a) => (a.endsWith("\\app") ? (llego(), new Promise(() => {})) : undefined);
  void b.asistente.arrancarSoloMotor();
  await enApp;
  assert.equal(b.archivos.get(b.rutas.marca), A_MEDIAS);
  // Justo al apartar un archivo en uso, el motor puede ni estar: igual se sabe que es una actualización sin terminar.
  b.archivos.delete(b.rutas.motor);
  const arranque = (version) => {
    const c = banco({ payload: { dir: "C:\\Programs\\Trama\\resources\\payload-nativo", version } });
    for (const r of [c.rutas.node, c.rutas.motor, c.rutas.marca]) c.archivos.delete(r);
    for (const [k, v] of b.archivos) c.archivos.set(k, v);
    return c;
  };
  for (const version of ["v2", "v1"]) {
    const c = arranque(version);
    assert.deepEqual(await c.asistente.comprobar("instalar"), { ok: false, actualizacion: true }, version);
    assert.equal(await c.asistente.arrancarSoloMotor(), true);
    assert.equal(c.copias.length, 3, "copia todo de nuevo");
    assert.equal(c.archivos.get(c.rutas.marca), version);
    assert.equal((await c.asistente.comprobar("instalar")).ok, true);
    assert.deepEqual(c.sup, ["parar", "iniciar"]);
  }
});

test("de cero no se marca nada a medias: una primera instalación cortada sigue siendo la primera", async () => {
  const b = banco();
  await b.asistente.avanzar();
  assert.equal(b.marcaAlCopiar, null);
});

test("dos pedidos a la vez (segundo plano y la ventana que se abre) hacen una sola copia, y los dos ven el avance", async () => {
  const b = banco();
  b.archivos.set(b.rutas.node, "exe");
  b.archivos.set(b.rutas.motor, "js");
  b.archivos.set(b.rutas.marca, "v1");
  let seguir;
  let llego;
  const enNode = new Promise((r) => (llego = r));
  const freno = new Promise((r) => (seguir = r));
  b.alCopiar = (a) => (a.endsWith("\\node") ? (llego(), freno) : undefined);
  const fondo = b.asistente.arrancarSoloMotor();
  await enNode;
  const ev = [];
  let inicio;
  const empezo = new Promise((r) => (inicio = r));
  const ventana = b.asistente.avanzar((e) => (ev.push(e), e.tipo === "inicia" && inicio()));
  await empezo;
  seguir();
  await Promise.all([fondo, ventana]);
  assert.equal(b.copias.length, 3);
  assert.equal(b.cli.filter(([n]) => n === "instalar-nativo").length, 1);
  assert.equal(ev.filter((e) => e.tipo === "progreso").at(-1).porcentaje, 100);
});

test("sólo con ChatGPT conectado se puede continuar, sin saltar Claude ni Gemini, y no vuelve a preguntar", async () => {
  const b = banco();
  b.cuentas.push({ id: "chatgpt", logueado: true });
  b.guardado.ollamaResuelto = true;
  const r = await b.asistente.avanzar();
  assert.equal(r.espera, "login");
  assert.deepEqual(r.info.codex, { instalado: true, logueado: true, saltado: false });
  assert.equal(r.info.puedeContinuar, true);
  await b.asistente.continuarLogin();
  assert.equal(b.guardado.loginSaltado, undefined);
  assert.equal((await b.asistente.avanzar()).listo, true);
  assert.equal((await b.asistente.comprobar("login")).ok, true);
});

test("sin ninguna cuenta no se continúa; salteando las tres, sí", async () => {
  const b = banco();
  b.guardado.ollamaResuelto = true;
  assert.equal((await b.asistente.avanzar()).info.puedeContinuar, false);
  await assert.rejects(b.asistente.continuarLogin(), /al menos una cuenta/);
  b.asistente.saltarLogin("claude");
  b.asistente.saltarLogin("gemini");
  assert.equal((await b.asistente.avanzar()).espera, "login", "falta ChatGPT");
  b.asistente.saltarLogin("chatgpt");
  assert.equal((await b.asistente.avanzar()).listo, true);
});

test("quien ya había salteado Claude y Gemini en una versión sin ChatGPT no vuelve a ver las cuentas", async () => {
  const b = banco();
  b.guardado = { loginHecho: true, loginSaltado: { claude: true, gemini: true } };
  assert.equal((await b.asistente.comprobar("login")).ok, true);
});

test("ChatGPT: sin codex es «no instalado», y si `cuentas` no contesta algo legible las otras dos siguen andando", async () => {
  const b = banco();
  b.estadoTrama = estadoJson({ claude: { logueado: true } });
  const sin = await b.asistente.comprobar("login");
  assert.deepEqual(sin.codex, { instalado: false, logueado: false, saltado: false });
  b.cuentas = undefined;
  const roto = await b.asistente.comprobar("login");
  assert.equal(roto.codex.instalado, false);
  assert.equal(roto.puedeContinuar, true);
});

test("en inglés, las líneas y los errores de los pasos salen en inglés", async () => {
  const b = banco({ t: traductor("en") });
  const ev = [];
  await b.asistente.avanzar((e) => ev.push(e));
  assert.ok(ev.some((e) => e.texto === "Copying node…"));
  await assert.rejects(b.asistente.continuarLogin(), /at least one account/);
  b.estadoTrama = "nada";
  await assert.rejects(b.asistente.avanzar(), /didn't return anything readable/);
});

/** El servicio de la vuelta atrás de verdad, con el reloj de mentira: `plazos` son los que están corriendo. */
async function conPlazoDeVerdad() {
  const casa = fs.mkdtempSync(path.join(os.tmpdir(), "trama-wplazo-"));
  const plazos = [];
  const v = V.crearVersionAnterior({
    almacen: R.crearAlmacen(path.join(casa, "arranque.json")),
    version: "0.2.26",
    inst: { tipo: "carpeta", dir: casa, exe: "Trama.exe" },
    base: casa,
    restaurar: () => {},
    salir: () => {},
    despues: (f) => (plazos.push(f), { cancelar: () => void plazos.splice(plazos.indexOf(f), 1) }),
  });
  await v.alArrancar();
  v.alVentanaCargada();
  return { v, plazos };
}

test("el asistente falla copiando (un archivo en uso): no corre ningún plazo mientras está el «Reintentar»", async () => {
  const b = banco();
  b.resultadoCarpeta = () => ({ copiados: 0, apartados: [], sinReemplazar: [{ ruta: "C:\\x\\node\\node.exe", motivo: "EBUSY" }], quitados: 0 });
  const { v, plazos } = await conPlazoDeVerdad();
  const vistos = [];
  await assert.rejects(v.conPlazo((f) => b.asistente.avanzar(f), (e) => vistos.push(e.tipo)), (e) => e.paso === "instalar");
  assert.ok(vistos.includes("inicia"), "la pantalla recibe los avisos igual");
  assert.equal(plazos.length, 0);
});

test("también si lo que falla copiando no es un error del paso; un motor que no arranca sí deja el plazo corriendo", async () => {
  const roto = banco({ supervisor: { parar: async () => { throw Object.assign(new Error("no pude parar el motor"), { code: "EPERM" }); }, iniciar: async () => {}, esperarVivo: async () => false, estado: () => ({ fase: "parado", ultimo: null }) } });
  const a = await conPlazoDeVerdad();
  await assert.rejects(a.v.conPlazo((f) => roto.asistente.avanzar(f), () => {}), (e) => e.paso === "instalar");
  assert.equal(a.plazos.length, 0);
  const m = await conPlazoDeVerdad();
  const sinMotor = async (f) => {
    f({ tipo: "inicia", paso: "motor" });
    throw Object.assign(new Error("el motor no arrancó"), { paso: "motor" });
  };
  await assert.rejects(m.v.conPlazo(sinMotor, () => {}));
  assert.equal(m.plazos.length, 1);
});

test("copiando en una PC lenta: mientras corren el instalador y la importación de cuentas hay un latido", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const pendientes = {};
  const b = banco({
    correrCli: (nombre, args) =>
      nombre === "instalar-nativo" || (nombre === "cuentas" && args[0] === "importar-perfiles")
        ? new Promise((ok) => (pendientes[nombre] = () => ok({ code: 0, stdout: '{"importadas": 0, "omitidas": 0, "cuentas": []}\n', stderr: "" })))
        : Promise.resolve({ code: 0, stdout: "{}", stderr: "" }),
  });
  const vistos = [];
  const fin = b.asistente.avanzar((e) => vistos.push(e)).catch(() => {});
  const latidos = () => vistos.filter((e) => e.tipo === "latido" && e.paso === "instalar").length;
  for (const nombre of ["instalar-nativo", "cuentas"]) {
    for (let i = 0; i < 200 && !pendientes[nombre]; i++) await new Promise(setImmediate);
    assert.ok(pendientes[nombre], `llegó a ${nombre}`);
    const antes = latidos();
    t.mock.timers.tick(60_000);
    assert.ok(latidos() > antes, `latido durante ${nombre}`);
    pendientes[nombre]();
  }
  await fin;
  const alFinal = latidos();
  t.mock.timers.tick(600_000);
  assert.equal(latidos(), alFinal, "terminada la copia no late más");
});

test("sin lugar en el disco copiando: tampoco corre el plazo", async () => {
  const b = banco();
  b.resultadoCarpeta = () => { throw Object.assign(new Error("no queda espacio"), { code: "ENOSPC" }); };
  const { v, plazos } = await conPlazoDeVerdad();
  await assert.rejects(v.conPlazo((f) => b.asistente.avanzar(f), () => {}), (e) => e.paso === "instalar");
  assert.equal(plazos.length, 0);
});

test("una versión rota (faltan archivos, node.exe no arranca, el instalador falla) sigue con el plazo: vuelve sola", async () => {
  const falta = banco({ payload: { dir: "C:\\no-esta", version: "v2" } });
  const sinNode = banco({ correrCli: async (nombre) => (nombre === "instalar-nativo" ? { code: -1, stdout: "", stderr: "spawn node.exe EACCES" } : { code: 0, stdout: "{}", stderr: "" }) });
  const incompleta = banco();
  incompleta.resultadoCarpeta = () => ({ copiados: 0, apartados: [], sinReemplazar: [{ ruta: "C:\\x\\app\\a.js", motivo: "ENOENT" }], quitados: 0 });
  for (const [como, b] of Object.entries({ falta, sinNode, incompleta })) {
    const { v, plazos } = await conPlazoDeVerdad();
    await assert.rejects(v.conPlazo((f) => b.asistente.avanzar(f), () => {}), (e) => e.paso === "instalar", como);
    assert.equal(plazos.length, 1, como);
  }
});

test("una copia que no termina nunca (un nieto retiene la salida): el latido tiene tope", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let llego = false;
  const b = banco({ correrCli: (nombre) => (nombre === "instalar-nativo" ? new Promise(() => (llego = true)) : Promise.resolve({ code: 0, stdout: "{}", stderr: "" })) });
  const vistos = [];
  void b.asistente.avanzar((e) => vistos.push(e.tipo));
  for (let i = 0; i < 200 && !llego; i++) await new Promise(setImmediate);
  assert.ok(llego);
  for (let i = 0; i < 180; i++) t.mock.timers.tick(20_000);
  const n = vistos.filter((x) => x === "latido").length;
  assert.ok(n >= 9 && n <= 15, `latidos en una hora: ${n}; tiene que cubrir los 3 minutos de sus dos topes y parar`);
});
