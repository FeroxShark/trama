// Lo que espera sudo, junto (electron/sudo-espera.ts) y su tanda (src/hilo/sudo-tanda.ts). Punta a punta con el núcleo de verdad y el panel
// prendido en una carpeta temporal: el tope de contraseñas malas es uno solo entre el panel y actualizar desde el celular, y tres pedidos
// de dos líderes salen de corrido con la contraseña escrita una vez. sudo, unix_chkpwd, ssh y el CLI del tablero son de mentira.
import { after, test } from "node:test";
import { testPosix } from "./plataforma.ts";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { comandosDePrueba, crearSudoEspera, deSsh, esperaDelTablero, type EsperaTablero, type ListaEspera } from "../electron/sudo-espera.ts";
import { crearClavePc } from "../electron/clave-pc.ts";
import type { PedidoSudoVista } from "../electron/sudo-pedidos.ts";
import { crearTanda, OLVIDO_MS, type PasoTanda } from "../src/hilo/sudo-tanda.ts";
import { enPausa, errorDeRespuestaSudo, llaveLeido, nombreMaquina, normalizarEspera, PAUSA_MS, pausaDe, textoDeErrorSudo, trasDestrabar } from "../src/hilo/sudo-logica.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith(".") && spec.endsWith(".js") && ctx.parentURL?.includes("/electron/")) {
      const ts = path.join(path.dirname(fileURLToPath(ctx.parentURL)), spec.slice(0, -3) + ".ts");
      if (existsSync(ts)) return next(spec.slice(0, -3) + ".ts", ctx);
    }
    return next(spec, ctx);
  },
});

