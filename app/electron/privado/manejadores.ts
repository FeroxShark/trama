import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, open, rename, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { isUint8Array } from "node:util/types";
import { crearBloqueo } from "./bloqueo.ts";
import { abrir, cambiarFrase, crear, disponible, ErrorBoveda, existe, type Sesion, type Sitio } from "./boveda.ts";
import { alPedirBloqueo, marcarPrivado } from "./estado.ts";
import type { CarpetasDsh, FaltaDsh, RutaSistema } from "./lanzador.ts";
import { crearPrivado, type EventoPrivado, type Deps as DepsSesion } from "./sesion.ts";
import { usadosDeHistorial, type Arnes } from "./registro.ts";
import { enCarpetaSinEnlaces } from "./sin-enlaces.ts";
import type { Pantalla } from "./pantalla.ts";

/** Cada cuánto se vuelve a mirar si Moonlight está conectado, con la bóveda abierta. */
const REVISAR_PANTALLA_MS = 15_000;

/** El tope de un turno con el bloqueo pendiente. */
const TOPE_TURNO_MS = 30 * 60_000;

/** Sin `textoCorte` en las dependencias. */
const TEXTO_CORTE = (esperaba: boolean) => esperaba
  ? "Privado se bloqueó y este turno se cortó: estuvo esperando tu respuesta y se cumplió el tope de 30 minutos. Mandá un mensaje para seguir."
  : "Privado se bloqueó y este turno se cortó: siguió 30 minutos sin que usaras la ventana. Mandá un mensaje para seguir.";

const partesReales = { disponible, existe, crear, abrir, cambiarFrase, crearPrivado, crearBloqueo };

type Ajustes = { bloqueoMin: number; pantallaNegra: boolean; local: string | null };
type Privado = ReturnType<typeof crearPrivado>;
type Bloqueo = ReturnType<typeof crearBloqueo>;
type Ciclo = {
  sesion?: Sesion;
  privado?: Privado;
  bloqueo?: Bloqueo;
  pantalla?: Pantalla | null;
  visible: boolean;
  mostrando?: boolean;
  pantallaOp?: Promise<void>;
  revision?: Promise<void>;
  revisar?: () => Promise<void>;
  pararRevision?: () => void;
  apertura?: Promise<Pantalla | null>;
  cierre?: Promise<Exito | Fallo>;
  /** Units del modelo local que estaban inactivas y arrancó este ciclo de Privado. */
  unitsArrancadas?: Set<string>;
};

export type InfoModelo = {
  opciones: { id: string; nombre: string }[];
  elegido: string | null;
  nombre: string | null;
  estado: "apagado" | "cargando" | "listo" | "error";
  ctx: number | null;
  usados: number | null;
  /** Con una carga en curso: cuándo empezó, en ms. */
  desde?: number;
  /** Los niveles de effort que anuncia el servidor y el que rige sin elegir. */
  niveles?: string[];
  effort?: string;
};

export type ConsultaModelo = {
  local: string | null;
  cargando: boolean;
  error: boolean;
  ctxConocido: number | null;
  usados: number | null;
  nivelesConocidos?: readonly string[];
};

