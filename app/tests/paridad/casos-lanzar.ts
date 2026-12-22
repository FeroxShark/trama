// Casos de paridad de lanzar un worker de claude (etapa 6 del port, app/electron/cli/pa/lanzar.ts). Cada uno cambia el claude
// del sandbox por claude-guion.mjs, que contesta lo que dice `guion` (resultado completo, sin RESULTADO, límite de sesión, sin
// turnos, claude roto…) y saca una foto del estado justo antes de lanzar. Entran en `casos` (bash contra TRAMA_PA_B) y además
// lanzar.test.ts los corre con la versión TS desde esa foto (bash contra lanzar.ts, sin necesitar el `pa` TS entero).
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Caso, Contexto } from "./arnes.ts";

const M = "claude-sonnet-5-5";
const BRIEF = "Objetivo: x\nArchivos: a.ts\nListo cuando: pasa el test\nCómo verificar: npm test\nNo tocar: b.ts";
const GUION = path.join(import.meta.dirname, "claude-guion.mjs");

/** «7pm», dos horas más tarde: con una hora fija, según cuándo corriera caía más allá de las 5 h de la ventana y lanzar.ts la toma por recién pasada. */
const EN_DOS_HORAS = ((h) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`)((new Date().getUTCHours() + 2) % 24);

/** Una respuesta del claude con guion (ver claude-guion.mjs). */
export interface Respuesta {
  json?: Record<string, unknown>;
  err?: string;
  rc?: number;
  crear?: string[];
  /** Archivos que deja commiteados en la rama del worker. */
  commitear?: string[];
}

export interface CasoLanzar extends Caso {
  guion: Respuesta[];
  /** Lo que pa decidió antes de lanzar y no queda en el estado: el tope de turnos, --mcp y --max-budget-usd. */
  lanzar: { maxTurns: string; conMcp?: boolean; maxBudget?: string };
  /**
   * El argv del TS difiere del bash congelado A PROPÓSITO (el bash no se toca: es el respaldo de una versión). Por eso la
   * comparación de estos casos no mira el argv: mira el código, la salida y el estado que queda. Lo que cambió:
   *   - el MCP va apagado por defecto (también en los escritores) y `--mcp` lo devuelve;
   *   - `--disable-slash-commands` (salvo en diseño) y `--disallowedTools` (Agent y las herramientas sin uso, ver HERRAMIENTAS_APAGADAS) en todos los escritores;
   *   - `--exclude-dynamic-system-prompt-sections`;
   *   - el system prompt (`--append-system-prompt`) es idéntico entre corridas y lo que cambia en cada una (jefe, worktree,
   *     lecciones, otros writers, mapa) va al final del prompt (`-p`).
   * La forma nueva del argv la comprueban los tests de app/tests (cli-pa-lanzar.test.ts).
   */
  divergencia?: string;
}

/** Deja el guion y cambia el `claude` del sandbox por el del guion. */
export function ponerGuion(c: Contexto, guion: Respuesta[]): void {
  writeFileSync(path.join(c.aux, "guion.json"), JSON.stringify(guion));
  const shim = path.join(c.raiz, "shim", "claude");
  writeFileSync(shim, `#!/bin/sh\nGUION_DIR='${c.aux}' GUION_PROY='${c.proyecto}' exec "${process.execPath}" "${GUION}" "$@"\n`);
  chmodSync(shim, 0o755);
}

const ok = (result: string, extra: Record<string, unknown> = {}): Respuesta => ({
  json: { type: "result", subtype: "success", is_error: false, result, session_id: "@SID@", num_turns: 3, duration_ms: 4200, total_cost_usd: 0.12345, ...extra },
});
const BLOQUE = "RESULTADO: hice x.\nARCHIVOS: a.ts\nVERIFICACION: npm test\n  ok 3 tests\nDECISION: nada\nSIGUE: nada";
const BLOQUE_SIN_VERIF = "RESULTADO: hice x.\nARCHIVOS: a.ts\nVERIFICACION: ninguna, no había tests\nDECISION: Decidir si se publica la versión nueva.\nSIGUE: publicar";

const caso = (nombre: string, args: string[], rc: number, guion: Respuesta[], lanzar: CasoLanzar["lanzar"] = { maxTurns: "100" }, env?: Record<string, string>): CasoLanzar => ({
  nombre: `lanzar: ${nombre}`,
  args,
  rc,
  env,
  guion,
  lanzar,
  divergencia: "el argv del TS difiere del bash congelado a propósito (MCP apagado, sin comandos de slash, sin subagentes, system prompt estable)",
  preparar: (c) => ponerGuion(c, guion),
});

