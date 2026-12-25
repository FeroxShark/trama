// La limpieza de worktrees y ramas viejos de `pa` en la app (electron/limpieza-pa.ts): lo que se le pide a `pa`, cómo se lee lo que
// contesta, la config y la pasada semanal. `pa` va falso: nunca se borra nada de verdad.
import test from "node:test";
import { esperarHasta } from "./esperar.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  argvLimpieza,
  aplicarLimpieza,
  CONFIG_LIMPIEZA_DEFAULT,
  configLimpieza,
  diasLimpieza,
  hayAlgo,
  leToca,
  limpiezaGuardada,
  pasadaSemanal,
  planDe,
  programarPasadas,
  SEMANA_MS,
  ultimaDe,
  verLimpieza,
  type ConfigLimpieza,
  type Corrida,
} from "../electron/limpieza-pa.ts";
import { cambiarIdioma } from "../src/i18n/index.ts";
import { cuantas, DIAS_OFRECIDOS, prendidas, tamano, textoUltima } from "../src/paneles/limpieza-vista.ts";

const JSON_PA = JSON.stringify({
  dias: 7,
  aplicado: false,
  enUso: ["proy@2"],
  builds: [{ puesto: "proy@3", dir: "target", bytes: 3000 }],
  worktrees: [{ puesto: "proy@4", dias: 30, bytes: 55 }],
  ramas: [{ proyecto: "proy", rama: "pa/proy/20260101-101010-5001", dias: 300, commits: 1 }],
  bytes: 3055,
});

test("limpieza: hasta que la persona conteste no hay nada prendido", () => {
  assert.deepEqual(CONFIG_LIMPIEZA_DEFAULT, { auto: false, dias: 7, comprimir: false, contestado: false });
});

test("limpieza: elegir una de las dos es contestar; cambiar los días, no", () => {
  const d = CONFIG_LIMPIEZA_DEFAULT;
  assert.deepEqual(configLimpieza(d, { auto: true, comprimir: true }), { auto: true, dias: 7, comprimir: true, contestado: true });
  assert.deepEqual(configLimpieza(d, { auto: false, comprimir: false }), { auto: false, dias: 7, comprimir: false, contestado: true });
  assert.deepEqual(configLimpieza(d, { comprimir: true }), { auto: false, dias: 7, comprimir: true, contestado: true });
  assert.deepEqual(configLimpieza(d, { dias: 14 }), { ...d, dias: 14 });
  assert.deepEqual(configLimpieza(d, { contestado: true }), d, "no se contesta por otro lado");
});

test("limpieza: lo guardado por una versión que no preguntaba: apagada sigue apagada en las dos cosas; prendida, se pregunta", () => {
  assert.deepEqual(limpiezaGuardada({ auto: false, dias: 14 }), { auto: false, dias: 14, comprimir: false, contestado: true });
  assert.deepEqual(limpiezaGuardada({ auto: true, dias: 14 }), { auto: true, dias: 14, comprimir: false, contestado: false });
  for (const c of [{ auto: true, dias: 3, comprimir: false, contestado: true }, { ...CONFIG_LIMPIEZA_DEFAULT, dias: 30 }]) assert.deepEqual(limpiezaGuardada(JSON.parse(JSON.stringify(c))), c);
});

test("limpieza: a quien ya la tenía prendida se le muestra prendida; al contestar por primera vez, lo que no eligió queda apagado", () => {
  const vieja = limpiezaGuardada({ auto: true, dias: 14 });
  assert.deepEqual(prendidas(vieja), { auto: true, comprimir: false, espera: true });
  const no = configLimpieza(vieja, { comprimir: false });
  assert.deepEqual(no, { auto: false, dias: 14, comprimir: false, contestado: true }, "tocar sólo «Comprimir» no deja corriendo la de worktrees");
  assert.deepEqual(prendidas(no), { auto: false, comprimir: false, espera: false });
  assert.deepEqual(configLimpieza(vieja, { comprimir: true }), { ...no, comprimir: true });
  assert.deepEqual(configLimpieza(vieja, { auto: true }), { ...no, auto: true });
  assert.deepEqual(configLimpieza(vieja, { dias: 30 }), { ...vieja, dias: 30 }, "cambiar los días no contesta ni apaga nada");
  // Ajustes muestra eso, y mientras se guarda adelanta lo mismo que va a quedar
  const aj = readFileSync(new URL("../src/paneles/AjustesLimpieza.tsx", import.meta.url), "utf8");
  assert.match(aj, /const \{ auto, comprimir, espera \} = prendidas\(cfg\)/);
  assert.match(aj, /setCfg\(\(c\) => configLimpieza\(c, cambio\)\)/);
});

