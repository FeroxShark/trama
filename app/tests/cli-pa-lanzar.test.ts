// lanzar.ts y resultado-lanzar.ts (etapa 6 del port de pa). Los parsers del bloque del worker se comparan con las funciones del bash
// (sacadas de motor/bin/pa por patrón de texto); lo demás (settings de Windows, .ultimo/.listo de al_salir, hora de reset) se
// prueba directo. El recorrido entero contra el bash está en tests/paridad/lanzar.test.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { testPosix } from "./plataforma.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { alSalir, argsCierre, argsClaude, armarLanzamiento, configClaudeDe, contratoClaude, entornoClaude, entornoBase, envDeLaLlamada, HERRAMIENTAS_LEER, lanzarClaude, lineaSkillsDiseno, promptDe, guardarSesion, settingsWorker, skillsDisenoInstaladas, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { plataformaActual } from "../electron/rutas.ts";
import { anotarTablero, faltaParaLider, medir } from "../electron/cli/pa/ganchos.ts";
import { campoDe, decisionEsNada, epochReset, verificadoDe } from "../electron/cli/pa/resultado-lanzar.ts";
import { avisoVerificacion, comandoDelBrief } from "../electron/cli/pa/objetivo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const PA = path.join(import.meta.dirname, "..", "..", "motor", "bin", "pa");

/** Una función del bash (de `nombre() {` hasta la primera `}` sola en su línea). */
function funcionBash(nombre: string): string {
  const ls = readFileSync(PA, "utf8").split("\n");
  const i = ls.findIndex((l) => l.startsWith(`${nombre}() {`));
  assert.ok(i >= 0, `no encontré ${nombre} en motor/bin/pa`);
  const j = ls.findIndex((l, k) => k > i && l === "}");
  return ls.slice(i, j + 1).join("\n");
}

const TEXTOS = [
  "RESULTADO: hice x.\nARCHIVOS: a.ts\nDECISION: nada\nSIGUE: nada",
  "**RESULTADO:** hice x.\n**DECISIÓN:** Decidir si se borra la tabla.\nSIGUE: publicar",
  "RESULTADO: y\nDECISION:\n\nDecidir algo\nen dos líneas\n\notro párrafo\nSIGUE: nada",
  "- DECISION: nada. Supuestos: ninguno\n- SIGUE: integrar",
  "texto suelto con decision: no DECISION: elegir A SIGUE: B",
  "sin bloque",
  "",
  "RESULTADO: z\nVERIFICACION: `npm test`\n  ok 12\nDECISION: nada",
  "RESULTADO: z\n**Verificación:** ninguna, no había tests\nDECISION: nada",
  "RESULTADO: z\nVERIFICACION:\nSIGUE: nada",
  "RESULTADO: z\nVERIFICACION: N/A\nDECISION: **nada**.",
  "DECISION: " + "á".repeat(450),
];

testPosix("campo_de, decision_es_nada y verificado_de dan lo mismo que el bash", () => {
  const dir = carpetaTemporal("lanzar-campos-");
  const guion = [funcionBash("campo_de"), funcionBash("decision_es_nada"), funcionBash("verificacion_de"), funcionBash("verificado_de"), 'res="$(cat "$1")"',
    `printf '%s\\x1f' "$(campo_de 'DECISI(O|Ó)N' <<<"$res")" "$(campo_de 'DECISI(O|Ó)N' todo <<<"$res")" "$(campo_de SIGUE <<<"$res")"`,
    `decision_es_nada "$(campo_de 'DECISI(O|Ó)N' <<<"$res")" && printf '1\\x1f' || printf '0\\x1f'`,
    `verificado_de <<<"$res" && printf 1 || printf 0`].join("\n");
  writeFileSync(path.join(dir, "g.sh"), guion);
  for (const t of TEXTOS) {
    writeFileSync(path.join(dir, "t"), t);
    const r = spawnSync("bash", [path.join(dir, "g.sh"), path.join(dir, "t")], { encoding: "utf8", env: { ...process.env, LC_ALL: "C.UTF-8" } });
    assert.equal(r.status, 0, r.stderr);
    const ts = [campoDe("DECISI(O|Ó)N", t), campoDe("DECISI(O|Ó)N", t, true), campoDe("SIGUE", t), decisionEsNada(campoDe("DECISI(O|Ó)N", t)) ? "1" : "0", verificadoDe(t) ? "1" : "0"];
    assert.deepEqual(ts, r.stdout.split("\x1f"), `con ${JSON.stringify(t)}`);
  }
});

test("epochReset: la próxima vez que sea esa hora, en la zona del texto", () => {
  const ahora = Date.UTC(2026, 9, 28, 12, 0, 0);
  assert.equal(epochReset("You've hit your session limit · resets 7pm (UTC)", { TZ: "UTC" }, ahora), Date.UTC(2026, 9, 28, 19, 0) / 1000);
  assert.equal(epochReset("resets 9am (UTC)", { TZ: "UTC" }, ahora), Date.UTC(2026, 9, 29, 9, 0) / 1000);
  assert.equal(epochReset("resets 5:30pm (America/Argentina/Buenos_Aires)", { TZ: "UTC" }, ahora), Date.UTC(2026, 9, 28, 20, 30) / 1000);
  assert.equal(epochReset("resets 12am (UTC)", { TZ: "UTC" }, ahora), Date.UTC(2026, 9, 29, 0, 0) / 1000);
  assert.equal(epochReset("sin hora", { TZ: "UTC" }, ahora), null);
});

