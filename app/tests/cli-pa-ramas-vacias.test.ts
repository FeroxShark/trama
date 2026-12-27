// Ramas vacías de workers: cierre automático (ok, error, cortada/130, matada), protecciones (sucio, commits, otro
// worktree, worker vivo, nunca -D), retomar con --seguir --id recreando desde base o main, red de seguridad en --ramas-podar
// y arranque (prepararWorktree), y sin cambios para --leer, --aca ni proyectos sin git.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { tomar } from "../electron/cli/base/lock.ts";
import { cmdEsperar } from "../electron/cli/pa/async.ts";
import { prologo, Salida, type Env, type Pa } from "../electron/cli/pa/entorno.ts";
import { lanzarClaude, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { relanzarPorCupo } from "../electron/cli/pa/cupo.ts";
import { llamadaDe, type Llamada } from "../electron/cli/pa/politica.ts";
import { podarRamasVaciasDeProyecto, podarRamaVaciaPorCorrida } from "../electron/cli/pa/worktrees.ts";
import { testPosix } from "./plataforma.ts";
import { cmdLimpiar } from "../electron/cli/pa/limpiar.ts";
import { cerrarRunningMuerto, matarRun } from "../electron/cli/pa/matar.ts";
import { cmdIntegrar, cmdRamas, cmdRamasPodar } from "../electron/cli/pa/ramas.ts";
import { fijarProyecto } from "../electron/cli/pa/ramas-base.ts";
import { lineaRama as lineaRamaEsperar } from "../electron/cli/pa/resultado.ts";
import { lineaRama as lineaRamaLanzar } from "../electron/cli/pa/resultado-lanzar.ts";
import {
  leerCampo,
  prepararWorktree,
  puestoParaRetomar,
  wtDePuesto,
  type Proyecto,
} from "../electron/cli/pa/worktrees.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raizGlobal = realpathSync(carpetaTemporal("pa-ramas-vacias-"));
after(() => rmSync(raizGlobal, { recursive: true, force: true }));

let seq = 0;

function armar(extra: Env = {}) {
  const raiz = path.join(raizGlobal, `c-${++seq}`);
  const state = path.join(raiz, "estado");
  const ruta = path.join(raiz, "demo");
  mkdirSync(ruta, { recursive: true });
  mkdirSync(path.join(state, "demo"), { recursive: true });
  const git = (cwd: string, ...a: string[]) =>
    spawnSync("git", ["-C", cwd, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  git(ruta, "init", "-q", "-b", "main");
  git(ruta, "config", "user.email", "a@b");
  git(ruta, "config", "user.name", "x");
  writeFileSync(path.join(ruta, "base.txt"), "v1\n");
  git(ruta, "add", "base.txt");
  git(ruta, "commit", "-q", "-m", "init");

  let out = "";
  let err = "";
  const reg = path.join(raiz, "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: ruta }] }));
  const env: Env = {
    HOME: raiz,
    USERPROFILE: raiz,
    PA_STATE: state,
    PA_PROJ: path.join(raiz, "proj"),
    PROYECTOS_REGISTRY: reg,
    TRAMA_EMPUJE: path.join(raiz, "no-empuje.json"),
    GIT_AUTHOR_NAME: "x",
    GIT_AUTHOR_EMAIL: "a@b",
    GIT_COMMITTER_NAME: "x",
    GIT_COMMITTER_EMAIL: "a@b",
    PATH: process.env.PATH ?? "",
    ...extra,
  };
  const pa = prologo([], env, { out: (s) => (out += s), err: (s) => (err += s) });
  const proy = (ts: string, motor?: string): Proyecto => ({
    pa,
    proyecto: "demo",
    ruta,
    slug: "demo",
    dir: path.join(state, "demo"),
    ts,
    motor,
  });
  const existeRama = (rama: string) => git(ruta, "rev-parse", "-q", "--verify", `refs/heads/${rama}`).status === 0;
  const headDe = (cwd: string) => git(cwd, "rev-parse", "--abbrev-ref", "HEAD").stdout.trim();
  return {
    raiz,
    state,
    ruta,
    dir: path.join(state, "demo"),
    pa,
    proy,
    git,
    existeRama,
    headDe,
    out: () => out,
    err: () => err,
    limpiarIo: () => {
      out = "";
      err = "";
    },
  };
}

function corridaBase(s: ReturnType<typeof armar>, ts: string, t: { rutaTrabajo: string; rama: string; base: string; usaWorktree: boolean }, o: Partial<Corrida> = {}): Corrida {
  return {
    proyecto: "demo",
    slug: "demo",
    ts,
    ruta: s.ruta,
    rutaTrabajo: t.rutaTrabajo,
    rama: t.rama,
    base: t.base,
    origen: "",
    puesto: t.usaWorktree ? "1" : "aca",
    leer: false,
    usaWorktree: t.usaWorktree,
    tengoLock: true,
    modelo: "claude-sonnet-5-5",
    esfuerzo: "high",
    cuenta: "claude",
    tarea: "revisar",
    tareaJefe: "revisar",
    lanzo: "jefe",
    sid: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`,
    resume: false,
    conMcp: false,
    maxTurns: "50",
    maxBudget: "",
    autocompact: "",
    baseDelta: [],
    jefe: "",
    jefeId: "",
    async: false,
    ...o,
  };
}

const RES_OK = JSON.stringify({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "RESULTADO: revisé todo, sin cambios.\nARCHIVOS: ninguno\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: nada",
  session_id: "00000000-0000-4000-8000-000000000099",
  num_turns: 2,
  duration_ms: 1500,
  total_cost_usd: 0.01,
});

test("corrida terminada bien sin commits y árbol limpio: borra la rama, deja detached, conserva .corrida y RESULTADO dice «no cambió nada» sin --descartar", async () => {
  const s = armar();
  const ts = "20261217-100000-101";
  const t = await prepararWorktree(s.proy(ts), "", "1");
  assert.equal(t.codigo, 0);
  assert.equal(s.existeRama(t.rama), true);

  const c = corridaBase(s, ts, t, { async: true });
  const rc = await lanzarClaude(s.pa, c, {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.out, RES_OK);
      return 0;
    },
  });
  assert.equal(rc, 0);
  assert.equal(s.existeRama(t.rama), false, "la rama vacía se borró");
  assert.equal(s.headDe(t.rutaTrabajo), "HEAD", "el worktree quedó en HEAD suelto");
  assert.equal(existsSync(path.join(s.dir, `${ts}.corrida`)), true, "se conserva el .corrida");
  assert.match(s.out(), /no cambió nada/i);
  assert.doesNotMatch(s.out(), /--descartar/);

  // tanto resultado-lanzar.ts (primer plano) como resultado.ts (--esperar) dicen «no cambió nada» sin --descartar
  const json = path.join(s.dir, `${ts}.json`);
  const l1 = await lineaRamaLanzar(json, s.pa.env);
  const l2 = await lineaRamaEsperar(s.pa, json);
  assert.match(l1, /no cambió nada/i);
  assert.doesNotMatch(l1, /--descartar/);
  assert.equal(l2, l1);
});

test("aviso de rama vacía después de limpiar el build listado como archivos sueltos", async () => {
  const s = armar();
  const ts = "20261217-100010-102";
  const t = await prepararWorktree(s.proy(ts), "", "1");
  assert.equal(t.codigo, 0);
  // Git puede listar los archivos sueltos uno por uno. Antes de limpiar el build,
  // worktreeLimpio no reconoce «__pycache__/out.js» como el directorio de build «__pycache__».
  assert.equal(s.git(s.ruta, "config", "status.showUntrackedFiles", "all").status, 0);
  const dist = path.join(t.rutaTrabajo, "__pycache__");
  mkdirSync(dist);
  writeFileSync(path.join(dist, "out.js"), "x");
  assert.equal(s.git(t.rutaTrabajo, "status", "--porcelain").stdout.trim(), "?? __pycache__/out.js");
  const rc = await lanzarClaude(s.pa, corridaBase(s, ts, t), {
    senalesProceso: false,
    ejecutar: async (l) => (writeFileSync(l.out, RES_OK), 0),
  });
  assert.equal(rc, 0);
  assert.equal(existsSync(dist), false);
  assert.equal(s.existeRama(t.rama), false);
  assert.equal(leerCampo(path.join(s.dir, `${ts}.corrida`), "rama_vacia"), "1");
  assert.match(s.out(), /no cambió nada/i);
  assert.doesNotMatch(s.out(), /--descartar/);
});

test("corrida que falla (rc 1), corta por señal (130) o por límite (76) sin commits y árbol limpio: borra la rama", async () => {
  const s = armar();
  // 1) error rc 1
  const ts1 = "20261217-100100-101";
  const t1 = await prepararWorktree(s.proy(ts1), "", "1");
  const rc1 = await lanzarClaude(s.pa, corridaBase(s, ts1, t1), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.err, "fallo del motor\n");
      return 1;
    },
  });
  assert.equal(rc1, 1);
  assert.equal(s.existeRama(t1.rama), false);
  assert.equal(s.headDe(t1.rutaTrabajo), "HEAD");
  assert.equal(existsSync(path.join(s.dir, `${ts1}.corrida`)), true);

  // 2) cortada (AbortSignal -> rc 130)
  const ts2 = "20261217-100200-102";
  const t2 = await prepararWorktree(s.proy(ts2), "", "1");
  const ac = new AbortController();
  const rc2 = await lanzarClaude(s.pa, corridaBase(s, ts2, t2), {
    senalesProceso: false,
    senal: ac.signal,
    ejecutar: async () => {
      ac.abort();
      return 130;
    },
  });
  assert.equal(rc2, 130);
  assert.equal(s.existeRama(t2.rama), false);
  assert.equal(s.headDe(t2.rutaTrabajo), "HEAD");

  // 3) límite de sesión (76)
  const ts3 = "20261217-100300-103";
  const t3 = await prepararWorktree(s.proy(ts3), "", "1");
  const rc3 = await lanzarClaude(s.pa, corridaBase(s, ts3, t3), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.out, JSON.stringify({ is_error: true, result: "You've hit your session limit · resets 7pm (UTC)" }));
      return 1;
    },
  });
  assert.equal(rc3, 76);
  assert.equal(s.existeRama(t3.rama), false);
});

test("matar (--matar / --parar sobre .running muerto) borra la rama vacía si el árbol está limpio", async () => {
  const s = armar();
  const ts = "20261217-100400-104";
  const t = await prepararWorktree(s.proy(ts), "", "1");
  writeFileSync(path.join(s.dir, `${ts}.corrida`), `ruta_trabajo=${t.rutaTrabajo}\nrama=${t.rama}\nbase=${t.base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  const run = path.join(s.state, "demo.running");
  writeFileSync(run, `proyecto=demo\nid=${ts}\nruta=${s.ruta}\nruta_trabajo=${t.rutaTrabajo}\nrama=${t.rama}\npuesto=1\nleer=0\npid=999999999\npa_pid=999999998\n`);

  assert.equal(await matarRun(s.pa, run, { vive: () => false, arbolDe: () => [], delSid: () => [], escala: 0 }), 0);
  assert.equal(s.existeRama(t.rama), false, "matarRun borra la rama vacía limpia");
  assert.equal(s.headDe(t.rutaTrabajo), "HEAD");

  // cerrarRunningMuerto (camino de --parar sobre .running obsoleto) también la borra
  const ts2 = "20261217-100410-105";
  const t2 = await prepararWorktree(s.proy(ts2), "", "1");
  writeFileSync(path.join(s.dir, `${ts2}.corrida`), `ruta_trabajo=${t2.rutaTrabajo}\nrama=${t2.rama}\nbase=${t2.base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  const run2 = path.join(s.state, "demo.running");
  writeFileSync(run2, `proyecto=demo\nid=${ts2}\nruta=${s.ruta}\nruta_trabajo=${t2.rutaTrabajo}\nrama=${t2.rama}\npuesto=1\nleer=0\npid=999999999\npa_pid=999999998\n`);
  await cerrarRunningMuerto(s.dir, run2, ts2, s.pa);
  assert.equal(s.existeRama(t2.rama), false);
});

test("protecciones: con archivos sin commitear o con commits NO se borra, y el rescate de huérfanos corre antes", async () => {
  const s = armar();
  // 1) sin commitear -> no se borra; la próxima corrida en el puesto lo rescata como huérfano antes de podar
  const ts1 = "20261217-100500-201";
  const t1 = await prepararWorktree(s.proy(ts1), "", "1");
  const rc1 = await lanzarClaude(s.pa, corridaBase(s, ts1, t1), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(path.join(t1.rutaTrabajo, "borrador.txt"), "sin commitear\n");
      writeFileSync(l.out, RES_OK);
      return 0;
    },
  });
  assert.equal(rc1, 0);
  assert.equal(s.existeRama(t1.rama), true, "con cambios sin commitear la rama NO se borra");
  assert.equal(s.headDe(t1.rutaTrabajo), t1.rama);
  assert.equal(readFileSync(path.join(t1.rutaTrabajo, "borrador.txt"), "utf8"), "sin commitear\n");

  // arranca otra corrida en el puesto 1: rescata el huérfano en t1.rama y NO la borra
  const ts2 = "20261217-100600-202";
  const t2 = await prepararWorktree(s.proy(ts2), "", "1");
  assert.equal(t2.codigo, 0);
  assert.equal(s.existeRama(t1.rama), true, "el rescate commiteó el huérfano antes de podar");
  assert.match(s.git(s.ruta, "log", "-1", "--format=%s", t1.rama).stdout, /huérfano/);

  // 2) con commit propio -> no se borra y RESULTADO pide --integrar
  s.limpiarIo();
  const rc2 = await lanzarClaude(s.pa, corridaBase(s, ts2, t2), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(path.join(t2.rutaTrabajo, "hecho.txt"), "ok\n");
      s.git(t2.rutaTrabajo, "add", "hecho.txt");
      s.git(t2.rutaTrabajo, "commit", "-q", "-m", "cambio real");
      writeFileSync(l.out, RES_OK);
      return 0;
    },
  });
  assert.equal(rc2, 0);
  assert.equal(s.existeRama(t2.rama), true);
  assert.match(s.out(), /--integrar/);
});

test("protecciones: checkouteada en otro worktree o con worker vivo NO se toca", async () => {
  const s = armar();
  // 1) checkouteada en un worktree ajeno (fuera de pa)
  const tsAjeno = "20261217-100700-301";
  const base = s.git(s.ruta, "rev-parse", "HEAD").stdout.trim();
  const ramaAjena = `pa/demo/${tsAjeno}`;
  const wtAjeno = path.join(s.raiz, "wt-ajeno");
  s.git(s.ruta, "worktree", "add", "-q", "-b", ramaAjena, wtAjeno, base);
  writeFileSync(path.join(s.dir, `${tsAjeno}.corrida`), `ruta_trabajo=${wtAjeno}\nrama=${ramaAjena}\nbase=${base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);

  // 2) worker vivo (su pid es process.pid y su puesto está tomado por lock)
  const tsVivo = "20261217-100710-302";
  const tVivo = await prepararWorktree(s.proy(tsVivo), "", "2");
  writeFileSync(path.join(s.dir, `${tsVivo}.corrida`), `ruta_trabajo=${tVivo.rutaTrabajo}\nrama=${tVivo.rama}\nbase=${tVivo.base}\nproyecto=demo\norigen=\nleer=0\npuesto=2\n`);
  writeFileSync(path.join(s.dir, `${tsVivo}.pid`), String(process.pid));
  const lPuesto2 = await tomar(path.join(s.pa.lockdir, "demo@2"), { plat: s.pa.plat, env: s.pa.env });
  assert.ok(lPuesto2);
  try {
    await cmdRamasPodar(fijarProyecto(s.pa, "demo", s.ruta));
    assert.equal(s.existeRama(ramaAjena), true, "checkouteada en worktree ajeno: no se toca");
    assert.equal(s.existeRama(tVivo.rama), true, "worker vivo: no se toca");
  } finally {
    await lPuesto2.liberar();
  }
});

test("--seguir --id de una corrida cuya rama vacía se borró recrea la rama desde su base o desde main y permite integrar", async () => {
  const s = armar();
  const ts = "20261217-100800-401";
  const t1 = await prepararWorktree(s.proy(ts), "", "2");
  const rc1 = await lanzarClaude(s.pa, corridaBase(s, ts, t1, { puesto: "2" }), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.out, RES_OK);
      return 0;
    },
  });
  assert.equal(rc1, 0);
  assert.equal(s.existeRama(t1.rama), false);
  assert.equal(existsSync(path.join(s.dir, `${ts}.corrida`)), true);

  // main avanza mientras tanto
  writeFileSync(path.join(s.ruta, "main-nuevo.txt"), "m\n");
  s.git(s.ruta, "add", "main-nuevo.txt");
  s.git(s.ruta, "commit", "-q", "-m", "main avanzo");

  // --seguir --id vuelve al puesto 2 y recrea la rama desde su base original
  const tsSeg = "20261217-100900-402";
  const xSeg = s.proy(tsSeg);
  assert.equal(await puestoParaRetomar(xSeg, ts), "2");
  const tSeg = await prepararWorktree(xSeg, ts, "2");
  assert.equal(tSeg.codigo, 0);
  assert.equal(tSeg.rama, t1.rama);
  assert.equal(tSeg.base, t1.base);
  assert.equal(s.existeRama(t1.rama), true);
  assert.equal(s.headDe(tSeg.rutaTrabajo), t1.rama);
  assert.equal(s.git(s.ruta, "rev-parse", t1.rama).stdout.trim(), t1.base, "recreada desde su base");

  // ahora sí commitea y se integra
  const rcSeg = await lanzarClaude(s.pa, corridaBase(s, tsSeg, tSeg, { puesto: "2", origen: ts }), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(path.join(tSeg.rutaTrabajo, "seguido.txt"), "si\n");
      s.git(tSeg.rutaTrabajo, "add", "seguido.txt");
      s.git(tSeg.rutaTrabajo, "commit", "-q", "-m", "ahora si commiteo");
      writeFileSync(l.out, RES_OK);
      return 0;
    },
  });
  assert.equal(rcSeg, 0);
  assert.equal(s.existeRama(t1.rama), true);
  assert.equal(await cmdIntegrar(fijarProyecto(s.pa, "demo", s.ruta), ts), 0, s.err());
  assert.equal(readFileSync(path.join(s.ruta, "seguido.txt"), "utf8"), "si\n");

  // Caso B: base inexistente -> recrea desde main
  const tsSinBase = "20261217-101000-403";
  const tB = await prepararWorktree(s.proy(tsSinBase), "", "1");
  await lanzarClaude(s.pa, corridaBase(s, tsSinBase, tB), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.out, RES_OK);
      return 0;
    },
  });
  assert.equal(s.existeRama(tB.rama), false);
  // simulamos que el commit base desapareció del repo
  const cPath = path.join(s.dir, `${tsSinBase}.corrida`);
  writeFileSync(cPath, readFileSync(cPath, "utf8").replace(/^base=.*$/m, "base=deadbeefdeadbeefdeadbeefdeadbeefdeadbeef"));
  const headMain = s.git(s.ruta, "rev-parse", "HEAD").stdout.trim();
  assert.equal(await puestoParaRetomar(s.proy("20261217-101100-404"), tsSinBase), "1");
  const tRec = await prepararWorktree(s.proy("20261217-101100-404"), tsSinBase, "1");
  assert.equal(tRec.codigo, 0);
  assert.equal(tRec.base, headMain);
  assert.equal(s.git(s.ruta, "rev-parse", tB.rama).stdout.trim(), headMain, "recreada desde main cuando falta la base");
  assert.equal(leerCampo(cPath, "base"), headMain);
});

