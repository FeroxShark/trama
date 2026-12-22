// Los transcripts comprimidos de los workers viejos (electron/transcript-zst.ts) y `pa --comprimir` (cli/pa/comprimir.ts): que ocupen menos, que
// todo lo que los lee diga exactamente lo mismo antes y después, que no entre ninguno que no deba, y que un corte de luz en cualquier paso no
// pierda nada. Conversaciones inventadas, en un tmp; las fechas se corren con el reloj inyectado (`ahora`), nada espera.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, closeSync, existsSync, linkSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync, writeSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";
import { cpuOcupada, pcCargada } from "../electron/cli/pa/carga.ts";
import { cmdComprimir, cmdDescomprimir, type Resultado } from "../electron/cli/pa/comprimir.ts";
import { idCorrida } from "../electron/cli/pa/corridas.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { cmdHilo } from "../electron/cli/pa/hilo.ts";
import { cacheDeSesion, cmdHilos } from "../electron/cli/pa/hilos.ts";
import { cmdLimpiar } from "../electron/cli/pa/limpiar.ts";
import { seguirCompactada, sesionEdadMin } from "../electron/cli/pa/orquesta.ts";
import { armarSeguirCon } from "../electron/cli/pa/seguir-con.ts";
import { main as workers } from "../electron/cli/workers.ts";
import { crearIndiceClaudeCode } from "../electron/claude-code.ts";
import { crearConsumo } from "../electron/consumo.ts";
import { leerTranscript } from "../electron/contexto-jsonl.ts";
import { convDe, olvidarConv } from "../electron/conv-cache.ts";
import { crearHistorial } from "../electron/historial.ts";
import { crearPasos } from "../electron/pasos-worker.ts";
import { abrirTranscript, apartadoDe, comprimidoDe, comprimirTranscript, estadoTranscript, hayTranscript, juntar, leerTranscriptSync, nombresTranscript, restaurarPorSid, restaurarTranscript, tamanoOriginal, type Paso } from "../electron/transcript-zst.ts";

const raiz = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-zst-")));
after(() => rmSync(raiz, { recursive: true, force: true }));
const DIA = 86_400_000;
/** Las corridas de prueba son de ahora; la pasada corre «dentro de un mes». */
const EN_UN_MES = () => Date.now() + 30 * DIA;
const git = (cwd: string, ...a: string[]) => execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@x", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8", windowsHide: true }).trim();

