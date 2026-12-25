// El `pa` de TS entero (proceso aparte, claude/agy/codex/opencode falsos) en los recorridos que no cubre otra prueba: lanzar con
// otros motores y su límite de cupo, ollama, la cola de un puesto ocupado, PREGUNTA/PROBAR y los rechazos de uso. No compara contra
// el bash: está congelado y el TS hace otra cosa a propósito (--tipo, ramas vacías, contrato nuevo).
import assert from "node:assert/strict";
import { chmodSync, writeFileSync } from "node:fs";
import path from "node:path";
import { testPosix as test } from "./plataforma.ts";
import { correr, type Caso, type Contexto, type Paso } from "./paridad/arnes.ts";
import { ponerGuion } from "./paridad/casos-lanzar.ts";

const PA = [process.execPath, path.join(import.meta.dirname, "..", "electron", "cli", "pa.ts")];
const FALSO_CLAUDE = path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs");
const FALSO_OTRO = path.join(import.meta.dirname, "paridad", "otro-falso.mjs");
const M = "claude-sonnet-5-5";
const BRIEF = "Objetivo: x\nArchivos: a.ts\nListo cuando: pasa el test\nCómo verificar: npm test\nNo tocar: b.ts";
const BLOQUE = "RESULTADO: hice x.\nARCHIVOS: a.ts\nVERIFICACION: npm test\n  ok 3 tests\nDECISION: nada\nSIGUE: nada";

const shim = (c: Contexto, nombre: string, script: string) => {
  const f = path.join(c.raiz, "shim", nombre);
  writeFileSync(f, `#!/bin/sh\n${script}\n`);
  chmodSync(f, 0o755);
};
const motores = (c: Contexto) => {
  for (const p of ["agy", "codex", "opencode", "dsh"]) shim(c, p, `exec "${process.execPath}" "${FALSO_OTRO}" ${p} "$@"`);
};
const guion = (result: string) => (c: Contexto) =>
  ponerGuion(c, [{ json: { type: "result", subtype: "success", is_error: false, result, session_id: "@SID@", num_turns: 3, duration_ms: 4200, total_cost_usd: 0.1 } }]);

function pa(x: Omit<Caso, "nombre">) {
  const r = correr({ nombre: "punta", ...x, env: { TRAMA_PA: "ts", TRAMA_GO_SIN_RED: "1", ...(x.env as Record<string, string> | undefined) } }, PA);
  const esperado = x.pasos ? x.pasos.map((p) => p.rc) : [x.rc];
  esperado.forEach((rc, i) => {
    if (rc !== undefined) assert.equal(r.pasos[i]!.rc, rc, `paso ${i + 1}: ${r.pasos[i]!.stderr}`);
  });
  return r;
}

/** Las filas de medicion.tsv como {columna: valor}. */
function medicion(estado: Record<string, string>): Record<string, string>[] {
  const [cab = "", ...filas] = (estado["medicion.tsv"] ?? "").split("\n").filter(Boolean);
  const cols = cab.split("\t");
  return filas.map((f) => Object.fromEntries(f.split("\t").map((v, i) => [cols[i]!, v])));
}

const lanza = (modelo: string) => ["demo", "--sin-jefe", "-m", modelo, BRIEF];

for (const [motor, modelo] of [["agy", "gemini-4-argon-medium"], ["codex", "codex:gpt-6-sol-medium"]] as const) {
  test(`${motor}: lanza en un worktree, devuelve el resultado y lo mide`, { timeout: 120_000 }, () => {
    const r = pa({ preparar: motores, args: lanza(modelo), rc: 0 });
    assert.match(r.pasos[0]!.stdout, /RESULTADO: hice x\./);
    assert.equal(medicion(r.estado)[0]!.is_error, "false");
  });
}

for (const [motor, modelo, rc] of [["agy", "gemini-4-argon-low", 1], ["codex", "codex:gpt-6-astra-high", 1], ["opencode", "opencode:opencode/big-pickle", 97]] as const) {
  test(`${motor}: el límite de cupo falla con ${rc}, avisa cómo seguir y no cuenta contra el modelo`, { timeout: 120_000 }, () => {
    const r = pa({ preparar: motores, env: { FALSO_MODO: "cupo" }, args: lanza(modelo), rc });
    assert.match(r.pasos[0]!.stderr, /lo marqué como agotado/);
    assert.match(r.pasos[0]!.stderr, /--seguir-con /);
    assert.equal(medicion(r.estado)[0]!.is_error, "", "un corte por cupo no es un error del modelo");
  });
}

