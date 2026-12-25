// Instalar al integrar (2026-12-09). Integrar un arreglo no alcanza si lo que corre es una COPIA (`~/.local/bin`,
// `~/.config/quickshell/…`): el proceso sigue con el código viejo. Si el proyecto declara cómo se instala
// (`[instalar] instalar = "…"` en su proyecto.toml, el mismo que lee `proyectos-doctor`) y lo integrado toca algo que se instala,
// `--integrar` corre esa instalación desde el tree principal, cuenta qué copias cambiaron y qué units hay que reiniciar. Sólo
// reinicia las que el proyecto declara seguras en `[integrar] reiniciar = ["x.service"]` (tabla aparte: el doctor rechaza claves
// desconocidas dentro de [instalar]). Sin declaración, sólo avisa de las copias distintas del repo. Siempre avisa sólo de las que
// toca la rama (su archivo del repo, o el instalador): las que ya estaban distintas por otra cosa las dice `--instalado`.
// `pa <proyecto> --instalado` es el mismo chequeo suelto (sale 1 si algo difiere), para el doctor.
import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { v, type Env, type Pa } from "./entorno.ts";

type Valor = string | number | boolean | Valor[] | { [k: string]: Valor };
export type Toml = Record<string, Record<string, Valor>>;

/** El subconjunto de TOML de las recetas: tablas `[x]`, textos, números, booleanos, listas y tablas en línea, con comentarios. */
export function leerToml(t: string): Toml {
  let i = 0;
  const r: Toml = { "": {} };
  let tabla = r[""]!;
  const mal = (): never => {
    throw new Error(`proyecto.toml: no se entiende en la posición ${i}`);
  };
  const saltar = () => {
    for (;;) {
      if (/[\s,]/.test(t[i] ?? "")) i++;
      else if (t[i] === "#") while (i < t.length && t[i] !== "\n") i++;
      else return;
    }
  };
  const texto = (): string => {
    const q = t[i]!;
    const triple = t.startsWith(q.repeat(3), i);
    const cierre = triple ? q.repeat(3) : q;
    i += cierre.length;
    let s = "";
    while (i < t.length && !t.startsWith(cierre, i)) {
      if (q === '"' && t[i] === "\\") {
        const c = t[i + 1]!;
        s += c === "n" ? "\n" : c === "t" ? "\t" : c;
        i += 2;
      } else s += t[i++];
    }
    i += cierre.length;
    return s;
  };
  const clave = (): string => {
    saltar();
    if (t[i] === '"' || t[i] === "'") return texto();
    const m = /^[A-Za-z0-9_.-]+/.exec(t.slice(i)) ?? mal();
    i += m[0].length;
    return m[0];
  };
  const igual = () => {
    while (t[i] === " " || t[i] === "\t") i++;
    if (t[i++] !== "=") mal();
    saltar();
  };
  const valor = (): Valor => {
    saltar();
    if (t[i] === '"' || t[i] === "'") return texto();
    if (t[i] === "[") {
      i++;
      const a: Valor[] = [];
      for (saltar(); t[i] !== "]"; saltar()) {
        if (i >= t.length) mal();
        a.push(valor());
      }
      i++;
      return a;
    }
    if (t[i] === "{") {
      i++;
      const o: Record<string, Valor> = {};
      for (saltar(); t[i] !== "}"; saltar()) {
        if (i >= t.length) mal();
        const k = clave();
        igual();
        o[k] = valor();
      }
      i++;
      return o;
    }
    const m = /^[^\s,\]}#]+/.exec(t.slice(i)) ?? mal();
    i += m[0].length;
    return m[0] === "true" ? true : m[0] === "false" ? false : Number.isNaN(Number(m[0])) ? m[0] : Number(m[0]);
  };
  for (saltar(); i < t.length; saltar()) {
    if (t[i] === "[") {
      const m = /^\[\[?\s*([^\]]+?)\s*\]\]?/.exec(t.slice(i)) ?? mal();
      i += m[0].length;
      tabla = r[m[1]!] ??= {};
    } else {
      const k = clave();
      igual();
      tabla[k] = valor();
    }
  }
  return r;
}

export interface Receta {
  hosts: string[];
  instalar: string;
  /** Destinos que la receta afirma que existen (`archivos` y `enlaces`). */
  destinos: string[];
  enlaces: Array<{ ruta: string; destino: string }>;
  units: string[];
  /** `[integrar] reiniciar`: las units que se pueden reiniciar solas. */
  reiniciar: string[];
}

