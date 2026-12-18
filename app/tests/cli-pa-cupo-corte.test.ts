// Corte por cupo a mitad de la tarea (cli/pa/cupo.ts, 2026-12-17): lo hecho queda en la rama y el motor siguiente sigue en ESA rama sabiendo
// qué hay; sin candidato, --async espera el reinicio y en primer plano dice la hora y cómo seguir. Caso real del 12/12: Codex se cortó a
// los 535 s con media tarea hecha y dejó servicios arrancados. Reparto es un script de mentira, el reloj también: no se lanza ningún motor.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { relanzarPorCupo } from "../electron/cli/pa/cupo.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { armarLanzamiento, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { llamadaDe, type Llamada } from "../electron/cli/pa/politica.ts";
import { avisoServicios, serviciosDeCorrida } from "../electron/cli/pa/procesos-corrida.ts";

process.env.TZ = "UTC"; // las horas de los avisos son locales
const raiz = mkdtempSync(path.join(os.tmpdir(), "cupo-corte-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
let n = 0;
const RAMA = "pa/demo/1";
const AHORA = Date.parse("2026-12-12T12:00:00Z");
const VUELVE = "2026-12-12T15:00:00Z";
const LLENO = { modelo: "codex:gpt-6.2-sol-high", todo_lleno: true, vuelve_antes: VUELVE };

/** Reparto de mentira: anota cada llamada y a cada `--tipo` contesta la siguiente oferta (la última se repite). */
function armar(o: { motor: string; modelo: string; corte: string; ofertas?: object[]; async?: boolean; tipo?: string; sinCupo?: string; wt?: boolean }) {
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
case "$1" in
--agotar) echo "grupo agotado hasta ${VUELVE}";;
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
  const hook = () => relanzarPorCupo(pa, l, { chequearCodex: ok, chequearDsh: ok, chequearGemini: ok }, reloj)(lz, 1);
  return { c, lz, git, hook, avisos: () => avisos, colas, ahora: () => t, llamadas: () => readFileSync(path.join(dir, "llamadas"), "utf8") };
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
