// `pa --leer`: qué comandos puede correr un lector (motor/hooks/lectura.mjs). Una lista de lo permitido, pedazo por pedazo. Los
// comandos de este archivo son texto para la guardia: ninguno se ejecuta, salvo los de git del último test, en un repo temporal.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { revisarLectura } from "../../motor/hooks/lectura.mjs";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { guardiaLectura, guardiasWorker } from "../../motor/hooks/guardias-worker.mjs";

type Opciones = { powershell?: boolean; estricto?: boolean };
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
    "gc $env:LOCALAPPDATA\\trama\\a.json; git log --oneline -3",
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
    "find . $HOME:s,/home/ferox,-delete,",
    'find . "$HOME:s,/home/ferox,-delete,"',
    "sort $HOME:s,/home/ferox,-ox, a",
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
    return (guardiaLectura("claude", doc) ?? guardiasWorker("claude", doc, { HOME: dir })) as string | null;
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
