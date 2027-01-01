// El tablero de pendientes del usuario (el CLI `tablero`). La app lo lee de `vista.json`, que el CLI
// regenera en cada escritura, y de `tablero listar` / `tablero proyectos` para lo que la vista no
// trae (lo hecho, los proyectos, los pospuestos). Todo lo que escribe lo escribe el CLI (execFile, sin shell): la
// app nunca toca `items.jsonl`. Node puro, como pa.ts, para probarlo con un tablero temporal:
//   TABLERO_DIR=$(mktemp -d) node --test tests/tablero.test.ts
import { mirarCarpeta, type Mirada } from "./mirar.ts";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { comandoPropio, entornoPa, lanzarCmd } from "./binario.ts";
import { errorT } from "./errores.ts";
import { dichoPorStderr } from "./pa-error.ts";
import { plataformaActual, vistaTablero, type Plataforma } from "./rutas.ts";
import { panelDelTablero } from "./panel-tablero.ts";
import type { PreguntaDeTablero } from "./espera-dueno.ts";
import { preguntasEsperan } from "./tablero-cuenta.ts";

type Env = Record<string, string | undefined>;

/** `HILOS_TABLERO`, el `tablero` del PATH o `~/.local/bin/tablero`. */
export const TABLERO_CMD = comandoPropio("tablero", process.env, os.homedir());
export const TABLERO = TABLERO_CMD[TABLERO_CMD.length - 1];
const ENV = entornoPa(process.env, os.homedir()) as NodeJS.ProcessEnv;

/** Dónde deja el CLI la vista: la misma regla que él (`TABLERO_VISTA`, `$TABLERO_DIR/vista.json`, el estado). */
export function rutaVista(env: Env, home: string, plat: Plataforma = plataformaActual()): string {
  return vistaTablero(env, home, plat);
}

export const VISTA = rutaVista(process.env, os.homedir());

const DEBOUNCE_MS = 150;
const TOPE_MS = 15_000;
/** Lo hecho que se manda: lo cerrado en estos días. */
export const DIAS_HECHO = 7;
/** Lo tirado que se manda (el repaso de ideas lo ofrece para recuperar): lo de estos días, y a lo sumo tantos. */
export const DIAS_TIRADO = 30;
const TIRADO_MAX = 100;

/** Las columnas a las que se puede mover una tarjeta (`hecho` y `tirado` van por `cerrar` y `tirar`). */
export const COLUMNAS = ["bandeja", "sigue", "en-curso", "espera-dueno", "espera-externo", "ideas"] as const;
/** Lo que entiende `--hasta`: una fecha, `hoy`, `mañana`, `+3d`, `+2s` o `ya` (lo trae de vuelta). */
const HASTA = /^(\d{4}-\d{2}-\d{2}|hoy|mañana|ya|\+\d{1,3}[ds])$/;
const LARGO_TITULO = 500;
/** Lo que contesta la persona se guarda entero (el tope sólo cuida el argv). */
const LARGO_RESPUESTA = 20_000;

/** Corre `tablero` y devuelve su stdout; si falla, rechaza con lo que dijo por stderr (pa-error.ts). */
const correr = (args: string[]): Promise<string> => correrConAvisos(args).then((r) => r.stdout);

/** Igual, con lo que avisó por stderr. */
function correrConAvisos(args: string[]): Promise<{ stdout: string; avisos: string }> {
  return new Promise((ok, mal) => {
    lanzarCmd(TABLERO_CMD, args, { env: ENV, maxBuffer: 32 * 1024 * 1024, timeout: TOPE_MS }, (err, stdout, stderr) => {
      if (!err) return ok({ stdout, avisos: String(stderr) });
      const dijo = dichoPorStderr(stderr, TABLERO);
      mal(new Error(dijo || `tablero ${args[0]}: ${err.message}`));
    });
  });
}

// --- Argumentos ------------------------------------------------------------------
// Todo va validado: son argumentos de un CLI. Los valores van pegados a su flag (`--x=v`) y el
// título después de `--`: un "-" adelante no puede pasar por flag.

function idItem(x: unknown): string {
  // Llega sin el prefijo de su máquina (maquinas.ts lo saca al enrutar): `"12"` vale como 12.
  const n = Number(x);
  if (!Number.isInteger(n) || n <= 0) throw errorT("main.tableroIdRaro", { v: String(x) });
  return String(n);
}

