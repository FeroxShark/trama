// Lo que queda sin commitear en un puesto de pa (cli/pa/rescate.ts y dirs-build.ts): o se guarda de verdad antes de limpiar, o no se toca
// nada. Archivos de claves y carpetas enormes nunca entran solos en un commit, y el freno de `--integrar` no desaparece callado.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { leerCampo } from "../electron/cli/pa/corridas.ts";
import { prologo, type Env } from "../electron/cli/pa/entorno.ts";
import { cmdLimpiar } from "../electron/cli/pa/limpiar.ts";
import { commitearHuerfano as huerfanoIntegrar, fijarProyecto, limpiarBuild, suciosDe } from "../electron/cli/pa/ramas-base.ts";
import { cmdIntegrar, cmdNoIntegrar, cmdRamas, cmdRamasPodar } from "../electron/cli/pa/ramas.ts";
import { bajarAlDisco, commiteables, rescatarSiAjeno } from "../electron/cli/pa/rescate.ts";
import * as R from "../electron/cli/pa/rescate.ts";
import { motivosSensibles } from "../electron/cli/pa/sensible.ts";
import { esPuestoDePa, suciosDe as suciosLanzar } from "../electron/cli/pa/sucios.ts";
import { borrarRamaVacia, commitearCambiosDelWorker, commitearHuerfano as huerfanoLanzar, prepararWorktree, type Proyecto } from "../electron/cli/pa/worktrees.ts";
import { testPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raices: string[] = [];
after(() => raices.forEach((r) => rmSync(r, { recursive: true, force: true })));

const UNO = "20261110-043331-1";
const DOS = "20261110-064406-2";
const S0 = Math.floor(Date.now() / 1000);

/** Un repo con su estado de pa. `sub`: el proyecto es esa carpeta del repo. */
function armar(sub = "") {
  const raiz = realpathSync(carpetaTemporal("pa-rescate-t-"));
  raices.push(raiz);
  const repo = path.join(raiz, "demo");
  const ruta = path.join(repo, sub);
  mkdirSync(ruta, { recursive: true });
  const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-C", cwd, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "config", "user.email", "a@b");
  git(repo, "config", "user.name", "x");
  writeFileSync(path.join(repo, ".gitignore"), "node_modules/\n/target/\n");
  writeFileSync(path.join(ruta, "a.txt"), "a\n");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "init");
  let io = "";
  const env: Env = { HOME: raiz, PA_STATE: path.join(raiz, "estado"), PA_PROJ: path.join(raiz, "proj"), PROYECTOS_REGISTRY: path.join(raiz, "registry.json"), TRAMA_EMPUJE: path.join(raiz, "no-hay.json"), PATH: process.env.PATH };
  const pa = prologo([], env, { out: (s) => (io += s), err: (s) => (io += s) });
  const x = fijarProyecto(pa, "demo", ruta);
  mkdirSync(x.dir, { recursive: true });
  const proy = (ts: string): Proyecto => ({ pa, proyecto: "demo", ruta, slug: x.slug, dir: x.dir, ts });
  return { raiz, repo, ruta, pa, x, proy, git, io: () => io, limpiarIo: () => void (io = "") };
}
type S = ReturnType<typeof armar>;

const pon = (wt: string, rel: string, texto: string | Buffer = "x\n") => {
  mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
  writeFileSync(path.join(wt, rel), texto);
};
const VIEJO = new Date("2020-01-01T00:00:00Z");
const ponViejo = (wt: string, rel: string, texto?: string) => (pon(wt, rel, texto), utimesSync(path.join(wt, rel), VIEJO, VIEJO));
function anotar(s: S, id: string, rama: string, wt: string, inicio: number, origen = "", base = "") {
  writeFileSync(path.join(s.x.dir, `${id}.corrida`), `ruta_trabajo=${wt}\nrama=${rama}\nbase=${base}\nproyecto=demo\norigen=${origen}\nleer=0\npuesto=1\n`);
  writeFileSync(path.join(s.x.dir, `${id}.hilo`), `tarea=t\ninicio=${inicio}\nrama=${rama}\n`);
}
const rescate = (s: S, id = UNO) => leerCampo(path.join(s.x.dir, `${id}.hilo`), "rescate").split("\t").filter(Boolean);
const enRama = (s: S, rama: string) => s.git(s.repo, "ls-tree", "-r", "--name-only", rama).stdout.trim().split("\n");

/** Un puesto con la rama de UNO recién creada y su corrida anotada. */
async function puesto(s: S) {
  const a = await prepararWorktree(s.proy(UNO), "", "1");
  assert.equal(a.codigo, 0, s.io());
  anotar(s, UNO, a.rama, a.rutaTrabajo, S0 - 600, "", a.base);
  return { rama: a.rama, wt: a.rutaTrabajo };
}
/** UNO dejó restos y DOS siguió su rama desde otro puesto y commiteó después: lo de UNO va a un parche. */
async function superada(s: S, restos: (wt: string) => void) {
  const p = await puesto(s);
  restos(p.wt);
  const otro = `${p.wt}@2`;
  s.git(s.repo, "worktree", "add", "-q", "--detach", otro, p.rama);
  anotar(s, DOS, p.rama, otro, S0 - 300, UNO);
  pon(otro, "bueno.txt", "rehecho\n");
  s.git(otro, "add", "bueno.txt");
  s.git(otro, "commit", "-qm", "la corrida nueva");
  s.git(s.repo, "update-ref", `refs/heads/${p.rama}`, s.git(otro, "rev-parse", "HEAD").stdout.trim());
  s.git(p.wt, "reset", "-q"); // el índice del puesto, al día con la punta: lo que falta en la carpeta es un borrado
  ponViejo(p.wt, "bueno.txt", "lo de antes\n");
  return p;
}
const barridas = { lanzar: (s: S, wt: string) => huerfanoLanzar(s.proy("20261111-000000-3"), wt), integrar: (s: S, wt: string) => huerfanoIntegrar(s.x, wt) };
/** El puesto entero, para comparar que no se tocó: índice, cambios y archivos nuevos. */
const foto = (s: S, wt: string) => s.git(wt, "status", "--porcelain", "-uall").stdout + s.git(wt, "ls-files", "-s").stdout;