const tmp = carpetaTemporal("trama-sudo-espera-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const casa = path.join(tmp, "casa");
mkdirSync(casa, { recursive: true });
const VISTA = path.join(tmp, "vista.json");
const BUENA = "clave-buena-XYZ";
const visto = path.join(tmp, "visto");
writeFileSync(visto, "");
const guion = (nombre: string, cuerpo: string) => {
  const f = path.join(tmp, nombre);
  writeFileSync(f, `#!/bin/sh\necho "${nombre} $* | $(env | tr '\\n' ' ')" >> '${visto}'\n${cuerpo}\n`);
  chmodSync(f, 0o755);
  return f;
};
Object.assign(process.env, {
  HOME: casa, USERPROFILE: casa, LOCALAPPDATA: path.join(casa, "AppData", "Local"), HILOS_STATE: path.join(tmp, "estado"), HILOS_SESIONES: path.join(tmp, "s"),
  CLAUDE_CONFIG_DIR: path.join(tmp, "c"), PA_STATE: path.join(tmp, "pa"), HILOS_HISTORIAL: "0", HILOS_PRUEBA: "1", TABLERO_VISTA: VISTA, TABLERO_DIR: path.join(tmp, "tablero"),
  HILOS_TABLERO: guion("tablero", "exit 0"),
});
for (const k of ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME"]) delete process.env[k];

// Un sudo que comprueba la contraseña y después corre lo que sigue a `--`; con una mala deja la marca que en la PC real serían dos fallos.
const sudo = guion("sudo", `case "$*" in *-n*) echo 'sudo: a password is required' >&2; exit 1;; esac
read -r c; [ "$c" = '${BUENA}' ] || { echo MALA-EN-SUDO >> '${visto}'; echo 'Sorry, try again.' >&2; exit 1; }
while [ $# -gt 0 ] && [ "$1" != "--" ]; do shift; done
[ $# -gt 0 ] || exit 0
shift; for ultimo; do :; done; echo "corrió: $ultimo"`);
const chkpwd = guion("chkpwd", `c=$(tr -d '\\0'); [ "$c" = '${BUENA}' ] && exit 0; exit 7`);
/** Otra máquina: cada orden llega entera como último argumento. */
const ssh = guion("ssh", `for o; do :; done
case "$o" in *unix_chkpwd*) c=$(tr -d '\\0'); [ "$c" = '${BUENA}' ] && exit 0; exit 7;; *" -n "*) exit 1;; esac
read -r c; [ "$c" = '${BUENA}' ] || { echo MALA-EN-SUDO >> '${visto}'; exit 1; }; echo allá`);

const nucleo = await import("../electron/nucleo.ts");
const { archivoMaquinasSudo } = await import("../electron/sudo-habilitado.ts");
const { esperarHasta } = await import("./esperar.ts");
nucleo.armarNucleo();

const lineas = () => readFileSync(visto, "utf8").trim().split("\n").filter(Boolean);
const deSudo = () => lineas().filter((l) => /^sudo .*-S/.test(l));
let n = 0;
/** El panel prendido en la carpeta temporal, con los programas de mentira y el contador en cero. */
function prender(maquinas: object = { local: {} }) {
  mkdirSync(path.dirname(archivoMaquinasSudo()), { recursive: true });
  writeFileSync(archivoMaquinasSudo(), JSON.stringify(maquinas));
  writeFileSync(visto, "");
  nucleo.ponerSudoPedidos(null, { plataforma: () => "linux", bins: { sudo, ssh } });
  nucleo.ponerClavePc(crearClavePc({ archivo: path.join(tmp, `clave-${++n}.json`), sudo, chkpwd, usuario: "ana", topeMs: 10_000 }));
}
function apagar() {
  nucleo.ponerSudoPedidos(null);
  nucleo.ponerClavePc(null);
  cuantos = 0;
  if (existsSync(archivoMaquinasSudo())) rmSync(archivoMaquinasSudo());
  if (existsSync(VISTA)) rmSync(VISTA);
}
const celular = <T,>(canal: string, ...args: unknown[]) => nucleo.llamarRemoto(canal, args, "cel", "100.64.0.9", { tailnet: true }) as Promise<T>;
const espera = () => celular<ListaEspera<PedidoSudoVista>>("sudo:espera");
/** Un líder pide: la promesa va envuelta, que esperar a que el pedido entre no espere también a que lo resuelvan. */
async function pedirSuelto(lider: string, comando: string, maquina = "local") {
  const antes = cuantos;
  const fin = nucleo.llamarLocal("sudo:pedir", [{ lider, comando, motivo: `para ${comando}`, maquina }], "mcp", "pa");
  await esperarHasta(() => cuantos === antes + 1);
  return { fin };
}
/** Cuántos pedidos hay, según el último `sudo:cambio`. */
let cuantos = 0;
nucleo.escuchar((canal, x) => void (canal === "sudo:cambio" && (cuantos = (x as unknown[]).length)));
const item = (id: number, prueba: string, mas: object = {}) => ({ id, columna: "espera-dueno", titulo: `Item ${id}`, proyecto: "atlas", origen: "pa", prueba, tipo: "prueba", ...mas });
const ponerVista = (...items: object[]) => writeFileSync(VISTA, JSON.stringify({ version: 1, columnas: { "espera-dueno": items } }));

testPosix("dos contraseñas malas en total entre las dos puertas: la tercera se frena antes de llamar a sudo y dice cuánto falta", async (t) => {
  prender();
  t.after(apagar);
  await pedirSuelto("lider-a", "true");
  const id = (await espera()).pedidos[0]!.id;

  // Una por la puerta de actualizar desde el celular y otra por la del panel.
  const uno = await celular<{ ok: boolean; falta?: string }>("trama:actualizar", "ahora", "mala-uno-XYZ");
  assert.equal(uno.ok, false);
  assert.deepEqual(await celular("sudo:aprobar", id, "true", "mala-dos-XYZ"), { error: "clave_incorrecta", quedan: 0, minutos: 15 });

  const antes = lineas().length;
  const tercera = await celular("sudo:aprobar", id, "true", BUENA);
  assert.deepEqual(tercera, { error: "clave_tope", minutos: 15 });
  assert.deepEqual(textoDeErrorSudo(errorDeRespuestaSudo(tercera)!, "local"), { k: "sudo.claveTope", v: { min: 15 } });
  assert.match(((await celular("trama:actualizar", "ahora", BUENA)) as { error: string }).error, /claveTope.*"min":15/, "la otra puerta también");
  assert.equal(lineas().length, antes, "frenado no se corre ningún programa");
  assert.deepEqual(deSudo(), [], "ninguna mala llegó a sudo -S");
  assert.ok(!lineas().includes("MALA-EN-SUDO"));
  const lista = await espera();
  assert.equal(lista.frenado, 15);
  assert.equal(lista.pedidos.length, 1, "el pedido sigue esperando");
  await celular("sudo:rechazar", id);
});

testPosix("sudo no acepta la contraseña del usuario: se frena todo al primer rechazo, en las dos puertas, y se destraba a mano", async (t) => {
  prender();
  t.after(apagar);
  const rechaza = guion("sudo-rechaza", `case "$*" in *-n*) echo 'sudo: a password is required' >&2; exit 1;; esac\nread -r _; exit 1`);
  const archivo = path.join(tmp, "clave-trabada.json");
  nucleo.ponerClavePc(crearClavePc({ archivo, sudo: rechaza, chkpwd, usuario: "ana", topeMs: 10_000 }));
  await pedirSuelto("lider-a", "true");
  const id = (await espera()).pedidos[0]!.id;
  const primera = await celular("sudo:aprobar", id, "true", BUENA);
  assert.deepEqual(primera, { error: "clave_trabada" });
  assert.equal(textoDeErrorSudo(errorDeRespuestaSudo(primera)!, "local")!.k, "sudo.claveTrabada");
  const aSudo = () => lineas().filter((l) => /^sudo-rechaza .*-S/.test(l)).length;
  for (let i = 0; i < 3; i++) assert.deepEqual(await celular("sudo:aprobar", id, "true", BUENA), { error: "clave_trabada" });
  assert.match(((await celular("trama:actualizar", "ahora", BUENA)) as { error: string }).error, /claveTrabada/);
  assert.deepEqual([aSudo(), (await espera()).trabado, normalizarEspera(await espera())!.trabado], [1, true, true]);
  const h = await celular<{ trabado: boolean; registros: { estado: string }[] }>("sudo:historial");
  assert.deepEqual([h.trabado, h.registros[0]!.estado], [true, "clave_rechazada"]);

  await assert.rejects(nucleo.llamarLocal("sudo:destrabar", [], "mcp", "pa"), /sólo de la ventana/);
  await assert.rejects(nucleo.llamarRemoto("sudo:destrabar", [], "web", "127.0.0.1", { local: true }), /origen no autorizado/);
  assert.equal((await espera()).trabado, true);
  const r = await celular("sudo:destrabar");
  assert.deepEqual(r, { ok: true, minutos: 15 });
  assert.deepEqual(trasDestrabar(r), { claveIncorrecta: false, detalle: null, clave: "tope", minutos: 15 });
  assert.deepEqual(await celular("sudo:aprobar", id, "true", BUENA), { error: "clave_tope", minutos: 15 });
  assert.deepEqual([aSudo(), (await espera()).trabado], [1, false]);
  await celular("sudo:rechazar", id);
});

testPosix("sudo acepta la contraseña al comprobarla y la rechaza al correr: también se traba, y no se prueban dos a la vez", async (t) => {
  prender();
  t.after(apagar);
  const alCorrer = guion("sudo-al-correr", `case "$*" in *-n*) exit 1;; *" -v"*) read -r _; exit 0;; esac\nread -r _; while [ ! -e '${path.join(tmp, "contesta")}' ]; do sleep 0.02; done; exit 1`);
  nucleo.ponerSudoPedidos(null, { plataforma: () => "linux", bins: { sudo: alCorrer, ssh } });
  nucleo.ponerClavePc(crearClavePc({ archivo: path.join(tmp, "clave-al-correr.json"), sudo: alCorrer, chkpwd, usuario: "ana", topeMs: 10_000 }));
  await pedirSuelto("lider-a", "uno");
  await pedirSuelto("lider-b", "dos");
  const [a, b] = (await espera()).pedidos;
  const corridas = () => lineas().filter((l) => /^sudo-al-correr .*-S.* -- /.test(l)).length;
  const fin = celular("sudo:aprobar", a!.id, "uno", BUENA);
  await esperarHasta(() => corridas() === 1);
  assert.deepEqual(await celular("sudo:aprobar", b!.id, "dos", BUENA), { error: "clave_en-curso" }, "hasta que sudo acepte la primera");
  writeFileSync(path.join(tmp, "contesta"), "");
  assert.deepEqual(await fin, { error: "clave_trabada" });
  assert.deepEqual(await celular("sudo:aprobar", b!.id, "dos", BUENA), { error: "clave_trabada" });
  assert.equal(corridas(), 1);
  for (const p of [a!, b!]) await celular("sudo:rechazar", p.id);
});

testPosix("tres pedidos de dos líderes salen de corrido, en orden, con la contraseña escrita una vez; después se olvida", async (t) => {
  prender();
  t.after(apagar);
  const fines = [await pedirSuelto("lider-a", "uno"), await pedirSuelto("lider-b", "dos"), await pedirSuelto("lider-a", "tres")];
  const { pedidos } = await espera();
  assert.deepEqual(pedidos.map((p) => [p.lider, p.comando]), [["lider-a", "uno"], ["lider-b", "dos"], ["lider-a", "tres"]]);

  let campo = BUENA; // la persona la escribió una vez
  let olvidos = 0;
  let pasos: ReadonlyMap<string, PasoTanda> = new Map();
  const eventos: unknown[] = [];
  const soltar = nucleo.escuchar((_c, x) => void eventos.push(x));
  t.after(soltar);
  const tanda = crearTanda({ clave: () => campo, olvidar: () => ((campo = ""), olvidos++), quedan: (libre) => pedidos.some((p) => libre(p.id)), alCambiar: (p) => (pasos = p) });
  for (const p of pedidos) assert.equal(tanda.aprobar(p.id, p.maquina, (c) => celular("sudo:aprobar", p.id, p.comando, c)), true);
  // Primero lo que recibe cada líder: son varios procesos por pedido, y con la máquina cargada tardan lo que tarden.
  assert.deepEqual((await Promise.all(fines.map((f) => f.fin))).map((r) => (r as { estado: string }).estado), ["ejecutado", "ejecutado", "ejecutado"]);
  await esperarHasta(() => !tanda.ocupada());
  assert.deepEqual([...pasos.values()].map((p) => (p.paso === "corrio" ? [p.codigo, p.salida] : p)), [[0, "corrió: uno\n"], [0, "corrió: dos\n"], [0, "corrió: tres\n"]]);
  assert.equal(olvidos, 1, "al mandar el último");
  assert.equal(campo, "");
  assert.equal(tanda.aprobar("otro", "local", async () => assert.fail("sin contraseña no corre")), false);
  assert.doesNotMatch(lineas().join("\n") + JSON.stringify(eventos), /XYZ/, "ni en argumentos, ni en el entorno, ni en los eventos");
});

test("una contraseña mala corta la tanda: lo que seguía vuelve a esperar y el campo queda vacío", async () => {
  let campo = "mala";
  let mala: unknown = null;
  let pasos: ReadonlyMap<string, PasoTanda> = new Map();
  const corridos: string[] = [];
  const tanda = crearTanda({ clave: () => campo, olvidar: () => (campo = ""), quedan: () => true, alCambiar: (p, m) => ((pasos = p), (mala = m)) });
  for (const id of ["a", "b", "c"]) tanda.aprobar(id, "servidor", async () => (corridos.push(id), { error: "clave_incorrecta", quedan: 1, minutos: 15 }));
  await esperarHasta(() => !tanda.ocupada());
  assert.deepEqual(corridos, ["a"], "una sola contraseña mala, no tres");
  assert.equal(pasos.size, 0);
  assert.equal(campo, "");
  assert.deepEqual(mala, { error: { claveIncorrecta: true, detalle: null, quedan: 1, minutos: 15 }, maquina: "servidor" });
});

test("la contraseña se vacía al mandar el último, sin esperar a que termine; con algo por decidir, queda", async () => {
  let campo = BUENA;
  const terminar: (() => void)[] = [];
  const mandadas: string[] = [];
  const correr = (clave: string) => (mandadas.push(clave), new Promise((r) => terminar.push(() => r({ estado: "ejecutado", codigo: 0, salida: "" }))));
  const tanda = crearTanda({ clave: () => campo, olvidar: () => (campo = ""), quedan: (libre) => ["a", "b", "c"].some(libre), alCambiar: () => {} });
  tanda.aprobar("a", "local", correr);
  assert.equal(campo, BUENA, "quedan dos por decidir");
  tanda.aprobar("b", "local", correr);
  tanda.aprobar("c", "local", correr);
  assert.equal(campo, BUENA, "quedan dos en la cola");
  terminar[0]!();
  await esperarHasta(() => mandadas.length === 2);
  assert.equal(campo, BUENA);
  terminar[1]!();
  await esperarHasta(() => mandadas.length === 3);
  assert.equal(campo, "", "el último sigue corriendo y ya no está escrita");
  terminar[2]!();
  await esperarHasta(() => !tanda.ocupada());
  assert.deepEqual(mandadas, [BUENA, BUENA, BUENA]);
});

test("a los 3 minutos la contraseña se vacía aunque haya un comando corriendo, y lo que seguía no se manda vacío", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let campo = "";
  let pasos: ReadonlyMap<string, PasoTanda> = new Map();
  let vencida = false;
  let terminar = () => {};
  const mandadas: string[] = [];
  const correr = (clave: string) => (mandadas.push(clave), new Promise((r) => (terminar = () => r({ estado: "ejecutado", codigo: 0, salida: "" }))));
  const tanda = crearTanda({ clave: () => campo, olvidar: () => (campo = ""), quedan: () => true, alCambiar: (p, _m, v) => ((pasos = p), (vencida = v)) });
  campo = BUENA;
  tanda.escribio();
  t.mock.timers.tick(OLVIDO_MS - 1000);
  tanda.aprobar("a", "local", correr);
  tanda.aprobar("b", "local", correr);
  assert.equal(campo, BUENA);
  t.mock.timers.tick(1100);
  assert.equal(campo, "", "corre «a» y se vació igual");
  assert.ok(vencida);
  assert.deepEqual([...pasos], [["a", { paso: "corriendo" }]], "«b» vuelve a esperar");
  terminar();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  assert.deepEqual([mandadas, tanda.ocupada()], [[BUENA], false]);

  // El teléfono bloqueado frena los relojes: al volver se mira la hora.
  campo = BUENA;
  tanda.escribio();
  assert.equal(vencida, false);
  t.mock.timers.setTime(Date.now() + OLVIDO_MS);
  tanda.mirar();
  assert.equal(campo, "");
});

test("que se vaya el freno no le da más tiempo a la contraseña escrita, y saca el aviso de la mala", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  let campo = BUENA;
  let mala: unknown = null;
  const tanda = crearTanda({ clave: () => campo, olvidar: () => (campo = ""), quedan: () => true, alCambiar: (_p, m) => (mala = m) });
  tanda.escribio();
  t.mock.timers.tick(OLVIDO_MS - 1000);
  tanda.sinFreno();
  t.mock.timers.tick(1100);
  assert.equal(campo, "", "a los 3 minutos de escrita");
  campo = "mala";
  tanda.aprobar("a", "local", async () => ({ error: "clave_incorrecta", quedan: 0, minutos: 15 }));
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.ok(mala);
  tanda.sinFreno();
  assert.equal(mala, null);
});

