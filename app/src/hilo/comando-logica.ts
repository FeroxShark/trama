// Qué hace de verdad un comando de la consola (`Bash` / `PowerShell`), sin React ni imports de Node: lee, busca, escribe, delega
// o corre, sobre qué archivo si se sabe y, cuando escribe por heredoc, qué renglones lleva. Lo usan la escena del líder y del worker
// (`trabajando.ts`) y el gesto de la lista de chats (`barra/gesto-logica.ts`); lo prueba `tests/comando-logica.test.ts`.
import { comillas, ocultarSecretos, ocultarSecretosCortado, sinRutaDeGrep, valorAbajo } from "../../electron/ocultar-secretos.ts";
import { delegaPa, nombreArchivo, recortarDetalle } from "./actividad-logica.ts";
import { TOPE_LARGO, TOPE_RENGLONES, type Dicho } from "./trabajando-tipos.ts";

export type AccionComando = "lee" | "busca" | "escribe" | "delega" | "corre";

export type ResultadoComando = {
  que: AccionComando;
  /** Archivo o carpeta principal si se sabe (para `lee`, `escribe`, o ruta buscada). */
  archivo: string | null;
  /** Patrón buscado (para `busca`) o destino de `pa` (para `delega`, salido de `delegaPa`). */
  dato: string | null;
  /** Renglones del cuerpo del heredoc cuando `que === "escribe"`. */
  renglones: string[];
  /** Lo que sale y lo que entra, cuando escribe con sustituciones claras de `sed -i` (sin tapar). */
  cambios?: CambioSed[];
};

export type CambioSed = { k: "menos" | "mas"; texto: string };

const PRIORIDAD: Record<AccionComando, number> = { lee: 1, busca: 2, corre: 3, escribe: 4, delega: 5 };

/** Comandos que sólo preparan el terreno o no son la acción principal. */
const NO_CUENTAN = new Set([
  "cd",
  "export",
  "echo",
  "printf",
  "date",
  "sleep",
  "true",
  "false",
  "test",
  "[",
  "[[",
  ":",
  "pwd",
  "set",
  "unset",
  "local",
  "readonly",
  "declare",
  "typeset",
  "shopt",
  "umask",
  "read",
  "return",
  "break",
  "continue",
  "shift",
  "exit",
]);

/** Filtros que detrás de una tubería sólo acomodan la salida: `grep x a | sort` sigue siendo buscar. */
const FILTROS = new Set(["cut", "sort", "uniq", "tr", "column", "nl", "paste", "fold", "tac", "rev"]);

/** Palabras clave de control que abren una cláusula y preceden al comando real. */
const PREFIJO_CONTROL = new Set(["do", "then", "else", "elif", "if", "while", "until", "!", "{", "("]);
/** Palabras clave que cierran una estructura o arman la cabecera de un lazo/case sin correr un programa. */
const CIERRE_CONTROL = new Set(["done", "fi", "esac", "}", ")", "in"]);
const ES_ASIGNACION = /^[A-Za-z_]\w*=/;

type Orden = {
  args: string[];
  /** Archivo de redirección de stdout (`>` o `>>`, salvo `/dev/null`). */
  salida: string | null;
  /** Archivo de redirección de stdin (`<`, salvo `/dev/null`). */
  entrada: string | null;
  /** Trae un heredoc (`<<` o `<<-`). */
  tieneHeredoc: boolean;
  /** Cuerpo del heredoc, renglón por renglón. */
  heredoc: string[];
  /** Si viene detrás de una tubería (`|`). */
  trasTubo: boolean;
  /** Texto crudo de la orden (para pasarle a `delegaPa`). */
  crudo: string;
};

type HeredocPendiente = { delim: string; sinTabs: boolean; orden: Orden };

const ordenVacia = (trasTubo: boolean): Orden => ({
  args: [],
  salida: null,
  entrada: null,
  tieneHeredoc: false,
  heredoc: [],
  trasTubo,
  crudo: "",
});

const esDevNull = (r: string) => r === "/dev/null" || r.toLowerCase() === "nul";

/** Lee un bloque `$(...)` balanceado desde el `$`, respetando comillas. Devuelve el índice del `)` de cierre. */
function leerSustitucion(cmd: string, desde: number): number {
  let prof = 0;
  for (let i = desde + 1; i < cmd.length; i++) {
    const c = cmd[i]!;
    if (c === "'") {
      const fin = cmd.indexOf("'", i + 1);
      if (fin < 0) return cmd.length - 1;
      i = fin;
    } else if (c === '"') {
      for (i++; i < cmd.length && cmd[i] !== '"'; i++) if (cmd[i] === "\\" && i + 1 < cmd.length) i++;
    } else if (c === "\\" && i + 1 < cmd.length) {
      i++;
    } else if (c === "(") {
      prof++;
    } else if (c === ")") {
      if (--prof === 0) return i;
    }
  }
  return cmd.length - 1;
}

/** Lee la marca de un heredoc después de `<<` o `<<-`: quita comillas y barras de escape. */
function leerMarcaHeredoc(cmd: string, desde: number): { delim: string; fin: number } {
  let i = desde;
  while (i < cmd.length && (cmd[i] === " " || cmd[i] === "\t")) i++;
  let delim = "";
  for (; i < cmd.length; i++) {
    const c = cmd[i]!;
    if (c === "'" || c === '"') {
      const q = c;
      for (i++; i < cmd.length && cmd[i] !== q; i++) {
        if (q === '"' && cmd[i] === "\\" && i + 1 < cmd.length) i++;
        delim += cmd[i];
      }
    } else if (c === "\\" && i + 1 < cmd.length) {
      delim += cmd[++i];
    } else if (/[\s;&|<>()]/.test(c)) {
      break;
    } else {
      delim += c;
    }
  }
  return { delim, fin: i };
}

