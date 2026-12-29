// Los hooks de motor/hooks en Node (.mjs): corren con node sin jq ni bash, así que estas pruebas corren también en Windows. La
// paridad contra los .sh (mismas entradas, mismas salidas) está en tests/paridad/casos-hooks.ts.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { soloPosix } from "./plataforma.ts";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { guardiasWorker } from "../../motor/hooks/guardias-worker.mjs";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
const hook = (nombre: string) => path.join(HOOKS, `${nombre}.mjs`);

type Salida = { rc: number | null; stdout: string; stderr: string };
const temporal = () => carpetaTemporal("trama-hooks-");
/** Entorno limpio de lo de Trama, con la casa y el estado en `dir`. */
function entorno(dir: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const base: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|CLAUDE)/.test(k)) base[k] = v;
  return { ...base, HOME: dir, USERPROFILE: dir, PA_STATE: path.join(dir, "estado"), XDG_CONFIG_HOME: path.join(dir, "config"), ...extra };
}
function correr(nombre: string, args: string[], stdin: unknown, env: NodeJS.ProcessEnv): Salida {
  const input = typeof stdin === "string" ? stdin : JSON.stringify(stdin);
  const r = spawnSync(process.execPath, [hook(nombre), ...args], { input, encoding: "utf8", env });
  return { rc: r.status, stdout: r.stdout, stderr: r.stderr };
}
const bash = (command: string, extra: Record<string, unknown> = {}) => ({ tool_name: "Bash", tool_input: { command, ...extra } });
const conTemporal = (f: (dir: string) => void) => {
  const dir = temporal();
  try {
    f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("hooks .mjs: todos pasan node --check", () => {
  for (const n of ["latido", "destructive-guard", "statusline-espejo", "agy-pa", "docker-guard", "cierre-cupo", "cierre-cupo-textos", "nota-compactar", "nota-compactar-textos", "recortar-salida"]) {
    const r = spawnSync(process.execPath, ["--check", hook(n)], { encoding: "utf8" });
    assert.equal(r.status, 0, `${n}.mjs: ${r.stderr}`);
  }
});

// ============================================================================ statusline-espejo

const ESTADO_LINEA = {
  session_id: "abc-123",
  cwd: "/home/u/p",
  workspace: { current_dir: "/home/u/p/sub" },
  model: { id: "claude-sonnet-5-5" },
  prompt_cache: { ttl: 300 },
  rate_limits: { five_hour: { used_percentage: 12.5, resets_at: 1790000000 }, seven_day: { used_percentage: 40, resets_at: 1790500000 } },
};

test("statusline-espejo: escribe la sesión y suma al historial sólo cuando cambia", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const sl = path.join(dir, "estado", "statusline");
    const r = correr("statusline-espejo", [], ESTADO_LINEA, env);
    assert.deepEqual([r.rc, r.stdout, r.stderr], [0, "", ""]);
    const ses = JSON.parse(readFileSync(path.join(sl, "abc-123.json"), "utf8"));
    assert.equal(ses.version, 1);
    assert.equal(ses.cwd, "/home/u/p/sub", "workspace.current_dir gana a cwd");
    assert.equal(ses.modelo, "claude-sonnet-5-5");
    assert.deepEqual(ses.prompt_cache, { ttl: 300 });
    assert.equal(ses.config_dir, null);
    assert.deepEqual(Object.keys(ses), ["version", "ts", "session_id", "cwd", "modelo", "prompt_cache", "config_dir", "rate_limits"]);
    const historial = () => readFileSync(path.join(sl, "historial.jsonl"), "utf8").trim().split("\n");
    assert.equal(historial().length, 1);
    const fila = JSON.parse(historial()[0]!);
    assert.deepEqual(Object.keys(fila), ["ts", "h5", "h5_reset", "sem", "sem_reset"]);
    assert.deepEqual([fila.h5, fila.h5_reset, fila.sem, fila.sem_reset], [12.5, 1790000000, 40, 1790500000]);
    correr("statusline-espejo", [], ESTADO_LINEA, env);
    assert.equal(historial().length, 1, "lo mismo no suma otra línea");
    correr("statusline-espejo", [], { ...ESTADO_LINEA, rate_limits: { ...ESTADO_LINEA.rate_limits, five_hour: { used_percentage: 13, resets_at: 1790000000 } } }, env);
    assert.equal(historial().length, 2);
  });
});

test("statusline-espejo: config_dir sale de CLAUDE_CONFIG_DIR y va también al historial", () => {
  conTemporal((dir) => {
    correr("statusline-espejo", [], ESTADO_LINEA, entorno(dir, { CLAUDE_CONFIG_DIR: "/cuenta/2" }));
    const sl = path.join(dir, "estado", "statusline");
    assert.equal(JSON.parse(readFileSync(path.join(sl, "abc-123.json"), "utf8")).config_dir, "/cuenta/2");
    assert.equal(JSON.parse(readFileSync(path.join(sl, "historial.jsonl"), "utf8")).config_dir, "/cuenta/2");
  });
});

test("statusline-espejo: un session_id raro, sin rate_limits o un JSON roto no rompen nada", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const sl = path.join(dir, "estado", "statusline");
    for (const raro of [{ ...ESTADO_LINEA, session_id: "../x" }, { ...ESTADO_LINEA, session_id: "" }, "{roto", "", "[1]"]) {
      const r = correr("statusline-espejo", [], raro, env);
      assert.equal(r.rc, 0);
    }
    assert.equal(existsSync(sl), false, "no se escribió nada");
    correr("statusline-espejo", [], { ...ESTADO_LINEA, rate_limits: undefined }, env);
    assert.equal(existsSync(path.join(sl, "abc-123.json")), true);
    assert.equal(existsSync(path.join(sl, "historial.jsonl")), false, "sin cuota no hay historial");
  });
});

test("statusline-espejo: le pasa la entrada al statusline original y devuelve su salida y su código", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const eco = "process.stdin.pipe(process.stdout)";
    const r = correr("statusline-espejo", [process.execPath, "-e", eco], ESTADO_LINEA, env);
    assert.equal(r.rc, 0);
    assert.deepEqual(JSON.parse(r.stdout), ESTADO_LINEA);
    const e = correr("statusline-espejo", [process.execPath, "-e", "process.exit(7)"], ESTADO_LINEA, env);
    assert.equal(e.rc, 7);
    const n = correr("statusline-espejo", ["trama-no-existe-xyz"], ESTADO_LINEA, env);
    assert.equal(n.rc, 127);
  });
});

test("CTX-51 statusline-espejo: --comando corre el statusline de antes por el shell de la plataforma (sin bash -c)", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const eco = `"${process.execPath}" -e "process.stdin.pipe(process.stdout)"`;
    const r = correr("statusline-espejo", ["--comando", eco], ESTADO_LINEA, env);
    assert.equal(r.rc, 0);
    assert.deepEqual(JSON.parse(r.stdout), ESTADO_LINEA);
    assert.equal(correr("statusline-espejo", ["--comando", `"${process.execPath}" -e "process.exit(7)"`], ESTADO_LINEA, env).rc, 7);
    // El par: con argv, como siempre.
    assert.deepEqual(JSON.parse(correr("statusline-espejo", [process.execPath, "-e", "process.stdin.pipe(process.stdout)"], ESTADO_LINEA, env).stdout), ESTADO_LINEA);
  });
});

// ============================================================================ latido

const leerHb = (ruta: string) => Object.fromEntries(readFileSync(ruta, "utf8").trimEnd().split("\n").map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));

test("latido: pre y post dejan el heartbeat con una línea por campo", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const env = entorno(dir);
    let r = correr("latido", [hb, "pre"], bash("ls -la", { description: "listar\ttodo\ny más" }), env);
    assert.deepEqual([r.rc, r.stdout, r.stderr], [0, "", ""]);
    let h = leerHb(hb);
    assert.deepEqual([h.tool, h.envuelo, h.desc], ["Bash", "1", "listar todo y más"]);
    assert.match(h.epoch!, /^\d{10}$/);
    r = correr("latido", [hb, "post"], bash("ls -la"), env);
    h = leerHb(hb);
    assert.deepEqual([h.envuelo, h.desc], ["0", "ls -la"]);
    assert.equal(readFileSync(hb, "utf8").includes("\r"), false);
  });
});

test("latido: la descripción se corta a 160 bytes y sin herramienta queda «?»", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    correr("latido", [hb, "pre"], { tool_name: "Task", tool_input: { description: "a".repeat(300) } }, entorno(dir));
    assert.equal(leerHb(hb).desc!.length, 160);
    correr("latido", [hb, "pre"], "esto no es json", entorno(dir));
    assert.equal(leerHb(hb).tool, "?");
  });
});

