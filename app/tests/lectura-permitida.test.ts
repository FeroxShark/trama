// `pa --leer`: qué comandos puede correr un lector (motor/hooks/lectura.mjs). Una lista de lo permitido, pedazo por pedazo. Los
// comandos de este archivo son texto para la guardia: ninguno se ejecuta, salvo los de git del último test, en un repo temporal.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { POSIX } from "./plataforma.ts";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { LARGO_MAXIMO, partir, revisarLectura } from "../../motor/hooks/lectura.mjs";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { guardiaLectura, guardiasWorker } from "../../motor/hooks/guardias-worker.mjs";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { coincide } from "../../motor/hooks/reglas-worker.mjs";

type Opciones = { powershell?: boolean; estricto?: boolean; largo?: number };
const motivo = (cmd: string, o?: Opciones) => revisarLectura(cmd, o) as string | null;
const pasan = (lista: string[], o?: Opciones) => lista.forEach((c) => assert.equal(motivo(c, o), null, `tendría que pasar: ${c}`));
const frenan = (lista: string[], o?: Opciones) => lista.forEach((c) => assert.notEqual(motivo(c, o), null, `tendría que frenar: ${c}`));

test("medir: wc, jq, grep, du, stat, sort y git, con tuberías y encadenados", () => {
  pasan([
    "wc -l app/src/*.ts",
    "wc -c < notas.md",
    "ls -la docs; echo ---; wc -l docs/*.md",
    "cd app && grep -rn 'TRAMA_PA' electron --include=*.ts | head -8",
    "jq '.scripts | keys[]' package.json | sort | uniq -c | sort -rn -k1,1 | head",
    "jq -r '.a[] | select(.b > 3) | .c' datos.json",
    "du -sh node_modules 2>/dev/null | cut -f1",
    "stat -c '%s %n' README.md 2>&1",
    "find . -name '*.ts' -not -path './node_modules/*' -size +20k -printf '%s %p\\n' | sort -rn",
    "find . \\( -name a -o -name b \\) -print0 | xargs -0 wc -l",
    "git ls-files '*.ts' | xargs wc -l | tail -1",
    "sed -n '10,20p' a.ts",
    "sed -n '/^test(/p;$p' a.ts",
    "sed -E 's/^ +//; s|a/b|c|g' a.ts",
    "awk -F, '{ s += $2 } END { print s, NR }' datos.csv",
    "rg -n --type ts 'foo|bar' app/src",
    "LC_ALL=C sort -u lista.txt",
    "git log --oneline -5 > /dev/null",
    "# cuántas líneas\nwc -l a.ts\n",
    "tablero listar --proyecto trama",
    "tablero ver 12",
    "date +%F",
  ]);
});

test("git de lectura: el texto entre comillas no corta el comando y `--` sigue andando", () => {
  pasan([
    'git -C "carpeta con espacios" grep -nE "uno|dos;tres" main -- app motor',
    "git log --oneline -i --grep='dsh\\|acp' | head -8; git status",
    "git diff --stat main...rama && git log --oneline main..rama",
    "git show 'HEAD:app/a.ts' | grep -c x",
    "git show stash@{0}",
    "git log -SFOO -- *.ts",
    "git diff --text",
    "git rev-list --count --filter=blob:none HEAD",
    "git -c color.ui=never -c core.quotepath=off ls-files",
    "git branch -a --sort=-committerdate --format='%(refname)'",
    "git branch --contains abc",
    "git tag",
    "git tag -l 'v*' --sort=-v:refname",
    "git remote -v",
    "git config --get remote.origin.url",
    "git reflog -5",
    "git for-each-ref refs/heads",
  ]);
});

test("lo que escribe o ejecuta no pasa, en ningún pedazo", () => {
  frenan([
    "git log > salida.txt",
    "git log >> salida.txt",
    "ls &> x",
    "ls >| x",
    "wc -l a | tee b",
    "ls; touch x",
    "ls && node x.js",
    "ls || sh x",
    "ls\ntouch x",
    "ls & touch x",
    "ls |& tee x",
    "echo $(touch x)",
    "echo \"$(touch x)\"",
    "echo `touch x`",
    "cat <(touch x)",
    "cat <<EOF\nx\nEOF",
    "(touch x)",
    "{ touch x; }",
    "! touch x",
    "PATH=/tmp ls",
    "FOO=1 ls",
    "./wc x",
    "/tmp/wc x",
    "find . -name x -delete",
    "find . -exec cat {} +",
    "find . -execdir cat {} +",
    "find . -ok cat {} +",
    "find . -fprint x",
    "find . '-delete'",
    "find . \\-delete",
    "find .${IFS}-delete",
    "find . -{name,delete}",
    "find {.,-delete}",
    "find {0},-delete}",
    "find *",
    "sort -o x a",
    "sort -ro x a",
    "sort --output=x a",
    "sort --compress-program=./x a",
    "uniq a b",
    "uniq -- -c -d",
    "sed -i s/a/b/ x",
    "sed -n -i p x",
    "sed 'w x' a",
    "sed 's/a/b/w x' a",
    "sed 's/a/b/e' a",
    "sed 'e touch x' a",
    "sed -f x a",
    "sed -n p -e 'w x' a",
    "awk '{ print > \"x\" }' a",
    "awk '{ print | \"sh\" }' a",
    "awk 'BEGIN { system(\"x\") }'",
    "awk -i inplace '{ print }' a",
    "awk -f x a",
    "rg --pre ./x a",
    "rg --pre=./x a",
    "tree -o x",
    "date -s 2020-01-01",
    "date 010100002020",
    "xargs touch",
    "ls | xargs -I{} sh -c '{}'",
    "ls | xargs find",
    "python3 -c 'print(1)'",
    "node -e 1",
    "tee x",
    "printf -v PATH /tmp",
    "curl https://ejemplo.invalid",
    "cat < /dev/tcp/ejemplo.invalid/80",
    "ls # ' \n touch x '",
    "tablero agregar x",
    "pa demo tarea",
    "echo $SECRETO",
    "ls 'sin cerrar",
    "",
    "   ",
  ]);
});

test("git que escribe o que corre ayudantes no pasa, tampoco abreviado, pegado ni después de un `--` que no separa", () => {
  frenan([
    "git commit -m x",
    "git -c core.pager=./x log",
    "git -c diff.external=./x diff",
    "git --exec-path=. log",
    "git -p log",
    "git diff --output=x",
    "git diff --outpu=x",
    "git diff --ext-diff",
    "git log -p --ext",
    "git log --textconv",
    "git log --show-signature",
    "git log --format=%G?",
    "git cat-file --filters HEAD:a",
    "git grep -Oless x",
    "git grep -nOless x",
    "git grep --open-files-in-pager=less x",
    "git grep -e -- -Oless x",
    "git log -S -- --output=x",
    "git log *",
    "git branch nueva",
    "git branch -v nueva",
    "git branch --verbose nueva",
    "git branch -d x",
    "git branch -r --del origin/x",
    "git branch --list --delete x",
    "git tag nuevo",
    "git tag -n3 nuevo",
    "git tag -d v1",
    "git remote add x y",
    "git remote show origin",
    "git config user.name x",
    "git config --get user.name --unset",
    "git reflog expire --all",
    "git reflog -n5 expire --all",
    "git stash pop",
    "git worktree add x",
    "git notes add -m x",
    "git ls-remote origin",
    "git fetch",
    "git archive HEAD",
    "git merge-tree --write-tree a b",
    "git lg",
  ]);
});

