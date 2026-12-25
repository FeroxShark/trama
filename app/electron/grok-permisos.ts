// ¿La configuración de la persona le aprueba cosas a Grok por adelantado? El chat lo lanza en su modo de preguntar (`--permission-mode default`,
// grok-lider.ts), pero la línea de comandos no puede sacar las reglas `allow`, los «siempre» guardados ni lo que fija una organización: con eso
// Grok no manda el pedido y no corren ni la guardia ni el candado. Entonces no arranca. Ante la duda (un archivo que no se entiende), tampoco.
// Sólo lee. Guías de Grok: 22 (permisos) y 26 (configuración). Lo prueba tests/grok-chat.test.ts.
import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { grokHome } from "./cli/grok-modelos.ts";
import { plataformaActual, type Plataforma } from "./rutas.ts";

type Obj = Record<string, unknown>;

export type Impedimento = { clave: "main.grokAprobarTodo" | "main.grokPermisosIlegibles"; archivo: string };

const esObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

// --- las reglas ---------------------------------------------------------------------------------------------------

/** Lo que Grok ya corre sin preguntar: permitirlo de antemano no cambia nada. */
const SOLO_LEEN = new Set(["read", "grep", "glob", "ls", "websearch", "todowrite"]);

/** ¿Esa regla `allow` le deja correr, editar o usar un conector sin preguntar? Un comando vale como prefijo, así que ninguno es chico. */
function amplia(herramienta: string, patron: string, delProyecto: boolean): boolean {
  const h = herramienta.toLowerCase();
  if (SOLO_LEEN.has(h)) return false;
  // Un dominio lo puede permitir la persona; el repo no.
  return !(!delProyecto && h === "webfetch" && /^domain:[^*?]+$/.test(patron));
}

/** Una lista `allow` en la forma `Herramienta(patrón)`. Lo que no es una lista cuenta como duda. */
function listaAmplia(allow: unknown, delProyecto: boolean): boolean {
  if (allow === undefined) return false;
  if (!Array.isArray(allow)) return true;
  return allow.some((r) => {
    if (typeof r !== "string") return false; // Grok la saltea
    const m = /^\s*([A-Za-z]+)\s*(?:\((.*)\))?\s*$/s.exec(r);
    return !m || amplia(m[1]!, m[2] ?? "", delProyecto);
  });
}

/** Lo que se sabe que puede traer un bloque de permisos. Otra cosa es una forma que no se conoce. */
const DEL_BLOQUE = new Set(["allow", "ask", "deny", "rules", "defaultMode", "default_mode"]);
/** Las claves que importan, para reconocerlas también escritas juntas (`"permission.allow"`). */
const SENSIBLES = new Set(["permission", "permissions", "permission_mode", "approval_mode", "default_auto_mode", "yolo", "auto_allow_bash"]);

/** Un bloque `permission` o `permissions` de Grok. */
function bloqueAprueba(p: unknown, delProyecto: boolean): boolean {
  if (!esObj(p) || Object.keys(p).some((k) => !DEL_BLOQUE.has(k))) return true;
  if (listaAmplia(p.allow, delProyecto)) return true;
  if (p.rules === undefined) return false;
  if (!Array.isArray(p.rules)) return true;
  return p.rules.some((r) => {
    if (!esObj(r)) return true;
    if (r.action === "deny" || r.action === "ask") return false;
    return r.action !== "allow" || amplia(String(r.tool ?? ""), String(r.pattern ?? ""), delProyecto);
  });
}

