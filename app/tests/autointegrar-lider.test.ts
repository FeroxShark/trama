// electron/autointegrar.ts de punta a punta, con un `pa` falso que anota lo que le piden y un estado de prueba: «Integrar solo lo
// seguro» no toca la rama de un líder reciente (tampoco recién arrancado Trama, con las sesiones sin retomar) ni una frenada a mano,
// ni una con la prueba del encargo en rojo.
// 22/12/2026: la PC se reinició, ningún líder estaba vivo todavía y se integró una rama que su líder estaba por integrar.
import { registerHooks, syncBuiltinESMExports } from "node:module";
import { beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { esperarHasta } from "./esperar.ts";
import { testPosix as test } from "./plataforma.ts";
import { conCommit } from "../electron/cli/pa/auditoria.ts";
import { ponerEspera } from "../electron/cli/pa/espera-cupo.ts";
import type { HiloSeguro } from "../electron/seguro.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// Los módulos del main se importan entre sí con «.js» (lo que deja tsc): acá se corre el .ts.
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      try {
        return next(spec.replace(/\.js$/, ".ts"), ctx);
      } catch {}
    }
    return next(spec, ctx);
  },
});

const raiz = carpetaTemporal("autointegrar-");
const hilosDir = path.join(raiz, "hilos");
const paDir = path.join(raiz, "pa");
const sesiones = path.join(raiz, "claude", "sessions");
const repo = path.join(raiz, "demo");
const LLAMADAS = path.join(raiz, "llamadas");
const RCS = path.join(raiz, "rcs");
/** Cada orden de git que corre, para contar las que repite Trama. */
const TRAZA = path.join(raiz, "git-trace");
for (const d of [hilosDir, path.join(paDir, "demo"), path.join(paDir, "statusline"), sesiones, repo, RCS]) mkdirSync(d, { recursive: true });

const S = Math.floor(Date.now() / 1000);
const HORA = 3600;
const sid = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const RECIENTE = sid(1);
const VIEJO = sid(2);
const DORMIDO = sid(3);
const ARCHIVADO = sid(4);
const DESCONOCIDO = sid(5);
const lider = (s: string, ultimo: number, mas = {}) => ({ sid: s, nombre: s, modelo: "claude-opus-5-6", effort: "high", creado: ultimo - 60, ultimo, cache_ttl_s: null, modo: "default", ...mas });
writeFileSync(
  path.join(hilosDir, "lideres.json"),
  JSON.stringify({
    version: 1,
    lideres: [
      lider(RECIENTE, S - 2 * HORA),
      lider(VIEJO, S - 60 * HORA),
      // el último turno fue hace días, pero estaba abierto cuando se cortó la PC: espera que Trama lo levante
      lider(DORMIDO, S - 90 * HORA, { dormido: S - 60 }),
    ],
  }),
);
writeFileSync(path.join(hilosDir, "historial-chats.json"), JSON.stringify({ version: 1, chats: { [ARCHIVADO]: { como: "archivado", ts: Date.now() - 60_000 } } }));
writeFileSync(path.join(raiz, "registry.json"), JSON.stringify({ projects: [{ name: "demo", path: repo, tests: "true" }] }));
const pa = path.join(raiz, "pa-falso.sh");
writeFileSync(
  pa,
  `#!/bin/sh
echo "$*" >> '${LLAMADAS}'
[ "$1" = --archivar ] && [ -f '${RCS}/archivar-falla' ] && exit 1
[ "$2" = --auditar ] && { echo "pa: 'demo' lanzado en background (id: $(cat '${RCS}/auditor'), log: /tmp/x)."; exit 0; }
[ "$2" = --actualizar ] && { echo "pa: 'demo' lanzado en background (id: 20261222-020000-9, log: /tmp/x)."; exit 0; }
f='${RCS}'/"$3"
[ -f "$f" ] && { rc=$(head -n1 "$f"); sed -i 1d "$f"; [ -s "$f" ] || rm "$f"; exit "$rc"; }
exit 0
`,
);
chmodSync(pa, 0o755);
// `reparto` de mentira: contesta lo que diga `rcs/reparto` (sin ese archivo, un modelo con cupo).
const reparto = path.join(raiz, "reparto-falso.sh");
writeFileSync(reparto, `#!/bin/sh\necho x >> '${RCS}/reparto-llamadas'\ncat '${RCS}/reparto' 2>/dev/null || echo '{"modelo":"claude-sonnet-5-5","todo_lleno":false}'\n`);
chmodSync(reparto, 0o755);
Object.assign(process.env, {
  HOME: raiz,
  GIT_TRACE: TRAZA,
  HILOS_PA: pa,
  HILOS_REPARTO: reparto,
  HILOS_STATE: hilosDir,
  PA_STATE: paDir,
  HILOS_SESIONES: sesiones,
  CLAUDE_CONFIG_DIR: path.join(raiz, "claude"),
  XDG_CONFIG_HOME: path.join(raiz, ".config"),
  XDG_STATE_HOME: path.join(raiz, ".local", "state"),
  PROYECTOS_REGISTRY: path.join(raiz, "registry.json"),
});
for (const k of ["HILOS_BENCH", "HILOS_CAPTURA", "HILOS_CAPTURA_PNG"]) delete process.env[k];
const auto = await import("../electron/autointegrar.ts");

