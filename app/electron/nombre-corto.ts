// El nombre de respaldo de un chat, «tarea corta»: 2 a 4 palabras de lo que se pidió, en el idioma del pedido, sin el nombre del
// proyecto (ya se ve por el grupo) y en minúscula salvo nombres propios («panel y riel nuevos», «mic por Moonlight»,
// «Privado: modo plan»). Es una heurística local: se ve hasta que llega el del modelo (`nombre-modelo.ts`), o si no llega.
// Puro: lo prueba `tests/nombre-corto.test.ts`.
import { separarAdjuntos } from "./adjunto.ts";

const MAX_PALABRAS = 4;
const MAX_LARGO = 44;

const lista = (s: string) => new Set(s.split(" "));
/** Lo que se saca del principio: saludos, muletillas, pedidos de cortesía y artículos. */
const RELLENO = lista(
  "hola holi holis buenas buenos buen día dia días dias tardes noches che hey ey hi hello bueno ok okay okey dale listo ahora entonces también tambien además ademas " +
    "igual bien genial perfecto gracias porfa porfis claude gemini gente equipo todos quiero quisiera queria quería necesito necesitaría necesitaria me nos te se lo porque si donde dónde sabes sabés eus oye mira tipo creo estoy estaba pensando viendo intentando siento recordás recordas algo más mas muy tan difícil dificil sería seria poder podria puede quiere " +
    "gustaría gustaria encantaría podés podes puedes podrías podrias podemos tenés tenes tenemos tengo hay vamos voy habría habria que qué como cómo yo vos tu " +
    "el la los las un una unos unas al del de a y o pero así asi este esta esto ese esa eso mi mis su sus acá aca ahí ahi sí sé " +
    "please can could would you i we want need like to the an my our this that these those is are be let lets let's help with and so now also just hey there good morning afternoon evening thanks",
);
/** Los verbos de pedir: «arreglá», «hacé», «fix»… No dicen de qué se trata. */
const RAIZ =
  "arregl|hac|agreg|añad|sum|pon|sac|mir|revis|fij|prob|cre|sub|correg|mejor|cambi|segu|sig|retom|continu|busc|investig|arm|ve|cheque|actualiz|instal|configur|escrib|gener|implement|borr|quit|mov|pas|explic|decid|analiz|optimiz|rehac|limpi|integr|public|empez|abr|cerr|baj|dej|us|dec|prepar|pens|averigu|mostr|solucion|resolv|termin|sigam|seguim|continuem|retomem|agarr|dej";
const VERBO = new RegExp(`^(?:(?:${RAIZ})(?:a|á|e|é|i|í|ar|er|ir|amos|emos|imos|es|as)?(?:me|te|lo|la|le|los|las|nos|melo|mela)?|haz|hazme|fíjate|fijate|ves|veamos|ayudar|ayudame|ayudáme|dame|des|dé|digas|decime|contame|mostrame)$`);
const VERBO_EN = lista("fix add make create check review update build implement remove delete change improve investigate write set look find show tell run test debug refactor continue resume");
/** Donde empieza otra idea: lo que sigue ya no es el tema. */
const CORTE = lista("si cuando porque pero aunque mientras donde dónde así asi pues ya que when because but although while where so since if which");
/** No dejan un nombre colgando al final. */
const COLA = lista("de del la el los las un una unos unas y o e ni que en por para con sin a al se me lo su sus mi no es está esta son sea sean the an of to for and or in on with is are be my at from");
const ARTICULO = lista("el la los las un una unos unas lo the a an");
/** Sobran en cualquier lugar de un título. */
const PRONOMBRE = lista("me te se le nos esté");
const PREPOSICION = lista("por en con para sin desde de in on with for from");

