// src/datos/fuente.ts con un `window.hilos` falso: lo que hace con lo que
// contesta `pa --hilos`. Los imports de src/ van sin extensión (los resuelve
// Vite): acá un hook de resolución les busca el `.ts`. `window` y `location`
// van antes del import (puente.ts y modo.ts los leen al cargar).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

// `pa --hilos` contesta un JSON sin `version`.
const leer = async () => ({ n: 1, datos: { hilos: [] } });
const sinSoltar = () => () => {};
const trama: { avisoVuelta?: () => Promise<unknown> } = {};
type Enviado = { sid: string; texto: string; clave?: string };
const envios: Enviado[] = [];
const red = { cortada: false, colgados: [] as ((e: Error) => void)[], colgar: false };
const enviar = async (x: Enviado) => {
  envios.push(x);
  if (red.colgar) await new Promise((_, mal) => red.colgados.push(mal));
  if (red.cortada) throw new Error("Failed to fetch");
  return null;
};
const guardado = new Map<string, string>();
Object.assign(globalThis, {
  location: { search: "?fixtures=0" },
  localStorage: { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => void guardado.set(k, v) },
  window: { hilos: { hilos: { leer, guardados: async () => null, alCambiar: sinSoltar, alEvento: sinSoltar }, trama, lider: { mandar: enviar, mandarYa: enviar, encolar: enviar, rebobinar: enviar }, programados: { programar: enviar } } },
});

const { fuente, planDiaValido, reporteValido } = await import("../src/datos/fuente.ts");
const { recargarProyectos } = await import("../src/datos/proyectos.ts");
const { aplicarUso } = await import("../src/barra/useUso.ts");
const { altoFila, olvidarAlto, ponerLista } = await import("../src/barra/ventana.ts");
const { t } = await import("../src/i18n/index.ts");

test("pa --hilos sin version: el error previsto, también al volver a pedir", async () => {
  await assert.rejects(fuente.hilos(), { message: t("error.sinVersion") });
  await assert.rejects(fuente.hilos(), { message: t("error.sinVersion") });
});

test("AvisoVuelta vuelve a pedir el aviso al remontar tras un rechazo del puente", async (t) => {
  const { leerAvisoVuelta } = await import("../src/barra/AvisoVuelta.tsx");
  const aviso = { de: "0.2.26", a: "0.2.25", motivo: "lento" };
  let llamadas = 0;
  trama.avisoVuelta = async () => {
    if (++llamadas === 1) throw new Error("fallo transitorio");
    return aviso;
  };
  t.after(() => {
    delete trama.avisoVuelta;
  });

  assert.equal(await leerAvisoVuelta(), null);
  assert.deepEqual(await leerAvisoVuelta(), aviso);
  assert.deepEqual(await leerAvisoVuelta(), aviso);
  assert.equal(llamadas, 2);
});

test("planDiaValido: conserva fechas ISO YYYY-MM-DD en ausente y descarta formatos inválidos", () => {
  assert.deepEqual(planDiaValido({ modo: "ahorrar", ausente: ["2026-11-22", "2026-11-23", "mal", "2026-1-2", 123] }), {
    modo: "ahorrar",
    vence: null,
    reinicio: null,
    tope: "",
    ausente: ["2026-11-22", "2026-11-23"],
  });
  assert.deepEqual(planDiaValido(null), { modo: "normal", vence: null, reinicio: null, tope: "", ausente: [] });
  const bien = { modo: "gastar", vence: { tipo: "fecha", en: 1_800_000_000 }, reinicio: { nombre: "Claude", en: 1_800_000_500 }, tope: "2026-12-04", ausente: [] };
  assert.deepEqual(planDiaValido(bien), bien);
  assert.equal(planDiaValido({ ...bien, modo: "normal" }).vence, null, "normal no vence");
  assert.equal(planDiaValido({ ...bien, vence: { tipo: "luna", en: 1 } }).vence, null);
});