/**
 * Parte un comando de shell en órdenes simples por `&&`, `||`, `;`, `|` y saltos de línea, respetando comillas,
 * escapes, sustituciones `$(...)` y heredocs (el texto adentro de comillas o de un heredoc nunca se toma como comando).
 */
function ordenesDe(cmd: string, cortes?: number[]): Orden[] {
  const salen: Orden[] = [];
  const sinSaltos = !cmd.includes("\n");
  let orden = ordenVacia(false);
  let palabra: string | null = null;
  let redir: "salida" | "entrada" | "descartar" | null = null;
  let inicioOrden = 0;
  let subshells = 0;
  const pendientes: HeredocPendiente[] = [];

  const cerrarPalabra = () => {
    if (palabra === null) return;
    if (redir === "salida") {
      if (!esDevNull(palabra)) orden.salida = palabra;
    } else if (redir === "entrada") {
      if (!esDevNull(palabra)) orden.entrada = palabra;
    } else if (redir === "descartar") {
      // Redirección de stderr (`2> log`), `<<<`, etc.: el destino no es argumento ni archivo escrito.
    } else {
      orden.args.push(palabra);
    }
    palabra = null;
    redir = null;
  };

  const cerrarOrden = (hasta: number, trasTubo = false) => {
    cerrarPalabra();
    if (orden.args.length || orden.salida || orden.tieneHeredoc) {
      orden.crudo = cmd.slice(inicioOrden, hasta).trim();
      salen.push(orden);
    }
    orden = ordenVacia(trasTubo);
  };

  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i]!;

    if (c === "'") {
      let dentro = "";
      let j = i + 1;
      for (; j < cmd.length && cmd[j] !== "'"; j++) dentro += cmd[j];
      palabra = (palabra ?? "") + dentro;
      i = j;
      continue;
    }

    if (c === '"') {
      let dentro = "";
      let j = i + 1;
      for (; j < cmd.length && cmd[j] !== '"'; j++) {
        if (cmd[j] === "\\" && j + 1 < cmd.length) {
          const sig = cmd[j + 1]!;
          if (sig === "\n") {
            j++;
            continue;
          }
          if (sig === '"' || sig === "\\" || sig === "$" || sig === "`") {
            dentro += sig;
            j++;
            continue;
          }
        }
        dentro += cmd[j];
      }
      palabra = (palabra ?? "") + dentro;
      i = j;
      continue;
    }

    if (c === "\\" && i + 1 < cmd.length) {
      const sig = cmd[i + 1]!;
      if (sig === "\n") {
        i++;
        continue;
      }
      // En Windows `\` separa carpetas (`C:\proj\a.ts`); sólo escapa cuando precede a un metacaracter de shell.
      if (/[\s'"\\;&|<>()]/.test(sig)) {
        palabra = (palabra ?? "") + cmd[++i];
      } else {
        palabra = (palabra ?? "") + c;
      }
      continue;
    }

    if (c === "$" && cmd[i + 1] === "(") {
      const fin = leerSustitucion(cmd, i);
      palabra = (palabra ?? "") + cmd.slice(i, fin + 1);
      i = fin;
      continue;
    }

    if (c === "`") {
      let j = i + 1;
      for (; j < cmd.length && cmd[j] !== "`"; j++) if (cmd[j] === "\\" && j + 1 < cmd.length) j++;
      palabra = (palabra ?? "") + cmd.slice(i, j + 1);
      i = j;
      continue;
    }

    // Comentario hasta el final del renglón (no consume el `\n`, que cierra la orden y abre heredocs pendientes).
    if (c === "#" && palabra === null) {
      while (i + 1 < cmd.length && cmd[i + 1] !== "\n") i++;
      continue;
    }

    if (c === "\n") {
      cerrarOrden(i, false);
      // Los heredocs anunciados en este renglón empiezan en el renglón siguiente, en orden FIFO.
      if (pendientes.length) {
        let pos = i + 1;
        while (pendientes.length && pos <= cmd.length) {
          const h = pendientes.shift()!;
          while (pos < cmd.length) {
            const nl = cmd.indexOf("\n", pos);
            const finLinea = nl < 0 ? cmd.length : nl;
            let linea = cmd.slice(pos, finLinea);
            if (linea.endsWith("\r")) linea = linea.slice(0, -1);
            pos = nl < 0 ? cmd.length : nl + 1;
            const comparada = h.sinTabs ? linea.replace(/^\t+/, "") : linea;
            if (comparada === h.delim) break;
            h.orden.heredoc.push(h.sinTabs ? linea.replace(/^\t+/, "") : linea);
          }
        }
        i = pos - 1;
      }
      inicioOrden = i + 1;
      continue;
    }

    if (c === ";") {
      cerrarOrden(i, false);
      if (cmd[i + 1] === ";") i++;
      cortes?.push(i + 1);
      inicioOrden = i + 1;
      continue;
    }

    if (c === "&" && cmd[i + 1] === "&") {
      cerrarOrden(i, false);
      i++;
      cortes?.push(i + 1);
      inicioOrden = i + 1;
      continue;
    }

    if (c === "|" && cmd[i + 1] === "|") {
      cerrarOrden(i, false);
      i++;
      cortes?.push(i + 1);
      inicioOrden = i + 1;
      continue;
    }

    if (c === "|") {
      cerrarOrden(i, true);
      inicioOrden = i + 1;
      continue;
    }

    if (c === "&" && cmd[i + 1] === ">") {
      cerrarPalabra();
      i += cmd[i + 2] === ">" ? 2 : 1;
      redir = "descartar";
      continue;
    }

    if (c === "&") {
      cerrarOrden(i, false);
      inicioOrden = i + 1;
      continue;
    }

    if (c === "<" && cmd[i + 1] === "<") {
      cerrarPalabra();
      // `<<<` es here-string, no heredoc.
      if (cmd[i + 2] === "<") {
        i += 2;
        redir = "descartar";
        continue;
      }
      const sinTabs = cmd[i + 2] === "-";
      const desde = i + (sinTabs ? 3 : 2);
      const { delim, fin } = leerMarcaHeredoc(cmd, desde);
      orden.tieneHeredoc = true;
      if (delim) {
        if (sinSaltos) {
          // Comando ya aplanado a una línea (p. ej. `HaceLider.detalle`): si la marca vuelve a aparecer como palabra,
          // lo del medio era el cuerpo del heredoc y no cuenta como comandos.
          const reCierre = new RegExp(`(?:^|\\s)${delim.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|\\s|;)`);
          const resto = cmd.slice(fin);
          const m = reCierre.exec(resto);
          if (m) {
            i = fin + m.index + m[0].length - 1;
            cerrarOrden(fin, false);
            inicioOrden = i + 1;
            continue;
          }
        } else {
          pendientes.push({ delim, sinTabs, orden });
        }
      }
      i = fin - 1;
      continue;
    }

    if (c === "<") {
      if (palabra !== null && /^\d+$/.test(palabra)) palabra = null;
      cerrarPalabra();
      if (cmd[i + 1] === "&") {
        i++;
        while (i + 1 < cmd.length && /[\d-]/.test(cmd[i + 1]!)) i++;
      } else {
        redir = "entrada";
      }
      continue;
    }

    if (c === ">") {
      const fd = palabra !== null && /^\d+$/.test(palabra) ? palabra : null;
      if (fd !== null) palabra = null;
      cerrarPalabra();
      if (cmd[i + 1] === ">" || cmd[i + 1] === "|") i++;
      if (cmd[i + 1] === "&") {
        // `2>&1`, `>&2`, `>&-`: duplicación de descriptor, no escritura de archivo.
        i++;
        while (i + 1 < cmd.length && /[\d-]/.test(cmd[i + 1]!)) i++;
      } else {
        redir = fd === null || fd === "1" ? "salida" : "descartar";
      }
      continue;
    }

    if (c === " " || c === "\t" || c === "\r") {
      cerrarPalabra();
      continue;
    }

    // `(` al empezar una palabra abre un subshell; su `)` cierra la orden aunque venga pegado al último argumento.
    if ((c === "(" && palabra === null) || (c === ")" && (palabra === null || subshells > 0))) {
      if (c === "(") subshells++;
      else if (subshells > 0) subshells--;
      cerrarOrden(i, false);
      inicioOrden = i + 1;
      continue;
    }

    palabra = (palabra ?? "") + c;
  }

  cerrarOrden(cmd.length, false);
  return salen;
}

