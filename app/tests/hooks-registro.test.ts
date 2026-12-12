// Registro de los hooks del motor en settings.json (electron/cli/hooks.ts): elige entre los bash (.sh) y los de Node (.mjs).
// Corre también en Windows; sólo la comparación contra el jq de instalar-producto.sh y los enlaces simbólicos son POSIX.
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  apoyoDeHooks,
  archivoHook,
  ARCHIVOS_NOTA_COMPACTAR,
  comandoHook,
  comillasShell,
  comandoNotaCompactar,
  entreComillas,
  EVENTOS_NOTA_COMPACTAR,
  hooksJsonAgy,
  registrarCompactacionEnAjustes,
  registrarEnAjustes,
  registrarEnArchivo,
  type OpcionesRegistro,
} from "../electron/cli/hooks.ts";
import { soloPosix } from "./plataforma.ts";

const MOTOR = path.join(import.meta.dirname, "..", "..", "motor");
const temporal = () => mkdtempSync(path.join(tmpdir(), "trama-hooks-registro-"));
const conTemporal = (f: (dir: string) => void) => {
  const dir = temporal();
  try {
    f(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
const HOOKS = "/home/ana/.claude/hooks";
// Rutas de Linux: la plataforma va fija (sin ella, comandoHook usa la de la máquina y en Windows pone comillas dobles, CTX-51).
const sh: OpcionesRegistro = { carpeta: HOOKS, variante: "sh", plataforma: "linux" };
const mjs: OpcionesRegistro = { carpeta: HOOKS, variante: "mjs", plataforma: "linux" };
/** Para los casos con una carpeta real del disco: la plataforma de la máquina (una ruta de Windows no se mezcla con `linux`). */
const deAca = { plataforma: process.platform };
const clon = <T>(x: T): T => JSON.parse(JSON.stringify(x));

test("comandoHook: bash para .sh, node para .mjs, la ruta siempre entre comillas simples", () => {
  assert.equal(comandoHook("destructive-guard", "sh", HOOKS, { plataforma: "linux" }), `bash '${HOOKS}/destructive-guard.sh'`);
  assert.equal(comandoHook("destructive-guard", "mjs", HOOKS, { plataforma: "linux" }), `node '${HOOKS}/destructive-guard.mjs'`);
  assert.equal(comandoHook("latido", "mjs", "/x/it's here", { node: "/opt/node", plataforma: "linux" }), `/opt/node '/x/it'\\''s here/latido.mjs'`);
  assert.equal(comandoHook("statusline-espejo", "mjs", "C:\\Users\\ana\\.claude\\hooks", { plataforma: "win32", node: "C:\\Program Files\\trama\\node.exe" }), `"C:/Program Files/trama/node.exe" "C:/Users/ana/.claude/hooks/statusline-espejo.mjs"`);
  assert.equal(entreComillas("a b"), "'a b'");
  assert.equal(archivoHook("agy-pa", "mjs"), "agy-pa.mjs");
  assert.deepEqual(apoyoDeHooks("sh"), ["docker-guard.py"]);
  assert.deepEqual(apoyoDeHooks("mjs"), ["docker-guard.mjs"]);
});

test("comandoNotaCompactar y EVENTOS_NOTA_COMPACTAR: con y sin --umbral, en Linux y Windows", () => {
  assert.equal(comandoNotaCompactar(HOOKS, { umbral: 255_000, plataforma: "linux" }), `node '${HOOKS}/nota-compactar.mjs' --umbral 255000`);
  assert.equal(comandoNotaCompactar(HOOKS, { plataforma: "linux" }), `node '${HOOKS}/nota-compactar.mjs'`);
  assert.equal(
    comandoNotaCompactar("C:\\Users\\trama-falso\\hooks", { plataforma: "win32", node: "C:\\Program Files\\trama\\node.exe", umbral: 850_000 }),
    `"C:/Program Files/trama/node.exe" "C:/Users/trama-falso/hooks/nota-compactar.mjs" --umbral 850000`,
  );
  assert.deepEqual(EVENTOS_NOTA_COMPACTAR, [
    { evento: "PostToolUse" },
    { evento: "UserPromptSubmit" },
    { evento: "PreCompact" },
    { evento: "SessionStart", matcher: "compact" },
  ]);
  assert.deepEqual(ARCHIVOS_NOTA_COMPACTAR, ["nota-compactar.mjs", "nota-compactar-textos.mjs"]);
});

test("CTX-48 registrarEnAjustes: el guard cubre Bash|PowerShell en Windows y Bash|Read|Grep|Glob en Linux (también el ya registrado)", () => {
  const win: OpcionesRegistro = { carpeta: "C:\\Users\\ana\\.claude\\hooks", variante: "mjs", plataforma: "win32" };
  const nuevo: Record<string, any> = {};
  registrarEnAjustes(nuevo, win);
  assert.equal(nuevo.hooks.PreToolUse[0].matcher, "Bash|PowerShell");
  const lin: Record<string, any> = {};
  registrarEnAjustes(lin, { ...mjs, plataforma: "linux" });
  assert.equal(lin.hooks.PreToolUse[0].matcher, "Bash|Read|Grep|Glob");
  // Ya registrado sólo para Bash (instalación anterior): se amplía una vez (PowerShell en Windows, leer y buscar en Linux). Lo de otros no cambia.
  const viejo = () => ({
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "node 'C:/h/destructive-guard.mjs'" }] }, { matcher: "Bash", hooks: [{ type: "command", command: "otro" }] }] },
    statusLine: { type: "command", command: "node 'C:/h/statusline-espejo.mjs'" },
  });
  const a: Record<string, any> = viejo();
  assert.equal(registrarEnAjustes(a, win), true);
  assert.deepEqual(a.hooks.PreToolUse.map((g: any) => g.matcher), ["Bash|PowerShell", "Bash"]);
  assert.equal(registrarEnAjustes(a, win), false, "idempotente");
  const b: Record<string, any> = viejo();
  assert.equal(registrarEnAjustes(b, { ...mjs, plataforma: "linux" }), true);
  assert.deepEqual(b.hooks.PreToolUse.map((g: any) => g.matcher), ["Bash|Read|Grep|Glob", "Bash"]);
  assert.equal(registrarEnAjustes(b, { ...mjs, plataforma: "linux" }), false, "idempotente");
});

