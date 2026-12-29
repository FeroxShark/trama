// El CLI de `pa` en TypeScript (etapa 5): textos copiados del bash (ayuda, contrato), parseo, la lista -m a,b,c, la rúbrica,
// modelos.json y la política entera con reparto/cuentas/motores falsos. Lo observable sin lanzar se compara además contra el
// bash en tests/paridad/casos-pa-cli.ts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { testPosix } from "./plataforma.ts";
import { deps as depsNativas } from "../electron/cli/pa.ts";
import { AYUDA } from "../electron/cli/pa/ayuda.ts";
import { CIERRE_TAREA, CONTRATO, CONTRATO_AGY, CONTRATO_CODEX, FRASE_CAMBIO, FRASE_COMPACTA, FRASE_GUARDIA, FRASE_PRUEBAS, LINEAS_OPCIONALES, SIN_JEFE, conJefe } from "../electron/cli/pa/contrato.ts";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import { cmdHilos } from "../electron/cli/pa/hilos.ts";
import type { Env, Io } from "../electron/cli/pa/entorno.ts";
import { Modelos, problemaModelos } from "../electron/cli/pa/modelos.ts";
import { chequearAgy } from "../electron/cli/pa/motores/chequeo.ts";
import { correrLista, escanear, opcionesIniciales, parsearOpciones, partirLista } from "../electron/cli/pa/opciones.ts";
import { geminiEquivalente as equivalenteDeMotores, validarOtroMotor } from "../electron/cli/pa/motores/modelos.ts";
import { geminiEquivalente, type Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { resolverRubrica } from "../electron/cli/pa/rubrica.ts";
import { familiasTodas } from "../electron/cli/reparto.ts";
import { GEMINI } from "../electron/modelos-tipos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const PA_BASH = path.join(import.meta.dirname, "..", "..", "motor", "bin", "pa");

function captura(): Io & { o: string; e: string } {
  const c = { o: "", e: "", out: (s: string) => void (c.o += s), err: (s: string) => void (c.e += s) };
  return c;
}

/** Un sandbox: HOME, estado, registry con el proyecto git `demo`, y un env limpio (sin PA_*). */
function sandbox(extra: Env = {}): { env: Env; raiz: string; proyecto: string; estado: string } {
  const raiz = realpathSync(carpetaTemporal("cli-pa-"));
  const home = path.join(raiz, "home");
  const proyecto = path.join(raiz, "demo");
  const estado = path.join(raiz, "estado");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proyecto, { recursive: true });
  spawnSync("git", ["-C", proyecto, "init", "-q", "-b", "main"]);
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proyecto }] }));
  const env: Env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE)/.test(k)) env[k] = v;
  Object.assign(env, {
    HOME: home,
    USER: "gonza",
    XDG_CONFIG_HOME: path.join(home, ".config"),
    PA_STATE: estado,
    PROYECTOS_REGISTRY: reg,
    TRAMA_MODELOS: path.join(home, "no-hay.json"),
    PA_TIPO: "codigo-acotado", PA_JEFE: "",
    PA_JEFE_ID: "",
    ...extra,
  });
  return { env, raiz, proyecto, estado };
}

/** Un reparto de mentira: contesta lo que se le diga y anota las llamadas. */
function repartoFalso(o: { elegir?: { rc: number; salida: string }; tabla?: string; enfriado?: Record<string, string> } = {}): Reparto & { llamadas: string[] } {
  const llamadas: string[] = [];
  return {
    ruta: "/falso/reparto",
    llamadas,
    ejecutable: () => true,
    enfriado: async (m) => (llamadas.push(`enfriado ${m}`), o.enfriado?.[m] ?? null),
    elegir: async (t) => (llamadas.push(`elegir ${t}`), o.elegir ?? { rc: 1, salida: "" }),
    tabla: async () => (llamadas.push("tabla"), o.tabla ?? ""),
    cuentaPara: async () => "",
    plan: () => 0,
  };
}

/** Corre `pa` en proceso; `lanzar` guarda la llamada final en vez de lanzar un worker. */
async function pa(argv: string[], env: Env, deps: Deps = {}): Promise<{ rc: number; o: string; e: string; l: Llamada | null }> {
  const io = captura();
  let l: Llamada | null = null;
  const rc = await main(argv, env, io, {
    reparto: () => repartoFalso(),
    ...deps,
    proyecto: { lanzar: (x) => ((l = x), 0), ...deps.proyecto },
  });
  return { rc, o: io.o, e: io.e, l };
}

async function probarConsultasDeWorker(ejecutar: (args: string[], env: Env) => Promise<{ rc: number | null; o: string; e: string }>) {
  const { env, raiz, estado } = sandbox({ PA_WORKER: "1" });
  const dia = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const id = `${dia}-000000-123`;
  const dir = path.join(estado, "demo");
  const proyectosClaude = path.join(raiz, "transcripts");
  const transcript = path.join(proyectosClaude, "demo");
  mkdirSync(dir, { recursive: true });
  mkdirSync(transcript, { recursive: true });
  writeFileSync(path.join(dir, `${id}.hilo`), "tarea=Consulta de prueba\n");
  writeFileSync(path.join(dir, `${id}.sid`), "sesion-prueba\n");
  writeFileSync(path.join(transcript, "sesion-prueba.jsonl"), JSON.stringify({
    type: "assistant", message: { content: [{ type: "text", text: "Respuesta de prueba" }] },
  }) + "\n");
  const correr = (...args: string[]) => ejecutar(args, { ...env, PA_PROJ: proyectosClaude });

  const hilo = await correr("--hilo", id, "--json", "-n", "1");
  assert.equal(hilo.rc, 0, hilo.e);
  assert.equal(JSON.parse(hilo.o).mensajes[0]?.texto, "Respuesta de prueba");
  const hilos = await correr("--hilos");
  assert.equal(hilos.rc, 0, hilos.e);
  assert.match(hilos.o, new RegExp(`^${id}\\t`, "m"));
  const hilosJson = await correr("--hilos", "--json", "--todo");
  assert.equal(hilosJson.rc, 0, hilosJson.e);
  assert.equal(JSON.parse(hilosJson.o).hilos[0]?.id, id);

  for (const args of [
    ["demo", "--integrar", id], ["demo", "--descartar", id], ["demo", "--matar"],
    ["demo", "Lanzar otra tarea"], ["--descartar", id], ["--parar", id], ["--archivar", id],
  ]) {
    const r = await correr(...args);
    assert.equal(r.rc, 1, `${args.join(" ")}: ${r.e}`);
    assert.match(r.e, /sos un worker delegado/);
  }
  assert.equal((await correr("--hilos", "--archivar", id)).rc, 2);
  assert.deepEqual(readdirSync(estado), ["demo"]);
  assert.deepEqual(readdirSync(dir).sort(), [`${id}.hilo`, `${id}.sid`]);
}

test("un worker consulta hilos en el CLI nativo y no modifica corridas", () =>
  probarConsultasDeWorker((args, env) => pa(args, env, { globales: depsNativas.globales })));

