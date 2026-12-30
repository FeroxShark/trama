// La muestra de «Mientras dormías» (`scripts/captura.sh dormias`, `HILOS_VARIANTE=0|1|3`, con `-tarde` si no fue de noche y `-pastilla`
// si ya se cerró). Todo inventado.
import type { EventoLider, Lider, RespuestaLideres } from "./contrato";

const HORA = 3600;
const ahora = () => Math.floor(Date.now() / 1000);

/** Desde cuándo no estaba la persona de la muestra. */
export const desdeDormias = (): number => ahora() - 9 * HORA;

const CHATS = [
  { id: "dm-carta", nombre: "Carta de otoño", modelo: "claude-opus-5-5", hace: 2, pregunta: 1 },
  { id: "dm-aviso", nombre: "Aviso a los clientes del domingo", modelo: "codex:gpt-6.2-sol", hace: 3, pregunta: 2 },
  { id: "dm-fotos", nombre: "Fotos del salón", modelo: "gemini-4-hydrogen", hace: 4, pregunta: 3 },
  { id: "dm-pagos", nombre: "Pagos de la semana", modelo: "claude-sonnet-5-5", hace: 5, pregunta: 0 },
  { id: "dm-compras", nombre: "Compras", modelo: "claude-haiku-5-5", hace: 0, pregunta: 0 },
] as const;

const cuantas = (variante: string | null) => Number(/^\d/.exec(variante ?? "")?.[0] ?? 3);

export function lideresDormias(variante: string | null): RespuestaLideres {
  const n = cuantas(variante);
  return {
    version: 1,
    lideres: CHATS.map((c): Lider => {
      const pide = c.pregunta > 0 && c.pregunta <= n;
      return {
        id: c.id,
        nombre: c.nombre,
        proyecto: "general",
        titulo: c.nombre,
        actividad: ahora() - c.hace * HORA - 60,
        creado: ahora() - 30 * HORA,
        cache_ttl_s: null,
        cache_vence: null,
        origen: "app",
        pid: 7000,
        vivo: true,
        ocupado: c.id === "dm-compras",
        ...(pide ? { pide: true, espera: { motivo: "pide" as const, desde: (ahora() - c.hace * HORA) * 1000 } } : {}),
        modelo: c.modelo,
        effort: "high",
      };
    }),
  };
}

const foto = (tono: number) => ({ ruta: `/muestra/fotos/444x768-${tono}.png`, ancho: 444, alto: 768 });

const PREGUNTAS = [
  {
    question: "¿Qué portada va en la carta de otoño?",
    header: "La carta ya tiene los doce platos. Falta la tapa.",
    multiSelect: false,
    options: [
      { label: "Hoja sobre fondo verde", description: "Más sobria.", foto: foto(150) },
      { label: "Cazuela humeante", description: "Abre el apetito.", foto: foto(25) },
    ],
  },
  {
    question: "¿A qué hora sale el aviso del domingo?",
    header: "El mensaje está escrito y la lista de contactos revisada.",
    multiSelect: false,
    options: [
      { label: "A las 9 de la mañana", description: "Antes de que armen el almuerzo." },
      { label: "A las 18", description: "Para reservar la semana que viene." },
    ],
  },
  {
    question: "¿Publico las doce fotos en la galería?",
    header: "Quedaron derechas y con la misma luz.",
    multiSelect: false,
    options: [
      { label: "Publicarlas ahora", description: "Se ven en la web enseguida." },
      { label: "Mirarlas primero", description: "Te las dejo en una carpeta." },
      { label: "Dejarlas guardadas", description: "No se publica nada." },
    ],
  },
];

/** La pregunta abierta de ese chat en la muestra, o ninguna. */
export function pendientesDormias(sid: string, variante: string | null): Extract<EventoLider, { tipo: "permiso" }>[] {
  const c = CHATS.find((x) => x.id === sid);
  if (!c || !c.pregunta || c.pregunta > cuantas(variante)) return [];
  return [{ tipo: "permiso", id: `${sid}-p`, herramienta: "AskUserQuestion", detalle: null, plan: null, preguntas: [PREGUNTAS[c.pregunta - 1]!], tool_use_id: `toolu_${sid}` }];
}