/** Argumentos posicionales (sin banderas). `conValor` indica banderas que consumen la palabra siguiente. */
function posicionales(args: readonly string[], conValor: RegExp | null = null): string[] {
  const salen: string[] = [];
  let trasDoble = false;
  for (let i = 0; i < args.length; i++) {
    const x = args[i]!;
    if (trasDoble) {
      salen.push(x);
      continue;
    }
    if (x === "--") {
      trasDoble = true;
      continue;
    }
    if (x.startsWith("-") && x !== "-") {
      if (conValor?.test(x)) i++;
      continue;
    }
    salen.push(x);
  }
  return salen;
}

/** Busca el valor de una bandera de PowerShell o CLI (p. ej. `-Path`, `-Pattern`), con o sin `=`. */
function valorBandera(args: readonly string[], re: RegExp): string | null {
  for (let i = 0; i < args.length; i++) {
    const x = args[i]!;
    if (re.test(x)) {
      const eq = x.indexOf("=");
      if (eq >= 0) return x.slice(eq + 1) || null;
      return args[i + 1] ?? null;
    }
  }
  return null;
}

/** Quita un argumento que es una variable de shell (`$f`, `${f}`) o `-` para no mostrarlo como nombre de archivo. */
function archivoLimpio(r: string | null | undefined): string | null {
  if (!r) return null;
  const s = r.trim();
  if (!s || s === "-" || s.startsWith("$") || s === "*" || s === ".") return null;
  return s;
}

/** Saca palabras clave de control, asignaciones de entorno y envoltorios (`env`, `time`, `nice`, `timeout`, guardia). */
function prepararArgs(rawArgs: readonly string[]): string[] | null {
  let a = [...rawArgs];
  // Sacar llaves o paréntesis pegados al final.
  while (a.length && (a[a.length - 1] === "}" || a[a.length - 1] === ")")) a.pop();
  for (;;) {
    const x = a[0];
    if (x === undefined) return null;
    if (x === "for" || x === "select" || x === "case") return null;
    if (CIERRE_CONTROL.has(x)) return null;
    if (PREFIJO_CONTROL.has(x)) {
      a = a.slice(1);
      continue;
    }
    if (ES_ASIGNACION.test(x)) {
      a = a.slice(1);
      continue;
    }
    if (/^(?:command|nohup|time|exec)$/.test(x)) {
      a = a.slice(1);
      continue;
    }
    if (x === "env") {
      a = a.slice(1);
      while (a[0] && (a[0].startsWith("-") || ES_ASIGNACION.test(a[0]))) {
        a = a.slice(/^-[uC]$/.test(a[0]) ? 2 : 1);
      }
      continue;
    }
    if (x === "nice") {
      a = a.slice(1);
      if (a[0] === "-n" && a[1]) a = a.slice(2);
      else if (a[0]?.startsWith("-")) a = a.slice(1);
      continue;
    }
    if (x === "timeout") {
      let i = 1;
      while (a[i]?.startsWith("-")) i += /^-[sk]$/.test(a[i]!) ? 2 : 1;
      if (a[i] && /^\d/.test(a[i]!)) i++;
      a = a.slice(i);
      continue;
    }
    if (/^python3?$/i.test(x) && /guardia_pruebas\.py$/i.test(a[1] ?? "") && a.includes("--")) {
      a = a.slice(a.indexOf("--") + 1);
      continue;
    }
    return a;
  }
}