const textos = (x: Valor | undefined): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === "string") : []);
const tablas = (x: Valor | undefined) => (Array.isArray(x) ? (x.filter((o) => typeof o === "object" && !Array.isArray(o)) as Array<Record<string, Valor>>) : []);

export function leerReceta(ruta: string): { receta: Receta; error: string } {
  const receta: Receta = { hosts: [], instalar: "", destinos: [], enlaces: [], units: [], reiniciar: [] };
  let crudo: string;
  try {
    crudo = readFileSync(path.join(ruta, "proyecto.toml"), "utf8");
  } catch {
    return { receta, error: "" };
  }
  try {
    const t = leerToml(crudo);
    const i = t.instalar ?? {};
    receta.hosts = textos(i.host);
    receta.instalar = typeof i.instalar === "string" ? i.instalar.trim() : "";
    receta.enlaces = tablas(i.enlaces).map((e) => ({ ruta: String(e.ruta ?? ""), destino: String(e.destino ?? "") }));
    receta.destinos = [...textos(i.archivos), ...receta.enlaces.map((e) => e.ruta)];
    receta.units = tablas(i.units)
      .filter((u) => u.ambito === "usuario")
      .map((u) => String(u.nombre ?? ""));
    receta.reiniciar = textos(t.integrar?.reiniciar);
  } catch (e) {
    return { receta, error: (e as Error).message };
  }
  return { receta, error: "" };
}

const homeDe = (env: Env, pa: Pa) => env.HOME || env.USERPROFILE || pa.home;
const expandir = (p: string, home: string) => p.replace(/^~(?=\/|$)/, home).replace(/\$\{?HOME\}?/g, home);

