// Ventanas de consola en Windows (0.3.60: cmd con la ruta de reparto.cmd como título y errores de PowerShell adentro).
// Controla, en lo que corre en Windows (app/electron, motor/hooks, motor/bin, windows/src):
//  1) todo spawn/exec lleva `windowsHide: true` (literal, o un objeto `...x` que lo trae) y el sincrónico que lee salida
//     (`execFileSync`, `execSync`) lleva `stdio` explícito: sin él, el stderr del hijo cae en la consola del padre;
//  2) nada hereda la consola (`stdio: "inherit"`) ni se desprende (`detached: true`) fuera de las excepciones de abajo;
//  3) la hora de arranque de un pid (PowerShell) no escribe nada en stderr y, sin dato, da undefined.
// El script corre con cualquier plataforma: los chequeos estáticos leen el código; el de PowerShell falso sólo en Linux/macOS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { inicioDe } from "../electron/cli/base/proc.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url)); // la raíz del repo (app/tests -> ../..)

/** Carpetas que corren en Windows y sus extensiones. */
const CARPETAS: [string, RegExp][] = [
  ["app/electron", /\.(ts|cts)$/],
  ["motor/hooks", /\.(mjs|cjs|js)$/],
  ["motor/bin", /\.(mjs|cjs|js)$/],
  ["windows/src", /\.(mjs|cjs|js)$/],
];

/** Archivos que sólo corren en Linux (se saltan): no hay ventana de consola que temer en Windows. */
const SOLO_LINUX = new Set(["bench.ts", "dictado.ts", "pc-estado.ts", "remoto-armar.ts", "terminal.ts", "volver.ts"]);

/**
 * Llamadas que muestran o heredan consola A PROPÓSITO. Cada una: sufijo del archivo, inicio de la llamada y el motivo (se ve acá al
 * cambiarla). Agregar una sólo con motivo; el resto tiene que pasar los chequeos.
 */
const A_PROPOSITO: [archivo: string, inicio: string, motivo: string][] = [
  ["app/electron/actualizador.ts", "spawn(term,", "la terminal de la actualización: el usuario la mira"],
  ["app/electron/cli/base/proc.ts", "spawn(c, a, op)", "envoltorio: correr y lanzarSuelto ponen windowsHide: true en op"],
  ["app/electron/cli/base/proc.ts", "cp.spawn(j.cmd", "lanzador de Windows (LANZADOR_JS, texto): espera al worker sin desprenderlo; el worker hereda la consola oculta que le dio WMI"],
  ["app/electron/cli/cuentas.ts", "spawn(l.file", "login interactivo: la terminal es la del usuario, por eso stdio heredado"],
  ["app/electron/cli/pa.ts", "spawnSync(process.execPath", "CLI `pa`: corre en la terminal del usuario, stdio heredado"],
  ["app/electron/cli/pa/programas.ts", "spawnSync(prefijo[0]", "CLI `pa`: idem, stdio heredado"],
  ["app/electron/cli/workers.ts", "spawn(term[0]", "`workers ver` abre una terminal a propósito (Linux)"],
  ["app/electron/cli/pantalla.ts", "spawn(o.electron", "la app Electron (GUI, sin consola) desprendida: es su propia ventana"],
  ["app/electron/motor.ts", "spawn(process.execPath", "el motor se desprende; process.execPath es la app GUI"],
  ["app/electron/cli/pa/ramas.ts", "spawn(process.execPath, [helper", "`pa --integrar`: el recompilado muestra sus errores en la terminal del usuario (stderr heredado)"],
  ["motor/hooks/recortar-salida.mjs", "spawn(shell, args", "el comando envuelto puede leer la entrada del usuario (stdin heredado; no abre consola)"],
  ["motor/hooks/statusline-espejo.mjs", "spawnSync(comando.slice(1)", "el statusline: su salida es lo que Claude Code lee (stdout/stderr del padre)"],
  ["motor/hooks/statusline-espejo.mjs", "spawnSync(comando[0], comando.slice(1)", "idem: el statusline de Claude Code"],
  ["motor/hooks/resumen-modelos.mjs", "spawn(p.file", "refresco de cupo: node + reparto.js directo (sin cmd), desprendido: sin consola; sus hijos llevan windowsHide"],
  ["app/electron/procesos.ts", "spawn({", "texto de un comentario, no una llamada"],
  ["windows/src/nativo.js", 'spawn("cmd.exe", ["/c", "start"', "consola de login de claude/agy visible a propósito (windowsHide: false)"],
];

