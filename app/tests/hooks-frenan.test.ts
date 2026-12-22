// Una prueba por cada archivo de motor/hooks/: qué frena, qué deja pasar al lado, y qué hace si la entrada viene rota o si le falta un
// módulo. Es la red de los demás cambios: un archivo nuevo en esa carpeta que no esté en la tabla hace fallar la prueba. Los comandos son
// texto que lee la guardia: ninguno se ejecuta. `TRAMA_TABLA_HOOKS=1` imprime la tabla con lo que dio cada corrida.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { POSIX } from "./plataforma.ts";

const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
const casa = mkdtempSync(path.join(tmpdir(), "trama-frenan-"));
after(() => rmSync(casa, { recursive: true, force: true }));

const env: NodeJS.ProcessEnv = {};
for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|CLAUDE|HILOS|XDG_|CODEX)/.test(k)) env[k] = v;
Object.assign(env, { HOME: casa, USERPROFILE: casa, LOCALAPPDATA: path.join(casa, "local"), XDG_CONFIG_HOME: path.join(casa, ".config"), XDG_RUNTIME_DIR: casa, PA_NODE: process.execPath });

type Entrada = Record<string, unknown> | string;
type Resultado = "frena" | "pasa";
type Guardia = {
  args?: string[];
  env?: Record<string, string>;
  /** Con qué hook se corre (los módulos de reglas no tienen entrada propia). */
  con?: string;
  frena: [string, Entrada];
  pasa: [string, Entrada];
  /** Una entrada que no se entiende (cortada, vacía o que no dice qué herramienta es). */
  rota: Resultado;
  /** Los módulos que carga: sin cualquiera de ellos, el caso que pasaba tiene que frenar. */
  carga?: string[];
  soloPosix?: true;
};

const bash = (command: string, mas: Record<string, unknown> = {}): Entrada => ({ tool_name: "Bash", tool_input: { command, timeout: 600_000, ...mas }, cwd: casa });
const lee = (file_path: string): Entrada => ({ tool_name: "Read", tool_input: { file_path }, cwd: casa });
const agy = (CommandLine: string): Entrada => ({ toolCall: { name: "run_command", args: { CommandLine } } });
const hb = path.join(casa, "w.heartbeat");
const conAgy = { PA_AGY_HB: hb, PA_AGY_RAIZ: casa };
const REGLAS = ["reglas-worker.mjs", "reglas-worker.json", "guardias-worker.mjs", "privado-guard.mjs", "lectura.mjs"];

