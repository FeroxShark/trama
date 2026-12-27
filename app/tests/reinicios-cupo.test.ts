// Reinicios de cupo (electron/reinicios-cupo.ts, 24/12/2026):
// - El regalo de hoy: gemini 7d pasó de 0,9535 usado a 0 a las 20:17 y la `vuelve` siguió en el 26/12 19:30.
// - Los falsos avisos que hay que evitar: reinicio a su hora, sin `vuelve`, ventana de 5 h que se desliza,
//   salto de ida y vuelta, líneas rotas, lecturas desordenadas y cuentas mezcladas.
// - Los guardados de Antigravity (`banked_resets`): lista y resumen, en `command.data` y en cada grupo,
//   con vencidos descartados y formas desconocidas que no rompen nada.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { guardadosDe, regaloDe } from "../electron/reinicios-cupo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const seg = (iso: string) => Date.parse(iso) / 1000;
const AHORA = new Date("2026-12-24T20:30:00Z");
const VUELVE = seg("2026-12-26T19:30:00Z");
const linea = (tIso: string, usado: number, extra: object = {}) => ({
  t: seg(tIso),
  clave: "gemini",
  ventana: "7d",
  usado,
  vuelve: VUELVE,
  ...extra,
});

test("regalo real de hoy: gemini 7d de 0,9535 a 0 a las 20:17, con la vuelve intacta", () => {
  const lineas = [linea("2026-12-24T20:00:00Z", 0.9535), linea("2026-12-24T20:17:00Z", 0)];
  assert.deepEqual(regaloDe(lineas, "gemini", AHORA), {
    ventana: "7d",
    cuando: "2026-12-24T20:17:00Z",
    antes: 0.9535,
    vence: "2026-12-26T19:30:00Z",
  });
});

test("un reinicio a su hora no es regalo: la vuelve anterior ya venció", () => {
  const lineas = [
    linea("2026-12-24T20:00:00Z", 0.95, { vuelve: seg("2026-12-24T20:17:00Z") }),
    linea("2026-12-24T20:17:00Z", 0, { vuelve: seg("2026-12-31T20:17:00Z") }),
  ];
  assert.equal(regaloDe(lineas, "gemini", AHORA), null);
});

test("la regla de los 10 minutos: a 5 minutos no hay regalo; a 601 segundos sí", () => {
  const t2 = seg("2026-12-24T20:17:00Z");
  const mk = (margenS: number) => [
    linea("2026-12-24T20:00:00Z", 0.95, { vuelve: t2 + margenS }),
    linea("2026-12-24T20:17:00Z", 0, { vuelve: t2 + margenS }),
  ];
  assert.equal(regaloDe(mk(300), "gemini", AHORA), null, "5 minutos: era el reinicio inminente");
  assert.equal(regaloDe(mk(600), "gemini", AHORA), null, "justo 10 minutos: tampoco (tiene que pasar de 10)");
  assert.equal(regaloDe(mk(601), "gemini", new Date("2026-12-24T20:17:00Z"))?.vence, "2026-12-24T20:27:01Z");
});

test("sin vuelve no hay regalo: ni en la lectura anterior ni en la nueva", () => {
  const sinVuelveAntes = [linea("2026-12-24T20:00:00Z", 0.95, { vuelve: null }), linea("2026-12-24T20:17:00Z", 0)];
  const sinVuelveNueva = [linea("2026-12-24T20:00:00Z", 0.95), linea("2026-12-24T20:17:00Z", 0, { vuelve: null })];
  assert.equal(regaloDe(sinVuelveAntes, "gemini", AHORA), null);
  assert.equal(regaloDe(sinVuelveNueva, "gemini", AHORA), null);
});

test("la ventana de 5 h sin uso se desliza sola: la vuelve nueva corre hacia adelante", () => {
  const lineas = [
    { t: seg("2026-12-24T10:00:00Z"), clave: "gemini", ventana: "5h", usado: 0.8, vuelve: seg("2026-12-24T12:00:00Z") },
    { t: seg("2026-12-24T11:00:00Z"), clave: "gemini", ventana: "5h", usado: 0, vuelve: seg("2026-12-24T16:00:00Z") },
  ];
  assert.equal(regaloDe(lineas, "gemini", new Date("2026-12-24T11:30:00Z")), null);
});

