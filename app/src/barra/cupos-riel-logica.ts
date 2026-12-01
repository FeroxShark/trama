// Los cupos del riel (rediseño 0.4), sin React: la cuenta de Claude en uso (sus dos anillos) y las líneas del detalle que se abre
// al tocarlos: las otras cuentas de Claude y los otros motores. Nada de acá supone qué grupos hay: salen como vienen de `reparto`.
// Puro: lo prueba `tests/riel.test.ts`.
import type { Hilo, Lider, Uso, VentanaCupo } from "../datos/contrato";
import { t } from "../i18n/index.ts";
import { MARCA, type FilaSusc, type ListaCuentas, type ProveedorCuenta } from "../datos/cuentas.ts";
import { columnas, estadoVentana, renglonesDeGrupos, resumenVentanas, USO_BAJO, type EstadoGrupo } from "./cuposVista.ts";
import { ritmoSemanal } from "../paneles/cupos-ritmo.ts";
import { nombreGrupo, nombreGrupoCorto, nombreGrupoDetalle } from "./cuposNombres.ts";
import { filaDe } from "./usoFila.ts";

/** Una ventana de los anillos: `pct` null = sin dato; `hasta` en epoch s (0: no se sabe cuándo vuelve). */
export type VentanaRiel = { pct: number | null; hasta: number };

export type CuentaRiel = {
  /** El id de la cuenta (`claude`, la de siempre). */
  id: string;
  nombre: string;
  enUso: boolean;
  h5: VentanaRiel;
  sem: VentanaRiel;
  ts: number;
};

/** Desde este % usado el anillo y la barrita pasan a ámbar; el rojo es sólo cuando se acabó (100 %). */
export const AMBAR_DESDE = 80;

/** El color de un cupo: nada hasta el ámbar, `ambar` desde `AMBAR_DESDE` y `rojo` sólo sin cupo. Nunca solo: el texto lo dice igual. */
export const nivelCupo = (pct: number | null): "ambar" | "rojo" | undefined => (pct === null ? undefined : pct >= 100 ? "rojo" : pct >= AMBAR_DESDE ? "ambar" : undefined);

const SEMANA_S = 7 * 24 * 3600;

export type NivelAnillo = "ok" | "ambar" | "rojo";
export type EstadoAnillo = {
  nivel: NivelAnillo;
  esperado: number | null;
  seAcabaEn: number | null;
};

/* Estado del anillo del riel: verde si va bien, ámbar desde 80 % o si al ritmo actual no llega al reinicio semanal, rojo si está agotado. */
export function estadoAnillo(v: Pick<VentanaRiel, "pct" | "hasta">, ahoraS: number, semanal: boolean): EstadoAnillo {
  const ritmo = semanal && v.hasta > 0 ? ritmoSemanal(v.pct, v.hasta, ahoraS) : null;
  const esperado = ritmo ? ritmo.esperado : null;
  let seAcabaEn: number | null = null;
  if (semanal && v.pct !== null && v.pct > 0 && v.pct < 100 && v.hasta > ahoraS && ritmo?.nivel === "encima") {
    const transcurridoS = ahoraS - (v.hasta - SEMANA_S);
    if (transcurridoS > 0) {
      const faltaS = ((100 - v.pct) / v.pct) * transcurridoS;
      if (faltaS < v.hasta - ahoraS) seAcabaEn = Math.ceil(faltaS);
    }
  }
  const nivel: NivelAnillo =
    v.pct === null
      ? "ok"
      : v.pct >= 100
        ? "rojo"
        : v.pct >= AMBAR_DESDE || seAcabaEn !== null || ritmo?.nivel === "encima"
          ? "ambar"
          : "ok";
  return { nivel, esperado, seAcabaEn };
}

/* Coordenadas de la marquita corta en la pista del anillo semanal para indicar dónde debería ir el uso hoy. */
export function marcaAnillo(esperado: number, r: number, cx = 24, cy = 24, media = 3.5) {
  const rad = Math.min(1, Math.max(0, esperado)) * Math.PI * 2 - Math.PI / 2;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const red = (n: number) => Math.round(n * 100) / 100;
  return { x1: red(cx + (r - media) * cos), y1: red(cy + (r - media) * sin), x2: red(cx + (r + media) * cos), y2: red(cy + (r + media) * sin) };
}

