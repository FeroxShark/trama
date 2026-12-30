// ¿Puso el modelo esa imagen en su respuesta (`![texto](ruta)` o `` `ruta.png` ``) o la abrió con una herramienta de
// archivos (`Read`, `view_file`, `Write`, `Edit`…)? Con esto el main deja ver desde lejos una imagen de fuera de la zona
// (imagen-local.ts, archivo-ver.ts): lo decide con la conversación (o el transcript del worker/subagente, o el tablero),
// nunca con lo que diga quien pide. Se lee con el mismo parser con que se dibuja, así lo que va en un bloque de código,
// en una cita, en texto de la persona o en la salida de una página web / herramienta nunca cuenta.
import { accionDeHerramienta, rutaDeHerramienta } from "./archivo-ruta.ts";
import { rutaAbsoluta, rutaImagen } from "./imagen-ruta.ts";
import { claveRutaMostrable, rutaMedio } from "./medio-ruta.ts";
import { abrirSobre } from "./mensaje-lider.ts";
import { bloques, trozos, type Bloque, type Lista } from "./markdown.ts";
import type { Paso } from "./pasos.ts";
import type { Plataforma } from "./rutas.ts";

/** Una herramienta llamada por el modelo (`Det` de lider-arma.ts). */
export type HerramientaDeChat = { nombre: string; entrada: Record<string, unknown> };

/** Lo que se mira de un mensaje (un `Crudo` de lider-arma.ts). */
export type MensajeDeChat = {
  rol: string;
  texto: string;
  modelo?: string | null;
  det?: readonly HerramientaDeChat[];
  /** Verdadero sólo si el motor confirmó en `mensajes-lider.json` que lo mandó otro líder o un worker (nunca texto de la persona). */
  deAgente?: boolean;
  marcas?: { meta?: boolean; resumen?: boolean; error?: string | null; compacto?: unknown; destrabo?: unknown; cambio?: unknown };
};

/** Lo escribió el modelo del líder o un agente verificado por el motor: ni la persona, ni un resumen ni el texto de un error. */
function delLider(m: MensajeDeChat): boolean {
  if (m.deAgente === true) return true;
  const x = m.marcas ?? {};
  return m.rol === "assistant" && m.modelo !== "<synthetic>" && x.error === undefined && !x.meta && !x.resumen && !x.compacto && !x.destrabo && !x.cambio;
}

function enRenglon(texto: string, out: string[], conCodigo: boolean): void {
  for (const t of trozos(texto)) {
    if (t.tipo === "img") out.push(t.url);
    else if (conCodigo && t.tipo === "code" && (rutaImagen(t.texto) || rutaMedio(t.texto))) out.push(t.texto);
    else if (t.tipo === "b" || t.tipo === "i" || t.tipo === "s") enRenglon(t.texto, out, conCodigo);
  }
}

function enLista(l: Lista, out: string[], conCodigo: boolean): void {
  for (const i of l.items) {
    enRenglon(i.texto, out, conCodigo);
    if (i.bloques) enBloques(i.bloques, out, conCodigo);
    if (i.sub) enLista(i.sub, out, conCodigo);
  }
}

function enBloques(lista: Bloque[], out: string[], conCodigo: boolean): void {
  for (const b of lista) {
    if (b.tipo === "p" || b.tipo === "h") enRenglon(b.texto, out, conCodigo);
    else if (b.tipo === "ol" || b.tipo === "ul") enLista(b, out, conCodigo);
    else if (b.tipo === "tabla") for (const c of [b.cabeza, ...b.filas].flat()) enRenglon(c, out, conCodigo);
  }
}

/** Las rutas de las imágenes (`![alt](ruta)`) que un texto muestra como propias. */
export function imagenesDe(texto: string): string[] {
  const out: string[] = [];
  enBloques(bloques(texto), out, false);
  return out;
}

/** Las rutas que un texto muestra como imagen (`![alt](ruta)`) o enlace tocable de imagen en código en línea (`` `ruta.png` ``). */
export function imagenesMostrablesDe(texto: string): string[] {
  const out: string[] = [];
  enBloques(bloques(texto), out, true);
  return out;
}

function agregarClave(out: Set<string>, candidata: unknown, plat?: Plataforma): void {
  const k = claveRutaMostrable(candidata, plat);
  if (k) out.add(k);
}

