// Pedazo 4 de docs/diseno/workers-en-otra-maquina.md (Arranque desacoplado):
// - Capacidad apagada por defecto (falla cerrado sin TRAMA_WORKERS_REMOTOS=1)
// - Id reservado reclamado una sola vez de forma atómica antes del fork (repetido y en paralelo)
// - Jefe remoto en `.jefe` y en el entorno, también en `--leer`
// - Corte al lanzador (SIGKILL) + repetición del pedido: un solo hijo sobrevive y deja todos los rastros con el mismo id
// - Filtro de esperas locales (`--esperar`, `--esperar-todos`) y `--seguir`: distinguen al jefe remoto de un SID local igual
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import {
  cmdEsperar,
  cmdEsperarTodos,
  ENV_ID_RESERVADO,
  ENV_JEFE_MAQUINA,
  ENV_WORKERS_REMOTOS,
  ID_RECLAMADO,
  lanzarAsync,
  reclamarIdReservado,
} from "../electron/cli/pa/async.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { leerCampo } from "../electron/cli/pa/corridas.ts";
import { prologo, Salida, type Env, type Pa } from "../electron/cli/pa/entorno.ts";
import { lanzarProyecto } from "../electron/cli/pa/orquesta.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { esperarHasta } from "./esperar.ts";
import { soloPosix } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-jefe-remoto-"));
after(() => rmSync(raiz, { recursive: true, force: true }));

let seq = 0;
function caja(extra: Env = {}): { pa: Pa; dir: string; base: string; out: () => string; err: () => string } {
  const base = path.join(raiz, `c${++seq}`);
  const state = path.join(base, "estado");
  const dir = path.join(state, "demo");
  mkdirSync(dir, { recursive: true });
  let o = "";
  let e = "";
  const env: Env = {
    HOME: base,
    USERPROFILE: base,
    PA_STATE: state,
    PA_JEFE: "",
    PA_JEFE_ID: "",
    PATH: process.env.PATH,
    ...extra,
  };
  const pa = prologo([], env, { out: (s) => (o += s), err: (s) => (e += s) });
  return { pa, dir, base, out: () => o, err: () => e };
}

function repoDemo(): { home: string; proy: string; state: string; registry: string; envBase: Env } {
  const base = path.join(raiz, `r${++seq}`);
  const home = path.join(base, "home");
  const proy = path.join(base, "demo");
  const state = path.join(base, "estado");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proy, { recursive: true });
  spawnSync("git", ["-C", proy, "init", "-q", "-b", "main"], { windowsHide: true });
  spawnSync("git", ["-C", proy, "-c", "user.email=a@b", "-c", "user.name=x", "commit", "-q", "--allow-empty", "-m", "init"], { windowsHide: true });
  const registry = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  const envBase: Env = {
    HOME: home,
    USERPROFILE: home,
    USER: "persona",
    XDG_CONFIG_HOME: path.join(home, ".config"),
    PA_STATE: state,
    PROYECTOS_REGISTRY: registry,
    TRAMA_MODELOS: path.join(home, "no-hay.json"),
    PA_JEFE: "",
    PA_JEFE_ID: "",
    PATH: process.env.PATH,
  };
  return { home, proy, state, registry, envBase };
}

const repartoFalso: Reparto = {
  ruta: "/falso/reparto",
  ejecutable: () => true,
  enfriado: async () => null,
  elegir: async () => ({ rc: 1, salida: "" }),
  tabla: async () => "",
  cuentaPara: async () => "",
  plan: () => 0,
};

const hijoFalso = (cuerpo: string) => [process.execPath, "-e", cuerpo];
const matarSiVive = (pid: number) => {
  if (!pid || pid <= 0) return;
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    /* ya salió */
  }
};

