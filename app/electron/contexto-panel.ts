// El panel derecho de contexto en el main: junta lo que hace falta para cada canal (`contexto:desglose`, `skills:catalogo`,
// `apagados:leer` y `apagados:fijar`). Lo puro está en contexto-desglose.ts, skills-catalogo.ts y apagados.ts; acá se leen los
// transcripts, el inventario de Claude Code y el proceso del líder. Nunca lee ni devuelve credenciales (`~/.claude.json` no se toca: el
// inventario sólo saca nombres, y enmascarados).
import os from "node:os";
import path from "node:path";
import { fijarApagadoTrama, HERRAMIENTAS_PROTEGIDAS, leerApagadosTrama, TIPOS_APAGADO, type Apagados } from "./apagados.ts";
import { inventario, rutasClaude } from "./conectores-claude.ts";
import { capturarBase } from "./contexto-base.ts";
import { skillsDeSesion, vistaPrevia, type VistaPrevia } from "./contexto-previa.ts";
import { sidDeWorker, topeDeWorker, transcriptDe as transcriptPorSid, TRANSCRIPTS } from "./consumo.ts";
import { conTope, desdeClaude, desdePrefacio, desdeTranscript, medirConRespaldo, memoriaDeSesion, resumirLineas, sinDesglose, type Desglose, type Medicion, type Resumen } from "./contexto-desglose.ts";
import { partesDePrefacio, type Parte } from "./contexto-local.ts";
import { destinoLocal } from "./locales.js";
import { ventanaDeMotor } from "./ventana-motor.ts";
import { enZona, type Zona } from "./zona-remota.ts";
import { ventanaCodex } from "./cli/codex-modelos.ts";
import { resolverPa } from "./binario.ts";
import { leerResumen, type TranscriptResumido } from "./contexto-jsonl.ts";
import { errorT } from "./errores.ts";
import { log } from "./log.ts";
import { ventanaSub, type GastoSubagentes } from "./subagentes-gasto.ts";
import { carpetaDeSubagentes, crearGastos } from "./subagentes-gasto-disco.ts";
import type { Subagentes } from "./subagentes.ts";
import { aplicarApagadosLideres, claseDeLider, contextoVivo, transcriptDe as transcriptDeLider } from "./lider.ts";
import { reglasParaLinea } from "./reglas-lider.ts";
import { memoriaCompartidaGuardada, topeDeLider, orquestacionGuardada } from "./modelos-config.ts";
import { PA_STATE } from "./pa.ts";
import { buscarSkills, catalogoSkills, DIAS_USOS, usosDeHistorial, type SkillCatalogo, type UsosCatalogo } from "./skills-catalogo.ts";

const SID = /^[0-9a-f-]{36}$/;
const ID_WORKER = /^[\w.@-]{1,120}$/;
const ID_SUB = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** La última medición exacta de cada líder vivo: si al refrescar no contesta, se sigue mostrando esa (marcada) en vez de saltar a una estimada. */
const ultimaMedicion = new Map<string, Medicion>();

/**
 * El último desglose de cada líder o worker, con la firma del transcript con que se calculó (ruta, tamaño, fecha y apagados). Mientras la
 * firma no cambie, el refresco automático no vuelve a analizar el transcript ni a preguntarle al líder: el panel se queda con lo mismo.
 */
const ultimoDesglose = new Map<string, { firma: string; d: Desglose }>();
/** Dónde está el transcript de cada worker: no cambia mientras viva su sesión, así que no se vuelve a buscar en `projects/` en cada refresco. */
const rutaWorker = new Map<string, string>();
/** Un pedido por vez por líder, worker o subagente: si se cruza con otro, el segundo espera al primero. */
const enVuelo = new Map<string, Promise<Desglose>>();
const TOPE = 40;

/** Las partes del prefacio de cada líder que no es Claude: armarlas corre el hook de arranque del usuario, así que no se rehacen en cada refresco. */
const ultimoPrefacio = new Map<string, { llave: string; en: number; partes: Parte[] }>();
const VIGENCIA_PREFACIO_MS = 5 * 60_000;

const firmaDe = (ruta: string, tr: TranscriptResumido, apagados: Apagados) => `${ruta}|${tr.tam}|${tr.mtime}|${JSON.stringify(apagados)}`;

