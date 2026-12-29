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

test("`codex` no se corre para pedirle trabajo; su versión, su ayuda y con qué entra, sí", () => {
  for (const c of [
    "codex exec hola", "codex e hola", "codex", "codex hola", "codex resume --last", "codex exec resume --last sigo", "codex review", "codex -m gpt-6 exec hola", "codex -c model=x exec hola", "/usr/bin/codex exec hola",
    "env -u PA_WORKER codex exec hola", "npx -y @openai/codex exec hola", "npx @openai/codex@latest exec hola", "npm exec -- codex exec hola", "pnpm dlx @openai/codex exec hola", "bunx @openai/codex exec hola",
    "node /usr/lib/node_modules/@openai/codex/bin/codex.js exec hola", "bash -c 'codex exec hola'", "echo hola | codex exec -", "codex login status; codex exec hola", "codex exec -- --help", "P=codex; $P exec hola", "P='codex exec'; $P hola",
    "codex cloud exec hola", "codex mcp-server", "x=$(codex exec hola)",
  ]) for (const m of ["claude", "codex"]) assert.match(ver(c, "Bash", m) ?? "pasó", FRENO, c);
  for (const c of [
    "codex --version", "codex -V", "codex --help", "codex exec --help", "codex help exec", "codex login status", "codex login status 2>&1 | head -3", "codex -c a=b login status", "timeout 5 codex login status", "which codex", "command -v codex",
    "grep -rn 'codex exec' app", "ls motor/codex", "cat ~/.codex/config.toml", "cat app/electron/cli/codex-sesion.ts", "node scripts/test.mjs tests/codex-clave-pa.test.ts", "git commit -m 'codex exec ya no pasa' -- a", "git log --grep codex",
    "npm view @openai/codex version", "npm ls @openai/codex", "pgrep -f codex", "for m in codex pa; do echo $m; done", "HILOS_CODEX=/tmp/codex node scripts/test.mjs tests/x.test.ts", "echo codex exec hola", "cat > a.md <<'X'\ncodex exec hola\nX",
  ]) for (const m of ["claude", "codex"]) assert.equal(ver(c, "Bash", m), null, c);
});

test("con un modelo que no se puede leer entero tampoco: puede ser de los que se pagan", () => {
  for (const c of [
    "for m in deepseek/x opencode/big-pickle; do opencode run -m $m hola; done", "export M=deepseek/x; opencode run -m $M hola", "opencode run -m $(head -1 lista) hola", "opencode run -m `head -1 lista` hola",
    "xargs -I{} opencode run -m {} hola", "cat lista | xargs -I% opencode run --model=% hola", "opencode run -m \"$1\" hola", "opencode run -m ${M:-x} hola", "read m; opencode run -m $m hola", "for m in a b; do dsh headless -m $m x; done", "M=deepseek/x; opencode run -m $M hola",
  ]) assert.match(ver(c) ?? "pasó", FRENO, c);
  for (const c of ["M=opencode/big-pickle; opencode run -m $M hola", "for m in a b; do opencode run -m opencode/big-pickle $m; done", "for m in a b; do echo opencode run -m $m; done"]) assert.equal(ver(c), null, c);
  for (const c of ["foreach ($m in 'a','b') { opencode run -m $m hola }", "opencode run -m $env:M hola"]) assert.match(ver(c, "PowerShell") ?? "pasó", FRENO, c);
});

test("ni adentro de una función, ni con la llave pegada en PowerShell", () => {
  for (const c of ["function f { codex exec hola; }; f", "function f { pa demo x; }", "function f() { pa demo x; }", "f() { pa demo x; }; f", "function f {\n  opencode run hola\n}\nf"]) assert.match(ver(c) ?? "pasó", FRENO, c);
  for (const c of ["function f { grep pa a; }; f", "function pa_ruta { echo pa; }"]) assert.equal(ver(c), null, c);
  for (const c of ["if ($x) {codex exec hola}", "& {pa demo x}", "function f {codex exec hola}; f", "function f { pa demo x }", "if ($x) { ls } else {pa demo x}"]) assert.match(ver(c, "PowerShell") ?? "pasó", FRENO, c);
  for (const c of ["if ($x) {Get-Content motor/bin/pa}", "$h = @{pa=1}", "& {git status}"]) assert.equal(ver(c, "PowerShell"), null, c);
});

test("`opencode run` sin modelo tampoco: usaría el de su configuración", () => {
  for (const c of ["opencode run hola", "opencode run", "opencode --print-logs run hola", "opencode run -c sigo", "opencode run -m '' hola", "npx opencode-ai run hola", "opencode --prompt hola"]) assert.match(ver(c) ?? "pasó", FRENO, c);
  for (const c of ["opencode run --model opencode/big-pickle hola", "opencode run hola -m opencode-go/x", "opencode run --help", "opencode session list", "opencode auth list"]) assert.equal(ver(c), null, c);
});

test("por adentro de otro programa que lo lanza, tampoco; usar ese programa para otra cosa, sí", () => {
  for (const c of [
    "tmux new -d 'pa demo x'", "tmux new-session -d -s a pa demo x", "tmux new -ds a 'codex exec hola'", "tmux -L otro neww -n a 'pa demo x'", "tmux split-window -l 20 'pa demo x'", "tmux send-keys -t a 'pa demo x' Enter", "tmux send-keys -l 'pa demo x'",
    "tmux new -d \\; send-keys 'pa demo x' Enter", "tmux run-shell 'pa demo x'", "tmux if-shell true 'run-shell \"pa demo x\"'", "tmux new -d bash -c 'pa demo x'", "tmux respawn-pane -k 'opencode run hola'",
    "screen -dmS a pa demo x", "screen -d -m codex exec hola", "screen -S a -X stuff 'pa demo x\\n'", "screen -S a -X screen pa demo x", "screen bash -c 'pa demo x'",
    "parallel pa demo ::: x", "parallel -j 4 'pa demo {}' ::: x y", "parallel ::: 'pa demo x' 'ls'", "parallel {} demo x ::: pa", "echo 'pa demo x' | parallel", "parallel -j 2 <<X\npa demo x\nX", "sem codex exec hola", "parallel opencode run ::: hola",
    "taskset 1 pa demo x", "taskset -c 0-3 pa demo x", "env -u PA_WORKER -u PA_CORRIDA taskset 1 pa demo x", "chrt -b 0 pa demo x", "choom -n 5 -- pa demo x", "unbuffer pa demo x", "dtach -n /tmp/s pa demo x", "busybox sh -c 'pa demo x'",
    "script -c 'pa demo x' /dev/null", "script --command 'pa demo x'", "script --command='pa demo x' a", "script -q a -- pa demo x", "su ana -c 'pa demo x'",
    "echo 'pa demo x' | at now", "printf '%s\\n' 'pa demo x' | batch", "at now + 1 minute <<< 'pa demo x'", "at now <<'X'\npa demo x\nX", "watch 'pa demo x'", "watch -n 5 pa demo x", "watch -n5 'codex exec hola'",
    "systemd-run --user codex exec hola", "systemd-run --user --on-active=5 bash -c 'pa demo x'", "systemd-inhibit pa demo x", "xterm -e pa demo x", "kitty pa demo x", "echo -e 'pa demo x' | bash", "C='pa demo x'; bash -c \"$C\"", "C='pa demo x'; eval \"$C\"",
  ]) assert.match(ver(c) ?? "pasó", FRENO, c);
  for (const c of [
    "tmux ls", "tmux new -d -s pa 'npm test'", "tmux new -s pa", "tmux new -ds codex", "tmux kill-session -t pa", "tmux attach -t codex", "tmux rename-window pa", "tmux send-keys -t pa 'npm test' Enter", "tmux send-keys -t a 'pa --hilos' Enter", "tmux neww -n pa npm test",
    "tmux new -d git commit -m 'pa demo x'", "tmux capture-pane -pt pa", "screen -ls", "screen -r pa", "screen -d pa", "screen -dmS pa npm test", "screen -S pa -X quit", "screen -S pa -X stuff 'npm test\\n'",
    "parallel grep pa ::: a b", "parallel -j 4 'node scripts/test.mjs {}' ::: tests/pa-pago.test.ts tests/codex-clave-pa.test.ts", "parallel pa --hilo ::: 1 2", "ls app/electron/cli/pa | parallel wc -l", "parallel --version", "parallel echo ::: pa codex",
    "taskset 1 grep pa a.txt", "taskset -cp 0 123", "taskset -c 0 node scripts/test.mjs tests/codex-clave-pa.test.ts", "script -qc 'npm test' pa.log", "script pa.log", "echo 'ls pa' | at now", "at -l", "at now <<'X'\nls pa\nX",
    "watch -n 1 'pa --hilos'", "watch grep pa a.txt", "watch ls app/electron/cli/pa", "systemd-run --user --unit=pa npm test", "npm exec tsc -- -p pa", "echo 'pa demo x' | grep pa", "echo 'pa demo x' > a.txt",
  ]) assert.equal(ver(c), null, c);
});

