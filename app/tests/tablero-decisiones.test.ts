// `tablero` y el panel del Dell: agregar/mover mandan las decisiones con opciones (POST una vez, marcadas
// `panel: enviado`), editar limita los avisos y cerrar/contestar retiran las decisiones. `respuestas`
// (y resumen/listar) traen lo que el usuario tocó y lo guardan, y un panel
// caído no frena ni cambia la salida. Usa un servidor HTTP falso en 127.0.0.1 y corre el CLI con el runtime
// TS (por defecto) y con el Python (TRAMA_TABLERO=py): los mismos casos en los dos.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { POSIX } from "./plataforma.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const TMP = carpetaTemporal("hilos-decisiones-");
const DIR = path.join(TMP, "tablero");
const CLI = fileURLToPath(new URL("../../motor/bin/tablero", import.meta.url));
const hayCli = POSIX && existsSync(CLI);
const CLI_TS = fileURLToPath(new URL("../dist-electron/cli/tablero.js", import.meta.url));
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
    const p = spawn(runtime === "ts" ? process.execPath : CLI, runtime === "ts" ? [CLI_TS, ...args] : args,
      { env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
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
  test(`[${rt}] agregar con opciones en espera-dueno: llega 1 POST con el JSON del contrato y queda panel: enviado`, { skip: rt === "py" && !hayCli }, async () => {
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

  test(`[${rt}] agregar sin opciones (texto libre de pa): no llega nada al panel`, { skip: rt === "py" && !hayCli }, async () => {
    pedidos.length = 0;
    const r = await correr(rt, ["agregar", "--columna", "espera-dueno", "--origen", "pa", "--", "Aviso de pa sin botones"]);
    assert.equal(r.rc, 0, r.err);
    assert.equal(pedidos.length, 0);
  });

  test(`[${rt}] mover a espera-dueno un item con opciones lo manda una vez; no se reenvía`, { skip: rt === "py" && !hayCli }, async () => {
    const a = await correr(rt, ["agregar", "--columna", "ideas", "--tipo", "pregunta", "--opcion", "Uno", "--opcion", "Dos", "--defecto", "1", "--", "Elegir el color del logo"]);
    const id = Number(a.out);
    pedidos.length = 0;
    assert.equal((await correr(rt, ["mover", String(id), "--columna", "espera-dueno"])).rc, 0);
    assert.equal(posts("/api/decisiones").length, 1);
    assert.equal((await correr(rt, ["mover", String(id), "--columna", "espera-dueno"])).rc, 0);
    assert.equal(posts("/api/decisiones").length, 1, "el segundo mover no reenvía: ya está panel: enviado");
  });

  test(`[${rt}] editar una pregunta sin cambiarla y cerrar no manda nada al panel`, { skip: rt === "py" && !hayCli }, async () => {
    const titulo = "Decidir una pregunta antigua";
    const a = await correr(rt, ["agregar", ...PREGUNTA, "--", titulo], { TABLERO_PANEL: "0" });
    assert.equal(a.rc, 0, a.err);
    const id = a.out;
    pedidos.length = 0;
    for (const cambios of [
      ["--sumar", "Una aclaración"], ["--detalle", "Detalle nuevo"], ["--prueba", "Prueba nueva"],
      ["--contexto", "Contexto nuevo"], ["--titulo", titulo], ["--defecto", "b"],
    ]) {
      const r = await correr(rt, ["editar", id, ...cambios]);
      assert.equal(r.rc, 0, r.err);
      assert.equal(pedidos.length, 0);
    }
    assert.equal((await correr(rt, ["editar", id, "--sumar", "Última aclaración"])).rc, 0);
    assert.equal((await correr(rt, ["cerrar", id])).rc, 0);
    assert.equal(itemDe(Number(id)).columna, "hecho");
    assert.equal(pedidos.length, 0);
  });

  for (const cambios of [
    ["--titulo", "Decidir otra fecha"],
    ["--simple", "¿Elegimos otra fecha?"],
    ["--opcion", "Hoy", "--opcion", "Mañana", "--defecto", "b"],
  ]) {
    test(`[${rt}] editar ${cambios[0]} de una pregunta no enviada la manda una vez`, { skip: rt === "py" && !hayCli }, async () => {
      const a = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir una fecha pendiente"], { TABLERO_PANEL: "0" });
      assert.equal(a.rc, 0, a.err);
      pedidos.length = 0;
      const r = await correr(rt, ["editar", a.out, ...cambios]);
      assert.equal(r.rc, 0, r.err);
      assert.equal(posts("/api/decisiones").length, 1);
      assert.equal(itemDe(Number(a.out)).panel, "enviado");
      assert.equal((await correr(rt, ["editar", a.out, "--titulo", "Decidir otra fecha más"])).rc, 0);
      assert.equal(posts("/api/decisiones").length, 1);
    });
  }

  test(`[${rt}] editar el tipo de prueba a pregunta permite mandarla`, { skip: rt === "py" && !hayCli }, async () => {
    const a = await correr(rt, ["agregar", ...PREGUNTA.map(x => x === "pregunta" ? "prueba" : x), "--", "Decidir el tipo de item"]);
    assert.equal(a.rc, 0, a.err);
    pedidos.length = 0;
    assert.equal((await correr(rt, ["editar", a.out, "--tipo", "pregunta"])).rc, 0);
    assert.equal(posts("/api/decisiones").length, 1);
  });

  test(`[${rt}] título del aviso incluye el proyecto y respeta 120 caracteres`, { skip: rt === "py" && !hayCli }, async () => {
    pedidos.length = 0;
    const titulo = "¿Publicamos " + "🚀".repeat(130) + "?";
    const a = await correr(rt, ["agregar", ...PREGUNTA, "--proyecto", "shark", "--simple", titulo, "--", "Publicar la versión de Shark"]);
    assert.equal(a.rc, 0, a.err);
    const enviado = posts("/api/decisiones")[0].cuerpo.titulo;
    assert.match(enviado, /^shark: ¿Publicamos /);
    assert.equal(Array.from(enviado).length, 120);
    assert.match(enviado, /…$/);
    assert.equal((await correr(rt, ["cerrar", a.out])).rc, 0);
  });

  for (const [comando, columna, args] of [
    ["cerrar", "hecho", []],
    ["tirar", "tirado", []],
    ["responder", "espera-dueno", ["--opcion", "b"]],
    ["mover", "ideas", ["--columna", "ideas"]],
  ] as const) {
    test(`[${rt}] ${comando} retira del panel una pregunta enviada`, { skip: rt === "py" && !hayCli }, async () => {
      const a = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir el próximo paso"]);
      assert.equal(a.rc, 0, a.err);
      const id = Number(a.out);
      pedidos.length = 0;
      const r = await correr(rt, [comando, a.out, ...args]);
      assert.equal(r.rc, 0, r.err);
      assert.equal(itemDe(id).columna, columna);
      assert.equal(itemDe(id).panel, undefined);
      assert.deepEqual(pedidos.map(p => [p.metodo, p.url]), [["POST", `/api/decisiones/${ORIGEN}/${id}/retirar`]]);
      if (comando === "responder") {
        assert.equal(itemDe(id).respuesta.opcion, "b");
        pedidos.length = 0;
        assert.equal((await correr(rt, ["editar", a.out, "--titulo", "Cambiar el título contestado"])).rc, 0);
        assert.equal(pedidos.length, 0);
        assert.equal((await correr(rt, ["responder", a.out, "--borrar"])).rc, 0);
        assert.equal(pedidos.length, 0);
      }
      pedidos.length = 0;
      assert.equal((await correr(rt, ["mover", a.out, "--columna", "espera-dueno"])).rc, 0);
      assert.equal(posts("/api/decisiones").length, 1);
    });
  }

  test(`[${rt}] cerrar una enviada con el panel caído deja el item cerrado y sale con 0`, { skip: rt === "py" && !hayCli }, async () => {
    const a = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir antes de perder conexión"]);
    assert.equal(a.rc, 0, a.err);
    const id = Number(a.out);
    pedidos.length = 0;
    colgado = true;
    try {
      const r = await correr(rt, ["cerrar", a.out]);
      assert.equal(r.rc, 0, r.err);
      assert.equal(itemDe(id).columna, "hecho");
      assert.equal(itemDe(id).panel, undefined);
      assert.equal(posts(`/api/decisiones/${ORIGEN}/${id}/retirar`).length, 1);
      assert.ok(existsSync(MARCA));
    } finally {
      colgado = false;
    }
  });

  test(`[${rt}] tablero respuestas: la respuesta del panel queda en el item y se llama a retirar`, { skip: rt === "py" && !hayCli }, async () => {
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
    assert.equal(itemDe(id).panel, undefined);
    const get = pedidos.find((p) => p.metodo === "GET");
    assert.equal(get?.url, `/api/decisiones?origen=${ORIGEN}&respondidas=1`);
    assert.ok(pedidos.some((p) => p.metodo === "POST" && p.url === `/api/decisiones/${ORIGEN}/${id}/retirar`));
    assert.ok(pedidos.some((p) => p.metodo === "POST" && p.url === `/api/decisiones/${ORIGEN}/99999/retirar`));
  });

  // El tope sólo separa «corta solo» de «se queda esperando»: en Windows, arrancar node en una máquina de CI cargada ya se come 2 o 3 s.
  const TOPE_CAIDO_MS = process.platform === "win32" ? 10_000 : 4_000;
  test(`[${rt}] con el panel caído (no contesta): agregar sale con 0 y sin quedarse esperando`, { skip: rt === "py" && !hayCli }, async () => {
    colgado = true;
    try {
      const r = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir con el panel caído"]);
      assert.equal(r.rc, 0, r.err);
      assert.ok(Number.isInteger(Number(r.out)));
      assert.ok(r.ms < TOPE_CAIDO_MS, `tardó ${r.ms} ms`);
    } finally {
      colgado = false;
    }
  });

  test(`[${rt}] TABLERO_PANEL=0: no se habla con el panel`, { skip: rt === "py" && !hayCli }, async () => {
    pedidos.length = 0;
    const r = await correr(rt, ["agregar", ...PREGUNTA, "--", "Decidir sin hablar con el panel"], { TABLERO_PANEL: "0" });
    assert.equal(r.rc, 0, r.err);
    assert.equal(pedidos.length, 0);
  });

  test(`[${rt}] listar y resumen con el panel caído: el GET corta a 1,5 s y deja la marca; con la marca reciente no hay ningún pedido`, { skip: rt === "py" && !hayCli }, async () => {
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
