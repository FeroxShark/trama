import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  CONFIG_SIN_CONTESTAR, configSinContestar, crearSinContestar, direccionPanel, enviarAlPanel, fondoAbierto, mirarLider, motivoDeTexto, origenDe,
  pideRespuesta, preguntaDe, principioDe, proximaHora, textoPlano, VENCIDO_MS, type Aviso, type ConfigSinContestar, type DepsSinContestar, type Fuentes, type Mirado,
} from "../electron/sin-contestar.ts";
import { tareasDeFondo } from "../src/hilo/fondo-logica.ts";

const MIN = 60_000;

/** Reloj falso: `pasar` adelanta el tiempo y corre lo vencido, en orden. */
function mundo(o: { mirado?: Partial<Mirado> | null; config?: Partial<ConfigSinContestar>; falla?: () => boolean; disco?: { json: string | null } } = {}) {
  let ahora = 1_000_000_000_000;
  let n = 0;
  const relojes = new Map<number, { en: number; f: () => void }>();
  const enviados: Aviso[] = [];
  const intentos: number[] = [];
  const logs: string[] = [];
  const disco = o.disco ?? { json: null as string | null };
  const config: ConfigSinContestar = { ...CONFIG_SIN_CONTESTAR, panel: "http://panel.test", ...o.config };
  let mirado: Mirado | null =
    o.mirado === null ? null : { lider: "Líder A", proyecto: "trama", cacheVence: 123, ocupado: false, workers: 0, fondo: false, cola: false, ultimo: { rol: "assistant", texto: "¿**Sigo** con esto?" }, ...o.mirado };
  const deps: DepsSinContestar = {
    ahora: () => ahora,
    poner: (ms, f) => (relojes.set(++n, { en: ahora + ms, f }), n),
    soltar: (h) => void relojes.delete(h as number),
    config: async () => config,
    mirar: async () => mirado,
    enviar: async (_panel, a) => {
      intentos.push(ahora);
      if (o.falla?.()) throw new Error("HTTP 500");
      enviados.push(a);
    },
    origen: () => "pc",
    guardar: (json) => (disco.json = json),
    log: (l) => logs.push(l),
  };
  const asentar = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  return {
    sc: crearSinContestar(deps),
    enviados,
    intentos,
    logs,
    disco,
    config,
    cambiar: (x: Partial<Mirado>) => (mirado = { ...mirado!, ...x }),
    asentar,
    /** La PC apagada: el tiempo pasa sin que corra nada. */
    saltar: (ms: number) => (ahora += ms),
    ahora: () => ahora,
    async pasar(ms: number) {
      const hasta = ahora + ms;
      await asentar();
      for (;;) {
        const prox = [...relojes].filter(([, r]) => r.en <= hasta).sort((a, b) => a[1].en - b[1].en)[0];
        if (!prox) break;
        relojes.delete(prox[0]);
        ahora = Math.max(ahora, prox[1].en);
        prox[1].f();
        await asentar();
      }
      ahora = hasta;
    },
  };
}

test("avisa a los 30 minutos, una sola vez, con el texto plano", async () => {
  const m = mundo();
  m.sc.termino("s1");
  await m.pasar(29 * MIN);
  assert.equal(m.enviados.length, 0);
  await m.pasar(MIN);
  assert.deepEqual(m.enviados, [
    { origen: "pc", sid: "s1", turno: "s1:1000000000", lider: "Líder A", proyecto: "trama", texto: "¿Sigo con esto?", cache_vence: 123, minutos: 30 },
  ]);
  await m.pasar(5 * 3_600_000);
  assert.equal(m.enviados.length, 1);
});

