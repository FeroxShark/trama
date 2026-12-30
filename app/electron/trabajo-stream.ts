// Del stream-json de un líder, lo que la ventana muestra mientras el modelo trabaja («escribe» y «salida», trabajo-tipos.ts). Con Claude
// el archivo se va leyendo de los `input_json_delta` a medio llegar; los puentes (Gemini, Codex, dsh, opencode, Grok) lo mandan entero.
// De un archivo de claves no sale contenido; del resto, con los secretos tapados. Nada de acá se guarda ni se registra: un chat privado
// no pasa por este archivo (la frontera de `privado/` no lo deja importarlo).
import { clavesMovidas } from "./archivos-secretos.ts";
import { comandoDeClaves, herramientaDeClaves, rutaDeClaves } from "./claves-herramienta.ts";
import { marcarDeClaves, reglaDeClaves } from "./lider-arma.ts";
import { comillas, listaAbierta, listaSuelta, ocultarSecretosCortado, PINTA, sinRutaDeGrep, valorAbajo, type Lista } from "./ocultar-secretos.ts";
import { TOPE_LARGO, TOPE_RENGLONES, type EventoTrabajo } from "./trabajo-tipos.ts";

/** Como mucho 8 eventos parciales por segundo. */
export const CADA_MS = 125;
/** Los renglones de la salida de un comando que se mandan. */
export const RENGLONES_SALIDA = 14;
/** Lo que se guarda de cada renglón antes de taparlo: de sobra sobre `TOPE_LARGO`, para que el recorte no parta un secreto a la vista. */
const MARGEN = 1000;
/** Renglones que tapa como mucho una lista con nombre de clave que nunca cierra. */
export const LISTA_MAX = 500;
const RUTA_MAX = 4096;
/** Cuántas herramientas sin resultado y cuántos archivos terminados se recuerdan. */
const MEMORIA_IDS = 256;

// El parser de la ventana (`mensaje` y `resultado`) usa la misma regla; no la puede importar él (la frontera de `privado/`).
reglaDeClaves(herramientaDeClaves);
export { comandoDeClaves, rutaDeClaves };

const ESCRIBEN = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const COMANDOS = new Set(["Bash", "PowerShell"]);
const INICIO_PEM = /-----BEGIN [A-Z ]*PRIVATE KEY/;
const FIN_PEM = /-----END [A-Z ]*PRIVATE KEY/;

/** El renglón como se muestra: tapado y recortado, sin partir un carácter de dos mitades. */
function mostrable(renglon: string): string {
  const s = ocultarSecretosCortado(renglon.endsWith("\r") ? renglon.slice(0, -1) : renglon);
  if (s.length <= TOPE_LARGO) return s;
  const alto = s.charCodeAt(TOPE_LARGO - 1);
  return s.slice(0, alto >= 0xd800 && alto <= 0xdbff ? TOPE_LARGO - 1 : TOPE_LARGO);
}

const sangria = (renglon: string) => {
  const s = sinRutaDeGrep(renglon);
  return s.length - s.trimStart().length;
};

/** Dónde empieza la clave: en `  - secret:`, después del guion. */
const sangriaDeClave = (renglon: string) => /^\s*(?:-\s+)*/.exec(sinRutaDeGrep(renglon))![0].length;

/** Los últimos renglones de un texto que llega de a pedazos. Memoria con tope: `TOPE_RENGLONES` de `MARGEN` caracteres. */
export class Cola {
  private lineas: string[] = [];
  private actual = "";
  /** Adentro de una clave privada (`-----BEGIN … PRIVATE KEY`): sus renglones van tapados aunque el BEGIN ya no se vea. */
  private pem = false;
  /** El renglón de arriba anunció un valor (`""`) o lo dejó abierto (su comilla): lo que sigue va tapado. */
  private abierto: string | null = null;
  /** La sangría del renglón que abrió un bloque de YAML (`token: |`): lo de abajo con más sangría va tapado. */
  private bloque: number | null = null;
  /** El bloque es una lista o un objeto (`passwords:`): también son suyos los guiones a su misma altura. */
  private guiones = false;
  /** La sangría de un `passwords:` cuyo primer valor todavía no terminó: después sigue como bloque. */
  private porAbrir: number | null = null;
  /** Una lista u objeto con nombre de clave que todavía no cerró. */
  private lista: Lista | null = null;
  /** La que dejó abierta lo guardado de un renglón más largo que `MARGEN`: el resto se lee igual, para saber si cierra. */
  private delLargo: Lista | null | undefined;
  /** Con `entera`, guarda todos los renglones y no sólo los últimos: para un archivo del disco, que ya tiene su tope de tamaño. */
  private readonly entera: boolean;

