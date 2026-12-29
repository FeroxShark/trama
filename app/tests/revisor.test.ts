// Uno revisa al otro (cli/pa/revisor.ts): cuándo, quién, qué recibe, los cuatro estados y que una revisión no dispara otra. Con un repo
// de verdad en una carpeta temporal, y un `reparto` y un `pa` de mentira: no se lanza ningún modelo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { crearAvisosPendientes, type FilaHilo } from "../electron/avisos-pendientes.ts";
import { textoParaLider, type AvisoWorker } from "../electron/avisos-worker.ts";
import { tomar } from "../electron/cli/base/lock.ts";
import { deps } from "../electron/cli/pa.ts";
import { main } from "../electron/cli/pa/cli.ts";
import { idCorrida } from "../electron/cli/pa/corridas.ts";
import type { Env, Pa } from "../electron/cli/pa/entorno.ts";
import { campos, revisionDe } from "../electron/cli/pa/hilos.ts";
import type { Lanzamiento } from "../electron/cli/pa/lanzar.ts";
import { cambiosDeDiff, elegirRevisor, empresaDe, entornoRevision, LINEAS_REVISAR, motivoDeRevision, prepararRevision, revisarCorrida, tareaRevision, type Cambio } from "../electron/cli/pa/revisor.ts";
import { esTareaDeRevision, revisionDicha } from "../electron/revision-dicha.ts";
import { plataformaActual } from "../electron/rutas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const c = (ruta: string, agregadas: string[], borradas: string[] = []): Cambio => ({ ruta, agregadas, borradas });
const muchas = (n: number) => Array.from({ length: n }, (_, i) => `const x${i} = ${i};`);
const motivo = (cambios: Cambio[], tipo = "codigo-acotado") => motivoDeRevision({ tipo, cambios });

test("cuándo sí: plata, permisos, contraseñas, borrado, red, o más de 200 líneas", () => {
  assert.match(motivo([c("src/a.ts", ["if (cobraPorApi(m)) seguir();"])])!, /plata \(src\/a\.ts\)/);
  assert.match(motivo([c("src/pago.ts", ["const a = 1;"])])!, /plata/);
  assert.match(motivo([c("src/a.ts", [], ["if (!permiso) return;"])])!, /permisos/, "sacar un control también");
  assert.match(motivo([c("src/a.ts", ["guardar(password);"])])!, /contraseñas/);
  assert.match(motivo([c("src/a.ts", ["unlinkSync(f);"])])!, /borrado/);
  assert.match(motivo([c("src/a.ts", ["await fetch(url);"])])!, /red/);
  assert.equal(motivo([c("src/a.ts", muchas(LINEAS_REVISAR + 1))]), "201 líneas de código");
  assert.equal(motivo([c("src/a.ts", muchas(150), muchas(100))]), "250 líneas de código", "lo borrado cuenta");
});

test("cuándo no: chico y sin nada delicado, textos, imágenes, bocetos, generados, comentarios y lo mecánico", () => {
  assert.equal(motivo([c("src/a.ts", muchas(LINEAS_REVISAR))]), null);
  assert.equal(motivo([c("src/a.ts", ["const apagado = true;", "// acá no se paga nada: password"])]), null);
  for (const r of ["README.md", "src/i18n/es.ts", "foto.png", "bocetos/pago.html", "dist/pago.js", "app/tests/pago.test.ts", "package-lock.json", "src/x.gen.ts"])
    assert.equal(motivo([c(r, [...muchas(500), "password fetch( pago"])]), null, r);
  assert.equal(motivo([c("datos/x.json", muchas(500))]), null, "datos no es código");
  assert.equal(motivo([c("src/pago.ts", muchas(500))], "mecanico"), null);
});

test("el diff: lo agregado y lo borrado de cada archivo, sin confundir contenido con encabezados", () => {
  const d = ["diff --git a/x.ts b/x.ts", "--- a/x.ts", "+++ b/x.ts", "@@ -1,2 +1 @@", "--- viejo", "-otro", "+++ nuevo", "diff --git a/y.ts b/y.ts", "@@ -0,0 +1 @@", "+y"].join("\n");
  assert.deepEqual(cambiosDeDiff(d), [c("x.ts", ["++ nuevo"], ["-- viejo", "otro"]), c("y.ts", ["y"])]);
});

