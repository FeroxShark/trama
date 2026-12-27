import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { cmdEsperar } from "../electron/cli/pa/async.ts";
import { autopsia } from "../electron/cli/pa/autopsia.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { lanzarClaude, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { plataformaActual } from "../electron/rutas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function preparar(t: TestContext) {
  const raiz = carpetaTemporal("pa-autopsia-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta);
  const state = path.join(raiz, "estado");
  let salida = "";
  const pa: Pa = {
    home: raiz, state, lockdir: path.join(state, "lock"), bin: path.join(raiz, "bin"),
    env: { PATH: "" }, plat: plataformaActual(), plan: "pro", autocompact: null,
    io: { out: (s) => { salida += s; }, err: () => {} },
    puestos: 3, tope: 10, ramWorkerMb: 2048, ramReservaMb: 6144, ramRecienMin: 3,
  };
  const c: Corrida = {
    proyecto: "demo", slug: "demo", ts: "20261211-000000-1", ruta, rutaTrabajo: ruta,
    rama: "", base: "", origen: "", puesto: "aca", leer: false, usaWorktree: false, tengoLock: true,
    modelo: "sonnet", esfuerzo: "high", cuenta: "claude", tarea: "prueba", tareaJefe: "prueba",
    lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001", resume: false, conMcp: false,
    maxTurns: "", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false,
  };
  return {
    pa, c,
    salida: () => salida,
    archivo: () => path.join(state, c.slug, `${c.ts}.autopsia.md`),
  };
}

test("rc 1: guarda la autopsia con las últimas herramientas y errores y la anuncia al esperar", async (t) => {
  const { pa, c, salida, archivo } = preparar(t);
  c.async = true;
  const herramientas = ["Read", "Grep", "Glob", "Bash", "Edit", "Write"];
  const transcript = [
    ...herramientas.map((name) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name }] } })),
    "Error descartado por el tope",
    ...Array.from({ length: 14 }, (_, i) => `Error de prueba ${i + 1}`),
    "permission denied",
    "línea normal",
  ].join("\n");
  const rc = await lanzarClaude(pa, c, {
    senalesProceso: false,
    ejecutar: async (l) => {
      mkdirSync(path.dirname(l.transcript), { recursive: true });
      writeFileSync(l.transcript, transcript);
      writeFileSync(l.out.replace(/\.json$/, ".stream.jsonl"), "Error de un intento anterior");
      writeFileSync(l.out, JSON.stringify({
        result: "RESULTADO: falló.\n**FRENÓ:** Se cayó el test.\nFALTA: Confirmar la ruta.",
        num_turns: 3,
        duration_ms: 2500,
      }));
      return 1;
    },
  });
  assert.equal(rc, 1);
  const informe = readFileSync(archivo(), "utf8");
  assert.match(informe, /rc: 1 \(el worker falló\)/);
  assert.match(informe, /Modelo: sonnet · Effort: high · Motor: claude/);
  assert.match(informe, /Turnos: 3 · Duración: 2.5 s/);
  assert.match(informe, /    Grep\n    Glob\n    Bash\n    Edit\n    Write\n/);
  assert.match(informe, /    Error de prueba 1\n/);
  assert.match(informe, /    Error de prueba 14\n    permission denied\n/);
  assert.match(informe, /Se cayó el test\./);
  assert.match(informe, /Confirmar la ruta\./);
  assert.doesNotMatch(informe, /    Read\n|descartado|línea normal|intento anterior/);
  const aviso = `autopsia: ${archivo()}\n`;
  assert.ok(salida().endsWith(aviso));
  const largo = salida().length;
  assert.equal(await cmdEsperar(pa, [c.slug, "--id", c.ts]), 1);
  assert.ok(salida().slice(largo).endsWith(aviso));

  const codex = autopsia({
    proj: c.slug, id: c.ts, rc: 1,
    salidaJson: { modelo: "codex:prueba-xhigh", motor: "codex", subtype: "error_max_turns" },
  });
  assert.match(codex, /Effort: xhigh · Motor: codex/);
  assert.match(codex, /Tope de turnos: sí/);
});

test("rc 0: con RESULTADO limpio se omite el informe y un FRENÓ real lo activa", async (t) => {
  const { pa, c, salida, archivo } = preparar(t);
  const correr = (result: string) => lanzarClaude(pa, c, {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.out, JSON.stringify({ result }));
      return 0;
    },
  });
  assert.equal(await correr("RESULTADO: listo.\nFRENÓ: nada"), 0);
  assert.ok(!existsSync(archivo()));
  assert.doesNotMatch(salida(), /autopsia:/);

  c.ts = "20261211-000000-2";
  assert.equal(await correr("RESULTADO: listo.\nFRENÓ: El servidor tardó."), 0);
  assert.match(readFileSync(archivo(), "utf8"), /El servidor tardó\./);
});

test("rc 78: sin RESULTADO ni transcript se genera la autopsia con los datos disponibles", async (t) => {
  const { pa, c, salida, archivo } = preparar(t);
  assert.equal(await lanzarClaude(pa, c, {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.out, JSON.stringify({ result: "No pude cerrar la tarea." }));
      return 0;
    },
  }), 78);
  const informe = readFileSync(archivo(), "utf8");
  assert.match(informe, /rc: 78 \(terminó sin RESULTADO\)/);
  assert.match(informe, /Turnos: sin dato · Duración: sin dato/);
  for (const seccion of ["Últimas herramientas", "Últimos errores", "FRENÓ", "FALTA"]) {
    assert.ok(informe.includes(`## ${seccion}\n\n    sin dato\n`));
  }
  assert.ok(salida().endsWith(`autopsia: ${archivo()}\n`));
  assert.match(autopsia({ proj: c.slug, id: c.ts, rc: 78, salidaJson: null }), /Tope de turnos: sin dato/);
});
