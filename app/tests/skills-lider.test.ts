// Las skills que un líder casi no usa van en «sólo nombre» (electron/skills-lider.ts): la elección sale del uso real, la persona manda y
// cada chat lleva siempre la misma lista.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { guardarApagados, settingsLider } from "../electron/apagados.ts";
import { archivoConfigSkills, ajustesDeClaude, archivoUsoSkills, pocoUsadas, refrescarUsoSkills, skillsDeLider, usoDeConsulta } from "../electron/skills-lider.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const pieza = (nombre: string, sesiones: number, usos: number, clase = "skill") => ({ clase, nombre, sesiones, usos });
const CONSULTA = {
  version: 1,
  sesiones: 40,
  comandos: { comandada: 4, compact: 90 },
  piezas: [
    pieza("usada", 40, 12), pieza("olvidada", 40, 0), pieza("casi-nada", 40, 2), pieza("comandada", 40, 0), pieza("nueva", 3, 0),
    pieza("plugin:suya", 40, 0), pieza("anthropic-skills:pdf", 40, 0), pieza("anthropic-skills:docx", 40, 0), pieza("docx", 0, 5), pieza("olvidada", 40, 0, "hook"),
  ],
};

function armar(t: TestContext) {
  const raiz = carpetaTemporal("skills-lider-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const [estado, dir, claude] = ["estado", "config", "claude"].map((n) => path.join(raiz, n)) as [string, string, string];
  for (const d of [estado, dir, claude]) mkdirSync(d);
  writeFileSync(archivoUsoSkills(estado), JSON.stringify(usoDeConsulta(CONSULTA)));
  return { estado, dir, claude, config: (x: unknown) => writeFileSync(archivoConfigSkills(dir), JSON.stringify(x)) };
}
const POCO = ["anthropic-skills:pdf", "casi-nada", "olvidada"];

test("sale del uso: ni las usadas, ni las recién llegadas, ni las de plugins", () => {
  assert.deepEqual(pocoUsadas(usoDeConsulta(CONSULTA)), POCO);
  assert.deepEqual(pocoUsadas(usoDeConsulta(CONSULTA), 1), ["anthropic-skills:pdf", "olvidada"]);
  for (const nada of [null, { error: "x" }, { ...CONSULTA, sesiones: 0 }]) assert.deepEqual(pocoUsadas(usoDeConsulta(nada)), [], "sin dato no se toca nada");
});

test("la persona manda: skills-lider.json y los skillOverrides de sus settings", (t) => {
  const { estado, dir, claude, config } = armar(t);
  const de = (o = {}) => skillsDeLider({ estado, dir, ajustes: ajustesDeClaude(claude, path.join(claude, "proyecto")), ...o });
  assert.deepEqual(de(), { fijar: POCO, soloNombre: POCO });
  config({ completas: ["olvidada"], solo_nombre: ["usada"] });
  assert.deepEqual(de().soloNombre, ["anthropic-skills:pdf", "casi-nada", "usada"]);
  config({ minimo_usos: 0 });
  assert.deepEqual(de().soloNombre, []);
  config({ activo: false, solo_nombre: ["usada"] });
  assert.deepEqual(de().soloNombre, []);
  writeFileSync(archivoConfigSkills(dir), "{roto");
  writeFileSync(path.join(claude, "settings.json"), JSON.stringify({ skillOverrides: { olvidada: "off" } }));
  assert.deepEqual(de().soloNombre, ["anthropic-skills:pdf", "casi-nada"], "una que la persona apagó no vuelve");
  writeFileSync(path.join(claude, "settings.local.json"), JSON.stringify({ skillOverrides: { "casi-nada": "on" } }));
  assert.ok(de().soloNombre.includes("casi-nada"), "un settings.local.json sólo vale en su carpeta");
  mkdirSync(path.join(claude, "proyecto", ".claude"), { recursive: true });
  writeFileSync(path.join(claude, "proyecto", ".claude", "settings.local.json"), JSON.stringify({ skillOverrides: { "casi-nada": "on" } }));
  assert.deepEqual(de().soloNombre, ["anthropic-skills:pdf"]);
  assert.deepEqual(skillsDeLider({ estado: path.join(estado, "no"), dir }), { soloNombre: [] }, "sin dato no se fija nada todavía");
});

test("la misma lista en todas las vueltas de un chat, aunque el uso cambie", (t) => {
  const { estado, dir } = armar(t);
  const uno = skillsDeLider({ estado, dir });
  const antes = settingsLider("{}", dir, uno.soloNombre);
  writeFileSync(archivoUsoSkills(estado), JSON.stringify({ version: 1, skills: { usada: [40, 0], olvidada: [40, 9] } }));
  const dos = skillsDeLider({ fijadas: uno.fijar, estado, dir });
  assert.deepEqual(dos, uno);
  assert.equal(settingsLider("{}", dir, dos.soloNombre), antes);
  assert.deepEqual(skillsDeLider({ estado, dir }).soloNombre, ["usada"], "uno nuevo sí toma el dato nuevo");
});

test("settingsLider: name-only junto con los hooks, y lo apagado sigue apagado", (t) => {
  const { dir } = armar(t);
  const leer = (f?: string) => JSON.parse(readFileSync(f!, "utf8"));
  const a = settingsLider(JSON.stringify({ hooks: { Stop: [] } }), dir, POCO);
  assert.deepEqual(leer(a), { hooks: { Stop: [] }, skillOverrides: Object.fromEntries(POCO.map((n) => [n, "name-only"])) });
  guardarApagados({ skills: ["olvidada"] }, dir);
  assert.deepEqual(leer(settingsLider(undefined, dir, POCO)).skillOverrides, { "anthropic-skills:pdf": "name-only", "casi-nada": "name-only", olvidada: "off" });
  // Los que nadie escribió en 60 días se van al guardar uno nuevo; el recién escrito queda.
  utimesSync(a!, new Date(0), new Date(0));
  const c = settingsLider("{}", dir, ["otra"]);
  assert.ok(!existsSync(a!) && existsSync(c!));
  assert.equal(readdirSync(dir).filter((n) => n.startsWith("settings-lider-")).length, 2);
});

test("un settings-lider que se reusa cuenta como recién usado: la poda no se lo saca a un chat vivo", (t) => {
  const { dir } = armar(t);
  const vivo = settingsLider("{}", dir, POCO)!;
  const dejado = settingsLider("{}", dir, ["dejada"])!;
  for (const f of [vivo, dejado]) utimesSync(f, new Date(0), new Date(0));
  assert.equal(settingsLider("{}", dir, POCO), vivo, "mismo contenido, mismo archivo");
  settingsLider("{}", dir, ["otra"]);
  assert.ok(existsSync(vivo), "se acaba de usar");
  assert.ok(!existsSync(dejado), "el que nadie usó se va");
});

test("si la consulta falla o no hay sesiones, no se repite hasta dentro de una hora", async (t) => {
  const { estado } = armar(t);
  const HORA = 3_600_000;
  const manana = Date.now() + 2 * 86_400_000;
  let pedidos = 0;
  let responde: () => unknown = () => ({ ...CONSULTA, sesiones: 0 });
  const historial = { ultimos: async () => (pedidos++, responde()) };
  const pedir = (ms: number) => refrescarUsoSkills(historial, estado, manana + ms);
  assert.deepEqual([await pedir(0), await pedir(60_000), await pedir(HORA - 1)], [false, false, false]);
  assert.equal(pedidos, 1);
  responde = () => {
    throw new Error("historial roto");
  };
  await assert.rejects(pedir(HORA), /historial roto/);
  assert.equal(await pedir(HORA + 60_000), false, "tampoco si tiró");
  assert.equal(pedidos, 2);
  responde = () => CONSULTA;
  assert.equal(await pedir(2 * HORA), true);
  assert.equal(pedidos, 3);
});

test("el resumen del uso se rehace una vez por día y un historial con error no lo pisa", async (t) => {
  const { estado } = armar(t);
  const f = archivoUsoSkills(estado);
  const pedidos: unknown[][] = [];
  const historial = (r: unknown) => ({ ultimos: async (...a: unknown[]) => (pedidos.push(a), r) });
  assert.equal(await refrescarUsoSkills(historial(CONSULTA), estado), false, "es de hoy");
  const manana = Date.now() + 2 * 86_400_000;
  const antes = readFileSync(f, "utf8");
  assert.equal(await refrescarUsoSkills(historial({ error: "x" }), estado, manana), false);
  assert.equal(readFileSync(f, "utf8"), antes);
  assert.equal(await refrescarUsoSkills(historial({ ...CONSULTA, piezas: [pieza("sola", 20, 1)] }), estado, manana + 3_600_000), true);
  assert.deepEqual(JSON.parse(readFileSync(f, "utf8")), { version: 1, skills: { sola: [20, 1] } });
  assert.deepEqual(pedidos, [[30, "lider"], [30, "lider"]]);
});