test("capacidad apagada por defecto: falla cerrado con jefe remoto en lanzarAsync, orquesta y esperas", async () => {
  const { pa, dir, err } = caja({ [ENV_JEFE_MAQUINA]: "laptop", PA_JEFE_ID: "sid-1", PA_JEFE: "Líder laptop" });
  const marca = path.join(dir, "corrio");
  const cuerpo = `require("fs").writeFileSync(${JSON.stringify(marca)},"1");`;

  await assert.rejects(
    lanzarAsync(pa, { proyecto: "demo", slug: "demo", dir, leer: false, hijoArgs: [], comando: hijoFalso(cuerpo) }),
    (e: unknown) => e instanceof Salida && e.codigo === 2,
  );
  assert.match(err(), /apagada por defecto/);
  assert.equal(existsSync(marca), false);

  // Con id reservado (por argumento o entorno) y jefe remoto, tampoco reclama ni forkea.
  const c2 = caja({ [ENV_JEFE_MAQUINA]: "laptop", PA_JEFE_ID: "sid-1", [ENV_ID_RESERVADO]: "20261211-053400-r0" });
  await assert.rejects(
    lanzarAsync(c2.pa, { proyecto: "demo", slug: "demo", dir: c2.dir, leer: false, hijoArgs: [], idReservado: "20261211-053400-r0", comando: hijoFalso(cuerpo) }),
    (e: unknown) => e instanceof Salida && e.codigo === 2,
  );
  assert.equal(existsSync(path.join(c2.dir, "20261211-053400-r0.reclamo")), false);
  assert.equal(existsSync(marca), false);

  // En orquesta (`main` + `lanzarProyecto`), también falla cerrado con código 2 antes de lanzar.
  const r = repoDemo();
  let errOrq = "";
  const deps: Deps = {
    reparto: () => repartoFalso,
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: { lanzar: lanzarProyecto({ comandoAsync: hijoFalso(cuerpo) }) },
  };
  const rc = await main(
    ["demo", "--async", "-m", "claude-sonnet-5-5", "tarea"],
    { ...r.envBase, [ENV_JEFE_MAQUINA]: "laptop", PA_JEFE_ID: "sid-1" },
    { out: () => {}, err: (s) => (errOrq += s) },
    deps,
  );
  assert.equal(rc, 2);
  assert.match(errOrq, /apagada por defecto/);
  assert.equal(existsSync(marca), false);

  // `--esperar` y `--esperar-todos` con `PA_JEFE_MAQUINA` y capacidad apagada fallan cerrado.
  writeFileSync(path.join(dir, "T1.log"), "");
  await assert.rejects(cmdEsperar(pa, ["demo"]), (e: unknown) => e instanceof Salida && e.codigo === 2);
  await assert.rejects(cmdEsperarTodos(pa, []), (e: unknown) => e instanceof Salida && e.codigo === 2);
});

test("validación estricta con capacidad encendida: rechaza máquina, SID o id reservado inválidos y conflictos", async () => {
  const casos: Array<[string, Env, string?]> = [
    ["máquina en mayúsculas", { [ENV_WORKERS_REMOTOS]: "1", [ENV_JEFE_MAQUINA]: "Laptop", PA_JEFE_ID: "sid-1" }],
    ["máquina con dos puntos", { [ENV_WORKERS_REMOTOS]: "1", [ENV_JEFE_MAQUINA]: "pc:1", PA_JEFE_ID: "sid-1" }],
    ["jefe remoto sin PA_JEFE_ID", { [ENV_WORKERS_REMOTOS]: "1", [ENV_JEFE_MAQUINA]: "laptop", PA_JEFE_ID: "" }],
    ["jefe remoto con salto de línea en SID", { [ENV_WORKERS_REMOTOS]: "1", [ENV_JEFE_MAQUINA]: "laptop", PA_JEFE_ID: "sid\njefe_maquina=otra" }],
    ["id reservado con traversal", { [ENV_WORKERS_REMOTOS]: "1", [ENV_ID_RESERVADO]: "../afuera" }],
    ["id reservado con punto inicial", { [ENV_WORKERS_REMOTOS]: "1", [ENV_ID_RESERVADO]: ".oculto" }],
    ["conflicto pedido vs env", { [ENV_WORKERS_REMOTOS]: "1", [ENV_ID_RESERVADO]: "20261211-053400-a" }, "20261211-053400-b"],
    ["conflicto PA_TS vs id reservado", { [ENV_WORKERS_REMOTOS]: "1", PA_TS: "20261211-053400-a", [ENV_ID_RESERVADO]: "20261211-053400-b" }],
  ];
  for (const [nombre, extra, idPed] of casos) {
    const { pa, dir } = caja(extra);
    await assert.rejects(
      lanzarAsync(pa, { proyecto: "demo", slug: "demo", dir, leer: false, hijoArgs: [], idReservado: idPed, comando: hijoFalso("process.exit(0)") }),
      (e: unknown) => e instanceof Salida && e.codigo === 2,
      nombre,
    );
  }
});

