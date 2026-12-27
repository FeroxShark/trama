// El acceso desde el celular (electron/remoto-armar.ts) con el servidor de verdad en 127.0.0.1 y un `tailscale` falso: cada equipo
// es la IP que dice X-Forwarded-For (como detrás de `tailscale serve`). El permiso va por la identidad fija del equipo y no sólo por
// su nombre, y lo que se quita editando `remoto.json` a mano se corta enseguida (un archivo a medio escribir no corta a nadie).
import { after, test as suelto } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { testPosix as test } from "./plataforma.ts";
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

const tmp = carpetaTemporal("trama-identidad-");
after(() => rmSync(tmp, { recursive: true, force: true }));
// El servidor mantiene vivo el proceso: si una prueba falla antes de apagarlo, igual termina (con el código que corresponda).
// espera-justificada: da tiempo al runner antes de forzar la salida del proceso
after(() => void setTimeout(() => process.exit(), 200).unref());

const puerto = await new Promise<number>((ok) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => {
    const p = (s.address() as net.AddressInfo).port;
    s.close(() => ok(p));
  });
});

const IP_CEL = "192.0.2.10";
/** Otro equipo de la misma cuenta que se quedó con el nombre `cel`. */
const IP_OTRO = "192.0.2.11";
const IP_LAPTOP = "192.0.2.12";
const nodo = (nombre: string, id: string) => JSON.stringify({ Node: { Name: `${nombre}.x.ts.net.`, User: 1, StableID: id } });
const tailscale = path.join(tmp, "tailscale");
writeFileSync(
  tailscale,
  `#!/bin/sh
case "$1 $3" in
  "status "*) echo '{"BackendState":"Running","MagicDNSSuffix":"x.ts.net.","Self":{"TailscaleIPs":["127.0.0.1"],"DNSName":"maquina.x.ts.net.","UserID":1}}' ;;
  "whois ${IP_CEL}") echo '${nodo("cel", "nCel11111111CNTRL")}' ;;
  "whois ${IP_OTRO}") echo '${nodo("cel", "nOtro2222222CNTRL")}' ;;
  "whois ${IP_LAPTOP}") echo '${nodo("laptop", "nLap33333333CNTRL")}' ;;
  *) exit 1 ;;
esac
`,
);
const ip = path.join(tmp, "ip-falso");
writeFileSync(ip, "#!/bin/sh\nexec sleep 600\n");
chmodSync(tailscale, 0o755);
chmodSync(ip, 0o755);
const estado = path.join(tmp, "estado");
mkdirSync(estado);
const remotoJson = path.join(estado, "remoto.json");
const anotar = (...dispositivos: string[]) => writeFileSync(remotoJson, JSON.stringify({ version: 1, puerto, dispositivos }));
anotar("cel", "laptop");

// El entorno va antes de importar nada del motor: tailnet.ts resuelve el binario de `tailscale` al cargarse.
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
});
const nucleo = await import("../electron/nucleo.ts");
const { armarRemoto } = await import("../electron/remoto-armar.ts");
nucleo.armarNucleo();
const manejador = (canal: string) => new Map(nucleo.manejadoresAnotados()).get(canal)!;
const ventana = { sender: {} };
armarRemoto({ dist: path.join(tmp, "dist"), preload: path.join(tmp, "preload.cjs"), consulta: () => ({}) });

function abrir(de: string, ruta: string) {
  const req = http.request({ host: "127.0.0.1", port: puerto, path: ruta, headers: { host: "maquina.x.ts.net", "x-forwarded-for": de }, agent: false });
  const res = new Promise<http.IncomingMessage>((ok, mal) => {
    req.on("response", ok);
    req.on("error", mal);
  });
  req.end();
  return { req, res };
}

/** El código con que contesta un pedido del equipo `de` (403: no entra; 0: no hay servidor). Adentro puede ser 404 (no hay `dist`). */
async function codigo(de: string): Promise<number> {
  try {
    const r = await abrir(de, "/manifest.webmanifest").res;
    r.resume();
    return r.statusCode ?? 0;
  } catch {
    return 0;
  }
}
const entra = async (de: string) => {
  const c = await codigo(de);
  return c !== 403 && c !== 0;
};

