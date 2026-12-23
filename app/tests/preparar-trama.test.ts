// Preparar la versión nueva de fondo (electron/preparar-trama.ts) y lo que Actualizar hace con ella (electron/actualizacion-trama.ts), con
// git y el instalador de mentira: nunca toca la red, ni un checkout de verdad, ni compila. El instalador real: instalar-actualizacion.test.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { etapaTrama } from "../src/barra/version-pagina.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});
const tmp = mkdtempSync(path.join(os.tmpdir(), "trama-prep-"));
process.env.HILOS_STATE = path.join(tmp, "estado");
const m = await import("../electron/actualizacion-trama.ts");
const { crearPreparador, INTENTOS, MARCA, pasosPreparar } = await import("../electron/preparar-trama.ts");

const SHA = "a".repeat(40);
const RAMA = "b".repeat(40);
type Corrida = { code: number | null; salida: string; stdout?: string };

/** Una PC de mentira: el checkout, GitHub con `tag`, y un compilado que termina cuando la prueba lo dice (`compilar`). */
function pc(o: { dir?: string; tag?: string; instalada?: string } = {}) {
  const dir = o.dir ?? mkdtempSync(path.join(tmp, "pc-"));
  const checkout = path.join(dir, "checkout");
  const datos = path.join(dir, "datos");
  mkdirSync(path.join(checkout, ".git"), { recursive: true });
  writeFileSync(path.join(checkout, ".git", "HEAD"), `${RAMA}\n`);
  const x = {
    dir, checkout, datos,
    tag: o.tag ?? "v0.2.0",
    instalada: o.instalada ?? "0.1.0",
    enDisco: o.instalada ?? "0.1.0",
    juego: "no" as string | null,
    ocupado: [] as string[],
    red: true,
    traido: false,
    commit: SHA,
    /** A qué commit movieron la etiqueta en GitHub (acá se sabe recién al traerla). */
    movida: null as string | null,
    /** Cómo termina el compilado (`null`: se cortó) y si espera a `soltar`. */
    compila: 0 as number | null,
    espera: false,
    soltar: () => {},
    /** Qué dice el instalador al aplicar. */
    aplica: { code: 0, salida: "paso   motor\nlisto. Para abrir\n" } as Corrida,
    alAplicar: async () => {},
    vivos: new Set<number>(),
    muertos: [] as number[],
    hechas: [] as string[],
  };
  const correr = async (p: { cmd: string; args: string[]; registro?: string; alPid?: (pid: number) => void }): Promise<Corrida> => {
    const linea = [p.cmd, ...p.args].join(" ");
    if (linea.includes("git status")) return { code: 0, stdout: "", salida: "" };
    if (linea.includes("rev-parse")) return x.traido ? { code: 0, stdout: `${x.commit}\n`, salida: "" } : { code: 1, stdout: "", salida: "" };
    const nombre = linea.includes("--preparar ") ? "compilar" : linea.includes("--preparada ") ? "aplicar" : linea.includes("instalar-producto.sh") ? "instalar" : p.cmd === "tar" ? "tar" : p.args.includes("checkout") ? `checkout ${p.args.at(-1)}` : (p.args[0] ?? p.cmd);
    x.hechas.push(nombre);
    if (nombre === "fetch") {
      if (!x.red) return { code: 128, salida: "fatal: sin red\n" };
      x.traido = true;
      if (x.movida) x.commit = x.movida;
      return { code: 0, salida: "" };
    }
    if (nombre === "aplicar" || nombre === "instalar") {
      p.alPid?.(900);
      await x.alAplicar();
      return x.aplica;
    }
    if (nombre !== "compilar") return { code: 0, salida: "" };
    const destino = p.args[p.args.indexOf("--preparar") + 1];
    x.vivos.add(500);
    p.alPid?.(500);
    if (x.espera) await new Promise<void>((r) => (x.soltar = r));
    x.vivos.delete(500);
    if (x.muertos.includes(500) || x.compila === null) return { code: null, salida: "" };
    if (x.compila === 0) dejarLista(destino, p.args[p.args.indexOf("--tag") + 1], x.commit);
    return { code: x.compila, salida: "" };
  };
  const armar = () => {
    const prep = crearPreparador({
      datos, archivo: path.join(dir, "preparacion.json"), registro: path.join(dir, "preparacion.log"), correr, tagValido: m.tagValido, miraMs: 2,
      vivo: (pid) => x.vivos.has(pid),
      juego: async () => x.juego,
      prefijo: async () => ["nice", "-n", "19"],
      matar: (pid) => (x.muertos.push(pid), x.vivos.delete(pid), x.soltar()),
    });
    const act = m.crearActualizacionTrama({
      archivo: path.join(dir, "version.json"), archivoAct: path.join(dir, "actualizacion.json"), registro: path.join(dir, "actualizacion.log"),
      checkout: () => checkout, instalada: () => x.instalada, enDisco: () => x.enDisco, repo: () => "dueno/proyecto", rechazada: () => null, antes: async () => {},
      cada: () => {}, despues: () => {}, esperaMs: 2, quietas: 2, pasoMs: 2, vivo: (pid) => x.vivos.has(pid),
      ocupacion: () => ({ lideres: x.ocupado.length, workers: 0, otras: 0, leyendo: false, nombres: [...x.ocupado] }),
      traer: async () => ({ ok: true, json: async () => ({ tag_name: x.tag }) }),
      correr, preparador: prep,
    });
    return { prep, act };
  };
  return Object.assign(x, armar(), { otroMotor: armar });
}
function dejarLista(destino: string, tag: string, commit: string) {
  for (const d of ["dist-electron", "dist", "node_modules"]) mkdirSync(path.join(destino, "app", d), { recursive: true });
  writeFileSync(path.join(destino, "app", "dist-electron", "motor.js"), "");
  writeFileSync(path.join(destino, "app", "dist", "index.html"), "");
  writeFileSync(path.join(destino, "app", "package.json"), JSON.stringify({ version: tag.slice(1) }));
  writeFileSync(path.join(destino, "lista"), `tag ${tag}\ncommit ${commit}\nfuentes x\nbuild y\n`);
}
const cuenta = (l: string[], que: string) => l.filter((h) => h === que).length;
const PREPARAR = ["fetch", "archive", "tar", "compilar"];

