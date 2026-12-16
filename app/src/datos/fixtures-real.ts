// `HILOS_VARIANTE=real` (capturas `normal`, `mision`, `lider-trabajando` y `lider-cola`, ver `MODO.real`): datos inventados con la FORMA de una barra muy
// usada, para mirar el diseño en esas condiciones y no con los fixtures chicos. 23 proyectos (10 con logo), 360 chats (uno en Calientes
// y 15 en Anteriores; el resto, terminados que sólo cuentan en la bandeja), 7 cupos, una Misión con textos largos y 68 workers
// terminados, 3 en marcha y uno en cola, 4 ramas sin integrar y un tablero con más de 99 preguntas.
import type { SesionLider } from "../../electron/sesion-lider-texto";
import type { Hilo, Lider, Mensaje, RespuestaHilos, RespuestaLideres, Uso } from "./contrato";
import { tableroFijo } from "./fixtures-tablero";

const AHORA = Math.floor(Date.now() / 1000);
const MIN = 60;
const HORA = 3600;
const DIA = 86400;
// Como en fixtures.ts: que "58 min" no cambie a los pocos segundos de abrir.
const COLCHON = 40;

const CON_LOGO = ["tramoya", "cantero", "bootloader", "invitaciones", "veleta-mapas", "huerta-casa", "faroles", "molinete", "granero", "radio-taller"];
// En el orden de la bandeja: el más reciente primero. Las iniciales repetidas (B, D, S) salen con dos letras.
const SIN_LOGO = ["bocetos", "planetas", "nidales", "mosaico", "dominio", "diario-campo", "solsticio", "shandal", "sistema", "serenata", "linterna", "telares", "bitacora"];
export const PROYECTOS_REAL: string[] = [...CON_LOGO, ...SIN_LOGO].sort();

/** Hace cuánto se movió cada proyecto (s): es el orden de la bandeja (el de los chats va aparte, con los líderes). */
const HACE: Record<string, number> = Object.fromEntries([
  ["tramoya", 0],
  ["bocetos", HORA],
  ["cantero", 2 * HORA],
  ...SIN_LOGO.slice(1).map((p, i) => [p, (3 + i) * HORA] as const),
  ...CON_LOGO.slice(2).map((p, i) => [p, 9 * DIA + i * HORA] as const),
]);

const lider = (id: string, proyecto: string, nombre: string, hace: number, p: Partial<Lider> = {}): Lider => ({
  id,
  nombre,
  proyecto,
  inferido: proyecto,
  titulo: nombre,
  actividad: AHORA - hace,
  creado: AHORA - hace - HORA,
  cache_ttl_s: HORA,
  cache_vence: AHORA - hace,
  origen: "app",
  pid: null,
  vivo: false,
  ocupado: false,
  modelo: "claude-opus-5-5",
  effort: "xhigh",
  ...p,
});

const CALIENTE = "s-real-0";

// [proyecto, título (20 a 45 letras), hace]
const ANTERIORES: [string, string, number][] = [
  ["bootloader", "cambiar cable disco sin perder el arranque", 20 * HORA],
  ["cantero", "calendario posts instagram de diciembre", 20 * HORA + 9 * MIN],
  ["serenata", "ideas de melodias para el cierre del video", 4 * DIA],
  ["invitaciones", "invitacion del cumple con la foto nueva", 4 * DIA + HORA],
  ["huerta-casa", "riego automatico de las macetas del balcon", 5 * DIA],
  ["veleta-mapas", "exportar el recorrido a un archivo liviano", 5 * DIA + HORA],
  ["sistema", "limpiar paquetes viejos y liberar disco", 6 * DIA],
  ["mosaico", "armar el collage de fotos del viaje", 6 * DIA + HORA],
  ["faroles", "presupuesto de las luces del patio", 7 * DIA],
  ["dominio", "renovar el dominio y revisar los correos", 8 * DIA],
  ["molinete", "control de entradas para la feria", 10 * DIA],
  ["telares", "catalogo de telas con precios al dia", 12 * DIA],
  ["granero", "inventario del deposito en una planilla", 15 * DIA],
  ["radio-taller", "grabar y cortar el programa del sabado", 21 * DIA],
  ["linterna", "arreglar el lector de codigos del celular", 30 * DIA],
];

