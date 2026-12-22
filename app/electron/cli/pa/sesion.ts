// `pa --sesion`: la bitácora de la sesión de un líder (`<estado de la app>/sesiones/<session-id>.md`). Un archivo corto por líder que
// sobrevive a las compactaciones: lo que pidió el dueño, lo que corre, lo que espera integración, lo hecho, lo pendiente y lo que no hay
// que perder. El hook `nota-compactar.mjs` lo devuelve tras compactar, así el líder no redacta una nota larga.
//
//   - En curso / Espera integración / Integrado: AUTOMÁTICO. Se arman desde el estado de `pa` (las corridas de ese `jefe_id`) cada vez que
//     una corrida del líder arranca, termina o se integra, y al correr cualquier `pa --sesion`. El líder no los escribe.
//   - Objetivo, Pedidos, Hecho, Pendiente y No perder: las escribe el líder con una línea (`pa --sesion anotar --hecho "…"`), sin leer el archivo.
//     Cada sección se recorta a las últimas N líneas para que el archivo no crezca sin fin.
//   - El tablero sigue siendo lo que sobrevive a la sesión: un pendiente con `--tablero N` lo enlaza.
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { jefeDePa } from "../../jefe-vigente.ts";
import { estadoHilos } from "../../rutas.ts";
import { escribirAtomico } from "../base/archivo.ts";
import { tomar } from "../base/lock.ts";
import { carpetasDeProyecto, esArchivo, filaIntegrada, leerCampo, listar, nombreRegistry, pidCorridaVivo, runningVivo, transcurrido } from "./corridas.ts";
import { jefeId, jefeNombre, nombreDueno, type Pa } from "./entorno.ts";
import { commitsPendientes } from "./ramas-base.ts";

/** Cuántas líneas se guardan de cada sección manual (las más nuevas). Pendientes: todos los abiertos y los últimos cerrados. */
export const TOPES = { pedidos: 15, hecho: 25, noPerder: 25, cerrados: 5 } as const;
/** Cuánto se mira para atrás al armar las secciones automáticas. */
export const VENTANA_DIAS = 3;
const MAX_LINEA = 400;
const MAX_INTEGRADO = 8;
const MAX_AUTO = 20;

export type Manual = { objetivo: string[]; pedidos: string[]; hecho: string[]; pendiente: string[]; noPerder: string[] };
export type Auto = { curso: string[]; espera: string[]; integrado: string[] };
export type DepsSesion = {
  /** Cuántos commits le faltan a la rama para estar en main; por defecto `git` (los tests lo inyectan). */
  commits?: (rutaTrabajo: string, rama: string) => Promise<number>;
  ahora?: Date;
};

