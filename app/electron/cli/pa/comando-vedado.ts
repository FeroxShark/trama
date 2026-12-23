// Qué no corre pa nunca al repetir una verificación: lo que pide permisos o abre otra máquina, y lo que tiene un hueco sin completar. El comando
// se lee como lo leería el shell (sh en Linux; cmd.exe en Windows) sin expandir nada: si por eso no se sabe qué programa corre, tampoco se corre.
// No mira adentro de los scripts (`npm test`, `make`, `./probar.sh`).
import type { Plataforma } from "../../rutas.ts";

const VEDADOS = new Set(["sudo", "sudoedit", "su", "doas", "pkexec", "run0", "runuser", "ssh", "sshpass", "autossh", "scp", "sftp", "passwd", "runas", "gsudo"]);
/** Los que, nombrados dentro de un programa de `python -c` o `node -e`, sólo pueden querer decir que lo va a llamar. */
const EN_CODIGO = /(?<![\w-])(?:sudo|sudoedit|doas|pkexec|run0|gsudo|runas)(?![\w-])/i;
/** Programas que corren otro que les llega como argumento, con sus opciones que se llevan la palabra siguiente. */
const ENVOLTORIOS: Record<string, string[]> = {
  env: ["-u", "--unset", "-C", "--chdir", "-a", "--argv0"],
  command: [], exec: ["-a"], builtin: [], nohup: [], setsid: [], chronic: [], unbuffer: [], busybox: [], call: [], start: [],
  timeout: ["-k", "--kill-after", "-s", "--signal"],
  xargs: ["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a"],
  nice: ["-n"], ionice: ["-c", "-n", "-p"], stdbuf: ["-i", "-o", "-e"], time: ["-o", "-f"], taskset: [], chroot: [],
  flock: ["-w", "--timeout", "-E"],
  watch: ["-n", "--interval"],
  strace: ["-o", "-e", "-p", "-s"], ltrace: ["-o", "-e", "-p", "-s"],
  setpriv: [], unshare: [], nsenter: [], "systemd-run": [], script: [], parallel: ["-j"], sg: [], rsync: [], npx: ["-p", "--package"],
};
/** Los envoltorios que además reciben el comando entero como un solo argumento (`env -S "…"`, `watch "…"`, `flock x -c "…"`). */
const CON_TEXTO = new Set(["env", "watch", "flock", "script", "parallel", "sg", "rsync", "start"]);
/** Su primer argumento suelto no es el programa (el archivo del candado, la carpeta, el grupo, la máscara). */
const SALTA_UNO = new Set(["flock", "chroot", "sg", "taskset"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ash", "ksh", "mksh", "fish", "csh", "tcsh"]);
const RESERVADAS = new Set(["!", "{", "}", "if", "then", "elif", "else", "fi", "while", "until", "do", "done", "esac", "coproc"]);
/** Donde estaba una variable o un `$(…)`: el shell pone ahí algo que acá no se sabe. */
const EXPANSION = "\u0000";
const HUECO = /^<(?![<(&=\s])(?:[^<>\n|;&]*[^<>\s|;&])?>/;
const HONDO = 6;

interface Lectura {
  comandos: string[][];
  /** Lo que va adentro de `$(…)` y de las comillas invertidas. */
  anidados: string[];
  motivo: string;
}

const noSe = (que: string) => `no puedo asegurar qué corre: ${que}`;
const vedado = (nombre: string) => `no corro «${nombre}»: pide permisos o entra a otra máquina`;

/** Dónde cierra el paréntesis abierto justo antes de `desde`, salteando lo que va entre comillas; -1 si no cierra. */
function cierre(s: string, desde: number, win: boolean): number {
  let hondo = 1;
  let comilla = "";
  for (let i = desde; i < s.length; i++) {
    const c = s[i]!;
    if (!win && c === "\\" && comilla !== "'") i++;
    else if (comilla) comilla = c === comilla ? "" : comilla;
    else if (c === '"' || (!win && c === "'")) comilla = c;
    else if (c === "(") hondo++;
    else if (c === ")" && --hondo === 0) return i;
  }
  return -1;
}

/** El comando partido en comandos simples y palabras ya sin comillas; las redirecciones no quedan. */
function leer(s: string, win: boolean): Lectura {
  const r: Lectura = { comandos: [], anidados: [], motivo: "" };
  let palabras: string[] = [];
  let palabra: string | null = null;
  let destino = false; // la palabra que viene es adónde redirige
  const sumar = (t: string) => void (palabra = (palabra ?? "") + t);
  const fin = () => {
    if (palabra === null) return;
    if (!destino) palabras.push(palabra);
    destino = false;
    palabra = null;
  };
  const finComando = () => {
    fin();
    destino = false;
    if (palabras.length) r.comandos.push(palabras);
    palabras = [];
  };
  /** `$…` o una comilla invertida en `i`: devuelve dónde sigue. */
  const expansion = (i: number): number => {
    if (s[i] === "`") {
      let j = i + 1;
      while (j < s.length && s[j] !== "`") j += s[j] === "\\" ? 2 : 1;
      if (j >= s.length) r.motivo ||= noSe("comillas sin cerrar");
      r.anidados.push(s.slice(i + 1, j));
      sumar(EXPANSION);
      return j + 1;
    }
    if (s[i + 1] === "(") {
      const j = cierre(s, i + 2, win);
      if (j < 0) r.motivo ||= noSe("un «$(» sin cerrar");
      r.anidados.push(s.slice(i + 2, j < 0 ? s.length : j));
      sumar(EXPANSION);
      return j < 0 ? s.length : j + 1;
    }
    const m = /^\$(?:\{[^}]*\}|[A-Za-z_]\w*|[0-9@*#?$!-])/.exec(s.slice(i));
    if (m) {
      for (const sub of m[0].matchAll(/\$\(([^)]*)\)|`([^`]*)`/g)) r.anidados.push(sub[1] ?? sub[2]!);
      sumar(EXPANSION);
      return i + m[0].length;
    }
    sumar(s[i + 1] === "'" || s[i + 1] === '"' ? EXPANSION : "$");
    return i + 1;
  };

  for (let i = 0; i < s.length && !r.motivo; ) {
    const c = s[i]!;
    if (c === "'" && !win) {
      const j = s.indexOf("'", i + 1);
      if (j < 0) r.motivo = noSe("comillas sin cerrar");
      sumar(s.slice(i + 1, j));
      i = j + 1;
    } else if (c === '"') {
      sumar("");
      for (i++; i < s.length && s[i] !== '"'; ) {
        if (!win && s[i] === "\\" && /["\\$`\n]/.test(s[i + 1] ?? "")) {
          sumar(s[i + 1] === "\n" ? "" : s[i + 1]!);
          i += 2;
        } else if (!win && (s[i] === "$" || s[i] === "`")) i = expansion(i);
        else sumar(s[i++]!);
      }
      if (i >= s.length) r.motivo ||= noSe("comillas sin cerrar");
      i++;
    } else if (c === (win ? "^" : "\\")) {
      if (s[i + 1] !== "\n") sumar(s[i + 1] ?? "");
      i += 2;
    } else if (!win && (c === "$" || c === "`")) i = expansion(i);
    else if (c === "#" && !win && palabra === null) while (i < s.length && s[i] !== "\n") i++;
    else if (c === "<" || c === ">" || (c === "&" && s[i + 1] === ">")) {
      const hueco = c === "<" && s[i - 1] !== "<" ? HUECO.exec(s.slice(i)) : null;
      if (hueco) r.motivo = `tiene un hueco sin completar («${hueco[0]}»)`;
      if (palabra !== null && /^\d+$/.test(palabra)) palabra = null; // el número de `2>&1`
      fin();
      i += /^(?:<<<|<<-|<<|<&|<>|<|&>>|&>|>>|>&|>\||>)/.exec(s.slice(i))![0].length;
      destino = true;
    } else if (/[\n;|&()]/.test(c)) {
      finComando();
      i++;
    } else if (/\s/.test(c)) {
      fin();
      i++;
    } else {
      sumar(c);
      i++;
    }
  }
  finComando();
  return r;
}

