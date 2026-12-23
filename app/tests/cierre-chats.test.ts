// Cierre por cupo en cada chat: la tarjeta aparece sólo para la suscripción del líder, «Retomar solo» encola al pasar `vuelve`
// (prendido sí, apagado no, si la persona escribió no) y todo sobrevive a reabrir Trama (electron/cierre-chats.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { crearCierreChats, MARGEN_RETOMAR_S, MAX_RETOMAS, rechazoDeTurno, rechazoVisto, textoPendiente, textoRetomar, TOPE_PENDIENTE, type CierreVisto, type Deps } from "../electron/cierre-chats.ts";
import type { EntradaCierre } from "../electron/cierre-cupo.ts";
import { avisoDeTexto, MARCA_AVISO_TRAMA } from "../electron/avisos-worker.ts";
import { parsearLinea } from "../electron/lider-arma.ts";

const T0 = 1_800_000_000;
const VUELVE = T0 + 3600;
const entrada = (p: Partial<EntradaCierre> = {}): EntradaCierre => ({ proveedor: "claude", cuenta: "claude", ventana: "5h", restante: 4, umbral: 5, vuelve: VUELVE, desde: T0, ...p });

/** Un entorno de mentira: reloj, disco, cola y relojes a mano. */
function armar(opc: { disco?: string | null; retomarSolo?: boolean; modelos?: Record<string, string>; cuentas?: Record<string, string>; trabajando?: string[]; tomas?: Map<string, "espera" | "hecha"> } = {}) {
  const tomas = opc.tomas ?? new Map<string, "espera" | "hecha">();
  const e = {
    ahora: T0,
    disco: opc.disco ?? (null as string | null),
    trabajando: opc.trabajando ?? ["a"],
    encolados: [] as { sid: string; texto: string }[],
    avisos: [] as { sid: string; e: EntradaCierre }[],
    vistas: [] as CierreVisto[][],
    relojes: new Map<number, { en: number; fn: () => void }>(),
    n: 0,
    agotados: [] as string[],
    retomarSolo: opc.retomarSolo ?? false,
    volvio: false,
    /** Trama se cierra antes de que el mensaje quede en la cola del disco. */
    seCorta: false,
    /** Pasó el plazo del que la tomó y no confirmó. */
    vencida: false,
  };
  const modelos = opc.modelos ?? { a: "claude-opus-5-5", b: "gemini-4-hydrogen-xhigh", c: "opencode:opencode/x" };
  const cuentas = opc.cuentas ?? {};
  const d: Deps = {
    leer: () => e.disco,
    guardar: (j) => void (e.disco = j),
    ahora: () => e.ahora,
    trabajando: () => e.trabajando,
    modeloDe: (sid) => modelos[sid] ?? null,
    cuentaDe: (sid) => cuentas[sid],
    relevo: (sid) => `/relevos/${sid}.md`,
    retomarSolo: () => e.retomarSolo,
    volvio: () => e.volvio,
    toma: {
      tomar: (sid, desde) => {
        const como = tomas.get(`${sid}-${desde}`);
        if (como && !(como === "espera" && e.vencida)) return como;
        tomas.set(`${sid}-${desde}`, "espera");
        return "mia";
      },
      estado: (sid, desde) => tomas.get(`${sid}-${desde}`) ?? null,
      confirmar: (sid, desde) => void tomas.set(`${sid}-${desde}`, "hecha"),
    },
    encolar: (sid, texto, _vigente, enDisco) => {
      if (e.seCorta) return;
      e.encolados.push({ sid, texto });
      enDisco();
    },
    avisar: (l) => void e.vistas.push(l),
    avisoChat: (sid, ent) => void e.avisos.push({ sid, e: ent }),
    avisoAgotado: (sid) => void e.agotados.push(sid),
    poner: (ms, fn) => {
      const id = ++e.n;
      e.relojes.set(id, { en: e.ahora + ms / 1000, fn });
      return id;
    },
    cancelar: (h) => void e.relojes.delete(h as number),
  };
  const c = crearCierreChats(d);
  /** Adelanta el reloj y dispara lo que venció. */
  const pasar = (s: number) => {
    e.ahora += s;
    for (const [id, r] of [...e.relojes]) if (r.en <= e.ahora) (e.relojes.delete(id), r.fn());
  };
  return { e, c, d, pasar, modelos, cuentas };
}

test("la tarjeta aparece sólo en los chats de la suscripción de la entrada y que estaban trabajando", () => {
  const { e, c } = armar({ trabajando: ["a", "b", "c", "x"] });
  assert.deepEqual(c.alCierre(entrada()), ["a"]);
  assert.deepEqual(c.lista().map((r) => r.sid), ["a"]);
  assert.equal(c.de("b"), null, "Gemini no cierra por una entrada de Claude");
  assert.equal(c.de("c"), null, "OpenCode no tiene cupo");
  assert.equal(c.de("x"), null, "un chat sin proceso no tiene modelo");
  assert.deepEqual(e.avisos.map((a) => a.sid), ["a"]);
  // La de Google toca sólo al de Gemini.
  assert.deepEqual(c.alCierre(entrada({ proveedor: "google", cuenta: "google" })), ["b"]);
});

test("un chat ocioso no entra, y una cuenta agregada de Claude sólo cierra a los chats de esa cuenta", () => {
  const ocioso = armar({ trabajando: [] });
  assert.deepEqual(ocioso.c.alCierre(entrada()), []);
  assert.equal(ocioso.e.disco, null, "sin chats no se escribe nada");
  const { c, d } = armar();
  assert.deepEqual(c.alCierre(entrada({ cuenta: "trabajo" })), [], "el chat corre con la cuenta de siempre");
  const otro = crearCierreChats({ ...d, cuentaDe: () => "trabajo" });
  assert.deepEqual(otro.alCierre(entrada({ cuenta: "trabajo" })), ["a"]);
});

