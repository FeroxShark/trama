// Datos falsos con la forma exacta del contrato, para el bench y las capturas
// (y `HILOS_FIXTURES=1`). Todo inventado: proyectos, ids, tareas y ramas.
// Los tiempos son relativos al momento de carga para que la barra siempre se
// vea "viva" (un caché a 47 min, otro por vencer, uno trabajando hace 38 s).
import type { RenglonChat } from "../../electron/registro-contrato.ts";
import { BYTES_Q8_0, estimar, kvBytesPorToken, OPCIONES_DEFECTO, type Opciones } from "../../electron/locales-calc";
import type { EstadoLocales, LocalInfo } from "../../electron/locales";
import type { EstadoVram, ResultadoLiberar } from "../../electron/vram";
import { MODO } from "../modo";
import type { EsperaLider, HaceLider, Herramienta, Hilo, Lider, Mensaje, RespuestaHilo, RespuestaHilos, RespuestaLideres, Uso } from "./contrato";

const AHORA = Math.floor(Date.now() / 1000);
const MIN = 60;
const HORA = 3600;
const DIA = 86400;
// Margen para que "47m" no cambie a "46m" a los pocos segundos de abrir.
const COLCHON = 40;

type Parcial = Pick<Hilo, "id" | "proyecto" | "tarea" | "estado" | "inicio"> & Partial<Hilo>;

// Los líderes (sesiones de Claude Code del usuario) y uno que ya cerró: sus workers quedan "sin líder".
const A3 = { id: "s-fix-a3", nombre: "ana-a3" };
const C7 = { id: "s-fix-c7", nombre: "ana-c7" };
const E9 = { id: "s-fix-e9", nombre: "cauce-e9" };
const B5 = { id: "s-fix-b5", nombre: "ana-b5" };
const MUERTO = { id: "s-fix-muerto", nombre: "ana-d2" };
const deLider = (l: { id: string; nombre: string }) => ({ jefe: l.nombre, jefe_id: l.id });

export const hilo = (p: Parcial): Hilo => ({
  modelo: "claude-opus-5-5",
  effort: "medium",
  origen: "jefe",
  jefe: null,
  jefe_id: null,
  sigue_de: null,
  en_cola: false,
  duracion_s: null,
  puesto: null,
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: null,
  archivado: false,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  ...p,
});

const cache = (ttl: number, restan: number, frio: Hilo["cache_frio"] = null) => ({
  cache_ttl_s: ttl,
  cache_vence: AHORA + restan + COLCHON,
  cache_frio: frio,
});

/** Las capturas `arrancando` y `frenado`: lo que dice `eventos.jsonl` antes de que la lista lo traiga (src/datos/fuente.ts). */
export const ARRANCANDO = { id: "20261013-120000-70001", proyecto: "atlas" };
/** El worker de atlas que "frena" la captura `frenado`: trabaja bajo ana-c7 (el de los índices). */
export const FRENADO = { id: "20261003-103620-49377", proyecto: "atlas" };

/** El brief largo de la variante `ramas-brief` (captura `ramas`): la rama de YAML con los rótulos de un brief; su título es el objetivo y el pedido entero va al desplegar. */
const PEDIDO_LARGO = [
  "Seguí AGENTS.md (Linux y Windows juntos, i18n es+en). Usá ui-ux-pro-max.",
  "Contexto: la config vieja se sigue leyendo un release más, para no romper a nadie.",
  "Objetivo: Migrar la config de YAML a TOML y avisar a quien todavía tenga YAML.",
  "Archivos: electron/config.ts, electron/config-migrar.ts.",
  "Listo cuando: los tests de config pasan con YAML y con TOML.",
].join("\n");

export const HILOS: RespuestaHilos = {
  version: 1,
  hilos: [
    // atlas
    hilo({
      id: "20261003-101412-48213",
      ...deLider(A3),
      proyecto: "atlas",
      tarea: "Paginado en el listado de envíos",
      estado: "listo",
      inicio: AHORA - 26 * MIN,
      duracion_s: 13 * MIN,
      puesto: "aca",
      rama: "pa/atlas/20261003-101412-48213",
      commits: 3,
      resultado: "Paginado por cursor en el listado y en la API. Tests verdes.",
      ...cache(HORA, 47 * MIN),
    }),
    hilo({
      id: "20261003-094533-47102",
      origen: "app",
      proyecto: "atlas",
      tarea: MODO.variante === "ramas-brief" ? PEDIDO_LARGO : "Migrar la config de YAML a TOML",
      estado: "decision",
      inicio: AHORA - 71 * MIN,
      duracion_s: 19 * MIN,
      puesto: "1",
      rama: "pa/atlas/20261003-094533-47102",
      commits: 1,
      decision:
        "Hasta cuándo se sigue leyendo el YAML, prefiero que lo elijas vos:\n1. Un release más con las dos: nadie se entera, pero queda código para borrar después.\n2. Cortar ya: más simple, y el que tenga YAML ve un error claro con el comando para convertir.",
      resultado: "Migración hecha; falta definir compatibilidad hacia atrás.",
      ...cache(HORA, 8 * MIN),
    }),
    hilo({
      id: "20261003-103620-49377",
      ...deLider(C7),
      proyecto: "atlas",
      tarea: "Auditar los índices de la tabla de rutas",
      estado: "trabajando",
      modelo: "claude-sonnet-5-5",
      effort: "max",
      inicio: AHORA - 4 * MIN - 12,
      puesto: "2",
      espera_s: 186,
      ...cache(HORA, 58 * MIN),
    }),
    hilo({
      id: "20261001-162208-31045",
      ...deLider(A3),
      proyecto: "atlas",
      tarea: "Reintentos con backoff en el cliente HTTP",
      estado: "integrado",
      inicio: AHORA - 2 * DIA - 3 * HORA,
      duracion_s: 22 * MIN,
      rama: "pa/atlas/20261001-162208-31045",
      commits: 4,
      resultado: "Integrado con tests.",
    }),
    // B25: integrada, y después los tests de main dieron rojo (fixtures-paneles.ts, SALUD).
    hilo({
      id: "20261002-141530-52210",
      ...deLider(A3),
      proyecto: "atlas",
      tarea: "Migrar el parser de fechas a Temporal",
      estado: "integrado",
      inicio: AHORA - 1 * DIA - 5 * HORA,
      duracion_s: 31 * MIN,
      rama: "pa/atlas/20261002-141530-52210",
      commits: 6,
      resultado: "Integrado con tests.",
    }),
    // Terminados de un líder vivo: no ocupan la barra, van en su "+N" (B15).
    hilo({
      id: "20261003-092240-45930",
      ...deLider(A3),
      proyecto: "atlas",
      tarea: "Buscar dónde se arma la firma de los webhooks",
      estado: "entregado",
      modelo: "claude-sonnet-5-5",
      inicio: AHORA - 93 * MIN,
      duracion_s: 4 * MIN,
      leer: true,
      resultado: "La firma se arma en un solo lugar; el secreto sale de la config.",
    }),
    hilo({
      id: "20261003-085107-44518",
      ...deLider(A3),
      proyecto: "atlas",
      tarea: "Tests del parser de direcciones",
      estado: "decision",
      inicio: AHORA - 2 * HORA - 5 * MIN,
      duracion_s: 16 * MIN,
      puesto: "1",
      rama: "pa/atlas/20261003-085107-44518",
      commits: 2,
      decision: "Dos casos de direcciones sin número fallan: ¿los marco como pendientes o cambio el parser?",
      resultado: "14 tests nuevos; dos casos raros quedan en duda.",
    }),
    hilo({
      id: "20261003-103905-49650",
      ...deLider(C7),
      proyecto: "atlas",
      tarea: "Medir el plan de las consultas lentas",
      estado: "trabajando",
      modelo: "claude-haiku-5-5",
      inicio: AHORA - 95,
      puesto: "3",
      ...cache(HORA, 59 * MIN),
    }),

    hilo({
      id: "20261003-075012-43307",
      proyecto: "atlas",
      tarea: "Revisar los permisos del bucket de adjuntos",
      estado: "entregado",
      modelo: "claude-sonnet-5-5",
      effort: "high",
      inicio: AHORA - 2 * HORA - 40 * MIN,
      duracion_s: 9 * MIN,
      resultado: "Los permisos están bien; sólo sobra una regla vieja de lectura pública.",
      ...deLider(C7),
    }),
    // brote
    hilo({
      id: "20261003-104001-49820",
      proyecto: "brote",
      tarea: "Exportar el calendario de riego a ICS",
      estado: "trabajando",
      modelo: "gemini-4-hydrogen-high",
      effort: "",
      origen: "app",
      inicio: AHORA - 38,
      puesto: "aca",
      rama: "pa/brote/20261003-104001-49820",
      ...cache(HORA, 59 * MIN),
    }),
    hilo({
      id: "20261003-094810-47377",
      ...deLider(MUERTO),
      proyecto: "brote",
      tarea: "Tests del importador de sensores",
      estado: "colgado",
      inicio: AHORA - 52 * MIN,
      // Hasta acá avanzó: de ahí sale el "sin avance hace 22 m".
      duracion_s: 30 * MIN,
      puesto: "1",
      rama: "pa/brote/20261003-094810-47377",
      commits: 2,
      ...cache(HORA, 21 * MIN),
    }),
    hilo({
      id: "20261003-073055-42190",
      ...deLider(MUERTO),
      proyecto: "brote",
      tarea: "Resumir cómo se calcula el punto de rocío",
      estado: "entregado",
      modelo: "claude-sonnet-5-5",
      effort: "high",
      inicio: AHORA - 3 * HORA - 9 * MIN,
      duracion_s: 6 * MIN,
      resultado: "Fórmula de Magnus en `clima/rocio.py`; dos constantes sin fuente.",
      ...cache(HORA, -2 * HORA, "vencido"),
    }),
    hilo({
      id: "20260929-183340-20714",
      ...deLider(MUERTO),
      proyecto: "brote",
      tarea: "Gráfico de humedad con canvas propio",
      estado: "descartado",
      modelo: "claude-fable-5-1",
      effort: "high",
      inicio: AHORA - 4 * DIA - HORA,
      duracion_s: 31 * MIN,
      commits: 6,
    }),

    // cauce
    hilo({
      id: "20261003-100247-47951",
      origen: "app",
      proyecto: "cauce",
      tarea: "Rediseñar la pantalla de conciliación",
      estado: "decision",
      modelo: "claude-fable-5-1",
      effort: "high",
      inicio: AHORA - 44 * MIN,
      duracion_s: 27 * MIN,
      puesto: "2",
      rama: "pa/cauce/20261003-100247-47951",
      commits: 5,
      decision: "Dos variantes de la tabla: densa o con tarjetas. ¿Cuál queda?",
      ...cache(5 * MIN, 3 * MIN),
    }),
    hilo({
      id: "20261003-091530-45508",
      ...deLider(E9),
      proyecto: "cauce",
      tarea: "Redondeo bancario en los totales",
      estado: "listo",
      inicio: AHORA - 96 * MIN,
      duracion_s: 11 * MIN,
      puesto: "aca",
      rama: "pa/cauce/20261003-091530-45508",
      commits: 2,
      resultado: "Redondeo half-even en `totales.rs`, con casos borde.",
      ...cache(HORA, 31 * MIN, "modelo"),
    }),
    hilo({
      id: "20261003-084419-44012",
      ...deLider(E9),
      proyecto: "cauce",
      tarea: "Encontrar el movimiento duplicado de marzo",
      estado: "murio",
      modelo: "claude-sonnet-5-5",
      effort: "xhigh",
      inicio: AHORA - 2 * HORA - 5 * MIN,
      duracion_s: 3 * MIN,
      puesto: "1",
      rama: "pa/cauce/20261003-084419-44012",
    }),
    hilo({
      id: "20260928-112751-15233",
      ...deLider(E9),
      proyecto: "cauce",
      tarea: "Cache de cotizaciones en disco",
      estado: "revertido",
      inicio: AHORA - 5 * DIA - 2 * HORA,
      duracion_s: 17 * MIN,
      commits: 3,
    }),

    // duna
    hilo({
      id: "20261002-090116-36640",
      ...deLider(MUERTO),
      proyecto: "duna",
      tarea: "Limpiar warnings del generador de mapas",
      estado: "entregado",
      inicio: AHORA - DIA - 2 * HORA,
      duracion_s: 14 * MIN,
      puesto: "aca",
      rama: "pa/duna/20261002-090116-36640",
      commits: 4,
      resultado: "Cero warnings; dos `allow` documentados.",
    }),
    hilo({
      id: "20261003-095902-47733",
      ...deLider(MUERTO),
      proyecto: "duna",
      tarea: "Renombrar el módulo de colas",
      estado: "listo",
      modelo: "claude-haiku-5-5",
      inicio: AHORA - 55 * MIN,
      duracion_s: 4 * MIN,
      puesto: "2",
      rama: "pa/duna/20261003-095902-47733",
      commits: 1,
      resultado: "Renombrado `colas` → `turnos` en 14 archivos.",
      ...cache(HORA, 12 * MIN, "otro_dir"),
    }),
    hilo({
      id: "20260927-151003-11872",
      proyecto: "duna",
      tarea: "Comparar tres librerías de ruido Perlin",
      estado: "archivado",
      modelo: "claude-sonnet-5-5",
      effort: "high",
      inicio: AHORA - 6 * DIA,
      duracion_s: 9 * MIN,
      archivado: true,
      resultado: "Tabla comparativa en el informe.",
    }),

    // eco
    hilo({
      id: "20261003-023114-39006",
      proyecto: "eco",
      tarea: "Medir el arranque en frío del lector",
      estado: "entregado",
      modelo: "modelo-local-ejemplo",
      effort: "high",
      origen: "nightloop",
      inicio: AHORA - 8 * HORA - 10 * MIN,
      duracion_s: 2 * HORA,
      rama: "nightloop/medir-arranque-en-frio",
      commits: 2,
      resultado: "Arranque 410 ms → 290 ms sacando un import perezoso.",
    }),
    // Captura `mision` con fotos: el chat tocó dos proyectos, y su Tablero muestra las preguntas de todos.
    ...(MODO.captura === "mision" && MODO.variante?.startsWith("foto")
      ? [hilo({ id: "20261003-070012-43300", ...deLider(C7), proyecto: "cauce", tarea: "Páginas de muestra", estado: "integrado", inicio: AHORA - 5 * HORA, duracion_s: 9 * MIN, resultado: "Páginas armadas." })]
      : []),
    // Las capturas con HILOS_VARIANTE=falta-info (`normal`, `worker-vista`): un worker de ana-a3 que frenó porque le falta información.
    ...(MODO.captura === "lider-tablero-dejado"
      ? [
          hilo({
            id: "8",
            origen: "app",
            proyecto: "atlas",
            tarea: "migración del índice",
            estado: "listo",
            inicio: AHORA - 18 * MIN,
            duracion_s: 6 * MIN,
            rama: "pa/atlas/8",
            commits: 2,
            resultado: "Índice migrado; tests verdes.",
          }),
        ]
      : []),
    ...(MODO.variante === "falta-info"
      ? [
          hilo({
            id: "20261003-110000-49900",
            ...deLider(A3),
            proyecto: "atlas",
            tarea: "Sincronizar envíos con el proveedor de rutas",
            estado: "falta-info",
            inicio: AHORA - 12 * MIN,
            duracion_s: 5 * MIN,
            puesto: "3",
            rama: "pa/atlas/20261003-110000-49900",
            commits: 1,
            resultado: "RESULTADO: Frené antes de integrar.\nFALTA: la URL del sandbox del proveedor y un token de prueba.",
          }),
        ]
      : []),
  ],
};

/**
 * Las sesiones de Claude Code vivas. El proyecto lo pone el main por el cwd y
 * la barra lo corrige por su primer worker; sin workers, "general".
 */
export const LIDERES: RespuestaLideres = {
  version: 1,
  lideres: [
    {
      ...A3,
      proyecto: "atlas",
      titulo: "Opus 5.5",
      actividad: AHORA - 3 * MIN - 20,
      creado: AHORA - 5 * HORA,
      cache_ttl_s: HORA,
      cache_vence: AHORA + 43 * MIN + COLCHON,
      origen: "terminal",
      pid: 4101,
      vivo: true,
      ocupado: false,
      modelo: "claude-opus-5-5",
      effort: null,
    },
    {
      ...C7,
      proyecto: "general",
      titulo: "Opus 5.5",
      actividad: AHORA - 12 * MIN,
      creado: AHORA - 2 * HORA,
      cache_ttl_s: HORA,
      cache_vence: AHORA + 8 * MIN + COLCHON,
      origen: "app",
      pid: 4102,
      vivo: true,
      ocupado: false,
      modelo: "claude-opus-5-5",
      effort: "high",
      cwd: "/home/ana/atlas",
    },
    {
      ...E9,
      proyecto: "cauce",
      titulo: "Sonnet 5.5",
      actividad: AHORA - 25 * MIN,
      creado: AHORA - 3 * HORA,
      cache_ttl_s: HORA,
      cache_vence: AHORA + 21 * MIN + COLCHON,
      origen: "terminal",
      pid: 4103,
      vivo: true,
      ocupado: true,
      modelo: "claude-sonnet-5-5",
      effort: null,
    },
    {
      ...B5,
      proyecto: "general",
      titulo: "Opus 5.5",
      actividad: AHORA - DIA - 3 * HORA,
      creado: AHORA - 2 * DIA,
      cache_ttl_s: HORA,
      cache_vence: AHORA - DIA,
      origen: "app",
      pid: null,
      vivo: false,
      ocupado: false,
      modelo: "claude-opus-5-5",
      effort: "high",
    },
  ],
};