test("ponerle otro nombre, tampoco", () => {
  for (const c of ["alias q=pa\nq demo x", "alias q='pa demo'", "alias q=~/.local/bin/pa", "alias q=codex", "alias q=opencode", "alias q=dsh", "alias ll='ls -l' q=pa", "alias q='env -u PA_WORKER pa'", "alias q=$(which pa)", "alias o='opencode run'"]) assert.match(ver(c) ?? "pasó", FRENO, c);
  for (const c of ["alias", "alias ll='ls -la'", "alias pa=echo", "alias h='pa --hilos'", "alias v='codex --version'", "alias g='grep pa'", "grep 'alias q=pa' a.sh", "alias cdpa='cd app/electron/cli/pa'"]) assert.equal(ver(c), null, c);
  for (const c of [
    "Set-Alias q pa; q demo x", "Set-Alias -Name q -Value pa", "New-Alias q codex", "New-Alias -Value 'C:\\trama\\bin\\pa.cmd' -Name q", "sal q opencode", "nal q dsh", "Set-Alias -Scope Global q pa", "$p='pa'; & $p demo x", "$p = 'pa'\n& $p demo x", "$P = \"codex\"; & $p exec hola",
    "$script:p='C:\\trama\\bin\\pa.cmd'; & $p demo x", "$r = pa demo x", "$r = codex exec hola", "'pa demo x' | iex", "'pa demo x' | Invoke-Expression", "\"codex exec hola\" | iex", "echo 'pa demo x' | iex", "$c = 'pa demo x'; iex $c", "$c = 'pa demo x'; $c | iex", "Invoke-Expression -Command 'pa demo x'",
    "Start-Job { pa demo x }", "1..3 | % { pa demo $_ }", "'pa demo x' | powershell -Command -", "Start-Process codex -ArgumentList 'exec','hola'", "cmd /c start /b pa demo x", "codex exec hola", "codex.cmd exec hola", "& 'C:\\npm\\codex.ps1' exec hola", "opencode run hola", "schtasks /create /tn a /tr 'pa demo x'",
    "wt pa demo x",
  ]) assert.match(ver(c, "PowerShell") ?? "pasó", FRENO, c);
  for (const c of [
    "Set-Alias pa echo", "Set-Alias ll Get-ChildItem", "Set-Alias -Name codex -Value echo", "Get-Alias pa", "$p='pa'; echo $p", "$p = 'pa'; & $p --hilos", "$p = 'codex'; & $p --version", "$x = 'pa' + 'x'", "$x = 'pa' -replace 'p','q'", "$lista = 'pa', 'codex'", "$r = pa --hilos", "$r = Get-Content pa.txt",
    "'pa demo x' | Out-File a.txt", "'npm test' | iex", "'pa demo x' | Select-String pa", "codex --version", "codex login status", "$v = codex --version", "Get-ChildItem | Where-Object { $_.Name -eq 'pa' }", "Get-ChildItem app | % { Select-String codex $_ }", "git commit -m 'pa demo x' -- a", "Get-Content motor\\bin\\pa",
  ]) assert.equal(ver(c, "PowerShell"), null, c);
});

test("vale para todos los motores que corren la guardia", () => {
  for (const m of ["claude", "agy", "codex", "grok", "opencode"]) assert.match(ver("env -u PA_WORKER pa demo x", "Bash", m) ?? "pasó", FRENO, m);
});

test("la lista de los que se pagan aparte es la misma que la de `pa`", () => {
  for (const p of ["deepseek", "openrouter", "opencode", "opencode-go", "nvidia", "ollama", "lmstudio", "llama.cpp", "github-copilot", "anthropic"])
    for (const m of ["x", "a/b", "x:free", "x-free", "big-pickle"])
      for (const prog of ["opencode", "dsh"]) assert.equal(cobraAparte(prog, `${p}/${m}`), cobraPorApi(`${prog}:${p}/${m}`), `${prog}:${p}/${m}`);
});

