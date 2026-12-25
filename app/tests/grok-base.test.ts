// Pruebas base del proveedor Grok (xAI): búsqueda del binario en Linux y Windows, catálogo dinámico `grok-*`,
// detección de sesión sin leer `auth.json`, entorno limpio sin `XAI_API_KEY`, y detección de corte por cupo.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { hallarGrok, paraLanzar, resolverGrok } from "../electron/binario.ts";
import {
  EFFORTS_GROK_PA,
  entornoConsultaGrok,
  esModeloGrokAjeno,
  esModeloGrokValido,
  grokHome,
  grokListo,
  leerCatalogoGrokSync,
  modelosGrok,
  parsearModelosGrok,
  resolverGrokPedido,
  resumenGrokAceptados,
  rutaGrokAuth,
  tieneArchivoSesionGrok,
  TTL_CACHE_GROK_MS,
} from "../electron/cli/grok-modelos.ts";
import { GROK_AGOTADO_H, grokAgotadoHasta, grokResetDicho, grokSinCupo } from "../electron/cli/pa/cupo-grok.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

// ---------------------------------------------------------------- búsqueda del binario (Linux y Windows)

test("resolverGrok y hallarGrok en Linux buscan HILOS_GROK, PATH, GROK_HOME/bin, ~/.grok/bin y ~/.local/bin; nunca agent", () => {
  const home = "/home/ana";
  const sinNada = () => false;
  assert.equal(resolverGrok({ PATH: "/usr/bin" }, home, sinNada, "linux"), "grok");
  assert.equal(hallarGrok({ PATH: "/usr/bin" }, home, sinNada, "linux"), null);

  // Nunca matchea `agent` aunque esté en el PATH.
  const soloAgent = (f: string) => f === "/usr/bin/agent" || f === "/home/ana/.local/bin/agent";
  assert.equal(hallarGrok({ PATH: "/usr/bin" }, home, soloAgent, "linux"), null);

  // Encuentra ~/.grok/bin/grok fuera del PATH.
  const enGrokBin = (f: string) => f === "/home/ana/.grok/bin/grok";
  assert.equal(hallarGrok({ PATH: "/usr/bin" }, home, enGrokBin, "linux"), "/home/ana/.grok/bin/grok");

  // Encuentra $GROK_HOME/bin/grok.
  const enGrokHome = (f: string) => f === "/srv/grok-alt/bin/grok";
  assert.equal(hallarGrok({ PATH: "/usr/bin", GROK_HOME: "/srv/grok-alt" }, home, enGrokHome, "linux"), "/srv/grok-alt/bin/grok");

  // HILOS_GROK manda por sobre el resto.
  assert.equal(hallarGrok({ HILOS_GROK: "/opt/grok/bin/grok", PATH: "" }, home, sinNada, "linux"), "/opt/grok/bin/grok");
});

test("resolverGrok y hallarGrok en Windows encuentran .exe en .grok\\bin y .cmd en npm (lanzables con paraLanzar)", () => {
  const home = "C:\\Users\\ana";
  const sinNada = () => false;
  assert.equal(hallarGrok({ PATH: "C:\\Windows\\System32" }, home, sinNada, "win32"), null);

  // Prefiere %USERPROFILE%\.grok\bin\grok.exe cuando no está en PATH.
  const exe = "C:\\Users\\ana\\.grok\\bin\\grok.exe";
  assert.equal(hallarGrok({ PATH: "C:\\Windows\\System32" }, home, (f) => f === exe, "win32"), exe);

  // También encuentra grok.cmd en el prefijo de npm y paraLanzar lo envuelve en cmd.exe.
  const cmd = "C:\\Users\\ana\\AppData\\Roaming\\npm\\grok.cmd";
  const hallado = hallarGrok(
    { PATH: "C:\\Windows\\System32", APPDATA: "C:\\Users\\ana\\AppData\\Roaming" },
    home,
    (f) => f === cmd,
    "win32",
  );
  assert.equal(hallado, cmd);
  const lanzado = paraLanzar(hallado!, ["models"], { ComSpec: "C:\\Windows\\System32\\cmd.exe" }, "win32");
  assert.equal(lanzado.file, "C:\\Windows\\System32\\cmd.exe");
  assert.equal(lanzado.verbatim, true);
});

// ---------------------------------------------------------------- parseo, catálogo y validación