/** `config.toml`, `managed_config.toml` o `requirements.toml`. Se mira a cualquier profundidad: `version_overrides`, `experiments` y `campaigns` parchean el archivo. */
function grokAprueba(x: unknown, delProyecto: boolean): boolean {
  if (Array.isArray(x)) return x.some((v) => grokAprueba(v, delProyecto));
  if (!esObj(x)) return false;
  return Object.entries(x).some(([k, v]) => {
    if (k.includes(".") && k.split(".").some((s) => SENSIBLES.has(s))) return true;
    if (k === "permission_mode" || k === "permissionMode" || k === "approval_mode") return v !== "ask" && v !== "default";
    if (k === "yolo" || k === "auto_allow_bash" || k === "default_auto_mode") return v !== false;
    if (k === "defaultMode" || k === "default_mode") return v === "bypassPermissions" || v === "always-approve";
    if ((k === "permission" || k === "permissions") && bloqueAprueba(v, delProyecto)) return true;
    return grokAprueba(v, delProyecto);
  });
}

/** `settings.json` de Claude, que Grok también lee. */
function claudeAprueba(j: unknown, delProyecto: boolean): boolean {
  if (!esObj(j)) return true;
  const p = j.permissions;
  if (p !== undefined && !esObj(p)) return true;
  if ((p?.defaultMode ?? j.defaultMode) === "bypassPermissions") return true;
  return listaAmplia(p?.allow, delProyecto);
}

/** Los «siempre» que Grok guardó para un proyecto. El formato no está documentado: todo lo que no sea un «nunca» ni esté vacío cuenta. */
function guardadoAprueba(x: unknown): boolean {
  if (esObj(x)) return Object.entries(x).some(([k, v]) => !/never|deny|reject|version|updated|created/i.test(k) && guardadoAprueba(v));
  if (Array.isArray(x)) return x.length > 0;
  return !(x === false || x === "" || x === "ask" || x === "deny" || x === "reject" || x === "never" || x === "default");
}

// --- TOML ---------------------------------------------------------------------------------------------------------