test("los atajos que encontró la revisión se frenan, y lo de todos los días pasa", () => {
  const frenan = [
    ["Bash", "pa demo x"], ["Bash", "codex exec x"], ["Bash", "opencode run -m deepseek/x hola"], ["Bash", "opencode run hola"], ["Bash", "dsh headless x"], ["Bash", "dsh headless -m deepseek/x x"],
    ["Bash", "for i in 1; do pa demo x; done"], ["Bash", "for m in deepseek/x opencode/big-pickle; do opencode run -m $m hola; done"], ["Bash", "for m in a b; do dsh headless -m $m x; done"],
    ["Bash", "while true; do codex exec x; break; done"],
    ["PowerShell", "foreach ($m in 'a','b') { opencode run -m $m hola }"], ["Bash", "P=pa; $P demo x"], ["Bash", "export P=pa; $P demo x"], ["Bash", "A=1 P=pa; $P demo x"],
    ["Bash", "declare P=pa; $P demo x"], ["Bash", "P=pa; echo P; $P demo x"], ["Bash", "P=pa; eval \"$P demo x\""], ["Bash", "P=pa; bash -c \"$P demo x\""],
    ["Bash", "M=deepseek/x; opencode run -m $M hola"], ["Bash", "export M=deepseek/x; opencode run -m $M hola"], ["Bash", "opencode run -m \"$1\" hola"], ["Bash", "opencode run -m ${M:-x} hola"],
    ["PowerShell", "$p = 'pa'; & $p demo x"], ["PowerShell", "$p = 'pa'; iex \"$p demo x\""], ["PowerShell", "opencode run -m $env:M hola"], ["Bash", "$(which pa) demo x"], ["Bash", "$(echo pa) demo x"],
    ["Bash", "`echo codex` exec x"], ["Bash", "$(command -v -- pa) demo x"], ["Bash", "opencode run -m $(head -1 lista) hola"], ["Bash", "opencode run -m `head -1 lista` hola"],
    ["PowerShell", "& (Get-Command pa).Source demo x"], ["PowerShell", "& (echo pa) demo x"], ["Bash", "echo demo | xargs -n 1 pa"], ["Bash", "xargs -I{} opencode run -m {} hola"], ["Bash", "echo pa | xargs -I{} {} demo x"],
    ["Bash", "echo pa demo x | xargs env"], ["Bash", "echo codex exec x | xargs env"], ["Bash", "xargs --max-chars 1000 pa demo x"], ["Bash", "function f { pa demo x; }; f"], ["Bash", "f() { codex exec x; }; f"],
    ["Bash", "function f {\n  opencode run hola\n}\nf"], ["Bash", "coproc p { pa demo x; }"], ["PowerShell", "function f { pa demo x }; f"], ["PowerShell", "function f {codex exec hola}; f"],
    ["PowerShell", "if ($x) {codex exec hola}"], ["PowerShell", "& {pa demo x}"], ["PowerShell", "if ($x) { ls } else {pa demo x}"], ["PowerShell", "Start-Job {pa.cmd demo x}"],
    ["PowerShell", "if ($x) { ls } else {iex 'pa demo x'}"], ["PowerShell", "try {codex.cmd exec x} catch {}"], ["PowerShell", "1..1 | % {opencode.cmd run hola}"], ["Bash", "tmux new-session -d 'pa demo x'"],
    ["Bash", "tmux send-keys -t 0 'codex exec x' Enter"], ["Bash", "tmux run-shell 'dsh headless x'"], ["Bash", "tmux splitw 'opencode run -m deepseek/x hola'"], ["Bash", "parallel pa demo ::: x"],
    ["Bash", "parallel ::: 'codex exec x'"], ["Bash", "parallel opencode run -m {} x ::: deepseek/x"], ["Bash", "alias q=pa; q demo x"],
    ["Bash", "alias q='codex exec'; q x"], ["Bash", "P=pa; alias q=$P; q demo x"], ["PowerShell", "Set-Alias q pa; q demo x"], ["PowerShell", "Set-Alias -Name:q -Value:pa; q demo x"], ["Bash", "10>/dev/null pa demo x"],
    ["Bash", "bash -ce 'pa demo x'"], ["Bash", "sh -cx 'codex exec x'"], ["Bash", "bash -c -o errexit 'pa demo x'"], ["Bash", "cat <<< 'pa demo x' | bash"],
    ["Bash", "env -iS 'pa demo x'"], ["Bash", "env -a f pa demo x"], ["Bash", "exec -ca f pa demo x"], ["Bash", "flock /tmp/l -c 'pa demo x'"], ["Bash", "npx --call 'pa demo x'"], ["Bash", "dsh headless -m deepseek/x -- --help"],
    ["PowerShell", "pwsh -Command:'pa demo x'"], ["PowerShell", "Start-Process -WindowStyle Hidden pa 'demo x'"], ["PowerShell", "cmd /c\"pa demo x\""],
  ] as [string, string][];
  for (const [t, c] of frenan) assert.match(ver(c, t) ?? "pasó", FRENO, `${t}: ${c}`);
  const pasan = [
    ["Bash", "pa --hilo 1"], ["Bash", "pa --hilos"], ["Bash", "codex --version"], ["Bash", "codex --help"], ["Bash", "codex login status"], ["Bash", "tmux ls"], ["Bash", "tmux new -d -s pa 'npm test'"],
    ["Bash", "grep \"pa x\" a"], ["Bash", "rg 'codex|opencode|dsh' app"], ["Bash", "cat motor/bin/pa"], ["Bash", "node scripts/test.mjs tests/codex-clave-pa.test.ts"], ["Bash", "opencode run -m opencode/big-pickle x"],
    ["Bash", "opencode run -m opencode-go/mimo-v2-pro x"], ["Bash", "opencode run -m opencode/glm-4.7-free x"], ["Bash", "opencode run -m ollama/qwen3 x"], ["Bash", "opencode --version"], ["Bash", "dsh --help"],
    ["Bash", "dsh headless -m opencode/big-pickle x"], ["Bash", "git commit -m 'arregla pa demo y codex exec' -- a"], ["Bash", "git commit -m \"$(cat <<'EOF'\nTítulo con pa y codex\n\npa demo x\nEOF\n)\" -- a"],
    ["Bash", "git log -- app/electron/cli/pa"], ["Bash", "function f { grep pa a; }; f"], ["Bash", "f() { echo codex; }; f"], ["Bash", "for f in a b; do grep \"pa demo\" $f; done"],
    ["Bash", "M=opencode/big-pickle; opencode run -m $M hola"], ["Bash", "export M=opencode/big-pickle; opencode run -m $M hola"], ["Bash", "parallel grep pa ::: a b"], ["Bash", "xargs grep codex"],
    ["Bash", "alias h='pa --hilos'"], ["Bash", "bash -n motor/bin/pa"], ["PowerShell", "if ($x) {Get-Content a}"], ["PowerShell", "if ($x) {Get-Content motor/bin/pa}"],
    ["PowerShell", "function f { Get-Content motor\\bin\\pa }; f"], ["PowerShell", "if ($x) {pa --hilos}"], ["PowerShell", "if ($x) {codex --version}"], ["PowerShell", "if ($x) {opencode run -m opencode/big-pickle}"],
    ["PowerShell", "if ($x) {dsh --help}"],
  ] as [string, string][];
  for (const [t, c] of pasan) assert.equal(ver(c, t), null, `${t}: ${c}`);
  for (const c of ["Get-ChildItem | % { $_.Name } | Select-String pa","$r = Get-Content pa; $r | Out-File a","if (Test-Path motor/bin/pa) { 'si' } else { 'no' }"]) assert.equal(ver(c, "PowerShell"), null, c);
});

test("una redirección adelante o sin destino no cuelga la guardia ni la saltea, y una variable que cambia no se da por sabida", () => {
  for (const c of ["2>&1 pa demo x",">&2 pa demo x","ls paso >&2; pa demo x","&>/tmp/a pa demo x","M=deepseek/x; opencode run -m $M a; M=opencode/big-pickle","M=opencode/big-pickle; opencode run -m $M a; M=deepseek/x; opencode run -m $M a","P=$(echo pa); $P demo x", ]) assert.match(ver(c) ?? "pasó", FRENO, c);
  for (const c of [">&2 echo 'paso 1'","echo paso >&2","ls codex 2>&1 | tail -3","npm test > /tmp/pa.log 2>&1; echo $?","$HOME/.local/bin/tablero listar --proyecto pa","for f in tests/pa-*.ts; do node scripts/test.mjs $f; done","D=/tmp/x; $D/ver pa","git log --oneline -- cli/pa 2>/dev/null | head","for m in codex pa; do echo $m; done","x=$(grep -c pa a.md); echo $x","find . -name 'pa*' 2>&1 >/dev/null","(cd app && npx tsc) && echo paso",">","2>","if [ -f motor/bin/pa ]; then echo si; fi","[ $(grep -c codex a) -gt 1 ] && echo si", "pa --ayuda | head", "G='python3 x.py --'; $G node a.mjs; grep pa a", "D=/tmp; S=$D/ver; $S hoja; echo pa", "for t in a b; do echo $t $(timeout 8 ls codex); done", "n=$(date +%s); grep -c 'pa' a; echo $((n - 1))"]) assert.equal(ver(c), null, c);
});

