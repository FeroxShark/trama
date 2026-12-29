// cli/pa/solapes.ts y motor/hooks/pisada.mjs: no lanzar el encargo repetido, avisar los archivos en común y, mientras corren, avisar al
// que escribe segundo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { main } from "../electron/cli/pa/cli.ts";
import { prologo, type Env, type Io } from "../electron/cli/pa/entorno.ts";
import { opcionesIniciales, parsearOpciones } from "../electron/cli/pa/opciones.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { archivosDeEscritura, avisoDeSolape, casiIgual, repetidoDe, revisarSolapes, type Lanzando, type Vivo } from "../electron/cli/pa/solapes.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-solapes-"));
after(() => rmSync(raiz, { recursive: true, force: true }));

const PISADA = path.join(import.meta.dirname, "..", "..", "motor", "hooks", "pisada.mjs");

const COMUN = "Primero: hacé el merge de la rama de unión. Cuidá el contexto y commiteá cada paso. No tocar: `verificar.ts`. Cómo verificar: desde app, los dos chequeos de tipos.";
const GRABADOR = `${COMUN}\nObjetivo: el grabador de la portada graba el recorrido completo y deja el gif en docs.\nEditá \`app/scripts/grabar.ts\`.`;
const REVISOR = `${COMUN}\nObjetivo: cuando un ayudante termina, otro modelo revisa lo que hizo y deja su opinión anotada.\nEditá \`app/electron/cli/pa/revisor.ts\`.`;

const vivo = (tarea: string, o: Partial<Vivo> = {}): Vivo => ({ id: "20261229-010000-1", enCola: false, tarea, rama: "pa/demo/uno", rutaTrabajo: "", base: "", ...o });

test("repetido: el mismo texto, y casi igual con un par de palabras cambiadas", () => {
  assert.match(repetidoDe({ tarea: GRABADOR }, [vivo(GRABADOR)])!.motivo, /casi igual/);
  const retocado = GRABADOR.replace("deja el gif en docs", "deja el video en docs");
  assert.match(repetidoDe({ tarea: retocado }, [vivo(GRABADOR)])!.motivo, /casi igual/);
  // los avisos que pa pega al encargo del vivo no lo vuelven otro
  assert.ok(casiIgual(GRABADOR, `${GRABADOR}\n\nAVISO DEL ORQUESTADOR: el repo ya tenía ${"cosas sueltas ".repeat(40)}`));
});

test("repetido: distinto con muchas palabras en común no se frena", () => {
  assert.equal(repetidoDe({ tarea: REVISOR }, [vivo(GRABADOR)]), null);
  // dos encargos mínimos no alcanzan para decir nada
  assert.equal(casiIgual("probá los tests", "probá los tests"), false);
});

test("repetido: la misma rama, y el mismo archivo de encargo (los contratos comunes no cuentan)", () => {
  assert.match(repetidoDe({ tarea: REVISOR, rama: "pa/demo/uno" }, [vivo(GRABADOR)])!.motivo, /rama pa\/demo\/uno/);
  const puntero = "Leé ~/.local/state/trama/briefs/b-grabador.md y hacé lo que dice.";
  assert.match(repetidoDe({ tarea: puntero }, [vivo("Tu encargo está en ~/.local/state/trama/briefs/b-grabador.md, completo.")])!.motivo, /archivo de encargo/);
  assert.match(repetidoDe({ tarea: `${GRABADOR}\n\nContexto del jefe: otra vuelta`, brief: GRABADOR }, [vivo(`${GRABADOR}\n\nContexto del jefe: la primera`)])!.motivo, /archivo de encargo/);
  const contrato = (n: number) => `Hacé la idea ${n}. Antes leé briefs/contrato-ideas.md.`;
  assert.equal(repetidoDe({ tarea: contrato(4) }, [vivo(contrato(5))]), null);
});

test("repetido: dos arreglos cortos sobre el README no son el mismo encargo", () => {
  const uno = "Agregá al README.md cómo se instala en Windows.";
  const otro = "Corregí el título de README.md, que está mal escrito.";
  assert.equal(repetidoDe({ tarea: uno }, [vivo(otro)]), null);
});

