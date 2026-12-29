#!/usr/bin/env node
// pisada.mjs — PostToolUse de Edit y Write en los workers de `pa`: si el archivo que acaba de escribir ya lo cambió otro worker vivo del
// mismo proyecto, se le avisa al que llegó segundo, una sola vez por archivo. Lo registra `app/electron/cli/pa/solapes.ts`, que le pasa
// el latido: de ahí salen el `.running` propio y los de los demás. Ante cualquier error no dice nada.
import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

const leer = (f) => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return "";
  }
};
const campo = (texto, nombre) => texto.split("\n").find((l) => l.startsWith(`${nombre}=`))?.slice(nombre.length + 1) ?? "";
const vivo = (pid) => {
  try {
    process.kill(Number(pid), 0);
    return Number(pid) > 0;
  } catch (e) {
    return e.code === "EPERM";
  }
};
const git = (dir, args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 3000, windowsHide: true, env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });

function aviso(entrada, latido) {
  const archivo = entrada.tool_input?.file_path ?? entrada.tool_input?.notebook_path;
  if (typeof archivo !== "string" || !latido?.endsWith(".heartbeat")) return "";
  const propio = latido.replace(/\.heartbeat$/, ".running");
  const yo = leer(propio);
  const id = campo(yo, "id");
  const mia = campo(yo, "ruta_trabajo");
  if (!id || !mia) return "";
  const rel = path.relative(realpathSync(mia), realpathSync(archivo)).split(path.sep).join("/");
  if (rel.startsWith("..") || path.isAbsolute(rel)) return "";

  const estado = path.dirname(propio);
  const slug = path.basename(propio, ".running").replace(/@.*$/, "");
  const dir = path.join(estado, slug);
  const anotadas = path.join(dir, `${id}.pisadas`);
  const ya = leer(anotadas).split("\n");
  if (ya.some((l) => l.split("\t")[1] === rel)) return "";

  for (const n of readdirSync(estado)) {
    if (!(n === `${slug}.running` || (n.startsWith(`${slug}@`) && n.endsWith(".running")))) continue;
    const otro = leer(path.join(estado, n));
    const otroId = campo(otro, "id");
    const suya = campo(otro, "ruta_trabajo");
    const rama = campo(otro, "rama");
    if (!otroId || otroId === id || !rama || !suya || suya === mia || campo(otro, "puesto") === "aca" || !vivo(campo(otro, "pid"))) continue;
    // si el otro ya fue avisado de este archivo por mí, el primero fui yo
    if (leer(path.join(dir, `${otroId}.pisadas`)).split("\n").includes(`${id}\t${rel}`)) continue;
    try {
      const base = campo(leer(path.join(dir, `${otroId}.corrida`)), "base");
      const cambio =
        git(suya, ["status", "--porcelain", "--", rel]).trim() ||
        (base && git(suya, ["log", "-1", "--no-merges", "--format=%h", `${base}..HEAD`, "--not", `--exclude=${rama}`, "--branches", "--", rel]).trim());
      if (!cambio) continue;
    } catch {
      continue;
    }
    appendFileSync(anotadas, `${otroId}\t${rel}\n`);
    return `OJO (aviso de pa, una sola vez por archivo): ${rel} ya lo cambió otro ayudante que sigue vivo (corrida ${otroId}, rama ${rama}). Vos llegaste segundo: seguí, pero cambiá ahí lo mínimo, no rehagas lo que puede estar haciendo y nombrá el archivo en tu RESULTADO.`;
  }
  return "";
}

try {
  const texto = aviso(JSON.parse(readFileSync(0, "utf8")), process.argv[2]);
  if (texto) process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: texto } })}\n`);
} catch {
  // Sin aviso: nunca frena al worker.
}
