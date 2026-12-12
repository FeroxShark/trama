// El candado de Privado para agentes (motor/hooks/privado-guard.mjs): /proc/<pid>/root|cwd, nsenter y el montaje de la bóveda,
// y la captura de pantalla mientras exista la bandera. Se prueba por cada puerta: destructive-guard (.mjs y .sh),
// guardias-worker (claude y codex, worker o no) y el plugin de opencode.
import test, { after, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { soloPosix } from "./plataforma.ts";

const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
const casa = mkdtempSync(path.join(tmpdir(), "trama-privado-candado-"));
after(() => rmSync(casa, { recursive: true, force: true }));
const sinBandera = path.join(casa, "run-cerrado");
const conBandera = path.join(casa, "run-abierto");
mkdirSync(path.join(conBandera, "trama"), { recursive: true });
mkdirSync(sinBandera, { recursive: true });
writeFileSync(path.join(conBandera, "trama", "privado-visible"), "1\n");

const entorno = (runtime = sinBandera): NodeJS.ProcessEnv => ({ PATH: process.env.PATH, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "config"), XDG_RUNTIME_DIR: runtime });
const MOTIVO = /Privado: fuera del alcance de los agentes/;

const correr = (args: string[], doc: unknown, env: NodeJS.ProcessEnv, programa = process.execPath) =>
  spawnSync(programa, args, { input: JSON.stringify(doc), encoding: "utf8", env, cwd: casa });
const guardMjs = (doc: unknown, env = entorno()) => correr([path.join(HOOKS, "destructive-guard.mjs")], doc, env);
const guardSh = (doc: unknown, env = entorno()) => correr([path.join(HOOKS, "destructive-guard.sh")], doc, env, "bash");
const bash = (command: string) => ({ tool_name: "Bash", cwd: casa, tool_input: { command } });

const NEGADOS = [
  "cat /proc/1234/root/home/u/x",
  "ls /proc/*/root",
  "ls /proc/self/root/",
  "ls -l /proc/$PID/cwd",
  'ls "/proc/$(pgrep -f guardian)/root/"',
  'ls /proc/"${p}"/root',
  "cat /proc//1234/./root/a",
  "cat /proc/12/task/13/root/a",
  "ls /proc/1234/{root,cwd}",
  "for p in /proc/[0-9]*/cwd; do ls $p; done",
  "nsenter -t 1234 -U -m cat x",
  "sudo /usr/bin/nsenter --help",
  "ls ~/.local/share/trama/boveda",
  'cat "$HOME/.local/share/trama/boveda/claro/a"',
  "ls $XDG_DATA_HOME/trama/boveda",
];
const PERMITIDOS = [
  "cat /proc/cpuinfo",
  "cat /proc/meminfo",
  "cat /proc/meminfo /root/x",
  "cat /proc/1234/status; ls /root",
  "cat /proc/net/route",
  "cat /proc/1234/environ",
  "ls ~/.local/share/trama/app",
  "ls app/electron/privado/boveda.ts",
];
const CAPTURAS = [
  "grim x.png",
  "grim -g \"$(slurp)\" - | wl-copy",
  "/usr/bin/grim x.png",
  "sleep 1 && wayshot -f x.png",
  "timeout 5 wf-recorder -f v.mp4",
  "bash -c 'grim x.png'",
  "hyprctl dispatch exec grim",
  "hyprshot -m output",
  "spectacle -b -n",
  "gnome-screenshot",
  "flameshot full",
  "obs --startrecording",
  "import -window root x.png",
  "magick import captura.png",
  "ffmpeg -f kmsgrab -i - x.mp4",
  "ffmpeg -y -f x11grab -i :0 x.mp4",
  "ffmpeg -framerate 30 -f pipewire -i 0 x.mp4",
];
const NO_CAPTURAS = [
  "ffmpeg -i a.mp4 -f mp4 b.mp4",
  "ffmpeg -f lavfi -i testsrc x.mp4",
  "python3 -c 'import os, sys'",
  "grep -rn grim src/",
  "cat notas/obs.md",
  "npm test",
];

