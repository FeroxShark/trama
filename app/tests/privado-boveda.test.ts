import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { crearBloqueo } from "../electron/privado/bloqueo.ts";
import { abrir, cambiarFrase, crear, disponible, ErrorBoveda, existe, type Sesion, type Sitio } from "../electron/privado/boveda.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function reloj(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const motivos: string[] = [];
  const bloqueo = crearBloqueo({
    inactividadMs: 100, topeTurnoMs: 50, bloquear: (motivo) => motivos.push(motivo),
  });
  return { bloqueo, motivos, avanzar: (ms: number) => t.mock.timers.tick(ms) };
}

test("la inactividad bloquea una vez y tocar vuelve a contar", (t) => {
  const { bloqueo, motivos, avanzar } = reloj(t);
  avanzar(80);
  bloqueo.tocar();
  avanzar(99);
  assert.deepEqual(motivos, []);
  avanzar(1);
  bloqueo.pedir("botón");
  bloqueo.tocar();
  avanzar(200);
  assert.deepEqual(motivos, ["inactividad"]);
});

test("un turno pospone la inactividad hasta que termine", (t) => {
  const { bloqueo, motivos, avanzar } = reloj(t);
  bloqueo.turnoEmpieza();
  avanzar(100);
  avanzar(49);
  assert.deepEqual(motivos, []);
  bloqueo.turnoTermina();
  avanzar(100);
  assert.deepEqual(motivos, ["inactividad"]);
});

test("el tope corre desde el primer bloqueo pendiente, incluso si el turno sigue", (t) => {
  const { bloqueo, motivos, avanzar } = reloj(t);
  bloqueo.turnoEmpieza();
  avanzar(100);
  avanzar(49);
  bloqueo.pedir("ventana oculta");
  bloqueo.tocar();
  assert.deepEqual(motivos, []);
  avanzar(1);
  bloqueo.turnoTermina();
  assert.deepEqual(motivos, ["tope"]);
});

test("un pedido sin turno bloquea en el acto", (t) => {
  const { bloqueo, motivos, avanzar } = reloj(t);
  bloqueo.pedir("botón");
  assert.deepEqual(motivos, ["botón"]);
  avanzar(200);
  assert.deepEqual(motivos, ["botón"]);
});

test("un pedido durante el turno bloquea al terminar o al llegar al tope", (t) => {
  const primero = reloj(t);
  primero.bloqueo.turnoEmpieza();
  primero.bloqueo.pedir("recarga");
  primero.avanzar(49);
  assert.deepEqual(primero.motivos, []);
  primero.bloqueo.turnoTermina();
  assert.deepEqual(primero.motivos, ["recarga"]);

  t.mock.timers.reset();
  const segundo = reloj(t);
  segundo.bloqueo.turnoEmpieza();
  segundo.bloqueo.pedir("ventana oculta");
  segundo.avanzar(50);
  assert.deepEqual(segundo.motivos, ["tope"]);
});

test("parar cancela un bloqueo pendiente y los pedidos siguientes", (t) => {
  const { bloqueo, motivos, avanzar } = reloj(t);
  bloqueo.turnoEmpieza();
  bloqueo.pedir("botón");
  bloqueo.parar();
  bloqueo.turnoTermina();
  bloqueo.pedir("recarga");
  bloqueo.tocar();
  avanzar(200);
  assert.deepEqual(motivos, []);
});

function procesosDe(cifrado: string): string[] {
  return readdirSync("/proc").filter((pid) => {
    if (!/^\d+$/.test(pid)) return false;
    try {
      return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").includes(cifrado);
    } catch {
      // Puede haber terminado entre lecturas.
      return false;
    }
  });
}

function errorDe(codigo: string) {
  return (error: unknown) => error instanceof ErrorBoveda && error.codigo === codigo && error.message === codigo;
}

