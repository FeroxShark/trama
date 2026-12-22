// Los guiones que corre un comando con sudo: lo que hay en cada archivo que corre y que la persona (o un worker, que es el mismo usuario) puede
// cambiar sin contraseña. De un `.sh` el comando dice sólo la ruta: la fila avisa, muestra el contenido y guarda su huella con «Ya lo leí», y
// `correrSudo` (sudo-pedidos.ts) la vuelve a mirar ya como root, justo antes de correr.
//
// Se mira en la máquina donde va a correr, sin sudo y con el mismo guion de sh, acá o por ssh. Cuenta como «se puede cambiar» si el usuario
// puede escribir el archivo, alguna carpeta de su ruta o alguna de los enlaces que lleva. Lo prueba tests/sudo-archivos.test.ts.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { esSecreto } from "./archivo-ver.ts";
import { archivosQueCorre, esGuion, esTemporal } from "./sudo-corre.ts";
import { sinSudo } from "./sudo-comando.ts";

/** Hasta dónde se muestra un guion, en bytes. */
export const LIMITE_TEXTO = 128 * 1024;
const TOPE_MS = 15_000;

export type ArchivoSudo = {
  /** La que corre el comando, entera. */
  ruta: string;
  /** A dónde lleva, si es un enlace. */
  real: string;
  /** sha256 de lo que hay. */
  huella: string;
  bytes: number;
  /** `null`: compilado, o de los que no se muestran (claves). */
  texto: string | null;
  /** `texto` no entró entero. */
  cortado: boolean;
};
/** `sin mirar`: no se pudo (la máquina no contesta, o el archivo no se deja leer): no se corre. */
export type VistaArchivos = { archivos: ArchivoSudo[] } | { error: "temporal" | "sin ruta" | "sin mirar" };
export type Mirador = (maquina: string, comando: string) => Promise<VistaArchivos>;

/** Lo que la persona tuvo a la vista al decir «Ya lo leí»: a qué host va y la huella de cada archivo. */
export type Leido = { host?: string; archivos?: Record<string, string> };
export function leidoDe(x: unknown): Leido {
  const o = (x && typeof x === "object" ? x : {}) as { host?: unknown; archivos?: unknown };
  const archivos = Object.entries(o.archivos && typeof o.archivos === "object" ? o.archivos : {}).filter((e): e is [string, string] => typeof e[1] === "string");
  return { ...(typeof o.host === "string" ? { host: o.host } : {}), archivos: Object.fromEntries(archivos) };
}
/** ¿Alguno no se leyó, o cambió desde entonces? */
export const cambioAlguno = (archivos: readonly ArchivoSudo[], leido: Leido): boolean => archivos.some((a) => !a.huella || !Object.hasOwn(leido.archivos ?? {}, a.ruta) || leido.archivos![a.ruta] !== a.huella);

/** Por cada archivo que se puede cambiar, una línea: qué argumento es, si se puede ejecutar, su tamaño, su huella y, en base64, ruta, destino y contenido. */
const SONDA = `PATH=/usr/sbin:/usr/bin:/sbin:/bin; export PATH
se_puede() { e=$1; while :; do [ -w "$e" ] && return 0; [ "$e" = / ] && return 1; e=$(dirname -- "$e"); done; }
n=0
for p; do
  n=$((n + 1)); q=
  case $p in
    /*) q=$p ;;
    */*) q=$(pwd)/$p ;;
    *) for d in /usr/local/sbin /usr/local/bin /usr/sbin /usr/bin /sbin /bin; do [ -f "$d/$p" ] && [ -x "$d/$p" ] && { q=$d/$p; break; }; done ;;
  esac
  [ -n "$q" ] && [ -f "$q" ] || continue
  r=$(readlink -f -- "$q"); w=0; s=$q; k=0
  se_puede "$r" && w=1
  while [ $w = 0 ]; do
    se_puede "$s" && w=1
    [ -L "$s" ] && [ $k -lt 40 ] || break
    k=$((k + 1)); t=$(readlink -- "$s")
    case $t in /*) s=$t ;; *) s=$(dirname -- "$s")/$t ;; esac
  done
  [ $w = 1 ] || continue
  x=0; [ -x "$r" ] && x=1
  h=$(sha256sum <"$r" 2>/dev/null | cut -c1-64)
  echo "$n $x $(wc -c <"$r" 2>/dev/null || echo 0) \${h:--} $(printf %s "$q" | base64 -w0) $(printf %s "$r" | base64 -w0) $(head -c ${LIMITE_TEXTO} -- "$r" 2>/dev/null | base64 -w0)"
done
echo fin`;

