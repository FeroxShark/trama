// electron/sudo-pedidos.ts (puro): el pedido de un líder, la aprobación con el comando editado, la clave mal (un solo intento y sigue
// pendiente), rechazo y vencimiento, que la clave no quede en ningún lado, y que destructive-guard frene antes de la tarjeta.
// El sudo real se reemplaza por uno falso (un script en un tmpdir); el reloj del vencimiento es mock.timers, nunca un sleep.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { binariosPorDefecto, citado, correrSudo, crearSudoPedidos, guardiaDestructiva, MAX_PENDIENTES, rutaGuardia, type Registro } from "../electron/sudo-pedidos.ts";

const CLAVE = "clave-prueba-XYZ";
const MAQUINAS = { local: {}, laptop: { host: "100.64.0.5" } };
const VENCE = 10 * 60_000;
/** El sudo falso es un script de sh: en Windows no se puede lanzar (y ahí `correrSudo` tampoco corre el local). */
const CON_SH = { skip: process.platform === "win32" ? "el sudo falso es un script de sh" : false };

const casa = mkdtempSync(path.join(tmpdir(), "trama-sudo-"));
after(() => rmSync(casa, { recursive: true, force: true }));

/** Un sudo falso: guarda argv y env, cuenta intentos, lee la clave por stdin y sólo ejecuta si es la de prueba. */
function sudoFalso(nombre: string): string {
  const dir = path.join(casa, nombre);
  mkdirSync(dir);
  const bin = path.join(dir, "sudo");
  writeFileSync(
    bin,
    `#!/bin/sh
D='${dir}'
printf '%s\\n' "$@" > "$D/argv"
env > "$D/env"
echo x >> "$D/intentos"
read -r pw
if [ "$pw" != "${CLAVE}" ]; then echo "Sorry, try again." >&2; echo "sudo: 1 incorrect password attempt" >&2; exit 1; fi
while [ "$1" != "--" ]; do shift; done
shift
exec "$@"
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

const leer = (dir: string, f: string) => (existsSync(path.join(dir, f)) ? readFileSync(path.join(dir, f), "utf8") : "");

async function tick() {
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
}

function armar(over: Partial<Parameters<typeof crearSudoPedidos>[0]> = {}, sudo?: string) {
  const audit: Registro[] = [];
  const llamadas: { maquina: string; comando: string }[] = [];
  let ahora = 1_000_000;
  const correr = sudo ? correrSudo(MAQUINAS, { sudo, plataforma: "linux" }) : async (maquina: string, comando: string) => (llamadas.push({ maquina, comando }), { codigo: 0, salida: "ok\n", stderr: "" });
  const d = crearSudoPedidos({ ahora: () => ahora, correr, auditar: (r) => audit.push(r), guardia: () => null, archivos: async () => ({ archivos: [] }), trabar: async () => {}, comprobar: async () => ({ ok: true }), maquinas: MAQUINAS, ...over });
  return { d, audit, llamadas, avanzar: (ms: number) => (ahora += ms) };
}

test("(a) aprobar con el comando editado corre el texto editado: salida, código y editado:true", CON_SH, async () => {
  const sudo = sudoFalso("a");
  const { d, audit } = armar({}, sudo);
  const pedido = d.pedir({ lider: "L1", comando: "echo original", motivo: "prueba", maquina: "local" });
  await tick();
  const [p] = d.pendientes();
  assert.equal(p.comando, "echo original");
  const r = await d.aprobar(p.id, "echo editado-ok", CLAVE);
  assert.deepEqual(r, { estado: "ejecutado", salida: "editado-ok\n", codigo: 0, editado: true, comando: "echo editado-ok" });
  assert.deepEqual(await pedido, r);
  assert.equal(d.pendientes().length, 0);
  assert.equal(audit.at(-1)?.estado, "ejecutado");
  assert.equal(audit.at(-1)?.editado, true);
  assert.equal(audit.at(-1)?.comandoFinal, "echo editado-ok");
  assert.match(leer(path.join(casa, "a"), "argv"), /^-S\n-k\n-p\n\n--\n\/bin\/sh\n-c\n[\s\S]*\nsh\n900\ntrama-[\w-]+\necho editado-ok\n$/);
});

test("(b) sudo no la acepta: un solo intento, queda trabado y el pedido sigue pendiente", CON_SH, async () => {
  const sudo = sudoFalso("b");
  let trabas = 0;
  const { d, audit } = armar({ trabar: async () => void trabas++ }, sudo);
  const pedido = d.pedir({ lider: "L1", comando: "whoami", motivo: "prueba", maquina: "local" });
  await tick();
  const [p] = d.pendientes();
  const r = await d.aprobar(p.id, "whoami", "clave-mal");
  assert.deepEqual(r, { error: "clave_trabada" });
  assert.deepEqual([trabas, audit.map((x) => x.estado)], [1, ["clave_rechazada"]]);
  assert.equal(leer(path.join(casa, "b"), "intentos").split("\n").filter(Boolean).length, 1, "un solo intento, sin reintento automático");
  const vista = d.pendientes();
  assert.equal(vista.length, 1);
  // sigue pendiente: se puede rechazar y el líder recibe rechazado
  assert.deepEqual(d.rechazar(p.id), { ok: true });
  assert.deepEqual(await pedido, { estado: "rechazado" });
});

test("(c) rechazar → rechazado; vencer (reloj inyectado) → vencido; aprobar un id resuelto da error", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { d, avanzar } = armar({});
  const uno = d.pedir({ lider: "L1", comando: "ls", motivo: "m", maquina: "local" });
  await tick();
  const [a] = d.pendientes();
  assert.deepEqual(d.rechazar(a.id), { ok: true });
  assert.deepEqual(await uno, { estado: "rechazado" });
  assert.deepEqual(await d.aprobar(a.id, "ls", CLAVE), { error: "no pendiente" });

  const dos = d.pedir({ lider: "L1", comando: "ls", motivo: "m", maquina: "local" });
  await tick();
  const [b] = d.pendientes();
  assert.equal(b.vence - b.creado, VENCE);
  avanzar(VENCE - 1);
  t.mock.timers.tick(VENCE - 1);
  await tick();
  assert.equal(d.pendientes().length, 1, "todavía no venció");
  avanzar(1);
  t.mock.timers.tick(1);
  assert.deepEqual(await dos, { estado: "vencido" });
  assert.equal(d.pendientes().length, 0);
  assert.deepEqual(await d.aprobar(b.id, "ls", CLAVE), { error: "no pendiente" });
});

test("(d) la clave no aparece en auditoría, pendientes, resultado, argv/env del spawn ni en console.*", CON_SH, async (t) => {
  const logs: string[] = [];
  for (const m of ["log", "info", "warn", "error", "debug"] as const) t.mock.method(console, m, (...a: unknown[]) => void logs.push(a.map(String).join(" ")));
  const sudo = sudoFalso("d");
  const { d, audit } = armar({}, sudo);
  const pedido = d.pedir({ lider: "L1", comando: "id -u", motivo: "m", maquina: "local" });
  await tick();
  const [p] = d.pendientes();
  // primero una clave mal (queda en error), después la buena
  await d.aprobar(p.id, "id -u", "otra");
  const r = await d.aprobar(p.id, "id -u", CLAVE);
  const resultado = await pedido;
  assert.deepEqual(r, resultado);
  const todo = [JSON.stringify(audit), JSON.stringify(d.pendientes()), JSON.stringify(r), JSON.stringify(resultado), logs.join("\n"), leer(path.join(casa, "d"), "argv"), leer(path.join(casa, "d"), "env")];
  for (const x of todo) assert.ok(!x.includes(CLAVE), "la clave apareció en algún lado");
  assert.ok(audit.length >= 2 && audit.every((x) => !("clave" in x)));
  assert.ok(leer(path.join(casa, "d"), "env").includes("PATH="), "el espía de env tiene que haber corrido");
  assert.ok(leer(path.join(casa, "d"), "argv").length > 0, "el espía de argv tiene que haber corrido");
});

test("(e) destructive-guard bloquea «rm -rf /» antes de la tarjeta, y no se ejecuta nada", async () => {
  const hook = path.join(import.meta.dirname, "..", "..", "motor", "hooks", "destructive-guard.mjs");
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "config"), TRAMA_GUARD_CONFIG: path.join(casa, "sin-guard.json") };
  let corridas = 0;
  const { d, audit } = armar({ guardia: guardiaDestructiva(hook, env), correr: async () => (corridas++, { codigo: 0, salida: "", stderr: "" }) });
  const r = await d.pedir({ lider: "L1", comando: "rm -rf /", motivo: "m", maquina: "local" });
  assert.equal(r.estado, "bloqueado");
  assert.equal(d.pendientes().length, 0, "no hay tarjeta");
  assert.equal(corridas, 0);
  assert.equal(audit.length, 0);
});

test("(f) la guardia corre de nuevo sobre el texto editado: bloquea y el pedido sigue pendiente", async () => {
  const hook = path.join(import.meta.dirname, "..", "..", "motor", "hooks", "destructive-guard.mjs");
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: casa, XDG_CONFIG_HOME: path.join(casa, "config"), TRAMA_GUARD_CONFIG: path.join(casa, "sin-guard.json") };
  const { d } = armar({ guardia: guardiaDestructiva(hook, env) });
  const pedido = d.pedir({ lider: "L1", comando: "echo hola", motivo: "m", maquina: "local" });
  await tick();
  const [p] = await waitPend(d);
  const r = await d.aprobar(p.id, "rm -rf /", CLAVE);
  assert.equal(r.estado, "bloqueado");
  assert.equal(d.pendientes().length, 1);
  d.rechazar(p.id);
  await pedido;
});

async function waitPend(d: { pendientes: () => { id: string }[] }) {
  for (let i = 0; i < 400 && !d.pendientes().length; i++) await new Promise((r) => setTimeout(r, 10));
  return d.pendientes() as { id: string }[];
}

/** Un destructive-guard de mentira con ese cuerpo. */
function hookFalso(nombre: string, cuerpo: string): string {
  const f = path.join(casa, `hook-${nombre}.mjs`);
  writeFileSync(f, cuerpo);
  return f;
}
const LEE = 'import { readFileSync } from "node:fs"; readFileSync(0);\n';

test("(q) la guardia falla cerrada: hook ausente, roto, con otro código, muerto o colgado bloquea con motivo", async () => {
  const casos: [string, string, RegExp, number?][] = [
    ["ausente", path.join(casa, "no-existe.mjs"), /no encuentro destructive-guard/],
    ["roto", hookFalso("roto", "esto no es javascript"), /falló, código 1/],
    ["otro código", hookFalso("tres", `${LEE}process.exit(3);`), /falló, código 3/],
    ["colgado", hookFalso("colgado", "setInterval(() => {}, 1000);"), /no contestó a tiempo/, 200],
  ];
  // Windows no tiene señales: un proceso muerto sale ahí con código 1, que ya cubre «roto».
  if (process.platform !== "win32") casos.push(["muerto", hookFalso("muerto", 'process.kill(process.pid, "SIGKILL"); setInterval(() => {}, 1000);'), /falló, código ninguno/]);
  for (const [nombre, hook, motivo, tope] of casos) {
    const { d } = armar({ guardia: guardiaDestructiva(hook, process.env, tope ?? 60_000) });
    const r = await d.pedir({ lider: "L1", comando: "id", motivo: "m", maquina: "local" });
    assert.equal(r.estado, "bloqueado", nombre);
    assert.match(r.estado === "bloqueado" ? r.motivo : "", /^no se pudo revisar el comando/, nombre);
    assert.match(r.estado === "bloqueado" ? r.motivo : "", motivo, nombre);
    assert.equal(d.pendientes().length, 0, `${nombre}: no hay tarjeta`);
  }
});

test("(r) una guardia que tira también bloquea el pedido, sin mostrar la excepción", async () => {
  const { d } = armar({ guardia: () => {
    throw new Error("detalle interno");
  } });
  const r = await d.pedir({ lider: "L1", comando: "id", motivo: "m", maquina: "local" });
  assert.equal(r.estado, "bloqueado");
  assert.ok(!JSON.stringify(r).includes("detalle interno"));
  assert.equal(d.pendientes().length, 0);
});

test("(s) el hook corre con ELECTRON_RUN_AS_NODE=1 (process.execPath puede ser Electron) y un 0 deja pasar", async () => {
  const hook = hookFalso("electron", `${LEE}process.exit(process.env.ELECTRON_RUN_AS_NODE === "1" ? 0 : 5);`);
  assert.equal(await guardiaDestructiva(hook, { PATH: process.env.PATH }, 60_000)("id"), null);
});

test("(t) rutaGuardia encuentra el hook en el checkout, en ~/.local/share/trama y en la AppImage; si no está, null", () => {
  const HOOK = "destructive-guard.mjs";
  const poner = (...partes: string[]) => {
    const f = path.join(casa, ...partes);
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, "");
    return f;
  };
  const env = { HOME: casa, USERPROFILE: casa, LOCALAPPDATA: path.join(casa, "local") };
  assert.equal(rutaGuardia(env), path.join(import.meta.dirname, "..", "..", "motor", "hooks", HOOK));

  poner("instalada", "fuente", "motor", "bin", "pa");
  poner("instalada", "fuente", "motor", "hooks", "latido.mjs");
  const instalada = path.join(casa, "instalada", "app", "dist-electron");
  assert.equal(rutaGuardia(env, instalada), null, "sin el hook no se inventa una ruta");
  const enFuente = poner("instalada", "fuente", "motor", "hooks", HOOK);
  assert.equal(rutaGuardia(env, instalada), enFuente);

  const enAppImage = poner("montada", "resources", "comandos", "motor", "hooks", HOOK);
  assert.equal(rutaGuardia(env, path.join(casa, "montada", "resources", "app.asar", "dist-electron")), enAppImage);
});

test("citado POSIX: el comando llega intacto al otro lado de ssh", () => {
  assert.equal(citado("echo 'hola'"), "'echo '\\''hola'\\'''");
});

const FISH = ["/usr/bin/fish", "/usr/local/bin/fish"].find((f) => existsSync(f));
test("citado: a un sh y a un fish les llega lo mismo, con barras invertidas y comillas", CON_SH, () => {
  const s = "printf '%s\\n' \"a\\\\b\" \\\\' \\' \\ $HOME `id` \\\n fin\\";
  // Adentro de comillas simples fish cambia `\\` y `\'`: ahí no queda ninguna barra. Vale también sin fish instalado.
  for (const [, adentro] of citado(s).matchAll(/'([^']*)'(?:\\.)?/g)) assert.ok(!adentro!.includes("\\"), adentro);
  for (const bin of ["/bin/sh", ...(FISH ? [FISH] : [])]) assert.equal(execFileSync(bin, [...(bin === FISH ? ["--no-config"] : []), "-c", `/usr/bin/printf %s ${citado(s)}`], { encoding: "utf8" }), s, bin);
});