test("detecta pedidos en español e inglés, fuera de texto citado o código", () => {
  const casos: [string, boolean][] = [
    ["Ya quedó listo. Las pruebas pasaron.", false],
    ["El servidor contesta con un código de éxito y el registro confirma el cambio.", false],
    ["Todo listo. ¿Lo publicamos?", true],
    ["¿Cuál preferís?\n\nLas dos variantes están preparadas.", true],
    ["1. ¿De qué color?\n2. ¿Con qué tamaño?", true],
    ["Corré esto: `! sudo servicio iniciar`", true],
    ["`! sudo servicio iniciar`", true],
    ["```sh\n! sudo servicio iniciar\n```", true],
    ["El enlace es [éste](https://ejemplo.test/?a=2).", false],
    ["La dirección es https://ejemplo.test/?a=2", false],
    ["El valor es `a ? b : c`.", false],
    ["```js\nconfirm('Listo?')\n```", false],
    ["~~~js\nconst b = a ? b : c;\n~~~", false],
    ["Ejemplo:\n\n    const b = a ? b : c;", false],
    ["El texto original decía «¿Seguimos?» y quedó corregido.", false],
    ['La etiqueta decía "Can you confirm?" y ya la cambié.', false],
    ["No hace falta que me confirmes nada.", false],
    ["No necesito que contestes. Ya quedó listo.", false],
    ["No hace falta que contestes, pero decime el color.", true],
    ["Elegí la variante.", true],
    ["Necesito que me pases el archivo.", true],
    ["Me falta que apruebes el cambio.", true],
    ["El proceso espera tu confirmación.", true],
    ["Confirmá.", true],
    ["The report is ready. All checks passed.", false],
    ["Run completed successfully.", false],
    ["Please note that the report is ready.", false],
    ["Should we proceed?", true],
    ["Please confirm the date.", true],
    ["Run this command.", true],
    ["Let me know which option works.", true],
    ["I need you to send the file.", true],
    ["I'm waiting for your approval.", true],
    ["You don't need to confirm anything.", false],
    ["Please don't reply.", false],
    ["No need to reply, but please send the file.", true],
  ];
  for (const [texto, esperado] of casos) assert.equal(pideRespuesta(texto), esperado, texto);
});

/** Finales reales del último mensaje: qué motivo deja el turno terminado (sin models). */
const FINALES: [string, "listo" | "pregunta"][] = [
  // Terminó y no necesita nada: queda en pausa hasta que el dueño pida algo más.
  ["No tenés que hacer nada.", "listo"],
  ["Ya quedó listo. No hace falta que contestes.", "listo"],
  ["Cuando termine te cuento.", "listo"],
  ["Te aviso cuando esté.", "listo"],
  ["¿Por qué pasaba? Porque el archivo era viejo.", "listo"],
  ["¿Por qué falló? Es que el puerto estaba ocupado.", "listo"],
  ["¿Qué pasó? Se cortó la conexión y ya se recuperó.", "listo"],
  ["¿Seguimos? Ya seguí solo y terminé.", "listo"],
  ["Si querés, después puedo agregar más pruebas.", "listo"],
  ["Listo. Si querés, puedo pulir los textos otro día.", "listo"],
  ["If you want, I can polish the copy later.", "listo"],
  ["Todo terminado, sin cambios pendientes.", "listo"],
  ["No necesito respuesta, quedó resuelto.", "listo"],
  ["No hagas nada, ya arreglé el enlace.", "listo"],
  ["El servidor contesta con éxito, confirmado.", "listo"],
  ["Terminé de revisar: no hay errores.", "listo"],
  ["Por ahora nada más. Que sigas bien.", "listo"],
  ["Ya está, no dejé nada pendiente.", "listo"],
  ["The task is done. No action needed.", "listo"],
  ["All checks passed. Nothing to do.", "listo"],
  ["I'll let you know when it's ready.", "listo"],
  ["No need to reply.", "listo"],
  ["No response is required.", "listo"],
  ["Done — everything is committed and verified.", "listo"],
  ["It failed because the port was busy; I'll retry later.", "listo"],
  ["Please note that the report is ready.", "listo"],
  ["¡Listo! Ya subí la versión.", "listo"],
  // Le pide algo al dueño: responder, elegir o correr un comando.
  ["¿Con cuál te quedás?", "pregunta"],
  ["Decime A, B o C.", "pregunta"],
  ["Corré: ! comando", "pregunta"],
  ["Cuando vuelva, escribime listo.", "pregunta"],
  ["¿Publico la versión?", "pregunta"],
  ["¿Querés que lo integre?", "pregunta"],
  ["Elegí una opción.", "pregunta"],
  ["Confirmá el cambio antes de seguir.", "pregunta"],
  ["Necesito que me pases la clave.", "pregunta"],
  ["Mandame el archivo cuando lo tengas.", "pregunta"],
  ["¿Sigo con el siguiente paso?", "pregunta"],
  ["¿Aviso al equipo o espero?", "pregunta"],
  ["¿Cuál preferís?", "pregunta"],
  ["¿Qué hago con los archivos viejos?", "pregunta"],
  ["No hace falta que contestes, pero decime el color.", "pregunta"],
  ["Si querés, decime cuál de las dos usamos.", "pregunta"],
  ["Please confirm the date.", "pregunta"],
  ["Should we proceed?", "pregunta"],
  ["Let me know which one you prefer.", "pregunta"],
  ["Run `! pa --integrar`.", "pregunta"],
  ["Reply with A, B or C.", "pregunta"],
  ["Please choose a name for the branch.", "pregunta"],
  ["I need you to approve the deploy.", "pregunta"],
  ["Waiting for your answer.", "pregunta"],
  ["Pick one and let me know.", "pregunta"],
  ["Write me the name of the project.", "pregunta"],
  ["Tell me if I should keep going.", "pregunta"],
];