test("cerrando mientras sigue el turno; al terminarlo, cerrado", () => {
  const { e, c } = armar();
  c.alCierre(entrada());
  assert.equal(c.de("a")!.fase, "cerrando");
  c.revisar();
  assert.equal(c.de("a")!.fase, "cerrando", "el turno sigue");
  e.trabajando = [];
  c.revisar();
  assert.equal(c.de("a")!.fase, "cerrado");
  assert.equal(c.de("a")!.restante, 4);
  assert.equal(c.de("a")!.relevo, "/relevos/a.md");
});

test("el interruptor arranca con retomar_solo de Ajustes y se guarda por chat", () => {
  const apagado = armar({ retomarSolo: false });
  apagado.c.alCierre(entrada());
  assert.equal(apagado.c.de("a")!.retomar, false);
  const prendido = armar({ retomarSolo: true });
  prendido.c.alCierre(entrada());
  assert.equal(prendido.c.de("a")!.retomar, true);
  prendido.c.ponerRetomar("a", false);
  assert.equal(prendido.c.de("a")!.retomar, false);
});

test("retomar encola al pasar vuelve + margen con el interruptor prendido", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada());
  pasar(3600 + MARGEN_RETOMAR_S - 1);
  assert.equal(e.encolados.length, 0, "todavía no pasó el margen");
  pasar(1);
  assert.deepEqual(e.encolados, [{ sid: "a", texto: textoRetomar("/relevos/a.md") }]);
  assert.match(e.encolados[0].texto, /^\[Aviso automático de Trama\] Volvió el cupo: retomá desde tu resumen \/relevos\/a\.md y seguí con los workers que quedaron cortados \(pa --seguir --id /);
  assert.equal(c.de("a")!.fase, "retomado");
  pasar(86_400);
  assert.equal(e.encolados.length, 1, "una sola vez");
});

test("con el interruptor apagado no retoma, y prenderlo después arma el reloj", () => {
  const { e, c, pasar } = armar({ retomarSolo: false });
  c.alCierre(entrada());
  pasar(7200);
  assert.equal(e.encolados.length, 0);
  assert.equal(c.de("a")!.fase, "volvio");
  // Prendido ya pasada la hora: retoma en el acto.
  c.ponerRetomar("a", true);
  assert.equal(e.encolados.length, 1);
});

test("apagar el interruptor antes de la hora cancela el reloj", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada());
  c.ponerRetomar("a", false);
  pasar(7200);
  assert.equal(e.encolados.length, 0);
});

test("si la persona escribió en el chat después del cierre, no se retoma solo", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.duenoEscribio("a"); // antes del cierre: no cuenta
  c.alCierre(entrada());
  c.duenoEscribio("a");
  assert.equal(c.de("a")!.duenoEscribio, true);
  pasar(7200);
  assert.equal(e.encolados.length, 0);
});

test("sin hora de vuelta no se retoma solo", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada({ vuelve: null }));
  pasar(10 * 86_400);
  assert.equal(e.encolados.length, 0);
});

test("dos ventanas: se retoma cuando vuelve la última", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada());
  c.alCierre(entrada({ ventana: "7d", restante: 3, vuelve: T0 + 86_400 }));
  assert.equal(c.de("a")!.vuelve, T0 + 86_400);
  assert.equal(c.de("a")!.restante, 3);
  pasar(7200);
  assert.equal(e.encolados.length, 0);
  pasar(86_400);
  assert.equal(e.encolados.length, 1);
});

test("sobrevive a reabrir Trama: lo guardado vuelve y lo que ya pasó de hora se retoma al arrancar", () => {
  const antes = armar({ retomarSolo: true });
  antes.c.alCierre(entrada());
  antes.c.duenoEscribio("a");
  antes.c.parar();
  const json = antes.e.disco!;
  assert.match(json, /"estado": "cerrando"/);

  // Se reabre antes de la hora: el chat sigue ahí (ya cerrado: el turno terminó con la app) y no retoma porque la persona escribió.
  const despues = armar({ disco: json, retomarSolo: true });
  despues.c.arrancar();
  assert.equal(despues.c.de("a")!.fase, "cerrado");
  despues.pasar(7200);
  assert.equal(despues.e.encolados.length, 0);

  // Otro chat, sin escribir, con la PC apagada a la hora: al arrancar retoma igual.
  const limpio = armar({ retomarSolo: true });
  limpio.c.alCierre(entrada());
  limpio.c.parar();
  const tarde = armar({ disco: limpio.e.disco, retomarSolo: true });
  tarde.e.ahora = VUELVE + 5 * 3600;
  tarde.c.arrancar();
  assert.deepEqual(tarde.e.encolados.map((x) => x.sid), ["a"]);
  assert.equal(tarde.c.de("a")!.fase, "retomado");
  // Reabrir otra vez no lo repite.
  const otra = armar({ disco: tarde.e.disco });
  otra.e.ahora = tarde.e.ahora;
  otra.c.arrancar();
  assert.equal(otra.e.encolados.length, 0);
});

test("un archivo roto o de otra versión se ignora", () => {
  assert.deepEqual(armar({ disco: "{no" }).c.lista(), []);
  assert.deepEqual(armar({ disco: JSON.stringify({ version: 9, chats: [] }) }).c.lista(), []);
});

test("un cierre nuevo después de retomar empieza de cero", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada());
  pasar(3600 + MARGEN_RETOMAR_S);
  assert.equal(e.encolados.length, 1);
  c.alCierre(entrada({ vuelve: e.ahora + 3600, desde: e.ahora }));
  assert.equal(c.de("a")!.fase, "cerrando");
  pasar(3600 + MARGEN_RETOMAR_S);
  assert.equal(e.encolados.length, 2);
});

test("un reinicio antes de tiempo pasa la tarjeta a «Volvió el cupo» y avisa a la ventana", () => {
  const { e, c } = armar();
  c.alCierre(entrada());
  c.revisar();
  const vistas = e.vistas.length;
  c.alVolvio(entrada(), []);
  assert.equal(c.de("a")?.fase, "volvio");
  assert.equal(e.vistas.length, vistas + 1);
  assert.equal(e.vistas.at(-1)?.[0].fase, "volvio");
});

