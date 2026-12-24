// Lo que se compartió desde otra app del celular (public/compartir-sw.js lo guarda) y cómo entra en la caja de un chat.
// Puro (sin React ni DOM): lo prueba `tests/compartir.test.ts`.

/** Sin usar en este tiempo, se borra (el mismo número que `VIVE_MS` de public/compartir-sw.js). */
export const VIVE_MS = 3600_000;
/** Cuántos chats recientes se ofrecen. */
export const CHATS_MAX = 12;

export type ArchivoCompartido = { nombre: string; tipo: string; datos: Blob };
export type Compartido = {
  /** La clave con que está guardado. */
  id: string;
  cuando: number;
  titulo: string;
  texto: string;
  url: string;
  archivos: ArchivoCompartido[];
  rechazados: { nombre: string; motivo: "grande" | "muchos" }[];
  cortado: boolean;
};

export const vigente = (c: Pick<Compartido, "cuando">, ahora = Date.now()): boolean => ahora - c.cuando < VIVE_MS;

/** Lo que no se ve y se puede colar adelante: espacios, saltos, controles, de ancho cero y de dirección. */
const INVISIBLES = /^[\s\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]+/u;
/**
 * Los comienzos con que la app (o Claude) toma un mensaje por un comando (`/`) o por una tarjeta interna (`[[…]]`, `[Aviso automático…`,
 * `<task-notification>`, `# Traspaso`, mensajes de otro agente).
 */
const NO_ES_DE_LA_PERSONA = /^(?:[/[<#]|Another Claude session sent a message:|This session is being continued|Mensaje de [^\n]*\(por el MCP de Trama\)|[a-z]+ hook (?:feedback|output|error))/i;

/** Lo compartido como texto de quien lo comparte: sin invisibles adelante y, si podría tomarse por otra cosa, como cita (`> `). */
export function comoTexto(t: string): string {
  const limpio = t.replace(INVISIBLES, "");
  return NO_ES_DE_LA_PERSONA.test(limpio) ? `> ${limpio}` : limpio;
}

/**
 * El texto que va a la caja: lo compartido y, si no viene ya adentro, el link. Android suele mandar el link en `texto`. El título sólo
 * acompaña a un link (una nota o un archivo suelen traer de título el nombre) o va solo si no hay otra cosa.
 */
export function textoCompartido(c: Pick<Compartido, "titulo" | "texto" | "url" | "archivos">): string {
  const titulo = c.titulo.trim();
  const texto = c.texto.trim();
  const url = c.url.trim();
  const link = url && !texto.includes(url) ? url : "";
  const hayLink = !!link || /^https?:\/\/\S+$/i.test(texto);
  const solo = !texto && !link && !c.archivos.length;
  const encabeza = titulo && !texto.includes(titulo) && (hayLink || solo) ? titulo : "";
  return comoTexto([encabeza, texto, link].filter(Boolean).join("\n"));
}

/**
 * Lo que ya había escrito en la caja queda arriba. Menos si es un comando a medias (`/effort`): ahí va abajo, para que lo compartido no
 * le quede de argumento ni se pierda al correrlo.
 */
export function unirTexto(antes: string, nuevo: string): string {
  if (!nuevo) return antes;
  if (!antes.replace(INVISIBLES, "")) return nuevo;
  const escrito = antes.replace(/\s+$/, "");
  return escrito.replace(INVISIBLES, "").startsWith("/") ? `${nuevo}\n\n${escrito}` : `${escrito}\n\n${nuevo}`;
}

/** Los chats de la app que pueden recibir algo (tienen caja), el último usado primero. */
export function chatsParaElegir<T extends { origen: string; caido?: string | null; actividad: number }>(lideres: readonly T[]): T[] {
  return lideres
    .filter((l) => l.origen === "app" && !l.caido)
    .sort((a, b) => b.actividad - a.actividad)
    .slice(0, CHATS_MAX);
}