const git = (...a: string[]) => {
  const r = spawnSync("git", ["-C", repo, "-c", "user.email=a@b", "-c", "user.name=x", ...a], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
};
git("init", "-q", "-b", "main");
git("commit", "-q", "--allow-empty", "-m", "init");
/** Un commit en `rama` (la crea si falta) que deja `ruta` con `texto`; devuelve su sha. */
const commitear = (rama: string, ruta = "a.ts", texto = "export const a = 1;\n") => {
  git("checkout", "-q", ...(spawnSync("git", ["-C", repo, "rev-parse", "-q", "--verify", rama]).status === 0 ? [rama] : ["-b", rama, "main"]));
  writeFileSync(path.join(repo, ruta), texto);
  git("add", ruta);
  git("commit", "-q", "-m", `toca ${ruta}`);
  const sha = git("rev-parse", "HEAD");
  git("checkout", "-q", "main");
  return sha;
};

let n = 0;
const h = (x: Partial<HiloSeguro> & { sigue_de?: string } = {}): HiloSeguro => {
  const id = `20261222-010000-${++n}`;
  if (!x.rama) commitear(`pa/demo/${id}`);
  return { id, proyecto: "demo", estado: "listo", inicio: S - 1000 + n, rama: `pa/demo/${id}`, commits: 1, decision_nada: true, en_cola: false, jefe_id: null, rc: 0, ...x };
};
const llamadas = () => (existsSync(LLAMADAS) ? readFileSync(LLAMADAS, "utf8").trim().split("\n") : []);
const integradas = () => llamadas().filter((l) => l.includes("--integrar")).map((l) => l.split(" ")[2]);
const testigos = new Set<string>();
/** Barre la lista más una rama sin líder al final: las de un proyecto van de a una y en orden, así que cuando entra ésa ya se sabe qué se pidió antes. */
async function barrer(...hilos: HiloSeguro[]): Promise<string[]> {
  const testigo = h({ inicio: S });
  testigos.add(testigo.id);
  await auto.barrer([...hilos, testigo]);
  await esperarHasta(() => integradas().includes(testigo.id));
  return integradas().filter((id) => !testigos.has(id!)) as string[];
}
beforeEach(() => {
  rmSync(LLAMADAS, { force: true });
  rmSync(path.join(RCS, "reparto"), { force: true });
  // las auditorías de la prueba anterior: con una corriendo no se lanza otra
  for (const n of readdirSync(path.join(paDir, "demo"))) if (n.startsWith("20261222-030000-")) rmSync(path.join(paDir, "demo", n));
});

test("(a) la rama de un líder que no está vivo pero tuvo actividad hace poco no se integra sola", async () => {
  const r = h({ jefe_id: RECIENTE });
  assert.deepEqual(await barrer(r), []);
  assert.match(auto.integracionDe(r.id), /la integra el líder que la lanzó/);
});

test("(b) recién arrancado Trama, con sesiones sin retomar: nada de un líder que estaba abierto al cortarse", async () => {
  assert.deepEqual(await barrer(h({ jefe_id: DORMIDO }), h({ jefe_id: RECIENTE })), []);
});

test("(b) si no se puede saber cuándo estuvo activo el líder, no se integra", async () => {
  const r = h({ jefe_id: DESCONOCIDO });
  assert.deepEqual(await barrer(r), []);
  assert.match(auto.integracionDe(r.id), /no se sabe/);
});

test("(c) una rama frenada a mano no se integra sola, ni con un --actualizar más nuevo encima", async () => {
  const r = h();
  writeFileSync(path.join(paDir, "demo", `${r.id}.no-integrar`), `rama=${r.rama}\nmotivo=la auditoría la rechazó\n`);
  assert.deepEqual(await barrer(r), []);
  assert.match(auto.integracionDe(r.id), /frenada a mano: la auditoría la rechazó/);
  const actualizada = h({ rama: r.rama, sigue_de: r.id });
  assert.deepEqual(await barrer(r, actualizada), []);
});

test("un --actualizar que lanzó Trama no tiene líder propio: manda el de la rama", async () => {
  const r = h({ jefe_id: RECIENTE });
  assert.deepEqual(await barrer(r, h({ rama: r.rama, sigue_de: r.id })), []);
  // y si la corrida que continúa ya no está en la lista, no se sabe de quién es
  assert.deepEqual(await barrer(h({ sigue_de: "20261101-000000-1" })), []);
});

test("(c) si la frenan mientras corre el --actualizar automático, el reintento no la integra", async () => {
  const r = h();
  writeFileSync(path.join(RCS, r.id), "80\n");
  assert.deepEqual(await barrer(r), [r.id]);
  await esperarHasta(() => llamadas().includes(`demo --actualizar ${r.id} --async`));
  await esperarHasta(async () => (await auto.estadoAuto()).enCurso.some((e) => e.rama === r.rama && e.fase === "actualizando"));
  writeFileSync(path.join(paDir, "demo", `${r.id}.no-integrar`), `rama=${r.rama}\nmotivo=no va\n`);
  rmSync(LLAMADAS, { force: true });
  assert.deepEqual(await barrer(r, h({ id: "20261222-020000-9", rama: r.rama, inicio: S - 1, sigue_de: r.id })), []);
});

test("(d) sin líder, de un líder sin actividad desde hace más de 48 h, o archivado: se integra sola, como hoy", async () => {
  const rs = [h(), h({ jefe_id: VIEJO }), h({ jefe_id: ARCHIVADO })];
  assert.deepEqual(await barrer(...rs), rs.map((r) => r.id));
});

// Va antes de la prueba del 75: el repaso es uno solo y, con uno de verdad ya pendiente, el reloj de mentira no lo ve.
test("esperando cupo consulta a reparto una vez por barrida y vuelve a mirar solo, sin otra lista", async () => {
  const a = ramaSensible();
  const b = ramaSensible();
  writeFileSync(path.join(RCS, "reparto"), '{"modelo":"claude-sonnet-5-5","todo_lleno":true}\n');
  rmSync(path.join(RCS, "reparto-llamadas"), { force: true });
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await auto.barrer([a.r, b.r]);
    assert.equal(readFileSync(path.join(RCS, "reparto-llamadas"), "utf8"), "x\n");
    assert.deepEqual(auditadas(), []);
    rmSync(path.join(RCS, "reparto"));
    proximoAuditor();
    mock.timers.tick(60_000);
    // con el reloj de mentira no se puede usar `esperarHasta`
    for (const fin = Date.now() + 5000; !auditadas().length && Date.now() < fin; ) await new Promise((ok) => setImmediate(ok));
    assert.equal(auditadas().length, 1);
    // que termine lo que quedó de la barrida del repaso antes de la prueba siguiente
    for (const fin = Date.now() + 300; Date.now() < fin; ) await new Promise((ok) => setImmediate(ok));
  } finally {
    mock.timers.reset();
  }
});