test("el final del último mensaje clasifica entre listo y pregunta (español e inglés)", () => {
  for (const [final, esperado] of FINALES) {
    assert.equal(motivoDeTexto(final), esperado, final);
    assert.equal(pideRespuesta(final), esperado === "pregunta", final);
  }
});

test("proximaHora: sólo tareas programadas con hora segura, y ninguna si se borró, ya salió o se duda", () => {
  const ahora = new Date(2026, 11, 27, 10, 0).getTime();
  const msg = (nombre: string, entrada: Record<string, unknown>, o: { texto?: string; error?: boolean; hace?: number } = {}) => ({
    rol: "assistant",
    ts: new Date(ahora - (o.hace ?? 0)).toISOString(),
    det: [{ nombre, entrada, resultado: { texto: o.texto ?? "", error: o.error ?? false } }],
  });
  const wake = msg("ScheduleWakeup", { delaySeconds: 3600 });
  assert.equal(proximaHora([wake], ahora), ahora + 3_600_000);
  // El despertar nuevo reemplaza al anterior, y `stop` lo corta.
  assert.equal(proximaHora([wake, msg("ScheduleWakeup", { delaySeconds: 7200 })], ahora), ahora + 7_200_000);
  assert.equal(proximaHora([wake, msg("ScheduleWakeup", { stop: true })], ahora), null);
  const cron = msg("CronCreate", { cron: "30 9 * * *" }, { texto: "Scheduled recurring job e549e6ac (30 9 * * *). Next run: Dec 28." });
  assert.equal(proximaHora([cron], ahora), new Date(2026, 11, 28, 9, 30).getTime());
  assert.equal(proximaHora([cron, msg("CronDelete", { id: "e549e6ac" })], ahora), null);
  assert.equal(proximaHora([msg("ScheduleWakeup", { delaySeconds: 60 }, { error: true })], ahora), null);
  // De una sola vez y ya salió: no vuelve mañana.
  assert.equal(proximaHora([msg("CronCreate", { cron: "30 9 27 12 *", recurring: false }, { hace: 3_600_000 })], ahora), null);
  assert.equal(proximaHora([msg("CronCreate", { cron: "30 9 * * *", recurring: false }, { hace: 3_600_000 })], ahora), null);
  // Expresiones que no se pueden saber con certeza, o ya vencidas: no se manda nada.
  for (const cron of ["*/15 * * * *", "0 9 * * MON", "13,43 * * * *"]) assert.equal(proximaHora([msg("CronCreate", { cron })], ahora), null, cron);
  assert.equal(proximaHora([msg("ScheduleWakeup", { delaySeconds: 60 }, { hace: 120_000 })], ahora), null);
});

test("un turno terminado sin pedido se descarta al vencer el plazo", async () => {
  const m = mundo({ mirado: { ultimo: { rol: "assistant", texto: "El informe quedó listo." } } });
  m.sc.termino("s1");
  await m.pasar(29 * MIN);
  assert.ok(JSON.parse(m.disco.json!).esperas.s1);
  await m.pasar(MIN);
  assert.equal(m.intentos.length, 0);
  assert.deepEqual(JSON.parse(m.disco.json!).esperas, {});
});