test("con el interruptor prendido, el reinicio antes de tiempo retoma sin esperar la hora vieja", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada());
  c.alVolvio(entrada(), []);
  pasar(MARGEN_RETOMAR_S);
  assert.deepEqual(e.encolados.map((x) => x.sid), ["a"]);
  assert.equal(c.de("a")?.fase, "retomado");
});

test("si la persona ya siguió escribiendo, al volver el cupo la tarjeta se va", () => {
  const { e, c } = armar();
  c.alCierre(entrada());
  c.duenoEscribio("a");
  c.alVolvio(entrada(), []);
  assert.equal(c.de("a"), null);
  assert.deepEqual(e.vistas.at(-1), []);
});

test("si otra ventana de la cuenta sigue baja, el chat sigue cerrado hasta esa", () => {
  const { c } = armar();
  const semana = entrada({ ventana: "7d", vuelve: VUELVE + 86_400, restante: 3 });
  c.alCierre(entrada());
  c.alCierre(semana);
  c.alVolvio(entrada(), [semana]);
  assert.equal(c.de("a")?.fase, "cerrando");
  assert.equal(c.de("a")?.vuelve, VUELVE + 86_400);
  assert.equal(c.de("a")?.restante, 3);
});

test("el cupo de otra suscripción o de otra cuenta no toca la tarjeta", () => {
  const { c } = armar();
  c.alCierre(entrada());
  c.alVolvio(entrada({ proveedor: "google", cuenta: "google" }), []);
  c.alVolvio(entrada({ cuenta: "otra" }), []);
  assert.equal(c.de("a")?.fase, "cerrando");
});

test("con el cupo ya vuelto, escribir en el chat saca la tarjeta", () => {
  const { e, c } = armar();
  c.alCierre(entrada());
  e.ahora = VUELVE + 1;
  assert.equal(c.de("a")?.fase, "volvio");
  c.duenoEscribio("a");
  assert.equal(c.de("a"), null);
  assert.deepEqual(e.vistas.at(-1), []);
});

test("al abrir Trama se va la tarjeta de un chat donde la persona ya siguió y el cupo volvió", () => {
  const a = armar();
  a.c.alCierre(entrada());
  a.c.duenoEscribio("a");
  const b = armar({ disco: a.e.disco });
  b.e.ahora = VUELVE + 1;
  b.c.arrancar();
  assert.equal(b.c.de("a"), null);
});

test("sin que la persona haya escrito, la tarjeta «Volvió el cupo» sigue al abrir Trama", () => {
  const a = armar();
  a.c.alCierre(entrada());
  const b = armar({ disco: a.e.disco });
  b.e.ahora = VUELVE + 1;
  b.c.arrancar();
  assert.equal(b.c.de("a")?.fase, "volvio");
});

test("el límite propio de Fable cierra sólo a los chats de Fable y no retiene a los otros cuando vuelve la semana general", () => {
  const { e, c } = armar({ trabajando: ["f", "s"], modelos: { f: "claude-fable-5-2", s: "claude-sonnet-5-5" } });
  assert.deepEqual(c.alCierre(entrada({ ventana: "7d", grupo: "fable" })), ["f"]);
  assert.deepEqual(e.avisos.map((a) => a.sid), ["f"]);
  assert.equal(c.de("s"), null, "Sonnet no se cierra porque se acabó Fable");
  // La semana general (sin grupo) cierra a los dos; al volver la de Fable, el de Sonnet no se toca y el de Fable sigue por la general.
  assert.deepEqual(c.alCierre(entrada({ ventana: "7d" })).sort(), ["f", "s"]);
  c.alVolvio(entrada({ ventana: "7d", grupo: "fable" }), [entrada({ ventana: "7d" })]);
  assert.ok(c.de("s") && c.de("f"));
});

test("al cambiar de Claude a Codex se borra el cierre y se cancela su reloj", () => {
  const { c, e, modelos, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada());
  modelos.a = "codex:gpt-6";
  c.revisar();
  assert.equal(c.de("a"), null);
  assert.deepEqual(e.vistas.at(-1), []);
  assert.deepEqual(JSON.parse(e.disco!).chats, []);
  assert.equal(e.relojes.size, 0);
  pasar(7200);
  assert.deepEqual(e.encolados, []);
});

test("un cierre nuevo no hereda la espera ni las opciones de otro proveedor o cuenta", () => {
  const casos = [
    { modelo: "codex:gpt-6", proveedor: "chatgpt", cuenta: "chatgpt" },
    { modelo: "claude-opus-5-5", proveedor: "claude", cuenta: "trabajo" },
  ] as const;
  for (const { modelo, proveedor, cuenta } of casos) {
    const { c, e, modelos, cuentas } = armar({ retomarSolo: true });
    c.alCierre(entrada({ ventana: "7d", restante: 1, vuelve: T0 + 86_400 }));
    c.duenoEscribio("a");
    c.ponerRetomar("a", false);
    modelos.a = modelo;
    cuentas.a = cuenta;
    c.alCierre(entrada({ proveedor, cuenta, desde: T0 + 1 }));
    const r = c.de("a")!;
    assert.deepEqual([r.proveedor, r.cuenta, r.vuelve, r.restante, r.desde], [proveedor, cuenta, VUELVE, 4, T0 + 1]);
    assert.equal(r.duenoEscribio, false);
    assert.equal(r.retomar, true);
    assert.equal(e.relojes.size, 1);
  }
});

test("al cambiar de familia se quita el límite propio y se conserva la ventana general que sigue aplicando", () => {
  for (const inverso of [false, true]) {
    const { c, modelos } = armar({ modelos: { a: "claude-fable-5-2" } });
    const propia = entrada({ ventana: "7d", grupo: "fable", restante: 1, vuelve: T0 + 86_400 });
    const general = entrada();
    for (const v of inverso ? [general, propia] : [propia, general]) c.alCierre(v);
    modelos.a = "claude-sonnet-5-5";
    c.revisar();
    const r = c.de("a")!;
    assert.deepEqual([r.ventana, r.vuelve, r.restante], ["5h", VUELVE, 4]);
  }
});