/** Un ssh falso: guarda el último argumento (el comando remoto) y no ejecuta nada. */
function sshFalso(): string {
  const dir = path.join(casa, "ssh");
  mkdirSync(dir);
  const bin = path.join(dir, "ssh");
  writeFileSync(bin, `#!/bin/sh\nfor a; do ultimo="$a"; done\nprintf '%s' "$ultimo" > '${dir}/remoto'\nread -r pw\nexit 0\n`);
  chmodSync(bin, 0o755);
  return bin;
}

test("(g) local: /bin/sh y timeout por su ruta entera, y un entorno mínimo con LC_ALL=C", CON_SH, async () => {
  const sudo = sudoFalso("g");
  const r = await correrSudo(MAQUINAS, { sudo, plataforma: "linux" })("local", "echo x", CLAVE);
  assert.equal(r.codigo, 0);
  assert.match(leer(path.join(casa, "g"), "argv"), /exec \/usr\/bin\/timeout -k 5 "\$s" \/bin\/sh -c "\$1"\nsh\n900\ntrama-[\w-]+\necho x\n$/);
  assert.deepEqual(leer(path.join(casa, "g"), "env").split("\n").map((l) => l.replace(/=.*/, "")).filter((k) => !/^(HOME|USER|LOGNAME|PATH|LC_ALL|LANG|PWD|OLDPWD|SHLVL|_|)$/.test(k)), []);
  assert.match(leer(path.join(casa, "g"), "env"), /^LC_ALL=C$/m);
});