for (const [quien, barrer] of Object.entries(barridas)) {
  testPosix(`${quien}: si el parche no se puede anotar en su corrida, no se limpia nada y no arranca`, async () => {
    if (process.getuid?.() === 0) return; // root escribe igual
    const s = armar();
    const { wt, rama } = await superada(s, (w) => ponViejo(w, "viejo.txt", "medio hecho\n"));
    mkdirSync(path.join(s.x.dir, "rescates"));
    const antes = foto(s, wt);
    const hilo = path.join(s.x.dir, `${UNO}.hilo`);
    chmodSync(hilo, 0o444);
    chmodSync(s.x.dir, 0o555);
    try {
      assert.equal(await barrer(s, wt), false);
    } finally {
      chmodSync(s.x.dir, 0o755);
      chmodSync(hilo, 0o644);
    }
    assert.equal(foto(s, wt), antes);
    assert.equal(readFileSync(path.join(wt, "viejo.txt"), "utf8"), "medio hecho\n");
    assert.deepEqual(readdirSync(path.join(s.x.dir, "rescates")), [], "no deja un parche que nadie recuerda");
    assert.equal(s.git(s.repo, "log", "-1", "--format=%s", rama).stdout.trim(), "la corrida nueva");
    assert.match(s.io(), /no los pude guardar aparte/);
  });

  testPosix(`${quien}: si el parche falla, no se commitea en la rama ajena ni se toca lo que el worker tenía en el índice`, async () => {
    const s = armar();
    const { wt, rama } = await superada(s, (w) => (ponViejo(w, "viejo.txt", "medio hecho\n"), ponViejo(w, "sumado.txt", "en el índice\n")));
    s.git(wt, "add", "sumado.txt");
    writeFileSync(path.join(s.x.dir, "rescates"), "un archivo donde iba la carpeta");
    const antes = foto(s, wt);
    assert.equal(await barrer(s, wt), false);
    assert.equal(foto(s, wt), antes);
    assert.equal(s.git(s.repo, "log", "-1", "--format=%s", rama).stdout.trim(), "la corrida nueva");
  });

  testPosix(`${quien}: un .env y una clave sin ignorar no van en el commit automático; se quedan y se nombran`, async () => {
    const s = armar();
    const { wt, rama } = await puesto(s);
    pon(wt, "trabajo.ts", "export const a = 1;\n");
    pon(wt, "secrets.ts", "export const nombres = ['a'];\n");
    pon(wt, ".env", "CLAVE=1\n");
    pon(wt, "conf/servidor.pem", "x\n");
    s.git(wt, "add", ".env"); // el worker la llegó a sumar
    assert.equal(await barrer(s, wt), true, s.io());
    assert.deepEqual(enRama(s, rama), [".gitignore", "a.txt", "secrets.ts", "trabajo.ts"]);
    assert.equal(readFileSync(path.join(wt, ".env"), "utf8"), "CLAVE=1\n");
    assert.match(s.io(), /\.env, conf\/servidor\.pem parecen de claves/);
  });

  testPosix(`${quien}: dist con código nuevo es trabajo, sin el node_modules de adentro; sin código no se commitea ni se borra`, async () => {
    const s = armar();
    const { wt, rama } = await puesto(s);
    s.git(s.repo, "config", "core.excludesFile", "/dev/null");
    writeFileSync(path.join(wt, ".gitignore"), "/target/\n"); // este proyecto no ignora node_modules
    pon(wt, "dist/hecho-a-mano.ts", "export const a = 1;\n");
    pon(wt, "dist/node_modules/x/index.js");
    pon(wt, "dist/py/__pycache__/m.py", "x\n");
    pon(wt, "otro/dist/app.min.js");
    pon(wt, "otro/dist/logo.png");
    await limpiarBuild(s.x, wt);
    assert.equal(existsSync(path.join(wt, "dist/hecho-a-mano.ts")), true);
    assert.equal(existsSync(path.join(wt, "otro/dist/logo.png")), true, "no se sabe qué es: no se borra");
    pon(wt, "dist/node_modules/x/index.js");
    pon(wt, "dist/py/__pycache__/m.py", "x\n");
    assert.equal(await barrer(s, wt), true, s.io());
    assert.deepEqual(enRama(s, rama), [".gitignore", "a.txt", "dist/hecho-a-mano.ts"]);
    assert.deepEqual(await suciosDe(s.x, wt), [], "lo demás no frena --integrar con un 86");
  });

  testPosix(`${quien}: una carpeta dist, target o build enorme ni se borra ni se commitea: se guarda aparte y su rama no se integra (86) hasta --sacar`, async () => {
    const s = armar();
    const { wt, rama } = await puesto(s);
    for (let i = 0; i < 201; i++) pon(wt, `dist/m${i}.js`);
    pon(wt, "build/grande.js", Buffer.alloc(3 * 1024 * 1024, "a"));
    pon(wt, "sub/build/icono.png");
    await limpiarBuild(s.x, wt);
    assert.equal(readdirSync(path.join(wt, "dist")).length, 201, "no se borra");
    assert.equal(await barrer(s, wt), true, s.io());
    assert.deepEqual(enRama(s, rama), [".gitignore", "a.txt", "sub/build/icono.png"]);
    assert.equal(existsSync(path.join(wt, "dist")), false);
    const guardadas = readdirSync(path.join(s.x.dir, "rescates")).filter((n) => !/\.(suelto|puesto)$/.test(n));
    assert.equal(guardadas.length, 2);
    assert.equal(readdirSync(path.join(s.x.dir, "rescates", guardadas.find((n) => n.endsWith("dist"))!)).length, 201);
    assert.deepEqual(rescate(s).map((p) => path.basename(p)).sort(), guardadas.sort());
    assert.match(s.io(), new RegExp(`es de la corrida ${UNO}`));
    s.git(wt, "checkout", "-q", "--detach");
    assert.equal(await cmdIntegrar(s.x, UNO), 86, s.io());
    assert.equal(await cmdNoIntegrar(s.x, UNO, { sacar: true }), 0);
    assert.equal(await cmdIntegrar(s.x, UNO), 0, s.io());
    for (const g of guardadas) assert.equal(existsSync(path.join(s.x.dir, "rescates", g)), true, "lo guardado no se borra solo");
  });
}

