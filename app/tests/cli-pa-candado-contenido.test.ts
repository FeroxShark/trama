// B152 / NOCHE-11: el candado de contenido (secreto en el pedido, repo que trackea secretos) con un otro motor.
// Desde 2026-12-09 (decisión del dueño) los motores tienen las mismas capacidades que Claude: red, URLs, rutas de afuera e instalar
// paquetes ya NO son candado; sólo los secretos.
// Un -m explícito a otro motor NO cae a Claude (sale 96, diga lo que lo disparó y las dos salidas); un modelo que eligió reparto (o una
// sustitución) sí cae, pero sólo con Claude instalado y con sesión. Un motivo que no es el candado se queda como siempre.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import type { Env, Io } from "../electron/cli/pa/entorno.ts";
import { chequeoAgy, chequeoCodex, chequeoDsh, esCandado, textoDe, type ResultadoChequeo } from "../electron/cli/pa/motores/chequeo.ts";
import { lanzarProyecto, llevaFicha } from "../electron/cli/pa/orquesta.ts";
import type { Llamada } from "../electron/cli/pa/politica.ts";
import type { Reparto } from "../electron/cli/pa/programas.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function sandbox(extra: Env = {}): Env {
  const raiz = realpathSync(carpetaTemporal("cli-pa-candado-"));
  const home = path.join(raiz, "home");
  const proyecto = path.join(raiz, "demo");
  mkdirSync(path.join(home, ".config", "proyectos"), { recursive: true });
  mkdirSync(proyecto, { recursive: true });
  spawnSync("git", ["-C", proyecto, "init", "-q", "-b", "main"]);
  const reg = path.join(home, ".config", "proyectos", "registry.json");
  writeFileSync(reg, JSON.stringify({ projects: [{ name: "demo", path: proyecto }] }));
  const env: Env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|REPARTO_|CLAUDE)/.test(k)) env[k] = v;
  Object.assign(env, {
    HOME: home,
    USER: "gonza",
    XDG_CONFIG_HOME: path.join(home, ".config"),
    PA_STATE: path.join(raiz, "estado"),
    PROYECTOS_REGISTRY: reg,
    TRAMA_MODELOS: path.join(home, "no-hay.json"),
    PA_TIPO: "codigo-acotado", PA_JEFE: "",
    PA_JEFE_ID: "",
    ...extra,
  });
  return env;
}

const CANDADO: ResultadoChequeo = { texto: "el pedido parece traer una clave de API (no se manda a Google)", candado: true };
const OTRO: ResultadoChequeo = "agy no está en el PATH";

function repartoDe(modelo: string): Reparto {
  return {
    ruta: "/falso/reparto",
    ejecutable: () => true,
    enfriado: async () => null,
    elegir: async () => ({ rc: 0, salida: JSON.stringify({ modelo, effort: "low", motivo: "el que alcanza" }) }),
    tabla: async () => "",
    cuentaPara: async () => "",
    plan: () => 0,
  };
}

interface Caso {
  /** `-m` explícito, o reparto elige este modelo. */
  via: "explicito" | "reparto";
  modelo: string;
  motivo: ResultadoChequeo;
  /** Claude instalado y con sesión (por defecto sí). */
  claude?: "si" | "sin-instalar" | "sin-sesion";
  env?: Env;
  /** La tarea (por defecto, una neutra). */
  tarea?: string;
}

async function correr(c: Caso): Promise<{ rc: number; e: string; l: Llamada | null }> {
  let e = "";
  let l: Llamada | null = null;
  const io: Io = { out: () => {}, err: (s) => void (e += s) };
  const chequeo = async () => c.motivo;
  const claude = c.claude ?? "si";
  const deps: Deps = {
    reparto: () => repartoDe(c.modelo),
    motores: { chequearGemini: chequeo, chequearCodex: chequeo, chequearDsh: chequeo },
    esEjecutable: (f) => claude !== "sin-instalar" && /claude/i.test(f),
    claudeConSesion: () => claude === "si",
    proyecto: { lanzar: (x) => ((l = x), 0) },
  };
  const tarea = c.tarea ?? "hacé algo";
  const argv = c.via === "explicito" ? ["demo", "-m", c.modelo, tarea] : ["demo", "--tipo", "codigo-acotado", tarea];
  // El `-m` de estos casos es el de la persona: uno que se paga aparte va con su visto bueno (cli/pa/politica.ts).
  const rc = await main(argv, sandbox({ ...(c.via === "explicito" ? { PA_PAGO_OK: c.modelo } : {}), ...c.env }), io, deps);
  return { rc, e, l };
}