testPosix("leer la lista mientras se comprueba una contraseña no dice «Frenado»", async (t) => {
  prender();
  t.after(apagar);
  const seguir = path.join(tmp, "seguir");
  const lenta = guion("chkpwd-lento", `while [ ! -e '${seguir}' ]; do sleep 0.02; done; c=$(tr -d '\\0'); [ "$c" = '${BUENA}' ] && exit 0; exit 7`);
  const archivo = path.join(tmp, "clave-lenta.json");
  nucleo.ponerClavePc(crearClavePc({ archivo, sudo, chkpwd: lenta, usuario: "ana", topeMs: 10_000 }));
  await pedirSuelto("lider-a", "uno");
  const id = (await espera()).pedidos[0]!.id;
  writeFileSync(seguir, "");
  assert.equal(((await celular("sudo:aprobar", id, "uno", "mala")) as { quedan: number }).quedan, 1);
  rmSync(seguir);
  const fin = celular<{ estado: string }>("sudo:aprobar", id, "uno", BUENA);
  await esperarHasta(() => JSON.parse(readFileSync(archivo, "utf8")).fallos.length === 2);
  assert.equal((await espera()).frenado, null);
  writeFileSync(seguir, "");
  assert.equal((await fin).estado, "ejecutado");
});

test("una contraseña que se vació con la cola andando no se manda: lo que falta vuelve a esperar", async () => {
  let campo = BUENA;
  let pasos: ReadonlyMap<string, PasoTanda> = new Map();
  const mandadas: string[] = [];
  const tanda = crearTanda({ clave: () => campo, olvidar: () => (campo = ""), quedan: () => true, alCambiar: (p) => (pasos = p) });
  const correr = async (clave: string) => (mandadas.push(clave), { estado: "ejecutado", codigo: 0, salida: "" });
  for (const id of ["a", "b", "c"]) assert.ok(tanda.aprobar(id, "local", correr));
  campo = ""; // con «a» mandada y dos en la cola
  await esperarHasta(() => !tanda.ocupada());
  assert.deepEqual(mandadas, [BUENA]);
  assert.deepEqual([...pasos.keys()], ["a"]);
});