test("limpieza: los días valen de 1 a 365, enteros", () => {
  for (const ok of [1, 7, 365, "14"]) assert.notEqual(diasLimpieza(ok), null, String(ok));
  for (const mal of [0, -1, 366, 1.5, "x", "", null, undefined, NaN, "7; rm"]) assert.equal(diasLimpieza(mal), null, String(mal));
});

test("limpieza: la config ignora lo que no vale y deja lo que había", () => {
  const a = { auto: true, dias: 14, comprimir: true, contestado: true };
  assert.deepEqual(configLimpieza(a, { auto: false }), { ...a, auto: false });
  assert.deepEqual(configLimpieza(a, { dias: 30 }), { ...a, dias: 30 });
  assert.deepEqual(configLimpieza(a, { comprimir: false }), { ...a, comprimir: false });
  assert.deepEqual(configLimpieza(a, { dias: 0, auto: "si" }), a);
  assert.deepEqual(configLimpieza(a, null), a);
  assert.deepEqual(configLimpieza(a, "x"), a);
});

test("limpieza: ver no toca y aplicar sí, siempre con los días y por JSON", () => {
  assert.deepEqual(argvLimpieza("ver", 7), ["--limpiar", "--ver", "--dias", "7", "--json"]);
  assert.deepEqual(argvLimpieza("aplicar", 30), ["--limpiar", "--si", "--dias", "30", "--json"]);
});

test("limpieza: planDe lee lo que dice pa y descarta lo mal formado", () => {
  const p = planDe(`${JSON_PA}\n`);
  assert.equal(p.worktrees[0]!.puesto, "proy@4");
  assert.equal(p.ramas[0]!.commits, 1);
  assert.equal(p.bytes, 3055);
  assert.equal(hayAlgo(p), true);
  const raro = planDe(JSON.stringify({ dias: 7, aplicado: true, worktrees: [{ puesto: 3 }, "x", { puesto: "a", dias: 1, bytes: 2 }], ramas: "no" }));
  assert.deepEqual(raro.worktrees, [{ puesto: "a", dias: 1, bytes: 2 }]);
  const con = planDe(JSON.stringify({ dias: 7, worktrees: [{ puesto: "a", dias: 1, bytes: 2, archivos: [".env", 3], masArchivos: true }, { puesto: "b", dias: 1, bytes: 2, archivos: "x" }] }));
  assert.deepEqual(con.worktrees, [{ puesto: "a", dias: 1, bytes: 2, archivos: [".env"], masArchivos: true }, { puesto: "b", dias: 1, bytes: 2 }]);
  assert.deepEqual(raro.ramas, []);
  assert.equal(raro.aplicado, true);
  assert.equal(hayAlgo(planDe(JSON.stringify({ dias: 7 }))), false);
  assert.throws(() => planDe("no es json"));
  assert.throws(() => planDe("{}"));
});

test("limpieza: ver y aplicar le piden a pa lo justo y rechazan con lo que dijo", async () => {
  const pedidos: string[][] = [];
  const bien: Corrida = async (a) => (pedidos.push(a), { rc: 0, out: JSON_PA, dijo: "" });
  assert.equal((await verLimpieza(bien, 7)).dias, 7);
  assert.equal((await aplicarLimpieza(bien, "30")).dias, 7);
  assert.deepEqual(pedidos, [argvLimpieza("ver", 7), argvLimpieza("aplicar", 30)]);
  await assert.rejects(verLimpieza(async () => ({ rc: 3, out: "", dijo: "pa: algo falló" }), 7), /algo falló/);
  // días inválidos: ni se llama a pa
  pedidos.length = 0;
  await assert.rejects(verLimpieza(bien, 0));
  await assert.rejects(aplicarLimpieza(bien, "7; ls"));
  assert.equal(pedidos.length, 0);
});

