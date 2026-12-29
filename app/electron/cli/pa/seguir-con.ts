// `pa <proyecto> --seguir-con <modelo> --id <id> ["<pedido extra>"]`: sigue la MISMA conversación de la corrida <id> con otro modelo (o
// motor). Como no se puede retomar la sesión de un modelo en otro, arma un traspaso del transcript de esa corrida
// (electron/resumen-traspaso.ts) y lo lanza como tarea de una corrida limpia en la misma rama (lo hace `retomaDe` en
// orquesta.ts, igual que --actualizar), en el puesto que la tenga abierta o, si ninguno, en cualquiera libre. El encargo original y el pedido extra van siempre enteros; si hay que recortar por tamaño, se
// recorta sólo el resumen de lo hecho y se avisa. Acá está sólo el armado de la tarea y sus validaciones (los `exit 2`); el resto es lanzar.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { leerTranscript } from "../../contexto-jsonl.ts";
import { extraerDatos, TOPE_RESUMEN, type Datos } from "../../resumen-traspaso.ts";
import { CIERRE_TAREA } from "./contrato.ts";
import { hayTranscriptSync } from "../../transcript-zst.ts";
import { esArchivo, pidCorridaVivo, leerCampo, leerTexto, listar } from "./corridas.ts";
import type { Pa } from "./entorno.ts";
import { carpetaProyectos, escapar } from "./lanzar.ts";
import { dshProveedor, esOpencode } from "./motores/modelos.ts";
import { esOllamaNube, secretoEn } from "./motores/privacidad.ts";
import { leerSalidaOPrimera } from "./resultado-lanzar.ts";

export type ResultadoSeguirCon = { ok: true; tarea: string; original: string; pedidos: string[]; aviso?: string } | { ok: false; mensaje: string; codigo: number };

const TOPE_MIN = 800;
const ID_VALIDO = /^[A-Za-z0-9._-]+$/;
/** Línea que `verificar.ts` tomaría como inicio de «Cómo verificar»: en el texto del worker se neutraliza. */
const CABECERA_VERIFICAR = /^[ \t*#>_-]*c[oó]mo verificar[*_]*:/i;

/** Lee el encargo original guardado aparte para esta corrida o cualquiera de sus antecesoras (`origen=`). */
export function leerOriginal(dir: string, id: string): string {
  const vistos = new Set<string>();
  let actual = id;
  while (actual && ID_VALIDO.test(actual) && !vistos.has(actual)) {
    vistos.add(actual);
    const f = path.join(dir, `${actual}.original`);
    if (esArchivo(f)) {
      try {
        const t = readFileSync(f, "utf8");
        if (t) return t;
      } catch {
        /* sigue buscando */
      }
    }
    actual = leerCampo(path.join(dir, `${actual}.hilo`), "origen") || leerCampo(path.join(dir, `${actual}.corrida`), "origen");
  }
  return "";
}

/** Guarda el encargo original aparte con permisos cerrados (0600, nunca más abiertos que los de la corrida). */
export function guardarOriginal(dir: string, id: string, texto: string): void {
  if (!texto || !ID_VALIDO.test(id)) return;
  const f = path.join(dir, `${id}.original`);
  if (existsSync(f)) return;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(f, texto, { mode: 0o600 });
  } catch {
    /* no frena el traspaso si el disco no dejó escribir */
  }
}

/** La lista de pedidos posteriores al encargo que tenía esta corrida; null si no la guardó (corrida vieja). */
export function leerPedidos(dir: string, id: string): string[] | null {
  if (!ID_VALIDO.test(id)) return null;
  try {
    const v: unknown = JSON.parse(readFileSync(path.join(dir, `${id}.pedidos`), "utf8"));
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : null;
  } catch {
    return null;
  }
}

export function guardarPedidos(dir: string, id: string, pedidos: readonly string[]): void {
  if (!ID_VALIDO.test(id)) return;
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(dir, `${id}.pedidos`), JSON.stringify(pedidos), { mode: 0o600 });
  } catch {
    /* no frena el lanzamiento si el disco no dejó escribir */
  }
}

