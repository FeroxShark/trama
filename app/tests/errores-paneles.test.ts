// Los errores de `pa` en una frase simple y el aviso de "Copiado". Los imports de src/ van sin
// extensión (los resuelve Vite): acá un hook les busca el `.ts`. `document` y `window` van antes
// del import (copiar.ts los toca sólo al llamarlo, pero modo.ts lee `location` al cargar).
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && !path.extname(spec) && ctx.parentURL?.includes("/src/")) {
      const base = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec);
      for (const f of [base + ".ts", base + ".tsx", path.join(base, "index.ts")])
        if (existsSync(f)) return next(path.relative(path.dirname(fileURLToPath(ctx.parentURL)), f).replace(/\\/g, "/").replace(/^(?!\.)/, "./"), ctx);
    }
    return next(spec, ctx);
  },
});

Object.assign(globalThis, { location: { search: "" } });
const { es } = await import("../src/i18n/es.ts");
const { cambiarIdioma, fraseConocida, fraseError, textoError } = await import("../src/i18n/index.ts");
const { errorCorto } = await import("../src/barra/arbol.ts");
const { avisarCopia, copiarConAviso } = await import("../src/copiar.ts");

cambiarIdioma("es");

test("cada código de salida de pa conocido dice su frase, sin mirar el texto", () => {
  const casos: [number, keyof typeof es][] = [
    [75, "error.ocupado"],
    [76, "error.limite"],
    [78, "error.sinResultado"],
    [79, "error.sucio"],
    [80, "error.conflicto"],
    [86, "error.sinGuardar"],
    [87, "error.noArranca"],
    [92, "error.vivo"],
  ];
  for (const [rc, clave] of casos) assert.equal(fraseError("algo raro que no se reconoce", rc), es[clave], String(rc));
});

test("sin código, la frase sale de lo que dijo pa", () => {
  assert.equal(fraseConocida("pa: tope global de workers alcanzado"), es["error.ocupado"]);
  assert.equal(fraseConocida("Reached your usage limit"), es["error.limite"]);
  assert.equal(fraseConocida("Commitealos, movelos o tiralos"), es["error.sucio"]);
  assert.equal(fraseConocida("el worker sigue viva (corriendo o en cola)"), es["error.vivo"]);
});

test("integrar una rama con trabajo sin guardar: la frase sale de las dos últimas líneas, en los dos casos", () => {
  const suelto = "pa: NO integro: la corrida 1 dejó trabajo SIN COMMITEAR en su worktree (/x): a.ts ·     Cerrala con: pa 'demo' --seguir --id 1 'commiteá lo que hiciste y reportá'  (o tirala: --descartar 1).";
  const parche = "    Que lo sume el worker: pa demo --seguir --id 1 'lo que no commiteaste quedó en /x/p.patch: sumá lo que falte, commitealo y reportá' ·     Si ya está o no hace falta: pa demo --no-integrar 1 --sacar   (y volvé a correr --integrar).";
  for (const d of [suelto, parche]) assert.equal(fraseError(d), es["error.sinGuardar"]);
});

test("cada freno de integrar tiene su frase, con lo que de verdad dice pa (las dos últimas líneas)", () => {
  const casos: [string, keyof typeof es][] = [
    ["    b.txt ·     Commitealos, movelos o tiralos, y volvé a correr --integrar. No fuerzo nada.", "error.sucio"],
    ["pa: NO integro: en la carpeta de 'demo' hay un revert a medias, y seguir podría borrar lo que ya se resolvió. No toqué nada. ·     Elegí una y volvé a correr esto: git -C '/x' revert --continue lo termina; git -C '/x' revert --quit sólo se olvida de lo que faltaba.", "error.aMedias"],
    ["pa: NO revierto: la carpeta de 'demo' no está en ninguna rama (HEAD suelto): los commits quedarían sin rama y se perderían. No toqué nada. ·     Volvé a la rama principal", "error.sinRama"],
    ["pa: NO integro: no pude poner r encima de main, y no es un choque entre cambios. La rama quedó como estaba. ·     git dijo: error: gpg failed to sign the data", "error.gitNoPudo"],
    ["pa: NO integro: la corrida 1 dejó un rebase a medias en su worktree (/x) y no lo cancelo: puede tener trabajo. ·     Cerrala con: pa 'demo' --seguir --id 1 'terminá el rebase que quedó a medias, commiteá y reportá'  (o tirala: --descartar 1).", "error.sinGuardar"],
    ["pa: guardé 'dist' de demo en /x, pero no la pude sacar del puesto (EBUSY). No arranco encima: sacala a mano. · pa: NO corro en el tree principal ni sobre ese trabajo sin guardar.", "error.noArranca"],
    ["    b.txt ·     Commitealos, o dejá de tenerlos sumados sin perder los cambios (git -C '/x' restore --staged .), y volvé a correr --revertir. No toqué nada.", "error.sumados"],
    ["pa: el revert de 1 quedó por la mitad: no lo cancelo porque se borraría lo que se sumó con git add mientras corría: a.md ·     Dejá de tenerlo sumado, sin perderlo (git -C '/x' restore --staged -- 'a.md'), cancelá el revert (git -C '/x' revert --abort) y volvé a correr --revertir.", "error.revertMitad"],
    ["pa: el revert de 1 falló y no lo pude cancelar: puede haber quedado por la mitad. main estaba en abc1234. ·     Mirá qué quedó (git -C '/x' status) antes de seguir. git dijo: error", "error.revertMitad"],
    ["pa: NO revierto: git se negó a hacer el revert de 1. main quedó como estaba. ·     git dijo: error: gpg failed to sign the data", "error.gitNoPudo"],
    ["pa: NO integro: poner r encima de main pisaría archivos SIN COMMITEAR que están en su worktree (/x): datos/local.db ·     Movelos o borralos de ahí, y volvé a correr --integrar. No toqué nada.", "error.noArranca"],
  ];
  for (const [d, clave] of casos) {
    assert.equal(fraseError(d), es[clave], d);
    assert.equal(errorCorto(d), es[clave], d);
  }
});

