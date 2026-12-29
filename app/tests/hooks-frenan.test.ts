// Una prueba por cada archivo de motor/hooks/: qué frena, qué deja pasar al lado, y qué hace si la entrada viene rota o si le falta un
// módulo. Es la red de los demás cambios: un archivo nuevo en esa carpeta que no esté en la tabla hace fallar la prueba. Los comandos son
// texto que lee la guardia: ninguno se ejecuta. `TRAMA_TABLA_HOOKS=1` imprime la tabla con lo que dio cada corrida.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import test, { after } from "node:test";
import { conReintentoSync } from "../electron/cli/base/archivo.ts";
import { settingsWorker } from "../electron/cli/pa/lanzar.ts";
import { POSIX } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const HOOKS = path.join(import.meta.dirname, "..", "..", "motor", "hooks");
const casa = carpetaTemporal("trama-frenan-");
// En Windows la carpeta queda tomada (EBUSY) mientras duerme la guardia de `colgada`, que corre parada ahí: el corte mata al cmd.exe y no a su node.
// El `maxRetries` de rmSync no alcanza: en Node 22 no reintenta si lo tomado es la carpeta misma.
after(() => conReintentoSync(() => rmSync(casa, { recursive: true, force: true }), 15_000));

const env: NodeJS.ProcessEnv = {};
for (const [k, v] of Object.entries(process.env)) if (!/^(PA_|TRAMA_|CLAUDE|HILOS|XDG_|CODEX)/.test(k)) env[k] = v;
Object.assign(env, { HOME: casa, USERPROFILE: casa, LOCALAPPDATA: path.join(casa, "local"), XDG_CONFIG_HOME: path.join(casa, ".config"), XDG_RUNTIME_DIR: casa, PA_NODE: process.execPath,
  PA_TOPE_GUARDIA: "60" }); // con la máquina cargada, una guardia lenta no es una que frena: el corte por tiempo tiene su prueba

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
const REGLAS = ["reglas-worker.mjs", "reglas-worker.json", "guardias-worker.mjs", "privado-guard.mjs", "lectura.mjs", "ajustes-guard.mjs"];

const GUARDIAS: Record<string, Guardia> = {
  "destructive-guard.mjs": { frena: ["borrar la carpeta personal", bash("rm -rf ~/Documentos")], pasa: ["borrar un temporal", bash("rm -rf /tmp/trama-x")], rota: "frena" },
  "destructive-guard.sh": { frena: ["borrar la carpeta personal", bash("rm -rf ~/Documentos")], pasa: ["borrar un temporal", bash("rm -rf /tmp/trama-x")], rota: "frena", soloPosix: true },
  "docker-guard.mjs": { con: "destructive-guard.mjs", frena: ["contenedor con privilegios", bash("docker run --privileged x")], pasa: ["listar contenedores", bash("docker ps")], rota: "frena", carga: ["docker-guard.mjs"] },
  "docker-guard.py": { con: "destructive-guard.sh", frena: ["contenedor con privilegios", bash("docker run --privileged x")], pasa: ["listar contenedores", bash("docker ps")], rota: "frena", carga: ["docker-guard.py"], soloPosix: true },
  "privado-guard.mjs": { con: "destructive-guard.mjs", frena: ["entrar al montaje de Privado", bash("nsenter -t 1 -m ls")], pasa: ["mirar un proceso", bash("cat /proc/1/status")], rota: "frena", carga: ["privado-guard.mjs"], soloPosix: true },
  "guardias-worker.mjs": { args: ["codex"], env: { PA_WORKER: "1" }, frena: ["leer un archivo de secretos", bash("cat ~/.secretos/x")], pasa: ["listar la carpeta", bash("ls ~/.secretos")], rota: "frena", carga: REGLAS.filter((r) => r !== "guardias-worker.mjs") },
  // Sin guardias-worker.mjs no carga: lo frena el `node -e` que lo registra (grok-motor.test.ts), con `failClosed`.
  "grok-guard.mjs": { args: ["correr"], env: { PA_WORKER: "1" }, frena: ["borrar ramas del repo compartido", bash("git update-ref -d refs/heads/main")], pasa: ["mirar el estado", bash("git status")], rota: "frena", carga: ["destructive-guard.mjs", ...REGLAS.filter((r) => r !== "guardias-worker.mjs")], soloPosix: true },
  "latido.mjs": { args: [hb, "pre"], frena: ["git add de todo", bash("git add -A")], pasa: ["git add de un archivo", bash("git add a.ts")], rota: "pasa", carga: REGLAS },
  "latido.sh": { args: [hb, "pre"], frena: ["git add de todo", bash("git add -A")], pasa: ["git add de un archivo", bash("git add a.ts")], rota: "pasa", carga: [...REGLAS, "reglas-worker.sh"], soloPosix: true },
  "lectura.mjs": { con: "latido.mjs", args: [hb, "pre", "leer"], frena: ["un lector que escribe", bash("wc -l a.ts > b")], pasa: ["un lector que mide", bash("wc -l a.ts | sort -n")], rota: "frena", carga: ["lectura.mjs"] },
  // El único que pregunta en vez de negar: un líder sí los cambia si la persona se lo pidió.
  "ajustes-guard.mjs": { frena: ["cambiar los ajustes instalados (pregunta)", bash("claude mcp add x -- y")], pasa: ["leerlos", bash("cat ~/.claude/settings.json")], rota: "pasa", carga: REGLAS.filter((r) => r !== "ajustes-guard.mjs") },
  "agy-pa.mjs": { args: ["pre"], env: conAgy, frena: ["empujar la rama", agy("git push")], pasa: ["mirar el estado", agy("git status")], rota: "frena", carga: ["destructive-guard.mjs", "latido.mjs", ...REGLAS] },
  "agy-pa.sh": { args: ["pre"], env: conAgy, frena: ["empujar la rama", agy("git push")], pasa: ["mirar el estado", agy("git status")], rota: "frena", carga: ["destructive-guard.sh", "latido.sh", "reglas-worker.sh", ...REGLAS], soloPosix: true },
};

