// El modo local (electron/modo-local.ts): el servidor en 127.0.0.1 sin Tailscale, y la detección de lo que hay
// en la máquina (electron/capacidades.ts). Servidor de verdad en un puerto libre; nada toca la red de verdad.
import { after } from "node:test";
import { POSIX, testPosix as test } from "./plataforma.ts";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { resolverTailscale } from "../electron/binario.ts";
import { capacidades, hayClaude } from "../electron/capacidades.ts";
import { crearRemotoLocal, esLoopback, modoLocal, puertoLocal } from "../electron/modo-local.ts";
import { crearSesiones, MAX_SESIONES } from "../electron/sesiones-web.ts";
import { codigoEntrada, COOKIE_S, crearEntradas, ENTRADA_MS } from "../electron/token.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

const tmp = carpetaTemporal("hilos-local-");
after(() => rmSync(tmp, { recursive: true, force: true }));
const dist = path.join(tmp, "dist");
mkdirSync(dist, { recursive: true });
writeFileSync(path.join(dist, "index.html"), '<html><head><script type="module" src="./a.js"></script></head><body>trama</body></html>');
const preload = path.join(tmp, "preload.cjs");
writeFileSync(preload, '"use strict";\n');

const opciones = {
  dist,
  preload,
  llamar: async (canal: string) => ({ canal }),
  consulta: () => ({}),
  seFue: () => {},
  changelog: "https://example.com/cambios",
  latidoMs: 60_000,
};
// Sin token (`TRAMA_TOKEN=0`): el comportamiento de siempre; los tests de más abajo con token usan otro servidor.
const remoto = crearRemotoLocal(opciones, { TRAMA_TOKEN: "0" });
const servidor = await remoto.escuchar(0);
after(() => servidor.closeAllConnections?.() ?? servidor.close());
const { address, port } = servidor.address() as net.AddressInfo;

type Respuesta = { codigo: number; cuerpo: string; cabeceras: http.IncomingHttpHeaders };
/** Pedido con el `Host` que se diga, al 127.0.0.1 del servidor (por defecto el sin token). */
const pedirEn = (puerto: number, host: string, ruta = "/", extra: http.OutgoingHttpHeaders = {}, metodo = "GET", cuerpo?: string) =>
  new Promise<Respuesta>((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port: puerto, path: ruta, method: metodo, headers: { host, ...extra } }, (res) => {
      let texto = "";
      res.on("data", (d) => (texto += d));
      res.on("end", () => resolve({ codigo: res.statusCode ?? 0, cuerpo: texto, cabeceras: res.headers }));
    });
    r.on("error", reject);
    r.end(cuerpo);
  });
/** La cookie que manda el servidor, como la devolvería el navegador. */
const sesionDe = (r: Respuesta) => String(r.cabeceras["set-cookie"]).split(";")[0];
const pedir = (host: string, ruta = "/", extra: http.OutgoingHttpHeaders = {}) => pedirEn(port, host, ruta, extra);

test("escucha sólo en 127.0.0.1 y contesta 200 con la página", async () => {
  assert.equal(address, "127.0.0.1");
  const por127 = await pedir(`127.0.0.1:${port}`);
  assert.equal(por127.codigo, 200);
  assert.match(por127.cuerpo, /remoto\.js/);
  assert.equal((await pedir(`localhost:${port}`)).codigo, 200);
});

test("no escucha en ninguna otra interfaz (LAN ni ::1)", async () => {
  const otras = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => i!.address);
  for (const ip of [...otras, "::1"]) {
    const abre = await new Promise<boolean>((resolve) => {
      const s = net.connect({ host: ip, port });
      s.once("connect", () => (s.destroy(), resolve(true)));
      s.once("error", () => resolve(false));
    });
    assert.equal(abre, false, `no debía escuchar en ${ip}`);
  }
});

