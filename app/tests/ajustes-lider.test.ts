// El sí de la persona, de punta a punta: un líder en bypass, el `claude` falso que pide con el motivo que escribe `ajustes-guard.mjs`, y Trama,
// que no lo contesta sola. El hook corre de verdad con una casa de prueba; el comando es texto.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && ctx.parentURL && /\/(?:electron|src)\//.test(ctx.parentURL)) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.replace(/\.js$/, "") + ".ts");
      if (existsSync(ts)) return next(spec.replace(/\.js$/, "") + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const raiz = path.join(import.meta.dirname, "..");
const tmp = carpetaTemporal("trama-ajustes-lider-");
const real = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && d !== real && !d.startsWith(`${real}/`)).join(":");
process.env.HOME = path.join(tmp, "casa");
mkdirSync(process.env.HOME);
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "PA_WORKER", "PA_JEFE", "PA_JEFE_ID", "CODEX_HOME"]) delete process.env[k];

const hook = spawnSync(process.execPath, [path.join(raiz, "..", "motor", "hooks", "ajustes-guard.mjs")], {
  input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "claude mcp add x -- y" }, cwd: tmp }), encoding: "utf8", windowsHide: true,
});
const MOTIVO = JSON.parse(hook.stdout).hookSpecificOutput.permissionDecisionReason as string;

Object.assign(process.env, {
  HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa"),
  TRAMA_MODELOS: path.join(tmp, "modelos.json"), HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"), PA_FALSO_LOG: path.join(tmp, "pa.log"),
  HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"), HILOS_HISTORIAL: "0", HILOS_CLAUDE_SETTINGS: path.join(tmp, "claude-settings.json"),
  PROYECTOS_REGISTRY: path.join(tmp, "registry.json"), TABLERO_DIR: path.join(tmp, "tablero-dir"),
  TRAMA_FALSO_MS: "1", TRAMA_FALSO_RAZON: MOTIVO,
});

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
nucleo.armarNucleo();
after(() => lider.cerrarTodos(true));

type Pendiente = { id: string; herramienta: string; motivo?: string };
const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<Pendiente[]>;

test("en bypass, el pedido de la guardia de ajustes espera a la persona, con su motivo; el sí y el no son de ella", async () => {
  const sid = await lider.nuevo({ modelo: "claude-opus-5-5", effort: "high", texto: "usá la herramienta", carpeta: carpetaTemporal("p-", tmp) });
  await esperarHasta(() => lider.pendientes(sid).length > 0 || lider.procDe(sid)?.ocupado === false, { tope: 15_000 });
  const [p] = await pedir("lider:pendientes", sid);
  assert.ok(p, "Trama lo contestó sola");
  assert.equal(p.herramienta, "Bash");
  assert.equal(p.motivo, MOTIVO);
  assert.equal(lider.procDe(sid)?.ocupado, true, "el turno espera");
  lider.responderPermiso(sid, p.id, { ok: false });
  await esperarHasta(() => lider.procDe(sid)?.ocupado === false, { tope: 15_000 });
  assert.deepEqual(await pedir("lider:pendientes", sid), []);
});