test("un regalo de 5 h con la vuelve intacta sí cuenta", () => {
  const lineas = [
    { t: seg("2026-12-24T10:00:00Z"), clave: "gemini", ventana: "5h", usado: 0.9, vuelve: seg("2026-12-24T15:00:00Z") },
    { t: seg("2026-12-24T10:20:00Z"), clave: "gemini", ventana: "5h", usado: 0.1, vuelve: seg("2026-12-24T15:00:00Z") },
  ];
  assert.deepEqual(regaloDe(lineas, "gemini", new Date("2026-12-24T11:00:00Z")), {
    ventana: "5h",
    cuando: "2026-12-24T10:20:00Z",
    antes: 0.9,
    vence: "2026-12-24T15:00:00Z",
  });
});

test("salto de ida y vuelta: si la siguiente vuelve al uso de antes, fue una lectura rara", () => {
  const lineas = [
    linea("2026-12-24T20:00:00Z", 0.95),
    linea("2026-12-24T20:17:00Z", 0),
    linea("2026-12-24T20:40:00Z", 0.93),
  ];
  assert.equal(regaloDe(lineas, "gemini", new Date("2026-12-24T21:00:00Z")), null);
  // y si la siguiente confirma el uso bajo (sube de a poco), el regalo queda
  const confirma = [linea("2026-12-24T20:00:00Z", 0.95), linea("2026-12-24T20:17:00Z", 0), linea("2026-12-24T20:40:00Z", 0.05)];
  assert.equal(regaloDe(confirma, "gemini", new Date("2026-12-24T21:00:00Z"))?.cuando, "2026-12-24T20:17:00Z");
});

test("líneas rotas y lecturas desordenadas no rompen ni inventan", () => {
  const buenas = [linea("2026-12-24T20:00:00Z", 0.9535), linea("2026-12-24T20:17:00Z", 0)];
  const rotas: unknown[] = [
    "esto no es json",
    '{"t": 1,', // cortada
    null,
    42,
    { t: "ayer", clave: "gemini", ventana: "7d", usado: 0.9, vuelve: VUELVE },
    { t: seg("2026-12-24T20:05:00Z"), clave: "gemini", ventana: "7d", usado: "mucho", vuelve: VUELVE },
    { t: seg("2026-12-24T20:06:00Z"), ventana: "7d", usado: 0.9, vuelve: VUELVE }, // sin clave
    { t: -5, clave: "gemini", ventana: "7d", usado: 1.5, vuelve: VUELVE }, // fuera de rango
    buenas[1],
    buenas[0],
  ];
  assert.equal(regaloDe(rotas, "gemini", AHORA)?.antes, 0.9535);
  assert.equal(regaloDe([...buenas].reverse(), "gemini", AHORA)?.cuando, "2026-12-24T20:17:00Z");
  assert.equal(regaloDe([], "gemini", AHORA), null);
  assert.equal(regaloDe(null, "gemini", AHORA), null);
});

test("acepta el historial como líneas de texto crudas", () => {
  const texto = [JSON.stringify(linea("2026-12-24T20:00:00Z", 0.9535)), "línea rota", JSON.stringify(linea("2026-12-24T20:17:00Z", 0))].join("\n");
  assert.equal(regaloDe(texto, "gemini", AHORA)?.vence, "2026-12-26T19:30:00Z");
  assert.equal(regaloDe(texto.split("\n"), "gemini", AHORA)?.antes, 0.9535);
});

test("dos cuentas del mismo proveedor no se mezclan: la clave lleva la cuenta", () => {
  const deOtra = [
    linea("2026-12-24T20:00:00Z", 0.99, { clave: "gemini@otra" }),
    linea("2026-12-24T20:17:00Z", 0, { clave: "gemini@otra" }),
  ];
  const propias = [linea("2026-12-24T20:00:00Z", 0.4), linea("2026-12-24T20:17:00Z", 0.35)];
  assert.equal(regaloDe([...propias, ...deOtra], "gemini", AHORA), null);
  assert.equal(regaloDe([...propias, ...deOtra], "gemini@otra", AHORA)?.antes, 0.99);
});