test("CTX-51 comandoHook y statusLine: en Windows comillas dobles y sin bash -c; en Linux, comillas simples y bash -c como siempre", () => {
  const win = { carpeta: "C:\\Users\\Ana López\\.claude\\hooks", variante: "mjs", plataforma: "win32", node: "C:\\Program Files\\trama\\node.exe" } as const;
  // Sin comillas simples en ningún lado: cmd.exe no las entiende. Una ruta sin espacios queda sin comillas el intérprete.
  assert.equal(comandoHook("latido", "mjs", win.carpeta, win), `"C:/Program Files/trama/node.exe" "C:/Users/Ana López/.claude/hooks/latido.mjs"`);
  assert.equal(comandoHook("latido", "mjs", "C:\\h", { plataforma: "win32", node: "C:\\node\\node.exe" }), `C:/node/node.exe "C:/h/latido.mjs"`);
  assert.equal(comillasShell('a "b"', "win32"), `"a \\"b\\""`);
  assert.equal(comillasShell("it's", "linux"), `'it'\\''s'`);
  assert.equal(comandoHook("latido", "mjs", "/home/ana/.claude/hooks", { plataforma: "linux", node: "/opt/n o/node" }), `'/opt/n o/node' '/home/ana/.claude/hooks/latido.mjs'`);
  // El statusline de antes: en Windows lo encadena el espejo en Node (--comando); Linux sigue con `bash -c '…'`.
  const previo = () => ({ statusLine: { type: "command", command: `"C:/Users/Ana López/mi linea.cmd" --corta` } as Record<string, unknown> });
  const a = previo();
  assert.equal(registrarEnAjustes(a, win), true);
  const cmd = (a.statusLine as Record<string, string>).command!;
  assert.equal(cmd, `"C:/Program Files/trama/node.exe" "C:/Users/Ana López/.claude/hooks/statusline-espejo.mjs" --comando "\\"C:/Users/Ana López/mi linea.cmd\\" --corta"`);
  assert.doesNotMatch(cmd, /bash|'/);
  assert.equal(registrarEnAjustes(a, win), false, "idempotente");
  const l = previo();
  registrarEnAjustes(l, { carpeta: "/home/ana/.claude/hooks", variante: "mjs", plataforma: "linux" });
  assert.equal((l.statusLine as Record<string, string>).command, `node '/home/ana/.claude/hooks/statusline-espejo.mjs' bash -c '"C:/Users/Ana López/mi linea.cmd" --corta'`);
  // Pasar de .sh a .mjs en Windows con un espejo ya envuelto (comillas simples de antes o dobles): sólo cambia el principio.
  const viejo = { statusLine: { type: "command", command: `'C:/Program Files/x/node.exe' 'C:/h/statusline-espejo.sh' bash -c 'otro'` } };
  assert.equal(registrarEnAjustes(viejo, win), true);
  assert.equal(viejo.statusLine.command, `"C:/Program Files/trama/node.exe" "C:/Users/Ana López/.claude/hooks/statusline-espejo.mjs" bash -c 'otro'`);
});

test("CTX-50 registrarCompactacionEnAjustes: hook-compactando, resumen (startup|compact) y nota; pasa lo .sh a .mjs sin duplicar ni tocar lo ajeno", () => {
  const o: OpcionesRegistro = { ...mjs, plataforma: "linux", nota: { umbral: 850_000, umbralTarea: 600_000, base: 1_000_000 } };
  const a: Record<string, any> = {};
  assert.equal(registrarCompactacionEnAjustes(a, o), true);
  assert.deepEqual(a.hooks.PreCompact.map((g: any) => g.hooks[0].command), [`node '${HOOKS}/hook-compactando.mjs'`, `node '${HOOKS}/nota-compactar.mjs' --umbral 850000 --umbral-tarea 600000 --base 1000000`]);
  assert.deepEqual(a.hooks.PostCompact, [{ hooks: [{ type: "command", command: `node '${HOOKS}/hook-compactando.mjs'` }] }]);
  assert.deepEqual(a.hooks.SessionStart.map((g: any) => g.matcher), ["startup|compact", "compact"]);
  assert.equal(a.hooks.SessionStart[0].hooks[0].command, `node '${HOOKS}/resumen-modelos.mjs'`);
  assert.deepEqual(Object.keys(a.hooks).sort(), ["PostCompact", "PostToolUse", "PreCompact", "SessionStart", "UserPromptSubmit"]);
  assert.equal(registrarCompactacionEnAjustes(a, o), false, "idempotente");
  // nota apagada (null) la saca y deja el resto; sin la clave no la toca
  assert.equal(registrarCompactacionEnAjustes(a, { ...o, nota: undefined }), false);
  assert.equal(registrarCompactacionEnAjustes(a, { ...o, nota: null }), true);
  assert.ok(!JSON.stringify(a).includes("nota-compactar"));
  assert.ok(JSON.stringify(a).includes("hook-compactando.mjs") && JSON.stringify(a).includes("resumen-modelos.mjs"));
  // lo de antes en .sh pasa a .mjs en su lugar; lo del usuario queda
  const viejo: Record<string, any> = {
    hooks: {
      PreCompact: [{ hooks: [{ type: "command", command: "/r/app/scripts/hook-compactando.sh" }, { type: "command", command: "mio" }] }],
      PostCompact: [{ hooks: [{ type: "command", command: "/r/app/scripts/hook-compactando.sh" }] }],
      SessionStart: [{ hooks: [{ type: "command", command: "bash '/h/resumen-modelos.sh'", timeout: 10 }] }, { matcher: "resume", hooks: [{ type: "command", command: "otro" }] }],
    },
  };
  assert.equal(registrarCompactacionEnAjustes(viejo, { ...mjs, plataforma: "linux" }), true);
  assert.deepEqual(viejo.hooks.PreCompact[0].hooks.map((h: any) => h.command), [`node '${HOOKS}/hook-compactando.mjs'`, "mio"]);
  assert.equal(viejo.hooks.PostCompact.length, 1);
  assert.deepEqual(viejo.hooks.SessionStart.map((g: any) => [g.matcher, g.hooks[0].command]), [["startup|compact", `node '${HOOKS}/resumen-modelos.mjs'`], ["resume", "otro"]]);
  assert.throws(() => registrarCompactacionEnAjustes({ hooks: { PreCompact: {} } }, mjs), /no es una lista/);
});

test("hooksJsonAgy: la variante sh es exactamente el hooks.json del plugin", () => {
  assert.deepEqual(hooksJsonAgy("sh"), JSON.parse(readFileSync(path.join(MOTOR, "agy", "pa-worker", "hooks.json"), "utf8")));
  assert.match(JSON.stringify(hooksJsonAgy("mjs")), /node \.\/agy-pa\.mjs pre/);
  assert.doesNotMatch(JSON.stringify(hooksJsonAgy("mjs")), /bash|\.sh/);
});

test("registrarEnAjustes: en un settings vacío agrega el guard (PreToolUse/Bash, Read, Grep y Glob) y el statusline", () => {
  for (const [o, interprete, ext] of [[sh, "bash", "sh"], [mjs, "node", "mjs"]] as const) {
    const a: Record<string, unknown> = {};
    assert.equal(registrarEnAjustes(a, o), true);
    assert.deepEqual(a, {
      hooks: { PreToolUse: [{ matcher: "Bash|Read|Grep|Glob", hooks: [{ type: "command", command: `${interprete} '${HOOKS}/destructive-guard.${ext}'` }] }] },
      statusLine: { type: "command", command: `${interprete} '${HOOKS}/statusline-espejo.${ext}'` },
    });
    assert.equal(registrarEnAjustes(a, o), false, "idempotente");
  }
});

test("registrarEnAjustes: no pisa lo que hay; envuelve el statusline de la persona", () => {
  const a = {
    model: "opus",
    hooks: { PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "/usr/bin/otro.sh" }] }], Stop: [{ hooks: [{ type: "command", command: "x" }] }] },
    statusLine: { type: "command", command: "~/.claude/mi-linea.sh --corta", padding: 0 },
  };
  const antes = clon(a);
  assert.equal(registrarEnAjustes(a, mjs), true);
  assert.equal(a.model, "opus");
  assert.deepEqual(a.hooks.Stop, antes.hooks.Stop);
  assert.deepEqual(a.hooks.PreToolUse[0], antes.hooks.PreToolUse[0]);
  assert.equal(a.hooks.PreToolUse.length, 2);
  assert.equal(a.statusLine.command, `node '${HOOKS}/statusline-espejo.mjs' bash -c '~/.claude/mi-linea.sh --corta'`);
  assert.equal(a.statusLine.padding, 0);
  assert.equal(registrarEnAjustes(a, mjs), false);
});