test("si pa salió con 1 y no dijo nada, la frase dice qué hacer", () => {
  assert.equal(fraseError("pa --integrar: salió con 1", 1), es["error.sinMotivo"]);
  assert.equal(fraseError("pa --integrar: exited with 1", 1), es["error.sinMotivo"]);
});

test("las frases de un choque dicen qué hacer, sin palabras de git", () => {
  for (const k of ["error.sucio", "error.conflicto", "error.sinGuardar", "error.noArranca", "error.sinMotivo", "error.aMedias", "error.sinRama", "error.gitNoPudo", "error.sumados", "error.revertMitad"] as const) {
    assert.doesNotMatch(es[k], /commit|tree|rebase|HEAD|worktree/i, k);
    assert.match(es[k], /[Pp]edi|[Tt]ocá|[Pp]robá/, k);
  }
});

test("sin conexión, por red: ECONNREFUSED, fetch failed…", () => {
  for (const s of ["connect ECONNREFUSED 127.0.0.1:1", "fetch failed", "getaddrinfo ENOTFOUND api.x", "Sin conexión"])
    assert.equal(fraseError(s), es["error.sinConexion"], s);
});

test("lo desconocido queda crudo, y un código que no es de los conocidos no inventa nada", () => {
  assert.equal(fraseError("boom: algo nunca visto", 1), "boom: algo nunca visto");
  assert.equal(fraseConocida("boom", 1), null);
  assert.equal(fraseConocida(null), null);
  assert.equal(textoError("boom"), "boom");
});

test("errorCorto: el corto de la fila gana; el resto, frase o crudo", () => {
  assert.equal(errorCorto("zzz nunca visto"), "zzz nunca visto");
  assert.equal(errorCorto("fetch failed"), es["error.sinConexion"]);
});

// --- El aviso de Copiado, con un document de mentira ---

type Div = { className: string; textContent: string; dataset: Record<string, string>; attrs: Set<string>; isConnected: boolean; offsetWidth: number } & Record<string, unknown>;
function documentoFalso() {
  const creados: Div[] = [];
  const doc = {
    body: { appendChild: (el: Div) => ((el.isConnected = true), creados.push(el)) },
    querySelector: () => null,
    createElement: () => {
      const attrs = new Set<string>();
      const el: Div = {
        className: "",
        textContent: "",
        dataset: {},
        attrs,
        isConnected: false,
        offsetWidth: 0,
        style: { removeProperty() {} },
        setAttribute: (k: string) => attrs.add(k),
        removeAttribute: (k: string) => attrs.delete(k),
        // Lo que dice un elemento es lo que dicen sus hijos, como en el navegador.
        append: (...n: Div[]) => void (el.textContent += n.map((x) => x.textContent).join("")),
        replaceChildren: (...n: Div[]) => void (el.textContent = n.map((x) => x.textContent).join("")),
      };
      return el;
    },
  };
  return { doc, creados };
}

test("copiarConAviso dice Copiado cuando copia y avisa cuando no pudo; un solo elemento", async () => {
  const { doc, creados } = documentoFalso();
  let copiado = "";
  Object.assign(globalThis, {
    document: doc,
    window: { isSecureContext: true, setTimeout: (f: () => void) => (void f, 0) },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { clipboard: { writeText: async (s: string) => void (copiado = s) } } });
  assert.equal(await copiarConAviso("abc"), true);
  assert.equal(copiado, "abc");
  assert.equal(creados.length, 1);
  assert.equal(creados[0].textContent, es["codigo.copiado"]);
  assert.equal(creados[0].dataset.ok, "");

  // Sin portapapeles y sin execCommand: no se pudo, y lo dice en vez de callar.
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: {} });
  (doc as Record<string, unknown>).execCommand = () => false;
  doc.body.appendChild = () => 0; // el campo escondido del camino viejo no cuenta como cartel
  const crear = doc.createElement;
  (doc as Record<string, unknown>).createElement = (que: string) => (que === "textarea" ? { style: {}, setAttribute() {}, focus() {}, setSelectionRange() {}, remove() {} } : crear());
  assert.equal(await copiarConAviso("abc"), false);
  assert.equal(creados.length, 1, "reusa el mismo cartel");
  assert.equal(creados[0].textContent, es["codigo.noCopio"]);
  assert.equal(creados[0].dataset.ok, "no");
  avisarCopia(true);
  assert.equal(creados[0].dataset.ok, "");
});