test("PowerShell: sus cmdlets de lectura pasan; bloques, subexpresiones y comillas tipográficas, no", () => {
  const ps = { powershell: true };
  pasan([
    "Get-Content C:\\Users\\Ana\\a.ts | Measure-Object -Line",
    "Get-ChildItem -Recurse -Filter *.ts | Sort-Object Length -Descending | Select-Object -First 5",
    "Select-String -Path 'src\\*.ts' -Pattern 'foo;bar' 2>$null",
    'gc "$env:LOCALAPPDATA\\trama\\a.json"; git log --oneline -3',
    "git -C 'C:\\Mis Cosas\\repo' status",
    "Get-ChildItem | Where-Object Length -gt 1000",
    "cat 'it''s.md'",
  ], ps);
  frenan([
    "Get-Content a > b",
    "Remove-Item a",
    "ls | % { rm $_ }",
    "ls | ForEach-Object Delete",
    "Get-Content (Remove-Item a)",
    "[IO.File]::Delete('a')",
    "& ./x.ps1",
    ". ./x.ps1",
    "Set-Content a b",
    "ls | Out-File x",
    "ls | Tee-Object x",
    "echo “a” ; rm x “",
    "cat ’a; rm x’",
    "cat a`\n; rm x",
    "$x = 1",
    "sort.exe /O x y",
    "Get-Date; Stop-Process 1",
    "ls @args",
  ], ps);
});

test("agy en Windows (no se sabe qué terminal corre): nada especial, ni entre comillas", () => {
  const e = { estricto: true };
  pasan(["git log --oneline | head -5", "wc -l a.ts", 'git -C "C:/Mis Cosas" status'], e);
  frenan(["echo 'a & del x'", "echo 'a | del x'", "git log; git status", "sort /O x y", "echo %PATH%", "echo ^& x"], e);
});

// ---------------------------------------------------------------- lo que cada terminal lee distinto

test("lo que la terminal lee distinto de la guardia no pasa: modificadores de zsh, comodines que se vuelven dos palabras, números pegados", () => {
  frenan([
    // zsh cambia el valor: con `:s` le entrega `-delete` a find. También entre comillas, y con subíndices.
    "find . $HOME:s,/home/ana,-delete,",
    'find . "$HOME:s,/home/ana,-delete,"',
    "sort $HOME:s,/home/ana,-ox, a",
    "find . $HOME[1]",
    'find . "$HOME[1,3]"',
    "cat $HOME:h",
    // zsh: $=x, $~x, $+x y $^x son la variable x.
    "echo $=SECRETO",
    'echo "$~SECRETO"',
    "echo $+SECRETO $^SECRETO",
    // Un comodín puede dar dos archivos, y el segundo de uniq se escribe.
    "uniq a*",
    "uniq ./*.txt",
    "uniq a?",
    "uniq -c [ab]",
    "uniq a<1-2>",
    // … o una opción, o el programa.
    "git log -*",
    "find . -[d]elete",
    "git -C a* log",
    "xargs -I x* cat",
    "sed s,a,*, x",
    "sed -e p* a",
    "awk -v a* 1 b",
    "date -d a*",
    // `12>` es la salida 12 para bash y un argumento más para zsh.
    "uniq a 12>/dev/null",
    "find {.,-delete,\"\n\"}",
    "find\u00a0. -name x",
    "ls >&2\u00a0", // para bash es el archivo «2 »
    // La barra al final del renglón une antes de leer: `$(…)` y otra variable.
    'echo "$\\\n(touch x)"',
    "echo $HOME\\\n_SECRETO",
    "echo $\\\nSECRETO",
    "ls a\u2003b",
    "ls a\fb",
  ]);
  pasan([
    "ls $HOME/.config ${HOME}/x \"$HOME/x y\" $PWD",
    'echo "${HOME}: x"',
    "grep -c 'a\u00a0b' notas.md",
    'grep -E "^a$|b$|[0-9$]" notas.md',
    "wc -l a 2>/dev/null",
    "rg --glob=*.ts foo app",
    "wc -l a \\\n  b",
    "sort a*",
  ]);
});

test("git: un nombre después de `--` también crea la rama o el tag", () => {
  frenan(["git branch -- nueva", "git tag -- nuevo", "git branch --sort=refname -- nueva", "git tag -- -x", "git remote -- add x y", "git config -- a.b c"]);
  pasan(["git branch --list -- 'a*'", "git tag -l -- 'v*'", "git log -- a.ts", "git stash show -p stash@{0}"]);
});

test("lecturas comunes que se frenaban: números negativos de find, el valor de `uniq -f` y las llaves de sed", () => {
  pasan([
    "find . -mtime -1",
    "find . -size -10k",
    "find . -mmin -60",
    "find . -newermt '-1 day' -name '*.ts'",
    "uniq -f 1 a",
    "uniq -cf 1 a",
    "uniq --skip-fields 1 a",
    "sed -n '/a/{p;q}' x",
    "sed -n '/a/{p;q;}' x",
    "sed -n '/a/,/b/{/c/{p};s/x/y/p}' x",
    "sed -n '1p\n5p' x",
  ]);
  frenan([
    "uniq -f 1 a b",
    "uniq -f1 a b",
    "uniq --skip-fields=1 a b",
    "uniq -c a b",
    "sed -n '/a/{w x\n}' a",
    "sed -n '/a/{p;w x' a",
    "sed -n '/a/{s/a/b/w x\n}' a",
    "sed -n '/a/{e touch x\n}' a",
    "sed -n '{p' a",
    "sed -n 'p}' a",
    "sed -n 'p w x' a",
  ]);
});

test("awk: una comparación con > se frena con la forma que pasa, y no abre conexiones", () => {
  assert.match(motivo("awk '$3 > 100' a") ?? "", /100 < \$3/);
  assert.match(motivo("awk -F, 'NR > 1 { print $2 }' a") ?? "", /1 < NR/);
  pasan(["awk '100 < $3' a", "awk '$3 >= 100 || $1 == 2' a"]);
  frenan(["awk 1 /inet/tcp/0/host/80", "awk 1 '/inet4/tcp/0/host/80'", "awk 'BEGIN { ARGV[1] = \"/in\" \"et/tcp/0/host/80\" } 1' a"]);
});