test("la bóveda real se crea, se abre aislada, permite cambiar la frase y se limpia al cerrar o morir el guardián", async (t) => {
  const prueba = disponible();
  if (!prueba.ok) return t.skip(prueba.falta.join(", "));

  const temporal = carpetaTemporal("trama-bov-");
  const servidor = createServer((_, res) => res.end("respuesta de prueba"));
  let sesion: Sesion | undefined;

  try {
    servidor.listen(0, "127.0.0.1");
    await once(servidor, "listening");
    const sitio: Sitio = {
      base: join(temporal, "bóveda de prueba"),
      runtime: join(temporal, "runtime"),
      nodo: process.execPath,
      guion: fileURLToPath(new URL("../electron/privado/guardian.ts", import.meta.url)),
      host: "127.0.0.1",
      puerto: (servidor.address() as AddressInfo).port,
    };
    const sock = join(sitio.runtime, "trama", "privado-relevo.sock");
    const cifrado = join(sitio.base, "cifrado");
    const montaje = join(sitio.base, "claro");
    const frase = "frase de prueba";
    const nueva = "otra frase de prueba";
    assert.equal(existe(sitio), false);
    await assert.rejects(cambiarFrase(sitio, frase, nueva), errorDe("montaje"));
    const { claveRescate } = await crear(sitio, frase);
    assert.ok(claveRescate.length > 0, "se obtuvo la clave de rescate");
    assert.equal(existe(sitio), true);
    for (const ruta of [sitio.base, cifrado, montaje]) assert.equal(statSync(ruta).mode & 0o777, 0o700);
    await assert.rejects(crear(sitio, frase), errorDe("existe"));
    await assert.rejects(cambiarFrase(sitio, "", nueva), errorDe("frase"));
    await assert.rejects(cambiarFrase(sitio, frase, "frase\ninválida"), errorDe("frase"));
    await assert.rejects(cambiarFrase(sitio, "frase incorrecta", nueva), errorDe("frase"));

    await assert.rejects(abrir(sitio, "frase incorrecta"), errorDe("frase"));
    assert.deepEqual(procesosDe(cifrado), []);
    assert.equal(existsSync(sock), false);

    const apertura = abrir(sitio, frase);
    try {
      await assert.rejects(abrir(sitio, frase), errorDe("abierta"));
    } finally {
      sesion = await apertura;
    }
    assert.equal(sesion.montaje, montaje);
    assert.equal(sesion.raiz, `/proc/${sesion.pidGuardian}/root${montaje}`);
    assert.equal(statSync(join(sitio.runtime, "trama")).mode & 0o777, 0o700);
    const archivo = join(sesion.raiz, "prueba.txt");
    writeFileSync(archivo, "contenido de prueba");
    assert.equal(readFileSync(archivo, "utf8"), "contenido de prueba");
    for (const nombre of ["proyectos", "estado/claude", "estado/hilos", "estado/adjuntos"]) {
      const estado = statSync(join(sesion.raiz, nombre));
      assert.equal(estado.isDirectory(), true);
      assert.equal(estado.mode & 0o777, 0o700);
    }
    assert.deepEqual(readdirSync(montaje), []);
    await assert.rejects(abrir(sitio, frase), errorDe("abierta"));
    await assert.rejects(cambiarFrase(sitio, frase, nueva), errorDe("abierta"));
    const pedido = new Promise((resolver) => sesion!.alCerrar(resolver));
    await Promise.all([sesion.cerrar(), sesion.cerrar()]);
    assert.equal(await pedido, "pedido");
    assert.equal(existsSync(`/proc/${sesion.pidGuardian}`), false);
    assert.deepEqual(readdirSync(montaje), []);
    assert.equal(existsSync(sock), false);

    await cambiarFrase(sitio, frase, nueva);
    await assert.rejects(abrir(sitio, frase), errorDe("frase"));
    sesion = await abrir(sitio, nueva);
    assert.equal(readFileSync(join(sesion.raiz, "prueba.txt"), "utf8"), "contenido de prueba");
    const muerte = new Promise((resolver) => sesion!.alCerrar(resolver));
    process.kill(sesion.pidGuardian, "SIGKILL");
    assert.equal(await muerte, "murio");
    assert.equal(existsSync(`/proc/${sesion.pidGuardian}`), false);
    assert.deepEqual(procesosDe(cifrado), []);
    assert.deepEqual(readdirSync(montaje), []);
    assert.equal(existsSync(sock), false);
  } finally {
    await sesion?.cerrar();
    await new Promise<void>((resolver) => servidor.close(() => resolver()));
    rmSync(temporal, { recursive: true, force: true });
  }
});
