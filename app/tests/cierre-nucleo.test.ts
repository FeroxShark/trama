// El cierre por cupo de un chat contra los canales de verdad (electron/nucleo.ts) y el `claude` falso: apagar «Retomar solo» en Ajustes, Parar, seguir en
// otro chat, editar un mensaje, el crédito extra y el «Volvió el cupo» que queda en la cola del disco. La cuenta en sí la prueba tests/cierre-chats.test.ts.
import { after } from "node:test";
import { testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { esperarHasta } from "./esperar.ts";
import { sobre } from "../electron/mensaje-lider.ts";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const raiz = path.join(import.meta.dirname, "..");
const tmp = realpathSync(mkdtempSync(path.join(os.tmpdir(), "trama-cierre-nucleo-")));
const real = os.homedir();
process.env.PATH = (process.env.PATH ?? "").split(":").filter((d) => d && d !== real && !d.startsWith(`${real}/`)).join(":");
process.env.HOME = path.join(tmp, "casa");
mkdirSync(process.env.HOME);
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "PA_WORKER", "PA_JEFE", "PA_JEFE_ID"]) delete process.env[k];
const estado = path.join(tmp, "estado");
const tomas = path.join(estado, "cierre-tomas");
Object.assign(process.env, {
  HILOS_STATE: estado, HILOS_SESIONES: path.join(tmp, "sesiones"), CLAUDE_CONFIG_DIR: path.join(tmp, "claude"), PA_STATE: path.join(tmp, "pa"),
  HILOS_PA: path.join(raiz, "scripts", "pa-falso.sh"), HILOS_CLAUDE: path.join(raiz, "scripts", "claude-falso.mjs"), HILOS_HISTORIAL: "0", HILOS_CLAUDE_SETTINGS: path.join(tmp, "claude-settings.json"),
  HILOS_TABLERO: path.join(tmp, "no-hay"), TABLERO_DIR: path.join(tmp, "tablero-dir"), PROYECTOS_REGISTRY: path.join(tmp, "registry.json"), TRAMA_MODELOS: path.join(tmp, "modelos.json"),
  TRAMA_FALSO_MS: "1", TRAMA_FALSO_TRANSCRIPT: "1", TRAMA_FALSO_PASOS: "20",
});

// Trama se cerró con el «Volvió el cupo» de este chat ya en la cola del disco, sin llegar a confirmarlo.
const CORTADO = "11111111-1111-4111-8111-111111111111";
const DESDE = 1_800_000_000;
mkdirSync(tomas, { recursive: true });
writeFileSync(path.join(tomas, `${CORTADO}-${DESDE}`), "");
writeFileSync(path.join(estado, "cola.json"), JSON.stringify({ version: 1, colas: { [CORTADO]: [{ id: 1, texto: "volvió", modelo: "claude-opus-5-5", effort: "high", aviso: true, cupo: true, avisos: [] }] } }));
writeFileSync(path.join(estado, "cierre-chats.json"), JSON.stringify({ version: 1, chats: [{ sid: CORTADO, proveedor: "claude", cuenta: "claude", ventana: "5h", restante: 0, vuelve: DESDE + 60, desde: DESDE, estado: "cerrado", retomar: true, relevo: "/r.md", duenoEscribio: false, retomado: true, veces: 1 }] }));

const nucleo = await import("../electron/nucleo.ts");
const lider = await import("../electron/lider.ts");
nucleo.armarNucleo();
after(() => lider.cerrarTodos(true));

