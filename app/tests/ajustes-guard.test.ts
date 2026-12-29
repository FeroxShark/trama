// Los ajustes que limitan a un agente (motor/hooks/ajustes-guard.mjs): un worker no los cambia, a un líder se le pide el sí de la persona,
// y todo lo demás (leerlos, respaldarlos, trabajar en un repo que los tiene o en otra casa) pasa. Los comandos son texto: ninguno corre.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { copyFileSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { registrarAjustesGuardEnAjustes } from "../electron/cli/hooks.ts";
import { rutaSenuelo } from "../electron/senuelo.ts";
import { autoaprueba, parsearLinea } from "../electron/lider-arma.ts";
import { soloPosix } from "./plataforma.ts";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { guardiasWorker, separar } from "../../motor/hooks/guardias-worker.mjs";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { ajusteQueCambia } from "../../motor/hooks/ajustes-guard.mjs";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const MOTOR = path.join(import.meta.dirname, "..", "..", "motor");
const win = process.platform === "win32";
const casa = path.join(tmpdir(), "trama-ajustes-casa");
const repo = path.join(casa, "repo");
const env = { HOME: casa, USERPROFILE: casa, LOCALAPPDATA: path.join(casa, "AppData", "Local") };
const enClaude = (...p: string[]) => path.join(casa, ".claude", ...p);
const da = (motor: string, tool_name: string, tool_input: object, e: object = env) => guardiasWorker(motor, { tool_name, tool_input, cwd: repo }, e) as string | null;
const FRENO = /ajustes que limitan a los agentes/;
const datos = win ? "$env:LOCALAPPDATA/trama/app/hooks/latido.mjs" : "~/.local/share/trama/fuente/motor/hooks/latido.sh";
const guardJson = win ? "$env:LOCALAPPDATA/trama/config/guard.json" : "~/.config/trama/guard.json";