const llamadasReparto = () => (existsSync(path.join(RCS, "reparto-llamadas")) ? readFileSync(path.join(RCS, "reparto-llamadas"), "utf8").trim().split("\n").length : 0);
/** Deja correr lo que quedó andando (git, reparto): con el reloj de mentira no sirve `esperarHasta`. */
const asentar = async (listo: () => boolean) => {
  // al menos medio segundo (para ver que NO pasó nada de más) y, si falta lo esperado, hasta 10 s
  for (const t = performance.now(); performance.now() < t + 500 || (!listo() && performance.now() < t + 10_000); ) await new Promise((ok) => setImmediate(ok));
};

test("sin cupo el repaso se espacia: cada vez más, y con la hora de reparto hasta ella (a lo sumo una hora)", async () => {
  const { r } = ramaSensible();
  const lleno = (vuelve?: number) => writeFileSync(path.join(RCS, "reparto"), JSON.stringify({ modelo: "claude-sonnet-5-5", todo_lleno: true, vuelve_antes: vuelve ? new Date(vuelve).toISOString() : null }));
  lleno();
  rmSync(path.join(RCS, "reparto-llamadas"), { force: true });
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  const MIN = 60_000;
  /** Pasan `min` minutos: cuántas veces se le preguntó a reparto en total. */
  const pasan = async (min: number, esperadas: number) => {
    mock.timers.tick(min * MIN);
    await asentar(() => llamadasReparto() >= esperadas);
    assert.equal(llamadasReparto(), esperadas, `a los ${min} min`);
  };
  try {
    await auto.barrer([r]);
    await asentar(() => llamadasReparto() >= 1);
    await pasan(1, 2);
    await pasan(1, 2);
    await pasan(1, 3);
    lleno(Date.now() + 5 * 24 * 60 * MIN);
    await pasan(4, 4);
    await pasan(59, 4);
    await pasan(1, 5);
    rmSync(path.join(RCS, "reparto"));
    proximoAuditor();
    await pasan(60, 6);
    await asentar(() => auditadas().length === 1);
    assert.equal(auditadas().length, 1);
  } finally {
    mock.timers.reset();
  }
});

test("con otra integración corriendo (75) no queda como falla: se intenta de nuevo con la lista siguiente", async () => {
  const r = h();
  writeFileSync(path.join(RCS, r.id), "75\n");
  assert.deepEqual(await barrer(r), [r.id]);
  await esperarHasta(async () => !(await auto.estadoAuto()).enCurso.length);
  assert.deepEqual((await auto.estadoAuto()).fallas, []);
  assert.deepEqual(await barrer(r), [r.id, r.id]);
});

/** `r` choca con main y queda esperando su `--actualizar`; las llamadas anotadas hasta ahí se olvidan. */
const actualizando = async (r: HiloSeguro) => {
  rmSync(LLAMADAS, { force: true });
  writeFileSync(path.join(RCS, r.id), "80\n");
  assert.deepEqual(await barrer(r), [r.id]);
  await esperarHasta(async () => (await auto.estadoAuto()).enCurso.some((e) => e.rama === r.rama && e.fase === "actualizando"));
  rmSync(LLAMADAS, { force: true });
};
const actualizada = (r: HiloSeguro, x: Partial<HiloSeguro> = {}) => h({ id: "20261222-020000-9", rama: r.rama, inicio: S - 1, sigue_de: r.id, ...x });

test("con la prueba del encargo en rojo no se integra sola y dice por qué; una corrida posterior en verde la habilita", async () => {
  const r = h({ verificacion: "rojo" });
  assert.deepEqual(await barrer(r), []);
  assert.equal(auto.integracionDe(r.id), "espera integración: la prueba que pedía el encargo sigue fallando");
  // un --actualizar a mano no trae prueba que repetir: el rojo sigue
  const sin = h({ rama: r.rama, sigue_de: r.id });
  assert.deepEqual(await barrer(r, sin), []);
  assert.equal(auto.integracionDe(sin.id), "espera integración: la prueba que pedía el encargo sigue fallando");
  const verde = h({ rama: r.rama, sigue_de: r.id, verificacion: "ok" });
  assert.deepEqual(await barrer(r, sin, verde), [verde.id]);
});

