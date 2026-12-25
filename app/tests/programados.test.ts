// Mensajes programados y conversaciones pospuestas (electron/programados.ts): persisten en disco, sobreviven a un reinicio,
// salen por la cola del líder a su hora y no se repiten. Reloj y timer de mentira: ningún test espera por reloj.
import assert from "node:assert/strict";
import { test } from "node:test";
import { crearProgramados, leerFoto, MENSAJES_MAX, REVISAR_MS, type Aviso, type Programado } from "../electron/programados.ts";
import { esperarHasta } from "./esperar.ts";
import { RAPIDOS, resolverCuando } from "../electron/programados-hora.ts";

const MIN = 60_000;
const T0 = new Date(2026, 10, 1, 10, 0, 0, 0).getTime(); // 1/11/2026 10:00 hora local

/** Un disco, un reloj y un timer de mentira; `abrir()` es abrir la app de nuevo sobre el mismo disco. */
function mundo(opc: { falla?: (m: Programado) => boolean } = {}) {
  const w = { json: null as string | null, t: T0, enviados: [] as Programado[], avisos: [] as Aviso[], timers: [] as { ms: number; fn: () => void; vivo: boolean }[] };
  const abrir = () =>
    crearProgramados({
      leer: async () => w.json,
      escribir: async (j) => void (w.json = j),
      ahora: () => w.t,
      poner: (ms, fn) => {
        const t = { ms, fn, vivo: true };
        w.timers.push(t);
        return t;
      },
      cancelar: (t) => void ((t as { vivo: boolean }).vivo = false),
      encolar: async (m) => {
        if (opc.falla?.(m)) throw new Error("no arranca");
        w.enviados.push(m);
      },
      avisar: (a) => void w.avisos.push(a),
    });
  /** El timer vivo y disparado (como si se cumpliera su espera). */
  const disparar = async (p: ReturnType<typeof abrir>) => {
    const t = w.timers.filter((x) => x.vivo).at(-1);
    assert.ok(t, "hay un timer armado");
    t.vivo = false;
    t.fn();
    await p.vencer();
  };
  return { w, abrir, disparar };
}

const pedido = (cuando: number, texto = "seguí con el paso 2") => ({ sid: "sid-a", texto, cuando, modelo: "modelo-x", effort: "med", nombre: "Ana" });

test("un mensaje programado sale a su hora, una sola vez, y deja la lista vacía", async () => {
  const { w, abrir, disparar } = mundo();
  const p = abrir();
  await p.arrancar();
  const m = await p.programar(pedido(T0 + 30 * MIN));
  assert.equal(m.id, 1);
  assert.equal(w.enviados.length, 0);
  // El timer mira cada tanto: a las 10:00 todavía no es hora y se vuelve a armar.
  assert.equal(w.timers.at(-1)!.ms, REVISAR_MS);
  await disparar(p);
  assert.equal(w.enviados.length, 0);
  w.t = T0 + 30 * MIN;
  await disparar(p);
  assert.equal(w.enviados.length, 1);
  assert.equal(w.enviados[0].texto, "seguí con el paso 2");
  assert.equal(w.enviados[0].sid, "sid-a");
  assert.deepEqual((await p.estado()).mensajes, []);
  assert.deepEqual(w.avisos.at(-1)?.salio, { id: 1, sid: "sid-a" });
  assert.equal(w.timers.filter((x) => x.vivo).length, 0, "sin nada pendiente no queda timer");
});

test("sobrevive a un reinicio: lo programado se relee del disco y sale a su hora; lo vencido mientras estaba cerrada sale al arrancar", async () => {
  const { w, abrir, disparar } = mundo();
  const a = abrir();
  await a.arrancar();
  await a.programar(pedido(T0 + 10 * MIN, "uno"));
  await a.programar(pedido(T0 + 120 * MIN, "dos"));
  await a.posponer("sid-b", T0 + 60 * MIN, "Beto");
  a.parar();

  // Trama estuvo cerrada 30 min: "uno" venció y sale al abrir; "dos" y el pospuesto siguen.
  w.t = T0 + 30 * MIN;
  const b = abrir();
  await b.arrancar();
  assert.deepEqual(w.enviados.map((m) => m.texto), ["uno"]);
  const e = await b.estado();
  assert.deepEqual(e.mensajes.map((m) => m.texto), ["dos"]);
  assert.equal(e.pospuestos[0].sid, "sid-b");
  assert.equal(e.pospuestos[0].nombre, "Beto");

  // Otro reinicio: lo que ya salió no vuelve a salir.
  b.parar();
  const c = abrir();
  await c.arrancar();
  assert.deepEqual(w.enviados.map((m) => m.texto), ["uno"]);
  w.t = T0 + 120 * MIN;
  await disparar(c);
  assert.deepEqual(w.enviados.map((m) => m.texto), ["uno", "dos"]);
});

