// Falta de cupo con reparto (lo que orquesta.ts dejaba en noPortado): esperar cupo con sin_cupo=esperar (el hijo de --async hace cola
// sin puesto) y relanzar, en la misma corrida y el mismo id, con el candidato que reparto ofrece cuando el Claude oficial dice límite
// (sin_cupo=otro, hasta 3 veces). Port del bloque `reparto_esperar` y del `while (( reintentos_cupo < 3 ))` de motor/bin/pa.
// Si el candidato es de agy, codex o dsh, la corrida cambia de motor (`pasarAOtroMotor`, el `cambiar_de_modelo` del bash) y el
// `ejecutar` de orquesta.ts la lanza con ése; antes pasa por el mismo chequeo del motor que el primer candidato.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { claudeActual } from "../../claude-actual.ts";
import { correr } from "../base/proc.ts";
import { git } from "../base/git.ts";
import { esEjecutable } from "../base/buscar.ts";
import { entornoCmd } from "../../binario.ts";
import { avisarFalta, heredaCuentaClaude, type Pa } from "./entorno.ts";
import { avisoPagoSalteado, pagoSinElegir } from "./pago.ts";
import { guardarLoHecho, notaDeLoHecho } from "./continuar.ts";
import { esLimiteDeClaude, vuelveDeClaude } from "../../limite-claude.ts";
import { leerEspera, MAX_RETOMAS, ponerEspera, retomaSolo } from "./espera-cupo.ts";
import { archivoLimite, archivoLimiteFamilia, conLugar, familiaCortada, fraseDeVentana, leerUsoClaude, ventanaDeTexto, volvioAntes, type VentanaCorte } from "../../cupo-volvio.ts";
import { codexResetDicho, codexSinCupo } from "./cupo-codex.ts";
import { errorDeGrok, grokAgotadoHasta, grokSinCupo } from "./cupo-grok.ts";
import { horaVuelve, textoLlena } from "../cupo-ventana.ts";
import { esNvidia, esOpencode, horasEnfriar } from "./motores/modelos.ts";
import { carpetaProyectos, colaDe, contratoClaude, dshSinCupo, escapar, escribirRunning, hiloPoner, limiteDe, type Corrida, type Ganchos, type Lanzamiento } from "./lanzar.ts";
import { Modelos, esCodex, esDsh, esGemini, esGrok, esLocal } from "./modelos.ts";
import { textoDe } from "./motores/chequeo.ts";
import { cuentaProveedor, frenoDeModelo, modeloFlojo, proveedorDe, sinCupoHasta, type DepsPolitica, type Llamada, type Motores } from "./politica.ts";
import type { Admision } from "./puestos.ts";
import { cuentasProceso, prefijoDe, repartoProceso, topeReparto, type Reparto } from "./programas.ts";
import { localesDe, motoresDe } from "./otros-motores.ts";
import { desenlazarCaches } from "./worktrees.ts";
import { leerSalida, epochReset, textoResultado } from "./resultado-lanzar.ts";
import { cierreDeModelo, cierresVigentes, textoSinCupo } from "../cierre-cupo-lectura.ts";

const dormirMs = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const num = (s: string | undefined, def: number) => (s !== undefined && s !== "" && Number.isFinite(Number(s)) ? Number(s) : def);

/** El comando de reparto (`$REPARTO`) con su prefijo, o null si no se puede ejecutar. */
function comandoReparto(pa: Pa): string[] | null {
  const ruta = pa.env.PA_REPARTO && pa.env.PA_REPARTO !== "0" ? pa.env.PA_REPARTO : path.join(pa.bin, "reparto");
  const prefijo = prefijoDe(pa, "reparto", pa.env.PA_REPARTO, ruta);
  if (esEjecutable(prefijo[prefijo.length - 1]!, pa.plat)) return prefijo;
  avisarFalta(pa, "reparto", prefijo[prefijo.length - 1]!);
  return null;
}

/** `reparto <args>` con REPARTO_STATE y PA_STATE; `tope` = el `timeout ${PA_REPARTO_TIMEOUT_S:-15}`. Nunca tira: una falla vuelve como código. */
async function reparto(pa: Pa, args: string[], tope: boolean, extra: Record<string, string> = {}): Promise<{ rc: number; salida: string }> {
  const prefijo = comandoReparto(pa);
  if (!prefijo) return { rc: 127, salida: "" };
  const env = { ...pa.env, REPARTO_STATE: pa.env.REPARTO_STATE || path.join(pa.state, "reparto"), PA_STATE: pa.state, ...extra };
  const r = await correr(prefijo[0]!, [...prefijo.slice(1), ...args], {
    env: entornoCmd(prefijo, env),
    timeoutMs: tope ? Number(topeReparto(pa.env)) * 1000 : undefined,
    input: "",
  });
  return { rc: r.codigo, salida: r.salida.replace(/\n+$/, "") };
}

type Candidato = { modelo: string; effort: string; motivo: string; cuenta: string; todoLleno: boolean };
/** Lo que contestó `reparto --tipo T --json` ("" si no contestó). */
function candidatoDe(salida: string): Candidato {
  let j: Record<string, unknown> = {};
  try {
    const x = JSON.parse(salida) as unknown;
    if (x && typeof x === "object" && !Array.isArray(x)) j = x as Record<string, unknown>;
  } catch {
    /* sin JSON: sin candidato */
  }
  const t = (x: unknown) => (x === null || x === undefined || x === false ? "" : typeof x === "string" ? x : JSON.stringify(x));
  return { modelo: t(j.modelo), effort: t(j.effort), motivo: t(j.motivo).replace(/[\r\n\t|]+/g, " "), cuenta: t(j.cuenta), todoLleno: j.todo_lleno === true };
}

/**
 * Pasa la llamada (todavía sin lanzar) al candidato que reparto ofrece tras la espera: modelo, motor, effort, cuenta y su entorno, con los
 * mismos candados que el relanzamiento por cupo (no cambia de cuenta dentro del mismo proveedor, y un otro motor pasa el chequeo de
 * privacidad, programa y sesión). "" = quedó aplicado (o ya era el mismo modelo); si no, el motivo de por qué no se puede usar.
 */
async function aplicarCandidato(pa: Pa, l: Llamada, c: Candidato, motores: Partial<Motores>): Promise<string> {
  if (c.modelo.toLowerCase() === l.modelo.toLowerCase()) return "";
  const mRep = c.modelo;
  if (esLocal(mRep) || !/^(claude-|gemini-|agy:|codex:|grok:|dsh:|opencode:)/i.test(mRep)) return "no es un modelo que pa sepa lanzar";
  const pago = frenoDePago(pa, l, mRep);
  if (pago) return pago;
  const pAnt = proveedorDe(l.modelo);
  const pRep = proveedorDe(mRep);
  const cRep = c.cuenta && cuentaProveedor(c.cuenta, pa) === pRep ? c.cuenta : pRep;
  if (pAnt && pRep === pAnt && cRep !== (l.cuentaUsada || pAnt)) return "es de otra cuenta del mismo proveedor (esa elección es de la persona)";
  const otroMotor = esGemini(mRep) || esCodex(mRep) || esGrok(mRep) || esDsh(mRep);
  const cuenta = esDsh(mRep) ? { cuenta: "", env: { poner: {}, quitar: [] } } : await prepararCuenta(pa, cRep, pRep);
  if (!cuenta) return `no hay una cuenta de ${pRep} para correrlo`;
  if (otroMotor) {
    const chequeo = esCodex(mRep) ? motores.chequearCodex : esGrok(mRep) ? motores.chequearGrok : esDsh(mRep) ? motores.chequearDsh : motores.chequearGemini;
    const motivo = textoDe((await chequeo?.(mRep, { ...l, modeloPedido: "", cuentaEnv: cuentaEnvArgs(cuenta.env) })) ?? "");
    if (motivo) return motivo;
  }
  l.modelo = esGemini(mRep) ? mRep.toLowerCase() : mRep;
  l.motor = !otroMotor ? "claude" : esDsh(mRep) ? "dsh" : esCodex(mRep) ? "codex" : esGrok(mRep) ? "grok" : "agy";
  l.esfuerzo = otroMotor ? "" : c.effort;
  l.efVacio = otroMotor ? "-" : "";
  l.ocEffort = "";
  l.cuentaUsada = cuenta.cuenta;
  l.cuentaEnv = cuentaEnvArgs(cuenta.env);
  l.flojo = (await modeloFlojo(pa, { reparto: repartoProceso(pa) } as DepsPolitica, mRep)) !== null;
  return "";
}