test("(h) remoto: el comando empieza con LC_ALL=C LANG=C /usr/bin/sudo y lleva lo mismo que acá", CON_SH, async () => {
  const ssh = sshFalso();
  const comando = "echo 'hola'";
  const r = await correrSudo(MAQUINAS, { ssh, plataforma: "linux" })("laptop", comando, CLAVE);
  assert.equal(r.codigo, 0);
  const remoto = leer(path.join(casa, "ssh"), "remoto");
  assert.ok(remoto.startsWith("LC_ALL=C LANG=C /usr/bin/sudo '-S' '-k' '-p' '' '--' '/bin/sh' '-c' 'PATH=/usr/local/sbin:"), remoto);
  assert.ok(remoto.includes("/usr/bin/timeout -k 5") && remoto.endsWith(citado(comando)));
  assert.ok(!remoto.includes(CLAVE));
});

test("(i) salida con tope: lo que pasa de limiteSalida se descarta y la marca aparece una sola vez", CON_SH, async () => {
  const sudo = sudoFalso("i");
  const r = await correrSudo(MAQUINAS, { sudo, plataforma: "linux", limiteSalida: 100 })("local", "head -c 5000 /dev/zero | tr '\\0' x", CLAVE);
  assert.equal(r.salida, "x".repeat(100) + "\n[salida cortada]");
});