test("el reloj comprueba proveedor, cuenta y límite propio aunque no haya llegado una revisión", () => {
  const casos = [
    { modelo: "codex:gpt-6", cuenta: "claude" },
    { modelo: "claude-fable-5-2", cuenta: "trabajo" },
    { modelo: "claude-sonnet-5-5", cuenta: "claude" },
  ];
  for (const { modelo, cuenta } of casos) {
    const { c, e, modelos, cuentas, pasar } = armar({ modelos: { a: "claude-fable-5-2" }, retomarSolo: true });
    c.alCierre(entrada({ ventana: "7d", grupo: "fable" }));
    modelos.a = modelo;
    cuentas.a = cuenta;
    pasar(7200);
    assert.deepEqual(e.encolados, []);
    assert.equal(c.de("a"), null);
  }
});

test("al arrancar se descartan cierres incompatibles guardados antes de que venza el reloj", () => {
  const a = armar({ modelos: { a: "claude-fable-5-2" }, retomarSolo: true });
  a.c.alCierre(entrada({ ventana: "7d", grupo: "fable" }));
  for (const identidad of [
    { modelo: "codex:gpt-6" },
    { modelo: "claude-sonnet-5-5" },
    { modelo: "claude-fable-5-2", cuenta: "trabajo" },
  ]) {
    const b = armar({ disco: a.e.disco, modelos: {}, trabajando: [] });
    b.e.ahora = VUELVE + MARGEN_RETOMAR_S;
    b.c.arrancar(() => identidad);
    assert.equal(b.c.de("a"), null);
    assert.deepEqual(b.e.encolados, []);
    assert.equal(b.e.relojes.size, 0);
  }
});

test("sin modelo temporalmente se conserva el cierre y se espera a verificarlo para retomar", () => {
  const a = armar({ modelos: { a: "claude-fable-5-2" }, retomarSolo: true });
  a.c.alCierre(entrada({ ventana: "7d", grupo: "fable" }));
  const b = armar({ disco: a.e.disco, modelos: {}, trabajando: [], retomarSolo: true });
  b.c.arrancar();
  b.pasar(7200);
  b.c.revisar();
  assert.equal(b.c.de("a")?.fase, "volvio");
  assert.deepEqual(b.e.encolados, []);
  b.modelos.a = "claude-fable-5-2";
  b.c.revisar();
  assert.equal(b.e.encolados.length, 1);
});

test("la selección de Codex invalida una retomada en vuelo mientras el proceso todavía usa Claude", async () => {
  const { d, e, pasar } = armar({ retomarSolo: true });
  const consulta = Promise.withResolvers<{ modelo: string; cuenta: string }>();
  const c = crearCierreChats({ ...d, identidadAlRetomar: () => consulta.promise });
  c.alCierre(entrada());
  pasar(3600 + MARGEN_RETOMAR_S);
  c.revisarIdentidad("a", { modelo: "codex:gpt-6" });
  consulta.resolve({ modelo: "claude-opus-5-5", cuenta: "claude" });
  await consulta.promise;
  assert.equal(c.de("a"), null);
  assert.deepEqual(e.encolados, []);
});

test("el modelo guardado permite retomar un chat sin proceso al vencer su cupo", async () => {
  const a = armar({ retomarSolo: true });
  a.c.alCierre(entrada());
  const b = armar({ disco: a.e.disco, modelos: {}, trabajando: [], retomarSolo: true });
  const consulta = Promise.resolve({ modelo: "claude-opus-5-5", cuenta: "claude" });
  const c = crearCierreChats({ ...b.d, identidadAlRetomar: () => consulta });
  c.arrancar();
  b.pasar(3600 + MARGEN_RETOMAR_S);
  await consulta;
  assert.deepEqual(b.e.encolados.map((x) => x.sid), ["a"]);
  assert.equal(c.de("a")?.fase, "retomado");
});

// --- un turno que el límite rechazó, estuviera o no trabajando cuando saltó la señal

const AVISO = `${MARCA_AVISO_TRAMA} Terminaron los 37 workers que lanzaste:\n- «Ordenar la lista» (20261222-010203-4): terminó.`;
const rechazo = (pendientes: string[], vuelve: number | null = VUELVE) => ({ ventana: "5h", vuelve, pendientes });

test("líder ocioso + aviso + límite: se le vuelve a entregar una sola vez al renovarse", () => {
  const { e, c, pasar } = armar({ retomarSolo: true, trabajando: [] });
  assert.deepEqual(c.alCierre(entrada()), [], "la señal no lo tocó: estaba ocioso");
  c.alRechazo("a", rechazo([AVISO]));
  assert.deepEqual([c.de("a")?.fase, c.de("a")?.sinContestar, c.de("a")?.vuelve, c.de("a")?.restante], ["cerrado", true, VUELVE, 0]);
  pasar(3600 + MARGEN_RETOMAR_S - 1);
  assert.equal(e.encolados.length, 0);
  pasar(1);
  assert.deepEqual(e.encolados, [{ sid: "a", texto: textoPendiente([AVISO], null) }]);
  assert.ok(e.encolados[0].texto.includes(AVISO));
  assert.deepEqual(avisoDeTexto(e.encolados[0].texto), { tanda: false, falla: false, volvioCupo: true, trabajos: [] }, "en el chat no se repiten los workers");
  c.turnoBien("a");
  pasar(10 * 86_400);
  assert.equal(e.encolados.length, 1);
});

test("rechazado y la persona escribió antes de la hora: no se entrega", () => {
  const { e, c, pasar } = armar({ retomarSolo: true, trabajando: [] });
  c.alRechazo("a", rechazo([AVISO]));
  c.duenoEscribio("a");
  pasar(86_400);
  assert.equal(e.encolados.length, 0);
});

test("si lo que escribió la persona también rebotó, salen las dos cosas juntas y una vez", () => {
  const { e, c, pasar } = armar({ retomarSolo: true, trabajando: [] });
  c.alRechazo("a", rechazo([AVISO]));
  c.duenoEscribio("a");
  c.alRechazo("a", rechazo(["¿cómo va?"]));
  c.alRechazo("a", rechazo(["¿cómo va?"]));
  pasar(86_400);
  assert.deepEqual(e.encolados.map((x) => x.texto), [textoPendiente([AVISO, "¿cómo va?"], null)]);
});

