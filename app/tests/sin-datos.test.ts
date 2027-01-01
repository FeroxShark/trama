// Lo que instala cualquiera no lleva direcciones de nadie ni rastreadores: se recorre lo que se distribuye y falla si aparece una IP
// privada o de Tailscale, un nombre `*.ts.net`, un servicio de rastreo, o un host que no esté en PERMITIDOS dentro de un archivo que hace
// pedidos de red. Es texto, no ejecución: un host armado por partes, o escrito en un archivo que no hace pedidos, no lo ve (así los
// enlaces de ayuda no molestan).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const DISTRIBUIDO = ["app/electron", "app/src", "windows/src", "motor/bin", "motor/hooks", "motor/opencode", "motor/scripts", "app/package.json"];
const SALTEAR = /(^|\/)(node_modules|dist|dist-electron|__pycache__|tests?)(\/|$)|\.test\.\w+$|(^|\/)fixtures[^/]*\.ts$|\.(png|jpe?g|webp|gif|ico|woff2?|ttf|otf|mp[34]|webm|wasm|pyc)$/;

/** Direcciones de ejemplo, con su archivo: en cualquier otro lado, la misma dirección falla. */
const EJEMPLOS: Record<string, string[]> = {
  "app/src/datos/paneles.ts": ["100.64.0.10", "100.64.0.11", "100.64.0.12", "100.64.0.13", "100.64.0.14"], // las máquinas inventadas de la demo
  "app/src/paneles/AjustesEditar.tsx": ["192.168.0.7"], // lo que se «escribe» en la captura de un dato mal puesto
  "app/electron/desde-donde.ts": ["cola.ts.net"], // el ejemplo de un comentario
};

/** A quién le puede hablar un archivo que hace pedidos, y para qué. */
const PERMITIDOS: Record<string, string> = {
  "registry.npmjs.org": "qué versión de Codex es la última",
  "ollama.com": "el instalador oficial de Ollama, si la persona lo pide",
  "nodejs.org": "bajar Node al instalar en Linux",
  "antigravity.google": "el instalador oficial de agy, si la persona lo pide",
  "claude.ai": "el instalador oficial de Claude Code, si la persona lo pide",
  "opencode.ai": "el instalador y el servicio de OpenCode, con la cuenta de la persona",
  "github.com": "enlaces a proyectos y a las versiones de Trama",
  "lmstudio.ai": "enlace para bajar LM Studio",
  "integrate.api.nvidia.com": "los modelos de NVIDIA, con la clave de la persona",
  "build.nvidia.com": "enlace para sacar esa clave",
  "api.deepseek.com": "los modelos de DeepSeek, con la clave de la persona",
  "api.github.com": "la última versión de Trama y el buscador de skills",
  "raw.githubusercontent.com": "leer una skill del buscador",
  "registry.modelcontextprotocol.io": "el buscador de conectores (el registro oficial de MCP)",
  "www.npmjs.com": "enlace a la página de un conector",
  "pypi.org": "enlace a la página de un conector",
  "www.nuget.org": "enlace a la página de un conector",
  "artificialanalysis.ai": "la inteligencia medida de los modelos, para elegir cuál usar",
  "antigravity-cli-auto-updater-974169037036.us-central1.run.app": "qué versión de agy es la última (el servidor de Google que usa el propio agy)",
  "aur.archlinux.org": "qué versión de agy es la última en Arch",
};