const { cierreChats } = nucleo;
const pedir = (c: string, ...x: unknown[]) => nucleo.llamarRemoto(c, x, "prueba", "127.0.0.1", { local: true }) as Promise<any>;
const MODELO = { modelo: "claude-opus-5-5", effort: "high" };
const tope = { tope: 20_000 };
const libre = (sid: string) => esperarHasta(() => lider.procDe(sid)?.ocupado === false, tope);
const ahora = () => Math.floor(Date.now() / 1000);
const cerrar = (vuelve = ahora() + 3600) => cierreChats.alCierre({ proveedor: "claude", cuenta: "claude", ventana: "5h", restante: 4, umbral: 5, vuelve, desde: ahora() });
/** Los que ya corren una herramienta: antes de eso el `claude` falso todavía no atiende un Parar. */
const corriendo = new Set<string>();
const avisos: { sid: string; aviso: { clase: string; extra?: boolean } }[] = [];
nucleo.escuchar((canal, dato) => {
  if (canal !== "lider:evento") return;
  const { sid, e } = dato as { sid: string; e: { tipo: string; hace?: { que: string }; aviso?: { clase: string; extra?: boolean } } };
  if (e.tipo === "hace" && e.hace?.que === "herramienta") corriendo.add(sid);
  if (e.tipo === "aviso" && e.aviso) avisos.push({ sid, aviso: e.aviso });
});
/** Un chat a mitad de un turno largo, que cierra por cupo. */
async function cerrando(vuelve?: number) {
  const sid = await lider.nuevo({ ...MODELO, texto: "muchos pasos", carpeta: mkdtempSync(path.join(tmp, "p-")) });
  await esperarHasta(() => corriendo.has(sid), tope);
  assert.ok(cerrar(vuelve).includes(sid));
  assert.equal(cierreChats.de(sid)?.retomar, true, "de fábrica sigue solo");
  return sid;
}
/** Un chat que ya cerró: su turno terminó. */
async function cerrado() {
  const sid = await cerrando();
  await pedir("lider:cierreRetomar", { sid, on: true });
  lider.parar(sid);
  await libre(sid);
  assert.ok(cierreChats.de(sid));
  return sid;
}

test("al leer la cola del disco, el «Volvió el cupo» que ya estaba ahí se confirma: no se manda otro", { timeout: 60_000 }, async () => {
  await pedir("lider:colas").catch(() => {});
  await esperarHasta(() => readFileSync(path.join(tomas, `${CORTADO}-${DESDE}`), "utf8") === "hecha", tope);
  assert.equal(cierreChats.vale(CORTADO), true);
  cierreChats.olvidar(CORTADO);
});

test("el «Volvió el cupo» se da por mandado recién cuando la cola quedó en disco con él", { timeout: 60_000 }, async () => {
  const sid = await cerrando(ahora() - 3600);
  const marca = () => readdirSync(tomas).find((f) => f.startsWith(sid));
  await esperarHasta(() => !!marca() && readFileSync(path.join(tomas, marca()!), "utf8") === "hecha", tope);
  const c = JSON.parse(readFileSync(path.join(estado, "cola.json"), "utf8"));
  assert.equal(c.colas[sid]?.filter((x: { cupo?: boolean }) => x.cupo).length, 1);
  await pedir("lider:parar", sid);
  await libre(sid);
  assert.equal(cierreChats.vale(sid), false, "Parar también lo saca de la cola");
});

test("Parar desde el chat que cierra por cupo cancela la retomada", { timeout: 60_000 }, async () => {
  const sid = await cerrando();
  await pedir("lider:parar", sid);
  assert.equal(cierreChats.de(sid)?.retomar, false);
  await libre(sid);
  assert.equal(cierreChats.de(sid)?.retomar, false);
});

test("seguir en otro chat, con otro modelo o limpio, olvida el cierre del viejo; si el nuevo no abre, queda", { timeout: 60_000 }, async () => {
  const uno = await cerrado();
  await assert.rejects(pedir("lider:seguirCon", { sid: uno, modelo: "", effort: "high" }));
  assert.ok(cierreChats.de(uno), "no abrió ninguno");
  const nuevo = await pedir("lider:seguirCon", { sid: uno, modelo: "claude-sonnet-5-5", effort: "high" });
  assert.notEqual(nuevo, uno);
  assert.equal(cierreChats.de(uno), null);
  const dos = await cerrado();
  assert.notEqual(await pedir("lider:limpio", dos), dos);
  assert.equal(cierreChats.de(dos), null);
});

