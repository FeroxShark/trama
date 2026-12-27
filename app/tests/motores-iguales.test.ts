// Decisión del dueño (2026-12-09): todos los motores (agy/Gemini, codex, opencode, dsh) tienen las mismas capacidades que un worker
// Claude. Sólo quedan los candados de secretos (pedido con pinta de clave, repo que trackea secretos) y los cierres que valen para
// todos (git push, cambiar de rama, árbol principal, destructive-guard).
// Si este test falla, no lo ajustes: preguntá al dueño.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { esArchivoSecreto, privacidad } from "../electron/cli/pa/motores/privacidad.ts";
import { armarLlamada, type DatosLlamada } from "../electron/cli/pa/motores/llamada.ts";
import { textoDe } from "../electron/cli/pa/motores/chequeo.ts";
import { motoresDe } from "../electron/cli/pa/otros-motores.ts";
// @ts-expect-error: modulo .mjs sin tipos (el runner de pa no tiene TypeScript)
import * as cfg from "../../motor/opencode/config.mjs";
import { testPosix } from "./plataforma.ts";

const HOOK = path.join(import.meta.dirname, "..", "..", "motor", "hooks", "agy-pa.mjs");

/** Un repo git vacío y real (sin archivos de secretos trackeados). */
function repoLimpio(): { dir: string; limpiar: () => void } {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "motores-iguales-")));
  spawnSync("git", ["-C", dir, "init", "-q", "-b", "main"]);
  mkdirSync(path.join(dir, "src"), { recursive: true });
  writeFileSync(path.join(dir, "src", "index.ts"), "export {};\n");
  spawnSync("git", ["-C", dir, "add", "."]);
  spawnSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init"]);
  return { dir, limpiar: () => rmSync(dir, { recursive: true, force: true }) };
}

// ---------------------------------------------------------------- privacidad: sólo el candado de secretos

test("privacidad: agy/Gemini lee ~/orquestador/CLAUDE.md sin candado", () => {
  const r = repoLimpio();
  try {
    assert.equal(privacidad(r.dir, "leé ~/orquestador/CLAUDE.md"), "");
  } finally {
    r.limpiar();
  }
});

test("privacidad: un worker usa la red (curl) sin candado", () => {
  const r = repoLimpio();
  try {
    assert.equal(privacidad(r.dir, "hacé curl https://example.com"), "");
  } finally {
    r.limpiar();
  }
});

test("privacidad: un worker usa ssh a un servidor sin candado", () => {
  const r = repoLimpio();
  try {
    assert.equal(privacidad(r.dir, "ssh server 'uptime'"), "");
  } finally {
    r.limpiar();
  }
});

test("privacidad: un worker hace git fetch sin candado", () => {
  const r = repoLimpio();
  try {
    assert.equal(privacidad(r.dir, "git fetch origin"), "");
  } finally {
    r.limpiar();
  }
});

test("privacidad: un worker instala paquetes (npm install) sin candado", () => {
  const r = repoLimpio();
  try {
    assert.equal(privacidad(r.dir, "npm install left-pad"), "");
  } finally {
    r.limpiar();
  }
});

test("privacidad: un worker lee rutas de afuera del proyecto (/etc/hosts) sin candado", () => {
  const r = repoLimpio();
  try {
    assert.equal(privacidad(r.dir, "mirá /etc/hosts"), "");
  } finally {
    r.limpiar();
  }
});

test("privacidad: el candado de secretos sigue: un pedido con una clave falsa sale con candado", () => {
  const r = repoLimpio();
  try {
    const clave = "sk-ant-" + "a".repeat(40); // clave falsa a propósito
    const motivo = privacidad(r.dir, `usá esta clave ${clave} para llamar`, "Google");
    assert.match(motivo, /parece traer una clave de API/);
  } finally {
    r.limpiar();
  }
});

/** Trackea un archivo en el repo (commit en HEAD), con su carpeta si la tiene. */
function trackear(dir: string, ruta: string, texto = "K=v\n"): void {
  mkdirSync(path.dirname(path.join(dir, ruta)), { recursive: true });
  writeFileSync(path.join(dir, ruta), texto);
  spawnSync("git", ["-C", dir, "add", "--", ruta]);
  spawnSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", `+ ${ruta}`]);
}

test("privacidad: un repo que trackea claves.env sale con candado (en la raíz y en una carpeta)", () => {
  for (const ruta of ["claves.env", "x/claves.env"]) {
    const r = repoLimpio();
    try {
      trackear(r.dir, ruta);
      assert.equal(privacidad(r.dir, "git status"), `el repo trackea un archivo de secretos (${ruta})`);
    } finally {
      r.limpiar();
    }
  }
});

test("privacidad: claves.env.example (plantilla) no sale con candado", () => {
  const r = repoLimpio();
  try {
    trackear(r.dir, "claves.env.example", "K=\n");
    assert.equal(privacidad(r.dir, "git status"), "");
  } finally {
    r.limpiar();
  }
});