export type Deps = {
  sitio: Sitio;
  rutaAjustes: string;
  uid: number;
  gid: number;
  claude: string;
  sistema: RutaSistema[];
  /** Lo que necesita un chat de dsh (ver {@link CarpetasDsh}), o qué falta para correrlo. */
  dsh?(): CarpetasDsh | FaltaDsh;
  /** Lo que «Consultar a Claude» necesita del host (ver sesion.ts). */
  consulta?: DepsSesion["consulta"];
  modelo(local: string | null, alArrancar?: (unit: string) => void): Promise<{ url: string; ctx: number; modelo: string; effort: string; niveles?: readonly string[] }>;
  /** Para la unit del modelo local si la arrancó Privado y sigue activa. No se espera al bloquear ni puede hacerlo fallar. */
  pararModelo?(unit: string): Promise<void> | void;
  /** `false`: cargar al abrir bajaría otro modelo que está andando; se carga con el primer mensaje. Sin esto, se precarga. */
  precargar?(local: string | null): Promise<boolean>;
  /** `true` si el modelo contesta: se mira mientras corre un turno. */
  salud(url: string): Promise<boolean>;
  /** Consulta opciones, estado y contexto del modelo local sin cargarlo en la GPU. */
  modeloInfo?(consulta: ConsultaModelo): Promise<InfoModelo>;
  pantalla: { mostrar(negra: boolean): Promise<Pantalla>; ocultar(): Promise<void> };
  /** Limpia la selección PRIMARY al salir de Privado o al cerrar la bóveda. */
  limpiarSeleccion?(): void;
  /** `modelo`: cambió algo del modelo local; con `estado`, empezó o terminó de cargar (`desde`, cuándo, en ms). */
  emitir(e: EventoPrivado | { tipo: "bloqueada"; motivo: string } | { tipo: "modelo"; estado?: "cargando" | "listo" | "error"; desde?: number } | { tipo: "pantalla"; pantalla: Pantalla }): void;
  /** Repite `fn` cada `ms` hasta que se llame a lo que devuelve. Por defecto, `setInterval`. */
  cada?(fn: () => void, ms: number): () => void;
  /** El dictado: el WAV se transcribe en una carpeta de trabajo fuera de la bóveda (electron/privado-dictado.ts). */
  transcribir(wav: Uint8Array): Promise<string>;
  /** La nota que queda en el chat cuando se corta por el tope de un turno, en el idioma de la interfaz. */
  textoCorte?(esperaba: boolean): string;
  /** Al cerrar la bóveda: borra esas carpetas de trabajo. */
  limpiarDictado?(): void;
  partes?: typeof partesReales;
};

type CodigoSesion = "ocupado" | "cerrada" | "nombre" | "arnes" | "modelo" | "gpu-ocupada" | "arranque" | "espera" | "slots" | "volcado" | "lanzar" | "falta" | "sin-dsh" | "dictado";
/** `motivo` sólo va con `sin-dsh`: qué es lo que falta. */
type Fallo = { ok: false; error: ErrorBoveda["codigo"] | CodigoSesion; motivo?: FaltaDsh["falta"] };
const exito = { ok: true } as const;
type Exito = typeof exito;

function fallo(error: Fallo["error"]): Fallo {
  return { ok: false, error };
}

function deError(error: unknown): Fallo {
  try {
    if (error instanceof ErrorBoveda) return fallo(error.codigo);
    if (error && typeof error === "object" && "codigo" in error) {
      const codigo = error.codigo;
      if (codigo === "sin-dsh") {
        const motivo = "motivo" in error ? error.motivo : undefined;
        return motivo === "dsh" || motivo === "node" || motivo === "app" ? { ...fallo(codigo), motivo } : fallo(codigo);
      }
      if (codigo === "ocupado" || codigo === "cerrada" || codigo === "nombre" || codigo === "arnes"
        || codigo === "modelo" || codigo === "gpu-ocupada" || codigo === "arranque" || codigo === "espera"
        || codigo === "slots" || codigo === "volcado" || codigo === "lanzar" || codigo === "falta" || codigo === "dictado") return fallo(codigo);
    }
  } catch {
    // Un error ajeno puede incluso fallar al leer su código.
  }
  return fallo("falta");
}

function intentar<T>(hacer: () => T): T | Fallo {
  try {
    return hacer();
  } catch (error) {
    return deError(error);
  }
}

async function intentarAsync<T>(hacer: () => Promise<T>): Promise<T | Fallo> {
  try {
    return await hacer();
  } catch (error) {
    return deError(error);
  }
}

function validarFrase(frase: unknown): asserts frase is string {
  if (typeof frase !== "string") throw new TypeError();
  if (frase.length < 12 || frase.length > 1024 || /[\r\n\u2028\u2029]/.test(frase)) throw new ErrorBoveda("frase");
}