test("red de seguridad (kill -9 / corte de luz): --ramas-podar y el arranque podan vacías de corridas muertas sin tocar sucias ni con commits", async () => {
  const s = armar();
  // simulamos 2 corridas que murieron por kill -9 (sin pasar por alSalir)
  // (la limpia va última: el arranque de la otra ya la podaría)
  const tsSucia = "20261217-101210-502";
  const tSucia = await prepararWorktree(s.proy(tsSucia), "", "2");
  writeFileSync(path.join(s.dir, `${tsSucia}.corrida`), `ruta_trabajo=${tSucia.rutaTrabajo}\nrama=${tSucia.rama}\nbase=${tSucia.base}\nproyecto=demo\norigen=\nleer=0\npuesto=2\n`);
  writeFileSync(path.join(tSucia.rutaTrabajo, "wip.txt"), "en curso\n");

  const tsMuerta1 = "20261217-101200-501";
  const tM1 = await prepararWorktree(s.proy(tsMuerta1), "", "1");
  writeFileSync(path.join(s.dir, `${tsMuerta1}.corrida`), `ruta_trabajo=${tM1.rutaTrabajo}\nrama=${tM1.rama}\nbase=${tM1.base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  writeFileSync(path.join(s.dir, `${tsMuerta1}.pid`), "999999999");

  // --ramas sólo lista: la vacía sigue y la nombra
  s.limpiarIo();
  assert.equal(await cmdRamas(fijarProyecto(s.pa, "demo", s.ruta)), 0);
  assert.equal(s.existeRama(tM1.rama), true, "--ramas no borra nada");
  assert.match(s.out(), new RegExp(`rama\\(s\\) sin commits .*${tsMuerta1}`));

  // --ramas-podar poda la muerta limpia (y la saca de HEAD en puesto 1) pero NO toca la sucia en puesto 2
  s.limpiarIo();
  assert.equal(await cmdRamasPodar(fijarProyecto(s.pa, "demo", s.ruta)), 0);
  assert.equal(s.out(), `pa: borré ${tM1.rama}: no tenía commits.\n`);
  assert.equal(s.existeRama(tM1.rama), false, "--ramas-podar podó la vacía de corrida muerta");
  assert.equal(s.headDe(tM1.rutaTrabajo), "HEAD");
  assert.equal(existsSync(path.join(s.dir, `${tsMuerta1}.corrida`)), true, "se conserva .corrida");
  assert.equal(s.existeRama(tSucia.rama), true, "--ramas-podar NO tocó la rama con cambios sin commitear");

  // arranque de otra corrida (prepararWorktree) poda una vacía muerta que quedó en otro puesto libre
  const tsMuerta3 = "20261217-101220-503";
  const tM3 = await prepararWorktree(s.proy(tsMuerta3), "", "3");
  writeFileSync(path.join(s.dir, `${tsMuerta3}.corrida`), `ruta_trabajo=${tM3.rutaTrabajo}\nrama=${tM3.rama}\nbase=${tM3.base}\nproyecto=demo\norigen=\nleer=0\npuesto=3\n`);
  assert.equal(s.existeRama(tM3.rama), true);

  const tsNueva = "20261217-101230-504";
  const tNueva = await prepararWorktree(s.proy(tsNueva), "", "1");
  assert.equal(tNueva.codigo, 0);
  assert.equal(s.existeRama(tM3.rama), false, "el arranque podó la vacía muerta del puesto 3");
  assert.equal(s.existeRama(tSucia.rama), true, "el arranque NO tocó la sucia del puesto 2");
  assert.equal(s.existeRama(tNueva.rama), true, "la rama de la corrida nueva queda intacta");
});

test("cmdEsperar al detectar corrida muerta (rc 82) poda su rama vacía limpia", async () => {
  const s = armar();
  const ts = "20261217-101300-601";
  const t = await prepararWorktree(s.proy(ts), "", "1");
  writeFileSync(path.join(s.dir, `${ts}.corrida`), `ruta_trabajo=${t.rutaTrabajo}\nrama=${t.rama}\nbase=${t.base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  writeFileSync(path.join(s.dir, `${ts}.pid`), "999999999");
  writeFileSync(path.join(s.dir, `${ts}.puesto`), "1");
  writeFileSync(path.join(s.dir, `${ts}.log`), "");

  let rc = 0;
  try {
    await cmdEsperar(s.pa, ["demo", "--id", ts], { pausaMs: 10 });
  } catch (e) {
    assert.ok(e instanceof Salida);
    rc = e.codigo;
  }
  assert.equal(rc, 82);
  assert.equal(s.existeRama(t.rama), false, "cmdEsperar (82) podó la rama vacía de la corrida muerta");
});

test("no cambia nada para --leer, --aca ni proyectos sin git", async () => {
  const s = armar();
  const sinGit = path.join(s.raiz, "sin-git");
  mkdirSync(sinGit, { recursive: true });

  // --leer
  const tLeer = await prepararWorktree(s.proy("20261217-101400-701"), "", "1", { leer: true });
  assert.equal(tLeer.usaWorktree, false);
  const rcLeer = await lanzarClaude(s.pa, corridaBase(s, "20261217-101400-701", tLeer, { leer: true, puesto: "" }), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.out, RES_OK);
      return 0;
    },
  });
  assert.equal(rcLeer, 0);

  // --aca
  const tAca = await prepararWorktree(s.proy("20261217-101410-702"), "", "aca");
  assert.equal(tAca.usaWorktree, false);
  const rcAca = await lanzarClaude(s.pa, corridaBase(s, "20261217-101410-702", tAca, { puesto: "aca" }), {
    senalesProceso: false,
    ejecutar: async (l) => {
      writeFileSync(l.out, RES_OK);
      return 0;
    },
  });
  assert.equal(rcAca, 0);

  // sin git
  const pSinGit: Proyecto = { ...s.proy("20261217-101420-703"), ruta: sinGit, slug: "sin-git", dir: path.join(s.state, "sin-git") };
  mkdirSync(pSinGit.dir, { recursive: true });
  const tSin = await prepararWorktree(pSinGit, "", "1");
  assert.equal(tSin.usaWorktree, false);
  assert.equal(tSin.rama, "");
  assert.equal(s.git(s.ruta, "branch", "--list", "pa/demo/*").stdout.trim(), "");
});