test("pasosPreparar: por argv, desde el commit ya resuelto y con el instalador de esa versión; un commit o una ruta raros no pasan", () => {
  const p = pasosPreparar("v0.2.0", SHA, "/co", "/d/v0.2.0", ["nice", "-n", "19"], "/log");
  assert.deepEqual(p.map((x) => [x.cmd, ...x.args]), [
    ["git", "archive", "--format=tar", `--output=${path.join("/d/v0.2.0", "fuente", ".fuente.tar")}`, SHA],
    ["tar", "-C", path.join("/d/v0.2.0", "fuente"), "-xf", path.join("/d/v0.2.0", "fuente", ".fuente.tar")],
    ["nice", "-n", "19", "bash", path.join("/d/v0.2.0", "fuente", "motor", "scripts", "instalar-producto.sh"), "--fuente", path.join("/d/v0.2.0", "fuente"), "--preparar", "/d/v0.2.0", "--tag", "v0.2.0", "--commit", SHA],
  ]);
  assert.throws(() => pasosPreparar("v0.2.0", "--output=/x", "/co", "/d", [], "/log"), /commit inválido/);
  assert.throws(() => pasosPreparar("v0.2.0", SHA, "co", "/d", [], "/log"), /ruta inválida/);
  assert.throws(() => m.pasosAplicar("v0.2.0; id", "/co", "/d"), /tag inválido/);
  assert.throws(() => m.pasosAplicar("v0.2.0", "/co", "d"), /carpeta inválida/);
});