const SALUDO_Y_NOMBRE = /^(?:[¡!\s]*(?:hola+|holi+|buen(?:os|as)?(?:\s+(?:d[ií]as?|tardes|noches))?|hey|che|hi|hello)(?![\p{L}\p{N}])[\s,!.:;-]*)?(?:(?:soy|me\s+llamo|mi\s+nombre\s+es|i['’]?m|i\s+am|my\s+name\s+is)\s+\p{Lu}\p{L}*[\s,!.:;-]*(?:y\s+|and\s+)?)?/iu;

const pelado = (w: string) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
const bajo = (w: string) => pelado(w).toLocaleLowerCase();
const esPropioSeguro = (w: string) => /^.+\p{Lu}/u.test(pelado(w)) || /\p{N}/u.test(w);
const empiezaEnMayuscula = (w: string) => /^\p{Lu}/u.test(pelado(w));
const esVerbo = (w: string) => VERBO.test(w) || VERBO_EN.has(w) || /[áí](?:me|te|lo|la|nos)?$/u.test(w);

/**
 * Un mensaje que armó la app y no la persona (una marca «[[…]]», el relevo de otro motor o el resumen de traspaso de «Seguir con
 * otro modelo»): no nombra un chat.
 */
export const esDeLaApp = (mensaje: string) => /^\s*(?:\[\[|# Historial|# Traspaso)/.test(mensaje);

/** El texto del pedido, sin adjuntos, pegados, código, enlaces ni rutas. "" si no es algo que haya escrito la persona. */
function limpiar(mensaje: string): string {
  let t = separarAdjuntos(mensaje).texto.trim();
  if (esDeLaApp(t) || /^\/\w+\s*$/.test(t)) return "";
  t = t
    .replace(/<pasted_content[\s\S]*?(?:<\/pasted_content[^>]*>|$)/g, " ")
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/<[^>\n]*>/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/(?:^|(?<=\s))(?:~|\.{0,2}\/|[A-Za-z]:\\)\S*/g, " ")
    .trim();
  const objetivo = /(?:^|\n)\s*(?:objetivo|goal)\s*:\s*([^\n]+)/i.exec(t)?.[1];
  return (objetivo ?? t).replace(SALUDO_Y_NOMBRE, "").slice(0, 800);
}

/** Las formas en que se puede nombrar un proyecto, de la más larga a la más corta. */
export const patronProyectos = (proyectos: readonly string[]): RegExp | null => {
  const formas = [...new Set(proyectos.flatMap((p) => [p, p.replace(/[-_]+/g, " ")]).map((p) => p.trim().toLocaleLowerCase()))]
    .filter((p) => p.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!formas.length) return null;
  return new RegExp(`(?<![\\p{L}\\p{N}_-])(?:(?:en|de|del|para|a|in|for|on|of)\\s+(?:(?:el|la|the)\\s+)?(?:(?:proyecto|repo|app|project)\\s+)?)?(?:${formas.join("|")})(?![\\p{L}\\p{N}_-])[:,]?`, "giu");
};

/** Un nombre de una frase, o `null` si no dice nada (un saludo, «seguimos»). `propios`: palabras que en el mensaje van con mayúscula a mitad de frase. */
function deFrase(frase: string, propios: ReadonlySet<string>, gritado: boolean): string | null {
  const p = frase.split(/\s+/).filter((w) => pelado(w));
  let i = 0;
  // Relleno y verbos del principio («quiero que me arregles el…»). Un «Nombre:» adelante se respeta.
  while (i < p.length && !p[i]!.endsWith(":") && (RELLENO.has(bajo(p[i]!)) || esVerbo(bajo(p[i]!)))) i++;
  // «No sé si/por qué…» es muletilla; un «no anda» es el tema.
  while (/^no s[eé]( si| por qu[eé])? /i.test(p.slice(i).join(" "))) {
    i += 2;
    while (i < p.length && (RELLENO.has(bajo(p[i]!)) || bajo(p[i]!) === "por")) i++;
  }
  const resto = p.slice(i).filter((w, k, todas) => !PRONOMBRE.has(bajo(w)) && !(bajo(w) === "lo" && /^del?$/.test(bajo(todas[k + 1] ?? ""))) && !(/^del?$/.test(bajo(w)) && bajo(todas[k - 1] ?? "") === "lo"));
  let fin = resto.length;
  for (let k = 1; k < resto.length; k++) {
    if (CORTE.has(bajo(resto[k]!)) || (bajo(resto[k]!) === "y" && esVerbo(bajo(resto[k + 1] ?? ""))) || (k >= 2 && /[,)]$/.test(resto[k - 1]!))) {
      fin = k;
      break;
    }
  }
  let w = resto.slice(0, fin);
  // Quedó una sola palabra antes del corte: se le suma el «por Moonlight» que venga después.
  if (w.length === 1) {
    const k = resto.findIndex((x, j) => j > fin && PREPOSICION.has(bajo(resto[j - 1]!)) && empiezaEnMayuscula(x));
    if (k > 0) w = [w[0]!, resto[k - 1]!, resto[k]!];
  }
  if (w.length > MAX_PALABRAS) {
    const sinArticulos = w.filter((x, k) => k === 0 || !ARTICULO.has(bajo(x)));
    w = sinArticulos.slice(0, MAX_PALABRAS);
  }
  while (w.length && (COLA.has(bajo(w.at(-1)!)) || CORTE.has(bajo(w.at(-1)!)))) w.pop();
  const palabras = w.map((x, k) => {
    const dos = x.endsWith(":") && k < w.length - 1;
    const s = pelado(x);
    const propio = !gritado && (esPropioSeguro(s) || (empiezaEnMayuscula(s) && (dos || propios.has(s.toLocaleLowerCase()))));
    return (propio ? s : s.toLocaleLowerCase()) + (dos ? ":" : "");
  });
  while (palabras.length > 2 && palabras.join(" ").length > MAX_LARGO) palabras.pop();
  const nombre = palabras.join(" ");
  const conTema = palabras.some((x) => bajo(x).length >= 2 && !RELLENO.has(bajo(x)) && !COLA.has(bajo(x)));
  return palabras.length >= 2 && conTema && nombre.length <= MAX_LARGO ? nombre : null;
}

/** El nombre corto de un mensaje, o `null` si no alcanza para nombrar nada. */
export function nombreCorto(mensaje: string, proyectos: readonly string[] = []): string | null {
  let texto = limpiar(mensaje);
  const re = patronProyectos(proyectos);
  if (re) texto = texto.replace(re, " ");
  const frases = texto.split(/\n+|(?<=[.!?…;])\s+|[¿¡]/u).map((f) => f.trim()).filter(Boolean);
  const propios = new Set<string>();
  for (const f of frases)
    for (const [k, w] of f.split(/\s+/).entries()) if (k > 0 && empiezaEnMayuscula(w)) propios.add(bajo(w));
  const letras = texto.match(/\p{L}/gu) ?? [];
  const gritado = letras.length > 8 && letras.filter((c) => c !== c.toLocaleLowerCase()).length > letras.length * 0.7;
  for (const f of frases.slice(0, 6)) {
    const n = deFrase(f.replace(/[.!?…;]+$/u, ""), propios, gritado);
    if (n) return n;
  }
  return null;
}

/** El nombre del chat: el del primer mensaje que sirva (los saludos se saltean). */
export function nombreDePedidos(mensajes: readonly string[], proyectos: readonly string[] = []): string | null {
  for (const m of mensajes) {
    const n = nombreCorto(m, proyectos);
    if (n) return n;
  }
  return null;
}
