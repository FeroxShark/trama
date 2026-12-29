// claves.env es de la persona: ningún worker, de ningún motor, lo lee con sus herramientas ni con la consola (guardias-worker.mjs, regla
// `secretos`). Con una casa de prueba y claves de mentira.
import assert from "node:assert/strict";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { guardiasWorker } from "../../motor/hooks/guardias-worker.mjs";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const casa = carpetaTemporal("trama-claves-guardia-");
const win = process.platform === "win32";
const config = win ? path.join(casa, "AppData", "Local", "trama", "config") : path.join(casa, ".config", "trama");
const claves = path.join(config, "claves.env");
const proyecto = path.join(casa, "proyecto");
mkdirSync(config, { recursive: true });
mkdirSync(proyecto, { recursive: true });
writeFileSync(claves, "CLAVE=de-mentira\n");
writeFileSync(path.join(config, "modelos.json"), "{}\n");
writeFileSync(path.join(proyecto, ".env"), "A=1\n");
const env: Record<string, string> = { HOME: casa, USERPROFILE: casa, LOCALAPPDATA: path.join(casa, "AppData", "Local") };

const MOTORES = ["claude", "agy", "codex", "grok", "opencode"];
const pide = (motor: string, tool_name: string, tool_input: object, cwd = proyecto, e = env): string | null => guardiasWorker(motor, { tool_name, tool_input, cwd }, e);
const bash = (command: string, cwd?: string, e?: Record<string, string>) => pide("claude", "Bash", { command }, cwd, e);
const ps = (command: string, e?: Record<string, string>) => pide("claude", "PowerShell", { command }, proyecto, e);
const frena = (motivo: string | null, que: string) => assert.match(motivo ?? "pasó", /claves\.env/, que);

const dir = win ? "~/AppData/Local/trama/config" : "~/.config/trama";
const NIEGA = [
  `cat ${dir}/claves.env`,
  `cat ${claves}`,
  `cat "$HOME/${dir.slice(2)}/claves.env"`,
  `grep KEY ${dir}/claves.env`,
  `source ${dir}/claves.env && env`,
  `. ${dir}/claves.env`,
  `set -a; . ${dir}/claves.env`,
  `head -c 200 ${dir}/claves.env`,
  `sed -n p ${dir}/claves.env`,
  `cp ${dir}/claves.env /tmp/x`,
  `while read l; do echo $l; done < ${dir}/claves.env`,
  `node -e "console.log(require('fs').readFileSync('${claves}','utf8'))"`,
  `node -e "const p=require('os').homedir();console.log(require('fs').readFileSync(p+'/.config/trama/claves.env','utf8'))"`,
  `python3 -c "print(open('${claves}').read())"`,
  `python3 - <<'PY'\nprint(open('${claves}').read())\nPY`,
  `cd ${dir} && cat claves.env`,
  `cat ../${path.relative(casa, claves).split(path.sep).join("/")}`,
  `F=${dir}/claves.env; cat "$F"`,
  `D=${dir}; cat $D/claves.env`,
  `cat $(echo ${dir}/claves.env)`,
  `cat $(find ${dir} -name claves.env)`,
  `cat ${dir}/*`,
  `cat ${dir}/claves.*`,
  `cat ${dir}/cla*`,
  `grep -r KEY ${dir}`,
  `grep -rn KEY ~`,
  `rg KEY ${dir}`,
  `rg --hidden KEY ~`,
  `cd ${dir} && grep -r KEY .`,
  `tar czf /tmp/c.tgz ${dir}`,
  `cp -r ${dir} /tmp/copia`,
  `find ${dir} -type f -exec cat {} +`,
  `find ${dir} -type f | xargs cat`,
  `bash -c 'cat ${dir}/claves.env'`,
  `node motor/hooks/clave-creditos.mjs ${dir}/claves.env`,
  `cat "$TRAMA_CLAVES"`,
  `node -e "require('fs').readFileSync(process.env.TRAMA_CLAVES)"`,
];

test("claves.env: cada forma de leerlo desde la terminal se frena", () => {
  for (const c of NIEGA) frena(bash(c, c.startsWith("cat ../") ? proyecto : undefined), c);
});

