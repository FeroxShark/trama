// Las guardias de git y cargo de los workers de codex y dsh/opencode, en Node puro (sin bash): la misma lógica que los scripts `git` y
// `cargo` de esta carpeta, que siguen siendo los de Linux (el `pa` de bash está congelado y los usa tal cual). En Windows los llaman
// git.cmd y cargo.cmd (`node git.mjs %*`). Cada guardia devuelve null (pasa al binario de verdad) o el texto de `BLOQUEADO: …`.
import { spawnSync } from "node:child_process";
import { realpathSync, statSync, accessSync, constants } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { coincide, mensaje } from "../../hooks/reglas-worker.mjs";
import { firmaEnCommit, subcomandoGit } from "../../hooks/guardias-worker.mjs";

export { subcomandoGit };
const calza = (id, campo, texto) => coincide("codex", id, campo, texto);
const motivo = (id) => mensaje("codex", id);

/** null si git puede correr, o el motivo del bloqueo. */
export function guardiaGit(args) {
  const { sub, resto } = subcomandoGit(args);
  if (sub === "stash") {
    return calza("stash", "argv", resto[0] ?? "") ? null : motivo("stash");
  }
  if (sub === "add") {
    for (const a of resto) {
      if (a === "--") continue;
      if (calza("add", "argv", a)) return motivo("add");
    }
    return null;
  }
  if (sub === "commit") {
    let salta = false;
    for (const a of resto) {
      if (salta) { salta = false; continue; }
      if (a === "--") break;
      if (["-m", "-F", "-C", "-c", "--author", "--date", "--fixup", "--squash", "-t", "--template"].includes(a)) salta = true;
      else if (a === "--all") return motivo("commit-all");
      else if (a.startsWith("--")) continue;
      else if (a.startsWith("-")) {
        const antes = a.split(/[mFCct]/)[0]; // lo que queda antes de la primera letra que lleva valor
        if (calza("commit-all", "argv", antes)) return motivo("commit-all");
        if (/[mFCct]$/.test(a)) salta = true;
      }
    }
    if (firmaEnCommit(args)) return motivo("firma");
  }
  return null;
}

/** null si cargo puede correr, o el motivo del bloqueo. */
export function guardiaCargo(args) {
  let sub = "";
  let prev = "";
  for (const a of args) {
    if (a === "--") break;
    if (calza("release", "argv", a) || (prev === "--profile" && calza("release", "perfil", a))) {
      return motivo("release");
    }
    if (!sub && !a.startsWith("-") && !a.startsWith("+")) sub = a;
    prev = a;
  }
  if (calza("cargo-install", "argv", sub)) return motivo("cargo-install");
  if (calza("cargo-clean", "argv", sub)) return motivo("cargo-clean");
  return null;
}

const real = (p) => { try { return realpathSync(p); } catch { return path.resolve(p); } };

/**
 * El binario de verdad: el primero del PATH que no es la carpeta de los shims. En Windows prueba cada extensión de PATHEXT.
 * `o` se inyecta en los tests.
 */
export function buscarReal(nombre, o = {}) {
  const plat = o.plat ?? process.platform;
  const win = plat === "win32";
  const aqui = real(o.aqui ?? path.dirname(fileURLToPath(import.meta.url)));
  const delim = win ? ";" : ":";
  const exts = win ? (o.pathext ?? process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").filter(Boolean) : [""];
  const esArchivo = o.esArchivo ?? ((f) => {
    try {
      if (!statSync(f).isFile()) return false;
      if (!win) accessSync(f, constants.X_OK);
      return true;
    } catch { return false; }
  });
  for (const d of (o.path ?? process.env.PATH ?? "").split(delim)) {
    if (!d) continue;
    if (win ? real(d).toLowerCase() === aqui.toLowerCase() : real(d) === aqui) continue;
    for (const e of exts) {
      const f = path.join(d, nombre + e);
      if (esArchivo(f)) return f;
    }
  }
  return null;
}

/** Corre la guardia y, si pasa, el binario de verdad con el mismo código de salida. Devuelve el código. */
export function ejecutar(nombre, guardia, args, o = {}) {
  // Los shims de Linux siempre comprobaban primero que el binario real existiera.
  const realPrimero = o.realPrimero ? buscarReal(nombre, o) : null;
  if (o.realPrimero && !realPrimero) return sinBinario(nombre);
  const motivo = guardia(args);
  if (motivo) {
    process.stderr.write(`BLOQUEADO: ${motivo}\n`);
    return 2;
  }
  const bin = realPrimero ?? buscarReal(nombre, o);
  if (!bin) return sinBinario(nombre);
  // un .cmd/.bat (no un .exe) sólo corre por el shell de Windows
  const viaShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(bin);
  const r = viaShell
    ? spawnSync(`"${bin}"`, args.map((a) => `"${a.replace(/"/g, '\\"')}"`), { stdio: "inherit", shell: true, windowsHide: true })
    : spawnSync(bin, args, { stdio: "inherit", windowsHide: true });
  if (r.error) {
    process.stderr.write(`${nombre}: ${r.error.message}\n`);
    return 127;
  }
  return r.status ?? 128;
}

function sinBinario(nombre) {
  process.stderr.write(`${nombre}: no encuentro el ${nombre} de verdad en el PATH\n`);
  return 127;
}