test("registrarEnAjustes: comillas simples dentro del statusline original", () => {
  const a = { statusLine: { type: "command", command: "echo 'hola mundo'" } };
  registrarEnAjustes(a, sh);
  assert.equal(a.statusLine.command, `bash '${HOOKS}/statusline-espejo.sh' bash -c 'echo '\\''hola mundo'\\'''`);
});

test("registrarEnAjustes: un statusline que no es de tipo command o no tiene comando se deja como está", () => {
  const a: any = { statusLine: { type: "static", text: "hola" } };
  registrarEnAjustes(a, sh);
  assert.deepEqual(a.statusLine, { type: "static", text: "hola" });
  const b: any = { statusLine: { type: "command" } };
  registrarEnAjustes(b, sh);
  assert.deepEqual(b.statusLine, { type: "command" });
});

test("registrarEnAjustes: pasar de .sh a .mjs (y volver) cambia el comando en su lugar, sin duplicar", () => {
  const a: any = { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "/usr/bin/otro.sh" }, { type: "command", command: `bash '/viejo/destructive-guard.sh'`, timeout: 5 }] }] }, statusLine: { type: "command", command: `bash '/viejo/statusline-espejo.sh' bash -c 'mi linea'` } };
  assert.equal(registrarEnAjustes(a, mjs), true);
  assert.deepEqual(a.hooks.PreToolUse[0].hooks[1], { type: "command", command: `node '${HOOKS}/destructive-guard.mjs'`, timeout: 5 });
  assert.equal(a.hooks.PreToolUse[0].hooks[0].command, "/usr/bin/otro.sh");
  assert.equal(a.statusLine.command, `node '${HOOKS}/statusline-espejo.mjs' bash -c 'mi linea'`);
  assert.equal(registrarEnAjustes(a, mjs), false);
  assert.equal(registrarEnAjustes(a, sh), true);
  assert.equal(a.statusLine.command, `bash '${HOOKS}/statusline-espejo.sh' bash -c 'mi linea'`);
  // misma variante con otra ruta (otro checkout): no se toca, como el instalador de siempre
  const b: any = { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "bash '/otro/destructive-guard.sh'" }] }] }, statusLine: { type: "command", command: "bash '/otro/statusline-espejo.sh'" } };
  assert.equal(registrarEnAjustes(b, sh), false);
});