/** Agrega una ruta de herramienta de archivos (o varias absolutas unidas con `, `, como el `file_change` de Codex). */
function agregarRutaDeHerramienta(out: Set<string>, r: string, plat?: Plataforma): void {
  if (r.includes(", ")) {
    const partes = r.split(", ");
    if (partes.every((p) => rutaAbsoluta(p))) {
      for (const parte of partes) agregarClave(out, parte, plat);
      return;
    }
  }
  agregarClave(out, r, plat);
}

/** Las rutas de imagen que abrió, escribió o preguntó una llamada a herramienta del modelo (nunca Bash, WebFetch ni resultados). */
function agregarDeHerramienta(out: Set<string>, nombre: string, entrada: Record<string, unknown>, plat?: Plataforma): void {
  if (accionDeHerramienta(nombre)) {
    const r = rutaDeHerramienta(nombre, entrada);
    if (r) agregarRutaDeHerramienta(out, r, plat);
    return;
  }
  // El plan que se muestra para aprobar es texto del modelo.
  if (nombre === "ExitPlanMode" && typeof entrada.plan === "string") {
    for (const u of imagenesMostrablesDe(entrada.plan)) agregarClave(out, u, plat);
    return;
  }
  if (nombre === "AskUserQuestion" && Array.isArray(entrada.questions)) {
    for (const q of entrada.questions) {
      if (!q || typeof q !== "object") continue;
      const o = q as Record<string, unknown>;
      for (const texto of [o.question, o.header, o.description]) {
        if (typeof texto === "string") for (const u of imagenesMostrablesDe(texto)) agregarClave(out, u, plat);
      }
    }
  }
}

/** Las claves normalizadas de todas las imágenes que los mensajes del líder (o sus herramientas de archivos) muestran. */
export function rutasDelLider(mensajes: readonly MensajeDeChat[], plat?: Plataforma): Set<string> {
  const out = new Set<string>();
  for (const m of mensajes) {
    if (!delLider(m)) continue;
    if (m.texto && (m.texto.includes("![") || m.texto.includes("`"))) {
      for (const u of imagenesMostrablesDe(m.texto)) agregarClave(out, u, plat);
    }
    if (m.det) {
      for (const d of m.det) agregarDeHerramienta(out, d.nombre, d.entrada, plat);
    }
  }
  return out;
}

/**
 * Marca como `deAgente` sólo los mensajes con un sobre que Trama anotó al entregarlo (`anotado`): lo que escribió la persona
 * no cambia de autor aunque pegue un sobre entero (mensaje-lider.ts). `limpiar` saca los avisos que Trama antepone.
 */
export function marcarDeAgente(lista: readonly MensajeDeChat[], anotado: (id: string) => boolean, limpiar: (texto: string) => string = (t) => t): MensajeDeChat[] {
  return lista.map((m) => {
    if (m.rol !== "user") return m;
    const s = abrirSobre(limpiar(m.texto));
    return s && anotado(s.id) ? { ...m, texto: s.cuerpo, deAgente: true } : m;
  });
}

/** Lo que se mira de lo que un líder está haciendo y de lo que espera respuesta. */
export type HaceVivo = { que: string; nombre?: string | null; detalle?: string | null } | null | undefined;
export type PendienteVivo = { ruta?: string | null; plan?: string | null; preguntas?: readonly { question?: string; header?: string }[] | null };

/** ¿El turno en vivo, un plan o una pregunta abierta está mostrando o mirando la imagen `pedida` (una clave de `claveRutaMostrable`)? */
export function imagenEnVivo(hace: HaceVivo, pendientes: readonly PendienteVivo[], pedida: string, plat?: Plataforma): boolean {
  const es = (r: unknown) => claveRutaMostrable(r, plat) === pedida;
  if (hace?.que === "herramienta" && hace.nombre && accionDeHerramienta(hace.nombre) && es(hace.detalle)) return true;
  return pendientes.some(
    (p) => es(p.ruta) || [p.plan, ...(p.preguntas ?? []).flatMap((q) => [q.question, q.header])].some((t) => !!t && imagenesMostrablesDe(t).some(es)),
  );
}

