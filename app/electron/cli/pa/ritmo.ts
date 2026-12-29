// El ritmo del cupo de 5 h de Claude (`pa --plan ritmo`, apagado de fábrica): con menos de lo que guarda libre y antes de la última hora de la
// ventana, un trabajo nuevo que iría a Claude espera. No entra en cómo elige reparto: se pregunta con el modelo ya elegido (orquesta.ts) y,
// al soltarlo, se vuelve a elegir desde cero. Ante un dato que falta, no frena. Lo prueba tests/ritmo-5h.test.ts.
import { mkdirSync } from "node:fs";
import { leerUsoClaude } from "../../cupo-volvio.ts";
import { plataformaActual } from "../../rutas.ts";
import { modoCreditos, porQueNo } from "./creditos-claude.ts";
import { finDelDia, planGrabar, textoHasta, type Plan } from "../modo-gasto.ts";
import { planDePa, rutaPlanDePa } from "./aviso-modo.ts";
import type { Env, Io, Pa } from "./entorno.ts";
import type { Llamada } from "./politica.ts";
import type { Admision } from "./puestos.ts";
import { horaMinuto } from "./resultado-lanzar.ts";

const LIBRE_DEFECTO = 38;
const ULTIMA_HORA_MS = 3600_000;
/** Todos los que esperan tienen la misma hora: al empezar la última salen repartidos en este margen. */
const DESFASE_MS = 90_000;
/** Lo más que un trabajo espera en total, sumando ventanas. */
const TOPE_MS = 12 * 3600_000;

export type Reloj = { ahora: () => number; dormir: (ms: number) => Promise<void> };
const RELOJ: Reloj = { ahora: () => Date.now(), dormir: (ms) => new Promise((r) => setTimeout(r, ms)) };

/** `guarda`: la parte libre que se guarda (0 a 1); `hasta`: cuándo empieza la última hora; `reinicio`: cuándo se reinicia la ventana (ms). */
export type Freno = { guarda: number; hasta: number; reinicio: number };

/** Lo que nunca se frena: seguir algo ya empezado (también la retoma tras un corte), `--sin-ritmo` y el modo Objetivo. */
const excluida = (pa: Pick<Pa, "env">, l: Llamada): boolean =>
  Boolean(l.sinPlan || l.seguir || l.seguirCon || l.retomaDe || l.sinRitmo || l.objetivo || pa.env.PA_INTENTO_OBJETIVO) || pa.env.PA_SIN_RITMO === "1";

export function frenoRitmo(pa: Pick<Pa, "env" | "state" | "home">, l: Llamada, ahora: number): Freno | null {
  if (l.motor !== "claude" || excluida(pa, l)) return null;
  // con «siempre» no gasta la ventana del plan, salvo que los créditos no se puedan usar
  const ctx = { env: pa.env, home: pa.home, plat: plataformaActual(), state: pa.state, io: { out: () => {}, err: () => {} } };
  if (modoCreditos(ctx) === "siempre" && !porQueNo(ctx)) return null;
  const r = planDePa(pa, new Date(ahora)).ritmo;
  if (!r) return null;
  const w = leerUsoClaude(pa.state, l.cuentaUsada, pa.env, pa.home)?.five_hour;
  if (!w || w.resets_at === null) return null;
  const reinicio = w.resets_at * 1000;
  if ((100 - w.pct) / 100 >= r.libre || reinicio - ahora <= ULTIMA_HORA_MS) return null;
  return { guarda: r.libre, hasta: reinicio - ULTIMA_HORA_MS, reinicio };
}

const textoFreno = (f: Freno, env: Env): string => `guarda el ${Math.round(f.guarda * 100)} % hasta las ${horaMinuto(Math.floor(f.hasta / 1000), env.TZ)}`;

/**
 * El enganche. null: sigue como siempre. `rc`: en primer plano no se lanza (como sin cupo). `esperado`: el hijo de --async esperó (ms en total);
 * hay que volver a elegir. Mientras espera sólo lee `plan.json` y `uso.json`, sin puesto ni lugar del tope. El `.cola` queda puesto: lo saca
 * quien sigue, al tomar puesto.
 */