/** Cuándo vuelve lo más usado de las ventanas que rigen (epoch s); `null` si no se sabe o no se usó nada (con 0 % no hay nada que esperar). */
export function vueltaDe(ventanas: readonly VentanaCupo[]): number | null {
  const usadas = ventanas.filter((v) => estadoVentana(v) !== "off" && (v.pct ?? 0) > 0);
  if (!usadas.length) return null;
  const peor = usadas.reduce((m, v) => ((v.pct ?? 0) > (m.pct ?? 0) ? v : m));
  return peor.vuelve ?? null;
}

const SIN: VentanaRiel = { pct: null, hasta: 0 };

const ventanaCupo = (v: VentanaCupo | null): VentanaRiel => (v ? { pct: v.pct, hasta: v.vuelve ?? 0 } : SIN);

/**
 * Las cuentas de Claude, la que está en uso primero: la de siempre (lo que dice la statusline) y las agregadas (`reparto`). Sin ninguna
 * preferida en la lista de cuentas, la de siempre. Los anillos muestran la primera: lo que se está gastando, no siempre la de fábrica.
 */
export function cuentasClaude(uso: Pick<Extract<Uso, { ts: number }>, "five_hour" | "seven_day" | "ts"> | null | undefined, filas: readonly FilaSusc[], nombreSiempre: string, cuentas: ListaCuentas | null): CuentaRiel[] {
  const preferida = cuentas?.cuentas.find((c) => c.proveedor === "claude" && c.preferida)?.id ?? "claude";
  const a = filaDe(uso?.five_hour);
  const b = filaDe(uso?.seven_day);
  const siempre: CuentaRiel = {
    id: "claude",
    nombre: nombreSiempre,
    enUso: preferida === "claude",
    h5: { pct: a.pct, hasta: a.hasta ?? 0 },
    sem: { pct: b.pct, hasta: b.hasta ?? 0 },
    ts: uso?.ts ?? 0,
  };
  const otras = filas
    .filter((f) => f.proveedor === "claude")
    .map((f): CuentaRiel => {
      const [x, y] = columnas(f.s.ventanas ?? []);
      const id = f.s.cuenta ?? f.s.id;
      return { id, nombre: f.corto, enUso: id === preferida, h5: ventanaCupo(x), sem: ventanaCupo(y), ts: f.s.ts ?? 0 };
    });
  const todas = [siempre, ...otras];
  return [...todas.filter((c) => c.enUso), ...todas.filter((c) => !c.enUso)];
}

/** Un renglón del detalle: una cuenta o un grupo de cupo, con un número o la palabra que lo reemplaza. */
export type LineaRiel = {
  clave: string;
  nombre: string;
  /** El nombre entero, para el tooltip. */
  quien: string;
  pct: number | null;
  estado: EstadoGrupo;
  /** Cuándo vuelve lo agotado (epoch s); `null`: no se sabe. */
  vuelve: number | null;
  /** Cuándo vuelve la ventana más usada aunque no esté agotada (epoch s); `null`: no se sabe o no se usó nada. */
  cuando: number | null;
  /** Pedidos contados por Trama (OpenCode), sin porcentaje. */
  pedidos?: number;
  /** El grupo no trae ventanas: sin límite medido. */
  sinLimite?: boolean;
  /** Sin porcentaje, con pedidos contados y sin tope: los gratis de OpenCode («Gratis · sin límite conocido»). */
  gratis?: boolean;
  /** La cuenta del control «En uso» / «Usar primero», sólo en el primer renglón de cada una. */
  cuenta?: { proveedor: string; id: string };
  /** Una fila por ventana (5 h, semana…) con su barra y cuándo vuelve; si falta una se dice «sin dato», nunca queda el renglón vacío. Sin ellas: la palabra o el número del renglón. */
  ventanas?: FilaVentana[];
};

/** Una ventana de un renglón del detalle: `pct` null = sin dato; `hasta` en epoch s (0: no se sabe); `noAplica`: no rige ahora (Google con la semana agotada). */
export type FilaVentana = { clave: string; nombre: string; pct: number | null; hasta: number; noAplica?: boolean };