const nombreDe = (palabra: string) => palabra.replace(/^.*[/\\]/, "").replace(/\.(?:exe|cmd|bat|com|ps1)$/i, "").toLowerCase();

/** PowerShell tiene otra sintaxis: alcanza con que nombre algo vedado, pida elevarse o arme el comando al vuelo. */
function revisarPowerShell(args: string[]): string {
  const texto = args.join(" ");
  if (args.some((a) => /^[-/]e(?:c|n|nc\w*)?$/i.test(a))) return noSe("un comando de PowerShell codificado");
  if (/(?<![\w-])(?:iex|invoke-expression)(?![\w-])/i.test(texto)) return noSe("PowerShell arma el comando al vuelo");
  const hay = texto.split(/[\s;|&(){}'",=`]+/).map(nombreDe).find((n) => VEDADOS.has(n));
  if (hay) return vedado(hay);
  return elevacion(texto);
}

const elevacion = (texto: string) => (/(?<![\w])-v(?:e(?:rb?)?)?[\s:'"]+runas/i.test(texto) ? "no corro «-Verb RunAs»: pide permisos de administrador" : "");

/** Un comando simple: quién es el programa y, si corre otro, ese otro. */
function revisar(palabras: string[], win: boolean, hondo: number): string {
  if (hondo > HONDO) return noSe("demasiados comandos uno dentro de otro");
  let i = 0;
  while (i < palabras.length && (/^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/.test(palabras[i]!) || RESERVADAS.has(palabras[i]!))) i++;
  let prog = palabras[i];
  if (prog === undefined || /^(?:for|case|select)$/.test(prog)) return "";
  if (win) prog = prog.replace(/^@+/, "").split(/[,=]/)[0]!.replace(/^(sudo|runas|gsudo)\/.*$/i, "$1");
  const args = palabras.slice(i + 1);
  const nombre = nombreDe(prog);
  if (VEDADOS.has(nombre)) return vedado(nombre);
  if (nombre.includes(EXPANSION) || (nombre !== "[" && nombre !== "[[" && /[*?[{]|%[^%]*%|![^!]+!/.test(nombre))) {
    return noSe(`el programa sale de una variable o un comodín («${prog.replaceAll(EXPANSION, "$…")}»)`);
  }
  const seguir = (desde: number) => revisar(args.slice(desde), win, hondo + 1);
  const texto = (t: string) => analizar(t, win, hondo + 1);

  if (SHELLS.has(nombre)) {
    const c = args.findIndex((a) => /^-[a-z]*c[a-z]*$/i.test(a));
    if (c >= 0) {
      const guion = args.slice(c + 1).find((a) => !/^[-+]/.test(a));
      return guion === undefined ? "" : texto(guion);
    }
    if (args.some((a) => a === "--version" || a === "--help") || args.some((a) => !/^[-+]/.test(a))) return "";
    return noSe(`«${nombre}» lee lo que corre de la entrada`);
  }
  if (nombre === "eval") return texto(args.join(" "));
  if (nombre === "cmd") {
    const c = args.findIndex((a) => /^\/[ck]/i.test(a));
    return c < 0 ? "" : analizar([args[c]!.slice(2), ...args.slice(c + 1)].join(" ").trim(), true, hondo + 1);
  }
  if (nombre === "powershell" || nombre === "pwsh") return revisarPowerShell(args);
  if (nombre === "find") {
    for (let k = 0; k < args.length; k++) {
      // `{}` como programa es lo que find encontró: no es ninguno de los vedados si no lo nombra.
      const m = /^-(?:exec|execdir|ok|okdir)$/.test(args[k]!) && args[k + 1] !== "{}" ? seguir(k + 1) : "";
      if (m) return m;
    }
    return "";
  }
  if (/^(?:python[\d.]*|node|bun|deno|perl|ruby)$/.test(nombre)) {
    const e = args.findIndex((a) => /^(?:-[ceE]|--eval|-p|--print)$/.test(a));
    const hay = e >= 0 ? EN_CODIGO.exec(args[e + 1] ?? "") : null;
    if (hay) return vedado(hay[0].toLowerCase());
    // La guardia de pruebas (`python3 "$PA_GUARDIA" -- <comando>`) corre lo que va después del `--`.
    const sep = args.indexOf("--");
    if (sep >= 0 && args.slice(0, sep).some((a) => a.includes(EXPANSION) || /guardia/i.test(a))) return seguir(sep + 1);
  }

  const otro = /^(?:npm|pnpm|yarn|bun|uv)$/.test(nombre) ? args.findIndex((a) => (nombre === "uv" ? a === "run" : /^(?:exec|x|dlx)$/.test(a))) : -1;
  if (otro >= 0) {
    const resto = args.slice(otro + 1);
    return revisar(["npx", ...resto], win, hondo + 1);
  }
  if (!Object.hasOwn(ENVOLTORIOS, nombre)) return "";
  if (nombre === "command" && args.some((a) => /^-[vV]$/.test(a))) return ""; // sólo pregunta dónde está
  // Ante la duda de qué opción se lleva qué, cualquier argumento vedado alcanza.
  const nombrado = args.map(nombreDe).find((n) => VEDADOS.has(n));
  if (nombrado) return vedado(nombrado);
  for (let k = 0; k < args.length; k++) {
    const a = args[k]!;
    const n = nombreDe(a);
    let m = "";
    if (SHELLS.has(n) || n === "eval" || n === "cmd" || n === "pwsh" || n === "powershell") m = seguir(k);
    else if (CON_TEXTO.has(nombre) && /\s/.test(a) && !/^\w+=/.test(a)) m = texto(a.replace(/^(?:-S|--split-string=)/, ""));
    if (m) return m;
  }
  let salta = SALTA_UNO.has(nombre) ? 1 : 0;
  for (let k = 0; k < args.length; k++) {
    const a = args[k]!;
    if (ENVOLTORIOS[nombre]!.includes(a)) k++;
    else if (a.startsWith("-") || (win && /^\/\w/.test(a) && nombre === "start") || /^\w+=/.test(a) || /^\d+(?:\.\d+)?[smhd]?$/.test(a)) continue;
    else if (salta) salta--;
    else return seguir(k);
  }
  return "";
}

function analizar(cmd: string, win: boolean, hondo: number): string {
  if (hondo > HONDO) return noSe("demasiados comandos uno dentro de otro");
  const l = leer(cmd, win);
  if (l.motivo) return l.motivo;
  for (const c of l.comandos) {
    const m = revisar(c, win, hondo);
    if (m) return m;
  }
  for (const a of l.anidados) {
    const m = analizar(a, win, hondo + 1);
    if (m) return m;
  }
  return "";
}

/** Por qué pa no puede correr este comando, o "" si puede. */
export function motivoVedado(cmd: string, plat: Plataforma): string {
  if (/(?<![\w-])(?:start-process|saps)(?![\w-])/i.test(cmd)) {
    const m = elevacion(cmd);
    if (m) return m;
  }
  return analizar(cmd, plat === "win32", 0);
}