test("un Host que no es de esta máquina se rechaza (DNS rebinding) y X-Forwarded-For no cambia nada", async () => {
  assert.equal((await pedir(`evil.example:${port}`)).codigo, 403);
  assert.equal((await pedir(`192.168.1.20:${port}`)).codigo, 403);
  // Desde 127.0.0.1 sigue entrando aunque la cabecera diga otra IP: no se mira.
  assert.equal((await pedir(`localhost:${port}`, "/", { "x-forwarded-for": "8.8.8.8" })).codigo, 200);
  // Un pedido a /rpc desde otro sitio no pasa.
  assert.equal((await pedir(`localhost:${port}`, "/", { origin: "http://evil.example" })).codigo, 403);
});

test("esLoopback y el puerto", () => {
  for (const ip of ["127.0.0.1", "127.1.2.3", "::1", "::ffff:127.0.0.1"]) assert.equal(esLoopback(ip), true, ip);
  for (const ip of ["", "0.0.0.0", "192.168.1.5", "192.0.2.9", "::", "fe80::1"]) assert.equal(esLoopback(ip), false, ip);
  assert.equal(modoLocal({}), false);
  assert.equal(modoLocal({ TRAMA_LOCAL: "1" }), true);
  assert.equal(modoLocal({ TRAMA_LOCAL: "0" }), false);
  assert.equal(puertoLocal({}), 8791);
  assert.equal(puertoLocal({ TRAMA_PUERTO: "9000" }), 9000);
  for (const mal of ["80", "70000", "abc", "", "8791.5"]) assert.equal(puertoLocal({ TRAMA_PUERTO: mal }), 8791, mal);
});

test("hayClaude: HILOS_CLAUDE manda; sin eso el PATH o ~/.local/bin; una captura lo supone", () => {
  const casa = "/no/existe";
  assert.equal(hayClaude({ PATH: "" }, casa, () => false), false);
  assert.equal(hayClaude({ PATH: "/usr/bin" }, casa, (f) => f === "/usr/bin/claude"), true);
  assert.equal(hayClaude({ PATH: "" }, casa, (f) => f === "/no/existe/.local/bin/claude"), true);
  assert.equal(hayClaude({ HILOS_CLAUDE: "/x/falso", PATH: "" }, casa, (f) => f === "/x/falso"), true);
  assert.equal(hayClaude({ HILOS_CLAUDE: "/x/falso", PATH: "/usr/bin" }, casa, (f) => f === "/usr/bin/claude"), false);
  assert.equal(hayClaude({ HILOS_CAPTURA: "1", PATH: "" }, casa, () => false), true);
});

test("capacidades con PATH vacío: no hay nada", () => {
  const casa = path.join(tmp, "casa");
  mkdirSync(casa);
  assert.deepEqual(capacidades({ PATH: "" }, casa), { tailscale: false, hyprctl: false, kitten: false, systemd: false });
  assert.deepEqual(capacidades({}, casa), { tailscale: false, hyprctl: false, kitten: false, systemd: false });
});

test("capacidades: se detecta por el PATH, ~/.local/bin o la variable HILOS_*", () => {
  const casa = path.join(tmp, "casa2");
  const bin = path.join(tmp, "bin");
  mkdirSync(path.join(casa, ".local", "bin"), { recursive: true });
  mkdirSync(bin);
  const falso = (d: string, n: string) => (writeFileSync(path.join(d, n), "#!/bin/sh\n"), chmodSync(path.join(d, n), 0o755));
  falso(bin, "hyprctl");
  assert.deepEqual(capacidades({ PATH: bin }, casa), { tailscale: false, hyprctl: true, kitten: false, systemd: false });
  falso(path.join(casa, ".local", "bin"), "kitten");
  assert.deepEqual(capacidades({ PATH: bin }, casa), { tailscale: false, hyprctl: true, kitten: true, systemd: false });
  assert.equal(capacidades({ PATH: "", HILOS_TAILSCALE: "/x/tailscale" }, casa).tailscale, true);
  // Un archivo sin permiso de ejecución no cuenta.
  writeFileSync(path.join(bin, "tailscale"), "");
  assert.equal(capacidades({ PATH: bin }, casa).tailscale, false);
});