/** Una conversación inventada: pedido, herramientas con su resultado (repetido, como pasa de verdad), usos de tokens y una compactación. */
function conversacion(sid: string, cwd: string, vueltas = 40): string {
  const base = { sessionId: sid, cwd, isSidechain: false, timestamp: new Date().toISOString() };
  const out: object[] = [{ ...base, type: "user", uuid: "u0", parentUuid: null, message: { role: "user", content: `Regar las plantas de ${sid} ñandú` } }];
  for (let i = 1; i <= vueltas; i++) {
    out.push({
      ...base,
      type: "assistant",
      uuid: `a${i}`,
      parentUuid: i === 1 ? "u0" : `r${i - 1}`,
      message: {
        id: `m-${sid}-${i}`,
        role: "assistant",
        model: "claude-sonnet-5-6",
        content: [{ type: "text", text: `Paso ${i}: leo el jardín` }, { type: "tool_use", id: `t${i}`, name: "Read", input: { file_path: `/jardin/planta-${i % 5}.md` } }],
        usage: { input_tokens: i, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000 * i, output_tokens: 20, cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 100 } },
      },
    });
    out.push({ ...base, type: "user", uuid: `r${i}`, parentUuid: `a${i}`, message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${i}`, content: `La planta ${i % 5} necesita agua. `.repeat(60) }] } });
    if (i === 20) out.push({ ...base, type: "system", subtype: "compact_boundary", uuid: "c1", parentUuid: null, content: "Conversation compacted" });
  }
  return `${out.map((o) => JSON.stringify(o)).join("\n")}\n`;
}

let n = 0;
/** Un `pa` de prueba con su repo, su registry y sus `projects`. */
function escenario() {
  const base = path.join(raiz, `e${++n}`);
  const repo = path.join(base, "jardin");
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q", "-b", "main");
  git(repo, "commit", "-q", "--allow-empty", "-m", "semilla");
  const registry = path.join(base, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "jardin", path: repo }] }));
  const env = {
    HOME: base, USERPROFILE: base, PATH: process.env.PATH, PA_STATE: path.join(base, "pa"), HILOS_STATE: path.join(base, "hilos"),
    PROYECTOS_REGISTRY: registry, CLAUDE_CONFIG_DIR: path.join(base, ".claude"), PA_JEFE: "", PA_JEFE_ID: "",
  };
  let o = "";
  let e = "";
  const pa = prologo([], env, { out: (s) => (o += s), err: (s) => (e += s) });
  const dir = path.join(env.PA_STATE, "jardin");
  const proyectos = path.join(env.CLAUDE_CONFIG_DIR, "projects");
  const carpeta = path.join(proyectos, repo.replace(/[^A-Za-z0-9]/g, "-"));
  mkdirSync(dir, { recursive: true });
  mkdirSync(carpeta, { recursive: true });
  mkdirSync(env.HILOS_STATE, { recursive: true });
  const salida = () => {
    const r = o;
    o = "";
    return r;
  };
  let k = 0;
  /** Una corrida terminada, con su transcript. */
  const worker = (sid: string, campos: { corrida?: string; hilo?: string } = {}) => {
    const id = idCorrida(++k);
    const f = path.join(carpeta, `${sid}.jsonl`);
    if (!existsSync(f)) writeFileSync(f, conversacion(sid, repo));
    writeFileSync(path.join(dir, `${id}.sid`), `${sid}\n`);
    writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ session_id: sid, result: "RESULTADO: regadas.\nDECISION: nada", duration_ms: 1000 }));
    writeFileSync(path.join(dir, `${id}.hilo`), `tarea=regar\nmodelo=claude-sonnet-5-6\nfin=${Math.floor(Date.now() / 1000)}\n${campos.hilo ?? ""}`);
    if (campos.corrida !== undefined) writeFileSync(path.join(dir, `${id}.corrida`), campos.corrida);
    return { id, f };
  };
  /** Un transcript que no es de `pa`. */
  const suelto = (sid: string) => {
    const f = path.join(carpeta, `${sid}.jsonl`);
    writeFileSync(f, conversacion(sid, repo));
    return f;
  };
  const comprimir = async (args = ["--si", "--json"], ahora = EN_UN_MES, dep = {}): Promise<Resultado> => {
    salida();
    const rc = await cmdComprimir(pa, args, { ahora, ...dep });
    assert.equal(rc, 0, e);
    return JSON.parse(salida()) as Resultado;
  };
  return { base, repo, env, pa, dir, proyectos, carpeta, salida, errores: () => e, worker, suelto, comprimir };
}
type Escenario = ReturnType<typeof escenario>;

/** Todo lo que `pa` y la app dicen de esas corridas, leído de cero. */
async function foto(x: Escenario, w: { id: string; f: string }) {
  const sid = path.basename(w.f, ".jsonl");
  const { pa } = x;
  const paState = x.env.PA_STATE;
  const dicho = async (f: () => number | Promise<number>) => {
    x.salida();
    assert.equal(await f(), 0);
    return x.salida();
  };
  const consumo = crearConsumo({ proyectos: x.proyectos, paState, alCambiar: () => {} });
  const c = await consumo.mirar({ lideres: [], workers: [w.id] });
  consumo.soltar();
  const pasos = crearPasos({ proyectos: x.proyectos, paState, alCambiar: () => {} });
  const p = await pasos.mirar("v", w.id);
  pasos.mirar("v", null);
  olvidarConv();
  const historial = crearHistorial({ proyectos: x.proyectos, paState, carpeta: mkdtempSync(path.join(x.base, "historial-")), claude: x.env.CLAUDE_CONFIG_DIR, casa: x.base });
  const hoy = new Date();
  const dia = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}-${String(hoy.getDate()).padStart(2, "0")}`;
  writeFileSync(path.join(paState, "jardin.session"), sid);
  let ver = "";
  assert.equal(await workers(["ultimo", "jardin"], x.env, { out: (s) => (ver += s), err: (s) => (ver += s) }), 0, ver);
  const abierto = await abrirTranscript(w.f);
  const trozo = Buffer.alloc(500);
  const { bytesRead } = await abierto.read(trozo, 0, 500, 1000);
  await abierto.close();
  const { size } = await estadoTranscript(w.f);
  return {
    bytes: leerTranscriptSync(w.f).toString("base64"),
    trozo: trozo.toString("utf8", 0, bytesRead),
    size,
    hilo: await dicho(() => cmdHilo(pa, [w.id, "--json", "--tope", "0"])),
    pagina: await dicho(() => cmdHilo(pa, [w.id, "--json", "-n", "5", "--antes", "30"])),
    hilos: await dicho(() => cmdHilos(pa, ["--json", "--todo"])),
    cache: cacheDeSesion(pa, sid),
    edad: sesionEdadMin(pa, sid, "") !== null,
    compacto: seguirCompactada(pa, x.dir, "", w.id),
    seguirCon: existsSync(path.join(x.dir, `${w.id}.corrida`)) ? await armarSeguirCon(pa, { slug: "jardin", dir: x.dir }, w.id, "otro", "seguí regando") : null,
    fila: c.filas[w.id],
    pasos: p,
    panel: (await leerTranscript(w.f))?.lineas,
    conv: (await convDe(sid, w.f)).todos,
    historial: await historial.consultar(dia, dia),
    barra: (await crearIndiceClaudeCode({ raices: () => [x.proyectos] }).listar()).convs.map(({ ms: _ms, ...resto }) => resto).sort((a, b) => a.sid.localeCompare(b.sid)),
    ver,
  };
}

test("comprimir: ocupa mucho menos y todo lo que lee transcripts dice lo mismo antes y después, y al restaurar vuelve igual", async () => {
  const x = escenario();
  const w = x.worker("sesion-a", { corrida: `rama=\nruta_trabajo=${x.repo}\n` });
  x.worker("sesion-b");
  const original = readFileSync(w.f);
  const st = statSync(w.f);
  const antes = await foto(x, w);
  assert.ok(antes.conv.length > 20 && antes.panel!.length > 80 && antes.fila && antes.compacto?.comp === 1 && antes.cache, "la foto tiene que traer datos de verdad");
  assert.equal(antes.seguirCon?.ok, true);
  assert.equal(antes.historial.sesiones, 2);

  const ver = await x.comprimir(["--ver", "--json"]);
  assert.deepEqual([ver.archivos, ver.aplicado, existsSync(w.f)], [2, false, true]);
  const r = await x.comprimir();
  assert.deepEqual([r.archivos, r.fallos, r.cortado], [2, 0, ""]);
  assert.ok(r.despues < r.antes * 0.3, `de ${r.antes} a ${r.despues}`);
  assert.deepEqual(readdirSync(x.carpeta).sort(), ["sesion-a.jsonl.zst", "sesion-b.jsonl.zst"]);
  assert.equal(statSync(comprimidoDe(w.f)).size < original.length * 0.3, true);
  assert.ok(Math.abs(statSync(comprimidoDe(w.f)).mtimeMs - st.mtimeMs) < 1, "guarda la fecha del original");

  assert.deepEqual(await foto(x, w), antes);
  assert.equal(existsSync(w.f), false, "leer no lo descomprime en el disco");

  // retomar la conversación pide el archivo de verdad
  assert.equal(await restaurarTranscript(w.f), true);
  assert.deepEqual(readFileSync(w.f), original);
  assert.equal(existsSync(comprimidoDe(w.f)), false);
  assert.ok(Math.abs(statSync(w.f).mtimeMs - st.mtimeMs) < 1);
  assert.deepEqual(await foto(x, w), antes);
  assert.equal((await x.comprimir()).archivos, 1);
  assert.deepEqual(await foto(x, w), antes);
});

test("comprimir: un líder, algo abierto, en curso, reciente, sin integrar o que alguien siguió a mano no se toca", async () => {
  const x = escenario();
  const rama = (nombre: string, commits: number) => {
    git(x.repo, "branch", nombre);
    if (commits) {
      git(x.repo, "checkout", "-q", nombre);
      git(x.repo, "commit", "-q", "--allow-empty", "-m", "brote");
      git(x.repo, "checkout", "-q", "main");
    }
    return `rama=${nombre}\nruta_trabajo=${x.repo}\n`;
  };
  const quedan = new Map<string, Buffer>();
  const queda = (f: string) => quedan.set(f, readFileSync(f));
  queda(x.suelto("chat-de-la-persona"));
  // un worker que la persona abrió después como líder
  queda(x.worker("ahora-lider").f);
  writeFileSync(path.join(x.env.HILOS_STATE, "lideres.json"), JSON.stringify({ version: 1, lideres: [{ sid: "ahora-lider" }] }));
  queda(x.worker("abierta").f);
  mkdirSync(path.join(x.env.CLAUDE_CONFIG_DIR, "sessions"));
  writeFileSync(path.join(x.env.CLAUDE_CONFIG_DIR, "sessions", `${process.pid}.json`), JSON.stringify({ sessionId: "abierta" }));
  queda(x.worker("sin-integrar", { corrida: rama("pa/jardin/1", 1) }).f);
  // la misma sesión en dos corridas: alcanza con que una no esté integrada
  x.worker("seguida-dos");
  queda(x.worker("seguida-dos", { corrida: rama("pa/jardin/2", 1) }).f);
  const viva = x.worker("en-curso");
  queda(viva.f);
  writeFileSync(path.join(x.env.PA_STATE, "jardin.running"), `proyecto=jardin\nid=${viva.id}\npid=${process.pid}\npa_pid=${process.pid}\n`);
  const seguida = x.worker("seguida-a-mano");
  appendFileSync(seguida.f, `${JSON.stringify({ type: "user", message: { role: "user", content: "hola" } })}\n`);
  const luego = Date.now() / 1000 + 3600;
  utimesSync(seguida.f, luego, luego);
  queda(seguida.f);
  // de un proyecto que ya no se puede consultar: ante la duda, no
  const huerfano = path.join(x.env.PA_STATE, "vivero");
  mkdirSync(huerfano);
  queda(x.suelto("sin-repo"));
  const idV = idCorrida(99);
  writeFileSync(path.join(huerfano, `${idV}.sid`), "sin-repo");
  writeFileSync(path.join(huerfano, `${idV}.json`), "{}");
  writeFileSync(path.join(huerfano, `${idV}.corrida`), "rama=pa/vivero/1\n");
  const conDuro = x.worker("con-otro-nombre").f;
  linkSync(conDuro, path.join(x.base, "otro-nombre"));
  queda(conDuro);
  // estos sí: rama ya entera en main, y una anotada como integrada
  const entera = x.worker("rama-entera", { corrida: rama("pa/jardin/3", 0) }).f;
  const anotada = x.worker("anotada", { corrida: rama("pa/jardin/4", 1) });
  writeFileSync(path.join(x.env.PA_STATE, "integradas.tsv"), `f\tid\n2026\t${anotada.id}\tjardin\t\t\t\t\t\t\tintegrada\n`);

  assert.equal((await x.comprimir(["--si", "--json"], Date.now)).archivos, 0, "hoy son todas recientes");
  const r = await x.comprimir();
  assert.equal(r.archivos, 2);
  assert.deepEqual(r.saltados, { reciente: 0, enCurso: 2, sinIntegrar: 3, lider: 1, seguida: 1, chico: 0, enlace: 1 });
  for (const [f, b] of quedan) assert.ok(existsSync(f) && readFileSync(f).equals(b) && !existsSync(comprimidoDe(f)), path.basename(f));
  for (const f of [entera, anotada.f]) assert.ok(!existsSync(f) && existsSync(comprimidoDe(f)));
});

test("comprimir: sin poder leer quiénes son los líderes no toca nada", async () => {
  const x = escenario();
  const w = x.worker("sesion-a");
  writeFileSync(path.join(x.env.HILOS_STATE, "lideres.json"), "{roto");
  assert.equal(await cmdComprimir(x.pa, ["--si"], { ahora: EN_UN_MES }), 1);
  assert.ok(existsSync(w.f) && !existsSync(comprimidoDe(w.f)));
});

test("comprimir: lo que se acaba de retomar no se vuelve a comprimir enseguida", async () => {
  const x = escenario();
  const w = x.worker("sesion-a");
  await x.comprimir();
  assert.equal(await restaurarPorSid(x.proyectos, "sesion-a"), w.f);
  assert.equal(await restaurarPorSid(x.proyectos, "no-existe"), null);
  // la fecha del transcript sigue siendo la vieja, pero se lo tocó recién
  const r = await cmdComprimir(x.pa, ["--si", "--json", "--dias", "1"], { ahora: () => Date.now() + 0.5 * DIA });
  assert.equal(r, 0);
  assert.ok(existsSync(w.f));
  // uno de hace mucho que se retoma queda con fecha de hoy: Claude Code borra al arrancar lo que no se tocó en 30 días
  await x.comprimir();
  const viejo = Date.now() / 1000 - 60 * 86_400;
  utimesSync(comprimidoDe(w.f), viejo, viejo);
  await restaurarTranscript(w.f);
  assert.ok(Date.now() - statSync(w.f).mtimeMs < 60_000);
});

test("comprimir: un enlace en otra carpeta al transcript comprimido no confunde, y vuelve a andar al restaurar", { skip: process.platform === "win32" }, async () => {
  const x = escenario();
  const w = x.worker("sesion-a");
  const otra = path.join(x.proyectos, "-aaa");
  mkdirSync(otra);
  symlinkSync(w.f, path.join(otra, "sesion-a.jsonl"));
  const original = readFileSync(w.f, "utf8");
  await x.comprimir();
  assert.equal(await cmdHilo(x.pa, [w.id, "--json"]), 0);
  assert.ok((JSON.parse(x.salida()) as { total: number }).total > 20);
  assert.equal(await restaurarPorSid(x.proyectos, "sesion-a"), w.f);
  assert.equal(readFileSync(path.join(otra, "sesion-a.jsonl"), "utf8"), original);
});

// ---------------------------------------------------------------- cortes

/** Corre la función en otro proceso y lo mata de golpe (kill -9) al llegar a `paso`. */
function cortarEn(que: "comprimirTranscript" | "restaurarTranscript", f: string, paso: Paso) {
  const modulo = pathToFileURL(path.resolve(import.meta.dirname, "..", "electron", "transcript-zst.ts")).href;
  const r = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `const m = await import(${JSON.stringify(modulo)}); await m.${que}(${JSON.stringify(f)}, { enPaso: (p) => { if (p === ${JSON.stringify(paso)}) { process.kill(process.pid, "SIGKILL"); for (;;); } } }); console.log("llegó al final");`],
    { encoding: "utf8", windowsHide: true },
  );
  assert.doesNotMatch(r.stdout, /llegó al final/, r.stderr);
  assert.notEqual(r.status, 0);
  assert.doesNotMatch(r.stderr, /Error/, r.stderr);
}