test("extrae el primer comando de Cómo verificar y se queda dentro de esa sección", () => {
  assert.equal(comandoDelBrief("Objetivo: npm start\nCómo verificar: cd app && npm test\nNo tocar: git status"), "cd app && npm test");
  assert.equal(comandoDelBrief("**Cómo verificar:** Corré `npm test` y revisá la salida"), "npm test");
  assert.equal(comandoDelBrief("### Cómo verificar:\r\n```sh\r\n$ CI=1 pnpm test\r\nnpm run lint\r\n```"), "CI=1 pnpm test");
  assert.equal(comandoDelBrief('Cómo verificar: "C:\\Mi carpeta\\prueba.cmd" /q'), '"C:\\Mi carpeta\\prueba.cmd" /q');
  assert.equal(comandoDelBrief("Cómo verificar: mirar el test y su salida\n- verificar-proyecto --breve", (n) => n === "verificar-proyecto"), "verificar-proyecto --breve");
  assert.equal(comandoDelBrief("Cómo verificar: mirar el formulario\nNo tocar: `npm test`"), null);
  assert.equal(comandoDelBrief("No tocar: npm test"), null);
});

test("arma el aviso con el código, el cotejo de la evidencia y la cola de un fallo", () => {
  const reporte = "RESULTADO: listo\nVERIFICACION: `npm test`\n```text\nprimero\ntercero\n```\nDECISION: nada";
  assert.equal(avisoVerificacion(null, reporte), "sin comando verificable");
  assert.equal(avisoVerificacion({ rc: 0, salida: "\x1b[32mprimero\x1b[0m\r\nsegundo\r\n  tercero\r\n" }, reporte),
    "verificado por pa: ok (rc 0) · coincide con VERIFICACION");
  assert.equal(avisoVerificacion({ rc: 0, salida: "tercero\nprimero" }, reporte),
    "verificado por pa: ok (rc 0) · no coincide con VERIFICACION");
  assert.equal(avisoVerificacion({ rc: 3, salida: "primero\nsegundo\ntercero\ncuarto\n" }, reporte),
    "verificado por pa: FALLA rc 3 · coincide con VERIFICACION\n    │ segundo\n    │ tercero\n    │ cuarto");
  assert.match(avisoVerificacion({ rc: 0, salida: "algo" }, "VERIFICACION: ninguna"), /sin salida reportada para comparar/);
});

function paFalso(raiz: string, plat: Pa["plat"] = "linux"): Pa {
  return {
    env: { PATH: "" },
    io: { out: () => {}, err: () => {} },
    plat,
    home: path.join(raiz, "home"),
    state: path.join(raiz, "estado"),
    lockdir: path.join(raiz, "estado", "lock"),
    bin: path.join(raiz, "motor", "bin"),
    plan: "pro",
    autocompact: null,
    puestos: 3,
    tope: 10,
    ramWorkerMb: 2048,
    ramReservaMb: 6144,
    ramRecienMin: 3,
  };
}

const corrida = (raiz: string, o: Partial<Corrida> = {}): Corrida => ({
  proyecto: "demo", slug: "demo", ts: "20261028-000000-1", ruta: path.join(raiz, "proy"), rutaTrabajo: path.join(raiz, "proy"), rama: "", base: "", origen: "",
  puesto: "aca", leer: false, usaWorktree: false, tengoLock: true, modelo: "claude-sonnet-5-5", esfuerzo: "high", cuenta: "claude", tarea: "x", tareaJefe: "x",
  lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001", resume: false, conMcp: false, maxTurns: "100", maxBudget: "", autocompact: "", baseDelta: [],
  jefe: "", jefeId: "", async: false, ...o,
});

