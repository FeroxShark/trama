import type { ChatPrivado, Consulta, EstadoPrivado, ItemPrivado, PedidoPrivado, PuentePrivado } from "./tipos.ts";

const proyecto = "general";
const chats: ChatPrivado[] = [
  { id: "inventario", titulo: "Inventario de la biblioteca", proyecto, creado: 1, tocado: 6, turnos: 2, arnes: "claude" },
  { id: "ideas", titulo: "Ideas para el taller", proyecto, creado: 2, tocado: 2, turnos: 0, arnes: "dsh" },
];

const inventario: ItemPrivado[] = [
  { t: "yo", texto: "¿Cómo puedo ordenar el inventario de la biblioteca del barrio?", ts: 1 },
  {
    t: "ev", ts: 3, e: {
      tipo: "mensaje", mid: null, modelo: null, texto: "", herramientas: ["Leer"],
      det: [{ id: "leer-inventario", nombre: "Leer", entrada: {}, resultado: { texto: "titulo,autor,tema", error: false } }],
    },
  },
  {
    t: "ev", ts: 4, e: {
      tipo: "mensaje", mid: null, modelo: null, herramientas: [], det: [],
      texto: [
        "Podés arrancar con la planilla que ya tenés y sumar dos columnas:",
        "",
        "- **Estante** para ubicar cada libro.",
        "- **Estado** para saber si está disponible o prestado.",
        "",
        "```csv",
        "titulo,autor,tema,estante,estado",
        "```",
      ].join("\n"),
    },
  },
  { t: "yo", texto: "¿Y si un libro está en reparación?", ts: 5 },
  {
    t: "ev", ts: 6, e: {
      tipo: "mensaje", mid: null, modelo: null, herramientas: [], det: [],
      texto: "Marcá **En reparación** en la misma columna y anotá la fecha en observaciones.",
    },
  },
];

const herramientasEjemplo: ItemPrivado[] = [
  { t: "yo", texto: "Revisá los títulos de inventario.csv y agregá la columna estado.", ts: 1 },
  {
    t: "ev", ts: 2, e: {
      tipo: "mensaje", mid: null, modelo: null,
      pensado: "Primero miro cuántas filas tiene el CSV y verifico que no falten separadores antes de agregar la columna estado.",
      texto: "",
      herramientas: ["Bash: wc -l inventario.csv", "Edit: /boveda/proyectos/general/inventario.csv"],
      det: [
        {
          id: "bash-1", nombre: "Bash",
          entrada: { command: "wc -l /boveda/proyectos/general/inventario.csv", description: "Cuenta las filas del inventario" },
          resultado: { texto: "14 /boveda/proyectos/general/inventario.csv", error: false },
        },
        {
          id: "edit-1", nombre: "Edit",
          entrada: {
            file_path: "/boveda/proyectos/general/inventario.csv",
            old_string: "titulo,autor,tema\nRayuela,Cortázar,novela\nFicciones,Borges,cuento",
            new_string: "titulo,autor,tema,estado\nRayuela,Cortázar,novela,disponible\nFicciones,Borges,cuento,prestado",
          },
          resultado: { texto: "ok", error: false },
        },
      ],
    },
  },
  {
    t: "ev", ts: 3, e: {
      tipo: "mensaje", mid: null, modelo: null, herramientas: [], det: [],
      texto: "Sumé la columna **estado** en `inventario.csv` con el estado inicial de cada ejemplar.",
    },
  },
];