test("al ver una versión nueva la prepara sola, una vez; al tocar Actualizar sólo mueve el checkout y aplica", async () => {
  const x = pc();
  const vistos: string[] = [];
  x.act.alCambiarActualizacion((e) => vistos.push(`${e.fase}:${(e as { preparacion?: string }).preparacion ?? (e as { paso?: string }).paso ?? ""}`));
  assert.equal((await x.act.leerAviso())?.ultima, "0.2.0");
  await esperarHasta(async () => etapaTrama(await x.act.estadoActual()) === "lista");
  assert.deepEqual(await x.act.estadoActual(), { fase: "nada", preparacion: "lista", version: "0.2.0" });
  assert.deepEqual(x.hechas, PREPARAR);
  // «lista» se ve antes de que salgan sus avisos: uno al quedar guardada en disco y otro al terminar. Se esperan los dos.
  await esperarHasta(() => !x.prep.corriendo());
  await x.act.leerAviso();
  await x.act.leerAviso();
  assert.deepEqual(x.hechas, PREPARAR, "una sola vez por versión");
  assert.deepEqual([...new Set(vistos)], ["nada:preparando", "nada:lista"]);

  x.hechas.length = vistos.length = 0;
  assert.deepEqual(await x.act.pedir("ya"), { ok: true, version: "0.2.0" });
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "hecho");
  assert.deepEqual(x.hechas, ["fetch", "checkout refs/tags/v0.2.0", "aplicar"], "no baja ni compila nada");
  assert.equal(vistos[0], "instalando:motor");
  assert.ok(!vistos.some((v) => /bajando|compilando/.test(v)), vistos.join());
});

test("la etiqueta se vuelve a mirar antes de aplicar: si la movieron a otro commit lo preparado no se usa; sin red, sí", async () => {
  for (const [red, movida, espera] of [
    [true, "c".repeat(40), ["fetch", "fetch", "checkout refs/tags/v0.2.0", "instalar"]],
    [false, "c".repeat(40), ["fetch", "checkout refs/tags/v0.2.0", "aplicar"]],
  ] as const) {
    const x = pc();
    await x.act.leerAviso();
    await esperarHasta(() => x.prep.estado()?.fase === "lista");
    x.hechas.length = 0;
    x.red = red;
    x.movida = movida;
    await x.act.pedir("ya");
    await esperarHasta(async () => (await x.act.estadoActual()).fase === "hecho");
    assert.deepEqual(x.hechas, espera, `red: ${red}`);
  }
});

