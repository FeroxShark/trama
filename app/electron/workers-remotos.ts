// Pedidos y bandeja de la PC para workers encargados desde otra máquina (docs/diseno/workers-en-otra-maquina.md, §1, §2 y §5).
// Un registro por pedido en `$HILOS_STATE/workers-remotos/`, atado al nodo y la generación autorizados: recibo idempotente, id de
// corrida reservado antes de lanzar y la bandeja de avisos, que se conserva hasta el acuse aunque pa limpie sus rastros.
// Apagado por defecto (TRAMA_WORKERS_REMOTOS=1). No escucha nada: quien lo cablea autentica el par (`esParAutorizado`) y llama a
// `revisar()` al arrancar, cada tanto y cuando cambian las revocaciones.
import { execFile } from "node:child_process";
import { createHash, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cierreDeWorker, latidoDeWorker, procesoVivoDe } from "./avisos-worker-disco.ts";
import { escribirAtomicoSync } from "./cli/base/archivo.ts";
import {
  ENV_ID_RESERVADO,
  ENV_JEFE_MAQUINA,
  idReservadoValido,
  jefeIdRemotoValido,
  reclamarIdReservado,
  workersRemotosActivos,
} from "./cli/pa/async.ts";
import { idCorrida, pidCorridaVivo, slugDe } from "./cli/pa/corridas.ts";
import type { Env } from "./cli/pa/entorno.ts";
import { faltaParaLider } from "./cli/pa/ganchos.ts";
import { faltaDe } from "./cli/pa/resultado-lanzar.ts";
import { leerProyectos, resolverProyecto } from "./cli/proyecto-ruta.ts";
import { leerMaquinas, parWorkerPorNodo } from "./maquinas-config.ts";
import { lectorRevocados, REVOCADOS_ARCHIVO } from "./remoto.ts";
import { estadoHilos, estadoPa, registroProyectos } from "./rutas.ts";
import { clavePar, type ParAutorizado } from "./tailnet.ts";
import { NOMBRE_PROYECTO } from "./slug.ts";

/** El encargo tal como viaja: campos tipados y nada más (ni rutas, ni comandos, ni entorno). */
export type PedidoRemoto = {
  /** Lo genera la máquina de origen y lo guarda antes de enviar. */
  id: string;
  /** Nombre del proyecto en el registro de ESTA máquina. */
  proyecto: string;
  tarea: string;
  jefe: { sid: string; nombre?: string };
  modelo?: string;
  effort?: string;
  leer?: boolean;
  /** Id de la corrida original: sigue su conversación (respuesta a un FALTA). */
  seguir?: string;
};

export type EstadoPedido = "aceptado" | "en-cola" | "corriendo" | "terminado" | "cortado" | "rechazado" | "cancelado";

export type Recibo = { pedido: string; maquina: string; proyecto: string; corrida: string; estado: EstadoPedido };

export type AvisoRemoto = {
  /** `<corrida>:<tipo>` (el cuelgue suma su revisión): estable entre reenvíos. */
  clave: string;
  tipo: "fin" | "falla" | "falta" | "corte" | "colgado" | "rechazado" | "cancelado";
  corrida: string;
  pedido: string;
  proyecto: string;
  jefe_id: string;
  rc: number | null;
  resultado: string;
  falta: string;
  motivo: string;
  /** La corrida frenó a medias (cli/pa/seguir-solo.ts) y, si siguió sola, el id de la que sigue. */
  aMedias?: boolean;
  continua?: string;
  ts: number;
};

export type Motivo = "capacidad-apagada" | "revocado" | "invalido" | "proyecto-desconocido" | "pedido-distinto" | "no-existe" | "no-es-tuyo";
export type Respuesta<T> = { ok: true; valor: T } | { ok: false; motivo: Motivo };

type Registro = {
  version: 1;
  /** `clavePar`: `<nodo>@<generacion>`. */
  par: string;
  nodo: string;
  generacion: number;
  /** El encargo ya validado, para despacharlo tras un reinicio. */
  pedido: PedidoRemoto;
  /** La máquina de origen, la del par autenticado. */
  origen: string;
  huella: string;
  corrida: string;
  proyecto: string;
  slug: string;
  creado: number;
  estado: EstadoPedido;
  /** Último intento de lanzarlo. */
  intento: number;
  /** `pa` ya contestó o se vio la corrida: no se despacha nunca más. */
  despachado: boolean;
  avisos: AvisoRemoto[];
  acusados: string[];
};