/** Un candidato que se paga aparte y nadie eligió para esta tarea no corre: el motivo, o "". */
const frenoDePago = (pa: Pa, l: Llamada, modelo: string): string =>
  pagoSinElegir(modelo, { env: pa.env, modelos: new Modelos(pa.env, pa.io, pa.home, pa.plat), tipo: l.tipo || l.repartoTipoRelanzable, leer: l.leer, okDueno: l.okDueno, aprobados: l.pagoOk })
    ? "se paga aparte del plan y nadie lo eligió para esta tarea"
    : "";

/** Todo lo que no es Claude, con la sintaxis de `excluir` (REPARTO_NO_DISPONIBLE). */
const SOLO_CLAUDE = "dsh:*,ollama:*,agy:*,codex:*,grok:*,gemini-*,opencode:*";

/**
 * El Claude que reparto habría elegido sin Qwen 4, o por qué no se puede usar (string). Sólo para un Qwen 4 que eligió reparto: con -m,
 * pa no lo pasa a Claude por su cuenta. Si reparto no contesta un Claude, va el equivalente de siempre (sonnet, high).
 */
async function claudeSinQwen4(pa: Pa, l: Llamada): Promise<Candidato | string> {
  const tipo = l.repartoTipoRelanzable;
  if (!tipo) return "Qwen 4 se pidió con -m";
  const noDisponible = [pa.env.REPARTO_NO_DISPONIBLE, SOLO_CLAUDE].filter(Boolean).join(",");
  const r = await reparto(pa, ["--tipo", tipo, "--json", ...(l.cuenta ? ["--cuenta", l.cuenta] : [])], true, { REPARTO_NO_DISPONIBLE: noDisponible });
  let c = candidatoDe(r.rc === 0 ? r.salida : "");
  if (!c.modelo.startsWith("claude-")) c = { modelo: claudeActual("sonnet", pa.env, pa.home), effort: "high", motivo: "reparto no ofreció otro", cuenta: "", todoLleno: false };
  if (c.todoLleno && l.politica.sinCupo !== "otro") return `no hay cupo en Claude y modelos.json dice sin_cupo=${l.politica.sinCupo}`;
  const cierre = cierreDeModelo(cierresVigentes(pa.state), c.modelo, c.cuenta || null);
  return cierre ? textoSinCupo(cierre) : c;
}

/** Qwen 4 elegido por reparto y la GPU ocupada, ANTES de admitir: la llamada pasa a Claude. "" = quedó cambiada; si no, por qué no. */
export async function qwen4AClaude(pa: Pa, l: Llamada): Promise<string> {
  const c = await claudeSinQwen4(pa, l);
  return typeof c === "string" ? c : aplicarCandidato(pa, l, c, {});
}

/** Qwen 4 no levantó ya admitido: la corrida sigue, una sola vez y en el mismo puesto, con Claude. null = no es este caso. */
async function relanzarPorQwen4(pa: Pa, l: Llamada, lz: Lanzamiento): Promise<boolean | null> {
  const motivo = lz.qwen4Caido;
  if (!motivo) return null;
  lz.qwen4Caido = "";
  if (lz.qwen4Relanzado) return false;
  const no = (porque: string) => {
    pa.io.err(`pa: Qwen 4 no levantó (${motivo}) y no lo paso a Claude: ${porque}.\n`);
    return false;
  };
  const c = await claudeSinQwen4(pa, l);
  if (typeof c === "string") return no(c);
  const cuenta = await prepararCuenta(pa, c.cuenta && cuentaProveedor(c.cuenta, pa) === "claude" ? c.cuenta : "claude", "claude");
  if (!cuenta) return no("no hay una cuenta de claude para correrlo");
  pa.io.err(`pa: Qwen 4 no levantó (${motivo}): relanzo con ${c.modelo}${c.effort ? ` effort ${c.effort}` : ""}: ${c.motivo}\n`);
  lz.qwen4Relanzado = true;
  await pasarAClaude(pa, lz, c.modelo, c.effort, cuenta);
  return true;
}

/**
 * sin_cupo=esperar con todo lleno (sólo el hijo de --async llega acá): cola SIN puesto ni lugar del tope, preguntándole a reparto cada
 * PA_GEMINI_ESPERA_S (300 s) hasta que haya un candidato con cupo que se pueda USAR (`aplicarCandidato`); a los PA_GEMINI_ESPERA_MAX_MIN
 * (720) sale 96. Devuelve el código si hay que cortar (96), o null y la llamada ya con el modelo, el motor y la cuenta con que corre.
 */
export async function esperarCupo(pa: Pa, l: Llamada, adm: Pick<Admision, "escribirCola" | "reiniciarCola">, dir: string, ts: string, motores: Partial<Motores> = motoresDe(pa)): Promise<number | null> {
  const tipo = l.repartoTipoRelanzable;
  if (!l.repartoEsperar || !tipo || !comandoReparto(pa)) return null;
  const { io } = pa;
  const tope = num(pa.env.PA_GEMINI_ESPERA_MAX_MIN, 720) * 60_000;
  const cola = path.join(dir, `${ts}.cola`);
  const ini = Date.now();
  for (;;) {
    const r = await reparto(pa, ["--tipo", tipo, "--json"], true);
    const c = r.rc === 0 ? candidatoDe(r.salida) : candidatoDe("");
    if (c.modelo && !c.todoLleno) {
      const mAnt = l.modelo;
      const motivo = await aplicarCandidato(pa, l, c, motores);
      if (!motivo) {
        rmSync(cola, { force: true });
        if (c.modelo.toLowerCase() !== mAnt.toLowerCase()) io.err(`pa: volvió el cupo: corro con ${l.modelo}${l.esfuerzo ? ` effort ${l.esfuerzo}` : ""} (reparto).\n`);
        return null;
      }
      io.err(`pa: reparto ofrece ${c.modelo} pero no puede correr (${motivo}); sigo esperando cupo.\n`);
    }
    if (Date.now() - ini >= tope) {
      rmSync(cola, { force: true });
      io.err(`pa: sigue sin haber cupo para ${tipo} y modelos.json dice sin_cupo=esperar: dejo de esperar.\n`);
      return 96;
    }
    adm.reiniciarCola();
    adm.escribirCola(`sin cupo: todo lleno para ${tipo}; espera cupo (sin_cupo=esperar)`);
    await dormirMs(num(pa.env.PA_GEMINI_ESPERA_S, 300) * 1000);
  }
}

export type Reloj = { ahora: () => number; dormir: (ms: number) => Promise<void> };
const RELOJ: Reloj = { ahora: () => Date.now(), dormir: dormirMs };

/**
 * La ventana que frenaba vuelve pronto (5 h llena, o la semanal de un -m claude-*; cupo-ventana.ts) y el padre de --async dejó la corrida
 * en cola (`PA_ESPERA_HASTA`): cola SIN puesto ni lugar del tope hasta el reinicio más PA_ESPERA_MARGEN_S (60 s, que el contador se ponga
 * en cero), mirando cada PA_ESPERA_PASO_S (60). Después sigue con el mismo modelo y effort: la ventana de 5 h no cambia el modelo.
 * Si espera porque la tarea no entra en lo que queda (`esperaTipo`), lo que falta puede ser la reserva de otros workers, que se suelta cuando
 * terminan: en cada vuelta se vuelve a preguntar como en la admisión (`--entra` y, si entra, que la tabla no lo dé sin cupo). Con lugar
 * sale ya; si no, la cola muestra el motivo nuevo. Sin respuesta de reparto vale lo último que se supo.
 * Devuelve true si esperó.
 */
