// El reposo con cosas en marcha (2026-12-08): con un comando corriendo, workers en marcha y tareas de fondo, la ventana pintaba
// 60 cuadros por segundo sin que nadie escribiera (renderer 45-50 % de un núcleo). Lo que no termina nunca lo mueve
// src/barra/latido.ts en pocos pasos por segundo; una animación CSS infinita compone en cada vblank. Este test cuida lo estático:
// ninguna animación CSS infinita nueva fuera de la lista (cada una con su motivo) y el latido lejos de 60 pasos. Lo medido (cuadros
// y script por segundo con la app offscreen) lo cuida scripts/prueba-reposo.mjs en el CI.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const src = path.resolve(import.meta.dirname, "../src");

function cssDe(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? cssDe(path.join(dir, d.name)) : d.name.endsWith(".css") ? [path.join(dir, d.name)] : [],
  );
}

/** Las animaciones CSS infinitas que se permiten, por archivo y nombre del keyframe, con su motivo. */
const PERMITIDAS: Record<string, string> = {
  "index.css:ultra-color": "el chip de ultracode: se pausa sin foco ([data-sin-foco])",
  "index.css:ultra-pixeles": "el chip de ultracode: se pausa sin foco ([data-sin-foco])",
  "index.css:esf-chispas-corren": "sólo con el menú de esfuerzo abierto",
  "index.css:esf-chispas-titilan": "sólo con el menú de esfuerzo abierto",
  "index.css:avz-va": "barra de avance sin porcentaje, mientras dura algo que se pidió; se pausa sin foco",
  "hilo/debate.css:dbt-parpadeo": "el cursor del debate mientras llega texto",
  "paneles/ramas-tarjetas.css:pn-gira": "aplicando ramas, mientras dura lo pedido",
  "paneles/contexto-panel.css:cp-au-gira": "revisando la auditoría, mientras dura lo pedido",
  "paneles/paneles.css:pn-brillo": "un panel cargando",
  "paneles/paneles.css:pl-gira": "probando un modelo local, mientras dura lo pedido",
};

test("ninguna animación CSS infinita fuera de la lista (lo que corre sin fin lo mueve latido.ts)", () => {
  const halladas: string[] = [];
  for (const archivo of cssDe(src)) {
    const css = readFileSync(archivo, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const rel = path.relative(src, archivo).split(path.sep).join("/");
    // Cada declaración `animation: …;` (con varias separadas por coma) o `animation-iteration-count: infinite`.
    for (const m of css.matchAll(/animation(?:-iteration-count)?\s*:\s*([^;}]+)[;}]/g)) {
      for (const parte of m[1].split(",")) {
        if (!/\binfinite\b/.test(parte)) continue;
        const nombre = parte.trim().split(/\s+/).find((x) => /^[a-z][\w-]*$/i.test(x) && !/^(infinite|linear|ease|ease-in|ease-out|ease-in-out|alternate|reverse|normal|both|forwards|backwards)$/.test(x)) ?? "?";
        halladas.push(`${rel}:${nombre}`);
      }
    }
  }
  const nuevas = halladas.filter((h) => !(h in PERMITIDAS));
  assert.deepEqual(nuevas, [], `animaciones CSS infinitas nuevas (moverlas con src/barra/latido.ts o sumarlas con su motivo): ${nuevas.join(", ")}`);
  assert.ok(halladas.length > 0, "el escaneo encontró las de la lista");
});

test("la pastilla de tareas de fondo gira con latido.ts, no con CSS", () => {
  const tsx = readFileSync(path.join(src, "hilo/Fondo.tsx"), "utf8");
  assert.match(tsx, /className="bgt-gira gira-arco"/);
  assert.match(tsx, /latir\(\)/);
  assert.doesNotMatch(readFileSync(path.join(src, "hilo/fondo-pastilla.css"), "utf8"), /@keyframes/);
});

test("el latido va lejos de 60 pasos: menos con foco y menos todavía sin foco", () => {
  const ts = readFileSync(path.join(src, "barra/latido.ts"), "utf8");
  const foco = Number(/export const PASOS_FOCO = (\d+);/.exec(ts)?.[1]);
  const sinFoco = Number(/export const PASOS_SIN_FOCO = (\d+);/.exec(ts)?.[1]);
  assert.ok(foco > 0 && foco <= 30, `con foco: ${foco} pasos/s`);
  assert.ok(sinFoco > 0 && sinFoco < foco && sinFoco <= 12, `sin foco: ${sinFoco} pasos/s`);
  assert.match(ts, /document\.hidden/, "oculta o minimizada no late");
});
