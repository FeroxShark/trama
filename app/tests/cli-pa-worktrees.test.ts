// cli/pa/worktrees.ts: worktree fijo por puesto, rama por corrida, trabajo huérfano, cachés compartidos y dirs de build, contra un
// repo git real en un tmp. Los nombres y la deducción de puestos son puros (también la disposición corta de Windows).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { testPosix } from "./plataforma.ts";
import { prologo, type Env, type Pa } from "../electron/cli/pa/entorno.ts";
import { commitearHuerfano as commitearHuerfanoBase, fijarProyecto, limpiarBuild as limpiarBuildBase, suciosDe as suciosDeBase, puestoDeRuta as puestoDeRutaBase, PUESTO_INTEGRAR, wtDePuesto as wtDePuestoBase } from "../electron/cli/pa/ramas-base.ts";
import { limpiarBuild as limpiarBuildLanzar, suciosDe as suciosDeLanzar } from "../electron/cli/pa/sucios.ts";
import {
  adoptarHuerfanas,
  archivosAjenos,
  desenlazarCaches,
  borrarRamaVacia,
  suciosDe as suciosDeWorktrees,
  dirsDeBuild,
  enlazarCaches,
  escapar,
  limpiarBuild,
  prepararWorktree,
  puestoDeCorrida,
  puestoDeRuta,
  puestoParaRetomar,
  rutaPorcelain,
  slugDe,
  sufPuesto,
  suciosDe,
  wtDePuesto,
  wtDeRama,
  type Proyecto,
} from "../electron/cli/pa/worktrees.ts";
import { armarLanzamiento, escribirCorrida, escribirHilo, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { desenlazarCaches as desenlazarAlIntegrar } from "../electron/cli/pa/ramas-base.ts";
import { esArchivoSecreto } from "../electron/cli/pa/motores/privacidad.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function armar(extra: Env = {}) {
  const raiz = realpathSync(carpetaTemporal("pa-wt-"));
  const state = path.join(raiz, "estado");
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta, { recursive: true });
  const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-C", cwd, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git(ruta, "init", "-q", "-b", "main");
  writeFileSync(path.join(ruta, ".gitignore"), "node_modules/\n.env\n/target/\n");
  git(ruta, "add", ".gitignore");
  git(ruta, "commit", "-q", "-m", "init");
  let err = "";
  const env: Env = {
    HOME: raiz,
    PA_STATE: state,
    PA_PROJ: path.join(raiz, "proj"),
    GIT_AUTHOR_NAME: "x",
    GIT_AUTHOR_EMAIL: "a@b",
    GIT_COMMITTER_NAME: "x",
    GIT_COMMITTER_EMAIL: "a@b",
    PATH: process.env.PATH,
    ...extra,
  };
  const pa = prologo([], env, { out: () => {}, err: (s) => (err += s) });
  mkdirSync(path.join(state, "demo"), { recursive: true });
  const proy = (ts: string, motor?: string, modelo?: string): Proyecto => ({ pa, proyecto: "demo", ruta, slug: "demo", dir: path.join(state, "demo"), ts, motor, modelo });
  return { raiz, state, ruta, pa, proy, err: () => err, git };
}

test("nombres: slug, sufijo de puesto, línea porcelain y escapar como Claude Code", () => {
  assert.equal(slugDe("/home/x/Mi App (2)"), "mi-app--2-");
  assert.equal(slugDe("/home/x/llama.cpp"), "llama.cpp");
  assert.equal(sufPuesto("1"), "");
  assert.equal(sufPuesto(""), "");
  assert.equal(sufPuesto("3"), "@3");
  assert.equal(sufPuesto("aca"), "@aca");
  assert.equal(rutaPorcelain(" M src/a.ts"), "src/a.ts");
  assert.equal(rutaPorcelain("R  viejo.ts -> nuevo.ts"), "nuevo.ts");
  assert.equal(rutaPorcelain('?? "con espacio.txt"'), "con espacio.txt");
  assert.equal(escapar("/home/x/llama.cpp"), "-home-x-llama-cpp");
});

test("puestos por ruta: worktrees/<slug> es el 1, <slug>@k el k y cualquier otra el tree principal", () => {
  const pa = { state: "/e/pa", plat: "linux", env: { PA_STATE: "/e/pa" }, home: "/h" } as unknown as Pa;
  const x = { pa, slug: "demo" } as Proyecto;
  assert.equal(wtDePuesto(x, "1"), "/e/pa/worktrees/demo");
  assert.equal(wtDePuesto(x, "2"), "/e/pa/worktrees/demo@2");
  assert.equal(puestoDeRuta(x, "/e/pa/worktrees/demo"), "1");
  assert.equal(puestoDeRuta(x, "/e/pa/worktrees/demo@3"), "3");
  assert.equal(puestoDeRuta(x, "/e/pa/worktrees/demolito"), "aca");
  assert.equal(puestoDeRuta(x, "/home/x/demo"), "aca");
});

test("puestos por ruta en Windows: %LOCALAPPDATA%\\trama\\wt\\<slug>\\<k> (corto, MAX_PATH), sin distinguir mayúsculas", () => {
  const pa = { state: "C:\\U\\AppData\\Local\\trama\\estado\\pa", plat: "win32", env: { LOCALAPPDATA: "C:\\U\\AppData\\Local" }, home: "C:\\U" } as unknown as Pa;
  const x = { pa, slug: "demo" } as Proyecto;
  assert.equal(wtDePuesto(x, "1"), "C:\\U\\AppData\\Local\\trama\\wt\\demo\\1");
  assert.equal(wtDePuesto(x, "2"), "C:\\U\\AppData\\Local\\trama\\wt\\demo\\2");
  assert.equal(puestoDeRuta(x, "c:\\u\\appdata\\local\\trama\\wt\\DEMO\\2"), "2");
  assert.equal(puestoDeRuta(x, "C:\\U\\proyectos\\demo"), "aca");
  // con PA_STATE manda el estado (los tests): la disposición de siempre
  const pb = { ...pa, state: "C:\\e", env: { PA_STATE: "C:\\e" } } as unknown as Pa;
  assert.equal(wtDePuesto({ pa: pb, slug: "demo" } as Proyecto, "2"), path.win32.join("C:\\e", "worktrees", "demo@2"));
});

test("integrar (ramas-base) usa la misma disposición que el lanzamiento: la corta de Windows, el puesto `integrar` y PA_STATE explícito (B082)", () => {
  const pa = { state: "C:\\U\\AppData\\Local\\trama\\estado\\pa", plat: "win32", env: { LOCALAPPDATA: "C:\\U\\AppData\\Local" }, home: "C:\\U" } as unknown as Pa;
  const x = { pa, slug: "demo" } as Proyecto;
  assert.equal(wtDePuestoBase(x, "2"), wtDePuesto(x, "2"));
  assert.equal(wtDePuestoBase(x, PUESTO_INTEGRAR), "C:\\U\\AppData\\Local\\trama\\wt\\demo\\integrar");
  assert.equal(puestoDeRutaBase(x, "C:\\U\\AppData\\Local\\trama\\wt\\demo\\2"), "2");
  assert.equal(puestoDeRutaBase(x, wtDePuestoBase(x, PUESTO_INTEGRAR)), PUESTO_INTEGRAR);
  assert.equal(puestoDeRutaBase(x, "C:\\U\\proyectos\\demo"), "aca");
  // con PA_STATE explícito, la disposición larga de siempre
  const pb = { state: "C:\\e", plat: "win32", env: { PA_STATE: "C:\\e" }, home: "C:\\U" } as unknown as Pa;
  assert.equal(wtDePuestoBase({ pa: pb, slug: "demo" } as Proyecto, "2"), path.win32.join("C:\\e", "worktrees", "demo@2"));
  assert.equal(puestoDeRutaBase({ pa: pb, slug: "demo" } as Proyecto, path.win32.join("C:\\e", "worktrees", "demo@2")), "2");
});

