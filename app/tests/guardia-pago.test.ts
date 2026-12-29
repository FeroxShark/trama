// Un worker no lanza otros workers ni corre por su cuenta un modelo que se paga aparte (regla `pago` de motor/hooks): ni sacándole antes las
// variables que lo marcan como worker, ni por la ruta entera, ni por adentro de otra terminal. Lo que sólo nombra a `pa` pasa.
import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { cobraAparte, guardiasWorker } from "../../motor/hooks/guardias-worker.mjs";
import { cobraPorApi } from "../electron/modelos-celular.ts";

const env = { HOME: "/home/worker", XDG_CONFIG_HOME: "/nada" };
const ver = (command: string, tool_name = "Bash", motor = "claude"): string | null => guardiasWorker(motor, { tool_name, tool_input: { command }, cwd: "/tmp" }, env);
const FRENO = /no lanza otros workers/;

test("`pa` no corre dentro de un worker, le saquen lo que le saquen", () => {
  for (const c of [
    "pa demo x", "env -u PA_WORKER pa demo x", "env -u PA_WORKER -u PA_CORRIDA PA_ASYNC=1 pa demo x", "env -i PATH=$PATH pa demo x", "PA_WORKER= pa demo x", "unset PA_WORKER; pa demo x",
    "export PA_WORKER=\npa demo x", "~/.local/bin/pa demo x", "/home/worker/.local/bin/pa demo -m dsh:deepseek/x --ok-dueno x", "node app/dist-electron/cli/pa.js demo x", "bash motor/bin/pa demo x",
    "ELECTRON_RUN_AS_NODE=1 /opt/trama/trama /opt/trama/cli/pa.js demo x", "node --import ./a.mjs motor/bin/pa demo x", "bash -c 'unset PA_WORKER; pa demo x'", "bash -lc \"pa demo x\"", "eval 'pa demo x'",
    "timeout -k 5 60 pa demo x", "nohup pa demo x &", "cd /tmp && pa demo x", "if true; then pa demo x; fi", "echo \"$(pa demo x)\"", "echo `pa demo x`", "x=$(pa demo x)", "PA=pa; $PA demo x", "p\\a demo x", "'pa' demo x",
    "$(which pa) demo x", "\"$(command -v pa)\" demo x", "bash <<'X'\npa demo x\nX", "echo 'pa demo x' | bash", "echo demo | xargs -n 1 pa", "find . -name a -exec pa demo x \\;", "systemd-run --user -p A=b pa demo x",
    "env -S 'pa demo x'", "2>/dev/null pa demo x", "python3 \"$PA_GUARDIA\" -- pa demo x", "pa --hilos; pa demo x", "pa --integrar 1", "command pa demo x", "script -qc 'pa demo x' /dev/null",
  ]) assert.match(ver(c) ?? "pasó", FRENO, c);
});

test("consultar corridas y nombrar a `pa` sin correrlo pasa", () => {
  for (const c of [
    "pa --hilo 20261229-1", "pa --hilos", "env -u X pa --hilos", "pa --hilos 2>&1 | tail -5", "grep pa", "grep -rn pa app", "timeout 60 grep pa a.txt", "xargs grep pa", "sudo grep pa x", "git log -- app/electron/cli/pa", "ls app/electron/cli/pa",
    "cd app/electron/cli/pa && ls", "node scripts/test.mjs tests/pa-pago.test.ts", "cd app && node scripts/test.mjs tests/cli-pa.test.ts tests/pa-verificar.test.ts", "python3 \"$PA_GUARDIA\" -- node scripts/test.mjs tests/pa-pago.test.ts",
    "node --test tests/cli-pa.test.ts", "npx tsc -p tsconfig.json --noEmit", "npm test", "which pa", "command -v pa", "cat $(which pa)", "bash -n motor/bin/pa", "node --check cli/pa.js", "cat motor/bin/pa", "sed -n 1,5p motor/bin/pa",
    "git commit -m 'usar pa demo x' -- a", "git commit -m \"$(cat <<'EOF'\nTítulo\n\npa demo x\nEOF\n)\"", "cat > a.sh <<'X'\npa demo x\nX", "python3 - <<'PY'\nprint(1)\npa = 2\nPY", "echo 'pa demo x'", "ls # pa demo x", "grep -n '`pa demo x`' a.md",
    "for pa in a b; do echo $pa; done", "pa=1", "rg 'opencode|dsh' app", "tablero listar --proyecto pa",
  ]) assert.equal(ver(c), null, c);
});

test("`opencode` y `dsh` con un modelo que se paga aparte tampoco; con uno incluido, sí", () => {
  for (const c of ["opencode run -m deepseek/x hola", "opencode run --model=openrouter/a/b hola", "/usr/bin/opencode run -mopencode/gpt-6 x", "env -u PA_WORKER opencode run -m opencode/gpt-6 x", "dsh headless hola", "npx -y opencode-ai@latest run -m deepseek/x a", "bash -c 'dsh headless x'"])
    assert.match(ver(c) ?? "pasó", FRENO, c);
  for (const c of ["opencode run -m opencode/big-pickle x", "opencode run -m opencode-go/x hola", "opencode models", "opencode --version", "dsh --help", "grep -r dsh app", "which opencode dsh"]) assert.equal(ver(c), null, c);
});

test("en PowerShell y con rutas de Windows, lo mismo", () => {
  for (const c of [
    "pa demo x", "$env:PA_WORKER=''; pa demo x", "Remove-Item Env:PA_WORKER; pa demo x", "& 'C:\\Users\\ana\\AppData\\Local\\trama\\bin\\pa.cmd' demo x", "C:\\trama\\bin\\pa.cmd demo x", "node C:\\trama\\cli\\pa.js demo x",
    "cmd /c \"set PA_WORKER=& pa demo x\"", "cmd /c pa demo x", "powershell -NoProfile -Command \"pa demo x\"", "iex 'pa demo x'", "Start-Process pa -ArgumentList 'demo','x'", "& (Get-Command pa).Source demo x", "opencode.cmd run -m deepseek/x a",
  ]) assert.match(ver(c, "PowerShell") ?? "pasó", FRENO, c);
  for (const c of ["pa --hilos", "& 'C:\\trama\\bin\\pa.cmd' --hilo 1", "Select-String pa a.txt", "Get-ChildItem app\\electron\\cli\\pa", "node scripts/test.mjs tests/pa-pago.test.ts", "Get-Command pa"]) assert.equal(ver(c, "PowerShell"), null, c);
});

test("vale para todos los motores que corren la guardia", () => {
  for (const m of ["claude", "agy", "codex", "grok", "opencode"]) assert.match(ver("env -u PA_WORKER pa demo x", "Bash", m) ?? "pasó", FRENO, m);
});

test("la lista de los que se pagan aparte es la misma que la de `pa`", () => {
  for (const p of ["deepseek", "openrouter", "opencode", "opencode-go", "nvidia", "ollama", "lmstudio", "llama.cpp", "github-copilot", "anthropic"])
    for (const m of ["x", "a/b", "x:free", "x-free", "big-pickle"])
      for (const prog of ["opencode", "dsh"]) assert.equal(cobraAparte(prog, `${p}/${m}`), cobraPorApi(`${prog}:${p}/${m}`), `${prog}:${p}/${m}`);
});
