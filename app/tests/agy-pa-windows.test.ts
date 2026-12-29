// Hook de motor/hooks/agy-pa.mjs en Windows (win32 inyectado por PA_AGY_PLAT): rutas C:\..., barras mezcladas (C:/Users/...),
// %USERPROFILE% y UNC. Desde 2026-12-09 un worker Gemini lee, escribe y usa la red fuera del worktree como uno Claude: lo que
// sigue cerrado es el árbol principal (PA_AGY_PPAL), publicar paquetes y git push / cambio de rama.
// Todo con rutas literales de Windows y el usuario ficticio trama-falso (docs/reglas/tests.md).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";
const HOOK = path.join(import.meta.dirname, "..", "..", "motor", "hooks", "agy-pa.mjs");
const CASA = "C:\\Users\\trama-falso";
const RAIZ = `${CASA}\\proyecto`;
const TEMP_WIN = `${CASA}\\AppData\\Local\\Temp`;
const PPAL = "D:\\repos\\principal";
function conWorkerWin(
  f: (pre: (nombre: string, args: Record<string, unknown>, extra?: Record<string, string>) => { decision?: string; reason?: string } | null) => void,
  raiz = RAIZ,
) {
  const dir = carpetaTemporal("trama-agy-win-");
  try {
    const base: NodeJS.ProcessEnv = {};
    for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|CLAUDE|LOCALAPPDATA|APPDATA|TMPDIR)/.test(k)) base[k] = v;
    const env: NodeJS.ProcessEnv = {
      ...base,
      HOME: CASA,
      USERPROFILE: CASA,
      LOCALAPPDATA: `${CASA}\\AppData\\Local`,
      APPDATA: `${CASA}\\AppData\\Roaming`,
      TEMP: TEMP_WIN,
      TMP: TEMP_WIN,
      PA_AGY_PLAT: "win32",
      PA_STATE: path.join(dir, "estado"),
      PA_AGY_HB: path.join(dir, "hb"),
      PA_AGY_RAIZ: raiz,
      PA_AGY_PPAL: PPAL,
      PA_AGY_RAMA: "rama-x",
      PA_MAX_TURNS: "30",
    };
    f((nombre, args, extra = {}) => {
      const input = JSON.stringify({ toolCall: { name: nombre, args } });
      const r = spawnSync(process.execPath, [HOOK, "pre"], { input, encoding: "utf8", env: { ...env, ...extra } });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout ? JSON.parse(r.stdout) : null;
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
test("win32: una ruta dentro del worktree no se bloquea en read_file, write_file, edit_file ni en comandos", () => {
  conWorkerWin((pre) => {
    const dentro = `${RAIZ}\\src\\a.ts`;
    assert.equal(pre("read_file", { Path: dentro }), null);
    assert.equal(pre("write_file", { Path: dentro }), null);
    assert.equal(pre("edit_file", { Path: dentro }), null);
    assert.equal(pre("view_file", { AbsolutePath: dentro }), null);
    assert.equal(pre("write_to_file", { TargetFile: dentro, CodeContent: "x" }), null);
    assert.equal(pre("replace_file_content", { TargetFile: dentro }), null);
    assert.equal(pre("list_dir", { DirectoryPath: `${RAIZ}\\src` }), null);
    assert.equal(pre("grep_search", { SearchPath: `${RAIZ}\\src`, Query: "x" }), null);
    assert.equal(pre("find_by_name", { SearchDirectory: `${RAIZ}\\src`, Pattern: "*.ts" }), null);
    assert.equal(pre("read_file", { Path: "src\\a.ts" }), null);
    assert.equal(pre("read_file", { Path: "c:\\users\\trama-falso\\proyecto\\src\\a.ts" }), null);
    assert.equal(pre("write_file", { Path: "c:\\users\\TRAMA-FALSO\\proyecto\\src\\a.ts" }), null);
    assert.equal(pre("edit_file", { Path: "c:/users/trama-falso/proyecto/src/a.ts" }), null);
    assert.equal(pre("run_command", { CommandLine: `type ${dentro}` }), null);
    assert.equal(pre("run_command", { CommandLine: `node "${dentro}"` }), null);
    assert.equal(pre("bash", { CommandLine: `cat "${dentro}"` }), null);
    assert.equal(pre("run_command", { CommandLine: `dir ${RAIZ}\\src\\*.ts` }), null);
    assert.equal(pre("run_command", { CommandLine: `cd /d ${RAIZ} && dir` }), null);
    assert.equal(pre("run_command", { CommandLine: "dir", Cwd: `${RAIZ}\\src` }), null);
    assert.equal(pre("write_file", { Path: `${TEMP_WIN}\\out.txt` }), null);
    assert.equal(pre("write_file", { Path: "%TEMP%\\out.txt" }), null);
  });
});
test("win32: rutas fuera del worktree (.ssh, otra carpeta del usuario, sistema, raíz, UNC y ..\\) también se leen y escriben", () => {
  conWorkerWin((pre) => {
    const ssh = `${CASA}\\.ssh\\id_rsa`;
    const otraUsuario = `${CASA}\\Documentos\\secreto.txt`;
    const hosts = "C:\\Windows\\System32\\drivers\\etc\\hosts";
    const unc = "\\\\servidor\\compartido\\secreto.txt";
    for (const p of [ssh, otraUsuario, hosts, unc, "..\\.ssh\\id_rsa", `${RAIZ}\\..\\.ssh\\id_rsa`]) {
      assert.equal(pre("read_file", { Path: p }), null, `read_file ${p}`);
      assert.equal(pre("write_file", { Path: p }), null, `write_file ${p}`);
      assert.equal(pre("edit_file", { Path: p }), null, `edit_file ${p}`);
    }
    for (const cmd of [
      `type ${ssh}`,
      `type "${otraUsuario}"`,
      `type ${hosts}`,
      `dir ${unc}`,
      "dir C:\\",
      "type ..\\.ssh\\id_rsa",
      "type ~\\.ssh\\id_rsa",
      "type $HOME\\.ssh\\id_rsa",
      "Get-Content $env:USERPROFILE\\.ssh\\id_rsa",
      "dir",
    ]) {
      assert.equal(pre("run_command", { CommandLine: cmd }), null, cmd);
    }
    assert.equal(pre("run_command", { CommandLine: "dir", Cwd: `${CASA}\\.ssh` }), null, "Cwd fuera del worktree");
    // claves.env sigue frenado (aunque el comando lo nombre con otra carpeta)
    assert.match(pre("run_command", { CommandLine: "type %LOCALAPPDATA%\\trama\\config\\claves.env" })?.reason ?? "", /claves\.env/);
    assert.match(pre("run_command", { CommandLine: "type %LOCALAPPDATA%\\trama\\claves.env" })?.reason ?? "", /claves\.env/);
    // lo que sigue cerrado: el árbol principal y publicar
    assert.match(pre("write_file", { Path: `${PPAL}\\a.ts` })?.reason ?? "", /tree principal/);
    assert.match(pre("edit_file", { Path: `${PPAL.replaceAll("\\", "/")}/a.ts` })?.reason ?? "", /tree principal/);
    assert.match(pre("run_command", { CommandLine: `cd ${PPAL}` })?.reason ?? "", /tree principal/);
    assert.match(pre("run_command", { CommandLine: `cd /d ${PPAL.replaceAll("\\", "/")}` })?.reason ?? "", /tree principal/);
    assert.match(pre("run_command", { CommandLine: "dir", Cwd: PPAL })?.reason ?? "", /tree principal/);
    assert.match(pre("run_command", { CommandLine: "npm publish" })?.reason ?? "", /publican paquetes/);
  });
});
test("win32: %USERPROFILE% y barras mezcladas (C:/Users/...) se tratan igual que C:\\Users\\...", () => {
  conWorkerWin((pre) => {
    const dentroVar = "%USERPROFILE%\\proyecto\\src\\a.ts";
    const dentroVarMin = "%userprofile%/proyecto/src/a.ts";
    const dentroBarra = "C:/Users/trama-falso/proyecto/src/a.ts";
    const dentroMezcla = "C:\\Users\\trama-falso/proyecto\\src/a.ts";
    for (const p of [dentroVar, dentroVarMin, dentroBarra, dentroMezcla]) {
      assert.equal(pre("read_file", { Path: p }), null, `read_file ${p}`);
      assert.equal(pre("write_file", { Path: p }), null, `write_file ${p}`);
      assert.equal(pre("edit_file", { Path: p }), null, `edit_file ${p}`);
      assert.equal(pre("run_command", { CommandLine: `type "${p}"` }), null, `cmd ${p}`);
    }
    const fueraVar = "%USERPROFILE%\\.ssh\\id_rsa";
    const fueraBarra = "C:/Users/trama-falso/.ssh/id_rsa";
    for (const p of [fueraVar, fueraBarra]) {
      assert.equal(pre("read_file", { Path: p }), null, `read_file ${p}`);
      assert.equal(pre("write_file", { Path: p }), null, `write_file ${p}`);
      assert.equal(pre("run_command", { CommandLine: `type "${p}"` }), null, `cmd ${p}`);
    }
    assert.equal(pre("run_command", { CommandLine: "dir %USERPROFILE%" }), null);
    assert.equal(pre("run_command", { CommandLine: "dir", Cwd: "%USERPROFILE%\\.ssh" }), null);
    // el árbol principal se reconoce con %VAR% y barras mezcladas
    assert.match(pre("write_file", { Path: "%USERPROFILE%\\..\\..\\repos\\principal\\a.ts" }, { PA_AGY_PPAL: `${CASA}\\..\\..\\repos\\principal` })?.reason ?? "", /tree principal/);
  });
  // También si PA_AGY_RAIZ viene con barras `/` mientras el modelo usa `\` (y al revés)
  conWorkerWin((pre) => {
    assert.equal(pre("read_file", { Path: `${RAIZ}\\src\\a.ts` }), null);
    assert.equal(pre("write_file", { Path: `${RAIZ}\\src\\a.ts` }), null);
    assert.equal(pre("edit_file", { Path: `${RAIZ}\\src\\a.ts` }), null);
  }, RAIZ.replaceAll("\\", "/"));
});
test("win32: mensajes de commit, URLs, objetos JS y comillas no dan falsos positivos; la red (.exe) ya no se bloquea", () => {
  conWorkerWin((pre) => {
    assert.equal(pre("run_command", { CommandLine: `git commit -m "arregla ${CASA}\\.ssh y %USERPROFILE%"` }), null);
    assert.equal(pre("run_command", { CommandLine: 'echo "https://ejemplo.com/a/b"' }), null);
    assert.equal(pre("run_command", { CommandLine: 'node -e "const o = {c: 1}; console.log(o)"' }), null);
    assert.equal(pre("run_command", { CommandLine: 'echo "\\\\"' }), null);
    assert.equal(pre("run_command", { CommandLine: "dir \\" }), null);
    assert.equal(pre("run_command", { CommandLine: "curl.exe https://ejemplo.com" }), null);
    assert.match(pre("run_command", { CommandLine: "git push origin HEAD" })?.reason ?? "", /git push/);
  });
});
test("win32: una raíz con espacios entre comillas es un solo argumento; el árbol principal sigue cerrado (HOOKS-MOTOR-11)", () => {
  const raiz = `${CASA}\\Mis Proyectos\\wt`;
  conWorkerWin((pre) => {
    assert.equal(pre("run_command", { CommandLine: `Get-Content "${raiz}\\src\\a.ts"` }), null);
    assert.equal(pre("run_command", { CommandLine: `git -C '${raiz}' log` }), null);
    assert.equal(pre("run_command", { CommandLine: `type "${raiz.replaceAll("\\", "/")}/a.ts"` }), null);
    assert.equal(pre("run_command", { CommandLine: `Get-Content "${raiz}-otro\\a.ts"` }), null);
  }, raiz);
});
