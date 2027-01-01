// `tablero` no le manda al celular lo que no debe: con un TABLERO_DIR propio no habla con el panel de verdad, avisa cuando una
// pregunta no se puede mandar y un PROBAR nuevo no cae en un item ya contestado «anda». Los mismos casos con el CLI TS y el Python.
// Acá NO sale nada a la red: cada hijo arranca con `fetch` (TS) o `connect` (Python) cambiados por uno que anota el intento y falla;
// sólo se deja pasar al panel de juguete de 127.0.0.1. Así los casos se pueden correr contra un tablero que todavía tenga el defecto.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { POSIX } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";
import { estadoHilos, vistaTablero } from "../electron/rutas.ts";

const TMP = carpetaTemporal("hilos-guardas-");
const CLI = fileURLToPath(new URL("../../motor/bin/tablero", import.meta.url));
const hayCli = POSIX && existsSync(CLI);
const CLI_TS = fileURLToPath(new URL("../dist-electron/cli/tablero.js", import.meta.url));

// GUARDAS_CASA hace de home «del sistema» (el que no sale de $HOME): así se prueba el ~/tablero de siempre sin tocar el real.
const PRECARGA = path.join(TMP, "sin-red.mjs");
writeFileSync(PRECARGA, `
import { appendFileSync } from "node:fs";
import os from "node:os";
const de_verdad = globalThis.fetch;
globalThis.fetch = (url, o) => {
  if (String(url).startsWith("http://127.0.0.1:")) return de_verdad(url, o);
  appendFileSync(process.env.GUARDAS_RED, String(url) + "\\n");
  return Promise.reject(new Error("sin red"));
};
if (process.env.GUARDAS_CASA) {
  const info = os.userInfo();
  os.userInfo = () => ({ ...info, homedir: process.env.GUARDAS_CASA });
}
`);
const ENVOLTORIO = path.join(TMP, "sin_red.py");
writeFileSync(ENVOLTORIO, `
import os, runpy, socket, sys
_conectar = socket.socket.connect
def connect(s, destino):
    if s.family == socket.AF_UNIX or destino[0] == "127.0.0.1":
        return _conectar(s, destino)
    with open(os.environ["GUARDAS_RED"], "a") as f:
        f.write("%s:%s\\n" % destino[:2])
    raise OSError("sin red")
socket.socket.connect = connect
if os.environ.get("GUARDAS_CASA"):
    import pwd
    _info = pwd.getpwuid
    class Falso:
        pw_dir = os.environ["GUARDAS_CASA"]
    pwd.getpwuid = lambda uid: Falso()
sys.argv = sys.argv[1:]
runpy.run_path(sys.argv[0], run_name="__main__")
`);

const pedidos: { metodo: string; url: string; cuerpo: any }[] = [];
let rechazo = ""; // si tiene texto, el panel de juguete contesta 400 con ese error
let urlPanel = "";
const servidor = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    pedidos.push({ metodo: req.method ?? "", url: req.url ?? "", cuerpo: raw ? JSON.parse(raw) : null });
    const no = rechazo && req.method === "POST";
    res.writeHead(no ? 400 : 200, { "Content-Type": "application/json" });
    res.end(no ? JSON.stringify({ error: rechazo }) : req.method === "GET" ? "[]" : "{}");
  });
});
before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", () => ok()));
  urlPanel = `http://127.0.0.1:${(servidor.address() as { port: number }).port}`;
});
after(() => {
  servidor.closeAllConnections();
  servidor.close();
  rmSync(TMP, { recursive: true, force: true });
});

let n = 0;
/** Un entorno limpio: HOME de mentira y sin ninguna variable del tablero heredada. */
function entorno(rt: "ts" | "py") {
  const casa = path.join(TMP, `${rt}-${++n}`);
  mkdirSync(casa);
  const env: NodeJS.ProcessEnv = {
    ...process.env, HOME: casa, USERPROFILE: casa, PA_STATE: path.join(casa, "pa"), PROYECTOS_REGISTRY: path.join(casa, "registry.json"),
    TRAMA_TABLERO: rt, TRAMA_DUENO: "Ana", GUARDAS_RED: path.join(casa, "red.log"),
    LOCALAPPDATA: path.join(casa, "AppData", "Local"),
  };
  for (const k of ["HILOS_STATE", "TABLERO_DIR", "TABLERO_VISTA", "TABLERO_PANEL", "TABLERO_PANEL_URL", "GUARDAS_CASA"]) delete env[k];
  return { casa, env };
}

function correr(rt: "ts" | "py", env: NodeJS.ProcessEnv, args: string[]) {
  return new Promise<{ rc: number | null; out: string; err: string }>((resolver) => {
    const p = rt === "ts"
      ? spawn(process.execPath, ["--import", pathToFileURL(PRECARGA).href, CLI_TS, ...args], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] })
      : spawn("python3", [ENVOLTORIO, CLI, ...args], { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (c) => { out += c; });
    p.stderr.on("data", (c) => { err += c; });
    p.on("close", (rc) => resolver({ rc, out: out.trim(), err: err.trim() }));
  });
}

