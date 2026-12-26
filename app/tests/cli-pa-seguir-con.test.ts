// `pa <proyecto> --seguir-con <modelo> --id <id>` (electron/cli/pa/seguir-con.ts): la misma conversación de una corrida con otro
// modelo. Primero el parseo y el armado de la tarea con el reparto y el lanzamiento falsos; después el recorrido entero con el
// `claude` con guion (tests/paridad/claude-guion.mjs): una corrida de verdad en un worktree y su --seguir-con, que tiene que caer en
// el mismo puesto y la misma rama, con sesión limpia, el modelo elegido y el resumen de la anterior como tarea.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { testPosix } from "./plataforma.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import type { Env, Io } from "../electron/cli/pa/entorno.ts";
import { escapar } from "../electron/cli/pa/lanzar.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import { comandoDelBrief } from "../electron/cli/pa/verificar.ts";
import { juntarPedidos, secretoDelResumen } from "../electron/cli/pa/seguir-con.ts";
import { secretoEn } from "../electron/cli/pa/motores/privacidad.ts";
import { deps as depsReales } from "../electron/cli/pa.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const GUION = path.join(import.meta.dirname, "paridad", "claude-guion.mjs");
const ID = "20261101-120000-4242";
const SID = "11111111-2222-4333-8444-555555555555";

const captura = (): Io & { o: string; e: string } => {
  const c = { o: "", e: "", out: (s: string) => void (c.o += s), err: (s: string) => void (c.e += s) };
  return c;
};

function sandbox(): { env: Env; raiz: string; proyecto: string; estado: string; proj: string } {
  const raiz = realpathSync(carpetaTemporal("cli-pa-seguir-con-"));
  const home = path.join(raiz, "home");
  const proyecto = path.join(raiz, "demo");
  const estado = path.join(raiz, "estado");
  const proj = path.join(home, ".claude", "projects");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proyecto, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", proyecto, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  writeFileSync(path.join(proyecto, "a.ts"), "export const a = 1;\n");
  git("add", "a.ts");
  git("commit", "-qm", "base");
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proyecto }] }));
  const env: Env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE|GUION_)/.test(k)) env[k] = v;
  Object.assign(env, { HOME: home, USER: "gonza", XDG_CONFIG_HOME: path.join(home, ".config"), PA_STATE: estado, PA_PROJ: proj, PROYECTOS_REGISTRY: reg, TRAMA_MODELOS: path.join(home, "no-hay.json"), PA_JEFE: "", PA_JEFE_ID: "" });
  return { env, raiz, proyecto, estado, proj };
}

const repartoFalso = (): Reparto => ({
  ruta: "/falso/reparto",
  ejecutable: () => true,
  enfriado: async () => null,
  elegir: async () => ({ rc: 1, salida: "" }),
  tabla: async () => "",
  cuentaPara: async () => "",
  plan: () => 0,
});

const linea = (type: string, content: unknown) => JSON.stringify({ type, message: { role: type, content } });
const TRANSCRIPT = [
  linea("user", "Arreglá a.ts del proyecto demo."),
  linea("assistant", [{ type: "text", text: "Decisión: dejo la constante exportada." }, { type: "tool_use", id: "t1", name: "Edit", input: { file_path: "/x/a.ts" } }]),
  linea("assistant", [{ type: "text", text: "Falta: el test de a.ts." }]),
].join("\n");