function texto(x: unknown): asserts x is string {
  if (typeof x !== "string") throw new TypeError();
}

function chat(id: unknown): asserts id is string {
  if (typeof id !== "string" || id.length !== 36 || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))
    throw new TypeError();
}

function objeto(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === "object" && !Array.isArray(x);
}

function normalizarAjustes(x: unknown, recortar = false): Ajustes {
  const { bloqueoMin, pantallaNegra, local } = objeto(x) ? x : {};
  let minutos = 15;
  if (typeof bloqueoMin === "number" && Number.isInteger(bloqueoMin)) {
    if (recortar) minutos = Math.max(1, Math.min(120, bloqueoMin));
    else if (bloqueoMin >= 1 && bloqueoMin <= 120) minutos = bloqueoMin;
  }
  return {
    bloqueoMin: minutos,
    pantallaNegra: typeof pantallaNegra === "boolean" ? pantallaNegra : true,
    local: typeof local === "string" && local.trim() ? local : null,
  };
}

function leerAjustes(ruta: string): Ajustes {
  try {
    return normalizarAjustes(JSON.parse(readFileSync(ruta, "utf8")));
  } catch {
    return normalizarAjustes(null);
  }
}

async function guardarAjustes(ruta: string, ajustes: Ajustes): Promise<void> {
  await mkdir(dirname(ruta), { recursive: true, mode: 0o700 });
  const temporal = `${ruta}.${randomUUID()}.tmp`;
  const archivo = await open(temporal, "wx", 0o600);
  try {
    try {
      await archivo.writeFile(JSON.stringify(ajustes) + "\n");
    } finally {
      await archivo.close();
    }
    await rename(temporal, ruta);
  } catch (error) {
    await unlink(temporal).catch(() => {});
    throw error;
  }
}

function errno(error: unknown, codigo: string): boolean {
  return (error as NodeJS.ErrnoException)?.code === codigo;
}

function nombreAdjunto(nombre: string, sufijo: string): string {
  const limpio = nombre.split(/[\\/]/).pop()!.replace(/[^\p{L}\p{N} ._-]/gu, "_").replace(/^\.+/, "_");
  const letras = [...(limpio || "adjunto")].slice(0, 100 - sufijo.length);
  while (Buffer.byteLength(letras.join("") + sufijo) > 255) letras.pop();
  return letras.join("") + sufijo;
}

async function adjuntar(raiz: string, id: string, nombre: string, datos: Uint8Array): Promise<string> {
  return enCarpetaSinEnlaces(raiz, ["estado", "adjuntos", id], true, async (destino) => {
    for (let n = 1; ; n++) {
      const elegido = nombreAdjunto(nombre, n === 1 ? "" : `-${n}`);
      const ruta = join(destino, elegido);
      const archivo = await open(ruta, "wx", 0o600).catch((error) => {
        if (!errno(error, "EEXIST")) throw error;
      });
      if (!archivo) continue;
      try {
        try {
          await archivo.writeFile(datos);
        } finally {
          await archivo.close();
        }
      } catch (error) {
        await unlink(ruta).catch(() => {});
        throw error;
      }
      return `/boveda/estado/adjuntos/${id}/${elegido}`;
    }
  });
}

function cadaReloj(fn: () => void, ms: number): () => void {
  const reloj = setInterval(fn, ms);
  reloj.unref();
  return () => clearInterval(reloj);
}

