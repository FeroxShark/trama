// Pedazo 1 (docs/diseno/workers-en-otra-maquina.md): identidad estable del par en Tailscale y
// autorización en maquinas.json (electron/tailnet.ts + electron/maquinas-config.ts).
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  esNodoEstable,
  leerMaquinas,
  parsearMaquinas,
  parWorkerPorNodo,
  SOLA,
  WORKERS_OTRA_MAQUINA_ACTIVO,
  workersOtraMaquinaHabilitados,
  type ConfigMaquinas,
} from "../electron/maquinas-config.ts";
import { autorizarPar, clavePar, esParAutorizado, nodoDe, permitido, yoDe } from "../electron/tailnet.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("trama-pares-worker-");
after(() => rmSync(tmp, { recursive: true, force: true }));

const NODO_PC = "nPc111111111CNTRL";
const NODO_LAPTOP = "nLap22222222CNTRL";
const NODO_IMPOSTOR = "nImp99999999CNTRL";

const status = (extraSelf: Record<string, unknown> = {}) => ({
  BackendState: "Running",
  MagicDNSSuffix: "ejemplo.ts.net.",
  Self: {
    ID: NODO_PC,
    TailscaleIPs: ["100.64.0.10", "fd7a:115c:a1e0::10"],
    DNSName: "pc.ejemplo.ts.net.",
    UserID: 42,
    ...extraSelf,
  },
});

const whois = (o: {
  nombre?: string;
  usuario?: number;
  stableId?: unknown;
  id?: unknown;
  tags?: string[];
  autorizado?: boolean;
  ip?: string;
} = {}) => ({
  Node: {
    ID: o.id ?? 9001,
    ...(o.stableId !== undefined ? { StableID: o.stableId } : { StableID: NODO_LAPTOP }),
    Name: o.nombre ?? "laptop.ejemplo.ts.net.",
    User: o.usuario ?? 42,
    Addresses: [o.ip ?? "100.64.0.20/32"],
    Hostinfo: { OS: "linux" },
    ...(o.tags ? { Tags: o.tags } : {}),
    ...(o.autorizado !== undefined ? { MachineAuthorized: o.autorizado } : {}),
  },
});

const configConPar = (extraWorkers: Record<string, unknown> = {}): ConfigMaquinas => {
  const r = parsearMaquinas({
    version: 1,
    esta: "pc",
    maquinas: [{ id: "laptop", nombre: "Laptop de trabajo", url: "http://100.64.0.20:8791" }],
    workers: {
      habilitado: true,
      pares: [{ maquina: "laptop", nodo: NODO_LAPTOP, generacion: 1 }],
      ...extraWorkers,
    },
  });
  assert.ok(!("error" in r), "config válida");
  assert.deepEqual(r.malas, []);
  return r;
};

test("capacidad apagada por defecto: incluso con par válido en maquinas.json falla cerrado", () => {
  assert.equal(WORKERS_OTRA_MAQUINA_ACTIVO, false);
  const yo = yoDe(status())!;
  const laptop = nodoDe(whois())!;
  const cfg = configConPar();

  assert.equal(workersOtraMaquinaHabilitados(cfg), false);
  assert.equal(parWorkerPorNodo(cfg, NODO_LAPTOP), null);
  assert.deepEqual(autorizarPar(yo, laptop, cfg), { ok: false, motivo: "capacidad-apagada" });
  assert.equal(esParAutorizado(yo, laptop, cfg), null);

  // Aunque la capacidad global se prenda, si maquinas.json omite `workers.habilitado: true` sigue apagado.
  const cfgSinHabilitar = configConPar({ habilitado: undefined });
  assert.equal(cfgSinHabilitar.workers?.habilitado, false);
  assert.equal(workersOtraMaquinaHabilitados(cfgSinHabilitar, { capacidadActiva: true }), false);
  assert.deepEqual(autorizarPar(yo, laptop, cfgSinHabilitar, { capacidadActiva: true }), {
    ok: false,
    motivo: "capacidad-apagada",
  });
});