test("pa --limpiar --si marca rama_vacia=1 al borrar una rama vacía vieja para que --seguir --id funcione", async () => {
  const s = armar();
  const vieja = "20250101-100000-801";
  const base = s.git(s.ruta, "rev-parse", "HEAD").stdout.trim();
  const rama = `pa/demo/${vieja}`;
  s.git(s.ruta, "branch", rama, base);
  const wt1 = wtDePuesto(s.proy(vieja), "1");
  mkdirSync(path.dirname(wt1), { recursive: true });
  s.git(s.ruta, "worktree", "add", "-q", "--detach", wt1, base);
  const cPath = path.join(s.dir, `${vieja}.corrida`);
  writeFileSync(cPath, `ruta_trabajo=${wt1}\nrama=${rama}\nbase=${base}\nproyecto=demo\norigen=\nleer=0\npuesto=1\n`);
  utimesSync(cPath, new Date("2025-01-01T10:00:00Z"), new Date("2025-01-01T10:00:00Z"));

  assert.equal(await cmdLimpiar(s.pa, ["--si", "--dias", "7"]), 0);
  assert.equal(s.existeRama(rama), false);
  assert.equal(existsSync(cPath), true);
  assert.equal(await puestoParaRetomar(s.proy("20261217-101500-802"), vieja), "1");
  const tRec = await prepararWorktree(s.proy("20261217-101500-802"), vieja, "1");
  assert.equal(tRec.codigo, 0);
  assert.equal(s.existeRama(rama), true);
});