/** Las otras cuentas de Claude como renglones: el número es lo más lleno de sus dos ventanas. */
export function lineasCuentas(cuentas: readonly CuentaRiel[]): LineaRiel[] {
  return cuentas
    .filter((c) => !c.enUso)
    .map((c) => {
      const pcts = [c.h5, c.sem].flatMap((v) => (v.pct === null ? [] : [v]));
      const peor = pcts.reduce<VentanaRiel | null>(
        (m, v) => (!m || (v.pct ?? 0) > (m.pct ?? 0) || ((v.pct ?? 0) === (m.pct ?? 0) && v.hasta > m.hasta) ? v : m),
        null,
      );
      const lleno = (peor?.pct ?? 0) >= 100;
      return {
        clave: c.id,
        nombre: c.nombre,
        quien: c.nombre,
        pct: peor?.pct ?? null,
        estado: lleno ? "lleno" : peor ? "ok" : "sin",
        vuelve: lleno && peor?.hasta ? peor.hasta : null,
        cuando: (peor?.pct ?? 0) > 0 && peor?.hasta ? peor.hasta : null,
        cuenta: { proveedor: "claude", id: c.id },
        ventanas: [
          { clave: "5h", nombre: t("cu.tj.5h"), ...c.h5 },
          { clave: "7d", nombre: t("cu.tj.7d"), ...c.sem },
        ],
      };
    });
}

/** Los límites semanales propios de cada modelo de Claude (Fable…) como renglones del detalle: el nombre del modelo y su ventana semanal. */
export function lineasModelos(uso: Pick<UsoLimites, "por_modelo"> | null | undefined): LineaRiel[] {
  return (uso?.por_modelo ?? []).map((m) => {
    const corto = m.modelo.replace(/^claude\s+/i, "");
    const lleno = m.pct >= 100;
    const hasta = m.resets_at ?? 0;
    return {
      clave: `modelo:${m.modelo}`,
      nombre: corto,
      quien: `Claude ${corto}`,
      pct: m.pct,
      estado: lleno ? "lleno" : m.pct >= USO_BAJO ? "bajo" : "ok",
      vuelve: lleno && hasta ? hasta : null,
      cuando: m.pct > 0 && hasta ? hasta : null,
      ventanas: [{ clave: "7d", nombre: nombreVentanaRiel("7d", true), pct: m.pct, hasta }],
    } satisfies LineaRiel;
  });
}

/** Lo que se ofrece cuando la cuenta de un chat está en el tope: cuál es, qué ventana pesa y a qué otra cuenta se puede pasar. */
export type OfertaCambio = { actual: CuentaRiel; nivel: "ambar" | "rojo"; ventana: "5h" | "7d"; otra: CuentaRiel };

const mayor = (c: CuentaRiel) => Math.max(c.h5.pct ?? 0, c.sem.pct ?? 0);
const conDato = (c: CuentaRiel) => c.h5.pct !== null || c.sem.pct !== null;

/**
 * Con la cuenta del chat en el tope (desde `AMBAR_DESDE` % en alguna ventana), la cuenta con más lugar para pasarlo: sin ninguna ventana en el tope
 * y con algún dato. `null` si el chat está bien, si su cuenta no se conoce o si no hay a dónde pasar. Sólo ofrece: quien llama no cambia nada solo.
 */
export function ofertaDeCambio(cuentas: readonly CuentaRiel[], idDelChat: string): OfertaCambio | null {
  const actual = cuentas.find((c) => c.id === idDelChat);
  if (!actual) return null;
  const a = nivelCupo(actual.h5.pct);
  const b = nivelCupo(actual.sem.pct);
  const nivel = a === "rojo" || b === "rojo" ? "rojo" : a || b;
  if (!nivel) return null;
  // Manda la semana (con ella llena, la de 5 h no cuenta); si no, la ventana más llena.
  const ventana = b && (b === nivel || a !== "rojo") ? "7d" : "5h";
  const libres = cuentas.filter((c) => c.id !== actual.id && conDato(c) && !nivelCupo(c.h5.pct) && !nivelCupo(c.sem.pct));
  if (!libres.length) return null;
  const otra = libres.reduce((m, c) => (mayor(c) < mayor(m) ? c : m));
  return { actual, nivel, ventana, otra };
}