export async function esperarRitmo(
  pa: Pa,
  l: Llamada,
  adm: Pick<Admision, "escribirCola" | "reiniciarCola">,
  dir: string,
  reloj: Reloj = RELOJ,
): Promise<null | { rc: number } | { esperado: number }> {
  let esperado = Number(pa.env.PA_RITMO_ESPERO) || 0;
  if (esperado >= TOPE_MS) return null;
  let f = frenoRitmo(pa, l, reloj.ahora());
  if (!f) return null;
  if (!pa.env.PA_ASYNC) {
    pa.io.err(`pa: ${textoFreno(f, pa.env)} (ritmo de 5 h). No lanzo: con --async queda en cola y sale solo. Para lanzarlo ya: --sin-ritmo.\n`);
    return { rc: 75 };
  }
  const paso = Math.max(1, Number(pa.env.PA_ESPERA_PASO_S) || 60) * 1000;
  const primero = f.reinicio;
  const ultimaHora = f.hasta;
  const motivo = textoFreno(f, pa.env);
  pa.io.err(`pa: ${motivo} (ritmo de 5 h): queda en cola.\n`);
  mkdirSync(dir, { recursive: true });
  while (f && reloj.ahora() < primero && esperado < TOPE_MS) {
    adm.reiniciarCola();
    adm.escribirCola(textoFreno(f, pa.env));
    const antes = reloj.ahora();
    await reloj.dormir(Math.min(paso, f.hasta - antes, TOPE_MS - esperado));
    esperado += reloj.ahora() - antes;
    f = frenoRitmo(pa, l, reloj.ahora());
  }
  if (reloj.ahora() >= ultimaHora) {
    const sale = reloj.ahora() + Math.min(Math.random() * DESFASE_MS, TOPE_MS - esperado);
    while (reloj.ahora() < sale) {
      const antes = reloj.ahora();
      await reloj.dormir(Math.min(paso, sale - antes));
      esperado += reloj.ahora() - antes;
    }
  }
  pa.io.err(`pa: dejo de guardar el cupo (${motivo}): elijo de nuevo.\n`);
  return { esperado };
}

/** Lo que el hijo de --async necesita para volver a elegir desde cero: lo que pidió el jefe, antes de que lo tocara la política. */
export type Pedido = { m: string; exacto: boolean; effort: string; envEffort: string | null };

/** La llamada y el entorno del hijo de --async, como un lanzamiento nuevo: sin el modelo ni el effort que eligió el padre. */
export function relanzamiento(argv: readonly string[], env: Env, esperado: number): { argv: string[]; env: Env } {
  const e: Env = { ...env, PA_RITMO_ESPERO: String(esperado) };
  for (const k of ["PA_REPARTO_TIPO", "PA_REPARTO_FALLO", "PA_REPARTO_ESPERAR", "PA_ESPERA_HASTA", "PA_ESPERA_MOTIVO", "PA_ESPERA_TIPO"]) delete e[k];
  let p: Pedido | null = null;
  try {
    p = JSON.parse(env.PA_RITMO_PEDIDO ?? "") as Pedido;
  } catch {
    /* el ritmo se prendió con la corrida ya lanzada: queda con el modelo que traía */
  }
  const corte = argv.indexOf("--");
  const antes = argv.slice(0, corte < 0 ? argv.length : corte);
  const despues = corte < 0 ? [] : argv.slice(corte);
  const [proyecto = "", ...resto] = antes;
  if (p) {
    if (resto[0] === "-m") resto.splice(0, 2);
    const i = resto.indexOf("--effort");
    if (i >= 0) resto.splice(i, 2);
    if (p.m) resto.unshift("-m", p.m);
    if (p.exacto) resto.push("--exacto");
    if (p.effort) resto.push("--effort", p.effort);
    if (p.envEffort === null) delete e.PA_EFFORT;
    else e.PA_EFFORT = p.envEffort;
  }
  // con --async la política deja en cola lo que corresponde, igual que en el padre
  return { argv: [proyecto, ...resto, "--async", ...despues], env: e };
}

/** La línea de estado del ritmo, o "" apagado. */
export function textoRitmo(plan: Plan): string {
  if (!plan.ritmo) return "";
  const hasta = plan.ritmo.hasta ? `, ${textoHasta(new Date(plan.ritmo.hasta)).replace(/^el /, "hasta el ")}` : "";
  return `Ritmo de 5 h de Claude: guarda el ${Math.round(plan.ritmo.libre * 100)} % libre hasta la última hora de la ventana${hasta}.`;
}

/** `pa --plan ritmo [% libre a guardar] [hasta <AAAA-MM-DD>] | ritmo no`. */
export function cmdRitmo(pa: Pick<Pa, "env" | "state">, args: string[], io: Io, ahora = new Date()): number {
  const uso = () => {
    io.err("uso: pa --plan ritmo [% libre a guardar, 1 a 99] [hasta <AAAA-MM-DD>] | ritmo no\n");
    return 2;
  };
  const plan = planDePa(pa, ahora);
  if (args.length === 1 && args[0] === "no") delete plan.ritmo;
  else {
    const resto = [...args];
    let pct = LIBRE_DEFECTO;
    if (/^\d+$/.test(resto[0] ?? "")) pct = Number(resto.shift());
    let hasta: Date | null = null;
    if (resto.length === 2 && resto[0] === "hasta") hasta = finDelDia(resto[1]!);
    if (pct < 1 || pct > 99 || (resto.length && (!hasta || hasta <= ahora))) return uso();
    plan.ritmo = { libre: pct / 100, ...(hasta ? { hasta: hasta.toISOString() } : {}) };
  }
  planGrabar(plan, ahora, rutaPlanDePa(pa));
  io.out(`${textoRitmo(plan) || "Ritmo de 5 h de Claude apagado."}\n`);
  return 0;
}