testPosix("si la carpeta enorme no se puede guardar aparte, el puesto no se usa (87) y queda igual", async () => {
  const s = armar();
  const { wt } = await puesto(s);
  for (let i = 0; i < 201; i++) pon(wt, `dist/m${i}.js`);
  writeFileSync(path.join(s.x.dir, "rescates"), "un archivo");
  assert.equal((await prepararWorktree(s.proy(DOS), "", "1")).codigo, 87);
  assert.equal(readdirSync(path.join(wt, "dist")).length, 201);
});

testPosix("parche: baja al disco con la anotación antes de limpiar; si eso falla no se limpia", async () => {
  const s = armar();
  const { wt, rama } = await superada(s, (w) => ponViejo(w, "viejo.txt", "medio hecho\n"));
  const git = async (a: string[], extra?: Record<string, string>) => {
    const r = spawnSync("git", ["-C", wt, ...a], { encoding: "utf8", env: { ...process.env, ...extra } });
    return { codigo: r.status ?? 1, salida: r.stdout };
  };
  const o = { git, wt, rama, slug: s.x.slug, dir: s.x.dir, excluidos: [], plat: s.pa.plat, err: () => {} };
  const antes = foto(s, wt);
  assert.equal(await rescatarSiAjeno({ ...o, alDisco: () => { throw new Error("EIO"); } }), false);
  assert.equal(foto(s, wt), antes);
  assert.deepEqual(rescate(s), [], "no queda anotado un parche que se tiró");
  let visto: string[] = [];
  const parche = await rescatarSiAjeno({ ...o, alDisco: (fs, plat) => {
    visto = [...fs];
    assert.equal(foto(s, wt), antes, "todavía no limpió");
    bajarAlDisco(fs, plat);
  } });
  assert.ok(parche);
  assert.deepEqual(visto, [parche, path.join(s.x.dir, `${UNO}.hilo`)]);
  assert.equal(s.git(wt, "status", "--porcelain").stdout, "");
});

testPosix("parche: el .env queda afuera y sigue en el puesto, aunque estuviera en el índice", async () => {
  const s = armar();
  const { wt } = await superada(s, (w) => (ponViejo(w, "viejo.txt"), ponViejo(w, ".env", "CLAVE=1\n")));
  s.git(wt, "add", ".env");
  assert.equal(await barridas.lanzar(s, wt), true, s.io());
  const [p] = rescate(s);
  assert.doesNotMatch(readFileSync(p!, "utf8"), /CLAVE/);
  assert.equal(readFileSync(path.join(wt, ".env"), "utf8"), "CLAVE=1\n");
});

testPosix("un segundo rescate de la misma corrida se suma al primero, y --integrar frena por los dos", async () => {
  const s = armar();
  const { wt } = await superada(s, (w) => ponViejo(w, "viejo.txt"));
  await barridas.lanzar(s, wt);
  ponViejo(wt, "viejo2.txt");
  await barridas.lanzar(s, wt);
  assert.equal(rescate(s).length, 2);
  rmSync(rescate(s)[1]!);
  s.limpiarIo();
  s.git(wt, "checkout", "-q", "--detach");
  assert.equal(await cmdIntegrar(s.x, UNO), 86);
  assert.ok(s.io().includes(rescate(s)[0]!));
});

testPosix("restos sin corrida dueña: el parche no queda olvidado, lo muestra --ramas hasta que alguien lo borra", async () => {
  const s = armar();
  const { wt } = await puesto(s);
  rmSync(path.join(s.x.dir, `${UNO}.corrida`));
  s.git(wt, "checkout", "-qB", "otra/cosa");
  pon(wt, "resto.txt");
  assert.equal(await barridas.lanzar(s, wt), true);
  const p = readdirSync(path.join(s.x.dir, "rescates")).find((n) => n.endsWith(".patch"))!;
  s.limpiarIo();
  await cmdRamas(s.x);
  assert.ok(s.io().includes(p), s.io());
  rmSync(path.join(s.x.dir, "rescates", p));
  s.limpiarIo();
  await cmdRamas(s.x);
  assert.ok(!s.io().includes(p));
});