/**
 * La captura `activas`: nueve líderes en tres proyectos con calor mezclado (te necesita, responde, workers vivos, caché
 * caliente y "Uncached"). atlas es todo frío: aunque es el primero por nombre, queda debajo de brote y cauce.
 */
export const deActivas = (id: string, nombre: string, proyecto: string, p: Partial<Lider>): Lider => ({
  id: `s-act-${id}`,
  nombre,
  proyecto,
  titulo: "Opus 5.5",
  actividad: AHORA - 20 * MIN,
  creado: AHORA - 5 * HORA + id.charCodeAt(0),
  cache_ttl_s: HORA,
  cache_vence: AHORA - 5 * MIN,
  origen: "terminal",
  pid: 4300,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
  inferido: proyecto,
  ...p,
});
export const LIDERES_ACTIVAS: Lider[] = [
  deActivas("a1", "migrar-envios", "atlas", { actividad: AHORA - 3 * HORA }),
  deActivas("a2", "docs-api", "atlas", { actividad: AHORA - 5 * HORA }),
  deActivas("a3", "indices-stock", "atlas", { actividad: AHORA - 90 * MIN }),
  deActivas("b1", "permiso-deploy", "brote", { actividad: AHORA - 4 * MIN, cache_vence: AHORA + 52 * MIN + COLCHON, pide: true, espera: { motivo: "pide", desde: 3 } }),
  deActivas("b2", "limpiar-colas", "brote", { actividad: AHORA - 11 * MIN, cache_vence: AHORA + 59 * MIN + COLCHON }),
  deActivas("b3", "refactor-config", "brote", { actividad: AHORA - 2 * HORA }),
  deActivas("c1", "reintentos-pagos", "cauce", { actividad: AHORA - 20, cache_vence: AHORA + 59 * MIN + COLCHON, ocupado: true, origen: "app" }),
  deActivas("c2", "tests-webhook", "cauce", { actividad: AHORA - 35 * MIN }),
  deActivas("c3", "revisar-cola", "cauce", { actividad: AHORA - 14 * MIN, cache_vence: AHORA + 12 * MIN + COLCHON }),
  deActivas("c4", "notas-release", "cauce", { actividad: AHORA - 6 * HORA }),
];
/** Los workers de `LIDERES_ACTIVAS`: c2 está frío pero tiene dos en marcha (por eso es de Activas), y uno ya terminó. */
export const HILOS_ACTIVAS: RespuestaHilos = {
  version: 1,
  hilos: [
    hilo({ id: "20261015-100101-71001", jefe: "tests-webhook", jefe_id: "s-act-c2", proyecto: "cauce", tarea: "Tests del webhook de pagos", estado: "trabajando", inicio: AHORA - 7 * MIN, puesto: "1", ...cache(HORA, 50 * MIN) }),
    hilo({ id: "20261015-100202-71002", jefe: "tests-webhook", jefe_id: "s-act-c2", proyecto: "cauce", tarea: "Mock del proveedor de cobros", estado: "trabajando", inicio: AHORA - 4 * MIN, puesto: "2", ...cache(HORA, 54 * MIN) }),
    hilo({ id: "20261015-090303-71003", jefe: "migrar-envios", jefe_id: "s-act-a1", proyecto: "atlas", tarea: "Migración de envíos a la tabla nueva", estado: "listo", inicio: AHORA - 3 * HORA, duracion_s: 12 * MIN, rama: "migrar-envios", commits: 2 }),
  ],
};

/**
 * La captura `atencion` (rediseño 0.4): un líder con workers corriendo y uno que falló, otro con workers que terminaron, y un líder que
 * pide un permiso (espera tu respuesta). La decisión de un worker sólo se pide si no lo lanzó un líder: va uno de la app.
 */
export const LIDERES_ATENCION: Lider[] = [
  deActivas("t1", "checkout-tienda", "cauce", { actividad: AHORA - 20, cache_vence: AHORA + 58 * MIN + COLCHON, ocupado: true, origen: "app" }),
  deActivas("t2", "api-pagos", "cauce", { actividad: AHORA - 2 * MIN, cache_vence: AHORA + 57 * MIN + COLCHON }),
  deActivas("t3", "panel-metricas", "cauce", { actividad: AHORA - 4 * MIN, cache_vence: AHORA + 55 * MIN + COLCHON, pide: true, espera: { motivo: "pide", desde: 3 } }),
];
const deT = (id: string) => ({ jefe: id === "t1" ? "checkout-tienda" : "api-pagos", jefe_id: `s-act-${id}`, proyecto: "cauce" });
export const HILOS_ATENCION: RespuestaHilos = {
  version: 1,
  hilos: [
    hilo({ id: "20261101-100101-81001", ...deT("t1"), tarea: "Refactor del carrito", estado: "trabajando", inicio: AHORA - 9 * MIN, puesto: "1", ...cache(HORA, 50 * MIN) }),
    hilo({ id: "20261101-100202-81002", ...deT("t1"), tarea: "Tests de envío", estado: "listo", inicio: AHORA - 40 * MIN, duracion_s: 11 * MIN, rama: "pa/cauce/20261101-100202-81002", commits: 2, resultado: "Tests de envío verdes." }),
    hilo({ id: "20261101-100303-81003", ...deT("t1"), tarea: "Migración 0012", estado: "murio", inicio: AHORA - 25 * MIN, duracion_s: 6 * MIN, murio_en: AHORA - 19 * MIN, resultado: "El número 0012 ya lo usó otra rama." }),
    hilo({ id: "20261101-100404-81004", ...deT("t2"), tarea: "Endpoint de reembolsos", estado: "trabajando", inicio: AHORA - 5 * MIN, puesto: "2", ...cache(HORA, 54 * MIN) }),
    hilo({ id: "20261101-100505-81005", ...deT("t2"), tarea: "Cliente del proveedor de cobros", estado: "trabajando", modelo: "claude-sonnet-5-5", inicio: AHORA - 3 * MIN, puesto: "3", ...cache(HORA, 56 * MIN) }),
    // Lanzado desde la app, sin líder: la decisión es del usuario.
    hilo({
      id: "20261101-100606-81006",
      origen: "app",
      proyecto: "cauce",
      tarea: "Texto del botón de pago",
      estado: "decision",
      inicio: AHORA - 30 * MIN,
      duracion_s: 12 * MIN,
      puesto: "4",
      rama: "pa/cauce/20261101-100606-81006",
      commits: 1,
      decision: "Cómo se llama el botón final:\n1. Pagar ahora\n2. Confirmar compra",
      resultado: "Falta elegir el texto del botón.",
      ...cache(HORA, 20 * MIN),
    }),
  ],
};

/**
 * La captura `calientes` (el bloque «Calientes» y la lista de abajo): un líder y un chat suelto que te necesitan, dos que corren (uno con dos
 * workers), un worker suelto de Gemini corriendo (sin dato de caché: sin calor), tres tibios con 52, 18 y 3 minutos, uno reciente (Codex, sin
 * caché) y cinco fríos debajo para ver cuánto asoma la lista. Nombres inventados. `CALIENTES_ABIERTO` es el chat abierto de la captura (un tibio)
 * y, con `HILOS_VARIANTE=abierto-anteriores`, `CALIENTES_ABIERTO_ANTERIORES` (uno frío, en «Anteriores»). `HILOS_VARIANTE=letras`: sin logos, con
 * las dos letras en el círculo.
 */
const deB = (id: string) => ({ jefe: `nombre-${id}`, jefe_id: `s-act-${id}` });
/** `HILOS_VARIANTE=estados`: los datos de `LIDERES_ESTADOS`. */
export const ESTADOS = MODO.variante?.includes("estados") === true;
/** `HILOS_VARIANTE=estados-fijados`: cuatro chats fijados arriba (corriendo, quieto hace días, te necesita y terminado). */
export const CON_FIJADOS = ESTADOS && MODO.variante?.includes("fijados") === true;
export const FIJADOS_MUESTRA = CON_FIJADOS ? ["s-act-e4", "s-act-e12", "s-act-e1", "s-act-e3"] : [];
export const CALIENTES_ABIERTO = CON_FIJADOS ? "s-act-e1" : ESTADOS ? "s-act-e4" : "s-act-q4";
export const CALIENTES_ABIERTO_ANTERIORES = "s-act-f2";
export const LIDERES_CALIENTES: Lider[] = [
  deActivas("q1", "revisar-cobros", "atlas", { actividad: AHORA - 9 * MIN, cache_vence: AHORA + 47 * MIN + COLCHON, pide: true, espera: { motivo: "pide", desde: (AHORA - 14 * MIN) * 1000 }, effort: "high" }),
  deActivas("q2", "migrar-envios", "atlas", { actividad: AHORA - 30, cache_vence: AHORA + 33 * MIN + COLCHON, ocupado: true, effort: "high" }),
  deActivas("q3", "panel-metricas", "brote", { actividad: AHORA - 20, cache_vence: AHORA + 41 * MIN + COLCHON, ocupado: true, modelo: "claude-sonnet-5-5" }),
  deActivas("q4", "docs-api", "cauce", { actividad: AHORA - 8 * MIN, cache_vence: AHORA + 52 * MIN + COLCHON, modelo: "claude-fable-5-2", effort: "high" }),
  deActivas("q5", "reintentos-pagos", "cauce", { actividad: AHORA - 42 * MIN, cache_vence: AHORA + 18 * MIN + COLCHON, modelo: "claude-sonnet-5-5" }),
  deActivas("q6", "tests-webhook", "brote", { actividad: AHORA - 57 * MIN, cache_vence: AHORA + 3 * MIN + COLCHON }),
  deActivas("q7", "limpiar-colas", "atlas", { actividad: AHORA - 4 * MIN, cache_vence: null, modelo: "codex:gpt-6.2-sol", effort: "high" }),
  deActivas("f1", "calendario-riego", "brote", { actividad: AHORA - 3 * HORA }),
  deActivas("f2", "indices-stock", "atlas", { actividad: AHORA - 90 * MIN }),
  deActivas("f3", "refactor-config", "brote", { actividad: AHORA - 5 * HORA }),
  deActivas("f4", "permiso-deploy", "cauce", { actividad: AHORA - 2 * HORA }),
  deActivas("f5", "arranque-frio", "atlas", { actividad: AHORA - 7 * HORA }),
];
export const HILOS_CALIENTES: RespuestaHilos = {
  version: 1,
  hilos: [
    hilo({ id: "20261219-100101-92001", ...deB("q2"), jefe: "migrar-envios", proyecto: "atlas", tarea: "Mover los envíos al esquema nuevo", estado: "trabajando", inicio: AHORA - 6 * MIN, puesto: "1", ...cache(HORA, 33 * MIN) }),
    hilo({ id: "20261219-100202-92002", ...deB("q2"), jefe: "migrar-envios", proyecto: "atlas", tarea: "Probar la migración con datos reales", estado: "trabajando", inicio: AHORA - 2 * MIN, puesto: "2", ...cache(HORA, 33 * MIN) }),
    // Sin líder: lo lanzó el usuario desde la app y espera su decisión.
    hilo({ id: "20261219-100303-92003", origen: "app", proyecto: "cauce", tarea: "Texto del botón de pago", estado: "decision", inicio: AHORA - 22 * MIN, duracion_s: 9 * MIN, puesto: "3", rama: "pa/cauce/20261219-100303-92003", commits: 1, decision: "Cómo se llama el botón final:\n1. Pagar ahora\n2. Confirmar compra", resultado: "Falta elegir el texto del botón.", ...cache(HORA, 38 * MIN) }),
    // Sin líder y de un motor sin dato de caché: corre, y no lleva calor.
    hilo({ id: "20261219-100404-92004", origen: "app", proyecto: "brote", tarea: "Medir el brillo con udevadm en el panel", estado: "trabajando", modelo: "gemini-4-hydrogen-high", effort: "medium", inicio: AHORA - 40, puesto: "4" }),
  ],
};

/**
 * `calientes` y `lista-celular` con `HILOS_VARIANTE=estados`: los seis estados de un chat a la vista, con títulos del largo de los de verdad.
 * En orden: uno que preguntó en su mensaje, uno cortado, uno que terminó, dos que corren (uno por su worker, con el turno terminado), uno que
 * sigue solo a una hora y otro por una tarea de fondo, un tibio y un reciente. En «Demás proyectos», una pregunta ya vista y sin contestar,
 * plegada. Todo inventado.
 */
const quieto = (motivo: EsperaLider["motivo"], min: number, p: Partial<Lider> = {}): Partial<Lider> => ({ origen: "app", effort: "high", actividad: AHORA - min * MIN, cache_vence: AHORA + (60 - min) * MIN + COLCHON, espera: { motivo, desde: (AHORA - min * MIN) * 1000 }, ...p });
/** La próxima vez que sean las `h:m`. */
const alas = (h: number, m: number) => {
  const hoy = new Date().setHours(h, m, 0, 0);
  return hoy > Date.now() ? hoy : hoy + 24 * HORA * 1000;
};
export const LIDERES_ESTADOS: Lider[] = [
  deActivas("e1", "Elegir el nombre de la feria de plantas", "vivero", quieto("pregunta", 21, { modelo: "claude-sonnet-5-5" })),
  deActivas("e2", "Pasar los precios viejos a la planilla", "vivero", quieto("corto", 14)),
  deActivas("e3", "Fotos nuevas para la carta de otoño", "vivero", quieto("listo", 33)),
  deActivas("e4", "Buscador por ingrediente", "recetas", { origen: "app", effort: "high", actividad: AHORA - 40, cache_vence: AHORA + 58 * MIN + COLCHON, ocupado: true }),
  deActivas("e5", "Revisar los precios cada noche", "recetas", { origen: "app", effort: "high", actividad: AHORA - 25 * MIN, cache_vence: AHORA + 34 * MIN + COLCHON, sigueSolo: { que: "hora", cuando: alas(23, 52) } }),
  deActivas("e6", "Presupuesto de la mudanza", "recetas", { origen: "app", effort: "high", actividad: AHORA - 18 * MIN, cache_vence: AHORA + 41 * MIN + COLCHON, modelo: "claude-fable-5-2" }),
  deActivas("e7", "Mapa de las paradas del colectivo", "taller", quieto("listo", 4)),
  deActivas("e8", "Copiar las fotos de 2025", "taller", { origen: "app", effort: "high", actividad: AHORA - 12 * MIN, cache_vence: AHORA + 47 * MIN + COLCHON, sigueSolo: { que: "fondo" } }),
  deActivas("e9", "Clases de guitarra", "taller", { modelo: "codex:gpt-6.2-sol", actividad: AHORA - 7 * MIN, cache_vence: null }),
  deActivas("e10", "Carteles de la feria", "apuntes", { origen: "app", actividad: AHORA - 3 * HORA }),
  deActivas("e11", "Ordenar los libros por autor", "libros", { origen: "app", actividad: AHORA - 5 * HORA, pide: true }),
  ...(CON_FIJADOS ? [deActivas("e12", "Lecturas para el club de los jueves", "libros", { origen: "app", actividad: AHORA - 3 * DIA })] : []),
  // Chats fríos de proyectos calientes: quedan detrás de «N más» en el título de su caja.
  ...(CON_FIJADOS ? [deActivas("e13", "Comparar macetas", "vivero", { origen: "app", actividad: AHORA - 2 * DIA, cache_vence: null }),
    deActivas("e14", "Lista de riego", "vivero", { origen: "app", actividad: AHORA - 4 * DIA, cache_vence: null }),
    deActivas("e15", "Arreglar el banco", "taller", { origen: "app", actividad: AHORA - 5 * DIA, cache_vence: null })] : []),
];
/**
 * `HILOS_VARIANTE=estados-gestos`: además, chats haciendo cosas distintas, para ver el logo de cada uno en la lista (LogoChat.tsx). Nombres inventados.
 */
const haciendo = (id: string, nombre: string, proyecto: string, modelo: string): Lider =>
  deActivas(id, nombre, proyecto, { origen: "app", effort: "high", modelo, actividad: AHORA - 30, cache_vence: AHORA + 55 * MIN + COLCHON, ocupado: true });