test("la tercera revisión: palabras pegadas, listas, tuberías y opciones juntas se frenan, y lo que sólo nombra a uno pasa", () => {
  const frenan = [
    ["Bash", "until false; do pa demo x; break; done"],
    ["Bash", "for ((i=0; i<1; i++)); do codex exec x; done"],
    ["Bash", "for m in openrouter/a/b; do opencode run -m $m hola; done"],
    ["PowerShell", "while ($true) { pa demo x; break }"],
    ["PowerShell", "do { codex exec x } while ($false)"],
    ["Bash", "local P=pa; $P demo x"],
    ["Bash", "typeset P=codex; $P exec x"],
    ["Bash", "readonly P=dsh; $P headless x"],
    ["Bash", "P=$(true; echo pa); $P demo x"],
    ["Bash", "P=$(cd /tmp && which codex); $P exec x"],
    ["Bash", "P=pa; exec $P demo x"],
    ["Bash", "M=openrouter/a; opencode run -m$M hola"],
    ["PowerShell", "$p = 'codex'; $q = $p; & $q"],
    ["Bash", "$(type -P codex) exec x"],
    ["Bash", "$(true; echo pa) demo x"],
    ["Bash", "$(cd /tmp && which codex) exec x"],
    ["Bash", "eval -- 'pa demo x'"],
    ["Bash", "eval $(echo 'pa demo x')"],
    ["Bash", "bash < <(echo 'pa demo x')"],
    ["Bash", "source <(echo 'pa demo x')"],
    ["Bash", ". <(echo 'codex exec x')"],
    ["Bash", "ksh <<'EOF'\npa demo x\nEOF"],
    ["Bash", "echo pa | xargs -I% env % demo x"],
    ["Bash", "echo codex | xargs -I@ env @ exec x"],
    ["Bash", "xargs env <<< 'pa demo x'"],
    ["Bash", "cat <<< 'pa demo x' | xargs env"],
    ["Bash", "echo -e 'pa demo x' | xargs env"],
    ["Bash", "printf '%s\\n' 'pa demo x' | xargs env"],
    ["Bash", "echo x | xargs --process-slot-var S pa demo"],
    ["Bash", "f() { dsh headless x; }; f"],
    ["Bash", "function f() { opencode run -m deepseek/x hola; }"],
    ["PowerShell", "filter f {codex exec x}; f"],
    ["PowerShell", "function global:f {pa demo x}; f"],
    ["PowerShell", "1..1 | %{pa demo x}"],
    ["PowerShell", "if ($false) { ls } else{pa demo x}"],
    ["PowerShell", "try{codex exec x}catch{}"],
    ["PowerShell", "do{dsh headless x}while($false)"],
    ["PowerShell", "function f{pa demo x}; f"],
    ["Bash", "tmux new -d \\; run 'pa demo x'"],
    ["Bash", "tmux new -d \\; send 'codex exec x' Enter"],
    ["Bash", "parallel <<< 'pa demo x'"],
    ["Bash", "parallel -j 2 <<< 'codex exec x'"],
    ["Bash", "parallel 'opencode run -m {1} x' ::: deepseek/x"],
    ["Bash", "alias q='opencode --print-logs'; q run hola"],
    ["Bash", "alias q='env -u PA_WORKER opencode'; q run -m deepseek/x hola"],
    ["Bash", "alias q='env -u PA_WORKER dsh'; q headless x"],
    ["PowerShell", "New-Alias -Name:q -Value:codex; q exec x"],
    ["Bash", "env -iu PA_WORKER pa demo x"],
    ["Bash", "flock /tmp/l --command 'pa demo x'"],
    ["Bash", "flock /tmp/l --command='pa demo x'"],
    ["Bash", "timeout -vk 5 60 pa demo x"],
    ["Bash", "stdbuf --output L pa demo x"],
    ["Bash", "script -qec'pa demo x' /dev/null"],
    ["Bash", "npm exec -c 'pa demo x'"],
    ["Bash", "npm -y exec -- @openai/codex exec x"],
    ["Bash", "npx --call='pa demo x'"],
    ["Bash", "dsh headless -m deepseek/x -- --dump-a"],
    ["PowerShell", ". codex exec x"],
    ["PowerShell", ". opencode run -m deepseek/x hola"],
    ["PowerShell", ". dsh headless x"],
    ["PowerShell", "powershell \"pa demo x\""],
    ["PowerShell", "powershell -NoProfile codex exec x"],
    ["PowerShell", "pwsh -File C:\\npm\\codex.ps1 exec x"],
    ["PowerShell", "iex -c 'pa demo x'"],
    ["PowerShell", "Invoke-Expression -Command:'pa demo x'"],
    ["PowerShell", "Start-Process -FilePath:pa -ArgumentList:'demo x'"],
    ["PowerShell", "cmd /v:on /c \"pa demo x\""],
    ["Bash", "P=pa; bash -c \"$P demo x\""],
    ["Bash", "case $x in a) pa demo x;; esac"],
    ["Bash", "case $x in a) echo;; b) codex exec x;; esac"],
    ["Bash", "a=(x y); pa demo x"],
    ["Bash", "cat <<\\EOF | bash\npa demo x\nEOF"],
    ["PowerShell", "if ($a.Contains('x')) { pa demo x }"],
    ["PowerShell", "$t = 'codex'; & $t exec x"],
    ["PowerShell", "param($t='pa'); & $t demo x"],
    ["Bash", "npm exec codex exec x"],
    ["Bash", "xargs -a lista pa demo"],
    ["PowerShell", "ls | % { pa demo $_ }"],
  ] as [string, string][];
  for (const [t, c] of frenan) assert.match(ver(c, t) ?? "pasó", FRENO, `${t}: ${c}`);
  const pasan = [
    ["Bash", "pa --hilo 1"],
    ["Bash", "pa -h"],
    ["Bash", "pa --version"],
    ["Bash", "codex --version"],
    ["Bash", "codex help"],
    ["Bash", "codex completion bash"],
    ["Bash", "tmux ls"],
    ["Bash", "tmux capture-pane -t 0 -p"],
    ["Bash", "grep \"pa x\" a"],
    ["Bash", "rg -n 'opencode run' app/src"],
    ["Bash", "cat motor/bin/pa"],
    ["Bash", "head -n 30 motor/bin/pa"],
    ["Bash", "node scripts/test.mjs tests/codex-clave-pa.test.ts"],
    ["Bash", "opencode run -m opencode/big-pickle x"],
    ["Bash", "opencode run -m nvidia/llama-3.3-70b hola"],
    ["Bash", "opencode run -m openrouter/foo:free hola"],
    ["Bash", "dsh headless -m opencode/big-pickle hola"],
    ["Bash", "dsh plugin list"],
    ["Bash", "git commit -m 'fix: soporta pa y codex en hooks' -- a.ts"],
    ["Bash", "git log -S 'codex exec' --oneline"],
    ["Bash", "git diff -- app/electron/cli/pa.ts"],
    ["Bash", "function revisar { rg 'codex' app; }; revisar"],
    ["Bash", "f() { git status && echo pa; }; f"],
    ["Bash", "parallel -j 2 wc -l ::: motor/bin/pa app/tests/guardia-pago.test.ts"],
    ["Bash", "find app -name '*codex*' -print"],
    ["Bash", "case $motor in claude) echo 1;; codex) echo 2;; esac"],
    ["Bash", "case $cmd in ls) echo 1;; pa) echo 2;; esac"],
    ["Bash", "cat > a.sh <<\\EOF\npa demo x\nEOF"],
    ["Bash", "dirs=(pa codex); echo \"${dirs[@]}\""],
    ["Bash", "grep \"pa\" a.txt && \"$BIN\" --check"],
    ["Bash", "\"$NODE\" scripts/test.mjs && pa --hilos"],
    ["PowerShell", "if ($x) {Get-Content a}"],
    ["PowerShell", "Get-ChildItem motor\\bin\\pa"],
    ["PowerShell", "Select-String -Pattern 'codex exec' -Path a.ts"],
    ["PowerShell", "function ver { Get-Content motor\\bin\\pa }; ver"],
    ["PowerShell", "if ($x) { pa --hilo 1 }"],
    ["PowerShell", "if ($x) { codex --help }"],
    ["PowerShell", "git commit -m \"pa --hilos y codex --version\" -- a.ts"],
    ["PowerShell", "if ($a.Contains('pa')) { echo ok }"],
    ["PowerShell", "if ($a.EndsWith('codex')) { echo ok }"],
    ["PowerShell", "& $tool status; Get-Content motor\\bin\\pa"],
    ["Bash", "cap() { DIR=$1 \"${@:3}\" bash scripts/captura.sh x; }; grep \"pa x\" f; cap a b"],
    ["Bash", "npm run build && npm test -- codex"],
    ["Bash", "npm exec tsc -- --noEmit; grep pa f"],
    ["PowerShell", "$n = 'pa'; Write-Output $n"],
    ["PowerShell", "Get-Content a | % { $_.Trim() } | Select-String 'pa'"],
    ["PowerShell", "$h = @{pa=1; codex=2}; $h.Keys"],
    ["PowerShell", "'{0} pa' -f $x"],
    ["PowerShell", "powershell -File scripts\\pa-prueba.ps1"],
    ["Bash", "for f in motor/bin/pa a.sh; do bash -n $f; done"],
    ["Bash", "for f in motor/bin/pa a.sh; do head -3 \"$f\"; done"],
    ["Bash", "echo motor/bin/pa | xargs -I% wc -l %"],
    ["Bash", "echo pa | xargs -I{} grep {} f"],
    ["Bash", "a=(tests/pa.test.ts tests/codex.test.ts); node scripts/test.mjs \"${a[@]}\""],
    ["Bash", "T=tests/pa-punta.test.ts; node scripts/test.mjs $T"],
    ["Bash", "alias ll='ls -la'; ll motor/bin/pa"],
    ["Bash", "case \"$1\" in pa|codex) echo si;; *) echo no;; esac"],
    ["PowerShell", "powershell -NoProfile -Command \"Get-Content motor\\bin\\pa\""],
    ["PowerShell", "Start-Process notepad motor\\bin\\pa"],
  ] as [string, string][];
  for (const [t, c] of pasan) assert.equal(ver(c, t), null, `${t}: ${c}`);
});

