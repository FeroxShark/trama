// Conectar Grok desde Ajustes > Plan y cupos: corre `grok login --device-code`, saca de lo que imprime el enlace y el código, y los da a la
// ventana hasta que la persona termina, cancela o vence. Reglas (docs/reglas/grok.md):
// - El código vive sólo en memoria: no se guarda, no se loguea y no viaja en el aviso `grok:cambio` (que llega a todos los clientes, también
//   al celular): quien puede conectar lo pide aparte con `grok:estado`, que por la tailnet no existe.
// - El enlace sale sólo si es https de un dominio oficial de xAI: otro no se muestra nunca, y si al vencer el plazo no salió uno oficial se corta el programa.
// - Sin clave de API (`entornoConsultaGrok`) y sin abrir el navegador de la PC (`envSinNavegador`): lo abre la persona, donde quiera.
// - El programa va en su propio grupo y se mata el árbol entero al cancelar, al vencer y al salir de Trama: nunca queda suelto.
import { execFile, spawn } from "node:child_process";
import { envSinNavegador, hallarGrok, paraLanzar, pathConLocal } from "./binario.ts";
import { entornoConsultaGrok } from "./cli/grok-modelos.ts";
import { errorT, textoT } from "./errores.ts";
import { hijoEnGrupo, matarArbol, matarArbolAlSalir } from "./procesos.ts";
import { plataformaActual, type Plataforma } from "./rutas.ts";
import { enlaceOficialGrok } from "./grok-enlace.ts";

export type FaseGrok = "nada" | "pidiendo" | "codigo" | "comprobando" | "listo" | "cancelado" | "vencido" | "fallo";
export type EstadoLoginGrok = {
  fase: FaseGrok;
  /** Sólo con `codigo`: a dónde ir y qué escribir. `codigo` es null si el enlace ya lo trae y el programa no lo dijo aparte. */
  url?: string;
  codigo?: string | null;
  /** Hasta cuándo vale (ms). */
  vence?: number;
  /** Sólo con `fallo`: texto con clave de i18n o lo que dijo el programa. */
  error?: string;
};

/** Cuánto se espera a la persona si el programa no dice cuándo vence el código. */
export const TOPE_LOGIN_GROK_MS = 15 * 60_000;
/** Cuánto puede tardar en mostrar el enlace. */
export const TOPE_ENLACE_GROK_MS = 60_000;
/** De lo que imprime se guarda esto: el enlace y el código salen al principio. */
const SALIDA_MAX = 16 * 1024;
const GRACIA_MS = 3000;

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]/g;
const FORMA_CODIGO = "[A-Z0-9]{3,8}(?:-[A-Z0-9]{3,8})+";

