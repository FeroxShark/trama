// Lo que pa hace con la verificación de un worker: la repite en la carpeta que corresponde, distingue «no se pudo comprobar» de «falla» y, si da
// rojo de verdad, se lo devuelve una sola vez, con cualquier motor. Todo en carpetas temporales y con un worker de mentira.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { pathToFileURL } from "node:url";
import { cmdEstado } from "../electron/cli/pa/async.ts";
import { conDevolucion } from "../electron/cli/pa/devolver.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { cmdHilos } from "../electron/cli/pa/hilos.ts";
import { lanzarClaude, type Corrida, type Lanzamiento, type OpcionesLanzar } from "../electron/cli/pa/lanzar.ts";
import { cotejarArchivos, partesQueFaltan, sinSalidaPegada } from "../electron/cli/pa/revisar-resultado.ts";
import { avisoVerificacion, carpetaDelComando, comandoDelBrief, motivoPropio, repetirVerificacion, verificarBrief } from "../electron/cli/pa/verificar.ts";
import { plataformaActual } from "../electron/rutas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const NODE = `"${process.execPath}"`;

function sandbox(t: TestContext) {
  const raiz = realpathSync(carpetaTemporal("pa-verif-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const wt = path.join(raiz, "wt");
  mkdirSync(wt);
  let err = "";
  const pa = {
    env: { PATH: process.env.PATH, ComSpec: process.env.ComSpec, SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT },
    io: { out: () => {}, err: (s: string) => void (err += s) },
    plat: plataformaActual(), home: path.join(raiz, "home"), state: path.join(raiz, "estado"), lockdir: path.join(raiz, "estado", "lock"), bin: path.join(raiz, "bin"),
    plan: "pro", autocompact: null, puestos: 3, tope: 10, ramWorkerMb: 2048, ramReservaMb: 6144, ramRecienMin: 3,
  } as unknown as Pa;
  const escribir = (rel: string, texto: string) => {
    mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
    writeFileSync(path.join(wt, rel), texto);
  };
  const paquete = (dir: string, scripts: Record<string, string>) => escribir(path.join(dir, "package.json"), JSON.stringify({ name: "x", scripts }));
  return { raiz, wt, pa, escribir, paquete, err: () => err };
}

test("la carpeta: la que dice el worker, la del brief, o la del package.json que tiene el script; nunca afuera del worktree", (t) => {
  const s = sandbox(t);
  s.paquete("app", { "check:changed": "x", test: "x" });
  s.paquete("windows", { test: "x" });
  s.escribir("app/src/a.ts", "");
  const de = (cmd: string, ...textos: string[]) => {
    const r = carpetaDelComando(cmd, s.wt, textos);
    return "cwd" in r ? path.relative(s.wt, r.cwd).split(path.sep).join("/") : `? ${r.motivo}`;
  };
  assert.equal(de("npm run check:changed", "desde `app/`: `npm run check:changed`"), "app");
  assert.equal(de("npm run check:changed"), "app", "sin que nadie lo diga, la busca");
  assert.equal(de("npm test", "`npm test` en `windows/`"), "windows");
  assert.equal(de("npm test", "cd app && npm test"), "app");
  assert.equal(de("npm test", "", "`npm test` desde windows/."), "windows", "si el worker no la dice, vale la del brief");
  assert.match(de("npm test"), /^\? hay varias carpetas con el script «test» \(app, windows\)/);
  assert.equal(de("npm run check:changed", "desde `windows/`"), "app", "la que dijo no tiene el script");
  assert.equal(de("npm test", "desde app/src"), "app/src", "npm sube hasta el package.json");
  assert.equal(de("npm test", `desde ${path.dirname(s.wt)}, desde ../`), "? hay varias carpetas con el script «test» (app, windows) y no dice cuál");
  assert.match(de("npm run no-esta"), /^\? no encontré el script «no-esta»/);
  assert.equal(de("cd app && npm test", "desde windows/"), "", "el comando ya dice dónde");
  assert.equal(de("node scripts/x.mjs"), "? no encontré el archivo «scripts/x.mjs»");
  s.escribir("app/scripts/x.mjs", "");
  assert.equal(de("CI=1 node scripts/x.mjs --rapido"), "app");
  assert.equal(de("pytest -q", "desde cero"), "", "«desde cero» no es una carpeta");
});

test("«npm run x desde app/» sin comillas: la carpeta no pasa como argumento", () => {
  assert.equal(comandoDelBrief("Cómo verificar: npm run check:changed desde app/ y mirar"), "npm run check:changed");
  assert.equal(comandoDelBrief('Cómo verificar: git log --grep="algo desde x"'), 'git log --grep="algo desde x"');
});

test("«no se pudo comprobar» cuando el motivo es de pa o del entorno; «FALLA» sólo si el chequeo dio mal", async (t) => {
  const s = sandbox(t);
  s.escribir("lento.mjs", "setInterval(() => {}, 1000);");
  s.escribir("rojo.mjs", 'console.log("✖ suma (3.1ms)"); process.exit(1);');
  const aviso = async (cmd: string, resultado = "VERIFICACION: ninguna", env = {}) =>
    avisoVerificacion(await repetirVerificacion({ ...s.pa, env: { ...s.pa.env, ...env } }, `Cómo verificar: ${cmd}`, s.wt, resultado, ""), resultado);
  assert.match(await aviso("npm run check:changed"), /^verificado por pa: no se pudo comprobar \(no encontré el script «check:changed»\)$/);
  assert.match(await aviso(`${NODE} lento.mjs`.replace(NODE, `./falta-esto`)), /no se pudo comprobar \(no encontré el archivo/);
  assert.match(await aviso("git no-existe-ese-comando"), /^verificado por pa: FALLA rc 1 /);
  assert.match(await aviso(`${NODE} rojo.mjs`, `VERIFICACION: node rojo.mjs\n✖ suma (12ms)\nDECISION: nada`), /^verificado por pa: FALLA rc 1 · coincide con VERIFICACION\n    │ ✖ suma/, "lo que tardó no cuenta para comparar");
  assert.match(await aviso(`${NODE} lento.mjs`, undefined, { PA_VERIFICAR_TOPE_S: "0.3" }), /no se pudo comprobar \(pasó el tope de 0 s\)$/);
  for (const [rc, salida, re] of [
    [254, "npm error code ENOENT\nnpm error enoent Could not read package.json: Error: ENOENT", /package\.json/],
    [1, 'npm error Missing script: "x"', /no existe el script «x»/],
    [127, "sh: 1: vitest: not found", /falta un programa: sh: 1: vitest: not found/],
    [124, "", /se venció el tiempo/],
    [1, "1 fail", /^$/],
  ] as const) assert.match(motivoPropio(rc, salida), re, String(rc));
});

test("los dos casos reales del 22/12: «desde `app/`, …» corre en app/ y da ok (antes, en la raíz: FALLA rc 254)", async (t) => {
  const s = sandbox(t);
  s.escribir("ok.mjs", 'console.log("check:changed: verde");');
  s.paquete("app", { "check:changed": "node ../ok.mjs" });
  s.paquete("windows", { test: "x" });
  const casos = [
    ["Cómo verificar: desde `app/`, `npm run check:changed` en segundo plano y esperalo (con la máquina cargada roza los 10 minutos). Si da un solo rojo, arreglalo.", "VERIFICACION: desde `app/`, `npm run check:changed`; después `npx vite build`:\n```\ncheck:changed: verde\n```"],
    ["Cómo verificar: desde `app/`, los pasos de `npm run check:changed` por separado y a la vez (los dos `tsc`, `node scripts/test.mjs` completo).", "VERIFICACION: después del último rebase, a la vez y desde `app/`: los dos `tsc --noEmit`:\n```\ncheck:changed: verde\n```"],
  ] as const;
  for (const [brief, resultado] of casos) {
    const v = await repetirVerificacion(s.pa, brief, s.wt, resultado, "");
    assert.deepEqual([v?.cmd, v?.cwd], ["npm run check:changed", path.join(s.wt, "app")]);
    assert.equal(avisoVerificacion(v, resultado), "verificado por pa: ok (rc 0) · coincide con VERIFICACION");
  }
  const falta = await repetirVerificacion(s.pa, "Cómo verificar: `cd no-esta && npm test`", s.wt, "", "");
  assert.equal(avisoVerificacion(falta, ""), "verificado por pa: no se pudo comprobar (no existe la carpeta del comando)");
});

// ---------------------------------------------------------------- el bloque, revisado

const bloque = (archivos: string, verificacion = "npm test\n# pass 3") => `RESULTADO: listo.\nARCHIVOS: ${archivos}\nVERIFICACION: ${verificacion}\nDECISION: nada\nSIGUE: nada\nFRENÓ: nada`;

test("revisar: qué partes faltan y si VERIFICACION no pega salida", () => {
  assert.deepEqual(partesQueFaltan(bloque("a")), []);
  assert.deepEqual(partesQueFaltan("**RESULTADO:** x\nARCHIVOS (2 commits): a\n- DECISIÓN: nada"), ["VERIFICACION", "SIGUE", "FRENÓ"]);
  for (const [v, sin] of [
    ["`npm test`", true],
    ["desde app/, `npm test`\n```\n$ npm test\n```", true],
    ["`npm test`\n```\n# pass 3\n```", false],
    ["\n```\n# pass 3\n```", false],
    ["`npm test` → `# pass 3`", false],
    ["ninguna, no hay nada que correr", false],
  ] as const) assert.equal(sinSalidaPegada(bloque("a", v)), sin, v);
});

test("revisar: ARCHIVOS contra lo que tocó la rama, sin avisar de más con las listas como las escriben", () => {
  const t = { rama: ["app/src/barra/X.tsx", "app/src/i18n/es.ts", "app/tests/x-largo.test.ts", "docs/reglas/a.md"], corrida: ["app/src/barra/X.tsx", "app/src/i18n/es.ts", "app/tests/x-largo.test.ts"] };
  const de = (a: string) => cotejarArchivos(bloque(a), t, "/r/wt");
  const nada = { sobran: [], faltan: [] };
  assert.deepEqual(de("`app/src/barra/X.tsx`, `app/src/i18n/es.ts`, `app/tests/x-largo.test.ts`"), nada);
  assert.deepEqual(de("\n- En `app/src/`: `barra/X.tsx` (nuevo), `i18n/{es,otro}.ts`\n- En `app/tests/`: `x-largo`"), { sobran: ["i18n/otro.ts"], faltan: [] });
  assert.deepEqual(de("app/src/barra/X.tsx, app/src/i18n/es.ts y app/tests/"), nada, "una carpeta sola cubre lo que tiene");
  assert.deepEqual(de("/r/wt/app/src/barra/X.tsx:12, `es.ts`, `x-*.test.ts`, docs/reglas/a.md"), nada, "lo de una corrida anterior se puede nombrar");
  assert.deepEqual(de("`app/src/barra/X.tsx`, `app/src/inventado.ts`"), { sobran: ["app/src/inventado.ts"], faltan: ["app/src/i18n/es.ts", "app/tests/x-largo.test.ts"] });
  assert.deepEqual(de("los principales: `X.tsx`"), nada, "la lista dice que no está entera");
  assert.deepEqual(de("`X.tsx`, `es.ts`, `x-largo.test.ts`\n- Capturas y `medir.mjs` en `~/.cache/x/`\n- No toqué `lanzar.ts`"), nada);
  assert.deepEqual(de("ninguno").faltan, t.corrida);
});

test("revisar: sale en el cierre con lo que dice git; lo traído de otra rama no se reclama y, si todo cierra, no dice nada", async (t) => {
  const s = sandbox(t);
  const git = (dir: string, fecha: string, ...a: string[]) =>
    execFileSync("git", ["-C", dir, "-c", "user.name=x", "-c", "user.email=x@x", "-c", "commit.gpgsign=false", ...a], { env: { ...process.env, GIT_AUTHOR_DATE: fecha }, stdio: "pipe" });
  const repo = path.join(s.raiz, "repo");
  mkdirSync(repo);
  git(repo, "2026-12-01T00:00:00Z", "init", "-q", "-b", "main");
  git(repo, "2026-12-01T00:00:00Z", "commit", "-q", "--allow-empty", "-m", "base");
  rmSync(s.wt, { recursive: true });
  git(repo, "2026-12-01T00:00:00Z", "worktree", "add", "-q", "-b", "rama", s.wt);
  const commit = (rel: string, fecha: string) => (s.escribir(rel, rel), git(s.wt, fecha, "add", rel), git(s.wt, fecha, "commit", "-q", "-m", rel));
  commit("traido.ts", "2026-12-02T00:00:00Z");
  commit("src/ñandú.ts", "2026-12-24T00:00:00Z");
  commit("src/b.ts", "2026-12-24T00:00:00Z");
  const pa = { ...s.pa, env: { ...s.pa.env, PA_CORRIDA: "20261222-000000-1" } } as Pa;
  const aviso = (r: string) => verificarBrief(pa, "Objetivo: x", s.wt, r, "");
  assert.equal(await aviso(bloque("src/ñandú.ts, src/b.ts")), "sin comando verificable");
  assert.equal(await aviso(bloque("src/b.ts, src/no.ts", "npm test").replace("\nSIGUE: nada", "")), "sin comando verificable\nrevisado por pa: falta SIGUE · VERIFICACION sin salida pegada · nombra y la rama no tocó: src/no.ts · tocó y no nombra: src/ñandú.ts");
});

// ---------------------------------------------------------------- devolverlo una vez

const TS = "20261222-000000-1";
const BLOQUE = "RESULTADO: listo.\nARCHIVOS: a\nVERIFICACION: node chequeo.mjs\nok\nDECISION: nada\nSIGUE: nada";

/** Corre la corrida entera (lanzarClaude) con un worker de mentira: `vueltas[i]` es lo que hace en la vuelta i. */
async function correr(s: ReturnType<typeof sandbox>, vueltas: ((lz: Lanzamiento) => Record<string, unknown> | number)[], c: Partial<Corrida> = {}) {
  s.escribir("chequeo.mjs", 'import { existsSync } from "node:fs"; const ok = existsSync("arreglado"); console.log(ok ? "ok" : "✖ falta arreglado"); process.exit(ok ? 0 : 1);');
  const tarea = `Objetivo: x\nCómo verificar: ${NODE} chequeo.mjs`;
  const corrida = {
    proyecto: "demo", slug: "demo", ts: TS, ruta: s.wt, rutaTrabajo: s.wt, rama: "", base: "", origen: "", puesto: "aca", leer: false, usaWorktree: true, tengoLock: true,
    modelo: "claude-sonnet-5-5", esfuerzo: "high", cuenta: "claude", tarea, tareaJefe: tarea, lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001", resume: false, conMcp: false,
    maxTurns: "50", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: true, ...c,
  } as Corrida;
  const vistas: { args: string[]; tarea: string; resume: boolean; maxTurns: string; tope?: string }[] = [];
  const ejecutar: NonNullable<OpcionesLanzar["ejecutar"]> = async (lz) => {
    vistas.push({ args: lz.args, tarea: lz.c.tarea, resume: lz.c.resume, maxTurns: lz.c.maxTurns, tope: lz.envClaude.PA_MAX_TURNS });
    writeFileSync(path.join(lz.dir, `${TS}.stream.jsonl`), `{"vuelta":${vistas.length}}\n`);
    const r = (vueltas[vistas.length - 1] ?? (() => assert.fail("una vuelta de más")))(lz);
    if (typeof r === "number") return r;
    writeFileSync(lz.out, JSON.stringify({ type: "result", num_turns: 20, total_cost_usd: 0.5, session_id: "11111111-0000-4000-8000-000000000001", result: BLOQUE, ...r }));
    return 0;
  };
  const rc = await lanzarClaude(s.pa, corrida, { senalesProceso: false, graciaProcesosMs: 0, ejecutar: conDevolucion(ejecutar) });
  const dir = path.join(s.pa.state, "demo");
  const j = JSON.parse(readFileSync(path.join(dir, `${TS}.json`), "utf8")) as { result: string; num_turns: number; total_cost_usd: number };
  const marca = /^verificacion=(.*)$/m.exec(readFileSync(path.join(dir, `${TS}.hilo`), "utf8"))?.[1];
  return { rc, vistas, j, marca, corrida, stream: readFileSync(path.join(dir, `${TS}.stream.jsonl`), "utf8") };
}
const nada = () => ({});
const arregla = (lz: Lanzamiento) => (writeFileSync(path.join(lz.c.rutaTrabajo, "arreglado"), ""), { num_turns: 4, total_cost_usd: 0.1 });

test("en rojo: se lo devuelve una vez, en la misma sesión, con la salida y los turnos que le quedan; arreglado, queda ok", async (t) => {
  const r = await correr(sandbox(t), [nada, arregla]);
  assert.equal(r.rc, 0);
  assert.equal(r.vistas.length, 2);
  const [, dos] = r.vistas;
  assert.match(dos!.tarea, /da rojo \(código 1\)[\s\S]*✖ falta arreglado/);
  assert.deepEqual([dos!.resume, dos!.maxTurns, dos!.tope], [true, "30", "30"]);
  assert.deepEqual(dos!.args.slice(-2), ["--resume", "11111111-0000-4000-8000-000000000001"]);
  assert.match(r.j.result, /^RESULTADO: listo\.\nverificado por pa: ok \(rc 0\) · arreglado al devolvérselo · coincide con VERIFICACION\n/);
  assert.deepEqual([r.j.num_turns, r.j.total_cost_usd, r.marca], [24, 0.6, "ok"]);
  assert.deepEqual([r.corrida.resume, r.corrida.maxTurns], [false, "50"], "la corrida vuelve a ser la de antes");
});

test("si sigue en rojo no hay tercera vuelta: queda marcada y el RESULTADO lo dice", async (t) => {
  const s = sandbox(t);
  const r = await correr(s, [nada, nada]);
  assert.equal(r.vistas.length, 2);
  assert.equal(r.marca, "rojo");
  let estado = "";
  await cmdEstado({ ...s.pa, io: { out: (x) => void (estado += x), err: () => {} } });
  assert.match(estado, new RegExp(`^EN ROJO +demo +\\(id: ${TS}, `, "m"), "pa --estado también");
  assert.match(r.j.result, /^RESULTADO: listo\.\nverificado por pa: FALLA rc 1 · se lo devolví una vez y sigue en rojo · /);
});

test("si pa se cae de golpe mientras el worker corrige, el RESULTADO que ya había dado sigue en la lista, dicho como el primero y en rojo", async (t) => {
  for (const motor of ["claude", "codex"]) {
    const s = sandbox(t);
    const copia = path.join(s.raiz, "como-quedo");
    // un corte de luz en la segunda vuelta deja el disco como está en ese momento, con el `.json` recién abierto o sin él
    const corte = (lz: Lanzamiento) => {
      if (motor === "claude") writeFileSync(lz.out, "");
      cpSync(s.pa.state, copia, { recursive: true });
      return arregla(lz);
    };
    const r = await correr(s, [nada, corte], motor === "codex" ? { motor, modelo: "codex:gpt-6.2-sol-high", tengoLock: false } : {});
    for (const f of readdirSync(copia)) if (f.endsWith(".running")) rmSync(path.join(copia, f));
    let dijo = "";
    assert.equal(await cmdHilos({ ...s.pa, state: copia, env: { ...s.pa.env, HOME: s.raiz }, io: { out: (x) => void (dijo += x), err: () => {} } }, ["--json", "--todo"]), 0);
    const h = (JSON.parse(dijo) as { hilos: Record<string, unknown>[] }).hilos.find((x) => x.id === TS)!;
    assert.deepEqual([h.estado, h.verificacion], ["entregado", "rojo"], motor);
    assert.match(String(h.resultado), /^\(Es el primer resultado: .*\) listo\.$/, motor);
    // y si la segunda vuelta termina, vale la segunda y no queda rastro de esto
    assert.match(r.j.result, /^RESULTADO: listo\.\nverificado por pa: ok/, motor);
    assert.deepEqual(readdirSync(path.join(s.pa.state, "demo")).filter((f) => /primera|segunda/.test(f)), [], motor);
  }
});

test("los turnos que le quedan se cuentan por respuestas del modelo: ni una por herramienta, ni las de un subagente, ni las de antes", async (t) => {
  const s = sandbox(t);
  const proj = path.join(s.raiz, "sesiones", "wt");
  mkdirSync(proj, { recursive: true });
  s.pa.env.PA_PROJ = path.dirname(proj);
  const linea = (id: string, ms: number, extra = {}) => JSON.stringify({ type: "assistant", timestamp: new Date(ms).toISOString(), message: { id, role: "assistant", content: [{ type: "tool_use", id: `${id}-t`, name: "Read", input: {} }] }, ...extra });
  const primera = () => {
    const a = Date.now() + 1000;
    // tres respuestas con seis herramientas cada una: `num_turns` da 20
    const propias = ["m1", "m2", "m3"].flatMap((id) => Array.from({ length: 6 }, () => linea(id, a)));
    writeFileSync(path.join(proj, "11111111-0000-4000-8000-000000000001.jsonl"), [linea("vieja", a - 86_400_000), ...propias, linea("sub", a, { isSidechain: true })].join("\n") + "\n");
    return {};
  };
  const r = await correr(s, [primera, arregla], { maxTurns: "22" });
  assert.equal(r.vistas.length, 2, "con 22 de tope usó 3: le quedan 19, no 2");
  assert.deepEqual([r.vistas[1]!.maxTurns, r.vistas[1]!.tope], ["19", "19"]);
});

test("con otro motor (sin sesión que retomar) va la tarea entera con lo que ya hizo, y el stream guarda las dos vueltas", async (t) => {
  const r = await correr(sandbox(t), [nada, arregla], { motor: "codex", modelo: "codex:gpt-6.2-sol-high", tengoLock: false } as Partial<Corrida>);
  assert.equal(r.vistas.length, 2);
  assert.equal(r.vistas[1]!.resume, false);
  assert.match(r.vistas[1]!.tarea, /^Objetivo: x\n[\s\S]*ESTA TAREA YA LA HICISTE[\s\S]*RESULTADO: listo\.[\s\S]*✖ falta arreglado/);
  assert.equal(r.stream, '{"vuelta":1}\n{"vuelta":2}\n');
  assert.equal(r.marca, "ok");
});

test("si la segunda vuelta se corta, vale el resultado que ya había dado, marcado en rojo", async (t) => {
  const r = await correr(sandbox(t), [nada, () => 1]);
  assert.equal(r.rc, 0);
  assert.match(r.j.result, /^RESULTADO: listo\.\nverificado por pa: FALLA rc 1 · se lo devolví y no llegó a terminar el arreglo · /);
  assert.equal(r.marca, "rojo");
});

test("no gasta otra vuelta: verde, lectura, sin comando, no repetible, sin turnos o frenado por falta de información", async (t) => {
  const casos: [string, Partial<Corrida>, () => Record<string, unknown>, RegExp][] = [
    ["lectura", { leer: true, usaWorktree: false }, nada, /sin comando verificable/],
    ["sin comando", { tareaJefe: "Objetivo: x" }, nada, /sin comando verificable/],
    ["no repetible", { tareaJefe: "Cómo verificar: npm run no-esta" }, nada, /no se pudo comprobar/],
    ["sin turnos", { maxTurns: "22" }, nada, /FALLA rc 1 · no se lo devolví: no le quedan turnos/],
    ["falta información", {}, () => ({ result: `${BLOQUE}\nFALTA: la clave del servidor` }), /FALLA rc 1 · no se lo devolví: frenó por falta de información/],
  ];
  for (const [nombre, c, vuelta, re] of casos) {
    const r = await correr(sandbox(t), [vuelta], c);
    assert.equal(r.vistas.length, 1, nombre);
    assert.match(r.j.result, re, nombre);
  }
  const s = sandbox(t);
  s.escribir("arreglado", "");
  const verde = await correr(s, [nada]);
  assert.deepEqual([verde.vistas.length, verde.marca], [1, "ok"]);
  assert.ok(!existsSync(path.join(s.pa.state, "demo", `${TS}.stream.jsonl.previo`)));
});

// ---------------------------------------------------------------- el turno de pruebas ocupado

const TURNO_TS = pathToFileURL(path.join(import.meta.dirname, "..", "electron", "turno.ts")).href;
const CARTEL = "turno: sigue ocupado; NO corrí nada y no es una falla. Volvé a correr el mismo comando (con el timeout largo del tool).";
/** Anota cada vez que corre en `veces` y sale 75 (con `dice`) las primeras `n`. */
const sale75 = (s: ReturnType<typeof sandbox>, n: number, dice = CARTEL) =>
  s.escribir("turno.mjs", `import { appendFileSync, readFileSync } from "node:fs"; appendFileSync("veces", "x"); if (readFileSync("veces", "utf8").length <= ${n}) { console.log(${JSON.stringify(dice)}); process.exit(75); } console.log("ok");`);
const veces = (s: ReturnType<typeof sandbox>) => readFileSync(path.join(s.wt, "veces"), "utf8").length;
const sinPausa = (s: ReturnType<typeof sandbox>) => ((s.pa.env.PA_VERIFICAR_PAUSA_S = "0.05"), s);

test("turno ocupado y después libre: pa repite y queda ok", async (t) => {
  const s = sinPausa(sandbox(t));
  sale75(s, 1);
  const v = await repetirVerificacion(s.pa, `Cómo verificar: ${NODE} turno.mjs`, s.wt, "", "");
  assert.equal(avisoVerificacion(v, ""), "verificado por pa: ok (rc 0) · sin salida reportada para comparar");
  assert.equal(veces(s), 2);
});

test("un 75 sin el cartel del turno es FALLA, y no se repite", async (t) => {
  const s = sinPausa(sandbox(t));
  sale75(s, 9, "algo dio mal");
  const v = await repetirVerificacion(s.pa, `Cómo verificar: ${NODE} turno.mjs`, s.wt, "", "");
  assert.match(avisoVerificacion(v, ""), /^verificado por pa: FALLA rc 75 /);
  assert.equal(veces(s), 1);
});

test("turno ocupado siempre (con la guardia de verdad): no se pudo comprobar, no se lo devuelve al worker y queda «ocupado»", async (t) => {
  const s = sinPausa(sandbox(t));
  const clave = `prueba-verif-${process.pid}`;
  // lo tiene otro proceso, hermano del verificador: un hijo del dueño no espera
  const dueno = spawn(process.execPath, ["--input-type=module", "-e", `import { tomarTurno } from ${JSON.stringify(TURNO_TS)}; await tomarTurno("otra batería", { env: { TRAMA_TURNO_CLAVE: ${JSON.stringify(clave)} } }); console.log("tomado"); setInterval(() => {}, 1000);`], { stdio: ["ignore", "pipe", "inherit"], env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot }, windowsHide: true });
  t.after(() => void dueno.kill());
  await new Promise<void>((ok) => dueno.stdout.once("data", () => ok()));
  Object.assign(s.pa.env, { TRAMA_TURNO_CLAVE: clave, TRAMA_TURNO_ESPERA_S: "0.05" });
  s.escribir("turno.mjs", `import { appendFileSync } from "node:fs"; import { turnoOSalir } from ${JSON.stringify(TURNO_TS)}; appendFileSync("veces", "x"); await turnoOSalir("prueba"); console.log("corrí");`);
  const r = await correr(s, [nada], { tareaJefe: `Cómo verificar: ${NODE} turno.mjs` });
  assert.equal(r.vistas.length, 1, "no se lo devuelve");
  assert.equal(veces(s), 3, "tres intentos");
  assert.match(r.j.result, /^RESULTADO: listo\.\nverificado por pa: no se pudo comprobar \(el turno de pruebas estaba ocupado\)\n/);
  assert.equal(r.marca, "ocupado");
  let estado = "";
  await cmdEstado({ ...s.pa, io: { out: (x) => void (estado += x), err: () => {} } });
  assert.doesNotMatch(estado, /EN ROJO/);
});

test("turno ocupado en el cierre sin devolución (auto-cierre por turnos): también queda «ocupado»", async (t) => {
  const s = sinPausa(sandbox(t));
  sale75(s, 9);
  let aviso = "";
  let visto: unknown;
  aviso = await verificarBrief(s.pa, `Cómo verificar: ${NODE} turno.mjs`, s.wt, BLOQUE, "", (v) => void (visto = v?.ocupado));
  assert.match(aviso, /no se pudo comprobar \(el turno de pruebas estaba ocupado\)/);
  assert.equal(visto, true);
});

test("el lanzamiento real pasa por la devolución (orquesta.ts)", () => {
  assert.match(readFileSync(new URL("../electron/cli/pa/orquesta.ts", import.meta.url), "utf8"), /ejecutar: conDevolucion\(conCompuerta\)/);
});

test("una frase en «Cómo verificar» no se corre: queda sin comando verificable", async (t) => {
  const s = sandbox(t);
  const de = (v: string) => comandoDelBrief(`Cómo verificar: ${v}\nNo tocar: z`, () => false, "linux");
  for (const prosa of [
    "python3 a.py y python3 b.py, pegá 2-6 líneas",
    "test de humo en la pantalla",
    "npm test y mirar la salida",
    ...(process.platform === "win32" ? [] : ["cargo test (con la guardia)"]), // lo descubre `sh -n`, que en Windows no está
    "git status tiene que quedar limpio",
    "node --version: que diga 22",
  ]) assert.equal(de(prosa), null, prosa);
  // el comando citado dentro de una frase es el que vale, también si la frase arranca como un comando
  assert.equal(de("test manual: corré `npm test` y mirá"), "npm test");
  assert.equal(de("`python3 a.py` y `python3 b.py`, pegá 2-6 líneas"), "python3 a.py");
  for (const cmd of ["npm run check:changed", "test -f a -o -f b", 'git log --grep "que la y el" -1', "cd app && npm test", "node x.mjs # el de la y"])
    assert.equal(de(cmd), cmd);
  assert.equal(await repetirVerificacion(s.pa, "Cómo verificar: python3 a.py y python3 b.py, pegá 2-6 líneas", s.wt, "", ""), null);
});
