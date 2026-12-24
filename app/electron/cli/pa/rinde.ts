// `pa --rinde [--dias N] [--json] [--por tipo|fase|tarea | --rubrica]` (cmd_rinde y cmd_rinde_rubrica de motor/bin/pa): qué rinde
// cada modelo × effort en cada tipo de tarea (o fase, o tarea madre), y cuánto acierta cada fila de la rúbrica, desde medicion.tsv.
// El awk, el sort y el jq del bash pasan a código; los números salen con el mismo formato (`%.0f`, `%.2f` de C y el `print` de awk).
import { sinVentanasAbiertas } from "./ventana.ts";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { type Pa } from "./entorno.ts";
import { datoDeFila, leerCorte } from "./dato-medicion.ts";
import { fijo, imprimirAwk, leerArchivo, registros } from "./medicion.ts";
import { isoSegundos } from "./ramas.ts";
import { canonico, cuentaCanonica } from "./modelo-canonico.ts";

const USO = "uso: pa --rinde [--dias N] [--json] [--por tipo|fase|tarea | --rubrica]";

/** Un número ya formateado que el JSON imprime tal cual (jq conserva el texto de `tonumber`: `1.00` sigue siendo `1.00`). */
class Literal {
  texto: string;
  constructor(t: string) {
    this.texto = t;
  }
}
/** `def n: if . == "" then null else tonumber end`. */
const n = (s: string | undefined): Literal | null => (s === undefined || s === "" ? null : new Literal(s));