test("jefe remoto viaja en .jefe y en el entorno del hijo, tanto en writer como en --leer", async () => {
  for (const leer of [false, true]) {
    const id = leer ? "20261211-053500-leer1" : "20261211-053500-wr1";
    const { pa, dir } = caja({
      [ENV_WORKERS_REMOTOS]: "1",
      [ENV_JEFE_MAQUINA]: "laptop",
      PA_JEFE_ID: "sid-remoto-42",
      PA_JEFE: "Líder\nlaptop",
      TRAMA_LIDER_ETIQUETA: "123:456:abc",
    });
    const volcado = path.join(dir, `${id}.env.json`);
    const cuerpo = [
      `const fs=require("fs"),p=require("path");`,
      `const d=${JSON.stringify(dir)},ts=process.env.PA_TS;`,
      `fs.writeFileSync(${JSON.stringify(volcado)},JSON.stringify({`,
      `  ts,async:process.env.PA_ASYNC,jefe:process.env.PA_JEFE,jefeId:process.env.PA_JEFE_ID,`,
      `  jefeMaq:process.env.PA_JEFE_MAQUINA,idRes:process.env.PA_ID_RESERVADO??null,etiqueta:process.env.TRAMA_LIDER_ETIQUETA`,
      `}));`,
      `fs.writeFileSync(p.join(d,ts+".listo"),"salida=\\nrc=0\\nsid=\\n");`,
    ].join("");
    const ts = await lanzarAsync(pa, {
      proyecto: "demo",
      slug: "demo",
      dir,
      leer,
      idReservado: id,
      hijoArgs: ["demo", "--", "revisar"],
      pedido: { tarea: "revisar estado", modelo: "claude-sonnet-5-5", effort: "medium" },
      comando: hijoFalso(cuerpo),
    });
    assert.equal(ts, id);
    const jefeArch = path.join(dir, `${id}.jefe`);
    assert.equal(existsSync(jefeArch), true, `debe existir .jefe (leer=${leer})`);
    assert.equal(leerCampo(jefeArch, "jefe"), "Líder laptop");
    assert.equal(leerCampo(jefeArch, "jefe_id"), "sid-remoto-42");
    assert.equal(leerCampo(jefeArch, "jefe_maquina"), "laptop");
    assert.equal(leerCampo(jefeArch, "tarea"), "revisar estado");
    assert.equal(existsSync(path.join(dir, `${id}.leer`)), leer);
    assert.equal(leerCampo(path.join(dir, `${id}.reclamo`), "jefe_maquina"), "laptop");

    const recibido = JSON.parse(readFileSync(volcado, "utf8")) as Record<string, string | null>;
    assert.deepEqual(recibido, {
      ts: id,
      async: "1",
      jefe: "Líder laptop",
      jefeId: "sid-remoto-42",
      jefeMaq: "laptop",
      idRes: null,
      etiqueta: "",
    });
  }
});

test("id reservado se reclama una sola vez antes del fork: dos pedidos simultáneos y reintento tras muerte temprana", async () => {
  const id = "20261211-053600-unico";
  const { pa, dir } = caja({ [ENV_WORKERS_REMOTOS]: "1", [ENV_JEFE_MAQUINA]: "laptop", PA_JEFE_ID: "sid-1", PA_JEFE: "Laptop" });
  const contador = path.join(dir, "hijos.log");
  const cuerpo = [
    `const fs=require("fs"),p=require("path");`,
    `fs.appendFileSync(${JSON.stringify(contador)},process.pid+"\\n");`,
    `fs.writeFileSync(p.join(${JSON.stringify(dir)},process.env.PA_TS+".listo"),"salida=\\nrc=0\\nsid=\\n");`,
  ].join("");
  const pedido = { proyecto: "demo", slug: "demo", dir, leer: false, idReservado: id, hijoArgs: [], comando: hijoFalso(cuerpo) };
  const [r1, r2] = await Promise.allSettled([lanzarAsync(pa, pedido), lanzarAsync(pa, pedido)]);
  const ok = [r1, r2].filter((r) => r.status === "fulfilled");
  const rech = [r1, r2].filter((r) => r.status === "rejected") as PromiseRejectedResult[];
  assert.equal(ok.length, 1, "sólo uno puede ganar el reclamo");
  assert.equal(rech.length, 1, "el repetido debe fallar cerrado");
  assert.ok(rech[0]!.reason instanceof Salida && rech[0]!.reason.codigo === ID_RECLAMADO);
  // Tercer intento posterior también se rechaza sin forkar.
  await assert.rejects(lanzarAsync(pa, pedido), (e: unknown) => e instanceof Salida && e.codigo === ID_RECLAMADO);
  const lineas = readFileSync(contador, "utf8").trim().split("\n").filter(Boolean);
  assert.equal(lineas.length, 1, "se creó exactamente un hijo");

  // Si ya hay rastros previos de ese id sin `.reclamo`, tampoco se reclama ni se pisa.
  const idViejo = "20261211-053600-viejo";
  writeFileSync(path.join(dir, `${idViejo}.log`), "previo\n");
  assert.deepEqual(reclamarIdReservado(dir, idViejo, { leer: false, jefe: "Laptop", jefeId: "sid-1", jefeMaquina: "laptop" }), {
    ok: false,
    motivo: "rastro-existente",
  });
  assert.equal(existsSync(path.join(dir, `${idViejo}.reclamo`)), false);

  // Si el hijo muere antes de tomar puesto, `.reclamo` se conserva y un reintento NO forkea un segundo hijo.
  const idMuerto = "20261211-053600-muerto";
  const contMuerto = path.join(dir, "muerto.log");
  const muere = `require("fs").appendFileSync(${JSON.stringify(contMuerto)},"x\\n");process.exit(3);`;
  await assert.rejects(
    lanzarAsync(pa, { proyecto: "demo", slug: "demo", dir, leer: false, idReservado: idMuerto, hijoArgs: [], comando: hijoFalso(muere) }),
    (e: unknown) => e instanceof Salida && e.codigo === 1,
  );
  assert.equal(existsSync(path.join(dir, `${idMuerto}.reclamo`)), true);
  await assert.rejects(
    lanzarAsync(pa, { proyecto: "demo", slug: "demo", dir, leer: false, idReservado: idMuerto, hijoArgs: [], comando: hijoFalso(muere) }),
    (e: unknown) => e instanceof Salida && e.codigo === ID_RECLAMADO,
  );
  assert.equal(readFileSync(contMuerto, "utf8").trim().split("\n").filter(Boolean).length, 1);
});