testPosix("preparar: rama nueva desde HEAD en el worktree del puesto, con node_modules, .env y la memoria compartidos", async () => {
  const s = armar();
  mkdirSync(path.join(s.ruta, "node_modules", "x"), { recursive: true });
  mkdirSync(path.join(s.ruta, "web", "node_modules"), { recursive: true });
  writeFileSync(path.join(s.ruta, ".env"), "CLAVE=1\n");
  writeFileSync(path.join(s.ruta, "Cargo.toml"), "[package]\n");
  const x = s.proy("20261028-100000-1");
  const t = await prepararWorktree(x, "", "2");
  assert.equal(t.codigo, 0);
  assert.equal(t.rutaTrabajo, path.join(s.state, "worktrees", "demo@2"));
  assert.equal(t.rama, "pa/demo/20261028-100000-1");
  assert.equal(t.base, s.git(s.ruta, "rev-parse", "HEAD").stdout.trim());
  assert.equal(t.usaWorktree, true);
  assert.equal(t.cargoTargetDir, path.join(s.ruta, "target"));
  assert.equal(s.git(t.rutaTrabajo, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim(), t.rama);
  assert.equal(readlinkSync(path.join(t.rutaTrabajo, "node_modules")), path.join(s.ruta, "node_modules"));
  assert.equal(readlinkSync(path.join(t.rutaTrabajo, "web", "node_modules")), path.join(s.ruta, "web", "node_modules"));
  assert.equal(readlinkSync(path.join(t.rutaTrabajo, ".env")), path.join(s.ruta, ".env"));
  const mem = path.join(s.raiz, "proj", escapar(t.rutaTrabajo), "memory");
  assert.equal(readlinkSync(mem), path.join(s.raiz, "proj", escapar(s.ruta), "memory"));
  assert.equal(await wtDeRama(x, t.rama), t.rutaTrabajo);
  // los enlaces sueltos no son trabajo (una carpeta sin trackear que sólo tiene un enlace sí aparece, como en el bash)
  assert.deepEqual(await suciosDe(x, t.rutaTrabajo), ["?? web/"]);
});

testPosix("preparar: un worker de otro proveedor no ve el .env ni las instrucciones locales (sí .venv)", async () => {
  const s = armar();
  writeFileSync(path.join(s.ruta, ".env"), "CLAVE=1\n");
  writeFileSync(path.join(s.ruta, "CLAUDE.local.md"), "local\n");
  mkdirSync(path.join(s.ruta, ".venv"));
  const t = await prepararWorktree(s.proy("t1", "agy"), "", "1");
  assert.equal(existsSync(path.join(t.rutaTrabajo, ".env")), false);
  assert.equal(existsSync(path.join(t.rutaTrabajo, "CLAUDE.local.md")), false);
  assert.equal(lstatSync(path.join(t.rutaTrabajo, ".venv")).isSymbolicLink(), true);
});

testPosix("preparar: ollama de nube (-cloud / :cloud) no enlaza .env ni instrucciones locales; ollama local sí", async () => {
  const s = armar();
  writeFileSync(path.join(s.ruta, ".env"), "CLAVE=1\n");
  writeFileSync(path.join(s.ruta, "CLAUDE.local.md"), "local\n");
  mkdirSync(path.join(s.ruta, ".claude"), { recursive: true });
  writeFileSync(path.join(s.ruta, ".claude", "settings.local.json"), "{}\n");
  mkdirSync(path.join(s.ruta, ".venv"));

  // Primero corre Claude (deja el .env enlazado en el puesto); el cloud siguiente no puede heredarlo
  const t0 = await prepararWorktree(s.proy("t0", "claude", "claude-sonnet-5-6"), "", "1");
  assert.equal(existsSync(path.join(t0.rutaTrabajo, ".env")), true);

  for (const [id, modelo] of [["t1", "ollama:gpt-oss:120b-cloud"], ["t2", "ollama:kimi-k2.5:cloud"]] as const) {
    const t = await prepararWorktree(s.proy(id, "ollama", modelo), "", "1");
    assert.equal(existsSync(path.join(t.rutaTrabajo, ".env")), false, `${modelo} no debe enlazar .env`);
    assert.equal(existsSync(path.join(t.rutaTrabajo, "CLAUDE.local.md")), false);
    assert.equal(existsSync(path.join(t.rutaTrabajo, ".claude", "settings.local.json")), false);
    assert.equal(lstatSync(path.join(t.rutaTrabajo, ".venv")).isSymbolicLink(), true);
  }

  // En Windows (simulado) tampoco hace hardlink ni copia de .env para un cloud
  const pw = { ...s.pa, plat: "win32" } as Pa;
  const xw = { ...s.proy("t3", "ollama", "ollama:gpt-oss:120b-cloud"), pa: pw };
  await desenlazarCaches(xw, t0.rutaTrabajo);
  enlazarCaches(xw, s.ruta, t0.rutaTrabajo);
  assert.equal(existsSync(path.join(t0.rutaTrabajo, ".env")), false);

  // Un ollama que corre en la máquina sigue compartiendo todo
  const tl = await prepararWorktree(s.proy("t4", "ollama", "ollama:qwen3-coder:30b"), "", "1");
  assert.equal(lstatSync(path.join(tl.rutaTrabajo, ".env")).isSymbolicLink(), true);
  assert.equal(lstatSync(path.join(tl.rutaTrabajo, "CLAUDE.local.md")).isSymbolicLink(), true);
  assert.equal(lstatSync(path.join(tl.rutaTrabajo, ".claude", "settings.local.json")).isSymbolicLink(), true);
  assert.equal(lstatSync(path.join(tl.rutaTrabajo, ".venv")).isSymbolicLink(), true);
});

testPosix("preparar: dos repos con la misma carpeta final no comparten worktree: el segundo sale 87 y no toca el primero (B079)", async () => {
  const s = armar();
  const a = await prepararWorktree(s.proy("t1"), "", "1");
  assert.equal(a.codigo, 0);
  // otro clon de la misma historia, también en una carpeta `demo`
  const otra = path.join(s.raiz, "otro", "demo");
  mkdirSync(path.dirname(otra), { recursive: true });
  spawnSync("git", ["clone", "-q", s.ruta, otra]);
  const y: Proyecto = { ...s.proy("t2"), ruta: otra };
  const antes = s.git(a.rutaTrabajo, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim();
  const b = await prepararWorktree(y, "", "1");
  assert.equal(b.codigo, 87);
  assert.match(s.err(), /es de otro repositorio/);
  assert.equal(s.git(a.rutaTrabajo, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim(), antes, "el worktree del primero sigue en su rama");
  // el mismo repo sí lo reusa
  assert.equal((await prepararWorktree(s.proy("t3"), "", "1")).codigo, 0);
});

testPosix("preparar: --leer, --aca y un proyecto sin commits corren en el tree principal", async () => {
  const s = armar();
  const x = s.proy("t1");
  for (const t of [await prepararWorktree(x, "", "1", { leer: true }), await prepararWorktree(x, "", "aca")]) {
    assert.deepEqual(t, { codigo: 0, rutaTrabajo: s.ruta, rama: "", base: "", usaWorktree: false });
  }
  const vacio = path.join(s.raiz, "vacio");
  mkdirSync(vacio);
  s.git(vacio, "init", "-q");
  const t = await prepararWorktree({ ...x, ruta: vacio }, "", "1");
  assert.equal(t.rutaTrabajo, vacio);
  assert.equal(existsSync(path.join(s.state, "worktrees")), false);
});

testPosix("huérfano: lo que dejó un worker muerto se commitea en su rama, sin dirs de build ni symlinks externos", async () => {
  const s = armar();
  mkdirSync(path.join(s.ruta, "node_modules"));
  const a = await prepararWorktree(s.proy("20261028-100000-1"), "", "1");
  const wt = a.rutaTrabajo;
  writeFileSync(path.join(wt, "trabajo.txt"), "medio hecho\n");
  mkdirSync(path.join(wt, "target", "debug"), { recursive: true });
  writeFileSync(path.join(wt, "target", "debug", "bin"), "x");
  symlinkSync(os.tmpdir(), path.join(wt, "afuera"));
  const b = await prepararWorktree(s.proy("20261028-100000-2"), "", "1");
  assert.equal(b.codigo, 0, s.err());
  assert.equal(b.rama, "pa/demo/20261028-100000-2");
  assert.match(s.err(), /pa: no commiteo artefactos de build del huérfano: target\n/);
  assert.match(s.err(), /pa: OJO: 'afuera' es un symlink que apunta fuera del worktree/);
  assert.match(s.err(), /pa: el worktree demo tenía trabajo huérfano; quedó commiteado en 'pa\/demo\/20261028-100000-1'\.\n/);
  const archivos = s.git(s.ruta, "show", "--name-only", "--format=", "pa/demo/20261028-100000-1").stdout.trim().split("\n");
  assert.deepEqual(archivos, ["trabajo.txt"]);
  assert.equal(s.git(s.ruta, "log", "-1", "--format=%s", "pa/demo/20261028-100000-1").stdout.trim(), "pa: huérfano de pa/demo/20261028-100000-1");
});

/** Los parches que dejó el rescate de sucios ajenos. */
const rescates = (s: ReturnType<typeof armar>) => {
  const d = path.join(s.state, "demo", "rescates");
  return existsSync(d) ? readdirSync(d).map((n) => path.join(d, n)) : [];
};
const hace = (ruta: string) => utimesSync(ruta, new Date("2020-01-01T00:00:00Z"), new Date("2020-01-01T00:00:00Z"));

/** Lo que `pa` deja anotado de una corrida: dónde trabajó, en qué rama y desde cuándo. */
function anotar(s: ReturnType<typeof armar>, id: string, rama: string, wt: string, inicio: number, origen = "") {
  const dir = path.join(s.state, "demo");
  writeFileSync(path.join(dir, `${id}.corrida`), `ruta_trabajo=${wt}\nrama=${rama}\nbase=\nproyecto=demo\norigen=${origen}\nleer=0\npuesto=1\n`);
  writeFileSync(path.join(dir, `${id}.hilo`), `tarea=t\ninicio=${inicio}\nrama=${rama}\n`);
}
const hilo = (s: ReturnType<typeof armar>, id: string) => readFileSync(path.join(s.state, "demo", `${id}.hilo`), "utf8");
const S0 = Math.floor(Date.now() / 1000);
const UNO = "20261110-043331-1";
const DOS = "20261110-064406-2";

/** Una corrida que tocó dos archivos y commiteó uno: el otro quedó suelto y es más viejo que su propio commit. */
async function commitParcial(s: ReturnType<typeof armar>) {
  const a = await prepararWorktree(s.proy(UNO), "", "1");
  anotar(s, UNO, a.rama, a.rutaTrabajo, S0 - 600);
  writeFileSync(path.join(a.rutaTrabajo, "olvidado.txt"), "me olvidé de éste\n");
  hace(path.join(a.rutaTrabajo, "olvidado.txt"));
  writeFileSync(path.join(a.rutaTrabajo, "bueno.txt"), "listo\n");
  s.git(a.rutaTrabajo, "add", "bueno.txt");
  s.git(a.rutaTrabajo, "commit", "-q", "-m", "a medias");
  return a;
}

/**
 * La superada de verdad: la corrida uno dejó restos en su puesto y otra, en OTRO puesto, siguió la rama y commiteó después. El puesto de
 * la primera queda parado en la rama nueva con los archivos de antes.
 */
async function superada(s: ReturnType<typeof armar>, restos: (wt: string) => void) {
  const a = await prepararWorktree(s.proy(UNO), "", "1");
  const wt = a.rutaTrabajo;
  anotar(s, UNO, a.rama, wt, S0 - 600);
  restos(wt);
  const otro = path.join(s.state, "worktrees", "demo@2");
  s.git(s.ruta, "worktree", "add", "-q", "--detach", otro, a.rama);
  anotar(s, DOS, a.rama, otro, S0 - 300, UNO);
  writeFileSync(path.join(otro, "bueno.txt"), "rehecho\n");
  s.git(otro, "add", "bueno.txt");
  s.git(otro, "commit", "-q", "-m", "la corrida nueva");
  s.git(s.ruta, "update-ref", `refs/heads/${a.rama}`, s.git(otro, "rev-parse", "HEAD").stdout.trim());
  writeFileSync(path.join(wt, "bueno.txt"), "lo de antes\n");
  hace(path.join(wt, "bueno.txt"));
  return a;
}

testPosix("huérfano de una sola corrida con commit parcial: lo que olvidó commitear queda en su rama, no en un parche", async () => {
  for (const barrer of ["lanzar", "integrar"]) {
    const s = armar();
    const a = await commitParcial(s);
    if (barrer === "lanzar") assert.equal((await prepararWorktree(s.proy("20261111-000000-3"), "", "1")).codigo, 0);
    else assert.equal(await commitearHuerfanoBase(fijarProyecto(s.pa, "demo", s.ruta), a.rutaTrabajo), true);
    assert.deepEqual(rescates(s), [], barrer);
    assert.equal(s.git(s.ruta, "show", `${a.rama}:olvidado.txt`).stdout, "me olvidé de éste\n", barrer);
  }
});

testPosix("el --seguir que recomienda el 86 encuentra lo que la corrida dejó sin commitear", async () => {
  const s = armar();
  const a = await commitParcial(s);
  const b = await prepararWorktree(s.proy("20261111-000000-3"), UNO, "1");
  assert.deepEqual([b.codigo, b.rama], [0, a.rama]);
  assert.equal(readFileSync(path.join(b.rutaTrabajo, "olvidado.txt"), "utf8"), "me olvidé de éste\n");
  assert.deepEqual(rescates(s), []);
});

testPosix("huérfano superado: otra corrida siguió la rama desde otro puesto y commiteó después; los restos van a un parche anotado en su dueña", async () => {
  for (const barrer of ["lanzar", "integrar"]) {
    const s = armar();
    const a = await superada(s, (wt) => {
      writeFileSync(path.join(wt, "viejo.txt"), "medio hecho\n");
      hace(path.join(wt, "viejo.txt"));
      mkdirSync(path.join(wt, "target")); // ignorada por git: no puede hacer que el parche salga sin los archivos nuevos
      writeFileSync(path.join(wt, "target", "bin"), "x");
    });
    const wt = a.rutaTrabajo;
    if (barrer === "lanzar") assert.equal((await prepararWorktree(s.proy("20261111-000000-3"), "", "1")).codigo, 0);
    else assert.equal(await commitearHuerfanoBase(fijarProyecto(s.pa, "demo", s.ruta), wt), true);
    assert.equal(s.git(s.ruta, "log", "-1", "--format=%s", a.rama).stdout.trim(), "la corrida nueva");
    assert.equal(s.git(s.ruta, "show", `${a.rama}:bueno.txt`).stdout, "rehecho\n", "no deshizo lo de la otra");
    const parches = rescates(s);
    assert.equal(parches.length, 1);
    assert.match(path.basename(parches[0]!), /^\d{8}-\d{6}-pa-demo-20261110-043331-1\.patch$/);
    assert.match(readFileSync(parches[0]!, "utf8"), /\+medio hecho/);
    assert.match(s.err(), /más viejos que la punta de 'pa\/demo\/20261110-043331-1'.*quedaron como parche en .*rescates/);
    assert.equal(s.git(wt, "status", "--porcelain").stdout, "");
    assert.match(hilo(s, UNO), new RegExp(`^rescate=${parches[0]}$`, "m"));
    assert.doesNotMatch(hilo(s, DOS), /^rescate=/m);
  }
});

testPosix("el parche guarda los bytes tal cual: latin1, binario, vacío y nombres con ñ, aunque git tenga colores o prefijos propios", async () => {
  const s = armar();
  const bytes: Record<string, Buffer> = {
    "latin1.txt": Buffer.from("a\xf1o y coraz\xf3n\r\nsin fin de l\xednea", "latin1"),
    "imagen.bin": Buffer.from(Array.from({ length: 700 }, (_, i) => (i * 37) % 256)),
    "vacio.txt": Buffer.alloc(0),
    "ca\u00f1a.txt": Buffer.from("ñandú\n"),
  };
  for (const [k, v] of [["color.ui", "always"], ["diff.noprefix", "true"]]) s.git(s.ruta, "config", k!, v!);
  const a = await superada(s, (wt) => {
    for (const [n, b] of Object.entries(bytes)) (writeFileSync(path.join(wt, n), b), hace(path.join(wt, n)));
  });
  await prepararWorktree(s.proy("20261111-000000-3"), "", "1");
  const [parche] = rescates(s);
  assert.ok(parche, s.err());
  const limpio = path.join(s.raiz, "limpio");
  s.git(s.ruta, "worktree", "add", "-q", "--detach", limpio, a.rama);
  const r = s.git(limpio, "apply", parche);
  assert.equal(r.status, 0, r.stderr);
  for (const [n, b] of Object.entries(bytes)) assert.deepEqual(readFileSync(path.join(limpio, n)), b, n);
});

testPosix("huérfano sin dueño conocido: un puesto parado en una rama que no es de pa no commitea sus restos ahí; quedan como parche", async () => {
  const s = armar();
  const a = await prepararWorktree(s.proy("20261110-043331-1"), "", "1");
  const wt = a.rutaTrabajo;
  anotar(s, UNO, a.rama, wt, S0 - 600);
  s.git(wt, "checkout", "-q", "-B", "otra/cosa");
  writeFileSync(path.join(wt, "resto.txt"), "de quién sabe\n");
  const antes = s.git(s.ruta, "rev-parse", "otra/cosa").stdout.trim();
  const b = await prepararWorktree(s.proy("20261110-064406-2"), "", "1");
  assert.equal(b.codigo, 0);
  assert.equal(s.git(s.ruta, "rev-parse", "otra/cosa").stdout.trim(), antes);
  const parches = rescates(s);
  assert.equal(parches.length, 1);
  assert.match(path.basename(parches[0]!), /-otra-cosa\.patch$/);
  assert.match(readFileSync(parches[0]!, "utf8"), /\+de quién sabe/);
  assert.match(hilo(s, UNO), /^rescate=.*-otra-cosa\.patch$/m, "la última que trabajó en ese puesto se entera");
  assert.match(s.err(), /estaba en 'otra\/cosa' \(no es una rama de pa\).*quedaron como parche en/);
  assert.equal(existsSync(path.join(b.rutaTrabajo, "resto.txt")), false);
});

testPosix("huérfano que no se puede commitear (un hook lo rechaza): sale 87, conserva la rama y sus cambios y no nace otra rama de trabajo (B080)", async () => {
  const s = armar();
  const a = await prepararWorktree(s.proy("20261110-043331-1"), "", "1");
  const wt = a.rutaTrabajo;
  writeFileSync(path.join(wt, "resto.txt"), "sin guardar\n");
  const hook = path.join(s.ruta, ".git", "hooks", "pre-commit");
  mkdirSync(path.dirname(hook), { recursive: true });
  writeFileSync(hook, "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const b = await prepararWorktree(s.proy("20261110-064406-2"), "", "1");
  assert.equal(b.codigo, 87);
  assert.match(s.err(), /no pude commitear el trabajo huérfano/);
  assert.doesNotMatch(s.err(), /quedó commiteado/);
  assert.equal(s.git(s.ruta, "branch", "--list", "pa/demo/20261110-064406-2").stdout.trim(), "", "no nació la rama de la corrida nueva");
  assert.equal(s.git(wt, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim(), a.rama);
  assert.equal(readFileSync(path.join(wt, "resto.txt"), "utf8"), "sin guardar\n");
  assert.equal(s.git(wt, "diff", "--cached", "--name-only").stdout.trim(), "", "nada staged que entre en otro commit");
  // lo mismo en el rescate que usa --integrar
  assert.equal(await commitearHuerfanoBase(fijarProyecto(s.pa, "demo", s.ruta), wt), false);
  assert.equal(s.git(wt, "diff", "--cached", "--name-only").stdout.trim(), "");
});

testPosix("huérfano en HEAD suelto: rama pa/<slug>/huerfano-<ts> con su .corrida; adoptar las que no la tienen", async () => {
  const s = armar();
  const wt = path.join(s.state, "worktrees", "demo");
  mkdirSync(path.dirname(wt), { recursive: true });
  s.git(s.ruta, "worktree", "add", "-q", "--detach", wt, "HEAD");
  writeFileSync(path.join(wt, "suelto.txt"), "x\n");
  const t = await prepararWorktree(s.proy("20261028-100000-7"), "", "1");
  assert.equal(t.codigo, 0);
  const c = readFileSync(path.join(s.state, "demo", "huerfano-20261028-100000-7.corrida"), "utf8");
  assert.match(c, new RegExp(`^ruta_trabajo=${s.ruta}\nrama=pa/demo/huerfano-20261028-100000-7\nbase=[0-9a-f]{40}\nproyecto=demo\norigen=\nleer=0\npuesto=\njefe=\njefe_id=\n$`));
  s.git(s.ruta, "branch", "pa/demo/huerfano-20200101-000000-1");
  await adoptarHuerfanas(s.proy("x"));
  assert.match(readFileSync(path.join(s.state, "demo", "huerfano-20200101-000000-1.corrida"), "utf8"), /^ruta_trabajo=.*\nrama=pa\/demo\/huerfano-20200101-000000-1\n/);
});

testPosix("retomar: vuelve a la rama de la corrida en su puesto; rama borrada = tree principal; checkout imposible = 87", async () => {
  const s = armar();
  const x1 = s.proy("20261028-100000-1");
  const a = await prepararWorktree(x1, "", "2");
  writeFileSync(path.join(s.state, "demo", "20261028-100000-1.corrida"), `ruta_trabajo=${a.rutaTrabajo}\nrama=${a.rama}\nbase=${a.base}\npuesto=2\n`);
  // otra corrida usa el puesto 2 después
  await prepararWorktree(s.proy("20261028-100000-2"), "", "2");
  const x3 = s.proy("20261028-100000-3");
  assert.equal(await puestoParaRetomar(x3, "20261028-100000-1"), "2");
  const r = await prepararWorktree(x3, "20261028-100000-1", "2");
  assert.equal(r.codigo, 0);
  assert.equal(r.rama, a.rama);
  assert.equal(r.base, a.base);
  assert.equal(s.git(r.rutaTrabajo, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim(), a.rama);
  // sin puesto= en la .corrida: se deduce de ruta_trabajo
  writeFileSync(path.join(s.state, "demo", "viejo.corrida"), `ruta_trabajo=${path.join(s.state, "worktrees", "demo@3")}\nrama=x\n`);
  assert.equal(puestoDeCorrida(x3, path.join(s.state, "demo", "viejo.corrida")), "3");
  // sin rama a la que volver no se va al tree principal: cualquier puesto, con rama nueva
  for (const id of ["-", "no-existe", "viejo"]) assert.equal(await puestoParaRetomar(x3, id), "", id);
  // la rama está checkouteada en otro worktree: git se niega y pa NO cae al tree principal
  const r2 = await prepararWorktree(s.proy("20261028-100000-4"), "20261028-100000-1", "1");
  assert.equal(r2.codigo, 87);
  assert.equal(r2.rutaTrabajo, s.ruta);
  assert.match(s.err(), /pa: no pude volver a la rama pa\/demo\/20261028-100000-1 en .*demo: .*\npa: NO corro en el tree principal\./);
  // una corrida sin rama a la que volver saca la suya, y lo dice
  const nueva = await prepararWorktree(s.proy("20261028-100000-5"), "viejo", "3");
  assert.deepEqual([nueva.usaWorktree, nueva.rama], [true, "pa/demo/20261028-100000-5"]);
  assert.match(s.err(), /pa: la rama de la corrida viejo ya no está \(¿integrada o descartada\?\): sigo en un worktree nuevo desde la rama principal, pa\/demo\/20261028-100000-5\.\n/);
});

testPosix("build: dirs por nombre o CACHEDIR.TAG (no trackeados, no enlaces); borrar no atraviesa enlaces ni toca un CACHEDIR ajeno", async () => {
  const s = armar();
  const shared = path.join(s.ruta, "node_modules");
  mkdirSync(path.join(shared, "pkg"), { recursive: true });
  writeFileSync(path.join(shared, "pkg", "index.js"), "x");
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  const wt = t.rutaTrabajo;
  mkdirSync(path.join(wt, "target-wt", "debug"), { recursive: true });
  mkdirSync(path.join(wt, "sub", "__pycache__"), { recursive: true });
  mkdirSync(path.join(wt, "models", "hf"), { recursive: true });
  writeFileSync(path.join(wt, "models", "hf", "CACHEDIR.TAG"), "Signature: 8a477f597d28d172789f06886806bc55");
  mkdirSync(path.join(wt, "otro-target"), { recursive: true });
  writeFileSync(path.join(wt, "otro-target", "CACHEDIR.TAG"), "x");
  writeFileSync(path.join(wt, "otro-target", ".rustc_info.json"), "{}");
  mkdirSync(path.join(wt, "dist"));
  writeFileSync(path.join(wt, "dist", "versionado.js"), "x");
  s.git(wt, "add", "-f", "dist/versionado.js");
  const x = s.proy("t1");
  assert.deepEqual((await dirsDeBuild(x, wt)).sort(), ["models/hf", "otro-target", "sub/__pycache__", "target-wt"]);
  assert.deepEqual((await dirsDeBuild(x, wt, true)).sort(), ["otro-target", "sub/__pycache__", "target-wt"]);
  // un tree principal nunca entra
  assert.deepEqual(await dirsDeBuild(x, s.ruta), []);
  await limpiarBuild(x, wt);
  assert.equal(existsSync(path.join(wt, "target-wt")), false);
  assert.equal(existsSync(path.join(wt, "otro-target")), false);
  assert.equal(existsSync(path.join(wt, "models", "hf", "CACHEDIR.TAG")), true);
  assert.equal(existsSync(path.join(wt, "dist", "versionado.js")), true);
  assert.equal(existsSync(path.join(shared, "pkg", "index.js")), true, "el node_modules compartido sigue entero");
});

testPosix("build: `src/target` y `dist` sin ignorar son trabajo: se ven sucios, no se borran, no los da por propios la limpieza y el huérfano los commitea", async () => {
  const s = armar();
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  const wt = t.rutaTrabajo;
  const x = s.proy("t1");
  const base = fijarProyecto(s.pa, "demo", s.ruta);
  for (const r of ["src/target/a.ts", "dist/index.ts", "target/debug/bin", "__pycache__/a.pyc"]) (mkdirSync(path.dirname(path.join(wt, r)), { recursive: true }), writeFileSync(path.join(wt, r), "x\n"));
  const sucios = ["?? dist/", "?? src/"];
  assert.deepEqual((await suciosDe(x, wt)).sort(), sucios);
  assert.deepEqual((await suciosDeBase(base, wt)).sort(), sucios);
  assert.deepEqual((await suciosDeLanzar(wt, s.state, s.pa.env)).sort(), sucios);
  assert.deepEqual((await archivosAjenos(x, wt, s.ruta))!.sort(), ["dist/index.ts", "src/target/a.ts"]);
  await limpiarBuildLanzar(wt, s.state, s.pa.env);
  await limpiarBuildBase(base, wt);
  await limpiarBuild(x, wt);
  assert.deepEqual(["src/target/a.ts", "dist/index.ts", "target", "__pycache__"].map((r) => existsSync(path.join(wt, r))), [true, true, false, false]);
  await prepararWorktree(s.proy("t2"), "", "1");
  assert.equal(s.git(s.ruta, "show", "--name-only", "--format=", t.rama).stdout, "dist/index.ts\nsrc/target/a.ts\n");
});

/** Un repo con package.json + package-lock.json commiteados, el node_modules del tree principal y un `npm` falso (PA_NPM). */
function conLockfile(npmFalla = false) {
  const aux = realpathSync(carpetaTemporal("pa-npm-"));
  const log = path.join(aux, "npm.log");
  const npm = path.join(aux, "npm-falso.sh");
  writeFileSync(npm, `#!/bin/sh\necho "$PWD $*" >> "${log}"\n${npmFalla ? "exit 1" : "mkdir -p node_modules/pkg"}\n`, { mode: 0o755 });
  const s = armar({ PA_NPM: npm });
  for (const dir of ["", "web"]) {
    mkdirSync(path.join(s.ruta, dir), { recursive: true });
    writeFileSync(path.join(s.ruta, dir, "package.json"), "{}\n");
    writeFileSync(path.join(s.ruta, dir, "package-lock.json"), '{"v":1}\n');
    mkdirSync(path.join(s.ruta, dir, "node_modules", "pkg"), { recursive: true });
  }
  s.git(s.ruta, "add", "package.json", "package-lock.json", "web/package.json", "web/package-lock.json");
  s.git(s.ruta, "commit", "-q", "-m", "lock");
  return { ...s, log: () => (existsSync(log) ? readFileSync(log, "utf8") : "") };
}

testPosix("node_modules: con el mismo lockfile se comparte con symlink y no corre npm", async () => {
  const s = conLockfile();
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  assert.equal(readlinkSync(path.join(t.rutaTrabajo, "node_modules")), path.join(s.ruta, "node_modules"));
  assert.equal(readlinkSync(path.join(t.rutaTrabajo, "web", "node_modules")), path.join(s.ruta, "web", "node_modules"));
  assert.equal(s.log(), "");
});

testPosix("node_modules: si el lockfile del worktree difiere, se instala en ese subproyecto y el resto sigue compartido", async () => {
  const s = conLockfile();
  writeFileSync(path.join(s.ruta, "web", "package-lock.json"), '{"v":2}\n'); // sin commitear: el worktree sale del HEAD
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  const nm = path.join(t.rutaTrabajo, "web", "node_modules");
  assert.equal(lstatSync(nm).isSymbolicLink(), false);
  assert.equal(existsSync(path.join(nm, "pkg")), true);
  assert.equal(readFileSync(path.join(nm, ".pa-package-lock.json"), "utf8"), '{"v":1}\n');
  assert.equal(readlinkSync(path.join(t.rutaTrabajo, "node_modules")), path.join(s.ruta, "node_modules"));
  assert.equal(s.log(), `${path.join(t.rutaTrabajo, "web")} ci --prefer-offline --no-audit --no-fund\n`);
  assert.match(s.err(), /package-lock\.json de 'web' difiere/);
  // la próxima corrida del puesto: desenlazar no toca el propio y enlazar no lo rehace
  await desenlazarCaches(s.proy("t2"), t.rutaTrabajo);
  assert.equal(existsSync(path.join(nm, "pkg")), true);
  enlazarCaches(s.proy("t2"), s.ruta, t.rutaTrabajo);
  assert.equal(s.log().split("\n").filter(Boolean).length, 1);
  // pero si el lockfile del worktree cambia (otra rama), el propio queda viejo y se vuelve a compartir
  writeFileSync(path.join(t.rutaTrabajo, "web", "package-lock.json"), '{"v":2}\n');
  enlazarCaches(s.proy("t3"), s.ruta, t.rutaTrabajo);
  assert.equal(readlinkSync(nm), path.join(s.ruta, "web", "node_modules"));
});

testPosix("node_modules: si la instalación falla, avisa y cae al node_modules del tree principal", async () => {
  const s = conLockfile(true);
  writeFileSync(path.join(s.ruta, "package-lock.json"), '{"v":2}\n');
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  assert.equal(readlinkSync(path.join(t.rutaTrabajo, "node_modules")), path.join(s.ruta, "node_modules"));
  assert.match(s.err(), /OJO: 'npm ci' falló en '\.'/);
});

testPosix("desenlazar: saca los enlaces y, en Windows, el .env que quedó como hardlink si es igual al del tree principal", async () => {
  const s = armar();
  writeFileSync(path.join(s.ruta, ".env"), "CLAVE=1\n");
  mkdirSync(path.join(s.ruta, "node_modules"));
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  await desenlazarCaches(s.proy("t1"), t.rutaTrabajo);
  assert.equal(existsSync(path.join(t.rutaTrabajo, ".env")), false);
  assert.equal(existsSync(path.join(t.rutaTrabajo, "node_modules")), false);
  assert.equal(existsSync(path.join(s.ruta, ".env")), true);

  // Windows (simulado): el .env es un hardlink, no un symlink (sin node_modules: un junction no se puede simular en Linux)
  rmSync(path.join(s.ruta, "node_modules"), { recursive: true });
  const pw = { ...s.pa, plat: "win32" } as Pa;
  const xw = { ...s.proy("t2"), pa: pw };
  enlazarCaches(xw, s.ruta, t.rutaTrabajo);
  assert.equal(lstatSync(path.join(t.rutaTrabajo, ".env")).isSymbolicLink(), false);
  assert.equal(lstatSync(path.join(t.rutaTrabajo, ".env")).nlink, 2);
  // uno distinto (el worker lo cambió) no se toca
  writeFileSync(path.join(t.rutaTrabajo, "CLAUDE.local.md"), "del worker\n");
  await desenlazarCaches(xw, t.rutaTrabajo);
  assert.equal(existsSync(path.join(t.rutaTrabajo, ".env")), false);
  assert.equal(existsSync(path.join(t.rutaTrabajo, "CLAUDE.local.md")), true);
});

// Archivos de claves que quedaron como archivo común en el worktree (Windows: hardlink o copia). Los valores son inventados.
async function conCopiaDeClaves() {
  const s = armar();
  writeFileSync(path.join(s.ruta, ".env"), "CLAVE=inventada-1\n");
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  const pw = { ...s.pa, plat: "win32" } as Pa;
  const claude: Proyecto = { ...s.proy("t2"), pa: pw };
  const afuera: Proyecto = { ...claude, motor: "codex", modelo: "codex:inventado" };
  const copia = path.join(t.rutaTrabajo, ".env");
  rmSync(copia, { force: true });
  enlazarCaches(claude, s.ruta, t.rutaTrabajo);
  const marcas = path.join(s.state, "demo", "marcas");
  const apartadas = path.join(s.state, "demo", "claves-apartadas");
  const listar = (d: string) => (existsSync(d) ? readdirSync(d).map((n) => path.join(d, n)) : []);
  /** Como un editor: escribe otro archivo y lo renombra encima, así la copia del puesto queda vieja. */
  const cambiarOriginal = (texto: string) => {
    writeFileSync(path.join(s.ruta, ".env.nuevo"), texto);
    renameSync(path.join(s.ruta, ".env.nuevo"), path.join(s.ruta, ".env"));
  };
  const original = () => readFileSync(path.join(s.ruta, ".env"), "utf8");
  return { ...s, wt: t.rutaTrabajo, claude, afuera, copia, marcas: () => listar(marcas), apartadas: () => listar(apartadas), dirApartadas: apartadas, cambiarOriginal, original };
}

testPosix("claves: la marca queda fuera del worktree, 0600 y sin el contenido", async () => {
  const s = await conCopiaDeClaves();
  const [marca] = s.marcas();
  assert.equal(s.marcas().length, 1);
  assert.equal(statSync(marca).mode & 0o777, 0o600);
  assert.doesNotMatch(readFileSync(marca, "utf8"), /inventada/);
});

testPosix("claves: la copia igual al original se saca y el original queda intacto", async () => {
  const s = await conCopiaDeClaves();
  rmSync(s.marcas()[0]);
  assert.equal(await desenlazarCaches(s.afuera, s.wt), true);
  assert.equal(existsSync(s.copia), false);
  assert.deepEqual(s.apartadas(), []);
  assert.equal(s.original(), "CLAVE=inventada-1\n");
});

testPosix("claves: la copia vieja, igual a la marca, se saca aunque el original haya cambiado", async () => {
  const s = await conCopiaDeClaves();
  s.cambiarOriginal("CLAVE=inventada-2\n");
  assert.equal(await desenlazarCaches(s.afuera, s.wt), true);
  assert.equal(existsSync(s.copia), false);
  assert.deepEqual(s.apartadas(), []);
  assert.equal(s.original(), "CLAVE=inventada-2\n");
});

testPosix("claves: distinta de los dos, a un modelo de afuera se le aparta (0600, sin mostrarla); con Claude queda", async () => {
  const s = await conCopiaDeClaves();
  s.cambiarOriginal("CLAVE=inventada-2\n");
  rmSync(s.copia);
  writeFileSync(s.copia, "CLAVE=del-worker\n");
  assert.equal(await desenlazarCaches(s.claude, s.wt), true);
  assert.equal(existsSync(s.copia), true);
  assert.equal(await desenlazarCaches(s.afuera, s.wt), true);
  assert.equal(existsSync(s.copia), false);
  const [apartada] = s.apartadas();
  assert.equal(readFileSync(apartada, "utf8"), "CLAVE=del-worker\n");
  assert.equal(statSync(apartada).mode & 0o777, 0o600);
  assert.match(s.err(), /lo aparté a .*codex:inventado/);
  assert.doesNotMatch(s.err(), /del-worker|inventada-/);
  assert.equal(s.original(), "CLAVE=inventada-2\n");
});

testPosix("claves: con la marca ausente o rota, la copia vieja se aparta", async () => {
  for (const romper of [(m: string) => rmSync(m), (m: string) => writeFileSync(m, "{roto")]) {
    const s = await conCopiaDeClaves();
    romper(s.marcas()[0]);
    s.cambiarOriginal("CLAVE=inventada-2\n");
    assert.equal(await desenlazarCaches(s.afuera, s.wt), true);
    assert.equal(existsSync(s.copia), false);
    assert.equal(readFileSync(s.apartadas()[0], "utf8"), "CLAVE=inventada-1\n");
    assert.equal(s.original(), "CLAVE=inventada-2\n");
  }
});

testPosix("claves: si no se puede apartar, el modelo de afuera no arranca y el archivo queda", async () => {
  const s = await conCopiaDeClaves();
  rmSync(s.marcas()[0]);
  s.cambiarOriginal("CLAVE=inventada-2\n");
  writeFileSync(s.dirApartadas, "estorbo");
  assert.equal(await desenlazarCaches(s.afuera, s.wt), false);
  // con la plataforma real: un prepararWorktree "win32" en Linux deja el candado de git suelto en el directorio actual
  const t = await prepararWorktree({ ...s.afuera, pa: s.pa, ts: "t3" }, "", "1");
  assert.equal(t.codigo, 87);
  assert.equal(readFileSync(s.copia, "utf8"), "CLAVE=inventada-1\n");
  assert.match(s.err(), /no pude apartar \.env .*no arranco codex:inventado/);
});

testPosix("claves: una carpeta que enlaza al tree principal no se sigue", async () => {
  const s = await conCopiaDeClaves();
  mkdirSync(path.join(s.ruta, ".claude"));
  const original = path.join(s.ruta, ".claude", "settings.local.json");
  writeFileSync(original, "{}\n");
  rmSync(path.join(s.wt, ".claude"), { recursive: true, force: true });
  symlinkSync(path.join(s.ruta, ".claude"), path.join(s.wt, ".claude"));
  assert.equal(await desenlazarCaches(s.claude, s.wt), true);
  assert.equal(await desenlazarCaches(s.afuera, s.wt), false);
  assert.equal(readFileSync(original, "utf8"), "{}\n");
  assert.deepEqual(s.apartadas(), []);
});

testPosix("claves: un `.env` sumado al índice sin commitear no queda a la vista ni en el índice", async () => {
  const s = await conCopiaDeClaves();
  rmSync(s.copia);
  writeFileSync(s.copia, "CLAVE=del-worker\n");
  s.git(s.wt, "add", "-f", ".env");
  const t = await prepararWorktree({ ...s.afuera, pa: s.pa, ts: "t3" }, "", "1");
  assert.equal(t.codigo, 0, s.err());
  assert.equal(existsSync(s.copia), false);
  assert.equal(s.git(s.wt, "ls-files", ".env").stdout, "");
  assert.equal(readFileSync(s.apartadas()[0], "utf8"), "CLAVE=del-worker\n");
  assert.equal(s.original(), "CLAVE=inventada-1\n");
});

testPosix("claves: al retomar un puesto a medias tampoco queda el `.env` sumado al índice", async () => {
  const s = await conCopiaDeClaves();
  const escribir = (texto: string) => {
    writeFileSync(path.join(s.wt, "a.txt"), texto);
    s.git(s.wt, "add", "a.txt");
    s.git(s.wt, "commit", "-q", "-m", texto);
  };
  s.git(s.wt, "checkout", "-q", "-b", "otra");
  escribir("de la otra\n");
  s.git(s.wt, "checkout", "-q", "pa/demo/t1");
  escribir("de la corrida\n");
  s.git(s.wt, "merge", "-q", "otra");
  writeFileSync(path.join(s.state, "demo", "t1.corrida"), `rama=pa/demo/t1\nbase=${s.git(s.ruta, "rev-parse", "HEAD").stdout.trim()}\n`);
  s.git(s.wt, "add", "-f", ".env");
  const t = await prepararWorktree({ ...s.afuera, pa: s.pa, ts: "t3" }, "t1", "1");
  assert.equal(t.codigo, 0, s.err());
  assert.ok(t.aMedias, s.err());
  assert.equal(existsSync(s.copia), false);
  assert.equal(s.git(s.wt, "ls-files", ".env").stdout, "");
  assert.equal(s.original(), "CLAVE=inventada-1\n");
});

/** El proyecto versiona `.claude` como enlace a una carpeta de configuración de afuera (acá, también de mentira). */
function claudeEnlazado(s: ReturnType<typeof armar>) {
  const config = path.join(s.raiz, "config");
  mkdirSync(config);
  const original = path.join(config, "settings.local.json");
  writeFileSync(original, "{}\n");
  symlinkSync(config, path.join(s.ruta, ".claude"));
  s.git(s.ruta, "add", ".claude");
  s.git(s.ruta, "commit", "-q", "-m", "claude");
  return { config, original };
}

testPosix("claves: lo que trae el checkout también se mira antes de dar el puesto por listo", async () => {
  const s = armar();
  await prepararWorktree(s.proy("t1"), "", "1");
  const { original } = claudeEnlazado(s);
  const t = await prepararWorktree(s.proy("t2", "codex", "codex:inventado"), "", "1");
  assert.equal(t.codigo, 87, s.err());
  assert.match(s.err(), /no arranco codex:inventado\. Para seguir, lanzalo con un modelo de Claude, o sacá del proyecto el enlace `\.claude` o el `settings\.local\.json` de la carpeta a la que apunta\.\n/);
  assert.equal(readFileSync(original, "utf8"), "{}\n");
});

testPosix("claves: al integrar, un `.claude` enlazado hacia afuera no hace borrar el original", async () => {
  const s = armar();
  const { original } = claudeEnlazado(s);
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  desenlazarAlIntegrar(t.rutaTrabajo, s.ruta);
  assert.equal(readFileSync(original, "utf8"), "{}\n");
});

testPosix("claves: un enlace que está detrás de una carpeta enlazada hacia afuera no se toca", async () => {
  const s = armar();
  const { original } = claudeEnlazado(s);
  const destino = path.join(s.raiz, "de-verdad.json");
  renameSync(original, destino);
  symlinkSync(destino, original);
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  assert.equal(await desenlazarCaches(s.proy("t2"), t.rutaTrabajo), true);
  desenlazarAlIntegrar(t.rutaTrabajo, s.ruta);
  assert.equal(lstatSync(original).isSymbolicLink(), true);
});

testPosix("claves: un puesto al que se llega por un enlace no da un bloqueo falso", async () => {
  const s = await conCopiaDeClaves();
  for (const raiz of [s.ruta, s.wt]) {
    mkdirSync(path.join(raiz, ".claude"), { recursive: true });
    writeFileSync(path.join(raiz, ".claude", "settings.local.json"), "{}\n");
  }
  const atajo = path.join(s.raiz, "atajo");
  symlinkSync(s.wt, atajo);
  assert.equal(await desenlazarCaches(s.afuera, atajo), true, s.err());
  assert.equal(existsSync(path.join(s.wt, ".claude", "settings.local.json")), false);
  assert.equal(readFileSync(path.join(s.ruta, ".claude", "settings.local.json"), "utf8"), "{}\n");
});

testPosix("claves: lo apartado se sigue reconociendo como secreto", async () => {
  const s = await conCopiaDeClaves();
  rmSync(s.copia);
  writeFileSync(s.copia, "CLAVE=del-worker\n");
  assert.equal(await desenlazarCaches(s.afuera, s.wt), true);
  assert.equal(esArchivoSecreto(s.apartadas()[0]), true);
});

for (const [que, args] of [["merge", ["merge", "otra"]], ["cherry-pick", ["cherry-pick", "otra"]], ["rebase", ["rebase", "otra"]]] as const) {
  testPosix(`claves: con un ${que} a medias, lo que viene de la otra rama es del repo y no se toca`, async () => {
    const s = await conCopiaDeClaves();
    const rel = ".claude/settings.local.json";
    const escribir = (texto: string, conClaude: boolean) => {
      writeFileSync(path.join(s.wt, "a.txt"), texto);
      if (conClaude) {
        mkdirSync(path.join(s.wt, ".claude"), { recursive: true });
        writeFileSync(path.join(s.wt, rel), "{}\n");
      }
      s.git(s.wt, "add", "a.txt", ...(conClaude ? [rel] : []));
      s.git(s.wt, "commit", "-q", "-m", texto);
    };
    // en el rebase el archivo lo trae el commit que se está aplicando (el propio); en los otros, la rama de al lado
    s.git(s.wt, "checkout", "-q", "-b", "otra");
    escribir("de la otra\n", que !== "rebase");
    s.git(s.wt, "checkout", "-q", "pa/demo/t1");
    escribir("de la corrida\n", que === "rebase");
    s.git(s.wt, ...args);
    writeFileSync(path.join(s.state, "demo", "t1.corrida"), `rama=pa/demo/t1\nbase=${s.git(s.ruta, "rev-parse", "HEAD").stdout.trim()}\n`);
    mkdirSync(path.join(s.ruta, ".claude"), { recursive: true });
    writeFileSync(path.join(s.ruta, rel), "{}\n");
    const t = await prepararWorktree({ ...s.afuera, pa: s.pa, ts: "t3" }, "t1", "1");
    assert.equal(t.codigo, 0, s.err());
    assert.ok(t.aMedias, s.err());
    assert.equal(readFileSync(path.join(s.wt, rel), "utf8"), "{}\n");
    assert.notEqual(s.git(s.wt, "ls-files", rel).stdout, "");
    assert.equal(readFileSync(path.join(s.ruta, rel), "utf8"), "{}\n");
  });
}

testPosix("claves: lo que quedó sólo en el índice también sale de ahí", async () => {
  const s = await conCopiaDeClaves();
  rmSync(s.copia); // es un hardlink: escribirle encima cambiaría el original
  for (const rel of [".env", ".claude/settings.local.json"]) {
    mkdirSync(path.dirname(path.join(s.wt, rel)), { recursive: true });
    writeFileSync(path.join(s.wt, rel), "CLAVE=del-worker\n");
    s.git(s.wt, "add", "-f", rel);
    rmSync(path.join(s.wt, rel));
  }
  assert.equal(await desenlazarCaches(s.claude, s.wt), true);
  assert.notEqual(s.git(s.wt, "ls-files", ".env").stdout, "");
  assert.equal(await desenlazarCaches(s.afuera, s.wt, s.ruta, { soloSecretos: true }), true, s.err());
  assert.equal(s.git(s.wt, "ls-files", ".env", ".claude/settings.local.json").stdout, "");
  assert.equal(s.original(), "CLAVE=inventada-1\n");
});

testPosix("claves: si el `reset` falla, el segundo intento tampoco arranca con la clave en el índice", async () => {
  const s = await conCopiaDeClaves();
  s.git(s.wt, "add", "-f", ".env");
  const candado = path.join(s.git(s.wt, "rev-parse", "--absolute-git-dir").stdout.trim(), "index.lock");
  writeFileSync(candado, "");
  assert.equal(await desenlazarCaches(s.afuera, s.wt), false);
  assert.equal(existsSync(s.copia), false);
  assert.equal(await desenlazarCaches(s.afuera, s.wt), false, "el archivo ya no está en disco, pero sí en el índice");
  rmSync(candado);
  assert.equal(await desenlazarCaches(s.afuera, s.wt), true);
  assert.equal(s.git(s.wt, "ls-files", ".env").stdout, "");
  assert.equal(s.original(), "CLAVE=inventada-1\n");
});

testPosix("claves: por la otra punta sólo es del repo lo que además está en el índice", async () => {
  // la principal dejó de versionar `.env`; una rama vieja que todavía lo tiene se rebasa y choca en otro archivo
  const s = await conCopiaDeClaves();
  const poner = (texto: string, ...a: string[]) => {
    writeFileSync(path.join(s.wt, "a.txt"), texto);
    s.git(s.wt, "add", "a.txt", ...a);
    s.git(s.wt, "commit", "-q", "-m", texto);
  };
  rmSync(s.copia);
  writeFileSync(s.copia, "CLAVE=versionada\n");
  s.git(s.wt, "add", "-f", ".env");
  poner("con env\n");
  s.git(s.wt, "branch", "principal");
  poner("de la corrida\n");
  s.git(s.wt, "checkout", "-q", "principal");
  s.git(s.wt, "rm", "-q", "--cached", ".env");
  poner("sin env\n");
  rmSync(s.copia);
  s.git(s.wt, "checkout", "-q", "pa/demo/t1");
  s.git(s.wt, "rebase", "principal");
  assert.equal(existsSync(s.copia), false, "git lo sacó del puesto");
  assert.notEqual(s.git(s.wt, "ls-tree", "--name-only", "REBASE_HEAD", ".env").stdout, "");
  enlazarCaches(s.claude, s.ruta, s.wt);
  assert.equal(existsSync(s.copia), true);
  assert.equal(await desenlazarCaches(s.afuera, s.wt, s.ruta, { soloSecretos: true }), true, s.err());
  assert.equal(existsSync(s.copia), false);
  assert.equal(s.original(), "CLAVE=inventada-1\n");
});

testPosix("claves: con un merge a medias, una copia del original encima de lo que trae la otra rama se cambia por lo del repo", async () => {
  const s = await conCopiaDeClaves();
  rmSync(s.copia);
  const poner = (texto: string) => {
    writeFileSync(path.join(s.wt, "a.txt"), texto);
    s.git(s.wt, "add", "a.txt");
    s.git(s.wt, "commit", "-q", "-m", texto);
  };
  s.git(s.wt, "checkout", "-q", "-b", "otra");
  writeFileSync(s.copia, "CLAVE=versionada\n");
  s.git(s.wt, "add", "-f", ".env");
  poner("de la otra\n");
  s.git(s.wt, "checkout", "-q", "pa/demo/t1");
  poner("de la corrida\n");
  s.git(s.wt, "merge", "otra");
  rmSync(s.copia);
  enlazarCaches(s.claude, s.ruta, s.wt);
  assert.equal(readFileSync(s.copia, "utf8"), "CLAVE=inventada-1\n");
  assert.equal(await desenlazarCaches(s.afuera, s.wt, s.ruta, { soloSecretos: true }), true, s.err());
  assert.equal(readFileSync(s.copia, "utf8"), "CLAVE=versionada\n");
  assert.notEqual(s.git(s.wt, "ls-files", ".env").stdout, "", "el merge no lo pierde");
  assert.equal(s.original(), "CLAVE=inventada-1\n");
});

testPosix("claves: el `settings.local.json` de una subcarpeta tampoco queda a la vista de un modelo de afuera", async () => {
  const s = armar();
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  const wt = t.rutaTrabajo;
  const rel = "app/.claude/settings.local.json";
  const poner = () => {
    mkdirSync(path.join(wt, "app", ".claude"), { recursive: true });
    writeFileSync(path.join(wt, rel), '{"env":{"CLAVE":"inventada"}}\n');
  };
  poner();
  assert.equal(await desenlazarCaches(s.proy("t2"), wt), true);
  assert.equal(existsSync(path.join(wt, rel)), true, "a un Claude se le deja");
  const otro = await prepararWorktree(s.proy("t3", "codex", "codex:inventado"), "", "1");
  assert.equal(otro.codigo, 0, s.err());
  assert.equal(existsSync(path.join(wt, rel)), false);
  assert.deepEqual(otro.clavesAjenas, [], "el encargo no nombra lo que ya no está");
  assert.equal(readdirSync(path.join(s.state, "demo", "claves-apartadas")).length, 1);
  // ignorado y sumado al índice: tampoco
  writeFileSync(path.join(s.ruta, ".git", "info", "exclude"), "settings.local.json\n");
  poner();
  s.git(wt, "add", "-f", rel);
  assert.equal(await desenlazarCaches(s.proy("t4", "codex", "codex:inventado"), wt), true, s.err());
  assert.equal(existsSync(path.join(wt, rel)), false);
  assert.equal(s.git(wt, "ls-files", rel).stdout, "");
});

/** ¿Hay algo en esa ruta? Un enlace roto cuenta (`existsSync` lo da por ausente). */
const hay = (p: string) => {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
};

/** Un puesto ya armado, con un archivo (inventado) escrito en `rel`. */
async function conPuesto() {
  const s = armar();
  const t = await prepararWorktree(s.proy("t1"), "", "1");
  const wt = t.rutaTrabajo;
  const poner = (rel: string, texto = "CLAVE=inventada\n") => {
    mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
    writeFileSync(path.join(wt, rel), texto);
  };
  const versionar = (rel: string, texto = "CLAVE=de-muestra\n") => {
    poner(rel, texto);
    s.git(wt, "add", "-f", rel);
    s.git(wt, "commit", "-q", "-m", rel);
  };
  const afuera = () => s.proy("t2", "codex", "codex:inventado");
  const apartadas = () => (existsSync(path.join(s.state, "demo", "claves-apartadas")) ? readdirSync(path.join(s.state, "demo", "claves-apartadas")) : []);
  const bajas = () => s.git(wt, "status", "--porcelain").stdout.split("\n").filter((l) => /^.?D/.test(l));
  return { ...s, wt, poner, versionar, afuera, apartadas, bajas };
}

testPosix("claves: un archivo versionado al que se llega por un enlace interno no se toca", async () => {
  // `app/.claude -> ../.claude` (y el de la raíz, versionado)
  const s = await conPuesto();
  s.poner(".claude/settings.local.json", "{}\n");
  mkdirSync(path.join(s.wt, "app"));
  symlinkSync("../.claude", path.join(s.wt, "app", ".claude"));
  s.git(s.wt, "add", "-f", ".claude/settings.local.json", "app/.claude");
  s.git(s.wt, "commit", "-q", "-m", "enlace");
  assert.equal(await desenlazarCaches(s.afuera(), s.wt), true, s.err());
  assert.deepEqual(s.bajas(), []);
  assert.deepEqual(s.apartadas(), []);
  // el de la raíz es el enlace, a una carpeta con otro nombre
  const r = await conPuesto();
  r.versionar("conf/claude/settings.local.json", "{}\n");
  symlinkSync("conf/claude", path.join(r.wt, ".claude"));
  assert.equal(await desenlazarCaches(r.afuera(), r.wt), true, r.err());
  assert.deepEqual(r.bajas(), []);
  assert.deepEqual(r.apartadas(), []);
  // sin versionar, detrás del enlace, se aparta y sale del índice
  const q = await conPuesto();
  q.poner("conf/claude/settings.local.json", "{}\n");
  q.git(q.wt, "add", "-f", "conf/claude/settings.local.json");
  mkdirSync(path.join(q.wt, "app"));
  symlinkSync("../conf/claude", path.join(q.wt, "app", ".claude"));
  assert.equal(await desenlazarCaches(q.afuera(), q.wt), true, q.err());
  assert.equal(existsSync(path.join(q.wt, "conf", "claude", "settings.local.json")), false);
  assert.equal(q.git(q.wt, "ls-files", "conf/claude").stdout, "");
  assert.equal(q.apartadas().length, 1);
});

testPosix("claves: con un merge a medias, si git vuelve a poner la clave del índice, sale del disco y del índice", async () => {
  for (const rel of [".env", "conf/.env"]) {
    const s = await conPuesto();
    writeFileSync(path.join(s.wt, ".gitignore"), "node_modules/\n");
    s.git(s.wt, "commit", "-qam", "sin ignorar");
    mkdirSync(path.join(s.ruta, "conf"), { recursive: true });
    writeFileSync(path.join(s.ruta, rel), "CLAVE=inventada\n");
    s.git(s.wt, "checkout", "-q", "-b", "otra");
    s.versionar(rel);
    s.poner("a.txt", "de la otra\n");
    s.git(s.wt, "add", "a.txt");
    s.git(s.wt, "commit", "-q", "-m", "a");
    s.git(s.wt, "checkout", "-q", "pa/demo/t1");
    s.poner("a.txt", "de la corrida\n");
    s.git(s.wt, "add", "a.txt");
    s.git(s.wt, "commit", "-q", "-m", "a");
    s.git(s.wt, "merge", "-q", "otra"); // choca en a.txt
    s.poner(rel); // la copia del original, sumada con `git add -A`
    s.git(s.wt, "add", "-A");
    assert.equal(await desenlazarCaches(s.afuera(), s.wt), true, s.err());
    assert.equal(existsSync(path.join(s.wt, rel)), false, rel);
    assert.equal(s.git(s.wt, "ls-files", rel).stdout, "", rel);
    assert.equal(readFileSync(path.join(s.ruta, rel), "utf8"), "CLAVE=inventada\n");
  }
});

testPosix("claves: con un merge a medias, el `.env` que trae la otra punta queda aunque sea igual al del proyecto", async () => {
  const s = await conPuesto();
  writeFileSync(path.join(s.ruta, ".env"), "CLAVE=de-muestra\n");
  s.git(s.wt, "checkout", "-q", "-b", "otra");
  s.versionar(".env");
  s.git(s.wt, "checkout", "-q", "pa/demo/t1");
  s.git(s.wt, "merge", "-q", "--no-commit", "--no-ff", "otra");
  assert.equal(await desenlazarCaches(s.afuera(), s.wt), true, s.err());
  assert.equal(readFileSync(path.join(s.wt, ".env"), "utf8"), "CLAVE=de-muestra\n");
  assert.equal(s.git(s.wt, "ls-files", ".env").stdout, ".env\n");
});

testPosix("claves: un `.env` o `.env.*` suelto no queda a la vista de un modelo de afuera", async () => {
  const s = await conPuesto();
  const sueltos = ["conf/.env", "conf/[id]/.env", ".env.local", ".env.production", "app/web/.env.local"];
  const quedan = [".env.example", "conf/.env.sample", "conf/.env.template", "conf/.env.local.dist", "node_modules/x/.env", "anidado/.env", "venv/.env/pyvenv.cfg"];
  for (const f of [...sueltos, ...quedan]) s.poner(f);
  s.git(path.join(s.wt, "anidado"), "init", "-q");
  writeFileSync(path.join(s.ruta, ".git", "info", "exclude"), ".env.production\n"); // ignorado o no, da igual
  s.git(s.wt, "add", "-f", "app/web/.env.local"); // sumado sin commitear
  assert.equal(await desenlazarCaches(s.proy("claude"), s.wt), true);
  for (const f of sueltos) assert.equal(existsSync(path.join(s.wt, f)), true, "a un Claude se le deja " + f);
  assert.equal(await desenlazarCaches(s.afuera(), s.wt), true, s.err());
  for (const f of sueltos) assert.equal(existsSync(path.join(s.wt, f)), false, f);
  for (const f of quedan) assert.equal(existsSync(path.join(s.wt, f)), true, f);
  assert.equal(s.apartadas().length, sueltos.length);
  assert.equal(s.git(s.wt, "ls-files", "app").stdout, "");
  assert.doesNotMatch(s.err(), /inventada/);
});

testPosix("claves: un `.env` versionado se respeta, también en subcarpetas y como enlace", async () => {
  const s = await conPuesto();
  for (const f of ["conf/.env", ".env.production", "conf/.env.test"]) s.versionar(f);
  symlinkSync(".env", path.join(s.wt, "conf", ".env.ci"));
  s.git(s.wt, "add", "-f", "conf/.env.ci");
  s.git(s.wt, "commit", "-q", "-m", "enlace");
  assert.equal(await desenlazarCaches(s.afuera(), s.wt), true, s.err());
  for (const f of ["conf/.env", ".env.production", "conf/.env.test", "conf/.env.ci"]) assert.equal(existsSync(path.join(s.wt, f)), true, f);
  assert.equal(s.git(s.wt, "status", "--porcelain").stdout, "");
});

testPosix("claves: un enlace `.env` versionado que no muestra nada se deja", async () => {
  const s = await conPuesto();
  writeFileSync(path.join(s.ruta, ".env"), "CLAVE=inventada\n");
  enlazarCaches(s.proy("t1"), s.ruta, s.wt);
  mkdirSync(path.join(s.wt, "apps"));
  symlinkSync("../.env", path.join(s.wt, "apps", ".env"));
  s.git(s.wt, "add", "-f", "apps/.env");
  s.git(s.wt, "commit", "-q", "-m", "enlace");
  // el de la raíz es el enlace de `pa`: sale, y el de la subcarpeta queda colgando
  assert.equal(await desenlazarCaches(s.afuera(), s.wt), true, s.err());
  assert.equal(hay(path.join(s.wt, ".env")), false);
  assert.equal(readlinkSync(path.join(s.wt, "apps", ".env")), "../.env");
  assert.deepEqual(s.bajas(), []);
});

testPosix("claves: con un enlace `.env` versionado a un archivo de afuera no se arranca, y no se borra", async () => {
  for (const rel of ["conf/.env", ".env"]) {
    const s = await conPuesto();
    const deAfuera = path.join(s.raiz, "claves-de-afuera");
    writeFileSync(deAfuera, "CLAVE=inventada\n");
    mkdirSync(path.dirname(path.join(s.wt, rel)), { recursive: true });
    symlinkSync(deAfuera, path.join(s.wt, rel));
    s.git(s.wt, "add", "-f", rel);
    s.git(s.wt, "commit", "-q", "-m", "enlace");
    assert.equal(await desenlazarCaches(s.proy("claude"), s.wt), true, s.err());
    assert.equal(await desenlazarCaches(s.afuera(), s.wt), false, rel);
    assert.equal(readlinkSync(path.join(s.wt, rel)), deAfuera);
    assert.deepEqual(s.bajas(), []);
    assert.match(s.err(), /no arranco codex:inventado/);
    assert.doesNotMatch(s.err(), /inventada/);
  }
});

testPosix("claves: la clave sumada con otros fines de línea también sale del disco y del índice, y se aparta", async () => {
  const s = await conPuesto();
  writeFileSync(path.join(s.ruta, ".env"), "CLAVE=inventada\r\n");
  s.git(s.wt, "checkout", "-q", "-b", "otra");
  s.versionar(".env");
  s.git(s.wt, "checkout", "-q", "pa/demo/t1");
  s.git(s.wt, "merge", "-q", "--no-commit", "--no-ff", "otra");
  s.poner(".env", "CLAVE=inventada\n"); // lo que guardó el `git add -A` del worker
  s.git(s.wt, "add", "-f", ".env");
  s.poner(".env", "CLAVE=inventada\r\n"); // la copia del original
  assert.equal(await desenlazarCaches(s.afuera(), s.wt), true, s.err());
  assert.equal(existsSync(path.join(s.wt, ".env")), false);
  assert.equal(s.git(s.wt, "ls-files", ".env").stdout, "");
  assert.equal(s.apartadas().length, 1);
  assert.equal(readFileSync(path.join(s.state, "demo", "claves-apartadas", s.apartadas()[0]), "utf8"), "CLAVE=inventada\n");
  assert.equal(readFileSync(path.join(s.ruta, ".env"), "utf8"), "CLAVE=inventada\r\n");
  assert.doesNotMatch(s.err(), /inventada/);
});

testPosix("claves: un enlace `.env` versionado en la rama vieja del puesto no frena una corrida cuya rama no lo tiene", async () => {
  for (const rel of ["conf/.env", ".env"]) {
    const s = await conPuesto();
    const deAfuera = path.join(s.raiz, "claves-de-afuera");
    writeFileSync(deAfuera, "CLAVE=inventada\n");
    const base = s.git(s.wt, "rev-parse", "HEAD").stdout.trim();
    mkdirSync(path.dirname(path.join(s.wt, rel)), { recursive: true });
    symlinkSync(deAfuera, path.join(s.wt, rel));
    s.git(s.wt, "add", "-f", rel);
    s.git(s.wt, "commit", "-q", "-m", "enlace");
    s.poner("trabajo.txt", "sin commitear\n");
    writeFileSync(path.join(s.state, "demo", "t1.corrida"), `ruta_trabajo=${s.wt}\nrama=pa/demo/t1\nbase=${base}\npuesto=1\n`);

    const nueva = await prepararWorktree(s.afuera(), "", "1");
    assert.equal(nueva.codigo, 0, s.err());
    assert.equal(hay(path.join(s.wt, rel)), false);
    assert.equal(s.git(s.wt, "show", "pa/demo/t1:trabajo.txt").stdout, "sin commitear\n");
    assert.equal(s.git(s.wt, "show", `pa/demo/t1:${rel}`).stdout, deAfuera);

    // la que arranca sobre esa rama sí lo tiene: la última mirada la frena
    const retoma = await prepararWorktree(s.proy("t3", "codex", "codex:inventado"), "t1", "1");
    assert.equal(retoma.codigo, 87, rel);
    assert.equal(readlinkSync(path.join(s.wt, rel)), deAfuera);
    assert.match(s.err(), /no arranco codex:inventado/);
    assert.doesNotMatch(s.err(), /inventada/);
  }
});

/** `armar` con la carpeta de estado detrás de un enlace, como `/home` en Fedora Atomic. */
function armarConEstadoEnlazado() {
  const s = armar();
  renameSync(s.state, `${s.state}-real`);
  symlinkSync(`${s.state}-real`, s.state);
  return s;
}

testPosix("claves: con el estado detrás de un enlace, un `.env` versionado que apunta adentro no se toma por externo", async () => {
  const s = armarConEstadoEnlazado();
  const { rutaTrabajo: wt } = await prepararWorktree(s.proy("t1"), "", "1");
  for (const d of ["conf", "apps"]) mkdirSync(path.join(wt, d));
  writeFileSync(path.join(wt, "conf", ".env"), "CLAVE=de-muestra\n");
  symlinkSync("../conf/.env", path.join(wt, "apps", ".env"));
  s.git(wt, "add", "-f", "conf/.env", "apps/.env");
  s.git(wt, "commit", "-q", "-m", "enlace");
  assert.equal(await desenlazarCaches(s.proy("t2", "codex", "codex:inventado"), wt), true, s.err());
  assert.equal(readlinkSync(path.join(wt, "apps", ".env")), "../conf/.env");
});

testPosix("con el estado detrás de un enlace, un enlace interno sin commitear es trabajo: se cuenta, no se poda y entra en el huérfano", async () => {
  const s = armarConEstadoEnlazado();
  const { rutaTrabajo: wt, rama } = await prepararWorktree(s.proy("t1"), "", "1");
  symlinkSync(".gitignore", path.join(wt, "interno"));
  assert.deepEqual(await suciosDeWorktrees(s.proy("t1"), wt), ["?? interno"]);
  assert.equal(await borrarRamaVacia(s.proy("t1"), rama), false);
  assert.equal((await prepararWorktree(s.proy("t2"), "", "1")).codigo, 0, s.err());
  assert.equal(s.git(wt, "show", `${rama}:interno`).stdout, ".gitignore");
});

/** El `.corrida` y el `.hilo` de una corrida de `rama` en `wt`, escritos como los escribe `pa`. `inicio`: cuándo arrancó de verdad. */
function anotarComoPa(s: ReturnType<typeof armar>, id: string, rama: string, wt: string, inicio: number) {
  const c = {
    proyecto: "demo", slug: "demo", ts: id, ruta: s.ruta, rutaTrabajo: wt, rama, base: "HEAD", origen: "", puesto: "1", leer: false, usaWorktree: true,
    modelo: "codex:inventado", esfuerzo: "", cuenta: "chatgpt", tarea: "x", tareaJefe: "x", lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001",
    resume: false, maxTurns: "100", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: false, motor: "codex",
  } as unknown as Corrida;
  const lz = { ...armarLanzamiento(s.pa, c), inicio };
  escribirCorrida(lz);
  escribirHilo(lz);
}

testPosix("claves: al retomar se sabe qué archivos se apartaron de su carpeta", async () => {
  const s = await conPuesto();
  const corrida = (id: string, rama: string, inicio: number) => anotarComoPa(s, id, rama, s.wt, inicio);
  s.versionar("trabajo.txt", "hecho\n");
  corrida("t1", "pa/demo/t1", 1);
  s.poner(".env.test");
  s.poner("conf/.env.local");
  const t = await prepararWorktree(s.afuera(), "t1", "1");
  assert.equal(t.codigo, 0, s.err());
  assert.deepEqual([...(t.clavesApartadas ?? [])].sort(), [".env.test", "conf/.env.local"]);

  // sin nada que apartar, el dato no va
  corrida("t2", "pa/demo/t1", 2);
  assert.equal((await prepararWorktree(s.proy("t3", "codex", "codex:inventado"), "t2", "1")).clavesApartadas, undefined);

  // en el puesto trabajó después otra rama: lo que haya no es suyo
  corrida("otro", "pa/demo/otro", 3);
  s.poner(".env.test");
  const ajeno = await prepararWorktree(s.proy("t4", "codex", "codex:inventado"), "t2", "1");
  assert.equal(ajeno.codigo, 0, s.err());
  assert.equal(ajeno.clavesApartadas, undefined);

  // una corrida nueva no retoma nada
  s.poner(".env.test");
  assert.equal((await prepararWorktree(s.proy("t5", "codex", "codex:inventado"), "", "1")).clavesApartadas, undefined);
});

testPosix("claves: la última en el puesto es la que arrancó después, no la que se lanzó después", async () => {
  const s = await conPuesto();
  s.versionar("trabajo.txt", "hecho\n");
  s.git(s.wt, "branch", "pa/demo/otra");
  // la primera se lanzó antes (su id) pero esperó lugar y corrió después que la segunda
  anotarComoPa(s, "20261101-100000-1", "pa/demo/t1", s.wt, 2_000_000_000);
  anotarComoPa(s, "20261101-110000-2", "pa/demo/otra", s.wt, 1_900_000_000);

  s.poner(".env.test");
  const primera = await prepararWorktree(s.afuera(), "20261101-100000-1", "1");
  assert.equal(primera.codigo, 0, s.err());
  assert.deepEqual(primera.clavesApartadas, [".env.test"]);

  s.git(s.wt, "checkout", "-q", "pa/demo/t1");
  s.poner(".env.test");
  const segunda = await prepararWorktree(s.proy("t3", "codex", "codex:inventado"), "20261101-110000-2", "1");
  assert.equal(segunda.codigo, 0, s.err());
  assert.equal(segunda.clavesApartadas, undefined);
});
