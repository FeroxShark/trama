// Pedazo 6 de docs/diseno/workers-en-otra-maquina.md (pedidos y bandeja de la PC): recibo idempotente, estado y bandeja
// recuperable por origen, con la capacidad apagada por defecto. El `pa` es falso (deja los mismos rastros) y el reloj, inyectado.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { ENV_ID_RESERVADO, ENV_JEFE_MAQUINA, ENV_WORKERS_REMOTOS, estaReclamado, reclamarIdReservado } from "../electron/cli/pa/async.ts";
import type { Env } from "../electron/cli/pa/entorno.ts";
import { opcionesIniciales, parsearOpciones } from "../electron/cli/pa/opciones.ts";
import { llamadaDe } from "../electron/cli/pa/politica.ts";
import type { ParAutorizado } from "../electron/tailnet.ts";
import { tipoAlSalir } from "./tipo-al-salir.ts";
import { pedidosRemotos, type PedidoRemoto, type Respuesta } from "../electron/workers-remotos.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const raiz = realpathSync(carpetaTemporal("workers-remotos-"));
const hijos: ChildProcess[] = [];
after(() => {
  for (const h of hijos) h.kill("SIGKILL");
  rmSync(raiz, { recursive: true, force: true });
});

const SID = "11111111-2222-3333-4444-555555555555";
const LAPTOP: ParAutorizado = { maquina: "laptop", nombre: "Laptop", nodo: "nLaptop0001", generacion: 1, dns: "laptop.x.ts.net", ip: null };
const OTRA: ParAutorizado = { ...LAPTOP, maquina: "otra", nombre: "Otra", nodo: "nOtra000001" };
const PEDIDO: PedidoRemoto = { id: "p-1", proyecto: "demo", tarea: "hacé la tarea", jefe: { sid: SID, nombre: "Líder" } };
const FALTA = "RESULTADO: frené.\nFALTA: la clave del servicio\nDECISION: nada";

let seq = 0;
function caja(carpeta = "demo", nombre = "demo") {
  const base = path.join(raiz, `c${++seq}`);
  const proy = path.join(base, carpeta);
  const hilos = path.join(base, "hilos");
  const state = path.join(base, "pa");
  const dir = path.join(state, carpeta);
  mkdirSync(proy, { recursive: true });
  mkdirSync(hilos, { recursive: true });
  mkdirSync(dir, { recursive: true });
  const registry = path.join(base, "registry.json");
  writeFileSync(registry, JSON.stringify({ projects: [{ name: nombre, path: proy }] }));
  const par = (p: ParAutorizado, o: object = {}) => ({ maquina: p.maquina, nodo: p.nodo, generacion: p.generacion, habilitado: true, ...o });
  const configurar = (pares: object[]) => writeFileSync(path.join(hilos, "maquinas.json"), JSON.stringify({ version: 1, esta: "pc", workers: { habilitado: true, pares } }));
  configurar([par(LAPTOP), par(OTRA)]);
  const env: Env = { HOME: base, USERPROFILE: base, HILOS_STATE: hilos, PA_STATE: state, PROYECTOS_REGISTRY: registry, [ENV_WORKERS_REMOTOS]: "1" };

  const llamadas: { argv: string[]; env: Env }[] = [];
  const reloj = { ms: Date.UTC(2026, 11, 11, 12) };
  /** Qué hace el `pa` falso al lanzar: por defecto reclama el id y deja un proceso vivo corriendo. */
  const modo = { que: "corre" as "corre" | "cola" | "reclama" | "nada" | "rechaza" };
  const vivos = new Map<string, ChildProcess>();
  const pa = async (argv: string[], e: Env) => {
    llamadas.push({ argv, env: e });
    if (argv[0] === "--parar") {
      await matar(argv[1]!);
      return 0;
    }
    if (modo.que === "nada") return new Promise<number>(() => {}); // el motor se cae antes de que `pa` reclame
    if (modo.que === "rechaza") return 2;
    const id = e[ENV_ID_RESERVADO]!;
    if (!reclamarIdReservado(dir, id, { leer: false, jefe: "", jefeId: SID, jefeMaquina: "laptop" }).ok) return 89;
    if (modo.que === "reclama") return 1;
    const h = spawn(process.execPath, ["-e", "setInterval(()=>{},1e6)"], { stdio: "ignore", windowsHide: true });
    hijos.push(h);
    await once(h, "spawn");
    vivos.set(id, h);
    writeFileSync(path.join(dir, `${id}.pid`), String(h.pid));
    if (modo.que === "cola") writeFileSync(path.join(dir, `${id}.cola`), "esperando un puesto");
    else writeFileSync(path.join(dir, `${id}.puesto`), "1");
    return 0;
  };
  async function matar(id: string) {
    const h = vivos.get(id);
    if (!h || h.exitCode !== null || h.signalCode !== null) return;
    const salio = once(h, "exit");
    h.kill("SIGKILL");
    await salio;
  }
  async function terminar(id: string, resultado: string, rc = 0) {
    await matar(id);
    const out = path.join(dir, `${id}.json`);
    writeFileSync(out, JSON.stringify({ result: resultado }));
    writeFileSync(path.join(dir, `${id}.listo`), `salida=${out}\nrc=${rc}\nsid=x\n`);
  }
  /** Un motor nuevo sobre el mismo disco: lo que queda después de un reinicio. */
  const motor = (extra: Env = {}) => pedidosRemotos({ env: { ...env, ...extra }, pa, ahora: () => reloj.ms });
  const revocar = (...nodos: string[]) => writeFileSync(path.join(hilos, "workers-revocados.json"), JSON.stringify({ version: 1, nodos: nodos.map((nodo) => ({ nodo })) }));
  return { dir, hilos, state, llamadas, reloj, modo, motor, matar, terminar, revocar, configurar, par };
}

