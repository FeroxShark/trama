// Quién es quién en la tailnet, para el acceso remoto (electron/remoto.ts). La identidad no la
// dice el pedido: la dice Tailscale. `tailscale status` cuenta quién es esta máquina (sus IPs, su
// nombre, su dueño) y `tailscale whois <ip>` de qué nodo y de qué usuario es la IP que se conectó
// (la IP de origen dentro de la tailnet la autentica WireGuard: no se puede falsificar).
// Ninguno de los dos pide sudo. Puro salvo `tailnet()`: lo prueba tests/tailnet.test.ts.
import { execFile } from "node:child_process";
import os from "node:os";
import { resolverTailscale } from "./binario.ts";
import { esMaquinaId, esNodoEstable, WORKERS_OTRA_MAQUINA_ACTIVO, type ConfigMaquinas } from "./maquinas-config.ts";

/** Esta máquina en la tailnet. */
export type Yo = {
  /** Sus IPs de Tailscale (v4 y, si hay, v6): sólo en esas se escucha. */
  ips: string[];
  /** Su nombre entero de MagicDNS, sin el punto final. */
  nombre: string;
  /** El sufijo de la tailnet (`<algo>.ts.net`). */
  sufijo: string;
  /** El id del usuario dueño de este nodo. */
  usuario: number;
  /** Identidad estable de este nodo en Tailscale (`Self.ID`), si Tailscale la informa. */
  nodo?: string;
};

/** El nodo dueño de una IP: su sistema (`Hostinfo.OS`: android, iOS, windows…), su primera IP y su identidad estable (`Node.StableID`), si Tailscale las dice. */
export type Nodo = {
  nombre: string;
  usuario: number;
  etiquetado: boolean;
  sistema?: string | null;
  /** El modelo del equipo (`Hostinfo.DeviceModel`: «iPad13,4»), si es un celular o una tablet. */
  modelo?: string;
  ip?: string | null;
  /** Identidad estable del nodo en Tailscale (`Node.StableID`), sensible a mayúsculas. */
  nodo?: string;
  /** Falso sólo si Tailscale informa explícitamente `MachineAuthorized: false`. */
  autorizado?: boolean;
};

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" ? (x as Record<string, unknown>) : null);
const sinPunto = (s: string) => s.replace(/\.$/, "").toLowerCase();

/** `tailscale status --json --peers=false` → esta máquina, o `null` si Tailscale no está andando. */
export function yoDe(json: unknown): Yo | null {
  const d = obj(json);
  const s = obj(d?.Self);
  if (!d || !s || d.BackendState !== "Running") return null;
  const ips = Array.isArray(s.TailscaleIPs) ? s.TailscaleIPs.filter((x): x is string => typeof x === "string") : [];
  const sufijo = typeof d.MagicDNSSuffix === "string" ? sinPunto(d.MagicDNSSuffix) : "";
  if (!ips.length || typeof s.DNSName !== "string" || typeof s.UserID !== "number" || !sufijo) return null;
  const nodo = esNodoEstable(s.ID) ? s.ID : undefined;
  return { ips, nombre: sinPunto(s.DNSName), sufijo, usuario: s.UserID, ...(nodo ? { nodo } : {}) };
}

/** `tailscale whois --json <ip>` → el nodo, o `null` si no se entiende. */
export function nodoDe(json: unknown): Nodo | null {
  const n = obj(obj(json)?.Node);
  if (!n || typeof n.Name !== "string" || typeof n.User !== "number") return null;
  const os = obj(n.Hostinfo)?.OS;
  const modelo = obj(n.Hostinfo)?.DeviceModel;
  const dir = Array.isArray(n.Addresses) ? n.Addresses.find((a): a is string => typeof a === "string") : undefined;
  const nodo = esNodoEstable(n.StableID) ? n.StableID : undefined;
  return {
    nombre: sinPunto(n.Name),
    usuario: n.User,
    etiquetado: Array.isArray(n.Tags) && n.Tags.length > 0,
    sistema: typeof os === "string" && os ? os.slice(0, 20) : null,
    ip: dir ? ipLimpia(dir.replace(/\/\d+$/, "")) || null : null,
    ...(typeof modelo === "string" && modelo ? { modelo: modelo.slice(0, 40) } : {}),
    ...(nodo ? { nodo } : {}),
    ...(n.MachineAuthorized === false ? { autorizado: false } : {}),
  };
}