test("el aviso incluye el pedido aunque quede fuera de las últimas 300 letras", async () => {
  for (const pedido of ["¿Qué variante preferís?", "Confirmá el cambio.", "```sh\n! sudo servicio iniciar\n```"]) {
    const m = mundo({ mirado: { ultimo: { rol: "assistant", texto: pedido + "\n\n" + "Las pruebas pasaron. ".repeat(40) } } });
    m.sc.termino("s1");
    await m.pasar(30 * MIN);
    const texto = m.enviados[0].texto;
    assert.ok(texto.includes(pedido.includes("sudo") ? "! sudo servicio iniciar" : pedido), texto);
    assert.ok([...texto].length <= 300);
  }
});

test("el aviso lleva la pregunta sola y desde el principio; si es larga, se corta al final y en una palabra", async () => {
  const larga = "¿Hago " + "esto y ".repeat(100) + "lo otro?";
  const avisar = async (texto: string, pregunta?: string | null) => {
    const m = mundo({ mirado: { ultimo: { rol: "assistant", texto } } });
    pregunta === undefined ? m.sc.termino("s1") : m.sc.pregunto("s1", pregunta);
    await m.pasar(30 * MIN);
    return m.enviados[0].texto;
  };
  // Terminó el turno preguntando: sin lo que contó antes.
  assert.equal(await avisar("Las pruebas pasaron. ".repeat(40) + "\n\n¿**Sigo** con esto?"), "¿Sigo con esto?");
  // Una pregunta abierta, un permiso (el último mensaje) y el cierre de un turno: las tres largas.
  for (const texto of [await avisar("Va.", larga), await avisar("Quedó. " + larga, null), await avisar("Quedó. " + larga)]) {
    assert.ok([...texto].length <= 300);
    assert.ok(texto.startsWith("¿Hago esto y") && /(?:esto|y)…$/.test(texto), texto);
  }
});

test("un nombre largo o con saltos de línea va como lo acepta el panel (una línea, hasta 80 letras)", async () => {
  const m = mundo({ mirado: { lider: `Dejar\nlisto ${"x".repeat(100)}`, proyecto: "p".repeat(90) } });
  m.sc.termino("s1");
  await m.pasar(30 * MIN);
  assert.equal(m.enviados[0]!.lider, `Dejar listo ${"x".repeat(68)}`);
  assert.equal(m.enviados[0]!.proyecto, "p".repeat(80));
});

test("un `fin` repetido no avisa dos veces; un turno nuevo sí vuelve a avisar", async () => {
  const m = mundo();
  m.sc.termino("s1");
  await m.pasar(MIN);
  m.sc.termino("s1");
  await m.pasar(40 * MIN);
  m.sc.termino("s1");
  await m.pasar(60 * MIN);
  assert.equal(m.enviados.length, 1);
  m.sc.cancelar("s1");
  m.sc.termino("s1");
  await m.pasar(30 * MIN);
  assert.equal(m.enviados.length, 2);
  assert.notEqual(m.enviados[0].turno, m.enviados[1].turno);
});

test("contestar antes (o cerrar) cancela", async () => {
  const m = mundo();
  m.sc.termino("s1");
  await m.pasar(20 * MIN);
  m.sc.cancelar("s1");
  await m.pasar(60 * MIN);
  assert.equal(m.enviados.length, 0);
  assert.deepEqual(JSON.parse(m.disco.json!).esperas, {});
});

for (const [que, mirado] of Object.entries<Partial<Mirado>>({
  "workers vivos": { workers: 2 },
  "tareas de fondo vivas": { fondo: true },
  "mensajes en cola": { cola: true },
  "otro turno en curso": { ocupado: true },
  "el último mensaje es del dueño": { ultimo: { rol: "user", texto: "dale" } },
})) {
  test(`no avisa con ${que}`, async () => {
    const m = mundo({ mirado });
    m.sc.termino("s1");
    await m.pasar(3 * 3_600_000);
    assert.equal(m.enviados.length, 0);
  });
}

test("sin saber de los workers espera a saberlo", async () => {
  const m = mundo({ mirado: { workers: null } });
  m.sc.termino("s1");
  await m.pasar(31 * MIN);
  assert.equal(m.enviados.length, 0);
  m.cambiar({ workers: 0 });
  await m.pasar(2 * MIN);
  assert.equal(m.enviados.length, 1);
});