test("quién: de otra empresa si hay, si no otro modelo; nunca el mismo, sin uso o que se paga aparte", async () => {
  // un reparto que respeta lo que se le saca, en orden de preferencia
  const reparto = (ids: string[]) => async (no: string[]) => {
    const modelo = ids.find((m) => !no.some((p) => (p.endsWith("*") ? m.startsWith(p.slice(0, -1)) : p === m)));
    return JSON.stringify(modelo ? { modelo, effort: "high" } : { modelo: null });
  };
  const quien = (ids: string[], cupos: Record<string, number> = {}, pagos: string[] = [], autor = "claude-a-1") =>
    elegirRevisor(autor, { elegir: reparto(ids), cupo: async (m) => cupos[m] ?? null, pagoAparte: (m) => pagos.includes(m) });
  const elegido = async (...a: Parameters<typeof quien>) => ((r) => (typeof r === "string" ? r : r.modelo))(await quien(...a));
  assert.equal(await elegido(["claude-a-1", "claude-b-1", "agy:claude-b-1", "codex:gpt-x"]), "codex:gpt-x");
  assert.equal(await elegido(["claude-a-1", "claude-b-1"]), "claude-b-1", "no hay otra empresa");
  assert.equal(await elegido(["claude-a-1", "agy:claude-a-1-high"]), "sólo quedaba el mismo modelo que lo hizo", "el mismo por otro camino");
  assert.equal(await elegido(["codex:gpt-x", "gemini-z-high"], { "codex:gpt-x": 5, "gemini-z-high": 60 }), "gemini-z-high");
  assert.equal(await elegido(["codex:gpt-x"], { "codex:gpt-x": 5 }), "queda poco uso del modelo que revisaría");
  assert.equal(await elegido(["codex:gpt-x"], {}, ["codex:gpt-x"]), "el que quedaba se paga aparte");
  assert.equal(await elegido([]), "no hay otro modelo disponible");
  assert.equal(empresaDe("agy:claude-b-1"), empresaDe("claude-a-1"));
});

test("lo que recibe el que revisa: el pedido y el cambio, sin quién lo hizo ni qué opinó", () => {
  const t = tareaRevision("ID-1", { proyecto: "p", slug: "p", ruta: "/r", rama: "ra", base: "b1", sha: "s1", autor: "claude-a-1", titulo: "", pedido: "Sumá el botón", motivo: "toca plata (a.ts)", jefe: "", jefeId: "" });
  assert.ok(esTareaDeRevision(t));
  for (const x of ["Sumá el botón", "b1..s1", "toca plata (a.ts)", "sólo lectura", "VEREDICTO: sin problemas", "PROBLEMA: <qué pasa> | <archivo>:<línea> | <cómo se produce>"]) assert.ok(t.includes(x), x);
  assert.ok(!t.includes("claude-a-1"));
});

test("el veredicto: bien sólo si lo dice y no lista problemas", () => {
  assert.deepEqual(revisionDicha("RESULTADO: VEREDICTO: sin problemas.\nVERIFICACION: x"), { revision: "bien", problemas: [] });
  assert.deepEqual(revisionDicha("VEREDICTO: hay que arreglar\n- **PROBLEMA:** gasta sin preguntar | a.ts:3 | con -m"), { revision: "observada", problemas: ["gasta sin preguntar — a.ts:3 — con -m"] });
  assert.equal(revisionDicha("VEREDICTO: sin problemas\nPROBLEMA: uno | a:1 | x").revision, "observada");
  for (const x of ["", "todo bien", "VEREDICTO: hay que arreglar", "VEREDICTO: sin problemas graves"]) assert.equal(revisionDicha(x).revision, "no-se-pudo", x);
  assert.equal(revisionDicha(Array.from({ length: 12 }, () => "PROBLEMA: x").join("\n")).problemas.at(-1), "y 4 más");
});

// ---------------------------------------------------------------- con repo

