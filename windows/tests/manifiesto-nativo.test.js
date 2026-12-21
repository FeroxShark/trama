"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { entornoWindows } = require("../src/entorno-windows");
const { crearLimpiezaNativa } = require("../src/manifiesto-nativo");

const modo = "desinstalar";
const skillId = "win-nativo-skill";
const hooksId = "win-nativo-hooks";

function preparar(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "Trama Ana "));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const local = path.join(home, "AppData", "Local");
  const win = entornoWindows({ USERPROFILE: home, LOCALAPPDATA: local, APPDATA: path.join(home, "AppData", "Roaming") });
  const limpieza = crearLimpiezaNativa({
    win: { ...win, expandir: (r) => win.expandir(r).replaceAll("\\", path.sep), registro: { hay: async () => false } },
    estado: { cargar: () => ({}), guardar: () => {} },
    version: "0.2.13",
  });
  const skill = path.join(home, ".claude", "skills", "trama-orquestar");
  const settings = path.join(home, ".claude", "settings.json");
  fs.mkdirSync(skill, { recursive: true });
  const raiz = path.join(local, "trama").replaceAll("\\", "/");
  const comando = (nombre) => `"${raiz}/node/node.exe" "${raiz}/app/hooks/${nombre}.mjs"`;
  async function paraQuitar() {
    const plan = await limpieza.planificar({ modo });
    return plan.items.filter((i) => i.accion === "quitar").map((i) => i.id);
  }
  return { skill, settings, comando, paraQuitar, limpieza };
}

test("desinstalar ofrece y quita juntos la skill marcada y el hook de Trama", async (t) => {
  const { expandir } = entornoWindows({ USERPROFILE: "C:\\Ana", LOCALAPPDATA: "C:\\Ana\\AppData\\Local", APPDATA: "C:\\Ana\\AppData\\Roaming" });
  const skill = expandir("%USERPROFILE%\\.claude\\skills\\trama-orquestar");
  const settings = expandir("%USERPROFILE%\\.claude\\settings.json");
  const command = expandir("node %LOCALAPPDATA%\\trama\\app\\hooks\\destructive-guard.mjs");
  const disco = new Map([
    [skill, "carpeta"],
    [path.join(skill, ".de-trama"), ""],
    [settings, JSON.stringify({ language: "es", hooks: { PreToolUse: [{ hooks: [{ type: "command", command }] }] } })],
  ]);
  const tipo = async (ruta) => disco.get(ruta) === "carpeta" ? "carpeta" : disco.has(ruta) ? "archivo" : null;
  const borrar = async (ruta) => {
    for (const r of disco.keys()) if (r === ruta || r.startsWith(ruta + path.sep)) disco.delete(r);
  };
  // La limpieza lee y reemplaza settings.json directamente con fs/promises.
  t.mock.method(fs.promises, "readFile", async (ruta) => disco.get(ruta));
  t.mock.method(fs.promises, "writeFile", async (ruta, texto) => disco.set(ruta, texto));
  t.mock.method(fs.promises, "rename", async (de, a) => {
    disco.set(a, disco.get(de));
    disco.delete(de);
  });
  t.mock.method(fs.promises, "rm", borrar);
  const limpieza = crearLimpiezaNativa({
    win: { expandir, tipo, borrar, registro: { hay: async () => false } },
    estado: { cargar: () => ({}), guardar: () => {} },
    version: "0.2.13",
  });
  const plan = await limpieza.planificar({ modo });
  const ids = plan.items.filter((i) => i.accion === "quitar").map((i) => i.id);
  assert.deepEqual(new Set(ids), new Set([skillId, hooksId]));
  await limpieza.ejecutar({ modo, ids });
  assert.ok(!disco.has(skill));
  assert.deepEqual(JSON.parse(disco.get(settings)), { language: "es" });
});

