import type { ChatPrivado, EstadoPrivado, ItemPrivado, PedidoPrivado, PuentePrivado } from "./tipos.ts";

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
  const falta = async () => ({ ok: false, error: "falta" } as const);
  const cerrada = { ok: false, error: "cerrada" } as const;

  return {
    estado: async () => structuredClone(estado),
    listar: async () => estado.abierta ? { ok: true, proyectos: [proyecto], chats: chats.map((c) => (variante === "plan" ? { ...c, modo: "plan" } : variante === "permiso" ? { ...c, modo: "default" } : { ...c })) } : cerrada,
    historial: async (id) => {
      if (!estado.abierta) return cerrada;
      if (!chats.some((chat) => chat.id === id)) return falta();
      return {
        ok: true,
        items: id === "inventario" ? structuredClone(inventario) : [],
        ...(id === "inventario" && pedido ? { pedidos: [structuredClone(pedido)] } : {}),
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
    modo: falta,
    effort: falta,
    permiso: falta,
    adjuntar: falta,
    transcribir: falta,
    tocar: () => {},
    vista: async (visible) => ({ ok: true, pantalla: visible && estado.abierta ? estado.pantalla : null }),
    ajustes: async () => ({ bloqueoMin: estado.bloqueoMin, pantallaNegra: false, local: null }),
    ajustar: falta,
    cambiarFrase: falta,
    modeloInfo: async () => ({
      opciones: [{ id: "qwen-local", nombre: "Qwen 3.8 sin censura" }, { id: "bonsai-local", nombre: "Bonsai 2" }],
      elegido: "qwen-local",
      nombre: "Qwen 3.8 sin censura",
      estado: variante === "cargando" ? "cargando" : "listo",
      ctx: 32768,
      usados: variante === "cargando" ? null : 12480,
      niveles: ["low", "high", "xhigh"],
      effort: "high",
    }),
    alEvento: () => () => {},
  };
}