test("archivos: los que nombra para escribir, sin los de «Leé primero», «No tocar» ni los de afuera", () => {
  const tarea = [
    "Leé `/home/x/briefs/contrato.md`.",
    "Leé primero: `ramas.ts:1160`, y dónde se lanza en `orquesta.ts`.",
    "Editá app/electron/cli/pa/solapes.ts y /proy/demo/app/tests/solapes.test.ts. Sin tocar `hilos.ts`.",
    "Documentalo en `ayuda.ts` y los dos CHANGELOG (CHANGELOG.md).",
    "No tocar:",
    "- `verificar.ts`",
    "- app/src/i18n/es.ts",
    "Cómo verificar: node scripts/test.mjs tests/x.test.ts",
  ].join("\n");
  assert.deepEqual(archivosDeEscritura(tarea, ["/proy/demo"]), ["app/electron/cli/pa/solapes.ts", "app/tests/solapes.test.ts", "ayuda.ts"]);
});

const git = (cwd: string, ...a: string[]) => spawnSync("git", ["-C", cwd, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });

const ID1 = "20261229-010000-1";
const ID2 = "20261229-020000-2";

/** Un proyecto con un vivo (`ID1`, puesto 1, con su worktree) que dejó `b.ts` sin commitear y `c.ts` commiteado. */
function sandbox(tarea = GRABADOR) {
  const base = path.join(raiz, `s${Math.random().toString(36).slice(2)}`);
  const home = path.join(base, "home");
  const state = path.join(base, "estado");
  const ruta = path.join(base, "demo");
  const dir = path.join(state, "demo");
  const wt = path.join(base, "wt1");
  for (const d of [home, dir, ruta]) mkdirSync(d, { recursive: true });
  git(ruta, "init", "-q", "-b", "main");
  // En el repo: con la HOME de mentira, en Windows un git trae CRLF y el otro no, y `a.ts` parecería cambiado.
  git(ruta, "config", "core.autocrlf", "false");
  writeFileSync(path.join(ruta, "a.ts"), "a\n");
  git(ruta, "add", "a.ts");
  git(ruta, "commit", "-q", "-m", "init");
  const inicio = git(ruta, "rev-parse", "HEAD").stdout.trim();
  git(ruta, "worktree", "add", "-q", "-b", "pa/demo/uno", wt);
  writeFileSync(path.join(wt, "c.ts"), "c\n");
  git(wt, "add", "c.ts");
  git(wt, "commit", "-q", "-m", "c");
  writeFileSync(path.join(wt, "b.ts"), "b\n");
  writeFileSync(path.join(dir, `${ID1}.original`), tarea);
  writeFileSync(path.join(dir, `${ID1}.corrida`), `ruta_trabajo=${wt}\nrama=pa/demo/uno\nbase=${inicio}\npuesto=1\n`);
  writeFileSync(path.join(state, "demo.running"), `pid=${process.pid}\nid=${ID1}\nruta_trabajo=${wt}\nrama=pa/demo/uno\npuesto=1\n`);
  const env: Env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE)/.test(k)) env[k] = v;
  Object.assign(env, { HOME: home, PA_STATE: state, XDG_CONFIG_HOME: path.join(home, ".config"), TRAMA_MODELOS: path.join(home, "modelos.json"), PA_JEFE: "", PA_JEFE_ID: "" });
  let err = "";
  const pa = prologo([], env, { out: () => {}, err: (s) => void (err += s) });
  const lanzar = (o: Partial<Lanzando> = {}) => revisarSolapes(pa, { proyecto: "demo", slug: "demo", dir, ruta, tarea: GRABADOR, retoma: "", igual: false, ...o });
  return { base, home, state, ruta, dir, wt, inicio, env, pa, lanzar, err: () => err };
}

test("al lanzar: el repetido no sale y dice con cuál choca; con --igual sale", async () => {
  const s = sandbox();
  assert.equal(await s.lanzar(), 2);
  assert.match(s.err(), new RegExp(`repetido con la corrida ${ID1} \\(corriendo\\): el encargo es casi igual.*--igual`));
  assert.equal(await s.lanzar({ igual: true }), 0);
  assert.equal(parsearOpciones(["--igual", "tarea"], opcionesIniciales("demo", s.env, "max"), { env: s.env, io: s.pa.io, dueno: "gonza", anotar: () => {} }).igual, true);
});

test("al lanzar: seguir la rama de un vivo se frena; la que ya terminó no cuenta", async () => {
  const s = sandbox();
  writeFileSync(path.join(s.dir, "20261228-000000-9.corrida"), "rama=pa/demo/uno\n");
  assert.equal(await s.lanzar({ tarea: REVISOR, retoma: "20261228-000000-9" }), 2);
  assert.match(s.err(), /ya trabaja en la rama pa\/demo\/uno/);
  writeFileSync(path.join(s.dir, `${ID1}.hilo`), "fin=1\n");
  assert.equal(await s.lanzar(), 0);
});