/** UNO terminó con su rama y un parche anotado que a la rama le falta; el puesto ya está en otra cosa. */
async function conParche(s: S, archivo = "olvidado.txt") {
  const { wt, rama } = await puesto(s);
  const raizWt = s.git(wt, "rev-parse", "--show-toplevel").stdout.trim();
  pon(raizWt, "hecho.txt");
  s.git(raizWt, "add", "-A");
  s.git(raizWt, "commit", "-qm", "trabajo");
  pon(raizWt, archivo);
  s.git(raizWt, "add", "-N", ".");
  const p = path.join(s.x.dir, "rescates", "p.patch");
  mkdirSync(path.dirname(p), { recursive: true });
  s.git(raizWt, "diff", `--output=${p}`, "HEAD");
  s.git(raizWt, "reset", "-q", "--hard");
  rmSync(path.join(raizWt, archivo), { force: true });
  s.git(raizWt, "checkout", "-q", "--detach");
  writeFileSync(path.join(s.x.dir, `${UNO}.hilo`), `rama=${rama}\nrescate=${p}\n`);
  return { wt, rama, p };
}

testPosix("proyecto en una subcarpeta del repo: un parche de afuera de ella no se da por integrado", async () => {
  const s = armar("paquete");
  const { p } = await conParche(s, "de-la-raiz.txt");
  assert.match(readFileSync(p, "utf8"), /b\/de-la-raiz\.txt/);
  assert.equal(await cmdIntegrar(s.x, UNO), 86, s.io());
});

testPosix("si el parche anotado ya no existe, --integrar lo dice y frena; --sacar lo suelta", async () => {
  const s = armar();
  const { p } = await conParche(s);
  rmSync(p);
  assert.equal(await cmdIntegrar(s.x, UNO), 86);
  assert.match(s.io(), /ese archivo ya no está/);
  assert.equal(await cmdNoIntegrar(s.x, UNO, { sacar: true }), 0);
  assert.equal(await cmdIntegrar(s.x, UNO), 0, s.io());
});

testPosix("--sacar con freno a mano y parche: saca el de mano, dice que queda el otro, y otra vez saca ése", async () => {
  const s = armar();
  const { p } = await conParche(s);
  assert.equal(await cmdNoIntegrar(s.x, UNO, { motivo: "esperar" }), 0);
  s.limpiarIo();
  assert.equal(await cmdNoIntegrar(s.x, UNO, { sacar: true }), 0);
  assert.ok(s.io().includes(p));
  assert.doesNotMatch(s.io(), /ya se puede integrar/);
  assert.equal(await cmdIntegrar(s.x, UNO), 86);
  s.limpiarIo();
  assert.equal(await cmdNoIntegrar(s.x, UNO, { sacar: true }), 0);
  assert.match(s.io(), /ya se puede integrar/);
  assert.equal(await cmdIntegrar(s.x, UNO), 0, s.io());
});

testPosix("--limpiar y --ramas-podar no borran la rama ni la corrida de un rescate pendiente", async () => {
  const s = armar();
  const { rama } = await conParche(s);
  s.git(s.repo, "merge", "-q", "--ff-only", rama);
  assert.equal(await cmdLimpiar(s.pa, ["--si", "--dias", "1"]), 0, s.io());
  await cmdRamasPodar(s.x);
  assert.equal(existsSync(path.join(s.x.dir, `${UNO}.corrida`)), true);
  assert.equal(s.git(s.repo, "rev-parse", "-q", "--verify", rama).status, 0);
  assert.match(s.io(), /quedó trabajo suyo en un parche/);
});

testPosix("un .env sin ignorar no frena --integrar; un archivo olvidado al lado, sí", async () => {
  const s = armar();
  const { wt, rama } = await puesto(s);
  pon(wt, "hecho.txt");
  s.git(wt, "add", "-A");
  s.git(wt, "commit", "-qm", "trabajo");
  pon(wt, ".env", "CLAVE=1\n");
  pon(wt, "olvidado.txt");
  s.limpiarIo();
  assert.equal(await cmdIntegrar(s.x, UNO), 86);
  assert.doesNotMatch(s.io(), /\.env/, "no pide que lo commiteen");
  rmSync(path.join(wt, "olvidado.txt"));
  assert.equal(await cmdIntegrar(s.x, UNO), 0, s.io());
  assert.match(s.io(), /\.env parece de claves/);
  assert.equal(enRama(s, "main").includes(".env"), false);
  assert.equal(existsSync(path.join(wt, ".env")), true);
  void rama;
});

testPosix("el commit de un worker que no puede escribir en git tampoco se lleva las claves", async () => {
  const s = armar();
  const { wt, rama } = await puesto(s);
  pon(wt, "hecho.txt");
  pon(wt, ".env", "CLAVE=1\n");
  await commitearCambiosDelWorker(s.proy(UNO), wt, rama);
  assert.deepEqual(enRama(s, rama), [".gitignore", "a.txt", "hecho.txt"]);
  assert.match(s.io(), /\.env parece de claves/);
});