test("si pa no pudo repetir la prueba, se integra sola como siempre", async () => {
  const r = h({ verificacion: "no-repetida" });
  assert.deepEqual(await barrer(r), [r.id]);
});

test("el reintento después del --actualizar: con la DECISION en nada va; en rojo o pidiendo una decisión, no", async () => {
  const bien = h();
  await actualizando(bien);
  assert.deepEqual(await barrer(bien, actualizada(bien)), [bien.id]);
  for (const x of [{ verificacion: "rojo" }, { estado: "decision", decision_nada: false, decision: "Decidir si se borra la tabla vieja." }]) {
    const r = h();
    await actualizando(r);
    assert.deepEqual(await barrer(r, actualizada(r, x)), [], JSON.stringify(x));
    const e = await auto.estadoAuto();
    assert.equal(e.enCurso.some((y) => y.rama === r.rama), false, "no queda esperando para siempre");
    assert.equal(e.fallas.some((y) => y.rama === r.rama), false, "no es una falla: espera a alguien");
  }
});

// --- ramas sensibles -----------------------------------------------------------------------------

const auditadas = () => llamadas().filter((l) => l.includes("--auditar"));
let nAud = 0;
/** La próxima auditoría que lance Trama tendrá este id. */
const proximoAuditor = () => {
  const id = `20261222-030000-${++nAud}`;
  writeFileSync(path.join(RCS, "auditor"), id);
  return id;
};
/** Lo que deja en disco una auditoría de `sha`: corriendo (el pid de esta prueba) o terminada con ese RESULTADO. */
const auditoria = (id: string, rama: string, sha: string, resultado: string | null) => {
  const f = (e: string) => path.join(paDir, "demo", `${id}.${e}`);
  writeFileSync(f("leer"), "");
  writeFileSync(f("hilo"), `tarea=${conCommit(`AUDITORÍA de la rama ${rama} (sólo lectura: no modificás nada).\nQué hacer:`, sha).replaceAll("\n", " ")}\nleer=1\norigen=\n`);
  if (resultado === null) return writeFileSync(f("pid"), String(process.pid));
  rmSync(f("pid"), { force: true });
  writeFileSync(f("json"), JSON.stringify({ result: resultado }));
};
/** Una rama sensible, ya barrida una vez: se pidió su auditoría y está corriendo. */
const sensible = async () => {
  const r = h();
  const sha = commitear(r.rama!, "instalar.ts", 'spawn("sudo", ["-n", "true"]);\n');
  const aud = proximoAuditor();
  assert.deepEqual(await barrer(r), []);
  assert.equal(auditadas().length, 1);
  assert.match(auditadas()[0]!, new RegExp(`^demo --auditar ${r.id} --async --tipo debug .*sudo \\(instalar\\.ts\\)`));
  auditoria(aud, r.rama!, sha, null);
  return { r, sha, aud };
};

test("sensible sin auditar: no entra, pide la auditoría una sola vez y espera", async () => {
  const { r, aud } = await sensible();
  assert.deepEqual(await barrer(r), []);
  assert.deepEqual(await barrer(r), []);
  assert.equal(auditadas().length, 1);
  assert.equal(auto.integracionDe(r.id), `espera integración: toca algo sensible y la está revisando otro worker (${aud})`);
});

test("sensible y auditada bien en ese commit: entra sola, sin pedir otra", async () => {
  const { r, sha, aud } = await sensible();
  auditoria(aud, r.rama!, sha, "RESULTADO: VEREDICTO: sin problemas\nDECISION: nada");
  assert.deepEqual(await barrer(r), [r.id]);
  assert.equal(auditadas().length, 1);
});

test("sensible y auditada mal, dudosa o cortada: queda para el líder y no se pide otra", async () => {
  for (const [dijo, motivo] of [
    ["VEREDICTO: hay que arreglar\n1. ALTO a.ts:1", /pide cambios/],
    ["Se puede integrar, creo.", /no dio un veredicto claro/],
    ["", /no salió/],
  ] as const) {
    rmSync(LLAMADAS, { force: true });
    const { r, sha, aud } = await sensible();
    auditoria(aud, r.rama!, sha, dijo);
    assert.deepEqual(await barrer(r), []);
    assert.deepEqual(await barrer(r), []);
    assert.equal(auditadas().length, 1);
    assert.match(auto.integracionDe(r.id), motivo);
    assert.match((await auto.estadoAuto()).fallas.find((f) => f.rama === r.rama)?.error ?? "", motivo);
  }
});

test("la rama cambió después de la auditoría: la vieja no vale (ni buena ni mala) y se pide una del commit nuevo", async () => {
  for (const antes of ["VEREDICTO: sin problemas", "VEREDICTO: no integrar"]) {
    rmSync(LLAMADAS, { force: true });
    const { r, sha, aud } = await sensible();
    auditoria(aud, r.rama!, sha, antes);
    if (antes.includes("no integrar")) assert.deepEqual(await barrer(r), []);
    const nuevo = commitear(r.rama!, "b.ts");
    const otra = proximoAuditor();
    assert.deepEqual(await barrer(r), [], antes);
    assert.equal(auditadas().length, 2);
    assert.equal((await auto.estadoAuto()).fallas.some((f) => f.rama === r.rama), false);
    auditoria(otra, r.rama!, nuevo, "VEREDICTO: sin problemas");
    assert.deepEqual(await barrer(r), [r.id]);
    assert.equal(auditadas().length, 2);
  }
});

