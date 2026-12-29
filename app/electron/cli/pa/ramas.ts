// `pa <proyecto> --ramas | --ramas-podar | --integrar <id> [--tests] | --descartar <id>` y `pa --descartar <id>`: port de cmd_ramas, cmd_integrar,
// cmd_descartar y cmd_descartar_id de motor/bin/pa (mismos mensajes, mismos códigos, mismo integradas.tsv y eventos.jsonl).
// Integrar = rebase de la rama del worker sobre el HEAD del tree principal adentro de un puesto de pa, y ff-only en el tree
// principal; nunca fuerza nada (79 lo sucio del tree principal choca, 80 el rebase choca, 83 symlink peligroso, 86 la corrida dejó
// trabajo sin commitear, 93 los tests dieron rojo, 75 algo ocupado, 74 la rama está frenada con `--no-integrar`: freno.ts).
//
// Los candados son los de base/lock.ts con las mismas rutas de `lock/` que el bash como clave: interoperan entre `pa` de TS, no con
// el flock del bash (la etapa 11 cambia todo junto).
import { baseDeRama, baseSinEntrar, desdePropio } from "./base-rama.ts";
import { refrescarDeId } from "./sesion.ts";
import { registrarIntegracion } from "./registro.ts";
import { spawn } from "node:child_process";
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { agregarLinea } from "../base/archivo.ts";
import { esEjecutable, enPath } from "../base/buscar.ts";
import { entornoCmd } from "../../binario.ts";
import { prefijoDe } from "./programas.ts";
import { esPrincipal } from "../base/principal.ts";
import { correr, matarArbol, pidDeRunning } from "../base/proc.ts";
import { tomar, type Lock } from "../base/lock.ts";
import { registroProyectos } from "../../rutas.ts";
import { resolverProyecto } from "../proyecto-ruta.ts";
import { pidCorridaVivo } from "./corridas.ts";
import { VAR_CORRIDA } from "./procesos-corrida.ts";
import { decisionEsNada } from "./decision-nada.ts";
import { estadoAuditoria } from "./auditoria.ts";
import { decirMotivos, sensibleEntre } from "./sensible.ts";
import { avisoClaves, clavesNuevas, commiteables, parcheEnRama, rescatesDeRama, rescatesSueltos, soltarRescates } from "./rescate.ts";
import { frenoDe, frenos, ponerFreno, RC_FRENADA, sacarFreno, type Freno } from "./freno.ts";
import { instalarTrasIntegrar } from "./instalar.ts";
import { avisarFalta, jefeNombre, prologo, Salida, salir, v, type Env, type Io, type Pa } from "./entorno.ts";
import { mismaRuta, podarRamasVaciasDeProyecto } from "./worktrees.ts";
import { sinSesionReal, taparPortales } from "../../sesion-prueba.ts";
import { tomarTurno } from "../../turno.ts";
import {
  adoptarHuerfanas,
  aMedias,
  archivosCon,
  asegurarWorktree,
  commitearHuerfano,
  commitsPendientes,
  comoQ,
  conIdentidad,
  contar,
  desenlazarCaches,
  dijoGit,
  enlazarCaches,
  existeRama,
  fijarProyecto,
  g,
  gOk,
  gs,
  leerCampo,
  limpiarBuild,
  lockDePuesto,
  porqueNoMover,
  puestoDeRuta,
  puestoLibre,
  PUESTO_INTEGRAR,
  soltarRebaseDeIntegrar,
  realpathM,
  rutaPorcelain,
  sinGuardarQueChoca,
  slugDe,
  suciosDe,
  tomarGit,
  tomarLock,
  worktrees,
  wtDePuesto,
  wtDeRama,
  workerVivoEn,
  adentroDe,
  type Proy,
} from "./ramas-base.ts";

const soltar = async (...ls: (Lock | null | undefined)[]) => {
  for (const l of ls) await l?.liberar();
};

/** Cuánto espera `--integrar` por el puesto reservado de integrar, si hay otro `--integrar` corriendo (ms). */
const esperaIntegrar = (pa: Pa): number => {
  const s = v(pa.env, "PA_INTEGRAR_ESPERA_S", "60");
  return /^[0-9]+$/.test(s) ? Number(s) * 1000 : 60_000;
};

/** `date -Iseconds` (hora local con su desvío, `+00:00`). */
export function isoSegundos(d = new Date()): string {
  const p = (n: number) => String(Math.abs(n)).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  return (
    `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` +
    `${off < 0 ? "-" : "+"}${p(Math.trunc(off / 60))}:${p(off % 60)}`
  );
}

// ---------------------------------------------------------------- registry

type FilaRegistry = Record<string, unknown>;
const jqR = (v: unknown) => (v === undefined || v === null || v === false ? "" : typeof v === "string" ? v : JSON.stringify(v));