testPosix("una contraseña vacía no gasta un intento ni corre ningún programa", async (t) => {
  prender();
  t.after(apagar);
  await pedirSuelto("lider-a", "true");
  const id = (await espera()).pedidos[0]!.id;
  for (let i = 0; i < 3; i++) assert.deepEqual(await celular("sudo:aprobar", id, "true", ""), { error: "clave_vacia" });
  const clave = crearClavePc({ archivo: path.join(tmp, "clave-vacia.json"), sudo, chkpwd, usuario: "ana", topeMs: 10_000 });
  for (let i = 0; i < 3; i++) assert.deepEqual(await clave.comprobar(""), { ok: false, motivo: "vacia" });
  assert.deepEqual(lineas(), []);
  assert.deepEqual([await clave.frenado(), (await espera()).frenado, existsSync(path.join(tmp, "clave-vacia.json"))], [null, null, false]);
  assert.equal(textoDeErrorSudo(errorDeRespuestaSudo({ error: "clave_vacia" })!, "local")!.k, "sudo.colaClaveFalta");
  await celular("sudo:rechazar", id);
});

test("«Ya lo leí» vale para ese comando en esa máquina, y «Aprobar» espera un instante cuando la lista se corre", () => {
  const hosts = { servidor: "casa-servidor" };
  const leida = llaveLeido("sudo id", "servidor", hosts);
  assert.equal(llaveLeido("sudo id", "servidor", { ...hosts }), leida);
  assert.notEqual(llaveLeido("sudo id", "local", hosts), leida, "otra máquina");
  assert.notEqual(llaveLeido("sudo id ", "servidor", hosts), leida, "otro comando");
  assert.notEqual(llaveLeido("sudo id", "servidor", { servidor: "otra" }), leida, "la misma con otro host");
  assert.deepEqual([nombreMaquina("servidor", hosts), nombreMaquina("local", hosts), nombreMaquina("dell", { dell: "dell" })], ["servidor (casa-servidor)", "local", "dell"]);

  let p = pausaDe(null, "a b", 0);
  assert.ok(!enPausa(p, PAUSA_MS));
  p = pausaDe(p, "a b", 5000);
  assert.ok(!enPausa(p, 5000), "sin cambios no frena");
  p = pausaDe(p, "b", 5000);
  assert.ok(enPausa(p, 5000 + PAUSA_MS - 1), "salió una fila");
  p = pausaDe(p, "a b", 5100);
  assert.ok(enPausa(p, 5100 + PAUSA_MS - 1), "volver a como estaba también mueve");
  assert.ok(!enPausa(p, 5100 + PAUSA_MS));
});

