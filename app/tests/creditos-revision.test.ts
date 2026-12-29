// Los créditos de Claude: lo que la pantalla promete, cambiar la clave y empezar de nuevo una cuenta perdida. Sin clave real.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { archivoLibro, leerLibro, marcaLibro } from "../electron/cli/pa/creditos-claude.ts";
import { conectarCreditos, empezarCuentaCreditos, ponerModoCreditos } from "../electron/creditos-claude-ajustes.ts";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function caso() {
  const casa = carpetaTemporal("trama-creditos-revision-");
  const env = { HOME: casa, USERPROFILE: casa, XDG_CONFIG_HOME: path.join(casa, ".config"), LOCALAPPDATA: path.join(casa, "local"), TRAMA_CLAVES: path.join(casa, "claves.env") };
  Object.assign(process.env, env);
  return { env, home: casa, plat: process.platform === "win32" ? ("win32" as const) : ("linux" as const), state: path.join(casa, "estado"), io: { out: () => {}, err: () => {} } };
}
const modo = async (): Promise<string> => {
  const f = (await import("../electron/modelos-config.ts")).rutaModelos();
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")).creditosClaude ?? "nunca") : "nunca";
};

test("la letra chica no promete de más: es un freno de Trama, y cada computadora cuenta lo suyo", () => {
  assert.match(es["cr.margen"], /freno de Trama.*saldo/);
  assert.doesNotMatch(es["cr.margen"], /para no pasarse/);
  assert.match(es["cr.chica"], /dos computadoras/);
  assert.match(en["cr.margen"], /brake.*balance/);
  assert.match(en["cr.chica"], /two computers/);
});

test("conectar no prende el gasto; cambiar una clave que ya estaba conserva lo elegido", async () => {
  const x = caso();
  await conectarCreditos(x, "sk-ant-api03-clave-de-mentira-numero-uno");
  assert.equal(await modo(), "nunca");
  await ponerModoCreditos(x, "siempre");
  await conectarCreditos(x, "sk-ant-api03-clave-de-mentira-numero-dos");
  assert.equal(await modo(), "siempre");
});

test("con la anotación del gasto rota se puede empezar de nuevo y queda apagado; con la sana no se toca", async () => {
  const x = caso();
  await conectarCreditos(x, "sk-ant-api03-clave-de-mentira-numero-uno");
  await ponerModoCreditos(x, "siempre");
  mkdirSync(x.state, { recursive: true });
  const sana = JSON.stringify({ cargos: [{ usd: 40, t: Date.now() }], reservas: {} });
  writeFileSync(archivoLibro(x.state), sana);
  await empezarCuentaCreditos(x);
  assert.equal(readFileSync(archivoLibro(x.state), "utf8"), sana);
  assert.equal(await modo(), "siempre");
  writeFileSync(archivoLibro(x.state), "{roto");
  writeFileSync(marcaLibro(x.state), "");
  assert.equal(leerLibro(x.state), null);
  await empezarCuentaCreditos(x);
  assert.deepEqual(leerLibro(x.state), { cargos: [], reservas: {} });
  assert.equal(await modo(), "nunca");
});
