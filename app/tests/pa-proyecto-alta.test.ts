// `pa --proyecto-alta <carpeta>`: anota un proyecto en el registry sin jq ni rutas a mano (en Windows no hay ni una ni otra). Por `pa`
// entero, con el registry y el HOME en un tmp.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { PROMPT_GEMINI } from "../electron/contexto-local.ts";
import { AYUDA } from "../electron/cli/pa/ayuda.ts";
import { entornoPa } from "./entorno-pa.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-alta-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
const home = path.join(raiz, "home");
const registry = path.join(raiz, "config", "registry.json");
const PA = path.join(import.meta.dirname, "..", "electron", "cli", "pa.ts");
const carpeta = (...p: string[]) => {
  const d = path.join(raiz, ...p);
  mkdirSync(d, { recursive: true });
  return d;
};
mkdirSync(home, { recursive: true });
function pa(args: string[], cwd = raiz) {
  const r = spawnSync(process.execPath, [PA, ...args], {
    cwd, encoding: "utf8", windowsHide: true, timeout: 60_000,
    env: entornoPa({ HOME: home, USERPROFILE: home, PA_STATE: path.join(raiz, "estado"), PROYECTOS_REGISTRY: registry, TRAMA_MODELOS: path.join(raiz, "no.json") }),
  });
  return { rc: r.status, out: r.stdout, err: r.stderr };
}
const anotados = () => (existsSync(registry) ? (JSON.parse(readFileSync(registry, "utf8")).projects as { name: string; path: string }[]) : []);

test("anota una carpeta con espacios, tildes y ñ; repetirla no la duplica; `pa` ya la conoce", () => {
  const d = carpeta("trabajo", "Diseño de año");
  const r = pa(["--proyecto-alta", d]);
  assert.equal(r.rc, 0, r.err);
  assert.match(r.out, /'Diseño de año'/);
  assert.deepEqual(anotados(), [{ name: "Diseño de año", path: d }]);
  const otra = pa(["--proyecto-alta", path.join("trabajo", "Diseño de año") + path.sep]);
  assert.equal(otra.rc, 0, otra.err);
  assert.match(otra.out, /ya estaba .*'Diseño de año'/);
  assert.equal(anotados().length, 1);
  assert.match(pa(["--proyectos"]).out, /Diseño de año/);
});

test("lo que no se puede anotar dice por qué y no cambia el registry", () => {
  const antes = anotados();
  carpeta("otra", "Diseño de año");
  writeFileSync(path.join(raiz, "suelto.txt"), "");
  for (const [args, rc, dice] of [
    [[], 2, /uso: pa --proyecto-alta/],
    [["--no"], 2, /uso: pa --proyecto-alta/],
    [["a", "b"], 2, /entre comillas/],
    [[path.join(raiz, "no-existe")], 1, /no existe/],
    [[path.join(raiz, "suelto.txt")], 1, /no existe/],
    [[home], 1, /personal|sistema/],
    [["~"], 1, /personal|sistema/],
    [[path.join(raiz, "otra", "Diseño de año")], 1, /mismo nombre/],
  ] as const) {
    const r = pa(["--proyecto-alta", ...args]);
    assert.equal(r.rc, rc, `${args}: ${r.out}${r.err}`);
    assert.match(r.err, dice);
  }
  assert.deepEqual(anotados(), antes);
});

test("un registry que no se puede leer no se pisa", () => {
  const bueno = existsSync(registry) ? readFileSync(registry, "utf8") : null;
  carpeta("config");
  writeFileSync(registry, "{roto");
  const r = pa(["--proyecto-alta", carpeta("nuevo")]);
  assert.equal(r.rc, 1);
  assert.match(r.err, /no pude leer/);
  assert.equal(readFileSync(registry, "utf8"), "{roto");
  if (bueno === null) rmSync(registry);
  else writeFileSync(registry, bueno);
});

test("la skill y el prompt de Gemini anotan con ese comando: sin jq, /tmp ni la ruta del registry de Linux", () => {
  const skills = path.join(import.meta.dirname, "..", "..", "motor", "skills");
  for (const n of readdirSync(skills)) {
    const f = path.join(skills, n, "SKILL.md");
    if (existsSync(f)) assert.doesNotMatch(readFileSync(f, "utf8"), /\bjq\b|\/tmp\/|~\/\.config\/proyectos/, n);
  }
  for (const t of [readFileSync(path.join(skills, "trama-orquestar", "SKILL.md"), "utf8"), PROMPT_GEMINI, [AYUDA].flat().join("\n")]) assert.match(t, /pa --proyecto-alta/);
  assert.doesNotMatch(PROMPT_GEMINI, /registry\.json/);
});
