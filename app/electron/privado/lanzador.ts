// Privado: lo puro para arrancar un `claude` encerrado (bóveda cifrada + modelo local, sólo Linux).
// No lanza procesos ni lee el disco: arma los argv y el entorno, y los devuelve. Sin `fs`, `child_process`
// ni `process.env`: el entorno va sólo por el `env` del spawn, nunca por argv (la línea de comando la lee
// cualquiera y termina en el journal si el proceso crashea).
import { posix } from "node:path";
import { argvLider, cuerpoLocal, esLoopback } from "../lider-arma.ts";

/** Lo que dice el asistente de Privado: trabaja sólo en la bóveda, con internet por Bash, sin workers ni pendientes de otros proyectos. */
export const PROMPT_PRIVADO = [
  "Sos un asistente local que corre entero en la GPU de esta máquina (un modelo local, no Claude), dentro de la sección Privado de Trama.",
  "Trabajás sólo en /boveda: ahí están los archivos y los proyectos que te muestran.",
  "Tenés internet por Bash (curl, git, pip, npm). No alcanzás la red local ni los servicios de esta máquina.",
  "Las skills, los plugins y los MCP viven en /boveda/estado.",
  "Contestá en el idioma en que te escriben, claro y al grano.",
  "Tenés herramientas para leer, buscar y editar archivos y para correr comandos dentro de la bóveda: usalas cuando hagan falta y contá qué hiciste.",
  "No lanzás workers ni delegás: el trabajo lo hacés vos, acá, sin subagentes.",
  "Antes de algo que no se deshace (borrar, sobrescribir, mover fuera de la bóveda), preguntá.",
].join("\n");

/** Lo que el guardián (`unshare`) lanza: su propio namespace de usuario, mount, red, pid. El nodo y el guion los pone quien llama. */
export function argvGuardian({ nodo, guion, args }: { nodo: string; guion: string; args: string[] }): { cmd: string; args: string[] } {
  return { cmd: "unshare", args: ["-Urmnp", "--fork", "--kill-child", "--mount-proc", nodo, guion, ...args] };
}

/** Una ruta del sistema que el encierro ve: un enlace (`--symlink`) o un bind de sólo lectura (`--ro-bind`). */
export type RutaSistema = { ruta: "/lib" | "/lib64" | "/bin" | "/sbin"; enlace: string | null };

/** Dentro de `/boveda`, sólo la carpeta o algo por debajo (no `/bovedax`). */
const DENTRO_DE_BOVEDA = (cwd: string) => cwd === "/boveda" || cwd.startsWith("/boveda/");

/**
 * El comando que mete el proceso en el namespace del guardián y lo encierra con bwrap: sin privilegios (`uid` no 0), con
 * la red del guardián (internet sin LAN ni loopback del host, red.ts), sin ver el home ni el resto del disco, con la
 * bóveda como `/boveda`. `--core=1:1` (y no 0): el kernel aborta el
 * volcado de memoria, y systemd-coredump no anota entorno ni línea de comando en el journal.
 */