testPosix("un comando del tablero corre sólo si es el que se leyó, una vez, y la respuesta queda en el item", async (t) => {
  prender();
  t.after(apagar);
  ponerVista(item(7, "En la PC: `sudo smartctl -a /dev/sda` (tiene que decir PASSED)"), item(8, "Mirar el panel nuevo"), item(9, "sudo id", { respuesta: { anda: true } }));
  const [e] = (await espera()).tablero;
  assert.equal((await espera()).tablero.length, 1);
  assert.equal(e!.comando, "sudo smartctl -a /dev/sda");
  assert.deepEqual(await celular("sudo:aprobarTablero", e!.id, "sudo otra cosa", "local", BUENA), { error: "cambio" });
  assert.deepEqual(await celular("sudo:aprobarTablero", e!.id, e!.comando, "servidor", BUENA), { error: "no se corre desde acá" });
  assert.deepEqual(deSudo(), []);
  // Cada una lee el tablero del disco antes de anotarse: corre la que termina de leer primero, que puede ser cualquiera de las dos.
  const aprobar = () => celular<{ estado?: string; codigo?: number; error?: string }>("sudo:aprobarTablero", e!.id, e!.comando, "local", BUENA);
  const dos = await Promise.all([aprobar(), aprobar()]);
  assert.deepEqual(dos.map((r) => (r.estado ? [r.estado, r.codigo] : r)).sort((a) => (Array.isArray(a) ? -1 : 1)), [["ejecutado", 0], { error: "en curso" }]);
  await esperarHasta(() => lineas().some((l) => /^tablero responder 7 --anda --nota=Corrió con sudo en local, código 0: sudo smartctl/.test(l)));
  assert.equal(deSudo().filter((l) => l.includes("smartctl")).length, 1);
  assert.doesNotMatch(readFileSync(visto, "utf8"), /XYZ/);
  const { registros } = await celular<{ registros: { comando: string; origen: object }[] }>("sudo:historial");
  assert.deepEqual(registros.find((x) => x.comando === e!.comando)!.origen, { comprobado: false, nombre: "tablero #7", proyecto: "atlas" }, "lo del tablero no está comprobado");

  // Ni el líder, ni `pa`, ni el navegador sin identidad.
  await assert.rejects(nucleo.llamarLocal("sudo:espera", [], "mcp", "pa"), /sólo de la ventana/);
  await assert.rejects(nucleo.llamarRemoto("sudo:aprobarTablero", [e!.id, e!.comando, "local", BUENA], "web", "127.0.0.1", { local: true }), /origen no autorizado/);
  assert.deepEqual(nucleo.redactarArgsRpc("sudo:aprobarTablero", ["1", "x", "local", BUENA]), ["[redactado]"]);
});

