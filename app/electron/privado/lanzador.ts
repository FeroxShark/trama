// Privado: lo puro para arrancar un arnés encerrado (`claude` o `dsh`) (bóveda cifrada + modelo local, sólo Linux).
// No lanza procesos ni lee el disco: arma los argv y el entorno, y los devuelve. Sin `fs`, `child_process`
// ni `process.env`: el entorno va sólo por el `env` del spawn, nunca por argv (la línea de comando la lee
// cualquiera y termina en el journal si el proceso crashea).
import { posix } from "node:path";
import { argvLider, cuerpoLocal, effortLocal, esLoopback, MODO_DEFAULT, type Modo } from "../lider-arma.ts";

const CON_INTERNET = "Tenés internet por Bash (curl, git, pip, npm). No alcanzás la red local ni los servicios de esta máquina.";
const SIN_INTERNET = "No tenés internet: la persona lo apagó. Ni Bash (curl, git remoto, pip, npm) ni ninguna herramienta llega a la web: trabajá con lo que hay en /boveda y, si hace falta bajar algo, decíselo.";

/** Lo que dice el asistente de Privado: trabaja sólo en la bóveda, con o sin internet, sin workers ni pendientes de otros proyectos. */
export const PROMPT_PRIVADO = [
  "Sos un asistente local que corre entero en la GPU de esta máquina (un modelo local, no Claude), dentro de la sección Privado de Trama.",
  "Trabajás sólo en /boveda: ahí están los archivos y los proyectos que te muestran.",
  CON_INTERNET,
  "Las skills, los plugins y los MCP viven en /boveda/estado.",
  "Contestá en el idioma en que te escriben, claro y al grano.",
  "Tenés herramientas para leer, buscar y editar archivos y para correr comandos dentro de la bóveda: usalas cuando hagan falta y contá qué hiciste.",
  "No lanzás workers ni delegás: el trabajo lo hacés vos, acá, sin subagentes.",
  "Antes de algo que no se deshace (borrar, sobrescribir, mover fuera de la bóveda), preguntá.",
].join("\n");

/** El prompt según haya internet o no. */
export const promptPrivado = (internet = true) => (internet ? PROMPT_PRIVADO : PROMPT_PRIVADO.replace(CON_INTERNET, SIN_INTERNET));

/** Lo que el guardián (`unshare`) lanza: su propio namespace de usuario, mount, red, pid. El nodo y el guion los pone quien llama. */
export function argvGuardian({ nodo, guion, args }: { nodo: string; guion: string; args: string[] }): { cmd: string; args: string[] } {
  return { cmd: "unshare", args: ["-Urmnp", "--fork", "--kill-child", "--mount-proc", nodo, guion, ...args] };
}

/** Una ruta del sistema que el encierro ve: un enlace (`--symlink`) o un bind de sólo lectura (`--ro-bind`). */
export type RutaSistema = { ruta: "/lib" | "/lib64" | "/bin" | "/sbin"; enlace: string | null };

/** El MCP de «Consultar a Claude» adentro del encierro (delegar-mcp.ts) y el socket del host (delegar.ts). */
const MCP_MONTADO = "/opt/trama/delegar-mcp.mjs";
const SOCKET_MONTADO = "/run/trama/delegar.sock";
/** La herramienta como la nombra Claude Code. */
export const HERRAMIENTA_CONSULTA = "mcp__trama__consultar_claude";
/** El `guion` y, si el `node` del host no es `/usr/bin/node`, ese `node` (como {@link CarpetasDsh}). */
export type McpConsulta = { guion: string; nodo?: string };

const AVISO_CONSULTA = "Podés pedirle ayuda a Claude, que está en la nube, con la herramienta consultar_claude: la persona lee el texto exacto y decide si lo manda. Escribí una pregunta que se entienda sola, sin contraseñas, claves, nombres, datos personales ni rutas de la bóveda. Usala sólo cuando de verdad haga falta.";

/** dsh corta una herramienta MCP a los 60 s: el nuestro contesta antes que sigue pendiente. */
const PLAZO_DSH_MS = 50_000;

/** El servidor de `consultar_claude` como lo pide cada arnés: el de Claude Code, y el de dsh por ACP. */
function mcpDeConsulta(nodo: string | undefined) {
  return { command: nodo ? NODO_MONTADO : "/usr/bin/node", args: [MCP_MONTADO, SOCKET_MONTADO] };
}

/** Dentro de `/boveda`, sólo la carpeta o algo por debajo (no `/bovedax`). */
const DENTRO_DE_BOVEDA = (cwd: string) => cwd === "/boveda" || cwd.startsWith("/boveda/");

