// Revisión adversaria (electron/auditor-cruzado.ts): el auditor de una rama es de otra familia que la que la escribió, entre los
// modelos que Ajustes > Modelos tiene habilitados; sin otra familia, queda lo de hoy; un modelo desactivado nunca se elige; un id
// que `argvAuditar` no acepta no se ofrece. Y la sugerencia de revisar antes de integrar (más de 300 líneas o archivos de seguridad).
import { test } from "node:test";
import assert from "node:assert/strict";
import { aceptaArgvAuditar, auditorCruzado, familiaRevisor, habilitadoParaAuditar, revisionSugerida } from "../electron/auditor-cruzado.ts";

const CLAUDE = "claude-sonnet-5-5";
// Gemini y ChatGPT: los ids con prefijo de la UI (`agy:…`, `codex:…`) todavía no pasan el formato de argvAuditar; ver el último test.
const GEMINI_PREFIJO = "agy:gemini-4-neon-high";
const CODEX = "codex:gpt-6.2-sol-high";
// Un id de Gemini que sí pasa el formato de argvAuditar (el que usa `partirGemini`), para probar la elección de punta a punta.
const GEMINI = "gemini-4-neon-high";
const DSH = "dsh:deepseek/deepseek-v4";
const OPENCODE = "opencode:opencode-go/kimi-k2";

test("familia de cada motor: Claude, Gemini y ChatGPT auditan; DeepSeek Harness y OpenCode no", () => {
  assert.equal(familiaRevisor(CLAUDE), "claude");
  assert.equal(familiaRevisor("sonnet"), "claude");
  assert.equal(familiaRevisor("opus[1m]"), "claude");
  assert.equal(familiaRevisor(GEMINI_PREFIJO), "gemini");
  assert.equal(familiaRevisor(GEMINI), "gemini");
  assert.equal(familiaRevisor(CODEX), "codex");
  assert.equal(familiaRevisor(DSH), null);
  assert.equal(familiaRevisor(OPENCODE), null);
  assert.equal(familiaRevisor(undefined), null);
});

test("rama escrita por Claude → audita un Gemini habilitado (la elección pura)", () => {
  assert.equal(auditorCruzado(CLAUDE, [CLAUDE, GEMINI]), GEMINI);
  // Con Gemini y ChatGPT habilitados, Gemini va primero.
  assert.equal(auditorCruzado(CLAUDE, [CLAUDE, CODEX, GEMINI]), GEMINI);
});

test("rama escrita por Gemini o ChatGPT → audita Claude", () => {
  assert.equal(auditorCruzado(GEMINI_PREFIJO, [CLAUDE, GEMINI, CODEX]), CLAUDE);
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
  // Gemini desactivado en la tabla de reparto: una rama de Claude no lo recibe, aunque esté en la lista de modelos.
  const desactivado = new Map<string, boolean>([
    [CLAUDE, true],
    [GEMINI, false],
  ]);
  const habilitados = [CLAUDE, GEMINI].filter((id) => habilitadoParaAuditar(id, desactivado));
  assert.deepEqual(habilitados, [CLAUDE]);
  assert.equal(auditorCruzado(CLAUDE, habilitados), null);
  // Habilitado en la tabla: ahora sí es el auditor.
  const habilitado = new Map<string, boolean>([[GEMINI, true]]);
  assert.equal(auditorCruzado(CLAUDE, [GEMINI].filter((id) => habilitadoParaAuditar(id, habilitado))), GEMINI);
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
  assert.equal(habilitadoParaAuditar(CLAUDE, tabla), true);
  assert.equal(habilitadoParaAuditar("claude-opus-5-5", tabla), true);
});

test("los ids con prefijo (`agy:`, `codex:`) no se ofrecen: argvAuditar todavía los rechaza", () => {
  // Pendiente: que `MODELO` en orquestacion.ts acepte `prefijo:modelo`. Hasta entonces la UI no los ofrece aunque la tabla diga que sí.
  assert.equal(aceptaArgvAuditar(GEMINI_PREFIJO), false);
  assert.equal(aceptaArgvAuditar(CODEX), false);
  assert.equal(habilitadoParaAuditar(GEMINI_PREFIJO, new Map([[GEMINI_PREFIJO, true]])), false);
  assert.equal(aceptaArgvAuditar(CLAUDE), true);
});

test("sugerir la revisión antes de integrar: más de 300 líneas o archivos de seguridad", () => {
  assert.equal(revisionSugerida({ lineas: 301, rutas: ["app/src/x.ts"] }), true);
  assert.equal(revisionSugerida({ lineas: 300, rutas: ["app/src/x.ts"] }), false);
  assert.equal(revisionSugerida({ lineas: 12, rutas: ["motor/hooks/guard.mjs"] }), true);
  assert.equal(revisionSugerida({ lineas: 12, rutas: ["motor/bin/permiso.ts"] }), true);
  assert.equal(revisionSugerida({ lineas: 12, rutas: ["app/electron/sudo-ruta.ts"] }), true);
  assert.equal(revisionSugerida({ lineas: 12, rutas: ["app/src/paneles/Ramas.tsx"] }), false);
});