/** Una suscripción de otro motor con sus renglones: Google (Gemini, Argon, «Claude y GPT por Google»), ChatGPT, OpenCode… */
export type BloqueRiel = { clave: string; proveedor: string; titulo: string; lineas: LineaRiel[] };

const sinTope = (v: VentanaCupo) => v.pedidos !== undefined && !v.tope;

/** El nombre de una ventana: `5h` y `7d` de siempre, `1m` (NVIDIA: pedidos por minuto); una que no conocemos se dice con su id. `largo`: «5 horas», «Semana»; si no, «5 h», «sem». */
export function nombreVentanaRiel(id: string, largo = false): string {
  if (id === "5h") return largo ? t("riel.cinco") : t("cupos.w5h");
  if (id === "7d") return largo ? t("riel.semana") : t("riel.sem");
  if (id === "1m") return t("riel.minuto");
  return id;
}

/** Las ventanas de un renglón del detalle, una fila cada una, en el orden de `reparto`; sin ninguna que se pueda dibujar (gratis, sin límite), nada: el renglón dice su palabra. */
const filasDeVentanas = (ventanas: readonly VentanaCupo[]): FilaVentana[] | undefined => {
  const filas = ventanas
    .filter((v) => v.pct !== null || v.deshabilitada)
    .map((v): FilaVentana => ({ clave: v.id, nombre: nombreVentanaRiel(v.id, true), pct: v.deshabilitada ? null : v.pct, hasta: v.vuelve ?? 0, ...(v.deshabilitada ? { noAplica: true } : null) }));
  return filas.length ? filas : undefined;
};

/** Los otros motores agrupados por suscripción, un renglón por grupo (o por cuenta si no trae grupos), en el orden de `reparto`. */
export function bloquesMotores(filas: readonly FilaSusc[], ahoraS: number): BloqueRiel[] {
  const otras = filas.filter((f) => f.proveedor !== "claude");
  const cuantas = (p: string) => otras.filter((f) => f.proveedor === p).length;
  const bloques: BloqueRiel[] = [];
  for (const f of otras) {
    let b = bloques.find((x) => x.proveedor === f.proveedor);
    if (!b) {
      // Con varias cuentas del mismo proveedor el bloque lleva la marca («OpenCode») y cada renglón su cuenta; con una, el nombre de la suscripción.
      b = { clave: f.proveedor, proveedor: f.proveedor, titulo: cuantas(f.proveedor) > 1 ? ((MARCA as Record<string, string>)[f.proveedor] ?? f.nombre) : f.nombre, lineas: [] };
      bloques.push(b);
    }
    const cuenta = { proveedor: f.proveedor, id: f.s.cuenta ?? f.s.id };
    const grupos = f.s.grupos ?? [];
    if (!grupos.length) {
      const ventanas = f.s.ventanas ?? [];
      const r = resumenVentanas(ventanas, f.s.agotado, ahoraS);
      const gratis = r.pct === null && r.pedidos !== undefined && ventanas.some(sinTope);
      const filas = r.estado === "marcado" ? undefined : filasDeVentanas(ventanas);
      b.lineas.push({
        clave: f.s.id,
        nombre: f.corto,
        quien: f.nombre,
        pct: r.pct,
        estado: r.estado,
        vuelve: r.vuelve,
        cuando: vueltaDe(ventanas),
        ...(r.pedidos !== undefined ? { pedidos: r.pedidos } : null),
        ...(gratis ? { gratis } : null),
        ...(filas ? { ventanas: filas } : null),
        cuenta,
      });
      continue;
    }
    renglonesDeGrupos(grupos, ahoraS).forEach(({ g, r, sinLimite }, i) => {
      const gratis = r.pct === null && r.pedidos !== undefined && g.ventanas.some(sinTope);
      const filas = r.estado === "marcado" ? undefined : filasDeVentanas(g.ventanas);
      b!.lineas.push({
        clave: `${f.s.id}:${g.id}`,
        nombre: cuantas(f.proveedor) > 1 ? `${f.corto} · ${nombreGrupoCorto(g)}` : nombreGrupoDetalle(g),
        quien: `${f.nombre} · ${nombreGrupo(g)}`,
        pct: r.pct,
        estado: r.estado,
        vuelve: r.vuelve,
        cuando: vueltaDe(g.ventanas),
        ...(r.pedidos !== undefined ? { pedidos: r.pedidos } : null),
        ...(sinLimite ? { sinLimite } : null),
        ...(gratis ? { gratis } : null),
        ...(filas ? { ventanas: filas } : null),
        ...(i === 0 ? { cuenta } : null),
      });
    });
  }
  return bloques;
}