export const LIDERES_REAL: RespuestaLideres = {
  version: 1,
  lideres: [
    lider(CALIENTE, "tramoya", "captura de la interfaz", 2 * MIN, { pid: 4501, vivo: true, cache_vence: AHORA + 58 * MIN + COLCHON }),
    ...ANTERIORES.map(([proyecto, nombre, hace], i) => lider(`s-real-${i + 1}`, proyecto, nombre, hace)),
  ],
};

const hilo = (p: Pick<Hilo, "id" | "proyecto" | "tarea" | "inicio"> & Partial<Hilo>): Hilo => ({
  estado: "entregado",
  modelo: "claude-sonnet-5-5",
  effort: "medium",
  origen: "app",
  jefe: null,
  jefe_id: null,
  sigue_de: null,
  en_cola: false,
  duracion_s: 4 * MIN,
  puesto: null,
  rama: null,
  commits: 0,
  decision: null,
  decision_nada: null,
  resultado: "Hecho.",
  archivado: false,
  leer: false,
  cache_ttl_s: null,
  cache_vence: null,
  cache_frio: null,
  cache_modelo: null,
  ...p,
});

const idDe = (n: number) => `20261201-${String(100000 + n)}-${String(10000 + n)}`;

/** Los 68 workers terminados del chat caliente; los primeros cuatro dejaron una rama sin integrar. */
const WORKERS: Hilo[] = Array.from({ length: 68 }, (_, i) =>
  hilo({
    id: idDe(i),
    proyecto: "tramoya",
    tarea: `Revisar la parte ${i + 1} de la interfaz`,
    origen: "jefe",
    jefe: "captura de la interfaz",
    jefe_id: CALIENTE,
    inicio: AHORA - (i + 2) * 9 * MIN,
    ...(i < 4 ? { estado: "listo" as const, rama: `pa/tramoya/${idDe(i)}`, commits: 2 } : {}),
  }),
);

/** Lo que completa los 360 chats: sueltos ya terminados, repartidos en los 23 proyectos. No salen en la lista, sólo en la cuenta. */
const SUELTOS: Hilo[] = Array.from({ length: 360 - LIDERES_REAL.lideres.length }, (_, i) => {
  const proyecto = PROYECTOS_REAL[i % PROYECTOS_REAL.length]!;
  return hilo({
    id: idDe(1000 + i),
    proyecto,
    tarea: `Tarea terminada ${i + 1}`,
    inicio: AHORA - HACE[proyecto]! - Math.floor(i / PROYECTOS_REAL.length) * DIA - 4 * MIN - MIN,
  });
});

// Con el formato de pa: el esfuerzo de algunos motores viene en el nombre y no en el campo aparte.
const ACTIVOS = [
  ["Barra de proyectos", "codex:gpt-6.2-sol-high", "-", 12],
  ["Contraste del vidrio", "claude-sonnet-5-5", "medium", 8],
  ["Vista del celular", "gemini-4-neon-high", "-", 5],
  ["Pruebas de la cola", "claude-opus-5-5", "xhigh", 2],
] as const;
const EN_MARCHA = ACTIVOS.map(([titulo, modelo, effort, minutos], i) => hilo({
  id: idDe(100 + i),
  tarea: `Título: ${titulo}\nObjetivo: Revisar la interfaz en la ventana de escritorio y en el celular.`,
  proyecto: "tramoya",
  origen: "jefe",
  jefe: "captura de la interfaz",
  jefe_id: CALIENTE,
  estado: "trabajando",
  resultado: null,
  duracion_s: null,
  inicio: AHORA - minutos * MIN,
  modelo,
  effort,
  ...(i === 3 ? { en_cola: true, cola_motivo: "Los 3 puestos ocupados" } : { puesto: String(i + 1) }),
}));

export const HILOS_REAL: RespuestaHilos = { version: 1, hilos: [...WORKERS, ...SUELTOS] };
export const HILOS_REAL_ACTIVOS: RespuestaHilos = { version: 1, hilos: [...EN_MARCHA, ...HILOS_REAL.hilos] };