/**
 * Lo que dsh necesita del host: la carpeta real de su paquete npm y la `dist-electron` de la app (con el `package.json` de
 * al lado, sin el cual `node` no la toma como módulos ES). Van a lugares fijos bajo `/opt/trama/`. `nodo` es el `node` del
 * host, sólo si no es `/usr/bin/node` (que ya se ve adentro con `/usr`).
 */
export type CarpetasDsh = { paquete: string; dist: string; nodo?: string };

/** Por qué no se puede correr dsh: falta DeepSeek Harness, `node` o la copia de la app que lee ese `node`. */
export type FaltaDsh = { falta: "dsh" | "node" | "app" };

/** El `node` que corre el puente adentro del encierro; con {@link CarpetasDsh.nodo} es el bind de {@link NODO_MONTADO}. */
export const nodoAdentro = (dsh: CarpetasDsh) => (dsh.nodo ? NODO_MONTADO : "/usr/bin/node");
const NODO_MONTADO = "/opt/trama/node";

/** `true` si esa ruta real del host puede entrar al encierro (no está en {@link NUNCA_MONTAR}). */
export const entraAlEncierro = (ruta: string) => !NUNCA_MONTAR.some((d) => ruta === d || ruta.startsWith(`${d}/`));

/** Carpetas del host cuyo contenido nunca entra al encierro: sockets (D-Bus, Wayland, motor.sock), procesos y temporales. */
const NUNCA_MONTAR = ["/run", "/var/run", "/proc", "/sys", "/dev", "/tmp"];

/**
 * Los binds de sólo lectura de dsh. Lista blanca: sólo se aceptan los orígenes con la forma conocida (el paquete
 * `@deepseek-ai/dsh`, una `dist-electron` y un `node`), fuera de {@link NUNCA_MONTAR} y sin tocar el montaje de la bóveda.
 */
