// La limpieza automática (`pa --limpiar --si --fondo`) saltea todo worktree con archivos nuevos o ignorados por git que no haya puesto `pa`: nadie
// mira la lista antes de borrar. La manual queda como estaba. Repos y worktrees de juguete en un tmp; las edades se fijan con utimes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { entornoGit } from "../electron/cli/base/git.ts";
import { prologo } from "../electron/cli/pa/entorno.ts";
import { cmdLimpiar } from "../electron/cli/pa/limpiar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-limpiar-ajenos-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
// El git de la persona convierte los finales de línea (lo que trae puesto Git para Windows). `pa` lo apaga en todos los suyos, y con esos arma los
// puestos: la prueba los arma igual (`entornoGit`). Con el git de la persona quedarían en CRLF, y para `pa` serían archivos modificados.
const GIT_DE_LA_PERSONA = path.join(raiz, "gitconfig");
writeFileSync(GIT_DE_LA_PERSONA, "[core]\n\tautocrlf = true\n");
const git = (cwd: string, ...a: string[]) =>
  execFileSync("git", ["-c", "user.name=x", "-c", "user.email=x@x", "-c", "commit.gpgsign=false", ...a], { cwd, encoding: "utf8", env: entornoGit({ ...process.env, GIT_CONFIG_GLOBAL: GIT_DE_LA_PERSONA }), windowsHide: true }).trim();

let n = 0;
/** Un repo con un worktree viejo de `pa` por cada `caso` (puestos 2, 3…), que arma lo que tiene adentro. */
function escenario(casos: ((wt: string, repo: string) => void)[]) {
  const base = path.join(raiz, `e${++n}`);
  const repo = path.join(base, "jardin");
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(path.join(repo, ".gitignore"), "node_modules\n.env\n*.db\n.claude/\ndist-electron/\nsalida/\n/target/\n");
  writeFileSync(path.join(repo, "a.ts"), "1\n");
  git(repo, "add", ".");
  git(repo, "commit", "-qm", "semilla");
  writeFileSync(path.join(repo, ".env"), "PUERTO=1\n");
  mkdirSync(path.join(repo, "node_modules"));
  const env = { HOME: base, USERPROFILE: base, PATH: process.env.PATH, GIT_CONFIG_GLOBAL: GIT_DE_LA_PERSONA, PA_STATE: path.join(base, "pa"), PA_JEFE: "", PA_JEFE_ID: "" };
  let o = "";
  const pa = prologo([], env, { out: (s) => (o += s), err: (s) => (o += s) });
  const wts = casos.map((armar, i) => {
    const wt = path.join(env.PA_STATE, "worktrees", `jardin@${i + 2}`);
    git(repo, "worktree", "add", "-q", "--detach", wt);
    armar(wt, repo);
    const viejo = new Date(Date.now() - 30 * 86_400_000);
    utimesSync(path.join(git(wt, "rev-parse", "--absolute-git-dir"), "HEAD"), viejo, viejo);
    return wt;
  });
  const limpiar = async (...args: string[]) => {
    o = "";
    assert.equal(await cmdLimpiar(pa, args, { cargada: async () => false }), 0, o);
    return o;
  };
  return { repo, wts, limpiar };
}
const pon = (rel: string, texto = "mío\n") => (wt: string) => {
  mkdirSync(path.dirname(path.join(wt, rel)), { recursive: true });
  writeFileSync(path.join(wt, rel), texto);
};

test("la automática se lleva un puesto con sólo lo que puso pa y salidas de compilación", async () => {
  const x = escenario([
    () => {},
    pon("node_modules/x/index.js"),
    pon("app/dist-electron/main.js"),
    pon("target/debug/x"),
    (wt, repo) => {
      // lo que comparte pa con el tree principal: enlaces o, en Windows, copias iguales
      if (process.platform === "win32") copyFileSync(path.join(repo, ".env"), path.join(wt, ".env"));
      else {
        symlinkSync(path.join(repo, ".env"), path.join(wt, ".env"));
        symlinkSync(path.join(repo, "node_modules"), path.join(wt, "node_modules"));
        mkdirSync(path.join(wt, ".claude"));
        symlinkSync(path.join(repo, ".env"), path.join(wt, ".claude", "settings.local.json"));
      }
    },
  ]);
  const o = await x.limpiar("--si", "--fondo");
  for (const w of x.wts) assert.ok(!existsSync(w), `${w}\n${o}`);
});

