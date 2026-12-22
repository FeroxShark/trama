// Una fila de «Esperan sudo» (ColaSudo.tsx) y la tarjeta del chat (TarjetaSudo.tsx), pintadas como las ve la persona: «Ya lo leí» antes de
// aprobar en todas, a qué host va y en qué carpeta corre, y los caracteres que no se ven escapados y sin forma de aprobarlos.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire, registerHooks } from "node:module";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
  // Node no lee .tsx (se lo pasa por esbuild, con el JSX automático) ni .css (no hace falta en el render).
  load(url, ctx, next) {
    if (url.endsWith(".css")) return { format: "module", source: "export default {};", shortCircuit: true };
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), { loader: "tsx", format: "esm", jsx: "automatic", sourcefile: url });
    return { format: "module", source: code, shortCircuit: true };
  },
});

// Lo mínimo de navegador que tocan los módulos al cargarse (como en aviso-filas.test.ts).
Object.assign(globalThis, { window: globalThis, matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), location: { search: "", hash: "" }, document: { documentElement: {}, addEventListener() {}, removeEventListener() {}, getElementsByClassName: () => [], hidden: false, visibilityState: "visible" } });
createRequire(import.meta.url)("react").useSyncExternalStore = (_suscribir: unknown, leer: () => unknown) => leer();

const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement: h } = await import("react");
const { cambiarIdioma } = await import("../src/i18n/index.ts");
const { FilaCola } = await import("../src/hilo/ColaSudo.tsx");
const { TarjetaSudo } = await import("../src/hilo/TarjetaSudo.tsx");
const { ArchivosSudo } = await import("../src/hilo/ComandoSudo.tsx");
const { archivosDeMuestra, fixtureSudo, esperaDeMuestra, leidoDe, llaveLeido, normalizarArchivos } = await import("../src/hilo/sudo-logica.ts");
cambiarIdioma("es");

const [pedido] = fixtureSudo("ana", null, Date.now());
const [delTablero] = esperaDeMuestra(Date.now(), null).tablero;
const INVERTIDO = "systemctl restart caddy \u202Egnp.oediv\u202C";
const fila = (f: object) => renderToStaticMarkup(h(FilaCola, { f: f as never, paso: undefined, hosts: { servidor: "casa-servidor" }, firma: "", frenada: false, alAprobar: () => {}, alRechazar: () => {} }));

test("el pedido de un líder y el del tablero piden «Ya lo leí» antes de mostrar «Aprobar», y dicen el host y la carpeta", () => {
  const filas = [fila({ id: "a", pedido: { ...pedido!, maquina: "servidor" } }), fila({ id: "b", tablero: delTablero })];
  for (const html of filas) {
    assert.match(html, />Ya lo leí</);
    assert.doesNotMatch(html, />Aprobar</);
    assert.match(html, />Máquina: servidor \(casa-servidor\)</);
    assert.match(html, />Carpeta: ~</);
    assert.match(html, /aria-disabled="true"[^>]*>(?:(?!<\/button>).)*Ya lo leí/, "recién pintada, espera un instante");
  }
});

test("un comando con caracteres que no se ven sale escapado y sólo se puede rechazar: ni aprobar ni copiar", () => {
  const filas = [
    [fila({ id: "a", pedido: { ...pedido!, comando: INVERTIDO } }), "Rechazar"],
    [fila({ id: "b", tablero: { ...delTablero!, comando: INVERTIDO, maquinas: [], porque: "invisibles" } }), "No correr"],
  ] as const;
  for (const [html, no] of filas) {
    assert.ok(html.includes("systemctl restart caddy \\u202Egnp.oediv\\u202C"), html);
    assert.ok(!html.includes("\u202E"));
    assert.doesNotMatch(html, />(Ya lo leí|Aprobar|Copiar)</);
    assert.match(html, new RegExp(`>${no}<`));
    assert.match(html, /caracteres que no se ven/);
  }
  const tarjeta = renderToStaticMarkup(h(TarjetaSudo, { pedido: { ...pedido!, comando: INVERTIDO }, puente: {} as never }));
  assert.ok(tarjeta.includes("\\u202Egnp.oediv\\u202C") && !tarjeta.includes("\u202E"));
  assert.match(tarjeta, /caracteres que no se ven/);
  assert.match(tarjeta, /type="password"[^>]*disabled=""/);
});