test("encadenado de --seguir --id sin commits, --integrar conserva .corrida, nunca -D, build/caché cuenta limpio y --seguir vivo protege la rama", async () => {
  const s = armar();

  // 1) --seguir --id que tampoco commitea: vuelve a borrar la rama, marca ambos .corrida y permite seguir de nuevo
  const ts1 = "20261217-102000-901";
  const t1 = await prepararWorktree(s.proy(ts1), "", "1");
  await lanzarClaude(s.pa, corridaBase(s, ts1, t1), {
    senalesProceso: false,
    ejecutar: async (l) => (writeFileSync(l.out, RES_OK), 0),
  });
  assert.equal(s.existeRama(t1.rama), false);

  // --integrar sobre una vacía ya borrada: sale 1 y NO borra .corrida
  s.limpiarIo();
  assert.equal(await cmdIntegrar(fijarProyecto(s.pa, "demo", s.ruta), ts1), 1);
  assert.match(s.err(), /no cambió nada/);
  assert.equal(existsSync(path.join(s.dir, `${ts1}.corrida`)), true);

  const ts2 = "20261217-102100-902";
  const t2 = await prepararWorktree(s.proy(ts2), ts1, "1");
  assert.equal(t2.codigo, 0);
  assert.equal(s.existeRama(t1.rama), true);
  // build dir suelto no impide borrar la rama vacía
  mkdirSync(path.join(t2.rutaTrabajo, "__pycache__"), { recursive: true });
  writeFileSync(path.join(t2.rutaTrabajo, "__pycache__", "out.js"), "x");
  s.limpiarIo();
  await lanzarClaude(s.pa, corridaBase(s, ts2, t2, { origen: ts1 }), {
    senalesProceso: false,
    ejecutar: async (l) => (writeFileSync(l.out, RES_OK), 0),
  });
  assert.equal(s.existeRama(t1.rama), false, "el segundo --seguir sin commits vuelve a borrar la rama");
  assert.match(s.out(), /no cambió nada/i);
  assert.doesNotMatch(s.out(), /--descartar/);
  assert.equal(leerCampo(path.join(s.dir, `${ts1}.corrida`), "rama_vacia"), "1");
  assert.equal(leerCampo(path.join(s.dir, `${ts2}.corrida`), "rama_vacia"), "1");
  assert.equal(await puestoParaRetomar(s.proy("20261217-102200-903"), ts1), "1");
  assert.equal(await puestoParaRetomar(s.proy("20261217-102200-903"), ts2), "1");

  // 2) nunca -D: si main reescribió historia y base ya no es ancestro de main, NO se borra
  const tsNoAnc = "20261217-102300-904";
  const tNoAnc = await prepararWorktree(s.proy(tsNoAnc), "", "1");
  s.git(s.ruta, "commit", "-q", "--amend", "-m", "init reescrito");
  await lanzarClaude(s.pa, corridaBase(s, tsNoAnc, tNoAnc), {
    senalesProceso: false,
    ejecutar: async (l) => (writeFileSync(l.out, RES_OK), 0),
  });
  assert.equal(s.existeRama(tNoAnc.rama), true, "sin ancestro en main (branch -d se negaría): no se fuerza -D");

  // 3) --seguir vivo protege la rama aunque el pid de la corrida raíz ya murió
  const tsRaiz = "20261217-102400-905";
  const tRaiz = await prepararWorktree(s.proy(tsRaiz), "", "2");
  writeFileSync(path.join(s.dir, `${tsRaiz}.corrida`), `ruta_trabajo=${tRaiz.rutaTrabajo}\nrama=${tRaiz.rama}\nbase=${tRaiz.base}\nproyecto=demo\norigen=\nleer=0\npuesto=2\n`);
  writeFileSync(path.join(s.dir, `${tsRaiz}.pid`), "999999999");
  const tsHijo = "20261217-102410-906";
  writeFileSync(path.join(s.dir, `${tsHijo}.corrida`), `ruta_trabajo=${tRaiz.rutaTrabajo}\nrama=${tRaiz.rama}\nbase=${tRaiz.base}\nproyecto=demo\norigen=${tsRaiz}\nleer=0\npuesto=2\n`);
  writeFileSync(path.join(s.dir, `${tsHijo}.pid`), String(process.pid));
  await cmdRamasPodar(fijarProyecto(s.pa, "demo", s.ruta));
  assert.equal(s.existeRama(tRaiz.rama), true, "un --seguir vivo protege la rama de la corrida raíz");
});

