// La entrada persistente al líder de los avisos de un worker que corre en otra máquina (docs/diseno/workers-en-otra-maquina.md, §2 y
// pedazo 7): se importan a la cola de avisos-pendientes.ts, se confirman en disco antes de acusar, y una entrega repetida no repite el
// aviso. Con la cola de mensajes real (cola.ts) y un líder y un disco de mentira.
import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoDeTexto, crearAvisosWorker, textoParaLider, type AvisoWorker } from "../electron/avisos-worker.ts";
import { crearAvisosPendientes, type FilaHilo } from "../electron/avisos-pendientes.ts";
import type { AvisoRemoto } from "../electron/workers-remotos.ts";
import { crearCola } from "../electron/cola.ts";
import { guardarResultadoRemoto } from "../electron/avisos-worker-disco.ts";
import { recortarResultado } from "../electron/workers-remotos.ts";
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const JEFE = "5a1f0c1d-0000-4000-8000-00000000c01a";
const CORRIDA = "20261211-101500-123456789";
const asentar = () => new Promise((r) => setTimeout(r, 8));
const PRENDIDO = { TRAMA_WORKERS_REMOTOS: "1" };

const FALTA: AvisoRemoto = {
  clave: `${CORRIDA}:falta`,
  tipo: "falta",
  corrida: CORRIDA,
  pedido: "p1",
  proyecto: "trama",
  jefe_id: JEFE,
  rc: 0,
  resultado: "RESULTADO: miré el código y frené.\nARCHIVOS: ninguno\nVERIFICACION: ninguna\nDECISION: nada\nSIGUE: nada\nFALTA: la URL del servidor de pruebas.",
  falta: "la URL del servidor de pruebas.",
  motivo: "",
  ts: 1_800_000_000_000,
};

type Disco = { cola: string | null; avisos: string | null; falla?: boolean };
type Lider = { proc: boolean };

/** Trama arrancando: carga lo que haya en `disco`, como hace el main. */
function arrancar(disco: Disco, lider: Lider, env: Record<string, string> = PRENDIDO, resultados?: string) {
  const mandados: string[] = [];
  const emitidos: AvisoWorker[] = [];
  const timers: (() => void)[] = [];
  const avisos = crearAvisosPendientes({
    guardar: (j) => void (disco.falla || (disco.avisos = j)),
    confirmar: async (j) => {
      await asentar();
      if (disco.falla) throw new Error("disco lleno");
      disco.avisos = j;
    },
    emitir: (a) => void emitidos.push(a),
    ...(resultados ? { guardarResultado: (m, c, t) => guardarResultadoRemoto(resultados, m, c, t) } : {}),
    env,
    proceso: (sid) => (lider.proc && sid === JEFE ? { modelo: "claude-a", effort: "alto" } : null),
    puedeEnTurno: () => false,
    encolar: (sid, x) => void cola.encolar(sid, x),
    filas: () => [],
    temporizar: (f) => {
      timers.push(f);
      return () => void timers.splice(timers.indexOf(f), 1);
    },
  });
  const cola = crearCola({
    disponible: async () => (lider.proc ? "app" : "nadie"),
    traer: async () => ({ ok: false, motivo: "sinSesion" }),
    mandar: async (_sid, x) => void mandados.push(x.texto),
    total: async () => 1,
    textoError: (x) => ("motivo" in x ? x.motivo : String((x.error as Error).message)),
    guardar: async (j) => void (disco.cola = j),
    avisar: () => {},
    puedeEnTurno: () => false,
    enTurno: async () => {},
    salida: (sid, claves, que) => avisos.salida(sid, claves, que),
    agrupar: 0,
  });
  avisos.cargar(disco.avisos);
  cola.cargar(disco.cola);
  avisos.reconciliar(avisos.clavesDe(cola.todas()));
  return {
    avisos,
    mandados,
    emitidos,
    /** Se entrega lo pendiente y se cumple el rato de agrupación. */
    async entregar() {
      avisos.entregar();
      for (const f of timers.splice(0)) f();
      await asentar();
    },
  };
}

