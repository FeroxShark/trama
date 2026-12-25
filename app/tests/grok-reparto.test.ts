// Grok en `reparto` y en `cuentas`, con un `grok` falso: sin sesión no cambia nada ni se lo lanza; con sesión es un candidato sin lectura de cupo, prudente
// hasta tener historial, que se va al marcarlo agotado. `grok models` se pregunta una vez cada tanto, no en cada reparto.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { entornoPa } from "./entorno-pa.ts";
import { testPosix as test } from "./plataforma.ts";

const CLI = path.join(import.meta.dirname, "..", "electron", "cli");
const aa = (nombre: string, intelligence: number) => ({ name: nombre, slug: nombre.toLowerCase().replace(/[^a-z0-9.]+/g, "-").replace(/-+$/, ""), creator: "x", intelligence, cost: 1, coding: null, agentic: null });

function mundo(o: { sesion?: boolean; modelos?: string[] } = {}) {
  const tmp = carpetaTemporal("pa-grok-rep-");
  const home = path.join(tmp, "home");
  const bin = path.join(tmp, "bin");
  for (const d of [path.join(home, ".grok"), bin]) mkdirSync(d, { recursive: true });
  const auth = path.join(home, ".grok", "auth.json");
  if (o.sesion !== false) writeFileSync(auth, "{}");
  const log = path.join(tmp, "log");
  const grok = path.join(bin, "grok");
  const ms = o.modelos ?? ["grok-4.7", "grok-4.6"];
  writeFileSync(grok, `#!/bin/sh\necho "$@" >> '${log}'\n[ -n "$FALSO_CAIDO" ] && exit 1\necho 'Default model: ${ms[0]}'\necho 'Available models:'\n${ms.map((m) => `echo '  - ${m}'`).join("\n")}\n`);
  chmodSync(grok, 0o755);
  const fuente = path.join(tmp, "aa.json");
  writeFileSync(fuente, JSON.stringify({ version: 1, fetched: "2026-12-20T08:00:00Z", modelos: [aa("Claude Opus 5.5", 60), aa("Claude Sonnet 5.5", 50), aa("Grok 4.7 (High)", 48), aa("Grok 4.7 (Low)", 44)] }));
  const env = (extra: Record<string, string> = {}) => entornoPa({
    HOME: home, XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: path.join(tmp, "estado"), REPARTO_STATE: path.join(tmp, "reparto"), TRAMA_MODELOS: path.join(home, "no-hay.json"),
    TRAMA_CUENTAS: path.join(home, "cuentas.json"), REPARTO_AA: fuente, REPARTO_AA_SUPLEMENTO: "0", REPARTO_AGY: "0", REPARTO_CODEX: "0", REPARTO_OPENCODE: "0", REPARTO_SIN_DSH: "1", REPARTO_CLAUDE: "0", REPARTO_AVISAR: "0",
    HILOS_GROK: grok, ...extra,
  });
  const correr = (cli: string, args: string[], extra: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [path.join(CLI, `${cli}.ts`), ...args], { encoding: "utf8", timeout: 60_000, env: env(extra), windowsHide: true });
    return { rc: r.status, out: r.stdout ?? "", err: r.stderr ?? "" };
  };
  return { auth, correr, veces: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").length : 0) };
}
type Cand = { modelo: string; estimada: boolean; descartado_por: string | null; hereda_de?: string; cupo_libre: number | null };
const candidatos = (out: string): Cand[] => (JSON.parse(out) as { candidatos: Cand[] }).candidatos.filter((c) => c.modelo.startsWith("grok:"));

test("sin sesión: ni se lanza `grok` ni aparece, y la salida es la misma que con Grok apagado", () => {
  const m = mundo({ sesion: false });
  for (const args of [["--cupos"], ["--tipo", "lectura", "--json"], ["--tabla"]]) {
    const fijo = { REPARTO_AHORA: "2026-12-24T12:00:00Z" };
    const [si, no] = [m.correr("reparto", args, fijo), m.correr("reparto", args, { ...fijo, REPARTO_GROK: "0" })];
    assert.deepEqual(si, no, args.join(" "));
    assert.doesNotMatch(si.out, /grok/i);
  }
  assert.equal(m.veces(), 0);
});