testPosix("un worker consulta hilos en el CLI de respaldo y no modifica corridas", () =>
  probarConsultasDeWorker(async (args, env) => {
    const r = spawnSync("bash", [PA_BASH, ...args], { encoding: "utf8", env: { ...env, TRAMA_PA: "bash" } });
    return { rc: r.status, o: r.stdout, e: r.stderr };
  }));

// ------------------------------------------------------------------------------------------- textos del bash

testPosix("la ayuda es la del encabezado de motor/bin/pa (salvo el tope de turnos: ahora sale del tipo)", () => {
  const r = spawnSync(PA_BASH, ["--ayuda"], { encoding: "utf8", env: { ...sandbox().env } as NodeJS.ProcessEnv });
  assert.equal(r.status, 0, r.stderr);
  // el bash está congelado: la entrada del tope de turnos ya no es la misma (sin --max-turns sale del tipo)
  const sinBloque = (ls: string[]) => {
    const i = ls.findIndex((l) => l.includes("--max-turns N"));
    assert.ok(i >= 0, "no encontré la entrada del tope de turnos");
    const j = ls.findIndex((l, k) => k >= i && l.includes("Al llegar:"));
    return [...ls.slice(0, i), ...ls.slice(j + 1)];
  };
  // ni `--ramas-podar`, que existe sólo en el TS (ahí `--ramas` no borra)
  const sinPodar = (ls: string[]) => {
    const i = ls.findIndex((l) => l.includes("--ramas-podar"));
    return i < 0 ? ls : [...ls.slice(0, i), ...ls.slice(i + 2)];
  };
  // ni `--no-integrar` (sólo TS) y su código 74
  const sinFreno = (ls: string[]) => {
    const i = ls.findIndex((l) => l.includes("--no-integrar <id>"));
    const r = i < 0 ? ls : [...ls.slice(0, i), ...ls.slice(i + 4)];
    // ni `--igual` (sólo TS)
    const q = r.findIndex((l) => l.includes("--igual ..."));
    if (q >= 0) r.splice(q, 2);
    // ni `--registro` (sólo TS)
    const g = r.findIndex((l) => l.includes("pa --registro "));
    if (g >= 0) r.splice(g, 1);
    // ni `--comprimir` y `--descomprimir` (sólo TS)
    const c = r.findIndex((l) => l.includes("pa --comprimir [--ver|--si]"));
    if (c >= 0) r.splice(c, 4);
    return r.join("\n").replace("74 --integrar se negó: la rama está frenada (--no-integrar) ·\n                   ", "").split("\n");
  };
  // tampoco las líneas de `--integrar --tests` sobre bash/cmd (CTX-60) ni sobre lo que elige correr: el bash congelado no las trae
  const sinTestsPorShell = (ls: string[]) => {
    const i = ls.findIndex((l) => l.includes("Se corre con `bash -c` en Linux"));
    const j = ls.findIndex((l) => l.includes("--integrar <id> --tests-completos"));
    return i < 0 ? ls : [...ls.slice(0, i), ...ls.slice(j + 1)];
  };
  assert.deepEqual(sinFreno(sinPodar(sinTestsPorShell(sinBloque(`${AYUDA.join("\n")}\n`.split("\n"))))), sinFreno(sinPodar(sinTestsPorShell(sinBloque(r.stdout.split("\n"))))));
});

testPosix("el contrato y sus variantes coinciden con el bash salvo los cambios del TS", () => {
  // Las asignaciones del bash, desde CONTRATO hasta antes de con_jefe, evaluadas en un bash aparte.
  const src = readFileSync(PA_BASH, "utf8");
  const bloque = src.slice(src.indexOf("\nCONTRATO='") + 1, src.indexOf("\ncon_jefe()"));
  const vars = ["CONTRATO", "CIERRE_TAREA", "SIN_JEFE", "CONTRATO_AGY", "CONTRATO_CODEX"];
  const r = spawnSync("bash", ["-c", `${bloque}\nfor v in ${vars.join(" ")}; do printf '%s\\0' "\${!v}"; done`], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const [contrato, cierre, sinJefe, agy, codex] = r.stdout.split("\0");
  // Las reglas del tablero/MOTIVO y las frases nuevas son sólo del TS (el bash está congelado): se comparan las secciones comunes
  // y que el contrato TS no haya quedado más largo que el del bash.
  const normal = (t: string) =>
    t
      .replace(`\n${FRASE_COMPACTA}`, "")
      .replace(`\n${FRASE_GUARDIA}`, "")
      .replace(`\n${FRASE_PRUEBAS}`, "")
      .replace(`\n${LINEAS_OPCIONALES}`, "")
      .replace(/\n(?:Qué merece DECISION|Tablero \(DECISION)[\s\S]*?(?=\nThink and talk)/, "\n<TABLERO>");
  assert.equal(normal(CONTRATO), normal(contrato!));
  // El renglón CAMBIO (registro de cambios) es lo único que se le sumó de largo, con su propio tope.
  assert.ok(FRASE_CAMBIO.length <= 200, `FRASE_CAMBIO: ${FRASE_CAMBIO.length}`);
  const sinCambio = CONTRATO.length - FRASE_CAMBIO.length - 1;
  assert.ok(sinCambio <= contrato!.length, `el contrato TS (${sinCambio}) no debe alargar el anterior (${contrato!.length})`);
  assert.equal(CIERRE_TAREA.replace("y en SIGUE decí", "y en DECISION decí"), cierre);
  assert.equal(SIN_JEFE.split("\n")[0], sinJefe!.split("\n")[0]);
  assert.equal(normal(CONTRATO_AGY), normal(agy!));
  assert.equal(normal(CONTRATO_CODEX), normal(codex!));
});

test("con jefe vivo, consulta una sola vez antes de editar si la duda cambia el resultado", () => {
  const texto = conJefe("jefe-prueba");
  assert.match(texto, /Antes de editar: si el brief tiene una ambigüedad que cambia el resultado, preguntala en un solo mensaje\ncon SendMessage \(to: "jefe-prueba"\), empezando con FALTA: e incluyendo las opciones y cuál recomendás por defecto\./);
  assert.match(texto, /Si no hay una ambigüedad así, arrancá directo\./);
  assert.match(texto, /Si aparece otra duda durante el trabajo,\nelegí también un default y contalo en RESULTADO\./);
});

test("sin jefe, sigue con la opción por defecto y la informa en RESULTADO", () => {
  assert.match(SIN_JEFE, /^No hagas preguntas:/);
  assert.match(SIN_JEFE, /tomá la opción por defecto más razonable, seguí y contá el supuesto en RESULTADO\./);
  assert.doesNotMatch(SIN_JEFE, /SendMessage|FALTA:|DECISION/);
});

for (const [nombre, texto] of [["claude", CONTRATO], ["agy", CONTRATO_AGY], ["codex", CONTRATO_CODEX]] as const)
  test(`el contrato de ${nombre} pide cerrar y terminar si el contexto se compacta`, () => {
    assert.ok(texto.includes("Si tu contexto se compacta, cerrá el pedazo que estás haciendo, hacé commit y terminá con SIGUE: lo que falta"));
  });

for (const [nombre, texto] of [["claude", CONTRATO], ["agy", CONTRATO_AGY], ["codex", CONTRATO_CODEX]] as const)
  test(`el contrato de ${nombre} suma HALLAZGO y FALTA opcionales, después de FRENÓ y sólo al terminar`, () => {
    const freno = texto.indexOf("\nFRENÓ:");
    assert.ok(freno > 0 && texto.indexOf("\nHALLAZGO: (opcional)") > freno && texto.indexOf("\nFALTA: (opcional)") > freno);
    assert.match(texto, /Sólo acá, al terminar: nada de avisos a mitad de tarea\./);
    assert.match(texto, /cuál te faltó y qué necesitás para seguir/);
  });

test("--hilos: un resultado con FALTA (no vacía ni «nada») queda en falta-info; con HALLAZGO solo, sigue como siempre", async () => {
  const { env, estado } = sandbox({ TZ: "UTC" });
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const dia = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
  const dir = path.join(estado, "demo");
  mkdirSync(dir, { recursive: true });
  const ahora = Math.floor(Date.now() / 1000);
  const base = "RESULTADO: hice una parte.\nARCHIVOS: a.ts\nVERIFICACION: ok\nDECISION: elegir A o B\nSIGUE: nada\nFRENÓ: nada\n";
  const casos: [string, string][] = [
    [`${dia}-000101-4401`, `${base}FALTA: no sé qué cuenta usar; necesito el nombre.\n`],
    [`${dia}-000102-4402`, `${base}HALLAZGO: el test viejo estaba roto.\nFALTA: nada\n`],
    [`${dia}-000103-4403`, `${base}**FALTA:**\n`],
  ];
  for (const [id, result] of casos) {
    writeFileSync(path.join(dir, `${id}.hilo`), `inicio=${ahora - 60}\ntarea=t ${id}\n`);
    writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ type: "result", is_error: false, result, duration_ms: 1000 }));
    writeFileSync(path.join(dir, `${id}.listo`), "salida=x\nrc=0\n");
  }
  const r = await pa(["--hilos", "--json"], env, { globales: { hilos: (a, x) => cmdHilos(x, a) } });
  assert.equal(r.rc, 0, r.e);
  const est = new Map((JSON.parse(r.o) as { hilos: { id: string; estado: string }[] }).hilos.map((h) => [h.id, h.estado]));
  assert.equal(est.get(casos[0]![0]), "falta-info");
  assert.equal(est.get(casos[1]![0]), "decision", "HALLAZGO no cambia el estado y FALTA: nada no cuenta");
  assert.equal(est.get(casos[2]![0]), "decision", "FALTA vacía no cuenta");
});