test("(j) un comando que falla con texto en stderr devuelve ese texto dentro de salida", CON_SH, async () => {
  const sudo = sudoFalso("j");
  const { d } = armar({}, sudo);
  const pedido = d.pedir({ lider: "L1", comando: "echo ok; echo boom >&2; exit 3", motivo: "m", maquina: "local" });
  await tick();
  const [p] = d.pendientes();
  const r = await d.aprobar(p.id, p.comando, CLAVE);
  assert.deepEqual(r, { estado: "ejecutado", salida: "ok\n\nboom\n", codigo: 3, editado: false, comando: "echo ok; echo boom >&2; exit 3" });
  assert.deepEqual(await pedido, r);
});

test("(k) sin bins, en linux los binarios por defecto son /usr/bin/sudo y /usr/bin/ssh", () => {
  assert.deepEqual(binariosPorDefecto("linux"), { sudo: "/usr/bin/sudo", ssh: "/usr/bin/ssh" });
});

test("(l) dos aprobar del mismo id juntos: correr se llama una sola vez y la otra da en curso", async () => {
  const { d, llamadas } = armar({ guardia: async () => (await new Promise((r) => setImmediate(r)), null) });
  const pedido = d.pedir({ lider: "L1", comando: "ls", motivo: "m", maquina: "local" });
  await tick();
  const [p] = d.pendientes();
  const [a, b] = await Promise.all([d.aprobar(p.id, "ls", CLAVE), d.aprobar(p.id, "ls", CLAVE)]);
  assert.equal(llamadas.length, 1, "correr tiene que llamarse una sola vez");
  const resultados = [a, b];
  assert.equal(resultados.filter((x) => "error" in x && x.error === "en curso").length, 1);
  assert.equal(resultados.filter((x) => "estado" in x && x.estado === "ejecutado").length, 1);
  assert.deepEqual(await pedido, { estado: "ejecutado", salida: "ok\n", codigo: 0, editado: false, comando: "ls" });
});