test("una FALTA remota repetida, con reinicios y el líder dormido y después abierto, llega una sola vez", async () => {
  const disco: Disco = { cola: null, avisos: null };
  const lider: Lider = { proc: false };

  const uno = arrancar(disco, lider);
  assert.deepEqual(await uno.avisos.importarRemotos("pc", [FALTA]), [FALTA.clave], "acusa la clave de la PC");
  assert.match(disco.avisos ?? "", new RegExp(`pc:${FALTA.clave}`), "ya está en disco al acusar");
  await uno.entregar();
  assert.deepEqual(uno.mandados, []);

  // Se corta antes del acuse: Trama reinicia y la PC reenvía.
  const dos = arrancar(disco, lider);
  assert.deepEqual(await dos.avisos.importarRemotos("pc", [FALTA]), [FALTA.clave]);
  await dos.entregar();
  assert.deepEqual(dos.mandados, []);

  lider.proc = true;
  await dos.entregar();
  assert.equal(dos.mandados.length, 1);
  // Otro reenvío después de haber salido al chat, con y sin reinicio.
  assert.deepEqual(await dos.avisos.importarRemotos("pc", [FALTA]), [FALTA.clave]);
  await dos.entregar();
  const tres = arrancar(disco, lider);
  assert.deepEqual(await tres.avisos.importarRemotos("pc", [FALTA]), [FALTA.clave]);
  await tres.entregar();
  assert.deepEqual([dos.mandados.length, tres.mandados.length], [1, 0]);
  assert.equal(uno.emitidos.length + dos.emitidos.length + tres.emitidos.length, 1, "una sola notificación de la ventana");

  const texto = dos.mandados[0];
  assert.match(texto, /Mientras no estabas/);
  assert.match(texto, /\(pc:20261211-101500-123456789\): frenó: le falta información\./);
  assert.match(texto, /FALTA: la URL del servidor de pruebas\./);
  assert.match(texto, /lanzar_worker[^\n]*maquina: "pc"[^\n]*id: "20261211-101500-123456789"/);
  assert.doesNotMatch(texto, /pa trama --async|pa --hilo/, "nada que corra en la máquina del líder");
  assert.deepEqual(avisoDeTexto(texto)?.trabajos.map((t) => [t.id, t.estado]), [[`pc:${CORRIDA}`, "faltaInfo"]]);
  // Con el líder abierto desde el principio sale como aviso suelto, y la ventana lo entiende igual.
  const suelto = textoParaLider(dos.avisos.entradas()[0].aviso);
  assert.match(suelto, /frenó: le falta información\. Id: pc:20261211-101500-123456789\.\n/);
  assert.deepEqual(avisoDeTexto(suelto)?.trabajos.map((t) => t.id), [`pc:${CORRIDA}`]);
});

test("sin confirmar el guardado no se acusa ni se entrega; al reintentar sale una vez", async () => {
  const disco: Disco = { cola: null, avisos: null, falla: true };
  const t = arrancar(disco, { proc: true });
  assert.deepEqual(await t.avisos.importarRemotos("pc", [FALTA]), []);
  await t.entregar();
  assert.deepEqual(t.mandados, []);
  disco.falla = false;
  assert.deepEqual(await t.avisos.importarRemotos("pc", [FALTA]), [FALTA.clave]);
  await t.entregar();
  assert.equal(t.mandados.length, 1);
  assert.equal(t.emitidos.length, 1);
});

test("mientras se escribe, una entrega periódica no se adelanta al disco", async () => {
  const t = arrancar({ cola: null, avisos: null }, { proc: true });
  const importando = t.avisos.importarRemotos("pc", [FALTA]);
  t.avisos.soltarHuerfanos();
  await t.entregar();
  await importando;
  assert.equal(t.avisos.entradas()[0].estado, "pendiente");
});

test("el mismo id de corrida en dos máquinas y en la propia son tres avisos distintos", async () => {
  const t = arrancar({ cola: null, avisos: null }, { proc: true });
  const local: AvisoWorker = { tipo: "fin", clave: `${CORRIDA}:falta`, id: CORRIDA, proyecto: "trama", tarea: "", modelo: "", jefe_id: JEFE, jefe: null, motivo: "", ts: Date.now() };
  t.avisos.registrar(local);
  t.avisos.liberar(local);
  await t.avisos.importarRemotos("pc", [FALTA]);
  await t.avisos.importarRemotos("servidor", [FALTA]);
  assert.deepEqual(
    t.avisos.entradas().map((e) => e.worker),
    [CORRIDA, `pc:${CORRIDA}`, `servidor:${CORRIDA}`],
  );
  await t.entregar();
  assert.equal(avisoDeTexto(t.mandados[0])?.trabajos.length, 3);
});

test("un cierre posterior le gana al cuelgue que todavía no salió", async () => {
  const t = arrancar({ cola: null, avisos: null }, { proc: false });
  const colgado: AvisoRemoto = { ...FALTA, clave: `${CORRIDA}:colgado:1800000000`, tipo: "colgado", rc: null, resultado: "", falta: "" };
  const fin: AvisoRemoto = { ...FALTA, clave: `${CORRIDA}:fin`, tipo: "fin", resultado: "RESULTADO: listo.", falta: "" };
  await t.avisos.importarRemotos("pc", [colgado]);
  await t.avisos.importarRemotos("pc", [fin]);
  assert.deepEqual(
    t.avisos.entradas().map((e) => e.estado),
    ["descartado", "pendiente"],
  );
});