/** El JSON con la sangría de jq (2 espacios). */
export function jsonJq(v: unknown, nivel = 0): string {
  const sp = "  ".repeat(nivel + 1);
  const fin = "  ".repeat(nivel);
  if (v instanceof Literal) return v.texto;
  if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => sp + jsonJq(x, nivel + 1)).join(",\n")}\n${fin}]` : "[]";
  if (v && typeof v === "object") {
    const ks = Object.entries(v as Record<string, unknown>);
    return ks.length ? `{\n${ks.map(([k, x]) => `${sp}${JSON.stringify(k)}: ${jsonJq(x, nivel + 1)}`).join(",\n")}\n${fin}}` : "{}";
  }
  return JSON.stringify(v ?? null);
}

/** `date -d "-N days" -Iseconds`. */
function haceDias(dias: number): string {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  return isoSegundos(d);
}

/** Orden de `LC_ALL=C sort` (por bytes de UTF-8; para texto sin astrales, el orden por unidades de código). */
const cmpC = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** `sort -V` (versión) en la locale C: `1`, `1b`, `1c`, `2`, …, `7`, `7b`, `8`, `8b`, `9`, `10`. */
function cmpVersion(a: string, b: string): number {
  const trozos = (s: string) => s.match(/[0-9]+|[^0-9]+/g) ?? [];
  const x = trozos(a);
  const y = trozos(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const p = x[i]!;
    const q = y[i]!;
    const dp = /^[0-9]/.test(p);
    const dq = /^[0-9]/.test(q);
    if (dp && dq) {
      const d = BigInt(p) > BigInt(q) ? 1 : BigInt(p) < BigInt(q) ? -1 : 0;
      if (d) return d;
    } else if (dp !== dq) return dp ? -1 : 1;
    else if (p !== q) return cmpC(p, q);
  }
  return x.length - y.length || cmpC(a, b);
}

const rellenar = (s: string, w: number) => s.padEnd(w);
const izq = (s: string, w: number) => s.padStart(w);

export interface Celda {
  tipo: string;
  modelo: string;
  effort: string;
  cuenta: string;
  n: number;
  dato: number;
  ok: number;
  pis: number;
  pct: string;
  pctPis: string;
  med: string;
  costo: string;
  /** El US$ por éxito: el costo medio dividido por la tasa de acierto (integrada sin retrabajo). */
  exito: string;
  comp: string;
}

/** El cuerpo común del awk: las filas de los últimos días, con una función `v(nombre)` por columna. */
function filasDe(texto: string, desde: string): ((nombre: string) => string)[] {
  const ls = registros(texto);
  if (!ls.length) return [];
  const c: Record<string, number> = {};
  ls[0]!.split("\t").forEach((k, i) => (c[k] = i + 1));
  const salida: ((nombre: string) => string)[] = [];
  for (const l of ls.slice(1)) {
    const f = l.split("\t");
    if (l === "" || f.length < 5 || !/^[0-9]{4}-/.test(f[0]!) || f[0]! < desde) continue;
    salida.push((nombre) => (nombre in c && c[nombre]! <= f.length ? f[c[nombre]! - 1]! : ""));
  }
  return salida;
}

const esNum = (x: string) => /^[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?$/.test(x);
/** `dato` y `ok` de la fila que `v` lee (una lectura cuenta por `bien` o, sin él, por `is_error`; una escritura sin integración que falló también: ver dato-medicion.ts). */
const datoDe = (v: (nombre: string) => string) => datoDeFila({ leer: v("leer") === "1", integrada: v("integrada"), retrabajo: v("retrabajo"), bien: v("bien"), is_error: v("is_error"), corte: v("corte") });

export function celdasPor(texto: string, desde: string, por: string): Celda[] {
  const g = new Map<string, { t: string; m: string; e: string; cu: string; n: number; dato: number; ok: number; pis: number; tur: number[]; usd: number; nu: number; nc: number; comp: number }>();
  for (const v of filasDe(texto, desde)) {
    // terminó cortada por cupo: va aparte (`cortesPor`), no es una corrida del modelo
    if (leerCorte(v("corte")).final) continue;
    let t = v(por);
    if (t === "") t = "~";
    // un solo nombre por modelo (alias, effort pegado al nombre, settings/-/""): divergencia a propósito con el bash congelado
    const can = canonico(v("modelo"), v("effort"), v("fecha"));
    const e = can.effort === "" ? "settings" : can.effort;
    const cu = cuentaCanonica(v("cuenta"));
    const k = [t, can.modelo, e, cu].join("\t");
    let a = g.get(k);
    if (!a) g.set(k, (a = { t, m: can.modelo, e, cu, n: 0, dato: 0, ok: 0, pis: 0, tur: [], usd: 0, nu: 0, nc: 0, comp: 0 }));
    a.n++;
    const d = datoDe(v);
    if (d.dato) {
      a.dato++;
      if (d.ok) a.ok++;
      if (v("pisado") === "1") a.pis++;
    }
    let x = v("num_turns");
    if (esNum(x)) a.tur.push(Number(x));
    x = v("costo_usd");
    if (esNum(x)) {
      a.usd += Number(x);
      a.nu++;
    }
    x = v("compactaciones");
    if (esNum(x)) {
      a.nc++;
      if (Number(x) > 0) a.comp++;
    }
  }
  const celdas: Celda[] = [];
  for (const a of g.values()) {
    const tur = [...a.tur].sort((p, q) => p - q);
    const m = tur.length;
    const med = m === 0 ? "" : imprimirAwk(m % 2 ? tur[(m + 1) / 2 - 1]! : (tur[m / 2 - 1]! + tur[m / 2]!) / 2);
    celdas.push({
      tipo: a.t,
      modelo: a.m,
      effort: a.e,
      cuenta: a.cu,
      n: a.n,
      dato: a.dato,
      ok: a.ok,
      pis: a.pis,
      pct: a.dato ? fijo((100 * a.ok) / a.dato, 0) : "",
      pctPis: a.dato ? fijo((100 * a.pis) / a.dato, 0) : "",
      med,
      costo: a.nu ? fijo(a.usd / a.nu, 2) : "",
      exito: a.nu && a.ok ? fijo(a.usd / a.nu / (a.ok / a.dato), 2) : "",
      comp: a.nc ? fijo((100 * a.comp) / a.nc, 0) : "",
    });
  }
  return celdas.sort((p, q) => cmpC(p.tipo, q.tipo) || cmpC(p.modelo, q.modelo) || cmpC(p.effort, q.effort) || cmpC(p.cuenta, q.cuenta));
}

/** Corridas con dato que tiene que tener un modelo para compararlo por su costo (lo mismo que pide el reparto para creerle al historial). */
const CARO_MIN_N = 5;

/**
 * Lo medido en `tipo` si `modelo` es el que más US$ gasta por corrida ahí, con al menos otro para comparar; "" si no lo es o faltan datos.
 * Suma los efforts y las cuentas de cada modelo. Es sólo el dato: no dice nada de un modelo por su nombre.
 */
export function datoDelMasCaro(texto: string, desde: string, tipo: string, modelo: string): string {
  const g = new Map<string, { dato: number; ok: number; usd: number; n: number }>();
  for (const v of filasDe(texto, desde)) {
    if (v("tipo") !== tipo) continue;
    const d = datoDe(v);
    const usd = v("costo_usd");
    if (!d.dato || !esNum(usd)) continue;
    const m = canonico(v("modelo"), v("effort"), v("fecha")).modelo;
    const a = g.get(m) ?? { dato: 0, ok: 0, usd: 0, n: 0 };
    g.set(m, { dato: a.dato + 1, ok: a.ok + (d.ok ? 1 : 0), usd: a.usd + Number(usd), n: a.n + 1 });
  }
  const medidos = [...g].filter(([, a]) => a.dato >= CARO_MIN_N && a.usd > 0).sort((x, y) => y[1].usd / y[1].n - x[1].usd / x[1].n);
  const caro = medidos[0];
  if (medidos.length < 2 || !caro || caro[0] !== canonico(modelo, "").modelo) return "";
  const dice = ([m, a]: (typeof medidos)[number]) => `${m} salió bien ${a.ok} de ${a.dato} a US$ ${fijo(a.usd / a.n, 2)} por corrida`;
  return `${dice(caro)}; ${dice(medidos.at(-1)!)}`;
}

export interface CorteModelo {
  modelo: string;
  /** Cuántas veces se cortó por cupo. */
  n: number;
  /** De esas, en cuántas la misma corrida siguió (con otro modelo, o con el mismo al volver el cupo). */
  siguio: number;
}

/** Los cortes por cupo de la ventana, por modelo (los más cortados primero): no son dato de rendimiento. */
export function cortesPor(texto: string, desde: string): CorteModelo[] {
  const g = new Map<string, CorteModelo>();
  const sumar = (modelo: string, siguio: number) => {
    const a = g.get(modelo) ?? { modelo, n: 0, siguio: 0 };
    a.n++;
    a.siguio += siguio;
    g.set(modelo, a);
  };
  for (const v of filasDe(texto, desde)) {
    const c = leerCorte(v("corte"));
    for (const m of c.antes) sumar(canonico(m, "", v("fecha")).modelo, 1);
    if (c.final) sumar(canonico(v("modelo"), v("effort"), v("fecha")).modelo, 0);
  }
  return [...g.values()].sort((p, q) => q.n - p.n || cmpC(p.modelo, q.modelo));
}

interface FilaRub {
  fila: string;
  modelo: string;
  effort: string;
  n: number;
  est: number;
  dato: number;
  ok: number;
  pct: string;
}

function filasRubrica(texto: string, desde: string): FilaRub[] {
  const g = new Map<string, FilaRub>();
  for (const v of filasDe(texto, desde)) {
    const f = v("rub_fila");
    if (!/^[0-9]+[a-z]?$/.test(f)) continue;
    let a = g.get(f);
    if (!a) g.set(f, (a = { fila: f, modelo: "", effort: "", n: 0, est: 0, dato: 0, ok: 0, pct: "" }));
    a.n++;
    a.modelo = v("rub_modelo");
    a.effort = v("rub_effort");
    if (v("modelo") === v("rub_modelo")) {
      a.est++;
      const d = datoDe(v);
      if (d.dato) {
        a.dato++;
        if (d.ok) a.ok++;
      }
    }
  }
  for (const a of g.values()) a.pct = a.dato ? fijo((100 * a.ok) / a.dato, 0) : "";
  return [...g.values()].sort((p, q) => cmpVersion(p.fila, q.fila));
}

/** Las funciones que no cuentan para agrupar un FRENÓ (las de 2 letras o menos ya no entran). Las mismas que `frenos_de` del bash. */
const VACIAS = new Set("que los las del por para con una uno unos unas pero como sin sobre entre cuando muy hay fue ser son sus todo esta este estan esto eso ese".split(" "));
/** Los acentos que cuentan como su letra base. */
const ACENTOS: [RegExp, string][] = [
  [/á|Á/g, "a"],
  [/é|É/g, "e"],
  [/í|Í/g, "i"],
  [/ó|Ó/g, "o"],
  [/ú|Ú|ü|Ü/g, "u"],
  [/ñ|Ñ/g, "n"],
];

/** El FRENÓ normalizado: sin acentos ni signos, en minúsculas ASCII, con las palabras separadas por espacios. */
export function normaFreno(s: string): string {
  let t = s;
  for (const [re, r] of ACENTOS) t = t.replace(re, r);
  return t.replace(/[^a-zA-Z0-9]+/g, " ").replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/** Dos grupos de FRENÓ son el mismo si comparten al menos la mitad de sus palabras (Jaccard >= 1/2). */
function parecido(a: Set<string>, b: Set<string>): boolean {
  if (!a.size || !b.size) return false;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return 2 * inter >= a.size + b.size - inter;
}

export interface FrenoGrupo {
  proyecto: string;
  n: number;
  freno: string;
}

/**
 * `frenos_de` + el sort y el top 3 de cmd_rinde (bash): los FRENÓ de la ventana por proyecto. Un FRENÓ entra en el primer grupo de su
 * proyecto con el mismo texto normalizado o con el que comparte la mitad de sus palabras; el texto del grupo es el primero que llegó.
 * Sale, por proyecto (en C), los 3 grupos más frecuentes (por n, y después por texto).
 */
export function frenosPor(texto: string, desde: string): FrenoGrupo[] {
  const grupos: { proyecto: string; texto: string; norm: string; pal: Set<string>; n: number }[] = [];
  for (const v of filasDe(texto, desde)) {
    const proyecto = v("proyecto");
    const freno = v("freno");
    if (proyecto === "" || freno === "") continue;
    const norm = normaFreno(freno);
    const pal = new Set(norm.split(" ").filter((w) => w.length >= 3 && !VACIAS.has(w)));
    const g = grupos.find((x) => x.proyecto === proyecto && (x.norm === norm || parecido(pal, x.pal)));
    if (g) g.n++;
    else grupos.push({ proyecto, texto: freno, norm, pal, n: 1 });
  }
  const orden = [...grupos].sort((a, b) => cmpC(a.proyecto, b.proyecto) || b.n - a.n || cmpC(a.texto, b.texto));
  const salida: FrenoGrupo[] = [];
  let p: string | null = null;
  let k = 0;
  for (const g of orden) {
    if (g.proyecto !== p) {
      p = g.proyecto;
      k = 0;
    }
    if (++k <= 3) salida.push({ proyecto: g.proyecto, n: g.n, freno: g.texto });
  }
  return salida;
}

/** `pa --rinde`. */
export function cmdRinde(pa: Pa, args: string[]): number {
  let dias = "30";
  let json = false;
  let por = "tipo";
  let rub = false;
  for (let i = 0; i < args.length; ) {
    const a = args[i]!;
    if (a === "--dias") {
      dias = args[i + 1] ?? "";
      i += 2;
    } else if (a === "--json") {
      json = true;
      i++;
    } else if (a === "--por") {
      por = args[i + 1] ?? "";
      i += 2;
    } else if (a === "--rubrica") {
      rub = true;
      i++;
    } else {
      pa.io.err(`${USO}\n`);
      return 2;
    }
  }
  if (!/^[0-9]+$/.test(dias)) {
    pa.io.err(`${USO}  (N = días, un número)\n`);
    return 2;
  }
  if (!/^(tipo|fase|tarea)$/.test(por)) {
    pa.io.err(`${USO}  (--por: tipo, fase o tarea, no '${por}')\n`);
    return 2;
  }
  if (rub && por !== "tipo") {
    pa.io.err("pa: --rubrica no se combina con --por: agrupa por fila de la tabla.\n");
    return 2;
  }
  const f = path.join(pa.state, "medicion.tsv");
  const texto = sinVentanasAbiertas(existsSync(f) && statSync(f).isFile() ? leerArchivo(f) ?? "" : "", pa.state, pa.env);
  const desde = haceDias(Number(dias));
  return rub
    ? salidaRubrica(pa, dias, desde, json, filasRubrica(texto, desde))
    : salidaPor(pa, dias, desde, json, por, celdasPor(texto, desde, por), frenosPor(texto, desde), sustitucionesDe(pa, Number(dias)), cortesPor(texto, desde));
}

interface Sustitucion {
  de: string;
  a: string;
  n: number;
}

/** Las sustituciones de claude-* por agy de la ventana (`reparto --registrar` las anota en sustituciones.jsonl), contadas por de → a y ordenadas. */
export function sustitucionesDe(pa: Pa, dias: number): Sustitucion[] {
  const f = path.join(pa.env.REPARTO_STATE || path.join(pa.state, "reparto"), "sustituciones.jsonl");
  let texto = "";
  try {
    texto = readFileSync(f, "utf8");
  } catch {
    return [];
  }
  const desde = Date.now() / 1000 - dias * 86400;
  const cuenta = new Map<string, Sustitucion>();
  for (const linea of texto.split("\n")) {
    let j: { ts?: unknown; de?: unknown; a?: unknown };
    try {
      j = JSON.parse(linea) as typeof j;
    } catch {
      continue;
    }
    if (!j || typeof j !== "object" || Array.isArray(j)) continue;
    const t = typeof j.ts === "string" ? Date.parse(j.ts) / 1000 : NaN;
    if (!((Number.isFinite(t) ? t : 0) >= desde)) continue;
    const de = typeof j.de === "string" ? j.de : "";
    const a = typeof j.a === "string" ? j.a : "";
    const k = `${de}\u0000${a}`;
    const x = cuenta.get(k);
    if (x) x.n++;
    else cuenta.set(k, { de, a, n: 1 });
  }
  return [...cuenta.values()].sort((x, y) => (x.de < y.de ? -1 : x.de > y.de ? 1 : x.a < y.a ? -1 : x.a > y.a ? 1 : 0));
}

function salidaPor(pa: Pa, dias: string, desde: string, json: boolean, por: string, celdas: Celda[], frenos: FrenoGrupo[], sustituciones: Sustitucion[], cortes: CorteModelo[]): number {
  // La columna `pisado` (la pisó otra corrida en paralelo) sólo aparece si hay alguna corrida pisada en la ventana.
  const conPisado = celdas.some((c) => c.pis > 0);
  if (json) {
    pa.io.out(
      `${jsonJq({
        version: 1,
        dias: new Literal(String(Number(dias))),
        desde,
        por,
        celdas: celdas.map((c) => ({
          [por]: c.tipo === "~" ? "?" : c.tipo,
          modelo: c.modelo,
          effort: c.effort,
          cuenta: c.cuenta === "" ? null : c.cuenta,
          n: n(String(c.n)),
          con_dato: n(String(c.dato)),
          ok: n(String(c.ok)),
          pct_ok: n(c.pct),
          ...(conPisado ? { pisado: n(String(c.pis)), pct_pisado: n(c.pctPis) } : {}),
          turnos_mediana: n(c.med),
          costo_medio_usd: n(c.costo),
          pct_compacto: n(c.comp),
          usd_por_exito: n(c.exito),
        })),
        frenos: frenos.map((f) => ({ proyecto: f.proyecto, n: f.n, freno: f.freno })),
        ...(sustituciones.length ? { sustituciones: sustituciones.map((x) => ({ de: x.de, a: x.a, n: new Literal(String(x.n)) })) } : {}),
        ...(cortes.length ? { cortes: cortes.map((x) => ({ modelo: x.modelo, n: x.n, siguio: x.siguio })) } : {}),
      })}\n`,
    );
    return 0;
  }
  const salirCortes = () => {
    if (!cortes.length) return;
    pa.io.out(`cortes por cupo · últimos ${dias} días · no cuentan en ok% · siguió = la misma corrida continuó con otro modelo o al volver el cupo\n`);
    pa.io.out(`${rellenar("modelo", 34)} ${izq("n", 4)} ${izq("siguió", 7)}\n`);
    for (const x of cortes) pa.io.out(`${rellenar(x.modelo, 34)} ${izq(String(x.n), 4)} ${izq(String(x.siguio), 7)}\n`);
  };
  if (!celdas.length && cortes.length) {
    salirCortes();
    return 0;
  }
  if (!celdas.length) {
    pa.io.out(`pa: ninguna corrida en los últimos ${dias} días.\n`);
    return 0;
  }
  pa.io.out(
    "últimos " +
      dias +
      " días · ok% = integrada sin retrabajo (en lecturas: terminó sin error, o `bien`), sobre las que ya tienen dato (pa --bien-auto)" +
      (conPisado ? " · pis% = pisadas por otra corrida en paralelo" : "") +
      " · turnos = mediana · US$ = costo medio · US$/éxito = costo por cada corrida integrada sin retrabajo · comp% = compactaron\n",
  );
  const anchos = conPisado ? [15, 18, 8, 4, 5, 5, 5, 7, 8, 9, 6] : [15, 18, 8, 4, 5, 5, 7, 8, 9, 6];
  const fila = (a: string[]) => a.map((x, i) => (i < 3 ? rellenar(x, anchos[i]!) : izq(x, anchos[i]!))).join(" ") + "\n";
  pa.io.out(fila(conPisado ? [por, "modelo", "effort", "n", "dato", "ok%", "pis%", "turnos", "US$", "US$/éxito", "comp%"] : [por, "modelo", "effort", "n", "dato", "ok%", "turnos", "US$", "US$/éxito", "comp%"]));
  for (const c of celdas) {
    const base = [c.tipo === "~" ? "?" : c.tipo, c.cuenta ? `${c.modelo}@${c.cuenta}` : c.modelo, c.effort, String(c.n), String(c.dato), c.pct || "-"];
    const resto = [c.med || "-", c.costo || "-", c.exito || "-", c.comp || "-"];
    pa.io.out(fila(conPisado ? [...base, c.pctPis || "-", ...resto] : [...base, ...resto]));
  }
  if (frenos.length) {
    pa.io.out(`frenos por proyecto · últimos ${dias} días · los parecidos van juntos; top 3 por proyecto\n`);
    pa.io.out(`${rellenar("proyecto", 15)} ${izq("n", 4)}  freno\n`);
    for (const f of frenos) pa.io.out(`${rellenar(f.proyecto, 15)} ${izq(String(f.n), 4)}  ${f.freno}\n`);
  } else {
    pa.io.out(`pa: ningún FRENÓ anotado en los últimos ${dias} días.\n`);
  }
  if (sustituciones.length) {
    pa.io.out(`sustituciones de claude-* por agy · últimos ${dias} días · había más cupo libre allá (pa --exacto las evita)\n`);
    pa.io.out(`${rellenar("de", 30)} ${rellenar("a", 38)} ${izq("n", 4)}\n`);
    for (const x of sustituciones) pa.io.out(`${rellenar(x.de, 30)} ${rellenar(x.a, 38)} ${izq(String(x.n), 4)}\n`);
  }
  salirCortes();
  return 0;
}

function salidaRubrica(pa: Pa, dias: string, desde: string, json: boolean, filas: FilaRub[]): number {
  if (json) {
    pa.io.out(
      `${jsonJq({
        version: 1,
        dias: new Literal(String(Number(dias))),
        desde,
        por: "rubrica",
        filas: filas.map((a) => ({
          fila: a.fila === "" ? null : /^[0-9]+$/.test(a.fila) ? new Literal(String(Number(a.fila))) : a.fila,
          modelo_estimado: a.modelo === "" ? null : a.modelo,
          effort_estimado: a.effort === "" ? null : a.effort,
          n: n(String(a.n)),
          con_modelo_estimado: n(String(a.est)),
          con_dato: n(String(a.dato)),
          ok: n(String(a.ok)),
          pct_acierto: n(a.pct),
        })),
      })}\n`,
    );
    return 0;
  }
  if (!filas.length) {
    pa.io.out(`pa: ninguna corrida con rúbrica (pa <proy> --rubrica '…') en los últimos ${dias} días.\n`);
    return 0;
  }
  pa.io.out("últimos " + dias + " días · est = corrieron con el modelo que daba la fila · acierto% = integrada sin retrabajo con ese modelo, sobre las que ya tienen dato (pa --bien-auto)\n");
  const fila = (a: string[]) => `${rellenar(a[0]!, 5)} ${rellenar(a[1]!, 34)} ${rellenar(a[2]!, 8)} ${izq(a[3]!, 4)} ${izq(a[4]!, 4)} ${izq(a[5]!, 5)} ${izq(a[6]!, 8)}\n`;
  pa.io.out(fila(["fila", "modelo estimado", "effort", "n", "est", "dato", "acierto%"]));
  for (const a of filas) pa.io.out(fila([a.fila, a.modelo || "-", a.effort || "-", String(a.n), String(a.est), String(a.dato), a.pct || "-"]));
  return 0;
}
