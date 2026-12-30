// Abrir un audio o un video para mandarlo por partes, sin traerlo entero a memoria: por la ruta `/medio` del servidor
// (remoto.ts) y por el protocolo propio de la ventana (main.ts). La decisión de quién lo ve es la de las imágenes
// (zona-remota.ts e imagen-autorizada.ts): desde lejos, lo de la zona o lo que nombró el agente en ese chat. Sólo audio y
// video por su extensión real, sólo archivos comunes, con los enlaces resueltos antes de decidir y nunca un secreto. Nunca lanza.
import { constants } from "node:fs";
import { open, stat, type FileHandle } from "node:fs/promises";
import { homedir } from "node:os";
import { candidatasArchivo } from "./archivo-candidatas.ts";
import { tipoDeArchivo } from "./archivo-ruta.ts";
import { abrirReal, clavesMovidas, esSecreto, rutaMostrable } from "./archivos-secretos.ts";
import { realDeImagenDeAca } from "./imagen-local.ts";
import { nombreDe } from "./imagen-ruta.ts";
import { claseDeMedio, rangoPedido, rutaMedio } from "./medio-ruta.ts";
import { enZona, seVeDeLejos, type Zona } from "./zona-remota.ts";

export type MotivoMedio = "falta" | "protegida";
export type MedioAbierto = { f: FileHandle; tam: number; mime: string; nombre: string };
export type Apertura = MedioAbierto | { motivo: MotivoMedio };

/** Una ruta de audio o video que se puede leer en esta máquina (en Windows, con unidad: nunca una de red). */
function medioDeAca(ruta: string, plataforma: NodeJS.Platform): boolean {
  const r = rutaMedio(ruta);
  if (!r) return false;
  return plataforma === "win32" ? r.estilo === "win32" && !r.ruta.slice(2).includes(":") : r.estilo === "posix";
}

/** ¿Los primeros bytes son de un audio o un video? Se le pide a lo de afuera de la zona, como a las imágenes. */
export function pareceMedio(b: Uint8Array): boolean {
  const texto = (desde: number, hasta: number) => Buffer.from(b.subarray(desde, hasta)).toString("latin1");
  if (["ID3", "Ogg"].includes(texto(0, 3)) || texto(0, 4) === "fLaC") return true;
  if (texto(0, 4) === "RIFF" && texto(8, 12) === "WAVE") return true;
  if (["ftyp", "moov", "mdat", "wide", "free", "skip"].includes(texto(4, 8))) return true;
  // Matroska/WebM, o un cuadro de MPEG suelto (mp3 sin etiqueta).
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return true;
  // `FF FE` es la marca de un texto UTF-16, no un cuadro.
  return b[0] === 0xff && b[1] !== 0xfe && ((b[1] ?? 0) & 0xe0) === 0xe0;
}

/**
 * El audio o video de `x` (una ruta absoluta), abierto; quien lo recibe cierra `f`. Con `zona` (quien pide desde lejos), lo de
 * afuera sólo se abre si `puesta` dice que lo nombró el chat.
 */
export async function abrirMedio(
  x: unknown,
  o: { zona?: Zona; puesta?: () => Promise<boolean>; plataforma?: NodeJS.Platform; home?: string } = {},
): Promise<Apertura> {
  const plataforma = o.plataforma ?? process.platform;
  const home = o.home ?? homedir();
  const { zona, puesta } = o;
  const conHome = typeof x === "string" ? x.trim().replace(/^~(?=$|[\\\/])/, home) : x;
  const movidas = clavesMovidas({ home });
  const protegida = { motivo: "protegida" } as const;
  for (const pedida of candidatasArchivo(conHome, plataforma)) {
    if (!rutaMedio(pedida)) continue;
    try {
      // Antes de mirar el disco: afuera de la zona y sin que el chat lo nombre, contesta siempre lo mismo (no delata qué existe).
      let fuera = !!zona && !(await seVeDeLejos(pedida, zona));
      if (fuera && !(medioDeAca(pedida, plataforma) && (await puesta?.()))) return protegida;
      const real = await rutaMostrable(pedida, movidas);
      if (!real) return protegida;
      if (zona && !fuera && !enZona(real, zona)) {
        if (!(realDeImagenDeAca(pedida, real, plataforma, medioDeAca) && (await puesta?.()))) return protegida;
        fuera = true;
      }
      if (fuera && (!realDeImagenDeAca(pedida, real, plataforma, medioDeAca) || esSecreto(real, movidas))) return protegida;
      // Por el nombre real: un enlace `cancion.mp3` no vuelve audio a lo que apunta. Y sólo archivos: abrir una tubería se cuelga.
      if (!claseDeMedio(real) || !(await stat(real)).isFile()) continue;
      const f = await abrirReal(real, { plat: plataforma, abrir: (r) => open(r, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0)) });
      try {
        const s = await f.stat();
        if (s.isFile()) {
          if (fuera) {
            const cabecera = Buffer.alloc(12);
            const { bytesRead } = await f.read(cabecera, 0, cabecera.length, 0);
            if (!pareceMedio(cabecera.subarray(0, bytesRead))) {
              await f.close();
              return protegida;
            }
          }
          return { f, tam: s.size, mime: tipoDeArchivo(real).mime, nombre: nombreDe(real) };
        }
      } catch {
        /* se cierra abajo */
      }
      await f.close();
    } catch {
      /* no está, no se puede leer: la siguiente candidata */
    }
  }
  return { motivo: "falta" };
}