// --- Los aros del costado: los límites que existen hoy y cuáles se ven ---

/** Un límite que puede ir en un aro: una ventana de una cuenta, de un modelo de Claude o de un grupo de otra suscripción. `v.pct` null = sin dato. */
export type LimiteRiel = {
  /** Estable entre lecturas (lo guarda la preferencia): `claude:<cuenta>:5h`, `claude:modelo:<modelo>`, `<suscripción>:<grupo>:<ventana>`. */
  clave: string;
  proveedor: string;
  /** El nombre entero, para el tooltip y el `aria-label`: «Claude · 5 horas». */
  nombre: string;
  /** El rótulo corto de debajo del aro, en dos partes: «Fable» y «sem». */
  quien: string;
  ventana: string;
  v: VentanaRiel;
  /** Su cuenta de uso es semanal: el aro lleva la rayita del ritmo parejo. */
  semanal: boolean;
  /** Cuándo se leyó (epoch s). */
  ts: number;
};

/** Cuántos aros caben en la preferencia (el riel tiene lugar para tres) y cuántos salen solos. */
export const AROS_MAX = 3;
export const AROS_AUTO = 2;

type UsoLimites = Pick<Extract<Uso, { ts: number }>, "por_modelo" | "ts">;

/**
 * Todos los límites con los que cuenta el riel hoy: las dos ventanas de cada cuenta de Claude, el límite semanal propio de cada modelo de Claude
 * (`por_modelo`, sólo de la cuenta de siempre) y cada ventana de cada grupo de las demás suscripciones. Una ventana que no rige ahora (Google con la
 * semana agotada) no es un límite; un grupo marcado sin cupo por un 429 cuenta como 100 %. En el orden de la barra: Claude primero.
 */
export function limitesRiel(uso: UsoLimites | null | undefined, cuentas: readonly CuentaRiel[], filas: readonly FilaSusc[]): LimiteRiel[] {
  const out: LimiteRiel[] = [];
  const variasClaude = cuentas.length > 1;
  for (const c of cuentas) {
    const quien = variasClaude ? c.nombre : t("uso.claude");
    for (const [id, v] of [["5h", c.h5], ["7d", c.sem]] as const) {
      out.push({ clave: `claude:${c.id}:${id}`, proveedor: "claude", nombre: `${quien} · ${nombreVentanaRiel(id, true)}`, quien, ventana: nombreVentanaRiel(id), v, semanal: id === "7d", ts: c.ts });
    }
    if (c.id === "claude") {
      for (const m of uso?.por_modelo ?? []) {
        const corto = m.modelo.replace(/^claude\s+/i, "");
        out.push({ clave: `claude:modelo:${m.modelo}`, proveedor: "claude", nombre: `Claude ${corto} · ${nombreVentanaRiel("7d", true)}`, quien: corto, ventana: nombreVentanaRiel("7d"), v: { pct: m.pct, hasta: m.resets_at ?? 0 }, semanal: true, ts: uso?.ts ?? 0 });
      }
    }
  }
  const cuantas = (p: string) => filas.filter((f) => f.proveedor === p).length;
  for (const f of filas) {
    if (f.proveedor === "claude") continue;
    const ts = f.s.ts ?? 0;
    // ChatGPT son los límites de Codex: así los llama la barra.
    const sinGrupos = f.proveedor === "chatgpt" ? t("cu.gc.codex") : f.corto;
    const partes: { id: string; quien: string; entero: string; ventanas: readonly VentanaCupo[]; agotado?: number }[] = f.s.grupos?.length
      ? f.s.grupos.map((g) => ({ id: g.id, quien: cuantas(f.proveedor) > 1 ? `${f.corto} · ${nombreGrupoCorto(g)}` : nombreGrupoCorto(g), entero: `${f.nombre} · ${nombreGrupo(g)}`, ventanas: g.ventanas, agotado: g.agotado }))
      : [{ id: "", quien: sinGrupos, entero: f.proveedor === "chatgpt" ? `${f.nombre} · ${sinGrupos}` : f.nombre, ventanas: f.s.ventanas ?? [], agotado: f.s.agotado }];
    for (const p of partes) {
      const base = `${f.s.id}:${p.id}`;
      if (p.agotado !== undefined && p.agotado > 0) {
        out.push({ clave: `${base}:marca`, proveedor: f.proveedor, nombre: `${p.entero} · ${t("cu.tj.marcada")}`, quien: p.quien, ventana: t("cu.w.marcadoCorto"), v: { pct: 100, hasta: p.agotado }, semanal: false, ts });
        continue;
      }
      for (const w of p.ventanas) {
        if (w.deshabilitada) continue;
        out.push({ clave: `${base}:${w.id}`, proveedor: f.proveedor, nombre: `${p.entero} · ${nombreVentanaRiel(w.id, true)}`, quien: p.quien, ventana: nombreVentanaRiel(w.id), v: ventanaCupo(w), semanal: w.id === "7d", ts });
      }
    }
  }
  return out;
}