/**
 * Sólo el usuario: el nodo es del mismo usuario que esta máquina (uno etiquetado no es de nadie) y es
 * uno de los dispositivos anotados (nombres cortos de la tailnet). Sin lista no entra nadie.
 */
export function permitido(yo: Yo, nodo: Nodo | null, dispositivos: readonly string[]): boolean {
  if (!nodo || nodo.etiquetado || nodo.autorizado === false || nodo.usuario !== yo.usuario) return false;
  return dispositivos.some((d) => nodo.nombre === `${d.toLowerCase()}.${yo.sufijo}`);
}

/** Identidad autenticada de un par remoto para `workers:entreMaquinas`. */
export type ParAutorizado = {
  /** Id corto de la máquina del par según `maquinas.json` (nunca tomado de un alias o encabezado del cliente). */
  maquina: string;
  /** Nombre para mostrar del par. */
  nombre: string;
  /** Identidad estable del nodo en Tailscale (`Node.StableID`). */
  nodo: string;
  /** Generación de la autorización vigente (`>= 1`). */
  generacion: number;
  /** Nombre MagicDNS del nodo tal como lo informó `tailscale whois`. */
  dns: string;
  /** Primera IP de tailnet del nodo, si `whois` la informó. */
  ip: string | null;
};

/** Por qué se rechazó un par para `workers:entreMaquinas`. */
export type MotivoRechazoPar =
  | "capacidad-apagada"
  | "sin-tailnet"
  | "sin-nodo"
  | "nodo-no-autorizado"
  | "nodo-etiquetado"
  | "otro-usuario"
  | "otra-tailnet"
  | "sin-identidad-estable"
  | "mismo-nodo"
  | "par-no-configurado"
  | "par-deshabilitado"
  | "alias-no-coincide"
  | "generacion-distinta";

export type ResultadoPar = { ok: true; par: ParAutorizado } | { ok: false; motivo: MotivoRechazoPar };

export type OpcionesAutorizarPar = {
  /** Capacidad global de workers en otra máquina; por defecto `WORKERS_OTRA_MAQUINA_ACTIVO` (`false`). */
  capacidadActiva?: boolean;
  /**
   * Alias (`maquina`) opcional declarado por el cliente o esperado por la operación.
   * Nunca otorga autorización por sí solo; si viene y no coincide con el par autenticado, se rechaza.
   */
  alias?: string;
  /** Generación esperada (al consultar, acusar o continuar un pedido ya guardado). */
  generacionEsperada?: number;
};

/** Clave estable de autorización (`<nodo>@<generacion>`) para atar pedidos, consultas, acuses y continuaciones. */
export const clavePar = (par: Pick<ParAutorizado, "nodo" | "generacion">): string => `${par.nodo}@${par.generacion}`;

/**
 * Autentica un par de la tailnet para `workers:entreMaquinas`. Exige capacidad activa, `workers.habilitado`
 * en `maquinas.json`, mismo usuario y tailnet sin etiquetas, e identidad estable del nodo (`Node.StableID`)
 * configurada en `workers.pares`. El nombre DNS, el alias de `maquinas[]` y los encabezados del cliente
 * nunca alcanzan para autorizar.
 */
