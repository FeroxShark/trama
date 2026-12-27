// Un archivo de estado roto, de otra versión o que no se pudo leer una vez no hace perder lo guardado: la lista de chats
// (lideres.json) y los ajustes (preferencias.json), por el camino real y en una carpeta temporal. La pieza compartida es
// electron/archivo-fiel.ts; los borradores van en borradores.test.ts y lo programado en programados.test.ts.
import { after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { queda } from "./disco-falla.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("trama-fiel-");
const estado = path.join(tmp, "estado");
process.env.HILOS_STATE = estado;
process.env.PA_STATE = path.join(tmp, "pa");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
const { esperarEscrituras } = await import("../electron/pa.ts");
after(async () => {
  await esperarEscrituras(5_000);
  rmSync(tmp, { recursive: true, force: true });
});

let n = 0;
beforeEach(async () => {
  await esperarEscrituras(5_000);
  rmSync(estado, { recursive: true, force: true });
  mkdirSync(estado, { recursive: true });
});

const A = "aaaaaaaa-1111-4111-8111-111111111111";
const B = "bbbbbbbb-1111-4111-8111-111111111111";
const chat = (sid: string) => ({ sid, nombre: `n-${sid[0]}`, modelo: "claude-opus-5-5", effort: "high", creado: 1, ultimo: 2, cache_ttl_s: null, modo: "default" });

/** Un módulo recién abierto sobre el mismo disco: como volver a abrir Trama. */
const casos = {
  "lideres.json": {
    bueno: JSON.stringify({ version: 1, lideres: [chat(A), chat(B)] }),
    abrir: async () => {
      const m: typeof import("../electron/lider.ts") = await import(`../electron/lider.ts?n=${++n}`);
      return {
        ver: async () => (await m.lideresApp()).map((l) => l.sid),
        // Un cambio cualquiera que guarda la lista: se cierra un chat.
        tocar: () => m.cerrar(B),
      };
    },
    entero: [A, B],
    // Con la lista leída, cerrar B lo saca; A sigue.
    tocado: (j: any) => j.lideres.map((l: any) => l.sid).join() === A,
    sigue: (j: any) => j.lideres.some((l: any) => l.sid === A),
  },
  "preferencias.json": {
    bueno: JSON.stringify({ version: 1, effort: { m1: "high" }, letra: 17, tema: "nocturno" }),
    abrir: async () => {
      const m: typeof import("../electron/preferencias.ts") = await import(`../electron/preferencias.ts?n=${++n}`);
      return {
        ver: async () => {
          const p = await m.leerPreferencias();
          return [p.effort.m1, p.letra, p.tema];
        },
        tocar: async () => {
          await m.guardarIdioma("en");
          await m.guardarEffort("m2", "low");
          await m.guardarEffort("vuelta", String(n)); // algo que siempre cambia
        },
      };
    },
    entero: ["high", 17, "nocturno"],
    tocado: (j: any) => j.idioma === "en" && j.letra === 17 && j.tema === "nocturno" && j.effort.m1 === "high" && j.effort.m2 === "low",
    sigue: (j: any) => j.letra === 17 && j.effort.m1 === "high",
  },
};

for (const [nombre, c] of Object.entries(casos)) {
  const f = path.join(estado, nombre);
  const copias = () => readdirSync(estado).filter((x) => x.startsWith(`${nombre}.bak-`)).map((x) => readFileSync(path.join(estado, x), "utf8"));

  test(`${nombre} cortado: se conserva aparte antes de escribir encima`, async () => {
    const cortado = c.bueno.slice(0, -20);
    writeFileSync(f, cortado);
    const t = await c.abrir();
    await t.ver();
    assert.equal(readFileSync(f, "utf8"), cortado, "leer no escribe");
    await t.tocar();
    await queda(f, (j) => j.version === 1);
    assert.deepEqual(copias(), [cortado]);
  });

  test(`${nombre} cortado, con respaldo: se vuelve a lo último que se guardó bien`, async () => {
    writeFileSync(f, c.bueno);
    await (await c.abrir()).tocar(); // un guardado sano deja el respaldo
    const sano = JSON.parse(readFileSync(f, "utf8"));
    writeFileSync(f, readFileSync(f, "utf8").slice(0, 30));
    const t = await c.abrir();
    assert.ok((await t.ver()).length);
    await t.tocar();
    await queda(f, c.sigue);
    assert.ok(c.sigue(sano));
  });

  test(`${nombre} que una vez no se pudo leer: no se pisa, y al arreglarse vuelve entero con lo nuevo`, async () => {
    writeFileSync(f, c.bueno);
    renameSync(f, `${f}.aparte`);
    mkdirSync(f); // leer da un error que no es «no existe»
    const t = await c.abrir();
    await t.ver();
    await t.tocar();
    assert.deepEqual(readdirSync(f), []);
    rmSync(f, { recursive: true });
    renameSync(`${f}.aparte`, f);
    assert.deepEqual(await t.ver(), c.entero);
    await t.tocar();
    await queda(f, c.tocado);
  });

  test(`${nombre} de otra versión: no se escribe nunca`, async () => {
    const nuevo = JSON.stringify({ ...JSON.parse(c.bueno), version: 7, algo: "nuevo" });
    writeFileSync(f, nuevo);
    const t = await c.abrir();
    await t.ver();
    await t.tocar();
    await esperarEscrituras(5_000);
    assert.equal(readFileSync(f, "utf8"), nuevo);
    assert.ok(!existsSync(`${f}.bak`));
  });

  test(`${nombre} que no está: es vacío y se puede escribir`, async () => {
    const t = await c.abrir();
    await t.ver();
    await t.tocar();
    await queda(f, (j) => j.version === 1);
    assert.deepEqual(copias(), []);
  });
}

test("al arrancar, el idioma y la apariencia salen del respaldo si preferencias.json está cortado", async () => {
  const f = path.join(estado, "preferencias.json");
  writeFileSync(f, '{"version":1,"idi');
  writeFileSync(`${f}.bak`, JSON.stringify({ version: 1, effort: {}, idioma: "en", letra: 17 }));
  const m: typeof import("../electron/preferencias.ts") = await import(`../electron/preferencias.ts?n=${++n}`);
  assert.equal(m.idiomaGuardado(), "en");
  assert.equal(m.aparienciaGuardada().letra, 17);
});