test("una baja menor a 0,20 no es regalo; justo 0,20 sí", () => {
  const chica = [linea("2026-12-24T20:00:00Z", 0.5), linea("2026-12-24T20:17:00Z", 0.35)];
  assert.equal(regaloDe(chica, "gemini", AHORA), null);
  const justa = [linea("2026-12-24T20:00:00Z", 0.5), linea("2026-12-24T20:17:00Z", 0.3)];
  assert.equal(regaloDe(justa, "gemini", AHORA)?.antes, 0.5);
});

test("vigente manda: un regalo ya vencido no sale, y sale el último todavía vigente", () => {
  // 5h: regalo a las 10:20 que vencía 15:00 (ya pasó para las 20:30); 7d: el de hoy a las 20:17.
  const lineas: unknown[] = [
    { t: seg("2026-12-24T10:00:00Z"), clave: "gemini", ventana: "5h", usado: 0.9, vuelve: seg("2026-12-24T15:00:00Z") },
    { t: seg("2026-12-24T10:20:00Z"), clave: "gemini", ventana: "5h", usado: 0, vuelve: seg("2026-12-24T15:00:00Z") },
    linea("2026-12-24T20:00:00Z", 0.9535),
    linea("2026-12-24T20:17:00Z", 0),
  ];
  assert.equal(regaloDe(lineas, "gemini", AHORA)?.ventana, "7d");
  assert.equal(regaloDe(lineas, "gemini", new Date("2026-12-27T00:00:00Z")), null, "ya vencieron los dos");
});

// --- guardados --------------------------------------------------------------------------------------------

const enData = (banked_resets: unknown) => ({ command: { data: { groups: [], banked_resets } } });

test("guardados como lista en command.data: cuenta por bucket y encuentra el poco-uso", () => {
  const j = enData([
    { reset_id: "r1", bucket_ids: ["gemini-weekly"], claimable: true, remaining_count: 1, expire_time: "2026-12-30T00:00:00Z" },
    { reset_id: "r2", bucket_ids: ["gemini-5h"], claimable: false, ineligible_reason: "QUOTA_FOO_USAGE_BELOW_THRESHOLD", remaining_count: 2, expire_time: "2026-12-28T00:00:00Z" },
    { reset_id: "r3", bucket_ids: ["3p-weekly"], claimable: true, remaining_count: 5, expire_time: "2026-12-27T00:00:00Z" },
  ]);
  assert.deepEqual(guardadosDe(j, ["gemini-weekly", "gemini-5h"], AHORA), {
    quedan: 3,
    canjeables: 1,
    vence: "2026-12-28T00:00:00Z",
    motivo: "poco-uso",
  });
  // como mapa bucket→ventana también vale (se usan las claves)
  assert.deepEqual(guardadosDe(j, { "gemini-weekly": "7d", "gemini-5h": "5h" }, AHORA), guardadosDe(j, ["gemini-weekly", "gemini-5h"], AHORA));
  // sin filtro de buckets cuenta todo
  assert.equal(guardadosDe(j, [], AHORA)?.quedan, 8);
});

test("guardados dentro de cada grupo", () => {
  const j = {
    command: {
      data: {
        groups: [
          { name: "Gemini Models", banked_resets: [{ reset_id: "g1", bucket_ids: ["gemini-weekly"], claimable: true, remaining_count: 1 }] },
          { name: "Claude and GPT models", banked_resets: [{ reset_id: "c1", bucket_ids: ["3p-weekly"], claimable: true, remaining_count: 4 }] },
        ],
      },
    },
  };
  assert.deepEqual(guardadosDe(j, ["gemini-weekly"], AHORA), { quedan: 1, canjeables: 1, vence: null, motivo: null });
  assert.equal(guardadosDe(j, ["3p-weekly"], AHORA)?.quedan, 4);
});

