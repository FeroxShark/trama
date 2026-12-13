import { lstatSync, unlinkSync } from "node:fs";
import { createServer as crearHttp, request } from "node:http";
import { createConnection, createServer, type ListenOptions, type Server, type Socket } from "node:net";

type Relevo = { cerrar(): Promise<void> };

async function relevar(
  escucha: ListenOptions,
  conectar: () => Socket,
  privado = false,
): Promise<Relevo> {
  const conexiones = new Set<Socket>();
  const servidor = createServer({ allowHalfOpen: true }, (entrada) => {
    const salida = conectar();
    for (const [propio, otro] of [[entrada, salida], [salida, entrada]]) {
      conexiones.add(propio);
      propio.on("error", () => propio.destroy());
      propio.once("close", () => {
        conexiones.delete(propio);
        if (!propio.readableEnded || !propio.writableFinished) otro.destroy();
      });
    }
    entrada.pipe(salida).pipe(entrada);
  });

  await escuchar(servidor, escucha, privado);
  return conCierre(servidor, () => {
    for (const conexion of conexiones) conexion.destroy();
  });
}

async function escuchar(servidor: Server, escucha: ListenOptions, privado: boolean): Promise<void> {
  await new Promise<void>((resolver, rechazar) => {
    servidor.once("error", rechazar);
    const listo = () => {
      servidor.off("error", rechazar);
      resolver();
    };
    // El bind de un socket unix se hace durante listen(). Nace con permisos 0600.
    const mascara = privado ? process.umask(0o177) : undefined;
    try {
      servidor.listen(escucha, listo);
    } finally {
      if (mascara !== undefined) process.umask(mascara);
    }
  });
}

function conCierre(servidor: Server, cortar: () => void): Relevo {
  let cierre: Promise<void> | undefined;
  return {
    cerrar() {
      return cierre ??= new Promise<void>((resolver) => {
        servidor.close(() => resolver());
        cortar();
      });
    },
  };
}

/** Comprueba el destino y deja libre la ruta del socket (un resto de una corrida anterior se borra). */
function prepararAfuera(sock: string, host: string, puerto: number): void {
  if (host !== "127.0.0.1" && host !== "localhost") {
    throw new Error("El destino del relevo tiene que ser loopback");
  }
  if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
    throw new Error("El puerto del destino del relevo es inválido");
  }
  if (process.platform !== "win32") {
    const anterior = lstatSync(sock, { throwIfNoEntry: false });
    if (anterior) {
      if (!anterior.isSocket()) throw new Error("La ruta del relevo está ocupada");
      unlinkSync(sock);
    }
  }
}

export async function relevoAfuera(sock: string, host: string, puerto: number): Promise<Relevo> {
  prepararAfuera(sock, host, puerto);
  return relevar({ path: sock }, () => createConnection({
    host,
    port: puerto,
    allowHalfOpen: true,
  }), process.platform !== "win32");
}

// --- el relevo de un chat sin internet -------------------------------------------------------------------------
// llama-server corre en el host, con internet: una imagen, un audio o un video con URL `http` los baja él. Con la red del
// encierro apagada esa sería la puerta de salida, así que este relevo entiende HTTP y sólo deja pasar lo que no la abre.

const LECTURAS = new Set(["/health", "/props", "/slots", "/models", "/v1/models"]);
const PEDIDOS = new Set(["/v1/messages", "/v1/messages/count_tokens", "/v1/chat/completions"]);
/** Los esquemas de las herramientas y del formato de salida no son partes del mensaje: de ahí el servidor no baja nada. */
const DE_HERRAMIENTA = new Set(["input_schema", "parameters", "schema", "json_schema", "$schema"]);
/** Las claves cuyo valor, si es un texto suelto, el modelo sólo lo lee. */
const DE_TEXTO = new Set(["content", "system", "text", "thinking", "reasoning_content", "description", "arguments"]);
const TOPE_CUERPO = 64 * 1024 * 1024;
/** Sólo lo que llama-server necesita para entender el pedido (nada de `content-encoding`: el cuerpo va sin comprimir). */
const CABECERAS = ["content-type", "accept", "authorization", "x-api-key", "anthropic-version", "anthropic-beta"];

