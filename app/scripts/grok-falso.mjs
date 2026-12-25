#!/usr/bin/env node
// Un `grok` de mentira para las pruebas: nunca toca la red ni una cuenta. Qué hace lo dice GROK_FALSO; la «sesión» es un archivo en $GROK_HOME.
import { appendFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const [orden, ...resto] = process.argv.slice(2);
const modo = process.env.GROK_FALSO ?? "bien";
const auth = path.join(process.env.GROK_HOME ?? "/nada", "auth.json");
if (process.env.GROK_FALSO_LOG) appendFileSync(process.env.GROK_FALSO_LOG, `${JSON.stringify({ pid: process.pid, args: [orden, ...resto], clave: process.env.XAI_API_KEY ?? null, display: process.env.DISPLAY ?? null })}\n`);
// El chat: `grok --deny … agent … stdio` (ACP).
if (resto.includes("stdio")) await import("./grok-acp-falso.mjs");
const quedarse = () => setInterval(() => {}, 1000);

if (orden === "models") {
  if (modo === "colgado") quedarse();
  else if (modo === "roto") {
    console.error("grok: symbol lookup error");
    process.exit(127);
  } else if (modo === "sin-sesion") console.log("You are not authenticated.");
  else console.log("Default model: grok-4.6\n\nAvailable models:\n  * grok-4.6 (default)\n  - grok-4.5\n  - claude-opus-5-5\n");
} else if (orden === "logout") rmSync(auth, { force: true });
else if (orden === "login") {
  const url = modo === "ajeno" ? "https://auth.x.ai.ejemplo.org/device" : "https://accounts.x.ai/oauth2/device";
  if (modo === "mudo") quedarse();
  else if (modo === "falla") {
    console.error("network unreachable");
    process.exit(1);
  } else {
    if (modo === "aviso-antes") {
      console.log("Star us: https://github.com/xai-org/grok");
      await new Promise((ok) => setTimeout(ok, 500));
    }
    process.stdout.write(`\x1b[1mTo sign in, open:\x1b[0m\n  ${url}\nand enter code: `);
    process.stdout.write("ABCD-1234\n");
    if (modo === "terco") process.on("SIGTERM", () => {});
    if (modo === "vence-solo") {
      console.error("The device code expired.");
      process.exit(1);
    }
    if (modo === "bien") {
      writeFileSync(auth, "falsa");
      process.exit(0);
    }
    quedarse();
  }
}
