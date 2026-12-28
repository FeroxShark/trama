// Cuántas veces compactó un chat, sin trabar la app aunque el transcript pese cientos de MB: se lee de a pedazos, sólo se parsean los
// renglones que pueden contar y se cede el turno cada pocos ms. La cuenta la hace el mismo `sumarAConv` de la lectura entera.
// En disco quedan sólo números por ruta, para seguir desde donde quedó: de lo ya contado se releen apenas dos renglones (el del
// último mensaje y el último que movió la cadena), que alcanzan para seguir sumando. Si hace falta más, se cuenta de nuevo.
import path from "node:path";
import { performance } from "node:perf_hooks";
import { crc32 } from "node:zlib";
import { escribirAtomico, leerJson } from "./cli/base/archivo.ts";
import { adelgazarConv, conteoDe, convNueva, sumarAConv } from "./lider-arma.ts";
import { estadoHilos } from "./rutas.ts";
import { abrirTranscript, estadoTranscript, type Abierto as Archivo } from "./transcript-zst.ts";

export type Conteo = { compactaciones: number; dejo?: number };

const TROZO = 1 << 20;
const TURNO_MS = 6;
/** Más que esto sin contar no frena la primera página: se pide aparte. */
const SEGUIR_MAX = 1 << 22;
const HUELLA = 256;
const MAX_DISCO = 256;
const MARCAS = ['"user"', '"assistant"', '"compact_boundary"', '"trama_destrabo"', '"queued_command"'];

/** Filtro barato antes de `JSON.parse`: los renglones sin ninguno de estos tipos los descarta `sumarAConv`. */
export const puedeContar = (l: string | Buffer): boolean => MARCAS.some((m) => l.includes(m));

// ---- En disco ----

/** `ultimo` y `cola`: dónde empiezan esos dos renglones (-1: no hay). `abierto`: `dejo` salió del último mensaje, que puede crecer. */
const CAMPOS = ["bytes", "tam", "fecha", "ino", "compactaciones", "dejo", "abierto", "ultimo", "cola", "huella"] as const;
type Guardado = Record<(typeof CAMPOS)[number], number>;

export const rutaCacheConteo = () => path.join(estadoHilos(), "conteo-chats.json");

/** Un caché roto o de otra versión se ignora. */
async function leerDisco(): Promise<Record<string, Guardado>> {
  const j = await leerJson<{ version?: unknown; entradas?: Record<string, Guardado> }>(rutaCacheConteo());
  return j?.version === 1 && j.entradas && typeof j.entradas === "object" ? j.entradas : {};
}

async function guardado(clave: string): Promise<Guardado | null> {
  const g = (await leerDisco())[clave];
  return g && CAMPOS.every((k) => Number.isFinite(g[k])) && g.compactaciones >= 0 && g.compactaciones <= g.bytes && g.bytes <= g.tam ? g : null;
}

let escritura: Promise<unknown> = Promise.resolve();
function guardar(clave: string, g: Guardado): Promise<unknown> {
  escritura = escritura.then(async () => {
    const entradas = await leerDisco();
    delete entradas[clave]; // queda al final: las que se sueltan son las que hace más que no se usan
    entradas[clave] = g;
    for (const k of Object.keys(entradas).slice(0, -MAX_DISCO)) delete entradas[k];
    await escribirAtomico(rutaCacheConteo(), JSON.stringify({ version: 1, entradas }) + "\n");
  }).catch(() => {});
  return escritura;
}

// ---- Buscar y leer renglones sueltos ----

/** Dónde empieza el renglón que pasa por el byte `pos`. */
async function inicioDeRenglon(f: Archivo, pos: number): Promise<number> {
  const b = Buffer.allocUnsafe(1 << 16);
  for (let fin = pos; fin > 0; ) {
    const ini = Math.max(0, fin - b.length);
    const { bytesRead } = await f.read(b, 0, fin - ini, ini);
    const nl = b.subarray(0, bytesRead).lastIndexOf(10);
    if (nl >= 0) return ini + nl + 1;
    fin = ini;
  }
  return 0;
}

/** ¿Alguna de esas líneas está antes del byte `hasta`? Busca los bytes de su `uuid`, sin parsear nada. Devuelve dónde empieza, o `null`. */
export async function estanAntes(f: Archivo, buscadas: ReadonlySet<string>, hasta: number): Promise<number | null> {
  const agujas = [...buscadas].map((u) => Buffer.from(`"${u}"`));
  const margen = Math.max(...agujas.map((a) => a.length)) + 16;
  const b = Buffer.allocUnsafe(TROZO + margen);
  // Lo que se busca suele estar cerca del final: el primer pedazo es chico y crece.
  for (let fin = hasta, paso = 1 << 16; fin > 0; paso = Math.min(TROZO, paso * 2)) {
    const ini = Math.max(0, fin - paso);
    // Un poco más allá de `fin`: la que quedó partida entre dos pedazos.
    const largo = Math.min(hasta, fin + margen) - ini;
    const { bytesRead } = await f.read(b, 0, largo, ini);
    const trozo = b.subarray(0, bytesRead);
    let hallada = Infinity;
    for (const a of agujas) {
      // Como `uuid` de una línea, no como `parentUuid` de otra.
      for (let k = trozo.indexOf(a); k >= 0; k = trozo.indexOf(a, k + 1))
        if (/"uuid"\s*:\s*$/.test(trozo.toString("latin1", Math.max(0, k - 16), k))) {
          hallada = Math.min(hallada, k);
          break;
        }
    }
    if (hallada < Infinity) return inicioDeRenglon(f, ini + hallada);
    fin = ini;
  }
  return null;
}