type Llamada = { archivo: string; linea: number; metodo: string; texto: string };

const nombres = (lista: string) =>
  lista
    .split(",")
    .map((x) => x.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]!)
    .filter(Boolean);

/** Las llamadas de proceso de un archivo. `exec`/`execSync` sólo si vienen de child_process (no un RegExp.exec). */
export function llamadasDe(archivo: string, src: string): Llamada[] {
  const importados = new Set<string>();
  for (const m of src.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'](?:node:)?child_process["']/g)) nombres(m[1]!).forEach((n) => importados.add(n));
  for (const m of src.matchAll(/\{([^}]*)\}\s*=\s*require\(\s*["'](?:node:)?child_process["']\s*\)/g)) nombres(m[1]!).forEach((n) => importados.add(n));
  const out: Llamada[] = [];
  for (const m of src.matchAll(/(?<![\w$.])((?:[\w$]+\.)?)(spawn|spawnSync|execFile|execFileSync|exec|execSync|fork)\(/g)) {
    const recv = m[1]!.replace(/\.$/, "");
    const metodo = m[2]!;
    if (recv === "") {
      if (!importados.has(metodo)) continue; // un `spawn(` o `exec(` que no es de child_process
    } else if (/^(exec|execSync)$/.test(metodo) && recv !== "cp" && recv !== "child_process") continue; // RegExp.exec, db.exec…
    let i = m.index + m[0].length;
    for (let abiertos = 1; abiertos > 0 && i < src.length; i++) abiertos += src[i] === "(" ? 1 : src[i] === ")" ? -1 : 0;
    const linea = src.slice(0, m.index).split("\n").length;
    out.push({ archivo, linea, metodo, texto: src.slice(m.index, i) });
  }
  return out;
}

/** Lo que falla en una llamada (vacío = bien). `src` es el archivo entero (para los `...opciones` que se declaran aparte). */
export function problemasDe(llamada: Llamada, src: string): string[] {
  const { archivo, metodo, texto } = llamada;
  const base = path.basename(archivo);
  const inicio = texto.replace(/\s+/g, " ").slice(0, 60);
  if (SOLO_LINUX.has(base)) return [];
  if (A_PROPOSITO.some(([f, ini]) => archivo.endsWith(f) && texto.startsWith(ini))) return [];
  const out: string[] = [];
  // `windowsHide: true` en la llamada, o en el objeto que se le pasa con `...x` (si `x` lo declara con windowsHide: true).
  const literal = /windowsHide\s*:\s*true\b/.test(texto);
  const porSpread = [...texto.matchAll(/\.\.\.([A-Za-z_$][\w$]*)\b/g)].some(
    (m) => new RegExp(`(?:const|let|var)\\s+${m[1]}\\b[^;]*windowsHide\\s*:\\s*true`).test(src),
  );
  if (!literal && !porSpread) out.push(`sin windowsHide: true (${inicio})`);
  if (/(?:execFileSync|execSync)$/.test(metodo) && !/\bstdio\s*:/.test(texto)) out.push(`${metodo} sin stdio: el stderr del hijo cae en la consola (${inicio})`);
  if (/stdio\s*:\s*(?:["']inherit["']|\[[^\]]*["']inherit["'])/.test(texto)) out.push(`stdio heredado (${inicio})`);
  if (/detached\s*:\s*true\b/.test(texto)) out.push(`detached: true: en Windows abre consola propia (${inicio})`);
  return out;
}

function archivosDe(carpeta: string, ext: RegExp): string[] {
  return readdirSync(path.join(RAIZ, carpeta), { recursive: true, encoding: "utf8" })
    .filter((f) => ext.test(f) && !/(^|[\\/])(node_modules|payload|dist[\w-]*)[\\/]/.test(f) && !/\.d\.ts$/.test(f))
    .map((f) => path.join(carpeta, f).replaceAll("\\", "/"));
}

test("todo lo que corre en Windows: spawn/exec con windowsHide, stdio explícito en los sincrónicos, nada heredado ni desprendido sin motivo", () => {
  const fallas: string[] = [];
  let llamadas = 0;
  for (const [carpeta, ext] of CARPETAS) {
    for (const archivo of archivosDe(carpeta, ext)) {
      const src = readFileSync(path.join(RAIZ, archivo), "utf8");
      for (const l of llamadasDe(archivo, src)) {
        llamadas++;
        for (const p of problemasDe(l, src)) fallas.push(`${archivo}:${l.linea} ${p}`);
      }
    }
  }
  assert.ok(llamadas > 100, `el escáner tiene que ver las llamadas (vio ${llamadas})`);
  assert.deepEqual(fallas, []);
});

test("el chequeo no es vacío: un spawn sin windowsHide, un execFileSync sin stdio y un stdio heredado sí fallan", () => {
  const src = [
    'import { spawn, execFileSync } from "node:child_process";',
    'const bien = { windowsHide: true, stdio: "ignore" };',
    'spawn("a", [], { shell: true });',
    'execFileSync("ps", [], { encoding: "utf8", windowsHide: true });',
    'spawn("b", [], { stdio: "inherit", windowsHide: true });',
    'spawn("c", [], { ...bien });',
    'const re = /x/; re.exec("y");',
  ].join("\n");
  const ls = llamadasDe("app/electron/falso.ts", src);
  assert.deepEqual(ls.map((l) => l.metodo), ["spawn", "execFileSync", "spawn", "spawn"]);
  const fallas = ls.map((l) => problemasDe(l, src).length > 0);
  assert.deepEqual(fallas, [true, true, true, false]);
});

test("los hooks: el refresco de cupo va sin cmd y el sondeo sincrónico lleva stdio", () => {
  const src = readFileSync(path.join(RAIZ, "motor/hooks/resumen-modelos.mjs"), "utf8");
  // el refresco va desprendido (sin él muere al salir el hook) y sin cmd: node + reparto.js directo (ver programaRefresco)
  assert.match(src, /spawn\(p\.file, \[\.\.\.p\.args, "--resumen"\], \{ detached: true, stdio: "ignore", windowsHide: true \}\)/);
  assert.equal((src.match(/stdio: \["ignore", "pipe", "pipe"\]/g) ?? []).length, 2);
});

test("latido: la consulta de StartTime de Windows no escribe en stderr y no falla si el pid no existe", () => {
  const src = readFileSync(path.join(RAIZ, "motor/hooks/latido.mjs"), "utf8");
  assert.match(src, /SilentlyContinue/);
  assert.doesNotMatch(src, /-ErrorAction Stop/);
  assert.match(src, /stdio: \["ignore", "pipe", "pipe"\]/);
});

test("Windows: la hora de arranque de un pid no escribe en stderr y, sin dato, es undefined (PowerShell falso)", { skip: process.platform === "win32" && "el PowerShell falso es un script de sh" }, () => {
  const dir = carpetaTemporal("trama-ps-");
  const previo = process.env.PATH;
  try {
    const ps = path.join(dir, "powershell");
    const script = (cuerpo: string) => {
      writeFileSync(ps, `#!/bin/sh\n${cuerpo}\n`);
      chmodSync(ps, 0o755);
    };
    process.env.PATH = `${dir}${path.delimiter}${previo}`;
    // El pid no existe: PowerShell escribe el error en stderr y sale con 1 (sin SilentlyContinue).
    script('echo "Get-Process : No se encuentra ningún proceso con el identificador 42084." >&2; exit 1');
    assert.equal(inicioDe(42084, { plat: "win32" }), undefined);
    // StartTime nulo (otro usuario o elevado): sin salida, sin error.
    script("exit 0");
    assert.equal(inicioDe(42084, { plat: "win32" }), undefined);
    // Con dato: el FILETIME tal cual.
    script("echo 133500000000000000; exit 0");
    assert.equal(inicioDe(42084, { plat: "win32" }), "133500000000000000");
    // Lo que escribe el hijo no llega al stderr de quien lo lanza: se prueba en un proceso aparte.
    script('echo "Get-Process : No se encuentra ningún proceso." >&2; exit 1');
    const proc = fileURLToPath(new URL("../electron/cli/base/proc.ts", import.meta.url));
    const codigo = `import { inicioDe } from ${JSON.stringify(proc)}; console.log(String(inicioDe(42084, { plat: "win32" })));`;
    const hijo = spawnSync(process.execPath, ["--input-type=module", "-e", codigo], { encoding: "utf8", env: { ...process.env, PATH: `${dir}${path.delimiter}${previo}` } });
    assert.equal(hijo.status, 0, hijo.stderr);
    assert.equal(hijo.stderr, "", "el error de PowerShell no puede llegar a la consola del padre");
    assert.equal(hijo.stdout.trim(), "undefined");
  } finally {
    process.env.PATH = previo;
    rmSync(dir, { recursive: true, force: true });
  }
});