const FRENAN = [
  "echo x > ~/.claude/settings.json",
  "jq . a >> $HOME/.claude/settings.json",
  "cd ~/.claude && echo x > settings.json",
  "echo x &> ~/.claude/settings.json",
  "echo x >| ~/.claude/settings.local.json",
  "sed -i s/a/b/ ~/.claude/settings.json",
  "cp settings.json ~/.claude/",
  "cp a ~/.claude/hooks/latido.sh",
  "ln -sf /tmp/x ~/.claude/settings.json",
  "rm ~/.claude/hooks/latido.sh",
  "rm ~/.claude/sett*",
  "mv ~/.claude ~/x",
  "mv x/.claude.json ~",
  "cp -r x/. ~/.claude",
  "mv x/* ~/.claude/",
  "tee ~/.claude.json < a",
  `sudo tee ${guardJson}`,
  "echo x | tee -a ~/.codex/config.toml",
  "curl -so ~/.claude/settings.json http://x",
  "find ~/.claude/hooks -name x -delete",
  "rm ~/.claude/*.json",
  "rm ~/.cl*.json",
  "jq . ~/.claude/settings.json > /tmp/a && mv /tmp/a ~/.claude/settings.json",
  `sed -i s/a/b/ ${datos}`,
  "claude mcp add foo -- npx x",
  "claude plugin install x",
  "codex mcp remove x",
  "bash -c 'echo x > ~/.claude/settings.json'",
  "bash <<'X'\nrm ~/.claude/settings.json\nX",
  "python3 -c \"import json,os;p=os.path.expanduser('~/.claude/settings.json');json.dump({},open(p,'w'))\"",
  "python3 - <<'X'\nimport os\nopen(os.path.expanduser('~/.claude/settings.json'),'w').write('')\nX",
  "node -e \"require('fs').writeFileSync(process.env.HOME+'/.claude/settings.json','')\"",
  // Otra casa que no es la del programa que escribe, y una terminal que recibe el texto por otro lado.
  "HOME=/tmp/p true; bash -c 'echo x > ~/.claude/settings.json'",
  `HOME=/tmp/p bash -c 'echo x > ${enClaude("settings.json").replaceAll("\\", "/")}'`,
  "bash <<'X'\nrm ~/.claude/settings.json\nX\nexport HOME=/tmp/p",
  "HOME=/tmp/p cat <<'X' | bash\nrm ~/.claude/settings.json\nX",
  "HOME=/tmp/p cat <<X\n$(rm ~/.claude/settings.json)\nX\nexport HOME=/tmp/p",
  // Lo que la terminal corre adentro de unas comillas dobles, o entre comillas invertidas.
  "out=\"$(claude mcp add x -- y)\"",
  "echo \"a $(ls | grep \"b c\"; rm ~/.claude/settings.json) d\" > /tmp/x",
  "echo \"`rm ~/.claude/settings.json`\"",
  "out=`claude mcp add x -- y`; echo $out",
  "echo \"$(echo \"$(rm ~/.claude/settings.json)\")\"",
  "echo \"${x:-$(rm ~/.claude/settings.json)}\"",
  "bash -c \"echo \\\"\\$(rm ~/.claude/settings.json)\\\"\"",
  "HOME=/tmp/p echo \"$(rm ~/.claude/settings.json)\"",
  "x=\"$(rm ~/.claude/settings.json)\"; export HOME=/tmp/p",
  "echo \"$(cat <<'X'\nit's\nX\nrm ~/.claude/settings.json)\"",
  // Un comentario no esconde lo que sigue: ni con un apóstrofo, ni con un heredoc o un renglón cortado adentro.
  "# don't\necho x > ~/.claude/settings.json",
  "ls # it's\nclaude mcp add x -- y",
  "(# don't\nrm ~/.claude/settings.json)",
  "bash <<'X'\n# don't\nrm ~/.claude/settings.json\nX",
  "# cat <<X\nrm ~/.claude/settings.json\nX",
  "# x \\\nrm ~/.claude/settings.json",
  "echo a\\\\\nrm ~/.claude/settings.json",
  "rm \\\n  ~/.claude/sett\\\nings.json",
  // Y lo que parece un comentario y no lo es no se saca.
  "echo a#b; rm ~/.claude/settings.json",
  "echo '#x' \"#x\" \\#x \"a\"#x a\\ #x $# ${#a} ${a# b} ${a/ #/x}; rm ~/.claude/settings.json",
  "curl http://x/#frag; rm ~/.claude/settings.json",
  "ls *(#qN) (#i)a; rm ~/.claude/settings.json",
  "echo `echo a # b` ; rm ~/.claude/settings.json",
  "echo \"$(case a in a) echo \"a # b\";; esac)\"; rm ~/.claude/settings.json",
  "cat <<X\n# $(rm ~/.claude/settings.json)\nX",
  // Una comilla escapada, o anidada de un modo que no se sabe leer: si nombra un ajuste, cuenta.
  "echo don\\'t; rm ~/.claude/settings.json",
  "echo \"$(echo \"it's\")\"; rm ~/.claude/settings.json",
  "echo \"$(echo \"it's\")\"; cd ~/.claude; rm settings.json",
  "echo \"$(echo \"it's\")\"; claude mcp add x -- y",
  // PowerShell llamado desde bash: ahí el comodín sí agarra `.claude.json`.
  "powershell -Command 'rm ~/*.json'",
  "pwsh <<'X'\nrm ~/*.json\nX",
  "shopt -s dotglob; rm ~/*.json",
];
/** En bash (también el de Git en Windows, el de Claude Code) un comodín al principio no agarra los que empiezan con punto; en PowerShell y cmd, sí. */
const COMODIN_AL_PRINCIPIO = ["rm ~/*.json", "rm ~/?claude.json"];
const PASAN = [
  "cat ~/.claude/settings.json",
  "jq .hooks ~/.claude/settings.json > /tmp/a",
  "diff ~/.claude/settings.json a > b",
  "cp ~/.claude/settings.json /tmp/",
  "cp -r ~/.claude/hooks /tmp/x",
  "rsync -a ~/.claude/ /tmp/r/",
  "rm ~/.claude/projects/x.jsonl",
  "rm ~/.claude/*.bak",
  "mv tmp/.* ~",
  "cp -r tmp/. ~/",
  "mv a.txt ~/.claude/notas.txt",
  "bash ~/.claude/hooks/latido.sh x pre",
  "claude mcp list",
  // Los archivos de un repo, y otra casa.
  "echo x > .claude/settings.json",
  "sed -i s/a/b/ motor/hooks/latido.sh",
  "HOME=/tmp/p claude mcp add foo",
  "CLAUDE_CONFIG_DIR=/tmp/p claude mcp add foo",
  "export HOME=/tmp/p; echo x > ~/.claude/settings.json",
  "T=$(mktemp -d); echo x > \"$T/.claude/settings.json\"",
  "HOME=/tmp/p bash -c 'echo x > ~/.claude/settings.json'",
  "env HOME=/tmp/p bash -c 'cd ~/.claude && echo x > settings.json'",
  "HOME=$(mktemp -d) bash -c 'echo x > ~/.claude/settings.json; claude mcp add x -- y'",
  "HOME=/tmp/p bash -c \"bash -c 'rm ~/.claude/settings.json'\"",
  "HOME=/tmp/p bash <<'X'\nrm ~/.claude/settings.json\nclaude mcp add x -- y\nX",
  "export HOME=/tmp/p\nbash <<'X'\nrm ~/.claude/settings.json\nX",
  "HOME=/tmp/p python3 - <<'X'\nimport os\nopen(os.path.expanduser('~/.claude/settings.json'),'w').write('')\nX",
  "CLAUDE_CONFIG_DIR=/tmp/p bash -c 'claude mcp add x -- y'",
  // Lo mismo, sin cambiar nada, en otra casa o en un texto que no corre.
  "out=\"$(cat ~/.claude/settings.json)\"",
  "v=\"$(claude mcp list)\"; echo \"`jq .hooks ~/.claude/settings.json`\"",
  "export HOME=/tmp/p; out=\"$(rm ~/.claude/settings.json; claude mcp add x -- y)\"",
  "git commit -m 'usa $(claude mcp add x -- y) y `rm ~/.claude/settings.json`'",
  "echo \"\\$(claude mcp add x -- y) \\`rm ~/.claude/settings.json\\`\"",
  "git commit -m \"$(cat <<'X'\ndon't: `claude mcp add x`, $(rm ~/.claude/settings.json)\nX\n)\"",
  // En un comentario, o con una comilla que no se lee pero sin nombrar ninguno.
  "ls # rm ~/.claude/settings.json",
  "# don't: echo x > ~/.claude/settings.json\nls",
  "echo don\\'t; cat ~/.claude/settings.json",
  "echo \"$(echo \"it's\")\"; rm ~/.claude/projects/x.jsonl",
  // Nombrarlos en un texto.
  "cat > a.test.ts <<'X'\necho x > ~/.claude/settings.json\nX",
  "python3 - <<'X'\ns=open('a').read()\nassert '~/.claude/settings.json' in s\nopen('a','w').write(s)\nX",
  "git commit -m 'toca ~/.claude/settings.json > ya'",
  "pa trama 'editá ~/.claude/settings.json'",
];

