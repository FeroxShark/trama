// Pagar workers de Claude con los créditos de API que trae el plan (Max: US$ 100 por ciclo, sin acumular). Apagado de fábrica.
//
// Cómo se paga: `claude -p` con una clave de la organización de Console vinculada al plan cuenta como Agent SDK y lo cubren los créditos
// (https://support.claude.com/en/articles/17154008). El worker corre acá, con sus archivos; los chats interactivos no pasan por acá.
//
// La clave (`TRAMA_CREDITOS_CLAUDE_KEY`) se lee SÓLO de claves.env, nunca del entorno, y le llega a Claude Code por un `apiKeyHelper`
// puesto en el `--settings` de esa corrida (motor/hooks/clave-creditos.mjs): no va en el argv ni en el entorno que heredan los comandos.
//
// Freno: cada llamada lleva `--max-budget-usd` y reserva ese monto en un libro con candado; al terminar se cambia por lo que costó. Lo
// gastado más lo reservado nunca pasa de `TOPE_CICLO_USD`. El libro cuenta sólo lo que gastó `pa`, no otros usos de la misma organización.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tomar } from "../base/lock.ts";
import { comillasShell } from "../hooks.ts";
import type { Plataforma } from "../../rutas.ts";
import type { Env, Io } from "./entorno.ts";
import { Modelos } from "./modelos.ts";
import { clavesEnv } from "./motores/chequeo.ts";

export const CLAVE_CREDITOS = "TRAMA_CREDITOS_CLAUDE_KEY";
/** De los US$ 100 quedan 5 de margen: `--max-budget-usd` corta después de pasarse, por lo que cueste un turno. */
export const TOPE_CICLO_USD = 95;
/** Lo que reserva una llamada sin `--max-budget-usd` del jefe. */
export const TOPE_CORRIDA_USD = 10;
/** Con menos libre que esto no se arranca: no alcanza ni para leer la tarea. */
export const MINIMO_USD = 1;
/**
 * Lo gastado se cuenta SIEMPRE en los últimos 31 días: en cualquier ventana así, a lo sumo el tope (ningún ciclo lo pasa). El
 * `creditosClaudeDia` lo escribe la persona y Trama no puede comprobarlo: si fuera posterior al día real, contar desde él dejaría afuera
 * gasto del ciclo de verdad. Sirve para decir cuándo se renuevan y para levantar el corte por saldo, nunca para dejar de contar.
 */
export const VENTANA_MS = 31 * 86_400_000;

export type ModoCreditos = "nunca" | "cuando-no-alcance" | "siempre";
/** Lo que hace falta saber de la máquina (un `Pa` sirve). */
export type Ctx = { env: Env; home: string; plat: Plataforma; state: string; io: Io };

type Corte = { motivo: "saldo" | "clave"; t: number; marca: number };
export type Libro = {
  cargos: { usd: number; t: number; id: string }[];
  reservas: Record<string, { usd: number; t: number; pid: number; id: string }>;
  corte?: Corte;
};

const modelosDe = (x: Ctx) => new Modelos(x.env, x.io, x.home, x.plat);
export const modoCreditos = (x: Ctx): ModoCreditos => modelosDe(x).creditosClaude();

export const archivoLibro = (state: string) => path.join(state, "creditos-claude.json");
/** Queda desde la primera vez que se escribe el libro: si después el libro no está, no es que no se gastó, es que se perdió. */
export const marcaLibro = (state: string) => path.join(state, "creditos-claude.marca");