export async function esperarReinicio(pa: Pa, l: Llamada, adm: Pick<Admision, "escribirCola" | "reiniciarCola">, dir: string, ts: string, reloj: Reloj = RELOJ, rep: Pick<Reparto, "entra" | "tabla"> = repartoProceso(pa)): Promise<boolean> {
  const t = Date.parse(l.esperaHasta);
  if (!l.esperaHasta || !Number.isFinite(t)) return false;
  const hasta = t + num(pa.env.PA_ESPERA_MARGEN_S, 60) * 1000;
  const paso = Math.max(0, num(pa.env.PA_ESPERA_PASO_S, 60)) * 1000;
  let motivo = l.esperaMotivo || "la ventana de cupo está llena";
  const cola = path.join(dir, `${ts}.cola`);
  let espero = false;
  let hayLugar = false;
  const desde = Math.floor(reloj.ahora() / 1000);
  const deClaude = l.modelo.toLowerCase().startsWith("claude-");
  while (reloj.ahora() < hasta) {
    espero = true;
    mkdirSync(dir, { recursive: true });
    adm.reiniciarCola();
    adm.escribirCola(`${motivo}, queda en cola`);
    await reloj.dormir(Math.min(hasta - reloj.ahora(), paso || hasta - reloj.ahora()));
    if (reloj.ahora() >= hasta) continue;
    if (!l.esperaTipo) {
      // La ventana de Claude puede volver antes (un reset de límite): recién con una lectura nueva que lo diga se le vuelve a preguntar a reparto.
      if (!deClaude || !volvioAntes(leerUsoClaude(pa.state, l.cuentaUsada, pa.env, pa.home), { desde, modelo: l.modelo }, Math.floor(reloj.ahora() / 1000))) continue;
      const tabla = await rep.tabla().catch(() => "");
      hayLugar = !!tabla && sinCupoHasta(tabla, l.modelo) === null;
      if (hayLugar) break;
      continue;
    }
    const e = (await rep.entra?.(l.modelo, { tipo: l.esperaTipo, cuenta: l.cuenta || undefined }).catch(() => null)) ?? null;
    if (!e) continue;
    if (!e.entra) {
      motivo = `${l.modelo}: ${e.texto}`;
      continue;
    }
    const tabla = await rep.tabla().catch(() => "");
    if (!tabla) continue;
    if (sinCupoHasta(tabla, l.modelo) === null) {
      hayLugar = true;
      break;
    }
    const f = frenoDeModelo(tabla, l.modelo);
    motivo = `${l.modelo}: ${f ? textoLlena(f.ventana, f.vuelve, new Date(reloj.ahora())) : "sin cupo"}`;
  }
  if (espero) {
    rmSync(cola, { force: true });
    pa.io.err(`pa: ${hayLugar ? "ya hay lugar en el cupo" : "volvió la ventana"} (${motivo}): corro con ${l.modelo}${l.esfuerzo ? ` effort ${l.esfuerzo}` : ""}.\n`);
  }
  return espero;
}

/** `cuenta_preparar` sin tocar nada: la cuenta y su entorno (`env -u A K=V`), o null si no va con ese proveedor. */
async function prepararCuenta(pa: Pa, id: string, prov: string): Promise<{ cuenta: string; env: NonNullable<Corrida["cuentaEnv"]> } | null> {
  const vacio = { poner: {}, quitar: [] };
  // La de siempre no hereda la carpeta de la cuenta agregada con que corra el que llama.
  if (["claude", "google", "chatgpt", "grok", "opencode"].includes(id)) return id === prov ? { cuenta: id, env: id === "claude" && heredaCuentaClaude(pa) ? { poner: {}, quitar: ["CLAUDE_CONFIG_DIR"] } : vacio } : null;
  const r = await cuentasProceso(pa).env(id);
  if (r.rc !== 0) return null;
  let j: { proveedor?: unknown; sacar?: unknown; poner?: unknown } = {};
  try {
    j = JSON.parse(r.salida);
  } catch {
    j = {};
  }
  if (j.proveedor !== prov) return null;
  const quitar = (Array.isArray(j.sacar) ? j.sacar : []).map(String);
  const poner: Record<string, string> = {};
  if (j.poner && typeof j.poner === "object") for (const [k, v] of Object.entries(j.poner)) poner[k] = typeof v === "string" ? v : JSON.stringify(v);
  return { cuenta: id, env: { poner, quitar } };
}

/** `claude_sin_cupo`: el texto del result habla de un límite de uso. */
export const claudeSinCupo = (texto: string, salida?: unknown) => esLimiteDeClaude(texto, salida) || /rate.?limit|(^|[^0-9])429([^0-9]|$)/i.test(texto);

/** `agy_modelo_invalido`: agy no conoce el modelo (el catálogo depende de la cuenta, la región y la versión). */
export const agyModeloInvalido = (texto: string) => /invalid model selection|model .* is not recognized/i.test(texto);

/** `agy_sin_cupo`: agy contesta RESOURCE_EXHAUSTED / "Individual quota reached" (o un 429) cuando el grupo se quedó sin cupo. */
export const agySinCupo = (texto: string) => /RESOURCE_EXHAUSTED|Individual quota reached|(^|[^0-9])429([^0-9]|$)/i.test(texto);

/** Cuándo vuelve el cupo según agy ("Resets in 149h", "resets after 6d 5h 3m"): epoch en segundos, o null si el texto no lo dice. */
export function agyResetHasta(texto: string, ahoraS: number): number | null {
  const m = /resets?\s+(?:in|after)\s+((?:\d+\s*[dhm]\s*)+)/i.exec(texto);
  if (!m) return null;
  let s = 0;
  for (const x of m[1]!.matchAll(/(\d+)\s*([dhm])/gi)) s += Number(x[1]) * { d: 86400, h: 3600, m: 60 }[x[2]!.toLowerCase() as "d" | "h" | "m"];
  return s > 0 ? ahoraS + s : null;
}

/** `sin_trabajo_hecho`: el worktree está limpio y no hay commits sobre la base. */
async function sinTrabajoHecho(pa: Pa, c: Corrida): Promise<boolean> {
  const s = await git(["-C", c.rutaTrabajo, "status", "--porcelain"], { env: pa.env });
  if (s.codigo !== 0 || s.salida.replace(/\n+$/, "") !== "") return false;
  const n = await git(["-C", c.rutaTrabajo, "rev-list", "--count", `${c.base || "HEAD"}..HEAD`], { env: pa.env });
  return (n.codigo === 0 ? n.salida.replace(/\n+$/, "") : "1") === "0";
}

/**
 * El `elif agy_modelo_invalido` del `while` de motor/bin/pa: agy rechazó el modelo (no existe en esta cuenta). No es el cupo del grupo: se vuelve a
 * pedir la lista a agy (`reparto --agy-modelos --refrescar`), ese modelo queda enfriado PA_ENFRIAR_AGY_H horas (24) y, si lo había elegido reparto
 * y no se hizo trabajo, se relanza con el siguiente candidato de agy (el mismo motor y la misma cuenta). null = no es este caso.
 */
