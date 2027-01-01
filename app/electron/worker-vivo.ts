// El último paso de un worker que corre, para verlo en vivo en la escena del chat («Falta N, sigo solo» y el chat del worker). Sale de
// lo mismo que su vista de pasos (`ArmadorPasos` del transcript o `ArmadorStream` del `.stream.jsonl`), pero leyendo sólo el final y
// con tope. No hay watches: lee cuando se lo piden, así que sin una escena a la vista no se toca ningún archivo (el único reloj suelta
// lo ya leído, y no mantiene vivo el proceso).
// El tapado es el del líder (trabajo-stream.ts): de un archivo de claves no sale contenido y del resto los secretos van tapados. Sólo
// acepta ids de worker: un chat privado no es un worker y no se puede pedir por acá.
import { readdir, readFile, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { clavesMovidas } from "./archivos-secretos.ts";
import { comandoDeClaves, herramientaDeClaves } from "./claves-herramienta.ts";
import { sidDeWorker, transcriptDe } from "./consumo.ts";
import { ocultarSecretosCortado } from "./ocultar-secretos.ts";
import { ArmadorStream } from "./pasos-stream.ts";
import { ArmadorPasos, ColaDeLineas, type Paso } from "./pasos.ts";
import { leerSalidaTarea } from "./tarea-salida.ts";
import { colaDeTexto, paginasDe, renglonesDeSalida } from "./trabajo-stream.ts";
import { TOPE_RENGLONES } from "./trabajo-tipos.ts";
import { esResumenDeLectura, textoDelDisco, tramoLeido, ultimoCambio, type DelDisco } from "./worker-vivo-disco.ts";
import type { PasoVivo, PedidoFondo, VistaWorkerVivo } from "./worker-vivo-tipos.ts";
import { enZona, seVeDeLejos, type Zona } from "./zona-remota.ts";

/** Lo que se lee como mucho de una vez, desde el final. */
export const MAXIMO_BYTES = 1024 * 1024;
/** De cuántos workers se recuerda lo leído, y cuánto después de la última vez que se los pidió. */
// La franja de etapas los pide a todos a la vez: con menos lugar que ayudantes se releería cada archivo en cada vuelta.
export const RECORDADOS = 24;
export const OLVIDO_MS = 60_000;
/** Lo que dura un dato de `.hilo` o un comando a la vista. */
const DETALLE_MAX = 600;
/** Un comando puede traer el archivo entero que escribe: se ve en la pantalla de Flow. */
const COMANDO_MAX = 4000;
const ID = /^\d{8}-\d{6}-\d+$/;

type Abierto = {
  armador: ArmadorPasos | ArmadorStream;
  cwd: string;
  usado: number;
  /** El archivo como estaba cuando empezó el paso `id` que lo escribe, y el paso ya completado con el disco. */
  foto?: { id: string; texto: DelDisco | null };
  completo?: { id: string; paso: PasoVivo; reales: string[] };
};

/** Primero se tapa y después se corta: cortada antes, el principio de una clave quedaba a la vista. */
const recortada = (s: string, tope = DETALLE_MAX) => ocultarSecretosCortado(s).slice(0, tope);

/** Sin descripción, el armador pone el principio del encargo ya cortado: se vuelve a sacar del encargo entero. */
function delEncargo(descripcion: string, encargo: string): string {
  const entero = encargo.trim().split("\n", 1)[0]!;
  const cortada = descripcion.endsWith("…") && entero.startsWith(descripcion.slice(0, -1));
  return cortada ? recortada(entero).slice(0, descripcion.length) : recortada(descripcion);
}

/** El principio de un archivo leído, tapado con las mismas reglas de varios renglones que la salida. */
function leido(texto: string): string {
  const primeros = texto.split("\n", TOPE_RENGLONES).join("\n");
  return colaDeTexto(primeros).join("\n");
}

/** Resuelve una ruta relativa contra la carpeta del worker (respeta el formato de `cwd`, Linux o Windows). */
function resolverRuta(ruta: string, cwd: string): string {
  const r = ruta.trim();
  if (!r || !cwd || r.startsWith("/") || r.startsWith("\\") || r.startsWith("~") || /^[A-Za-z]:[\\/]/.test(r)) return ruta;
  if (/^[A-Za-z]:[\\/]/.test(cwd)) return path.win32.resolve(cwd, r);
  if (cwd.startsWith("/")) return path.posix.resolve(cwd, r);
  return ruta;
}

/** El paso que la escena sabe dibujar, ya tapado; `null` si lo que hizo no es una herramienta (pensó o escribió texto). */
export function pasoVivo(p: Paso, cwd: string, movidas: readonly string[] = clavesMovidas()): PasoVivo | null {
  const d = p.detalle;
  const error = p.estado === "fallo";
  const listo = p.estado !== "corriendo";
  const base = (nombre: string, detalle: string | null, entrada: Record<string, string>): PasoVivo => ({ id: p.id, nombre, detalle, entrada, resultado: listo ? { texto: "", error } : null, evento: null });
  const conRuta = (nombre: string, ruta: string) => {
    const llena = resolverRuta(ruta, cwd);
    const secreto = herramientaDeClaves(nombre, { file_path: llena }, { cwd });
    const vista = ocultarSecretosCortado(llena);
    return { secreto, ...base(nombre, vista, { file_path: vista }) };
  };
  switch (d.clase) {
    case "leer": {
      const { secreto, ...paso } = conRuta("Read", d.ruta);
      // De una imagen de claves ni la ruta: la escena la abriría.
      if (secreto) return { ...paso, detalle: null, entrada: {} };
      if (paso.resultado && !error && d.texto && !esResumenDeLectura(d.texto.t)) paso.resultado.texto = leido(d.texto.t);
      return paso;
    }
    case "editar":
    case "escribir": {
      const nombre = d.clase === "editar" ? "Edit" : "Write";
      const { secreto, ...paso } = conRuta(nombre, d.ruta);
      const ver = !secreto && !error;
      const cambio = d.clase === "editar" ? d.cambios.at(-1) : null;
      const viejo = ver && cambio ? colaDeTexto(cambio.viejo.t) : [];
      const nuevo = !ver ? [] : colaDeTexto(d.clase === "editar" ? (cambio?.nuevo.t ?? "") : d.contenido.t);
      return { ...paso, evento: { tipo: "escribe", id: p.id, herramienta: nombre, archivo: paso.detalle, viejo, nuevo, entero: true } };
    }
    case "correr": {
      const secreto = comandoDeClaves(d.comando.t, movidas, cwd);
      // Si el comando toca un archivo de claves, no viaja el cuerpo de un heredoc (sólo el primer renglón tapado).
      const comando = recortada(secreto ? d.comando.t.split("\n", 1)[0]! : d.comando.t, COMANDO_MAX);
      const desc = d.descripcion ? recortada(d.descripcion) : "";
      const salida = !secreto && d.salida ? renglonesDeSalida(d.salida.t) : [];
      return {
        ...base("Bash", comando, { command: comando, ...(desc ? { description: desc } : {}) }),
        evento: listo ? { tipo: "salida", id: p.id, lineas: salida, error } : null,
      };
    }
    case "buscar": {
      const nombre = /web.?search/i.test(d.herramienta) ? "WebSearch" : /fetch/i.test(d.herramienta) ? "WebFetch" : /glob/i.test(d.herramienta) ? "Glob" : "Grep";
      const patron = recortada(d.patron);
      const clave = nombre === "WebSearch" ? "query" : nombre === "WebFetch" ? "url" : "pattern";
      const paginas = nombre === "WebSearch" && d.texto ? paginasDe(d.texto.t) : [];
      return { ...base(nombre, patron, { [clave]: patron }), evento: paginas.length ? { tipo: "salida", id: p.id, lineas: paginas, error } : null };
    }
    case "delegar": {
      const desc = delEncargo(d.descripcion, d.prompt.t);
      return base("Agent", desc, { description: desc });
    }
    case "otro":
      return base(d.nombre, null, {});
    default:
      return null;
  }
}

/**
 * Un paso de archivo cuyo registro no trae el texto (Antigravity), completado con el disco (worker-vivo-disco.ts). Con `zona` (quien pide
 * desde lejos), sólo si `archivo:ver` también le mostraría ese archivo: por la ruta pedida y por la real de cada vez que se leyó.
 */
async function conDisco(a: Abierto, p: Paso, paso: PasoVivo, zona?: Zona): Promise<PasoVivo> {
  const d = p.detalle;
  if (p.estado === "fallo" || (d.clase !== "leer" && d.clase !== "editar" && d.clase !== "escribir")) return paso;
  const ruta = resolverRuta(d.ruta, a.cwd);
  if (a.completo?.id !== p.id) {
    let lleno = paso;
    const reales: string[] = [];
    if (d.clase === "leer") {
      if (p.estado !== "ok" || !d.texto || !esResumenDeLectura(d.texto.t) || !paso.detalle) return paso;
      const leido = await textoDelDisco(ruta, a.cwd);
      if (leido?.renglones.length) {
        lleno = { ...paso, resultado: { texto: tramoLeido(leido.renglones, d.desde), error: false } };
        reales.push(leido.real);
      }
    } else {
      const ev = paso.evento;
      const trae = d.clase === "editar" ? d.cambios.some((c) => c.viejo.t || c.nuevo.t) : !!d.contenido.t;
      if (trae || ev?.tipo !== "escribe") return paso;
      if (p.estado === "corriendo") {
        // La foto se saca la pida quien la pida: todavía no se le muestra a nadie.
        if (a.foto?.id !== p.id) a.foto = { id: p.id, texto: await textoDelDisco(ruta, a.cwd) };
        return paso;
      }
      // Sin la foto de antes no se sabe qué cambió en una edición; un archivo escrito entero es todo suyo.
      const antes = a.foto?.id === p.id ? a.foto.texto : d.clase === "escribir" ? { renglones: [], real: null } : null;
      const despues = antes && (await textoDelDisco(ruta, a.cwd));
      const cambio = antes && despues ? ultimoCambio(antes.renglones, despues.renglones) : null;
      if (cambio) {
        lleno = { ...paso, evento: { ...ev, ...cambio } };
        reales.push(...[antes?.real, despues?.real].filter((r) => typeof r === "string"));
      }
      a.foto = undefined;
    }
    a.completo = { id: p.id, paso: lleno, reales };
  }
  const { paso: lleno, reales } = a.completo;
  // Sin nada del disco no hay qué negar (y la ruta, que puede ser de red, ni se mira).
  if (!zona || !reales.length) return lleno;
  return reales.every((r) => enZona(r, zona)) && (await seVeDeLejos(ruta, zona)) ? lleno : paso;
}

/** El final de lo que escribe una tarea de fondo, como la salida de un comando del líder: si el comando lee claves, sin nada. */
async function leerFondo(f: PedidoFondo, carpetaDe: (salida: string) => Promise<string | null>, tmp?: string): Promise<VistaWorkerVivo | null> {
  if (typeof f.id !== "string" || typeof f.salida !== "string") return null;
  const s = await leerSalidaTarea(f.salida, process.platform, tmp);
  if (!s) return null;
  const comando = typeof f.comando === "string" ? f.comando : "";
  // Sin saber desde dónde corrió no se puede saber qué leyó: no se muestra.
  const cwd = comando ? await carpetaDe(f.salida) : null;
  if (comando && (!cwd || comandoDeClaves(comando, clavesMovidas(), cwd))) return null;
  const lineas = renglonesDeSalida(s.texto);
  if (!lineas.length) return null;
  const vista = recortada(comando);
  const sello = `${lineas.length}:${lineas.join("\n")}`;
  return { id: f.id, sello, t: 0, paso: { id: "fondo", nombre: "Bash", detalle: vista || null, entrada: { command: vista }, resultado: { texto: "", error: false }, evento: { tipo: "salida", id: "fondo", lineas, error: false } } };
}

export function crearWorkerVivo(o: { proyectos: string; paState: string; ahora?: () => number; maximo?: number; tmp?: string }) {
  const ahora = o.ahora ?? Date.now;
  const maximo = o.maximo ?? MAXIMO_BYTES;
  const abiertos = new Map<string, Abierto>();
  let cola: Promise<unknown> = Promise.resolve();
  /** La carpeta desde la que se lanzó cada tarea de fondo ya mirada (no cambia). */
  const carpetas = new Map<string, string>();
  let poda: NodeJS.Timeout | null = null;

  function podar(): void {
    for (const [k, a] of abiertos) if (ahora() - a.usado > OLVIDO_MS) abiertos.delete(k);
    if (poda) clearTimeout(poda);
    poda = abiertos.size ? setTimeout(podar, OLVIDO_MS) : null;
    poda?.unref?.();
  }

  /** De su transcript (`…/<sid>/tasks/<id>.output`): la carpeta del renglón que la anunció y, si quedó muy atrás, la de ahora. */
  async function carpetaDeTarea(salida: string): Promise<string | null> {
    const sabida = carpetas.get(salida);
    if (sabida) return sabida;
    const transcript = await transcriptDe(o.proyectos, path.basename(path.dirname(path.dirname(salida))));
    if (!transcript) return null;
    const nombrada = JSON.stringify(salida).slice(1, -1);
    let suya: string | null = null;
    let ultima: string | null = null;
    const lineas = new ColaDeLineas();
    lineas.maximo = maximo;
    await lineas.avanzar(
      transcript,
      (l) => {
        const c = /"cwd":("(?:[^"\\]|\\.)*")/.exec(l)?.[1];
        if (!c) return;
        ultima = JSON.parse(c) as string;
        if (l.includes(nombrada)) suya = ultima;
      },
      () => {},
    );
    if (suya) {
      carpetas.set(salida, suya);
      if (carpetas.size > RECORDADOS) carpetas.delete(carpetas.keys().next().value!);
    }
    return suya ?? ultima;
  }

  /** `<paState>/<proyecto>/<id><ext>`, del primer proyecto que lo tenga. */
  async function archivoDe(id: string, ext: string): Promise<string | null> {
    for (const c of await readdir(o.paState).catch(() => [] as string[])) {
      const f = path.join(o.paState, c, id + ext);
      if (await stat(f).then((x) => x.isFile(), () => false)) return f;
    }
    return null;
  }

  /** Lo que dice su `.hilo`: dónde trabaja (para lo relativo) y cuándo arrancó. */
  async function datosDe(id: string): Promise<{ cwd: string; inicio: number | null }> {
    const f = await archivoDe(id, ".hilo");
    const texto = f ? await readFile(f, "utf8").catch(() => "") : "";
    const inicio = Number(/^inicio=(\d+)/m.exec(texto)?.[1]);
    return { cwd: /^ruta_trabajo=(.+)$/m.exec(texto)?.[1] || os.homedir(), inicio: inicio > 0 ? inicio * 1000 : null };
  }

  async function abrir(id: string): Promise<Abierto | null> {
    const sid = await sidDeWorker(o.paState, id);
    const transcript = sid ? await transcriptDe(o.proyectos, sid) : null;
    const stream = transcript ? null : await archivoDe(id, ".stream.jsonl");
    if (!transcript && !stream) return null;
    const { cwd, inicio } = await datosDe(id);
    const armador = transcript ? new ArmadorPasos(transcript, { maximo }) : new ArmadorStream(stream!, { inicio, maximo });
    return { armador, cwd, usado: ahora() };
  }

  async function leerUno(id: string, zona?: Zona): Promise<VistaWorkerVivo | null> {
    const t = ahora();
    podar();
    const a = abiertos.get(id) ?? (await abrir(id));
    if (!a) return null;
    a.usado = t;
    abiertos.delete(id);
    abiertos.set(id, a);
    if (abiertos.size > RECORDADOS) abiertos.delete(abiertos.keys().next().value!);
    if (!poda) podar();
    await a.armador.leer();
    const p = a.armador.pasos.findLast((x) => x.detalle.clase !== "pensar" && x.detalle.clase !== "texto");
    const visto = p ? pasoVivo(p, a.cwd) : null;
    const paso = p && visto && a.armador instanceof ArmadorStream ? await conDisco(a, p, visto, zona) : visto;
    return { id, sello: p ? `${p.id}:${p.estado}:${p.v}` : "", t: p?.t ?? 0, paso };
  }

  return {
    /** Lo último que hizo el worker `id` (o el final de una tarea de fondo); `null` si no es ninguno o no hay nada que leer. `zona`: quien pide desde lejos. */
    leer(id: unknown, zona?: Zona): Promise<VistaWorkerVivo | null> {
      if (id && typeof id === "object") return leerFondo(id as PedidoFondo, carpetaDeTarea, o.tmp).catch(() => null);
      if (typeof id !== "string" || !ID.test(id)) return Promise.resolve(null);
      const r = cola.then(() => leerUno(id, zona));
      cola = r.catch(() => null);
      return r.catch(() => null);
    },
    /** De quién se guarda algo leído (para las pruebas). */
    recordados: (): string[] => [...abiertos.keys()],
  };
}
