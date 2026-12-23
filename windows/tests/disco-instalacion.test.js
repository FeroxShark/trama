"use strict";
// El disco del paso «Instalar Trama» (src/disco-instalacion.js): sólo se tocan los archivos del payload; lo ajeno dentro de
// %LOCALAPPDATA%\trama\app (los logs de un servidor MCP abiertos) y lo bloqueado no frenan la actualización. Carpetas temporales y un
// `fs` que simula los bloqueos de Windows (EPERM); nunca se toca un proceso.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const D = require("../src/disco-instalacion");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "trama-wdi-"));
// Una operación de callback que falla con EPERM cuando `cuando(ruta, ...)` lo dice; si no, la de verdad.
const conTrampa = (op, cuando) => (...a) => (cuando(...a) ? a.at(-1)(eperm(op, a[0])) : fs[op](...a));
const eperm = (op, r) => Object.assign(new Error(`EPERM: operation not permitted, ${op} '${r}'`), { code: "EPERM" });

test("mismoArchivo: igual sólo si el contenido es el mismo", async () => {
  const d = tmp();
  fs.writeFileSync(path.join(d, "a"), Buffer.alloc(3 * 1024 * 1024 + 5, 7));
  fs.writeFileSync(path.join(d, "b"), Buffer.alloc(3 * 1024 * 1024 + 5, 7));
  const c = Buffer.alloc(3 * 1024 * 1024 + 5, 7);
  c[c.length - 1] = 8;
  fs.writeFileSync(path.join(d, "c"), c);
  fs.writeFileSync(path.join(d, "d"), "corto");
  assert.equal(await D.mismoArchivo(path.join(d, "a"), path.join(d, "b")), true);
  assert.equal(await D.mismoArchivo(path.join(d, "a"), path.join(d, "c")), false, "cambia el último byte");
  assert.equal(await D.mismoArchivo(path.join(d, "a"), path.join(d, "d")), false, "otro tamaño");
  assert.equal(await D.mismoArchivo(path.join(d, "a"), path.join(d, "no-hay")), false);
});

/** Un payload `app` inventado y una instalación vieja de Trama con archivos ajenos (los logs de un servidor MCP) adentro. */
function banco() {
  const payload = path.join(tmp(), "app");
  fs.mkdirSync(path.join(payload, "dist-electron"), { recursive: true });
  fs.writeFileSync(path.join(payload, "package.json"), "nuevo");
  fs.writeFileSync(path.join(payload, "dist-electron", "motor.js"), "motor nuevo");
  const app = path.join(tmp(), "app");
  fs.mkdirSync(path.join(app, "logs"), { recursive: true });
  fs.writeFileSync(path.join(app, "logs", "AvatarTools.log"), "log del MCP");
  fs.writeFileSync(path.join(app, "logs", "combined.log"), "otro log");
  fs.writeFileSync(path.join(app, "notas-de-otro.txt"), "ajeno");
  return { payload, app };
}
const sinTiempo = { esperar: () => {} };

test("instalarCarpeta: copia el payload y no toca nada ajeno (ni los logs abiertos por otro programa)", async () => {
  const { payload, app } = banco();
  // Windows no deja renombrar ni borrar un archivo abierto por otro programa: acá, cualquier cosa que no sea del payload tira EPERM.
  const ajenos = new Set(["AvatarTools.log", "combined.log", "notas-de-otro.txt"]);
  const ajeno = (ruta) => ajenos.has(path.basename(String(ruta)));
  const sim = { ...fs, rename: conTrampa("rename", ajeno), unlink: conTrampa("unlink", ajeno), copyFile: conTrampa("copyFile", (_a, b) => ajeno(b)) };
  const r = await D.instalarCarpeta(payload, app, { marca: "k", fs: sim, ...sinTiempo });
  assert.deepEqual({ ...r, copiados: undefined }, { copiados: undefined, apartados: [], sinReemplazar: [], quitados: 0 });
  assert.equal(fs.readFileSync(path.join(app, "dist-electron", "motor.js"), "utf8"), "motor nuevo");
  assert.equal(fs.readFileSync(path.join(app, "package.json"), "utf8"), "nuevo");
  assert.equal(fs.readFileSync(path.join(app, "logs", "AvatarTools.log"), "utf8"), "log del MCP");
  assert.equal(fs.readFileSync(path.join(app, "notas-de-otro.txt"), "utf8"), "ajeno");
  assert.deepEqual(fs.readdirSync(path.join(app, "logs")).sort(), ["AvatarTools.log", "combined.log"], "ni un .viejo- junto a los ajenos");
});