const nomBin = (bin: string) =>
  (bin.split(/[\\/]/).filter(Boolean).at(-1) ?? bin).replace(/\.(?:exe|cmd|bat)$/i, "");

/** Extrae el archivo objetivo de `sed` (tanto `-n` como `-i`). */
function archivoDeSed(resto: readonly string[]): string | null {
  const tieneScriptFlag = resto.some((x) => /^-[a-zA-Z]*[ef]$/.test(x) || x === "--expression" || x === "--file");
  const pos: string[] = [];
  for (let i = 0; i < resto.length; i++) {
    const x = resto[i]!;
    if (x === "--") {
      pos.push(...resto.slice(i + 1));
      break;
    }
    if (x === "-i" && resto[i + 1] === "") {
      // `sed -i '' 's/a/b/' archivo` (estilo BSD/macOS)
      i++;
      continue;
    }
    if (/^-[a-zA-Z]*[ef]$/.test(x) || x === "--expression" || x === "--file") {
      i++;
      continue;
    }
    if (x.startsWith("-")) continue;
    pos.push(x);
  }
  if (!pos.length) return null;
  if (tieneScriptFlag) return archivoLimpio(pos[0]);
  return pos.length >= 2 ? archivoLimpio(pos[pos.length - 1]) : null;
}