testPosix("en otra máquina la contraseña se comprueba allá, sin sudo si es mala, y con el mismo contador", async (t) => {
  prender({ local: {}, servidor: { host: "casa-servidor" } });
  t.after(apagar);
  const { fin } = await pedirSuelto("lider-a", "id", "servidor");
  const id = (await espera()).pedidos[0]!.id;
  assert.deepEqual(await celular("sudo:aprobar", id, "id", "mala", { host: "casa-servidor" }), { error: "clave_incorrecta", quedan: 1, minutos: 15 });
  assert.ok(!lineas().includes("MALA-EN-SUDO"));
  assert.ok(lineas().every((l) => l.startsWith("ssh ")), "nada corre en esta");
  await celular("sudo:aprobar", id, "id", BUENA, { host: "casa-servidor" });
  assert.equal(((await fin) as { salida: string }).salida, "allá\n");
});

test("apagado no hay lista ni se corre nada, tampoco en Windows; prendido ahí, sin otra máquina, se copian", async (t) => {
  t.after(apagar);
  ponerVista(item(1, "`sudo id`"), item(2, "En una ventana de administrador: `netsh winsock reset`"));
  for (const plataforma of ["linux", "win32"] as const) {
    nucleo.ponerSudoPedidos(null, { plataforma: () => plataforma, bins: { sudo, ssh } });
    assert.deepEqual(await espera(), { modo: "apagado", pedidos: [], tablero: [], frenado: null, trabado: false, hosts: {} }, plataforma);
    assert.equal(normalizarEspera(await espera()), null, "sin lista no hay aviso");
    assert.deepEqual(await celular("sudo:aprobarTablero", "1:0", "sudo id", "local", BUENA), { error: "no pendiente" });
    await assert.rejects(celular("sudo:archivos", "1:0", "sudo id", "local"), /apagado/, "ni se mira ningún archivo");
  }
  prender();
  nucleo.ponerSudoPedidos(null, { plataforma: () => "win32", bins: { sudo, ssh } });
  const w = normalizarEspera(await espera())!;
  assert.equal(w.modo, "copiar");
  assert.deepEqual(w.tablero.map((x) => [x.comando, x.maquinas, x.porque]), [["id", [], "windows"], ["netsh winsock reset", [], "windows"]]);
  assert.deepEqual(await celular("sudo:aprobarTablero", "1:0", "id", "local", BUENA), { error: "no se corre desde acá" });
  assert.deepEqual(lineas(), []);
});