const items = (dir: string): any[] =>
  readFileSync(path.join(dir, "items.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const red = (env: NodeJS.ProcessEnv) => (existsSync(env.GUARDAS_RED!) ? readFileSync(env.GUARDAS_RED!, "utf8") : "");

const pregunta = (...opciones: string[]) => [
  "agregar", "--columna", "espera-dueno", "--tipo", "pregunta", ...opciones.flatMap((o) => ["--opcion", o]), "--defecto", "a",
  "--", "¿De qué color va el botón?",
];

/** Todo lo que habla con el panel: mandar, traer (listar, resumen, respuestas) y retirar (cerrar un item ya enviado). */
async function usarTodo(rt: "ts" | "py", env: NodeJS.ProcessEnv, dir: string) {
  const a = await correr(rt, env, pregunta("Azul", "Gris"));
  assert.equal(a.rc, 0, a.err);
  for (const args of [["listar"], ["resumen"], ["respuestas"]]) await correr(rt, env, args);
  const enviado = items(dir).map((it) => ({ ...it, panel: "enviado" }));
  writeFileSync(path.join(dir, "items.jsonl"), enviado.map((it) => JSON.stringify(it) + "\n").join(""));
  assert.equal((await correr(rt, env, ["cerrar", a.out])).rc, 0);
}

for (const rt of ["ts", "py"] as const) {
  const opts = { skip: rt === "py" && !hayCli };

  test(`[${rt}] con un TABLERO_DIR propio no se habla con el panel de verdad: ni mandar, ni traer, ni retirar`, opts, async () => {
    const { casa, env } = entorno(rt);
    const dir = path.join(casa, "de-prueba");
    await usarTodo(rt, { ...env, TABLERO_DIR: dir }, dir);
    assert.equal(red(env), "");
  });

  test(`[${rt}] con un HOME de mentira y sin TABLERO_DIR tampoco`, opts, async () => {
    const { casa, env } = entorno(rt);
    await usarTodo(rt, env, path.join(casa, "tablero"));
    assert.equal(red(env), "");
  });

  /** El ~/tablero de siempre de una casa de mentira, con `panel` puesto (o no) en Ajustes. */
  const deSiempre = (panel?: string, activo = true) => {
    const { casa, env } = entorno(rt);
    if (panel !== undefined) {
      const estado = estadoHilos(env, casa);
      mkdirSync(estado, { recursive: true });
      writeFileSync(path.join(estado, "preferencias.json"), JSON.stringify({ sinContestar: { activo, minutos: 30, panel } }));
    }
    pedidos.length = 0;
    return { casa, dir: path.join(casa, "tablero"), env: { ...env, GUARDAS_CASA: casa } as NodeJS.ProcessEnv };
  };
  const caido = (casa: string, env: NodeJS.ProcessEnv) => existsSync(path.join(path.dirname(vistaTablero(env, casa)), "panel-caido"));

  for (const [caso, panel] of [["sin nada en Ajustes", undefined], ["con la dirección vacía", ""], ["con una dirección que no vale", "ftp://panel.example"]] as const) {
    test(`[${rt}] el ~/tablero de siempre ${caso}: ni un pedido, ni un aviso, ni la marca de caído`, opts, async () => {
      const { casa, dir, env } = deSiempre(panel);
      const r = await correr(rt, env, pregunta("Azul", "x".repeat(41)));
      assert.deepEqual([r.rc, r.err], [0, ""]);
      const t = await correr(rt, env, ["respuestas"]);
      assert.deepEqual([t.rc, t.out, t.err], [0, "sin panel configurado: no hay respuestas que traer", ""]);
      writeFileSync(path.join(dir, "items.jsonl"), "");
      await usarTodo(rt, env, dir);
      assert.equal(red(env), "");
      assert.equal(pedidos.length, 0);
      assert.equal(caido(casa, env), false);
    });
  }

  test(`[${rt}] con la dirección de Ajustes se manda ahí, aunque el aviso de «sin contestar» esté apagado`, opts, async () => {
    const { dir, env } = deSiempre(`${urlPanel}/`, false);
    const r = await correr(rt, env, pregunta("Azul", "Gris"));
    assert.deepEqual([r.rc, r.err], [0, ""]);
    assert.deepEqual(pedidos.map((p) => `${p.metodo} ${p.url}`), ["POST /api/decisiones"]);
    assert.equal(items(dir)[0].panel, "enviado");
    assert.equal(red(env), "");
  });

  test(`[${rt}] la de Ajustes no vale para un TABLERO_DIR propio`, opts, async () => {
    const { casa, env } = deSiempre(urlPanel);
    const dir = path.join(casa, "de-prueba");
    await usarTodo(rt, { ...env, TABLERO_DIR: dir }, dir);
    assert.equal(pedidos.length, 0);
  });

  test(`[${rt}] TABLERO_PANEL_URL gana a la de Ajustes y TABLERO_PANEL=0 apaga las dos`, opts, async () => {
    const { dir, env } = deSiempre("http://panel.example:8787");
    assert.equal((await correr(rt, { ...env, TABLERO_PANEL_URL: urlPanel }, pregunta("Azul", "Gris"))).rc, 0);
    assert.equal(pedidos.length, 1);
    assert.equal(red(env), "");
    pedidos.length = 0;
    writeFileSync(path.join(dir, "items.jsonl"), "");
    await usarTodo(rt, { ...env, TABLERO_PANEL_URL: urlPanel, TABLERO_PANEL: "0" }, dir);
    await usarTodo(rt, { ...env, TABLERO_PANEL: "0" }, dir);
    assert.equal(pedidos.length, 0);
    assert.equal(red(env), "");
  });

  const juguete = () => {
    const { casa, env } = entorno(rt);
    const dir = path.join(casa, "tablero-de-prueba");
    pedidos.length = 0;
    return { dir, env: { ...env, TABLERO_DIR: dir, TABLERO_PANEL_URL: urlPanel } };
  };

  for (const [caso, mala, motivo] of [
    ["larga", "x".repeat(41), /opción b .*41 letras y el tope es 40/],
    ["con un carácter de control", "Con\x01control", /opción b .*caracteres de control/],
  ] as const) {
    test(`[${rt}] agregar con una opción ${caso}: dice cuál y por qué, la guarda y no la da por mandada`, opts, async () => {
      const { dir, env } = juguete();
      const r = await correr(rt, env, pregunta("Sí", mala));
      assert.equal(r.rc, 0, r.err);
      assert.match(r.err, /NO se mandó al celular/);
      assert.match(r.err, motivo);
      assert.equal(pedidos.length, 0);
      assert.equal(items(dir)[0].opciones.length, 2);
      assert.equal(items(dir)[0].panel, undefined);
    });
  }

  test(`[${rt}] 40 letras, comas, punto y coma y comillas entran`, opts, async () => {
    const { dir, env } = juguete();
    const r = await correr(rt, env, pregunta("Sí, ya; \"ahora\"", "é".repeat(40)));
    assert.equal(r.err, "");
    assert.equal(pedidos.length, 1);
    assert.equal(items(dir)[0].panel, "enviado");
  });

  test(`[${rt}] más de 10 opciones: avisa al pasar a espera-dueno y no manda`, opts, async () => {
    const { dir, env } = juguete();
    const once = Array.from({ length: 11 }, (_, i) => `Opción ${i}`);
    const a = await correr(rt, env, ["agregar", "--columna", "ideas", "--tipo", "pregunta", ...once.flatMap((o) => ["--opcion", o]), "--defecto", "a", "--", "Muchas opciones"]);
    const r = await correr(rt, env, ["mover", a.out, "--columna", "espera-dueno"]);
    assert.equal(r.rc, 0, r.err);
    assert.match(r.err, /11 opciones y el tope es 10/);
    assert.equal(pedidos.length, 0);
    assert.equal(items(dir)[0].panel, undefined);
  });

  test(`[${rt}] si el panel contesta 400 se repite su motivo y no queda como mandada`, opts, async () => {
    const { dir, env } = juguete();
    rechazo = "opciones: algo nuevo que no entra";
    try {
      const r = await correr(rt, env, pregunta("Sí", "No"));
      assert.equal(r.rc, 0, r.err);
      assert.match(r.err, /NO se mandó al celular: el panel contestó 400: opciones: algo nuevo que no entra/);
      assert.equal(items(dir)[0].panel, undefined);
    } finally {
      rechazo = "";
    }
  });

  test(`[${rt}] un PROBAR nuevo no cae en un item ya contestado «anda»: abre otro`, opts, async () => {
    const { dir, env } = juguete();
    const probar = async (texto: string, clave: string) => {
      const r = await correr(rt, env, ["probar", "demo", texto, "--plataforma", "linux", "--clave", clave]);
      assert.equal(r.rc, 0, r.err);
      return r.out;
    };
    const uno = await probar("mirar el botón", "pa:1:p1");
    assert.equal((await correr(rt, env, ["responder", uno, "--no-anda"])).rc, 0);
    assert.equal(await probar("mirar el aviso", "pa:2:p1"), uno, "con «no anda» sigue juntando en el mismo");
    assert.equal((await correr(rt, env, ["responder", uno, "--anda"])).rc, 0);
    assert.equal(await probar("mirar el botón", "pa:1:p1"), uno, "el mismo renglón sin cambios no es nuevo");
    const dos = await probar("mirar la lista", "pa:3:p1");
    assert.notEqual(dos, uno);
    assert.equal(await probar("mirar el botón, ahora en oscuro", "pa:1:p1"), dos, "el renglón cambiado es algo nuevo para probar");
    assert.equal(await probar("otro más", "pa:4:p1"), dos);
    const [viejo, nuevo] = items(dir);
    assert.deepEqual(viejo.renglones.map((r: { texto: string }) => r.texto), ["mirar el botón", "mirar el aviso"]);
    assert.deepEqual(nuevo.renglones.map((r: { texto: string }) => r.texto), ["mirar la lista", "mirar el botón, ahora en oscuro", "otro más"]);
  });
}