const dos = (n: number) => String(n).padStart(2, "0");
const sello = (d: Date) => `${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
const limpio = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > MAX_LINEA ? `${t.slice(0, MAX_LINEA - 1)}…` : t;
};
const primeraLinea = (s: string, n = 90) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** El id de sesión como nombre de archivo (el mismo saneado que usa el hook). */
export const idSeguro = (id: string) => id.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 128);

/** `<estado de la app>/sesiones/<id>.md`. */
export const rutaSesion = (pa: Pick<Pa, "env" | "home" | "plat">, id: string) => path.join(estadoHilos(pa.env, pa.home, pa.plat), "sesiones", `${idSeguro(id)}.md`);

// ---------------------------------------------------------------- las secciones que escribe el líder

const vacioManual = (): Manual => ({ objetivo: [], pedidos: [], hecho: [], pendiente: [], noPerder: [] });
/** Líneas que arma `pa` (el «(nada)» y los avisos en cursiva): no son del líder y no se guardan. */
const DE_PA = /^_.*_$/;

/** Lee las secciones manuales de un `sesion.md` (lo demás se vuelve a armar). Las líneas se guardan tal cual. */
export function leerManual(texto: string): Manual {
  const m = vacioManual();
  let actual: string[] | null = null;
  for (const linea of texto.split("\n")) {
    const h = /^##\s+(.*)$/.exec(linea);
    if (h) {
      const t = h[1]!.trim().toLowerCase();
      actual = t.startsWith("objetivo") ? m.objetivo : t.startsWith("pedidos") ? m.pedidos : t.startsWith("hecho") ? m.hecho : t.startsWith("pendiente") ? m.pendiente : t.startsWith("no perder") ? m.noPerder : null;
      continue;
    }
    if (actual && linea.trim() && !DE_PA.test(linea.trim())) actual.push(linea.replace(/\s+$/, ""));
  }
  return m;
}

const PEND = /^- \[( |x)\] p(\d+) · /;
export type Pendiente = { n: number; hecho: boolean; linea: string };
export const pendientes = (m: Manual): Pendiente[] =>
  m.pendiente.flatMap((linea) => {
    const x = PEND.exec(linea);
    return x ? [{ n: Number(x[2]), hecho: x[1] === "x", linea }] : [];
  });

/** Lo que dice cada pendiente sin número del tablero (para ofrecerlo al cerrar la sesión). */
export const sinTablero = (m: Manual): Pendiente[] => pendientes(m).filter((p) => !p.hecho && !/\(#\d+\)/.test(p.linea));

const ultimas = <T>(l: T[], n: number): T[] => (l.length > n ? l.slice(l.length - n) : l);

/** Recorta cada sección a su tope: los pendientes abiertos nunca se pierden; de los cerrados quedan los últimos. */
export function recortar(m: Manual): Manual {
  const cerrados = m.pendiente.filter((l) => PEND.exec(l)?.[1] === "x");
  const sobran = new Set(cerrados.slice(0, Math.max(0, cerrados.length - TOPES.cerrados)));
  return {
    objetivo: ultimas(m.objetivo, 3),
    pedidos: ultimas(m.pedidos, TOPES.pedidos),
    hecho: ultimas(m.hecho, TOPES.hecho),
    pendiente: m.pendiente.filter((l) => !sobran.has(l)),
    noPerder: ultimas(m.noPerder, TOPES.noPerder),
  };
}

export type Anotacion = { objetivo?: string; pedido?: string[]; hecho?: string[]; pendiente?: { texto: string; tablero?: string }[]; noPerder?: string[] };

/** Suma lo anotado a las secciones (con la hora; las modifica). Devuelve los números de los pendientes nuevos. */
export function anotarEn(m: Manual, a: Anotacion, ahora = new Date()): number[] {
  const h = sello(ahora);
  const nuevos: number[] = [];
  // Con la hora: el panel «Misión» cuenta lo de la misión desde que se anotó.
  if (a.objetivo) m.objetivo = [`- ${h} · ${limpio(a.objetivo)}`];
  for (const t of a.pedido ?? []) m.pedidos.push(`- ${h} · ${limpio(t)}`);
  for (const t of a.hecho ?? []) m.hecho.push(`- ${h} · ${limpio(t)}`);
  for (const t of a.noPerder ?? []) m.noPerder.push(`- ${limpio(t)}`);
  for (const p of a.pendiente ?? []) {
    const n = Math.max(0, ...pendientes(m).map((x) => x.n)) + 1;
    const num = p.tablero?.replace(/^#/, "").trim();
    m.pendiente.push(`- [ ] p${n} · ${h} · ${limpio(p.texto)}${num ? ` (#${num})` : ""}`);
    nuevos.push(n);
  }
  return nuevos;
}

/** Marca hecho el pendiente `n`. `null` si no existe; `ya` si ya estaba cerrado. */
export function cerrarEn(m: Manual, n: number, ahora = new Date()): "cerrado" | "ya" | null {
  const i = m.pendiente.findIndex((l) => PEND.exec(l)?.[2] === String(n));
  if (i < 0) return null;
  const l = m.pendiente[i]!;
  if (PEND.exec(l)![1] === "x") return "ya";
  m.pendiente[i] = `${l.replace(/^- \[ \]/, "- [x]")} · hecho ${sello(ahora)}`;
  return "cerrado";
}

// ---------------------------------------------------------------- las secciones automáticas

const fechaDeId = (id: string): number | null => {
  const x = /^(\d{4})(\d{2})(\d{2})-/.exec(id);
  return x ? new Date(Number(x[1]), Number(x[2]) - 1, Number(x[3])).getTime() : null;
};

/** El `jefe_id` de una corrida: su `.corrida`, su `.hilo` o su `.jefe`. */
export function jefeDeCorrida(dir: string, id: string): string {
  for (const e of ["corrida", "hilo", "jefe"]) {
    const j = leerCampo(path.join(dir, `${id}.${e}`), "jefe_id");
    if (j) return j;
  }
  return "";
}

const titulo = (dir: string, id: string): string => {
  const h = path.join(dir, `${id}.hilo`);
  return primeraLinea(leerCampo(h, "titulo") || leerCampo(h, "tarea") || "(sin título)");
};

/** Las corridas de este líder, repartidas en lo que corre, lo que espera integración y lo ya integrado (últimos `VENTANA_DIAS` días). */
export async function armarAuto(pa: Pa, yo: string, deps: DepsSesion = {}): Promise<Auto> {
  const { state } = pa;
  const ahoraMs = (deps.ahora ?? new Date()).getTime();
  const corte = ahoraMs - VENTANA_DIAS * 86_400_000;
  const commits = deps.commits ?? (async (ruta: string, rama: string) => commitsPendientes({ pa, proyecto: "", ruta: "", slug: "", dir: "" }, ruta, rama));
  const corriendo = new Map<string, number>();
  for (const n of listar(state, (x) => x.endsWith(".running"))) {
    const r = path.join(state, n);
    if (runningVivo(r)) corriendo.set(leerCampo(r, "id"), Number(leerCampo(r, "inicio")) || 0);
  }
  const curso: { t: number; l: string }[] = [];
  const espera: { t: number; l: string }[] = [];
  const integrado: { t: number; l: string }[] = [];
  for (const c of carpetasDeProyecto(state)) {
    const dir = path.join(state, c);
    const ids = new Set<string>();
    for (const n of listar(dir, (x) => /\.(hilo|pid|corrida)$/.test(x))) ids.add(n.replace(/\.[^.]+$/, ""));
    const nombre = nombreRegistry(pa, c);
    for (const id of [...ids].sort()) {
      const dia = fechaDeId(id);
      if (dia === null || (dia < corte && !corriendo.has(id))) continue;
      if (jefeDePa(pa, jefeDeCorrida(dir, id), id) !== yo) continue;
      const f = (e: string) => path.join(dir, `${id}.${e}`);
      const base = `${nombre} · ${id} · ${titulo(dir, id)}`;
      const rama = leerCampo(f("corrida"), "rama");
      const fila = filaIntegrada(state, id).split("\t");
      const accion = fila[9] ?? "";
      if (accion === "integrada") {
        integrado.push({ t: Date.parse(fila[0] ?? "") || 0, l: `- ${base} · integrada ${fila[0] ? sello(new Date(fila[0])) : ""}`.trimEnd() });
        continue;
      }
      if (accion === "revertida" || accion === "descartada") continue;
      if (corriendo.has(id)) {
        const ini = corriendo.get(id) ?? 0;
        curso.push({ t: ini, l: `- ${base} · hace ${ini ? transcurrido(ini) : "?"}` });
      } else if (esArchivo(f("listo"))) {
        espera.push({ t: statSync(f("listo")).mtimeMs, l: `- ${base} · terminó: cobrala con \`pa --esperar ${nombre} --id ${id}\`` });
      } else if (esArchivo(f("entregado")) && rama) {
        const n = await commits(leerCampo(f("corrida"), "ruta_trabajo"), rama).catch(() => 0);
        if (n > 0) espera.push({ t: statSync(f("entregado")).mtimeMs, l: `- ${base} · ${n} commit(s) sin integrar: \`pa ${nombre} --integrar ${id}\`` });
      } else if (!esArchivo(f("corrida")) && pidCorridaVivo(f("pid")) !== null) {
        curso.push({ t: 0, l: `- ${base} · EN COLA` });
      }
    }
  }
  const orden = (a: { t: number }, b: { t: number }) => a.t - b.t;
  const textos = (l: { t: number; l: string }[], tope: number) => ultimas(l.sort(orden), tope).map((x) => x.l);
  return { curso: textos(curso, MAX_AUTO), espera: textos(espera, MAX_AUTO), integrado: textos(integrado, MAX_INTEGRADO) };
}