/** `registry_por_slug`: el campo del proyecto del registry cuyo path da ese slug ("" si no está). */
export function registryPorSlug(pa: Pa, slug: string, campo: string): string {
  const reg = registroProyectos(pa.env, pa.home, pa.plat);
  let ps: FilaRegistry[] = [];
  try {
    const j = JSON.parse(readFileSync(reg, "utf8")) as { projects?: unknown };
    if (Array.isArray(j?.projects)) ps = j.projects as FilaRegistry[];
  } catch {
    return "";
  }
  for (const p of ps) {
    let r = jqR(p?.path);
    if (!r) continue;
    if (r.startsWith("~")) r = pa.home + r.slice(1);
    if (esArchivo(r)) r = path.dirname(r);
    if (slugDe(realpathM(r)) === slug) return jqR(p?.[campo]);
  }
  return "";
}
function esArchivo(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

/** `nombre_registry`: el nombre del registry de ese slug, o el slug. */
export const nombreRegistry = (pa: Pa, slug: string) => registryPorSlug(pa, slug, "name") || slug;
/**
 * `tests_registry`: el `tests` del registry (un comando), o "". Campos opcionales por plataforma (`tests_windows`, `tests_linux`): si
 * el de esta plataforma existe manda; si no, vale `tests` (el de siempre). `--integrar --tests` lo corre con `bash -c` en Linux y con
 * `cmd.exe /c` en Windows (ver `correrTests`), así que un `tests` único tiene que andar en las dos shells (`npm test`, `node x.mjs`).
 */
export const testsRegistry = (pa: Pa, slug: string) =>
  registryPorSlug(pa, slug, pa.plat === "win32" ? "tests_windows" : "tests_linux") || registryPorSlug(pa, slug, "tests");

// ---------------------------------------------------------------- integradas.tsv y eventos.jsonl

export const INTEGRADAS_HEADER = "fecha\tid\tproyecto\trama\trama_ppal\thead_antes\thead_despues\tcommits\tauto\taccion";
const integradasDe = (pa: Pa) => path.join(pa.state, "integradas.tsv");

/** `evento`: una línea JSON en eventos.jsonl. Nunca rompe. */
export async function evento(pa: Pa, tipo: string, id: string, proyecto: string, rc?: string | number): Promise<void> {
  const o: Record<string, unknown> = { version: 1, ts: Math.floor(Date.now() / 1000), tipo, id, proyecto };
  if (rc !== undefined && rc !== "") o.rc = typeof rc === "number" ? rc : /^-?[0-9]+(\.[0-9]+)?$/.test(rc) ? Number(rc) : rc;
  try {
    await agregarLinea(path.join(pa.state, "eventos.jsonl"), JSON.stringify(o));
  } catch {
    /* nunca rompe a pa */
  }
}

/** `anotar_integrada`: una fila en integradas.tsv (y el evento de integrar / revertir). */
export async function anotarIntegrada(
  pa: Pa,
  f: { id: string; proyecto: string; rama: string; ramaPpal: string; antes: string; despues: string; commits: number | string; accion: string },
): Promise<void> {
  if (f.accion === "integrada") await evento(pa, "integrar", f.id, f.proyecto);
  else if (f.accion === "revertida") await evento(pa, "revertir", f.id, f.proyecto);
  const auto = pa.env.PA_AUTO === "1" ? "1" : "0";
  const arch = integradasDe(pa);
  mkdirSync(pa.state, { recursive: true });
  const l = await tomar(arch, { esperarMs: 10_000, plat: pa.plat, env: pa.env }).catch(() => null);
  try {
    if (!l) throw new Error("ocupado");
    let vacio = true;
    try {
      vacio = statSync(arch).size === 0;
    } catch {
      /* no existe */
    }
    if (vacio) appendFileSync(arch, INTEGRADAS_HEADER + "\n");
    appendFileSync(arch, [isoSegundos(), f.id, f.proyecto, f.rama, f.ramaPpal, f.antes, f.despues, String(f.commits), auto, f.accion].join("\t") + "\n");
  } catch {
    pa.io.err(`pa: OJO: no pude anotar ${f.id} en ${arch}.\n`);
  } finally {
    await l?.liberar();
  }
  // La bitácora del líder dueño de la corrida (`pa --sesion`): pasa de «espera integración» a «integrado».
  await refrescarDeId(pa, f.proyecto, f.id);
}

/** `fila_integrada`: la última fila de ese id (los campos), o null. */
export function filaIntegrada(pa: Pa, id: string): string[] | null {
  let t: string;
  try {
    t = readFileSync(integradasDe(pa), "utf8");
  } catch {
    return null;
  }
  let f: string[] | null = null;
  t.split("\n").forEach((l, i) => {
    if (i === 0 || !l) return;
    const c = l.split("\t");
    if (c[1] === id) f = c;
  });
  return f;
}

/** `ya_resuelta`: true si ya está integrada (lo dice por stdout); si se revirtió o descartó lo aclara por stderr y da false. */
export function yaResuelta(pa: Pa, id: string): boolean {
  const f = filaIntegrada(pa, id);
  if (!f) return false;
  const acc = f[9] ?? "";
  if (acc === "integrada") {
    pa.io.out(`pa: ${id} ya integrada (¿desde la app?): ${f[3] ?? ""} entró a ${f[4] ?? ""} el ${f[0] ?? ""}.\n`);
    return true;
  }
  if (acc === "revertida") pa.io.err(`pa: ${id} se integró y después se revirtió (pa --revertir); no hay rama que integrar.\n`);
  else if (acc === "descartada") pa.io.err(`pa: ${id} se descartó; no hay rama que integrar.\n`);
  return false;
}

/** Igualdad de dos rutas resolviendo symlinks (y sin distinguir mayúsculas en Windows). */
function mismaRutaReal(pa: Pa, a: string, b: string): boolean {
  return pa.plat === "win32" ? mismaRuta(pa, a, b) : realpathM(a) === realpathM(b);
}

/** Commits marcados como `descartada` en integradas.tsv (para no integrar por error el HEAD suelto que dejó `--descartar`). */
function commitsDescartados(pa: Pa): Set<string> {
  const s = new Set<string>();
  let t: string;
  try {
    t = readFileSync(integradasDe(pa), "utf8");
  } catch {
    return s;
  }
  t.split("\n").forEach((l, i) => {
    if (i === 0 || !l) return;
    const c = l.split("\t");
    if (c[9] === "descartada" && c[6]) s.add(c[6]);
  });
  return s;
}

/** El puesto de `t` leído de `.corrida`, `.hilo` o `.puesto` (aunque `.corrida` ya se haya borrado al integrar); "" si fue `aca` o no se sabe. */
function puestoConocido(x: Proy, t: string): string {
  for (const ext of [".corrida", ".hilo"]) {
    const f = path.join(x.dir, `${t}${ext}`);
    if (!existsSync(f)) continue;
    const p = leerCampo(f, "puesto") || puestoDeRuta(x, leerCampo(f, "ruta_trabajo"));
    if (p && p !== "aca") return p;
  }
  const pf = path.join(x.dir, `${t}.puesto`);
  if (existsSync(pf)) {
    try {
      const p = readFileSync(pf, "utf8").trim();
      if (p && p !== "aca") return p;
    } catch {
      /* ilegible */
    }
  }
  return "";
}

/**
 * Busca un worktree de `pa` en HEAD suelto con commits que le faltan al tree principal (p. ej. un `--seguir --id <t>` que dejó
 * commits en el worktree después de que la app ya había integrado la rama). Prioriza el puesto conocido de `t`; si no consta, busca
 * un puesto suelto cuyo HEAD descienda del commit integrado (`fila[6]`). Descarta commits que ya pertenezcan a otra rama o hayan
 * sido descartados con `--descartar`.
 */
async function buscarWtDetached(x: Proy, t: string, rama: string, fila: string[] | null): Promise<{ wt: string; head: string } | null> {
  const headPpal = await gs(x, x.ruta, ["rev-parse", "HEAD"]);
  if (!headPpal) return null;
  const wts = await worktrees(x, x.ruta);
  const descartados = commitsDescartados(x.pa);
  const sirve = async (w: { ruta: string; head?: string; detached: boolean }, exigirAncestro?: string): Promise<boolean> => {
    if (!w.detached || !w.head) return false;
    if (puestoDeRuta(x, w.ruta) === "aca") return false;
    if (descartados.has(w.head)) return false;
    if ((await contar(x, x.ruta, `${headPpal}..${w.head}`)) <= 0) return false;
    if (!(await gOk(x, x.ruta, ["merge-base", headPpal, w.head]))) return false;
    const otras = (await gs(x, x.ruta, ["for-each-ref", "--contains", w.head, "--format=%(refname:short)", "refs/heads"]))
      .split("\n")
      .filter((b) => b && b !== rama);
    if (otras.length > 0) return false;
    if (exigirAncestro && !(await gOk(x, x.ruta, ["merge-base", "--is-ancestor", exigirAncestro, w.head]))) return false;
    return true;
  };
  const conocido = puestoConocido(x, t);
  const wtConocido = conocido ? wtDePuesto(x, conocido) : "";
  if (wtConocido) {
    const w = wts.find((item) => mismaRutaReal(x.pa, item.ruta, wtConocido));
    if (w && (await sirve(w))) return { wt: w.ruta, head: w.head! };
  }
  const ancestro = fila?.[9] === "integrada" ? (fila[6] ?? "") : "";
  if (ancestro && (await gOk(x, x.ruta, ["rev-parse", "-q", "--verify", `${ancestro}^{commit}`]))) {
    for (const w of wts) {
      if (wtConocido && mismaRutaReal(x.pa, w.ruta, wtConocido)) continue;
      if (await sirve(w, ancestro)) return { wt: w.ruta, head: w.head! };
    }
  }
  return null;
}

// ---------------------------------------------------------------- tablero y empuje (nunca rompen ni demoran)

/** `decision_es_nada` (decision-nada.ts). */
export { decisionEsNada };

/** Cómo empieza, en stderr y en el `.log` de la corrida, el aviso de una pregunta que `tablero` guardó y no pudo mandar al celular. */
const SIN_CELULAR = "pa: la pregunta #";
const NO_MANDADA = "quedó guardada pero NO se mandó al celular";

/** De lo que `tablero` dijo por stderr, sólo las preguntas que no salieron al celular: una línea cada una. */
export function avisoSinCelular(errores: string): string {
  return errores
    .split(/\r?\n/)
    .filter((l) => l.startsWith("tablero: #") && l.includes(NO_MANDADA))
    .map((l) => `${SIN_CELULAR}${l.slice("tablero: #".length)}\n`)
    .join("");
}

/** Lo mismo, sacado del `.log` de una corrida `--async`: ahí quedó su stderr, que el que espera no ve. */
export function avisoSinCelularDeLog(log: string): string {
  try {
    const l = readFileSync(log, "utf8").split(/\r?\n/).filter((x) => x.startsWith(SIN_CELULAR) && x.includes(NO_MANDADA));
    return l.map((x) => `${x}\n`).join("");
  } catch {
    return "";
  }
}

/** `tablero_mudo`: corre bin/tablero con tope y sin stdin; de su stderr sólo pasa `avisoSinCelular`. Con un PA_STATE de mentira y sin TABLERO_DIR no se llama. */
export async function tableroMudo(pa: Pa, topeS: number, args: string[]): Promise<boolean> {
  const tb = prefijoDe(pa, "tablero", pa.env.PA_TABLERO, pa.env.PA_TABLERO || path.join(pa.bin, "tablero"));
  if (!pa.env.TABLERO_DIR && pa.env.PA_STATE) return false;
  if (!esEjecutable(tb[tb.length - 1]!, pa.plat)) {
    avisarFalta(pa, "tablero (las DECISION y los SIGUE no entran al tablero)", tb[tb.length - 1]!);
    return false;
  }
  const r = await correr(tb[0]!, [...tb.slice(1), ...args], { env: entornoCmd(tb, pa.env), timeoutMs: topeS * 1000, killAfterMs: 1000, plat: pa.plat });
  const aviso = avisoSinCelular(r.errores);
  if (aviso) pa.io.err(aviso);
  return r.codigo === 0;
}

/** `sigue_al_tablero`: el SIGUE de la corrida (o de sus --seguir) que acaba de entrar, al tablero. */
export async function sigueAlTablero(x: Proy, id: string, head: string): Promise<void> {
  let r = "";
  for (const h of archivosCon(x.dir, ".hilo")) {
    let t: string;
    try {
      t = readFileSync(h, "utf8");
    } catch {
      continue;
    }
    const f = path.basename(h).slice(0, -".hilo".length);
    let o = "";
    let sg = "";
    for (const l of t.split("\n")) {
      if (l.startsWith("origen=")) o = l.slice(7);
      else if (l.startsWith("sigue=")) sg = l.slice(6);
    }
    if (sg !== "" && (f === id || o === id)) r = sg;
  }
  if (r && !decisionEsNada(r)) await tableroMudo(x.pa, 5, ["sigue", x.slug, r, "--head", head]).catch(() => false);
}

/**
 * La herramienta que empuja `main` al remoto: la del motor (`bin/repos-empujar`) o, si el motor no la trae, la que esté en el PATH
 * (`~/.local/bin`, etc.): `repos-empujar` no es del repo (vive en la instalación del dueño), así que buscarlo sólo en el motor lo
 * daba por perdido y `main` no se empujaba nunca. `PA_EMPUJAR` (otra ruta) gana.
 */
export function rutaEmpujar(pa: Pa): string {
  if (pa.env.PA_EMPUJAR) return pa.env.PA_EMPUJAR;
  const delMotor = path.join(pa.bin, "repos-empujar");
  if (esEjecutable(delMotor, pa.plat)) return delMotor;
  return enPath("repos-empujar", [path.join(pa.home, ".local", "bin")], pa.env, pa.plat) ?? delMotor;
}

/** `empujar_main`: después de integrar, `main` al remoto configurado por bin/repos-empujar (con tope; nunca frena). */
export async function empujarMain(x: Proy, ruta: string): Promise<void> {
  const { pa } = x;
  const emp = rutaEmpujar(pa);
  const hay = esEjecutable(emp, pa.plat);
  let remotos = v(pa.env, "PA_EMPUJE_REMOTOS");
  let etq = v(pa.env, "PA_EMPUJE_ETIQUETA");
  if (!remotos) {
    const cfg = pa.env.TRAMA_EMPUJE || path.join(pa.env.XDG_CONFIG_HOME || path.join(pa.home, ".config"), "trama", "empuje.json");
    let j: { remotos?: unknown; etiqueta?: unknown };
    try {
      j = JSON.parse(readFileSync(cfg, "utf8")) as typeof j;
    } catch {
      return;
    }
    remotos = (Array.isArray(j?.remotos) ? j.remotos : []).filter((r): r is string => typeof r === "string").join(" ");
    if (!etq && typeof j?.etiqueta === "string") etq = j.etiqueta;
  }
  if (!remotos) return;
  if (!hay) {
    // hay remotos configurados y no está la herramienta: main no se empuja (que se vea, no que quede en silencio)
    if (!pa.env.PA_STATE || pa.env.PA_EMPUJAR) avisarFalta(pa, "repos-empujar (main no se empuja al remoto)", emp);
    return;
  }
  let tope = Number(v(pa.env, "PA_EMPUJE_MAX", "10"));
  if (!/^[0-9]+$/.test(v(pa.env, "PA_EMPUJE_MAX", "10")) || tope <= 0) tope = 10;
  const rs = new Set((await gs(x, ruta, ["remote"])).split("\n"));
  if (!remotos.split(/\s+/).some((r) => r && rs.has(r))) return;
  etq ||= "Remoto";
  // con un PA_STATE de mentira su estado cae ahí adentro y, sin TABLERO_DIR, no anota en el tablero (como tablero_mudo)
  const env: Env = { ...pa.env, REPOS_EMPUJAR_TABLERO: pa.env.PA_TABLERO || path.join(pa.bin, "tablero") };
  if (pa.env.PA_STATE) {
    env.REPOS_EMPUJAR_STATE = pa.env.REPOS_EMPUJAR_STATE || path.join(pa.state, "repos-empujar");
    if (!pa.env.TABLERO_DIR) env.REPOS_EMPUJAR_TABLERO = "/no-hay-tablero";
  }
  const r = await correr(emp, ["--repo", ruta, "--tope", String(tope)], { env, timeoutMs: (tope + 5) * 1000, killAfterMs: 2000, plat: pa.plat });
  if (r.codigo === 124 || r.codigo === 137) {
    pa.io.out(`— ${etq}: el empuje de main no terminó en ${tope}s; queda para la próxima pasada de repos-empujar.\n`);
    return;
  }
  for (const l of (r.salida + r.errores).split("\n")) if (l) pa.io.out(`— ${etq}: ${l}\n`);
}

// ---------------------------------------------------------------- --ramas

export type RamaPendiente = { id: string; rama: string; n: number; subject: string };

/** `ramas_sin_integrar`: las corridas con rama propia (sin `origen=`) que tienen commits que le faltan al tree principal. */
export async function ramasSinIntegrar(x: Proy, dir = x.dir): Promise<RamaPendiente[]> {
  const r: RamaPendiente[] = [];
  for (const c of archivosCon(dir, ".corrida")) {
    if (leerCampo(c, "origen")) continue;
    const rama = leerCampo(c, "rama");
    // el repo del proyecto, no `ruta_trabajo`: el puesto pudo haberlo quitado `--limpiar` y la rama sigue
    const repo = x.ruta;
    if (!rama || !(await existeRama(x, repo, rama))) continue;
    const n = await commitsPendientes(x, repo, rama);
    if (n <= 0) continue;
    r.push({ id: path.basename(c).slice(0, -".corrida".length), rama, n, subject: await gs(x, repo, ["log", "-1", "--format=%s", rama]) });
  }
  return r;
}

/** Las corridas con commits propios cuya rama sigue existiendo pero ya está entera en el tree principal (nadie la borró). Sólo mira. */
async function ramasEnteras(x: Proy): Promise<{ c: string; id: string; r: string }[]> {
  const enteras: { c: string; id: string; r: string }[] = [];
  for (const c of archivosCon(x.dir, ".corrida")) {
    if (leerCampo(c, "origen")) continue;
    const r = leerCampo(c, "rama");
    const b = leerCampo(c, "base");
    const repo = x.ruta;
    if (!r || !b || !(await existeRama(x, repo, r))) continue;
    if ((await contar(x, repo, `${b}..${r}`)) <= 0) continue;
    if ((await commitsPendientes(x, repo, r)) !== 0) continue;
    enteras.push({ c, id: path.basename(c).slice(0, -".corrida".length), r });
  }
  return enteras;
}

/** `podar_integradas`: borra (con `branch -d`) las ramas que ya están enteras en el tree principal. Cuántas borró, o null si git está ocupado. */
export async function podarIntegradas(x: Proy, esperarMs?: number): Promise<number | null> {
  const lg = await tomarGit(x, esperarMs);
  if (!lg) return null;
  let n = 0;
  try {
    for (const { c, r } of await ramasEnteras(x)) {
      if (rescatesDeRama(x.dir, r).length) {
        x.pa.io.err(`pa: ${r} ya está entera, pero quedó trabajo suyo en un parche: no la borro. Lo dice pa ${comoQ(x.proyecto)} --integrar ${path.basename(c).slice(0, -".corrida".length)}\n`);
        continue;
      }
      const wr = await wtDeRama(x, r);
      if (wr) {
        const p = puestoDeRuta(x, wr);
        if (p === "aca") continue;
        if (!(await puestoLibre(x, p))) continue;
        await g(x, wr, ["checkout", "-q", "--detach"]);
      }
      if (await gOk(x, x.ruta, ["branch", "-q", "-d", r])) {
        rmSync(c, { force: true });
        n++;
        x.pa.io.out(`pa: borré ${r}: ya estaba entera en el tree principal.\n`);
      } else {
        x.pa.io.err(`pa: ${r} parece integrada pero \`git branch -d\` se negó a borrarla. No la fuerzo: mirala a mano.\n`);
      }
    }
  } finally {
    await lg.liberar();
  }
  return n;
}

/** `--ramas-podar`: borra las ramas ya enteras en el tree principal y las vacías de corridas muertas (nunca con `-D`, nunca la de un worker vivo). */
export async function cmdRamasPodar(x: Proy): Promise<number> {
  const integradas = await podarIntegradas(x, 5_000);
  if (integradas === null) {
    x.pa.io.err(`pa: el candado de git de '${x.slug}' está ocupado (otro --integrar/--descartar o un worker arrancando). No borré nada; reintentá.\n`);
    return 75;
  }
  const vacias = await podarRamasVaciasDeProyecto({ ...x, ts: "" }, { esperarGitMs: 5_000 });
  for (const r of vacias) x.pa.io.out(`pa: borré ${r}: no tenía commits.\n`);
  if (!integradas && !vacias.length) x.pa.io.out(`pa: '${x.slug}' no tiene ramas para podar.\n`);
  return 0;
}

/** `--ramas`: sólo lista, nunca borra una rama ni una `.corrida` (la poda es `--ramas-podar`). */
export async function cmdRamas(x: Proy): Promise<number> {
  await adoptarHuerfanas(x);
  const pend = await ramasSinIntegrar(x);
  const fs = frenos(x.dir);
  for (const p of pend) {
    const f = fs.find((y) => y.rama === p.rama || y.id === p.id);
    const que = f ? `FRENADA, no integrar: ${f.motivo}. Sacar el freno: pa ${comoQ(x.proyecto)} --no-integrar ${p.id} --sacar` : `integrar: pa ${comoQ(x.proyecto)} --integrar ${p.id}`;
    x.pa.io.out(`${p.id}  ${p.n} commit(s) sin integrar  ${p.subject}  (${que})\n`);
  }
  if (!pend.length) x.pa.io.out(`pa: '${x.slug}' no tiene ramas sin integrar.\n`);
  let vacias = "";
  for (const c of archivosCon(x.dir, ".corrida")) {
    if (leerCampo(c, "origen")) continue;
    const r = leerCampo(c, "rama");
    const b = leerCampo(c, "base");
    const repo = x.ruta;
    if (!r || !b || !(await existeRama(x, repo, r))) continue;
    if ((await gs(x, repo, ["rev-list", "--count", `${b}..${r}`])) === "0") vacias += ` ${path.basename(c).slice(0, -".corrida".length)}`;
  }
  if (vacias) x.pa.io.out(`pa: además hay rama(s) sin commits (no cambiaron nada); se tiran con pa '${x.proyecto}' --descartar <id>:${vacias}\n`);
  const enteras = await ramasEnteras(x);
  if (enteras.length) x.pa.io.out(`pa: además hay rama(s) ya enteras en el tree principal; se borran con pa '${x.proyecto}' --ramas-podar: ${enteras.map((e) => e.id).join(" ")}\n`);
  for (const s of rescatesSueltos(x.dir)) x.pa.io.out(`pa: además quedó trabajo sin commitear guardado aparte${s.rama ? ` (estaba en '${s.rama}')` : ""}, no sé de qué corrida: ${s.guardado}. Cuando no haga falta, borralo.\n`);
  return 0;
}

// ---------------------------------------------------------------- --integrar

/** `symlinks_peligrosos`: los symlinks que la rama agrega o modifica con destino absoluto, fuera del repo o encima de un dir ignorado. */
export async function symlinksPeligrosos(x: Proy, ruta: string, base: string, rama: string): Promise<string[]> {
  const r: string[] = [];
  for (const l of (await gs(x, ruta, ["diff", "--raw", base, rama])).split("\n")) {
    const tab = l.indexOf("\t");
    if (tab < 0) continue;
    const p = l.slice(tab + 1);
    if (!p) continue;
    const [, modoNew, , hashNew, status] = l.slice(0, tab).split(/\s+/);
    if (modoNew !== "120000" || (status !== "A" && status !== "M")) continue;
    const destino = await gs(x, ruta, ["cat-file", "-p", hashNew ?? ""]);
    if (destino.startsWith("/") || path.isAbsolute(destino)) {
      r.push(`${p}\tdestino absoluto (${destino})`);
      continue;
    }
    const abs = realpathM(path.join(ruta, path.dirname(p), destino));
    if (!abs || !adentroDe(abs, ruta)) {
      r.push(`${p}\tsale del repo (${destino})`);
      continue;
    }
    let esDirP = false;
    try {
      esDirP = statSync(path.join(ruta, p)).isDirectory();
    } catch {
      /* no existe */
    }
    if (esDirP && (await gOk(x, ruta, ["check-ignore", "-q", "--", p]))) r.push(`${p}\tpisaría un directorio gitignoreado del tree principal`);
  }
  return r;
}

/** Corre `cmd` (el `tests` del registry) en `cwd` con la salida a `log`. Linux/macOS: `bash -c` (como el original); Windows: cmd.exe. Devuelve el rc (124 si se pasó). */
export function correrTests(cmd: string, cwd: string, log: string, topeS: number, env: Env, plat: Pa["plat"]): Promise<number> {
  return new Promise((resolve) => {
    let fd: number;
    try {
      fd = openSync(log, "w");
    } catch {
      return resolve(1);
    }
    const [exe, args] = plat === "win32" ? [env.ComSpec || env.COMSPEC || "cmd.exe", ["/d", "/s", "/c", cmd]] : ["bash", ["-c", cmd]];
    let agotado = false;
    let t: NodeJS.Timeout | undefined;
    let tKill: NodeJS.Timeout | undefined;
    let tFin: NodeJS.Timeout | undefined;
    const fin = (rc: number) => {
      clearTimeout(t);
      clearTimeout(tKill);
      clearTimeout(tFin);
      try {
        closeSync(fd);
      } catch {
        /* ya cerrado */
      }
      resolve(agotado ? 124 : rc);
    };
    const h = spawn(exe!, args as string[], { cwd, env: env as NodeJS.ProcessEnv, stdio: ["ignore", fd, fd], detached: plat !== "win32", windowsHide: true, windowsVerbatimArguments: plat === "win32" });
    h.once("error", () => fin(127));
    h.once("close", (code, senal) => fin(code ?? (senal === "SIGTERM" ? 143 : 128)));
    if (h.pid) {
      const pid = h.pid;
      // Un test que ignora TERM no puede dejar la integración colgada (y el puesto tomado): tras PA_TESTS_KILL_S (10) va KILL al grupo,
      // y si ni así cierra la salida, se da por vencido (124) a los 2 s. En Windows `matarArbol` ya es `taskkill /F`.
      const killS = Number(env.PA_TESTS_KILL_S) > 0 ? Number(env.PA_TESTS_KILL_S) : 10;
      t = setTimeout(() => {
        agotado = true;
        matarArbol(pid, "SIGTERM", { plat });
        tKill = setTimeout(() => {
          matarArbol(pid, "SIGKILL", { plat });
          tFin = setTimeout(() => fin(124), 2000);
        }, killS * 1000);
      }, topeS * 1000);
    }
  });
}

function ultimasLineas(archivo: string, n: number): string[] {
  try {
    const ls = readFileSync(archivo, "utf8").replace(/\n$/, "").split("\n");
    return ls.slice(-n);
  } catch {
    return [];
  }
}

/** El entorno de `--integrar --tests`: HOME y XDG_* de prueba adentro de `base`, sin camino a la sesión real. Lo de compilar sigue. */
export function aislarEnv(env: Env, base: string): Env {
  const real = env.HOME ?? "";
  const home = path.join(base, "home");
  const run = path.join(base, "run");
  mkdirSync(home, { recursive: true });
  mkdirSync(run, { recursive: true, mode: 0o700 });
  const e: Env = sinSesionReal({ ...env, XDG_RUNTIME_DIR: run }, run);
  // Un bus de D-Bus que levante la prueba tampoco abre el portal del escritorio.
  taparPortales(run, path.join(home, ".local", "share"));
  for (const [k, rel] of [["CARGO_HOME", ".cargo"], ["RUSTUP_HOME", ".rustup"], ["GIT_CONFIG_GLOBAL", ".gitconfig"]] as const)
    if (real && !e[k] && existsSync(path.join(real, rel))) e[k] = path.join(real, rel);
  return {
    ...e,
    HOME: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
  };
}

/** `[cd <dir> &&] npm test`: el único `tests` del registry que se sabe cambiar por un script de npm equivalente. */
const NPM_TEST = /^\s*(?:cd\s+(["']?)([\w@./-]+)\1\s*&&\s*)?npm\s+(?:run\s+)?(?:test|t)\s*$/;

/**
 * Qué corre `--integrar --tests` en `wt` (la rama ya rebaseada). Si el `tests` del registry es un `npm test` y ese package.json tiene:
 *  · `check:rapido`: los chequeos globales baratos, que van antes y frenan ahí;
 *  · `check:changed`: los tests de lo que tocó la rama, en vez de la suite entera (salvo `completos`, `--tests-completos`).
 * Con cualquier otro comando, o sin esos scripts, no se puede saber qué corresponde: va el `tests` del registry entero.
 * Los dos scripts reciben en `PA_INTEGRAR_BASE` el commit del tree principal contra el que comparar.
 */
export function planDeTests(wt: string, tests: string, completos = false): { rapido: string; tests: string } {
  const m = NPM_TEST.exec(tests);
  if (!m) return { rapido: "", tests };
  let scripts: Record<string, unknown>;
  try {
    scripts = (JSON.parse(readFileSync(path.join(wt, m[2] ?? ".", "package.json"), "utf8")) as { scripts?: Record<string, unknown> }).scripts ?? {};
  } catch {
    return { rapido: "", tests };
  }
  const npm = (script: string) => `${m[2] ? `cd ${m[2]} && ` : ""}npm run -s ${script}`;
  return {
    rapido: scripts["check:rapido"] ? npm("check:rapido") : "",
    tests: scripts["check:changed"] && !completos ? npm("check:changed") : tests,
  };
}

/** ¿Alguna de estas rutas entra en el build de app/dist-electron? */
export const tocaDistElectron = (tocados: string[]): boolean => tocados.some((f) => /^app\/(electron\/|(tsconfig\.electron|package|package-lock)\.json$)/.test(f));

/**
 * Un repo con app/ (Trama) recompila su dist-electron al integrar: así los pa de la línea de comandos (motor/bin/pa, reparto, tablero,
 * cuentas) corren ya lo que entró. Sin app/tsconfig.electron.json no hace nada. Es silenciosa si anda; si tsc falla, scripts/
 * asegurar-cli.mjs lo avisa por stderr y el --integrar sigue (lo integrado ya está en la rama principal).
 */
export function recompilarDistElectron(ruta: string): Promise<void> {
  const helper = path.join(ruta, "app", "scripts", "asegurar-cli.mjs");
  if (!existsSync(path.join(ruta, "app", "tsconfig.electron.json")) || !existsSync(helper)) return Promise.resolve();
  return new Promise((resolver) => {
    // process.execPath puede ser Electron (pa --integrar desde la app): ELECTRON_RUN_AS_NODE lo hace correr como node
    const h = spawn(process.execPath, [helper, "--recompilar"], { cwd: ruta, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
    h.once("error", () => resolver());
    h.once("close", () => resolver());
  });
}

/** La rama de una corrida, por lo que dejó anotado (`.corrida`, `.hilo`); "" si no tiene o no se sabe. */
const ramaDeCorrida = (x: Proy, t: string): string => leerCampo(path.join(x.dir, `${t}.corrida`), "rama") || leerCampo(path.join(x.dir, `${t}.hilo`), "rama");

/** `--no-integrar <id> "<motivo>"`: nadie integra esa rama (ni a mano ni sola) hasta `--no-integrar <id> --sacar`. */
export async function cmdNoIntegrar(x: Proy, t: string, o: { motivo?: string; sacar?: boolean } = {}): Promise<number> {
  const { io } = x.pa;
  const motivo = (o.motivo ?? "").replace(/\s+/g, " ").trim();
  const uso = `pa ${comoQ(x.proyecto)} --no-integrar <id> "<motivo>"   (y para deshacerlo: --no-integrar <id> --sacar)`;
  if (!/^[0-9A-Za-z][0-9A-Za-z._-]*$/.test(t) || (o.sacar ? motivo !== "" : motivo === "")) {
    io.err(o.sacar && motivo ? `pa: --sacar no lleva motivo. Uso: ${uso}\n` : `pa: --no-integrar quiere el id de la corrida y el motivo. Uso: ${uso}\n`);
    return 2;
  }
  const rama = ramaDeCorrida(x, t);
  if (o.sacar) {
    // Lo que quedó en un parche (rescate.ts) se suelta aparte: quien saca un freno puesto a mano puede no saber que además falta eso.
    const sacado = sacarFreno(x.dir, { rama, id: t });
    const parches = rama ? rescatesDeRama(x.dir, rama) : [];
    if (sacado && parches.length) {
      await evento(x.pa, "sacar-freno", t, x.slug);
      io.out(`pa: saqué el freno puesto a mano de ${rama} de '${x.slug}', pero queda otro: hay trabajo sin commitear en ${parches.map((p) => p.parche).join(", ")}\n`);
      io.out(`    Si ya está o no hace falta, corré lo mismo otra vez: pa ${comoQ(x.proyecto)} --no-integrar ${t} --sacar\n`);
      return 0;
    }
    if (!sacado && !(rama && (await soltarRescates(x.dir, rama)))) {
      io.err(`pa: la rama de la corrida '${t}' de '${x.slug}' no está frenada.\n`);
      return 1;
    }
    await evento(x.pa, "sacar-freno", t, x.slug);
    io.out(`pa: saqué el freno de ${rama || t} de '${x.slug}': ya se puede integrar.\n`);
    return 0;
  }
  if (!rama || !(await existeRama(x, x.ruta, rama))) {
    io.err(`pa: la corrida '${t}' de '${x.slug}' no tiene una rama que frenar (¿ya integrada, descartada o en cola?).\n`);
    return 1;
  }
  // Uno por rama: el motivo de ahora reemplaza al de antes.
  sacarFreno(x.dir, { rama, id: t });
  ponerFreno(x.dir, { id: t, rama, motivo, fecha: isoSegundos(), quien: jefeNombre(x.pa) });
  await evento(x.pa, "frenar", t, x.slug);
  io.out(`pa: frenada ${rama} de '${x.slug}': no se integra ni sola ni a mano. Para sacar el freno: pa ${comoQ(x.proyecto)} --no-integrar ${t} --sacar\n`);
  return 0;
}

/** Qué entró y de qué chat, para `pa --registro` y la pantalla «Registro». Va antes de borrar la `.corrida`. */
const paraElRegistro = (x: Proy, id: string, antes: string, despues: string) =>
  registrarIntegracion(x.pa, { id, proyecto: x.slug, dirEstado: x.dir, repo: x.ruta, antes, despues }, (repo, args) => gs(x, repo, args));

/** A mano una rama sensible sin auditoría buena de ese commit entra igual: sólo se avisa (sola no entra: electron/autointegrar.ts). */
async function avisarSensible(x: Proy, id: string, rama: string, desde: string, hasta: string): Promise<void> {
  const ms = await sensibleEntre(x.ruta, desde, hasta, x.pa.env);
  if (!ms?.length) return;
  const { estado, id: aud } = estadoAuditoria(x.dir, rama, await gs(x, x.ruta, ["rev-parse", hasta]), x.pa.plat);
  if (estado === "buena") return;
  const como = { falta: "nadie auditó este commit", "en-curso": `la auditoría ${aud} todavía no terminó`, mala: `la auditoría ${aud} pide cambios`, dudosa: `la auditoría ${aud} no dio un veredicto claro` }[estado];
  x.pa.io.err(`pa: OJO: ${rama} toca algo sensible y ${como}: ${decirMotivos(ms)}. La integro igual.\n    Para que la revise otro worker: pa ${comoQ(x.proyecto)} --auditar ${id} --async --tipo debug\n`);
}

/** `cmd_integrar`. */
export async function cmdIntegrar(x: Proy, t: string, o: { tests?: boolean; completos?: boolean } = {}): Promise<number> {
  const { pa } = x;
  const { io } = pa;
  const c = path.join(x.dir, `${t}.corrida`);
  if (t.startsWith("huerfano-")) await adoptarHuerfanas(x);
  const fila = filaIntegrada(pa, t);
  const integradaAntes = fila?.[9] === "integrada";
  const cerradaAntes = fila?.[9] === "descartada" || fila?.[9] === "revertida";
  let r = "";
  let detached: { wt: string; head: string } | null = null;
  /** Lo que una corrida de esta rama no commiteó y quedó en un parche al tomar otra su puesto (rescate.ts): si a `punta` le falta, lo dice. */
  const faltaRescate = async (punta: string): Promise<boolean> => {
    const parches = rescatesDeRama(x.dir, r);
    if (!parches.length) return false;
    // Desde la raíz: con el proyecto en una subcarpeta, `git apply` se saltea callado lo de afuera y daba por integrado lo que falta.
    const raiz = (await gs(x, x.ruta, ["rev-parse", "--show-toplevel"])) || x.ruta;
    for (const s of parches) {
      if (s.falta) {
        io.err(`pa: NO integro: la corrida ${s.id} dejó trabajo SIN COMMITEAR guardado en ${s.parche}, y ese archivo ya no está. No sé si a esta rama le falta algo.\n`);
        io.err(`    Si no hace falta: pa ${comoQ(x.proyecto)} --no-integrar ${t} --sacar   (y volvé a correr --integrar).\n`);
        return true;
      }
      if (punta && (await parcheEnRama((a, extra) => g(x, raiz, a, { ...pa.env, ...extra }), punta, s.parche))) continue;
      io.err(`pa: NO integro: la corrida ${s.id} dejó trabajo SIN COMMITEAR y a esta rama le falta. Está guardado en ${s.parche}\n`);
      io.err(`    Que lo sume el worker: pa ${comoQ(x.proyecto)} --seguir --id ${t} 'lo que no commiteaste quedó en ${s.parche}: sumá lo que falte, commitealo y reportá'\n`);
      io.err(`    Si ya está o no hace falta: pa ${comoQ(x.proyecto)} --no-integrar ${t} --sacar   (y volvé a correr --integrar).\n`);
      return true;
    }
    return false;
  };
  if (!existsSync(c)) {
    if (integradaAntes) {
      const rAntes = fila?.[3] ?? "";
      if (rAntes && (await existeRama(x, x.ruta, rAntes)) && (await commitsPendientes(x, x.ruta, rAntes)) > 0) {
        r = rAntes;
      } else {
        detached = await buscarWtDetached(x, t, rAntes, fila);
        if (detached) r = rAntes || `pa/${x.slug}/${t}`;
      }
    }
    if (!r) {
      if (yaResuelta(pa, t)) return 0;
      io.err(`pa: no hay corrida '${t}' de '${x.slug}' (falta ${c}).\n`);
      return 1;
    }
  } else {
    r = leerCampo(c, "rama");
    if (!r) {
      io.err(`pa: la corrida '${t}' corrió en el tree principal, no hay rama que integrar.\n`);
      return 1;
    }
    if (!(await existeRama(x, x.ruta, r))) {
      if (!cerradaAntes) detached = await buscarWtDetached(x, t, r, fila);
      if (!detached) {
        if (leerCampo(c, "rama_vacia") === "1") {
          if (await faltaRescate("")) return 86;
          io.err(`pa: la rama ${r} no tenía commits (no cambió nada) y ya se borró; no hay nada que integrar.\n`);
          return 1;
        }
        if (!cerradaAntes && (await faltaRescate(""))) return 86;
        rmSync(c, { force: true });
        if (yaResuelta(pa, t)) return 0;
        io.err(`pa: la rama ${r} ya no existe (¿ya integrada o descartada?).\n`);
        return 1;
      }
    } else if (!cerradaAntes && (await commitsPendientes(x, x.ruta, r)) === 0) {
      detached = await buscarWtDetached(x, t, r, fila);
    }
  }
  const seNiega = (f: Freno): number => {
    io.err(`pa: NO integro: la rama ${r} está frenada a mano${f.quien ? ` por ${f.quien}` : ""}${f.fecha ? ` (${f.fecha})` : ""}: ${f.motivo}\n`);
    io.err(`    Para sacar el freno: pa ${comoQ(x.proyecto)} --no-integrar ${t} --sacar\n`);
    return RC_FRENADA;
  };
  const freno = frenoDe(x.dir, { rama: r, id: t });
  if (freno) return seNiega(freno);
  let cmdTests = "";
  if (o.tests) {
    cmdTests = testsRegistry(pa, x.slug);
    if (!cmdTests) {
      io.err(`pa: '${x.slug}' no tiene \`tests\` en el registry: --integrar --tests no tiene qué correr. Agregalo, o integrá sin --tests.\n`);
      return 2;
    }
  }
  // --- el puesto donde rebasear
  // Si la rama está checkouteada en un worktree (o el worktree quedó detached con commits nuevos), se rebasea ahí (es el de la corrida).
  // Si no está en ninguno, se rebasea en el PUESTO RESERVADO de integrar (`<slug>@integrar`): uno aparte de los de los workers, para
  // que integrar no compita con ellos (aunque los N puestos estén ocupados, entra) y con su propio candado, para que dos --integrar no se pisen.
  // Ese candado lo toma TODA integración, rebasee donde rebasee, y lo tiene hasta el final: con --tests el de git se suelta mientras corren,
  // y otra integración del mismo proyecto movía main en el medio («¿HEAD se movió mientras tanto?»). La automática de Trama, si da 75, espera.
  const wr = detached ? detached.wt : await wtDeRama(x, r);
  let p = "";
  let l9: Lock | null = null;
  let prestado = false;
  // se toma ANTES del de git: así dos --integrar se esperan en vez de cruzarse
  const lReservado = await tomarLock(x, lockDePuesto(x, PUESTO_INTEGRAR), esperaIntegrar(pa));
  if (!lReservado) {
    io.err(`pa: otro --integrar de '${x.slug}' está usando el puesto de integrar (${wtDePuesto(x, PUESTO_INTEGRAR)}). Esperá a que termine y volvé a correr.\n`);
    return 75;
  }
  let lg = await tomarGit(x, 60_000);
  if (!lg) {
    await soltar(lReservado);
    io.err(`pa: el candado de git de '${x.slug}' sigue ocupado después de 60s (otro --integrar/--descartar o un worker arrancando). Reintentá.\n`);
    return 75;
  }
  // El candado no alcanza: un worker cuyo `pa` murió sigue trabajando sin él (su `.running` lo dice). La corrida propia no cuenta.
  const ocupado = (k: string) => workerVivoEn(x, k, pa.env[VAR_CORRIDA]);
  // El tree principal se toma mientras dure: ningún --aca arranca a mitad del ff-only.
  let l7 = await tomarLock(x, lockDePuesto(x, "aca"));
  if (!l7 || ocupado("aca")) {
    await soltar(lReservado, l7, lg);
    io.err(`pa: hay un worker --aca corriendo en el tree principal de '${x.slug}'; integrar le movería los archivos abajo. Esperalo y volvé a correr --integrar.\n`);
    return 75;
  }
  if (wr) {
    p = puestoDeRuta(x, wr);
    if (p === "aca") {
      await soltar(lReservado, l7, lg);
      io.err(`pa: la rama ${r} está checkouteada en ${wr}, fuera de los puestos de pa. No la toco: sacala de ahí (git -C '${wr}' checkout --detach) y volvé a correr --integrar.\n`);
      return 1;
    }
    l9 = p === PUESTO_INTEGRAR ? lReservado : await tomarLock(x, lockDePuesto(x, p));
    if (!l9 || (p !== PUESTO_INTEGRAR && ocupado(p))) {
      await soltar(l9, lReservado, l7, lg);
      io.err(`pa: la rama ${r} la está usando un worker en el puesto ${p} (¿un --seguir o --actualizar?). Esperalo y volvé a correr --integrar.\n`);
      return 75;
    }
  } else {
    p = PUESTO_INTEGRAR;
    l9 = lReservado;
    prestado = true;
  }
  const wt = wtDePuesto(x, p);
  if (!(await asegurarWorktree(x, wt))) {
    await soltar(l9, l7, lg, lReservado);
    return 1;
  }
  // suelta el puesto y el candado de git; deja los symlinks de cache puestos
  const finIntegrar = async () => {
    enlazarCaches(x, x.ruta, wt);
    await soltar(l9, l7, lg, lReservado);
    l9 = l7 = lg = null;
  };
  const detachSiPrestado = async () => {
    if (prestado) await g(x, wt, ["checkout", "-q", "--detach"]);
  };

  if (p === PUESTO_INTEGRAR && !(await soltarRebaseDeIntegrar(x, wt))) {
    await finIntegrar();
    return 87;
  }
  const noMover = await porqueNoMover(x);
  if (noMover) {
    await finIntegrar();
    io.err(`pa: NO integro: ${noMover}`);
    return 1;
  }
  const headPpal = await gs(x, x.ruta, ["rev-parse", "HEAD"]);
  const ramaPpal = await gs(x, x.ruta, ["rev-parse", "--abbrev-ref", "HEAD"]);
  let objetivo = r;
  if (detached) {
    const refActual = await gs(x, wt, ["rev-parse", "--abbrev-ref", "HEAD"]);
    const headActual = refActual === "HEAD" ? await gs(x, wt, ["rev-parse", "HEAD"]) : "";
    if (!headActual) {
      await finIntegrar();
      if (yaResuelta(pa, t)) return 0;
      io.err(`pa: el worktree ${wt} ya no está en HEAD suelto (${refActual || "desconocido"}).\n`);
      return 1;
    }
    objetivo = headActual;
  }
  // Antes que nada: sin esto, a una rama sin commits se la mandaba a tirar con el trabajo todavía en el parche.
  if (await faltaRescate(objetivo)) {
    await finIntegrar();
    return 86;
  }
  const mb = await g(x, x.ruta, ["merge-base", headPpal, objetivo]);
  if (mb.codigo !== 0) {
    await finIntegrar();
    io.err(`pa: la rama ${r} no comparte historia con ${ramaPpal}. No la integro.\n`);
    return 1;
  }
  const b = mb.salida.replace(/\n+$/, "");
  // --base: el merge metería también lo de la base, que nadie pidió integrar
  const deLaBase = await baseSinEntrar(x.ruta, r, headPpal, x.pa.env);
  if (deLaBase) {
    await finIntegrar();
    io.err(`pa: NO integro: ${r} salió de otra rama (--base) con ${deLaBase} commit(s) que todavía no están en ${ramaPpal}; integrarla los metería también.\n`);
    io.err(`    Integrá primero esa base (git -C '${x.ruta}' merge ${(await baseDeRama(x.ruta, r, x.pa.env)).slice(0, 12)}) y volvé a correr: pa '${x.proyecto}' --integrar ${t}\n`);
    return 86;
  }
  const n = await contar(x, x.ruta, `${b}..${objetivo}`);
  // 0. lo que la corrida dejó a medias o sin commitear en su worktree. Antes de contar commits: a una rama sin ninguno se la mandaba a tirar con el trabajo suelto
  const mediasWt = wr ? await aMedias(x, wt) : "";
  if (mediasWt) {
    await finIntegrar();
    io.err(`pa: NO integro: la corrida ${t} dejó un ${mediasWt} a medias en su worktree (${wt}) y no lo cancelo: puede tener trabajo.\n`);
    io.err(`    Cerrala con: pa '${x.proyecto}' --seguir --id ${t} 'terminá el ${mediasWt} que quedó a medias, commiteá y reportá'  (o tirala: --descartar ${t}).\n`);
    return 86;
  }
  desenlazarCaches(wt, x.ruta);
  // Un `.env` sin ignorar no frena (nadie lo tiene que commitear): se avisa y se queda en el puesto.
  const gitWt = (a: string[]) => g(x, wt, a);
  const estadoWt = wr ? await commiteables(gitWt, wt, (await suciosDe(x, wt)).map(rutaPorcelain)) : [];
  if (wr && !estadoWt.length) {
    const claves = await clavesNuevas(gitWt, wt);
    if (claves?.length) io.err(avisoClaves(claves, wt));
  }
  if (estadoWt.length) {
    const sucioWt = estadoWt
      .slice(0, 5)
      .map((r) => r + " ")
      .join("");
    await finIntegrar();
    io.err(`pa: NO integro: la corrida ${t} dejó trabajo SIN COMMITEAR en su worktree (${wt}): ${sucioWt}\n`);
    io.err(`    Cerrala con: pa '${x.proyecto}' --seguir --id ${t} 'commiteá lo que hiciste y reportá'  (o tirala: --descartar ${t}).\n`);
    return 86;
  }
  if (n === 0) {
    if (detached) {
      await finIntegrar();
      if (yaResuelta(pa, t)) return 0;
      io.out(`pa: ${r} ya estaba entera en ${ramaPpal} de '${x.slug}'; no había nada que integrar.\n`);
      return 0;
    }
    const bc = leerCampo(c, "base");
    if (bc && (await contar(x, x.ruta, `${bc}..${r}`)) !== 0) {
      // tiene commits propios y están todos en main: alguien la integró a mano
      if (wr) await g(x, wr, ["checkout", "-q", "--detach"]);
      await finIntegrar();
      await anotarIntegrada(pa, { id: t, proyecto: x.slug, rama: r, ramaPpal, antes: headPpal, despues: headPpal, commits: 0, accion: "integrada" });
      await paraElRegistro(x, t, bc, r);
      await sigueAlTablero(x, t, headPpal);
      if (await gOk(x, x.ruta, ["branch", "-q", "-d", r])) rmSync(c, { force: true });
      io.out(`pa: ${r} ya estaba entera en ${ramaPpal} de '${x.slug}'; no había nada que integrar.\n`);
      await empujarMain(x, x.ruta);
      return 0;
    }
    await finIntegrar();
    io.err(`pa: la rama ${r} no tiene commits; no hay nada que integrar. Tirala con: pa '${x.proyecto}' --descartar ${t}\n`);
    return 1;
  }
  // 1. lo sin commitear del tree principal no puede cruzarse con lo que trae la rama
  const tocados = await gs(x, x.ruta, ["diff", "--name-only", b, objetivo]);
  // para instalar y recompilar: sin comillas de git y con las dos puntas de un renombre
  const rutasTocadas = (await gs(x, x.ruta, ["diff", "--name-only", "--no-renames", "-z", b, objetivo])).split("\0").filter(Boolean);
  const choque = await sinGuardarQueChoca(x, b, objetivo, { queda: objetivo });
  if (!choque) {
    await finIntegrar();
    io.err(`pa: NO integro: git no pudo decir qué hay sin commitear en la carpeta de '${x.slug}'. No toqué nada.\n`);
    return 1;
  }
  if (choque.chocan.length) {
    await finIntegrar();
    io.err(`pa: NO integro: el tree principal de '${x.slug}' tiene sin commitear archivos que la rama ${r} toca:\n`);
    for (const s of choque.chocan) io.err(`    ${s}\n`);
    io.err("    Commitealos, movelos o tiralos, y volvé a correr --integrar. No fuerzo nada.\n");
    return 79;
  }
  // 1b. la rama no puede traer un symlink peligroso
  const peligrosos = await symlinksPeligrosos(x, x.ruta, b, objetivo);
  if (peligrosos.length) {
    await finIntegrar();
    io.err(`pa: NO integro: la rama ${r} trae symlink(s) peligrosos:\n`);
    for (const s of peligrosos) io.err(`    ${s.replace("\t", ": ")}\n`);
    io.err("    Suelen ser cache de pa (node_modules/.venv/.env): sacalos de la rama y volvé a correr --integrar. No toqué nada.\n");
    return 83;
  }
  await avisarSensible(x, t, r, headPpal, objetivo);
  // 2. rebase adentro del puesto (el tree principal no se toca)
  if (headPpal !== b) {
    // El rebase pasa commit por commit y pisa callado lo que git ignora: un `.env` o una base que alguien dejó en el puesto.
    const pisa = wr ? await sinGuardarQueChoca(x, b, objetivo, { ruta: wt, commitPorCommit: true, ademas: [objetivo, headPpal] }) : null;
    if (wr && !pisa) {
      await finIntegrar();
      io.err(`pa: NO integro: git no pudo decir qué hay sin commitear en ${wt}. No toqué nada.\n`);
      return 1;
    }
    if (pisa?.chocan.length) {
      await finIntegrar();
      io.err(`pa: NO integro: poner ${r} encima de ${ramaPpal} pisaría archivos SIN COMMITEAR que están en su worktree (${wt}): ${pisa.chocan.slice(0, 5).join(" ")}\n`);
      io.err("    Movelos o borralos de ahí, y volvé a correr --integrar. No toqué nada.\n");
      return 86;
    }
    if (prestado && !(await commitearHuerfano(x, wt))) {
      await finIntegrar();
      io.err("pa: NO integro: el trabajo sin commitear del puesto prestado no se pudo guardar.\n");
      return 87;
    }
    const entrar = detached ? null : await g(x, wt, ["checkout", "-q", r]);
    if (entrar && entrar.codigo !== 0) {
      await finIntegrar();
      io.err(`pa: no pude entrar a ${r} en ${wt}: ${dijoGit(entrar)}\n`);
      return 1;
    }
    // sin rerere sumando solo lo que ya resolvió otra vez: un choque tiene que verse como choque
    const rb = await g(x, wt, ["-c", "rerere.autoupdate=false", "rebase", "-q", headPpal], { ...(await conIdentidad(x, wt)), GIT_EDITOR: "true" });
    if (rb.codigo !== 0) {
      const chocan = await gs(x, wt, ["diff", "--name-only", "--diff-filter=U"]);
      await g(x, wt, ["rebase", "--abort"]);
      await detachSiPrestado();
      await finIntegrar();
      if (!chocan) {
        io.err(`pa: NO integro: no pude poner ${r} encima de ${ramaPpal}, y no es un choque entre cambios. La rama quedó como estaba.\n`);
        io.err(`    git dijo: ${dijoGit(rb)}\n`);
        return 1;
      }
      io.err(`pa: el rebase de ${r} sobre ${ramaPpal} (${headPpal.slice(0, 7)}) tiene conflictos: otro cambio que ya entró toca lo mismo.\n`);
      io.err(`    Que lo resuelva un worker que entienda los dos cambios: pa '${x.proyecto}' --actualizar ${t}   (y después --integrar ${t} de nuevo).\n`);
      return 80;
    }
    if (detached) objetivo = await gs(x, wt, ["rev-parse", "HEAD"]);
  }
  // 2b. --tests sobre la rama ya rebaseada; mientras corren se sueltan el candado de git y el del tree principal
  if (cmdTests) {
    if (!detached && (await gs(x, wt, ["rev-parse", "--abbrev-ref", "HEAD"])) !== r) {
      if (prestado && !(await commitearHuerfano(x, wt))) {
        await finIntegrar();
        io.err("pa: NO integro: el trabajo sin commitear del puesto prestado no se pudo guardar.\n");
        return 87;
      }
      if (!(await gOk(x, wt, ["checkout", "-q", r]))) {
        await finIntegrar();
        io.err(`pa: no pude entrar a ${r} en ${wt}.\n`);
        return 1;
      }
    }
    const logT = path.join(x.dir, `${t}.tests.log`);
    enlazarCaches(x, x.ruta, wt);
    await soltar(l7, lg);
    l7 = lg = null;
    const tope = Number(v(pa.env, "PA_TESTS_MAX", "1800")) || 1800;
    // los tests no ven la sesión real (HOME, XDG_RUNTIME_DIR, Hyprland, PipeWire, DBus): aislarEnv
    const casa = pa.plat === "linux" && v(pa.env, "PA_TESTS_AISLAR", "") !== "0" ? mkdtempSync(path.join(os.tmpdir(), "pa-prueba-")) : "";
    const envT: Env = casa ? aislarEnv(pa.env, casa) : { ...pa.env };
    if (existsSync(path.join(x.ruta, "Cargo.toml"))) envT.CARGO_TARGET_DIR = path.join(x.ruta, "target");
    envT.PA_INTEGRAR_BASE = headPpal;
    const plan = planDeTests(wt, cmdTests, o.completos);
    // Turno de pruebas pesadas, delante de las demás que esperan; se espera acá, fuera del tope de PA_TESTS_MAX.
    const turno = await tomarTurno(`integración de ${x.slug} (${t})`, { env: pa.env, prioridad: true, avisar: (l) => io.err(`pa: ${l}\n`) });
    envT.TRAMA_TURNO = String(process.pid);
    // los chequeos globales baratos van primero: si dan rojo no se corre ningún test
    const rcR = plan.rapido ? await correrTests(plan.rapido, wt, logT, Math.min(tope, 300), envT, pa.plat) : 0;
    const rcT = rcR || (await correrTests(plan.tests, wt, logT, tope, envT, pa.plat));
    turno?.soltar();
    if (casa) {
      try {
        rmSync(casa, { recursive: true, force: true });
      } catch {
        /* un resto en /tmp no frena nada */
      }
    }
    lg = await tomarGit(x, 60_000);
    if (!lg) {
      await soltar(l9, lReservado);
      io.err(`pa: los tests terminaron (rc ${rcT}) pero el candado de git de '${x.slug}' sigue ocupado después de 60s. No integré nada; reintentá.\n`);
      return 75;
    }
    if (rcT !== 0) {
      await detachSiPrestado();
      await finIntegrar();
      if (rcR) io.err(`pa: NO integro: los chequeos rápidos de '${x.slug}' (${plan.rapido}) frenaron ${r} antes de correr los tests (rc ${rcR}). ${ramaPpal} no se tocó. Log: ${logT}\n`);
      else io.err(`pa: NO integro: los tests de '${x.slug}' dieron rojo (rc ${rcT}${rcT === 124 ? `, se pasaron de ${v(pa.env, "PA_TESTS_MAX", "1800")}s` : ""}) sobre ${r}. ${ramaPpal} no se tocó. Log: ${logT}\n`);
      for (const l of ultimasLineas(logT, 15)) io.err(`    ${l}\n`);
      if (casa) io.err("    Corrieron con HOME y XDG_RUNTIME_DIR de prueba; si de verdad necesitan los reales: PA_TESTS_AISLAR=0.\n");
      io.err(`    Que lo arregle el worker: pa '${x.proyecto}' --seguir --id ${t} '${rcR ? "los chequeos rápidos" : "los tests"} dan rojo: <qué>' (y después --integrar ${t} --tests).\n`);
      return 93;
    }
    l7 = await tomarLock(x, lockDePuesto(x, "aca"));
    if (!l7 || ocupado("aca")) {
      await detachSiPrestado();
      await finIntegrar();
      io.err(`pa: tests verdes, pero mientras corrían arrancó un worker --aca en el tree principal de '${x.slug}'. No integré; volvé a correr cuando termine.\n`);
      return 75;
    }
    io.out(`pa: tests verdes (${plan.tests}).\n`);
  }
  // Esperar el candado y correr los tests lleva minutos: si la frenaron mientras tanto, no entra.
  const frenoTarde = frenoDe(x.dir, { rama: r, id: t });
  if (frenoTarde) {
    await detachSiPrestado();
    await finIntegrar();
    return seNiega(frenoTarde);
  }
  // Lo mismo si la persona cambió de rama o empezó algo en la carpeta: el ff-only movería otra rama.
  if ((await porqueNoMover(x)) || (await gs(x, x.ruta, ["rev-parse", "--abbrev-ref", "HEAD"])) !== ramaPpal) {
    await detachSiPrestado();
    await finIntegrar();
    io.err(`pa: NO integro: la carpeta de '${x.slug}' ya no está en ${ramaPpal}, o quedó algo a medias ahí mientras tanto. No toqué nada; volvé a correr --integrar cuando esté en ${ramaPpal}.\n`);
    return 75;
  }
  // 3. ff-only en el tree principal, y la rama se va
  // Los ignorados idénticos a los de la rama no se pierden, pero git se niega igual: sólo si siguen idénticos (y nada más choca) va sin ese freno.
  const soloIguales = choque.iguales.length > 0 && (await sinGuardarQueChoca(x, headPpal, objetivo, { queda: objetivo }))?.chocan.length === 0;
  const ff = await g(x, x.ruta, ["merge", "-q", "--ff-only", ...(soloIguales ? [] : ["--no-overwrite-ignore"]), objetivo]);
  if (ff.codigo !== 0) {
    await detachSiPrestado();
    await finIntegrar();
    io.err(`pa: NO integro: git no pudo sumar ${r} a ${ramaPpal}. No se tocó nada.\n    git dijo: ${dijoGit(ff)}\n`);
    return 1;
  }
  await g(x, wt, ["checkout", "-q", "--detach"]);
  if (wr && wr !== wt) await g(x, wr, ["checkout", "-q", "--detach"]);
  await limpiarBuild(x, wt);
  await finIntegrar();
  const headNuevo = await gs(x, x.ruta, ["rev-parse", "HEAD"]);
  await anotarIntegrada(pa, { id: t, proyecto: x.slug, rama: r, ramaPpal, antes: headPpal, despues: headNuevo, commits: n, accion: "integrada" });
  await paraElRegistro(x, t, headPpal, headNuevo);
  await sigueAlTablero(x, t, headNuevo);
  io.out(`pa: integrada ${r} en ${ramaPpal} de '${x.slug}' (${n} commit(s)).\n`);
  if (await existeRama(x, x.ruta, r)) {
    if (await gOk(x, x.ruta, ["branch", "-q", "-d", r])) rmSync(c, { force: true });
    else io.err(`pa: OJO: \`git branch -d ${r}\` se negó a borrarla (¿quedó algo sin mergear?). No la forcé: git -C '${x.ruta}' log ${ramaPpal}..${r}\n`);
  } else {
    rmSync(c, { force: true });
  }
  const entraron = await gs(x, x.ruta, ["diff", "--name-only", b, headPpal]);
  await solapamiento(x, t, [entraron, tocados].join("\n"), "entró a main");
  await podarRamasVaciasDeProyecto({ ...x, ts: "" }, { excluirRama: r }).catch(() => {});
  await empujarMain(x, x.ruta);
  if (tocaDistElectron(rutasTocadas)) await recompilarDistElectron(x.ruta);
  // lo que corre puede ser una copia de lo instalado: se reinstala desde el tree principal y se dice qué cambió (instalar.ts)
  try {
    await instalarTrasIntegrar(pa, x.ruta, rutasTocadas, path.join(x.dir, `${t}.instalar.log`), correrTests);
  } catch (e) {
    io.err(`pa: OJO: integré, pero el paso de instalar falló: ${(e as Error).message}\n`);
  }
  return 0;
}

/** `solapamiento`: otras ramas sin integrar del proyecto que tocan los mismos archivos (avisa, nunca frena). */
export async function solapamiento(x: Proy, propio: string, mios: string, verbo = "toca"): Promise<void> {
  if (!mios) return;
  const mis = new Set(mios.split("\n").filter(Boolean));
  for (const p of await ramasSinIntegrar(x)) {
    if (p.id === propio) continue;
    const mb = await g(x, x.ruta, ["merge-base", "HEAD", p.rama]);
    if (mb.codigo !== 0) continue;
    const desde = await desdePropio(x.ruta, p.rama, mb.salida.replace(/\n+$/, ""), x.pa.env);
    const suyos = (await gs(x, x.ruta, ["diff", "--name-only", desde, p.rama])).split("\n");
    const comun = suyos.filter((s) => mis.has(s)).slice(0, 5).join(" ");
    if (!comun) continue;
    if (verbo === "entró a main")
      x.pa.io.out(`— ojo: la corrida ${p.id} (sin integrar) toca lo mismo que acaba de entrar (${comun}): al integrarla puede chocar; si da 80, pa '${x.proyecto}' --actualizar ${p.id}.\n`);
    else x.pa.io.out(`— ojo: la corrida ${p.id} (sin integrar) también toca ${comun}: la que se integre segunda puede chocar.\n`);
  }
}

// ---------------------------------------------------------------- --descartar

/** `cmd_descartar`: tira la rama de esa corrida (`branch -D`), deja la punta en integradas.tsv. */
export async function cmdDescartar(x: Proy, t: string): Promise<number> {
  const { pa } = x;
  const { io } = pa;
  const c = path.join(x.dir, `${t}.corrida`);
  if (t.startsWith("huerfano-")) await adoptarHuerfanas(x);
  if (!existsSync(c)) {
    io.err(`pa: no hay corrida '${t}' de '${x.slug}'.\n`);
    return 1;
  }
  const r = leerCampo(c, "rama");
  if (!r) {
    io.err(`pa: la corrida '${t}' no tiene rama.\n`);
    return 1;
  }
  const lg = await tomarGit(x, 60_000);
  if (!lg) {
    io.err(`pa: el candado de git de '${x.slug}' sigue ocupado después de 60s. Reintentá.\n`);
    return 75;
  }
  try {
    const wr = await wtDeRama(x, r);
    if (wr) {
      const p = puestoDeRuta(x, wr);
      if (p === "aca") {
        io.err(`pa: la rama ${r} está checkouteada en ${wr}, fuera de los puestos de pa. No la toco.\n`);
        return 1;
      }
      // el puesto se TOMA (no sólo se sondea) mientras se limpia su build
      const l9 = await tomarLock(x, lockDePuesto(x, p));
      if (!l9 || workerVivoEn(x, p, pa.env[VAR_CORRIDA])) {
        await l9?.liberar();
        io.err(`pa: la rama ${r} la está usando un worker en el puesto ${p}. Matalo o esperalo primero.\n`);
        return 75;
      }
      try {
        await g(x, wr, ["checkout", "-q", "--detach"]);
        await limpiarBuild(x, wr);
      } finally {
        await l9.liberar();
      }
    }
    const punta = await gs(x, x.ruta, ["rev-parse", "-q", "--verify", `refs/heads/${r}`]);
    const pend = await commitsPendientes(x, x.ruta, r);
    const borrada = await g(x, x.ruta, ["branch", "-q", "-D", r]);
    if (borrada.codigo !== 0 && punta) {
      io.err(`pa: NO descarté ${r}: git no la dejó borrar (${dijoGit(borrada)}). No toqué la corrida ni su freno.\n`);
      io.err("    Si está en uso por un rebase a medias, terminalo o cancelalo (git rebase --abort en ese worktree) y volvé a descartar.\n");
      return 1;
    }
    await lg.liberar(); // antes de anotar, como el soltar_git del bash (liberar es idempotente)
    rmSync(c, { force: true });
    sacarFreno(x.dir, { rama: r, id: t }); // sin rama no hay nada que frenar
    if (punta)
      await anotarIntegrada(pa, {
        id: t,
        proyecto: x.slug,
        rama: r,
        ramaPpal: await gs(x, x.ruta, ["rev-parse", "--abbrev-ref", "HEAD"]),
        antes: await gs(x, x.ruta, ["rev-parse", "HEAD"]),
        despues: punta,
        commits: pend,
        accion: "descartada",
      });
    await evento(pa, "descartar", t, x.slug);
    io.out(`pa: descartada ${r} de '${x.slug}'.\n`);
    return 0;
  } finally {
    await lg.liberar();
  }
}

// ---------------------------------------------------------------- por id (sin nombrar el proyecto)

/** `proyecto_de_id`: el slug de la corrida (por sus archivos de estado o por integradas.tsv), o "". */
export function proyectoDeId(pa: Pa, id: string): string {
  if (!/^[0-9A-Za-z._-]+$/.test(id)) return "";
  let dirs: string[] = [];
  try {
    dirs = readdirSorted(pa.state);
  } catch {
    dirs = [];
  }
  for (const ext of [".corrida", ".hilo", ".json", ".pid"]) {
    for (const d of dirs) {
      if (existsSync(path.join(pa.state, d, id + ext))) {
        if (d === "worktrees" || d === "lock") continue;
        return d;
      }
    }
  }
  return filaIntegrada(pa, id)?.[2] ?? "";
}
const readdirSorted = (d: string) => readdirSync(d).sort();

/** `usar_id`: el proyecto de una corrida por su id, como si hubieran dicho `pa <proyecto>`. Sale 1 si no lo encuentra. */
export function usarId(pa: Pa, id: string): Proy {
  const s = proyectoDeId(pa, id);
  if (!s) {
    pa.io.err(`pa: no encuentro la corrida '${id}' en ${pa.state}.\n`);
    salir(1);
  }
  const proyecto = nombreRegistry(pa, s);
  const r = resolverProyecto(proyecto, pa.env);
  if (!r.ok) {
    pa.io.err(`pa: la corrida '${id}' es de '${s}', y no encuentro ese proyecto en el registry.\n`);
    salir(1);
  }
  return fijarProyecto(pa, proyecto, (r as { ruta: string }).ruta);
}

/** `running_de_id`: el `.running` vivo de esa corrida, o "". */
export function runningDeId(x: Proy, id: string): string {
  const st = x.pa.state;
  let arr: string[] = [];
  try {
    arr = readdirSync(st).filter((n) => n.startsWith(`${x.slug}@`) && n.endsWith(".running")).sort();
  } catch {
    arr = [];
  }
  for (const r of [path.join(st, `${x.slug}.running`), ...arr.map((n) => path.join(st, n)), path.join(st, `${x.slug}.leer-${id}.running`)]) {
    if (existsSync(r) && leerCampo(r, "id") === id && pidDeRunning(r) !== null) return r;
  }
  return "";
}

/** `corrida_id_viva`: corriendo (su `.running`) o en cola (el pid de `$id.pid` vive). */
export function corridaIdViva(x: Proy, id: string): boolean {
  if (runningDeId(x, id)) return true;
  return pidCorridaVivo(path.join(x.dir, `${id}.pid`)) !== null;
}

/** `cmd_descartar_id`: `pa --descartar <id>`; se niega (92) con el worker vivo. */
export async function cmdDescartarId(pa: Pa, t = ""): Promise<number> {
  if (!t) {
    pa.io.err("uso: pa --descartar <id-de-corrida>   (o pa <proyecto> --descartar <id>)\n");
    return 2;
  }
  const x = usarId(pa, t);
  if (corridaIdViva(x, t)) {
    pa.io.err(`pa: la corrida ${t} de '${x.slug}' sigue viva (corriendo o en cola); no la descarto debajo de un worker. Paralo primero: pa --parar ${t}\n`);
    return 92;
  }
  return cmdDescartar(x, t);
}

// ---------------------------------------------------------------- entrada provisoria

/**
 * Entrada provisoria (hasta que esté el `pa` de TS completo): sólo los subcomandos de la etapa 9 que no lanzan un worker
 * (`--ramas`, `--ramas-podar`, `--integrar`, `--descartar`, `--leccion`, `--lecciones`, `--lecciones-podar`, y las validaciones de `--actualizar` y
 * `--auditar`). La usa la paridad (tests/paridad/casos-ramas.ts). Lo que falte (lanzar) sale 70 con un aviso.
 */
export async function main(argv: string[], env: Env = process.env, io: Io = { out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) }): Promise<number> {
  const { gestion } = await import("./gestion.ts");
  try {
    const pa = prologo(argv, env, io);
    return await gestion(pa, argv);
  } catch (e) {
    if (e instanceof Salida) return e.codigo;
    throw e;
  }
}

if (esPrincipal(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (c) => (process.exitCode = c),
    (e) => {
      process.stderr.write(`pa: ${(e as Error)?.stack ?? e}\n`);
      process.exitCode = 1;
    },
  );
}