async function relanzarPorModeloAgy(pa: Pa, l: Llamada, lz: Lanzamiento): Promise<boolean | null> {
  const c = lz.c;
  if (c.motor !== "agy") return null;
  let err = "";
  try {
    err = readFileSync(lz.err, "utf8");
  } catch {
    /* sin stderr */
  }
  if (!agyModeloInvalido(`${err}\n${textoResultado(leerSalida(lz.out))}`)) return null;
  const { io } = pa;
  const mAnt = c.modelo;
  const quien = `agy no reconoce ${mAnt}`;
  const cuentaAgy = c.cuenta && !["claude", "google", "chatgpt", "grok"].includes(c.cuenta) ? ["--cuenta", c.cuenta] : [];
  const tipo = l.repartoTipoRelanzable;
  const avisoOfrece = async () => {
    const r = await reparto(pa, ["--agy-modelos", "--refrescar", ...cuentaAgy], true);
    const ofrecidos = r.rc === 0 ? r.salida.split("\n").filter((x) => x !== "").join(" ") : "";
    io.err(`pa: agy no reconoce el modelo '${mAnt}' en esta cuenta${ofrecidos ? `; ofrece: ${ofrecidos}` : ""}. Usá uno de ésos con -m, o sin -m para que reparto elija.\n`);
    return false;
  };
  if (!tipo || !comandoReparto(pa) || !(await sinTrabajoHecho(pa, c))) return avisoOfrece();
  await reparto(pa, ["--agy-modelos", "--refrescar", ...cuentaAgy], true);
  await reparto(pa, ["--enfriar", mAnt, "--horas", pa.env.PA_ENFRIAR_AGY_H || "24"], true);
  const pAnt = proveedorDe(mAnt);
  const r = await reparto(pa, ["--tipo", tipo, ...(pAnt ? ["--mismo-proveedor", pAnt] : []), "--json"], true);
  const cand = r.rc === 0 ? candidatoDe(r.salida) : candidatoDe("");
  const mRep = cand.todoLleno ? "" : cand.modelo.toLowerCase();
  if (!mRep || mRep === mAnt || !esGemini(mRep)) {
    if (mRep && mRep !== mAnt)
      io.err(`pa: ${quien} (modelo que esta cuenta no ofrece) con ${mAnt}; reparto ofrece ${mRep}, pero este pa de TypeScript sólo relanza dentro de agy; sigo como falló.\n`);
    else io.err(`pa: ${quien} (modelo que esta cuenta no ofrece) con ${mAnt}, lo dejé de ofrecer, pero reparto no ofrece otro candidato con cupo; sigo como falló.\n`);
    return avisoOfrece();
  }
  // el siguiente candidato pasa por los mismos candados que el primero (privacidad, agy en el PATH, el plugin pa-worker)
  const motivo = textoDe((await motoresDe(pa).chequearGemini?.(mRep, l)) ?? "");
  if (motivo) {
    io.err(`pa: ${quien} (modelo que esta cuenta no ofrece) con ${mAnt}; reparto ofrece ${mRep} pero no puede correr (${motivo}); sigo como falló.\n`);
    return avisoOfrece();
  }
  io.err(`pa: ${quien} (modelo que esta cuenta no ofrece) con ${mAnt}: lo dejo de ofrecer ${pa.env.PA_ENFRIAR_AGY_H || "24"} h y relanzo con ${mRep}: ${cand.motivo}\n`);
  // cambiar_de_modelo (agy): el mismo motor y la misma cuenta; sólo cambia el modelo (el effort va en el nombre).
  c.modelo = mRep;
  c.esfuerzo = "";
  if (!c.leer) c.modeloFlojo = (await modeloFlojo(pa, { reparto: repartoProceso(pa) } as DepsPolitica, mRep)) !== null;
  lz.contrato = contratoClaude(pa, c);
  if (existsSync(path.join(lz.dir, `${c.ts}.hilo`))) {
    await hiloPoner(lz.dir, c.ts, "modelo", mRep);
    await hiloPoner(lz.dir, c.ts, "effort", "-");
    await hiloPoner(lz.dir, c.ts, "cuenta", c.cuenta);
  }
  return true;
}

const iso = (ep: number) => new Date(ep * 1000).toISOString().replace(/\.\d+Z$/, "Z");

/** cambiar_de_modelo (Claude): modelo, effort, cuenta y, si no se retoma una sesión, sesión nueva (la del intento que chocó el límite puede haber quedado creada). */
async function pasarAClaude(pa: Pa, lz: Lanzamiento, mRep: string, effort: string, cuenta: { cuenta: string; env: NonNullable<Corrida["cuentaEnv"]> }): Promise<void> {
  const c = lz.c;
  if (c.motor === "grok") c.resume = false; // la conversación era de Grok: Claude no la puede retomar
  c.motor = "claude";
  c.modelo = mRep;
  c.esfuerzo = effort;
  c.efVacio = "";
  c.cuenta = cuenta.cuenta;
  c.cuentaEnv = cuenta.env;
  if (!c.resume) {
    c.sid = randomUUID();
    try {
      writeFileSync(path.join(lz.dir, `${c.ts}.sid`), c.sid);
    } catch {
      /* nada */
    }
  }
  lz.transcript = path.join(carpetaProyectos(pa), escapar(c.rutaTrabajo), `${c.sid}.jsonl`);
  c.autocompact = new Modelos(pa.env, pa.io, pa.home, pa.plat).autocompactDe(mRep, pa.autocompact);
  if (!c.leer) c.modeloFlojo = (await modeloFlojo(pa, { reparto: repartoProceso(pa) } as DepsPolitica, mRep)) !== null;
  lz.contrato = contratoClaude(pa, c);
  if (existsSync(path.join(lz.dir, `${c.ts}.hilo`))) {
    await hiloPoner(lz.dir, c.ts, "modelo", mRep);
    await hiloPoner(lz.dir, c.ts, "effort", effort || "settings");
    await hiloPoner(lz.dir, c.ts, "cuenta", cuenta.cuenta);
  }
}

/**
 * cambiar_de_modelo (agy, codex, dsh): la corrida que era de Claude sigue con el modelo de otro motor. Sin effort ni sesión de Claude; los
 * enlaces de secretos del worktree (.env, CLAUDE.local.md, .claude/settings.local.json) eran del intento anterior y a este motor no le sirven.
 * El lanzamiento lo hace el `ejecutar` de orquesta.ts, que decide por el motor de ahora.
 */
async function pasarAOtroMotor(pa: Pa, lz: Lanzamiento, mRep: string, cuenta: { cuenta: string; env: NonNullable<Corrida["cuentaEnv"]> } | null): Promise<boolean> {
  const c = lz.c;
  const motor = esDsh(mRep) ? "dsh" : esCodex(mRep) ? "codex" : esGrok(mRep) ? "grok" : "agy";
  // antes de cambiar nada: los secretos que enlazó el intento anterior salen del worktree o el otro modelo no arranca.
  // desenlazarCaches reconoce también el hardlink o la copia que deja Windows; nunca toca el tree principal
  if (c.usaWorktree && !(await desenlazarCaches({ pa, proyecto: c.proyecto, ruta: c.ruta, slug: c.slug, dir: lz.dir, ts: c.ts, motor, modelo: mRep }, c.rutaTrabajo, c.ruta, { soloSecretos: true }))) return false;
  c.motor = motor;
  if (c.motor === "grok") {
    // sesión propia: la que traía (de Claude) Grok no la tiene
    c.resume = false;
    c.sid = randomUUID();
    writeFileSync(path.join(lz.dir, `${c.ts}.sid`), c.sid);
  }
  c.modelo = mRep;
  c.esfuerzo = "";
  c.efVacio = "-";
  c.cuenta = cuenta?.cuenta ?? "";
  c.cuentaEnv = cuenta?.env;
  const modelos = new Modelos(pa.env, pa.io, pa.home, pa.plat);
  if (c.motor === "dsh") c.locales = localesDe(modelos);
  if (!c.leer) c.modeloFlojo = (await modeloFlojo(pa, { reparto: repartoProceso(pa) } as DepsPolitica, mRep)) !== null;
  lz.contrato = contratoClaude(pa, c);
  if (existsSync(path.join(lz.dir, `${c.ts}.hilo`))) {
    await hiloPoner(lz.dir, c.ts, "modelo", mRep);
    await hiloPoner(lz.dir, c.ts, "effort", "-");
    await hiloPoner(lz.dir, c.ts, "cuenta", c.cuenta);
  }
  return true;
}