/** Lo justo de TOML para leer esos archivos. Lanza ante cualquier cosa que no entienda. */
export function leerToml(texto: string): Obj {
  let i = 0;
  const mal = (): never => {
    throw new Error("TOML que no se entiende");
  };
  const mira = (re: RegExp): string | null => {
    re.lastIndex = i;
    const m = re.exec(texto);
    if (!m) return null;
    i = re.lastIndex;
    return m[0];
  };
  const blancos = () => void mira(/[ \t]*/y);
  const vacio = () => void mira(/(?:[ \t\r\n]+|#[^\n]*)*/y);
  const cadena = (): string | null => {
    const larga = mira(/"""(?:\\[\s\S]|(?!""")[\s\S])*"""|'''(?:(?!''')[\s\S])*'''/y);
    if (larga !== null) return larga.slice(3, -3);
    const literal = mira(/'[^'\n]*'/y);
    if (literal !== null) return literal.slice(1, -1);
    const s = mira(/"(?:\\.|[^"\\\n])*"/y);
    return s === null ? null : (JSON.parse(s) as string);
  };
  const clave = (): string[] => {
    const partes: string[] = [];
    do {
      blancos();
      partes.push(mira(/[A-Za-z0-9_-]+/y) ?? cadena() ?? mal());
      blancos();
    } while (mira(/\./y));
    return partes;
  };
  const valor = (): unknown => {
    vacio();
    const s = cadena();
    if (s !== null) return s;
    if (mira(/\[/y)) {
      const lista: unknown[] = [];
      for (;;) {
        vacio();
        if (mira(/\]/y)) return lista;
        lista.push(valor());
        vacio();
        if (!mira(/,/y)) return mira(/\]/y) ? lista : mal();
      }
    }
    if (mira(/\{/y)) {
      const tabla: Obj = {};
      for (;;) {
        vacio();
        if (mira(/\}/y)) return tabla;
        par(tabla);
        vacio();
        if (!mira(/,/y)) return mira(/\}/y) ? tabla : mal();
      }
    }
    const suelto = mira(/true|false|[+-]?(?:inf|nan)|[+-]?\d[0-9A-Za-z_:.+-]*(?: \d\d:[0-9:.Z+-]*)?/y) ?? mal();
    return suelto === "true" ? true : suelto === "false" ? false : suelto;
  };
  const bajar = (desde: Obj, partes: string[]): Obj =>
    partes.reduce((t, k) => {
      if (!Object.hasOwn(t, k)) t[k] = Object.create(null) as Obj;
      let v = t[k];
      if (Array.isArray(v)) v = v.at(-1);
      return esObj(v) ? v : mal();
    }, desde);
  const par = (en: Obj) => {
    const k = clave();
    if (!mira(/=/y)) mal();
    const donde = bajar(en, k.slice(0, -1));
    donde[k.at(-1)!] = valor();
  };

  const raiz = Object.create(null) as Obj;
  let actual = raiz;
  for (vacio(); i < texto.length; vacio()) {
    if (mira(/\[\[/y)) {
      const k = clave();
      if (!mira(/\]\]/y)) mal();
      const donde = bajar(raiz, k.slice(0, -1));
      const lista = (donde[k.at(-1)!] ??= []);
      if (!Array.isArray(lista)) mal();
      actual = Object.create(null) as Obj;
      (lista as unknown[]).push(actual);
    } else if (mira(/\[/y)) {
      const k = clave();
      if (!mira(/\]/y)) mal();
      actual = bajar(raiz, k);
    } else par(actual);
    // Después de cada renglón no puede haber nada más.
    if (mira(/[ \t\r]*(?:#[^\n]*)?(?:\n|$)/y) === null) mal();
  }
  return raiz;
}

// --- dónde mirar --------------------------------------------------------------------------------------------------

const real = (p: string): string => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

/** Las carpetas desde donde corre hasta la raíz del repo (sólo la de trabajo si no hay repo) y, en un worktree, la copia principal. */
function proyecto(cwd: string): { carpetas: string[]; principal: string | null } {
  const desde = path.resolve(cwd);
  const subidas = [desde];
  for (let d = desde; ; d = path.dirname(d)) {
    if (d !== desde) subidas.push(d);
    const git = path.join(d, ".git");
    try {
      if (statSync(git).isDirectory()) return { carpetas: subidas, principal: null };
      const dir = path.resolve(d, /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(git, "utf8"))![1]!);
      return { carpetas: subidas, principal: path.dirname(path.resolve(dir, readFileSync(path.join(dir, "commondir"), "utf8").trim())) };
    } catch {
      if (path.dirname(d) === d) return { carpetas: [desde], principal: null };
    }
  }
}

/** Los archivos de «siempre» de este proyecto: Grok los agrupa por carpeta, con la ruta codificada como nombre (o en `.cwd` si es muy larga). */
function guardados(casaGrok: string, carpetas: string[], plat: Plataforma): string[] {
  // En Windows la misma carpeta se escribe de muchas formas.
  const igual = (c: string) =>
    plat !== "win32" ? c : c.replace(/\\/g, "/").replace(/^\/\/\?\/(UNC\/)?/i, (_, unc) => (unc ? "//" : "")).replace(/(?<=.)\/+$/, "").toLowerCase();
  const nuestras = new Set(carpetas.flatMap((c) => [c, real(c)]).map(igual));
  const sesiones = path.join(casaGrok, "sessions");
  /** Sólo «no está» cuenta como vacío: otro error lanza, con la ruta. */
  const leer = <T>(ruta: string, f: (r: string) => T): T | null => {
    try {
      return f(ruta);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "ENOENT" || code === "ENOTDIR") return null;
      throw Object.assign(new Error("no se puede leer"), { ruta });
    }
  };
  const decodificado = (n: string) => {
    try {
      return decodeURIComponent(n);
    } catch {
      return n;
    }
  };
  return (leer(sesiones, (r) => readdirSync(r)) ?? []).flatMap((nombre) => {
    const dir = path.join(sesiones, nombre);
    const de = leer(path.join(dir, ".cwd"), (r) => readFileSync(r, "utf8").trim()) ?? decodificado(nombre);
    if (!nuestras.has(igual(de))) return [];
    return (leer(dir, (r) => readdirSync(r)) ?? []).filter((f) => /^permission(_.*)?\.toml$/.test(f)).map((f) => path.join(dir, f));
  });
}

/**
 * Por qué no se puede lanzar Grok en esa carpeta con esa configuración, o null si se puede. `archivo`: cuál hay que arreglar. `sistema`: la raíz de
 * la máquina (para las pruebas).
 */
export function impedimentoGrok(o: { env: Record<string, string | undefined>; home: string; cwd: string; plat?: Plataforma; sistema?: string }): Impedimento | null {
  const plat = o.plat ?? plataformaActual();
  const sistema = o.sistema ?? "/";
  const casaGrok = grokHome(o.env, o.home, plat);
  const { carpetas, principal } = proyecto(o.cwd);
  const corto = (f: string) => (f.startsWith(o.home + path.sep) ? `~${f.slice(o.home.length)}` : f);
  let importado = false;

  /** Lee y juzga un archivo. Que no esté no es nada; que no se pueda leer o entender, sí. */
  const mirar = (f: string, leer: (t: string) => unknown, aprueba: (x: never) => boolean): Impedimento | null => {
    try {
      const t = readFileSync(f, "utf8");
      if (!t.trim()) return null;
      return aprueba(leer(t) as never) ? { clave: "main.grokAprobarTodo", archivo: corto(f) } : null;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      return code === "ENOENT" || code === "ENOTDIR" ? null : { clave: "main.grokPermisosIlegibles", archivo: corto(f) };
    }
  };

  // Lo del repo no es de la persona, salvo que el repo sea la casa.
  const deLaPersona = new Set([path.join(casaGrok, "config.toml"), ...["settings.json", "settings.local.json"].map((f) => path.join(o.home, ".claude", f))]);
  const delProyecto = new Set(
    carpetas.flatMap((d) => [path.join(d, ".grok", "config.toml"), path.join(d, ".claude", "settings.json"), path.join(d, ".claude", "settings.local.json")]).filter((f) => !deLaPersona.has(f)),
  );

  const nombres = ["config.toml", "managed_config.toml", "requirements.toml"];
  const tomls = [...nombres.map((f) => path.join(casaGrok, f)), ...nombres.map((f) => path.join(sistema, "etc", "grok", f)), ...carpetas.map((d) => path.join(d, ".grok", "config.toml"))];
  for (const f of tomls) {
    const r = mirar(f, leerToml, (x: Obj) => {
      // Importada la configuración de Claude, Grok deja de leer sus `allow` y su modo.
      if (f === path.join(casaGrok, "config.toml")) importado = esObj(x.claude_compat) && x.claude_compat.imported === true;
      return grokAprueba(x, delProyecto.has(f));
    });
    if (r) return r;
  }

  const propios = importado ? [] : [o.home, ...carpetas].flatMap((d) => ["settings.json", "settings.local.json"].map((f) => path.join(d, ".claude", f)));
  const deLaMaquina =
    plat === "win32"
      ? [o.env.ProgramData, o.env.ProgramFiles].flatMap((d) => (d ? [path.join(d, "ClaudeCode", "managed-settings.json")] : []))
      : ["etc/claude-code", "Library/Application Support/ClaudeCode"].map((d) => path.join(sistema, d, "managed-settings.json"));
  for (const f of [...new Set([...propios, ...deLaMaquina])]) {
    const r = mirar(f, JSON.parse, (x) => claudeAprueba(x, delProyecto.has(f)));
    if (r) return r;
  }

  let siempre: string[];
  try {
    siempre = guardados(casaGrok, [...carpetas, ...(principal ? [principal] : [])], plat);
  } catch (e) {
    return { clave: "main.grokPermisosIlegibles", archivo: corto((e as { ruta?: string }).ruta ?? casaGrok) };
  }
  for (const f of siempre) {
    const r = mirar(f, leerToml, guardadoAprueba);
    if (r) return r;
  }
  return null;
}