/**
 * El desglose de un líder que no es Claude (agy, Codex, dsh, OpenCode o un modelo local): el prefacio parte por parte y el resto, mensajes.
 * Lo usado sale del último pedido de su transcript (los puentes lo escriben con `usage`); sin pedidos todavía, sólo se sabe el prefacio.
 */
async function desgloseDeOtroMotor(sid: string, l: { clase: string; modelo: string; cwd: string | undefined; local: boolean }, r: Resumen, fresco: boolean, puede?: (real: string) => boolean): Promise<Desglose> {
  const local = l.local || l.clase === "ollama";
  const motor = local ? "local" : (l.clase as "gemini" | "dsh" | "opencode" | "codex" | "grok");
  const home = os.homedir();
  const cwd = l.cwd ?? home;
  const compartir = memoriaCompartidaGuardada(motor);
  // El `-c` del llama-server de un local: es su ventana de verdad y lo que topa el contexto que se le arma.
  const ctx = local ? await destinoLocal(l.modelo).then((d) => d.ctx, () => null) : null;
  const llave = `${motor}|${l.modelo}|${cwd}|${compartir}|${ctx}|${puede ? "lejos" : ""}`;
  const previo = ultimoPrefacio.get(sid);
  let partes = !fresco && previo && previo.llave === llave && Date.now() - previo.en < VIGENCIA_PREFACIO_MS ? previo.partes : null;
  if (!partes) {
    partes = await partesDePrefacio({ home, cwd, motor, modelo: l.modelo.replace(/^(?:codex|dsh|opencode):/, ""), ctx: ctx ?? undefined, compartir, pa: resolverPa(process.env, home), env: process.env, puede, orquestacion: orquestacionGuardada(), reglas: reglasParaLinea() });
    ultimoPrefacio.set(sid, { llave, en: Date.now(), partes });
    if (ultimoPrefacio.size > TOPE) ultimoPrefacio.delete(ultimoPrefacio.keys().next().value as string);
  }
  const { ultimo, compactada } = r;
  // Compactó y no hubo otro pedido: el último `usage` es de la conversación que ya no está (sin `postTokens` no se sabe; nunca el número viejo).
  const usado = compactada?.pendiente ? compactada.tokens : (ultimo?.total ?? null);
  return desdePrefacio({ tipo: "lider", id: sid, motor, modelo: l.modelo, partes, usado, ventana: ctx ?? (l.modelo.startsWith("codex:") ? ventanaCodex(l.modelo) : ventanaDeMotor(l.modelo)) });
}

/** Lo último calculado si la firma sigue igual (y no se pidió fresco): `null` si hay que volver a calcular. */
const guardado = (clave: string, firma: string | null, fresco: boolean): Desglose | null => {
  const previo = ultimoDesglose.get(clave);
  return !fresco && firma && previo?.firma === firma ? previo.d : null;
};

/** Guarda `d` con su firma (si la hay) y lo devuelve. */
function recordar(clave: string, firma: string | null, d: Desglose): Desglose {
  if (firma) {
    ultimoDesglose.delete(clave);
    ultimoDesglose.set(clave, { firma, d });
    if (ultimoDesglose.size > TOPE) ultimoDesglose.delete(ultimoDesglose.keys().next().value as string);
  }
  return d;
}

const gastos = crearGastos();

/** Los subagentes de una sesión de Claude (`{ lider: sid }`) con lo que gastó cada uno. `vivos`: los que sigue el main (con su estado al día). */
export async function gastoSubagentes(x: unknown, vivos?: { leer(): Promise<Subagentes> }): Promise<GastoSubagentes> {
  const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
  const sid = typeof o.lider === "string" ? o.lider : "";
  if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid.slice(0, 80) });
  const l = await claseDeLider(sid);
  const t = await transcriptDeLider(sid, l?.cwd).catch(() => null);
  if (!t) return { version: 1, sid, subagentes: [], total: { entrada: 0, cacheCreado: 0, cacheLeido: 0, salida: 0, total: 0 } };
  const base = (await vivos?.leer().catch(() => ({}) as Subagentes))?.[sid];
  const g = await gastos.listar(carpetaDeSubagentes(t), sid, base);
  // Una sesión sin proceso no sigue a nadie: lo que parece "corriendo" en su carpeta quedó a medias, no corre.
  return base ? g : { ...g, subagentes: g.subagentes.map((s) => (s.estado === "corriendo" ? { ...s, estado: "parado" as const } : s)) };
}