test("parsearModelosGrok detecta falta de sesión y filtra estrictamente sólo modelos grok-*", () => {
  const sinSesion = [
    "You are not authenticated.",
    "",
    "Default model: grok-4.6",
    "",
    "Available models:",
    "  * grok-4.6 (default)",
    "  - grok-4.5",
    "  - claude-opus-5-5",
    "  - gpt-5.4",
  ].join("\n");
  const r1 = parsearModelosGrok(sinSesion);
  assert.equal(r1.autenticado, false);
  assert.deepEqual(r1.modelos.map((m) => m.slug), ["grok-4.6", "grok-4.5"]);
  assert.equal(r1.descartados, 2);
  assert.equal(r1.defaultSlug, "grok-4.6");
  assert.equal(r1.modelos[0]!.porDefecto, true);
  assert.equal(r1.modelos[1]!.porDefecto, false);

  const conSesion = [
    "Default model: grok-4.7",
    "",
    "Available models:",
    "  * grok-4.7 (default)",
    "  - grok-4.6",
    "  - gemini-3-pro",
  ].join("\n");
  const r2 = parsearModelosGrok(conSesion);
  assert.equal(r2.autenticado, true);
  assert.deepEqual(r2.modelos.map((m) => m.slug), ["grok-4.7", "grok-4.6"]);
  assert.equal(r2.descartados, 1);
});

test("esModeloGrokValido, esModeloGrokAjeno y resolverGrokPedido rechazan modelos de otras compañías", () => {
  assert.equal(esModeloGrokValido("grok-4.6"), true);
  assert.equal(esModeloGrokValido("claude-opus-5-5"), false);
  assert.equal(esModeloGrokValido("gpt-6.2-sol"), false);

  assert.equal(esModeloGrokAjeno("grok:claude-opus-5-5-high"), true);
  assert.equal(esModeloGrokAjeno("grok:gpt-5-medium"), true);
  assert.equal(esModeloGrokAjeno("grok:grok-4.6-high"), false);

  const env = { REPARTO_GROK_MODELOS_FIJO: "grok-4.6,grok-4.5,claude-opus-5-5" };
  assert.deepEqual(resolverGrokPedido("grok:grok-4.6-high", { env }), {
    id: "grok:grok-4.6-high",
    slug: "grok-4.6",
    effort: "high",
  });
  assert.equal(resolverGrokPedido("grok:grok-4.6-max", { env }), null);
  assert.equal(resolverGrokPedido("grok:claude-opus-5-5-high", { env }), null);
  assert.equal(resumenGrokAceptados({ env }), `grok:{grok-4.6,grok-4.5}-{${EFFORTS_GROK_PA.join(",")}}`);
});

test("modelosGrok consulta el CLI, guarda caché en disco y respeta el TTL", async () => {
  const tmp = carpetaTemporal("pa-grok-cache-");
  const rutaCache = path.join(tmp, "grok-modelos.json");
  let llamadas = 0;
  const correrModelos = async () => {
    llamadas++;
    return {
      codigo: 0,
      salida: "Default model: grok-4.7\nAvailable models:\n  * grok-4.7 (default)\n  - grok-4.6\n  - claude-sonnet-5-5\n",
    };
  };

  const t0 = 1_700_000_000_000;
  const m1 = await modelosGrok({ env: {}, rutaCache, buscar: () => "/fake/grok", correrModelos, ahoraMs: t0 });
  assert.equal(llamadas, 1);
  assert.deepEqual(m1.map((m) => m.slug), ["grok-4.7", "grok-4.6"]);

  // Dentro del TTL lee del caché sin volver a llamar al CLI.
  const m2 = await modelosGrok({ env: {}, rutaCache, buscar: () => "/fake/grok", correrModelos, ahoraMs: t0 + 1000 });
  assert.equal(llamadas, 1);
  assert.deepEqual(m2.map((m) => m.slug), ["grok-4.7", "grok-4.6"]);

  // El catálogo síncrono ve lo que dejó el caché.
  const sync = leerCatalogoGrokSync({ env: {}, rutaCache, ahoraMs: t0 + 1000 });
  assert.equal(sync.fallback, false);
  assert.deepEqual(sync.modelos.map((m) => m.slug), ["grok-4.7", "grok-4.6"]);

  // Pasado el TTL vuelve a consultar.
  await modelosGrok({ env: {}, rutaCache, buscar: () => "/fake/grok", correrModelos, ahoraMs: t0 + TTL_CACHE_GROK_MS + 1 });
  assert.equal(llamadas, 2);
});

// ---------------------------------------------------------------- sesión sin leer auth.json + entorno limpio

