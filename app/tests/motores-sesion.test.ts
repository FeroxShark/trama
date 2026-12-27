// motor/bin/motores-sesion: chequeo de sesión de claude, agy, codex y opencode sin gastar cupo ni tocar la red.
// Usa binarios falsos de shell y carpetas temporales aisladas (solo POSIX).
import { after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { testPosix as test } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const BIN = path.join(import.meta.dirname, "..", "..", "motor", "bin", "motores-sesion");
const tmp = carpetaTemporal("motores-sesion-");
after(() => rmSync(tmp, { recursive: true, force: true }));

let n = 0;

function sandbox() {
  const raiz = path.join(tmp, `caso-${++n}`);
  const home = path.join(raiz, "home");
  const binDir = path.join(raiz, "bin");
  mkdirSync(home, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  const env: Record<string, string> = {
    HOME: home,
    PATH: `${binDir}:/usr/bin:/bin`,
    TRAMA_CLAUDE: path.join(raiz, "no-claude"),
    TRAMA_AGY: path.join(raiz, "no-agy"),
    TRAMA_CODEX: path.join(raiz, "no-codex"),
    HILOS_OPENCODE: path.join(raiz, "no-opencode"),
    CLAUDE_CONFIG_DIR: path.join(raiz, "claude-cfg"),
    TRAMA_AGY_DIR: path.join(raiz, "agy-dir"),
    CODEX_HOME: path.join(raiz, "codex-home"),
    XDG_DATA_HOME: path.join(raiz, "xdg-data"),
    TRAMA_NOTIFY_SEND: path.join(raiz, "no-notify-send"),
    TRAMA_AHORA: "2026-12-10T12:00:00Z",
  };
  const escribir = (ruta: string, contenido: string, ejecutable = false) => {
    mkdirSync(path.dirname(ruta), { recursive: true });
    writeFileSync(ruta, contenido);
    if (ejecutable) chmodSync(ruta, 0o755);
  };
  return { raiz, home, binDir, env, escribir };
}

function correr(args: string[], env: Record<string, string>) {
  return spawnSync(BIN, args, { env, encoding: "utf8" });
}

test("sin motores instalados sale 0, imprime 4 líneas y JSON válido", () => {
  const s = sandbox();
  const txt = correr([], s.env);
  assert.equal(txt.status, 0, txt.stderr);
  const lineas = txt.stdout.trim().split("\n");
  assert.equal(lineas.length, 4);
  for (const m of ["claude", "agy", "codex", "opencode"]) {
    assert.ok(lineas.some((l) => l.startsWith(m) && l.includes("no-instalado")), txt.stdout);
  }

  const js = correr(["--json"], s.env);
  assert.equal(js.status, 0, js.stderr);
  const data = JSON.parse(js.stdout);
  assert.equal(data.version, 1);
  assert.deepEqual(data.problemas, []);
  for (const m of ["claude", "agy", "codex", "opencode"]) {
    assert.equal(data.motores[m].estado, "no-instalado");
  }
});

test("claude: ok, vence-pronto (< 3 días) y sin-sesion según auth status y sin filtrar secretos", () => {
  const s = sandbox();
  const claudeBin = path.join(s.binDir, "claude");
  const secreto = "sk-ant-oat01-SECRETO-NO-IMPRIMIR";
  s.escribir(
    path.join(s.env.CLAUDE_CONFIG_DIR, ".credentials.json"),
    JSON.stringify({
      claudeAiOauth: {
        accessToken: secreto,
        refreshToken: "rt-secreto",
        expiresAt: 1797000000000,
      },
    }),
  );
  s.env.TRAMA_CLAUDE = claudeBin;

  // > 3 días: ok
  s.escribir(claudeBin, `#!/bin/sh\necho '{"loggedIn":true,"loginExpiresAt":"2026-12-15T12:00:00Z"}'\n`, true);
  let r = correr(["--json"], s.env);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).motores.claude.estado, "ok");
  assert.ok(!r.stdout.includes(secreto));

  // < 3 días: vence-pronto (sigue saliendo 0)
  s.escribir(claudeBin, `#!/bin/sh\necho '{"loggedIn":true,"loginExpiresAt":"2026-12-12T00:00:00Z"}'\n`, true);
  r = correr(["--json"], s.env);
  assert.equal(r.status, 0);
  const dPronto = JSON.parse(r.stdout);
  assert.equal(dPronto.motores.claude.estado, "vence-pronto");
  assert.deepEqual(dPronto.problemas, ["claude"]);

  // Vencido: sin-sesion (sale 1)
  s.escribir(claudeBin, `#!/bin/sh\necho '{"loggedIn":true,"loginExpiresAt":"2026-12-09T00:00:00Z"}'\n`, true);
  r = correr([], s.env);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /claude\s+sin-sesion.*claude \/login/);

  // loggedIn: false: sin-sesion (sale 1)
  s.escribir(claudeBin, `#!/bin/sh\necho '{"loggedIn":false}'\nexit 1\n`, true);
  r = correr(["--json"], s.env);
  assert.equal(r.status, 1);
  assert.equal(JSON.parse(r.stdout).motores.claude.estado, "sin-sesion");
});