test("Trama cerrada a la hora: el turno rechazado se entrega al abrir, y una sola vez", () => {
  const antes = armar({ retomarSolo: true, trabajando: [] });
  antes.c.alRechazo("a", rechazo([AVISO]));
  antes.c.parar();
  const tarde = armar({ disco: antes.e.disco, retomarSolo: true, trabajando: [] });
  tarde.e.ahora = VUELVE + 7 * 3600;
  tarde.c.arrancar();
  assert.deepEqual(tarde.e.encolados.map((x) => x.texto), [textoPendiente([AVISO], null)]);
  const otra = armar({ disco: tarde.e.disco, retomarSolo: true, trabajando: [] });
  otra.e.ahora = tarde.e.ahora;
  otra.c.arrancar();
  assert.equal(otra.e.encolados.length, 0);
});

test("«Retomar solo» apagado a mano: el turno rechazado no se entrega solo", () => {
  const { e, c, pasar } = armar({ retomarSolo: false, trabajando: [] });
  c.alRechazo("a", rechazo([AVISO]));
  pasar(86_400);
  assert.equal(e.encolados.length, 0);
  assert.equal(c.de("a")?.retomar, false);
});

test("si al retomar se vuelve a cortar espera la renovación siguiente; a la cuarta deja de insistir y avisa", () => {
  const { e, c, pasar } = armar({ retomarSolo: true, trabajando: [] });
  c.alRechazo("a", rechazo([AVISO]));
  for (let vez = 1; vez <= 3; vez++) {
    pasar(3600 + MARGEN_RETOMAR_S);
    assert.equal(e.encolados.length, vez);
    assert.equal(e.encolados.at(-1)!.texto, textoPendiente([AVISO], null), "no mete un reenvío adentro de otro");
    c.alRechazo("a", rechazo([e.encolados.at(-1)!.texto], e.ahora + 3600));
    assert.equal(e.encolados.length, vez, "no sale en el acto");
  }
  assert.deepEqual([e.agotados, c.de("a")?.agotado], [["a"], true]);
  c.alRechazo("a", rechazo(["otro aviso"], e.ahora + 3600));
  pasar(30 * 86_400);
  assert.deepEqual([e.encolados.length, e.agotados.length], [3, 1]);
  c.duenoEscribio("a");
  assert.equal(c.de("a"), null, "escribió: empieza de nuevo");
});

test("un turno bueno pone la cuenta en cero", () => {
  const { e, c, pasar } = armar({ retomarSolo: true, trabajando: [] });
  for (let i = 0; i < 5; i++) {
    c.alRechazo("a", rechazo([`pedido ${i}`], e.ahora + 3600));
    pasar(3600 + MARGEN_RETOMAR_S);
    c.turnoBien("a");
  }
  assert.deepEqual(e.encolados.map((x) => x.texto), [0, 1, 2, 3, 4].map((i) => textoPendiente([`pedido ${i}`], null)));
  assert.deepEqual(e.agotados, []);
});

test("cerraba ordenado y el límite lo cortó igual: retoma con lo pendiente y con su resumen", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada());
  c.alRechazo("a", rechazo(["seguí con la lista"]));
  pasar(3600 + MARGEN_RETOMAR_S);
  assert.deepEqual(e.encolados.map((x) => x.texto), [textoPendiente(["seguí con la lista"], "/relevos/a.md")]);
});

test("sin hora de vuelta, o en un chat de otra suscripción, un rechazo no deja nada", () => {
  const { e, c } = armar({ retomarSolo: true, trabajando: [] });
  c.alRechazo("a", rechazo([AVISO], null));
  c.alRechazo("b", rechazo([AVISO]));
  assert.deepEqual([c.lista(), e.disco], [[], null]);
});

test("un mensaje enorme va recortado: entero ya está más arriba en la conversación", () => {
  const { e, c, pasar } = armar({ retomarSolo: true, trabajando: [] });
  c.alRechazo("a", rechazo(["x".repeat(50_000)]));
  pasar(3600 + MARGEN_RETOMAR_S);
  assert.ok(e.encolados[0].texto.length < TOPE_PENDIENTE + 1000);
  assert.match(e.encolados[0].texto, /está entero más arriba/);
});

test("rechazoDeTurno: el evento manda sobre el texto; un error cualquiera y un /compact no cuentan", () => {
  const error = "You've hit your 5-hour limit · resets 8am (America/Argentina/Cordoba)";
  const base = { error, limite: true, visto: null, turno: [AVISO], horaSuelta: VUELVE, ahoraMs: T0 * 1000 };
  assert.deepEqual(rechazoDeTurno(base), { ventana: "5h", vuelve: VUELVE, pendientes: [AVISO] });
  assert.deepEqual(rechazoDeTurno({ ...base, visto: { ventana: "seven_day_opus", hasta: VUELVE + 9 } }), { ventana: "7d", grupo: "opus", vuelve: VUELVE + 9, pendientes: [AVISO] });
  assert.equal(rechazoDeTurno({ ...base, error: "API Error: 500", limite: false }), null);
  assert.equal(rechazoDeTurno({ ...base, turno: ["/compact"] }), null);
  // Lo que escribe Claude Code de verdad: el `result` con el campo, aunque un día cambie la frase.
  const fin = parsearLinea(JSON.stringify({ type: "result", is_error: true, api_error: "usage_limit_reached", api_error_status: 429, result: "Frase nueva" })).at(-1);
  assert.deepEqual(fin, { tipo: "fin", error: "Frase nueva", ttl: null, limite: true });
});

