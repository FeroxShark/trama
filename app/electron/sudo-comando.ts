// Qué comando con sudo se puede correr desde Trama y cómo. Puro, sin Node: lo usan el núcleo (sudo-espera.ts, sudo-pedidos.ts) y la ventana
// (ColaSudo.tsx, TarjetaSudo.tsx). Lo prueba tests/sudo-comando.test.ts.
//
//  - `escaparInvisibles` / `tieneInvisibles`: un comando que no se lee como es no se aprueba, y se muestra con esos caracteres escapados.
//  - `sinSudo`: todo corre adentro de UN sudo (`correrSudo`). Un `sudo` más adentro ve a root como quien lo llamó y pone `SUDO_USER=root`; sin
//    ése, el programa recibe el `SUDO_USER`, `SUDO_UID` y `SUDO_GID` de la persona, como si lo hubiera escrito en una terminal.
//  - `correSolo`: lo del tablero, que escribió cualquiera. Una lista de lo permitido, no de lo prohibido: lo que no esté se copia.
import { CONTROL } from "./reportes-reglas.ts";
import { archivosQueCorre, esGuion, esTemporal } from "./sudo-corre.ts";

/** Dónde corre todo: la carpeta personal, acá (`correrSudo` la pone) y en otra máquina (donde deja ssh). */
export const CARPETA_SUDO = "~";

/**
 * Un argumento para el shell de entrada de la otra máquina, que puede ser fish: ahí `\\` y `\'` cambian también entre comillas simples. Las
 * barras y las comillas van afuera, donde los dos leen lo mismo.
 */
export const citado = (s: string): string => `'${s.replace(/[\\']/g, "'\\$&'")}'`;

// --- Caracteres que no se ven o que dan vuelta lo que se lee ---
/**
 * Los de los reportes (reportes-reglas.ts) y lo demás que se ve como nada o como un espacio común sin serlo. `Default_Ignorable_Code_Point`:
 * los que Unicode manda no dibujar, también los que todavía no tienen dibujo (U+FFF0–FFF8 y casi todo U+E0000–E0FFF).
 */
const NO_SE_VE = /[^\S \t\n]|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}\p{Cs}\p{Default_Ignorable_Code_Point}\u2800\uFFF0-\uFFF8]/gu;
const codigo = (c: string): string => {
  if (c === "\n" || c === "\t") return c;
  const n = c.codePointAt(0)!.toString(16).toUpperCase();
  return n.length > 4 ? `\\u{${n}}` : `\\u${n.padStart(4, "0")}`;
};
/** El texto con esos caracteres a la vista: `\u202E`. Los saltos de línea y las tabulaciones quedan. */
export const escaparInvisibles = (s: string): string => s.replace(CONTROL, codigo).replace(NO_SE_VE, codigo);
export const tieneInvisibles = (s: string): boolean => escaparInvisibles(s) !== s;
/** Lo que acompaña al comando (título, motivo, quién pide): sólo los que dan vuelta el texto, que un emoji lleva invisibles de los suyos. */
export const escaparDireccion = (s: string): string => s.replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, codigo);

// --- Un solo sudo ---
/** Letras de alfabetos con dibujos iguales a los latinos, o que Unicode da por la misma letra (`ｒ`, `𝚛`, `ⅼ`): se leen como otra cosa. */
const OTRO_ALFABETO = /[\p{Script=Cyrillic}\p{Script=Greek}\p{Script=Armenian}\p{Script=Coptic}\p{Script=Cherokee}\p{Script=Lisu}\p{Script=Georgian}\u0131\u0237\u0251\u0261\u0269\u026A\u0274\u0280\u028F\u1D00-\u1D22]/u;
/** Signos que se ven como los del shell sin serlo (guiones, barras, comillas, `|`, `:`, `;`, `~`, `*`…) y que Unicode no da por el mismo. */
const OTRO_SIGNO = /[\u01C0-\u01C3\u02B9-\u02BF\u02C2-\u02CF\u02D0\u02D7\u02DC\u02EE\u02F4-\u02F7\u05BE\u05C0\u05C3\u05F3\u05F4\u060C\u061B\u066A\u066D\u06D4\u2010-\u201F\u2022\u2024\u2027\u2032-\u2037\u2039\u203A\u2041\u2043\u2044\u204E\u204F\u2052\u2053\u2212\u2215-\u2219\u2223\u2225\u2236\u223C\u226A\u226B\u22C5\u2500\u2502\u2571\u2572\u2758\u275B-\u275E\u276E\u276F\u2768-\u2775\u27CB\u27CD\u27E8\u27E9\u29F5\u29F8\u29F9\u2E17\u2E1A\u2E3A\u2E3B\u3001\u3002\u3008\u3009\u3014\u3015\u30FB\u30FC\uA78A\uA789]/u;
const esParecida = (c: string): boolean => OTRO_ALFABETO.test(c) || OTRO_SIGNO.test(c) || (c > "\u007F" && !/[\s\u00AA\u00BA\u00B2\u00B3\u00B9]/.test(c) && /^[!-~]$/.test(c.normalize("NFKC")));
export const tieneParecidas = (s: string): boolean => [...s].some(esParecida);
/** ¿Alguna línea termina en espacios o tabulaciones? Sin marcarlos no se ven. */
export const tieneFinales = (s: string): boolean => /[ \t](?:\n|$)/.test(s);
export type ParteComando = { texto: string; parecida?: true; final?: true };
/**
 * El texto para mostrarlo: lo que no se ve, escapado; cada letra que parece latina sin serlo, aparte y también escapada (`\u0430`); y los
 * espacios del final de una línea, aparte, con un punto por espacio y una flecha por tabulación.
 */