const clavePedido = (s: string) => s.replace(/\r\n/g, "\n").trim();

/** Lo que `pa` manda solo por la misma sesión: no lo pidió nadie. */
const MENSAJES_DE_PA = [CIERRE_TAREA, "Terminaste, pero pa repitió tu verificación", "# Traspaso: seguís una conversación"];

/** Lo que `pa` pega atrás de un pedido al mandarlo: los avisos del orquestador y la nota de continuar.ts o devolver.ts. */
const AGREGADOS_DE_PA = ["\n\nAVISO DEL ORQUESTADOR", "\n\nOJO: ", "\n\n---\nESTA TAREA YA "];

/**
 * Junta pedidos en orden y sin repetir. De los del transcript (`mandados`) saca los avisos de `pa` y el prompt de un pedido ya
 * anotado (un `--seguir` en la misma sesión lo vuelve a escribir, a veces con los avisos del orquestador pegados atrás).
 */
export function juntarPedidos(previos: readonly string[], mandados: readonly string[], nuevo = ""): string[] {
  const out: string[] = [];
  const vistos = new Set<string>();
  const sumar = (p: string) => {
    const k = clavePedido(p);
    if (!k || vistos.has(k) || MENSAJES_DE_PA.some((m) => k.startsWith(m.trim()))) return;
    vistos.add(k);
    out.push(k);
  };
  previos.forEach(sumar);
  for (const m of mandados) {
    const k = clavePedido(m);
    if (![...vistos].some((v) => AGREGADOS_DE_PA.some((a) => k.startsWith(v + a)))) sumar(k);
  }
  sumar(nuevo);
  return out;
}

/** El transcript de la corrida `id` ya leído, o null. */
async function transcriptLeido(pa: Pa, dir: string, id: string): Promise<string[] | null> {
  const sidF = path.join(dir, `${id}.sid`);
  const sid = esArchivo(sidF) ? leerTexto(sidF) : "";
  const transcript = sid ? transcriptDe(pa, sid, leerCampo(path.join(dir, `${id}.corrida`), "ruta_trabajo")) : null;
  const leido = transcript ? await leerTranscript(transcript) : null;
  return leido && leido.lineas.length > 0 ? leido.lineas : null;
}

/** Todos los pedidos hasta ahora en la corrida `id` (los que traía y los que le mandaron mientras corría) más `nuevo`. */
export async function pedidosHasta(pa: Pa, dir: string, id: string, nuevo: string): Promise<string[]> {
  const lineas = await transcriptLeido(pa, dir, id);
  return juntarPedidos(leerPedidos(dir, id) ?? [], lineas ? extraerDatos(lineas).pedidos : [], nuevo);
}

/** Evita que una línea del resumen de lo hecho (texto del worker) abra una sección «Cómo verificar» en verificar.ts. */
const neutralizarVerificar = (texto: string): string =>
  texto
    .split(/\r?\n/)
    .map((l) => (CABECERA_VERIFICAR.test(l) ? `│ ${l.trimStart()}` : l))
    .join("\n");

/**
 * El resumen de traspaso se arma DESPUÉS de elegir el motor (la política sólo vio el pedido corto): si el motor manda el texto a otra
 * empresa y el resumen trae un secreto, el motivo de por qué no va ("" = puede ir). Claude y los locales no mandan nada afuera.
 */
export function secretoDelResumen(motor: string, modelo: string, tarea: string, real = ""): string {
  if (motor === "claude") return "";
  // Los `…-cloud` de Ollama corren en ollama.com: también si el modelo llegó por un alias (`real` es el ya resuelto).
  const nube = esOllamaNube(modelo) || (real !== "" && esOllamaNube(real));
  if (!nube && motor === "ollama") return "";
  if (!nube && motor === "dsh" && !esOpencode(modelo) && dshProveedor(modelo) === "ollama") return "";
  const m = secretoEn(tarea);
  return m ? `el resumen de la conversación anterior parece traer ${m}` : "";
}