test("la máquina se suspende y despierta pasada la hora: el reloj no se queda durmiendo lo que faltaba al suspender", () => {
  const { e, c } = armar({ retomarSolo: true });
  c.alRechazo("a", { ventana: "5h", vuelve: VUELVE, pendientes: ["hola"] });
  const [[id, r]] = [...e.relojes];
  assert.ok(r.en - e.ahora <= 300, `el tramo es corto: ${r.en - e.ahora} s`);
  e.ahora = VUELVE + 8 * 3600; // ocho horas suspendida: al despertar corre lo que faltaba del tramo
  e.relojes.delete(id);
  r.fn();
  assert.equal(e.encolados.length, 1);
});

test("un Parar o un error 500 en un turno con el cupo rechazado no es un corte; un 429 sí", () => {
  const base = { limite: false, visto: { ventana: "five_hour", hasta: VUELVE }, turno: [AVISO], horaSuelta: null, ahoraMs: T0 * 1000 };
  for (const error of ["error_during_execution", "Request was aborted.", "API Error: 500 Internal server error", "API Error: 529 Overloaded", "Invalid API key · Please run /login"])
    assert.equal(rechazoDeTurno({ ...base, error }), null, error);
  assert.equal(rechazoDeTurno({ ...base, error: "API Error: 429 rate_limit_error" })?.vuelve, VUELVE);
});

test("con crédito extra (isUsingOverage) la ventana llena se avisa y no cuenta como corte", () => {
  const ev = (x: object) => parsearLinea(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: VUELVE, ...x } }));
  const [extra] = ev({ isUsingOverage: true });
  // El aviso sale igual (la línea del chat y la revisión del cierre lo necesitan justo cuando se gasta crédito): sólo no es un corte.
  assert.ok(extra?.tipo === "aviso" && extra.aviso.clase === "limite" && extra.aviso.rechazado && extra.aviso.extra);
  assert.equal(rechazoVisto(extra.aviso), null);
  const [corte] = ev({ isUsingOverage: false });
  assert.ok(corte?.tipo === "aviso");
  assert.deepEqual(rechazoVisto(corte.aviso), { ventana: "five_hour", hasta: VUELVE });
});

test("el «Volvió el cupo» encolado deja de valer si la persona escribe, apaga «Seguir solo», cierra el chat o el límite corta otra vez", () => {
  const casos: Record<string, (t: ReturnType<typeof armar>) => void> = {
    escribe: (t) => t.c.duenoEscribio("a"),
    apaga: (t) => t.c.ponerRetomar("a", false),
    cierra: (t) => t.c.olvidar("a"),
    "otro corte": (t) => t.c.alRechazo("a", { ventana: "5h", vuelve: VUELVE + 20_000, pendientes: [] }),
    "cambia de modelo": (t) => void (t.modelos.a = "gemini-4-hydrogen-xhigh"),
  };
  for (const [nombre, hacer] of Object.entries(casos)) {
    const t = armar({ retomarSolo: true });
    t.c.alRechazo("a", { ventana: "5h", vuelve: VUELVE, pendientes: ["hola"] });
    assert.equal(t.c.vale("a"), false, "antes de la hora no hay nada que mandar");
    t.pasar(3600 + MARGEN_RETOMAR_S);
    assert.equal(t.e.encolados.length, 1);
    assert.equal(t.c.vale("a"), true);
    t.c.turnoBien("a"); // el turno que lo tenía ocupado terminó bien: lo pendiente sigue sin contestar
    assert.equal(t.c.vale("a"), true);
    const otra = crearCierreChats(t.d); // reabrir Trama con el mensaje todavía en la cola
    assert.equal(otra.vale("a"), true);
    hacer(t);
    assert.equal(t.c.vale("a"), false, nombre);
  }
});

test("un chat que la persona cerró no se retoma a la hora", () => {
  const t = armar({ retomarSolo: true });
  t.c.alRechazo("a", { ventana: "5h", vuelve: VUELVE, pendientes: ["hola"] });
  t.c.olvidar("a");
  t.pasar(8 * 3600);
  assert.deepEqual([t.e.encolados.length, t.e.relojes.size, t.c.lista().length], [0, 0, 0]);
});

test("sin bucle: un corte semanal espera su día, y uno por crédito o por la cuenta no se reintenta", () => {
  const de = (error: string, x: Partial<Parameters<typeof rechazoDeTurno>[0]> = {}) => rechazoDeTurno({ error, limite: true, visto: null, turno: ["hola"], horaSuelta: null, ahoraMs: T0 * 1000, ...x });
  const semanal = armar({ retomarSolo: true, trabajando: [] });
  semanal.c.alRechazo("a", de("You've hit your weekly limit", { visto: { ventana: "seven_day", hasta: T0 + 4 * 86_400 } })!);
  for (let h = 0; h < 90; h++) semanal.pasar(3600);
  assert.equal(semanal.e.encolados.length, 0);
  for (let h = 0; h < 10; h++) semanal.pasar(3600);
  assert.equal(semanal.e.encolados.length, 1);
  const credito = armar({ retomarSolo: true, trabajando: [] });
  credito.c.alRechazo("a", de("You've hit your usage limit · out of usage credits")!);
  credito.pasar(6 * 3600);
  assert.deepEqual([credito.c.de("a"), credito.e.encolados.length], [null, 0]);
  for (const x of ["OAuth token has expired", "Credit balance is too low", "Invalid API key · Please run /login"]) assert.equal(de(x, { limite: false }), null, x);
});

test("el cupo volvió antes (un reset) y Trama no lo había marcado bajo: el chat cortado lo nota en su reloj y sigue una vez", () => {
  const { e, c, pasar } = armar({ retomarSolo: true, trabajando: [] });
  c.alRechazo("a", { ventana: "5h", vuelve: VUELVE, pendientes: ["hola"] });
  pasar(60);
  assert.equal(c.de("a")?.fase, "cerrado");
  e.volvio = true;
  pasar(60);
  assert.equal(c.de("a")?.fase, "volvio");
  pasar(MARGEN_RETOMAR_S);
  assert.equal(e.encolados.length, 1);
  for (let i = 0; i < 100; i++) pasar(60);
  assert.equal(e.encolados.length, 1);
});

