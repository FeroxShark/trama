// destructive-guard: falsos positivos que ya no frenan (texto que no se ejecuta, git rm, rm sólo sobre /tmp) y lo catastrófico
// que sigue bloqueado. Cada caso corre el .mjs (Node) y el .sh (bash + python3): tienen que dar lo mismo.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { soloPosix } from "./plataforma.ts";

const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
const casa = mkdtempSync(path.join(tmpdir(), "trama-guard-"));
after(() => rmSync(casa, { recursive: true, force: true }));
const entornoBase: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "config") };

function correr(guard: "sh" | "mjs", command: string, extra: NodeJS.ProcessEnv = {}) {
  const env = { ...entornoBase, ...extra };
  const input = JSON.stringify({ tool_name: "Bash", tool_input: { command } });
  return guard === "sh"
    ? spawnSync("bash", [path.join(HOOKS, "destructive-guard.sh")], { input, encoding: "utf8", env })
    : spawnSync(process.execPath, [path.join(HOOKS, "destructive-guard.mjs")], { input, encoding: "utf8", env });
}

const PASAN: [string, string][] = [
  ["git rm con flags (índice)", "git rm -rqf --cached ."],
  ["git rm -r --cached", "git rm -r --cached build"],
  ["git rm con --force", "git rm -f --force x"],
  ["rm -rf bajo /tmp", "rm -rf /tmp/trama-x"],
  ["rm -rf varios destinos bajo /tmp", "rm -rf /tmp/a /tmp/b"],
  ["rm con variable de mktemp en el mismo comando", 'D=$(mktemp -d) && rm -rf "$D"/build'],
  ["texto citado de echo", 'echo "rm -rf /"'],
  ["texto citado de grep", 'grep -n "rm -rf ~" notas.md'],
  ["texto citado de printf", "printf '%s\\n' \"dd of=/dev/sda\""],
  ["texto citado de awk", "awk '/rm -rf \\//' notas.md"],
  ["cuerpo de heredoc de cat a un archivo", "cat > /tmp/brief.md <<'EOF'\nUsa rm -rf / o mkfs.ext4 /dev/sda\nEOF"],
];

const BLOQUEAN: [string, string][] = [
  ["borrar la raíz", "rm -rf /"],
  ["borrar el home ~", "rm -rf ~"],
  ["borrar $HOME", "rm -rf $HOME"],
  ["borrar \"$HOME\" entre comillas", 'rm -rf "$HOME"'],
  ["borrar /home/usuario", "rm -rf /home/usuario"],
  ["borrar ~/Proyectos", "rm -rf ~/Proyectos"],
  ["ruta con .. que sale de /tmp", "rm -rf /tmp/../home"],
  ["lista donde uno está fuera de /tmp", "rm -rf /tmp/a ~/Proyectos"],
  ["lista con /home fuera de /tmp", "rm -rf /tmp/a /home/usuario"],
  ["sudo rm -rf /var", "sudo rm -rf /var"],
  ["git push --force", "git push --force origin main"],
  ["mkfs", "mkfs.ext4 /dev/sdb1"],
  ["dd sobre /dev", "dd if=/dev/zero of=/dev/sda"],
  ["rm -rf en un pipeline", "echo x | rm -rf /"],
  ["rm -rf después de grep con ;", "grep x; rm -rf /"],
  ["rm -rf dentro de $(...) sin comillas", "echo $(rm -rf /)"],
  ["rm -rf dentro de $(...) citado", 'echo "$(rm -rf ~)"'],
  ["redirección citada a un backup", 'echo hola > "/run/media/usuario/BACKUP/x"'],
  ["heredoc que bash ejecuta", "bash <<'EOF'\nrm -rf /\nEOF"],
  ["lo que sigue al heredoc de cat se evalúa", "cat > /tmp/x <<'EOF'\nok\nEOF\nrm -rf /"],
  ["rm fuera de /tmp después de rm en /tmp", "rm -rf /tmp/x > /dev/null; rm -rf /"],
];

for (const [nombre, cmd] of PASAN) {
  test(`pasa (${nombre}): ${cmd}`, () => {
    for (const guard of ["mjs", "sh"] as const) {
      if (guard === "sh" && process.platform === "win32") continue;
      const r = correr(guard, cmd);
      assert.deepEqual([guard, r.status, r.stderr], [guard, 0, ""]);
    }
  });
}