test("la automática no toca un puesto con un archivo nuevo o ignorado que no puso pa; a mano, los ignorados siguen como estaban", async () => {
  const casos = [
    pon(".env", "PUERTO=2\n"),
    pon("datos/local.db"),
    pon("salida/informe.txt"),
    pon("notas.txt"),
    pon("carpeta con espacios/ñandú.txt"),
    pon(".claude/apuntes.md"),
    pon("src/target/a.ts"),
  ];
  const x = escenario(casos);
  const j = JSON.parse(await x.limpiar("--si", "--fondo", "--json")) as { worktrees: unknown[]; conArchivos: { puesto: string; archivos: string[] }[] };
  assert.deepEqual(j.worktrees, []);
  assert.deepEqual(j.conArchivos.map((c) => c.archivos), [[".env"], ["datos/local.db"], ["salida/informe.txt"], ["notas.txt"], ["carpeta con espacios/ñandú.txt"], [".claude/apuntes.md"], ["src/target/a.ts"]]);
  for (const w of x.wts) assert.ok(existsSync(w), w);
  assert.match(await x.limpiar("--si", "--fondo"), /jardin@2: tiene archivos que no puso pa \(\.env\), no lo toco/);
  // la manual: con la lista a la vista
  const m = JSON.parse(await x.limpiar("--ver", "--json")) as { worktrees: { puesto: string }[]; conArchivos?: unknown };
  assert.deepEqual(m.worktrees.map((w) => w.puesto), ["jardin@2", "jardin@3", "jardin@4", "jardin@7"]);
  assert.equal(m.conArchivos, undefined);
});

test("a mano, la lista nombra los archivos que git ignora y se irían con cada worktree, antes de confirmar", async () => {
  const x = escenario([pon(".env", "PUERTO=2\n"), (wt) => { for (let i = 0; i < 25; i++) pon(`datos/${i}.db`)(wt); }, pon("node_modules/x/index.js")]);
  type Fila = { puesto: string; archivos?: string[]; masArchivos?: boolean };
  const j = JSON.parse(await x.limpiar("--ver", "--json")) as { worktrees: Fila[] };
  assert.deepEqual(j.worktrees[0]!.archivos, [".env"]);
  assert.equal(j.worktrees[0]!.masArchivos, undefined);
  assert.equal(j.worktrees[1]!.archivos!.length, 20);
  assert.equal(j.worktrees[1]!.masArchivos, true);
  assert.equal("archivos" in j.worktrees[2]!, false);
  const o = await x.limpiar("--ver");
  assert.match(o, /jardin@2 .*\n {4}se borra también, que git ignora: \.env\n/);
  assert.match(o, /datos\/0\.db, .* y más\n/);
  for (const w of x.wts) assert.ok(existsSync(w), w);
});

// En Linux un nombre es una tira de bytes; en Windows y macOS no se puede crear uno así.
test("la automática no toca un puesto con un archivo ignorado que no puede mirar (un nombre que no es UTF-8)", { skip: process.platform !== "linux" }, async () => {
  const raro = (wt: string) => Buffer.concat([Buffer.from(`${wt}/a`), Buffer.from([0xf1]), Buffer.from("o.db")]);
  const x = escenario([(wt) => writeFileSync(raro(wt), "mío\n")]);
  const o = await x.limpiar("--si", "--fondo");
  assert.ok(existsSync(raro(x.wts[0]!)), o);
  assert.match(o, /jardin@2: tiene archivos que no puso pa/);
});

test("la automática ve los archivos nuevos aunque git esté configurado para no mostrarlos", async () => {
  const x = escenario([pon("notas.txt")]);
  git(x.repo, "config", "status.showUntrackedFiles", "no");
  await x.limpiar("--si", "--fondo");
  assert.ok(existsSync(path.join(x.wts[0]!, "notas.txt")));
});

test("un dist enorme o sin código puede ser trabajo: no se borra el puesto, ni a mano ni sola", async () => {
  const casos = [
    (wt: string) => { for (let i = 0; i < 300; i++) pon(`dist/m${i}.ts`)(wt); },
    pon("dist/informe.pdf"),
  ];
  for (const args of [["--si"], ["--si", "--fondo"]]) {
    const x = escenario(casos);
    const o = await x.limpiar(...args);
    assert.ok(existsSync(path.join(x.wts[0]!, "dist/m299.ts")), o);
    assert.ok(existsSync(path.join(x.wts[1]!, "dist/informe.pdf")), o);
  }
});

test("a mano tampoco se borra un puesto con archivos nuevos que git está configurado para no mostrar", async () => {
  const x = escenario([pon("notas.txt")]);
  git(x.repo, "config", "status.showUntrackedFiles", "no");
  await x.limpiar("--si");
  assert.ok(existsSync(path.join(x.wts[0]!, "notas.txt")));
});