test("lo no sensible entra directo: ni una auditoría", async () => {
  const r = h();
  commitear(r.rama!, "LEEME.md", "Se instala con sudo.\n");
  assert.deepEqual(await barrer(r), [r.id]);
  assert.deepEqual(auditadas(), []);
});

test("si no se puede mirar qué trae la rama, no entra sola", async () => {
  const r = h({ rama: "pa/demo/no-existe" });
  assert.deepEqual(await barrer(r), []);
  assert.match(auto.integracionDe(r.id), /no se pudo mirar qué cambia la rama/);
});

test("una rama que frenó por trabajo sin commitear (86) no se insiste, y se vuelve a probar cuando el freno se fue", async () => {
  const r = h();
  const hilo = path.join(paDir, "demo", `${r.id}.hilo`);
  const parche = path.join(raiz, "p.patch");
  writeFileSync(parche, "x");
  writeFileSync(path.join(paDir, "demo", `${r.id}.corrida`), `rama=${r.rama}\nruta_trabajo=${repo}\n`);
  writeFileSync(hilo, `rama=${r.rama}\nrescate=${parche}\n`);
  writeFileSync(path.join(RCS, r.id), "86\n");
  assert.deepEqual(await barrer(r), [r.id]);
  await esperarHasta(async () => (await auto.estadoAuto()).fallas.some((f) => f.rama === r.rama && f.rc === 86));
  rmSync(LLAMADAS, { force: true });
  assert.deepEqual(await barrer(r), [], "nada cambió: no insiste");
  writeFileSync(hilo, `rama=${r.rama}\nrescate=\n`);
  rmSync(LLAMADAS, { force: true });
  assert.deepEqual(await barrer(r), [r.id]);
  await esperarHasta(async () => !(await auto.estadoAuto()).fallas.some((f) => f.rama === r.rama));
});

test("con el proyecto en un commit suelto, o con algo de la persona a medias, espera sin anotar una falla y entra cuando se arregla", async () => {
  const r = h();
  git("checkout", "-q", "--detach");
  await auto.barrer([r]);
  assert.deepEqual(integradas(), []);
  assert.match(auto.integracionDe(r.id), /no está en ninguna rama/);
  git("checkout", "-q", "main");
  const marca = path.join(repo, ".git", "REVERT_HEAD");
  writeFileSync(marca, `${git("rev-parse", "HEAD")}\n`);
  await auto.barrer([r]);
  rmSync(marca);
  assert.deepEqual(integradas(), []);
  assert.match(auto.integracionDe(r.id), /un revert a medias/);
  assert.deepEqual(await barrer(r), [r.id]);
  assert.equal((await auto.estadoAuto()).fallas.some((f) => f.rama === r.rama), false);
});

test("si esa espera pasa los 10 minutos se avisa una sola vez, con el motivo, y al arreglarse el aviso se va y la rama entra", async () => {
  const r = h();
  const avisos: { proyecto: string; que: string }[][] = [];
  auto.alCambiarAuto((e) => avisos.push(e.trabas.map(({ proyecto, que }) => ({ proyecto, que }))));
  const conAviso = () => avisos.filter((a) => a.length);
  // Sólo el reloj y el repaso de cada minuto: lo que espera a `git` sigue con los suyos.
  mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  const minuto = async () => {
    mock.timers.tick(60_000);
    await auto.mirarTrabas();
  };
  try {
    git("checkout", "-q", "--detach");
    await auto.barrer([r]);
    for (let i = 0; i < 9; i++) await minuto();
    assert.deepEqual((await auto.estadoAuto()).trabas, [], "a los 9 minutos todavía no");
    for (let i = 0; i < 6; i++) await minuto();
    await esperarHasta(() => conAviso().length > 0, { tope: Infinity });
    assert.deepEqual(conAviso(), [[{ proyecto: "demo", que: "" }]], "una sola vez, aunque siga");
    git("checkout", "-q", "main");
    await minuto();
    assert.deepEqual((await auto.estadoAuto()).trabas, []);
    mock.timers.reset();
    await esperarHasta(() => integradas().includes(r.id));
    assert.deepEqual(avisos.at(-1), []);
  } finally {
    mock.timers.reset();
    git("checkout", "-q", "main");
    auto.alCambiarAuto(() => {});
  }
});

test("el aviso nombra lo que quedó a medias, y se va si ya no hay ninguna rama esperando", async () => {
  const r = h();
  const marca = path.join(repo, ".git", "REVERT_HEAD");
  mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  try {
    writeFileSync(marca, `${git("rev-parse", "HEAD")}\n`);
    await auto.barrer([r]);
    mock.timers.tick(11 * 60_000);
    await auto.mirarTrabas();
    assert.deepEqual((await auto.estadoAuto()).trabas.map((x) => [x.proyecto, x.que]), [["demo", "revert"]]);
    await auto.barrer([{ ...r, estado: "integrado" }]);
    assert.deepEqual((await auto.estadoAuto()).trabas, []);
  } finally {
    mock.timers.reset();
    rmSync(marca, { force: true });
  }
});