test("registrarEnAjustes: formas que no se pueden tocar sin adivinar tiran", () => {
  assert.throws(() => registrarEnAjustes({ hooks: [] }, sh), /hooks no es un objeto/);
  assert.throws(() => registrarEnAjustes({ hooks: { PreToolUse: {} } }, sh), /no es una lista/);
  assert.throws(() => registrarEnAjustes({ statusLine: "x" }, sh), /statusLine/);
  // lo raro dentro de PreToolUse se ignora al buscar (como el `?` de jq) y se agrega a la lista
  const a: any = { hooks: { PreToolUse: ["x", { hooks: "no" }, { hooks: [1, null] }] } };
  assert.equal(registrarEnAjustes(a, sh), true);
  assert.equal(a.hooks.PreToolUse.length, 4);
});

test("registrarEnArchivo: crea el settings, es idempotente y no toca un JSON roto", () => {
  conTemporal((dir) => {
    const settings = path.join(dir, "sub", "settings.json");
    const o = { ...mjs, ...deAca, carpeta: path.join(dir, "hooks") };
    const r1 = registrarEnArchivo(settings, o);
    assert.equal(r1.estado, "registrado");
    const texto = readFileSync(settings, "utf8");
    assert.equal(texto.endsWith("}\n"), true);
    assert.equal(texto.includes("\r"), false);
    assert.equal(JSON.parse(texto).hooks.PreToolUse[0].matcher, process.platform === "win32" ? "Bash|PowerShell" : "Bash|Read|Grep|Glob");
    assert.equal(registrarEnArchivo(settings, o).estado, "ya");
    assert.equal(readFileSync(settings, "utf8"), texto, "la segunda corrida no reescribe");
    writeFileSync(settings, "{roto");
    const r3 = registrarEnArchivo(settings, o);
    assert.equal(r3.estado, "invalido");
    assert.equal(readFileSync(settings, "utf8"), "{roto");
    writeFileSync(settings, "[1]");
    assert.equal(registrarEnArchivo(settings, o).estado, "invalido");
    writeFileSync(settings, "  \n");
    assert.equal(registrarEnArchivo(settings, o).estado, "registrado", "un archivo vacío es como uno nuevo");
  });
});