export function autorizarPar(
  yo: Yo | null,
  nodo: Nodo | null,
  config: ConfigMaquinas,
  opciones: OpcionesAutorizarPar = {},
): ResultadoPar {
  const activa = opciones.capacidadActiva ?? WORKERS_OTRA_MAQUINA_ACTIVO;
  if (!activa || config.workers?.habilitado !== true) return { ok: false, motivo: "capacidad-apagada" };
  if (!yo || !yo.sufijo) return { ok: false, motivo: "sin-tailnet" };
  if (!nodo) return { ok: false, motivo: "sin-nodo" };
  if (nodo.autorizado === false) return { ok: false, motivo: "nodo-no-autorizado" };
  if (nodo.etiquetado) return { ok: false, motivo: "nodo-etiquetado" };
  if (nodo.usuario !== yo.usuario) return { ok: false, motivo: "otro-usuario" };

  const cola = `.${yo.sufijo}`;
  const corto = nodo.nombre.endsWith(cola) ? nodo.nombre.slice(0, -cola.length) : "";
  if (!corto || corto.includes(".")) return { ok: false, motivo: "otra-tailnet" };

  if (!esNodoEstable(nodo.nodo)) return { ok: false, motivo: "sin-identidad-estable" };
  if ((yo.nodo && nodo.nodo === yo.nodo) || nodo.nombre === yo.nombre) return { ok: false, motivo: "mismo-nodo" };

  const coincidencias = config.workers.pares.filter((p) => p.nodo === nodo.nodo);
  if (coincidencias.length !== 1) return { ok: false, motivo: "par-no-configurado" };
  const par = coincidencias[0];
  if (!esMaquinaId(par.maquina) || par.maquina === config.esta || !Number.isSafeInteger(par.generacion) || par.generacion < 1) {
    return { ok: false, motivo: "par-no-configurado" };
  }
  if (!par.habilitado) return { ok: false, motivo: "par-deshabilitado" };

  if (opciones.alias !== undefined && opciones.alias !== par.maquina) return { ok: false, motivo: "alias-no-coincide" };
  if (opciones.generacionEsperada !== undefined && opciones.generacionEsperada !== par.generacion) {
    return { ok: false, motivo: "generacion-distinta" };
  }

  return {
    ok: true,
    par: {
      maquina: par.maquina,
      nombre: par.nombre,
      nodo: par.nodo,
      generacion: par.generacion,
      dns: nodo.nombre,
      ip: nodo.ip ?? null,
    },
  };
}

/** Atajo de `autorizarPar`: devuelve el par autenticado o `null` si se rechazó. */
export function esParAutorizado(
  yo: Yo | null,
  nodo: Nodo | null,
  config: ConfigMaquinas,
  opciones?: OpcionesAutorizarPar,
): ParAutorizado | null {
  const r = autorizarPar(yo, nodo, config, opciones);
  return r.ok ? r.par : null;
}

/** `::ffff:100.x` → `100.x`; sin zona. */
export const ipLimpia = (ip: string | undefined) => (ip ?? "").replace(/^::ffff:/i, "").replace(/%.*$/, "").toLowerCase();

/** Una IP y nada más (lo que va de argumento a `tailscale whois`). */
export const esIp = (s: string) => /^(\d{1,3}\.){3}\d{1,3}$/.test(s) || (/^[0-9a-f:]{2,39}$/.test(s) && s.includes(":"));

const BIN = resolverTailscale(process.env, os.homedir());
const correr = (args: string[]) =>
  new Promise<unknown>((resolve) => {
    execFile(BIN, args, { timeout: 5000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      try {
        resolve(JSON.parse(stdout));
      } catch {
        resolve(null);
      }
    });
  });

/** Cuánto se recuerda de quién es una IP (y que no es de nadie: que insistir no lance procesos). */
const RECUERDA_MS = 60_000;

/** La tailnet de verdad: pregunta con el CLI y recuerda un rato cada respuesta. */
export function tailnet(ahora: () => number = Date.now) {
  const vistos = new Map<string, { nodo: Promise<Nodo | null>; hasta: number }>();
  return {
    yo: async () => yoDe(await correr(["status", "--json", "--peers=false"])),
    quien(ip: string): Promise<Nodo | null> {
      if (!esIp(ip)) return Promise.resolve(null);
      const t = ahora();
      const v = vistos.get(ip);
      if (v && v.hasta > t) return v.nodo;
      if (vistos.size > 500) vistos.clear();
      const nodo = correr(["whois", "--json", ip]).then(nodoDe);
      vistos.set(ip, { nodo, hasta: t + RECUERDA_MS });
      return nodo;
    },
  };
}