export const GESTOS = MODO.variante?.includes("gestos") === true;
const GESTOS_DIEZ = MODO.variante?.includes("diez") === true;
const LIDERES_GESTOS_EXTRA: Lider[] = [
  haciendo("g5", "Logo en la barra", "recetas", "gemini-4-argon"),
  haciendo("g6", "Cola de envíos", "recetas", "agy:claude-opus-5-5"),
  haciendo("g7", "Permisos de archivos", "taller", "gemini-4-argon"),
  haciendo("g8", "Revisar el carrito", "taller", "agy:claude-sonnet-5-5"),
  haciendo("g9", "Armar la versión", "taller", "claude-opus-5-6"),
];
export const LIDERES_GESTOS: Lider[] = [
  haciendo("g1", "Botón de enviar", "recetas", "claude-opus-5-5"),
  haciendo("g2", "Pruebas del celular", "recetas", "codex:gpt-6.2-sol"),
  haciendo("g3", "Textos de ajustes", "recetas", "claude-sonnet-5-5"),
  haciendo("g4", "Precios de las semillas", "recetas", "claude-fable-5-2"),
  ...(GESTOS_DIEZ ? LIDERES_GESTOS_EXTRA : []),
  ...LIDERES_ESTADOS,
];
const conHerramienta = (nombre: string, detalle: string): HaceLider => ({ que: "herramienta", nombre, detalle });
/** Lo que está haciendo cada uno (lo que en la app trae `lider:foto`). */
export const HACE_GESTOS: Record<string, HaceLider> = {
  "s-act-g1": conHerramienta("Edit", "/casa/recetas/boton.css"),
  "s-act-g2": conHerramienta("Bash", "npm test"),
  "s-act-g3": conHerramienta("Read", "/casa/recetas/textos.ts"),
  "s-act-g4": conHerramienta("WebSearch", "precio de semillas de tomate"),
  "s-act-g5": { que: "pensando", nombre: null, detalle: null },
  "s-act-g6": conHerramienta("Bash", "npm run build"),
  "s-act-g7": conHerramienta("Bash", "npx tsc --noEmit"),
  "s-act-g8": { que: "pensando", nombre: null, detalle: null },
  "s-act-g9": conHerramienta("Grep", "LogoCerebro"),
  "s-act-e4": { que: "pensando", nombre: null, detalle: null },
};

export const HILOS_ESTADOS: RespuestaHilos = {
  version: 1,
  hilos: [hilo({ id: "20261227-100101-96001", jefe: "Mapa de las paradas del colectivo", jefe_id: "s-act-e7", proyecto: "taller", tarea: "Bajar los recorridos", titulo: "Bajar los recorridos", estado: "trabajando", effort: "high", inicio: AHORA - 3 * MIN, puesto: "1" })],
};

/**
 * `calientes` con `HILOS_VARIANTE=renglones` (un renglón por worker): el chat abierto con cuatro workers y uno que no terminó, otro con seis y
 * dos en cola, y un tercero con uno al que le falta información, uno que te necesita y uno terminado. Nombres inventados.
 */
export const LIDERES_RENGLONES: Lider[] = [
  deActivas("q4", "riego-huerta", "cauce", { actividad: AHORA - 20, cache_vence: AHORA + 43 * MIN + COLCHON, ocupado: true, effort: "high" }),
  deActivas("w2", "recetario", "brote", { actividad: AHORA - 40, cache_vence: AHORA + 38 * MIN + COLCHON, ocupado: true, modelo: "claude-sonnet-5-5", effort: "high" }),
  deActivas("w3", "club-lectura", "atlas", { actividad: AHORA - 60, cache_vence: AHORA + 22 * MIN + COLCHON, ocupado: true, modelo: "claude-sonnet-5-5", effort: "high" }),
  // Frío y sin nada en marcha: va a «Anteriores», con sus workers plegados.
  deActivas("w4", "presupuesto-taller", "atlas", { actividad: AHORA - 5 * HORA }),
];
const renglon = (chat: string, n: number, tarea: string, p: Partial<Hilo> = {}): Hilo =>
  hilo({ id: `20261223-1001${String(n).padStart(2, "0")}-${93000 + n}`, ...deB(chat), jefe: chat, proyecto: chat === "q4" ? "cauce" : chat === "w2" ? "brote" : "atlas", tarea, estado: "trabajando", modelo: "claude-sonnet-5-5", effort: "high", inicio: AHORA - (3 + n) * MIN, ...p });
const EN_ESPERA = { en_cola: true, cola_motivo: "tope global: 5 workers vivos", inicio: AHORA - MIN };
export const HILOS_RENGLONES: RespuestaHilos = {
  version: 1,
  hilos: [
    renglon("q4", 1, "Sensor de humedad"),
    renglon("q4", 2, "Calendario de riego"),
    renglon("q4", 3, "Pantalla del invernadero", { modelo: "gemini-4-hydrogen-high" }),
    renglon("q4", 4, "Exportar historial a planilla", { modelo: "gemini-4-hydrogen-high", estado: "entregado", fallo: true, duracion_s: 34 * MIN }),
    renglon("w2", 5, "Unificar las unidades de medida", { titulo: "Unificar las unidades de medida de todas las recetas viejas y avisar cuáles quedaron sin convertir", modelo: "claude-opus-5-5", inicio: AHORA - 27 * MIN }),
    renglon("w2", 6, "Fotos de los platos", { modelo: "gemini-4-hydrogen-high" }),
    renglon("w2", 7, "Buscador por ingrediente"),
    renglon("w2", 8, "Versión para imprimir"),
    renglon("w2", 9, "Lista de compras", EN_ESPERA),
    renglon("w2", 10, "Índice por temporada", { ...EN_ESPERA, effort: "medium" }),
    renglon("w3", 11, "Elegir edición de la novela", { estado: "falta-info", duracion_s: 8 * MIN }),
    renglon("w3", 12, "Borrar fichas repetidas", { estado: "colgado", modelo: "claude-opus-5-5" }),
    renglon("w3", 13, "Resumen del mes", { estado: "murio", duracion_s: 19 * MIN, murio_en: AHORA - 2 * MIN }),
    renglon("w4", 14, "Cotizar la madera", { estado: "falta-info", duracion_s: 6 * MIN, inicio: AHORA - 5 * HORA }),
    renglon("w4", 15, "Plano de la mesa", { estado: "entregado", fallo: true, duracion_s: 12 * MIN, inicio: AHORA - 5 * HORA }),
    renglon("w4", 16, "Lista de herrajes", { estado: "listo", duracion_s: 3 * MIN, inicio: AHORA - 5 * HORA, rama: "pa/atlas/herrajes", commits: 1 }),
  ],
};

/**
 * La captura `riel-pulido`: la barra con mucho encima. Varios líderes en varios proyectos, trabajo en curso, lo que pide atención y una
 * montaña de terminados (37 "Actualizá tu rama" lanzados sin líder) que tienen que quedar plegados. `HILOS_VARIANTE=calma`: nada corre.
 */
const CALMA = MODO.variante === "calma";
export const LIDERES_RIEL: Lider[] = [
  deActivas("r1", "checkout-tienda", "cauce", { actividad: AHORA - 20, cache_vence: AHORA + 58 * MIN + COLCHON, ocupado: !CALMA, origen: "app" }),
  deActivas("r2", "api-pagos", "cauce", { actividad: AHORA - 2 * MIN, cache_vence: AHORA + 57 * MIN + COLCHON }),
  deActivas("r3", "indices-stock", "atlas", { actividad: AHORA - 9 * MIN, cache_vence: AHORA + 50 * MIN + COLCHON }),
  deActivas("r4", "migrar-envios", "atlas", { actividad: AHORA - 90 * MIN }),
  deActivas("r5", "panel-metricas", "brote", { actividad: AHORA - 4 * MIN, cache_vence: AHORA + 55 * MIN + COLCHON, pide: true, espera: { motivo: "pide", desde: 3 } }),
  deActivas("r6", "calendario-riego", "brote", { actividad: AHORA - 3 * HORA }),
  deActivas("r7", "arranque-frio", "eco", { actividad: AHORA - 6 * HORA, vivo: false, pid: null, caido: "murio" }),
];
const deR = (id: string, nombre: string, proyecto: string) => ({ jefe: nombre, jefe_id: `s-act-${id}`, proyecto });
/** Los terminados de un líder: `n` tareas con commits ya entregadas, cada una más vieja que la anterior. */
const terminadosRiel = (id: string, nombre: string, proyecto: string, tareas: readonly string[], base: number) =>
  tareas.map((tarea, i) =>
    hilo({ id: `20261101-09${String(base).padStart(2, "0")}${String(i).padStart(2, "0")}-${80000 + base * 100 + i}`, ...deR(id, nombre, proyecto), tarea, estado: "listo", inicio: AHORA - (70 + i * 12) * MIN, duracion_s: 9 * MIN, rama: `pa/${proyecto}/r${base}-${i}`, commits: 1 + (i % 3) }),
  );
const corriendoRiel = (p: Parcial): Hilo => (CALMA ? hilo({ ...p, estado: "listo", duracion_s: 4 * MIN }) : hilo(p));
export const HILOS_RIEL: RespuestaHilos = {
  version: 1,
  hilos: [
    corriendoRiel({ id: "20261101-110101-82001", ...deR("r1", "checkout-tienda", "cauce"), tarea: "Refactor del carrito", estado: "trabajando", inicio: AHORA - 9 * MIN, puesto: "1", ...cache(HORA, 50 * MIN) }),
    corriendoRiel({ id: "20261101-110202-82002", ...deR("r1", "checkout-tienda", "cauce"), tarea: "Tests de los cupones de descuento", estado: "trabajando", modelo: "claude-sonnet-5-5", inicio: AHORA - 4 * MIN, puesto: "2", ...cache(HORA, 54 * MIN) }),
    hilo({ id: "20261101-110303-82003", ...deR("r1", "checkout-tienda", "cauce"), tarea: "Migración 0012", estado: "murio", inicio: AHORA - 25 * MIN, duracion_s: 6 * MIN, murio_en: AHORA - 19 * MIN, resultado: "El número 0012 ya lo usó otra rama." }),
    ...terminadosRiel("r1", "checkout-tienda", "cauce", ["Tests de envío", "Totales con impuestos", "Selector de cuotas", "Mensajes de error del pago", "Limpiar el carrito viejo", "Validar el código postal", "Pantalla de confirmación", "Mails de la compra"], 11),
    corriendoRiel({ id: "20261101-110404-82004", ...deR("r2", "api-pagos", "cauce"), tarea: "Endpoint de reembolsos", estado: "trabajando", inicio: AHORA - 5 * MIN, puesto: "3", ...cache(HORA, 54 * MIN) }),
    ...terminadosRiel("r2", "api-pagos", "cauce", ["Reintentos del webhook", "Firma de los pedidos", "Tope por cliente", "Logs del proveedor"], 12),
    ...terminadosRiel("r3", "indices-stock", "atlas", ["Medir el plan de las consultas", "Índice por depósito", "Sacar el índice duplicado"], 13),
    // Lanzado desde la app: la decisión es del usuario.
    hilo({ id: "20261101-110606-82006", origen: "app", proyecto: "atlas", tarea: "Texto del botón de pago", estado: "decision", inicio: AHORA - 30 * MIN, duracion_s: 12 * MIN, puesto: "4", rama: "pa/atlas/20261101-110606-82006", commits: 1, decision: "Cómo se llama el botón final:\n1. Pagar ahora\n2. Confirmar compra", resultado: "Falta elegir el texto del botón.", ...cache(HORA, 20 * MIN) }),
    // La montaña: 37 ramas puestas al día desde Ramas, ya terminadas y sin líder.
    ...Array.from({ length: 37 }, (_, i) =>
      hilo({ id: `20261101-08${String(i).padStart(4, "0")}-${83000 + i}`, origen: "app", proyecto: "atlas", tarea: `Actualizá tu rama pa/atlas/20261030-${String(140000 + i * 137)} con main`, estado: "listo", inicio: AHORA - (2 * HORA + i * 7 * MIN), duracion_s: 3 * MIN, rama: `pa/atlas/20261030-${String(140000 + i * 137)}`, commits: 1 }),
    ),
    ...terminadosRiel("r6", "calendario-riego", "brote", ["Exportar el calendario", "Zonas horarias del riego"], 14),
    corriendoRiel({ id: "20261101-110707-82007", ...deR("r6", "calendario-riego", "brote"), tarea: "Avisos de helada", estado: "trabajando", inicio: AHORA - 12 * MIN, puesto: "5", ...cache(HORA, 44 * MIN) }),
    hilo({ id: "20261101-110808-82008", ...deR("r7", "arranque-frio", "eco"), tarea: "Medir el arranque en frío", estado: "murio", inicio: AHORA - 7 * HORA, duracion_s: 20 * MIN, frenado_en: AHORA - 6 * HORA, murio_en: AHORA - 6 * HORA }),
  ],
};

/**
 * La captura `atencion` con todo ya resuelto (`HILOS_VARIANTE=resuelto`): el fallo de t1 lo relanzó otra corrida (`--seguir`), la
 * decisión la contestó la que sigue y t3 ya no espera. La barra no tiene chips arriba ni ícono rojo ni en ámbar.
 */
export const LIDERES_ATENCION_RESUELTO: Lider[] = LIDERES_ATENCION.map((l) => (l.id === "s-act-t3" ? { ...l, pide: false, espera: undefined } : l));
export const HILOS_ATENCION_RESUELTO: RespuestaHilos = {
  version: 1,
  hilos: [
    ...HILOS_ATENCION.hilos,
    hilo({ id: "20261101-100707-81007", ...deT("t1"), tarea: "Migración 0012", estado: "listo", inicio: AHORA - 15 * MIN, duracion_s: 4 * MIN, sigue_de: "20261101-100303-81003", rama: "pa/cauce/20261101-100707-81007", commits: 1, resultado: "Migración 0012 corrida con el número libre." }),
    hilo({ id: "20261101-100808-81008", origen: "app", proyecto: "cauce", tarea: "Texto del botón de pago", estado: "trabajando", inicio: AHORA - 10 * MIN, puesto: "4", sigue_de: "20261101-100606-81006", rama: "pa/cauce/20261101-100606-81006", ...cache(HORA, 40 * MIN) }),
  ],
};

/** El líder de `MUERTO` como lo manda el main cuando lo mataron (captura `lider-muerto`): sin proceso, con Retomar. */
export const LIDER_MUERTO: Lider = {
  ...MUERTO,
  proyecto: "brote",
  titulo: "Opus 5.5",
  actividad: AHORA - 26 * MIN,
  creado: AHORA - 4 * HORA,
  cache_ttl_s: HORA,
  cache_vence: AHORA + 34 * MIN + COLCHON,
  origen: "terminal",
  pid: null,
  vivo: false,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
  caido: "murio",
};

/** La captura `terminados`: un líder de terminal con tres workers vivos y ocho terminados bajo él (dos frenados), para la vista de todo. */
const T4 = { id: "s-fix-t4", nombre: "ana-t4" };
export const LIDER_TERMINADOS: Lider = {
  ...T4,
  proyecto: "atlas",
  titulo: "Opus 5.5",
  actividad: AHORA - 2 * MIN,
  creado: AHORA - 3 * HORA,
  cache_ttl_s: HORA,
  cache_vence: AHORA + 30 * MIN + COLCHON,
  origen: "terminal",
  pid: 4104,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
};
const TERMINADO = (id: string, tarea: string, haceMin: number, p: Partial<Hilo> = {}) =>
  hilo({ id, ...deLider(T4), proyecto: "atlas", tarea, estado: "murio", inicio: AHORA - (haceMin + 5) * MIN, duracion_s: 5 * MIN, ...p });
const TERMINADOS_VIVOS: Hilo[] = [
  hilo({ id: "20261014-090112-61001", ...deLider(T4), proyecto: "atlas", tarea: "Paginado del listado de envíos en la API", estado: "trabajando", inicio: AHORA - 6 * MIN, puesto: "1", ...cache(HORA, 40 * MIN) }),
  hilo({ id: "20261014-090531-61002", ...deLider(T4), proyecto: "atlas", tarea: "Guía de migración de la config a TOML", estado: "trabajando", modelo: "claude-sonnet-5-5", inicio: AHORA - 9 * MIN, puesto: "2", ...cache(HORA, 55 * MIN) }),
  hilo({ id: "20261014-091044-61003", ...deLider(T4), proyecto: "atlas", tarea: "Changelog de la versión 2.4", estado: "trabajando", en_cola: true, inicio: AHORA - 3 * MIN }),
];
const TERMINADOS_MUERTOS: Hilo[] = [
  TERMINADO("20261014-070210-61004", "Reintentos del webhook de pagos", 14),
  TERMINADO("20261014-071530-61005", "Limpiar migraciones duplicadas de stock", 19, { frenado_en: AHORA - 17 * MIN }),
  TERMINADO("20261014-072005-61006", "Tests de rutas contra la API nueva", 25),
  TERMINADO("20261014-073318-61007", "Quitar el caché viejo de sesiones", 31),
  TERMINADO("20261014-074950-61008", "Traducir los errores del envío", 37, { frenado_en: AHORA - 36 * MIN }),
  TERMINADO("20261014-075512-61009", "Ordenar imports del módulo de pagos", 42),
  TERMINADO("20261014-080126-61010", "Documentar el endpoint de estados", 48),
  TERMINADO("20261014-081045-61011", "Revisar el límite de tamaño de subida", 55),
];
/** Los workers de `LIDER_TERMINADOS` (vivos y terminados), sumados a `HILOS` sólo en la captura `terminados`. */
export const TERMINADOS: Hilo[] = [...TERMINADOS_VIVOS, ...TERMINADOS_MUERTOS];
export const HILOS_TERMINADOS: RespuestaHilos = { ...HILOS, hilos: [...HILOS.hilos, ...TERMINADOS] };

/**
 * Las capturas de dos máquinas (`maquinas*`): un líder de la otra máquina (sus ids llevan el prefijo `dell:`, como los arma
 * electron/maquinas.ts) con dos workers, sumados a `HILOS` y `LIDERES` sólo en ellas.
 */
