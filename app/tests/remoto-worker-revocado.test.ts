// Pedazo 3 (docs/diseno/workers-en-otra-maquina.md, §5): el motor cumple la revocación que escribe
// Panel Casa en `$HILOS_STATE/workers-revocados.json`. El servidor de verdad en 127.0.0.1 con un
// `tailscale` falso: cada equipo es la IP que dice X-Forwarded-For (como detrás de `tailscale serve`).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { testPosix } from "./plataforma.ts";
import { esperarHasta } from "./esperar.ts";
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

const tmp = carpetaTemporal("trama-revocado-");
after(() => rmSync(tmp, { recursive: true, force: true }));

// El entorno va antes de importar nada del motor: tailnet.ts resuelve el binario de `tailscale` al cargarse.
const tailscale = path.join(tmp, "tailscale");
const ip = path.join(tmp, "ip-falso");
const estado = path.join(tmp, "estado");
Object.assign(process.env, {
  HOME: path.join(tmp, "home"),
  HILOS_STATE: estado,
  HILOS_SESIONES: path.join(tmp, "sesiones"),
  CLAUDE_CONFIG_DIR: path.join(tmp, "claude"),
  PA_STATE: path.join(tmp, "pa"),
  HILOS_PA: path.join(import.meta.dirname, "..", "scripts", "pa-falso.sh"),
  HILOS_CLAUDE: path.join(import.meta.dirname, "..", "scripts", "claude-falso.mjs"),
  HILOS_HISTORIAL: "0",
  HILOS_TAILSCALE: tailscale,
  HILOS_IP: ip,
  TRAMA_WORKERS_REMOTOS: "1",
});
const { crearRemoto, lectorRevocados, REVOCADOS_ARCHIVO } = await import("../electron/remoto.ts");
const dist = path.join(tmp, "dist");
mkdirSync(dist);
writeFileSync(path.join(dist, "index.html"), "<html><head></head><body></body></html>");

const NODO_LAPTOP = "nLap22222222CNTRL";
const NODO_CEL = "nCel33333333CNTRL";
const IP_LAPTOP = "192.0.2.9";
const IP_CEL = "192.0.2.10";

/** Como lo escribe el agente de Panel Casa (`revocar_nodos`): entero, aparte y renombrado. */
function revocar(archivo: string, ...ids: string[]) {
  const nodos = ids.map((nodo) => ({ nodo, maquina: "laptop", desde: 1, origen: "panel-casa" }));
  writeFileSync(`${archivo}.tmp`, JSON.stringify({ version: 1, nodos }));
  renameSync(`${archivo}.tmp`, archivo);
}

type Pedido = { ip: string; puerto: number; host: string; ruta: string; metodo?: string; cabeceras?: Record<string, string> };

function abrir(p: Pedido): { req: http.ClientRequest; res: Promise<http.IncomingMessage> } {
  const req = http.request({
    host: "127.0.0.1",
    port: p.puerto,
    path: p.ruta,
    method: p.metodo ?? "GET",
    headers: { host: p.host, "x-forwarded-for": p.ip, ...p.cabeceras },
    agent: false,
  });
  const res = new Promise<http.IncomingMessage>((ok, mal) => {
    req.on("response", ok);
    req.on("error", mal);
  });
  return { req, res };
}

/** Un pedido entero; `codigo: 0` si la conexión se cortó sin respuesta. */
async function pedir(p: Pedido, cuerpo?: string): Promise<{ codigo: number; cuerpo: string }> {
  const { req, res } = abrir(p);
  req.end(cuerpo);
  try {
    const r = await res;
    let texto = "";
    r.setEncoding("utf8");
    for await (const d of r) texto += d;
    return { codigo: r.statusCode ?? 0, cuerpo: texto };
  } catch {
    return { codigo: 0, cuerpo: "" };
  }
}

const rpc = (base: Omit<Pedido, "ruta">, canal: string) =>
  pedir(
    {
      ...base,
      ruta: "/rpc",
      metodo: "POST",
      cabeceras: { "content-type": "application/json", origin: `http://${base.host}`, "x-trama-cliente": "abcdef0123456789" },
    },
    JSON.stringify({ canal, args: [] }),
  );

