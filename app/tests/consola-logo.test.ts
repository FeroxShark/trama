// La consola que corre un comando (src/hilo/cerebro/consola-figura.ts): la parte pura. La pantalla la mira
// scripts/prueba-consola-logo.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { cuadroConsola, cursor, dibujarConsola, ENTRA, LINEAS, renglones, resultado, signo } from "../src/hilo/cerebro/consola-figura.ts";
import { cuadroEntra, ENTRA as ENTRA_CEREBRO, type Datos, type Marca, type Tam } from "../src/hilo/cerebro/figura.ts";

const MARCAS: Marca[] = ["claude", "gemini", "agy", "gpt", "grok", "opencode", "local", "ollama", "dsh"];
const TAMS: Tam[] = ["grande", "chico", "mini"];
// Trazos de mentira, reconocibles: los de verdad los pone la ventana desde Logos.tsx.
const DATOS: Datos = {
  claude: "M1 1h2v2H1Z",
  gemini: "M2 2h2v2H2Z",
  gpt: "M200 200h20v20h-20Z",
  google: [["#a10000", "M1 1"], ["#00a100", "M2 2"], ["#0000a1", "M3 3"], ["#a1a100", "M4 4"]],
  naranja: "#d97757",
  degrade: [["0", "#4893fc"], [".5", "#9177c7"], ["1", "#ca6673"]],
};
const fuente = (r: string) => readFileSync(path.join(import.meta.dirname, "..", r), "utf8");
const conColor = (m: Marca) => m === "claude" || m === "gemini" || m === "agy";

test("corriendo, cada empresa es un dibujo distinto en los tres tamaños", () => {
  for (const tam of TAMS) {
    const dibujos = MARCAS.map((m) => JSON.stringify([signo(m, tam, DATOS), cursor(m, tam, DATOS)]));
    assert.equal(new Set(dibujos).size, MARCAS.length, tam);
  }
});

test("el primer cuadro es el logo (o el cerebro) y el último, el signo con su cursor", () => {
  for (const marca of MARCAS)
    for (const tam of TAMS) {
      const primero = cuadroConsola(marca, tam, DATOS, 0);
      assert.match(primero.color + primero.tinta, /<svg x="0" y="0" width="100" height="100"/, marca);
      assert.deepEqual(cuadroConsola(marca, tam, DATOS, 0, "cerebro"), cuadroEntra(marca, tam, DATOS, ENTRA_CEREBRO - 1), marca);
      const fin = cuadroConsola(marca, tam, DATOS, ENTRA - 1);
      const [s, c] = [signo(marca, tam, DATOS, `k${ENTRA - 1}`), cursor(marca, tam, DATOS, `k${ENTRA - 1}`)];
      assert.deepEqual(fin, { color: s.color + c.color, tinta: s.tinta + c.tinta }, marca);
    }
});

test("en miniatura no hay renglones y el signo con el cursor ocupan la caja", () => {
  for (const marca of MARCAS) {
    for (let i = 0; i < LINEAS; i++) assert.deepEqual(renglones(marca, "mini", DATOS, i), { color: "", tinta: "" });
    assert.ok(renglones(marca, "grande", DATOS, 3).color + renglones(marca, "grande", DATOS, 3).tinta, marca);
    assert.equal(dibujarConsola(marca, "mini", DATOS).lineas.color, null);
    assert.equal(dibujarConsola(marca, "mini", DATOS).lineas.tinta, null);
  }
});

test("los colores van en `color` sólo donde son de la marca; ningún fondo fijo y todo hueco es una máscara", () => {
  for (const marca of MARCAS)
    for (const tam of TAMS) {
      const t = dibujarConsola(marca, tam, DATOS);
      assert.equal(!!t.base.color, conColor(marca), `${marca} ${tam}`);
      assert.equal(!!t.base.tinta, !conColor(marca), `${marca} ${tam}`);
      const todo = Object.values(t).flatMap((c) => [c.color, c.tinta]).join("");
      assert.doesNotMatch(todo, /#141417|#f6f7fa|var\(|currentColor|<text/, marca);
      assert.doesNotMatch(todo.replace(/<mask[\s\S]*?<\/mask>/g, ""), /="#000"/, `${marca}: negro fuera de una máscara`);
    }
});

test("cada tira es un SVG suelto, con sus cuadros, sin ids repetidos y de menos de 250 KB", () => {
  for (const marca of MARCAS)
    for (const tam of TAMS) {
      const t = dibujarConsola(marca, tam, DATOS);
      for (const [que, n] of [["ent", ENTRA], ["entc", ENTRA], ["base", 1], ["cursor", 1], ["lineas", LINEAS]] as const)
        for (const svg of [t[que].color, t[que].tinta]) {
          if (!svg) continue;
          const donde = `${marca} ${tam} ${que}`;
          assert.ok(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${n * 100}" height="100"`), donde);
          assert.ok(svg.length < 250_000, `${donde}: ${svg.length}`);
          const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
          assert.equal(new Set(ids).size, ids.length, `${donde}: ids repetidos`);
          for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(id!), `${donde}: falta #${id}`);
          assert.ok(!svg.includes("NaN") && !svg.includes("undefined"), donde);
        }
    }
});

test("el tilde y la cruz se distinguen por la forma y quedan adentro de la caja", () => {
  for (const tam of TAMS) {
    const [bien, mal] = [resultado(tam, true), resultado(tam, false)];
    assert.equal(bien.match(/<polyline/g)!.length, 1);
    assert.equal(mal.match(/<polyline/g)!.length, 2);
    for (const svg of [bien, mal]) {
      const w = Number(/stroke-width="([\d.]+)"/.exec(svg)![1]) / 2;
      for (const [, x, y] of [...svg.matchAll(/points="([^"]+)"/g)].flatMap((m) => m[1]!.split(" ").map((p) => ["", ...p.split(",")])))
        for (const v of [Number(x), Number(y)]) assert.ok(v - w >= 0 && v + w <= 100, `${tam}: ${v}`);
    }
  }
});

test("se mueve sólo con transform y opacity, con el reloj común, y es decorativo", () => {
  assert.doesNotMatch(fuente("src/hilo/cerebro/consola.css"), /@keyframes|transition|animation|gradient/);
  const reloj = fuente("src/barra/latido-compositor.ts");
  assert.match(reloj, /clase: "co-lineas-mueve"[^\n]*ms: 2400[^\n]*lineal: true/);
  assert.match(reloj, /clase: "co-cursor-mueve"[^\n]*ms: 1200[^\n]*opacity/);
  assert.match(fuente("src/hilo/cerebro/LogoConsola.tsx"), /aria-hidden="true"/);
});
