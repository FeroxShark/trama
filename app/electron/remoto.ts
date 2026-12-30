// trama por red: el mismo frontend que carga la ventana, servido por HTTP para abrirlo desde el
// celular por Tailscale. Quien llega acá maneja agentes que corren comandos en esta máquina, así que:
//  - se escucha SÓLO en las IPs de Tailscale de esta máquina (nunca 0.0.0.0, nunca la LAN);
//  - cada pedido tiene que venir de un dispositivo del usuario anotado en `remoto.json` (la identidad
//    la dice Tailscale por la IP de origen, electron/tailnet.ts); sin eso no se entrega nada, ni la página;
//  - el `Host` tiene que ser uno de los nombres de esta máquina (DNS rebinding) y lo que no es
//    abrir la página tiene que venir de la página misma (`Origin`, `Sec-Fetch-Site`: CSRF).
// Apagado salvo que exista `remoto.json` en el estado propio (docs/remoto.md).
// Los pedidos van por POST /rpc a los mismos manejadores del IPC; lo que el main avisa, por
// Server-Sent Events (/eventos), numerado: quien se reconecta recibe lo que se perdió.
// Sin `electron`: lo prueba tests/remoto.test.ts.
import { randomBytes } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { codificacionDe, comprimir, comprimirBase64, COMPRIMIR_DESDE, enTurno, esBase64, type Codificacion, type Compresor } from "./comprimir.ts";
import { escapar, icono, iconoPng, manifest, type Identidad } from "./identidad.ts";
import type { RolLocal } from "./llave.ts";
import { respuestaDeMedio, type Apertura } from "./medio-servir.ts";
import { cliente, type ConfigCliente } from "./remoto-cliente.ts";
import type { Sesiones } from "./sesiones-web.ts";
import { ipLimpia } from "./tailnet.ts";
import { cookieDe, cookiesTrama, mismoToken } from "./token.ts";

export type ConfigRemoto = { puerto: number; dispositivos: string[] };

/** `remoto.json` (`{ version: 1, puerto, dispositivos }`, o con `activo: false`), o `null` si no está, está apagado o no sirve. */
export function leerConfig(archivo: string): ConfigRemoto | null {
  let j: { version?: unknown; puerto?: unknown; dispositivos?: unknown; activo?: unknown };
  try {
    j = JSON.parse(readFileSync(archivo, "utf8"));
  } catch {
    return null;
  }
  const { puerto, dispositivos } = j ?? {};
  // `activo: false` lo escribe Ajustes al apagarlo: se conservan el puerto y la lista, pero no se escucha.
  if (j?.activo === false) return null;
  if (j?.version !== 1 || typeof puerto !== "number" || !Number.isInteger(puerto) || puerto < 1024 || puerto > 65535) return null;
  if (!Array.isArray(dispositivos)) return null;
  const ds = dispositivos.filter((d): d is string => typeof d === "string" && /^[a-z0-9-]{1,63}$/i.test(d));
  return ds.length ? { puerto, dispositivos: ds } : null;
}

/**
 * Los nodos a los que se les cortó el acceso (docs/diseno/workers-en-otra-maquina.md, §5): lo escribe el agente de
 * Panel Casa en el estado propio, `{ version: 1, nodos: [{ nodo: "<StableID>", maquina, desde, origen }] }`
 * (o el StableID suelto en la lista).
 */
export const REVOCADOS_ARCHIVO = "workers-revocados.json";

/**
 * ¿Está revocado ese nodo? Se mira el archivo en cada pregunta (se relee sólo si cambió). Sin archivo, nadie.
 * Si está y no se entiende, todos (falla cerrado); y habiendo revocados, uno sin identidad estable no se descarta.
 */