test("conserva la configuración de una sola máquina sin archivo y con maquinas.json simple", () => {
  const sinArchivo = leerMaquinas(path.join(tmp, "no-existe.json"));
  assert.deepEqual(sinArchivo, SOLA);
  assert.equal("workers" in SOLA, false);

  const f = path.join(tmp, "sola.json");
  writeFileSync(f, JSON.stringify({ version: 1, esta: "pc", maquinas: [] }));
  const leida = leerMaquinas(f);
  assert.deepEqual(leida, { esta: "pc", maquinas: [], malas: [] });
  assert.equal("workers" in leida, false);

  const yo = yoDe(status())!;
  const laptop = nodoDe(whois())!;
  assert.equal(workersOtraMaquinaHabilitados(leida, { capacidadActiva: true }), false);
  assert.deepEqual(autorizarPar(yo, laptop, leida, { capacidadActiva: true }), {
    ok: false,
    motivo: "capacidad-apagada",
  });
});

test("tailnet: lee la identidad estable del nodo en status y whois, y descarta formatos inválidos", () => {
  const yo = yoDe(status());
  assert.equal(yo?.nodo, NODO_PC);
  assert.equal(yoDe(status({ ID: undefined }))?.nodo, undefined);
  assert.equal(yoDe(status({ ID: "pc.ejemplo.ts.net" }))?.nodo, undefined);
  assert.equal(yoDe(status({ ID: "nodekey:abc123456" }))?.nodo, undefined);

  const n = nodoDe(whois());
  assert.equal(n?.nodo, NODO_LAPTOP);
  assert.equal(n?.autorizado, undefined);

  // En whois, Node.ID es numérico y nunca reemplaza a Node.StableID.
  assert.equal(nodoDe(whois({ stableId: null, id: "nFalso9999999" }))?.nodo, undefined);
  assert.equal(nodoDe(whois({ stableId: "laptop.ejemplo.ts.net" }))?.nodo, undefined);
  assert.equal(nodoDe(whois({ stableId: "nodekey:1234567890" }))?.nodo, undefined);
  assert.equal(nodoDe(whois({ autorizado: false }))?.autorizado, false);

  assert.equal(esNodoEstable(NODO_LAPTOP), true);
  assert.equal(esNodoEstable("abc"), false);
  assert.equal(esNodoEstable("laptop.ejemplo.ts.net"), false);
  assert.equal(esNodoEstable("100.64.0.20"), false);
  assert.equal(esNodoEstable("../otro"), false);
});

test("autoriza el par configurado por nodo estable y conserva su máquina y generación", () => {
  const yo = yoDe(status())!;
  const laptop = nodoDe(whois({ nombre: "laptop-renombrada.ejemplo.ts.net." }))!;
  const cfg = configConPar();

  assert.equal(workersOtraMaquinaHabilitados(cfg, { capacidadActiva: true }), true);
  assert.equal(parWorkerPorNodo(cfg, NODO_LAPTOP, { capacidadActiva: true })?.maquina, "laptop");

  const r = autorizarPar(yo, laptop, cfg, { capacidadActiva: true, alias: "laptop", generacionEsperada: 1 });
  assert.deepEqual(r, {
    ok: true,
    par: {
      maquina: "laptop",
      nombre: "Laptop de trabajo",
      nodo: NODO_LAPTOP,
      generacion: 1,
      dns: "laptop-renombrada.ejemplo.ts.net",
      ip: "100.64.0.20",
    },
  });
  if (r.ok) assert.equal(clavePar(r.par), `${NODO_LAPTOP}@1`);

  // Reautorizar sube la generación y la clave cambia; pedidos de la generación anterior se rechazan.
  const cfgGen2 = configConPar({ pares: [{ maquina: "laptop", nodo: NODO_LAPTOP, generacion: 2 }] });
  assert.deepEqual(autorizarPar(yo, laptop, cfgGen2, { capacidadActiva: true, generacionEsperada: 1 }), {
    ok: false,
    motivo: "generacion-distinta",
  });
  const okGen2 = esParAutorizado(yo, laptop, cfgGen2, { capacidadActiva: true, generacionEsperada: 2 });
  assert.equal(okGen2?.generacion, 2);
  assert.equal(clavePar(okGen2!), `${NODO_LAPTOP}@2`);
});