export type OpcionesPedidos = {
  env?: Env;
  /** Corre el `pa` de TypeScript y devuelve su código de salida. */
  pa?: (argv: string[], env: Env) => Promise<number>;
  ahora?: () => number;
};

const ID_PEDIDO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const MODELO = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
const EFFORT = /^(low|medium|high|xhigh|max)$/;
const CAMPOS = new Set(["id", "proyecto", "tarea", "jefe", "modelo", "effort", "leer", "seguir"]);
/** Un argumento de la línea de comandos tiene tope (128 KB en Linux). */
const TOPE_TAREA = 100_000;
/** Lo más que viaja del resultado (`recortarResultado`). */
const TOPE_RESULTADO = 32_000;
/** Recién lanzado puede no tener todavía ni `.pid`: antes de esto no se declara el corte. */
const GRACIA_MS = 60_000;
/** Sin latido hace esto (como `pa --hilos`): colgado. */
const COLGADO_S = 600;

/**
 * El resultado que viaja en el aviso: si no entra, sale lo de antes del bloque y queda desde su RESULTADO; si el bloque solo tampoco
 * entra, su principio y su final (ahí van FALTA y DECISION), y en el medio dice dónde está entero.
 */
export function recortarResultado(texto: string, corrida: string, tope = TOPE_RESULTADO): string {
  if (texto.length <= tope) return texto;
  const bloque = texto.slice(Math.max(0, texto.search(/^[ \t]*\**RESULTADO\**:/m)));
  if (bloque.length <= tope) return bloque;
  const nota = `\n[…recortado; entero en la máquina que lo corrió: \`pa --hilo ${corrida} -n 2 --tope 0\`…]\n`;
  const cabeza = Math.floor((tope - nota.length) / 2);
  return bloque.slice(0, cabeza) + nota + bloque.slice(-(tope - nota.length - cabeza));
}

/** Valida y copia el encargo; `null` si algo no es lo esperado. */
function validar(x: unknown): PedidoRemoto | null {
  if (!x || typeof x !== "object" || Array.isArray(x)) return null;
  const p = x as Record<string, unknown>;
  if (Object.keys(p).some((k) => !CAMPOS.has(k))) return null;
  const texto = (v: unknown, re: RegExp): v is string => typeof v === "string" && re.test(v);
  const opcional = (v: unknown, re: RegExp) => v === undefined || texto(v, re);
  const jefe = p.jefe as { sid?: unknown; nombre?: unknown } | null | undefined;
  if (!texto(p.id, ID_PEDIDO) || typeof p.proyecto !== "string") return null;
  // una tarea que empieza con `-` sería una bandera de pa
  if (typeof p.tarea !== "string" || !p.tarea.trim() || p.tarea.trimStart().startsWith("-") || p.tarea.includes("\0")) return null;
  if (Buffer.byteLength(p.tarea) > TOPE_TAREA) return null;
  if (!jefe || typeof jefe.sid !== "string" || !jefeIdRemotoValido(jefe.sid)) return null;
  if (jefe.nombre !== undefined && typeof jefe.nombre !== "string") return null;
  if (!opcional(p.modelo, MODELO) || !opcional(p.effort, EFFORT)) return null;
  if (p.leer !== undefined && typeof p.leer !== "boolean") return null;
  if (p.seguir !== undefined && (typeof p.seguir !== "string" || !idReservadoValido(p.seguir))) return null;
  const nombre = (jefe.nombre ?? "").replace(/[\r\n\0]+/g, " ").slice(0, 200);
  return {
    id: p.id,
    proyecto: p.proyecto,
    tarea: p.tarea,
    jefe: { sid: jefe.sid, nombre },
    ...(p.modelo ? { modelo: p.modelo as string } : {}),
    ...(p.effort ? { effort: p.effort as string } : {}),
    ...(p.leer ? { leer: true } : {}),
    ...(p.seguir ? { seguir: p.seguir as string } : {}),
  };
}