/** Datos de sólo lectura para fotografiar la vista. */
export function puentePrivadoDeCaptura(variante: string | null = null): PuentePrivado {
  const estado: EstadoPrivado = {
    disponible: true,
    falta: [],
    existe: variante !== "crear",
    abierta: variante !== "crear" && variante !== "bloqueado",
    pantalla: null,
    bloqueoMin: 15,
  };
  const pedidos: Record<string, PedidoPrivado> = {
    permiso: { id: "p", herramienta: "Edit", texto: null, plan: null, preguntas: null,
      cambio: { archivo: "/boveda/proyectos/general/inventario.csv", antes: "titulo,autor,tema\nRayuela,Cortázar,novela", despues: "titulo,autor,tema,estado\nRayuela,Cortázar,novela,disponible" } },
    plan: { id: "p", herramienta: "ExitPlanMode", texto: null, cambio: null, preguntas: null,
      plan: "# Ordenar el inventario\n\n1. Sumar las columnas «estante» y «estado».\n2. Completar el estado de cada libro.\n3. Ordenar la planilla por tema y autor." },
    preguntas: { id: "p", herramienta: "AskUserQuestion", texto: null, cambio: null, plan: null, preguntas: [{
      question: "¿Por qué columna ordeno la planilla?", header: "Orden", multiSelect: false,
      options: [{ label: "Tema y autor", description: "Los libros del mismo tema quedan juntos." }, { label: "Título", description: "Alfabético simple." }],
    }] },
  };
  const pedido = variante ? pedidos[variante] : undefined;
  const base: Consulta = {
    id: "c", ts: 7, estado: "pendiente", modelo: null, paraQue: "No me acuerdo bien cómo se ordenan los libros con varios autores.",
    texto: "En una biblioteca chica, ¿cómo conviene ordenar en el estante los libros con varios autores?\nDame una regla corta y un ejemplo.",
  };
  const consultas: Record<string, Consulta[]> = {
    consulta: [base],
    "consulta-hecha": [
      { ...base, id: "a", ts: 2, estado: "frenada", motivo: "secreto", paraQue: "" },
      { ...base, ts: 7, estado: "respondida", modelo: "sonnet", respuesta: "Ordenalos por el **primer autor** que figura en la portada. Por ejemplo, «Borges y Bioy Casares» va en la B de Borges." },
    ],
  };
  const consulta = variante ? consultas[variante] : undefined;
  const falta = async () => ({ ok: false, error: "falta" } as const);
  const cerrada = { ok: false, error: "cerrada" } as const;

  return {
    estado: async () => structuredClone(estado),
    listar: async () => estado.abierta ? { ok: true, sinInternet: variante === "sin-internet", proyectos: [proyecto], ...(variante === "espera" ? { esperan: ["ideas"] } : pedido ? { esperan: ["inventario"] } : {}), chats: chats.map((c) => (variante === "plan" ? { ...c, modo: "plan" } : variante === "permiso" ? { ...c, modo: "default" } : { ...c })) } : cerrada,
    historial: async (id) => {
      if (!estado.abierta) return cerrada;
      if (!chats.some((chat) => chat.id === id)) return falta();
      return {
        ok: true,
        items: id === "inventario" ? structuredClone(variante === "herramientas" ? herramientasEjemplo : inventario) : [],
        ...(id === "inventario" && pedido ? { pedidos: [structuredClone(pedido)] } : {}),
        ...(id === "inventario" && consulta ? { consultas: structuredClone(consulta) } : {}),
      };
    },
    crear: falta,
    abrir: falta,
    bloquear: async () => {},
    crearProyecto: falta,
    nuevo: falta,
    enviar: falta,
    parar: async () => {},
    borrar: falta,
    renombrar: falta,
    modo: falta,
    effort: falta,
    permiso: falta,
    responderConsulta: falta,
    consultas: async () => (estado.abierta ? { ok: true, activa: true, prohibidas: ["nombre de ejemplo"], disponible: true, internet: variante !== "sin-internet" } : cerrada),
    ajustarConsultas: falta,
    adjuntar: falta,
    transcribir: falta,
    tocar: () => {},
    vista: async (visible) => ({ ok: true, pantalla: visible && estado.abierta ? estado.pantalla : null }),
    ajustes: async () => ({
      bloqueoMin: estado.bloqueoMin,
      pantallaNegra: true,
      local: "qwen-local",
      locales: [{ id: "qwen-local", nombre: "Qwen 3.8 sin censura" }, { id: "bonsai-local", nombre: "Bonsai 2" }],
    }),
    ajustar: falta,
    cambiarFrase: falta,
    modeloInfo: async () => ({
      opciones: [{ id: "qwen-local", nombre: "Qwen 3.8 sin censura" }, { id: "bonsai-local", nombre: "Bonsai 2" }],
      elegido: "qwen-local",
      nombre: "Qwen 3.8 sin censura",
      estado: variante === "cargando" ? "cargando" : "listo",
      ctx: 32768,
      usados: variante === "cargando" ? null : 12480,
      ...(variante === "cargando" ? { desde: Date.now() - 23_000 } : {}),
      niveles: ["low", "high", "xhigh"],
      effort: "high",
    }),
    // Lo que ve la barra: un turno en curso, uno terminado o algo esperando respuesta.
    alEvento: (fn) => {
      const turno = (id: string, enCurso: boolean) => fn({ tipo: "turno", id, enCurso });
      queueMicrotask(() => {
        if (variante === "trabajando") turno("ideas", true);
        if (variante === "termino") { turno("ideas", true); turno("ideas", false); }
        if (variante === "espera" || pedido) fn({ tipo: "te-espera", id: variante === "espera" ? "ideas" : "inventario", espera: true });
        if (variante === "cargando") fn({ tipo: "modelo", estado: "cargando", desde: Date.now() - 23_000 });
      });
      return () => {};
    },
  };
}
