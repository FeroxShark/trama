// La guardia de comandos de los workers de Grok en Linux (motor/hooks/grok-guard.mjs): entiende el pedido de Grok y frena lo mismo que a los otros
// motores, más lo que daña el `.git` compartido. Lo de todos los días de un worker tiene que pasar.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { danaElRepo, revisar } from "../../motor/hooks/grok-guard.mjs";
import { errorDeGrok, grokSinConversacion, grokSinCupo } from "../electron/cli/pa/cupo-grok.ts";
import { chequeoGrok } from "../electron/cli/pa/motores/chequeo.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { testPosix } from "./plataforma.ts";

const casa = carpetaTemporal("pa-grok-guardia-");
const cwd = path.join(casa, "worktree");
mkdirSync(path.join(cwd, "sub"), { recursive: true });
const env = { ...process.env, HOME: casa, USERPROFILE: casa, XDG_CONFIG_HOME: path.join(casa, ".config"), PA_WORKER: "1" };
const pedido = (command: string) => ({ hookEventName: "pre_tool_use", toolName: "run_terminal_command", toolInput: { command }, cwd });

testPosix("frena los borrados que se escapan del worktree o tocan .git, y las ramas del repo compartido", () => {
  for (const c of ["rm -r ../otra", "rm -Rf ../otra", "rm --recursive ../otra", "cd .. && rm -r otra", "rm -r .", "rm -r .git", "sudo rm -r /x", "rm -r $X/y", "find .. -name x -delete", "find ../otra -exec rm {} +", "git update-ref -d refs/heads/main", "git -C ../otra update-ref -d refs/heads/x", "git reflog expire --all", "git gc --prune=now"])
    assert.ok(danaElRepo(c, cwd, env), c);
  for (const c of ["rm -r sub", "cd sub && rm -r cosa", "rm nota.txt", "find . -name '*.tmp' -delete", "find sub -delete", "git commit -m 'rm -r ../otra'", "git branch --list", "git gc", "echo 'git update-ref -d x'", "npm test"])
    assert.equal(danaElRepo(c, cwd, env), null, c);
});

testPosix("entiende los nombres de Grok, corre las reglas de los workers y, si no entiende el pedido, no lo deja pasar", () => {
  assert.equal(revisar(pedido("ls -la && git status"), env), null);
  assert.match(revisar(pedido("git stash"), env)!, /stash/);
  assert.match(revisar(pedido("git add -A"), env)!, /git add/);
  assert.match(revisar(pedido("rm -rf ~/algo"), env)!, /GUARD|afuera/);
  assert.match(revisar(pedido("dd if=/dev/zero of=/dev/sda"), env)!, /GUARD/);
  assert.ok(revisar({ toolName: "read_file", toolInput: { target_file: path.join(casa, ".secretos", "x") }, cwd }, env));
  assert.equal(revisar({ toolName: "read_file", toolInput: { target_file: path.join(cwd, "a.ts") }, cwd }, env), null);
  for (const roto of [null, {}, { toolName: "Shell", toolInput: {}, cwd }]) assert.ok(revisar(roto, env));
});

test("el límite sale del error del programa, nunca de lo que escribió el worker", () => {
  assert.equal(grokSinCupo(errorDeGrok({ errors: ["Usage limit exceeded."] }, "")), true);
  assert.equal(grokSinCupo(errorDeGrok(null, "Error: rate limit exceeded")), true);
  assert.equal(grokSinCupo(errorDeGrok({ errors: ["tool crashed"], result: "429 rate limit" } as never, "")), false);
  assert.equal(grokSinCupo(errorDeGrok({ subtype: "error_max_turns" }, "rate limit, retrying")), false);
  assert.equal(grokSinCupo("src/a.ts:429: error de tipos"), false);
  assert.equal(grokSinConversacion("Error: Session does not exist: abc"), true);
});

testPosix("un bwrap que está pero no anda es motivo para pasar a otro candidato", () => {
  const h = carpetaTemporal("pa-grok-bwrap-");
  mkdirSync(path.join(h, ".grok"));
  writeFileSync(path.join(h, ".grok", "auth.json"), "{}");
  const spawn = (f: string) => ({ status: f.endsWith("bwrap") ? 1 : 0, stdout: "", stderr: f.endsWith("bwrap") ? "bwrap: No permissions to create new namespace" : "" });
  const r = chequeoGrok({ proyecto: "demo", tarea: "x", env: { HOME: h }, plat: "linux", buscar: () => "/bin/grok", spawn: spawn as never });
  assert.match(JSON.stringify(r), /bwrap no anda en este sistema/);
});