test("cortar al lanzador (SIGKILL) y repetir el pedido: sobrevive un solo hijo y todos los rastros comparten el mismo id", { skip: soloPosix("señal SIGKILL al lanzador desacoplado") }, async () => {
  const id = "20261211-053700-corte1";
  const { base, dir, pa } = caja();
  const hijosLog = path.join(base, "hijos.jsonl");
  const arranco = path.join(base, "hijo-arranco");
  const soltar = path.join(base, "soltar-hijo");
  const asyncUrl = new URL("../electron/cli/pa/async.ts", import.meta.url).href;

  // Hijo desacoplado falso: anota su arranque, espera la señal de `soltar` y deja los rastros con `PA_TS`.
  const scriptHijo = path.join(base, "hijo.mjs");
  writeFileSync(
    scriptHijo,
    [
      `import { appendFileSync, existsSync, writeFileSync } from "node:fs";`,
      `import path from "node:path";`,
      `const dir = ${JSON.stringify(dir)};`,
      `const ts = process.env.PA_TS || "";`,
      `appendFileSync(${JSON.stringify(hijosLog)}, JSON.stringify({`,
      `  pid: process.pid, ts, jefeId: process.env.PA_JEFE_ID, jefeMaq: process.env.PA_JEFE_MAQUINA,`,
      `  etiqueta: process.env.TRAMA_LIDER_ETIQUETA, idRes: process.env.PA_ID_RESERVADO ?? null,`,
      `}) + "\\n");`,
      `writeFileSync(${JSON.stringify(arranco)}, String(process.pid));`,
      // espera-justificada: proceso hijo espera archivo de coordinación escrito por el test tras matar al lanzador
      `const fin = Date.now() + 15000;`,
      `while (!existsSync(${JSON.stringify(soltar)}) && Date.now() < fin) {`,
      `  await new Promise((r) => setTimeout(r, 20));`,
      `}`,
      `writeFileSync(path.join(dir, ts + ".puesto"), "1");`,
      `writeFileSync(path.join(dir, ts + ".corrida"), "proyecto=demo\\njefe=" + (process.env.PA_JEFE || "") + "\\njefe_id=" + (process.env.PA_JEFE_ID || "") + "\\njefe_maquina=" + (process.env.PA_JEFE_MAQUINA || "") + "\\n");`,
      `writeFileSync(path.join(dir, ts + ".listo"), "salida=\\nrc=0\\nsid=\\n");`,
    ].join("\n"),
  );

  // Lanzador independiente que llama a `lanzarAsync` con el id reservado.
  const scriptLanzador = path.join(base, "lanzador.mjs");
  writeFileSync(
    scriptLanzador,
    [
      `import { lanzarAsync } from ${JSON.stringify(asyncUrl)};`,
      `import { prologo, Salida } from ${JSON.stringify(new URL("../electron/cli/pa/entorno.ts", import.meta.url).href)};`,
      `const io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) };`,
      `const pa = prologo([], process.env, io);`,
      `try {`,
      `  await lanzarAsync(pa, {`,
      `    proyecto: "demo", slug: "demo", dir: ${JSON.stringify(dir)}, leer: false,`,
      `    idReservado: process.env.PA_ID_RESERVADO,`,
      `    hijoArgs: [], comando: [process.execPath, ${JSON.stringify(scriptHijo)}],`,
      `    vueltas: 400, pausaMs: 50,`,
      `  });`,
      `} catch (e) {`,
      `  if (e instanceof Salida) process.exit(e.codigo);`,
      `  throw e;`,
      `}`,
    ].join("\n"),
  );

  const envLanzador: NodeJS.ProcessEnv = {
    ...process.env,
    HOME: base,
    USERPROFILE: base,
    PA_STATE: pa.state,
    [ENV_WORKERS_REMOTOS]: "1",
    [ENV_ID_RESERVADO]: id,
    [ENV_JEFE_MAQUINA]: "laptop",
    PA_JEFE_ID: "sid-corte",
    PA_JEFE: "Líder laptop",
    TRAMA_LIDER_ETIQUETA: "777:888:zzz",
  };

  let pidHijo = 0;
  const lanz1 = spawn(process.execPath, [scriptLanzador], { env: envLanzador, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
  try {
    await esperarHasta(() => existsSync(arranco) && readFileSync(arranco, "utf8").trim().length > 0, { tope: 5000 });
    pidHijo = Number(readFileSync(arranco, "utf8").trim());
    assert.ok(pidHijo > 0);

    // Cortamos al lanzador a la fuerza mientras espera al hijo.
    const salio1 = new Promise<void>((res) => lanz1.once("exit", () => res()));
    lanz1.kill("SIGKILL");
    await salio1;

    // Repetimos el mismo pedido con otro lanzador: debe rechazarse sin crear un segundo hijo.
    const rep = spawnSync(process.execPath, [scriptLanzador], { env: envLanzador, encoding: "utf8", windowsHide: true, timeout: 10_000 });
    assert.equal(rep.status, ID_RECLAMADO, `stderr: ${rep.stderr}`);
    assert.match(rep.stderr, /ya fue reclamada/);

    // Soltamos al hijo único que sobrevivió al corte del lanzador y esperamos su cierre.
    writeFileSync(soltar, "1");
    await esperarHasta(() => existsSync(path.join(dir, `${id}.listo`)), { tope: 5000 });

    const lanzados = readFileSync(hijosLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>);
    assert.equal(lanzados.length, 1, "debe haber arrancado un solo hijo");
    assert.deepEqual(lanzados[0], {
      pid: pidHijo,
      ts: id,
      jefeId: "sid-corte",
      jefeMaq: "laptop",
      etiqueta: "",
      idRes: null,
    });
    for (const ext of ["reclamo", "jefe", "log", "pid", "puesto", "corrida", "listo"]) {
      assert.equal(existsSync(path.join(dir, `${id}.${ext}`)), true, `falta ${id}.${ext}`);
    }
    assert.equal(leerCampo(path.join(dir, `${id}.jefe`), "jefe_id"), "sid-corte");
    assert.equal(leerCampo(path.join(dir, `${id}.jefe`), "jefe_maquina"), "laptop");
  } finally {
    writeFileSync(soltar, "1");
    if (lanz1.exitCode === null && lanz1.signalCode === null) lanz1.kill("SIGKILL");
    matarSiVive(pidHijo);
  }
});

test("orquesta: --seguir local no retoma el casillero de un jefe remoto con el mismo SID, y --seguir --id remoto exige mismo jefe y máquina", async () => {
  const r = repoDemo();
  const dir = path.join(r.state, "demo");
  mkdirSync(dir, { recursive: true });
  const idRemoto = "20261211-053800-rem1";
  writeFileSync(path.join(r.state, "demo.session"), "ses-remota-1");
  writeFileSync(path.join(r.state, "demo.session.ts"), idRemoto);
  writeFileSync(path.join(dir, `${idRemoto}.sid`), "ses-remota-1");
  writeFileSync(path.join(dir, `${idRemoto}.corrida`), `ruta_trabajo=${r.proy}\nrama=\nbase=\nproyecto=demo\norigen=\nleer=0\npuesto=1\njefe=Laptop\njefe_id=sid-igual\njefe_maquina=laptop\n`);
  writeFileSync(path.join(dir, `${idRemoto}.jefe`), "jefe=Laptop\njefe_id=sid-igual\njefe_maquina=laptop\n");

  const deps: Deps = {
    reparto: () => repartoFalso,
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: { lanzar: lanzarProyecto() },
  };

  // Jefe LOCAL con el MISMO SID (`sid-igual`) intenta `--seguir` sin `--id`: bloqueado.
  let errLocal = "";
  const rcLocal = await main(
    ["demo", "--seguir", "-m", "claude-sonnet-5-5", "seguí"],
    { ...r.envBase, PA_JEFE: "PC", PA_JEFE_ID: "sid-igual" },
    { out: () => {}, err: (s) => (errLocal += s) },
    deps,
  );
  assert.equal(rcLocal, 2);
  assert.match(errLocal, /otro jefe \(Laptop@laptop\)/);

  // Jefe REMOTO de otra máquina (`dell`) con el mismo SID intenta `--seguir --id <idRemoto>`: bloqueado.
  let errOtraMaq = "";
  const rcOtraMaq = await main(
    ["demo", "--seguir", "--id", idRemoto, "-m", "claude-sonnet-5-5", "seguí"],
    { ...r.envBase, [ENV_WORKERS_REMOTOS]: "1", [ENV_JEFE_MAQUINA]: "dell", PA_JEFE: "Dell", PA_JEFE_ID: "sid-igual" },
    { out: () => {}, err: (s) => (errOtraMaq += s) },
    deps,
  );
  assert.equal(rcOtraMaq, 2);
  assert.match(errOtraMaq, /no pertenece al jefe remoto sid-igual@dell/);

  // Si el hijo de `--async` llega con `PA_ID_RESERVADO` todavía puesto, falla cerrado.
  let errHijo = "";
  const rcHijo = await main(
    ["demo", "-m", "claude-sonnet-5-5", "tarea"],
    { ...r.envBase, [ENV_WORKERS_REMOTOS]: "1", PA_ASYNC: "1", PA_TS: "20261211-053800-h1", [ENV_ID_RESERVADO]: "20261211-053800-h1" },
    { out: () => {}, err: (s) => (errHijo += s) },
    deps,
  );
  assert.equal(rcHijo, 2);
  assert.match(errHijo, /PA_ID_RESERVADO no va en el hijo/);
});

test("orquesta con --async: propaga PA_ID_RESERVADO y PA_JEFE_MAQUINA y rechaza un repetido antes de forkar", async () => {
  const r = repoDemo();
  const dir = path.join(r.state, "demo");
  mkdirSync(dir, { recursive: true });
  const id = "20261211-053900-orq1";
  const marcas = path.join(dir, "orq-hijos.log");
  const cuerpo = [
    `const fs=require("fs"),p=require("path");`,
    `fs.appendFileSync(${JSON.stringify(marcas)},process.env.PA_TS+"|"+process.env.PA_JEFE_MAQUINA+"\\n");`,
    `fs.writeFileSync(p.join(${JSON.stringify(dir)},process.env.PA_TS+".listo"),"salida=\\nrc=0\\nsid=\\n");`,
  ].join("");
  // `claude --version` falso para que `claudeSano` pase sin depender del claude real.
  const claudeOk = path.join(r.home, process.platform === "win32" ? "claude.cmd" : "claude");
  writeFileSync(claudeOk, process.platform === "win32" ? "@echo 9.9.9\r\n" : "#!/bin/sh\necho 9.9.9\n", { mode: 0o755 });
  const deps: Deps = {
    reparto: () => repartoFalso,
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: { lanzar: lanzarProyecto({ claude: claudeOk, comandoAsync: hijoFalso(cuerpo) }) },
  };
  const envRemoto: Env = {
    ...r.envBase,
    [ENV_WORKERS_REMOTOS]: "1",
    [ENV_ID_RESERVADO]: id,
    [ENV_JEFE_MAQUINA]: "laptop",
    PA_JEFE: "Líder laptop",
    PA_JEFE_ID: "sid-orq",
  };
  let out1 = "";
  let err1 = "";
  const rc1 = await main(["demo", "--async", "--leer", "-m", "claude-sonnet-5-5", "leé el repo"], envRemoto, { out: (s) => (out1 += s), err: (s) => (err1 += s) }, deps);
  assert.equal(rc1, 0, err1);
  assert.match(out1, new RegExp(`--id ${id}`));
  assert.equal(leerCampo(path.join(dir, `${id}.jefe`), "jefe_maquina"), "laptop");
  assert.equal(leerCampo(path.join(dir, `${id}.jefe`), "jefe_id"), "sid-orq");
  assert.equal(readFileSync(marcas, "utf8").trim(), `${id}|laptop`);

  // Repetición del mismo pedido con el mismo id reservado: corta con ID_RECLAMADO y no forkea de nuevo.
  let err2 = "";
  const rc2 = await main(["demo", "--async", "--leer", "-m", "claude-sonnet-5-5", "leé el repo"], envRemoto, { out: () => {}, err: (s) => (err2 += s) }, deps);
  assert.equal(rc2, ID_RECLAMADO);
  assert.match(err2, /ya fue reclamada/);
  assert.equal(readFileSync(marcas, "utf8").trim().split("\n").length, 1);
});

test("esperas locales (--esperar y --esperar-todos) distinguen jefe remoto de un SID local igual y no roban corridas remotas", async () => {
  const { pa: paLocal, dir, out, err } = caja({ PA_JEFE: "Líder PC", PA_JEFE_ID: "sid-igual" });
  // R1: writer remoto terminado con el MISMO SID que el jefe local.
  writeFileSync(path.join(dir, "R1.pid"), "999999999");
  writeFileSync(path.join(dir, "R1.log"), "");
  writeFileSync(path.join(dir, "R1.jefe"), "jefe=Laptop\njefe_id=sid-igual\njefe_maquina=laptop\n");
  writeFileSync(path.join(dir, "R1.listo"), "salida=\nrc=0\nsid=\n");

  // R2: writer remoto VIVO (pid del proceso actual para simular proceso vivo) con el MISMO SID.
  writeFileSync(path.join(dir, "R2.pid"), String(process.pid));
  writeFileSync(path.join(dir, "R2.log"), "");
  writeFileSync(path.join(dir, "R2.jefe"), "jefe=Laptop\njefe_id=sid-igual\njefe_maquina=laptop\n");
  writeFileSync(path.join(paLocal.state, "demo.running"), `pid=${process.pid}\npa_pid=${process.pid}\ninicio=1\nproyecto=demo\nid=R2\njefe=Laptop\njefe_id=sid-igual\njefe_maquina=laptop\n`);

  // R3: corrida `--leer` remota terminada con el MISMO SID.
  writeFileSync(path.join(dir, "R3.pid"), "999999999");
  writeFileSync(path.join(dir, "R3.log"), "");
  writeFileSync(path.join(dir, "R3.leer"), "");
  writeFileSync(path.join(dir, "R3.jefe"), "jefe=Laptop\njefe_id=sid-igual\njefe_maquina=laptop\n");
  writeFileSync(path.join(dir, "R3.listo"), "salida=\nrc=0\nsid=\n");

  // L1: writer LOCAL terminado con el mismo SID.
  writeFileSync(path.join(dir, "L1.pid"), "999999999");
  writeFileSync(path.join(dir, "L1.log"), "");
  writeFileSync(path.join(dir, "L1.jefe"), "jefe=Líder PC\njefe_id=sid-igual\n");
  writeFileSync(path.join(dir, "L1.listo"), "salida=\nrc=0\nsid=\n");

  // 1) `--esperar demo` local (aun con capacidad remota apagada) entrega SÓLO L1; R1 y R3 siguen en `.listo`.
  const rc1 = await cmdEsperar(paLocal, ["demo"], { pausaMs: 10 });
  assert.equal(rc1, 0);
  assert.match(out(), /corrida L1/);
  assert.equal(existsSync(path.join(dir, "L1.entregado")), true);
  assert.equal(existsSync(path.join(dir, "R1.listo")), true, "R1 remoto no debe entregarse a una espera local");
  assert.equal(existsSync(path.join(dir, "R3.listo")), true, "R3 remoto no debe entregarse a una espera local");

  // 2) Segundo `--esperar demo` local: aunque R1 está listo y R2 está vivo, no son locales → sale 1 y no sugiere R3.
  await assert.rejects(cmdEsperar(paLocal, ["demo"], { pausaMs: 10 }), (e: unknown) => e instanceof Salida && e.codigo === 1);
  assert.match(err(), /nada pendiente en 'demo'/);
  assert.doesNotMatch(err(), /R3/);
  assert.equal(existsSync(path.join(dir, "R1.listo")), true);

  // 3) `--esperar-todos` local (con SID igual): sólo cobra L2 local, ignora R1, R2 y R3 (también el `--leer` remoto).
  writeFileSync(path.join(dir, "L2.pid"), "999999999");
  writeFileSync(path.join(dir, "L2.log"), "");
  writeFileSync(path.join(dir, "L2.jefe"), "jefe=Líder PC\njefe_id=sid-igual\n");
  writeFileSync(path.join(dir, "L2.listo"), "salida=\nrc=0\nsid=\n");
  let outTodos = "";
  const paTodos: Pa = { ...paLocal, io: { out: (s) => (outTodos += s), err: () => {} } };
  const rcTodos = await cmdEsperarTodos(paTodos, [], { pausaMs: 10 });
  assert.equal(rcTodos, 0);
  assert.match(outTodos, /corrida L2/);
  assert.doesNotMatch(outTodos, /R1|R2|R3/);
  assert.equal(existsSync(path.join(dir, "R1.listo")), true);
  assert.equal(existsSync(path.join(dir, "R3.listo")), true);

  // 4) Incluso una espera local SIN jefe (`PA_JEFE_ID=""`) nunca roba corridas de un jefe remoto.
  let errSinJefe = "";
  const paSinJefe: Pa = { ...paLocal, env: { ...paLocal.env, PA_JEFE: "", PA_JEFE_ID: "" }, io: { out: () => {}, err: (s) => (errSinJefe += s) } };
  await assert.rejects(cmdEsperar(paSinJefe, ["demo"], { pausaMs: 10 }), (e: unknown) => e instanceof Salida && e.codigo === 1);
  assert.equal(await cmdEsperarTodos(paSinJefe, [], { pausaMs: 10 }), 1);
  assert.equal(existsSync(path.join(dir, "R1.listo")), true);
  assert.equal(existsSync(path.join(dir, "R3.listo")), true);
  assert.match(errSinJefe, /nada pendiente en 'demo'/);
});

test("orquesta en hijo desacoplado (--leer con jefe remoto): reconstruye .pid y .jefe si el lanzador cayó antes y conserva el mismo id", async () => {
  const r = repoDemo();
  const dir = path.join(r.state, "demo");
  mkdirSync(dir, { recursive: true });
  const id = "20261211-054000-hijo1";
  let vistoEnvMaq = "";
  let vistoTs = "";
  const deps: Deps = {
    reparto: () => repartoFalso,
    claudeConSesion: () => true,
    esEjecutable: () => true,
    proyecto: {
      lanzar: lanzarProyecto({
        senalesProceso: false,
        ejecutar: async (lz) => {
          vistoEnvMaq = lz.pa.env[ENV_JEFE_MAQUINA] ?? "";
          vistoTs = lz.c.ts;
          writeFileSync(
            lz.out,
            JSON.stringify({
              type: "result",
              subtype: "success",
              is_error: false,
              session_id: lz.c.sid,
              result: "RESULTADO: revisado\nARCHIVOS: ninguno\nVERIFICACION: lectura\n  ok\nDECISION: nada\nSIGUE: nada",
              num_turns: 1,
              duration_ms: 50,
            }),
          );
          return 0;
        },
      }),
    },
  };
  let err = "";
  const rc = await main(
    ["demo", "--leer", "-m", "claude-sonnet-5-5", "revisá el código"],
    {
      ...r.envBase,
      [ENV_WORKERS_REMOTOS]: "1",
      PA_ASYNC: "1",
      PA_TS: id,
      [ENV_JEFE_MAQUINA]: "laptop",
      PA_JEFE: "Líder laptop",
      PA_JEFE_ID: "sid-hijo",
    },
    { out: () => {}, err: (s) => (err += s) },
    deps,
  );
  assert.equal(rc, 0, err);
  assert.equal(vistoTs, id);
  assert.equal(vistoEnvMaq, "laptop");
  assert.equal(readFileSync(path.join(dir, `${id}.pid`), "utf8").trim(), String(process.pid));
  assert.equal(leerCampo(path.join(dir, `${id}.jefe`), "jefe_maquina"), "laptop");
  assert.equal(leerCampo(path.join(dir, `${id}.jefe`), "jefe_id"), "sid-hijo");
  assert.equal(existsSync(path.join(dir, `${id}.leer`)), true);
  assert.equal(existsSync(path.join(dir, `${id}.corrida`)), true);
  assert.equal(existsSync(path.join(dir, `${id}.hilo`)), true);
  assert.equal(existsSync(path.join(dir, `${id}.listo`)), true);
});
