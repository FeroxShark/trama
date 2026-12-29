// Lo que se paga por uso, fuera de una suscripción (DeepSeek con su key), sale únicamente si alguien lo pide con `-m`: `reparto` no lo
// elige solo ni cuando es lo único que queda (ahí se espera el cupo, y lo dice). Cupos, hora, modelos y medicion.tsv fijos por
// entorno, HOME de prueba: no mira nada real ni llama a ningún modelo. Sólo el TS (el python está congelado).
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const REPARTO = path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts");
const tmp = carpetaTemporal("reparto-pago-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const AHORA = "2026-10-26T12:00:00Z";
const en = (h: number) => new Date(Date.parse(AHORA) + h * 3600_000).toISOString().replace(".000", "");
let n = 0;
const arch = (txt: string) => {
  const f = path.join(tmp, `a${n++}`);
  writeFileSync(f, txt);
  return f;
};
/** Sólo Claude, con la semana usada en `u7` (1 = llena). */
const cupos = (u7: number) =>
  arch(JSON.stringify({ version: 1, leido: AHORA, suscripciones: [{ id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: [{ id: "5h", usado: 0.1, vuelve: en(3) }, { id: "7d", usado: u7, vuelve: en(96) }] }] }));
const DS = "dsh:deepseek/deepseek-v4-flash";

type Cand = { modelo: string; effort: string | null; descartado_por: string | null };
type Sal = { modelo: string | null; motivo: string; todo_lleno: boolean; candidatos: Cand[] };
function elegir(tipo: string, o: { u7: number; medicion?: string; args?: string[]; config?: object }): Sal {
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|HILOS_|CODEX_)/.test(k) && k !== "STATE"));
  const raiz = path.join(tmp, `m${n++}`);
  const r = spawnSync(process.execPath, [REPARTO, "--tipo", tipo, "--json", ...(o.args ?? [])], {
    encoding: "utf8",
    env: {
      ...base, HOME: raiz, TZ: "UTC", REPARTO_AHORA: AHORA, REPARTO_CUPOS_FIJOS: cupos(o.u7), REPARTO_STATE: path.join(raiz, "estado"), PA_STATE: path.join(raiz, "pa"),
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":true}', REPARTO_OPENCODE_FIJO: "[]", REPARTO_AGY: "0", REPARTO_AA: "0", REPARTO_AA_FOTO: "0",
      REPARTO_CARGA_FIJA: "{}", REPARTO_CUENTAS_BIN: path.join(raiz, "no-hay"), TRAMA_MODELOS: arch(JSON.stringify({ version: 1, ...o.config })), REPARTO_MEDICION: o.medicion ?? path.join(raiz, "no-hay.tsv"),
    },
  });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  return JSON.parse(r.stdout) as Sal;
}

for (const tipo of ["mecanico", "codigo-acotado", "lectura"]) {
  test(`${tipo}: con todo lo demás lleno, DeepSeek de pago no sale solo; se espera el cupo y se dice`, () => {
    const historial = tipo === "codigo-acotado" ? medicion([[DS, "", tipo, 12, 12]]) : undefined;
    const s = elegir(tipo, { u7: 1, medicion: historial });
    assert.match(s.modelo!, /^claude-/, s.motivo);
    assert.equal(s.todo_lleno, true);
    assert.match(s.motivo, /DeepSeek se paga aparte.*-m/);
    assert.match(s.candidatos.find((c) => c.modelo === DS)!.descartado_por!, /-m/);
  });
}

test("tampoco con los perfiles que se ponen desde el celular (agresivo, rendimiento), con cupo o sin él", () => {
  for (const perfil of ["agresivo", "rendimiento", "ahorro"])
    for (const u7 of [0.2, 0.9, 1]) {
      const s = elegir("lectura", { u7, config: { perfil }, medicion: medicion([[DS, "", "lectura", 12, 12]]) });
      assert.match(s.modelo!, /^claude-/, `${perfil} ${u7}: ${s.motivo}`);
      assert.ok(s.candidatos.find((c) => c.modelo === DS)!.descartado_por, `${perfil} ${u7}`);
    }
});

test("con Claude con cupo, DeepSeek no le gana por medir igual o mejor", () => {
  const tipo = "codigo-acotado";
  const sin = elegir(tipo, { u7: 0.2 });
  const claude = sin.candidatos.filter((c) => c.modelo.startsWith("claude-") && !c.descartado_por);
  const s = elegir(tipo, { u7: 0.2, medicion: medicion([[DS, "", tipo, 12, 12], ...claude.map((c): Fila => [c.modelo, c.effort ?? "", tipo, 12, 11])]) });
  assert.match(s.modelo!, /^claude-/, s.motivo);
  assert.doesNotMatch(s.motivo, /DeepSeek se paga aparte/, "con cupo no hace falta avisar nada");
});

/** medicion.tsv de escrituras integradas: por fila [modelo, effort, tipo, corridas, ok]. */
type Fila = [string, string, string, number, number];
function medicion(filas: Fila[]): string {
  let t = "fecha\tid\tproyecto\tmodelo\teffort\tleer\tis_error\ttipo\tbien\tintegrada\tretrabajo\n";
  let i = 0;
  for (const [modelo, effort, tipo, total, ok] of filas)
    for (let k = 0; k < total; k++) t += `2026-10-20T10:00:00+00:00\tr${i++}\tp\t${modelo}\t${effort}\t0\tfalse\t${tipo}\t\t1\t${k < ok ? 0 : 1}\n`;
  return arch(t);
}