test("una pregunta sin contestar avisa con la pregunta, aunque el turno siga y haya workers", async () => {
  const m = mundo({ mirado: { ocupado: true, workers: 1 } });
  m.sc.pregunto("s1", "¿Publico la versión?");
  await m.pasar(30 * MIN);
  assert.equal(m.enviados[0].texto, "¿Publico la versión?");
});

test("un permiso abierto avisa aunque el texto no contenga ningún pedido", async () => {
  const m = mundo({ mirado: { ocupado: true, workers: 1, ultimo: { rol: "assistant", texto: "Se requiere autorización." } } });
  m.sc.pregunto("s1", null);
  await m.pasar(30 * MIN);
  assert.equal(m.enviados[0].texto, "Se requiere autorización.");
});

test("sin dirección o apagado no manda nada", async () => {
  for (const config of [{ panel: "" }, { activo: false }]) {
    const m = mundo({ config });
    m.sc.termino("s1");
    await m.pasar(60 * MIN);
    assert.equal(m.intentos.length, 0);
  }
});

test("reinicio: no lo pierde, no lo repite y no avisa de turnos viejos", async () => {
  const disco = { json: null as string | null };
  const a = mundo({ disco });
  a.sc.termino("s1");
  await a.pasar(10 * MIN);
  a.sc.parar();
  const b = mundo({ disco });
  b.saltar(10 * MIN);
  await b.sc.cargar(disco.json);
  await b.pasar(19 * MIN);
  assert.equal(b.enviados.length, 0);
  await b.pasar(MIN);
  assert.equal(b.enviados.length, 1);
  assert.equal(b.enviados[0].turno, "s1:1000000000");

  const c = mundo({ disco });
  c.saltar(31 * MIN);
  await c.sc.cargar(disco.json);
  await c.pasar(3_600_000);
  assert.equal(c.enviados.length, 0);

  const nuevo = mundo();
  await nuevo.sc.cargar(null);
  await nuevo.pasar(3_600_000);
  assert.equal(nuevo.enviados.length, 0);
});

test("PC apagada: avisa si pasaron menos de 2 h del plazo, si no lo descarta", async () => {
  for (const [pasado, n] of [[VENCIDO_MS - MIN, 1], [VENCIDO_MS + MIN, 0]]) {
    const disco = { json: null as string | null };
    const a = mundo({ disco });
    a.sc.termino("s1");
    await a.pasar(MIN);
    const b = mundo({ disco });
    b.saltar(30 * MIN + pasado);
    await b.sc.cargar(disco.json);
    await b.pasar(MIN);
    assert.equal(b.enviados.length, n);
  }
});

test("Privado: un chat que no es líder de la app no se lee ni se manda", async () => {
  const leido: string[] = [];
  const nada = (que: string) => () => {
    leido.push(que);
    throw new Error("no se lee");
  };
  const fuentes: Fuentes = {
    lideres: async () => [{ sid: "s1" }, { sid: "analista", rol: "analista" }],
    barra: nada("barra"),
    ocupado: nada("ocupado"),
    workers: nada("workers"),
    subagentes: nada("subagentes"),
    cola: nada("cola"),
    mensajes: nada("mensajes"),
    conProceso: nada("proceso"),
  };
  for (const sid of ["privado-1", "analista"]) assert.equal(await mirarLider(fuentes, sid), null);
  assert.deepEqual(leido, []);
  const m = mundo({ mirado: null });
  m.sc.termino("privado-1");
  m.sc.pregunto("privado-2", null);
  await m.pasar(3_600_000);
  assert.equal(m.intentos.length, 0);
  assert.ok(!m.disco.json!.includes("privado"));
});

test("panel caído: 3 reintentos espaciados y una sola línea en el log, sin el texto", async () => {
  const m = mundo({ falla: () => true });
  m.sc.termino("s1");
  await m.pasar(3_600_000);
  assert.deepEqual(m.intentos.map((t) => t - m.intentos[0]), [0, 30_000, 150_000, 450_000]);
  assert.equal(m.logs.length, 1);
  assert.match(m.logs[0], /HTTP 500/);
  assert.ok(!m.logs[0].includes("Sigo"));
});