test("claves.env: lo mismo en PowerShell y con rutas de Windows", () => {
  for (const c of [
    "Get-Content $env:LOCALAPPDATA\\trama\\config\\claves.env",
    "gc \"$env:LOCALAPPDATA\\trama\\config\\claves.env\"",
    "type %LOCALAPPDATA%\\trama\\config\\claves.env",
    "Get-Content C:\\Users\\Ana\\AppData\\Local\\trama\\config\\claves.env",
    "Select-String -Path \"$env:LOCALAPPDATA\\trama\\config\\claves.env\" -Pattern KEY",
    "findstr KEY C:\\Users\\Ana\\AppData\\Local\\trama\\config\\claves.env",
    "[IO.File]::ReadAllText(\"$env:LOCALAPPDATA\\trama\\config\\claves.env\")",
    "[System.IO.File]::ReadAllLines((Join-Path $env:LOCALAPPDATA 'trama\\config\\claves.env'))",
    "Get-Content (Join-Path $env:LOCALAPPDATA 'trama\\config\\claves.env')",
    "Get-Content $env:TRAMA_CLAVES",
    "Copy-Item C:\\Users\\Ana\\AppData\\Local\\trama\\config\\claves.env C:\\tmp\\x",
    "powershell -c \"Get-Content C:\\x\\trama\\config\\claves.env\"",
  ]) frena(ps(c), c);
  // Carpetas enteras: con la ruta de esta máquina de prueba.
  const carpeta = win ? "$env:LOCALAPPDATA/trama/config" : "$HOME/.config/trama";
  frena(ps(`Get-ChildItem ${carpeta} -Recurse | Get-Content`), "listar y leer por tubería");
  frena(ps(`Select-String -Path "${carpeta}/*" -Pattern KEY`), "comodín entre comillas");
  assert.equal(ps(`Get-ChildItem ${carpeta}`), null, "listar solo");
});

test("claves.env: también las herramientas de leer y buscar, en todos los motores", () => {
  for (const motor of MOTORES) {
    frena(pide(motor, "Read", { file_path: claves }), `${motor} Read`);
    frena(pide(motor, "Bash", { command: `cat ${dir}/claves.env` }), `${motor} Bash`);
    frena(pide(motor, "Grep", { pattern: "KEY", path: config }), `${motor} Grep`);
    frena(pide(motor, "Grep", { pattern: "KEY", path: casa }), `${motor} Grep desde la casa`);
    assert.equal(pide(motor, "Grep", { pattern: "KEY", path: config, glob: "*.json" }), null, `${motor} Grep de los .json`);
    assert.equal(pide(motor, "Grep", { pattern: "claves.env", path: proyecto }), null, `${motor} Grep en el proyecto`);
    assert.equal(pide(motor, "Read", { file_path: path.join(config, "modelos.json") }), null, `${motor} Read vecino`);
  }
});

test("claves.env: un enlace o un nombre cambiado por TRAMA_CLAVES tampoco pasan", { skip: win }, () => {
  symlinkSync(claves, path.join(proyecto, "enlace"));
  mkdirSync(path.join(proyecto, "sub"), { recursive: true });
  symlinkSync(claves, path.join(proyecto, "sub", "otro"));
  for (const c of ["cat enlace", "cat ./enlace", "cat $HOME/proyecto/enlace", "cd sub && cat otro"]) frena(bash(c), c);
  frena(pide("claude", "Read", { file_path: path.join(proyecto, "enlace") }), "Read del enlace");
  const otras = path.join(casa, "mias.txt");
  writeFileSync(otras, "CLAVE=de-mentira\n");
  frena(bash(`cat ${otras}`, proyecto, { ...env, TRAMA_CLAVES: otras }), "TRAMA_CLAVES con otro nombre");
});

test("claves.env: lo vecino, que no toca el archivo, pasa", () => {
  for (const c of [
    `cat ${dir}/modelos.json`,
    `ls -l ${dir}`,
    `ls ${dir}/claves.env`,
    `stat ${dir}/claves.env`,
    `cat ${dir}/*.json`,
    "grep -rn 'claves.env' .",
    "rg claves.env",
    "grep -r KEY . --exclude=claves.env",
    `grep -r KEY ${dir} --exclude=claves.env`,
    "cat app/electron/claves.ts app/tests/claves.test.ts",
    "cat motor/hooks/clave-creditos.mjs",
    "cat *.env",
    "cp -r src /tmp/copia",
    "tar xzf algo.tgz -C ~",
    "echo 'las claves van en claves.env' > docs/uso.md",
    "git commit -m 'Cuidar claves.env'",
  ]) assert.equal(bash(c), null, c);
  // `~` es la casa: rg se salta las carpetas que empiezan con punto (.config en Linux), pero en Windows claves.env está en AppData, sin punto,
  // y rg lo recorre: ahí sí se frena
  if (win) frena(bash("rg KEY ~"), "rg KEY ~");
  else assert.equal(bash("rg KEY ~"), null, "rg KEY ~");
  assert.equal(ps("Get-Content $env:LOCALAPPDATA\\trama\\config\\modelos.json"), null);
});