const RASTREO = "sentry|posthog|mixpanel|amplitude|google-analytics|googletagmanager|segment|datadog|bugsnag|hotjar|fullstory|plausible|matomo|umami|rudderstack|heap-analytics";
const DEPENDENCIA_RASTREO = new RegExp(`^@?(${RASTREO}|analytics-node|ga-4)([-/.]|$)|/(${RASTREO})([-/.]|$)`, "i");
const HOST_RASTREO = new RegExp(`\\b(?:[\\w-]+\\.)*(?:${RASTREO}|datadoghq|clarity)\\.(?:io|com|net|org|dev|ms|eu|is)\\b`, "i");
const IMPORTA = /(?:from\s+|import\s+|import\(\s*|require\(\s*)["'](@?[\w./-]+)["']/g;
// Del lado de Node alcanza con nombrar `fetch` (muchos lo reciben inyectado). En la ventana, sólo una llamada: el resto son enlaces y datos de muestra.
const PIDE = /\bfetch\b|\bhttps?\.(?:request|get)\b|\bnet\.request\b|["'](?:node:)?https["']|\burlopen\(|\burllib\.request\b|\bcurl\s+-|\bnew WebSocket\(/;
const PIDE_VENTANA = /\bfetch\(|\bnew (?:WebSocket|EventSource|XMLHttpRequest)\(|\bsendBeacon\(/;

const octetos = (ip: string) => ip.split(".").map(Number);
function esPrivada(ip: string): boolean {
  const [a, b, ...r] = octetos(ip);
  if ([a, b, ...r].some((n) => n > 255)) return false;
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127);
}
/** Un nombre sin punto (`localhost`, el `motor` de un socket) o el propio equipo no sale a ningún lado. */
const esLocal = (host: string) => !host.includes(".") || /^127\./.test(host) || host === "0.0.0.0" || /(^|\.)(example(\.(com|org|net))?|invalid|test)$/.test(host);

/** Lo que no debería estar en ese archivo, una línea por cosa. Puro. */
function problemas(archivo: string, texto: string): string[] {
  const mal: string[] = [];
  const ejemplos = EJEMPLOS[archivo] ?? [];
  texto.split("\n").forEach((linea, i) => {
    const en = `${archivo}:${i + 1}`;
    // Una red entera (`10.0.0.0/8`) es una regla, no una dirección de alguien.
    for (const m of linea.matchAll(/(?<![\d.])(\d{1,3}(?:\.\d{1,3}){3})(?![\d.]*\d)(\/\d+)?/g))
      if (!m[2] && esPrivada(m[1]) && !ejemplos.includes(m[1])) mal.push(`${en}: la dirección ${m[1]}`);
    for (const m of linea.matchAll(/[\w-]+\.ts\.net\b/gi)) if (!ejemplos.includes(m[0])) mal.push(`${en}: el nombre ${m[0]}`);
    const rastreador = HOST_RASTREO.exec(linea)?.[0] ?? [...linea.matchAll(IMPORTA)].map((m) => m[1]).find((d) => DEPENDENCIA_RASTREO.test(d));
    if (rastreador) mal.push(`${en}: rastreo, ${rastreador}`);
  });
  if ((archivo.startsWith("app/src/") ? PIDE_VENTANA : PIDE).test(texto)) {
    for (const m of texto.matchAll(/\b(?:https?|wss?):\/\/(?:[^\s/"'`@]*@)?([a-z0-9][a-z0-9.-]*[a-z0-9])/gi)) {
      const host = m[1].toLowerCase();
      if (!esLocal(host) && !Object.hasOwn(PERMITIDOS, host)) mal.push(`${archivo}: le habla a ${host}, que no está en PERMITIDOS`);
    }
  }
  return mal;
}

function archivos(rel: string): string[] {
  if (SALTEAR.test(rel)) return [];
  if (!statSync(path.join(RAIZ, rel)).isDirectory()) return [rel];
  return readdirSync(path.join(RAIZ, rel)).flatMap((n) => archivos(`${rel}/${n}`));
}

test("lo que se distribuye no tiene direcciones de nadie, rastreadores ni hosts sin explicar", () => {
  const lista = DISTRIBUIDO.flatMap(archivos);
  // Si una carpeta cambia de lugar, que no pase por no haber mirado nada.
  for (const d of DISTRIBUIDO) assert.ok(lista.some((a) => a.startsWith(d)), `no hay nada en ${d}`);
  assert.deepEqual(lista.flatMap((a) => problemas(a, readFileSync(path.join(RAIZ, a), "utf8"))), []);
});

test("ninguna dependencia es de rastreo, tampoco las que traen las otras", () => {
  const nombres = ["app", "windows"].flatMap((c) => {
    const lock = JSON.parse(readFileSync(path.join(RAIZ, c, "package-lock.json"), "utf8")) as { packages: Record<string, unknown> };
    const pkg = JSON.parse(readFileSync(path.join(RAIZ, c, "package.json"), "utf8")) as Record<string, Record<string, string> | undefined>;
    return [...Object.keys(lock.packages).map((r) => r.split("node_modules/").at(-1)!), ...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
  });
  assert.ok(nombres.length > 50);
  assert.deepEqual(nombres.filter((n) => DEPENDENCIA_RASTREO.test(n)), []);
});

test("la guardia ve lo que tiene que ver", () => {
  const ve = (texto: string, archivo = "app/electron/x.ts") => problemas(archivo, texto).length;
  const ip = [100, 112, 9, 9].join("."); // armada por partes: acá tampoco va una de verdad
  assert.equal(ve(`const p = env.PANEL || "http://${ip}:8787";`), 1);
  assert.equal(ve(`PANEL = "http://${ip}:8787"`, "motor/bin/tablero"), 1);
  for (const x of ["10.1.2.3", "192.168.1.20", "172.20.0.5", "100.64.0.10"]) assert.equal(ve(`"${x}"`), 1, x);
  assert.equal(ve(`"mi-pc.tail99.ts.net"`), 1);
  assert.equal(ve(`import * as S from "@sentry/electron";`), 1);
  assert.equal(ve(`const u = "https://us.i.posthog.com/batch";`), 1);
  assert.equal(ve(`await fetch("https://otro-lado.dev/x")`), 1);
  assert.equal(ve(`await fetch(panel)\nconst panel = "http://panel.de-alguien.net:8787";`), 1);
  // Y lo que no es un problema.
  for (const x of ["127.0.0.1", "10.0.22631", "100.64.0.0/10", "1.100.64.0.1", "100.128.0.1", "8.8.8.8"]) assert.equal(ve(`"${x}"`), 0, x);
  assert.equal(ve(`<a href="https://ayuda.de-alguien.com/">ver</a>`), 0);
  assert.equal(ve(`await fetch("http://127.0.0.1:11434/api/tags"); fetch("http://localhost/x"); fetch("https://registry.npmjs.org/x")`), 0);
});
