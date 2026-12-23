// mcp-trama — el servidor MCP de Trama para líderes y workers de cualquier motor (Claude, agy, codex, opencode): lanzar un worker
// (`pa <proyecto> --async`), ver el estado de los workers y buscar en el historial de hilos (`pa --hilos --json`), y dejarle un mensaje
// a otro líder por su cola (electron/cola.ts, por el socket local del motor: el canal `lider:encolarAgente` de nucleo.ts).
// stdio con JSON-RPC 2.0, un mensaje por línea (el transporte stdio de MCP), sin dependencias. Sin bash: en Windows `pa` se corre con
// node (`resolverComando` de binario.ts). Se anota solo en la config MCP de cada motor (electron/mcp-trama-registro.ts).
// Uso: `node mcp-trama.js` (lo lanza el motor; a mano no sirve de nada). Lo prueba tests/mcp-trama.test.ts con un `pa` de mentira.
import { spawn } from "node:child_process";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { createInterface } from "node:readline";
import { entornoPa, resolverComando } from "../binario.ts";
import { VARIABLE as ETIQUETA } from "../huerfanos.ts";
import { CABECERA_LLAVE, leerLlave } from "../llave.ts";
import { carpetaMotor, estadoHilos, homeDe, socketMotor } from "../rutas.ts";
import { sudoHabilitado } from "../sudo-habilitado.ts";
import { esPrincipal } from "./base/principal.ts";
import { llamadasEnDisco, type Llamadas } from "./llamada-unica.ts";
import { ENV_ID_RESERVADO, ID_RECLAMADO, workersRemotosActivos } from "./pa/async.ts";
import { idCorrida } from "./pa/corridas.ts";
import { jefeCampo } from "./pa/entorno.ts";
import { VAR_CORRIDA } from "./pa/procesos-corrida.ts";
import { TIPO_DE_RESPALDO, tipoSiFalta } from "./pa/tipo-tarea.ts";

type Env = Record<string, string | undefined>;
type J = Record<string, unknown>;

export const VERSION_MCP = "1";
const PROTOCOLOS = ["2025-06-18", "2025-03-26", "2024-11-05"];

/** Lo de afuera: correr `pa` y pedirle algo al motor. Los tests lo cambian. */
export type Deps = {
  /** ¿Algún proceso de arriba es un worker de pa? (para un motor que no le pasa el entorno al MCP). */
  ancestroWorker?(): boolean;
  /** Una variable del entorno del worker que está arriba (Codex no se la pasa a sus MCP); "" si no se puede leer. */
  varDeWorker?(nombre: string): string;
  /** `extra`: lo que se le suma al entorno (`undefined` lo saca). `corto`: no terminó en `ms` o lo mataron, no se sabe qué hizo. */
  pa(args: string[], ms: number, extra?: Env): Promise<{ rc: number; out: string; err: string; corto?: boolean }>;
  /** `ms`: tope de espera de esta llamada (por defecto 15 s); `pedir_sudo` lo sube porque el dueño tarda en contestar. */
  motor(canal: string, args: unknown[], ms?: number): Promise<unknown>;
  /** Las llamadas que quedaron sin respuesta (llamada-unica.ts). Sin esto, cada llamada es nueva. */
  llamadas?: Llamadas;
};

/** El pedido salió hacia el motor y no volvió la respuesta: puede haberse hecho o no. */
export class SinRespuesta extends Error {}

/** Corre `pa` (el de `HILOS_PA`, el del PATH o `~/.local/bin`; en Windows con node) y junta su salida. */
export function paReal(env: Env = process.env): Deps["pa"] {
  const home = homeDe(env);
  return (args, ms, extra = {}) =>
    new Promise((resolve) => {
      const [cmd, ...pre] = resolverComando("pa", "HILOS_PA", env, home);
      let out = "";
      let err = "";
      const p = spawn(cmd!, [...pre, ...args], { env: entornoPa({ ...env, ...extra }, home) as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      let corto = false;
      const t = setTimeout(() => ((corto = true), p.kill()), ms);
      p.stdout.on("data", (b: Buffer) => (out += b.toString("utf8")));
      p.stderr.on("data", (b: Buffer) => (err += b.toString("utf8")));
      p.on("error", (e) => {
        clearTimeout(t);
        resolve({ rc: 127, out, err: err + `no pude correr pa: ${e.message}\n` });
      });
      p.on("close", (rc) => {
        clearTimeout(t);
        resolve({ rc: rc ?? 1, out, err, ...(corto || rc === null ? { corto: true } : {}) });
      });
    });
}

/**
 * ¿Lo lanzó un worker de pa? Sólo Linux (`/proc`): mira `PA_WORKER` en los tres procesos de arriba (el motor y sus envoltorios). Codex
 * no le pasa todo el entorno a un MCP; en Windows alcanza con el `env_vars` de su config.
 */
export function ancestroWorker(pid = process.ppid, proc = "/proc"): boolean {
  for (let p = pid, i = 0; p > 1 && i < 3; i++) {
    try {
      if (readFileSync(`${proc}/${p}/environ`, "utf8").split("\0").includes("PA_WORKER=1")) return true;
      const st = readFileSync(`${proc}/${p}/stat`, "utf8");
      p = Number(st.slice(st.lastIndexOf(")") + 2).split(" ")[1]);
    } catch {
      return false;
    }
  }
  return false;
}

/** `nombre` en el entorno del worker de arriba (los mismos tres procesos que `ancestroWorker`, sólo Linux), o "". */
export function varDeWorker(nombre: string, pid = process.ppid, proc = "/proc"): string {
  for (let p = pid, i = 0; p > 1 && i < 3; i++) {
    try {
      const vs = readFileSync(`${proc}/${p}/environ`, "utf8").split("\0");
      if (vs.includes("PA_WORKER=1")) return vs.find((x) => x.startsWith(`${nombre}=`))?.slice(nombre.length + 1).trim() ?? "";
      const st = readFileSync(`${proc}/${p}/stat`, "utf8");
      p = Number(st.slice(st.lastIndexOf(")") + 2).split(" ")[1]);
    } catch {
      return "";
    }
  }
  return "";
}

/** Un pedido al motor de Trama por su socket local (el mismo `/rpc` que la ventana: electron/remoto.ts), con la llave de `pa` (llave.ts). */
export function motorReal(env: Env = process.env): Deps["motor"] {
  const carpeta = carpetaMotor(env);
  const sock = socketMotor(carpeta, env);
  const cliente = randomBytes(8).toString("hex");
  const pedir = (canal: string, args: unknown[], ms: number, llave: string, reintento = false): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const cuerpo = JSON.stringify({ canal, args });
      const req = http.request(
        { socketPath: sock, path: "/rpc", method: "POST", headers: { "content-type": "application/json", "x-trama-cliente": cliente, [CABECERA_LLAVE]: llave, "content-length": Buffer.byteLength(cuerpo) } },
        (res) => {
          let t = "";
          res.on("data", (b: Buffer) => (t += b.toString("utf8")));
          res.on("end", () => {
            // Con un 401 el motor no hizo nada: si se reinició justo y la llave ya es otra, se prueba una vez más.
            const nueva = res.statusCode === 401 && !reintento ? leerLlave("pa", carpeta) : "";
            if (nueva && nueva !== llave) return void pedir(canal, args, ms, nueva, true).then(resolve, reject);
            try {
              const r = JSON.parse(t) as { ok?: boolean; valor?: unknown; error?: string };
              if (r.ok) resolve(r.valor);
              else reject(new Error(r.error ?? `el motor contestó ${res.statusCode}`));
            } catch {
              reject(new SinRespuesta(`el motor contestó ${res.statusCode}`));
            }
          });
          res.on("error", (e) => reject(new SinRespuesta(e.message)));
        },
      );
      req.setTimeout(ms, () => req.destroy(new SinRespuesta("el motor no contestó")));
      req.on("error", (e: NodeJS.ErrnoException) =>
        reject(e.code === "ENOENT" || e.code === "ECONNREFUSED" ? new Error("Trama no está abierta (no hay un motor escuchando): el mensaje no salió") : e instanceof SinRespuesta ? e : new SinRespuesta(e.message)),
      );
      req.end(cuerpo);
    });
  return (canal, args, ms = 15_000) => pedir(canal, args, ms, leerLlave("pa", carpeta));
}

