// Los equipos de la tailnet, para elegir otra máquina con un toque (Ajustes > Máquinas y el primer arranque): lo que dice
// `tailscale status --json` (esta máquina y sus pares). La URL de cada uno es su IPv4 de Tailscale en el puerto del motor.
// Puro salvo `listarEquipos()`: lo prueba tests/maquinas-equipos.test.ts con JSON de muestra.
import { execFile } from "node:child_process";
import os from "node:os";
import { resolverTailscale } from "./binario.ts";

/** El puerto del motor de trama (el de `remoto` y el de `maquinas.json`). */
export const PUERTO_MOTOR = 8791;

export type Equipo = {
  /** El nombre que da Tailscale (`HostName`), para mostrar. */
  nombre: string;
  /** Un id sugerido para `maquinas.json` (minúsculas, sin `:`, máximo 16). */
  id: string;
  /** La URL del motor (`http://<ip-tailscale>:8791`); null si Tailscale no le da una IPv4. */
  url: string | null;
  /** El sistema que reporta (`OS`: linux, windows, android…). */
  sistema: string | null;
  enLinea: boolean;
  /** De la misma cuenta que esta máquina. */
  mismoUsuario: boolean;
  /** Con etiquetas de ACL (un servidor, no una persona). */
  etiquetado: boolean;
};

/** `ok`: esta máquina anda y `equipos` son sus pares. `sinTailscale`: no hay CLI o no contesta. `apagado`: está, pero desconectada. */
export type Equipos = { estado: "ok"; equipos: Equipo[] } | { estado: "sinTailscale" | "apagado" };

const obj = (x: unknown): Record<string, unknown> | null => (x && typeof x === "object" ? (x as Record<string, unknown>) : null);
const texto = (x: unknown): string => (typeof x === "string" ? x : "");
const sinPunto = (s: string) => s.replace(/\.$/, "").toLowerCase();

/** Un id válido para `maquinas.json` a partir de un nombre: sin tildes, minúsculas, letra al principio, máximo 16. */
export function idDe(nombre: string): string {
  const s = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16)
    .replace(/-+$/, "");
  if (!s) return "maquina";
  return /^[a-z]/.test(s) ? s : `m${s}`.slice(0, 16).replace(/-+$/, "");
}

/** `tailscale status --json` → los equipos, o por qué no hay. */
export function equiposDe(json: unknown): Equipos {
  const d = obj(json);
  if (!d) return { estado: "sinTailscale" };
  if (d.BackendState !== "Running") return { estado: "apagado" };
  const yo = obj(d.Self);
  const pares = obj(d.Peer) ?? {};
  const equipos: Equipo[] = [];
  for (const p of Object.values(pares)) {
    const x = obj(p);
    if (!x) continue;
    const nombre = sinPunto(texto(x.HostName) || texto(x.DNSName).split(".")[0] || "");
    if (!nombre) continue;
    const ip = (Array.isArray(x.TailscaleIPs) ? x.TailscaleIPs : []).find((a): a is string => typeof a === "string" && /^\d{1,3}(\.\d{1,3}){3}$/.test(a));
    equipos.push({
      nombre,
      id: idDe(nombre),
      url: ip ? `http://${ip}:${PUERTO_MOTOR}` : null,
      sistema: texto(x.OS).slice(0, 20) || null,
      enLinea: x.Online === true,
      mismoUsuario: yo !== null && typeof x.UserID === "number" && x.UserID === yo.UserID,
      etiquetado: Array.isArray(x.Tags) && x.Tags.length > 0,
    });
  }
  // Primero los que están en línea y son de la misma cuenta; después por nombre.
  equipos.sort((a, b) => Number(b.enLinea) - Number(a.enLinea) || Number(b.mismoUsuario) - Number(a.mismoUsuario) || a.nombre.localeCompare(b.nombre));
  return { estado: "ok", equipos };
}

const BIN = resolverTailscale(process.env, os.homedir());

/** La lista de la tailnet ahora. Sin Tailscale (o sin respuesta) `sinTailscale`; con el CLI parado, `apagado` (igual con su JSON). */
export function listarEquipos(): Promise<Equipos> {
  return new Promise((resolve) => {
    // Con Tailscale parado el CLI sale con error pero igual imprime su estado: se mira lo que dijo, falle o no.
    execFile(BIN, ["status", "--json"], { timeout: 8000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (_err, stdout) => {
      try {
        resolve(equiposDe(JSON.parse(stdout)));
      } catch {
        resolve({ estado: "sinTailscale" });
      }
    });
  });
}
