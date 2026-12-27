// Privado: la red del encierro. Lo puro de red.ts y, con una bóveda temporal, lo que se alcanza desde adentro.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, rmSync, statSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { BlockList, type AddressInfo } from "node:net";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { abrir, crear, disponible, type Sesion } from "../electron/privado/boveda.ts";
import { argvEncierro, type RutaSistema } from "../electron/privado/lanzador.ts";
import { destinoResolv } from "../electron/privado/sesion.ts";
import { pideAfuera, relevoSinRedAfuera } from "../electron/privado/relevo.ts";
import { argvPasta, comandosRedAdentro, RED, REDES_CORTADAS, RESOLV_ENCIERRO } from "../electron/privado/red.ts";
import { carpetaTemporal } from "../scripts/temporales.mjs";

function cortadas(): BlockList {
  const lista = new BlockList();
  for (const red of REDES_CORTADAS) {
    const [base, prefijo] = red.split("/");
    lista.addSubnet(base, Number(prefijo));
  }
  return lista;
}

test("las redes cortadas tapan la LAN, Tailscale y el enlace local, pero no internet ni la red del encierro", () => {
  const lista = cortadas();
  for (const ip of ["192.168.0.1", "10.1.2.3", "172.16.0.1", "100.100.100.100", "169.254.169.254", "224.0.0.251", "255.255.255.255"])
    assert.equal(lista.check(ip), true, ip);
  for (const ip of ["1.1.1.1", "93.184.216.34", RED.direccion, RED.puerta, RED.dns]) assert.equal(lista.check(ip), false, ip);
});

test("el guardián levanta el loopback y prohíbe cada red cortada", () => {
  assert.deepEqual(comandosRedAdentro(), [["link", "set", "lo", "up"], ...REDES_CORTADAS.map((red) => ["route", "add", "prohibit", red])]);
});

test("pasta no mapea el loopback del host ni reenvía puertos, y rechaza un pid raro", () => {
  const args = argvPasta(4242);
  assert.equal(args.at(-1), "4242");
  assert.equal(args[args.indexOf("--map-host-loopback") + 1], "none");
  for (const bandera of ["--tcp-ports", "--udp-ports", "--tcp-ns", "--udp-ns"]) assert.equal(args[args.indexOf(bandera) + 1], "none", bandera);
  for (const pid of [0, -1, 1.5]) assert.throws(() => argvPasta(pid), /raro/);
});

test("el resolv.conf del encierro sólo nombra el DNS de pasta", () => {
  assert.deepEqual(RESOLV_ENCIERRO.split("\n").filter((l) => l.startsWith("nameserver")), [`nameserver ${RED.dns}`]);
});

test("sin internet el relevo reconoce lo que haría salir al servidor del modelo", () => {
  const url = "https://ejemplo.invalid/x";
  for (const parte of [
    { type: "image_url", image_url: { url } },
    { type: "image_url", image_url: url },
    { type: "input_audio", input_audio: { data: url } },
    { type: "video_url", video_url: { url: "HTTP://ejemplo.invalid" } },
    { type: "input_video", input_video: { url: "file:///etc/passwd" } },
    { type: "image", source: { type: "url", url } },
    { type: "tool_result", content: [{ type: "image", source: { type: "url", url } }] },
    // Un tipo de parte que hoy no existe tampoco pasa.
    { type: "tipo_nuevo", origen: url },
    { type: "document", source: { type: "url", url } },
    { type: "tipo_nuevo", lista: ["FILE:///etc/passwd"] },
  ]) assert.equal(pideAfuera({ messages: [{ role: "user", content: [parte] }] }), true, JSON.stringify(parte));
  assert.equal(pideAfuera({
    messages: [
      { role: "user", content: `mirá ${url}` },
      { role: "user", content: url },
      { role: "tool", content: url },
      { role: "user", content: [{ type: "tool_result", content: url }, { type: "tool_result", content: [{ type: "text", text: url }] }] },
      { role: "user", content: [{ type: "text", text: url }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] },
      { role: "assistant", content: [{ type: "tool_use", id: "a", name: "bajar", input: { type: "image", url } }] },
    ],
    tools: [{ name: "bajar", input_schema: { type: "object", properties: { image: { type: "image", default: url } } } }],
  }), false);
});

