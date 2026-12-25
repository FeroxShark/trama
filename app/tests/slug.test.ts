// El slug de un proyecto y las reglas de su nombre (electron/slug.ts): carpetas con tildes, ñ, punto adelante u otro alfabeto.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PROYECTO } from "../electron/pa.ts";
import { SLUG } from "../electron/proyectos-alias.ts";
import { slug as slugApp } from "../electron/registro.ts";
import { NOMBRE_PROYECTO, slugDeNombre } from "../electron/slug.ts";
import { slugDe as slugCorridas } from "../electron/cli/pa/corridas.ts";
import { slugDe as slugPolitica } from "../electron/cli/pa/politica.ts";
import { slugDe as slugRamas } from "../electron/cli/pa/ramas-base.ts";
import { slugDe as slugWorktrees } from "../electron/cli/pa/worktrees.ts";

const deLaRuta = [slugApp, slugCorridas, slugPolitica, slugRamas, slugWorktrees];
/** La cuenta de siempre (`slug_de` del bash): con ella se nombraron las ramas y las carpetas que ya existen. */
const deSiempre = (n: string) => n.replace(/[^A-Za-z0-9._-]/g, "-").toLowerCase();

test("lo que ya daba un slug válido sigue idéntico: nombra ramas, worktrees y estado que ya existen", () => {
  for (const n of ["trama", "asistente-voz", "llama.cpp", "Mi App (2)", "MiApp", "Diseño web", "año_2026", "_privado", "3d", "a--b-", "x.y.z", "Café", "web ñandú", "a\u0301rbol"]) {
    const s = deSiempre(n);
    assert.match(s, PROYECTO);
    for (const f of deLaRuta) assert.equal(f(`/home/ana/${n}`), s, n);
  }
});

test("un slug nunca empieza con guion ni con punto, y la app y git lo aceptan", () => {
  for (const [n, s] of [["Índice", "p-ndice"], ["Ñandú", "p-and-"], [".dotfiles", "p.dotfiles"], ["日本", "p--"], ["-raro", "p-raro"]] as const) {
    for (const f of deLaRuta) assert.equal(f(`/home/ana/${n}`), s, n);
    assert.match(s, PROYECTO);
    assert.match(s, SLUG);
    assert.equal(spawnSync("git", ["check-ref-format", "--branch", `pa/${s}/20261224-100000-1`], { windowsHide: true }).status, 0, s);
  }
  assert.equal(slugDeNombre(""), "", "sin nombre no hay slug");
  // sacarle lo del principio juntaría el estado de dos proyectos que hoy están separados
  assert.notEqual(slugDeNombre(".config"), slugDeNombre("config"));
  assert.notEqual(slugDeNombre("Índice"), slugDeNombre("ndice"));
});

test("el nombre de un proyecto: letras de cualquier idioma; rutas, comillas, saltos y opciones no", () => {
  for (const n of ["Diseño web", "Índice", "日本語", "проект", "a\u0301rbol", ".dotfiles", "Bootstrap NAS", "a", "x".repeat(100)]) assert.match(n, NOMBRE_PROYECTO, n);
  for (const n of ["", ".", "..", "../fuera", "a/b", "a\\b", "-x", "–x", " x", "x ", 'a"b', "a'b", "a`b", "a$b", "a;b", "a\nb", "a\n", "a\0b", "a\u202eb", "x".repeat(101)]) assert.doesNotMatch(n, NOMBRE_PROYECTO, JSON.stringify(n));
});

test("la cuenta del slug está en un solo lugar", () => {
  const raiz = path.join(import.meta.dirname, "..", "electron");
  const copias = (readdirSync(raiz, { recursive: true }) as string[]).filter((f) => /\.c?ts$/.test(f) && f !== "slug.ts" && /replace\(\/\[\^A-Za-z0-9\._-\]\/g, "-"\)\.toLowerCase/.test(readFileSync(path.join(raiz, f), "utf8")));
  assert.deepEqual(copias, []);
});
