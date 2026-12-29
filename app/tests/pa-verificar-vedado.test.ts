// Lo que pa no corre nunca al repetir una verificación (tableros 3220 y 3213). Los vedados son programas falsos en un PATH temporal que dejan una
// marca: el sudo de la máquina no se toca, y las rutas como /usr/bin/… sólo se miran con `comandoDelBrief`, que no corre nada.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { motivoVedado } from "../electron/cli/pa/comando-vedado.ts";
import { avisoVerificacion, comandoDelBrief, correrVerificador, repetirVerificacion } from "../electron/cli/pa/verificar.ts";
import { plataformaActual } from "../electron/rutas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const VEDADOS = ["sudo", "sudoedit", "su", "doas", "pkexec", "run0", "runuser", "ssh", "scp", "sftp", "passwd", "runas", "gsudo"];
const posix = process.platform === "win32" ? test.skip : test;

/** Los vedados falsos van primero en el PATH. */
function sandbox(t: TestContext) {
  const raiz = realpathSync(carpetaTemporal("pa-vedado-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const wt = path.join(raiz, "wt");
  const falsos = path.join(raiz, "falsos");
  const marca = path.join(raiz, "marca");
  mkdirSync(wt);
  mkdirSync(falsos);
  for (const n of VEDADOS) {
    writeFileSync(path.join(falsos, n), `#!/bin/sh\necho "${n} $*" >> "${marca}"\n`);
    chmodSync(path.join(falsos, n), 0o755);
  }
  const pa = { env: { PATH: `${falsos}:/usr/bin:/bin`, X: "sudo" }, io: { out: () => {}, err: () => {} }, plat: "linux" } as unknown as Pa;
  return { wt, falsos, marca, pa };
}

posix("ningún vedado corre: solo, con argumentos, encadenado, con ruta ni detrás de otro programa", async (t) => {
  const s = sandbox(t);
  const casos = [
    ...VEDADOS.map((n) => `${n} -n true`),
    "sudo",
    "cd . && sudo true",
    "true; sudo true",
    "true | sudo tee x",
    "false || sudo true",
    "true\nsudo true",
    "true & sudo true",
    "(sudo true)",
    "{ sudo true; }",
    `${path.join(s.falsos, "sudo")} true`,
    `"${path.join(s.falsos, "sudo")}" true`,
    "s'u'do true",
    "\\sudo true",
    "VAR=x sudo true",
    "VAR='a b' OTRA=y sudo true",
    "2>/dev/null sudo true",
    "env sudo true",
    "env -i X=1 sudo true",
    'env -S "sudo true"',
    "command sudo true",
    "exec sudo true",
    "nohup sudo true",
    "timeout 5 sudo true",
    "timeout -k 1 5 sudo true",
    "echo true | xargs sudo",
    "echo x | xargs -I {} sh -c 'sudo {}'",
    'sh -c "sudo true"',
    "bash -lc 'cd . && sudo true'",
    "timeout 5 sh -c 'ssh otra true'",
    "sh -c \"sh -c 'su -c true'\"",
    "echo $(sudo true)",
    'echo "hola `sudo true`"',
    'test -n "$(pkexec true)"',
    "eval 'sudo true'",
    "echo 'sudo true' | sh",
    "$X true",
    '"$X" true',
    "$(echo sudo) true",
    "su?o true",
    "if true; then sudo true; fi",
    "for a in 1; do sudo true; done",
    "find . -maxdepth 0 -exec sudo true ;",
    "nice -n 5 setsid sudo true",
    'python3 "$PA_GUARDIA" -- sudo true',
    "python3 -c 'import os; os.system(\"sudo true\")'",
    "npx sudo true",
  ];
  for (const cmd of casos) {
    const v = await correrVerificador(s.pa, cmd, s.wt, 10_000);
    assert.ok(v.noRepetible, `tendría que frenarse: ${cmd}`);
    assert.equal(existsSync(s.marca), false, `corrió el vedado: ${cmd}`);
  }
});

posix("por el brief: «no se pudo comprobar» con el motivo, y si más abajo hay un comando bueno va ése", async (t) => {
  const s = sandbox(t);
  const de = (lineas: string) => repetirVerificacion(s.pa, `Cómo verificar:\n${lineas}`, s.wt, "", "");
  for (const lineas of ["sudo falso: usá un programa de mentira", "Corré `sudo true` y mirá", "- timeout 5 sudo true", "git status `sudo true`", "`true && ssh otra`"]) {
    const v = await de(lineas);
    assert.ok(v?.noRepetible, lineas);
    assert.match(v.noRepetible, /no corro «(?:sudo|ssh)»/, lineas);
    assert.equal(existsSync(s.marca), false, lineas);
  }
  const hueco = await de("`test -f <los tuyos>`");
  assert.equal(hueco?.noRepetible, "tiene un hueco sin completar («<los tuyos>»)");
  const bueno = await de("sudo falso: sin tocar el de verdad.\n- No corras `sudo true` ni `test <los tuyos>`.\n- `echo listo`");
  assert.deepEqual([bueno?.cmd, bueno?.rc, bueno?.noRepetible], ["echo listo", 0, undefined]);
  const mismaLinea = await de("git diff vacío `sudo true`, o sea `echo sigue`");
  assert.equal(mismaLinea?.cmd, "echo sigue");
  assert.equal(existsSync(s.marca), false);
});

/** Cualquier programa existe, menos una palabra que arranca con la comilla invertida. */
const hay = (n: string) => !n.startsWith("`");

test("con ruta, en Windows y con huecos: se saltea y queda el comando bueno (no corre nada)", () => {
  const elegido = (cmd: string, plat: "linux" | "win32") => comandoDelBrief(`Cómo verificar:\n- \`${cmd}\`\n- \`npm test\``, hay, plat);
  for (const cmd of ["/usr/bin/sudo true", "cd app && /usr/bin/su -c x", "env /bin/doas x", "npm test && /usr/bin/scp a b:", "node x.mjs <tu archivo>", "cargo test <filtro> -- --nocapture", "cat > <salida>"]) {
    assert.equal(elegido(cmd, "linux"), "npm test", cmd);
  }
  for (const cmd of [
    "runas /user:Administrador cmd",
    "gsudo npm test",
    "cd app && sudo.exe x",
    "C:\\Windows\\System32\\runas.exe /user:x y",
    'cmd /c "gsudo x"',
    'cmd.exe /d /s /c "echo a & runas x"',
    "Start-Process cmd -Verb RunAs",
    'powershell -NoProfile -Command "Start-Process x -Verb RunAs"',
    'pwsh -c "gsudo npm test"',
    "pwsh -EncodedCommand AAAA",
    "start /wait gsudo x",
    "call ssh otra",
    "g^sudo x",
    "%COMSPEC% /c dir",
  ]) assert.equal(elegido(cmd, "win32"), "npm test", cmd);
});

test("una palabra suelta en la prosa no es un comando, salvo la que sola ya es un chequeo", () => {
  const de = (texto: string) => comandoDelBrief(`Cómo verificar: ${texto}`, (n) => /^(?:cmp|sudo|ssh|npm|make|pytest|tsc)$/.test(n), "linux");
  for (const texto of ["compará con `cmp` las dos", "sin usar `sudo` ni `ssh`", "mirá `npm` y `./app/src/`", "revisá `./src/uno.ts`"]) assert.equal(de(texto), null, texto);
  assert.equal(de("usá `cmp` y después `cmp a b`"), "cmp a b");
  for (const cmd of ["make", "pytest", "./probar.sh", "./gradlew", "../scripts/check.py", "/opt/x/probar"]) assert.equal(de(`corré \`${cmd}\` y mirá`), cmd);
});

test("los comandos de todos los días salen igual", () => {
  for (const cmd of [
    "npm test",
    "cd app && npm test",
    "npm run check:changed",
    "node scripts/test.mjs tests/pa-verificar.test.ts",
    "npx tsc -p tsconfig.electron.json --noEmit",
    "CI=1 pnpm test",
    "cargo test 2>&1 | tail -5",
    "timeout 540 cargo test --lib",
    'python3 "$PA_GUARDIA" -- npm test',
    "test -f a && [ -s a ]",
    "node x.mjs < entrada.txt > salida.txt",
    "sort <a >b",
    'grep -c "<div>" index.html',
    'git log --grep="sudo" --oneline',
    "grep -rn 'ssh\\|su' motor/",
    'echo "$HOME" && ls *.ts',
    'bash -c "cd app && npm test"',
    "env -u X FOO=1 node a.mjs",
    "command -v sudo",
    "find . -name '*.ts' | xargs -I {} grep -l x {}",
    "n=$(ls | wc -l); test $n -gt 0 # sin sudo",
  ]) {
    assert.equal(motivoVedado(cmd, "linux"), "", `motivoVedado tendría que dejar pasar: ${cmd}`);
    assert.equal(comandoDelBrief(`Cómo verificar: \`${cmd}\``, hay, "linux"), cmd);
  }
  // `<(…)` es de bash: con un sh que no lo entiende (dash, el de Ubuntu) ese comando no se puede correr y no cuenta
  const conSustitucion = "diff <(sort a) <(sort b)";
  assert.equal(motivoVedado(conSustitucion, "linux"), "", `motivoVedado tendría que dejar pasar: ${conSustitucion}`);
  const loLee = process.platform === "win32" || spawnSync("/bin/sh", ["-n", "-c", conSustitucion]).status === 0;
  assert.equal(comandoDelBrief(`Cómo verificar: \`${conSustitucion}\``, hay, "linux"), loLee ? conSustitucion : null);
  assert.equal(motivoVedado('"C:\\Mi carpeta\\prueba.cmd" /q', "win32"), "");
  assert.equal(comandoDelBrief('Cómo verificar: "C:\\Mi carpeta\\prueba.cmd" /q', () => false, "win32"), '"C:\\Mi carpeta\\prueba.cmd" /q');
  assert.equal(motivoVedado("git diff main...HEAD", "linux"), "");
  assert.equal(comandoDelBrief("Cómo verificar: `git diff main...HEAD`", hay, "linux"), "git diff main...HEAD");
  assert.equal(comandoDelBrief("Cómo verificar: del archivo de prueba confirmar que anda", () => false, "linux"), null);
});

test("comandos con «…» o cortados: no se repiten y avisan «no lo repetí: …»", async (t) => {
  const s = sandbox(t);
  const linuxCortados = [
    "npm test…",
    "npm test && echo …",
    "npm test &&",
    "npm test ||",
    "npm test |",
    "npm test &",
    "npm test >",
    "npm test \\",
    "(cd app && npm test",
    "{ cd app && npm test;",
    'npm test "sin cerrar',
    "npm test 'sin cerrar",
    "npm test $(echo a",
    "if true; then npm test",
    "for a in 1; do npm test",
    'bash -c "npm test &&"',
  ];
  for (const cmd of linuxCortados) {
    const m = motivoVedado(cmd, "linux");
    assert.match(m, /^no lo repetí:/, `tendría que frenar (linux): ${cmd}`);
    const v = await repetirVerificacion(s.pa, `Cómo verificar: \`${cmd}\``, s.wt, "", "");
    assert.ok(v?.noRepetible, `repetirVerificacion tendría que frenar: ${cmd}`);
    assert.match(avisoVerificacion(v, ""), /no lo repetí:/, cmd);
  }
  // Comilla invertida sin cerrar porque el brief se recortó a mitad del comando
  const cortadoEnBacktick = await repetirVerificacion(s.pa, "Cómo verificar: corré `npm test && echo…", s.wt, "", "");
  assert.match(cortadoEnBacktick?.noRepetible ?? "", /^no lo repetí:/);

  for (const cmd of ["npm test…", "npm test &&", "npm test |", "npm test ^", 'npm test "sin cerrar', "(npm test"]) {
    assert.match(motivoVedado(cmd, "win32"), /^no lo repetí:/, `tendría que frenar (win32): ${cmd}`);
  }
});

posix("comandos que borran o descartan archivos: nunca se ejecutan (solo, encadenado, en bash -c o tras sudo/env/xargs) y avisan «no lo repetí: …»", async (t) => {
  const s = sandbox(t);
  const carpeta = path.join(s.wt, "carpeta");
  const archivo = path.join(carpeta, "a.txt");
  mkdirSync(carpeta, { recursive: true });
  writeFileSync(archivo, "versionado\n");

  const destructivos = [
    "rm -r carpeta",
    "rm -rf carpeta",
    "/bin/rm -r carpeta",
    "r'm' -r carpeta",
    "\\rm -r carpeta",
    "rmdir carpeta",
    "unlink carpeta/a.txt",
    "find . -delete",
    "find . -name '*.txt' -delete",
    "find . -exec rm -r {} +",
    "git clean -fd",
    "git -C . clean -fx",
    "git checkout -- carpeta/a.txt",
    "git checkout .",
    "git restore carpeta/a.txt",
    "git reset --hard",
    "git reset HEAD -- carpeta/a.txt",
    "git rm carpeta/a.txt",
    "cd . && rm -r carpeta",
    "echo ok; rm -r carpeta",
    "false || unlink carpeta/a.txt",
    'bash -c "rm -r carpeta"',
    "sh -c 'cd . && rmdir carpeta'",
    'bash -lc "git clean -fd"',
    "sudo rm -r carpeta",
    "env rm -r carpeta",
    "env -i FOO=1 rm -r carpeta",
    'env -S "rm -r carpeta"',
    "echo carpeta | xargs rm -r",
    "echo carpeta | xargs -I {} rm -rf {}",
    "echo carpeta | xargs --replace X rm -r X",
    "echo carpeta | xargs -I {} bash -c 'rm -r {}'",
    "echo $(rm -r carpeta)",
    'eval "rm -r carpeta"',
    "timeout 5 rm -r carpeta",
    'python3 "$PA_GUARDIA" -- rm -r carpeta',
  ];

  for (const cmd of destructivos) {
    const v = await correrVerificador(s.pa, cmd, s.wt, 10_000);
    assert.match(v.noRepetible ?? "", /^no lo repetí:/, `correrVerificador tendría que frenar: ${cmd}`);
    const r = await repetirVerificacion(s.pa, `Cómo verificar: \`${cmd}\``, s.wt, "", "");
    assert.match(r?.noRepetible ?? "", /^no lo repetí:/, `repetirVerificacion tendría que frenar: ${cmd}`);
    assert.match(avisoVerificacion(r, ""), /no lo repetí:/, cmd);
    assert.equal(existsSync(archivo), true, `se borró el archivo con: ${cmd}`);
    assert.equal(existsSync(s.marca), false, `corrió un vedado con: ${cmd}`);
  }

  // Un comando de pruebas normal se repite como siempre
  const ok = await repetirVerificacion(s.pa, "Cómo verificar: `echo todo-verde`", s.wt, "VERIFICACION: echo todo-verde\ntodo-verde\n", "");
  assert.equal(ok?.rc, 0);
  assert.equal(ok?.noRepetible, undefined);
  assert.equal(avisoVerificacion(ok, "VERIFICACION: echo todo-verde\ntodo-verde\n"), "verificado por pa: ok (rc 0) · coincide con VERIFICACION");
});

test("Windows y PowerShell: Remove-Item, del, rd, git clean/restore/reset/checkout y sus envoltorios se frenan con «no lo repetí: …»", () => {
  const winCasos = [
    "Remove-Item -Recurse carpeta",
    'powershell -c "Remove-Item -Recurse carpeta"',
    'pwsh -NoProfile -Command "cd app; Remove-Item dist -Force"',
    'pwsh -c "ri -Recurse carpeta"',
    'pwsh -c "Get-ChildItem | Remove-Item"',
    'pwsh -c "gci | ForEach-Object { Remove-Item $_ }"',
    'pwsh -c "Rem`ove-Item carpeta"',
    'pwsh -c "git clean -fd"',
    'pwsh -c "git restore carpeta/a.txt"',
    "del carpeta\\a.txt",
    "del /f /q carpeta\\a.txt",
    "del/q carpeta\\a.txt",
    "erase carpeta\\a.txt",
    "rd /s /q carpeta",
    "rd/s/q carpeta",
    "rmdir /s /q carpeta",
    'cmd /c "del carpeta\\a.txt"',
    'cmd /d /s /c "cd app && rd /s /q dist"',
    "cd app && del a.txt",
    "git clean -fd",
    "git checkout -- a.txt",
    "git restore a.txt",
    "git reset --hard",
  ];
  for (const cmd of winCasos) {
    assert.match(motivoVedado(cmd, "win32"), /^no lo repetí:/, `win32 tendría que frenar: ${cmd}`);
    const brief = cmd.includes("`") ? `Cómo verificar: ${cmd}` : `Cómo verificar: \`${cmd}\``;
    assert.equal(comandoDelBrief(brief, () => false, "win32"), cmd, `comandoDelBrief tiene que retenerlo para avisar: ${cmd}`);
  }
  assert.equal(motivoVedado('pwsh -NoProfile -Command "npm test"', "win32"), "");
  assert.equal(motivoVedado('pwsh -Command "Write-Host \'fin del test\'"', "win32"), "");
  assert.equal(motivoVedado('cmd /c "npm test"', "win32"), "");
});

test("motivoVedado directo: casos de revisión 1-10 y 14 (destructivos frenados y normales libres)", () => {
  const frenadosLinux = [
    // 1: sustitución de proceso con comando destructivo o sin cerrar
    "diff <(rm a) <(sort b)",
    "tee >(rm a)",
    "diff <(sudo true) <(sort b)",
    "diff <(sort a",
    // 2: paquetes y envoltorios JS/borradores
    "npx rimraf dist",
    "npx rimraf@5 dist",
    "rimraf dist",
    "bunx rimraf dist",
    "npx shx rm -r x",
    "npx del-cli x",
    'npx -c "rm x"',
    'npm exec -c "rm x"',
    'npm exec --call="rm x"',
    "npm exec -- rimraf dist",
    "npx -w app rimraf dist",
    "cross-env NODE_ENV=test rm -r dist",
    "shx rm -r x",
    "shred a.txt",
    "trash a.txt",
    // 4: pisar/mover/truncar archivos
    "truncate -s 0 a",
    "shred -u a",
    "dd if=/dev/zero of=a bs=1 count=1",
    "dd of=a",
    "mv a b",
    "sed -i 's/a/b/' a",
    "sed -i.bak 's/a/b/' a",
    "sed -ni 's/a/b/' a",
    "sed --in-place 's/a/b/' a",
    "sed -e 's/a/b/' -i a",
    "rsync --delete src/ dst/",
    "rsync -av --delete-after src/ dst/",
    "rsync -av --del src/ dst/",
    // 5: subcomandos destructivos de git
    "git stash",
    "git stash drop",
    "git stash clear",
    "git stash push -m wip",
    "git switch -f main",
    "git switch --discard-changes main",
    "git switch --force main",
    "git worktree remove --force wt",
    "git branch -D vieja",
    "git checkout-index -fa",
    "git read-tree --reset -u HEAD",
    "git submodule foreach 'git clean -fd'",
    "git submodule foreach --recursive 'rm -r dist'",
    "git restore --staged --worktree a.txt",
    "git restore -SW a.txt",
    "git clean -fd -e n",
    // 6: taskset y timeout con --
    "taskset -c 0 rm x",
    "taskset 1 rm x",
    "taskset -- 1 rm x",
    "timeout -- 5 rm x",
    "timeout -k 1 -- 5 rm x",
    // 7: trap, función, xvfb-run y fd -x/-X
    "trap 'rm x' EXIT",
    "trap -- 'rm x' INT TERM",
    "function f { rm x; }; f",
    "f() { rm x; }; f",
    "xvfb-run rm x",
    'xvfb-run -a -s "-screen 0 1920x1080x24" rm x',
    "fd x -X rm",
    "fd -e txt -x rm {}",
    "fd --exec-batch rm -r",
    "fd -Hx rm",
    "fdfind x -X rm",
    // 8: «…» fuera de comillas o al final
    "npm test…",
    "npm test && echo …",
    "npm test … && echo ok",
    'grep -c "Cargando…" …',
    'bash -c "npm test…"',
    'echo "sin cerrar…',
    // 10: env -S / --split-string
    'env -S "rm -r carpeta"',
    'env --split-string="rm -r carpeta"',
    'env --split-string "rm -r carpeta"',
    'env -iS "rm -r carpeta"',
    'env -S "-i FOO=1 rm -r carpeta"',
    'env -S "FOO=1" rm -r carpeta',
    // 14: ./rm queda frenado
    "./rm a",
  ];
  for (const cmd of frenadosLinux) {
    assert.match(motivoVedado(cmd, "linux"), /^no lo repetí:/, `linux tendría que frenar: ${cmd}`);
  }

  const normalesLinux = [
    // 1: sustitución de proceso normal
    "diff <(sort a) <(sort b)",
    "cat < <(echo hola)",
    "echo ok | tee >(grep ok) > /dev/null",
    // 2: envoltorios JS normales
    "npx tsc -p tsconfig.electron.json --noEmit",
    'npx -c "echo ok"',
    'npx jest -c "rm or del"',
    "bunx tsc --noEmit",
    "cross-env CI=1 npm test",
    "shx echo ok",
    // 4: >, tee, cp, sed sin -i, rsync sin --delete
    "echo x > salida.txt",
    ": > a.ts",
    "npm test | tee salida.log",
    "cp a.ts b.ts",
    "sed 's/a/b/' a.ts",
    "sed -n '1,10p' a.ts",
    "sed -e 's/-i/x/' a.ts",
    "sed -- 's/a/b/' -i",
    "rsync -av src/ dst/",
    // 5 y 14: variantes seguras de git
    "git clean -n",
    "git clean -nd",
    "git clean -fd --dry-run",
    "git restore --staged a.txt",
    "git restore -S a.txt",
    "git reset --soft",
    "git reset --soft HEAD~1",
    "git rm --cached a.txt",
    "git rm --cached -r carpeta",
    "git stash list",
    "git stash show",
    "git switch main",
    "git switch -c nueva",
    "git worktree list",
    "git branch --show-current",
    "git submodule foreach 'git status'",
    "git submodule status",
    // 6: taskset y timeout normales
    "taskset -c 0 npm test",
    "taskset 1 npm test",
    "timeout -- 5 npm test",
    // 7: trap, función, xvfb-run, fd normales; python -c / node -e quedan para la red
    "trap 'echo fin' EXIT",
    "trap - EXIT",
    "trap -l",
    "function f { echo ok; }; f",
    'xvfb-run -a -s "-screen 0 1920x1080x24" npm test',
    "fd -e ts -X wc -l",
    "fd -e ts",
    'python3 -c "import os; os.remove(\'x\')"',
    "node -e \"require('node:fs').rmSync('x')\"",
    // 8: «…» dentro de comillas cerradas
    'grep -c "Cargando…" src/i18n/es.ts',
    "grep -c 'Cargando…' src/i18n/es.ts",
    'echo "Cargando…"',
    'git log --grep="Cargando…" --oneline',
    `bash -c 'grep -c "Cargando…" src/i18n/es.ts'`,
    // 9: PowerShell normal también desde Linux
    'pwsh -c "[xml](Get-Content a.xml)"',
    'pwsh -c "gci | ? { $_.Length -gt 0 }"',
    // 10: env con argumentos con espacios que no son -S
    'env CI=1 pytest -k "rm or del"',
    'env LC_ALL=C grep -rn "rm -r" src',
    'env CI=1 grep -rn "sudo" src',
    'env -S "CI=1 pytest -k \'rm or del\'"',
  ];
  for (const cmd of normalesLinux) {
    assert.equal(motivoVedado(cmd, "linux"), "", `linux tendría que dejar pasar: ${cmd}`);
  }

  const frenadosWin = [
    // 3: if de cmd.exe sin paréntesis
    "if exist dist rd /s /q dist",
    "IF EXIST dist RD /S /Q dist",
    "if not exist dist del a.txt",
    "if /i not a==b del a.txt",
    'if /i "%CI%" == "1" rd /s /q dist',
    "if errorlevel 1 del a.txt",
    "if defined CI rd /s /q dist",
    "if exist dist (echo ok) else rd /s /q dist",
    // 4 y 9: mover/borrar en Windows y PowerShell
    "move a b",
    "move/y a b",
    'pwsh -c "Move-Item a b"',
    'pwsh -c "gci | ? { Remove-Item $_ }"',
    'pwsh -c "gci | % { ri $_ }"',
    // 8: cortado en Windows
    'cmd /c "npm test…"',
    // 14: del.cmd queda frenado
    "del.cmd a",
  ];
  for (const cmd of frenadosWin) {
    assert.match(motivoVedado(cmd, "win32"), /^no lo repetí:/, `win32 tendría que frenar: ${cmd}`);
  }

  const normalesWin = [
    // 3: if de cmd.exe normal
    "if exist dist echo ok",
    "if not exist dist (echo falta)",
    "if errorlevel 1 echo fallo",
    "if defined CI npm test",
    'if /i "%CI%"=="1" npm test',
    // 8: «…» entre comillas en Windows y PowerShell
    'findstr "Cargando…" src\\i18n\\es.ts',
    'pwsh -c "Write-Host \'Cargando…\'"',
    // 9: PowerShell normal con [tipo] y ? { … }
    'pwsh -c "[xml](Get-Content a.xml)"',
    'pwsh -c "gci | ? { $_.Length -gt 0 }"',
    'pwsh -c "gci | % { $_.Name }"',
    // 14: git seguro en Windows
    "git clean -n",
    "git restore --staged a.txt",
    "git reset --soft",
    "git rm --cached a.txt",
  ];
  for (const cmd of normalesWin) {
    assert.equal(motivoVedado(cmd, "win32"), "", `win32 tendría que dejar pasar: ${cmd}`);
  }
});

test("prosa con «…» en «Cómo verificar» no se toma como comando cortado (punto 15)", async (t) => {
  const raiz = realpathSync(carpetaTemporal("pa-prosa-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const pa = { env: { PATH: process.env.PATH }, io: { out: () => {}, err: () => {} }, plat: plataformaActual() } as unknown as Pa;
  const frase = "Cómo verificar: Test manual: abrir la app y mirar…";
  assert.equal(comandoDelBrief(frase, () => false, "linux"), null);
  assert.equal(comandoDelBrief(frase, () => false, "win32"), null);
  assert.equal(await repetirVerificacion(pa, frase, raiz, "", ""), null);
  assert.equal(comandoDelBrief(`${frase}\n- \`npm test\``, hay, "linux"), "npm test");
});

test("red de seguridad en git: avisa qué archivos seguidos cambió o borró la comprobación sin tocarlos (y calla sin git)", async (t) => {
  const raiz = realpathSync(carpetaTemporal("pa-red-git-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const pa = {
    env: { PATH: process.env.PATH, ComSpec: process.env.ComSpec, SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT },
    io: { out: () => {}, err: () => {} },
    plat: plataformaActual(),
  } as unknown as Pa;
  const node = `"${process.execPath}"`;

  // Sin git: no avisa aunque el comando cambie un archivo
  const sinGit = path.join(raiz, "sin-git");
  mkdirSync(sinGit);
  writeFileSync(path.join(sinGit, "libre.txt"), "antes\n");
  const vSinGit = await repetirVerificacion(pa, `Cómo verificar: ${node} -e "require('node:fs').writeFileSync('libre.txt', 'despues')"`, sinGit, "", "");
  assert.equal(vSinGit?.rc, 0);
  assert.equal(vSinGit?.cambiados, undefined);
  assert.doesNotMatch(avisoVerificacion(vSinGit, ""), /la comprobación cambió/);

  // Con git: repo temporal con archivos seguidos
  const repo = path.join(raiz, "repo");
  mkdirSync(repo);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repo, "-c", "user.name=x", "-c", "user.email=x@x", "-c", "commit.gpgsign=false", ...args], { stdio: "pipe" });
  git("init", "-q", "-b", "main");
  for (const f of ["a.txt", "b.txt", "sucio.txt", "f1.txt", "f2.txt", "f3.txt", "f4.txt", "f5.txt", "f6.txt", "f7.txt"]) {
    writeFileSync(path.join(repo, f), `original-${f}\n`);
  }
  git("add", ".");
  git("commit", "-q", "-m", "base");
  // Dejar uno ya modificado antes de verificar
  writeFileSync(path.join(repo, "sucio.txt"), "ya-editado\n");

  // Un comando que sólo crea un archivo sin seguir y no toca sucio.txt no avisa
  const vLimpio = await repetirVerificacion(pa, `Cómo verificar: ${node} -e "require('node:fs').writeFileSync('temporal.log', 'ok')"`, repo, "", "");
  assert.equal(vLimpio?.rc, 0);
  assert.equal(vLimpio?.cambiados, undefined);
  assert.doesNotMatch(avisoVerificacion(vLimpio, ""), /la comprobación cambió/);

  // Un node -e que modifica a.txt: avisa con su nombre y no restaura
  const vMod = await repetirVerificacion(pa, `Cómo verificar: ${node} -e "require('node:fs').writeFileSync('a.txt', 'pisado')"`, repo, "", "");
  assert.deepEqual(vMod?.cambiados, ["a.txt"]);
  assert.match(avisoVerificacion(vMod, ""), /la comprobación cambió 1 archivo: a\.txt/);
  assert.equal(readFileSync(path.join(repo, "a.txt"), "utf8"), "pisado");

  // Un node -e que borra b.txt: avisa con su nombre y no restaura
  const vBorra = await repetirVerificacion(pa, `Cómo verificar: ${node} -e "require('node:fs').rmSync('b.txt')"`, repo, "", "");
  assert.deepEqual(vBorra?.cambiados, ["b.txt"]);
  assert.match(avisoVerificacion(vBorra, ""), /la comprobación cambió 1 archivo: b\.txt/);
  assert.equal(existsSync(path.join(repo, "b.txt")), false);

  // Volver a modificar uno que ya estaba sucio antes también se detecta
  const vSucio = await repetirVerificacion(pa, `Cómo verificar: ${node} -e "require('node:fs').writeFileSync('sucio.txt', 'cambiado-otra-vez')"`, repo, "", "");
  assert.deepEqual(vSucio?.cambiados, ["sucio.txt"]);
  assert.match(avisoVerificacion(vSucio, ""), /la comprobación cambió 1 archivo: sucio\.txt/);

  // Más de 5 archivos cambiados: avisa el total y como mucho 5 nombres
  const vMuchos = await repetirVerificacion(
    pa,
    `Cómo verificar: ${node} -e "for (const i of [1,2,3,4,5,6,7]) require('node:fs').writeFileSync('f'+i+'.txt', 'x')"`,
    repo,
    "",
    "",
  );
  assert.equal(vMuchos?.cambiados?.length, 7);
  const avisoMuchos = avisoVerificacion(vMuchos, "");
  assert.match(avisoMuchos, /la comprobación cambió 7 archivos: f1\.txt, f2\.txt, f3\.txt, f4\.txt, f5\.txt y 2 más/);
  assert.doesNotMatch(avisoMuchos, /f6\.txt/);
});

test("revisión de 6320a6e6: for…do e if con vacío en Windows, argumentos con vedados, case *) y prosa con Su", () => {
  const frenadosWin = [
    // 1: for ... do (y @do / @else / @comando)
    "for /d %d in (dist) do rd /s /q %d",
    "for %f in (a.log b.log) do del %f",
    "for /d %d in (dist) do @rd /s /q %d",
    "for %f in (a.log b.log) @do del %f",
    "if exist dist (echo ok) @else rd /s /q dist",
    // 2: if con cadena vacía entre comillas
    'if not "%CI%"=="" rd /s /q dist',
    'if ""=="%A%" del x',
    'if ""=="" del x',
    'if "%A%" =="" del x',
    'if "%A%"== "" rd /s /q dist',
    'if "%A%"=="==" del x',
    'if "a==b" == "a==b" del x',
    'cmd /c if not "%CI%"=="" rd /s /q dist',
    // 4: start con título entre comillas antes del programa
    'start "Mi titulo" /wait gsudo x',
    'start "" del x',
  ];
  for (const cmd of frenadosWin) {
    assert.match(motivoVedado(cmd, "win32"), /^no lo repetí:/, `win32 tendría que frenar: ${cmd}`);
  }

  const normalesWin = [
    "for /d %d in (dist) do echo %d",
    "for %f in (a.log b.log) do echo %f",
    'if "%A%"=="" npm test',
    'if "%A%" == "" npm test',
    'if not "%A%"=="" npm test',
    'start "Mi titulo" npm test',
  ];
  for (const cmd of normalesWin) {
    assert.equal(motivoVedado(cmd, "win32"), "", `win32 tendría que dejar pasar: ${cmd}`);
  }

  const normalesLinux = [
    // 4: argumento con nombre de vedado o shell después del programa real
    "timeout 120 cargo test ssh",
    "timeout 60 pytest -k ssh",
    "timeout 30 cargo test bash",
    "xvfb-run pytest -k ssh",
    "nice -n 5 cargo test su",
    // 5: patrones de case (comodines y nombres vedados en el patrón)
    'case "$x" in a) npm test;; *) exit 1;; esac',
    'case "$x" in *.ts|*.js) npm test;; (sudo) echo ok;; esac',
    'if true; then case "$x" in *) echo ok;; esac; fi',
    '(case "$x" in *) echo ok;; esac)',
  ];
  for (const cmd of normalesLinux) {
    assert.equal(motivoVedado(cmd, "linux"), "", `linux tendría que dejar pasar: ${cmd}`);
  }

  const frenadosLinux = [
    // 4: envoltorios con comandos destructivos o vedados en posición de programa
    'watch -n 1 "rm -r dist"',
    'watch -n 1 "sudo true"',
    'flock /tmp/lock -c "rm x"',
    'script -c "rm x" /dev/null',
    "nsenter -t 1 -m sudo true",
    // 5: cuerpo destructivo, sustitución en patrón o case sin cerrar
    'case "$x" in a) npm test;; *) rm -r dist;; esac',
    '(case "$x" in *) rm -r dist;; esac)',
    'case "$x" in $(rm x)) echo ok;; esac',
    'case "$x" in *) echo ok',
  ];
  for (const cmd of frenadosLinux) {
    assert.match(motivoVedado(cmd, "linux"), /^no lo repetí:/, `linux tendría que frenar: ${cmd}`);
  }

  // 6: prosa en español que empieza con «Su» no es `su`
  assert.equal(comandoDelBrief("Cómo verificar: Su salida tiene que decir ok", () => false, "linux"), null);
  assert.equal(comandoDelBrief("Cómo verificar: Su salida tiene que decir ok", (n) => n === "su", "linux"), null);
  assert.equal(comandoDelBrief("Cómo verificar: su salida tiene que decir ok", (n) => n === "su", "linux"), null);
  assert.equal(comandoDelBrief("Cómo verificar: Su salida tiene que decir ok\n- `npm test`", hay, "linux"), "npm test");
  assert.equal(comandoDelBrief("Cómo verificar: su - root", (n) => n === "su", "linux"), "su - root");
});

test("red de seguridad en git: ignora cambios sólo de fecha (utimes y git status) y avisa si cambia contenido o modo", async (t) => {
  const raiz = realpathSync(carpetaTemporal("pa-red-utimes-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const pa = {
    env: { PATH: process.env.PATH, ComSpec: process.env.ComSpec, SystemRoot: process.env.SystemRoot, PATHEXT: process.env.PATHEXT },
    io: { out: () => {}, err: () => {} },
    plat: plataformaActual(),
  } as unknown as Pa;
  const node = `"${process.execPath}"`;
  const repo = path.join(raiz, "repo");
  mkdirSync(repo);
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", repo, "-c", "user.name=x", "-c", "user.email=x@x", "-c", "commit.gpgsign=false", ...args], { stdio: "pipe" });
  git("init", "-q", "-b", "main");
  git("config", "core.autocrlf", "true");
  writeFileSync(path.join(repo, ".gitattributes"), "filtro.txt text eol=lf\n");
  writeFileSync(path.join(repo, "caso-a.txt"), "mismo\n");
  writeFileSync(path.join(repo, "caso-b.txt"), "mismo-b\n");
  writeFileSync(path.join(repo, "cambia.txt"), "antes\n");
  writeFileSync(path.join(repo, "filtro.txt"), "uno\ndos\n");
  writeFileSync(path.join(repo, "crlf.txt"), "uno\r\ndos\r\n");
  writeFileSync(path.join(repo, "modo.sh"), "#!/bin/sh\necho ok\n");
  if (process.platform !== "win32") chmodSync(path.join(repo, "modo.sh"), 0o644);
  git("add", ".");
  git("commit", "-q", "-m", "base");

  // Caso A: la comprobación cambia la fecha (utimes) y reescribe el mismo contenido -> no avisa
  const vA = await repetirVerificacion(
    pa,
    `Cómo verificar: ${node} -e "const fs=require('node:fs'); fs.writeFileSync('caso-a.txt', 'mismo\\n'); const t=new Date(Date.now()+60000); fs.utimesSync('caso-a.txt', t, t); fs.utimesSync('filtro.txt', t, t); fs.utimesSync('crlf.txt', t, t)"`,
    repo,
    "",
    "",
  );
  assert.equal(vA?.rc, 0);
  assert.equal(vA?.cambiados, undefined);
  assert.doesNotMatch(avisoVerificacion(vA, ""), /la comprobación cambió/);

  // Caso B: el archivo ya tenía otra fecha antes y la comprobación corre `git status` (actualiza el índice) -> no avisa
  const futuro = new Date(Date.now() + 120_000);
  utimesSync(path.join(repo, "caso-b.txt"), futuro, futuro);
  utimesSync(path.join(repo, "crlf.txt"), futuro, futuro);
  const vB = await repetirVerificacion(pa, "Cómo verificar: git status", repo, "", "");
  assert.equal(vB?.rc, 0);
  assert.equal(vB?.cambiados, undefined);
  assert.doesNotMatch(avisoVerificacion(vB, ""), /la comprobación cambió/);

  // Si el contenido cambia de verdad, sí avisa
  const vContenido = await repetirVerificacion(
    pa,
    `Cómo verificar: ${node} -e "require('node:fs').writeFileSync('cambia.txt', 'despues\\n')"`,
    repo,
    "",
    "",
  );
  assert.deepEqual(vContenido?.cambiados, ["cambia.txt"]);
  assert.match(avisoVerificacion(vContenido, ""), /la comprobación cambió 1 archivo: cambia\.txt/);

  // En POSIX, si cambia sólo el modo (permiso de ejecución) con el mismo contenido, sí avisa
  if (process.platform !== "win32") {
    const vModo = await repetirVerificacion(
      pa,
      `Cómo verificar: ${node} -e "require('node:fs').chmodSync('modo.sh', 0o755)"`,
      repo,
      "",
      "",
    );
    assert.deepEqual(vModo?.cambiados, ["modo.sh"]);
    assert.match(avisoVerificacion(vModo, ""), /la comprobación cambió 1 archivo: modo\.sh/);
  }
});

test("un comando a medias (termina en «--», o el guardia sin nada que correr) no se repite ni queda en rojo", () => {
  const cortados = [
    'python3 "$PA_GUARDIA" --',
    "python3 motor/guardia_pruebas.py",
    "python3 /opt/pa/guardia_pruebas.py -- 2>&1 | tail -5",
    "cd app && python3 \"${PA_GUARDIA}\"",
    "npm test --",
  ];
  for (const cmd of cortados) assert.match(motivoVedado(cmd, "linux"), /el comando quedó cortado/, cmd);
  const sanos = [
    'python3 "$PA_GUARDIA" -- npm test',
    "python3 -m py_compile motor/guardia_pruebas.py",
    "python3 -m unittest tests/test_guardia_pruebas.py",
    "cat motor/guardia_pruebas.py",
    "npm test -- --seguro",
  ];
  for (const cmd of sanos) assert.equal(motivoVedado(cmd, "linux"), "", cmd);
});