  constructor(entera = false) {
    this.entera = entera;
  }

  meter(texto: string): void {
    let desde = 0;
    for (let n = texto.indexOf("\n"); n >= 0; n = texto.indexOf("\n", desde)) {
      this.sumar(texto, desde, n);
      this.cerrar();
      if (this.entera && n - desde > MARGEN) this.mirarResto(texto.slice(desde, n));
      desde = n + 1;
    }
    this.sumar(texto, desde, texto.length);
  }

  private sumar(texto: string, desde: number, hasta: number): void {
    const cabe = MARGEN - this.actual.length;
    if (hasta <= desde) return;
    if (cabe > 0) this.actual += texto.slice(desde, Math.min(hasta, desde + cabe));
    if (this.lista) this.lista.leer(texto, desde, hasta);
    else if (hasta - desde > cabe) {
      if (this.delLargo === undefined) this.delLargo = listaAbierta(this.actual, true);
      this.delLargo?.leer(texto, desde + Math.max(cabe, 0), hasta);
    }
  }

  /** De un renglón más largo que `MARGEN`, lo que su parte no guardada deja abierto para los de abajo. */
  private mirarResto(renglon: string): void {
    const abre = renglon.search(INICIO_PEM) >= 0 ? renglon.lastIndexOf("-----BEGIN ") : -1;
    const cierra = renglon.search(FIN_PEM) >= 0 ? renglon.lastIndexOf("-----END ") : -1;
    if (abre >= 0 || cierra >= 0) this.pem = abre > cierra;
    if (this.bloque !== null || this.abierto !== null || this.lista) return;
    this.abrir(renglon.slice(-MARGEN), renglon);
  }

  /** Anota lo que `s` (el renglón o su final) deja abierto para los de abajo. */
  private abrir(s: string, renglon: string): void {
    this.lista = listaAbierta(s);
    if (this.lista) return this.lista.otroRenglon();
    const queda = valorAbajo(s);
    if (queda === "|") {
      this.bloque = sangria(renglon);
      this.guiones = false;
    } else if (queda === ":") {
      this.abierto = "";
      this.porAbrir = sangriaDeClave(renglon);
    } else this.abierto = queda;
  }

  private tapado(): string {
    const oculto = (this.pem && !INICIO_PEM.test(this.actual)) || (this.actual.trim() !== "" && (this.abierto !== null || this.enBloque() || this.enLista()));
    return oculto ? "••••" : this.actual;
  }

  private enBloque(): boolean {
    if (this.bloque === null) return false;
    const van = sangria(this.actual);
    return van > this.bloque || (this.guiones && van === this.bloque && /^\s*-(?:\s|$)/.test(sinRutaDeGrep(this.actual)));
  }

  private enLista(): boolean {
    return !!this.lista && !this.lista.ajeno(this.actual) && !this.lista.seVe(this.actual);
  }

