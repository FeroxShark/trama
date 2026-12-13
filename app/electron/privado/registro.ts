import { randomUUID } from "node:crypto";
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Evento } from "../lider-arma.ts";

/** Qué programa corre el chat: se elige al crearlo y no cambia. */
export type Arnes = "claude" | "dsh";
export type Chat = { id: string; titulo: string; proyecto: string; creado: number; tocado: number; turnos: number; arnes: Arnes };
type Registro = { v: 1; proyectos: string[]; chats: Chat[] };
export type Item = { t: "yo"; texto: string; ts: number } | { t: "ev"; e: Evento; ts: number };
type Codigo = "registro" | "nombre" | "falta" | "arnes";

export class ErrorRegistro extends Error {
  readonly codigo: Codigo;

  constructor(codigo: Codigo) {
    super(codigo);
    this.codigo = codigo;
  }
}

const nombreValido = (nombre: string) =>
  nombre.length <= 40 && nombre.trim().length > 0 && !nombre.startsWith(".") && !/[^\p{L}\p{N} ._-]/u.test(nombre);
const idValido = (id: string) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) && id.length === 36;
const entero = (n: number) => Number.isSafeInteger(n) && n >= 0;
const noExiste = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

function enDisco<T>(hacer: () => T): T {
  try {
    return hacer();
  } catch (error) {
    if (error instanceof ErrorRegistro) throw error;
    throw new ErrorRegistro("registro");
  }
}