test("agy: ok con refresh_token aunque access token venza en 1 h; sin-sesion si falla models", () => {
  const s = sandbox();
  const agyBin = path.join(s.binDir, "agy");
  s.env.TRAMA_AGY = agyBin;
  const secreto = "ya29.SECRETO-AGY";
  s.escribir(
    path.join(s.env.TRAMA_AGY_DIR, "antigravity-oauth-token"),
    JSON.stringify({
      token: {
        access_token: secreto,
        refresh_token: "1//refresh-secreto",
        expiry: "2026-12-10T13:00:00Z",
      },
    }),
  );

  s.escribir(agyBin, `#!/bin/sh\necho "gemini-4-neon-medium\tGemini 4 Neon (Medium)"\n`, true);
  let r = correr(["--json"], s.env);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).motores.agy.estado, "ok");
  assert.ok(!r.stdout.includes(secreto));

  // Sin modelos y log con error de login -> sin-sesion
  s.escribir(path.join(s.env.TRAMA_AGY_DIR, "log", "cli-20261210.log"), "W1210 error: You are not logged into Antigravity.\n");
  s.escribir(agyBin, `#!/bin/sh\nexit 1\n`, true);
  r = correr([], s.env);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /agy\s+sin-sesion.*agy y aceptar/);
});

test("codex y opencode: login status, auth.json y auth list", () => {
  const s = sandbox();
  const codexBin = path.join(s.binDir, "codex");
  const ocBin = path.join(s.binDir, "opencode");
  s.env.TRAMA_CODEX = codexBin;
  s.env.HILOS_OPENCODE = ocBin;

  s.escribir(codexBin, `#!/bin/sh\necho "Logged in using ChatGPT"\n`, true);
  s.escribir(ocBin, `#!/bin/sh\nprintf "\\033[32mOpenCode Console  Personal  stored\\033[0m\\n"\n`, true);
  let r = correr(["--json"], s.env);
  assert.equal(r.status, 0);
  let d = JSON.parse(r.stdout);
  assert.equal(d.motores.codex.estado, "ok");
  assert.equal(d.motores.opencode.estado, "ok");

  // codex sin sesión + opencode con auth.json (sin imprimir secreto)
  const ocSecreto = "oc-api-secret-xyz";
  s.escribir(codexBin, `#!/bin/sh\necho "Not logged in" >&2\nexit 1\n`, true);
  s.escribir(path.join(s.env.XDG_DATA_HOME, "opencode", "auth.json"), JSON.stringify({ opencode: { type: "api", key: ocSecreto } }));
  r = correr(["--json"], s.env);
  assert.equal(r.status, 1);
  assert.ok(!r.stdout.includes(ocSecreto));
  d = JSON.parse(r.stdout);
  assert.equal(d.motores.codex.estado, "sin-sesion");
  assert.equal(d.motores.opencode.estado, "ok");
});