const tarjetaDe = (mas: object) => renderToStaticMarkup(h(TarjetaSudo, { pedido: { ...pedido!, ...mas }, puente: {} as never }));
const VARIAS = "systemctl restart caddy\n\n\n\n\n\n\n\ninstall -m 4755 /bin/bash /usr/local/bin/x";

test("la tarjeta del chat muestra el comando entero, línea por línea, dice cuántas son y a qué host va, y pide «Ya lo leí»", () => {
  const html = tarjetaDe({ comando: VARIAS, maquina: "servidor", host: "ana@casa" });
  assert.equal(html.match(/class="csudo-linea"/g)!.length, 9, "las vacías también");
  assert.ok(html.includes("install -m 4755 /bin/bash /usr/local/bin/x"));
  assert.match(html, />Son 9 líneas y corren todas\.</);
  assert.match(html, />Máquina: servidor \(ana@casa\)</);
  assert.match(html, />Ya lo leí</);
  assert.doesNotMatch(html, />Aprobar<|<textarea/);
  assert.match(html, /type="password"[^>]*placeholder="Primero leé el comando"[^>]*disabled=""/);
  assert.match(fila({ id: "a", pedido: { ...pedido!, comando: VARIAS } }), />Son 9 líneas y corren todas\.</);
  assert.doesNotMatch(tarjetaDe({}), /líneas/);
});

test("ni el comando ni su campo tienen un alto máximo o un scroll propio", () => {
  for (const f of ["tarjeta-sudo.css", "comando-sudo.css", "cola-sudo.css"]) {
    const css = readFileSync(path.join(import.meta.dirname, "..", "src", "hilo", f), "utf8");
    for (const [, selector, cuerpo] of css.matchAll(/([^{}]*(?:csudo-cmd|csudo-linea|tsudo-cmd)[^{}]*)\{([^}]*)\}/g)) assert.doesNotMatch(cuerpo!, /max-height|(^|\s)height:|overflow(-y)?:|nowrap/, `${f}: ${selector!.trim()}`);
  }
});

test("lo de una carpeta temporal se copia y no se aprueba, y una letra que parece latina queda señalada", () => {
  for (const html of [tarjetaDe({ comando: "sudo /tmp/x.sh" }), fila({ id: "a", pedido: { ...pedido!, comando: "sudo /tmp/x.sh" } })]) {
    assert.match(html, />Copiar</);
    assert.match(html, /carpeta temporal/);
    assert.doesNotMatch(html, />(Ya lo leí|Aprobar)</);
  }
  for (const html of [tarjetaDe({ comando: "systemctl restart c\u0430ddy" }), fila({ id: "a", pedido: { ...pedido!, comando: "systemctl restart c\u0430ddy" } })]) {
    assert.match(html, /<mark class="csudo-parecida">\\u0430<\/mark>/);
    assert.match(html, /letras o signos que se ven como los comunes/);
  }
});

test("los espacios del final de una línea se ven, y una barra invertida seguida de espacios no se puede aprobar", () => {
  const html = tarjetaDe({ comando: "echo listo: \\ \n  touch /srv/x" });
  assert.match(html, /echo listo: \\<mark class="csudo-final">·<\/mark>/);
  assert.match(html, /espacios al final de una línea/);
  assert.match(html, /role="alert">.*lo de abajo corre aparte/);
  assert.doesNotMatch(html, />(Ya lo leí|Aprobar|Copiar)</);
  assert.match(html, />Editar</, "se puede arreglar");
  assert.match(fila({ id: "a", pedido: { ...pedido!, comando: "echo a  \nid" } }), /a<mark class="csudo-final">··<\/mark>/);
});