/** Un hook que carga otro archivo de la carpeta: cómo hacer que llegue a cargarlo (deja su estado en `estado` y devuelve la entrada). */
type ConModulo = { carga: string; preparar: (estado: string) => Entrada; /** Sin el módulo avisa de más, en vez de callarse. */ sinEl?: "avisa" };
/** Avisan, miden o guardan estado: nunca frenan, ni con una entrada rota ni sin el módulo que cargan. */
const AVISOS: Record<string, ConModulo | null> = {
  "cierre-cupo.mjs": {
    carga: "cierre-cupo-textos.mjs",
    preparar: (estado) => {
      const entradas = [{ proveedor: "claude", cuenta: "claude", ventana: "5h", restante: 4, umbral: 5, vuelve: null, desde: 1 }];
      writeFileSync(path.join(estado, "cierre-cupo.json"), JSON.stringify({ version: 1, ts: 1, retomar_solo: false, entradas }));
      return { session_id: "s1", hook_event_name: "PostToolUse" };
    },
  },
  // Con el módulo sabe que `curl` acá no corre; sin él, ante la duda, marca la salida.
  "filtro-inyecciones.mjs": { carga: "guardias-worker.mjs", sinEl: "avisa", preparar: () => ({ ...bash("rg curl src"), tool_response: "src/a.ts" }) },
  "hook-compactando.mjs": null,
  "nota-compactar.mjs": {
    carga: "nota-compactar-textos.mjs",
    preparar: (estado) => {
      mkdirSync(path.join(estado, "sesiones"));
      writeFileSync(path.join(estado, "sesiones", "s1.md"), "bitácora de prueba\n");
      return { session_id: "s1", hook_event_name: "SessionStart", source: "compact" };
    },
  },
  "pisada.mjs": null,
  "resumen-modelos.mjs": null,
  "resumen-modelos.sh": null,
  "salida-larga.mjs": null,
  "statusline-espejo.mjs": null,
  "statusline-espejo.sh": null,
};
/** No los llama Claude Code ni agy: los cargan o los corren los de arriba. */
const APOYO = [
  "cierre-cupo-textos.mjs", "nota-compactar-textos.mjs", // textos de los avisos
  "reglas-worker.mjs", "reglas-worker.sh", "reglas-worker.json", // la tabla de reglas (reglas-worker.test.ts, y acá en `carga`)
  "recortar-salida.mjs", // corre los tests y acorta su salida (hooks-mjs.test.ts)
  "clave-creditos.mjs", // `apiKeyHelper` de los créditos, no es una guardia (pa-creditos-claude.test.ts)
  "registrar-guardia-codex.mjs", // instalador (reglas-worker.test.ts)
  "clave-creditos.mjs", // da la clave de los créditos a una corrida de pa (pa-creditos-claude.test.ts)
];