/** La clave, sólo de claves.env, o "". */
export function claveCreditos(x: Ctx): string {
  let v = "";
  try {
    for (const l of readFileSync(clavesEnv(x.env, x.plat), "utf8").split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?TRAMA_CREDITOS_CLAUDE_KEY\s*=\s*(.*?)\s*$/.exec(l);
      if (m) v = m[1]!.replace(/^(["'])(.*)\1$/, "$2");
    }
  } catch {
    return "";
  }
  return /^[A-Za-z0-9._~+/=:-]+$/.test(v) ? v : "";
}

const marcaClaves = (x: Ctx): number => {
  try {
    return statSync(clavesEnv(x.env, x.plat)).mtimeMs;
  } catch {
    return 0;
  }
};

/**
 * Desde cuándo cuenta el ciclo. Con día de renovación (1..31; en un mes más corto, el último): el ciclo nuevo vale recién al otro día,
 * y lo gastado ese día cuenta en los dos (no se sabe a qué hora se renueva: se peca de prudente). Sin día, los últimos 31 días.
 */
export function desdeCiclo(dia: number | null, ahora: number): number {
  if (dia === null) return ahora - VENTANA_MS;
  const a = new Date(ahora);
  for (let atras = 0; ; atras++) {
    const y = a.getUTCFullYear();
    const m = a.getUTCMonth() - atras;
    const d = Math.min(dia, new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
    const inicio = Date.UTC(y, m, d);
    if (ahora >= inicio + 86_400_000) return inicio;
  }
}

const vivo = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** El libro; vacío si nunca hubo, null si no se entiende o se perdió (entonces no se gasta: no se sabe cuánto va). */
export function leerLibro(state: string): Libro | null {
  const f = archivoLibro(state);
  if (!existsSync(f)) return existsSync(marcaLibro(state)) ? null : { cargos: [], reservas: {} };
  try {
    const j = JSON.parse(readFileSync(f, "utf8")) as Libro;
    const bien = (v: { usd?: unknown; t?: unknown }) => typeof v?.usd === "number" && Number.isFinite(v.usd) && v.usd >= 0 && typeof v.t === "number";
    if (!Array.isArray(j.cargos) || !j.cargos.every(bien) || !j.reservas || typeof j.reservas !== "object" || !Object.values(j.reservas).every(bien)) return null;
    return j;
  } catch {
    return null;
  }
}

/** Un libro vacío en lugar del que se perdió o se rompió (queda al lado, como `.roto`). Si se lee bien, no se toca. */
export async function reiniciarLibro(x: Ctx): Promise<boolean> {
  mkdirSync(x.state, { recursive: true });
  const archivo = archivoLibro(x.state);
  const lock = await tomar(archivo, { plat: x.plat, env: x.env, esperarMs: 30_000 }).catch(() => null);
  if (!lock) return false;
  try {
    if (leerLibro(x.state)) return true;
    if (existsSync(archivo)) renameSync(archivo, `${archivo}.roto`);
    writeFileSync(archivo, JSON.stringify({ cargos: [], reservas: {} }));
    writeFileSync(marcaLibro(x.state), "");
    return true;
  } finally {
    await lock.liberar();
  }
}

export type Cuenta = { gastado: number; reservado: number; libre: number; corte: Corte | null };

/** Desde cuándo cuenta lo gastado: lo más viejo entre los últimos 31 días y el ciclo según el día (que puede sumar un día, nunca sacar). */
export const desdeConteo = (dia: number | null, ahora: number): number => Math.min(ahora - VENTANA_MS, desdeCiclo(dia, ahora));

/** Las cuentas. Una reserva de un `pa` muerto cuenta como gastada entera: no se sabe cuánto fue. */
export function cuentaDe(x: Ctx, libro: Libro, ahora = Date.now()): Cuenta {
  const dia = modelosDe(x).creditosClaudeDia();
  const desde = desdeConteo(dia, ahora);
  let gastado = 0;
  let reservado = 0;
  for (const c of libro.cargos) if (c.t >= desde) gastado += c.usd;
  for (const r of Object.values(libro.reservas)) {
    if (vivo(r.pid)) reservado += r.usd;
    else if (r.t >= desde) gastado += r.usd;
  }
  const k = libro.corte;
  // se levanta al cambiar claves.env; el de saldo, además, con el ciclo siguiente
  const corte = k && k.marca === marcaClaves(x) && (k.motivo === "clave" || k.t >= desdeCiclo(dia, ahora)) ? k : null;
  return { gastado, reservado, libre: Math.max(0, TOPE_CICLO_USD - gastado - reservado), corte };
}

async function conLibro<T>(x: Ctx, f: (l: Libro) => T): Promise<T | null> {
  mkdirSync(x.state, { recursive: true });
  const archivo = archivoLibro(x.state);
  const lock = await tomar(archivo, { plat: x.plat, env: x.env, esperarMs: 30_000 }).catch(() => null);
  if (!lock) return null;
  try {
    const libro = leerLibro(x.state);
    if (!libro) return null;
    const ahora = Date.now();
    for (const [k, r] of Object.entries(libro.reservas))
      if (!vivo(r.pid)) {
        libro.cargos.push({ usd: r.usd, t: r.t, id: r.id });
        delete libro.reservas[k];
      }
    libro.cargos = libro.cargos.filter((c) => c.t > ahora - 2 * VENTANA_MS);
    const out = f(libro);
    const tmp = `${archivo}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(libro) + "\n", { mode: 0o600 });
    renameSync(tmp, archivo);
    // después del libro: cortado en el medio, queda el libro sin marca (se repone en la próxima) y nunca la marca sin libro
    if (!existsSync(marcaLibro(x.state))) writeFileSync(marcaLibro(x.state), "", { mode: 0o600 });
    return out;
  } finally {
    await lock.liberar().catch(() => {});
  }
}

const usd = (n: number) => `US$ ${n.toFixed(2)}`;

/** ¿La corrida `id` tiene plata apartada ahora mismo? (`pa --estado`) */
export const pagaConCreditos = (state: string, id: string): boolean => Object.values(leerLibro(state)?.reservas ?? {}).some((r) => r.id === id && vivo(r.pid));

/** Lo que mandaría la clave (o la llamada) a otro lado, si algún settings de Claude o el entorno lo pone; "" si nada. */
export function desvio(env: Env, archivos: string[]): string {
  const MAL = /^(ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL)|CLAUDE_CODE_USE_(BEDROCK|VERTEX|FOUNDRY))$/;
  for (const k of ["CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"]) if (env[k]) return `${k} en el entorno`;
  for (const f of archivos) {
    let e: unknown;
    try {
      e = (JSON.parse(readFileSync(f, "utf8")) as { env?: unknown }).env;
    } catch {
      continue;
    }
    const k = e && typeof e === "object" ? Object.entries(e).find(([n, v]) => MAL.test(n) && v)?.[0] : undefined;
    if (k) return `${k} en ${f}`;
  }
  return "";
}

/** Los settings de Claude Code que pueden meterse en una corrida: los de su cuenta y los del proyecto. */
export const settingsDe = (configClaude: string, carpeta: string): string[] => [
  path.join(configClaude, "settings.json"),
  path.join(carpeta, ".claude", "settings.json"),
  path.join(carpeta, ".claude", "settings.local.json"),
];

/** Por qué no se puede pagar con créditos ahora ("" = se puede). No mira el modo ni reserva nada. */
export function porQueNo(x: Ctx, settings: string[] = []): string {
  if (!claveCreditos(x)) return `no hay ${CLAVE_CREDITOS} en ${clavesEnv(x.env, x.plat)}`;
  const d = desvio(x.env, settings);
  if (d) return `hay ${d}, que mandaría el pago a otro lado`;
  const libro = leerLibro(x.state);
  if (!libro) return `falta o no se entiende ${archivoLibro(x.state)} y no se sabe cuánto va gastado`;
  return sinLugar(cuentaDe(x, libro));
}

const sinLugar = (c: Cuenta): string =>
  c.corte
    ? c.corte.motivo === "saldo"
      ? "la API dijo que no queda saldo (se prueba de nuevo el ciclo que viene o al cambiar claves.env)"
      : "la API rechazó la clave (se prueba de nuevo al cambiar claves.env)"
    : c.libre < MINIMO_USD
      ? `ya van ${usd(c.gastado)} gastados y ${usd(c.reservado)} reservados de ${usd(TOPE_CICLO_USD)} del ciclo`
      : "";

/**
 * Antes de frenar o encolar una corrida de Claude porque al plan no le entra: ¿la pueden pagar los créditos de API? Si sí, marca `l.sinPlan`
 * (y se lo deja al hijo de `--async`). Con los créditos apagados (lo de fábrica) es siempre false y nada cambia. La plata se aparta recién
 * al arrancar (`prepararPago`).
 */
export function pagarConCreditos(x: Ctx, l: { sinPlan?: boolean; async?: boolean }, modelo: string): boolean {
  if (!/^claude-/i.test(modelo) || modoCreditos(x) === "nunca" || porQueNo(x)) return false;
  if (!l.sinPlan) x.io.err(`pa: al plan no le entra con ${modelo}: se paga con los créditos de API.\n`);
  l.sinPlan = true;
  if (l.async) x.env.PA_CREDITOS_CLAUDE = "1";
  return true;
}

export type Reserva = { llave: string; usd: number; clave: string };

/** Aparta lo que puede costar una llamada (`--max-budget-usd`): lo pedido o `TOPE_CORRIDA_USD`, sin pasar lo libre. */
export async function reservar(x: Ctx, id: string, pedido: string, settings: string[] = []): Promise<Reserva | { no: string }> {
  const antes = porQueNo(x, settings);
  if (antes) return { no: antes };
  const clave = claveCreditos(x);
  const llave = `${id}-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const r = await conLibro(x, (libro): Reserva | { no: string } => {
    const c = cuentaDe(x, libro);
    const no = sinLugar(c);
    if (no) return { no };
    const monto = Math.floor(Math.min(Number(pedido) > 0 ? Number(pedido) : TOPE_CORRIDA_USD, c.libre) * 100) / 100;
    // un `--max-budget-usd 0` podría leerse como «sin tope»
    if (!(monto >= 0.01)) return { no: "el tope de la llamada es menor que US$ 0,01" };
    libro.reservas[llave] = { usd: monto, t: Date.now(), pid: process.pid, id };
    return { llave, usd: monto, clave };
  });
  return r ?? { no: "no pude tomar el libro de gasto" };
}

/** Cambia la reserva por lo que costó (`null`: no se sabe, va entera) y, si falló por saldo o clave, corta los créditos. */
export async function liquidar(x: Ctx, r: Reserva, costo: number | null, corte: Corte["motivo"] | null = null): Promise<number> {
  const va = costo !== null && Number.isFinite(costo) && costo >= 0 ? costo : r.usd;
  await conLibro(x, (libro) => {
    const reserva = libro.reservas[r.llave];
    libro.cargos.push({ usd: va, t: Date.now(), id: reserva?.id ?? r.llave });
    delete libro.reservas[r.llave];
    if (corte) libro.corte = { motivo: corte, t: Date.now(), marca: marcaClaves(x) };
  });
  return va;
}

/** ¿Falló por saldo o por la clave? Sólo para una llamada que ya falló: `texto` es su error, no lo que escribió el modelo. */
export function errorDeCreditos(texto: string): Corte["motivo"] | null {
  if (/credit balance( is)? too low|insufficient (credits?|balance|funds)|billing_error|(reached|exceeded) your (specified )?(workspace )?API usage limits|spend limit/i.test(texto)) return "saldo";
  if (/invalid (x-)?api[- ]?key|authentication_error|permission_error|invalid authentication|API Error: 40[13]\b|apiKeyHelper|organization has been disabled|Please run \/login/i.test(texto)) return "clave";
  return null;
}

/** La regla de permisos de Claude Code que deja claves.env fuera de Read, Grep, Glob y de los comandos que reconoce. La guardia de los workers va aparte. */
export function reglaClaves(env: Env, plat: Plataforma): string {
  let claves = clavesEnv(env, plat);
  // Con unidad (C:\…) las barras son `\` aunque el plat no sea win32 (un path.join del host Windows): Claude Code quiere //c/Users/…
  if (plat === "win32" || /^[A-Za-z]:[\\/]/.test(claves)) claves = claves.replace(/\\/g, "/");
  return `Read(//${claves.replace(/^([A-Za-z]):/, (_m, l: string) => l.toLowerCase()).replace(/^\//, "")})`;
}

/** El settings de la corrida con la clave por `apiKeyHelper`, la API oficial fija y claves.env fuera del alcance de Read. */
export function settingsConCreditos(x: Ctx, settings: string, o: { hooks: string; node?: string }): string {
  const barra = (p: string) => (x.plat === "win32" ? p.replace(/\\/g, "/") : p);
  const claves = barra(clavesEnv(x.env, x.plat));
  const plataforma = x.plat === "win32" ? "win32" : "linux";
  const node = barra(o.node ?? "node");
  const s = JSON.parse(settings) as { apiKeyHelper?: string; env?: Record<string, string>; permissions?: { deny?: string[] } };
  s.apiKeyHelper = `${/[\s'"]/.test(node) ? comillasShell(node, plataforma) : node} ${comillasShell(`${barra(o.hooks)}/clave-creditos.mjs`, plataforma)} ${comillasShell(claves, plataforma)}`;
  s.env = { ...s.env, ANTHROPIC_BASE_URL: "https://api.anthropic.com" };
  s.permissions = { ...s.permissions, deny: [...new Set([...(s.permissions?.deny ?? []), reglaClaves(x.env, x.plat)])] };
  return JSON.stringify(s);
}

/** Por las dudas: si la clave quedó en la salida o en los errores de la llamada, se tapa. */
export function taparClave(clave: string, archivos: string[]): void {
  for (const f of archivos) {
    try {
      const t = readFileSync(f, "utf8");
      if (clave && t.includes(clave)) writeFileSync(f, t.split(clave).join("[clave tapada]"));
    } catch {
      /* no está */
    }
  }
}

const MODO_EN_PALABRAS: Record<ModoCreditos, string> = {
  nunca: "apagados",
  "cuando-no-alcance": "sólo cuando al plan no le entra la tarea",
  siempre: "para todos los workers de Claude",
};

/** Lo que dicen `pa --estado` y `reparto --cupos`; "" con los créditos apagados y nada gastado (como si no existieran). */
export function textoCreditos(x: Ctx): string {
  const modo = modoCreditos(x);
  const libro = leerLibro(x.state);
  if (!libro) return modo === "nunca" ? "" : `Créditos de API: falta o no se entiende ${archivoLibro(x.state)}; no se usan.`;
  const c = cuentaDe(x, libro);
  if (modo === "nunca" && !c.gastado && !c.reservado) return "";
  const dia = modelosDe(x).creditosClaudeDia();
  const periodo = `en los últimos 31 días${dia === null ? "" : ` (se renuevan el ${dia})`}`;
  const reservado = c.reservado ? `, ${usd(c.reservado)} apartados por workers corriendo` : "";
  const no = modo === "nunca" ? "" : !claveCreditos(x) ? `no hay ${CLAVE_CREDITOS} en claves.env` : sinLugar(c);
  return `Créditos de API (${MODO_EN_PALABRAS[modo]}): ${usd(c.gastado)} gastados ${periodo}${reservado}; quedan ${usd(c.libre)} de ${usd(TOPE_CICLO_USD)}.${no ? ` Ahora no se usan: ${no}.` : ""}`;
}

/** Lo mismo para `reparto --cupos --json`, o null. */
export function datosCreditos(x: Ctx): { modo: ModoCreditos; gastado: number; reservado: number; libre: number; texto: string } | null {
  const texto = textoCreditos(x);
  if (!texto) return null;
  const libro = leerLibro(x.state);
  // sin libro no se sabe cuánto va: nada libre, no «todo libre»
  const c = libro ? cuentaDe(x, libro) : { gastado: 0, reservado: 0, libre: 0 };
  return { modo: modoCreditos(x), gastado: c.gastado, reservado: c.reservado, libre: c.libre, texto };
}

/** Variables que le ganan a `apiKeyHelper` o cambian a dónde va: se sacan del entorno del claude que paga con créditos. */
export const ENV_FUERA = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY"];

export type Pago = {
  /** El argv de la llamada, con la clave por `apiKeyHelper` y su tope. */
  args: string[];
  tope: number;
  /** Anota lo que costó la llamada que terminó con `rc` (`out`: su JSON, `err`: su stderr). */
  terminar(o: { rc: number; out: string; err: string }): Promise<{ usd: number; corte: "saldo" | "clave" | null; topeAlcanzado: boolean }>;
};

type Salida = { total_cost_usd?: unknown; is_error?: unknown; result?: unknown; errors?: unknown; subtype?: unknown };

/** Arma la llamada que paga con créditos, o dice por qué no se puede. */
export async function prepararPago(x: Ctx, o: { id: string; args: string[]; settings: string[]; hooks: string; node?: string }): Promise<Pago | { no: string }> {
  const args = [...o.args];
  const iS = args.lastIndexOf("--settings");
  if (iS < 0) return { no: "la llamada no lleva --settings" };
  const iB = args.lastIndexOf("--max-budget-usd");
  const r = await reservar(x, o.id, iB >= 0 ? args[iB + 1]! : "", o.settings);
  if ("no" in r) return r;
  args[iS + 1] = settingsConCreditos(x, args[iS + 1]!, o);
  if (iB >= 0) args[iB + 1] = String(r.usd);
  else args.push("--max-budget-usd", String(r.usd));
  return {
    args,
    tope: r.usd,
    async terminar({ rc, out, err }) {
      taparClave(r.clave, [out, err]);
      let j: Salida | null = null;
      try {
        j = JSON.parse(readFileSync(out, "utf8")) as Salida;
      } catch {
        j = null;
      }
      let cola = "";
      if (rc !== 0) {
        try {
          cola = readFileSync(err, "utf8").slice(-4000);
        } catch {
          /* sin stderr */
        }
      }
      const falla = rc !== 0 || j?.is_error === true;
      const corte = falla ? errorDeCreditos(`${j?.is_error === true ? String(j.result ?? "") : ""}\n${j?.errors ? JSON.stringify(j.errors) : ""}\n${cola}`) : null;
      // sin JSON no se sabe cuánto fue (va la reserva entera); 127 es que claude ni arrancó
      const costo = typeof j?.total_cost_usd === "number" ? j.total_cost_usd : rc === 127 ? 0 : null;
      const va = await liquidar(x, r, costo, corte);
      return { usd: va, corte, topeAlcanzado: j?.subtype === "error_max_budget_usd" };
    },
  };
}
