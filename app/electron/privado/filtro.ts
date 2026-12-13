// Privado: el filtro de lo que un chat quiere consultarle a Claude (delegar.ts). Puro. Es la segunda red: la primera es que
// la persona ve el texto exacto y lo manda a mano. Ante la duda, frena.

export const TOPE_CONSULTA = 8000;

export type MotivoFiltro = "vacia" | "larga" | "raros" | "secreto" | "ruta" | "adjunto" | "prohibida";

/** El detector de secretos de Trama (cli/pa/motores/privacidad.ts `secretoEn`), que entra por acá: "" si no vio nada. */
export type Detector = (texto: string) => string;

// Lo que no se ve en pantalla (o se ve como otra cosa) y podría llevar datos escondidos en un texto de aspecto inocente.
const INVISIBLES = /(?![\n\t])[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\p{Variation_Selector}]|(?! )\p{Zs}/u;
// Relleno que empuja el resto fuera de la vista.
const RELLENO = /(?:\n[ \t]*){6,}|[ \t]{80,}/;
// Una palabra con letras latinas y cirílicas o griegas mezcladas: se lee como otra.
const MEZCLA = /(?=\p{L}*\p{Script=Latin})(?=\p{L}*\p{Script=Cyrillic})\p{L}{2,}/u;

// Lo que el detector general no mira: asignaciones con valor corto, la clave de rescate de la bóveda, JWT, tarjetas y
// usuario:clave en una URL.
const SECRETOS = [
  /(contraseñ?a|password|passwd|passphrase|frase de paso|clave|secreto?|token|api[_ -]?key|\bpin\b|\bcvv\b)["'`]?\s*[:=]\s*\S{3,}/iu,
  /(contraseñ?a|password|passwd|passphrase|clave|\bpin\b)\s+(es|is)\s+["'`]?(?=\S*[\d!$%&*#?_])\S{4,}/iu,
  /(?:[0-9a-f]{8}-){3,}[0-9a-f]{8}/i,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/,
  /(?<![\d.])(?:\d[ -]?){13,19}(?![\d.])/,
  /:\/\/[^\s/:@]+:[^\s/@]+@/,
];
const RUTA = /\/boveda\b|(?<![\w.])(?:~\/|\/home\/|\/root\/|\/run\/user\/)|(?<![\w])\.(?:ssh|aws|gnupg)\b/i;
// `@algo` al empezar una palabra: Claude Code lo lee como «adjuntá este archivo».
const MENCION = /(?<![\p{L}\p{N}])@(?=\S)/u;

const llano = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ");
const pegado = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "");

/** `true` si el texto nombra alguna palabra de la lista (sin mirar tildes, mayúsculas ni separadores entre letras). */
export function tienePalabra(texto: string, palabras: readonly string[]): boolean {
  const t = llano(texto);
  const junto = pegado(t);
  return palabras.some((p) => {
    const w = llano(p).trim();
    if (!w) return false;
    // Una palabra corta sólo cuenta entera: «ana» no tiene que frenar «ventana».
    if (w.length < 4) return new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(t);
    return t.includes(w) || (pegado(w).length >= 5 && junto.includes(pegado(w)));
  });
}

/** Por qué no puede salir este texto, o `null`. */
export function revisarConsulta(texto: string, prohibidas: readonly string[], detector: Detector): MotivoFiltro | null {
  if (!texto.trim()) return "vacia";
  if (texto.length > TOPE_CONSULTA) return "larga";
  if (INVISIBLES.test(texto) || RELLENO.test(texto) || MEZCLA.test(texto)) return "raros";
  if (tienePalabra(texto, prohibidas)) return "prohibida";
  if (RUTA.test(texto)) return "ruta";
  if (detector(texto) || SECRETOS.some((r) => r.test(texto))) return "secreto";
  if (MENCION.test(texto)) return "adjunto";
  return null;
}

/** Lo que lee el modelo cuando su consulta se frena. No dice qué palabra fue. */
export const MOTIVO_PARA_EL_MODELO: Record<MotivoFiltro, string> = {
  vacia: "the question is empty",
  larga: `the question is longer than ${TOPE_CONSULTA} characters`,
  raros: "it has invisible or look-alike characters, or long runs of blank space",
  secreto: "it looks like it contains a password, key, token, email, phone or card number",
  ruta: "it contains a private file path",
  adjunto: "it contains an @mention, which would attach a file",
  prohibida: "it mentions something the person forbade sending",
};