  private seguirValor(): void {
    if (this.lista && !this.lista.ajeno(this.actual)) {
      const { fin } = this.lista;
      if (fin < 0) {
        this.lista.otroRenglon();
        if (this.lista.renglones > LISTA_MAX) this.lista = null;
        return;
      }
      // Lo que sigue al cierre puede abrir otra: `], "tokens": [`.
      this.lista = null;
      return this.abrir(this.actual.slice(fin), this.actual);
    }
    this.lista = null;
    // Con un valor pendiente, lo que cuenta es el contenido: sin la ruta que pone grep.
    const s = (this.bloque === null && this.abierto === null ? this.actual : sinRutaDeGrep(this.actual)).trim();
    if (this.bloque !== null) {
      if (s === "" || this.enBloque()) return;
      this.bloque = null;
    }
    if (this.abierto) {
      if (comillas(s, this.abierto) % 2) {
        this.abierto = null;
        this.pasarABloque();
      }
    } else if (this.abierto === "") {
      // En blanco o un comentario: el valor todavía no vino.
      if (s === "" || /^(?:\/\/|#|\/\*|\*|<!--)/.test(s)) return;
      const c = /^["'`]/.exec(s)?.[0];
      // En `passwords:` y abajo otra clave a su altura, el valor estaba vacío: no hay bloque.
      if (this.porAbrir !== null) {
        this.bloque = this.porAbrir;
        this.guiones = true;
        if (!this.enBloque()) this.porAbrir = null;
        this.bloque = null;
      }
      this.abierto = c && comillas(s, c) % 2 ? c : null;
      if (this.abierto) return;
      this.lista = listaSuelta(this.actual, this.actual.length >= MARGEN);
      if (this.lista) {
        this.lista.otroRenglon();
        this.porAbrir = null;
      } else this.pasarABloque();
    } else this.abrir(this.actual, this.actual);
  }

  /** Terminó el primer valor de un `passwords:`: los de abajo, mientras siga la sangría, también son suyos. */
  private pasarABloque(): void {
    this.bloque = this.porAbrir;
    this.guiones = true;
    this.porAbrir = null;
  }

  private cerrar(): void {
    this.lista?.terminoRenglon();
    this.delLargo?.terminoRenglon();
    this.lineas.push(this.entera ? mostrable(this.tapado()) : this.tapado());
    if (!this.entera && this.lineas.length > TOPE_RENGLONES) this.lineas.shift();
    if (INICIO_PEM.test(this.actual)) this.pem = true;
    if (FIN_PEM.test(this.actual)) this.pem = false;
    if (this.delLargo && !this.lista && this.bloque === null && this.abierto === null) {
      if (this.delLargo.fin < 0) {
        this.lista = this.delLargo;
        this.lista.otroRenglon();
      }
    } else this.seguirValor();
    this.delLargo = undefined;
    this.actual = "";
  }

  /** Lo que hay hasta ahora, listo para mandar (sin el renglón vacío del último salto). */
  renglones(): string[] {
    if (this.entera) return this.actual ? [...this.lineas, mostrable(this.tapado())] : [...this.lineas];
    const todas = this.actual ? [...this.lineas, this.tapado()] : this.lineas;
    return todas.slice(-TOPE_RENGLONES).map(mostrable);
  }

  /** Cuántos caracteres retiene (para la prueba de memoria). */
  peso(): number {
    return this.lineas.reduce((s, l) => s + l.length, this.actual.length);
  }
}

/** Dónde empiezan los últimos `n` renglones de `texto` (hasta `fin`); con una clave privada adentro hay que recorrerlo entero. */
function desdeUltimos(texto: string, n: number, fin = texto.length): number {
  if (texto.includes("PRIVATE KEY")) return 0;
  let corte = fin;
  for (let i = 0; i < n; i++) {
    corte = texto.lastIndexOf("\n", corte - 1);
    if (corte <= 0) return 0;
  }
  return corte + 1;
}

/** Lo mismo, y si puede haber una lista con nombre de clave abierta más arriba, desde donde todavía taparía. */
function desdeListas(texto: string, n: number, fin = texto.length): number {
  const corte = desdeUltimos(texto, n, fin);
  if (!corte) return 0;
  const lejos = desdeUltimos(texto, n + LISTA_MAX, fin);
  return PINTA.test(texto.slice(lejos, corte)) ? lejos : corte;
}

/** La cola de un texto entero: sólo recorre sus últimos renglones. */
export function colaDeTexto(texto: string): string[] {
  const cola = new Cola();
  // Dos más: el último salto no abre un renglón, y el primero puede necesitar el de arriba (`API_KEY =`).
  cola.meter(texto.slice(desdeListas(texto, TOPE_RENGLONES + 2)));
  return cola.renglones();
}

/** Cuánto se tapa de corrido antes de dejar pasar lo demás del programa, y cuánto en total antes de desistir. */
const CORRIDO_MS = 8;
const TAPAR_MAX_MS = 500;

/**
 * Todos los renglones de un texto, uno por uno y en su lugar, tapados y recortados como los de `Cola`. No traba: cede cada
 * `CORRIDO_MS`, y si cuesta demasiado (cientos de renglones armados para eso) da `null` y no se muestra.
 */
export async function renglonesTapados(texto: string): Promise<string[] | null> {
  const cola = new Cola(true);
  let gastado = 0;
  let empezo = performance.now();
  for (let desde = 0; desde < texto.length; ) {
    const n = texto.indexOf("\n", desde);
    const hasta = n < 0 ? texto.length : n + 1;
    cola.meter(texto.slice(desde, hasta));
    desde = hasta;
    const va = performance.now() - empezo;
    if (va < CORRIDO_MS) continue;
    gastado += va;
    if (gastado > TAPAR_MAX_MS) return null;
    await new Promise((r) => setImmediate(r));
    empezo = performance.now();
  }
  return cola.renglones();
}

type Campo = "ruta" | "viejo" | "nuevo" | null;
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", '"': '"', "\\": "\\", "/": "/" };
const ESPECIAL = /["\\]/g;

/**
 * La entrada de Write, Edit, MultiEdit o NotebookEdit a medio llegar: recorre cada pedazo una sola vez y se queda con la ruta y la cola
 * del texto viejo y del nuevo (en MultiEdit, los del cambio que se está escribiendo).
 */
export class LectorEntrada {
  ruta: string | null = null;
  viejo = new Cola();
  nuevo = new Cola();
  /** Hubo contenido nuevo desde la última vez que se miró. */
  cambio = false;
  private pila: ("{" | "[")[] = [];
  private clave = "";
  private esClave = false;
  private esperaClave = false;
  private enCadena = false;
  private escape = "";
  private campo: Campo = null;
  private armandoRuta = "";
  private cerrado = false;

  /** Llegó el objeto entero y cerrado. */
  get completo(): boolean {
    return this.cerrado && !this.pila.length;
  }

  meter(json: string): void {
    let i = 0;
    while (i < json.length) {
      if (this.enCadena) {
        i = this.cadena(json, i);
        continue;
      }
      const c = json[i++]!;
      if (c === '"') {
        this.enCadena = true;
        this.esClave = this.esperaClave;
        if (this.esClave) this.clave = "";
        else this.abrirCampo();
      } else if (c === "{" || c === "[") {
        // Otro cambio de un MultiEdit: lo que se muestra es el suyo.
        if (c === "{" && this.pila.length === 2 && this.pila[1] === "[") {
          this.viejo = new Cola();
          this.nuevo = new Cola();
        }
        this.pila.push(c);
        this.esperaClave = c === "{";
      } else if (c === "}" || c === "]") {
        this.pila.pop();
        this.cerrado = true;
        this.esperaClave = false;
      } else if (c === ",") this.esperaClave = this.pila[this.pila.length - 1] === "{";
      else if (c === ":") this.esperaClave = false;
    }
  }

  private abrirCampo(): void {
    const hondo = this.pila.length;
    // Las de arriba de todo, o las de un elemento de `edits`.
    const vale = hondo === 1 || hondo === 3;
    this.campo = !vale
      ? null
      : hondo === 1 && (this.clave === "file_path" || this.clave === "notebook_path")
        ? "ruta"
        : this.clave === "old_string"
          ? "viejo"
          : this.clave === "new_string" || this.clave === "content" || this.clave === "new_source"
            ? "nuevo"
            : null;
    if (this.campo === "ruta") this.armandoRuta = "";
  }

  private poner(texto: string): void {
    if (this.esClave) {
      if (this.clave.length < 64) this.clave += texto;
    } else if (this.campo === "ruta") {
      if (this.armandoRuta.length < RUTA_MAX) this.armandoRuta += texto;
    } else if (this.campo) {
      this[this.campo].meter(texto);
      this.cambio = true;
    }
  }

  /** Lee de la cadena en curso desde `i`; devuelve por dónde seguir. */
  private cadena(json: string, i: number): number {
    if (this.escape) {
      const c = json[i]!;
      if (this.escape === "\\") {
        if (c === "u") this.escape = "u";
        else {
          this.escape = "";
          this.poner(ESCAPES[c] ?? c);
        }
      } else {
        this.escape += c;
        if (this.escape.length === 5) {
          this.poner(String.fromCharCode(parseInt(this.escape.slice(1), 16) || 0xfffd));
          this.escape = "";
        }
      }
      return i + 1;
    }
    ESPECIAL.lastIndex = i;
    const m = ESPECIAL.exec(json);
    const hasta = m ? m.index : json.length;
    if (hasta > i) this.poner(json.slice(i, hasta));
    if (!m) return hasta;
    if (m[0] === "\\") this.escape = "\\";
    else {
      this.enCadena = false;
      if (this.campo === "ruta" && !this.esClave) {
        this.ruta = this.armandoRuta;
        this.cambio = true;
      }
      this.campo = null;
    }
    return hasta + 1;
  }
}

const ANSI = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?)/g;

/** Los últimos renglones de la salida de un comando, tapados. */
export function renglonesDeSalida(texto: string): string[] {
  let fin = texto.length;
  while (fin > 0 && /\s/.test(texto[fin - 1]!)) fin--;
  if (!fin) return [];
  const cola = new Cola();
  cola.meter(texto.slice(desdeListas(texto, RENGLONES_SALIDA + 1, fin), fin).replace(ANSI, ""));
  return cola.renglones().slice(-RENGLONES_SALIDA);
}

const textoDe = (c: unknown): string =>
  typeof c === "string"
    ? c
    : Array.isArray(c)
      ? c
          .filter((b) => b?.type === "text" && typeof b.text === "string")
          .map((b) => b.text)
          .join("\n")
      : "";

/** Los resultados de una búsqueda en internet, uno por renglón: `título\tsitio` (lo lee `trabajando.ts`). */
export function paginasDe(texto: string): string[] {
  const out: string[] = [];
  for (const m of texto.matchAll(/\{"title":("(?:[^"\\]|\\.)*"),"url":("(?:[^"\\]|\\.)*")/g)) {
    try {
      const sitio = new URL(JSON.parse(m[2]!)).hostname.replace(/^www\./, "");
      out.push(mostrable(`${String(JSON.parse(m[1]!)).replace(/\s+/g, " ")}\t${sitio}`));
    } catch {
      continue;
    }
    if (out.length === RENGLONES_SALIDA) break;
  }
  return out;
}

type Bloque = { id: string; herramienta: string; lector: LectorEntrada; secreto: boolean | null };
type Pendiente = { clase: "pagina" } | { clase: "comando"; secreto: boolean };

/** El de un líder: se le pasa cada línea de su stdout y devuelve lo que hay que mandarle a la ventana. */
export class Trabajo {
  private bloques = new Map<number, Bloque>();
  private pendientes = new Map<string, Pendiente>();
  private enteros = new Set<string>();
  private ultimo = 0;
  private ahora: () => number;
  private movidas: () => readonly string[];
  private cwd: string | undefined;

  constructor(opciones: { ahora?: () => number; movidas?: () => readonly string[]; cwd?: string } = {}) {
    this.cwd = opciones.cwd;
    this.ahora = opciones.ahora ?? Date.now;
    this.movidas = opciones.movidas ?? (() => clavesMovidas());
  }

  linea(linea: string): EventoTrabajo[] {
    // Casi todo lo que llega no le toca: se descarta sin parsear.
    const delta = linea.includes('"input_json_delta"');
    if (!delta && !linea.includes('"content_block_') && !linea.includes('"tool_use') && !linea.includes('"message_start"')) return [];
    // El mensaje entero de un bloque que ya se venía leyendo: está todo leído, no hace falta parsear otra vez el archivo.
    if (!delta && !linea.includes('"stream_event"'))
      for (const [i, b] of this.bloques) if (b.lector.completo && linea.includes(`"${b.id}"`)) return this.terminar(i);
    let o: any;
    try {
      o = JSON.parse(linea);
    } catch {
      return [];
    }
    if (!o || o.parent_tool_use_id) return [];
    if (o.type === "stream_event") return this.stream(o.event);
    const c = o.message?.content;
    if (!Array.isArray(c)) return [];
    if (o.type === "assistant") return c.flatMap((b) => this.pedido(b));
    if (o.type === "user" && o.isReplay !== true) return c.flatMap((b) => this.resultado(b));
    return [];
  }

  private recordar(id: string, p: Pendiente): void {
    this.pendientes.set(id, p);
    if (this.pendientes.size > MEMORIA_IDS) this.pendientes.delete(this.pendientes.keys().next().value!);
  }

  private stream(e: any): EventoTrabajo[] {
    // Los índices de los bloques empiezan de nuevo en cada mensaje.
    if (e?.type === "message_start") this.bloques.clear();
    const i = e?.index;
    if (typeof i !== "number") return [];
    if (e.type === "content_block_start") {
      const b = e.content_block;
      if (b?.type !== "tool_use" || !ESCRIBEN.has(b.name) || typeof b.id !== "string") return [];
      const bloque: Bloque = { id: b.id, herramienta: b.name, lector: new LectorEntrada(), secreto: null };
      this.bloques.set(i, bloque);
      return [this.evento(bloque, false)];
    }
    if (e.type === "content_block_stop") return this.terminar(i);
    const b = this.bloques.get(i);
    if (!b || e.type !== "content_block_delta" || typeof e.delta?.partial_json !== "string") return [];
    b.lector.meter(e.delta.partial_json);
    // Sin saber qué archivo es no sale nada.
    if (!b.lector.cambio || b.lector.ruta === null) return [];
    const ahora = this.ahora();
    if (ahora - this.ultimo < CADA_MS) return [];
    this.ultimo = ahora;
    b.lector.cambio = false;
    return [this.evento(b, false)];
  }

  private evento(b: Bloque, entero: boolean): EventoTrabajo {
    const ruta = b.lector.ruta;
    if (ruta !== null) b.secreto ??= rutaDeClaves(ruta, this.movidas(), this.cwd);
    const ver = b.secreto === false;
    return {
      tipo: "escribe",
      id: b.id,
      herramienta: b.herramienta,
      archivo: ruta === null ? null : ocultarSecretosCortado(ruta),
      viejo: ver ? b.lector.viejo.renglones() : [],
      nuevo: ver ? b.lector.nuevo.renglones() : [],
      entero,
    };
  }

  private terminado(id: string): void {
    this.enteros.add(id);
    if (this.enteros.size > MEMORIA_IDS) this.enteros.delete(this.enteros.values().next().value!);
  }

  private terminar(i: number): EventoTrabajo[] {
    const b = this.bloques.get(i);
    // A medias (se perdió un pedazo): lo completa el mensaje entero.
    if (!b || !b.lector.completo) return [];
    this.bloques.delete(i);
    this.terminado(b.id);
    return [this.evento(b, true)];
  }

  /** Un `tool_use` de un mensaje entero. */
  private pedido(b: any): EventoTrabajo[] {
    if (b?.type !== "tool_use" || typeof b.id !== "string") return [];
    const x = b.input ?? {};
    if (b.name === "WebSearch") this.recordar(b.id, { clase: "pagina" });
    if (COMANDOS.has(b.name)) {
      const secreto = comandoDeClaves(String(x.command ?? ""), this.movidas(), this.cwd);
      if (secreto) marcarDeClaves(b.id);
      this.recordar(b.id, { clase: "comando", secreto });
    }
    if (!ESCRIBEN.has(b.name) || this.enteros.has(b.id)) return [];
    for (const [i, bloque] of this.bloques) if (bloque.id === b.id) this.bloques.delete(i);
    this.terminado(b.id);
    const ruta = typeof x.file_path === "string" ? x.file_path : typeof x.notebook_path === "string" ? x.notebook_path : null;
    const ver = ruta !== null && !rutaDeClaves(ruta, this.movidas(), this.cwd);
    // El mensaje entero no sabe la carpeta del chat: con esto tampoco lleva el contenido por un enlace relativo.
    if (ruta !== null && !ver) marcarDeClaves(b.id);
    const cambio = Array.isArray(x.edits) ? (x.edits[x.edits.length - 1] ?? {}) : x;
    const cola = (s: unknown): string[] => (ver && typeof s === "string" ? colaDeTexto(s) : []);
    return [
      {
        tipo: "escribe",
        id: b.id,
        herramienta: b.name,
        archivo: ruta === null ? null : ocultarSecretosCortado(ruta),
        viejo: cola(cambio.old_string),
        nuevo: cola(cambio.new_string ?? x.content ?? x.new_source),
        entero: true,
      },
    ];
  }

  /** Del resultado: la salida de un comando o las páginas de una búsqueda. */
  private resultado(b: any): EventoTrabajo[] {
    if (b?.type !== "tool_result" || typeof b.tool_use_id !== "string") return [];
    const p = this.pendientes.get(b.tool_use_id);
    if (!p) return [];
    this.pendientes.delete(b.tool_use_id);
    const error = b.is_error === true;
    const salida = (lineas: string[]): EventoTrabajo[] => [{ tipo: "salida", id: b.tool_use_id, lineas, error }];
    if (p.clase === "pagina") return salida(paginasDe(textoDe(b.content)));
    return salida(p.secreto ? [] : renglonesDeSalida(textoDe(b.content)));
  }
}