/** El enlace, el código y cuándo vence, de lo que imprimió el programa. `ajeno`: hay enlace, pero no es de xAI. `null`: todavía no hay enlace. */
export function leerLoginGrok(salida: string): { url: string; codigo: string | null; venceMs: number | null } | "ajeno" | null {
  const t = salida.replace(ANSI, "");
  const enlaces = [...t.matchAll(/https?:\/\/[^\s"'<>`]+/gi)].map((m) => m[0].replace(/[).,;:]+$/, ""));
  if (!enlaces.length) return null;
  const oficiales = enlaces.map(enlaceOficialGrok).filter((u) => u !== null);
  if (!oficiales.length) return "ajeno";
  // Con el código adentro del enlace no hay que escribirlo: ése primero. Si no, el de dispositivo (`…/device`): otro oficial puede ser la ayuda.
  const deUrl = (u: string) => new URL(u).searchParams.get("user_code");
  const url = oficiales.find(deUrl) ?? oficiales.find((u) => /\/device\/?$/.test(new URL(u).pathname)) ?? oficiales[0]!;
  const sinEnlaces = t.replace(/https?:\/\/\S+/gi, " ");
  const enUrl = deUrl(url);
  // El del enlace manda: es el mismo que dice aparte, y así se reconoce también uno sin guion.
  const delEnlace = enUrl && /^[A-Z0-9-]{4,20}$/i.test(enUrl) ? enUrl : null;
  const dicho = new RegExp(`\\b(${FORMA_CODIGO})\\b`).exec(sinEnlaces)?.[1] ?? /\bcode\b[^\n:]*:\s*([A-Z0-9]{4,12})\b/i.exec(sinEnlaces)?.[1] ?? null;
  const v = /\b(?:expires?|valid)\b[^\n]{0,30}?\b(\d{1,4})\s*(s|sec|seconds?|m|min|minutes?)\b/i.exec(sinEnlaces);
  const venceMs = v ? Number(v[1]) * (/^m/i.test(v[2]!) ? 60_000 : 1000) : null;
  return { url, codigo: delEnlace ?? dicho, venceMs: venceMs && venceMs > 0 ? Math.min(venceMs, 60 * 60_000) : null };
}

export type DepsLoginGrok = {
  env: Record<string, string | undefined>;
  home: string;
  plat?: Plataforma;
  /** ¿Quedó con sesión? Se pregunta al terminar bien. */
  verificar: () => Promise<boolean>;
  /** Cada cambio de fase (sin el código). */
  avisar: (fase: FaseGrok) => void;
  buscar?: () => string | null;
  topeMs?: number;
  topeEnlaceMs?: number;
  graciaMs?: number;
};

export type LoginGrok = { leer(): EstadoLoginGrok; conectar(): EstadoLoginGrok; cancelar(): EstadoLoginGrok; salir(): Promise<void>; cerrar(): void };

const ultimaLinea = (t: string) => t.replace(ANSI, "").trim().split(/\r?\n/).filter((l) => l.trim() && !/https?:\/\//i.test(l)).at(-1)?.trim().slice(0, 200) ?? "";
const entorno = (d: DepsLoginGrok, plat: Plataforma) => envSinNavegador({ ...entornoConsultaGrok(d.env), PATH: pathConLocal(d.env, d.home, plat) }, plat) as NodeJS.ProcessEnv;

/** Un solo login a la vez: pedirlo de nuevo con uno en curso devuelve el mismo código. */
export function crearLoginGrok(d: DepsLoginGrok): LoginGrok {
  const plat = d.plat ?? plataformaActual();
  const buscar = d.buscar ?? (() => hallarGrok(d.env, d.home, undefined, plat));
  let estado: EstadoLoginGrok = { fase: "nada" };
  /** Corta el que está en curso (mata el árbol y apaga sus relojes). */
  let cortar: (() => void) | null = null;
  /** Los programas que todavía no cerraron: al salir de Trama se matan todos, también uno recién cancelado que ignora el TERM. */
  const vivos = new Set<number>();
  const poner = (e: EstadoLoginGrok) => {
    const cambio = e.fase !== estado.fase;
    estado = e;
    if (cambio) d.avisar(e.fase);
  };
  const enCurso = () => estado.fase === "pidiendo" || estado.fase === "codigo" || estado.fase === "comprobando";

  function conectar(): EstadoLoginGrok {
    if (enCurso()) return estado;
    const bin = buscar();
    if (!bin) {
      poner({ fase: "fallo", error: textoT("main.grokFalta") });
      return estado;
    }
    const env = entorno(d, plat);
    const l = paraLanzar(bin, ["login", "--device-code"], env, plat);
    const hijo = spawn(l.file, l.args, { env, cwd: d.home, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, windowsVerbatimArguments: l.verbatim, detached: hijoEnGrupo(plat) });
    let salida = "";
    const pid = hijo.pid;
    if (pid) vivos.add(pid);
    let mio = true;
    let reloj: NodeJS.Timeout | undefined;
    let quieto: NodeJS.Timeout | undefined;
    let ajeno = false;
    const soltar = () => {
      mio = false;
      clearTimeout(reloj);
      clearTimeout(quieto);
      cortar = null;
      salida = "";
    };
    const matar = () => {
      if (!pid || !vivos.has(pid)) return;
      matarArbol(pid, "SIGTERM", { plat });
      setTimeout(() => vivos.has(pid) && matarArbol(pid, "SIGKILL", { plat }), d.graciaMs ?? GRACIA_MS).unref();
    };
    const terminar = (e: EstadoLoginGrok) => {
      if (!mio) return;
      soltar();
      matar();
      poner(e);
    };
    cortar = () => {
      soltar();
      matar();
    };
    const mirar = (texto: string) => {
      if (!mio) return;
      const r = leerLoginGrok(texto);
      if (r === null) return;
      // Puede ser un aviso que sale antes del enlace de verdad: se espera uno oficial hasta el plazo de siempre, sin mostrar el ajeno.
      if (r === "ajeno") return void (ajeno = true);
      // El enlace puede llegar una línea antes que el código: se completa con lo que siga.
      if (estado.fase === "codigo" && (estado.codigo !== null || r.codigo === null)) return;
      const espera = r.venceMs ?? d.topeMs ?? TOPE_LOGIN_GROK_MS;
      clearTimeout(reloj);
      reloj = setTimeout(() => terminar({ fase: "vencido" }), espera);
      const faltaba = estado.fase === "codigo";
      poner({ fase: "codigo", url: r.url, codigo: r.codigo, vence: Date.now() + espera });
      if (faltaba) d.avisar("codigo");
    };
    const llega = (x: string) => {
      if (!mio) return;
      salida = (salida + x).slice(0, SALIDA_MAX);
      clearTimeout(quieto);
      // Una línea a medio llegar no se lee (un enlace cortado parece entero); si nada sigue, era la última.
      mirar(salida.slice(0, salida.lastIndexOf("\n") + 1));
      if (mio) quieto = setTimeout(() => mirar(salida), 300);
    };
    for (const s of [hijo.stdout!, hijo.stderr!]) s.setEncoding("utf8").on("data", llega);
    hijo.on("error", (e: NodeJS.ErrnoException) => {
      if (pid) vivos.delete(pid);
      terminar({ fase: "fallo", error: textoT(e.code === "ENOENT" ? "main.grokFalta" : "main.grokRoto") });
    });
    hijo.on("close", (rc) => {
      if (pid) vivos.delete(pid);
      if (!mio) return;
      if (rc !== 0) return terminar(/\bexpired\b/i.test(salida) ? { fase: "vencido" } : { fase: "fallo", error: ultimaLinea(salida) || textoT("main.grokLoginFallo") });
      const yo = cortar;
      clearTimeout(reloj);
      clearTimeout(quieto);
      poner({ fase: "comprobando" });
      void d.verificar().catch(() => false).then((ok) => cortar === yo && terminar(ok ? { fase: "listo" } : { fase: "fallo", error: textoT("main.grokLoginSinSesion") }));
    });
    reloj = setTimeout(() => terminar({ fase: "fallo", error: textoT(ajeno ? "main.grokEnlaceAjeno" : "main.grokSinEnlace") }), d.topeEnlaceMs ?? TOPE_ENLACE_GROK_MS);
    poner({ fase: "pidiendo" });
    return estado;
  }

  return {
    leer: () => estado,
    conectar,
    cancelar() {
      if (enCurso()) {
        cortar?.();
        poner({ fase: "cancelado" });
      }
      return estado;
    },
    /** `grok logout`: borra la sesión guardada en esta máquina. */
    async salir() {
      cortar?.();
      const bin = buscar();
      if (!bin) throw errorT("main.grokFalta");
      const env = entorno(d, plat);
      const l = paraLanzar(bin, ["logout"], env, plat);
      await new Promise<void>((ok, no) =>
        execFile(l.file, l.args, { env, timeout: 15_000, windowsHide: true, windowsVerbatimArguments: l.verbatim }, (e, o, r) => (e ? no(ultimaLinea(`${o}\n${r}`) ? new Error(ultimaLinea(`${o}\n${r}`)) : errorT("main.grokRoto")) : ok())).stdin?.end(),
      );
      poner({ fase: "nada" });
    },
    cerrar() {
      cortar?.();
      for (const pid of vivos) matarArbolAlSalir(pid, { plat });
      estado = { fase: "nada" };
    },
  };
}