const TROZO = 256 * 1024;

export type RespuestaMedio = {
  estado: 200 | 206 | 416;
  cabeceras: Record<string, string>;
  /** `null`: sin cuerpo (HEAD o 416), y el archivo ya quedó cerrado. */
  cuerpo: ReadableStream<Uint8Array> | null;
};

/** La respuesta HTTP de un medio abierto, con `Range`. El archivo se cierra solo al terminar o al cancelarse el cuerpo. */
export async function respuestaDeMedio(m: MedioAbierto, rango: string | null | undefined, soloCabeceras = false): Promise<RespuestaMedio> {
  let cerrado = false;
  const cerrar = async () => {
    if (cerrado) return;
    cerrado = true;
    await m.f.close().catch(() => {});
  };
  const comunes: Record<string, string> = {
    "content-type": m.mime,
    "accept-ranges": "bytes",
    "x-content-type-options": "nosniff",
    "cache-control": "private, no-cache",
  };
  const r = rangoPedido(rango, m.tam);
  if (r === "fuera") {
    await cerrar();
    return { estado: 416, cabeceras: { ...comunes, "content-range": `bytes */${m.tam}`, "content-length": "0" }, cuerpo: null };
  }
  const { desde, hasta } = r === "todo" ? { desde: 0, hasta: m.tam - 1 } : r;
  const estado = r === "todo" ? 200 : 206;
  const cabeceras = { ...comunes, "content-length": String(hasta - desde + 1), ...(estado === 206 ? { "content-range": `bytes ${desde}-${hasta}/${m.tam}` } : {}) };
  if (soloCabeceras) {
    await cerrar();
    return { estado, cabeceras, cuerpo: null };
  }
  let en = desde;
  const cuerpo = new ReadableStream<Uint8Array>(
    {
      async pull(c) {
        try {
          const b = new Uint8Array(Math.max(0, Math.min(TROZO, hasta - en + 1)));
          const leido = b.length ? (await m.f.read(b, 0, b.length, en)).bytesRead : 0;
          // Se canceló mientras se leía: ya no hay a quién darle nada.
          if (cerrado) return;
          if (leido) c.enqueue(b.subarray(0, leido));
          en += leido;
          // Se achicó mientras tanto: ya no llega a lo que dice `content-length`. Se corta con error, así el otro lado no se queda esperando.
          if (!leido && en <= hasta) throw new Error("el archivo se achicó mientras se mandaba");
          if (en > hasta) {
            await cerrar();
            c.close();
          }
        } catch (e) {
          if (cerrado) return;
          await cerrar();
          c.error(e);
        }
      },
      cancel: cerrar,
    },
    { highWaterMark: 0 },
  );
  return { estado, cabeceras, cuerpo };
}

/**
 * El mismo pedido desde la ventana que carga del disco (protocolo `trama-medio:`, main.ts). Es la pantalla de la PC: sin zona,
 * como `archivo:ver`; los secretos y lo que no es audio o video siguen afuera.
 */
export async function atenderMedioVentana(pedido: Request): Promise<Response> {
  if (pedido.method !== "GET" && pedido.method !== "HEAD") return new Response(null, { status: 405 });
  const m = await abrirMedio(new URL(pedido.url).searchParams.get("r"));
  if ("motivo" in m) return new Response(null, { status: m.motivo === "protegida" ? 403 : 404 });
  const r = await respuestaDeMedio(m, pedido.headers.get("range"), pedido.method === "HEAD");
  return new Response(r.cuerpo, { status: r.estado, headers: r.cabeceras });
}
