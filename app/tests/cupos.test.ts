import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const { CACHE_QUOTA_FONDO_S, entornoCupos, lecturaClaudeDeCupos, parsearCuposReparto, sondeoDeFondo } = await import("../electron/cupos.ts");

const AHORA = Date.parse("2026-10-24T18:00:00Z");
const s = (iso: string) => Math.round(Date.parse(iso) / 1000);

/** El ejemplo del contrato (docs del orquestador, "reparto --cupos --json"). */
const CONTRATO = {
  version: 1,
  leido: "2026-10-24T17:55:00Z",
  suscripciones: [
    {
      id: "claude",
      nombre: "Claude",
      ventanas: [
        { id: "5h", usado: 0.14, vuelve: "2026-10-24T21:40:00Z" },
        { id: "7d", usado: 0.92, vuelve: "2026-10-25T15:00:00Z" },
      ],
    },
    {
      id: "google",
      nombre: "Google AI Pro",
      grupos: [
        {
          id: "gemini",
          nombre: "Gemini",
          modelos: ["gemini-3.8-flash-low"],
          ventanas: [
            { id: "5h", usado: 0.1414, vuelve: "2026-10-24T19:02:54Z" },
            { id: "7d", usado: 0.0872, vuelve: null },
          ],
        },
        {
          id: "claude-gpt",
          nombre: "Claude y GPT por Google",
          ventanas: [
            { id: "5h", usado: 0, vuelve: "2026-10-24T22:55:04Z" },
            { id: "7d", usado: null, vuelve: null },
          ],
          hasta: "2026-11-02",
        },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [{ id: "7d", usado: 1, vuelve: "2026-10-25T23:38:40Z" }], agotado: "2026-10-25T23:38:40Z" },
      ],
    },
  ],
};

