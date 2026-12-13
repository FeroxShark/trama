// Un paso intermedio en loopback entre `dsh` y el servidor del modelo: le suma al cuerpo de cada pedido al modelo lo que
// dsh no sabe mandar (los `chat_template_kwargs` y el tope de razonamiento de llama-server, `cuerpoLocal` de lider-arma.ts).
// Lo usa dsh-puente.ts sólo si hay `TRAMA_DSH_CUERPO` (Privado). Todo lo demás pasa tal cual, respuesta en vivo incluida.
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";

type Obj = Record<string, unknown>;

const esObjeto = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** El cuerpo del pedido con `extra` encima (`chat_template_kwargs` se mezcla); lo que no es un pedido al modelo queda igual. */
export function sumarCuerpo(cuerpo: Buffer, extra: Obj): Buffer {
  let pedido: unknown;
  try {
    pedido = JSON.parse(cuerpo.toString("utf8"));
  } catch {
    return cuerpo;
  }
  if (!esObjeto(pedido) || !Array.isArray(pedido.messages)) return cuerpo;
  const kwargs = { ...(esObjeto(pedido.chat_template_kwargs) ? pedido.chat_template_kwargs : {}), ...(esObjeto(extra.chat_template_kwargs) ? extra.chat_template_kwargs : {}) };
  return Buffer.from(JSON.stringify({ ...pedido, ...extra, chat_template_kwargs: kwargs }));
}

/** Escucha en loopback y reenvía a `url` (http, loopback). Devuelve la misma URL con el puerto de acá. No mantiene vivo el proceso. */
export function sumarAlPedido(url: string, extra: Obj): Promise<{ url: string; cerrar(): void }> {
  const destino = new URL(url);
  if (destino.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(destino.hostname)) throw new Error("el destino tiene que ser loopback");
  const servidor = createServer((entrada, salida) => {
    const partes: Buffer[] = [];
    entrada.on("data", (d: Buffer) => partes.push(d));
    entrada.on("error", () => salida.destroy());
    entrada.on("end", () => {
      const cuerpo = sumarCuerpo(Buffer.concat(partes), extra);
      const { "transfer-encoding": _, ...cabeceras } = entrada.headers;
      const pedido = request(
        { host: destino.hostname.replace(/^\[|\]$/g, ""), port: destino.port, method: entrada.method, path: entrada.url, headers: { ...cabeceras, host: destino.host, "content-length": cuerpo.length } },
        (respuesta) => {
          salida.writeHead(respuesta.statusCode ?? 502, respuesta.headers);
          respuesta.pipe(salida);
          respuesta.on("error", () => salida.destroy());
        },
      );
      pedido.on("error", () => salida.destroy());
      // Si dsh corta (una interrupción), el modelo deja de generar.
      salida.on("close", () => pedido.destroy());
      pedido.end(cuerpo);
    });
  });
  return new Promise((ok, mal) => {
    servidor.once("error", mal);
    servidor.listen(0, "127.0.0.1", () => {
      servidor.unref();
      const local = new URL(url);
      local.hostname = "127.0.0.1";
      local.port = String((servidor.address() as AddressInfo).port);
      ok({ url: local.href, cerrar: () => void servidor.close() });
    });
  });
}

/**
 * El paso de {@link sumarAlPedido} armado una sola vez, para todos los relanzamientos de `dsh`. Si falla no se guarda el
 * rechazo: el intento que sigue lo arma de nuevo.
 */
export function urlConCuerpo(armar = sumarAlPedido): (url: string, cuerpo: string) => Promise<string> {
  let guardada: Promise<string> | null = null;
  return (url, cuerpo) => (guardada ??= (async () => (await armar(url, JSON.parse(cuerpo))).url)().catch((error) => {
    guardada = null;
    throw error;
  }));
}
