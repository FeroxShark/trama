// Un `codex` de mentira para las pruebas de con qué entra (Linux y Windows): contesta `login status` como se le pida y anota cada pregunta.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const CHATGPT = `process.stderr.write("Logged in using ChatGPT\\n");`;
export const CLAVE = `process.stderr.write("Logged in using an API key - sk-inventada\\n");`;

/** Lo deja en `dir` (un shim de npm en Windows, que se lanza como el de verdad) y devuelve su ruta para `HILOS_CODEX`. */
export function codexFalso(dir: string, cuerpo: string) {
  const win = process.platform === "win32";
  const js = path.join(dir, "codex-falso.mjs");
  const bin = path.join(dir, win ? "codex-bin.cmd" : "codex-bin");
  const pedidos = path.join(dir, "pedidos");
  const poner = (c: string) =>
    writeFileSync(js, `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(pedidos)}, process.argv.slice(2).join(" ") + "\\n");\n${c}\n`);
  poner(cuerpo);
  writeFileSync(bin, win ? '@ECHO off\r\n"%_prog%" "%dp0%\\codex-falso.mjs" %*\r\n' : `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, { mode: 0o755 });
  const consultas = () => (existsSync(pedidos) ? readFileSync(pedidos, "utf8").split("\n").filter((l) => l === "login status").length : 0);
  return { bin, poner, consultas };
}