test("falla, corte y rechazo se dicen como falla, con la máquina", async () => {
  const t = arrancar({ cola: null, avisos: null }, { proc: false });
  const de = (tipo: AvisoRemoto["tipo"], n: number): AvisoRemoto => ({ ...FALTA, clave: `c${n}:${tipo}`, corrida: `c${n}`, tipo, rc: tipo === "corte" ? null : 7, resultado: "", falta: "" });
  await t.avisos.importarRemotos("pc", [de("falla", 1), de("corte", 2), de("rechazado", 3)]);
  const textos = t.avisos.entradas().map((e) => textoParaLider(e.aviso));
  assert.equal(textos.length, 3);
  for (const x of textos) assert.match(x, /falló: en pc, /);
  assert.match(textos[0], /código 7/);
});

test("apagado por defecto y sin guardado confirmado: no importa ni acusa", async () => {
  const t = arrancar({ cola: null, avisos: null }, { proc: true }, {});
  assert.deepEqual(await t.avisos.importarRemotos("pc", [FALTA]), []);
  assert.equal(t.avisos.entradas().length, 0);
});

test("lo mal formado no entra ni se acusa", async () => {
  const t = arrancar({ cola: null, avisos: null }, { proc: true });
  const malos = [{ ...FALTA, jefe_id: "" }, { ...FALTA, corrida: "a b" }, { ...FALTA, clave: "otra:falta" }, null] as unknown as AvisoRemoto[];
  assert.deepEqual(await t.avisos.importarRemotos("pc", malos), []);
  assert.deepEqual(await t.avisos.importarRemotos("p:c", [FALTA]), []);
  assert.equal(t.avisos.entradas().length, 0);
});

test("en la máquina que ejecuta, un worker con jefe remoto no le avisa a un líder local con el mismo sid", async () => {
  const alLider: AvisoWorker[] = [];
  const t = arrancar({ cola: null, avisos: null }, { proc: true });
  const w = crearAvisosWorker({
    leerRastro: async () => "",
    emitir: () => {},
    registrar: (a) => t.avisos.registrar(a),
    alLider: (a) => void alLider.push(a),
  });
  const fila: FilaHilo = { id: CORRIDA, proyecto: "trama", estado: "trabajando", jefe_id: JEFE, jefe_maquina: "laptop" };
  await w.hilos([fila]);
  await w.hilos([{ ...fila, estado: "falta-info" }]);
  const ahora = Math.floor(Date.now() / 1000);
  await t.avisos.descubrir([]);
  await t.avisos.descubrir([{ ...fila, id: "otro", estado: "listo", inicio: ahora, duracion_s: 30 }]);
  assert.equal(t.avisos.entradas().length, 0);
  assert.deepEqual(
    alLider.filter((a) => a.jefe_id),
    [],
  );
});

test("un resultado largo de otra máquina llega con RESULTADO y la ruta donde quedó entero; uno corto no deja archivo", async () => {
  const carpeta = carpetaTemporal("resultados-remotos-");
  try {
    const t = arrancar({ cola: null, avisos: null }, { proc: true }, PRENDIDO, path.join(carpeta, "r"));
    const largo = `RESULTADO: ${"palabra ".repeat(3000)}\nVERIFICACION: npm test\nDECISION: nada`;
    const fin = (n: number, resultado: string): AvisoRemoto => ({ ...FALTA, clave: `c${n}:fin`, corrida: `c${n}`, tipo: "fin", resultado, falta: "" });
    await t.avisos.importarRemotos("pc", [fin(1, largo), fin(2, "RESULTADO: listo.\nDECISION: nada"), fin(3, "terminé sin bloque")]);
    await t.entregar();
    const texto = t.mandados.join("\n");
    assert.match(texto, /\(pc:c1\): terminó\.\n    RESULTADO: palabra/);
    const ruta = path.join(carpeta, "r", "pc-c1.md");
    assert.ok(texto.includes(`(recortado; entero: ${ruta})`), texto);
    assert.equal(readFileSync(ruta, "utf8"), largo);
    assert.match(texto, /\(pc:c2\): terminó\.\n    RESULTADO: listo\.\n    DECISION: nada\n-/);
    assert.ok(texto.includes(`(sin bloque RESULTADO; lo que dejó: ${path.join(carpeta, "r", "pc-c3.md")})`), texto);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test("lo que viaja desde la otra máquina conserva el encabezado RESULTADO y el final, aunque no entre", () => {
  const bloque = "RESULTADO: listo.\nDECISION: nada";
  assert.equal(recortarResultado(bloque, "c1", 100), bloque);
  assert.equal(recortarResultado(`${"charla\n".repeat(50)}${bloque}`, "c1", 100), bloque, "se va lo de antes del bloque");
  const r = recortarResultado(`RESULTADO: ${"x".repeat(2000)}\nFALTA: la clave.`, "c1", 500);
  assert.equal(r.length, 500);
  assert.match(r, /^RESULTADO: x+\n\[…recortado; entero en la máquina que lo corrió: `pa --hilo c1 -n 2 --tope 0`…\]\nx+\nFALTA: la clave\.$/);
  assert.equal(recortarResultado("y".repeat(900), "c1", 500).length, 500, "sin bloque también entra");
});
