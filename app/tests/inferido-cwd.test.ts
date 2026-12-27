// El proyecto que la barra le da a un chat (electron/statusline.ts): si corre en la carpeta de un proyecto
// registrado y vivo, es ése, diga lo que diga su primer mensaje; en la carpeta personal se deduce del texto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = realpathSync.native(carpetaTemporal("hilos-cwd-"));
const home = path.join(tmp, "home");
const carpetas = Object.fromEntries(["venta", "ideas", "vieja"].map((n) => [n, path.join(home, "Proyectos", n)]));
for (const c of Object.values(carpetas)) mkdirSync(path.join(c, "sub"), { recursive: true });
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.PA_STATE = path.join(tmp, "pa");
process.env.PROYECTOS_REGISTRY = path.join(tmp, "registry.json");
mkdirSync(process.env.HILOS_SESIONES);
writeFileSync(
  process.env.PROYECTOS_REGISTRY,
  JSON.stringify({ projects: [{ name: "venta", path: carpetas.venta }, { name: "ideas", path: carpetas.ideas }, { name: "vieja", path: carpetas.vieja, estado: "retirado" }] }),
);

function sesion(sid: string, cwd: string, mensaje: string) {
  writeFileSync(path.join(process.env.HILOS_SESIONES!, `${sid}.json`), JSON.stringify({ sessionId: sid, pid: process.pid, cwd, kind: "interactive", entrypoint: "cli", updatedAt: Date.now() }));
  const dir = path.join(process.env.CLAUDE_CONFIG_DIR!, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, `${sid}.jsonl`), JSON.stringify({ type: "user", cwd, sessionId: sid, timestamp: new Date().toISOString(), message: { role: "user", content: mensaje } }) + "\n");
}

sesion("00000000-0000-4000-8000-000000000001", carpetas.venta, "quiero ver el proyecto ideas y compararlo");
sesion("00000000-0000-4000-8000-000000000002", path.join(carpetas.venta, "sub"), "hola");
sesion("00000000-0000-4000-8000-000000000003", home, "abrí el proyecto ideas");
sesion("00000000-0000-4000-8000-000000000004", carpetas.vieja, "abrí el proyecto ideas");

const { leerStatusline } = await import("../electron/statusline.ts");

test("el cwd de un proyecto registrado y vivo gana sobre lo que nombra el texto; en el home manda el texto", async () => {
  const lideres = (await leerStatusline()).lideres.lideres;
  const de = (sid: string) => lideres.find((l) => l.id === sid)?.inferido;
  assert.equal(de("00000000-0000-4000-8000-000000000001"), "venta");
  assert.equal(de("00000000-0000-4000-8000-000000000002"), "venta");
  assert.equal(de("00000000-0000-4000-8000-000000000003"), "ideas");
  assert.equal(de("00000000-0000-4000-8000-000000000004"), "ideas", "un proyecto retirado no retiene al chat");
});