const PASOS_DE: Record<"comprimirTranscript" | "restaurarTranscript", Paso[]> = {
  comprimirTranscript: ["leido", "temporal", "comprobado", "nombrado", "apartado", "comparado", "borrando", "borrado"],
  restaurarTranscript: ["leido", "temporal", "comprobado", "nombrado", "borrado"],
};
for (const que of ["comprimirTranscript", "restaurarTranscript"] as const) {
  test(`un corte de luz en cualquier paso de ${que} no pierde nada y la próxima pasada lo termina`, async () => {
    const x = escenario();
    const PASOS = PASOS_DE[que];
    for (const paso of PASOS) {
      const w = x.worker(`corte-${paso}`);
      const original = readFileSync(w.f);
      if (que === "restaurarTranscript") assert.equal((await comprimirTranscript(w.f)).ok, true);
      cortarEn(que, w.f, paso);
      assert.ok(leerTranscriptSync(w.f).equals(original), `${paso}: se lee igual después del corte`);
      assert.ok(nombresTranscript(readdirSync(x.carpeta)).includes(`corte-${paso}.jsonl`), `${paso}: figura en la carpeta`);
    }
    // retomar o volver a pasar deja todo en su lugar, sin temporales
    const r = await x.comprimir(["--si", "--json"], EN_UN_MES);
    assert.equal(r.fallos, 0);
    assert.deepEqual(readdirSync(x.carpeta).sort(), PASOS.map((p) => `corte-${p}.jsonl.zst`).sort());
    for (const p of PASOS) assert.ok(leerTranscriptSync(path.join(x.carpeta, `corte-${p}.jsonl`)).toString().includes(`corte-${p} ñandú`));
  });
}

