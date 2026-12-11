// Revisión adversaria (electron/auditor-cruzado.ts): el auditor de una rama es de otra familia que la que la escribió, entre los
// modelos que Ajustes > Modelos tiene habilitados; sin otra familia, queda lo de hoy; un modelo desactivado nunca se elige. Y la
// sugerencia de revisar antes de integrar (más de 300 líneas o archivos de seguridad).
import { test } from "node:test";
import assert from "node:assert/strict";
import { auditorCruzado, familiaRevisor, habilitadoParaAuditar, revisionSugerida } from "../electron/auditor-cruzado.ts";

const CLAUDE = "claude-sonnet-5-5";
const GEMINI = "agy:gemini-4-neon-high";
const CODEX = "codex:gpt-6.2-sol-high";
const DSH = "dsh:deepseek/deepseek-v4";
const OPENCODE = "opencode:opencode-go/kimi-k2";

test("familia de cada motor: Claude, Gemini y ChatGPT auditan; DeepSeek Harness y OpenCode no", () => {
  assert.equal(familiaRevisor(CLAUDE), "claude");
  assert.equal(familiaRevisor("sonnet"), "claude");
  assert.equal(familiaRevisor("opus[1m]"), "claude");
  assert.equal(familiaRevisor(GEMINI), "gemini");
  assert.equal(familiaRevisor("gemini-4-neon-high"), "gemini");
  assert.equal(familiaRevisor(CODEX), "codex");
  assert.equal(familiaRevisor(DSH), null);
  assert.equal(familiaRevisor(OPENCODE), null);
  assert.equal(familiaRevisor(undefined), null);
});

test("rama escrita por Claude → audita un Gemini habilitado", () => {
  assert.equal(auditorCruzado(CLAUDE, [CLAUDE, GEMINI]), GEMINI);
  // Con Gemini y ChatGPT habilitados, Gemini va primero.
  assert.equal(auditorCruzado(CLAUDE, [CLAUDE, CODEX, GEMINI]), GEMINI);
});

test("rama escrita por Gemini o ChatGPT → audita Claude", () => {
  assert.equal(auditorCruzado(GEMINI, [CLAUDE, GEMINI, CODEX]), CLAUDE);
  assert.equal(auditorCruzado(CODEX, [CLAUDE, GEMINI, CODEX]), CLAUDE);
});

test("autor de otro motor (DeepSeek Harness) → cualquier familia habilitada sirve", () => {
  assert.equal(auditorCruzado(DSH, [GEMINI, CLAUDE]), CLAUDE);
});

test("sin otra familia habilitada → null: queda «Auditar» como hoy", () => {
  assert.equal(auditorCruzado(CLAUDE, [CLAUDE]), null);
  assert.equal(auditorCruzado(CLAUDE, []), null);
  assert.equal(auditorCruzado(CLAUDE, [DSH, OPENCODE]), null);
});

test("un modelo desactivado en Ajustes nunca se elige como auditor", () => {
  // Gemini desactivado en la tabla de reparto, ChatGPT habilitado: el auditor de una rama de Claude es ChatGPT, nunca Gemini.
  const permitidos = new Map<string, boolean>([
    [CLAUDE, true],
    [GEMINI, false],
    [CODEX, true],
  ]);
  const habilitados = [CLAUDE, GEMINI, CODEX].filter((id) => habilitadoParaAuditar(id, permitidos));
  assert.deepEqual(habilitados, [CLAUDE, CODEX]);
  assert.equal(auditorCruzado(CLAUDE, habilitados), CODEX);
  // Todo desactivado salvo Claude: no hay otra familia, así que null.
  const solo = new Map<string, boolean>([
    [GEMINI, false],
    [CODEX, false],
  ]);
  assert.equal(auditorCruzado(CLAUDE, [CLAUDE, GEMINI, CODEX].filter((id) => habilitadoParaAuditar(id, solo))), null);
});

test("sin la tabla de Ajustes: sólo Claude es habilitado (lo de hoy); Gemini y ChatGPT no", () => {
  assert.equal(habilitadoParaAuditar(CLAUDE, null), true);
  assert.equal(habilitadoParaAuditar(GEMINI, null), false);
  assert.equal(habilitadoParaAuditar(CODEX, null), false);
  assert.equal(habilitadoParaAuditar(DSH, new Map([[DSH, true]])), false);
});

test("la tabla manda sobre la familia: un id que no está en ella sólo vale si es Claude", () => {
  const tabla = new Map<string, boolean>([[GEMINI, true]]);
  assert.equal(habilitadoParaAuditar(GEMINI, tabla), true);
  assert.equal(habilitadoParaAuditar(CODEX, tabla), false);
  assert.equal(habilitadoParaAuditar(CLAUDE, tabla), true);
});

test("sugerir la revisión antes de integrar: más de 300 líneas o archivos de seguridad", () => {
  assert.equal(revisionSugerida({ lineas: 301, rutas: ["app/src/x.ts"] }), true);
  assert.equal(revisionSugerida({ lineas: 300, rutas: ["app/src/x.ts"] }), false);
  assert.equal(revisionSugerida({ lineas: 12, rutas: ["motor/hooks/guard.mjs"] }), true);
  assert.equal(revisionSugerida({ lineas: 12, rutas: ["motor/bin/permiso.ts"] }), true);
  assert.equal(revisionSugerida({ lineas: 12, rutas: ["app/electron/sudo-ruta.ts"] }), true);
  assert.equal(revisionSugerida({ lineas: 12, rutas: ["app/src/paneles/Ramas.tsx"] }), false);
});
