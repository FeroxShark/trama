// Desde qué aparato escribe la persona y en qué máquina corre el chat, para que el agente ofrezca lo que de verdad le sirve (no una
// ruta que sólo se abre en la computadora a quien está en el celular). El aparato se toma cuando la persona manda el mensaje y viaja
// con él (también por la cola y desde la Trama de otra máquina); al agente le llega en la nota interna que Trama antepone y la persona
// no ve (`sinAviso`, lider-arma.ts). Informa: no cambia ningún permiso. Nunca lleva IP, usuario, mail ni id de Tailscale; el texto es
// fijo y los valores salen de listas cerradas, salvo el nombre del aparato (letras, números y guiones, con tope).
// Puro (el nodo, el disco y la máquina se inyectan): lo prueba tests/desde-donde.test.ts.
import type { Nodo } from "./tailnet.ts";

const CLASES = ["esta", "celular", "tablet", "computadora", "navegador", "desconocido"] as const;
const SISTEMAS = { linux: "Linux", windows: "Windows", macos: "macOS", android: "Android", ios: "iOS" } as const;

export type Clase = (typeof CLASES)[number];
export type Sistema = keyof typeof SISTEMAS;
export type Aparato = { aparato: Clase; sistema: Sistema | null; nombre: string | null };
/** La máquina donde corre el chat. */
export type Casa = { sistema: Sistema | null; nombre: string | null };
/** De un pedido por la tailnet: el nodo que lo hizo (`null`: Tailscale no lo dijo) y si es esta misma máquina. */
export type QuienEs = { nodo: Nodo | null; propia: boolean };

const NOMBRE_MAX = 40;

/** La primera parte del nombre (`pixel-8.cola.ts.net` → `pixel-8`), sólo letras, números y guiones. Uno que deletrea una IP no va. */
export function limpiarNombre(x: unknown): string | null {
  if (typeof x !== "string") return null;
  if (/^\s*\d{1,3}(\.\d{1,3}){3}\s*$/.test(x) || /^[0-9a-f]*:[0-9a-f:]+$/i.test(x.trim())) return null;
  const n = x.trim().split(".")[0]!.replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/-{2,}/g, "-").replace(/^-|-$/g, "").slice(0, NOMBRE_MAX).replace(/-$/, "");
  return n && !/\d+-\d+-\d+-\d+/.test(n) ? n : null;
}

/** El sistema como lo nombran Tailscale (`Hostinfo.OS`) o Node (`process.platform`). */
export function sistemaDe(x: unknown): Sistema | null {
  const s = typeof x === "string" ? x.toLowerCase() : "";
  const n = s === "win32" ? "windows" : s === "darwin" ? "macos" : s;
  return Object.hasOwn(SISTEMAS, n) ? (n as Sistema) : null;
}

const loopback = (ip: string) => /^(::ffff:)?127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/i.test(ip) || ip === "::1";

/** ¿El pedido llegó por la red (no es la ventana, el socket local ni el navegador de esta máquina)? Sólo entonces hay que preguntar quién es. */
export function porRed(origen: object): boolean {
  if (!("remoto" in origen)) return false;
  if ("tailnet" in origen) return true;
  return "ip" in origen && typeof origen.ip === "string" && !loopback(origen.ip);
}

/**
 * La IP de quien pidió de verdad. Con HTTPS, `tailscale serve` se conecta desde esta misma máquina y la del aparato va en
 * `X-Forwarded-For`: sólo vale si la conexión es propia. No decide ningún permiso.
 */
export const ipDeVerdad = (ip: string, reenviado: unknown, propias: readonly string[]): string =>
  propias.includes(ip) && typeof reenviado === "string" && reenviado.trim() ? reenviado.trim().toLowerCase() : ip;

/**
 * El aparato de un pedido (`Origen`, nucleo.ts). `null`: no es una persona (`pa` o el MCP por el socket local). Lo que no se sabe
 * queda «desconocido»: nunca se adivina.
 */
export function aparatoDe(origen: object, quienEs: QuienEs | null, casa: Casa): Aparato | null {
  const esta: Aparato = { aparato: "esta", sistema: casa.sistema, nombre: casa.nombre };
  const desconocido: Aparato = { aparato: "desconocido", sistema: null, nombre: null };
  if (!("remoto" in origen)) {
    if (!("local" in origen)) return esta;
    return "ventana" in origen && origen.ventana === true ? esta : null;
  }
  // El navegador de esta máquina (modo local) o cualquier cosa por loopback; sin nada que lo diga, no se sabe.
  if (!porRed(origen)) return "navegador" in origen || "ip" in origen ? esta : desconocido;
  if (quienEs?.propia) return esta;
  const nodo = quienEs?.nodo;
  if (!nodo) return desconocido;
  const sistema = sistemaDe(nodo.sistema);
  const aparato: Clase =
    sistema === "android" ? "celular"
    : sistema === "ios" ? (/^ipad/i.test(nodo.modelo ?? "") ? "tablet" : "celular")
    : sistema ? "computadora"
    : "navegador";
  return { aparato, sistema, nombre: limpiarNombre(nodo.nombre) };
}

/** Lo que llegó de afuera (del disco o de otra Trama), pasado por las listas cerradas; `null` si no es un aparato. */
export function limpiarAparato(x: unknown): Aparato | null {
  if (!x || typeof x !== "object") return null;
  const a = x as Record<string, unknown>;
  if (!CLASES.includes(a.aparato as Clase)) return null;
  return { aparato: a.aparato as Clase, sistema: sistemaDe(a.sistema), nombre: limpiarNombre(a.nombre) };
}