function armar(t: TestContext) {
  const raiz = realpathSync(carpetaTemporal("pa-revisor-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const [repo, state] = [path.join(raiz, "repo"), path.join(raiz, "estado")];
  const dir = path.join(state, "proy");
  mkdirSync(repo);
  mkdirSync(dir, { recursive: true });
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@x", "-c", "commit.gpgsign=false", ...a], { cwd: repo, encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }).trim();
  const escribir = (f: string, s: string) => (writeFileSync(path.join(repo, f), s), git("add", f), git("commit", "-qm", f));
  git("init", "-q", "-b", "main");
  escribir("a.ts", "export const a = 1;\n");
  const base = git("rev-parse", "HEAD");
  git("checkout", "-qb", "rama");
  const pa = { env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TRAMA_MODELOS: path.join(raiz, "modelos.json"), PA_ASYNC: "1", PA_PAGO_OK: "caro" } as Env, io: { out: () => {}, err: () => {} }, plat: plataformaActual(), home: raiz, state, bin: raiz } as unknown as Pa;
  const ts = idCorrida(7);
  const hilo = path.join(dir, `${ts}.hilo`);
  writeFileSync(hilo, "modelo=claude-a-1\ntipo=codigo-acotado\n");
  const lz = { pa, dir, c: { ts, slug: "proy", proyecto: "proy", ruta: repo, rutaTrabajo: repo, rama: "rama", base, usaWorktree: true, leer: false, modelo: "claude-a-1", tareaJefe: "Cobrá bien", jefe: "j", jefeId: "sid" } } as unknown as Lanzamiento;
  let lanzadas = 0;
  const preparar = (rc = 0) => prepararRevision(lz, rc, () => void lanzadas++);
  const H = () => campos(readFileSync(hilo, "utf8"));
  /** Corre la revisión con un `pa` que contesta `texto`; `usado`: el modelo que terminó corriendo. */
  const revisar = async (texto: string, o: { usado?: string; cupo?: number; rc?: number; espera?: number } = {}) => {
    let args: string[] = [];
    let env: Env = {};
    await revisarCorrida(pa, "proy", ts, {
      esperaTurnoMs: o.espera ?? 5000,
      reparto: () => ({ elegir: async () => ({ rc: 0, salida: '{"modelo":"codex:gpt-x","effort":"high"}' }), tabla: async () => JSON.stringify({ modelos: [{ id: "codex:gpt-x", cupo_libre: o.cupo ?? 0.9 }] }) }),
      correr: async (a, e) => {
        [args, env] = [a, e];
        writeFileSync(path.join(dir, `${e.PA_TS}.hilo`), `modelo=${o.usado ?? "codex:gpt-x"}\n`);
        writeFileSync(path.join(dir, `${e.PA_TS}.json`), JSON.stringify({ result: texto }));
        return o.rc ?? 0;
      },
    });
    return { args, env };
  };
  return { raiz, pa, dir, ts, lz, git, escribir, preparar, H, revisar, lanzadas: () => lanzadas };
}

test("al terminar: queda pendiente, se lanza después y una sola vez", async (t) => {
  const s = armar(t);
  assert.equal(await s.preparar(), undefined, "sin commits no hay nada que revisar");
  s.escribir("b.ts", "cobrar(tarjeta);\n");
  const lanzar = await s.preparar();
  assert.equal(s.H().revision, "pendiente");
  assert.equal(s.lanzadas(), 0, "no se lanza antes de entregar el resultado");
  lanzar!();
  assert.equal(s.lanzadas(), 1);
  assert.equal(await s.preparar(), undefined, "una por corrida");
});

test("no se revisa: si falló, una lectura, otra revisión, la que sigue sola, apagado, o lo que entró por un merge", async (t) => {
  const s = armar(t);
  s.git("checkout", "-q", "main");
  s.escribir("ajeno.ts", "cobrar(tarjeta);\n");
  s.git("checkout", "-q", "rama");
  s.escribir("propio.ts", "const x = 1;\n");
  s.git("merge", "-q", "--no-ff", "--no-edit", "main");
  assert.equal(await s.preparar(), undefined, "lo ajeno no cuenta");
  s.escribir("b.ts", "cobrar(tarjeta);\n");
  const con = async (cambio: object) => {
    const antes = { ...s.lz.c };
    Object.assign(s.lz.c, cambio);
    const r = await s.preparar();
    Object.assign(s.lz.c, antes);
    return r;
  };
  assert.equal(await s.preparar(1), undefined);
  assert.equal(await con({ leer: true }), undefined);
  assert.equal(await con({ tareaJefe: tareaRevision("X", { ruta: "/r", pedido: "" } as never) }), undefined, "una revisión no dispara otra");
  writeFileSync(path.join(s.raiz, "modelos.json"), '{"version":1,"revisar_entre_si":false}');
  assert.equal(await s.preparar(), undefined);
  rmSync(path.join(s.raiz, "modelos.json"));
  const hilo = path.join(s.dir, `${s.ts}.hilo`);
  const antes = readFileSync(hilo, "utf8");
  writeFileSync(hilo, `${antes}continua=otra\n`);
  assert.equal(await s.preparar(), undefined);
  assert.equal(s.H().revision, undefined);
  writeFileSync(hilo, antes);
  assert.ok(await s.preparar(), "sin nada de eso, sí");
});

test("la que siguió sola y no agregó commits revisa igual lo que dejó la anterior", async (t) => {
  const s = armar(t);
  s.escribir("b.ts", "cobrar(tarjeta);\n");
  // la primera siguió sola (no se revisó) y la segunda, posterior a ese commit, no sumó ninguno
  const segunda = "20901231-235959-1";
  writeFileSync(path.join(s.dir, `${s.ts}.hilo`), `continua=${segunda}\ncontinua_vuelta=1\n`);
  writeFileSync(path.join(s.dir, `${segunda}.hilo`), "modelo=claude-a-1\ntipo=codigo-acotado\n");
  s.lz.c.ts = segunda;
  assert.ok(await s.preparar(), "el cambio de la primera quedaba sin revisar");
});

test("el comando que recibe el que revisa aguanta una carpeta con espacios y tildes", () => {
  const tarea = tareaRevision("X", { ruta: "C:\\Users\\Ana María\\Mi App", base: "a1", sha: "b2", pedido: "p", motivo: "m" } as never);
  assert.ok(tarea.includes('git -C "C:\\Users\\Ana María\\Mi App" log'), tarea);
  assert.ok(tarea.includes('git -C "C:\\Users\\Ana María\\Mi App" show b2:<archivo>'), tarea);
});

test("los estados: bien, observada y no-se-pudo con su motivo", async (t) => {
  const casos: [string, Parameters<ReturnType<typeof armar>["revisar"]>[1], string, RegExp | null][] = [
    ["RESULTADO:\nVEREDICTO: sin problemas", {}, "bien", null],
    ["RESULTADO:\nVEREDICTO: hay que arreglar\nPROBLEMA: a | b.ts:1 | c", {}, "observada", null],
    ["RESULTADO: listo", {}, "no-se-pudo", /veredicto claro/],
    ["RESULTADO:\nVEREDICTO: sin problemas", { usado: "claude-a-1" }, "no-se-pudo", /el mismo modelo/],
    ["RESULTADO:\nVEREDICTO: sin problemas", { rc: 78 }, "no-se-pudo", /no terminó/],
    ["RESULTADO:\nVEREDICTO: sin problemas", { cupo: 0.05 }, "no-se-pudo", /poco uso/],
  ];
  await Promise.all(casos.map(async ([texto, o, revision, porque]) => {
    const s = armar(t);
    s.escribir("b.ts", "cobrar(tarjeta);\n");
    await s.preparar();
    const { args, env } = await s.revisar(texto, o);
    const h = s.H();
    assert.equal(h.revision, revision, texto);
    if (porque) assert.match(h.revision_motivo!, porque);
    else assert.equal(h.revision_motivo, undefined);
    assert.equal(existsSync(path.join(s.dir, `${s.ts}.revisar`)), false);
    if (!args.length) return;
    assert.equal(h.revision_de, env.PA_TS);
    assert.ok(args.includes("--leer") && args.includes("codex:gpt-x") && args.at(-1)!.includes("Cobrá bien"));
    assert.deepEqual([env.PA_ASYNC, env.PA_PAGO_OK, env.PA_JEFE_ID], [undefined, undefined, "sid"]);
  }));
  assert.equal(entornoRevision({ PA_PAGO_OK: "x", PATH: "p" }).PATH, "p");
});

test("una a la vez por proyecto: si el turno no llega, queda dicho", async (t) => {
  const s = armar(t);
  s.escribir("b.ts", "cobrar(tarjeta);\n");
  await s.preparar();
  const otro = await tomar(path.join(s.pa.state, "proy.revision"));
  await s.revisar("VEREDICTO: sin problemas", { espera: 50 });
  await otro!.liberar();
  assert.deepEqual([s.H().revision, s.H().revision_motivo], ["no-se-pudo", "había otra revisión en curso en el proyecto"]);
});

test("la lista: lleva el dato, y una pendiente que se cortó no queda para siempre", () => {
  assert.deepEqual(revisionDe({}, 1, 2), {});
  assert.deepEqual(revisionDe({ revision: "bien", revision_de: "R" }, 1, 2), { revision: "bien", revision_de: "R" });
  assert.deepEqual(revisionDe({ revision: "pendiente" }, 100, 200), { revision: "pendiente" });
  assert.equal(revisionDe({ revision: "pendiente" }, 100, 100 + 4 * 3600).revision, "no-se-pudo");
});

test("el aviso: el de que terminó dice «en revisión» y después llega uno solo, corto, con los problemas", async () => {
  const mandados: string[] = [];
  let filas: FilaHilo[] = [];
  const crear = () => crearAvisosPendientes({
    guardar: (j) => void (disco = j), proceso: () => ({ modelo: "m", effort: "" }), puedeEnTurno: () => true, filas: () => filas,
    encolar: (_s, x) => (mandados.push(x.texto), void av.salida("sid", x.avisos, "entregado")),
    leerResultado: async (h) => (h.id === "R" ? "VEREDICTO: hay que arreglar\nPROBLEMA: gasta sin preguntar | b.ts:1 | siempre" : "RESULTADO: listo"),
  });
  let disco = "";
  let av = crear();
  const fila = (x: Partial<FilaHilo>) => (filas = [{ id: "W", proyecto: "p", estado: "listo", tarea: "Cobrar", jefe_id: "sid", ...x }]);
  const fin: AvisoWorker = { tipo: "fin", clave: "W:fin", id: "W", proyecto: "p", tarea: "Cobrar", modelo: "m", jefe_id: "sid", jefe: null, motivo: "", resumen: "RESULTADO: listo", revision: "pendiente", ts: Date.now() };
  assert.match(textoParaLider(fin), /En revisión/);
  fila({ revision: "pendiente" });
  av.registrar(fin);
  av.liberar(fin);
  await av.mirarRevisiones(filas);
  av.entregar();
  assert.equal(mandados.length, 1);
  const guardado = disco;
  av = crear();
  av.cargar(guardado); // Trama se reinició en el medio
  fila({ estado: "integrado", revision: "observada", revision_de: "R" });
  for (let i = 0; i < 3; i++) (await av.mirarRevisiones(filas), av.entregar());
  assert.equal(mandados.length, 2, "uno solo, aunque ya la hayan integrado");
  assert.match(mandados[1]!, /«Cobrar» terminó y ya lo revisó otro modelo\. Id: W\.\n.*encontró problemas.*\n.*- gasta sin preguntar — b\.ts:1 — siempre$/);
});

test("`pa --revisar-corrida` llega a la revisión, y una que no la espera sale con 1", async (t) => {
  const s = armar(t);
  let err = "";
  const env: Env = { ...s.pa.env, HOME: s.raiz, USERPROFILE: s.raiz, PA_STATE: s.pa.state, PA_ASYNC: "" };
  const rc = await main(["--revisar-corrida", "proy", s.ts], env, { out: () => {}, err: (x) => void (err += x) }, deps);
  assert.equal(rc, 1);
  assert.match(err, /no espera una revisión/);
});