test("sin registry.json la lista de proyectos queda vacía, sin tirar", async () => {
  // `registro.ts` lee la ruta al importarse: se prueba el módulo en un proceso aparte con otro HOME.
  const { execFileSync } = await import("node:child_process");
  const salida = execFileSync(
    process.execPath,
    ["--input-type=module", "-e", `const { registro, destinos } = await import(${JSON.stringify(path.resolve("electron/registro.ts"))}); console.log(JSON.stringify([await registro(), await destinos()]));`],
    { env: { PATH: process.env.PATH, HOME: path.join(tmp, "sin-nada") }, encoding: "utf8" },
  );
  assert.equal(salida.trim(), "[[],[]]");
});

// --- el token de la instalación ---
const config = path.join(tmp, "config");
const envToken = { XDG_CONFIG_HOME: config };
const conToken = crearRemotoLocal(opciones, envToken);
const servidorT = await conToken.escuchar(0);
after(() => servidorT.closeAllConnections?.() ?? servidorT.close());
const pt = (servidorT.address() as net.AddressInfo).port;
const hostT = `localhost:${pt}`;
const archivoToken = path.join(config, "trama", "token");
const token = POSIX ? readFileSync(archivoToken, "utf8").trim() : ""; // en Windows el token vive en %LOCALAPPDATA%; sus pruebas son POSIX
const rpc = (extra: http.OutgoingHttpHeaders = {}) =>
  pedirEn(pt, hostT, "/rpc", { "x-trama-cliente": "abcdef0123456789", origin: `http://${hostT}`, "content-type": "application/json", ...extra }, "POST", JSON.stringify({ canal: "x:y", args: [] }));

test("token: se crea de 32 bytes hex, archivo 0600 y carpeta 0700", () => {
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.equal(statSync(archivoToken).mode & 0o777, 0o600);
  assert.equal(statSync(path.dirname(archivoToken)).mode & 0o777, 0o700);
  // Arrancar de nuevo reusa el mismo.
  crearRemotoLocal(opciones, envToken);
  assert.equal(readFileSync(archivoToken, "utf8").trim(), token);
});

test("token: sin cookie /rpc, /eventos y los assets dan 401; / da 401 con la página que explica", async () => {
  assert.equal((await rpc()).codigo, 401);
  assert.equal((await pedirEn(pt, hostT, "/eventos")).codigo, 401);
  assert.equal((await pedirEn(pt, hostT, "/remoto.js")).codigo, 401);
  assert.equal((await pedirEn(pt, hostT, "/assets/a.js")).codigo, 401);
  const p = await pedirEn(pt, hostT, "/");
  assert.equal(p.codigo, 401);
  assert.match(p.cabeceras["content-type"] ?? "", /text\/html/);
  assert.match(p.cuerpo, /trama-motor abrir/);
  assert.doesNotMatch(p.cuerpo, /remoto\.js/);
  // Una cookie con otro valor tampoco.
  assert.equal((await rpc({ cookie: `trama=${"0".repeat(64)}` })).codigo, 401);
});

test("token: /?t=malo da 401 y sin cookie; /?t=bueno da 303 + cookie HttpOnly SameSite=Strict", async () => {
  const mala = await pedirEn(pt, hostT, "/?t=malo");
  assert.equal(mala.codigo, 401);
  assert.equal(mala.cabeceras["set-cookie"], undefined);
  const buena = await pedirEn(pt, hostT, `/?t=${token}`);
  assert.equal(buena.codigo, 303);
  assert.equal(buena.cabeceras.location, "/");
  const cookie = String(buena.cabeceras["set-cookie"]);
  assert.match(cookie, /^trama=[0-9a-f]{64};/);
  assert.ok(!cookie.includes(token), "la cookie no lleva el token");
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\//);
  assert.equal((await pedirEn(pt, hostT, `/index.html?t=${token}`)).codigo, 303);
});