/** Un `pa` falso que contesta a `--limpiar` y a `--comprimir`, y un lugar en memoria donde queda lo anotado. */
function semanal(cfg: Partial<ConfigLimpieza> = {}) {
  const pedidos: string[][] = [];
  const x = {
    pedidos,
    ahora: 100 * SEMANA_MS,
    guardado: null as string | null,
    alCorrer: (_a: string[]) => {},
    limpiar: { rc: 0, out: JSON_PA, dijo: "" },
    comprimir: { rc: 0, out: JSON.stringify({ archivos: 3, antes: 1000, despues: 200, cortado: "" }), dijo: "" },
    pasar: () =>
      pasadaSemanal({
        config: async () => ({ auto: true, dias: 7, comprimir: true, contestado: true, ...cfg }),
        correr: async (a) => (pedidos.push(a), x.alCorrer(a), a[0] === "--limpiar" ? x.limpiar : x.comprimir),
        leer: async () => x.guardado,
        guardar: async (t) => void (x.guardado = t),
        ahora: () => x.ahora,
      }),
    cuales: () => pedidos.splice(0).map((a) => a[0]),
  };
  return x;
}

test("limpieza: corre sola una vez por semana, de fondo, y anota cómo le fue", async () => {
  const x = semanal({ dias: 14 });
  const u = await x.pasar();
  assert.deepEqual(x.pedidos, [[...argvLimpieza("aplicar", 14), "--fondo"], ["--comprimir", "--si", "--json", "--fondo"]]);
  assert.deepEqual(u, { worktrees: { t: x.ahora, n: 3, bytes: 3055 }, comprimir: { t: x.ahora, n: 3, bytes: 800 } });
  assert.deepEqual(ultimaDe(x.guardado), u);
  x.cuales();
  x.ahora += SEMANA_MS - 1;
  await x.pasar();
  assert.deepEqual(x.cuales(), [], "antes de la semana no");
  x.ahora += 1;
  await x.pasar();
  assert.deepEqual(x.cuales(), ["--limpiar", "--comprimir"]);
});

test("limpieza: sin contestar el aviso no corre nada, ni la primera vez ni las siguientes", async () => {
  const x = semanal({ contestado: false });
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(await x.pasar(), {});
    x.ahora += SEMANA_MS;
  }
  assert.deepEqual([x.cuales(), x.guardado], [[], null]);
});

test("limpieza: las que no se pudieron comprimir se anotan y se dicen", async () => {
  cambiarIdioma("es");
  const x = semanal({ auto: false });
  x.comprimir = { ...x.comprimir, out: JSON.stringify({ archivos: 3, antes: 1000, despues: 200, cortado: "", fallos: 2 }) };
  const u = await x.pasar();
  assert.equal(u.comprimir!.fallos, 2);
  assert.deepEqual(ultimaDe(x.guardado), u);
  assert.match(textoUltima(u.comprimir, "lmp.nConvs"), /comprimidas: 3.* No se pudo con 2: quedaron como estaban\.$/);
});

test("limpieza: cada tarea tiene su interruptor", async () => {
  const a = semanal({ auto: false });
  await a.pasar();
  assert.deepEqual(a.cuales(), ["--comprimir"]);
  const b = semanal({ comprimir: false });
  await b.pasar();
  assert.deepEqual(b.cuales(), ["--limpiar"]);
  const c = semanal({ auto: false, comprimir: false });
  await c.pasar();
  assert.deepEqual([c.cuales(), c.guardado], [[], null]);
});

test("limpieza: lo que se cambia en Ajustes mientras corre una tarea vale para la que sigue", async () => {
  const cfg: Partial<ConfigLimpieza> = {};
  const x = semanal(cfg);
  x.alCorrer = () => void (cfg.comprimir = false);
  const u = await x.pasar();
  assert.deepEqual(x.cuales(), ["--limpiar"], "se apagó «Comprimir» mientras limpiaba worktrees");
  assert.equal(u.comprimir, undefined);
  // y al revés: prenderla en el medio alcanza
  const otra: Partial<ConfigLimpieza> = { comprimir: false };
  const y = semanal(otra);
  y.alCorrer = () => void (otra.comprimir = true);
  await y.pasar();
  assert.deepEqual(y.cuales(), ["--limpiar", "--comprimir"]);
});

test("limpieza: con la PC cargada prueba en la próxima vuelta; a medias suma; si falla, espera un día y lo dice", async () => {
  const x = semanal({ auto: false });
  const bien = x.comprimir;
  x.comprimir = { ...bien, out: JSON.stringify({ archivos: 0, antes: 0, despues: 0, cortado: "carga" }) };
  assert.deepEqual(await x.pasar(), {});
  assert.equal(x.guardado, null);
  x.comprimir = { ...bien, out: JSON.stringify({ archivos: 2, antes: 500, despues: 100, cortado: "carga" }) };
  assert.deepEqual((await x.pasar()).comprimir, { t: x.ahora, n: 2, bytes: 400, aMedias: true });
  x.comprimir = bien;
  assert.deepEqual((await x.pasar()).comprimir, { t: x.ahora, n: 5, bytes: 1200 });
  x.ahora += SEMANA_MS;
  x.comprimir = { rc: 1, out: "", dijo: "pa: algo falló" };
  assert.deepEqual((await x.pasar()).comprimir, { t: x.ahora, n: 0, bytes: 0, error: "pa: algo falló" });
  x.cuales();
  x.ahora += 3600_000;
  await x.pasar();
  assert.deepEqual(x.cuales(), []);
  x.ahora += 86_400_000;
  await x.pasar();
  assert.deepEqual(x.cuales(), ["--comprimir"]);
});