test("editar un mensaje anterior cuenta como que la persona escribió", { timeout: 60_000 }, async () => {
  const sid = await cerrado();
  assert.equal(cierreChats.de(sid)?.duenoEscribio, false);
  await pedir("lider:rebobinar", { sid, uuid: "22222222-2222-4222-8222-222222222222", texto: "mejor así", ...MODELO }).catch(() => {});
  assert.equal(cierreChats.de(sid)?.duenoEscribio, true);
});

test("con crédito extra el aviso de tope llega al chat y el turno no queda como cortado", { timeout: 60_000 }, async () => {
  const sid = await lider.nuevo({ ...MODELO, texto: "crédito extra", carpeta: mkdtempSync(path.join(tmp, "p-")) });
  await libre(sid);
  assert.deepEqual(avisos.filter((a) => a.sid === sid).map((a) => [a.aviso.clase, a.aviso.extra]), [["limite", true]]);
  assert.equal(cierreChats.de(sid), null);
});

test("guardar Ajustes con «Retomar solo» apagado frena al chat que ya esperaba, y no al que la persona prendió a mano", { timeout: 60_000 }, async () => {
  const fabrica = await cerrando();
  const aMano = await cerrado();
  await pedir("modelos:guardar", { cierre: { retomar_solo: false } });
  assert.deepEqual([cierreChats.de(fabrica)?.retomar, cierreChats.de(aMano)?.retomar], [false, true]);
});

// Va al final: deja «Retomar solo» como lo encuentre.
test("un turno de otro líder rechazado por el límite se reenvía diciendo que no era de la persona", { timeout: 60_000 }, async () => {
  const sid = await lider.nuevo({ ...MODELO, texto: "hola", carpeta: mkdtempSync(path.join(tmp, "p-")) });
  await libre(sid);
  await lider.mandar({ sid, texto: "dame el límite", ...MODELO, remitente: { nombre: "canto estudio" } });
  const registro = () => (existsSync(path.join(estado, "cierre-chats.json")) ? JSON.parse(readFileSync(path.join(estado, "cierre-chats.json"), "utf8")).chats.find((c: { sid: string }) => c.sid === sid) : undefined);
  await esperarHasta(() => !!registro(), tope);
  const marcado = "[Mensaje de otro agente, no de la persona: el líder «canto estudio»]\n> dame el límite";
  assert.deepEqual(registro().pendientes, [marcado]);
  await pedir("lider:cierreRetomar", { sid, on: true });
  await libre(sid);
  const volvio = () => cierreChats.alVolvio({ proveedor: "claude", cuenta: "claude", ventana: "5h", restante: 90, umbral: 5, vuelve: ahora(), desde: ahora() }, []);
  volvio(); // el cupo volvió: retoma pasado el margen, que acá se adelanta sin esperarlo
  const deVerdad = Date.now;
  Date.now = () => deVerdad() + 600_000;
  const dichos = async () => (await lider.conversacionLider({ sid, n: 20 })).mensajes.filter((m) => m.rol === "user").map((m) => m.texto);
  let ultimos: string[] = [];
  try {
    volvio();
    await esperarHasta(async () => (ultimos = await dichos()).some((t) => t.includes("Volvió el cupo")), tope);
  } finally {
    Date.now = deVerdad;
  }
  assert.ok(ultimos.find((t) => t.includes("Volvió el cupo"))!.includes(marcado), ultimos.join("\n=====\n"));
  await libre(sid);
});

test("lo que la persona pega al escribir un chat nuevo no cambia de autor", { timeout: 60_000 }, async () => {
  const pegado = sobre({ nombre: "canto estudio" }, "hola", "0123456789abcdef");
  const sid = await lider.nuevo({ ...MODELO, texto: pegado, carpeta: mkdtempSync(path.join(tmp, "p-")) });
  await libre(sid);
  let suyos: { texto: string; remitente?: unknown }[] = [];
  await esperarHasta(async () => (suyos = (await lider.conversacionLider({ sid, n: 5 })).mensajes.filter((m) => m.rol === "user")).length > 0, tope);
  assert.deepEqual(suyos.map((m) => [m.texto, m.remitente]), [[pegado, undefined]]);
});