test("(m) correr tira una excepción: aprobar da «no se pudo lanzar», el pedido sigue pendiente y se puede rechazar", async () => {
  const { d } = armar({ correr: async () => {
    throw new Error("detalle interno que no debe verse");
  } });
  const pedido = d.pedir({ lider: "L1", comando: "ls", motivo: "m", maquina: "local" });
  await tick();
  const [p] = d.pendientes();
  const r = await d.aprobar(p.id, "ls", CLAVE);
  assert.deepEqual(r, { error: "no se pudo lanzar" });
  assert.equal(JSON.stringify(r).includes("detalle interno"), false);
  assert.equal(d.pendientes().length, 1);
  assert.equal(d.pendientes()[0].error, "no se pudo lanzar");
  assert.deepEqual(d.rechazar(p.id), { ok: true });
  assert.deepEqual(await pedido, { estado: "rechazado" });
});

test("(n) con MAX_PENDIENTES pendientes, el siguiente pedir se rechaza y la lista no crece", async () => {
  const { d } = armar({});
  const pedidos = Array.from({ length: MAX_PENDIENTES }, () => d.pedir({ lider: "L1", comando: "ls", motivo: "m", maquina: "local" }));
  await tick();
  assert.equal(d.pendientes().length, MAX_PENDIENTES);
  const sexto = await d.pedir({ lider: "L1", comando: "ls", motivo: "m", maquina: "local" });
  assert.deepEqual(sexto, { estado: "error", motivo: "demasiados pedidos de sudo pendientes" });
  assert.equal(d.pendientes().length, MAX_PENDIENTES);
  for (const p of d.pendientes()) d.rechazar(p.id);
  await Promise.all(pedidos);
});

