import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { DICTADO_TIMEOUT_MS, motorHandy } from "../electron/dictado.ts";
import { ErrorPrivadoDictado, transcribirPrivado, type EjecutarDictado } from "../electron/privado-dictado.ts";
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
  const raiz = mkdtempSync(path.join(os.tmpdir(), "privado-dictado-"));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const dictado = path.join(raiz, "estado", "dictado");
  const handy = motorHandy("/prueba/handy");
  const llamadas: { args: string[]; env: NodeJS.ProcessEnv; timeout: number; wav: string; enDisco: boolean; modo: number }[] = [];
  return { raiz, dictado, handy, llamadas };
}

/** Un `handy` falso: anota lo que recibe, mira el WAV mientras "corre" y responde lo que se le pida. */
function falso(
  llamadas: { args: string[]; env: NodeJS.ProcessEnv; timeout: number; wav: string; enDisco: boolean; modo: number }[],
  responder: () => Promise<string> | string,
): EjecutarDictado {
  return async (_bin, args, o) => {
    const archivo = args[args.indexOf("--transcribe-file") + 1];
    llamadas.push({
      args, env: o.env, timeout: o.timeout, wav: archivo,
      enDisco: existsSync(archivo), modo: existsSync(archivo) ? statSync(archivo).mode & 0o777 : -1,
    });
    return responder();
  };
}

test("el WAV y XDG_DATA_HOME quedan dentro de <raiz>/estado/dictado/ y el WAV es 0600", async (t) => {
  const { raiz, dictado, handy, llamadas } = preparar(t);
  const texto = await transcribirPrivado(wav(), {
    raiz, motores: [handy], modelo: "modelo-elegido", ejecutar: falso(llamadas, () => '{"text":"  hola mundo  "}'),
  });
  assert.equal(texto, "hola mundo");
  const [l] = llamadas;
  assert.ok(l.wav.startsWith(dictado + path.sep), l.wav);
  assert.equal(l.enDisco, true);
  // En Windows no hay permisos POSIX (el archivo sale 0666) y Privado no existe ahí.
  if (process.platform !== "win32") assert.equal(l.modo, 0o600);
  assert.ok(l.env.XDG_DATA_HOME?.startsWith(dictado + path.sep), l.env.XDG_DATA_HOME);
  assert.equal(path.basename(l.env.XDG_DATA_HOME ?? ""), "datos");
  assert.deepEqual(l.args.slice(l.args.indexOf("--model")), ["--model", "modelo-elegido"]);
  assert.equal(l.timeout, DICTADO_TIMEOUT_MS);
  assert.equal(existsSync(dictado), false, "la carpeta de trabajo se borró al terminar");
});

test("al fallar la carpeta se borra y el error es sólo el código, sin stderr ni rutas", async (t) => {
  const { raiz, dictado, handy, llamadas } = preparar(t);
  const error = await transcribirPrivado(wav(), {
    raiz, motores: [handy],
    ejecutar: falso(llamadas, () => {
      throw Object.assign(new Error(`Command failed: /prueba/handy --transcribe-file ${raiz}/x.wav`), { code: 1, stderr: "stderr SECRETO" });
    }),
  }).then(() => assert.fail("tenía que fallar"), (e: unknown) => e);
  assert.ok(error instanceof ErrorPrivadoDictado);
  assert.equal((error as ErrorPrivadoDictado).codigo, "dictado");
  assert.equal(error.message, "dictado");
  assert.ok(!error.message.includes("SECRETO") && !error.message.includes(raiz));
  assert.equal(existsSync(dictado), false);
});

test("al vencer el tiempo la carpeta se borra y el error sale como dictado", async (t) => {
  const { raiz, dictado, handy, llamadas } = preparar(t);
  const error = await transcribirPrivado(wav(), {
    raiz, motores: [handy],
    ejecutar: falso(llamadas, () => {
      throw Object.assign(new Error("muerto"), { killed: true, signal: "SIGKILL" });
    }),
  }).then(() => assert.fail("tenía que vencer"), (e: unknown) => e);
  assert.equal((error as ErrorPrivadoDictado).codigo, "dictado");
  assert.equal(existsSync(dictado), false);
  assert.equal(llamadas.length, 1);
});

test("sin Handy el error es falta y no se llega a correr nada", async (t) => {
  const { raiz, dictado, llamadas } = preparar(t);
  const error = await transcribirPrivado(wav(), { raiz, motores: [], ejecutar: falso(llamadas, () => "") })
    .then(() => assert.fail("tenía que faltar Handy"), (e: unknown) => e);
  assert.equal((error as ErrorPrivadoDictado).codigo, "falta");
  assert.equal(llamadas.length, 0);
  assert.equal(existsSync(dictado), false);
});

test("un WAV que no es de 16 kHz no toca el disco", async (t) => {
  const { raiz, dictado, handy, llamadas } = preparar(t);
  const error = await transcribirPrivado(wav(1600, 8000), { raiz, motores: [handy], ejecutar: falso(llamadas, () => "x") })
    .then(() => assert.fail("tenía que rechazar el WAV"), (e: unknown) => e);
  assert.equal((error as ErrorPrivadoDictado).codigo, "dictado");
  assert.equal(llamadas.length, 0);
  assert.equal(existsSync(dictado), false);
});

test("los restos de un dictado viejo se borran antes de empezar", async (t) => {
  const { raiz, dictado, handy, llamadas } = preparar(t);
  const viejo = path.join(dictado, "viejo");
  mkdirSync(viejo, { recursive: true });
  writeFileSync(path.join(viejo, "dictado-anterior.wav"), "restos");
  let quedaba = true;
  await transcribirPrivado(wav(), {
    raiz, motores: [handy], modelo: "m",
    ejecutar: falso(llamadas, () => {
      quedaba = existsSync(viejo);
      return "hola";
    }),
  });
  assert.equal(quedaba, false, "el resto viejo ya no estaba cuando corrió Handy");
  assert.equal(existsSync(dictado), false);
});

test("una transcripción a la vez: la segunda espera a que termine la primera", async (t) => {
  const { raiz, handy } = preparar(t);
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
  const primera = transcribirPrivado(wav(), { raiz, motores: [handy], modelo: "m", ejecutar });
  const segunda = transcribirPrivado(wav(), { raiz, motores: [handy], modelo: "m", ejecutar });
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