/** El `env -u A K=V …` de la cuenta, como lo lee `Llamada.cuentaEnv` (lo que mira el chequeo del motor). */
const cuentaEnvArgs = (e: NonNullable<Corrida["cuentaEnv"]>): string[] => [
  "env",
  ...(e.quitar ?? []).flatMap((k) => ["-u", k]),
  ...Object.entries(e.poner ?? {}).map(([k, x]) => `${k}=${x}`),
];

/**
 * Un `-m` a mano (o sustituido por agy) que agy corta por cupo al arrancar, sin trabajo hecho y sin tipo de reparto para elegir otro: ese
 * camino queda agotado hasta el reset que diga agy (`reparto --agotar`) y, con sin_cupo=otro, la corrida sigue con el MISMO modelo por el
 * Claude oficial (`reparto --otro-camino`), sin tocar de cuenta de Claude. null = no es este caso; false = no se pudo relanzar; true = cambió.
 */
async function relanzarPorOtroCamino(pa: Pa, l: Llamada, lz: Lanzamiento): Promise<boolean | null> {
  const c = lz.c;
  if (c.motor !== "agy" || l.repartoTipoRelanzable || !comandoReparto(pa)) return null;
  let err = "";
  try {
    err = readFileSync(lz.err, "utf8");
  } catch {
    /* sin stderr */
  }
  const texto = `${err}\n${textoResultado(leerSalida(lz.out))}`;
  if (!agySinCupo(texto) || (await guardarLoHecho(pa, lz)) === "ajeno") return null;
  const { io } = pa;
  const mAnt = c.modelo;
  const hasta = agyResetHasta(texto, Math.floor(Date.now() / 1000));
  await reparto(pa, ["--agotar", mAnt, ...(hasta !== null ? ["--hasta", iso(hasta)] : []), ...(c.cuenta ? ["--cuenta", c.cuenta] : [])], false);
  // sin otro camino para el mismo modelo, el corte sigue como el de cualquier motor (espera o dice cómo seguir)
  if (l.politica.sinCupo !== "otro") return null;
  const r = await reparto(pa, ["--otro-camino", mAnt, "--json"], true);
  const cand = r.rc === 0 ? candidatoDe(r.salida) : candidatoDe("");
  const camino = (() => {
    try {
      return (JSON.parse(r.salida) as { camino?: unknown }).camino === true;
    } catch {
      return false;
    }
  })();
  const sinOtro = () => io.err(`pa: agy dijo sin cupo con ${mAnt}, lo marqué como agotado, pero no hay otro camino con cupo para el mismo modelo.\n`);
  if (!camino || !cand.modelo) {
    sinOtro();
    return null;
  }
  const pRep = proveedorDe(cand.modelo);
  const cRep = cand.cuenta && cuentaProveedor(cand.cuenta, pa) === pRep ? cand.cuenta : pRep;
  const cuenta = await prepararCuenta(pa, cRep, pRep);
  if (!cuenta) {
    sinOtro();
    return false;
  }
  io.err(`pa: agy dijo sin cupo con ${mAnt}: lo marco agotado hasta que vuelva y relanzo con ${cand.modelo}${cand.effort ? ` effort ${cand.effort}` : ""}: ${cand.motivo}\n`);
  const nota = (await guardarLoHecho(pa, lz)) === "rama" ? await notaDeLoHecho(pa, lz) : null;
  await pasarAClaude(pa, lz, cand.modelo, cand.effort, cuenta);
  nota?.aplicar();
  anotarCorte(lz, mAnt);
  return true;
}

/**
 * El gancho `relanzarPorCupo` de `lanzarClaude`: Qwen 4 que no levantó, un modelo que agy no conoce, el mismo modelo por otro camino o,
 * en cualquier motor, un corte por cupo (`seguirTrasCorte`). true si cambió la corrida y hay que correr de nuevo. `puerta`: el lugar del
 * tope global, que se suelta mientras espera cupo y se vuelve a pedir al despertar.
 */
export function relanzarPorCupo(pa: Pa, l: Llamada, motores: Partial<Motores> = motoresDe(pa), reloj: Reloj = RELOJ, puerta: Puerta = SIN_PUERTA): NonNullable<Ganchos["relanzarPorCupo"]> {
  return async (lz: Lanzamiento) => {
    const sinQwen = await relanzarPorQwen4(pa, l, lz);
    if (sinQwen !== null) return sinQwen;
    const rechazo = await relanzarPorModeloAgy(pa, l, lz);
    if (rechazo !== null) return rechazo;
    const otroCamino = await relanzarPorOtroCamino(pa, l, lz);
    if (otroCamino !== null) return otroCamino;
    const corte = corteDeCupo(pa, lz, reloj.ahora());
    // `-m a,b,c`: el siguiente de la lista lo elige relanzarPorFallback
    if (!corte || (lz.c.motor === "dsh" && l.fbResto)) return false;
    return seguirTrasCorte(pa, l, lz, corte, motores, reloj, puerta);
  };
}

/** El modelo que se cortó y la corrida que siguió: va a la columna `corte` de medicion.tsv. */
const anotarCorte = (lz: Lanzamiento, modelo: string) => void (lz.cortes ??= []).push(modelo);

/** `limite`: es el límite de la suscripción de Claude (no un 429 suelto): sigue solo cuando se renueva. */
type Corte = { quien: string; hasta: number | null; texto: string; limite?: boolean };

/** ¿La corrida se cortó por cupo? Quién lo dijo y, si el texto lo dice, cuándo vuelve (epoch s). null = falló por otra cosa. */
function corteDeCupo(pa: Pa, lz: Lanzamiento, ahoraMs: number): Corte | null {
  const c = lz.c;
  const salida = leerSalida(lz.out);
  const res = textoResultado(salida);
  const texto = `${colaDe(lz.err)}\n${res}`;
  const ahoraS = Math.floor(ahoraMs / 1000);
  // La detuvo `pa` al ver el uso al 100 % (lanzar.ts): no hay texto de Claude, vale la ventana que se llenó.
  if (lz.topeUso) return { quien: "Claude", hasta: lz.topeUso.hasta, texto: fraseDeVentana(lz.topeUso.ventana), limite: true };
  if (c.motor === "codex") return codexSinCupo(texto) ? { quien: "Codex", hasta: codexResetDicho(texto, pa.env, ahoraS), texto } : null;
  if (c.motor === "grok") {
    const error = errorDeGrok(salida, colaDe(lz.err));
    return grokSinCupo(error) ? { quien: "Grok", hasta: grokAgotadoHasta(error, pa.env, ahoraS), texto: error } : null;
  }
  if (c.motor === "agy") return agySinCupo(texto) ? { quien: "agy", hasta: agyResetHasta(texto, ahoraS), texto } : null;
  if (c.motor === "dsh") return esOpencode(c.modelo) && dshSinCupo(lz.err, res) ? { quien: "OpenCode", hasta: null, texto } : null;
  if (c.motor === "ollama" || !claudeSinCupo(res, salida)) return null;
  return { quien: "Claude", hasta: vuelveDeClaude(res, epochReset(res, pa.env, ahoraMs), ahoraMs, pa.env.TZ || undefined), texto: res, limite: esLimiteDeClaude(res, salida) };
}

/** Cuánto queda marcado un 429 de Claude que no dice cuándo vuelve. */
const MARCA_429_S = 600;