test("entrada: /?e=<código> da la cookie y la dirección limpia una sola vez, sin el token en la dirección", async () => {
  const codigo = codigoEntrada(token);
  assert.ok(!codigo.includes(token), "el código no lleva el token");
  const r = await pedirEn(pt, hostT, `/?e=${codigo}`);
  assert.equal(r.codigo, 303);
  assert.equal(r.cabeceras.location, "/");
  const cookie = String(r.cabeceras["set-cookie"]);
  assert.match(cookie, /; HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000$/);
  assert.equal((await pedirEn(pt, hostT, "/", { cookie: cookie.split(";")[0] })).codigo, 200);
  // El mismo, de nuevo (el que quedó en el historial): no entra y lo dice.
  const otra = await pedirEn(pt, hostT, `/?e=${codigo}`);
  assert.equal(otra.codigo, 401);
  assert.equal(otra.cabeceras["set-cookie"], undefined);
  assert.match(otra.cuerpo, /ya se usó o venció/);
  assert.match(otra.cuerpo, /trama-motor abrir/);
  // Sólo la página: por /rpc o /eventos un código no abre nada.
  assert.equal((await pedirEn(pt, hostT, `/eventos?e=${codigoEntrada(token)}`)).codigo, 401);
});

test("entrada: vencida, del futuro, de antes de arrancar, retocada o hecha con otro token no entra", () => {
  let t = 1_800_000_000_000;
  const entra = crearEntradas(token, { vivoMs: () => 60_000, ahora: () => t });
  const mal = (c: string) => assert.equal(entra(c), false, c.slice(0, 20));
  mal(codigoEntrada(token, t - 60_001)); // pudo gastarse con el motor anterior
  mal(codigoEntrada(token, t + 5001));
  mal(codigoEntrada("0".repeat(64), t));
  const bueno = codigoEntrada(token, t);
  mal(bueno.replace(/^\d{13}/, String(t + 1)));
  mal(`${bueno}00`);
  mal("");
  const viejo = crearEntradas(token, { vivoMs: () => 3_600_000, ahora: () => t });
  assert.equal(viejo(codigoEntrada(token, t - ENTRADA_MS - 1)), false, "vencida");
  assert.equal(viejo(codigoEntrada(token, t - ENTRADA_MS)), true);
  assert.equal(entra(bueno), true);
  t += 1000;
  mal(bueno);
});

test("entrada: un acceso guardado con ?t= y la cookie ya puesta va a la dirección limpia; la cookie se renueva al abrir", async () => {
  const cookie = `trama=${token}`;
  for (const ruta of [`/?t=${token}`, "/?t=de-otra-instalacion", `/?e=${codigoEntrada(token)}`, "/?e=gastado"]) {
    const r = await pedirEn(pt, hostT, ruta, { cookie });
    assert.equal(r.codigo, 303, ruta.slice(0, 6));
    assert.equal(r.cabeceras.location, "/");
  }
  const renovada = async (c: string) => sesionDe(await pedirEn(pt, hostT, "/", { cookie: c }));
  const sesion = await renovada(cookie);
  assert.match(sesion, /^trama=[0-9a-f]{64}$/);
  assert.notEqual(sesion, cookie, "la cookie de antes (el token) entra y se cambia por una sesión");
  assert.equal(await renovada(sesion), sesion, "la misma, renovada");
});