test("codex sin sesión: cae a Claude", { timeout: 120_000 }, () => {
  const r = pa({ preparar: motores, env: { FALSO_MODO: "sin-login" }, args: lanza("codex:gpt-6-sol-medium"), rc: 78 });
  assert.ok(r.argvClaude.length >= 1, "el que corre es el claude");
  assert.match(r.pasos[0]!.stderr, /codex/i);
});

test("ollama: corre el claude contra el servidor local", { timeout: 120_000 }, () => {
  const r = pa({ preparar: guion(BLOQUE), env: { PA_ASYNC: "1" }, args: lanza("ollama:qwen3-coder:30b"), rc: 0 });
  assert.equal(r.argvClaude.length, 1);
  assert.match(r.argvClaude[0]!, /qwen3-coder:30b/);
});

test("puesto ocupado: el primer plano sale 75 y un --async hace cola y arranca solo", { timeout: 120_000 }, () => {
  const esperar: Paso = { args: ["--esperar", "demo", "--timeout", "60"] };
  const r = pa({
    // el claude del sandbox tarda 6 s con «comando largo»: deja un worker vivo ese rato
    preparar: (c) => shim(c, "claude", `case "$*" in *"comando largo"*) sleep 6 ;; esac\nexec "${process.execPath}" "${FALSO_CLAUDE}" "$@"`),
    env: { PA_PUESTOS: "1" },
    pasos: [
      { args: ["demo", "--sin-jefe", "--async", "--tipo", "mecanico", "-m", M, "comando largo"], rc: 0 },
      // sale por timeout: le da tiempo a escribir su .running
      { args: ["--esperar", "demo", "--timeout", "1"] },
      { args: ["demo", "--sin-jefe", "--tipo", "mecanico", "-m", M, "otra"], rc: 75 },
      { args: ["demo", "--sin-jefe", "--async", "--tipo", "mecanico", "-m", M, "en cola"], rc: 0 },
      esperar,
      esperar,
    ],
  });
  assert.equal(r.argvClaude.length, 2, "corren el primero y el encolado, no el rechazado");
});

test("PREGUNTA y PROBAR del worker llegan al resultado", { timeout: 120_000 }, () => {
  const con = `${BLOQUE.replace("DECISION: nada", "DECISION: Decidir cómo se publica.")}\n\nPREGUNTA: ¿Publico ya?\nOPCION: Sí\nOPCION: No\nDEFECTO: 1\nPROBAR: abrir la pantalla nueva`;
  const r = pa({ preparar: guion(con), args: ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], rc: 0 });
  assert.match(r.pasos[0]!.stdout, /PREGUNTA: ¿Publico ya\?/);
  assert.match(r.pasos[0]!.stdout, /PROBAR: abrir la pantalla nueva/);
});

test("un proyecto que no existe se dice antes de pedir --tipo", { timeout: 120_000 }, () => {
  const r = pa({ args: ["fantasma", "--sin-jefe", "x"], rc: 1 });
  assert.match(r.pasos[0]!.stderr, /no encontré 'fantasma'/);
  assert.doesNotMatch(r.pasos[0]!.stderr, /falta --tipo/);
});

test("rechazos de flags que el motor no tiene: salen 2 sin lanzar", { timeout: 120_000 }, () => {
  const r = pa({
    preparar: motores,
    pasos: [
      { args: ["demo", "--sin-jefe", "--tipo", "mecanico", "-m", "agy:gpt-oss-120b-medium", "--max-budget-usd", "1", "x"], rc: 2 },
      { args: ["demo", "--sin-jefe", "--tipo", "mecanico", "-m", "ollama:x", "--effort", "high", "x"], rc: 2 },
    ],
  });
  assert.match(r.pasos[0]!.stderr, /--max-budget-usd no va/);
  assert.match(r.pasos[1]!.stderr, /un modelo local no tiene effort/);
  assert.equal(r.argvClaude.length, 0);
});