for (const [nombre, cmd] of BLOQUEAN) {
  test(`bloquea (${nombre}): ${cmd}`, () => {
    for (const guard of ["mjs", "sh"] as const) {
      if (guard === "sh" && process.platform === "win32") continue;
      const r = correr(guard, cmd);
      assert.equal(r.status, 2, `${guard}: ${cmd}`);
      assert.match(r.stderr, /GUARD:/, `${guard}: ${cmd}`);
    }
  });
}

// ------------------------------------------------------------------ fallar cerrado y enlaces (2026-12-21)

type Guard = "sh" | "mjs";
const GUARDS: Guard[] = process.platform === "win32" ? ["mjs"] : ["mjs", "sh"];
const SIN_REVISAR = /GUARD: no pude revisar este comando.*no quiere decir que sea peligroso.*Qué falló: .+\. Cómo seguir: .+/;

/** La entrada tal cual, con los hooks de `carpeta` y el entorno que se pida. */
function crudo(guard: Guard, input: string | Buffer, { carpeta = HOOKS, extra = {}, programa }: { carpeta?: string; extra?: NodeJS.ProcessEnv; programa?: string } = {}) {
  const opciones = { input, encoding: "utf8" as const, env: { ...entornoBase, ...extra }, cwd: casa };
  return guard === "sh"
    ? spawnSync(programa ?? "bash", [path.join(carpeta, "destructive-guard.sh")], opciones)
    : spawnSync(process.execPath, [path.join(carpeta, "destructive-guard.mjs")], opciones);
}
const doc = (tool_name: string, tool_input: unknown) => JSON.stringify({ tool_name, tool_input });

test("entrada que no se entiende: en la terminal bloquea y dice qué falló", () => {
  const casos: [string, string, RegExp][] = [
    ["cortada, Bash", '{"tool_name":"Bash","tool_input":{"command":"ls', /JSON válido/],
    ["cortada, PowerShell", '{"tool_name": "PowerShell","tool_input":{"command":"ls', /JSON válido/],
    ["sin nombre de herramienta", "{roto", /JSON válido/],
    ["Bash que nombra otra herramienta adentro del comando", String.raw`{"tool_name":"Bash","tool_input":{"command":"echo \"tool_name\":\"Read\"`, /JSON válido/],
    ["vacía", "", /vacía/],
    ["no es un objeto", "[1]", /qué herramienta/],
    ["null", "null", /qué herramienta/],
    ["sin tool_name", "{}", /qué herramienta/],
    ["Bash sin comando", doc("Bash", {}), /no trae el comando/],
    ["Bash sin tool_input", JSON.stringify({ tool_name: "Bash" }), /no trae el comando/],
    ["Bash con un comando que no es texto", doc("Bash", { command: ["ls"] }), /no trae el comando/],
  ];
  for (const g of GUARDS) {
    for (const [nombre, entrada, que] of casos) {
      const r = crudo(g, entrada);
      assert.equal(r.status, 2, `${g}: ${nombre}`);
      assert.match(r.stderr, SIN_REVISAR, `${g}: ${nombre}`);
      assert.match(r.stderr, que, `${g}: ${nombre}`);
    }
  }
});

test("entrada que no se entiende: las demás herramientas siguen pasando", () => {
  for (const g of GUARDS) {
    for (const entrada of ['{"tool_name":"Read","tool_input":{"file_path":"/x', '{"tool_name": "Grep", roto}', doc("Read", null), doc("Glob", {})]) {
      const r = crudo(g, entrada);
      assert.equal(r.status, 0, `${g}: ${entrada}\n${r.stderr}`);
    }
  }
});

/** Una copia de los hooks a la que se le rompe algo. */
function copiaDeHooks(nombre: string): string {
  const carpeta = path.join(casa, nombre);
  mkdirSync(carpeta);
  for (const f of ["destructive-guard.sh", "destructive-guard.mjs", "docker-guard.py", "docker-guard.mjs", "privado-guard.mjs"]) copyFileSync(path.join(HOOKS, f), path.join(carpeta, f));
  return carpeta;
}