// ---------------------------------------------------------------- el archivo

const bloque = (titulo: string, lineas: string[]) => [`## ${titulo}`, ...(lineas.length ? lineas : ["_(nada)_"]), ""];

/** El markdown completo. */
export function armarTexto(o: { nombre: string; id: string; dueno: string; m: Manual; auto: Auto; ahora?: Date }): string {
  const { m, auto } = o;
  const abiertos = pendientes(m).filter((p) => !p.hecho).length;
  const huerfanos = sinTablero(m);
  return [
    `# Sesión de ${o.nombre || "líder"} · ${o.id}`,
    `_Actualizada ${sello(o.ahora ?? new Date())}. En curso, Espera integración e Integrado los arma \`pa\` solo; el resto se anota con \`pa --sesion anotar\` (ver \`pa --ayuda\`)._`,
    "",
    ...bloque("Objetivo", m.objetivo),
    ...bloque("En curso", auto.curso),
    ...bloque("Espera integración", auto.espera),
    ...bloque(`Pendiente (${abiertos} abiertos)`, [...m.pendiente, ...(huerfanos.length ? [`_Sin número del tablero: ${huerfanos.map((p) => `p${p.n}`).join(", ")}. Lo que tiene que sobrevivir a la sesión va al tablero (\`tablero agregar\`) o se enlaza con \`--tablero N\`._`] : [])]),
    ...bloque("No perder", m.noPerder),
    ...bloque(`Pedidos de ${o.dueno}`, m.pedidos),
    ...bloque("Integrado", auto.integrado),
    ...bloque("Hecho", m.hecho),
  ].join("\n");
}