test("--avisar llama a notify-send -u critical solo cuando hay problemas", () => {
  const s = sandbox();
  const nsLog = path.join(s.raiz, "notify.log");
  const nsBin = path.join(s.binDir, "notify-send");
  s.escribir(nsBin, `#!/bin/sh\nprintf "%s\\n" "$@" > "${nsLog}"\n`, true);
  s.env.TRAMA_NOTIFY_SEND = nsBin;

  // Todo no-instalado -> sin problemas -> no notifica
  let r = correr(["--avisar"], s.env);
  assert.equal(r.status, 0);
  assert.throws(() => readFileSync(nsLog, "utf8"));

  // codex sin sesión + claude vence-pronto -> notifica ambos con -u critical
  const codexBin = path.join(s.binDir, "codex");
  const claudeBin = path.join(s.binDir, "claude");
  s.env.TRAMA_CODEX = codexBin;
  s.env.TRAMA_CLAUDE = claudeBin;
  s.escribir(codexBin, `#!/bin/sh\necho "Not logged in"\nexit 1\n`, true);
  s.escribir(claudeBin, `#!/bin/sh\necho '{"loggedIn":true,"loginExpiresAt":"2026-12-11T12:00:00Z"}'\n`, true);

  r = correr(["--avisar"], s.env);
  assert.equal(r.status, 1);
  const aviso = readFileSync(nsLog, "utf8");
  assert.match(aviso, /-u\ncritical\n/);
  assert.match(aviso, /claude.*claude \/login/);
  assert.match(aviso, /codex.*codex login/);
});

test("--avisar manda ntfy por motor vencido y no lo repite antes de 12 h", () => {
  const s = sandbox();
  const ntfyLog = path.join(s.raiz, "ntfy.log");
  const ntfyBin = path.join(s.binDir, "avisar-falso.sh");
  s.escribir(ntfyBin, `#!/bin/sh\nprintf "%s\\n" "$1" >> "${ntfyLog}"\n`, true);
  s.env.TRAMA_NTFY = ntfyBin;
  s.env.XDG_STATE_HOME = path.join(s.raiz, "estado");
  const codexBin = path.join(s.binDir, "codex");
  s.env.TRAMA_CODEX = codexBin;
  s.escribir(codexBin, `#!/bin/sh\necho "Not logged in"\nexit 1\n`, true);
  const avisos = () => {
    try {
      return readFileSync(ntfyLog, "utf8").trim().split("\n").filter(Boolean);
    } catch {
      return [];
    }
  };

  // Primera corrida: un aviso con el motor vencido.
  let r = correr(["--avisar"], s.env);
  assert.equal(r.status, 1);
  assert.equal(avisos().length, 1);
  assert.match(avisos()[0], /codex \(sin-sesion\): codex login/);

  // Segunda corrida, misma hora: ninguno nuevo.
  r = correr(["--avisar"], s.env);
  assert.equal(avisos().length, 1);

  // Pasadas 13 h vuelve a avisar.
  r = correr(["--avisar"], { ...s.env, TRAMA_AHORA: "2026-12-11T01:00:00Z" });
  assert.equal(avisos().length, 2);

  // Un ntfy que falla no marca el aviso como dado y no rompe nada.
  s.escribir(ntfyBin, `#!/bin/sh\nexit 1\n`, true);
  r = correr(["--avisar"], { ...s.env, TRAMA_AHORA: "2026-12-12T01:00:00Z" });
  assert.equal(r.status, 1);
  s.escribir(ntfyBin, `#!/bin/sh\nprintf "%s\\n" "$1" >> "${ntfyLog}"\n`, true);
  r = correr(["--avisar"], { ...s.env, TRAMA_AHORA: "2026-12-12T01:00:00Z" });
  assert.equal(avisos().length, 3);
});