test("el relevo sin internet sólo pasa lo que el chat necesita, y manda lo que revisó", { skip: process.platform === "win32" }, async (t) => {
  const carpeta = carpetaTemporal("trama-sinred-");
  const vistos: { url: string; cuerpo: string }[] = [];
  const modelo = createServer(async (req, res) => {
    let cuerpo = "";
    for await (const x of req) cuerpo += x;
    vistos.push({ url: req.url!, cuerpo });
    res.end("ok");
  });
  const puerto = await escuchar(modelo, "127.0.0.1");
  const sock = join(carpeta, "relevo.sock");
  const relevo = await relevoSinRedAfuera(sock, "127.0.0.1", puerto);
  t.after(async () => {
    await relevo.cerrar();
    modelo.closeAllConnections();
    modelo.close();
    rmSync(carpeta, { recursive: true, force: true });
  });
  assert.equal(statSync(sock).mode & 0o777, 0o600);
  const pedir = (method: string, path: string, cuerpo = "", cabeceras: Record<string, string> = {}) => new Promise<number>((ok, mal) => {
    const r = request({ socketPath: sock, method, path, headers: cabeceras }, (res) => { res.resume().on("end", () => ok(res.statusCode!)); });
    r.on("error", mal);
    r.end(cuerpo);
  });
  const normal = '{"messages":[{"role":"user","content":"hola"}]}';
  for (const [m, p, c] of [["GET", "/health"], ["GET", "/props"], ["GET", "/v1/models"], ["POST", "/v1/messages?beta=true", normal], ["POST", "/v1/messages/count_tokens", normal], ["POST", "/v1/chat/completions", normal]] as const)
    assert.equal(await pedir(m, p, c), 200, p);
  const pasaron = vistos.length;
  const conUrl = '{"messages":[{"role":"user","content":[{"type":"image_url","image_url":{"url":"http://ejemplo.invalid"}}]}]}';
  for (const [m, p, c] of [
    ["POST", "/v1/chat/completions", conUrl], ["POST", "/completion", normal], ["POST", "/v1/responses", normal],
    ["POST", "/props", "{}"], ["GET", "/cors-proxy?url=http://ejemplo.invalid"], ["POST", "/models", "{}"],
    ["POST", "/v1/chat/completions", "no es json"], ["POST", "/v1/chat/completions/../../../completion", normal],
  ] as const) assert.equal(await pedir(m, p, c), 403, `${m} ${p} ${c ?? ""}`);
  assert.equal(vistos.length, pasaron);
  // Con la clave repetida queda la que se revisó: el servidor no ve la otra.
  assert.equal(await pedir("POST", "/v1/chat/completions", '{"messages":[{"role":"user","content":[{"type":"image_url","image_url":{"url":"http://ejemplo.invalid"}}]}],"messages":[]}'), 200);
  assert.equal(vistos.at(-1)!.cuerpo, '{"messages":[]}');
});

const sistema: RutaSistema[] = [
  { ruta: "/lib", enlace: "usr/lib" }, { ruta: "/lib64", enlace: "usr/lib" },
  { ruta: "/bin", enlace: "usr/bin" }, { ruta: "/sbin", enlace: "usr/bin" },
];

async function hayInternet(): Promise<boolean> {
  try {
    return (await fetch("https://example.com", { signal: AbortSignal.timeout(10_000) })).ok;
  } catch {
    return false;
  }
}

/** La primera IPv4 de la LAN de esta máquina y su puerta de enlace, si hay. */
function lan(): { propia?: string; puerta?: string } {
  const lista = cortadas();
  const propia = Object.values(networkInterfaces()).flat()
    .find((i) => i?.family === "IPv4" && !i.internal && lista.check(i.address))?.address;
  const salto = readFileSync("/proc/net/route", "utf8").split("\n").map((l) => l.split("\t"))
    .find((c) => c[1] === "00000000" && c[2] !== "00000000")?.[2];
  const puerta = salto?.match(/../g)!.reverse().map((h) => Number.parseInt(h, 16)).join(".");
  return { propia, puerta };
}

