// `npm run prueba:cambio` (scripts/prueba-cambio.mjs): qué pruebas de ventana elige y que ninguna quede sin anotar. Corre sobre
// el árbol de verdad y no abre ninguna ventana. Si mover un import cambia lo esperado, se revisa pruebas-ventana.json.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { leerArchivos } from "../scripts/check-changed.mjs";
import { clavesDelDiff, elegirVentana, leerCapturas, leerConf, partes, quienUsa } from "../scripts/prueba-cambio.mjs";

const APP = path.resolve(import.meta.dirname, "..");
const conf = leerConf();
const archivos = leerArchivos();
const elegir = (cambiados: string[] | null, diffI18n = "") => elegirVentana(cambiados, archivos, conf, { diffI18n });
const ordenadas = (r: { pruebas: string[] }) => [...r.pruebas].sort();
const yml = readFileSync(path.join(APP, "..", ".github", "workflows", "ci.yml"), "utf8");
const enDisco = readdirSync(path.join(APP, "scripts"))
  .map((f) => /^prueba-(.+)\.mjs$/.exec(f)?.[1])
  .filter((n): n is string => !!n && n !== "todas" && n !== "cambio")
  .sort();

test("toda prueba de ventana está anotada: una nueva no puede quedar sin correr nunca", () => {
  assert.deepEqual(Object.keys(conf.pruebas).sort(), enDisco, "anotala en scripts/pruebas-ventana.json");
});

test("lo anotado existe, tiene su duración y dice dónde corre", () => {
  const rutas = archivos.map((f) => f.ruta);
  for (const [nombre, p] of Object.entries(conf.pruebas) as [string, { s: number; ci: string | false; motivo?: string; mira: string[] }][]) {
    assert.ok(p.s > 0, `${nombre}: falta la duración (s)`);
    assert.ok(p.ci ? yml.includes(`\n  ${p.ci}:\n`) : p.motivo, `${nombre}: o un trabajo del CI o el motivo`);
    for (const m of p.mira) {
      const hay = rutas.some((r) => r.startsWith(m)) || existsSync(path.join(APP, m)) || tieneHermanos(m);
      assert.ok(hay, `${nombre}: no existe ${m}`);
    }
  }
  for (const m of [...conf.todo, ...conf.sinSeguir]) assert.ok(existsSync(path.join(APP, m)), `no existe ${m}`);
  for (const n of conf.corto) assert.ok(conf.pruebas[n], `juego corto: no existe ${n}`);
});

/** Un prefijo de nombre (`electron/cli/tablero`) vale si algún archivo empieza así. */
function tieneHermanos(m: string) {
  const dir = path.join(APP, path.dirname(m));
  return existsSync(dir) && readdirSync(dir).some((f) => f.startsWith(path.basename(m)));
}

test("el CI y el json dicen lo mismo", () => {
  const sueltas = [...yml.matchAll(/node scripts\/prueba-([a-z-]+)\.mjs/g)].map((m) => m[1]).filter((n) => n !== "cambio");
  for (const n of sueltas) assert.ok(conf.pruebas[n].ci, `${n} corre en el CI`);
  const porPartes = /prueba-cambio\.mjs --ci=linux-ventana --parte=\$\{\{ matrix\.parte \}\}\/(\d+)/.exec(yml);
  assert.ok(porPartes, "falta el trabajo linux-ventana");
  const n = Number(porPartes[1]);
  assert.ok(yml.includes(`parte: [${Array.from({ length: n }, (_, i) => i + 1).join(", ")}]`), "la matriz no tiene esas partes");
  for (const [nombre, p] of Object.entries(conf.pruebas) as [string, { ci: string | false }][]) {
    if (p.ci && p.ci !== "linux-ventana") assert.ok(sueltas.includes(nombre), `${nombre} dice ${p.ci} y el yml no la corre`);
  }
  const repartidas = partes(conf, "linux-ventana", n);
  assert.deepEqual(
    [...new Set(repartidas.flatMap((p) => p.pruebas))].sort(),
    ["abrir-chat", "achicar-video", "ajustes", "avisos-llegan", "cabecera-pisa", "caja-teclado", "celular", "cerebro", "consola-logo", "dictado-caja", "dormias", "enviar-red", "escena-trabaja", "etapas", "formato", "medio", "modelos-celu", "modos-logo", "pasos", "pregunta-fotos", "rayitas-celu", "recorrido", "recorrido-real", "repeticion", "rueda-chat", "trabaja-conectado", "worker-escenario"],
  );
  for (const p of repartidas) assert.ok(p.s < 300, `una parte suma ${p.s} s en la PC: en el CI pasaría los 6 min`);
});

