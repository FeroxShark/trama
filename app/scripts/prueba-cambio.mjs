#!/usr/bin/env node
// `npm run prueba:cambio`: corre sólo las pruebas de ventana (scripts/prueba-*.mjs) que toca el cambio contra main (HEAD~1 en main),
// de la más corta a la más larga y con la guardia. Qué mira cada una está en scripts/pruebas-ventana.json; el resto sale del grafo de
// imports. El juego completo es cosa del CI. No es una prueba: prueba-todas.mjs la saltea.
//   --listar       sólo dice cuáles y por qué
//   --sin-build    no compila antes (si ya compilaste lo que vas a probar)
//   --ci=<trabajo> [--parte=i/n]   lo que usa el CI: las del trabajo, repartidas en n partes parejas (no mira el diff ni compila)
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baseDeComparacion, cambiadosDesde, git, leerArchivos } from "./check-changed.mjs";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const I18N = /^src\/i18n\/(es|en)\.ts$/;
const CAPTURAS_UI = /^src\/.*\.(tsx?|css)$/;

export const leerConf = () => JSON.parse(readFileSync(path.join(APP, "scripts", "pruebas-ventana.json"), "utf8"));

/** Los estados de captura de src/modo.ts (los que acepta `prueba-cortados --estados`). */
export function leerCapturas() {
  const modo = readFileSync(path.join(APP, "src", "modo.ts"), "utf8");
  const bloque = /const CAPTURAS = \[([\s\S]*?)\] as const/.exec(modo)?.[1] ?? "";
  return [...bloque.matchAll(/^\s*"([a-z0-9-]+)",/gm)].map((m) => m[1]);
}

/** Las claves de i18n que cambió un diff de es.ts/en.ts; `dudas` si hay líneas que no se sabe de qué clave son. */
export function clavesDelDiff(diff) {
  const claves = new Set();
  let dudas = false;
  for (const l of diff.split("\n")) {
    if (!/^[+-]/.test(l) || /^(\+\+\+|---)/.test(l)) continue;
    const t = l.slice(1).trim();
    if (!t || t.startsWith("//")) continue;
    const m = /^"([\w.-]+)"\s*:\s*"(?:[^"\\]|\\.)*",?$/.exec(t);
    if (m) claves.add(m[1]);
    else dudas = true;
  }
  return { claves: [...claves], dudas };
}

