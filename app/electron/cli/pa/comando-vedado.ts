// Qué no corre pa nunca al repetir una verificación: lo que pide permisos o abre otra máquina, lo que borra o descarta archivos,
// lo que trae «…» o quedó cortado y lo que tiene un hueco sin completar. El comando se lee como lo leería el shell (sh en Linux;
// cmd.exe en Windows) sin expandir nada: si por eso no se sabe qué programa corre, tampoco se corre. No mira adentro de los scripts
// (`npm test`, `make`, `./probar.sh`).
import type { Plataforma } from "../../rutas.ts";

const VEDADOS = new Set(["sudo", "sudoedit", "su", "doas", "pkexec", "run0", "runuser", "ssh", "sshpass", "autossh", "scp", "sftp", "passwd", "runas", "gsudo"]);
const BORRAN = new Set([
  "rm", "rmdir", "unlink", "del", "erase", "rd", "remove-item",
  "rimraf", "del-cli", "shred", "trash", "trash-put", "truncate", "dd", "mv", "move", "move-item",
]);
const BORRAN_PWSH = new Set([...BORRAN, "ri", "mi"]);
const GIT_OPT_CON_VALOR = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env", "--attr-source"]);
const ENV_OPT_CON_VALOR = new Set(["-u", "--unset", "-C", "--chdir", "-a", "--argv0", "--block-signal", "--default-signal", "--ignore-signal"]);
const FD_OPT_CON_VALOR = new Set([
  "-d", "--max-depth", "--min-depth", "--exact-depth", "-E", "--exclude", "-t", "--type", "-e", "--extension",
  "-S", "--size", "--changed-within", "--changed-before", "--max-results", "--base-directory",
  "--path-separator", "--search-path", "-c", "--color", "-j", "--threads", "--owner", "--format",
]);
const FIND_OPT_CON_VALOR = new Set([
  "-name", "-iname", "-path", "-ipath", "-wholename", "-iwholename", "-regex", "-iregex", "-lname", "-ilname",
  "-printf", "-fprintf", "-fprint", "-fprint0", "-fls", "-user", "-group", "-type", "-perm", "-size",
  "-mtime", "-ctime", "-atime", "-mmin", "-cmin", "-amin", "-newer", "-maxdepth", "-mindepth", "-fstype",
  "-inum", "-links", "-samefile", "-uid", "-gid",
]);
/** Los que, nombrados dentro de un programa de `python -c` o `node -e`, sólo pueden querer decir que lo va a llamar. */
const EN_CODIGO = /(?<![\w-])(?:sudo|sudoedit|doas|pkexec|run0|gsudo|runas)(?![\w-])/i;
/** Programas que corren otro que les llega como argumento, con sus opciones que se llevan la palabra siguiente. */
const ENVOLTORIOS: Record<string, string[]> = {
  command: [], exec: ["-a"], builtin: [], nohup: [], setsid: [], chronic: [], unbuffer: [], busybox: [], call: [], start: [],
  shx: [], "cross-env": [],
  timeout: ["-k", "--kill-after", "-s", "--signal"],
  xargs: ["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a", "--replace", "--max-args", "--max-procs", "--max-lines", "--delimiter", "--eof", "--max-chars", "--arg-file"],
  nice: ["-n", "--adjustment"], ionice: ["-c", "--class", "-n", "--classdata", "-p", "-P", "-u"],
  stdbuf: ["-i", "--input", "-o", "--output", "-e", "--error"], time: ["-o", "--output", "-f", "--format"], taskset: [], chroot: [],
  flock: ["-w", "--timeout", "--wait", "-E", "--conflict-exit-code"],
  watch: ["-n", "--interval"],
  strace: ["-o", "-e", "-p", "-s", "-u", "-P", "-E", "-S", "-I", "-b"],
  ltrace: ["-o", "-e", "-p", "-s", "-u", "-l", "-x", "-n", "-F"],
  "xvfb-run": ["-e", "--error-file", "-f", "--auth-file", "-n", "--server-num", "-p", "--xauth-protocol", "-s", "--server-args", "-w", "--wait"],
  setpriv: ["--reuid", "--regid", "--groups", "--inh-caps", "--ambient-caps", "--bounding-set", "--securebits", "--pdeathsig", "--selinux-label", "--apparmor-profile"],
  unshare: ["-S", "--setuid", "-G", "--setgid", "-R", "--root", "-w", "--wd", "--propagation", "--setgroups"],
  nsenter: ["-t", "--target", "-S", "--setuid", "-G", "--setgid", "-r", "--root", "-w", "--wd"],
  "systemd-run": ["-p", "--property", "--unit", "--slice", "-u", "--uid", "--gid", "-E", "--setenv", "--working-directory", "-d", "--description", "-M", "--machine", "-H", "--host"],
  script: [], parallel: ["-j", "--jobs", "--max-procs", "-S", "--sshlogin", "--sshloginfile"], sg: [],
};
/** Los envoltorios que además reciben el comando entero como un solo argumento (`watch "…"`, `flock x -c "…"`). */
const CON_TEXTO = new Set(["watch", "flock", "script", "parallel", "sg", "start"]);
/** Su primer argumento suelto no es el programa (el archivo del candado, la carpeta, el grupo, la máscara o la duración). */
const SALTA_UNO = new Set(["flock", "chroot", "sg", "taskset", "timeout"]);
const SHELLS = new Set(["sh", "bash", "zsh", "dash", "ash", "ksh", "mksh", "fish", "csh", "tcsh"]);
const RESERVADAS = new Set(["!", "{", "}", "if", "then", "elif", "else", "fi", "while", "until", "do", "done", "esac", "coproc"]);
/** Donde estaba una variable o un `$(…)`: el shell pone ahí algo que acá no se sabe. */
const EXPANSION = "\u0000";
const HUECO = /^<(?![<(&=\s])(?:[^<>\n|;&]*[^<>\s|;&])?>/;
const HONDO = 6;

interface Lectura {
  comandos: string[][];
  /** Cada palabra tal como venía en la entrada (con comillas y escapes), alineada con `comandos`. */
  crudas: string[][];
  /** Lo que va adentro de `$(…)` y de las comillas invertidas. */
  anidados: string[];
  motivo: string;
}

const noSe = (que: string) => `no puedo asegurar qué corre: ${que}`;
const noRepeti = (que: string) => `no lo repetí: ${que}`;
const vedado = (nombre: string) => noRepeti(`no corro «${nombre}»: pide permisos o entra a otra máquina`);
const borra = (que: string) => noRepeti(`«${que}» borra o descarta archivos`);
const cortado = (que: string) => noRepeti(`el comando quedó cortado (${que})`);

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

/** El comando partido en comandos simples y palabras ya sin comillas; las redirecciones y los patrones de `case` no quedan. */
function leer(s: string, win: boolean): Lectura {
  const r: Lectura = { comandos: [], crudas: [], anidados: [], motivo: "" };
  if (s.trimEnd().endsWith("…")) {
    r.motivo = cortado("trae «…»");
    return r;
  }
  let palabras: string[] = [];
  let crudas: string[] = [];
  let palabra: string | null = null;
  let cruda = "";
  let destino = false; // la palabra que viene es adónde redirige
  let operadorPendiente = "";
  let paren = 0;
  const casePila: { estado: "palabra" | "in" | "patron" | "cuerpo"; parenBase: number }[] = [];
  const sumar = (t: string, raw = t) => {
    operadorPendiente = "";
    palabra = (palabra ?? "") + t;
    cruda += raw;
  };
  const fin = () => {
    if (palabra === null) return;
    const p = palabra;
    const cr = cruda;
    palabra = null;
    cruda = "";
    if (destino) {
      destino = false;
      return;
    }
    const top = !win ? casePila[casePila.length - 1] : undefined;
    if (top?.estado === "patron") {
      if (palabras.length === 0 && cr === "esac" && paren === top.parenBase) {
        casePila.pop();
        palabras.push(p);
        crudas.push(cr);
      }
      return;
    }
    const alInicio = !win && (palabras.length === 0 || RESERVADAS.has(palabras[palabras.length - 1]!));
    palabras.push(p);
    crudas.push(cr);
    if (!win) {
      if (top?.estado === "palabra") top.estado = "in";
      else if (top?.estado === "in" && cr === "in") {
        top.estado = "patron";
        r.comandos.push(palabras);
        r.crudas.push(crudas);
        palabras = [];
        crudas = [];
      } else if (alInicio && cr === "case") {
        casePila.push({ estado: "palabra", parenBase: paren });
      } else if (alInicio && cr === "esac" && top && paren === top.parenBase) {
        casePila.pop();
      }
    }
  };
  const finComando = () => {
    fin();
    if (destino) r.motivo ||= cortado("redirección sin destino");
    destino = false;
    if (palabras.length) {
      r.comandos.push(palabras);
      r.crudas.push(crudas);
    }
    palabras = [];
    crudas = [];
  };
  /** `$…` o una comilla invertida en `i`: devuelve dónde sigue. */
  const expansion = (i: number): number => {
    if (s[i] === "`") {
      let j = i + 1;
      while (j < s.length && s[j] !== "`") j += s[j] === "\\" ? 2 : 1;
      if (j >= s.length) r.motivo ||= cortado("comillas sin cerrar");
      r.anidados.push(s.slice(i + 1, j));
      sumar(EXPANSION);
      return j + 1;
    }
    if (s[i + 1] === "(") {
      const j = cierre(s, i + 2, win);
      if (j < 0) r.motivo ||= cortado("«$(» sin cerrar");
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
      if (j < 0) {
        r.motivo = cortado("comillas sin cerrar");
        break;
      }
      sumar(s.slice(i + 1, j), s.slice(i, j + 1));
      i = j + 1;
    } else if (c === '"') {
      sumar("", '"');
      for (i++; i < s.length && s[i] !== '"'; ) {
        if (!win && s[i] === "\\" && /["\\$`\n]/.test(s[i + 1] ?? "")) {
          sumar(s[i + 1] === "\n" ? "" : s[i + 1]!, s.slice(i, i + 2));
          i += 2;
        } else if (!win && (s[i] === "$" || s[i] === "`")) i = expansion(i);
        else sumar(s[i++]!);
      }
      if (i >= s.length) r.motivo ||= cortado("comillas sin cerrar");
      else cruda += '"';
      i++;
    } else if (c === (win ? "^" : "\\")) {
      if (i + 1 >= s.length) r.motivo = cortado(`termina en «${c}»`);
      else if (s[i + 1] !== "\n") sumar(s[i + 1]!, s.slice(i, i + 2));
      i += 2;
    } else if (!win && (c === "$" || c === "`")) i = expansion(i);
    else if (c === "#" && !win && palabra === null) while (i < s.length && s[i] !== "\n") i++;
    else if (!win && (c === "<" || c === ">") && s[i + 1] === "(") {
      const j = cierre(s, i + 2, win);
      if (j < 0) r.motivo ||= cortado(`«${c}(» sin cerrar`);
      r.anidados.push(s.slice(i + 2, j < 0 ? s.length : j));
      sumar(EXPANSION);
      i = j < 0 ? s.length : j + 1;
    } else if (c === "<" || c === ">" || (c === "&" && s[i + 1] === ">")) {
      const hueco = c === "<" && s[i - 1] !== "<" ? HUECO.exec(s.slice(i)) : null;
      if (hueco) r.motivo = `tiene un hueco sin completar («${hueco[0]}»)`;
      if (palabra !== null && /^\d+$/.test(palabra)) {
        palabra = null; // el número de `2>&1`
        cruda = "";
      }
      fin();
      operadorPendiente = "";
      i += /^(?:<<<|<<-|<<|<&|<>|<|&>>|&>|>>|>&|>\||>)/.exec(s.slice(i))![0].length;
      destino = true;
    } else if (c === "(") {
      finComando();
      operadorPendiente = "";
      paren++;
      i++;
    } else if (c === ")") {
      finComando();
      const top = !win ? casePila[casePila.length - 1] : undefined;
      if (top?.estado === "patron") {
        if (paren > top.parenBase) paren--;
        if (paren === top.parenBase) top.estado = "cuerpo";
      } else if (paren > 0) {
        paren--;
      }
      i++;
    } else if ((c === "&" && s[i + 1] === "&") || (c === "|" && s[i + 1] === "|")) {
      finComando();
      operadorPendiente = c + c;
      i += 2;
    } else if (c === "|" || c === "&") {
      finComando();
      operadorPendiente = c;
      i++;
    } else if (c === "\n" || c === ";") {
      finComando();
      const top = !win ? casePila[casePila.length - 1] : undefined;
      if (c === ";" && top?.estado === "cuerpo" && paren === top.parenBase && (s[i + 1] === ";" || s[i + 1] === "&")) {
        top.estado = "patron";
        i += s[i + 1] === ";" && s[i + 2] === "&" ? 3 : 2;
      } else {
        i++;
      }
    } else if (/\s/.test(c)) {
      fin();
      i++;
    } else if (c === "…") {
      r.motivo = cortado("trae «…»");
    } else {
      sumar(c);
      i++;
    }
  }
  finComando();
  if (!r.motivo) {
    if (operadorPendiente) r.motivo = cortado(`termina en «${operadorPendiente}»`);
    else if (paren > 0) r.motivo = cortado("paréntesis sin cerrar");
    else if (!win) {
      let llaves = 0;
      let ifs = 0;
      let bucles = 0;
      let cases = 0;
      for (const cmd of r.comandos) {
        for (let idx = 0; idx < cmd.length; idx++) {
          const w = cmd[idx]!;
          if (idx === 0 || RESERVADAS.has(cmd[idx - 1]!) || (idx === 2 && cmd[0] === "function")) {
            if (w === "{") llaves++;
            else if (w === "}" && llaves > 0) llaves--;
            else if (w === "if") ifs++;
            else if (w === "fi" && ifs > 0) ifs--;
            else if (w === "for" || w === "while" || w === "until") bucles++;
            else if (w === "done" && bucles > 0) bucles--;
            else if (w === "case") cases++;
            else if (w === "esac" && cases > 0) cases--;
          }
        }
      }
      if (llaves > 0) r.motivo = cortado("llave sin cerrar");
      else if (ifs > 0) r.motivo = cortado("falta cerrar «if»");
      else if (bucles > 0) r.motivo = cortado("falta cerrar bucle");
      else if (cases > 0) r.motivo = cortado("falta cerrar «case»");
    }
  }
  return r;
}

const nombreDe = (palabra: string) => palabra.replace(/^.*[/\\]/, "").replace(/\.(?:exe|cmd|bat|com|ps1)$/i, "").toLowerCase();

/** Prepara un guion inline de PowerShell para partirlo por comandos: respeta comillas simples, saca el escape con `` ` `` en letras y abre bloques `{…}`. */
function normalizarPowerShell(guion: string): string {
  let out = "";
  let comilla = "";
  for (let i = 0; i < guion.length; i++) {
    const c = guion[i]!;
    if (comilla === "'") {
      if (c === "'" && guion[i + 1] === "'") i++;
      else if (c === "'") {
        comilla = "";
        out += '"';
      } else out += c === '"' ? " " : c;
    } else if (comilla === '"') {
      if (c === "`" && i + 1 < guion.length) {
        out += guion[++i]!;
      } else if (c === '"') {
        comilla = "";
        out += '"';
      } else out += c;
    } else if (c === "'") {
      comilla = "'";
      out += '"';
    } else if (c === '"') {
      comilla = '"';
      out += '"';
    } else if (c === "`" && i + 1 < guion.length) {
      const sig = guion[++i]!;
      out += /[nrt0abfv]/i.test(sig) ? " " : sig;
    } else if (c === "{" || c === "}") {
      out += " ; ";
    } else {
      out += c;
    }
  }
  return out;
}

/** PowerShell tiene otra sintaxis: revisa comandos vedados, elevación, armado al vuelo y borrados. */
function revisarPowerShell(args: string[], hondo: number): string {
  const texto = args.join(" ");
  if (args.some((a) => /^[-/]e(?:c|n|nc\w*)?$/i.test(a))) return noSe("un comando de PowerShell codificado");
  if (/(?<![\w-])(?:iex|invoke-expression)(?![\w-])/i.test(texto)) return noSe("PowerShell arma el comando al vuelo");
  const hay = texto.split(/[\s;|&(){}'",=`]+/).map(nombreDe).find((n) => VEDADOS.has(n));
  if (hay) return vedado(hay);
  const el = elevacion(texto);
  if (el) return el;
  if (args.some((a) => /^[-/]f(?:i(?:le?)?)?$/i.test(a))) return "";
  const c = args.findIndex((a) => /^[-/]c(?:o(?:m(?:m(?:a(?:nd?)?)?)?)?)?$/i.test(a));
  const guion = (c >= 0 ? args.slice(c + 1) : args.filter((a) => !/^[-/]/.test(a))).join(" ").trim();
  if (!guion) return "";
  return analizar(normalizarPowerShell(guion), true, hondo + 1, true);
}

const elevacion = (texto: string) => (/(?<![\w])-v(?:e(?:rb?)?)?[\s:'"]+runas/i.test(texto) ? noRepeti("no corro «-Verb RunAs»: pide permisos de administrador") : "");

/** Subcomandos y opciones de `git` que borran o descartan archivos; las variantes que sólo miran o tocan el índice pasan. */
function revisarGit(args: string[], texto: (t: string) => string): string {
  let k = 0;
  while (k < args.length) {
    const a = args[k]!;
    if (GIT_OPT_CON_VALOR.has(a)) k += 2;
    else if (a.startsWith("-")) k++;
    else break;
  }
  const sub = (args[k] ?? "").toLowerCase();
  const subArgs = args.slice(k + 1);
  if (!sub) return "";
  const sep = subArgs.indexOf("--");
  const opts = sep < 0 ? subArgs : subArgs.slice(0, sep);
  if (opts.some((a) => a === "--help" || a === "-h")) return "";
  if (sub === "checkout") return borra("git checkout");
  if (sub === "clean") {
    for (let j = 0; j < opts.length; j++) {
      const a = opts[j]!;
      if (a === "-e" || a === "--exclude") { j++; continue; }
      if (a === "--dry-run" || /^-[^e-]*n/.test(a)) return "";
    }
    return borra("git clean");
  }
  if (sub === "restore") {
    let staged = false;
    let worktree = false;
    for (let j = 0; j < opts.length; j++) {
      const a = opts[j]!;
      if (a === "-s" || a === "--source" || a === "--conflict") { j++; continue; }
      if (a === "--staged") staged = true;
      else if (a === "--worktree") worktree = true;
      else if (/^-[^-]/.test(a) && !a.startsWith("-s")) {
        if (a.includes("S")) staged = true;
        if (a.includes("W")) worktree = true;
      }
    }
    return staged && !worktree ? "" : borra("git restore");
  }
  if (sub === "reset") {
    return opts.includes("--soft") && !opts.some((a) => a === "--hard" || a === "--merge" || a === "--keep") ? "" : borra("git reset");
  }
  if (sub === "rm") return opts.includes("--cached") ? "" : borra("git rm");
  if (sub === "stash") {
    const sSub = opts.find((a) => !a.startsWith("-"))?.toLowerCase() ?? "";
    if (sSub === "list" || sSub === "show") return "";
    return borra(sSub ? `git stash ${sSub}` : "git stash");
  }
  if (sub === "switch") {
    for (let j = 0; j < opts.length; j++) {
      const a = opts[j]!;
      if (a === "-c" || a === "-C" || a === "--create" || a === "--force-create" || a === "--orphan" || a === "--conflict") { j++; continue; }
      if (a === "--force" || a === "--discard-changes" || /^-[^cC-]*f/.test(a)) return borra("git switch");
    }
    return "";
  }
  if (sub === "worktree") {
    const wSub = subArgs.find((a) => !a.startsWith("-"))?.toLowerCase() ?? "";
    return wSub === "remove" ? borra("git worktree remove") : "";
  }
  if (sub === "branch") {
    for (let j = 0; j < opts.length; j++) {
      const a = opts[j]!;
      if (a === "-u" || a === "--set-upstream-to" || a === "--format" || a === "--sort" || a === "--points-at" || a === "--contains" || a === "--no-contains" || a === "--merged" || a === "--no-merged") { j++; continue; }
      if (a === "--delete" || /^-[^u-]*[dD]/.test(a)) return borra("git branch");
    }
    return "";
  }
  if (sub === "checkout-index") {
    return opts.some((a) => a === "--force" || /^-[^-]*f/.test(a)) ? borra("git checkout-index") : "";
  }
  if (sub === "read-tree") {
    return opts.some((a) => a === "--reset" || /^-[^-]*u/.test(a)) ? borra("git read-tree") : "";
  }
  if (sub === "submodule") {
    let j = 0;
    while (j < subArgs.length && subArgs[j]!.startsWith("-")) j++;
    const smSub = (subArgs[j] ?? "").toLowerCase();
    if (smSub === "deinit") return borra("git submodule deinit");
    if (smSub !== "foreach") return "";
    j++;
    while (j < subArgs.length && subArgs[j]!.startsWith("-")) {
      const a = subArgs[j++]!;
      if (a === "--") break;
    }
    const cmd = subArgs.slice(j).join(" ").trim();
    return cmd ? texto(cmd) : "";
  }
  return "";
}

/** Posición del primer `==` fuera de comillas dobles en un token de cmd.exe, o -1. */
function indiceIgualWin(raw: string): number {
  let enComilla = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]!;
    if (c === '"') enComilla = !enComilla;
    else if (!enComilla && c === "^") i++;
    else if (!enComilla && c === "=" && raw[i + 1] === "=") return i;
  }
  return -1;
}

/** Un comando simple: quién es el programa y, si corre otro, ese otro. */
function revisar(palabras: string[], win: boolean, hondo: number, pwsh = false, crudas?: string[]): string {
  if (hondo > HONDO) return noSe("demasiados comandos uno dentro de otro");
  let i = 0;
  while (
    i < palabras.length &&
    (win ? !pwsh && /^@*(?:do|else)$/i.test(palabras[i]!) : /^[A-Za-z_]\w*(?:\[[^\]]*\])?\+?=/.test(palabras[i]!) || RESERVADAS.has(palabras[i]!))
  ) i++;
  let prog = palabras[i];
  if (prog === undefined || (!win && /^(?:for|case|select)$/.test(prog))) return "";
  if (win) prog = prog.replace(/^@+/, "").split(/[,=]/)[0]!.replace(/^(sudo|runas|gsudo|del|erase|rd|rmdir|move)\/.*$/i, "$1");
  const args = palabras.slice(i + 1);
  const crudasArgs = crudas?.slice(i + 1);
  const nombre = nombreDe(prog);
  const seguir = (desde: number) => revisar(args.slice(desde), win, hondo + 1, pwsh, crudasArgs?.slice(desde));
  const texto = (t: string) => analizar(t, win, hondo + 1, pwsh);
  if (win && !pwsh && nombre === "if") {
    let k = 0;
    while (k < args.length && /^(?:\/i|not)$/i.test(crudasArgs?.[k] ?? args[k]!)) k++;
    const rawCond = crudasArgs?.[k] ?? args[k] ?? "";
    const rawSig = crudasArgs?.[k + 1] ?? args[k + 1] ?? "";
    const eq = indiceIgualWin(rawCond);
    if (/^(?:exist|errorlevel|defined|cmdextversion)$/i.test(rawCond)) k += 2;
    else if (eq > 0) k += eq + 2 < rawCond.length ? 1 : 2;
    else if (rawSig === "==" || /^(?:equ|neq|lss|leq|gtr|geq)$/i.test(rawSig)) k += 3;
    else if (indiceIgualWin(rawSig) === 0) k += 2;
    else return "";
    return seguir(k);
  }
  if (VEDADOS.has(nombre)) return vedado(nombre);
  if (BORRAN.has(nombre) || (pwsh && BORRAN_PWSH.has(nombre))) {
    const etiq = nombre === "remove-item" || nombre === "ri" ? "Remove-Item" : nombre === "move-item" || nombre === "mi" ? "Move-Item" : nombre;
    return borra(etiq);
  }
  if (!pwsh && (nombre.includes(EXPANSION) || (nombre !== "[" && nombre !== "[[" && /[*?[{]|%[^%]*%|![^!]+!/.test(nombre)))) {
    return noSe(`el programa sale de una variable o un comodín («${prog.replaceAll(EXPANSION, "$…")}»)`);
  }

  if (nombre === "git") return revisarGit(args, texto);
  if (nombre === "sed") {
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (a === "--") break;
      if (a === "-e" || a === "--expression" || a === "-f" || a === "--file" || a === "-l" || a === "--line-length") { k++; continue; }
      if (a === "--in-place" || a.startsWith("--in-place=") || /^-[a-dg-zA-Z]*i/.test(a)) return borra("sed -i");
      if (/^-[a-zA-Z]*[ef]$/.test(a)) k++;
    }
    return "";
  }
  if (nombre === "rsync") {
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (a === "--") break;
      if (a === "--del" || a === "--delete" || a.startsWith("--delete-") || a === "--remove-source-files") return borra("rsync --delete");
      if (a === "-e" || a === "--rsh" || a === "--rsync-path") {
        const m = args[k + 1] ? texto(args[k + 1]!) : "";
        if (m) return m;
        k++;
      } else if (a.startsWith("--rsh=") || a.startsWith("--rsync-path=")) {
        const m = texto(a.slice(a.indexOf("=") + 1));
        if (m) return m;
      } else if (/^-e.+/.test(a)) {
        const m = texto(a.slice(2));
        if (m) return m;
      }
    }
    return "";
  }
  if (!win && nombre === "function") return seguir(1);
  if (nombre === "trap") {
    if (args.some((a) => /^-[lp]+$/.test(a))) return "";
    let k = 0;
    while (k < args.length && args[k]!.startsWith("-") && args[k] !== "-") {
      const a = args[k++]!;
      if (a === "--") break;
    }
    const accion = args[k];
    return !accion || accion === "-" ? "" : texto(accion);
  }
  if (nombre === "fd" || nombre === "fdfind") {
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (a === "--") break;
      if (a === "--exec" || a === "--exec-batch" || /^-[HIusigFalLp01q]*[xX]$/.test(a)) {
        return args[k + 1] && !/^\{[/.]*\}$/.test(args[k + 1]!) ? seguir(k + 1) : "";
      }
      if (FD_OPT_CON_VALOR.has(a)) k++;
    }
    return "";
  }
  if (nombre === "env") {
    const revisarS = (v: string) => texto(/^\s*-/.test(v) ? `env ${v}` : v);
    let finOpts = false;
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (!finOpts && a === "--") { finOpts = true; continue; }
      if (!finOpts && ENV_OPT_CON_VALOR.has(a)) { k++; continue; }
      if (!finOpts && (a === "-S" || a === "--split-string")) {
        const m = args[k + 1] ? revisarS(args[k + 1]!) : "";
        if (m) return m;
        k++;
        continue;
      }
      if (!finOpts && a.startsWith("--split-string=")) {
        const m = revisarS(a.slice("--split-string=".length));
        if (m) return m;
        continue;
      }
      if (!finOpts && /^-[iv0]*S/.test(a)) {
        const resto = a.slice(a.indexOf("S") + 1);
        const m = resto ? revisarS(resto) : args[k + 1] ? revisarS(args[++k]!) : "";
        if (m) return m;
        continue;
      }
      if (!finOpts && a.startsWith("-")) continue;
      if (/^\w+=/.test(a)) continue;
      return seguir(k);
    }
    return "";
  }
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
    if (c < 0) return "";
    const pegado = args[c]!.slice(2);
    const resto = !pegado && args.length - (c + 1) === 1 ? [args[c + 1]!] : (crudasArgs ?? args).slice(c + 1);
    return analizar([pegado, ...resto].join(" ").trim(), true, hondo + 1);
  }
  if (nombre === "powershell" || nombre === "pwsh") return revisarPowerShell(args, hondo);
  if (nombre === "find") {
    let enExec = false;
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (enExec) {
        if (a === ";" || a === "+") enExec = false;
        continue;
      }
      if (a === "-delete") return borra("find -delete");
      if (/^-(?:exec|execdir|ok|okdir)$/.test(a)) {
        // `{}` como programa es lo que find encontró: no es ninguno de los vedados si no lo nombra.
        if (args[k + 1] !== "{}") {
          const m = seguir(k + 1);
          if (m) return m;
        }
        enExec = true;
        continue;
      }
      if (FIND_OPT_CON_VALOR.has(a)) k++;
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
    return revisar(["npx", ...resto], win, hondo + 1, pwsh);
  }
  if (nombre === "npx" || nombre === "bunx" || nombre === "pnpx") {
    let finOpts = false;
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (!finOpts && a === "--") { finOpts = true; continue; }
      if (!finOpts && (a === "-p" || a === "--package" || a === "-w" || a === "--workspace")) { k++; continue; }
      if (!finOpts && (a === "-c" || a === "--call" || /^-[a-z]*c$/i.test(a))) {
        const m = args[k + 1] ? texto(args[k + 1]!) : "";
        if (m) return m;
        k++;
        continue;
      }
      if (!finOpts && a.startsWith("--call=")) {
        const m = texto(a.slice("--call=".length));
        if (m) return m;
        continue;
      }
      if (!finOpts && /^-c.+/.test(a)) {
        const m = texto(a.slice(2));
        if (m) return m;
        continue;
      }
      if (!finOpts && a.startsWith("-")) continue;
      const bin = a.replace(/(?<=.)@[^/\\]+$/, "");
      return revisar([bin, ...args.slice(k + 1)], win, hondo + 1, pwsh);
    }
    return "";
  }
  if (!Object.hasOwn(ENVOLTORIOS, nombre)) return "";
  if (nombre === "command" && args.some((a) => /^-[vV]$/.test(a))) return ""; // sólo pregunta dónde está
  if (nombre === "script") {
    for (let k = 0; k < args.length; k++) {
      const a = args[k]!;
      if (a === "--") break;
      if (a === "-c" || a === "--command" || /^-[a-z]*c$/i.test(a)) return args[k + 1] ? texto(args[k + 1]!) : "";
      if (a.startsWith("--command=")) return texto(a.slice("--command=".length));
    }
    return "";
  }
  let salta = SALTA_UNO.has(nombre) ? 1 : 0;
  let finOpts = false;
  let saltoTitulo = false;
  let inicio = args.length;
  for (let k = 0; k < args.length; k++) {
    const a = args[k]!;
    if (!finOpts && a === "--") {
      finOpts = true;
      continue;
    }
    if (!finOpts && (ENVOLTORIOS[nombre]!.includes(a) || (win && nombre === "start" && /^\/d$/i.test(a)))) k++;
    else if (!finOpts && (a.startsWith("-") || (win && /^\/\w/.test(a) && nombre === "start"))) continue;
    else if (win && nombre === "start" && !finOpts && !saltoTitulo && crudasArgs?.[k]?.startsWith('"') && k + 1 < args.length) {
      saltoTitulo = true;
      continue;
    } else if (salta) salta--;
    else if (/^\w+=/.test(a)) continue;
    else {
      inicio = k;
      break;
    }
  }
  if (inicio >= args.length) return "";
  if (CON_TEXTO.has(nombre) && /\s/.test(args[inicio]!) && !/^\w+=/.test(args[inicio]!)) {
    return texto(args[inicio]!);
  }
  return seguir(inicio);
}

