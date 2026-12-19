// La marca del chat abierto (pastilla «Abierto», contorno de 2 px y aria-current) en las tres listas: Calientes, Anteriores y la vista de proyecto.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { es } from "../src/i18n/es.ts";
import { en } from "../src/i18n/en.ts";

const leer = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");

test("cada lista de chats dibuja la pastilla «Abierto» y marca aria-current en el abierto", () => {
  for (const f of ["barra/Calientes.tsx", "barra/ListaPlana.tsx", "barra/Fila.tsx"]) {
    const src = leer(f);
    assert.match(src, /<MarcaAbierto \/>/, `${f} sin pastilla`);
    assert.match(src, /aria-current=\{\w+ \? "true" : undefined\}/, `${f} sin aria-current`);
  }
});

test("la pastilla lleva palabra en español e inglés", () => {
  assert.equal((es as Record<string, string>)["lista.abierto"], "Abierto");
  assert.equal((en as Record<string, string>)["lista.abierto"], "Open");
});

test("el celular cambió la barra de 3 px por el contorno de 2 px, y .isla-elegida global quedó igual", () => {
  const cel = leer("barra/celular-lista.css");
  assert.doesNotMatch(cel, /width: 0\.1875rem/);
  assert.match(cel, /isla-elegida::after[\s\S]*?border: 2px solid var\(--acento\)/);
  assert.match(leer("barra/riel-estilos.css"), /\.lista \.fila\[data-activa\][\s\S]*?inset 0 0 0 0\.125rem var\(--acento\)/);
});

test("al abrir el panel en el celular la lista lleva el chat abierto a la vista", () => {
  const src = leer("barra/Barra.tsx");
  assert.match(src, /useLayoutEffect\(\(\) => \{\s*if \(angosto && abierta\) ubicarAbierto\(lista\.current\);/);
  assert.match(src, /if \(!abierta\) ubicarAbierto\(lista\.current\);/);
  assert.doesNotMatch(leer("barra/ver-abierto.ts"), /behavior|requestAnimationFrame/);
});