test("si el original cambió, el comprimido salió mal o hay otro distinto, no se borra nada", async () => {
  const dir = path.join(raiz, "raros");
  mkdirSync(dir);
  const nuevo = (nombre: string) => {
    const f = path.join(dir, `${nombre}.jsonl`);
    writeFileSync(f, conversacion(nombre, "/jardin"));
    return f;
  };
  // alguien le escribe mientras se comprime
  const a = nuevo("cambia");
  assert.deepEqual(await comprimirTranscript(a, { enPaso: (p) => p === "comprobado" && appendFileSync(a, "{}\n") }), { ok: false, motivo: "cambio" });
  assert.ok(readFileSync(a, "utf8").endsWith("{}\n") && !existsSync(comprimidoDe(a)));
  // lo escrito en el disco no es lo que se quiso escribir
  const b = nuevo("se-rompe");
  const enElMedio = (p: Paso) => {
    if (p !== "temporal") return;
    const tmp = path.join(dir, readdirSync(dir).find((n) => n.includes(".tmp-"))!);
    const c = readFileSync(tmp);
    c[c.length - 10]! ^= 0xff;
    writeFileSync(tmp, c);
  };
  await assert.rejects(comprimirTranscript(b, { enPaso: enElMedio }));
  assert.ok(existsSync(b) && !existsSync(comprimidoDe(b)));
  // un comprimido que no se puede leer al lado del original: no se pisa
  const c = nuevo("con-roto");
  writeFileSync(comprimidoDe(c), "esto no es zstd");
  assert.deepEqual(await comprimirTranscript(c), { ok: false, motivo: "roto" });
  assert.deepEqual(leerTranscriptSync(c), readFileSync(c));
  assert.equal(readFileSync(comprimidoDe(c), "utf8"), "esto no es zstd");
  // y uno que creció después de un corte: gana el original, entero
  const d = nuevo("crecio");
  assert.equal((await comprimirTranscript(d)).ok, true);
  const mas = `${conversacion("crecio", "/jardin")}{"type":"user"}\n`;
  const zst = leerTranscriptSync(d).toString();
  writeFileSync(d, zst + mas);
  assert.equal(leerTranscriptSync(d).toString(), zst + mas);
  assert.equal((await comprimirTranscript(d)).ok, true);
  assert.equal(leerTranscriptSync(d).toString(), zst + mas);
  // no se dejó ningún temporal
  assert.deepEqual(readdirSync(dir).filter((n) => n.includes(".tmp-")), []);
  // un comprimido roto se avisa: ni se lee como vacío ni se borra
  const z = comprimidoDe(d);
  const sano = readFileSync(z);
  // cortado en cualquier lado: también sin la cabecera, o vacío
  for (const n of [200, sano.length - 10, 12, 4, 0]) {
    writeFileSync(z, sano.subarray(0, n));
    assert.throws(() => leerTranscriptSync(d), `${n} bytes`);
    await assert.rejects(abrirTranscript(d), `${n} bytes`);
    await assert.rejects(restaurarTranscript(d), `${n} bytes`);
  }
  assert.ok(existsSync(z) && !existsSync(d));
});

test("pa --hilo: un comprimido roto se dice, no sale como una conversación vacía", async () => {
  const x = escenario();
  const w = x.worker("sesion-a");
  assert.equal((await comprimirTranscript(w.f)).ok, true);
  writeFileSync(comprimidoDe(w.f), readFileSync(comprimidoDe(w.f)).subarray(0, 200));
  x.salida();
  assert.equal(await cmdHilo(x.pa, [w.id, "--json"]), 1);
  assert.equal(x.salida(), "");
  assert.match(x.errores(), /no puedo leer la conversación de '[^']+' \([^)]*sesion-a\.jsonl\.zst\)/);
});