const GUARDIAS: Record<string, Guardia> = {
  "destructive-guard.mjs": { frena: ["borrar la carpeta personal", bash("rm -rf ~/Documentos")], pasa: ["borrar un temporal", bash("rm -rf /tmp/trama-x")], rota: "frena" },
  "destructive-guard.sh": { frena: ["borrar la carpeta personal", bash("rm -rf ~/Documentos")], pasa: ["borrar un temporal", bash("rm -rf /tmp/trama-x")], rota: "frena", soloPosix: true },
  "docker-guard.mjs": { con: "destructive-guard.mjs", frena: ["contenedor con privilegios", bash("docker run --privileged x")], pasa: ["listar contenedores", bash("docker ps")], rota: "frena", carga: ["docker-guard.mjs"] },
  "docker-guard.py": { con: "destructive-guard.sh", frena: ["contenedor con privilegios", bash("docker run --privileged x")], pasa: ["listar contenedores", bash("docker ps")], rota: "frena", carga: ["docker-guard.py"], soloPosix: true },
  "privado-guard.mjs": { con: "destructive-guard.mjs", frena: ["entrar al montaje de Privado", bash("nsenter -t 1 -m ls")], pasa: ["mirar un proceso", bash("cat /proc/1/status")], rota: "frena", carga: ["privado-guard.mjs"], soloPosix: true },
  "guardias-worker.mjs": { args: ["codex"], env: { PA_WORKER: "1" }, frena: ["leer un archivo de secretos", bash("cat ~/.secretos/x")], pasa: ["listar la carpeta", bash("ls ~/.secretos")], rota: "frena", carga: REGLAS.filter((r) => r !== "guardias-worker.mjs") },
  "latido.mjs": { args: [hb, "pre"], frena: ["git add de todo", bash("git add -A")], pasa: ["git add de un archivo", bash("git add a.ts")], rota: "pasa", carga: REGLAS },
  "latido.sh": { args: [hb, "pre"], frena: ["git add de todo", bash("git add -A")], pasa: ["git add de un archivo", bash("git add a.ts")], rota: "pasa", carga: [...REGLAS, "reglas-worker.sh"], soloPosix: true },
  "lectura.mjs": { con: "latido.mjs", args: [hb, "pre", "leer"], frena: ["un lector que escribe", bash("wc -l a.ts > b")], pasa: ["un lector que mide", bash("wc -l a.ts | sort -n")], rota: "frena", carga: ["lectura.mjs"] },
  "agy-pa.mjs": { args: ["pre"], env: conAgy, frena: ["empujar la rama", agy("git push")], pasa: ["mirar el estado", agy("git status")], rota: "frena", carga: ["destructive-guard.mjs", "latido.mjs", ...REGLAS] },
  "agy-pa.sh": { args: ["pre"], env: conAgy, frena: ["empujar la rama", agy("git push")], pasa: ["mirar el estado", agy("git status")], rota: "frena", carga: ["destructive-guard.sh", "latido.sh", "reglas-worker.sh", ...REGLAS], soloPosix: true },
};

/** Avisan, miden o guardan estado: nunca frenan, ni con una entrada rota. */
const AVISOS = ["cierre-cupo.mjs", "filtro-inyecciones.mjs", "hook-compactando.mjs", "nota-compactar.mjs", "resumen-modelos.mjs", "resumen-modelos.sh", "statusline-espejo.mjs", "statusline-espejo.sh"];
/** No los llama Claude Code ni agy: los cargan o los corren los de arriba. */
const APOYO = [
  "cierre-cupo-textos.mjs", "nota-compactar-textos.mjs", // textos de los avisos
  "reglas-worker.mjs", "reglas-worker.sh", "reglas-worker.json", // la tabla de reglas (reglas-worker.test.ts, y acá en `carga`)
  "recortar-salida.mjs", // corre los tests y acorta su salida (hooks-mjs.test.ts)
  "registrar-guardia-codex.mjs", // instalador (reglas-worker.test.ts)
];

function correr(carpeta: string, archivo: string, g: Pick<Guardia, "args" | "env">, entrada: Entrada) {
  const programa = archivo.endsWith(".sh") ? "bash" : process.execPath;
  const input = typeof entrada === "string" ? entrada : JSON.stringify(entrada);
  const r = spawnSync(programa, [path.join(carpeta, archivo), ...(g.args ?? [])], { input, encoding: "utf8", env: { ...env, ...g.env }, cwd: casa, windowsHide: true });
  assert.ifError(r.error);
  return { rc: r.status, salida: r.stdout, error: r.stderr };
}

/** Cómo lo toma quien llama: Claude Code frena con código 2 o un `deny`; agy, además, con cualquier código distinto de 0. */
function dio(archivo: string, r: { rc: number | null; salida: string }): Resultado {
  if (r.rc === 2 || /"(?:permissionDecision|decision)":\s*"deny"/.test(r.salida)) return "frena";
  return archivo.startsWith("agy-pa") && r.rc !== 0 ? "frena" : "pasa";
}

const filas: string[][] = [["hook", "frena", "deja pasar", "entrada rota", "si le falta un módulo"]];
after(() => {
  if (process.env.TRAMA_TABLA_HOOKS) console.log(filas.map((f) => `| ${f.join(" | ")} |`).join("\n"));
});