test("latido: las guardias de git, release, timeout y background bloquean con exit 2 y el motivo por stderr", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const env = entorno(dir, { TRAMA_DUENO: "Ana" });
    const bloquea = (cmd: Record<string, unknown> | string, trozo: RegExp, extra: Record<string, unknown> = {}) => {
      const r = correr("latido", [hb, "pre"], typeof cmd === "string" ? bash(cmd, extra) : cmd, env);
      assert.equal(r.rc, 2, `${JSON.stringify(cmd)} => ${r.rc}`);
      assert.match(r.stderr, trozo);
      assert.equal(r.stdout, "");
    };
    const pasa = (cmd: string, extra: Record<string, unknown> = {}) => {
      const r = correr("latido", [hb, "pre"], bash(cmd, extra), env);
      assert.deepEqual([r.rc, r.stdout, r.stderr], [0, "", ""], cmd);
    };
    bloquea("sleep 1", /run_in_background/, { run_in_background: true });
    bloquea("cargo build --release", /build de release.*binario que usa Ana/, { timeout: 1 });
    bloquea("git stash", /nada de 'git stash'/);
    bloquea("git -C x add -A", /git add -A/);
    bloquea("git commit -am x", /git commit -a/);
    bloquea("cargo clean", /cargo clean/);
    pasa("cargo test", { timeout: 600000 });
    pasa("git stash list");
    pasa("git add src/a.ts");
    pasa("git commit -m x");
    assert.equal(leerHb(hb).tool, "Bash", "el latido se escribe aunque la guardia bloquee");
  });
});

test("latido: a un comando largo sin `timeout` se lo completa; el resto de la llamada y un timeout puesto no cambian", () => {
  conTemporal((dir) => {
    const pre = (doc: unknown, extra: Record<string, string> = {}) => correr("latido", [path.join(dir, "w1.heartbeat"), "pre"], doc, entorno(dir, extra));
    for (const cmd of ["cargo test", "npm run build", "cd x && npx tsc -p ."]) {
      const r = pre(bash(cmd, { description: "d" }));
      assert.equal(r.rc, 0);
      assert.deepEqual(JSON.parse(r.stdout).hookSpecificOutput, { hookEventName: "PreToolUse", updatedInput: { command: cmd, description: "d", timeout: 600000 } });
    }
    assert.equal(pre(bash("cargo test", { timeout: 300000 })).stdout, "");
    assert.equal(pre(bash("ls")).stdout, "");
    // Con el recorte van las dos cosas en una sola respuesta.
    const junto = JSON.parse(pre(bash("npm test"), { PA_RECORTE: "150" }).stdout).hookSpecificOutput.updatedInput;
    assert.equal(junto.timeout, 600000);
    assert.match(junto.command, /^set -o pipefail; \( npm test \)/);
    // Lo que se frena se sigue frenando, aunque le falte el timeout.
    assert.equal(pre(bash("cargo build --release")).rc, 2);
  });
});

test("la firma: el freno dice el comando corregido, y el corregido pasa", () => {
  const da = (motor: string, command: string) => guardiasWorker(motor, { tool_name: "Bash", tool_input: { command }, cwd: tmpdir() }, { HOME: tmpdir() }) as string | null;
  const casos: [string, string][] = [
    ['git commit -m "Cambio\n\nCo-Authored-By: Claude <a@b.c>"', 'git commit -m "Cambio"'],
    ["git add a.ts && git commit -m 'Cambio' -m 'Co-Authored-By: Claude <a@b.c>' && git log -1", "git add a.ts && git commit -m 'Cambio' && git log -1"],
    [
      `git commit -m "$(cat <<'EOF'\nCambio\n\nDetalle\n\n🤖 Generated with [Claude Code](https://x.y)\n\nCo-Authored-By: Claude <a@b.c>\nEOF\n)"`,
      `git commit -m "$(cat <<'EOF'\nCambio\n\nDetalle\nEOF\n)"`,
    ],
  ];
  for (const motor of ["claude", "agy", "codex"]) {
    for (const [mal, bien] of casos) {
      assert.ok(da(motor, mal)?.endsWith(`Comando corregido:\n${bien}`), `${motor}: ${da(motor, mal)}`);
      assert.equal(da(motor, bien), null, bien);
    }
    const largo = da(motor, `git commit -m "${"texto ".repeat(400)}\n\nCo-Authored-By: x"`) ?? "";
    assert.match(largo, /sin esas líneas/);
    assert.ok(largo.length < 400);
    // Con una comilla en el nombre no se propone nada a medio cortar.
    assert.doesNotMatch(da(motor, 'git commit -m "Cambio\n\nCo-Authored-By: O\'Hara <a@b.c>"') ?? "", /Comando corregido/);
  }
  conTemporal((dir) => {
    writeFileSync(path.join(dir, "msg"), "Cambio\n\nCo-Authored-By: x");
    assert.match((guardiasWorker("claude", { tool_name: "Bash", tool_input: { command: "git commit -F msg" }, cwd: dir }, { HOME: dir }) as string) ?? "", /sacalas de ahí/);
  });
});

test("git que se lleva lo ajeno: ni un comando antes ni las opciones de git lo esconden, en bash, PowerShell y agy", () => {
  const frenan: [string, RegExp][] = [
    ["git stash list; git stash", /git stash/],
    ["git stash list && git stash pop", /git stash/],
    ["git -c user.name=x stash", /git stash/],
    ["git --git-dir .git --work-tree . stash", /git stash/],
    ["X=1 git -c a=b stash", /git stash/],
    ["if git -c a=b stash; then ls; fi", /git stash/],
    ["timeout 60 git -c a=b stash", /git stash/],
    ["git stash list # don't\ngit stash", /git stash/],
    ["git -c user.name=x add -A", /git add -A/],
    ["git -c user.name=x add .", /git add -A/],
    ["git add a.ts -A", /git add -A/],
    ["git add -- .", /git add -A/],
    ["git -c user.name=x commit -am x", /git commit -a/],
    ["git commit -m x -a", /git commit -a/],
    ["git commit -mlisto -a", /git commit -a/],
    ["git commit -auall -m x", /git commit -a/],
  ];
  const pasan = [
    "git commit -uall -m x", "git commit -m x -uno", "git commit -qunormal -m a", "git commit -Sabc -m x",
    "git stash list", "git stash list; git stash show -p", "git -c user.name=x stash list", "git -c user.name=x add archivo.ts", "git -c a=b commit -m 'x -a'",
    `git commit -m "$(cat <<'EOF'\nel "grep -a" y -a\nEOF\n)"`, "git log --all -S stash", "git -c a=b log -- stash",
  ];
  for (const motor of ["claude", "agy", "codex"]) {
    for (const tool_name of ["Bash", "PowerShell"]) {
      const da = (command: string) => guardiasWorker(motor, { tool_name, tool_input: { command }, cwd: tmpdir() }, { HOME: tmpdir() }) as string | null;
      for (const [cmd, trozo] of frenan) {
        if (motor === "codex" && cmd.includes("don't")) continue; // ahí lo frena su `git`
        assert.match(da(cmd) ?? "", trozo, `${motor} ${tool_name}: ${cmd}`);
      }
      for (const cmd of pasan) assert.equal(da(cmd), null, `${motor} ${tool_name}: ${cmd}`);
    }
    assert.match(guardiasWorker(motor, { tool_name: "Bash", tool_input: { command: "git -c a=b \\\n  stash" }, cwd: tmpdir() }, {}) ?? "", /git stash/);
    assert.match(guardiasWorker(motor, { tool_name: "PowerShell", tool_input: { command: "git -c a=b `\n  stash" }, cwd: tmpdir() }, {}) ?? "", /git stash/);
  }
  // Un heredoc es texto, salvo que lo lea una terminal o que sin comillas traiga un comando adentro.
  const texto = "# Pasos\ngit add .\ngit stash\ngit commit -am x\nno don't";
  for (const motor of ["claude", "agy", "codex"]) {
    const tool_name = motor === "codex" ? "exec_command" : "Bash";
    const da = (command: string) => guardiasWorker(motor, { tool_name, tool_input: { command }, cwd: tmpdir() }, { HOME: tmpdir() }) as string | null;
    for (const cmd of [
      `cat > guia.md <<'E'\n${texto}\nE`, `cat <<E >> guia.md\n${texto}\nE\ngit add guia.md`, `tee pasos.sh <<-"FIN"\n${texto}\n\tFIN`, `cat > bash <<'E'\n${texto}\nE`,
      "cat > a.sh <<'E'\n$(git stash)\nE", "cat > a.md <<E\n\\$(git stash)\nE", "python3 - <<'E'\nx = '''\ngit add .\n'''\nE",
    ]) assert.equal(da(cmd), null, `${motor}: ${cmd}`);
    for (const cmd of [
      "bash <<E\ngit stash\nE", "bash -s <<'E'\ncd x\ngit add .\nE", "cat <<'E' | bash\ngit stash\nE", "cat <<'E' | sudo -u ana sh -s\ngit add -A\nE",
      "cat > a <<E\n$(git stash)\nE", "cat > a <<E\n`git add .`\nE", "source /dev/stdin <<'E'\ngit stash\nE", "bash <<'E'\nsh <<'F'\ngit stash\nF\nE",
      "bash -c \"$(cat <<'E'\ngit stash\nE\n)\"", "cat > a <<'E'\nx\nE\ngit stash", "echo \"<<E\"\ngit stash\nE", "echo '<<E'\ngit stash\nE", "cat > a <<'E'\nno don't\nE\ngit add .",
    ]) assert.match(da(cmd) ?? "pasó", /git (?:stash|add)/, `${motor}: ${cmd}`);
  }
  // Por el hook entero, que además tiene la regla por texto.
  conTemporal((dir) => {
    const rc = (cmd: string) => correr("latido", [path.join(dir, "w1.heartbeat"), "pre"], bash(cmd), entorno(dir)).rc;
    for (const cmd of ["git stash list; git stash", "git -c user.name=x stash", "git -c user.name=x add -A"]) assert.equal(rc(cmd), 2, cmd);
    for (const cmd of ["git stash list", "git -c user.name=x add archivo.ts", "git commit -uall -m x"]) assert.equal(rc(cmd), 0, cmd);
  });
});