async function renglonEn(f: Archivo, pos: number, hasta: number): Promise<any> {
  const partes: Buffer[] = [];
  while (pos < hasta) {
    const b = Buffer.allocUnsafe(Math.min(1 << 14, hasta - pos));
    const { bytesRead } = await f.read(b, 0, b.length, pos);
    if (bytesRead <= 0) break;
    const nl = b.subarray(0, bytesRead).indexOf(10);
    partes.push(b.subarray(0, nl < 0 ? bytesRead : nl));
    if (nl >= 0) break;
    pos += bytesRead;
  }
  try {
    return JSON.parse(Buffer.concat(partes).toString("utf8"));
  } catch {
    return null;
  }
}

/** Llama a `fn` con cada renglón terminado de `[desde, hasta)` y el byte donde empieza. Devuelve lo que quedó sin salto de línea. */
async function porRenglon(f: Archivo, desde: number, hasta: number, fn: (linea: Buffer, pos: number) => void): Promise<{ fin: number; resto: Buffer }> {
  const b = Buffer.allocUnsafe(Math.min(TROZO, hasta - desde));
  let partes: Buffer[] = [];
  let fin = desde;
  let turno = performance.now();
  for (let pos = desde; pos < hasta; ) {
    const { bytesRead } = await f.read(b, 0, Math.min(b.length, hasta - pos), pos);
    if (bytesRead <= 0) break;
    const trozo = b.subarray(0, bytesRead);
    let i = 0;
    for (let nl = trozo.indexOf(10); nl >= 0; nl = trozo.indexOf(10, i)) {
      const linea = partes.length ? Buffer.concat([...partes, trozo.subarray(i, nl)]) : trozo.subarray(i, nl);
      partes = [];
      if (linea.length) fn(linea, fin);
      i = nl + 1;
      fin = pos + i;
      // A mano y no por cada lectura: de un comprimido ya en memoria, `read` no suelta el turno.
      if (performance.now() - turno > TURNO_MS) {
        await new Promise((r) => setImmediate(r));
        turno = performance.now();
      }
    }
    if (i < trozo.length) partes.push(Buffer.from(trozo.subarray(i)));
    pos += bytesRead;
  }
  return { fin, resto: Buffer.concat(partes) };
}

// ---- Contar ----