export function crearManejadores(deps: Deps) {
  const partes = deps.partes ?? partesReales;
  let ciclo: Ciclo | undefined;
  let modificando = false;
  /** La carga en curso: la precarga y el primer mensaje esperan la misma. */
  let carga: { local: string | null; desde: number; promesa?: ReturnType<Deps["modelo"]> } | undefined;
  let errorModelo = false;
  let ctxConocido: number | null = null;
  let nivelesConocidos: readonly string[] | undefined;
  const adjuntosEnCurso = new Set<Promise<string>>();

  function pararUnaUnit(unit: string): void {
    if (!deps.pararModelo) return;
    try {
      void Promise.resolve(deps.pararModelo(unit)).catch(() => {});
    } catch {
      // Parar el modelo no puede impedir ni hacer fallar el bloqueo.
    }
  }

  function pararModelos(actual: Ciclo): void {
    const units = actual.unitsArrancadas;
    if (!units?.size) return;
    actual.unitsArrancadas = undefined;
    for (const unit of units) pararUnaUnit(unit);
  }

  function registrarUnitArrancada(actual: Ciclo, unit: string): void {
    if (!unit) return;
    if (!actual.cierre) {
      (actual.unitsArrancadas ??= new Set()).add(unit);
      return;
    }
    // Si la bóveda se bloqueó mientras la unit arrancaba y ya se volvió a abrir, pasa a ese ciclo; si no, se para ya.
    if (ciclo && !ciclo.cierre) {
      (ciclo.unitsArrancadas ??= new Set()).add(unit);
      return;
    }
    pararUnaUnit(unit);
  }

  function cerrar(actual: Ciclo, motivo?: string): Promise<Exito | Fallo> {
    if (actual.cierre) return actual.cierre;
    let resolver!: (resultado: Exito | Fallo) => void;
    actual.cierre = new Promise((resolve) => { resolver = resolve; });

    async function limpiar() {
      // Antes de cualquier espera: al salir de la app puede no haber otra oportunidad.
      try {
        deps.limpiarDictado?.();
      } catch {
        // El dictado no puede impedir el bloqueo.
      }
      pararModelos(actual);
      // Un pedido durante la apertura también recoge los recursos que todavía se están abriendo.
      if (actual.apertura) await actual.apertura.catch(() => {});
      let resultado: Exito | Fallo = exito;
      async function paso(hacer: () => unknown) {
        try {
          await hacer();
        } catch (error) {
          if (resultado.ok) resultado = deError(error);
        }
      }

      if (actual.sesion && motivo !== undefined) await paso(() => deps.emitir({ tipo: "bloqueada", motivo }));
      await paso(() => actual.bloqueo?.parar());
      await paso(() => actual.pararRevision?.());
      await paso(() => actual.privado?.cerrar());
      await Promise.allSettled(adjuntosEnCurso);
      await paso(() => actual.sesion?.cerrar());
      // Una revisión o cambio de vista a medias volvería a poner la bandera después de ocultar.
      await actual.revision;
      await actual.pantallaOp;
      if (actual.mostrando) {
        await paso(() => deps.pantalla.ocultar());
        actual.mostrando = false;
        actual.pantalla = null;
      }
      if (actual.sesion) {
        await paso(() => deps.limpiarSeleccion?.());
        marcarPrivado(false);
      }
      carga = undefined;
      errorModelo = false;
      ctxConocido = null;
      nivelesConocidos = undefined;
      ciclo = undefined;
      resolver(resultado);
    }
    void limpiar();
    return actual.cierre;
  }

  function pedirBloqueo(motivo: string) {
    return intentar(() => {
      texto(motivo);
      const actual = ciclo;
      if (actual && !actual.cierre) {
        if (actual.bloqueo) actual.bloqueo.pedir(motivo);
        else void cerrar(actual, motivo);
      }
      return exito;
    });
  }
  alPedirBloqueo(pedirBloqueo);

  /** Serializa mostrar/ocultar sobre un ciclo para que un cambio de vista no se cruce con una revisión. */
  function enPantalla<T>(actual: Ciclo, hacer: () => Promise<T>): Promise<T> {
    const previo = actual.pantallaOp ?? Promise.resolve();
    const turno = previo.then(hacer, hacer);
    const fin = turno.then(() => {}, () => {});
    actual.pantallaOp = fin;
    void fin.then(() => {
      if (actual.pantallaOp === fin) actual.pantallaOp = undefined;
    });
    return turno;
  }

  /** Vuelve a mirar Moonlight y oscurece o aclara. Sólo con la vista en pantalla; de a una. */
  function revisarCiclo(actual: Ciclo): Promise<void> {
    if (actual.cierre || !actual.visible) return Promise.resolve();
    return actual.revision ??= enPantalla(actual, async () => {
      if (actual.cierre || !actual.visible) return;
      actual.mostrando = true;
      const pantalla = await deps.pantalla.mostrar(leerAjustes(deps.rutaAjustes).pantallaNegra);
      if (actual.cierre || !actual.visible || pantalla === actual.pantalla) return;
      actual.pantalla = pantalla;
      deps.emitir({ tipo: "pantalla", pantalla });
    }).catch(() => {}).finally(() => { actual.revision = undefined; });
  }

  function cargarModelo(actual: Ciclo): ReturnType<Deps["modelo"]> {
    const { local } = leerAjustes(deps.rutaAjustes);
    if (carga?.promesa && carga.local === local) return carga.promesa;
    const esta: NonNullable<typeof carga> = carga = { local, desde: Date.now() };
    // Una carga vieja (otro modelo elegido, o ya bloqueada) no toca el estado ni avisa.
    const vigente = () => carga === esta && !actual.cierre;
    const avisar = (estado: "cargando" | "listo" | "error", desde: number) => {
      try {
        deps.emitir({ tipo: "modelo", estado, desde });
      } catch {
        // Un aviso que no llega no puede frenar la carga.
      }
    };
    errorModelo = false;
    if (!actual.cierre) avisar("cargando", esta.desde);
    return esta.promesa = (async () => {
      let estado: "listo" | "error" = "error";
      try {
        const m = await deps.modelo(local, (unit) => registrarUnitArrancada(actual, unit));
        estado = "listo";
        if (vigente()) {
          ctxConocido = m.ctx;
          nivelesConocidos = m.niveles;
        }
        return m;
      } catch (error) {
        if (vigente()) errorModelo = true;
        throw error;
      } finally {
        if (vigente()) {
          carga = undefined;
          avisar(estado, Date.now());
        }
      }
    })();
  }

  /** La carga al abrir, en segundo plano: si falla, se ve en el estado del modelo y se reintenta al enviar. */
  function precargarModelo(actual: Ciclo): void {
    const cargar = () => void cargarModelo(actual).catch(() => {});
    if (!deps.precargar) return cargar();
    void deps.precargar(leerAjustes(deps.rutaAjustes).local).then((si) => {
      if (si && !actual.cierre) cargar();
    }).catch(() => {});
  }

  function activo() {
    if (!ciclo?.privado || !ciclo.bloqueo || !ciclo.sesion || ciclo.cierre) throw { codigo: "cerrada" };
    ciclo.bloqueo.tocar();
    return { privado: ciclo.privado, sesion: ciclo.sesion, bloqueo: ciclo.bloqueo };
  }

  async function modificar<T>(hacer: () => Promise<T>) {
    if (ciclo || modificando) return fallo("abierta");
    modificando = true;
    try {
      return await hacer();
    } finally {
      modificando = false;
    }
  }

  return {
    pedirBloqueo,
    /** La ventana recuperó el foco: no espera al reloj. */
    revisarPantalla: (): Promise<void> => ciclo?.revisar?.() ?? Promise.resolve(),
    "privado:estado": () => intentar(() => {
      const soporte = partes.disponible();
      return {
        disponible: soporte.ok, falta: soporte.ok ? [] : soporte.falta, existe: partes.existe(deps.sitio),
        abierta: !!ciclo?.sesion, pantalla: ciclo?.pantalla ?? null, bloqueoMin: leerAjustes(deps.rutaAjustes).bloqueoMin,
      };
    }),
    "privado:crear": (frase: unknown) => intentarAsync(async () => {
      validarFrase(frase);
      return modificar(async () => ({ ...exito, ...await partes.crear(deps.sitio, frase) }));
    }),
    "privado:abrir": (frase: unknown) => intentarAsync(async () => {
      validarFrase(frase);
      if (ciclo || modificando) return fallo("abierta");
      const ajustes = leerAjustes(deps.rutaAjustes);
      const actual: Ciclo = { visible: true };
      ciclo = actual;
      actual.apertura = Promise.resolve().then(async () => {
        const sesion = actual.sesion = await partes.abrir(deps.sitio, frase);
        marcarPrivado(true);
        sesion.alCerrar((motivo) => {
          if (motivo === "murio") void cerrar(actual, motivo);
        });
        if (actual.cierre) return null;
        await enPantalla(actual, async () => {
          if (actual.cierre || !actual.visible) return;
          actual.mostrando = true;
          const p = await deps.pantalla.mostrar(leerAjustes(deps.rutaAjustes).pantallaNegra);
          if (actual.cierre || !actual.visible) return;
          actual.pantalla = p;
        });
        if (actual.cierre) return actual.pantalla ?? null;
        actual.privado = partes.crearPrivado({
          boveda: sesion, uid: deps.uid, gid: deps.gid, claude: deps.claude, sistema: deps.sistema, dsh: deps.dsh, consulta: deps.consulta,
          modelo: () => cargarModelo(actual),
          salud: (url) => deps.salud(url),
          emitir: (e) => { if (!actual.cierre) deps.emitir(e); },
          alTurno: (enCurso) => {
            if (enCurso) actual.bloqueo?.turnoEmpieza();
            else actual.bloqueo?.turnoTermina();
          },
        });
        actual.bloqueo = partes.crearBloqueo({
          inactividadMs: ajustes.bloqueoMin * 60_000, topeTurnoMs: TOPE_TURNO_MS,
          bloquear: (motivo) => {
            if (motivo === "tope") {
              try {
                actual.privado?.cortarPorTope(deps.textoCorte ?? TEXTO_CORTE);
              } catch {
                // Contar el porqué no puede impedir el bloqueo.
              }
            }
            void cerrar(actual, motivo);
          },
        });
        actual.revisar = () => revisarCiclo(actual);
        actual.pararRevision = (deps.cada ?? cadaReloj)(() => void actual.revisar?.(), REVISAR_PANTALLA_MS);
        return actual.pantalla ?? null;
      });
      try {
        const pantalla = await actual.apertura;
        actual.apertura = undefined;
        if (!actual.cierre) {
          // Así el primer mensaje no espera la carga.
          precargarModelo(actual);
          return { ...exito, pantalla };
        }
        await actual.cierre;
        return fallo("cerrada");
      } catch (error) {
        actual.apertura = undefined;
        await cerrar(actual);
        return deError(error);
      }
    }),
    "privado:bloquear": () => intentarAsync(async () => ciclo ? cerrar(ciclo, "pedido") : exito),
    "privado:listar": () => intentar(() => {
      const { proyectos, chats, apartado, sinInternet, esperan } = activo().privado.listar();
      return { ...exito, proyectos, chats, ...(apartado ? { apartado } : {}), ...(sinInternet ? { sinInternet } : {}), ...(esperan?.length ? { esperan } : {}) };
    }),
    "privado:crearProyecto": (nombre: unknown) => intentar(() => {
      texto(nombre);
      activo().privado.crearProyecto(nombre);
      return exito;
    }),
    "privado:nuevo": (proyecto: unknown, opciones?: unknown) => intentar(() => {
      texto(proyecto);
      // Sólo se elige el arnés; el valor lo valida el registro (código `arnes`).
      if (opciones !== undefined && (!objeto(opciones) || Object.keys(opciones).some((k) => k !== "arnes"))) return fallo("falta");
      return { ...exito, id: activo().privado.nuevo(proyecto, opciones?.arnes as Arnes | undefined).id };
    }),
    "privado:historial": (id: unknown) => intentar(() => {
      chat(id);
      const { privado } = activo();
      return { ...exito, items: privado.historial(id), pedidos: privado.pedidos(id), consultas: privado.consultas(id) };
    }),
    "privado:consulta-responder": (id: unknown, consulta: unknown, respuesta: unknown) => intentar(() => {
      chat(id);
      texto(consulta);
      if (!objeto(respuesta) || typeof respuesta.ok !== "boolean") return fallo("falta");
      const { ok, texto: enviado, modelo } = respuesta;
      if (ok && (typeof enviado !== "string" || enviado.length > 20_000 || typeof modelo !== "string")) return fallo("falta");
      return activo().privado.responderConsulta(id, consulta, { ok, texto: enviado as string | undefined, modelo: modelo as string | undefined });
    }),
    "privado:consultas": () => intentar(() => ({ ...exito, ...activo().privado.ajustesConsulta() })),
    "privado:consultas-ajustar": (x: unknown) => intentar(() => {
      if (!objeto(x) || ("activa" in x && typeof x.activa !== "boolean") || ("prohibidas" in x && !Array.isArray(x.prohibidas)) || ("internet" in x && typeof x.internet !== "boolean")) return fallo("falta");
      activo().privado.ajustarConsulta({ activa: x.activa as boolean | undefined, prohibidas: x.prohibidas, internet: x.internet as boolean | undefined });
      return exito;
    }),
    "privado:modo": (id: unknown, modo: unknown) => intentar(() => {
      chat(id);
      texto(modo);
      activo().privado.cambiarModo(id, modo);
      return exito;
    }),
    "privado:effort": (id: unknown, effort: unknown) => intentar(() => {
      chat(id);
      texto(effort);
      activo().privado.cambiarEffort(id, effort);
      return exito;
    }),
    "privado:permiso": (id: unknown, pedido: unknown, respuesta: unknown) => intentar(() => {
      chat(id);
      texto(pedido);
      if (!objeto(respuesta) || typeof respuesta.ok !== "boolean") return fallo("falta");
      const { ok, mensaje, respuestas } = respuesta;
      if (mensaje !== undefined && (typeof mensaje !== "string" || mensaje.length > 20_000)) return fallo("falta");
      activo().privado.responder(id, pedido, { ok, mensaje, respuestas });
      return exito;
    }),
    "privado:enviar": (id: unknown, mensaje: unknown) => intentarAsync(async () => {
      chat(id);
      texto(mensaje);
      if (!mensaje.length || mensaje.length > 400_000) return fallo("falta");
      await activo().privado.enviar(id, mensaje);
      return exito;
    }),
    "privado:parar": (id: unknown) => intentar(() => {
      chat(id);
      activo().privado.parar(id);
      return exito;
    }),
    "privado:borrar": (id: unknown) => intentarAsync(async () => {
      chat(id);
      await activo().privado.borrar(id);
      return exito;
    }),
    "privado:renombrar": (id: unknown, titulo: unknown) => intentar(() => {
      chat(id);
      texto(titulo);
      return { ...exito, titulo: activo().privado.renombrar(id, titulo) };
    }),
    "privado:adjuntar": (id: unknown, nombre: unknown, datos: unknown) => intentarAsync(async () => {
      chat(id);
      texto(nombre);
      if (!nombre.length || !isUint8Array(datos) || datos.byteLength > 50 * 1024 * 1024) return fallo("falta");
      const guardado = adjuntar(activo().sesion.raiz, id, nombre, datos);
      adjuntosEnCurso.add(guardado);
      try {
        return { ...exito, ruta: await guardado };
      } finally {
        adjuntosEnCurso.delete(guardado);
      }
    }),
    "privado:transcribir": (datos: unknown) => intentarAsync(async () => {
      if (!isUint8Array(datos)) return fallo("falta");
      const { bloqueo } = activo();
      // Mientras Handy transcribe no corre el bloqueo por inactividad: puede tardar más que el minuto mínimo de Ajustes.
      bloqueo.turnoEmpieza();
      try {
        return { ...exito, texto: await deps.transcribir(datos) };
      } finally {
        bloqueo.turnoTermina();
      }
    }),
    "privado:tocar": () => intentar(() => {
      if (!ciclo?.cierre) ciclo?.bloqueo?.tocar();
      return exito;
    }),
    "privado:vista": (visible: unknown, seleccion?: unknown) => intentarAsync(async () => {
      if (typeof visible !== "boolean" || (seleccion !== undefined && typeof seleccion !== "boolean")) return fallo("falta");
      const actual = ciclo;
      if (!visible) {
        try {
          if (actual && !actual.cierre) {
            actual.visible = false;
            await enPantalla(actual, async () => {
              if (actual.visible || actual.cierre || !actual.mostrando) return;
              await deps.pantalla.ocultar();
              actual.mostrando = false;
              actual.pantalla = null;
            });
          }
        } finally {
          if (seleccion) deps.limpiarSeleccion?.();
        }
        return { ...exito, pantalla: null };
      }
      if (!actual || actual.cierre) return { ...exito, pantalla: null };
      actual.visible = true;
      if (actual.apertura) await actual.apertura.catch(() => {});
      if (actual.cierre || !actual.visible) return { ...exito, pantalla: null };
      const pantalla = await enPantalla(actual, async () => {
        if (actual.cierre || !actual.visible) return null;
        actual.mostrando = true;
        const p = await deps.pantalla.mostrar(leerAjustes(deps.rutaAjustes).pantallaNegra);
        if (actual.cierre || !actual.visible) return null;
        actual.pantalla = p;
        return p;
      });
      return { ...exito, pantalla };
    }),
    "privado:ajustes": () => leerAjustes(deps.rutaAjustes),
    "privado:ajustar": (x: unknown) => intentarAsync(async () => {
      if (!objeto(x)
        || ("bloqueoMin" in x && typeof x.bloqueoMin !== "number")
        || ("pantallaNegra" in x && typeof x.pantallaNegra !== "boolean")
        || ("local" in x && x.local !== null && typeof x.local !== "string")) return fallo("falta");
      // Un parcial (sólo `bloqueoMin`, p. ej.) cambia esa clave y deja lo guardado en lo demás.
      const nuevo = normalizarAjustes({ ...leerAjustes(deps.rutaAjustes), ...x }, true);
      await guardarAjustes(deps.rutaAjustes, nuevo);
      if ("local" in x) {
        errorModelo = false;
        ctxConocido = null;
        nivelesConocidos = undefined;
        if (ciclo && !ciclo.cierre) deps.emitir({ tipo: "modelo" });
      }
      return exito;
    }),
    "privado:modelo-info": (chatId?: unknown) => intentarAsync(async () => {
      const local = leerAjustes(deps.rutaAjustes).local;
      let usados: number | null = null;
      if (ciclo?.privado && !ciclo.cierre && typeof chatId === "string" && chatId.length === 36
        && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(chatId)) {
        try {
          const p = ciclo.privado as Privado & { usados?: (id: string) => number | null };
          usados = typeof p.usados === "function" ? p.usados(chatId) : usadosDeHistorial(p.historial(chatId));
        } catch {
          usados = null;
        }
      }
      const desde = carga?.desde;
      if (deps.modeloInfo) {
        const info = await deps.modeloInfo({ local, cargando: !!carga, error: errorModelo, ctxConocido, usados, ...(nivelesConocidos ? { nivelesConocidos } : {}) });
        return desde !== undefined && info.estado === "cargando" ? { ...info, desde } : info;
      }
      return {
        opciones: [],
        elegido: local,
        nombre: null,
        estado: carga ? "cargando" as const : errorModelo ? "error" as const : "apagado" as const,
        ...(desde !== undefined ? { desde } : {}),
        ctx: ctxConocido,
        usados,
      };
    }),
    "privado:cambiarFrase": (vieja: unknown, nueva: unknown) => intentarAsync(async () => {
      validarFrase(vieja);
      validarFrase(nueva);
      return modificar(async () => {
        await partes.cambiarFrase(deps.sitio, vieja, nueva);
        return exito;
      });
    }),
  };
}
