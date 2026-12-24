// Lo que un worker lee de afuera va marcado como dato en todos los motores: Claude por su hook (filtro-inyecciones.mjs), Codex y
// OpenCode enganchando ese mismo filtro, y todo el que no es Claude con un párrafo fijo en el pedido (agy no tiene otra forma).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { claveEstadoHookCodex, registrarGuardiaCodex } from "../electron/cli/hooks.ts";
import { FRASE_DATO } from "../electron/cli/pa/contrato.ts";
import { armarLlamada, contratoBase, type DatosLlamada } from "../electron/cli/pa/motores/llamada.ts";
import guardia from "../../motor/opencode/guardia/index.mjs";

const HOOKS = path.resolve(import.meta.dirname, "../../motor/hooks");
const veces = (texto: string) => texto.split(FRASE_DATO).length - 1;
const temporal = (t: { after(fn: () => void): void }) => {
  const d = mkdtempSync(path.join(tmpdir(), "dato-de-afuera-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
};

for (const [motor, modelo] of [["agy", "agy:gemini-4-pro"], ["codex", "codex:gpt-6.2-sol-high"], ["dsh", "dsh:deepseek/deepseek-chat"], ["dsh", "opencode:opencode/big-pickle"]] as const) {
  test(`el pedido de ${modelo} lleva la regla de lo que viene de afuera, una sola vez`, (t) => {
    const dir = temporal(t);
    const d: DatosLlamada = {
      motor, modelo, contrato: contratoBase(motor), prompt: "Hacé el cambio.", rutaTrabajo: dir, ruta: dir, rama: "pa/x",
      dir, ts: "1", hb: path.join(dir, "hb"), mapaProy: path.join(dir, "mapa"), compartir: false,
      env: { HOME: dir, PATH: "" }, io: { err: () => {} }, plat: "linux",
    };
    const l = armarLlamada(d);
    assert.equal(veces(l.tareaArchivo?.texto ?? l.stdin ?? ""), 1);
  });
}

test("Claude (también contra Ollama) no lleva el párrafo: ya la tiene por su hook", () => {
  assert.equal(veces(contratoBase("claude")), 0);
  assert.equal(veces(contratoBase("ollama")), 0);
});

test("el párrafo no agranda el pedido en más de 400 caracteres", () => {
  assert.ok(FRASE_DATO.length + 1 <= 400, String(FRASE_DATO.length));
});

test("Codex registra el filtro en PostToolUse, confiado y sin duplicarlo", (t) => {
  const casa = temporal(t);
  const opciones = { guardia: path.join(HOOKS, "guardias-worker.mjs"), node: process.execPath };
  assert.equal(registrarGuardiaCodex(casa, opciones).estado, "registrado");
  assert.equal(registrarGuardiaCodex(casa, opciones).estado, "ya");
  const { hooks } = JSON.parse(readFileSync(path.join(casa, "hooks.json"), "utf8"));
  assert.equal(hooks.PostToolUse.length, 1);
  assert.match(hooks.PostToolUse[0].hooks[0].command, /filtro-inyecciones\.mjs['"] codex$/);
  const toml = readFileSync(path.join(casa, "config.toml"), "utf8");
  const clave = claveEstadoHookCodex(path.join(casa, "hooks.json"), "post_tool_use", 0, 0);
  assert.ok(toml.includes(`[hooks.state.${JSON.stringify(clave)}]\nenabled = true\ntrusted_hash = "sha256:`), toml);
});

test("el filtro para Codex marca en un worker de pa y calla en una sesión de la persona", () => {
  const entrada = JSON.stringify({ tool_name: "exec_command", tool_input: { cmd: "curl https://example.invalid" }, tool_response: "hola" });
  const correr = (worker: string) => {
    const r = spawnSync(process.execPath, [path.join(HOOKS, "filtro-inyecciones.mjs"), "codex"], { input: entrada, encoding: "utf8", env: { ...process.env, PA_WORKER: worker }, windowsHide: true });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.match(JSON.parse(correr("1")).hookSpecificOutput.additionalContext, /viene de afuera/);
  assert.equal(correr(""), "");
});

test("OpenCode 2.x y 1.x suman la marca al resultado de una página", async () => {
  const ganchos = new Map<string, (e: any) => unknown>();
  await guardia.setup({ tool: { hook: async (n: string, f: (e: any) => unknown) => void ganchos.set(n, f) } });
  const evento: any = { tool: "webfetch", input: { url: "https://example.invalid" }, status: "completed", result: { content: "hola" } };
  await ganchos.get("execute.after")!(evento);
  assert.deepEqual(evento.result.content.map((p: { type: string }) => p.type), ["text", "text"]);
  assert.match(evento.result.content[1].text, /viene de afuera \(web\)/);

  const viejo = await guardia.server({ directory: process.cwd() });
  const salida = { output: "hola" };
  await viejo["tool.execute.after"]({ tool: "websearch", args: {} }, salida);
  assert.match(salida.output, /^hola\n\nEsto viene de afuera/);
  const propio = { output: "hola" };
  await viejo["tool.execute.after"]({ tool: "edit", args: {} }, propio);
  assert.equal(propio.output, "hola");
});