test("módulo de docker que no carga o se rompe: bloquea sólo lo que nombra docker", () => {
  const roturas: [string, string, string][] = [
    ["sintaxis", "esto no es código (", "esto no es código ("],
    ["sin-revisar", "export const x = 1;\n", "x = 1\n"],
    ["tira", 'export function revisar() { throw new Error("pum"); }\n', 'def revisar(d):\n    raise ValueError("pum")\n'],
    ["raro", "export const revisar = () => undefined;\n", "def revisar(d):\n    return None\n"],
  ];
  for (const [nombre, mjs, py] of roturas) {
    const carpeta = copiaDeHooks(`docker-${nombre}`);
    writeFileSync(path.join(carpeta, "docker-guard.mjs"), mjs);
    writeFileSync(path.join(carpeta, "docker-guard.py"), py);
    for (const g of GUARDS) {
      const r = crudo(g, doc("Bash", { command: "docker ps" }), { carpeta });
      assert.equal(r.status, 2, `${g}: ${nombre}`);
      assert.match(r.stderr, SIN_REVISAR, `${g}: ${nombre}`);
      assert.match(r.stderr, /docker-guard/, `${g}: ${nombre}`);
      assert.equal(crudo(g, doc("Bash", { command: "ls" }), { carpeta }).status, 0, `${g}: ${nombre}, sin docker`);
      assert.equal(crudo(g, doc("Read", { file_path: "docker" }), { carpeta }).status, 0, `${g}: ${nombre}, Read`);
    }
  }
});

test("error interno de docker-guard: bloquea y lo dice", async () => {
  const { revisar } = (await import(pathToFileURL(path.join(HOOKS, "docker-guard.mjs")).href)) as { revisar: (d: unknown) => number };
  // Un `cwd` que tira al leerlo hace de falla interna cualquiera.
  const d = { tool_name: "Bash", tool_input: { command: "docker ps" }, get cwd(): string { throw new Error("pum"); } };
  assert.equal(revisar(d), 2);
});

test("módulo de Privado que falta o no carga: no pasa la terminal, sí las demás", { skip: soloPosix("Privado sólo existe en Linux") }, () => {
  for (const nombre of ["falta", "roto"]) {
    const carpeta = copiaDeHooks(`privado-${nombre}`);
    if (nombre === "falta") rmSync(path.join(carpeta, "privado-guard.mjs"));
    else writeFileSync(path.join(carpeta, "privado-guard.mjs"), "esto no es código (");
    for (const g of GUARDS) {
      const r = crudo(g, doc("Bash", { command: "ls" }), { carpeta });
      assert.equal(r.status, 2, `${g}: ${nombre}`);
      assert.match(r.stderr, SIN_REVISAR, `${g}: ${nombre}`);
      assert.match(r.stderr, /privado-guard\.mjs/, `${g}: ${nombre}`);
      assert.equal(crudo(g, doc("Read", { file_path: "/etc/hosts" }), { carpeta }).status, 0, `${g}: ${nombre}, Read`);
    }
  }
});

const buscarPrograma = (p: string) => spawnSync("bash", ["-c", `command -v ${p}`], { encoding: "utf8" }).stdout.trim();
/** Un PATH con lo justo: los programas de `con`, enlazados a los de verdad. */
function pathCon(nombre: string, con: string[]): string {
  const bin = path.join(casa, nombre);
  mkdirSync(bin);
  for (const p of con) {
    const real = p === "node" ? process.execPath : buscarPrograma(p);
    assert.ok(real, `falta ${p} en la máquina de pruebas`);
    symlinkSync(real, path.join(bin, p));
  }
  return bin;
}

test("destructive-guard.sh sin jq, sin python3 o sin node sigue revisando; sin ninguno de los dos bloquea y dice qué falta", { skip: soloPosix("corre bash") }, () => {
  const programa = buscarPrograma("bash");
  const base = ["cat", "dirname", "readlink", "grep"];
  const con = (PATH: string, input: string) => crudo("sh", input, { extra: { PATH }, programa });
  for (const [nombre, programas] of [["sin-jq", ["python3", "node"]], ["sin-python3", ["node"]], ["sin-node", ["python3"]]] as const) {
    const PATH = pathCon(nombre, [...base, ...programas]);
    for (const command of ["ls -la", "rm -rf /tmp/trama-x", "docker ps"]) {
      const r = con(PATH, doc("Bash", { command }));
      assert.equal(r.status, 0, `${nombre}: ${command}\n${r.stderr}`);
    }
    const malo = con(PATH, doc("Bash", { command: "rm -rf /" }));
    assert.equal(malo.status, 2, nombre);
    assert.match(malo.stderr, /destructivo/, nombre);
    assert.equal(con(PATH, "{roto").status, 2, nombre);
    assert.equal(con(PATH, doc("Read", { file_path: "/x" })).status, 0, nombre);
  }
  const PATH = pathCon("sin-nada", base);
  const r = con(PATH, doc("Bash", { command: "ls" }));
  assert.equal(r.status, 2);
  assert.match(r.stderr, SIN_REVISAR);
  assert.match(r.stderr, /python3 o node/);
  assert.equal(con(PATH, doc("Read", { file_path: "/x" })).status, 0);
});