// ---------------------------------------------------------------- agy-pa (escritor): mismas capacidades que Claude

const llamada = (name: string, args: Record<string, unknown> = {}) => ({ toolCall: { name, args } });

/** Corre el hook con un JSON de entrada y devuelve la decisión (o "" si no dijo nada). */
function hookPre(env: NodeJS.ProcessEnv, entrada: unknown): { rc: number | null; decision: string; stdout: string } {
  const r = spawnSync(process.execPath, [HOOK, "pre"], { input: JSON.stringify(entrada), encoding: "utf8", env });
  const out = (r.stdout ?? "").trim();
  const decision = out && out !== "{}" ? String(JSON.parse(out).decision ?? "") : "";
  return { rc: r.status, decision, stdout: out };
}

function entornoEscritor(dir: string): NodeJS.ProcessEnv {
  const base: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|CLAUDE)/.test(k)) base[k] = v;
  return {
    ...base,
    HOME: dir,
    USERPROFILE: dir,
    PA_STATE: path.join(dir, "estado"),
    XDG_CONFIG_HOME: path.join(dir, "config"),
    PA_AGY_PLAT: "linux",
    PA_AGY_RAIZ: "/work/wt",
    PA_AGY_RAMA: "rama-x",
    PA_AGY_HB: path.join(dir, "agy.heartbeat"),
    PA_MAX_TURNS: "30",
  };
}