test("transcript-zst: el tamaño sale de la cabecera, los permisos se conservan y lo que no está no está", async () => {
  const dir = path.join(raiz, "cabeceras");
  mkdirSync(dir);
  const { zstdCompressSync } = await import("node:zlib");
  for (const t of [1, 200, 255, 256, 300, 65_791, 65_792, 1_000_000]) assert.equal(tamanoOriginal(zstdCompressSync(Buffer.alloc(t, "a"))), t, String(t));
  assert.equal(tamanoOriginal(Buffer.from("no es zstd, es texto")), null);
  const f = path.join(dir, "a.jsonl");
  writeFileSync(f, conversacion("a", "/jardin"));
  chmodSync(f, 0o600);
  await comprimirTranscript(f);
  if (process.platform !== "win32") assert.equal(statSync(comprimidoDe(f)).mode & 0o777, 0o600);
  assert.equal(await hayTranscript(f), true);
  const no = path.join(dir, "no.jsonl");
  assert.equal(await hayTranscript(no), false);
  await assert.rejects(estadoTranscript(no), { code: "ENOENT" });
  await assert.rejects(abrirTranscript(no), { code: "ENOENT" });
  assert.throws(() => leerTranscriptSync(no), { code: "ENOENT" });
  assert.equal(await restaurarTranscript(no), false);
  assert.deepEqual(nombresTranscript(["a.jsonl", "a.jsonl.zst", "b.jsonl.zst", "c.json", "d.jsonl.zst.tmp-1"]), ["a.jsonl", "b.jsonl"]);
});

// ---------------------------------------------------------------- alguien escribe o la abre mientras tanto

test("lo que se escriba en cualquier momento de la compresión queda: ni una línea se pierde", async () => {
  const dir = path.join(raiz, "escriben");
  mkdirSync(dir);
  const linea = (p: string) => `{"type":"user","uuid":"tarde-${p}"}\n`;
  for (const paso of ["leido", "temporal", "comprobado", "nombrado", "apartado", "comparado", "borrando", "borrado"] as Paso[]) {
    // como escribe Claude Code: abre por el nombre, agrega y cierra
    const f = path.join(dir, `nombre-${paso}.jsonl`);
    const original = conversacion(paso, "/jardin");
    writeFileSync(f, original);
    let paso1 = 0;
    await comprimirTranscript(f, { enPaso: (p) => p === paso && (paso1++, appendFileSync(f, linea(paso))) });
    assert.equal(paso1, 1, `pasó por ${paso}`);
    assert.equal(leerTranscriptSync(f).toString(), original + linea(paso), `por nombre, en ${paso}`);
    // o un proceso que ya tenía el archivo abierto (no ve que le cambiaron el nombre)
    const g = path.join(dir, `abierto-${paso}.jsonl`);
    writeFileSync(g, original);
    const fd = openSync(g, "a");
    try {
      if (paso !== "borrado") await comprimirTranscript(g, { enPaso: (p) => p === paso && void writeSync(fd, linea(paso)) });
    } finally {
      closeSync(fd);
    }
    if (paso !== "borrado") assert.equal(leerTranscriptSync(g).toString(), original + linea(paso), `con el archivo abierto, en ${paso}`);
    // retomar deja un solo archivo, entero
    assert.equal(await restaurarTranscript(f), true);
    assert.equal(readFileSync(f, "utf8"), original + linea(paso));
    assert.deepEqual(readdirSync(dir).filter((x) => x.startsWith(`nombre-${paso}.jsonl`)), [`nombre-${paso}.jsonl`]);
  }
});

test("comprimir: si se abre como líder o con --resume en plena pasada, no se toca", async () => {
  for (const como of ["lider", "abierta"]) {
    const x = escenario();
    const w = x.worker("sesion-a");
    const original = readFileSync(w.f);
    let abrio = false;
    // el reloj se pide al mirar cada archivo: a esa altura las listas del principio ya están leídas
    const ahora = () => {
      if (!abrio) {
        abrio = true;
        if (como === "lider") writeFileSync(path.join(x.env.HILOS_STATE, "lideres.json"), JSON.stringify({ version: 1, lideres: [{ sid: "sesion-a" }] }));
        else {
          mkdirSync(path.join(x.env.CLAUDE_CONFIG_DIR, "sessions"), { recursive: true });
          writeFileSync(path.join(x.env.CLAUDE_CONFIG_DIR, "sessions", `${process.pid}.json`), JSON.stringify({ sessionId: "sesion-a" }));
        }
      }
      return EN_UN_MES();
    };
    const r = await x.comprimir(["--si", "--json"], ahora);
    assert.ok(abrio);
    assert.equal(r.archivos, 0, como);
    assert.deepEqual(readFileSync(w.f), original, como);
    assert.deepEqual(readdirSync(x.carpeta), ["sesion-a.jsonl"], como);
  }
});

test("si alguien la abre justo antes de apartar el original, o de borrarlo, vuelve a su lugar", async () => {
  const dir = path.join(raiz, "la-abren");
  mkdirSync(dir);
  for (const paso of ["leido", "nombrado", "apartado", "comparado"] as Paso[]) {
    const f = path.join(dir, `${paso}.jsonl`);
    const original = conversacion(paso, "/jardin");
    writeFileSync(f, original);
    let abierta = false;
    const r = await comprimirTranscript(f, { enPaso: (p) => void (abierta ||= p === paso), enUso: () => abierta });
    assert.deepEqual(r, { ok: false, motivo: "cambio" }, paso);
    assert.equal(readFileSync(f, "utf8"), original, paso);
    assert.deepEqual(readdirSync(dir).filter((n) => n.startsWith(paso)), [`${paso}.jsonl`]);
  }
  // si no se puede saber quién la tiene, también queda
  const g = path.join(dir, "no-se-sabe.jsonl");
  writeFileSync(g, conversacion("g", "/jardin"));
  let k = 0;
  await assert.rejects(comprimirTranscript(g, { enUso: () => (++k === 3 ? Promise.reject(new Error("lideres.json roto")) : false) }), /lideres.json roto/);
  assert.ok(readFileSync(g, "utf8").includes("plantas de g ñandú"));
  assert.ok(existsSync(g) && !existsSync(apartadoDe(g)));
});