test("registrarEnArchivo: deja una copia fechada la primera vez y no pisa una anterior", () => {
  conTemporal((dir) => {
    const settings = path.join(dir, "settings.json");
    writeFileSync(settings, JSON.stringify({ model: "opus" }));
    const o = { ...sh, ...deAca, carpeta: path.join(dir, "hooks") };
    const r = registrarEnArchivo(settings, o, new Date(2026, 9, 27, 12));
    assert.equal(r.estado, "registrado");
    assert.equal((r as { copia?: string }).copia, `${settings}.trama-bak-20261027`);
    assert.deepEqual(JSON.parse(readFileSync(`${settings}.trama-bak-20261027`, "utf8")), { model: "opus" });
    // pasar a .mjs el mismo día: la copia de hoy (la original) no se pisa
    registrarEnArchivo(settings, { ...o, variante: "mjs" }, new Date(2026, 9, 27, 18));
    assert.deepEqual(JSON.parse(readFileSync(`${settings}.trama-bak-20261027`, "utf8")), { model: "opus" });
    assert.deepEqual(readdirSync(dir).filter((n) => n.includes("bak")), ["settings.json.trama-bak-20261027"]);
    assert.equal(readdirSync(dir).some((n) => n.includes(".tmp.")), false, "no quedan temporales");
  });
});

test("registrarEnArchivo: un settings vacío ({}) no deja copia", () => {
  conTemporal((dir) => {
    const settings = path.join(dir, "settings.json");
    writeFileSync(settings, "{}");
    registrarEnArchivo(settings, { ...sh, ...deAca, carpeta: dir });
    assert.equal(readdirSync(dir).some((n) => n.includes("bak")), false);
  });
});