async function flujo(de: string, cliente: string) {
  const { req, res } = abrir(de, `/eventos?c=${cliente}`);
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

type Estado = { cambiados?: string[] };

test("otro equipo que toma el nombre de uno permitido no entra", { timeout: 30_000 }, async () => {
  await esperarHasta(() => entra(IP_CEL), { tope: 15_000 });
  assert.equal(await entra(IP_OTRO), false, "mismo nombre, otra identidad");
  assert.equal(await entra(IP_CEL), true, "el de siempre sigue entrando");
  assert.equal(await entra(IP_LAPTOP), true);
});

test("Ajustes dice cuál cambió de identidad y con un toque lo vuelve a permitir", { timeout: 30_000 }, async () => {
  const cambiados = async () => ((await manejador("remoto:leer")(ventana)) as Estado).cambiados;
  assert.deepEqual(await cambiados(), [], "el de siempre volvió a entrar: no hay nada que avisar");
  assert.equal(await entra(IP_OTRO), false);
  assert.deepEqual(await cambiados(), ["cel"]);
  const r = (await manejador("remoto:permitir")(ventana, "cel")) as Estado;
  assert.deepEqual(r.cambiados, []);
  assert.equal(await entra(IP_OTRO), true, "el permitido ahora");
  assert.equal(await entra(IP_CEL), false, "el anterior ya no");
});

test("quitar un equipo editando remoto.json a mano corta enseguida", { timeout: 30_000 }, async () => {
  assert.equal(await entra(IP_LAPTOP), true);
  const f = await flujo(IP_LAPTOP, "cccccccc00000003");
  anotar("cel");
  await esperarHasta(() => f.cortado, { tope: 10_000 });
  await esperarHasta(async () => (await codigo(IP_LAPTOP)) === 403, { tope: 10_000 });
  await esperarHasta(() => entra(IP_OTRO), { tope: 10_000 });
});

test("un remoto.json a medio escribir no deja afuera a nadie; apagarlo a mano sí corta", { timeout: 30_000 }, async () => {
  writeFileSync(remotoJson, '{"version":1,"puerto":');
  // espera-justificada: comprueba que el archivo roto, ya visto por el vigía (mira cada 1 s), no corte nada
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(await entra(IP_OTRO), true);
  writeFileSync(remotoJson, "{}");
  await esperarHasta(async () => (await codigo(IP_OTRO)) === 0, { tope: 10_000 });
});

// Lo que falta o está roto no puede dejar afuera a nadie que hoy entra: ahí vale el nombre.
suelto("la identidad anotada: sin dato, sin archivo o con el archivo roto entra", async () => {
  const { crearNodos } = await import("../electron/celular-nodos.ts");
  const archivo = path.join(tmp, "nodos", "celular-nodos.json");
  const nodos = crearNodos(archivo);
  assert.equal(nodos.admite("cel", undefined), true, "Tailscale no la informa y no había archivo");
  assert.equal(nodos.admite("cel", "nA"), true);
  assert.equal(nodos.admite("cel", undefined), true, "Tailscale dejó de informarla");
  assert.equal(crearNodos(archivo).admite("cel", "nB"), false, "queda guardada entre corridas");
  for (const roto of ["{", "null", '{"version":2}', '{"version":1,"equipos":{"cel":null}}', '{"version":1,"equipos":{"cel":{"nodo":7}}}']) {
    writeFileSync(archivo, roto);
    assert.equal(nodos.admite("cel", "nB"), true, roto);
  }
  assert.equal(nodos.admite("cel", "nA"), false, "y vuelve a quedar anotada");
  nodos.olvidar([]);
  assert.equal(nodos.admite("cel", "nA"), true, "quitado y vuelto a agregar empieza de cero");
  // Un archivo que no se puede leer (acá, una carpeta) no se exige ni se pisa.
  const ilegible = path.join(tmp, "ilegible");
  mkdirSync(ilegible);
  assert.equal(crearNodos(ilegible).admite("cel", "nA"), true);
});
