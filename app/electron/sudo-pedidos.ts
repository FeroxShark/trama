// Pedidos de sudo de un líder: el líder pide correr un comando con sudo, la persona lo ve (cambia el comando si quiere) y aprueba con
// su clave o rechaza. Puro (la guardia, el ejecutor, la auditoría, las máquinas y el reloj se inyectan; el vencimiento usa setTimeout):
// lo prueba tests/sudo-pedidos.test.ts. Forma igual a preguntas-chat.ts.
//
// Reglas: la guardia de destructive-guard corre antes de crear la tarjeta y de nuevo sobre el texto editado. Un solo uso: lo que
// resuelve (ejecutar, rechazar, vencer) cierra el pedido. La clave sólo viaja por stdin (`correrSudo`), nunca en argv ni en env, y
// no se guarda: ni la auditoría, ni la vista, ni el resultado la llevan. Lo único que va a disco es la auditoría JSONL.
// La contraseña se comprueba ANTES de llamar a sudo (`comprobar`, clave-pc.ts): una mala por `sudo -S` suma dos fallos en pam_faillock y a
// los tres la cuenta queda bloqueada. El tope es el mismo de actualizar desde el celular.
//
// Todo corre adentro de un solo sudo (sudo-comando.ts): el programa ve el `SUDO_USER` de la persona, y el comando que no se puede dejar así,
// o que no se lee como es (caracteres invisibles), no se corre.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolverMotor } from "./cli/pa/entorno.ts";
import { recursosDe } from "./comandos-instalar.ts";
import { configTrama } from "./rutas.ts";
import type { ResultadoClave } from "./clave-pc.ts";
import { porQueNoCorre, sinSudo } from "./sudo-comando.ts";
import { cerrarAuditoria, rutaAuditoria } from "./sudo-historial.ts";

export type Maquina = { host?: string };
export type Maquinas = Record<string, Maquina>;
/** Las máquinas, fijas o leídas en cada uso (el núcleo relee el archivo: un cambio vale sin reiniciar). */
export type FuenteMaquinas = Maquinas | (() => Maquinas);
const maquinaDe = (f: FuenteMaquinas, nombre: string): Maquina | null => {
  const m = typeof f === "function" ? f() : f;
  return Object.hasOwn(m, nombre) ? m[nombre]! : null;
};

/** Lo que devuelve el ejecutor (un sudo que terminó, o que no se pudo lanzar: `error`). */
export type Salida = { codigo: number; salida: string; stderr: string; error?: string };
export type Ejecutor = (maquina: string, comando: string, clave: string) => Promise<Salida>;
/** La guardia: el motivo si bloquea, `null` si el comando pasa. */
export type Guardia = (comando: string) => Promise<string | null> | string | null;
/**
 * Quién pide, según el núcleo. `comprobado`: el pedido trajo la etiqueta de un líder que está corriendo, y `nombre`/`proyecto` son los de
 * ese líder. Si no, son los del sid que el pedido dice ser (vacíos si no hay ninguno así): cualquiera puede decirlo.
 */
export type OrigenSudo = { comprobado: boolean; nombre: string; proyecto: string };
const SIN_ORIGEN: OrigenSudo = { comprobado: false, nombre: "", proyecto: "" };
export type Registro = { id: string; lider: string; origen?: OrigenSudo; maquina: string; comandoPedido: string; comandoFinal: string; editado: boolean; estado: string; codigo: number | null; ts: number };

/** Lo que el líder recibe cuando su pedido termina (una sola vez). */
export type ResultadoSudo =
  | { estado: "ejecutado"; salida: string; codigo: number; editado: boolean; comando: string }
  | { estado: "rechazado" }
  | { estado: "vencido" }
  | { estado: "bloqueado"; motivo: string }
  | { estado: "error"; motivo: string };

/** Lo que devuelve aprobar(): o el resultado final, o un error (el pedido sigue pendiente salvo que diga lo contrario). */
export type ResultadoAprobar = ResultadoSudo | ErrorClave | { error: "no pendiente" | "en curso" | "vacío" | string };
/** No se corrió nada por la contraseña. `clave_incorrecta`: con `quedan` intentos. `clave_tope`: frenado, faltan `minutos`. */
export type ErrorClave = { error: "clave_incorrecta"; quedan?: number; minutos?: number } | { error: "clave_tope"; minutos: number } | { error: "clave_en-curso" | "clave_sin-clave" | "clave_sin-sudo" | "clave_fallo" | "clave_vacia" };