/** El transcript de la sesión de la corrida: bajo el cwd de la corrida, o en cualquier carpeta de proyectos de claude. */
function transcriptDe(pa: Pa, sid: string, rutaTrabajo: string): string | null {
  const proj = carpetaProyectos(pa);
  const directo = rutaTrabajo ? path.join(proj, escapar(rutaTrabajo), `${sid}.jsonl`) : "";
  if (directo && hayTranscriptSync(directo)) return directo;
  for (const d of listar(proj)) {
    const f = path.join(proj, d, `${sid}.jsonl`);
    if (hayTranscriptSync(f)) return f;
  }
  return null;
}

const jsonLinea = (type: string, content: unknown) => JSON.stringify({ type, message: { role: type, content } });

/** Sin transcript (un motor que no guarda sesión de claude): el pedido de la `.hilo` y el RESULTADO de la `.json` hacen de conversación. */
function lineasDeRespaldo(dir: string, id: string): string[] {
  const out: string[] = [];
  const tarea = leerCampo(path.join(dir, `${id}.hilo`), "tarea");
  if (tarea) out.push(jsonLinea("user", tarea));
  try {
    const j = (leerSalidaOPrimera(path.join(dir, `${id}.json`)) ?? {}) as { result?: unknown };
    if (typeof j.result === "string" && j.result.trim()) out.push(jsonLinea("assistant", [{ type: "text", text: j.result }]));
  } catch {
    /* sin resultado */
  }
  return out;
}

function cortarTexto(s: string, n: number): { texto: string; corto: boolean } {
  const a = [...s];
  if (a.length <= n) return { texto: s, corto: false };
  return { texto: `${a.slice(0, Math.max(1, n - 1)).join("").trimEnd()}…`, corto: true };
}

const lineaDe = (s: string, n: number) => cortarTexto(s.replace(/\s+/g, " ").trim(), n);

type Seccion = { titulo: string; cuerpo: string[] };

/** Las secciones de lo hecho (nunca el encargo original ni el pedido extra), escaladas por `k`. */
function seccionesHecho(d: Datos, k: number): { secciones: Seccion[]; corto: boolean } {
  let corto = false;
  const n = (x: number) => Math.max(40, Math.floor(x * k));
  const cortar = (s: string, max: number) => {
    const r = cortarTexto(s, max);
    if (r.corto) corto = true;
    return r.texto;
  };
  const linea = (s: string, max: number) => {
    const r = lineaDe(s, max);
    if (r.corto) corto = true;
    return r.texto;
  };
  const lista = (xs: string[], max: number, ancho: number, resto = "más", total = xs.length): string[] => {
    const cuantos = Math.max(1, Math.floor(max * k));
    const v = xs.slice(0, cuantos).map((x) => `- ${linea(x, n(ancho))}`);
    if (total > cuantos) {
      corto = true;
      v.push(`- … y ${total - cuantos} ${resto}`);
    }
    return v;
  };
  const s: Seccion[] = [];
  if (d.pedidos.length) s.push({ titulo: "Pedidos posteriores (los últimos)", cuerpo: lista(d.pedidos.slice(-3).reverse(), 3, 300, "más", d.pedidos.length) });
  const sigue = d.pendientes.length ? d.pendientes : d.sigue;
  const sinSigue = "(no quedó anotado: seguí desde el estado de abajo y confirmá con `git status` y `git log`)";
  s.push({ titulo: "Qué sigue", cuerpo: sigue.length ? lista(sigue, 8, 200) : [sinSigue] });
  const estado: string[] = [];
  if (d.estado) estado.push(cortar(d.estado, n(1200)));
  if (d.ultimaAccion) estado.push(`Lo último que hizo: ${linea(d.ultimaAccion, n(200))}.`);
  if (d.commits) estado.push(`Hizo ${d.commits} commit(s) en este trabajo.`);
  if (d.hechos.length) {
    if (d.hechos.length > 6) corto = true;
    estado.push(`Hecho según su lista de pasos: ${d.hechos.slice(-6).map((x) => linea(x, 80)).join("; ")}.`);
  }
  s.push({ titulo: "Estado", cuerpo: estado.length ? estado : ["(sin mensajes del modelo anterior)"] });
  if (d.planes.length) s.push({ titulo: "Plan propuesto", cuerpo: lista(d.planes.slice(-2), 2, 600, "más", d.planes.length) });
  if (d.preguntas.length) s.push({ titulo: "Preguntas y respuestas", cuerpo: lista(d.preguntas.slice(-5), 5, 400, "más", d.preguntas.length) });
  if (d.decisiones.length) s.push({ titulo: "Decisiones ya tomadas (no las revisites)", cuerpo: lista(d.decisiones.slice(-8), 8, 220, "más", d.decisiones.length) });
  if (d.archivos.length) s.push({ titulo: "Archivos que tocó", cuerpo: lista(d.archivos, 25, 200, "archivo(s) más") });
  if (d.verificaciones.length) s.push({ titulo: "Verificaciones que corrió", cuerpo: lista(d.verificaciones.slice(-5), 5, 160, "más", d.verificaciones.length) });
  return { secciones: s, corto };
}