// ---------------------------------------------------------------- herramientas

const texto = (x: unknown) => (typeof x === "string" ? x.trim() : "");
const corto = (s: unknown, n: number) => {
  const t = typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "";
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const SLUG = /^[A-Za-z0-9._][A-Za-z0-9._-]*$/;
/** El proyecto de `lanzar_worker`: slug o nombre del registry, que puede tener espacios por dentro (no al principio ni al final). */
const PROYECTO_LANZAR = /^[A-Za-z0-9._](?:[A-Za-z0-9._ -]{0,98}[A-Za-z0-9._-])?$/;
const SUELTO = /^[A-Za-z0-9][A-Za-z0-9._:/@-]*$/;
/** El id de una corrida de pa (`20261112-112822-1495239`). */
const CORRIDA = /^\d{8}-\d{6}-\d+$/;
const SID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ADVISOR = /^(haiku|sonnet|opus|fable)$/;
/** Las máquinas donde `pedir_sudo` puede correr el comando. */
const MAQUINAS_SUDO = ["local", "laptop", "servidor"];
/** Lo que tarda el dueño en contestar un pedido de sudo: hasta 15 min. */
const SUDO_ESPERA_MS = 15 * 60_000;
/** Tope de la salida que vuelve al modelo. */
const TOPE_SALIDA_SUDO = 8000;
/** Lo que Trama devuelve de `sudo:pedir`: estado ejecutado | rechazado | vencido | bloqueado (con motivo) | error (con motivo). */
type ResultadoSudo = { estado: string; comando?: string; editado?: boolean; salida?: string; codigo?: number | null; motivo?: string };

export const HERRAMIENTAS = [
  {
    name: "lanzar_worker",
    description:
      "Lanza un worker de pa en un proyecto (pa <proyecto> --async): vuelve enseguida con el id de la corrida. El resultado llega después como aviso de Trama, o con estado_workers. Con `id`, sigue ese mismo worker (pa --seguir --id): así se le contesta a uno que frenó por falta de información. Si corta por tiempo, la misma llamada otra vez no lanza dos.",
    inputSchema: {
      type: "object",
      properties: {
        proyecto: { type: "string", description: "El proyecto (slug o nombre del registry de pa)." },
        tarea: { type: "string", description: "La tarea completa para el worker." },
        modelo: { type: "string", description: "Opcional: el modelo (-m). Sin él, pa elige según --tipo y el cupo." },
        effort: { type: "string", description: "Opcional: el esfuerzo (--effort)." },
        tipo: { type: "string", description: "Opcional: el tipo de tarea (--tipo), para que pa elija el modelo." },
        id: { type: "string", description: "Opcional: el id de un worker para seguirlo (--seguir --id) en vez de lanzar uno nuevo; `tarea` es lo que se le dice (la respuesta a su FALTA)." },
        web: { type: "boolean", description: "Opcional: darle búsqueda web al que escribe (--web). Sin esto la lleva sólo si `leer`, el tipo lectura o la tarea nombra una dirección web." },
        mcp: { type: "boolean", description: "Opcional: darle los MCP de la persona (Chrome, Gmail, Notion…) con --mcp. Por defecto el worker va sin ellos." },
        preset: { type: "string", description: "Opcional: preset de skills del worker (--preset: minimo, codigo, diseno, orquestador, todo)." },
        advisor: { type: "string", description: "Opcional: familia del asesor de Claude (--advisor: sonnet, opus, fable). Sin él, el worker corre sin advisor." },
        maquina: { type: "string", description: "Opcional: otra máquina de Trama donde correr el worker (p. ej. «pc»). Sólo con TRAMA_WORKERS_REMOTOS=1; con ella viajan tarea, modelo, effort e id." },
      },
      required: ["proyecto", "tarea"],
    },
  },
  {
    name: "estado_workers",
    description: "Los workers de pa (corridas recientes) con su estado, modelo, rama y resultado. Por defecto sólo los que siguen trabajando o en cola. Con `maquina`, los encargos que este líder mandó a esa otra máquina (con `id`, uno solo).",
    inputSchema: {
      type: "object",
      properties: {
        proyecto: { type: "string", description: "Opcional: sólo los de este proyecto." },
        todos: { type: "boolean", description: "También los que ya terminaron (de los últimos días)." },
        maquina: { type: "string", description: "Opcional: los encargos enviados a esa otra máquina. Sólo con TRAMA_WORKERS_REMOTOS=1." },
        id: { type: "string", description: "Opcional, con `maquina`: el id del encargo a consultar. Si la otra máquina no responde, muestra lo último guardado." },
      },
    },
  },
  {
    name: "buscar_memoria",
    description:
      "Busca en la memoria de Trama (hilos, notas de memoria del líder, el tablero y los .md de los proyectos) por sentido y por palabras; dice la ruta y las líneas de cada resultado. Con `maquina`, también las otras máquinas.",
    inputSchema: {
      type: "object",
      properties: {
        consulta: { type: "string", description: "Lo que se busca, en lenguaje natural o con palabras clave." },
        fuentes: {
          type: "array",
          items: { type: "string", enum: ["hilo", "memoria", "tablero", "doc"] },
          description: "Opcional: sólo estas fuentes (hilo, memoria, tablero, doc).",
        },
        proyecto: { type: "string", description: "Opcional: sólo los de este proyecto." },
        maquina: { type: "string", description: "Opcional: \"local\", \"todas\" o el alias de una máquina de Trama. Sin él, \"todas\" si hay otra máquina conectada." },
        limite: { type: "number", minimum: 1, maximum: 25, default: 8, description: "Cuántos devolver como mucho (default 8, máximo 25)." },
      },
      required: ["consulta"],
    },
  },
  {
    name: "buscar_hilos",
    description: "Busca en el historial de hilos (corridas de pa de todos los proyectos) por palabras en la tarea, el resultado, la decisión o la rama.",
    inputSchema: {
      type: "object",
      properties: {
        texto: { type: "string", description: "Las palabras a buscar (todas tienen que aparecer; sin importar mayúsculas)." },
        proyecto: { type: "string", description: "Opcional: sólo los de este proyecto." },
        limite: { type: "number", description: "Cuántos devolver como mucho (default 20, máximo 100)." },
      },
      required: ["texto"],
    },
  },
  {
    name: "listar_lideres",
    description:
      "Los líderes de Trama, también los que no tienen workers: sid, nombre, proyecto, modelo, estado (trabajando, esperando_al_dueño o inactivo), hora del último mensaje del líder y de la última respuesta del dueño. Por defecto los vivos y los de las últimas 48 h. Necesita Trama abierta.",
    inputSchema: {
      type: "object",
      properties: {
        proyecto: { type: "string", description: "Opcional: sólo los de este proyecto." },
        todos: { type: "boolean", description: "También los más viejos (hasta 60, los más recientes primero)." },
      },
    },
  },
  {
    name: "leer_lider",
    description: "Los últimos mensajes de un líder de Trama, con hora y autor (dueño, lider o aviso), sin las herramientas y con cada texto recortado a 2000 letras. Necesita Trama abierta.",
    inputSchema: {
      type: "object",
      properties: {
        lider: { type: "string", description: "El sid o el nombre del líder (ver listar_lideres)." },
        n: { type: "number", minimum: 1, maximum: 30, default: 6, description: "Cuántos mensajes (default 6, máximo 30)." },
      },
      required: ["lider"],
    },
  },
  {
    name: "abrir_lider",
    description:
      "Abre un líder nuevo en Trama (aparece en la ventana como cualquier otro) con su primer mensaje y devuelve el sid. Nace con permisos en modo auto, nunca bypass. Como mucho 5 por hora; un worker de pa no puede usarla. Necesita Trama abierta.",
    inputSchema: {
      type: "object",
      properties: {
        proyecto: { type: "string", description: "El proyecto (slug o nombre del registry de pa)." },
        modelo: { type: "string", description: "El id del modelo (p. ej. claude-sonnet-5-5). Si no sirve, el error lista los que sí." },
        mensaje: { type: "string", description: "El primer mensaje: qué tiene que hacer." },
        effort: { type: "string", description: "Opcional: el esfuerzo (low, medium, high, xhigh, max)." },
        nombre: { type: "string", description: "Opcional: el nombre con que se ve en la barra." },
      },
      required: ["proyecto", "modelo", "mensaje"],
    },
  },
  {
    name: "mandar_mensaje",
    description:
      "Le deja un mensaje a otro líder de Trama, por `sid` o por `lider` (nombre; si no es uno solo no manda nada y lista los candidatos): entra por su cola, marcado como mensaje de otro agente (con tu nombre; no como algo del usuario), y le llega cuando pueda recibirlo (a mitad de su turno o al terminar). Necesita Trama abierta.",
    inputSchema: {
      type: "object",
      properties: {
        sid: { type: "string", description: "El id de sesión del líder (el jefe_id de sus workers en estado_workers)." },
        lider: { type: "string", description: "En vez de `sid`: el nombre del líder (o su sid)." },
        texto: { type: "string", description: "El mensaje." },
      },
      required: ["texto"],
    },
  },
  {
    name: "contestar_pregunta",
    description:
      "Da por contestadas preguntas tuyas que siguen abiertas en tu chat de Trama, cuando la persona las contestó escribiendo en el chat. Sólo si su mensaje de verdad contesta: si habla de otra cosa o hay duda, no la llames y la pregunta queda abierta. Con `retirar` se va, sin respuesta, una que ya no hace falta. Los ids vienen en la nota interna que acompaña a su mensaje. Necesita Trama abierta.",
    inputSchema: {
      type: "object",
      properties: {
        respuestas: {
          type: "array",
          minItems: 1,
          description: "Una por pregunta contestada.",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "El id de la pregunta, tal como está en la nota." },
              texto: { type: "string", description: "Las palabras literales de la persona que la contestan, copiadas de su mensaje." },
              opciones: { type: "array", items: { type: "string" }, description: "Opcional: la opción que eligió (o las que eligió, si la pregunta admite varias)." },
              retirar: { type: "boolean", description: "La pregunta ya no hace falta (cambió el plan, lo resolviste): se va sin respuesta y queda como no contestada. Sin `texto`." },
            },
            required: ["id"],
          },
        },
        chat: { type: "string", description: "El chat que dice la nota (sólo hace falta si tu motor no le dice a Trama qué sesión sos)." },
      },
      required: ["respuestas"],
    },
  },
  {
    name: "pedir_sudo",
    description:
      "Pide al dueño correr un comando con sudo en una máquina (local, laptop o servidor). Lo ve en Trama, puede editarlo antes de correrlo, y el resultado vuelve acá. Pedilo sólo si la tarea de verdad necesita sudo. Necesita Trama abierta.",
    inputSchema: {
      type: "object",
      properties: {
        comando: { type: "string", description: "El comando a correr, sin `sudo` adelante." },
        motivo: { type: "string", description: "Para qué hace falta, en una sola línea." },
        maquina: { type: "string", enum: ["local", "laptop", "servidor"], description: "Dónde corre." },
      },
      required: ["comando", "motivo", "maquina"],
      additionalProperties: false,
    },
  },
  {
    name: "encargar_orquestador",
    description:
      "Delega una tarea acotada al orquestador potente configurado en Trama (revisión previa antes de lanzar workers). Con `id` y `decision`, retoma un orquestador que frenó en estado consulta. Suele tardar más que la espera de la herramienta: la misma llamada otra vez no crea otro encargo, devuelve cómo va el mismo. Devuelve el `id` del encargo. Necesita Trama abierta.",
    inputSchema: {
      type: "object",
      properties: {
        proyecto: { type: "string", description: "El proyecto (slug o nombre del registry de pa)." },
        objetivo: { type: "string", description: "Qué tiene que quedar resuelto (1-3 oraciones concretas, nunca el chat entero)." },
        restricciones: { type: "array", items: { type: "string" }, description: "Opcional: restricciones explícitas de la persona que no se pueden romper." },
        verificacion: { type: "string", description: "Opcional: criterio observable o comando exacto de verificación." },
        id: { type: "string", description: "Opcional: id de un encargo previo para retomarlo (por ejemplo tras una consulta)." },
        decision: { type: "string", description: "Opcional: la decisión o respuesta de la persona cuando el orquestador volvió en estado consulta." },
      },
      required: ["proyecto", "objetivo"],
    },
  },
] as const;