export function argvEncierro(x: {
  pidGuardian: number;
  uid: number;
  gid: number;
  montaje: string;
  claude: string;
  cwd: string;
  resolv: { origen: string; destino: string | null };
  sistema: RutaSistema[];
  comando: string[];
}): { cmd: string; args: string[] } {
  if (!Number.isInteger(x.pidGuardian) || x.pidGuardian <= 0) throw new Error("pid del guardián raro");
  if (!Number.isInteger(x.uid) || x.uid <= 0) throw new Error("el encierro no corre como root (uid 0 o raro)");
  if (!Number.isInteger(x.gid) || x.gid < 0) throw new Error("gid raro");
  if (!DENTRO_DE_BOVEDA(x.cwd)) throw new Error("cwd fuera de /boveda");
  const { origen, destino } = x.resolv;
  const limpia = (r: string) => posix.isAbsolute(r) && posix.normalize(r) === r;
  if (!limpia(origen) || origen === x.montaje || origen.startsWith(`${x.montaje}/`)) throw new Error("origen del resolv.conf raro o dentro del montaje");
  // Sin un destino montable el encierro arranca sin DNS. No hay respaldo posible: bwrap no monta sobre un enlace ni crea
  // un archivo en /etc, que ya está de sólo lectura.
  const dns = destino !== null && limpia(destino) && ["/etc/", "/usr/", "/run/"].some((d) => destino.startsWith(d))
    ? ["--ro-bind", origen, destino]
    : [];
  const sistema = x.sistema.flatMap((s) => (s.enlace === null ? ["--ro-bind", s.ruta, s.ruta] : ["--symlink", s.enlace, s.ruta]));
  const args = [
    "--core=1:1",
    "/usr/bin/nsenter",
    "-t",
    String(x.pidGuardian),
    "-U",
    "-m",
    "-n",
    "-p",
    "--preserve-credentials",
    "--",
    "/usr/bin/bwrap",
    "--unshare-user",
    "--uid",
    String(x.uid),
    "--gid",
    String(x.gid),
    "--unshare-pid",
    "--unshare-ipc",
    "--unshare-uts",
    "--die-with-parent",
    "--ro-bind",
    "/usr",
    "/usr",
    "--ro-bind",
    "/etc",
    "/etc",
    ...sistema,
    "--proc",
    "/proc",
    "--dev",
    "/dev",
    "--tmpfs",
    "/tmp",
    "--tmpfs",
    "/run",
    ...dns,
    "--tmpfs",
    "/home",
    "--bind",
    x.montaje,
    "/boveda",
    "--ro-bind",
    x.claude,
    "/opt/trama/claude",
    "--chdir",
    x.cwd,
    "--",
    ...x.comando,
  ];
  return { cmd: "/usr/bin/prlimit", args };
}

/**
 * El entorno de `claude` dentro de Privado. Armado desde cero (nunca una copia de `process.env`): sólo estas claves,
 * ni una más. El endpoint tiene que ser loopback (el llama-server de esta máquina).
 */
export function entornoPrivado(x: { url: string; modelo: string; effort: string; ctx: number; lang?: string; niveles?: readonly string[] }): Record<string, string> {
  if (!esLoopback(x.url)) throw new Error("el endpoint de Privado tiene que ser loopback");
  return {
    PATH: "/opt/trama:/usr/bin",
    HOME: "/boveda",
    CLAUDE_CONFIG_DIR: "/boveda/estado/claude",
    LANG: x.lang ?? "C.UTF-8",
    TERM: "xterm-256color",
    ANTHROPIC_BASE_URL: x.url,
    ANTHROPIC_MODEL: x.modelo,
    ANTHROPIC_DEFAULT_OPUS_MODEL: x.modelo,
    ANTHROPIC_DEFAULT_SONNET_MODEL: x.modelo,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: x.modelo,
    ANTHROPIC_SMALL_FAST_MODEL: x.modelo,
    CLAUDE_CODE_SUBAGENT_MODEL: x.modelo,
    // Mismas cuentas que `entornoLocal` (lider-arma.ts): el esfuerzo por el cuerpo de cada pedido y la ventana del `-c` cargado.
    CLAUDE_CODE_EXTRA_BODY: cuerpoLocal(x.effort, { niveles: x.niveles, ctx: x.ctx }),
    CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(x.ctx),
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(x.ctx),
    CLAUDE_CODE_MAX_OUTPUT_TOKENS: String(Math.min(16384, Math.floor(x.ctx / 4))),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    DISABLE_TELEMETRY: "1",
    CLAUDE_LOCAL: "1",
    TRAMA_PRIVADO: "1",
  };
}

/**
 * El argv de `claude` dentro de Privado: un líder local con `PROMPT_PRIVADO` en lugar del de los locales, siempre en
 * bypass (los permisos los decide el encierro, no la app). Skills, plugins y MCP salen sólo de la bóveda. `/opt/trama/claude` es el binario dentro del encierro.
 */
export function argvClaudePrivado(x: { modelo: string; effort: string; sid: string; nombre: string; resume: boolean; ctx: number; url: string }): string[] {
  if (!esLoopback(x.url)) throw new Error("el endpoint de Privado tiene que ser loopback");
  return [
    "/opt/trama/claude",
    ...argvLider({
      modelo: x.modelo,
      effort: x.effort,
      sid: x.sid,
      nombre: x.nombre,
      resume: x.resume,
      modo: "bypassPermissions",
      local: { url: x.url, ctx: x.ctx, prompt: PROMPT_PRIVADO, privado: true },
    }),
  ];
}