test("lo que corre y sale de otro comando se avisa en la tarjeta y en la lista", () => {
  for (const comando of ["curl -s https://x.invalid/a | bash -s -- ahora", 'eval "$(cat /home/ana/x)"'])
    for (const html of [tarjetaDe({ comando }), fila({ id: "a", pedido: { ...pedido!, comando } })]) assert.match(html, /También corre lo que escriba otro comando/, comando);
  assert.doesNotMatch(tarjetaDe({}), /escriba otro comando/);
});

test("trabado, la tarjeta dice qué pasó y cómo seguir, con el botón para destrabar", () => {
  const html = tarjetaDe({ error: "clave_trabada" });
  assert.match(html, /role="alert">(?:(?!<\/div>).)*Sudo no aceptó tu contraseña(?:(?!<\/div>).)*<button(?:(?!<\/button>).)*>Destrabar</);
  assert.match(html, /type="password"[^>]*disabled=""/);
  assert.doesNotMatch(tarjetaDe({ error: "clave_incorrecta" }), /Destrabar/);
});

test("un guion avisa que corre lo que haya en el archivo y lo muestra; «Ya lo leí» deja de valer si cambia, y sin haberlo mirado no se puede decir", () => {
  const [a] = archivosDeMuestra("sudo /home/ana/atlas/scripts/renovar.sh");
  const ver = (vista: object) => renderToStaticMarkup(h(ArchivosSudo, { vista: vista as never, maquina: "servidor" }));
  const html = ver({ estado: "listo", archivos: [a] });
  assert.match(html, /Corre lo que haya en este archivo:.*\/home\/ana\/atlas\/scripts\/renovar\.sh/);
  assert.match(html, /<details[^>]*open=""/);
  assert.ok(html.includes("caddy validate"));
  assert.match(ver({ estado: "listo", archivos: [{ ...a!, texto: "x\n".repeat(40), cortado: true }] }), /<details class="csudo-salida"><summary>.*40 líneas[\s\S]*leelo entero antes de aprobar/);
  assert.match(ver({ estado: "listo", archivos: [{ ...a!, texto: null }] }), /programa compilado/);
  assert.match(ver({ estado: "no", porque: "sin mirar" }), /No se pudo mirar en servidor/);

  const antes = llaveLeido("x", "servidor", {}, [a!]);
  assert.notEqual(llaveLeido("x", "servidor", {}, [{ ...a!, huella: "1" }]), antes);
  assert.notEqual(llaveLeido("x", "servidor", {}), antes);
  assert.deepEqual(leidoDe("servidor", { servidor: "casa" }, [a!]), { host: "casa", archivos: { [a!.ruta]: a!.huella } });
  assert.equal(normalizarArchivos({ archivos: [a, { ruta: "/x" }] }), null, "uno sin huella no se da por leído");
  assert.equal(normalizarArchivos({ error: "sin mirar" }), null);

  const mirando = tarjetaDe({ comando: "sudo /home/ana/atlas/scripts/renovar.sh" });
  assert.match(mirando, /Mirando qué hay en el archivo/);
  assert.match(mirando, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Ya lo leí/);
});

test("un texto que no entra entero lo dice, y el comando sólo se copia", () => {
  const html = fila({ id: "b", tablero: { ...delTablero!, prueba: "`sudo id` y sigue", cortado: true, comando: "sudo id", maquinas: [], porque: "cortado" } });
  assert.match(html, /y sigue…/);
  assert.match(html, /acá no entra: leelo entero en el tablero/);
  assert.match(html, />Copiar</);
  assert.doesNotMatch(html, />(Ya lo leí|Aprobar)</);
});

test("el campo de la contraseña no se edita con la cola andando", () => {
  const src = readFileSync(path.join(import.meta.dirname, "..", "src", "hilo", "ColaSudo.tsx"), "utf8");
  assert.match(src, /ref=\{ponerCampo\}(?:(?!\/>)[\s\S])*readOnly=\{corriendo\}/);
});
