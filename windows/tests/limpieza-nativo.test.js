"use strict";
// La limpieza del desinstalador en modo nativo: el manifiesto nativo (src/manifiesto-nativo.js) con un Windows de mentira
// (disco, registro y PATH de usuario en memoria).
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createRequire } = require("node:module");
const { win32 } = require("node:path");
const vm = require("node:vm");
const { crearLimpieza } = require("../src/limpieza");
const { validar } = require("../src/manifiesto");
const { ENTRADAS_NATIVO } = require("../src/manifiesto-nativo");
const { agregarAlPath, quitarDelPath } = require("../src/nativo");

const L = "C:\\Users\\Ana\\AppData\\Local";
const VIEJA = "C:\\Users\\Ana\\AppData\\Roaming\\Trama"; // la Trama nativa vieja (su cuentas.json y cuentas\): no es nuestra
const ENV = { LOCALAPPDATA: L, APPDATA: "C:\\Users\\Ana\\AppData\\Roaming", USERPROFILE: "C:\\Users\\Ana" };
const CARCASA = win32.join(ENV.APPDATA, "Trama-nativo");

function windowsFalso() {
  const w = {
    carpetas: new Set([`${L}\\trama\\app`, `${L}\\trama\\node`, `${L}\\trama\\bin`, `${L}\\trama\\estado`, `${L}\\trama\\config`, CARCASA, VIEJA]),
    registro: new Set(["HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run|Trama"]),
    path: `C:\\Windows;${L}\\trama\\bin`,
    borrados: [],
  };
  w.win = {
    expandir: (r) => r.replace(/%([^%]+)%/g, (m, n) => ENV[n] ?? m),
    tipo: async (r) => (w.carpetas.has(r) ? "carpeta" : null),
    borrar: async (r) => (w.borrados.push(r), w.carpetas.delete(r)),
    registro: { hay: async (c, v) => w.registro.has(`${c}|${v}`), quitar: async (c, v) => w.registro.delete(`${c}|${v}`) },
    path: { tiene: async (c) => agregarAlPath(w.path, c) === null, quitar: async (c) => (w.path = quitarDelPath(w.path, c) ?? w.path) },
  };
  return w;
}

const crear = (w, estado = {}) =>
  crearLimpieza({
    win: w.win,
    estado: { cargar: () => estado, guardar: (o) => Object.assign(estado, o) },
    version: "0.2.0",
    entradas: ENTRADAS_NATIVO,
  });

test("el manifiesto nativo es válido y es todo del lado de Windows (nada de WSL, RunOnce ni .wslconfig)", () => {
  assert.deepEqual(validar(ENTRADAS_NATIVO), []);
  assert.ok(ENTRADAS_NATIVO.every((e) => e.ambito === "windows"));
  assert.ok(!ENTRADAS_NATIVO.some((e) => /RunOnce|wslconfig|Subsystem/i.test(e.ruta)));
});

test("desinstalar: lista el arranque, el PATH y las carpetas del motor para quitar; estado y config como datos; los worktrees quedan", async () => {
  const w = windowsFalso();
  const plan = await crear(w).planificar({ modo: "desinstalar" });
  const por = (a) => plan.items.filter((i) => i.accion === a).map((i) => i.id).sort();
  assert.deepEqual(por("quitar"), ["win-nativo-app", "win-nativo-arranque", "win-nativo-bin", "win-nativo-node", "win-nativo-path"]);
  assert.deepEqual(por("datos"), ["win-nativo-carcasa", "win-nativo-config", "win-nativo-estado"]);
  assert.deepEqual(por("queda"), ["win-nativo-hooks", "win-nativo-wt"]);
  assert.equal(plan.distro, undefined);
});

test("ejecutar quita la entrada del PATH (y sólo ésa), la clave Run y las carpetas; los datos sólo si se aceptan", async () => {
  const w = windowsFalso();
  const l = crear(w);
  const ids = ["win-nativo-arranque", "win-nativo-path", "win-nativo-app", "win-nativo-node", "win-nativo-bin"];
  const { resultados } = await l.ejecutar({ modo: "desinstalar", ids, datos: [] });
  assert.ok(resultados.every((r) => r.estado === "quitado"), JSON.stringify(resultados));
  assert.equal(w.path, "C:\\Windows");
  assert.equal(w.registro.size, 0);
  assert.ok(w.carpetas.has(`${L}\\trama\\estado`) && w.carpetas.has(`${L}\\trama\\config`));
  await l.ejecutar({ modo: "desinstalar", ids: [], datos: ["win-nativo-estado"] });
  assert.ok(!w.carpetas.has(`${L}\\trama\\estado`));
  assert.ok(w.carpetas.has(`${L}\\trama\\config`));
});