/**
 * Los `n` límites más apretados (por defecto dos): primero lo agotado (100 %), después el mayor porcentaje usado; con empate, el que vuelve más
 * tarde (uno sin hora va al final). Sin dato no entra: un aro vacío no le dice nada a nadie. Con menos de `n` con dato salen los que haya.
 */
export function masApretados(limites: readonly LimiteRiel[], n = AROS_AUTO): LimiteRiel[] {
  const agotado = (l: LimiteRiel) => ((l.v.pct ?? 0) >= 100 ? 1 : 0);
  return limites
    .filter((l) => l.v.pct !== null)
    .map((l, i) => ({ l, i }))
    .sort((a, b) => agotado(b.l) - agotado(a.l) || (b.l.v.pct ?? 0) - (a.l.v.pct ?? 0) || b.l.v.hasta - a.l.v.hasta || a.i - b.i)
    .slice(0, n)
    .map((x) => x.l);
}

/** La preferencia de los aros: `auto` (los más apretados) o la lista de claves que la persona fijó (1 a `AROS_MAX`). */
export type PrefAros = "auto" | string[];

/**
 * Los aros que se dibujan: los fijados que existen hoy (en el orden que se fijaron; uno sin dato se ve con «—»: lo pidió la persona) o, en
 * automático o si ya no existe ninguno de los fijados, los más apretados. Con límites que existen, nunca queda el riel sin aros.
 */
export function arosVisibles(limites: readonly LimiteRiel[], pref: PrefAros): LimiteRiel[] {
  if (pref !== "auto") {
    const fijados = pref.flatMap((k) => limites.filter((l) => l.clave === k)).slice(0, AROS_MAX);
    if (fijados.length) return fijados;
  }
  const solos = masApretados(limites);
  // Sin ningún dato (nada conectado todavía) quedan los dos de siempre, con «—»: el riel no cambia de forma.
  return solos.length ? solos : limites.slice(0, AROS_AUTO);
}

// --- Cupo en contexto: qué proveedor y qué ventanas muestran los anillos del riel ---

export type LiderContexto = Pick<Lider, "modelo" | "titulo" | "actividad"> & { cuenta?: string | null; creado?: number };
export type WorkerContexto = Pick<Hilo, "modelo" | "inicio">;

export type EntradaContextoCupo = {
  liderActivo?: LiderContexto | null;
  workerActivo?: WorkerContexto | null;
  lideres?: readonly LiderContexto[];
  workers?: readonly WorkerContexto[];
};

export type ContextoCupo = {
  proveedor: ProveedorCuenta;
  modelo: string | null;
  cuenta: string | null;
};

export type ResultadoAros = {
  proveedor: ProveedorCuenta | null;
  aros: LimiteRiel[];
  sinLimites: boolean;
};

/**
 * Proveedor de cupo que corresponde a un modelo (id de pa/claude o nombre de la barra).
 * «agy:*» y «· por Google» siempre van a Google antes de mirar si el nombre dice Claude o GPT.
 */
