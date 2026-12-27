// Corte por cupo a mitad de la tarea (cli/pa/cupo.ts, 2026-12-17): lo hecho queda en la rama y el motor siguiente sigue en ESA rama sabiendo
// qué hay; sin candidato, --async espera el reinicio y en primer plano dice la hora y cómo seguir. Caso real del 12/12: Codex se cortó a
// los 535 s con media tarea hecha y dejó servicios arrancados. Reparto es un script de mentira, el reloj también: no se lanza ningún motor.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { relanzarPorCupo, type Puerta } from "../electron/cli/pa/cupo.ts";
import { leerEspera } from "../electron/cli/pa/espera-cupo.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { armarLanzamiento, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { llamadaDe, type Llamada } from "../electron/cli/pa/politica.ts";
import { avisoServicios, serviciosDeCorrida } from "../electron/cli/pa/procesos-corrida.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

process.env.TZ = "UTC"; // las horas de los avisos son locales
const raiz = carpetaTemporal("cupo-corte-");
after(() => rmSync(raiz, { recursive: true, force: true }));
let n = 0;
const RAMA = "pa/demo/1";
const AHORA = Date.parse("2026-12-12T12:00:00Z");
const VUELVE = "2026-12-12T15:00:00Z";
const LLENO = { modelo: "codex:gpt-6.2-sol-high", todo_lleno: true, vuelve_antes: VUELVE };