test("de un campo de prueba salen sólo los comandos, no un «sudo» suelto en una oración, y se sabe cuáles están enteros", () => {
  const salen = (x: string) => comandosDePrueba(x).map((c) => [c.comando, c.entero]);
  assert.deepEqual(salen("Falta pegar el bloque sudo del Dell (tailscale serve)."), []);
  assert.deepEqual(salen("Correr `sudo a` y después `sudo b`; mirar `ls`"), [["sudo a", true], ["sudo b", true]]);
  assert.deepEqual(salen("sudo a\nsudo a\nDespués: sudo b\n`sudo b`"), [["sudo a", false], ["sudo b", true]]);
  assert.deepEqual(salen("ssh servidor stat -c %y /x   (tiene que decir 27/12)"), []);
  assert.deepEqual(salen("sudo x || (cd a && b)"), [["sudo x || (cd a && b)", false]], "un subshell no es una nota");
});

const ver = (items: object[], o: object = {}) => esperaDelTablero({ columnas: { bandeja: items } }, { win: false, encendido: true, maquinas: { local: {}, servidor: { host: "casa" } }, ...o });
/** Cómo queda cada comando de la lista: a qué máquina va o por qué se copia. */
const quedan = (items: object[], o: object = {}) => ver(items, o).map((x) => [x.item, x.comando, x.maquinas, x.porque]);

test("del texto de un item corre sólo lo que está entre comillas invertidas", () => {
  assert.deepEqual(quedan([item(1, "`sudo systemctl stop caddy` y mirar que nginx siga"), item(2, "sudo systemctl stop caddy y mirar que nginx siga"), item(3, "sudo id")]), [
    [1, "sudo systemctl stop caddy", ["local", "servidor"], undefined],
    [2, "sudo systemctl stop caddy y mirar que nginx siga", [], "suelto"],
    [3, "sudo id", [], "suelto"],
  ]);
  assert.deepEqual(quedan([item(4, "`sudo make install`")]), [[4, "sudo make install", [], "mezcla"]]);
  assert.deepEqual(esperaDelTablero({ columnas: { ideas: [item(4, "`sudo id`")] } }, { win: false, encendido: true, maquinas: { local: {} } }), []);
});