/** La captura de Calientes muestra un chat reciente de Gemini y otro con dos workers en marcha y uno trabado. */
export const LIDERES_REAL_CALIENTES: RespuestaLideres = {
  ...LIDERES_REAL,
  lideres: [
    ...LIDERES_REAL.lideres,
    lider("s-real-reciente", "veleta-mapas", "Exportar mapas para el celular", 4 * MIN, {
      cache_ttl_s: null, cache_vence: null, vivo: true, modelo: "gemini-4-neon", effort: "high",
    }),
  ],
};
export const HILOS_REAL_CALIENTES: RespuestaHilos = {
  ...HILOS_REAL,
  hilos: [
    {
      ...EN_MARCHA[0],
      tarea: "Título: Mostrar los logos de proyecto en las tarjetas de Calientes\nObjetivo: Usar el logo en el chat y delinear las filas de los workers para que cada una se pueda identificar y abrir con un toque. Verificar el resultado en escritorio y en un celular de 412 px.",
    },
    EN_MARCHA[2],
    { ...EN_MARCHA[1], estado: "colgado" },
    ...HILOS_REAL.hilos,
  ],
};

const FORMAS = ["<circle cx='16' cy='16' r='8'/>", "<path d='M16 6l10 18H6z'/>", "<rect x='8' y='8' width='16' height='16' rx='3'/>", "<path d='M7 9h18v4h-7v13h-4V13H7z'/>", "<path d='M16 5l11 11-11 11L5 16z'/>"];
const COLORES = ["#2b2160", "#17391f", "#0c3a4d", "#f4f4f4", "#4a1d2c", "#3d3410", "#123c38", "#2f2f36", "#532a0c", "#1d2a57"];
export const ICONOS_REAL: Record<string, string> = Object.fromEntries(
  CON_LOGO.map((p, i) => [
    p,
    `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' fill='${COLORES[i]}'/><g fill='${i === 3 ? "#111111" : "#ffffff"}'>${FORMAS[i % FORMAS.length]}</g></svg>`,
    )}`,
  ]),
);

const semana = (pct: number) => ({ id: "7d", pct, vuelve: AHORA + 2 * DIA });
const cinco = (pct: number) => ({ id: "5h", pct, vuelve: AHORA + 2 * HORA });
const SIN_DATO = [
  { id: "5h", pct: null, vuelve: null },
  { id: "7d", pct: null, vuelve: null },
];

/** Los siete medidores: Claude, Fable, Gemini, Claude por Google, Argon, Codex y Free. */
export const USO_REAL: Uso = {
  version: 1,
  ts: AHORA - 20,
  five_hour: { pct: 10, resets_at: AHORA + 3 * HORA },
  seven_day: { pct: 42, resets_at: AHORA + 2 * DIA },
  por_modelo: [{ modelo: "Claude Fable", pct: 0, resets_at: AHORA + 2 * DIA }],
  suscripciones: [
    {
      id: "google",
      nombre: "Google AI Pro",
      proveedor: "google",
      ts: AHORA - 20,
      grupos: [
        { id: "gemini", nombre: "Gemini", ventanas: [cinco(0), semana(50)] },
        { id: "claude-gpt", nombre: "Claude y GPT por Google", ventanas: [cinco(0), semana(97)] },
        { id: "gemini-4-argon", nombre: "Gemini 4 Argon", ventanas: SIN_DATO },
      ],
    },
    { id: "chatgpt", nombre: "ChatGPT", proveedor: "chatgpt", ts: AHORA - 20, ventanas: [semana(95)] },
    { id: "opencode", nombre: "OpenCode", proveedor: "opencode", ts: AHORA - 20, grupos: [{ id: "opencode-free", nombre: "OpenCode Free", ventanas: SIN_DATO }] },
  ],
};

// Dos textos de 350 letras: lo que anota un líder cuando mete todo en una tarea.
const TAREA_1 =
  "Ronda de rediseño en la app: tanda 2 = panel de la derecha (usa la marca de cada modelo), bandeja de logos de proyectos en la columna, uso en siete medidores; tanda 3 = chats calientes con sus workers anidados, preguntas como tarjeta, cola plana y capsulas en la caja; tanda 4 = asomar, convenciones, auditoria, tests completos y capturas reales para mostrar";
const TAREA_2 =
  "Despues de la ultima tanda: integrar las ramas, correr los dos chequeos de tipos, el build, las pruebas sin ventana y la suite completa, pedir una auditoria de solo lectura, sacar las capturas finales de la vista normal, el panel, la cola y el contexto, ensenarlas, y publicar la version nueva solo cuando haya un visto bueno explicito y por escrito de ambos";

export function sesionReal(ahora: number): SesionLider {
  const cerrado = ahora - 11 * MIN;
  return {
    objetivo: "",
    objetivoEn: null,
    pendientes: [TAREA_1, TAREA_2].map((texto, i) => ({ n: i + 1, hecho: true, texto, tablero: null, cerrado })),
    integrado: [],
    hecho: [],
  };
}

const PREGUNTA = "Elegir si los proyectos aparecen al lado de los chats, arriba o en el selector que va junto al buscador de hilos";

/** El tablero de `tableroFijo` con otra «Espera del dueño»: una pregunta de este chat, 9 más de su proyecto y 110 de otros (el pie dice 99+). */
export function tableroReal(ahora: number): unknown {
  const iso = (ms: number) => new Date(ms).toISOString();
  const t = tableroFijo(ahora) as { vista: { columnas: Record<string, unknown[]> } };
  const pregunta = (n: number, proyecto: string, titulo: string, hace: number, clave = "") => ({
    id: 9000 + n,
    columna: "espera-dueno",
    tipo: "pregunta",
    proyecto,
    titulo,
    titulo_simple: titulo,
    detalle: "",
    prueba: "",
    origen: "pa",
    clave,
    head: null,
    cerrado: null,
    hasta: null,
    creado: iso(ahora - hace),
    tocado: iso(ahora - hace),
  });
  t.vista.columnas["espera-dueno"] = [
    pregunta(0, "tramoya", PREGUNTA, 5 * MIN * 1000, `pa:${WORKERS[0]!.id}`),
    ...Array.from({ length: 9 }, (_, i) => pregunta(1 + i, "tramoya", `Decidir el detalle ${i + 1} de la columna`, (3 * DIA + i * HORA) * 1000)),
    ...Array.from({ length: 110 }, (_, i) => pregunta(100 + i, SIN_LOGO[i % SIN_LOGO.length]!, `Decidir la pregunta ${i + 1}`, (4 * DIA + i * HORA) * 1000)),
  ];
  return t;
}

/** La conversación del chat caliente: el final de una publicación, con lista. */
export function charlaReal(imagenes: Mensaje["imagenes"]): Mensaje[] {
  const m = "claude-opus-5-5";
  const ts = (min: number) => new Date((AHORA - min * MIN) * 1000).toISOString();
  return [
    { i: 0, rol: "user", texto: "Publicá la versión cuando pasen las pruebas.", herramientas: [], ts: ts(14), modelo: null },
    { i: 1, rol: "assistant", texto: "La versión nueva está publicada y subida a los dos repositorios. Cerré el pendiente en el tablero.\n\nAhora se arman el instalador y la AppImage, más las pruebas en una máquina limpia. Te aviso cuando terminen.", herramientas: [], ts: ts(13), modelo: m },
    { i: 2, rol: "assistant", texto: "", herramientas: ["Bash: gh run list", "Bash: gh release view", "Bash: tablero listar"], ts: ts(8), modelo: m },
    { i: 3, rol: "assistant", texto: "La versión salió bien: todo terminó sin fallas.\n\n- **Publicada** con el instalador de Windows y la AppImage de Linux.\n- **Pruebas** de la rama principal y del tag, en Linux y Windows: pasaron.\n- **AppImage en una máquina limpia:** arranca.\n\nLas instaladas deberían ofrecer «Actualizar» solas.", herramientas: [], ts: ts(3), modelo: m },
    { i: 4, rol: "user", texto: "Así se ve con mi fondo y todos los proyectos. Me cuesta saber qué está trabajando.", imagenes, herramientas: [], ts: ts(2), modelo: null },
    { i: 5, rol: "assistant", texto: "Veo dónde se pierde el estado. Voy a dejarlo junto a la caja de texto y a mostrar el modelo y el tiempo de cada worker.", herramientas: [], ts: ts(1), modelo: m },
  ];
}
