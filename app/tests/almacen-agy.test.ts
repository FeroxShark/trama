// agy lee la sesión siempre del archivo del token cuando el archivo existe (electron/binario.ts, `fijarAlmacenAgy`): sin eso, un
// llavero lento o bloqueado lo pasa una hora al archivo y, si el login quedó sólo en el llavero, pide iniciar sesión de nuevo.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fijarAlmacenAgy, VAR_ALMACEN_AGY } from "../electron/binario.ts";

const TOKEN = path.join("/home/u", ".gemini", "antigravity-cli", "antigravity-oauth-token");
const hay = (f: string) => f === TOKEN;
const noHay = () => false;

test("con el archivo del token: fuerza el archivo", () => {
  const env: Record<string, string | undefined> = { HOME: "/home/u" };
  assert.equal(fijarAlmacenAgy(env, "/home/u", "linux", hay), true);
  assert.equal(env[VAR_ALMACEN_AGY], "1");
  assert.equal(VAR_ALMACEN_AGY, "AGY_CLI_FORCE_FILE_TOKEN_STORAGE");
});

test("sin el archivo del token: no toca nada (la sesión puede estar sólo en el llavero)", () => {
  const env: Record<string, string | undefined> = { HOME: "/home/u" };
  assert.equal(fijarAlmacenAgy(env, "/home/u", "linux", noHay), false);
  assert.equal(VAR_ALMACEN_AGY in env, false);
});

test("lo que ya eligió la persona no se pisa", () => {
  const env: Record<string, string | undefined> = { HOME: "/home/u", [VAR_ALMACEN_AGY]: "0" };
  assert.equal(fijarAlmacenAgy(env, "/home/u", "linux", hay), false);
  assert.equal(env[VAR_ALMACEN_AGY], "0");
});

test("en Windows no se fuerza", () => {
  const env: Record<string, string | undefined> = {};
  assert.equal(fijarAlmacenAgy(env, "C:\\Users\\u", "win32", () => true), false);
  assert.equal(VAR_ALMACEN_AGY in env, false);
});

test("el home sale del entorno si no se pasa", () => {
  const env: Record<string, string | undefined> = { HOME: "/home/u" };
  assert.equal(fijarAlmacenAgy(env, undefined, "linux", hay), true);
});