test("sesiones: no sirven como token, sobreviven a un reinicio del motor y se cortan borrando el archivo, también los eventos abiertos", async () => {
  const carpeta = path.join(tmp, "config-sesiones");
  const env = { XDG_CONFIG_HOME: carpeta };
  const archivo = path.join(carpeta, "trama", "sesiones-web.json");
  const abrir = async () => {
    const s = await crearRemotoLocal({ ...opciones, latidoMs: 20 }, env).escuchar(0);
    after(() => s.closeAllConnections());
    return (s.address() as net.AddressInfo).port;
  };
  const en = (p: number, ruta: string, extra: http.OutgoingHttpHeaders = {}) => pedirEn(p, `localhost:${p}`, ruta, extra);
  const a = await abrir();
  const suToken = readFileSync(path.join(carpeta, "trama", "token"), "utf8").trim();
  const entrar = async (p: number) => sesionDe(await en(p, `/?e=${codigoEntrada(suToken)}`));
  const cookie = await entrar(a);
  const valor = cookie.slice("trama=".length);
  assert.equal((await en(a, `/?t=${valor}`)).codigo, 401, "en la dirección no entra");
  assert.equal((await en(a, `/?e=${codigoEntrada(valor)}`)).codigo, 401, "ni sirve para armar un código");
  assert.equal(statSync(archivo).mode & 0o777, 0o600);
  assert.ok(!readFileSync(archivo, "utf8").includes(valor), "en disco va sólo la huella");

  const b = await abrir();
  assert.equal((await en(b, "/", { cookie })).codigo, 200, "otro motor la reconoce");
  // Con los eventos ya abiertos: se cortan solos.
  const abiertos = await new Promise<http.IncomingMessage>((ok) => http.get({ host: "127.0.0.1", port: b, path: "/eventos?c=abcdef0123456789", headers: { host: `localhost:${b}`, cookie } }, ok));
  assert.equal(abiertos.statusCode, 200);
  const cortados = new Promise<void>((ok) => abiertos.on("error", () => {}).on("close", ok));
  abiertos.resume();
  rmSync(archivo);
  await cortados;
  for (const p of [a, b]) assert.equal((await en(p, "/", { cookie })).codigo, 401, "cortada");
  assert.equal((await en(b, "/", { cookie: await entrar(b) })).codigo, 200, "y se puede volver a entrar");
});

test("sesiones: revocar una deja las otras; vencen a los 30 días sin uso; otro token las corta; hay un tope", () => {
  let t = 1_800_000_000_000;
  const archivo = path.join(tmp, "sesiones", "s.json");
  const s = crearSesiones("uno", archivo, () => t);
  const [a, b] = [s.nueva(), s.nueva()];
  s.revocar(a);
  assert.deepEqual([s.vale(a), s.vale(b), s.vale(""), s.vale("uno")], [false, true, false, false]);
  t += COOKIE_S * 1000 - 1;
  assert.equal(s.vale(b), true, "usarla la renueva");
  t += COOKIE_S * 1000 - 1;
  assert.equal(crearSesiones("uno", archivo, () => t).vale(b), true);
  assert.equal(crearSesiones("dos", archivo, () => t).vale(b), false);
  t += COOKIE_S * 1000;
  assert.equal(s.vale(b), false);
  const c = s.nueva();
  t += 1;
  for (let i = 0; i < MAX_SESIONES; i++) s.nueva();
  assert.equal(s.vale(c), false);
  const d = s.nueva();
  s.revocarTodas();
  assert.equal(s.vale(d), false);
});

test("trama-motor url: código de un solo uso con un motor nuevo; a otro que contesta 401 no le manda la clave y pide reiniciar; la dirección pelada sin token", async () => {
  const guion = path.resolve("../motor/bin/trama-motor");
  const url = (puerto: number) =>
    new Promise<{ codigo: number; salida: string; error: string }>((ok) =>
      execFile("bash", [guion, "url"], { env: { PATH: process.env.PATH, HOME: tmp, XDG_CONFIG_HOME: config, TRAMA_PUERTO: String(puerto) }, windowsHide: true }, (e, salida, error) => ok({ codigo: e ? Number(e.code) : 0, salida: salida.trim(), error })),
    );
  const nuevo = await url(pt);
  assert.match(nuevo.salida, new RegExp(`^http://localhost:${pt}/\\?e=\\d{13}\\.[0-9a-f]{32}\\.[0-9a-f]{64}$`));
  assert.ok(!nuevo.salida.includes(token));
  assert.equal(nuevo.error, "");
  const ruta = nuevo.salida.slice(`http://localhost:${pt}`.length);
  assert.equal((await pedirEn(pt, hostT, ruta)).codigo, 303, "la cuenta de bash es la misma que la del motor");
  assert.equal((await pedirEn(pt, hostT, ruta)).codigo, 401);

  assert.equal((await url(port)).salida, `http://localhost:${port}/`, "TRAMA_TOKEN=0");

  // Un motor de antes, o cualquier otro programa que tomó el puerto: contesta 401 y anota todo lo que le llega.
  let vio = "";
  const deAntes = http.createServer((req, res) => ((vio += `${req.url} ${JSON.stringify(req.headers)}`), void res.writeHead(401, { "content-type": "text/html" }).end("Trama")));
  await new Promise<void>((ok) => deAntes.listen(0, "127.0.0.1", ok));
  try {
    const v = await url((deAntes.address() as net.AddressInfo).port);
    assert.deepEqual([v.codigo, v.salida], [1, ""]);
    assert.match(v.error, /trama-motor restart/);
    assert.ok(vio && ![vio, v.error].join().includes(token), "la clave no sale por ningún lado");
  } finally {
    deAntes.closeAllConnections();
    deAntes.close();
  }
});

