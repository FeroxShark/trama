import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/hilo/techo-caja.css", import.meta.url), "utf8");
const regla = (sel: string) => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\>]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] ?? "";

test("techo abierto: se desplazan las partes juntas; ni los pasos ni la lista de progreso suman otra barra, y el pie queda a la vista", () => {
  assert.match(regla(".techo-rollo"), /max-height:[^;]+;[^}]*overflow-y:\s*auto/);
  assert.match(regla(".techo .tv[data-abierto] .tv-cuerpo"), /overflow:\s*visible/);
  assert.match(regla(".techo .tv-cuerpo :is(.tv-lt, .tv-pasos)"), /max-height:\s*none;[^}]*overflow:\s*visible/);
  const tsx = readFileSync(new URL("../src/hilo/Techo.tsx", import.meta.url), "utf8");
  assert.match(tsx, /\n      <\/div>\n      \{l \? \(\n        <footer className="techo-pie">/, "el pie va fuera de lo que se desplaza");
});