describe("parsearCuposReparto", () => {
  it("lee el contrato: Claude aparte y Google con sus grupos, usado 0..1 a porcentaje", () => {
    const res = parsearCuposReparto(JSON.stringify(CONTRATO), AHORA);
    assert.ok(res);
    assert.equal(res.ts, Date.parse("2026-10-24T17:55:00Z"));
    assert.deepEqual(res.claude, {
      cincoH: 14,
      sieteD: 92,
      reseteaCincoH: Date.parse("2026-10-24T21:40:00Z"),
      reseteaSieteD: Date.parse("2026-10-25T15:00:00Z"),
    });
    assert.equal(res.suscripciones.length, 1);
    const g = res.suscripciones[0];
    assert.equal(g.id, "google");
    assert.equal(g.nombre, "Google AI Pro");
    assert.equal(g.ts, s("2026-10-24T17:55:00Z"));
    assert.deepEqual(g.grupos?.map((x) => x.id), ["gemini", "claude-gpt", "gemini-4-argon"]);
    assert.deepEqual(g.grupos?.[0].ventanas, [
      { id: "5h", pct: 14, vuelve: s("2026-10-24T19:02:54Z") },
      { id: "7d", pct: 9, vuelve: null },
    ]);
    assert.equal(g.grupos?.[1].hasta, "2026-11-02");
    assert.equal(g.grupos?.[2].ventanas[0].pct, 100);
  });

  it("un usado null es sin dato (null), no 0", () => {
    const res = parsearCuposReparto(JSON.stringify(CONTRATO), AHORA);
    assert.deepEqual(res?.suscripciones[0].grupos?.[1].ventanas, [
      { id: "5h", pct: 0, vuelve: s("2026-10-24T22:55:04Z") },
      { id: "7d", pct: null, vuelve: null },
    ]);
  });

  it("`agotado` (la marca de reparto tras un 429) pasa a epoch s; vencida o ausente, no sale", () => {
    const res = parsearCuposReparto(JSON.stringify(CONTRATO), AHORA);
    assert.equal(res?.suscripciones[0].grupos?.[2].agotado, s("2026-10-25T23:38:40Z"));
    assert.equal(res?.suscripciones[0].grupos?.[0].agotado, undefined);
    const despues = Date.parse("2026-10-26T00:00:00Z");
    assert.equal(parsearCuposReparto(JSON.stringify(CONTRATO), despues)?.suscripciones[0].grupos?.[2].agotado, undefined);
    const susc = JSON.stringify({ version: 1, suscripciones: [{ id: "chatgpt", nombre: "ChatGPT", ventanas: [{ id: "5h", usado: 1, vuelve: null }], agotado: "2026-10-25T00:00:00Z" }] });
    assert.equal(parsearCuposReparto(susc, AHORA)?.suscripciones[0].agotado, s("2026-10-25T00:00:00Z"));
  });

  it("la 5 h que no aplica: `disabled` explícito, o el 0 sin hora de un grupo con la semana al 100 %, queda deshabilitada", () => {
    const json = JSON.stringify({
      version: 1,
      suscripciones: [
        {
          id: "google",
          nombre: "Google AI Pro",
          grupos: [
            // hoy reparto lo manda así (usado 0, sin hora) con la semana agotada
            { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [{ id: "5h", usado: 0, vuelve: null }, { id: "7d", usado: 1, vuelve: "2026-10-30T04:01:00Z" }] },
            // explícito
            { id: "otro", nombre: "Otro", ventanas: [{ id: "5h", usado: 0.2, vuelve: null, disabled: true }, { id: "7d", usado: 0.3, vuelve: null }] },
            // un 0 real (semana con lugar) NO se toca
            { id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", usado: 0, vuelve: null }, { id: "7d", usado: 0.05, vuelve: null }] },
          ],
        },
      ],
    });
    const gs = parsearCuposReparto(json, AHORA)?.suscripciones[0].grupos;
    assert.equal(gs?.[0].ventanas[0].deshabilitada, true);
    assert.equal(gs?.[0].ventanas[1].deshabilitada, undefined);
    assert.equal(gs?.[1].ventanas[0].deshabilitada, true);
    assert.equal(gs?.[2].ventanas[0].deshabilitada, undefined);
  });

  it("un grupo con `hasta` vencido no sale; el día de `hasta` vale hasta la medianoche local (UTC−3 y UTC+9)", () => {
    const ids = (ms: number) => parsearCuposReparto(JSON.stringify(CONTRATO), ms)?.suscripciones[0].grupos?.map((x) => x.id);
    const TODOS = ["gemini", "claude-gpt", "gemini-4-argon"];
    const SIN = ["gemini", "gemini-4-argon"];
    const tz = process.env.TZ;
    try {
      // Buenos Aires: el 2 de noviembre a las 23:30 locales (02:30Z del 3) todavía vale; pasada la medianoche local, no.
      process.env.TZ = "America/Argentina/Buenos_Aires";
      assert.deepEqual(ids(Date.parse("2026-11-03T02:30:00Z")), TODOS);
      assert.deepEqual(ids(Date.parse("2026-11-03T03:30:00Z")), SIN);
      // Tokio: a las 00:30 locales del 3 (15:30Z del 2) ya venció; a las 23:30 locales del 2 (14:30Z) todavía no.
      process.env.TZ = "Asia/Tokyo";
      assert.deepEqual(ids(Date.parse("2026-11-02T14:30:00Z")), TODOS);
      assert.deepEqual(ids(Date.parse("2026-11-02T15:30:00Z")), SIN);
    } finally {
      if (tz === undefined) delete process.env.TZ;
      else process.env.TZ = tz;
    }
  });

  it("varias cuentas: la de siempre de Claude da el cupo y su nombre; las agregadas cuelgan con su proveedor y cuenta", () => {
    const json = JSON.stringify({
      version: 1,
      suscripciones: [
        { id: "claude", nombre: "Personal", proveedor: "claude", cuenta: "claude", ventanas: [{ id: "5h", usado: 0.2, vuelve: null }, { id: "7d", usado: 0.3, vuelve: null }] },
        { id: "trabajo", nombre: "Trabajo", proveedor: "claude", cuenta: "trabajo", ventanas: [{ id: "5h", usado: 0.5, vuelve: null }, { id: "7d", usado: 0.6, vuelve: null }] },
      ],
    });
    const res = parsearCuposReparto(json, AHORA);
    assert.equal(res?.claudeNombre, "Personal");
    assert.equal(res?.claude?.cincoH, 20);
    assert.deepEqual(res?.suscripciones.map((x) => [x.id, x.proveedor, x.cuenta]), [["trabajo", "claude", "trabajo"]]);
  });

  it("varias cuentas de Claude conservan los límites propios por modelo (Fable…) de cada cuenta, sin los vencidos", () => {
    const futuro = "2026-10-28T15:00:00Z";
    const vencido = "2026-10-24T17:00:00Z";
    const json = JSON.stringify({
      version: 1,
      leido: "2026-10-24T17:55:00Z",
      suscripciones: [
        {
          id: "claude",
          nombre: "Personal",
          proveedor: "claude",
          cuenta: "claude",
          ventanas: [{ id: "5h", usado: 0.1, vuelve: null }, { id: "7d", usado: 0.2, vuelve: futuro }],
          modelos: [{ id: "fable", nombre: "Fable", ventanas: [{ id: "7d", usado: 0.09, vuelve: futuro }] }],
        },
        {
          id: "max-curat",
          nombre: "Max Curat",
          proveedor: "claude",
          cuenta: "max-curat",
          ventanas: [{ id: "5h", usado: 0.02, vuelve: null }, { id: "7d", usado: 0.77, vuelve: futuro }],
          modelos: [
            { id: "fable", nombre: "Fable", ventanas: [{ id: "7d", usado: 0.42, vuelve: futuro }] },
            { id: "opus", nombre: "Opus", ventanas: [{ id: "7d", usado: 0.5, vuelve: vencido }] },
            { id: "otro", nombre: "Otro", ventanas: [{ id: "7d", usado: 0, vuelve: null }] },
          ],
        },
      ],
    });
    const res = parsearCuposReparto(json, AHORA);
    assert.deepEqual(res?.claude?.porModelo, [{ modelo: "Fable", pct: 9, resets_at: s(futuro) }]);
    assert.deepEqual(lecturaClaudeDeCupos(res?.claude, 5)?.por_modelo, [{ modelo: "Fable", pct: 9, resets_at: s(futuro), ts: 5 }]);
    assert.deepEqual(res?.suscripciones[0].por_modelo, [
      { modelo: "Fable", pct: 42, resets_at: s(futuro) },
      { modelo: "Otro", pct: 0, resets_at: null },
    ]);
  });

  it("un proveedor nuevo con ventanas propias aparece solo, y uno vacío no", () => {
    const json = JSON.stringify({
      version: 1,
      suscripciones: [
        { id: "chatgpt", nombre: "ChatGPT Plus", ventanas: [{ id: "5h", usado: 0.5, vuelve: null }] },
        { id: "nada", nombre: "Nada", ventanas: [] },
        { id: "otra", nombre: "Otra", grupos: [{ id: "x", nombre: "X", ventanas: [], hasta: "2026-01-01" }] },
      ],
    });
    const res = parsearCuposReparto(json, AHORA);
    assert.equal(res?.claude, undefined);
    assert.deepEqual(res?.suscripciones.map((x) => x.id), ["chatgpt"]);
    assert.deepEqual(res?.suscripciones[0].ventanas, [{ id: "5h", pct: 50, vuelve: null }]);
    assert.equal(res?.suscripciones[0].grupos, undefined);
  });

  it("Claude con una sola ventana conocida la conserva y deja la otra en null (no se inventa un 0 %)", () => {
    const con = (v5: number | null, v7: number | null) =>
      JSON.stringify({
        version: 1,
        suscripciones: [{ id: "claude", nombre: "Claude", ventanas: [{ id: "5h", usado: v5, vuelve: null }, { id: "7d", usado: v7, vuelve: "2026-10-30T04:01:00Z" }] }],
      });
    assert.deepEqual(parsearCuposReparto(con(0.2, null), AHORA)?.claude, { cincoH: 20, sieteD: null });
    const sem = parsearCuposReparto(con(null, 0.99), AHORA)?.claude;
    assert.deepEqual(sem, { cincoH: null, sieteD: 99, reseteaSieteD: Date.parse("2026-10-30T04:01:00Z") });
    // Y como lectura para la cabecera: la semana al 99 % se ve aunque no haya 5 h; la que falta es null.
    assert.deepEqual(lecturaClaudeDeCupos(sem, 5), { five_hour: null, seven_day: { pct: 99, resets_at: Math.round(Date.parse("2026-10-30T04:01:00Z") / 1000), ts: 5 } });
    assert.deepEqual(lecturaClaudeDeCupos({ cincoH: 20, sieteD: null }, 5), { five_hour: { pct: 20, resets_at: null, ts: 5 }, seven_day: null });
    assert.equal(parsearCuposReparto(con(null, null), AHORA)?.claude, undefined);
    assert.equal(lecturaClaudeDeCupos(undefined, 5), null);
  });

  it("otra versión, JSON roto o nada que mostrar dan null", () => {
    assert.equal(parsearCuposReparto("no es json", AHORA), null);
    assert.equal(parsearCuposReparto(JSON.stringify({ ...CONTRATO, version: 2 }), AHORA), null);
    assert.equal(parsearCuposReparto(JSON.stringify({ version: 1, suscripciones: [] }), AHORA), null);
  });
});

describe("entornoCupos: la lectura de fondo no relanza `agy -p /quota` a cada rato", () => {
  it("de fondo pone la caché larga de /quota; a pedido de la persona, no toca nada", () => {
    assert.equal(entornoCupos({ A: "1" }, true).REPARTO_CACHE_S, String(CACHE_QUOTA_FONDO_S));
    assert.ok(CACHE_QUOTA_FONDO_S >= 300);
    const base = { A: "1" };
    assert.equal(entornoCupos(base, false), base);
    assert.equal("REPARTO_CACHE_S" in base, false);
  });
  it("si la persona ya fijó REPARTO_CACHE_S, gana la suya", () => {
    assert.equal(entornoCupos({ REPARTO_CACHE_S: "5" }, true).REPARTO_CACHE_S, "5");
  });
});

describe("sondeoDeFondo (CTX-35)", () => {
  it("todas las lecturas del minuto, también la de después de un pedido con datos nuevos, son de fondo", async () => {
    const llamadas: [boolean, boolean][] = [];
    const refrescar = ((forzar = false, fondo = false) => {
      llamadas.push([forzar, fondo]);
      return Promise.resolve(null);
    }) as Parameters<typeof sondeoDeFondo>[1];
    sondeoDeFondo(() => Promise.resolve(true), refrescar);
    await new Promise((r) => setImmediate(r));
    assert.equal(llamadas.length, 2);
    for (const [, fondo] of llamadas) assert.equal(fondo, true);
  });
  it("sin datos nuevos del pedido, una sola lectura", async () => {
    let n = 0;
    sondeoDeFondo(() => Promise.resolve(false), (() => (n++, Promise.resolve(null))) as Parameters<typeof sondeoDeFondo>[1]);
    await new Promise((r) => setImmediate(r));
    assert.equal(n, 1);
  });
  it("en serie: el pedido de uso no arranca hasta que terminó la lectura de reparto", async () => {
    const orden: string[] = [];
    let terminar: () => void = () => {};
    const refrescar = ((forzar = false, fondo = false) => {
      orden.push("lectura");
      return new Promise((r) => (terminar = () => r(null)));
    }) as Parameters<typeof sondeoDeFondo>[1];
    sondeoDeFondo(() => (orden.push("pedido"), Promise.resolve(false)), refrescar);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(orden, ["lectura"]);
    terminar();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(orden, ["lectura", "pedido"]);
  });
});

it("regalo y guardados del reparto llegan a la suscripción, al grupo y a Claude; lo que no viene no se inventa", () => {
  const regalo = { ventana: "7d", cuando: "2026-12-24T23:17:00Z", antes: 0.95, vence: "2026-12-26T22:30:00Z" };
  const guardados = { quedan: 2, canjeables: 0, vence: null, motivo: "poco-uso" };
  const ventanas = [{ id: "7d", usado: 0, vuelve: null }];
  const c = parsearCuposReparto(
    JSON.stringify({ version: 1, suscripciones: [{ id: "claude", ventanas, regalo }, { id: "google", grupos: [{ id: "gemini", ventanas, regalo, guardados }, { id: "otro", ventanas, guardados: { quedan: 0 } }] }] }),
    Date.parse("2026-12-25T00:00:00Z"),
  )!;
  const vence = Date.parse(regalo.vence) / 1000;
  assert.deepEqual(c.claude?.regalo, { ventana: "7d", vence });
  const [gemini, otro] = c.suscripciones[0]!.grupos!;
  assert.deepEqual([gemini!.regalo, gemini!.guardados], [{ ventana: "7d", vence }, { quedan: 2, canjeables: 0, motivo: "poco-uso" }]);
  assert.deepEqual([otro!.regalo, otro!.guardados], [undefined, undefined]);
});

it("el plan de una suscripción pasa si el reparto lo dice; sin él no se inventa", () => {
  const leer = (extra: object) => parsearCuposReparto(JSON.stringify({ version: 1, suscripciones: [{ id: "openai", nombre: "ChatGPT", ...extra, grupos: [{ id: "codex", nombre: "Codex", ventanas: [{ id: "7d", usado: 0, vuelve: null }] }] }] }))?.suscripciones[0];
  assert.equal(leer({ plan: "free" })?.plan, "free");
  assert.equal("plan" in leer({})!, false);
});
