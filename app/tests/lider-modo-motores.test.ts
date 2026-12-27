// El modo de permisos es el que eligió la persona: Gemini, OpenCode y dsh no lo manejan y lo que informan sus puentes (bypass o
// acceptEdits) nunca se guarda ni llega a la ventana. Ida y vuelta por electron/lider.ts con el claude, el agy, el codex y el ACP falsos.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("hilos-modo-");
const home = path.join(tmp, "home");
mkdirSync(home, { recursive: true });
writeFileSync(path.join(home, "CLAUDE.md"), "# Reglas de prueba\n");
const falso = (n: string) => path.join(import.meta.dirname, "..", "scripts", n);
Object.assign(process.env, {
  HOME: home,
  HILOS_STATE: path.join(tmp, "estado"),
  REPARTO_STATE: path.join(tmp, "reparto"),
  HILOS_SESIONES: path.join(tmp, "sesiones"),
  CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
  TRAMA_MODELOS: path.join(tmp, "no-existe.json"),
  TRAMA_CLAVES: path.join(tmp, "config", "claves.env"),
  TRAMA_DUENO: "Ana",
  HILOS_CLAUDE: falso("claude-falso.mjs"),
  HILOS_AGY: falso("agy-falso.mjs"),
  HILOS_CODEX: falso("codex-falso.mjs"),
  HILOS_OPENCODE: falso("opencode-acp-falso.mjs"),
  HILOS_DSH: falso("opencode-acp-falso.mjs"),
  FALSO_ACP_MODO: "sin-id",
  TRAMA_FALSO_LOG: path.join(tmp, "falso.log"),
  HILOS_PA: path.join(tmp, "fuera-del-path", "pa"),
  PATH: [path.dirname(process.execPath), "/usr/bin", "/bin"].join(":"),
  TRAMA_FALSO_MS: "20",
});

const lider = await import("../electron/lider.ts");
type Ev = { sid: string; e: any };
const eventos: Ev[] = [];
lider.alEvento((sid, e) => {
  eventos.push({ sid, e });
  // En plan, el claude falso termina cada turno pidiendo que se apruebe: se le dice que no, para seguir en plan.
  if (e.tipo === "permiso" && e.herramienta === "ExitPlanMode") setImmediate(() => lider.responderPermiso(sid, e.id, { ok: false, mensaje: "seguí" }));
});
after(async () => {
  await lider.cerrarTodos(true);
  rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const de = (sid: string, tipo: string) => eventos.filter((x) => x.sid === sid && x.e.tipo === tipo).map((x) => x.e);
const log = () => (existsSync(process.env.TRAMA_FALSO_LOG!) ? readFileSync(process.env.TRAMA_FALSO_LOG!, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
/** Los argumentos del último `claude` de líder que arrancó con ese sid. */
const argsClaude = (sid: string): string[] => log().filter((l) => !("prompt" in l) && !l.control && l.args?.includes(sid)).at(-1).args;
const guardado = async (sid: string) => (await lider.lideresApp()).find((g) => g.sid === sid)!;

const CLAUDE = "claude-opus-5-5";
const GEMINI = "gemini-4-argon";
const SIN_MODOS: [string, string][] = [
  ["Gemini", GEMINI],
  ["OpenCode", "opencode:opencode/deepseek-v4.1-flash-free"],
  ["dsh", "dsh:opencode/deepseek-v4.1-flash-free"],
];

async function turno(sid: string, modelo: string) {
  const antes = de(sid, "fin").length;
  await lider.mandar({ sid, texto: `seguí con ${modelo}`, modelo, effort: "high" });
  await esperarHasta(() => de(sid, "fin").length === antes + 1, { tope: 40_000 });
  assert.equal(de(sid, "fin").at(-1).error, null);
}

async function abrir(modo: string) {
  const sid = await lider.nuevo({ modelo: CLAUDE, effort: "high", texto: "hola", modo });
  await esperarHasta(() => de(sid, "fin").length === 1, { tope: 40_000 });
  return sid;
}

for (const [nombre, modelo] of SIN_MODOS) {
  for (const modo of ["plan", "default"]) {
    test(`Claude en «${modo}» → ${nombre} → Claude: sigue en «${modo}»`, { timeout: 90_000 }, async () => {
      const sid = await abrir(modo);
      const vistos = de(sid, "modo").length;
      await turno(sid, modelo);
      assert.equal((await guardado(sid)).modo, modo, `lo que informa ${nombre} no se guarda`);
      assert.deepEqual(
        de(sid, "modo").slice(vistos).filter((e) => e.modo !== modo),
        [],
        "la ventana tampoco se entera de otro modo",
      );
      await turno(sid, CLAUDE);
      assert.equal((await guardado(sid)).modo, modo);
      const a = argsClaude(sid);
      assert.equal(a[a.indexOf("--permission-mode") + 1], modo);
      assert.ok(!a.includes("--dangerously-skip-permissions"));
    });
  }

  test(`cambiar el modo con un chat de ${nombre} abierto: queda el elegido`, { timeout: 90_000 }, async () => {
    const sid = await abrir("plan");
    await turno(sid, modelo);
    await lider.cambiarModo(sid, "default");
    // El turno siguiente hace que el puente ya haya contestado el pedido de modo (contesta en orden).
    await turno(sid, modelo);
    assert.equal((await guardado(sid)).modo, "default");
  });

  test(`Claude en «plan» → ${nombre} → ChatGPT: codex sigue en sólo lectura`, { timeout: 90_000 }, async () => {
    const sid = await abrir("plan");
    await turno(sid, modelo);
    await turno(sid, "codex:gpt-6.1-sol");
    assert.equal((await guardado(sid)).modo, "plan");
    const a = log().filter((l) => l.codex).at(-1).args.join(" ");
    assert.match(a, /read-only/);
    assert.doesNotMatch(a, /danger-full-access/);
  });
}