for (const [sistema, borrarlos, titulo] of [["es-AR", "Borrarlos", "Quitar Trama"], ["en-US", "Delete it", "Uninstall Trama"]]) test(`desinstalar con «${borrarlos}» (${sistema}) no recrea Trama-nativo, estado.json ni carcasa.log`, async () => {
  const w = windowsFalso();
  const estado = win32.join(CARCASA, "estado.json");
  const log = win32.join(CARCASA, "carcasa.log");
  const archivos = new Set([estado, log]);
  const borrar = w.win.borrar;
  w.win.borrar = async (ruta) => {
    await borrar(ruta);
    for (const archivo of archivos) if (win32.dirname(archivo) === ruta) archivos.delete(archivo);
  };
  const disco = {
    mkdtempSync: (prefijo) => prefijo + "prueba",
    mkdirSync: (ruta) => w.carpetas.add(ruta),
    readFileSync: () => "{}",
    writeFileSync: (ruta) => archivos.add(ruta),
    appendFileSync: (ruta) => archivos.add(ruta),
  };

  // Corremos el arranque real de --desinstalar, incluido el registro posterior a la limpieza.
  let alEstarLista;
  const app = {
    getPath: () => ENV.APPDATA,
    getVersion: () => "0.2.0",
    getLocale: () => sistema,
    setAppUserModelId() {}, setPath() {}, on() {}, exit() {},
    whenReady: () => ({ then(fn) { alEstarLista = fn; } }),
  };
  const titulos = [];
  const dialog = {
    showMessageBox: async ({ title, buttons }) => (titulos.push(title), { response: buttons?.includes(borrarlos) ? buttons.indexOf(borrarlos) : 0 }),
  };
  const main = require.resolve("../src/main.js");
  const cargar = createRequire(main);
  const falsos = {
    electron: { app, dialog, ipcMain: { on() {}, handle() {} } },
    "node:fs": disco,
    "node:path": win32,
    "./entorno-windows": { entornoWindows: () => w.win },
    "./nativo": { ...cargar("./nativo"), pathUsuario: () => w.win.path },
  };
  vm.runInNewContext(fs.readFileSync(main, "utf8"), {
    process: { argv: ["Trama.exe", "--desinstalar"], env: ENV, platform: "win32" },
    require: (nombre) => falsos[nombre] ?? cargar(nombre),
  }, { filename: main });
  await alEstarLista();
  assert.ok(titulos.length >= 2 && titulos.every((t) => t === titulo), titulos.join());
  assert.ok(w.borrados.includes(CARCASA));
  assert.ok(!w.carpetas.has(CARCASA));
  assert.ok(!archivos.has(estado));
  assert.ok(!archivos.has(log));
});

test("lo que ya no está no aparece en el plan", async () => {
  const w = windowsFalso();
  w.path = "C:\\Windows";
  w.registro.clear();
  const plan = await crear(w).planificar({ modo: "desinstalar" });
  assert.ok(!plan.items.some((i) => i.id === "win-nativo-path" || i.id === "win-nativo-arranque"));
});

test("%APPDATA%\\Trama (la Trama nativa vieja) no está en el manifiesto y desinstalar con todos los datos no la toca", async () => {
  assert.ok(!ENTRADAS_NATIVO.some((e) => /%APPDATA%\\Trama(\\|$)/i.test(e.ruta)), "ninguna entrada apunta a %APPDATA%\\Trama");
  const w = windowsFalso();
  const l = crear(w);
  const r = await l.ejecutar({ modo: "desinstalar", ids: ENTRADAS_NATIVO.map((e) => e.id), datos: ENTRADAS_NATIVO.map((e) => e.id) });
  assert.ok(r.resultados.length > 0);
  assert.ok(w.carpetas.has(VIEJA), "la carpeta de la Trama vieja sigue ahí");
  assert.ok(!w.borrados.includes(VIEJA));
});
