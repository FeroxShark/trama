// La tarjeta de un permiso (src/hilo/Lider.tsx, PedidoPermiso): con el motivo de un hook, lo muestra y lo ata al botón de permitir.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";
import { parsearLinea } from "../electron/lider-arma.ts";
import type { Pedido } from "../src/hilo/vivo.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("src")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(new RegExp("\\\\", "g"), "/").replace(new RegExp("^(?!\\.)"), "./"), ctx);
    }
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

const noop = () => {};
Object.assign(globalThis, {
  window: globalThis,
  addEventListener: noop,
  removeEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  location: { search: "", hash: "" },
  document: {
    documentElement: { addEventListener: noop, removeEventListener: noop, dataset: {}, setAttribute: noop, removeAttribute: noop, getAttribute: () => null, style: { setProperty: noop, removeProperty: noop } },
    addEventListener: noop,
    removeEventListener: noop,
    getElementsByClassName: () => [],
    hidden: false,
    visibilityState: "visible",
  },
});

createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { PedidoPermiso } = await import("../src/hilo/Lider.tsx");

const MOTIVO = "Esto cambia ~/.claude/settings.json: es parte de los ajustes que limitan al agente. Decí que sí sólo si se lo pediste.";
const pedido = (mas: object) =>
  parsearLinea(JSON.stringify({ type: "control_request", request_id: "a", request: { subtype: "can_use_tool", tool_name: "Bash", tool_use_id: "t", input: { command: "cd /tmp\nmv s.json ~/.claude/settings.json", description: "Ordena un archivo" }, description: "Ordena un archivo", ...mas } }))[0] as unknown as Pedido;
const html = (p: Pedido) => renderToStaticMarkup(h(PedidoPermiso, { sid: "s", p }));

test("con el motivo de un hook: el motivo, el comando entero y no cómo lo describe el modelo", () => {
  cambiarIdioma("es");
  const v = html(pedido({ decision_reason: MOTIVO, decision_reason_type: "hook" }));
  assert.ok(v.includes(MOTIVO), v);
  assert.match(v, /cd \/tmp mv s\.json ~\/\.claude\/settings\.json/);
  assert.doesNotMatch(v, /Ordena un archivo/);
  const id = /<p id="([^"]+)" class="pide-motivo">/.exec(v)?.[1];
  assert.ok(id && v.includes(`aria-describedby="${id}"`), "el botón lo nombra para un lector de pantalla");
  const largo = pedido({ input: { command: "x".repeat(5000) }, decision_reason: MOTIVO, decision_reason_type: "hook" });
  assert.match(largo.detalle ?? "", /x…$/, "uno cortado lo dice");
});

test("sin motivo de un hook, la tarjeta de siempre", () => {
  for (const mas of [{}, { decision_reason: "This command requires approval", decision_reason_type: "other" }]) {
    const v = html(pedido(mas));
    assert.match(v, /Ordena un archivo/);
    assert.doesNotMatch(v, /pide-motivo|requires approval|aria-describedby/);
  }
});