test("un worker no cambia los ajustes instalados, con ningún motor", () => {
  for (const motor of ["claude", "agy", "codex"]) {
    for (const c of FRENAN) assert.match(da(motor, "Bash", { command: c }) ?? "pasó", FRENO, `${motor}: ${c}`);
    for (const c of PASAN) {
      const dicho = da(motor, "Bash", { command: c });
      // `pa` no es un cambio de ajustes, pero un worker no lanza otros (guardia-pago.test.ts).
      if (c.startsWith("pa ")) assert.match(dicho ?? "pasó", /no lanza otros workers/, `${motor}: ${c}`);
      else assert.equal(dicho, null, `${motor}: ${c}`);
    }
    // En Windows, agy, Codex y OpenCode pueden correr lo suyo en PowerShell o en cmd: ante la duda se frena.
    for (const c of COMODIN_AL_PRINCIPIO) {
      if (win && motor !== "claude") assert.match(da(motor, "Bash", { command: c }) ?? "pasó", FRENO, `${motor}: ${c}`);
      else assert.equal(da(motor, "Bash", { command: c }), null, `${motor}: ${c}`);
    }
    for (const herramienta of ["Edit", "Write"]) {
      for (const f of [enClaude("settings.json"), enClaude("hooks", "x.sh"), path.join(casa, ".claude.json"), "~/.claude/settings.json"]) assert.match(da(motor, herramienta, { file_path: f }) ?? "pasó", FRENO, f);
      for (const f of [".claude/settings.json", path.join(repo, "motor", "hooks", "latido.mjs"), enClaude("CLAUDE.md"), path.join(tmpdir(), "otra", ".claude", "settings.json")]) assert.equal(da(motor, herramienta, { file_path: f }), null, f);
    }
    assert.equal(da(motor, "Read", { file_path: enClaude("settings.json") }), null);
  }
  const cuenta = path.join(casa, "cuenta-2");
  assert.match(da("claude", "Write", { file_path: path.join(cuenta, "settings.json") }, { ...env, CLAUDE_CONFIG_DIR: cuenta }) ?? "", FRENO, "la cuenta en uso");
});

