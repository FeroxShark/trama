// cupo.ts: un worker de Claude que agota el cupo y al que reparto le ofrece un modelo de otro motor (gemini-*, codex:*, dsh:*) sigue en la
// MISMA corrida con ese motor (antes el pa de TypeScript se rendía). Reparto es un script de mentira y el chequeo del motor se inyecta:
// no se lanza ningún motor de verdad (el `ejecutar` de orquesta.ts decide por c.motor).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, linkSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import { relanzarPorCupo } from "../electron/cli/pa/cupo.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { armarLanzamiento, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { llamadaDe, type Llamada, type Motores } from "../electron/cli/pa/politica.ts";
import { motoresDe } from "../electron/cli/pa/otros-motores.ts";
import { CHATGPT, CLAVE, codexFalso } from "./codex-falso-login.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = carpetaTemporal("cupo-otro-motor-");
after(() => rmSync(raiz, { recursive: true, force: true }));

/** Un reparto de mentira: `--tipo` contesta `oferta`; lo demás (`--agotar`, `--tabla`) no dice nada. */
function repartoFalso(nombre: string, oferta: object): string {
  const f = path.join(raiz, `reparto-${nombre}`);
  writeFileSync(f, `#!/bin/sh\ncase "$1" in --tipo) cat <<'FIN'\n${JSON.stringify(oferta)}\nFIN\n;; esac\nexit 0\n`);
  chmodSync(f, 0o755);
  return f;
}