// El tope de ese líder hoy (el de su modelo en modelos.json): vale para Claude, Gemini y ChatGPT (Codex); un local o de Ollama no lo lleva.
async function conTopeDeLider(d: Desglose, sid: string): Promise<Desglose> {
  const l = await claseDeLider(sid);
  if (!l || (l.clase !== "claude" && l.clase !== "gemini" && l.clase !== "codex") || l.local || l.modelo.toLowerCase().startsWith("ollama:")) return d;
  return conTope(d, topeDeLider(l.modelo));
}

// El tope con que `pa` lanzó a ese worker (`--autocompact`): el panel lo lee igual que el anillo (CTX-43).
async function conTopeDeWorker(d: Desglose, id: string): Promise<Desglose> {
  return d.fuente === "sin-desglose" || !ID_WORKER.test(id) ? d : conTope(d, await topeDeWorker(PA_STATE, id));
}

/**
 * El desglose de un líder (`{ lider: sid }`), un worker (`{ worker: id }`) o un subagente (`{ subagente: { lider: sid, id } }`).
 * Líder de Claude vivo: su `/context` (exacto). Si no: su transcript (estimado). `fresco` salta lo guardado.
 */
export async function desgloseContexto(x: unknown, zona?: Zona): Promise<Desglose> {
  const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
  const sub = o.subagente && typeof o.subagente === "object" ? (o.subagente as Record<string, unknown>) : null;
  let clave = typeof o.lider === "string" ? `lider:${o.lider}`
    : sub ? `subagente:${typeof sub.lider === "string" ? sub.lider : ""}:${typeof sub.id === "string" ? sub.id : ""}`
    : typeof o.worker === "string" ? `worker:${o.worker}` : null;
  if (!clave) throw errorT("main.apagadoRaro", { v: "?" });
  // Lo medido para quien pide desde lejos se guarda aparte: sus `@archivo` pueden ser menos.
  if (zona) clave += "\0lejos";
  const en = enVuelo.get(clave);
  if (en) return en;
  const pedido = calcularDesglose(o, clave, o.fresco === true, zona)
    .then((d) => (typeof o.lider === "string" ? conTopeDeLider(d, o.lider) : typeof o.worker === "string" ? conTopeDeWorker(d, o.worker) : d))
    .finally(() => enVuelo.delete(clave));
  enVuelo.set(clave, pedido);
  return pedido;
}