test("el aviso de la verificación del worktree queda en la salida y en el resultado entregable", async (t) => {
  const raiz = carpetaTemporal("lanzar-verificar-");
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const trabajo = path.join(raiz, "otro puesto");
  mkdirSync(trabajo);
  writeFileSync(path.join(trabajo, "verificar.mjs"), 'console.log("salida del worktree"); process.exitCode = 3;');
  const pa = paFalso(raiz, plataformaActual());
  if (pa.plat === "win32") Object.assign(pa.env, { ComSpec: process.env.ComSpec, SystemRoot: process.env.SystemRoot });
  const cmd = `"${process.execPath}" verificar.mjs`;
  const tarea = `Objetivo: probar\nCómo verificar: ${cmd}`;
  const c = corrida(raiz, { rutaTrabajo: trabajo, usaWorktree: true, async: true, tarea, tareaJefe: tarea });
  const verificacion = `VERIFICACION: ${cmd}\nsalida del worktree\nDECISION: nada\nSIGUE: nada\nFRENÓ: nada`;
  let salida = "";
  pa.io.out = (s) => { salida += s; };
  const opciones = {
    senalesProceso: false,
    ejecutar: async (l: ReturnType<typeof armarLanzamiento>) => {
      writeFileSync(l.out, JSON.stringify({ result: `RESULTADO: hecho\nARCHIVOS: ninguno\n${verificacion}` }));
      return 0;
    },
  };
  assert.equal(await lanzarClaude(pa, c, opciones), 0);
  const aviso = "verificado por pa: FALLA rc 3 · coincide con VERIFICACION";
  assert.ok(salida.includes(aviso), salida);
  const listo = readFileSync(path.join(pa.state, c.slug, `${c.ts}.listo`), "utf8");
  const archivo = /^salida=(.+)$/m.exec(listo)![1]!;
  assert.match(listo, /^rc=0$/m);
  assert.equal(JSON.parse(readFileSync(archivo, "utf8")).result,
    `RESULTADO: hecho\n${aviso}\n    │ salida del worktree\nARCHIVOS: ninguno\n${verificacion}`);

  salida = "";
  pa.env.PA_INTENTO_OBJETIVO = "1";
  assert.equal(await lanzarClaude(pa, { ...c, ts: "20261028-000001-1" }, opciones), 0);
  assert.doesNotMatch(salida, /verificado por pa/);
});