const renderSecciones = (ss: Seccion[]) => ss.map((s) => `## ${s.titulo}\n${s.cuerpo.join("\n")}`).join("\n\n");

/**
 * Arma el texto del traspaso sin recortar nunca el encargo original ni el pedido extra.
 * El tope por tamaño se aplica sólo al resumen de lo hecho y, si se recorta, queda dicho.
 */
function formatearTraspasoEntero(
  d: Datos,
  o: { modeloAnterior?: string; motivo?: string; pedido: string; objetivoOriginal: string; topeResumen?: number; posteriores?: string[] },
): { tarea: string; recortado: boolean } {
  const tope = Math.max(TOPE_MIN, Math.floor(o.topeResumen ?? TOPE_RESUMEN));
  const de = o.modeloAnterior ? ` (${lineaDe(o.modeloAnterior, 60).texto})` : "";
  const porque = o.motivo ? `: ${lineaDe(o.motivo, 80).texto}` : "";
  const bajada =
    "Este es el resumen de lo que hizo hasta acá; el repositorio y la rama están como los dejó. Antes de tocar nada mirá `git status` y `git log` para confirmar el estado real, no rehagas lo que ya está hecho y seguí desde «Qué sigue».";
  const cabeza = `# Traspaso: seguís una conversación que cortó el modelo anterior${de}${porque}\n${bajada}`;
  const objetivo = o.objetivoOriginal || "(el transcript no trae el pedido original)";
  const pedido = o.pedido.trim();

  let k = 1;
  let { secciones: ss, corto: recortado } = seccionesHecho(d, k);
  let hecho = renderSecciones(ss);
  for (let i = 0; i < 6 && [...hecho].length > tope; i++) {
    recortado = true;
    k = Math.max(0.05, (k * tope * 0.9) / [...hecho].length);
    ({ secciones: ss } = seccionesHecho(d, k));
    hecho = renderSecciones(ss);
  }
  const notaRecorte = "(Se recortó el resumen de lo hecho por tamaño; el encargo original y el pedido extra van enteros.)";
  if ([...hecho].length > tope) {
    recortado = true;
    hecho = `${[...hecho].slice(0, Math.max(1, tope - [...notaRecorte].length - 4)).join("").trimEnd()}\n…\n${notaRecorte}`;
  } else if (recortado) {
    hecho = `${hecho}\n\n${notaRecorte}`;
  }

  // El título «## Pasos: …» cierra cualquier sección «Cómo verificar:» de un encargo o de un pedido,
  // para que nunca siga leyendo comandos de «Verificaciones que corrió» ni de lo que escribió el worker.
  // Si varios traen su propio «Cómo verificar:», gana el último: los anteriores se neutralizan.
  const posteriores = (o.posteriores ?? []).filter((p) => p !== clavePedido(pedido) && p !== clavePedido(objetivo));
  const textos = [objetivo, ...posteriores, pedido];
  const gana = textos.findLastIndex((t) => t.split(/\r?\n/).some((l) => CABECERA_VERIFICAR.test(l)));
  const [obj, ...resto] = textos.map((t, i) => (i < gana ? neutralizarVerificar(t) : t));
  const extra = resto.pop()!;
  const partes = [cabeza, `## Objetivo\n${obj}`];
  if (resto.length) partes.push(["## Pasos: pedidos posteriores, en orden (todos siguen valiendo)", ...resto.map((p, i) => `### Pasos: pedido ${i + 1}\n${p}`)].join("\n\n"));
  partes.push(`## Pasos: resumen de lo hecho\n\n${neutralizarVerificar(hecho)}`);
  if (extra) partes.push(`## Pedido para vos\n${extra}`);
  return { tarea: partes.join("\n\n"), recortado };
}