/** El `pa` de TypeScript que viene con la app (el de bash no sabe del id reservado ni del jefe remoto). */
function paPropio(argv: string[], env: Env): Promise<number> {
  const yo = fileURLToPath(import.meta.url);
  const pa = path.join(path.dirname(yo), "cli", `pa${path.extname(yo)}`);
  const entorno = process.versions.electron ? { ...env, ELECTRON_RUN_AS_NODE: "1" } : env;
  return new Promise((resolve) => {
    execFile(process.execPath, [pa, ...argv], { env: entorno as NodeJS.ProcessEnv, timeout: 120_000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (e) =>
      resolve(e ? (typeof e.code === "number" ? e.code : 1) : 0),
    );
  });
}

export function pedidosRemotos(o: OpcionesPedidos = {}) {
  const env = o.env ?? (process.env as Env);
  const pa = o.pa ?? paPropio;
  const ahora = o.ahora ?? Date.now;
  const propio = estadoHilos(env);
  const carpeta = path.join(propio, "workers-remotos");
  const estado = estadoPa(env);
  const revocado = lectorRevocados(path.join(propio, REVOCADOS_ARCHIVO));
  const config = () => leerMaquinas(path.join(propio, "maquinas.json"));
  /** Lanzamientos en curso en este proceso, por archivo. */
  const enVuelo = new Map<string, Promise<void>>();

  const archivoDe = (par: string, pedido: string) => path.join(carpeta, `${createHash("sha256").update(`${par}\n${pedido}`).digest("hex")}.json`);

  function leer(archivo: string): Registro | null {
    try {
      const r = JSON.parse(readFileSync(archivo, "utf8")) as Registro;
      return r?.version === 1 ? r : null;
    } catch {
      return null;
    }
  }
  function guardar(archivo: string, r: Registro): void {
    mkdirSync(carpeta, { recursive: true });
    escribirAtomicoSync(archivo, JSON.stringify(r));
  }
  /** Relee y cambia sin `await` en el medio: dos operaciones no se pisan. */
  function cambiar(archivo: string, fn: (r: Registro) => void): void {
    const r = leer(archivo);
    if (!r) return;
    const antes = JSON.stringify(r);
    fn(r);
    if (JSON.stringify(r) !== antes) guardar(archivo, r);
  }
  function todos(): { archivo: string; r: Registro }[] {
    let nombres: string[] = [];
    try {
      nombres = readdirSync(carpeta).filter((n) => n.endsWith(".json"));
    } catch {}
    return nombres.flatMap((n) => {
      const archivo = path.join(carpeta, n);
      const r = leer(archivo);
      return r ? [{ archivo, r }] : [];
    });
  }

  const dirDe = (r: Registro) => path.join(estado, r.slug);
  const traza = (r: Registro, ext: string) => path.join(dirDe(r), `${r.corrida}.${ext}`);
  const h = (r: Registro) => ({ id: r.corrida, proyecto: r.slug });
  const vivo = async (r: Registro) => pidCorridaVivo(traza(r, "pid")) !== null || (await procesoVivoDe(estado, h(r)));
  /** Tomó puesto (o, si es de lectura, ya tiene su `.running`). */
  const arranco = async (r: Registro) => existsSync(traza(r, "puesto")) || existsSync(traza(r, "corrida")) || (await latidoDeWorker(estado, h(r))) !== null;
  const cerrado = (e: EstadoPedido) => e === "terminado" || e === "rechazado" || e === "cancelado";
  /** Reclamar el id impide que se lance después (lo hace pa antes del fork, una sola vez). */
  const reclamar = (r: Registro) =>
    reclamarIdReservado(dirDe(r), r.corrida, { leer: !!r.pedido.leer, jefe: r.pedido.jefe.nombre ?? "", jefeId: r.pedido.jefe.sid, jefeMaquina: r.origen }).ok;

  function avisar(r: Registro, clave: string, a: Pick<AvisoRemoto, "tipo"> & Partial<AvisoRemoto>): void {
    if (r.acusados.includes(clave) || r.avisos.some((x) => x.clave === clave)) return;
    r.avisos.push({ rc: null, resultado: "", falta: "", motivo: "", ...a, clave, corrida: r.corrida, pedido: r.pedido.id, proyecto: r.proyecto, jefe_id: r.pedido.jefe.sid, ts: ahora() });
  }
  /** Los avisos operativos (cuelgue, corte) no sobreviven a lo que los desmiente. */
  const quitar = (r: Registro, ...tipos: AvisoRemoto["tipo"][]) => {
    r.avisos = r.avisos.filter((a) => !tipos.includes(a.tipo));
  };

  /** Pone al día el estado y la bandeja de un pedido con los rastros de su corrida. */
  async function actualizar(archivo: string): Promise<void> {
    const r = leer(archivo);
    if (!r || cerrado(r.estado) || enVuelo.has(archivo)) return;
    let cierre = await cierreDeWorker(estado, h(r));
    let corre = false;
    let enCola = false;
    let latido: number | null = null;
    if (!cierre) {
      corre = await vivo(r);
      if (corre) {
        enCola = !(await arranco(r));
        latido = (await latidoDeWorker(estado, h(r)))?.epoch ?? null;
      } else cierre = await cierreDeWorker(estado, h(r)); // pudo cerrar entre las dos miradas
    }
    cambiar(archivo, (x) => {
      if (cerrado(x.estado)) return;
      if (cierre) {
        x.estado = "terminado";
        x.despachado = true;
        quitar(x, "corte", "colgado");
        // `pa` cancela por revocación con rc 130 y un motivo «cancelado:»: no es una falla
        const cancelo = cierre.rc === 130 && cierre.motivo.startsWith("cancelado:");
        if (cancelo) x.estado = "cancelado";
        const falta = !cancelo && faltaParaLider(cierre.resultado, x.pedido.jefe.sid) ? faltaDe(cierre.resultado, true) : "";
        const tipo = cancelo ? "cancelado" : falta ? "falta" : cierre.rc ? "falla" : "fin";
        avisar(x, `${x.corrida}:${tipo}`, { tipo, rc: cierre.rc, motivo: cierre.motivo, falta, resultado: recortarResultado(cierre.resultado, x.corrida), ...(cierre.aMedias ? { aMedias: true } : {}), ...(cierre.continua ? { continua: cierre.continua } : {}) });
      } else if (corre) {
        x.estado = enCola ? "en-cola" : "corriendo";
        x.despachado = true;
        quitar(x, "corte");
        const clave = latido !== null && ahora() / 1000 - latido > COLGADO_S ? `${x.corrida}:colgado:${latido}` : "";
        x.avisos = x.avisos.filter((a) => a.tipo !== "colgado" || a.clave === clave);
        if (clave) avisar(x, clave, { tipo: "colgado" });
      } else {
        const reclamado = existsSync(traza(x, "reclamo"));
        // sin reclamar y sin haberlo despachado: sigue aceptado. Recién reclamado: puede estar arrancando.
        if (x.estado === "aceptado" && !x.despachado && !reclamado) return;
        if (x.estado === "aceptado" && ahora() - x.intento < GRACIA_MS) return;
        x.estado = "cortado";
        x.despachado = true;
        quitar(x, "colgado");
        avisar(x, `${x.corrida}:corte`, { tipo: "corte" });
      }
    });
  }

  function argumentos(r: Registro): string[] {
    const p = r.pedido;
    return [
      r.proyecto,
      "--async",
      ...(p.leer ? ["--leer"] : []),
      ...(p.modelo ? ["-m", p.modelo] : []),
      ...(p.effort ? ["--effort", p.effort] : []),
      ...(p.seguir ? ["--seguir", "--id", p.seguir] : []),
      p.tarea,
    ];
  }
  /** El entorno del servicio, más el jefe remoto y el id reservado. */
  function entorno(r: Registro): Env {
    const e: Env = { ...env, [ENV_JEFE_MAQUINA]: r.origen, [ENV_ID_RESERVADO]: r.corrida, PA_JEFE_ID: r.pedido.jefe.sid, PA_JEFE: r.pedido.jefe.nombre ?? "" };
    delete e.PA_TS;
    delete e.PA_ASYNC;
    return e;
  }

  function despachar(archivo: string): Promise<void> {
    const ya = enVuelo.get(archivo);
    if (ya) return ya;
    const r = leer(archivo);
    if (!r || r.estado !== "aceptado" || r.despachado || existsSync(traza(r, "reclamo"))) return Promise.resolve();
    cambiar(archivo, (x) => {
      x.intento = ahora();
    });
    const tarea = (async () => {
      const codigo = await pa(argumentos(r), entorno(r)).catch(() => -1);
      cambiar(archivo, (x) => {
        if (x.estado !== "aceptado") return;
        x.despachado = true;
        // salió mal sin reclamar nada: no hay corrida, ni la va a haber
        if (codigo !== 0 && reclamar(x)) {
          x.estado = "rechazado";
          avisar(x, `${x.corrida}:rechazado`, { tipo: "rechazado", rc: codigo });
        }
      });
    })().finally(() => enVuelo.delete(archivo));
    enVuelo.set(archivo, tarea);
    return tarea;
  }

  /** El origen perdió la autorización: lo que no arrancó no arranca; lo que corre cierra en la PC. */
  async function cancelar(archivo: string): Promise<void> {
    await actualizar(archivo);
    const r = leer(archivo);
    if (!r || cerrado(r.estado) || r.estado === "cortado" || r.estado === "corriendo") return;
    if (!(!r.despachado && reclamar(r))) {
      if (await arranco(r)) return;
      if (await vivo(r)) {
        await pa(["--parar", r.corrida], env).catch(() => -1);
        if (await vivo(r)) return; // la próxima revisión insiste
      } else if (r.estado === "aceptado" && ahora() - r.intento < GRACIA_MS) return;
    }
    cambiar(archivo, (x) => {
      if (cerrado(x.estado)) return;
      x.estado = "cancelado";
      x.despachado = true;
    });
  }

  /** ¿La autorización con la que entró el pedido sigue valiendo? */
  function autorizacion(r: Registro): "vigente" | "suspendida" | "vieja" {
    const c = config();
    if ("error" in c) return "suspendida";
    const configurado = c.workers?.pares.find((p) => p.nodo === r.nodo);
    if (configurado && configurado.generacion > r.generacion) return "vieja";
    return parWorkerPorNodo(c, r.nodo, { capacidadActiva: true })?.generacion === r.generacion ? "vigente" : "suspendida";
  }

  /** Al arrancar, cada tanto y al cambiar las revocaciones. */
  async function revisar(): Promise<void> {
    for (const { archivo, r } of todos()) {
      if (revocado(r.nodo)) await cancelar(archivo);
      else if (!workersRemotosActivos(env)) continue;
      else {
        const a = autorizacion(r);
        if (a === "vieja" && !r.despachado) await cancelar(archivo);
        else if (a === "vigente") await despachar(archivo);
      }
      await actualizar(archivo);
    }
  }

  const rechazo = (par: ParAutorizado): { ok: false; motivo: Motivo } | null => {
    if (!workersRemotosActivos(env)) return { ok: false, motivo: "capacidad-apagada" };
    return revocado(par.nodo) ? { ok: false, motivo: "revocado" } : null;
  };

  const recibo = (r: Registro): Recibo => {
    const c = config();
    return { pedido: r.pedido.id, maquina: "error" in c ? "" : c.esta, proyecto: r.proyecto, corrida: r.corrida, estado: r.estado };
  };
  async function responder(archivo: string): Promise<Respuesta<Recibo>> {
    await enVuelo.get(archivo);
    await actualizar(archivo);
    const r = leer(archivo);
    return r ? { ok: true, valor: recibo(r) } : { ok: false, motivo: "no-existe" };
  }

  /**
   * El nombre y el slug en el registro de esta máquina, como `pa <proyecto>` local: el nombre exacto (sin mayúsculas) o el slug
   * de la carpeta. Sin coincidencias parciales: si el pedido matchea más de un proyecto, se rechaza.
   */
  function proyectoDe(nombre: string): { proyecto: string; slug: string } | null {
    if (!NOMBRE_PROYECTO.test(nombre)) return null;
    try {
      const registry = registroProyectos(env);
      const q = nombre.toLowerCase();
      const hallados = new Map<string, { proyecto: string; slug: string }>();
      for (const p of leerProyectos(registry)) {
        if (typeof p.name !== "string" || !NOMBRE_PROYECTO.test(p.name)) continue;
        // resolverProyecto(nombre exacto) es la misma resolución que usa `pa`: da la ruta real del proyecto
        const r = resolverProyecto(p.name, env, registry);
        if (!r.ok) continue;
        const slug = slugDe(r.ruta);
        if (p.name.toLowerCase() === q || slug === q) hallados.set(p.name, { proyecto: p.name, slug });
      }
      return hallados.size === 1 ? [...hallados.values()][0]! : null;
    } catch {
      return null;
    }
  }

  async function lanzar(par: ParAutorizado, crudo: unknown): Promise<Respuesta<Recibo>> {
    const no = rechazo(par);
    if (no) return no;
    const pedido = validar(crudo);
    if (!pedido) return { ok: false, motivo: "invalido" };
    // el nombre del jefe es para mostrar: puede cambiar entre un reintento y otro
    const huella = createHash("sha256").update(JSON.stringify({ ...pedido, jefe: pedido.jefe.sid })).digest("hex");
    const archivo = archivoDe(clavePar(par), pedido.id);
    // de acá hasta guardar no hay `await`: dos pedidos simultáneos ven el mismo registro
    const previo = leer(archivo);
    if (previo) {
      if (previo.huella !== huella) return { ok: false, motivo: "pedido-distinto" };
    } else {
      const p = proyectoDe(pedido.proyecto);
      if (!p) return { ok: false, motivo: "proyecto-desconocido" };
      if (pedido.seguir) {
        const original = todos().find(
          ({ r }) => r.corrida === pedido.seguir && r.par === clavePar(par) && r.pedido.jefe.sid === pedido.jefe.sid && r.slug === p.slug,
        );
        if (!original) return { ok: false, motivo: "no-es-tuyo" };
      }
      guardar(archivo, {
        version: 1,
        par: clavePar(par),
        nodo: par.nodo,
        generacion: par.generacion,
        pedido,
        origen: par.maquina,
        huella,
        corrida: idCorrida(randomInt(100_000_000, 1_000_000_000), new Date(ahora())),
        ...p,
        creado: ahora(),
        estado: "aceptado",
        intento: ahora(),
        despachado: false,
        avisos: [],
        acusados: [],
      });
    }
    await despachar(archivo);
    return responder(archivo);
  }

  async function consultar(par: ParAutorizado, pedido: string): Promise<Respuesta<Recibo>> {
    return rechazo(par) ?? responder(archivoDe(clavePar(par), pedido));
  }

  /** Todo lo que este par todavía no acusó. Leerlo no lo consume. */
  async function bandeja(par: ParAutorizado): Promise<Respuesta<AvisoRemoto[]>> {
    const no = rechazo(par);
    if (no) return no;
    const suyos = () => todos().filter(({ r }) => r.par === clavePar(par));
    for (const { archivo } of suyos()) await actualizar(archivo);
    return { ok: true, valor: suyos().flatMap(({ r }) => r.avisos).sort((a, b) => a.ts - b.ts) };
  }

  async function acusar(par: ParAutorizado, claves: readonly string[]): Promise<Respuesta<number>> {
    const no = rechazo(par);
    if (no) return no;
    const pedidas = new Set(claves);
    let n = 0;
    for (const { archivo, r } of todos()) {
      if (r.par !== clavePar(par)) continue;
      cambiar(archivo, (x) => {
        for (const a of x.avisos.filter((a) => pedidas.has(a.clave))) {
          x.acusados.push(a.clave);
          n++;
        }
        x.avisos = x.avisos.filter((a) => !pedidas.has(a.clave));
      });
    }
    return { ok: true, valor: n };
  }

  /** Para la sesión local de la PC (también lo de un nodo revocado). Nunca sale por el canal entre máquinas. */
  const local = () =>
    todos().map(({ r }) => ({ pedido: r.pedido.id, origen: r.origen, proyecto: r.proyecto, corrida: r.corrida, estado: r.estado, avisos: r.avisos }));

  return { lanzar, consultar, bandeja, acusar, revisar, local };
}