/** Una corrida vieja en el estado: .corrida (con rama), .sid, .hilo y su transcript. */
function corridaVieja(s: ReturnType<typeof sandbox>, o: { rutaTrabajo?: string; conTranscript?: boolean } = {}): string {
  const dir = path.join(s.estado, "demo");
  mkdirSync(dir, { recursive: true });
  const rt = o.rutaTrabajo ?? s.proyecto;
  writeFileSync(path.join(dir, `${ID}.corrida`), `ruta_trabajo=${rt}\nrama=pa/demo/${ID}\nbase=abc\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  writeFileSync(path.join(dir, `${ID}.sid`), SID);
  writeFileSync(path.join(dir, `${ID}.hilo`), `tarea=Arreglá a.ts\nmodelo=claude-opus-5-5\neffort=high\nproyecto=demo\nrama=pa/demo/${ID}\n`);
  if (o.conTranscript !== false) {
    mkdirSync(path.join(s.proj, escapar(rt)), { recursive: true });
    writeFileSync(path.join(s.proj, escapar(rt), `${SID}.jsonl`), `${TRANSCRIPT}\n`);
  }
  return dir;
}

async function pa(argv: string[], env: Env, deps: Deps = {}): Promise<{ rc: number; o: string; e: string; l: Llamada | null }> {
  const io = captura();
  let l: Llamada | null = null;
  const rc = await main(argv, env, io, { reparto: () => repartoFalso(), ...deps, proyecto: { lanzar: (x) => ((l = x), 0), ...deps.proyecto } });
  return { rc, o: io.o, e: io.e, l };
}

test("--seguir-con: el modelo es el pedido, la tarea es el resumen + el pedido extra y retoma la corrida", async () => {
  const s = sandbox();
  corridaVieja(s);
  const r = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID, "Terminá sólo el test."], s.env);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "claude-haiku-5-5");
  assert.equal(r.l?.retomaDe, ID);
  assert.equal(r.l?.seguir, false, "no retoma la sesión del otro modelo: sesión limpia");
  const t = r.l?.tarea ?? "";
  assert.match(t, /^# Traspaso/);
  assert.match(t, /claude-opus-5-5/);
  assert.match(t, /Arreglá a\.ts del proyecto demo/);
  assert.match(t, /\/x\/a\.ts/);
  assert.match(t, /- Falta: el test de a\.ts\./);
  assert.match(t, /Terminá sólo el test\./);
});

test("--seguir-con: sin transcript arma el resumen con el pedido de la .hilo y el resultado de la .json", async () => {
  const s = sandbox();
  const dir = corridaVieja(s, { conTranscript: false });
  writeFileSync(path.join(dir, `${ID}.json`), JSON.stringify({ result: "RESULTADO: avancé a medias.\nSIGUE: falta el test." }));
  const r = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID], s.env);
  assert.equal(r.rc, 0, r.e);
  assert.match(r.l?.tarea ?? "", /Arreglá a\.ts/);
  assert.match(r.l?.tarea ?? "", /avancé a medias/);
});

test("--seguir-con: no recorta el encargo original ni el pedido extra largos; recorta el resumen de lo hecho y lo avisa", async () => {
  const s = sandbox();
  corridaVieja(s);
  const original = `Objetivo: corregir el módulo.\n${"detalle-original ".repeat(180)}\nCómo verificar: npm test\nFIN-ENCARGO-ORIGINAL`;
  const extra = `Seguí desde acá con estos pasos:\n${"detalle-extra ".repeat(180)}\nFIN-PEDIDO-EXTRA`;
  const muchos = [
    linea("user", original),
    ...Array.from({ length: 120 }, (_, i) => linea("assistant", [{ type: "tool_use", id: `e${i}`, name: "Edit", input: { file_path: `/repo/src/${"carpeta-muy-larga/".repeat(8)}archivo-${i}.ts` } }])),
    ...Array.from({ length: 10 }, (_, i) => linea("assistant", [{ type: "text", text: `Decisión: caso-${i} ${"d".repeat(250)}` }])),
    ...Array.from({ length: 5 }, (_, i) => linea("assistant", [{ type: "tool_use", id: `b${i}`, name: "Bash", input: { command: `npm run test-${i} -- ${"arg ".repeat(40)}` } }])),
    linea("assistant", [{ type: "text", text: `${"estado-largo ".repeat(700)}\nFalta: cerrar el último paso.` }]),
  ].join("\n");
  writeFileSync(path.join(s.proj, escapar(s.proyecto), `${SID}.jsonl`), `${muchos}\n`);

  const r = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID, extra], s.env);
  assert.equal(r.rc, 0, r.e);
  const t = r.l?.tarea ?? "";
  assert.ok(t.includes(original), "el encargo original tiene que llegar entero");
  assert.ok(t.includes(extra), "el pedido extra tiene que llegar entero");
  assert.ok(!t.includes("archivo-60.ts"), "el resumen de lo hecho sí se recorta por tamaño");
  // El resumen de lo hecho queda acotado, sin contar el encargo original ni el pedido extra.
  const sinEncargos = t.replace(original, "").replace(extra, "");
  assert.ok([...sinEncargos].length <= 7000, `el resumen de lo hecho creció de más: ${[...sinEncargos].length}`);
  assert.match(t, /recort/i, "el traspaso avisa que se recortó el resumen");
  assert.match(r.e, /recort/i, "stderr avisa que se recortó el resumen");

  // Sin transcript (respaldo desde .hilo y .json): tampoco recorta el encargo original ni el pedido extra
  const s2 = sandbox();
  const dir2 = corridaVieja(s2, { conTranscript: false });
  const originalLinea = original.replace(/\n/g, " ");
  writeFileSync(path.join(dir2, `${ID}.hilo`), `tarea=${originalLinea}\nmodelo=claude-opus-5-5\neffort=high\nproyecto=demo\nrama=pa/demo/${ID}\n`);
  writeFileSync(path.join(dir2, `${ID}.json`), JSON.stringify({ result: "RESULTADO: avancé la mitad.\nSIGUE: falta el cierre." }));
  const r2 = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID, extra], s2.env);
  assert.equal(r2.rc, 0, r2.e);
  assert.ok((r2.l?.tarea ?? "").includes(originalLinea), "sin transcript el encargo original también llega entero");
  assert.ok((r2.l?.tarea ?? "").includes(extra), "sin transcript el pedido extra también llega entero");
  assert.doesNotMatch(r2.e, /recort/i, "si el resumen entra en el tope no avisa recorte");
});

test("--seguir-con: lo que no va sale con 2 (o 1) y sin lanzar", async () => {
  const s = sandbox();
  const dir = corridaVieja(s, { conTranscript: false });
  const casos: [string[], number, RegExp][] = [
    [["--seguir-con", "claude-haiku-5-5"], 2, /va con --id/],
    [["--seguir-con", "a,b", "--id", ID], 2, /UN modelo/],
    [["--seguir-con", "claude-haiku-5-5", "--id", ID, "--seguir"], 2, /no va con --seguir/],
    [["--seguir-con", "claude-haiku-5-5", "--id", ID, "--aca"], 2, /no va con/],
    [["--seguir-con", "claude-haiku-5-5", "--id", "no-existe"], 2, /no hay una corrida 'no-existe'/],
    [["--seguir-con", "claude-haiku-5-5", "--id", "../x"], 2, /no es un id de corrida/],
  ];
  for (const [a, rc, re] of casos) {
    const r = await pa(["demo", "--sin-jefe", ...a], s.env);
    assert.equal(r.rc, rc, `${a.join(" ")}: ${r.e}`);
    assert.match(r.e, re, a.join(" "));
    assert.equal(r.l, null, "no lanza");
  }
  // sin transcript, sin pedido y sin resultado no hay de dónde armarlo
  rmSync(path.join(dir, `${ID}.hilo`));
  const vacia = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID], s.env);
  assert.equal(vacia.rc, 1);
  assert.match(vacia.e, /no tengo de dónde armar el resumen/);
  // una corrida viva (su .pid es un proceso que existe) no se sigue con otro modelo
  writeFileSync(path.join(dir, `${ID}.pid`), String(process.pid));
  const viva = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID], s.env);
  assert.equal(viva.rc, 75);
  assert.match(viva.e, /sigue viva/);
});

testPosix("recorrido entero con claude con guion: el --seguir-con cae en el mismo puesto y la misma rama, con sesión limpia", async () => {
  const s = sandbox();
  const aux = path.join(s.raiz, "aux");
  mkdirSync(aux, { recursive: true });
  mkdirSync(path.join(s.raiz, "shim"), { recursive: true });
  const log = path.join(s.raiz, "claude-argv.jsonl");
  const respuesta = (result: string) => ({ json: { type: "result", subtype: "success", is_error: false, result, session_id: "@SID@", num_turns: 3, duration_ms: 1000, total_cost_usd: 0.1 } });
  writeFileSync(path.join(aux, "guion.json"), JSON.stringify([respuesta("RESULTADO: primera parte.\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: el test"), respuesta("RESULTADO: segunda parte.\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: nada")]));
  const shim = path.join(s.raiz, "shim", "claude");
  writeFileSync(shim, `#!/bin/sh\nGUION_DIR='${aux}' GUION_PROY='${s.proyecto}' exec "${process.execPath}" "${GUION}" "$@"\n`);
  chmodSync(shim, 0o755);
  const env: Env = { ...s.env, PATH: `${path.join(s.raiz, "shim")}${path.delimiter}${s.env.PATH ?? ""}`, TRAMA_FALSO_LOG: log, PA_RAM_MIN_MB: "0" };
  const BRIEF = "Objetivo: arreglar a.ts\nArchivos: a.ts\nListo cuando: pasa el test\nCómo verificar: npm test\nNo tocar: b.ts";

  const io1 = captura();
  const rc1 = await main(["demo", "--sin-jefe", "-m", "claude-sonnet-5-5", BRIEF], { ...env, PA_TS: "20261101-130000-1" }, io1, { ...depsReales, reparto: () => repartoFalso() });
  assert.equal(rc1, 0, io1.e);
  const dir = path.join(s.estado, "demo");
  const id1 = readdirSync(dir).find((f) => f.endsWith(".corrida"))!.replace(/\.corrida$/, "");
  const campo = (f: string, k: string) => readFileSync(f, "utf8").split("\n").find((l) => l.startsWith(`${k}=`))?.slice(k.length + 1) ?? "";
  const rama1 = campo(path.join(dir, `${id1}.corrida`), "rama");
  const rt1 = campo(path.join(dir, `${id1}.corrida`), "ruta_trabajo");
  const puesto1 = campo(path.join(dir, `${id1}.corrida`), "puesto");
  assert.ok(rama1 && existsSync(rt1), "la primera corrida tuvo rama y worktree");
  // el transcript de la primera (el claude falso no lo escribe)
  const sid1 = readFileSync(path.join(dir, `${id1}.sid`), "utf8").trim();
  mkdirSync(path.join(s.proj, escapar(rt1)), { recursive: true });
  writeFileSync(path.join(s.proj, escapar(rt1), `${sid1}.jsonl`), `${TRANSCRIPT}\n`);

  const io2 = captura();
  const rc2 = await main(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", id1, "Cerrá lo que falta."], { ...env, PA_TS: "20261101-130000-2" }, io2, { ...depsReales, reparto: () => repartoFalso() });
  assert.equal(rc2, 0, io2.e);
  const llamadas = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l) as { args: string[]; cwd: string });
  assert.equal(llamadas.length, 2);
  const [a, b] = llamadas;
  assert.equal(realpathSync(b!.cwd), realpathSync(a!.cwd), "el mismo worktree");
  assert.ok(b!.args.includes("claude-haiku-5-5"), "el modelo elegido");
  assert.ok(!b!.args.includes("--resume"), "sesión limpia: no retoma la del otro modelo");
  const prompt = b!.args[b!.args.indexOf("-p") + 1] ?? b!.args.join("\n");
  assert.match(b!.args.join("\n"), /# Traspaso/);
  assert.match(b!.args.join("\n"), /Cerrá lo que falta\./);
  assert.ok(prompt.length > 0);
  const id2 = readdirSync(dir).filter((f) => f.endsWith(".corrida")).map((f) => f.replace(/\.corrida$/, "")).find((i) => i !== id1)!;
  assert.equal(campo(path.join(dir, `${id2}.corrida`), "rama"), rama1, "la misma rama");
  assert.equal(campo(path.join(dir, `${id2}.corrida`), "puesto"), puesto1, "el mismo puesto");
  assert.equal(campo(path.join(dir, `${id2}.corrida`), "origen"), id1, "anotada como seguida de la primera");
  assert.equal(campo(path.join(dir, `${id2}.hilo`), "modelo"), "claude-haiku-5-5");
});