testPosix("el `.claude/settings.local.json` nuevo no entra en el commit que hace `pa`; el que ya es del repo, sí", async () => {
  const s = armar();
  const { wt, rama } = await puesto(s);
  const rel = ".claude/settings.local.json";
  pon(wt, "hecho.txt");
  pon(wt, rel, "{}\n");
  await commitearCambiosDelWorker(s.proy(UNO), wt, rama);
  assert.deepEqual(enRama(s, rama), [".gitignore", "a.txt", "hecho.txt"]);
  assert.match(s.io(), /settings\.local\.json parece de claves/);
  s.git(wt, "add", rel);
  s.git(wt, "commit", "-qm", "versionado");
  pon(wt, rel, '{"a":1}\n');
  await commitearCambiosDelWorker(s.proy(UNO), wt, rama);
  assert.equal(s.git(wt, "status", "--porcelain").stdout, "");
});

testPosix("el aviso de archivos sueltos no pide commitear lo de las herramientas ni las claves", async () => {
  const s = armar();
  const { wt } = await puesto(s);
  writeFileSync(path.join(wt, ".gitignore"), "/target/\n");
  s.git(wt, "commit", "-qam", "no ignora node_modules");
  for (const f of ["a/b/c/d/e/__pycache__/m.pyc", "a/b/c/d/e/node_modules/x/i.js", "conf/.env", "nuevo/x.ts"]) pon(wt, f);
  const git = async (a: string[]) => ({ codigo: 0, salida: s.git(wt, ...a).stdout });
  const rutas = (await suciosLanzar(wt, s.pa.state, s.pa.env)).map((l) => l.slice(3));
  assert.deepEqual(rutas, ["a/", "conf/", "nuevo/"]);
  assert.deepEqual(await commiteables(git, wt, rutas), ["nuevo/"]);
});

test("puestos de Windows: los de %LOCALAPPDATA% cuentan como de pa", () => {
  const env = { LOCALAPPDATA: "C:\\Users\\Ana\\AppData\\Local" };
  const es = (wt: string) => esPuestoDePa(wt, "C:\\Users\\Ana\\estado", env, "win32", "C:\\Users\\Ana");
  assert.equal(es("c:/users/ana/appdata/local/trama/wt/demo/1"), true);
  assert.equal(es("C:\\Users\\Ana\\proyectos\\demo"), false);
  assert.equal(esPuestoDePa("/e/worktrees/demo", "/e", {}, "linux", "/h"), true);
  assert.equal(esPuestoDePa("/otro/demo", "/e", {}, "linux", "/h"), false);
});

test("código en dist/ cuenta para la auditoría como cualquier código", () => {
  assert.equal(motivosSensibles([{ ruta: "dist/instalar.js", agregadas: ['spawn("sudo", ["rm"]);'] }])[0]?.tema, "sudo");
});

// ---- segunda revisión (2026-12-25)

const muchos = (wt: string, dir = "dist", n = 201) => {
  for (let i = 0; i < n; i++) pon(wt, `${dir}/m${i}.ts`, `export const a${i} = 1;\n`);
};
const guardadas = (s: S) => readdirSync(path.join(s.x.dir, "rescates")).filter((n) => !/\.(suelto|puesto)$/.test(n));
const apartar = (s: S, p: { wt: string; rama: string }, extra: object = {}) =>
  R.apartarGrandes({ ...p, slug: s.x.slug, dir: s.x.dir, plat: s.pa.plat, rels: ["dist"], err: (m: string) => s.pa.io.err(m), ...extra });
const EXDEV = () => { throw Object.assign(new Error("EXDEV"), { code: "EXDEV" }); };