const D1 = { id: "dell:s-fix-d1", nombre: "ana-d1" };
const deDell = { jefe: D1.nombre, jefe_id: D1.id, maquina: "dell" };
export const LIDER_DELL: Lider = {
  ...D1,
  proyecto: "atlas",
  titulo: "Opus 5.5",
  actividad: AHORA - 3 * MIN,
  creado: AHORA - 2 * HORA,
  cache_ttl_s: HORA,
  cache_vence: AHORA + 41 * MIN + COLCHON,
  origen: "app",
  pid: 5101,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
  maquina: "dell",
};
export const HILOS_DELL: Hilo[] = [
  hilo({ id: "dell:20261014-100112-81001", ...deDell, proyecto: "atlas", tarea: "Índices del listado de envíos", estado: "trabajando", inicio: AHORA - 7 * MIN, ...cache(HORA, 44 * MIN) }),
  hilo({ id: "dell:20261014-100531-81002", ...deDell, proyecto: "atlas", tarea: "Pruebas de carga del webhook", estado: "listo", modelo: "claude-sonnet-5-5", inicio: AHORA - 22 * MIN, duracion_s: 9 * MIN, ...cache(HORA, 28 * MIN) }),
];

/**
 * La captura `worker-en-cola`: un worker de ana-a3 esperando puesto (con su tarea, sacada de la línea de comando de `pa`) y otro
 * que murió en la cola sin arrancar; el primero abierto. `sin_arrancar` y `cola_motivo` los pone el main (electron/cola-pa.ts).
 */
export const EN_COLA = { id: "20261013-115500-70002", proyecto: "atlas" };
export const HILOS_EN_COLA: RespuestaHilos = {
  ...HILOS,
  hilos: [
    ...HILOS.hilos,
    hilo({ ...EN_COLA, ...deLider(A3), tarea: "Índice por fecha en la tabla de envíos", estado: "trabajando", en_cola: true, cola_motivo: "tope global: 5 workers vivos", inicio: AHORA - 4 * MIN, duracion_s: 4 * MIN }),
    hilo({ id: "20261013-115200-70003", ...deLider(A3), proyecto: "atlas", tarea: "", estado: "murio", sin_arrancar: true, inicio: AHORA - 9 * MIN, murio_en: AHORA - 7 * MIN }),
  ],
};

/** La charla de un líder con fixtures: un pedido, el trabajo y la respuesta. */
/** La charla de un líder que se quedó sin cupo (captura `lider-avisos`): lo de siempre y, al final, el límite de uso de `claude`. */
export function charlaLimite(sid: string): Mensaje[] {
  const l = charlaLider(sid);
  const ultimo = l[l.length - 1];
  if (!ultimo) return l;
  return [...l, { i: ultimo.i + 1, rol: "assistant", texto: LIMITE, herramientas: [], modelo: "<synthetic>", error: "rate_limit", ts: ultimo.ts ? new Date(Date.parse(ultimo.ts) + MIN * 1000).toISOString() : null }];
}

/** Un chat que se sigue desde el celular (Remote Control): sólo está con la captura `lider-celular`, para no cambiar las demás. */
export const LIDER_CELULAR: Lider = {
  ...A3,
  id: "s-fix-celular",
  nombre: "ana-celular",
  proyecto: "trama",
  titulo: "Opus 5.5",
  actividad: AHORA - 4 * MIN,
  creado: AHORA - 2 * HORA,
  cache_ttl_s: HORA,
  cache_vence: AHORA + 40 * MIN + COLCHON,
  origen: "terminal",
  remota: true,
  pid: 5301,
  vivo: true,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: null,
};

/** La charla de `LIDER_CELULAR`: un mensaje de otra sesión (`peer`) y lo que trajo ReadNotifications, con la respuesta. */
export function charlaCelular(_sid: string): Mensaje[] {
  const ts = (s: number) => new Date((LIDER_CELULAR.actividad - s) * 1000).toISOString();
  return [
    { i: 0, rol: "user", texto: "¿Cómo viene el deploy de staging?", herramientas: [], ts: ts(12 * MIN), modelo: null },
    { i: 1, rol: "assistant", texto: "Va bien: falta correr la migración del martes. La corro ahora.", herramientas: ["Bash"], ts: ts(11 * MIN), modelo: "claude-opus-5-5" },
    { i: 2, rol: "user", texto: "<cross-session-message from-name=\"ana-b\">¿Ya cerraste el turno de migraciones?</cross-session-message>", herramientas: [], ts: ts(7 * MIN), modelo: null, origen: "peer" },
    { i: 3, rol: "assistant", texto: "", herramientas: ["ReadNotifications"], ts: ts(6 * MIN), modelo: "claude-opus-5-5" },
    { i: 4, rol: "user", texto: "«Lo cierro hoy»\n\nHola, te saluda Ana desde Claude Duet.", herramientas: [], ts: ts(6 * MIN), modelo: null, origen: "otro-chat" },
    { i: 5, rol: "assistant", texto: "Sí: las migraciones corrieron sin errores. Le contesto a ana-b que el turno está cerrado.", herramientas: [], ts: ts(5 * MIN), modelo: "claude-opus-5-5" },
  ];
}

export function charlaLider(sid: string): Mensaje[] {
  const l = [...LIDERES.lideres, LIDER_MUERTO, LIDER_DELL].find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const m = l.modelo;
  return [
    { i: 0, rol: "user", texto: "¿Qué quedó pendiente de ayer?", herramientas: [], ts: ts(9 * MIN), modelo: null },
    {
      i: 1,
      rol: "assistant",
      texto: "",
      herramientas: ["Bash: nightloop revisar --json", "Read: ~/Proyectos/ESTADO.md"],
      det: [
        {
          nombre: "Bash",
          entrada: { command: "nightloop revisar --json | jq -r '.pendientes[] | \"\\(.proyecto): \\(.estado)\"'", description: "Lo pendiente de la noche" },
          id: "toolu_fix_1",
          resultado: { texto: "atlas: tests verdes, sin integrar\ncauce: trabado en test_indice_migra", error: false },
        },
        { nombre: "Read", entrada: { file_path: "/Users/ana/Proyectos/ESTADO.md" }, id: "toolu_fix_2", resultado: null },
      ],
      ts: ts(8 * MIN),
      modelo: m,
    },
    {
      i: 2,
      rol: "assistant",
      texto:
        "Quedan dos cosas:\n\n- **atlas**: el buscador nuevo terminó con tests verdes; falta integrarlo.\n- **cauce**: la migración del índice sigue trabada en el mismo test.\n\n¿Integro atlas y le paso cauce a un worker con más esfuerzo?",
      herramientas: [],
      ts: ts(8 * MIN - 40),
      modelo: m,
    },
    { i: 3, rol: "user", texto: "Dale, las dos.", herramientas: [], ts: ts(6 * MIN), modelo: null },
    { i: 4, rol: "assistant", texto: "", herramientas: ["Bash: pa atlas --integrar 20261003-091500-41001 --tests", "Bash: pa cauce --async -- …"], ts: ts(5 * MIN), modelo: m },
    { i: 5, rol: "assistant", texto: "Listo: atlas integrado (tests verdes) y cauce lanzado con xhigh. Te aviso cuando termine.", herramientas: [], ts: ts(4 * MIN), modelo: m },
  ];
}

/** La captura `lider-registro`: tres pedidos ya resueltos, con lo que se integró de sus workers después de cada uno. */
export function charlaRegistro(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const charla: [string, string][] = [
    ["Ponele seguros a los botones que apagan cosas.", "Listo. Los botones que cortan algo ahora piden dos toques, y el panel ya no se traba si la compu no contesta."],
    ["¿Podés hacer que la pantalla de inicio cargue más rápido?", "Sí. Ya está integrado: ahora aparece enseguida."],
    ["El color nuevo del encabezado no me gusta, volvé atrás.", "Hecho, quedó el color de antes."],
  ];
  return charla.flatMap(([pedido, respuesta], k): Mensaje[] => [
    { i: 2 * k, rol: "user", texto: pedido, herramientas: [], ts: new Date((AHORA - (30 - 10 * k) * MIN) * 1000).toISOString(), modelo: null },
    { i: 2 * k + 1, rol: "assistant", texto: respuesta, herramientas: [], ts: new Date((AHORA - (28 - 10 * k) * MIN) * 1000).toISOString(), modelo: l.modelo },
  ]);
}

/** Lo que contesta `registro:chat` en esa captura: tres juntos, uno solo sin frase y uno revertido. */
export function renglonesDeCaptura(): RenglonChat[] {
  const r = (min: number, x: Partial<RenglonChat>): RenglonChat => ({ ts: (AHORA - min * MIN) * 1000, corrida: `c${min}`, proyecto: "panel-casa", tipo: null, frase: null, asuntos: [], commits: 1, revertido: false, ...x });
  return [
    r(27, { tipo: "seguridad", frase: "Seguros en los botones que cortan algo" }),
    r(26, { tipo: "arreglo", frase: "Ya no se traba si la compu no contesta" }),
    r(25, { tipo: "textos", frase: "La guía de los seguros, con capturas al día" }),
    r(17, { tipo: "sistema", asuntos: ["El inicio pide los datos en paralelo y guarda la última respuesta", "Pruebas del inicio"], commits: 4 }),
    r(7, { tipo: "aspecto", frase: "Encabezado con el color nuevo", revertido: true }),
  ];
}

/**
 * Captura `lider-pasos`: un pedido y un turno de `HILOS_VARIANTE=<n>` pasos (5 de fábrica), uno por mensaje, sin texto en el medio.
 * Con `terminado`, además, la respuesta; uno de cada veintitrés falla.
 */
export function charlaPasos(sid: string, variante: string | null | undefined): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const partes = (variante ?? "").split("-");
  const n = Number(partes.find((x) => /^\d+$/.test(x))) || 5;
  const terminado = partes.includes("terminado") || partes.includes("abierto");
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const raiz = "/Users/ana/Proyectos/cauce";
  const tipos: [string, Record<string, unknown>, string][] = [
    ["Grep", { pattern: "seguirAlFondo" }, "3 coincidencias"],
    ["Read", { file_path: `${raiz}/src/hilo/dictado-chat.ts` }, "41  alto = caja.scrollHeight"],
    ["Edit", { file_path: `${raiz}/src/index.css`, old_string: "height: 3rem", new_string: "height: auto" }, "ok"],
    ["Bash", { command: "npm test", description: "Probar el dictado en el ancho del celular" }, "42 passed"],
    ["WebFetch", { url: "https://developer.mozilla.org/es/docs/Web/CSS/field-sizing" }, "field-sizing"],
    ["Bash", { command: "git status --short" }, " M src/index.css"],
    ["Write", { file_path: `${raiz}/docs/notas-del-dictado.md`, content: "# Notas\n" }, "ok"],
  ];
  const pasos = Array.from({ length: n }, (_, i): Mensaje => {
    const [nombre, entrada, texto] = tipos[i % tipos.length]!;
    const error = i % 23 === 3 && n > 3;
    return {
      i: i + 1,
      rol: "assistant",
      texto: "",
      herramientas: [nombre],
      det: [{ nombre, entrada, id: `toolu_paso_${i}`, resultado: { texto: error ? "FAILED test_la_caja_crece" : texto, error } }],
      ts: ts(70 - (60 * i) / n),
      modelo: l.modelo,
    };
  });
  return [
    { i: 0, rol: "user", texto: "Cuando dicto, la caja no crece. El último renglón queda tapado.", herramientas: [], ts: ts(75), modelo: null },
    ...pasos,
    ...(terminado ? [{ i: n + 1, rol: "assistant" as const, texto: "Listo. La caja ahora crece mientras dictás y el último renglón queda a la vista.", herramientas: [], ts: ts(1), modelo: l.modelo }] : []),
  ];
}

/** El chat de un líder que va contando lo que encuentra entre herramienta y herramienta (captura `lider-intermedios`). */
export function charlaIntermedios(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const m = l.modelo;
  const uso = (nombre: string, entrada: Record<string, unknown>, id: string, texto: string) => ({ nombre, entrada, id, resultado: { texto, error: false } });
  return [
    { i: 0, rol: "user", texto: "¿Por qué falla el índice de cauce?", herramientas: [], ts: ts(9 * MIN), modelo: null },
    {
      i: 1,
      rol: "assistant",
      texto: "Primero miro qué dice el último intento.",
      herramientas: ["Bash: tail -n 40 cauce/log.txt"],
      det: [uso("Bash", { command: "tail -n 40 cauce/log.txt", description: "El final del log" }, "toolu_int_1", "FAILED test_indice_migra")],
      ts: ts(8 * MIN),
      modelo: m,
    },
    {
      i: 2,
      rol: "assistant",
      texto: "Se cae `test_indice_migra`. Ahora miro la migración que toca el índice.",
      herramientas: ["Read: cauce/migraciones/0007_indice.sql", "Grep: version_esquema"],
      det: [
        uso("Read", { file_path: "/Users/ana/Proyectos/cauce/migraciones/0007_indice.sql" }, "toolu_int_2", "CREATE INDEX …"),
        uso("Grep", { pattern: "version_esquema" }, "toolu_int_3", "3 coincidencias"),
      ],
      ts: ts(7 * MIN),
      modelo: m,
    },
    {
      i: 3,
      rol: "assistant",
      texto: "La migración sube la versión del esquema a 8 pero el test sigue esperando 7. Lo corrijo y vuelvo a correr los tests.",
      herramientas: ["Edit: cauce/tests/test_indice.py", "Bash: pytest cauce -q"],
      det: [
        uso("Edit", { file_path: "/Users/ana/Proyectos/cauce/tests/test_indice.py", old_string: "== 7", new_string: "== 8" }, "toolu_int_4", "ok"),
        uso("Bash", { command: "pytest cauce -q", description: "Los tests de cauce" }, "toolu_int_5", "42 passed"),
      ],
      ts: ts(6 * MIN),
      modelo: m,
    },
    {
      i: 4,
      rol: "assistant",
      texto: "Antes de cerrar reviso la guía, un par de páginas y lanzo a un worker a revisar el resto en paralelo.",
      herramientas: ["Skill: orquestar-workers", "WebFetch: https://sqlite.org/lang_createindex.html", "mcp__trama__estado_workers", "Agent: Revisar las demás migraciones", "Write: cauce/docs/notas.md", "Bash: pa cauce --esperar"],
      det: [
        uso("Skill", { skill: "orquestar-workers" }, "toolu_int_6", "ok"),
        uso("WebFetch", { url: "https://sqlite.org/lang_createindex.html" }, "toolu_int_7", "CREATE INDEX"),
        uso("mcp__trama__estado_workers", {}, "toolu_int_8", "2 corriendo"),
        uso("Agent", { description: "Revisar las demás migraciones", prompt: "Revisá las migraciones 0001 a 0006" }, "toolu_int_9", "Sin hallazgos"),
        uso("Write", { file_path: "/Users/ana/Proyectos/cauce/docs/notas.md", content: "# Notas\n\nLa migración 0007 sube la versión a 8.\n" }, "toolu_int_10", "ok"),
        uso("Bash", { command: "pa cauce --esperar", description: "Espera al worker" }, "toolu_int_11", "terminó"),
      ],
      ts: ts(5 * MIN + 30),
      modelo: m,
    },
    { i: 5, rol: "assistant", texto: "Arreglado: el test esperaba la versión 7 del esquema y la migración ya la subió a 8. Pasan los 42 tests.", herramientas: [], ts: ts(5 * MIN), modelo: m },
  ];
}

/** El razonamiento de muestra (captura `lider-pensando`, y lo que llega en vivo con `HILOS_VARIANTE=vivo`). */
export const PENSANDO_FIJO = [
  "Ana pide mirar por qué falla el índice de cauce. ",
  "Antes de tocar nada conviene ver el test que se cae: ",
  "si es el orden de las claves, el arreglo es chico; ",
  "si es la migración, hay que revisar la versión del esquema. ",
  "\n\nPrimero leo el log del último intento y después lanzo un worker con la rama limpia.",
];

/** El chat de un líder con el razonamiento de cada paso, plegado (captura `lider-pensando`; `abierto` deja el último desplegado). */
export function charlaPensando(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const m = l.modelo;
  return [
    { i: 0, rol: "user", texto: "¿Qué quedó pendiente de ayer?", herramientas: [], ts: ts(9 * MIN), modelo: null },
    {
      i: 1,
      rol: "assistant",
      texto: "",
      herramientas: ["Bash: nightloop revisar --json"],
      pensado: "Ana pregunta por lo de ayer. Lo más barato es el resumen de la noche: lo pido en JSON y de ahí armo la lista.",
      ts: ts(8 * MIN),
      modelo: m,
    },
    {
      i: 2,
      rol: "assistant",
      texto: "Quedan dos cosas:\n\n- **atlas**: el buscador nuevo terminó con tests verdes; falta integrarlo.\n- **cauce**: la migración del índice sigue trabada en el mismo test.\n\n¿Integro atlas y le paso cauce a un worker con más esfuerzo?",
      herramientas: [],
      pensado: PENSANDO_FIJO.join(""),
      ts: ts(8 * MIN - 40),
      modelo: m,
    },
  ];
}