const citado = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

function correr(bin: string, args: string[]): Promise<string | null> {
  return new Promise((listo) => {
    let salida = "";
    const p = spawn(bin, args, { windowsHide: true, stdio: ["ignore", "pipe", "ignore"], cwd: homedir() });
    const reloj = setTimeout(() => p.kill("SIGKILL"), TOPE_MS);
    p.stdout.setEncoding("utf8").on("data", (d: string) => (salida += d));
    p.on("error", () => (clearTimeout(reloj), listo(null)));
    p.on("close", (c) => (clearTimeout(reloj), listo(c === 0 && salida.endsWith("fin\n") ? salida : null)));
  });
}

/** `ssh`: el programa (ruta absoluta). Las máquinas se leen en cada uso, como en `correrSudo`. */
export function crearMirador(maquinas: Record<string, { host?: string }> | (() => Record<string, { host?: string }>), o: { ssh: string; plataforma?: NodeJS.Platform }): Mirador {
  return async (maquina, comando) => {
    const todas = typeof maquinas === "function" ? maquinas() : maquinas;
    const { archivos: van, dudoso } = archivosQueCorre(sinSudo(comando) ?? comando);
    if (dudoso !== null) return { error: "sin ruta" };
    if (van.some((a) => esGuion(a) && esTemporal(a.ruta))) return { error: "temporal" };
    if (!van.length) return { archivos: [] };
    if (!Object.hasOwn(todas, maquina)) return { error: "sin mirar" };
    const host = todas[maquina]!.host;
    if (!host && (o.plataforma ?? process.platform) === "win32") return { error: "sin mirar" };
    const args = ["-c", SONDA, "sh", ...van.map((a) => a.ruta)];
    const salida = await (host ? correr(o.ssh, ["-T", "-o", "BatchMode=yes", host, ["/bin/sh", ...args].map(citado).join(" ")]) : correr("/bin/sh", args));
    if (salida === null) return { error: "sin mirar" };
    const archivos: ArchivoSudo[] = [];
    for (const linea of salida.trimEnd().split("\n").slice(0, -1)) {
      const [n, x, tam, sha, q, r, dato] = linea.split(" ");
      const de = (b: string | undefined) => Buffer.from(b ?? "", "base64");
      const contenido = de(dato);
      // Un archivo que sólo se nombra y no se puede ejecutar no lo corre nadie.
      if (x !== "1" && !esGuion(van[Number(n) - 1]!) && contenido.subarray(0, 2).toString() !== "#!") continue;
      const ruta = de(q).toString();
      const real = de(r).toString();
      if (esTemporal(real)) return { error: "temporal" };
      if (sha === "-") return { error: "sin mirar" };
      const bytes = Number(tam);
      const cortado = bytes > contenido.length;
      // De lo que se muestra entero, la huella es la de lo que se muestra: pudo cambiar entre una lectura y la otra.
      const huella = cortado ? sha! : createHash("sha256").update(contenido).digest("hex");
      const oculto = contenido.subarray(0, 8192).includes(0) || esSecreto(real) || real.split("/").includes(".secretos");
      if (!archivos.some((a) => a.ruta === ruta)) archivos.push({ ruta, real, huella, bytes, texto: oculto ? null : contenido.toString("utf8"), cortado });
    }
    return { archivos };
  };
}