test("latido: instalar dependencias se bloquea sólo si hay otro worker que escribe vivo (el pid se prueba de verdad)", () => {
  conTemporal((dir) => {
    const estado = path.join(dir, "estado");
    mkdirSync(estado, { recursive: true });
    const hb = path.join(estado, "w1.heartbeat");
    const env = entorno(dir);
    writeFileSync(path.join(estado, "w1.running"), "proyecto=demo\n");
    const instalar = () => correr("latido", [hb, "pre"], bash("npm install lodash"), env);
    assert.equal(instalar().rc, 0, "sin otro worker");
    writeFileSync(path.join(estado, "demo@2.running"), "proyecto=demo\npid=2147483000\n");
    assert.equal(instalar().rc, 0, "el otro ya no existe");
    writeFileSync(path.join(estado, "demo@2.running"), `proyecto=demo\npid=${process.pid}\nleer=1\n`);
    assert.equal(instalar().rc, 0, "el otro es --leer");
    writeFileSync(path.join(estado, "demo@2.running"), `proyecto=demo\npid=${process.pid}\n`);
    const r = instalar();
    assert.equal(r.rc, 2);
    assert.match(r.stderr, /otro worker corriendo/);

    // Un .running viejo (mtime anterior al arranque del proceso) tiene un pid reciclado y se descarta
    const otroRunning = path.join(estado, "demo@2.running");
    utimesSync(otroRunning, 0, 0);
    assert.equal(instalar().rc, 0, "pid reciclado en un .running viejo no bloquea");

    // Fallback a pa_pid válido (y pid inexistente adelante)
    const ahoraS = Date.now() / 1000;
    writeFileSync(otroRunning, `proyecto=demo\npid=2147483000\npa_pid=${process.pid}\n`);
    utimesSync(otroRunning, ahoraS, ahoraS);
    assert.equal(instalar().rc, 2, "fallback a pa_pid vivo y reciente bloquea");
  });
});

test("latido: PA_RECORTE reescribe el comando de los tests y respeta el resto de tool_input", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const r = correr("latido", [hb, "pre"], bash("npm test", { timeout: 300000, description: "tests" }), entorno(dir, { PA_RECORTE: "150" }));
    assert.equal(r.rc, 0);
    const o = JSON.parse(r.stdout);
    assert.equal(o.hookSpecificOutput.hookEventName, "PreToolUse");
    assert.deepEqual(Object.keys(o.hookSpecificOutput.updatedInput), ["command", "timeout", "description"]);
    assert.match(o.hookSpecificOutput.updatedInput.command, /^set -o pipefail; \( npm test \) 2>&1 \| awk -v n=150 /);
    for (const sin of ["npm test | tail", "npm test && ls", "ls"]) {
      assert.equal(correr("latido", [hb, "pre"], bash(sin, { timeout: 1 }), entorno(dir, { PA_RECORTE: "150" })).stdout, "", sin);
    }
    assert.equal(correr("latido", [hb, "pre"], bash("npm test", { timeout: 1 }), entorno(dir, { PA_RECORTE: "0" })).stdout, "");
  });
});

const powershell = (command: string, extra: Record<string, unknown> = {}) => ({ tool_name: "PowerShell", tool_input: { command, ...extra } });

test("CTX-48 latido: PowerShell recibe las mismas guardias que Bash (leer, background, git, release, timeout)", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const env = entorno(dir);
    const rc = (modo: string[], doc: unknown) => correr("latido", [hb, "pre", ...modo], doc, env).rc;
    assert.equal(rc(["leer"], powershell("git -C . log --oneline")), 0);
    assert.equal(rc(["leer"], powershell("pa --hilo 20261205-170352-2728055")), 0);
    assert.equal(rc(["leer"], powershell("pa --hilo 20261205-170352-2728055 --json --antes 10 -n 20")), 0);
    assert.equal(rc(["leer"], powershell("pa --hilos --json --todo")), 0);
    assert.equal(rc(["leer"], powershell("pa demo --integrar 20261205-170352-2728055")), 2);
    assert.equal(rc(["leer"], powershell("Remove-Item x")), 2);
    assert.equal(rc(["leer"], powershell("git status; git push")), 2);
    assert.equal(rc([], powershell("git stash")), 2);
    assert.equal(rc([], powershell("git add -A")), 2);
    assert.equal(rc([], powershell("cargo build --release", { timeout: 1 })), 2);
    assert.equal(JSON.parse(correr("latido", [hb, "pre"], powershell("npm test"), env).stdout).hookSpecificOutput.updatedInput.timeout, 600000, "sin timeout del tool");
    assert.equal(rc([], powershell("npm test", { timeout: 300000 })), 0);
    assert.equal(rc([], powershell("Get-ChildItem", { run_in_background: "true" })), 2);
    // El par en Linux: otras herramientas siguen sin guardia, y Bash sigue bloqueando lo mismo.
    assert.equal(rc([], { tool_name: "Read", tool_input: { command: "git stash" } }), 0);
    assert.equal(rc([], bash("git stash")), 2);
    // post: el aviso de background también sale de una respuesta de PowerShell
    const post = correr("latido", [hb, "post"], { ...powershell("x"), tool_response: "did not complete within its 120000ms timeout and was moved to the background" }, env);
    assert.match(post.stdout, /AVISO DEL ORQUESTADOR/);
  });
});

test("CTX-48 latido: PA_RECORTE en PowerShell reescribe a recortar-salida.mjs (sin awk ni pipefail); en Bash sigue el awk", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const env = entorno(dir, { PA_RECORTE: "150" });
    const o = JSON.parse(correr("latido", [hb, "pre"], powershell("npm test", { timeout: 300000, description: "tests" }), env).stdout);
    const cmd = o.hookSpecificOutput.updatedInput.command as string;
    assert.equal(cmd, `& '${process.execPath.replace(/'/g, "''")}' '${hook("recortar-salida").replace(/'/g, "''")}' 150 'npm test'`);
    assert.doesNotMatch(cmd, /awk|pipefail/);
    assert.deepEqual(Object.keys(o.hookSpecificOutput.updatedInput), ["command", "timeout", "description"]);
    // la comilla simple del comando se duplica (PowerShell)
    const q = JSON.parse(correr("latido", [hb, "pre"], powershell("cargo test -- 'a b'", { timeout: 1 }), env).stdout);
    assert.ok(q.hookSpecificOutput.updatedInput.command.endsWith(" 150 'cargo test -- ''a b'''"));
    for (const sin of ["npm test | Select-Object -Last 5", "npm test; ls", "Get-ChildItem"]) {
      assert.equal(correr("latido", [hb, "pre"], powershell(sin, { timeout: 1 }), env).stdout, "", sin);
    }
    const b = JSON.parse(correr("latido", [hb, "pre"], bash("npm test", { timeout: 1 }), env).stdout);
    assert.match(b.hookSpecificOutput.updatedInput.command, /^set -o pipefail; \( npm test \) 2>&1 \| awk -v n=150 /);
  });
});

test("latido: PA_RECORTE con agy en Windows sale para PowerShell (llega como Bash); en lo demás sigue el awk", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const env = entorno(dir, { PA_RECORTE: "150" });
    // Se hace pasar por Windows antes de cargar el hook: es lo único que mira para elegir la shell.
    const comoWindows = 'data:text/javascript,Object.defineProperty(process,"platform",{value:"win32"})';
    const comando = (motor: string, previos: string[]) => {
      const r = spawnSync(process.execPath, [...previos, hook("latido"), hb, "pre", "", motor], { input: JSON.stringify(bash("npm test", { timeout: 1 })), encoding: "utf8", env });
      assert.equal(r.status, 0, r.stderr);
      return JSON.parse(r.stdout).hookSpecificOutput.updatedInput.command as string;
    };
    const enWindows = comando("agy", ["--import", comoWindows]);
    assert.match(enWindows, /^& '.*recortar-salida\.mjs' 150 'npm test'$/);
    assert.doesNotMatch(enWindows, /awk|pipefail/);
    // El Bash de Claude en Windows (Git Bash) no cambia.
    assert.match(comando("claude", ["--import", comoWindows]), /^set -o pipefail; /);
    if (process.platform !== "win32") assert.match(comando("agy", []), /^set -o pipefail; /);
  });
});