test("guardados vencidos se descartan; si quedan todos vencidos, null (nunca ceros inventados)", () => {
  const j = enData([
    { reset_id: "v1", bucket_ids: ["gemini-weekly"], claimable: true, remaining_count: 1, expire_time: "2026-12-20T00:00:00Z" },
    { reset_id: "v2", bucket_ids: ["gemini-weekly"], claimable: true, remaining_count: 1, expire_time: seg("2027-01-05T00:00:00Z") },
  ]);
  assert.deepEqual(guardadosDe(j, ["gemini-weekly"], AHORA), { quedan: 1, canjeables: 1, vence: "2027-01-05T00:00:00Z", motivo: null });
  assert.equal(guardadosDe(enData([{ reset_id: "v1", claimable: true, remaining_count: 2, expire_time: "2026-12-20T00:00:00Z" }]), [], AHORA), null);
  assert.equal(guardadosDe(enData([{ reset_id: "z", claimable: true, remaining_count: 0 }]), [], AHORA), null);
});

test("guardados como resumen {total_remaining, claimable_count}", () => {
  assert.deepEqual(guardadosDe(enData({ total_remaining: 3, claimable_count: 1 }), [], AHORA), {
    quedan: 3,
    canjeables: 1,
    vence: null,
    motivo: null,
  });
  assert.equal(guardadosDe(enData({ total_remaining: 0, claimable_count: 0 }), [], AHORA), null);
  assert.deepEqual(guardadosDe(enData({ total_remaining: "2", claimable_count: undefined }), [], AHORA), {
    quedan: 2,
    canjeables: 2,
    vence: null,
    motivo: null,
  });
});

test("guardados tolera lo que falta: sin remaining_count vale 1, sin claimable manda la razón", () => {
  const j = enData([
    { reset_id: "s1", bucket_ids: ["gemini-weekly"] },
    { reset_id: "s2", bucket_ids: ["gemini-weekly"], ineligible_reason: "PLAN_MANAGER_ONLY" },
  ]);
  assert.deepEqual(guardadosDe(j, ["gemini-weekly"], AHORA), { quedan: 2, canjeables: 1, vence: null, motivo: "solo-titular" });
});

test("forma desconocida o ausente: null, sin romper", () => {
  assert.equal(guardadosDe(enData("ayer"), [], AHORA), null);
  assert.equal(guardadosDe(enData(42), [], AHORA), null);
  assert.equal(guardadosDe(enData({ misterioso: true }), [], AHORA), null);
  assert.equal(guardadosDe(enData([{ misterio: 1 }]), [], AHORA), null);
  assert.equal(guardadosDe({ command: { data: { groups: [] } } }, [], AHORA), null);
  assert.equal(guardadosDe(null, [], AHORA), null);
  assert.equal(guardadosDe(undefined, [], AHORA), null);
  assert.equal(guardadosDe(enData([]), [], AHORA), null);
  assert.equal(guardadosDe("no es json", [], AHORA), null);
});

test("la misma entrada repetida en data y en el grupo cuenta una vez", () => {
  const entrada = { reset_id: "dup", bucket_ids: ["gemini-weekly"], claimable: true, remaining_count: 2 };
  const j = { command: { data: { banked_resets: [entrada], groups: [{ name: "Gemini Models", banked_resets: [entrada] }] } } };
  assert.equal(guardadosDe(j, ["gemini-weekly"], AHORA)?.quedan, 2);
});

// --- en el reparto: `--cupos` con datos falsos (agy de mentira, caché fresca: nunca se llama a nada real) ---

const tmp = carpetaTemporal("reinicios-reparto-");
after(() => rmSync(tmp, { recursive: true, force: true }));

