// `pa <proyecto> --seguir-con <modelo> --id <id> ["<pedido extra>"]`: sigue la MISMA conversación de la corrida <id> con otro modelo (o
// motor). Como no se puede retomar la sesión de un modelo en otro, arma un traspaso del transcript de esa corrida
// (electron/resumen-traspaso.ts) y lo lanza como tarea de una corrida limpia en el mismo puesto y la misma rama (lo hace `retomaDe` en
// orquesta.ts, igual que --actualizar). El encargo original y el pedido extra van siempre enteros; si hay que recortar por tamaño, se
// recorta sólo el resumen de lo hecho y se avisa. Acá está sólo el armado de la tarea y sus validaciones (los `exit 2`); el resto es lanzar.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { leerTranscript } from "../../contexto-jsonl.ts";
import { extraerDatos, TOPE_RESUMEN, type Datos } from "../../resumen-traspaso.ts";
import { hayTranscriptSync } from "../../transcript-zst.ts";
import { esArchivo, pidCorridaVivo, leerCampo, leerTexto, listar } from "./corridas.ts";
import type { Pa } from "./entorno.ts";
import { carpetaProyectos, escapar } from "./lanzar.ts";
import { dshProveedor, esOpencode } from "./motores/modelos.ts";
import { esOllamaNube, secretoEn } from "./motores/privacidad.ts";
import { leerSalidaOPrimera } from "./resultado-lanzar.ts";

export type ResultadoSeguirCon = { ok: true; tarea: string; original: string; aviso?: string } | { ok: false; mensaje: string; codigo: number };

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
  o: { modeloAnterior?: string; motivo?: string; pedido: string; objetivoOriginal: string; topeResumen?: number },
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

  // El título «## Pasos: …» cierra cualquier sección «Cómo verificar:» del objetivo original en verificar.ts,
  // para que nunca siga leyendo comandos de «Verificaciones que corrió» ni de lo que escribió el worker.
  // Si el pedido extra trae su propio «Cómo verificar:», gana ése: el del original se neutraliza.
  const pedidoVerifica = pedido.split(/\r?\n/).some((l) => CABECERA_VERIFICAR.test(l));
  const partes = [cabeza, `## Objetivo\n${pedidoVerifica ? neutralizarVerificar(objetivo) : objetivo}`, `## Pasos: resumen de lo hecho\n\n${neutralizarVerificar(hecho)}`];
  if (pedido) partes.push(`## Pedido para vos\n${pedido}`);
  return { tarea: partes.join("\n\n"), recortado };
}

export async function armarSeguirCon(pa: Pa, x: { slug: string; dir: string }, id: string, modelo: string, extra: string, motivo = `seguís con ${modelo}`): Promise<ResultadoSeguirCon> {
  const error = (mensaje: string, codigo = 2): ResultadoSeguirCon => ({ ok: false, mensaje, codigo });
  if (!ID_VALIDO.test(id)) return error(`pa: el id '${id}' no es un id de corrida.\n`);
  const corrida = path.join(x.dir, `${id}.corrida`);
  if (!existsSync(corrida)) return error(`pa: no hay una corrida '${id}' de '${x.slug}' (falta ${corrida}). El id lo imprime pa --async; ver también: pa --estado.\n`);
  const pid = path.join(x.dir, `${id}.pid`);
  if (esArchivo(pid) && pidCorridaVivo(pid) !== null) return error(`pa: la corrida '${id}' sigue viva: esperala (pa --esperar) o bajala (pa '${x.slug}' --matar --id ${id}) antes de seguir con otro modelo.\n`, 75);
  const hilo = path.join(x.dir, `${id}.hilo`);
  const sidF = path.join(x.dir, `${id}.sid`);
  const sid = esArchivo(sidF) ? leerTexto(sidF) : "";
  const transcript = sid ? transcriptDe(pa, sid, leerCampo(corrida, "ruta_trabajo")) : null;
  const leido = transcript ? await leerTranscript(transcript) : null;
  const lineas = leido && leido.lineas.length > 0 ? leido.lineas : lineasDeRespaldo(x.dir, id);
  if (!lineas.length) return error(`pa: no tengo de dónde armar el resumen de la corrida '${id}' de '${x.slug}' (sin transcript, sin pedido ni resultado guardados).\n`, 1);
  const datos = extraerDatos(lineas);
  const guardado = leerOriginal(x.dir, id);
  const original = guardado || datos.objetivo || leerCampo(hilo, "tarea");
  if (!guardado && original) guardarOriginal(x.dir, id, original);
  const { tarea, recortado } = formatearTraspasoEntero(datos, {
    modeloAnterior: leerCampo(hilo, "modelo") || undefined,
    motivo,
    pedido: extra,
    objetivoOriginal: original,
  });
  return {
    ok: true,
    tarea,
    original,
    ...(recortado ? { aviso: `pa: aviso: se recortó el resumen de lo hecho de '${id}' por tamaño; el encargo original y el pedido extra van enteros.\n` } : {}),
  };
}