test("CTX-48 recortar-salida: deja las últimas N líneas con el aviso y devuelve el código del comando", { skip: soloPosix("usa /bin/sh como shell") }, () => {
  const run = (n: string, cmd: string) => spawnSync(process.execPath, [hook("recortar-salida"), n, cmd], { encoding: "utf8", env: { ...process.env, PA_RECORTE_SHELL: "/bin/sh" } });
  const r = run("3", "for i in 1 2 3 4 5; do echo l$i; done; echo e1 >&2; exit 7");
  assert.equal(r.status, 7);
  assert.match(r.stdout, /^\[recortado por el hook: se omitieron las primeras 3 líneas; si te falta algo, volvé a correr filtrando con grep\]\n/);
  assert.equal(r.stdout.split("\n").slice(1).filter(Boolean).length, 3);
  assert.match(r.stdout, /l5\n/);
  assert.doesNotMatch(r.stdout, /l1\n/);
  const corta = run("50", "echo uno; echo dos");
  assert.deepEqual([corta.status, corta.stdout], [0, "uno\ndos\n"]);
  assert.equal(run("0", "echo x").status, 2);
});

test("latido: --leer deja pasar consultas de pa, git de lectura y medir; nada que escriba", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const env = entorno(dir);
    const rc = (cmd: string) => correr("latido", [hb, "pre", "leer"], bash(cmd), env).rc;
    for (const ok of [
      "pa --hilos",
      "pa --hilos --json --todo",
      "pa --hilos | grep demo | head -5",
      "pa --hilo 20261205-170352-2728055",
      "pa --hilo '20261205-170352-2728055' --json --antes 10 -n 20 --tope 0",
      "pa --hilo 20261205-170352-2728055 | head -40",
      "git log --oneline",
      "git -C /x diff HEAD | head -50",
      'git -C "carpeta con espacios" status',
      "git -C 'carpeta con espacios' log --oneline",
      'git -C "carpeta con \\"comillas\\"" status',
      "git -C carpeta\\ con\\ espacios status",
      'git -C "C:\\Users\\Ana Perez\\Mi Proyecto" status',
      "git --no-pager show HEAD",
      "git branch",
      "git branch --list 'f*'",
      "git branch -vv",
      "git worktree list",
      "git stash list",
      "git stash show",
      "ls",
      "git log; git status",
      "wc -l a.ts | sort -n",
    ]) {
      assert.equal(rc(ok), 0, ok);
    }
    for (const mal of ["touch x", "git log; touch x", "git log > x", "git log $(x)", "git diff --output=x", "git grep -Oless x", "git branch nueva", "git branch -d x", "git worktree add x", "git stash pop", "git commit -m x", "git log | sort -o x", "git log || touch x", 'git -C "sin cerrar status']) {
      assert.equal(rc(mal), 2, mal);
    }
    for (const mal of [
      "pa demo --integrar x",
      "pa demo --descartar x",
      "pa demo --matar",
      "pa demo tarea",
      "pa --hilo",
      "pa --hilo --archivar",
      "pa --hilo ..",
      "pa --hilo 20261205-170352-2728055 --integrar",
      "pa --hilo 20261205-170352-2728055 -n abc",
      "pa --hilo 20261205-170352-2728055 -n",
      "pa --hilos --archivar",
      "pa --hilos; pa demo tarea",
      "pa --hilos\npa demo tarea",
      "pa --hilos > x",
      "pa --hilos | sort -o x",
      "pa --hilo $(echo x)",
    ]) {
      assert.equal(rc(mal), 2, mal);
    }
    assert.equal(correr("latido", [hb, "pre", "leer"], { tool_name: "Read", tool_input: {} }, env).rc, 0);
  });
});

test("latido: el contador de turnos avisa cuando quedan 5 o menos y se corta con un contador roto", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const env = entorno(dir, { PA_MAX_TURNS: "7" });
    const salidas: string[] = [];
    for (let i = 0; i < 8; i++) salidas.push(correr("latido", [hb, "post"], bash("ls"), env).stdout);
    assert.equal(readFileSync(`${hb}.turnos`, "utf8"), "8");
    assert.equal(salidas[0], "", "quedan 6");
    const quedan = salidas.map((s) => (s ? Number(/quedan como mucho (-?\d+)/.exec(JSON.parse(s).hookSpecificOutput.additionalContext)?.[1]) : null));
    assert.deepEqual(quedan, [null, 5, 4, 3, 2, 1, 0, null]);
    assert.equal(JSON.parse(salidas[1]!).hookSpecificOutput.hookEventName, "PostToolUse");
    writeFileSync(`${hb}.turnos`, "abc");
    correr("latido", [hb, "post"], bash("ls"), env);
    assert.equal(readFileSync(`${hb}.turnos`, "utf8"), "abc", "un contador que no es un número no se reescribe");
  });
});

test("latido: el aviso de «movido a background» sólo mira el principio de la respuesta de un Bash", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w1.heartbeat");
    const env = entorno(dir);
    const frase = "Command did not complete within its 120000ms timeout and was moved to the background";
    const aviso = (resp: unknown, tool = "Bash") => correr("latido", [hb, "post"], { tool_name: tool, tool_input: { command: "x" }, tool_response: resp }, env).stdout;
    assert.match(JSON.parse(aviso(frase)).hookSpecificOutput.additionalContext, /mandó ese comando a background/);
    assert.match(aviso({ stdout: frase }), /additionalContext/);
    assert.equal(aviso(`${"x".repeat(320)} ${frase}`), "", "más allá de los 300 bytes no cuenta");
    assert.equal(aviso(frase, "Read"), "");
  });
});

// ============================================================================ destructive-guard y docker-guard

test("CTX-48 destructive-guard: PowerShell frena sus borrados y formateos y lo de git; en Bash esos cmdlets no son patrones", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const ps = (cmd: string) => correr("destructive-guard", [], powershell(cmd), env);
    for (const mal of [
      "Remove-Item -Recurse -Force C:\\Users\\x",
      "remove-item C:\\x -force -recurse",
      "rm -r -fo build",
      "ri -Recurse -Fo .\\x",
      "Get-ChildItem | Remove-Item -Recurse -Force",
      "rd /s /q C:\\x",
      "Format-Volume -DriveLetter D",
      "Clear-Disk -Number 1 -RemoveData",
      "git push --force origin main",
      "git push origin main -f",
    ]) {
      const r = ps(mal);
      assert.equal(r.rc, 2, mal);
      assert.match(r.stderr, /destructivo/, mal);
    }
    for (const bien of ["Get-ChildItem -Recurse", "Remove-Item foo.txt", "Remove-Item -Recurse build", "Remove-Item x -Force", "git push origin main", "npm test", "Write-Output 'rd /sin'"]) {
      const r = ps(bien);
      assert.deepEqual([r.rc, r.stderr], [0, ""], bien);
    }
    // El par en Linux: un cmdlet de PowerShell dicho a Bash no es un patrón (el .sh no lo conoce); lo de Bash sigue igual.
    assert.equal(correr("destructive-guard", [], bash("Remove-Item -Recurse -Force x"), env).rc, 0);
    assert.equal(correr("destructive-guard", [], bash("rm -rf x"), env).rc, 2);
  });
});

test("destructive-guard: bloquea con exit 2 y deja el patrón en stderr; lo demás pasa", () => {
  conTemporal((dir) => {
    const env = entorno(dir, { TRAMA_DUENO: "Ana" });
    const rc = (cmd: string) => correr("destructive-guard", [], bash(cmd), env);
    const malos: [string, RegExp][] = [
      ["rm -rf /", /destructivo.*Patron: .*rm.*cmd: rm -rf \//],
      ["git push --force origin main", /destructivo/],
      ["dd if=/dev/zero of=/dev/sda", /destructivo/],
      ["CARGO_TARGET_DIR=/tmp/x cargo test", /CARGO_TARGET_DIR/],
      ["pkill -f sway", /sesion grafica/],
      ["docker run --privileged debian", /docker\/podman bloqueado: --privileged.*desktop de Ana/],
      ["bash -c 'docker run -v /dev:/dev x'", /montar \/dev del host/],
      ["docker run --entrypoint systemd x", /systemd\/init/],
    ];
    for (const [cmd, re] of malos) {
      const r = rc(cmd);
      assert.equal(r.rc, 2, cmd);
      assert.match(r.stderr, re, cmd);
      assert.equal(r.stdout, "");
    }
    for (const bien of ["ls -la", "rm foo.txt", "git push origin main", "docker ps", "docker run --init debian sleep 1", "pkill -f '^mpv x'", "echo docker es lindo"]) {
      const r = rc(bien);
      assert.deepEqual([r.rc, r.stderr], [0, ""], bien);
    }
    assert.equal(correr("destructive-guard", [], { tool_name: "Read", tool_input: { file_path: "/etc/passwd" } }, env).rc, 0);
    assert.equal(correr("destructive-guard", [], "{roto", env).rc, 2, "no se sabe de qué herramienta es: falla cerrado");
    assert.equal(correr("destructive-guard", [], "", env).rc, 2);
  });
});

test("destructive-guard: matar o cortar la sesión gráfica le pide al worker matar sólo sus PIDs", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    for (const cmd of ["pkill Hyprland", "pkill quickshell", 'pkill -f "^qs"', "systemctl --user stop graphical-session.target", "kill -9 -1"]) {
      const r = correr("destructive-guard", [], bash(cmd), env);
      assert.equal(r.rc, 2, cmd);
      assert.match(r.stderr, /sesion grafica.*kill \$PID/, cmd);
    }
    for (const bien of ["pkill -f '^qs -c handy-status'", "pgrep -a Hyprland", "hyprctl clients", "kill -1 12345", "systemctl --user status pipewire"]) {
      assert.deepEqual([correr("destructive-guard", [], bash(bien), env).rc], [0], bien);
    }
  });
});