test("volvió antes con «Seguir solo» apagado: la tarjeta lo dice y no manda nada; si la persona ya siguió, se va", () => {
  const { e, c, pasar } = armar({ trabajando: ["a"] });
  c.alRechazo("a", { ventana: "5h", vuelve: VUELVE, pendientes: ["hola"] });
  e.volvio = true;
  c.mirarVuelta();
  assert.equal(c.de("a")?.fase, "volvio");
  pasar(7200);
  assert.equal(e.encolados.length, 0);
  const otro = armar({ retomarSolo: true, trabajando: [] });
  otro.c.alRechazo("a", { ventana: "5h", vuelve: VUELVE, pendientes: ["hola"] });
  otro.c.duenoEscribio("a");
  otro.e.volvio = true;
  otro.c.mirarVuelta();
  assert.equal(otro.c.de("a"), null);
});

test("el mismo chat en dos Trama con el mismo estado: el «Volvió el cupo» lo manda una sola, y un corte nuevo vuelve a salir", () => {
  const tomas = new Map<string, "espera" | "hecha">();
  const una = armar({ retomarSolo: true, trabajando: [], tomas });
  una.c.alRechazo("a", { ventana: "5h", vuelve: VUELVE, pendientes: ["hola"] });
  const otra = armar({ disco: una.e.disco, retomarSolo: true, trabajando: [], tomas });
  otra.c.arrancar();
  const mandaron = () => una.e.encolados.length + otra.e.encolados.length;
  for (const t of [una, otra]) t.pasar(3600 + MARGEN_RETOMAR_S);
  assert.equal(mandaron(), 1);
  assert.deepEqual([una.c.de("a")?.fase, otra.c.de("a")?.fase], ["retomado", "retomado"]);
  una.c.alRechazo("a", { ventana: "5h", vuelve: una.e.ahora + 3600, pendientes: [] });
  una.pasar(3600 + MARGEN_RETOMAR_S);
  assert.equal(mandaron(), 2);
});

test("PC y laptop: el chat que corre en la otra máquina lo retoma la de allá, acá no se anota", () => {
  const { e, c, modelos, pasar } = armar({ retomarSolo: true, trabajando: ["laptop:a"], modelos: { "laptop:a": "claude-opus-5-6" } });
  assert.ok(modelos["laptop:a"]);
  assert.deepEqual(c.alCierre(entrada()), []);
  c.alRechazo("laptop:a", { ventana: "5h", vuelve: VUELVE, pendientes: ["hola"] });
  pasar(7200);
  assert.deepEqual([c.lista(), e.encolados], [[], []]);
});

// --- qué manda, y qué lo cancela

test("apagar «Retomar solo» en Ajustes frena a los que ya esperaban; el interruptor que tocó la persona en su chat gana", () => {
  const entra: Record<string, (t: ReturnType<typeof armar>) => void> = {
    cierre: (t) => void t.c.alCierre(entrada()),
    rechazo: (t) => t.c.alRechazo("a", rechazo(["hola"])),
  };
  for (const [nombre, entrar] of Object.entries(entra)) {
    const fabrica = armar({ retomarSolo: true });
    entrar(fabrica);
    fabrica.e.retomarSolo = false;
    fabrica.c.ajustesCambiaron();
    assert.equal(fabrica.c.de("a")?.retomar, false, "la tarjeta lo muestra apagado");
    fabrica.pasar(7200);
    assert.equal(fabrica.e.encolados.length, 0, nombre);
    // Prendido de nuevo, sigue lo que esperaba.
    fabrica.e.retomarSolo = true;
    fabrica.c.ajustesCambiaron();
    assert.equal(fabrica.e.encolados.length, 1, nombre);

    const aMano = armar({ retomarSolo: true });
    entrar(aMano);
    aMano.c.ponerRetomar("a", true);
    aMano.e.retomarSolo = false;
    const reabierta = armar({ disco: aMano.e.disco, retomarSolo: false });
    for (const t of [aMano, reabierta]) {
      t.c.arrancar();
      t.pasar(7200);
      assert.equal(t.e.encolados.length, 1, `${nombre}: prendido a mano en ese chat`);
    }
  }
});

test("apagado en Ajustes sin que nadie avise: se mira al retomar, y otra vez al salir de la cola", () => {
  const t = armar({ retomarSolo: true });
  t.c.alCierre(entrada());
  t.pasar(3600 + MARGEN_RETOMAR_S);
  assert.equal(t.c.vale("a"), true);
  t.e.retomarSolo = false;
  assert.equal(t.c.vale("a"), false, "ya en la cola");
  const otro = armar({ retomarSolo: true });
  otro.c.alCierre(entrada());
  otro.e.retomarSolo = false;
  otro.pasar(7200);
  assert.equal(otro.e.encolados.length, 0);
});

test("un chat cortado con «Retomar solo» apagado retoma si después se prende el ajuste (aMano se guarda explícito)", () => {
  const t = armar({ retomarSolo: false });
  t.c.alCierre(entrada());
  assert.equal(JSON.parse(t.e.disco!).chats[0].aMano, false);
  const b = armar({ disco: t.e.disco, retomarSolo: true });
  b.c.arrancar();
  b.pasar(7200);
  assert.equal(b.e.encolados.length, 1);
});

test("un registro de antes de aMano, apagado: no sigue solo aunque Ajustes diga que sí", () => {
  const t = armar({ retomarSolo: false });
  t.c.alCierre(entrada());
  const viejo = JSON.parse(t.e.disco!);
  delete viejo.chats[0].aMano;
  const b = armar({ disco: JSON.stringify(viejo), retomarSolo: true });
  b.c.arrancar();
  b.pasar(7200);
  assert.equal(b.e.encolados.length, 0);
});