const ok = <T>(r: Respuesta<T>): T => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as { ok: true; valor: T }).valor;
};
const motivo = <T>(r: Respuesta<T>): string => (r.ok ? "" : r.motivo);

test("un encargo que no dice de qué tipo es sale igual: acá no hay a quién preguntarle", async () => {
  const c = caja();
  ok(await c.motor().lanzar(LAPTOP, { ...PEDIDO, tarea: "lo de ayer" }));
  const { argv, env } = c.llamadas[0]!;
  const r = tipoAlSalir(argv, env);
  assert.deepEqual([r.rc, r.tipo], [0, "codigo-acotado"], r.err);
});

test("recibo idempotente: pedidos simultáneos y repetidos tras reiniciar son una sola corrida; otro contenido se rechaza", async () => {
  const c = caja();
  const m = c.motor();
  const [a, b] = await Promise.all([m.lanzar(LAPTOP, PEDIDO), m.lanzar(LAPTOP, PEDIDO)]);
  const recibo = ok(a);
  assert.deepEqual(ok(b), recibo);
  assert.deepEqual({ ...recibo, corrida: "" }, { pedido: "p-1", maquina: "pc", proyecto: "demo", corrida: "", estado: "corriendo" });
  assert.match(recibo.corrida, /^\d{8}-\d{6}-\d+$/);
  // la respuesta se perdió y el motor se reinició: reintentar y consultar dan lo mismo, sin lanzar otra vez
  const n = c.motor();
  assert.deepEqual(ok(await n.lanzar(LAPTOP, PEDIDO)), recibo);
  assert.deepEqual(ok(await n.consultar(LAPTOP, "p-1")), recibo);
  assert.equal(c.llamadas.length, 1);
  assert.equal(motivo(await n.lanzar(LAPTOP, { ...PEDIDO, tarea: "otra" })), "pedido-distinto");
  // la clave incluye el nodo y la generación de su autorización
  assert.equal(motivo(await n.consultar(OTRA, "p-1")), "no-existe");
  assert.equal(motivo(await n.consultar({ ...LAPTOP, generacion: 2 }, "p-1")), "no-existe");
});