test("destructive-guard: la config (guard.json) agrega destinos de backup y el congelado", () => {
  conTemporal((dir) => {
    const cfg = path.join(dir, "guard.json");
    const marcador = path.join(dir, "CONGELADO");
    writeFileSync(cfg, JSON.stringify({ etiquetas_usb: ["MI-USB"], montajes: ["/mnt/viejo"], congelado: { etiqueta: "CONGE", marcador, patrones: ["recuperar-todo"] } }));
    const env = entorno(dir, { TRAMA_GUARD_CONFIG: cfg });
    const rc = (cmd: string) => correr("destructive-guard", [], bash(cmd), env).rc;
    assert.equal(rc("rm -r /mnt/viejo/x"), 2);
    assert.equal(rc("rm /dev/disk/by-label/MI-USB/x"), 2);
    assert.equal(rc("udisksctl unmount -b /dev/disk/by-label/MI-USB"), 2);
    assert.equal(rc("udisksctl mount -b /dev/disk/by-label/CONGE"), 0, "sin marcador no hay congelado");
    writeFileSync(marcador, "x");
    assert.equal(rc("udisksctl mount -b /dev/disk/by-label/CONGE"), 2);
    assert.equal(rc("recuperar-todo ahora"), 2);
    assert.equal(rc("bash -n ~/x.sh"), 0, "el chequeo de sintaxis solo queda exento");
    assert.equal(rc("bash -n x.sh; recuperar-todo"), 2);
  });
});

test("destructive-guard y docker-guard: los mensajes de bloqueo redactan credenciales y asignaciones privadas en stderr", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const marcador = "VALOR_FICTICIO_PRIVADO_123";
    // 1. Bloqueo destructivo general
    const r1 = correr("destructive-guard", [], bash(`TOKEN=${marcador} rm -rf carpeta`), env);
    assert.equal(r1.rc, 2);
    assert.equal(r1.stdout.includes(marcador), false);
    assert.equal(r1.stderr.includes(marcador), false);
    assert.match(r1.stderr, /TOKEN=<redactado>/);

    // 2. Bloqueo de sesión gráfica
    const r2 = correr("destructive-guard", [], bash(`CLAVE=${marcador} pkill sway`), env);
    assert.equal(r2.rc, 2);
    assert.equal(r2.stdout.includes(marcador), false);
    assert.equal(r2.stderr.includes(marcador), false);

    // 3. Bloqueo de docker-guard
    const r3 = correr("destructive-guard", [], bash(`API_KEY=${marcador} docker run --privileged debian`), env);
    assert.equal(r3.rc, 2);
    assert.equal(r3.stdout.includes(marcador), false);
    assert.equal(r3.stderr.includes(marcador), false);

    // 4. Bloqueo por falta de módulo externo (copia aislada de destructive-guard.mjs sin docker-guard.mjs)
    const copiaGuard = path.join(dir, "destructive-guard.mjs");
    writeFileSync(copiaGuard, readFileSync(hook("destructive-guard"), "utf8"));
    writeFileSync(path.join(dir, "privado-guard.mjs"), readFileSync(hook("privado-guard"), "utf8"));
    const r4 = spawnSync(process.execPath, [copiaGuard], {
      input: JSON.stringify(bash(`SECRET=${marcador} docker ps`)),
      encoding: "utf8",
      env,
    });
    assert.equal(r4.status, 2);
    assert.equal(r4.stdout.includes(marcador), false);
    assert.equal(r4.stderr.includes(marcador), false);
  });
});

test("destructive-guard y docker-guard: redactan valores con comillas escapadas o más largos que el aviso", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const marcador = "FRAGMENTO_FICTICIO_PRIVADO";
    const valores = [
      `TOKEN="inicio\\" ${marcador}"`,
      `TOKEN="${"x".repeat(220)} ${marcador} ${"x".repeat(100)}"`,
      `--token "inicio\\" ${marcador}"`,
      `--token "${"x".repeat(220)} ${marcador} ${"x".repeat(100)}"`,
    ];
    for (const comando of ["rm -rf carpeta", "docker run --privileged debian"]) {
      for (const valor of valores) {
        const linea = valor.startsWith("--") ? `echo ${valor}; ${comando}` : `${valor} ${comando}`;
        const r = correr("destructive-guard", [], bash(linea), env);
        assert.equal(r.rc, 2);
        assert.equal(r.stdout, "");
        assert.equal(r.stderr.includes(marcador), false);
        assert.match(r.stderr, /<redactado>/);
      }
    }
  });
});

test("docker-guard: analiza el comando (wrappers, shells, heredocs, imágenes locales no) y exporta revisar", async () => {
  const { revisar } = (await import(pathToFileURL(hook("docker-guard")).href)) as { revisar: (d: unknown) => number };
  const r = (command: string, extra: Record<string, unknown> = {}) => revisar({ tool_name: "Bash", tool_input: { command }, ...extra });
  assert.equal(r("docker run --privileged x"), 2);
  assert.equal(r("sudo -u root env A=1 docker run --cap-add ALL x"), 2);
  assert.equal(r("timeout 5 podman create --device /dev/dri x"), 2);
  assert.equal(r("sh -c 'docker run --pid=host x'"), 2);
  assert.equal(r("echo \"$(docker run --ipc=host x)\""), 2);
  assert.equal(r("cat <<EOF | sudo bash\ndocker run --privileged x\nEOF"), 2);
  assert.equal(r("cat <<EOF\n$(docker run --privileged x)\nEOF"), 2);
  assert.equal(r("cat <<'EOF'\n$(docker run --privileged x)\nEOF"), 0, "con comillas el shell no expande");
  assert.equal(r("docker run -v /var/run/dbus:/x y"), 2);
  assert.equal(r("docker run -v /srv/datos:/d y"), 0);
  assert.equal(r("docker run --mount type=bind,src=/run/user/1000,dst=/r y"), 2);
  assert.equal(r("docker run debian sh -c 'exec systemd'"), 2);
  assert.equal(r("docker run --init --rm -it -v /tmp/x:/x debian bash"), 0);
  assert.equal(r("docker run --device /dev/net/tun x"), 0);
  assert.equal(r("docker run --privileged=false x"), 0);
  assert.equal(r("docker -H ssh://h run --privileged x"), 2);
  assert.equal(r("docker ps"), 0);
  assert.equal(revisar({ tool_name: "Read", tool_input: { command: "docker run --privileged x" } }), 0);
  assert.equal(revisar(null), 0);
  assert.equal(r("cd /dev && docker run -v .:/x y"), 0, "el cd literal sólo cambia el cwd; un origen relativo no se evalúa");
});

test("docker-guard: audita compose.yaml (flow y bloques indentados) sin requerir el paquete yaml externo", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const fFlow = path.join(dir, "flow.yaml");
    writeFileSync(fFlow, "services: {x: {image: alpine, privileged: true}}\n");
    const rFlow = correr("destructive-guard", [], { tool_name: "Bash", cwd: dir, tool_input: { command: `docker-compose -f '${fFlow}' up` } }, env);
    assert.equal(rFlow.rc, 2);
    assert.match(rFlow.stderr, /privileged: true/);

    const fBloque = path.join(dir, "compose.yaml");
    writeFileSync(
      fBloque,
      [
        "services:",
        "  web:",
        "    image: alpine",
        "    volumes:",
        "      - type: bind",
        "        source: /dev",
        "        target: /dev",
      ].join("\n") + "\n",
    );
    const rBloque = correr("destructive-guard", [], { tool_name: "Bash", cwd: dir, tool_input: { command: "docker compose up -d" } }, env);
    assert.equal(rBloque.rc, 2);
    assert.match(rBloque.stderr, /monta \/dev del host/);

    const fSano = path.join(dir, "sano.yaml");
    writeFileSync(fSano, "services:\n  app:\n    image: alpine\n    command: [\"sleep\", \"1\"]\n");
    const rSano = correr("destructive-guard", [], { tool_name: "Bash", cwd: dir, tool_input: { command: `docker compose -f '${fSano}' up` } }, env);
    assert.equal(rSano.rc, 0);
  });
});