/**
 * Arma y guarda el `sesion.md` de este líder (bajo lock, un archivo por sesión). `cambiar` modifica las secciones manuales leídas del
 * archivo antes de guardar (anotar, cerrar). Devuelve la ruta, el texto y lo que `cambiar` devolvió.
 */
export async function actualizarSesion<T = void>(
  pa: Pa,
  id: string,
  cambiar?: (m: Manual) => T,
  deps: DepsSesion = {},
): Promise<{ ruta: string; texto: string; manual: Manual; valor: T | undefined }> {
  const ruta = rutaSesion(pa, id);
  mkdirSync(path.dirname(ruta), { recursive: true });
  const lock = await tomar(ruta, { esperarMs: 8000, plat: pa.plat, env: pa.env }).catch(() => null);
  try {
    let previo = "";
    try {
      previo = readFileSync(ruta, "utf8");
    } catch {
      /* sesión nueva */
    }
    let manual = leerManual(previo);
    const valor = cambiar ? cambiar(manual) : undefined;
    manual = recortar(manual);
    const ahora = deps.ahora ?? new Date();
    const auto = await armarAuto(pa, id, { ...deps, ahora });
    const texto = `${armarTexto({ nombre: jefeNombre(pa), id, dueno: nombreDueno(pa.env, pa.home, pa.plat), m: manual, auto, ahora }).trimEnd()}\n`;
    await escribirAtomico(ruta, texto, { modo: 0o600 });
    return { ruta, texto, manual, valor };
  } finally {
    await lock?.liberar();
  }
}

/**
 * Refresca las secciones automáticas del líder dueño de una corrida (al arrancar, terminar o integrar). Nunca rompe a `pa`: si el
 * líder no es una sesión conocida (sin `jefe_id`) o algo falla, no hace nada.
 */
export async function refrescarDeCorrida(pa: Pa, dir: string, idCorrida: string, jefe?: string): Promise<void> {
  try {
    const yo = jefeDePa(pa, jefe || jefeDeCorrida(dir, idCorrida), idCorrida);
    if (!yo || /^\s*$/.test(yo)) return;
    await actualizarSesion(pa, yo);
  } catch {
    /* mejor esfuerzo */
  }
}

/** Para `anotar` desde `integrar` (sólo tiene el id y el slug): busca la carpeta de la corrida. */
export async function refrescarDeId(pa: Pa, slug: string, idCorrida: string): Promise<void> {
  const dir = path.join(pa.state, slug);
  if (!existsSync(dir)) return;
  await refrescarDeCorrida(pa, dir, idCorrida);
}

// ---------------------------------------------------------------- el comando

export const USO_SESION = [
  "uso: pa --sesion [ver]                      la bitácora de esta sesión (refresca lo automático) y su ruta",
  '     pa --sesion anotar [--objetivo "…"] [--pedido "…"] [--hecho "…"] [--pendiente "…" [--tablero N]] [--no-perder "…"]',
  "                                              (se pueden repetir y combinar en una sola llamada; --tablero va con el --pendiente de antes)",
  "     pa --sesion cerrar <n|pN> ...           marca hecho un pendiente",
  "     pa --sesion ruta                        sólo la ruta del archivo",
  "     (la sesión sale de PA_JEFE_ID o de la sesión de Claude de arriba; --id <id> la fuerza)",
].join("\n");