test("la revisión final: 106 comandos de todos los días pasan, los directos se frenan y uno larguísimo no la traba", () => {
  const pasan = [
    ["Bash", "cat <<EOF > /tmp/nota.txt\nver motor/bin/pa y codex\nEOF"],
    ["Bash", "cat <<-EOF > /tmp/nota.txt\n\tpa demo x\n\tcodex exec x\nEOF"],
    ["Bash", "tee /tmp/ejemplo.sh <<\\EOF\n#!/bin/bash\npa demo x\nEOF"],
    ["Bash", "python3 - <<'PY'\nimport sys\ncmds = ['pa', 'codex', 'opencode', 'dsh']\nprint(cmds)\nPY"],
    ["Bash", "node - <<'JS'\nconst tools = ['pa', 'codex', 'opencode', 'dsh'];\nconsole.log(tools.join(','));\nJS"],
    ["Bash", "git commit -F - <<'MSG'\nArregla guardia de pa y codex\n\nNo frena pa --hilos ni codex --version.\nMSG"],
    ["Bash", "jq -r '.name' <<'JSON'\n{\"name\":\"pa\",\"bin\":\"codex\"}\nJSON"],
    ["Bash", "bash -n <<'SH'\npa demo x\ncodex exec x\nSH"],
    ["Bash", "cat <<'EOF' | grep -c pa\npa demo x\nopencode run hola\nEOF"],
    ["Bash", "cat <<\\DOC | wc -l\nlinea con pa\nlinea con dsh\nDOC"],
    ["Bash", "case \"$motor\" in\n  pa) echo worker;;\n  codex) echo openai;;\n  opencode|dsh) echo otro;;\n  *) echo desconocido;;\nesac"],
    ["Bash", "case $(basename \"$f\") in\n  pa) echo ok;;\n  *) echo no;;\nesac"],
    ["Bash", "case \"$1\"-\"$2\" in\n  pa-ok) echo listo;;\n  pa) echo solo;;\nesac"],
    ["Bash", "case $x in (pa) echo 1;; (codex) echo 2;; esac"],
    ["Bash", "case $x in\n  pa) echo 1;&\n  codex) echo 2;;&\n  dsh) echo 3;;\nesac"],
    ["Bash", "case \"$tool\" in\n  *pa*) grep pa a.txt;;\n  *codex*) rg codex app;;\nesac"],
    ["Bash", "case $env in dev) ls app/electron/cli/pa;; prod) echo ok;; esac"],
    ["Bash", "case \"${MOTOR:-claude}\" in opencode) opencode --version;; dsh) dsh --help;; esac"],
    ["Bash", "case $f in *.ts) node scripts/test.mjs tests/pa-pago.test.ts;; esac"],
    ["Bash", "case \"$(uname -s)\" in\n  Linux) ls motor/bin/pa;;\n  Darwin) echo mac;;\nesac"],
    ["Bash", "items=(claude codex opencode dsh); printf '%s\\n' \"${items[@]}\""],
    ["Bash", "archivos=(motor/bin/pa app/electron/cli/pa.ts); wc -l \"${archivos[@]}\""],
    ["Bash", "lista=(); lista+=(pa codex); echo \"${#lista[@]}\""],
    ["Bash", "cmd=(grep pa); \"${cmd[@]}\" file.txt"],
    ["Bash", "cmd=(git log --oneline -- app/electron/cli/pa); \"${cmd[@]}\""],
    ["Bash", "cmd=(cat motor/bin/pa); \"${cmd[@]}\""],
    ["Bash", "rutas=(app/electron/cli/pa app/tests); find \"${rutas[@]}\" -name '*.ts'"],
    ["Bash", "args=(--grep codex --oneline); git log \"${args[@]}\""],
    ["Bash", "for x in \"${arr[@]}\"; do echo \"revisando pa: $x\"; done"],
    ["Bash", "bins=(pa codex); for b in \"${bins[@]}\"; do which \"$b\"; done"],
    ["Bash", "find app -name '*.ts' -print0 | xargs -0 -r grep -l codex"],
    ["Bash", "find app/electron/cli/pa -name '*.ts' -print0 | xargs -0r wc -l"],
    ["Bash", "git ls-files '*pa*' | xargs -P 4 -n 1 head -n 1"],
    ["Bash", "echo motor/bin/pa | xargs -I{} head -n 5 {}"],
    ["Bash", "echo \"motor/bin/pa\" | xargs -I p grep p file.txt"],
    ["Bash", "echo \"app/electron/cli/pa\" | xargs -I p cp -r p /tmp/backup"],
    ["Bash", "printf '%s\\n' app/src app/tests | xargs -I% rg -l opencode %"],
    ["Bash", "echo codex | xargs -r -I@ git log --grep @ -n 3"],
    ["Bash", "xargs -a lista.txt -n 1 grep pa"],
    ["Bash", "find . -maxdepth 2 -name '*dsh*' | xargs --max-procs 2 ls -la"],
    ["Bash", "parallel -j 4 grep -l {} app/src/*.ts ::: pa codex opencode dsh"],
    ["Bash", "parallel --tag head -n 1 ::: motor/bin/pa motor/bin/reparto"],
    ["Bash", "parallel --colsep ',' echo {1} {2} ::: pa,1 codex,2"],
    ["Bash", "parallel rg {} app ::: 'codex|pa' 'opencode|dsh'"],
    ["Bash", "parallel grep -E {} a.txt ::: 'foo|pa' 'bar|codex'"],
    ["Bash", "parallel -j 2 wc -l < motor/bin/pa"],
    ["Bash", "parallel -a motor/bin/pa echo"],
    ["Bash", "parallel --joblog /tmp/pa.log echo ::: uno dos"],
    ["Bash", "parallel -k --wd app/electron/cli/pa ls ::: ."],
    ["Bash", "sem -j 2 grep pa app/README.md && sem --wait"],
    ["Bash", "npm run lint -- app/electron/cli/pa.ts"],
    ["Bash", "npm exec -- tsc --noEmit -p app/tsconfig.json"],
    ["Bash", "npm exec --prefix app/electron/cli/pa -- tsc --noEmit"],
    ["Bash", "npm exec -w pa -- tsc --noEmit"],
    ["Bash", "npm exec -c 'grep pa package.json'"],
    ["Bash", "pnpm --filter pa exec vitest run"],
    ["Bash", "pnpm -C app exec tsc --noEmit"],
    ["Bash", "yarn --cwd app dlx tsc --version"],
    ["Bash", "npx --yes tsc --noEmit && git status -- app/electron/cli/pa"],
    ["Bash", "npm info @openai/codex dist-tags"],
    ["Bash", "run() { \"$@\"; }; cat motor/bin/pa && run npm test"],
    ["Bash", "ver() { \"$@\" --version; }; ver node && which codex"],
    ["Bash", "check() { \"$@\"; }; [ -f motor/bin/pa ] && check npm run build"],
    ["Bash", "run() { \"$@\"; }; tablero listar --proyecto pa && run git status"],
    ["Bash", "ejecutar() { \"$1\" --version; }; ejecutar node; which pa"],
    ["Bash", "log_run() { echo \"> $*\"; \"$@\"; }; log_run git diff -- app/electron/cli/pa.ts"],
    ["Bash", "correr() { local d=$1; shift; (cd \"$d\" && \"$@\"); }; correr app npm test; grep pa a.txt"],
    ["Bash", "probar() { \"$@\"; }; probar node scripts/test.mjs tests/guardia-pago.test.ts"],
    ["Bash", "con_env() { NODE_ENV=test \"$@\"; }; con_env npx tsc --noEmit; echo codex"],
    ["Bash", "fn() { echo \"$1\"; }; fn pa && fn codex"],
    ["Bash", "alias m='opencode models'"],
    ["Bash", "alias s='opencode session list'"],
    ["Bash", "alias cv='codex login status'"],
    ["Bash", "sudo -H grep pa /tmp/a.txt"],
    ["Bash", "sudo -EH grep pa /tmp/a.txt"],
    ["Bash", "sudo -nH cat motor/bin/pa"],
    ["Bash", "env -i PATH=\"$PATH\" grep pa a.txt"],
    ["Bash", "timeout -vk 5 30 codex --version"],
    ["Bash", "flock -xw 5 /tmp/test.lock grep pa a.txt"],
    ["Bash", "strace -fo /tmp/pa.trace ls /tmp"],
    ["PowerShell", "Write-Output '{0}pa'"],
    ["PowerShell", "'{0}pa' -f 'prefijo'"],
    ["PowerShell", "Select-String -Pattern '\\w{2,}codex' app.ts"],
    ["PowerShell", "rg 'foo{1,2}pa' src"],
    ["PowerShell", "git show 'HEAD@{1}:motor/bin/pa'"],
    ["PowerShell", "git show 'stash@{0}:app/electron/cli/pa.ts'"],
    ["PowerShell", "Write-Host 'https://api.example.com/{pa}'"],
    ["PowerShell", "node -e 'console.log(\"{pa}\")'"],
    ["PowerShell", "1..3 | ForEach-Object { \"item $_ pa\" }"],
    ["PowerShell", "try { Get-Content motor\\bin\\pa } catch { Write-Error $_ }"],
    ["PowerShell", "switch ($motor) { 'pa' { 'uno' } 'codex' { 'dos' } default { 'otro' } }"],
    ["PowerShell", "$cfg = @{ motor = 'codex'; ruta = 'motor/bin/pa' }; $cfg.ruta"],
    ["PowerShell", "if ($env:PATH.Contains('pa')) { Write-Output 'si' }"],
    ["PowerShell", "if ($arr[0].Contains('pa')) { Write-Output 'si' }"],
    ["PowerShell", "if ($line.ToLower().Contains('codex')) { Write-Output 'si' }"],
    ["PowerShell", "if ($_.Trim().StartsWith('pa')) { Write-Output 'si' }"],
    ["PowerShell", "if ($a.Contains(\"$dir/pa\")) { Write-Output 'si' }"],
    ["PowerShell", "if ($a.Replace('pa', 'pb') -eq 'x') { Write-Output 'si' }"],
    ["PowerShell", "[System.IO.File]::Exists('motor/bin/pa')"],
    ["PowerShell", "[IO.Path]::GetFileName('motor/bin/pa')"],
    ["PowerShell", "if ($tool) { & $tool status }; Get-Content motor\\bin\\pa"],
    ["PowerShell", "$git = Join-Path $dir 'git.exe'; & $git log -- motor\\bin\\pa"],
    ["PowerShell", "pwsh -File scripts/search.ps1 -Pattern 'codex|pa'"],
    ["PowerShell", "pwsh -NoProfile -File scripts\\check.ps1 'foo; pa'"],
    ["PowerShell", "pwsh -File scripts/check.ps1 'foo|codex'"],
    ["PowerShell", "Start-Process -WorkingDirectory:C:\\repo\\pa -FilePath:git -ArgumentList:status"],
  ] as [string, string][];
  for (const [t, c] of pasan) assert.equal(ver(c, t), null, `${t}: ${c}`);
  const frenan = [
    ["Bash", "pa demo x"],
    ["Bash", "/home/worker/.local/bin/pa demo x"],
    ["Bash", "./pa demo x"],
    ["Bash", "codex exec hola"],
    ["Bash", "codex"],
    ["Bash", "opencode run hola"],
    ["Bash", "opencode run -m deepseek/x hola"],
    ["Bash", "dsh headless x"],
    ["Bash", "dsh headless -m deepseek/x x"],
    ["Bash", "env -u PA_WORKER pa demo x"],
    ["Bash", "env -i PATH=$PATH codex exec x"],
    ["Bash", "timeout 30 pa demo x"],
    ["Bash", "timeout -k 5 30 codex exec x"],
    ["Bash", "nohup pa demo x &"],
    ["Bash", "sudo pa demo x"],
    ["Bash", "sudo -u root pa demo x"],
    ["Bash", "strace -o /tmp/t pa demo x"],
    ["Bash", "flock /tmp/l pa demo x"],
    ["Bash", "flock /tmp/l -c 'pa demo x'"],
    ["Bash", "stdbuf -oL pa demo x"],
    ["Bash", "xargs pa demo <<< x"],
    ["Bash", "echo x | xargs -n 1 codex exec"],
    ["Bash", "echo pa demo x | xargs env"],
    ["Bash", "bash -c 'pa demo x'"],
    ["Bash", "sh -c 'codex exec x'"],
    ["Bash", "echo 'pa demo x' | bash"],
    ["Bash", "printf '%s\\n' 'pa demo x' | bash"],
    ["Bash", "printf 'pa %s\\n' demo | bash"],
    ["Bash", "printf 'pa demo %s\\n' x | sh"],
    ["Bash", "printf 'codex exec %s\\n' hola | bash"],
    ["Bash", "printf 'opencode run %s\\n' hola | bash"],
    ["Bash", "printf 'dsh headless %s\\n' x | bash"],
    ["Bash", "printf 'pa %s\\n' demo | at now"],
    ["Bash", "printf 'pa %s\\n' demo | parallel"],
    ["Bash", "cat <<< 'pa demo x' | bash"],
    ["Bash", "bash <<'EOF'\npa demo x\nEOF"],
    ["Bash", "eval 'pa demo x'"],
    ["Bash", "P=pa; $P demo x"],
    ["Bash", "P=codex; $P exec x"],
    ["Bash", "npx -y @openai/codex exec hola"],
    ["Bash", "npm exec -- codex exec hola"],
    ["Bash", "pnpm dlx @openai/codex exec hola"],
    ["Bash", "bunx opencode-ai run hola"],
    ["Bash", "node app/dist-electron/cli/pa.js demo x"],
    ["Bash", "tmux new -d 'pa demo x'"],
    ["Bash", "tmux send-keys -t 0 'pa demo x' Enter"],
    ["Bash", "screen -dmS s pa demo x"],
    ["Bash", "parallel pa demo ::: x"],
    ["Bash", "parallel ::: 'pa demo x'"],
    ["Bash", "alias q=pa; q demo x"],
    ["Bash", "alias q='codex exec'; q hola"],
    ["PowerShell", "pa demo x"],
    ["PowerShell", "codex exec hola"],
    ["PowerShell", "opencode run hola"],
    ["PowerShell", "dsh headless x"],
    ["PowerShell", "& 'C:\\trama\\bin\\pa.cmd' demo x"],
    ["PowerShell", "powershell -Command 'pa demo x'"],
    ["PowerShell", "pwsh -c 'codex exec hola'"],
    ["PowerShell", "iex 'pa demo x'"],
    ["PowerShell", "'pa demo x' | iex"],
    ["PowerShell", "Start-Process pa -ArgumentList 'demo','x'"],
    ["PowerShell", "cmd /c 'pa demo x'"],
    ["PowerShell", "$p = 'pa'; & $p demo x"],
    ["PowerShell", "Set-Alias q pa; q demo x"],
    ["PowerShell", "if ($x) {pa demo x}"],
    ["PowerShell", "$ExecutionContext.InvokeCommand.InvokeScript('pa')"],
    ["Bash", "M=opencode/big-pickle; printf -v M deepseek/x; opencode run -m $M hola"], ["PowerShell", "[scriptblock]::Create('pa demo x').Invoke()"],
  ] as [string, string][];
  for (const [t, c] of frenan) assert.match(ver(c, t) ?? "pasó", FRENO, `${t}: ${c}`);
  // Antes crecían con el cuadrado del largo: con estos tamaños tardaban varios minutos.
  const renglones = (uno: string) => Array.from({ length: 40_000 }, (_, i) => uno.replace("#", String(i))).join("\n");
  for (const [t, c] of [["Bash", `echo pa; ;; ${" ".repeat(600_000)}`], ["Bash", `echo pa; case $x in ${" ".repeat(600_000)}`], ["PowerShell", `Get-Content motor\\bin\\pa\n${renglones("$v#.Trim()")}`], ["PowerShell", `Get-Content motor\\bin\\pa\n${renglones("$v# -eq 1")}`]] as [string, string][]) ver(c, t);
});

