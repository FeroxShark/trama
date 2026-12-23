// `pa --hilo <id> [--json] [-n N] [--antes N] [--tope N]` (cmd_hilo de motor/bin/pa): los mensajes del transcript de una corrida (user y asistente,
// sin sidechain ni tool_result; los tool_use de un mismo mensaje van juntos), los N últimos (default 50) antes del índice --antes.
// `usage`/`modelo` = los del último mensaje del asistente. Lectura pura; el jq del bash está acá en TypeScript.
// A propósito distinto del bash congelado: el JSON va sin sangría y con un tope total de caracteres (`TOPE_HILO`, o `--tope N`,
// o `PA_HILO_TOPE`; 0 = sin tope). Si no entra, se quedan los mensajes más nuevos y el JSON trae `recortado` con cómo pedir el resto.
// La ventana (electron/pa.ts, paneles.ts) pasa `--tope 0`: pagina ella y no puede perder mensajes.
import { existsSync } from "node:fs";
import path from "node:path";
import { leerCampo, proyectoDeId } from "./corridas.ts";
import type { Pa } from "./entorno.ts";
import { leerLineaSid } from "./hilo-sid.ts";
import { comoString, cortar, ruta, transcriptDe, type J } from "./hilos.ts";
import { contextoDeThread } from "../../codex-rollout.ts";
import { comprimidoDe, leerTranscriptSync } from "../../transcript-zst.ts";
import { mensajesDeStream } from "./hilo-stream.ts";

// El uso no nombra --tope: es del TS y el texto tiene que seguir igual al del bash congelado (paridad).
const USO = "uso: pa --hilo <id> [--json] [-n N] [--antes N]\n";
/** Lo más que ocupa por defecto lo que imprime `pa --hilo` (caracteres del JSON). */
export const TOPE_HILO = 16_000;
const esObj = (v: unknown): v is J => v !== null && typeof v === "object" && !Array.isArray(v);

export interface Msg extends J {
  rol: string;
  texto: string;
  herramientas: unknown[];
  herramientas_det: unknown[];
  imagenes: number;
  mid: unknown;
  usage: unknown;
  modelo: unknown;
  error_api: boolean;
  error: unknown;
}

/** `join` de jq: null → "", el resto como texto. */
const textoDe = (v: unknown): string => (v === null || v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v));

/** `(.input // {}) | if object then with_entries(.value |= (string → .[0:2000])) else {} end`. */
function entrada(inp: unknown): J {
  if (!esObj(inp)) return {};
  const r: J = {};
  for (const [k, v] of Object.entries(inp)) r[k] = typeof v === "string" ? cortar(v, 0, 2000) : v;
  return r;
}

/** Un renglón del transcript como mensaje; `null` si no es de la conversación. */
function mensajeDe(o: J): Msg | null {
  if (o.isSidechain === true) return null;
  const tipo = o.type;
  if (!(tipo === "user" || tipo === "assistant" || (tipo === "system" && o.subtype === "compact_boundary"))) return null;
  const marcas = {
    meta: o.isMeta === true,
    resumen_compact: o.isCompactSummary === true,
    origen: ruta(o, "origin", "kind") ?? null,
    error_api: o.isApiErrorMessage === true,
    error: o.error === undefined || o.error === false ? null : o.error,
  };
  const contenido = ruta(o, "message", "content");
  const bloques = Array.isArray(contenido) ? contenido : [];
  let m: J;
  if (tipo === "system") {
    const c = o.content === undefined || o.content === null || o.content === false ? "" : o.content;
    m = {
      rol: "system",
      subtipo: o.subtype,
      ts: o.timestamp ?? null,
      modelo: null,
      mid: null,
      usage: null,
      herramientas: [],
      herramientas_det: [],
      imagenes: 0,
      texto: typeof c === "string" ? c : comoString(c),
    };
  } else if (tipo === "user") {
    m = {
      rol: "user",
      ts: o.timestamp ?? null,
      modelo: null,
      mid: null,
      usage: null,
      herramientas: [],
      herramientas_det: [],
      imagenes: bloques.filter((b) => esObj(b) && b.type === "image").length,
      texto: typeof contenido === "string" ? contenido : bloques.filter((b) => esObj(b) && b.type === "text").map((b) => textoDe((b as J).text)).join("\n"),
    };
  } else {
    const usos = bloques.filter((b): b is J => esObj(b) && b.type === "tool_use");
    m = {
      rol: "assistant",
      ts: o.timestamp ?? null,
      modelo: ruta(o, "message", "model") ?? null,
      mid: ruta(o, "message", "id") ?? null,
      usage: ruta(o, "message", "usage") ?? null,
      imagenes: 0,
      herramientas: usos.map((b) => b.name ?? null),
      herramientas_det: usos.map((b) => ({ nombre: b.name ?? null, entrada: entrada(b.input) })),
      texto: bloques.filter((b) => esObj(b) && b.type === "text").map((b) => textoDe((b as J).text)).join("\n"),
    };
  }
  const f = { ...m, ...marcas } as unknown as Msg;
  return f.rol !== "user" || f.texto !== "" || f.imagenes > 0 ? f : null;
}