test("limpieza: lo anotado roto o de otra forma es como si nunca hubiera corrido", () => {
  for (const t of [null, "", "{", "3", "null", JSON.stringify({ worktrees: { t: "ayer" }, comprimir: 4 })]) assert.deepEqual(ultimaDe(t), {});
  assert.equal(leToca({ t: 5000, n: 0, bytes: 0 }, 1000), true, "un reloj que se atrasó no la frena para siempre");
});

test("limpieza: la última pasada se dice con palabras", () => {
  cambiarIdioma("es");
  const u = { t: Date.now(), n: 5, bytes: 3 * 1024 ** 3 };
  assert.match(textoUltima(undefined, "lmp.nCosas"), /Todavía no corrió/);
  assert.match(textoUltima(u, "lmp.nCosas"), /cosas quitadas: 5, 3 GB liberados/);
  assert.match(textoUltima({ ...u, aMedias: true }, "lmp.nConvs"), /conversaciones comprimidas: 5.*sigue sola más tarde/);
  assert.match(textoUltima({ ...u, n: 0 }, "lmp.nConvs"), /no había nada para hacer/);
  assert.match(textoUltima({ ...u, error: "se rompió" }, "lmp.nCosas"), /no se pudo \(se rompió\)/);
});

test("limpieza: el reloj repite las pasadas y se puede parar", async () => {
  let n = 0;
  const parar = programarPasadas(async () => void n++, { primera: 5, cada: 10 });
  await esperarHasta(() => n >= 2);
  parar();
  const visto = n;
  assert.ok(visto >= 2, `corrió ${visto} veces`);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(n, visto);
  // una pasada que rechaza no corta el reloj
  let m = 0;
  const parar2 = programarPasadas(async () => { m++; throw new Error("x"); }, { primera: 5, cada: 10 });
  await esperarHasta(() => m >= 2);
  parar2();
  assert.ok(m >= 2);
});

test("limpieza: la vista", () => {
  assert.equal(tamano(0), "0 B");
  assert.equal(tamano(1536), "1,5 KB");
  assert.equal(tamano(1536, "."), "1.5 KB");
  assert.equal(tamano(3.4 * 1024 ** 3), "3,4 GB");
  assert.equal(tamano(20 * 1024 ** 2), "20 MB");
  assert.equal(cuantas(planDe(JSON_PA)), 3);
  for (const d of DIAS_OFRECIDOS) assert.notEqual(diasLimpieza(d), null);
  assert.ok(DIAS_OFRECIDOS.includes(CONFIG_LIMPIEZA_DEFAULT.dias as 7));
});

test("limpieza: los cuatro canales están en el contrato, son locales y los que escriben, sólo de la PC", () => {
  const contrato = readFileSync(new URL("../electron/canales/contrato.ts", import.meta.url), "utf8");
  const maquinas = readFileSync(new URL("../electron/maquinas-contrato.ts", import.meta.url), "utf8");
  const nucleo = readFileSync(new URL("../electron/nucleo.ts", import.meta.url), "utf8");
  for (const c of ["limpieza:leer", "limpieza:guardar", "limpieza:ver", "limpieza:aplicar"]) {
    assert.match(contrato, new RegExp(`\\["${c}", "invoke"\\]`), c);
    assert.match(maquinas, new RegExp(`"${c}": "local"`), c);
  }
  for (const c of ["limpieza:guardar", "limpieza:aplicar"]) assert.match(nucleo, new RegExp(`SOLO_PC_TAILNET[^\\n]*"${c}"`), c);
});

test("limpieza: la pasada automática del main sólo se arma fuera de bench y capturas", () => {
  const nucleo = readFileSync(new URL("../electron/nucleo.ts", import.meta.url), "utf8");
  assert.match(nucleo, /HILOS_BENCH[^\n]*programarPasadas\(\(\) => pasadaSemanal\(\{ config: leerLimpieza/);
});