const DIVERGE_RAMA_VACIA = {
  divergenciaSalida: "sólo el TS (bash congelado): borra la rama vacía al cerrar y el resultado dice «no cambió nada» sin pedir --descartar",
  divergenciaEstado: "sólo el TS (bash congelado): marca rama_vacia=1 en .corrida al borrar la rama vacía",
};

export const casosLanzar: CasoLanzar[] = [
  caso("resultado completo en el tree principal", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 0, [ok(BLOQUE)]),
  { ...caso("worktree, resultado sin verificar y con DECISION", ["demo", "--sin-jefe", "-m", M, BRIEF], 0, [ok(BLOQUE_SIN_VERIF)]), ...DIVERGE_RAMA_VACIA },
  caso("sin RESULTADO y con un archivo nuevo del worker", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 78, [{ ...ok("terminé, te aviso por mensaje"), crear: ["nuevo.txt"] }]),
  caso("FRENÓ con texto: queda en medicion.tsv", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 0, [ok(BLOQUE + "\nFRENÓ: el test de paridad se colgó dos veces.")]),
  caso("FRENO en negrita, con el SIGUE vacío antes", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 0, [ok("RESULTADO: hice x.\nARCHIVOS: a.ts\nVERIFICACION: npm test\n  ok 3 tests\nDECISION: nada\nSIGUE:\n**FRENO:** el entorno tardó en levantarse.")]),
  caso("FRENÓ: nada no se guarda", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 0, [ok(BLOQUE + "\nFRENÓ: nada")]),
  caso("--leer con resultado", ["demo", "--sin-jefe", "--leer", "-m", M, "¿qué hace esto?"], 0, [ok("RESULTADO: lee cosas.\nARCHIVOS: ninguno\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: nada")]),
  caso("límite de sesión", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 76, [
    { json: { type: "result", subtype: "success", is_error: true, result: `Claude AI usage limit reached. You've hit your session limit · resets ${EN_DOS_HORAS} (UTC)`, session_id: "@SID@" }, rc: 1 },
  ]),
  {
    ...caso("sin turnos y el auto-cierre reporta", ["demo", "--sin-jefe", "-m", M, BRIEF], 0, [
      { json: { type: "result", subtype: "error_max_turns", is_error: true, session_id: "@SID@", num_turns: 100, duration_ms: 90000, total_cost_usd: 1.5 }, rc: 1 },
      ok(BLOQUE),
    ]),
    ...DIVERGE_RAMA_VACIA,
  },
  caso("sin turnos y el auto-cierre tampoco termina", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 78, [
    { json: { type: "result", subtype: "error_max_turns", is_error: true, session_id: "@SID@", num_turns: 100 }, rc: 1, crear: ["a.ts"] },
  ]),
  caso("fallo con stderr y sin result", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 1, [{ err: "Error: algo se rompió\nen la línea 2\n", rc: 1 }]),
  caso("instalación de claude rota", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 81, [{ err: "Error: claude native binary not installed\n", rc: 1 }]),
  caso("plan max: sin abanico y sin subagentes", ["demo", "--sin-jefe", "--aca", "-m", M, BRIEF], 0, [ok(BLOQUE)], { maxTurns: "150" }, { PA_PLAN: "max" }),
  caso("--mcp, --max-budget-usd y --max-turns", ["demo", "--sin-jefe", "--aca", "--mcp", "--max-budget-usd", "2", "--max-turns", "9", "-m", M, BRIEF], 0, [ok(BLOQUE)], { maxTurns: "9", conMcp: true, maxBudget: "2" }),
  {
    ...caso("apagado global de Trama: skills, MCP, herramientas y memoria al --settings", ["demo", "--sin-jefe", "--aca", "--mcp", "-m", M, BRIEF], 0, [ok(BLOQUE)], { maxTurns: "100", conMcp: true }),
    preparar: (c) => {
      ponerGuion(c, [ok(BLOQUE)]);
      const dir = path.join(c.home, ".config", "trama");
      mkdirSync(dir, { recursive: true });
      const f = { skillOverrides: { "skill-inventada": "off" }, permissions: { deny: ["mcp__servidor_falso", "WebFetch"] }, claudeMdExcludes: ["/ruta/inventada/CLAUDE.md"] };
      writeFileSync(path.join(dir, "apagados-claude.json"), JSON.stringify(f) + "\n");
    },
  },
  caso("jefe por PA_JEFE (contrato con SendMessage)", ["demo", "--aca", "-m", M, BRIEF], 0, [ok(BLOQUE)], { maxTurns: "100" }, { PA_JEFE: "trama-jefe", PA_JEFE_ID: "1234" }),
];