test("traer la etiqueta, con git de verdad y por los tres caminos: trae la etiqueta movida, que `git fetch --tags` rechaza, y no toca las demás", async () => {
  const dir = mkdtempSync(path.join(tmp, "git-"));
  const [origen, copia] = [path.join(dir, "origen"), path.join(dir, "copia")];
  const git = (cwd: string, ...a: string[]) =>
    execFileSync("git", ["-c", "user.name=p", "-c", "user.email=p@p", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false", ...a], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], windowsHide: true }).trim();
  mkdirSync(origen);
  git(origen, "init", "-q");
  git(origen, "commit", "-q", "--allow-empty", "-m", "uno");
  for (const t of ["v0.2.0", "v0.1.0"]) git(origen, "tag", t);
  git(dir, "clone", "-q", origen, copia);
  const antes = git(copia, "rev-parse", "v0.2.0");
  git(origen, "commit", "-q", "--allow-empty", "-m", "dos");
  for (const t of ["v0.2.0", "v0.1.0"]) git(origen, "tag", "-f", t);
  // El camino con algo preparado y el de siempre (sin nada preparado, donde un error corta Actualizar).
  for (const p of [m.pasoTraerTag("v0.2.0", copia), m.pasosActualizar("v0.2.0", copia)[0]]) {
    git(copia, "tag", "-f", "v0.2.0", antes);
    git(p.cwd, ...p.args);
    assert.equal(git(copia, "rev-parse", "v0.2.0"), git(origen, "rev-parse", "HEAD"));
    assert.equal(git(copia, "rev-parse", "v0.1.0"), antes);
  }
  // Y al preparar una versión que acá todavía no está, con otra etiqueta movida.
  git(copia, "tag", "-d", "v0.2.0");
  const correr = async (p: { cmd: string; args: string[]; cwd: string }): Promise<Corrida> => {
    if (p.cmd !== "git" || p.args[0] === "archive") return { code: 1, salida: "" };
    try {
      return { code: 0, stdout: `${git(p.cwd, ...p.args)}\n`, salida: "" };
    } catch {
      return { code: 1, stdout: "", salida: "" };
    }
  };
  const prep = crearPreparador({ datos: path.join(dir, "datos"), archivo: path.join(dir, "p.json"), registro: path.join(dir, "p.log"), correr, tagValido: m.tagValido, vivo: () => false, juego: async () => "no", prefijo: async () => [] });
  await prep.preparar("v0.2.0", copia);
  assert.equal(prep.fallo("v0.2.0"), true, "pasó de la etiqueta y llegó a sacar la fuente");
  assert.throws(() => m.pasoTraerTag("v0.2.0:refs/heads/main", copia), /tag inválido/);
});

test("un enlace a otra carpeta no se borra ni se vacía, aunque del otro lado esté la marca", { skip: process.platform === "win32" && "sólo Linux prepara de fondo" }, async () => {
  const x = pc();
  const ajena = path.join(x.dir, "ajena");
  mkdirSync(ajena);
  for (const f of [MARCA, "mio.txt"]) writeFileSync(path.join(ajena, f), "");
  const base = path.join(x.datos, "preparada");
  mkdirSync(base, { recursive: true });
  symlinkSync(ajena, path.join(base, "v0.1.9"));
  symlinkSync(ajena, path.join(base, "v0.2.0"));
  await x.prep.preparar("v0.2.0", x.checkout);
  assert.equal(x.prep.fallo("v0.2.0"), true, "tampoco se usa");
  await x.prep.descartar("v0.2.0");
  await x.prep.limpiar();
  assert.deepEqual(readdirSync(ajena).sort(), [MARCA, "mio.txt"].sort());
  assert.deepEqual(readdirSync(base).sort(), ["v0.1.9", "v0.2.0"]);
});

test("Actualizar que no pudo empezar porque había otro instalador: lo preparado queda, y el próximo intento lo aplica sin compilar", async () => {
  const x = pc();
  await x.act.leerAviso();
  await esperarHasta(() => x.prep.estado()?.fase === "lista");
  x.hechas.length = 0;
  x.aplica = { code: 75, salida: "ok     espero a que termine otra (hasta 600 s)\nAVISO  app: no toqué nada, sigue andando otra\n" };
  await x.act.pedir("ya");
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "error");
  assert.deepEqual(x.hechas, ["fetch", "checkout refs/tags/v0.2.0", "aplicar", `checkout ${RAMA}`]);
  assert.equal(x.prep.fallo("v0.2.0"), false);
  assert.equal(await x.prep.lista("v0.2.0", x.checkout), path.join(x.datos, "preparada", "v0.2.0"));
  x.aplica = { code: 0, salida: "listo.\n" };
  x.hechas.length = 0;
  assert.deepEqual(await x.act.pedir("ya"), { ok: true, version: "0.2.0" }, "reintentar apenas se ve el error no dice «ya en curso»");
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "hecho");
  assert.deepEqual(x.hechas, ["fetch", "checkout refs/tags/v0.2.0", "aplicar"]);
});

test("preparar que no consiguió el candado no es una falla de la versión ni gasta un intento: se reintenta hasta que anda", async () => {
  const x = pc();
  x.compila = 75;
  for (let i = 0; i < INTENTOS + 2; i++) {
    await x.otroMotor().prep.preparar("v0.2.0", x.checkout);
    assert.equal(x.otroMotor().prep.fallo("v0.2.0"), false, `vuelta ${i}`);
    assert.deepEqual(readdirSync(path.join(x.datos, "preparada")), []);
  }
  assert.equal(cuenta(x.hechas, "compilar"), INTENTOS + 2);
  x.compila = 0;
  const { prep } = x.otroMotor();
  await prep.preparar("v0.2.0", x.checkout);
  assert.equal(prep.estado()?.fase, "lista");
});

test("con un juego (o sin saber si hay) no arranca; cuando termina, sí", async () => {
  const x = pc();
  for (const j of ["si", "desconocido", null]) {
    x.juego = j;
    await x.prep.preparar("v0.2.0", x.checkout);
    assert.deepEqual([x.hechas, x.prep.estado()], [[], null], String(j));
  }
  x.juego = "no";
  await x.prep.preparar("v0.2.0", x.checkout);
  assert.equal(x.prep.estado()?.fase, "lista");
});