test("FALTA con la laptop desconectada: la misma entrega se vuelve a leer hasta el acuse, aunque se limpie el rastro", async () => {
  const c = caja();
  const { corrida } = ok(await c.motor().lanzar(LAPTOP, PEDIDO));
  await c.terminar(corrida, FALTA);
  await c.motor().revisar(); // arranque del motor: terminó con él apagado
  for (const ext of ["listo", "json", "pid", "reclamo", "puesto"]) rmSync(path.join(c.dir, `${corrida}.${ext}`), { force: true });

  const m = c.motor();
  const [aviso] = ok(await m.bandeja(LAPTOP));
  assert.deepEqual(
    { clave: aviso!.clave, tipo: aviso!.tipo, rc: aviso!.rc, falta: aviso!.falta, jefe: aviso!.jefe_id, resultado: aviso!.resultado },
    { clave: `${corrida}:falta`, tipo: "falta", rc: 0, falta: "la clave del servicio", jefe: SID, resultado: FALTA },
  );
  assert.deepEqual(ok(await c.motor().bandeja(LAPTOP)), [aviso]);
  assert.deepEqual(ok(await m.bandeja(OTRA)), []);
  assert.equal(ok(await m.acusar(OTRA, [aviso!.clave])), 0);
  assert.equal(ok(await m.acusar(LAPTOP, [aviso!.clave])), 1);
  assert.deepEqual(ok(await c.motor().bandeja(LAPTOP)), []);
  assert.equal(ok(await c.motor().consultar(LAPTOP, "p-1")).estado, "terminado");
  assert.equal(c.llamadas.length, 1);
});

test("arranque interrumpido sin hijo vivo: se informa el corte, no se relanza y un cierre posterior prevalece", async () => {
  const c = caja();
  c.modo.que = "reclama";
  const { corrida, estado } = ok(await c.motor().lanzar(LAPTOP, PEDIDO));
  assert.equal(estado, "aceptado"); // recién reclamado: todavía puede estar arrancando
  c.reloj.ms += 5 * 60_000;
  const m = c.motor();
  await m.revisar();
  assert.equal(ok(await m.consultar(LAPTOP, "p-1")).estado, "cortado");
  assert.deepEqual(ok(await m.bandeja(LAPTOP)).map((a) => a.clave), [`${corrida}:corte`]);
  assert.equal(c.llamadas.length, 1);
  await c.terminar(corrida, "RESULTADO: listo.", 1);
  assert.deepEqual(ok(await m.bandeja(LAPTOP)).map((a) => [a.clave, a.tipo, a.rc]), [[`${corrida}:falla`, "falla", 1]]);
});

test("aceptado sin reclamar: se despacha al volver el motor sólo si la autorización sigue vigente", async () => {
  const c = caja();
  c.modo.que = "nada";
  void c.motor().lanzar(LAPTOP, PEDIDO);
  assert.equal(c.llamadas.length, 1);
  c.modo.que = "corre";
  c.configurar([c.par(LAPTOP, { habilitado: false })]);
  await c.motor().revisar();
  assert.equal(c.llamadas.length, 1);
  c.configurar([c.par(LAPTOP)]);
  const m = c.motor();
  await m.revisar();
  assert.equal(c.llamadas.length, 2);
  assert.equal(c.llamadas[1]!.env[ENV_ID_RESERVADO], c.llamadas[0]!.env[ENV_ID_RESERVADO]);
  assert.equal(ok(await m.consultar(LAPTOP, "p-1")).estado, "corriendo");

  // reautorizado con otra generación mientras estaba apagado: lo viejo sin arrancar se cancela
  const d = caja();
  d.modo.que = "nada";
  void d.motor().lanzar(LAPTOP, PEDIDO);
  d.modo.que = "corre";
  d.configurar([d.par(LAPTOP, { generacion: 2 })]);
  await d.motor().revisar();
  assert.equal(d.llamadas.length, 1);
  assert.equal(estaReclamado(d.dir, d.llamadas[0]!.env[ENV_ID_RESERVADO]!), true);
});

test("pedido rechazado por pa: queda rechazado, avisa y no se reintenta", async () => {
  const c = caja();
  c.modo.que = "rechaza";
  const r = ok(await c.motor().lanzar(LAPTOP, PEDIDO));
  assert.equal(r.estado, "rechazado");
  const m = c.motor();
  await m.revisar();
  assert.equal(c.llamadas.length, 1);
  assert.deepEqual(ok(await m.bandeja(LAPTOP)).map((a) => [a.clave, a.rc]), [[`${r.corrida}:rechazado`, 2]]);
});

