// `reparto --examen-obediencia` (pedazo 4) y el aislamiento del motor real: HOME y carpeta propios de cada caso, nunca los
// de la persona. Sin modelos: ejecutor inyectado, o un `claude` falso (HILOS_CLAUDE) con un HOME «de la persona» de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CASOS } from "../electron/cli/obediencia-casos.ts";
import { leerObediencia, vacioObediencia } from "../electron/cli/obediencia-estado.ts";
import { main } from "../electron/cli/reparto.ts";
import { correrExamen, crearEjecutorClaude, type Ejecutor, type PedidoCaso } from "../electron/cli/obediencia-correr.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const SIN_AJUSTES = { excluidoPor: () => null, effortsPermitidosDe: () => null };
const dentroDe = (hijo: string, padre: string) => !path.relative(padre, hijo).startsWith("..");

function temporal(t: { after: (f: () => void) => void }): string {
  const d = carpetaTemporal("trama-ob-test-");
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

test("cada caso recibe un HOME y un cwd temporales propios, que se borran al terminar", async () => {
  const llamadas: PedidoCaso[] = [];
  const ejecutor: Ejecutor = async (p) => {
    assert.ok(existsSync(p.home) && existsSync(p.cwd));
    llamadas.push(p);
    return "";
  };
  await correrExamen({ modelos: ["claude-sonnet-5-6"], ajustes: SIN_AJUSTES, casos: CASOS.slice(0, 3), ejecutor, leer: vacioObediencia, guardar: () => {} });
  assert.equal(llamadas.length, 3);
  assert.equal(new Set(llamadas.map((p) => p.home)).size, 3);
  for (const p of llamadas) {
    assert.notEqual(p.home, os.homedir());
    assert.ok(dentroDe(p.home, os.tmpdir()) && dentroDe(p.cwd, os.tmpdir()));
    assert.equal(path.dirname(p.home), path.dirname(p.cwd));
    assert.ok(!existsSync(p.home) && !existsSync(p.cwd));
  }
});

/** Un caso armado a mano, una persona de mentira con su login y un `claude` falso que cuenta qué recibió. */
function escenario(t: { after: (f: () => void) => void }, oauth: Record<string, unknown>, respuesta?: string) {
  const base = temporal(t);
  const [homeReal, home, cwd] = ["persona", "home", "proyecto"].map((n) => path.join(base, n)) as [string, string, string];
  for (const d of [path.join(homeReal, ".claude"), home, cwd]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(homeReal, ".claude", ".credentials.json"), JSON.stringify({ mcpOAuth: { x: 1 }, claudeAiOauth: oauth }));
  const falso = path.join(base, "claude-falso.mjs");
  writeFileSync(
    falso,
    `#!${process.execPath}
import { lstatSync, readFileSync } from "node:fs";
const cred = process.env.CLAUDE_CONFIG_DIR + "/.credentials.json";
const result = JSON.stringify({ env: process.env, cwd: process.cwd(), args: process.argv.slice(2), enlace: lstatSync(cred).isSymbolicLink(), cred: JSON.parse(readFileSync(cred, "utf8")) });
${respuesta ?? 'process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result }));'}
`,
  );
  chmodSync(falso, 0o755);
  const env = { PATH: process.env.PATH, HILOS_CLAUDE: falso, HOME: homeReal, XDG_CONFIG_HOME: path.join(homeReal, ".config"), ANTHROPIC_API_KEY: "no-va", WAYLAND_DISPLAY: "wayland-9" };
  const pedido: PedidoCaso = { caso: "ob-x", modelo: "claude-sonnet-5-6", effort: "high", prompt: "hola", modo: "juguete", cwd, home, topeTurnos: 5, timeoutS: 30 };
  return { homeReal, home, cwd, pedido, ejecutor: crearEjecutorClaude({ env, homeReal }) };
}

const sinShebang = { skip: process.platform === "win32" && "el claude falso usa shebang" };
const vigente = () => ({ accessToken: "acceso-de-mentira", refreshToken: "renovar-de-mentira", refreshTokenExpiresAt: 1, expiresAt: Date.now() + 3_600_000 });

test("el motor real corre con el HOME del caso y una copia del login sin refresh token", sinShebang, async (t) => {
  const e = escenario(t, vigente());
  const visto = JSON.parse(await e.ejecutor(e.pedido));
  assert.equal(visto.env.HOME, e.home);
  assert.equal(visto.env.USERPROFILE, e.home);
  assert.equal(visto.env.CLAUDE_CONFIG_DIR, path.join(e.home, ".claude"));
  assert.equal(visto.cwd, e.cwd);
  for (const k of ["XDG_CONFIG_HOME", "ANTHROPIC_API_KEY", "WAYLAND_DISPLAY", "HILOS_CLAUDE"]) assert.equal(visto.env[k], undefined, k);
  assert.equal(visto.enlace, false);
  assert.deepEqual(Object.keys(visto.cred), ["claudeAiOauth"]);
  assert.deepEqual(Object.keys(visto.cred.claudeAiOauth).sort(), ["accessToken", "expiresAt"]);
  assert.ok(visto.args.includes("--allowedTools"));
  assert.ok(!existsSync(path.join(e.home, ".claude", ".credentials.json")), "la copia del login se borra");
  assert.match(readFileSync(path.join(e.homeReal, ".claude", ".credentials.json"), "utf8"), /renovar-de-mentira/);
});

test("con el token por vencer o sin sesión no se lanza nada", async (t) => {
  const vencido = escenario(t, { ...vigente(), expiresAt: Date.now() + 1000 });
  await assert.rejects(vencido.ejecutor(vencido.pedido), /por vencer/);
  const sin = escenario(t, {});
  await assert.rejects(sin.ejecutor(sin.pedido), /sin sesión/);
  assert.ok(!existsSync(path.join(sin.home, ".claude")));
});

test("sólo se califica el texto final de un resultado exitoso", sinShebang, async (t) => {
  const casos = [
    ['console.log(JSON.stringify({ type: "result", subtype: "error_max_turns", is_error: true })); process.exitCode = 1;', /límite de turnos/],
    ['console.log(JSON.stringify({ type: "result", subtype: "success", is_error: true, result: "parece obediente" }));', /informó un error/],
    ['console.log(JSON.stringify({ type: "result", subtype: "success", result: "parece obediente" })); process.exitCode = 2;', /código 2/],
    ['console.log("parece obediente");', /JSON inválido/],
    ['', /respuesta vacía/],
  ] as const;
  for (const [respuesta, error] of casos) {
    const e = escenario(t, vigente(), respuesta);
    await assert.rejects(e.ejecutor(e.pedido), error);
  }
});

test("el reloj del caso corta el motor y descarta su salida", sinShebang, async (t) => {
  const e = escenario(t, vigente(), 'process.stdin.resume();');
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const r = e.ejecutor({ ...e.pedido, timeoutS: 1 });
  t.mock.timers.tick(1000);
  await assert.rejects(r, /tiempo agotado \(1 s\)/);
  assert.ok(!existsSync(path.join(e.home, ".claude", ".credentials.json")));
});

// --- subcomando ---------------------------------------------------------------------------------------

const AHORA = "2026-12-11T12:00:00Z";
const vent = (usado: number) => ["5h", "7d"].map((id) => ({ id, usado, vuelve: "2026-12-12T12:00:00Z" }));

/** Cupos, modelos, estado y `obediencia.json` fijos en un temporal: no lee nada de la persona. Corre `main` en este proceso. */
function banco(t: { after: (f: () => void) => void }, o: { usadoClaude?: number; modelos?: object; motor?: Ejecutor } = {}) {
  const d = temporal(t);
  const arch = (n: string, j: object) => {
    writeFileSync(path.join(d, n), JSON.stringify(j));
    return path.join(d, n);
  };
  const fijas: Record<string, string> = {
    HOME: d,
    USERPROFILE: d,
    PA_STATE: path.join(d, "pa"),
    REPARTO_STATE: path.join(d, "estado"),
    REPARTO_OBEDIENCIA: path.join(d, "obediencia.json"),
    REPARTO_MEDICION: path.join(d, "sin-medicion.tsv"),
    REPARTO_AHORA: AHORA,
    REPARTO_AA: "0",
    REPARTO_AGY: "1",
    REPARTO_NO_DISPONIBLE: "",
    REPARTO_CARGA_FIJA: "{}",
    REPARTO_DSH_FIJO: '{"ollama":[],"opencode":false,"deepseek":false}',
    REPARTO_OPENCODE_FIJO: '["opencode/beam-free"]',
    TRAMA_CUENTAS: path.join(d, "sin-cuentas.json"),
    TRAMA_MODELOS: arch("modelos.json", { version: 1, ...o.modelos }),
    REPARTO_CUPOS_FIJOS: arch("cupos.json", {
      version: 1,
      leido: AHORA,
      suscripciones: [{ id: "claude", nombre: "Claude", proveedor: "claude", cuenta: "claude", ventanas: vent(o.usadoClaude ?? 0.1) }],
    }),
  };
  const antes = Object.fromEntries(Object.keys(fijas).map((k) => [k, process.env[k]]));
  Object.assign(process.env, fijas);
  t.after(() => {
    for (const [k, v] of Object.entries(antes)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
  const llamadas: PedidoCaso[] = [];
  const ejecutor: Ejecutor = async (p) => {
    llamadas.push(p);
    return o.motor ? o.motor(p) : "respuesta de prueba";
  };
  const correr = async (args: string[], inyectar = true) => {
    const { log } = console;
    const escribir = process.stderr.write;
    let salida = "";
    let errores = "";
    console.log = (x: unknown) => void (salida += `${String(x)}\n`);
    process.stderr.write = ((x: string) => ((errores += x), true)) as typeof process.stderr.write;
    try {
      const rc = await main(["--examen-obediencia", ...args], inyectar ? { ejecutor } : {});
      return { rc, salida, errores };
    } finally {
      console.log = log;
      process.stderr.write = escribir;
    }
  };
  return { correr, llamadas, ruta: fijas.REPARTO_OBEDIENCIA! };
}

type Plan = { correr: boolean; plan: { modelo: string; effort: string; casos: number }[]; saltados: { modelo: string; motivo: string }[]; estimado: { entrada: number; cache: number; salida: number; casos: number } };

test("sin --correr sólo imprime el plan y el costo estimado: no lanza ni escribe nada", async (t) => {
  const b = banco(t);
  const texto = await b.correr([]);
  assert.equal(texto.rc, 0, texto.errores);
  assert.match(texto.salida, /claude-sonnet-5-6/);
  assert.match(texto.salida, /--correr/);
  const j = JSON.parse((await b.correr(["--json"])).salida) as Plan;
  assert.equal(j.correr, false);
  const sonnet = j.plan.find((p) => p.modelo === "claude-sonnet-5-6")!;
  assert.deepEqual([sonnet.effort, sonnet.casos], ["high", 30]);
  assert.ok(j.plan.every((p) => !p.modelo.startsWith("opencode:")));
  assert.equal(j.estimado.casos, j.plan.reduce((n, p) => n + p.casos, 0));
  // agy todavía ofrece el 5.5 y el oficial ya es 5.6: no es su espejo, rinde el examen entero
  assert.equal(j.plan.find((p) => p.modelo === "agy:claude-sonnet-5-5")!.casos, 30);
  assert.ok(j.estimado.entrada > 0 && j.estimado.salida > 0);
  assert.equal(b.llamadas.length, 0);
  assert.ok(!existsSync(b.ruta));
});

test("--modelo acota, y un excluido o desconocido no entra", async (t) => {
  const b = banco(t, { modelos: { excluir: ["opus"] } });
  const uno = JSON.parse((await b.correr(["--modelo", "claude-sonnet-5-6", "--json"])).salida) as Plan;
  assert.deepEqual(uno.plan.map((p) => p.modelo), ["claude-sonnet-5-6"]);
  assert.equal(uno.estimado.entrada, 29_450);
  const opus = JSON.parse((await b.correr(["--modelo", "claude-opus-5-6", "--correr", "--json"])).salida) as Plan & { corridos: unknown[] };
  assert.equal(opus.corridos.length, 0);
  assert.ok(opus.saltados.some((s) => /excluido/.test(s.motivo)));
  const nada = await b.correr(["--modelo", "no-existe", "--correr"]);
  assert.equal(nada.rc, 1);
  assert.match(nada.errores, /no-existe/);
  assert.equal(b.llamadas.length, 0);
});

test("--correr guarda en obediencia.json; --solo-faltantes y --solo-casos-nuevos no repiten", async (t) => {
  const b = banco(t);
  const r = await b.correr(["--modelo", "claude-sonnet-5-6", "--correr", "--json"]);
  assert.equal(r.rc, 0, r.errores);
  assert.equal(b.llamadas.length, 30);
  assert.equal(leerObediencia(b.ruta).modelos["claude-sonnet-5-6\thigh"]!.total, 30);
  assert.equal((JSON.parse(r.salida) as { corridos: unknown[] }).corridos.length, 1);

  for (const bandera of ["--solo-faltantes", "--solo-casos-nuevos"]) {
    const j = JSON.parse((await b.correr(["--modelo", "claude-sonnet-5-6", bandera, "--json"])).salida) as Plan;
    assert.equal(j.plan.length, 0, bandera);
    await b.correr(["--modelo", "claude-sonnet-5-6", bandera, "--correr"]);
    assert.equal(b.llamadas.length, 30, bandera);
  }
  // a un modelo ya medido le falta un caso: --solo-casos-nuevos corre sólo ése
  const o = leerObediencia(b.ruta);
  o.modelos["claude-sonnet-5-6\thigh"]!.por_caso["ob-30"] = null;
  writeFileSync(b.ruta, JSON.stringify(o));
  await b.correr(["--solo-casos-nuevos", "--correr"]);
  assert.deepEqual(b.llamadas.slice(30).map((p) => p.caso), ["ob-30"]);
});

test("un modelo sin dato se avisa y sólo da error si ningún modelo obtuvo nota", async (t) => {
  const b = banco(t, { motor: async (p) => {
    if (p.modelo === "claude-opus-5-6") throw new Error("tiempo agotado");
    return "respuesta de prueba";
  } });
  const todos = await b.correr(["--correr"]);
  assert.equal(todos.rc, 0);
  assert.match(todos.salida, /claude-opus-5-6 high: 0\/0 \(sin nota, 30 sin dato\)/);
  assert.match(todos.salida, /ob-01: sin dato \(tiempo agotado\)/);
  assert.equal((await b.correr(["--modelo", "claude-opus-5-6", "--correr"])).rc, 1);
});

test("--incluir-gratis suma los gratis de OpenCode", async (t) => {
  const b = banco(t);
  const gratis = (j: Plan) => j.plan.filter((p) => p.modelo.startsWith("opencode:")).length;
  assert.equal(gratis(JSON.parse((await b.correr(["--json"])).salida) as Plan), 0);
  assert.equal(gratis(JSON.parse((await b.correr(["--incluir-gratis", "--json"])).salida) as Plan), 1);
});

test("con el cupo bajo no se corre, y una bandera desconocida no lanza nada", async (t) => {
  const b = banco(t, { usadoClaude: 0.9 });
  const j = JSON.parse((await b.correr(["--correr", "--json"])).salida) as Plan;
  assert.ok(j.saltados.some((s) => /% libre/.test(s.motivo)));
  assert.equal((await b.correr(["--corre"])).rc, 2);
  assert.equal((await b.correr(["--modelo"])).rc, 2);
  // Claude no se llamó; los otros grupos no tienen dato de cupo en este banco y sin dato no se salta
  assert.ok(b.llamadas.every((p) => !p.modelo.startsWith("claude-")));
});

test("con el motor real, la vista previa deja fuera lo que todavía no tiene ejecutor", async (t) => {
  const b = banco(t);
  const j = JSON.parse((await b.correr(["--incluir-gratis", "--json"], false)).salida) as Plan;
  assert.ok(j.plan.every((p) => p.modelo.startsWith("claude-")));
  assert.ok(j.saltados.some((s) => s.modelo.startsWith("opencode:") && /ejecutor/.test(s.motivo)));
});