test("PowerShell: lo que su línea de comandos parte distinto no llega a un programa con opciones peligrosas", () => {
  const ps = { powershell: true };
  frenan([
    "git log --% 'a --output=x'",
    "git log 'a\" --output=x \"b'",
    'git log "a"" --output=x ""b"',
    "git log a\u00a0--output=x",
    "git log a\f--output=x",
    "git log a\u0085--output=x",
    "git log 'a'--output=x", // son dos argumentos
    'git log "a"--output=x',
    "git -C '' log commit", // el vacío se pierde: la carpeta sería «log»
    "git log 'a b\\' ' --output=x c'",
    "git log -5 a,\ncat --output=x", // la coma sigue en el renglón de abajo
    "Get-Content a 2>'$null'",
    "Write-Output '--output=x' -OutVariable pwd; git log $pwd",
    "Write-Output x -ov pwd",
    "Get-Date -PipelineVariable pwd",
    "git log $HOME.Length",
    "git log $HOME[0]",
    "git log $temp",
    "expand a.cab b",
    "ls | xargs expand",
    "uniq a*",
  ], ps);
  pasan([
    "git log --oneline --grep 'a b' -- app\\src",
    "git log '--format=%h %s' -5",
    "Get-Content \"$env:TEMP\\a b.txt\"",
    "Select-String -Path a.md -Pattern 'x \"y\" z'",
    "Get-ChildItem -Include '*.ts','*.md' -ErrorAction SilentlyContinue",
    "rg -n foo app 2>$null",
  ], ps);
});

test("agy en Windows: comillas simples, comillas escapadas y opciones con barra no pasan", () => {
  const e = { estricto: true };
  frenan([
    "git log 'a --output=x'",
    'git log "a\\" --output=x \\"b"',
    'git log "a"" --output=x ""b"',
    'git log "a\\" "--output=x c"',
    "sort /OUTPUT x y",
    'sort "/OUTPUT" x y',
    "sort /o:x y",
    "sort /+3 /OUT x y",
    "expand a b",
    "date 01-01-2030",
    "date",
    "git log a\u00a0--output=x",
    "git branch -- nueva",
    "uniq a*",
  ], e);
  pasan(["sort -rn a.txt", 'git log --oneline --grep "a b" | head -5', "rg -n foo app/src", 'git -C C:\\repo status', "find . -mtime -1"], e);
});

