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