type FilaFalta = { id: string; estado: string; falta_contestada?: boolean; falta_vencida?: boolean };
/** Una carpeta de corridas inventadas y su lectura con `--hilos`. */
function sandboxFalta() {
  const { env, estado } = sandbox({ TZ: "UTC" });
  const dia = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const dir = path.join(estado, "demo");
  mkdirSync(dir, { recursive: true });
  const ahora = Math.floor(Date.now() / 1000);
  const conFalta = "RESULTADO: frené.\nARCHIVOS: ninguno\nDECISION: nada\nFALTA: necesito el nombre de la cuenta.\n";
  const sinFalta = "RESULTADO: listo.\nARCHIVOS: a.ts\nDECISION: nada\n";
  const corrida = (n: number, o: { falta?: boolean; sid?: string; origen?: string; rama?: string; hace?: number; enCola?: boolean } = {}) => {
    const id = `${dia}-000${500 + n}-55${n}`;
    const fin = ahora - (o.hace ?? 60);
    const campos = `proyecto=demo\nrama=${o.rama ?? ""}\norigen=${o.origen ?? ""}\n`;
    writeFileSync(path.join(dir, `${id}.hilo`), `inicio=${fin - 60}\ntarea=t\n${campos}${o.enCola ? "" : `fin=${fin}\n`}`);
    // la que se bajó de la cola no llegó a arrancar: ni `.corrida` ni resultado
    if (o.enCola) return id;
    writeFileSync(path.join(dir, `${id}.corrida`), campos);
    if (o.sid) writeFileSync(path.join(dir, `${id}.sid`), o.sid);
    writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ type: "result", is_error: false, result: o.falta ? conFalta : sinFalta, duration_ms: 1000 }));
    writeFileSync(path.join(dir, `${id}.listo`), "salida=x\nrc=0\n");
    return id;
  };
  const leer = async () => {
    const r = await pa(["--hilos", "--json"], env, { globales: { hilos: (a, x) => cmdHilos(x, a) } });
    assert.equal(r.rc, 0, r.e);
    return new Map((JSON.parse(r.o) as { hilos: FilaFalta[] }).hilos.map((h) => [h.id, h]));
  };
  return { corrida, leer };
}

test("--hilos: una FALTA contestada con --seguir y después con --seguir-con (otra sesión) deja de ser falta-info", async () => {
  const { corrida, leer } = sandboxFalta();
  const cadena = { origen: "20260101-000000-1", rama: "pa/demo/20260101-000000-1" };
  const primera = corrida(1, { falta: true, sid: "s-uno", ...cadena });
  const seguida = corrida(2, { falta: true, sid: "s-uno", ...cadena });
  const relevo = corrida(3, { sid: "s-dos", ...cadena });
  const hs = await leer();
  for (const id of [primera, seguida]) {
    assert.equal(hs.get(id)!.estado, "listo", id);
    assert.equal(hs.get(id)!.falta_contestada, true);
  }
  assert.equal(hs.get(relevo)!.estado, "listo");
});

test("--hilos: cada lazo de la cadena alcanza por separado (sesión, origen de ésta, rama); una lectura no tiene rama", async () => {
  const { corrida, leer } = sandboxFalta();
  const porSid = corrida(1, { falta: true, sid: "s-lectura" });
  corrida(2, { sid: "s-lectura" });
  const porNacida = corrida(3, { falta: true, sid: "s-a" });
  corrida(4, { sid: "s-b", origen: porNacida });
  const porRama = corrida(5, { falta: true, sid: "s-c", rama: "pa/demo/x" });
  corrida(6, { sid: "s-d", rama: "pa/demo/x" });
  const sola = corrida(7, { falta: true, sid: "s-e" });
  const hs = await leer();
  for (const id of [porSid, porNacida, porRama]) assert.equal(hs.get(id)!.falta_contestada, true, id);
  assert.equal(hs.get(sola)!.estado, "falta-info", "vacíos (rama, origen) no arman cadena, y una anterior no cuenta");
});

test("--hilos: una que se bajó de la cola sin arrancar no contesta", async () => {
  const { corrida, leer } = sandboxFalta();
  const falta = corrida(1, { falta: true, sid: "s", origen: "20260101-000000-1" });
  corrida(2, { enCola: true, origen: "20260101-000000-1" });
  assert.equal((await leer()).get(falta)!.estado, "falta-info");
});