test("quien entra por una carpeta enlazada (una cuenta agregada) espera a que termine la compresión: es el mismo candado", async () => {
  const dir = path.join(raiz, "de-verdad");
  const enlace = path.join(raiz, "por-la-cuenta");
  mkdirSync(dir);
  symlinkSync(dir, enlace, "junction");
  const f = path.join(dir, "a.jsonl");
  const original = conversacion("a", "/jardin");
  writeFileSync(f, original);
  let restaura: Promise<boolean> | null = null;
  let entro = false;
  let espero = false;
  const r = await comprimirTranscript(f, {
    enPaso: (p) => {
      if (p === "nombrado") restaura = restaurarTranscript(path.join(enlace, "a.jsonl")).finally(() => (entro = true));
    },
    enUso: async () => {
      if (restaura && !espero) {
        espero = true;
        // espera-justificada: se prueba que NO entra; con dos candados termina en unos milisegundos
        await Promise.race([restaura, new Promise((ok) => setTimeout(ok, 400))]);
        assert.equal(entro, false, "restauró con la compresión a medias");
      }
      return false;
    },
  });
  assert.equal(r.ok, true);
  assert.ok(espero);
  assert.equal(await restaura!, true);
  assert.equal(readFileSync(f, "utf8"), original);
  assert.deepEqual(readdirSync(dir), ["a.jsonl"]);
});

test("si el comprimido ya no está en el disco (o es otro) al ir a borrar el original, el original vuelve a su lugar", async () => {
  const dir = path.join(raiz, "sin-zst");
  mkdirSync(dir);
  const original = conversacion("a", "/jardin");
  for (const paso of ["apartado", "comparado"] as Paso[])
    for (const como of ["falta", "otro"]) {
      const f = path.join(dir, `${paso}-${como}.jsonl`);
      writeFileSync(f, original);
      const otro = path.join(dir, "otro.jsonl");
      writeFileSync(otro, conversacion("otro", "/jardin"));
      assert.equal((await comprimirTranscript(otro)).ok, true);
      const r = await comprimirTranscript(f, { enPaso: (p) => p === paso && (como === "falta" ? unlinkSync(comprimidoDe(f)) : renameSync(comprimidoDe(otro), comprimidoDe(f))) });
      assert.deepEqual(r, { ok: false, motivo: "cambio" }, `${paso}, ${como}`);
      assert.equal(readFileSync(f, "utf8"), original, `${paso}, ${como}`);
      assert.equal(existsSync(comprimidoDe(f)), como === "otro", "un comprimido con otra cosa no se tira");
    }
});

test("juntar: sigue, contiene, se pisa a medias o no tiene nada que ver, sin perder ni repetir mensajes", () => {
  const m = (...n: number[]) => n.map((i) => `{"uuid":"u${i}"}\n`).join("");
  const j = (a: string, b: string) => juntar(Buffer.from(a), Buffer.from(b)).toString();
  const nada = '{"type":"last-prompt"}\n';
  assert.equal(j(m(1, 2), m(1, 2, 3)), m(1, 2, 3));
  assert.equal(j(m(1, 2, 3), m(1, 2)), m(1, 2, 3));
  assert.equal(j(m(1, 2, 3), m(2, 3, 4)), m(1, 2, 3, 4));
  assert.equal(j(m(1, 2, 3), m(2)), m(1, 2, 3));
  assert.equal(j(m(1, 2, 3), m(3, 1, 4)), m(1, 2, 3, 4), "en otro orden: sólo lo que falta");
  assert.equal(j(m(1), m(2)), m(1, 2));
  assert.equal(j(m(1) + nada, nada + m(2)), m(1) + nada + nada + m(2), "lo que se repite de verdad se deja");
  assert.equal(j(m(1).trimEnd(), m(2)), m(1, 2), "una última línea sin cerrar no se pega con la que sigue");
  assert.equal(j("", m(1)), m(1));
  assert.equal(j(m(1), ""), m(1));
});

test("juntar: unir otra vez lo mismo no agrega nada, tampoco las líneas sin uuid", () => {
  const u = (n: number) => `{"uuid":"u${n}"}\n`;
  const lp = '{"type":"last-prompt"}\n';
  const j = (a: string, b: string) => juntar(Buffer.from(a), Buffer.from(b)).toString();
  for (const b of [lp, lp + lp, u(1) + lp, lp + u(1) + lp, u(9) + lp, lp.trimEnd()]) {
    const una = j(u(1) + u(2), b);
    assert.ok(una.startsWith(u(1) + u(2)) && una.includes(lp.trimEnd()), b);
    assert.equal(j(una, b), una, b);
  }
  assert.equal(j(`${u(1)}{"a":${lp}`, lp), `${u(1)}{"a":${lp}${lp}`, "el final de otra línea no es la misma línea");
  assert.equal(j(u(1) + lp, u(1) + lp + lp), u(1) + lp + lp, "lo que sigue a lo que ya estaba se agrega, aunque sea igual");
});

test("un .jsonl corto sin ningún uuid al lado del comprimido: se sigue, se descomprime y repetirlo no agranda el .zst", async () => {
  const lp = '{"type":"last-prompt"}\n';
  const x = escenario();
  const w = x.worker("sesion-a");
  const original = readFileSync(w.f, "utf8");
  assert.equal((await comprimirTranscript(w.f)).ok, true);
  // la pasada
  let pesa = 0;
  for (let i = 0; i < 3; i++) {
    writeFileSync(w.f, lp);
    assert.equal((await comprimirTranscript(w.f)).ok, true);
    assert.deepEqual(readdirSync(x.carpeta), ["sesion-a.jsonl.zst"]);
    assert.equal(leerTranscriptSync(w.f).toString(), original + lp);
    pesa ||= statSync(comprimidoDe(w.f)).size;
    assert.equal(statSync(comprimidoDe(w.f)).size, pesa);
  }
  // `pa --seguir`
  writeFileSync(w.f, lp);
  assert.equal(await restaurarPorSid(x.proyectos, "sesion-a"), w.f);
  assert.equal(readFileSync(w.f, "utf8"), original + lp);
  assert.deepEqual(readdirSync(x.carpeta), ["sesion-a.jsonl"]);
  // `pa --descomprimir`
  assert.equal((await comprimirTranscript(w.f)).ok, true);
  writeFileSync(w.f, lp);
  assert.equal(await cmdDescomprimir(x.pa, ["sesion-a"]), 0, x.salida());
  assert.equal(readFileSync(w.f, "utf8"), original + lp);
  assert.deepEqual(readdirSync(x.carpeta), ["sesion-a.jsonl"]);
});