/** En Linux se recorren los directorios por descriptor para que un enlace cambiado a la vez no redirija la escritura. */
function enCarpeta<T>(raiz: string, partes: string[], crear: boolean, hacer: (ruta: string) => T): T {
  if (!partes.length) return hacer(raiz);
  const [parte, ...resto] = partes;
  const ruta = join(raiz, parte);
  if (crear) {
    try {
      mkdirSync(ruta, { mode: 0o700 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
  if (process.platform !== "linux") {
    if (!lstatSync(ruta).isDirectory()) throw new ErrorRegistro("registro");
    return enCarpeta(ruta, resto, crear, hacer);
  }
  const fd = openSync(ruta, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    return enCarpeta(`/proc/self/fd/${fd}`, resto, crear, hacer);
  } finally {
    closeSync(fd);
  }
}

function conArchivo<T>(ruta: string, flags: number, hacer: (fd: number) => T): T {
  if (process.platform !== "linux") {
    try {
      if (!lstatSync(ruta).isFile()) throw new ErrorRegistro("registro");
    } catch (error) {
      if (!noExiste(error)) throw error;
    }
  }
  const fd = openSync(ruta, flags | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  try {
    if (!fstatSync(fd).isFile()) throw new ErrorRegistro("registro");
    return hacer(fd);
  } finally {
    closeSync(fd);
  }
}

export function listar(raiz: string): Registro {
  return enDisco(() => {
    let texto: string;
    try {
      texto = conArchivo(join(raiz, "registro.json"), constants.O_RDONLY, (fd) => readFileSync(fd, "utf8"));
    } catch (error) {
      if (noExiste(error)) return { v: 1, proyectos: ["general"], chats: [] };
      throw error;
    }

    const r: Registro = JSON.parse(texto);
    if (r?.v !== 1 || !Array.isArray(r.proyectos) || !Array.isArray(r.chats)
      || !r.proyectos.includes("general") || !r.proyectos.every((p) => typeof p === "string" && nombreValido(p))
      || new Set(r.proyectos).size !== r.proyectos.length
      || !r.chats.every((c) => c && typeof c.id === "string" && idValido(c.id) && typeof c.titulo === "string"
        && r.proyectos.includes(c.proyecto) && entero(c.creado) && entero(c.tocado) && entero(c.turnos)
        && [undefined, "claude", "dsh"].includes(c.arnes))
      || new Set(r.chats.map((c) => c.id)).size !== r.chats.length) throw new ErrorRegistro("registro");
    // Un chat de antes de que hubiera arneses es de Claude.
    for (const c of r.chats) c.arnes ??= "claude";
    return r;
  });
}

function guardar(raiz: string, registro: Registro): void {
  const temporal = join(raiz, `.registro-${randomUUID()}.tmp`);
  const fd = openSync(temporal, "wx", 0o600);
  let publicado = false;
  try {
    try {
      writeFileSync(fd, JSON.stringify(registro) + "\n");
    } finally {
      closeSync(fd);
    }
    renameSync(temporal, join(raiz, "registro.json"));
    publicado = true;
  } finally {
    if (!publicado) unlinkSync(temporal);
  }
}

export function crearProyecto(raiz: string, nombre: string): void {
  if (!nombreValido(nombre)) throw new ErrorRegistro("nombre");
  enDisco(() => {
    const registro = listar(raiz);
    enCarpeta(raiz, ["proyectos", nombre], true, () => {});
    if (registro.proyectos.includes(nombre)) return;
    registro.proyectos.push(nombre);
    guardar(raiz, registro);
  });
}

export function nuevoChat(raiz: string, proyecto: string, arnes: Arnes = "claude"): { id: string } {
  return enDisco(() => {
    if (arnes !== "claude" && arnes !== "dsh") throw new ErrorRegistro("arnes");
    const registro = listar(raiz);
    if (!registro.proyectos.includes(proyecto)) throw new ErrorRegistro("falta");
    enCarpeta(raiz, ["proyectos", proyecto], true, () => {});
    const id = randomUUID();
    const ahora = Date.now();
    registro.chats.push({ id, titulo: "", proyecto, creado: ahora, tocado: ahora, turnos: 0, arnes });
    guardar(raiz, registro);
    return { id };
  });
}

function buscar(registro: Registro, id: string): Chat {
  const chat = registro.chats.find((c) => c.id === id);
  if (!chat) throw new ErrorRegistro("falta");
  return chat;
}

export function anotar(raiz: string, id: string, item: Item): void {
  if (item.t === "ev" && !["mensaje", "resultado", "fin"].includes(item.e.tipo) && !(item.e.tipo === "contexto" && item.e.usage)) return;
  enDisco(() => {
    buscar(listar(raiz), id);
    enCarpeta(raiz, ["estado", "hilos"], true, (ruta) => {
      conArchivo(join(ruta, `${id}.jsonl`), constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND, (fd) => {
        writeFileSync(fd, JSON.stringify(item) + "\n");
      });
    });
  });
}

export function historial(raiz: string, id: string): Item[] {
  return enDisco(() => {
    buscar(listar(raiz), id);
    try {
      return enCarpeta(raiz, ["estado", "hilos"], false, (ruta) =>
        conArchivo(join(ruta, `${id}.jsonl`), constants.O_RDONLY, (fd) =>
          readFileSync(fd, "utf8").split("\n").filter(Boolean).map((linea) => JSON.parse(linea))));
    } catch (error) {
      if (noExiste(error)) return [];
      throw error;
    }
  });
}

export function tocar(raiz: string, id: string, cambios: { titulo?: string; turnos?: number }): void {
  enDisco(() => {
    const registro = listar(raiz);
    const chat = buscar(registro, id);
    if (cambios.titulo !== undefined) chat.titulo = cambios.titulo;
    if (cambios.turnos !== undefined) chat.turnos = cambios.turnos;
    chat.tocado = Date.now();
    guardar(raiz, registro);
  });
}

export function borrarChat(raiz: string, id: string): void {
  enDisco(() => {
    const registro = listar(raiz);
    const chat = buscar(registro, id);
    try {
      enCarpeta(raiz, ["estado", "hilos"], false, (ruta) => unlinkSync(join(ruta, `${id}.jsonl`)));
    } catch (error) {
      if (!noExiste(error)) throw error;
    }
    registro.chats = registro.chats.filter((c) => c !== chat);
    guardar(raiz, registro);
  });
}

/** Tokens de entrada de un `usage` (lo que pesa la conversación en contexto); `null` si no trae dato. */
export function tokensDeUso(u: { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } | undefined): number | null {
  if (!u) return null;
  const campos = [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens];
  if (!campos.some((n) => typeof n === "number" && Number.isFinite(n))) return null;
  return campos.reduce<number>((s, n) => s + (typeof n === "number" && Number.isFinite(n) ? n : 0), 0);
}

/** Últimos tokens usados informados en el historial de un chat privado; `null` si no hay dato. */
export function usadosDeHistorial(items: readonly Item[]): number | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.t === "ev" && it.e.tipo === "contexto") {
      const n = tokensDeUso(it.e.usage);
      if (n !== null) return n;
    }
  }
  return null;
}

/** Versión para texto plano del título corto, sin las dependencias de los líderes de la ventana. */
export function tituloDe(texto: string): string {
  const base = texto.split("\n").find((linea) => linea.trim())?.trim().replace(/\s+/g, " ") ?? "";
  const sinSaludo = base
    .replace(/^(?:hola|holi|buen día|buenos días|buenas tardes|buenas noches|buenas|hey|che|hi|hello)\b[\s,!.:;¡-]*/iu, "")
    .replace(/^(?:[Ss]oy|[Mm]e llamo|[Mm]i nombre es|I['’]?m|I am|[Mm]y name is)\s+\p{Lu}\p{L}*[\s,!.:;-]*(?:y\s+|and\s+)?/u, "");
  let titulo = "";
  for (const frase of sinSaludo.split(/(?<=[.!?…])\s+/u)) {
    titulo = titulo ? `${titulo} ${frase}` : frase;
    if (titulo.replace(/[.!?…]+$/u, "").length >= 15) break;
  }
  titulo = titulo.replace(/[.!?…]+$/u, "").trim() || base;
  if (titulo.length > 60) {
    const corte = titulo.slice(0, 59);
    const espacio = corte.lastIndexOf(" ");
    titulo = `${(espacio > 20 ? corte.slice(0, espacio) : corte).replace(/[\s,;:.-]+$/u, "")}…`;
  }
  return titulo && sinSaludo !== base ? titulo[0].toLocaleUpperCase() + titulo.slice(1) : titulo;
}