export function lectorRevocados(archivo: string): (nodo: string | undefined) => boolean {
  let firma = "";
  /** `null`: no se pudo leer o no es lo esperado. */
  let nodos: Set<string> | null = null;
  return (nodo) => {
    try {
      const s = statSync(archivo);
      const nueva = `${s.mtimeMs}:${s.size}:${s.ino}`;
      if (nueva !== firma || !nodos) {
        const j = JSON.parse(readFileSync(archivo, "utf8"));
        const ids: unknown[] | null = j?.version === 1 && Array.isArray(j.nodos) ? j.nodos.map((x: unknown) => (typeof x === "string" ? x : (x as { nodo?: unknown } | null)?.nodo)) : null;
        // Una entrada sin nodo no se saltea: no se sabe a quién quiso cortar.
        nodos = ids?.every((x) => typeof x === "string") ? new Set(ids as string[]) : null;
        firma = nueva;
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
      return true;
    }
    if (!nodos) return true;
    return nodos.size > 0 && (nodo === undefined || nodos.has(nodo));
  };
}

export type OpcionesRemoto = {
  /** La carpeta del frontend compilado (`dist/`). */
  dist: string;
  /** El preload compilado (`dist-electron/preload.cjs`): el navegador lo corre con un `electron` de mentira. */
  preload: string;
  /** Los nombres por los que se puede entrar (lo que puede decir `Host`, sin puerto). */
  nombres: string[];
  /** Las IPs de esta máquina: lo que llega desde ellas es de acá (el proxy de `tailscale serve`, o un navegador local). */
  propias: string[];
  /** Si esa IP es de un dispositivo del usuario. */
  entra(ip: string): Promise<boolean>;
  /** Si a esa IP (ya admitida por `entra`) le revocaron el acceso. Sin esto no hay revocación. */
  revocado?(ip: string): boolean;
  /** Corre el manejador de un canal del IPC. `ip` es la dirección real del socket (nunca `X-Forwarded-For`). */
  llamar(canal: string, args: unknown[], cliente: string, ip?: string): Promise<unknown>;
  /** El audio o video que pide `/medio`, ya con los permisos de quien lo pide (`ip` como en `llamar`). Sin esto la ruta no existe. */
  medio?(ruta: string, sid: string | null, ip: string): Promise<Apertura>;
  /** La query de la ventana (se pide en cada carga: el idioma o la letra pudieron cambiar). */
  consulta(): Record<string, string>;
  /** Quién es esta máquina (la PC u otra): título, color y ícono de lo que se sirve. Sin ella, o con `propia: false`, todo sale como siempre. */
  identidad?(): Identidad;
  /** Un cliente se fue hace rato: se suelta lo que tenía tomado. */
  seFue(cliente: string): void;
  changelog: string;
  /** El secreto del modo local: si devuelve uno, todo pedido necesita la cookie `trama=<sesión>` (se la da `/?e=<código>`, o el enlace viejo `/?t=<token>`). Sin esto (la tailnet) no se pide nada más. */
  token?(): string | null;
  /** Gasta un código de entrada de un solo uso (`crearEntradas`, token.ts). */
  entrada?(codigo: string): boolean;
  /** Las sesiones que llevan las cookies (sesiones-web.ts). Va siempre con `token`: sin ellas, con token no entra nadie. */
  sesiones?: Sesiones;
  /** Para probar. */
  latidoMs?: number;
  graciaMs?: number;
  comprimir?: Compresor;
};

/** Lo que llevan estado entero: del que se perdió varios, sólo le sirve el último. */
const ESTADOS = new Set(["statusline:cambio", "hilos:cambio", "salud:cambio", "auto:cambio", "claude:version", "agy:version", "codex:version", "tablero:cambio", "pendientes:cambio", "nombres:orden", "nombres:cambio", "reinicio:cambio", "maquinas:cambio", "pc:cambio"]);
/** Si el aviso es lo que un chat está escribiendo (trabajo-stream.ts): su sid, y si es el archivo entero. */
function escrituraDe(canal: string, dato: unknown): { sid: string; entero: boolean } | null {
  const x = canal === "lider:evento" ? (dato as { sid?: unknown; e?: { tipo?: unknown; entero?: unknown } } | null) : null;
  return x && typeof x.sid === "string" && x.e?.tipo === "escribe" ? { sid: x.sid, entero: x.e.entero === true } : null;
}

/** Cuánto de lo avisado se guarda para quien se reconecta. */
const COLA_MAX = 5000;
/** Lo más grande que cabe en un mensaje: todas las imágenes, o un adjunto en base64. */
const CUERPO_MAX = 160 * 1024 * 1024;
/** Lo que por red cambia modelos o reglas es chico: más que esto no se interpreta (`modelos:*` y `orquestacion:reglas`). */
export const CUERPO_AJUSTES_MAX = 256 * 1024;
const esDeAjustes = (canal: string) => canal.startsWith("modelos:") || canal === "orquestacion:reglas";
/** El canal de un cuerpo grande, leído sin interpretarlo: el puente lo manda primero. `null`: no empieza así y no se sabe cuál es. */
const canalAlPrincipio = (cuerpo: string): string | null => /^\{"canal":"([A-Za-z0-9:_.-]{1,80})",/.exec(cuerpo.slice(0, 120))?.[1] ?? null;
/** Un celular que no lee no llena la memoria: pasado esto se corta y que se reconecte. */
const ATRASO_MAX = 16 * 1024 * 1024;

const TIPOS: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
};

/** Lo que gana comprimiéndose (las imágenes y las letras ya vienen comprimidas). */
const DE_TEXTO = new Set([".html", ".js", ".css", ".json", ".webmanifest", ".svg"]);

/**
 * Contesta 200 con `cuerpo`, comprimido si el pedido lo acepta y vale la pena. `vale` se pregunta después de comprimir y justo
 * antes de escribir: a quien le cortaron el acceso mientras tanto no le sale nada.
 */
async function entregar(req: IncomingMessage, res: ServerResponse, cabeceras: Record<string, string>, cuerpo: string | Buffer, vale?: () => boolean, apretar: Compresor = comprimir) {
  const base64 = cabeceras["content-type"] === "application/json" && typeof cuerpo === "string" && esBase64(cuerpo);
  const acepta = cuerpo.length >= COMPRIMIR_DESDE ? codificacionDe(req) : null;
  // Todo el que acepta `br` acepta `gzip`, y para el base64 alcanza con lo más barato de gzip.
  const como: Codificacion | null = acepta && base64 ? (/\bgzip\b(?!\s*;\s*q=0(\.0*)?\s*(,|$))/i.test(String(req.headers["accept-encoding"])) ? "gzip" : null) : acepta;
  const apretado = como && (await enTurno(() => (base64 ? comprimirBase64(Buffer.from(cuerpo as string)) : apretar(typeof cuerpo === "string" ? Buffer.from(cuerpo) : cuerpo, como))).catch(() => null));
  if (vale && !vale()) return void res.destroy();
  res.writeHead(200, { ...cabeceras, vary: "Accept-Encoding", ...(apretado ? { "content-encoding": como! } : {}) });
  res.end(apretado || cuerpo);
}

/** Lo que se le agrega al `index.html` al servirlo: el manifest (acceso directo) y el puente, antes del módulo. */
const cabeza = (color: string, extra: string) =>
  `<link rel="manifest" href="./manifest.webmanifest" /><meta name="theme-color" content="${color}" />` +
  `<meta name="mobile-web-app-capable" content="yes" />${extra}<script src="./remoto.js"></script>`;

/**
 * La página con el puente. De una máquina con identidad propia (`i.propia`) también cambia el título, el color y
 * el nombre del acceso directo: así el celular puede tener una entrada por máquina. Sin ella, igual que siempre.
 */
export function conPuente(html: string, i?: Identidad): string {
  let h = html;
  let c = cabeza("#0a0a0a", "");
  if (i?.propia) {
    h = h.replace(/<title>[^<]*<\/title>/, () => `<title>${escapar(i.titulo)}</title>`);
    c = cabeza(i.fondo, `<meta name="apple-mobile-web-app-title" content="${escapar(i.corto)}" /><link rel="apple-touch-icon" href="./icon-192.png" />`);
  }
  const k = h.search(/<script\b/);
  if (k >= 0) return h.slice(0, k) + c + h.slice(k);
  return h.replace("</head>", () => `${c}</head>`);
}

/** Lo que sale distinto en cada máquina con identidad propia. */
const PROPIOS = new Set(["/manifest.webmanifest", "/favicon.svg", "/icon.png", "/icon-192.png", "/icon-512.png", "/icon-maskable.png"]);

const esCliente = (c: unknown): c is string => typeof c === "string" && /^[0-9a-f]{8,64}$/.test(c);

export type OpcionesCanal = {
  /** Corre el manejador de un canal del núcleo. `ip`: la dirección real del socket (nunca `X-Forwarded-For`); `rol`: el de la llave, en el socket local (llave.ts). */
  llamar(canal: string, args: unknown[], cliente: string, ip?: string, rol?: RolLocal): Promise<unknown>;
  /** Un cliente se fue hace rato: se suelta lo que tenía tomado. */
  seFue(cliente: string): void;
  /** Si el `/rpc` exige `Origin` (un navegador siempre lo manda: CSRF). El socket local no lo trae, y sus respuestas no se comprimen: ahí sólo gastaría CPU. */
  conOrigen: boolean;
  latidoMs?: number;
  graciaMs?: number;
  comprimir?: Compresor;
};

/**
 * Los pedidos (`POST /rpc`) y los eventos (`GET /eventos`, numerados: quien vuelve con `desde` recibe
 * lo que se perdió) sin nada de quién entra: eso lo resuelve quien atiende (crearRemoto: Tailscale,
 * Host, Origin; electron/local.ts: el socket en una carpeta 0700).
 */
export function crearCanal(o: OpcionesCanal) {
  const latidoMs = o.latidoMs ?? 20_000;
  const graciaMs = o.graciaMs ?? 10 * 60_000;
  const epoca = randomBytes(6).toString("hex");
  let n = 0;
  /** El último número que ya no está en la cola. */
  let piso = 0;
  let cola: { n: number; canal: string; dato: unknown; junto?: boolean }[] = [];
  /** `desde`: por dónde iban los avisos cuando dio su primera señal. */
  const clientes = new Map<string, { flujos: Set<ServerResponse>; adios: NodeJS.Timeout | null; desde: number }>();
  const flujos = new Set<ServerResponse>();
  /** Los flujos de otro motor (`maquina-cliente.ts`, `&par=1`): no reciben lo que se juntó de otra máquina (`junto`). */
  const pares = new WeakSet<ServerResponse>();
  let latido: NodeJS.Timeout | null = null;

  /** El cliente dio señales: mientras no tenga un flujo abierto, corre su despedida. */
  function tocar(c: string) {
    let x = clientes.get(c);
    if (!x) clientes.set(c, (x = { flujos: new Set(), adios: null, desde: n }));
    if (x.adios) clearTimeout(x.adios);
    x.adios = null;
    if (x.flujos.size) return x;
    x.adios = setTimeout(() => {
      clientes.delete(c);
      o.seFue(c);
      // Sin nadie que pueda volver a pedirla, la cola no se guarda.
      if (!clientes.size) {
        cola = [];
        piso = n;
      }
    }, graciaMs);
    x.adios.unref();
    return x;
  }

  const linea = (e: { n: number; canal: string; dato: unknown; junto?: boolean }) => `id: ${epoca}-${e.n}\ndata: ${JSON.stringify({ c: e.canal, d: e.dato })}\n\n`;

  function escribir(res: ServerResponse, texto: string) {
    if (res.socket?.destroyed) return;
    if (res.writableLength > ATRASO_MAX) return void res.destroy();
    res.write(texto);
  }

  /**
   * Lo que el main le avisa a la ventana, también a los que están por red. Lo `junto` (nació de otra máquina) no va a
   * otro motor: él ya lo tiene de primera mano y, si se lo devolviera, lo volvería a mandar acá (nucleo.ts `ComoDifundir`).
   */
  function difundir(canal: string, dato: unknown, como?: { junto?: boolean }) {
    if (!clientes.size) return;
    const e = { n: ++n, canal, dato, ...(como?.junto ? { junto: true } : {}) };
    if (ESTADOS.has(canal)) {
      // El último estado propio no lo pisa uno junto: un motor par que vuelve tiene que recibir el propio.
      const k = cola.findIndex((x) => x.canal === canal && !!x.junto === !!e.junto);
      if (k >= 0) cola.splice(k, 1);
    }
    // De lo que se está escribiendo sólo sirve lo último: cada parcial reemplaza al anterior de ese chat, y el entero también.
    const escribe = escrituraDe(canal, dato);
    if (escribe) {
      const k = cola.findLastIndex((x) => {
        const otro = escrituraDe(x.canal, x.dato);
        return !!otro && !otro.entero && otro.sid === escribe.sid;
      });
      if (k >= 0) cola.splice(k, 1);
    }
    cola.push(e);
    if (cola.length > COLA_MAX) piso = cola.shift()!.n;
    if (!flujos.size) return;
    let texto: string;
    try {
      texto = linea(e);
    } catch {
      // No se puede pasar a JSON: ni se manda ni queda para quien vuelva.
      cola.pop();
      return;
    }
    for (const f of flujos) if (!(e.junto && pares.has(f))) escribir(f, texto);
  }

  function eventos(req: IncomingMessage, res: ServerResponse, url: URL) {
    const c = url.searchParams.get("c");
    if (!esCliente(c)) return void negar(res, 400);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" });
    const x = tocar(c);
    if (x.adios) clearTimeout(x.adios);
    x.adios = null;
    x.flujos.add(res);
    flujos.add(res);
    const par = url.searchParams.get("par") === "1";
    if (par) pares.add(res);
    if (!latido) {
      latido = setInterval(() => {
        for (const f of flujos) escribir(f, "event: latido\ndata: 1\n\n");
      }, latidoMs);
      latido.unref();
    }
    res.on("close", () => {
      flujos.delete(res);
      x.flujos.delete(res);
      if (!flujos.size && latido) {
        clearInterval(latido);
        latido = null;
      }
      if (clientes.get(c) === x) tocar(c);
    });

    // Vuelve uno que ya venía oyendo: lo que se perdió, o empezar de nuevo si ya no está (o es otra corrida de trama).
    // Uno nuevo cuyos pedidos llegaron antes que su flujo recibe lo avisado desde el primero: así la página puede pedir sin
    // esperar a estar oyendo, y nada cambia sin que se entere entre que lee y empieza a oír.
    const desde = url.searchParams.get("desde") ?? req.headers["last-event-id"] ?? (x.desde < n ? `${epoca}-${x.desde}` : null);
    let texto = `retry: 3000\nevent: hola\nid: ${epoca}-${n}\ndata: 1\n\n`;
    if (typeof desde === "string" && desde) {
      const [ep, num] = desde.split("-");
      const k = Number(num);
      if (ep !== epoca || !Number.isInteger(k) || k < piso || k > n) {
        // Empieza de nuevo: si vuelve sin decir desde dónde, le falta sólo lo que se avise a partir de acá.
        x.desde = n;
        return void res.write("event: resinc\ndata: 1\n\n");
      }
      let perdido = "";
      cola = cola.filter((e) => {
        if (e.n <= k || (par && e.junto)) return true;
        try {
          perdido += linea(e);
          return true;
        } catch {
          // Ese aviso no se puede pasar a JSON: se saltea y no queda para el próximo.
          return false;
        }
      });
      texto = `retry: 3000\n\n${perdido}event: hola\nid: ${epoca}-${n}\ndata: 1\n\n`;
    }
    res.write(texto);
  }

  function leerCuerpo(req: IncomingMessage): Promise<string> {
    return new Promise((resolve, reject) => {
      const partes: Buffer[] = [];
      let total = 0;
      req.on("data", (b: Buffer) => {
        total += b.length;
        if (total > CUERPO_MAX) {
          reject(new Error("grande"));
          req.destroy();
        } else partes.push(b);
      });
      req.on("end", () => resolve(Buffer.concat(partes).toString("utf8")));
      req.on("error", reject);
    });
  }

  /** `vale`: si quien pidió sigue pudiendo; se pregunta antes de despachar y antes de entregar. */
  async function rpc(req: IncomingMessage, res: ServerResponse, ip?: string, vale?: () => boolean, rol?: RolLocal) {
    const c = req.headers["x-trama-cliente"];
    // Con `Origin` (un POST de navegador siempre lo trae) y una cabecera propia: nada de formularios de otro sitio.
    if (req.method !== "POST" || !esCliente(c) || (o.conOrigen && req.headers.origin === undefined)) return negar(res, 403);
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return negar(res, 415);
    let canal: unknown;
    let args: unknown;
    let grande = false;
    try {
      const crudo = await leerCuerpo(req);
      // Sólo por red (`conOrigen`): el socket local es de esta máquina.
      grande = !!o.conOrigen && Buffer.byteLength(crudo) > CUERPO_AJUSTES_MAX;
      if (grande) {
        const dice = canalAlPrincipio(crudo);
        if (dice === null || esDeAjustes(dice)) return negar(res, 413);
      }
      ({ canal, args } = JSON.parse(crudo, (_k, v) =>
        v && typeof v === "object" && typeof v.$bin === "string" && Object.keys(v).length === 1 ? Buffer.from(v.$bin, "base64") : v,
      ));
    } catch {
      return negar(res, 400);
    }
    if (typeof canal !== "string" || !Array.isArray(args)) return negar(res, 400);
    // Un `canal` repetido más adelante pisa al del principio: se vuelve a mirar el que quedó.
    if (grande && esDeAjustes(canal)) return negar(res, 413);
    if (vale && !vale()) return negar(res, 403);
    tocar(c);
    let cuerpo: string;
    try {
      cuerpo = JSON.stringify({ ok: true, valor: await (rol ? o.llamar(canal, args, c, ip, rol) : o.llamar(canal, args, c, ip)) });
    } catch (e) {
      cuerpo = JSON.stringify({ ok: false, error: String((e as Error)?.message ?? e) });
    }
    const cabeceras = { "content-type": "application/json", "cache-control": "no-store" };
    if (o.conOrigen) return entregar(req, res, cabeceras, cuerpo, vale, o.comprimir);
    if (vale && !vale()) return void res.destroy();
    res.writeHead(200, cabeceras);
    res.end(cuerpo);
  }

  /** Cuántos flujos de eventos hay abiertos (los clientes que están mirando ahora). */
  const conectados = () => flujos.size;

  return { difundir, eventos, rpc, conectados };
}

/** Más que lo que guarda una conexión quieta quien la reusa: `tailscale serve` 90 s, la ventana (el agente de Node) 5 s. */
const QUIETA_MS = 120_000;

/**
 * Que una conexión quieta la cierre siempre el cliente. Con los 5 s de Node, si el bucle se traba justo al vencer, el reloj corre antes que
 * la lectura: se cierra una conexión que ya tenía un pedido adentro, y del otro lado es un «connection reset» (el proxy contesta 502).
 */
export function guardarConexiones<S extends http.Server>(s: S): S {
  s.keepAliveTimeout = QUIETA_MS;
  // Mayor que el de arriba y menor que `requestTimeout` (300 s).
  s.headersTimeout = QUIETA_MS + 5_000;
  return s;
}

export function negar(res: ServerResponse, codigo: number) {
  if (res.headersSent) return void res.destroy();
  res.writeHead(codigo, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
  res.end(String(codigo));
}

/** Lo que ve quien llega sin la cookie: sin recursos de afuera (nada más se le entrega). */
const paginaSinToken = (gastado: boolean) => `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Trama</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:15vh auto;padding:0 16px;color:#222;background:#fafafa}code{background:#0001;padding:.1em .4em;border-radius:4px}@media(prefers-color-scheme:dark){body{color:#ddd;background:#181818}}</style></head><body>
<h1>Trama</h1>
${gastado ? '<p>Este enlace ya se usó o venció: cada uno sirve una sola vez, por dos minutos.</p>\n<p lang="en">This link was already used or has expired: each one works only once, for two minutes.</p>\n' : ""}<p>Abrí Trama desde su lanzador, o corré <code>trama-motor abrir</code> en una terminal.</p>
<p lang="en">Open Trama from its launcher, or run <code>trama-motor abrir</code> in a terminal.</p>
</body></html>`;

/** `gastado`: vino con un código que ya no vale. La cabecera le dice al lanzador que acá contesta un motor que entiende `/?e=` (sin ella no le manda nada). */
function sinToken(res: ServerResponse, pagina: boolean, gastado = false) {
  if (!pagina) return negar(res, 401);
  res.writeHead(401, { "content-type": TIPOS[".html"], "cache-control": "no-store", "referrer-policy": "no-referrer", "x-trama-entrada": "1" });
  res.end(paginaSinToken(gastado));
}

export function crearRemoto(o: OpcionesRemoto) {
  const latidoMs = o.latidoMs ?? 20_000;
  const { difundir: avisar, eventos, rpc, conectados } = crearCanal({ llamar: o.llamar, seFue: o.seFue, conOrigen: true, latidoMs, graciaMs: o.graciaMs, comprimir: o.comprimir });
  let preload: string | null = null;
  /** Cada conexión admitida y de quién fue su último pedido (detrás de `tailscale serve` se reusan). */
  const sockets = new Map<Socket, string>();

  /** Cierra lo que tengan abierto los revocados (flujos de eventos, pedidos en curso y conexiones ociosas). */
  function cortarRevocados() {
    for (const [s, ip] of sockets) {
      if (!o.revocado?.(ip)) continue;
      sockets.delete(s);
      s.destroy();
    }
  }

  /** Antes de avisar algo se corta: nada sale hacia un revocado aunque el vigía todavía no haya mirado. */
  const difundir: typeof avisar = (canal, dato, como) => {
    cortarRevocados();
    avisar(canal, dato, como);
  };

  /** Lo de `/assets/` ya comprimido (`<codificación> <archivo>`): el nombre lleva el hash, así que se hace una sola vez. */
  const apretados = new Map<string, Promise<Buffer>>();
  function apretado(cual: string, como: Codificacion): Promise<Buffer> {
    const clave = `${como} ${cual}`;
    let p = apretados.get(clave);
    if (!p) {
      p = readFile(cual).then((d) => enTurno(() => (o.comprimir ?? comprimir)(d, como, true)));
      apretados.set(clave, p);
      // Lo que no está (o falló) no queda guardado.
      p.catch(() => apretados.delete(clave));
    }
    return p;
  }

  async function archivo(req: IncomingMessage, res: ServerResponse, ruta: string, vale: () => boolean) {
    const cual = path.join(o.dist, path.normalize(ruta));
    if (ruta.includes("\0") || !cual.startsWith(o.dist + path.sep)) return negar(res, 404);
    const ext = path.extname(cual).toLowerCase();
    const como = DE_TEXTO.has(ext) ? codificacionDe(req) : null;
    const fijo = cual.startsWith(path.join(o.dist, "assets") + path.sep);
    // Si no se pudo comprimir va tal cual; si no está, lo dice la lectura.
    const hecho = fijo && como ? await apretado(cual, como).catch(() => null) : null;
    let datos: Buffer;
    try {
      datos = hecho ?? (await readFile(cual));
    } catch {
      return negar(res, 404);
    }
    const cabeceras = {
      "content-type": TIPOS[ext] ?? "application/octet-stream",
      // Lo de `assets/` lleva el hash en el nombre; el resto se vuelve a pedir.
      "cache-control": ruta.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    };
    if (como && !fijo) return entregar(req, res, cabeceras, datos, vale, o.comprimir);
    if (!vale()) return void res.destroy();
    res.writeHead(200, { ...cabeceras, ...(DE_TEXTO.has(ext) ? { vary: "Accept-Encoding" } : {}), ...(hecho ? { "content-encoding": como! } : {}) });
    res.end(datos);
  }

  /** Lo que cambia según la máquina: el manifest y el ícono, pintados con su identidad (los PNG se dibujan una vez). */
  function propio(res: ServerResponse, yo: Identidad, ruta: string) {
    let tipo = TIPOS[".png"];
    let cuerpo: Buffer | string;
    if (ruta === "/manifest.webmanifest") [tipo, cuerpo] = [TIPOS[".webmanifest"], manifest(yo)];
    else if (ruta === "/favicon.svg") [tipo, cuerpo] = [TIPOS[".svg"], icono(yo)];
    else cuerpo = iconoPng(yo, ruta === "/icon-192.png" ? 192 : ruta === "/icon.png" ? 256 : 512, ruta === "/icon-maskable.png");
    res.writeHead(200, { "content-type": tipo, "cache-control": "no-cache" });
    res.end(cuerpo);
  }

  /** `GET /medio?r=<ruta>&s=<sid>`: un audio o un video por partes, leído del disco a medida que se manda. */
  async function medio(req: IncomingMessage, res: ServerResponse, url: URL, ip: string, vale: () => boolean) {
    const ruta = url.searchParams.get("r");
    if (!o.medio || !ruta) return negar(res, 404);
    const m = await o.medio(ruta, url.searchParams.get("s"), ip);
    if ("motivo" in m) return negar(res, m.motivo === "protegida" ? 403 : 404);
    const r = await respuestaDeMedio(m, req.headers.range, req.method === "HEAD");
    if (!vale() || res.destroyed) {
      await r.cuerpo?.cancel();
      return void res.destroy();
    }
    res.writeHead(r.estado, r.cabeceras);
    if (!r.cuerpo) return void res.end();
    // El navegador corta a cada rato (adelanta, pausa, se va): no es un error.
    await pipeline(Readable.fromWeb(r.cuerpo as Parameters<typeof Readable.fromWeb>[0]), res).catch(() => {});
  }

  async function atender(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader("content-security-policy", "frame-ancestors 'none'");
    res.setHeader("cross-origin-resource-policy", "same-origin");

    const host = (req.headers.host ?? "").toLowerCase();
    let url: URL;
    let nombre: string;
    try {
      // El nombre sale de `Host` y de nada más (un `//otro/` en la ruta no lo cambia).
      nombre = new URL(`http://${host}`).hostname;
      url = new URL(`http://${host}${(req.url ?? "/").replace(/^\/+/, "/")}`);
    } catch {
      return negar(res, 400);
    }
    if (!host || url.hostname !== nombre || !o.nombres.includes(nombre)) return negar(res, 403);
    const pagina = req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html");
    // De otro sitio sólo se puede llegar navegando a la página (un link): nada de pedirle cosas desde allá.
    const origen = req.headers.origin;
    if (origen !== undefined) {
      let mismo = false;
      try {
        mismo = new URL(origen).host === host;
      } catch {}
      if (!mismo) return negar(res, 403);
    }
    const sitio = req.headers["sec-fetch-site"];
    if (sitio !== undefined && sitio !== "same-origin" && sitio !== "none" && !(pagina && req.headers["sec-fetch-mode"] === "navigate")) return negar(res, 403);

    // Quién es: la IP que se conectó; si se conectó esta misma máquina, la que dice el proxy de `tailscale serve`.
    const de = ipLimpia(req.socket.remoteAddress);
    const reenviado = req.headers["x-forwarded-for"];
    const ip = o.propias.includes(de) && reenviado !== undefined ? ipLimpia(String(reenviado).trim()) : de;
    if (!(await o.entra(ip).catch(() => false))) return negar(res, 403);
    let sesion: string | undefined;
    const vale = () => !o.revocado?.(ip) && (sesion === undefined || !!o.sesiones?.vale(sesion));
    if (!vale()) return negar(res, 403);
    if (o.revocado) {
      const s = req.socket;
      if (!sockets.has(s)) s.once("close", () => sockets.delete(s));
      sockets.set(s, ip);
    }

    // Modo local: sin la cookie del token no se entrega nada, salvo la página que explica cómo abrir Trama.
    const token = o.token?.() ?? null;
    if (token) {
      const cookies = cookiesTrama(req.headers.cookie);
      sesion = cookies.find((c) => o.sesiones?.vale(c));
      // La cookie de antes era el token mismo: sigue entrando, y al cargar la página se cambia por una sesión.
      const conCookie = sesion !== undefined || cookies.some((c) => mismoToken(c, token));
      const codigo = pagina ? url.searchParams.get("e") : null;
      const viejo = pagina ? url.searchParams.get("t") : null;
      // Con un código o un token bueno en la dirección: pasa a una cookie y se redirige a `/`, para que no quede en la barra ni en el
      // historial. El que ya tenía la cookie también va a la limpia (un acceso guardado con `?t=` dejaba el token a la vista).
      if ((codigo !== null && (o.entrada?.(codigo) ?? false)) || (viejo !== null && mismoToken(viejo, token)) || (conCookie && (codigo ?? viejo) !== null)) {
        res.writeHead(303, { location: "/", "set-cookie": cookieDe(sesion ?? o.sesiones!.nueva()), "cache-control": "no-store", "referrer-policy": "no-referrer" });
        return void res.end();
      }
      if (!conCookie) return sinToken(res, pagina, codigo !== null);
    }

    // Al núcleo va la IP real del socket (`de`), nunca `X-Forwarded-For`: un pedido por la tailnet no puede hacerse pasar por loopback.
    if (url.pathname === "/rpc") return rpc(req, res, de, vale);
    if (req.method !== "GET" && req.method !== "HEAD") return negar(res, 405);
    if (url.pathname === "/eventos") {
      if (sesion !== undefined) {
        // Los eventos quedan abiertos por horas: una sesión que se cortó también corta los suyos.
        const mirar = setInterval(() => vale() || res.destroy(), latidoMs);
        mirar.unref();
        res.on("close", () => clearInterval(mirar));
      }
      return eventos(req, res, url);
    }
    if (url.pathname === "/medio") {
      if (sesion !== undefined) {
        // Como los eventos: un video largo de una sesión que se cortó también se corta.
        const mirar = setInterval(() => vale() || res.destroy(), latidoMs);
        mirar.unref();
        res.on("close", () => clearInterval(mirar));
      }
      return medio(req, res, url, de, vale);
    }
    if (pagina) {
      let html: string;
      try {
        html = conPuente(await readFile(path.join(o.dist, "index.html"), "utf8"), o.identidad?.());
      } catch {
        return negar(res, 404);
      }
      return entregar(req, res, { "content-type": TIPOS[".html"], "cache-control": "no-store", ...(token ? { "set-cookie": cookieDe(sesion ?? o.sesiones!.nueva()) } : {}) }, html, vale);
    }
    if (url.pathname === "/remoto.js") {
      // El preload de cuando arrancó trama: el que entiende este main.
      preload ??= await readFile(o.preload, "utf8").catch(() => null);
      if (preload === null) return negar(res, 404);
      const cfg: ConfigCliente = { query: new URLSearchParams(o.consulta()).toString(), changelog: o.changelog, latido: latidoMs };
      return entregar(req, res, { "content-type": TIPOS[".js"], "cache-control": "no-store" }, `(${cliente})(${JSON.stringify(cfg)},function(require,exports,module){${preload}\n});\n`, vale);
    }
    const yo = o.identidad?.();
    if (yo?.propia && PROPIOS.has(url.pathname)) return propio(res, yo, url.pathname);
    let ruta: string;
    try {
      ruta = decodeURIComponent(url.pathname);
    } catch {
      return negar(res, 400);
    }
    return archivo(req, res, ruta, vale);
  }

  /** Un servidor por IP (nunca sin IP: eso sería escuchar en todas). */
  function escuchar(ip: string, puerto: number): Promise<http.Server> {
    return new Promise((resolve, reject) => {
      if (!ip || ip === "0.0.0.0" || ip === "::") return reject(new Error("sin IP"));
      const s = guardarConexiones(http.createServer((req, res) => void atender(req, res).catch(() => negar(res, 500))));
      s.once("error", reject);
      s.listen(puerto, ip, () => resolve(s));
    });
  }

  return { atender, difundir, escuchar, conectados, cortarRevocados };
}
