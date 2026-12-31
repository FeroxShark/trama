// El resumen de traspaso de "seguir con otro modelo": de las líneas del transcript de un líder o de un worker (jsonl de Claude Code)
// o de los mensajes ya unificados (`unirConvs` + `aplicarCortes`), arma un texto corto (objetivo, qué se pidió después, decisiones,
// archivos tocados, planes/preguntas, estado y qué sigue) que el modelo nuevo lee como primer mensaje de la MISMA conversación.
// `resumenTraspaso` y `resumenDeMensajes` son puras (sin disco ni reloj) y con tope de tamaño; las usan `pa --seguir-con`
// (electron/cli/pa/seguir-con.ts) y la acción del hilo de la app. Sin Electron: la prueba `tests/resumen-traspaso.test.ts`.
import { leerTranscript } from "./contexto-jsonl.ts";
import type { Crudo, Det } from "./lider-arma.ts";
import { detalleEspecialDeHerramienta, limpiarTextoUsuario } from "./relevo-motor.ts";

export type OpcionesResumen = {
  /** Tope de caracteres del texto entero (default 6000; mínimo 800). */
  tope?: number;
  /** El modelo que se cortó (sólo para la presentación). */
  modeloAnterior?: string;
  /** Por qué se corta ("sin cupo", "cambio de motor"…). */
  motivo?: string;
  /** Lo que el jefe o el usuario le suma al pedido para el modelo nuevo. */
  pedido?: string;
  /** Si la carpeta del chat es un repo git (default `true`). Con `false` (ej. líder en `~`) no menciona `git status` ni `git log`. */
  enGit?: boolean;
  /** El chat de antes no se cortó: sigue abierto en la app de Claude y puede estar trabajando en la misma carpeta. El nuevo espera el pedido. */
  sigueAbierto?: boolean;
};

/** Un mensaje ya parseado: acepta `Crudo` (`unirConvs` / `aplicarCortes`) y `Mensaje` (marcas planas de la vista). */
export type MensajeResumen = {
  rol: "user" | "assistant";
  texto: string;
  herramientas?: readonly string[];
  det?: readonly Det[];
  modelo?: string | null;
  marcas?: Crudo["marcas"];
  meta?: boolean;
  resumen?: boolean;
  origen?: string | null;
  error?: string | null;
  compacto?: unknown;
  destrabo?: unknown;
  cambio?: unknown;
};

export const TOPE_RESUMEN = 6000;
const TOPE_MIN = 800;

/** Una sola línea: espacios juntos y cortada a `n` (con «…» si se pasó). */
const linea = (s: string, n: number): string => corte(s.replace(/\s+/g, " ").trim(), n);
function corte(s: string, n: number): string {
  const a = [...s];
  return a.length <= n ? s : `${a.slice(0, Math.max(1, n - 1)).join("").trimEnd()}…`;
}