test("aplicarUso: preserva el uso válido previo cuando llega null o error por suscripción o releer", () => {
  const valido = { version: 1 as const, ts: 100, five_hour: { pct: 40, resets_at: 200 }, seven_day: null };
  const s1 = aplicarUso({ uso: undefined, fallo: false }, valido);
  assert.deepEqual(s1, { uso: valido, fallo: false });
  // Si después llega error o null por suscripción, no borra los números previos y marca fallo.
  assert.deepEqual(aplicarUso(s1, { error: "timeout" }, false), { uso: valido, fallo: true });
  assert.deepEqual(aplicarUso(s1, null, false), { uso: valido, fallo: true });
  // Una lectura buena limpia el fallo.
  const nuevo = { ...valido, ts: 150 };
  assert.deepEqual(aplicarUso({ uso: valido, fallo: true }, nuevo, false), { uso: nuevo, fallo: false });
});

test("recargarProyectos: no borra la lista ante un fallo IPC y descarta respuestas viejas fuera de orden", async () => {
  const p1 = [{ slug: "atlas", nombre: "atlas", titulo: "Atlas", ruta: "/p/atlas", existe: true, estado: null, retiradoEl: null, reemplazo: null, logo: false }];
  const p2 = [{ slug: "brote", nombre: "brote", titulo: "Brote", ruta: "/p/brote", existe: true, estado: null, retiradoEl: null, reemplazo: null, logo: false }];
  await recargarProyectos({ lista: async () => p1 });
  // Si el canal falla, conserva p1 en vez de vaciar a [].
  const trasFallo = await recargarProyectos({
    lista: async () => {
      throw new Error("ipc fallo");
    },
  });
  assert.deepEqual(trasFallo, p1);

  // Dos recargas concurrentes: la primera termina después de la segunda y no debe pisarla.
  let resolverLenta!: (v: typeof p1) => void;
  const lenta = recargarProyectos({
    lista: () =>
      new Promise((r) => {
        resolverLenta = r;
      }),
  });
  const rapida = await recargarProyectos({ lista: async () => p2 });
  assert.deepEqual(rapida, p2);
  resolverLenta(p1);
  assert.deepEqual(await lenta, p2);
});

test("altoFila: consulta .w:not(.sub):not(.pliegue) para no cachear el alto de un subagente o pliegue", () => {
  const prevGetComputedStyle = (globalThis as { getComputedStyle?: unknown }).getComputedStyle;
  (globalThis as { getComputedStyle?: unknown }).getComputedStyle = (el: { height: string }) => ({ height: el.height });
  try {
    olvidarAlto();
    const selectores: string[] = [];
    ponerLista({
      querySelector: (sel: string) => {
        selectores.push(sel);
        return sel === ".w:not(.sub):not(.pliegue)" ? { height: "28px", offsetHeight: 28 } : { height: "120px", offsetHeight: 120 };
      },
    } as unknown as HTMLElement);
    assert.equal(altoFila(), 28);
    assert.deepEqual(selectores, [".w:not(.sub):not(.pliegue)"]);
    ponerLista(null);
    olvidarAlto();
  } finally {
    (globalThis as { getComputedStyle?: unknown }).getComputedStyle = prevGetComputedStyle;
  }
});