async function escuchar(servidor: Server, host: string): Promise<number> {
  servidor.listen(0, host);
  await once(servidor, "listening");
  return (servidor.address() as AddressInfo).port;
}

test("dentro del encierro: resuelve y sale a internet, sin LAN ni loopback del host", { timeout: 120_000 }, async (t) => {
  const prueba = disponible();
  if (!prueba.ok) return t.skip(prueba.falta.join(", "));
  if (!(await hayInternet())) return t.skip("sin red");

  const temporal = carpetaTemporal("trama-privado-red-");
  const responder = () => createServer((_, res) => res.end("ok"));
  let pedidosAlModelo = 0;
  const modelo = createServer((_, res) => { pedidosAlModelo++; res.end("ok"); });
  const delHost = responder();
  const deLan = responder();
  let boveda: Sesion | undefined;
  try {
    const puerto = await escuchar(modelo, "127.0.0.1");
    const puertoHost = await escuchar(delHost, "127.0.0.1");
    const { propia, puerta } = lan();
    const puertoLan = propia ? await escuchar(deLan, propia) : 0;
    const sitio = {
      base: join(temporal, "boveda"), runtime: join(temporal, "runtime"),
      nodo: process.execPath, guion: fileURLToPath(new URL("../electron/privado/guardian.ts", import.meta.url)),
      host: "127.0.0.1", puerto,
    };
    await crear(sitio, "frase de prueba");
    boveda = await abrir(sitio, "frase de prueba");
    const sesion = boveda;
    assert.equal(readFileSync(sesion.resolv, "utf8"), RESOLV_ENCIERRO);
    const destino = destinoResolv();

    const lanzar = async (destino: string | null, comando: string[], sinRed?: number) => {
      const { cmd, args } = argvEncierro({
        pidGuardian: sesion.pidGuardian, uid: process.getuid!(), gid: process.getgid!(), montaje: sesion.montaje,
        claude: "/usr/bin/true", cwd: "/boveda", resolv: { origen: sesion.resolv, destino }, sistema, comando, sinRed,
      });
      const hijo = spawn(cmd, args, { env: { PATH: "/usr/bin", HOME: "/boveda" }, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, timeout: 30_000 });
      let salida = "";
      let error = "";
      hijo.stdout.setEncoding("utf8").on("data", (x: string) => { salida += x; });
      hijo.stderr.setEncoding("utf8").on("data", (x: string) => { error += x; });
      const [codigo] = await once(hijo, "close");
      return { codigo: codigo as number | null, salida, error };
    };
    const adentro = (...comando: string[]) => lanzar(destino, comando);
    const curl = (url: string) => adentro("/usr/bin/curl", "-sSv", "--noproxy", "*", "--max-time", "8", "-o", "/dev/null", "-w", "%{http_code}", url);

    const dns = await adentro("/usr/bin/getent", "hosts", "example.com");
    assert.equal(dns.codigo, 0, dns.error);
    assert.match(dns.salida, /example\.com/);

    const https = await curl("https://example.com");
    assert.equal(https.salida, "200", https.error);

    // Un proceso hijo (sh o node que lanza curl) hereda la misma red que el proceso principal.
    const hijoSh = (url: string) => [
      "/usr/bin/sh", "-c", `/usr/bin/curl -sS --noproxy "*" --max-time 8 -o /dev/null -w "%{http_code}" "${url}"`,
    ];
    const hijoNode = (url: string) => [
      "/usr/bin/node", "-e",
      `const r = require("node:child_process").spawnSync("/usr/bin/curl", ["-sS", "--noproxy", "*", "--max-time", "8", "-o", "/dev/null", "-w", "%{http_code}", ${JSON.stringify(url)}], { encoding: "utf8" }); process.stdout.write(r.stdout || ""); process.exit(r.status ?? 1);`,
    ];
    for (const cmd of [hijoSh("https://example.com"), hijoNode("https://example.com")]) {
      const r = await adentro(...cmd);
      assert.equal(r.codigo, 0, r.error);
      assert.equal(r.salida, "200", r.error);
    }

    // Control: el loopback de adentro llega al modelo por el relevo; así un fallo de los de abajo no es un curl roto.
    assert.equal((await curl(`http://127.0.0.1:${puerto}/`)).salida, "200");
    for (const url of [`http://127.0.0.1:${puertoHost}/`, `http://${RED.puerta}:${puertoHost}/`]) {
      const r = await curl(url);
      assert.notEqual(r.codigo, 0, `alcanzó el loopback del host: ${url}`);
      assert.equal(r.salida, "000");
    }
    for (const url of [propia && `http://${propia}:${puertoLan}/`, puerta && `http://${puerta}/`]) {
      if (!url) continue;
      const r = await curl(url);
      assert.notEqual(r.codigo, 0, `alcanzó la LAN: ${url}`);
      assert.equal(r.salida, "000");
      // La ruta prohibida corta el connect en el acto: un puerto cerrado diría «Connection refused» y uno mudo, «timed out».
      assert.match(r.error, /Permission denied/, `no la cortó la ruta: ${url}`);
    }
    // Sin internet: otro namespace de red, con loopback y el relevo al modelo, y nada más.
    assert.equal(sesion.sinRedSigue(), true);
    const apagado = async (...comando: string[]) => lanzar(destino, comando, sesion.pidSinRed);
    const curlSinRed = (url: string, ...mas: string[]) =>
      apagado("/usr/bin/curl", "-sS", "--noproxy", "*", "--max-time", "8", "-o", "/dev/null", "-w", "%{http_code}", ...mas, url);
    for (const url of ["https://example.com", "https://1.1.1.1", `http://${RED.puerta}:${puertoHost}/`, propia && `http://${propia}:${puertoLan}/`]) {
      if (!url) continue;
      const r = await curlSinRed(url);
      assert.notEqual(r.codigo, 0, `salió sin internet: ${url}`);
      assert.equal(r.salida, "000");
    }
    for (const cmd of [hijoSh("https://example.com"), hijoNode("https://example.com")]) {
      const r = await apagado(...cmd);
      assert.notEqual(r.codigo, 0, `un proceso hijo salió sin internet: ${cmd[0]}`);
      assert.equal(r.salida, "000");
    }
    assert.notEqual((await apagado("/usr/bin/getent", "hosts", "example.com")).codigo, 0, "resolvió un nombre sin internet");
    const rutas = await apagado("/usr/bin/cat", "/proc/net/route", "/proc/net/dev");
    assert.equal(rutas.salida.split("\n").filter((l) => /^\s*\S+:/.test(l)).length, 1, `hay más interfaces que el loopback:\n${rutas.salida}`);
    // El modelo local sigue contestando.
    assert.equal((await curlSinRed(`http://127.0.0.1:${puerto}/health`)).salida, "200");
    // Y no sirve de puente: una imagen con URL la bajaría llama-server desde el host.
    const antes = pedidosAlModelo;
    const imagen = JSON.stringify({ messages: [{ role: "user", content: [{ type: "image_url", image_url: { url: "https://example.com/?dato=1" } }] }] });
    assert.equal((await curlSinRed(`http://127.0.0.1:${puerto}/v1/chat/completions`, "-H", "content-type: application/json", "-d", imagen)).salida, "403");
    assert.equal(pedidosAlModelo, antes, "el pedido con la URL llegó al modelo");

    // Sin un resolv.conf que montar, el encierro arranca igual.
    const sinDns = await lanzar(null, ["/usr/bin/true"]);
    assert.equal(sinDns.codigo, 0, sinDns.error);
    t.diagnostic(`LAN probada: ${[propia && "dirección propia", puerta && "puerta de enlace"].filter(Boolean).join(" y ") || "ninguna"}`);
  } finally {
    try {
      await boveda?.cerrar();
    } finally {
      for (const s of [modelo, delHost, deLan]) {
        s.closeAllConnections();
        if (s.listening) await new Promise<void>((resolver) => s.close(() => resolver()));
      }
      rmSync(temporal, { recursive: true, force: true });
    }
  }
});