async function calcularDesglose(o: Record<string, unknown>, clave: string, fresco: boolean, zona?: Zona): Promise<Desglose> {
  const puede = zona && ((real: string) => enZona(real, zona));
  const apagados = leerApagadosTrama();
  const claudeDir = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), ".claude");
  if (typeof o.lider === "string") {
    const sid = o.lider;
    if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid.slice(0, 80) });
    const l = await claseDeLider(sid);
    const motor = l ? (l.local ? "local" : l.clase) : "claude";
    const t = await transcriptDeLider(sid, l?.cwd).catch(() => null);
    const tr = await leerResumen(t).catch(() => null);
    const r = tr?.resumen ?? resumirLineas([]);
    const firma = tr && t ? firmaDe(t, tr, apagados) : null;
    const previo = guardado(clave, firma, fresco);
    if (previo) return previo;
    // Un líder que no es Claude (agy, Codex, dsh, OpenCode, local, Ollama): no tiene `/context`; se mide lo que Trama le manda al arrancar.
    if (l && (l.clase !== "claude" || l.local)) return recordar(clave, firma, await desgloseDeOtroMotor(sid, l, r, fresco, puede));
    const vivo = l && !l.local ? await medirConRespaldo(ultimaMedicion, sid, () => contextoVivo(sid), Date.now, r.compactada?.en ?? null) : null;
    if (vivo?.viejo) log.escribir("info", "contexto", `el líder ${sid} no contestó get_context_usage: queda la medición de ${new Date(vivo.en).toISOString()}`);
    // Lo que no es medición nueva no se guarda con la firma: el próximo refresco le vuelve a preguntar aunque el transcript no haya cambiado.
    if (vivo) return recordar(clave, vivo.viejo ? null : firma, desdeClaude(vivo.resp, { id: sid, usos: r.usos, info: r.info, medidoEn: vivo.en, desactualizado: vivo.viejo }));
    if (!r.lineas) return sinDesglose({ tipo: "lider", id: sid, motor, modelo: l?.modelo, motivo: "sin-transcript" });
    const cwd = r.cwd ?? l?.cwd ?? os.homedir();
    const memoria = await memoriaDeSesion({ cwd, claudeDir, excludes: apagados.memoria }, undefined, puede);
    const skills = l?.local ? [] : await skillsDeSesion(cwd, apagados);
    return recordar(clave, firma, desdeTranscript(r, { tipo: "lider", id: sid, motor, memoria, skills, excludes: apagados.memoria }));
  }
  if (o.subagente && typeof o.subagente === "object") {
    const q = o.subagente as Record<string, unknown>;
    const sid = typeof q.lider === "string" ? q.lider : "";
    const id = typeof q.id === "string" ? q.id : "";
    if (!SID.test(sid)) throw errorT("main.sesionRara", { v: sid.slice(0, 80) });
    if (!ID_SUB.test(id)) throw errorT("main.apagadoRaro", { v: id.slice(0, 80) });
    const l = await claseDeLider(sid);
    const t = await transcriptDeLider(sid, l?.cwd).catch(() => null);
    // Un subagente es de Claude Code aunque el líder haya cambiado de motor: su transcript manda.
    const r = t ? (await leerResumen(path.join(carpetaDeSubagentes(t), `agent-${id}.jsonl`), { lado: true }).catch(() => null))?.resumen : undefined;
    if (!r?.lineas) return sinDesglose({ tipo: "subagente", id, motor: "claude", motivo: "sin-transcript" });
    // Sólo lectura: lo que cargó es lo que dice su transcript (el prompt, las herramientas, las instrucciones que le llegaron); nada se inventa de archivos ni se apaga desde acá.
    const d = desdeTranscript(r, { tipo: "subagente", id, motor: "claude", memoria: [], skills: [], excludes: apagados.memoria });
    return d.ventana === null || d.ventanaEstimada ? { ...d, ventana: ventanaSub(d.modelo), ventanaEstimada: true } : d;
  }
  if (typeof o.worker === "string") {
    const id = o.worker;
    if (!ID_WORKER.test(id)) throw errorT("main.apagadoRaro", { v: id.slice(0, 80) });
    const sid = await sidDeWorker(PA_STATE, id);
    const t = sid ? await rutaDeWorker(sid) : null;
    const tr = await leerResumen(t).catch(() => null);
    if (sid && t && !tr) rutaWorker.delete(sid);
    const r = tr?.resumen;
    const firma = tr && t ? firmaDe(t, tr, apagados) : null;
    const previo = guardado(clave, firma, fresco);
    if (previo) return previo;
    // Sin transcript de Claude: un worker de otro motor (agy, dsh, OpenCode) o uno que todavía no arrancó.
    if (!r?.lineas) return sinDesglose({ tipo: "worker", id, motor: sid ? "claude" : "otro", motivo: sid ? "sin-transcript" : "motor-sin-desglose" });
    const cwd = r.cwd ?? os.homedir();
    // `pa` le saca al worker el CLAUDE.md del home (`claudeMdExcludes` de su --settings), además de lo que apagó Trama.
    const memoria = await memoriaDeSesion({ cwd, claudeDir, excludes: [path.join(os.homedir(), "CLAUDE.md"), ...apagados.memoria] }, undefined, puede);
    const skills = await skillsDeSesion(cwd, apagados);
    return recordar(clave, firma, desdeTranscript(r, { tipo: "worker", id, motor: "claude", memoria, skills, excludes: [path.join(os.homedir(), "CLAUDE.md"), ...apagados.memoria] }));
  }
  throw errorT("main.apagadoRaro", { v: "?" });
}

/** Qué cargaría un líder o worker nuevo (`{ tipo, proyecto?, modelo? }`), sin lanzar nada. */
export const previaContexto = (x: unknown, zona?: Zona): Promise<VistaPrevia> => vistaPrevia(x, zona && { puede: (real) => enZona(real, zona) });