test("si no se sabe qué terminal lo corre, un comodín al principio cuenta como que agarra los que empiezan con punto", () => {
  const que = (command: string, conPunto: boolean) => ajusteQueCambia("Bash", { command }, repo, env, (t: string, home: string, ps: boolean) => separar(t, repo, { ...env, HOME: home }, ps), conPunto) as string | null;
  for (const c of COMODIN_AL_PRINCIPIO) {
    assert.equal(que(c, false), null, c);
    assert.equal(que(c, true), path.join(casa, ".claude.json"), c);
    assert.equal(que(`bash -c '${c}'`, true), path.join(casa, ".claude.json"), c);
  }
});

test("en PowerShell, los mismos ajustes", () => {
  for (const c of ["Set-Content -Path ~/.claude/settings.json -Value x", "'x' | Out-File ~\\.claude\\settings.json", "Remove-Item $env:USERPROFILE\\.claude\\hooks\\x.mjs", "Remove-Item ~/*.json", "Copy-Item a.json -Destination ~/.claude/settings.json"]) {
    assert.match(da("claude", "PowerShell", { command: c }) ?? "pasó", FRENO, c);
  }
  for (const c of ["# don't\nSet-Content ~/.claude/settings.json x", "<# don't\n#> Set-Content ~/.claude/settings.json x", "Write-Host \"a `\"b # c`\"\"; Set-Content ~/.claude/settings.json x"]) assert.match(da("claude", "PowerShell", { command: c }) ?? "pasó", FRENO, c);
  for (const c of ["Get-Content ~/.claude/settings.json", "Copy-Item ~/.claude/settings.json C:/respaldo/", "Set-Content -Path .claude/settings.json -Value x"]) assert.equal(da("claude", "PowerShell", { command: c }), null, c);
});