const MODELOS = [
  ["gemini", "gemini-4-argon-low"],
  ["codex", "codex:gpt-6-luna-low"],
  ["dsh", "dsh:deepseek/chat"],
] as const;

for (const [motor, modelo] of MODELOS) {
  test(`candado + -m explícito a ${motor}: no cae a Claude, sale 96 con el motivo y las dos salidas`, async () => {
    const r = await correr({ via: "explicito", modelo, motivo: CANDADO });
    assert.equal(r.rc, 96, r.e);
    assert.equal(r.l, null);
    assert.match(r.e, /el pedido parece traer una clave de API/);
    assert.match(r.e, /Sacá eso del brief, o relanzá con -m claude-…/);
  });

  test(`candado + -m explícito a ${motor}: sin_cupo no cambia nada (ni otro ni fallar)`, async () => {
    for (const v of ["otro", "fallar"]) {
      const f = path.join(realpathSync(carpetaTemporal("cli-pa-candado-m-")), "m.json");
      writeFileSync(f, JSON.stringify({ version: 1, sin_cupo: v }));
      const r = await correr({ via: "explicito", modelo, motivo: CANDADO, env: { TRAMA_MODELOS: f } });
      assert.equal(r.rc, 96, `${v}: ${r.e}`);
      assert.equal(r.l, null);
      assert.match(r.e, /Sacá eso del brief/);
    }
  });

  test(`candado + -m explícito a ${motor} sin Claude: igual 96`, async () => {
    const r = await correr({ via: "explicito", modelo, motivo: CANDADO, claude: "sin-instalar" });
    assert.equal(r.rc, 96, r.e);
    assert.equal(r.l, null);
  });

  test(`candado + reparto eligió ${motor} + Claude con sesión: cae a Claude con lo que lo disparó`, async () => {
    const r = await correr({ via: "reparto", modelo, motivo: CANDADO });
    assert.equal(r.rc, 0, r.e);
    assert.match(r.l?.modelo ?? "", /^claude-/);
    assert.equal(r.l?.geminiPedido, modelo);
    assert.match(r.e, /el pedido parece traer una clave de API/);
  });

  test(`candado + reparto eligió ${motor} sin Claude instalado o sin sesión: 96`, async () => {
    for (const claude of ["sin-instalar", "sin-sesion"] as const) {
      const r = await correr({ via: "reparto", modelo, motivo: CANDADO, claude });
      assert.equal(r.rc, 96, `${claude}: ${r.e}`);
      assert.equal(r.l, null);
      assert.match(r.e, /no hay una Claude instalada y con sesión adonde caer/);
    }
  });
}

// Red, URLs, rutas de afuera e instalar paquetes: ya no son candado. Un pedido así lanza con el motor pedido (sin Claude de por medio).
const PEDIDOS_SIN_CANDADO = [
  "apagá n8n por ssh servidor",
  "bajá https://ejemplo.com/api/data.json y resumilo",
  "leé ~/.claude/skills/x/SKILL.md y seguila",
  "copiá /home/otro/notas.md al repo",
  "corré " + "npm " + "install y después los tests",
];
for (const [motor, modelo] of MODELOS) {
  for (const tarea of PEDIDOS_SIN_CANDADO) {
    test(`${motor} con -m explícito lanza con su motor (sin candado) para: ${tarea}`, async () => {
      const r = await correr({ via: "explicito", modelo, motivo: "", tarea });
      assert.equal(r.rc, 0, r.e);
      assert.equal(r.l?.modelo, modelo);
    });
  }
}