test("sin red se vuelve a probar; si no compila no se insiste, y Actualizar va por el camino de siempre", async () => {
  const x = pc();
  x.red = false;
  await x.prep.preparar("v0.2.0", x.checkout);
  assert.deepEqual([x.hechas, x.prep.fallo("v0.2.0")], [["fetch"], false]);
  x.red = true;
  x.compila = 1;
  await x.act.leerAviso();
  await esperarHasta(() => x.prep.fallo("v0.2.0"));
  assert.deepEqual(readdirSync(path.join(x.datos, "preparada")), [], "lo que no sirve se borra");
  x.hechas.length = 0;
  await x.act.leerAviso();
  assert.deepEqual(x.hechas, []);
  assert.equal((await x.act.pedir("esperar")).ok, true);
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "hecho");
  assert.deepEqual(x.hechas, ["fetch", "checkout refs/tags/v0.2.0", "instalar"]);
});

test("«Cuando terminen»: compila ya, aunque haya chats trabajando, y espera a los chats recién para aplicar, con sus nombres", async () => {
  const x = pc();
  await x.act.leerAviso();
  await esperarHasta(() => x.prep.estado()?.fase === "lista");
  await x.prep.limpiar();
  x.hechas.length = 0;
  x.juego = "si"; // la pidió: no mira el juego
  x.espera = true;
  x.ocupado = ["Diseño", "Motor"];
  assert.equal((await x.act.pedir("esperar")).ok, true);
  await esperarHasta(() => x.hechas.includes("compilar"));
  assert.deepEqual(await x.act.estadoActual(), { fase: "esperando", version: "0.2.0", preparacion: "preparando", espera: ["Diseño", "Motor"] });
  x.soltar();
  await esperarHasta(async () => (await x.act.estadoActual() as { preparacion?: string }).preparacion === "lista");
  const vistos: (string[] | undefined)[] = [];
  x.act.alCambiarActualizacion((e) => e.fase === "esperando" && vistos.push(e.espera));
  x.ocupado = ["Motor"];
  await esperarHasta(() => vistos.length > 0);
  assert.deepEqual(vistos, [["Motor"]], "un aviso por cambio, no uno por mirada");
  assert.equal(x.hechas.includes("aplicar"), false);
  assert.equal(readFileSync(path.join(x.dir, "actualizacion.json"), "utf8").includes("Motor"), false, "los nombres no van al disco");
  x.ocupado = [];
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "hecho");
  assert.deepEqual(x.hechas.slice(-2), ["checkout refs/tags/v0.2.0", "aplicar"]);
});

test("«Reiniciar igual» vale desde el principio de la espera; pedir otra espera, no", async () => {
  const x = pc();
  await x.act.leerAviso();
  await esperarHasta(() => x.prep.estado()?.fase === "lista");
  x.ocupado = ["Motor"];
  await x.act.pedir("esperar");
  const otra = await x.act.pedir("esperar");
  assert.match(String(!otra.ok && otra.error), /tramaYaEnCurso/);
  assert.equal((await x.act.pedir("ya")).ok, true);
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "hecho");
  assert.equal(cuenta(x.hechas, "aplicar"), 1);
});

test("tocar Actualizar con la preparación a medias la corta y va por el camino de siempre", async () => {
  const x = pc();
  x.espera = true;
  await x.act.leerAviso();
  await esperarHasta(() => x.vivos.has(500));
  await x.act.pedir("ya");
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "hecho");
  assert.deepEqual(x.muertos, [500]);
  assert.deepEqual(x.hechas.slice(-3), ["fetch", "checkout refs/tags/v0.2.0", "instalar"]);
  assert.deepEqual(readdirSync(path.join(x.datos, "preparada")), []);
});

