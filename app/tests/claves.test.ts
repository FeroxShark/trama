// Las API keys de DeepSeek Harness (electron/claves.ts): `claves.env` en 0600, sólo los nombres que se conocen, sin pisar lo que
// ya está en el entorno, y nada de la key de vuelta hacia la interfaz.
import { test, after } from "node:test";
import { soloPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { analizarClaves, conClaves, guardarClave, guardarClavesMcp, guardarLineaSuelta, hayClaves, leerClaves, rutaClaves } from "../electron/claves.ts";
import { cambiarIdioma, textoMain } from "../src/i18n/index.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("trama-claves-");
after(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;
const nueva = () => path.join(tmp, `c${++n}`, "trama", "claves.env");
const enEs = (s: string) => {
  cambiarIdioma("es");
  try {
    return textoMain(s);
  } finally {
    cambiarIdioma("en");
  }
};

test("la ruta sale de XDG_CONFIG_HOME, de ~/.config o de TRAMA_CLAVES", { skip: soloPosix("la ruta de claves.env en Windows sale de %LOCALAPPDATA%") }, () => {
  assert.equal(rutaClaves({ XDG_CONFIG_HOME: "/x/cfg" }), "/x/cfg/trama/claves.env");
  assert.equal(rutaClaves({ HOME: "/home/u" }), "/home/u/.config/trama/claves.env");
  assert.equal(rutaClaves({ TRAMA_CLAVES: "/t/c.env", HOME: "/h" }), "/t/c.env");
});

test("analizar: sólo los nombres conocidos, sin comillas ni export, ignorando lo roto", () => {
  const r = analizarClaves(["# nota", "OPENCODE_API_KEY=abc123", "export DEEPSEEK_API_KEY=\"sk-1\"", "OTRA=1", "DEEPSEEK_API_KEY=", "roto", ""].join("\n"));
  assert.deepEqual(r, { OPENCODE_API_KEY: "abc123", DEEPSEEK_API_KEY: "sk-1" });
  assert.deepEqual(analizarClaves("OPENCODE_API_KEY=a\r\nDEEPSEEK_API_KEY=b\r\n"), { OPENCODE_API_KEY: "a", DEEPSEEK_API_KEY: "b" });
});

test("guardar crea la carpeta en 0700 y el archivo en 0600, con una línea por key", { skip: soloPosix("modos 0600/0700") }, async () => {
  const ruta = nueva();
  await guardarClave("OPENCODE_API_KEY", "oc-secreta", ruta);
  assert.equal(readFileSync(ruta, "utf8"), "OPENCODE_API_KEY=oc-secreta\n");
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  assert.equal(statSync(path.dirname(ruta)).mode & 0o777, 0o700);
  const r = await guardarClave("DEEPSEEK_API_KEY", " sk-1 ", ruta);
  assert.deepEqual(r, { OPENCODE_API_KEY: true, DEEPSEEK_API_KEY: true, ARTIFICIAL_ANALYSIS_API_KEY: false, NVIDIA_API_KEY: false } satisfies Record<string, boolean>);
  assert.equal(readFileSync(ruta, "utf8"), "OPENCODE_API_KEY=oc-secreta\nDEEPSEEK_API_KEY=sk-1\n");
  assert.deepEqual(await leerClaves(ruta), { OPENCODE_API_KEY: "oc-secreta", DEEPSEEK_API_KEY: "sk-1" });
});

test("guardar sobre un archivo con permisos de más lo deja en 0600 y no pierde nada ajeno al formato", { skip: soloPosix("modos 0600") }, async () => {
  const ruta = nueva();
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, "DEEPSEEK_API_KEY=viejo\n", { mode: 0o644 });
  await guardarClave("DEEPSEEK_API_KEY", "nuevo", ruta);
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  assert.equal(readFileSync(ruta, "utf8"), "DEEPSEEK_API_KEY=nuevo\n");
});

test("borrar con null saca la línea y deja el archivo vacío cuando era la última", { skip: soloPosix("modos 0600") }, async () => {
  const ruta = nueva();
  await guardarClave("OPENCODE_API_KEY", "a", ruta);
  await guardarClave("DEEPSEEK_API_KEY", "b", ruta);
  assert.deepEqual(await guardarClave("OPENCODE_API_KEY", null, ruta), { OPENCODE_API_KEY: false, DEEPSEEK_API_KEY: true, ARTIFICIAL_ANALYSIS_API_KEY: false, NVIDIA_API_KEY: false });
  assert.equal(readFileSync(ruta, "utf8"), "DEEPSEEK_API_KEY=b\n");
  await guardarClave("DEEPSEEK_API_KEY", null, ruta);
  assert.equal(readFileSync(ruta, "utf8"), "");
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
});

test("rechaza un nombre desconocido o un valor con espacios/comillas sin escribir nada", async () => {
  const ruta = nueva();
  await assert.rejects(guardarClave("PATH", "x", ruta), (e) => /no se conoce|desconoc|PATH/i.test(enEs((e as Error).message)) || /PATH/.test(enEs((e as Error).message)));
  for (const malo of ["a b", 'a"b', "a\nb", "", "   "]) await assert.rejects(guardarClave("OPENCODE_API_KEY", malo, ruta));
  assert.deepEqual(await leerClaves(ruta), {});
  assert.throws(() => statSync(ruta));
});

test("sin archivo no hay claves; hayClaves cuenta también las del entorno y no devuelve valores", () => {
  assert.deepEqual(hayClaves({}, {}), { OPENCODE_API_KEY: false, DEEPSEEK_API_KEY: false, ARTIFICIAL_ANALYSIS_API_KEY: false, NVIDIA_API_KEY: false });
  assert.deepEqual(hayClaves({ OPENCODE_API_KEY: "x" }, { DEEPSEEK_API_KEY: "y" }), { OPENCODE_API_KEY: true, DEEPSEEK_API_KEY: true, ARTIFICIAL_ANALYSIS_API_KEY: false, NVIDIA_API_KEY: false });
});

test("conClaves: lo ya puesto en el entorno gana", () => {
  const e = conClaves({ OPENCODE_API_KEY: "del-entorno", PATH: "/bin" }, { OPENCODE_API_KEY: "del-archivo", DEEPSEEK_API_KEY: "ds" });
  assert.equal(e.OPENCODE_API_KEY, "del-entorno");
  assert.equal(e.DEEPSEEK_API_KEY, "ds");
  assert.equal(e.PATH, "/bin");
});

test("la key de Artificial Analysis se guarda como las otras, se cuenta como presente y no pasa al entorno de los líderes", { skip: soloPosix("modos 0600") }, async () => {
  const ruta = nueva();
  const hay = await guardarClave("ARTIFICIAL_ANALYSIS_API_KEY", "aa-secreta", ruta);
  assert.equal(hay.ARTIFICIAL_ANALYSIS_API_KEY, true);
  assert.equal(statSync(ruta).mode & 0o777, 0o600);
  assert.deepEqual(await leerClaves(ruta), { ARTIFICIAL_ANALYSIS_API_KEY: "aa-secreta" });
  assert.equal(conClaves({}, await leerClaves(ruta)).ARTIFICIAL_ANALYSIS_API_KEY, undefined);
  await guardarClave("ARTIFICIAL_ANALYSIS_API_KEY", null, ruta);
  assert.deepEqual(await leerClaves(ruta), {});
});


test("guardar y borrar claves conserva reportes, comentarios y líneas ajenas", async () => {
  const ruta = nueva();
  mkdirSync(path.dirname(ruta), { recursive: true });
  const ajenas = "# conservar\r\nTRAMA_REPORTES_CLAVE=valor-de-prueba\r\nOTRA=valor\nlinea sin formato\n";
  writeFileSync(ruta, ajenas + "OPENCODE_API_KEY=vieja\n");
  await guardarClave("OPENCODE_API_KEY", "nueva", ruta);
  assert.ok(readFileSync(ruta, "utf8").startsWith(ajenas));
  await guardarClavesMcp({ MCP_PRUEBA__E_TOKEN: "prueba" }, ruta);
  await guardarClave("OPENCODE_API_KEY", null, ruta);
  await guardarClavesMcp({ MCP_PRUEBA__E_TOKEN: null }, ruta);
  assert.equal(readFileSync(ruta, "utf8"), ajenas);
});

test("varias escrituras a la vez no pierden ninguna clave", async () => {
  const ruta = nueva();
  await Promise.all([
    guardarClave("OPENCODE_API_KEY", "a", ruta),
    guardarClave("DEEPSEEK_API_KEY", "b", ruta),
    guardarClavesMcp({ MCP_X__E_TOKEN: "c" }, ruta),
    guardarLineaSuelta("SUELTA", "d", ruta),
    guardarClave("NVIDIA_API_KEY", "e", ruta),
  ]);
  const lineas = readFileSync(ruta, "utf8").trim().split("\n").sort();
  assert.deepEqual(lineas, ["DEEPSEEK_API_KEY=b", "MCP_X__E_TOKEN=c", "NVIDIA_API_KEY=e", "OPENCODE_API_KEY=a", "SUELTA=d"]);
});

test("cortar el proceso en medio de las escrituras deja el archivo entero, y el temporal que quede se saca", async () => {
  const ruta = nueva();
  const largo = "x".repeat(200_000);
  await guardarLineaSuelta("LARGA", largo, ruta);
  const modulo = new URL("../electron/claves.ts", import.meta.url).href;
  const hijo = spawn(process.execPath, ["--input-type=module", "-e", `const c = await import(${JSON.stringify(modulo)}); for (let i = 0; ; i++) { await c.guardarLineaSuelta("VUELTA", String(i), ${JSON.stringify(ruta)}); process.stdout.write("."); }`], { stdio: ["ignore", "pipe", "inherit"], windowsHide: true });
  await once(hijo.stdout!, "data");
  const fin = once(hijo, "exit");
  hijo.kill("SIGKILL");
  await fin;
  const quedo = readFileSync(ruta, "utf8");
  assert.ok(quedo.startsWith(`LARGA=${largo}\n`), "la línea larga sigue entera");
  assert.match(quedo.slice(largo.length + 7), /^VUELTA=\d+\n$/);
  writeFileSync(`${ruta}.trama-1-viejo.tmp`, "resto");
  await guardarLineaSuelta("VUELTA", "fin", ruta);
  assert.deepEqual(readdirSync(path.dirname(ruta)), ["claves.env"]);
});

test("si claves.env está pero no se puede leer, guardar falla, lo dice y no lo pisa", { skip: soloPosix("permisos 0000") || (process.getuid?.() === 0 && "root lee igual") }, async () => {
  const ruta = nueva();
  await guardarClave("DEEPSEEK_API_KEY", "sk-de-mentira", ruta);
  const antes = readFileSync(ruta, "utf8");
  chmodSync(ruta, 0o000);
  const loDice = (e: Error) => /No pude leer las claves guardadas \(EACCES\)/.test(enEs(e.message));
  try {
    await assert.rejects(leerClaves(ruta), loDice);
    await assert.rejects(guardarClave("OPENCODE_API_KEY", "oc-de-mentira", ruta), loDice);
    await assert.rejects(guardarClavesMcp({ MCP_X__E_TOKEN: "t" }, ruta), loDice);
    await assert.rejects(guardarLineaSuelta("OTRA", "v", ruta), loDice);
  } finally {
    chmodSync(ruta, 0o600);
  }
  assert.equal(readFileSync(ruta, "utf8"), antes);
  assert.deepEqual(await leerClaves(path.join(path.dirname(ruta), "no-existe.env")), {});
});