export function partesDeComando(s: string): ParteComando[] {
  const partes: ParteComando[] = [];
  for (const [i, trozo] of escaparInvisibles(s).split(/([ \t]+)(?=\n|$)/).entries()) {
    if (i % 2) partes.push({ texto: trozo.replace(/ /g, "·").replace(/\t/g, "→"), final: true });
    else
      for (const c of trozo) {
        const ultima = partes.at(-1);
        if (esParecida(c)) partes.push({ texto: codigo(c), parecida: true });
        else if (ultima && !ultima.parecida && !ultima.final) ultima.texto += c;
        else partes.push({ texto: c });
      }
  }
  return partes;
}

/** Reciben «sudo» como dato (un paquete, algo que buscar): ahí la palabra no corre nada. */
const LO_NOMBRAN = new Set(["grep", "egrep", "journalctl", "pacman", "apt", "apt-get", "dnf", "which", "pgrep"]);
const PALABRA_SUDO = /(?:^|[\s'"`(;&|={]|\/bin\/)sudo(?=$|[\s'"`);&|}])/;

/**
 * El comando sin el `sudo` de cada tramo, para correrlo ya como root. Va con `env` en su lugar: como sudo, corre un programa y nunca algo del
 * shell (`sudo cd x` falla en una terminal y tiene que fallar acá). `null` si queda un sudo adentro (con opciones, entre comillas, en un
 * `do`…): no se puede asegurar quién ve el programa que lo llamó.
 */
export function sinSudo(comando: string): string | null {
  if (!PALABRA_SUDO.test(comando)) return comando;
  // Un documento adentro del comando es un dato: no se le toca nada.
  if (comando.includes("<<")) return null;
  const tramos = [""];
  let inicio = true;
  for (let i = 0; i < comando.length; ) {
    const c = comando[i]!;
    const sigue = c === " " || c === "\t" || comando.startsWith("\\\n", i);
    const sudo: RegExpExecArray | null = inicio ? /^(?:(?:\/usr)?\/bin\/)?sudo[ \t]+(?=[\w./'"])/.exec(comando.slice(i)) : null;
    let largo = 1;
    if (sudo) largo = sudo[0].length;
    else if (c === "\\") largo = 2;
    else if (c === "'" || c === '"') {
      let fin = i + 1;
      while (fin < comando.length && comando[fin] !== c) fin += c === '"' && comando[fin] === "\\" ? 2 : 1;
      if (fin >= comando.length) return null;
      largo = fin + 1 - i;
    }
    const corta: boolean = !sudo && ";&|(\n".includes(c);
    if (corta) tramos.push(c, "");
    else tramos[tramos.length - 1] += sudo ? "env " : comando.slice(i, i + largo);
    inicio = corta || (inicio && sigue);
    i += largo;
  }
  for (const t of tramos) {
    if (!PALABRA_SUDO.test(t)) continue;
    const programa = /^\s*(?:env\s+)?(\S*)/.exec(t)![1]!.replace(/^.*\//, "");
    if (!LO_NOMBRAN.has(programa) || /[`(]/.test(t)) return null;
  }
  return tramos.join("");
}

/** `\` y espacios al final de una línea: parece que sigue abajo, y lo de abajo corre aparte. */
const BARRA_SUELTA = /\\[ \t]+(?:\n|$)/;

/**
 * Por qué un comando no se corre, venga de donde venga; `null` si se puede. `barra suelta`: una línea que parece seguir en la otra y no sigue.
 * `temporal`: corre un archivo de una carpeta temporal. `sin ruta`: no se sabe qué archivo corre.
 */
export type NoCorre = "invisibles" | "barra suelta" | "sudo adentro" | "temporal" | "sin ruta";
export function porQueNoCorre(comando: string): NoCorre | null {
  if (tieneInvisibles(comando)) return "invisibles";
  if (BARRA_SUELTA.test(comando)) return "barra suelta";
  const raiz = sinSudo(comando);
  if (raiz === null) return "sudo adentro";
  const { archivos, dudoso } = archivosQueCorre(raiz);
  if (archivos.some((a) => esGuion(a) && esTemporal(a.ruta))) return "temporal";
  return dudoso === null ? null : "sin ruta";
}

// --- Lo del tablero ---
/** Lo que se acepta de cada programa. Cada palabra tiene que calzar entera; una ruta, además, es absoluta y sin `.` ni `..`. */
type Programa = {
  opciones: RegExp;
  /** Las palabras que no son una opción ni una ruta. Sin esto no va ninguna: podría ser un archivo de la carpeta. */
  palabras?: RegExp;
  /** La primera palabra es una de éstas. */
  orden?: RegExp;
  /** Cuántas rutas como mínimo (con menos mira la carpeta). Sin esto, no lleva rutas. */
  rutas?: number;
  /** La primera palabra no es un archivo: el dueño, el modo. */
  primera?: RegExp;
  /** Las opciones que toman la palabra que sigue (`-n 40`), y cómo es esa palabra. */
  valor?: [opcion: RegExp, palabra: RegExp];
};
const DUENO = /^[\w.-]*(:[\w.-]*)?$/;
const PROGRAMAS: Record<string, Programa> = {
  systemctl: {
    opciones: /^(-[alqfn]|--(now|no-pager|no-block|failed|all|full|quiet|force|runtime|(type|state|lines)=[\w,-]+))$/,
    orden: /^(start|stop|restart|try-restart|reload|reload-or-restart|enable|disable|reenable|mask|unmask|status|show|cat|is-active|is-enabled|is-failed|reset-failed|daemon-reload|list-units|list-unit-files|list-timers|list-sockets)$/,
    palabras: /^[\w@.:-]+$/,
  },
  journalctl: {
    opciones: /^(-[abekxrnuqopt]+\d*|--(no-pager|disk-usage|rotate|flush|sync|verify|list-boots|(since|until|unit|lines|boot|priority|output|grep|identifier|vacuum-time|vacuum-size|vacuum-files)(=[\w@.:, +-]+)?))$/,
    palabras: /^[\w@.:, +-]+$/,
  },
  dmesg: { opciones: /^(-[THxkuLPl]+|--(ctime|human|decode|nopager|kernel|userspace|(level|facility)=[\w,+]+))$/, palabras: /^[a-z,+]+$/ },
  pacman: { opciones: /^--(noconfirm|needed|asdeps|asexplicit|noprogressbar|quiet)$/, orden: /^-(S[ycuisgq]*|R[nsucd]*|Q[ceidklmqstu]*)$/, palabras: /^[\w@.+-]+$/ },
  apt: { opciones: /^(-[yq]+|--(yes|no-install-recommends|purge))$/, orden: /^(update|upgrade|full-upgrade|install|reinstall|remove|purge|autoremove|clean|autoclean)$/, palabras: /^(?!.*\.deb$)[\w.+:=~-]+$/ },
  paccache: { opciones: /^(-[rdvuq]*k?\d*|--(remove|dryrun|uninstalled|verbose|quiet|keep=\d+))$/, palabras: /^\d+$/ },
  smartctl: { opciones: /^(-[aixHcAltd]|--(all|xall|info|health|capabilities|attributes|scan|(test|log|device)=[\w,-]+))$/, palabras: /^(short|long|conveyance|offline|error|selftest|sat|nvme|scsi|auto)$/, rutas: 0 },
  id: { opciones: /^-[ugnGr]+$/, palabras: /^[\w.-]+$/ },
  whoami: { opciones: /^$/ },
  cat: { opciones: /^-[AbEnstTv]+$/, rutas: 0 },
  tail: { opciones: /^(-[nqvc]\d*|-\d+|--lines=\d+)$/, valor: [/^-[nc]$/, /^\+?\d+$/], rutas: 0 },
  head: { opciones: /^(-[nqvc]\d*|-\d+|--lines=\d+)$/, valor: [/^-[nc]$/, /^\d+$/], rutas: 0 },
  ls: { opciones: /^-[\w]+$/, rutas: 1 },
  stat: { opciones: /^-[Lft]+$/, rutas: 1 },
  du: { opciones: /^(-[abchkmsx]+|--max-depth=\d+)$/, rutas: 1 },
  df: { opciones: /^-[aBhHiklT]+$/, rutas: 0 },
  rm: { opciones: /^-[dfrRv]+$/, rutas: 1 },
  rmdir: { opciones: /^-[pv]+$/, rutas: 1 },
  mkdir: { opciones: /^-[pvm]+$/, valor: [/^-[pv]*m$/, /^[0-7]{3,4}$/], rutas: 1 },
  touch: { opciones: /^-[acm]+$/, rutas: 1 },
  tee: { opciones: /^-[ai]+$/, rutas: 1 },
  cp: { opciones: /^-[abdfLnpPrRuvxT]+$/, rutas: 2 },
  mv: { opciones: /^-[bfnuvT]+$/, rutas: 2 },
  ln: { opciones: /^-[bfnsvT]+$/, rutas: 2 },
  chown: { opciones: /^-[cfhHLPRv]+$/, rutas: 1, primera: DUENO },
  chgrp: { opciones: /^-[cfhHLPRv]+$/, rutas: 1, primera: DUENO },
  chmod: { opciones: /^-[cfRv]+$/, rutas: 1, primera: /^([0-7]{3,4}|[ugoa]*[+=-][rwxXst]+(,[ugoa]*[+=-][rwxXst]+)*)$/ },
};
PROGRAMAS["apt-get"] = PROGRAMAS.apt!;
/** Un guion propio, por su ruta entera: sólo opciones y rutas, que una palabra suelta puede ser un archivo de la carpeta. */
const GUION: Programa = { opciones: /^--?[A-Za-z][\w-]*$/, rutas: 0 };

/** Absoluta, en una sola forma y sin nada que salga de ella. */
const rutaEntera = (r: string): boolean => /^\/[\w./@:+%,=-]*$/.test(r) && !/\/\/|\/\.{1,2}(\/|$)/.test(r);

function reglaDe(programa: string): Programa | null {
  if (programa.startsWith("/")) {
    if (!rutaEntera(programa)) return null;
    if (programa.endsWith(".sh")) return GUION;
  }
  const nombre = /^(?:\/(?:usr\/)?s?bin\/)?([\w-]+)$/.exec(programa)?.[1];
  return nombre && Object.hasOwn(PROGRAMAS, nombre) ? PROGRAMAS[nombre]! : null;
}

function tramoSirve([sudo, programa, ...resto]: string[]): boolean {
  const p = sudo === "sudo" && programa ? reglaDe(programa) : null;
  if (!p) return false;
  if (p.orden && !p.orden.test(resto.shift() ?? "")) return false;
  let rutas = 0;
  let primera = p.primera;
  while (resto.length) {
    const x = resto.shift()!;
    if (x.startsWith("-")) {
      if (!p.opciones.test(x) || (p.valor?.[0].test(x) && !p.valor[1].test(resto.shift() ?? ""))) return false;
    } else if (primera) {
      if (!x || !primera.test(x)) return false;
      primera = undefined;
    } else if (x.startsWith("/")) {
      if (p.rutas === undefined || !rutaEntera(x)) return false;
      rutas++;
    } else if (!p.palabras?.test(x)) return false;
  }
  return !primera && rutas >= (p.rutas ?? 0);
}

/** Otro nombre de una carpeta o de algo abierto: en `/proc` está la carpeta donde corre, y `/dev/fd/0` es la entrada. */
const ATAJO = /(?:^|[^\w.-])\/(?:proc|dev\/(?:fd|stdin|stdout|stderr))(?:\/|$)/;

/** Las palabras de cada tramo, ya sin comillas; `null` con cualquier cosa que el shell cambie (comodines, `$`, `~`, redirecciones, `&`…). */
function tramosDe(comando: string): string[][] | null {
  const tramos: string[][] = [[]];
  const pieza = /[ \t]+|(&&|\|\||[;|])|((?:[\w./=:,@%+-]|'[ -&(-~]*'|"[ #%-\[\]-_a-~]*")+)/y;
  while (pieza.lastIndex < comando.length) {
    const m = pieza.exec(comando);
    if (!m) return null;
    if (m[1]) tramos.push([]);
    else if (m[2]) tramos.at(-1)!.push(m[2].replace(/'([^']*)'|"([^"]*)"/g, (_, a?: string, b?: string) => a ?? b ?? ""));
  }
  return tramos;
}

/** ¿Corrido entero como root, desde cualquier carpeta, hace lo mismo que pegado en una terminal? Ante la duda, no. */
export function correSolo(comando: string): boolean {
  return porQueNoCorre(comando) === null && (tramosDe(comando)?.every((t) => !t.some((x) => ATAJO.test(x)) && tramoSirve(t)) ?? false);
}