/** Campos de lanzar_worker que una máquina remota no lleva (el encargo remoto sólo tiene tarea, modelo, effort y seguir). */
const SOLO_LOCAL = ["preset", "advisor", "tipo"] as const;
const SOLO_LOCAL_SI = ["mcp", "web"] as const;
const MAQUINA = /^[A-Za-z0-9._-]{1,60}$/;
const REMOTOS_ON = (env: Env) => workersRemotosActivos(env);
const APAGADO = "las otras máquinas están apagadas: falta encender workers en otra máquina (TRAMA_WORKERS_REMOTOS=1 o `activada: true` en ~/.config/trama/workers-remotos.json); sin `maquina` todo corre aquí";

/** Motivos de `workers:entreMaquinas` que se muestran tal cual al modelo. */
const motivoRemoto = (m: unknown) => (typeof m === "string" && m ? m : "motivo desconocido");

class ErrorHerramienta extends Error {}
const falla = (m: string): never => {
  throw new ErrorHerramienta(m);
};

/** Una fila de `pa --hilos --json`, achicada para el modelo. */
function fila(h: J): J {
  return {
    id: h.id,
    proyecto: h.proyecto,
    estado: h.estado,
    ...(h.en_cola ? { en_cola: true } : {}),
    tarea: corto(h.tarea, 240),
    modelo: h.modelo ?? null,
    rama: h.rama ?? null,
    jefe: h.jefe ?? null,
    jefe_id: h.jefe_id ?? null,
    inicio: h.inicio ?? null,
    ...(h.resultado ? { resultado: h.resultado } : {}),
    ...(h.decision && !h.decision_nada ? { decision: corto(h.decision, 240) } : {}),
  };
}