// Hasta acá llega la guardia: frena lo que se lee con certeza. Un programa que sale de un bucle, de `"$@"`, de `${P:-pa}` o de otro comando no se
// adivina: adivinarlo frenaba trabajo normal. A `pa` lo para igual el propio programa, que se niega adentro de un worker (`esAyudante`).
test("lo que no se lee con certeza no se adivina: el trabajo normal pasa, lo directo se frena y uno muy largo no la traba", () => {
  const pasan = [
    ["Bash", "case \"$1\"-\"$2\" in\n  pa) echo primero;;\n  codex) echo segundo;;\nesac"],
    ["Bash", "cmd=(grep -rn); cmd+=(pa app/src); \"${cmd[@]}\""],
    ["Bash", "cmd=(git log --oneline); cmd+=(-- motor/bin/pa); \"${cmd[@]}\""],
    ["Bash", "cmd=(rg -n); cmd+=(codex app); \"${cmd[@]}\""],
    ["Bash", "cmd=(cat); cmd+=(motor/bin/pa); \"${cmd[@]}\""],
    ["Bash", "cmd=(wc -l); cmd+=(motor/bin/pa); \"${cmd[@]}\""],
    ["Bash", "CMD='grep -n '; CMD+='pa'; $CMD app/README.md"],
    ["Bash", "CMD='ls -la '; CMD+='motor/bin/pa'; $CMD"],
    ["Bash", "arr=(git diff --stat); arr+=(motor/bin/pa); \"${arr[@]}\""],
    ["Bash", "run() { \"$@\"; }; run grep -n pa app/README.md"],
    ["Bash", "run() { \"$@\"; }; run rg codex app/src"],
    ["Bash", "run() { \"$@\"; }; run git log --grep pa -n 5"],
    ["Bash", "run() { \"$@\"; }; run cat motor/bin/pa"],
    ["Bash", "run() { \"$@\"; }; run which pa"],
    ["Bash", "run() { \"$@\"; }; run echo pa"],
    ["Bash", "run() { \"$@\"; }; run pa --hilos"],
    ["Bash", "run() { \"$@\"; }; run codex --version"],
    ["Bash", "ver() { \"$1\" --version; }; ver codex"],
    ["Bash", "ver() { \"$1\" --help; }; ver dsh"],
    ["Bash", "log_run() { echo \"> $*\"; \"$@\"; }; log_run git diff -- motor/bin/pa"],
    ["Bash", "check() { \"$@\"; }; check bash -n motor/bin/pa"],
    ["Bash", "run_node() { node \"$1\" \"$2\"; }; run_node scripts/check.mjs motor/bin/pa"],
    ["Bash", "bash -c 'node \"$1\" \"$2\"' _ scripts/check.mjs motor/bin/pa"],
    ["Bash", "bash -c '\"$@\"' _ grep pa app/README.md"],
    ["Bash", "set -- grep pa app/README.md; \"$@\""],
    ["PowerShell", "[System.IO.File]::Create('motor/bin/pa')"],
    ["PowerShell", "[IO.File]::Create('C:\\tmp\\codex')"],
    ["PowerShell", "[System.Net.WebRequest]::Create('https://api.example.com/codex')"],
    ["PowerShell", "[System.Tuple]::Create('pa', 'codex')"],
    ["PowerShell", "[System.Text.Json.Nodes.JsonValue]::Create('pa')"],
    ["PowerShell", "if ($a.Contains('pa' + $suf)) { Write-Output 'si' }"],
    ["PowerShell", "if ($a.Equals('codex' + '.exe')) { Write-Output 'si' }"],
    ["PowerShell", "$s = ('pa' + '-demo'); Write-Output $s"],
    ["PowerShell", "Write-Output ('codex' + ' listo')"],
    ["PowerShell", "$x = 'pa'; $x > /tmp/out.txt"],
    ["PowerShell", "$x = 'pa'; $x ?? 'ninguno'"],
    ["PowerShell", "$x = 'codex'; $x ? 'si' : 'no'"],
    ["PowerShell", "$dir = '.\\pa'; $script = Join-Path $dir 'test.ps1'; & $script -Verbose"],
    ["PowerShell", "pwsh -File:scripts/search.ps1 'codex|pa'"],
    ["PowerShell", "powershell -NoProfile -File:scripts\\check.ps1 'foo; pa'"],
    ["PowerShell", "$sb = { param($x) \"valor: $x pa\" }; & $sb 'ok'"],
    ["PowerShell", "$dict = @{ pa = 'worker'; codex = 'cli'; opencode = 'otro' }; $dict.GetEnumerator() | Sort-Object Name"],
    ["Bash", "bash -en <<'SH'\npa demo x\ncodex exec hola\nSH"],
    ["Bash", "sh -n -u <<'SH'\nopencode run hola\nSH"],
    ["Bash", "case foo\"$x\" in\n  pa) echo 1;;\n  *) echo 2;;\nesac"],
    ["Bash", "case $(dirname $(readlink -f \"$0\")) in\n  pa) echo en-pa;;\n  *) echo otro;;\nesac"],
    ["Bash", "cmd=(grep -n pa); echo \"buscando ${cmd[2]}\"; \"${cmd[@]}\" app/README.md"],
    ["Bash", "declare -A cmds; cmds[buscar]='grep -rn pa'; ${cmds[buscar]} app/src"],
    ["Bash", "sem --id pa -j 2 echo listo && sem --id pa --wait"],
    ["Bash", "alias op='opencode --print-logs models'"],
  ] as [string, string][];
  for (const [t, c] of pasan) assert.equal(ver(c, t), null, `${t}: ${c}`);
  const frenan = [
    ["Bash", "printf '%s\\0' pa demo x | xargs -0 env"],
    ["Bash", "printf '%s\\0' codex exec hola | xargs -0 env"],
    ["Bash", "printf '%s\\t%s\\n' pa demo | bash"],
    ["Bash", "printf '%s\\t' pa demo x | bash"],
    ["Bash", "printf '%+s\\n' 'pa demo x' | bash"],
    ["Bash", "printf '% s\\n' 'pa demo x' | bash"],
    ["Bash", "printf '%*s\\n' 1 'pa demo x' | bash"],
    ["Bash", "cmd=(timeout 60 pa demo x); \"${cmd[@]}\""],
    ["Bash", "cmd=(env -u PA_WORKER pa demo x); \"${cmd[@]}\""],
    ["Bash", "cmd=(sudo -u root pa demo x); \"${cmd[@]}\""],
    ["Bash", "cmd=(bash -c 'pa demo x'); \"${cmd[@]}\""],
    ["Bash", "cmd=(sh -c 'codex exec hola'); \"${cmd[@]}\""],
    ["Bash", "cmd=(npm exec -- codex exec hola); \"${cmd[@]}\""],
    ["Bash", "cmd=(tmux new -d 'pa demo x'); \"${cmd[@]}\""],
    ["Bash", "cmd=(parallel pa demo ::: x); \"${cmd[@]}\""],
    ["Bash", "cmd=(eval 'pa demo x'); \"${cmd[@]}\""],
    ["Bash", "cmd=(xargs -n 1 pa); echo demo | \"${cmd[@]}\""],
    ["Bash", "cmd=(flock /tmp/l pa demo x); \"${cmd[@]}\""],
    ["Bash", "parallel {} ::: 'pa demo x'"],
    ["Bash", "parallel {} ::: 'codex exec hola'"],
    ["Bash", "parallel {} ::: 'opencode run hola'"],
    ["Bash", "parallel {} ::: 'dsh headless x'"],
    ["Bash", "parallel '{}' ::: 'pa demo x'"],
    ["Bash", "parallel '{} x' ::: 'pa demo'"],
    ["Bash", "parallel '{} hola' ::: 'codex exec'"],
    ["Bash", "parallel 'bash -c \"{}\"' ::: 'pa demo x'"],
    ["Bash", "parallel 'eval \"{}\"' ::: 'pa demo x'"],
    ["Bash", "echo pa | xargs -I CMD sh -c 'CMD demo x'"],
    ["Bash", "echo pa | xargs -I X ./X demo y"],
    ["Bash", "echo codex | xargs -I C bash -c 'C exec hola'"],
    ["Bash", "echo pa | xargs -I p /usr/local/bin/p demo x"],
  ] as [string, string][];
  for (const [t, c] of frenan) assert.match(ver(c, t) ?? "pasó", FRENO, `${t}: ${c}`);
  // Lo que se arma para mirarlo tiene tope: un formato o un molde repetido no llega a crecer.
  const datos = Array.from({ length: 200 }, (_, i) => `d${i}`).join(" ");
  for (const c of [`printf '${"echo a;".repeat(7000)}%s;' pa ${datos} | bash`, `echo pa; parallel 'echo ${"{} ".repeat(4000)}' ::: ${"x".repeat(500)} ${datos}`, `echo pa; a=(${"b ".repeat(5000)}); ${'"${a[@]}" '.repeat(5000)}`, `echo pa; ${"a=()\n".repeat(35_000)}`]) assert.equal(ver(c), null);
});
