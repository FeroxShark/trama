// La bienvenida (src/paneles/Bienvenida.tsx): la lógica pura de sus pasos (`bienvenida-pasos.ts`), la marca de "ya vista" en
// preferencias.json (que una corrida de prueba nunca la abra sola) y que `excluir` / `permitir_max` viajen por modelos.json sin pisar nada.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    // Los imports de src/ van sin extensión.
    if (spec.startsWith(".") && !/\.\w+$/.test(spec) && ctx.parentURL?.startsWith("file:")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec + ".ts");
      if (existsSync(ts)) return next(spec + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("hilos-bienvenida-");
process.env.HILOS_STATE = path.join(tmp, "estado");
for (const k of ["HILOS_BENCH", "HILOS_CAPTURA", "HILOS_CAPTURA_PNG", "HILOS_PRUEBA", "HILOS_GUION", "HILOS_FIXTURES"]) delete process.env[k];
after(() => rmSync(tmp, { recursive: true, force: true }));

const pasos = await import("../src/paneles/bienvenida-pasos.ts");
const prefs = await import("../electron/preferencias.ts");
const tipos = await import("../electron/modelos-tipos.ts");

test("los pasos: el del celular sólo donde se puede editar", () => {
  assert.deepEqual(pasos.pasosVisibles(true), ["idioma", "proveedores", "automatico", "excluir", "max", "compactacion", "maquinas", "celular"]);
  assert.deepEqual(pasos.pasosVisibles(false), ["idioma", "proveedores", "automatico", "excluir", "max", "compactacion", "maquinas"]);
});

test("modelos que no se usan: Fable viene sugerido, lo de la persona se respeta y lo ajeno se conserva", () => {
  assert.deepEqual([...pasos.familiasMarcadas(undefined)], ["fable"]);
  assert.deepEqual([...pasos.familiasMarcadas([])], []);
  assert.deepEqual([...pasos.familiasMarcadas(["haiku", "agy:x"])], ["haiku"]);
  assert.deepEqual(pasos.excluirCon(["agy:x", "haiku"], new Set(["fable"] as const)), ["agy:x", "fable"]);
  assert.deepEqual(pasos.excluirCon(undefined, new Set()), []);
  assert.ok(pasos.mismasFamilias(new Set(["fable"] as const), new Set(["fable"] as const)));
  assert.ok(!pasos.mismasFamilias(new Set(["fable"] as const), new Set()));
});

test("compactación: 200 k de fábrica, vacío no vale y el rango es el de Ajustes", () => {
  assert.equal(pasos.textoCompactacion(null), "200000");
  assert.equal(pasos.textoCompactacion(150_000), "150000");
  assert.equal(pasos.compactacionDe("200000").valor, 200_000);
  assert.equal(pasos.compactacionDe("").error, "bv.compVacia");
  assert.ok(pasos.compactacionDe("5").error);
  assert.equal(pasos.compactacionDe("5").valor, null);
});

test("automático: prendido salvo que el archivo diga fijo", () => {
  assert.equal(pasos.automaticoPrendido(undefined), true);
  assert.equal(pasos.automaticoPrendido("auto"), true);
  assert.equal(pasos.automaticoPrendido("fijo"), false);
});

test("la marca de ya vista: pendiente hasta cerrarla, y se guarda en preferencias.json", async () => {
  assert.equal(await prefs.bienvenidaPendiente(), true);
  await prefs.guardarBienvenida(true);
  assert.equal(await prefs.bienvenidaPendiente(), false);
  const j = JSON.parse(readFileSync(path.join(process.env.HILOS_STATE!, "preferencias.json"), "utf8"));
  assert.equal(j.bienvenida, true);
  assert.equal(j.version, 1);
  await prefs.guardarBienvenida(false);
  assert.equal(await prefs.bienvenidaPendiente(), true);
  await prefs.guardarBienvenida("sí");
  assert.equal(await prefs.bienvenidaPendiente(), true);
});

test("una corrida de prueba nunca abre la bienvenida sola", async () => {
  for (const k of ["HILOS_BENCH", "HILOS_CAPTURA", "HILOS_CAPTURA_PNG", "HILOS_PRUEBA", "HILOS_GUION"]) {
    process.env[k] = "1";
    assert.equal(await prefs.bienvenidaPendiente(), false, k);
    delete process.env[k];
  }
  process.env.HILOS_FIXTURES = "1";
  assert.equal(await prefs.bienvenidaPendiente(), false);
  process.env.HILOS_FIXTURES = "0";
  assert.equal(await prefs.bienvenidaPendiente(), true);
  delete process.env.HILOS_FIXTURES;
});

test("excluir y permitir_max: se leen, se validan y se unen", () => {
  const c = tipos.leerConfig({ version: 1, excluir: ["fable", "agy:x"], permitir_max: true });
  assert.deepEqual(c.excluir, ["fable", "agy:x"]);
  assert.equal(c.permitir_max, true);
  assert.deepEqual(tipos.leerConfig({ version: 1 }).excluir, []);
  assert.equal(tipos.leerConfig({ version: 1 }).permitir_max, false);

  const v = tipos.validarConfig({ ...tipos.vacia(), excluir: ["fable"], permitir_max: false });
  assert.deepEqual(v.excluir, ["fable"]);
  assert.equal(v.permitir_max, false);

  const antes = { version: 1, excluir: ["fable"], permitir_max: true, rara: 1 };
  const nuevo = tipos.unir(antes, { ...tipos.vacia(), excluir: [], permitir_max: false });
  assert.equal("excluir" in nuevo, false);
  assert.equal("permitir_max" in nuevo, false);
  assert.equal(nuevo.rara, 1);
});

test('estadoLocales dice andando, apagado, instalado, ninguno o sin dato', () => {
  const modelo = (estadoServidor: "prendido" | "apagado") => ({ id: "x", nombre: "x", origen: "archivo", origenDetalle: "x", servidor: "llama-server", estadoServidor, url: "", modelo: "x" });
  const arnes = (nombre: string, instalado: boolean) => ({ id: "ollama", nombre, instalado, version: null, comando: "" });
  const r = (modelos: ReturnType<typeof modelo>[], arneses: ReturnType<typeof arnes>[]) => ({ modelos, arneses, vramGpuMiB: null }) as never;
  assert.deepEqual(pasos.estadoLocales(null), { estado: "sinDato", andando: 0, apagados: 0, arneses: [] });
  assert.equal(pasos.estadoLocales(r([modelo("prendido"), modelo("apagado")], [])).estado, "andando");
  assert.deepEqual(pasos.estadoLocales(r([modelo("prendido"), modelo("apagado")], [])), { estado: "andando", andando: 1, apagados: 1, arneses: [] });
  assert.equal(pasos.estadoLocales(r([modelo("apagado")], [arnes("Ollama", true)])).estado, "apagado");
  assert.deepEqual(pasos.estadoLocales(r([], [arnes("Ollama", true), arnes("dsh", false)])), { estado: "instalado", andando: 0, apagados: 0, arneses: ["Ollama"] });
  assert.equal(pasos.estadoLocales(r([], [arnes("Ollama", false)])).estado, "ninguno");
});

test("Helium se puede dejar de usar desde la bienvenida (empresa google, sin venir marcado)", () => {
  const h = pasos.FAMILIAS.find((f) => f.id === "helium");
  assert.ok(h);
  assert.equal(h.empresa, "google");
  assert.equal(h.sugerida, false);
  assert.ok(!pasos.familiasMarcadas(undefined).has("helium"));
  assert.deepEqual(pasos.excluirCon([], new Set(["helium"] as const)), ["helium"]);
  // Todas las familias de la bienvenida las sabe sacar reparto.
  for (const f of pasos.FAMILIAS) assert.ok((tipos.FAMILIAS as readonly string[]).includes(f.id), f.id);
});

test("key de Artificial Analysis en la bienvenida: sin key se puede seguir, con key mala se avisa y se puede seguir", () => {
  const sin = { hayClave: false, fecha: null };
  const con = { hayClave: true, fecha: null };
  assert.equal(pasos.situacionAA(null, null, null, false), "sin-key");
  assert.equal(pasos.situacionAA(sin, null, null, false), "sin-key");
  assert.equal(pasos.situacionAA(con, null, null, true), "probando");
  assert.equal(pasos.situacionAA(con, { ok: false, tipo: "clave" }, null, false), "key-mala");
  assert.equal(pasos.situacionAA(con, { ok: false, tipo: "red" }, null, false), "no-se-pudo");
  assert.equal(pasos.situacionAA(con, null, "la PC no contestó", false), "no-se-pudo");
  assert.equal(pasos.situacionAA(con, { ok: true, vigente: false, modelos: 187, fetched: "2026-12-18T00:00:00Z" }, null, false), "bien");
  assert.equal(pasos.situacionAA({ hayClave: true, fecha: Date.now() }, null, null, false), "al-dia");
  assert.equal(pasos.situacionAA(con, null, null, false), "sin-datos");

  // El paso nunca depende de la key: el botón principal sólo se deshabilita por el archivo de modelos, y ni «Más tarde» ni «Atrás» miran la key.
  const paso = readFileSync(path.join(import.meta.dirname, "../src/paneles/Bienvenida.tsx"), "utf8");
  const auto = paso.slice(paso.indexOf("function PasoAutomatico"), paso.indexOf("function PasoExcluir"));
  assert.match(auto, /<ClaveArtificialAnalysis bienvenida /);
  assert.match(auto, /deshabilitado=\{!!fallo\}/);
  assert.doesNotMatch(auto, /hayClave|situacionAA/);
});

test("key de Artificial Analysis en la bienvenida: el valor nunca se muestra ni vuelve del main", () => {
  const aa = readFileSync(path.join(import.meta.dirname, "../src/paneles/AjustesWorkersAA.tsx"), "utf8");
  const dsh = readFileSync(path.join(import.meta.dirname, "../src/paneles/AjustesDsh.tsx"), "utf8");
  // El estado que llega del main sólo dice si hay key, de cuándo son los datos y cuántos modelos: ningún campo con el valor.
  const estado = readFileSync(path.join(import.meta.dirname, "../electron/artificial-analysis.ts"), "utf8").match(/export type EstadoAA = \{[^}]*\}/)![0];
  assert.doesNotMatch(estado, /valor|\bclave:|\bkey:|token/i);
  assert.match(estado, /hayClave: boolean/);
  // El campo es de tipo password y no tiene `defaultValue` ni muestra lo guardado; la bienvenida usa ese mismo campo.
  assert.match(dsh, /type="password"/);
  assert.doesNotMatch(dsh, /defaultValue/);
  assert.match(aa, /if \(bienvenida\) \{[\s\S]*<CampoClave[\s\S]*nombre="ARTIFICIAL_ANALYSIS_API_KEY"/);
  // Lo que se escribe viaja sólo por `claveDsh` (la misma vía que Ajustes) y no se loguea ni se pasa a texto de interfaz.
  assert.doesNotMatch(aa, /console\./);
  assert.equal((aa.match(/claveDsh\(/g) ?? []).length, 1);
});

test("el texto de Artificial Analysis dice que se baja sola cada 6 horas, en es y en en", () => {
  const es = readFileSync(path.join(import.meta.dirname, "../src/i18n/es.ts"), "utf8");
  const en = readFileSync(path.join(import.meta.dirname, "../src/i18n/en.ts"), "utf8");
  assert.match(es, /"ajustes\.aaQue": "[^"]*cada 6 horas/);
  assert.match(en, /"ajustes\.aaQue": "[^"]*every 6 hours/);
  assert.doesNotMatch(es, /una vez por día\)/);
  assert.doesNotMatch(en, /once a day\)/);
  for (const k of ["bv.aaT", "bv.aaD", "bv.aaEnlace", "bv.aaSeguir"]) {
    assert.ok(es.includes(`"${k}"`) && en.includes(`"${k}"`), k);
  }
});
