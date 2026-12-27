// Lo que una corrida deja vivo en su scope de systemd se baja al terminar (electron/cli/pa/limpiar-scope.ts). Todo va con
// dependencias inyectadas: un /proc de mentira y un `systemctl` falso. No se lanza ningún worker ni se toca systemd real.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { avisoLimpiados, dejarVivos, limpiarScope, unidadDeCorrida, type ResultadoSistema } from "../electron/cli/pa/limpiar-scope.ts";
import { conBajaPrioridad, prefijoBajaPrioridad } from "../electron/cli/pa/prioridad.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-limpiar-scope-"));
after(() => rmSync(raiz, { recursive: true, force: true }));

const ID = "20261211-101010-4242";
const UNIDAD = `pa-corrida-${ID}.scope`;
const CG = `/user.slice/user-1000.slice/trama-workers.slice/${UNIDAD}`;
const OTRO_CG = "/user.slice/user-1000.slice/trama-workers.slice/run-otro.scope";

type Proc = { pid: number; cg: string; cmd: string };

/** Un /proc de mentira con esos procesos. Devuelve la raíz. */
function proc(nombre: string, procs: Proc[]): string {
  const dir = path.join(raiz, nombre);
  for (const p of procs) {
    mkdirSync(path.join(dir, String(p.pid)), { recursive: true });
    writeFileSync(path.join(dir, String(p.pid), "cgroup"), `0::${p.cg}\n`);
    writeFileSync(path.join(dir, String(p.pid), "cmdline"), p.cmd.split(" ").join("\0") + "\0");
  }
  mkdirSync(path.join(dir, "self"), { recursive: true }); // lo que no es pid se saltea
  return dir;
}

/** Un systemctl falso: `show` devuelve el cgroup de la unidad; `kill` con TERM mata lo que `morir(sig)` diga. */
function systemctlFalso(procDir: string, opciones: { cg?: string; morirCon?: (sig: string) => boolean } = {}) {
  const llamadas: string[][] = [];
  const sys = (args: string[]): ResultadoSistema => {
    llamadas.push(args);
    if (args[0] === "show") return { status: 0, stdout: `${opciones.cg ?? CG}\n` };
    if (args[0] === "kill") {
      const sig = args.find((a) => a.startsWith("--signal="))!.slice("--signal=".length);
      const morir = opciones.morirCon ? opciones.morirCon(sig) : true;
      if (morir) {
        // el fake: lo que está en el cgroup de la unidad desaparece de /proc
        for (const pid of readdirSync(procDir)) {
          const f = path.join(procDir, pid, "cgroup");
          if (existsSync(f) && readFileSync(f, "latin1").includes(`0::${CG}`)) rmSync(path.join(procDir, pid), { recursive: true, force: true });
        }
      }
    }
    return { status: 0, stdout: "" };
  };
  return { sys, llamadas };
}

const sinEspera = { dormir: async () => {}, pasoMs: 100, esperaMs: 500 };

test("unidadDeCorrida: nombre de scope por id; un id raro no da nombre", () => {
  assert.equal(unidadDeCorrida(ID), UNIDAD);
  assert.equal(unidadDeCorrida("con espacio"), "");
  assert.equal(unidadDeCorrida(""), "");
});

test("prioridad: el scope del worker lleva --unit con el nombre de la corrida; sin nombre, igual que antes", () => {
  const con = prefijoBajaPrioridad({}, "linux", () => true, { unidad: UNIDAD });
  assert.ok(con.includes(`--unit=${UNIDAD}`));
  const sin = prefijoBajaPrioridad({}, "linux", () => true);
  assert.ok(!sin.some((a) => a.startsWith("--unit=")));
  const envuelto = conBajaPrioridad("claude", ["-p"], {}, "linux", () => true, { unidad: UNIDAD });
  assert.equal(envuelto.cmd, "systemd-run");
  assert.ok(envuelto.args.includes(`--unit=${UNIDAD}`) && envuelto.args.slice(-2).join(" ") === "claude -p");
});