function cuposDelReparto(nombre: string, historial: object[], guardados: unknown, ...formato: string[]): string {
  const bin = path.join(tmp, nombre, "bin");
  const estado = path.join(tmp, nombre, "estado");
  mkdirSync(bin, { recursive: true });
  mkdirSync(estado, { recursive: true });
  writeFileSync(path.join(bin, "agy"), `#!/bin/sh\n[ "$1" = "models" ] && printf 'gemini-4-neon-high\\tGemini 4 Neon\\n'\nexit 0\n`);
  chmodSync(path.join(bin, "agy"), 0o755);
  const json = { command: { data: {
    groups: [{ name: "Gemini 4 Neon", buckets: [{ id: "gemini-weekly", window: "weekly", remaining_fraction: 1, reset_time: "2026-12-26T19:30:00Z" }] }],
    ...(guardados === undefined ? {} : { banked_resets: guardados }),
  } } };
  writeFileSync(path.join(estado, "quota.json"), JSON.stringify({ leido: Math.floor(Date.now() / 1000) - 60, json })); // la edad de la caché va por el reloj real
  if (historial.length) writeFileSync(path.join(estado, "cupos-historial.jsonl"), historial.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|REPARTO_|TRAMA_|CLAUDE_|CODEX_)/.test(k) && k !== "STATE"));
  const r = spawnSync(process.execPath, [path.join(import.meta.dirname, "..", "electron", "cli", "reparto.ts"), "--cupos", ...formato], {
    encoding: "utf8",
    env: {
      ...base,
      TZ: "UTC",
      HOME: path.join(tmp, nombre),
      PATH: `${bin}:${process.env.PATH}`,
      REPARTO_STATE: estado,
      REPARTO_AHORA: AHORA.toISOString(),
      PA_STATE: path.join(tmp, nombre, "pa-estado"),
      REPARTO_CUENTAS_BIN: path.join(tmp, "no-hay-cuentas"),
      REPARTO_AVISAR: "0",
      REPARTO_CACHE_S: "600",
      REPARTO_CODEX: "0",
      REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}',
      REPARTO_OPENCODE_FIJO: "[]",
      TRAMA_MODELOS: path.join(tmp, "no-hay.json"),
    },
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

const suscripcionesDe = (salida: string) => JSON.parse(salida).suscripciones as Record<string, any>[];
const geminiDe = (salida: string) => suscripcionesDe(salida).find((s) => s.id === "google")!.grupos.find((g: { id: string }) => g.id === "gemini") as Record<string, unknown>;
const historialConRegalo = ["gemini", "claude-oficial"].flatMap((clave) => [
  linea("2026-12-24T20:07:00Z", 0.9535, { clave }),
  linea("2026-12-24T20:17:00Z", 0, { clave }),
]);
const REGALO = { ventana: "7d", cuando: "2026-12-24T20:17:00Z", antes: 0.9535, vence: "2026-12-26T19:30:00Z" };
const sinMilis = (r: any) => ({ ...r, cuando: String(r?.cuando).replace(".000Z", "Z"), vence: String(r?.vence).replace(".000Z", "Z") });

test("--cupos con regalo y guardados: en el JSON (Google y Claude) y en criollo en el texto", () => {
  const guardados = [{ reset_id: "r1", bucket_ids: ["gemini-weekly"], claimable: true, remaining_count: 1 }];
  const salida = cuposDelReparto("con", historialConRegalo, guardados, "--json");
  const gemini = geminiDe(salida);
  assert.deepEqual(sinMilis(gemini.regalo), REGALO);
  assert.deepEqual(gemini.guardados, { quedan: 1, canjeables: 1, vence: null, motivo: null });
  assert.deepEqual(sinMilis(suscripcionesDe(salida).find((s) => s.id === "claude")!.regalo), REGALO);
  const texto = cuposDelReparto("con-texto", historialConRegalo, undefined);
  assert.equal(texto.split("regalo: se llenó antes de la hora el 24/12 a las 20:17; vence el 26/12 a las 19:30").length - 1, 2, texto);
});

test("--cupos sin regalo ni guardados: no aparecen los campos ni la línea", () => {
  const salida = cuposDelReparto("sin", [], undefined, "--json");
  assert.ok(geminiDe(salida));
  assert.doesNotMatch(salida, /regalo|guardados/);
  assert.doesNotMatch(cuposDelReparto("sin-texto", [], undefined), /regalo/);
});