/**
 * La Trama de otra máquina manda junto con el mensaje desde dónde le escribieron a ella (el celular, por ejemplo): vale eso, y no
 * su computadora. Sólo se le cree a un pedido que viene de una computadora; si la persona está en ésa, queda lo que ya se veía.
 */
export function relevado(propio: Aparato | null, dicho: unknown): Aparato | null {
  if (propio?.aparato !== "computadora") return propio;
  const r = limpiarAparato(dicho);
  return r && r.aparato !== "esta" ? r : propio;
}

// --- La nota --------------------------------------------------------------------

/** El mismo comienzo que la nota de las preguntas abiertas (preguntas-chat.ts): con las dos cosas, sale una sola. */
export const CABEZA_NOTA = "[trama] Nota interna (la persona no la ve). ";

const nombrado = (n: string | null) => (n ? ` («${n}»)` : "");
const conSistema = (s: Sistema | null) => (s ? ` con ${SISTEMAS[s]}` : "");

function queEs(a: Aparato): string {
  const base = { celular: "un celular", tablet: "una tablet", computadora: "otra computadora", navegador: "el navegador de otro aparato", esta: "", desconocido: "" }[a.aparato];
  return `${base}${conSistema(a.sistema)}${nombrado(a.nombre)}`;
}

/** Las dos o tres frases, sin renglones en blanco: `sinAviso` corta en el primero. */
export function parrafoDesde(a: Aparato, casa: Casa): string {
  const detalle = [casa.nombre ? `«${casa.nombre}»` : "", casa.sistema ? `con ${SISTEMAS[casa.sistema]}` : ""].filter(Boolean).join(", ");
  const maquina = `la máquina donde corre este chat${detalle ? ` (${detalle})` : ""}`;
  if (a.aparato === "desconocido")
    return `No se sabe desde qué aparato te escribe la persona; este chat corre en ${maquina}. No supongas que está en esta máquina ni que ve su pantalla: si importa para lo que vas a pedirle o mostrarle, preguntale.`;
  if (a.aparato === "esta")
    return `La persona te escribe desde ${maquina}. Además de ver lo que pongas en tu mensaje, puede abrir archivos y carpetas con los programas de esta máquina. Puede estar manejándola a distancia: no supongas que está sentada frente a ella.`;
  return `La persona te escribe desde ${queEs(a)} y no desde ${maquina}. Ahí ve las imágenes, y escucha y mira los audios y videos, que pongas en tu mensaje; también puede abrir en el visor de Trama los archivos que le nombres (imágenes, audio, video, PDF y texto). Desde ahí no ve la pantalla de esta máquina ni un programa, ventana o navegador que abras acá, y desde Trama no puede pegar un comando en una terminal de acá.`;
}

/** La nota que sale delante del mensaje: la que ya había (preguntas abiertas) con el párrafo adentro, o una nueva. */
export function juntarNota(nota: string | undefined, parrafo: string): string {
  if (nota?.startsWith(CABEZA_NOTA)) return `${CABEZA_NOTA}${parrafo}\n${nota.slice(CABEZA_NOTA.length)}`;
  return `${CABEZA_NOTA}${parrafo}\n\n${nota ?? ""}`;
}

/** Cuántos chats se recuerdan. */
const CHATS_MAX = 500;

/**
 * Qué se le dijo a cada chat, para decirlo sólo en el primer mensaje, cuando cambia el aparato y después de compactar (`olvidar`).
 * Se guarda en disco: reiniciar Trama no lo repite.
 */
export function crearDichoDesde(guardar: (json: string) => unknown) {
  const chats = new Map<string, string>();
  const escribir = () => void guardar(JSON.stringify({ version: 1, chats: Object.fromEntries(chats) }));
  return {
    cargar(json: string): void {
      try {
        const j = JSON.parse(json) as { version?: unknown; chats?: Record<string, unknown> };
        if (j?.version !== 1) return;
        for (const [sid, v] of Object.entries(j.chats ?? {})) if (typeof v === "string") chats.set(sid, v);
      } catch {
        // Roto: se vuelve a decir.
      }
    },
    /** La nota con la que sale este mensaje. Sin aparato (no lo escribió la persona), en Privado o con un comando, la de siempre. */
    nota(o: { sid: string; texto: string; nota?: string; desde?: unknown; casa: Casa; privado?: boolean }): string | undefined {
      const a = limpiarAparato(o.desde);
      // Un comando (`/compact`) tiene que llegar tal cual.
      if (!a || o.privado || o.texto.trimStart().startsWith("/")) return o.nota;
      const firma = JSON.stringify([a.aparato, a.sistema, a.nombre, o.casa.sistema, o.casa.nombre]);
      if (chats.get(o.sid) === firma) return o.nota;
      chats.delete(o.sid);
      chats.set(o.sid, firma);
      if (chats.size > CHATS_MAX) chats.delete(chats.keys().next().value!);
      escribir();
      return juntarNota(o.nota, parrafoDesde(a, o.casa));
    },
    /** Pudo perder la nota (compactó, cambió de motor, volvió atrás): se vuelve a decir en el próximo mensaje de la persona. */
    olvidar(sid: string): void {
      if (chats.delete(sid)) escribir();
    },
  };
}