/** Marca en reparto lo que se acabó (el grupo, o ese modelo de OpenCode) y devuelve hasta cuándo (epoch ms), o null si no se sabe. */
async function marcarCorte(pa: Pa, c: Corrida, corte: Corte, ahoraS: number): Promise<number | null> {
  // El límite propio de una familia (Fable) no se marca en reparto: `--agotar` cerraría todo Claude. Queda en su archivo (seguirTrasCorte).
  if (corte.quien === "Claude" && familiaCortada(corte.texto, c.modelo)) return corte.hasta !== null ? corte.hasta * 1000 : null;
  // Un 429 suelto es del momento: sin hora, reparto lo dejaría marcado hasta que se reinicie la ventana de 5 h.
  const vuelve = corte.hasta ?? (corte.quien === "Claude" && !corte.limite ? ahoraS + MARCA_429_S : null);
  const hastaArgs = vuelve !== null ? ["--hasta", iso(vuelve)] : [];
  let dicho = "";
  if (c.motor === "dsh") {
    if (!esNvidia(c.modelo)) await repartoProceso(pa).opencodeLimite?.(corte.texto);
    await repartoProceso(pa).enfriar?.(c.modelo, horasEnfriar(c.modelo, pa.env));
    dicho = (await repartoProceso(pa).enfriado(c.modelo)) ?? "";
  } else dicho = (await reparto(pa, ["--agotar", c.modelo, ...hastaArgs, ...(c.cuenta ? ["--cuenta", c.cuenta] : [])], false)).salida;
  const t = Date.parse(/\d{4}-\d\d-\d\dT[\d:.]+Z/.exec(dicho)?.[0] ?? "");
  return Number.isFinite(t) ? t : corte.hasta !== null ? corte.hasta * 1000 : null;
}

/** El candidato que ofrece reparto tras el corte, ya con su cuenta y chequeado; un texto = por qué no hay. */
async function candidatoTrasCorte(pa: Pa, l: Llamada, c: Corrida, tipo: string, motores: Partial<Motores>, mismoVale: boolean, corteTexto: string): Promise<{ cand: Candidato; cuenta: { cuenta: string; env: NonNullable<Corrida["cuentaEnv"]> }; otroMotor: boolean } | { no: string; antes: number | null }> {
  const mAnt = c.modelo;
  const cAnt = c.cuenta;
  // Se agotó el grupo de ESA cuenta; el siguiente candidato es del mismo proveedor (en la misma cuenta) o de otro, nunca de otra cuenta.
  const pAnt = proveedorDe(mAnt);
  // la marca es de recién: una lectura que todavía no se enteró del corte no la borra en este pedido
  // la familia con su límite propio (Fable) no queda marcada en reparto: se le dice que no la ofrezca
  const familia = familiaCortada(corteTexto, mAnt);
  const r = await reparto(pa, ["--tipo", tipo, ...(pAnt ? ["--mismo-proveedor", pAnt] : []), "--json"], true, mismoVale ? {} : { REPARTO_MARCA_FIRME: "1", ...(familia ? { REPARTO_NO_DISPONIBLE: `claude-${familia}*` } : {}) });
  const cand = candidatoDe(r.rc === 0 ? r.salida : "");
  const antes = Date.parse(/"vuelve_antes": ?"([^"]+)"/.exec(r.salida)?.[1] ?? "");
  const no = (x: string) => ({ no: x, antes: Number.isFinite(antes) ? antes : null });
  const mRep = cand.todoLleno ? "" : cand.modelo;
  const pRep = proveedorDe(mRep);
  const cRep = cand.cuenta && cuentaProveedor(cand.cuenta, pa) === pRep ? cand.cuenta : pRep;
  // Nunca de una cuenta a otra del mismo proveedor por falta de cupo: esa elección es de la persona (`cuentas preferir`, --cuenta).
  const mismo = mRep === mAnt && (cRep === (cAnt || pAnt) || !pRep);
  if (!mRep || (mismo && !mismoVale) || (pAnt && pRep === pAnt && cRep !== (cAnt || pAnt)) || esLocal(mRep) || !/^(claude-|gemini-|agy:|codex:|grok:|dsh:|opencode:)/i.test(mRep))
    return no("reparto no ofrece otro candidato con cupo");
  const pago = mRep.toLowerCase() === mAnt.toLowerCase() ? "" : frenoDePago(pa, l, mRep);
  if (pago) return no(`reparto ofrece ${mRep} pero no puede correr (${pago})`);
  // dsh no usa cuenta de Claude: el resto, la de reparto (o la de siempre del proveedor) si es del proveedor del modelo.
  const otroMotor = esGemini(mRep) || esCodex(mRep) || esGrok(mRep) || esDsh(mRep);
  const cuenta = esDsh(mRep) ? { cuenta: "", env: { poner: {}, quitar: [] } } : await prepararCuenta(pa, cRep, pRep);
  if (!cuenta) return no("reparto no ofrece otro candidato con cupo");
  if (otroMotor) {
    // el candidato pasa por los mismos candados que el primero (privacidad, el programa en el PATH, la sesión, la key)
    const chequeo = esCodex(mRep) ? motores.chequearCodex : esGrok(mRep) ? motores.chequearGrok : esDsh(mRep) ? motores.chequearDsh : motores.chequearGemini;
    const motivo = textoDe((await chequeo?.(mRep, { ...l, modeloPedido: "", cuentaEnv: cuentaEnvArgs(cuenta.env) })) ?? "");
    if (motivo) return no(`reparto ofrece ${mRep} pero no puede correr (${motivo})`);
  }
  return { cand, cuenta, otroMotor };
}

/** Cada cuánto mira el que espera la lectura de cupo que Trama deja en disco. */
const MIRAR_USO_MS = 60_000;

/** El lugar del tope global (`Admision`): `entrar` lo vuelve a pedir y dice "" si entró o por qué no (tope lleno, RAM, carga, un juego abierto). */
export type Puerta = { soltar: () => Promise<void>; entrar: (modelo: string, cuenta: string) => Promise<string> };
const SIN_PUERTA: Puerta = { soltar: async () => {}, entrar: async () => "" };

/**
 * Espera en cola a que vuelva el cupo, con el puesto tomado (adentro está la rama con lo hecho) y sin lugar en el tope: no trabaja. El `.running` queda a nombre de `pa`, que
 * sigue vivo. `volvio`: ¿una lectura dice que el cupo volvió antes? (se mira cada `MIRAR_USO_MS`). "" si bajaron la corrida mientras esperaba.
 */
async function esperarVuelta(pa: Pa, lz: Lanzamiento, hasta: number, reloj: Reloj, puerta: Puerta, volvio: () => boolean = () => false): Promise<"" | "hora" | "antes"> {
  const cola = path.join(lz.dir, `${lz.c.ts}.cola`);
  const paso = Math.max(1, Math.min(5, num(pa.env.PA_ESPERA_PASO_S, 5))) * 1000;
  escribirRunning(lz);
  const anotar = (motivo: string) => {
    try {
      writeFileSync(cola, motivo);
    } catch {
      /* sin aviso en la cola */
    }
  };
  anotar(`sin cupo: ${lz.c.modelo} vuelve ${horaVuelve(new Date(hasta), new Date(reloj.ahora()))}; lo hecho está en la rama y sigue sola`);
  const esperar = async (ms: number) => {
    try {
      writeFileSync(lz.hb, "");
    } catch {
      /* sin latido */
    }
    await reloj.dormir(ms);
  };
  await puerta.soltar();
  // Todas las que esperaban tienen la misma hora: se despiertan repartidas, y entran de a una (la puerta mira y reserva bajo un candado).
  const desfase = Math.random() * num(pa.env.PA_ESPERA_DESFASE_S, 30) * 1000;
  let despierta = hasta + desfase;
  let antes = false;
  let miro = reloj.ahora();
  while (reloj.ahora() < despierta && !lz.matado) {
    await esperar(Math.min(paso, despierta - reloj.ahora()));
    if (antes || reloj.ahora() >= hasta || reloj.ahora() - miro < MIRAR_USO_MS) continue;
    miro = reloj.ahora();
    if (!volvio()) continue;
    antes = true;
    despierta = Math.min(despierta, reloj.ahora() + desfase);
    anotar("volvió el cupo antes de la hora; sigue enseguida");
  }
  while (!lz.matado) {
    const motivo = await puerta.entrar(lz.c.modelo, lz.c.cuenta);
    if (!motivo) break;
    anotar(`volvió el cupo; espera lugar: ${motivo}`);
    await esperar(paso + Math.random() * paso);
  }
  rmSync(cola, { force: true });
  return lz.matado ? "" : antes ? "antes" : "hora";
}