/** Lo que contesta `clave-pc.ts` como lo recibe la ventana (que lo pone en palabras); `null` si la contraseña es buena. */
export function errorDeClave(r: ResultadoClave): ErrorClave | null {
  if (r.ok) return null;
  if (r.motivo === "mal") return { error: "clave_incorrecta", quedan: r.quedan, minutos: r.minutos };
  if (r.motivo === "tope") return { error: "clave_tope", minutos: r.minutos };
  return { error: `clave_${r.motivo}` };
}

export type PedidoSudoVista = { id: string; lider: string; maquina: string; comando: string; motivo: string; creado: number; vence: number; origen: OrigenSudo; error?: string };

type Pendiente = PedidoSudoVista & { comandoPedido: string; resolver: (r: ResultadoSudo) => void; timer: ReturnType<typeof setTimeout>; enCurso: boolean };

/** Frases con las que sudo -S avisa de clave mal (en stderr, con código distinto de 0). */
const CLAVE_MAL = /incorrect password|Sorry, try again|no password was provided/i;

/** Comillas POSIX seguras para pasar un comando a `sh -c` en el otro lado de ssh. */
export const citado = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

const HOST_OK = /^[A-Za-z0-9][\w.@:-]*$/;

/** Las máquinas de `~/.config/trama/maquinas-sudo.json`; sin archivo (o roto), sólo esta. Un host raro se tira. */
export const MAQUINAS_DEFAULT: Maquinas = { local: {} };
export function leerMaquinas(ruta = path.join(configTrama(), "maquinas-sudo.json")): Maquinas {
  let j: unknown;
  try {
    j = JSON.parse(readFileSync(ruta, "utf8"));
  } catch {
    return { ...MAQUINAS_DEFAULT };
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { ...MAQUINAS_DEFAULT };
  const r: Maquinas = {};
  for (const [nombre, v] of Object.entries(j as Record<string, unknown>)) {
    if (!/^[\w-]+$/.test(nombre) || !v || typeof v !== "object") continue;
    const host = (v as { host?: unknown }).host;
    if (host === undefined) r[nombre] = {};
    else if (typeof host === "string" && HOST_OK.test(host)) r[nombre] = { host };
  }
  return Object.keys(r).length ? r : { ...MAQUINAS_DEFAULT };
}

/** Binarios por defecto: fuera de Windows, rutas absolutas (un PATH ajeno no cambia qué sudo corre). */
export function binariosPorDefecto(plat: NodeJS.Platform = process.platform): { sudo: string; ssh: string } {
  return plat === "win32" ? { sudo: "sudo", ssh: "ssh" } : { sudo: "/usr/bin/sudo", ssh: "/usr/bin/ssh" };
}

const LIMITE_SEG_DEFAULT = 900;
const LIMITE_SALIDA_DEFAULT = 1_000_000;
const MARCA_CORTE = "\n[salida cortada]";

/**
 * El ejecutor real. `local`: `sudo -S -k -p "" -- timeout -k 5 <seg> sh -c <comando>` con LC_ALL=C; otra máquina: lo mismo por ssh con
 * BatchMode y el comando remoto empieza con `LC_ALL=C LANG=C /usr/bin/sudo`. La clave va sólo por stdin (+ salto de línea) y se cierra
 * stdin. `timeout` corta desde adentro de sudo (un proceso sin root no mata a sudo). Cada salida guarda hasta `limiteSalida` caracteres.
 * Del comando se saca el `sudo` de cada tramo (`sinSudo`) y corre en la carpeta personal (`CARPETA_SUDO`), acá y donde deja ssh.
 * En Windows no hay `local` (no se ejecuta sudo ahí).
 */
export function correrSudo(maquinas: FuenteMaquinas, bins: { sudo?: string; ssh?: string; plataforma?: NodeJS.Platform; limiteSeg?: number; limiteSalida?: number } = {}): Ejecutor {
  const plat = bins.plataforma ?? process.platform;
  const porDefecto = binariosPorDefecto(plat);
  const seg = bins.limiteSeg ?? LIMITE_SEG_DEFAULT;
  const tope = bins.limiteSalida ?? LIMITE_SALIDA_DEFAULT;
  return (maquina, comando, clave) => {
    const m = maquinaDe(maquinas, maquina);
    if (!m) return Promise.resolve({ codigo: -1, salida: "", stderr: "", error: "maquina desconocida" });
    if (!m.host && plat === "win32") return Promise.resolve({ codigo: -1, salida: "", stderr: "", error: "no disponible" });
    // Los que llaman ya lo miraron para decirlo antes de pedir la contraseña; acá no pasa ninguno igual.
    const raiz = sinSudo(comando);
    const no = porQueNoCorre(comando);
    if (raiz === null || no) return Promise.resolve({ codigo: -1, salida: "", stderr: "", error: no ?? "sudo adentro" });
    const [bin, args, env] = m.host
      ? [bins.ssh ?? porDefecto.ssh, ["-T", "-o", "BatchMode=yes", m.host, `LC_ALL=C LANG=C /usr/bin/sudo -S -k -p "" -- timeout -k 5 ${seg} sh -c ${citado(raiz)}`], undefined]
      : [bins.sudo ?? porDefecto.sudo, ["-S", "-k", "-p", "", "--", "timeout", "-k", "5", String(seg), "sh", "-c", raiz], { ...process.env, LC_ALL: "C", LANG: "C" }];
    return new Promise<Salida>((resolver) => {
      let salida = "";
      let stderr = "";
      let cortada = false;
      let hecho = false;
      // Agrega d hasta el tope; lo que sobra se descarta y marca la salida como cortada.
      const añadir = (actual: string, d: string): string => {
        const falta = tope - actual.length;
        if (d.length <= falta) return actual + d;
        cortada = true;
        return actual + d.slice(0, Math.max(0, falta));
      };
      const salidaFinal = () => (cortada ? salida + MARCA_CORTE : salida);
      const fin = (r: Salida) => {
        if (!hecho) resolver(r);
        hecho = true;
      };
      const p = spawn(bin, args, { windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env, cwd: homedir() });
      p.stdout.setEncoding("utf8").on("data", (d: string) => (salida = añadir(salida, d)));
      p.stderr.setEncoding("utf8").on("data", (d: string) => (stderr = añadir(stderr, d)));
      p.on("error", (e) => fin({ codigo: -1, salida: salidaFinal(), stderr: e.message }));
      p.on("close", (codigo) => fin({ codigo: codigo ?? -1, salida: salidaFinal(), stderr }));
      p.stdin.on("error", () => {});
      p.stdin.end(clave + "\n");
      clave = "";
    });
  };
}

/** Cuánto se espera a la guardia antes de darla por colgada. */
export const TOPE_GUARDIA_MS = 5_000;
/** El motivo cuando la guardia no pudo opinar: el comando queda bloqueado. */
const sinRevisar = (porque: string): string => `no se pudo revisar el comando (${porque}): queda bloqueado por seguridad`;

/**
 * Dónde está destructive-guard en esta instalación; `null` si no está. En la AppImage (`app.asar`) es el que viaja en
 * `resources/comandos/motor`; en lo demás (checkout, `~/.local/share/trama`, Windows) lo resuelve `resolverMotor`, como los otros hooks.
 */
export function rutaGuardia(env: NodeJS.ProcessEnv = process.env, desde = path.dirname(fileURLToPath(import.meta.url))): string | null {
  const recursos = recursosDe(path.join(desde, "sudo-pedidos.js"));
  const hooks = recursos ? path.join(recursos, "motor", "hooks") : resolverMotor(env, { desde: path.join(desde, "cli", "pa") }).hooks;
  const hook = path.join(hooks, "destructive-guard.mjs");
  return existsSync(hook) ? hook : null;
}

/**
 * La guardia de destructive-guard: corre el hook con el comando por stdin. Falla cerrada: sólo un 0 deja pasar; 2 bloquea con el motivo
 * del hook, y si el hook no está, no arranca, no lee el pedido, sale con otro código o pasa de `topeMs`, bloquea diciendo que no se pudo
 * revisar. `process.execPath` puede ser Electron: `ELECTRON_RUN_AS_NODE` lo hace correr como node.
 */
export function guardiaDestructiva(hook?: string, env: NodeJS.ProcessEnv = process.env, topeMs = TOPE_GUARDIA_MS): Guardia {
  return (comando) =>
    new Promise((resolver) => {
      try {
        // Se busca en cada pedido: una actualización puede mover el motor con Trama abierta.
        const ruta = hook ?? rutaGuardia(env);
        if (!ruta || !existsSync(ruta)) return resolver(sinRevisar("no encuentro destructive-guard"));
        const p = spawn(process.execPath, [ruta], { windowsHide: true, env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["pipe", "pipe", "pipe"] });
        const timer = setTimeout(() => {
          resolver(sinRevisar("destructive-guard no contestó a tiempo"));
          p.kill("SIGKILL");
        }, topeMs);
        const fin = (motivo: string | null) => {
          clearTimeout(timer);
          resolver(motivo);
        };
        let err = "";
        let sinLeer = false;
        p.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
        p.stdout.resume();
        p.on("error", () => fin(sinRevisar("destructive-guard no arrancó")));
        p.on("close", (codigo) => {
          if (codigo === 2) fin(err.trim() || "bloqueado por destructive-guard");
          else if (codigo !== 0) fin(sinRevisar(`destructive-guard falló, código ${codigo ?? "ninguno"}`));
          else fin(sinLeer ? sinRevisar("destructive-guard no leyó el pedido") : null);
        });
        p.stdin.on("error", () => (sinLeer = true));
        p.stdin.end(JSON.stringify({ tool_name: "Bash", tool_input: { command: comando } }));
      } catch {
        resolver(sinRevisar("destructive-guard no arrancó"));
      }
    });
}

/** La auditoría en disco (JSONL, en el directorio de estado de la app). Sin clave, nunca. */
export function auditorEnDisco(ruta = rutaAuditoria()): (r: Registro) => void {
  return (r) => {
    try {
      mkdirSync(path.dirname(ruta), { recursive: true });
      // Sólo para su dueño: lleva los comandos enteros. La que ya estaba se cierra antes de sumarle nada.
      cerrarAuditoria(ruta);
      appendFileSync(ruta, JSON.stringify(r) + "\n", { encoding: "utf8", mode: 0o600 });
    } catch {
      // la auditoría no puede tirar el pedido: si falla, se sigue
    }
  };
}

export type DepSudo = {
  ahora: () => number;
  correr: Ejecutor;
  auditar: (r: Registro) => void;
  guardia: Guardia;
  /** Comprueba la contraseña en esa máquina antes de llamar a sudo. */
  comprobar: (maquina: string, clave: string) => Promise<ResultadoClave>;
  maquinas: FuenteMaquinas;
  venceMs?: number;
};

/** Tope de pedidos de sudo pendientes a la vez: lo que pase se rechaza en pedir(). */
export const MAX_PENDIENTES = 5;

/** Lo que se le contesta al líder: lo puede escribir de nuevo. */
const SUDO_ADENTRO = "el comando ya corre entero como root: mandalo sin `sudo` adentro (ni con opciones, ni entre comillas)";

export function crearSudoPedidos(d: DepSudo) {
  const venceMs = d.venceMs ?? 10 * 60_000;
  const pendientes_ = new Map<string, Pendiente>();
  const oyentes = new Set<(v: PedidoSudoVista[]) => void>();

  const vista = (p: Pendiente): PedidoSudoVista => ({ id: p.id, lider: p.lider, maquina: p.maquina, comando: p.comando, motivo: p.motivo, creado: p.creado, vence: p.vence, origen: p.origen, ...(p.error ? { error: p.error } : {}) });
  const avisar = () => {
    const v = pendientes();
    for (const cb of oyentes) cb(v);
  };
  const auditar = (p: Pendiente, estado: string, comandoFinal: string, codigo: number | null) =>
    d.auditar({ id: p.id, lider: p.lider, origen: p.origen, maquina: p.maquina, comandoPedido: p.comandoPedido, comandoFinal, editado: comandoFinal !== p.comandoPedido, estado, codigo, ts: d.ahora() });
  /** Cierra el pedido con su resultado: se saca de pendientes, se audita y se libera la promesa (una sola vez). */
  const cerrar = (p: Pendiente, r: ResultadoSudo, estado: string, codigo: number | null = null, comandoFinal = p.comandoPedido) => {
    clearTimeout(p.timer);
    pendientes_.delete(p.id);
    auditar(p, estado, comandoFinal, codigo);
    p.resolver(r);
    avisar();
  };
  const vencer = (p: Pendiente) => {
    if (p.enCurso || !pendientes_.has(p.id)) return;
    cerrar(p, { estado: "vencido" }, "vencido");
  };

  function pendientes(): PedidoSudoVista[] {
    return [...pendientes_.values()].map(vista);
  }

  return {
    /** Un líder pide correr `comando` con sudo en `maquina`. Resuelve cuando el pedido termina (una sola vez). */
    pedir(p: { lider: string; comando: string; motivo: string; maquina: string; origen?: OrigenSudo }): Promise<ResultadoSudo> {
      return (async (): Promise<ResultadoSudo> => {
        // Uno con caracteres invisibles entra igual: la persona lo ve con ellos escapados y sólo lo puede rechazar.
        if (porQueNoCorre(p.comando) === "sudo adentro") return { estado: "error", motivo: SUDO_ADENTRO };
        let motivoBloqueo: string | null;
        try {
          motivoBloqueo = await d.guardia(p.comando);
        } catch {
          motivoBloqueo = sinRevisar("la guardia falló");
        }
        if (motivoBloqueo) return { estado: "bloqueado", motivo: motivoBloqueo };
        if (!maquinaDe(d.maquinas, p.maquina)) return { estado: "error", motivo: `máquina desconocida: ${p.maquina}` };
        if (pendientes_.size >= MAX_PENDIENTES) return { estado: "error", motivo: "demasiados pedidos de sudo pendientes" };
        const creado = d.ahora();
        const id = randomUUID();
        return new Promise<ResultadoSudo>((resolver) => {
          const pend: Pendiente = {
            id,
            lider: p.lider,
            maquina: p.maquina,
            comando: p.comando,
            comandoPedido: p.comando,
            motivo: p.motivo,
            creado,
            vence: creado + venceMs,
            origen: p.origen ?? SIN_ORIGEN,
            resolver,
            enCurso: false,
            timer: setTimeout(() => vencer(pend), venceMs),
          };
          pendientes_.set(id, pend);
          avisar();
        });
      })();
    },

    pendientes,

    /** La persona aprueba (con el comando como lo dejó, o editado) y pone su clave. Un error con clave mal deja el pedido pendiente. */
    async aprobar(id: string, comandoFinal: string, clave: string): Promise<ResultadoAprobar> {
      const p = pendientes_.get(id);
      if (!p) return { error: "no pendiente" };
      if (p.enCurso) return { error: "en curso" };
      const final = comandoFinal.trim();
      if (!final) return { error: "vacío" };
      const no = porQueNoCorre(final);
      if (no) return { error: no };
      // Sin contraseña no hay nada que probar: no gasta un intento.
      if (!clave) return { error: "clave_vacia" };
      // Se marca antes del primer await: una segunda aprobación que llegue ahora ve "en curso".
      p.enCurso = true;
      /** Deja el pedido pendiente de nuevo. Si el plazo venció mientras tanto, se cierra (vencer no actúa con enCurso). */
      const soltar = () => {
        p.enCurso = false;
        if (d.ahora() >= p.vence) vencer(p);
      };
      /** La guardia o el lanzador tiraron: el texto fijo, nunca el mensaje de la excepción. El pedido sigue pendiente. */
      const noLanzo = (): ResultadoAprobar => {
        p.error = "no se pudo lanzar";
        soltar();
        avisar();
        return { error: "no se pudo lanzar" };
      };
      let motivoBloqueo: string | null;
      try {
        motivoBloqueo = await d.guardia(final);
      } catch {
        return noLanzo();
      }
      if (motivoBloqueo) {
        p.error = "bloqueado: " + motivoBloqueo;
        soltar();
        avisar();
        return { estado: "bloqueado", motivo: motivoBloqueo };
      }
      p.error = undefined;
      let r: Salida;
      try {
        const mal = errorDeClave(await d.comprobar(p.maquina, clave));
        if (mal) {
          clave = "";
          // A las otras ventanas les llega sólo la mala: el resto (frenado, sin conexión) es de quien lo intentó y pasa solo.
          if (mal.error === "clave_incorrecta") {
            p.error = mal.error;
            auditar(p, "clave_incorrecta", final, null);
          }
          soltar();
          avisar();
          return mal;
        }
        r = await d.correr(p.maquina, final, clave);
      } catch {
        clave = "";
        return noLanzo();
      }
      clave = "";
      if (r.error) {
        // No se llegó a correr (Windows sin `local`, o un lanzamiento que falló): el pedido sigue pendiente.
        p.error = r.error;
        soltar();
        avisar();
        return { error: r.error };
      }
      if (r.codigo !== 0 && CLAVE_MAL.test(r.stderr)) {
        p.error = "clave_incorrecta";
        auditar(p, "clave_incorrecta", final, r.codigo);
        // Sin reintento automático. Si el plazo venció mientras corría el intento, se cierra ahora.
        soltar();
        avisar();
        return { error: "clave_incorrecta" };
      }
      // La salida que ve el líder: stdout y, si hay, stderr (si no, un comando que falla no explica por qué).
      const salida = r.stderr ? `${r.salida}\n${r.stderr}` : r.salida;
      const res: ResultadoSudo = { estado: "ejecutado", salida, codigo: r.codigo, editado: final !== p.comandoPedido, comando: final };
      cerrar(p, res, "ejecutado", r.codigo, final);
      return res;
    },

    /**
     * Un comando que no pidió un líder (uno del tablero, sudo-espera.ts): la misma guardia, la misma contraseña y la misma auditoría, sin
     * pedido pendiente. La persona ya lo leyó y lo aprobó.
     */
    async correrSuelto(x: { id: string; origen: OrigenSudo; maquina: string; comando: string; clave: string }): Promise<ResultadoAprobar> {
      let { clave } = x;
      const anotar = (estado: string, codigo: number | null) =>
        d.auditar({ id: x.id, lider: "", origen: x.origen, maquina: x.maquina, comandoPedido: x.comando, comandoFinal: x.comando, editado: false, estado, codigo, ts: d.ahora() });
      if (!maquinaDe(d.maquinas, x.maquina)) return { error: "maquina desconocida" };
      const no = porQueNoCorre(x.comando);
      if (no) return { error: no };
      if (!clave) return { error: "clave_vacia" };
      try {
        const motivo = await d.guardia(x.comando);
        if (motivo) return { estado: "bloqueado", motivo };
        const mal = errorDeClave(await d.comprobar(x.maquina, clave));
        if (mal) {
          if (mal.error === "clave_incorrecta") anotar("clave_incorrecta", null);
          return mal;
        }
        const r = await d.correr(x.maquina, x.comando, clave);
        if (r.error) return { error: r.error };
        if (r.codigo !== 0 && CLAVE_MAL.test(r.stderr)) {
          anotar("clave_incorrecta", r.codigo);
          return { error: "clave_incorrecta" };
        }
        anotar("ejecutado", r.codigo);
        return { estado: "ejecutado", salida: r.stderr ? `${r.salida}\n${r.stderr}` : r.salida, codigo: r.codigo, editado: false, comando: x.comando };
      } catch {
        // El texto fijo, nunca el de la excepción.
        return { error: "no se pudo lanzar" };
      } finally {
        clave = "";
      }
    },

    /** La persona rechaza: el pedido se cierra y el líder recibe `rechazado`. */
    rechazar(id: string): { ok: true } | { error: "no pendiente" | "en curso" } {
      const p = pendientes_.get(id);
      if (!p) return { error: "no pendiente" };
      if (p.enCurso) return { error: "en curso" };
      cerrar(p, { estado: "rechazado" }, "rechazado");
      return { ok: true };
    },

    /** Cada cambio de la lista de pendientes (para la ventana). Devuelve cómo dejar de escuchar. */
    alCambiar(cb: (v: PedidoSudoVista[]) => void): () => void {
      oyentes.add(cb);
      return () => oyentes.delete(cb);
    },
  };
}

export type SudoPedidos = ReturnType<typeof crearSudoPedidos>;