/** Lo más que ocupa (en caracteres) la respuesta de `estado_workers` o `buscar_hilos`: sin tope pasaban de 11 000 tokens por llamada. */
export const TOPE_RESPUESTA = 12_000;

/**
 * Las filas como JSON sin sangría y con a lo sumo `TOPE_RESPUESTA` caracteres. Si no entran todas, se quedan las primeras (las más
 * nuevas) y el final dice cuántas quedaron afuera y cómo pedirlas.
 */
export function respuestaConTope(filas: J[], comoPedir: string): string {
  const completo = JSON.stringify(filas);
  if (completo.length <= TOPE_RESPUESTA) return completo;
  const aviso = (afuera: number) => `\n… ${afuera} ${afuera === 1 ? "fila más quedó afuera" : "filas más quedaron afuera"} por el tope de ${TOPE_RESPUESTA} caracteres; ${comoPedir}`;
  let quedan = filas.length;
  let texto = "";
  // Se sacan filas del final hasta que el JSON y el aviso entran; siempre queda al menos la primera.
  while (quedan > 1) {
    quedan--;
    texto = JSON.stringify(filas.slice(0, quedan));
    if (texto.length + aviso(filas.length - quedan).length <= TOPE_RESPUESTA) break;
  }
  if (quedan === 1) texto = JSON.stringify(filas.slice(0, 1));
  return texto + aviso(filas.length - quedan);
}

const FUENTES_MEMORIA = ["hilo", "memoria", "tablero", "doc"] as const;

/**
 * `buscar_memoria`: pide `memoria:buscar` al motor y lo devuelve como texto. Arriba van los avisos (modo sólo palabras, máquinas
 * que no respondieron); después las filas JSON, recortadas para que todo entre en `TOPE_RESPUESTA`.
 */
async function buscarMemoria(a: J, d: Deps): Promise<string> {
  const consulta = texto(a.consulta);
  if (!consulta) falla("falta la consulta a buscar");
  const fuentes = Array.isArray(a.fuentes) ? a.fuentes.map((f) => texto(f)) : [];
  const malas = fuentes.filter((f) => !(FUENTES_MEMORIA as readonly string[]).includes(f));
  if (malas.length) falla(`fuentes inválidas: ${corto(malas.join(", "), 60)} (sirven ${FUENTES_MEMORIA.join(", ")})`);
  const proyecto = texto(a.proyecto);
  if (proyecto && !SLUG.test(proyecto)) falla("proyecto inválido");
  const maquina = texto(a.maquina);
  if (maquina && !MAQUINA.test(maquina)) falla(`maquina inválida: ${corto(maquina, 40)}`);
  const limite = a.limite === undefined ? 8 : Number(a.limite);
  if (!Number.isInteger(limite) || limite < 1 || limite > 25) falla("limite inválido: tiene que ser un número entero de 1 a 25");

  const pedido = {
    consulta,
    limite,
    ...(fuentes.length ? { fuentes } : {}),
    ...(proyecto ? { proyecto } : {}),
    ...(maquina ? { maquina } : {}),
  };
  let r: J | null;
  try {
    r = (await d.motor("memoria:buscar", [pedido])) as J | null;
  } catch (e) {
    return `no pude consultar la memoria: ${(e as Error).message}`;
  }
  if (!r || typeof r !== "object") return "no pude consultar la memoria: Trama no devolvió resultados";
  if (r.activa === false) return "La memoria buscable está apagada en Trama: no hay índice que consultar.";

  const avisos: string[] = [];
  if (r.modo === "palabras") avisos.push("Modo sólo por palabras: no hay embebedor activo, así que no se buscó por sentido.");
  if (Array.isArray(r.sin_respuesta) && r.sin_respuesta.length) avisos.push(`No respondieron las máquinas: ${r.sin_respuesta.map((x: unknown) => corto(x, 40)).join(", ")}. Sus resultados no están.`);
  const filas: J[] = (Array.isArray(r.resultados) ? r.resultados : [])
    .filter((h: unknown): h is J => !!h && typeof h === "object")
    .map((h: J) => ({
      fuente: h.fuente,
      titulo: corto(h.titulo, 120),
      ruta: h.ruta,
      lineas: `${h.linea_inicio}-${h.linea_fin}`,
      proyecto: h.proyecto,
      ...(h.maquina ? { maquina: h.maquina } : {}),
      fecha: typeof h.fecha === "number" ? new Date(h.fecha).toISOString().slice(0, 10) : null,
      fragmento: corto(h.fragmento, 350),
    }));
  if (!filas.length) avisos.push("Sin resultados.");
  const cabecera = avisos.join("\n");
  const cuerpo = (n: number) => JSON.stringify(filas.slice(0, n));
  const aviso = (afuera: number) => `\n… ${afuera} ${afuera === 1 ? "resultado más quedó afuera" : "resultados más quedaron afuera"} por el tope de ${TOPE_RESPUESTA} caracteres; pedí menos con \`limite\`, o acotá con \`fuentes\` o \`proyecto\`.`;
  const pre = cabecera ? `${cabecera}\n` : "";
  let n = filas.length;
  // Se sacan filas del final hasta que la cabecera, el JSON y el aviso entran; siempre queda la primera.
  while (n > 1 && pre.length + cuerpo(n).length + aviso(filas.length - n).length > TOPE_RESPUESTA) n--;
  return pre + (filas.length ? cuerpo(n) : "") + (n < filas.length ? aviso(filas.length - n) : "");
}