test("--seguir decide si el caché está frío con el TTL y la hora del transcript", async (t) => {
  const s = sandbox();
  t.after(() => rmSync(s.raiz, { recursive: true, force: true }));
  corridaVieja(s);
  const transcript = path.join(s.proj, escapar(s.proyecto), `${SID}.jsonl`);
  // El límite detiene la corrida después del chequeo de caché y antes de tomar los candados.
  writeFileSync(path.join(s.estado, "limite.hasta"), String(Math.floor(Date.now() / 1000) + 3600));
  const seguir = async (env: Env) => {
    const io = captura();
    const rc = await main(["demo", "--sin-jefe", "--seguir", "--id", ID, "Seguí con el test."], env, io, { ...depsReales, reparto: () => repartoFalso() });
    assert.equal(rc, 76, io.e);
    assert.match(io.e, /límite de sesión/);
    return io.e;
  };
  const cache = (ttl: "1h" | "5m", minutos: number, mtime: Date) => {
    const timestamp = new Date(Date.now() - minutos * 60_000).toISOString();
    const mensaje = { type: "assistant", timestamp, message: { usage: { cache_creation: { [`ephemeral_${ttl}_input_tokens`]: 100 } } } };
    writeFileSync(transcript, `${TRANSCRIPT}\n${JSON.stringify(mensaje)}\n`);
    utimesSync(transcript, mtime, mtime);
  };

  cache("1h", 57, new Date(Date.now() - 57 * 60_000));
  assert.doesNotMatch(await seguir(s.env), /caché frío/);
  cache("5m", 6, new Date());
  assert.match(await seguir(s.env), /sesión de hace 6min: caché frío/);
  assert.doesNotMatch(await seguir({ ...s.env, PA_CACHE_FRIO_MIN: "0" }), /caché frío/);
});

testPosix("--seguir en caché frío: la sesión nueva recibe el resumen de traspaso antes del pedido (en caliente retoma la sesión sin resumen)", async () => {
  const s = sandbox();
  const aux = path.join(s.raiz, "aux");
  mkdirSync(aux, { recursive: true });
  mkdirSync(path.join(s.raiz, "shim"), { recursive: true });
  const log = path.join(s.raiz, "claude-argv.jsonl");
  const respuesta = (result: string) => ({ json: { type: "result", subtype: "success", is_error: false, result, session_id: "@SID@", num_turns: 3, duration_ms: 1000, total_cost_usd: 0.1 } });
  writeFileSync(path.join(aux, "guion.json"), JSON.stringify([respuesta("RESULTADO: uno.\nSIGUE: el test"), respuesta("RESULTADO: dos.\nSIGUE: nada"), respuesta("RESULTADO: tres.\nSIGUE: nada")]));
  const shim = path.join(s.raiz, "shim", "claude");
  writeFileSync(shim, `#!/bin/sh\nGUION_DIR='${aux}' GUION_PROY='${s.proyecto}' exec "${process.execPath}" "${GUION}" "$@"\n`);
  chmodSync(shim, 0o755);
  const env: Env = { ...s.env, PATH: `${path.join(s.raiz, "shim")}${path.delimiter}${s.env.PATH ?? ""}`, TRAMA_FALSO_LOG: log, PA_RAM_MIN_MB: "0" };
  const BRIEF = "Objetivo: arreglar a.ts\nArchivos: a.ts\nListo cuando: pasa el test\nCómo verificar: npm test\nNo tocar: b.ts";
  const dir = path.join(s.estado, "demo");

  const io1 = captura();
  assert.equal(await main(["demo", "--sin-jefe", "-m", "claude-sonnet-5-5", BRIEF], { ...env, PA_TS: "20261101-130000-1" }, io1, { ...depsReales, reparto: () => repartoFalso() }), 0, io1.e);
  const id1 = readdirSync(dir).find((f) => f.endsWith(".corrida"))!.replace(/\.corrida$/, "");
  const rt1 = readFileSync(path.join(dir, `${id1}.corrida`), "utf8").split("\n").find((l) => l.startsWith("ruta_trabajo="))!.slice("ruta_trabajo=".length);
  const sid1 = readFileSync(path.join(dir, `${id1}.sid`), "utf8").trim();
  const transcript = path.join(s.proj, escapar(rt1), `${sid1}.jsonl`);
  mkdirSync(path.dirname(transcript), { recursive: true });
  writeFileSync(transcript, `${TRANSCRIPT}\n`);
  const argvs = () => readFileSync(log, "utf8").trim().split("\n").map((l) => (JSON.parse(l) as { args: string[] }).args);

  // en caliente: retoma la sesión y no hay resumen
  const io2 = captura();
  assert.equal(await main(["demo", "--sin-jefe", "--seguir", "--id", id1, "Seguí con el test."], { ...env, PA_TS: "20261101-130000-2" }, io2, { ...depsReales, reparto: () => repartoFalso() }), 0, io2.e);
  const caliente = argvs()[1]!;
  assert.ok(caliente.includes("--resume"), "caliente: retoma la sesión");
  assert.ok(!caliente.join("\n").includes("# Traspaso"), "caliente: sin resumen");

  // comprimida y no se puede descomprimir (disco lleno, archivo roto): lo dice y no lanza nada, en vez de seguir sin memoria o cortarse con un ENOENT
  const texto0 = readFileSync(transcript, "utf8");
  rmSync(transcript);
  writeFileSync(`${transcript}.zst`, "esto no es zstd");
  const ioR = captura();
  assert.equal(await main(["demo", "--sin-jefe", "--seguir", "--id", id1, "Seguí con el test."], { ...env, PA_TS: "20261101-130000-9" }, ioR, { ...depsReales, reparto: () => repartoFalso() }), 1, ioR.e);
  assert.match(ioR.e, /no pude descomprimir la conversación de esa sesión, así que no la sigo \([^)]*\.jsonl\.zst: /);
  assert.doesNotMatch(ioR.e, /ENOENT/);
  assert.equal(argvs().length, 2, "no lanzó nada");
  assert.equal(readFileSync(`${transcript}.zst`, "utf8"), "esto no es zstd");
  rmSync(`${transcript}.zst`);
  writeFileSync(transcript, texto0);

  // en frío (la sesión pasó la hora): sesión nueva con el resumen y el pedido al final
  const vieja = new Date(Date.now() - 3 * 3600 * 1000);
  utimesSync(transcript, vieja, vieja);
  const io3 = captura();
  assert.equal(await main(["demo", "--sin-jefe", "--seguir", "--id", id1, "Cerrá el test de a.ts."], { ...env, PA_TS: "20261101-130000-3" }, io3, { ...depsReales, reparto: () => repartoFalso() }), 0, io3.e);
  assert.match(io3.e, /caché frío/);
  const frio = argvs()[2]!;
  assert.ok(!frio.includes("--resume"), "frío: sesión nueva");
  const texto = frio.join("\n");
  assert.match(texto, /# Traspaso/);
  assert.match(texto, /caché frío: sesión nueva/);
  assert.ok(texto.includes(BRIEF), "lleva el encargo original de la sesión fría, con sus renglones");
  assert.match(texto, /- Falta: el test de a\.ts\./);
  assert.ok(texto.indexOf("# Traspaso") < texto.indexOf("Cerrá el test de a.ts."), "el resumen va antes del pedido");
});

test("--seguir-con: un secreto del transcript no se manda a otra empresa aunque el pedido extra sea inocuo (B077)", async () => {
  const s = sandbox();
  const dir = corridaVieja(s, { conTranscript: false });
  writeFileSync(path.join(dir, `${ID}.json`), JSON.stringify({ result: "La clave es sk-FICTICIA1234567890 y falta el test." }));
  const motores = { chequearGemini: async () => "", chequearCodex: async () => "", chequearDsh: async () => "", estadoLocal: async () => "" };
  const r = await pa(["demo", "--sin-jefe", "--seguir-con", "gemini-4-neon-high", "--id", ID, "Terminá el test."], s.env, { motores });
  assert.equal(r.rc, 96, r.e);
  assert.match(r.e, /una clave de API/);
  assert.equal(r.l, null, "no lanza");
  // a Claude (no sale de la suscripción) sí va
  const ok = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID, "Terminá el test."], s.env, { motores });
  assert.equal(ok.rc, 0, ok.e);
});