test("posponer: reaparece a su hora con un aviso, y 'volver ya' lo saca sin aviso", async () => {
  const { w, abrir, disparar } = mundo();
  const p = abrir();
  await p.arrancar();
  await p.posponer("sid-a", T0 + 45 * MIN, "Ana");
  await p.posponer("sid-b", T0 + 90 * MIN);
  // Posponer de nuevo cambia la hora y conserva desde cuándo está pospuesta.
  w.t = T0 + 5 * MIN;
  await p.posponer("sid-a", T0 + 50 * MIN, "Ana");
  const e1 = await p.estado();
  assert.equal(e1.pospuestos.length, 2);
  assert.equal(e1.pospuestos.find((x) => x.sid === "sid-a")!.desde, T0);
  await p.despertar("sid-b");
  assert.deepEqual((await p.estado()).pospuestos.map((x) => x.sid), ["sid-a"]);
  assert.equal(w.avisos.some((a) => a.desperto?.sid === "sid-b"), false);
  w.t = T0 + 50 * MIN;
  await disparar(p);
  assert.equal(w.avisos.find((a) => a.desperto)?.desperto?.sid, "sid-a");
  assert.deepEqual((await p.estado()).pospuestos, []);
});

test("un envío que falla queda con su error, no se reintenta solo y se puede reprogramar o sacar", async () => {
  const { w, abrir, disparar } = mundo({ falla: (m) => m.texto === "roto" });
  const p = abrir();
  await p.arrancar();
  await p.programar(pedido(T0 + MIN, "roto"));
  await p.programar(pedido(T0 + 2 * MIN, "sano"));
  w.t = T0 + 5 * MIN;
  await disparar(p);
  assert.deepEqual(w.enviados.map((m) => m.texto), ["sano"]);
  const e = await p.estado();
  assert.equal(e.mensajes.length, 1);
  assert.match(e.mensajes[0].error ?? "", /no arranca/);
  assert.equal(p.proximo(), null, "el que falló no arma el timer");
  // Reprogramado, vuelve a estar en pie sin el error.
  await p.reprogramar(e.mensajes[0].id, T0 + 20 * MIN);
  assert.equal((await p.estado()).mensajes[0].error, undefined);
  await p.quitar(e.mensajes[0].id);
  assert.deepEqual((await p.estado()).mensajes, []);
});

test("se rechaza lo que no sirve: hora pasada, a más de un año, sin texto, demasiados", async () => {
  const { abrir } = mundo();
  const p = abrir();
  await p.arrancar();
  await assert.rejects(p.programar(pedido(T0 - MIN)), /ya pasó/);
  await assert.rejects(p.programar(pedido(T0 + 400 * 24 * 60 * MIN)), /lejos/);
  await assert.rejects(p.programar(pedido(T0 + MIN, "   ")), /inválido/);
  await assert.rejects(p.programar({ ...pedido(T0 + MIN), sid: 7 }), /inválido/);
  await assert.rejects(p.posponer("sid-a", T0 - 1), /inválido/);
  for (let i = 0; i < MENSAJES_MAX; i++) await p.programar(pedido(T0 + MIN + i));
  await assert.rejects(p.programar(pedido(T0 + 5 * MIN)), /demasiados/);
});

test("el archivo roto o de otra versión se lee como vacío, y los ids no se repiten tras un reinicio", async () => {
  assert.deepEqual(leerFoto("{no es json").mensajes, []);
  assert.deepEqual(leerFoto(JSON.stringify({ version: 2, mensajes: [{ id: 1 }] })).mensajes, []);
  const { w, abrir } = mundo();
  const a = abrir();
  await a.arrancar();
  await a.programar(pedido(T0 + MIN));
  const m2 = await a.programar(pedido(T0 + 2 * MIN));
  await a.quitar(m2.id);
  a.parar();
  const b = abrir();
  await b.arrancar();
  const m3 = await b.programar(pedido(T0 + 3 * MIN));
  assert.ok(m3.id > m2.id, "el id nuevo no reutiliza uno que ya se usó");
  assert.ok(w.json);
});