test("ssh va a la máquina con ese host, nunca a la que se llama así en el panel; si pueden ser dos, a ninguna", () => {
  assert.deepEqual(deSsh("ssh -t servidor 'sudo smartctl -a /dev/sda'"), { host: "servidor", comando: "sudo smartctl -a /dev/sda" });
  assert.equal(deSsh("ssh servidor sudo a && sudo b"), null, "el segundo corre acá");
  const aServidor = [item(1, "`ssh -t servidor 'sudo id'`")];
  const entero = "ssh -t servidor 'sudo id'";
  assert.deepEqual(quedan(aServidor), [[1, entero, [], "maquina"]], "«servidor» es el nombre de otra, que está en «casa»");
  assert.deepEqual(quedan(aServidor, { maquinas: { servidor: { host: "casa" }, dell: { host: "servidor" } } }), [[1, "sudo id", ["dell"], undefined]]);
  assert.deepEqual(quedan(aServidor, { maquinas: { a: { host: "servidor" }, b: { host: "ana@servidor" } } }), [[1, entero, [], "dudosa"]]);
  assert.deepEqual(quedan(aServidor, { maquinas: { b: { host: "ana@servidor" } } }), [[1, entero, [], "maquina"]], "con otro usuario no es lo mismo");
  assert.deepEqual(quedan(aServidor, { win: true, maquinas: { dell: { host: "servidor" } } }), [[1, "sudo id", ["dell"], undefined]], "Windows con otra máquina prendida corre allá");
});

test("un comando con caracteres que no se ven, o de un texto que no entra entero, no se corre", () => {
  assert.deepEqual(quedan([item(1, "`sudo systemctl restart caddy\u202Ex`"), item(2, "`sudo systemctl restart\u200Bcaddy`")]).map((x) => [x[2], x[3]]), [[[], "invisibles"], [[], "invisibles"]]);
  const [largo, justo] = ver([item(3, `\`sudo id\` ${"a".repeat(2000)}`), item(4, `\`sudo id\` ${"a".repeat(1990)}`)]);
  assert.deepEqual([largo!.cortado, largo!.prueba.length, largo!.maquinas, largo!.porque], [true, 2000, [], "cortado"]);
  assert.deepEqual([justo!.cortado, justo!.maquinas], [undefined, ["local", "servidor"]]);
  const vista = normalizarEspera({ modo: "correr", tablero: [largo] })!.tablero[0]!;
  assert.deepEqual([vista.cortado, vista.porque], [true, "cortado"], "llega a la ventana");
});

test("con varios comandos en un item, la respuesta sale al resolver el último y un rechazo lo deja como que no anda", async () => {
  const dichos: unknown[] = [];
  const s = crearSudoEspera<never>({
    win: false, encendido: () => true, maquinas: () => ({ local: {} }), vista: async () => ({ columnas: { bandeja: [item(5, "`sudo id`\n`sudo whoami`")] } }), pedidos: () => [], frenado: async () => null, trabado: async () => false,
    archivos: async () => ({ archivos: [] }), correr: async (x) => ({ estado: "ejecutado", salida: "", codigo: 0, editado: false, comando: x.comando }),
    contestar: async (id, r) => { dichos.push([id, r.anda, r.nota]); throw new Error("no pude"); }, avisar: () => {},
  });
  const ids = async () => (await s.lista()).tablero.map((x: EsperaTablero) => x.id);
  await s.aprobar("5:0", "sudo id", "local", "x");
  assert.deepEqual(dichos, []);
  assert.deepEqual(await ids(), ["5:1"]);
  assert.deepEqual(await s.rechazar("5:1", "sudo whoami"), { ok: true });
  assert.deepEqual(dichos, [[5, false, "Corrió con sudo en local, código 0: sudo id · No se corre, lo rechazó la persona: sudo whoami"]]);
  assert.deepEqual(await ids(), [], "aunque el tablero no se haya podido escribir, no se ofrece correrlo otra vez");
  assert.deepEqual(await s.aprobar("5:0", "sudo id", "local", "x"), { error: "no pendiente" });
});

test("el mismo comando para dos máquinas son dos: correr uno no da por hecho el otro", async () => {
  const s = crearSudoEspera<never>({
    win: false, encendido: () => true, maquinas: () => ({ local: {}, servidor: { host: "casa" } }), vista: async () => ({ columnas: { bandeja: [item(6, "`sudo id` y `ssh casa 'sudo id'`")] } }), pedidos: () => [], frenado: async () => null, trabado: async () => false,
    archivos: async () => ({ archivos: [] }), correr: async (x) => ({ estado: "ejecutado", salida: "", codigo: 0, editado: false, comando: x.comando }),
    contestar: async () => assert.fail("falta uno"), avisar: () => {},
  });
  assert.deepEqual((await s.lista()).hosts, { servidor: "casa" });
  await s.aprobar("6:0", "sudo id", "local", "x");
  assert.deepEqual((await s.lista()).tablero.map((x) => [x.id, x.maquinas]), [["6:1", ["servidor"]]]);
});