function bindsDsh(dsh: CarpetasDsh, montaje: string): string[] {
  const dentroDe = (r: string, d: string) => r === d || r.startsWith(d.endsWith("/") ? d : `${d}/`);
  const binds: [string, string, RegExp][] = [
    [dsh.paquete, "/opt/trama/dsh", /\/node_modules\/@deepseek-ai\/dsh$/],
    [dsh.dist, "/opt/trama/app/dist-electron", /\/dist-electron$/],
    [posix.join(posix.dirname(dsh.dist), "package.json"), "/opt/trama/app/package.json", /\/package\.json$/],
  ];
  if (dsh.nodo !== undefined) binds.push([dsh.nodo, NODO_MONTADO, /\/node$/]);
  return binds.flatMap(([origen, destino, forma]) => {
    if (!posix.isAbsolute(origen) || posix.normalize(origen) !== origen || !forma.test(origen)) throw new Error("origen de dsh raro");
    // Un origen que contiene al montaje también lo mostraría.
    if (NUNCA_MONTAR.some((d) => dentroDe(origen, d)) || dentroDe(origen, montaje) || dentroDe(montaje, origen))
      throw new Error("origen de dsh en una carpeta que no entra al encierro");
    return ["--ro-bind", origen, destino];
  });
}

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
  /**
   * Sin internet: el pid que sostiene el namespace de red que sólo tiene loopback (guardian.ts). Va en lugar de la red del
   * guardián, sin `pasta` ni DNS; al modelo se sigue llegando por su relevo.
   */
  sinRed?: number;
  /** Sólo para un chat de dsh. */
  dsh?: CarpetasDsh;
  /** Sólo con «Consultar a Claude» prendido. */
  consulta?: McpConsulta & { socket: string };
  comando: string[];
}): { cmd: string; args: string[] } {
  if (!Number.isInteger(x.pidGuardian) || x.pidGuardian <= 0) throw new Error("pid del guardián raro");
  if (x.sinRed !== undefined && (!Number.isInteger(x.sinRed) || x.sinRed <= 0 || x.sinRed === x.pidGuardian)) throw new Error("pid de la red apagada raro");
  if (!Number.isInteger(x.uid) || x.uid <= 0) throw new Error("el encierro no corre como root (uid 0 o raro)");
  if (!Number.isInteger(x.gid) || x.gid < 0) throw new Error("gid raro");
  if (!DENTRO_DE_BOVEDA(x.cwd)) throw new Error("cwd fuera de /boveda");
  const { origen, destino } = x.resolv;
  const limpia = (r: string) => posix.isAbsolute(r) && posix.normalize(r) === r;
  const enMontaje = (r: string) => r === x.montaje || r.startsWith(`${x.montaje}/`);
  if (!limpia(origen) || enMontaje(origen)) throw new Error("origen del resolv.conf raro o dentro del montaje");
  const extra = x.dsh ? bindsDsh(x.dsh, x.montaje) : [];
  // Sin un destino montable el encierro arranca sin DNS. No hay respaldo posible: bwrap no monta sobre un enlace ni crea
  // un archivo en /etc, que ya está de sólo lectura.
  const dns = x.sinRed === undefined && destino !== null && limpia(destino) && ["/etc/", "/usr/", "/run/"].some((d) => destino.startsWith(d))
    ? ["--ro-bind", origen, destino]
    : [];
  const consulta: string[] = [];
  if (x.consulta) {
    const { guion, socket, nodo } = x.consulta;
    if (!limpia(guion) || !/\/dist-electron\/privado\/delegar-mcp\.js$/.test(guion) || enMontaje(guion)) throw new Error("guion de la consulta raro");
    if (!limpia(socket) || !/\/trama\/privado-delegar-[0-9a-f]{8}\.sock$/.test(socket) || enMontaje(socket)) throw new Error("socket de la consulta raro");
    // El de dsh, si va, ya es el mismo.
    if (nodo !== undefined && !x.dsh?.nodo) {
      if (!limpia(nodo) || !/\/node$/.test(nodo) || !entraAlEncierro(nodo) || enMontaje(nodo)) throw new Error("node de la consulta raro");
      consulta.push("--ro-bind", nodo, NODO_MONTADO);
    }
    consulta.push("--ro-bind", guion, MCP_MONTADO, "--ro-bind", socket, SOCKET_MONTADO);
  }
  const sistema = x.sistema.flatMap((s) => (s.enlace === null ? ["--ro-bind", s.ruta, s.ruta] : ["--symlink", s.enlace, s.ruta]));
  const args = [
    "--core=1:1",
    "/usr/bin/nsenter",
    "-t",
    String(x.pidGuardian),
    "-U",
    "-m",
    x.sinRed === undefined ? "-n" : `--net=/proc/${x.sinRed}/ns/net`,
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
    // Sin terminal de control: con ella, adentro se podría escribir en la terminal de quien abrió Trama (TIOCSTI).
    "--new-session",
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
    // Los ajustes y el registro de las consultas son del host (delegar.ts): el agente ve una carpeta vacía y, por ser un
    // montaje, no la puede borrar ni renombrar.
    "--tmpfs",
    "/boveda/.anfitrion",
    "--ro-bind",
    x.claude,
    "/opt/trama/claude",
    ...extra,
    ...consulta,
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
 * El argv de `claude` dentro de Privado: un líder local con `PROMPT_PRIVADO` en lugar del de los locales, en el modo de
 * permisos del chat (sin elegir, automático). Los modos son comodidad: la barrera es el encierro. Skills, plugins y MCP
 * salen sólo de la bóveda. `/opt/trama/claude` es el binario dentro del encierro.
 */
export function argvClaudePrivado(x: { modelo: string; effort: string; sid: string; nombre: string; resume: boolean; ctx: number; url: string; modo?: Modo; consulta?: McpConsulta; internet?: boolean }): string[] {
  if (!esLoopback(x.url)) throw new Error("el endpoint de Privado tiene que ser loopback");
  return [
    "/opt/trama/claude",
    ...argvLider({
      modelo: x.modelo,
      effort: x.effort,
      sid: x.sid,
      nombre: x.nombre,
      resume: x.resume,
      modo: x.modo ?? MODO_DEFAULT,
      local: { url: x.url, ctx: x.ctx, prompt: x.consulta ? `${promptPrivado(x.internet)}\n${AVISO_CONSULTA}` : promptPrivado(x.internet), privado: true },
    }),
  ];
}

/** Lo que se suma al argv de `claude` para ofrecer `consultar_claude`. Va aparte: sobrevive a un `mcp.json` roto. */
export function argvMcpConsulta(consulta: McpConsulta): string[] {
  return ["--mcp-config", JSON.stringify({ mcpServers: { trama: mcpDeConsulta(consulta.nodo) } })];
}

/** Lo que se suma al entorno de dsh para lo mismo: el puente agrega el servidor a los de la bóveda. */
export function entornoDshConsulta(consulta: McpConsulta, internet = true): Record<string, string> {
  const { command, args } = mcpDeConsulta(consulta.nodo);
  return {
    TRAMA_DSH_CONSULTA: JSON.stringify({ name: "trama", command, args: [...args, String(PLAZO_DSH_MS)], env: [] }),
    TRAMA_DSH_PREFACIO: `${promptPrivado(internet)}\n${AVISO_CONSULTA}`,
  };
}

const DSH = "/boveda/estado/dsh";

/**
 * El entorno de DeepSeek Harness dentro de Privado: lista cerrada y sólo con el modelo local (`url` es el relevo, loopback);
 * nada de nube ni de claves. `DSH_TELEMETRY_DISABLED` apaga el envío por OTLP que dsh trae de fábrica: dsh lo aplica
 * después de todos sus parches, así que un `cordis.patch.yml` escrito en la bóveda no lo vuelve a prender. El puente toma
 * la ventana del modelo de `TRAMA_DSH_CONTEXTO` (adentro no ve los `locales` de Trama) y suma `TRAMA_DSH_CUERPO` a cada
 * pedido: el mismo cuerpo que lleva Claude, porque dsh no manda el esfuerzo ni el tope de razonamiento.
 */
export function entornoDshPrivado(x: { url: string; ctx: number; effort: string; niveles?: readonly string[]; lang?: string; internet?: boolean }): Record<string, string> {
  if (!esLoopback(x.url)) throw new Error("el endpoint de Privado tiene que ser loopback");
  if (!Number.isSafeInteger(x.ctx) || x.ctx <= 0) throw new Error("ventana del modelo rara");
  return {
    PATH: "/opt/trama:/usr/bin",
    HOME: "/boveda",
    LANG: x.lang ?? "C.UTF-8",
    TERM: "xterm-256color",
    DSH_HOME: `${DSH}/home`,
    DSH_PERMISSION_MODE: "workspace-write",
    DSH_TELEMETRY_DISABLED: "1",
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
    DISABLE_AUTOUPDATER: "1",
    DISABLE_TELEMETRY: "1",
    // Un `.env` en la bóveda no puede mandar el pedido al modelo por un proxy: lo heredado gana.
    NO_PROXY: "127.0.0.1,localhost",
    XDG_CONFIG_HOME: `${DSH}/xdg/config`,
    XDG_DATA_HOME: `${DSH}/xdg/data`,
    XDG_STATE_HOME: `${DSH}/xdg/state`,
    XDG_CACHE_HOME: `${DSH}/xdg/cache`,
    HILOS_STATE: DSH,
    HILOS_SESIONES: `${DSH}/sesiones`,
    HILOS_DSH: "/opt/trama/dsh/lib/bin.js",
    TRAMA_DSH_PREFACIO: promptPrivado(x.internet),
    // En una sesión retomada el puente avisa el cambio; sin internet, además, no le da `web_fetch`.
    ...(x.internet === false ? { TRAMA_DSH_SIN_RED: "1", TRAMA_DSH_AVISO_RED: SIN_INTERNET } : { TRAMA_DSH_AVISO_RED: CON_INTERNET }),
    TRAMA_DSH_URL: `${x.url.replace(/\/+$/, "")}/v1`,
    TRAMA_DSH_CONTEXTO: String(x.ctx),
    TRAMA_DSH_CUERPO: cuerpoLocal(x.effort, { niveles: x.niveles, ctx: x.ctx }),
    OLLAMA_API_KEY: "ollama",
    CLAUDE_LOCAL: "1",
    TRAMA_PRIVADO: "1",
  };
}

/** El argv del puente de dsh dentro de Privado. `modelo` es el nombre que sirve el llama-server: va por la ruta `ollama` (compatible con OpenAI). */
export function argvDshPrivado(x: { sid: string; nombre: string; modelo: string; cwd: string; effort: string; niveles?: readonly string[]; nodo?: string }): string[] {
  if ([x.sid, x.nombre, x.modelo, x.effort].some((v) => !v || v.startsWith("-") || /[\s\0]/.test(v))) throw new Error("argumento de dsh raro");
  if (!DENTRO_DE_BOVEDA(x.cwd) || posix.normalize(x.cwd) !== x.cwd) throw new Error("cwd fuera de /boveda");
  return [
    x.nodo ?? "/usr/bin/node",
    "/opt/trama/app/dist-electron/dsh-puente.js",
    "--sid", x.sid,
    "--nombre", x.nombre,
    "--modelo", `dsh:ollama/${x.modelo}`,
    "--cwd", x.cwd,
    "--effort", effortLocal(x.effort, x.niveles),
  ];
}