test("al lanzar: los archivos en común (nombrados o ya tocados) se avisan en una línea y sale igual", async () => {
  const s = sandbox();
  assert.equal(await s.lanzar({ tarea: "Cambiá el formato de las fechas en `b.ts`, `c.ts`, `app/scripts/grabar.ts` y `a.ts`." }), 0);
  assert.equal(s.err(), `pa: ojo: otro ayudante tiene los mismos archivos: b.ts (${ID1}), c.ts (${ID1}), app/scripts/grabar.ts (${ID1}). Lanzo igual.\n`);
  // al que nace se le dice en su encargo
  const a = await avisoDeSolape(s.pa, { slug: "demo", dir: s.dir, ruta: s.ruta }, ID2, "Arreglá `b.ts`.");
  assert.match(a.texto, /AVISO DEL ORQUESTADOR: .*b\.ts \(20261229-010000-1\)/);
  assert.equal(a.solapa, ID1);
  // el primero no recibe el aviso por uno que llegó después
  assert.equal((await avisoDeSolape(s.pa, { slug: "demo", dir: s.dir, ruta: s.ruta }, ID1, "Arreglá `b.ts`.")).texto, "");
});

test("al lanzar: con `avisar_repetidos: false` no frena ni avisa", async () => {
  const s = sandbox();
  writeFileSync(path.join(s.home, "modelos.json"), JSON.stringify({ version: 1, avisar_repetidos: false }));
  assert.equal(await s.lanzar(), 0);
  assert.equal(s.err(), "");
});

test("pa <proy> con un encargo repetido sale 2 sin lanzar, también con --async", async () => {
  const s = sandbox();
  const reg = path.join(s.home, "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: s.ruta }] }));
  const reparto: Reparto = { ruta: "/falso/reparto", ejecutable: () => false, enfriado: async () => null, elegir: async () => ({ rc: 1, salida: "" }), tabla: async () => "", plan: () => 0 };
  for (const extra of [[], ["--async"]]) {
    let err = "";
    const io: Io = { out: () => {}, err: (x) => void (err += x) };
    const rc = await main(["demo", ...extra, "--tipo", "codigo-acotado", "-m", "sonnet", GRABADOR], { ...s.env, PROYECTOS_REGISTRY: reg }, io, { reparto: () => reparto, proyecto: { lanzar: lanzarProyecto() } });
    assert.equal(rc, 2, err);
    assert.match(err, /repetido con la corrida/);
  }
});

test("mientras corren: avisa al que escribe segundo, una vez por archivo, y nunca al primero", () => {
  const s = sandbox();
  const wt2 = path.join(s.base, "wt2");
  git(s.ruta, "worktree", "add", "-q", "-b", "pa/demo/dos", wt2);
  writeFileSync(path.join(s.state, "demo@2.running"), `pid=${process.pid}\nid=${ID2}\nruta_trabajo=${wt2}\nrama=pa/demo/dos\npuesto=2\n`);
  writeFileSync(path.join(s.dir, `${ID2}.corrida`), `ruta_trabajo=${wt2}\nrama=pa/demo/dos\nbase=${s.inicio}\npuesto=2\n`);
  const escribir = (hb: string, wt: string, archivo: string) => {
    writeFileSync(path.join(wt, archivo), `${hb} ${Math.random()}\n`);
    const r = spawnSync(process.execPath, [PISADA, path.join(s.state, hb)], { input: JSON.stringify({ tool_name: "Write", tool_input: { file_path: path.join(wt, archivo) } }), encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? (JSON.parse(r.stdout) as { hookSpecificOutput: { additionalContext: string } }).hookSpecificOutput.additionalContext : "";
  };
  assert.match(escribir("demo@2.heartbeat", wt2, "b.ts"), new RegExp(`b\\.ts ya lo cambió.*${ID1}`)); // sin commitear en el otro
  assert.equal(escribir("demo@2.heartbeat", wt2, "b.ts"), "");
  assert.equal(escribir("demo.heartbeat", s.wt, "b.ts"), "", "el primero no recibe nada");
  assert.match(escribir("demo@2.heartbeat", wt2, "c.ts"), /c\.ts ya lo cambió/); // commiteado en el otro
  assert.equal(escribir("demo@2.heartbeat", wt2, "a.ts"), "", "nadie más lo cambió");
  assert.equal(readFileSync(path.join(s.dir, `${ID2}.pisadas`), "utf8"), `${ID1}\tb.ts\n${ID1}\tc.ts\n`);
});