export function proveedorDeModelo(modelo: string | null | undefined): ProveedorCuenta | null {
  const m = modelo?.trim().toLowerCase();
  if (!m) return null;
  if (m.startsWith("agy:") || m.includes("por google") || m.includes("by google") || m.startsWith("gemini-") || /\bgemini\b/.test(m)) return "google";
  if (m.startsWith("opencode:") || /\bopencode\b/.test(m)) return "opencode";
  if (m.startsWith("dsh:") || m.startsWith("ollama:") || m.startsWith("local:") || m.startsWith("modelo-local-") || /\bollama\b/.test(m)) return null;
  if (m.startsWith("codex:") || /\b(?:codex|chatgpt|openai)\b/.test(m) || /(?:^|[^a-z])gpt(?:[^a-z]|$)/.test(m)) return "chatgpt";
  if (m.startsWith("claude-") || /(?:^|[^a-z])(?:claude|opus|sonnet|haiku|fable)(?:[^a-z]|$)/.test(m)) return "claude";
  return null;
}

/**
 * Elige qué proveedor mostrar en los anillos del riel según la selección actual:
 * 1) líder seleccionado, 2) worker seleccionado, 3) último turno o worker que arrancó (y Claude como respaldo).
 */
export function elegirContextoCupo(entrada: EntradaContextoCupo): ContextoCupo {
  if (entrada.liderActivo) {
    const m = entrada.liderActivo.modelo || entrada.liderActivo.titulo || null;
    const p = proveedorDeModelo(m);
    if (p) return { proveedor: p, modelo: m, cuenta: entrada.liderActivo.cuenta ?? null };
  }
  if (entrada.workerActivo) {
    const m = entrada.workerActivo.modelo || null;
    const p = proveedorDeModelo(m);
    if (p) return { proveedor: p, modelo: m, cuenta: null };
  }
  let mejorTs = -Infinity;
  let mejor: ContextoCupo | null = null;
  for (const l of entrada.lideres ?? []) {
    const m = l.modelo || l.titulo || null;
    const p = proveedorDeModelo(m);
    const ts = l.actividad || l.creado || 0;
    if (p && ts >= mejorTs) {
      mejorTs = ts;
      mejor = { proveedor: p, modelo: m, cuenta: l.cuenta ?? null };
    }
  }
  for (const w of entrada.workers ?? []) {
    const m = w.modelo || null;
    const p = proveedorDeModelo(m);
    const ts = w.inicio || 0;
    if (p && ts > mejorTs) {
      mejorTs = ts;
      mejor = { proveedor: p, modelo: m, cuenta: null };
    }
  }
  return mejor ?? { proveedor: "claude", modelo: null, cuenta: null };
}

const esGratisOpencodeId = (modelo: string | null | undefined): boolean => {
  if (!modelo) return false;
  const sin = modelo.trim().toLowerCase().replace(/^opencode:/, "");
  return sin.endsWith("-free") || sin === "opencode/big-pickle" || sin === "big-pickle";
};

const ordenVentana = (clave: string): number => (clave.endsWith(":5h") ? 0 : clave.endsWith(":7d") ? 1 : 2);

const grupoModeloGoogle = (modelo: string | null | undefined): string | null => {
  const m = modelo?.trim().toLowerCase() ?? "";
  if (!m) return null;
  if (m.includes("argon")) return ":gemini-4-argon:";
  if (m.includes("hydrogen")) return ":gemini-4-hydrogen:";
  if (m.startsWith("agy:") || m.includes("claude") || m.includes("gpt")) return ":claude-gpt:";
  return null;
};

const sinDatoProveedor = (proveedor: "google" | "chatgpt", ts: number): LimiteRiel[] => {
  const quien = proveedor === "chatgpt" ? t("cu.gc.codex") : "Google";
  const marca = MARCA[proveedor];
  const prefix = proveedor === "chatgpt" ? "chatgpt:" : "google:gemini";
  return (["5h", "7d"] as const).map((id) => ({
    clave: `${prefix}:${id}`,
    proveedor,
    nombre: `${marca} · ${nombreVentanaRiel(id, true)}`,
    quien,
    ventana: nombreVentanaRiel(id),
    v: { pct: null, hasta: 0 },
    semanal: id === "7d",
    ts,
  }));
};

