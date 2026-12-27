// `pa <proyecto> --auditar … [--async]` de punta a punta, con el `pa` de TS de verdad (y su hijo de --async de verdad), un `claude` que
// corta por cupo y un `codex` falsos. El relevo a ChatGPT pasa por el candado de secretos con la tarea de la auditoría, que trae el hash
// del commit: ese hash, y ningún otro, tiene que pasar; y el permiso tiene que llegar al hijo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { entornoPa } from "./entorno-pa.ts";
import { testPosix as test } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("pa-auditar-hijo-"));
after(() => rmSync(raiz, { recursive: true, force: true }));
const PA = path.join(import.meta.dirname, "..", "electron", "cli", "pa.ts");
const OTRO = path.join(import.meta.dirname, "paridad", "otro-falso.mjs");

let n = 0;
function auditar(async: boolean, pedido = "") {
  const dir = path.join(raiz, `m${++n}`);
  const [proy, home, shim, estado] = ["demo", "home", "shim", "estado"].map((x) => path.join(dir, x)) as [string, string, string, string];
  for (const d of [proy, home, shim, estado]) mkdirSync(d, { recursive: true });
  const git = (...a: string[]) => spawnSync("git", ["-C", proy, "-c", "user.name=t", "-c", "user.email=a@b", ...a], { encoding: "utf8" }).stdout.trim();
  git("init", "-q", "-b", "main");
  git("commit", "-q", "--allow-empty", "-m", "base");
  git("checkout", "-q", "-b", "pa/demo/rama");
  writeFileSync(path.join(proy, "a.ts"), "export const a = 1;\n");
  git("add", "a.ts");
  git("commit", "-qm", "toca a.ts");
  git("checkout", "-q", "main");
  const registro = path.join(dir, "registry.json");
  writeFileSync(registro, JSON.stringify({ projects: [{ name: "demo", path: proy }] }));
  const cortado = path.join(dir, "cortado");
  const log = path.join(dir, "falsos.jsonl");
  const programa = (nombre: string, cuerpo: string) => {
    writeFileSync(path.join(shim, nombre), `#!/bin/sh\n${cuerpo}\n`);
    chmodSync(path.join(shim, nombre), 0o755);
  };
  programa("claude", `[ "$1" = --version ] && { echo 2.0.0; exit 0; }\n: > '${cortado}'\necho '{"type":"result","subtype":"success","is_error":true,"result":"You have hit your session limit"}'\nexit 1`);
  programa("codex", `[ "$1" = login ] && { echo 'Logged in using ChatGPT' >&2; exit 0; }\nexec '${process.execPath}' '${OTRO}' codex "$@"`);
  programa("reparto", `case "$1" in\n--tipo) if [ -f '${cortado}' ]; then echo '{"modelo":"codex:gpt-6.2-sol-high","effort":"","motivo":"con cupo"}'; else echo '{"modelo":"claude-sonnet-5-5","effort":"high","motivo":"con cupo"}'; fi ;;\nesac`);
  const env = entornoPa({
    HOME: home, USER: "gonza", XDG_CONFIG_HOME: path.join(home, ".config"), PATH: `${shim}:${process.env.PATH}`, PA_STATE: estado, PA_PROJ: path.join(home, ".claude", "projects"),
    PROYECTOS_REGISTRY: registro, TRAMA_MODELOS: path.join(dir, "no-hay.json"), PA_REPARTO: path.join(shim, "reparto"), HILOS_CODEX: path.join(shim, "codex"), TRAMA_FALSO_LOG: log,
    CLAUDE_CODE_OAUTH_TOKEN: "de-mentira", PA_JEFE: "", PA_JEFE_ID: "",
  });
  const pa = (...a: string[]) => spawnSync(process.execPath, [PA, ...a], { encoding: "utf8", env, timeout: 90_000 });
  const r = pa("demo", "--sin-jefe", "--auditar", "pa/demo/rama", "--tipo", "debug", ...(async ? ["--async"] : []), "--", `Se pide porque toca algo sensible. Empezá por eso.${pedido}`);
  let dijo = r.stdout + r.stderr;
  if (async) {
    const id = /\(id: ([\w-]+)/.exec(dijo)?.[1];
    assert.ok(id, dijo);
    const e = pa("--esperar", "demo", "--id", id);
    const delHijo = path.join(estado, "demo", `${id}.log`);
    dijo += e.stdout + e.stderr + (existsSync(delHijo) ? readFileSync(delHijo, "utf8") : "");
  }
  const siguioEnCodex = existsSync(log) && readFileSync(log, "utf8").split("\n").some((l) => l.includes('"codex","exec"'));
  return { dijo, siguioEnCodex };
}

for (const [como, async] of [["en primer plano", false], ["el hijo de --async", true]] as const) {
  test(`auditoría cortada por cupo, ${como}: sigue en ChatGPT aunque la tarea traiga el hash del commit`, { timeout: 200_000 }, () => {
    const r = auditar(async);
    assert.ok(r.siguioEnCodex, r.dijo);
    assert.doesNotMatch(r.dijo, /un token largo/);
  });

  test(`auditoría cortada por cupo, ${como}: una clave inventada en la misma tarea la sigue frenando`, { timeout: 200_000 }, () => {
    const r = auditar(async, " Probá con 0123456789abcdef0123456789abcdef01234567");
    assert.equal(r.siguioEnCodex, false, r.dijo);
    assert.match(r.dijo, /un token largo/);
  });
}