test("resolverCuando entiende duraciones, horas y días en español y en inglés", () => {
  const dur = (s: string) => resolverCuando(s, T0);
  assert.equal(dur("en 30 min"), T0 + 30 * MIN);
  assert.equal(dur("30m"), T0 + 30 * MIN);
  assert.equal(dur("+2h"), T0 + 120 * MIN);
  assert.equal(dur("en 1h30"), T0 + 90 * MIN);
  assert.equal(dur("in 45 minutes"), T0 + 45 * MIN);
  assert.equal(dur("en 2 días"), T0 + 2 * 24 * 60 * MIN);
  assert.equal(dur("en 1 h"), T0 + 60 * MIN);
  // Una hora del día: hoy si falta, si no mañana.
  assert.equal(dur("18:30"), new Date(2026, 10, 1, 18, 30).getTime());
  assert.equal(dur("9:00"), new Date(2026, 10, 2, 9, 0).getTime());
  assert.equal(dur("6pm"), new Date(2026, 10, 1, 18, 0).getTime());
  assert.equal(dur("mañana 9:00"), new Date(2026, 10, 2, 9, 0).getTime());
  assert.equal(dur("tomorrow 8am"), new Date(2026, 10, 2, 8, 0).getTime());
  assert.equal(dur("hoy 23:00"), new Date(2026, 10, 1, 23, 0).getTime());
  assert.equal(dur("2026-11-05 14:15"), new Date(2026, 10, 5, 14, 15).getTime());
  // Lo que no se entiende o ya pasó.
  for (const malo of ["", "pronto", "en 0 min", "25:00", "hoy 9:00", "2026-10-01", "en 99999 d", "30", "13pm"]) assert.equal(dur(malo), null, malo);
  // Las opciones rápidas siempre se entienden.
  for (const r of RAPIDOS) assert.ok(dur(r)! > T0, r);
});


/** Un arranque sobre un disco que contesta lo que diga `leer`; los timers quedan a mano. */
function arranque(leer: () => Promise<string | null>, respaldar?: () => Promise<void>) {
  const w = { escrito: [] as string[], enviados: [] as string[], avisos: [] as Aviso[], timers: [] as (() => void)[] };
  const p = crearProgramados({
    leer, respaldar, escribir: async (j) => void w.escrito.push(j), ahora: () => T0,
    poner: (_ms, fn) => w.timers.push(fn), cancelar: () => {},
    encolar: async (m) => void w.enviados.push(m.texto), avisar: (a) => void w.avisos.push(a),
  });
  return { w, p };
}
const VENCIDO = JSON.stringify({ version: 1, siguiente: 2, mensajes: [{ id: 1, sid: "s", texto: "salí", modelo: "m", effort: "e", cuando: T0 - 1, creado: T0 - 2 }], pospuestos: [] });

test("la primera lectura falla y la segunda anda: el mensaje sale solo, sin reiniciar y sin pisar nada mientras tanto", async () => {
  let veces = 0;
  const { w, p } = arranque(async () => {
    if (!veces++) throw Object.assign(new Error("EIO"), { code: "EIO" });
    return VENCIDO;
  });
  await assert.rejects(p.arrancar(), /EIO/);
  assert.deepEqual(w.escrito, []);
  assert.equal(w.timers.length, 1, "queda armado el reintento");
  w.timers[0]();
  await esperarHasta(() => w.enviados.length === 1);
  assert.deepEqual(w.enviados, ["salí"]);
});

test("tras una lectura fallida, programar otro vuelve a leer y no pierde lo que había", async () => {
  let veces = 0;
  const { w, p } = arranque(async () => {
    if (!veces++) throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    return VENCIDO;
  });
  await assert.rejects(p.programar(pedido(T0 + MIN, "nuevo")), /EACCES/);
  await p.programar(pedido(T0 + MIN, "nuevo"));
  assert.deepEqual(leerFoto(w.escrito.at(-1)!).mensajes.map((m) => m.texto), ["salí", "nuevo"]);
});

test("el archivo roto se respalda antes de escribir, se avisa una vez y lo nuevo se puede programar", async () => {
  const pasos: string[] = [];
  const { w, p } = arranque(async () => "{roto", async () => void pasos.push(`copia con ${w.escrito.length} escrituras`));
  await p.arrancar();
  assert.deepEqual(pasos, ["copia con 0 escrituras"]);
  assert.equal(w.avisos.filter((a) => a.roto).length, 1);
  assert.equal((await p.estado()).roto, true, "la ventana que abre después también se entera");
  assert.deepEqual(leerFoto(w.escrito[0]).mensajes, [], "queda un archivo sano: la próxima vez no avisa de nuevo");
  await p.programar(pedido(T0 + MIN, "nuevo"));
  assert.equal(pasos.length, 1);
  assert.ok(!w.escrito.at(-1)!.includes("roto"), "el aviso no va al disco");
});