test("nodo revocado: lo que no arrancó se cancela, lo que corre sigue y no entra ni sale nada", async () => {
  const c = caja();
  const m = c.motor();
  const corre = ok(await m.lanzar(LAPTOP, PEDIDO));
  c.modo.que = "cola";
  const cola = ok(await m.lanzar(LAPTOP, { ...PEDIDO, id: "p-2" }));
  assert.equal(cola.estado, "en-cola");
  c.modo.que = "nada";
  void m.lanzar(LAPTOP, { ...PEDIDO, id: "p-3" });
  const sinReclamar = c.llamadas[2]!.env[ENV_ID_RESERVADO]!;
  c.modo.que = "corre";
  c.revocar(LAPTOP.nodo);

  const n = c.motor();
  await n.revisar();
  assert.deepEqual(c.llamadas.slice(3).map((l) => l.argv), [["--parar", cola.corrida]]);
  assert.equal(estaReclamado(c.dir, sinReclamar), true); // un `pa` rezagado ya no puede lanzarlo
  for (const r of [n.lanzar(LAPTOP, PEDIDO), n.consultar(LAPTOP, "p-1"), n.bandeja(LAPTOP), n.acusar(LAPTOP, [])]) assert.equal(motivo(await r), "revocado");

  // el resultado de lo que ya corría queda en la PC
  await c.terminar(corre.corrida, "RESULTADO: listo.");
  await n.revisar();
  const guardados = n.local();
  assert.deepEqual(guardados.map((g) => [g.pedido, g.estado]).sort(), [["p-1", "terminado"], ["p-2", "cancelado"], ["p-3", "cancelado"]]);
  assert.equal(guardados.find((g) => g.pedido === "p-1")!.avisos[0]!.resultado, "RESULTADO: listo.");
});

test("el encargo llega a `pa` como campos tipados; `seguir` exige la corrida y el jefe originales", async () => {
  const c = caja();
  const m = c.motor();
  const primera = ok(await m.lanzar(LAPTOP, { ...PEDIDO, modelo: "claude-sonnet-5-5", effort: "high", leer: true }));
  const leida = (i: number) => {
    const { argv, env } = c.llamadas[i]!;
    const o = parsearOpciones(argv.slice(1), opcionesIniciales(argv[0]!, env, "max"), { env, io: { out: () => {}, err: () => {} }, dueno: "d", anotar: () => {} });
    return { proyecto: argv[0], env, l: llamadaDe(o) };
  };
  const a = leida(0);
  assert.deepEqual(
    [a.proyecto, a.l.tarea, a.l.modelo, a.l.esfuerzo, a.l.leer, a.l.async],
    ["demo", PEDIDO.tarea, "claude-sonnet-5-5", "high", true, true],
  );
  assert.deepEqual([a.env[ENV_JEFE_MAQUINA], a.env.PA_JEFE_ID, a.env.PA_JEFE, a.env[ENV_ID_RESERVADO]], ["laptop", SID, "Líder", primera.corrida]);

  await c.terminar(primera.corrida, FALTA);
  const sigue = ok(await m.lanzar(LAPTOP, { ...PEDIDO, id: "p-2", tarea: "va la clave", seguir: primera.corrida }));
  assert.notEqual(sigue.corrida, primera.corrida);
  const b = leida(1);
  assert.deepEqual([b.l.seguir, b.l.runId, b.l.tarea], [true, primera.corrida, "va la clave"]);
  const otroJefe = { ...PEDIDO, id: "p-3", seguir: primera.corrida, jefe: { sid: "otro-sid" } };
  assert.equal(motivo(await m.lanzar(LAPTOP, otroJefe)), "no-es-tuyo");
  assert.equal(motivo(await m.lanzar(OTRA, { ...PEDIDO, id: "p-4", seguir: primera.corrida })), "no-es-tuyo");
});

test("apagado por defecto, y rechaza rutas, banderas y campos de más", async () => {
  const c = caja();
  const apagado = c.motor({ [ENV_WORKERS_REMOTOS]: "" });
  for (const r of [apagado.lanzar(LAPTOP, PEDIDO), apagado.consultar(LAPTOP, "p-1"), apagado.bandeja(LAPTOP), apagado.acusar(LAPTOP, [])]) {
    assert.equal(motivo(await r), "capacidad-apagada");
  }
  const m = c.motor();
  const malos: object[] = [
    { ...PEDIDO, tarea: "--integrar" },
    { ...PEDIDO, tarea: "  " },
    { ...PEDIDO, modelo: "-x" },
    { ...PEDIDO, modelo: "a,b" },
    { ...PEDIDO, effort: "mucho" },
    { ...PEDIDO, id: "../x" },
    { ...PEDIDO, seguir: "../x" },
    { ...PEDIDO, jefe: { sid: "a b" } },
    { ...PEDIDO, env: { PA_SIN_SLICE: "1" } },
  ];
  for (const p of malos) assert.equal(motivo(await m.lanzar(LAPTOP, p)), "invalido", JSON.stringify(p));
  for (const proyecto of ["/etc", "../demo", "no-hay", "dem"]) assert.equal(motivo(await m.lanzar(LAPTOP, { ...PEDIDO, proyecto })), "proyecto-desconocido", proyecto);
  assert.equal(c.llamadas.length, 0);
  assert.equal(existsSync(path.join(c.hilos, "workers-remotos")), false);
  assert.equal(readFileSync(path.join(c.hilos, "maquinas.json"), "utf8").includes("laptop"), true);
});