test("registrarEnArchivo: si el settings es un enlace escribe el archivo real y conserva el modo", { skip: soloPosix("symlinks y modos") }, () => {
  conTemporal((dir) => {
    const real = path.join(dir, "dotfiles", "settings.json");
    mkdirSync(path.dirname(real));
    writeFileSync(real, JSON.stringify({ env: { A: "1" } }));
    chmodSync(real, 0o600);
    const enlace = path.join(dir, "settings.json");
    symlinkSync(real, enlace);
    const r = registrarEnArchivo(enlace, { ...mjs, ...deAca, carpeta: dir });
    assert.equal(r.estado, "registrado");
    assert.equal(lstatSync(enlace).isSymbolicLink(), true, "el enlace sigue siendo un enlace");
    assert.equal(existsSync(real), true);
    assert.equal(JSON.parse(readFileSync(real, "utf8")).hooks.PreToolUse.length, 1);
    assert.equal(statSync(real).mode & 0o777, 0o600);
    const nuevo = path.join(dir, "nuevo", "settings.json");
    registrarEnArchivo(nuevo, { ...mjs, ...deAca, carpeta: dir });
    assert.equal(statSync(nuevo).mode & 0o777, 0o600, "un settings nuevo no sale legible por todos");
  });
});

// El filtro de jq de instalar-producto.sh es la referencia de la variante .sh: el resultado del port tiene que ser el mismo.
function filtroJq(): string {
  const texto = readFileSync(path.join(MOTOR, "scripts", "instalar-producto.sh"), "utf8");
  const m = /nuevo="\$\(jq --arg guard "\$guard" --arg espejo "\$espejo" '([\s\S]*?)' "\$CFG"\)"/.exec(texto);
  assert.ok(m, "no encontré el filtro de jq en instalar-producto.sh");
  return m[1]!;
}
const hayJq = () => spawnSync("jq", ["--version"], { encoding: "utf8" }).status === 0;

test("registrarEnAjustes (sh) da lo mismo que el jq de instalar-producto.sh", { skip: soloPosix("jq") || (!hayJq() && "sin jq") }, () => {
  const filtro = filtroJq();
  const guard = `${HOOKS}/destructive-guard.sh`;
  const espejo = `${HOOKS}/statusline-espejo.sh`;
  const entradas: unknown[] = [
    {},
    { model: "opus", permissions: { allow: ["Bash(ls:*)"] } },
    { hooks: {} },
    { hooks: { PreToolUse: [] } },
    { hooks: { PreToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "x" }] }], Stop: [] } },
    { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "bash '/otro/destructive-guard.sh'" }] }] } },
    { statusLine: { type: "command", command: "mi-linea --x" } },
    // Guard registrado antes sólo para Bash (solo y en un grupo con hooks ajenos).
    { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "bash '/otro/destructive-guard.sh'" }] }] } },
    { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "x" }, { type: "command", command: "bash '/otro/destructive-guard.sh'" }] }] } },
    { statusLine: { command: "mi-linea 'con comillas'", padding: 2 } },
    { statusLine: { type: "command", command: "bash '/otro/statusline-espejo.sh' bash -c 'x'" } },
    { statusLine: { type: "command", command: "" } },
    { statusLine: { type: "static" } },
    { statusLine: null },
    { hooks: { PreToolUse: [{ hooks: "no" }] }, statusLine: { type: "command", command: "a" } },
  ];
  for (const e of entradas) {
    const r = spawnSync("jq", ["--arg", "guard", guard, "--arg", "espejo", espejo, filtro], { input: JSON.stringify(e), encoding: "utf8" });
    assert.equal(r.status, 0, `jq falló con ${JSON.stringify(e)}: ${r.stderr}`);
    const esperado = JSON.parse(r.stdout);
    const a = clon(e) as Record<string, unknown>;
    registrarEnAjustes(a, sh);
    assert.deepEqual(a, esperado, `entrada ${JSON.stringify(e)}`);
    assert.equal(JSON.stringify(a), JSON.stringify(esperado), "mismo orden de claves");
  }
});