/**
 * Suma un renglón ya parseado a los mensajes: los fragmentos de un mismo mensaje del asistente van juntos. Lo usan la CLI (con el
 * transcript entero) y el motor (con lo que creció: hilo-motor.ts), así los dos arman lo mismo.
 */
export function sumarAlHilo(juntos: Msg[], o: unknown): void {
  if (!esObj(o)) return;
  const m = mensajeDe(o);
  if (!m) return;
  const ult = juntos[juntos.length - 1];
  if (m.rol === "assistant" && ult && ult.rol === "assistant" && m.mid !== null && ult.mid === m.mid) {
    ult.texto = [ult.texto, m.texto].filter((x) => x !== "").join("\n");
    ult.herramientas = [...ult.herramientas, ...m.herramientas];
    ult.herramientas_det = [...ult.herramientas_det, ...m.herramientas_det];
    ult.usage = m.usage ?? ult.usage;
    ult.modelo = m.modelo ?? ult.modelo;
    ult.error_api = ult.error_api || m.error_api;
    ult.error = m.error ?? ult.error;
  } else juntos.push(m);
}

/** Los que se muestran: un mensaje del asistente sin texto ni herramientas no cuenta. */
export const visibles = (juntos: Msg[]): Msg[] => juntos.filter((m) => m.rol !== "assistant" || m.texto !== "" || m.herramientas.length > 0);

/** Los mensajes de un transcript entero. */
function mensajes(texto: string): Msg[] {
  const juntos: Msg[] = [];
  for (const l of texto.split("\n")) {
    if (!l) continue;
    try {
      sumarAlHilo(juntos, JSON.parse(l));
    } catch {
      continue;
    }
  }
  return visibles(juntos);
}

/** De dónde sale la conversación de una corrida: su transcript de Claude o, sin él, su stream. */
export interface FuenteHilo {
  /** La carpeta del proyecto en `$STATE`. */
  s: string;
  d: string;
  /** El transcript de Claude, o "". */
  t: string;
  /** Sin transcript de Claude (agy, codex, opencode): el stream de la corrida, también mientras corre (hilo-stream.ts). */
  stream: string;
}

export function fuenteDelHilo(pa: Pick<Pa, "state" | "env" | "home" | "plat">, id: string): FuenteHilo | null {
  const s = proyectoDeId(pa.state, id);
  if (!s) return null;
  const d = path.join(pa.state, s);
  const t = transcriptDe(pa as Pa, leerLineaSid(d, id));
  const stream = !t && existsSync(path.join(d, `${id}.stream.jsonl`)) ? path.join(d, `${id}.stream.jsonl`) : "";
  return { s, d, t, stream };
}

/** Los mensajes de una corrida sin transcript, de lo que dice su stream. */
export function mensajesDelStream(pa: Pick<Pa, "env" | "home" | "plat">, f: FuenteHilo, id: string, texto: string): Msg[] {
  const hilo = path.join(f.d, `${id}.hilo`);
  return mensajesDeStream(texto, leerCampo(hilo, "tarea"), leerCampo(hilo, "inicio"), leerCampo(hilo, "modelo"), (th) => contextoDeThread(th, { env: pa.env, home: pa.home, plat: pa.plat })) as unknown as Msg[];
}

/** Lo que contesta `pa --hilo --json` (sin el tope): la página de `n` mensajes que termina antes de `antes`. */
export function salidaDelHilo(id: string, f: FuenteHilo, todos: Msg[], n: number, antes: number | null): { salida: J; pagina: J[] } {
  const total = todos.length;
  const hasta = Math.min(total, antes === null ? total : antes);
  const desde = Math.max(0, hasta - n);
  const ult = todos.findLast((m) => m.rol === "assistant");
  const pagina: J[] = todos.slice(desde, hasta).map((m, k) => ({
    i: desde + k,
    rol: m.rol,
    texto: m.texto,
    herramientas: m.herramientas,
    ts: m.ts ?? null,
    modelo: m.modelo ?? null,
    herramientas_det: m.herramientas_det,
    imagenes: m.imagenes,
    meta: m.meta,
    resumen_compact: m.resumen_compact,
    origen: m.origen,
    error_api: m.error_api,
    error: m.error,
    ...(m.rol === "system" ? { subtipo: m.subtipo ?? null } : {}),
  }));
  const salida: J = {
    version: 1,
    id,
    proyecto: f.s,
    transcript: f.t || null,
    ...(f.stream ? { stream: f.stream } : {}),
    total,
    desde,
    hasta,
    mensajes: pagina,
    usage: ult?.usage ?? null,
    modelo: ult?.modelo ?? null,
  };
  return { salida, pagina };
}