/** Un flujo SSE abierto: lo que fue llegando y si ya lo cortaron. */
async function flujo(base: Omit<Pedido, "ruta">, cliente: string) {
  const { req, res } = abrir({ ...base, ruta: `/eventos?c=${cliente}` });
  req.end();
  const r = await res;
  assert.equal(r.statusCode, 200);
  const f = { texto: "", cortado: false, cerrar: () => void req.destroy() };
  r.setEncoding("utf8");
  r.on("data", (d) => (f.texto += d));
  r.on("error", () => {});
  r.on("close", () => (f.cortado = true));
  await esperarHasta(() => f.texto.includes("event: hola"));
  return f;
}

test("el archivo de revocados: sin él nadie está revocado; ilegible o desconocido corta a todos", () => {
  const archivo = path.join(tmp, "lector.json");
  const revocado = lectorRevocados(archivo);
  assert.equal(revocado(NODO_LAPTOP), false);
  assert.equal(revocado(undefined), false);
  revocar(archivo, NODO_LAPTOP);
  assert.equal(revocado(NODO_LAPTOP), true);
  assert.equal(revocado(NODO_CEL), false);
  // Con revocaciones, un nodo sin identidad estable no se puede descartar: no pasa.
  assert.equal(revocado(undefined), true);
  assert.equal(lectorRevocados(archivo)(NODO_LAPTOP), true, "se comprueba al arrancar");
  writeFileSync(archivo, JSON.stringify({ version: 1, nodos: [NODO_LAPTOP] }));
  assert.deepEqual([revocado(NODO_LAPTOP), revocado(NODO_CEL)], [true, false], "el nodo suelto también vale");
  for (const malo of ["{", '{"version":2,"nodos":[]}', '{"version":1,"nodos":{}}', '{"version":1,"nodos":[{"maquina":"laptop"}]}']) {
    writeFileSync(archivo, malo);
    assert.equal(revocado(NODO_CEL), true, malo);
  }
  rmSync(archivo);
  assert.equal(revocado(NODO_CEL), false);
});

test("no despacha ni entrega nada a un nodo revocado a mitad de camino", async (t) => {
  const archivo = path.join(tmp, "camino.json");
  const lector = lectorRevocados(archivo);
  const llamadas: string[] = [];
  let soltar: () => void = () => {};
  const remoto = crearRemoto({
    dist,
    preload: path.join(tmp, "preload.cjs"),
    nombres: ["trama.test"],
    propias: ["127.0.0.1"],
    entra: async () => true,
    revocado: (ip) => lector(ip === IP_LAPTOP ? NODO_LAPTOP : NODO_CEL),
    async llamar(canal) {
      llamadas.push(canal);
      if (canal === "cosa:lenta") await new Promise<void>((ok) => (soltar = ok));
      return "secreto";
    },
    consulta: () => ({}),
    seFue: () => {},
    changelog: "",
    latidoMs: 60_000,
  });
  const servidor = await remoto.escuchar("127.0.0.1", 0);
  t.after(() => (servidor.closeAllConnections(), servidor.close()));
  const puerto = (servidor.address() as net.AddressInfo).port;
  const laptop = { ip: IP_LAPTOP, puerto, host: "trama.test" };
  const cel = { ip: IP_CEL, puerto, host: "trama.test" };

  const fLaptop = await flujo(laptop, "aaaaaaaa00000001");
  const fCel = await flujo(cel, "bbbbbbbb00000002");
  const lenta = rpc(laptop, "cosa:lenta");
  await esperarHasta(() => llamadas.includes("cosa:lenta"));
  // Un cuerpo que termina de llegar después de la revocación no se despacha.
  const aMedias = abrir({
    ...laptop,
    ruta: "/rpc",
    metodo: "POST",
    cabeceras: { "content-type": "application/json", origin: "http://trama.test", "x-trama-cliente": "abcdef0123456789" },
  });
  const respuestaAMedias = aMedias.res.then((r) => r.statusCode, () => 0);
  await new Promise<void>((ok) => aMedias.req.write('{"canal":"cosa:tarde",', () => ok()));

  revocar(archivo, NODO_LAPTOP);
  // Sin esperar al vigía: avisar algo ya corta antes de escribirle al revocado.
  remoto.difundir("cosa:cambio", "dato-despues");
  await esperarHasta(() => fLaptop.cortado && fCel.texto.includes("dato-despues"));
  assert.ok(!fLaptop.texto.includes("dato-despues"));
  assert.equal(fCel.cortado, false);

  aMedias.req.end('"args":[]}');
  soltar();
  assert.equal((await lenta).cuerpo.includes("secreto"), false);
  assert.notEqual(await respuestaAMedias, 200);
  assert.ok(!llamadas.includes("cosa:tarde"));
  fCel.cerrar();
});