test("comandos normales siguen pasando: vacío, UTF-8, comillas, heredoc y más de 100 KB", () => {
  const casos: [string, string | Buffer][] = [
    ["vacío", doc("Bash", { command: "" })],
    ["UTF-8", doc("Bash", { command: "echo 'ñandú 🐦 «hola»' > notas-año.txt" })],
    ["medio par suplente", String.raw`{"tool_name":"Bash","tool_input":{"command":"echo \ud83d"}}`],
    ["bytes que no son UTF-8", Buffer.concat([Buffer.from('{"tool_name":"Bash","tool_input":{"command":"echo '), Buffer.from([0xff, 0xe9]), Buffer.from('"}}')])],
    ["comillas mezcladas", doc("Bash", { command: `git commit -m "it's \\"ok\\"" && echo 'a "b" c' | sed "s/'/x/"` })],
    ["comilla sin cerrar", doc("Bash", { command: "echo 'hola" })],
    ["heredoc", doc("Bash", { command: "python3 - <<'EOF'\nprint(\"hola\")\nEOF" })],
    ["docker con comilla sin cerrar", doc("Bash", { command: "echo \"docker 'x" })],
    ["docker en un heredoc", doc("Bash", { command: "cat > nota.md <<'EOF'\nusar docker compose up, it's fácil\nEOF" })],
    ["más de 100 KB", doc("Bash", { command: `cat > nota.txt <<'EOF'\n${"una línea cualquiera, con ñ y 'comillas'\n".repeat(3500)}EOF` })],
    ["campos de más", JSON.stringify({ session_id: "x", hook_event_name: "PreToolUse", cwd: casa, tool_name: "Bash", tool_input: { command: "ls", description: "Listar", timeout: 5 } })],
  ];
  for (const g of GUARDS) {
    for (const [nombre, entrada] of casos) {
      const r = crudo(g, entrada);
      assert.deepEqual([g, nombre, r.status, r.stderr], [g, nombre, 0, ""]);
    }
  }
});