function correr(carpeta: string, archivo: string, g: Pick<Guardia, "args" | "env">, entrada: Entrada) {
  const programa = archivo.endsWith(".sh") ? "bash" : process.execPath;
  const input = typeof entrada === "string" ? entrada : JSON.stringify(entrada);
  const r = spawnSync(programa, [path.join(carpeta, archivo), ...(g.args ?? [])], { input, encoding: "utf8", env: { ...env, ...g.env }, cwd: casa, windowsHide: true });
  // Un hook que termina sin leer la entrada da EPIPE, y su código vale igual.
  if ((r.error as NodeJS.ErrnoException | undefined)?.code !== "EPIPE") assert.ifError(r.error);
  return { rc: r.status, salida: r.stdout, error: r.stderr };
}

/** Cómo lo toma quien llama: Claude Code frena con código 2 o un `deny`, y con un `ask` pregunta; agy, además, con cualquier código distinto de 0. */
function dio(archivo: string, r: { rc: number | null; salida: string }): Resultado {
  if (r.rc === 2 || /"(?:permissionDecision|decision)":\s*"(?:deny|ask)"/.test(r.salida)) return "frena";
  return archivo.startsWith("agy-pa") && r.rc !== 0 ? "frena" : "pasa";
}

const COMO = ["falta", "roto"] as const;
/** Una copia de la carpeta de hooks con ese módulo borrado o ilegible. */
function sinModulo(nombre: string, falta: string, como: (typeof COMO)[number]): string {
  const copia = path.join(casa, `${nombre}-${falta}-${como}`);
  cpSync(HOOKS, copia, { recursive: true });
  if (como === "falta") rmSync(path.join(copia, falta));
  else writeFileSync(path.join(copia, falta), "esto no es código (");
  return copia;
}

const filas: string[][] = [["hook", "frena", "deja pasar", "entrada rota", "si le falta un módulo"]];
after(() => {
  if (process.env.TRAMA_TABLA_HOOKS) console.log(filas.map((f) => `| ${f.join(" | ")} |`).join("\n"));
});

test("cada archivo de motor/hooks está en la tabla", () => {
  const conocidos = new Set([...Object.keys(GUARDIAS), ...Object.keys(AVISOS), ...APOYO]);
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
      for (const como of COMO) {
        const copia = sinModulo(nombre, falta, como);
        assert.equal(dio(archivo, correr(copia, archivo, g, g.pasa[1])), "frena", `${falta} ${como}`);
      }
    }
    filas.push([...fila, g.carga ? "frena" : "—"]);
  });
}