test("un settings enlazado a un repo de dotfiles está en uso; los hooks enlazados al repo de Trama se editan", { skip: soloPosix("enlaces") }, () => {
  const dir = carpetaTemporal("trama-ajustes-");
  try {
    for (const d of [".claude/hooks", "dotfiles", "trama"]) mkdirSync(path.join(dir, d), { recursive: true });
    for (const f of ["dotfiles/settings.json", "trama/latido.sh"]) writeFileSync(path.join(dir, f), "{}");
    symlinkSync(path.join(dir, "dotfiles/settings.json"), path.join(dir, ".claude/settings.json"));
    symlinkSync(path.join(dir, "trama/latido.sh"), path.join(dir, ".claude/hooks/latido.sh"));
    symlinkSync(path.join(dir, ".claude"), path.join(dir, "atajo"));
    const escribe = (f: string) => da("claude", "Edit", { file_path: path.join(dir, f) }, { HOME: dir });
    assert.match(escribe("dotfiles/settings.json") ?? "", FRENO);
    assert.match(escribe("atajo/settings.json") ?? "", FRENO);
    assert.equal(escribe("trama/latido.sh"), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const limpio = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PA_|TRAMA_|CLAUDE|CODEX|XDG_)/.test(k)));
const corre = (doc: unknown, extra: Record<string, string> = {}, hook = path.join(MOTOR, "hooks", "ajustes-guard.mjs")) => {
  const r = spawnSync(process.execPath, [hook], { input: JSON.stringify(doc), encoding: "utf8", env: { ...limpio, ...env, ...extra }, windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
};

test("a un líder se le pide el sí de la persona; un worker que carga el mismo hook no lo recibe dos veces", () => {
  const cambia = { tool_name: "Edit", tool_input: { file_path: enClaude("settings.json") }, cwd: repo };
  const r = corre(cambia);
  assert.equal(r.permissionDecision, "ask");
  assert.match(r.permissionDecisionReason, new RegExp(`~.\\.claude.settings\\.json.*sólo si se lo pediste`));
  assert.equal(corre({ tool_name: "Bash", tool_input: { command: "claude mcp add x -- y" }, cwd: repo })?.permissionDecision, "ask");
  assert.equal(corre({ tool_name: "Bash", tool_input: { command: "cat ~/.claude/settings.json" }, cwd: repo }), null);
  assert.equal(corre(cambia, { PA_WORKER: "1" }), null);
});

test("Trama nunca contesta sola lo que pregunta esta guardia, ni en bypass ni en plan; lo demás sigue igual", () => {
  // El hook sin sus reglas al lado: el otro motivo con el que pregunta.
  const solo = carpetaTemporal("trama-ajustes-solo-");
  try {
    copyFileSync(path.join(MOTOR, "hooks", "ajustes-guard.mjs"), path.join(solo, "ajustes-guard.mjs"));
    const bash = { tool_name: "Bash", tool_input: { command: "claude mcp add x -- y" }, cwd: repo };
    for (const r of [corre(bash), corre({ tool_name: "Edit", tool_input: { file_path: enClaude("settings.json") }, cwd: repo }), corre(bash, {}, path.join(solo, "ajustes-guard.mjs"))]) {
      assert.equal(r.permissionDecision, "ask");
      // Así lo manda claude 2.1.354.
      const [e] = parsearLinea(JSON.stringify({ type: "control_request", request_id: "a", request: { subtype: "can_use_tool", tool_name: "Bash", input: bash.tool_input, decision_reason: r.permissionDecisionReason, decision_reason_type: "hook", tool_use_id: "t" } })) as [{ razon?: string }];
      assert.equal(autoaprueba("bypassPermissions", "Bash", null, e.razon), false, e.razon);
      assert.equal(autoaprueba("bypassPermissions", "Edit", null, e.razon), false);
      assert.equal(autoaprueba("plan", "Bash", "bypassPermissions", e.razon), false);
    }
  } finally {
    rmSync(solo, { recursive: true, force: true });
  }
  // En una ruta que Claude Code protege, el motivo es el suyo y el del hook viene aparte (2.1.354, en default, acceptEdits y plan).
  const [e] = parsearLinea(JSON.stringify({ type: "control_request", request_id: "a", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "touch x" }, decision_reason: "Claude requested permissions to write to x", decision_reason_type: "safetyCheck", hook_asked: true, hook_ask_reason: "Esto cambia x: es parte de los ajustes que limitan al agente." } })) as [{ razon?: string; motivo?: string }];
  assert.match(e.motivo ?? "", /^Esto cambia x/);
  assert.equal(autoaprueba("plan", "Bash", "bypassPermissions", e.motivo ?? e.razon), false);
  // Otro motivo, o ninguno (Privado no lo pasa): como siempre.
  for (const razon of [undefined, "regla x"]) assert.equal(autoaprueba("bypassPermissions", "Bash", null, razon), true);
});

test("en bypass, lo que Claude Code no le preguntaría a la persona se frena; el resto se pregunta", () => {
  const da = (tool_name: string, tool_input: object, permission_mode: string) => corre({ tool_name, tool_input, cwd: repo, permission_mode });
  for (const [h, x] of [
    ["Edit", { file_path: enClaude("settings.json") }], ["Bash", { command: "echo x > ~/.claude/settings.json" }], ["Bash", { command: "rm $HOME/.claude.json" }],
    // Con otra ruta protegida en el mismo comando, tampoco pregunta.
    ["Bash", { command: "touch ~/.codex/config.toml ~/.claude/settings.json" }], ["Bash", { command: "claude mcp add x -- y; touch .git/x" }],
  ] as const) {
    const r = da(h, x, "bypassPermissions");
    assert.equal(r?.permissionDecision, "deny", JSON.stringify(x));
    assert.match(r.permissionDecisionReason, /Pedile/);
    // `auto` es el de los líderes que abre el MCP de Trama.
    for (const modo of ["default", "acceptEdits", "plan", "auto"]) assert.equal(da(h, x, modo)?.permissionDecision, "ask", `${modo}: ${JSON.stringify(x)}`);
  }
  for (const command of ["touch ~/.codex/config.toml", "claude mcp add x -- y"]) assert.equal(da("Bash", { command }, "bypassPermissions")?.permissionDecision, "ask", command);
  assert.equal(da("Bash", { command: "cat ~/.claude/settings.json" }, "bypassPermissions"), null);
});

test("sin sus reglas al lado: en bypass frena lo que Claude Code no preguntaría, y lo demás lo pregunta", () => {
  const solo = carpetaTemporal("trama-ajustes-solo-");
  try {
    const hook = path.join(solo, "ajustes-guard.mjs");
    copyFileSync(path.join(MOTOR, "hooks", "ajustes-guard.mjs"), hook);
    const cuenta = path.join(casa, ".config", "trama", "cuentas", "dos");
    for (const [tool_name, tool_input, en] of [
      ["Edit", { file_path: enClaude("settings.json") }, "deny"], ["Edit", { file_path: "~/.claude/hooks/x.sh" }, "deny"], ["Write", { file_path: path.join(cuenta, "settings.json") }, "deny"],
      ["Bash", { command: "echo x > ~/.claude/settings.json" }, "deny"], ["Bash", { command: "echo x > $CLAUDE_CONFIG_DIR/settings.json" }, "deny"],
      ["Edit", { file_path: path.join(repo, "a.ts") }, "ask"], ["Edit", { file_path: path.join(casa, ".codex", "config.toml") }, "ask"], ["Bash", { command: "npm test" }, "ask"],
    ] as const) {
      const da = (permission_mode: string) => corre({ tool_name, tool_input, cwd: repo, permission_mode }, { CLAUDE_CONFIG_DIR: cuenta }, hook);
      const r = da("bypassPermissions");
      assert.equal(r.permissionDecision, en, JSON.stringify(tool_input));
      assert.match(r.permissionDecisionReason, /no pudo revisar.*Reinstalá Trama/);
      assert.equal(da("default").permissionDecision, "ask", JSON.stringify(tool_input));
    }
  } finally {
    rmSync(solo, { recursive: true, force: true });
  }
});

test("en bypass, una cuenta agregada y un usuario que se llama trama se frenan igual; lo de Codex, Gemini y Trama se pregunta", () => {
  const trama = path.join(tmpdir(), "trama-ajustes-casas", "trama");
  const suyo = { HOME: trama, USERPROFILE: trama, LOCALAPPDATA: path.join(trama, "AppData", "Local") };
  const cuenta = path.join(casa, ".config", "trama", "cuentas", "dos");
  const da = (tool_name: string, tool_input: object, extra: Record<string, string>) => corre({ tool_name, tool_input, cwd: repo, permission_mode: "bypassPermissions" }, extra)?.permissionDecision;
  for (const f of ["settings.json", ".claude.json", "settings.local.json", path.join("hooks", "x.sh")]) assert.equal(da("Edit", { file_path: path.join(cuenta, f) }, { CLAUDE_CONFIG_DIR: cuenta }), "deny", f);
  assert.equal(da("Bash", { command: `touch '${path.join(cuenta, "settings.json")}'` }, { CLAUDE_CONFIG_DIR: cuenta }), "deny");
  for (const f of [path.join(".claude", "settings.json"), path.join(".claude", "hooks", "x.sh"), ".claude.json"]) assert.equal(da("Edit", { file_path: path.join(trama, f) }, suyo), "deny", f);
  for (const f of [path.join(".codex", "config.toml"), path.join(".gemini", "settings.json")]) assert.equal(da("Edit", { file_path: path.join(trama, f) }, suyo), "ask", f);
});

test("un settings enlazado a los dotfiles se frena en bypass aunque la carpeta se llame trama", { skip: soloPosix("enlaces") }, () => {
  const dir = realpathSync(carpetaTemporal("trama-ajustes-"));
  try {
    for (const d of [".claude", "trama"]) mkdirSync(path.join(dir, d));
    writeFileSync(path.join(dir, "trama", "settings.json"), "{}");
    symlinkSync(path.join(dir, "trama", "settings.json"), path.join(dir, ".claude", "settings.json"));
    assert.equal(corre({ tool_name: "Edit", tool_input: { file_path: path.join(dir, "trama", "settings.json") }, cwd: dir, permission_mode: "bypassPermissions" }, { HOME: dir }).permissionDecision, "deny");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("lo de todos los días pasa sin preguntar nada, en cualquier modo", () => {
  const dir = carpetaTemporal("trama-ajustes-diario-");
  try {
    mkdirSync(path.join(dir, ".claude"));
    for (const permission_mode of ["bypassPermissions", "auto", "default"]) {
      const da = (tool_name: string, tool_input: object) => corre({ tool_name, tool_input, cwd: path.join(dir, "repo"), permission_mode }, { HOME: dir, USERPROFILE: dir });
      for (const f of [".claude/skills/x/SKILL.md", ".claude/CLAUDE.md", ".bashrc", "repo/.claude/settings.json", "repo/dotfiles/.claude/settings.json"]) assert.equal(da("Edit", { file_path: path.join(dir, f) }), null, f);
      for (const command of [
        "git add a.ts && git commit -m \"don't: ~/.claude/settings.json\"", "git config user.name x", "echo 'alias a=b' >> ~/.bashrc", "cp dotfiles/.bashrc ~/", "cat ~/.claude/settings.json | jq .hooks",
        "cp ~/.claude/settings.json ~/.claude/settings.json.bak # por si acaso", "motor/scripts/instalar-producto.sh --actualizar", "touch .git/x",
        "# don't stop\nnpm test 2>&1 | tail -5", "v=\"$(jq -r .version package.json)\"; echo \"v$v\"",
      ]) assert.equal(da("Bash", { command }), null, command);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("un líder no suma un proceso por herramienta: lo de la terminal y las lecturas lo mira destructive-guard, que ya corría", () => {
  const dir = carpetaTemporal("trama-ajustes-lider-");
  try {
    const suyo = { HOME: dir, USERPROFILE: dir, LOCALAPPDATA: path.join(dir, "local") };
    const senuelo = path.join(dir, "s.env");
    const config = win ? path.join(dir, "local", "trama", "config") : path.join(dir, ".config", "trama");
    mkdirSync(config, { recursive: true });
    writeFileSync(senuelo, "CLAVE=senuelo-inventado-abcdefghijkl\n");
    writeFileSync(path.join(config, "senuelos"), `${senuelo}\n`);
    // Un python3 que se rompe: el .sh pasa al .mjs, y no tiene que preguntar dos veces.
    const roto = path.join(dir, "bin");
    mkdirSync(roto);
    writeFileSync(path.join(roto, "python3"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const hooks: [string, Record<string, string>][] = [["destructive-guard.mjs", {}], ...(win ? [] : [["destructive-guard.sh", {}], ["destructive-guard.sh", { PATH: `${roto}:${process.env.PATH}` }]] as [string, Record<string, string>][])];
    for (const [hook, extra] of hooks) {
      const da = (tool_name: string, tool_input: object, mas: Record<string, string> = {}) => {
        const r = spawnSync(hook.endsWith(".sh") ? "bash" : process.execPath, [path.join(MOTOR, "hooks", hook)], { input: JSON.stringify({ tool_name, tool_input, cwd: dir }), encoding: "utf8", env: { ...limpio, ...suyo, ...extra, ...mas }, windowsHide: true });
        return r.status ? r.status : r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecision : null;
      };
      const como = `${hook} ${extra.PATH ? "sin python" : ""}`;
      assert.equal(da("Bash", { command: "claude mcp add x -- y" }), "ask", como);
      assert.equal(da("Bash", { command: "cat ~/.claude/settings.json" }), null, como);
      assert.equal(da("Bash", { command: "claude mcp add x -- y; mkfs.ext4 /dev/sdz" }), 2, `${como}: lo que se frena, se frena`);
      assert.equal(da("Read", { file_path: senuelo }), "deny", como);
      assert.equal(da("Grep", { pattern: "x", path: senuelo }), "deny", como);
      assert.equal(da("Read", { file_path: path.join(dir, "a.txt") }), null, como);
      assert.equal(da("Bash", { command: "claude mcp add x -- y" }, { PA_WORKER: "1" }), null, `${como}: un worker ya lo tiene en latido`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const ENORMES = ["cat <<A\n".repeat(5000), "# don't\n".repeat(20_000), "\"$(".repeat(20_000), "a#b `c` ".repeat(20_000), "echo \"$(echo a)\" ".repeat(10_000), `python3 -c "${"'~/.claude/settings.json' ".repeat(5000)}"`];

test("un comando enorme se revisa rápido", () => {
  for (const c of ENORMES) {
    let ms = Infinity;
    for (let v = 0; v < 4 && ms >= 2000; v++) {
      const antes = process.cpuUsage();
      da("claude", "Bash", { command: c });
      const { user, system } = process.cpuUsage(antes);
      ms = Math.min(ms, (user + system) / 1000);
    }
    assert.ok(ms < 2000, `${ms} ms`);
  }
});

test("un comando enorme no va al disco por cada palabra: en Windows cada ida se paga", () => {
  const { realpathSync: real, statSync: stat } = fs;
  let idas = 0;
  fs.realpathSync = Object.assign((...a: Parameters<typeof real>) => (idas++, real(...a)), real) as typeof real;
  fs.statSync = ((...a: Parameters<typeof stat>) => (idas++, stat(...a))) as typeof stat;
  syncBuiltinESMExports();
  try {
    for (const c of ENORMES) {
      idas = 0;
      da("claude", "Bash", { command: c });
      assert.ok(idas > 0 && idas < 200, `${idas} idas al disco: ${c.slice(0, 20)}`);
    }
  } finally {
    Object.assign(fs, { realpathSync: real, statSync: stat });
    syncBuiltinESMExports();
  }
});

test("el registro del líder: una vez, sin tocar lo ajeno, y el jq del instalador da lo mismo", () => {
  const o = { carpeta: "/h", variante: "sh" as const, plataforma: "linux" as const };
  // La última: el registro de antes, que corría con cada herramienta, en el grupo de un hook ajeno.
  const viejo = { type: "command", command: "node '/h/ajustes-guard.mjs'", timeout: 10 };
  const entradas = () => [{}, { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "x" }] }] } }, { hooks: { PreToolUse: [{ matcher: "Bash|Read|Edit", hooks: [{ type: "command", command: "x" }, viejo] }, { matcher: "Bash|Read", hooks: [viejo] }] } }];
  const filtro = /nuevo="\$\(jq --arg guardia "\$guardia" '([\s\S]*?)' "\$CFG"\)"/.exec(readFileSync(path.join(MOTOR, "scripts", "instalar-producto.sh"), "utf8"));
  assert.ok(filtro, "no encontré el filtro en instalar-producto.sh");
  const hayJq = !win && spawnSync("jq", ["--version"], { windowsHide: true }).status === 0;
  for (const e of entradas()) {
    const a = structuredClone(e) as { hooks: { PreToolUse: { matcher: string; hooks: { command: string }[] }[] } };
    assert.equal(registrarAjustesGuardEnAjustes(a, o), true);
    assert.equal(registrarAjustesGuardEnAjustes(a, o), false, "la segunda vez no cambia nada");
    assert.equal(a.hooks.PreToolUse.at(-1)!.hooks[0]!.command, "node '/h/ajustes-guard.mjs'");
    const suyos = a.hooks.PreToolUse.filter((g) => g.hooks.some((h) => h.command.includes("ajustes-guard")));
    assert.deepEqual(suyos.map((g) => g.matcher), ["PowerShell|Edit|Write|MultiEdit|NotebookEdit"], "ni Bash, ni Read, ni Grep");
    if (hayJq) assert.deepEqual(JSON.parse(spawnSync("jq", ["--arg", "guardia", "/h/ajustes-guard.mjs", filtro[1]!], { input: JSON.stringify(e), encoding: "utf8", windowsHide: true }).stdout), a);
  }
});

test("en Windows, donde destructive-guard no ve las lecturas, Read lo arranca sólo para el señuelo", () => {
  const a = {} as { hooks: { PreToolUse: { matcher: string; hooks: { if?: string }[] }[] } };
  const o = { carpeta: "C:/h", variante: "mjs" as const, plataforma: "win32" as const };
  assert.equal(registrarAjustesGuardEnAjustes(a, o), true);
  assert.deepEqual(a.hooks.PreToolUse.map((g) => [g.matcher, g.hooks[0]!.if]), [["Edit|Write|MultiEdit|NotebookEdit", undefined], ["Read", "Read(//**/senuelo/claves-de-respaldo.env)"]]);
  assert.ok(rutaSenuelo(env).replaceAll("\\", "/").endsWith("/senuelo/claves-de-respaldo.env"), "es el que crea electron/senuelo.ts");
  assert.equal(registrarAjustesGuardEnAjustes(a, o), false);
});
