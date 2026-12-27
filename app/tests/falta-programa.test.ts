// Un líder cuyo programa no está instalado, o cuya carpeta se borró: el chat lo dice en palabras simples y no «spawn … ENOENT».
// lider.ts lee HILOS_CLAUDE al cargar, así que va en su propio archivo (ver el arranque de tests/lider-proceso.test.ts).
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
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

const tmp = carpetaTemporal("hilos-sin-prog-");
process.env.HILOS_STATE = path.join(tmp, "estado");
process.env.HILOS_SESIONES = path.join(tmp, "sesiones");
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude");
process.env.HILOS_CLAUDE = path.join(tmp, "no-hay", "claude");

const lider = await import("../electron/lider.ts");
const { textoT } = await import("../electron/errores.ts");
const { textoSinArranque } = await import("../electron/falta-programa.ts");
type Ev = { sid: string; e: { tipo: string; error?: string | null } };
const eventos: Ev[] = [];
lider.alEvento((sid, e) => eventos.push({ sid, e }));
after(async () => {
  await lider.cerrarTodos(true);
  rmSync(tmp, { recursive: true, force: true });
});

const salidas = (sid: string) => eventos.filter((x) => x.sid === sid && x.e.tipo === "salio").map((x) => x.e.error);

test("programa inexistente y carpeta inexistente dan mensajes distintos", { timeout: 30_000 }, async () => {
  const carpeta = path.join(tmp, "proyecto");
  mkdirSync(carpeta);
  const x = { modelo: "claude-opus-5-5", effort: "high", texto: "hola" };
  const sid = await lider.nuevo({ ...x, carpeta });
  await esperarHasta(() => salidas(sid).length === 1);
  assert.equal(salidas(sid)[0], textoT("main.chatSinPrograma", { programa: "Claude Code" }));
  rmSync(carpeta, { recursive: true });
  await lider.mandar({ ...x, sid });
  await esperarHasta(() => salidas(sid).length === 2);
  assert.equal(salidas(sid)[1], textoT("main.chatSinCarpeta", { carpeta }));
});

test("sólo el ENOENT se traduce", () => {
  assert.equal(textoSinArranque(Object.assign(new Error("x"), { code: "EACCES" }), "Codex CLI", tmp), null);
  assert.equal(textoSinArranque({ code: "ENOENT" }, "DeepSeek Harness", tmp, false), textoT("main.chatSinProgramaSuelto", { programa: "DeepSeek Harness" }));
});