export function argvMover(id: unknown, columna: unknown): string[] {
  if (!(COLUMNAS as readonly string[]).includes(String(columna))) throw errorT("main.tableroColumnaRara", { v: String(columna) });
  return ["mover", idItem(id), `--columna=${columna}`];
}

export const argvCerrar = (id: unknown): string[] => ["cerrar", idItem(id)];

/** `tablero tildar <id> <n…> [--no]`: tilda (o destilda) renglones; con todos tildados el CLI pasa el item a hecho. */
export function argvTildar(id: unknown, numeros: unknown, hecho: unknown): string[] {
  const ns = Array.isArray(numeros) ? numeros : [numeros];
  if (!ns.length || ns.length > 99 || !ns.every((n) => Number.isInteger(n) && n >= 1 && n <= 999)) throw errorT("main.tableroRenglonRaro", { v: String(numeros) });
  return ["tildar", idItem(id), ...(hecho === false ? ["--no"] : []), ...ns.map(String)];
}

export const argvTirar = (id: unknown): string[] => ["tirar", idItem(id)];

export function argvPosponer(id: unknown, hasta: unknown): string[] {
  const h = String(hasta ?? "").trim().toLowerCase();
  if (!HASTA.test(h)) throw errorT("main.tableroHastaRaro", { v: String(hasta) });
  return ["mover", idItem(id), `--hasta=${h}`];
}

