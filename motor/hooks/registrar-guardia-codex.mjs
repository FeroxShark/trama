// El instalador deja el hook disponible para /hooks. Codex pide confianza para su definición.
import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const objeto = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const comillas = (s, win) => `'${s.replaceAll("'", win ? "''" : "'\\''")}'`;

function registrar(carpeta, node) {
  const archivo = path.join(carpeta, "hooks.json");
  let config;
  try {
    config = JSON.parse(readFileSync(archivo, "utf8").replace(/^\uFEFF/, ""));
  } catch (e) {
    if (e.code !== "ENOENT") throw new Error(`no pude leer ${archivo}`);
    config = {};
  }
  if (!objeto(config)) throw new Error(`${archivo} no contiene un objeto JSON`);
  // Codex admite tanto un objeto "hooks" como los eventos en la raíz.
  const eventosDirectos = Object.keys(config).some((k) => /^[A-Z]/.test(k));
  const hooks = config.hooks ?? (eventosDirectos ? config : (config.hooks = {}));
  if (!objeto(hooks) || (hooks.PreToolUse !== undefined && !Array.isArray(hooks.PreToolUse))) {
    throw new Error(`no pude leer PreToolUse de ${archivo}`);
  }
  const grupos = hooks.PreToolUse ?? (hooks.PreToolUse = []);
  const win = process.platform === "win32";
  const guardia = fileURLToPath(new URL("guardias-worker.mjs", import.meta.url));
  const comando = `${win ? "& " : ""}${comillas(node, win)} ${comillas(guardia, win)} codex`;
  const registro = { type: "command", command: comando, timeout: 10, statusMessage: "Revisando las reglas del worker de Trama" };
  const instalado = grupos.find((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => h?.statusMessage === registro.statusMessage));
  if (instalado) {
    const idx = instalado.hooks.findIndex((h) => h?.statusMessage === registro.statusMessage);
    if (JSON.stringify(instalado.hooks[idx]) === JSON.stringify(registro)) return false;
    instalado.hooks[idx] = registro;
  } else {
    grupos.push({ matcher: "Bash|PowerShell|shell_command|exec_command", hooks: [registro] });
  }
  const tmp = `${archivo}.${randomUUID()}`;
  try {
    writeFileSync(tmp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600, flag: "wx" });
    renameSync(tmp, archivo);
  } finally {
    rmSync(tmp, { force: true });
  }
  return true;
}

try {
  if (registrar(process.argv[2], process.argv[3])) {
    process.stdout.write("Guardia de workers de Trama registrada. Revisala en /hooks de Codex para activarla.\n");
  }
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
}