test("instalarCarpeta: lo ajeno sobrevive también a una actualización posterior (con la lista de lo instalado)", async () => {
  const { payload, app } = banco();
  await D.instalarCarpeta(payload, app, { marca: "a", ...sinTiempo });
  fs.writeFileSync(path.join(payload, "package.json"), "v3");
  fs.rmSync(path.join(payload, "dist-electron"), { recursive: true });
  const r = await D.instalarCarpeta(payload, app, { marca: "b", ...sinTiempo });
  assert.equal(r.quitados, 1, "el motor.js que el payload ya no trae se va");
  assert.equal(fs.existsSync(path.join(app, "dist-electron")), false, "y su carpeta vacía también");
  assert.equal(fs.readFileSync(path.join(app, "package.json"), "utf8"), "v3");
  assert.equal(fs.readFileSync(path.join(app, "logs", "AvatarTools.log"), "utf8"), "log del MCP");
  assert.equal(fs.readFileSync(path.join(app, "notas-de-otro.txt"), "utf8"), "ajeno");
});

test("instalarCarpeta: un archivo propio en uso (EPERM al pisarlo) se aparta, el nuevo queda, y la próxima vez lo apartado se borra", async () => {
  const { payload, app } = banco();
  fs.writeFileSync(path.join(app, "package.json"), "viejo en uso");
  let enUso = true;
  const sim = {
    ...fs,
    copyFile: conTrampa("copyFile", (_a, b) => enUso && path.basename(b) === "package.json" && fs.existsSync(b)),
    unlink: conTrampa("unlink", (ruta) => enUso && /viejo-/.test(ruta)),
  };
  const r = await D.instalarCarpeta(payload, app, { marca: "k1", fs: sim, ...sinTiempo });
  assert.deepEqual(r.apartados, [path.join(app, "package.json.viejo-k1")]);
  assert.deepEqual(r.sinReemplazar, []);
  assert.equal(fs.readFileSync(path.join(app, "package.json"), "utf8"), "nuevo");
  assert.equal(fs.readFileSync(r.apartados[0], "utf8"), "viejo en uso", "el que corre sigue entero, a un lado");
  await D.instalarCarpeta(payload, app, { marca: "k2", fs: sim, ...sinTiempo });
  assert.equal(fs.existsSync(r.apartados[0]), true, "sigue en uso: se queda");
  enUso = false;
  await D.instalarCarpeta(payload, app, { marca: "k3", ...sinTiempo });
  assert.equal(fs.existsSync(r.apartados[0]), false, "ya nadie lo usa: se va");
});

test("instalarCarpeta: el archivo en uso es igual al del instalador: se deja y no es error", async () => {
  const { payload, app } = banco();
  fs.writeFileSync(path.join(app, "package.json"), "nuevo");
  const sim = { ...fs, copyFile: conTrampa("copyFile", (_a, b) => path.basename(b) === "package.json") };
  const r = await D.instalarCarpeta(payload, app, { marca: "k", fs: sim, ...sinTiempo });
  assert.deepEqual([r.apartados, r.sinReemplazar], [[], []]);
});

test("instalarCarpeta: un archivo propio que ni se puede apartar vuelve en sinReemplazar (sin tirar) y el resto se instala", async () => {
  const { payload, app } = banco();
  fs.writeFileSync(path.join(app, "package.json"), "viejo en uso");
  const sim = {
    ...fs,
    copyFile: conTrampa("copyFile", (_a, b) => path.basename(b) === "package.json"),
    rename: conTrampa("rename", (a) => path.basename(a) === "package.json"),
  };
  const r = await D.instalarCarpeta(payload, app, { marca: "k", fs: sim, ...sinTiempo });
  assert.deepEqual(r.sinReemplazar, [{ ruta: path.join(app, "package.json"), motivo: "EPERM" }]);
  assert.equal(fs.readFileSync(path.join(app, "dist-electron", "motor.js"), "utf8"), "motor nuevo", "lo demás sí");
});