testPosix("una carpeta enorme que sigue en el puesto se ve como sin commitear y frena --integrar", async () => {
  const s = armar();
  const { wt } = await puesto(s);
  pon(wt, "hecho.txt");
  s.git(wt, "add", "-A");
  s.git(wt, "commit", "-qm", "trabajo");
  muchos(wt);
  pon(wt, "web/dist/logo.png"); // una salida sin código no frena
  assert.deepEqual((await suciosLanzar(wt, s.pa.state, s.pa.env)).map((l) => l.slice(3)), ["dist/"]);
  assert.equal(await cmdIntegrar(s.x, UNO), 86, s.io());
  assert.match(s.io(), /SIN COMMITEAR en su worktree .*dist\//);
});

testPosix("una rama sin commits con una carpeta enorme adentro no se poda como vacía", async () => {
  const s = armar();
  const { wt, rama } = await puesto(s);
  muchos(wt);
  assert.equal(await borrarRamaVacia(s.proy(DOS), rama), false);
  assert.equal(s.git(s.repo, "rev-parse", "-q", "--verify", rama).status, 0);
});

testPosix("una carpeta enorme igual a la última guardada de ese puesto no se guarda otra vez; una distinta, sí", async () => {
  const s = armar();
  const p = await puesto(s);
  muchos(p.wt);
  assert.equal(await apartar(s, p), true, s.io());
  muchos(p.wt); // rearmada igual, con otra fecha
  assert.equal(await apartar(s, p), true, s.io());
  assert.equal(guardadas(s).length, 1);
  assert.equal(existsSync(path.join(p.wt, "dist")), false);
  assert.equal(rescate(s).length, 1);
  muchos(p.wt);
  pon(p.wt, "dist/m7.ts", "export const a7 = 2;\n"); // mismo nombre y tamaño, otro contenido
  assert.equal(await apartar(s, p), true, s.io());
  assert.equal(guardadas(s).length, 2);
});

testPosix("--limpiar dice cuánto ocupa lo guardado aparte y desde cuándo, y no lo borra", async () => {
  const s = armar();
  const p = await puesto(s);
  muchos(p.wt);
  await apartar(s, p);
  s.limpiarIo();
  assert.equal(await cmdLimpiar(s.pa, ["--si", "--dias", "1"]), 0);
  assert.match(s.io(), /demo: 1 cosa\(s\) sin commitear guardada\(s\) aparte, [\d.]+K, desde el \d{4}-\d\d-\d\d/);
  s.limpiarIo();
  await cmdLimpiar(s.pa, ["--ver", "--json"]);
  const [r] = (JSON.parse(s.io()) as { rescates: { proyecto: string; cuantos: number; bytes: number }[] }).rescates;
  assert.deepEqual([r!.proyecto, r!.cuantos, r!.bytes > 201 * 20], ["demo", 1, true]);
  assert.equal(guardadas(s).length, 1);
});

testPosix("si después de guardar el parche no se puede limpiar, el puesto no se entrega; y otro intento no guarda otra copia", async () => {
  if (process.getuid?.() === 0) return;
  const s = armar();
  const { wt } = await superada(s, (w) => ponViejo(w, "trabado/viejo.txt"));
  chmodSync(path.join(wt, "trabado"), 0o555);
  try {
    assert.equal(await barridas.lanzar(s, wt), false);
    assert.match(s.io(), /no pude dejar limpio el puesto \(falló git clean/);
    assert.equal(rescate(s).length, 1);
    assert.equal((await prepararWorktree(s.proy("20261111-000000-3"), "", "1")).codigo, 87);
    // el segundo guarda sólo lo que quedó; a partir de ahí es siempre el mismo
    const n = guardadas(s).length;
    assert.equal((await prepararWorktree(s.proy("20261111-000000-4"), "", "1")).codigo, 87);
    assert.equal(guardadas(s).length, n);
  } finally {
    chmodSync(path.join(wt, "trabado"), 0o755);
  }
});

testPosix("si falla el reset, tampoco se entrega el puesto", async () => {
  const s = armar();
  const { wt, rama } = await superada(s, (w) => ponViejo(w, "viejo.txt"));
  const git = async (a: string[], extra?: Record<string, string>) => {
    if (a.includes("--hard")) return { codigo: 128, salida: "" };
    const r = spawnSync("git", ["-C", wt, ...a], { encoding: "utf8", env: { ...process.env, ...extra } });
    return { codigo: r.status ?? 1, salida: r.stdout };
  };
  assert.equal(await rescatarSiAjeno({ git, wt, rama, slug: s.x.slug, dir: s.x.dir, excluidos: [], plat: s.pa.plat, err: () => {} }), false);
  assert.equal(existsSync(path.join(wt, "viejo.txt")), true);
  assert.equal(existsSync(rescate(s)[0]!), true, "el parche queda");
});

testPosix("en otro disco la carpeta enorme se copia, se comprueba y recién ahí se saca", async () => {
  const s = armar();
  const p = await puesto(s);
  muchos(p.wt);
  symlinkSync("m0.ts", path.join(p.wt, "dist/enlace"));
  chmodSync(path.join(p.wt, "dist/m1.ts"), 0o444);
  assert.equal(await apartar(s, p, { mudar: EXDEV }), true, s.io());
  assert.equal(existsSync(path.join(p.wt, "dist")), false);
  const [g] = guardadas(s);
  assert.equal(guardadas(s).length, 1, "sin restos de la copia");
  assert.equal(readFileSync(path.join(s.x.dir, "rescates", g!, "m200.ts"), "utf8"), "export const a200 = 1;\n");
  assert.equal(readlinkSync(path.join(s.x.dir, "rescates", g!, "enlace")), "m0.ts");
  assert.deepEqual(rescate(s), [path.join(s.x.dir, "rescates", g!)]);
});

testPosix("en otro disco, si no entra no se toca nada y se dice con palabras claras", async () => {
  const s = armar();
  const p = await puesto(s);
  muchos(p.wt);
  assert.equal(await apartar(s, p, { mudar: EXDEV, libreEn: () => 10 }), false);
  assert.match(s.io(), /no entra en el disco: ocupa 1 MB y quedan 1 MB\. Hacé lugar/);
  assert.equal(readdirSync(path.join(p.wt, "dist")).length, 201);
  assert.deepEqual(readdirSync(path.join(s.x.dir, "rescates")), []);
  assert.deepEqual(rescate(s), []);
});

testPosix("un .env nuevo no impide podar la rama vacía, no arma ramas huérfanas y la próxima corrida lo sabe", async () => {
  const s = armar();
  const { wt, rama } = await puesto(s);
  pon(wt, "conf/.env", "CLAVE=1\n");
  assert.equal(await borrarRamaVacia(s.proy(UNO), rama), true, s.io());
  assert.notEqual(s.git(s.repo, "rev-parse", "-q", "--verify", rama).status, 0);
  const t = await prepararWorktree(s.proy(DOS), "", "1");
  assert.equal(t.codigo, 0, s.io());
  assert.equal(readFileSync(path.join(wt, "conf/.env"), "utf8"), "CLAVE=1\n");
  assert.equal(s.git(s.repo, "branch", "--list", "pa/demo/huerfano-*").stdout, "");
  assert.deepEqual(t.clavesAjenas, ["conf/.env"]);
  assert.match(R.avisoClavesAjenas(t.clavesAjenas!), /un archivo sin versionar que no es tuyo \(conf\/\.env\): no lo agregues/);
});

testPosix("la huella de la integración sola ve lo sucio de un puesto en HEAD suelto", async () => {
  const s = armar();
  const { wt, rama } = await puesto(s);
  s.git(wt, "checkout", "-q", "--detach");
  pon(wt, "hecho.txt");
  s.git(wt, "add", "-A");
  s.git(wt, "commit", "-qm", "trabajo");
  pon(wt, "olvidado.txt");
  assert.equal(await cmdIntegrar(s.x, UNO), 86, s.io());
  const huella = () => R.huellaSinCommitear(async (cwd, a) => {
    const r = s.git(cwd, ...a);
    return { codigo: r.status ?? 1, salida: r.stdout };
  }, s.repo, s.x.dir, rama);
  const antes = await huella();
  assert.equal(await huella(), antes);
  rmSync(path.join(wt, "olvidado.txt"));
  assert.notEqual(await huella(), antes);
  assert.equal(await cmdIntegrar(s.x, UNO), 0, s.io());
});

// ---- tercera revisión (2026-12-25)

testPosix("si main ya trae un archivo que quedó suelto en el puesto, el 87 muestra qué dijo git", async () => {
  const s = armar();
  const { wt, rama } = await puesto(s);
  pon(wt, "conf/.env", "CLAVE=1\n");
  assert.equal(await borrarRamaVacia(s.proy(UNO), rama), true, s.io());
  pon(s.repo, "conf/.env", "CLAVE=ejemplo\n");
  s.git(s.repo, "add", "-f", "conf/.env");
  s.git(s.repo, "commit", "-qm", "un ejemplo");
  s.limpiarIo();
  assert.equal((await prepararWorktree(s.proy(DOS), "", "1")).codigo, 87);
  assert.match(s.io(), /git dijo: .*conf\/\.env/);
  assert.equal(readFileSync(path.join(wt, "conf/.env"), "utf8"), "CLAVE=1\n");
  // retomar una rama vacía que se recrea desde main: lo mismo
  s.limpiarIo();
  writeFileSync(path.join(s.x.dir, `${UNO}.corrida`), `ruta_trabajo=${wt}\nrama=${rama}\nbase=\nproyecto=demo\norigen=\nleer=0\npuesto=1\nrama_vacia=1\n`);
  assert.equal((await prepararWorktree(s.proy(DOS), UNO, "1")).codigo, 87);
  assert.match(s.io(), /git dijo: .*conf\/\.env/);
});

testPosix("al retomar, el worker sabe dónde quedó su carpeta enorme: la que se acaba de mudar y la que se mudó antes", async () => {
  const s = armar();
  const p = await puesto(s);
  pon(p.wt, "hecho.txt");
  s.git(p.wt, "add", "-A");
  s.git(p.wt, "commit", "-qm", "trabajo");
  muchos(p.wt, "sub/dist");
  const t = await prepararWorktree(s.proy(DOS), UNO, "1");
  assert.equal(t.codigo, 0, s.io());
  assert.equal(existsSync(path.join(p.wt, "sub/dist")), false);
  const g = path.join(s.x.dir, "rescates", guardadas(s)[0]!);
  assert.deepEqual(t.apartadas, [{ ruta: "sub/dist", guardada: g }]);
  assert.ok(R.avisoApartadas(t.apartadas!).includes(`sub/dist (ahora en ${g})`));
  assert.deepEqual((await prepararWorktree(s.proy("20261111-000000-3"), UNO, "1")).apartadas, [{ ruta: "sub/dist", guardada: g }]);
  assert.equal((await prepararWorktree(s.proy("20261111-000000-4"), "", "1")).apartadas?.length ?? 0, 0, "a uno nuevo no se le dice: no es suya");
});

/** Como queda si se corta la luz a mitad de la mudanza a otro disco: anotada, a medio copiar y con la original en su lugar. */
function cortada(s: S, wt: string) {
  const d = path.join(s.x.dir, "rescates", "20261110-050000-cortada-dist");
  pon(`${d}.parcial`, "m0.ts", "export const a0");
  writeFileSync(`${d}.puesto`, `puesto=${wt}\nruta=dist\n`);
  const hilo = path.join(s.x.dir, `${UNO}.hilo`);
  writeFileSync(hilo, `${readFileSync(hilo, "utf8")}rescate=${d}\n`);
  return d;
}

testPosix("una mudanza cortada a la mitad no frena la integración si la carpeta original sigue", async () => {
  const s = armar();
  const { wt } = await puesto(s);
  muchos(wt);
  cortada(s, wt);
  assert.equal(await cmdIntegrar(s.x, UNO), 86, s.io());
  assert.match(s.io(), /SIN COMMITEAR en su worktree .*dist\//, "frena por la que está ahí, no por la que no existe");
  assert.doesNotMatch(s.io(), /ese archivo ya no está/);
  writeFileSync(path.join(wt, ".gitignore"), "node_modules/\n/target/\ndist/\n");
  s.git(wt, "commit", "-qam", "dist la arma una herramienta");
  assert.equal(await cmdIntegrar(s.x, UNO), 0, s.io());
});

testPosix("una mudanza cortada a la mitad se rehace entera: sin el pedazo, sin la anotación vieja y sin perder nada", async () => {
  const s = armar();
  const p = await puesto(s);
  muchos(p.wt);
  const d = cortada(s, p.wt);
  assert.equal(await barridas.lanzar(s, p.wt), true, s.io());
  assert.equal(guardadas(s).length, 1);
  assert.deepEqual(rescate(s), [path.join(s.x.dir, "rescates", guardadas(s)[0]!)]);
  assert.equal(readdirSync(rescate(s)[0]!).length, 201);
  assert.equal(existsSync(`${d}.puesto`), false);
});

testPosix("si lo guardado del todo ya no está, sigue frenando aunque haya otra carpeta con ese nombre; un pedazo con algo que la original no tiene se conserva", async () => {
  const s = armar();
  const p = await puesto(s);
  muchos(p.wt);
  assert.equal(await apartar(s, p), true, s.io());
  rmSync(rescate(s)[0]!, { recursive: true });
  pon(p.wt, "dist/otra.ts");
  assert.equal(R.rescatesDeRama(s.x.dir, p.rama)[0]?.falta, true);
  const t = armar();
  const q = await puesto(t);
  muchos(q.wt);
  const d = cortada(t, q.wt);
  pon(`${d}.parcial`, "sólo-acá.ts");
  assert.equal(await apartar(t, q), true, t.io());
  assert.equal(existsSync(path.join(`${d}.parcial`, "sólo-acá.ts")), true);
});

testPosix("lo que un proceso vivo escribe mientras se muda la carpeta no se borra", async () => {
  // en el mismo disco: la vuelve a crear apenas se la llevan
  const s = armar();
  const p = await puesto(s);
  muchos(p.wt);
  assert.equal(await apartar(s, p, { mudar: (de: string, a: string) => (renameSync(de, a), pon(p.wt, "dist/tarde.ts")) }), true, s.io());
  assert.equal(existsSync(path.join(p.wt, "dist/tarde.ts")), true);
  // en otro disco, y cuando ya estaba guardada igual: entre la comparación y el borrado
  for (const extra of [{ mudar: EXDEV }, {}]) {
    const o = armar();
    const q = await puesto(o);
    muchos(q.wt);
    if (!("mudar" in extra)) {
      assert.equal(await apartar(o, q), true, o.io());
      muchos(q.wt);
    }
    assert.equal(await apartar(o, q, { ...extra, antesDeBorrar: () => pon(q.wt, "dist/tarde.ts") }), true, o.io());
    assert.deepEqual(readdirSync(path.join(q.wt, "dist")), ["tarde.ts"]);
    assert.equal(readdirSync(rescate(o)[0]!).length, 201);
    assert.equal(existsSync(path.join(q.wt, ".pa-apartando")), false);
  }
});

testPosix("si alguien sigue escribiendo adentro de la carpeta que se muda, no se borra: vuelve a su lugar y no se arranca", async () => {
  const s = armar();
  const p = await puesto(s);
  muchos(p.wt);
  assert.equal(await apartar(s, p, { mudar: EXDEV, antesDeBorrar: (de: string) => pon(de, "m3.ts", "lo último\n") }), false);
  assert.equal(readFileSync(path.join(p.wt, "dist/m3.ts"), "utf8"), "lo último\n");
  assert.equal(readdirSync(path.join(p.wt, "dist")).length, 201);
  assert.match(s.io(), /algo la está escribiendo/);
});

for (const [quien, barrer] of Object.entries(barridas)) {
  testPosix(`${quien}: una carpeta que quedó corrida de lugar por un corte vuelve y se guarda como siempre`, async () => {
    const s = armar();
    const { wt, rama } = await puesto(s);
    muchos(wt, ".pa-apartando/sub%2Fdist/dist");
    assert.equal(await barrer(s, wt), true, s.io());
    assert.equal(existsSync(path.join(wt, ".pa-apartando")), false);
    assert.equal(readdirSync(rescate(s)[0]!).length, 201);
    assert.equal(leerCampo(`${rescate(s)[0]!}.puesto`, "ruta"), "sub/dist");
    assert.deepEqual(enRama(s, rama), [".gitignore", "a.txt"]);
  });
}

for (const [quien, barrer] of Object.entries(barridas)) {
  testPosix(`${quien}: la limpieza tras el parche no borra las claves de una carpeta sin nada versionado`, async () => {
    const s = armar();
    const { wt } = await superada(s, (w) => {
      ponViejo(w, ".claude/settings.local.json", "{}\n");
      ponViejo(w, "conf/.env", "CLAVE=1\n");
      ponViejo(w, "con [1]*/.env", "CLAVE=2\n");
      ponViejo(w, "conf/hecho/viejo.txt", "medio hecho\n");
      ponViejo(w, ".claude/notas.txt", "medio hecho\n");
    });
    assert.equal(await barrer(s, wt), true, s.io());
    assert.equal(rescate(s).length, 1);
    assert.equal(readFileSync(path.join(wt, ".claude/settings.local.json"), "utf8"), "{}\n");
    assert.equal(readFileSync(path.join(wt, "conf/.env"), "utf8"), "CLAVE=1\n");
    assert.equal(readFileSync(path.join(wt, "con [1]*/.env"), "utf8"), "CLAVE=2\n");
    assert.equal(existsSync(path.join(wt, "conf/hecho")), false, "lo demás sí se limpia");
    assert.equal(existsSync(path.join(wt, ".claude/notas.txt")), false);
  });
}