const BANDERAS = new Set(["--objetivo", "--pedido", "--hecho", "--pendiente", "--tablero", "--no-perder"]);

/** `--id X` suelto en cualquier lugar: lo saca y lo devuelve. */
function sacarId(args: string[]): { id: string; resto: string[] } {
  const resto: string[] = [];
  let id = "";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--id" && i + 1 < args.length) id = args[++i]!;
    else resto.push(args[i]!);
  }
  return { id, resto };
}

/** Parsea `anotar`. `null` con el error si algo no va. */
export function parsearAnotar(args: string[]): { a: Anotacion } | { error: string } {
  const a: Anotacion = {};
  for (let i = 0; i < args.length; i++) {
    const b = args[i]!;
    if (!BANDERAS.has(b)) return { error: `no entiendo «${b}»` };
    const v = args[++i];
    if (v === undefined || !v.trim()) return { error: `a ${b} le falta el texto` };
    if (b === "--objetivo") a.objetivo = v;
    else if (b === "--pedido") (a.pedido ??= []).push(v);
    else if (b === "--hecho") (a.hecho ??= []).push(v);
    else if (b === "--no-perder") (a.noPerder ??= []).push(v);
    else if (b === "--pendiente") (a.pendiente ??= []).push({ texto: v });
    else {
      const ult = a.pendiente?.[a.pendiente.length - 1];
      if (!ult) return { error: "--tablero va después de un --pendiente" };
      if (!/^#?\d+$/.test(v.trim())) return { error: "--tablero lleva el número del item" };
      ult.tablero = v.trim();
    }
  }
  if (!Object.keys(a).length) return { error: "no anotaste nada" };
  return { a };
}

/** `pa --sesion …`: devuelve el código de salida. */
export async function cmdSesion(pa: Pa, args: string[], deps: DepsSesion = {}): Promise<number> {
  const { io } = pa;
  const { id: forzado, resto } = sacarId(args);
  const sub = resto[0] ?? "ver";
  if (["-h", "--help", "--ayuda", "ayuda"].includes(sub)) {
    io.out(`${USO_SESION}\n`);
    return 0;
  }
  if (!["ver", "anotar", "cerrar", "ruta"].includes(sub)) {
    io.err(`${USO_SESION}\n`);
    return 2;
  }
  const yo = forzado || jefeId(pa);
  if (!yo) {
    io.err("pa: no encuentro la sesión del líder (PA_JEFE_ID vacío y ninguna sesión de Claude arriba). Con --id <session-id> la fuerzo.\n");
    return 2;
  }
  if (sub === "ruta") {
    io.out(`${rutaSesion(pa, yo)}\n`);
    return 0;
  }
  if (sub === "ver") {
    const r = await actualizarSesion(pa, yo, undefined, deps);
    io.out(`${r.texto}\n(${r.ruta})\n`);
    return 0;
  }
  if (sub === "cerrar") {
    const ns = resto.slice(1).map((x) => /^p?(\d+)$/i.exec(x.trim())?.[1]);
    if (!ns.length || ns.some((n) => !n)) {
      io.err("uso: pa --sesion cerrar <n|pN> ...\n");
      return 2;
    }
    let rc = 0;
    await actualizarSesion(
      pa,
      yo,
      (m) => {
        const ahora = deps.ahora ?? new Date();
        for (const n of ns) {
          const x = cerrarEn(m, Number(n), ahora);
          if (x === null) {
            io.err(`pa: no hay un pendiente p${n}.\n`);
            rc = 1;
          } else io.out(x === "ya" ? `pa: p${n} ya estaba hecho.\n` : `pa: p${n} hecho.\n`);
        }
      },
      deps,
    );
    return rc;
  }
  const p = parsearAnotar(resto.slice(1));
  if ("error" in p) {
    io.err(`pa: ${p.error}.\n${USO_SESION}\n`);
    return 2;
  }
  const r = await actualizarSesion(pa, yo, (m) => anotarEn(m, p.a, deps.ahora), deps);
  io.out(`pa: anotado${r.valor?.length ? ` (${r.valor.map((n) => `p${n}`).join(", ")})` : ""}.\n`);
  return 0;
}