test("el chequeo de agy y codex no miran red ni rutas de afuera (sólo secretos)", () => {
  const env = sandbox();
  // el candado va antes de buscar el programa: sin él no se corre el agy de verdad, que sin sesión espera 40 s por pedido
  const buscar = () => null;
  for (const tarea of PEDIDOS_SIN_CANDADO) {
    for (const r of [chequeoAgy({ proyecto: "demo", tarea, env, plat: "linux", buscar }), chequeoCodex({ proyecto: "demo", tarea, env, plat: "linux", buscar })]) {
      assert.equal(esCandado(r), false, `${tarea}: ${textoDe(r)}`);
      assert.doesNotMatch(textoDe(r), /red|fuera del/);
    }
  }
});

test("el chequeo de agy sigue cortando un pedido con una clave (candado)", () => {
  const env = sandbox();
  const r = chequeoAgy({ proyecto: "demo", tarea: "usá la key sk-abcd1234 para probar", env, plat: "linux" });
  assert.equal(esCandado(r), true);
  assert.match(textoDe(r), /una clave de API/);
});

test("otro motivo (no el candado) + -m explícito a gemini: sigue como siempre (sin_cupo=otro cae a Claude, sin mirar si hay Claude)", async () => {
  const r = await correr({ via: "explicito", modelo: "gemini-4-argon-low", motivo: OTRO, claude: "sin-instalar" });
  assert.equal(r.rc, 0, r.e);
  assert.match(r.l?.modelo ?? "", /^claude-/);
  assert.match(r.e, /agy no está en el PATH/);
});

test("otro motivo + -m explícito a codex con sin_cupo=fallar: 96 por sin_cupo, no por el candado", async () => {
  const f = path.join(realpathSync(carpetaTemporal("cli-pa-candado-m-")), "m.json");
  writeFileSync(f, JSON.stringify({ version: 1, sin_cupo: "fallar" }));
  const r = await correr({ via: "explicito", modelo: "codex:gpt-6-luna-low", motivo: "codex no tiene sesión iniciada (codex login)", env: { TRAMA_MODELOS: f } });
  assert.equal(r.rc, 96, r.e);
  assert.match(r.e, /modelos\.json dice sin_cupo=fallar/);
});

test("otro motivo + reparto eligió gemini sin Claude: cae como hoy (no se mira Claude)", async () => {
  const r = await correr({ via: "reparto", modelo: "gemini-4-argon-low", motivo: OTRO, claude: "sin-instalar" });
  assert.equal(r.rc, 0, r.e);
  assert.match(r.l?.modelo ?? "", /^claude-/);
});

test("otro motivo + -m dsh explícito: 95 como siempre (no es del candado)", async () => {
  const r = await correr({ via: "explicito", modelo: "dsh:deepseek/chat", motivo: "dsh no está instalado" });
  assert.equal(r.rc, 95, r.e);
});

test("el chequeo de verdad: un brief con una clave y -m gemini explícito sale 96 (sin agy instalado, el candado va primero)", async () => {
  let e = "";
  const env = sandbox();
  const io: Io = { out: () => {}, err: (s) => void (e += s) };
  const rc = await main(["demo", "-m", "gemini-4-argon-low", "mirá sk-abcd1234efgh"], env, io, {
    motores: { chequearGemini: async (_m, l) => chequeoAgy({ proyecto: l.proyecto, tarea: l.tarea, env, plat: "linux" }) },
    esEjecutable: (f) => /claude/i.test(f),
    claudeConSesion: () => true,
    proyecto: { lanzar: () => 0 },
  });
  assert.equal(rc, 96, e);
  assert.match(e, /una clave de API/);
  assert.match(e, /Pediste ese modelo con -m/);
});

// Un modelo `…-cloud` de Ollama corre en ollama.com: aunque se llame por el Ollama de la máquina, es remoto y pasa por el candado.
const NUBE = ["gpt-oss:120b-cloud", "kimi-k2.5:cloud"];