test("sólo un CSS de hilo/: las que dibujan esa pieza", () => {
  const r = elegir(["app/src/hilo/celular-chat.css"]);
  assert.deepEqual(ordenadas(r), ["caja-teclado", "celular", "dictado-caja", "filos", "fondo"]);
  assert.deepEqual(r.todo, []);
  assert.ok(r.cortados && "ci" in r.cortados, "no se sabe en qué estados: va en el CI");
});

test("sólo barra/: las de la barra y nada del chat", () => {
  const r = elegir(["app/src/barra/CuposRiel.tsx"]);
  assert.deepEqual(ordenadas(r), ["celular", "uso"]);
  assert.deepEqual(r.todo, []);
  assert.equal(r.pruebas[0], "uso", "de la más corta a la más larga");
});

test("sólo electron/cli/: las que usan ese comando, sin textos cortados", () => {
  const r = elegir(["app/electron/cli/tablero.ts"]);
  assert.deepEqual(ordenadas(r), ["iniciar", "mision-tablero", "pendientes", "repasar", "tablero"]);
  assert.deepEqual(r.todo, []);
  assert.equal(r.cortados, null);
  // Lo que ninguna prueba anota no queda en nada: va el juego corto.
  const otro = elegir(["app/electron/cli/pa/rinde.ts"]);
  assert.deepEqual(ordenadas(otro), [...conf.corto].sort());
  assert.match(otro.todo[0], /ninguna prueba lo anota/);
});

test("algo que toca todo: lo dice, va el juego corto y el completo queda para el CI", () => {
  for (const ruta of ["app/src/tokens.css", "app/src/main.tsx", "app/electron/preload.cts", "app/package-lock.json", "app/scripts/electron-aislado.mjs"]) {
    const r = elegir([ruta]);
    assert.deepEqual(ordenadas(r), [...conf.corto].sort(), ruta);
    assert.ok(r.todo.length, ruta);
    assert.ok(!r.cortados || "ci" in r.cortados, ruta);
  }
  assert.ok(elegir(null).todo.length, "sin base de comparación");
});

test("la bandeja de salida corre sus dos pruebas, la de la ventana y la de la web con red frenada", () => {
  const r = ordenadas(elegir(["app/src/hilo/salida.ts"]));
  assert.ok(r.includes("enviar-ya") && r.includes("enviar-red"), r.join(", "));
});

test("«se abre» (el renglón que crece hasta ser el chat) corre su prueba", () => {
  assert.ok(elegir(["app/src/hilo/abrir-chat/abrir-chat.ts"]).pruebas.includes("abrir-chat"));
});

test("lo que no es de la app no corre nada, y una prueba cambiada se corre", () => {
  assert.deepEqual(elegir(["docs/reglas/tests.md", "app/tests/cola.test.ts", "windows/src/x.ts", "CHANGELOG.md"]).pruebas, []);
  assert.deepEqual(elegir(["app/scripts/prueba-vigia.mjs"]).pruebas, ["vigia"]);
});

test("textos cortados: acá sólo los estados que toca el cambio, si se sabe", () => {
  const r = elegir(["app/src/recorrido/Ficha.tsx"]);
  assert.deepEqual(r.cortados, { estados: ["recorrido"] });
  assert.ok(leerCapturas().includes("recorrido"));
  assert.ok(leerCapturas().length > 100, "no se leyeron las capturas de src/modo.ts");
});

test("un texto cambiado corre lo que corre quien lo usa", () => {
  const d = clavesDelDiff('--- a/x\n+++ b/x\n@@ -1 +1 @@\n-  "a.b": "uno",\n+  "a.b": "dos",\n');
  assert.deepEqual(d, { claves: ["a.b"], dudas: false });
  assert.equal(clavesDelDiff('+  "partido en dos renglones",\n').dudas, true);
  const falsos = [
    { ruta: "src/hilo/A.tsx", texto: 't("a.b")', importa: [] },
    { ruta: "src/hilo/B.tsx", texto: "t(`a.${x}`)", importa: [] },
    { ruta: "src/hilo/C.tsx", texto: 't("otra")', importa: [] },
  ];
  assert.deepEqual(quienUsa("a.b", falsos), ["src/hilo/A.tsx", "src/hilo/B.tsx"]);
  const sinDueño = elegir(["app/src/i18n/es.ts"], '+  "clave.que.nadie.usa": "x",\n');
  assert.ok(sinDueño.todo.length);
});