/** Cuántas veces se vuelve a preguntar a `reparto` cada pocos minutos antes de esperar a la hora que dio el proveedor. */
const REINTENTOS_CORTOS = 3;

/**
 * Un corte por cupo, al arrancar o a la mitad: marca lo agotado, guarda lo hecho en la rama y cambia la corrida al candidato que reparto
 * ofrece ahora (el mismo id, el mismo puesto y la misma rama). Sin candidato, o con un modelo pedido con -m (no se cambia a escondidas),
 * --async espera el reinicio y sigue; en primer plano dice la hora y cómo seguir. true si hay que correr de nuevo.
 */
async function seguirTrasCorte(pa: Pa, l: Llamada, lz: Lanzamiento, corte: Corte, motores: Partial<Motores>, reloj: Reloj, puerta: Puerta): Promise<boolean> {
  const c = lz.c;
  const { io } = pa;
  const mAnt = c.modelo;
  lz.cupoCorte = true;
  const familia = corte.quien === "Claude" ? familiaCortada(corte.texto, mAnt) : "";
  // El límite de la cuenta, o sólo el de la familia: que se acabe Fable no frena a Sonnet ni a Opus.
  const archivo = familia ? archivoLimiteFamilia(pa.state, c.cuenta, familia) : limiteDe(pa, c.cuenta);
  if (corte.quien === "Claude" && corte.hasta !== null) {
    try {
      writeFileSync(archivo, String(corte.hasta));
    } catch {
      /* nada */
    }
  }
  if (!comandoReparto(pa)) return false;
  let vuelve = await marcarCorte(pa, c, corte, Math.floor(reloj.ahora() / 1000));
  const hecho = await guardarLoHecho(pa, lz);
  const quien = `${corte.quien} dijo límite (sin cupo) con ${mAnt}`;
  if (hecho === "ajeno") {
    io.err(`pa: ${quien}, lo marqué como agotado; hay cambios sin commitear en el tree principal (pueden ser de otro): no sigo solo.\n`);
    return false;
  }
  // Sin commits todavía, una de Claude igual lleva el resumen de su conversación: arranca una sesión nueva y sin eso perdería lo que ya averiguó.
  const nota = hecho === "rama" || (corte.limite && !c.resume && existsSync(lz.transcript)) ? await notaDeLoHecho(pa, lz) : null;
  const tipo = l.politica.sinCupo === "fallar" ? "" : l.repartoTipoRelanzable;
  // El límite de Claude, en una corrida que nadie está mirando: sigue sola con el mismo modelo, si no lo apagaron a mano y no se cortó ya `MAX_RETOMAS` veces.
  const previas = leerEspera(lz.dir, c.ts)?.retomas ?? 0;
  const ajustes = new Modelos(pa.env, pa.io, pa.home, pa.plat).archivo;
  const margen = num(pa.env.PA_ESPERA_MARGEN_S, 60) * 1000;
  // Claude sin hora de vuelta (crédito agotado, la cuenta): la que devuelve reparto es una suposición, y esperarla sería volver a chocar cada 5 h.
  const sinHora = corte.quien === "Claude" && corte.hasta === null;
  const solo = corte.limite === true && retomaSolo(ajustes);
  const retoma = solo && !sinHora && Boolean(pa.env.PA_ASYNC) && l.politica.sinCupo !== "fallar" && previas < MAX_RETOMAS;
  // La ventana que se espera y desde cuándo está cerrada: una lectura posterior con lugar en ella es que el cupo volvió antes.
  let cerrada: { desde: number; ventana: VentanaCorte | null } = { desde: Math.floor(reloj.ahora() / 1000), ventana: ventanaDeTexto(corte.texto) };
  const uso = () => leerUsoClaude(pa.state, c.cuenta, pa.env, pa.home);
  const segundos = () => Math.floor(reloj.ahora() / 1000);
  const volvio = () => retoma && volvioAntes(uso(), { desde: cerrada.desde, modelo: mAnt, ventanas: cerrada.ventana ? [cerrada.ventana] : [] }, segundos());
  const anotarEspera = (esperando: boolean, vuelveMs: number) =>
    ponerEspera(lz.dir, c.ts, { esperando, vuelve: Math.ceil(vuelveMs / 1000), retomas: previas + 1, modelo: mAnt, effort: c.esfuerzo, ...(esperando ? cerrada : {}) });
  const esperar = async (hastaMs: number) => {
    const como = await esperarVuelta(pa, lz, hastaMs, reloj, puerta, volvio);
    if (como === "antes") {
      rmSync(familia ? archivo : archivoLimite(pa.state, c.cuenta), { force: true });
      io.err(`pa: el cupo de ${mAnt} volvió antes de la hora.\n`);
    }
    return como !== "";
  };
  const limite = reloj.ahora() + num(pa.env.PA_GEMINI_ESPERA_MAX_MIN, 720) * 60_000;
  // La hora de vuelta que dio el proveedor. `reparto` mira a todos y puede fallar una vez o venir atrasado al despertar: antes de
  // esperar hasta esa hora se pregunta unas pocas veces seguidas.
  let cortos = 0;
  let horaRep: number | null = null;
  const dicho = corte.hasta !== null ? corte.hasta * 1000 : null;
  let porque = l.repartoTipoRelanzable ? "" : "se pidió ese modelo con -m y no lo cambio";
  for (let vuelta = 0; ; vuelta++) {
    if (tipo && (l.politica.sinCupo === "otro" || vuelta > 0) && !(retoma && vuelta > 0)) {
      const x = await candidatoTrasCorte(pa, l, c, tipo, motores, vuelta > 0, corte.texto);
      if ("cand" in x) {
        const { cand, cuenta, otroMotor } = x;
        const cTxt = cuenta.cuenta !== c.cuenta && !["", "claude", "google", "chatgpt", "grok"].includes(cuenta.cuenta) ? ` (cuenta ${cuenta.cuenta})` : "";
        const aviso = `pa: ${quien}: lo marco agotado hasta que vuelva y relanzo con ${cand.modelo}${cand.effort ? ` effort ${cand.effort}` : ""}${cTxt}${hecho === "rama" ? `, en la misma rama (${c.rama}) con lo ya hecho` : ""}: ${cand.motivo}\n`;
        // el aviso va después: pasar a otro motor puede negarse (no pudo sacar las claves del puesto) y ahí no se relanza
        if (otroMotor) {
          if (!(await pasarAOtroMotor(pa, lz, cand.modelo, cuenta.cuenta ? cuenta : null))) return false;
        } else await pasarAClaude(pa, lz, cand.modelo, cand.effort, cuenta);
        io.err(aviso);
        nota?.aplicar();
        lz.cupoCorte = false;
        anotarCorte(lz, mAnt);
        return true;
      }
      porque = x.no;
      // una hora nueva de reparto: los reintentos cortos se cuentan otra vez desde cero
      if (x.antes !== null && x.antes > reloj.ahora() && x.antes !== horaRep) [horaRep, cortos] = [x.antes, 0];
      if (x.antes !== null && x.antes > reloj.ahora()) vuelve = vuelve === null || vuelve <= reloj.ahora() ? x.antes : Math.min(vuelve, x.antes);
    } else if (vuelta > 0) {
      // -m (o el límite de Claude): el mismo modelo, cuando volvió. Si otra ventana de esa cuenta sigue cerrada, se espera a ésa.
      if (retoma && !retomaSolo(ajustes)) {
        io.err(`pa: volvió el cupo de ${mAnt}, pero «Retomar solo» se apagó en Ajustes: no sigo sola.\n`);
        return false;
      }
      // Un cierre que la última lectura ya desmiente (Trama todavía no lo borró) no cuenta.
      const cierre = retoma ? cierreDeModelo(cierresVigentes(pa.state, segundos()).filter((e) => e.proveedor !== "claude" || !conLugar(uso(), e, e.desde, segundos())), mAnt, c.cuenta || null) : null;
      if (cierre) cerrada = { desde: cierre.desde, ventana: { ventana: cierre.ventana, ...(cierre.grupo ? { grupo: cierre.grupo } : {}) } };
      if (cierre?.vuelve && cierre.vuelve * 1000 <= limite) {
        anotarEspera(true, cierre.vuelve * 1000);
        if (!(await esperar(cierre.vuelve * 1000 + margen))) return false;
        continue;
      }
      if (cierre?.vuelve) {
        anotarEspera(true, cierre.vuelve * 1000);
        lz.esperaCupo = true;
        return false;
      }
      if (retoma) anotarEspera(false, reloj.ahora());
      io.err(`pa: volvió el cupo: sigo con ${mAnt}${hecho === "rama" ? ` en la misma rama (${c.rama}) con lo ya hecho` : ""}.\n`);
      if (!c.motor || c.motor === "claude") await pasarAClaude(pa, lz, mAnt, c.esfuerzo, { cuenta: c.cuenta, env: c.cuentaEnv ?? { poner: {}, quitar: [] } });
      nota?.aplicar();
      lz.cupoCorte = false;
      anotarCorte(lz, mAnt);
      return true;
    }
    const hasta = vuelve === null ? null : Math.max(vuelve, reloj.ahora()) + margen;
    // OpenCode no dice cuándo vuelve (la hora es una suposición): con -m no se espera a ciegas, sale 97 como siempre
    const esperable = sinHora ? false : corte.limite ? retoma : Boolean(tipo) || c.motor !== "dsh";
    if (pa.env.PA_ASYNC && esperable && l.politica.sinCupo !== "fallar" && hasta !== null && hasta <= limite) {
      io.err(`pa: ${quien}, lo marqué como agotado (${porque || "modelos.json dice sin_cupo=esperar"}): queda en cola hasta las ${horaVuelve(new Date(hasta), new Date(reloj.ahora()))} y sigue sola.\n`);
      if (retoma) anotarEspera(true, vuelve!);
      if (!(await esperar(hasta))) return false;
      vuelve = null;
      // si al volver reparto todavía no ofrece nada ni dice cuándo: cada PA_GEMINI_ESPERA_S, y después de unas veces lo que dijo el proveedor
      if (tipo) vuelve = cortos++ >= REINTENTOS_CORTOS && dicho !== null && dicho > reloj.ahora() ? dicho : reloj.ahora() + num(pa.env.PA_GEMINI_ESPERA_S, 300) * 1000;
      continue;
    }
    // No entra en lo que `pa` espera adentro (un semanal que tarda días): el puesto se suelta y la relanza Trama a su hora.
    if (retoma && vuelve !== null) {
      anotarEspera(true, vuelve);
      lz.esperaCupo = true;
      io.err(`pa: ${quien}: espera cupo y sigue sola ${horaVuelve(new Date(vuelve), new Date(reloj.ahora()))} con ${mAnt}, en la misma rama. No la relances.\n`);
      return false;
    }
    if (corte.limite && !solo) porque = "«Retomar solo» está apagado en Ajustes";
    if (solo && previas >= MAX_RETOMAS) porque = `ya siguió sola ${MAX_RETOMAS} veces y se volvió a cortar`;
    const cuando = vuelve !== null && !sinHora ? `vuelve ${horaVuelve(new Date(vuelve), new Date(reloj.ahora()))}` : "no se sabe cuándo vuelve";
    const seguir = !c.motor || c.motor === "claude" ? "--seguir" : `--seguir-con ${mAnt}`;
    io.err(`pa: ${quien}, lo marqué como agotado: ${cuando}. ${porque ? `No sigo solo: ${porque}; ` : ""}sigo como falló.\n`);
    io.err(`pa: ${hecho === "rama" ? `lo hecho quedó en la rama ${c.rama || "actual"}. ` : ""}Para seguir cuando vuelva: pa '${c.proyecto}' ${seguir} --id ${c.ts} 'seguí con lo que falta'\n`);
    return false;
  }
}