test("si la carpeta de un proyecto desaparece, su aviso se va y los demás se siguen mirando", async () => {
  const otro = path.join(raiz, "otro");
  mkdirSync(path.join(paDir, "otro"), { recursive: true });
  mkdirSync(otro);
  spawnSync("git", ["init", "-q", "-b", "main", otro]);
  writeFileSync(path.join(otro, ".git", "MERGE_HEAD"), "");
  const registry = path.join(raiz, "registry.json");
  const deAntes = readFileSync(registry, "utf8");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "otro", path: otro, tests: "true" }, { name: "demo", path: repo, tests: "true" }] }));
  const deOtro = h({ proyecto: "otro", rama: "pa/otro/1" });
  const r = h();
  mock.timers.enable({ apis: ["Date", "setInterval"], now: Date.now() });
  try {
    git("checkout", "-q", "--detach");
    await auto.barrer([deOtro, r]);
    mock.timers.tick(11 * 60_000);
    await auto.mirarTrabas();
    assert.deepEqual((await auto.estadoAuto()).trabas.map((x) => x.proyecto), ["otro", "demo"]);
    rmSync(otro, { recursive: true });
    git("checkout", "-q", "main");
    await auto.mirarTrabas();
    assert.deepEqual((await auto.estadoAuto()).trabas, []);
    mock.timers.reset();
    await esperarHasta(() => integradas().includes(r.id));
  } finally {
    mock.timers.reset();
    git("checkout", "-q", "main");
    writeFileSync(registry, deAntes);
  }
});

// --- que no lance revisiones inútiles ------------------------------------------------------------

/** Una rama sensible con su archivo propio (lo de una prueba no tiene que coincidir con lo que otra dejó en main). */
let nSens = 0;
const ramaSensible = (x: Partial<HiloSeguro> & { tarea?: string } = {}) => {
  const archivo = `instalar${++nSens}.ts`;
  const r = h({ ...x, rama: `pa/demo/sensible-${nSens}` });
  const sha = commitear(r.rama!, archivo, `spawn("sudo", ["-n", "${nSens}"]);\n`);
  return { r, sha, archivo };
};

test("una rama cuyos commits ya están en main por contenido no se audita (ni queda como falla)", async () => {
  const { r, sha } = ramaSensible();
  git("commit", "-q", "--allow-empty", "-m", "otro trabajo");
  git("cherry-pick", sha);
  assert.deepEqual(await barrer(r), []);
  assert.deepEqual(auditadas(), []);
  assert.match(auto.integracionDe(r.id), /ya están en main/);
  assert.equal((await auto.estadoAuto()).fallas.some((f) => f.rama === r.rama), false);
});

test("si sólo coincide el título no la da por integrada ni la audita: queda para quien la lanzó", async () => {
  const { r, archivo } = ramaSensible();
  writeFileSync(path.join(repo, archivo), "otra cosa\n");
  git("add", archivo);
  git("commit", "-q", "-m", `toca ${archivo}`);
  assert.deepEqual(await barrer(r), []);
  assert.deepEqual(await barrer(r), []);
  assert.deepEqual(auditadas(), []);
  assert.match((await auto.estadoAuto()).fallas.find((f) => f.rama === r.rama)?.error ?? "", /mismo título/);
});

test("de a una en total: la segunda espera a que termine la primera", async () => {
  const a = ramaSensible();
  const b = ramaSensible();
  const aud = proximoAuditor();
  await barrer(a.r);
  auditoria(aud, a.r.rama!, a.sha, null);
  await barrer(a.r, b.r);
  assert.equal(auditadas().length, 1);
  assert.match(auto.integracionDe(b.r.id), /espera turno/);
  auditoria(aud, a.r.rama!, a.sha, "VEREDICTO: sin problemas");
  proximoAuditor();
  await barrer(a.r, b.r);
  assert.equal(auditadas().length, 2);
});

test("sin un modelo con cupo no lanza nada; con la lista siguiente, si ya hay, sí", async () => {
  const { r } = ramaSensible();
  writeFileSync(path.join(RCS, "reparto"), '{"modelo":"claude-sonnet-5-5","todo_lleno":true}\n');
  await barrer(r);
  assert.deepEqual(auditadas(), []);
  assert.match(auto.integracionDe(r.id), /haya cupo/);
  rmSync(path.join(RCS, "reparto"));
  proximoAuditor();
  await barrer(r);
  assert.equal(auditadas().length, 1);
});

test("el título de la auditoría dice qué revisa", async () => {
  const { r } = ramaSensible({ tarea: "# Objetivo: que el instalador no pida clave\n\nMás detalle" } as never);
  proximoAuditor();
  await barrer(r);
  assert.match(auditadas()[0]!, /--titulo Revisar antes de integrar: que el instalador no pida clave -- /);
});

test("una auditoría que no salió se archiva sola, queda como falla y no se vuelve a pedir", async () => {
  const { r, sha } = ramaSensible();
  const aud = proximoAuditor();
  await barrer(r);
  auditoria(aud, r.rama!, sha, "");
  await barrer(r);
  await barrer(r);
  assert.deepEqual(llamadas().filter((l) => l.startsWith("--archivar")), [`--archivar ${aud}`]);
  assert.equal(auditadas().length, 1);
  assert.match((await auto.estadoAuto()).fallas.find((f) => f.rama === r.rama)?.error ?? "", /no salió/);
});

const fallaDe = async (rama: string) => (await auto.estadoAuto()).fallas.find((f) => f.rama === rama);
const archivadas = () => llamadas().filter((l) => l.startsWith("--archivar"));

