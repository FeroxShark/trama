// `tablero` y el panel del Dell: agregar/mover mandan las decisiones con opciones (POST una vez, marcadas
// `panel: enviado`), `respuestas` (y resumen/listar) traen lo que el usuario tocó y lo guardan, y un panel
// caído no frena ni cambia la salida. Usa un servidor HTTP falso en 127.0.0.1 y corre el CLI con el runtime
// TS (por defecto) y con el Python (TRAMA_TABLERO=py): los mismos casos en los dos.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POSIX } from "./plataforma.ts";

const TMP = mkdtempSync(path.join(os.tmpdir(), "hilos-decisiones-"));
const DIR = path.join(TMP, "tablero");
const CLI = fileURLToPath(new URL("../../motor/bin/tablero", import.meta.url));
const hayCli = POSIX && existsSync(CLI);
const ORIGEN = os.hostname().toLowerCase().includes("laptop") ? "laptop" : "pc";
// Con TABLERO_DIR y sin TABLERO_VISTA, la marca `panel-caido` cae adentro de DIR (no en el estado real).
const MARCA = path.join(DIR, "panel-caido");

type Pedido = { metodo: string; url: string; cuerpo: any };
const pedidos: Pedido[] = [];
let respuestasGet: unknown[] = [];
let colgado = false;       // el panel recibe pero no contesta: prueba el timeout
let urlPanel = "";

const servidor = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    pedidos.push({ metodo: req.method ?? "", url: req.url ?? "", cuerpo: raw ? JSON.parse(raw) : null });
    if (colgado) return;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(req.method === "GET" ? JSON.stringify(respuestasGet) : "{}");
  });
});

before(async () => {
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", () => ok()));
  const puerto = (servidor.address() as { port: number }).port;
  urlPanel = `http://127.0.0.1:${puerto}`;
});
after(() => {
  servidor.closeAllConnections();
  servidor.close();
  rmSync(TMP, { recursive: true, force: true });
});

// Async a propósito: un spawnSync bloquearía el mismo proceso que atiende el servidor falso.
function correr(runtime: "ts" | "py", args: string[], extra: Record<string, string> = {}) {
  const env: NodeJS.ProcessEnv = {
    ...process.env, TABLERO_DIR: DIR, PA_STATE: path.join(TMP, "pa"), PROYECTOS_REGISTRY: path.join(TMP, "registry.json"),
    TRAMA_TABLERO: runtime, TABLERO_PANEL: "1", TABLERO_PANEL_URL: urlPanel, ...extra,
  };
  delete env.TABLERO_VISTA;
  return new Promise<{ rc: number | null; out: string; err: string; ms: number }>((resolver) => {
    const t0 = Date.now();
    const p = spawn(CLI, args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (c) => { out += c; });
    p.stderr.on("data", (c) => { err += c; });
    p.on("close", (rc) => resolver({ rc, out: out.trim(), err: err.trim(), ms: Date.now() - t0 }));
  });
}