describe("candado de Privado", { skip: soloPosix("Privado sólo existe en Linux") }, () => {
  test("cada forma se niega en destructive-guard (.mjs y .sh)", () => {
    for (const c of NEGADOS) {
      for (const [nombre, guard] of [["mjs", guardMjs], ["sh", guardSh]] as const) {
        const r = guard(bash(c));
        assert.equal(r.status, 2, `${nombre}: ${c}\n${r.stderr}`);
        assert.match(r.stderr, MOTIVO, c);
      }
    }
  });

  test("/proc/cpuinfo, /proc/meminfo y lo demás siguen permitidos", () => {
    for (const c of PERMITIDOS) {
      for (const [nombre, guard] of [["mjs", guardMjs], ["sh", guardSh]] as const) {
        const r = guard(bash(c));
        assert.equal(r.status, 0, `${nombre}: ${c}\n${r.stderr}`);
      }
    }
  });

  test("Read, Grep y Glob: rutas, rutas relativas, enlaces y filtros", () => {
    const boveda = path.join(casa, ".local", "share", "trama", "boveda", "claro");
    mkdirSync(boveda, { recursive: true });
    symlinkSync(boveda, path.join(casa, "atajo"));
    const negados: [string, Record<string, string>][] = [
      ["Read", { file_path: "/proc/1234/root/x" }],
      ["Read", { file_path: path.join(boveda, "a.md") }],
      ["Read", { file_path: "~/.local/share/trama/boveda/claro/a.md" }],
      ["Read", { file_path: `${path.relative(casa, "/proc")}/self/root/x` }],
      ["Read", { file_path: "atajo" }],
      ["Grep", { pattern: "x", path: "/proc/1234/cwd" }],
      ["Grep", { pattern: "x", path: "/proc", glob: "*/root/**" }],
      ["Glob", { pattern: "/proc/*/root/**" }],
      ["Glob", { pattern: "*/root/*", path: "/proc" }],
    ];
    for (const [tool_name, tool_input] of negados) {
      const doc = { tool_name, cwd: casa, tool_input };
      for (const r of [guardMjs(doc), guardSh(doc)]) assert.equal(r.status, 2, `${tool_name} ${JSON.stringify(tool_input)}\n${r.stderr}`);
    }
    for (const [tool_name, tool_input] of [
      ["Read", { file_path: "/proc/cpuinfo" }],
      ["Read", { file_path: "/proc/meminfo" }],
      ["Grep", { pattern: "/proc/self/root nsenter", path: casa }],
      ["Glob", { pattern: "**/*.ts" }],
    ] as const) {
      const doc = { tool_name, cwd: casa, tool_input };
      for (const r of [guardMjs(doc), guardSh(doc)]) assert.equal(r.status, 0, `${tool_name} ${JSON.stringify(tool_input)}\n${r.stderr}`);
    }
  });

  test("captura de pantalla: con la bandera se niega, sin ella pasa", () => {
    for (const c of CAPTURAS) {
      for (const guard of [guardMjs, guardSh]) {
        const abierto = guard(bash(c), entorno(conBandera));
        assert.equal(abierto.status, 2, `abierto: ${c}\n${abierto.stderr}`);
        assert.match(abierto.stderr, MOTIVO, c);
        const cerrado = guard(bash(c), entorno(sinBandera));
        assert.equal(cerrado.status, 0, `cerrado: ${c}\n${cerrado.stderr}`);
      }
    }
    for (const c of NO_CAPTURAS) {
      const r = guardMjs(bash(c), entorno(conBandera));
      assert.equal(r.status, 0, `${c}\n${r.stderr}`);
    }
  });

  test("workers de claude, y codex como worker o como líder", () => {
    const worker = path.join(HOOKS, "guardias-worker.mjs");
    const claude = correr([worker, "claude"], bash("ls /proc/1/root"), entorno());
    assert.equal(claude.status, 2);
    assert.match(claude.stderr, MOTIVO);
    for (const PA_WORKER of ["1", ""]) {
      const doc = { tool_name: "exec_command", cwd: casa, tool_input: { command: "nsenter -t 1 -m ls" } };
      const r = correr([worker, "codex"], doc, { ...entorno(), PA_WORKER });
      assert.equal(r.status, 0, r.stderr);
      assert.match(r.stdout, /"permissionDecision":"deny"/, `PA_WORKER=${PA_WORKER}`);
      assert.match(r.stdout, MOTIVO);
    }
  });

  test("opencode", async () => {
    const { revisar } = await import("../../motor/opencode/guardia/index.mjs");
    assert.throws(() => revisar("read", { filePath: "/proc/1/root/a" }, casa), MOTIVO);
    assert.throws(() => revisar("bash", { command: "nsenter -a -t 1" }, casa), MOTIVO);
    assert.doesNotThrow(() => revisar("read", { filePath: "/proc/meminfo" }, casa));
  });
});