test("(o) la guardia bloquea el texto editado cuando ya pasó el plazo: el pedido sale de pendientes", async () => {
  const h: ReturnType<typeof armar> = armar({ guardia: async (c) => {
    if (c !== "editado-peligroso") return null;
    h.avanzar(VENCE);
    return "bloqueado por prueba";
  } });
  const pedido = h.d.pedir({ lider: "L1", comando: "ls", motivo: "m", maquina: "local" });
  await tick();
  const [p] = h.d.pendientes();
  const r = await h.d.aprobar(p.id, "editado-peligroso", CLAVE);
  assert.equal(r.estado, "bloqueado");
  assert.equal(h.d.pendientes().length, 0, "venció durante la guardia: ya no está pendiente");
  assert.deepEqual(await pedido, { estado: "vencido" });
});

test("(p) el resultado ejecutado dice qué comando corrió: el texto editado o el original si no se editó", async () => {
  const { d } = armar({});
  const pedido = d.pedir({ lider: "L1", comando: "id", motivo: "m", maquina: "local" });
  await tick();
  const [p] = d.pendientes();
  const r = await d.aprobar(p.id, "id -u", CLAVE);
  assert.equal(r.estado, "ejecutado");
  assert.equal(r.estado === "ejecutado" && r.comando, "id -u");
  assert.equal(r.estado === "ejecutado" && r.editado, true);
  const recibido = await pedido;
  assert.equal(recibido.estado === "ejecutado" && recibido.comando, "id -u");
  assert.equal(recibido.estado === "ejecutado" && recibido.editado, true);

  const { d: d2 } = armar({});
  const pedido2 = d2.pedir({ lider: "L1", comando: "id", motivo: "m", maquina: "local" });
  await tick();
  const [p2] = d2.pendientes();
  const r2 = await d2.aprobar(p2.id, p2.comando, CLAVE);
  assert.equal(r2.estado === "ejecutado" && r2.comando, "id");
  assert.equal(r2.estado === "ejecutado" && r2.editado, false);
  const recibido2 = await pedido2;
  assert.equal(recibido2.estado === "ejecutado" && recibido2.comando, "id");
  assert.equal(recibido2.estado === "ejecutado" && recibido2.editado, false);
});