for (const modo of ["otro motor la retoma", "espera el reinicio"] as const) {
  testPosix(`corte por cupo sin commits, ${modo}: la rama no se poda hasta que la corrida termina`, async () => {
    const espera = modo === "espera el reinicio";
    const s = armar(espera ? { PA_ASYNC: "1" } : {});
    const ts = `20261217-12${espera ? "01" : "00"}00-120`;
    const t = await prepararWorktree(s.proy(ts), "", "1");
    const rep = path.join(s.raiz, "reparto");
    const oferta = espera
      ? `n=$(grep -c '^--tipo' '${s.raiz}/llamadas'); if [ "$n" = 1 ]; then echo '{"modelo":"codex:gpt-6.2-sol-high","todo_lleno":true,"vuelve_antes":"2026-12-17T15:00:00Z"}'; else echo '{"modelo":"codex:gpt-6.2-sol-high","motivo":"volvió"}'; fi`
      : `echo '{"modelo":"gemini-4-neon-high","motivo":"con cupo"}'`;
    writeFileSync(rep, `#!/bin/sh\necho "$*" >> '${s.raiz}/llamadas'\ncase "$1" in\n--agotar) echo "grupo agotado hasta 2026-12-17T15:00:00Z";;\n--tipo) ${oferta};;\nesac\n`);
    chmodSync(rep, 0o755);
    s.pa.env.PA_REPARTO = rep;
    // lo que puede correr al lado en cualquier momento: la poda por corrida (pa --matar, --esperar) y la de todo el proyecto (otro pa)
    const barrer = async (cuando: string) => {
      assert.equal(await podarRamaVaciaPorCorrida(s.pa, "demo", ts, s.ruta), false, cuando);
      assert.deepEqual(await podarRamasVaciasDeProyecto(s.proy("20261217-130000-999")), [], cuando);
      assert.equal(s.existeRama(t.rama), true, cuando);
      assert.equal(s.headDe(t.rutaTrabajo), t.rama, cuando);
    };
    let ahora = Date.parse("2026-12-17T14:30:00Z");
    let esperas = 0;
    const reloj = { ahora: () => ahora, dormir: async (ms: number) => {
      if (!esperas++) await barrer("esperando el reinicio");
      ahora += Math.max(ms, 600_000);
    } };
    const ok = async () => "";
    const l = { ...llamadaDe({} as never), repartoTipoRelanzable: "codigo-multi", modelo: "codex:gpt-6.2-sol-high" } as Llamada;
    const gancho = relanzarPorCupo(s.pa, l, { chequearCodex: ok, chequearDsh: ok, chequearGemini: ok }, reloj);
    const motores: string[] = [];
    const rc = await lanzarClaude(s.pa, corridaBase(s, ts, t, { motor: "codex", modelo: "codex:gpt-6.2-sol-high", esfuerzo: "", cuenta: "", async: espera }), {
      senalesProceso: false,
      ganchos: {
        relanzarPorCupo: async (lz, i) => {
          await barrer("entre el corte y el relanzamiento");
          return gancho(lz, i);
        },
      },
      ejecutar: async (lz, o) => {
        motores.push(lz.c.modelo);
        o.alArrancar(999_999_999); // el motor ya murió cuando pa decide: sólo pa sigue vivo
        if (motores.length === 1) {
          writeFileSync(lz.err, "You've hit your usage limit. Try again later.");
          writeFileSync(lz.out, JSON.stringify({ type: "result", is_error: true, result: "You've hit your usage limit." }));
          return 1;
        }
        assert.equal(s.headDe(t.rutaTrabajo), t.rama, "el que la retoma arranca en la misma rama");
        writeFileSync(path.join(t.rutaTrabajo, "hecho.txt"), "x");
        s.git(t.rutaTrabajo, "add", "hecho.txt");
        s.git(t.rutaTrabajo, "commit", "-qm", "hecho por el segundo");
        writeFileSync(lz.err, "");
        writeFileSync(lz.out, RES_OK);
        return 0;
      },
    });
    assert.equal(rc, 0, s.err());
    assert.equal(esperas > 0, espera);
    assert.deepEqual(motores, ["codex:gpt-6.2-sol-high", espera ? "codex:gpt-6.2-sol-high" : "gemini-4-neon-high"]);
    assert.equal(s.git(s.ruta, "log", "-1", "--format=%s", t.rama).stdout.trim(), "hecho por el segundo");
  });
}
