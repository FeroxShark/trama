// El modo de gasto en un líder que no es de Claude (electron/modo-lider.ts), de punta a punta con un ChatGPT de mentira
// (electron/lider.ts → codex-puente.ts → scripts/codex-falso.mjs): lo recibe al arrancar, después de compactar y cuando cambia, una sola vez;
// la persona nunca lo ve en el chat. Nunca el codex de verdad ni el plan de la persona.
import { after, test as testComun } from "node:test";
import { testPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { planGrabar, ponerModo, type ModoGasto } from "../electron/cli/modo-gasto.ts";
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

const tmp = carpetaTemporal("modo-lider-");
const home = path.join(tmp, "home");
mkdirSync(home, { recursive: true });
Object.assign(process.env, {
  HOME: home,
  USERPROFILE: home,
  CODEX_HOME: path.join(tmp, "codex-home"),
  PA_STATE: path.join(tmp, "pa"),
  REPARTO_STATE: path.join(tmp, "pa", "reparto"),
  HILOS_STATE: path.join(tmp, "estado"),
  HILOS_SESIONES: path.join(tmp, "sesiones"),
  CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
  TRAMA_MODELOS: path.join(tmp, "no-existe.json"),
  TRAMA_DUENO: "Ana",
  LANG: "es_AR.UTF-8",
  HILOS_CLAUDE: path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs"),
  HILOS_CODEX: path.join(import.meta.dirname, "..", "scripts", "codex-falso.mjs"),
  TRAMA_FALSO_LOG: path.join(tmp, "codex.log"),
  TRAMA_FALSO_MS: "10",
});
if (process.platform !== "win32") process.env.PATH = [path.dirname(process.execPath), "/usr/bin", "/bin"].join(":");

const plan = path.join(tmp, "pa", "reparto", "plan.json");
const poner = (modo: ModoGasto) => {
  const now = new Date();
  planGrabar(ponerModo({ ausente: [], hoy: null, actualizado: null }, modo, new Date(now.getTime() + 3 * 86400_000)), now, plan);
};
const { lineaModoLider, olvidarModoLider } = await import("../electron/modo-lider.ts");
const { sinAviso } = await import("../electron/lider-arma.ts");
const lider = await import("../electron/lider.ts");
const eventos: { sid: string; e: any }[] = [];
lider.alEvento((sid, e) => eventos.push({ sid, e }));
after(async () => {
  await lider.cerrarTodos(true);
  rmSync(tmp, { recursive: true, force: true });
});

testComun("Gemini, ChatGPT, OpenCode y dsh reciben la línea una vez; Claude (que usa el hook), un modelo local y un comando, no", async () => {
  const paState = path.join(tmp, "suelto");
  const linea = (sid: string, clase: string, texto = "hola", idioma: "es" | "en" = "es") => lineaModoLider({ sid, clase, texto, paState, plan, idioma });
  poner("normal");
  assert.equal(await linea("s-codex", "codex"), "", "en normal no se dice nada");
  assert.equal(existsSync(paState), false, "ni se escribe nada");
  poner("ahorrar");
  for (const clase of ["gemini", "codex", "opencode", "dsh"]) {
    const l = await linea(`s-${clase}`, clase);
    assert.match(l, /^\[trama\] Modo de gasto: AHORRO, hasta el /, clase);
    assert.equal(sinAviso(`${l}hola`), "hola", "la vista del chat la saca");
    assert.equal(await linea(`s-${clase}`, clase), "", "una sola vez");
  }
  assert.match(await linea("s-en", "gemini", "hi", "en"), /^\[trama\] Spending mode: SAVE, /);
  for (const clase of ["claude", "ollama"]) assert.equal(await linea(`s-${clase}`, clase), "", clase);
  assert.equal(await linea("s-comando", "codex", "/compact"), "", "un comando sigue siendo un comando");
  assert.match(await linea("s-comando", "codex"), /AHORRO/, "y la línea queda para el mensaje que sigue");
  await olvidarModoLider("s-codex", paState);
  assert.match(await linea("s-codex", "codex"), /AHORRO/);
  poner("normal");
  assert.equal(await linea("s-codex", "codex"), "[trama] Modo de gasto: volvió a normal.\n\n");
  assert.equal(await linea("s-codex", "codex"), "");
  assert.equal(await lineaModoLider({ sid: "x", clase: "codex", texto: "hola", paState, plan, idioma: "es", hooks: path.join(tmp, "sin-hooks") }), "", "un motor viejo no frena el mensaje");
});

testPosix("un líder de ChatGPT: la línea llega al modelo al arrancar, al cambiar y tras compactar, y en el chat se ve sólo lo que escribió la persona", { timeout: 60_000 }, async () => {
  const M = "codex:gpt-6.1-sol";
  const prompts = () => (existsSync(process.env.TRAMA_FALSO_LOG!) ? readFileSync(process.env.TRAMA_FALSO_LOG!, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []).filter((l) => l.codex).map((l) => l.prompt as string);
  let turnos = 0;
  let sid = "";
  const fin = () => esperarHasta(() => eventos.filter((x) => x.sid === sid && x.e.tipo === "fin").length === turnos, { tope: 30_000 });
  const decir = async (texto: string) => {
    turnos++;
    await lider.mandar({ sid, texto, modelo: M, effort: "low" });
    await fin();
    return prompts().at(-1)!;
  };
  poner("ahorrar");
  turnos = 1;
  sid = await lider.nuevo({ modelo: M, effort: "low", texto: "uno" });
  await fin();
  assert.match(prompts().at(-1)!, /\[trama\] Modo de gasto: AHORRO, hasta el [^\n]+\n\nuno/);
  assert.doesNotMatch(await decir("dos"), /Modo de gasto/, "ya lo sabe");
  poner("gastar");
  assert.match(await decir("tres"), /Modo de gasto: GASTAR/);
  await decir("/compact");
  assert.match(await decir("cuatro"), /Modo de gasto: GASTAR/, "el resumen pudo haberla perdido");
  poner("normal");
  assert.match(await decir("cinco"), /Modo de gasto: volvió a normal/);
  assert.doesNotMatch(await decir("seis"), /Modo de gasto/);
  const c = await lider.conversacionLider({ sid });
  const dichos = (c.mensajes as { rol: string; texto: string }[]).filter((m) => m.rol === "user").map((m) => m.texto);
  for (const x of ["uno", "tres", "cinco", "seis"]) assert.ok(dichos.includes(x), `${x}: ${JSON.stringify(dichos)}`);
  assert.ok(!dichos.some((x) => x.includes("Modo de gasto")), JSON.stringify(dichos));
});