/** Cuenta `[0, size)`, o sigue desde `base`. `null`: con `base` no alcanza (se volvió atrás a antes de lo ya contado). */
async function recorrer(f: Archivo, size: number, base: Guardado | null): Promise<Omit<Guardado, "tam" | "fecha" | "ino" | "huella"> | null> {
  const est = convNueva();
  /** En qué renglón quedó cada mensaje: al volver atrás, el último vuelve a ser uno de antes. */
  const renglonDe = new WeakMap<object, number>();
  let cola = -1;
  const sumar = (o: any, pos: number) => {
    const antes = est.todos.length;
    const colaAntes = est.cola;
    sumarAConv(est, o);
    const ult = est.todos.at(-1);
    // Uno nuevo, o uno que sumó un bloque. Volver atrás a uno que ya estaba no cambia su renglón.
    if (ult && (!renglonDe.has(ult) || (o?.type === "assistant" && o.isSidechain !== true))) renglonDe.set(ult, pos);
    if (est.cola !== colaAntes) cola = pos;
    // Sólo lo recién sumado: repasar todo en cada renglón sería cuadrático.
    adelgazarConv({ ...est, todos: est.todos.slice(Math.max(0, Math.min(antes, est.todos.length) - 1)) });
  };
  /** Siguiendo: los `uuid` de lo que se lee ahora, y los padres que no están ahí (pueden ser de antes). */
  const vistos = new Set<string>();
  const sueltos = new Set<string>();
  if (base) {
    const semillas: { o: any; pos: number }[] = [];
    for (const pos of [...new Set([base.ultimo, base.cola])].filter((p) => p >= 0).sort((a, b) => a - b)) {
      const o = await renglonEn(f, pos, base.bytes);
      if (!o) return null;
      semillas.push({ o, pos });
    }
    // El que movió la cadena, si es anterior al del último mensaje (hubo un aviso en el medio), no es ese mensaje: sólo presta su
    // `uuid`. Volver a él queda sin resolver y se cuenta de nuevo.
    const suelta = base.cola >= 0 && base.cola < base.ultimo ? semillas.shift()!.o.uuid : undefined;
    // El estado de antes, armado con renglones: tantas compactaciones como había y un mensaje que dejó lo que se había visto.
    const propias = semillas.filter((s) => s.o.subtype === "compact_boundary").length;
    for (let i = propias; i < base.compactaciones; i++) sumarAConv(est, { type: "system", subtype: "compact_boundary" });
    // Si ese mensaje es el último puede sumar bloques: el `usage` va en él (su último bloque puede venir sin), no en uno aparte.
    const abierta = base.abierto ? semillas.find((s) => s.pos === base.ultimo)?.o.message : undefined;
    if (abierta) abierta.usage ??= { input_tokens: base.dejo };
    else if (base.dejo) sumarAConv(est, { type: "assistant", message: { usage: { input_tokens: base.dejo } } });
    for (const s of semillas) sumar(s.o, s.pos);
    if (suelta) {
      est.cola = suelta;
      cola = base.cola;
    }
  }
  const renglon = (linea: Buffer, pos: number) => {
    if (!puedeContar(linea)) {
      if (!base) return;
      const k = linea.lastIndexOf('"uuid":"');
      if (k >= 0) vistos.add(linea.toString("latin1", k + 8, linea.indexOf('"', k + 8)));
      return;
    }
    let o: any;
    try {
      o = JSON.parse(linea.toString("utf8"));
    } catch {
      return;
    }
    if (base) {
      if (typeof o?.uuid === "string") vistos.add(o.uuid);
      const padre = o?.parentUuid;
      if (typeof padre === "string" && o.isSidechain !== true && (o.type === "user" || o.type === "assistant") && padre !== est.cola && !est.posDe.has(padre) && !vistos.has(padre)) sueltos.add(padre);
    }
    sumar(o, pos);
  };
  const { fin, resto } = await porRenglon(f, base?.bytes ?? 0, size, renglon);
  let bytes = fin;
  // Un último renglón sin salto que ya es un JSON entero cuenta (un objeto no es prefijo de otro).
  if (resto.length) {
    try {
      JSON.parse(resto.toString("utf8"));
      renglon(resto, fin);
      bytes = size;
    } catch {}
  }
  // Colgar de un mensaje de antes es volver atrás; de una línea que no es mensaje (un aviso del sistema), no.
  for (const padre of sueltos) {
    const pos = await estanAntes(f, new Set([padre]), base!.bytes);
    if (pos === null) continue;
    const o = await renglonEn(f, pos, base!.bytes);
    if (!o || o.type === "user" || o.type === "assistant" || (o.type === "attachment" && o.attachment?.type === "queued_command" && o.attachment.commandMode === "prompt")) return null;
  }
  const ultimo = renglonDe.get(est.todos.at(-1) ?? est) ?? -1;
  const { compactaciones, dejo } = conteoDe(est);
  const abierto = dejo !== undefined && conteoDe({ ...est, todos: est.todos.slice(0, -1) }).dejo === undefined;
  return { bytes, compactaciones, dejo: dejo ?? 0, abierto: Number(abierto), ultimo, cola };
}

/** Los últimos bytes contados: si cambiaron, el archivo se reescribió. */
async function huellaDe(f: Archivo, bytes: number): Promise<number> {
  const b = Buffer.alloc(Math.min(HUELLA, bytes));
  if (b.length) await f.read(b, 0, b.length, bytes - b.length);
  return crc32(b);
}

const aConteo = (g: Guardado): Conteo => (g.dejo ? { compactaciones: g.compactaciones, dejo: g.dejo } : { compactaciones: g.compactaciones });

/** La cuenta de todo `archivo`. Con `soloSeguir`, `null` si no se había contado o falta mucho. `null` también si no se puede leer. */
export async function contar(archivo: string, soloSeguir = false): Promise<Conteo | null> {
  const clave = path.resolve(archivo);
  const previo = await guardado(clave);
  if (soloSeguir && !previo) return null;
  let f: Archivo | undefined;
  try {
    const ahora = await estadoTranscript(archivo);
    if (previo && ahora.size === previo.tam && ahora.mtimeMs === previo.fecha && ahora.ino === previo.ino) return aConteo(previo);
    f = await abrirTranscript(archivo);
    const { size, mtimeMs: fecha, ino } = await f.stat();
    const base = previo && previo.ino === ino && size >= previo.tam && (await huellaDe(f, previo.bytes)) === previo.huella ? previo : null;
    if (soloSeguir && (!base || size - base.bytes > SEGUIR_MAX)) return null;
    let nuevo: Guardado;
    if (base && size === base.bytes) nuevo = { ...base, tam: size, fecha };
    else {
      const r = (base && (await recorrer(f, size, base))) || (soloSeguir ? null : await recorrer(f, size, null));
      if (!r) return null;
      nuevo = { ...r, tam: size, fecha, ino, huella: await huellaDe(f, r.bytes) };
    }
    await guardar(clave, nuevo);
    return aConteo(nuevo);
  } catch {
    return null;
  } finally {
    await f?.close().catch(() => {});
  }
}