testPosix("armarRemoto: revocar corta el SSE y toda la entrada del nodo, y los demás siguen", { timeout: 30_000 }, async () => {
  const puerto = await new Promise<number>((ok) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => ok(p));
    });
  });
  const nodo = (nombre: string, id: string) =>
    JSON.stringify({ Node: { Name: `${nombre}.x.ts.net.`, User: 1, StableID: id } });
  writeFileSync(
    tailscale,
    `#!/bin/sh
case "$1 $3" in
  "status "*) echo '{"BackendState":"Running","MagicDNSSuffix":"x.ts.net.","Self":{"TailscaleIPs":["127.0.0.1"],"DNSName":"maquina.x.ts.net.","UserID":1}}' ;;
  "whois ${IP_LAPTOP}") echo '${nodo("laptop", NODO_LAPTOP)}' ;;
  "whois ${IP_CEL}") echo '${nodo("cel", NODO_CEL)}' ;;
  *) exit 1 ;;
esac
`,
  );
  writeFileSync(ip, "#!/bin/sh\nexec sleep 600\n");
  chmodSync(tailscale, 0o755);
  chmodSync(ip, 0o755);
  mkdirSync(estado);
  writeFileSync(path.join(estado, "remoto.json"), JSON.stringify({ version: 1, puerto, dispositivos: ["laptop", "cel"] }));

  const { armarRemoto, revocacionDeWorkers } = await import("../electron/remoto-armar.ts");
  const { difundir } = await import("../electron/nucleo.ts");

  // Con la capacidad apagada (por defecto) nadie mira el archivo.
  assert.equal(revocacionDeWorkers({}, estado), null);

  armarRemoto({ dist, preload: path.join(tmp, "preload.cjs"), consulta: () => ({}) });
  const base = { puerto, host: "maquina.x.ts.net" };
  const laptop = { ...base, ip: IP_LAPTOP };
  const cel = { ...base, ip: IP_CEL };
  await esperarHasta(async () => (await pedir({ ...cel, ruta: "/" })).codigo === 200, { tope: 15_000 });
  assert.equal((await pedir({ ...laptop, ruta: "/" })).codigo, 200);
  assert.equal((await rpc(laptop, "maquina:saludo")).codigo, 200);

  const fLaptop = await flujo(laptop, "cccccccc00000003");
  const fCel = await flujo(cel, "dddddddd00000004");

  revocar(path.join(estado, REVOCADOS_ARCHIVO), NODO_LAPTOP);
  // Nadie pide ni avisa nada: lo tiene que notar solo.
  await esperarHasta(() => fLaptop.cortado, { tope: 10_000 });
  assert.equal(fCel.cortado, false);

  assert.equal((await pedir({ ...laptop, ruta: "/" })).codigo, 403);
  assert.equal((await pedir({ ...laptop, ruta: "/eventos?c=cccccccc00000003" })).codigo, 403);
  assert.equal((await rpc(laptop, "maquina:saludo")).codigo, 403);

  assert.equal((await rpc(cel, "maquina:saludo")).codigo, 200);
  difundir("cosa:cambio", "sigue-llegando");
  await esperarHasta(() => fCel.texto.includes("sigue-llegando"));
  fCel.cerrar();
  // Apaga el servidor para que el proceso del test termine.
  writeFileSync(path.join(estado, "remoto.json"), "{}");
});
