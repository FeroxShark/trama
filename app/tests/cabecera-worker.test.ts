// La cola de la línea bajo el título de un worker (src/hilo/cabecera-worker.ts): commits y archivos tocados. Lo que es cero no sale, y el plural
// sigue el idioma (es: "archivo"; en: "file"). El modelo ya no va en el texto: lo dibuja la marca única (`ui/MarcaModelo.tsx`). Sin React.
import { test } from "node:test";
import assert from "node:assert/strict";
import { colaCabeceraWorker } from "../src/hilo/cabecera-worker.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";

const base = { commits: 2, archivos: 5 };

test("cabecera del worker: en español, con plural de commits y archivos", () => {
  cambiarIdioma("es");
  try {
    assert.equal(colaCabeceraWorker(base), "2 commits · 5 archivos");
    assert.equal(colaCabeceraWorker({ commits: 1, archivos: 1 }), "1 commit · 1 archivo");
  } finally {
    cambiarIdioma("en");
  }
});

test("cabecera del worker: en inglés, con plural de commits y files", () => {
  cambiarIdioma("en");
  assert.equal(colaCabeceraWorker(base), "2 commits · 5 files");
  assert.equal(colaCabeceraWorker({ commits: 1, archivos: 1 }), "1 commit · 1 file");
});

test("cabecera del worker: los ceros se ocultan, sin dejar separadores sueltos", () => {
  cambiarIdioma("en");
  assert.equal(colaCabeceraWorker({ commits: 0, archivos: 0 }), "");
  assert.equal(colaCabeceraWorker({ commits: 0, archivos: 5 }), "5 files");
  assert.equal(colaCabeceraWorker({ commits: 2, archivos: 0 }), "2 commits");
});