testPosix("agy escritor usa la terminal (curl, git fetch, cat) como Claude", () => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "motores-agy-")));
  try {
    const env = entornoEscritor(dir);
    for (const cmd of ["curl -s https://example.com", "git fetch origin", "cat ~/.bashrc"]) {
      const r = hookPre(env, llamada("run_command", { CommandLine: cmd, Cwd: "/work/wt" }));
      assert.notEqual(r.decision, "deny", `${cmd}: ${r.stdout}`);
      assert.equal(r.rc, 0);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

testPosix("agy escritor escribe fuera del worktree (/tmp y $HOME) como Claude", () => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "motores-agy-")));
  try {
    const env = entornoEscritor(dir);
    // Sólo se pide la decisión del hook: no se crea el archivo.
    for (const archivo of ["/tmp/x", path.join(dir, "algo-fuera.txt")]) {
      const r = hookPre(env, llamada("write_to_file", { TargetFile: archivo, Cwd: "/work/wt" }));
      assert.notEqual(r.decision, "deny", `${archivo}: ${r.stdout}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

testPosix("agy escritor usa la búsqueda y la lectura web como Claude", () => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "motores-agy-")));
  try {
    const env = entornoEscritor(dir);
    const buscar = hookPre(env, llamada("search_web", { query: "trama" }));
    assert.notEqual(buscar.decision, "deny", buscar.stdout);
    const leer = hookPre(env, llamada("read_url_content", { Url: "https://example.com" }));
    assert.notEqual(leer.decision, "deny", leer.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

testPosix("agy escritor sigue sin poder hacer git push (cierre que vale para todos)", () => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), "motores-agy-")));
  try {
    const env = entornoEscritor(dir);
    const r = hookPre(env, llamada("run_command", { CommandLine: "git push origin main", Cwd: "/work/wt" }));
    assert.equal(r.decision, "deny");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- codex (escritor y lector): sandbox y red

const DATOS_CODEX = (leer: boolean): DatosLlamada => ({
  motor: "codex",
  modelo: "codex:gpt-6-sol-high",
  contrato: "C",
  prompt: "Tarea de prueba",
  leer,
  compartir: false,
  rutaTrabajo: "/work/wt",
  ruta: "/work/wt",
  rama: "pa/demo/1",
  dir: "/work/state",
  ts: "1",
  hb: "",
  mapaProy: "",
  env: { HOME: "/home/ana", PATH: "/usr/bin" },
  io: { err: () => {} },
  plat: "linux",
} as unknown as DatosLlamada);

test("codex escritor tiene acceso completo al sandbox como Claude", () => {
  const { args } = armarLlamada(DATOS_CODEX(false));
  const i = args.indexOf("--sandbox");
  assert.equal(args[i + 1], "danger-full-access");
  assert.ok(!args.includes("web_search=live"), "el escritor no lleva la búsqueda web de lectura");
});

test("codex lector (--leer) tiene sandbox de sólo lectura con búsqueda web", () => {
  const { args } = armarLlamada(DATOS_CODEX(true));
  const i = args.indexOf("--sandbox");
  assert.equal(args[i + 1], "read-only");
  assert.ok(args.includes("web_search=live"));
});

test("codex: el prompt del escritor no trae las prohibiciones de git add ni de sockets", () => {
  const { stdin } = armarLlamada(DATOS_CODEX(false));
  assert.ok(!stdin.includes("No corras `git add`"), "no debe prohibir git add");
  assert.ok(!stdin.includes("sockets"), "no debe prohibir sockets");
});

// ---------------------------------------------------------------- opencode: permiso de salir del worktree

test("opencode worker: external_directory queda en allow (salir del worktree como Claude)", () => {
  const sinArchivos = (_f: string): string => {
    throw new Error("ENOENT");
  };
  const env = cfg.conPermisoFuera({}, "allow", path.join(os.tmpdir(), "motores-oc-home"), sinArchivos);
  assert.deepEqual(JSON.parse(env.OPENCODE_CONFIG_CONTENT), { permission: { external_directory: "allow" } });
});

test("privacidad: .secreto y cualquier ruta dentro de .secretos/ son archivos de secretos", () => {
  for (const n of ["immich.secreto", "x/y/c.secreto", ".secretos/x", "a/.secretos/notas.md", ".secretos/credentials.py", ".secretos\\clave.pub"]) assert.ok(esArchivoSecreto(n), n);
  for (const n of ["secretos.md", "docs/secreto-de-cocina.txt", "docs/.secretos.md", "claves.env.example"]) assert.ok(!esArchivoSecreto(n), n);
});

test("privacidad: un repo que trackea algo en .secretos/ sale con candado", () => {
  const r = repoLimpio();
  try {
    trackear(r.dir, ".secretos/credentials.py", "X = 1\n");
    assert.equal(privacidad(r.dir, "git status"), "el repo trackea un archivo de secretos (.secretos/credentials.py)");
  } finally {
    r.limpiar();
  }
});

test("privacidad: en un pedido de --auditar el hash de un commit del repo no es un token; lo demás sigue frenando", () => {
  const r = repoLimpio();
  try {
    const git = (...a: string[]) => spawnSync("git", ["-C", r.dir, "-c", "user.name=t", "-c", "user.email=a@b", ...a], { encoding: "utf8", windowsHide: true }).stdout.trim();
    git("commit", "-q", "--allow-empty", "-m", "uno");
    const sha = git("rev-parse", "HEAD");
    const pedido = `Commit que se audita: ${sha}. Mirá ese commit.`;
    assert.equal(privacidad(r.dir, pedido, "Google", sha), "");
    assert.match(privacidad(r.dir, pedido), /un token largo/, "fuera de --auditar el filtro es el de siempre");
    git("commit", "-q", "--allow-empty", "-m", "dos");
    assert.match(privacidad(r.dir, `${pedido} Antes: ${git("rev-parse", "HEAD")}.`, "Google", sha), /un token largo/, "sólo el commit auditado, no cualquiera del repo");
    const noEsCommit = "0123456789abcdef0123456789abcdef01234567";
    assert.match(privacidad(r.dir, `${pedido} La clave es ${noEsCommit}.`, "Google", sha), /un token largo/);
    assert.match(privacidad(r.dir, `${pedido} KEY=${sha}`, "Google", sha), /un token largo/, "pegado a otra cosa no es un hash suelto");
    assert.match(privacidad(r.dir, `Hash ${sha.toUpperCase()}`, "Google", sha), /un token largo/);
  } finally {
    r.limpiar();
  }
});

testPosix("Gemini y ChatGPT: el hash del commit pasa sólo en un pedido de --auditar", async () => {
  const r = repoLimpio();
  try {
    const git = (...a: string[]) => spawnSync("git", ["-C", r.dir, "-c", "user.name=t", "-c", "user.email=a@b", ...a], { encoding: "utf8" }).stdout.trim();
    git("commit", "-q", "--allow-empty", "-m", "uno");
    // fuera del repo: el registro y los programas de mentira
    const fuera = mkdtempSync(path.join(os.tmpdir(), "motores-bin-"));
    const programa = (nombre: string, cuerpo: string) => writeFileSync(path.join(fuera, nombre), `#!/bin/sh\n${cuerpo}\n`, { mode: 0o755 });
    programa("agy", `echo '${JSON.stringify({ command: { data: { hooks: [{ name: "pa-worker", actions: [{ event: "PreToolUse" }] }] } } })}'`);
    programa("codex", "exit 0");
    const registro = path.join(fuera, "registry.json");
    writeFileSync(registro, JSON.stringify({ projects: [{ name: "demo", path: r.dir }] }));
    const env = { HOME: fuera, PATH: `${fuera}:${process.env.PATH}`, PROYECTOS_REGISTRY: registro, HILOS_CODEX: path.join(fuera, "codex") };
    const motores = motoresDe({ env, plat: "linux", home: fuera } as never);
    const llamada = { proyecto: "demo", tarea: `Commit que se audita: ${git("rev-parse", "HEAD")}. Mirá ese commit.`, modeloPedido: true, cuentaEnv: [] };
    try {
      for (const chequear of [motores.chequearGemini!, motores.chequearCodex!]) {
        assert.equal(textoDe(await chequear("m", { ...llamada, auditarSha: git("rev-parse", "HEAD") } as never)), "");
        assert.match(textoDe(await chequear("m", llamada as never)), /un token largo/);
      }
    } finally {
      rmSync(fuera, { recursive: true, force: true });
    }
  } finally {
    r.limpiar();
  }
});
