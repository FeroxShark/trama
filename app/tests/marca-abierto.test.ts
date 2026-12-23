// La marca del chat abierto (fondo y contorno de acento, aria-current) en las tres listas: Calientes, Anteriores y la vista de proyecto.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const leer = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

test("ninguna lista lleva la etiqueta «Abierto» y todas marcan aria-current en el abierto", () => {
  for (const f of ["barra/Calientes.tsx", "barra/ListaGrupos.tsx", "barra/ListaPlana.tsx", "barra/Fila.tsx", "barra/DetalleWorker.tsx"]) {
    const src = leer(f);
    assert.doesNotMatch(src, /MarcaAbierto|lista\.abierto/, `${f} con la etiqueta`);
    if (f !== "barra/DetalleWorker.tsx") assert.match(src, /aria-current=\{\w+ \? "true" : undefined\}/, `${f} sin aria-current`);
  }
});

test("el fondo del abierto es el mismo en las tres listas y en el celular", () => {
  const pinta = (f: string, sel: string) => {
    const css = leer(f);
    const i = css.indexOf(sel);
    assert.ok(i >= 0, `${f}: falta ${sel}`);
    assert.match(css.slice(i, css.indexOf("}", i)), /background(-color)?: var\(--barra-abierta\)/, `${f}: ${sel} sin el fondo`);
  };
  pinta("barra/calientes-islas.css", '.cal-isla:has(> .cal-abrir[aria-current="true"]),');
  pinta("barra/lista-plana.css", ".lp-chat.isla-elegida,");
  pinta("barra/riel-estilos.css", ".lista .fila:is(.lider, .wbtn)[data-activa],");
  pinta("barra/celular-lista.css", ".isla-elegida::after");
});

test("«te necesita» y «falló» no le tapan el fondo al abierto", () => {
  const css = leer("barra/riel-estilos.css");
  const reglas = [...css.matchAll(/([^{}]+)\{[^{}]*background: color-mix\(in srgb, var\(--(?:critico|aviso)\)[^{}]*\}/g)].flatMap((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, "").split(/,\n/));
  const filas = reglas.filter((s) => /\.fila[^ ]*\[data-(?:atencion|espera-tu)/.test(s));
  assert.ok(filas.length >= 8, `${filas.length} reglas`);
  for (const s of filas) assert.match(s, /:not\(\[data-activa\]\)/, s.trim());
});

test("al abrir el panel en el celular la lista lleva el chat abierto a la vista", () => {
  const src = leer("barra/Barra.tsx");
  assert.match(src, /useLayoutEffect\(\(\) => \{\s*if \(angosto && abierta\) ubicarAbierto\(lista\.current\);/);
  assert.match(src, /if \(!abierta\) ubicarAbierto\(lista\.current\);/);
  assert.doesNotMatch(leer("barra/ver-abierto.ts"), /behavior|requestAnimationFrame/);
});