function trackeados(ruta: string): string[] {
  const r = spawnSync("git", ["-C", ruta, "ls-files", "-z"], { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.split("\0").filter(Boolean) : [];
}

/** Lo que nunca es «una copia instalada»: documentación, pruebas y archivos que todo repo tiene. */
const NO_SE_INSTALA = /(^|\/)(tests?|pruebas|docs)\/|\.md$|(^|\/)(\.git[^/]*|proyecto\.toml|package(-lock)?\.json|LICENSE|__init__\.py)$/i;
const ES_INSTALADOR = /(^|\/)(instalar|install)[^/]*\.(sh|py)$/i;

interface Instaladores {
  texto: string;
  /** Carpetas del home que los instaladores nombran. */
  dirs: Set<string>;
}

/** Lo que dicen los scripts de instalar del repo: sus nombres de archivo y las carpetas del home a las que apuntan. */
function instaladores(ruta: string, archivos: string[], declarado: string, home: string): Instaladores {
  const cuales = archivos.filter((f) => ES_INSTALADOR.test(f));
  const primero = declarado.split(/\s+/)[0]?.replace(/^\.\//, "") ?? "";
  if (primero && !cuales.includes(primero) && existsSync(path.join(ruta, primero))) cuales.push(primero);
  let texto = "";
  const dirs = new Set<string>();
  for (const f of cuales) {
    let t = "";
    try {
      t = readFileSync(path.join(ruta, f), "utf8");
    } catch {
      continue;
    }
    texto += t;
    const vars = new Map<string, string>([["HOME", home]]);
    const resolver = (s: string) => expandir(s, home).replace(/\$\{?([A-Za-z_]\w*)\}?/g, (m, n: string) => vars.get(n) ?? m);
    for (const m of t.matchAll(/^[ \t]*([A-Za-z_]\w*)="?(?:\$\{[A-Za-z_]\w*:-)?([^"\n}]+(?:\}[^"\n]*)?)\}?"?/gm)) {
      const val = resolver(m[2]!);
      if (val.startsWith(home)) vars.set(m[1]!, val);
    }
    for (const m of resolver(t).matchAll(/[^\s"'=();|&<>]+/g)) {
      if (!m[0].startsWith(`${home}/`) || m[0].includes("$")) continue;
      const limpio = m[0].replace(/[/.,:]+$/, "");
      for (const d of [limpio, path.dirname(limpio)]) dirs.add(d);
    }
  }
  return { texto, dirs };
}

export interface Copia {
  destino: string;
  /** Los archivos del repo con ese nombre. */
  fuentes: string[];
  igual: boolean;
}

/** La ruta sin symlinks, o la misma si no existe. */
const real = (p: string) => {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

/**
 * Los destinos que el manifest de los dotfiles (`tipo⇥tag⇥origen⇥destino⇥porque`) instala desde otro repo: ya no son copias de éste.
 * El origen es relativo a la carpeta del manifest, o absoluto (`~`). `PA_MANIFEST` cambia cuál se lee; si no existe, ninguno.
 */
function destinosAjenos(ruta: string, home: string, env: Env): Set<string> {
  const manifest = expandir(v(env, "PA_MANIFEST", path.join(home, "dotfiles", "manifest.tsv")), home);
  const ajenos = new Set<string>();
  let filas: string[];
  try {
    filas = readFileSync(manifest, "utf8").split(/\r?\n/);
  } catch {
    return ajenos;
  }
  const raiz = real(ruta);
  const propios = new Set<string>();
  for (const fila of filas) {
    const [tipo, , origen, destino] = fila.split("\t");
    if (!["archivo", "enlace", "semilla"].includes(tipo ?? "") || !origen || origen === "-" || !destino) continue;
    const rel = path.relative(raiz, real(path.resolve(path.dirname(manifest), expandir(origen, home))));
    const propio = rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
    (propio ? propios : ajenos).add(path.resolve(expandir(destino, home)));
  }
  for (const d of propios) ajenos.delete(d);
  return ajenos;
}

/** Las copias instaladas (archivos comunes, no symlinks) de archivos del repo, y si son iguales a alguno de ellos. */
export function copias(ruta: string, receta: Receta, home: string, env: Env): Copia[] {
  const archivos = trackeados(ruta);
  const porNombre = new Map<string, string[]>();
  for (const f of archivos) {
    if (NO_SE_INSTALA.test(f)) continue;
    const n = path.basename(f);
    porNombre.set(n, [...(porNombre.get(n) ?? []), f]);
  }
  const ins = instaladores(ruta, archivos, receta.instalar, home);
  const nombrado = (n: string) => new RegExp(`(?<![\\w.-])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`).test(ins.texto);
  const candidatos = new Set<string>(receta.destinos.map((d) => expandir(d, home)));
  const comunes = [path.join(home, ".local", "bin"), path.join(home, ".config", "systemd", "user")];
  for (const dir of new Set([...ins.dirs, ...comunes, ...[...candidatos].map((d) => path.dirname(d))])) {
    if (dir === home || dir === path.join(home, ".config")) continue;
    let nombres: string[];
    try {
      nombres = readdirSync(dir);
    } catch {
      continue;
    }
    for (const n of nombres) if (porNombre.has(n) && (ins.dirs.has(dir) || nombrado(n))) candidatos.add(path.join(dir, n));
  }
  const ajenos = destinosAjenos(ruta, home, env);
  const r: Copia[] = [];
  for (const destino of [...candidatos].sort()) {
    if (ajenos.has(path.resolve(destino))) continue;
    const fuentes = porNombre.get(path.basename(destino));
    if (!fuentes) continue;
    // un archivo que ni los instaladores nombran, en una carpeta que no es de ellos (lo instala otro repo), no es copia de éste
    if (ins.texto && !ins.dirs.has(path.dirname(destino)) && !(comunes.includes(path.dirname(destino)) && nombrado(path.basename(destino)))) continue;
    let copia: Buffer;
    try {
      const st = lstatSync(destino);
      if (!st.isFile() || st.size > 4_000_000) continue;
      copia = readFileSync(destino);
    } catch {
      continue;
    }
    if (copia.includes("trama-comando")) continue; // un lanzador generado, no una copia
    const igual = fuentes.some((f) => {
      try {
        return readFileSync(path.join(ruta, f)).equals(copia);
      } catch {
        return false;
      }
    });
    r.push({ destino, fuentes, igual });
  }
  return r;
}

const corto = (p: string, home: string) => (p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);

function enEsteHost(hosts: string[], env: Env): boolean {
  const h = v(env, "PA_HOST", os.hostname());
  return hosts.includes("*") || hosts.includes(h);
}

/** Un worktree enlazado: instalar desde ahí dejaría enlaces a una carpeta que después se borra. */
function esWorktree(ruta: string): boolean {
  const r = spawnSync("git", ["-C", ruta, "rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"], { encoding: "utf8", windowsHide: true });
  const [a, b] = r.stdout?.trim().split("\n") ?? [];
  return r.status !== 0 || a !== b;
}

type Correr = (cmd: string, cwd: string, log: string, topeS: number, env: Env, plat: Pa["plat"]) => Promise<number>;

/**
 * Lo de `--integrar` después del ff-only. `tocados` son las rutas que trajo la rama. Nunca cambia el resultado de la integración
 * (ya entró): lo que falla se dice.
 */
export async function instalarTrasIntegrar(pa: Pa, ruta: string, tocados: string[], log: string, correr: Correr): Promise<void> {
  const { io, env } = pa;
  const { receta, error } = leerReceta(ruta);
  if (error) return io.err(`pa: OJO: no instalo nada. ${error}\n`);
  const home = homeDe(env, pa);
  const antes = copias(ruta, receta, home, env);
  const setTocados = new Set(tocados);
  const tocaInstalador = tocados.some((f) => ES_INSTALADOR.test(f) || f === receta.instalar.split(/\s+/)[0]?.replace(/^\.\//, ""));
  const distintas = (cs: Copia[]) => cs.filter((c) => !c.igual && (tocaInstalador || c.fuentes.some((f) => setTocados.has(f))));
  const avisarDistintas = (cs: Copia[], porque: string) => {
    if (!cs.length) return;
    io.out(`pa: OJO: instalado distinto del repo${porque}:\n`);
    for (const c of cs) io.out(`    ${corto(c.destino, home)}  (repo: ${c.fuentes.join(", ")})\n`);
  };
  if (!receta.instalar) return avisarDistintas(distintas(antes), " (el proyecto no declara cómo instalarse)");

  const utiles = tocados.filter((f) => f && !NO_SE_INSTALA.test(f));
  const archivos = trackeados(ruta);
  const ins = instaladores(ruta, archivos, receta.instalar, home);
  const carpetas = new Set(antes.flatMap((c) => c.fuentes.map((f) => path.dirname(f))));
  const destinos = new Set(receta.destinos.map((d) => path.basename(d)));
  const seInstala = utiles.some((f) => ES_INSTALADOR.test(f) || destinos.has(path.basename(f)) || carpetas.has(path.dirname(f)) || ins.texto.includes(path.basename(f)));
  if (!seInstala) return;
  const noCorro = (motivo: string) => {
    io.out(`pa: lo integrado toca archivos que se instalan, pero no corro la instalación: ${motivo}. A mano: (cd '${ruta}' && ${receta.instalar})\n`);
    avisarDistintas(distintas(antes), "");
  };
  if (v(env, "PA_INSTALAR", "") === "0") return noCorro("PA_INSTALAR=0");
  if (!enEsteHost(receta.hosts, env)) return noCorro(`la receta no es para esta máquina (host: ${receta.hosts.join(", ") || "sin declarar"})`);
  if (/\b(sudo|doas|pkexec)\b/.test(receta.instalar)) return noCorro("pide privilegios");
  if (pa.plat === "win32") return noCorro("en Windows pa no corre instaladores de shell");
  if (esWorktree(ruta)) return noCorro(`${ruta} es un worktree, no el tree principal`);

  const palabra = receta.instalar.split(/\s+/)[0]!;
  const cmd = !palabra.includes("/") && existsSync(path.join(ruta, palabra)) ? `./${receta.instalar}` : receta.instalar;
  const foto = () => new Map(copias(ruta, receta, home, env).map((c) => [c.destino, marca(c.destino)]));
  const marca = (f: string) => {
    try {
      const s = statSync(f);
      return `${readFileSync(f).toString("base64")}:${s.mode}`;
    } catch {
      return "";
    }
  };
  const previa = foto();
  io.out(`pa: instalando (${cmd}) desde ${ruta}…\n`);
  const rc = await correr(cmd, ruta, log, Number(v(env, "PA_INSTALAR_MAX", "600")) || 600, env, pa.plat);
  const despues = copias(ruta, receta, home, env);
  const cambiados = despues.filter((c) => previa.get(c.destino) !== marca(c.destino));
  if (rc !== 0) {
    io.out(`pa: OJO: la instalación salió con rc ${rc}. Log: ${log}\n`);
    try {
      for (const l of readFileSync(log, "utf8").trimEnd().split("\n").slice(-10)) io.out(`    ${l}\n`);
    } catch {
      /* sin log */
    }
  }
  if (cambiados.length) {
    io.out("pa: instalado:\n");
    for (const c of cambiados) io.out(`    ${corto(c.destino, home)}  (${previa.has(c.destino) ? "cambió" : "nuevo"})\n`);
  } else if (rc === 0) io.out("pa: la instalación no cambió ninguna copia.\n");
  avisarDistintas(distintas(despues), " después de instalar");

  // archivos nuevos cuyos vecinos sí se instalan y que no aparecen en ningún destino: el instalador no los lista
  const puestos = new Set(despues.map((c) => path.basename(c.destino)));
  const carpetasInstaladas = new Set(despues.flatMap((c) => c.fuentes.map((f) => path.dirname(f))));
  const faltan = utiles.filter((f) => f.includes("/") && carpetasInstaladas.has(path.dirname(f)) && !puestos.has(path.basename(f)) && !ES_INSTALADOR.test(f) && !ins.texto.includes(path.basename(f)) && existsSync(path.join(ruta, f)));
  if (faltan.length) io.out(`pa: OJO: no quedó instalado (sus vecinos sí; ¿falta en el instalador?): ${faltan.join(", ")}\n`);

  await reiniciar(pa, receta, home, [
    ...cambiados.map((c) => c.destino),
    // lo que está enlazado al repo cambia sin copiarse: también pide reinicio
    ...receta.enlaces.filter((e) => tocados.includes(path.relative(ruta, path.resolve(ruta, expandir(e.destino, home))))).map((e) => expandir(e.ruta, home)),
  ]);
}

async function reiniciar(pa: Pa, receta: Receta, home: string, cambiados: string[]): Promise<void> {
  if (!cambiados.length) return;
  const { io, env } = pa;
  const dirUnits = path.join(home, ".config", "systemd", "user");
  const leer = (f: string) => {
    try {
      return readFileSync(f, "utf8");
    } catch {
      return "";
    }
  };
  const usados = new Set<string>();
  const units: string[] = [];
  for (const u of receta.units) {
    let texto = leer(path.join(dirUnits, u));
    try {
      for (const d of readdirSync(path.join(dirUnits, `${u}.d`))) texto += leer(path.join(dirUnits, `${u}.d`, d));
    } catch {
      /* sin drop-ins */
    }
    const suyos = cambiados.filter((c) => c === path.join(dirUnits, u) || path.dirname(c) === path.join(dirUnits, `${u}.d`) || texto.includes(path.basename(c)));
    if (!suyos.length) continue;
    for (const s of suyos) usados.add(s);
    units.push(u);
  }
  const solos = units.filter((u) => receta.reiniciar.includes(u));
  const aMano = units.filter((u) => !receta.reiniciar.includes(u));
  if (solos.length) {
    const r = spawnSync("systemctl", ["--user", "daemon-reload"], { env: env as NodeJS.ProcessEnv, windowsHide: true, timeout: 30_000 });
    for (const u of solos) {
      const x = r.status === 0 ? spawnSync("systemctl", ["--user", "try-restart", u], { env: env as NodeJS.ProcessEnv, encoding: "utf8", windowsHide: true, timeout: 60_000 }) : r;
      if (x.status === 0) io.out(`pa: reiniciada ${u} (el proyecto la declara segura).\n`);
      else aMano.push(u);
    }
  }
  if (aMano.length) io.out(`pa: FALTA REINICIAR (no lo hago solo): systemctl --user restart ${aMano.join(" ")}\n`);
  const sueltos = cambiados.filter((c) => !usados.has(c));
  if (sueltos.length) io.out(`pa: sin unit que los nombre (si los usa un servicio prendido, reiniciarlo a mano): ${sueltos.map((c) => corto(c, home)).join(", ")}\n`);
}

/** `pa <proyecto> --instalado`: 0 si no hay copias distintas del repo, 1 si las hay. Sólo mira. */
export function cmdInstalado(pa: Pa, slug: string, ruta: string): number {
  const { receta, error } = leerReceta(ruta);
  if (error) {
    pa.io.err(`pa: ${error}\n`);
    return 1;
  }
  const home = homeDe(pa.env, pa);
  const mal = copias(ruta, receta, home, pa.env).filter((c) => !c.igual);
  if (!mal.length) {
    pa.io.out(`pa: ${slug}: sin copias instaladas distintas del repo.\n`);
    return 0;
  }
  pa.io.out(`pa: ${slug}: instalado distinto del repo:\n`);
  for (const c of mal) pa.io.out(`    ${corto(c.destino, home)}  (repo: ${c.fuentes.join(", ")})\n`);
  return 1;
}