test("rechaza un nodo con el mismo nombre MagicDNS si su identidad estable no coincide o falta", () => {
  const yo = yoDe(status())!;
  const cfg = configConPar();

  const mismoNombreOtroNodo = nodoDe(whois({ nombre: "laptop.ejemplo.ts.net.", stableId: NODO_IMPOSTOR }))!;
  // Aunque el acceso viejo por nombre (`permitido`) lo dejaría pasar, la autorización de par exige el nodo estable.
  assert.equal(permitido(yo, mismoNombreOtroNodo, ["laptop"]), true);
  assert.deepEqual(autorizarPar(yo, mismoNombreOtroNodo, cfg, { capacidadActiva: true }), {
    ok: false,
    motivo: "par-no-configurado",
  });

  // La identidad estable es sensible a mayúsculas.
  const otraCaja = nodoDe(whois({ nombre: "laptop.ejemplo.ts.net.", stableId: NODO_LAPTOP.toLowerCase() }))!;
  assert.deepEqual(autorizarPar(yo, otraCaja, cfg, { capacidadActiva: true }), {
    ok: false,
    motivo: "par-no-configurado",
  });

  // Sin StableID en whois también falla cerrado.
  const sinStable = nodoDe(whois({ nombre: "laptop.ejemplo.ts.net.", stableId: null }))!;
  assert.deepEqual(autorizarPar(yo, sinStable, cfg, { capacidadActiva: true }), {
    ok: false,
    motivo: "sin-identidad-estable",
  });
});

test("rechaza una alias falsa: ni el alias de maquinas.json ni el del pedido otorgan autorización", () => {
  const yo = yoDe(status())!;
  const cfg = configConPar();

  // Un nodo ajeno que declara el alias correcto ("laptop") sigue rechazado.
  const impostor = nodoDe(whois({ nombre: "otra.ejemplo.ts.net.", stableId: NODO_IMPOSTOR }))!;
  assert.deepEqual(autorizarPar(yo, impostor, cfg, { capacidadActiva: true, alias: "laptop" }), {
    ok: false,
    motivo: "par-no-configurado",
  });

  // El nodo real que declara una alias distinta a la configurada se rechaza.
  const laptop = nodoDe(whois())!;
  assert.deepEqual(autorizarPar(yo, laptop, cfg, { capacidadActiva: true, alias: "servidor" }), {
    ok: false,
    motivo: "alias-no-coincide",
  });
  assert.deepEqual(autorizarPar(yo, laptop, cfg, { capacidadActiva: true, alias: "" }), {
    ok: false,
    motivo: "alias-no-coincide",
  });

  // Estar listado en `maquinas[]` sin estar en `workers.pares` nunca autoriza workers.
  const soloMaquina = parsearMaquinas({
    version: 1,
    esta: "pc",
    maquinas: [{ id: "laptop", nombre: "Laptop", url: "http://100.64.0.20:8791" }],
    workers: { habilitado: true, pares: [] },
  });
  assert.ok(!("error" in soloMaquina));
  assert.deepEqual(autorizarPar(yo, laptop, soloMaquina, { capacidadActiva: true, alias: "laptop" }), {
    ok: false,
    motivo: "par-no-configurado",
  });
});