test("contestar entre reintentos los corta", async () => {
  const m = mundo({ falla: () => true });
  m.sc.termino("s1");
  await m.pasar(30 * MIN);
  m.sc.cancelar("s1");
  await m.pasar(3_600_000);
  assert.equal(m.intentos.length, 1);
});

test("el envío pega en /api/trama/sin-contestar con X-Panel, y un 500 o un panel colgado fallan", async () => {
  const pedidos: { url?: string; metodo?: string; panel?: unknown; cuerpo: string }[] = [];
  const servidor = createServer((req, res) => {
    let cuerpo = "";
    req.on("data", (t) => (cuerpo += t));
    req.on("end", () => {
      pedidos.push({ url: req.url, metodo: req.method, panel: req.headers["x-panel"], cuerpo });
      if (req.url!.startsWith("/colgado")) return;
      res.statusCode = req.url!.startsWith("/roto") ? 500 : 200;
      res.end("{}");
    });
  });
  await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
  const aviso: Aviso = { origen: "laptop", sid: "s1", turno: "s1:1", lider: "L", proyecto: "p", texto: "hola", cache_vence: null, minutos: 30 };
  try {
    await enviarAlPanel(base, aviso);
    assert.equal(pedidos[0].url, "/api/trama/sin-contestar");
    assert.equal(pedidos[0].metodo, "POST");
    assert.equal(pedidos[0].panel, "1");
    assert.deepEqual(JSON.parse(pedidos[0].cuerpo), aviso);
    await assert.rejects(enviarAlPanel(`${base}/roto`, aviso), /HTTP 500/);
    await assert.rejects(enviarAlPanel(`${base}/colgado`, aviso, fetch, 100));
  } finally {
    servidor.closeAllConnections();
    await new Promise((ok) => servidor.close(ok));
  }
});

test("el texto plano, sin Markdown ni código", () => {
  assert.equal(textoPlano("## Listo\n\n- **uno** y [el enlace](http://x.test)\n```js\nx()\n```\n¿Sigo?"), "Listo uno y el enlace ¿Sigo?");
});

/** El cierre de un mensaje de verdad: el panel mostraba el medio de la viñeta en vez de la pregunta. */
const CASO_REAL = `- **Adentro del chat:** pegado arriba de donde escribís, en lugar de «esperando 3 ayudantes». Sería un solo renglón para no taparte la vista, y si lo tocás se abre como en la imagen.

Aparece sólo cuando hay ayudantes trabajando. El mapa de Flow queda igual, para cuando quieras ver el detalle de cada uno.

¿Hago la C así, en los dos lugares?`;

test("la pregunta del mensaje: la última, sola y entera, sin Markdown", () => {
  const casos: [string, string][] = [
    [CASO_REAL, "¿Hago la C así, en los dos lugares?"],
    // Con más texto después, y varias: la última.
    ["¿Lo publico?\n\nLas pruebas pasaron.", "¿Lo publico?"],
    ["¿Va la A? Si no, ¿va la **B**?", "¿va la B?"],
    ["¿Hago la C (¿te acordás?) o la B?", "¿Hago la C (¿te acordás?) o la B?"],
    ["Quedó. ¿Uso el\nnombre `corto` o [el largo](https://a.test/?b=1)?", "¿Uso el nombre corto o el largo?"],
    ['¿Dejo el botón "Guardar"?', '¿Dejo el botón "Guardar"?'],
    ["**¿Sigo?**", "¿Sigo?"],
    // Inglés: la oración que termina en «?».
    ["All checks passed. **Should we go with option C, in both places?**\n\nNothing else changed.", "Should we go with option C, in both places?"],
    ["## Next\nIt works (v0.4.2). Do we ship it, e.g. tonight?", "Do we ship it, e.g. tonight?"],
    ["Done. (Should I push?)", "Should I push?"],
    // Adentro de una viñeta, de una lista numerada o de una cita.
    ["Falta decidir:\n- El color queda.\n- **Tamaño:** ¿grande o chico?\n- La letra queda.", "¿grande o chico?"],
    ["To decide:\n1. Color stays\n2. Do we keep the size?\n3. Font stays", "Do we keep the size?"],
    ["> Should we proceed?", "Should we proceed?"],
    // En código, en una dirección o entre comillas no cuenta.
    ["¿Lo corro?\n\n```js\nconfirm('¿Seguro?')\nconst a = b ? c : d;\n```", "¿Lo corro?"],
    ["¿Lo abro? Está en https://ejemplo.test/?a=2 y en `a?b`.", "¿Lo abro?"],
    ["¿Lo cambio? Antes decía «¿Seguimos?».", "¿Lo cambio?"],
    // La que se contesta sola no pide nada, y no se lleva puesta a la de antes.
    ["¿Lo publico? ¿Por qué fallaba? Porque faltaba un permiso.", "¿Lo publico?"],
    // Sin pregunta: la última oración que pide algo o, si no, el último párrafo.
    ["Hay dos variantes. Decime **A o B**. Las dos andan.", "Decime A o B."],
    ["Corré esto:\n\n```sh\n! sudo servicio iniciar\n```", "! sudo servicio iniciar"],
    ["It is ready. Please confirm the date.\n\nThanks.", "Please confirm the date."],
    ["Primero.\n\nLa dirección es https://ejemplo.test/?a=2\n\n```js\na ? b : c\n\nd\n```", "La dirección es https://ejemplo.test/?a=2"],
    ["Quedó listo.\n\nNo hay **nada** más.\n", "No hay nada más."],
    ["", ""],
    // Una pregunta lejana pierde contra el pedido del cierre.
    ["¿Qué encontré? Tres cosas.\n\n" + "Las pruebas pasaron. ".repeat(50) + "\n\nElegí una opción.", "Elegí una opción."],
  ];
  for (const [md, esperado] of casos) assert.equal(preguntaDe(md), esperado, md);
});