/** Las claves de imágenes abiertas o nombradas por los pasos armados de un worker o subagente (Claude o stream de otro motor). */
export function rutasDePasos(pasos: readonly Paso[], plat?: Plataforma): Set<string> {
  const out = new Set<string>();
  const recorrer = (lista: readonly Paso[]) => {
    for (const p of lista) {
      const d = p.detalle;
      if (d.clase === "leer" || d.clase === "escribir" || d.clase === "editar") {
        agregarRutaDeHerramienta(out, d.ruta, plat);
        // Un texto fallado es el error del motor o de la API, no algo que escribió el modelo.
      } else if (d.clase === "texto" && p.estado !== "fallo") {
        if (d.texto.t.includes("![") || d.texto.t.includes("`")) {
          for (const u of imagenesMostrablesDe(d.texto.t)) agregarClave(out, u, plat);
        }
      } else if (d.clase === "delegar") {
        recorrer(d.pasos);
        if (d.respuesta?.t && (d.respuesta.t.includes("![") || d.respuesta.t.includes("`"))) {
          for (const u of imagenesMostrablesDe(d.respuesta.t)) agregarClave(out, u, plat);
        }
      }
    }
  };
  recorrer(pasos);
  return out;
}

/** Las claves exactas de las fotos de preguntas presentes en la vista del tablero (`vista.json`). Nunca abre carpetas enteras. */
export function rutasDeTablero(vista: unknown, plat?: Plataforma): Set<string> {
  const out = new Set<string>();
  if (!vista || typeof vista !== "object") return out;
  const v = vista as { columnas?: Record<string, unknown>; hecho?: unknown; pospuestos?: unknown };
  // En `vista.json` real (cli/tablero.ts), `hecho` (Recorrido) y `pospuestos` van en la raíz, no adentro de `columnas`.
  const listas: unknown[] = [...(v.columnas && typeof v.columnas === "object" ? Object.values(v.columnas) : []), v.hecho, v.pospuestos];
  for (const lista of listas) {
    if (!Array.isArray(lista)) continue;
    for (const it of lista) {
      if (!it || typeof it !== "object") continue;
      const o = it as { imagen?: { ruta?: unknown }; opciones?: Array<{ imagen?: { ruta?: unknown } }> };
      agregarClave(out, o.imagen?.ruta, plat);
      if (Array.isArray(o.opciones)) {
        for (const op of o.opciones) agregarClave(out, op?.imagen?.ruta, plat);
      }
    }
  }
  return out;
}

/** ¿Algún mensaje del líder o herramienta suya muestra la imagen `ruta`? */
export function laPusoElLider(mensajes: readonly MensajeDeChat[], ruta: unknown, plat?: Plataforma): boolean {
  const pedida = claveRutaMostrable(ruta, plat);
  return !!pedida && rutasDelLider(mensajes, plat).has(pedida);
}

/** Cuántos chats y cuántas rutas por chat se recuerdan. */
const TOPES = { chats: 32, rutas: 500 };

/**
 * `laPusoElLider` por chat, recordando lo ya hallado (sólo rutas, con tope: nada de transcripts) para no recorrer la conversación por
 * cada imagen. `vale` dice si ese `sid` es de un chat/worker válido: se pregunta antes de leer. Lo que no está se vuelve a buscar (el chat crece).
 */
export function crearImagenesPuestas(leer: (sid: string) => Promise<readonly MensajeDeChat[]>, topes = TOPES, plat?: Plataforma) {
  const porChat = new Map<string, Set<string>>();
  // Deduplica lecturas simultáneas del mismo chat (p. ej. 3 imágenes en paralelo) para no recorrer el transcript 3 veces.
  const enVuelo = new Map<string, Promise<Set<string> | null>>();
  return async (sid: string, ruta: unknown, vale: () => Promise<boolean>, plataforma = plat): Promise<boolean> => {
    const pedida = claveRutaMostrable(ruta, plataforma);
    if (!pedida) return false;
    const guardar = (rutas: Set<string>) => {
      porChat.delete(sid);
      porChat.set(sid, rutas);
      if (porChat.size > topes.chats) porChat.delete(porChat.keys().next().value!);
    };
    const ya = porChat.get(sid);
    if (ya?.has(pedida)) {
      guardar(ya);
      return true;
    }
    let cargando = enVuelo.get(sid);
    if (!cargando) {
      const tarea = (async (): Promise<Set<string> | null> => {
        if (!(await vale())) return null;
        return rutasDelLider(await leer(sid), plataforma);
      })();
      enVuelo.set(sid, tarea);
      void tarea.finally(() => {
        if (enVuelo.get(sid) === tarea) enVuelo.delete(sid);
      }).catch(() => {});
      cargando = tarea;
    }
    const todas = await cargando;
    if (!todas) return false;
    const esta = todas.has(pedida);
    const quedan = [...todas].slice(-topes.rutas);
    if (esta && !quedan.includes(pedida)) quedan[0] = pedida;
    guardar(new Set(quedan));
    return esta;
  };
}