test("rm en temporales con disco real: un enlace hacia afuera bloquea; lo temporal de verdad pasa", { skip: soloPosix("usa /tmp y enlaces") }, () => {
  const d = mkdtempSync("/tmp/trama-guard-enlaces-");
  try {
    // «Afuera» es una carpeta que existe y no es temporal. Ningún rm se ejecuta: la guardia sólo mira el texto y el disco.
    symlinkSync(import.meta.dirname, path.join(d, "afuera"));
    mkdirSync(path.join(d, "real", "sub"), { recursive: true });
    symlinkSync(path.join(d, "real"), path.join(d, "adentro"));
    symlinkSync(path.join(d, "no-existe"), path.join(d, "colgado"));
    symlinkSync("circulo", path.join(d, "circulo"));
    const bloquean = [
      "/tmp/../home/x", String.raw`/tmp/\.\./home/x`, "/tmp/{.,x}./home", "/tmp/.*/home", "/tmp//",
      `${d}/afuera`, `${d}/afuera/`, `${d}/afuera/x`, `"${d}/afuera"/x`, `${d}/./afuera//x`, `${d}/{afuera,real}/x`,
      `${d}/afu*/hooks-mjs.test.ts`, `${d}/*/hooks-mjs.test.ts`, `${d}/[a]fuera/hooks-mjs.test.ts`, `${d}/a?uera/*.ts`, `${d}/*/`, `${d}/real ${d}/afuera/x`,
      "real", "./real", "$TMPDIR/afuera/x", "$TMPDIR/../x",
    ];
    const pasan = [
      `${d}/real`, `${d}/real/sub/`, `${d}/no-existe/x`, `${d}/adentro/sub`, `${d}/colgado`, `${d}/circulo/x`, `${d}/*`, `${d}/re*`, `${d}/re*/sub`, `${d}/{real,otra}`, `"${d}/con espacio"`,
      `${d}/*/no-hay`, "$TMPDIR/real", '"${TMPDIR}/real/sub"',
    ];
    for (const g of GUARDS) {
      const correrRm = (destino: string) => crudo(g, JSON.stringify({ tool_name: "Bash", cwd: d, tool_input: { command: `rm -rf ${destino}` } }), { extra: { TMPDIR: d } });
      for (const x of bloquean) assert.equal(correrRm(x).status, 2, `${g} bloquea: ${x}`);
      for (const x of pasan) {
        const r = correrRm(x);
        assert.deepEqual([g, x, r.status, r.stderr], [g, x, 0, ""]);
      }
    }
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ la misma lógica con rutas de Windows y disco falso

type Ctx = { plat?: string; entorno?: NodeJS.ProcessEnv; disco?: unknown; powershell?: boolean };
type Modulo = { destinoTemporal: (t: string, valorDe: (nombre: string) => unknown, ctx?: Ctx) => boolean };

/** Disco falso: `enlaces` (ruta → destino) y `carpetas` (ruta → nombres); lo que no está no existe. */
function discoFalso(enlaces: Record<string, string>, carpetas: Record<string, string[]>) {
  const noEsta = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });
  return {
    lstat: (p: string) => {
      if (p in enlaces) return { isSymbolicLink: () => true };
      if (p in carpetas) return { isSymbolicLink: () => false };
      throw noEsta();
    },
    realpath: (p: string) => {
      if (p in enlaces) return enlaces[p];
      if (p in carpetas) return p;
      throw noEsta();
    },
    readdir: (p: string) => {
      if (p in carpetas) return carpetas[p];
      throw noEsta();
    },
  };
}

test("rutas de Windows: /tmp es %TEMP%, y una unión hacia afuera bloquea", async () => {
  const { destinoTemporal } = (await import(pathToFileURL(path.join(HOOKS, "destructive-guard.mjs")).href)) as Modulo;
  const perfil = String.raw`C:\Users\Ana`;
  const T = `${perfil}\\AppData\\Local\\Temp`;
  const disco = discoFalso(
    { [`${T}\\afuera`]: `${perfil}\\Documents`, [`${T}\\adentro`]: `${T.toLowerCase()}\\real` },
    { [T]: ["afuera", "adentro", "real"], [`${T}\\real`]: [], [`${perfil}\\Documents`]: ["x"], [`${perfil}\\Documents\\x`]: [] },
  );
  const ctx: Ctx = { plat: "win32", entorno: { TEMP: T, TMPDIR: "/tmp", USERPROFILE: perfil }, disco };
  const va = (t: string, mas: Ctx = {}) => destinoTemporal(t, (n) => (n === "D" ? "mktemp" : "entorno"), { ...ctx, ...mas });
  for (const t of ["/tmp/real", "/tmp/nuevo/x", "/tmp/adentro/y", "/tmp/re*", "$TMPDIR/real", "$D", "$D/x"]) assert.equal(va(t), true, t);
  for (const t of ["/tmp/../home/x", String.raw`/tmp/\.\./x`, "/tmp/afuera", "/tmp/afuera/x", "/tmp/*/x", "$TMPDIR/afuera/x", "real", "./real", `${perfil}\\Documents`, "C:/Users/Ana", `${T}\\real`, "$D/../x"]) {
    assert.equal(va(t), false, t);
  }
  // Sin TEMP se usa la carpeta temporal del perfil; con TMPDIR en una unidad, esa.
  assert.equal(va("/tmp/afuera/x", { entorno: { USERPROFILE: perfil } }), false);
  assert.equal(va("$TMPDIR/x", { entorno: { TEMP: T, TMPDIR: String.raw`D:\tmp` } }), true);
  // $TMPDIR sin definir, la raíz, la carpeta personal o un padre no eximen; la forma /c/… de Git Bash vale por su unidad.
  for (const TMPDIR of [undefined, "", "C:\\", "c:/", "/c", "/", "/otra", "tmp", perfil, "C:/Users", "/c/users/ana"]) assert.equal(va("$TMPDIR/x", { entorno: { TEMP: T, USERPROFILE: perfil, TMPDIR } }), false, String(TMPDIR));
  assert.equal(va("$TMPDIR/x", { entorno: { TEMP: T, USERPROFILE: perfil, TMPDIR: "/d/tmp" } }), true);
  assert.equal(va("${TMPDIR:-/tmp}/real", { entorno: { TEMP: T, USERPROFILE: perfil } }), true);
  assert.equal(va("$TMPDIR/x", { powershell: true }), false, "en PowerShell no es la variable de entorno");
  // PowerShell: /tmp es una carpeta de la unidad y la barra invertida separa.
  const raiz = path.win32.resolve("\\tmp");
  const discoPS = discoFalso({ [path.win32.join(raiz, "afuera")]: perfil }, { [raiz]: ["afuera"] });
  assert.equal(va("/tmp/nuevo", { powershell: true, disco: discoPS }), true);
  assert.equal(va(String.raw`/tmp/afuera\x`, { powershell: true, disco: discoPS }), false);
});

// ------------------------------------------------------------------ segunda revisión (2026-12-21)

const vaCon = (g: Guard, command: string, extra: NodeJS.ProcessEnv = {}) => correr(g, command, extra);
/** Cada comando con el resultado esperado, en las dos guardias. */
function comprobar(casos: string[], status: 0 | 2, extra: NodeJS.ProcessEnv = {}) {
  for (const g of GUARDS) {
    for (const c of casos) {
      const r = vaCon(g, c, extra);
      assert.equal(r.status, status, `${g} (${JSON.stringify(extra)}): ${c}\n${r.stderr}`);
    }
  }
}

test("$TMPDIR exime sólo si está definida, es absoluta y no es la raíz, la carpeta personal ni un padre", () => {
  const usos = ["rm -rf $TMPDIR/*", "rm -rf $TMPDIR/home", 'rm -rf "${TMPDIR}/x"'];
  comprobar(usos, 2);
  for (const TMPDIR of ["", "/", "//", "/.", "tmp", "./tmp", "/tmp/.."]) comprobar(usos, 2, { TMPDIR });
  const HOME = path.join(casa, "gente", "ana");
  mkdirSync(HOME, { recursive: true });
  for (const TMPDIR of [HOME, `${HOME}/`, path.dirname(HOME), casa]) comprobar(usos, 2, { TMPDIR, HOME });
  comprobar(["rm -rf ${TMPDIR:-/tmp}/x"], 2, { TMPDIR: "/" });
  comprobar(["rm -rf ${TMPDIR:-/}/x", "rm -rf ${TMPDIR:-/home}/x", "rm -rf ${TMPDIR-/tmp}/x", "rm -rf ${TMPDIR:-/tmp}/../x", "rm -rf ${OTRA:-/tmp}/x", "rm -rf $TMPDIR"], 2);
  comprobar(["rm -rf ${TMPDIR:-/tmp}/x", 'rm -rf "${TMPDIR:-/tmp}/x"'], 0);
});

test("$TMPDIR definida exime; un enlace a la raíz o a la carpeta personal, no", { skip: soloPosix("usa /tmp y enlaces") }, () => {
  comprobar(["rm -rf $TMPDIR/x", "rm -rf $TMPDIR/*", 'rm -rf "${TMPDIR}/x"', "rm -rf ${TMPDIR:-/tmp}/x"], 0, { TMPDIR: "/tmp" });
  comprobar(["rm -rf $TMPDIR/x"], 0, { TMPDIR: path.join(casa, "tmp") });
  symlinkSync("/", path.join(casa, "a-la-raiz"));
  symlinkSync(casa, path.join(casa, "a-casa"));
  for (const n of ["a-la-raiz", "a-casa"]) comprobar(["rm -rf $TMPDIR/x"], 2, { TMPDIR: path.join(casa, n) });
});

test("una variable reasignada en el mismo comando no exime", () => {
  comprobar(
    [
      "D=$(mktemp -d); D=/otra; rm -rf $D",
      "D=/otra; D=$(mktemp -d); rm -rf $D/x",
      'D=$(mktemp -d) && export D=/otra && rm -rf "$D"/x',
      "D=$(mktemp -d); D+=/../../otra; rm -rf $D",
      "D=$(mktemp -d)/../../otra; rm -rf $D",
      "D=$(mktemp -d; echo /otra); rm -rf $D",
      "D=$(mktemp -d); read D < lista; rm -rf $D",
      "D=$(mktemp -d); for D in /otra; do rm -rf $D; done",
      "D=$(mktemp -d); unset D; rm -rf $D/x",
      "D=$(mktemp -d); printf -v D /otra; rm -rf $D",
      "D=$(mktemp -d) true; rm -rf $D/x",
      "D=/otra; rm -rf $D",
    ],
    2,
  );
  comprobar(["TMPDIR=/otra; rm -rf $TMPDIR/x", "export TMPDIR=/otra; rm -rf $TMPDIR/x", "TMPDIR=$OTRA; rm -rf $TMPDIR/x", "unset TMPDIR; rm -rf $TMPDIR/x", "TMPDIR=/tmp/a; TMPDIR=/otra; rm -rf $TMPDIR/x", "TMPDIR=/otra; rm -rf ${TMPDIR:-/tmp}/x"], 2, { TMPDIR: "/tmp" });
  comprobar(["TMPDIR=/tmp/a npm test; rm -rf $TMPDIR/x"], 2);
  comprobar(
    [
      'D=$(mktemp -d) && rm -rf "$D"',
      'D="$(mktemp -d)"; rm -rf "$D"; unset D',
      "D=$(mktemp -d /tmp/x.XXXX 2>/dev/null || exit 1); rm -rf ${D}/a",
      'D=$(mktemp -d "$(pwd)/x.XXXX"); rm -rf "$D"',
      "D=`mktemp -d`; rm -rf $D",
      "D=$(mktemp -d)/sub; rm -rf $D",
      "A=$(mktemp -d) B=$(mktemp -d); rm -rf $A $B",
      "export D=$(mktemp -d); rm -rf $D/x",
      "local D; D=$(mktemp -d); rm -rf $D",
      "TMPDIR=/tmp/a; mkdir -p $TMPDIR; rm -rf $TMPDIR/x",
      "TMPDIR=$(mktemp -d); rm -rf $TMPDIR/x",
    ],
    0,
  );
});

test("un enlace creado en el mismo comando, antes del borrado, no exime", () => {
  comprobar(
    [
      "ln -s ~ /tmp/trama-l && rm -rf /tmp/trama-l/x",
      "ln -sfn ~ /tmp/trama-l; rm -rf /tmp/trama-l",
      "ln --symbolic ~ /tmp/trama-l; rm -rf /tmp//trama-l/./x",
      'ln -s "$HOME" "/tmp/trama-l"; rm -rf /tmp/trama-?/x',
      "ln -s ~ /tmp/trama-l; rm -rf /tmp/{otra,trama-l}/x",
      "ln -s /otra/datos /tmp/trama-d/; rm -rf /tmp/trama-d/datos/x",
      "ln -s -t /tmp/trama-d /otra/datos; rm -rf /tmp/trama-d/datos/x",
      "cd /tmp && ln -s ~ trama-l && rm -rf /tmp/trama-l/x",
      "cd /tmp && ln -s /otra/datos && rm -rf /tmp/datos/x",
      "D=$(mktemp -d); ln -s ~ $D/l; rm -rf ${D}/l/x",
      "D=$(mktemp -d); ln -s ~ $D/l; rm -rf $D/*/x",
    ],
    2,
  );
  comprobar(
    [
      "rm -rf /tmp/trama-l; ln -s ~ /tmp/trama-l",
      "ln -s ~ /tmp/trama-d/l; rm -rf /tmp/trama-d",
      "ln -s ~ /tmp/trama-d/l; rm -rf /tmp/trama-d/*",
      "D=$(mktemp -d); ln -s ~ $D/l; rm -rf $D",
      "ln -s ~ /tmp/trama-l; rm -rf /tmp/trama-otra/x",
      "ln a /tmp/trama-l; rm -rf /tmp/trama-l",
    ],
    0,
  );
});

test("compose que no se puede revisar: bloquea en las dos guardias; sin PyYAML lo lee la de Node", () => {
  const d = path.join(casa, "compose");
  mkdirSync(d);
  const archivo = (nombre: string, texto: string) => (writeFileSync(path.join(d, nombre), texto), path.join(d, nombre));
  const sano = archivo("sano.yaml", "services:\n  web:\n    image: nginx\n    ports:\n      - \"80:80\"\n");
  const malo = archivo("malo.yaml", "services:\n  web:\n    image: nginx\n    privileged: true\n");
  const roto = archivo("roto.yaml", "services: {web: [\n");
  const enorme = archivo("enorme.yaml", `services:\n  web:\n    image: nginx\n${"# relleno\n".repeat(210_000)}`);
  const raro = archivo("raro.yaml", "services:\n  web:\n    image: nginx\n    <<: *no-esta\n");
  const up = (f: string) => `docker compose -f '${f}' up -d`;
  comprobar([up(sano), up(path.join(d, "no-hay.yaml"))], 0);
  comprobar([up(malo), up(roto), up(enorme), up(raro)], 2);
  if (process.platform === "win32") return;
  // Lo que PyYAML sabe leer y es de todos los días.
  const anclas = archivo("anclas.yaml", "x-base: &base\n  restart: always\nservices:\n  web:\n    <<: *base\n    image: nginx\n    ports: !override\n      - \"81:80\"\n");
  assert.equal(vaCon("sh", up(anclas)).status, 0);
  const anclasMalas = archivo("anclas-malas.yaml", "x-base: &base\n  privileged: true\nservices:\n  web:\n    <<: *base\n    image: nginx\n");
  assert.equal(vaCon("sh", up(anclasMalas)).status, 2);
  // Sin PyYAML (un módulo `yaml` que no carga, adelante en el camino).
  const sinYaml = path.join(casa, "sin-yaml");
  mkdirSync(sinYaml);
  writeFileSync(path.join(sinYaml, "yaml.py"), 'raise ImportError("no hay yaml")\n');
  const extra = { PYTHONPATH: sinYaml };
  assert.equal(vaCon("sh", up(sano), extra).status, 0);
  assert.equal(vaCon("sh", "docker compose ps", extra).status, 0);
  const r = vaCon("sh", up(malo), extra);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /privileged/);
  const sinNode = vaCon("sh", up(sano), { ...extra, PA_NODE: path.join(casa, "no-hay-node") });
  assert.equal(sinNode.status, 2);
  assert.match(sinNode.stderr, /PyYAML.*node/);
});