test("reporteValido: una respuesta rara no muestra el error de «cuentas» (con su {rc} sin reemplazar)", () => {
  for (const raro of [null, undefined, {}, { ok: false }, { ok: true, carpeta: 3 }, "x"]) assert.deepEqual(reporteValido(raro), { ok: false, error: "main.reporteFallo" });
  assert.deepEqual(reporteValido({ ok: false, error: "EACCES" }), { ok: false, error: "EACCES" });
  assert.doesNotMatch(t("main.reporteFallo"), /\{/);
});

const claveDe = async (hacer: () => Promise<unknown>, falla = false) => {
  red.cortada = falla;
  if (falla) await assert.rejects(hacer(), /Failed to fetch/);
  else await hacer();
  red.cortada = false;
  return envios.at(-1)!.clave!;
};
const mandar = (sid: string, texto: string, falla = false, imagenes?: { tipo: string; datos: string }[]) =>
  claveDe(() => fuente.liderMandar(sid, { texto, modelo: "m", effort: "high", ...(imagenes ? { imagenes } : {}) }), falla);

test("envío único: reintentar el mismo texto conserva la clave, por cualquiera de los tres caminos", async () => {
  const x = { texto: "probá el pago", modelo: "m", effort: "high" };
  const a = await mandar("s1", x.texto, true);
  assert.match(a, /\S{8,}/);
  assert.equal(await claveDe(() => fuente.liderEncolar("s1", x), true), a);
  assert.equal(await claveDe(() => fuente.liderMandarYa("s1", x)), a);
  assert.notEqual(await mandar("s1", x.texto), a, "confirmado: el siguiente es otro mensaje");
});

test("envío único: cambiar el texto, la imagen o el líder, o vaciar la caja, es un mensaje nuevo", async () => {
  const { olvidarEnvios } = await import("../src/datos/envio-unico.ts");
  const a = await mandar("s2", "dale", true);
  assert.notEqual(await mandar("s3", "dale", true), a);
  assert.notEqual(await mandar("s2", "dale ya", true), a);
  assert.notEqual(await mandar("s2", "dale", true), a, "cambió el texto en el medio");
  const i = await mandar("s2", "mirá", true, [{ tipo: "image/png", datos: "AAAA" }]);
  assert.notEqual(await mandar("s2", "mirá", true, [{ tipo: "image/png", datos: "AAAB" }]), i);
  const v = await mandar("s2", "seguí", true);
  olvidarEnvios("s2");
  assert.notEqual(await mandar("s2", "seguí"), v);
});

test("envío único: dos «dale» a la vez llevan claves distintas; tras recargar la página, el que quedó en el aire conserva la suya", async () => {
  red.colgar = true;
  const n = envios.length;
  const x = { texto: "dale", modelo: "m", effort: "high" };
  const [p, q] = [fuente.liderEncolar("s4", x), fuente.liderEncolar("s4", x)];
  const [a, b] = envios.slice(n).map((e) => e.clave);
  assert.notEqual(a, b);
  // Una página recién cargada: el módulo de cero, con lo que quedó guardado.
  const otra = (await import("../src/datos/envio-unico.ts?recargada" as string)) as typeof import("../src/datos/envio-unico.ts");
  red.colgar = false;
  await otra.envioUnico("s4", x, async (clave) => assert.equal(clave, a));
  for (const mal of red.colgados.splice(0)) mal(new Error("Failed to fetch"));
  await assert.rejects(p);
  await assert.rejects(q);
});

test("envío único: programar y «Volver acá» reintentados tras un corte llevan la clave del primero", async () => {
  const base = { sid: "s5", texto: "después", modelo: "m", effort: "high" };
  const programar = async (cuando: number, escrito: string, falla: boolean) => {
    red.cortada = falla;
    await fuente.programar({ ...base, cuando, escrito }).catch(() => {});
    red.cortada = false;
    return envios.at(-1)!;
  };
  const a = await programar(1_000_000, "en 1 h", true);
  const b = await programar(1_005_000, "en 1 h", true);
  assert.ok(a.clave);
  assert.equal(b.clave, a.clave, "«en 1 h» cae un poco después, y es el mismo pedido");
  assert.equal("escrito" in b, false, "lo escrito no viaja");
  assert.notEqual((await programar(2_000_000, "en 3 h", false)).clave, a.clave, "otra hora es otro mensaje");

  const volver = async (uuid: string, falla: boolean) => {
    red.cortada = falla;
    await fuente.liderRebobinar("s5", uuid, { texto: "desde acá", modelo: "m", effort: "high" }, true).catch(() => {});
    red.cortada = false;
    return envios.at(-1)!.clave;
  };
  const v = await volver("u1", true);
  assert.ok(v);
  assert.equal(await volver("u1", true), v);
  assert.notEqual(await volver("u2", false), v, "otro punto es otro pedido");
});