/** Reparto de mentira: anota cada llamada y a cada `--tipo` contesta la siguiente oferta (la última se repite). */
function armar(o: { motor: string; modelo: string; corte: string; ofertas?: object[]; async?: boolean; tipo?: string; sinCupo?: string; wt?: boolean; agotarMudo?: boolean; puerta?: Puerta }) {
  const dir = path.join(raiz, `c${n++}`);
  const proy = path.join(dir, "proy");
  mkdirSync(proy, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", proy, "-c", "user.name=t", "-c", "user.email=t@t", ...a], { encoding: "utf8" }).stdout.trim();
  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  git("commit", "-q", "--allow-empty", "-m", "base");
  const base = git("rev-parse", "HEAD");
  git("checkout", "-q", "-b", RAMA);
  writeFileSync(path.join(proy, "uno.txt"), "1");
  git("add", "uno.txt");
  git("commit", "-qm", "Primera mitad hecha");
  writeFileSync(path.join(proy, "dos.txt"), "2");
  const ofertas = path.join(dir, "ofertas");
  mkdirSync(ofertas);
  (o.ofertas ?? []).forEach((x, i) => writeFileSync(path.join(ofertas, String(i + 1)), JSON.stringify(x)));
  const rep = path.join(dir, "reparto");
  writeFileSync(rep, `#!/bin/sh
echo "$*" >> '${dir}/llamadas'
[ "$1" = --tipo ] && echo "$REPARTO_NO_DISPONIBLE" >> '${dir}/no-disponible'
case "$1" in
--agotar) ${(o.agotarMudo ?? o.motor === "claude") ? ":" : `echo "grupo agotado hasta ${VUELVE}"`};;
--enfriado) echo "${VUELVE}";;
--tipo) k=$(grep -c '^--tipo' '${dir}/llamadas'); while [ "$k" -gt 1 ] && [ ! -f '${ofertas}/'"$k" ]; do k=$((k-1)); done; cat '${ofertas}/'"$k";;
esac
`);
  chmodSync(rep, 0o755);
  let avisos = "";
  const pa = {
    env: { PATH: process.env.PATH, HOME: dir, TZ: "UTC", PA_REPARTO: rep, TRAMA_MODELOS: path.join(dir, "no"), ...(o.async ? { PA_ASYNC: "1" } : {}) },
    io: { out: () => {}, err: (t: string) => void (avisos += t) }, plat: "linux", home: dir, state: path.join(dir, "estado"), lockdir: path.join(dir, "lock"), bin: dir,
    plan: "pro", autocompact: null, puestos: 3, tope: 10, ramWorkerMb: 1, ramReservaMb: 1, ramRecienMin: 3,
  } as unknown as Pa;
  mkdirSync(path.join(pa.state, "demo"), { recursive: true });
  const c = {
    proyecto: "demo", slug: "demo", ts: "20261212-1", ruta: proy, rutaTrabajo: proy, rama: RAMA, base, origen: "", puesto: "1", leer: false, usaWorktree: o.wt ?? true,
    tengoLock: true, modelo: o.modelo, esfuerzo: "", cuenta: "", tarea: "HACER A Y B", tareaJefe: "HACER A Y B", lanzo: "jefe", sid: "00000000-0000-4000-8000-000000000001",
    resume: false, conMcp: false, maxTurns: "100", maxBudget: "", autocompact: "", baseDelta: [], jefe: "", jefeId: "", async: !!o.async, motor: o.motor,
  } as unknown as Corrida;
  const lz = armarLanzamiento(pa, c);
  writeFileSync(lz.out, JSON.stringify({ type: "result", is_error: true, result: o.corte }));
  writeFileSync(lz.err, o.corte);
  const l = { ...llamadaDe({} as never), repartoTipoRelanzable: o.tipo ?? "codigo-multi", modelo: o.modelo } as Llamada;
  if (o.sinCupo) l.politica = { ...l.politica, sinCupo: o.sinCupo } as Llamada["politica"];
  let t = AHORA;
  const colas: string[] = [];
  const reloj = { ahora: () => t, dormir: async (ms: number) => {
    const f = path.join(lz.dir, `${c.ts}.cola`);
    if (existsSync(f)) colas.push(readFileSync(f, "utf8"));
    t += ms;
  } };
  const ok = async () => "";
  const hook = () => relanzarPorCupo(pa, l, { chequearCodex: ok, chequearDsh: ok, chequearGemini: ok }, reloj, o.puerta)(lz, 1);
  return { estado: pa.state, reloj, modelos: path.join(dir, "no"), c, lz, git, hook, avisos: () => avisos, colas, ahora: () => t, llamadas: () => readFileSync(path.join(dir, "llamadas"), "utf8"), noDisponible: () => readFileSync(path.join(dir, "no-disponible"), "utf8") };
}

const CODEX = { motor: "codex", modelo: "codex:gpt-6.2-sol-high", corte: "You've hit your usage limit. Try again later." };
const NEON = { modelo: "gemini-4-neon-high", effort: "", motivo: "con cupo" };

for (const [nombre, x] of Object.entries({
  codex: CODEX,
  opencode: { motor: "dsh", modelo: "opencode:opencode/glm-5.3-flash-free", corte: "pa: OpenCode cortó por límite de uso. Free usage limit reached" },
  agy: { motor: "agy", modelo: "gemini-4-argon-high", corte: "RESOURCE_EXHAUSTED: Individual quota reached. Resets in 3h" },
})) {
  test(`corte a mitad con ${nombre}: otro motor sigue en la misma rama, con lo hecho commiteado y contado`, async () => {
    const t = armar({ ...x, ofertas: [NEON] });
    assert.equal(await t.hook(), true);
    assert.equal(t.c.motor, "agy");
    assert.equal(t.c.modelo, "gemini-4-neon-high");
    assert.equal(t.git("branch", "--show-current"), RAMA);
    assert.equal(t.git("status", "--porcelain"), "", "lo que estaba sin commitear quedó en la rama");
    assert.match(t.c.tarea, /^HACER A Y B\n/);
    assert.match(t.c.tarea, /se cortó por cupo/);
    assert.match(t.c.tarea, /Primera mitad hecha/);
    assert.match(t.c.tarea, /dos\.txt/);
    assert.equal(t.lz.cupoCorte, false, "la corrida sigue: el corte no es su final");
  });
}

test("un segundo corte no apila notas", async () => {
  const t = armar({ ...CODEX, ofertas: [NEON, { modelo: "claude-sonnet-5-5", effort: "high", motivo: "m" }] });
  await t.hook();
  writeFileSync(t.lz.err, "RESOURCE_EXHAUSTED");
  assert.equal(await t.hook(), true);
  assert.equal(t.c.motor, "claude");
  assert.equal(t.c.tarea.split("se cortó por cupo").length, 2);
});

test("sin candidato y con --async: queda en cola hasta el reinicio y sigue en la misma rama", async () => {
  const t = armar({ ...CODEX, async: true, ofertas: [LLENO, { modelo: CODEX.modelo, effort: "", motivo: "volvió" }] });
  assert.equal(await t.hook(), true);
  assert.equal(t.c.modelo, CODEX.modelo);
  assert.ok(t.ahora() >= Date.parse(VUELVE), "esperó al reinicio");
  assert.match(t.colas[0] ?? "", /sin cupo: .*vuelve 15:01/);
  assert.equal(existsSync(path.join(t.lz.dir, `${t.c.ts}.cola`)), false);
  assert.match(t.c.tarea, /se cortó por cupo/);
});

test("sin candidato en primer plano: termina y dice la hora, la rama y cómo seguir", async () => {
  const t = armar({ ...CODEX, ofertas: [LLENO] });
  assert.equal(await t.hook(), false);
  assert.equal(t.ahora(), AHORA);
  assert.equal(t.lz.cupoCorte, true);
  assert.match(t.avisos(), /vuelve 15:00/);
  assert.match(t.avisos(), new RegExp(`rama ${RAMA}`));
  assert.match(t.avisos(), /pa 'demo' --seguir-con codex:gpt-6\.2-sol-high --id 20261212-1/);
  assert.equal(t.git("status", "--porcelain"), "", "lo hecho quedó commiteado");
});

test("-m explícito: no cambia de modelo; con --async espera y sigue con el mismo", async () => {
  const t = armar({ ...CODEX, tipo: "", async: true });
  t.lz.c.tipo = "codigo-multi";
  assert.equal(await t.hook(), true);
  assert.equal(t.c.modelo, CODEX.modelo);
  assert.doesNotMatch(t.llamadas(), /^--tipo/m);
  assert.ok(t.ahora() >= Date.parse(VUELVE));
});

test("en el tree principal con cambios sueltos no se sigue solo: pueden ser de otro", async () => {
  const t = armar({ ...CODEX, wt: false, ofertas: [NEON] });
  assert.equal(await t.hook(), false);
  assert.match(t.git("status", "--porcelain"), /dos\.txt/);
});

test("los servicios de systemd que arrancó el worker se avisan por nombre", () => {
  const proc = path.join(raiz, "proc");
  const wt = path.join(raiz, "wt");
  mkdirSync(wt, { recursive: true });
  const p = (pid: string, cgroup: string, cmd: string, cwd: string) => {
    mkdirSync(path.join(proc, pid), { recursive: true });
    writeFileSync(path.join(proc, pid, "cgroup"), cgroup);
    writeFileSync(path.join(proc, pid, "cmdline"), cmd.replace(/ /g, "\0"));
    symlinkSync(cwd, path.join(proc, pid, "cwd"));
  };
  p("10", "0::/user.slice/user@1000.service/app.slice/api-prueba.service\n", "node server.js", wt);
  p("11", "0::/user.slice/user@1000.service/app.slice/run-u7.service\n", `python3 ${wt}/x.py`, "/");
  p("12", "0::/user.slice/user@1000.service/app.slice/ajeno.service\n", "node server.js", "/");
  p("13", "0::/user.slice/user@1000.service/app.slice/foot.scope\n", "bash", wt);
  p("14", "0::/user.slice/user@1000.service/app.slice/trama-motor.service\n", "node pa", wt);
  const s = serviciosDeCorrida(wt, { procDir: proc, plat: "linux", propios: ["trama-motor.service"] });
  assert.deepEqual(s, ["api-prueba.service", "run-u7.service"]);
  assert.match(avisoServicios("X", s), /api-prueba\.service, run-u7\.service.*systemctl --user stop api-prueba\.service run-u7\.service/);
  assert.equal(avisoServicios("X", []), "");
  assert.deepEqual(serviciosDeCorrida(wt, { procDir: proc, plat: "win32" }), []);
});

// --- El límite de la suscripción de Claude (22/12/2026: quince workers cortados con «5-hour limit» salieron como un fallo y nadie los retomó).
const CLAUDE = { motor: "claude", modelo: "claude-opus-5-6", corte: "You've hit your 5-hour limit · resets 3pm (UTC) · out of usage credits" };
const espera = (t: ReturnType<typeof armar>) => leerEspera(t.lz.dir, t.c.ts);

test("límite de 5 h de Claude con --async: espera la hora y sigue la misma corrida, con el mismo modelo y effort", async () => {
  const t = armar({ ...CLAUDE, tipo: "", async: true });
  t.c.esfuerzo = "high";
  let vista: ReturnType<typeof espera> = null;
  const dormir = t.reloj.dormir;
  t.reloj.dormir = async (ms) => ((vista ??= espera(t)), dormir(ms));
  assert.equal(await t.hook(), true);
  assert.deepEqual(vista, { version: 1, esperando: true, vuelve: Date.parse(VUELVE) / 1000, retomas: 1, modelo: CLAUDE.modelo, effort: "high", desde: AHORA / 1000, ventana: { ventana: "5h" } });
  assert.ok(t.ahora() >= Date.parse(VUELVE));
  assert.deepEqual([t.c.modelo, t.c.esfuerzo, t.c.rama], [CLAUDE.modelo, "high", RAMA]);
  assert.equal(espera(t)?.esperando, false, "ya siguió: no se vuelve a relanzar");
});

test("elegida por reparto y sin otro con cupo: a la vuelta sigue con el mismo modelo, no con el que ofrezca reparto", async () => {
  const t = armar({ ...CLAUDE, async: true, ofertas: [{ ...LLENO, modelo: CLAUDE.modelo }, NEON] });
  assert.equal(await t.hook(), true);
  assert.equal(t.c.modelo, CLAUDE.modelo);
});

test("se corta otra vez enseguida: espera la próxima renovación, y a la cuarta no insiste y lo dice", async () => {
  const t = armar({ ...CLAUDE, tipo: "", async: true });
  for (const [i, hora] of ["8pm", "1am", "6am"].entries()) {
    assert.equal(await t.hook(), true);
    assert.equal(espera(t)?.retomas, i + 1);
    writeFileSync(t.lz.out, JSON.stringify({ type: "result", is_error: true, result: `You've hit your 5-hour limit · resets ${hora} (UTC)` }));
  }
  const antes = t.ahora();
  assert.equal(await t.hook(), false);
  assert.equal(t.ahora(), antes, "no espera otra vez");
  assert.equal(espera(t)?.esperando, false);
  assert.match(t.avisos(), /ya siguió sola 3 veces y se volvió a cortar/);
});

test("«Retomar solo» apagado a mano: no espera ni queda anotada", async () => {
  const t = armar({ ...CLAUDE, tipo: "", async: true });
  writeFileSync(t.modelos, JSON.stringify({ version: 1, cierre: { retomar_solo: false } }));
  assert.equal(await t.hook(), false);
  assert.equal(t.ahora(), AHORA);
  assert.equal(espera(t), null);
  assert.match(t.avisos(), /«Retomar solo» está apagado/);
});

test("el semanal que vuelve en días: suelta el puesto y queda anotada para que la relance Trama", async () => {
  const t = armar({ ...CLAUDE, corte: "You've hit your weekly limit · resets Dec 15, 8am (UTC)", tipo: "", async: true });
  t.lz.c.ts = "20261212-1";
  assert.equal(await t.hook(), false);
  assert.equal(t.ahora(), AHORA);
  assert.equal(t.lz.esperaCupo, true);
  assert.equal(espera(t)?.esperando, true);
  assert.equal(espera(t)?.vuelve, Date.parse("2026-12-15T08:00:00Z") / 1000);
});

test("en primer plano, o sin hora en el texto, queda como un fallo", async () => {
  for (const x of [{ async: false }, { async: true, corte: "You've hit your 5-hour limit" }]) {
    const t = armar({ ...CLAUDE, tipo: "", ...x, agotarMudo: true });
    assert.equal(await t.hook(), false);
    assert.equal(espera(t), null);
  }
});

test("mientras espera suelta su lugar del tope, y al volver el cupo entra cuando la dejan: hasta entonces la cola dice por qué", async () => {
  const pasos: string[] = [];
  const noes = ["RAM: poca", "tope global: 10 workers vivos"];
  const t = armar({ ...CLAUDE, tipo: "", async: true, puerta: {
    soltar: async () => void pasos.push(`suelta ${t.ahora() === AHORA}`),
    entrar: async (m) => (pasos.push(`entra ${m} ${t.ahora() >= Date.parse(VUELVE) + 60_000}`), noes.shift() ?? ""),
  } });
  assert.equal(await t.hook(), true);
  assert.deepEqual(pasos, ["suelta true", ...Array(3).fill(`entra ${CLAUDE.modelo} true`)]);
  assert.ok(t.colas.includes("volvió el cupo; espera lugar: RAM: poca"));
  assert.ok(t.colas.includes("volvió el cupo; espera lugar: tope global: 10 workers vivos"));
});

test("las que se cortaron juntas no despiertan en el mismo instante", async () => {
  const horas = new Set<number>();
  for (let i = 0; i < 6; i++) {
    const t = armar({ ...CLAUDE, tipo: "", async: true });
    await t.hook();
    horas.add(t.ahora());
  }
  assert.ok(horas.size > 1);
});

// Que no gaste en bucle: sólo se sigue solo cuando Claude dijo la hora. `agotarMudo: false`: reparto contesta una hora supuesta, como el de verdad.
for (const [nombre, corte] of Object.entries({
  "crédito agotado": "You've hit your usage limit · out of usage credits",
  "un 429 de la cuenta": "API Error: 429 This organization has been disabled",
  "el semanal sin fecha": "You've hit your weekly limit",
})) {
  for (const tipo of ["", "codigo-multi"])
    test(`${nombre}${tipo ? ", elegida por reparto" : ""}: no se reintenta sola a la hora que supone reparto`, async () => {
      const t = armar({ ...CLAUDE, corte, tipo, async: true, agotarMudo: false, ofertas: [{ ...LLENO, modelo: CLAUDE.modelo }] });
      assert.equal(await t.hook(), false);
      assert.equal(t.ahora(), AHORA, "no se queda esperando");
      assert.equal(espera(t), null, "ni queda para que la relance Trama");
      assert.notEqual(t.lz.esperaCupo, true);
      assert.match(t.avisos(), /no se sabe cuándo vuelve\. No sigo solo/);
    });
}

test("un error de la cuenta (sesión vencida, saldo) no es un corte por cupo", async () => {
  for (const corte of ["Invalid API key · Please run /login", "OAuth token has expired", "Credit balance is too low"]) {
    const t = armar({ ...CLAUDE, corte, tipo: "", async: true });
    assert.equal(await t.hook(), false);
    assert.deepEqual([t.ahora(), espera(t), t.lz.cupoCorte ?? false], [AHORA, null, false], corte);
  }
});

test("el semanal no se prueba a las 5 h: la hora anotada es la suya, no la que supone reparto", async () => {
  const t = armar({ ...CLAUDE, corte: "You've hit your weekly limit · resets Dec 15, 8am (UTC)", tipo: "", async: true });
  assert.equal(await t.hook(), false);
  assert.equal(espera(t)?.vuelve, Date.parse("2026-12-15T08:00:00Z") / 1000);
});

test("«Retomar solo» apagado mientras esperaba: al volver el cupo no sigue", async () => {
  const t = armar({ ...CLAUDE, tipo: "", async: true });
  const dormir = t.reloj.dormir;
  t.reloj.dormir = async (ms) => (writeFileSync(t.modelos, JSON.stringify({ version: 1, cierre: { retomar_solo: false } })), dormir(ms));
  assert.equal(await t.hook(), false);
  assert.match(t.avisos(), /«Retomar solo» se apagó en Ajustes/);
});

// --- El reset adelantado: la persona usa un «reset de límite» y el cupo vuelve antes de la hora. Se nota por lo que Trama deja en uso.json.
/** Deja una lectura del uso `min` minutos después del corte. */
const leida = (t: ReturnType<typeof armar>, min: number, h5: number, h7 = 40, donde = "uso.json") => {
  const ts = AHORA / 1000 + min * 60;
  mkdirSync(path.dirname(path.join(t.estado, donde)), { recursive: true });
  writeFileSync(path.join(t.estado, donde), JSON.stringify({ version: 1, five_hour: { pct: h5, resets_at: null, ts, oficial: true }, seven_day: { pct: h7, resets_at: AHORA / 1000 + 3 * 86_400, ts, oficial: true } }));
};
/** Corre el hook y deja la lectura a los 20 minutos de espera. */
const conLectura = async (t: ReturnType<typeof armar>, dejar: () => void) => {
  const dormir = t.reloj.dormir;
  t.reloj.dormir = async (ms) => {
    if (t.ahora() >= AHORA + 20 * 60_000 && !existsSync(path.join(t.estado, "ya"))) (writeFileSync(path.join(t.estado, "ya"), ""), dejar());
    return dormir(ms);
  };
  return t.hook();
};

test("el cupo vuelve antes (un reset): lo nota en la lectura guardada, sigue al minuto y suelta el límite anotado", async () => {
  const t = armar({ ...CLAUDE, tipo: "", async: true });
  assert.equal(await conLectura(t, () => (assert.ok(existsSync(path.join(t.estado, "limite.hasta"))), leida(t, 20, 0))), true);
  assert.ok(t.ahora() > AHORA + 20 * 60_000 && t.ahora() <= AHORA + 23 * 60_000, new Date(t.ahora()).toISOString());
  assert.equal(existsSync(path.join(t.estado, "limite.hasta")), false);
  assert.equal(espera(t)?.esperando, false);
});

test("al volver antes también pide lugar: no arranca por encima del tope", async () => {
  const noes = ["RAM: poca"];
  let entro = 0;
  const t = armar({ ...CLAUDE, tipo: "", async: true, puerta: { soltar: async () => {}, entrar: async () => (entro++, noes.shift() ?? "") } });
  assert.equal(await conLectura(t, () => leida(t, 20, 0)), true);
  assert.equal(entro, 2);
  assert.ok(t.ahora() < Date.parse(VUELVE));
});

for (const [nombre, dejar] of Object.entries({
  "es de antes del corte": (t) => leida(t, -5, 0),
  "muestra menos del 20 % libre": (t) => leida(t, 20, 85),
  "es de otra cuenta": (t) => leida(t, 20, 0, 0, "cuentas/otra/uso.json"),
  "tiene la semana llena": (t) => leida(t, 20, 0, 100),
} satisfies Record<string, (t: ReturnType<typeof armar>) => void>))
  test(`una lectura que ${nombre} no adelanta nada: vale la hora original`, async () => {
    const t = armar({ ...CLAUDE, tipo: "", async: true });
    assert.equal(await conLectura(t, () => dejar(t)), true);
    assert.ok(t.ahora() >= Date.parse(VUELVE));
  });

test("volvió la de 5 h pero la semanal sigue cerrada por cupo bajo: espera a ésa sin dar vueltas en el lugar", async () => {
  const t = armar({ ...CLAUDE, tipo: "", async: true });
  const semana = AHORA / 1000 + 6 * 3600;
  let vueltas = 0;
  const dormir = t.reloj.dormir;
  t.reloj.dormir = async (ms) => (vueltas++, dormir(ms));
  assert.equal(await conLectura(t, () => {
    leida(t, 20, 0, 96);
    writeFileSync(path.join(t.estado, "cierre-cupo.json"), JSON.stringify({ version: 1, ts: 1, retomar_solo: true, entradas: [{ proveedor: "claude", cuenta: "claude", ventana: "7d", restante: 4, umbral: 5, vuelve: semana, desde: AHORA / 1000 }] }));
  }), true);
  assert.ok(t.ahora() >= semana * 1000);
  assert.ok(vueltas < 10_000);
});

// --- Un límite ajeno no para a todos (2026-12-25).
test("un 429 sin hora se marca 10 minutos, no la ventana de 5 h entera", async () => {
  const t = armar({ ...CLAUDE, corte: "API Error: 429 rate limit", tipo: "codigo-multi", ofertas: [NEON] });
  await t.hook();
  assert.match(t.llamadas(), /^--agotar claude-opus-5-6 --hasta 2026-12-12T12:10:00(\.000)?Z$/m);
});

const FABLE = { motor: "claude", modelo: "claude-fable-5-2", corte: "You've hit your Fable limit · resets Dec 15, 8am (UTC)" };

test("el límite propio de Fable no anota el de la cuenta ni marca todo Claude: sólo esa familia", async () => {
  const t = armar({ ...FABLE, tipo: "codigo-multi", ofertas: [{ modelo: "claude-opus-5-6", effort: "high", motivo: "con cupo" }] });
  assert.equal(await t.hook(), true);
  assert.equal(t.c.modelo, "claude-opus-5-6", "sigue con otro Claude");
  assert.doesNotMatch(t.llamadas(), /^--agotar/m, "--agotar marcaría todo Claude");
  assert.equal(existsSync(path.join(t.estado, "limite.hasta")), false);
  assert.match(t.noDisponible(), /claude-fable/, "y a reparto no le vale Fable en este relanzamiento");
});

const SIN_GEMINI = { modelo: "gemini-4-neon-high", todo_lleno: true };
const CORTE_SEMANAL = { motor: "agy", modelo: "agy:claude-opus-5-5-high", corte: "RESOURCE_EXHAUSTED (code 429): Third-party quota reached. Resets in 151h18m30s.", async: true, agotarMudo: true };

test("si al volver otro proveedor reparto falla una vez, se reintenta enseguida y la corrida sigue", async () => {
  const t = armar({ ...CORTE_SEMANAL, ofertas: [{ ...SIN_GEMINI, vuelve_antes: VUELVE }, SIN_GEMINI, NEON] });
  assert.equal(await t.hook(), true);
  assert.equal(t.c.modelo, NEON.modelo);
  assert.ok(t.ahora() < Date.parse(VUELVE) + 10 * 60_000);
});

test("después de unos reintentos cortos se usa la hora que dijo el proveedor: no se pregunta cada 6 minutos", async () => {
  const t = armar({ ...CORTE_SEMANAL, ofertas: [{ ...SIN_GEMINI, vuelve_antes: VUELVE }, SIN_GEMINI] });
  assert.equal(await t.hook(), false);
  assert.equal(t.llamadas().split("\n").filter((l) => l.startsWith("--tipo")).length, 5, "al cortarse, al volver y tres reintentos");
  assert.ok(t.ahora() < Date.parse(VUELVE) + 25 * 60_000, "después de eso no queda dando vueltas");
});

test("una hora nueva de reparto reinicia los reintentos cortos: tras varias esperas no abandona", async () => {
  const con = (hora: string) => ({ ...SIN_GEMINI, vuelve_antes: hora });
  const t = armar({ ...CORTE_SEMANAL, ofertas: [con(VUELVE), SIN_GEMINI, SIN_GEMINI, con("2026-12-12T18:00:00Z"), SIN_GEMINI, NEON] });
  assert.equal(await t.hook(), true);
  assert.equal(t.c.modelo, NEON.modelo);
});