function items(): any[] {
  const ruta = path.join(DIR, "items.jsonl");
  if (!existsSync(ruta)) return [];
  return readFileSync(ruta, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
}
const itemDe = (id: number) => items().find((it) => it.id === id);
const posts = (ruta: string) => pedidos.filter((p) => p.metodo === "POST" && p.url === ruta);

const PREGUNTA = ["--columna", "espera-dueno", "--tipo", "pregunta", "--opcion", "Sí, publicar", "--opcion", "No, esperar", "--defecto", "a"];

for (const rt of ["ts", "py"] as const) {
  test(`[${rt}] agregar con opciones en espera-dueno: llega 1 POST con el JSON del contrato y queda panel: enviado`, { skip: !hayCli }, async () => {
    pedidos.length = 0;
    const r = await correr(rt, ["agregar", ...PREGUNTA, "--simple", "¿Publicamos la versión?", "--", "Publicar la versión nueva"]);
    assert.equal(r.rc, 0, r.err);
    const id = Number(r.out);
    assert.ok(Number.isInteger(id));
    const llegadas = posts("/api/decisiones");
    assert.equal(llegadas.length, 1);
    assert.deepEqual(llegadas[0].cuerpo, {
      origen: ORIGEN, id, titulo: "¿Publicamos la versión?", opciones: ["Sí, publicar", "No, esperar"],
    });
    assert.equal(itemDe(id).panel, "enviado");
  });

  test(`[${rt}] agregar sin opciones (texto libre de pa): no llega nada al panel`, { skip: !hayCli }, async () => {
    pedidos.length = 0;
    const r = await correr(rt, ["agregar", "--columna", "espera-dueno", "--origen", "pa", "--", "Aviso de pa sin botones"]);
    assert.equal(r.rc, 0, r.err);
    assert.equal(pedidos.length, 0);
  });

  test(`[${rt}] mover a espera-dueno un item con opciones lo manda una vez; no se reenvía`, { skip: !hayCli }, async () => {
    const a = await correr(rt, ["agregar", "--columna", "ideas", "--tipo", "pregunta", "--opcion", "Uno", "--opcion", "Dos", "--defecto", "1", "--", "Elegir el color del logo"]);
    const id = Number(a.out);
    pedidos.length = 0;
    assert.equal((await correr(rt, ["mover", String(id), "--columna", "espera-dueno"])).rc, 0);
    assert.equal(posts("/api/decisiones").length, 1);
    assert.equal((await correr(rt, ["mover", String(id), "--columna", "espera-dueno"])).rc, 0);
    assert.equal(posts("/api/decisiones").length, 1, "el segundo mover no reenvía: ya está panel: enviado");
  });

  test(`[${rt}] tablero respuestas: la respuesta del panel queda en el item y se llama a retirar`, { skip: !hayCli }, async () => {
    const a = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir la fecha del corte"]);
    const id = Number(a.out);
    pedidos.length = 0;
    respuestasGet = [{ id, opcion: "b", hora: "2026-12-11T10:00:00" }, { id: 99999, opcion: "a", hora: "2026-12-11T10:01:00" }];
    const r = await correr(rt, ["respuestas"]);
    assert.equal(r.rc, 0, r.err);
    assert.match(r.out, new RegExp(`^${id}\\s.*respuesta: b\\) No, esperar`, "m"));
    const guardada = itemDe(id).respuesta;
    assert.equal(guardada.opcion, "b");
    assert.equal(guardada.opcion_texto, "No, esperar");
    const get = pedidos.find((p) => p.metodo === "GET");
    assert.equal(get?.url, `/api/decisiones?origen=${ORIGEN}&respondidas=1`);
    assert.ok(pedidos.some((p) => p.metodo === "POST" && p.url === `/api/decisiones/${ORIGEN}/${id}/retirar`));
    assert.ok(pedidos.some((p) => p.metodo === "POST" && p.url === `/api/decisiones/${ORIGEN}/99999/retirar`));
  });

  test(`[${rt}] con el panel caído (no contesta): agregar sale con 0 y en menos de 4 s`, { skip: !hayCli }, async () => {
    colgado = true;
    try {
      const r = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir con el panel caído"]);
      assert.equal(r.rc, 0, r.err);
      assert.ok(Number.isInteger(Number(r.out)));
      assert.ok(r.ms < 4000, `tardó ${r.ms} ms`);
    } finally {
      colgado = false;
    }
  });

  test(`[${rt}] TABLERO_PANEL=0: no se habla con el panel`, { skip: !hayCli }, async () => {
    pedidos.length = 0;
    const r = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir sin hablar con el panel"], { TABLERO_PANEL: "0" });
    assert.equal(r.rc, 0, r.err);
    assert.equal(pedidos.length, 0);
  });

  test(`[${rt}] listar y resumen con el panel caído: el GET corta a 1,5 s y deja la marca; con la marca reciente no hay ningún pedido`, { skip: !hayCli }, async () => {
    mkdirSync(DIR, { recursive: true });
    rmSync(MARCA, { force: true });  // la marca de un caso anterior no tiene que contar
    colgado = true;
    try {
      pedidos.length = 0;
      const r = await correr(rt, ["listar"]);
      assert.equal(r.rc, 0, r.err);
      assert.ok(r.ms < 2500, `listar tardó ${r.ms} ms`);
      assert.equal(pedidos.filter((p) => p.metodo === "GET").length, 1);
      assert.ok(existsSync(MARCA), "queda la marca panel-caido");
    } finally {
      colgado = false;
    }
    pedidos.length = 0;
    assert.equal((await correr(rt, ["listar"])).rc, 0);
    assert.equal((await correr(rt, ["resumen"])).rc, 0);
    assert.equal(pedidos.length, 0, "con la marca reciente, listar y resumen no hacen ningún pedido HTTP");
    // Un agregar sí llama; con 200 borra la marca.
    const a = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir tras la marca reciente"]);
    assert.equal(a.rc, 0, a.err);
    assert.equal(posts("/api/decisiones").length, 1);
    assert.equal(existsSync(MARCA), false, "agregar con 200 borra la marca");
  });
}
