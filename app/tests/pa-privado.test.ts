import assert from "node:assert/strict";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { main, type Deps } from "../electron/cli/pa/cli.ts";
import type { Env, Io } from "../electron/cli/pa/entorno.ts";
import { entornoPrivado, esRutaPrivada } from "../electron/cli/pa/privado.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

test("sólo TRAMA_PRIVADO=1 marca el entorno privado", () => {
  assert.equal(entornoPrivado({ TRAMA_PRIVADO: "1" }), true);
  for (const valor of [undefined, "", "0", "true"]) {
    assert.equal(entornoPrivado({ TRAMA_PRIVADO: valor }), false);
  }
});

test("reconoce las rutas de Privado por componente, también a través de /proc", () => {
  const home = "/home/prueba";
  const boveda = `${home}/.local/share/trama/boveda`;
  const datos = "/datos";
  const casos = [
    ["/boveda", true],
    ["/boveda/", true],
    ["//boveda//notas/./hoy", true],
    ["/bovedax", false],
    ["/boveda/../proyectos", false],
    [boveda, true],
    [`${boveda}/notas/`, true],
    [`${boveda}2`, false],
    [`${boveda}/../proyectos`, false],
    ["/proc/42/root/boveda/", true],
    [`/proc/42/root${boveda}/notas`, true],
    ["/proc/42/root/boveda/../proyectos", false],
    ["/proc/42/root/bovedax", false],
    ["/proc/self/root/boveda", false],
    ["/proc/42/raiz/boveda", false],
    ["/datos/trama/boveda/", true, datos],
    ["/datos/trama/boveda2", false, datos],
    ["/proc/42/root/datos/trama/boveda/notas", true, datos],
    [boveda, false, datos],
    [boveda, true, ""],
  ] as const;
  for (const [ruta, esperada, XDG_DATA_HOME] of casos) {
    assert.equal(esRutaPrivada(ruta, { XDG_DATA_HOME }, home), esperada, ruta);
  }
});

async function comprobarRechazo(argv: string[], env: Env, deps: Deps): Promise<void> {
  let out = "";
  let err = "";
  const io: Io = { out: (s) => void (out += s), err: (s) => void (err += s) };
  assert.equal(await main(argv, env, io, deps), 2);
  assert.equal(out, "");
  assert.equal(err, "pa: no corre dentro de Privado (la sección privada de Trama).\n");
}

const procesoInesperado = () => assert.fail("pa intentó preparar o lanzar un proceso");

test("pa rechaza el entorno privado antes de preparar el reparto o lanzar un proceso", async () => {
  await comprobarRechazo(["demo", "hacé algo"], { TRAMA_PRIVADO: "1", PA_WORKER: "1" }, {
    reparto: procesoInesperado,
    relanzar: procesoInesperado,
    proyecto: { lanzar: procesoInesperado },
  });
});

test("pa frena un proyecto registrado en la bóveda antes de elegir el modelo o relanzar", async (t) => {
  const home = realpathSync(carpetaTemporal("pa-privado-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const boveda = path.join(home, "datos", "trama", "boveda", "notas");
  const registry = path.join(home, "registry.json");
  mkdirSync(boveda, { recursive: true });
  writeFileSync(registry, JSON.stringify({ projects: [{ name: "demo", path: boveda }] }));
  const env: Env = {
    HOME: home,
    USERPROFILE: home,
    PA_STATE: path.join(home, "estado"),
    PROYECTOS_REGISTRY: registry,
    XDG_DATA_HOME: path.join(home, "datos"),
  };
  const deps: Deps = { cuentas: procesoInesperado, relanzar: procesoInesperado, proyecto: { lanzar: procesoInesperado } };
  await comprobarRechazo(["demo", "hacé algo"], env, deps);
  await comprobarRechazo(["demo", "-m", "haiku,sonnet", "hacé algo"], env, {
    ...deps,
    reparto: () => ({
      ruta: "",
      ejecutable: procesoInesperado,
      elegir: procesoInesperado,
      enfriado: procesoInesperado,
      tabla: procesoInesperado,
      cuentaPara: procesoInesperado,
      plan: procesoInesperado,
    }),
  });
});