test("un corte con la conversación en tres pedazos: se lee entera y la próxima pasada, o retomarla, los junta", async () => {
  const x = escenario();
  for (const como of ["pasada", "retomar"]) {
    const w = x.worker(`tres-${como}`);
    const entera = readFileSync(w.f, "utf8");
    const u = (i: string) => `{"type":"user","uuid":"${i}"}\n`;
    assert.equal((await comprimirTranscript(w.f)).ok, true);
    writeFileSync(apartadoDe(w.f), entera + u("a"));
    writeFileSync(w.f, u("b"));
    const todo = entera + u("a") + u("b");
    assert.equal(leerTranscriptSync(w.f).toString(), todo);
    assert.equal((await estadoTranscript(w.f)).size, todo.length + Buffer.byteLength(entera) - entera.length);
    if (como === "pasada") assert.equal((await x.comprimir()).fallos, 0);
    else assert.equal(await restaurarTranscript(w.f), true);
    assert.equal(leerTranscriptSync(w.f).toString(), todo);
    assert.deepEqual(readdirSync(x.carpeta).filter((n) => n.startsWith(`tres-${como}`)), [`tres-${como}.jsonl${como === "pasada" ? ".zst" : ""}`]);
  }
  // retomar una con un `.jsonl` corto, y que se corte en cualquier paso
  for (const paso of PASOS_DE.restaurarTranscript) {
    const w = x.worker(`corto-${paso}`);
    const entera = readFileSync(w.f, "utf8");
    assert.equal((await comprimirTranscript(w.f)).ok, true);
    writeFileSync(w.f, '{"uuid":"corta"}\n');
    cortarEn("restaurarTranscript", w.f, paso);
    assert.equal(leerTranscriptSync(w.f).toString(), `${entera}{"uuid":"corta"}\n`, paso);
    assert.equal(await restaurarTranscript(w.f), true);
    assert.equal(readFileSync(w.f, "utf8"), `${entera}{"uuid":"corta"}\n`, paso);
    assert.ok(!existsSync(comprimidoDe(w.f)) && !existsSync(apartadoDe(w.f)));
  }
});

test("un .jsonl corto que reaparece al lado del comprimido se junta: se lee entero, y al retomar o en la próxima pasada queda uno solo", async () => {
  const x = escenario();
  const original = conversacion("sesion-a", x.repo);
  const nuevas = `{"type":"last-prompt"}\n${JSON.stringify({ type: "user", uuid: "z1", message: { role: "user", content: "seguimos" } })}\n{"type":"last-prompt"}\n`;
  const w = x.worker("sesion-a");
  writeFileSync(w.f, original);
  const corto = async () => {
    assert.equal((await comprimirTranscript(w.f)).ok, true);
    writeFileSync(w.f, nuevas);
  };
  await corto();
  assert.equal(leerTranscriptSync(w.f).toString(), original + nuevas);
  assert.equal((await estadoTranscript(w.f)).size, Buffer.byteLength(original + nuevas));
  const a = await abrirTranscript(w.f);
  assert.equal((await a.stat()).size, Buffer.byteLength(original + nuevas));
  await a.close();
  assert.equal(await cmdHilo(x.pa, [w.id, "--json", "--tope", "0"]), 0);
  assert.match(x.salida(), /Regar las plantas[^]*seguimos/);
  assert.equal(await restaurarPorSid(x.proyectos, "sesion-a"), w.f);
  assert.equal(readFileSync(w.f, "utf8"), original + nuevas);
  assert.deepEqual(readdirSync(x.carpeta), ["sesion-a.jsonl"]);
  // en la pasada
  writeFileSync(w.f, original);
  await corto();
  assert.equal((await x.comprimir()).archivos, 1);
  assert.deepEqual(readdirSync(x.carpeta), ["sesion-a.jsonl.zst"]);
  assert.equal(leerTranscriptSync(w.f).toString(), original + nuevas);
});

// ---------------------------------------------------------------- el disco

test("sin la confirmación del disco no se borra nada", async () => {
  const dir = path.join(raiz, "sin-fsync");
  mkdirSync(dir);
  const f = path.join(dir, "a.jsonl");
  const original = conversacion("a", "/jardin");
  writeFileSync(f, original);
  const no = async () => false;
  assert.deepEqual(await comprimirTranscript(f, { sincronizar: no }), { ok: false, motivo: "sin-disco" });
  // anda al empezar y falla justo después de nombrar el comprimido
  let k = 0;
  assert.deepEqual(await comprimirTranscript(f, { sincronizar: async () => ++k === 1 }), { ok: false, motivo: "sin-disco" });
  assert.equal(k, 2);
  assert.equal(readFileSync(f, "utf8"), original);
  assert.deepEqual(readdirSync(dir), ["a.jsonl"]);
  // al restaurar tampoco: quedan los dos, y se lee una sola vez
  assert.equal((await comprimirTranscript(f)).ok, true);
  assert.equal(await restaurarTranscript(f, { sincronizar: no }), true);
  assert.equal(readFileSync(f, "utf8"), original);
  assert.ok(existsSync(comprimidoDe(f)));
  assert.equal(leerTranscriptSync(f).toString(), original);
  assert.equal(await restaurarTranscript(f), true);
  assert.deepEqual(readdirSync(dir), ["a.jsonl"]);
});

test("un temporal viejo se borra sólo si la conversación está en otro lado; si es la única copia, se rescata o queda", async () => {
  const x = escenario();
  const de = (n: string) => path.join(x.carpeta, n);
  const entera = conversacion("a", x.repo);
  const base = de("molde.jsonl");
  writeFileSync(base, entera);
  assert.equal((await comprimirTranscript(base)).ok, true);
  const zst = readFileSync(comprimidoDe(base));
  // sobra: está el original (y con la fecha vieja que hereda, uno recién escrito no se toca)
  writeFileSync(de("sobra.jsonl"), entera);
  writeFileSync(de("sobra.jsonl.zst.tmp-1"), zst);
  utimesSync(de("sobra.jsonl.zst.tmp-1"), 1, 1);
  // únicas copias: una entera, una cortada y un .jsonl que no se sabe si está entero
  writeFileSync(de("unica.jsonl.zst.tmp-1"), zst);
  writeFileSync(de("cortada.jsonl.zst.tmp-1"), zst.subarray(0, 100));
  writeFileSync(de("a-medias.jsonl.tmp-1"), entera.slice(0, 500));
  assert.equal((await x.comprimir(["--si", "--json"], Date.now)).fallos, 0);
  assert.ok(existsSync(de("sobra.jsonl.zst.tmp-1")), "de recién: puede ser de otro que está trabajando");
  assert.equal((await x.comprimir()).fallos, 2);
  assert.match(x.errores(), /cortada[^\n]*única copia/);
  assert.deepEqual(readdirSync(x.carpeta).sort(), ["a-medias.jsonl.tmp-1", "cortada.jsonl.zst.tmp-1", "molde.jsonl.zst", "sobra.jsonl", "unica.jsonl.zst"]);
  assert.equal(leerTranscriptSync(de("unica.jsonl")).toString(), entera);
});

