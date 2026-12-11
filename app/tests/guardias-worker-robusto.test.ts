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