/** El guion de `sed`, sólo si todo son sustituciones (`s`, con número de renglón o sin él); `null` si hay algo más. */
function sustituciones(guion: string, extendida: boolean): CambioSed[] | null {
  const salen: CambioSed[] = [];
  let i = 0;
  const parte = (delim: string): string | null => {
    let s = "";
    for (; i < guion.length; i++) {
      const c = guion[i]!;
      if (c === delim) {
        i++;
        return s;
      }
      if (c === "\\" && i + 1 < guion.length) {
        const sig = guion[++i]!;
        s += sig === delim ? sig : c + sig;
      } else s += c;
    }
    return null;
  };
  const sinBarras = (s: string) => s.replace(/\\(.)/g, (m, c: string) => (c === "n" ? "\n" : c === "t" ? "\t" : /[A-Za-z0-9]/.test(c) ? m : c));
  while (i < guion.length) {
    i += /^[\s;]*/.exec(guion.slice(i))![0].length;
    if (i >= guion.length) break;
    i += /^(?:(?:\d+|\$)(?:,(?:\d+|\$))?\s*)?/.exec(guion.slice(i))![0].length;
    const delim = guion[i + 1];
    if (guion[i] !== "s" || !delim || /[\sA-Za-z0-9\\]/.test(delim)) return null;
    i += 2;
    const viejo = parte(delim);
    const nuevo = viejo === null ? null : parte(delim);
    if (viejo === null || nuevo === null) return null;
    // `w archivo` y `e` hacen otra cosa además de cambiar el texto.
    const cola = /^[gpiImM0-9]*[ \t]*/.exec(guion.slice(i))![0];
    i += cola.length;
    if (i < guion.length && !/[;\n#}]/.test(guion[i]!)) return null;
    const ancla = viejo.replace(/^\^/, "").replace(/(?<!\\)\$$/, "");
    // Sólo un ancla o «todo» no es un texto que sale; una variable o un grupo (`\1`) no se sabe qué traen.
    if (ancla === "" || ancla === ".*" || /(?<!\\)\$[A-Za-z_{(]/.test(viejo + nuevo) || /\\[1-9]/.test(nuevo)) return null;
    // Grupos, «esto o aquello» y repeticiones: lo que sale depende del archivo. Con `-E` van sin barra; sin `-E`, con barra.
    if (/\\[wWsSbB<>]/.test(ancla) || (extendida ? /(?<!\\)[(){}|]/ : /\\[(){}|+?]/).test(ancla)) return null;
    const sale = sinBarras(ancla);
    const literal = !/(?<!\\)[.*[\]^$+?]/.test(ancla);
    const entra = sinBarras(literal ? nuevo.replace(/(?<!\\)&/g, () => ancla) : nuevo);
    for (const texto of sale.split("\n")) salen.push({ k: "menos", texto });
    if (entra !== "") for (const texto of entra.split("\n")) salen.push({ k: "mas", texto });
  }
  return salen.length ? salen : null;
}

/** Lo que cambia un `sed -i`, con su guion en `-e` o como primer argumento; `null` si no se puede saber. */
function cambiosDeSed(resto: readonly string[]): CambioSed[] | null {
  const guiones: string[] = [];
  const pos: string[] = [];
  for (let i = 0; i < resto.length; i++) {
    const x = resto[i]!;
    if (/^(?:-[a-zA-Z]*f|--file(?:=.*)?)$/.test(x)) return null;
    if (/^-[nErsz]*e$/.test(x) || x === "--expression") guiones.push(resto[++i] ?? "");
    else if (x.startsWith("--expression=")) guiones.push(x.slice("--expression=".length));
    else if (x !== "" && !x.startsWith("-")) pos.push(x);
  }
  if (!guiones.length && pos.length >= 2) guiones.push(pos[0]!);
  if (!guiones.length) return null;
  const extendida = resto.some((x) => x === "--regexp-extended" || /^-[nsz]*[Er]/.test(x));
  const salen: CambioSed[] = [];
  for (const g of guiones) {
    const c = sustituciones(g, extendida);
    if (!c) return null;
    salen.push(...c);
  }
  return salen;
}

/** Clasifica una orden simple; devuelve `null` si no cuenta (`cd`, `echo`, asignaciones, etc.). */
function clasificarOrden(o: Orden, heredocPrevio: string[] | null): ResultadoComando | null {
  const args = prepararArgs(o.args);
  if (!args || !args.length) return null;
  const bin = nomBin(args[0]!);
  const binLow = bin.toLowerCase();
  const resto = args.slice(1);

  if (NO_CUENTAN.has(binLow)) return null;
  if (o.trasTubo && !o.salida && (FILTROS.has(binLow) || (binLow === "sed" && !resto.some((x) => /^-[a-zA-Z]*i|^--in-place/.test(x))))) return null;

  // 1. delega: `pa <proyecto> …` reusando `delegaPa` (con todas sus excepciones).
  if (binLow === "pa") {
    const idx = o.crudo.search(/(?:^|[\s({!])(?:[^\s;&|]*[\\/])?pa(?:\.(?:exe|cmd|bat))?(?=\s)/i);
    const crudoPa = idx >= 0 ? o.crudo.slice(idx).replace(/^[\s({!]+/, "").replace(/^(?:[^\s;&|]*[\\/])?pa(?:\.(?:exe|cmd|bat))?/i, "pa") : `pa ${resto.map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(" ")}`;
    const destino = delegaPa(crudoPa);
    if (destino) return { que: "delega", archivo: null, dato: destino, renglones: [] };
    return { que: "corre", archivo: null, dato: null, renglones: [] };
  }

  // 2. escribe: `cat >`/`cat >>` con heredoc, `tee` con heredoc, `sed -i`, `Set-Content`, `Out-File`.
  if (binLow === "cat") {
    if (o.tieneHeredoc && o.salida) {
      return { que: "escribe", archivo: archivoLimpio(o.salida), dato: null, renglones: o.heredoc };
    }
    if (o.salida) {
      return { que: "corre", archivo: null, dato: null, renglones: [] };
    }
    // `cat <<'E' | tee f` cede el heredoc a `tee`; un `cat <<'E'` solo sin redirección imprime texto.
    if (o.tieneHeredoc) return { que: "corre", archivo: null, dato: null, renglones: [] };
    const f = archivoLimpio(posicionales(resto)[0] ?? o.entrada);
    return { que: "lee", archivo: f, dato: null, renglones: [] };
  }

  if (binLow === "tee") {
    const f = archivoLimpio(posicionales(resto).find((x) => !esDevNull(x)));
    if ((o.tieneHeredoc || heredocPrevio !== null) && f) {
      return { que: "escribe", archivo: f, dato: null, renglones: o.tieneHeredoc ? o.heredoc : (heredocPrevio ?? []) };
    }
    return { que: "corre", archivo: null, dato: null, renglones: [] };
  }

  if (binLow === "sed") {
    const esInPlace = resto.some((x) => /^-[a-zA-Z]*i/.test(x) || /^--in-place(?:=|$)/.test(x));
    if (esInPlace) {
      const cambios = cambiosDeSed(resto);
      return { que: "escribe", archivo: archivoDeSed(resto), dato: null, renglones: [], ...(cambios ? { cambios } : {}) };
    }
    const esSilencioso = resto.some((x) => /^-[a-zA-Z]*n/.test(x) || x === "--quiet" || x === "--silent");
    if (esSilencioso) return { que: "lee", archivo: archivoDeSed(resto) ?? archivoLimpio(o.entrada), dato: null, renglones: [] };
    return { que: "corre", archivo: null, dato: null, renglones: [] };
  }

  if (binLow === "set-content" || binLow === "out-file") {
    const f = archivoLimpio(valorBandera(resto, /^-(?:path|literalpath|filepath)(?:=|$)/i) ?? posicionales(resto, /^-(?:value|encoding|inputobject|width|stream)$/i)[0]);
    return { que: "escribe", archivo: f, dato: null, renglones: o.heredoc };
  }

  // 3. busca: `grep`, `rg`, `find`, `fd`, `Select-String`, `git grep`.
  if (binLow === "grep" || binLow === "egrep" || binLow === "fgrep" || binLow === "rg") {
    const patron =
      valorBandera(resto, /^(?:-e|--regexp)(?:=|$)/) ??
      posicionales(resto, /^(?:-[ABCmefgtTdD]|--glob|--type|--type-not|--include|--exclude|--exclude-dir|--max-count|--context|--after-context|--before-context|--file|--label)$/)[0] ??
      null;
    const pos = posicionales(resto, /^(?:-[ABCmefgtTdD]|--glob|--type|--type-not|--include|--exclude|--exclude-dir|--max-count|--context|--after-context|--before-context|--file|--label)$/);
    const tieneE = resto.some((x) => x === "-e" || x === "--regexp" || x.startsWith("--regexp="));
    const ruta = archivoLimpio(pos[tieneE ? 0 : 1]);
    return { que: "busca", archivo: ruta, dato: patron, renglones: [] };
  }

  if (binLow === "find") {
    const nombre = valorBandera(resto, /^-(?:i?name|i?path|i?regex)$/);
    const ruta = archivoLimpio(resto.find((x) => !x.startsWith("-") && x !== "!" && x !== "(" && x !== ")"));
    return { que: "busca", archivo: ruta, dato: nombre ?? ruta, renglones: [] };
  }

  if (binLow === "fd") {
    const pos = posicionales(resto, /^(?:-[etdEc]|--extension|--type|--max-depth|--min-depth|--exclude|--base-directory|--search-path|--color)$/);
    return { que: "busca", archivo: archivoLimpio(pos[1]), dato: pos[0] ?? null, renglones: [] };
  }

  if (binLow === "select-string") {
    const patron = valorBandera(resto, /^-pattern(?:=|$)/i) ?? posicionales(resto, /^-(?:path|literalpath|encoding|context|exclude|include)$/i)[0] ?? null;
    const ruta = archivoLimpio(valorBandera(resto, /^-(?:path|literalpath)(?:=|$)/i));
    return { que: "busca", archivo: ruta, dato: patron, renglones: [] };
  }

  // 4. lee: `head`, `tail`, `less`, `ls`, `wc`, `jq`, `git show|diff|log|status`, `Get-Content`, `Get-ChildItem`, `type`.
  if (binLow === "head" || binLow === "tail") {
    const pos = posicionales(resto, /^(?:-[nc]|--lines|--bytes)$/).filter((x) => !/^[+-]?\d+$/.test(x));
    return { que: "lee", archivo: archivoLimpio(pos[0] ?? o.entrada), dato: null, renglones: [] };
  }

  if (binLow === "less" || binLow === "wc" || binLow === "ls") {
    const pos = posicionales(resto, /^(?:--block-size|--sort|--time|--format|--hide|--ignore|-I|-T|-w)$/);
    return { que: "lee", archivo: archivoLimpio(pos[0] ?? o.entrada), dato: null, renglones: [] };
  }

  if (binLow === "jq") {
    const conF = resto.some((x) => x === "-f" || x === "--from-file");
    const pos = posicionales(resto, /^(?:-[fL]|--from-file|--arg|--argjson|--slurpfile|--rawfile|--indent)$/);
    // `--arg k v` consume dos palabras; en la práctica el archivo suele ir último.
    const f = archivoLimpio(conF ? pos[0] : pos.length >= 2 ? pos[pos.length - 1] : o.entrada);
    return { que: "lee", archivo: f, dato: null, renglones: [] };
  }

  if (binLow === "get-content" || binLow === "get-childitem" || binLow === "type") {
    const f = archivoLimpio(valorBandera(resto, /^-(?:path|literalpath)(?:=|$)/i) ?? posicionales(resto, /^-(?:totalcount|tail|head|encoding|filter|include|exclude|depth)$/i)[0]);
    return { que: "lee", archivo: f, dato: null, renglones: [] };
  }

  if (binLow === "git") {
    let i = 0;
    while (resto[i]?.startsWith("-")) {
      const flag = resto[i]!;
      i += /^-[Cc]$|^--(?:git-dir|work-tree|namespace|config-env)$/.test(flag) ? 2 : 1;
    }
    const verbo = resto[i] ?? "";
    const sub = resto.slice(i + 1);
    if (verbo === "grep") {
      const patron = valorBandera(sub, /^(?:-e|--regexp)(?:=|$)/) ?? posicionales(sub, /^-[ABCfmO]$/)[0] ?? null;
      return { que: "busca", archivo: null, dato: patron, renglones: [] };
    }
    if (verbo === "show" || verbo === "diff" || verbo === "log" || verbo === "status") {
      let archivo: string | null = null;
      if (verbo === "show") {
        const arg = posicionales(sub, /^--(?:format|pretty)$/)[0] ?? "";
        const dosPuntos = arg.indexOf(":");
        if (dosPuntos >= 0) archivo = archivoLimpio(arg.slice(dosPuntos + 1));
      } else if (verbo === "diff") {
        const dd = sub.indexOf("--");
        const cand = dd >= 0 ? sub[dd + 1] : posicionales(sub, /^-[UCGSO]$/).find((x) => /[./\\]/.test(x) && !x.includes(".."));
        archivo = archivoLimpio(cand);
      }
      return { que: "lee", archivo, dato: null, renglones: [] };
    }
    return { que: "corre", archivo: null, dato: null, renglones: [] };
  }

  // Ante la duda, siempre `corre`.
  return { que: "corre", archivo: null, dato: null, renglones: [] };
}

/**
 * Qué hace un comando de consola: `lee`, `busca`, `escribe`, `delega` o `corre`, con su archivo, dato y renglones de heredoc.
 * Si hay varias acciones, gana en orden `delega > escribe > corre > busca > lee`. Ante la duda, `corre`.
 */
export function queHaceComando(cmd: string): ResultadoComando {
  const ordenes = ordenesDe(cmd);
  let mejor: ResultadoComando | null = null;
  for (let i = 0; i < ordenes.length; i++) {
    const o = ordenes[i]!;
    const prev = i > 0 && o.trasTubo ? ordenes[i - 1]! : null;
    // `cat <<'E' | tee f`: el heredoc viene de `cat` directo al tubo.
    const heredocPrevio = prev && prev.tieneHeredoc && !prev.salida && nomBin(prev.args[0] ?? "").toLowerCase() === "cat" ? prev.heredoc : null;
    const r = clasificarOrden(o, heredocPrevio);
    if (!r) continue;
    // Si `cat <<'E' | tee f` ya dio `escribe`, no dejamos que el `cat <<'E'` anterior deje `corre` ganándole al `lee` si hubiera; igual `escribe` > `corre`.
    if (!mejor || PRIORIDAD[r.que] > PRIORIDAD[mejor.que]) {
      mejor = r;
    } else if (r.que === "escribe" && mejor.que === "escribe") {
      // El archivo y su contenido van juntos: nunca los renglones de uno bajo el nombre de otro.
      const prevMejor: ResultadoComando = mejor;
      if (!prevMejor.renglones.length && !prevMejor.cambios && (r.renglones.length || r.cambios)) mejor = r;
      else if (prevMejor.cambios && r.cambios && r.archivo !== null && r.archivo === prevMejor.archivo) mejor = { ...prevMejor, cambios: [...prevMejor.cambios, ...r.cambios] };
    } else if (PRIORIDAD[r.que] === PRIORIDAD[mejor.que]) {
      // Misma prioridad: completamos datos si el primero no los tenía (p. ej. `ls && cat a.ts`).
      const prevMejor: ResultadoComando = mejor;
      mejor = {
        ...prevMejor,
        archivo: prevMejor.archivo ?? r.archivo,
        dato: prevMejor.dato ?? r.dato,
        renglones: prevMejor.renglones.length ? prevMejor.renglones : r.renglones,
      };
    }
  }
  return mejor ?? { que: "corre", archivo: null, dato: null, renglones: [] };
}

// ---------- tapado de secretos en la vista (sin Node) ----------

const PLANTILLA_ENV = /(^|[._-])(example|ejemplo|sample|template|plantilla)\.env$/i;
const EXT_CODIGO = /\.(py|ts|tsx|js|jsx|mjs|cjs|rs|go|rb|java|kt|sh|qml)$/i;
const EXT_SECRETO = /\.(pem|key|p12|pfx|kdbx|keystore|llave|ppk|secreto)$/i;
const PREFIJO_LLAVE = /^(?:id_rsa|id_dsa|id_ecdsa|id_ed25519|id_[^.]*$)/i;
const NOMBRE_CLAVE = /^(?:\.env(?:\..+)?|\.envrc|\.netrc|claves\.env|\.credentials\.json|\.claude\.json|auth\.json|oauth_creds\.json|mcp_config\.json|mcp_credentials\.json|\.npmrc|\.yarnrc\.yml|\.pypirc|\.pgpass|\.my\.cnf|\.git-credentials|hosts\.yml|logins(?:-backup)?\.json|key[34]\.db|cookies\.sqlite(?:-wal)?|\.\w+[_-]history(?:[.-].*)?|\.[rz]history|\.histfile|fish_history|consolehost_history\.txt)$/i;
const CARPETA_SECRETA = new Set([".ssh", ".aws", ".gnupg", ".secretos", ".kube", ".password-store", ".azure", "keyrings", "psreadline"]);

/**
 * Comprobación rápida sin disco (espejo de `electron/archivos-secretos.ts`): si el archivo parece de claves, la escena no
 * muestra renglones leídos ni escritos en un heredoc.
 */
export function esArchivoDeClaves(ruta: string | null | undefined): boolean {
  if (!ruta) return false;
  const partes = ruta.toLowerCase().split(/[\\/]/).filter(Boolean);
  if (!partes.length) return false;
  const nombre = partes[partes.length - 1]!;
  if (partes.some((p) => CARPETA_SECRETA.has(p))) return true;
  if (partes.some((p, i) => p === ".config" && partes[i + 1] === "trama" && /^(?:claves\.env|token|maquinas-sudo)/.test(partes[i + 2] ?? ""))) return true;
  if (partes.some((p, i) => p === ".config" && (partes[i + 1] === "gcloud" || (partes[i + 1] === "git" && partes[i + 2] === "credentials")))) return true;
  if (partes.some((p, i) => p === ".cargo" && /^credentials(?:\.toml)?$/.test(partes[i + 1] ?? ""))) return true;
  if (/\.(?:example|sample|template|dist|pub)$/i.test(nombre) || PLANTILLA_ENV.test(nombre)) return false;
  if (NOMBRE_CLAVE.test(nombre) || /\.env$/i.test(nombre) || EXT_SECRETO.test(nombre) || PREFIJO_LLAVE.test(nombre)) return true;
  if (/^(?:credentials?|secrets?)(?:\.|$)/i.test(nombre) && !EXT_CODIGO.test(nombre)) return true;
  return false;
}

/** Palabras sueltas que pueden ser un archivo dentro de un guion: entre comillas, con carpeta o empezadas en punto. */
function rutasEnTexto(s: string): string[] {
  const entreComillas = [...s.matchAll(/(["'`])([^"'`\s]+)\1/g)].map((m) => m[2]!);
  const sueltas = s.split(/[\s"'`=(){}<>;|&,]+/).filter((x) => /[\\/]|^\.[a-z]{3,}|\.env$/i.test(x));
  return [...entreComillas, ...sueltas];
}

/**
 * El nombre del archivo de claves que toca un comando (argumentos, redirecciones y guiones), o `null`. Lo que `cat` o `tee`
 * escriben desde un heredoc es texto de otro archivo: nombrar ahí un `.env` no es tocarlo.
 */
export function claveQueToca(cmd: string): string | null {
  for (const o of ordenesDe(cmd)) {
    const bin = nomBin(o.args[0] ?? "").toLowerCase();
    const palabras = [...o.args, o.salida ?? "", o.entrada ?? ""].flatMap((x) => (/\s/.test(x) ? rutasEnTexto(x) : [x, x.slice(x.indexOf("=") + 1)]));
    if (bin !== "cat" && bin !== "tee") for (const l of o.heredoc) palabras.push(...rutasEnTexto(l));
    const clave = palabras.find((x) => !/^(?:process|import\.meta|Bun|Deno)\.env$/.test(x) && esArchivoDeClaves(x));
    if (clave) return nombreArchivo(clave);
  }
  return null;
}

const SOLO_CD = /^\s*(?:cd|pushd|Set-Location)\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:;|&&|\|\|)?\s*$/i;

/**
 * El comando entero en renglones, para leerlo en una pantalla angosta: uno por orden (`;`, `&&`, `||`) y por salto de línea,
 * con la sangría de un heredoc, sin el `cd …` del principio. Sin tapar: pasa por `taparRenglones` antes de mostrarse.
 */
export function renglonesDeComando(cmd: string): string[] {
  const t = cmd.replace(/\r\n?/g, "\n").replace(/\\\n[ \t]*/g, "").trim();
  const cortes: number[] = [];
  ordenesDe(t, cortes);
  const salen: string[] = [];
  let desde = 0;
  for (const hasta of [...cortes, t.length]) {
    // Lo que sigue a un corte en el mismo renglón pierde el espacio; la sangría de los renglones de abajo se queda.
    salen.push(...t.slice(desde, hasta).replace(/^[ \t]+/, "").split("\n").map((l) => l.trimEnd()));
    desde = hasta;
  }
  const limpios = salen.filter((l, i) => l !== "" || (salen[i - 1] ?? "") !== "");
  let i = 0;
  while (i < limpios.length - 1 && (limpios[i] === "" || SOLO_CD.test(limpios[i]!) || (/\|\|$/.test(limpios[i - 1] ?? "") && /^exit\b/.test(limpios[i]!)))) i++;
  return limpios.slice(i).filter((l, j, a) => l !== "" || j < a.length - 1);
}

/** Lo único que se dice de un comando que toca claves: qué programa y sobre qué archivo, sin nada de lo que lleva. */
export function comandoSinContenido(cmd: string, clave: string | null): string {
  const bin = ordenesDe(cmd)
    .map((o) => prepararArgs(o.args)?.[0])
    .map((x) => (x ? nomBin(x) : ""))
    .find((x) => x && !NO_CUENTAN.has(x.toLowerCase()));
  return [bin, "…", clave].filter(Boolean).join(" ");
}

const INICIO_PEM = /-----BEGIN [A-Z ]*PRIVATE KEY/;
const FIN_PEM = /-----END [A-Z ]*PRIVATE KEY/;
const ANSI = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?)/g;

/**
 * Tapa secretos en una lista de renglones (heredoc o salida), respetando claves privadas de varios renglones,
 * asignaciones que siguen en el renglón de abajo y los topes de la escena (`TOPE_RENGLONES`, `TOPE_LARGO`).
 */
export function taparRenglones(lineas: readonly string[], limite = TOPE_RENGLONES): string[] {
  const salen: string[] = [];
  let pem = false;
  let abierto: string | null = null;
  let bloque: number | null = null;
  const sangria = (s: string) => {
    const limpio = sinRutaDeGrep(s);
    return limpio.length - limpio.trimStart().length;
  };
  for (const cruda of lineas) {
    const l = cruda.replace(ANSI, "");
    const oculto = (pem && !INICIO_PEM.test(l)) || (l.trim() !== "" && (abierto !== null || (bloque !== null && sangria(l) > bloque)));
    salen.push(oculto ? "••••" : ocultarSecretosCortado(l).slice(0, TOPE_LARGO));
    if (INICIO_PEM.test(l)) pem = true;
    if (FIN_PEM.test(l)) pem = false;
    const s: string = (bloque === null && abierto === null ? l : sinRutaDeGrep(l)).trim();
    if (bloque !== null) {
      if (s !== "" && sangria(l) <= bloque) bloque = null;
    }
    if (bloque === null) {
      if (abierto) {
        if (comillas(s, abierto) % 2) abierto = null;
      } else if (abierto === "") {
        if (s !== "" && s !== "(" && !/^(?:\/\/|#|\/\*|\*|<!--)/.test(s)) {
          const c: string | undefined = /^["'`]/.exec(s)?.[0];
          abierto = c && comillas(s, c) % 2 ? c : null;
        }
      } else {
        const queda = valorAbajo(l);
        if (queda === "|") bloque = sangria(l);
        else abierto = queda;
      }
    }
  }
  return salen.slice(-limite);
}

const acortar = (s: string, max: number) => recortarDetalle(ocultarSecretos(s), max);

/** La frase (`Dicho`) para la escena o la lista de chats: respeta siempre la `description` del modelo. */
export function dichoDeAccion(r: ResultadoComando, actual: Dicho): Dicho {
  if ("d" in actual) return actual;
  switch (r.que) {
    case "delega":
      return r.dato ? { c: "delegar", v: { q: acortar(r.dato, 60) } } : { c: "delegarAlgo" };
    case "escribe":
      return r.archivo ? { c: "escribir", v: { f: acortar(nombreArchivo(r.archivo), 48) } } : { c: "escribirAlgo" };
    case "busca":
      if (actual.c === "buscar" || actual.c === "buscarAlgo" || actual.c === "archivos") return actual;
      return r.dato ? { c: "buscar", v: { q: acortar(r.dato, 40) } } : { c: "buscarAlgo" };
    case "lee":
      if (actual.c === "leer" || actual.c === "leerAlgo" || actual.c === "carpeta" || actual.c === "estado" || actual.c === "cambios" || actual.c === "historial") return actual;
      return r.archivo ? { c: "leer", v: { f: acortar(nombreArchivo(r.archivo), 48) } } : { c: "leerAlgo" };
    default:
      return actual;
  }
}
