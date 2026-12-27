// Tablero sin ruido: filtro «nada…» en DECISION, ruteo al líder (con caída al tablero si la sesión
// ya no existe), campo MOTIVO en PREGUNTA, deduplicación de `tablero agregar`, `tablero vencer [--seco]`,
// programador diario del motor e instrucciones cortas en contrato / lider-arma / ayuda.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { testPosix } from "./plataforma.ts";
import { cmdEsperar } from "../electron/cli/pa/async.ts";
import type { Pa } from "../electron/cli/pa/entorno.ts";
import { armarLanzamiento, type Corrida } from "../electron/cli/pa/lanzar.ts";
import { anotarTablero, bloqueDe, decisionEmpiezaConNada } from "../electron/cli/pa/ganchos.ts";
import { CONTRATO, CONTRATO_AGY, CONTRATO_CODEX } from "../electron/cli/pa/contrato.ts";
import { PROMPT_LOCAL } from "../electron/lider-arma.ts";
import { crearAvisosWorker, textoParaLider, type AvisoWorker, type FilaWorker } from "../electron/avisos-worker.ts";
import { crearAvisosPendientes } from "../electron/avisos-pendientes.ts";
import { main as tableroMain, titulosCasiIguales } from "../electron/cli/tablero.ts";
import { programarVencerDiario, vencerSiToca } from "../electron/tablero.ts";
import { esperarHasta } from "./esperar.ts";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const LIDER = "f234d27f-b1b4-4e5e-9431-ac0382576761";
const CLI_PY = fileURLToPath(new URL("../../motor/bin/tablero", import.meta.url));

function conTmp<T>(prefijo: string, fn: (dir: string) => T | Promise<T>): Promise<T> {
  const dir = carpetaTemporal(prefijo);
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => rmSync(dir, { recursive: true, force: true }));
}

function paFalso(raiz: string, extraEnv: Record<string, string | undefined> = {}): Pa {
  const home = path.join(raiz, "home");
  mkdirSync(home, { recursive: true });
  return {
    env: { HOME: home, PATH: process.env.PATH ?? "", ...extraEnv },
    io: { out: () => {}, err: () => {} },
    plat: process.platform === "win32" ? "win32" : "linux",
    home,
    bin: path.join(raiz, "motor", "bin"),
    state: path.join(raiz, "state"),
    lockdir: path.join(raiz, "state", "lock"),
    plan: "pro",
    puestos: 2,
    tope: 4,
    autocompact: null,
    ramWorkerMb: 2048,
    ramReservaMb: 6144,
    ramRecienMin: 3,
  };
}

function corrida(raiz: string, extra: Partial<Corrida> = {}): Corrida {
  return {
    slug: "demo",
    proyecto: "demo",
    ruta: raiz,
    rutaTrabajo: raiz,
    rama: "",
    base: "",
    puesto: "aca",
    usaWorktree: false,
    tengoLock: true,
    ts: "20261217-200000-1",
    origen: "",
    modelo: "claude-sonnet-5-5",
    esfuerzo: "medium",
    cuenta: "claude",
    maxTurns: "50",
    maxBudget: "",
    autocompact: "",
    baseDelta: [],
    leer: false,
    resume: false,
    conMcp: false,
    sid: "00000000-0000-4000-8000-000000000001",
    jefe: "",
    jefeId: "",
    async: false,
    lanzo: "jefe",
    tarea: "hacer algo",
    tareaJefe: "hacer algo",
    ...extra,
  };
}

async function correrTablero(dir: string, argv: string[], extraEnv: Record<string, string> = {}) {
  let out = "";
  let err = "";
  const env: Record<string, string | undefined> = {
    HOME: dir,
    TABLERO_DIR: path.join(dir, "tablero"),
    TABLERO_PANEL: "0",
    PA_STATE: path.join(dir, "pa"),
    PROYECTOS_REGISTRY: path.join(dir, "registry.json"),
    TRAMA_DUENO: "Ana",
    ...extraEnv,
  };
  const rc = await tableroMain(argv, env, { out: (s) => void (out += s), err: (s) => void (err += s) });
  return { rc, out: out.trim(), err: err.trim(), env };
}