/** Lo que el sistema le mete al usuario y no es un pedido suyo. */
const RUIDO = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
const NO_ES_PEDIDO = /^(<command-|<local-command|<task-notification|Caveat:|\[Request interrupted)/;

type Bloque = { type?: string; id?: unknown; tool_use_id?: unknown; is_error?: unknown; content?: unknown; text?: unknown; name?: unknown; input?: unknown };
type Reg = {
  type?: string;
  uuid?: string;
  parentUuid?: string | null;
  isSidechain?: boolean;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  isApiErrorMessage?: boolean;
  attachment?: { type?: unknown; commandMode?: unknown; prompt?: unknown };
  message?: { model?: unknown; content?: unknown };
};

function textoDe(c: unknown): string {
  if (typeof c === "string") return c;
  if (!Array.isArray(c)) return "";
  return (c as Bloque[])
    .filter((b) => b && b.type === "text" && typeof b.text === "string")
    .map((b) => b.text as string)
    .join("\n");
}

/** Limpia un texto de usuario de etiquetas de sistema, prefijos `[trama] ` / `NOTA_DIRECTO`, rutas muertas de Gemini y comandos internos. */
function limpiarPedido(crudo: string): string | null {
  const sinRem = crudo.replace(RUIDO, "").trim();
  if (!sinRem || NO_ES_PEDIDO.test(sinRem)) return null;
  const limpio = limpiarTextoUsuario(sinRem);
  if (!limpio || NO_ES_PEDIDO.test(limpio)) return null;
  return limpio;
}

const EDITORES = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const VERIFICA = /\b(test|tests|tsc|build|check|lint|pytest|vitest|jest|cargo (test|check|build)|npm run|npx|node --test|make)\b/i;
const DECISION = /^[\s>*_-]*(decisi[oó]n|decid[ií]|decidimos|supuesto|eleg[ií]|opt[eé]|acordamos|quedamos en)\b/i;
const SIGUE = /^[\s>*_-]*(sigue|falta|faltan|pendiente|pendientes|pr[oó]ximo|pr[oó]ximos|siguiente|todo|queda)\b/i;

type Todo = { content?: unknown; status?: unknown };

export type Datos = {
  objetivo: string;
  pedidos: string[];
  decisiones: string[];
  archivos: string[];
  verificaciones: string[];
  commits: number;
  hechos: string[];
  pendientes: string[];
  estado: string;
  ultimaAccion: string;
  sigue: string[];
  planes: string[];
  preguntas: string[];
};

const esQueuedPrompt = (r: Reg): boolean =>
  r.type === "attachment" && r.attachment?.type === "queued_command" && r.attachment.commandMode === "prompt";

/**
 * Si el transcript tiene ramas (alguien rebobinó y siguió por otro lado: un `uuid` con más de un hijo), los `uuid` de la rama viva: la que baja
 * desde el último mensaje hasta la raíz. `null` si no hay ramas (se lee todo, como siempre).
 */
function ramaViva(regs: Array<Reg | null>): Set<string> | null {
  const padre = new Map<string, string | null>();
  const hijos = new Map<string, number>();
  let hoja: string | null = null;
  for (const r of regs) {
    if (!r || r.isSidechain || typeof r.uuid !== "string" || (r.type !== "user" && r.type !== "assistant" && !esQueuedPrompt(r))) continue;
    padre.set(r.uuid, typeof r.parentUuid === "string" ? r.parentUuid : null);
    if (typeof r.parentUuid === "string") hijos.set(r.parentUuid, (hijos.get(r.parentUuid) ?? 0) + 1);
    hoja = r.uuid;
  }
  if (!hoja || ![...hijos.values()].some((n) => n > 1)) return null;
  const viva = new Set<string>();
  for (let u: string | null | undefined = hoja; u && !viva.has(u); u = padre.get(u)) viva.add(u);
  return viva;
}

type Acumulador = {
  pedidos: string[];
  decisiones: string[];
  archivos: string[];
  verificaciones: string[];
  commits: number;
  todos: Todo[] | null;
  ultimoTexto: string;
  ultimaAccion: string;
  especiales: Det[];
};

const acumuladorNuevo = (): Acumulador => ({
  pedidos: [],
  decisiones: [],
  archivos: [],
  verificaciones: [],
  commits: 0,
  todos: null,
  ultimoTexto: "",
  ultimaAccion: "",
  especiales: [],
});

function registrarTextoAsistente(acc: Acumulador, texto: string): void {
  const t = texto.trim();
  if (!t) return;
  acc.ultimoTexto = t;
  for (const l of t.split("\n")) if (DECISION.test(l)) acc.decisiones.push(linea(l.replace(/^[\s>*_-]+/, ""), 220));
}

function registrarHerramienta(acc: Acumulador, d: Det, porId?: Map<string, Det>): void {
  const inp = d.entrada;
  if (EDITORES.has(d.nombre)) {
    const f = inp.file_path ?? inp.notebook_path;
    if (typeof f === "string" && f) {
      if (!acc.archivos.includes(f)) acc.archivos.push(f);
      acc.ultimaAccion = `editó ${f}`;
    }
  } else if (d.nombre === "Bash" && typeof inp.command === "string") {
    const cmd = linea(inp.command, 160);
    if (/\bgit\s+commit\b/.test(cmd)) acc.commits++;
    else if (VERIFICA.test(cmd) && !acc.verificaciones.includes(cmd)) acc.verificaciones.push(cmd);
    acc.ultimaAccion = `corrió \`${cmd}\``;
  } else if (d.nombre === "TodoWrite" && Array.isArray(inp.todos)) {
    acc.todos = inp.todos as Todo[];
  } else if (d.nombre === "ExitPlanMode" || d.nombre === "AskUserQuestion") {
    acc.especiales.push(d);
    if (porId && d.id) porId.set(d.id, d);
    acc.ultimaAccion = d.nombre === "ExitPlanMode" ? "propuso un plan" : "preguntó al usuario";
  }
}

function cerrarDatos(acc: Acumulador): Datos {
  const hechos: string[] = [];
  const pendientes: string[] = [];
  for (const t of acc.todos ?? []) {
    const txt = typeof t?.content === "string" ? linea(t.content, 160) : "";
    if (!txt) continue;
    (t.status === "completed" ? hechos : pendientes).push(txt);
  }
  const sigue: string[] = [];
  for (const l of acc.ultimoTexto.split("\n")) if (SIGUE.test(l)) sigue.push(linea(l.replace(/^[\s>*_-]+/, ""), 220));
  const planes: string[] = [];
  const preguntas: string[] = [];
  for (const d of acc.especiales) {
    const esp = detalleEspecialDeHerramienta(d);
    if (!esp) continue;
    if (esp.tipo === "plan") planes.push(esp.cuerpo);
    else preguntas.push(esp.cuerpo);
  }
  return {
    objetivo: acc.pedidos[0] ?? "",
    pedidos: acc.pedidos.slice(1),
    decisiones: [...new Set(acc.decisiones)],
    archivos: acc.archivos,
    verificaciones: acc.verificaciones,
    commits: acc.commits,
    hechos,
    pendientes,
    estado: acc.ultimoTexto,
    ultimaAccion: acc.ultimaAccion,
    sigue,
    planes,
    preguntas,
  };
}

/** Lo que sale del transcript (`.jsonl`), sin darle formato. Exportada para las pruebas. */
export function extraerDatos(lineas: string[]): Datos {
  const acc = acumuladorNuevo();
  const especialesPorId = new Map<string, Det>();
  const regs = lineas.map((crudo): Reg | null => {
    try {
      return JSON.parse(crudo) as Reg;
    } catch {
      return null;
    }
  });
  const viva = ramaViva(regs);
  for (const r of regs) {
    if (!r || typeof r !== "object" || r.isSidechain) continue;
    if (viva && typeof r.uuid === "string" && !viva.has(r.uuid)) continue; // una rama que la persona descartó al rebobinar
    // El error sintético de la API («API Error: 529 Overloaded») no es lo que dijo el modelo ni el estado del trabajo.
    if (r.isApiErrorMessage || r.message?.model === "<synthetic>") continue;
    if (esQueuedPrompt(r)) {
      const t = limpiarPedido(textoDe(r.attachment?.prompt));
      if (t) acc.pedidos.push(t);
      continue;
    }
    const c = r.message?.content;
    if (r.type === "user") {
      if (Array.isArray(c)) {
        for (const b of c as Bloque[]) {
          if (b && b.type === "tool_result" && typeof b.tool_use_id === "string") {
            const esp = especialesPorId.get(b.tool_use_id);
            if (esp) esp.resultado = { texto: textoDe(b.content), error: b.is_error === true };
          }
        }
      }
      if (r.isMeta) continue;
      // El resumen de compactar no lo pidió nadie. Si lo primero que hay es él (no quedó el encargo), hace de objetivo, como siempre.
      if (r.isCompactSummary && acc.pedidos.length) continue;
      // un mensaje que sólo trae tool_result no es un pedido
      const t = limpiarPedido(textoDe(c));
      if (t) acc.pedidos.push(t);
    } else if (r.type === "assistant" && Array.isArray(c)) {
      for (const b of c as Bloque[]) {
        if (!b || typeof b !== "object") continue;
        if (b.type === "text" && typeof b.text === "string" && b.text.trim()) {
          registrarTextoAsistente(acc, b.text);
        } else if (b.type === "tool_use" && typeof b.name === "string") {
          const inp = (b.input && typeof b.input === "object" ? b.input : {}) as Record<string, unknown>;
          const d: Det = { nombre: b.name, entrada: inp, id: typeof b.id === "string" ? b.id : null };
          registrarHerramienta(acc, d, especialesPorId);
        }
      }
    }
  }
  return cerrarDatos(acc);
}

/** Lo mismo, pero a partir de mensajes ya unificados y cortados (`unirConvs` + `aplicarCortes`, o `Mensaje[]`). */
export function extraerDatosDeMensajes(todos: readonly MensajeResumen[]): Datos {
  const acc = acumuladorNuevo();
  for (const m of todos) {
    const meta = m.marcas?.meta ?? m.meta;
    const error = m.marcas?.error ?? m.error;
    const compacto = m.marcas?.compacto ?? m.compacto;
    const destrabo = m.marcas?.destrabo ?? m.destrabo;
    const cambio = m.marcas?.cambio ?? m.cambio;
    const origen = m.marcas?.origen ?? m.origen;
    if (meta || error != null || compacto || destrabo || cambio || m.modelo === "<synthetic>") continue;
    if (m.rol === "user") {
      if (origen && origen !== "human") continue;
      const t = limpiarPedido(m.texto);
      if (t) acc.pedidos.push(t);
    } else if (m.rol === "assistant") {
      registrarTextoAsistente(acc, m.texto);
      for (const d of m.det ?? []) registrarHerramienta(acc, d);
    }
  }
  return cerrarDatos(acc);
}

type Seccion = { titulo: string; cuerpo: string[] };

/** Las secciones con cada tope multiplicado por `k` (1 = lo normal). */
function secciones(d: Datos, k: number, enGit: boolean): Seccion[] {
  const n = (x: number) => Math.max(40, Math.floor(x * k));
  const lista = (xs: string[], max: number, ancho: number, resto = "más"): string[] => {
    const cuantos = Math.max(1, Math.floor(max * k));
    const v = xs.slice(0, cuantos).map((x) => `- ${linea(x, n(ancho))}`);
    if (xs.length > cuantos) v.push(`- … y ${xs.length - cuantos} ${resto}`);
    return v;
  };
  const s: Seccion[] = [];
  s.push({ titulo: "Objetivo", cuerpo: [corte(d.objetivo || "(el transcript no trae el pedido original)", n(1500))] });
  if (d.pedidos.length) s.push({ titulo: "Pedidos posteriores (los últimos)", cuerpo: lista(d.pedidos.slice(-3).reverse(), 3, 300) });
  const sigue = d.pendientes.length ? d.pendientes : d.sigue;
  const sinSigue = enGit
    ? "(no quedó anotado: seguí desde el estado de abajo y confirmá con `git status` y `git log`)"
    : "(no quedó anotado: seguí desde el estado de abajo)";
  s.push({ titulo: "Qué sigue", cuerpo: sigue.length ? lista(sigue, 8, 200) : [sinSigue] });
  const estado: string[] = [];
  if (d.estado) estado.push(corte(d.estado, n(1200)));
  if (d.ultimaAccion) estado.push(`Lo último que hizo: ${linea(d.ultimaAccion, n(200))}.`);
  if (d.commits) estado.push(`Hizo ${d.commits} commit(s) en este trabajo.`);
  if (d.hechos.length) estado.push(`Hecho según su lista de pasos: ${d.hechos.slice(-6).map((x) => linea(x, 80)).join("; ")}.`);
  s.push({ titulo: "Estado", cuerpo: estado.length ? estado : ["(sin mensajes del modelo anterior)"] });
  if (d.planes.length) s.push({ titulo: "Plan propuesto", cuerpo: lista(d.planes.slice(-2), 2, 600) });
  if (d.preguntas.length) s.push({ titulo: "Preguntas y respuestas", cuerpo: lista(d.preguntas.slice(-5), 5, 400) });
  if (d.decisiones.length) s.push({ titulo: "Decisiones ya tomadas (no las revisites)", cuerpo: lista(d.decisiones.slice(-8), 8, 220) });
  if (d.archivos.length) s.push({ titulo: "Archivos que tocó", cuerpo: lista(d.archivos, 25, 200, "archivo(s) más") });
  if (d.verificaciones.length) s.push({ titulo: "Verificaciones que corrió", cuerpo: lista(d.verificaciones.slice(-5), 5, 160) });
  return s;
}

const render = (cabeza: string, ss: Seccion[], pedido: string): string =>
  [cabeza, ...ss.map((s) => `## ${s.titulo}\n${s.cuerpo.join("\n")}`), ...(pedido ? [`## Pedido para vos\n${pedido}`] : [])].join("\n\n");

function formatearResumen(d: Datos, o: OpcionesResumen): string {
  const tope = Math.max(TOPE_MIN, Math.floor(o.tope ?? TOPE_RESUMEN));
  const enGit = o.enGit !== false;
  const de = o.modeloAnterior ? ` (${linea(o.modeloAnterior, 60)})` : "";
  const porque = o.motivo ? `: ${linea(o.motivo, 80)}` : "";
  const bajada = o.sigueAbierto
    ? "Este es el resumen de lo hablado hasta acá. Ese chat puede seguir trabajando en esta misma carpeta: no toques nada ni sigas con lo pendiente por tu cuenta. Contestá en una frase que ya lo leíste y esperá el próximo mensaje."
    : enGit
    ? "Este es el resumen de lo que hizo hasta acá; el repositorio y la rama están como los dejó. Antes de tocar nada mirá `git status` y `git log` para confirmar el estado real, no rehagas lo que ya está hecho y seguí desde «Qué sigue»."
    : "Este es el resumen de lo que hizo hasta acá; la carpeta de trabajo está como la dejó. No rehagas lo que ya está hecho y seguí desde «Qué sigue».";
  const cabeza = `# Traspaso: seguís una conversación que ${o.sigueAbierto ? "sigue abierta en la app de Claude" : `cortó el modelo anterior${de}${porque}`}\n${bajada}`;
  const pedido = o.pedido ? corte(o.pedido.trim(), Math.floor(tope / 4)) : "";
  let k = 1;
  let txt = render(cabeza, secciones(d, k, enGit), pedido);
  for (let i = 0; i < 6 && [...txt].length > tope; i++) {
    k = Math.max(0.05, (k * tope * 0.9) / [...txt].length);
    txt = render(cabeza, secciones(d, k, enGit), pedido);
  }
  if ([...txt].length > tope) txt = `${[...txt].slice(0, tope - 24).join("").trimEnd()}\n…(resumen recortado)`;
  return txt;
}

/**
 * El texto de traspaso a partir de las líneas (strings JSON) de un transcript. Si no entra en `tope`, achica los topes de cada sección
 * y, como última salida, corta el final con una marca. Nunca devuelve más de `tope` caracteres.
 */
export function resumenTraspaso(lineas: string[], o: OpcionesResumen = {}): string {
  return formatearResumen(extraerDatos(lineas), o);
}

/**
 * El mismo resumen de traspaso a partir de mensajes ya unificados y cortados (`convUnida` / `unirConvs` + `aplicarCortes`, o `Mensaje[]`).
 * Permite abarcar conversaciones que cruzaron varios motores respetando todos los cortes.
 */
export function resumenDeMensajes(todos: readonly MensajeResumen[], o: OpcionesResumen = {}): string {
  return formatearResumen(extraerDatosDeMensajes(todos), o);
}

/** Lo mismo, leyendo el transcript con el lector incremental (`null` si no existe o está vacío). */
export async function resumenDeTranscript(ruta: string, o: OpcionesResumen = {}): Promise<string | null> {
  const t = await leerTranscript(ruta);
  if (!t || t.lineas.length === 0) return null;
  return resumenTraspaso(t.lineas, o);
}