test("si el roto no se puede respaldar, no se pisa y se reintenta", async () => {
  const { w, p } = arranque(async () => "{roto", async () => { throw new Error("ENOSPC"); });
  await assert.rejects(p.arrancar(), /ENOSPC/);
  await assert.rejects(p.programar(pedido(T0 + MIN)), /ENOSPC/);
  assert.deepEqual(w.escrito, []);
  assert.equal(w.timers.length, 1);
});

test("una versión desconocida bloquea cualquier escritura y no se copia ni se manda nada", async () => {
  const { w, p } = arranque(async () => JSON.stringify({ version: 2, mensajes: [] }), async () => assert.fail("no hay nada que respaldar"));
  await assert.rejects(p.arrancar(), /versión/);
  await assert.rejects(p.programar(pedido(T0 + MIN)), /versión/);
  await assert.rejects(p.posponer("sid", T0 + MIN), /versión/);
  assert.deepEqual([w.escrito, w.enviados, w.timers], [[], [], []]);
});

test("una escritura fallida rechaza programar y evita entregar mensajes que siguen en disco", async () => {
  let json: string | null = null;
  let falla = true;
  let ahora = T0;
  let enviados = 0;
  let avisos = 0;
  const abrir = () => crearProgramados({
    leer: async () => json,
    escribir: async (j) => { if (falla) throw new Error("disco lleno"); json = j; },
    ahora: () => ahora, poner: () => 1, cancelar: () => {},
    encolar: async () => { enviados++; }, avisar: () => { avisos++; },
  });
  const p = abrir();
  await assert.rejects(p.programar(pedido(T0 + MIN)), /disco lleno/);
  assert.equal(json, null);
  assert.equal(avisos, 0);
  // Nueva sesión con disco sano: el mensaje queda guardado.
  falla = false;
  const q = abrir();
  await q.programar(pedido(T0 + MIN));
  const bueno = json;
  ahora += MIN;
  falla = true;
  await assert.rejects(q.vencer(), /disco lleno/);
  assert.equal(enviados, 0);
  assert.equal(json, bueno);
  q.parar();
});


test("resolverCuando rechaza horas, minutos y días desbordados en una fecha completa", () => {
  for (const entrada of ["2026-11-05 25:00", "2026-11-05 09:99", "2026-11-00 09:00", "2026-11-31 09:00", "2027-02-29 09:00"]) {
    assert.equal(resolverCuando(entrada, T0), null, entrada);
  }
  assert.equal(resolverCuando("2026-11-05 23:59", T0), new Date(2026, 10, 5, 23, 59).getTime());
});

/** Un disco que falla las veces que se le pida; lo demás anda. */
function discoQueFalla() {
  const d = { json: null as string | null, fallas: 0, enviados: [] as string[], avisos: [] as Aviso[] };
  let t = T0;
  const p = crearProgramados({
    leer: async () => d.json,
    escribir: async (j) => {
      if (d.fallas > 0) {
        d.fallas--;
        throw new Error("disco lleno");
      }
      d.json = j;
    },
    ahora: () => t,
    poner: () => ({}),
    cancelar: () => {},
    encolar: async (m) => void d.enviados.push(m.texto),
    avisar: (a) => void d.avisos.push(a),
  });
  return { d, p, adelantar: (hasta: number) => void (t = hasta) };
}

test("un guardado fallido lo recibe quien lo pidió y no traba los siguientes", async () => {
  const { d, p } = discoQueFalla();
  d.fallas = 1;
  const uno = p.programar(pedido(T0 + 10 * MIN, "uno"));
  const dos = p.programar(pedido(T0 + 20 * MIN, "dos"));
  await assert.rejects(uno, /disco lleno/);
  await dos;
  assert.deepEqual(leerFoto(d.json).mensajes.map((m) => m.texto), ["uno", "dos"]);
});

test("si no se puede guardar al vencer, el mensaje y el pospuesto no se pierden con el guardado siguiente", async () => {
  const { d, p, adelantar } = discoQueFalla();
  await p.programar(pedido(T0 + 10 * MIN, "uno"));
  adelantar(T0 + 10 * MIN);
  d.fallas = 1;
  await assert.rejects(p.vencer(), /disco lleno/);
  await p.posponer("sid-b", T0 + 20 * MIN);
  assert.deepEqual(d.enviados, []);
  assert.deepEqual(leerFoto(d.json).mensajes.map((m) => m.texto), ["uno"]);

  adelantar(T0 + 20 * MIN);
  d.fallas = 1;
  await assert.rejects(p.vencer(), /disco lleno/);
  await p.vencer();
  assert.deepEqual(d.enviados, ["uno"]);
  assert.equal(d.avisos.filter((a) => a.desperto?.sid === "sid-b").length, 1);
  assert.deepEqual(leerFoto(d.json), { version: 1, siguiente: 2, mensajes: [], pospuestos: [] });
});