async function hilos(d: Deps, todo: boolean): Promise<J[]> {
  const r = await d.pa(["--hilos", "--json", ...(todo ? ["--todo"] : [])], 60_000);
  if (r.rc !== 0) falla(`pa --hilos salió con ${r.rc}: ${corto(r.err, 400)}`);
  let v: unknown;
  try {
    v = JSON.parse(r.out);
  } catch {
    falla("pa --hilos no devolvió JSON");
  }
  const lista = Array.isArray(v) ? v : Array.isArray((v as J)?.hilos) ? ((v as J).hilos as unknown[]) : [];
  return lista.filter((x): x is J => !!x && typeof x === "object").sort((a, b) => Number(b.inicio ?? 0) - Number(a.inicio ?? 0));
}

const ACTIVOS = new Set(["trabajando", "colgado"]);

/** El id de sesión del líder, como `pa` (`jefeId`): PA_JEFE_ID, si no PA_JEFE, si no el sessionId de la sesión de Claude de arriba. Sólo vale si es un UUID. */
export function idLider(env: Env, home = homeDe(env)): string {
  for (const v of [texto(env.PA_JEFE_ID), texto(env.PA_JEFE), jefeCampo("sessionId", env, home)]) if (SID.test(v)) return v;
  return "";
}

/** `lanzar_worker` con `maquina`: el encargo va al motor propio, que lo manda a la otra máquina (canal `workers:entreMaquinas`). */
async function lanzarEnMaquina(a: J, maquina: string, d: Deps, env: Env, cancelada: () => boolean): Promise<string> {
  if (!REMOTOS_ON(env)) falla(APAGADO);
  if (!MAQUINA.test(maquina)) falla(`maquina inválida: ${corto(maquina, 40)}`);
  const usados = [...SOLO_LOCAL.filter((k) => texto(a[k])), ...SOLO_LOCAL_SI.filter((k) => a[k] === true)];
  if (usados.length) falla(`con maquina no van ${usados.join(", ")}: sólo tarea, modelo, effort e id${a.web === true ? " (para que busque en internet, nombrá la dirección web en la tarea)" : ""}`);
  const sid = idLider(env);
  if (!SID.test(sid)) falla("falta el líder: no hay id de sesión de este líder (ni PA_JEFE_ID ni la sesión de Claude de arriba)");
  const proyecto = texto(a.proyecto);
  const tarea = typeof a.tarea === "string" ? a.tarea.trim() : "";
  const modelo = texto(a.modelo);
  const effort = texto(a.effort);
  for (const [k, v] of [["modelo", modelo], ["effort", effort]] as const) if (v && !SUELTO.test(v)) falla(`${k} inválido: ${corto(v, 40)}`);
  const id = texto(a.id);
  const pedido = {
    proyecto,
    tarea,
    jefe: { sid },
    ...(modelo ? { modelo } : {}),
    ...(effort ? { effort } : {}),
    ...(id ? { seguir: id } : {}),
  };
  type R = { ok?: boolean; valor?: J; motivo?: unknown } | null;
  const u = unaVez("lanzar_worker", { maquina, ...pedido }, d, env, () => randomUUID());
  const r = (await crearEnMotor(d, u, "workers:entreMaquinas", { op: "enviar", maquina, pedido: { id: u.clave, ...pedido } }, {
    corte: `el encargo puede haber quedado creado en ${maquina} con el id ${u.clave}: miralo con estado_workers (maquina: "${maquina}", id: "${u.clave}")`,
    // Sin id de corrida la otra máquina todavía no confirmó, y el motor sigue intentando con este mismo encargo.
    respondida: (x) => !cancelada() && !((x as R)?.ok && !(x as R)?.valor?.corrida),
  })) as R;
  if (!r?.ok || !r.valor) return falla(`no se pudo en ${maquina}: ${motivoRemoto(r?.motivo)}`);
  return textoEncargo(r.valor as J);
}

/** Una línea por encargo remoto: máquina, id de la corrida (o pendiente) y estado guardado. */
export function textoEncargo(e: J): string {
  const corrida = typeof e.corrida === "string" && e.corrida ? e.corrida : `pendiente de confirmar${e.pedido ? ` (encargo ${String(e.pedido)}, no lo mandes de nuevo)` : ""}`;
  return `en ${String(e.maquina)} · ${String(e.proyecto ?? "")} · id ${corrida} · ${String(e.estado)}`;
}

/** ¿Quien llama es un worker de pa? Por su entorno o, en Linux, por el del proceso de arriba. */
const esWorker = (env: Env, d: Deps): boolean => Boolean(texto(env.PA_WORKER) || d.ancestroWorker?.());

/** Un worker de pa sólo le escribe al líder que lo lanzó (PA_JEFE_ID / PA_JEFE); a otro chat, nunca: se lo pide a su líder. */
function soloASuLider(sid: string, lider: string, env: Env, d: Deps): void {
  const id = texto(env.PA_JEFE_ID) || d.varDeWorker?.("PA_JEFE_ID") || "";
  const nombre = texto(env.PA_JEFE) || d.varDeWorker?.("PA_JEFE") || "";
  const suyo = sid ? id !== "" && sid.toLowerCase() === id.toLowerCase() : !lider || [id, nombre].some((x) => x !== "" && x.toLowerCase() === lider.toLowerCase());
  if (!suyo) falla(`un worker de pa sólo le escribe a su propio líder${nombre || id ? ` (${nombre || id})` : ""}: lo que tenga que saber otro chat, ponelo en tu resultado`);
}

/** Quién firma: en un worker `PA_JEFE` es su líder, no él, así que firma con su proyecto y su corrida. */
function firma(env: Env, d: Deps): string {
  // con `PA_JEFE` propio y sin `PA_WORKER` es un líder: sólo si no hay ninguno de los dos se mira el proceso de arriba (codex)
  const deLider = texto(env.PA_WORKER) ? "" : texto(env.PA_JEFE);
  if (deLider || !esWorker(env, d)) return deLider || texto(env.TRAMA_MCP_DE) || "otro agente";
  const dato = (k: string) => texto(env[k]) || d.varDeWorker?.(k) || "";
  const proyecto = dato("PA_PROYECTO");
  const corrida = dato(VAR_CORRIDA);
  return `un worker de pa${proyecto ? ` en ${proyecto}` : ""}${corrida ? `, corrida ${corrida}` : ""}`;
}

/** El rótulo de origen de todo lo que un agente le escribe a un líder. */
const conRotulo = (cuerpo: string, env: Env, d: Deps) => `Mensaje de ${firma(env, d)} (por el MCP de Trama):\n\n${cuerpo}`;

/** Quién lo manda, como dato (mensaje-lider.ts). Un worker no es un líder: va con su proyecto y su corrida, sin sid. */
function remitente(env: Env, d: Deps): J {
  if (!texto(env.PA_WORKER) && (texto(env.PA_JEFE) || !esWorker(env, d))) {
    const sid = idLider(env);
    const nombre = texto(env.PA_JEFE) || texto(env.TRAMA_MCP_DE);
    return { ...(sid ? { sid } : {}), ...(nombre ? { nombre } : {}) };
  }
  const dato = (k: string) => texto(env[k]) || d.varDeWorker?.(k) || "";
  return { worker: { proyecto: dato("PA_PROYECTO"), corrida: dato(VAR_CORRIDA) } };
}