test("instalarCarpeta: un bloqueo pasajero se reintenta y no aparta nada", async () => {
  const { payload, app } = banco();
  fs.writeFileSync(path.join(app, "package.json"), "viejo");
  let intentos = 0;
  const sim = { ...fs, copyFile: conTrampa("copyFile", (_a, b) => path.basename(b) === "package.json" && intentos++ < 1) };
  const r = await D.instalarCarpeta(payload, app, { marca: "k", fs: sim, ...sinTiempo });
  assert.deepEqual([r.apartados, r.sinReemplazar], [[], []]);
  assert.equal(fs.readFileSync(path.join(app, "package.json"), "utf8"), "nuevo");
});

test("instalarCarpeta: sin lista de lo instalado (primera vez) no borra nada, y un .viejo- ajeno no se toca", async () => {
  const { payload, app } = banco();
  fs.writeFileSync(path.join(app, "de-una-version-vieja.js"), "x");
  fs.writeFileSync(path.join(app, "logs", "combined.log.viejo-zz"), "ajeno");
  fs.writeFileSync(path.join(app, "package.json.viejo-q1"), "apartado por una instalación anterior");
  await D.instalarCarpeta(payload, app, { marca: "k", ...sinTiempo });
  assert.equal(fs.existsSync(path.join(app, "de-una-version-vieja.js")), true);
  assert.equal(fs.existsSync(path.join(app, "logs", "combined.log.viejo-zz")), true);
  assert.equal(fs.existsSync(path.join(app, "package.json.viejo-q1")), false, "lo apartado de un archivo propio sí se limpia");
});

test("instalarCarpeta no usa ni una operación síncrona (la ventana sigue respondiendo) y avisa el avance en bytes hasta el total", async () => {
  const { payload, app } = banco();
  // Cualquier *Sync acá es la ventana congelada: tira.
  const sinSync = new Proxy(fs, {
    get: (o, n) => (typeof n === "string" && n.endsWith("Sync") ? () => assert.fail(`${n} bloquea la ventana`) : o[n]),
  });
  const medida = await D.medir(payload, sinSync);
  assert.equal(medida.bytes, "nuevo".length + "motor nuevo".length);
  let sumado = 0;
  let vueltas = 0;
  let sigue = true;
  const latir = () => sigue && (vueltas++, setImmediate(latir));
  setImmediate(latir);
  const avances = [];
  const r = await D.instalarCarpeta(payload, app, { marca: "k", fs: sinSync, medida, alAvanzar: (b) => avances.push([(sumado += b), vueltas]), ...sinTiempo });
  sigue = false;
  assert.equal(r.copiados, 2);
  assert.equal(sumado, medida.bytes);
  assert.ok(avances[1][1] > avances[0][1], "entre un archivo y otro el proceso atendió otras cosas");
});

test("instalarCarpeta cortada por la mitad: volver a llamarla deja todo lo nuevo, sin sobras de la versión vieja y sin tocar lo ajeno", async () => {
  const { payload, app } = banco();
  await D.instalarCarpeta(payload, app, { marca: "a", ...sinTiempo });
  // La versión siguiente cambia un archivo, trae uno nuevo y saca otro.
  fs.rmSync(path.join(payload, "dist-electron", "motor.js"));
  fs.writeFileSync(path.join(payload, "dist-electron", "a.js"), "a v3");
  fs.writeFileSync(path.join(payload, "package.json"), "paquete v3");
  // El corte: el primer archivo queda escrito a medias y el proceso no vuelve nunca (el callback no se llama).
  let cortado;
  const corte = new Promise((r) => (cortado = r));
  const sim = { ...fs, copyFile: (_o, d) => (fs.writeFileSync(d, "pa"), cortado(d)) };
  void D.instalarCarpeta(payload, app, { marca: "b", fs: sim, ...sinTiempo });
  assert.equal(fs.readFileSync(await corte, "utf8"), "pa");
  const r = await D.instalarCarpeta(payload, app, { marca: "c", ...sinTiempo });
  assert.deepEqual([r.copiados, r.quitados, r.sinReemplazar], [2, 1, []]);
  assert.equal(fs.readFileSync(path.join(app, "package.json"), "utf8"), "paquete v3");
  assert.deepEqual(fs.readdirSync(path.join(app, "dist-electron")), ["a.js"], "lo que la versión vieja traía y ésta no, se va igual");
  assert.equal(fs.readFileSync(path.join(app, "notas-de-otro.txt"), "utf8"), "ajeno");
  assert.equal(fs.readFileSync(path.join(app, "logs", "AvatarTools.log"), "utf8"), "log del MCP");
});