test("tieneArchivoSesionGrok y grokListo comprueban auth.json sin leer su contenido", async () => {
  const tmp = carpetaTemporal("pa-grok-auth-");
  const grokDir = path.join(tmp, ".grok");
  mkdirSync(grokDir, { recursive: true });
  const env = { HOME: tmp, GROK_HOME: grokDir };
  const rutaCache = path.join(tmp, "cache.json");

  assert.equal(grokHome(env, tmp), grokDir);
  assert.equal(rutaGrokAuth(env, tmp), path.join(grokDir, "auth.json"));
  assert.equal(tieneArchivoSesionGrok(env, tmp), false);
  assert.equal(await grokListo({ env, home: tmp, buscar: () => "/fake/grok", rutaCache }), false);

  // Un archivo vacío no cuenta como sesión.
  const auth = path.join(grokDir, "auth.json");
  writeFileSync(auth, "");
  assert.equal(tieneArchivoSesionGrok(env, tmp), false);

  // Con contenido y permisos 000 (ilegible en POSIX) statSync sigue viendo que existe y pesa > 0 sin abrir ni leer el archivo.
  writeFileSync(auth, "{\"token\":\"nunca-se-lee\"}");
  if (process.platform !== "win32") chmodSync(auth, 0o000);
  try {
    assert.equal(tieneArchivoSesionGrok(env, tmp), true);
    // Si `grok models` dice «You are not authenticated.», grokListo devuelve false.
    assert.equal(
      await grokListo({
        env,
        home: tmp,
        rutaCache,
        buscar: () => "/fake/grok",
        correrModelos: async () => ({ codigo: 0, salida: "You are not authenticated.\nAvailable models:\n  * grok-4.6 (default)\n" }),
      }),
      false,
    );
    // Si `grok models` responde autenticado, grokListo devuelve true.
    assert.equal(
      await grokListo({
        env,
        home: tmp,
        rutaCache,
        forzar: true,
        buscar: () => "/fake/grok",
        correrModelos: async () => ({ codigo: 0, salida: "Default model: grok-4.6\nAvailable models:\n  * grok-4.6 (default)\n" }),
      }),
      true,
    );
  } finally {
    if (process.platform !== "win32") chmodSync(auth, 0o600);
  }
});

test("entornoConsultaGrok borra XAI_API_KEY y apaga auth por API, telemetría y auto-update", () => {
  const e = entornoConsultaGrok({ XAI_API_KEY: "xai-secreto", PATH: "/usr/bin" });
  assert.equal("XAI_API_KEY" in e, false);
  assert.equal(e.GROK_DISABLE_API_KEY_AUTH, "true");
  assert.equal(e.GROK_TELEMETRY_ENABLED, "0");
  assert.equal(e.GROK_TELEMETRY_TRACE_UPLOAD, "0");
  assert.equal(e.DISABLE_TELEMETRY, "1");
  assert.equal(e.DISABLE_ERROR_REPORTING, "1");
  assert.equal(e.GROK_DISABLE_AUTOUPDATER, "1");
});

// ---------------------------------------------------------------- detección de corte por cupo

test("cupo-grok detecta límites de uso/tasa (no errores de sesión) y calcula cuándo vuelve", () => {
  const ahora = 1_700_000_000;
  // Error de sesión NO es corte por cupo.
  assert.equal(grokSinCupo("Not signed in. Run `grok login` to authenticate."), false);
  assert.equal(grokAgotadoHasta("You are not authenticated.", {}, ahora), null);

  // Error de límite sin hora: plazo corto por defecto (GROK_AGOTADO_H).
  assert.equal(grokSinCupo("Error: You've hit your usage limit for this plan."), true);
  assert.equal(grokAgotadoHasta("Rate limit exceeded (429 Too Many Requests)", {}, ahora), ahora + GROK_AGOTADO_H * 3600);

  // Error con demora relativa: respeta los minutos/horas dichos.
  assert.equal(grokResetDicho("Rate limit reached. Please try again in 20 minutes.", {}, ahora), ahora + 20 * 60);
  assert.equal(grokAgotadoHasta("Usage limit exceeded. Retry in 2 hours.", {}, ahora), ahora + 2 * 3600);
});

// ---------------------------------------------------------------- comprobación contra el `grok` real sin sesión (si está instalado)

test("con el binario real de grok (si está instalado en el sistema) --version y models sin sesión responden en el formato esperado", () => {
  const bin = hallarGrok(process.env, process.env.HOME);
  if (!bin) return;
  const tmp = carpetaTemporal("pa-grok-real-");
  const env = entornoConsultaGrok({ ...process.env, HOME: tmp, GROK_HOME: path.join(tmp, ".grok") });

  const lv = paraLanzar(bin, ["--version"], env);
  const v = spawnSync(lv.file, lv.args, { env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 10_000, windowsHide: true, windowsVerbatimArguments: lv.verbatim });
  assert.equal(v.status, 0, v.stderr);
  assert.match(v.stdout, /grok/i);

  const lm = paraLanzar(bin, ["models", "--no-auto-update"], env);
  const m = spawnSync(lm.file, lm.args, { env: env as NodeJS.ProcessEnv, encoding: "utf8", timeout: 15_000, windowsHide: true, windowsVerbatimArguments: lm.verbatim });
  assert.equal(m.status, 0, m.stderr);
  const parsed = parsearModelosGrok(`${m.stdout}\n${m.stderr}`);
  assert.equal(parsed.autenticado, false);
  assert.ok(parsed.modelos.length > 0, `sin modelos grok-* en: ${m.stdout}`);
  assert.ok(parsed.modelos.every((x) => x.slug.startsWith("grok-")));
});