test("docker-guard: un bloque con ancla al inicio de Compose no deja servicios sin revisar", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const compose = path.join(dir, "compose.yaml");
    for (const texto of [
      "x-common: &base\n  image: alpine\nservices:\n  app:\n    image: alpine\n    privileged: true\n",
      "x-common: &base\n  image: alpine\n  privileged: true\nservices:\n  app:\n    <<: *base\n",
    ]) {
      writeFileSync(compose, texto);
      const r = correr("docker-guard", [], { cwd: dir, ...bash("docker compose up") }, env);
      assert.equal(r.rc, 2);
      assert.match(r.stderr, /privileged: true|no se pudo revisar completo/);
    }
  });
});

// ============================================================================ agy-pa

const llamada = (name: string, args: Record<string, unknown> = {}) => ({ toolCall: { name, args } });

test("agy-pa: usa el Cwd validado para escrituras relativas en Linux y para rutas de Windows", () => {
  conTemporal((dir) => {
    for (const [plat, raiz, cwd, relativa, absoluta, fuera] of [
      ["linux", "/work/wt", "src", "../nota.txt", "/work/wt/nota.txt", "../../nota.txt"],
      ["win32", "C:\\work\\wt", "src", "..\\nota.txt", "C:\\work\\wt\\nota.txt", "..\\..\\nota.txt"],
    ] as const) {
      const env = entorno(dir, { PA_AGY_PLAT: plat, PA_AGY_RAIZ: raiz, PA_AGY_HB: path.join(dir, "agy.heartbeat") });
      const escribir = (archivo: string) => correr("agy-pa", ["pre"], llamada("write_to_file", { Cwd: cwd, TargetFile: archivo }), env);
      for (const archivo of [relativa, absoluta]) {
        const r = escribir(archivo);
        assert.deepEqual([r.rc, r.stdout, r.stderr], [0, "", ""], `${plat}: ${archivo}`);
      }
      const r = escribir(fuera);
      assert.deepEqual([r.rc, r.stdout], [0, ""], "fuera del worktree también se escribe (mismas capacidades que Claude)");
    }
  });
});

test("agy-pa: sin worker sólo corre destructive-guard y no imprime nada si no tiene nada que decir", () => {
  conTemporal((dir) => {
    const env = entorno(dir);
    const ok = correr("agy-pa", ["pre"], llamada("run_command", { CommandLine: "ls -la" }), env);
    assert.deepEqual([ok.rc, ok.stdout], [0, ""]);
    const mal = correr("agy-pa", ["pre"], llamada("run_command", { CommandLine: "rm -rf /" }), env);
    assert.equal(mal.rc, 0);
    const o = JSON.parse(mal.stdout);
    assert.equal(o.decision, "deny");
    assert.match(o.reason, /^GUARD: comando potencialmente destructivo/);
    assert.equal(correr("agy-pa", ["post"], llamada("run_command", { CommandLine: "ls" }), env).stdout.trim(), "{}");
    assert.equal(correr("agy-pa", ["inv"], { invocationNum: 3 }, env).stdout.trim(), "{}");
  });
});

test("agy-pa: en un worker aplica privacidad, allowlist, git y las guardias de latido; y escribe el latido", () => {
  conTemporal((dir) => {
    const raiz = "/work/wt";
    const hb = path.join(dir, "agy.heartbeat");
    const env = entorno(dir, { PA_AGY_HB: hb, PA_AGY_RAIZ: raiz, PA_AGY_RAMA: "rama-x", PA_MAX_TURNS: "30" });
    const pre = (obj: unknown, extra: Record<string, string> = {}) => {
      const r = correr("agy-pa", ["pre"], obj, { ...env, ...extra });
      assert.equal(r.rc, 0);
      return r.stdout ? JSON.parse(r.stdout) : null;
    };
    const razon = (obj: unknown, extra?: Record<string, string>) => pre(obj, extra)?.reason as string | undefined;
    assert.equal(pre(llamada("run_command", { CommandLine: "git status" })), null);
    assert.equal(leerHb(hb).tool, "Bash", "el latido sale de la traducción a Claude");
    assert.match(razon(llamada("browser_subagent", { Task: "x" }))!, /no está permitida/);
    assert.equal(pre(llamada("view_file", { AbsolutePath: "/etc/passwd" })), null, "leer fuera del worktree: sin privacidad");
    assert.equal(pre(llamada("view_file", { AbsolutePath: "../../../etc/hosts" })), null);
    assert.equal(pre(llamada("view_file", { AbsolutePath: "src/a.ts" })), null);
    assert.equal(pre(llamada("view_file", { AbsolutePath: "/tmp/x" })), null);
    assert.equal(pre(llamada("run_command", { CommandLine: "curl https://x.y" })), null, "la red está abierta");
    assert.equal(pre(llamada("run_command", { CommandLine: "sudo ssh h" })), null);
    assert.equal(pre(llamada("run_command", { CommandLine: "git clone x" })), null);
    assert.equal(pre(llamada("run_command", { CommandLine: "cd" })), null, "cd sin ruta no se niega");
    assert.equal(pre(llamada("run_command", { CommandLine: "eval ls" })), null);
    assert.equal(pre(llamada("run_command", { CommandLine: "cat /etc/shadow" })), null);
    assert.match(razon(llamada("run_command", { CommandLine: "npm publish" }))!, /publican paquetes/);
    assert.match(razon(llamada("run_command", { CommandLine: "git push" }))!, /git push/);
    assert.match(razon(llamada("run_command", { CommandLine: "git reset --hard" }))!, /rama-x/);
    assert.match(razon(llamada("run_command", { CommandLine: "git rebase main" }))!, /rebasees/);
    assert.equal(pre(llamada("run_command", { CommandLine: "git rebase main" }), { PA_AGY_REBASE: "1" }), null);
    assert.equal(pre(llamada("run_command", { CommandLine: "git checkout -- a.ts" })), null);
    assert.equal(pre(llamada("write_to_file", { TargetFile: "/home/otro/a.txt", CodeContent: "x" })), null, "escribir fuera del worktree sí");
    assert.equal(pre(llamada("write_to_file", { TargetFile: `${raiz}/a.txt` })), null);
    assert.match(razon(llamada("run_command", { CommandLine: "git add -A" }))!, /git add -A/, "la guardia de latido sale como deny");
    assert.match(razon(llamada("run_command", { CommandLine: "cargo build --release" }))!, /build de release/);
    const rec = pre(llamada("run_command", { CommandLine: "npm test" }), { PA_RECORTE: "100" });
    assert.equal(rec.decision, "allow");
    // En Windows la consola de agy es PowerShell: recorta `recortar-salida.mjs`.
    assert.match(rec.overwrite.CommandLine, process.platform === "win32" ? /^& '.*recortar-salida\.mjs' 100 'npm test'$/ : /^set -o pipefail; \( npm test \)/);
    assert.equal(pre(llamada("run_command", { CommandLine: "pa --hilo 20261205-170352-2728055 --json -n 20" }), { PA_AGY_MODO: "leer" }), null);
    assert.equal(pre(llamada("run_command", { CommandLine: "pa --hilos --todo" }), { PA_AGY_MODO: "leer" }), null);
    assert.match(razon(llamada("run_command", { CommandLine: "pa demo --integrar 20261205-170352-2728055" }), { PA_AGY_MODO: "leer" })!, /LECTURA/);
    assert.match(razon(llamada("run_command", { CommandLine: "touch x" }), { PA_AGY_MODO: "leer" })!, /LECTURA/);
    assert.match(razon(llamada("write_to_file", { TargetFile: `${raiz}/a` }), { PA_AGY_MODO: "leer" })!, /LECTURA/);
  });
});

test("agy-pa: --leer y un escritor buscan y leen en internet (search_web, read_url_content); curl no se bloquea", () => {
  conTemporal((dir) => {
    const raiz = "/work/wt";
    const env = entorno(dir, { PA_AGY_HB: path.join(dir, "agy.heartbeat"), PA_AGY_RAIZ: raiz, PA_AGY_RAMA: "rama-x", PA_AGY_MODO: "leer", PA_MAX_TURNS: "30" });
    const pre = (obj: unknown, extra: Record<string, string> = {}) => {
      const r = correr("agy-pa", ["pre"], obj, { ...env, ...extra });
      assert.equal(r.rc, 0);
      return r.stdout ? JSON.parse(r.stdout) : null;
    };
    const razon = (obj: unknown, extra?: Record<string, string>) => pre(obj, extra)?.reason as string | undefined;
    assert.equal(pre(llamada("search_web", { query: "gemini 4 precios" })), null, "WebSearch en --leer");
    assert.equal(pre(llamada("read_url_content", { Url: "https://example.com/doc" })), null, "WebFetch en --leer");
    // curl en --leer lo corta la allowlist de latido (igual que a un --leer de Claude); en un escritor pasa
    assert.match(razon(llamada("run_command", { CommandLine: "curl https://example.com" }))!, /LECTURA/, "--leer: la allowlist de latido sigue");
    assert.equal(pre(llamada("run_command", { CommandLine: "curl https://example.com" }), { PA_AGY_MODO: "" }), null, "un escritor puede usar la red");
    assert.equal(pre(llamada("search_web", { query: "x" }), { PA_AGY_MODO: "" }), null, "un escritor también busca en internet");
    assert.equal(pre(llamada("read_url_content", { Url: "https://example.com" }), { PA_AGY_MODO: "" }), null);
  });
});

