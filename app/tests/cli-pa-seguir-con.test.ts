// `pa <proyecto> --seguir-con <modelo> --id <id>` (electron/cli/pa/seguir-con.ts): la misma conversación de una corrida con otro
// modelo. Primero el parseo y el armado de la tarea con el reparto y el lanzamiento falsos; después el recorrido entero con el
// `claude` con guion (tests/paridad/claude-guion.mjs): una corrida de verdad en un worktree y su --seguir-con, que tiene que caer en
// el mismo puesto y la misma rama, con sesión limpia, el modelo elegido y el resumen de la anterior como tarea.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { testPosix } from "./plataforma.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import type { Env, Io } from "../electron/cli/pa/entorno.ts";
import { escapar } from "../electron/cli/pa/lanzar.ts";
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
  assert.match(texto, /Arreglá a\.ts del proyecto demo/, "lleva el pedido original de la sesión fría");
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