test("guard.json roto: avisa y frena sólo lo que borra o formatea", () => {
  const roturas: [string, string, RegExp][] = [
    ["json", "{roto", /no es un JSON válido/],
    ["vacio", "", /no es un JSON válido/],
    ["lista", "[1]", /no es un objeto/],
    ["montajes", '{"montajes":"/mnt/x"}', /«montajes»/],
    ["congelado", '{"congelado":["x"]}', /«congelado»/],
  ];
  for (const [nombre, texto, que] of roturas) {
    const TRAMA_GUARD_CONFIG = path.join(casa, `guard-${nombre}.json`);
    writeFileSync(TRAMA_GUARD_CONFIG, texto);
    for (const g of GUARDS) {
      for (const c of ["rm foo.txt", "sudo rm -r build", "rm -rf /tmp/trama-x", "dd if=a of=b", "wipefs -n x", "btrfs subvolume list /", "mkfs.ext4 -n x", "find . -exec rm {} +"]) {
        const r = vaCon(g, c, { TRAMA_GUARD_CONFIG });
        assert.equal(r.status, 2, `${g} ${nombre}: ${c}`);
        assert.match(r.stderr, /configuración de la guardia está rota/);
        assert.match(r.stderr, que);
        assert.ok(r.stderr.includes(TRAMA_GUARD_CONFIG), "dice qué archivo arreglar");
      }
      for (const c of ["ls -la", "git status", "git rm viejo.ts", "cat add.txt", "docker run --rm debian true", "echo 'rm x'"]) {
        const r = vaCon(g, c, { TRAMA_GUARD_CONFIG });
        assert.equal(r.status, 0, `${g} ${nombre}: ${c}\n${r.stderr}`);
        assert.match(r.stderr, que, "avisa igual");
      }
    }
  }
  const TRAMA_GUARD_CONFIG = path.join(casa, "guard-sano.json");
  writeFileSync(TRAMA_GUARD_CONFIG, '{"montajes":["/mnt/x"],"congelado":null}');
  for (const g of GUARDS) for (const cfg of [TRAMA_GUARD_CONFIG, path.join(casa, "guard-que-no-esta.json")]) assert.deepEqual([vaCon(g, "rm foo.txt", { TRAMA_GUARD_CONFIG: cfg }).status, vaCon(g, "rm foo.txt", { TRAMA_GUARD_CONFIG: cfg }).stderr], [0, ""]);
});

test("si no se puede leer la entrada, dice el error de verdad", { skip: soloPosix("abre una carpeta como entrada") }, () => {
  for (const g of GUARDS) {
    const fd = openSync(casa, "r");
    try {
      const guion = path.join(HOOKS, `destructive-guard.${g}`);
      const r = spawnSync(g === "sh" ? "bash" : process.execPath, [guion], { stdio: [fd, "pipe", "pipe"], encoding: "utf8", env: entornoBase });
      assert.equal(r.status, 2, g);
      assert.match(r.stderr, SIN_REVISAR, g);
      assert.match(r.stderr, /no se pudo leer la entrada del hook \(.*(EISDIR|Is a directory)/, g);
      assert.doesNotMatch(r.stderr, /llegó vacía/, g);
    } finally {
      closeSync(fd);
    }
  }
});
