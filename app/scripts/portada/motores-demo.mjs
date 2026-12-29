// Los ayudantes de otras empresas de la escena `equipo`: un `codex` y un `agy` de mentira que hablan el formato que la app ya lee
// de cada uno (`codex exec --json` y el stream-json de agy). Uso (lo arma driver.py): motores-demo.mjs codex|agy <args…>.
const [motor, ...args] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const di = (o) => process.stdout.write(JSON.stringify(o) + "\n");

// Lo que `pa` pregunta antes de lanzarlos: la sesión de codex y el plugin de guardias de agy.
if (motor === "codex" && args[0] === "login") process.exit(0);
if (motor === "agy" && args.includes("/hooks")) {
  di({ command: { data: { hooks: [{ name: "pa-worker", enabled: true, actions: [{ event: "PreToolUse" }] }] } } });
  process.exit(0);
}
if (motor === "codex" ? args[0] !== "exec" : !args.includes("stream-json")) process.exit(1);

const ruta = (f) => `${process.cwd()}/${f}`;
/** Cada paso: qué hace y cuánto se queda ahí. Las vueltas duran distinto para que los tres no cambien a la vez. */
if (motor === "codex") {
  // El que prueba.
  di({ type: "thread.started", thread_id: "demo-codex" });
  di({ type: "turn.started" });
  let n = 0;
  const correr = async (command, ms) => {
    const item = { id: `item_${++n}`, type: "command_execution", command };
    di({ type: "item.started", item });
    await sleep(ms);
    di({ type: "item.completed", item: { ...item, aggregated_output: "ok", exit_code: 0, status: "completed" } });
  };
  const editar = async (f, ms) => {
    di({ type: "item.completed", item: { id: `item_${++n}`, type: "file_change", changes: [{ path: ruta(f), kind: "update" }] } });
    await sleep(ms);
  };
  for (;;) {
    await correr("npm run load-test", 3100);
    await editar("test/load.test.ts", 2300);
    await correr("npm test", 2700);
  }
} else {
  // El que escribe.
  let n = 0;
  const paso = async (tool_name, parameters, ms) => {
    const s = { conversation_id: "demo-agy", step_index: ++n, step_type: "tool", tool_name, tool_info: { parameters } };
    di({ event: "step_update", step_update: { ...s, state: "IN_PROGRESS" } });
    await sleep(ms);
    di({ event: "step_update", step_update: { ...s, state: "DONE", duration_seconds: ms / 1000 } });
  };
  for (;;) {
    await paso("view_file", { AbsolutePath: ruta("src/routes/invoices.ts") }, 2100);
    await paso("write_to_file", { TargetFile: ruta("docs/api.md"), CodeContent: "# Billing API\n" }, 2900);
    await paso("replace_file_content", { TargetFile: ruta("README.md"), TargetContent: "API", ReplacementContent: "API reference" }, 2500);
  }
}
