import assert from "node:assert/strict";
import test from "node:test";
// @ts-expect-error módulo .mjs del motor, sin tipos
import { guardiasWorker } from "../../motor/hooks/guardias-worker.mjs";

const env = { HOME: "/home/worker", XDG_CONFIG_HOME: "/nada" };
const bash = (command: string) => ({ tool_name: "Bash", tool_input: { command }, cwd: "/tmp" });
const sinCaer = (doc: unknown) => {
  try { return guardiasWorker("claude", doc, env); } catch (e) { assert.fail(`el hook se cayó: ${(e as Error).message}`); }
};

const heredocs = [
  "python3 - <<'PY'\nopen(\"x.py\",\"w\").write(\"import os\\nprint(os.path.basename(p))\")\nPY",
  "python3 - <<PY\nprint(1)\nPY",
  "cat > f <<EOF\nhola\nEOF",
  "",
];

for (const command of heredocs) {
  test(`no se cae con el comando ${JSON.stringify(command).slice(0, 40)}`, () => {
    assert.equal(sinCaer(bash(command)), null);
  });
}

test("no se cae sin `command` en tool_input", () => {
  assert.equal(sinCaer({ tool_name: "Bash", tool_input: {} }), null);
});

test("no se cae si un valor de tool_input no es texto", () => {
  assert.equal(sinCaer({ tool_name: "Bash", tool_input: { command: "ls", workdir: {} } }), null);
});

test("si la guardia falla y el comando nombra un secreto, niega con motivo de error interno", () => {
  // Un getter que tira fuerza un error interno antes de llegar a las reglas.
  const entrada = { command: "cat .secretos/token", get workdir(): string { throw new Error("roto"); } };
  const motivo = sinCaer({ tool_name: "Bash", tool_input: entrada });
  assert.equal(motivo, "error interno de la guardia");
});

test("un apóstrofo en un comentario no apaga las demás guardias", () => {
  for (const antes of ["# don't\n", "ls # it's\n", "echo don\\'t\n"]) {
    for (const [c, motivo] of [["cat ~/.secretos/x", /secretos/], ["git stash", /stash/], ["git add -A", /add/], ["git commit -m 'x\n\nCo-Authored-By: a <b>'", /Co-Authored-By|firma/i]] as const) {
      assert.match(sinCaer(bash(antes + c)) ?? "pasó", motivo, antes + c);
    }
    assert.equal(sinCaer(bash(`${antes}git status`)), null);
  }
  // Un script para otra terminal, con el comentario adentro, y lo que corre un heredoc sin comillas.
  for (const c of ["bash <<'X'\n# don't\ncat ~/.secretos/x\nX", "bash -c \"# don't\ncat ~/.secretos/x\"", "cat > a <<'X'\ndon't\nX\ncat ~/.secretos/x", "cat <<X\n# $(cat ~/.secretos/x)\nX"]) {
    assert.match(sinCaer(bash(c)) ?? "pasó", /secretos/, c);
  }
  assert.equal(sinCaer(bash("ls # cat ~/.secretos/x")), null);
});

test("un renglón cortado con una barra es el mismo comando; con dos barras, no", () => {
  for (const c of ["cat \\\n  ~/.secretos/x", "cat a \\\n\\\n ~/.secr\\\netos/x", "echo a\\\\\ncat ~/.secretos/x"]) assert.match(sinCaer(bash(c)) ?? "pasó", /secretos/, c);
  for (const c of ["git \\\n  stash", "echo a\\\\\ngit stash"]) assert.match(sinCaer(bash(c)) ?? "pasó", /stash/, c);
  assert.equal(sinCaer(bash("npm test \\\n  2>&1 | tail -5")), null);
});
