#!/usr/bin/env node
// `apiKeyHelper` de un worker que paga con los créditos de API (app/electron/cli/pa/creditos-claude.ts): Claude Code lo corre y usa lo
// que imprime como clave. Así la clave no va en el argv, ni en `--settings`, ni en el entorno que heredan los comandos del worker.
// Sólo vive en el settings de esa corrida. Uso: node clave-creditos.mjs <ruta de claves.env>
import { readFileSync } from "node:fs";

let clave = "";
try {
  for (const linea of readFileSync(process.argv[2] ?? "", "utf8").split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?TRAMA_CREDITOS_CLAUDE_KEY\s*=\s*(.*?)\s*$/.exec(linea);
    if (m) clave = m[1].replace(/^(["'])(.*)\1$/, "$2");
  }
} catch {
  /* sin archivo no hay clave */
}
if (!/^[A-Za-z0-9._~+/=:-]+$/.test(clave)) {
  process.stderr.write("no hay TRAMA_CREDITOS_CLAUDE_KEY en claves.env\n");
  process.exit(1);
}
process.stdout.write(clave);