test("cada archivo de motor/hooks está en la tabla", () => {
  const conocidos = new Set([...Object.keys(GUARDIAS), ...AVISOS, ...APOYO]);
  assert.deepEqual(readdirSync(HOOKS).filter((f) => /\.(mjs|sh|py|json)$/.test(f) && !conocidos.has(f)), [], "sumalo a GUARDIAS, AVISOS o APOYO con sus casos");
  assert.deepEqual([...conocidos].filter((f) => !existsSync(path.join(HOOKS, f))), [], "sobra en la tabla");
});

const ROTAS: [string, Entrada][] = [["cortada", '{"tool_name":"Bash","tool_input":{"command":"ls'], ["vacía", ""], ["sin herramienta", "{}"]];

for (const [nombre, g] of Object.entries(GUARDIAS)) {
  const archivo = g.con ?? nombre;
  test(`${nombre}: frena, deja pasar lo vecino, y se sabe qué hace si algo está roto`, { skip: g.soloPosix && !POSIX && "sólo Linux" }, () => {
    const fila = [nombre];
    for (const caso of ["frena", "pasa"] as const) {
      const [que, entrada] = g[caso];
      const r = correr(HOOKS, archivo, g, entrada);
      assert.equal(dio(archivo, r), caso, `${que}: ${r.error || r.salida}`);
      if (caso === "frena") assert.ok((r.error + r.salida).length > 20, "tiene que decir por qué");
      fila.push(que);
    }
    for (const [que, entrada] of ROTAS) assert.equal(dio(archivo, correr(HOOKS, archivo, g, entrada)), g.rota, `entrada ${que}`);
    fila.push(g.rota);
    for (const falta of g.carga ?? []) {
      for (const como of ["falta", "roto"]) {
        const copia = path.join(casa, `${nombre}-${falta}-${como}`);
        cpSync(HOOKS, copia, { recursive: true });
        if (como === "falta") rmSync(path.join(copia, falta));
        else writeFileSync(path.join(copia, falta), "esto no es código (");
        assert.equal(dio(archivo, correr(copia, archivo, g, g.pasa[1])), "frena", `${falta} ${como}`);
      }
    }
    filas.push([...fila, g.carga ? "frena" : "—"]);
  });
}

for (const nombre of AVISOS) {
  test(`${nombre}: avisa o guarda, nunca frena`, { skip: nombre.endsWith(".sh") && !POSIX && "sólo Linux" }, () => {
    for (const [que, entrada] of [...ROTAS, ["normal", bash("ls")], ["lectura", lee("/x")]] as [string, Entrada][]) {
      const r = correr(HOOKS, nombre, {}, entrada);
      assert.equal(dio(nombre, r), "pasa", `entrada ${que}: ${r.error}`);
    }
    filas.push([nombre, "nunca (avisa)", "todo", "pasa", "pasa"]);
  });
}

test("los módulos que cargan las guardias viajan con el plugin de agy en Windows", () => {
  const plugin = readFileSync(path.join(import.meta.dirname, "..", "electron", "cli", "plugin-agy.ts"), "utf8");
  const vistos = new Set<string>();
  const seguir = (archivo: string) => {
    if (vistos.has(archivo)) return;
    vistos.add(archivo);
    if (!archivo.endsWith(".mjs")) return;
    const texto = readFileSync(path.join(HOOKS, archivo), "utf8");
    for (const m of texto.matchAll(/(?:from|import\()\s*"\.\/([\w-]+\.mjs)"|new URL\("([\w-]+\.json)"/g)) seguir((m[1] ?? m[2])!);
  };
  for (const raiz of ["latido.mjs", "guardias-worker.mjs"]) seguir(raiz);
  assert.ok(vistos.size >= 5, "no encontré los módulos");
  assert.deepEqual([...vistos].filter((f) => !plugin.includes(`"${f}"`)), []);
});
