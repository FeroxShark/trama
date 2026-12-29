// El logo que se hace cerebro (src/hilo/cerebro): la parte pura, que arma las tiras de cuadros. La pantalla la mira
// scripts/prueba-cerebro.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { cuadroEntra, cuadroVida, dibujarTiras, ENTRA, piezasCerebro, VIDA, type Datos, type Marca, type Tam } from "../src/hilo/cerebro/figura.ts";

const MARCAS: Marca[] = ["claude", "gemini", "agy", "gpt", "grok", "opencode", "local", "ollama", "dsh"];
const TAMS: Tam[] = ["grande", "chico", "mini"];
// Trazos de mentira, reconocibles: los de verdad los pone la ventana desde Logos.tsx.
const DATOS: Datos = {
  claude: "M1 1h2v2H1Z",
  gemini: "M2 2h2v2H2Z",
  gpt: "M200 200h20v20h-20Z",
  google: [["#a10000", "M1 1"], ["#00a100", "M2 2"], ["#0000a1", "M3 3"], ["#a1a100", "M4 4"]],
  naranja: "#d97757",
  degrade: [["0", "#4893fc"], ["1", "#ca6673"]],
};
const fuente = (r: string) => readFileSync(path.join(import.meta.dirname, "..", r), "utf8");
const nums = (s: string) => [...s.matchAll(/ d="(M[^"]*Z)"/g)].map((m) => m[1]!);

test("cada cerebro son 12 piezas de 24 puntos, adentro de la caja y con las dos mitades en espejo", () => {
  for (const marca of MARCAS) {
    const piezas = piezasCerebro(marca);
    assert.equal(piezas.length, 12, marca);
    for (const { p } of piezas) {
      assert.equal(p.length, 24, marca);
      for (const [x, y] of p) assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100, `${marca}: ${x},${y} se sale`);
    }
    for (let k = 0; k < 5; k++)
      piezas[k]!.p.forEach(([x, y], j) => {
        const [ex, ey] = piezas[k + 6]!.p[j]!;
        assert.ok(Math.abs(100 - x - ex) < 1e-9 && Math.abs(y - ey) < 1e-9, `${marca}: la pieza ${k} no tiene espejo`);
      });
  }
});

test("las formas propias (OpenCode, local, Grok, Ollama y DeepSeek) no repiten la redonda ni se repiten entre ellas", () => {
  const forma = (m: Marca) => JSON.stringify(piezasCerebro(m).map((z) => z.p.map((p) => p.map(Math.round))));
  const formas = ["claude", "opencode", "local", "grok", "ollama", "dsh"].map((m) => forma(m as Marca));
  assert.equal(new Set(formas).size, formas.length);
  for (const m of ["gemini", "agy", "gpt"] as const) assert.equal(forma(m), formas[0], `${m} va con el borde redondo`);
});

test("el primer cuadro es el logo a toda la caja y el último ya no lo tiene", () => {
  for (const marca of MARCAS) {
    const primero = cuadroEntra(marca, "grande", DATOS, 0);
    assert.match(primero.color + primero.tinta, /<svg x="0" y="0" width="100" height="100"/, marca);
    const ultimo = cuadroEntra(marca, "grande", DATOS, ENTRA - 1);
    // Los cuadros de logo que se apagan son los primeros (t < 0,3); el último es sólo el cerebro y su marca.
    assert.doesNotMatch(ultimo.color + ultimo.tinta, /width="92"/, marca);
  }
});

test("los colores van en `color` sólo donde son de la marca; el resto es `tinta`, que sigue al tema", () => {
  for (const marca of MARCAS) {
    const t = dibujarTiras(marca, "grande", DATOS);
    const conColor = marca === "claude" || marca === "gemini" || marca === "agy";
    assert.equal(!!t.ent.color, conColor, marca);
    assert.equal(!!t.vida.color, conColor, marca);
    assert.equal(!!t.ent.tinta, !conColor || marca === "agy", marca);
    // Ningún hueco se pinta con un color de fondo: los huecos son máscaras (negro y blanco sólo adentro de <mask>).
    const todo = [t.ent.color, t.ent.tinta, t.vida.color, t.vida.tinta].join("");
    assert.doesNotMatch(todo, /#141417|#f6f7fa|var\(|currentColor|<text/, marca);
    assert.doesNotMatch(todo.replace(/<mask[\s\S]*?<\/mask>/g, ""), /="#000"/, `${marca}: negro fuera de una máscara`);
  }
});

test("la vida aclara una pieza por vez; en miniatura no usa los pliegues de abajo", () => {
  const encendidos = (m: Marca, tam: Tam) => Array.from({ length: VIDA }, (_, i) => cuadroVida(m, tam, DATOS, i)).filter((c) => c.color || c.tinta).length;
  for (const marca of MARCAS) {
    assert.equal(encendidos(marca, "grande"), VIDA, marca);
    assert.equal(encendidos(marca, "mini"), VIDA - 8, marca);
  }
});

test("cada tira es un SVG suelto, con un cuadro por paso y de menos de 250 KB", () => {
  for (const marca of MARCAS)
    for (const tam of TAMS) {
      const t = dibujarTiras(marca, tam, DATOS);
      for (const [svg, n] of [[t.ent.color, ENTRA], [t.ent.tinta, ENTRA], [t.vida.color, VIDA], [t.vida.tinta, VIDA]] as const) {
        if (!svg) continue;
        assert.ok(svg.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${n * 100}" height="100"`), `${marca} ${tam}`);
        assert.ok(svg.length < 250_000, `${marca} ${tam}: ${svg.length}`);
        const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]!);
        assert.equal(new Set(ids).size, ids.length, `${marca} ${tam}: ids repetidos`);
        for (const [, id] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(id!), `${marca} ${tam}: falta #${id}`);
        assert.ok(!svg.includes("NaN") && !svg.includes("undefined"), `${marca} ${tam}`);
        assert.ok(nums(svg).length > 0 || n === VIDA, `${marca} ${tam}`);
      }
    }
});

test("se mueve sólo con transform, con el reloj común, y es decorativo", () => {
  const css = fuente("src/hilo/cerebro/cerebro.css");
  assert.doesNotMatch(css, /@keyframes|transition|animation/);
  assert.match(fuente("src/barra/latido-compositor.ts"), /clase: "cb-vida-mueve"[^\n]*ms: 3840[^\n]*lineal: true/);
  assert.match(fuente("src/hilo/cerebro/LogoCerebro.tsx"), /aria-hidden="true"/);
});