type Unica = { clave: string; repetida: boolean; cerrar(): void };

/** La clave de una llamada que crea algo, por líder, herramienta y datos: la misma llamada, si la anterior quedó sin respuesta, lleva la misma. */
function unaVez(herramienta: string, datos: unknown, d: Deps, env: Env, nueva: () => string): Unica {
  const l = d.llamadas;
  if (!l) return { clave: nueva(), repetida: false, cerrar: () => {} };
  const huella = createHash("sha256").update(JSON.stringify([herramienta, idLider(env) || texto(env.PA_JEFE), datos])).digest("hex");
  const u = l.clave(huella, nueva);
  return { ...u, cerrar: () => l.cerrar(huella, u.clave) };
}

/**
 * Le pide al motor que cree algo con la clave `u`. Si no contesta, falla diciendo qué pudo haber quedado creado (`corte`) y la clave
 * queda para el reintento. Un error dicho por el motor (no se creó) la olvida; una respuesta también, si `respondida` dice que es la final.
 */
async function crearEnMotor(d: Deps, u: Unica, canal: string, pedido: J, o: { corte: string; respondida: (r: unknown) => boolean }): Promise<unknown> {
  let r: unknown;
  try {
    r = await d.motor(canal, [pedido]);
  } catch (e) {
    if (e instanceof SinRespuesta) return falla(`${e.message}: ${o.corte}. Para repetir, usá esta misma llamada con los mismos datos: no crea otro.`);
    u.cerrar();
    throw e;
  }
  if (o.respondida(r)) u.cerrar();
  return r;
}

