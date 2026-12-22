// Qué archivos corre un comando de shell cualquiera (el que pide un líder, el de un item del tablero o el que editó la persona), para avisar,
// mostrarlos y no correr otro del que se leyó. Puro, sin Node: lo usan sudo-comando.ts, sudo-archivos.ts y la ventana.
// Lo prueba tests/sudo-archivos.test.ts.
//
// No es un shell: sigue lo que se puede saber leyendo (rutas escritas enteras, `cd` a una carpeta escrita, `sh -c '…'`, `$(…)`, un documento
// que lee un shell). Lo que corre y no se puede saber cuál es queda en `dudoso`, y el comando no se corre.

/** `ruta`: absoluta, relativa a la carpeta personal (`./x/y.sh`) o el nombre suelto de un programa. `seguro`: lo corre sí o sí; si no, sólo si el archivo se puede ejecutar. */
export type Candidato = { ruta: string; seguro: boolean };
type Palabra = { texto: string; literal: boolean };
type Tramo = { palabras: Palabra[]; nivel: number; doc: string };

const lista = (s: string) => new Set(s.split(" "));
const INTERPRETE = /^(?:(?:ba|da|z|k|fi)?sh|python[\d.]*|perl|ruby|node|deno|bun|lua|php|source|\.)$/;
const DE_SHELL = /^(?:(?:ba|da|z|k|fi)?sh|eval|su|ssh)$/;
const EXTENSION = /\.(?:sh|bash|zsh|fish|py|pl|rb|js|mjs|cjs|ts|lua|php|run|bin|appimage)$/i;
/** Corren lo que sigue. */
const ENVUELVEN = lista("env nice ionice nohup setsid timeout exec command builtin xargs stdbuf systemd-run strace time then else do if elif while until ! {");
/** Reciben archivos como dato: no los corren. */
const NO_CORREN = lista("cat head tail ls stat du df rm rmdir mkdir touch tee cp mv ln chown chgrp chmod chattr setfacl install echo printf grep egrep sed diff cmp file wc sort sha256sum md5sum tar rsync readlink realpath dirname basename test [ [[ mount umount");
/** Del sistema o del shell mismo: no hace falta ir a buscar dónde están. */
const DEL_SISTEMA = lista("cd pushd popd exit export set unset true false read wait trap umask fi done esac } id whoami sleep date hostname uname kill pkill pgrep ps ss ip systemctl journalctl dmesg pacman apt apt-get paccache smartctl");

/** De ahí no se corre nada: lo puede cambiar cualquiera, o es otro nombre de algo que no se ve. */
const NO_SE_CORRE_DE = /^\/(?:tmp|var\/tmp|dev\/shm|(?:var\/)?run\/user|proc|dev\/fd)(?:\/|$)/;
export const esTemporal = (ruta: string): boolean => NO_SE_CORRE_DE.test(ruta);
/** ¿Es un guion aunque el archivo no tenga permiso de ejecución? */
export const esGuion = (a: Candidato): boolean => a.seguro || EXTENSION.test(a.ruta);

/** Una ruta en una sola forma: sin `.`, `..` ni barras de más. */
function normal(ruta: string): string {
  const entera = ruta.startsWith("/");
  const partes: string[] = [];
  for (const p of ruta.split("/")) {
    if (p === ".." && partes.length && partes.at(-1) !== "..") partes.pop();
    else if (p && p !== "." && !(p === ".." && entera)) partes.push(p);
  }
  return `${entera ? "/" : "./"}${partes.join("/")}`;
}