test("sale otra versión: se prepara ésa y se borra la vieja, y sólo las carpetas que creó Trama", async () => {
  const x = pc();
  await x.prep.preparar("v0.2.0", x.checkout);
  const base = path.join(x.datos, "preparada");
  mkdirSync(path.join(base, "v9.9.9"));
  writeFileSync(path.join(base, "v9.9.9", "mio.txt"), "x");
  mkdirSync(path.join(base, "directa"));
  writeFileSync(path.join(base, "directa", MARCA), "");
  await x.prep.preparar("v0.2.1", x.checkout);
  assert.deepEqual(readdirSync(base).sort(), ["directa", "v0.2.1", "v9.9.9"]);
  assert.equal(await x.prep.lista("v0.2.0", x.checkout), null);
  assert.equal(await x.prep.lista("v0.2.1", x.checkout), path.join(base, "v0.2.1"));
  await x.prep.preparar("v9.9.9", x.checkout);
  assert.equal(x.prep.fallo("v9.9.9"), true, "una carpeta ajena con ese nombre no se usa");
  await x.prep.limpiar();
  assert.deepEqual(readdirSync(base).sort(), ["directa", "v9.9.9"]);
  assert.deepEqual(readdirSync(path.join(base, "v9.9.9")), ["mio.txt"]);
});

test("lista: vale desde el mismo momento en que se muestra, aunque se esté terminando de anotar", async () => {
  const x = pc();
  let vista: Promise<string | null> | undefined;
  x.prep.alCambiar(() => {
    if (x.prep.estado()?.fase === "lista" && x.prep.corriendo()) vista ??= x.prep.lista("v0.2.0", x.checkout);
  });
  await x.prep.preparar("v0.2.0", x.checkout);
  assert.equal(await vista, path.join(x.datos, "preparada", "v0.2.0"));
});

test("lista: sólo si es de ese tag, del mismo commit y está entera", async () => {
  const x = pc();
  await x.prep.preparar("v0.2.0", x.checkout);
  const dir = path.join(x.datos, "preparada", "v0.2.0");
  assert.equal(await x.prep.lista("v0.2.0", x.checkout), dir);
  x.commit = "c".repeat(40); // el tag ya no es ese commit
  assert.equal(await x.prep.lista("v0.2.0", x.checkout), null);
  x.commit = SHA;
  for (const f of ["app/dist-electron/motor.js", "app/package.json", MARCA, "lista"]) {
    const ruta = path.join(dir, f);
    const era = readFileSync(ruta, "utf8");
    rmSync(ruta);
    assert.equal(await x.prep.lista("v0.2.0", x.checkout), null, f);
    writeFileSync(ruta, era);
  }
  writeFileSync(path.join(dir, "app", "package.json"), '{"version":"0.1.0"}');
  assert.equal(await x.prep.lista("v0.2.0", x.checkout), null, "adentro hay otra versión");
});

test("el motor se reinicia con la preparación en marcha: el nuevo la sigue; si la cortaron, la retoma hasta un tope", async () => {
  const x = pc();
  x.espera = true;
  void x.prep.preparar("v0.2.0", x.checkout);
  await esperarHasta(() => existsSync(path.join(x.dir, "preparacion.json")) && readFileSync(path.join(x.dir, "preparacion.json"), "utf8").includes("500"));
  const b = x.otroMotor().prep;
  const sigue = b.preparar("v0.2.0", x.checkout);
  assert.equal(b.corriendo(), true);
  dejarLista(path.join(x.datos, "preparada", "v0.2.0"), "v0.2.0", SHA);
  x.vivos.delete(500);
  // El reloj con el que mira no mantiene vivo al proceso: acá no hay otra cosa andando, así que se espera con uno que sí.
  await esperarHasta(() => !b.corriendo());
  await sigue;
  assert.equal(b.estado()?.fase, "lista");
  assert.equal(cuenta(x.hechas, "compilar"), 1, "no compila de nuevo");

  const y = pc();
  y.compila = null;
  for (let i = 0; i < INTENTOS + 2; i++) await y.otroMotor().prep.preparar("v0.2.0", y.checkout);
  assert.equal(cuenta(y.hechas, "compilar"), INTENTOS);
});