export async function armarSeguirCon(pa: Pa, x: { slug: string; dir: string }, id: string, modelo: string, extra: string, motivo = `seguís con ${modelo}`, cerrando = false): Promise<ResultadoSeguirCon> {
  const error = (mensaje: string, codigo = 2): ResultadoSeguirCon => ({ ok: false, mensaje, codigo });
  if (!ID_VALIDO.test(id)) return error(`pa: el id '${id}' no es un id de corrida.\n`);
  const corrida = path.join(x.dir, `${id}.corrida`);
  if (!existsSync(corrida)) return error(`pa: no hay una corrida '${id}' de '${x.slug}' (falta ${corrida}). El id lo imprime pa --async; ver también: pa --estado.\n`);
  const pid = path.join(x.dir, `${id}.pid`);
  // `cerrando`: la llama la propia corrida al cerrar, para seguir sola (seguir-solo.ts); su pid somos nosotros.
  if (!cerrando && esArchivo(pid) && pidCorridaVivo(pid) !== null) return error(`pa: la corrida '${id}' sigue viva: esperala (pa --esperar) o bajala (pa '${x.slug}' --matar --id ${id}) antes de seguir con otro modelo.\n`, 75);
  const hilo = path.join(x.dir, `${id}.hilo`);
  const delTranscript = await transcriptLeido(pa, x.dir, id);
  const lineas = delTranscript ?? lineasDeRespaldo(x.dir, id);
  if (!lineas.length) return error(`pa: no tengo de dónde armar el resumen de la corrida '${id}' de '${x.slug}' (sin transcript, sin pedido ni resultado guardados).\n`, 1);
  const datos = extraerDatos(lineas);
  const guardado = leerOriginal(x.dir, id);
  const original = guardado || datos.objetivo || leerCampo(hilo, "tarea");
  if (!guardado && original) guardarOriginal(x.dir, id, original);
  const guardados = leerPedidos(x.dir, id);
  const mandados = delTranscript ? datos.pedidos : [];
  const posteriores = guardados ? juntarPedidos(guardados, mandados) : undefined;
  // Con la lista entera, el resumen ya no trae la sección recortada de «Pedidos posteriores».
  const { tarea, recortado } = formatearTraspasoEntero(posteriores ? { ...datos, pedidos: [] } : datos, {
    posteriores,
    modeloAnterior: leerCampo(hilo, "modelo") || undefined,
    motivo,
    pedido: extra,
    objetivoOriginal: original,
  });
  return {
    ok: true,
    tarea,
    original,
    pedidos: juntarPedidos(guardados ?? [], mandados, extra),
    ...(recortado ? { aviso: `pa: aviso: se recortó el resumen de lo hecho de '${id}' por tamaño; el encargo original y el pedido extra van enteros.\n` } : {}),
  };
}
