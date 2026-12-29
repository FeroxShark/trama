// Los créditos de Claude: lo que la pantalla promete, cambiar la clave y empezar de nuevo una cuenta perdida. Sin clave real.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { transformSync } from "esbuild";
import { archivoLibro, leerLibro, marcaLibro } from "../electron/cli/pa/creditos-claude.ts";
import { creditosDe } from "../src/datos/fixtures-creditos.ts";
import { conectarCreditos, empezarCuentaCreditos, ponerModoCreditos } from "../electron/creditos-claude-ajustes.ts";
import { en } from "../src/i18n/en.ts";
import { es } from "../src/i18n/es.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function caso() {
  const casa = carpetaTemporal("trama-creditos-revision-");
  const env = { HOME: casa, USERPROFILE: casa, XDG_CONFIG_HOME: path.join(casa, ".config"), LOCALAPPDATA: path.join(casa, "local"), TRAMA_CLAVES: path.join(casa, "claves.env") };
  Object.assign(process.env, env);
  return { env, home: casa, plat: process.platform === "win32" ? ("win32" as const) : ("linux" as const), state: path.join(casa, "estado"), io: { out: () => {}, err: () => {} } };
}
const modo = async (): Promise<string> => {
  const f = (await import("../electron/modelos-config.ts")).rutaModelos();
  return existsSync(f) ? (JSON.parse(readFileSync(f, "utf8")).creditosClaude ?? "nunca") : "nunca";
};

test("la letra chica no promete de más: es un freno de Trama, y cada computadora cuenta lo suyo", () => {
  assert.match(es["cr.margen"], /freno de Trama.*saldo/);
  assert.doesNotMatch(es["cr.margen"], /para no pasarse/);
  assert.match(es["cr.chica"], /dos computadoras/);
  assert.match(en["cr.margen"], /brake.*balance/);
  assert.match(en["cr.chica"], /two computers/);
});

test("conectar no prende el gasto; cambiar una clave que ya estaba conserva lo elegido", async () => {
  const x = caso();
  await conectarCreditos(x, "sk-ant-api03-clave-de-mentira-numero-uno");
  assert.equal(await modo(), "nunca");
  await ponerModoCreditos(x, "siempre");
  await conectarCreditos(x, "sk-ant-api03-clave-de-mentira-numero-dos");
  assert.equal(await modo(), "siempre");
});

test("con la anotación del gasto rota se puede empezar de nuevo y queda apagado; con la sana no se toca", async () => {
  const x = caso();
  await conectarCreditos(x, "sk-ant-api03-clave-de-mentira-numero-uno");
  await ponerModoCreditos(x, "siempre");
  mkdirSync(x.state, { recursive: true });
  const sana = JSON.stringify({ cargos: [{ usd: 40, t: Date.now() }], reservas: {} });
  writeFileSync(archivoLibro(x.state), sana);
  await empezarCuentaCreditos(x);
  assert.equal(readFileSync(archivoLibro(x.state), "utf8"), sana);
  assert.equal(await modo(), "siempre");
  writeFileSync(archivoLibro(x.state), "{roto");
  writeFileSync(marcaLibro(x.state), "");
  assert.equal(leerLibro(x.state), null);
  await empezarCuentaCreditos(x);
  assert.deepEqual(leerLibro(x.state), { cargos: [], reservas: {} });
  assert.equal(await modo(), "nunca");
});

// La pantalla sin ventana: React se reemplaza por uno de mentira para llamar al componente, tocar el botón y volver a dibujarlo.
const celdas: unknown[] = [];
let celda = 0;
(globalThis as Record<string, unknown>).__reactDeMentira = {
  useState: (inicial: unknown) => {
    const i = celda++;
    if (!(i in celdas)) celdas[i] = inicial;
    return [celdas[i], (v: unknown) => (celdas[i] = v)];
  },
};

test("si «empezar de nuevo» falla, la pantalla dice por qué", async () => {
  registerHooks({
    resolve(spec, ctx, next) {
      if (spec === "react" && ctx.parentURL?.endsWith("/AjustesCreditos.tsx")) return { url: "data:text/javascript,const r = globalThis.__reactDeMentira; export const useState = r.useState, useEffect = 0, useId = 0, useRef = 0;", shortCircuit: true };
      if (spec.startsWith(".") && !/\.(tsx?|m?js|json|css|svg|png|webp)$/.test(spec) && ctx.parentURL?.includes("/src/")) {
        const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
        for (const f of [`${base}.ts`, `${base}.tsx`, path.join(base, "index.ts")]) if (existsSync(f)) return next(pathToFileURL(f).href, ctx);
      }
      return next(spec, ctx);
    },
    load(url, ctx, next) {
      if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
      if (/\.(svg|png|webp)$/.test(url)) return { format: "module", source: 'export default "";', shortCircuit: true };
      if (!url.endsWith(".tsx")) return next(url, ctx);
      const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
      return { format: "module", source: code, shortCircuit: true };
    },
  });
  const nada = () => {};
  const consulta = () => ({ matches: false, addEventListener: nada, removeEventListener: nada });
  Object.assign(globalThis, {
    location: { search: "?fixtures=0", hash: "" },
    window: { hilos: {}, addEventListener: nada, removeEventListener: nada, matchMedia: consulta },
    matchMedia: consulta,
    document: { getElementsByClassName: () => [], querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener: nada, removeEventListener: nada, visibilityState: "visible", documentElement: { dataset: {}, style: {} } },
  });
  const { cambiarIdioma } = await import("../src/i18n/index.ts");
  cambiarIdioma("es");
  const { fuentePaneles } = await import("../src/datos/paneles.ts");
  const { Problema } = await import("../src/paneles/AjustesCreditos.tsx");
  const { textoT } = await import("../electron/errores.ts");
  fuentePaneles.reiniciarCreditos = () => Promise.reject(new Error(textoT("main.creditosNoEmpece")));

  type Nodo = { props?: { children?: unknown; role?: string; onClick?: () => void } } | string | null | undefined | unknown[];
  const nodos = (n: Nodo): NonNullable<Exclude<Nodo, unknown[] | string>>[] =>
    Array.isArray(n) ? n.flatMap((x) => nodos(x as Nodo)) : n && typeof n === "object" && n.props ? [n, ...nodos(n.props.children as Nodo)] : [];
  const dibujar = () => {
    celda = 0;
    return nodos(Problema({ e: { ...creditosDe("cr-sincuenta") }, alGuardar: () => assert.fail("no se reinició") }) as Nodo);
  };
  const boton = dibujar().find((n) => n.props!.children === es["cr.reiniciar"]);
  boton!.props!.onClick!();
  await new Promise((r) => setImmediate(r));
  const alerta = dibujar().find((n) => n.props!.role === "alert");
  assert.ok(([alerta?.props?.children].flat() as unknown[]).includes(es["main.creditosNoEmpece"]), "no se ve el motivo");
});
