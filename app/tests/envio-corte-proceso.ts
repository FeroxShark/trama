// Una «aplicación de la PC» de un solo uso para tests/envio-corte.test.ts: arma el núcleo, pide `lider:nuevo` con lo que llega en argv,
// escribe el sid y termina. Dos corridas seguidas son un reinicio entre los dos pedidos.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
nucleo.armarNucleo();
const sid = (await nucleo.llamarRemoto("lider:nuevo", [JSON.parse(process.argv[2])], "prueba", "127.0.0.1", { local: true })) as string;
const { esperarHasta } = await import("./esperar.ts");
if (lider.procDe(sid)) await esperarHasta(() => lider.procDe(sid)?.ocupado === false, { tope: 15_000 });
await lider.cerrarTodos(true);
process.stdout.write(`\nSID ${sid}\n`, () => process.exit(0));