testPosix("vence la espera de cupo del hijo --async: deja .listo con rc 96 y su motivo, y --esperar conserva el 96 (B090)", async () => {
  const s = sandbox();
  const reparto = path.join(s.raiz, "reparto-lleno");
  writeFileSync(reparto, `#!/bin/sh\ncase "$1" in --tipo) echo '{"modelo":"","todo_lleno":true}';; esac\nexit 0\n`);
  chmodSync(reparto, 0o755);
  const env: Env = { ...s.env, PA_ASYNC: "1", PA_TS: "20261101-140000-7", PA_REPARTO: reparto, PA_REPARTO_TIPO: "codigo-acotado", PA_REPARTO_ESPERAR: "1", PA_GEMINI_ESPERA_MAX_MIN: "0", PA_GEMINI_ESPERA_S: "0" };
  const io = captura();
  const rc = await main(["demo", "--sin-jefe", "-m", "claude-sonnet-5-5", "tarea"], env, io, { ...depsReales, reparto: () => repartoFalso() });
  assert.equal(rc, 96, io.e);
  const listo = path.join(s.estado, "demo", "20261101-140000-7.listo");
  assert.ok(existsSync(listo), "dejó .listo");
  const txt = readFileSync(listo, "utf8");
  assert.match(txt, /^salida=\nrc=96\n/);
  assert.match(txt, /motivo=sin cupo/);
  writeFileSync(path.join(s.estado, "demo", "20261101-140000-7.log"), ""); // lo deja el padre de --async antes del fork
  const e = captura();
  const rcE = await main(["--esperar", "demo", "--id", "20261101-140000-7"], { ...s.env, PA_JEFE: "", PA_JEFE_ID: "" }, e, { ...depsReales, reparto: () => repartoFalso() });
  assert.equal(rcE, 96, e.e);
  assert.match(e.e, /sin cupo: venció la espera/);
});

test("--seguir sobre una corrida de Codex (o Gemini, DeepSeek, OpenCode) sin -m: corta con 2 y dice cómo seguirla, no cae a Claude sin la conversación", async () => {
  const s = sandbox();
  const dir = corridaVieja(s, { conTranscript: false });
  for (const m of ["codex:gpt-6.1-terra-medium", "gemini-3.8-flash"]) {
    writeFileSync(path.join(dir, `${ID}.hilo`), `tarea=Contestá\nmodelo=${m}\neffort=-\nproyecto=demo\nleer=1\n`);
    const r = await pa(["demo", "--sin-jefe", "--seguir", "--id", ID, "Cerrá con el RESULTADO."], { ...s.env, TRAMA_MODELOS: "" });
    assert.equal(r.rc, 2, `${m}: ${r.e}`);
    assert.equal(r.l, null, `${m}: no lanza nada`);
    assert.match(r.e, new RegExp(`es de ${m.replace(/[.:]/g, "\\$&")}, que no retoma sesiones`));
    assert.match(r.e, new RegExp(`--seguir-con ${m.replace(/[.:]/g, "\\$&")} --id ${ID}`));
  }
});

testPosix("--web y la skill nombrada: quedan en el .hilo y un --seguir que no las repite las hereda; sin --web, el que escribe va sin búsqueda", async () => {
  const s = sandbox();
  const aux = path.join(s.raiz, "aux");
  mkdirSync(aux, { recursive: true });
  mkdirSync(path.join(s.raiz, "shim"), { recursive: true });
  const facturas = path.join(s.env.HOME!, ".claude", "skills", "facturas");
  mkdirSync(facturas, { recursive: true });
  writeFileSync(path.join(facturas, "SKILL.md"), "---\nname: facturas\ndescription: Armar facturas\n---\n");
  const log = path.join(s.raiz, "claude-argv.jsonl");
  writeFileSync(path.join(aux, "guion.json"), JSON.stringify([{ json: { type: "result", subtype: "success", is_error: false, result: "RESULTADO: listo.\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: nada", session_id: "@SID@", num_turns: 3, duration_ms: 1000, total_cost_usd: 0.1 } }]));
  const shim = path.join(s.raiz, "shim", "claude");
  writeFileSync(shim, `#!/bin/sh\nGUION_DIR='${aux}' GUION_PROY='${s.proyecto}' exec "${process.execPath}" "${GUION}" "$@"\n`);
  chmodSync(shim, 0o755);
  const env: Env = { ...s.env, PATH: `${path.join(s.raiz, "shim")}${path.delimiter}${s.env.PATH ?? ""}`, TRAMA_FALSO_LOG: log, PA_RAM_MIN_MB: "0" };
  const BRIEF = "Objetivo: arreglar a.ts\nArchivos: a.ts\nListo cuando: pasa el test\nCómo verificar: npm test\nNo tocar: b.ts";
  const dir = path.join(s.estado, "demo");
  const ids = () => readdirSync(dir).filter((f) => f.endsWith(".corrida")).map((f) => f.replace(/\.corrida$/, ""));
  const correr = async (n: number, ...a: string[]) => {
    const antes = existsSync(dir) ? ids() : [];
    const io = captura();
    assert.equal(await main(["demo", "--sin-jefe", "-m", "claude-sonnet-5-5", ...a], { ...env, PA_TS: `20261101-13000${n}-${n}` }, io, { ...depsReales, reparto: () => repartoFalso() }), 0, io.e);
    const id = ids().find((i) => !antes.includes(i))!;
    const { args } = JSON.parse(readFileSync(log, "utf8").trim().split("\n").at(-1)!) as { args: string[] };
    return { id, args, hilo: readFileSync(path.join(dir, `${id}.hilo`), "utf8"), apagadas: args[args.indexOf("--disallowedTools") + 1]!.split(",") };
  };
  const sin = await correr(1, BRIEF);
  assert.ok(sin.apagadas.includes("WebSearch"));
  assert.doesNotMatch(sin.hilo, /^(web|skills)=/m);

  const uno = await correr(2, "--web", `${BRIEF}\nUsá la skill facturas.`);
  assert.ok(!uno.apagadas.includes("WebSearch") && !uno.apagadas.includes("WebFetch"));
  assert.match(uno.hilo, /^web=1$/m);
  assert.match(uno.hilo, /^skills=facturas$/m);
  const rt = /^ruta_trabajo=(.*)$/m.exec(readFileSync(path.join(dir, `${uno.id}.corrida`), "utf8"))![1]!;
  const sid = readFileSync(path.join(dir, `${uno.id}.sid`), "utf8").trim();
  mkdirSync(path.join(s.proj, escapar(rt)), { recursive: true });
  writeFileSync(path.join(s.proj, escapar(rt), `${sid}.jsonl`), `${TRANSCRIPT}\n`);

  const dos = await correr(3, "--seguir", "--id", uno.id, "Cerrá lo que falta.");
  assert.ok(dos.args.includes("--resume"), "retoma la sesión");
  assert.ok(!dos.apagadas.includes("WebSearch"), "hereda la web");
  assert.match(dos.hilo, /^web=1$/m);
  assert.ok(!dos.args.includes("--disable-slash-commands"), "hereda la skill");
  assert.match(dos.hilo, /^skills=facturas$/m);
});

test("--seguir-con: corta «Cómo verificar» antes del resumen de lo hecho y nunca toma comandos del texto del worker", async () => {
  // Caso 1: «Cómo verificar» del original es prosa sin comando y el transcript corrió verificaciones (## Verificaciones que corrió).
  const s = sandbox();
  corridaVieja(s);
  const originalProsa = "Objetivo: pulir el panel.\nCómo verificar: abrir la app y confirmar a ojo que no se corte el título.";
  const tr = [
    linea("user", originalProsa),
    linea("assistant", [{ type: "tool_use", id: "b1", name: "Bash", input: { command: "npm run test-del-worker -- --solo" } }]),
    linea("assistant", [{ type: "text", text: "Falta: ajustar el margen." }]),
  ].join("\n");
  writeFileSync(path.join(s.proj, escapar(s.proyecto), `${SID}.jsonl`), `${tr}\n`);

  const r1 = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID, "Terminá el margen."], s.env);
  assert.equal(r1.rc, 0, r1.e);
  const t1 = r1.l?.tarea ?? "";
  assert.ok(t1.includes(originalProsa), "conserva el original entero");
  assert.equal(comandoDelBrief(t1), null, `no debe tomar el comando de «Verificaciones que corrió»: ${comandoDelBrief(t1)}`);

  // Caso 2: el original no trae «Cómo verificar», pero el texto del worker en ## Estado sí incluye una línea «Cómo verificar: …».
  const s2 = sandbox();
  corridaVieja(s2);
  const tr2 = [
    linea("user", "Objetivo: corregir a.ts sin sección de verificación."),
    linea("assistant", [{ type: "text", text: "Avancé con el cambio.\nCómo verificar: echo inventado-por-el-worker\nFalta: cerrar." }]),
  ].join("\n");
  writeFileSync(path.join(s2.proj, escapar(s2.proyecto), `${SID}.jsonl`), `${tr2}\n`);
  const r2 = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID], s2.env);
  assert.equal(r2.rc, 0, r2.e);
  assert.equal(comandoDelBrief(r2.l?.tarea ?? ""), null, "no debe tomar «Cómo verificar» escrito por el worker");

  // Caso 3: si el original sí trae un comando verificable, se sigue tomando ése y no el del transcript.
  const s3 = sandbox();
  corridaVieja(s3);
  const tr3 = [
    linea("user", "Objetivo: corregir a.ts.\nCómo verificar: npm test"),
    linea("assistant", [{ type: "tool_use", id: "b2", name: "Bash", input: { command: "npm run otra-verificacion" } }]),
    linea("assistant", [{ type: "text", text: "Falta: cerrar." }]),
  ].join("\n");
  writeFileSync(path.join(s3.proj, escapar(s3.proyecto), `${SID}.jsonl`), `${tr3}\n`);
  const r3 = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID], s3.env);
  assert.equal(r3.rc, 0, r3.e);
  assert.equal(comandoDelBrief(r3.l?.tarea ?? ""), "npm test");
});