function armar(nombre: string, oferta: object, chequeo: Partial<Motores>, usaWorktree = false, plat: "linux" | "win32" = "linux") {
  const dir = path.join(raiz, nombre);
  const proy = path.join(dir, "proy");
  mkdirSync(proy, { recursive: true });
  for (const a of [["init", "-q", "-b", "main"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"]]) spawnSync("git", ["-C", proy, ...a]);
  // con worktree, uno de verdad aparte del tree principal (ahí están los originales)
  const wt = path.join(dir, "wt");
  if (usaWorktree) spawnSync("git", ["-C", proy, "worktree", "add", "-q", "--detach", wt]);
  let avisos = "";
  const pa: Pa = {
    env: { PATH: process.env.PATH, PA_REPARTO: repartoFalso(nombre, oferta), TRAMA_MODELOS: path.join(dir, "no-hay.json") },
    io: { out: () => {}, err: (t: string) => void (avisos += t) },
    plat,
    home: path.join(dir, "home"),
    state: path.join(dir, "estado"),
    lockdir: path.join(dir, "estado", "lock"),
    bin: path.join(dir, "motor", "bin"),
    plan: "pro",
    autocompact: null,
    puestos: 3,
    tope: 10,
    ramWorkerMb: 2048,
    ramReservaMb: 6144,
    ramRecienMin: 3,
  };
  mkdirSync(path.join(pa.state, "demo"), { recursive: true });
  const c: Corrida = {
    proyecto: "demo", slug: "demo", ts: "20261110-000000-1", ruta: proy, rutaTrabajo: usaWorktree ? wt : proy, rama: "", base: "HEAD", origen: "", puesto: usaWorktree ? "1" : "aca", leer: false,
    usaWorktree, tengoLock: true, modelo: "claude-opus-5-5", esfuerzo: "high", cuenta: "claude", tarea: "x", tareaJefe: "x", lanzo: "jefe",
    sid: "00000000-0000-4000-8000-000000000001", resume: false, conMcp: false, maxTurns: "100", maxBudget: "", autocompact: "", baseDelta: [], jefe: "",
    jefeId: "", async: false, motor: "claude",
  };
  const lz = armarLanzamiento(pa, c);
  writeFileSync(lz.out, JSON.stringify({ type: "result", is_error: true, result: "You've hit your session limit" }));
  const l: Llamada = { ...llamadaDe({} as never), repartoTipoRelanzable: "codigo-acotado", modelo: "claude-opus-5-5" } as Llamada;
  return { pa, c, lz, l, hook: relanzarPorCupo(pa, l, chequeo), avisos: () => avisos };
}

const oferta = (modelo: string) => ({ modelo, effort: "", motivo: "con cupo" });
const SIN_RENDIRSE = /sólo corre Claude|este pa de TypeScript/;

test("Claude sin cupo y reparto ofrece gemini: la corrida pasa a agy (cuenta de google, sin effort) y se vuelve a correr", async () => {
  const chequeado: string[] = [];
  const t = armar("gemini", oferta("gemini-3.8-flash-high"), { chequearGemini: async (m) => (chequeado.push(m), "") });
  assert.equal(await t.hook(t.lz, 1), true);
  assert.equal(t.c.motor, "agy");
  assert.equal(t.c.modelo, "gemini-3.8-flash-high");
  assert.equal(t.c.esfuerzo, "");
  assert.equal(t.c.efVacio, "-");
  assert.equal(t.c.cuenta, "google");
  assert.deepEqual(chequeado, ["gemini-3.8-flash-high"]);
  assert.match(t.avisos(), /relanzo con gemini-3\.8-flash-high: con cupo/);
  assert.doesNotMatch(t.avisos(), SIN_RENDIRSE);
});

test("codex y dsh también: motor nuevo, y dsh sin cuenta", async () => {
  const cx = armar("codex", oferta("codex:gpt-5.5"), { chequearCodex: async () => "" });
  assert.equal(await cx.hook(cx.lz, 1), true);
  assert.equal(cx.c.motor, "codex");
  assert.equal(cx.c.modelo, "codex:gpt-5.5");
  const ds = armar("dsh", oferta("dsh:ollama/qwen3"), { chequearDsh: async () => "" });
  assert.equal(await ds.hook(ds.lz, 1), true);
  assert.equal(ds.c.motor, "dsh");
  assert.equal(ds.c.cuenta, "");
  assert.doesNotMatch(ds.avisos(), SIN_RENDIRSE);
});

test("si el motor ofrecido no puede correr (el chequeo da un motivo), no cambia nada y lo dice", async () => {
  const t = armar("sin-agy", oferta("gemini-3.8-flash-high"), { chequearGemini: async () => "agy no está instalado" });
  assert.equal(await t.hook(t.lz, 1), false);
  assert.equal(t.c.motor, "claude");
  assert.equal(t.c.modelo, "claude-opus-5-5");
  assert.match(t.avisos(), /reparto ofrece gemini-3\.8-flash-high pero no puede correr \(agy no está instalado\); sigo como falló/);
});

test("si el intento dejó cambios sin commitear, no se relanza (misma condición que con Claude)", async () => {
  const t = armar("con-trabajo", oferta("gemini-3.8-flash-high"), { chequearGemini: async () => "" });
  writeFileSync(path.join(t.c.rutaTrabajo, "a.txt"), "hecho");
  assert.equal(await t.hook(t.lz, 1), false);
  assert.equal(t.c.motor, "claude");
});

test("al pasar a otro motor se sueltan los enlaces de secretos del worktree", async () => {
  const t = armar("enlaces", oferta("gemini-3.8-flash-high"), { chequearGemini: async () => "" }, true);
  const destino = path.join(raiz, "secreto.env");
  writeFileSync(destino, "K=v");
  symlinkSync(destino, path.join(t.c.rutaTrabajo, ".env"));
  // el enlace se ignora en el repo, como en un worktree de verdad
  writeFileSync(path.join(t.c.ruta, ".git", "info", "exclude"), ".env\n");
  assert.equal(await t.hook(t.lz, 1), true);
  assert.throws(() => lstatSync(path.join(t.c.rutaTrabajo, ".env")), /ENOENT/);
});

test("en Windows (simulado) el .env que quedó como hardlink o copia también se suelta; el original y uno propio del worker quedan", async () => {
  const t = armar("enlaces-win", oferta("gemini-3.8-flash-high"), { chequearGemini: async () => "" }, true, "win32");
  writeFileSync(path.join(t.c.ruta, ".git", "info", "exclude"), ".env\nCLAUDE.local.md\n");
  writeFileSync(path.join(t.c.ruta, ".env"), "K=v\n");
  writeFileSync(path.join(t.c.ruta, "CLAUDE.local.md"), "local\n");
  linkSync(path.join(t.c.ruta, ".env"), path.join(t.c.rutaTrabajo, ".env")); // lo que hace enlazarArchivo en Windows
  writeFileSync(path.join(t.c.rutaTrabajo, "CLAUDE.local.md"), "del worker\n");
  assert.equal(await t.hook(t.lz, 1), true, t.avisos());
  assert.throws(() => lstatSync(path.join(t.c.rutaTrabajo, ".env")), /ENOENT/);
  assert.equal(readFileSync(path.join(t.c.ruta, ".env"), "utf8"), "K=v\n");
  assert.equal(readFileSync(path.join(t.c.rutaTrabajo, "CLAUDE.local.md"), "utf8"), "del worker\n");
});

test("si las claves del puesto no se pueden apartar, no relanza ni dice que relanza", async () => {
  const t = armar("sin-apartar", oferta("gemini-3.8-flash-high"), { chequearGemini: async () => "" }, true);
  writeFileSync(path.join(t.c.ruta, ".git", "info", "exclude"), ".env\n");
  writeFileSync(path.join(t.c.rutaTrabajo, ".env"), "CLAVE=inventada\n");
  writeFileSync(path.join(t.pa.state, "demo", "claves-apartadas"), "estorbo");
  assert.equal(await t.hook(t.lz, 1), false);
  assert.equal(t.c.motor, "claude");
  assert.match(t.avisos(), /no arranco gemini-3\.8-flash-high/);
  assert.doesNotMatch(t.avisos(), /relanzo con/);
});

test("al pasar a otro motor, un `.env` que quedó sólo en el índice también sale de ahí", async () => {
  const t = armar("solo-indice", oferta("gemini-3.8-flash-high"), { chequearGemini: async () => "" }, true);
  const env = path.join(t.c.rutaTrabajo, ".env");
  writeFileSync(env, "CLAVE=inventada\n");
  spawnSync("git", ["-C", t.c.rutaTrabajo, "add", "-f", ".env"]);
  rmSync(env);
  assert.equal(await t.hook(t.lz, 1), true, t.avisos());
  assert.equal(spawnSync("git", ["-C", t.c.rutaTrabajo, "ls-files", ".env"], { encoding: "utf8" }).stdout, "");
});

for (const [caso, login, motor] of [["la suscripción de ChatGPT", CHATGPT, "codex"], ["clave de API", CLAVE, "claude"]] as const) {
  test(`corte de cupo en reparto fijo y reparto ofrece codex, con ${caso}: ${motor === "codex" ? "pasa a codex" : "no pasa"}`, async () => {
    const nombre = `fijo-${motor}`;
    const { pa, c, lz, l, avisos } = armar(nombre, oferta("codex:gpt-6.2-sol-high"), {});
    const dir = path.join(raiz, nombre);
    const codexHome = path.join(dir, "codex");
    mkdirSync(codexHome, { recursive: true });
    writeFileSync(path.join(codexHome, "auth.json"), "{}");
    Object.assign(pa.env, { HILOS_CODEX: codexFalso(dir, login).bin, CODEX_HOME: codexHome, PA_STATE: pa.state, HOME: pa.home });
    writeFileSync(path.join(dir, "fijo.json"), JSON.stringify({ version: 1, reparto: "fijo" }));
    pa.env.TRAMA_MODELOS = path.join(dir, "fijo.json");
    await relanzarPorCupo(pa, l, motoresDe(pa))(lz, 1);
    assert.equal(c.motor, motor, avisos());
    if (motor === "claude") assert.match(avisos(), /clave de API/);
  });
}
