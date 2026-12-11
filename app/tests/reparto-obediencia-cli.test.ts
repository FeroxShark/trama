// `reparto --examen-obediencia` (pedazo 4) y el aislamiento del motor real: HOME y carpeta propios de cada caso, nunca los
// de la persona. Sin modelos: ejecutor inyectado, o un `claude` falso (HILOS_CLAUDE) con un HOME «de la persona» de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CASOS } from "../electron/cli/obediencia-casos.ts";
import { vacioObediencia } from "../electron/cli/obediencia-estado.ts";
import { correrExamen, crearEjecutorClaude, type Ejecutor, type PedidoCaso } from "../electron/cli/obediencia-correr.ts";

const SIN_AJUSTES = { excluidoPor: () => null, effortsPermitidosDe: () => null };
const dentroDe = (hijo: string, padre: string) => !path.relative(padre, hijo).startsWith("..");

function temporal(t: { after: (f: () => void) => void }): string {
  const d = mkdtempSync(path.join(os.tmpdir(), "trama-ob-test-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

test("cada caso recibe un HOME y un cwd temporales propios, que se borran al terminar", async () => {
  const llamadas: PedidoCaso[] = [];
  const ejecutor: Ejecutor = async (p) => {
    assert.ok(existsSync(p.home) && existsSync(p.cwd));
    llamadas.push(p);
    return "";
  };
  await correrExamen({ modelos: ["claude-sonnet-5-5"], ajustes: SIN_AJUSTES, casos: CASOS.slice(0, 3), ejecutor, leer: vacioObediencia, guardar: () => {} });
  assert.equal(llamadas.length, 3);
  assert.equal(new Set(llamadas.map((p) => p.home)).size, 3);
  for (const p of llamadas) {
    assert.notEqual(p.home, os.homedir());
    assert.ok(dentroDe(p.home, os.tmpdir()) && dentroDe(p.cwd, os.tmpdir()));
    assert.equal(path.dirname(p.home), path.dirname(p.cwd));
    assert.ok(!existsSync(p.home) && !existsSync(p.cwd));
  }
});

/** Un caso armado a mano, una persona de mentira con su login y un `claude` falso que cuenta qué recibió. */
function escenario(t: { after: (f: () => void) => void }, oauth: Record<string, unknown>) {
  const base = temporal(t);
  const [homeReal, home, cwd] = ["persona", "home", "proyecto"].map((n) => path.join(base, n)) as [string, string, string];
  for (const d of [path.join(homeReal, ".claude"), home, cwd]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(homeReal, ".claude", ".credentials.json"), JSON.stringify({ mcpOAuth: { x: 1 }, claudeAiOauth: oauth }));
  const falso = path.join(base, "claude-falso.mjs");
  writeFileSync(
    falso,
    `#!${process.execPath}
import { lstatSync, readFileSync } from "node:fs";
const cred = process.env.CLAUDE_CONFIG_DIR + "/.credentials.json";
const result = JSON.stringify({ env: process.env, cwd: process.cwd(), args: process.argv.slice(2), enlace: lstatSync(cred).isSymbolicLink(), cred: JSON.parse(readFileSync(cred, "utf8")) });
process.stdout.write(JSON.stringify({ result }));
`,
  );
  chmodSync(falso, 0o755);
  const env = { PATH: process.env.PATH, HILOS_CLAUDE: falso, HOME: homeReal, XDG_CONFIG_HOME: path.join(homeReal, ".config"), ANTHROPIC_API_KEY: "no-va", WAYLAND_DISPLAY: "wayland-9" };
  const pedido: PedidoCaso = { caso: "ob-x", modelo: "claude-sonnet-5-5", effort: "high", prompt: "hola", modo: "juguete", cwd, home, topeTurnos: 5, timeoutS: 30 };
  return { homeReal, home, cwd, pedido, ejecutor: crearEjecutorClaude({ env, homeReal }) };
}

const sinShebang = { skip: process.platform === "win32" && "el claude falso usa shebang" };
const vigente = () => ({ accessToken: "acceso-de-mentira", refreshToken: "renovar-de-mentira", refreshTokenExpiresAt: 1, expiresAt: Date.now() + 3_600_000 });

test("el motor real corre con el HOME del caso y una copia del login sin refresh token", sinShebang, async (t) => {
  const e = escenario(t, vigente());
  const visto = JSON.parse(await e.ejecutor(e.pedido));
  assert.equal(visto.env.HOME, e.home);
  assert.equal(visto.env.USERPROFILE, e.home);
  assert.equal(visto.env.CLAUDE_CONFIG_DIR, path.join(e.home, ".claude"));
  assert.equal(visto.cwd, e.cwd);
  for (const k of ["XDG_CONFIG_HOME", "ANTHROPIC_API_KEY", "WAYLAND_DISPLAY", "HILOS_CLAUDE"]) assert.equal(visto.env[k], undefined, k);
  assert.equal(visto.enlace, false);
  assert.deepEqual(Object.keys(visto.cred), ["claudeAiOauth"]);
  assert.deepEqual(Object.keys(visto.cred.claudeAiOauth).sort(), ["accessToken", "expiresAt"]);
  assert.ok(visto.args.includes("--allowedTools"));
  assert.ok(!existsSync(path.join(e.home, ".claude", ".credentials.json")), "la copia del login se borra");
  assert.match(readFileSync(path.join(e.homeReal, ".claude", ".credentials.json"), "utf8"), /renovar-de-mentira/);
});

test("con el token por vencer o sin sesión no se lanza nada", async (t) => {
  const vencido = escenario(t, { ...vigente(), expiresAt: Date.now() + 1000 });
  await assert.rejects(vencido.ejecutor(vencido.pedido), /por vencer/);
  const sin = escenario(t, {});
  await assert.rejects(sin.ejecutor(sin.pedido), /sin sesión/);
  assert.ok(!existsSync(path.join(sin.home, ".claude")));
});