/** El chat de un líder que contesta con tablas (captura `lider-tabla`): alineación, formato en las celdas, `\|` y una que no entra. */
export function charlaTabla(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const texto = [
    "Medí el compositor en reposo, antes y después de sacar los extras:",
    "",
    "| | Antes | Sin extras |",
    "|---|---|---|",
    "| CPU de Hyprland en reposo | 13,4 % | **5,3 %** |",
    "| Memoria residente | 412 MB | 388 MB |",
    "| Cuadros perdidos por minuto | 9 | **0** |",
    "",
    "Por proyecto, con la alineación de cada columna:",
    "",
    "| Proyecto | Estado | Tests | Costo |",
    "|:---|:---:|---:|---:|",
    "| **atlas** | listo | 212 | 1,8 |",
    "| cauce | trabado en `test_indice_migra` | 87 | 12,4 |",
    "| faro | [changelog](https://example.com/faro/changelog) | 1 030 | 0,6 |",
    "| trama | `a \\| b` es un o lógico | 5 | 3 |",
    "",
    "Y una que no entra en la columna:",
    "",
    "| Worker | Proyecto | Modelo | Esfuerzo | Rama | Empezó | Terminó | Entrada | Salida | Caché | Resultado |",
    "|---|---|---|---|---|---|---|---:|---:|---:|---|",
    "| 20261003-091500-41001 | atlas | opus | xhigh | pa/atlas/20261003-091500-41001 | 09:15 | 09:42 | 182 400 | 9 120 | 96 % | Buscador nuevo con tests verdes |",
    "| 20261003-101200-41007 | cauce | sonnet | high | pa/cauce/20261003-101200-41007 | 10:12 | 10:31 | 96 300 | 4 870 | 91 % | Migración del índice trabada |",
    "",
    "¿Sigo con cauce?",
  ].join("\n");
  return [
    { i: 0, rol: "user", texto: "¿Cuánto bajó el consumo sin los extras?", herramientas: [], ts: ts(5 * MIN), modelo: null },
    { i: 1, rol: "assistant", texto, herramientas: [], ts: ts(4 * MIN), modelo: l.modelo },
  ];
}

// Una URL inventada de unas 400 letras sin un espacio: lo que no se tiene que salir de un mensaje.
const URL_LARGA =
  "https://auth.example.com/oauth/authorize?response_type=code&client_id=atlas-cli-9f3b2c71d4e8&redirect_uri=http%3A%2F%2Flocalhost%3A53682%2Fcallback&scope=openid+profile+offline_access+repos%3Aread+repos%3Awrite&state=Zk3vQ9xT1mB7rL2pW8nY4cH6dJ0sF5gA&code_challenge=u7Hq2Lw9XcVb4Nn1Rt6Yp3Ks8Dj5Fg0Zm2Qa7We4Sx1&code_challenge_method=S256&prompt=consent&access_type=offline&device_name=notebook-de-pruebas&nonce=b1946ac92492d2347c6235b4d2611184";

/**
 * El chat de un líder con una muestra de cada forma de un mensaje (captura `lider-formato`): títulos, listas, tabla,
 * enlace, código en línea, rutas, bloques con resaltado, cita y tareas. `pegado` (`HILOS_VARIANTE=pegado`): lo que
 * no tiene espacios, en un mensaje propio, en lo pegado de una terminal, en código en línea y en una tabla.
 */
export function charlaFormato(sid: string, pegado = false): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const m = l.modelo;
  if (pegado) {
    const terminal = [
      "Lo corrí desde la notebook y se queda ahí:",
      "",
      "❯ ssh -t faro-casa 'atlas login'",
      "",
      "Abrí este enlace en el navegador para autorizar:",
      "",
      URL_LARGA,
      "",
      "Esperando la autorización… (Ctrl+C para cancelar)",
      "error: el código venció, pedí uno nuevo",
      "",
      "❯ ssh -t faro-casa 'atlas estado'",
      "",
      "sin sesión",
      "",
      "❯",
    ].join("\n");
    const respuesta = [
      "El enlace vence a los **dos minutos**: cuando lo abriste ya no servía. Lo que cambia es el `state`:",
      "",
      "| Parámetro | Valor |",
      "|---|---|",
      "| `state` | `Zk3vQ9xT1mB7rL2pW8nY4cH6dJ0sF5gA` |",
      "| destino | " + URL_LARGA.slice(0, 150) + " |",
      "",
      "Pedí uno nuevo con `atlas login --dispositivo notebook-de-pruebas --sin-navegador --esperar=600 --callback=http://localhost:53682/callback` y abrilo enseguida.",
    ].join("\n");
    return [
      { i: 0, rol: "user", texto: `¿Por qué no entra? El enlace que me da es ${URL_LARGA}`, herramientas: [], ts: ts(7 * MIN), modelo: null },
      { i: 1, rol: "assistant", texto: "Pasame lo que sale en la terminal cuando lo corrés.", herramientas: [], ts: ts(6 * MIN), modelo: m },
      { i: 2, rol: "user", texto: terminal, herramientas: [], ts: ts(5 * MIN), modelo: null },
      { i: 3, rol: "assistant", texto: "", herramientas: [`Bash: curl -sI '${URL_LARGA}'`, "Read: docs/login.md"], ts: ts(5 * MIN - 20), modelo: m },
      { i: 4, rol: "assistant", texto: respuesta, herramientas: [], ts: ts(4 * MIN), modelo: m },
    ];
  }
  const texto = [
    "## El buscador de atlas quedó andando",
    "",
    "Lo que fallaba era el **orden de los resultados**: `ordenar()` comparaba fechas como texto. El arreglo está en `src/buscar/orden.ts:42` y sigue la [guía de fechas](https://example.com/atlas/guia/fechas) del proyecto.",
    "",
    "### Qué cambió",
    "",
    "1. El índice guarda la fecha como número, no como texto.",
    "   - La migración corre sola al abrir.",
    "   - Los índices viejos se leen igual.",
    "2. `ordenar()` desempata por *relevancia* y después por fecha.",
    "3. Tests nuevos en `tests/orden.test.ts`.",
    "",
    "| Caso | Antes | Ahora |",
    "|:---|---:|---:|",
    "| 1 000 resultados | 84 ms | **11 ms** |",
    "| 50 000 resultados | 4 200 ms | **310 ms** |",
    "",
    "```ts",
    "// Más nuevo primero; a igual fecha, el más relevante.",
    "export function ordenar(a: Resultado, b: Resultado): number {",
    "  if (a.fecha !== b.fecha) return b.fecha - a.fecha;",
    '  return b.puntos - a.puntos || a.titulo.localeCompare(b.titulo, "es");',
    "}",
    "```",
    "",
    "Para probarlo:",
    "",
    "```bash",
    "npm test -- --grep orden",
    'ATLAS_INDICE=/tmp/indice npm run buscar -- "informe de marzo" | head -n 5',
    "```",
    "",
    "```powershell",
    '$env:ATLAS_INDICE = "C:\\atlas\\indice"; Get-ChildItem -Path "C:\\atlas\\informes" -Recurse -Filter "*.md" | Where-Object { $_.Length -gt 1KB } | ForEach-Object { npm run buscar -- $_.BaseName } | Select-Object -First 5',
    "```",
    "",
    "> Ojo: la migración no vuelve atrás. Antes de integrar conviene una copia del índice.",
    "",
    "---",
    "",
    "#### Falta",
    "",
    "- [x] Migración del índice",
    "- [x] Tests del orden",
    "- [ ] Medirlo con el índice real",
    "",
    "¿Lo integro?",
  ].join("\n");
  return [
    { i: 0, rol: "user", texto: "¿Cómo quedó el buscador de atlas?", herramientas: [], ts: ts(6 * MIN), modelo: null },
    { i: 1, rol: "assistant", texto: "", herramientas: ["Read: src/buscar/orden.ts", "Bash: npm test -- --grep orden"], ts: ts(5 * MIN), modelo: m },
    { i: 2, rol: "assistant", texto, herramientas: [], ts: ts(4 * MIN), modelo: m },
  ];
}

/** Una respuesta de unas 3000 letras que se recorta: párrafos, un título y una lista. La palabra «mareógrafo» está sólo en lo escondido. */
export const RESPUESTA_LARGA = [
  "El mapa de mareas de atlas ya dibuja las tres costas con los datos nuevos, y la leyenda usa la misma escala en todas.",
  "",
  "La diferencia grande está en cómo se leen los archivos. Antes cada costa abría el suyo entero para sacar un solo día; ahora hay un índice por fecha y se lee nada más que el tramo que se ve. En la costa norte, que es la más pesada, abrir el mapa pasó de cuatro segundos a menos de medio.",
  "",
  "La escala de colores también cambió. Las alturas se agrupan en siete pasos parejos, con el cero en el medio, así una bajante y una creciente del mismo tamaño se ven igual de fuertes. Cada paso lleva además su número al costado, para que el mapa se entienda sin distinguir los colores.",
  "",
  "En el celular la leyenda pasa abajo del mapa y se desliza de costado. Los nombres largos de los puertos se acomodan en dos renglones en vez de salirse del cuadro.",
  "",
  "## Cómo quedó armado",
  "",
  "El índice se arma la primera vez que se abre una costa y queda guardado al lado de los datos. Pesa muy poco: unas doscientas líneas por año. Si aparece un archivo nuevo, se agrega sólo lo que falta y el resto queda como estaba.",
  "",
  "- La costa norte tiene cuarenta y dos puertos y datos desde 1987.",
  "- La costa central tiene treinta y uno, casi todos con una medida por hora.",
  "- La costa sur tiene diecinueve, y en los más viejos hay una medida cada seis horas.",
  "- Los huecos de menos de un día se completan con la curva de los puertos vecinos y se dibujan con línea de puntos.",
  "",
  "El dibujo de la curva se rehízo entero. Antes unía las medidas con rectas y las crecientes parecían escalones; ahora pasa por cada medida con una curva suave, que respeta la altura real y no inventa picos. Al acercar el mapa aparecen las horas, y al alejarlo quedan sólo las pleamares, para que los nombres de los puertos se lean bien.",
  "",
  "La fecha se elige arriba, con un calendario chico y dos flechas para ir de a un día. El mapa recuerda la última costa y el último día que se miraron, y el enlace de la página los lleva escritos: se puede guardar o mandar a otra persona y se abre en el mismo lugar.",
  "",
  "Los puertos sin datos del día elegido se ven en gris, con la fecha de su última medida. Al tocar uno se abre su ficha, que trae la altura de ahora, la próxima pleamar y la próxima bajamar.",
  "",
  "La ficha también cuenta de dónde sale cada número. En la costa central casi todo viene de un mareógrafo automático; en el sur, varias medidas se cargan a mano una vez por semana, y por eso la curva se ve más quebrada.",
  "",
  "Los tests cubren el índice, la escala y los huecos, con una costa inventada de tres puertos que tiene un caso de cada tipo. Son cuarenta y ocho en total y tardan dos segundos.",
  "",
  "El resto del proyecto sigue igual: la portada, el buscador de puertos y las alertas usan los mismos datos de siempre, leídos ahora por el índice nuevo. La página de cada puerto carga más rápido por el mismo motivo.",
  "",
  "Queda anotado para más adelante sumar el viento a la misma vista, con flechas chicas sobre la costa, y guardar el último mapa abierto para verlo sin conexión.",
].join("\n");

/** El chat de un líder con respuestas largas (captura `lider-larga`): una que termina en pregunta, una con un comando para copiar y, última, una que se recorta. */
export function charlaRespuestaLarga(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const m = l.modelo ?? "claude-opus-5-5";
  const yo = (i: number, texto: string, hace: number): Mensaje => ({ i, rol: "user", texto, herramientas: [], ts: ts(hace), modelo: null });
  const el = (i: number, texto: string, hace: number): Mensaje => ({ i, rol: "assistant", texto, herramientas: [], ts: ts(hace), modelo: m });
  return [
    yo(0, "¿Qué opciones hay para las costas?", 30 * MIN),
    el(1, `${RESPUESTA_LARGA}\n\n¿Arranco por el viento o por el mapa sin conexión?`, 28 * MIN),
    yo(2, "Primero lo que ya está. ¿Cómo lo veo en mi máquina?", 20 * MIN),
    el(3, `${RESPUESTA_LARGA}\n\nPara verlo:\n\n\`\`\`bash\nnpm run atlas -- --costa norte\n\`\`\``, 18 * MIN),
    yo(4, "Dale. Contame cómo quedó el mapa de mareas.", 6 * MIN),
    el(5, RESPUESTA_LARGA, 4 * MIN),
  ];
}

/**
 * El chat de un líder con tablas y bloques de código adentro de listas (captura `lider-listas`): una lista numerada con una
 * tabla y con código en sus ítems, y una de viñetas anidada con código en el ítem de adentro. `numeros`
 * (`HILOS_VARIANTE=numeros`): una de 1 a 132, otra que empieza en 998 y una anidada de 98 a 101.
 */
export function charlaListas(sid: string, numeros = false): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  if (numeros) {
    const lista = (desde: number, hasta: number, sangria = "") => Array.from({ length: hasta - desde + 1 }, (_, k) => `${sangria}${desde + k}. Revisar el punto ${desde + k} de la lista`);
    const largas = ["Todo lo que encontré, en orden:", "", ...lista(1, 132), "", "**Y lo que sigue**", "", ...lista(998, 1002), "   - Con una nota adentro", ...lista(98, 101, "     "), "", "¿Por cuál empiezo?"].join("\n");
    return [
      { i: 0, rol: "user", texto: "¿Qué queda por revisar?", herramientas: [], ts: ts(5 * MIN), modelo: null },
      { i: 1, rol: "assistant", texto: largas, herramientas: [], ts: ts(4 * MIN), modelo: l.modelo },
    ];
  }
  const texto = [
    "Para migrar el índice hacen falta tres pasos:",
    "",
    "1. Hacé una copia, por si hay que volver:",
    "",
    "   ```bash",
    "   cp -r ~/.local/share/atlas/indice /tmp/indice.bak",
    "   ```",
    "",
    "2. Corré la migración y mirá el resultado por colección:",
    "",
    "   ```bash",
    "   atlas migrar --indice ~/.local/share/atlas/indice",
    "   ```",
    "",
    "   | Colección | Antes | Después |",
    "   |:---|---:|---:|",
    "   | informes | 4 200 ms | **310 ms** |",
    "   | notas | 880 ms | **95 ms** |",
    "",
    "3. Probá que ordene bien.",
    "",
    "Si algo falla:",
    "",
    "- Revisá el log:",
    "  - Si dice `índice viejo`, volvé a correr el paso 2.",
    "  - Si dice `sin espacio`, liberá disco y pegá esto:",
    "",
    "    ```ts",
    "    await migrar({ indice, intentos: 3 });",
    "    ```",
    "",
    "- Si nada anda, restaurá la copia.",
    "",
    "¿Lo corro yo?",
  ].join("\n");
  return [
    { i: 0, rol: "user", texto: "¿Cómo migro el índice de atlas?", herramientas: [], ts: ts(5 * MIN), modelo: null },
    { i: 1, rol: "assistant", texto, herramientas: [], ts: ts(4 * MIN), modelo: l.modelo },
  ];
}

/**
 * Una conversación larga (captura `lider-formato`, `HILOS_VARIANTE=larga`): `n` mensajes en ciclos de tres (un pedido
 * del usuario, un paso con herramientas y la respuesta, con listas y código de vez en cuando). Para ver y medir que 3000 no tironeen
 * (`scripts/medir-larga.mjs`); el texto es inventado y cada mensaje distinto, para que ninguno salga de un caché.
 */
export function charlaLarga(sid: string, n = 3000): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const m = l.modelo;
  const ts = (k: number) => new Date((l.actividad - (n - k) * 20) * 1000).toISOString();
  const out: Mensaje[] = [];
  for (let k = 0; k < n; k++) {
    const c = Math.floor(k / 3);
    if (k % 3 === 0) {
      out.push({ i: k, rol: "user", texto: `Pedido ${c + 1}: revisá el módulo ${c % 17} y decime si el caso ${c} sigue andando.${c % 5 === 0 ? "\n\nSi no, arreglalo y corré los tests." : ""}`, herramientas: [], ts: ts(k), modelo: null });
    } else if (k % 3 === 1) {
      out.push({ i: k, rol: "assistant", texto: "", herramientas: [`Read: src/modulo${c % 17}/caso${c}.ts`, `Bash: npm test -- --grep caso${c}`], ts: ts(k), modelo: m });
    } else {
      const texto = [
        `El caso ${c} **sigue andando**: \`modulo${c % 17}\` no cambió desde la última vez.`,
        "",
        ...(c % 4 === 0 ? ["- La entrada se valida antes de usarla.", `- El resultado vuelve en ${10 + (c % 90)} ms.`, "- Los tests de ese módulo pasan.", ""] : []),
        ...(c % 7 === 0 ? ["```ts", `export const caso${c} = (x: number) => x * ${c % 13} + ${c % 5};`, "```", ""] : []),
        c % 3 === 0 ? "No hace falta tocar nada. ¿Sigo con el siguiente?" : "Sigo con el siguiente.",
      ].join("\n");
      out.push({ i: k, rol: "assistant", texto, herramientas: [], ts: ts(k), modelo: m });
    }
  }
  return out;
}

/**
 * La pregunta abierta (suelta) de `charlaRayitasDecisiones` (300 mensajes y 6 decisiones, una sin contestar con fotos).
 */