/**
 * `true` si el pedido lleva una dirección que el servidor podría ir a buscar (o un archivo de su disco). Se niega en
 * cualquier parte que no sea texto ni los argumentos de un `tool_use`, sin depender de una lista de tipos de parte.
 */
export function pideAfuera(x: unknown, clave = ""): boolean {
  if (typeof x === "string") return !DE_TEXTO.has(clave) && /^\s*(?:https?:|file:)/i.test(x);
  // Un texto suelto dentro de una lista no es el valor de ninguna clave.
  if (Array.isArray(x)) return x.some((v) => pideAfuera(v));
  if (x === null || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return Object.entries(o).some(([k, v]) => !(k === "input" && o.type === "tool_use") && !DE_HERRAMIENTA.has(k) && pideAfuera(v, k));
}

export async function relevoSinRedAfuera(sock: string, host: string, puerto: number): Promise<Relevo> {
  prepararAfuera(sock, host, puerto);
  const servidor = crearHttp((entrada, salida) => {
    const negar = () => {
      entrada.resume();
      salida.writeHead(403, { "content-type": "application/json" });
      salida.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "Not available without internet: no remote URLs or other endpoints." } }));
    };
    const reenviar = (ruta: string, cuerpo?: Buffer) => {
      const headers: Record<string, string | string[] | number> = {};
      for (const k of CABECERAS) if (entrada.headers[k] !== undefined) headers[k] = entrada.headers[k]!;
      if (cuerpo) headers["content-length"] = cuerpo.length;
      const pedido = request({ host, port: puerto, method: entrada.method, path: ruta, headers }, (respuesta) => {
        salida.writeHead(respuesta.statusCode ?? 502, respuesta.headers);
        respuesta.pipe(salida);
        respuesta.on("error", () => salida.destroy());
      });
      pedido.on("error", () => salida.destroy());
      // Si el arnés corta (una interrupción), el modelo deja de generar.
      salida.on("close", () => pedido.destroy());
      pedido.end(cuerpo);
    };
    entrada.on("error", () => salida.destroy());
    let url: URL;
    try {
      // Se reenvía la ruta ya normalizada: la misma que se revisó.
      url = new URL(`http://relevo${entrada.url ?? "/"}`);
    } catch {
      return negar();
    }
    if ((entrada.method === "GET" || entrada.method === "HEAD") && LECTURAS.has(url.pathname)) {
      entrada.resume();
      return reenviar(url.pathname + url.search);
    }
    if (entrada.method !== "POST" || !PEDIDOS.has(url.pathname)) return negar();
    const partes: Buffer[] = [];
    let largo = 0;
    entrada.on("data", (d: Buffer) => {
      largo += d.length;
      if (largo > TOPE_CUERPO) entrada.destroy();
      else partes.push(d);
    });
    entrada.on("end", () => {
      let cuerpo: Buffer;
      try {
        const pedido = JSON.parse(Buffer.concat(partes).toString("utf8")) as unknown;
        if (pideAfuera(pedido)) return negar();
        // Lo que se manda es lo revisado, vuelto a escribir: el servidor no puede leer otra cosa (claves repetidas).
        cuerpo = Buffer.from(JSON.stringify(pedido));
      } catch {
        return negar();
      }
      reenviar(url.pathname + url.search, cuerpo);
    });
  });
  await escuchar(servidor, { path: sock }, process.platform !== "win32");
  return conCierre(servidor, () => servidor.closeAllConnections());
}

export function relevoAdentro(puerto: number, sock: string): Promise<Relevo> {
  return relevar({ host: "127.0.0.1", port: puerto }, () => createConnection({
    path: sock,
    allowHalfOpen: true,
  }));
}