test("una pregunta larga se corta al final, nunca al principio", () => {
  const larga = preguntaDe("Quedó listo. ¿Hago " + "esto y ".repeat(100) + "lo otro?");
  const corta = principioDe(larga, 300);
  assert.ok([...corta].length <= 300);
  assert.ok(corta.startsWith("¿Hago esto y") && /(?:esto|y)…$/.test(corta), corta);
  assert.equal(principioDe("¿Sigo?", 300), "¿Sigo?");
});

test("la configuración: topes de minutos y direcciones que no sirven", () => {
  assert.equal(configSinContestar(CONFIG_SIN_CONTESTAR, { minutos: 1 }).minutos, 5);
  assert.equal(configSinContestar(CONFIG_SIN_CONTESTAR, { minutos: 999 }).minutos, 240);
  assert.equal(direccionPanel(" http://panel.test:8080/ "), "http://panel.test:8080");
  for (const mala of ["panel.test", "file:///etc", "http://a:b@panel.test", "http://panel.test/?x=1"]) assert.equal(direccionPanel(mala), "");
  const con = { ...CONFIG_SIN_CONTESTAR, panel: "http://panel.test" };
  assert.equal(configSinContestar(con, { panel: "cualquiera" }).panel, "http://panel.test");
  assert.equal(configSinContestar(con, { panel: "" }).panel, "");
  assert.equal(origenDe(["mi-laptop"], false), "laptop");
  assert.equal(origenDe(["PC"], false), "pc");
  assert.equal(origenDe(["pc"], true), "laptop");
});

test("las tareas de fondo se cuentan igual que en la ventana", () => {
  const acuse = { nombre: "Bash", entrada: { command: "npm test", run_in_background: true }, resultado: { texto: "Command running in background with ID: b1. Output is being written to: /tmp/x/tasks/b1.output", error: false } };
  const agente = { nombre: "Agent", entrada: { run_in_background: true }, resultado: { texto: "agentId: a1", error: false } };
  const base = { i: 0, herramientas: [], ts: null, modelo: null };
  const casos = [
    [{ ...base, rol: "assistant" as const, texto: "", det: [acuse, agente] }],
    [{ ...base, rol: "assistant" as const, texto: "", det: [acuse], cierres: ["b1"] }],
    [{ ...base, rol: "assistant" as const, texto: "", det: [acuse] }, { ...base, rol: "user" as const, origen: "task-notification", texto: "<task-notification><task-id>b1</task-id></task-notification>" }],
  ];
  for (const c of casos) assert.equal(fondoAbierto(c as never), tareasDeFondo(c as never).length > 0);
});