test("--hilos: sin respuesta, vence a las 2 h (ni a los 19 ni a los 21 minutos) y sigue en falta-info", async () => {
  const { corrida, leer } = sandboxFalta();
  const ids = [19 * 60, 21 * 60, 2 * 3600 + 60].map((hace, i) => corrida(i + 1, { falta: true, sid: `s-${i}`, hace }));
  const hs = await leer();
  assert.deepEqual(ids.map((id) => [hs.get(id)!.estado, hs.get(id)!.falta_vencida ?? false]), [["falta-info", false], ["falta-info", false], ["falta-info", true]]);
});

test("--hilos: `verificacion` del .hilo sale tal cual, y sin ella la clave no aparece", async () => {
  const { env, estado } = sandbox({ TZ: "UTC" });
  const dia = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const dir = path.join(estado, "demo");
  mkdirSync(dir, { recursive: true });
  const ahora = Math.floor(Date.now() / 1000);
  const casos: [string, string | undefined][] = [["rojo", "rojo"], ["ok", "ok"], ["no-repetida", "no-repetida"], ["", undefined]];
  const ids = casos.map((_, i) => `${dia}-00030${i}-460${i}`);
  casos.forEach(([v], i) => {
    writeFileSync(path.join(dir, `${ids[i]}.hilo`), `inicio=${ahora - 60}\ntarea=t\n${v ? `verificacion=${v}\n` : ""}`);
    writeFileSync(path.join(dir, `${ids[i]}.json`), JSON.stringify({ type: "result", is_error: false, result: "RESULTADO: x\nDECISION: nada\n", duration_ms: 1000 }));
    writeFileSync(path.join(dir, `${ids[i]}.listo`), "salida=x\nrc=0\n");
  });
  const r = await pa(["--hilos", "--json"], env, { globales: { hilos: (a, x) => cmdHilos(x, a) } });
  assert.equal(r.rc, 0, r.e);
  const hs = new Map((JSON.parse(r.o) as { hilos: { id: string; verificacion?: string }[] }).hilos.map((h) => [h.id, h]));
  casos.forEach(([, espera], i) => assert.equal(hs.get(ids[i]!)!.verificacion, espera));
  assert.equal("verificacion" in hs.get(ids[3]!)!, false);
});

test("--hilos: `fin` del .hilo sale en lo terminado (cuenta la espera de cupo); en un muerto es `murio_en` y en lo demás no aparece", async () => {
  const { env, estado } = sandbox({ TZ: "UTC" });
  const dia = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const dir = path.join(estado, "demo");
  mkdirSync(dir, { recursive: true });
  const ahora = Math.floor(Date.now() / 1000);
  const [termino, sinFin, murio] = [1, 2, 3].map((i) => `${dia}-00040${i}-470${i}`) as [string, string, string];
  for (const id of [termino, sinFin, murio]) writeFileSync(path.join(dir, `${id}.hilo`), `inicio=${ahora - 9000}\ntarea=t\n${id === sinFin ? "" : `fin=${ahora - 60}\n`}`);
  for (const id of [termino, sinFin]) writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ type: "result", is_error: false, result: "RESULTADO: x\nDECISION: nada\n", duration_ms: 1000 }));
  const r = await pa(["--hilos", "--json"], env, { globales: { hilos: (a, x) => cmdHilos(x, a) } });
  assert.equal(r.rc, 0, r.e);
  const hs = new Map((JSON.parse(r.o) as { hilos: Record<string, unknown>[] }).hilos.map((h) => [h.id, h]));
  assert.deepEqual([hs.get(termino)!.fin, hs.get(termino)!.duracion_s], [ahora - 60, 1]);
  assert.equal("fin" in hs.get(sinFin)!, false);
  assert.deepEqual([hs.get(murio)!.estado, hs.get(murio)!.murio_en, hs.get(murio)!.duracion_s, "fin" in hs.get(murio)!], ["murio", ahora - 60, null, false]);
});