test("baja lo del scope de la corrida con TERM y no hace falta KILL si salió", async () => {
  const procDir = proc("salio", [
    { pid: 101, cg: CG, cmd: "mpv --no-video voz.ogg" },
    { pid: 102, cg: CG, cmd: "python3 overlay.py" },
    { pid: 103, cg: OTRO_CG, cmd: "systemctl restart algo" },
  ]);
  const s = systemctlFalso(procDir);
  const q = await limpiarScope({ plat: "linux", unidad: UNIDAD, procDir, systemctl: s.sys, ...sinEspera });
  assert.deepEqual(q.map((x) => x.pid).sort(), [101, 102]);
  assert.ok(s.llamadas.some((a) => a.includes("--signal=SIGTERM") && a.includes(UNIDAD)));
  assert.ok(!s.llamadas.some((a) => a.includes("--signal=SIGKILL")));
  // lo de otro cgroup no se toca: sigue en el fake
  assert.ok(existsSync(path.join(procDir, "103")));
});

test("lo que ignora el TERM recibe KILL a los 5 s", async () => {
  const procDir = proc("terco", [{ pid: 201, cg: CG, cmd: "sleep 600" }]);
  const s = systemctlFalso(procDir, { morirCon: (sig) => sig === "SIGKILL" });
  const q = await limpiarScope({ plat: "linux", unidad: UNIDAD, procDir, systemctl: s.sys, ...sinEspera });
  assert.deepEqual(q.map((x) => x.pid), [201]);
  assert.ok(s.llamadas.some((a) => a.includes("--signal=SIGKILL")));
});

test("PA_DEJAR_VIVOS=1 (o PA_DEJAR_PROCESOS=1) en el entorno: no toca nada", async () => {
  for (const env of [{ PA_DEJAR_VIVOS: "1" }, { PA_DEJAR_PROCESOS: "1" }]) {
    const procDir = proc(`dejar-${Object.keys(env)[0]}`, [{ pid: 301, cg: CG, cmd: "mpv" }]);
    const s = systemctlFalso(procDir);
    const q = await limpiarScope({ plat: "linux", unidad: UNIDAD, procDir, env, systemctl: s.sys, ...sinEspera });
    assert.deepEqual(q, []);
    assert.equal(s.llamadas.length, 0);
    assert.ok(dejarVivos(env));
  }
});

test("sin scope (ControlGroup vacío), fuera de Linux o sin id: no hace nada", async () => {
  const procDir = proc("sin-scope", [{ pid: 401, cg: CG, cmd: "mpv" }]);
  const s = systemctlFalso(procDir, { cg: "" });
  assert.deepEqual(await limpiarScope({ plat: "linux", unidad: UNIDAD, procDir, systemctl: s.sys, ...sinEspera }), []);
  assert.ok(!s.llamadas.some((a) => a[0] === "kill"));
  const s2 = systemctlFalso(procDir);
  assert.deepEqual(await limpiarScope({ plat: "win32", unidad: UNIDAD, procDir, systemctl: s2.sys, ...sinEspera }), []);
  assert.equal(s2.llamadas.length, 0);
  assert.deepEqual(await limpiarScope({ plat: "linux", unidad: "", procDir, systemctl: s2.sys, ...sinEspera }), []);
  assert.equal(s2.llamadas.length, 0);
});

test("avisoLimpiados: una línea con el conteo y los comandos; sin procesos, vacío", () => {
  assert.equal(avisoLimpiados([]), "");
  const txt = avisoLimpiados([{ pid: 101, cmd: "mpv --no-video voz.ogg" }, { pid: 102, cmd: "python3 overlay.py" }]);
  assert.equal(txt, "pa: limpié 2 proceso(s) que quedaron vivos: 101 mpv --no-video voz.ogg; 102 python3 overlay.py\n");
});
