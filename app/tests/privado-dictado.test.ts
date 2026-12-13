import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { DICTADO_TIMEOUT_MS, motorHandy } from "../electron/dictado.ts";
import { ErrorPrivadoDictado, limpiarDictados, transcribirPrivado, type EjecutarDictado } from "../electron/privado-dictado.ts";
import { crearBloqueo } from "../electron/privado/bloqueo.ts";
import { prepararBoveda } from "../electron/privado/boveda.ts";
import { alPedirBloqueo } from "../electron/privado/estado.ts";
import { crearManejadores, type Deps } from "../electron/privado/manejadores.ts";

/** Un WAV válido de 16 kHz mono, 16 bits: lo que manda la página. */
function wav(muestras = 1600, hz = 16000): Uint8Array {
  const datos = muestras * 2;
  const b = Buffer.alloc(44 + datos);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + datos, 4);
  b.write("WAVE", 8);
  b.write("fmt ", 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(hz, 24);
  b.writeUInt32LE(hz * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(datos, 40);
  return Uint8Array.from(b);
}

function preparar(t: TestContext) {
  const runtime = mkdtempSync(path.join(os.tmpdir(), "privado-dictado-"));
  t.after(() => rmSync(runtime, { recursive: true, force: true }));
  const trama = path.join(runtime, "trama");
  const trabajos = () => (existsSync(trama) ? readdirSync(trama) : []);
  const handy = motorHandy("/prueba/handy");
  const llamadas: { args: string[]; env: NodeJS.ProcessEnv; timeout: number; wav: string; enDisco: boolean; modo: number; modoCarpeta: number }[] = [];
  return { runtime, trama, trabajos, handy, llamadas };
}

/** Un `handy` falso: anota lo que recibe, mira el WAV mientras "corre" y responde lo que se le pida. */
function falso(
  llamadas: { args: string[]; env: NodeJS.ProcessEnv; timeout: number; wav: string; enDisco: boolean; modo: number; modoCarpeta: number }[],
  responder: () => Promise<string> | string,
): EjecutarDictado {
  return async (_bin, args, o) => {
    const archivo = args[args.indexOf("--transcribe-file") + 1];
    llamadas.push({
      args, env: o.env, timeout: o.timeout, wav: archivo,
      enDisco: existsSync(archivo), modo: existsSync(archivo) ? statSync(archivo).mode & 0o777 : -1,
      modoCarpeta: statSync(path.dirname(archivo)).mode & 0o777,
    });
    return responder();
  };
}

test("el WAV y XDG_DATA_HOME quedan en <runtime>/trama/privado-dictado-*, carpeta 0700 y WAV 0600", async (t) => {
  const { runtime, trama, trabajos, handy, llamadas } = preparar(t);
  const texto = await transcribirPrivado(wav(), {
    runtime, motores: [handy], modelo: "modelo-elegido", ejecutar: falso(llamadas, () => '{"text":"  hola mundo  "}'),
  });
  assert.equal(texto, "hola mundo");
  const [l] = llamadas;
  const trabajo = path.dirname(l.wav);
  assert.equal(path.dirname(trabajo), trama);
  assert.match(path.basename(trabajo), /^privado-dictado-/);
  assert.equal(l.enDisco, true);
  // En Windows no hay permisos POSIX (el archivo sale 0666) y Privado no existe ahí.
  if (process.platform !== "win32") {
    assert.equal(l.modo, 0o600);
    assert.equal(l.modoCarpeta, 0o700);
  }
  assert.equal(l.env.XDG_DATA_HOME, path.join(trabajo, "datos"));
  assert.deepEqual(l.args.slice(l.args.indexOf("--model")), ["--model", "modelo-elegido"]);
  assert.equal(l.timeout, DICTADO_TIMEOUT_MS);
  assert.deepEqual(trabajos(), [], "la carpeta de trabajo se borró al terminar");
});

test("al fallar la carpeta se borra y el error es sólo el código, sin stderr ni rutas", async (t) => {
  const { runtime, trama, trabajos, handy, llamadas } = preparar(t);
  const error = await transcribirPrivado(wav(), {
    runtime, motores: [handy],
    ejecutar: falso(llamadas, () => {
      throw Object.assign(new Error(`Command failed: /prueba/handy --transcribe-file ${runtime}/x.wav`), { code: 1, stderr: "stderr SECRETO" });
    }),
  }).then(() => assert.fail("tenía que fallar"), (e: unknown) => e);
  assert.ok(error instanceof ErrorPrivadoDictado);
  assert.equal((error as ErrorPrivadoDictado).codigo, "dictado");
  assert.equal(error.message, "dictado");
  assert.ok(!error.message.includes("SECRETO") && !error.message.includes(runtime));
  assert.deepEqual(trabajos(), []);
});

test("al vencer el tiempo la carpeta se borra y el error sale como dictado", async (t) => {
  const { runtime, trama, trabajos, handy, llamadas } = preparar(t);
  const error = await transcribirPrivado(wav(), {
    runtime, motores: [handy],
    ejecutar: falso(llamadas, () => {
      throw Object.assign(new Error("muerto"), { killed: true, signal: "SIGKILL" });
    }),
  }).then(() => assert.fail("tenía que vencer"), (e: unknown) => e);
  assert.equal((error as ErrorPrivadoDictado).codigo, "dictado");
  assert.deepEqual(trabajos(), []);
  assert.equal(llamadas.length, 1);
});

test("sin Handy el error es falta y no se llega a correr nada", async (t) => {
  const { runtime, trabajos, llamadas } = preparar(t);
  const error = await transcribirPrivado(wav(), { runtime, motores: [], ejecutar: falso(llamadas, () => "") })
    .then(() => assert.fail("tenía que faltar Handy"), (e: unknown) => e);
  assert.equal((error as ErrorPrivadoDictado).codigo, "falta");
  assert.equal(llamadas.length, 0);
  assert.deepEqual(trabajos(), []);
});

test("un WAV que no es de 16 kHz no toca el disco", async (t) => {
  const { runtime, trama, trabajos, handy, llamadas } = preparar(t);
  const error = await transcribirPrivado(wav(1600, 8000), { runtime, motores: [handy], ejecutar: falso(llamadas, () => "x") })
    .then(() => assert.fail("tenía que rechazar el WAV"), (e: unknown) => e);
  assert.equal((error as ErrorPrivadoDictado).codigo, "dictado");
  assert.equal(llamadas.length, 0);
  assert.deepEqual(trabajos(), []);
});

test("los restos de un dictado viejo se borran antes de empezar", async (t) => {
  const { runtime, trama, trabajos, handy, llamadas } = preparar(t);
  const viejo = path.join(trama, "privado-dictado-viejo");
  mkdirSync(viejo, { recursive: true });
  writeFileSync(path.join(viejo, "dictado-anterior.wav"), "restos");
  let quedaba = true;
  await transcribirPrivado(wav(), {
    runtime, motores: [handy], modelo: "m",
    ejecutar: falso(llamadas, () => {
      quedaba = existsSync(viejo);
      return "hola";
    }),
  });
  assert.equal(quedaba, false, "el resto viejo ya no estaba cuando corrió Handy");
  assert.deepEqual(trabajos(), []);
});

test("una transcripción a la vez: la segunda espera a que termine la primera", async (t) => {
  const { runtime, handy } = preparar(t);
  const orden: string[] = [];
  let liberar!: () => void;
  const cerrojo = new Promise<void>((ok) => { liberar = ok; });
  let n = 0;
  const ejecutar: EjecutarDictado = async () => {
    const yo = ++n;
    orden.push(`inicio ${yo}`);
    if (yo === 1) await cerrojo;
    orden.push(`fin ${yo}`);
    return "x";
  };
  const primera = transcribirPrivado(wav(), { runtime, motores: [handy], modelo: "m", ejecutar });
  const segunda = transcribirPrivado(wav(), { runtime, motores: [handy], modelo: "m", ejecutar });
  liberar();
  await Promise.all([primera, segunda]);
  assert.deepEqual(orden, ["inicio 1", "fin 1", "inicio 2", "fin 2"]);
});

test("con la bóveda cerrada, privado:transcribir contesta cerrada y no transcribe", async () => {
  let llamadas = 0;
  const deps = {
    sitio: { base: "", runtime: "", nodo: "", guion: "", host: "127.0.0.1", puerto: 1 },
    rutaAjustes: "", uid: 0, gid: 0, claude: "", sistema: [],
    modelo: async () => { throw new Error("no"); },
    pantalla: { mostrar: async () => "negro" as const, ocultar: async () => {} },
    emitir: () => {},
    transcribir: async () => { llamadas++; return "x"; },
  } as unknown as Deps;
  const m = crearManejadores(deps);
  assert.deepEqual(await m["privado:transcribir"](Uint8Array.of(1, 2)), { ok: false, error: "cerrada" });
  assert.deepEqual(await m["privado:transcribir"]("no es un WAV"), { ok: false, error: "falta" });
  assert.equal(llamadas, 0);
});

test("cerrar la bóveda corta a Handy, borra la carpeta de trabajo y descarta lo que esperaba", async (t) => {
  const { runtime, handy, trabajos } = preparar(t);
  let empezo!: () => void;
  const corriendo = new Promise<void>((ok) => { empezo = ok; });
  let corridas = 0;
  const ejecutar: EjecutarDictado = (_bin, _args, o) => new Promise((_ok, mal) => {
    corridas++;
    o.signal?.addEventListener("abort", () => mal(new Error("cortado")));
    empezo();
  });
  const opciones = { runtime, motores: [handy], modelo: "m", ejecutar };
  const primera = assert.rejects(transcribirPrivado(wav(), opciones), { message: "dictado" });
  const segunda = assert.rejects(transcribirPrivado(wav(), opciones), { message: "dictado" });
  await corriendo;
  limpiarDictados(runtime);
  assert.deepEqual(trabajos(), []);
  await Promise.all([primera, segunda]);
  assert.equal(corridas, 1);
});

/** Todo lo que hay bajo `carpeta`, con el contenido de los archivos, sin seguir enlaces. */
function foto(carpeta: string): string[] {
  return readdirSync(carpeta).sort().flatMap((nombre) => {
    const ruta = path.join(carpeta, nombre);
    const e = lstatSync(ruta);
    if (e.isDirectory()) return [ruta + "/", ...foto(ruta)];
    return [e.isFile() ? `${ruta} ${readFileSync(ruta, "utf8")}` : ruta];
  });
}

// El camino de verdad: la bóveda abierta (con la preparación real) y el dictado pedido por el canal de la ventana.
test("con enlaces plantados donde estaba la carpeta del dictado no se toca nada fuera", { skip: process.platform !== "linux" }, async (t) => {
  for (const plantado of ["estado", "estado/dictado"]) {
    const { runtime, handy, llamadas } = preparar(t);
    const raiz = mkdtempSync(path.join(os.tmpdir(), "privado-dictado-boveda-"));
    const afuera = mkdtempSync(path.join(os.tmpdir(), "privado-dictado-afuera-"));
    t.after(() => {
      rmSync(raiz, { recursive: true, force: true });
      rmSync(afuera, { recursive: true, force: true });
    });
    mkdirSync(path.join(afuera, "dictado", "u", "datos"), { recursive: true });
    writeFileSync(path.join(afuera, "dictado", "u", "datos", "ajeno"), "no tocar");
    mkdirSync(path.dirname(path.join(raiz, plantado)), { recursive: true });
    symlinkSync(plantado === "estado" ? afuera : path.join(afuera, "dictado"), path.join(raiz, plantado));
    const antes = foto(afuera);
    const sesion = { raiz, montaje: raiz, pidGuardian: 1, resolv: "", cerrar: async () => {}, alCerrar() {} };
    const m = crearManejadores({
      sitio: { base: raiz, runtime, nodo: "", guion: "", host: "127.0.0.1", puerto: 1 },
      rutaAjustes: path.join(runtime, "ajustes.json"), uid: 1000, gid: 1000, claude: "", sistema: [],
      modelo: async () => { throw new Error("no"); },
      pantalla: { mostrar: async () => "negro" as const, ocultar: async () => {} },
      emitir: () => {}, cada: () => () => {},
      transcribir: (datos) => transcribirPrivado(datos, { runtime, motores: [handy], modelo: "m", ejecutar: falso(llamadas, () => "hola") }),
      limpiarDictado: () => limpiarDictados(runtime),
      partes: {
        disponible: () => ({ ok: true }), existe: () => true,
        abrir: async () => { prepararBoveda(raiz); return sesion; },
        crearPrivado: () => ({ cerrar: async () => {} }),
        crearBloqueo,
      } as unknown as NonNullable<Deps["partes"]>,
    });
    assert.equal((await m["privado:abrir"]("frase de ejemplo")).ok, true);
    assert.deepEqual(await m["privado:transcribir"](wav()), { ok: true, texto: "hola" });
    assert.equal(existsSync(path.join(raiz, "estado", "dictado")), false);
    await m["privado:bloquear"]();
    alPedirBloqueo(null);
    assert.deepEqual(foto(afuera), antes);
    for (const ruta of [llamadas[0].wav, llamadas[0].env.XDG_DATA_HOME ?? ""]) assert.ok(ruta.startsWith(runtime + path.sep), ruta);
  }
});