test("la auditoría que no salió de una rama ya resuelta o que cambió se archiva sin anotar falla", async () => {
  for (const caso of ["resuelta", "cambió"] as const) {
    rmSync(LLAMADAS, { force: true });
    const { r, sha } = ramaSensible();
    const aud = proximoAuditor();
    await barrer(r);
    auditoria(aud, r.rama!, sha, "");
    if (caso === "cambió") commitear(r.rama!, "nota.md", "otra\n");
    // la rama cambiada pide otra auditoría: que no salga todavía
    writeFileSync(path.join(RCS, "reparto"), '{"modelo":"claude-sonnet-5-5","todo_lleno":true}\n');
    await barrer(caso === "resuelta" ? { ...r, estado: "integrado" } : r);
    assert.deepEqual(archivadas(), [`--archivar ${aud}`], caso);
    assert.equal(await fallaDe(r.rama!), undefined, caso);
    rmSync(path.join(RCS, "reparto"));
    rmSync(path.join(paDir, "demo", `${aud}.leer`));
  }
});

test("la auditoría que no salió no pisa la falla de integración ya anotada", async () => {
  const { r, sha } = ramaSensible();
  const aud = proximoAuditor();
  await barrer(r);
  auditoria(aud, r.rama!, sha, null);
  // entra por una auditoría que lanzó el líder, con la de Trama todavía corriendo
  auditoria("20261222-030000-99", r.rama!, sha, "VEREDICTO: sin problemas");
  writeFileSync(path.join(RCS, r.id), "1\n");
  await barrer(r);
  await esperarHasta(async () => (await fallaDe(r.rama!))?.rc === 1);
  for (const e of ["leer", "hilo", "json"]) rmSync(path.join(paDir, "demo", `20261222-030000-99.${e}`));
  auditoria(aud, r.rama!, sha, "");
  await barrer(r);
  assert.deepEqual(archivadas(), [`--archivar ${aud}`]);
  assert.equal((await fallaDe(r.rama!))?.rc, 1);
});

test("archiva la auditoría que lanzó Trama o su continuación, nunca una lanzada a mano", async () => {
  for (const sigue of [false, true]) {
    rmSync(LLAMADAS, { force: true });
    const { r, sha } = ramaSensible();
    const aud = proximoAuditor();
    await barrer(r);
    auditoria(aud, r.rama!, sha, "");
    const cont = `20261222-030000-${sigue ? "97" : "96"}`;
    if (sigue) {
      writeFileSync(path.join(paDir, "demo", `${cont}.leer`), "");
      writeFileSync(path.join(paDir, "demo", `${cont}.hilo`), `tarea=sigue\nleer=1\norigen=${aud}\n`);
    }
    auditoria("20261222-030000-98", r.rama!, sha, ""); // la del líder, más nueva
    await barrer(r);
    assert.deepEqual(archivadas(), [`--archivar ${sigue ? cont : aud}`]);
    for (const n of readdirSync(path.join(paDir, "demo"))) if (n.startsWith("20261222-030000-")) rmSync(path.join(paDir, "demo", n));
  }
});

test("la falla por «mismo título» se borra cuando los cambios entran a main", async () => {
  const { r, sha, archivo } = ramaSensible();
  writeFileSync(path.join(repo, archivo), "otra cosa\n");
  git("add", archivo);
  git("commit", "-q", "-m", `toca ${archivo}`);
  await barrer(r);
  assert.match((await fallaDe(r.rama!))?.error ?? "", /mismo título/);
  git("revert", "--no-edit", "HEAD");
  git("cherry-pick", sha);
  await barrer(r);
  assert.equal(await fallaDe(r.rama!), undefined);
  assert.match(auto.integracionDe(r.id), /ya están en main/);
});

test("la marca del reintento no se pierde si al volver del --actualizar tiene que esperar turno: un segundo 80 es una falla", async () => {
  const r = h();
  await actualizando(r);
  // la rama rebasada toca algo sensible, y hay otra revisión corriendo
  const sha = commitear(r.rama!, "instalar-reintento.ts", 'spawn("sudo", ["-n", "reintento"]);\n');
  const otra = ramaSensible();
  const audOtra = proximoAuditor();
  await barrer(otra.r);
  auditoria(audOtra, otra.r.rama!, otra.sha, null);
  const nueva = actualizada(r);
  await barrer(r, nueva);
  await esperarHasta(async () => !(await auto.estadoAuto()).enCurso.some((e) => e.rama === r.rama));
  auditoria(audOtra, otra.r.rama!, otra.sha, "VEREDICTO: sin problemas");
  const aud = proximoAuditor();
  await barrer(r, nueva);
  auditoria(aud, r.rama!, sha, "VEREDICTO: sin problemas");
  rmSync(LLAMADAS, { force: true });
  writeFileSync(path.join(RCS, nueva.id), "80\n");
  await barrer(r, nueva);
  await esperarHasta(async () => (await fallaDe(r.rama!))?.rc === 80 || llamadas().some((l) => l.includes("--actualizar")));
  assert.equal(llamadas().some((l) => l.includes("--actualizar")), false);
  assert.equal((await fallaDe(r.rama!))?.rc, 80);
});