export function argvAgregar(texto: unknown, proyecto: unknown): string[] {
  const titulo = String(texto ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .trim()
    .slice(0, LARGO_TITULO);
  if (!titulo) throw errorT("main.tableroTextoVacio");
  const p = String(proyecto ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .trim();
  return ["agregar", "--origen=trama", ...(p ? [`--proyecto=${p}`] : []), "--", titulo];
}

/** Lo que el usuario contestó, ya mirado: una pregunta (un botón, o texto libre), una prueba, o `null` (sacar la respuesta). */
export type RespuestaCli = { tipo: "pregunta"; opcion?: string; texto?: string; /** Sólo si sigue sin contestar: no pisa lo que se contestó desde otro lado (nucleo.ts). */ siAbierta?: true } | { tipo: "prueba"; anda: boolean; nota?: string } | null;

const unaLinea = (x: unknown, tope = LARGO_TITULO) =>
  String(x ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .trim()
    .slice(0, tope);

/** `tablero responder <id> …`: la respuesta queda en el item, que no se cierra ni se mueve. Valores pegados a su flag. */
export function argvResponder(id: unknown, r: unknown): string[] {
  const base = ["responder", idItem(id)];
  if (r === null) return [...base, "--borrar"];
  const x = r as Partial<{ tipo: unknown; opcion: unknown; texto: unknown; anda: unknown; nota: unknown }> | undefined;
  if (x?.tipo === "prueba") {
    if (typeof x.anda !== "boolean") throw errorT("main.tableroRespuestaRara");
    const nota = unaLinea(x.nota, LARGO_RESPUESTA);
    return [...base, x.anda ? "--anda" : "--no-anda", ...(nota ? [`--nota=${nota}`] : [])];
  }
  if (x?.tipo === "pregunta") {
    const opcion = x.opcion == null ? "" : String(x.opcion);
    if (opcion && !/^[a-z0-9]{1,3}$/i.test(opcion)) throw errorT("main.tableroRespuestaRara");
    const texto = unaLinea(x.texto, LARGO_RESPUESTA);
    if (!opcion && !texto) throw errorT("main.tableroRespuestaRara");
    return [...base, ...(texto ? [`--respuesta=${texto}`] : []), ...(opcion ? [`--opcion=${opcion}`] : [])];
  }
  throw errorT("main.tableroRespuestaRara");
}

// --- Leer ------------------------------------------------------------------------

/** Cuántas preguntas esperan al usuario sin respuesta (el número del botón del pie), de `vista.json`: sin correr el CLI. */
export function esperanEnVista(vista: unknown): number {
  const col = (vista as { columnas?: Record<string, unknown> } | null)?.columnas?.["espera-dueno"];
  return preguntasEsperan(col);
}

/** Una pregunta del tablero que espera a la persona, como la necesita la nota de un chat (preguntas-chat.ts). */
export type PreguntaTablero = { id: number; pregunta: string; opciones: { id: string; texto: string }[]; creada: number };

/** De `ids`, las preguntas abiertas y sin respuesta que hay en `vista.json`. Puro. */
export function preguntasEnVista(vista: unknown, ids: readonly number[]): PreguntaTablero[] {
  const todas = Object.values((vista as { columnas?: Record<string, unknown> } | null)?.columnas ?? {}).flatMap((c) => (Array.isArray(c) ? (c as Record<string, unknown>[]) : []));
  return ids.flatMap((id) => {
    const i = todas.find((x) => x?.id === id);
    if (!i || preguntasEsperan([i]) !== 1) return [];
    const opciones = (Array.isArray(i.opciones) ? (i.opciones as Record<string, unknown>[]) : []).flatMap((o) => (typeof o?.id === "string" && typeof o.texto === "string" ? [{ id: o.id, texto: o.texto }] : []));
    return [{ id, pregunta: String(i.titulo_simple || i.titulo || ""), opciones, creada: Date.parse(String(i.creado)) || 0 }];
  });
}

/** Todas las preguntas abiertas y sin respuesta de `espera-dueno`, como las pide `preguntasDelDueno` (espera-dueno.ts). Puro. */
export function preguntasSinContestar(vista: unknown): (PreguntaDeTablero & { id: number })[] {
  const col = (vista as { columnas?: Record<string, unknown> } | null)?.columnas?.["espera-dueno"];
  return (Array.isArray(col) ? (col as Record<string, unknown>[]) : []).flatMap((i) =>
    typeof i?.id === "number" && preguntasEsperan([i]) === 1 ? [{ id: i.id, clave: String(i.clave ?? ""), proyecto: String(i.proyecto ?? ""), creado: String(i.creado ?? "") }] : [],
  );
}

/** Lo mismo, leyendo la vista; `null` si no se puede leer. */
export async function sinContestar(): Promise<(PreguntaDeTablero & { id: number })[] | null> {
  try {
    return preguntasSinContestar(JSON.parse(await readFile(VISTA, "utf8")));
  } catch {
    return null;
  }
}

/** Lo mismo, leyendo la vista (sin correr el CLI); `null` si no se puede leer. */
export async function preguntasAbiertas(ids: readonly number[]): Promise<PreguntaTablero[] | null> {
  if (!ids.length) return [];
  try {
    return preguntasEnVista(JSON.parse(await readFile(VISTA, "utf8")), ids);
  } catch {
    return null;
  }
}

/** ¿Hay alguna pregunta mandada al panel de casa que todavía no tiene respuesta acá? Puro. */
export const esperaAlPanel = (vista: unknown): boolean => {
  const col = (vista as { columnas?: Record<string, unknown> } | null)?.columnas?.["espera-dueno"];
  return Array.isArray(col) && (col as Record<string, unknown>[]).some((i) => i?.panel === "enviado" && preguntasEsperan([i]) === 1);
};

/**
 * Lo contestado en el panel de casa entra al tablero sin esperar a que alguien corra el CLI: si no, la pregunta seguía abierta en Trama
 * después de contestarla en el celular. Sólo corre `tablero respuestas` si hay un panel configurado (se mira en cada vuelta: Ajustes puede
 * cambiarlo) y alguna esperando allá; la vista que cambia avisa sola.
 */
export function programarRespuestasDelPanel(o: { hayPanel?: () => boolean; leer?: () => Promise<unknown>; traer?: () => Promise<unknown>; cadaMs?: number; alFallo?: (e: unknown) => void } = {}): () => void {
  const hayPanel = o.hayPanel ?? (() => panelDelTablero(ENV) !== "");
  const leer = o.leer ?? (async () => JSON.parse(await readFile(VISTA, "utf8")) as unknown);
  const traer = o.traer ?? (() => correr(["respuestas"]));
  let corriendo = false;
  const vuelta = async () => {
    if (corriendo || !hayPanel()) return;
    corriendo = true;
    try {
      const vista = await leer().catch(() => null);
      if (esperaAlPanel(vista)) await traer();
    } catch (e) {
      o.alFallo?.(e);
    } finally {
      corriendo = false;
    }
  };
  void vuelta();
  const reloj = setInterval(() => void vuelta(), o.cadaMs ?? 30_000);
  reloj.unref();
  return () => clearInterval(reloj);
}

/** `vista.json` tal cual, sin correr el CLI. Rechaza si no está. */
export const leerVista = async (): Promise<unknown> => JSON.parse(await readFile(VISTA, "utf8")) as unknown;

/** El número del botón del pie; `null` si no hay vista (sin tablero no hay número). */
export async function contarEsperan(): Promise<number | null> {
  try {
    return esperanEnVista(JSON.parse(await readFile(VISTA, "utf8")));
  } catch {
    return null;
  }
}

/** De lo hecho, lo cerrado en los últimos `dias`, lo más nuevo primero. */
export function recientes(items: unknown, ahora: number, dias = DIAS_HECHO): unknown[] {
  if (!Array.isArray(items)) return [];
  const desde = ahora - dias * 86_400_000;
  const cuando = (x: unknown) => Date.parse(String((x as { cerrado?: unknown })?.cerrado ?? "")) || 0;
  return items.filter((x) => cuando(x) >= desde).sort((a, b) => cuando(b) - cuando(a));
}

/** Lo que cruza al frontend, sin validar (lo mira src/datos/tablero.ts). */
export type TableroCrudo = { version: 1; vista: unknown; hecho: unknown[]; /** Falta en el motor viejo de otra máquina. */ tirado?: unknown[]; proyectos: unknown; pospuestosLista: unknown[]; aviso: string | null };

/**
 * `vista.json` más lo hecho y lo tirado de estos días (una sola corrida del CLI), los proyectos (con los retirados al final) y los items pospuestos, a la vez. Sin vista
 * (`vista: null`) no hay tablero todavía: el CLI la crea con el primer pendiente, así que no se corre nada más. Otra falla al leerla
 * rechaza; si falla una de las otras, el tablero sale igual y `aviso` dice qué pasó.
 */
export async function leerTablero(): Promise<TableroCrudo> {
  const vista = await readFile(VISTA, "utf8").then(
    (s) => JSON.parse(s) as unknown,
    (e: NodeJS.ErrnoException) => {
      if (e?.code === "ENOENT") return null;
      throw errorT("main.tableroNoLee", { que: e?.code ?? "error" });
    },
  );
  if (vista === null) return { version: 1, vista, hecho: [], proyectos: [], pospuestosLista: [], aviso: null };
  let aviso: string | null = null;
  const o = (args: string[]) =>
    correr(args)
      .then((out) => JSON.parse(out) as unknown)
      .catch((e) => {
        aviso ??= String(e?.message ?? e);
        return [];
      });
  const [cerrados, proyectos, pospuestosLista] = await Promise.all([
    o(["listar", "--columna", "hecho,tirado", "--json"]),
    o(["proyectos", "--retirados", "--json"]),
    o(["listar", "--pospuestos", "--json"]),
  ]);
  const deColumna = (c: string) => (Array.isArray(cerrados) ? cerrados.filter((x) => (x as { columna?: unknown } | null)?.columna === c) : []);
  const ahora = Date.now();
  return { version: 1, vista, hecho: recientes(deColumna("hecho"), ahora), tirado: recientes(deColumna("tirado"), ahora, DIAS_TIRADO).slice(0, TIRADO_MAX), proyectos, pospuestosLista: Array.isArray(pospuestosLista) ? pospuestosLista : [], aviso };
}

/** Cuánto vale una lectura del tablero sin que nadie la invalide (lo que el watcher no ve: los proyectos del registro). */
export const MEMORIA_TABLERO_MS = 3000;

/**
 * `leerTablero` compartido: los pedidos que llegan mientras hay una lectura en vuelo se suman a ésa, y lo leído se
 * reusa `memoriaMs`. `invalidar` (la vista cambió, o una escritura de acá terminó) hace que el próximo pedido lea de
 * nuevo, aunque haya una lectura en vuelo empezada antes: ésa puede traer lo viejo. Una lectura que falla no se guarda.
 */
export function crearLectorTablero<T>(leer: () => Promise<T>, o: { memoriaMs?: number; ahora?: () => number } = {}) {
  const memoriaMs = o.memoriaMs ?? MEMORIA_TABLERO_MS;
  const ahora = o.ahora ?? Date.now;
  let vuelta = 0;
  let enVuelo: { vuelta: number; p: Promise<T> } | null = null;
  let leido: { vuelta: number; cuando: number; valor: T } | null = null;
  return {
    leer(): Promise<T> {
      if (leido && leido.vuelta === vuelta && ahora() - leido.cuando < memoriaMs) return Promise.resolve(leido.valor);
      if (enVuelo && enVuelo.vuelta === vuelta) return enVuelo.p;
      const mia = vuelta;
      const p = leer().then(
        (valor) => {
          if (mia === vuelta) leido = { vuelta: mia, cuando: ahora(), valor };
          return valor;
        },
      ).finally(() => {
        if (enVuelo?.p === p) enVuelo = null;
      });
      enVuelo = { vuelta: mia, p };
      return p;
    },
    invalidar() {
      vuelta++;
      leido = null;
    },
  };
}

/**
 * Avisa (con debounce) cada vez que el CLI reescribe la vista: un item cargado por voz aparece
 * sin recargar. Se mira el directorio y no el archivo: el CLI escribe un temporal y lo renombra.
 * Nada de polling.
 */
export function mirarTablero(alCambiar: () => void): () => void {
  const carpeta = path.dirname(VISTA);
  const nombre = path.basename(VISTA);
  let timer: NodeJS.Timeout | null = null;
  const programar = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(alCambiar, DEBOUNCE_MS);
  };
  // Si el watcher cae, se rearma (mirar.ts).
  const mirarVista = () =>
    mirarCarpeta(carpeta, (_tipo, cual) => {
      if (cual === nombre) programar();
    }, { donde: "tablero", alRearmar: programar });
  let w: Mirada | null = mirarVista();
  // Sin carpeta todavía (el primer pendiente la crea): se mira la de arriba y, cuando aparece la del tablero, se arma ésa.
  // Un evento por carpeta, no polling. Lo que se escribió mientras tanto no llega, así que al armarse se relee.
  let arriba: Mirada | null = null;
  const armarSiAparecio = () => {
    if (w) return;
    const nueva = mirarVista();
    if (!nueva) return;
    w = nueva;
    arriba?.cerrar();
    arriba = null;
    programar();
  };
  if (!w) {
    const nombreCarpeta = path.basename(carpeta);
    arriba = mirarCarpeta(path.dirname(carpeta), (_tipo, cual) => {
      if (cual === nombreCarpeta) armarSiAparecio();
    }, { donde: "tablero" });
    armarSiAparecio();
  }
  return () => {
    if (timer) clearTimeout(timer);
    arriba?.cerrar();
    w?.cerrar();
  };
}

// --- Acciones --------------------------------------------------------------------

/** `tablero mover <id> --columna <columna>`. */
export async function mover(id: unknown, columna: unknown): Promise<void> {
  await correr(argvMover(id, columna));
}

/** `tablero cerrar <id>`: pasa a hecho. */
export async function cerrar(id: unknown): Promise<void> {
  await correr(argvCerrar(id));
}

/** `tablero tildar <id> <n…>` (`--no` si `hecho` es false): renglones de una prueba. */
export async function tildar(id: unknown, numeros: unknown, hecho: unknown): Promise<void> {
  await correr(argvTildar(id, numeros, hecho));
}

/** `tablero tirar <id>`: no se va a hacer. */
export async function tirar(id: unknown): Promise<void> {
  await correr(argvTirar(id));
}

/** `tablero mover <id> --hasta <fecha>`: no aparece hasta ese día; con `ya` vuelve (despostergar). */
export async function posponer(id: unknown, hasta: unknown): Promise<void> {
  await correr(argvPosponer(id, hasta));
}

/** `tablero responder <id> …` (o `--borrar` con `null`). */
export async function responder(id: unknown, r: unknown): Promise<void> {
  await correr(argvResponder(id, r));
}

/** Lo que dejó un alta: el id y, si no creó nada porque eso mismo ya estaba, dónde estaba (abierto o ya hecho). */
export type Alta = { id: number | null; ya: "abierto" | "hecho" | null };

/** Lo que contestó `tablero agregar`: el id por stdout y, si juntó, el aviso por stderr (`cmdAgregar`, cli/tablero.ts). Puro. */
export function leerAlta(stdout: string, avisos: string): Alta {
  const n = Number(stdout.trim().split(/\s+/)[0]);
  const id = Number.isInteger(n) && n > 0 ? n : null;
  return { id, ya: id === null ? null : /\bya existe un item\b/.test(avisos) ? "abierto" : /\bya está hecho \(#/.test(avisos) ? "hecho" : null };
}

/** `tablero agregar "<texto>" [--proyecto P]`: cae en bandeja, o en el que ya decía lo mismo. */
export async function agregar(texto: unknown, proyecto: unknown): Promise<Alta> {
  const r = await correrConAvisos(argvAgregar(texto, proyecto));
  return leerAlta(r.stdout, r.avisos);
}

/** Argumentos para anotar en `espera-dueno` una DECISION de un worker cuyo líder ya no existe (respaldo). */
export function argvAgregarDecisionPa(a: { id: string; proyecto: string; decisionTexto?: string; tarea?: string }): string[] {
  const detalle = String(a.decisionTexto || a.tarea || "").trim();
  const primera = (detalle.split("\n")[0] ?? "").trim();
  const letras = [...primera].filter((c) => /\p{L}/u.test(c)).length;
  const titulo = (letras >= 8 ? primera : `Decisión de corrida ${a.id}`).slice(0, 90);
  const p = String(a.proyecto ?? "").replace(/[\r\n\0]+/g, " ").trim();
  return [
    "agregar",
    "--columna=espera-dueno",
    "--origen=pa",
    ...(p ? [`--proyecto=${p}`] : []),
    `--clave=pa:${a.id}`,
    ...(detalle ? [`--detalle=${detalle}`] : []),
    "--",
    titulo,
  ];
}

/** Respaldo: anota en el tablero una DECISION de un worker cuando su líder ya no existe. */
export async function agregarDecisionPa(a: { id: string; proyecto: string; decisionTexto?: string; tarea?: string }): Promise<void> {
  await correr(argvAgregarDecisionPa(a));
}

/** `tablero vencer`: vence pruebas (>21d) y preguntas (>45d) sin tocar en `espera-dueno`. */
export async function vencer(): Promise<string> {
  return correr(["vencer"]);
}

export const DIA_MS = 86_400_000;

/** Corre `tablero vencer` sólo si pasaron al menos `diaMs` desde la última vez guardada en `marca`. */
export async function vencerSiToca(o: {
  marca: string;
  correr?: () => Promise<unknown>;
  ahora?: () => number;
  diaMs?: number;
}): Promise<boolean> {
  const ahora = o.ahora ?? Date.now;
  const diaMs = o.diaMs ?? DIA_MS;
  const t = ahora();
  try {
    if (existsSync(o.marca)) {
      const prev = Number(readFileSync(o.marca, "utf8").trim());
      if (Number.isFinite(prev) && t - prev < diaMs) return false;
    }
  } catch {
    /* sin marca legible: correr */
  }
  await (o.correr ?? vencer)();
  try {
    mkdirSync(path.dirname(o.marca), { recursive: true });
    writeFileSync(o.marca, `${t}\n`);
  } catch {
    /* sin marca sólo volvería a correr en el próximo ciclo */
  }
  return true;
}

/**
 * Corre `tablero vencer` una vez por día (al arrancar y revisando cada hora, recordando la marca en disco).
 * Funciona igual en Linux y Windows dentro del motor de Trama. Devuelve cómo detener el reloj.
 */
export function programarVencerDiario(o: {
  marca: string;
  correr?: () => Promise<unknown>;
  ahora?: () => number;
  cadaMs?: number;
  diaMs?: number;
  alFallo?: (e: unknown) => void;
}): () => void {
  const vuelta = () => void vencerSiToca(o).catch((e) => o.alFallo?.(e));
  vuelta();
  const reloj = setInterval(vuelta, o.cadaMs ?? 3_600_000);
  reloj.unref();
  return () => clearInterval(reloj);
}