// ---- latido: turnos del modelo (una respuesta con varias herramientas es un turno)

/** Las líneas que escribe Claude Code: una por bloque, todas con el `message.id` de su respuesta. */
const respuesta = (id: string, usos: string[], extra: Record<string, unknown> = {}) =>
  usos.map((u) => `${JSON.stringify({ type: "assistant", message: { id, model: "m", content: [{ type: "tool_use", id: u, name: "Read", input: {} }] }, ...extra })}\n`).join("");
/** Un worker de mentira: su transcript, su contador y un PostToolUse por `tool_use_id`. */
function workerConTurnos(dir: string, tope: string) {
  const transcript = path.join(dir, "sesion.jsonl");
  const hb = path.join(dir, "w.heartbeat");
  const env = entorno(dir, { PA_MAX_TURNS: tope });
  const entrada = (uso: string, extra: Record<string, unknown> = {}) => JSON.stringify({ tool_name: "Read", tool_input: {}, tool_use_id: uso, transcript_path: transcript, ...extra });
  return {
    transcript,
    hb,
    env,
    entrada,
    post: (uso: string, extra: Record<string, unknown> = {}) => {
      const r = correr("latido", [hb, "post"], entrada(uso, extra), env);
      assert.deepEqual([r.rc, r.stderr], [0, ""]);
      return r.stdout;
    },
    turnos: () => Number(readFileSync(`${hb}.turnos`, "utf8").split("\n")[0]),
  };
}

test("latido: cinco herramientas de la misma respuesta son un turno, y dos respuestas son dos", () => {
  conTemporal((dir) => {
    const w = workerConTurnos(dir, "6");
    writeFileSync(w.transcript, respuesta("vieja", ["v1"]) + respuesta("r1", ["a", "b", "c", "d", "e"]));
    const avisos = ["a", "b", "c", "d", "e"].map((u) => w.post(u)).filter(Boolean);
    assert.equal(w.turnos(), 1, "lo de una corrida anterior no cuenta");
    assert.equal(avisos.length, 1, "el aviso de los últimos 5 sale una vez por turno");
    assert.match(avisos[0]!, /te quedan como mucho 5 turnos/);
    writeFileSync(w.transcript, respuesta("r2", ["f", "g"]), { flag: "a" });
    assert.match(w.post("f"), /te quedan como mucho 4 turnos/);
    w.post("g");
    assert.equal(w.turnos(), 2);
  });
});