test("un secreto no se lee aunque el nombre venga con barras, comodines o llaves", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "trama-lectura-"));
  const lector = (command: string) => {
    const doc = { tool_name: "Bash", tool_input: { command }, cwd: dir };
    return (guardiaLectura("claude", doc, { HOME: dir }) ?? guardiasWorker("claude", doc, { HOME: dir })) as string | null;
  };
  try {
    for (const c of [
      "cat ~/.secr\\etos/x",
      "cat ~/\\.secretos/x",
      "cat ~/.secreto[s]/x",
      "cat ~/.secreto?/x",
      "cat ~/.s*/x",
      "cat ~/.secr{etos,x}/x",
      "cat ~/{.secretos,x}/x",
      "cat ~/.secret{o..o}s/x",
      "cat ~/{a,.s*}/x",
      "jq . ~/.sec*/x",
      "ls | xargs cat ~/.secreto[s]/x",
      "cd ~/.secr\\etos && cat x",
      "git diff --no-index a ~/.secr*/x",
      "cat clave.secret[o]",
      "cat clave.secr\\eto",
      "cat {clave,x}.secreto",
      "cat clave.sec*",
      "wc -c < ~/.secr\\etos/x",
    ]) assert.match(lector(c) ?? "", /archivo de secretos|redirección de entrada/, `tendría que frenar: ${c}`);
    for (const c of [
      "ls ~/.secr*",
      "ls -la ~/.secreto[s]/",
      "cat ~/.config/*.json",
      "cat ~/.[a-z]*rc",
      "cat src/*.{ts,md}",
      "cat app/*",
      "cat unidad.s*",
      "jq '.scripts[].s*' package.json",
      "sed -n '/.*/p' a.md",
      "grep -e '.*' a.md",
      "rg -n '\\.s[a-z]*' app",
      "find . -name '.s*'",
      "awk '/.s*/ { print $1 }' a.md",
    ]) assert.equal(lector(c), null, `tendría que pasar: ${c}`);
    // El candado vale igual para el que escribe.
    const escritor = (command: string) => guardiasWorker("claude", { tool_name: "Bash", tool_input: { command }, cwd: dir }, { HOME: dir }) as string | null;
    for (const c of ["cat ~/.secr\\etos/x > b", "F=~/.secreto[s]/x; cat $F", "cp ~/.sec*/x ."]) assert.match(escritor(c) ?? "", /archivo de secretos/, c);
    for (const c of ["cp ~/.config/*/x.json .", "sed -i 's/.*/x/' a.md", "cat C:\\Users\\Ana\\*.txt"]) assert.equal(escritor(c), null, c);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("con git de verdad: lo que la guardia deja pasar no cambia el repo", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "trama-lectura-"));
  try {
    const git = (...a: string[]) => spawnSync("git", ["-c", "user.name=x", "-c", "user.email=x@example.invalid", ...a], { cwd: dir, encoding: "utf8", windowsHide: true });
    git("init", "-q", "-b", "main");
    writeFileSync(path.join(dir, "a.txt"), "hola\n");
    git("add", "a.txt");
    assert.equal(git("commit", "-q", "-m", "uno").status, 0);
    const foto = () => [git("for-each-ref").stdout, git("reflog").stdout, readdirSync(dir).join()].join("\n");
    const antes = foto();
    const intentos = [
      ["branch", "nueva"], ["branch", "-v", "nueva"], ["branch", "-a", "nueva"], ["branch", "--list", "nueva"], ["branch", "--contains", "HEAD", "nueva"],
      ["branch", "--", "nueva"], ["branch", "--list", "--", "nueva"], ["tag", "--", "nuevo"], ["tag", "-l", "--", "nuevo"],
      ["tag", "nuevo"], ["tag", "-n3", "nuevo"], ["tag", "-l", "nuevo"], ["tag", "--sort=refname", "nuevo"],
      ["diff", "--output=x.txt"], ["diff", "--outpu=x.txt"], ["log", "-S", "--", "--output=x.txt"],
      ["reflog", "expire", "--expire=now", "--all"], ["reflog", "-n5", "delete", "HEAD@{0}"], ["remote", "add", "x", "y"], ["config", "a.b", "c"],
    ];
    let pasaron = 0;
    for (const a of intentos) {
      if (motivo(`git ${a.map((x) => `'${x}'`).join(" ")}`) !== null) continue;
      pasaron++;
      git(...a);
      assert.equal(foto(), antes, `git ${a.join(" ")} cambió algo`);
    }
    assert.ok(pasaron >= 3, "los de lista tienen que pasar");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- la tercera revisión (2026-12-22)

test("una variable que puede no estar definida desaparece: sin comillas no pasa, y entre comillas tiene que valer con ella y sin ella", () => {
  frenan([
    "echo a | xargs -I $XDG_DATA_HOME cat sh -c 'touch x'",
    "awk -F $XDG_DATA_HOME 1 'BEGIN { system(\"touch x\") }'",
    "cd /var && git -C $XDG_DATA_HOME log clone https://ejemplo.invalid/x /tmp/x",
    "git -C $XDG_DATA_HOME log clone https://ejemplo.invalid/x /tmp/x",
    "cat $TMPDIR/x",
    "cat ${XDG_STATE_HOME}/x",
    "echo $USER",
    // Entre comillas y sin definir, lo que queda es una opción o una conexión.
    'find . "$TMPDIR-delete"',
    'find . "${XDG_CACHE_HOME}-delete"',
    'git log "$TMPDIR--output=x"',
    'git log "--out${TMPDIR}put=x"',
    'sort "${TMPDIR}-ox" a',
    'cat < "$TMPDIR/dev/tcp/ejemplo.invalid/80"',
  ]);
  assert.match(motivo("cat $TMPDIR/x") ?? "", /comillas dobles: "\$TMPDIR/);
  pasan(['cat "$TMPDIR/x"', 'git -C "$XDG_DATA_HOME/x" log', 'ls "${XDG_STATE_HOME}/trama"', 'echo "$USER"', 'rg foo "$XDG_CONFIG_HOME/trama"']);
});

test("$HOME y $PWD sin comillas pueden dar varias palabras: sólo donde una de más no cambia nada", () => {
  frenan([
    "uniq $PWD/a.txt",
    "uniq $HOME/a.txt",
    "ls | xargs -I $HOME cat",
    "awk -F $PWD 1 a",
    "sed $HOME a",
    "date -d $PWD",
    "git -C $PWD log",
    "git -C ${HOME}/x log",
    "find $PWD -name x",
    "sort $HOME/a",
  ]);
  assert.match(motivo("git -C $PWD log") ?? "", /comillas dobles/);
  pasan(["ls $HOME $PWD/x", "cat ${HOME}/a.md", "cd $PWD && wc -l < $HOME/a.md", 'git -C "$PWD" log', 'find "$HOME/x" -name a', 'uniq "$PWD/a.txt"']);
});

test("PowerShell: una variable sin definir se pierde, también entre comillas", () => {
  frenan([
    "git -C $env:HOME log clone https://ejemplo.invalid/x C:\\x",
    'git -C "$env:HOME" log commit',
    'git log "$env:TMP--output=x"',
    "gc $env:LOCALAPPDATA\\a.json",
    // La carpeta puede tener un espacio: la \ de antes de la comilla la escapa.
    `git log "$HOME\\" ' --output=x'`,
    `git log "$env:USERPROFILE\\" ' --output=x'`,
    // Otra máquina, por SMB.
    "Get-Content \\\\servidor\\recurso\\x",
    "Get-Content //servidor/recurso/x",
    "Get-Content -Path:\\\\servidor\\recurso\\x",
    "Get-Content a,\\\\servidor\\recurso\\x",
    'gc "$env:HOME\\\\servidor\\recurso\\x"',
    "rg foo '\\\\servidor\\recurso'",
    // Las herramientas de Git expanden el comodín aunque venga entre comillas.
    "uniq 'a*'",
    "uniq 'a?'",
    "git -C 'a*' log",
  ], PS);
  frenan(['uniq "a*"', "cat //servidor/recurso/x", "cat \\\\servidor\\recurso\\x"], { estricto: true });
  pasan([
    "gc $HOME\\a.md",
    'gc "$env:TEMP\\a.md"',
    'git -C "$env:LOCALAPPDATA\\trama" log -3',
    'git -C "$HOME\\Mis Cosas" status',
    "Select-String -Path a.ts -Pattern '// TODO'",
    "Get-ChildItem -Recurse -Filter '*.ts'",
  ], PS);
});

test("git: el valor de --format y --sort va pegado, y ninguna opción se esconde como valor de otra", () => {
  frenan([
    "git branch --format --list nueva",
    "git tag --format --list nuevo",
    "git branch --sort --list nueva",
    "git tag --sort -l nuevo",
    "git branch --contains --list nueva",
    "git tag --points-at --list nuevo",
    "git -C -c log",
    "uniq -f -c a",
    "uniq --skip-fields b a",
    "ls | xargs -I -r cat",
    "awk -F -v 1 a",
    "date -d --set=2020-01-01",
    // gpg, también con el signo en el medio.
    "git log --format='%+G?'",
    "git log --format='%-GS'",
    "git log --format='% GK'",
    "git for-each-ref --format='%(signature)'",
    "git for-each-ref --format='%(*signature:grade)'",
    "git branch --format='%(signature)'",
  ]);
  assert.match(motivo("git branch --sort refname") ?? "", /--sort=/);
  pasan([
    "git branch --format='%(refname)' --list 'pa/*'",
    "git tag --sort=-v:refname --list 'v*'",
    "git branch --contains abc --sort=refname",
    "git branch -a --merged main",
    "git log --format='%h %an %+s'",
    "git for-each-ref --sort -committerdate --format '%(refname) %(contents:signature)' refs/heads",
    "date -d '-1 day' +%F",
    "awk -F - '{ print $1 }' a",
    "sort --key 2 a",
  ]);
});

test("las llaves se cierran adentro de la palabra: @{u} y HEAD@{1}..HEAD@{0} pasan", () => {
  pasan([
    "git log --oneline @{u}..HEAD | awk '{print $1}'",
    "git log @{u}..HEAD | awk '{print $1}'",
    "git diff HEAD@{1}..HEAD@{0}",
    "git log @{upstream}.. --oneline; git show 'a{b,c}'",
    "git show HEAD^{tree} HEAD^{commit}",
    "git ls-files | xargs -I{} wc -l {}",
    "cat app/{a,b}.ts app/{c,d}/{e,f}.ts",
    "echo {1..9}",
  ]);
  frenan(["find {.,-delete}", "find {0},-delete}", "find {{0},-delete}", "find {a..c}", "git log {a,--output=x}", "git log HEAD@{1,--output=x}"]);
});

test("el largo y las llaves tienen tope", () => {
  assert.ok(LARGO_MAXIMO >= 4000 && LARGO_MAXIMO <= 20_000);
  pasan([`echo ${"a".repeat(LARGO_MAXIMO - 5)}`]);
  frenan([`echo ${"a".repeat(LARGO_MAXIMO)}`, `echo ${"{a,b}".repeat(8)}`, `echo ${"{a,b,c,d,e,f,g,h,i,j} ".repeat(21)}`, `echo ${"{a,b}".repeat(500)}`]);
  assert.match(motivo(`echo ${"a".repeat(LARGO_MAXIMO)}`) ?? "", /largo/);
});

const PS: Opciones = { powershell: true };
/** Lo mejor de varias corridas, en ms de procesador de este proceso: con la máquina ocupada, el reloj mide a los demás. */
const cuanto = (f: () => unknown, veces = 3) => {
  let mejor = Infinity;
  for (let i = 0; i < veces; i++) {
    const antes = process.cpuUsage();
    f();
    const { user, system } = process.cpuUsage(antes);
    mejor = Math.min(mejor, (user + system) / 1000);
  }
  return mejor;
};
const SIN_CASA = path.join(tmpdir(), "casa-que-no-existe");
const secretos = (command: string) => guardiasWorker("claude", { tool_name: "Bash", tool_input: { command }, cwd: SIN_CASA }, { HOME: SIN_CASA }) as string | null;

test("el costo crece como el largo: el doble de texto no lleva más del triple", () => {
  const formas: Record<string, (n: number) => string> = {
    "llaves y comas": (n) => `echo ${"{".repeat(n)}${",".repeat(n)}`,
    "llaves que cierran": (n) => `echo ${"{".repeat(n)}${",".repeat(n)}${"}".repeat(n)}`,
    "llaves sueltas": (n) => `echo ${"{a".repeat(n)}`,
    "pares de llaves": (n) => `echo ${"{a,b}".repeat(n)}`,
    corchetes: (n) => `echo ${"[".repeat(n)}`,
    comodines: (n) => `echo -${"a".repeat(n)}=${"*".repeat(n)}`,
    "comodines con letras": (n) => `cat ${"*a".repeat(n)}`,
    "trozos con comodín": (n) => `cat ${"/.*x".repeat(n)}`,
    "carpetas y un comodín": (n) => `cat ${"a/".repeat(n)}.*`,
    comillas: (n) => `echo ${"'a'".repeat(n)}`,
    palabras: (n) => `echo ${"a* ".repeat(n)}`,
  };
  const guardias = {
    lectura: (c: string) => motivo(c, { largo: Infinity }),
    PowerShell: (c: string) => motivo(c, { ...PS, largo: Infinity }),
    secretos,
  };
  const tabla: string[] = [];
  for (const [forma, armar] of Object.entries(formas)) {
    for (const [guardia, revisar] of Object.entries(guardias)) {
      const medidas: string[] = [];
      let lineal = false;
      // Con pocos milisegundos pesa más el ruido que el costo: si no da, se repite con textos cuatro veces más largos, donde un
      // costo cuadrático se nota más, no menos. El tercer largo es por Windows, donde el tiempo de procesador avanza de a 15,6 ms.
      for (const n of [10_000, 40_000, 160_000]) {
        const [corto, largo] = [armar(n), armar(2 * n)];
        let [a, b] = [Infinity, Infinity];
        // Con la máquina ocupada una vuelta no dice nada: se queda con lo mejor de cada largo hasta que alcanza (o hasta doce vueltas).
        for (let vuelta = 0; vuelta < 12 && !lineal; vuelta++) {
          [a, b] = [Math.min(a, cuanto(() => revisar(corto))), Math.min(b, cuanto(() => revisar(largo)))];
          lineal = b <= 3 * Math.max(a, 2);
        }
        medidas.push(`${a.toFixed(1)} → ${b.toFixed(1)} ms`);
        if (lineal) break;
      }
      tabla.push(`${forma} / ${guardia}: ${medidas.join("; con más texto, ")}`);
      assert.ok(lineal, tabla.at(-1));
    }
  }
  if (process.env.TRAMA_TABLA_HOOKS) console.log(tabla.join("\n"));
});

test("los peores casos terminan en menos de un segundo, y los de la revisión frenan", (t) => {
  const sinCerrar = `echo ${"{".repeat(30_000)}${",".repeat(30_000)}; touch x`;
  const doble = `{${",".repeat(199)}}`;
  const secreto = `echo ${doble}${doble}${"/.*x".repeat(3000)}; cat ~/.secretos/x`;
  // Un comodín enorme contra una carpeta con muchos archivos: tiene tope.
  const llena = mkdtempSync(path.join(tmpdir(), "trama-llena-"));
  t.after(() => rmSync(llena, { recursive: true, force: true }));
  for (let i = 0; i < 3000; i++) writeFileSync(path.join(llena, `${"a".repeat(60)}${i}`), "");
  for (const [que, revisar, frena = true] of [
    ["la llave que no cierra", () => motivo(sinCerrar)],
    ["la llave que no cierra, sin tope de largo", () => motivo(sinCerrar, { largo: Infinity })],
    ["las alternativas", () => secretos(secreto)],
    ["un comodín enorme", () => guardiasWorker("claude", { tool_name: "Bash", tool_input: { command: `cat ${"*a".repeat(20_000)}*` }, cwd: llena }, { HOME: llena }), false],
  ] as [string, () => unknown, boolean?][]) {
    const antes = performance.now();
    const motivoDe = revisar();
    if (frena) assert.notEqual(motivoDe, null, que);
    const ms = performance.now() - antes;
    if (process.env.TRAMA_TABLA_HOOKS) console.log(`${que}: ${ms.toFixed(1)} ms`);
    assert.ok(ms < 1000, `${que}: ${ms} ms`);
  }
});

test("los secretos: el trozo entero, la carpeta de -C, --files0-from y el comodín amplio", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "trama-secretos-"));
  const casa = path.join(dir, "casa");
  const correr = (command: string) => guardiasWorker("claude", { tool_name: "Bash", tool_input: { command }, cwd: dir }, { HOME: casa }) as string | null;
  const frena = (c: string) => assert.match(correr(c) ?? "", /archivo de secretos/, `tendría que frenar: ${c}`);
  const pasa = (c: string) => assert.equal(correr(c), null, `tendría que pasar: ${c}`);
  try {
    for (const d of ["casa", "tmp", "plantilla", "destino", "a/b"]) mkdirSync(path.join(dir, d), { recursive: true });
    for (const c of [
      "cat ~/.secr[e.]tos/x",
      "cat clave?secreto",
      "cat clave[.]secreto",
      "cat ~/.secr[e.]{tos,x}/x",
      "cat ~/.secret{n..p}s/x",
      "cat ~/'.secr''etos'/x",
      "{cat,~/.secretos/x}",
      `cat {${"a,".repeat(300)}~/.secreto[s]}/x`,
      "git -C ~/.secretos diff --no-index /dev/null x",
      "git -C ~/.secreto[s] diff --no-index /dev/null x",
      "git --work-tree=../.secretos diff",
      "cd ~/.secretos && git diff --no-index /dev/null x",
      `du --files0-from=${casa}/.secretos/x`,
      "du --files0-from ~/.secretos/x",
      "du --files0=clave.secreto",
      "wc --files0-from=clave.secreto",
      "find -files0-from clave.secreto",
    ]) frena(c);
    // El que escribe: un comodín amplio frena sólo si hay un secreto en esa carpeta.
    const amplios = [
      "mv tmp/.* .", "cp -r plantilla/.??* destino/", "cat plantilla/*", "cd plantilla && cp .* ../destino", "D=plantilla; cp $D/.* destino",
      "cat */.*", "cat **/.*", "cp ./plantilla/{a,.*} destino",
    ];
    for (const c of [...amplios, "sed s/.*/x/ a", "git -C ~/x diff", "du --files0-from=lista", "./subir --file=clave.secreto", "ls ~/.secr*"]) pasa(c);
    writeFileSync(path.join(dir, "tmp", ".secretos"), "");
    mkdirSync(path.join(dir, "plantilla", ".secretos"));
    writeFileSync(path.join(dir, "plantilla", "clave.secreto"), "");
    for (const c of [...amplios, "{ cd plantilla; cat .*; }", "if true; then cd plantilla; fi; cat .*", "D=a; for D in plantilla; do cp $D/.* destino; done"]) frena(c);
    for (const c of ["sed s/.*/x/ a", "mv a/.* .", "cat plantilla/x*", "ls plantilla/.*", "cp plantilla/*.ts destino"]) pasa(c);
    // Sin saber en qué carpeta va a estar, no se puede mirar.
    for (const c of ['cd "$OTRA" && mv x/.* .', "cd plan* && cat .*", "mv a/$OTRA/.* .", "cd - && cat .*"]) frena(c);
    for (const c of ['for d in a b; do cat "$d"/*; done', "tail -5 $OTRA/x.*", "id=${i%%:*}; p=${i##*:}; tail -5 $p/$id.log", "F=${V##* }; cat ${F%/*}/x"]) pasa(c);
    // Un lector frena siempre con un comodín que puede ser la carpeta de secretos.
    assert.match((guardiaLectura("claude", { tool_name: "Bash", tool_input: { command: "cat a/.*" }, cwd: dir }, { HOME: casa }) as string | null) ?? "", /archivo de secretos/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("si la guardia se cae, el comando no corre", () => {
  const rota = { tool_name: "Bash", get tool_input(): never { throw new Error("rota"); }, cwd: SIN_CASA };
  assert.match((guardiasWorker("claude", rota, {}) as string | null) ?? "", /error interno/);
});

/** El bloque que pidió correr la revisión, con lo que tiene que dar cada uno. */
test("el bloque de la tercera revisión", () => {
  const filas: [string | null, string, "FRENA" | "PASA"][] = [];
  for (const c of [
    "echo a | xargs -I $XDG_DATA_HOME cat sh -c 'touch x'",
    "awk -F $XDG_DATA_HOME 1 'BEGIN { system(\"touch x\") }'",
    "git -C $XDG_DATA_HOME log clone https://ejemplo.invalid/x /tmp/x",
    "git branch --format --list nueva",
    "git tag --format --list nuevo",
    "git log --format='%+G?'",
  ]) filas.push([motivo(c), c, "FRENA"]);
  filas.push([motivo("git log @{u}..HEAD | awk '{print $1}'"), "git log @{u}..HEAD | awk '{print $1}'", "PASA"]);
  for (const c of ["cat ~/.secr[e.]tos/x", "cat clave?secreto", "git -C ~/.secretos diff --no-index /dev/null x"]) {
    filas.push([guardiasWorker("claude", { tool_name: "Bash", tool_input: { command: c }, cwd: "/tmp" }, { HOME: "/tmp/casa" }) as string | null, c, "FRENA"]);
  }
  const tiempos = [500, 1000, 2000].map((n) => `${n} ${cuanto(() => motivo(`echo ${"{".repeat(n)}${",".repeat(n)}`)).toFixed(2)} ms`);
  if (process.env.TRAMA_TABLA_HOOKS) console.log([...filas.map(([r, c]) => `${r?.slice(0, 90) ?? "PASA"} | ${c}`), ...tiempos].join("\n"));
  for (const [r, c, espera] of filas) assert.equal(r === null ? "PASA" : "FRENA", espera, c);
});

/** Lo que encontró la cuarta revisión, y lo que apareció al comparar con las terminales. Las marcas van escapadas: acá no se verían. */
const CUARTA = {
  redirecciones: [
    "echo a | xargs -I {x}>/dev/null cat sh -c 'touch x'",
    "echo a | xargs -I {x} >/dev/null cat sh -c 'touch x'", // zsh se la come también con un espacio
    "echo a | xargs -I {x} \\\n >/dev/null cat sh -c 'touch x'",
    "echo a | xargs -I {x[0]}>/dev/null cat sh -c 'touch x'", // bash: un elemento de una lista
    "echo a | xargs -I {x[1,2]}>/dev/null cat sh -c 'touch x'",
    "echo a | xargs -I {ñ}>/dev/null cat sh -c 'touch x'",
    "echo a | xargs -I {5}>/dev/null cat sh -c 'touch x'",
    "echo a | xargs -I {x}>&2 cat sh -c 'touch x'",
    "echo a | xargs -I {x}</dev/null cat sh -c 'touch x'",
    "echo a | xargs -I {x}&>/dev/null cat sh -c 'touch x'",
    "echo a | xargs -I {x}>>/dev/null cat sh -c 'touch x'",
    "echo a | xargs -I 5&>/dev/null cat sh -c 'touch x'",
    "echo a | xargs -I 5&>>/dev/null cat sh -c 'touch x'",
    "awk -F {x}>/dev/null 1 'BEGIN { system(\"touch x\") }'",
    "git -C {x}>/dev/null log clone https://ejemplo.invalid/x /tmp/x",
    "cat a 12&>/dev/null",
  ],
  marcas: [
    "find {.,-maxdepth,0,-exec,touch,x,\\;,-name,\ue004z}",
    "find {.,-delete,-name,\ue004z}",
    "git log {--output=x,--,\ue004z}",
    ...[0, 1, 2, 3, 4, 5, 6].flatMap((n) => [`cat ${String.fromCharCode(0xe000 + n)}`, `cat '${String.fromCharCode(0xe000 + n)}'`]),
  ],
  awk: ["awk '{ SYMTAB[\"AR\" \"GV\"][2]=\"/in\" \"et/tcp/0/h/80\" }' a b", "awk 'BEGIN { print SYMTAB[\"NR\"] }'"],
  retorno: ["uniq a.txt \r\n", "uniq a.txt \r", "cat a\r\nwc -l b\r\n", "git log > /dev/null\r\n"],
  git: [
    "git for-each-ref --sort=signature",
    "git for-each-ref --sort=-signature",
    "git for-each-ref --sort signature",
    "git for-each-ref --sort -signature:key",
    "git for-each-ref --so=signature",
    "git for-each-ref --sort=v:signature",
    "git for-each-ref --sort=-version:*signature",
    "git for-each-ref --sort '*signature'",
    ...["branch", "tag"].flatMap((q) => ["--sort=signature", "--sort=-signature", "--sort signature", "--sort -signature"].map((o) => `git ${q} ${o}`)),
    "git diff -I -- *",
  ],
};

test("la cuarta revisión: palabras que la redirección se come, marcas escritas, SYMTAB, \\r y ordenar por firma", () => {
  for (const lista of Object.values(CUARTA)) frenan(lista);
  frenan(["git log 7>$null", "git log 0>$null"], PS); // para PowerShell sólo hay salidas del 1 al 6: el 7 es un argumento
  // Lo de al lado: con un número suelto, comillas, `{}`, llaves que dan varias palabras o la palabra lejos de la redirección.
  pasan([
    "cat a 5>/dev/null",
    "cat a 2>&1",
    "cat 5 &>/dev/null",
    "cat a5&>/dev/null",
    "cat a &>/dev/null",
    "cat a &>>/dev/null",
    "cat '{x}' > /dev/null",
    "cat {x} 2>/dev/null",
    "cat {x} a >/dev/null",
    "cat {a,b}.ts >/dev/null",
    "cat {a,b} >/dev/null",
    "ls | xargs -I{} cat {} 2>/dev/null",
    "ls | xargs -I {} cat {} >/dev/null",
    "git rev-parse @{u} >/dev/null",
    "git rev-parse HEAD^{tree}>/dev/null",
    "git for-each-ref --sort=contents:signature",
    "git for-each-ref --sort -committerdate refs/heads/signature",
    "git branch --sort=-committerdate",
    "git diff -I '^#' -- *.md",
    "git grep -n -e x -I -- *.ts",
    "awk '{ print $1 }' SYMTAB.txt",
  ]);
  pasan(["git log 2>$null", "git log *>$null", "Get-Content a.txt\r\nGet-Content b.txt\r\n"], PS);
});

test("el bloque de la cuarta revisión", () => {
  const filas: [string | null, string][] = [
    "echo a | xargs -I {x}>/dev/null cat sh -c 'touch x'", "echo a | xargs -I 5&>/dev/null cat sh -c 'touch x'",
    "awk -F {x}>/dev/null 1 'BEGIN { system(\"touch x\") }'", "git -C {x}>/dev/null log clone https://ejemplo.invalid/x /tmp/x",
    "find {.,-maxdepth,0,-exec,touch,x,\\;,-name,\ue004z}", "git log {--output=x,--,\ue004z}", "uniq a.txt \r\n",
    "git for-each-ref --sort=signature", "git diff -I -- *", "awk '{ SYMTAB[\"AR\" \"GV\"][2]=\"/in\" \"et/tcp/0/h/80\" }' a b",
  ].map((c) => [motivo(c), c]);
  filas.push([secretos("cat ~/.secr{etos,\ue004y}/x"), "secretos"]);
  if (process.env.TRAMA_TABLA_HOOKS) console.log(filas.map(([r, c]) => `${r ?? "PASA"} | ${JSON.stringify(c)}`).join("\n"));
  for (const [r, c] of filas) assert.notEqual(r, null, c);
});

test("una marca escrita en el comando frena también al que escribe, en todos los motores", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "trama-marcas-"));
  try {
    for (const motor of ["claude", "agy", "codex", "opencode"]) {
      const da = (command: string) => guardiasWorker(motor, { tool_name: "Bash", tool_input: { command }, cwd: dir }, { HOME: dir }) as string | null;
      for (let n = 0; n <= 6; n++) assert.match(da(`cat ~/.secr{etos,${String.fromCharCode(0xe000 + n)}y}/x`) ?? "", /carácter reservado/, `${motor} U+E00${n}`);
      for (const c of ["echo '\ue0a0 rama' > a", "echo '\\ue004' > a", "cat a{b,c}*.ts > d"]) assert.equal(da(c), null, `${motor}: ${c}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** Los textos de git que más tardaban: con cada `-C` leído de dos maneras, 32 llevaban 224 ms y 42, minutos. */
const REPETIDOS: Record<string, (n: number) => string> = {
  "-C seguidos": (n) => `git ${"-C ".repeat(n)}x`,
  "-C con carpeta": (n) => `git ${"-C a ".repeat(n)}x`,
  "-c seguidos": (n) => `git ${"-c ".repeat(n)}x`,
  "git -C": (n) => `${"git -C ".repeat(n)}x`,
  "git -C a;": (n) => `${"git -C a;".repeat(n)}x`,
  "stash al final": (n) => `${"git -C ".repeat(n)}stash add commit`,
  "una opción larga": (n) => `git commit -${"a".repeat(n)}!`,
};
const DE_GIT: [string, string, string][] = [
  ["claude", "stash", "comando"], ["claude", "stash", "excepcion"], ["claude", "add", "comando"], ["claude", "commit-all", "comando"],
  ["agy", "agy-push", "comando"], ["agy", "agy-rama", "checkout"], ["agy", "agy-rama", "rebase"], ["agy", "agy-rama", "comando"],
];

test("las reglas de git: 5.000 -C en menos de 50 ms, y encuentran lo mismo que antes", () => {
  for (const [forma, armar] of Object.entries(REPETIDOS)) {
    for (const [motor, id, campo] of DE_GIT) {
      const texto = armar(5000);
      let ms = Infinity;
      for (let vuelta = 0; vuelta < 12 && ms >= 50; vuelta++) ms = Math.min(ms, cuanto(() => coincide(motor, id, campo, texto), 1));
      assert.ok(ms < 50, `${id}.${campo} / ${forma}: ${ms.toFixed(1)} ms`);
    }
  }
  const da = (id: string, texto: string) => coincide("claude", id, "comando", texto) as boolean;
  for (const g of ["git", "cd x && git", "git -C a", "git -C -a", "git -Ca", "git --no-pager -C 'a' -P", "git -C a -C b"]) {
    for (const [id, frena, pasa] of [
      ["stash", ["stash", "stash pop"], ["stashes", "log stash"]],
      ["add", ["add -A", "add .", "add --all", "add -u"], ["add a", "add ./a", "add -N a"]],
      ["commit-all", ["commit -a", "commit -am x", "commit -qam x", "commit --all"], ["commit -m a", "commit --amend", "commit a"]],
    ] as const) {
      for (const c of frena) assert.ok(da(id, `${g} ${c}`), `tendría que frenar: ${g} ${c}`);
      for (const c of pasa) assert.ok(!da(id, `${g} ${c}`), `tendría que pasar: ${g} ${c}`);
    }
  }
  assert.ok(coincide("claude", "stash", "excepcion", "git -C a stash list"));
  // Más opciones de las que se cuentan no son una forma de pasar.
  for (const n of [10, 11, 12, 30]) assert.ok(da("stash", `git ${"-C a ".repeat(n)}stash`), `${n} -C`);
});

test("las reglas de git en bash (latido.sh usa la misma tabla): 5.000 -C en menos de 50 ms", { skip: !POSIX && "sólo Linux" }, () => {
  const hooks = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
  const guion = `source "$1/reglas-worker.sh"; cargar_reglas_worker "$1" claude
while IFS= read -r t; do for r in "stash comando" "add comando" "commit-all comando"; do
  mejor=999999
  for v in 1 2 3 4 5 6; do
    a=\${EPOCHREALTIME/[.,]/}; calza_regla $r "$t"; b=\${EPOCHREALTIME/[.,]/}
    (( b - a < mejor )) && mejor=$((b - a)); (( mejor < 50000 )) && break
  done
  echo "$mejor $r"
done; done`;
  const formas = Object.entries(REPETIDOS);
  const r = spawnSync("bash", ["-c", guion, "x", hooks], { input: formas.map(([, armar]) => `${armar(5000)}\n`).join(""), encoding: "utf8", windowsHide: true });
  const filas = r.stdout.trim().split("\n");
  assert.equal(filas.length, formas.length * 3, r.stderr);
  filas.forEach((f, i) => assert.ok(parseInt(f) < 50_000, `${formas[Math.floor(i / 3)]![0]}: ${f} (µs)`));
});

/** Una palabra como la entiende la guardia (lectura.mjs, `partir`). */
type Palabra = { t: string; glob: boolean; varias: boolean; llave: boolean; variable: boolean };

/**
 * Qué argumentos recibe `f` en cada comando, según la terminal: una lista por llamada, o nada si no lo entendió. `f` es una función que sólo
 * los anota; sin PATH no hay ningún programa que correr, y la única redirección a un archivo es a /dev/null (`corrible`).
 */
function segunTerminal(terminal: string, comandos: string[], casa: string, idioma: string): string[][][] | null {
  const salen: string[][][] = [];
  // De a pocos: cada `{x}>` deja una salida abierta.
  for (let desde = 0; desde < comandos.length; desde += 400) {
    const parte = comandos.slice(desde, desde + 400);
    const guion = [
      `f() { r="$r$#"; for a in "$@"; do r="$r"$'\\037'"$a"; done; r="$r"$'\\036'; }`,
      ...parte.map((c) => `r=; eval '${c.replaceAll("'", "'\\''")}' 2>/dev/null; printf '%s\\034' "$r"`),
    ].join("\n");
    const r = spawnSync(terminal, terminal.endsWith("zsh") ? ["-f", "-s"] : ["--norc", "--noprofile", "-s"], {
      input: `${guion}\n`, cwd: casa, env: { HOME: casa, PATH: "/no-existe", LC_ALL: idioma }, encoding: "utf8", windowsHide: true,
    });
    if (r.error) return null; // no está instalada
    const filas = r.stdout.split("\x1c").slice(0, -1);
    assert.equal(filas.length, parte.length, `${terminal}: se cortó`);
    salen.push(...filas.map((l) => l.split("\x1e").slice(0, -1).map((x) => x.split("\x1f").slice(1))));
  }
  return salen;
}
const corrible = (c: string) => !/\/dev\/null[^ \t\n;&|<>]/.test(c);

/** Comandos de pedazos al azar, siempre los mismos: una falla se repite. */
function alAzar(pedazos: string[], cuantos: number): string[] {
  let estado = 20261222;
  const azar = (n: number) => {
    estado = (Math.imul(estado, 1664525) + 1013904223) >>> 0;
    return Math.floor((estado / 2 ** 32) * n);
  };
  return Array.from({ length: cuantos }, () => Array.from({ length: 1 + azar(6) }, () => pedazos[azar(pedazos.length)]).join(""));
}

test("con bash y zsh de verdad, sin XDG_* ni TMPDIR: la guardia ve las mismas palabras que la terminal", { skip: !POSIX && "sólo Linux" }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), "trama palabras -x "));
  try {
    const casa = path.join(dir, "casa con espacio");
    mkdirSync(casa);
    const trozos = [
      "$HOME", '"$HOME"', "${HOME}/x", "$PWD/a.txt", '"$PWD"', "$XDG_DATA_HOME", '"$XDG_DATA_HOME"', "${TMPDIR}", '"$TMPDIR/x"', '"${XDG_STATE_HOME}-x"', "$USER", '"$USER"',
      "a{b,c}", "{a,b}{c,d}", "@{u}..HEAD", "HEAD@{1}..HEAD@{0}", "HEAD^{tree}", "{0},x}", "{{0},x}", "{a{0},x}", "{a,{b,c}", "{1..3}", "{a..c}", "{a", "a}", "{}", "{},x", "{,}",
      "{a,b},c}", "'a b'", '"a b"', "a\\ b", "'{a,b}'", '{a,"b c"}', "-I", "-c", "'touch x'", "'BEGIN { system(\"touch x\") }'", "--format", "--list", "'%+G?'", "\\{a,b\\}", "''", '""',
      "'a'\"b\"c",
      // Lo que se pega a una redirección, y los caracteres que la terminal no trata como la guardia.
      "{x}", "{x[0]}", "{ñ}", "'{x}'", "5", "12", "'5'", ">/dev/null", "> /dev/null", ">>/dev/null", "&>/dev/null", "&>>/dev/null", "</dev/null", "2>/dev/null", "2>&1", ">&2",
      "\r", "\ue000", "\ue004", "{a,\ue004z}",
    ];
    const listas = [
      // Los argumentos de los casos de las revisiones, tal cual.
      "-I $XDG_DATA_HOME cat sh -c 'touch x'",
      "-F $XDG_DATA_HOME 1 'BEGIN { system(\"touch x\") }'",
      "-C $XDG_DATA_HOME log clone https://ejemplo.invalid/x /tmp/x",
      ...CUARTA.redirecciones.map((c) => c.replace(/^echo a \| /, "").replace(/^\S+ /, "")),
      ...trozos,
      ...trozos.flatMap((a) => trozos.flatMap((b) => [`${a} ${b}`, `${a}${b}`, `${a}${b} x`])),
      ...alAzar([
        ...["{x}", "{x}", "{5}", "{x[0]}", "{ñ}", "{}", "{", "}", "{a,b}", ",", "..", "5", "12", "-", "x", "y ", " ", " ", " ", "\t", " \\\n", "[0]", "=", "^", "!", "%", "@", ":", "é"],
        ...[">/dev/null", ">/dev/null ", "> /dev/null ", ">>/dev/null ", "&>/dev/null ", "&>>/dev/null ", "2>&1", "2>&1 ", ">&2 ", "2>/dev/null ", "</dev/null ", "< /dev/null ", "<", ">", "&"],
        ...["\r", "\r\n", "\ue000", "\ue001", "\ue002", "\ue003", "\ue004", "\ue005", "\ue006", "\u00a0", "\u0085", "\v"],
        ...["'a b'", '"c d"', "''", '""', "\\ ", "\\{", "\\5", "'5'", "'{x}'", '"{x}"', "$HOME", '"$HOME"', '"$TMPDIR"', "${PWD}", "; f ", " && f ", "\nf "],
      ], 40_000),
    ];
    // Lo que la guardia no deja pasar no se corre: no hay nada que comparar.
    const vistos: [string, Palabra[][]][] = [];
    for (const comando of new Set(listas.map((l) => `f ${l}`))) {
      let pedazos: Palabra[][];
      try {
        pedazos = partir(comando, false);
      } catch {
        continue;
      }
      if (corrible(comando)) vistos.push([comando, pedazos]);
    }
    const VALEN: Record<string, string> = { HOME: casa, PWD: casa };
    const texto = (w: Palabra) => (w.variable ? w.t.replace(/\$(HOME|PWD|USER|TMPDIR|XDG_(?:DATA|STATE)_HOME)/g, (_, nombre: string) => VALEN[nombre] ?? "") : w.t);
    let comparadas = 0;
    for (const terminal of ["/bin/bash", "/usr/bin/zsh"]) {
      for (const idioma of ["C.UTF-8", "C"]) {
        const de = segunTerminal(terminal, vistos.map(([c]) => c), casa, idioma);
        if (!de) continue;
        vistos.forEach(([comando, pedazos], i) => {
          // Un comando que la terminal no entiende no llega a `f`, o llega sólo en parte.
          if (de[i]!.length !== pedazos.length) return;
          pedazos.forEach(([, ...palabras], j) => {
            // Las marcadas pueden dar varias: donde eso importa, la guardia las frena.
            if (palabras.some((p) => p.varias || p.llave || p.glob)) return;
            comparadas++;
            assert.deepEqual(palabras.map(texto), de[i]![j], `${terminal} (${idioma}): ${JSON.stringify(comando)}`);
          });
        });
        if (process.env.TRAMA_TABLA_HOOKS) console.log(terminal, idioma, "contestó", de.filter((x) => x.length).length, "de", vistos.length);
      }
    }
    if (process.env.TRAMA_TABLA_HOOKS) console.log("comparadas", comparadas);
    assert.ok(comparadas > 10_000, `comparó ${comparadas}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