/** Los tramos de un comando, con sus palabras ya sin comillas. `adentro`: lo que corre dentro de `$(…)` y de las comillas invertidas. */
function tramosShell(s: string): { tramos: Tramo[]; adentro: string[] } {
  let nivel = 0;
  const tramos: Tramo[] = [{ palabras: [], nivel, doc: "" }];
  const adentro: string[] = [];
  const docs: { fin: string; de: Tramo }[] = [];
  let p = null as Palabra | null;
  let redir = "";
  let i = 0;
  const sumar = (texto: string, literal = true) => {
    p = { texto: (p?.texto ?? "") + texto, literal: (p?.literal ?? true) && literal };
  };
  const cerrar = () => {
    if (!p) return;
    if (redir === "<<") docs.push({ fin: p.texto, de: tramos.at(-1)! });
    // Lo que entra por `<` puede ser lo que corre (`sh < x`): va como un argumento más.
    else if (redir !== ">") tramos.at(-1)!.palabras.push(p);
    p = null;
    redir = "";
  };
  /** `$x`, `${x}`, `$(…)` o comillas invertidas, desde `i`. */
  const cambia = () => {
    const desde = i;
    if (s[i] === "`") {
      const fin = s.indexOf("`", i + 1);
      i = fin < 0 ? s.length : fin + 1;
      adentro.push(s.slice(desde + 1, i - 1));
    } else if (s[i + 1] === "(" || s[i + 1] === "{") {
      const [abre, cierra] = s[i + 1] === "(" ? ["(", ")"] : ["{", "}"];
      let hondo = 0;
      for (i++; i < s.length; i++) {
        if (s[i] === "\\") i++;
        else if (s[i] === "'" && abre === "(") i = Math.max(i, s.indexOf("'", i + 1));
        else if (s[i] === abre) hondo++;
        else if (s[i] === cierra && --hondo === 0) break;
      }
      i++;
      if (abre === "(" && s[desde + 2] !== "(") adentro.push(s.slice(desde + 2, i - 1));
    } else i += /^\$(?:\w+|[@*#?$!-])?/.exec(s.slice(i))![0].length;
    sumar(s.slice(desde, i), false);
  };
  while (i < s.length) {
    const c = s[i]!;
    if (c === "\\") {
      if (s[i + 1] !== "\n") sumar(s[i + 1] ?? "");
      i += 2;
    } else if (c === "'") {
      const fin = s.indexOf("'", i + 1);
      sumar(s.slice(i + 1, fin < 0 ? s.length : fin));
      i = fin < 0 ? s.length : fin + 1;
    } else if (c === '"') {
      sumar("");
      for (i++; i < s.length && s[i] !== '"'; ) {
        if (s[i] === "$" || s[i] === "`") cambia();
        else {
          if (s[i] === "\\" && '"\\$`'.includes(s[i + 1] ?? " ")) i++;
          sumar(s[i++] ?? "");
        }
      }
      i++;
    } else if (c === "$" || c === "`") cambia();
    else if (c === " " || c === "\t") {
      cerrar();
      i++;
    } else if (c === "#" && !p) i = s.indexOf("\n", i) < 0 ? s.length : s.indexOf("\n", i);
    else if (c === "<" || c === ">" || (c === "&" && s[i + 1] === ">")) {
      if (p && /^\d+$/.test(p.texto)) p = null;
      cerrar();
      const op = /^(?:<<<|<<-?|<>|<&|&>>?|>>|>&|>\||[<>])/.exec(s.slice(i))![0];
      redir = op === "<<" || op === "<<-" ? "<<" : op.startsWith("<") && op !== "<&" ? "<" : ">";
      i += op.length;
    } else if (";&|()\n".includes(c)) {
      cerrar();
      redir = "";
      i++;
      if (c === "(") nivel++;
      if (c === ")") nivel = Math.max(0, nivel - 1);
      if (c === "\n")
        for (const d of docs.splice(0)) {
          const lineas = s.slice(i).split("\n");
          const n = lineas.findIndex((l) => l.replace(/^\t+/, "") === d.fin);
          d.de.doc = lineas.slice(0, n < 0 ? undefined : n).join("\n");
          i = n < 0 ? s.length : i + lineas.slice(0, n + 1).join("\n").length + 1;
        }
      tramos.push({ palabras: [], nivel, doc: "" });
    } else {
      // Un comodín, `{a,b}` y `~` los cambia el shell. `[`, `[[`, `{` y `{}` solos, no.
      const cambiado = "*?".includes(c) || ("[{".includes(c) && s[i - 1] !== "[" && !/^(?:\[\[?|\{\}?)(?:[\s;]|$)/.test(s.slice(i))) || (c === "~" && !p);
      sumar(c, !cambiado);
      i++;
    }
  }
  cerrar();
  return { tramos, adentro };
}

/**
 * Los archivos que un comando corre o puede correr. `dudoso`: uno que corre y que no se puede saber cuál es (una variable, un comodín, `~`,
 * que como root es otra carpeta).
 */
export function archivosQueCorre(comando: string): { archivos: Candidato[]; dudoso: string | null } {
  const vistos = new Map<string, boolean>();
  let dudoso: string | null = null;
  const nombreDe = (w: Palabra) => w.texto.replace(/^.*\//, "");
  const anotar = (ruta: string, seguro: boolean) => void vistos.set(ruta, seguro || vistos.get(ruta) === true);
  /** `estricto`: es un comando sí o sí, y no un texto que podría serlo. */
  function mirar(s: string, estricto: boolean, hondo: number) {
    const { tramos, adentro } = tramosShell(s);
    const duda = (w: Palabra) => {
      if (estricto) dudoso ??= w.texto;
    };
    // `cat x | sh`: lo que otro programa lee es lo que corre.
    const porEntrada = tramos.some((t) => {
      const n = t.palabras.findIndex((w) => INTERPRETE.test(nombreDe(w)));
      return n >= 0 && !t.doc && t.palabras.slice(n + 1).every((w) => /^-(?!\w*c$)/.test(w.texto));
    });
    /** La carpeta en cada nivel de paréntesis; `null`: no se sabe. */
    const carpetas: (string | null)[] = ["."];
    for (const t of tramos) {
      while (carpetas.length <= t.nivel) carpetas.push(carpetas.at(-1)!);
      carpetas.length = t.nivel + 1;
      const base = carpetas.at(-1)!;
      const archivo = (w: Palabra, ruta: string, seguro: boolean) => {
        const entera = ruta.startsWith("/");
        if (w.literal && (base !== null || entera)) anotar(normal(entera ? ruta : `${base}/${ruta}`), seguro);
        else if (seguro || EXTENSION.test(ruta)) duda(w);
      };
      // Lo que va adelante del programa: variables, palabras del shell y programas que corren a otro, con sus opciones.
      let ps = t.palabras;
      while (ps[0]) {
        const envuelve = ps[0].literal && ENVUELVEN.has(nombreDe(ps[0]));
        if (!envuelve && !/^\w+\+?=/.test(ps[0].texto)) break;
        ps = ps.slice(1);
        while (envuelve && ps[0] && /^(?:-|[\d.]+[smhd]?$|\w+=)/.test(ps[0].texto)) ps = ps.slice(1);
      }
      const [w, ...args] = ps;
      if (!w || /^(?:for|case|select|function)$/.test(w.texto)) continue;
      const nombre = nombreDe(w);
      if (w.texto.includes("/")) archivo(w, w.texto, true);
      else if (!w.literal) {
        if (/[$`]/.test(w.texto)) duda(w);
      } else if (/^[\w.+-]+$/.test(nombre) && !INTERPRETE.test(nombre) && !NO_CORREN.has(nombre) && !DEL_SISTEMA.has(nombre)) anotar(nombre, false);
      if (nombre === "cd" || nombre === "pushd") {
        const a = args.find((x) => !x.texto.startsWith("-"));
        const entera = a?.texto.startsWith("/");
        carpetas[t.nivel] = !a?.literal || (base === null && !entera) ? null : normal(entera ? a.texto : `${base}/${a.texto}`);
        continue;
      }
      if (NO_CORREN.has(nombre) && !porEntrada) continue;
      let guionEn = -1;
      if (INTERPRETE.test(nombre)) {
        const codigo = args.findIndex((x) => /^-(?:\w*c|e|m)$/.test(x.texto));
        const guion = args.findIndex((x, n) => !x.texto.startsWith("-") && args[n - 1]?.texto !== "-o");
        if (guion >= 0 && (codigo < 0 || guion < codigo)) {
          archivo(args[guion]!, args[guion]!.texto, true);
          guionEn = guion;
        }
      }
      if (t.doc && hondo && DE_SHELL.test(nombre)) mirar(t.doc, estricto, hondo - 1);
      for (const [n, x] of args.entries()) {
        if (n === guionEn) continue;
        // Lo que corre un shell (`sh -c '…'`) es un comando. En los demás, un texto con espacios puede serlo, pero la duda no vale.
        const codigo = DE_SHELL.test(nombre) && (nombre === "eval" || nombre === "ssh" || /^-\w*c$/.test(args[n - 1]?.texto ?? ""));
        if (codigo || /\s/.test(x.texto)) {
          if (hondo) mirar(x.texto, estricto && x.literal && codigo, hondo - 1);
          continue;
        }
        const ruta = x.texto.replace(/^(?:[^=/]*=|-\w(?=\/))/, "");
        if (ruta.includes("/") || EXTENSION.test(ruta)) archivo(x, ruta, NO_CORREN.has(nombre));
      }
    }
    if (hondo) for (const a of adentro) mirar(a, estricto, hondo - 1);
  }
  mirar(comando, true, 4);
  return { archivos: [...vistos].map(([ruta, seguro]) => ({ ruta, seguro })), dudoso };
}