test("token: con la cookie la página y /rpc andan; el Host sigue controlado", async () => {
  const cookie = `trama=${token}`;
  const p = await pedirEn(pt, hostT, "/", { cookie });
  assert.equal(p.codigo, 200);
  assert.match(p.cuerpo, /remoto\.js/);
  const r = await rpc({ cookie });
  assert.equal(r.codigo, 200);
  assert.deepEqual(JSON.parse(r.cuerpo), { ok: true, valor: { canal: "x:y" } });
  assert.equal((await pedirEn(pt, `evil.example:${pt}`, "/", { cookie })).codigo, 403);
});

test("TRAMA_TOKEN=0: como antes, sin cookie entra (el servidor del principio)", async () => {
  assert.equal((await pedir(`localhost:${port}`)).codigo, 200);
  assert.equal((await pedirEn(port, `localhost:${port}`, "/rpc", { "x-trama-cliente": "abcdef0123456789", origin: `http://localhost:${port}`, "content-type": "application/json" }, "POST", JSON.stringify({ canal: "x:y", args: [] }))).codigo, 200);
});

// Windows (plataforma simulada, sin tocar el disco): el instalador de Tailscale lo deja en Program Files, fuera del PATH de un servicio.
test("Windows: tailscale.exe se encuentra en Program Files\\Tailscale (también el x86); sin él, el nombre pelado", () => {
  const exe = "C:\\Program Files\\Tailscale\\tailscale.exe";
  const hay = (...fs: string[]) => (f: string) => fs.includes(f);
  const env = { PATH: "C:\\Windows\\System32", ProgramFiles: "C:\\Program Files" };
  assert.equal(resolverTailscale(env, "C:\\Users\\yo", hay(exe), "win32"), exe);
  assert.equal(resolverTailscale({ PATH: "" }, "C:\\Users\\yo", hay(exe), "win32"), exe, "sin ProgramFiles en el entorno, la carpeta de siempre");
  const x86 = "D:\\Programas (x86)\\Tailscale\\tailscale.exe";
  assert.equal(resolverTailscale({ PATH: "", "ProgramFiles(x86)": "D:\\Programas (x86)" }, "C:\\Users\\yo", hay(x86), "win32"), x86);
  assert.equal(resolverTailscale(env, "C:\\Users\\yo", hay(), "win32"), "tailscale");
  // Lo que ya está en el PATH o en la variable manda; en Linux no se miran las carpetas de Windows.
  const enPath = "C:\\Windows\\System32\\tailscale.exe";
  assert.equal(resolverTailscale(env, "C:\\Users\\yo", hay(exe, enPath), "win32"), enPath);
  assert.equal(resolverTailscale({ ...env, HILOS_TAILSCALE: "X:\\falso.exe" }, "C:\\Users\\yo", hay(exe), "win32"), "X:\\falso.exe");
  assert.equal(resolverTailscale({ PATH: "" }, "/home/yo", hay(exe), "linux"), "tailscale");
  // La detección de Ajustes usa lo mismo.
  assert.equal(capacidades(env, "C:\\Users\\yo", hay(exe), "win32").tailscale, true);
  assert.equal(capacidades(env, "C:\\Users\\yo", hay(), "win32").tailscale, false);
});
