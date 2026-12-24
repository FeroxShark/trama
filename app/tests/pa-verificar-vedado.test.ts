// Lo que pa no corre nunca al repetir una verificación (tableros 3220 y 3213). Los vedados son programas falsos en un PATH temporal que dejan una
// marca: el sudo de la máquina no se toca, y las rutas como /usr/bin/… sólo se miran con `comandoDelBrief`, que no corre nada.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { comandoDelBrief, correrVerificador, repetirVerificacion } from "../electron/cli/pa/verificar.ts";

const VEDADOS = ["sudo", "sudoedit", "su", "doas", "pkexec", "run0", "runuser", "ssh", "scp", "sftp", "passwd", "runas", "gsudo"];
const posix = process.platform === "win32" ? test.skip : test;

/** Los vedados falsos van primero en el PATH. */
function sandbox(t: TestContext) {
  const raiz = realpathSync(mkdtempSync(path.join(os.tmpdir(), "pa-vedado-")));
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
  ]) assert.equal(comandoDelBrief(`Cómo verificar: \`${cmd}\``, hay, "linux"), cmd);
  // `<(…)` es de bash: con un sh que no lo entiende (dash, el de Ubuntu) ese comando no se puede correr y no cuenta
  const conSustitucion = "diff <(sort a) <(sort b)";
  const loLee = process.platform === "win32" || spawnSync("/bin/sh", ["-n", "-c", conSustitucion]).status === 0;
  assert.equal(comandoDelBrief(`Cómo verificar: \`${conSustitucion}\``, hay, "linux"), loLee ? conSustitucion : null);
  assert.equal(comandoDelBrief('Cómo verificar: "C:\\Mi carpeta\\prueba.cmd" /q', () => false, "win32"), '"C:\\Mi carpeta\\prueba.cmd" /q');
});