export const DECISION_PENDIENTE_RAYITAS = {
  id: "f-rayitas-pend",
  tool_use_id: "toolu_ray_6",
  preguntas: [
    {
      question: "¿Cómo querés que lleguen los avisos al chat?",
      header: "Avisos",
      multiSelect: false,
      options: [
        { label: "Una línea", description: "Un renglón chico arriba de la caja.", foto: { ruta: "/muestra/fotos/960x600-265.png", ancho: 960, alto: 600 } },
        { label: "Tarjeta (Recommended)", description: "Una tarjeta con detalle.", foto: { ruta: "/muestra/fotos/960x600-193.png", ancho: 960, alto: 600 } },
        { label: "En la caja", description: "Adentro de la barra inferior.", foto: { ruta: "/muestra/fotos/960x600-331.png", ancho: 960, alto: 600 } },
      ],
    },
  ],
};

/**
 * Un chat paginado de 300 mensajes de la persona repartidos en varios días y 6 decisiones reales (5 ya contestadas —dos con fotos, una
 * de varias opciones y una con respuesta libre— y 1 sin contestar con fotos, arriba del último tramo para que el renglón fijo aparezca).
 */
export function charlaRayitasDecisiones(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const m = l.modelo;
  const totalCiclos = 300;
  // Repartidos en 4 días para que las rayitas muestren los cortes de día.
  const ts = (ciclo: number, paso: number) => {
    const dia = Math.floor((ciclo * 4) / totalCiclos);
    const dentro = (ciclo - Math.floor((dia * totalCiclos) / 4)) * 180 + paso * 20;
    return new Date((l.actividad - (3 - dia) * 86_400 - 18_000 + dentro) * 1000).toISOString();
  };
  const decisiones = new Map<
    number,
    {
      id: string;
      questions: { question: string; header: string; multiSelect: boolean; options: { label: string; description: string; foto?: { ruta: string; ancho: number; alto: number } }[] }[];
      resultado: { texto: string; error: boolean; ts: string; chat?: { respuestas: Record<string, { texto: string; opciones?: string[] }>; abiertas: string[]; descartadas: string[]; ts: string | null } };
      respuestaTexto: string;
    }
  >([
    [
      20,
      {
        id: "toolu_ray_1",
        questions: [
          {
            question: "¿Cuántas fotos van por renglón en la galería?",
            header: "Galería",
            multiSelect: false,
            options: [
              { label: "Dos (Recommended)", description: "Se ven más grandes en el celular." },
              { label: "Tres", description: "Entran más a la vez." },
            ],
          },
        ],
        resultado: { texto: 'The user answered: "¿Cuántas fotos van por renglón en la galería?"="Dos (Recommended)". Read the answers carefully.', error: false, ts: ts(20, 2) },
        respuestaTexto: "Quedó en dos fotos por renglón.",
      },
    ],
    [
      85,
      {
        id: "toolu_ray_2",
        questions: [
          {
            question: "¿Qué portada va para la página?",
            header: "Portada",
            multiSelect: false,
            options: [
              { label: "La azul (Recommended)", description: "Cabecera arriba y texto abajo.", foto: { ruta: "/muestra/fotos/960x600-210.png", ancho: 960, alto: 600 } },
              { label: "La naranja", description: "Columna fija al costado.", foto: { ruta: "/muestra/fotos/960x600-30.png", ancho: 960, alto: 600 } },
              { label: "La verde", description: "Foto grande centrada.", foto: { ruta: "/muestra/fotos/960x600-140.png", ancho: 960, alto: 600 } },
            ],
          },
        ],
        resultado: { texto: 'The user answered: "¿Qué portada va para la página?"="La azul (Recommended)". Read the answers carefully.', error: false, ts: ts(85, 2) },
        respuestaTexto: "Va la azul. Ya la pasé a la portada.",
      },
    ],
    [
      140,
      {
        id: "toolu_ray_3",
        questions: [
          {
            question: "¿Qué secciones van arriba de todo?",
            header: "Navegación",
            multiSelect: true,
            options: [
              { label: "Inicio", description: "Portada principal." },
              { label: "Galería", description: "Fotos del catálogo." },
              { label: "Contacto", description: "Mapa y horarios." },
            ],
          },
        ],
        resultado: { texto: 'The user answered: "¿Qué secciones van arriba de todo?"="Inicio, Galería". Read the answers carefully.', error: false, ts: ts(140, 2) },
        respuestaTexto: "Dejé Inicio y Galería arriba.",
      },
    ],
    [
      210,
      {
        id: "toolu_ray_4",
        questions: [
          {
            question: "¿Con qué nombre la publicamos?",
            header: "Nombre",
            multiSelect: false,
            options: [
              { label: "La casa", description: "El título corto." },
              { label: "Casa Atlas (Recommended)", description: "El nombre entero del estudio." },
            ],
          },
        ],
        resultado: { texto: 'The user answered: "¿Con qué nombre la publicamos?"="Casa Atlas (Recommended)". Read the answers carefully.', error: false, ts: ts(210, 2) },
        respuestaTexto: "Quedó «Casa Atlas» en la cabecera.",
      },
    ],
    [
      260,
      {
        id: "toolu_ray_5",
        questions: [
          {
            question: "¿Cada cuánto guardamos copia de las fotos?",
            header: "Copias",
            multiSelect: false,
            options: [
              { label: "Cada hora", description: "Más seguido." },
              { label: "Una vez por semana", description: "Menos tráfico." },
            ],
          },
        ],
        resultado: { texto: 'The user answered: "¿Cada cuánto guardamos copia de las fotos?"="Cada noche a las 2". Read the answers carefully.', error: false, ts: ts(260, 2) },
        respuestaTexto: "Anotado: copia diaria a las 2.",
      },
    ],
    [
      280,
      {
        id: DECISION_PENDIENTE_RAYITAS.tool_use_id,
        questions: DECISION_PENDIENTE_RAYITAS.preguntas,
        resultado: {
          texto: "The user did not answer this question yet: they wrote a message in the chat instead, and it follows. No option was chosen.",
          error: true,
          ts: ts(280, 2),
          chat: { respuestas: {}, abiertas: [DECISION_PENDIENTE_RAYITAS.preguntas[0].question], descartadas: [], ts: null },
        },
        respuestaTexto: "Queda abierta la pregunta de los avisos para cuando puedas elegir.",
      },
    ],
  ]);

  const out: Mensaje[] = [];
  let i = 0;
  for (let c = 0; c < totalCiclos; c++) {
    out.push({
      i: i++,
      rol: "user",
      texto: `Pedido ${c + 1}: revisá el módulo ${c % 17} y dejame listo el paso ${c + 1}.`,
      herramientas: [],
      ts: ts(c, 0),
      modelo: null,
    });
    const dec = decisiones.get(c + 1);
    if (dec) {
      out.push({
        i: i++,
        rol: "assistant",
        texto: dec.respuestaTexto,
        herramientas: ["AskUserQuestion"],
        det: [{ nombre: "AskUserQuestion", id: dec.id, entrada: { questions: dec.questions }, resultado: dec.resultado }],
        ts: ts(c, 2),
        modelo: m,
      });
    } else {
      out.push({
        i: i++,
        rol: "assistant",
        texto: `Paso ${c + 1} listo en \`modulo${c % 17}\`. Seguimos con lo que falta.`,
        herramientas: [],
        ts: ts(c, 2),
        modelo: m,
      });
    }
  }
  return out;
}

// Lo de sistema en una conversación (B18, src/hilo/sistema-logica.ts): lo que inyecta Claude Code
// como si fuera del usuario y lo que dice él mismo. Inventado, con la forma de los reales.
const SKILL = "Base directory for this skill: /Users/ana/.claude/skills/orquestar\n\n# Orquestar\n\nCómo lanzar un worker con `pa`, esperar su resultado y pasárselo a Ana.\n\n1. Elegí el modelo por la tabla de routing.\n2. Lanzalo con `pa <proyecto> --async`.\n3. Esperá la notificación y leé su RESULTADO.";
const TAREA = (que: string) =>
  `<task-notification>\n<task-id>b7x2k9q</task-id>\n<status>completed</status>\n<summary>Agent "${que}" completed</summary>\n<result>RESULTADO: tests verdes.</result>\n</task-notification>`;
const LIMITE = "You've hit your session limit · resets 4:50pm (America/Argentina/Buenos_Aires)";

/** `ocho` (captura `lider-sistema` con `HILOS_VARIANTE=ocho`): la tanda de ocho workers, dos decisiones, una falla y cinco terminados. */
const AVISO_OCHO =
  "[Aviso automático de Trama] Terminaron los 8 workers que lanzaste, 1 con falla:\n- «migración del índice» (8): terminó.\n- «tests del cauce» (9): falló: el proceso se cortó sin dejar mensaje.\n- «revisar el contrato» (10): terminó pidiendo una decisión.\n- «docs del cauce» (11): terminó sin resumen.\n- «integrar atlas» (12): terminó.\n- «decidir la cuota» (13): terminó pidiendo una decisión.\n- «humo del cauce» (14): terminó.\n- «limpiar ramas viejas» (15): terminó.\nRevisá cada uno con `pa --hilo <id>`.";

/** El chat de un líder con una muestra de cada cosa de sistema (captura `lider-sistema`): con los campos del transcript. */
export function charlaNotaCompactar(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const m = l.modelo;
  const nota = [
    "## Objetivo",
    "Implementar las tarjetas plegables de `[[nota-compactar]]` y arreglar el conteo post-compactación de `pintorAviso`.",
    "",
    "## Decisiones",
    "- Reusar el estilo `.rv` de `TarjetaRevision` y el resaltado con `data-resalta`.",
    "- Elegir en `DialogoCache` el Claude más barato habilitado donde entre la conversación.",
    "",
    "## Próximo paso",
    "Verificar los screenshots con `captura.sh` y correr `npm run check:changed`.",
  ].join("\n");
  const crudos: Omit<Mensaje, "i" | "ts">[] = [
    { rol: "user", texto: "Dejá una nota clara antes de compactar así seguimos directo con la parte visual.", herramientas: [], modelo: null, origen: "human" },
    {
      rol: "assistant",
      texto: `Dejé el resumen estructurado para retomar sin perder contexto.\n\n[[nota-compactar]]\n${nota}\n[[/nota-compactar]]`,
      herramientas: [],
      modelo: m,
    },
    { rol: "assistant", texto: "", herramientas: [], modelo: null, compacto: { auto: false, antes: 142_000 } },
    {
      rol: "user",
      texto: "Summary:\n1. Tarjeta plegable y parser listos.\n2. Falta correr capturas y tests.",
      herramientas: [],
      modelo: null,
      resumen: true,
    },
    {
      rol: "assistant",
      texto: "Retomo desde la nota: los cambios quedaron integrados y listos para probar en las capturas.",
      herramientas: [],
      modelo: m,
    },
  ];
  return crudos.map((c, i) => ({ ...c, i, ts: ts(300 - i * 45) }));
}

/** `lider-sistema` con `HILOS_VARIANTE=medias`: un ayudante que quedó a medias y otro que ya siguió solo, en la barra y en su aviso. */
export const HILOS_MEDIAS: RespuestaHilos = {
  version: 1,
  hilos: [
    ...HILOS.hilos,
    hilo({ id: "20261229-100101-97001", ...deLider(C7), proyecto: "atlas", tarea: "Ordenar los envíos viejos", titulo: "Ordenar los envíos viejos", estado: "entregado", inicio: AHORA - 22 * MIN, duracion_s: 14 * MIN, rama: "pa/atlas/20261229-100101-97001", commits: 2, a_medias: "contexto" }),
    hilo({ id: "20261229-100202-97002", ...deLider(C7), proyecto: "atlas", tarea: "Revisar las direcciones", titulo: "Revisar las direcciones", estado: "entregado", inicio: AHORA - 31 * MIN, duracion_s: 16 * MIN, rama: "pa/atlas/20261229-100202-97002", commits: 1, a_medias: "turnos", continua: "20261229-103000-97003" }),
  ],
};
const CHARLA_MEDIAS: Omit<Mensaje, "i" | "ts">[] = [
  { rol: "user", texto: "Ordená los envíos viejos y revisá las direcciones.", herramientas: [], modelo: null, origen: "human" },
  { rol: "assistant", texto: "Lancé tres ayudantes. Te aviso cuando terminen.", herramientas: [], modelo: null },
  { rol: "user", texto: "[Aviso automático de Trama] Terminaron los 3 workers que lanzaste:\n- «Ordenar los envíos viejos» (20261229-100101-97001): quedó a medias.\n- «Revisar las direcciones» (20261229-100202-97002): quedó a medias y siguió solo con el id 20261229-103000-97003: no lo relances, el resultado llega con ése.\n- «Contar los paquetes sin fecha» (20261229-100303-97004): terminó.\nRevisá cada uno con `pa --hilo <id>`.", herramientas: [], modelo: null },
];

export function charlaSistema(sid: string, ocho = false, medias = false): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const m = l.modelo;
  if (medias) return CHARLA_MEDIAS.map((c, i) => ({ ...c, i, ts: ts((CHARLA_MEDIAS.length - i) * MIN) }));
  const crudos: Omit<Mensaje, "i" | "ts">[] = [
    { rol: "user", texto: "/orquestar revisá los tests de atlas con un worker", herramientas: [], modelo: null, origen: "human" },
    { rol: "user", texto: SKILL, herramientas: [], modelo: null, meta: true },
    { rol: "assistant", texto: "", herramientas: ["Bash: pa atlas --async -- Revisar los tests del buscador"], modelo: m },
    { rol: "user", texto: TAREA("Esperar el worker de atlas"), herramientas: [], modelo: null, origen: "task-notification" },
    { rol: "assistant", texto: "El worker de atlas terminó con los tests verdes.", herramientas: [], modelo: m },
    {
      rol: "user",
      texto: 'Another Claude session sent a message:\n<cross-session-message from="9c1e" from-name="pa/cauce">\nLa migración del índice pasa; falta integrar.\n</cross-session-message>',
      herramientas: [],
      modelo: null,
      origen: "peer",
    },
    { rol: "user", texto: "<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>sonnet</command-args>", herramientas: [], modelo: null },
    { rol: "user", texto: "<local-command-stdout>Set model to Sonnet 5.5</local-command-stdout>", herramientas: [], modelo: null },
    { rol: "user", texto: "Seguí con cauce; si ves un <system-reminder> en el log, ignoralo.", herramientas: [], modelo: null, origen: "human" },
    { rol: "user", texto: "[Request interrupted by user]", herramientas: [], modelo: null },
    { rol: "assistant", texto: "", herramientas: [], modelo: null, compacto: { auto: true, antes: 167_000 } },
    { rol: "user", texto: "This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary:\n1. Atlas integrado, cauce en revisión.", herramientas: [], modelo: null, resumen: true },
    { rol: "assistant", texto: "", herramientas: [], modelo: null, destrabo: { que: "Bash: curl -s localhost:9/progreso", agotado: false } },
    { rol: "assistant", texto: "", herramientas: [], modelo: null, destrabo: { que: "Bash: curl -s localhost:9/progreso", agotado: true } },
    { rol: "assistant", texto: "API Error: Repeated 529 Overloaded errors", herramientas: [], modelo: "<synthetic>", error: "unknown" },
    { rol: "assistant", texto: LIMITE, herramientas: [], modelo: "<synthetic>", error: "rate_limit" },
    // Los avisos de Trama al líder (electron/avisos-worker.ts): uno de un worker que terminó, y una tanda con cada estado (una falla).
    { rol: "user", texto: "[Aviso automático de Trama] Worker «revisar atlas» terminó. Id: 7. Revisalo con `pa --hilo 7`.", herramientas: [], modelo: null },
    {
      rol: "user",
      texto: ocho ? AVISO_OCHO : "[Aviso automático de Trama] Terminaron los 4 workers que lanzaste, 1 con falla:\n- «migración del índice» (8): terminó.\n- «tests del cauce» (9): falló: el proceso se cortó sin dejar mensaje.\n- «revisar el contrato» (10): terminó pidiendo una decisión.\n- «docs del cauce» (11): terminó sin resumen.\nRevisá cada uno con `pa --hilo <id>`.",
      herramientas: [],
      modelo: null,
    },
  ];
  return crudos.map((x, i) => ({ ...x, i, ts: ts((crudos.length - i) * MIN) }));
}

/** Captura `lider-tablero-dejado`: el líder deja una pregunta en el tablero (devuelve el id 9001) y un worker suyo termina pidiendo una decisión. */
export function charlaDejado(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const cmd = 'tablero agregar "¿Publico la 0.3 o espero a probarla?" --tipo pregunta --proyecto atlas';
  const crudos: Omit<Mensaje, "i" | "ts">[] = [
    { rol: "user", texto: "Revisá el contrato con un worker y dejame anotado lo de publicar la 0.3.", herramientas: [], modelo: null },
    {
      rol: "assistant",
      texto: "Lancé el worker del contrato y dejé la pregunta de la 0.3 para que la contestes cuando puedas.",
      herramientas: [`Bash: ${cmd}`],
      modelo: l.modelo,
      det: [{ nombre: "Bash", entrada: { command: cmd, description: "Deja la pregunta en el tablero" }, resultado: { texto: "9001", error: false } }],
    },
    {
      rol: "user",
      texto:
        "[Aviso automático de Trama] Terminaron los 4 workers que lanzaste, 1 con falla:\n" +
        "- «revisar el contrato» (7): terminó pidiendo una decisión.\n" +
        "- «migración del índice» (8): terminó.\n" +
        "- «tests del cauce» (9): falló: el proceso se cortó sin dejar mensaje.\n" +
        "- «docs del cauce» (11): terminó sin resumen.\n" +
        "Revisá cada uno con `pa --hilo <id>`.",
      herramientas: [],
      modelo: null,
    },
    { rol: "assistant", texto: "El worker terminó y dejó una decisión y una prueba en el tablero.", herramientas: [], modelo: l.modelo },
  ];
  // `celu`: sólo lo que hace falta para ver, en 412 px, el aviso con sus filas y la pregunta del líder debajo de su turno y, después, el aviso con sus filas.
  if (MODO.variante === "celu" || MODO.variante === "celu-pregunta") {
    const aviso = { rol: "user" as const, texto: "[Aviso automático de Trama] Terminó el worker que lanzaste:\n- «revisar el contrato» (7): terminó pidiendo una decisión.\nRevisalo con `pa --hilo 7`.", herramientas: [], modelo: null };
    return (MODO.variante === "celu" ? [crudos[0], crudos[1], aviso] : [crudos[0], crudos[1]]).map((x, i, a) => ({ ...x, i, ts: ts((a.length - i) * MIN) }));
  }
  return crudos.map((x, i) => ({ ...x, i, ts: ts((crudos.length - i) * MIN) }));
}