testPosix("--seguir-con en cadena (segundo traspaso): guarda el encargo original aparte (0600) y no arrastra el traspaso anterior en Objetivo", async () => {
  const s = sandbox();
  const aux = path.join(s.raiz, "aux");
  mkdirSync(aux, { recursive: true });
  mkdirSync(path.join(s.raiz, "shim"), { recursive: true });
  const log = path.join(s.raiz, "claude-argv.jsonl");
  const respuesta = (result: string) => ({ json: { type: "result", subtype: "success", is_error: false, result, session_id: "@SID@", num_turns: 3, duration_ms: 1000, total_cost_usd: 0.1 } });
  writeFileSync(
    path.join(aux, "guion.json"),
    JSON.stringify([
      respuesta("RESULTADO: primera parte.\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: falta el paso 2"),
      respuesta("RESULTADO: segunda parte.\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: falta el paso 3"),
      respuesta("RESULTADO: tercera parte.\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: nada"),
    ]),
  );
  const shim = path.join(s.raiz, "shim", "claude");
  writeFileSync(shim, `#!/bin/sh\nGUION_DIR='${aux}' GUION_PROY='${s.proyecto}' exec "${process.execPath}" "${GUION}" "$@"\n`);
  chmodSync(shim, 0o755);
  const env: Env = { ...s.env, PATH: `${path.join(s.raiz, "shim")}${path.delimiter}${s.env.PATH ?? ""}`, TRAMA_FALSO_LOG: log, PA_RAM_MIN_MB: "0" };
  const ORIGINAL = "Objetivo: arreglar a.ts en tres pasos.\nArchivos: a.ts\nListo cuando: pasa el test\nCómo verificar: npm test\nNo tocar: b.ts";
  const dir = path.join(s.estado, "demo");
  const promptDeLlamada = (i: number) => {
    const { args } = JSON.parse(readFileSync(log, "utf8").trim().split("\n")[i]!) as { args: string[] };
    return args[args.indexOf("-p") + 1] ?? "";
  };

  // Corrida 1: encargo original
  const io1 = captura();
  assert.equal(await main(["demo", "--sin-jefe", "-m", "claude-sonnet-5-5", ORIGINAL], { ...env, PA_TS: "20261101-150000-1" }, io1, { ...depsReales, reparto: () => repartoFalso() }), 0, io1.e);
  const id1 = "20261101-150000-1";
  const rt1 = readFileSync(path.join(dir, `${id1}.corrida`), "utf8").split("\n").find((l) => l.startsWith("ruta_trabajo="))!.slice("ruta_trabajo=".length);
  const sid1 = readFileSync(path.join(dir, `${id1}.sid`), "utf8").trim();
  mkdirSync(path.join(s.proj, escapar(rt1)), { recursive: true });
  writeFileSync(
    path.join(s.proj, escapar(rt1), `${sid1}.jsonl`),
    [
      linea("user", ORIGINAL),
      linea("assistant", [{ type: "tool_use", id: "t1", name: "Edit", input: { file_path: "/x/a.ts" } }]),
      linea("assistant", [{ type: "text", text: "Falta: el paso 2 de la corrida uno." }]),
    ].join("\n") + "\n",
  );

  // Corrida 2: primer traspaso
  const io2 = captura();
  assert.equal(
    await main(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", id1, "Hacé el paso 2."], { ...env, PA_TS: "20261101-150000-2" }, io2, { ...depsReales, reparto: () => repartoFalso() }),
    0,
    io2.e,
  );
  const id2 = "20261101-150000-2";
  const orig1 = path.join(dir, `${id1}.original`);
  const orig2 = path.join(dir, `${id2}.original`);
  assert.ok(existsSync(orig1), "guarda el encargo original aparte en la primera corrida");
  assert.ok(existsSync(orig2), "propaga el encargo original a la corrida del traspaso");
  assert.equal(readFileSync(orig1, "utf8"), ORIGINAL);
  assert.equal(statSync(orig1).mode & 0o077, 0, "permisos cerrados (0600) en .original");
  assert.equal(statSync(orig2).mode & 0o077, 0, "permisos cerrados (0600) en .original de la corrida seguida");

  // El transcript de la corrida 2 arranca con el traspaso entero de la corrida 1
  const sid2 = readFileSync(path.join(dir, `${id2}.sid`), "utf8").trim();
  const tarea2 = promptDeLlamada(1);
  writeFileSync(
    path.join(s.proj, escapar(rt1), `${sid2}.jsonl`),
    [
      linea("user", tarea2),
      linea("assistant", [{ type: "tool_use", id: "t2", name: "Edit", input: { file_path: "/x/c.ts" } }]),
      linea("assistant", [{ type: "text", text: "Falta: el paso 3 final." }]),
    ].join("\n") + "\n",
  );

  // Corrida 3: segundo traspaso
  const io3 = captura();
  assert.equal(
    await main(["demo", "--sin-jefe", "--seguir-con", "claude-sonnet-5-5", "--id", id2, "Cerrá con el paso 3."], { ...env, PA_TS: "20261101-150000-3" }, io3, { ...depsReales, reparto: () => repartoFalso() }),
    0,
    io3.e,
  );
  const tarea3 = promptDeLlamada(2);
  assert.ok(tarea3.includes(ORIGINAL), "el segundo traspaso conserva el encargo original entero");
  assert.equal((tarea3.match(/^# Traspaso:/gm) ?? []).length, 1, "no anida el traspaso anterior dentro de Objetivo");
  assert.ok(!tarea3.includes("el paso 2 de la corrida uno"), "no arrastra el «Qué sigue» viejo del traspaso anterior");
  assert.ok(tarea3.includes("/x/c.ts"), "incluye lo que tocó la corrida 2");
  assert.ok(tarea3.includes("Falta: el paso 3 final."), "incluye el nuevo «Qué sigue» de la corrida 2");
  assert.ok(tarea3.includes("Cerrá con el paso 3."), "incluye el pedido nuevo");
});

testPosix("--seguir en caché frío: avisa por stderr cuando el resumen de lo hecho se recorta", async () => {
  const s = sandbox();
  const aux = path.join(s.raiz, "aux");
  mkdirSync(aux, { recursive: true });
  mkdirSync(path.join(s.raiz, "shim"), { recursive: true });
  const log = path.join(s.raiz, "claude-argv.jsonl");
  const respuesta = (result: string) => ({ json: { type: "result", subtype: "success", is_error: false, result, session_id: "@SID@", num_turns: 3, duration_ms: 1000, total_cost_usd: 0.1 } });
  writeFileSync(path.join(aux, "guion.json"), JSON.stringify([respuesta("RESULTADO: uno.\nSIGUE: seguir"), respuesta("RESULTADO: dos.\nSIGUE: nada")]));
  const shim = path.join(s.raiz, "shim", "claude");
  writeFileSync(shim, `#!/bin/sh\nGUION_DIR='${aux}' GUION_PROY='${s.proyecto}' exec "${process.execPath}" "${GUION}" "$@"\n`);
  chmodSync(shim, 0o755);
  const env: Env = { ...s.env, PATH: `${path.join(s.raiz, "shim")}${path.delimiter}${s.env.PATH ?? ""}`, TRAMA_FALSO_LOG: log, PA_RAM_MIN_MB: "0" };
  const dir = path.join(s.estado, "demo");

  const io1 = captura();
  assert.equal(await main(["demo", "--sin-jefe", "-m", "claude-sonnet-5-5", "Objetivo: arreglar a.ts\nCómo verificar: npm test"], { ...env, PA_TS: "20261101-160000-1" }, io1, { ...depsReales, reparto: () => repartoFalso() }), 0, io1.e);
  const id1 = "20261101-160000-1";
  const rt1 = readFileSync(path.join(dir, `${id1}.corrida`), "utf8").split("\n").find((l) => l.startsWith("ruta_trabajo="))!.slice("ruta_trabajo=".length);
  const sid1 = readFileSync(path.join(dir, `${id1}.sid`), "utf8").trim();
  const transcript = path.join(s.proj, escapar(rt1), `${sid1}.jsonl`);
  mkdirSync(path.dirname(transcript), { recursive: true });
  const muchos = [
    linea("user", "Objetivo: arreglar a.ts\nCómo verificar: npm test"),
    ...Array.from({ length: 120 }, (_, i) => linea("assistant", [{ type: "tool_use", id: `e${i}`, name: "Edit", input: { file_path: `/repo/src/${"carpeta-muy-larga/".repeat(8)}archivo-${i}.ts` } }])),
    linea("assistant", [{ type: "text", text: `${"estado-largo ".repeat(700)}\nFalta: cerrar.` }]),
  ].join("\n");
  writeFileSync(transcript, `${muchos}\n`);
  const vieja = new Date(Date.now() - 3 * 3600 * 1000);
  utimesSync(transcript, vieja, vieja);

  const io2 = captura();
  assert.equal(await main(["demo", "--sin-jefe", "--seguir", "--id", id1, "Terminá el cierre."], { ...env, PA_TS: "20261101-160000-2" }, io2, { ...depsReales, reparto: () => repartoFalso() }), 0, io2.e);
  assert.match(io2.e, /caché frío/);
  assert.match(io2.e, /se recortó el resumen de lo hecho/, "stderr tiene que avisar el recorte también en caché frío");
});

test("encargo que supera el tope de argumentos del sistema: no lanza claude ni cae en «murió antes de tomar el lock», y dice medida, tope y qué hacer", async () => {
  const s = sandbox();
  const claudeOk = path.join(s.raiz, process.platform === "win32" ? "claude.cmd" : "claude");
  writeFileSync(claudeOk, process.platform === "win32" ? "@echo 9.9.9\r\n" : "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 });
  let ejecuto = 0;
  const marcaFork = path.join(s.raiz, "fork.txt");
  const depsSpy: Deps = {
    reparto: () => repartoFalso(),
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: {
      lanzar: lanzarProyecto({
        claude: claudeOk,
        ejecutar: async () => {
          ejecuto++;
          return 0;
        },
        comandoAsync: [process.execPath, "-e", `require("fs").writeFileSync(${JSON.stringify(marcaFork)},"1")`],
      }),
    },
  };
  // Más de 128 KB (supera tanto el tope por argumento de Linux como el de línea de Windows)
  const enorme = `Objetivo: revisar todo.\n${"detalle largo de prueba ".repeat(6_000)}`;

  // Primer plano con Claude: corta con 2 antes de lanzar el modelo
  const ioFg = captura();
  const rcFg = await main(["demo", "--sin-jefe", "--tipo", "codigo-acotado", "-m", "claude-sonnet-5-5", enorme], { ...s.env, PA_RAM_MIN_MB: "0" }, ioFg, depsSpy);
  assert.equal(rcFg, 2, ioFg.e);
  assert.equal(ejecuto, 0, "no debe lanzar el modelo");
  assert.match(ioFg.e, /supera el tope/, ioFg.e);
  assert.match(ioFg.e, /archivo|acort/i, ioFg.e);

  // --async con Claude: corta con 2 en el padre antes de forkar (nunca «murió antes de tomar el lock»)
  const ioAsync = captura();
  const rcAsync = await main(["demo", "--sin-jefe", "--tipo", "codigo-acotado", "--async", "-m", "claude-sonnet-5-5", enorme], { ...s.env, PA_RAM_MIN_MB: "0" }, ioAsync, depsSpy);
  assert.equal(rcAsync, 2, ioAsync.e);
  assert.equal(ejecuto, 0, "no debe lanzar el modelo");
  assert.equal(existsSync(marcaFork), false, "no debe forkar el hijo --async");
  assert.doesNotMatch(ioAsync.e, /murió antes de tomar el lock/, ioAsync.e);
  assert.match(ioAsync.e, /supera el tope/, ioAsync.e);
  assert.match(ioAsync.e, /archivo|acort/i, ioAsync.e);
});

testPosix("--async con encargo largo para motor sin límite de argv (agy): pasa la tarea por archivo cerrado (0600) y el hijo la borra al leerla", async () => {
  const s = sandbox();
  const grande = `Objetivo: encargo grande para agy.\n${"detalle largo de prueba ".repeat(6_500)}\nFIN-GRANDE`;
  assert.ok(Buffer.byteLength(grande, "utf8") > 128 * 1024, "supera los 128 KB de Linux");
  const dir = path.join(s.estado, "demo");
  const visto = path.join(s.raiz, "visto-hijo.json");
  // El hijo falso inspecciona sus args, el archivo de tarea y sus permisos, y marca .listo
  const cuerpoHijo = `
    const fs = require("fs"), path = require("path");
    const f = process.env.PA_TAREA_ARCHIVO || "";
    const st = f && fs.existsSync(f) ? fs.statSync(f).mode & 0o777 : -1;
    const texto = f && fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "";
    fs.writeFileSync(${JSON.stringify(visto)}, JSON.stringify({ argv: process.argv.slice(1), archivo: f, modo: st, largo: texto.length, fin: texto.endsWith("FIN-GRANDE") }));
    fs.writeFileSync(path.join(${JSON.stringify(dir)}, process.env.PA_TS + ".listo"), "salida=\\nrc=0\\nsid=\\n");
  `;
  const io = captura();
  const rc = await main(
    ["demo", "--sin-jefe", "--tipo", "codigo-acotado", "--async", "-m", "gemini-4-neon-high", grande],
    { ...s.env, PA_RAM_MIN_MB: "0" },
    io,
    {
      reparto: () => repartoFalso(),
      motores: { chequearGemini: async () => "", chequearCodex: async () => "", chequearGrok: async () => "", chequearDsh: async () => "", estadoLocal: async () => "" },
      proyecto: { lanzar: lanzarProyecto({ comandoAsync: [process.execPath, "-e", cuerpoHijo] }) },
    },
  );
  assert.equal(rc, 0, io.e);
  const info = JSON.parse(readFileSync(visto, "utf8")) as { argv: string[]; archivo: string; modo: number; largo: number; fin: boolean };
  assert.ok(info.archivo.endsWith(".tarea"), `tiene que pasar la tarea por archivo .tarea, recibió: ${info.archivo}`);
  assert.equal(info.modo & 0o077, 0, `permisos cerrados (0600), dio ${info.modo.toString(8)}`);
  assert.equal(info.largo, grande.length);
  assert.equal(info.fin, true);
  assert.ok(info.argv.every((a) => Buffer.byteLength(a, "utf8") < 4096), "ningún argumento del hijo lleva la tarea larga");

  // Ahora corremos `main` como el hijo real con PA_ASYNC=1 y PA_TAREA_ARCHIVO: lee la tarea entera y borra el archivo
  const ts = path.basename(info.archivo, ".tarea");
  assert.equal(existsSync(info.archivo), true, "el archivo todavía existe antes de que lo lea el hijo real");
  let tareaRecibida = "";
  const ioHijo = captura();
  const rcHijo = await main(
    info.argv,
    { ...s.env, PA_ASYNC: "1", PA_TS: ts, PA_TAREA_ARCHIVO: info.archivo },
    ioHijo,
    {
      reparto: () => repartoFalso(),
      motores: { chequearGemini: async () => "", chequearCodex: async () => "", chequearGrok: async () => "", chequearDsh: async () => "", estadoLocal: async () => "" },
      proyecto: {
        lanzar: (l) => {
          tareaRecibida = l.tarea;
          return 0;
        },
      },
    },
  );
  assert.equal(rcHijo, 0, ioHijo.e);
  assert.equal(tareaRecibida, grande, "el hijo recibe la tarea entera");
  assert.equal(existsSync(info.archivo), false, "el archivo de tarea se borra al leerlo");
});

test("--seguir-con en cadena sin transcript (motores sin sesión de claude) y corrida vieja sin .original", async () => {
  const s = sandbox();
  const dir = corridaVieja(s, { conTranscript: false });
  const orig = "Objetivo: corregir módulo sin transcript. Cómo verificar: npm test";
  writeFileSync(path.join(dir, `${ID}.hilo`), `tarea=${orig}\nmodelo=codex:gpt-6.1-terra-medium\neffort=-\nproyecto=demo\nrama=pa/demo/${ID}\n`);
  writeFileSync(path.join(dir, `${ID}.json`), JSON.stringify({ result: "RESULTADO: parte 1.\nSIGUE: falta parte 2." }));

  // Primer traspaso sobre corrida vieja (sin .original previo): funciona igual y guarda .original
  const r1 = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID, "Hacé parte 2."], s.env);
  assert.equal(r1.rc, 0, r1.e);
  assert.ok((r1.l?.tarea ?? "").includes(orig));
  assert.ok(existsSync(path.join(dir, `${ID}.original`)));

  // Segundo traspaso desde una corrida sin transcript cuya .hilo tiene el traspaso 1 en `tarea=` y `origen=ID`
  const ID2 = "20261101-120500-4243";
  writeFileSync(path.join(dir, `${ID2}.corrida`), `ruta_trabajo=${s.proyecto}\nrama=pa/demo/${ID}\nbase=abc\nproyecto=demo\norigen=${ID}\nleer=0\npuesto=1\n`);
  writeFileSync(path.join(dir, `${ID2}.hilo`), `tarea=${(r1.l?.tarea ?? "").replace(/\n/g, " ")}\nmodelo=claude-haiku-5-5\neffort=high\nproyecto=demo\nrama=pa/demo/${ID}\norigen=${ID}\n`);
  writeFileSync(path.join(dir, `${ID2}.json`), JSON.stringify({ result: "RESULTADO: parte 2.\nSIGUE: falta cierre." }));

  const r2 = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-sonnet-5-5", "--id", ID2, "Cerrá."], s.env);
  assert.equal(r2.rc, 0, r2.e);
  const t2 = r2.l?.tarea ?? "";
  assert.ok(t2.includes(orig), "reutiliza el encargo original guardado en el origen");
  assert.equal((t2.match(/^# Traspaso:/gm) ?? []).length, 1, "no anida el traspaso anterior");
  assert.ok(!t2.includes("falta parte 2."), "no arrastra el «Qué sigue» viejo");
  assert.ok(t2.includes("falta cierre."), "toma el nuevo «Qué sigue» de la corrida 2");
});

test("tope de argumentos inyectado: corta antes de lanzar claude incluso si el encargo solo crecía tras el traspaso", async () => {
  const s = sandbox();
  const claudeOk = path.join(s.raiz, process.platform === "win32" ? "claude.cmd" : "claude");
  writeFileSync(claudeOk, process.platform === "win32" ? "@echo 9.9.9\r\n" : "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 });
  let ejecuto = 0;
  const io = captura();
  const rc = await main(
    ["demo", "--sin-jefe", "--tipo", "codigo-acotado", "-m", "claude-sonnet-5-5", "Objetivo: probar tope inyectado.\nCómo verificar: npm test"],
    { ...s.env, PA_RAM_MIN_MB: "0" },
    io,
    {
      reparto: () => repartoFalso(),
      claudeConSesion: () => true,
      esEjecutable: () => true,
      proyecto: {
        lanzar: lanzarProyecto({
          claude: claudeOk,
          topeArgs: 500,
          ejecutar: async () => {
            ejecuto++;
            return 0;
          },
        }),
      },
    },
  );
  assert.equal(rc, 2, io.e);
  assert.equal(ejecuto, 0, "no lanza ningún modelo");
  assert.match(io.e, /supera el tope/, io.e);
  assert.match(io.e, /500/, io.e);
});

test("secretoDelResumen: un ollama `…-cloud` (también por alias) no recibe un resumen con secreto; los locales sí", () => {
  const conSecreto = `Seguí con esto: token abc123${"x".repeat(40)}`;
  assert.notEqual(secretoEn(conSecreto), "", "el texto de prueba tiene que traer un secreto");
  assert.equal(secretoDelResumen("ollama", "ollama:qwen3", conSecreto), "", "un ollama local corre en la máquina");
  assert.equal(secretoDelResumen("dsh", "dsh:ollama/qwen3", conSecreto), "", "un dsh:ollama local corre en la máquina");
  assert.notEqual(secretoDelResumen("ollama", "ollama:gpt-oss:120b-cloud", conSecreto), "", "un ollama …-cloud corre afuera");
  assert.notEqual(secretoDelResumen("dsh", "dsh:ollama/gpt-oss:120b-cloud", conSecreto), "", "un dsh:ollama …-cloud corre afuera");
  assert.notEqual(secretoDelResumen("ollama", "ollama:rapido", conSecreto, "gpt-oss:120b-cloud"), "", "un alias que resuelve a …-cloud corre afuera");
  assert.equal(secretoDelResumen("ollama", "ollama:gpt-oss:120b-cloud", "sin nada privado"), "");
  assert.equal(secretoDelResumen("claude", "claude-opus-5-5", conSecreto), "");
});

test("--seguir-con: si el pedido extra trae su propio «Cómo verificar:», gana ése y no el del original", async () => {
  const s = sandbox();
  const dir = corridaVieja(s);
  writeFileSync(path.join(dir, `${ID}.original`), "Objetivo: arreglar a.ts.\nCómo verificar: `npm test`", { mode: 0o600 });
  const r = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID, "Sumá el caso vacío.\nCómo verificar: `npx tsc --noEmit`"], s.env);
  assert.equal(r.rc, 0, r.e);
  const t = r.l?.tarea ?? "";
  assert.ok(t.includes("arreglar a.ts"), "el original sigue entero");
  assert.equal(comandoDelBrief(t), "npx tsc --noEmit");
  // Sin «Cómo verificar» en el pedido extra, sigue mandando el del original.
  const r2 = await pa(["demo", "--sin-jefe", "--seguir-con", "claude-haiku-5-5", "--id", ID, "Sumá el caso vacío."], s.env);
  assert.equal(comandoDelBrief(r2.l?.tarea ?? ""), "npm test");
});

/** Un `claude` con guion que siempre contesta lo mismo, para encadenar corridas de verdad. */
function cadena() {
  const s = sandbox();
  const aux = path.join(s.raiz, "aux");
  mkdirSync(aux, { recursive: true });
  mkdirSync(path.join(s.raiz, "shim"), { recursive: true });
  const log = path.join(s.raiz, "claude-argv.jsonl");
  writeFileSync(path.join(aux, "guion.json"), JSON.stringify([{ json: { type: "result", subtype: "success", is_error: false, result: "RESULTADO: parte.\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: sigue", session_id: "@SID@", num_turns: 3, duration_ms: 1000, total_cost_usd: 0.1 } }]));
  const shim = path.join(s.raiz, "shim", "claude");
  writeFileSync(shim, `#!/bin/sh\nGUION_DIR='${aux}' GUION_PROY='${s.proyecto}' exec "${process.execPath}" "${GUION}" "$@"\n`);
  chmodSync(shim, 0o755);
  const env: Env = { ...s.env, PATH: `${path.join(s.raiz, "shim")}${path.delimiter}${s.env.PATH ?? ""}`, TRAMA_FALSO_LOG: log, PA_RAM_MIN_MB: "0" };
  const dir = path.join(s.estado, "demo");
  const ids = () => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".corrida")).map((f) => f.replace(/\.corrida$/, "")) : []);
  let n = 0;
  const correr = async (...a: string[]) => {
    n++;
    const antes = ids();
    const io = captura();
    assert.equal(await main(["demo", "--sin-jefe", ...a], { ...env, PA_TS: `20261101-14000${n}-${n}` }, io, { ...depsReales, reparto: () => repartoFalso() }), 0, io.e);
    const id = ids().find((i) => !antes.includes(i))!;
    const { args } = JSON.parse(readFileSync(log, "utf8").trim().split("\n").at(-1)!) as { args: string[] };
    return { id, prompt: args[args.indexOf("-p") + 1]! };
  };
  /** El transcript que el claude falso no escribe: el prompt con que arrancó y lo que le mandaron mientras corría. */
  const transcript = (c: { id: string; prompt: string }, ...mandados: string[]) => {
    const sid = readFileSync(path.join(dir, `${c.id}.sid`), "utf8").trim();
    const rt = /^ruta_trabajo=(.*)$/m.exec(readFileSync(path.join(dir, `${c.id}.corrida`), "utf8"))![1]!;
    mkdirSync(path.join(s.proj, escapar(rt)), { recursive: true });
    const ls = [linea("user", c.prompt), linea("assistant", [{ type: "text", text: "Falta: seguir." }]), ...mandados.map((m) => linea("user", m))];
    writeFileSync(path.join(s.proj, escapar(rt), `${sid}.jsonl`), `${ls.join("\n")}\n`);
  };
  return { s, dir, correr, transcript };
}

const veces = (texto: string, parte: string) => texto.split(parte).length - 1;
const largo = (marca: string) => `${marca}: ${"palabra ".repeat(60)}FIN-${marca}`;
const ENCARGO = "Objetivo: arreglar a.ts\nArchivos: a.ts\nListo cuando: pasa el test\nCómo verificar: npm test\nNo tocar: b.ts";

testPosix("cadena de tres corridas con transcript: cada pedido llega entero y una sola vez a la tercera", async () => {
  const c = cadena();
  const [m1, m2, m3, m4, x] = ["M1", "M2", "M3", "M4", "EXTRA"].map(largo) as [string, string, string, string, string];
  const a = await c.correr("-m", "claude-sonnet-5-5", ENCARGO);
  c.transcript(a, m1, m2);
  const b = await c.correr("--seguir-con", "claude-haiku-5-5", "--id", a.id, x);
  c.transcript(b, m3, m4);
  const t = (await c.correr("--seguir-con", "claude-sonnet-5-5", "--id", b.id)).prompt;
  assert.ok(t.includes(ENCARGO), "el encargo original, entero");
  for (const p of [m1, m2, x, m3, m4]) assert.equal(veces(t, p), 1, `${p.slice(0, 6)}: entero y una vez`);
  const orden = [m1, m2, x, m3, m4].map((p) => t.indexOf(p));
  assert.deepEqual(orden, [...orden].sort((p, q) => p - q), "en orden");
  assert.equal(statSync(path.join(c.dir, `${b.id}.pedidos`)).mode & 0o077, 0);
  assert.equal(comandoDelBrief(t), "npm test");
});

testPosix("cadena de tres corridas sin transcript: el pedido extra de la segunda llega a la tercera", async () => {
  const c = cadena();
  const [x, y] = ["EXTRA-B", "EXTRA-C"].map(largo) as [string, string];
  const a = await c.correr("-m", "claude-sonnet-5-5", ENCARGO);
  const b = await c.correr("--seguir-con", "claude-haiku-5-5", "--id", a.id, x);
  const t = (await c.correr("--seguir-con", "claude-sonnet-5-5", "--id", b.id, y)).prompt;
  assert.equal(veces(t, x), 1);
  assert.equal(veces(t, y), 1);
});

testPosix("un --seguir en la misma sesión no duplica su pedido en el traspaso siguiente", async () => {
  const c = cadena();
  const [m1, x] = ["M1", "SEGUIR"].map(largo) as [string, string];
  const a = await c.correr("-m", "claude-sonnet-5-5", ENCARGO);
  c.transcript(a, m1);
  const b = await c.correr("--seguir", "-m", "claude-sonnet-5-5", x);
  const sidA = readFileSync(path.join(c.dir, `${a.id}.sid`), "utf8").trim();
  assert.equal(readFileSync(path.join(c.dir, `${b.id}.sid`), "utf8").trim(), sidA, "caché caliente: misma sesión");
  c.transcript({ id: b.id, prompt: a.prompt }, m1, b.prompt);
  const t = (await c.correr("--seguir-con", "claude-haiku-5-5", "--id", b.id)).prompt;
  assert.equal(veces(t, m1), 1);
  assert.equal(veces(t, x), 1);
});

testPosix("dos --seguir en caché frío: la tercera corrida recibe entero el pedido de la segunda y el suyo", async () => {
  const c = cadena();
  const [m1, x, y] = ["M1", "FRIO-B", "FRIO-C"].map(largo) as [string, string, string];
  const a = await c.correr("-m", "claude-sonnet-5-5", ENCARGO);
  c.transcript(a, m1);
  /** La sesión de esa corrida queda de hace una hora. */
  const enfriar = (id: string) => {
    const viejo = new Date(Date.now() - 3_600_000);
    const sidF = path.join(c.dir, `${id}.sid`);
    const sid = readFileSync(sidF, "utf8").trim();
    utimesSync(sidF, viejo, viejo);
    for (const d of readdirSync(c.s.proj)) {
      const t = path.join(c.s.proj, d, `${sid}.jsonl`);
      if (existsSync(t)) utimesSync(t, viejo, viejo);
    }
  };
  enfriar(a.id);
  const b = await c.correr("--seguir", "--id", a.id, "-m", "claude-sonnet-5-5", x);
  assert.match(b.prompt, /^# Traspaso/, "caché frío: va el traspaso");
  c.transcript(b);
  enfriar(b.id);
  const t = (await c.correr("--seguir", "--id", b.id, "-m", "claude-sonnet-5-5", y)).prompt;
  assert.match(t, /^# Traspaso/);
  for (const p of [m1, x, y]) assert.equal(veces(t, p), 1, p.slice(0, 8));
});

testPosix("sin transcript el encargo de varios renglones vuelve con sus renglones y pa reconoce «Cómo verificar»", async () => {
  const c = cadena();
  const a = await c.correr("-m", "claude-sonnet-5-5", ENCARGO);
  const f = path.join(c.dir, `${a.id}.original`);
  assert.equal(readFileSync(f, "utf8"), ENCARGO, "lo que escribió el jefe, sin ficha ni bloque");
  assert.equal(statSync(f).mode & 0o077, 0);
  const t = (await c.correr("--seguir-con", "claude-haiku-5-5", "--id", a.id)).prompt;
  assert.ok(t.includes(ENCARGO));
  assert.equal(comandoDelBrief(t), "npm test");
});

test("el hijo de --async recibe la lista de pedidos por archivo y lo borra al leerlo", async () => {
  const s = sandbox();
  const dir = corridaVieja(s);
  const ts = "20261101-150000-1";
  const f = path.join(dir, `${ts}.pedidos-async`);
  writeFileSync(f, JSON.stringify(["uno", "dos\ntres"]));
  const r = await pa(["demo", "--sin-jefe", "-m", "claude-haiku-5-5", "--", "tarea"], { ...s.env, PA_ASYNC: "1", PA_TS: ts, PA_PEDIDOS_ARCHIVO: f });
  assert.equal(r.rc, 0, r.e);
  assert.deepEqual(r.l?.pedidos, ["uno", "dos\ntres"]);
  assert.ok(!existsSync(f));
});

test("--seguir-con: un alias local que lleva a un ollama …-cloud no recibe secretos", async () => {
  const s = sandbox();
  const dir = corridaVieja(s, { conTranscript: false });
  writeFileSync(path.join(dir, `${ID}.json`), JSON.stringify({ result: "La clave es sk-FICTICIA1234567890 y falta el test." }));
  const modelos = path.join(s.raiz, "modelos.json");
  writeFileSync(modelos, JSON.stringify({ version: 1, locales: [{ id: "ollama:mio", url: "http://127.0.0.1:11434", modelo: "qwen3-coder:480b-cloud" }] }));
  const motores = { chequearGemini: async () => "", chequearCodex: async () => "", chequearDsh: async () => "", estadoLocal: async () => "ok" };
  const r = await pa(["demo", "--sin-jefe", "--seguir-con", "ollama:mio", "--id", ID], { ...s.env, TRAMA_MODELOS: modelos }, { motores });
  assert.equal(r.rc, 96, r.e);
  assert.equal(r.l, null, "no lanza");
});

test("juntarPedidos: un pedido que volvió con la nota de tarea empezada no se repite", () => {
  const empezada = "Sumá el test.\n\n---\nESTA TAREA YA ESTÁ EMPEZADA. La hacía claude-opus-5-6, que se cortó por cupo.\n\nCommits hechos:\nabc1234 viejo";
  assert.deepEqual(juntarPedidos(["Sumá el test."], ["Sumá el test.", empezada, "Otra cosa"]), ["Sumá el test.", "Otra cosa"]);
});