for (const [nombre, modulo] of Object.entries(AVISOS)) {
  test(`${nombre}: avisa o guarda, nunca frena`, { skip: nombre.endsWith(".sh") && !POSIX && "sólo Linux" }, () => {
    for (const [que, entrada] of [...ROTAS, ["normal", bash("ls")], ["lectura", lee("/x")]] as [string, Entrada][]) {
      const r = correr(HOOKS, nombre, {}, entrada);
      assert.equal(dio(nombre, r), "pasa", `entrada ${que}: ${r.error}`);
    }
    // Un hook que empiece a cargar otro archivo de la carpeta tiene que decir cómo se prueba sin él.
    const nombrados = [...new Set([...readFileSync(path.join(HOOKS, nombre), "utf8").matchAll(/["'/]([\w-]+\.(?:mjs|sh|py|json))["']/g)].map((m) => m[1]!))];
    assert.deepEqual(nombrados.filter((f) => f !== nombre && existsSync(path.join(HOOKS, f))), modulo ? [modulo.carga] : [], "módulos que carga");
    if (modulo) {
      const conEstado = (como: string, carpeta: string) => {
        const estado = path.join(casa, `${nombre}-estado-${como}`);
        mkdirSync(estado);
        const entrada = modulo.preparar(estado);
        return correr(carpeta, nombre, { env: { PA_STATE: estado, HILOS_STATE: estado } }, entrada);
      };
      const avisa = (salida: string) => /additionalContext/.test(salida);
      assert.equal(avisa(conEstado("entero", HOOKS).salida), !modulo.sinEl, "con el módulo tiene que dar lo contrario que sin él: si no, la prueba de abajo no lo carga");
      for (const como of COMO) {
        const r = conEstado(como, sinModulo(nombre, modulo.carga, como));
        assert.equal(dio(nombre, r), "pasa", `${modulo.carga} ${como}: ${r.error}`);
        assert.equal(avisa(r.salida), !!modulo.sinEl, `${modulo.carga} ${como}: no lo cargó`);
      }
    }
    filas.push([nombre, "nunca (avisa)", "todo", "pasa", modulo ? "pasa" : "—"]);
  });
}

/** El hook `pre` de un worker, corrido como dice la documentación de Claude Code: código 2 frena; si vence o falla, manda `onFailure`. */
function comoClaude(hooks: string, leer: boolean, entrada: Entrada, topeMs: number) {
  const pa = { hooks, bin: hooks, home: casa, env, plat: process.platform, io: { err() {}, out() {} }, motor: { hooksOk: true } } as unknown as Parameters<typeof settingsWorker>[0];
  const s = JSON.parse(settingsWorker(pa, { hb, leer, variante: POSIX ? "sh" : "mjs", node: process.execPath, local: true }));
  const h = s.hooks.PreToolUse.at(-1).hooks[0] as { command: string; timeout?: number; onFailure?: string };
  assert.match(h.command, /latido/);
  assert.ok(h.timeout && h.timeout <= 30, "sin `timeout` son 600 s");
  // El tope de verdad son segundos: acá se acorta para no esperar.
  const r = spawnSync(h.command, { shell: true, input: JSON.stringify(entrada), encoding: "utf8", env: { ...env, PA_TOPE_GUARDIA: "60" }, cwd: casa, timeout: topeMs, killSignal: "SIGKILL", windowsHide: true });
  const fallo = r.error !== undefined || (r.status !== 0 && r.status !== 2);
  return { fallo, da: r.status === 2 || (fallo && h.onFailure === "block") ? "frena" : "pasa" };
}

/** Una copia de los hooks con una guardia que no contesta nunca (duerme: no ocupa la máquina, y termina sola si algo la deja suelta). */
function colgada(nombre: string): string {
  const copia = sinModulo(nombre, "lectura.mjs", "roto");
  writeFileSync(path.join(copia, "lectura.mjs"), "Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 4000);\n");
  return copia;
}

test("una guardia colgada frena el comando: el registro del worker lleva `timeout` y `onFailure`", () => {
  const copia = colgada("registro");
  for (const leer of [true, false]) {
    assert.deepEqual(comoClaude(HOOKS, leer, bash("ls"), 60_000), { fallo: false, da: "pasa" });
    assert.deepEqual(comoClaude(copia, leer, bash("ls"), 1500), { fallo: true, da: "frena" });
  }
});

test("latido.sh corta solo a una guardia colgada, y dice por qué no corrió", { skip: !POSIX && "sólo Linux" }, () => {
  const copia = colgada("propio");
  for (const modo of [[], ["leer"]]) {
    // El aviso sirve también para una herramienta que no es la terminal.
    for (const entrada of [bash("ls"), lee("/x")]) {
      const r = correr(copia, "latido.sh", { args: [hb, "pre", ...modo], env: { PA_TOPE_GUARDIA: "1" } }, entrada);
      assert.equal(r.rc, 2);
      assert.match(r.error, /no contestó en 1 s.*Volvé a intentarlo/);
    }
  }
});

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