function analizar(cmd: string, win: boolean, hondo: number, pwsh = false): string {
  if (hondo > HONDO) return noSe("demasiados comandos uno dentro de otro");
  const l = leer(cmd, win);
  if (l.motivo) return l.motivo;
  for (let idx = 0; idx < l.comandos.length; idx++) {
    const m = revisar(l.comandos[idx]!, win, hondo, pwsh, l.crudas[idx]);
    if (m) return m;
  }
  for (const a of l.anidados) {
    const m = analizar(a, win, hondo + 1, pwsh);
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
  return analizar(cmd, plat === "win32", 0) || aMedias(cmd);
}

/** `python3 …/guardia_pruebas.py` (o `"$PA_GUARDIA"`) sin nada detrás: el guardia solo no comprueba nada. */
const GUARDIA_SOLA =
  /(?:^|[;&|(]\s*)(?:\w+=\S+\s+)*(?:(?:\S*[\/\\])?(?:python[\d.]*|py)(?:\.exe)?\s+(?:-[A-Za-z]+\s+)*)?["']?(?:(?:[^\s"';&|]*[\/\\])?guardia_pruebas\.py|\$\{?PA_GUARDIA\}?|%PA_GUARDIA%)["']?(?:\s+--)?(?=\s*(?:$|[;&|)]|\d?>))/;

/** Lo que quedó a medio escribir aunque el shell lo pueda leer: termina en `--`, o es el guardia de las pruebas sin comando. */
function aMedias(cmd: string): string {
  if (/(?:^|\s)--\s*$/.test(cmd)) return cortado("termina en «--»");
  return GUARDIA_SOLA.test(cmd) ? cortado("«guardia_pruebas.py» sin nada que correr") : "";
}
