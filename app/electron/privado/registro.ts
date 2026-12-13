import { randomUUID } from "node:crypto";
import { closeSync, constants, openSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { esModo, type Evento, type Modo } from "../lider-arma.ts";
import { abrirArchivoSinEnlaces, apartarSiNoEsArchivo, borrarSinEnlaces, enCarpetaSinEnlaces, leerArchivoSinEnlaces, leerColaSinEnlaces } from "./sin-enlaces.ts";

/** Qué programa corre el chat: se elige al crearlo y no cambia. */
export type Arnes = "claude" | "dsh";
/** `modo` (sin él, automático), `modoPrevio` (sólo en plan) y `effort` (sin él, el del modelo) los elige la persona en el chat. */
export type Chat = { id: string; titulo: string; proyecto: string; creado: number; tocado: number; turnos: number; arnes: Arnes; modo?: Modo; modoPrevio?: Modo; effort?: string };
export const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
const esEffort = (e: unknown): boolean => (EFFORTS as readonly unknown[]).includes(e);
/** `apartado`: la lista anterior no era un archivo y se apartó; la ventana lo avisa mientras no haya chats. */
type Registro = { v: 1; proyectos: string[]; chats: Chat[]; apartado?: boolean };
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
/** Lo más que se lee de un historial: si pasa, se muestra lo último. */
export const TOPE_HISTORIAL = 32 * 1024 * 1024;
const noExiste = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

function enDisco<T>(hacer: () => T): T {
  try {
    return hacer();
  } catch (error) {
    if (error instanceof ErrorRegistro) throw error;
    throw new ErrorRegistro("registro");
  }
}

export function listar(raiz: string): Registro {
  return enDisco(() => {
    const archivo = join(raiz, "registro.json");
    if (apartarSiNoEsArchivo(archivo)) guardar(raiz, { v: 1, proyectos: ["general"], chats: [], apartado: true });
    let texto: string;
    try {
      texto = leerArchivoSinEnlaces(archivo);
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
    for (const c of r.chats) {
      c.arnes ??= "claude";
      // Un modo o un esfuerzo raros se olvidan: son comodidad, no vale la pena apartar la lista.
      if (!esModo(c.modo)) delete c.modo;
      if (c.modo !== "plan" || !esModo(c.modoPrevio) || c.modoPrevio === "plan") delete c.modoPrevio;
      if (!esEffort(c.effort)) delete c.effort;
    }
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
    enCarpetaSinEnlaces(raiz, ["proyectos", nombre], true, () => {});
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
    enCarpetaSinEnlaces(raiz, ["proyectos", proyecto], true, () => {});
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

/** El texto de la nota que queda en un historial apartado: la ventana lo reconoce y lo muestra en su idioma. */
export const NOTA_HISTORIAL_APARTADO = "privado:historial-apartado";

function agregar(ruta: string, item: Item): void {
  const fd = abrirArchivoSinEnlaces(ruta, constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND);
  try {
    writeFileSync(fd, JSON.stringify(item) + "\n");
  } finally {
    closeSync(fd);
  }
}

/** Un historial que el agente cambió por otra cosa se aparta, y el chat arranca uno nuevo que lo dice. */
function revisarHistorial(ruta: string): void {
  if (!apartarSiNoEsArchivo(ruta)) return;
  const e: Evento = { tipo: "aviso", aviso: { clase: "nota", texto: NOTA_HISTORIAL_APARTADO, grave: false } };
  agregar(ruta, { t: "ev", e, ts: Date.now() });
}

export function anotar(raiz: string, id: string, item: Item): void {
  if (item.t === "ev" && !["mensaje", "resultado", "fin"].includes(item.e.tipo) && !(item.e.tipo === "contexto" && item.e.usage)) return;
  enDisco(() => {
    buscar(listar(raiz), id);
    enCarpetaSinEnlaces(raiz, ["estado", "hilos"], true, (carpeta) => {
      const ruta = join(carpeta, `${id}.jsonl`);
      revisarHistorial(ruta);
      agregar(ruta, item);
    });
  });
}

/** Un aviso del host que queda en el hilo (`anotar` descarta los demás avisos: son del momento). */
export function anotarNota(raiz: string, id: string, texto: string): Evento {
  const e: Evento = { tipo: "aviso", aviso: { clase: "nota", texto, grave: true } };
  enDisco(() => {
    buscar(listar(raiz), id);
    enCarpetaSinEnlaces(raiz, ["estado", "hilos"], true, (carpeta) => {
      const ruta = join(carpeta, `${id}.jsonl`);
      revisarHistorial(ruta);
      agregar(ruta, { t: "ev", e, ts: Date.now() });
    });
  });
  return e;
}

export function historial(raiz: string, id: string): Item[] {
  return enDisco(() => {
    buscar(listar(raiz), id);
    try {
      return enCarpetaSinEnlaces(raiz, ["estado", "hilos"], false, (carpeta) => {
        const ruta = join(carpeta, `${id}.jsonl`);
        revisarHistorial(ruta);
        return leerColaSinEnlaces(ruta, TOPE_HISTORIAL).split("\n").filter(Boolean).map((linea) => JSON.parse(linea));
      });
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

/** Cambia el título de un chat en `registro.json`. No toca `tocado` para no reordenar la lista. */
export function renombrarChat(raiz: string, id: string, titulo: string): string {
  if (/[\0\r\n\u2028\u2029]/.test(titulo)) throw new ErrorRegistro("nombre");
  const limpio = titulo.replace(/\s+/g, " ").trim();
  if (!limpio || [...limpio].length > 80) throw new ErrorRegistro("nombre");
  enDisco(() => {
    const registro = listar(raiz);
    const chat = buscar(registro, id);
    chat.titulo = limpio;
    guardar(raiz, registro);
  });
  return limpio;
}

/** El modo y el esfuerzo de un chat. No toca `tocado`: cambiarlos no reordena la lista. */
export function configurar(raiz: string, id: string, cambios: { modo?: Modo; modoPrevio?: Modo; effort?: string }): void {
  if (cambios.modo !== undefined && !esModo(cambios.modo)) throw new ErrorRegistro("falta");
  if (cambios.effort !== undefined && !esEffort(cambios.effort)) throw new ErrorRegistro("falta");
  enDisco(() => {
    const registro = listar(raiz);
    const chat = buscar(registro, id);
    if (cambios.modo !== undefined) {
      chat.modo = cambios.modo;
      chat.modoPrevio = cambios.modoPrevio;
    }
    if (cambios.effort !== undefined) chat.effort = cambios.effort;
    guardar(raiz, registro);
  });
}

/**
 * Corre `hacer` en una carpeta de la bóveda que puede no estar. Si falta, o el agente puso un enlace u otra cosa en
 * el camino, no hay nada de este chat que borrar ahí (y nunca se sigue el enlace).
 */
function siEstaLaCarpeta(raiz: string, partes: readonly string[], hacer: (carpeta: string) => void): void {
  try {
    enCarpetaSinEnlaces(raiz, partes, false, hacer);
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP" || message === "no es una carpeta") return;
    throw error;
  }
}

/** Lo que dejó el chat además de su hilo: los adjuntos y lo que guardó su programa (la transcripción y sus anexos). */
function borrarRastros(raiz: string, id: string): void {
  const borrar = (partes: readonly string[], ...nombres: string[]) => siEstaLaCarpeta(raiz, partes, (carpeta) => {
    for (const nombre of nombres) {
      const ruta = join(carpeta, nombre);
      // `borrarSinEnlaces` es sólo de Linux; `rmSync` tampoco sigue un enlace.
      if (process.platform === "linux") borrarSinEnlaces(ruta);
      else rmSync(ruta, { recursive: true, force: true });
    }
  });
  borrar(["estado", "adjuntos"], id);
  const claude = ["estado", "claude"];
  siEstaLaCarpeta(raiz, [...claude, "projects"], (carpeta) => {
    for (const d of readdirSync(carpeta, { withFileTypes: true }))
      if (d.isDirectory()) borrar([...claude, "projects", d.name], `${id}.jsonl`, id);
  });
  for (const nombre of ["file-history", "session-env", "tasks"]) borrar([...claude, nombre], id);
  borrar([...claude, "debug"], `${id}.txt`);
  borrar(["estado", "dsh", "dsh"], `${id}.jsonl`, `${id}.json`, `${id}.patch.yml`);
}

export function borrarChat(raiz: string, id: string): void {
  enDisco(() => {
    const registro = listar(raiz);
    const chat = buscar(registro, id);
    // Antes que la lista: si algo no se puede borrar, el chat sigue ahí para reintentar.
    borrarRastros(raiz, id);
    try {
      enCarpetaSinEnlaces(raiz, ["estado", "hilos"], false, (ruta) => unlinkSync(join(ruta, `${id}.jsonl`)));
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
