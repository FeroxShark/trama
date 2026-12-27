import { spawn, type ChildProcessByStdio, type SpawnOptionsWithStdioTuple } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Readable, Writable } from "node:stream";
import { paraLanzar } from "../binario.ts";
import { escribirJson } from "./base/archivo.ts";
import { claveDe, tomar } from "./base/lock.ts";

const TOPE_MS = 5_000;
const VIGENCIA_MS = 60_000;
const VENTANAS = ["primary", "secondary"] as const;
type Ventana = { usedPercent: number; windowDurationMins: number | null; resetsAt: number | null };
type Limites = Partial<Record<(typeof VENTANAS)[number], Ventana>>;
/** `plan`: el de la cuenta tal como lo dice Codex («free», «plus»…); falta si no lo dijo. */
export type LecturaCodex = { hora: number; limites: Limites; plan?: string };
type Cache = { intento: number; lectura: LecturaCodex | null };
type Hijo = ChildProcessByStdio<Writable, Readable, null>;
type Lanzador = (bin: string, args: string[], opciones: SpawnOptionsWithStdioTuple<"pipe", "pipe", "ignore">) => Hijo;
type Opciones = { env: NodeJS.ProcessEnv; lanzar?: Lanzador; reloj?: () => number };

const numero = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const objeto = (v: unknown): Record<string, unknown> => v && typeof v === "object" ? v as Record<string, unknown> : {};

function limitesDe(v: unknown): Limites | null {
  const limites: Limites = {};
  for (const k of VENTANAS) {
    const { usedPercent, windowDurationMins, resetsAt } = objeto(objeto(v)[k]);
    if (!numero(usedPercent)) continue;
    limites[k] = {
      usedPercent,
      windowDurationMins: numero(windowDurationMins) ? windowDurationMins : null,
      resetsAt: numero(resetsAt) && Math.abs(resetsAt) <= 8.64e12 ? resetsAt : null,
    };
  }
  return Object.keys(limites).length ? limites : null;
}

/** El plan de la cuenta (`planType`), sólo si es una palabra; «unknown» es no saberlo. */
const planDe = (v: unknown): { plan?: string } => typeof v === "string" && /^[a-z0-9_]{1,40}$/.test(v) && v !== "unknown" ? { plan: v } : {};

/** Sólo el intercambio de inicialización y la lectura. La salida de diagnóstico se descarta. */
export function leerCupoCodexVivo(bin: string, { env, lanzar = spawn, reloj = Date.now }: Opciones): Promise<LecturaCodex | null> {
  return new Promise((resolver) => {
    let hijo: Hijo;
    try {
      const l = paraLanzar(bin, ["app-server"], env);
      const sesion = { ...env };
      delete sesion.OPENAI_API_KEY;
      delete sesion.CODEX_API_KEY;
      hijo = lanzar(l.file, l.args, {
        cwd: os.tmpdir(), env: sesion, windowsHide: true, windowsVerbatimArguments: l.verbatim, stdio: ["pipe", "pipe", "ignore"],
      });
    } catch {
      resolver(null);
      return;
    }

    let terminando = false;
    let lectura: LecturaCodex | null = null;
    let inicializado = false;
    let buffer = "";
    const terminar = (limites: Limites | null, plan?: unknown) => {
      if (terminando) return;
      terminando = true;
      clearTimeout(tope);
      if (limites) lectura = { hora: reloj(), limites, ...planDe(plan) };
      // El cierre de stdin también le da EOF al servidor si el binario es un lanzador de npm.
      hijo.stdin.destroy();
      hijo.stdout.destroy();
      if (hijo.pid && hijo.exitCode === null && hijo.signalCode === null) hijo.kill("SIGKILL");
    };
    const tope = setTimeout(() => terminar(null), TOPE_MS);
    const fallo = () => terminar(null);
    hijo.on("error", fallo);
    hijo.stdin.on("error", fallo);
    hijo.stdout.on("error", fallo);
    hijo.once("close", () => {
      fallo();
      resolver(lectura);
    });

    const enviar = (m: object) => hijo.stdin.write(JSON.stringify(m) + "\n");
    hijo.stdout.setEncoding("utf8").on("data", (trozo: string) => {
      buffer += trozo;
      let i: number;
      while (!terminando && (i = buffer.indexOf("\n")) >= 0) {
        const linea = buffer.slice(0, i);
        buffer = buffer.slice(i + 1);
        let m: Record<string, unknown>;
        try {
          m = objeto(JSON.parse(linea));
        } catch {
          continue;
        }
        if (m.id === 1 && !inicializado) {
          if (m.error || !m.result) return fallo();
          inicializado = true;
          enviar({ method: "initialized" });
          enviar({ id: 2, method: "account/rateLimits/read" });
        } else if (m.id === 2 && inicializado) {
          const { rateLimits } = objeto(m.result);
          terminar(m.error ? null : limitesDe(rateLimits), objeto(rateLimits).planType);
        }
      }
      if (buffer.length > 1024 * 1024) fallo();
    });
    enviar({ id: 1, method: "initialize", params: { clientInfo: { name: "trama", title: "Trama", version: "1" } } });
  });
}

export function cupoCodexFresco(hora: number, ahora: number): boolean {
  const edad = ahora - hora;
  return edad >= 0 && edad < VIGENCIA_MS;
}

export function archivoCupoCodex(estado: string, codexHome: string): string {
  const clave = createHash("sha256").update(claveDe(codexHome)).digest("hex");
  return path.join(estado, `cupo-codex-${clave}.json`);
}

function leerCache(archivo: string): Cache | null {
  try {
    const { intento, lectura } = objeto(JSON.parse(readFileSync(archivo, "utf8")));
    const { hora, limites, plan } = objeto(lectura);
    const ventanas = limitesDe(limites);
    return numero(intento) ? { intento, lectura: numero(hora) && ventanas ? { hora, limites: ventanas, ...planDe(plan) } : null } : null;
  } catch {
    return null;
  }
}

export const leerCupoCodexGuardado = (archivo: string) => leerCache(archivo)?.lectura ?? null;

/** Comparte el último resultado entre invocaciones de reparto. El lock cubre la consulta y la escritura. */
export async function refrescarCupoCodex(archivo: string, bin: string, opciones: Opciones): Promise<LecturaCodex | null> {
  const reloj = opciones.reloj ?? Date.now;
  const cache = leerCache(archivo);
  if (cache && cupoCodexFresco(cache.intento, reloj())) return cache.lectura;
  try {
    const lock = await tomar(archivo, { env: opciones.env, esperarMs: TOPE_MS });
    if (!lock) return leerCupoCodexGuardado(archivo);
    try {
      const anterior = leerCache(archivo);
      if (anterior && cupoCodexFresco(anterior.intento, reloj())) return anterior.lectura;
      const lectura = (await leerCupoCodexVivo(bin, opciones)) ?? anterior?.lectura ?? null;
      await escribirJson(archivo, { intento: reloj(), lectura }).catch(() => {});
      return lectura;
    } finally {
      await lock.liberar();
    }
  } catch {
    return leerCupoCodexGuardado(archivo);
  }
}