test("una auditoría que sólo espera cupo no frena las de otras ramas", async () => {
  for (const como of ["espera", "cola"] as const) {
    rmSync(LLAMADAS, { force: true });
    const a = ramaSensible();
    const b = ramaSensible();
    const aud = proximoAuditor();
    await barrer(a.r);
    auditoria(aud, a.r.rama!, a.sha, null);
    const dir = path.join(paDir, "demo");
    if (como === "cola") writeFileSync(path.join(dir, `${aud}.cola`), "sin cupo: claude-sonnet-5-5 vuelve mañana; sigue sola\n");
    else {
      rmSync(path.join(dir, `${aud}.pid`));
      ponerEspera(dir, aud, { esperando: true, vuelve: S + 3 * 86400, retomas: 1, modelo: "claude-sonnet-5-5", effort: "high" });
    }
    proximoAuditor();
    await barrer(a.r, b.r);
    assert.equal(auditadas().length, 2, como);
    for (const x of readdirSync(dir)) if (x.startsWith("20261222-030000-")) rmSync(path.join(dir, x));
  }
});

test("si `pa --archivar` falla siempre, se intenta unas veces y queda anotada la falla", async () => {
  const { r, sha } = ramaSensible();
  const aud = proximoAuditor();
  await barrer(r);
  auditoria(aud, r.rama!, sha, "");
  writeFileSync(path.join(RCS, "archivar-falla"), "");
  try {
    for (let i = 0; i < 5; i++) await barrer(r);
  } finally {
    rmSync(path.join(RCS, "archivar-falla"));
  }
  assert.equal(archivadas().length, 3);
  assert.match((await fallaDe(r.rama!))?.error ?? "", /no salió/);
});

/** Las veces que se le preguntó a git qué le falta a main de ese commit. */
const cherries = (sha: string) => readFileSync(TRAZA, "utf8").split("\n").filter((l) => l.includes("git cherry -v") && l.includes(sha)).length;

test("sin turno no le pregunta a git qué falta, y ya preguntado no repite hasta que cambie main o la rama", async () => {
  const a = ramaSensible();
  const b = ramaSensible();
  const aud = proximoAuditor();
  await barrer(a.r);
  auditoria(aud, a.r.rama!, a.sha, null);
  await barrer(a.r, b.r);
  await barrer(a.r, b.r);
  assert.equal(cherries(b.sha), 0, "esperando turno");
  auditoria(aud, a.r.rama!, a.sha, "VEREDICTO: sin problemas");
  writeFileSync(path.join(RCS, "reparto"), '{"modelo":"claude-sonnet-5-5","todo_lleno":true}\n');
  await barrer(b.r);
  await barrer(b.r);
  assert.equal(cherries(b.sha), 1);
  git("commit", "-q", "--allow-empty", "-m", "main avanza");
  await barrer(b.r);
  assert.equal(cherries(b.sha), 2);
});

/** Cuántas veces se lee cada archivo de la carpeta de `pa` del proyecto mientras corre `fn`. */
async function lecturas(fn: () => Promise<unknown>) {
  const leer = mock.method(fs, "readFileSync");
  syncBuiltinESMExports();
  try {
    await fn();
    const leidos = leer.mock.calls.map((c) => String(c.arguments[0]));
    return (archivo: string) => leidos.filter((f) => f === path.join(paDir, "demo", archivo)).length;
  } finally {
    mock.restoreAll();
    syncBuiltinESMExports();
  }
}

test("una barrida lee la carpeta de pa una sola vez, con las ramas que sean", async () => {
  const a = ramaSensible();
  const esperan = [ramaSensible(), ramaSensible(), ramaSensible()];
  const aud = proximoAuditor();
  await barrer(a.r);
  auditoria(aud, a.r.rama!, a.sha, null);
  const rs = [a.r, ...esperan.map((x) => x.r)];
  const l = await lecturas(() => auto.barrer(rs));
  assert.match(auto.integracionDe(esperan[2]!.r.id), /espera turno/);
  // una mirada: la tarea y el `origen=`
  assert.equal(l(`${aud}.hilo`), 2);
});

test("una auditoría de Trama con veredicto queda cerrada y no se vuelve a leer", async () => {
  const { r, sha } = ramaSensible();
  const aud = proximoAuditor();
  await barrer(r);
  auditoria(aud, r.rama!, sha, "VEREDICTO: sin problemas");
  await barrer(r);
  const l = await lecturas(async () => {
    await auto.barrer([]);
    await auto.barrer([]);
  });
  // el veredicto está en el `.json`
  assert.equal(l(`${aud}.json`), 0);
});

test("el veredicto de una lanzada a mano no cierra la de Trama: si la suya no sale, se archiva igual", async () => {
  const { r, sha } = ramaSensible();
  const aud = proximoAuditor();
  await barrer(r);
  auditoria(aud, r.rama!, sha, null);
  auditoria("20261222-030000-99", r.rama!, sha, "VEREDICTO: sin problemas");
  await barrer(r);
  for (const e of ["leer", "hilo", "json"]) rmSync(path.join(paDir, "demo", `20261222-030000-99.${e}`));
  auditoria(aud, r.rama!, sha, "");
  rmSync(LLAMADAS, { force: true });
  await barrer(r);
  assert.deepEqual(archivadas(), [`--archivar ${aud}`]);
});

test("la falla de una auditoría mala, dudosa o cortada se borra si los cambios entran a main por otro camino", async () => {
  for (const dijo of ["VEREDICTO: no integrar", "Se puede integrar, creo.", ""]) {
    const { r, sha } = ramaSensible();
    const aud = proximoAuditor();
    await barrer(r);
    auditoria(aud, r.rama!, sha, dijo);
    await barrer(r);
    assert.ok(await fallaDe(r.rama!), dijo);
    git("cherry-pick", sha);
    await barrer(r);
    assert.equal(await fallaDe(r.rama!), undefined, dijo);
  }
});