test("latido: los post en paralelo de la misma respuesta suman un turno, esté o no escrita su línea", async () => {
  const dir = temporal();
  try {
    const w = workerConTurnos(dir, "50");
    const juntos = (usos: string[]) =>
      Promise.all(
        usos.map(
          (u) =>
            new Promise<void>((ok, mal) => {
              const p = spawn(process.execPath, [hook("latido"), w.hb, "post"], { env: w.env, stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
              p.on("error", mal);
              p.on("close", () => ok());
              p.stdin.end(w.entrada(u));
            }),
        ),
      );
    writeFileSync(w.transcript, respuesta("r1", ["a", "b", "c", "d", "e"]));
    await juntos(["a", "b", "c", "d", "e"]);
    assert.equal(w.turnos(), 1);
    await juntos(["f", "g", "h"]);
    assert.equal(w.turnos(), 2, "sin su línea escrita, los tres son la respuesta que sigue");
    writeFileSync(w.transcript, respuesta("r2", ["f", "g", "h"]) + respuesta("r3", ["i"]), { flag: "a" });
    w.post("i");
    assert.equal(w.turnos(), 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("latido: sin transcript, o con uno que no se puede leer, cuenta de a uno", () => {
  conTemporal((dir) => {
    const w = workerConTurnos(dir, "50");
    w.post("a");
    w.post("b");
    w.post("c", { transcript_path: undefined });
    assert.equal(readFileSync(`${w.hb}.turnos`, "utf8"), "3");
  });
});

test("latido: con el transcript todavía vacío no pierde el primer turno", () => {
  conTemporal((dir) => {
    const w = workerConTurnos(dir, "50");
    writeFileSync(w.transcript, "");
    w.post("a");
    w.post("b");
    assert.equal(w.turnos(), 1);
    writeFileSync(w.transcript, respuesta("r1", ["a", "b"]) + respuesta("r2", ["c"]));
    w.post("c");
    assert.equal(w.turnos(), 2);
  });
});

test("latido: lo que hace un subagente no gasta los turnos del worker", () => {
  conTemporal((dir) => {
    const w = workerConTurnos(dir, "3");
    writeFileSync(w.transcript, respuesta("r1", ["a"]));
    assert.equal(w.post("sub", { agent_id: "a2e8", agent_type: "general-purpose" }), "");
    assert.equal(existsSync(`${w.hb}.turnos`), false);
    w.post("a", { agent_type: "revisor" });
    assert.equal(w.turnos(), 1, "agent_type solo es `--agent`, no un subagente");
  });
});

test("latido: cuenta las respuestas que fallaron enteras, y el 80 % sale una vez aunque se saltee el número", () => {
  conTemporal((dir) => {
    const w = workerConTurnos(dir, "40");
    writeFileSync(w.transcript, respuesta("r1", ["a"]));
    writeFileSync(`${w.hb}.turnos`, "29");
    assert.equal(w.post("a"), "");
    // dos respuestas sin PostToolUse (sus herramientas fallaron) y la que sí lo da: de 30 a 33, sin pasar por 32
    writeFileSync(w.transcript, respuesta("r2", ["b"]) + respuesta("r3", ["c"]) + respuesta("lateral", ["x"], { isSidechain: true }) + respuesta("r4", ["d"]), { flag: "a" });
    assert.match(w.post("d"), /ya usaste el 80 % de los turnos \(33 de 40\)/);
    writeFileSync(w.transcript, respuesta("r5", ["e"]), { flag: "a" });
    assert.equal(w.post("e"), "");
    assert.equal(w.turnos(), 34);
  });
});

test("latido: encuentra la respuesta detrás de una salida enorme sin leer el transcript entero", () => {
  conTemporal((dir) => {
    const w = workerConTurnos(dir, "50");
    const relleno = (bytes: number) => `${JSON.stringify({ type: "user", message: { content: "x".repeat(bytes) } })}\n`;
    writeFileSync(w.transcript, relleno(20_000_000) + respuesta("r1", ["a", "b"]));
    w.post("a");
    writeFileSync(w.transcript, relleno(600_000), { flag: "a" });
    w.post("b");
    assert.equal(w.turnos(), 1);
  });
});

test("latido: al 80 % del tope de turnos avisa una sola vez que cierre, commitee y escriba el RESULTADO", () => {
  conTemporal((dir) => {
    const hb = path.join(dir, "w80.heartbeat");
    const env = entorno(dir, { PA_MAX_TURNS: "40" });
    const avisos: number[] = [];
    // el contador arranca en 29: del turno 30 al 34 (el 35 ya es de los últimos 5)
    writeFileSync(`${hb}.turnos`, "29");
    for (let n = 30; n <= 34; n++) {
      const s = correr("latido", [hb, "post"], bash("ls"), env).stdout;
      if (!s) continue;
      assert.match(JSON.parse(s).hookSpecificOutput.additionalContext, /ya usaste el 80 % de los turnos \(32 de 40\).*commiteá y escribí el RESULTADO/);
      avisos.push(n);
    }
    assert.deepEqual(avisos, [32], "una vez por corrida");
  });
});

test("agy-pa: al 80 % del tope inyecta el aviso de cierre una sola vez", () => {
  conTemporal((dir) => {
    const env = entorno(dir, { PA_AGY_HB: path.join(dir, "agy.heartbeat"), PA_MAX_TURNS: "40" });
    const inv = (n: number) => JSON.parse(correr("agy-pa", ["inv"], { invocationNum: n }, env).stdout);
    assert.deepEqual(inv(31), {});
    assert.match(inv(32).injectSteps[0].ephemeralMessage, /ya usaste el 80 % de los turnos \(32 de 40\)/);
    assert.deepEqual(inv(33), {});
  });
});

test("agy-pa: con PA_WEB=0 no busca ni abre páginas, y la terminal sigue con red", () => {
  conTemporal((dir) => {
    const env = entorno(dir, { PA_AGY_HB: path.join(dir, "agy.heartbeat"), PA_AGY_RAIZ: dir, PA_AGY_RAMA: "rama-x", PA_WEB: "0" });
    const razon = (name: string, args: Record<string, string>, e = env) => {
      const s = correr("agy-pa", ["pre"], { toolCall: { name, args } }, e).stdout.trim();
      return s ? String(JSON.parse(s).reason) : "";
    };
    assert.match(razon("search_web", { query: "x" }), /sin búsqueda web/);
    assert.match(razon("read_url_content", { Url: "https://example.com" }), /--web/);
    assert.equal(razon("run_command", { CommandLine: "curl -s https://example.com", Cwd: dir }), "");
    assert.equal(razon("search_web", { query: "x" }, { ...env, PA_WEB: "" }), "");
  });
});

test("agy-pa: PostInvocation avisa cerca del tope y termina pasado el tope", () => {
  conTemporal((dir) => {
    const env = entorno(dir, { PA_AGY_HB: path.join(dir, "agy.heartbeat"), PA_MAX_TURNS: "30" });
    const inv = (n: number) => JSON.parse(correr("agy-pa", ["inv"], { invocationNum: n }, env).stdout);
    assert.deepEqual(inv(3), {});
    assert.match(inv(27).injectSteps[0].ephemeralMessage, /te quedan como mucho 3 turnos/);
    assert.deepEqual(inv(31), { terminationBehavior: "terminate" });
  });
});

test("agy-pa: los enlaces simbólicos que salen del worktree se permiten (mismas capacidades que Claude)", () => {
  conTemporal((dir) => {
    const work = path.join(dir, "work");
    const sub = path.join(work, "sub");
    const fueraDir = path.join(dir, "fuera-dir");
    mkdirSync(sub, { recursive: true });
    mkdirSync(fueraDir, { recursive: true });
    const fuera = path.join(dir, "fuera.txt");
    const adentro = path.join(sub, "adentro.txt");
    writeFileSync(fuera, "secreto");
    writeFileSync(adentro, "ok");
    const linkFuera = path.join(work, "link.txt");
    const linkAdentro = path.join(work, "link-ok.txt");
    const linkDirFuera = path.join(work, "dir-link");
    symlinkSync(fuera, linkFuera);
    symlinkSync(adentro, linkAdentro);
    symlinkSync(fueraDir, linkDirFuera, process.platform === "win32" ? "junction" : "dir");

    const env = entorno(dir, { PA_AGY_HB: path.join(dir, "agy.heartbeat"), PA_AGY_RAIZ: work, PA_AGY_RAMA: "rama-x" });
    const pre = (obj: unknown) => {
      const r = correr("agy-pa", ["pre"], obj, env);
      assert.equal(r.rc, 0);
      return r.stdout ? JSON.parse(r.stdout) : null;
    };
    assert.equal(pre(llamada("read_file", { Path: linkFuera })), null, "enlace absoluto hacia afuera");
    assert.equal(pre(llamada("read_file", { Path: "link.txt" })), null, "enlace relativo hacia afuera");
    assert.equal(pre(llamada("run_command", { CommandLine: "ls", Cwd: linkDirFuera })), null, "Cwd por enlace hacia afuera");
    assert.equal(pre(llamada("run_command", { CommandLine: `cat ${linkFuera}` })), null, "comando con ruta explícita a enlace externo");
    assert.equal(pre(llamada("run_command", { CommandLine: "cat link.txt" })), null, "comando con ruta relativa a enlace externo");
    assert.equal(pre(llamada("read_file", { Path: linkAdentro })), null, "enlace interno permitido");
    assert.equal(pre(llamada("read_file", { Path: "link-ok.txt" })), null, "enlace interno relativo permitido");
  });
});

test("agy-pa: niega la herramienta si destructive-guard o latido fallan (código 1, ENOENT, señal o código 2)", () => {
  conTemporal((dir) => {
    const cod1 = path.join(dir, "falla1.mjs");
    const cod2 = path.join(dir, "falla2.mjs");
    const senal = path.join(dir, "senal.mjs");
    const ok = path.join(dir, "ok.mjs");
    writeFileSync(cod1, 'process.stderr.write("modulo ausente\\n"); process.exit(1);\n');
    writeFileSync(cod2, 'process.stderr.write("bloqueado explicito\\n"); process.exit(2);\n');
    writeFileSync(senal, 'process.kill(process.pid, "SIGTERM");\n');
    writeFileSync(ok, "process.exit(0);\n");

    const envBase = entorno(dir, { PA_AGY_HB: path.join(dir, "agy.heartbeat"), PA_AGY_RAIZ: dir, PA_AGY_RAMA: "rama-x" });
    const pre = (cmd: string, extra: Record<string, string>) => {
      const r = correr("agy-pa", ["pre"], llamada("run_command", { CommandLine: cmd }), { ...envBase, ...extra });
      assert.equal(r.rc, 0);
      assert.notEqual(r.stdout.trim(), "", `no debe permitir con ${JSON.stringify(extra)}`);
      return JSON.parse(r.stdout) as { decision: string; reason: string };
    };

    // Guardias hijas: código 1, ENOENT (bash sin PATH), señal y código 2 en destructive-guard
    const g1 = pre("rm -rf carpeta", { PA_AGY_GUARD: cod1, PA_AGY_LATIDO: ok });
    assert.equal(g1.decision, "deny");
    assert.match(g1.reason, /destructive-guard.*modulo ausente/);

    const gEnoent = pre("rm -rf carpeta", { PA_AGY_GUARD: path.join(dir, "no-existe.sh"), PA_AGY_LATIDO: ok, PATH: "" });
    assert.equal(gEnoent.decision, "deny");
    assert.match(gEnoent.reason, /destructive-guard.*ENOENT/);

    const gSig = pre("rm -rf carpeta", { PA_AGY_GUARD: senal, PA_AGY_LATIDO: ok });
    assert.equal(gSig.decision, "deny");
    assert.match(gSig.reason, /destructive-guard/);

    const g2 = pre("rm -rf carpeta", { PA_AGY_GUARD: cod2, PA_AGY_LATIDO: ok });
    assert.equal(g2.decision, "deny");
    assert.match(g2.reason, /bloqueado explicito/);

    // Guardias hijas: código 1, ENOENT, señal y código 2 en latido
    const l1 = pre("cargo clean", { PA_AGY_GUARD: ok, PA_AGY_LATIDO: cod1 });
    assert.equal(l1.decision, "deny");
    assert.match(l1.reason, /latido.*modulo ausente/);

    const lEnoent = pre("cargo clean", { PA_AGY_GUARD: ok, PA_AGY_LATIDO: path.join(dir, "no-existe.sh"), PATH: "" });
    assert.equal(lEnoent.decision, "deny");
    assert.match(lEnoent.reason, /latido.*ENOENT/);

    const lSig = pre("cargo clean", { PA_AGY_GUARD: ok, PA_AGY_LATIDO: senal });
    assert.equal(lSig.decision, "deny");
    assert.match(lSig.reason, /latido/);

    const l2 = pre("cargo clean", { PA_AGY_GUARD: ok, PA_AGY_LATIDO: cod2 });
    assert.equal(l2.decision, "deny");
    assert.match(l2.reason, /bloqueado explicito/);
  });
});

test("agy-pa: un worker no escribe ni entra al árbol principal; leer fuera, la red y los comandos de Claude sí; publicar y push siguen cerrados", () => {
  conTemporal((dir) => {
    const env = entorno(dir, { PA_AGY_HB: path.join(dir, "agy.heartbeat"), PA_AGY_RAIZ: "/work/wt", PA_AGY_PPAL: "/work/principal", PA_AGY_RAMA: "rama-x", PA_MAX_TURNS: "30" });
    const razon = (obj: unknown) => {
      const r = correr("agy-pa", ["pre"], obj, env);
      assert.equal(r.rc, 0);
      return r.stdout ? (JSON.parse(r.stdout).reason as string) : "";
    };
    assert.match(razon(llamada("write_to_file", { TargetFile: "/work/principal/a.txt", CodeContent: "x" })), /tree principal/);
    assert.match(razon(llamada("run_command", { CommandLine: "cd /work/principal && ls" })), /tree principal/);
    assert.match(razon(llamada("run_command", { CommandLine: "ls", Cwd: "/work/principal" })), /tree principal/);
    assert.equal(razon(llamada("write_to_file", { TargetFile: "/work/wt/a.txt", CodeContent: "x" })), "");
    assert.equal(razon(llamada("write_to_file", { TargetFile: "/tmp/a.txt", CodeContent: "x" })), "");
    assert.equal(razon(llamada("run_command", { CommandLine: "ls /work/principal" })), "", "leer el principal no se niega");
    assert.equal(razon(llamada("run_command", { CommandLine: "cat ~/.bashrc" })), "");
    assert.equal(razon(llamada("run_command", { CommandLine: "ssh host ls" })), "");
    assert.equal(razon(llamada("run_command", { CommandLine: "git fetch" })), "");
    assert.equal(razon(llamada("search_web", { query: "x" })), "");
    assert.match(razon(llamada("run_command", { CommandLine: "npm publish" })), /publican paquetes/);
    assert.match(razon(llamada("run_command", { CommandLine: "twine upload dist/*" })), /publican paquetes/);
    assert.match(razon(llamada("run_command", { CommandLine: "git push origin HEAD" })), /git push/);
  });
});