test("comprimir: no sale de projects/ por una carpeta que es un enlace", async () => {
  const x = escenario();
  const w = x.worker("sesion-a");
  const afuera = path.join(x.base, "afuera");
  renameSync(x.carpeta, afuera);
  symlinkSync(afuera, x.carpeta, process.platform === "win32" ? "junction" : "dir");
  assert.equal((await x.comprimir()).archivos, 0);
  assert.deepEqual(readdirSync(afuera), [path.basename(w.f)]);
});

// ---------------------------------------------------------------- la vuelta atrás

test("pa --descomprimir: --todo o una (por corrida o por sesión) quedan como estaban, y no se borra nada por viejo", async () => {
  const x = escenario();
  const ws = ["a", "b", "c"].map((s) => x.worker(`sesion-${s}`));
  const antes = ws.map((w) => ({ datos: readFileSync(w.f), ms: statSync(w.f).mtimeMs }));
  assert.equal((await x.comprimir()).archivos, 3);
  // aunque pase mucho, la pasada no borra ningún comprimido
  assert.equal((await x.comprimir(["--si", "--json"], () => Date.now() + 5000 * DIA)).archivos, 0);
  assert.equal(readdirSync(x.carpeta).length, 3);
  x.salida();
  assert.equal(await cmdDescomprimir(x.pa, [ws[0]!.id]), 0);
  assert.equal(await cmdDescomprimir(x.pa, ["sesion-b"]), 0);
  assert.deepEqual(readdirSync(x.carpeta).sort(), ["sesion-a.jsonl", "sesion-b.jsonl", "sesion-c.jsonl.zst"]);
  assert.equal(await cmdDescomprimir(x.pa, ["--todo"]), 0);
  assert.match(x.salida(), /1 conversación\(es\) como estaban[^]*Comprimir conversaciones/);
  assert.deepEqual(readdirSync(x.carpeta).sort(), ["sesion-a.jsonl", "sesion-b.jsonl", "sesion-c.jsonl"]);
  ws.forEach((w, i) => {
    assert.deepEqual(readFileSync(w.f), antes[i]!.datos);
    assert.ok(Math.abs(statSync(w.f).mtimeMs - antes[i]!.ms) < 1);
  });
  // sin nada para hacer, mal pedido, o una que no está
  assert.equal(await cmdDescomprimir(x.pa, ["--todo"]), 0);
  assert.equal(await cmdDescomprimir(x.pa, ["sesion-a"]), 0);
  assert.match(x.salida(), /no hay ninguna[^]*no está comprimida/);
  assert.equal(await cmdDescomprimir(x.pa, ["no-esta"]), 1);
  for (const mal of [[], ["--si"], ["../x"], ["a", "b"]]) assert.equal(await cmdDescomprimir(x.pa, mal), 2);
  // una rota: lo dice, queda, y las demás salen
  await x.comprimir();
  const z = comprimidoDe(ws[0]!.f);
  writeFileSync(z, readFileSync(z).subarray(0, 200));
  assert.equal(await cmdDescomprimir(x.pa, ["--todo"]), 1);
  assert.match(x.errores(), /sesion-a\.jsonl: .*El comprimido quedó como estaba/);
  assert.deepEqual(readdirSync(x.carpeta).sort(), ["sesion-a.jsonl.zst", "sesion-b.jsonl", "sesion-c.jsonl"]);
});

// ---------------------------------------------------------------- de fondo

test("de fondo con la PC cargada no arranca (ni a comprimir ni a limpiar), y si se carga en el medio queda para la próxima", async () => {
  const x = escenario();
  x.worker("sesion-a");
  const si = async () => true;
  const r = await x.comprimir(["--si", "--json", "--fondo"], EN_UN_MES, { cargada: si });
  assert.deepEqual([r.archivos, r.cortado], [0, "carga"]);
  x.salida();
  assert.equal(await cmdLimpiar(x.pa, ["--si", "--json", "--fondo"], { cargada: si }), 0);
  assert.deepEqual(JSON.parse(x.salida()).cortado, "carga");
  assert.equal((await x.comprimir(["--si", "--json", "--fondo"], EN_UN_MES, { cargada: async () => false })).archivos, 1);
  assert.equal(await cmdComprimir(x.pa, ["--si", "--ver"]), 2);
  assert.equal(await cmdComprimir(x.pa, ["--dias", "0"]), 2);
  assert.equal(await cmdComprimir(x.pa, ["--lo-que-sea"]), 2);
});

test("pcCargada: por carga o presión en Linux; donde no se saben, por la CPU ocupada", async () => {
  const proc = path.join(raiz, "proc");
  mkdirSync(path.join(proc, "pressure"), { recursive: true });
  const con = async (load: string, presion: string) => {
    writeFileSync(path.join(proc, "loadavg"), `${load} 1 1 1/1 1\n`);
    writeFileSync(path.join(proc, "pressure", "cpu"), `some avg10=0.00 avg60=${presion} avg300=0.00 total=1\n`);
    return pcCargada({ env: { PA_MEMINFO: path.join(proc, "meminfo") }, plat: "linux" }, { nucleos: 4 });
  };
  assert.equal(await con("1.0", "3.0"), false);
  assert.equal(await con("3.5", "3.0"), true);
  assert.equal(await con("1.0", "45.0"), true);
  assert.equal(await pcCargada({ env: {}, plat: "win32" }, { cpu: async () => 80 }), true);
  assert.equal(await pcCargada({ env: {}, plat: "win32" }, { cpu: async () => 10 }), false);
  let vuelta = 0;
  const cpu = () => [{ times: { idle: vuelta * 25, user: vuelta++ * 75, nice: 0, sys: 0, irq: 0 } }];
  assert.equal(await cpuOcupada(0, cpu), 75);
});