test("desde lejos, un archivo que el pedido sólo nombraba como dato no se muestra por pasar a correrlo", async () => {
  const mirados: string[] = [];
  const d = crearSudoPedidos({ ahora: Date.now, correr: async () => ({ codigo: 0, salida: "" }), auditar: () => {}, guardia: () => null, archivos: async (_m, c) => (mirados.push(c), { archivos: [] }), trabar: async () => {}, comprobar: async () => ({ ok: true }), maquinas: { local: {} } });
  const pedido = "sudo nginx -c /etc/trama-prueba.conf";
  const fin = d.pedir({ lider: "l", comando: pedido, motivo: "m", maquina: "local" });
  while (!d.pendientes().length) await new Promise((r) => setImmediate(r));
  const id = d.pendientes()[0]!.id;
  const no = async () => false;
  for (const c of ["sudo bash /etc/trama-prueba.conf", "sudo /etc/trama-prueba.conf", "cat /etc/trama-prueba.conf | sudo sh"]) assert.deepEqual(await d.archivos(id, c, no), { error: "en pc" }, c);
  assert.deepEqual(mirados, []);
  // Sin cambiarle el uso, se sigue viendo: el pedido tal cual, y con una opción más.
  for (const c of [pedido, "sudo nginx -t -c /etc/trama-prueba.conf"]) assert.deepEqual(await d.archivos(id, c, no), { archivos: [] }, c);
  d.rechazar(id);
  await fin;
  // Lo que el pedido ya corría se sigue viendo.
  const otro = d.pedir({ lider: "l", comando: "sudo bash /etc/trama-prueba.conf", motivo: "m", maquina: "local" });
  while (!d.pendientes().length) await new Promise((r) => setImmediate(r));
  for (const c of ["sudo bash /etc/trama-prueba.conf -x", "sudo bash /etc/trama-prueba.conf /etc/trama-prueba.conf"]) assert.deepEqual(await d.archivos(d.pendientes()[0]!.id, c, no), { archivos: [] }, c);
  d.rechazar(d.pendientes()[0]!.id);
  await otro;
});

test("aprobar desde lejos con el comando editado no mira un archivo que no se puede ver; un pedido común se aprueba", async () => {
  const mirados: string[] = [];
  const claves: string[] = [];
  const d = crearSudoPedidos({ ahora: Date.now, correr: async () => ({ codigo: 0, salida: "" }), auditar: () => {}, guardia: () => null, archivos: async (_m, c) => (mirados.push(c), { archivos: [] }), trabar: async () => {}, comprobar: async (_m, c) => (claves.push(c), { ok: true }), maquinas: { local: {} } });
  const fin = d.pedir({ lider: "l", comando: "sudo bash /etc/trama-prueba.sh", motivo: "m", maquina: "local" });
  while (!d.pendientes().length) await new Promise((r) => setImmediate(r));
  const id = d.pendientes()[0]!.id;
  const no = async () => false;
  assert.deepEqual(await d.aprobar(id, "sudo bash /etc/trama-oculto/x", "inventada", {}, no), { error: "en pc" });
  assert.deepEqual([mirados, claves], [[], []]);
  const r = await d.aprobar(id, "sudo bash /etc/trama-prueba.sh -x", "inventada", {}, no);
  assert.ok("estado" in r && r.estado === "ejecutado", JSON.stringify(r));
  await fin;
});

test("desde lejos, un guion que el pedido ya mostraba por su extensión se sigue viendo al correrlo de otra forma", async () => {
  const d = crearSudoPedidos({ ahora: Date.now, correr: async () => ({ codigo: 0, salida: "" }), auditar: () => {}, guardia: () => null, archivos: async () => ({ archivos: [] }), trabar: async () => {}, comprobar: async () => ({ ok: true }), maquinas: { local: {} } });
  const fin = d.pedir({ lider: "l", comando: "sudo flock /run/trama.lock /etc/trama-prueba.sh", motivo: "m", maquina: "local" });
  while (!d.pendientes().length) await new Promise((r) => setImmediate(r));
  const id = d.pendientes()[0]!.id;
  assert.deepEqual(await d.archivos(id, "sudo bash /etc/trama-prueba.sh", async () => false), { archivos: [] });
  d.rechazar(id);
  await fin;
});