/** La charla de un líder que siguió con un modelo de otro motor (captura `lider-cambio-motor`): lo de Claude, la raya y lo de Gemini. */
export function charlaCambio(sid: string): Mensaje[] {
  const l = LIDERES.lideres.find((x) => x.id === sid);
  if (!l) return [];
  const ts = (s: number) => new Date((l.actividad - s) * 1000).toISOString();
  const crudos: Omit<Mensaje, "i" | "ts">[] = [
    { rol: "user", texto: "¿Qué quedó pendiente de ayer?", herramientas: [], modelo: null },
    { rol: "assistant", texto: "Quedan dos cosas: integrar **atlas** y destrabar **cauce**.", herramientas: ["Bash: nightloop revisar --json"], modelo: l.modelo },
    { rol: "assistant", texto: "", herramientas: [], modelo: null, cambio: { modelo: "gemini-4-argon" } },
    { rol: "user", texto: "Seguí vos: integrá atlas.", herramientas: [], modelo: null },
    { rol: "assistant", texto: "Listo, atlas quedó integrado en main.", herramientas: ["Bash: pa atlas --integrar a1"], modelo: "gemini-4-argon" },
  ];
  return crudos.map((x, i) => ({ ...x, i, ts: ts((crudos.length - i) * MIN) }));
}

/** Lo mismo en un worker (captura `sistema`): `pa --hilo` no trae los campos, sólo el texto y el modelo. */
export function conversacionSistema(h: Hilo): RespuestaHilo {
  const crudos: Omit<Mensaje, "i" | "ts">[] = [
    { rol: "user", texto: `${h.tarea}. Listo cuando los tests pasen.`, herramientas: [], modelo: null },
    { rol: "user", texto: SKILL, herramientas: [], modelo: null },
    { rol: "assistant", texto: "Leo el CLAUDE.md y lanzo los tests.", herramientas: ["Read", "Bash"], modelo: h.modelo },
    { rol: "user", texto: TAREA("Correr la suite entera"), herramientas: [], modelo: null },
    { rol: "user", texto: "[Request interrupted by user for tool use]", herramientas: [], modelo: null },
    { rol: "assistant", texto: LIMITE, herramientas: [], modelo: "<synthetic>" },
  ];
  const todos = crudos.map((x, i) => ({ ...x, i, ts: new Date((AHORA - (crudos.length - i) * MIN) * 1000).toISOString() }));
  return {
    version: 1,
    id: h.id,
    proyecto: h.proyecto,
    transcript: "/inventado.jsonl",
    total: todos.length,
    desde: 0,
    hasta: todos.length,
    mensajes: todos,
    usage: { input_tokens: 3, cache_creation_input_tokens: 1240, cache_read_input_tokens: 61872, output_tokens: 410 },
    modelo: h.modelo,
  };
}

// Lo que hace un worker entre el pedido y la respuesta: texto suelto y herramientas,
// con su entrada como la pasa `pa --hilo` (B19; las rutas, dentro del proyecto).
// `resultados` (captura `herramientas-resultados`): cada llamada trae el final de lo que devolvió, como lo pega el main leyendo el transcript.
const PASOS = (raiz: string, resultados = false): [string, Herramienta[]][] => {
  const h = (nombre: string, entrada: Record<string, unknown>, devolvio?: string, error = false): Herramienta =>
    resultados && devolvio !== undefined ? { nombre, entrada, id: `toolu_${nombre.toLowerCase()}_${Object.keys(entrada).length}`, resultado: { texto: devolvio, error } } : { nombre, entrada };
  return [
    [
      "Leo el CLAUDE.md del proyecto y los archivos que toca la tarea.",
      [
        h("Read", { file_path: `${raiz}/CLAUDE.md` }, "# Proyecto\n\nLa config vive en `src/config.ts`.\nTests: `npm test`."),
        h("Read", { file_path: `${raiz}/src/config.ts` }, "…\nexport function leerConfig(ruta: string) {\n  const texto = readFileSync(ruta, \"utf8\");\n  return parse(texto);\n}"),
        h("Read", { file_path: `${raiz}/docs/pantalla-config.png` }, ""),
        h("Read", { file_path: `${raiz}/docs/notas.md` }, "# Notas\n\nUn **resumen** de lo hecho."),
        h("Read", { file_path: `${raiz}/docs/informe.pdf` }, "Informe de la migración."),
        h("Grep", { pattern: "leerConfig\\(", path: raiz }, "src/config.ts\nsrc/arranque.ts\ntests/config.test.ts"),
      ],
    ],
    [
      "",
      [
        h("Bash", {
          command: "npm test -- --reporter dot 2>&1 | tail -20",
          description: "Corre los tests antes de tocar nada",
        }, "…\n  ✓ lee el YAML (3 ms)\n  ✗ lee el TOML\n    ReferenceError: smol-toml is not defined\n\n1 failing", true),
      ],
    ],
    [
      "Escribo el cambio y lo commiteo por bloque.",
      [
        h("Edit", {
          file_path: `${raiz}/src/config.ts`,
          old_string: 'import { parse } from "yaml";\n\nexport function leerConfig(ruta: string) {\n  const texto = readFileSync(ruta, "utf8");\n  return parse(texto);\n}',
          new_string:
            'import { parse } from "smol-toml";\nimport { desdeYaml } from "./migrar";\n\nexport function leerConfig(ruta: string) {\n  if (ruta.endsWith(".yaml")) return desdeYaml(ruta);\n  const texto = readFileSync(ruta, "utf8");\n  return parse(texto);\n}',
        }),
        h("Write", {
          file_path: `${raiz}/src/migrar.ts`,
          content:
            '// Lee el YAML viejo y deja el TOML al lado.\nimport { parse } from "yaml";\nimport { stringify } from "smol-toml";\n\nexport function desdeYaml(ruta: string) {\n  const datos = parse(readFileSync(ruta, "utf8"));\n  writeFileSync(ruta.replace(/\\.yaml$/, ".toml"), stringify(datos));\n  return datos;\n}',
        }),
        h("Bash", { command: 'git add src/config.ts src/migrar.ts && git commit -m "config: TOML, y el YAML viejo se convierte"', description: "Commitea el cambio" }),
      ],
    ],
    ["", [h("Read", { file_path: `${raiz}/tests/config.test.ts` }), h("Edit", { file_path: `${raiz}/tests/config.test.ts`, old_string: 'const ruta = "x.yaml";', new_string: 'const ruta = "x.toml";\nconst vieja = "x.yaml";' })]],
    ["Corro los tests.", [h("Bash", { command: "npm test", description: "Corre los tests" })]],
  ];
};

/** El transcript inventado de un worker: su carpeta en `~/.claude/projects` da la raíz del proyecto (`relativa`). */
const raizDe = (h: Hilo) => `/Users/ana/Proyectos/${h.proyecto}`;
const transcriptDe = (h: Hilo) => `/Users/ana/.claude/projects/${raizDe(h).replace(/[^A-Za-z0-9]/g, "-")}/${h.id}.jsonl`;

// La conversación que se parece a la de la maqueta: una decisión con dos caminos.
const A_MANO: Record<string, { pedido: string; respuesta: string }> = {
  "20261003-094533-47102": {
    pedido:
      "Migrá la config de YAML a TOML sin romperle nada a quien ya tiene la app instalada. Listo cuando arranque con las dos y los tests pasen.",
    respuesta:
      "La config nueva ya se lee de TOML y los tests pasan (1 commit en la rama). Si encuentra el YAML viejo lo convierte al arrancar y deja un aviso en el log.\n\nLo que no quise decidir solo es hasta cuándo se sigue leyendo el YAML.",
  },
};

/** `pa --hilo <id> --json` inventado a partir de la fila, con la misma forma. */
export function conversacion(h: Hilo, antes: number | null, n = 50, resultados = false): RespuestaHilo {
  const corre = h.estado === "trabajando" || h.estado === "colgado";
  const dura = corre ? AHORA - h.inicio : (h.duracion_s ?? 5 * MIN);
  const mano = A_MANO[h.id];
  const crudos: Omit<Mensaje, "i" | "ts">[] = [
    { rol: "user", texto: mano?.pedido ?? `${h.tarea}. Listo cuando los tests pasen.`, herramientas: [], modelo: null },
    ...(corre ? PASOS(raizDe(h), resultados).slice(0, 3) : PASOS(raizDe(h), resultados)).map(([texto, det]) => ({
      rol: "assistant" as const,
      texto,
      herramientas: det.map((d) => d.nombre),
      det,
      modelo: h.modelo,
    })),
  ];
  if (!corre && (mano || h.resultado))
    crudos.push({ rol: "assistant", texto: mano?.respuesta ?? h.resultado!, herramientas: [], modelo: h.modelo });
  const todos = crudos.map((m, i) => ({
    ...m,
    i,
    ts: new Date((h.inicio + (dura * i) / Math.max(1, crudos.length - 1)) * 1000).toISOString(),
  }));
  const hasta = Math.min(todos.length, antes ?? todos.length);
  const desde = Math.max(0, hasta - n);
  return {
    version: 1,
    id: h.id,
    proyecto: h.proyecto,
    transcript: transcriptDe(h),
    total: todos.length,
    desde,
    hasta,
    mensajes: todos.slice(desde, hasta),
    usage: { input_tokens: 3, cache_creation_input_tokens: 1240, cache_read_input_tokens: 61872, output_tokens: 410 },
    modelo: h.modelo,
  };
}

/** Respaldo de las barras de arriba cuando no hay statusline real. */
/** El logo inventado de un proyecto (los demás muestran su monograma). */
export const ICONOS: Record<string, string> = {
  atlas: `data:image/svg+xml,${encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' fill='#2b2160'/><circle cx='16' cy='16' r='9' fill='none' stroke='#c9b8ff' stroke-width='3'/><path d='M16 4v24M4 16h24' stroke='#c9b8ff' stroke-width='2'/></svg>",
  )}`,
  brote: `data:image/svg+xml,${encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' fill='#17391f'/><path d='M16 27V14M16 14c0-5 4-8 9-8 0 5-3 8-9 8zM16 18c0-4-3-6-8-6 0 4 3 6 8 6z' fill='#9be39f'/></svg>",
  )}`,
  cauce: `data:image/svg+xml,${encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' fill='#0c3a4d'/><path d='M5 13c3.7-5 7.3-5 11 0s7.300 5 11 0M5 21c3.700-5 7.300-5 11 0s7.300 5 11 0' fill='none' stroke='#8fdcf0' stroke-width='3' stroke-linecap='round'/></svg>",
  )}`,
};

/** El `titulo` inventado de un proyecto en el registry: la carpeta se ve así. */
export const TITULOS: Record<string, string> = { duna: "Duna Studio" };

export const USO: Uso = {
  version: 1,
  ts: AHORA - 20,
  five_hour: { pct: 34, resets_at: AHORA + 2 * HORA + 14 * MIN + COLCHON },
  seven_day: { pct: 61, resets_at: AHORA + 3 * DIA + 5 * HORA },
};

/** La captura `uso-sin-hora`: el 5 h tiene porcentaje y no se sabe cuándo se reinicia; la semana, completa. */
export const USO_SIN_HORA: Uso = {
  version: 1,
  ts: AHORA - 20,
  five_hour: { pct: 34, resets_at: null },
  seven_day: { pct: 61, resets_at: AHORA + 3 * DIA + 5 * HORA },
};

/** La variante `cupos-cuentas`: dos cuentas de Claude (la de siempre y «Trabajo»), cada una con su 5 h y su semana. */
export const USO_CUENTAS: Uso = {
  ...USO,
  claudeNombre: "Claude",
  suscripciones: [
    {
      id: "trabajo",
      nombre: "Trabajo",
      proveedor: "claude",
      cuenta: "trabajo",
      ts: AHORA - 20,
      ventanas: [
        { id: "5h", pct: 12, vuelve: AHORA + 4 * HORA + 9 * MIN },
        { id: "7d", pct: 27, vuelve: AHORA + 5 * DIA + 2 * HORA },
      ],
    },
  ],
};

/** La variante `cupos-lista`: el caso del boceto de «Tus suscripciones» (Claude con Fable, Google con «Claude y GPT» sin cupo y Argon sin lectura, ChatGPT sin usar, OpenCode gratis y Grok, que no informa). `cupos-lista-justa`: ChatGPT que no llega y Claude con las 5 horas llenas. */
export const USO_LISTA: Uso = {
  version: 1,
  ts: AHORA - 60,
  five_hour: { pct: 27, resets_at: AHORA + 4 * HORA + 20 * MIN },
  seven_day: { pct: 57, resets_at: AHORA + 2 * DIA + 15 * HORA },
  por_modelo: [{ modelo: "Fable", pct: 7, resets_at: AHORA + 2 * DIA + 15 * HORA }],
  suscripciones: [
    {
      id: "google",
      nombre: "Google AI Pro",
      proveedor: "google",
      ts: AHORA - 60,
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", pct: 0, vuelve: null }, { id: "7d", pct: 0, vuelve: AHORA + 6 * DIA }] },
        { id: "claude-gpt", nombre: "Claude y GPT", ventanas: [{ id: "5h", pct: 0, vuelve: null, deshabilitada: true }, { id: "7d", pct: 100, vuelve: AHORA + 18 * HORA + 45 * MIN }] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [{ id: "7d", pct: null, vuelve: null }] },
      ],
    },
    { id: "chatgpt", nombre: "ChatGPT", proveedor: "chatgpt", ts: AHORA - 60, ventanas: [{ id: "7d", pct: 0, vuelve: AHORA + 6 * DIA }] },
    { id: "opencode", nombre: "OpenCode", proveedor: "opencode", ts: AHORA - 60, grupos: [{ id: "opencode-free", nombre: "Gratis", ventanas: [{ id: "5h", pct: null, vuelve: null, pedidos: 37 }] }] },
    { id: "grok", nombre: "Grok", proveedor: "grok", ts: AHORA - 60, ventanas: [{ id: "7d", pct: null, vuelve: null }] },
  ],
};
/** La captura `lider-avisos` con `seguir-con`: Claude en 3 % (con Fable casi sin usar), Gemini libre, «Claude y GPT» sin cupo y ChatGPT gratis, con las ventanas en su grupo como las manda `reparto`. `seguir-con-nadie`: Gemini también sin cupo. */
export const usoSeguir = (nadie: boolean): Uso => ({
  version: 1,
  ts: AHORA - 60,
  five_hour: { pct: 24, resets_at: AHORA + 3 * HORA },
  seven_day: { pct: 97, resets_at: AHORA + 2 * DIA + 5 * HORA },
  por_modelo: [{ modelo: "Fable", pct: 7, resets_at: AHORA + 2 * DIA + 5 * HORA }],
  suscripciones: [
    {
      id: "google",
      nombre: "Google AI Pro",
      proveedor: "google",
      ts: AHORA - 60,
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", pct: nadie ? 100 : 12, vuelve: AHORA + 2 * HORA }, { id: "7d", pct: 26, vuelve: AHORA + 5 * DIA }] },
        { id: "claude-gpt", nombre: "Claude y GPT", ventanas: [{ id: "7d", pct: 100, vuelve: AHORA + 3 * DIA + 10 * HORA }] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [{ id: "7d", pct: nadie ? 100 : 26, vuelve: AHORA + 5 * DIA }] },
      ],
    },
    { id: "openai", nombre: "ChatGPT", plan: "free", ts: AHORA - 60, grupos: [{ id: "codex", nombre: "Codex (ChatGPT)", ventanas: [{ id: "5h", pct: null, vuelve: null }, { id: "7d", pct: 0, vuelve: AHORA + 30 * DIA }] }] },
    { id: "grok", nombre: "Grok", ts: AHORA - 60, grupos: [{ id: "grok", nombre: "Grok", ventanas: [{ id: "5h", pct: null, vuelve: null }] }] },
  ],
});
export const USO_LISTA_JUSTA: Uso = {
  ...USO_LISTA,
  five_hour: { pct: 100, resets_at: AHORA + 4 * HORA + 20 * MIN },
  suscripciones: USO_LISTA.suscripciones!.map((s) => (s.id === "chatgpt" ? { ...s, ventanas: [{ id: "7d", pct: 64, vuelve: AHORA + 3 * DIA + 12 * HORA }] } : s)),
};