test("con sesión: sale en --cupos sin inventar cuánto queda, y `grok models` se pregunta una sola vez", () => {
  const m = mundo();
  const c = m.correr("reparto", ["--cupos"]);
  assert.match(c.out, /Grok:\n {2}Grok: 5h sin dato {2}\(sin lectura/);
  m.correr("reparto", ["--cupos"]);
  m.correr("reparto", ["--tipo", "lectura", "--json"]);
  assert.equal(m.veces(), 1, "el veredicto queda guardado");
  // salir de la cuenta se nota en el acto, sin preguntar
  rmSync(m.auth);
  assert.doesNotMatch(m.correr("reparto", ["--cupos"]).out, /Grok/);
  assert.equal(m.veces(), 1);
});

test("si `grok` no contesta la primera vez, reparto sigue sin él", () => {
  const m = mundo();
  const c = m.correr("reparto", ["--cupos"], { FALSO_CAIDO: "1" });
  assert.equal(c.rc, 0, c.err);
  assert.doesNotMatch(c.out, /Grok/);
  assert.equal(m.veces(), 1);
  m.correr("reparto", ["--cupos"], { FALSO_CAIDO: "1" });
  assert.equal(m.veces(), 1, "el «no sé» queda anotado un rato: la segunda no lo vuelve a esperar");
  const fila = (JSON.parse(m.correr("cuentas", ["--json", "--verificar"], { FALSO_CAIDO: "1" }).out) as { cuentas: { id: string; estado?: string }[] }).cuentas.find((x) => x.id === "grok")!;
  assert.equal(fila.estado, "sesión sin verificar", "que no conteste no es que no haya sesión");
});

test("sin historial sólo entra para leer y lo mecánico; en lo demás dice por qué no", () => {
  const m = mundo();
  for (const tipo of ["lectura", "mecanico"]) assert.ok(candidatos(m.correr("reparto", ["--tipo", tipo, "--json"]).out).some((c) => !c.descartado_por), tipo);
  // con otro que sirve al lado: si no queda nadie más, vuelve (como lo que no gasta cupo)
  const vs = (usado: number | null) => [{ id: "5h", usado, vuelve: null }, { id: "7d", usado, vuelve: null }];
  const cupos = path.join(path.dirname(m.auth), "cupos.json");
  writeFileSync(cupos, JSON.stringify({ version: 1, suscripciones: [{ id: "claude", nombre: "Claude", ventanas: vs(0.1) }, { id: "grok", nombre: "Grok", grupos: [{ id: "grok", nombre: "Grok", ventanas: vs(null) }] }] }));
  const multi = candidatos(m.correr("reparto", ["--tipo", "codigo-acotado", "--json"], { REPARTO_CUPOS_FIJOS: cupos, REPARTO_CLAUDE: "1" }).out);
  assert.ok(multi.length > 0 && multi.every((c) => c.descartado_por), JSON.stringify(multi));
  assert.ok(multi.some((c) => /sin historial en codigo-acotado/.test(c.descartado_por!)), JSON.stringify(multi));
});

test("un modelo que nadie midió toma la calidad del anterior, nunca la de uno más nuevo", () => {
  const m = mundo({ modelos: ["grok-4.8", "grok-4.6"] });
  const r = m.correr("reparto", ["--tipo", "lectura", "--json"]);
  const cs = candidatos(r.out);
  assert.equal(cs.find((c) => c.modelo.startsWith("grok:grok-4.8"))?.hereda_de, "grok:grok-4.7");
  const viejo = cs.find((c) => c.modelo.startsWith("grok:grok-4.6"))!;
  assert.deepEqual([viejo.hereda_de, viejo.estimada], [undefined, true]);
  assert.match((JSON.parse(r.out) as { motivo: string }).motivo, /los de Grok 4\.7/, "y el motivo lo dice");
});

test("marcado agotado deja de ser candidato hasta su hora, y sin hora por una hora", () => {
  const m = mundo();
  assert.equal(m.correr("reparto", ["--enfriado", "grok:grok-4.7-high"]).rc, 1);
  const a = m.correr("reparto", ["--agotar", "grok:grok-4.7-high"]);
  assert.equal(a.rc, 0, a.err);
  assert.match(a.out, /^grok agotado hasta /);
  const falta = (Date.parse(a.out.trim().split("hasta ")[1]!) - Date.now()) / 60_000;
  assert.ok(falta > 50 && falta <= 60, `${falta} min`);
  assert.equal(m.correr("reparto", ["--enfriado", "grok:grok-4.6-low"]).rc, 0, "vale para toda la suscripción");
  const cs = candidatos(m.correr("reparto", ["--tipo", "lectura", "--json"]).out);
  assert.ok(cs.length > 0 && cs.every((c) => c.descartado_por), JSON.stringify(cs));
  assert.match(cs.find((c) => c.modelo.startsWith("grok:grok-4.7"))!.descartado_por!, /Grok dijo que se acabó el cupo/);
});

test("--resolver y --cuenta-para conocen los ids de Grok", () => {
  const m = mundo();
  assert.deepEqual(JSON.parse(m.correr("reparto", ["--resolver", "grok:grok-4.7-high", "--json"]).out), { motor: "grok", modelo: "grok-4.7", effort: "high", id: "grok:grok-4.7-high", nota: "grok -m grok-4.7 --reasoning-effort high" });
  assert.equal(m.correr("reparto", ["--cuenta-para", "grok:grok-4.7-high"]).out.trim(), "grok");
  assert.equal(m.correr("reparto", ["--resolver", "grok:claude-opus-5-5-high"]).rc, 1);
});

test("cuentas: no instalado, sin sesión y listo, siempre con cómo conectarlo; una sola cuenta", () => {
  const fila = (r: { out: string }) => (JSON.parse(r.out) as { cuentas: { id: string; estado?: string; conectar?: string; logueado: boolean | null }[] }).cuentas.find((c) => c.id === "grok")!;
  const sin = mundo({ sesion: false });
  const no = fila(sin.correr("cuentas", ["--json"], { HILOS_GROK: "", PATH: "/usr/bin:/bin" }));
  assert.equal(no.estado, "no instalado");
  assert.match(no.conectar!, /cuentas login grok/);
  assert.equal(fila(sin.correr("cuentas", ["--json"])).estado, "sin sesión");
  assert.equal(sin.veces(), 0);
  assert.equal(sin.correr("cuentas", ["login", "grok", "--imprimir"]).out.trim(), "grok login --device-code");
  const con = mundo();
  assert.equal(fila(con.correr("cuentas", ["--json"])).estado, "sesión sin verificar");
  const listo = fila(con.correr("cuentas", ["--json", "--verificar"]));
  assert.deepEqual([listo.estado, listo.logueado], ["listo", true]);
  assert.match(con.correr("cuentas", []).out, /^grok +grok +Grok +listo$/m);
  const otra = con.correr("cuentas", ["agregar", "grok", "Otra"]);
  assert.equal(otra.rc, 2);
  assert.match(otra.err, /una sola cuenta/);
});