test("Quitar todo eso saca sólo el hook de Trama de un grupo mixto y conserva el resto de settings.json", async (t) => {
  const { settings, comando, paraQuitar, limpieza } = preparar(t);
  const ajeno = { type: "command", command: 'node "D:/mis hooks/destructive-guard.mjs"', timeout: 12 };
  const grupo = { matcher: "Bash|PowerShell", hooks: [ajeno] };
  const previo = { language: "es", hooks: { PreToolUse: [grupo] } };
  const instalado = structuredClone(previo);
  instalado.hooks.PreToolUse[0].hooks.push({ type: "command", command: comando("destructive-guard") });
  fs.writeFileSync(settings, JSON.stringify(instalado));
  const ids = await paraQuitar();
  assert.deepEqual(ids, [hooksId]);
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, "utf8")), instalado);
  await limpieza.ejecutar({ modo, ids });
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, "utf8")), previo);
  assert.deepEqual(await paraQuitar(), []);
});

test("quita los grupos que vació y recupera el comando de la barra de estado con sus comillas", async (t) => {
  const { settings, comando, paraQuitar, limpieza } = preparar(t);
  const statusLine = { type: "command", command: 'node "D:/mis cosas/barra.js"', padding: 2 };
  const envuelto = comando("statusline-espejo") + ' --comando "' + statusLine.command.replaceAll('"', '\\"') + '"';
  const nota = comando("nota-compactar").replaceAll("/", "\\") + " --umbral 45000 --base 100000";
  const hooks = { PreCompact: [{ hooks: [{ type: "command", command: nota }] }] };
  fs.writeFileSync(settings, JSON.stringify({ statusLine: { ...statusLine, command: envuelto }, hooks }));
  await limpieza.ejecutar({ modo, ids: await paraQuitar() });
  assert.deepEqual(JSON.parse(fs.readFileSync(settings, "utf8")), { statusLine });
});

test("no reescribe JSON inválido ni comandos ajenos que mencionan la ruta de Trama", async (t) => {
  const { settings, comando, paraQuitar, limpieza } = preparar(t);
  const hooks = [{ command: "echo " + comando("destructive-guard") }, { command: comando("mio") }];
  for (const texto of ["{roto", JSON.stringify({ hooks: { PreToolUse: [{ hooks }] } })]) {
    fs.writeFileSync(settings, texto);
    assert.deepEqual(await paraQuitar(), []);
    await limpieza.ejecutar({ modo, ids: [hooksId] });
    assert.equal(fs.readFileSync(settings, "utf8"), texto);
  }
});

test("conserva la skill de la persona sin .de-trama aunque le pidan borrarla", async (t) => {
  const { skill, paraQuitar, limpieza } = preparar(t);
  const archivo = path.join(skill, "SKILL.md");
  fs.writeFileSync(archivo, "mía");
  assert.deepEqual(await paraQuitar(), []);
  await limpieza.ejecutar({ modo, ids: [skillId] });
  assert.equal(fs.readFileSync(archivo, "utf8"), "mía");
});

test("quita la skill marcada sólo al confirmar la desinstalación", async (t) => {
  const { skill, paraQuitar, limpieza } = preparar(t);
  fs.writeFileSync(path.join(skill, ".de-trama"), "");
  const ids = await paraQuitar();
  assert.deepEqual(ids, [skillId]);
  await limpieza.ejecutar({ modo: "restos", ids });
  await limpieza.ejecutar({ modo, ids: [] });
  assert.ok(fs.existsSync(skill));
  await limpieza.ejecutar({ modo, ids });
  assert.ok(!fs.existsSync(skill));
});

test("vuelve a exigir la marca si cambió la carpeta entre el plan y la confirmación", async (t) => {
  const { skill, paraQuitar, limpieza } = preparar(t);
  const marca = path.join(skill, ".de-trama");
  fs.writeFileSync(marca, "");
  const ids = await paraQuitar();
  fs.unlinkSync(marca);
  fs.mkdirSync(marca);
  const { resultados } = await limpieza.ejecutar({ modo, ids });
  assert.deepEqual(resultados, [{ id: skillId, estado: "ajeno" }]);
  assert.ok(fs.existsSync(skill));
});