test("skills de diseño: frontend y diseño cargan las instaladas (en ~/.claude/skills o en un plugin habilitado); otro tipo, --leer u otro motor no", () => {
  const raiz = carpetaTemporal("lanzar-skills-");
  try {
    const pa = paFalso(raiz);
    const claude = path.join(pa.home, ".claude");
    assert.deepEqual(skillsDisenoInstaladas(pa.home), []);
    assert.doesNotMatch(contratoClaude(pa, corrida(raiz, { tipo: "frontend" })), /herramienta Skill/);
    // taste-skill en ~/.claude/skills; frontend-design en un plugin habilitado (el otro plugin no está instalado)
    mkdirSync(path.join(claude, "skills", "taste-skill"), { recursive: true });
    writeFileSync(path.join(claude, "skills", "taste-skill", "SKILL.md"), "---\nname: taste-skill\n---\n");
    const plug = path.join(raiz, "plugins", "frontend-design");
    mkdirSync(path.join(plug, "skills", "frontend-design"), { recursive: true });
    writeFileSync(path.join(plug, "skills", "frontend-design", "SKILL.md"), "---\nname: frontend-design\n---\n");
    writeFileSync(path.join(claude, "settings.json"), JSON.stringify({ enabledPlugins: { "frontend-design@x": true, "otro@x": true } }));
    mkdirSync(path.join(claude, "plugins"), { recursive: true });
    writeFileSync(path.join(claude, "plugins", "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "frontend-design@x": [{ installPath: plug }] } }));
    const instaladas = ["frontend-design:frontend-design", "taste-skill"];
    assert.deepEqual(skillsDisenoInstaladas(pa.home), instaladas);
    const linea = lineaSkillsDiseno(instaladas);
    assert.match(linea, /instaladas en esta máquina: frontend-design:frontend-design, taste-skill\. Son parte/);
    for (const tipo of ["frontend", "diseno"]) {
      const lineas = contratoClaude(pa, corrida(raiz, { tipo })).split("\n");
      assert.ok(lineas.includes(linea), tipo);
      assert.ok(!lineas.some((l) => l.includes("ui-ux-pro-max")), "ui-ux-pro-max no está instalada: no se nombra");
    }
    // deshabilitado el plugin: frontend-design sale; sin nada que cargar, no hay línea
    writeFileSync(path.join(claude, "settings.json"), JSON.stringify({ enabledPlugins: { "frontend-design@x": false } }));
    assert.deepEqual(skillsDisenoInstaladas(pa.home), ["taste-skill"]);
    writeFileSync(path.join(claude, "settings.json"), "{ roto");
    assert.deepEqual(skillsDisenoInstaladas(pa.home), ["taste-skill"]);
    // otros tipos, --leer y otro motor: nada
    assert.doesNotMatch(contratoClaude(pa, corrida(raiz, { tipo: "codigo-acotado" })), /herramienta Skill/);
    assert.doesNotMatch(contratoClaude(pa, corrida(raiz, { tipo: "frontend", leer: true })), /herramienta Skill/);
    assert.doesNotMatch(contratoClaude(pa, corrida(raiz, { tipo: "frontend", motor: "agy" })), /herramienta Skill/);
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("settings en Windows: hooks .mjs con node y el deny del espejo", () => {
  const pa = paFalso("C:\\Users\\x", "win32");
  pa.home = "C:\\Users\\x";
  pa.bin = "C:\\trama\\app\\motor\\bin";
  const s = JSON.parse(settingsWorker(pa, { hb: "C:\\estado\\demo.heartbeat", leer: true, espejo: "C:\\Users\\x\\estado\\espejos\\1\\t.test.ts", node: "C:\\trama\\node\\node.exe" }));
  const cmds = [s.hooks.PreToolUse[0].hooks[0].command, s.hooks.PreToolUse[1].hooks[0].command, s.hooks.PostToolUse[0].hooks[0].command] as string[];
  assert.ok(cmds.every((c) => c.startsWith('C:/trama/node/node.exe "') && !c.includes("bash") && !c.includes(".sh") && !c.includes("'")), cmds.join("\n"));
  assert.match(cmds[1]!, /latido\.mjs" "C:\/estado\/demo\.heartbeat" pre leer$/);
  // CTX-55: Read con la unidad en minúscula y la ruta suelta nombrada en Bash y en PowerShell, con las dos barras y con ~
  const [claves, ...espejo] = s.permissions.deny as string[];
  assert.match(claves!, /^Read\(\/\/.*\/trama\/config\/claves\.env\)$/);
  assert.deepEqual(espejo, [
    "Read(//c/Users/x/estado/espejos/1/**)",
    "Bash(*C:\\Users\\x\\estado\\espejos\\1*)",
    "PowerShell(*C:\\Users\\x\\estado\\espejos\\1*)",
    "Bash(*C:/Users/x/estado/espejos/1*)",
    "PowerShell(*C:/Users/x/estado/espejos/1*)",
    "Bash(*~/estado/espejos/1*)",
    "PowerShell(*~/estado/espejos/1*)",
  ]);
});

test("al_salir: .ultimo con el lock, .listo sólo en async, y el rastro vivo se borra", async () => {
  const raiz = carpetaTemporal("lanzar-salir-");
  for (const [o, ultimo, listo] of [
    [{ async: false }, true, false],
    [{ async: true }, true, true],
    [{ async: true, leer: true, tengoLock: false, puesto: "" }, false, true],
  ] as [Partial<Corrida>, boolean, boolean][]) {
    const pa = paFalso(raiz);
    const l = armarLanzamiento(pa, corrida(raiz, o));
    mkdirSync(l.dir, { recursive: true });
    writeFileSync(l.run, "pid=\n");
    writeFileSync(l.ult, "del que escribe\n");
    const listoF = path.join(l.dir, `${l.c.ts}.listo`);
    await alSalir(l, 78);
    const esperado = `salida=${l.out}\nrc=78\nsid=${l.c.sid}\n`;
    assert.equal(readFileSync(l.ult, "utf8"), ultimo ? esperado : "del que escribe\n");
    assert.equal(existsSync(listoF), listo);
    if (listo) assert.equal(readFileSync(listoF, "utf8"), esperado);
    assert.equal(existsSync(l.run), false);
    rmSync(listoF, { force: true });
  }
});

test("sesión que ya no existe: la corrida deja en <id>.sid la nueva sesión, así --seguir --id la retoma (B086)", async () => {
  const raiz = carpetaTemporal("lanzar-sid-");
  const pa = paFalso(raiz);
  const c = corrida(raiz, { resume: true, sid: "11111111-1111-4111-8111-111111111111" });
  mkdirSync(c.ruta, { recursive: true });
  const viejo = c.sid;
  let llamadas = 0;
  const rc = await lanzarClaude(pa, c, {
    senalesProceso: false,
    async ejecutar(l) {
      llamadas++;
      if (llamadas === 1) {
        writeFileSync(l.err, "No conversation found with session ID: 11111111\n");
        return 1;
      }
      writeFileSync(l.out, JSON.stringify({ result: "RESULTADO: listo.\nDECISION: nada\nSIGUE: nada", is_error: false }));
      return 0;
    },
  });
  assert.equal(rc, 0);
  assert.equal(llamadas, 2);
  assert.notEqual(c.sid, viejo);
  assert.equal(readFileSync(path.join(pa.state, "demo", `${c.ts}.sid`), "utf8"), c.sid, "el .sid de la corrida es la sesión recuperada, no la rota");
});

test("guardarSesion: un --seguir que lee a mitad del guardado nunca ve la sesión sin su corrida (#3369)", () => {
  const raiz = carpetaTemporal("lanzar-casillero-");
  const pa = paFalso(raiz);
  mkdirSync(pa.state, { recursive: true });
  const l = armarLanzamiento(pa, corrida(raiz));
  const leer = (f: string) => (existsSync(f) ? readFileSync(f, "utf8") : "");
  const vistas: string[] = [];
  // Lo que lee `pa --seguir` (orquesta.ts): la sesión y, de `.ts`, la corrida que va a `origen=`. Sin corrida, `origen=` queda vacío.
  const mirar = () => {
    if (leer(l.sfile)) vistas.push(leer(`${l.sfile}.ts`));
  };
  const { writeFileSync: escribir, renameSync: renombrar } = fs;
  fs.writeFileSync = ((f: fs.PathOrFileDescriptor, ...resto: [string, fs.WriteFileOptions?]) => {
    // Escribir sobre el archivo final primero lo trunca: otro proceso lo puede leer vacío.
    if (f === l.sfile || f === `${l.sfile}.ts`) {
      escribir(f, "");
      mirar();
    }
    escribir(f, ...resto);
    mirar();
  }) as typeof fs.writeFileSync;
  fs.renameSync = (de, a) => {
    renombrar(de, a);
    mirar();
  };
  syncBuiltinESMExports();
  try {
    guardarSesion(l, "sesion-1"); // la primera del proyecto
    guardarSesion(l, "sesion-2"); // y pisando una anterior
  } finally {
    fs.writeFileSync = escribir;
    fs.renameSync = renombrar;
    syncBuiltinESMExports();
  }
  assert.ok(vistas.length > 0);
  assert.deepEqual([...new Set(vistas)], [l.c.ts]);
  assert.equal(leer(l.sfile), "sesion-2");
});

test("medicion.tsv: --indivisible deja el motivo en la última columna (sólo TS); sin él la columna queda vacía", async () => {
  const raiz = carpetaTemporal("lanzar-indivisible-");
  // Plataforma real: el lock de medir() es un socket abstracto en Linux y una pipe en Windows.
  const pa = paFalso(raiz, plataformaActual());
  for (const indivisible of ["un solo cambio de esquema\ty más", undefined]) {
    const l = armarLanzamiento(pa, corrida(raiz, { tipo: "frontend", indivisible }));
    await medir(pa, l);
  }
  const [cab, ...filas] = readFileSync(path.join(pa.state, "medicion.tsv"), "utf8").replace(/\n$/, "").split("\n");
  const cols = cab!.split("\t");
  assert.deepEqual(cols.slice(-3), ["pisado", "indivisible", "corte"]);
  assert.equal(filas.length, 2);
  assert.equal(filas[0]!.split("\t").length, cols.length);
  assert.equal(filas[0]!.split("\t").at(-2), "un solo cambio de esquema y más");
  assert.equal(filas[1]!.split("\t").at(-2), "");
  rmSync(raiz, { recursive: true, force: true });
});

test("MCP: el worker va sin MCP por defecto (escritores y --leer); --mcp se los devuelve", () => {
  const raiz = carpetaTemporal("lanzar-mcp-");
  const pa = paFalso(raiz);
  const estricto = (a: string[]) => a.includes("--strict-mcp-config") && a.includes("--mcp-config");
  for (const [o, sin] of [
    [{}, true],
    [{ conMcp: true }, false],
    [{ leer: true }, true],
    [{ leer: true, conMcp: true }, false],
  ] as [Partial<Corrida>, boolean][]) {
    const l = armarLanzamiento(pa, corrida(raiz, o));
    assert.equal(estricto(l.args), sin, JSON.stringify(o));
    assert.equal(estricto(argsCierre(pa, l.c, { contrato: "k", settings: "{}", nombre: "n", sid: l.c.sid })), sin, `cierre ${JSON.stringify(o)}`);
  }
});

test("ni ListAgents ni Chrome: ningún worker los usa (tampoco un --leer); con --mcp vuelve Chrome", () => {
  const raiz = carpetaTemporal("lanzar-chrome-");
  const pa = paFalso(raiz);
  const o = { contrato: "k", settings: "{}", nombre: "n", sid: "x" };
  assert.ok(!HERRAMIENTAS_LEER.split(",").includes("ListAgents"));
  for (const leer of [false, true]) {
    for (const a of [argsClaude(pa, corrida(raiz, { leer }), o), argsCierre(pa, corrida(raiz, { leer }), o)]) assert.ok(a.includes("--no-chrome"), `leer=${leer}`);
    for (const a of [argsClaude(pa, corrida(raiz, { leer, conMcp: true }), o), argsCierre(pa, corrida(raiz, { leer, conMcp: true }), o)]) assert.ok(!a.includes("--no-chrome"), `--mcp leer=${leer}`);
  }
});

test("argv: sin subagentes, sin comandos de slash (salvo diseño), y las secciones de la máquina fuera del system prompt", () => {
  const raiz = carpetaTemporal("lanzar-argv-");
  const pa = paFalso(raiz);
  const o = { contrato: "k", settings: "{}", nombre: "n" };
  const escritor = argsClaude(pa, corrida(raiz), o);
  assert.ok(escritor.includes("--disallowedTools"), "el escritor no lanza subagentes");
  const apagadas = (a: string[]) => a[a.indexOf("--disallowedTools") + 1].split(",");
  // La lista queda fija: sólo herramientas que los workers no usan (medido en transcripts), nunca las de trabajo ni Skill ni la web.
  assert.deepEqual(apagadas(escritor), [
    "Agent", "Workflow", "CronCreate", "CronDelete", "CronList", "ScheduleWakeup", "RemoteTrigger",
    "EnterWorktree", "ExitWorktree", "NotebookEdit", "DesignSync", "ReportFindings", "TodoWrite", "ListAgents",
  ]);
  for (const t of ["Bash", "Read", "Edit", "Write", "Grep", "Glob", "Skill", "ToolSearch", "SendMessage", "Monitor", "TaskStop", "WebFetch", "WebSearch"])
    assert.ok(!apagadas(escritor).includes(t), `no se baja ${t}`);
  assert.ok(escritor.includes("--disable-slash-commands"), "sin comandos de slash");
  assert.ok(escritor.includes("--exclude-dynamic-system-prompt-sections"), "las secciones de la máquina salen del system prompt");
  // un --leer tampoco usa subagentes ni comandos de slash
  const lector = argsClaude(pa, corrida(raiz, { leer: true }), o);
  assert.ok(lector.includes("--disable-slash-commands"));
  assert.ok(!lector.includes("--disallowedTools"), "un --leer no lanza subagentes de todas formas");
  // el worker de diseño carga las skills: no se le apagan los comandos
  for (const tipo of ["frontend", "diseno"]) {
    const a = argsClaude(pa, corrida(raiz, { tipo }), o);
    assert.ok(!a.includes("--disable-slash-commands"), tipo);
    assert.ok(a.includes("--disallowedTools"), tipo);
  }
  // el cierre: mismo criterio
  const cierre = argsCierre(pa, corrida(raiz), { contrato: "k", settings: "{}", nombre: "n", sid: "x" });
  assert.ok(cierre.includes("--disable-slash-commands"));
  assert.ok(cierre.includes("--exclude-dynamic-system-prompt-sections"), "el cierre también excluye las secciones de la máquina");
  assert.equal(apagadas(cierre).join(","), apagadas(escritor).join(","), "el cierre apaga lo mismo");
  assert.ok(!apagadas(argsClaude(pa, corrida(raiz, { tipo: "frontend" }), o)).includes("Skill"), "frontend conserva Skill");
});

test("el system prompt es idéntico entre corridas y lo que cambia va al final del prompt", () => {
  const raiz = carpetaTemporal("lanzar-contrato-");
  const pa = paFalso(raiz);
  const c1 = corrida(raiz, { rama: "pa/demo/1", rutaTrabajo: path.join(raiz, "wt1"), usaWorktree: true, paralelos: "- 20260101-000000-2 (puesto 2): otra cosa" });
  const c2 = corrida(raiz, { rama: "pa/demo/2", rutaTrabajo: path.join(raiz, "wt2"), usaWorktree: true, jefe: "otro-jefe" });
  const k1 = contratoClaude(pa, c1);
  const k2 = contratoClaude(pa, c2);
  assert.equal(k1, k2, "el system prompt no cambia entre corridas");
  assert.ok(!k1.includes("wt1"), "el worktree no está en el system prompt");
  assert.ok(!k1.includes("pa/demo/1"), "la rama no está en el system prompt");
  const p1 = promptDe(pa, c1);
  assert.ok(p1.includes("wt1"), "el worktree va en el prompt");
  assert.ok(p1.includes("pa/demo/1"), "la rama va en el prompt");
  assert.ok(p1.includes("20260101-000000-2"), "los otros writers van en el prompt");
  assert.ok(promptDe(pa, c2).includes("otro-jefe"), "el jefe va en el prompt");
  assert.ok(p1.trimEnd().endsWith("se resuelve al integrar."), "el bloque variable va al final del prompt");
  const reanudacion = argsClaude(pa, { ...c1, resume: true, ficha: "ficha del proyecto" }, { contrato: k1, settings: "{}", nombre: "n" });
  assert.ok(reanudacion.includes("--resume"));
  assert.deepEqual(reanudacion.slice(0, 2), ["-p", c1.tarea], "al reanudar sólo se manda la tarea");
});

test("la frase de la guardia de pruebas: sin el guion no va; en Windows es `python` y `$env:PA_GUARDIA`; PA_GUARDIA llega a todos los motores", () => {
  const raiz = carpetaTemporal("lanzar-guardia-");
  try {
    const pa = paFalso(raiz);
    assert.doesNotMatch(contratoClaude(pa, corrida(raiz)), /PA_GUARDIA/, "sin el guion instalado no se nombra");
    const guion = path.join(raiz, "motor", "scripts", "guardia_pruebas.py");
    mkdirSync(path.dirname(guion), { recursive: true });
    writeFileSync(guion, "");
    assert.match(contratoClaude(pa, corrida(raiz)), /`python3 "\$PA_GUARDIA" -- <comando>`/);
    for (const motor of ["claude", "agy", "codex"] as const) {
      const k = contratoClaude({ ...pa, plat: "win32" }, corrida(raiz, { motor }));
      assert.match(k, /`python "\$env:PA_GUARDIA" -- <comando>`/, motor);
      assert.doesNotMatch(k, /python3/, motor);
    }
    const c = corrida(raiz, { motor: "codex" });
    const l = { pa, c } as unknown as Parameters<typeof entornoBase>[0];
    assert.equal(entornoBase(l).PA_GUARDIA, guion, "los otros motores arman su entorno desde entornoBase");
  } finally {
    rmSync(raiz, { recursive: true, force: true });
  }
});

test("PA_RECORTE: 150 en plan pro y 300 en max", () => {
  const raiz = carpetaTemporal("lanzar-recorte-");
  const pa = paFalso(raiz);
  assert.equal(envDeLaLlamada(pa, corrida(raiz)).PA_RECORTE, "150");
  assert.equal(envDeLaLlamada({ ...pa, plan: "max" }, corrida(raiz)).PA_RECORTE, "300");
  assert.equal(envDeLaLlamada({ ...pa, plan: "max", env: { ...pa.env, PA_RECORTE: "42" } }, corrida(raiz)).PA_RECORTE, "42");
});

test("CTX-48: en Windows la guardia cubre Bash y PowerShell y un --leer lleva PowerShell; en Linux no cambia", () => {
  const win = paFalso("C:\\Users\\x", "win32");
  win.home = "C:\\Users\\x";
  win.bin = "C:\\trama\\app\\motor\\bin";
  const sw = JSON.parse(settingsWorker(win, { hb: "C:\\estado\\demo.heartbeat", leer: false, node: "C:\\trama\\node\\node.exe" }));
  assert.equal(sw.hooks.PreToolUse[0].matcher, "Bash|PowerShell");
  assert.match(sw.hooks.PreToolUse[0].hooks[0].command, /destructive-guard\.mjs/);
  const raiz = carpetaTemporal("lanzar-ps-");
  const lin = paFalso(raiz);
  const sl = JSON.parse(settingsWorker(lin, { hb: "/e/hb", leer: false }));
  assert.equal(sl.hooks.PreToolUse[0].matcher, "Bash");
  // La firma de los commits que la guardia frena no se le pide a ningún worker.
  for (const x of [sw, sl]) assert.deepEqual(x.attribution, { commit: "", pr: "", sessionUrl: false });
  const o = { contrato: "k", settings: "{}", nombre: "n" };
  const tools = (pa: typeof lin) => argsClaude(pa, corrida(raiz, { leer: true }), o)[argsClaude(pa, corrida(raiz, { leer: true }), o).indexOf("--tools") + 1]!.split(",");
  assert.ok(tools(win).includes("PowerShell") && tools(win).includes("Bash"));
  assert.ok(!tools(lin).includes("PowerShell"));
  assert.equal(tools(lin).join(","), HERRAMIENTAS_LEER);
  for (const t of ["Edit", "Write"]) assert.ok(!tools(win).includes(t), t);
});

test("la guardia: si el settings del usuario ya la tiene, la nuestra no se registra (corre una vez por Bash)", () => {
  const raiz = carpetaTemporal("lanzar-guard-");
  const pa = paFalso(raiz);
  const conGuard = (c: Corrida) => JSON.parse(settingsWorker(pa, { hb: "/e/hb", leer: false, configClaude: configClaudeDe(pa, c) })).hooks.PreToolUse as { matcher?: string; hooks: { command: string }[] }[];
  const sinGuard = conGuard(corrida(raiz));
  assert.ok(sinGuard.some((g) => g.matcher === "Bash" && /destructive-guard/.test(g.hooks[0]!.command)), "sin el del usuario, el nuestro");
  // el usuario tiene uno en su settings.json: no se registra el nuestro
  const claude = path.join(pa.home, ".claude");
  mkdirSync(claude, { recursive: true });
  writeFileSync(path.join(claude, "settings.json"), JSON.stringify({ hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "bash '/home/x/.claude/hooks/destructive-guard.sh'" }] }] } }));
  const conOtro = conGuard(corrida(raiz));
  assert.ok(!conOtro.some((g) => /destructive-guard/.test(g.hooks[0]?.command ?? "")), "el del usuario alcanza");
  assert.ok(conOtro.some((g) => /latido/.test(g.hooks[0]?.command ?? "")), "el latido sigue");
});

test("MCP: la búsqueda diferida de herramientas queda activa en el worker, salvo que el usuario fije la suya", () => {
  const raiz = carpetaTemporal("lanzar-tool-search-");
  const pa = paFalso(raiz);
  assert.equal(envDeLaLlamada(pa, corrida(raiz)).ENABLE_TOOL_SEARCH, "true");
  assert.equal(envDeLaLlamada({ ...pa, env: { ...pa.env, ENABLE_TOOL_SEARCH: "false" } }, corrida(raiz)).ENABLE_TOOL_SEARCH, undefined);
});

test("agyResetHasta: «Resets in 149h» / «6d 5h 3m» y lo mismo que el agy_reset_epoch del bash", async () => {
  const { agyResetHasta, agySinCupo } = await import("../electron/cli/pa/cupo.ts");
  assert.equal(agyResetHasta("RESOURCE_EXHAUSTED. Resets in 149h", 1000), 1000 + 149 * 3600);
  assert.equal(agyResetHasta("quota reached, resets after 6d 5h 3m.", 0), 6 * 86400 + 5 * 3600 + 3 * 60);
  assert.equal(agyResetHasta("RESOURCE_EXHAUSTED sin hora", 0), null);
  assert.ok(agySinCupo("Individual quota reached") && agySinCupo("HTTP 429 Too Many") && !agySinCupo("error 4290"));
});

test("herramientas: un --leer puede buscar en internet (WebSearch/WebFetch) sin poder escribir; un escritor no restringe herramientas", () => {
  const raiz = carpetaTemporal("lanzar-web-");
  const pa = paFalso(raiz);
  const o = { contrato: "k", settings: "{}", nombre: "n" };
  const tools = (a: string[]) => a[a.indexOf("--tools") + 1]?.split(",");
  const leer = tools(argsClaude(pa, corrida(raiz, { leer: true }), o));
  assert.ok(leer, "--leer lleva --tools");
  for (const t of ["WebSearch", "WebFetch", "Read", "Grep", "Bash"]) assert.ok(leer.includes(t), t);
  for (const t of ["Edit", "Write", "NotebookEdit"]) assert.ok(!leer.includes(t), `--leer no debe tener ${t}`);
  // Un escritor no pasa --tools (tiene todas las de claude, web incluida) ni las baja con --disallowedTools.
  const esc = argsClaude(pa, corrida(raiz), o);
  assert.equal(esc.includes("--tools"), false);
  assert.ok(!esc.join(" ").match(/--disallowedTools\s+\S*Web/));
  // El contrato de --leer le avisa que tiene la web y que no es por curl.
  assert.match(contratoClaude(pa, corrida(raiz, { leer: true })), /WebSearch y WebFetch/);
  // El bash (respaldo en Linux, congelado) pasa la misma lista, salvo ListAgents, que se apagó sólo en el TS.
  assert.ok(readFileSync(PA, "utf8").includes(`--tools "${leer.join(",").replace("ToolSearch,", "ToolSearch,ListAgents,")}"`), "motor/bin/pa debe pasar la misma lista");
});

// El caso real (canto-estudio, 12/11): un worker lanzado por un líder frenó con FALTA (Chrome) y además dejó DECISION y SIGUE; la
// DECISION le llegó al dueño como espera-dueno. Lo que falta lo resuelve el líder que lo lanzó (le llega el aviso): no entra al tablero.
const LIDER = "f234d27f-b1b4-4e5e-9431-ac0382576761";
const CON_FALTA = "RESULTADO: relevé 6 estudios sin Chrome.\n\nDECISION: Decidir si repetimos con Chrome.\n\nSIGUE: Con Chrome, abrir los perfiles.\n\nFALTA: Chrome con la sesión del dueño iniciada en Instagram.";

test("faltaParaLider: FALTA de verdad y una sesión que lo lanzó; sin sesión, FALTA vacía o «nada», no", () => {
  assert.equal(faltaParaLider(CON_FALTA, LIDER), true);
  assert.equal(faltaParaLider(CON_FALTA, ""), false, "un pa a mano: va al tablero como siempre");
  assert.equal(faltaParaLider(CON_FALTA, "trama-fa76"), false, "un nombre no es una sesión");
  assert.equal(faltaParaLider("RESULTADO: listo\nDECISION: elegir color", LIDER), false);
  assert.equal(faltaParaLider("RESULTADO: listo\nFALTA: nada", LIDER), false);
});

testPosix("anotarTablero: con FALTA y líder no anota nada para el dueño; sin líder, la DECISION entra como siempre", async () => {
  for (const [jefeId, espera] of [[LIDER, false], ["", true]] as const) {
    const raiz = carpetaTemporal("anotar-falta-");
    const log = path.join(raiz, "tablero.log");
    const tb = path.join(raiz, "tablero");
    writeFileSync(tb, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n`, { mode: 0o755 });
    const pa = { ...paFalso(raiz), env: { PATH: process.env.PATH ?? "", PA_TABLERO: tb, TABLERO_DIR: raiz } };
    const l = armarLanzamiento(pa, corrida(raiz, { jefeId }));
    mkdirSync(path.dirname(l.out), { recursive: true });
    writeFileSync(l.out, JSON.stringify({ result: CON_FALTA }));
    await anotarTablero(pa, l);
    const anotado = existsSync(log) ? readFileSync(log, "utf8") : "";
    assert.equal(/espera-dueno/.test(anotado), espera, anotado || "(nada)");
    rmSync(raiz, { recursive: true, force: true });
  }
});

testPosix("nota-compactar: el worker lleva la copia de Trama y avisa en el entorno cuál es su sesión, para que la registrada por la persona no corra", () => {
  const raiz = carpetaTemporal("lanzar-nota-");
  const pa = paFalso(raiz);
  pa.env.TRAMA_NOTA_SESION = "la-del-lider-que-lo-lanzo";
  const l = armarLanzamiento(pa, corrida(raiz));
  if (l.settings.includes("nota-compactar")) assert.match(l.settings, /--de-trama/);
  assert.equal(entornoClaude(l).TRAMA_NOTA_SESION, l.settings.includes("--de-trama") ? l.c.sid : undefined);
  l.settings = "{}";
  assert.equal(entornoClaude(l).TRAMA_NOTA_SESION, undefined, "sin copia propia, la registrada sigue valiendo (y la del líder no se hereda)");
});