/**
 * Los anillos que muestra el riel: si la persona fijó límites a mano en Ajustes, respeta esos límites;
 * en automático muestra todas las ventanas del proveedor en contexto (empezando por 5 h y semanal),
 * respetando el tope `max` (`AROS_MAX`), o «Free» sin anillos para OpenCode sin límites medidos.
 */
export function arosEnContexto(
  uso: UsoLimites | null | undefined,
  cuentas: readonly CuentaRiel[],
  filas: readonly FilaSusc[],
  entrada: EntradaContextoCupo,
  pref: PrefAros = "auto",
  limitesTodos: readonly LimiteRiel[] = limitesRiel(uso, cuentas, filas),
  max = AROS_MAX,
): ResultadoAros {
  if (pref !== "auto") {
    const fijados = pref.flatMap((k) => limitesTodos.filter((l) => l.clave === k)).slice(0, max);
    if (fijados.length) {
      const provs = new Set(fijados.map((l) => l.proveedor));
      const prov = provs.size === 1 ? (fijados[0].proveedor as ProveedorCuenta) : null;
      return { proveedor: prov, aros: fijados, sinLimites: false };
    }
  }

  const ctx = elegirContextoCupo(entrada);
  const p = ctx.proveedor;

  if (p === "opencode") {
    const conDato = limitesTodos
      .filter((l) => l.proveedor === "opencode" && l.v.pct !== null && !l.clave.endsWith(":marca"))
      .sort((a, b) => ordenVentana(a.clave) - ordenVentana(b.clave));
    if (esGratisOpencodeId(ctx.modelo) || conDato.length === 0) {
      return { proveedor: "opencode", aros: [], sinLimites: true };
    }
    return { proveedor: "opencode", aros: conDato.slice(0, max), sinLimites: false };
  }

  if (p === "claude") {
    const cuenta = (ctx.cuenta ? cuentas.find((c) => c.id === ctx.cuenta) : undefined) ?? cuentas[0];
    if (!cuenta) return { proveedor: "claude", aros: limitesTodos.filter((l) => l.proveedor === "claude").slice(0, max), sinLimites: false };
    const base = [
      ...limitesTodos.filter((l) => l.clave === `claude:${cuenta.id}:5h`),
      ...limitesTodos.filter((l) => l.clave === `claude:${cuenta.id}:7d`),
    ];
    if (cuenta.id === "claude") {
      const mNorm = ctx.modelo?.toLowerCase() ?? "";
      const modelos = limitesTodos
        .filter((l) => l.clave.startsWith("claude:modelo:"))
        .sort((a, b) => {
          const aMatch = mNorm && mNorm.includes(a.quien.toLowerCase()) ? 1 : 0;
          const bMatch = mNorm && mNorm.includes(b.quien.toLowerCase()) ? 1 : 0;
          return bMatch - aMatch || (b.v.pct ?? -1) - (a.v.pct ?? -1);
        });
      base.push(...modelos);
    }
    return { proveedor: "claude", aros: base.slice(0, max), sinLimites: false };
  }

  const delProv = limitesTodos.filter((l) => l.proveedor === p);
  const conDato = delProv.filter((l) => l.v.pct !== null);
  const base = conDato.length ? conDato : delProv.length ? delProv.slice(0, AROS_AUTO) : sinDatoProveedor(p, uso?.ts ?? 0);
  if (p === "chatgpt") {
    const ordenados = [...base].sort((a, b) => ordenVentana(a.clave) - ordenVentana(b.clave));
    return { proveedor: "chatgpt", aros: ordenados.slice(0, max), sinLimites: false };
  }

  // Google: 5 h y semanal de Gemini primero; luego el grupo específico del modelo seleccionado (o el más usado).
  const grupo = grupoModeloGoogle(ctx.modelo);
  const pesoGoogle = (l: LimiteRiel) => {
    if (l.clave.includes(":gemini:")) return 0;
    if (grupo && l.clave.includes(grupo)) return 1;
    return 2;
  };
  const ordenados = [...base].sort(
    (a, b) =>
      pesoGoogle(a) - pesoGoogle(b) ||
      ordenVentana(a.clave) - ordenVentana(b.clave) ||
      (b.v.pct ?? -1) - (a.v.pct ?? -1),
  );
  return { proveedor: "google", aros: ordenados.slice(0, max), sinLimites: false };
}
