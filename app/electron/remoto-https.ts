// HTTPS para el acceso desde el celular. El proxy de Tailscale apunta a una IP donde ya escucha Trama.
import { execFile, type ExecFileOptionsWithStringEncoding } from "node:child_process";
import { readFile, unlink } from "node:fs/promises";
import os from "node:os";
import { paraLanzar, resolverTailscale } from "./binario.ts";
import { escribirAtomico } from "./pa.js";
import { plataformaActual, type Plataforma } from "./rutas.ts";
import { guardadoSeguro } from "./reintento.ts";

export type AvisoHttpsRemoto = { tipo: "operador" } | { tipo: "activar"; enlace: string };
type Resultado = { url: string; aviso?: AvisoHttpsRemoto };
type Comando = { ok: boolean; salida: string; error: string };
type Ejecutar = (
  file: string, args: string[], opciones: ExecFileOptionsWithStringEncoding,
  fin: (err: Error | null, stdout: string, stderr: string) => void,
) => unknown;

export function cliServe(plat: Plataforma = plataformaActual(), ejecutar: Ejecutar = execFile, existe?: (ruta: string) => boolean) {
  return (args: string[]) => {
    const env = process.env;
    const bin = resolverTailscale(env, os.homedir(), existe, plat);
    const { file, args: argv, verbatim } = paraLanzar(bin, ["serve", ...args], env, plat);
    // Si el CLI espera el consentimiento en el navegador, conserva el enlace que ya imprimió.
    return new Promise<Comando>((resolve) => {
      ejecutar(file, argv, {
        encoding: "utf8", timeout: 5000, maxBuffer: 1024 * 1024, windowsHide: true, windowsVerbatimArguments: verbatim,
      }, (err, salida, error) => resolve({ ok: !err, salida, error: [error, err?.message].filter(Boolean).join("\n") }));
    });
  };
}

type ConfigServe = {
  TCP?: Record<string, { HTTPS?: boolean }>;
  Web?: Record<string, { Handlers?: Record<string, { Proxy?: string }> }>;
  AllowFunnel?: Record<string, boolean>;
  Foreground?: Record<string, ConfigServe>;
};
type Ruta = { nombre: string; puerto: number; destino: string };
const nombreValido = (nombre: string) => /^[a-z0-9-]+\.[a-z0-9.-]+\.ts\.net$/i.test(nombre);
const host = ({ nombre, puerto }: Ruta) => `${nombre}:${puerto}`;
const coincide = (c: ConfigServe, ruta: Ruta) =>
  c.TCP?.[ruta.puerto]?.HTTPS === true &&
  c.AllowFunnel?.[host(ruta)] !== true &&
  c.Web?.[host(ruta)]?.Handlers?.["/"]?.Proxy?.replace(/\/$/, "") === ruta.destino;

function avisoDe({ salida, error }: Comando, plat: Plataforma): AvisoHttpsRemoto | undefined {
  const texto = `${salida}\n${error}`;
  const enlace = texto.match(/https:\/\/login\.tailscale\.com\/(?:f\/serve|admin\/dns)(?:[/?#][^\s<>"']*)?(?=\s|$)/i)?.[0];
  if (enlace) return { tipo: "activar", enlace };
  if (plat === "linux" && /--operator|access denied|permission denied|requires root/i.test(texto)) return { tipo: "operador" };
  if (/(?:serve|https|certificates?).{0,60}(?:not enabled|disabled)/i.test(texto)) {
    return { tipo: "activar", enlace: "https://login.tailscale.com/admin/dns" };
  }
}

async function rutaPropia(archivo: string): Promise<Ruta | null> {
  try {
    const r = JSON.parse(await readFile(archivo, "utf8")) as Partial<Ruta> | null;
    if (!r || typeof r.nombre !== "string" || !nombreValido(r.nombre) || typeof r.destino !== "string") return null;
    if (typeof r.puerto !== "number" || !Number.isInteger(r.puerto) || r.puerto < 1 || r.puerto > 65535) return null;
    return r as Ruta;
  } catch {
    return null;
  }
}

/** Sólo se retira la ruta que creó Trama, si sigue apuntando al mismo destino privado. */
export function remotoHttps(archivo: string, plat: Plataforma = plataformaActual(), correr = cliServe(plat)) {
  const estado = async () => {
    const r = await correr(["status", "--json"]);
    if (r.ok) {
      try {
        const c = JSON.parse(r.salida);
        if (c === null || (typeof c === "object" && !Array.isArray(c))) return { config: (c ?? {}) as ConfigServe };
      } catch {}
    }
    return { aviso: avisoDe(r, plat) };
  };
  // La ruta que creó Trama y falta anotar: sin ese registro, apagar el acceso remoto no la retiraría nunca.
  let creada: Ruta | null = null;
  const anotarRuta = guardadoSeguro(async () => {
    if (creada) await escribirAtomico(archivo, JSON.stringify(creada));
  });
  const laPropia = async () => creada ?? (await rutaPropia(archivo));
  const retirar = async (c: ConfigServe, r: Ruta) => {
    if (coincide(c, r) && !(await correr([`--https=${r.puerto}`, "off"])).ok) return false;
    creada = null;
    await unlink(archivo).catch(() => {});
    return true;
  };
  return {
    async apagar(nombreActual: () => Promise<string | undefined>) {
      const r = await laPropia();
      if (!r || r.nombre !== await nombreActual()) return;
      const { config } = await estado();
      if (config) await retirar(config, r);
    },
    async preparar(nombre: string, ips: string[], puertoHttp: number): Promise<Resultado> {
      const http = { url: `http://${nombre}:${puertoHttp}/` };
      if (!nombreValido(nombre) || !ips.length) return http;
      const destinos = ips.map((ip) => `http://${ip.includes(":") ? `[${ip}]` : ip}:${puertoHttp}`);
      const inicial = await estado();
      let c = inicial.config;
      if (!c) return { ...http, aviso: inicial.aviso };
      const propia = await laPropia();
      if (propia?.nombre === nombre && (!destinos.includes(propia.destino) || propia.puerto === puertoHttp)) {
        if (!await retirar(c, propia)) return http;
        c = (await estado()).config;
        if (!c) return http;
      }

      const configs = [c, ...Object.values(c.Foreground ?? {})];
      const esPublico = (puerto: number) => configs.some((s) => s.AllowFunnel?.[`${nombre}:${puerto}`] === true);
      const https = (puerto: number) => ({ url: `https://${nombre}${puerto === 443 ? "" : `:${puerto}`}/` });
      for (const s of configs) {
        for (const p of Object.keys(s.TCP ?? {}).map(Number)) {
          if (p !== puertoHttp && !esPublico(p) && destinos.some((destino) => coincide(s, { nombre, puerto: p, destino }))) return https(p);
        }
      }
      // No reemplazar un proxy, un reenvío TCP ni un puerto de Funnel que ya estén configurados.
      const puerto = [8443, 443, 8444].find((p) => p !== puertoHttp && !esPublico(p) && configs.every((s) => !s.TCP?.[p]));
      if (puerto === undefined) return http;
      const ruta = { nombre, puerto, destino: destinos[0] };
      const creado = await correr(["--bg", `--https=${puerto}`, ruta.destino]);
      const aviso = avisoDe(creado, plat);
      if (!creado.ok || aviso) return { ...http, aviso };
      // El CLI puede salir con código 0 aunque todavía espere que habiliten HTTPS en la cuenta.
      const final = (await estado()).config;
      if (!final || !coincide(final, ruta)) return http;
      creada = ruta;
      await anotarRuta();
      return https(puerto);
    },
  };
}