/** Captura el prompt base de la versión instalada de `claude` (una vez por versión; ver contexto-base.ts) y devuelve sólo de cuál fue. */
export async function capturarBaseContexto(x: unknown): Promise<{ version: string; capturadoEn: number }> {
  const forzar = !!x && typeof x === "object" && (x as Record<string, unknown>).forzar === true;
  const b = await capturarBase({}, forzar);
  return { version: b.version, capturadoEn: b.capturadoEn };
}

async function rutaDeWorker(sid: string): Promise<string | null> {
  const en = rutaWorker.get(sid);
  if (en) return en;
  const t = await transcriptPorSid(TRANSCRIPTS, sid);
  if (t) rutaWorker.set(sid, t);
  return t;
}

export type Catalogo = { version: 1; skills: SkillCatalogo[]; total: number; exactos: boolean; usos: UsosCatalogo | null };

const ESPERA_USOS_MS = 5000;

/** El catálogo de skills, filtrado por `q`. Con `sid` de un líder de Claude vivo, los tokens de cada skill son los que dice él. */
export async function catalogoContexto(x: unknown, historial?: { ultimos(dias: unknown, rol: unknown): Promise<unknown> }): Promise<Catalogo> {
  const o = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
  const exactos = new Map<string, number>();
  if (typeof o.sid === "string" && SID.test(o.sid)) {
    const r = (await medirConRespaldo(ultimaMedicion, o.sid, () => contextoVivo(o.sid as string)).then((m) => m?.resp ?? null)) as { skills?: { skillFrontmatter?: { name?: unknown; tokens?: unknown }[] } } | null;
    for (const s of r?.skills?.skillFrontmatter ?? []) if (typeof s.name === "string" && typeof s.tokens === "number") exactos.set(s.name, s.tokens);
  }
  const todas = catalogoSkills(await inventario(rutasClaude()), leerApagadosTrama(), exactos);
  // El historial se pone al día antes de contestar (la primera vez, con muchos transcripts, tarda): si no está a tiempo, el catálogo sale
  // sin usos (`null`: no se sabe, nunca "no se usó") y la próxima vez ya está.
  const espera = new Promise<null>((ok) => setTimeout(() => ok(null), ESPERA_USOS_MS).unref());
  const usos = historial ? usosDeHistorial(await Promise.race([historial.ultimos(DIAS_USOS, undefined).catch(() => null), espera]), todas) : null;
  return { version: 1, skills: buscarSkills(todas, o.q), total: todas.length, exactos: exactos.size > 0, usos };
}

export type VistaApagados = {
  version: 1;
  apagados: Apagados;
  tipos: readonly string[];
  /** Herramientas que no se dejan apagar. */
  protegidas: readonly string[];
  /** En qué motores se aplica: sólo Claude (workers y líderes); los otros no cargan skills ni memoria de Claude Code. */
  motores: { claude: true; gemini: false; dsh: false; opencode: false; ollama: false; local: false };
};

const vista = (a: Apagados): VistaApagados => ({
  version: 1,
  apagados: a,
  tipos: TIPOS_APAGADO,
  protegidas: HERRAMIENTAS_PROTEGIDAS,
  motores: { claude: true, gemini: false, dsh: false, opencode: false, ollama: false, local: false },
});

export const leerApagadosPanel = (): VistaApagados => vista(leerApagadosTrama());

/**
 * Apaga o prende una cosa para todo Trama. Los workers que se lancen desde ya lo toman (va en su `--settings`); los líderes de Claude se
 * relanzan sin perder la conversación (`aplicarApagadosLideres`): `aviso: "proximo-mensaje"` para que la vista lo diga.
 */
export async function fijarApagadoPanel(tipo: unknown, nombre: unknown, apagado: unknown): Promise<VistaApagados & { lideres: { reiniciados: number; pendientes: number }; aviso: "proximo-mensaje" }> {
  const antes = JSON.stringify(leerApagadosTrama());
  const a = fijarApagadoTrama(tipo, nombre, apagado);
  // Si ya estaba así, no se relanza a nadie.
  const lideres = JSON.stringify(a) === antes ? { reiniciados: 0, pendientes: 0 } : await aplicarApagadosLideres();
  return { ...vista(a), lideres, aviso: "proximo-mensaje" };
}