/** Corre una herramienta; devuelve el texto para el modelo (o tira con el motivo). `cancelada`: el cliente ya no espera la respuesta. */
export async function llamarHerramienta(nombre: string, a: J, d: Deps, env: Env = process.env, cancelada: () => boolean = () => false): Promise<string> {
  if (nombre === "lanzar_worker") {
    const proyecto = texto(a.proyecto);
    const tarea = typeof a.tarea === "string" ? a.tarea.trim() : "";
    if (!PROYECTO_LANZAR.test(proyecto)) falla("proyecto inválido");
    if (!tarea) falla("falta la tarea");
    const extra: string[] = [];
    for (const [k, flag] of [["modelo", "-m"], ["effort", "--effort"], ["tipo", "--tipo"], ["preset", "--preset"], ["advisor", "--advisor"]] as const) {
      const v = texto(a[k]);
      if (!v) continue;
      if (!SUELTO.test(v)) falla(`${k} inválido: ${corto(v, 40)}`);
      if (k === "advisor" && !ADVISOR.test(v)) falla(`advisor inválido: ${corto(v, 40)} (sonnet, opus, fable o haiku)`);
      extra.push(flag, v);
    }
    const id = texto(a.id);
    if (id && !CORRIDA.test(id)) falla(`id inválido: ${corto(id, 40)}`);
    const maquina = texto(a.maquina);
    if (maquina) return lanzarEnMaquina(a, maquina, d, env, cancelada);
    const seguir = id ? ["--seguir", "--id", id] : [];
    const respaldo = id || texto(a.tipo) ? [] : tipoSiFalta(tarea); // el que sigue otra corrida hereda el suyo
    extra.push(...respaldo);
    const args = [proyecto, "--async", ...seguir, ...(a.mcp === true ? ["--mcp"] : []), ...(a.web === true ? ["--web"] : []), ...extra, "--", tarea];
    // El id se reserva antes de lanzar y `pa` lo reclama una sola vez: el reintento lleva el mismo y no puede lanzar otro.
    const u = unaVez(nombre, args, d, env, () => idCorrida(randomInt(100_000_000, 1_000_000_000)));
    const r = await d.pa(args, 120_000, { [ENV_ID_RESERVADO]: u.clave, PA_TS: undefined, PA_ASYNC: undefined });
    const salida = [r.out.trim(), r.err.trim()].filter(Boolean).join("\n");
    if (r.corto)
      falla(`pa no terminó a tiempo: el worker puede haber quedado lanzado con el id ${u.clave}. Miralo con estado_workers (todos: true). Para repetir, usá esta misma llamada con los mismos datos: no lanza otro.${salida ? `\n${salida}` : ""}`);
    const yaLanzado = r.rc === ID_RECLAMADO && u.repetida;
    if (!cancelada() || (r.rc !== 0 && !yaLanzado)) u.cerrar();
    if (yaLanzado)
      return `Ese encargo ya se había lanzado con el id ${u.clave}; no lancé otro. Miralo con estado_workers (todos: true) o \`pa --hilo ${u.clave}\`. Si no figura, no llegó a arrancar: repetí la llamada y sale uno nuevo.`;
    if (r.rc !== 0) falla(`pa salió con ${r.rc}${salida ? `:\n${salida}` : ""}`);
    return `${salida || "lanzado"}${respaldo.length ? `\nSin \`tipo\` y sin poder deducirlo de la tarea: salió como ${TIPO_DE_RESPALDO}.` : ""}`;
  }
  if (nombre === "estado_workers" && texto(a.maquina)) {
    const maquina = texto(a.maquina);
    if (!REMOTOS_ON(env)) falla(APAGADO);
    if (!MAQUINA.test(maquina)) falla(`maquina inválida: ${corto(maquina, 40)}`);
    const id = texto(a.id);
    if (id) {
      const r = (await d.motor("workers:entreMaquinas", [{ op: "estado", maquina, pedido: id }])) as { ok?: boolean; valor?: J; motivo?: unknown };
      if (!r?.ok || !r.valor) falla(`no hay encargo ${corto(id, 60)} en ${maquina}: ${motivoRemoto(r?.motivo)}`);
      return JSON.stringify(r.valor);
    }
    const sid = idLider(env);
    const r = (await d.motor("workers:entreMaquinas", [{ op: "encargos", ...(SID.test(sid) ? { jefe: sid } : {}) }])) as { ok?: boolean; valor?: J[] };
    const filas = r?.ok && Array.isArray(r.valor) ? r.valor.filter((e) => e.maquina === maquina) : [];
    return respuestaConTope(filas, "no hay más encargos de esa máquina en el motor.");
  }
  if (nombre === "estado_workers") {
    const proyecto = texto(a.proyecto);
    const todos = a.todos === true;
    const l = (await hilos(d, false)).filter((h) => (!proyecto || h.proyecto === proyecto) && (todos || ACTIVOS.has(String(h.estado)) || h.en_cola === true));
    return respuestaConTope(l.slice(0, 60).map(fila), "pedí menos con `proyecto`, o sin `todos` para ver sólo los que trabajan.");
  }
  if (nombre === "buscar_memoria") return buscarMemoria(a, d);
  if (nombre === "buscar_hilos") {
    const palabras = texto(a.texto).toLowerCase().split(/\s+/).filter(Boolean);
    if (!palabras.length) falla("falta el texto a buscar");
    const proyecto = texto(a.proyecto);
    const limite = Math.max(1, Math.min(100, Math.floor(Number(a.limite) || 20)));
    const l = (await hilos(d, true)).filter((h) => {
      if (proyecto && h.proyecto !== proyecto) return false;
      const t = [h.id, h.proyecto, h.tarea, h.resultado, h.decision, h.sigue, h.rama].filter((x) => typeof x === "string").join("\n").toLowerCase();
      return palabras.every((p) => t.includes(p));
    });
    return respuestaConTope(l.slice(0, limite).map(fila), "pedí menos con `limite` más chico, o acotá con `proyecto` o con más palabras en `texto`.");
  }
  if (nombre === "listar_lideres") {
    const proyecto = texto(a.proyecto);
    const r = (await d.motor("lider:listarAgente", [{ ...(proyecto ? { proyecto } : {}), todos: a.todos === true }])) as J[] | null;
    return respuestaConTope(Array.isArray(r) ? r : [], "pedí menos con `proyecto`, o sin `todos`.");
  }
  if (nombre === "leer_lider") {
    const lider = texto(a.lider);
    if (!lider) falla("falta el líder (sid o nombre)");
    return JSON.stringify(await d.motor("lider:leerAgente", [{ lider, ...(a.n === undefined ? {} : { n: a.n }) }]));
  }
  if (nombre === "abrir_lider") {
    if (esWorker(env, d)) falla("un worker de pa no puede abrir líderes: pedilo en tu resultado y que lo decida el líder");
    if (a.modo !== undefined || a.permisos !== undefined) falla("los permisos no se eligen: el líder nace en modo auto, nunca en bypass");
    const proyecto = texto(a.proyecto);
    const modelo = texto(a.modelo);
    const mensaje = typeof a.mensaje === "string" ? a.mensaje.trim() : "";
    if (!proyecto || !modelo) falla("faltan el proyecto y el modelo");
    if (!mensaje) falla("falta el mensaje");
    const effort = texto(a.effort);
    const titulo = texto(a.nombre);
    const pedido = { proyecto, modelo, mensaje: conRotulo(mensaje, env, d), de: remitente(env, d), ...(effort ? { effort } : {}), ...(titulo ? { nombre: titulo } : {}) };
    const u = unaVez(nombre, pedido, d, env, () => randomUUID());
    const r = (await crearEnMotor(d, u, "lider:abrirAgente", { ...pedido, clave: u.clave }, {
      corte: `el líder puede haber quedado abierto (pedido ${u.clave}): miralo con listar_lideres`,
      respondida: () => !cancelada(),
    })) as J | null;
    if (typeof r?.sid !== "string") falla("Trama no devolvió el sid del líder nuevo");
    return JSON.stringify(r);
  }
  if (nombre === "mandar_mensaje") {
    const sid = texto(a.sid);
    if (esWorker(env, d)) soloASuLider(sid, texto(a.lider), env, d);
    const cuerpo = typeof a.texto === "string" ? a.texto.trim() : "";
    const lider = texto(a.lider);
    if (sid && lider) falla("va `sid` o `lider`, no los dos");
    if (!lider && !SID.test(sid)) falla("sid inválido: tiene que ser el id de sesión de un líder (para usar su nombre, pasalo en `lider`)");
    if (!cuerpo) falla("falta el texto");
    const corrida = esWorker(env, d) ? texto(env[VAR_CORRIDA]) || d.varDeWorker?.(VAR_CORRIDA) || "" : "";
    const pedido = { ...(lider ? { lider } : { sid }), ...(corrida ? { corrida } : {}), texto: conRotulo(cuerpo, env, d), de: remitente(env, d) };
    const u = unaVez(nombre, pedido, d, env, () => randomUUID());
    const r = (await crearEnMotor(d, u, "lider:encolarAgente", { ...pedido, clave: u.clave }, {
      corte: `el mensaje puede haber quedado en la cola de ${lider || sid} (pedido ${u.clave})`,
      respondida: () => !cancelada(),
    })) as J | null;
    return `encolado para ${typeof r?.nombre === "string" && r.nombre ? r.nombre : lider || sid}: le llega cuando pueda recibirlo`;
  }
  if (nombre === "contestar_pregunta") {
    if (esWorker(env, d)) falla("un worker de pa no contesta las preguntas de un chat: lo hace el líder que preguntó");
    const sid = idLider(env) || texto(a.chat);
    if (!SID.test(sid)) falla("falta el chat: pasá en `chat` el que dice la nota");
    const respuestas = (Array.isArray(a.respuestas) ? a.respuestas : []).filter((r): r is J => !!r && typeof r === "object");
    if (!respuestas.length) falla("falta al menos una respuesta (id y texto)");
    const r = (await d.motor("lider:contestarAgente", [{ sid, respuestas: respuestas.map((x) => ({ id: texto(x.id), texto: texto(x.texto), opciones: Array.isArray(x.opciones) ? x.opciones.map((o) => texto(o)).filter(Boolean) : [], ...(x.retirar === true ? { retirar: true } : {}) })) }])) as { id: string; ok: boolean; texto: string }[];
    const dicho = r.map((x) => `${x.id}: ${x.ok ? x.texto : `NO se contestó, sigue abierta: ${x.texto}`}`).join("\n");
    return r.some((x) => x.ok) ? dicho : falla(dicho);
  }
  if (nombre === "pedir_sudo") {
    if (esWorker(env, d)) falla("un worker de pa no puede pedir sudo");
    const sid = idLider(env);
    if (!SID.test(sid)) falla("falta el líder: no hay id de sesión de este líder (ni PA_JEFE_ID ni la sesión de Claude de arriba)");
    const comando = typeof a.comando === "string" ? a.comando.trim() : "";
    const motivo = texto(a.motivo);
    const maquina = texto(a.maquina);
    if (!comando) falla("falta el comando");
    if (!motivo || /[\r\n]/.test(motivo)) falla("falta el motivo, en una sola línea");
    if (!MAQUINAS_SUDO.includes(maquina)) falla("maquina inválida: tiene que ser local, laptop o servidor");
    // Con esto Trama comprueba qué líder pide (huerfanos.ts): el sid solo lo puede decir cualquiera. Va al motor, nunca a la respuesta.
    const etiqueta = texto(env[ETIQUETA]);
    const r = (await d.motor("sudo:pedir", [{ lider: sid, comando, motivo, maquina, etiqueta }], SUDO_ESPERA_MS)) as ResultadoSudo | null;
    if (!r || typeof r.estado !== "string") return falla("Trama no devolvió el resultado del pedido de sudo");
    const final = typeof r.comando === "string" ? r.comando : comando;
    const salida = typeof r.salida === "string" ? r.salida : "";
    const recorte = salida.length > TOPE_SALIDA_SUDO ? `${salida.slice(0, TOPE_SALIDA_SUDO)}\n…(salida recortada)` : salida;
    const motivoRes = typeof r.motivo === "string" ? r.motivo.trim() : "";
    return [
      `estado: ${r.estado}`,
      `comando: ${final}${r.editado === true ? " (el dueño lo editó)" : ""}`,
      ...(typeof r.codigo === "number" ? [`código: ${r.codigo}`] : []),
      ...(motivoRes ? [`motivo: ${motivoRes}`] : []),
      ...(recorte ? [`salida:\n${recorte}`] : []),
    ].join("\n");
  }
  if (nombre === "encargar_orquestador") {
    const proyecto = texto(a.proyecto);
    if (!SLUG.test(proyecto)) falla("proyecto inválido");
    const objetivo = texto(a.objetivo);
    if (!objetivo) falla("falta el objetivo");
    const id = texto(a.id);
    if (id && !/^[A-Za-z0-9._-]{1,80}$/.test(id)) falla("id inválido");
    const decision = texto(a.decision);
    const verificacion = texto(a.verificacion);
    const restricciones = (Array.isArray(a.restricciones) ? a.restricciones.map((x) => texto(x)).filter(Boolean) : [texto(a.restricciones)].filter(Boolean)).slice(0, 20);
    const liderSid = texto(env.PA_JEFE_ID);
    const lider_sid = SID.test(liderSid) ? liderSid : undefined;
    const pedido = { proyecto, objetivo, restricciones, verificacion, ...(id ? { id } : {}), ...(decision ? { decision } : {}), ...(lider_sid ? { lider_sid } : {}) };
    // En un encargo nuevo la clave es también su id: se puede decir aunque el motor no llegue a contestar.
    const u = unaVez(nombre, pedido, d, env, () => `orq-${Date.now()}-${randomBytes(4).toString("hex")}`);
    const sigue = (x: unknown) => ["revisando", "ejecutando"].includes(String((x as J | null)?.estado));
    const r = await crearEnMotor(d, u, "orquestador:encargar", { ...pedido, clave: u.clave }, {
      corte: `el encargo puede haber quedado creado con el id ${id || u.clave} y seguir trabajando`,
      respondida: (x) => !cancelada() && !sigue(x),
    });
    // El id va siempre, y adelante: sin él el líder no puede retomarlo ni saber cuál es.
    const creado = texto((r as J | null)?.id) || id || u.clave;
    const dicho = typeof r === "string" ? `Encargo ${creado}: ${r}` : JSON.stringify({ id: creado, ...((r as J | null) ?? { ok: true }) });
    return sigue(r) ? `El encargo ${creado} ya estaba creado y sigue trabajando; no creé otro. Repetí esta misma llamada más tarde para ver cómo quedó.\n${dicho}` : dicho;
  }
  return falla(`herramienta desconocida: ${nombre}`);
}

// ---------------------------------------------------------------- JSON-RPC

type Pedido = { jsonrpc?: string; id?: string | number | null; method?: unknown; params?: unknown };

/**
 * Atiende un mensaje; devuelve la respuesta (o null para una notificación). `canceladas`: los pedidos que el cliente dejó de esperar
 * (`notifications/cancelled`, también cuando el que corta por tiempo es él); quien atiende varios mensajes pasa siempre el mismo.
 */
export async function atender(m: Pedido, d: Deps, env: Env = process.env, canceladas: Set<unknown> = new Set()): Promise<J | null> {
  const tieneId = m.id !== undefined && m.id !== null;
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: m.id, result });
  const error = (code: number, message: string) => ({ jsonrpc: "2.0", id: m.id ?? null, error: { code, message } });
  if (typeof m.method !== "string") return tieneId ? error(-32600, "pedido inválido") : null;
  const p = (m.params && typeof m.params === "object" ? m.params : {}) as J;
  switch (m.method) {
    case "initialize": {
      const pedido = typeof p.protocolVersion === "string" ? p.protocolVersion : "";
      return ok({
        protocolVersion: PROTOCOLOS.includes(pedido) ? pedido : PROTOCOLOS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "trama", version: VERSION_MCP },
        instructions: "Trama: lanzar workers de pa, ver su estado, buscar en el historial de hilos, listar, leer y abrir líderes, dejarle un mensaje a otro líder, dar por contestada una pregunta de tu chat y encargar tareas al orquestador.",
      });
    }
    case "ping":
      return tieneId ? ok({}) : null;
    case "tools/list":
      return ok({ tools: sudoHabilitado(env) ? HERRAMIENTAS : HERRAMIENTAS.filter((h) => h.name !== "pedir_sudo") });
    case "tools/call": {
      const nombre = typeof p.name === "string" ? p.name : "";
      if (!HERRAMIENTAS.some((h) => h.name === nombre)) return error(-32602, `herramienta desconocida: ${nombre}`);
      try {
        const t = await llamarHerramienta(nombre, (p.arguments && typeof p.arguments === "object" ? p.arguments : {}) as J, d, env, () => canceladas.has(m.id));
        return ok({ content: [{ type: "text", text: t }] });
      } catch (e) {
        return ok({ content: [{ type: "text", text: (e as Error).message }], isError: true });
      } finally {
        canceladas.delete(m.id);
      }
    }
    case "notifications/cancelled":
      if (p.requestId !== undefined) canceladas.add(p.requestId);
      return null;
    default:
      if (m.method.startsWith("notifications/")) return null;
      return tieneId ? error(-32601, `método desconocido: ${m.method}`) : null;
  }
}

/** El servidor: lee de `entrada` un mensaje por línea y escribe cada respuesta en `salida`. Termina cuando se cierra la entrada. */
export function servir(entrada: NodeJS.ReadableStream, salida: (linea: string) => void, d: Deps, env: Env = process.env): Promise<void> {
  const rl = createInterface({ input: entrada, crlfDelay: Infinity });
  const pendientes = new Set<Promise<void>>();
  const canceladas = new Set<unknown>();
  rl.on("line", (l) => {
    if (!l.trim()) return;
    let m: unknown;
    try {
      m = JSON.parse(l);
    } catch {
      salida(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON inválido" } }));
      return;
    }
    const lote = Array.isArray(m) ? m : [m];
    for (const x of lote) {
      const t = atender((x && typeof x === "object" ? x : {}) as Pedido, d, env, canceladas).then(
        (r) => void (r && salida(JSON.stringify(r))),
        (e) => salida(JSON.stringify({ jsonrpc: "2.0", id: (x as Pedido)?.id ?? null, error: { code: -32603, message: String((e as Error)?.message ?? e) } })),
      );
      pendientes.add(t);
      void t.finally(() => pendientes.delete(t));
    }
  });
  return new Promise((resolve) => rl.on("close", () => void Promise.all(pendientes).then(() => resolve())));
}

if (esPrincipal(import.meta.url)) {
  await servir(process.stdin, (l) => process.stdout.write(l + "\n"), {
    pa: paReal(),
    motor: motorReal(),
    ancestroWorker,
    varDeWorker,
    llamadas: llamadasEnDisco(path.join(estadoHilos(), "mcp-llamadas")),
  });
}