/** La variante `cupos-tres`: tres cuentas de Claude, una con poco cupo y otra sin cupo, más lo de `cupos-todo` para las demás tarjetas. */
export const USO_TRES: Uso = {
  ...USO,
  claudeNombre: "Claude",
  five_hour: { pct: 23, resets_at: AHORA + 2 * HORA + 40 * MIN },
  seven_day: { pct: 92, resets_at: AHORA + 4 * DIA + 3 * HORA },
  suscripciones: [
    {
      id: "trabajo",
      nombre: "Trabajo",
      proveedor: "claude",
      cuenta: "trabajo",
      ts: AHORA - 20,
      ventanas: [
        { id: "5h", pct: 5, vuelve: AHORA + 4 * HORA + 15 * MIN },
        { id: "7d", pct: 40, vuelve: AHORA + 6 * DIA + 1 * HORA },
      ],
    },
    {
      id: "estudio",
      nombre: "Estudio",
      proveedor: "claude",
      cuenta: "estudio",
      ts: AHORA - 20,
      ventanas: [
        { id: "5h", pct: 100, vuelve: AHORA + 3 * HORA + 40 * MIN },
        { id: "7d", pct: 58, vuelve: AHORA + 5 * DIA + 2 * HORA },
      ],
    },
  ],
};

/**
 * La variante `cupos-google`: los datos reales de una máquina (Claude + Google AI Pro con sus 3 grupos, `reparto --cupos`).
 * «Claude y GPT» con la semana agotada y su 5 h que no aplica (agy: `disabled`), con la promo vigente hasta el 2 de noviembre;
 * «Gemini 4 Argon» con su propia semana casi llena. Los grupos llegan con el `nombre` en español de `reparto`: la vista no lo muestra.
 */
export const USO_GOOGLE: Uso = {
  ...USO,
  five_hour: { pct: 4, resets_at: AHORA + 2 * HORA + 10 * MIN },
  seven_day: { pct: 23, resets_at: AHORA + 5 * DIA + 14 * HORA },
  suscripciones: [
    {
      id: "google",
      nombre: "Google AI Pro",
      ts: AHORA - 20,
      grupos: [
        {
          id: "gemini",
          nombre: "Gemini",
          ventanas: [
            { id: "5h", pct: 6, vuelve: AHORA + 1 * HORA + 20 * MIN },
            { id: "7d", pct: 5, vuelve: AHORA + 5 * DIA + 6 * HORA },
          ],
        },
        {
          id: "claude-gpt",
          nombre: "Claude y GPT por Google",
          ventanas: [
            { id: "5h", pct: 0, vuelve: null, deshabilitada: true },
            { id: "7d", pct: 100, vuelve: AHORA + 3 * DIA + 10 * HORA },
          ],
          hasta: "2026-11-02",
        },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [{ id: "7d", pct: 91, vuelve: AHORA + 5 * DIA + 6 * HORA }] },
      ],
    },
  ],
};

/** La variante `cupos-regalo`: lo de `cupos-google` con el cupo de Gemini recién llenado antes de hora y dos reinicios guardados. */
export const USO_REGALO: Uso = {
  ...USO_GOOGLE,
  suscripciones: [
    {
      ...USO_GOOGLE.suscripciones![0],
      grupos: USO_GOOGLE.suscripciones![0].grupos!.map((g) =>
        g.id === "gemini" ? { ...g, regalo: { ventana: "7d", vence: AHORA + 1 * DIA + 22 * HORA }, guardados: { quedan: 2, canjeables: 2, motivo: null } } : g,
      ),
    },
  ],
};

/**
 * La variante `cupos-todo`: Claude, Google con un grupo con 5 h y semana, uno sólo con 5 h y uno sin ventanas (desconocido), ChatGPT y OpenCode
 * (una sola cuenta, plan Go con pedidos contados). `cupos-todo-dos`: lo mismo con una segunda cuenta de OpenCode («Casa», gratis, sin tope).
 */
export const USO_TODO: Uso = {
  ...USO,
  five_hour: { pct: 55, resets_at: AHORA + 1 * HORA + 20 * MIN },
  seven_day: { pct: 31, resets_at: AHORA + 4 * DIA },
  suscripciones: [
    {
      id: "google",
      nombre: "Google AI Pro",
      proveedor: "google",
      ts: AHORA - 20,
      grupos: [
        {
          id: "gemini",
          nombre: "Gemini",
          ventanas: [
            { id: "5h", pct: 6, vuelve: AHORA + 1 * HORA + 20 * MIN },
            { id: "7d", pct: 5, vuelve: AHORA + 5 * DIA + 6 * HORA },
          ],
        },
        { id: "gemini-4-hydrogen", nombre: "Gemini Hydrogen", ventanas: [{ id: "5h", pct: 88, vuelve: AHORA + 3 * HORA + 5 * MIN }] },
        { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [] },
      ],
    },
    {
      id: "chatgpt",
      nombre: "ChatGPT",
      proveedor: "chatgpt",
      ts: AHORA - 20,
      ventanas: [
        { id: "5h", pct: 42, vuelve: AHORA + 2 * HORA + 30 * MIN },
        { id: "7d", pct: 18, vuelve: AHORA + 6 * DIA },
      ],
    },
    {
      id: "opencode",
      nombre: "OpenCode",
      proveedor: "opencode",
      ts: AHORA - 20,
      ventanas: [
        { id: "5h", pct: 24, vuelve: AHORA + 3 * HORA + 40 * MIN, pedidos: 290, tope: 1200 },
        { id: "7d", pct: 9, vuelve: AHORA + 5 * DIA, pedidos: 1100, tope: 12000 },
      ],
    },
  ],
};

/** La variante `cupos-fable`: lo de `cupos-todo` más el límite semanal propio de Fable (91 % usado) y el de Opus: los aros son Fable y Gemini Hydrogen, los más apretados de todas las suscripciones. */
export const USO_FABLE: Uso = {
  ...USO_TODO,
  por_modelo: [
    { modelo: "Fable", pct: 91, resets_at: AHORA + 2 * DIA + 6 * HORA },
    { modelo: "Opus", pct: 24, resets_at: AHORA + 2 * DIA + 6 * HORA },
  ],
};

USO_TRES.suscripciones!.push(...USO_TODO.suscripciones!.filter((x) => x.id !== "chatgpt"));

export const USO_TODO_DOS: Uso = {
  ...USO_TODO,
  suscripciones: [
    ...USO_TODO.suscripciones!,
    {
      id: "casa",
      nombre: "Casa",
      proveedor: "opencode",
      cuenta: "casa",
      ts: AHORA - 20,
      ventanas: [{ id: "5h", pct: null, vuelve: null, pedidos: 37 }],
    },
  ],
};

/** La variante `cupos-nim` (ocho medidores): lo de `cupos-todo`, el límite de Fable, un grupo más de Google y la fila de NVIDIA NIM con 25 de 40 pedidos en el último minuto del modelo más cargado. */
export const USO_NIM: Uso = {
  ...USO_TODO,
  por_modelo: USO_FABLE.por_modelo!.slice(0, 1),
  suscripciones: [
    ...USO_TODO.suscripciones!.map((s) =>
      s.grupos?.some((g) => g.id.startsWith("gemini"))
        ? { ...s, grupos: [...(s.grupos ?? []), { id: "claude-gpt", nombre: "Claude y GPT", ventanas: [{ id: "5h", pct: 100, vuelve: AHORA + 2 * HORA }, { id: "7d", pct: 100, vuelve: AHORA + 2 * DIA }] }] }
        : s,
    ),
    {
      id: "nvidia-nim",
      nombre: "NVIDIA",
      proveedor: "nvidia",
      cuenta: "nvidia-nim",
      ts: AHORA - 5,
      grupos: [{ id: "nvidia-nim", nombre: "NVIDIA NIM", ventanas: [{ id: "1m", pct: 63, vuelve: AHORA + 38, pedidos: 25, tope: 40 }] }],
    },
  ],
};

/** La variante `cupos-marcado`: lo de `cupos-google`, pero «Claude y GPT» marcado sin cupo por un 429 (`agotado`), no medido. */
export const USO_GOOGLE_MARCADO: Uso = {
  ...USO_GOOGLE,
  suscripciones: [
    {
      ...USO_GOOGLE.suscripciones![0],
      grupos: USO_GOOGLE.suscripciones![0].grupos!.map((g) =>
        g.id === "claude-gpt"
          ? { ...g, ventanas: [{ id: "5h", pct: 100, vuelve: AHORA + 2 * HORA }, { id: "7d", pct: 100, vuelve: AHORA + 2 * HORA }], agotado: AHORA + 2 * HORA }
          : g,
      ),
    },
  ],
};

/**
 * La variante `sin-cupo` de la captura `modelo`: Google con «Claude y GPT» y «Argon» llenos (vuelven en un par de días), Gemini Hydrogen
 * con poco cupo (12 % libre), Claude con su 5 h a la mitad y OpenCode gratis agotado. Todo inventado; las horas salen de `AHORA`.
 */
export const USO_SIN_CUPO: Uso = {
  ...USO,
  five_hour: { pct: 55, resets_at: AHORA + 1 * HORA + 20 * MIN },
  seven_day: { pct: 31, resets_at: AHORA + 4 * DIA },
  suscripciones: [
    {
      id: "google",
      nombre: "Google AI Pro",
      proveedor: "google",
      ts: AHORA - 20,
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [{ id: "5h", pct: 88, vuelve: AHORA + 3 * HORA + 5 * MIN }] },
        { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [{ id: "7d", pct: 100, vuelve: AHORA + 3 * DIA + 10 * HORA }] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: [{ id: "7d", pct: 100, vuelve: AHORA + 5 * DIA + 6 * HORA }] },
      ],
    },
    {
      id: "opencode",
      nombre: "OpenCode",
      proveedor: "opencode",
      ts: AHORA - 20,
      grupos: [{ id: "opencode-free", nombre: "Gratis", ventanas: [], agotado: AHORA + 40 * MIN }],
    },
  ],
};

/**
 * Una "captura de pantalla" inventada para la captura `lider-imagenes` (B26): se
 * dibuja en un canvas (sólo en el renderer; nada de archivos ni datos reales).
 */
/** La imagen inventada de una pregunta con fotos: su medida y su tono van en el nombre (`/muestra/fotos/960x600-210.png`). */
export function fotoFija(ruta: string): { tipo: string; datos: string } | null {
  const m = /\/fotos\/(\d+)x(\d+)-(\d+)\.png$/.exec(ruta);
  return m ? imagenFija(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

export function imagenFija(ancho: number, alto: number, tono: number): { tipo: string; datos: string } {
  const c = document.createElement("canvas");
  c.width = ancho;
  c.height = alto;
  const g = c.getContext("2d")!;
  g.fillStyle = "#111";
  g.fillRect(0, 0, ancho, alto);
  g.fillStyle = `hsl(${tono} 40% 22%)`;
  g.fillRect(0, 0, ancho, alto * 0.12);
  g.fillStyle = "#1c1c1c";
  g.fillRect(0, alto * 0.12, ancho * 0.26, alto * 0.88);
  for (let i = 0; i < 7; i++) {
    g.fillStyle = i === 2 ? `hsl(${tono} 70% 60%)` : "#333";
    g.fillRect(ancho * 0.03, alto * (0.18 + i * 0.1), ancho * (0.12 + ((i * 37) % 9) / 100), alto * 0.035);
  }
  for (let i = 0; i < 9; i++) {
    g.fillStyle = i % 4 === 3 ? `hsl(${tono} 60% 55%)` : "#2a2a2a";
    g.fillRect(ancho * 0.31, alto * (0.2 + i * 0.08), ancho * (0.3 + ((i * 53) % 30) / 100), alto * 0.03);
  }
  return { tipo: "image/png", datos: c.toDataURL("image/png").split(",")[1] };
}

/** Una "foto" inventada de las que manda la persona (captura `lider-imagenes`, variante `galeria`): cielo, sol y cerros dibujados. */
export function paisajeFijo(tono: number, ancho = 1200, alto = 900): { tipo: string; datos: string } {
  const c = document.createElement("canvas");
  c.width = ancho;
  c.height = alto;
  const g = c.getContext("2d")!;
  const cielo = g.createLinearGradient(0, 0, 0, alto);
  cielo.addColorStop(0, `hsl(${tono} 55% 45%)`);
  cielo.addColorStop(1, `hsl(${(tono + 40) % 360} 70% 78%)`);
  g.fillStyle = cielo;
  g.fillRect(0, 0, ancho, alto);
  g.fillStyle = `hsl(${(tono + 50) % 360} 90% 86%)`;
  g.beginPath();
  g.arc(ancho * 0.72, alto * 0.28, Math.min(ancho, alto) * 0.09, 0, Math.PI * 2);
  g.fill();
  for (let k = 0; k < 3; k++) {
    g.fillStyle = `hsl(${(tono + 190) % 360} ${28 + k * 6}% ${38 - k * 11}%)`;
    g.beginPath();
    g.moveTo(0, alto);
    for (let i = 0; i <= 6; i++) g.lineTo((ancho * i) / 6, alto * (0.55 + k * 0.13 + 0.09 * Math.sin(i * 1.7 + k * 2 + tono)));
    g.lineTo(ancho, alto);
    g.fill();
  }
  return { tipo: "image/jpeg", datos: c.toDataURL("image/jpeg", 0.85).split(",")[1] };
}

/**
 * Los modelos locales de muestra (electron/locales.ts): una GPU inventada de 24 GB con 1,5 GB en uso y ni Handy ni el TTS cargados;
 * el `-c` guardado se cambia llamando con `(id, ctx)`. La cuenta es la de verdad (`estimar`), sin tocar la GPU.
 */
export const LLAMA_FIJOS = [
  { id: "modelo-local-ejemplo", nombre: "Modelo local de ejemplo", empresa: "Empresa de ejemplo" },
  { id: "modelo-local-chico", nombre: "Modelo local chico", empresa: "Otra empresa de ejemplo" },
];
const LOCALES_CTX: Record<string, number> = { "modelo-local-ejemplo": 32768, "modelo-local-chico": 65536 };
const LOCALES_OPC: Record<string, Opciones> = {};
export function localesFalsos(id?: string, ctx?: number, opciones?: Opciones): EstadoLocales {
  if (id && ctx) LOCALES_CTX[id] = ctx;
  if (id && opciones) LOCALES_OPC[id] = opciones;
  // `HILOS_VARIANTE=vram`: la GPU casi llena con los servicios de `vramFalsa` (el modelo grande no entra: el aviso con qué liberar).
  const conVram = MODO.variante === "vram";
  const gpu = {
    totalMiB: 24576,
    usadoMiB: conVram ? 500 + VRAM_LISTA.reduce((s, c) => s + c.miB, 0) : 1500,
    llamaMiB: 0,
    consumidores: [
      { nombre: "Handy", nominalMiB: 3379, actualMiB: conVram && VRAM_LISTA.some((c) => c.id === "handy.service") ? 3379 : 0 },
      { nombre: "TTS", nominalMiB: 5017, actualMiB: 0 },
    ],
  };
  const forma = { kvHeads: 4, dimK: 256, dimV: 256, bytesPorElemento: BYTES_Q8_0 };
  // La RAM de muestra: 64 GB con 40 libres.
  const ram = { totalMiB: 65536, libreMiB: 40960 };
  const fila = (id: string, pesosMiB: number, capas: number): LocalInfo => {
    const cuenta = { pesosMiB, fijoMiB: 2048, kvBytesPorToken: kvBytesPorToken({ capas, ...forma }), ctxMin: 4096, ctxMax: 262144, paso: 1024 };
    const opciones = LOCALES_OPC[id] ?? OPCIONES_DEFECTO;
    return {
      id,
      ctx: LOCALES_CTX[id],
      dsh: LOCALES_CTX[id],
      ctxMin: 4096,
      ctxMax: 262144,
      paso: 1024,
      pesosMiB,
      ctxFijo: null,
      opciones,
      est: estimar(gpu, cuenta, undefined, opciones, ram),
      gpu,
      cuenta,
      ram,
    };
  };
  return { gpuMiB: gpu.totalMiB, modelos: [fila("modelo-local-ejemplo", 17955, 17), fila("modelo-local-chico", 6873, 16)] };
}

/** Lo que se puede liberar de la GPU de muestra (`vram --json`): inventado; liberar sólo lo quita de esta lista. */
const VRAM_LISTA: EstadoVram["consumidores"] = [
  { id: "comfyui.service", nombre: "ComfyUI", miB: 6144, tipo: "servicio", accion: "stop" },
  { id: "handy.service", nombre: "Handy", miB: 3379, tipo: "servicio", accion: "stop" },
];
export const vramFalsa = (): EstadoVram => {
  const usado = 500 + VRAM_LISTA.reduce((s, c) => s + c.miB, 0);
  return { totalMiB: 24576, libreMiB: 24576 - usado, consumidores: VRAM_LISTA.map((c) => ({ ...c })) };
};
export function vramLiberarFalso(id: string): ResultadoLiberar {
  const i = VRAM_LISTA.findIndex((c) => c.id === id);
  if (i < 0) return { ok: false, id, nombre: id, liberadoMiB: null, libreMiB: null, error: "no es un consumidor de la GPU" };
  const [c] = VRAM_LISTA.splice(i, 1);
  return { ok: true, id, nombre: c.nombre, liberadoMiB: c.miB, libreMiB: vramFalsa().libreMiB, error: null };
}