test("el tope de veces seguidas rige también en el cierre ordenado: a la cuarta avisa y no sigue", () => {
  for (const rebota of [false, true]) {
    const { e, c, pasar } = armar({ retomarSolo: true });
    for (let ciclo = 0; ciclo < 4; ciclo++) {
      c.alCierre(entrada({ vuelve: e.ahora + 3600, desde: e.ahora }));
      if (rebota) c.alRechazo("a", rechazo(["seguí con la lista"], e.ahora + 3600));
      c.turnoBien("a"); // el turno del cierre: dejó su resumen y terminó bien
      pasar(3600 + MARGEN_RETOMAR_S);
    }
    assert.deepEqual([e.encolados.length, e.agotados, c.de("a")?.agotado], [MAX_RETOMAS, ["a"], true], `rebota: ${rebota}`);
    // La persona escribe: empieza de nuevo.
    c.duenoEscribio("a");
    c.alCierre(entrada({ vuelve: e.ahora + 3600, desde: e.ahora }));
    pasar(3600 + MARGEN_RETOMAR_S);
    assert.equal(e.encolados.length, MAX_RETOMAS + 1);
  }
});

test("si entre dos cierres el chat terminó un turno entero, no son seguidas", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  for (let i = 0; i < 5; i++) {
    c.alCierre(entrada({ vuelve: e.ahora + 3600, desde: e.ahora }));
    c.turnoBien("a");
    pasar(3600 + MARGEN_RETOMAR_S);
    c.turnoBien("a");
  }
  assert.deepEqual([e.encolados.length, e.agotados], [5, []]);
});

test("Parar un chat que cierra por cupo cancela la retomada, también la que ya está en la cola; el interruptor de la tarjeta la vuelve a pedir", () => {
  const t = armar({ retomarSolo: true });
  t.c.alCierre(entrada());
  t.c.paro("a");
  assert.equal(t.c.de("a")?.retomar, false);
  t.pasar(7200);
  assert.equal(t.e.encolados.length, 0);
  t.c.ponerRetomar("a", true);
  assert.equal(t.e.encolados.length, 1);
  assert.equal(t.c.vale("a"), true);
  t.c.paro("a");
  assert.equal(t.c.vale("a"), false);
});

test("Trama se cierra entre anotarlo y dejarlo en la cola: al abrir sale, una sola vez", () => {
  const tomas = new Map<string, "espera" | "hecha">();
  const antes = armar({ retomarSolo: true, tomas });
  antes.c.alCierre(entrada());
  antes.e.seCorta = true;
  antes.pasar(3600 + MARGEN_RETOMAR_S);
  assert.equal(antes.c.de("a")?.fase, "retomado");
  const abre = armar({ disco: antes.e.disco, retomarSolo: true, tomas });
  abre.e.ahora = antes.e.ahora + 5;
  abre.c.arrancar();
  assert.equal(abre.e.encolados.length, 0, "la otra puede estar terminando: se le da su plazo");
  abre.e.vencida = true;
  abre.pasar(60);
  assert.deepEqual([abre.e.encolados.length, abre.c.de("a")?.fase], [1, "retomado"]);
  for (let i = 0; i < 10; i++) abre.pasar(60);
  const otra = armar({ disco: abre.e.disco, retomarSolo: true, tomas });
  otra.e.vencida = true;
  otra.e.ahora = abre.e.ahora;
  otra.c.arrancar();
  otra.pasar(600);
  assert.deepEqual([abre.e.encolados.length, otra.e.encolados.length], [1, 0]);
});

test("Trama se cierra con el mensaje ya en la cola: lo que está en la cola vale y no se manda otro", () => {
  for (const caso of ["sin confirmar", "sin guardar el registro"]) {
    const tomas = new Map<string, "espera" | "hecha">();
    const antes = armar({ retomarSolo: true, tomas });
    antes.c.alCierre(entrada());
    const sinRetomar = antes.e.disco;
    antes.pasar(3600 + MARGEN_RETOMAR_S);
    if (caso === "sin confirmar") tomas.set(`a-${T0}`, "espera");
    const abre = armar({ disco: caso === "sin confirmar" ? antes.e.disco : sinRetomar, retomarSolo: true, tomas });
    abre.e.ahora = antes.e.ahora;
    abre.e.vencida = true;
    abre.c.yaEnCola("a"); // lo que hace nucleo.ts al leer la cola, antes de que salga nada
    assert.equal(abre.c.vale("a"), true, caso);
    abre.c.arrancar();
    abre.pasar(600);
    assert.deepEqual([abre.e.encolados.length, abre.c.de("a")?.fase, abre.c.vale("a")], [0, "retomado", true], caso);
  }
});

test("escribir después de Parar levanta el freno aunque la persona ya hubiera escrito antes", () => {
  const { e, c } = armar({ retomarSolo: true });
  c.alCierre(entrada({ vuelve: e.ahora + 3600, desde: e.ahora }));
  c.duenoEscribio("a");
  c.paro("a");
  c.duenoEscribio("a");
  assert.equal(JSON.parse(e.disco!).chats[0].parado, undefined);
});

test("un chat agotado que termina bien un turno con el cupo ya vuelto empieza de nuevo la cuenta", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  for (let ciclo = 0; ciclo < MAX_RETOMAS + 1; ciclo++) {
    c.alCierre(entrada({ vuelve: e.ahora + 3600, desde: e.ahora }));
    c.turnoBien("a");
    pasar(3600 + MARGEN_RETOMAR_S);
  }
  assert.equal(c.de("a")?.agotado, true);
  e.trabajando = [];
  c.revisar();
  c.turnoBien("a");
  assert.equal(c.de("a")?.agotado, undefined, "la cuenta de 3 se borra con el cupo ya vuelto");
  c.alCierre(entrada({ vuelve: e.ahora + 3600, desde: e.ahora }));
  pasar(3600 + MARGEN_RETOMAR_S);
  assert.equal(e.encolados.length, MAX_RETOMAS + 1, "una más, con la cuenta en cero");
});

test("un «Volvió el cupo» descartado porque se apagó Ajustes lo manda al volver a prenderlo", () => {
  const { e, c, pasar } = armar({ retomarSolo: true });
  c.alCierre(entrada());
  pasar(7200);
  assert.equal(e.encolados.length, 1);
  assert.equal(c.vale("a"), true);
  e.retomarSolo = false;
  assert.equal(c.vale("a"), false, "se descarta de la cola");
  e.retomarSolo = true;
  c.ajustesCambiaron();
  assert.equal(e.encolados.length, 2, "al volver a prenderlo sale");
});