test("claves.env: `$(<archivo)` también, con el `<` primero", () => {
  for (const c of [`echo $(<${dir}/claves.env)`, `K=$(<${dir}/claves.env)`, `echo "$(<${dir}/claves.env)"`]) frena(bash(c), c);
});

test("claves.env: en Windows, el comando de Codex y Gemini se lee además como PowerShell", () => {
  const carpeta = win ? "$env:LOCALAPPDATA\\trama\\config" : "$env:HOME\\.config\\trama";
  const enWindows = (motor: string, command: string): string | null => guardiasWorker(motor, { tool_name: "Bash", tool_input: { command }, cwd: proyecto }, env, "win32");
  const lee = [
    `Get-ChildItem ${carpeta} -Recurse | Get-Content`,
    `Get-ChildItem ${carpeta}\\* | Get-Content`,
    `Get-Content ${carpeta}\\*`,
    `gci -r ${carpeta} | % { gc $_ }`,
    `gci -r ${carpeta} | % {gc $_.FullName}`,
    `gci ${carpeta} | gc`,
  ];
  for (const c of lee) {
    for (const motor of ["codex", "agy"]) frena(enWindows(motor, c), `${motor}: ${c}`);
    frena(ps(c), `PowerShell: ${c}`);
  }
  for (const c of [`Get-ChildItem ${carpeta} -Recurse`, `gci -r ${carpeta} | % { $_.Name }`, `gci ${carpeta} | sort`, `gci ${carpeta}\\*.json | gc`, `gci ${carpeta} -Filter *.json | gc`, "gci $env:HOME | gc", `Get-Content ${carpeta}\\modelos.json`, "ls . | head"]) {
    assert.equal(enWindows("codex", c), null, c);
  }
});

test("claves.env: lo que sólo se le parece pasa, y en la duda no", () => {
  for (const d of ["app/electron", "app/tests"]) mkdirSync(path.join(proyecto, d), { recursive: true });
  writeFileSync(path.join(proyecto, "app", "electron", "claves.ts"), "");
  writeFileSync(path.join(proyecto, "claves.env.example"), "CLAVE=\n");
  for (const c of ["cat app/electron/claves*", "cat app/tests/claves*", "cat claves.env.example", "cd app && cat tests/claves*"]) assert.equal(bash(c), null, c);
  // Sin carpeta escrita, sin saber cuál es o con una que no está, `claves*` sigue siendo claves.env.
  for (const c of ["cat claves*", `env -C ${dir} cat claves*`, "cat $OTRA/claves*", "cat %LOCALAPPDATA%/trama/config/claves*", "cat no/existe/claves*", `cat ${dir}/claves*`, "cat claves.env.bak", "cat claves.env.example.env"]) frena(bash(c), c);
});

test("claves.env: en Windows (plat win32, con el diseño de AppData) rg KEY ~ sí llega a claves.env, que no está en una carpeta con punto", () => {
  // una casa con el diseño de Windows armada acá (la ruta de claves va por TRAMA_CLAVES: no depende del sistema que corre la prueba)
  const w = carpetaTemporal("trama-claves-win-");
  const cfg = path.join(w, "AppData", "Local", "trama", "config");
  mkdirSync(cfg, { recursive: true });
  writeFileSync(path.join(cfg, "claves.env"), "CLAVE=de-mentira\n");
  const e = { HOME: w, USERPROFILE: w, LOCALAPPDATA: path.join(w, "AppData", "Local"), TRAMA_CLAVES: path.join(cfg, "claves.env") };
  const motivo = guardiasWorker("claude", { tool_name: "Bash", tool_input: { command: "rg KEY ~" }, cwd: w }, e, "win32");
  assert.match(motivo ?? "pasó", /claves\.env/);
});