/** Qué archivos de src/ y electron/ usan una clave: escrita entera o armada con plantilla (`estado.${x}`). */
export function quienUsa(clave, archivos) {
  const partes = clave.split(".");
  const formas = [`"${clave}"`, `'${clave}'`, `\`${clave}\``];
  for (let i = 1; i < partes.length; i++) formas.push(`\`${partes.slice(0, i).join(".")}.\${`);
  return archivos.filter((f) => /^(src|electron)\//.test(f.ruta) && !f.ruta.startsWith("src/i18n/") && formas.some((x) => f.texto.includes(x))).map((f) => f.ruta);
}

const SOLO_TIPOS = /\b(?:import|export)\s+type\s[^;"']*?from\s*["'][^"'\n]+["']/g;
const sinExt = (r) => r.replace(/\.(?:[cm]?[jt]s|tsx)$/, "").replace(/\/index$/, "");

/** Los imports que corren: un `import type` no arrastra nada a la app compilada. */
function importaDeVerdad(f) {
  const texto = f.texto.replace(SOLO_TIPOS, "");
  const specs = [...texto.matchAll(/["'](\.\.?\/[^"'\n]+)["']/g)].map((m) => sinExt(path.posix.join(path.posix.dirname(f.ruta), m[1])));
  return f.importa.filter((d) => specs.includes(sinExt(d)));
}

/** Lo que mira una prueba: sus entradas y todo lo que importan (sin seguir los del armazón (`sinSeguir`) ni los de `todo`). */
function alcance(nombre, conf, porRuta) {
  const entradas = [`scripts/prueba-${nombre}.mjs`, ...conf.pruebas[nombre].mira];
  const vistos = new Set();
  const cola = [...porRuta.keys()].filter((r) => entradas.some((x) => r.startsWith(x)));
  cola.forEach((r) => vistos.add(r));
  while (cola.length) {
    const r = cola.shift();
    if (conf.sinSeguir.includes(r) || conf.todo.includes(r)) continue;
    const f = porRuta.get(r);
    for (const d of f ? importaDeVerdad(f) : []) {
      if (vistos.has(d) || I18N.test(d)) continue;
      vistos.add(d);
      cola.push(d);
    }
  }
  return (r) => vistos.has(r) || entradas.some((x) => r.startsWith(x));
}

/** Qué correr.
 *  `cambiados`: rutas del repo (posix), o null si no se sabe contra qué comparar. `archivos`: los de `leerArchivos`.
 *  `diffI18n`: el diff (sin contexto) de es.ts y en.ts.
 *  Devuelve { pruebas: [nombre] de más corta a más larga, porQue: {nombre: [motivo]}, todo: [motivo],
 *             cortados: null | { estados: [..] } | { ci: motivo }, claves: [..] }. */
export function elegirVentana(cambiados, archivos, conf, { diffI18n = "", capturas = leerCapturas() } = {}) {
  const porRuta = new Map(archivos.map((f) => [f.ruta, f]));
  // `cortados` recorre todas las pantallas: se decide aparte.
  const nombres = Object.keys(conf.pruebas).filter((n) => n !== "cortados");
  const alcances = new Map(nombres.map((n) => [n, alcance(n, conf, porRuta)]));
  const mitad = nombres.length / 2;
  const porQue = {};
  const todo = [];
  const interfaz = new Set();
  const anotar = (n, motivo) => {
    porQue[n] ??= [];
    if (!porQue[n].includes(motivo)) porQue[n].push(motivo);
  };
  const quienes = (r) => nombres.filter((n) => alcances.get(n)(r));

  /** Un archivo de la app (ruta desde app/; `../motor/…` para el motor). `via`: por qué cuenta como cambiado. */
  const mirar = (r, via = r) => {
    const propia = /^scripts\/prueba-(.+)\.mjs$/.exec(r)?.[1];
    if (propia === "cambio") return;
    if (propia && conf.pruebas[propia] && propia !== "todas") {
      if (propia === "cortados") interfaz.add(r);
      else anotar(propia, `cambió ${r}`);
      return;
    }
    if (conf.todo.some((x) => (x.endsWith("/") ? r.startsWith(x) : r === x))) {
      todo.push(`${via} lo usa todo`);
      if (CAPTURAS_UI.test(r)) interfaz.add(r);
      return;
    }
    if (CAPTURAS_UI.test(r)) interfaz.add(r);
    let hits = quienes(r);
    // Una hoja de estilo que nadie importa desde lo anotado: valen las que miran algo de su carpeta.
    if (!hits.length && r.startsWith("src/") && r.endsWith(".css")) {
      const carpeta = `${path.posix.dirname(r)}/`;
      if (carpeta !== "src/") hits = nombres.filter((n) => conf.pruebas[n].mira.some((x) => x.startsWith(carpeta)));
    }
    if (hits.length > mitad) todo.push(`${via} lo usan ${hits.length} de ${nombres.length} pruebas`);
    else if (hits.length) hits.forEach((n) => anotar(n, via === r ? `mira ${r}` : via));
    else if (/^(src|electron|public)\//.test(r)) todo.push(`${via}: ninguna prueba lo anota en pruebas-ventana.json`);
  };

  if (cambiados === null) todo.push("no hay contra qué comparar (sin main ni HEAD~1)");
  let claves = [];
  let i18nVisto = false;
  for (const ruta of cambiados ?? []) {
    if (ruta.startsWith("motor/")) {
      mirar(`../${ruta}`);
      continue;
    }
    if (!ruta.startsWith("app/")) continue;
    const r = ruta.slice(4);
    if (r.startsWith("tests/") || r.endsWith(".md")) continue;
    if (!I18N.test(r)) {
      mirar(r);
      continue;
    }
    interfaz.add(r);
    if (i18nVisto) continue;
    i18nVisto = true;
    const d = clavesDelDiff(diffI18n);
    claves = d.claves;
    if (d.dudas || !d.claves.length) todo.push("cambiaron textos y no se sabe de qué clave");
    for (const clave of d.claves) {
      const usan = quienUsa(clave, archivos);
      if (!usan.length) todo.push(`texto «${clave}»: no se sabe quién lo usa`);
      for (const u of usan) mirar(u, `texto «${clave}» (${u})`);
    }
  }

  if (todo.length) for (const n of conf.corto) anotar(n, "juego corto (cambió algo que toca todo)");

  // Los textos cortados: acá sólo si todo lo que cambió de la interfaz dice qué estados mirar.
  let cortados = null;
  if (interfaz.size) {
    const estados = new Set();
    let sinRegla = null;
    for (const r of interfaz) {
      if (I18N.test(r)) continue;
      const reglas = conf.estados.filter(([re]) => new RegExp(`^(?:${re})`).test(r));
      if (!reglas.length) sinRegla ??= r;
      for (const [, prefijos] of reglas) {
        for (const c of capturas) if (prefijos.some((p) => c === p || c.startsWith(`${p}-`))) estados.add(c);
      }
    }
    if (todo.length) cortados = { ci: "cambió algo que toca todo" };
    else if (sinRegla) cortados = { ci: `no se sabe en qué pantallas se ve ${sinRegla}` };
    else if (!estados.size) cortados = { ci: "sólo cambiaron textos: no se sabe en qué pantallas se ven" };
    else cortados = { estados: [...estados].sort() };
  }

  const pruebas = Object.keys(porQue).sort((a, b) => conf.pruebas[a].s - conf.pruebas[b].s || a.localeCompare(b));
  return { pruebas, porQue, todo: [...new Set(todo)], cortados, claves };
}

/** Lo que se le pide a prueba-todas: cada prueba, o cada una de sus `vistas` por separado. */
const unidades = (conf, nombres) =>
  nombres.flatMap((nombre) => {
    const p = conf.pruebas[nombre];
    return p.vistas ? p.vistas.map((v) => ({ nombre, env: v.env, s: v.s })) : [{ nombre, env: null, s: p.s }];
  });

/** Llamadas a prueba-todas, en el orden pedido: las seguidas sin variables van juntas; cada vista, sola. */
export function tandas(lista) {
  const salida = [];
  for (const u of lista) {
    const ultima = salida.at(-1);
    if (ultima && !u.env && !ultima.env) ultima.pruebas.push(u.nombre);
    else salida.push({ env: u.env, pruebas: [u.nombre] });
  }
  return salida;
}

/** Las de un trabajo del CI en `n` partes parejas: la más larga primero, cada una a la parte más liviana. */
export function partes(conf, trabajo, n) {
  const salida = Array.from({ length: n }, () => ({ s: 0, unidades: [] }));
  const suyas = unidades(conf, Object.keys(conf.pruebas).filter((x) => conf.pruebas[x].ci === trabajo));
  for (const u of suyas.sort((a, b) => b.s - a.s || a.nombre.localeCompare(b.nombre))) {
    const parte = salida.reduce((m, q) => (q.s < m.s ? q : m));
    parte.s += u.s;
    parte.unidades.push(u);
  }
  return salida.map((p) => ({ s: p.s, pruebas: p.unidades.map((u) => u.nombre), tandas: tandas(p.unidades) }));
}

/** Elige sobre el árbol y el git de verdad. */
export function elegirDelRepo(cambiados, conf = leerConf()) {
  const base = cambiados === undefined ? baseDeComparacion() : null;
  const lista = cambiados === undefined ? (base ? cambiadosDesde(base) : null) : cambiados;
  const diffI18n = base ? (git("diff", "-U0", base, "--", "app/src/i18n/es.ts", "app/src/i18n/en.ts") ?? "") : "";
  return { base, ...elegirVentana(lista, leerArchivos(), conf, { diffI18n }) };
}

function correr(comando, args, opciones = {}) {
  const r = spawnSync(comando, args, { cwd: APP, stdio: "inherit", windowsHide: true, ...opciones });
  return r.status ?? 1;
}

function main() {
  const opcion = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const listar = process.argv.includes("--listar");
  const conf = leerConf();
  const todas = path.join(APP, "scripts", "prueba-todas.mjs");

  const trabajo = opcion("ci");
  if (trabajo) {
    const [i, n] = (opcion("parte") ?? "1/1").split("/").map(Number);
    const parte = partes(conf, trabajo, n)[i - 1];
    if (!parte?.pruebas.length) {
      console.error(`prueba:cambio: nada para --ci=${trabajo} --parte=${i}/${n}`);
      return 2;
    }
    const nombres = parte.tandas.flatMap((t) => t.pruebas.map((p) => (t.env ? `${p} (${Object.values(t.env).join()})` : p)));
    console.log(`${trabajo}, parte ${i}/${n}: ${nombres.join(", ")} (~${Math.round(parte.s)} s en la PC)`);
    if (listar) return 0;
    let fallo = 0;
    for (const t of parte.tandas) fallo = correr(process.execPath, [todas, ...t.pruebas], { env: { ...process.env, ...t.env } }) || fallo;
    return fallo;
  }

  const { base, pruebas, porQue, todo, cortados } = elegirDelRepo(undefined, conf);
  console.log(base ? `prueba:cambio: contra ${base.slice(0, 9)}` : "prueba:cambio: no hay contra qué comparar");
  if (todo.length) {
    console.log(`\nToca todo: acá va un juego corto y el completo queda para el CI.`);
    todo.slice(0, 5).forEach((m) => console.log(`  - ${m}`));
    if (todo.length > 5) console.log(`  - y ${todo.length - 5} motivos más`);
  }
  if (pruebas.length) {
    const total = pruebas.reduce((a, n) => a + conf.pruebas[n].s, 0);
    console.log(`\nPruebas de ventana a correr acá: ${pruebas.length} (~${Math.ceil(total / 60)} min)`);
    for (const n of pruebas) {
      const m = porQue[n];
      console.log(`  ${n.padEnd(18)} ${String(Math.round(conf.pruebas[n].s)).padStart(4)} s  ${m[0]}${m.length > 1 ? ` (+${m.length - 1})` : ""}`);
    }
  } else console.log("\nNinguna prueba de ventana que correr acá.");
  if (cortados?.estados) console.log(`\ncortados: acá sólo ${cortados.estados.length} estados (${cortados.estados.join(", ")})`);
  else if (cortados) console.log(`\ncortados: no corre acá, va en el CI (${cortados.ci})`);
  if (listar || (!pruebas.length && !cortados?.estados)) return 0;

  const win = process.platform === "win32";
  if (!process.argv.includes("--sin-build")) {
    const rc = correr("npm", ["run", "build"], { shell: win });
    if (rc) return rc;
  }
  const guardia = process.env.PA_GUARDIA ?? path.join(APP, "..", "motor", "scripts", "guardia_pruebas.py");
  const conGuardia = (args, env) => {
    const opciones = { env: { ...process.env, ...env } };
    return win ? correr(process.execPath, args, opciones) : correr("python3", [guardia, "--", process.execPath, ...args], opciones);
  };
  let rc = 0;
  for (const t of tandas(unidades(conf, pruebas))) rc = conGuardia([todas, ...t.pruebas], t.env) || rc;
  if (cortados?.estados) rc = conGuardia([path.join(APP, "scripts", "prueba-cortados.mjs"), `--estados=${cortados.estados.join(",")}`]) || rc;
  return rc;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main());