/**
 * El gancho `relanzarPorFallback` de `lanzarClaude` (`fb_siguiente` y el bloque 97 de motor/bin/pa, `-m a,b,c` con --async): OpenCode cortó
 * por límite con el modelo lanzado y el intento no dejó nada. La MISMA corrida (mismo id y puesto) sigue con el próximo de `l.fbResto` que
 * no esté apagado en modelos.json ni enfriado en reparto; lo que queda de la lista vuelve a `l.fbResto`. true si cambió.
 * Sólo pasa a otro modelo de OpenCode (dsh): el motor de la corrida se elige al arrancar. Con un modelo de otro motor, para aquí con 97.
 */
export function relanzarPorFallback(pa: Pa, l: Llamada): NonNullable<Ganchos["relanzarPorFallback"]> {
  return async (lz: Lanzamiento) => {
    const c = lz.c;
    if (!pa.env.PA_ASYNC || !l.fbResto) return false;
    const hecho = await guardarLoHecho(pa, lz);
    if (hecho === "ajeno") return false;
    const { io } = pa;
    const modelos = new Modelos(pa.env, io, pa.home, pa.plat);
    const ef = l.esfPedido ? l.esfuerzo : "";
    const items = l.fbResto.split(",");
    for (let i = 0; i < items.length; i++) {
      const x = items[i]!;
      // los que el dueño apagó en modelos.json (excluir, o el effort pedido en efforts_permitidos) se saltean, salvo con --ok-dueno
      if (modelos.entrena(x)) {
        io.err(`pa: -m: ${x} usa tus datos para entrenar (ajuste «No usar modelos que entrenan»): lo salteo.\n`);
        continue;
      }
      if (pagoSinElegir(x, { env: pa.env, modelos, tipo: l.tipo, leer: l.leer, okDueno: l.okDueno, aprobados: l.pagoOk })) {
        io.err(avisoPagoSalteado(x));
        continue;
      }
      if (!l.okDueno) {
        const excl = modelos.excluidoPor(x);
        if (excl !== null) {
          io.err(`pa: -m: ${x} está excluido en modelos.json (excluir: ${excl}): lo salteo.\n`);
          continue;
        }
        const ap = ef ? modelos.effortApagado(x, ef) : null;
        if (ap !== null) {
          io.err(`pa: -m: effort '${ef}' con ${x} está apagado en modelos.json (efforts_permitidos: ${ap.replace(/ /g, ", ")}): lo salteo.\n`);
          continue;
        }
      }
      if ((await repartoProceso(pa).enfriado(x)) !== null) {
        io.err(`pa: -m: ${x} sigue enfriado (cortó por límite): lo salteo.\n`);
        continue;
      }
      const mAnt = c.modelo;
      if (!esDsh(x)) {
        io.err(`pa: OpenCode cortó por límite con ${mAnt}; el siguiente de la lista (${x}) no es de OpenCode y esta corrida no cambia de motor: sigo como salió 97.\n`);
        return false;
      }
      io.err(`pa: OpenCode cortó por límite con ${mAnt}: sigo con ${x} (lista de fallback, mismo id).\n`);
      // cambiar_de_modelo (dsh): modelo y motor, sin effort ni cuenta de Claude
      const nota = hecho === "rama" ? await notaDeLoHecho(pa, lz) : null;
      c.modelo = x;
      c.esfuerzo = "";
      c.efVacio = "-";
      c.cuenta = "";
      c.cuentaEnv = undefined;
      if (existsSync(path.join(lz.dir, `${c.ts}.hilo`))) {
        await hiloPoner(lz.dir, c.ts, "modelo", x);
        await hiloPoner(lz.dir, c.ts, "effort", "-");
        await hiloPoner(lz.dir, c.ts, "cuenta", "");
      }
      nota?.aplicar();
      anotarCorte(lz, mAnt);
      l.fbResto = items.slice(i + 1).join(",");
      return true;
    }
    return false;
  };
}
