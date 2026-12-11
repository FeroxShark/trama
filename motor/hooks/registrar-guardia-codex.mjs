// Registra el hook PreToolUse de guardias de workers en `<carpeta>/hooks.json` y deja su confianza (`enabled = true` + `trusted_hash`)
// en `<carpeta>/config.toml` para que Codex 0.171+ lo ejecute sin requerir aprobación manual.
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const objeto = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const comillas = (s, win) => `'${s.replaceAll("'", win ? "''" : "'\\''")}'`;
const MATCHER = "Bash|PowerShell|shell_command|exec_command";
const MENSAJE = "Revisando las reglas del worker de Trama";
const RE_ENCABEZADO = /^\s*\[\s*hooks\s*\.\s*state\s*\.\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)')\s*\](\s*(?:#.*)?)$/;

const ordenarJson = (v) => {
  if (Array.isArray(v)) return v.map(ordenarJson);
  if (objeto(v)) {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = ordenarJson(v[k]);
    return o;
  }
  return v;
};

function hashHookCodex(matcher, hook) {
  const handler = {
    type: "command",
    command: hook.command,
    timeout: Math.max(1, typeof hook.timeout === "number" ? hook.timeout : 600),
    async: Boolean(hook.async),
  };
  if (typeof hook.statusMessage === "string") handler.statusMessage = hook.statusMessage;
  if (typeof hook.additionalContextLimit === "number" && hook.additionalContextLimit !== 2500) {
    handler.additionalContextLimit = hook.additionalContextLimit;
  }
  const identidad = { event_name: "pre_tool_use", hooks: [handler] };
  if (typeof matcher === "string" && matcher.trim() !== "") identidad.matcher = matcher;
  return `sha256:${createHash("sha256").update(JSON.stringify(ordenarJson(identidad)), "utf8").digest("hex")}`;
}

function claveEncabezado(linea) {
  const m = RE_ENCABEZADO.exec(linea);
  if (!m) return null;
  if (m[2] !== undefined) return m[2];
  try { return JSON.parse(`"${m[1]}"`); } catch { return null; }
}

function aplicarConfianza(toml, clave, hash) {
  const nl = toml.includes("\r\n") ? "\r\n" : "\n";
  const lineas = toml === "" ? [] : toml.split(/\r?\n/);
  const ini = lineas.findIndex((l) => claveEncabezado(l) === clave);
  const bloque = [`[hooks.state.${JSON.stringify(clave)}]`, "enabled = true", `trusted_hash = ${JSON.stringify(hash)}`];
  if (ini < 0) {
    const cuerpo = `${bloque.join(nl)}${nl}`;
    if (toml === "") return cuerpo;
    const sep = toml.endsWith("\n") ? (toml.endsWith("\n\n") || toml.endsWith("\r\n\r\n") ? "" : nl) : `${nl}${nl}`;
    return `${toml}${sep}${cuerpo}`;
  }
  let fin = lineas.findIndex((l, i) => i > ini && /^\s*\[/.test(l));
  if (fin < 0) fin = lineas.length;
  let blancas = 0;
  while (fin - blancas - 1 > ini && lineas[fin - blancas - 1].trim() === "") blancas++;
  const res = [...lineas.slice(0, ini), ...bloque, ...lineas.slice(fin - blancas)].join(nl);
  return res.endsWith("\n") ? res : `${res}${nl}`;
}

function escribirAtomico(archivo, texto) {
  const existe = existsSync(archivo);
  const real = existe ? realpathSync(archivo) : archivo;
  mkdirSync(path.dirname(real), { recursive: true });
  const modo = existe ? statSync(real).mode & 0o777 : 0o600;
  const tmp = `${real}.${randomUUID()}`;
  try {
    writeFileSync(tmp, texto, { mode: modo, flag: "wx" });
    renameSync(tmp, real);
  } finally {
    rmSync(tmp, { force: true });
  }
}

function registrar(carpeta, node) {
  const archivo = path.resolve(carpeta, "hooks.json");
  let config;
  try {
    config = JSON.parse(readFileSync(archivo, "utf8").replace(/^\uFEFF/, ""));
  } catch (e) {
    if (e.code !== "ENOENT") throw new Error(`no pude leer ${archivo}`);
    config = {};
  }
  if (!objeto(config)) throw new Error(`${archivo} no contiene un objeto JSON`);
  let cambioHooks = false;
  let hooks;
  if (config.hooks !== undefined) {
    if (!objeto(config.hooks)) throw new Error(`no pude leer hooks de ${archivo}`);
    hooks = config.hooks;
  } else {
    const directos = Object.keys(config).filter((k) => /^[A-Z]/.test(k));
    hooks = {};
    for (const k of directos) {
      hooks[k] = config[k];
      delete config[k];
      cambioHooks = true;
    }
    config.hooks = hooks;
  }
  if (hooks.PreToolUse !== undefined && !Array.isArray(hooks.PreToolUse)) {
    throw new Error(`no pude leer PreToolUse de ${archivo}`);
  }
  const grupos = hooks.PreToolUse ?? (hooks.PreToolUse = []);
  const win = process.platform === "win32";
  const guardia = fileURLToPath(new URL("guardias-worker.mjs", import.meta.url));
  const comando = `${win ? "& " : ""}${comillas(node, win)} ${comillas(guardia, win)} codex`;
  const registro = { type: "command", command: comando, timeout: 10, statusMessage: MENSAJE };
  let grupoIdx = grupos.findIndex((g) => Array.isArray(g?.hooks) && g.hooks.some((h) => h?.statusMessage === MENSAJE));
  let hookIdx = 0;
  if (grupoIdx >= 0) {
    hookIdx = grupos[grupoIdx].hooks.findIndex((h) => h?.statusMessage === MENSAJE);
    if (JSON.stringify(grupos[grupoIdx].hooks[hookIdx]) !== JSON.stringify(registro)) {
      grupos[grupoIdx].hooks[hookIdx] = registro;
      cambioHooks = true;
    }
  } else {
    grupoIdx = grupos.length;
    grupos.push({ matcher: MATCHER, hooks: [registro] });
    cambioHooks = true;
  }
  if (cambioHooks) {
    escribirAtomico(archivo, `${JSON.stringify(config, null, 2)}\n`);
  }

  const archivoConfig = path.resolve(carpeta, "config.toml");
  const tomlAntes = existsSync(archivoConfig) ? readFileSync(archivoConfig, "utf8") : "";
  const clave = `${archivo}:pre_tool_use:${grupoIdx}:${hookIdx}`;
  const hash = hashHookCodex(grupos[grupoIdx].matcher, grupos[grupoIdx].hooks[hookIdx]);
  const tomlNuevo = aplicarConfianza(tomlAntes, clave, hash);
  const cambioConfig = tomlNuevo !== tomlAntes;
  if (cambioConfig) {
    escribirAtomico(archivoConfig, tomlNuevo);
  }
  return cambioHooks || cambioConfig;
}

try {
  if (registrar(process.argv[2], process.argv[3])) {
    process.stdout.write("Guardia de workers de Trama registrada y habilitada. Podés revisarla en /hooks de Codex.\n");
  }
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  process.exitCode = 1;
}