export function cmdHilo(pa: Pa, args: string[]): number {
  const { io } = pa;
  const id = args[0] ?? "";
  if (!id || id.startsWith("-")) {
    io.err(USO);
    return 2;
  }
  let n = "50";
  let antes = "";
  let tope = process.env.PA_HILO_TOPE ?? String(TOPE_HILO);
  const r = args.slice(1);
  for (let i = 0; i < r.length; i++) {
    const a = r[i]!;
    if (a === "--json") continue;
    if (a === "-n" || a === "--antes" || a === "--tope") {
      // el bash hace `shift` dos veces: con la opción de última, el segundo falla bajo `set -e` y sale 1 sin decir nada
      if (i + 1 >= r.length) return 1;
      if (a === "-n") n = r[++i]!;
      else if (a === "--tope") tope = r[++i]!;
      else antes = r[++i]!;
    }
    else {
      io.err(USO);
      return 2;
    }
  }
  if (!/^[0-9]+$/.test(tope)) tope = String(TOPE_HILO);
  if (!(/^[0-9]+$/.test(n) && (antes === "" || /^[0-9]+$/.test(antes)))) {
    io.err("pa: --hilo: -n y --antes son números.\n");
    return 2;
  }
  const f = fuenteDelHilo(pa, id);
  if (!f) {
    io.err(`pa: no encuentro la corrida '${id}' en ${pa.state}.\n`);
    return 1;
  }
  const fuente = f.t || f.stream;
  let texto = "";
  if (fuente) {
    try {
      texto = leerTranscriptSync(fuente).toString("utf8");
    } catch (e) {
      // Un comprimido roto no es una conversación vacía.
      if (f.t && (e as NodeJS.ErrnoException).code !== "ENOENT") {
        io.err(`${errorDeLectura(id, f.t, e)}\n`);
        return 1;
      }
    }
  }
  const todos = f.t ? mensajes(texto) : f.stream ? mensajesDelStream(pa, f, id, texto) : [];
  const { salida, pagina } = salidaDelHilo(id, f, todos, Number(n), antes === "" ? null : Number(antes));
  const topeN = Number(tope);
  io.out(`${JSON.stringify(topeN > 0 ? conTope(salida, pagina, topeN) : salida)}\n`);
  return 0;
}

export const errorDeLectura = (id: string, t: string, e: unknown): string => `pa: no puedo leer la conversación de '${id}' (${existsSync(t) ? t : comprimidoDe(t)}): ${e instanceof Error ? e.message : e}`;

/**
 * La salida con a lo sumo `tope` caracteres: se quedan los mensajes MÁS NUEVOS que entran (siempre el último, aunque haya que
 * cortarle el texto) y `desde` pasa a ser el índice del primero que quedó; `recortado` dice cuántos quedaron afuera y cómo pedirlos.
 */
export function conTope(salida: J, pagina: J[], tope: number): J {
  const largo = (v: unknown) => JSON.stringify(v).length;
  if (largo(salida) <= tope) return salida;
  const base = { ...salida, mensajes: [] as J[], recortado: { mensajes_omitidos: pagina.length, pedir: "" } };
  const margen = largo(base) + 160;
  let resto = tope - margen;
  const quedan: J[] = [];
  for (let k = pagina.length - 1; k >= 0; k--) {
    let m = pagina[k]!;
    let c = largo(m) + 1;
    if (c > resto) {
      if (quedan.length) break;
      // El último solo no entra: se le corta el texto (las herramientas van al final de su lista de todos modos).
      const sobra = c - Math.max(resto, 400);
      m = { ...m, herramientas_det: [], texto: `${String(m.texto).slice(0, Math.max(200, String(m.texto).length - sobra))}… (cortado por el tope)` };
      c = largo(m) + 1;
    }
    quedan.unshift(m);
    resto -= c;
  }
  const desde = Number(quedan[0]?.i ?? salida.hasta);
  const omitidos = desde - Number(salida.desde);
  return {
    ...salida,
    desde,
    mensajes: quedan,
    recortado: {
      mensajes_omitidos: omitidos,
      pedir: `pa --hilo ${salida.id} --json --antes ${desde} -n <N> trae los anteriores; --tope <caracteres> (0 = sin tope) pide más de una vez`,
    },
  };
}