function leerItems(dir: string): Record<string, any>[] {
  const f = path.join(dir, "tablero", "items.jsonl");
  if (!existsSync(f)) return [];
  return readFileSync(f, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

// ----------------------------------------------------------------------------- 1. DECISION que empieza con «nada»

test("1. decisionEmpiezaConNada: «nada» + puntuación/fin siempre es nada; «Nada de esto…» no", () => {
  for (const s of [
    "nada",
    "Nada.",
    "**nada**",
    "nada. Supuestos: usé la v2.",
    "nada. Quedó sin terminar: falta un test.",
    "nada, salvo que quieras otro nombre",
    "nada: todo resuelto",
    "nada (ningún supuesto)",
    "nada - sin pendientes",
    "nada — sin pendientes",
    "nada – sin pendientes",
  ]) {
    assert.equal(decisionEmpiezaConNada(s), true, `debería ser nada: ${s}`);
  }
  for (const s of [
    "",
    "Nada de esto se publica sin permiso.",
    "Nada que borrar en prod, pero hay que publicar v1.",
    "nadador",
    "Decidir si se borra la tabla vieja.",
  ]) {
    assert.equal(decisionEmpiezaConNada(s), false, `NO debería ser nada: ${s}`);
  }
});

testPosix("1. anotarTablero: DECISION «nada. Supuestos: …» o «nada. Quedó sin terminar…» nunca crea item; «Nada de esto…» sí (sin líder)", async () => {
  await conTmp("anotar-nada-", async (raiz) => {
    const log = path.join(raiz, "tablero.log");
    const tb = path.join(raiz, "tablero");
    writeFileSync(tb, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n`, { mode: 0o755 });
    const pa = paFalso(raiz, { PA_TABLERO: tb, TABLERO_DIR: raiz });

    for (const dec of ["nada. Supuestos: elegí azul.", "nada. Quedó sin terminar el paso 3.", "nada, ver detalle", "nada (listo)", "nada — ok"]) {
      const l = armarLanzamiento(pa, corrida(raiz));
      mkdirSync(path.dirname(l.out), { recursive: true });
      writeFileSync(l.out, JSON.stringify({ result: `RESULTADO: listo.\nDECISION: ${dec}\nSIGUE: nada` }));
      await anotarTablero(pa, l);
    }
    assert.equal(existsSync(log) ? readFileSync(log, "utf8") : "", "", "ninguna «nada…» debe crear item");

    const l2 = armarLanzamiento(pa, corrida(raiz));
    writeFileSync(l2.out, JSON.stringify({ result: "RESULTADO: listo.\nDECISION: Nada de esto se publica sin confirmación.\nSIGUE: nada" }));
    await anotarTablero(pa, l2);
    const anotado = existsSync(log) ? readFileSync(log, "utf8") : "";
    assert.match(anotado, /espera-dueno/, "«Nada de esto se publica sin…» sí entra");
  });
});

// ----------------------------------------------------------------------------- 2 y 3. Líder, MOTIVO y fallback

test("3. bloqueDe: lee MOTIVO válido y no rompe bloques viejos sin MOTIVO", () => {
  const viejo = "RESULTADO: ok\nDECISION: publicar\n\nPREGUNTA: ¿Publico?\nCONTEXTO: listo\nOPCION: Sí\nOPCION: No\nDEFECTO: 1";
  const bViejo = bloqueDe(viejo);
  assert.equal(bViejo.preguntas?.length, 1);
  assert.equal(bViejo.preguntas?.[0]?.p, "¿Publico?");
  assert.equal(bViejo.preguntas?.[0]?.m, undefined);

  for (const m of ["publicar", "borrar", "plata", "alcance", "se-ve"] as const) {
    const nuevo = `RESULTADO: ok\nDECISION: algo\n\nPREGUNTA: ¿Hacemos esto?\nMOTIVO: ${m}\nCONTEXTO: ctx\nOPCION: Sí\nOPCION: No\nDEFECTO: 1`;
    const b = bloqueDe(nuevo);
    assert.equal(b.preguntas?.[0]?.m, m, m);
  }

  const invalido = "RESULTADO: ok\nDECISION: algo\n\nPREGUNTA: ¿Tolerancia 0.05?\nMOTIVO: tecnico\nCONTEXTO: ctx\nOPCION: Sí\nOPCION: No\nDEFECTO: 1";
  assert.equal(bloqueDe(invalido).preguntas?.length, 1);
  assert.equal(bloqueDe(invalido).preguntas?.[0]?.m, undefined);
});

testPosix("2 y 3. anotarTablero con líder vivo: prosa o PREGUNTA sin MOTIVO válido NO van al tablero; con MOTIVO válido SÍ; sin sesión viva cae al tablero", async () => {
  await conTmp("anotar-lider-", async (raiz) => {
    const tb = path.join(raiz, "tablero");
    const hilosDir = path.join(raiz, "hilos");
    mkdirSync(hilosDir, { recursive: true });
    const lideresPath = path.join(hilosDir, "lideres.json");
    writeFileSync(lideresPath, JSON.stringify({ version: 1, lideres: [{ sid: LIDER, nombre: "l1", modelo: "claude-opus-5-5", effort: "high", creado: 1, ultimo: 1, cache_ttl_s: null, modo: "bypassPermissions" }] }));

    const correrCaso = async (nombre: string, result: string, jefeId: string, conLideres = true) => {
      const log = path.join(raiz, `${nombre}.log`);
      writeFileSync(tb, `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n`, { mode: 0o755 });
      const pa = paFalso(raiz, { PA_TABLERO: tb, TABLERO_DIR: raiz, HILOS_STATE: conLideres ? hilosDir : path.join(raiz, "vacio") });
      const l = armarLanzamiento(pa, corrida(raiz, { jefeId, ts: `20261217-200000-${nombre}` }));
      mkdirSync(path.dirname(l.out), { recursive: true });
      writeFileSync(l.out, JSON.stringify({ result }));
      await anotarTablero(pa, l);
      return existsSync(log) ? readFileSync(log, "utf8") : "";
    };

    const prosa = "RESULTADO: ok\nDECISION: Decidir si test-pose-cpp compara con tolerancia de 0,05 px.\nSIGUE: nada";
    const pregSinMotivo = "RESULTADO: ok\nDECISION: Elegir tolerancia.\nSIGUE: nada\n\nPREGUNTA: ¿Usamos 0,05 px?\nCONTEXTO: test\nOPCION: Sí\nOPCION: No\nDEFECTO: 1";
    const pregMotivoMal = "RESULTADO: ok\nDECISION: Elegir tolerancia.\nSIGUE: nada\n\nPREGUNTA: ¿Usamos 0,05 px?\nMOTIVO: tecnico\nCONTEXTO: test\nOPCION: Sí\nOPCION: No\nDEFECTO: 1";
    const pregConMotivo = "RESULTADO: ok\nDECISION: Publicar v0.4.0.\nSIGUE: nada\n\nPREGUNTA: ¿Publicamos v0.4.0?\nMOTIVO: publicar\nCONTEXTO: tests en verde\nOPCION: Sí\nOPCION: No\nDEFECTO: 1";

    assert.equal(await correrCaso("prosa-lider", prosa, LIDER, true), "", "prosa con líder vivo no va al tablero");
    assert.equal(await correrCaso("sin-motivo-lider", pregSinMotivo, LIDER, true), "", "PREGUNTA sin MOTIVO con líder vivo no va al tablero");
    assert.equal(await correrCaso("motivo-mal-lider", pregMotivoMal, LIDER, true), "", "PREGUNTA con MOTIVO inválido con líder vivo no va al tablero");
    assert.match(await correrCaso("con-motivo-lider", pregConMotivo, LIDER, true), /--tipo pregunta/, "PREGUNTA con MOTIVO válido sí va al tablero");

    // Sesión del líder ya no existe -> cae al tablero (no se pierde ninguna).
    assert.match(await correrCaso("prosa-lider-muerto", prosa, LIDER, false), /espera-dueno/, "si la sesión ya no existe, cae al tablero");
    assert.match(await correrCaso("sin-motivo-lider-muerto", pregSinMotivo, LIDER, false), /--tipo pregunta/, "si la sesión ya no existe, PREGUNTA sin MOTIVO cae al tablero");

    // Sin líder -> como hoy.
    assert.match(await correrCaso("prosa-sin-lider", prosa, "", true), /espera-dueno/, "sin líder, prosa entra al tablero");
    assert.match(await correrCaso("viejo-sin-lider", pregSinMotivo, "", true), /--tipo pregunta/, "sin líder, bloque viejo sin MOTIVO entra al tablero");
  });
});

test("2. avisos-worker y avisos-pendientes: marca «te toca a vos…» en el aviso y cae al tablero si la sesión desaparece antes de entregar", async () => {
  const resProsa = "RESULTADO: ajusté el test.\nVERIFICACION: npm test ok\nDECISION: Decidir si se integra la rama.\nSIGUE: nada";
  const resConMotivo = "RESULTADO: listo.\nVERIFICACION: ok\nDECISION: Publicar.\nSIGUE: nada\n\nPREGUNTA: ¿Publicamos?\nMOTIVO: publicar\nCONTEXTO: todo verde\nOPCION: Sí\nOPCION: No\nDEFECTO: 1";
  const fila = (id: string, estado: string): FilaWorker => ({ id, proyecto: "trama", estado, tarea: "tarea", modelo: "claude-a", jefe_id: LIDER, jefe: "l1" });

  const avisos: AvisoWorker[] = [];
  const av = crearAvisosWorker({
    leerRastro: async () => "",
    leerResultado: async (h) => (h.id === "w1" ? resProsa : resConMotivo),
    emitir: (a) => avisos.push(a),
    ahora: () => 1_000_000,
  });
  await av.hilos([fila("w1", "trabajando"), fila("w2", "trabajando")]);
  await av.hilos([fila("w1", "decision"), fila("w2", "decision")]);

  const a1 = avisos.find((a) => a.id === "w1")!;
  const a2 = avisos.find((a) => a.id === "w2")!;
  assert.equal(a1.decisionLider, true);
  assert.match(textoParaLider(a1), /te toca a vos: resolvela o, si es de la persona, preguntásela/);
  assert.equal(a2.decisionLider, undefined);
  assert.doesNotMatch(textoParaLider(a2), /te toca a vos/);

  // Si la sesión del líder ya no existe al entregar, cae al tablero en vez de perderse.
  const caidos: AvisoWorker[] = [];
  const pend = crearAvisosPendientes({
    guardar: () => {},
    proceso: () => null,
    existeLider: () => false,
    alTablero: (a) => void caidos.push(a),
    puedeEnTurno: () => false,
    encolar: () => {},
    filas: () => [],
    ahora: () => 1_000_000,
  });
  pend.registrar(a1);
  pend.liberar(a1);
  pend.entregar(LIDER);
  assert.equal(caidos.length, 1);
  assert.equal(caidos[0]!.id, "w1");
  // No se vuelve a mandar una segunda vez.
  pend.entregar(LIDER);
  assert.equal(caidos.length, 1);
});

// ----------------------------------------------------------------------------- 4. Deduplicación en tablero agregar

test("4. titulosCasiIguales: une versiones y títulos casi iguales; evita falsos positivos", () => {
  assert.equal(titulosCasiIguales("Probar X 0.3.52", "Probar X 0.3.59"), true);
  assert.equal(titulosCasiIguales("Probar Trama v0.3.52 en Windows", "Probar Trama v0.3.59 en Windows"), true);
  assert.equal(titulosCasiIguales("¿Publicamos la versión nueva?", "Publicamos la version nueva"), true);
  assert.equal(titulosCasiIguales("Decidir si se borra la tabla vieja de sesiones", "Decidir si se borra la tabla vieja de sesiones en prod"), true);

  // Falsos positivos: preguntas distintas del mismo proyecto NO se unen.
  assert.equal(titulosCasiIguales("¿Publicamos la versión nueva?", "¿Borramos la tabla vieja de sesiones?"), false);
  assert.equal(titulosCasiIguales("Elegir el nombre del botón", "Elegir el color del botón"), false);
  assert.equal(titulosCasiIguales("Probar el login en Linux", "Probar el instalador en Linux"), false);
  assert.equal(titulosCasiIguales("Probar Trama 0.3.52 en Linux", "Probar Trama 0.3.52 en Windows"), false);
  assert.equal(titulosCasiIguales("Probar X 0.3.52", "Probar Y 0.3.52"), false);
  assert.equal(titulosCasiIguales("¿Activamos el modo oscuro?", "¿Activamos el modo privado?"), false);
});

test("4. tablero agregar a espera-dueno: une casi-duplicado del mismo proyecto (TS y Python), suma detalle y avisa por stderr", async () => {
  await conTmp("tablero-dedup-", async (dir) => {
    const r1 = await correrTablero(dir, ["agregar", "Probar Trama 0.3.52", "--columna", "espera-dueno", "--proyecto", "trama", "--origen", "pa", "--detalle", "primer detalle"]);
    assert.equal(r1.rc, 0, r1.err);
    const r2 = await correrTablero(dir, ["agregar", "Probar Trama 0.3.59", "--columna", "espera-dueno", "--proyecto", "trama", "--origen", "pa", "--detalle", "segundo detalle"]);
    assert.equal(r2.rc, 0, r2.err);
    assert.equal(r2.out, r1.out, "debe devolver el id existente");
    assert.match(r2.err, /parecido|existe/, "debe avisar por stderr");

    // Pregunta distinta del mismo proyecto sí crea otro item.
    const r3 = await correrTablero(dir, ["agregar", "Elegir el color del botón", "--columna", "espera-dueno", "--proyecto", "trama", "--origen", "pa"]);
    assert.equal(r3.rc, 0, r3.err);
    assert.notEqual(r3.out, r1.out);

    // Mismo título en OTRO proyecto sí crea otro item.
    const r4 = await correrTablero(dir, ["agregar", "Probar Trama 0.3.59", "--columna", "espera-dueno", "--proyecto", "otro", "--origen", "pa"]);
    assert.equal(r4.rc, 0, r4.err);
    assert.notEqual(r4.out, r1.out);

    const its = leerItems(dir);
    assert.equal(its.length, 3);
    assert.match(its[0]!.detalle, /primer detalle/);
    assert.match(its[0]!.detalle, /segundo detalle/);
  });
});

// ----------------------------------------------------------------------------- 5. tablero vencer [--seco] y programador diario

test("5. tablero vencer [--seco]: vence pruebas >=21d a tirado y preguntas >=45d a ideas; protege hasta futuro, respondidas y creadas por la persona", async () => {
  await conTmp("tablero-vencer-", async (dir) => {
    const hace = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();
    const manana = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    mkdirSync(path.join(dir, "tablero"), { recursive: true });
    const base = { proyecto: "trama", detalle: "", prueba: "", origen: "pa", clave: "", head: null, cerrado: null, hasta: null };
    const semillas = [
      // 1: prueba de 22 días -> vence a tirado
      { ...base, id: 1, columna: "espera-dueno", tipo: "prueba", prueba: "mirar ventana", titulo: "Probar ventana vieja", creado: hace(25), tocado: hace(22) },
      // 2: prueba de 10 días -> no vence
      { ...base, id: 2, columna: "espera-dueno", tipo: "prueba", prueba: "mirar botón", titulo: "Probar botón reciente", creado: hace(10), tocado: hace(10) },
      // 3: pregunta de 50 días -> vence a ideas
      { ...base, id: 3, columna: "espera-dueno", tipo: "pregunta", titulo: "Decidir algo viejo", creado: hace(50), tocado: hace(50) },
      // 4: pregunta de 30 días -> no vence (límite 45d)
      { ...base, id: 4, columna: "espera-dueno", tipo: "pregunta", titulo: "Decidir algo medio", creado: hace(30), tocado: hace(30) },
      // 5: prueba vieja con hasta futuro -> protegida
      { ...base, id: 5, columna: "espera-dueno", tipo: "prueba", prueba: "x", titulo: "Probar pospuesto", creado: hace(30), tocado: hace(30), hasta: manana },
      // 6: pregunta vieja con respuesta -> protegida
      { ...base, id: 6, columna: "espera-dueno", tipo: "pregunta", titulo: "Pregunta contestada", creado: hace(60), tocado: hace(60), respuesta: { texto: "sí", fecha: hace(55) } },
      // 7: pregunta vieja creada por la persona (trama / usuario / shark) -> protegida
      { ...base, id: 7, columna: "espera-dueno", tipo: "pregunta", titulo: "Creada por la persona", origen: "trama", creado: hace(60), tocado: hace(60) },
      // 8: prueba vieja creada por shark -> protegida
      { ...base, id: 8, columna: "espera-dueno", tipo: "prueba", prueba: "x", titulo: "Prueba por voz", origen: "shark", creado: hace(30), tocado: hace(30) },
      // 9: en otra columna -> no se toca
      { ...base, id: 9, columna: "bandeja", tipo: "pregunta", titulo: "En bandeja vieja", creado: hace(90), tocado: hace(90) },
    ];
    writeFileSync(path.join(dir, "tablero", "items.jsonl"), semillas.map((x) => JSON.stringify(x)).join("\n") + "\n");

    // --seco: reporta 2 pero no modifica nada.
    const seco = await correrTablero(dir, ["vencer", "--seco"]);
    assert.equal(seco.rc, 0, seco.err);
    assert.match(seco.out, /vencidos \(seco\): 2/);
    assert.equal(leerItems(dir).find((x) => x.id === 1)!.columna, "espera-dueno");
    assert.equal(leerItems(dir).find((x) => x.id === 3)!.columna, "espera-dueno");

    // Real: mueve #1 a tirado y #3 a ideas con nota de por qué y reversible.
    const real = await correrTablero(dir, ["vencer"]);
    assert.equal(real.rc, 0, real.err);
    assert.match(real.out, /vencidos: 2/);

    const its = leerItems(dir);
    const porId = (id: number) => its.find((x) => x.id === id)!;
    assert.equal(porId(1).columna, "tirado");
    assert.ok(porId(1).cerrado, "tirado debe quedar con cerrado");
    assert.match(porId(1).detalle, /vencido.*21|sin tocar hace/i);
    assert.match(porId(1).detalle, /tablero mover 1 --columna espera-dueno/);

    assert.equal(porId(3).columna, "ideas");
    assert.equal(porId(3).cerrado, null, "ideas sigue abierto");
    assert.match(porId(3).detalle, /sin tocar hace/i);
    assert.match(porId(3).detalle, /tablero mover 3 --columna espera-dueno/);

    for (const id of [2, 4, 5, 6, 7, 8]) assert.equal(porId(id).columna, "espera-dueno", `item ${id} no debió vencerse`);
    assert.equal(porId(9).columna, "bandeja");
  });
});

test("5. vencerSiToca y programarVencerDiario: corre una vez por día y recuerda la marca entre reinicios", async () => {
  await conTmp("vencer-diario-", async (dir) => {
    const marca = path.join(dir, "tablero-vencer-ultimo");
    let t = 1_700_000_000_000;
    let corridas = 0;
    const opts = {
      marca,
      correr: async () => {
        corridas++;
      },
      ahora: () => t,
    };
    const parar = programarVencerDiario({ ...opts, cadaMs: 1_000_000 });
    try {
      await esperarHasta(() => corridas === 1);
    } finally {
      parar();
    }
    assert.equal(corridas, 1, "primera vez corre al arrancar");

    // Reinicio 2 horas después: no vuelve a correr.
    t += 2 * 3600_000;
    assert.equal(await vencerSiToca(opts), false);
    assert.equal(corridas, 1, "dentro de las 24 h no repite");

    // Al día siguiente (>24h): vuelve a correr.
    t += 23 * 3600_000;
    assert.equal(await vencerSiToca(opts), true);
    assert.equal(corridas, 2, "pasadas 24 h corre de nuevo");
  });
});

testPosix("4 y 5. motor/bin/tablero (Python) tiene el mismo comportamiento en dedup y vencer", async () => {
  await conTmp("tablero-py-", async (dir) => {
    const env = {
      ...process.env,
      HOME: dir,
      TABLERO_DIR: path.join(dir, "tablero"),
      TABLERO_PANEL: "0",
      PA_STATE: path.join(dir, "pa"),
      PROYECTOS_REGISTRY: path.join(dir, "registry.json"),
      TRAMA_DUENO: "Ana",
      TRAMA_TABLERO: "py",
    };
    const py = (...args: string[]) => spawnSync(CLI_PY, args, { env, encoding: "utf8" });
    const a1 = py("agregar", "Probar Trama 0.3.52", "--columna", "espera-dueno", "--proyecto", "trama", "--origen", "pa", "--detalle", "uno");
    assert.equal(a1.status, 0, a1.stderr);
    const a2 = py("agregar", "Probar Trama 0.3.59", "--columna", "espera-dueno", "--proyecto", "trama", "--origen", "pa", "--detalle", "dos");
    assert.equal(a2.status, 0, a2.stderr);
    assert.equal(a2.stdout.trim(), a1.stdout.trim());
    assert.match(a2.stderr, /parecido|existe/);

    const v = py("vencer", "--seco");
    assert.equal(v.status, 0, v.stderr);
    assert.match(v.stdout, /vencidos \(seco\): 0/);
  });
});

// ----------------------------------------------------------------------------- 6. Instrucciones

test("6. Instrucciones en contrato, lider-arma y ayuda de tablero agregar (sin alargar el contrato)", async () => {
  for (const texto of [CONTRATO, CONTRATO_AGY, CONTRATO_CODEX]) {
    assert.match(texto, /MOTIVO:\s*publicar\s*\|\s*borrar\s*\|\s*plata\s*\|\s*alcance\s*\|\s*se-ve/);
    assert.match(texto, /tablero listar --proyecto/);
    assert.match(texto, /sobrevive a la sesión/);
    assert.match(texto, /quedó\s+sin terminar/i);
  }
  // El contrato base antes pesaba ~6200 chars; el nuevo tiene que quedar más corto.
  // 5600: entró el renglón CAMBIO del registro (FRASE_CAMBIO, menos de 200).
  assert.ok(CONTRATO.length <= 5600, `contrato demasiado largo (${CONTRATO.length} chars)`);

  assert.match(PROMPT_LOCAL, /sobrevive a la sesión/);
  assert.match(PROMPT_LOCAL, /tablero listar --proyecto/);
  assert.match(PROMPT_LOCAL, /publicar/);

  await conTmp("tablero-ayuda-", async (dir) => {
    const h = await correrTablero(dir, ["agregar", "-h"]);
    assert.equal(h.rc, 0);
    assert.match(h.out, /sobrevive a la sesión/);
    assert.match(h.out, /tablero listar --proyecto/);
    assert.match(h.out, /publicar/);
  });
});

// ----------------------------------------------------------------------------- la pregunta que no salió al celular

const NO_SALIO = /^pa: la pregunta #1 quedó guardada pero NO se mandó al celular: la opción a .* tiene 200 letras y el tope es \d+\n$/;

testPosix("anotarTablero: si `tablero` guardó la pregunta y no la mandó al celular, pa lo dice en una línea; el resto de su stderr no pasa", async () => {
  await conTmp("anotar-celular-", async (raiz) => {
    // El `tablero` de verdad, con una opción que el panel no acepta: avisa sin llegar a llamar a nadie (y el puerto no es de nadie).
    const tb = path.join(raiz, "tb");
    const cli = fileURLToPath(new URL("../dist-electron/cli/tablero.js", import.meta.url));
    writeFileSync(tb, `#!/bin/sh\necho 'tablero: otra cosa' >&2\nexec '${process.execPath}' '${cli}' "$@"\n`, { mode: 0o755 });
    const correrCon = async (opcion: string, ts: string) => {
      const dicho: string[] = [];
      const pa = paFalso(raiz, { PA_TABLERO: tb, TABLERO_DIR: path.join(raiz, ts), TABLERO_VISTA: path.join(raiz, `${ts}.json`), TABLERO_PANEL_URL: "http://127.0.0.1:1", PA_STATE: path.join(raiz, "state") });
      const l = armarLanzamiento(pa, corrida(raiz, { ts }));
      pa.io.err = (t) => void dicho.push(t);
      mkdirSync(path.dirname(l.out), { recursive: true });
      writeFileSync(l.out, JSON.stringify({ result: `RESULTADO: listo.\nDECISION: elegir.\nSIGUE: nada\n\nPREGUNTA: ¿De qué color va el botón?\nMOTIVO: se-ve\nOPCION: ${opcion}\nOPCION: La otra\nDEFECTO: 1` }));
      await anotarTablero(pa, l);
      assert.match(readFileSync(path.join(raiz, ts, "items.jsonl"), "utf8"), /color va el botón/, "la pregunta quedó guardada");
      return dicho.join("");
    };
    assert.match(await correrCon("x".repeat(200), "20261224-200000-1"), NO_SALIO);
    assert.equal(await correrCon("Ésta", "20261224-200000-2"), "");
  });
});

testPosix("--esperar muestra el aviso del celular aunque la corrida lo escriba en su .log después de entregar el resultado", async () => {
  await conTmp("esperar-celular-", async (raiz) => {
    const aviso = "pa: la pregunta #7 quedó guardada pero NO se mandó al celular: el panel contestó 400";
    const dicho: string[] = [];
    let salida = "";
    const pa = paFalso(raiz, { PA_JEFE: "", PA_JEFE_ID: "" });
    const dir = path.join(pa.state, "demo");
    mkdirSync(dir, { recursive: true });
    const base = path.join(dir, "20261224-210000-1");
    writeFileSync(`${base}.json`, JSON.stringify({ result: "RESULTADO: listo.\nDECISION: elegir.\n\nPREGUNTA: ¿Cuál va?\nMOTIVO: se-ve\nOPCION: a\nOPCION: b" }));
    writeFileSync(`${base}.log`, "arrancó\n");
    writeFileSync(`${base}.listo`, `salida=${base}.json\nrc=0\nsid=\n`);
    // La corrida sigue viva (somos nosotros) hasta que, con el resultado ya mostrado, termina de anotar.
    writeFileSync(`${base}.pid`, `${process.pid}\n`);
    pa.io.err = (t) => void dicho.push(t);
    pa.io.out = (t) => void (salida += t);
    const espera = cmdEsperar(pa, ["demo", "--id", path.basename(base)], { pausaMs: 10 });
    await esperarHasta(() => salida.includes("RESULTADO"));
    writeFileSync(`${base}.log`, `arrancó\n${aviso}\notra línea\n`);
    rmSync(`${base}.pid`);
    assert.equal(await espera, 0);
    assert.ok(dicho.includes(`${aviso}\n`), dicho.join(""));
    assert.doesNotMatch(dicho.join(""), /otra línea|arrancó/);
  });
});