test("rechaza otro usuario, nodo etiquetado, no autorizado, otra tailnet, mismo nodo y par deshabilitado", () => {
  const yo = yoDe(status())!;
  const cfg = configConPar();

  assert.deepEqual(autorizarPar(null, nodoDe(whois()), cfg, { capacidadActiva: true }), { ok: false, motivo: "sin-tailnet" });
  assert.deepEqual(autorizarPar(yo, null, cfg, { capacidadActiva: true }), { ok: false, motivo: "sin-nodo" });
  assert.deepEqual(autorizarPar(yo, nodoDe(whois({ autorizado: false })), cfg, { capacidadActiva: true }), {
    ok: false,
    motivo: "nodo-no-autorizado",
  });
  assert.deepEqual(autorizarPar(yo, nodoDe(whois({ tags: ["tag:ci"] })), cfg, { capacidadActiva: true }), {
    ok: false,
    motivo: "nodo-etiquetado",
  });
  assert.deepEqual(autorizarPar(yo, nodoDe(whois({ usuario: 99 })), cfg, { capacidadActiva: true }), {
    ok: false,
    motivo: "otro-usuario",
  });
  assert.deepEqual(
    autorizarPar(yo, nodoDe(whois({ nombre: "laptop.otra-red.ts.net." })), cfg, { capacidadActiva: true }),
    { ok: false, motivo: "otra-tailnet" },
  );
  assert.deepEqual(
    autorizarPar(yo, nodoDe(whois({ nombre: "sub.laptop.ejemplo.ts.net." })), cfg, { capacidadActiva: true }),
    { ok: false, motivo: "otra-tailnet" },
  );
  assert.deepEqual(
    autorizarPar(yo, nodoDe(whois({ nombre: "otra.ejemplo.ts.net.", stableId: NODO_PC })), cfg, { capacidadActiva: true }),
    { ok: false, motivo: "mismo-nodo" },
  );
  assert.deepEqual(
    autorizarPar(yo, nodoDe(whois({ nombre: "pc.ejemplo.ts.net.", stableId: NODO_LAPTOP })), cfg, { capacidadActiva: true }),
    { ok: false, motivo: "mismo-nodo" },
  );

  const cfgSuspendido = configConPar({
    pares: [{ maquina: "laptop", nodo: NODO_LAPTOP, generacion: 1, habilitado: false }],
  });
  assert.equal(parWorkerPorNodo(cfgSuspendido, NODO_LAPTOP, { capacidadActiva: true }), null);
  assert.deepEqual(autorizarPar(yo, nodoDe(whois()), cfgSuspendido, { capacidadActiva: true }), {
    ok: false,
    motivo: "par-deshabilitado",
  });
});

test("parser de workers en maquinas.json: rechaza entradas malas y colisiones sin romper pares válidos", () => {
  const f = path.join(tmp, "maquinas-workers.json");
  writeFileSync(
    f,
    JSON.stringify({
      version: 1,
      esta: "pc",
      maquinas: [{ id: "dell", nombre: "Dell", url: "http://100.64.0.30:8791" }],
      workers: {
        habilitado: true,
        pares: [
          { maquina: "dell", nodo: "nDell3333333CNTRL", generacion: 3 },
          // Malos: alias como nodo, DNS como nodo, propia máquina, generación mala, habilitado no booleano.
          { maquina: "laptop", nodo: "laptop", generacion: 1 },
          { maquina: "otra", nodo: "otra.ejemplo.ts.net", generacion: 1 },
          { maquina: "pc", nodo: "nPropia11111CNTRL", generacion: 1 },
          { maquina: "gen0", nodo: "nGen00000000CNTRL", generacion: 0 },
          { maquina: "habmal", nodo: "nHabMal00000CNTRL", generacion: 1, habilitado: "si" },
          // Colisión de máquina: caen ambas por ambigüedad.
          { maquina: "choca-m", nodo: "nChocaM11111CNTRL", generacion: 1 },
          { maquina: "choca-m", nodo: "nChocaM22222CNTRL", generacion: 2 },
          // Colisión de nodo: caen ambas por ambigüedad.
          { maquina: "choca-n1", nodo: "nChocaN11111CNTRL", generacion: 1 },
          { maquina: "choca-n2", nodo: "nChocaN11111CNTRL", generacion: 2 },
        ],
      },
    }),
  );

  const r = leerMaquinas(f);
  assert.ok(!("error" in r));
  assert.equal(r.workers?.habilitado, true);
  assert.deepEqual(r.workers?.pares, [
    { maquina: "dell", nombre: "Dell", nodo: "nDell3333333CNTRL", generacion: 3, habilitado: true },
  ]);
  assert.ok(r.malas.length >= 7, `se esperaban errores en malas, hubo ${r.malas.length}`);

  // `workers` con tipo incorrecto o `habilitado` no booleano falla cerrado.
  const wMalo = parsearMaquinas({ version: 1, esta: "pc", workers: "si" });
  assert.ok(!("error" in wMalo));
  assert.equal(wMalo.workers, undefined);
  assert.equal(wMalo.malas.length, 1);

  const hMalo = parsearMaquinas({
    version: 1,
    esta: "pc",
    workers: { habilitado: "true", pares: [{ maquina: "dell", nodo: "nDell3333333CNTRL", generacion: 1 }] },
  });
  assert.ok(!("error" in hMalo));
  assert.equal(hMalo.workers?.habilitado, false);
  assert.equal(workersOtraMaquinaHabilitados(hMalo, { capacidadActiva: true }), false);
});