/** `pa` de punta a punta hasta el lanzamiento, con los chequeos de verdad de Ollama y dsh. */
async function lanzarLocal(args: string[], o: { reparto?: string; env?: Env } = {}) {
  let e = "";
  let l: Llamada | null = null;
  const io: Io = { out: () => {}, err: (s) => void (e += s) };
  const env = sandbox(o.env);
  const rc = await main(["demo", ...args], env, io, {
    ...(o.reparto ? { reparto: () => repartoDe(o.reparto!) } : {}),
    motores: {
      estadoLocal: async () => "ok",
      chequearDsh: async (m, ll) => chequeoDsh(m, { proyecto: ll.proyecto, tarea: ll.tarea, env }),
    },
    esEjecutable: (f) => /claude/i.test(f),
    claudeConSesion: () => true,
    proyecto: { lanzar: (ll) => ((l = ll), 0) },
  });
  return { rc, e, l: l as Llamada | null };
}

for (const modelo of NUBE.flatMap((m) => [`ollama:${m}`, `dsh:ollama/${m}`])) {
  test(`un modelo de nube no es local: ${modelo} con una clave en el pedido no sale`, async () => {
    const r = await lanzarLocal(["-m", modelo, "mirá sk-abcd1234efgh"]);
    assert.equal(r.rc, 96, r.e);
    assert.equal(r.l, null);
    assert.match(r.e, /una clave de API \(no se manda a Ollama Cloud\)/);
  });
}

test("un modelo de nube en un repo que trackea secretos tampoco sale", async () => {
  const env = sandbox();
  const repo = path.join(path.dirname(env.HOME!), "demo");
  writeFileSync(path.join(repo, ".env"), "X=1\n");
  for (const a of [["add", ".env"], ["-c", "user.name=a", "-c", "user.email=a@b.co", "commit", "-qm", "x"]]) spawnSync("git", ["-C", repo, ...a]);
  let e = "";
  const rc = await main(["demo", "-m", "ollama:gpt-oss:120b-cloud", "arreglá el README"], env, { out: () => {}, err: (s) => void (e += s) }, {
    motores: { estadoLocal: async () => "ok" },
    esEjecutable: (f) => /claude/i.test(f),
    claudeConSesion: () => true,
    proyecto: { lanzar: () => 0 },
  });
  assert.equal(rc, 96, e);
  assert.match(e, /archivo de secretos \(\.env\)/);
});

test("si al modelo de nube lo eligió reparto, cae a Claude", async () => {
  const r = await lanzarLocal(["mirá sk-abcd1234efgh"], { reparto: "ollama:gpt-oss:120b-cloud" });
  assert.equal(r.rc, 0, r.e);
  assert.match(r.l?.modelo ?? "", /^claude-/);
});

test("un modelo que corre en la máquina sigue sin candado", async () => {
  const r = await lanzarLocal(["-m", "ollama:qwen3-coder:30b", "mirá sk-abcd1234efgh"]);
  assert.equal(r.rc, 0, r.e);
  assert.equal(r.l?.modelo, "ollama:qwen3-coder:30b");
});

test("la ficha del proyecto (los pendientes del dueño) va a Claude y a lo que corre en la máquina, nunca a la nube", () => {
  for (const [motor, modelo] of [["claude", "claude-sonnet-5-6"], ["ollama", "ollama:qwen3-coder:30b"], ["dsh", "dsh:ollama/qwen3-coder:30b"]] as const) assert.equal(llevaFicha(motor, modelo), true, modelo);
  for (const m of NUBE) {
    assert.equal(llevaFicha("ollama", `ollama:${m}`), false, m);
    assert.equal(llevaFicha("dsh", `dsh:ollama/${m}`), false, m);
  }
  for (const [motor, modelo] of [["agy", "gemini-4-argon-high"], ["codex", "codex:gpt-5"], ["dsh", "dsh:deepseek/deepseek-chat"], ["dsh", "opencode:opencode/gratis"], ["grok", "grok:grok-4"]] as const) assert.equal(llevaFicha(motor, modelo), false, modelo);
});