test("--hilos: el código de salida durable manda: una corrida con rc≠0 o is_error no queda lista ni con decisión, y cobrarla no cambia su rc (B081, B085)", async () => {
  const { env, estado } = sandbox({ TZ: "UTC" });
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const dia = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}`;
  const dir = path.join(estado, "demo");
  mkdirSync(dir, { recursive: true });
  const ahora = Math.floor(Date.now() / 1000);
  const ok = "RESULTADO: hice todo.\nARCHIVOS: a.ts\nVERIFICACION: ok\nDECISION: nada\nSIGUE: nada\nFRENÓ: nada\n";
  const casos: [string, boolean, string, string][] = [
    [`${dia}-000201-4501`, false, ".listo", "salida=x\nrc=1\n"], // falló después de guardar un resultado parcial
    [`${dia}-000202-4502`, true, ".listo", "salida=x\nrc=0\n"], // is_error aunque el rc sea 0
    [`${dia}-000203-4503`, false, ".listo", "salida=x\nrc=0\n"], // sano
    [`${dia}-000204-4504`, false, ".entregado", "salida=x\nrc=0\n"], // ya cobrado: el rc sigue a mano
    [`${dia}-000205-4505`, false, ".listo", "salida=x\n"], // corrida vieja sin rc
    [`${dia}-000206-4506`, false, ".listo", "salida=x\nrc=130\n"], // cortada (SIGINT, como un agy): rc 130
  ];
  for (const [id, isError, ext, listo] of casos) {
    writeFileSync(path.join(dir, `${id}.hilo`), `inicio=${ahora - 60}\ntarea=t ${id}\n`);
    writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ type: "result", is_error: isError, result: ok, duration_ms: 1000 }));
    writeFileSync(path.join(dir, `${id}${ext}`), listo);
  }
  const r = await pa(["--hilos", "--json"], env, { globales: { hilos: (a, x) => cmdHilos(x, a) } });
  assert.equal(r.rc, 0, r.e);
  const f = new Map((JSON.parse(r.o) as { hilos: { id: string; estado: string; rc: number | null }[] }).hilos.map((h) => [h.id, h]));
  assert.deepEqual([f.get(casos[0]![0])!.estado, f.get(casos[0]![0])!.rc], ["entregado", 1]);
  assert.equal(f.get(casos[1]![0])!.estado, "entregado", "is_error no es listo");
  assert.deepEqual([f.get(casos[2]![0])!.estado, f.get(casos[2]![0])!.rc], ["listo", 0]);
  assert.deepEqual([f.get(casos[3]![0])!.estado, f.get(casos[3]![0])!.rc], ["entregado", 0]);
  assert.deepEqual([f.get(casos[4]![0])!.estado, f.get(casos[4]![0])!.rc], ["listo", null]);
  // B149: `fallo` marca al entregado que falló (rc ≠ 0 o is_error); el sano y el cobrado con rc 0 no.
  const fallo = (i: number) => (f.get(casos[i]![0]) as { fallo?: boolean }).fallo;
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(fallo), [true, true, false, false, false, true]);
  assert.deepEqual([f.get(casos[5]![0])!.estado, f.get(casos[5]![0])!.rc], ["entregado", 130]);
});

test("--hilos: una corrida en cola (sin .hilo ni .running) muestra su tarea, modelo, effort, cuenta y jefe desde el .jefe (B084)", async () => {
  const { env, estado } = sandbox({ TZ: "UTC" });
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const id = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-000301-${process.pid}`;
  const dir = path.join(estado, "demo");
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${id}.pid`), `${process.pid}\n`);
  writeFileSync(path.join(dir, `${id}.cola`), "esperando cupo");
  writeFileSync(path.join(dir, `${id}.jefe`), "jefe=lider\njefe_id=abc\ntarea=hacer algo largo\nmodelo=claude-opus-5-6\neffort=high\ncuenta=extra\n");
  const r = await pa(["--hilos", "--json"], env, { globales: { hilos: (a, x) => cmdHilos(x, a) } });
  assert.equal(r.rc, 0, r.e);
  const h = (JSON.parse(r.o) as { hilos: Record<string, unknown>[] }).hilos.find((x) => x.id === id)!;
  assert.deepEqual(
    [h.estado, h.en_cola, h.tarea, h.modelo, h.effort, h.cuenta, h.jefe, h.jefe_id],
    ["trabajando", true, "hacer algo largo", "claude-opus-5-6", "high", "extra", "lider", "abc"],
  );
});

test("--hilos: una lectura renueva el caché con el TTL de la última escritura principal", async () => {
  const { env, estado, proyecto, raiz } = sandbox();
  const sid = "11111111-2222-4333-8444-555555555555";
  const id = "20261121-000100-4401";
  const dir = path.join(estado, "demo");
  const proyectosClaude = path.join(raiz, "proyectos-claude");
  const transcripts = path.join(proyectosClaude, "demo");
  const desde = Date.now() - 2 * 60 * 1000;
  mkdirSync(dir, { recursive: true });
  mkdirSync(transcripts, { recursive: true });
  writeFileSync(path.join(dir, `${id}.hilo`), `inicio=${Math.floor(desde / 1000)}\ntarea=una tarea\n`);
  writeFileSync(path.join(dir, `${id}.sid`), sid);
  const mensaje = (min: number, usage: object, isSidechain = false) =>
    JSON.stringify({ type: "assistant", cwd: proyecto, timestamp: new Date(desde + min * 60_000).toISOString(), isSidechain, message: { usage } });
  const escrituraLarga = { cache_creation: { ephemeral_1h_input_tokens: 30 } };
  writeFileSync(path.join(transcripts, `${sid}.jsonl`), [
    mensaje(0, escrituraLarga),
    mensaje(1, { cache_creation: { ephemeral_5m_input_tokens: 30 } }),
    mensaje(1.25, { cache_read_input_tokens: 300 }),
    mensaje(1.5, escrituraLarga, true),
    mensaje(1.75, { input_tokens: 100 }),
  ].join("\n") + "\n");
  const r = await pa(["--hilos", "--json", "--todo"], { ...env, PA_PROJ: proyectosClaude }, { globales: { hilos: (a, x) => cmdHilos(x, a) } });
  assert.equal(r.rc, 0, r.e);
  const hilo = JSON.parse(r.o).hilos.find((h: { id: string }) => h.id === id);
  assert.equal(hilo?.cache_ttl_s, 300);
  assert.equal(hilo?.cache_vence, Math.floor((desde + 75_000) / 1000) + 300);
});

// ------------------------------------------------------------------------------------------- parseo

test("parseo: valores, flags que exportan y la tarea", () => {
  const env: Env = { PA_EFFORT: "low" };
  const notas: string[] = [];
  const o = parsearOpciones(
    ["--max-turns", "007", "--effort", "HIGH", "--sin-jefe", "--sucio-mio", "--nota", "n1", "-m", "x", "hacé", "-m", "esto"],
    opcionesIniciales("demo", env, "max"),
    { env, io: captura(), dueno: "Gonza", anotar: (t) => notas.push(t) },
  );
  assert.equal(o.maxTurns, "7");
  assert.equal(o.esfuerzo, "high");
  assert.equal(env.PA_EFFORT, "high");
  assert.equal(env.PA_JEFE, "");
  assert.ok(o.aca && o.sucioMio && o.modeloDeM);
  assert.equal(o.modelo, "x");
  assert.equal(o.tarea, "hacé -m esto");
  assert.deepEqual(notas, ["n1"]);
  const p = parsearOpciones(["--max-turns", "0", "--ok-gonza", "--", "-a", "b"], opcionesIniciales("demo", {}, "pro"), {
    env: {},
    io: captura(),
    dueno: "Gonza",
    anotar: () => {},
  });
  assert.equal(p.maxTurns, "");
  assert.ok(p.okDueno);
  assert.equal(p.tarea, "-a b");
});

test("el tope de turnos: sin --max-turns sale del tipo (y en plan pro, hasta 100)", () => {
  const tope = (args: string[], plan: "pro" | "max" = "max") =>
    parsearOpciones(args, opcionesIniciales("demo", {}, plan), { env: {}, io: captura(), dueno: "Gonza", anotar: () => {} }).maxTurns;
  assert.equal(tope(["--tipo", "mecanico"]), "30");
  assert.equal(tope(["--tipo", "lectura"]), "40");
  assert.equal(tope(["--tipo", "codigo-acotado"]), "50");
  assert.equal(tope(["--tipo", "debug"]), "80");
  assert.equal(tope(["--tipo", "frontend"]), "50");
  assert.equal(tope(["--tipo", "codigo-multi"]), "50");
  assert.equal(tope(["--tipo", "diseno"]), "50");
  assert.equal(tope(["--tipo", "diseño"]), "50");
  // --indivisible "<motivo>": vuelve a 90 (sólo los tipos de 50; uno más alto no baja) y el motivo queda en las opciones
  assert.equal(tope(["--tipo", "frontend", "--indivisible", "un solo cambio de esquema"]), "90");
  assert.equal(tope(["--tipo", "codigo-multi", "--indivisible", "x"]), "90");
  assert.equal(tope(["--tipo", "diseño", "--indivisible", "x"]), "90");
  assert.equal(tope(["--tipo", "final", "--indivisible", "x"]), "120");
  assert.equal(tope(["--tipo", "frontend", "--indivisible", "x"], "pro"), "90");
  assert.equal(tope(["--tipo", "frontend", "--indivisible", "x", "--max-turns", "60"]), "60");
  assert.equal(tope(["--tipo", "final"]), "120");
  // sin tipo: el de lectura si es --leer, si no el de codigo-acotado
  assert.equal(tope([]), "50");
  assert.equal(tope(["--leer"]), "40");
  // plan pro: el menor entre el del tipo y 100
  assert.equal(tope(["--tipo", "final"], "pro"), "100");
  assert.equal(tope(["--tipo", "mecanico"], "pro"), "30");
  // el jefe manda: --max-turns gana (y 0 = sin tope)
  assert.equal(tope(["--tipo", "mecanico", "--max-turns", "77"]), "77");
  assert.equal(tope(["--tipo", "mecanico", "--max-turns", "0"]), "");
});

test("--indivisible guarda el motivo y quiere un texto", () => {
  const ctx = { env: {}, io: captura(), dueno: "Gonza", anotar: () => {} };
  const o = parsearOpciones(["--tipo", "frontend", "--indivisible", "migra todo junto", "tarea"], opcionesIniciales("demo", {}, "max"), ctx);
  assert.equal(o.indivisible, "migra todo junto");
  assert.equal(parsearOpciones(["tarea"], opcionesIniciales("demo", {}, "max"), ctx).indivisible, "");
});

test("parseo: el escaneo de -m mira sólo la zona de flags", () => {
  assert.deepEqual(escanear(["--effort", "XHIGH", "-m", "a,b", "--espejo", "f", "tarea", "-m", "c"], {}, "Gonza"), { m: 3, esp: 5, ti: -1, ef: "xhigh", ok: false, tipo: "", leer: false });
  assert.equal(escanear(["tarea -m a,b"], {}, "Gonza").m, -1);
  assert.equal(escanear(["--ok-dueno", "-m"], {}, "Gonza").ok, true);
  assert.deepEqual(partirLista("a,b,"), ["a", "b"]);
  assert.deepEqual(partirLista("a,,b"), ["a", "", "b"]);
});

test("-m a,b,c: saltea apagados y enfriados, sigue con 96 y se queda con el primer código final", async () => {
  const d = sandbox();
  const f = path.join(d.raiz, "modelos.json");
  writeFileSync(f, JSON.stringify({ version: 1, excluir: ["fable"] }));
  const io = captura();
  const args = ["-m", "claude-fable-5-1,claude-opus-5-6,claude-haiku-5-5,claude-sonnet-5-6", "tarea"];
  const intentos: [string, string][] = [];
  const rc = await correrLista(args, escanear(args, {}, "Gonza"), new Modelos({ ...d.env, TRAMA_MODELOS: f }, io), io, {
    env: {},
    enfriado: (m) => (m === "claude-opus-5-6" ? "las 15:00" : null),
    intento: (a, resto) => (intentos.push([a[1]!, resto]), a[1] === "claude-haiku-5-5" ? 96 : 0),
  });
  assert.equal(rc, 0);
  assert.deepEqual(intentos, [["claude-haiku-5-5", "claude-sonnet-5-6"], ["claude-sonnet-5-6", ""]]);
  assert.match(io.e, /claude-fable-5-1 está excluido en modelos.json \(excluir: fable\): lo salteo/);
  assert.match(io.e, /claude-opus-5-6 sigue enfriado hasta las 15:00/);
  assert.match(io.e, /claude-haiku-5-5 salió 96 .* sigo con el siguiente de la lista/);
});

// ------------------------------------------------------------------------------------------- rúbrica y modelos.json

test("rúbrica: filas de la tabla", () => {
  const m = new Modelos({ TRAMA_MODELOS: "/no/hay.json" }, captura());
  const fila = (t: string) => {
    const r = resolverRubrica(t, m, captura());
    return [r.rc, r.fila, r.modelo, r.effort];
  };
  assert.deepEqual(fila("A=chico B=ejecutar C=completo D=bajo E=si"), [0, "10", "claude-haiku-5-5", "xhigh"]);
  assert.deepEqual(fila("A=2-3 B=decidir C=completo D=alto E=si"), [0, "4", "claude-opus-5-6", "medium"]);
  assert.deepEqual(fila("A=mediano B=ejecutar C=parcial D=bajo E=si"), [3, "7b", "", ""]);
  assert.deepEqual(fila("A=mediano B=ejecutar C=parcial D=bajo E=si I=si"), [0, "7b", "claude-sonnet-5-6", "high"]);
  assert.deepEqual(fila("A=grande B=ejecutar C=completo D=bajo E=si I=si K=si"), [3, "1c", "", ""]);
  assert.deepEqual(fila("a=1 b=ejecutar c=completo d=alto e=no"), [0, "3a", "claude-opus-5-6", "medium"]);
  assert.equal(fila("A=chico B=ejecutar C=completo D=bajo")[0], 2);
});

test("modelos.json: validación, excluir y efforts_permitidos", () => {
  assert.equal(problemaModelos([]), "no es un objeto JSON");
  assert.equal(problemaModelos({ version: 1 }), "");
  assert.equal(problemaModelos({ version: 1, workers: { rapido: { modelo: "claude-x" } } }), "tipo de worker desconocido: rapido");
  assert.equal(problemaModelos({ version: 1, workers: { debug: "claude-x" } }), "", "un worker que no es objeto no tiene .modelo? que mostrar (como jq)");
  assert.match(problemaModelos({ version: 1, workers: { debug: null } }), /^workers.debug: modelo desconocido null/);
  assert.equal(problemaModelos({ version: 1, sin_cupo: "nunca" }), 'sin_cupo "nunca" (otro, esperar o fallar)');
  const d = sandbox();
  const f = path.join(d.raiz, "m.json");
  writeFileSync(f, JSON.stringify({ version: 1, excluir: ["agy:*", "claude-opus-5-6", "Haiku"], efforts_permitidos: { sonnet: ["high", "low"], "claude-sonnet-5-6": ["medium"] } }));
  const m = new Modelos({ TRAMA_MODELOS: f }, captura());
  assert.equal(m.excluidoPor("agy:gpt-oss-120b-medium"), "agy:*");
  assert.equal(m.excluidoPor("claude-opus-5-6-high"), "claude-opus-5-6");
  assert.equal(m.excluidoPor("claude-opus-5-60"), null);
  assert.equal(m.excluidoPor("CLAUDE-HAIKU-5-5"), "Haiku");
  assert.deepEqual(m.effortsPermitidosDe("claude-sonnet-5-6"), ["medium"]);
  assert.deepEqual(m.effortsPermitidosDe("claude-sonnet-4"), ["low", "high"]);
  assert.equal(m.effortsPermitidosDe("claude-opus-5-6"), null);
  assert.equal(m.effortApagado("claude-sonnet-4", "medium"), "low high");
});

test("modelos.json roto: avisa en cada consulta hasta la primera lectura del shell principal (como los $(…) del bash)", () => {
  const d = sandbox();
  const f = path.join(d.raiz, "roto.json");
  writeFileSync(f, "{");
  const io = captura();
  const m = new Modelos({ TRAMA_MODELOS: f }, io);
  m.clave("sin_cupo");
  m.excluidoPor("x");
  assert.equal(io.e.split("\n").filter(Boolean).length, 2);
  assert.equal(m.cargar(), false);
  m.clave("sin_cupo");
  assert.equal(io.e.split("\n").filter(Boolean).length, 3);
  assert.match(io.e, /no va \(no es JSON válido\); sigo con los modelos de siempre/);
});

// ------------------------------------------------------------------------------------------- la política entera

test("desde un líder de agy (TRAMA_LIDER_AGY=1) el worker sale --async solo; --leer y un líder común no", async () => {
  const d = sandbox({ PA_PLAN: "pro", PA_REPARTO: "0" });
  const solo = await pa(["demo", "-m", "claude-opus-5-6", "hacé algo"], { ...d.env, TRAMA_LIDER_AGY: "1" });
  assert.equal(solo.l?.async, true);
  assert.match(solo.e, /tu líder corre dentro de agy.*--async/);
  const leer = await pa(["demo", "--leer", "-m", "claude-opus-5-6", "mirá algo"], { ...d.env, TRAMA_LIDER_AGY: "1" });
  assert.equal(leer.l?.async, false);
  const comun = await pa(["demo", "-m", "claude-opus-5-6", "hacé algo"], d.env);
  assert.equal(comun.l?.async, false);
  assert.doesNotMatch(comun.e, /tu líder corre dentro de agy/);
  const hijo = await pa(["demo", "-m", "claude-opus-5-6", "hacé algo"], { ...d.env, TRAMA_LIDER_AGY: "1", PA_ASYNC: "1" });
  assert.equal(hijo.l?.async, false, "el hijo de --async ya es el background: no se relanza");
});

test("política: plan pro, opus sin --effort va medium y avisa el brief incompleto", async () => {
  const d = sandbox({ PA_PLAN: "pro", PA_REPARTO: "0" });
  const r = await pa(["demo", "-m", "claude-opus-5-6", "hacé algo"], d.env);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.esfuerzo, "medium");
  assert.equal(r.l?.motor, "claude");
  assert.equal(r.l?.maxTurns, "50", "sin --max-turns, el tope sale del tipo (sin tipo: codigo-acotado)");
  assert.equal(r.l?.cuentaUsada, "claude");
  assert.match(r.e, /a la tarea le falta "Listo cuando" .* y "Cómo verificar"/);
});

test("política: reparto elige modelo y effort sin -m", async () => {
  const d = sandbox();
  const rep = repartoFalso({ elegir: { rc: 0, salida: JSON.stringify({ modelo: "claude-haiku-5-5", effort: "high", motivo: "barato|y\ncon cupo" }) } });
  const r = await pa(["demo", "--tipo", "debug", "Listo cuando: x. Cómo verificar: y"], d.env, { reparto: () => rep });
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "claude-haiku-5-5");
  assert.equal(r.l?.esfuerzo, "high");
  assert.ok(r.l?.vinoDeReparto);
  assert.equal(r.l?.repartoTipoRelanzable, "debug");
  assert.match(r.e, /pa: reparto \(debug\) → claude-haiku-5-5 effort high: barato y con cupo\n/);
  assert.match(r.e, /pa: aviso: sin -m\. Sigo con claude-haiku-5-5 effort high/);
  assert.deepEqual(rep.llamadas, ["elegir debug", "tabla"]);
});

test("política: reparto todo lleno con sin_cupo=fallar sale 96; reparto colgado cae al default", async () => {
  const d = sandbox();
  const f = path.join(d.raiz, "m.json");
  writeFileSync(f, JSON.stringify({ version: 1, sin_cupo: "fallar" }));
  const lleno = repartoFalso({ elegir: { rc: 0, salida: JSON.stringify({ modelo: "claude-haiku-5-5", todo_lleno: true }) } });
  const r = await pa(["demo", "x"], { ...d.env, TRAMA_MODELOS: f }, { reparto: () => lleno });
  assert.equal(r.rc, 96);
  assert.match(r.e, /no hay cupo para codigo-acotado .* sin_cupo=fallar \(sin_cupo de modelos.json\): no lanzo/);
  const colgado = repartoFalso({ elegir: { rc: 124, salida: "" } });
  const s = await pa(["demo", "--leer", "x"], d.env, { reparto: () => colgado });
  assert.equal(s.rc, 0, s.e);
  assert.equal(s.l?.modelo, "claude-sonnet-5-6");
  assert.match(s.e, /pa: reparto falló \(timeout tras 15s\); sigo con claude-sonnet-5-6\./);
});

test("política: reparto que no se encuentra (127) se dice con dónde se buscó, y sin -m ya no se le pide al líder que elija -m", async () => {
  const d = sandbox();
  const rep = { ...repartoFalso({ elegir: { rc: 127, salida: "" } }), ruta: "/falso/motor/bin/reparto" };
  const r = await pa(["demo", "--tipo", "debug", "Listo cuando: x. Cómo verificar: y"], d.env, { reparto: () => rep });
  assert.equal(r.rc, 0, r.e);
  assert.match(r.e, /pa: reparto falló \(no existe \/falso\/motor\/bin\/reparto; motor .* \(vía .*\), busqué en .*\); sigo con claude-sonnet-5-6\./);
  assert.match(r.e, /pa: aviso: sin -m\. Sigo con claude-sonnet-5-6/);
  assert.doesNotMatch(r.e, /elegí vos|-m <id> --effort/);
});

test("política: -m sin cupo avisa y sugiere otro; con sin_cupo=fallar no lanza", async () => {
  const d = sandbox();
  const f = path.join(d.raiz, "m.json");
  writeFileSync(f, JSON.stringify({ version: 1, sin_cupo: "fallar" }));
  const tabla = JSON.stringify({ modelos: [{ id: "claude-opus-5-6", agotado: true, vuelve: "mañana" }] });
  const rep = repartoFalso({ tabla, elegir: { rc: 0, salida: JSON.stringify({ modelo: "claude-sonnet-5-6", effort: "high" }) } });
  const r = await pa(["demo", "-m", "claude-opus-5-6", "x"], { ...d.env, TRAMA_MODELOS: f }, { reparto: () => rep });
  assert.equal(r.rc, 96);
  assert.match(r.e, /claude-opus-5-6 no tiene cupo ahora \(vuelve mañana\)\. Alternativa que sugiere reparto para codigo-acotado: -m claude-sonnet-5-6 --effort high\./);
});

test("política: agy que no va cae a su equivalente Claude; --seguir retoma el modelo de la corrida", async () => {
  const d = sandbox({ PA_REPARTO: "0" });
  const r = await pa(["demo", "-m", "Gemini-4-Argon-High", "x"], d.env, { motores: { chequearGemini: async () => "agy no está instalado" } });
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "claude-opus-5-6");
  assert.equal(r.l?.esfuerzo, "medium");
  assert.equal(r.l?.geminiPedido, "gemini-4-argon-high");
  assert.match(r.e, /pa: gemini-4-argon-high → claude-opus-5-6 effort medium: agy no está instalado\./);

  const e = sandbox();
  mkdirSync(path.join(e.estado, "demo"), { recursive: true });
  writeFileSync(path.join(e.estado, "demo.session.ts"), "20260101-000000-1\n");
  writeFileSync(path.join(e.estado, "demo", "20260101-000000-1.hilo"), "modelo=claude-opus-5-6\neffort=xhigh\ncuenta=claude\n");
  const s = await pa(["demo", "--seguir", "seguí"], { ...e.env, PA_TIPO: "" });
  assert.equal(s.rc, 0, s.e);
  assert.equal(s.l?.modelo, "claude-opus-5-6");
  assert.equal(s.l?.esfuerzo, "xhigh");
  assert.equal(s.l?.cuentaSeguir, "claude");
});

/** Los ids de agy que `reparto` arma con su tabla (base + esfuerzo). */
const agyDeReparto = () => familiasTodas().filter((f) => f[3] === "google").flatMap(([base, , , , , , efs]) => (efs ?? []).map((e) => `${base}-${e}`));

test("todo modelo de agy que está en Ajustes o que reparto puede elegir se lanza con -m y tiene equivalente Claude", async () => {
  const ids = [...new Set([...GEMINI, ...agyDeReparto()])];
  assert.ok(ids.includes("gemini-helium-high"));
  const d = sandbox({ PA_REPARTO: "0" });
  for (const m of ids) {
    const r = await pa(["demo", "-m", m, "x"], d.env, { motores: { chequearGemini: async () => "" } });
    assert.equal(r.rc, 0, `${m}: ${r.e}`);
    assert.deepEqual([r.l?.motor, r.l?.modelo], ["agy", m]);
    const v = validarOtroMotor(m);
    assert.ok(v?.ok, m);
    assert.match(equivalenteDeMotores(m), /^claude-\S+ (low|medium|high|xhigh)$/, m);
    assert.deepEqual(geminiEquivalente(m), equivalenteDeMotores(m).split(" "), m);
    assert.equal(problemaModelos({ version: 1, workers: { default: { modelo: m } } }), "", m);
  }
  // y al revés: un Gemini de Ajustes que reparto no conoce nunca se elegiría solo
  assert.deepEqual(GEMINI.filter((m) => !agyDeReparto().includes(m)), []);
});

test("los demás modelos de la tabla de reparto (Claude y ChatGPT) también se lanzan con -m", async () => {
  const d = sandbox({ PA_REPARTO: "0" });
  for (const [base, , , prov, , , efs] of familiasTodas().filter((f) => f[3] !== "google")) {
    for (const m of prov === "openai" ? (efs ?? []).map((e) => `${base}-${e}`) : [base]) {
      const r = await pa(["demo", "-m", m, "x"], d.env, { motores: { chequearCodex: async () => "" } });
      assert.equal(r.rc, 0, `${m}: ${r.e}`);
    }
  }
});

test("un Gemini nuevo que ofrece el agy de la cuenta se lanza (reparto ya lo puede elegir); Flash y lo que no se ofrece, no", async () => {
  const d = sandbox({ PA_REPARTO: "0" });
  const rep = { ...repartoFalso(), agyModelos: async () => ["gemini-5-krypton-high", "gemini-3.8-flash-high"] };
  const correr = (m: string) => pa(["demo", "-m", m, "x"], d.env, { reparto: () => rep, motores: { chequearGemini: async () => "" } });
  const r = await correr("gemini-5-krypton-high");
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "gemini-5-krypton-high");
  for (const m of ["gemini-3.8-flash-high", "gemini-5-xenon-high"]) {
    const no = await correr(m);
    assert.equal(no.rc, 2, m);
    assert.match(no.e, /gemini-helium-\{low,medium,high,xhigh\}/);
  }
});

test("«helium» en excluir y en efforts_permitidos de modelos.json también rige en pa", () => {
  const d = sandbox();
  const f = path.join(d.raiz, "modelos.json");
  writeFileSync(f, JSON.stringify({ version: 1, excluir: ["helium"], efforts_permitidos: { helium: ["high"] } }));
  const m = new Modelos({ ...d.env, TRAMA_MODELOS: f }, captura());
  assert.equal(m.excluidoPor("gemini-helium-high"), "helium");
  assert.equal(m.effortApagado("gemini-helium-low", "low"), "high");
});

test("política: Fable no tiene veto (sólo effort max pide --ok-dueno) y --seguir lo retoma", async () => {
  const d = sandbox({ PA_REPARTO: "0" });
  const r = await pa(["demo", "-m", "claude-fable-5-2", "x"], d.env);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "claude-fable-5-2");
  const m = await pa(["demo", "-m", "claude-fable-5-2", "--effort", "max", "x"], d.env);
  assert.equal(m.rc, 2);
  assert.match(m.e, /effort 'max' con 'claude-fable-5-2' no va sin --ok-dueno/);
  assert.doesNotMatch(m.e, /créditos/);
  assert.equal((await pa(["demo", "-m", "claude-fable-5-2", "--effort", "max", "--ok-dueno", "x"], d.env)).rc, 0);
  const e = sandbox();
  mkdirSync(path.join(e.estado, "demo"), { recursive: true });
  writeFileSync(path.join(e.estado, "demo.session.ts"), "20260101-000000-1\n");
  writeFileSync(path.join(e.estado, "demo", "20260101-000000-1.hilo"), "modelo=claude-fable-5-2\neffort=high\ncuenta=claude\n");
  const s = await pa(["demo", "--seguir", "seguí"], { ...e.env, PA_TIPO: "" });
  assert.equal(s.rc, 0, s.e);
  assert.equal(s.l?.modelo, "claude-fable-5-2");
});

test("lo que no está portado sale 70 sin hacer nada", async () => {
  const d = sandbox();
  const r = await pa(["--estado"], d.env);
  assert.equal(r.rc, 70);
  assert.match(r.e, /pa --estado todavía no está en el pa de TypeScript/);
  const s = await pa(["demo", "--ramas"], d.env);
  assert.equal(s.rc, 70);
  const t = await pa(["--estado"], d.env, { globales: { estado: () => 0 } });
  assert.equal(t.rc, 0);
});

test("política: reparto elige Gemini y el pedido trae ssh: va con Gemini (sin candado de red)", async () => {
  const d = sandbox();
  const rep = repartoFalso({ elegir: { rc: 0, salida: JSON.stringify({ modelo: "gemini-4-argon-low", effort: "low", motivo: "el que alcanza" }) } });
  const chequearGemini = async () => "";
  const r = await pa(["demo", "--tipo", "codigo-acotado", "apagá n8n por ssh servidor"], d.env, { reparto: () => rep, motores: { chequearGemini } });
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "gemini-4-argon-low");
  assert.doesNotMatch(r.e, /fuera del worktree|necesita red/);
});

test("política: reparto elige Gemini y el pedido trae una clave: cae sola al equivalente Claude", async () => {
  const d = sandbox();
  const rep = repartoFalso({ elegir: { rc: 0, salida: JSON.stringify({ modelo: "gemini-4-argon-low", effort: "low", motivo: "el que alcanza" }) } });
  // el chequeo de agy de verdad (privacidad primero): no hace falta agy instalado para que el candado salte
  const chequearGemini = async (_m: string, l: Llamada) => chequearAgy({ proyecto: l.proyecto, tarea: l.tarea, env: d.env, plat: "linux" });
  const r = await pa(["demo", "--tipo", "codigo-acotado", "usá la key sk-abcd1234 para probar"], d.env, { reparto: () => rep, motores: { chequearGemini } });
  assert.equal(r.rc, 0, r.e);
  assert.match(r.l?.modelo ?? "", /^claude-/);
  assert.equal(r.l?.geminiPedido, "gemini-4-argon-low");
  assert.match(r.e, /el pedido parece traer una clave de API/);
});