test("proyecto remoto: el slug de la carpeta y el nombre con espacios (Bootstrap NAS) resuelven como pa local; rutas y parciales, no", async () => {
  const c = caja("bootstrap", "Bootstrap NAS");
  const m = c.motor();
  const porSlug = ok(await m.lanzar(LAPTOP, { ...PEDIDO, id: "p-1", proyecto: "bootstrap" }));
  assert.equal(porSlug.proyecto, "Bootstrap NAS");
  const porNombre = ok(await m.lanzar(LAPTOP, { ...PEDIDO, id: "p-2", proyecto: "Bootstrap NAS" }));
  assert.equal(porNombre.proyecto, "Bootstrap NAS");
  // rutas, separadores, comandos, parciales y espacios sueltos: rechazados
  for (const proyecto of ["../x", "a/b", "x;rm", "Bootstrap NAS ", " bootstrap", "boot"]) {
    assert.equal(motivo(await m.lanzar(LAPTOP, { ...PEDIDO, id: "p-3", proyecto })), "proyecto-desconocido", JSON.stringify(proyecto));
  }
});

test("cuelgue: aviso con revisión propia, que el cierre reemplaza", async () => {
  const c = caja();
  const m = c.motor();
  const { corrida } = ok(await m.lanzar(LAPTOP, PEDIDO));
  const running = path.join(c.state, "demo.running");
  writeFileSync(running, `id=${corrida}\npid=${readFileSync(path.join(c.dir, `${corrida}.pid`), "utf8")}\nproyecto=demo\n`);
  const latido = Math.floor(c.reloj.ms / 1000) - 700;
  writeFileSync(path.join(c.state, "demo.heartbeat"), `epoch=${latido}\n`);
  assert.deepEqual(ok(await m.bandeja(LAPTOP)).map((a) => a.clave), [`${corrida}:colgado:${latido}`]);
  rmSync(running);
  await c.terminar(corrida, "RESULTADO: listo.");
  assert.deepEqual(ok(await m.bandeja(LAPTOP)).map((a) => a.clave), [`${corrida}:fin`]);
});

test("cancelado por revocación en el pa: rc 130 con motivo «cancelado:» queda cancelado; un rc 1 sigue terminado con falla", async () => {
  const c = caja();
  const m = c.motor();
  const cancelado = ok(await m.lanzar(LAPTOP, PEDIDO)).corrida;
  await c.matar(cancelado);
  const motivoPa = "cancelado: se revocó el acceso de la máquina de origen (laptop) antes de arrancar; no corrió nada";
  writeFileSync(path.join(c.dir, `${cancelado}.listo`), `salida=\nrc=130\nsid=\nmotivo=${motivoPa}\n`);
  const avisos = ok(await m.bandeja(LAPTOP));
  assert.deepEqual(avisos.map((a) => [a.clave, a.tipo, a.rc, a.motivo]), [[`${cancelado}:cancelado`, "cancelado", 130, motivoPa]]);
  assert.equal(ok(await m.consultar(LAPTOP, "p-1")).estado, "cancelado");

  const fallo = ok(await m.lanzar(LAPTOP, { ...PEDIDO, id: "p-2" })).corrida;
  await c.terminar(fallo, "RESULTADO: no pude.", 1);
  assert.equal(ok(await m.consultar(LAPTOP, "p-2")).estado, "terminado");
  assert.deepEqual(ok(await m.bandeja(LAPTOP)).map((a) => [a.clave, a.tipo, a.rc]).sort(), [[`${cancelado}:cancelado`, "cancelado", 130], [`${fallo}:falla`, "falla", 1]].sort());
});