test("ollama de nube no enlaza .env ni instrucciones locales al worktree (un ollama local sí)", async () => {
  const correrCon = async (modelo: string, modelosJson?: Record<string, unknown>) => {
    const env = sandbox({ PA_REPARTO: "0" });
    const raiz = path.dirname(env.HOME!);
    const repo = path.join(raiz, "demo");
    const claude = path.join(raiz, process.platform === "win32" ? "claude.cmd" : "claude");
    writeFileSync(claude, process.platform === "win32" ? "@echo 9.9.9\r\n" : "#!/bin/sh\necho 9.9.9\n");
    if (process.platform !== "win32") chmodSync(claude, 0o755);
    writeFileSync(path.join(repo, ".gitignore"), ".env\nCLAUDE.local.md\n.claude/settings.local.json\n.venv/\n");
    for (const a of [["add", ".gitignore"], ["-c", "user.name=a", "-c", "user.email=a@b.co", "commit", "-qm", "init"]]) spawnSync("git", ["-C", repo, ...a]);
    writeFileSync(path.join(repo, ".env"), "SECRETO=1\n");
    writeFileSync(path.join(repo, "CLAUDE.local.md"), "privado\n");
    mkdirSync(path.join(repo, ".claude"), { recursive: true });
    writeFileSync(path.join(repo, ".claude", "settings.local.json"), "{}\n");
    mkdirSync(path.join(repo, ".venv"), { recursive: true });
    if (modelosJson) {
      const f = path.join(env.HOME!, "modelos.json");
      writeFileSync(f, JSON.stringify(modelosJson));
      env.TRAMA_MODELOS = f;
    }
    let e = "";
    let wt = "";
    let habia: Record<string, boolean> = {};
    const rc = await main(["demo", "-m", modelo, "arreglá el README"], env, { out: () => {}, err: (s) => void (e += s) }, {
      motores: { estadoLocal: async () => "ok" },
      reparto: () => repartoDe(modelo),
      esEjecutable: (f) => /claude/i.test(f),
      claudeConSesion: () => true,
      proyecto: {
        lanzar: lanzarProyecto({
          claude,
          senalesProceso: false,
          ejecutar: async (lz) => {
            wt = lz.c.rutaTrabajo;
            habia = {
              env: existsSync(path.join(wt, ".env")),
              claudeLocal: existsSync(path.join(wt, "CLAUDE.local.md")),
              settingsLocal: existsSync(path.join(wt, ".claude", "settings.local.json")),
              venv: existsSync(path.join(wt, ".venv")),
            };
            writeFileSync(lz.out, JSON.stringify({ is_error: false, result: "RESULTADO: listo" }));
            return 0;
          },
        }),
      },
    });
    return { rc, e, wt, habia };
  };

  for (const m of NUBE) {
    const r = await correrCon(`ollama:${m}`);
    assert.equal(r.rc, 0, r.e);
    assert.notEqual(r.wt, "");
    assert.equal(r.habia.env, false, `${m} no debe ver .env`);
    assert.equal(r.habia.claudeLocal, false, `${m} no debe ver CLAUDE.local.md`);
    assert.equal(r.habia.settingsLocal, false, `${m} no debe ver .claude/settings.local.json`);
    assert.equal(r.habia.venv, true, `${m} sí comparte .venv`);
  }

  // Un alias en modelos.json que apunta a un modelo :cloud tampoco es local
  const alias = await correrCon("ollama:mi-nube", {
    version: 1,
    locales: [{ id: "ollama:mi-nube", url: "http://127.0.0.1:11434", modelo: "kimi-k2.5:cloud" }],
  });
  assert.equal(alias.rc, 0, alias.e);
  assert.equal(alias.habia.env, false, "alias a :cloud no debe ver .env");
  assert.equal(alias.habia.venv, true);

  // Un ollama local sigue compartiendo los de siempre
  const local = await correrCon("ollama:qwen3-coder:30b");
  assert.equal(local.rc, 0, local.e);
  assert.equal(local.habia.env, true);
  assert.equal(local.habia.claudeLocal, true);
  assert.equal(local.habia.settingsLocal, true);
  assert.equal(local.habia.venv, true);
});