test("si aplicar falla, el checkout vuelve a donde estaba, lo preparado se descarta y se puede reintentar", async () => {
  const x = pc();
  await x.act.leerAviso();
  await esperarHasta(() => x.prep.estado()?.fase === "lista");
  x.hechas.length = 0;
  x.aplica = { code: 0, salida: "AVISO  app: no pude cambiar la versión instalada\nlisto.\n" };
  await x.act.pedir("ya");
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "error");
  assert.deepEqual(x.hechas, ["fetch", "checkout refs/tags/v0.2.0", "aplicar", `checkout ${RAMA}`]);
  x.aplica = { code: 0, salida: "listo.\n" };
  x.hechas.length = 0;
  assert.equal((await x.act.pedir("ya")).ok, true);
  await esperarHasta(async () => (await x.act.estadoActual()).fase === "hecho");
  assert.deepEqual(x.hechas, ["fetch", "checkout refs/tags/v0.2.0", "instalar"]);
});

test("un corte aplicando: el motor de antes lo cuenta como interrumpido y repone el checkout, salvo que la app del disco ya sea la nueva", async () => {
  for (const cambio of [false, true]) {
    const x = pc();
    await x.act.leerAviso();
    await esperarHasta(() => x.prep.estado()?.fase === "lista");
    x.alAplicar = () => new Promise(() => {}); // se corta la luz acá
    void x.act.pedir("ya");
    await esperarHasta(() => x.hechas.includes("aplicar") && readFileSync(path.join(x.dir, "actualizacion.json"), "utf8").includes('"pid":900'));
    x.alAplicar = async () => {};
    if (cambio) x.enDisco = "0.2.0";
    writeFileSync(path.join(x.dir, "actualizacion.log"), "ok     node\n");
    x.hechas.length = 0;
    const b = x.otroMotor().act;
    await b.retomar();
    const e = await b.estadoActual();
    assert.match(e.fase === "error" ? e.error : e.fase, /tramaInterrumpida/);
    assert.deepEqual(x.hechas, cambio ? [] : [`checkout ${RAMA}`]);
    assert.equal((await b.leerAviso())?.ultima, "0.2.0", "la sigue ofreciendo");
    assert.equal((await b.pedir("ya")).ok, true);
    await esperarHasta(async () => (await b.estadoActual()).fase === "hecho");
  }
});

test("una espera que dejó el motor anterior prepara lo que falte y aplica al quedar todo quieto", async () => {
  const x = pc();
  x.juego = "si";
  await x.act.leerAviso();
  writeFileSync(path.join(x.dir, "actualizacion.json"), JSON.stringify({ fase: "esperando", version: "0.2.0" }));
  const b = x.otroMotor().act;
  await b.retomar();
  await esperarHasta(async () => (await b.estadoActual()).fase === "hecho");
  assert.deepEqual(x.hechas, [...PREPARAR, "fetch", "checkout refs/tags/v0.2.0", "aplicar"]);
});

test("ya instalada: lo preparado no se muestra y se limpia", async () => {
  const x = pc();
  await x.prep.preparar("v0.2.0", x.checkout);
  x.instalada = x.enDisco = "0.2.0";
  assert.deepEqual(await x.act.estadoActual(), { fase: "nada" });
  assert.equal(await x.act.leerAviso(), null);
  await esperarHasta(() => readdirSync(path.join(x.datos, "preparada")).length === 0 && !existsSync(path.join(x.dir, "preparacion.json")));
});

test("etapaTrama: una palabra por estado, también con lo que manda un motor de antes", () => {
  const v = "0.2.0";
  assert.deepEqual(
    [{ fase: "nada" }, { fase: "nada", preparacion: "preparando", version: v }, { fase: "nada", preparacion: "lista", version: v }, { fase: "esperando", version: v }, { fase: "esperando", version: v, preparacion: "preparando" }, { fase: "esperando", version: v, preparacion: "preparando", espera: ["Motor"] },
      { fase: "instalando", version: v }, { fase: "instalando", version: v, paso: "compilando" }, { fase: "instalando", version: v, paso: "motor" }, { fase: "instalando", version: v, paso: "ventana" }, { fase: "hecho", version: v }, { fase: "error", error: "x" }].map((e) => etapaTrama(e as Parameters<typeof etapaTrama>[0])),
    [null, "preparando", "lista", "esperando", "preparando", "esperando", "preparando", "preparando", "aplicando", "aplicando", "hecha", "error"],
  );
});
